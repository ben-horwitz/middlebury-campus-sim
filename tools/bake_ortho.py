#!/usr/bin/env python3
"""Measure roof and playing-field colours from Vermont's public aerial imagery, and store them in data/<name>.json.

  python3 tools/bake_ortho.py --name middlebury

Run it after tools/bake_lidar.py (it reuses .lidar/<name>.npz). Needs numpy, scipy, pillow and curl. It can be run again.
The imagery (Vermont Center for Geographic Information, leaf-off, 15-30 cm) is only measured; no picture is stored.

  shadows    the laser scan's surface is lit from every likely sun position; the one whose shadows best match the dark
             parts of the image is kept, and only sunlit cells are measured
  b.rc       the roof's colour. A measured roof (b.grid) gets b.grid.pal, up to 5 colours, and b.grid.c, one digit per cell
  a.c        a playing field's surface colour
"""
import argparse, io, json, math, os, subprocess, urllib.parse
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 'https://maps.vcgi.vermont.gov/arcgis/rest/services/EGC_services/IMG_VCGI_CLR2021_2025_SP_NOCACHE/ImageServer/exportImage?'
CREDIT = 'Roof colours measured from imagery by the Vermont Center for Geographic Information'


def image(bbox, W, D, cache):
    if os.path.exists(cache): return Image.open(cache).convert('RGB')
    s, w, n, e = bbox; k, f = 4, 5  # k x k tiles, f pixels per metre
    im = Image.new('RGB', (W * f, D * f)); tw, td = W * f // k, D * f // k
    for i in range(k):
        for j in range(k):
            box = (w + (e - w) * i / k, n - (n - s) * (j + 1) / k, w + (e - w) * (i + 1) / k, n - (n - s) * j / k)
            q = dict(bbox=','.join(map(str, box)), bboxSR=4326, imageSR=4326, size=f'{tw},{td}', format='jpg', f='image', adjustAspectRatio='false')
            r = subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '120', S + urllib.parse.urlencode(q)], capture_output=True, check=True)
            im.paste(Image.open(io.BytesIO(r.stdout)), (i * tw, j * td))
    os.makedirs(os.path.dirname(cache), exist_ok=True); im.save(cache)
    return im


def lit(dsm, az, el):
    """True where the sun (azimuth, elevation in degrees) reaches the surface; 1 m cells, -z (up the image) is north."""
    dx, dy, up = math.sin(math.radians(az)), -math.cos(math.radians(az)), math.tan(math.radians(el))
    out = np.ones(dsm.shape, bool)
    for r in range(1, 31):
        out &= np.roll(dsm, (-round(dy * r), -round(dx * r)), (0, 1)) - r * up <= dsm + 0.4
    return out


def differ(a, b):
    """Distance between two colours, mostly by hue: light and dark patches of one slate are the same material."""
    d = a - b; return math.hypot(0.3 * d.mean(), 1.6 * np.linalg.norm(d - d.mean()))


def kmeans(x, k):
    c = x[np.linspace(0, len(x) - 1, k).astype(int)][np.argsort(x[np.linspace(0, len(x) - 1, k).astype(int)].sum(1))]
    for _ in range(25):
        a = ((x[:, None] - c[None]) ** 2).sum(2).argmin(1)
        c = np.array([np.median(x[a == i], 0) if (a == i).any() else c[i] for i in range(len(c))])
    keep = []  # merge near-identical colours
    for i in np.argsort(-np.bincount(a, minlength=len(c))):
        if keep and c[i].mean() < 95 and c[i][2] - c[i][0] >= 6: continue  # dark and bluish: a missed shadow, not a material
        if (a == i).sum() > 0.04 * len(x) and all(differ(c[i], c[j]) > 22 for j in keep): keep.append(i)
    return c[keep]


hexc = lambda c: '#%02x%02x%02x' % tuple(int(min(255, max(0, round(float(v))))) for v in c)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--name', required=True); a = ap.parse_args()
    path = os.path.join(ROOT, 'data', a.name + '.json')
    with open(path) as f: data = json.load(f)
    if 'lidar' not in data: raise SystemExit('run tools/bake_lidar.py first')
    hw, hd = -data['terrain']['x0'], -data['terrain']['z0']; W, D = round(2 * hw), round(2 * hd)
    im = image(data['bbox'], W, D, os.path.join(ROOT, '.lidar', a.name + '-ortho.png'))
    rgb = np.asarray(im.resize((W, D), Image.BOX), 'f4')
    rgb = np.clip((rgb - (10, 15, 26)) / (245, 240, 229) * 255, 0, 255).astype('f4')  # take off the blue haze below the plane
    luma = rgb @ np.array([.3, .59, .11], 'f4')

    z = np.load(os.path.join(ROOT, '.lidar', a.name + '.npz')); p, c = z['p'], z['c']
    I, J = np.floor(p[0] + hw).astype(int), np.floor(p[1] + hd).astype(int)
    ok = (I >= 0) & (I < W) & (J >= 0) & (J < D) & ~np.isin(c, [7, 18]) & z['last']
    dsm = np.full(W * D, -1e9, 'f4'); np.maximum.at(dsm, (J * W + I)[ok], p[2][ok]); dsm = dsm.reshape(D, W)
    bad = dsm < -1e8; dsm = dsm[tuple(nd.distance_transform_edt(bad, return_distances=False, return_indices=True))]

    masks = []; near = np.zeros((D, W), bool)
    for b in data['buildings']:
        m = Image.new('1', (W, D)); r = [np.array(q, float).reshape(-1, 2) + (hw - .5, hd - .5) for q in b['rings']]
        x0, y0 = np.maximum(np.floor(r[0].min(0)).astype(int) - 2, 0); x1, y1 = np.ceil(r[0].max(0)).astype(int) + 3
        m = Image.new('1', (int(x1 - x0), int(y1 - y0))); dr = ImageDraw.Draw(m)
        for k, q in enumerate(r): dr.polygon([tuple(v) for v in q - (x0, y0)], fill=int(k == 0))
        m = np.array(m)[:max(0, D - y0), :max(0, W - x0)]; masks.append((x0, y0, m)); near[y0:y0 + m.shape[0], x0:x0 + m.shape[1]] |= m
    near = nd.binary_dilation(near, iterations=12)
    best = max(((-np.corrcoef(lit(dsm, az, el)[near], np.log(luma[near] + 8))[0, 1], az, el) for az in range(120, 250, 10) for el in range(25, 66, 8)), key=lambda v: -v[0])
    _, a0, e0 = best
    best = max(((np.corrcoef(lit(dsm, az, el)[near], np.log(luma[near] + 8))[0, 1], az, el) for az in range(a0 - 8, a0 + 9, 4) for el in range(e0 - 6, e0 + 7, 3)))
    print(f'sun: azimuth {best[1]}, elevation {best[2]}, match {best[0]:.2f}')
    sun = lit(dsm, best[1], best[2])
    gy, gx = np.gradient(nd.median_filter(dsm, 3)); az, el = map(math.radians, best[1:])
    slope = (-gx * math.sin(az) * math.cos(el) + gy * math.cos(az) * math.cos(el) + math.sin(el)) / np.sqrt(gx ** 2 + gy ** 2 + 1)
    shade = np.clip(0.35 + 0.65 * slope / math.sin(el), 0.45, 1.25); flat = rgb / shade[..., None]  # as if level
    flat *= np.minimum(1, 252 / np.maximum(flat.max(-1, keepdims=True), 1))
    green = (rgb[..., 1] > rgb[..., 0] + 6) & (rgb[..., 1] > rgb[..., 2] + 6)  # grass or leaves over the edge
    blue = (rgb[..., 2] > rgb[..., 1] + 9) & (luma < 125)  # skylight only: a shadow the scan's surface missed

    n = 0
    for b, (x0, y0, m) in zip(data['buildings'], masks):
        b.pop('rc', None); [b.get('grid', {}).pop(k, None) for k in ('pal', 'c')]
        Sl = slice(y0, y0 + m.shape[0]), slice(x0, x0 + m.shape[1]); core = nd.binary_erosion(m)
        good = core & sun[Sl] & ~green[Sl] & ~blue[Sl] & (slope[Sl] > 0.45)
        if good.sum() < 8: good = core & ~green[Sl]
        if good.sum() < 4: continue
        px = flat[Sl][good]; L = px.sum(1); mid = px[(L >= np.quantile(L, .35)) & (L <= np.quantile(L, .85))]
        col = np.median(mid, 0)
        if col[2] - col[0] > 35:  # blue: mostly a face turned from the sun, so take the sunniest part as it is
            raw = rgb[Sl][core & ~green[Sl]]; L = raw.sum(1); col = np.median(raw[L >= np.quantile(L, .85)], 0)
        b['rc'] = hexc(col); n += 1
        g = b.get('grid')
        if g and good.sum() >= 30:
            pal = kmeans(px, 5); idx = ((flat[Sl][..., None, :] - pal) ** 2).sum(-1).argmin(-1)
            near_i = nd.distance_transform_edt(~good, return_distances=False, return_indices=True); idx = idx[tuple(near_i)]
            idx = nd.generic_filter(idx, lambda v: np.bincount(v.astype(int)).argmax(), 3)  # no single-cell speckle
            nz = len(g['v']) // g['nx']; gi, gj = np.meshgrid(np.arange(g['nx']), np.arange(nz))
            q = idx[np.clip(np.round(g['z0'] + gj + hd - y0).astype(int), 0, m.shape[0] - 1), np.clip(np.round(g['x0'] + gi + hw - x0).astype(int), 0, m.shape[1] - 1)]
            g['pal'], g['c'] = [hexc(v) for v in pal], ''.join(map(str, q.ravel()))
    for f in data['areas']:
        if f['k'] != 'pitch': continue
        m = Image.new('1', (W, D)); ImageDraw.Draw(m).polygon([(x + hw, y + hd) for x, y in zip(f['rings'][0][::2], f['rings'][0][1::2])], fill=1)
        m = np.array(m); m = nd.binary_erosion(m, iterations=2) if m.sum() > 200 else m
        f.pop('c', None)
        if not m.any(): continue
        r, g, bl = np.median(rgb[m], 0)
        if bl > g + 12 or r > g + 10: f['c'] = hexc((r, g, bl)); print('court', f['c'], int(m.sum()))  # grass and turf keep the lawn palette
    if CREDIT not in data['credits']: data['credits'].append(CREDIT)
    with open(path + '.tmp', 'w') as f: json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    os.replace(path + '.tmp', path)
    print(n, 'roofs measured', os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__':
    main()
