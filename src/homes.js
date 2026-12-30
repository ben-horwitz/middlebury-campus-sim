// homes.js: what an ordinary house has that no map or scan records: a front door toward the nearest road, a chimney,
// an attic window in each gable, sometimes a porch, and doors on garages. Made up by rule, never on a building with
// its own entry in the style file. Returns a list for decorate() in details.js.
import { closest } from './geom.js';

const DOORS = ['#1d2f52', '#6b2a26', '#2f4a3a', '#efece4', '#3a3a3c', '#7a5a3a'], BRICK = ['#6e5148', '#75594f', '#645048', '#8f8a80'];

export function createHomes(paths, heightAt, hash) {
  const roads = paths.filter(p => p.k === 'road').map(({ p }) => { const s = []; for (let i = 0; i + 3 < p.length; i += 2) s.push([p[i], p[i + 1], p[i + 2], p[i + 3]]); return s; }).flat();
  const roadAt = (x, z) => { let best = [x, z + 1, 1e9]; for (const [a, b, c, d] of roads) { if (Math.min(a, c) - x > 90 || x - Math.max(a, c) > 90) continue; const q = closest(x, z, a, b, c, d); if (q[2] < best[2]) best = q; } return best; };

  return function trims(b, base, style, outline) {
    const boxes = b.boxes.map(([x, z, ux, uz, l, w, e, r, hip]) => ({ x, z, ux, uz, l, w, e: Math.max(e, base + 1.8), r: Math.max(r, base + 2.1), hip })).sort((p, q) => q.l * q.w - p.l * p.w), m = boxes[0], out = [], h = k => hash(b.id + k);
    const holds = (o, x, z, pad = 0) => { const dx = x - o.x, dz = z - o.z; return Math.abs(dx * o.ux + dz * o.uz) < o.l / 2 + pad && Math.abs(-dx * o.uz + dz * o.ux) < o.w / 2 + pad; };
    const faces = o => [[o.ux, o.uz, o.l / 2, o.w, 1], [-o.ux, -o.uz, o.l / 2, o.w, 1], [-o.uz, o.ux, o.w / 2, o.l, 0], [o.uz, -o.ux, o.w / 2, o.l, 0]].map(([nx, nz, d, L, end]) => ({ nx, nz, L, end, at: [o.x + nx * d, o.z + nz * d], on: Math.atan2(nx, -nz) * 180 / Math.PI }));
    const open = f => !boxes.some(o => o !== m && holds(o, f.at[0] + f.nx * 0.9, f.at[1] + f.nz * 0.9, 0.7))
      && (!outline || outline.some((p, i) => { const q = outline[(i + 1) % outline.length], c = closest(...f.at, ...p, ...q); return Math.hypot(c[0] - f.at[0], c[1] - f.at[1]) < 0.3 && Math.hypot(q[0] - p[0], q[1] - p[1]) > 2.4; })); // on a wall that is really there
    const road = roadAt(m.x, m.z), dx = road[0] - m.x, dz = road[1] - m.z, l = Math.hypot(dx, dz) || 1, front = faces(m).filter(open).sort((p, q) => (q.nx * dx + q.nz * dz) / l + q.L * 0.03 - (p.nx * dx + p.nz * dz) / l - p.L * 0.03)[0];
    if (!front) return out;
    const y = Math.min(1.4, Math.max(0.3, heightAt(front.at[0] + front.nx * 0.8, front.at[1] + front.nz * 0.8) - base + 0.12)), tall = m.e - base;
    if (b.kind === 'garage' || b.kind === 'shed' || m.l * m.w < 60) { if (tall > 2.2 && front.L > 3.2) out.push({ is: 'garage', at: front.at, on: front.on, n: Math.min(3, Math.floor(front.L / 3.2)), y: Math.min(y, 0.3) - 0.2 }); return out; }

    if (tall < 2.6) return out;
    const wide = h('porch') < 0.38 && front.L > 6 && tall > 3.2 + y, col = DOORS[Math.floor(h('door') * DOORS.length)];
    out.push({ is: 'door', at: front.at, on: front.on, y, w: 1.0, h: 2.1, col, kind: !wide && tall > 3.6 + y && h('kind') < 0.4 ? 'pediment' : 'simple' });
    if (wide) out.push({ is: 'porch', at: front.at, on: front.on, w: front.L * (h('w') < 0.5 ? 0.94 : 0.6), h: 2.4, y: y - 0.02, d: 2.1 });
    for (const f of faces(m)) if (!m.hip && f.end && m.r - m.e > 2.3 && m.w > 5) out.push({ is: 'pane', at: f.at, on: f.on, y: m.e - base + 0.35, w: 0.9, h: Math.min(1.35, (m.r - m.e) * 0.42) });
    if (h('chimney') < 0.72) { const s = (h('side') < 0.5 ? -1 : 1) * m.l * (m.hip ? 0.12 : 0.3), t = 0.5; out.push({ is: 'chimney', at: [m.x + m.ux * s - m.uz * t, m.z + m.uz * s + m.ux * t], turn: Math.atan2(m.uz, m.ux) * 180 / Math.PI, w: 0.75, d: 0.9, y: [m.e - base, m.r - base + 1.0], col: BRICK[Math.floor(h('brick') * BRICK.length)] }); }
    return out;
  };
}
