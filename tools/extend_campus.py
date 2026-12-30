#!/usr/bin/env python3
"""Make the baked square bigger on any side, without touching what is already inside it.

  python3 tools/extend_campus.py --name middlebury --rect=-1400,-800,800,2000 --osm full.json --scan big.npz

Adds the ground, buildings, trees and land cover of the new part (same laser scan and map as the first square), redraws
every road and path from the map with its surface, class and crossings, and keeps golf courses hole by hole (data.golf).
--osm is a saved answer of OpenStreetMap's map API for the whole rectangle (fetch_campus.osm_api); --scan holds 0.5 m
rasters over it, metres above the campus centre: g ground, t canopy, s last returns, cnt points, gc ground points.
"""
from clip_areas import clip_areas
import argparse, json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_campus as F
from bake_lidar import obb
from bake_trees import WOODS, WOODS_GREEN

G = 0.5
SURFACE = {'gravel': 'gravel', 'fine_gravel': 'gravel', 'compacted': 'gravel', 'dirt': 'dirt', 'ground': 'dirt', 'unpaved': 'gravel', 'grass': 'grass', 'wood': 'wood', 'brick': 'brick', 'paving_stones': 'brick'}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for k in ('name', 'rect', 'osm', 'scan'): ap.add_argument('--' + k, required=True)
    a = ap.parse_args(); path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', a.name + '.json')
    data = json.load(open(path)); osm = json.load(open(a.osm)); X0, Z0, X1, Z1 = map(float, a.rect.split(','))
    old = data.get('core') or [data['terrain']['x0'], data['terrain']['z0'], -data['terrain']['x0'], -data['terrain']['z0']]; data['core'] = old
    core = lambda x, z: old[0] <= x <= old[2] and old[1] <= z <= old[3]
    within = lambda x, z: X0 <= x <= X1 and Z0 <= z <= Z1
    proj = F.Proj(*data['center']); S = np.load(a.scan); g, t, s, cnt, gc = (S[k] for k in ('g', 't', 's', 'cnt', 'gc')); H, W = g.shape

    # ---- ground: the old points stay as they are
    T = data['terrain']; dx, dz = T['dx'], T['dz']; nx, nz = round((X1 - X0) / dx) + 1, round((Z1 - Z0) / dz) + 1; sm = nd.gaussian_filter(g, 3)
    xs, zs = X0 + np.arange(nx) * dx, Z0 + np.arange(nz) * dz; h = sm[np.ix_(np.clip(((zs - Z0) / G).astype(int), 0, H - 1), np.clip(((xs - X0) / G).astype(int), 0, W - 1))].astype(float)
    if T['nx'] != nx or T['nz'] != nz or T['x0'] != X0:
        i0, j0 = round((T['x0'] - X0) / dx), round((T['z0'] - Z0) / dz); h[j0:j0 + T['nz'], i0:i0 + T['nx']] = np.array(T['h']).reshape(T['nz'], T['nx'])
        data['terrain'] = {'x0': X0, 'z0': Z0, 'dx': dx, 'dz': dz, 'nx': nx, 'nz': nz, 'h': [round(float(v), 2) for v in h.ravel()]}

    # ---- the map
    nodes = {e['id']: (proj(e['lat'], e['lon']), e.get('tags', {})) for e in osm['elements'] if e['type'] == 'node'}
    ways = {e['id']: e for e in osm['elements'] if e['type'] == 'way'}; rels = [e for e in osm['elements'] if e['type'] == 'relation']
    xy = lambda ids: [nodes[i][0] for i in ids if i in nodes]
    paths, crossings = [], []
    for wid, w in ways.items():
        tg = w.get('tags') or {}; hw = tg.get('highway'); p = xy(w['nodes'])
        if tg.get('golf') == 'cartpath' and not hw: hw = 'path'
        if hw not in F.ROAD_W or (len(w['nodes']) > 3 and w['nodes'][0] == w['nodes'][-1] and tg.get('area') == 'yes') or not any(within(*q) for q in p): continue
        q = F.simplify_line(p, 0.12)
        if len(q) < 2: continue
        kind = 'steps' if hw == 'steps' else 'road' if F.ROAD_W[hw] >= 4.5 and hw != 'pedestrian' else 'path'
        one = tg.get('oneway') == 'yes'; width = F.num(tg.get('width')) or F.ROAD_W[hw]
        if one and kind == 'road' and not tg.get('width') and hw != 'service': width = min(width, 6)
        o = {'k': kind, 'w': round(width, 1), 'p': [round(v, 2) for c in q for v in c], 'id': wid}
        sf = SURFACE.get(tg.get('surface', ''));
        if not sf and hw in ('track',): sf = 'grass' if tg.get('tracktype') in ('grade4', 'grade5') or not core(*p[0]) else 'gravel'
        if not sf and hw == 'path': sf = 'dirt' if tg.get('golf') != 'cartpath' else 'gravel'
        if sf: o['s'] = sf
        if kind == 'road': o['c'] = hw
        if one: o['one'] = 1
        if tg.get('footway') == 'crossing': o['x'] = 1
        if tg.get('bridge') == 'yes': o['b'] = 1
        if tg.get('name') and kind == 'road': o['n'] = tg['name']
        paths.append(o)
    data['paths'] = paths
    data['cross'] = [round(v, 2) for (p, tg) in nodes.values() if tg.get('highway') == 'crossing' and tg.get('crossing') not in ('unmarked', 'no') and tg.get('crossing:markings') != 'no' and within(*p) for v in p]

    buildings, areas, golf = [], [], {'fairway': [], 'green': [], 'tee': [], 'bunker': [], 'holes': []}
    def feature(fid, tg, rings):
        c = np.mean(rings[0], 0)
        if tg.get('golf') in golf and tg['golf'] != 'holes':
            golf[tg['golf']].append({'r': [[round(v, 1) for q in F.simplify_ring(r, 0.25) for v in q] for r in rings], **({'ref': tg['ref']} if tg.get('ref') else {})}); return
        if tg.get('golf') == 'driving_range': golf['range'] = [round(v, 1) for q in F.simplify_ring(rings[0], .4) for v in q]
        if tg.get('leisure') == 'golf_course': golf['course'] = golf.get('course', []) + [[round(v, 1) for q in F.simplify_ring(r, 1) for v in q] for r in rings]
        if 'building' in tg and tg['building'] not in F.SKIP_BUILDING:
            if core(*c) or not within(*c): return
            r = [F.simplify_ring(q, .3) for q in rings]; A = F.signed_area(r[0])
            if abs(A) < 8: return
            r = [q if (F.signed_area(q) > 0) == (k == 0) else q[::-1] for k, q in enumerate(r)]
            b = {'id': fid, 'h': round(F.building_height(tg, abs(A)), 1), 'rings': r}
            if tg.get('name'): b['name'] = tg['name']
            if tg['building'] not in ('yes', 'university', 'college'): b['kind'] = tg['building']
            buildings.append(b); return
        k = 'field' if tg.get('landuse') in ('farmland', 'orchard') else F.area_kind(tg)
        if not k or k == 'campus' or tg.get('golf'): return
        r = [F.simplify_ring(q, .6) for q in rings]; x, z = np.array(r[0]).T
        if x.max() < X0 or x.min() > X1 or z.max() < Z0 or z.min() > Z1 or (core(x.min(), z.min()) and core(x.max(), z.max())): return
        ar = {'k': k, 'rings': [[round(v, 1) for q in rr for v in q] for rr in r]}
        if tg.get('name'): ar['name'] = tg['name']
        areas.append(ar)
    for wid, w in ways.items():
        tg = w.get('tags') or {}
        if tg.get('golf') == 'hole': golf['holes'].append({'n': int(tg['ref']), 'par': int(tg['par']), 'p': [round(v, 1) for q in xy(w['nodes']) for v in q]})
        elif tg and len(w['nodes']) > 3 and w['nodes'][0] == w['nodes'][-1] and not ('highway' in tg and tg.get('area') != 'yes'): feature(f'w{wid}', tg, [xy(w['nodes'])[:-1]])
    for e in rels:
        tg = e.get('tags', {}); mem = [(m['ref'], m.get('role')) for m in e['members'] if m['type'] == 'way' and m['ref'] in ways]
        O = F.stitch([ways[i]['nodes'] for i, r in mem if r != 'inner']); I = F.stitch([ways[i]['nodes'] for i, r in mem if r == 'inner'])
        for k, o in enumerate(O):
            o = xy(o); o = o[:-1] if o and o[0] == o[-1] else o
            if len(o) > 2: feature(f"r{e['id']}" + (f'_{k}' if k else ''), tg, [o] + ([q for q in (xy(r)[:-1] for r in I) if len(q) > 2] if k == 0 else []))
    golf['holes'].sort(key=lambda q: q['n']); 
    if golf['holes']: data['golf'] = golf
    fresh = {'areas': areas, 'terrain': data['terrain']}; clip_areas(fresh); areas = fresh['areas']; clip_areas(data)
    box = lambda a: (a['k'], *(round(f(a['rings'][0][i::2]) / 4) for f in (min, max) for i in (0, 1))); kept = [q for q in data['areas'] if not q.get('new')]; have = {box(a) for a in kept}
    data['areas'] = kept + [{**q, 'new': 1} for q in areas if box(q) not in have]

    # ---- buildings measured by the scan
    height = s - g; built = np.zeros((H, W), bool)
    def mask(r, grow=0):
        x, z = np.array(r).T; i0, j0 = int((x.min() - X0) / G) - 12, int((z.min() - Z0) / G) - 12; w, d = int((x.max() - x.min()) / G) + 26, int((z.max() - z.min()) / G) + 26
        im = Image.new('1', (w, d)); ImageDraw.Draw(im).polygon([((u - X0) / G - i0 - .5, (v - Z0) / G - j0 - .5) for u, v in r], fill=1); return np.array(im), i0, j0
    for b in buildings:
        m, i0, j0 = mask(b['rings'][0]); d, w = m.shape
        if i0 < 0 or j0 < 0 or i0 + w > W or j0 + d > H: b['drop'] = 1; continue
        Sl = slice(j0, j0 + d), slice(i0, i0 + w); up = np.where(height[Sl] > 2, 1., -1.)
        v, dj, di = max((up[np.roll(m, (dj, di), (0, 1))].sum() - .05 * math.hypot(di, dj) * m.sum() ** .5, dj, di) for dj in range(-8, 9) for di in range(-8, 9)); m2 = np.roll(m, (dj, di), (0, 1))
        if (height[Sl][m2] > 1.8).mean() > .5:
            m = m2; b['rings'] = [[(x + di * G, z + dj * G) for x, z in r] for r in b['rings']]
            core_ = nd.binary_erosion(m, iterations=1) & (height[Sl] > 1.5); jj, ii = np.nonzero(core_); y = s[Sl][core_]; X, Z = X0 + (i0 + ii + .5) * G, Z0 + (j0 + jj + .5) * G
            cx, cz, ux, uz, L, B = obb(np.array(b['rings'][0])); q = np.abs(-(X - cx) * uz + (Z - cz) * ux); fit = {}
            for nm, f in (('flat', np.zeros(len(y))), ('gabled', 1 - q / (B / 2)), ('hipped', np.minimum(B / 2 - q, L / 2 - np.abs((X - cx) * ux + (Z - cz) * uz)) / (B / 2))):
                A = np.stack([np.ones(len(y)), f], 1); (e, r) = np.linalg.lstsq(A, y, rcond=None)[0]; fit[nm] = (np.abs(y - e - r * f).mean() + (.08 if nm != 'flat' else 0), e, r if nm != 'flat' else 0)
            nm = min(fit, key=lambda k: fit[k][0] if fit[k][2] > .4 or k == 'flat' else 9); _, e, r = fit[nm]; b['eave'], b['top'] = round(float(e), 1), round(float(e + r), 1)
            if nm != 'flat': b['roof'] = nm
            b['h'] = round(max(2., b['top'] - float(np.median(g[Sl][m]))), 1)
        else: b['unseen'] = 1
        built[Sl] |= m
        print(b['id'], b.get('name', ''), b.get('kind', ''), [round(v) for v in np.mean(b['rings'][0], 0)], b['h'], b.get('roof', 'flat'), 'UNSEEN' if b.pop('unseen', 0) else '')
    buildings = [b for b in buildings if not b.pop('drop', 0)]
    for b in buildings: b['rings'] = [[round(float(v), 1) for q in r for v in q] for r in b['rings']]; b['new'] = 1
    data['buildings'] = [b for b in data['buildings'] if not b.get('new')] + buildings

    # ---- trees outside the old square, as in bake_lidar.py
    L = data['lidar']; L.pop('sp2', None); n0 = L.setdefault('core', len(L['trees']) // 4); L['trees'] = L['trees'][:n0 * 4]; L['sp'] = L['sp'][:n0]
    chm = np.clip(t - g, 0, 45); chm[nd.binary_dilation(built, iterations=4)] = 0; chm[nd.uniform_filter((chm > 2.5).astype('f4'), 7) < .45] = 0
    c0, r0 = int((old[0] - X0) / G), int((old[1] - Z0) / G); chm[r0:r0 + int((old[3] - old[1]) / G), c0:c0 + int((old[2] - old[0]) / G)] = 0
    sf = nd.gaussian_filter(chm, 1.6); jj, ii = np.nonzero((sf == nd.maximum_filter(sf, 9)) & (sf > 3.5) & (chm > 0)); hs = nd.maximum_filter(chm, 5)[jj, ii]; o = np.argsort(-hs)
    th = nd.uniform_filter(gc.astype('f4'), 7) / np.maximum(nd.uniform_filter(cnt.astype('f4'), 7), 1e-3); taken, rnd, n = {}, random.Random(8), 0
    for j, i, hh in zip(jj[o], ii[o], hs[o]):
        x, z = X0 + (i + .5) * G, Z0 + (j + .5) * G; r = min(6., max(1.6, .9 + .2 * hh)); key = (int(x // 8), int(z // 8))
        if any(math.hypot(x - q[0], z - q[1]) < .78 * (r + q[2]) for a_ in (-1, 0, 1) for b_ in (-1, 0, 1) for q in taken.get((key[0] + a_, key[1] + b_), [])): continue
        taken.setdefault(key, []).append((x, z, r)); ev = int(th[j, i] < .08); L['trees'] += [round(x, 1), round(z, 1), round(float(hh), 1), ev]; L['sp'] += rnd.choice(WOODS_GREEN if ev else WOODS); n += 1
    with open(path + '.tmp', 'w') as f: json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    os.replace(path + '.tmp', path)
    print(len(buildings), 'buildings', len(paths), 'paths', len(data['cross']) // 2, 'crossings', len(areas), 'areas', n, 'trees', {k: len(v) for k, v in golf.items()}, os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__': main()
