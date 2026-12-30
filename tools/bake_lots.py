#!/usr/bin/env python3
"""Work out the parking spaces of every mapped lot and write them to data/<name>-style.json (ground.stalls).

OpenStreetMap has the outline of each lot and the driving aisles through it, not the spaces. Spaces are 2.6 x 5.3 m,
square to the aisle on both sides of it, kept only where the whole space lies on the lot, clear of every other aisle,
walk and building. Lots with no mapped aisle get a row along each long edge.
Each row: [x, z, ux, uz, n, width, depth]: first corner, direction along the aisle, how many; the spaces lie to its right.
  python3 tools/bake_lots.py --name middlebury --osm full.json
"""
import argparse, json, math
ap = argparse.ArgumentParser(); ap.add_argument('--name', default='middlebury'); ap.add_argument('--osm', required=True); a = ap.parse_args()
D = json.load(open(f'data/{a.name}.json')); S = json.load(open(f'data/{a.name}-style.json')); W, DEEP, HALF = 2.6, 5.3, 3.1
osm = json.load(open(a.osm))['elements']; tags = {e['id']: e.get('tags', {}) for e in osm if e['type'] == 'way'}
pts = lambda r: [(r[i], r[i + 1]) for i in range(0, len(r), 2)]
def inside(rings, x, z):
    c = False
    for r in rings:
        for i in range(len(r)):
            (x0, z0), (x1, z1) = r[i - 1], r[i]
            if (z0 > z) != (z1 > z) and x < (x1 - x0) * (z - z0) / (z1 - z0) + x0: c = not c
    return c
def dist(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz or 1))); return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz)
area = lambda r: abs(sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r))) / 2)
lots = [([pts(r) for r in v['rings']], v.get('name')) for v in D['areas'] if v['k'] == 'paving' and not v.get('joint') and not v.get('c') and area(pts(v['rings'][0])) > 300 and v.get('name') != 'Frog Hollow Alley']
blds = [[pts(r) for r in b['rings']] for b in D['buildings']]
def segs(paths): return [(p, q[i], q[i + 1]) for p in paths for q in [pts(p['p'])] for i in range(len(q) - 1) if math.hypot(q[i][0] - q[i + 1][0], q[i][1] - q[i + 1][1]) > 0.1]
roads, walks = segs([p for p in D['paths'] if p['k'] == 'road']), segs([p for p in D['paths'] if p['k'] != 'road'])
rows, taken = [], []
for lot, name in lots:
    x0, x1 = min(p[0] for p in lot[0]), max(p[0] for p in lot[0]); z0, z1 = min(p[1] for p in lot[0]), max(p[1] for p in lot[0])
    near = lambda s, m=9: min(s[1][0], s[2][0]) < x1 + m and max(s[1][0], s[2][0]) > x0 - m and min(s[1][1], s[2][1]) < z1 + m and max(s[1][1], s[2][1]) > z0 - m
    rd, wk = [s for s in roads if near(s)], [s for s in walks if near(s)]; bl = [b for b in blds if min(p[0] for p in b[0]) < x1 and max(p[0] for p in b[0]) > x0 and min(p[1] for p in b[0]) < z1 and max(p[1] for p in b[0]) > z0]
    def free(q, own=None):  # q: four corners
        c = (sum(p[0] for p in q) / 4, sum(p[1] for p in q) / 4); P = q + [c] + [((q[i][0] + q[i - 1][0]) / 2, (q[i][1] + q[i - 1][1]) / 2) for i in range(4)]
        if sum(inside(lot, c[0] + (p[0] - c[0]) * 0.93, c[1] + (p[1] - c[1]) * 0.93) for p in P) < 9: return False
        if any(dist(p, s[1], s[2]) < 2.7 for s in rd for p in P) or any(dist(p, s[1], s[2]) < 1.0 for s in wk for p in P): return False
        if any(inside(b, *p) for b in bl for p in P): return False
        return all(math.hypot(c[0] - t[0], c[1] - t[1]) > 2.45 and not (abs((c[0] - t[0]) * t[2] + (c[1] - t[1]) * t[3]) < W - 0.1 and abs(-(c[0] - t[0]) * t[3] + (c[1] - t[1]) * t[2]) < DEEP - 0.1) for t in taken)
    def row(A, B, off):  # along A to B, spaces to the right from `off`
        L = math.hypot(B[0] - A[0], B[1] - A[1]); ux, uz = (B[0] - A[0]) / L, (B[1] - A[1]) / L; n = int(L / W); s0 = (L - n * W) / 2; run = []
        at = lambda s, d: (A[0] + ux * s - uz * d, A[1] + uz * s + ux * d)
        for k in range(n + 1):
            s = s0 + k * W; q = [at(s, off), at(s + W, off), at(s + W, off + DEEP), at(s, off + DEEP)]; ok = k < n and free(q)
            if ok: run.append(s); c = at(s + W / 2, off + DEEP / 2); taken.append((c[0], c[1], ux, uz))
            elif run:
                if len(run) > 1: p = at(run[0], off); rows.append([round(p[0], 2), round(p[1], 2), round(ux, 4), round(uz, 4), len(run), W, DEEP])
                run = []
    before = len(taken); mine = sorted([s for s in rd if inside(lot, (s[1][0] + s[2][0]) / 2, (s[1][1] + s[2][1]) / 2)], key=lambda s: (tags.get(s[0]['id'], {}).get('service') != 'parking_aisle', -math.hypot(s[1][0] - s[2][0], s[1][1] - s[2][1])))
    for p, A, B in mine:
        if math.hypot(A[0] - B[0], A[1] - B[1]) < 7: continue
        row(A, B, HALF); row(B, A, HALF)
    r = lot[0]; ed = sorted([(r[i - 1], r[i]) for i in range(len(r))], key=lambda e: -math.hypot(e[0][0] - e[1][0], e[0][1] - e[1][1]))
    for A, B in ed:
        if math.hypot(A[0] - B[0], A[1] - B[1]) < 10: continue
        m = ((A[0] + B[0]) / 2, (A[1] + B[1]) / 2); l = math.hypot(B[0] - A[0], B[1] - A[1]); n = (-(B[1] - A[1]) / l, (B[0] - A[0]) / l)
        if not inside(lot, m[0] + n[0] * 0.6, m[1] + n[1] * 0.6): A, B, n = B, A, (-n[0], -n[1])
        if not inside(lot, m[0] + n[0] * 10, m[1] + n[1] * 10): continue  # too narrow to back out of
        row(A, B, 0.15)
    print(name, round(area(lot[0])), 'm2', len(taken) - before, 'spaces')
for h in S['ground'].get('stallsByHand', []): rows += h['rows']  # lots laid out by hand from the aerial
rows = [r for r in rows if not any(x0 < r[0] < x1 and z0 < r[1] < z1 for x0, z0, x1, z1 in S['ground'].get('noStalls', []))]  # paved, but nobody parks there
S['ground']['stalls'] = rows; json.dump(S, open(f'data/{a.name}-style.json', 'w'), separators=(',', ':'), ensure_ascii=False); print(len(rows), 'rows', sum(r[4] for r in rows), 'spaces')
