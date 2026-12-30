// solids.js: what you bump into. Every building is one or more outlines with a height map of its real roof (made from
// the triangles that are drawn, so what you see is what stops you); columns, porches and stair treads are small blocks;
// tree trunks are circles. Walking, flying and the camera all ask the same questions here.
import { inside, closest, Grid } from './geom.js';

const CELL = 0.5, AROUND = [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]];

// Heights of the drawn roof over a building, on a 0.5 m grid. tris: flat [x, y, z, ...]; from, to: which numbers
export function roofMap(P, from, to, [x0, z0, x1, z1], fallback, least = -1e9) { // least: anything lower is a doorstep, not a roof
  const w = Math.ceil((x1 - x0) / CELL) + 2, d = Math.ceil((z1 - z0) / CELL) + 2, H = new Float32Array(w * d).fill(-1e9);
  for (let t = from; t < to; t += 9) {
    const ax = P[t] - x0, ay = P[t + 1], az = P[t + 2] - z0, bx = P[t + 3] - x0, by = P[t + 4], bz = P[t + 5] - z0, cx = P[t + 6] - x0, cy = P[t + 7], cz = P[t + 8] - z0;
    const D = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(D) < 1e-3 || Math.max(ay, by, cy) < least) continue; // a wall
    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) / CELL)), i1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) / CELL)), j0 = Math.max(0, Math.ceil(Math.min(az, bz, cz) / CELL)), j1 = Math.min(d - 1, Math.floor(Math.max(az, bz, cz) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = i * CELL - ax, pz = j * CELL - az, u = (px * (cz - az) - (cx - ax) * pz) / D, v = ((bx - ax) * pz - px * (bz - az)) / D;
      if (u >= -1e-3 && v >= -1e-3 && u + v <= 1.001) { const y = ay + u * (by - ay) + v * (cy - ay), k = j * w + i; if (y > H[k]) H[k] = y; }
    }
  }
  return (x, z, highest) => { // smooth on a slope, the nearest height at a step
    const fx = Math.min(w - 1.001, Math.max(0, (x - x0) / CELL)), fz = Math.min(d - 1.001, Math.max(0, (z - z0) / CELL)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * w + i;
    const a = H[k], b = H[k + 1], c = H[k + w], e = H[k + w + 1], hi = Math.max(a, b, c, e), lo = Math.min(a, b, c, e);
    if (hi < -1e8) return fallback; if (highest) return hi;
    if (hi - lo < 1) return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v;
    const n = H[(j + Math.round(v)) * w + i + Math.round(u)]; return n < -1e8 ? hi : n;
  };
}

export function createSolids() {
  const grid = new Grid(8), trunks = new Grid(8);
  let count = 0;
  // rings: outline and holes; lo: underside; top: a height, or a function of (x, z)
  function add(rings, lo, top) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of rings[0]) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    grid.add({ rings, lo, top: typeof top === 'number' ? () => top : top, box: [x0, z0, x1, z1] }, x0 - 1, z0 - 1, x1 + 1, z1 + 1); count++;
  }
  const addTrunk = (x, z, r, y0, y1) => trunks.add({ x, z, r, y0, y1 }, x - 1, z - 1, x + 1, z + 1);

  const edge = (s, x, z) => { let best = null; for (const r of s.rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], c = closest(x, z, a[0], a[1], b[0], b[1]); if (!best || c[2] < best[2]) { c[3] = b[1] - a[1]; c[4] = a[0] - b[0]; best = c; } } return best; }; // nearest point and outward normal
  const far = (s, x, z, r) => x < s.box[0] - r || z < s.box[1] - r || x > s.box[2] + r || z > s.box[3] + r;
  // roof height just inside the wall nearest to (x, z)
  const lip = (s, e) => { const l = Math.hypot(e[3], e[4]) || 1; return s.top(e[0] - e[3] / l * 0.3, e[1] - e[4] / l * 0.3); };

  // the highest roof within reach of a ball that touches the wall there: a taller part may start just beside the corner
  const brim = (s, e, r) => { const l = Math.hypot(e[3], e[4]) || 1, nx = e[3] / l, nz = e[4] / l; let y = lip(s, e); for (const k of [-1, -0.5, 0.5, 1]) { const x = e[0] - nx * 0.3 - nz * k * r, z = e[1] - nz * 0.3 + nx * k * r; if (inside(s.rings, x, z)) y = Math.max(y, s.top(x, z, true)); } return y; };

  // The highest thing you could stand on at (x, z) without climbing above `reach`; -Infinity when there is none.
  function floor(x, z, reach) {
    let y = -Infinity;
    for (const s of grid.at(x, z)) if (!far(s, x, z, 0) && inside(s.rings, x, z)) { const t = s.top(x, z); if (t <= reach && t > y) y = t; }
    return y;
  }
  // Is a ball of radius r at (x, y, z) touching anything?
  function hit(x, y, z, r) {
    for (const s of grid.at(x, z)) {
      if (y < s.lo - r || far(s, x, z, r)) continue;
      if (inside(s.rings, x, z)) { if (y < s.top(x, z) + r) return true; for (const [a, b] of AROUND) if (y < s.top(x + a * r, z + b * r, true) || y < s.top(x + a * r * 0.5, z + b * r * 0.5, true)) return true; }
      else { const e = edge(s, x, z); if (e[2] < r * r && y < brim(s, e, r) + r * 0.6) return true; }
    }
    return false;
  }
  // Push an upright body (feet at p.y, radius r) out of walls, trunks and columns, sliding along them. `step` is the
  // rise it can walk up. Returns false when no free place was found nearby.
  function push(p, r, tall, step) {
    for (let n = 0; n < 6; n++) {
      let moved = false;
      for (const s of grid.at(p.x, p.z)) {
        if (p.y + tall < s.lo || far(s, p.x, p.z, r)) continue;
        const into = inside(s.rings, p.x, p.z), e = edge(s, p.x, p.z), d = Math.sqrt(e[2]); if (!into && d >= r - 1e-4) continue;
        if ((into ? s.top(p.x, p.z) : lip(s, e)) <= p.y + step) continue;
        const l = Math.hypot(e[3], e[4]) || 1, nx = d > 1e-3 && !into ? (p.x - e[0]) / d : e[3] / l, nz = d > 1e-3 && !into ? (p.z - e[1]) / d : e[4] / l;
        p.x = e[0] + nx * (r + 1e-3); p.z = e[1] + nz * (r + 1e-3); moved = true;
      }
      for (const t of trunks.at(p.x, p.z)) {
        const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz), m = t.r + r; if (d >= m - 1e-4 || p.y > t.y1 || p.y + tall < t.y0) continue;
        p.x = t.x + (d > 1e-3 ? dx / d : 1) * (m + 1e-3); p.z = t.z + (d > 1e-3 ? dz / d : 0) * (m + 1e-3); moved = true;
      }
      if (!moved) return true;
    }
    return false;
  }
  // Free for that body?
  const clear = (p, r, tall, step) => { const q = { x: p.x, y: p.y, z: p.z }; return push(q, r, tall, step) && Math.hypot(q.x - p.x, q.z - p.z) < 0.02; };
  // Move a flying ball by (dx, dy, dz) in short steps, sliding along whatever it meets.
  function glide(p, dx, dy, dz, r) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / (r * 0.5))); dx /= n; dy /= n; dz /= n;
    for (let i = 0; i < n; i++) {
      if (!hit(p.x + dx, p.y + dy, p.z + dz, r)) { p.x += dx; p.y += dy; p.z += dz; continue; }
      const q = { x: p.x + dx, y: p.y, z: p.z + dz }; // along the wall: step in, get pushed back out square to it
      let ok = false;
      for (let k = 0; k < 3 && !ok; k++) { ok = !hit(q.x, q.y, q.z, r); if (ok) break; for (const s of grid.at(q.x, q.z)) { if (q.y < s.lo - r || far(s, q.x, q.z, r)) continue; const into = inside(s.rings, q.x, q.z), e = edge(s, q.x, q.z), d = Math.sqrt(e[2]); if (!into && (d >= r || q.y >= brim(s, e, r) + r * 0.6)) continue; if (into && q.y >= s.top(q.x, q.z) + r) continue; const l = Math.hypot(e[3], e[4]) || 1, a = d > 1e-3 && !into; q.x = e[0] + (a ? (q.x - e[0]) / d : e[3] / l) * (r + 1e-3); q.z = e[1] + (a ? (q.z - e[1]) / d : e[4] / l) * (r + 1e-3); } }
      if (ok && Math.hypot(q.x - p.x, q.z - p.z) <= Math.hypot(dx, dz) * 1.5 + 0.02) { p.x = q.x; p.z = q.z; }
      else if (!hit(p.x + dx, p.y, p.z, r)) p.x += dx; else if (!hit(p.x, p.y, p.z + dz, r)) p.z += dz; // up on a roof, against a chimney
      if (!hit(p.x, p.y + dy, p.z, r)) p.y += dy;
      else if (!ok || Math.hypot(dx, dz) > Math.abs(dy)) for (const lift of [0.15, 0.4]) if (!hit(p.x + dx, p.y + lift, p.z + dz, r)) { p.x += dx; p.y += lift; p.z += dz; break; } // skim up a roof slope
    }
  }
  return { add, addTrunk, floor, hit, push, clear, glide, get count() { return count; } };
}
