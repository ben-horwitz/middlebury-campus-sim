#!/usr/bin/env python3
"""The golf course in detail: writes data/<name>-golf.json "spots" (where each tee is played from, by the scorecard's
yards) and "pads" (tees the map lacks), data/<name>-links.bin (the scanned ground on a 2 m grid) and
data/<name>-links.jpg (the colour of the rough: tall brown grass, bare ground, damp hollows).

  python3 tools/bake_golf.py --name middlebury --scan ground.npz --ortho aerial.png --at -1400,800 --px 5

ground.npz holds "g", bare-earth heights at half a metre from (-1400, -800); aerial.png is the state's orthophoto."""
import argparse, json, math
import numpy as np
from PIL import Image, ImageDraw
import scipy.ndimage as nd
Image.MAX_IMAGE_PIXELS = None
A = argparse.ArgumentParser(); A.add_argument('--name', required=True); A.add_argument('--scan', required=True); A.add_argument('--ortho', required=True); A.add_argument('--at', default='-1400,800'); A.add_argument('--px', type=float, default=5)
a = A.parse_args(); D = json.load(open(f'data/{a.name}.json')); C = json.load(open(f'data/{a.name}-golf.json')); G = D['golf']; YD = .9144
P = lambda r: [(r[i], r[i + 1]) for i in range(0, len(r), 2)]
def mid(r):
    s = x = z = 0
    for p, q in zip(r, r[1:] + r[:1]): k = p[0] * q[1] - q[0] * p[1]; s += k; x += (p[0] + q[0]) * k; z += (p[1] + q[1]) * k
    return x / (3 * s), z / (3 * s)
tees = [mid(P(t['r'][0])) for t in G['tee']]; greens = [mid(P(t['r'][0])) for t in G['green']]
def inside(r, x, z):
    on = False
    for p, q in zip(r, r[1:] + r[:1]):
        if (p[1] > z) != (q[1] > z) and x < (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]) + p[0]: on = not on
    return on

# ---- the tees: the mapped one if its yards agree with the card, else a mown pad at the card's distance along the hole
spots, pads = {t: [] for t in C['tees']}, []
for i, h in enumerate(G['holes']):
    L = P(h['p']); pin = min(greens, key=lambda q: math.dist(q, L[-1])); L = L[:-1] + [pin]
    for t in C['tees']:
        want = C['tees'][t][i] * YD; rest = sum(math.dist(p, q) for p, q in zip(L[1:], L[2:])); best = None
        for q in tees:
            u = ((L[0][0] - L[1][0]) / math.dist(L[0], L[1]), (L[0][1] - L[1][1]) / math.dist(L[0], L[1])); s = (q[0] - L[1][0]) * u[0] + (q[1] - L[1][1]) * u[1]; off = abs((q[0] - L[1][0]) * u[1] - (q[1] - L[1][1]) * u[0])
            if s > 0 and off < 34:
                e = abs(math.dist(q, L[1]) + rest - want)
                if e < 7 * YD and (best is None or e + off * .1 < best[0]): best = (e + off * .1, q)
        if best: q = best[1]
        else:
            left, k = want, len(L) - 1
            while k > 1 and left > math.dist(L[k], L[k - 1]): left -= math.dist(L[k], L[k - 1]); k -= 1
            m = left / math.dist(L[k], L[k - 1]); q = (L[k][0] + (L[k - 1][0] - L[k][0]) * m, L[k][1] + (L[k - 1][1] - L[k][1]) * m)
            u = ((L[k - 1][0] - L[k][0]) / math.dist(L[k], L[k - 1]), (L[k - 1][1] - L[k][1]) / math.dist(L[k], L[k - 1]))
            if not any(inside(P(r['r'][0]), *q) for r in G['tee']):
                near = min(((x, z, y) for x, z, y, _ in zip(*[iter(D['lidar']['trees'])] * 4)), key=lambda e: math.dist(e[:2], q))
                print(f'hole {i + 1} {t}: new pad at {q[0]:.0f}, {q[1]:.0f}; nearest tree {math.dist(near[:2], q):.0f} m'); w, l = 4.2, 5.0
                pads.append([round(v, 1) for s, e in ((-1, -1), (1, -1), (1, 1), (-1, 1)) for v in (q[0] + u[0] * l * s - u[1] * w * e, q[1] + u[1] * l * s + u[0] * w * e)])
        spots[t].append([round(q[0], 1), round(q[1], 1)])
C['spots'] = spots; C['pads'] = pads

# ---- the ground: 2 m apart, smoothed a little, snapped to the coarse lattice so the seam closes
xs = [v for k in ('fairway', 'green', 'tee', 'bunker') for e in G[k] for v in e['r'][0][::2]]; zs = [v for k in ('fairway', 'green', 'tee', 'bunker') for e in G[k] for v in e['r'][0][1::2]]
for t in spots: xs += [q[0] for q in spots[t]]; zs += [q[1] for q in spots[t]]
T = D['terrain']; sx = min(512, round(T['dx'] * (T['nx'] - 1) / 6.25)); sz = min(512, round(T['dz'] * (T['nz'] - 1) / 6.25)); cx = T['dx'] * (T['nx'] - 1) / sx; cz = T['dz'] * (T['nz'] - 1) / sz
i0, i1 = max(0, math.floor((min(xs) - 40 - T['x0']) / cx)), min(sx, math.ceil((max(xs) + 40 - T['x0']) / cx)); j0, j1 = max(0, math.floor((min(zs) - 40 - T['z0']) / cz)), min(sz, math.ceil((max(zs) + 40 - T['z0']) / cz)); N = 4 # fine cells to a coarse one: 4 suits both the full and the light version
nx, nz = (i1 - i0) * N + 1, (j1 - j0) * N + 1; X = T['x0'] + (i0 + np.arange(nx) / N) * cx; Z = T['z0'] + (j0 + np.arange(nz) / N) * cz
g = nd.gaussian_filter(np.load(a.scan)['g'].astype('f4'), 1.3); gx, gz = np.meshgrid(X, Z); h = nd.map_coordinates(g, [(gz + 800) * 2 - .5, (gx + 1400) * 2 - .5], order=1, mode='nearest')
sand = Image.new('L', (nx, nz)); w = ImageDraw.Draw(sand)
for b in G['bunker']: w.polygon([((x - X[0]) / (X[1] - X[0]), (z - Z[0]) / (Z[1] - Z[0])) for x, z in P(b['r'][0])], fill=255)
s = np.asarray(sand) > 0; was = h.copy(); lab, n = nd.label(s, np.ones((3, 3))); deep = []
for k in range(1, n + 1): # what the scan shows of each bunker, cut to at least 40 cm below its rim
    m = lab == k; rim = nd.binary_dilation(m, iterations=2) & ~m; d = float(np.median(h[rim]) - np.median(h[m])); deep.append(d); c = nd.distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1]
    if d < .4: h -= np.clip(c / 2, 0, 1) * (.4 - max(d, 0))
for px, pz in json.load(open(f'data/{a.name}-style.json')).get('ground', {}).get('ponds', []): # mapped as a bunker, really a pond: its water lies level, a little under the bank
    for b in G['bunker']:
        if inside(P(b['r'][0]), px, pz): m = Image.new('L', (nx, nz)); ImageDraw.Draw(m).polygon([((x - X[0]) / (X[1] - X[0]), (z - Z[0]) / (Z[1] - Z[0])) for x, z in P(b['r'][0])], fill=255); m = nd.binary_dilation(np.asarray(m) > 0); h[m] = np.quantile(h[nd.binary_dilation(m, iterations=2) & ~m], .15) - .12
q = np.round(h * 100).astype('<i2'); print('grid', nx, nz, 'bunkers scanned', np.round(sorted(deep), 2), 'heights', h.min(), h.max())
open(f'data/{a.name}-links.bin', 'wb').write(np.diff(q, axis=1, prepend=0).astype('<i2').tobytes())
C['links'] = {'x0': round(float(X[0]), 4), 'z0': round(float(Z[0]), 4), 'dx': (X[-1] - X[0]) / (nx - 1), 'dz': (Z[-1] - Z[0]) / (nz - 1), 'nx': nx, 'nz': nz}

# ---- the rough's colour, 2 m a pixel: shadows, trees, sand and paths taken out and filled from around them
ox, oz = map(float, a.at.split(',')); im = Image.open(a.ortho).convert('RGB'); box = [(X[0] - ox) * a.px, (Z[0] - oz) * a.px, (X[-1] - ox) * a.px, (Z[-1] - oz) * a.px]; W, H = round((X[-1] - X[0]) / 2), round((Z[-1] - Z[0]) / 2)
c = np.asarray(im.crop([round(v) for v in box]).resize((W * 2, H * 2), Image.BOX), 'f4'); L = c.sum(2) / 3; bad = (L < np.quantile(L, .16)) | (L > np.quantile(L, .955)); bad = nd.binary_dilation(bad, iterations=2)
f = np.where(bad, 0, 1).astype('f4'); out = np.zeros_like(c); have = np.zeros(f.shape, 'f4')
for sig in (1.2, 4, 10, 30): k = nd.gaussian_filter(f, sig); v = np.stack([nd.gaussian_filter(c[..., i] * f, sig) for i in range(3)], 2) / np.maximum(k, 1e-4)[..., None]; use = np.clip(k * 3, 0, 1) * (1 - have); out += v * use[..., None]; have += use
out /= np.maximum(have, 1e-3)[..., None]; Image.fromarray(np.clip(out, 0, 255).astype('u1')).resize((W, H), Image.BOX).save(f'data/{a.name}-links.jpg', quality=82)
json.dump(C, open(f'data/{a.name}-golf.json', 'w'), separators=(',', ':'), ensure_ascii=False)
