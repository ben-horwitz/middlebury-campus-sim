#!/usr/bin/env python3
"""Give every tree its species group, and add young trees the laser scan missed. Stored in data/<name>.json (lidar.sp).

  python3 tools/bake_trees.py --name middlebury

Run it after tools/bake_lidar.py; it can be run again. Species come from Middlebury College's public campus tree map
(about 2,500 trees, by its arborist), matched one to one with the scanned trees by distance, height and evergreen or not.
Trees nobody mapped (woods, town gardens) get a species at random in the proportions of a western Vermont wood.
Only the species group and position are kept.
"""
import argparse, collections, json, math, os, random, re, subprocess, urllib.parse
import numpy as np
from scipy import ndimage as nd
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'https://services1.arcgis.com/jOKMO9vKmc98J4JC/arcgis/rest/services/campus_trees_view/FeatureServer/0/query?'
CREDIT = 'Tree species: Middlebury College campus tree map'
# one letter per group (src/trees.js SPECIES); the first pattern that matches wins
GROUPS = [('l', 'larch|tamarack|cypress|redwood|metasequoia'), ('p', 'pine'), ('h', 'hemlock|cedar|arborvitae|juniper|yew'), ('s', 'spruce|fir'),
          ('b', 'birch'), ('c', 'crab|apple|pear|cherry|plum|haw|shadblow|serviceberry|redbud|dogwood|lilac|magnolia|hornbeam|mt\\.? ash|mountain ash|amur maple|japanese|paperbark|hedge maple|three'),
          ('r', 'red ?-?p?o?i?n?t?e? maple|redpoint|autumn blaze|sienna|armstrong|matador|october glory|freeman|celebration'), ('n', 'norway|silver maple|crimson|sycamore maple'),
          ('m', 'maple'), ('o', 'oak|beech'), ('a', 'ash'), ('e', 'elm|zelkova|hackberry'), ('g', 'locust|coffee|yellowwood')]  # else 't': linden, sycamore, walnut and others
WOODS = 'mmmmmmmaaaarrrrbbboooeettgn'; WOODS_GREEN = 'ppppphhhs'


def heights(path, hw, hd):
    """Canopy height above ground, from the laser scan, as a function of x, z (the highest within ~1.5 m)."""
    d = np.load(path); p, c = d['p'], d['c']; W, D = round(2 * hw), round(2 * hd)
    i, j = np.floor(p[0] + hw).astype(int), np.floor(p[1] + hd).astype(int); ok = (i >= 0) & (i < W) & (j >= 0) & (j < D) & ~np.isin(c, [7, 18]); k = j * W + i
    top = np.full(W * D, -1e9, 'f4'); np.maximum.at(top, k[ok], p[2][ok]); low = np.full(W * D, np.inf, 'f4'); g = ok & (c == 2); np.minimum.at(low, k[g], p[2][g])
    top, low = top.reshape(D, W), low.reshape(D, W); low = low[tuple(nd.distance_transform_edt(np.isinf(low), return_distances=False, return_indices=True))]
    h = nd.maximum_filter(np.where(top < -1e8, 0, top - low), 3)
    return lambda x, z: float(h[min(D - 1, max(0, int(z + hd))), min(W - 1, max(0, int(x + hw)))])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--name', required=True); a = ap.parse_args()
    path = os.path.join(ROOT, 'data', a.name + '.json')
    with open(path) as f: data = json.load(f)
    lat0, lon0 = data['center']; kx = 111320.0 * math.cos(math.radians(lat0)); L = data['lidar']
    real = [L['trees'][i:i + 4] for i in range(0, len(L['trees']), 4)][:L.get('scanned')]
    rows, off = [], 0
    while True:
        q = urllib.parse.urlencode(dict(where='1=1', outFields='COMMON_NAM', outSR=4326, f='json', resultOffset=off, resultRecordCount=1000))
        j = json.loads(subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '60', URL + q], capture_output=True, check=True).stdout)
        rows += [(x['attributes']['COMMON_NAM'] or '', x['geometry']) for x in j['features'] if x.get('geometry')]; off += len(j['features'])
        if not j.get('exceededTransferLimit'): break
    group = lambda n: next((g for g, p in GROUPS if re.search(p, re.sub(r'\s+', ' ', n.lower()))), 't')
    T = np.array(real, float); M = np.array([((g['x'] - lon0) * kx, -(g['y'] - lat0) * 110574.0) for _, g in rows]); G = [group(n) for n, _ in rows]
    ok = (np.abs(M) < -data['terrain']['x0'] - 5).all(1); M, G = M[ok], [g for g, k in zip(G, ok) if k]
    near = cKDTree(T[:, :2])
    shift = max(((near.query(M + (u, v))[0] < 2).mean(), u, v) for u in range(-6, 7) for v in range(-6, 7))[1:]; M = M + shift  # the map's datum sits a little off
    canopy = heights(os.path.join(ROOT, '.lidar', a.name + '.npz'), *(-data['terrain'][k] for k in ('x0', 'z0')))
    tall = np.array([canopy(*q) for q in M]); pairs = near.query_ball_point(M, 7); evergreen = set('phs')
    cost = np.full((len(M), len(T)), 99.0, 'f4')
    for i, c in enumerate(pairs):
        for k in c: cost[i, k] = math.hypot(*(M[i] - T[k, :2])) + (3 if (G[i] in evergreen) != bool(T[k, 3]) else 0) + 0.25 * abs(tall[i] - T[k, 2])
    sp, r = [''] * len(T), random.Random(4); added = []; hit = set()
    for i, k in zip(*linear_sum_assignment(cost)):
        if cost[i, k] < 9: sp[k] = G[i]; hit.add(i)
    solid = [np.array(b['rings'][0]).reshape(-1, 2) for b in data['buildings']]; centre = cKDTree([q.mean(0) for q in solid])
    def indoors(p):
        for n in centre.query(p, 6)[1]:
            q = solid[n]; x, z = q.T; x2, z2 = np.roll(q, 1, 0).T
            with np.errstate(divide='ignore', invalid='ignore'):
                if (((z > p[1]) != (z2 > p[1])) & (p[0] < (x2 - x) * (p[1] - z) / (z2 - z) + x)).sum() % 2: return True
        return False
    for i, p in enumerate(M):  # on the map but not in the scan: young, or planted since
        if i in hit or indoors(p) or near.query(p)[0] < 1.5: continue
        added.append([round(float(p[0]), 1), round(float(p[1]), 1), round(min(tall[i], 24) * 0.92, 1) if tall[i] > 4 else round(r.uniform(2.8, 4.5), 1), int(G[i] in evergreen)]); sp.append(G[i])
    for k, t in enumerate(real): sp[k] = sp[k] or r.choice(WOODS_GREEN if t[3] else WOODS if t[2] > 6 else 'cccmrb')
    L['trees'] = [v for t in real + added for v in t]; L['scanned'] = len(real); L['sp'] = ''.join(sp)
    if CREDIT not in data['credits']: data['credits'].append(CREDIT)
    with open(path + '.tmp', 'w') as f: json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    os.replace(path + '.tmp', path)
    print(len(M), 'mapped trees,', len(hit), 'matched to the scan,', len(added), 'added,', len(sp), 'in all', dict(collections.Counter(G)))


if __name__ == '__main__': main()
