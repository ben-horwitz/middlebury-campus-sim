#!/usr/bin/env python3
"""The Snow Bowl for the ski game: data/<name>-bowl.json, from OpenStreetMap's lifts and trails and the USGS laser scan.

  python3 tools/bake_bowl.py --name middlebury --osm bowl-osm.json --points bowl-points.npz

--osm: the OpenStreetMap API's map.json for the area. --points: npz with p (x, z in metres from the campus centre, and
height), c (class), as saved from the USGS project VT_Statewide_2_A23. Coordinates in the output are metres from the
bowl's own centre (+x east, +z south), heights are metres above the lowest lift base.
"""
import argparse, io, json, math, os, random, subprocess
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from bake_trees import WOODS, WOODS_GREEN

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAMPUS, LAT, LON = (44.009, -73.177), 43.9325, -72.9545
KX, KZ = 111320 * math.cos(math.radians(LAT)), 110574
BOX = (-1140, -1140, 1140, 1140)  # x0, z0, x1, z1
OPEN_KINDS = {'novice': 0, 'easy': 0, 'intermediate': 1, 'advanced': 2}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--name', required=True); ap.add_argument('--osm', required=True); ap.add_argument('--points', required=True); a = ap.parse_args()
    q = np.load(a.points); lon = CAMPUS[1] + q['p'][0] / (111320 * math.cos(math.radians(CAMPUS[0]))); lat = CAMPUS[0] - q['p'][1] / 110574
    X, Z, Y, C = (lon - LON) * KX, -(lat - LAT) * KZ, q['p'][2], q['c']; ok = (C != 7) & (C != 18); X, Z, Y, C = X[ok], Z[ok], Y[ok], C[ok]
    x0, z0, x1, z1 = BOX

    # ---- ground on a 3 m grid, holes filled from their neighbours, then 6 m for the file
    G = 3.0; n = int((x1 - x0) / G) + 1; g = (C == 2) & (X > x0 - G) & (X < x1 + G) & (Z > z0 - G) & (Z < z1 + G)
    i, j = np.clip(np.round((X[g] - x0) / G).astype(int), 0, n - 1), np.clip(np.round((Z[g] - z0) / G).astype(int), 0, n - 1)
    s, c = np.zeros((n, n)), np.zeros((n, n)); np.add.at(s, (j, i), Y[g]); np.add.at(c, (j, i), 1); num, den = s.copy(), c.copy()
    for k in (1, 2, 4, 8, 16):
        S, W = nd.gaussian_filter(s, k), nd.gaussian_filter(c, k); m = den < 1; use = m & (W > .02); num[use], den[use] = S[use] / W[use], 1
    ground = nd.gaussian_filter(num / np.maximum(den, 1e-6), .8)

    # ---- lifts and trails
    with open(a.osm) as f: E = json.load(f)['elements']
    N = {e['id']: ((e['lon'] - LON) * KX, -(e['lat'] - LAT) * KZ) for e in E if e['type'] == 'node'}; T = {e['id']: e.get('tags', {}) for e in E if e['type'] == 'node'}
    at = lambda x, z: float(nd.map_coordinates(ground, [[(z - z0) / G], [(x - x0) / G]], order=1, mode='nearest')[0])
    lifts, runs, houses, water = [], [], [], []
    for e in E:
        t = e.get('tags', {})
        if e['type'] != 'way': continue
        p = [N[k] for k in e['nodes'] if k in N]; flat = [round(v, 1) for w in p for v in w]
        if t.get('aerialway') in ('chair_lift', 'magic_carpet'):
            if at(*p[0]) > at(*p[-1]): p = p[::-1]
            lifts.append({'n': t['name'], 'k': 'carpet' if t['aerialway'] == 'magic_carpet' else 'chair', 'seats': int(t.get('aerialway:occupancy', 1)), 'p': [round(v, 1) for w in p for v in w]})
        elif t.get('piste:type') == 'downhill' and t.get('area') != 'yes':
            if at(*p[0]) < at(*p[-1]): flat = [round(v, 1) for w in p[::-1] for v in w]
            runs.append({'n': t.get('name', ''), 'd': 'glade' if 'Glade' in t.get('name', '') or t.get('piste:grooming') == 'backcountry' else t.get('piste:difficulty', 'easy'), 'p': flat})
        elif 'building' in t: houses.append({'n': t.get('name', ''), 'r': flat[:-2]})
        elif t.get('natural') == 'water': water.append(flat[:-2])
    base = min(at(*l['p'][:2]) for l in lifts)

    # ---- every descent: from a lift's top, along whatever trails lead to the run, down it, and on to a lift's foot
    import heapq
    P, Rn, Y0 = [], [], []
    def dense(p, d=8.0):
        o = [p[0]]
        for (ax, az), (bx, bz) in zip(p, p[1:]):
            k = max(1, round(math.hypot(bx - ax, bz - az) / d)); o += [(ax + (bx - ax) * i / k, az + (bz - az) * i / k) for i in range(1, k + 1)]
        return o
    pairs = lambda o: list(zip(o['p'][::2], o['p'][1::2])); span = []
    for k, r in enumerate(runs): q = dense(pairs(r)); span.append((len(P), len(P) + len(q) - 1)); P += q; Rn += [k] * len(q)
    Y0 = [at(*w) for w in P]; A = np.array(P); rn = np.array(Rn); links = [[] for _ in P]
    for i in range(len(P)):
        if i + 1 < len(P) and Rn[i] == Rn[i + 1]: links[i].append((i + 1, math.dist(P[i], P[i + 1]) * {'glade': 2.2, 'advanced': 1.35}.get(runs[Rn[i]]['d'], 1)))
        d = np.hypot(*(A - A[i]).T)
        for j in np.nonzero((d < 30) & (rn != rn[i]))[0]:
            if Y0[j] < Y0[i] + 1.5: links[i].append((int(j), 3 * float(d[j]) + 4))
    def walk(starts):
        dist, back, h = {}, {}, [(c, i, -1) for i, c in starts]; heapq.heapify(h)
        while h:
            c, i, b = heapq.heappop(h)
            if i in dist: continue
            dist[i], back[i] = c, b
            for j, w in links[i]:
                if j not in dist: heapq.heappush(h, (c + w, j, i))
        return dist, back
    def path(back, i):
        o = []
        while i >= 0: o.append(i); i = back[i]
        return o[::-1]
    feet = [l['p'][:2] for l in lifts]; routes = []
    for li, l in enumerate(lifts):
        top_ = l['p'][-2:]; d = np.hypot(*(A - top_).T); D, B = walk([(int(i), 2 * float(d[i])) for i in np.nonzero(d < (70 if l['k'] == 'chair' else 30))[0]])
        for k, r in enumerate(runs):
            if not r['n'] or (l['k'] == 'carpet') != (r['n'] == 'Carpet Run'): continue
            s0, s1 = span[k]; first = next((i for i in range(s0, min(s1, s0 + 6)) if i in D), None)
            if first is None or D[first] > 1500: continue
            D2, B2 = walk([(s1, 0)]); best = min(((D2[i] + 4 * math.dist(P[i], f), i, f) for i in D2 for f in feet[:3 if l['k'] == 'chair' else 4] if math.dist(P[i], f) < 90), default=None)
            if not best: print('no way down from', r['n']); continue
            q = [tuple(top_)] + [P[i] for i in path(B, first)] + [P[i] for i in range(first + 1, s1 + 1)] + [P[i] for i in path(B2, best[1])[1:]] + [tuple(best[2])]
            q = dense([w for i, w in enumerate(q) if i == 0 or w != q[i - 1]], 4); a_ = nd.gaussian_filter1d(np.array(q), 2.2, axis=0, mode='nearest')[::2]; a_[0] = q[0]; y = [at(*w) for w in a_]
            routes.append({'lift': li, 'run': k, 'p': [tuple(map(float, w)) for w in a_], 'pre': round(D[first]), 'len': round(float(np.hypot(*np.diff(a_, axis=0).T).sum())), 'drop': round(y[0] - y[-1]), 'up': round(sum(max(0, b - a) for a, b in zip(y, y[1:])))})

    # ---- trees: tops of the canopy, all of them near a trail or a lift, thinned out in the woods between
    H = 1.5; m = int((x1 - x0) / H); up = (C != 2) & (X > x0) & (X < x1) & (Z > z0) & (Z < z1); hgt = Y - nd.map_coordinates(ground, [(Z - z0) / G, (X - x0) / G], order=1, mode='nearest')
    top, cnt, gc = np.zeros((m, m), 'f4'), np.zeros((m, m), 'f4'), np.zeros((m, m), 'f4'); inb = (X > x0) & (X < x1) & (Z > z0) & (Z < z1); I, J = ((X - x0) / H).astype(int), ((Z - z0) / H).astype(int)
    np.maximum.at(top, (J[up], I[up]), hgt[up]); np.add.at(cnt, (J[inb], I[inb]), 1); lo = inb & (hgt < .8); np.add.at(gc, (J[lo], I[lo]), 1); top = np.clip(top, 0, 32)
    def near(lines, r):
        k = np.ones((m, m), bool)
        for L in lines:
            for (ax, az), (bx, bz) in zip(L, L[1:]):
                for t in np.linspace(0, 1, max(2, int(math.hypot(bx - ax, bz - az) / H))): k[min(m - 1, max(0, int((az + (bz - az) * t - z0) / H))), min(m - 1, max(0, int((ax + (bx - ax) * t - x0) / H)))] = False
        return nd.distance_transform_edt(k) * H < r
    pts = lambda o: list(zip(o['p'][::2], o['p'][1::2])); lines, trails = [pts(l) for l in lifts], [pts(r) for r in runs]
    top[near(lines, 8)] = 0; sf = nd.gaussian_filter(top, 1.1); jj, ii = np.nonzero((sf == nd.maximum_filter(sf, 5)) & (sf > 2.6)); hs = nd.maximum_filter(top, 3)[jj, ii]
    close = near(trails + lines, 42); mid = near(trails + lines, 130); line = near([t for t, r in zip(trails, runs) if r['d'] != 'glade'], 4.5) | near([w['p'] for w in routes], 3.2)
    thin = nd.uniform_filter(gc, 9) / np.maximum(nd.uniform_filter(cnt, 9), 1e-3); rnd, taken, trees = random.Random(3), {}, []
    letters = sorted(set(WOODS + WOODS_GREEN)); ever_cut = np.quantile(thin[jj, ii], .42)
    for o in np.argsort(-hs):
        y, x, h = jj[o], ii[o], float(hs[o])
        if line[y, x]: continue
        px, pz = x0 + (x + .5) * H, z0 + (y + .5) * H; gap = 1.0 if close[y, x] else 1.7 if mid[y, x] else 2.7; r = max(1.7, .9 + .16 * h) * gap; key = (int(px // 12), int(pz // 12))
        if any(math.hypot(px - w[0], pz - w[1]) < .8 * (r + w[2]) for u in (-1, 0, 1) for v in (-1, 0, 1) for w in taken.get((key[0] + u, key[1] + v), [])): continue
        taken.setdefault(key, []).append((px, pz, r)); ev = thin[y, x] < ever_cut or rnd.random() < max(0, (at(px, pz) - base - 180) / 500); trees.append((round(px), round(pz), round(min(24, h)), rnd.choice(WOODS_GREEN if ev else WOODS)))
    open_ = nd.gaussian_filter((nd.maximum_filter(top, 3) < 2.2).astype('f4'), 1.2)
    small = Image.fromarray((np.clip(open_, 0, 1) * 9).astype('uint8')).resize((380, 380), Image.BILINEAR)

    # ---- the country beyond, as bake_horizon.py makes it
    R = np.concatenate([[1080], np.geomspace(1180, 60000, 59)]); az = np.arange(400) * 2 * np.pi / 400; r, t = np.meshgrid(R, az, indexing='ij'); hx, hz = r * np.sin(t), -r * np.cos(t)
    def sample(x, z, zoom):
        lo_, la = LON + x / KX, np.radians(LAT - z / KZ); k = 2 ** zoom; u, v = (lo_ + 180) / 360 * k, (1 - np.arcsinh(np.tan(la)) / np.pi) / 2 * k; u0, v0 = int(u.min()), int(v.min()); nu, nv = int(u.max()) - u0 + 1, int(v.max()) - v0 + 1; big = np.zeros((nv * 256, nu * 256), 'f4')
        def get(w):
            i, j = w % nu, w // nu; b = subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '40', f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{u0 + i}/{v0 + j}.png'], capture_output=True, check=True).stdout
            p = np.asarray(Image.open(io.BytesIO(b)).convert('RGB'), 'f4'); big[j * 256:j * 256 + 256, i * 256:i * 256 + 256] = p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768
        with ThreadPoolExecutor(8) as ex: list(ex.map(get, range(nu * nv)))
        return nd.map_coordinates(big, [(v - v0) * 256 - .5, (u - u0) * 256 - .5], order=1, mode='nearest')
    nr = R < 6500; far = np.concatenate([sample(hx[nr], hz[nr], 13), sample(hx[~nr], hz[~nr], 10)]) - base - r * r / (2 * 6371000 * 1.16)

    dm = np.round((ground[::2, ::2] - base) * 10).astype(int); step = np.diff(dm, axis=1, prepend=0)
    out = {'center': [LAT, LON], 'terrain': {'x0': x0, 'z0': z0, 'd': G * 2, 'n': dm.shape[0], 'h': step.ravel().tolist()}, 'lifts': lifts, 'runs': runs, 'routes': [{**w, 'p': [round(v, 1) for q_ in w['p'] for v in q_]} for w in routes], 'houses': houses, 'water': water,
           'trees': [v for w in trees for v in w[:3]], 'sp': ''.join(w[3] for w in trees), 'open': ''.join(str(v) for v in np.asarray(small).ravel()),
           'horizon': {'r': [round(float(v)) for v in R], 'n': len(az), 'h': np.round(far).astype(int).ravel().tolist()}}
    path = os.path.join(ROOT, 'data', a.name + '-bowl.json')
    with open(path, 'w') as f: json.dump(out, f, separators=(',', ':'))
    print('base', round(base, 1), 'm; ground', dm.min() / 10, dm.max() / 10, 'trees', len(trees), letters, 'KB', os.path.getsize(path) // 1024)
    for w in routes: print(lifts[w['lift']]['n'], '|', runs[w['run']]['n'], runs[w['run']]['d'], w['pre'], w['len'], 'm, drop', w['drop'], 'climbs', w['up'])
    print(len(houses), 'buildings', [len(l['p']) // 2 for l in lifts])


if __name__ == '__main__': main()
