#!/usr/bin/env python3
"""Replace guessed heights in data/<name>.json with measured ones from the USGS laser scan (3DEP lidar, public domain).

  pip install numpy scipy pillow laspy lazrs
  python3 tools/bake_lidar.py --name middlebury      # after tools/fetch_campus.py; ~1 minute, ~200 MB download

What it measures, from the open point cloud at s3://usgs-lidar-public (cached in .lidar/, not committed):
  terrain    bare-earth points on an 8 m grid
  buildings  each footprint is nudged onto its roof (at most 4 m), then gets either a clean flat / gabled / hipped roof
             fitted to the points, or, when none fits (wings, steps), a 1 m grid of the real roof surface. Towers,
             cupolas and big chimneys are measured separately and stacked on top as clean boxes and spires.
             A footprint with no roof in the scan (built since, or gone) keeps its estimate.
  trees      one per treetop: position, height, crown radius, and evergreen or bare (evergreens hide the ground)
"""
import argparse, concurrent.futures as cf, io, json, math, os, urllib.request
import laspy, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
EPT = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
R, G = 6378137.0, 0.5  # web mercator radius; raster cell in metres
CREDIT = 'Elevation, roofs and trees: U.S. Geological Survey 3DEP lidar'


def download(project, center, half, spacing, cache):
    if os.path.exists(cache): return np.load(cache)
    base = EPT + project + '/'
    def get(u):
        for k in range(4):
            try:
                with urllib.request.urlopen(base + u, timeout=60) as r: return r.read()
            except Exception:
                if k == 3: raise
    la0, lo0 = center; kx, kz = 111320.0 * math.cos(math.radians(la0)), 110574.0; k = math.cos(math.radians(la0))
    mx = lambda lon: R * math.radians(lon)
    my = lambda lat: R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    dlon, dlat = (half[0] + 20) / kx, (half[1] + 20) / kz
    w = mx(lo0 - dlon), my(la0 - dlat), mx(lo0 + dlon), my(la0 + dlat)
    m = json.loads(get('ept.json')); b = m['bounds']; S = b[3] - b[0]
    depth = max(d for d in range(25) if S / 2 ** d / m['span'] * k >= spacing)
    nodes = {}
    def hit(key):
        d, x, y, _ = map(int, key.split('-')); s = S / 2 ** d; x0, y0 = b[0] + x * s, b[1] + y * s
        return d <= depth and x0 < w[2] and x0 + s > w[0] and y0 < w[3] and y0 + s > w[1]
    def hierarchy(key):
        sub = []
        for a, n in json.loads(get(f'ept-hierarchy/{key}.json')).items():
            if hit(a):
                if n == -1: sub.append(a)
                elif n > 0: nodes[a] = n
        return sub
    def node(a):
        l = laspy.read(io.BytesIO(get(f'ept-data/{a}.laz'))); x, y = np.array(l.x), np.array(l.y)
        q = (x > w[0]) & (x < w[2]) & (y > w[1]) & (y < w[3])
        lon = np.degrees(x[q] / R); lat = np.degrees(2 * np.arctan(np.exp(y[q] / R)) - math.pi / 2)
        last = np.array(l.return_number) == np.array(l.number_of_returns)
        return np.stack([(lon - lo0) * kx, -(lat - la0) * kz, np.array(l.z)[q]]).astype('f4'), np.array(l.classification)[q].astype('u1'), last[q]
    with cf.ThreadPoolExecutor(12) as ex:
        todo = ['0-0-0-0']
        while todo: todo = [a for r in ex.map(hierarchy, todo) for a in r]
        print(f'lidar: {len(nodes)} tiles, {sum(nodes.values()) / 1e6:.0f} M points', flush=True)
        got = list(ex.map(node, nodes))
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    np.savez(cache, p=np.concatenate([g[0] for g in got], 1), c=np.concatenate([g[1] for g in got]), last=np.concatenate([g[2] for g in got]))
    return np.load(cache)


def filled(a):
    ix = nd.distance_transform_edt(np.isnan(a), return_distances=False, return_indices=True)
    return a[tuple(ix)]

def obb(r):
    """Minimum-area rectangle, the same one as obb() in src/buildings.js: cx, cz, ux, uz (long axis), L, W."""
    best = None
    for i in range(len(r)):
        d = r[(i + 1) % len(r)] - r[i]; L = math.hypot(*d)
        if L < 0.5: continue
        ux, uz = d / L; s = r[:, 0] * ux + r[:, 1] * uz; t = -r[:, 0] * uz + r[:, 1] * ux
        l, w = np.ptp(s), np.ptp(t)
        if best is None or l * w < best[0]:
            sm, tm = (s.min() + s.max()) / 2, (t.min() + t.max()) / 2
            best = (l * w, sm * ux - tm * uz, sm * uz + tm * ux, ux, uz, l, w)
    _, cx, cz, ux, uz, l, w = best
    return (cx, cz, ux, uz, l, w) if l >= w else (cx, cz, -uz, ux, w, l)


def towers(over, high, base, ox, oz, axis):
    """Compact parts that rise well above the roof -> [cx, cz, ux, uz, foot, [half length, half width, top] tiers ...,
    apex]. `over` = height above the roof surface, `high` = absolute height, `base` = the roof surface."""
    lab, k = nd.label(over > 2.5); out, used = [], np.zeros(over.shape, bool)
    for q in range(1, k + 1):
        m = lab == q; area = m.sum() * G * G
        if area < 4 or area > 200: continue
        jj, ii = np.nonzero(m); x, z = ox + (ii + .5) * G, oz + (jj + .5) * G; ux, uz = axis
        s, t = x * ux + z * uz, -x * uz + z * ux
        l, w = (max(1.2, float(np.std(v)) * 12 ** .5 + G) for v in (s, t))
        if max(l, w) > 4 * min(l, w): continue   # a long strip is a parapet or a wing's edge
        f = min(1.3, math.sqrt(area / (l * w))); l, w = l * f / 2, w * f / 2
        cs, ct = float(np.median(s)), float(np.median(t)); y = high[m]; foot, apex = float(base[m].min()), float(y.max())
        tiers, scale, lv = [], 1.0, float(np.median(base[m])) + 1.5
        while lv < apex:
            now = math.sqrt((y > lv).mean())
            if now < 0.8 * scale:
                tiers.append([round(l * scale, 1), round(w * scale, 1), round(lv - .4, 1)]); scale = now
                if now < 0.45 or len(tiers) == 4: break
            lv += 0.75
        else: tiers.append([round(l * scale, 1), round(w * scale, 1), round(max(foot + 1, apex - .5), 1)])
        used |= m
        out.append([round(cs * ux - ct * uz, 1), round(cs * uz + ct * ux, 1), round(float(ux), 3), round(float(uz), 3), round(foot - 1, 1), tiers, round(apex, 1)])
    return out, used


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--name', required=True)
    ap.add_argument('--project', default='VT_Statewide_2_A23', help='point cloud name in s3://usgs-lidar-public')
    ap.add_argument('--spacing', type=float, default=0.5)
    a = ap.parse_args()
    path = os.path.join(ROOT, 'data', a.name + '.json')
    with open(path) as f: data = json.load(f)
    if 'lidar' in data: raise SystemExit('already baked: run tools/fetch_campus.py again first')
    t = data['terrain']; hw, hd = -t['x0'], -t['z0']
    z = download(a.project, data['center'], (hw, hd), a.spacing, os.path.join(ROOT, '.lidar', a.name + '.npz'))
    p, c, last = z['p'], z['c'], z['last']
    W, D = int(2 * hw / G), int(2 * hd / G)
    I, J = np.floor((p[0] + hw) / G).astype(int), np.floor((p[1] + hd) / G).astype(int)
    ok = (I >= 0) & (I < W) & (J >= 0) & (J < D) & ~np.isin(c, [7, 18]); flat = J * W + I
    def raster(m, f, start):
        m = m & ok; out = np.full(W * D, start, 'f4'); f.at(out, flat[m], p[2][m]); out[out == start] = np.nan
        return out.reshape(D, W)
    ground = nd.median_filter(filled(raster(c == 2, np.minimum, 1e9)), 5)
    zero = float(ground[D // 2, W // 2]); ground -= zero
    top = filled(raster(np.ones_like(last), np.maximum, -1e9)) - zero          # canopy and roofs
    solid = nd.median_filter(filled(raster(last, np.maximum, -1e9)), 3) - zero  # last returns: roofs, few leaves
    pts = np.bincount(flat[ok], minlength=W * D).reshape(D, W)
    gpts = np.bincount(flat[ok & (c == 2)], minlength=W * D).reshape(D, W)
    cell = lambda x, z: (np.clip(((np.asarray(z) + hd) / G).astype(int), 0, D - 1), np.clip(((np.asarray(x) + hw) / G).astype(int), 0, W - 1))

    # ---- terrain
    n = 201; smooth = nd.gaussian_filter(ground, 3)
    xs, zs = np.linspace(-hw, hw, n), np.linspace(-hd, hd, n)
    h = smooth[cell(*np.meshgrid(xs, zs))]
    data['terrain'] = {'x0': t['x0'], 'z0': t['z0'], 'dx': round(2 * hw / (n - 1), 4), 'dz': round(2 * hd / (n - 1), 4), 'nx': n, 'nz': n,
                       'h': [round(float(v), 1) for v in h.ravel()]}

    # ---- buildings
    built = np.zeros((D, W), bool); count = dict(flat=0, gabled=0, hipped=0, grid=0, unmeasured=0); moved = []; missing = []
    height = solid - ground; steeples = 0
    for b in data['buildings']:
        rings = [np.array(r, float).reshape(-1, 2) for r in b['rings']]
        lo, hi = rings[0].min(0) - 8, rings[0].max(0) + 8
        i0, j0 = int((lo[0] + hw) / G), int((lo[1] + hd) / G); w, d = (np.ceil((hi - lo) / G)).astype(int)
        if i0 < 0 or j0 < 0 or i0 + w > W or j0 + d > D: count['unmeasured'] += 1; continue
        ox, oz = i0 * G - hw, j0 * G - hd
        im = Image.new('1', (w, d)); dr = ImageDraw.Draw(im)
        for k, r in enumerate(rings): dr.polygon([((x - ox) / G - .5, (y - oz) / G - .5) for x, y in r], fill=int(k == 0))
        m = np.array(im); S = slice(j0, j0 + d), slice(i0, i0 + w)
        # aerial-photo offset: slide the footprint to where most of it is roof and least of its surroundings are
        up = np.where(height[S] > 2.2, 1.0, -1.0); best, sh = -1e9, (0, 0)
        for dj in range(-8, 9):
            for di in range(-8, 9):
                v = up[np.roll(m, (dj, di), (0, 1))].sum() - 0.05 * math.hypot(di, dj) * m.sum() ** 0.5
                if v > best: best, sh = v, (dj, di)
        m = np.roll(m, sh, (0, 1)); cover = (height[S][m] > 2.2).mean() if m.any() else 0
        if cover < 0.5:
            count['unmeasured'] += 1; missing.append(b.get('name') or b['id']); built[S] |= m; continue
        dx, dz = sh[1] * G, sh[0] * G; moved.append(math.hypot(dx, dz))
        rings = [r + (dx, dz) for r in rings]; b['rings'] = [[round(float(v), 1) for q in r for v in q] for r in rings]
        built[S] |= m
        core = nd.binary_erosion(m, iterations=2) & (height[S] > 2.2)
        if core.sum() < 12: core = m & (height[S] > 1.5)
        jj, ii = np.nonzero(core); y = solid[S][core]
        X, Z = ox + (ii + .5) * G, oz + (jj + .5) * G
        cx, cz, ux, uz, L, B = obb(rings[0]); s = (X - cx) * ux + (Z - cz) * uz; q = -(X - cx) * uz + (Z - cz) * ux
        area = m.sum() * G * G; boxy = len(rings) == 1 and area / (L * B) > 0.72
        models = {'flat': np.zeros_like(s)}
        if boxy:
            models['gabled'] = 1 - np.abs(q) / (B / 2); models['gabled2'] = 1 - np.abs(s) / (L / 2)
            models['hipped'] = np.minimum(B / 2 - np.abs(q), L / 2 - np.abs(s)) / (B / 2)
        fits = {}
        for name, f in models.items():
            keep = np.ones(len(y), bool)
            for _ in range(4):  # trimmed least squares: chimneys and stray branches drop out
                A = np.stack([np.ones(keep.sum()), f[keep]], 1); (e, rise) = np.linalg.lstsq(A, y[keep], rcond=None)[0]
                res = np.abs(y - e - rise * f); keep = res <= np.quantile(res, 0.88)
            if name != 'flat' and rise < 0.8: continue
            fits[name] = (math.sqrt((res[keep] ** 2).mean()) + (0 if name == 'flat' else 0.05), e, max(rise, 0) if name != 'flat' else 0, res)
        name = min(fits, key=lambda k: fits[k][0]); err, e, rise, res = fits[name]
        model = np.zeros(m.shape, 'f4'); model[core] = e + rise * models[name]
        tw, used = towers(np.where(core, solid[S] - model, 0), top[S], model, ox, oz, (ux, uz))
        odd = ((res > 2.5) & ~used[core]).sum() * G * G  # a real part of the building the simple roof misses (step, wing)
        b.pop('roof', None)
        small = area < 220
        if (err < 0.75 and odd < max(8, 0.06 * area)) or (small and err < 1.6) or area < 60:
            count['gabled' if name == 'gabled2' else name] += 1
            b['eave'], b['top'] = round(float(e), 1), round(float(e + rise), 1)
            if name != 'flat': b['roof'] = name  # gabled2: the ridge runs across the long axis
        else:  # the measured surface, 1 m cells, edge-preserving smoothing
            count['grid'] += 1
            v = np.where(core, solid[S], np.nan); v = filled(v); v = nd.median_filter(v, 5)
            plain = nd.grey_opening(v, 19)  # the roof without anything narrower than ~9 m
            tw, used = towers(np.where(core, v - plain, 0), top[S], plain, ox, oz, (ux, uz))
            used = nd.binary_dilation(used, iterations=3); v = np.where(used, np.minimum(v, plain), v)
            gx0, gz0 = math.floor(rings[0][:, 0].min()) - 1, math.floor(rings[0][:, 1].min()) - 1
            nx, nz = int(rings[0][:, 0].max() - gx0) + 3, int(rings[0][:, 1].max() - gz0) + 3
            gi, gj = np.meshgrid(gx0 + np.arange(nx), gz0 + np.arange(nz))
            v = v[np.clip(((gj - oz) / G).astype(int), 0, d - 1), np.clip(((gi - ox) / G).astype(int), 0, w - 1)]
            low = math.floor(v.min())
            b['grid'] = {'x0': gx0, 'z0': gz0, 'nx': nx, 'y0': low, 'v': np.round((v - low) * 10).astype(int).ravel().tolist()}
            b['eave'], b['top'] = round(float(np.quantile(y, .1)), 1), round(float(y.max()), 1)
        if tw: b['towers'] = tw; steeples += len(tw)
        b['h'] = round(max(2.0, b['top'] - float(np.median(ground[S][nd.binary_dilation(m, iterations=5) & ~m]))), 1)

    # ---- trees
    chm = np.clip(top - ground, 0, 45); chm[nd.binary_dilation(built, iterations=4)] = 0
    leafy = nd.uniform_filter((chm > 2.5).astype('f4'), 7); chm[leafy < 0.45] = 0       # poles, wires, cars
    sm = nd.gaussian_filter(chm, 1.6)
    peak = (sm == nd.maximum_filter(sm, 9)) & (sm > 3.5) & (chm > 0)                    # treetops at least ~2 m apart
    jj, ii = np.nonzero(peak); hs = nd.maximum_filter(chm, 5)[jj, ii]
    order = np.argsort(-hs); jj, ii, hs = jj[order], ii[order], hs[order]
    through = nd.uniform_filter(gpts.astype('f4'), 7) / np.maximum(nd.uniform_filter(pts.astype('f4'), 7), 1e-3)
    taken, trees = {}, []
    for j, i, hh in zip(jj, ii, hs):
        x, zz = (i + .5) * G - hw, (j + .5) * G - hd; r = min(6.0, max(1.6, 0.9 + 0.2 * hh)); key = (int(x // 8), int(zz // 8))
        near = [q for a_ in (-1, 0, 1) for b_ in (-1, 0, 1) for q in taken.get((key[0] + a_, key[1] + b_), [])]
        if any(math.hypot(x - q[0], zz - q[1]) < 0.62 * (r + q[2]) for q in near): continue
        taken.setdefault(key, []).append((x, zz, r)); trees += [round(x, 1), round(zz, 1), round(float(hh), 1), int(through[j, i] < 0.08)]
    data['trees'] = []; data['lidar'] = {'project': a.project, 'trees': trees}
    data['credits'] = [data['credits'][0], CREDIT]
    with open(path + '.tmp', 'w') as f: json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    os.replace(path + '.tmp', path)
    print(count, f'{steeples} towers', f'median nudge {np.median(moved):.1f} m', f'{len(trees) // 4} trees, {sum(trees[3::4])} evergreen', f'{os.path.getsize(path) // 1024} KB')
    print('no roof in the scan:', missing)


if __name__ == '__main__':
    main()
