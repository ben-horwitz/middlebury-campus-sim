#!/usr/bin/env python3
"""Trim every mapped area to the map's rectangle plus a margin. A creek is mapped for miles; outlines that long lose
precision when the browser fills them and the water spills over dry streets. Safe to run again.

    python3 tools/clip_areas.py data/middlebury.json
"""
import json, sys


def clip(ring, lo, hi, axis):
    """Sutherland-Hodgman against lo <= p[axis] <= hi."""
    for keep, at in ((lambda v: v >= lo, lo), (lambda v: v <= hi, hi)):
        out = []
        for i, b in enumerate(ring):
            a = ring[i - 1]
            if keep(a[axis]) != keep(b[axis]):
                t = (at - a[axis]) / (b[axis] - a[axis])
                q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
                q[axis] = at
                out.append(q)
            if keep(b[axis]):
                out.append(b)
        ring = out
        if len(ring) < 3:
            return []
    return ring


def clip_areas(data, margin=60):
    x0, z0, x1, z1 = rect(data)
    kept, cut = [], 0
    for a in data['areas']:
        rings = []
        for i, r in enumerate(a['rings']):
            q = [[r[k], r[k + 1]] for k in range(0, len(r), 2)]
            n = len(q)
            if any(not (x0 - margin <= x <= x1 + margin and z0 - margin <= z <= z1 + margin) for x, z in q):
                q = clip(clip(q, x0 - margin, x1 + margin, 0), z0 - margin, z1 + margin, 1)
                cut += 1
            if len(q) < 3:
                if i == 0:
                    break
                continue
            rings.append([round(v, 1) for p in q for v in p])
        if rings:
            kept.append({**a, 'rings': rings})
    print(f"trimmed {cut} outlines, dropped {len(data['areas']) - len(kept)} areas off the map")
    data['areas'] = kept


def rect(data):
    t = data['terrain']
    return t['x0'], t['z0'], t['x0'] + (t['nx'] - 1) * t['dx'], t['z0'] + (t['nz'] - 1) * t['dz']


if __name__ == '__main__':
    with open(sys.argv[1]) as f:
        d = json.load(f)
    clip_areas(d)
    with open(sys.argv[1], 'w') as f:
        json.dump(d, f, separators=(',', ':'), ensure_ascii=False)
