// details.js: the parts a photo shows and a laser scan blurs, placed on a hall by its "deco" list in data/<name>-style.json.
//
// Anything on a wall is placed by the way it faces: { on: 172, u: 0.5 } is the middle of the longest wall facing 172
// degrees (compass bearing), i picks the next longest. Heights are metres above the building's pad.
// { at: [x, z], on } gives the spot itself instead of a wall.
//   door     { on, u, w, h, y, kind: simple | columns | pediment | arch, steps }
//   portico  { on, u, w, h, y, d, n, pediment }     columns carrying an entablature and a pediment
//   gable    { on, u, w, y, rise, d, y0, quoins, wall }  a pedimented bay standing forward of the wall
//   dormers  { on, n, y, w, h, back, span, kind: gable | arch | hip | shed, col }
//   chimney  { at: [x, z], w, d, y: [from, to], turn, col }
//   cupola   { at: [x, z], y, tiers: [[radius, height, sides, open], ...], cap: dome | spire | hip, capH, turn, col, capCol }
//   band     { y, h, out, col }                     a course right round the walls
//   quoins   { y: [from, to], col }                 dressed corner stones
import { palette } from './look.js';

const col = (rgb, c, k = 1) => rgb(c || palette.trim, k);

export function decorate(B, list, rings, base, wall, roof, rgb, style, kind, shells) {
  const ring = rings[0], N = 2; // kind 2: plain, weathered
  const sides = ring => ring.map((a, i) => { const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6; return { a, b, L, r: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n: [(b[1] - a[1]) / L, -(b[0] - a[0]) / L] }; }).map((e, i, all) => Object.assign(e, { prev: all[(i + all.length - 1) % all.length] }));
  const edges = sides(ring), around = y => shells ? shells.filter(s => s.top > base + y).flatMap(s => sides(s.ring)) : edges; // bands and quoins follow the walls as drawn, not the map's outline
  const facing = (deg, i = 0) => { const t = deg * Math.PI / 180, q = [Math.sin(t), -Math.cos(t)]; const e = edges.filter(e => e.n[0] * q[0] + e.n[1] * q[1] > 0.93).sort((x, y) => y.L - x.L); return e[Math.min(i, e.length - 1)]; };
  // a frame: s along the wall, y up, d out of it
  const frame = (o, r, n) => {
    const at = (s, y, d) => [o[0] + r[0] * s + n[0] * d, base + y, o[1] + r[1] * s + n[1] * d];
    const dir = (s, y, d) => [r[0] * s + n[0] * d, y, r[1] * s + n[1] * d];
    const quad = (p, nn, c, k = N, st, fac) => B.quad(...p.map(([s, y, d], i) => [at(s, y, d), fac ? fac[i] : [s + d, y]]), dir(...nn), c, [99, k], st);
    const flat = (s, d) => { const p = at(s, 0, d); return [p[0], p[2]]; }, block = (s0, s1, y0, y1, d0, d1) => { const r = [flat(s0, d0), flat(s1, d0), flat(s1, d1), flat(s0, d1)], a = r.reduce((t, p, i) => { const q = r[(i + 1) % 4]; return t + p[0] * q[1] - q[0] * p[1]; }, 0); B.solid(a < 0 ? r.reverse() : r, base + y0, base + y1); };
    const box = (s0, s1, y0, y1, d0, d1, c, k = N) => {
      if (d1 > 0.3 && s1 - s0 > 0.25 && d1 - d0 > 0.2) block(s0, s1, y0, y1, d0, d1);
      quad([[s0, y0, d1], [s1, y0, d1], [s1, y1, d1], [s0, y1, d1]], [0, 0, 1], c, k); quad([[s1, y0, d0], [s0, y0, d0], [s0, y1, d0], [s1, y1, d0]], [0, 0, -1], c, k);
      quad([[s0, y0, d0], [s0, y0, d1], [s0, y1, d1], [s0, y1, d0]], [-1, 0, 0], c, k); quad([[s1, y0, d1], [s1, y0, d0], [s1, y1, d0], [s1, y1, d1]], [1, 0, 0], c, k);
      quad([[s0, y1, d1], [s1, y1, d1], [s1, y1, d0], [s0, y1, d0]], [0, 1, 0], c, k); quad([[s0, y0, d0], [s1, y0, d0], [s1, y0, d1], [s0, y0, d1]], [0, -1, 0], c, k);
    };
    const prism = (s, w, y, rise, d0, d1, face, top, ov = 0.25) => { // a little gable roof running out of the wall
      block(s - w / 2, s + w / 2, y, y + rise, d0, d1); const h = rise, m = Math.hypot(w / 2, h), W = w / 2 + ov, yb = y - ov * h / (w / 2);
      B.tri([[at(s - w / 2, y, d1), [0, y]], [at(s + w / 2, y, d1), [0, y]], [at(s, y + h, d1), [0, y + h]]], dir(0, 0, 1), face, [99, N]);
      for (const k of [-1, 1]) { quad([[s + k * W, yb, d1 + ov], [s, y + h, d1 + ov], [s, y + h, d0], [s + k * W, yb, d0]], [k * h / m, w / 2 / m, 0], top, 0); quad([[s + k * W, yb - 0.22, d1 + ov], [s, y + h - 0.24, d1 + ov], [s, y + h, d1 + ov], [s + k * W, yb, d1 + ov]], [0, 0, 1], T); }
    };
    const round = (s, d, r0, r1, y0, y1, c, sides = 10, turn = 0, k = N, st) => {
      if (y1 - y0 > 1) block(s - r0 * 0.9, s + r0 * 0.9, y0, y1, d - r0 * 0.9, d + r0 * 0.9);
      for (let i = 0; i < sides; i++) { const p = (i + turn) / sides * 2 * Math.PI, q = (i + 1 + turn) / sides * 2 * Math.PI, m = (p + q) / 2, w = 2 * r0 * Math.sin(Math.PI / sides);
        quad([[s + Math.cos(p) * r0, y0, d + Math.sin(p) * r0], [s + Math.cos(q) * r0, y0, d + Math.sin(q) * r0], [s + Math.cos(q) * r1, y1, d + Math.sin(q) * r1], [s + Math.cos(p) * r1, y1, d + Math.sin(p) * r1]], [Math.cos(m), (r0 - r1) / (y1 - y0 || 1), Math.sin(m)], c, k, st, st && [[0, 0], [w, 0], [w, y1 - y0], [0, y1 - y0]]); }
    };
    const disc = (s, d, r0, y, c, sides = 10, turn = 0) => { for (let i = 0; i < sides; i++) { const p = (i + turn) / sides * 2 * Math.PI, q = (i + 1 + turn) / sides * 2 * Math.PI; B.tri([[at(s, y, d), [0, y]], [at(s + Math.cos(p) * r0, y, d + Math.sin(p) * r0), [0, y]], [at(s + Math.cos(q) * r0, y, d + Math.sin(q) * r0), [0, y]]], [0, 1, 0], c, [99, N]); } };
    // glazing: one window drawn by the facade shader on its own small quad
    const glass = (s, w, y0, h, d, type = 0) => { const st = [h + 2, w - 0.16, w, w]; st.win = [h - 0.16, 0.08, type, 0, 0, 0]; quad([[s - w / 2, y0, d], [s + w / 2, y0, d], [s + w / 2, y0 + h, d], [s - w / 2, y0 + h, d]], [0, 0, 1], T, 1, st, [[0, 0], [w, 0], [w, h], [0, h]]); };
    return { at, dir, quad, box, solid: block, prism, round, disc, glass, block };
  };
  const T = rgb(palette.trim, 0.96), DOOR = rgb('#1d2f52'), STEP = rgb('#b9b6ae'), DARK = rgb('#22262b');
  const spot = o => { if (o.at && o.on !== undefined) { const t = o.on * Math.PI / 180, n = [Math.sin(t), -Math.cos(t)]; return Object.assign(frame(o.at, [-n[1], n[0]], n), { L: o.L || 10 }); }
    if (o.at) { const t = (o.turn || 0) * Math.PI / 180; return frame(o.at, [Math.cos(t), Math.sin(t)], [-Math.sin(t), Math.cos(t)]); } const e = facing(o.on, o.i); if (!e) return null; const s = e.L * (o.u ?? 0.5); return Object.assign(frame([e.a[0] + e.r[0] * s, e.a[1] + e.r[1] * s], e.r, e.n), { L: e.L }); };
  const steps = (F, w, y, d) => { const n = Math.max(1, Math.round(y / 0.17)); for (let i = 0; i < n; i++) F.box(-w / 2 - 0.25, w / 2 + 0.25, -1.5, y * (n - i) / n, 0, d + (i + 1) * 0.3, STEP); };

  const make = {
    door(o, F) {
      const w = o.w || 1.3, h = o.h || 2.4, y = o.y || 0, k = o.kind || 'simple', c = o.col ? rgb(o.col) : DOOR; let d = o.d || 0; if (y > 0.1) steps(F, w + 1.2, y, d + (k === 'simple' ? 0.5 : 1.1));
      F.block(-w / 2 - 0.3, w / 2 + 0.3, y, y + h + 0.3, d - 0.2, d + 0.24);
      F.box(-w / 2, w / 2, y, y + h, d, d + 0.10, c); if (o.panels) { // two solid leaves, three sunk panels each
        const dim = c.map(v => v * 0.55), rim = c.map(v => v * 0.8), q = (x0, x1, y0, y1, k, z) => F.quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], k);
        q(-0.02, 0.02, y, y + h, dim, d + 0.115); for (const k of [-1, 1]) for (const [u, v] of [[0.05, 0.30], [0.35, 0.68], [0.73, 0.95]]) { const x = k * w / 4; q(x - w * 0.17, x + w * 0.17, y + h * u, y + h * v, dim, d + 0.112); q(x - w * 0.17 + 0.05, x + w * 0.17 - 0.03, y + h * u + 0.03, y + h * v - 0.06, rim, d + 0.118); }
      } else F.glass(0, w * 0.9, y + h * 0.45, h * 0.42, d + 0.115, 0); F.box(-w / 2 - 0.22, -w / 2, y, y + h + 0.1, d, d + 0.18, T); F.box(w / 2, w / 2 + 0.22, y, y + h + 0.1, d, d + 0.18, T); F.box(-w / 2 - 0.3, w / 2 + 0.3, y + h, y + h + 0.32, d, d + 0.24, T);
      if (k === 'arch') { const p = []; for (let i = 0; i <= 10; i++) { const a = Math.PI * i / 10; p.push([Math.cos(a), Math.sin(a)]); } for (let i = 0; i < 10; i++) for (const [r, dd, cc] of [[w / 2 + 0.3, 0.2, T], [w / 2 - 0.02, 0.22, DARK]]) B.tri([[F.at(0, y + h + 0.3, d + dd), [0, y]], [F.at(p[i][0] * r, y + h + 0.3 + p[i][1] * r, d + dd), [0, y]], [F.at(p[i + 1][0] * r, y + h + 0.3 + p[i + 1][1] * r, d + dd), [0, y]]], F.dir(0, 0, 1), cc, [99, N]); }
      if (k === 'temple') { F.box(-w / 2 - 0.55, -w / 2 - 0.2, y, y + h + 0.3, d, d + 0.28, T); F.box(w / 2 + 0.2, w / 2 + 0.55, y, y + h + 0.3, d, d + 0.28, T); F.box(-w / 2 - 0.7, w / 2 + 0.7, y + h + 0.3, y + h + 0.85, d, d + 0.4, T); F.prism(0, w + 1.4, y + h + 0.85, 0.6, d, d + 0.38, T, T, 0.1); } // flat piers and a low pediment against the wall
      if (k === 'columns' || k === 'pediment') { for (const q of [-1, 1]) { F.round(q * (w / 2 + 0.45), d + 0.95, 0.15, 0.13, y, y + h + 0.3, T); } F.box(-w / 2 - 0.75, w / 2 + 0.75, y + h + 0.3, y + h + 0.75, d, d + 1.25, T); if (k === 'pediment') F.prism(0, w + 1.5, y + h + 0.75, 0.75, d, d + 1.2, T, roof, 0.12); }
    },
    portico(o, F) {
      const { w, h, y = 0.5, d = 3, n = 4, pediment = 2 } = o, r = o.r || h / 19; steps(F, w, y, d + 0.4); F.box(-w / 2 - 0.3, w / 2 + 0.3, y - 0.1, y, 0, d + 0.4, STEP);
      for (let i = 0; i < n; i++) { const s = -w / 2 + r * 1.5 + (w - r * 3) * i / (n - 1); F.box(s - r * 1.3, s + r * 1.3, y, y + 0.3, d - r * 1.9, d + r * 0.7, T); F.round(s, d - r * 0.6, r, r * 0.84, y + 0.3, y + h - 0.62, T, 14); F.round(s, d - r * 0.6, r * 0.95, r * 0.95, y + h - 0.72, y + h - 0.62, T, 14); F.round(s, d - r * 0.6, r * 0.86, r * 1.28, y + h - 0.62, y + h - 0.35, T, 14); F.box(s - r * 1.35, s + r * 1.35, y + h - 0.35, y + h, d - r * 1.95, d + r * 0.75, T); }
      for (const s of [-w / 2 + r, w / 2 - r]) F.box(s - r, s + r, y, y + h, 0, 0.25, T);
      F.box(-w / 2 - 0.1, w / 2 + 0.1, y + h, y + h + h * 0.14, 0, d + 0.25, T); F.box(-w / 2 - 0.45, w / 2 + 0.45, y + h + h * 0.14, y + h + h * 0.19, 0, d + 0.6, T);
      if (pediment) F.prism(0, w + 0.5, y + h * 1.19, pediment, o.back ?? -3, d + 0.2, T, roof, 0.4);
      if (o.oculus) { // a round window with crossed bars in the pediment
        const R = o.oculus, cy = y + h * 1.19 + pediment * 0.40, D = d + 0.22, fan = (r1, dd, c) => { for (let i = 0; i < 24; i++) { const a = i / 24 * 2 * Math.PI, b = (i + 1) / 24 * 2 * Math.PI; B.tri([[F.at(0, cy, dd), [0, cy]], [F.at(Math.cos(a) * r1, cy + Math.sin(a) * r1, dd), [0, cy]], [F.at(Math.cos(b) * r1, cy + Math.sin(b) * r1, dd), [0, cy]]], F.dir(0, 0, 1), c, [99, N]); } };
        fan(R, D, rgb('#cfccc4')); fan(R * 0.86, D + 0.02, T); fan(R * 0.66, D + 0.04, DARK); for (const [a, b] of [[R * 0.66, 0.035], [0.035, R * 0.66]]) F.box(-a, a, cy - b, cy + b, D + 0.03, D + 0.07, T);
      }
    },
    gable(o, F) {
      const { w, y, rise = 1.8, d = 0.5, y0 = -0.5 } = o, c = o.wall ? rgb(o.wall) : wall, st = [style[0], style[1], style[2], Math.floor((w - 0.8) / style[2]) * style[2]], m = (w - st[3]) / 2; st.win = style.win; F.solid(-w / 2, w / 2, y0, y, -0.3, d); // solid down to the ground, as drawn
      F.quad([[-w / 2, y0, d], [w / 2, y0, d], [w / 2, y, d], [-w / 2, y, d]], [0, 0, 1], c, o.wall ? 1 : kind, st, [[-m, y0], [w - m, y0], [w - m, y], [-m, y]]);
      for (const k of [-1, 1]) F.quad([[k * w / 2, y0, 0], [k * w / 2, y0, d], [k * w / 2, y, d], [k * w / 2, y, 0]], [k, 0, 0], c, N);
      if (o.quoins) for (const k of [-1, 1]) for (let q = 0; q * 0.45 < y; q++) { const l = q % 2 ? 0.75 : 0.5, a = k * w / 2, b = a - k * l; F.box(Math.min(a, b) - (k < 0 ? 0.04 : 0), Math.max(a, b) + (k > 0 ? 0.04 : 0), q * 0.45, q * 0.45 + 0.42, d - 0.3, d + 0.05, T); }
      F.box(-w / 2 - 0.25, w / 2 + 0.25, y - 0.42, y, 0, d + 0.25, T); F.prism(0, w, y, rise, o.back ?? -w * 0.8, d, o.face ? rgb(o.face) : o.wall ? c : T, roof, 0.3);
      if (o.oculus) { F.round(0, d + 0.02, 0, 0, 0, 0.01, T, 4); F.glass(0, 1.0, y + rise * 0.22, 0.8, d + 0.05, 1); }
    },
    dormers(o, F) {
      const { n, y, w = 1.3, h = 1.5, back = 1.2, span = 0.86, kind: k = 'gable' } = o, L = F.L * span, c = o.col ? rgb(o.col) : T;
      for (let i = 0; i < n; i++) { const s = n === 1 ? 0 : -L / 2 + L * i / (n - 1), f = -back, r = f - (o.deep || 3.2), G = { ...F };
        F.quad([[s - w / 2, y, f], [s + w / 2, y, f], [s + w / 2, y + h, f], [s - w / 2, y + h, f]], [0, 0, 1], c); F.glass(s, w - 0.24, y + 0.1, h - 0.16, f + 0.03, k === 'arch' ? 1 : 0);
        for (const q of [-1, 1]) F.quad([[s + q * w / 2, y - 1, r], [s + q * w / 2, y - 1, f], [s + q * w / 2, y + h, f], [s + q * w / 2, y + h, r]], [q, 0, 0], o.cheek ? rgb(o.cheek) : roof);
        if (k === 'shed') F.quad([[s - w / 2 - 0.2, y + h, f + 0.25], [s + w / 2 + 0.2, y + h, f + 0.25], [s + w / 2 + 0.2, y + h + 0.5, r], [s - w / 2 - 0.2, y + h + 0.5, r]], [0, 0.98, 0.17], roof, 0);
        else if (k === 'arch') { const R = w / 2 + 0.14, z = 6; for (let j = 0; j < z; j++) { const p = Math.PI * j / z, q = Math.PI * (j + 1) / z, m = (p + q) / 2, u = a => [s + Math.cos(a) * R, y + h - 0.05 + Math.sin(a) * R * 0.75]; const [a0, a1] = [u(p), u(q)]; F.quad([[...a0, f + 0.16], [...a1, f + 0.16], [...a1, r], [...a0, r]], [Math.cos(m), Math.sin(m), 0], roof, 0); B.tri([[F.at(s, y + h - 0.05, f + 0.05), [0, y]], [F.at(...a0, f + 0.05), [0, y]], [F.at(...a1, f + 0.05), [0, y]]], F.dir(0, 0, 1), c, [99, N]); } }
        else F.prism(s, w, y + h, w * 0.42, r, f, c, roof, 0.16); }
    },
    chimney(o, F) { const { w, d, y } = o, c = o.col ? rgb(o.col) : wall, k = o.col ? (o.brick === false ? N : 1.4) : kind; F.box(-w / 2, w / 2, y[0], y[1] - 0.35, -d / 2, d / 2, c, o.col ? N : N); F.box(-w * 0.58, w * 0.58, y[1] - 0.3, y[1], -d / 2 - w * 0.08, d / 2 + w * 0.08, o.cap ? rgb(o.cap) : c); F.box(-w / 2 + 0.2, w / 2 - 0.2, y[1] - 0.05, y[1] + 0.07, -d / 2 + 0.2, d / 2 - 0.2, DARK); },
    cupola(o, F) {
      let y = o.y; const c = o.col ? rgb(o.col) : T, cc = rgb(o.capCol || '#4b5056'); let r = 1, n = 8;
      for (const [rr, h, sides = 8, open = 0] of o.tiers) { r = rr; n = sides; const t = sides === 4 ? 0.5 : 0.5, R = rr / Math.cos(Math.PI / sides), st = open ? [h + 3, open, 2 * rr * Math.tan(Math.PI / sides), 2 * rr * Math.tan(Math.PI / sides)] : undefined; if (st) st.win = [h * 0.62, h * 0.16, o.type ?? 1, 0, 0, 0];
        F.round(0, 0, R, R, y, y + h, c, sides, t, st ? 1 : N, st); F.round(0, 0, R + 0.22, R + 0.28, y + h - 0.28, y + h, c, sides, t); F.disc(0, 0, R + 0.28, y + h, c, sides, t);
        if (o.tiers[o.slats]?.[1] === h) for (let k = 0; k < 4; k++) { // belfry: dark arched openings behind pale slats
          const C = [1, 0, -1, 0][k], S = [0, 1, 0, -1][k], w = open / 2, y0 = y + h * 0.16, top = y0 + h * 0.62 - w, on = (u, v, d) => [u * S + d * C, v, d * S - u * C], half = v => v <= top ? w : Math.sqrt(Math.max(0, w * w - (v - top) ** 2));
          const strip = (v0, v1, d, col, m = 0) => F.quad([on(-half(v0) - m, v0, d), on(half(v0) + m, v0, d), on(half(v1) + m, v1, d), on(-half(v1) - m, v1, d)], [C, 0, S], col);
          strip(y0 - 0.1, top, rr + 0.03, T, 0.14); strip(y0, top, rr + 0.05, DARK); for (let i = 0; i < 8; i++) { const v = i => top + w * Math.sin(i / 8 * Math.PI / 2); strip(v(i), v(i + 1), rr + 0.03, T, 0.14); strip(v(i), v(i + 1), rr + 0.05, DARK); }
          for (let v = y0 + 0.12; v < top + w - 0.2; v += 0.36) strip(v, v + 0.13, rr + 0.08, T); F.quad([on(-0.04, y0, rr + 0.1), on(0.04, y0, rr + 0.1), on(0.04, top + w, rr + 0.1), on(-0.04, top + w, rr + 0.1)], [C, 0, S], T);
        }
        y += h; }
      const R = r / Math.cos(Math.PI / n) + 0.1, H = o.capH || r;
      if (o.cap === 'dome') { for (let i = 0; i < 6; i++) { const p = i / 6 * Math.PI / 2, q = (i + 1) / 6 * Math.PI / 2; F.round(0, 0, R * Math.cos(p), R * Math.cos(q) + 0.02, y + H * Math.sin(p), y + H * Math.sin(q), cc, Math.max(n, 12), 0.5); } } else F.round(0, 0, R, 0.05, y, y + H, cc, n, 0.5);
      F.round(0, 0, 0.05, 0.03, y + H, y + H + (o.pole ?? 1.2), DARK, 5); if (o.pole !== 0) F.box(-0.35, 0.35, y + H + 0.75, y + H + 0.82, -0.03, 0.03, DARK);
    },
    band(o) { for (const e of around(o.y)) if (e.L > 0.4) { const F = frame(e.a, e.r, e.n), d = o.out || 0.09; F.box(-d, e.L + d, o.y, o.y + (o.h || 0.28), -0.1, d, o.col ? rgb(o.col) : T); } },
    quoins(o) { const c = o.col ? rgb(o.col) : T, [y0, y1] = o.y; around(y1).forEach(e => { const p = e.prev; if (e.L < 1.6 || p.L < 1.6 || p.n[0] * e.r[0] + p.n[1] * e.r[1] > -0.6) return; const A = frame(e.a, e.r, e.n), P = frame(p.b, p.r, p.n);
      for (let k = 0; y0 + k * 0.46 < y1; k++) { const y = y0 + k * 0.46, l = k % 2 ? 0.8 : 0.5, m = 1.3 - l; A.box(-0.04, l, y, y + 0.43, -0.2, 0.045, c); P.box(-m, 0.04, y, y + 0.43, -0.2, 0.045, c); } }); },
    bracket(o, F) { const { w, h, y, d } = o; F.box(-w / 2, w / 2, y - h * 0.4, y, 0, d, T); F.box(-w / 2, w / 2, y - h, y - h * 0.4, 0, d * 0.45, T); }, // under a deep eave
    pane(o, F) { const { w, h, y } = o, d = o.d || 0; F.box(-w / 2 - 0.1, w / 2 + 0.1, y - 0.1, y + h + 0.1, d, d + 0.06, o.col ? rgb(o.col) : T); F.glass(0, w, y, h, d + 0.095, o.type ?? 3); }, // one window with its frame
    lights(o, F) { // a bank of plain panes in one frame: cols wide, rows of the given heights from the bottom up
      const { w, y, rows, cols, gap = 0.12 } = o, d = o.d ?? 0.05, H = rows.reduce((a, b) => a + b + gap, gap), c = rgb(o.col), pw = (w - gap * (cols + 1)) / cols; F.box(-w / 2, w / 2, y, y + H, 0, d, c); let v = y + gap;
      for (const h of rows) { for (let i = 0; i < cols; i++) F.glass(-w / 2 + gap + pw / 2 + i * (pw + gap), pw, v, h, d + 0.03, 7); v += h + gap; } },
    skylight(o, F) { // glazing laid in a roof slope, from [y, d] at the foot to [y, d] at the head, with its bars
      const { w, y: [y0, y1], d: [d0, d1], cols = 6, rows = 5 } = o, c = rgb(o.col || '#8b9594'), L = Math.hypot(y1 - y0, d0 - d1), n = [0, (d0 - d1) / L, (y1 - y0) / L], at = (s, k, h) => [s, y0 + (y1 - y0) * k + n[1] * h, d0 + (d1 - d0) * k + n[2] * h], q = (s0, s1, k0, k1, h, col) => F.quad([at(s0, k0, h), at(s1, k0, h), at(s1, k1, h), at(s0, k1, h)], n, col);
      q(-w / 2, w / 2, 0, 1, 0.12, c); for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) q(-w / 2 + w * i / cols + 0.07, -w / 2 + w * (i + 1) / cols - 0.07, j / rows + 0.012, (j + 1) / rows - 0.012, 0.15, rgb('#41545b'));
    },
    box(o, F) { const { w, y, d = 0.3 } = o; F.box(-w / 2, w / 2, y[0], y[1], o.d0 || 0, d, rgb(o.col), o.stone ? 1.3 : N); }, // a plain block on the wall: a pier, a panel, a frame
    arch(o, F) { // a round-headed opening or panel with a moulded surround; bars: a low rail across an open belfry arch; glass: a window
      const { w, h, y } = o, d = o.d ?? 0.02, c = o.col ? rgb(o.col) : DARK, fr = o.frame ?? 0.14, shape = (R, y0, dd, hex) => { const t = y + h - w / 2; F.quad([[-R, y0, dd], [R, y0, dd], [R, t, dd], [-R, t, dd]], [0, 0, 1], hex); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI, b = (i + 1) / 12 * Math.PI; B.tri([[F.at(0, t, dd), [0, y]], [F.at(Math.cos(a) * R, t + Math.sin(a) * R, dd), [0, y]], [F.at(Math.cos(b) * R, t + Math.sin(b) * R, dd), [0, y]]], F.dir(0, 0, 1), hex, [99, N]); } };
      shape(w / 2 + fr, y - (o.sill ? 0.12 : 0), d + 0.02, o.trim ? rgb(o.trim) : T); if (o.glass) F.glass(0, w, y, h, d + 0.06, 1); else shape(w / 2, y, d + 0.055, c); if (o.bars) { F.box(-w / 2, w / 2, y + 0.85, y + 0.95, d, d + 0.12, T); for (let i = 1; i < 9; i++) F.box(-w / 2 + w * i / 9 - 0.025, -w / 2 + w * i / 9 + 0.025, y, y + 0.85, d + 0.05, d + 0.1, T); }
    },
    clock(o, F) { // black dial, white hour marks and hands
      const { r, y } = o, d = o.d ?? 0.03, W = rgb('#f4f2ea'), at = (a, k) => [Math.sin(a) * r * k, y + Math.cos(a) * r * k], bar = (a, k0, k1, w, dd) => { const [x0, y0] = at(a, k0), [x1, y1] = at(a, k1), c = Math.cos(a) * w / 2, q = -Math.sin(a) * w / 2; F.quad([[x0 - c, y0 - q, dd], [x0 + c, y0 + q, dd], [x1 + c, y1 + q, dd], [x1 - c, y1 - q, dd]], [0, 0, 1], W); };
      for (let i = 0; i < 28; i++) { const a = i / 28 * 2 * Math.PI, b = (i + 1) / 28 * 2 * Math.PI; B.tri([[F.at(0, y, d), [0, y]], [F.at(...at(a, 1), d), [0, y]], [F.at(...at(b, 1), d), [0, y]]], F.dir(0, 0, 1), rgb('#17181a'), [99, N]); }
      for (let i = 0; i < 12; i++) bar(i / 6 * Math.PI, 0.66, 0.92, i % 3 ? 0.07 : 0.12, d + 0.04); bar(1.62, -0.1, 0.62, 0.07, d + 0.06); bar(0.5, -0.1, 0.44, 0.09, d + 0.06);
    },
    rail(o, F) { // a balustrade round a tower stage, on `sides` sides at apothem r, a turned finial (or an obelisk) on each corner post
      const { r, y, h = 0.85, sides = 4 } = o, R = r / Math.cos(Math.PI / sides), p = i => { const a = (i + 0.5) / sides * 2 * Math.PI; return [Math.cos(a) * R, Math.sin(a) * R]; };
      for (let i = 0; i < sides; i++) { const [x, z] = p(i), [u, v] = p(i + 1), L = Math.hypot(u - x, v - z), ex = (u - x) / L, ez = (v - z) / L, n = Math.max(3, Math.round(L / 0.32)), nx = Math.cos((i + 1) / sides * 2 * Math.PI), nz = Math.sin((i + 1) / sides * 2 * Math.PI);
        for (const [y0, y1] of [[y + 0.05, y + 0.15], [y + h - 0.12, y + h]]) for (const g of [1, -1]) F.quad([[x + nx * 0.05 * g, y0, z + nz * 0.05 * g], [u + nx * 0.05 * g, y0, v + nz * 0.05 * g], [u + nx * 0.05 * g, y1, v + nz * 0.05 * g], [x + nx * 0.05 * g, y1, z + nz * 0.05 * g]], [nx * g, 0, nz * g], T); F.quad([[x - nx * 0.05, y + h, z - nz * 0.05], [u - nx * 0.05, y + h, v - nz * 0.05], [u + nx * 0.05, y + h, v + nz * 0.05], [x + nx * 0.05, y + h, z + nz * 0.05]], [0, 1, 0], T);
        for (let k = 1; k < n; k++) { const s = L * k / n, w = 0.035; F.quad([[x + ex * (s - w), y + 0.1, z + ez * (s - w)], [x + ex * (s + w), y + 0.1, z + ez * (s + w)], [x + ex * (s + w), y + h - 0.1, z + ez * (s + w)], [x + ex * (s - w), y + h - 0.1, z + ez * (s - w)]], [nx, 0, nz], T); }
        F.round(x, z, 0.16, 0.16, y, y + h + 0.12, T, 4, 0.5); if (o.spikes) { F.round(x, z, 0.2, 0.2, y + h + 0.1, y + h + 0.3, T, 4, 0.5); F.round(x, z, 0.17, 0.02, y + h + 0.3, y + h + 2.0, T, 4, 0.5); } else { F.round(x, z, 0.05, 0.15, y + h + 0.12, y + h + 0.3, T, 8); F.round(x, z, 0.15, 0.03, y + h + 0.3, y + h + 0.5, T, 8); } }
    },
    hood(o, F) { F.box(-o.w / 2, o.w / 2, o.y - 0.22, o.y, 0, o.d ?? 0.3, T); F.prism(0, o.w, o.y, o.rise, 0, o.d ?? 0.3, T, T, 0.1); }, // a small pediment over a door or window
    ring(o, F) { F.round(0, 0, o.r, o.r, o.y[0], o.y[1], rgb(o.col), 12, 0.5); F.disc(0, 0, o.r, o.y[1], rgb(o.col), 12, 0.5); }, // a belt round a turret
    casement(o, F) { // a tall French window: louvred shutters folded back each side, and brick chains running up both jambs from belt to belt
      const { w, h, y, chain } = o, S = rgb(o.shut || '#2f3f38'), K = rgb(o.brick || '#8a4b3a'), sw = w * 0.52;
      if (chain) for (const g of [-1, 1]) for (let i = 0, v = chain[0]; v < chain[1] - 0.05; i++, v += 0.3) { const q = i % 2 ? 0.46 : 0.30, a = g * (w / 2 - 0.04), b = a + g * q; F.box(Math.min(a, b), Math.max(a, b), v, Math.min(chain[1], v + 0.3), 0, 0.035, K); }
      F.box(-w / 2 - 0.09, w / 2 + 0.09, y - 0.1, y + h + 0.09, 0, 0.07, T); F.glass(0, w, y, h, 0.105, o.type ?? 0); if (o.shut !== null) for (const g of [-1, 1]) { const a = g * (w / 2 + 0.07), b = a + g * sw; F.box(Math.min(a, b), Math.max(a, b), y, y + h, 0, 0.10, S); for (let k = 0; k < 2; k++) F.box(Math.min(a, b) + 0.07, Math.max(a, b) - 0.07, y + 0.1 + k * h / 2, y + h / 2 - 0.06 + k * h / 2, 0.1, 0.12, S.map(v => v * 0.8)); }
    },
    garage(o, F) { const W = 2.6, c = T.map(v => v * 0.9); for (let i = 0; i < o.n; i++) { const s = (i - (o.n - 1) / 2) * (W + 0.45); F.box(s - W / 2 - 0.14, s + W / 2 + 0.14, o.y, o.y + 2.3, 0, 0.05, T); for (let k = 0; k < 4; k++) F.box(s - W / 2, s + W / 2, o.y + 0.02 + k * 0.54, o.y + 0.52 + k * 0.54, 0, 0.085, c); } },
    porch(o, F) { // a verandah: posts, a rail and a shed roof
      const { w, h = 2.6, y = 0.5, d = 2.4 } = o, n = o.n || Math.max(2, Math.round(w / 2.6)); F.box(-w / 2, w / 2, -0.4, y, 0, d, STEP); for (let i = 0; i < n; i++) { const s = -w / 2 + 0.15 + (w - 0.3) * i / (n - 1); F.box(s - 0.1, s + 0.1, y, y + h, d - 0.3, d - 0.1, T); F.block(s - 0.1, s + 0.1, y, y + h, d - 0.3, d - 0.1); }
      F.box(-w / 2 - 0.15, w / 2 + 0.15, y + h, y + h + 0.32, 0, d + 0.1, T); F.quad([[-w / 2 - 0.3, y + h + 0.32, d + 0.3], [w / 2 + 0.3, y + h + 0.32, d + 0.3], [w / 2 + 0.3, y + h + 1.1, 0], [-w / 2 - 0.3, y + h + 1.1, 0]], [0, 0.95, 0.3], roof, 0);
      for (let k = 0; k < 4; k++) F.block(-w / 2 - 0.3, w / 2 + 0.3, y + h, y + h + 1.1 - 0.78 * k / 4, (d + 0.3) * k / 4, (d + 0.3) * (k + 1) / 4); // the roof, in four treads
    },
  };
  for (let o of list) { if (o.abs !== undefined) { const k = o.abs - base; o = { ...o, y: Array.isArray(o.y) ? o.y.map(v => v + k) : (o.y || 0) + k }; } const F = o.is === 'band' || o.is === 'quoins' ? null : spot(o); if (F || o.is === 'band' || o.is === 'quoins') make[o.is](o, F); }
}
