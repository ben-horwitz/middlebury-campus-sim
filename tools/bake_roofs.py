#!/usr/bin/env python3
"""Turn the measured roof grids in data/<name>.json (b.grid) into clean flat planes with straight ridges, hips and steps.

  pip install numpy scipy pillow shapely
  python3 tools/bake_roofs.py --name middlebury      # last: after bake_lidar.py and bake_ortho.py

Works in each building's own axes. Planes are flat or fall along one of the two axes, the way these roofs were built:
they are found in the laser scan one at a time (RANSAC), cells are shared out between them with a smoothness term, and
where two sloping planes meet the seam is cut along their true intersection. Writes b.faces and b.walls, or for houses that are a few plain wings b.boxes:
  faces  [[a, bx, bz, colour, x, z, x, z, ...], ...]          height = a + bx * x + bz * z over the polygon
  boxes  [[cx, cz, ux, uz, length, width, eave, ridge, hipped], ...]      ridge along (ux, uz)
  walls  [x0, z0, x1, z1, top0, top1, foot0, foot1, ...]      foot null: down to the ground
"""
import argparse, json, math, multiprocessing as mp, os, warnings
import numpy as np, shapely
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from shapely.geometry import Polygon, box, LineString, Point, MultiPolygon
from shapely.ops import unary_union
from shapely.affinity import affine_transform
from shapely.strtree import STRtree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
G, C = 0.5, 0.5
warnings.filterwarnings('ignore', message='Polyfit may be poorly')
LEAF = 0.16   # share of laser echoes that were followed by another: leaves let the pulse through, roofs do not


def clean(g):
    """Valid, polygons only, on a 1 mm grid: keeps shapely's overlays from tripping over slivers."""
    g = shapely.make_valid(g); return shapely.set_precision(unary_union([q for q in getattr(g, 'geoms', [g]) if q.area > 1e-4 and 'Polygon' in q.geom_type]), .001)

def polys(g): return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > 0.02]

def axes(r):
    v = np.roll(r, -1, 0) - r; L = np.hypot(*v.T); a = np.arctan2(v[:, 1], v[:, 0])
    best = max(np.arange(0, 90, .5), key=lambda d: (L * np.maximum(0, np.cos(4 * (a - math.radians(d)))) ** 8).sum())
    return math.cos(math.radians(best)), math.sin(math.radians(best))

def fit(s, t, y, kind):
    """a + g * s (kind 1), a + g * t (kind 2) or a (kind 0), trimmed."""
    k = np.ones(len(y), bool); q = s if kind == 1 else t
    for _ in range(3):
        if kind == 0: a, g = float(np.median(y[k])), 0.0
        else: g, a = np.polyfit(q[k], y[k], 1)
        r = np.abs(y - a - (g * q if kind else 0)); k = r <= max(0.12, np.quantile(r, .85))
    return (a, g if kind == 1 else 0.0, g if kind == 2 else 0.0)

def planes(H, M, S, T, rng, tol=0.28, steep=1.9, lid=1e9):
    val = lambda p: p[0] + p[1] * S + p[2] * T
    free, out = M.copy(), []; ds, dt = nd.sobel(nd.median_filter(H, 5), 1) / (8 * C), nd.sobel(nd.median_filter(H, 5), 0) / (8 * C)
    need = max(24, min(60, M.sum() * .012))
    for _ in range(40):
        jj, ii = np.nonzero(free)
        if len(jj) < need: break
        best = (0, None)
        for n in rng.choice(len(jj), min(60, len(jj)), False):
            j, i = jj[n], ii[n]; w = np.s_[max(0, j - 3):j + 4, max(0, i - 3):i + 4]; m = free[w]
            if m.sum() < 12: continue
            gs, gt = abs(np.median(ds[w][m])), abs(np.median(dt[w][m])); kind = 0 if max(gs, gt) < .10 else 1 if gs > gt else 2
            p = fit(S[w][m], T[w][m], H[w][m], kind)
            ok = free & (np.abs(H - val(p)) < tol)
            if ok.sum() <= best[0]: continue
            lab, _k = nd.label(ok); c = lab == lab[j, i] if lab[j, i] else None
            if c is not None and c.sum() > best[0]: best = (c.sum(), c, kind)
        if best[0] < need: break
        _, c, kind = best; p = fit(S[c], T[c], H[c], kind)
        if abs(p[1] + p[2]) > steep or np.median(H[c]) > lid: free &= ~c; continue # too steep to be a roof
        if kind and abs(p[1] + p[2]) < .09: p = fit(S[c], T[c], H[c], 0)
        lab, _k = nd.label(free & (np.abs(H - val(p)) < tol * 1.2)); ids = np.bincount(lab[c & (lab > 0)]) if (c & (lab > 0)).any() else [0]
        c2 = lab == int(np.argmax(ids)) if len(ids) > 1 else c
        out.append(p); free &= ~(c2 | c)
    return out

def share(H, M, S, T, P):
    """Which plane each cell belongs to: misfit plus a price for every neighbour that disagrees."""
    cost = np.stack([np.minimum(np.abs(H - p[0] - p[1] * S - p[2] * T), 1.5) for p in P]); cost = np.stack([nd.uniform_filter(c, 3) for c in cost])
    lab = cost.argmin(0); K = np.array([[1, 2, 1], [2, 0, 2], [1, 2, 1]], 'f4')
    for w in [.03, .05, .07] + [.09] * 14:
        same = np.stack([nd.convolve(((lab == k) & M).astype('f4'), K, mode='constant') for k in range(len(P))])
        lab = (cost - w * same).argmin(0)
    for _ in range(6): # drop islands under ~6 m2
        bad = np.zeros(M.shape, bool)
        for k in range(len(P)):
            l, n = nd.label((lab == k) & M)
            if n: s = np.bincount(l.ravel()); bad |= (l > 0) & (s[l] < 26)
        if not bad.any(): break
        same = np.stack([nd.uniform_filter(((lab == k) & M & ~bad).astype('f4'), 7) for k in range(len(P))]); lab = np.where(bad, (cost * .3 - same).argmin(0), lab)
    return lab

def wings(loc, H, good, S, T, lax=False):
    """A house as a few boxes with gabled, hipped or flat roofs: [s0, s1, t0, t1, eave, ridge, across, hipped]. None when that does not fit."""
    foot = clean(Polygon(loc)); L = []
    for q in (loc[:, 0], loc[:, 1]):
        e = [q.min()]
        for v in np.sort(q):
            if v - e[-1] > .9: e.append(v)
        if q.max() - e[-1] > .3 and len(e) > 1: e[-1] = q.max()
        L.append(e[:14])
    cs, ct = L; W = np.array([[foot.intersection(box(a, c, b_, d)).area / max(1e-6, (b_ - a) * (d - c)) for a, b_ in zip(cs, cs[1:])] for c, d in zip(ct, ct[1:])])
    if not W.size: return None
    A = np.outer(np.diff(ct), np.diff(cs)); left = W * A; total = left.sum(); out = []
    while left.sum() > .06 * total and len(out) < 6:
        best = (4.0 if out else 0, None)
        for j0 in range(len(ct) - 1):
            for j1 in range(j0 + 1, len(ct)):
                for i0 in range(len(cs) - 1):
                    for i1 in range(i0 + 1, len(cs)):
                        w = np.s_[j0:j1, i0:i1]; a = A[w].sum()
                        if (W[w] * A[w]).sum() < (.78 if lax else .93) * a or min(cs[i1] - cs[i0], ct[j1] - ct[j0]) < 1.6: continue
                        v = left[w].sum() - .25 * (a - left[w].sum())
                        if v > best[0]: best = (v, (i0, i1, j0, j1))
        if best[1] is None: break
        i0, i1, j0, j1 = best[1]; out.append([cs[i0], cs[i1], ct[j0], ct[j1]]); left[j0:j1, i0:i1] = 0
    if not out or left.sum() > (.35 if lax else .25) * total: return None
    own = [good & (S > r[0]) & (S < r[1]) & (T > r[2]) & (T < r[3]) for r in out]; B, Z = [], np.full(H.shape, -1e9)
    for i, r in enumerate(out):
        m = own[i] & ~np.any([o for k, o in enumerate(own) if k != i] or [np.zeros(H.shape, bool)], axis=0)
        if m.sum() < 14: m = own[i]
        if m.sum() < 14: return None
        ds, dt = np.minimum(S - r[0], r[1] - S), np.minimum(T - r[2], r[3] - T); hs, ht = (r[1] - r[0]) / 2, (r[3] - r[2]) / 2; best = None
        for q, half, across, hip in ((dt, ht, 0, 0), (ds, hs, 1, 0), (np.minimum(ds, dt), min(hs, ht), int(hs < ht), 1), (None, 0, int(hs < ht), 0)):
            y = H[m]; k = np.ones(len(y), bool)
            for _ in range(4):
                if q is None: e, g = float(np.median(y[k])), 0.0
                else: g, e = np.polyfit(q[m][k], y[k], 1); g = float(np.clip(g, .12, 1.4)); e = float(np.median(y[k] - g * q[m][k]))
                res = np.abs(y - e - (g * q[m] if q is not None else 0)); k = res <= max(.15, np.quantile(res, .8))
            c = np.minimum(res, 1.5).mean() + (.05 if hip else 0)
            if best is None or c < best[0] - .02: best = (c, e, g, half, across, hip, q)
        _, e, g, half, across, hip, q = best; B.append([*r, e, e + max(.3, g * half), across, hip])
        Z = np.where((S > r[0]) & (S < r[1]) & (T > r[2]) & (T < r[3]), np.maximum(Z, e + (g * q if q is not None else 0)), Z)
    m = good & (Z > -1e8); err = np.abs(H - Z)[m]
    if m.sum() < 30 or np.median(err) > (1.2 if lax else .7) or (err > 1).mean() > (.6 if lax else .36): return None
    for i, a in enumerate(B): # a wing's roof runs on into the bigger roof it meets
        for j, c in enumerate(B):
            if j == i or (c[1] - c[0]) * (c[3] - c[2]) < (a[1] - a[0]) * (a[3] - a[2]) or a[5] > c[5] + .2: continue
            o, w = (2, 0) if a[6] else (0, 2)
            if min(a[w + 1], c[w + 1]) - max(a[w], c[w]) < .8 * (a[w + 1] - a[w]): continue
            if abs(a[o + 1] - c[o]) < .4: a[o + 1] += (c[o + 1] - c[o]) / 2
            if abs(a[o] - c[o + 1]) < .4: a[o] -= (c[o + 1] - c[o]) / 2
    return B, float(np.median(err)), float((err > .8).mean())

def bake(b):
    a, solid, ground, leafy, hw, hd = CTX; rng = np.random.default_rng(1); stats = []
    g = b.get('grid'); area = Polygon(np.array(b['rings'][0], float).reshape(-1, 2)).area; at = lambda m, x, z: m[min(max(int((z + hd) / G), 0), m.shape[0] - 1), min(max(int((x + hw) / G), 0), m.shape[1] - 1)]
    name = b.get('name', ''); church = 'Church' in name; house = not church and 'Hall' not in name and (area < 600 or area < 1300 and any(w in name for w in ('House', 'Suites', 'Kappa')))
    b['towers'] = [t for t in b.get('towers', []) if not house and (church or at(leafy, t[0], t[1]) < LEAF)] # a tree beside a house is not a tower
    if not b['towers']: b.pop('towers')
    if not g and not b.get('faces') and b.get('eave') is not None: # one simple roof over a footprint it does not fit
        r = np.array(b['rings'][0], float).reshape(-1, 2); f = Polygon(r).area / Polygon(r).minimum_rotated_rectangle.area
        q = [at(leafy, x, z) > LEAF for t in np.linspace(.1, .9, 7) for u in np.linspace(.1, .9, 7) for x, z in [r.min(0) + (r.max(0) - r.min(0)) * (t, u)]]
        if Polygon(r).area > 90 and (f < .9 or not b.get('roof')) or area > 40 and np.mean(q) > .12: g = {}
    if g is None or (a.only and b['id'] != a.only): return None
    rings = [np.array(r, float).reshape(-1, 2) for r in b['rings']]; ux, uz = axes(rings[0]); R = np.array([[ux, uz], [-uz, ux]])
    loc = [r @ R.T for r in rings]; foot = clean(Polygon(loc[0], loc[1:]))
    s0, t0 = np.floor(loc[0].min(0)) - 1; n, m = (np.ceil((loc[0].max(0) - [s0, t0]) / C) + 2).astype(int)
    S, T = np.meshgrid(s0 + (np.arange(n) + .5) * C, t0 + (np.arange(m) + .5) * C); X, Z = S * ux - T * uz, S * uz + T * ux
    im = Image.new('1', (n, m)); dr = ImageDraw.Draw(im)
    for k, r in enumerate(loc): dr.polygon([((q[0] - s0) / C - .5, (q[1] - t0) / C - .5) for q in r], fill=int(k == 0))
    M = np.array(im); inner = nd.binary_erosion(M, iterations=1)
    H = nd.map_coordinates(solid, [(Z + hd) / G - .5, (X + hw) / G - .5], order=1, mode='nearest'); gr = nd.map_coordinates(ground, [(Z + hd) / G - .5, (X + hw) / G - .5], order=1, mode='nearest')
    for tw in b.get('towers', []): # under a tower, the roof around it
        q, w = (X - tw[0]) * tw[2] + (Z - tw[1]) * tw[3], -(X - tw[0]) * tw[3] + (Z - tw[1]) * tw[2]
        e = (np.abs(q) < tw[5][0][0] + 1) & (np.abs(w) < tw[5][0][1] + 1); 
        if (M & ~e).any(): ix = nd.distance_transform_edt(e | ~inner, return_distances=False, return_indices=True); H = np.where(e, H[tuple(ix)], H)
    lf = nd.map_coordinates(leafy, [(Z + hd) / G - .5, (X + hw) / G - .5], order=1, mode='nearest'); good = inner & (H - gr > 2.0)
    if (good & (lf < LEAF)).sum() > max(40, .2 * good.sum()): good &= lf < LEAF # what trees cover takes the roof beside it
    if good.sum() < 40: return None
    ix = nd.distance_transform_edt(~good, return_distances=False, return_indices=True); H = nd.median_filter(H[tuple(ix)], 3) # the edge cells take the roof just inside
    low = float(np.median(gr[M])); fitted = (wings(loc[0], H, good, S, T) or wings(loc[0], H, good, S, T, True)) if house and len(loc) == 1 else None
    if fitted:
        b['boxes'] = []
        for s0_, s1_, q0, q1, e, r_, across, hip in fitted[0]:
            cs_, ct_ = (s0_ + s1_) / 2, (q0 + q1) / 2; e = max(e, low + 1.8); d = (-uz, ux) if across else (ux, uz); l, w = (q1 - q0, s1_ - s0_) if across else (s1_ - s0_, q1 - q0)
            b['boxes'].append([round(float(v), 3) for v in (cs_ * ux - ct_ * uz, cs_ * uz + ct_ * ux, *d, l, w, e, max(r_, e + .3), hip)])
        if not a.only: b.pop('grid', None); b.pop('roof', None)
        return b, [(b.get('name') or b['id'], len(b['boxes']), round(fitted[1], 2), round(fitted[2], 2))]
    P = planes(H, good, S, T, rng, .28, 1.35, np.quantile(H[good], .7) + 1.6) if house else planes(H, good, S, T, rng)
    if house and P and good.sum() < 1200: # a slab that would tower over the rest of its own footprint
        top = np.quantile(H[good], .97) + .6; P = [p for p in P if (p[0] + p[1] * S + p[2] * T)[good & (np.abs(H - p[0] - p[1] * S - p[2] * T) < .4)].max(initial=-1e9) < top] or P
    if not P: return None
    lab = share(H, M, S, T, P); used = [k for k in range(len(P)) if ((lab == k) & M).any()]
    big = nd.binary_dilation(M, iterations=3); ix = nd.distance_transform_edt(~M, return_distances=False, return_indices=True); lab = lab[tuple(ix)]
    reg = {}
    for k in used:
        q = (lab == k) & big; rects = []
        for j in range(m):
            e = np.flatnonzero(np.diff(np.r_[0, q[j].astype(int), 0]))
            rects += [box(s0 + x0 * C, t0 + j * C, s0 + x1 * C, t0 + (j + 1) * C) for x0, x1 in zip(e[::2], e[1::2])]
        reg[k] = unary_union(rects)
    h = lambda k, x, y: P[k][0] + P[k][1] * x + P[k][2] * y
    for i, k in enumerate(used): # a seam between planes that meet: cut it where they truly cross
        for l in used[i + 1:]:
            if reg[k].is_empty or reg[l].is_empty: continue
            seam = reg[k].buffer(.02).intersection(reg[l].buffer(.02))
            if seam.area < .01: continue
            d = [P[k][q] - P[l][q] for q in range(3)]; slope = math.hypot(d[1], d[2])
            if slope < .15: continue
            pts = np.array([[*g_.centroid.coords[0]] for g_ in getattr(seam, 'geoms', [seam])]); gap = np.abs(d[0] + d[1] * pts[:, 0] + d[2] * pts[:, 1]) / slope
            if np.median(gap) > 1.6: continue
            zone = clean(seam.buffer(1.8 + C, join_style=2).intersection(clean(unary_union([reg[k], reg[l]])))); both = unary_union([reg[k], reg[l]])
            cx, cy = seam.centroid.coords[0]; nx, ny = d[1] / slope, d[2] / slope; off = (d[0] + d[1] * cx + d[2] * cy) / slope; ox, oy = cx - nx * off, cy - ny * off; B = 400
            plus = Polygon([(ox - ny * B, oy + nx * B), (ox + ny * B, oy - nx * B), (ox + ny * B + nx * B, oy - nx * B + ny * B), (ox - ny * B + nx * B, oy + nx * B + ny * B)])  # where k is higher than l
            ck = np.array(reg[k].intersection(zone).centroid.coords[0]) if not reg[k].intersection(zone).is_empty else None
            if ck is None: continue
            on = (ck[0] - ox) * nx + (ck[1] - oy) * ny > 0; side = plus if on else box(-900, -900, 900, 900).difference(plus)
            mine = zone.intersection(side); reg[k] = clean(unary_union([reg[k].difference(zone), mine])); reg[l] = clean(unary_union([reg[l].difference(zone), zone.difference(side)]))
    got, faces = None, []
    for k in used:
        q = clean(clean(reg[k].buffer(-.12, join_style=2).buffer(.12, join_style=2).simplify(.38)).intersection(foot))
        if got is not None: q = q.difference(got)
        q = [e for e in polys(clean(q))]; faces += [(k, e) for e in q]; got = clean(unary_union([e for _, e in faces]))
    for e in polys(foot.difference(clean(got.buffer(.01))) if got is not None else foot): # slivers go to the neighbour they share most edge with
        if not faces: break
        i = max(range(len(faces)), key=lambda i: faces[i][1].buffer(.05).intersection(e.buffer(.05)).area); u = unary_union([faces[i][1].buffer(.012, join_style=2), e.buffer(.012, join_style=2)]).buffer(-.012, join_style=2)
        if u.geom_type == 'Polygon': faces[i] = (faces[i][0], u)
    faces = [(k, e) for k, e in faces if e.area > .3]
    if not faces: return None
    tree = STRtree([e for _, e in faces]); W_ = []
    low = float(np.median(gr[M]))
    def under(x, y):
        for i in tree.query(Point(x, y)):
            if faces[i][1].contains(Point(x, y)): return faces[i][0]
    cuts = [Point(q) for _, e in faces for r in [e.exterior, *e.interiors] for q in r.coords]
    def rim(line, k0): # split at other faces' corners, then compare heights either side
        a_, b_ = map(np.array, line.coords); L = line.length; at = sorted({0.0, L, *(round(line.project(q), 2) for q in cuts if q.distance(line) < .06)}); u = (b_ - a_) / L; nrm = np.array([u[1], -u[0]]); o = []
        for x0, x1 in zip(at, at[1:]):
            if x1 - x0 < .08: continue
            p0, p1 = a_ + u * x0, a_ + u * x1; mid = (p0 + p1) / 2; other = under(*(mid + nrm * .1)); o.append((p0, p1, other))
        return o
    for k, e in faces:
        e = Polygon(e.exterior.coords, [r.coords for r in e.interiors])
        for r, sign in [(e.exterior, 1)] + [(r, -1) for r in e.interiors]:
            q = list(r.coords); q = q if r.is_ccw == (sign > 0) else q[::-1]
            for a_, b_ in zip(q, q[1:]):
                if math.dist(a_, b_) < .06: continue
                for p0, p1, o in rim(LineString([a_, b_]), k):
                    z0, z1 = max(h(k, *p0), low + 1), max(h(k, *p1), low + 1)
                    if o is None: W_.append([p0, p1, z0, z1, None, None])
                    elif o != k:
                        f0, f1 = max(h(o, *p0), low + 1), max(h(o, *p1), low + 1)
                        if z0 + z1 - f0 - f1 > .3: W_.append([p0, p1, z0, z1, min(z0, f0) - .05, min(z1, f1) - .05])
    # join neighbouring wall pieces that run on in one line
    J_ = []
    for w in W_:
        q = J_[-1] if J_ else None
        if q and math.dist(q[1], w[0]) < .02 and (q[4] is None) == (w[4] is None) and abs(q[3] - w[2]) < .06 and (w[4] is None or abs(q[5] - w[4]) < .06):
            d0, d1 = np.subtract(q[1], q[0]), np.subtract(w[1], w[0]); l0, l1 = np.hypot(*d0), np.hypot(*d1)
            if (d0 @ d1) / (l0 * l1) > .9995 and abs((q[3] - q[2]) / l0 - (w[3] - w[2]) / l1) < .03: q[1], q[3], q[5] = w[1], w[3], w[5]; continue
        J_.append(list(w))
    back = lambda q: (q[0] * ux - q[1] * uz, q[0] * uz + q[1] * ux); r2 = lambda v: None if v is None else round(float(v), 2)
    b['walls'] = [r2(v) for w in J_ for v in (*back(w[0]), *back(w[1]), *w[2:])]; b['faces'] = []
    for k, e in faces:
        js, is_ = np.clip(((np.array([0]))), 0, 0), 0; col = -1
        if g.get('pal'): # the colour most of its cells had in the photo
            cen = affine_transform(e, [ux, -uz, uz, ux, 0, 0]); x0, y0, x1, y1 = cen.bounds; nz = len(g['c']) // g['nx']; votes = {}
            step = max(.5, math.sqrt(cen.area) / 14)
            for x in np.arange(x0, x1, step):
                for y in np.arange(y0, y1, step):
                    if cen.contains(Point(x, y)): v = g['c'][min(max(round(y - g['z0']), 0), nz - 1) * g['nx'] + min(max(round(x - g['x0']), 0), g['nx'] - 1)]; votes[v] = votes.get(v, 0) + 1
            col = int(max(votes, key=votes.get)) if votes else 0
        pl = P[k]; bx, bz = pl[1] * ux - pl[2] * uz, pl[1] * uz + pl[2] * ux
        f = [round(float(pl[0]), 3), round(float(bx), 5), round(float(bz), 5), g['pal'][col] if col >= 0 else b.get('rc', 0)]
        b['faces'].append(f + [[r2(v) for q in r.coords[:-1] for v in back(q)] for r in [e.exterior, *e.interiors]])
    err = np.abs(H - np.stack([h(k, S, T) for k in range(len(P))])[lab, np.arange(m)[:, None], np.arange(n)[None]])[good]
    stats.append((b.get('name') or b['id'], len(faces), round(float(np.median(err)), 2), round(float((err > .8).mean()), 2)))
    if not a.only: b.pop('grid', None); b.pop('roof', None)
    return b, stats

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('--name', required=True); ap.add_argument('--only')
    a = ap.parse_args(); path = os.path.join(ROOT, 'data', a.name + '.json'); data = json.load(open(path)); t = data['terrain']; hw, hd = -t['x0'], -t['z0']
    z = np.load(os.path.join(ROOT, '.lidar', a.name + '.npz')); p, c, last = z['p'], z['c'], z['last']; W, D = int(2 * hw / G), int(2 * hd / G)
    I, J = np.floor((p[0] + hw) / G).astype(int), np.floor((p[1] + hd) / G).astype(int); ok = (I >= 0) & (I < W) & (J >= 0) & (J < D) & ~np.isin(c, [7, 18]); flat = J * W + I
    def raster(m, f, start):
        m = m & ok; o = np.full(W * D, start, 'f4'); f.at(o, flat[m], p[2][m]); o[o == start] = np.nan; o = o.reshape(D, W)
        ix = nd.distance_transform_edt(np.isnan(o), return_distances=False, return_indices=True); return o[tuple(ix)]
    g0 = nd.median_filter(raster(c == 2, np.minimum, 1e9), 5); zero = float(g0[D // 2, W // 2]); ground = g0 - zero
    solid = nd.median_filter(raster(last, np.maximum, -1e9), 3) - zero
    n, k = (np.bincount(flat[m & ok], minlength=W * D).reshape(D, W).astype('f4') for m in (np.ones(len(last), bool), ~last)); leafy = nd.uniform_filter(k, 5) / np.maximum(nd.uniform_filter(n, 5), 1e-6)
    global CTX; CTX = a, solid, ground, leafy, hw, hd
    with mp.get_context('fork').Pool() as pool: got = pool.map(bake, data['buildings'], chunksize=2)
    data['buildings'] = [r[0] if r else b for r, b in zip(got, data['buildings'])]; stats = [q for r in got if r for q in r[1]]
    if a.only: print(stats); return
    json.dump(data, open(path + '.tmp', 'w'), separators=(',', ':'), ensure_ascii=False); os.replace(path + '.tmp', path)
    print(len(stats), 'roofs', sum(s[1] for s in stats), 'faces; typical misfit', np.median([s[2] for s in stats]), 'm', os.path.getsize(path) // 1024, 'KB')
    for s in sorted(stats, key=lambda s: -s[3])[:25]: print(s)

if __name__ == '__main__': main()
