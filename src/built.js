// built.js: the things people built that are not buildings: bridges, outdoor stairs, fences and nets, goals, solar trackers.
//
// Where they stand is in data/<name>-style.json "ground"; the stairs come from the map's own steps (data.paths). They are
// drawn with the buildings' material, in the buildings' batches, and all of them are solid (solids.js). A bridge's
// roadway is a piece of the ground lifted onto it (terrain.js deckMesh), so its lines are the ones layer.js painted.
import { toPts, area } from './geom.js';
import { deckMesh } from './terrain.js';
import { buildStadium } from './stadium.js';

const STONE = 1.3, PLAIN = 2;
const unit = (a, b) => { const x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z) || 1; return [x / l, z / l, l]; };

// A line with a height at each corner, walked by distance: at(s, q) is s metres along and q metres to its right.
function track(line) {
  const seg = []; let s = 0; for (let i = 0; i + 1 < line.length; i++) { const [x, z, l] = unit(line[i], line[i + 1]); seg.push({ a: line[i], b: line[i + 1], x, z, l, s }); s += l; }
  const side = i => { const p = seg[Math.max(0, i - 1)], q = seg[Math.min(seg.length - 1, i)], x = -p.z - q.z, z = p.x + q.x, l = Math.hypot(x, z); return [x / l, z / l]; }; // mitred, so edges stay whole at a bend
  return { length: s, at(d, q = 0) { let i = seg.findIndex(e => d <= e.s + e.l); if (i < 0) i = seg.length - 1; const e = seg[i], t = (d - e.s) / e.l, n0 = side(i), n1 = side(i + 1), nx = n0[0] + (n1[0] - n0[0]) * Math.min(1, Math.max(0, t)), nz = n0[1] + (n1[1] - n0[1]) * Math.min(1, Math.max(0, t));
    return [e.a[0] + e.x * e.l * t + nx * q, e.a[2] + (e.b[2] - e.a[2]) * t, e.a[1] + e.z * e.l * t + nz * q]; }, cuts: seg.map(e => e.s) };
}
const stops = (t, a, b, step) => { const out = [a]; for (let s = Math.ceil(a / step + 0.01) * step; s < b - 0.05; s += step) out.push(s); for (const c of t.cuts) if (c > a + 0.05 && c < b - 0.05) out.push(c); out.push(b); return [...new Set(out)].sort((x, y) => x - y); };

export function buildDecks(data) {
  const T = []; for (const b of data.bridges || []) { const t = track(b.line), S = stops(t, 0, t.length, 3); for (let i = 0; i + 1 < S.length; i++) { const a = t.at(S[i], -b.l), c = t.at(S[i], b.r), d = t.at(S[i + 1], -b.l), e = t.at(S[i + 1], b.r); if (b.kind !== 'foot') T.push(...a, ...d, ...c, ...c, ...d, ...e); } }
  const m = deckMesh(T); m.name = 'decks'; return m;
}

export function buildStructures(data, heightAt, { solids, rgb, batch }) {
  let B = null; const hex = (h, k) => rgb(h, k);
  const ccw = r => (area(r) < 0 ? [...r].reverse() : r);
  const face = (p, n, col, kind = PLAIN, uv) => B.quad(...p.map((v, i) => [v, uv ? uv[i] : [0, v[1]]]), n, col, [99, kind]);
  function normal(a, b, c) { const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1; return n.map(v => v / l); }
  // a prism on any outline; tops may slope (an array of heights)
  function prism(ring, y0, y1, col, { kind = PLAIN, top = col, solid = true, under = false } = {}) {
    const h = Array.isArray(y1) ? y1 : ring.map(() => y1); let r = ring, H = h; if (area(r) < 0) { r = [...r].reverse(); H = [...h].reverse(); } let u = 0;
    r.forEach((p, i) => { const j = (i + 1) % r.length, q = r[j], [x, z, l] = unit(p, q); face([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], H[j], q[1]], [p[0], H[i], p[1]]], [z, 0, -x], col, kind, [[u, y0], [u + l, y0], [u + l, H[j]], [u, H[i]]]); u += l; });
    for (let i = 1; i + 1 < r.length; i++) { const a = [r[0][0], H[0], r[0][1]], b = [r[i][0], H[i], r[i][1]], c = [r[i + 1][0], H[i + 1], r[i + 1][1]], n = normal(a, b, c); B.tri([[a], [b], [c]], n[1] < 0 ? n.map(v => -v) : n, top); if (under) B.tri([[[a[0], y0, a[2]]], [[b[0], y0, b[2]]], [[c[0], y0, c[2]]]], [0, -1, 0], col); }
    if (solid) solids.add([r], y0, Math.max(...h));
  }
  // a straight bar between two points in space, w wide and t thick
  function bar(a, b, w, col, t = w) {
    const [x, z] = unit([a[0], a[2]], [b[0], b[2]]), flat = Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-3, s = flat ? [1, 0, 0] : [-z, 0, x], v = flat ? [0, 0, 1] : [0, 1, 0], c = (p, i, j) => [p[0] + s[0] * w / 2 * i + v[0] * t / 2 * j, p[1] + v[1] * t / 2 * j, p[2] + s[2] * w / 2 * i + v[2] * t / 2 * j];
    for (const [i0, j0, i1, j1, n] of [[-1, 1, 1, 1, v], [1, -1, -1, -1, v.map(k => -k)], [1, 1, 1, -1, s], [-1, -1, -1, 1, s.map(k => -k)]]) face([c(a, i0, j0), c(b, i0, j0), c(b, i1, j1), c(a, i1, j1)], n, col);
  }
  const rect = (x, z, u, l, w) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [x + u[0] * s * l / 2 - u[1] * t * w / 2, z + u[1] * s * l / 2 + u[0] * t * w / 2]);

  // ---- bridges
  for (const b of data.bridges || []) {
    const t = track(b.line), mid = t.at(t.length / 2), stone = hex('#8f897d'), pale = hex('#c9c3b6'), conc = hex('#b9b6af'), steel = hex('#6d5a48'), S = stops(t, 0, t.length, 3); B = batch(mid[0], mid[2]);
    const flat = (s, q) => { const p = t.at(s, q); return [p[0], p[2]]; }, y = s => t.at(s)[1], n = (s, q) => { const a = t.at(s - 0.05), c = t.at(s + 0.05), [x, z] = unit([a[0], a[2]], [c[0], c[2]]); return [-z * q, 0, x * q]; }, along = s => { const m = n(s, 1); return [m[2], 0, -m[0]]; };
    const pieces = (from, to, fn, step = 3) => { const c = stops(t, Math.max(0, from), Math.min(t.length, to), step); for (let i = 0; i + 1 < c.length; i++) fn(c[i], c[i + 1]); };
    // what you walk on (the picture of it is the deck mesh)
    pieces(0, t.length, (p, q) => solids.add([ccw([flat(p, -b.l), flat(q, -b.l), flat(q, b.r), flat(p, b.r)])], Math.min(y(p), y(q)) - 0.7, Math.max(y(p), y(q))), 1.5);
    const run = (q0, q1, lo, hi, from, to, col, opt = {}) => pieces(from, to, (p, q) => prism([flat(p, q0), flat(q, q0), flat(q, q1), flat(p, q1)], Math.min(y(p), y(q)) + lo, [y(p) + hi, y(q) + hi, y(q) + hi, y(p) + hi], col, { under: true, ...opt }), opt.step || 6);
    if (b.arches) {
      const A = b.arches, R = (A.span / 2), end = A.from + A.n * A.span + (A.n - 1) * A.pier, foot = A.water - 3.5;
      const soffit = s => { const k = (s - A.from) % (A.span + A.pier), d = (k - R) / R; return s < A.from || s > end || k > A.span ? A.spring : A.spring + (A.crown - A.spring) * Math.sqrt(Math.max(0, 1 - d * d)); };
      for (const side of [-1, 1]) {
        const q = side < 0 ? -b.l : b.r, N = 30, wall = (p, r, lo0, lo1, hi0, hi1, off, col, kind) => { const a = t.at(p, q + side * off), c = t.at(r, q + side * off); face([[a[0], lo0, a[2]], [c[0], lo1, c[2]], [c[0], hi1, c[2]], [a[0], hi0, a[2]]], n((p + r) / 2, side), col, kind, [[p, lo0], [r, lo1], [r, hi1], [p, hi0]]); };
        wall(0, A.from, foot, foot, y(0) - 0.05, y(A.from) - 0.05, 0, stone, STONE); wall(end, t.length, foot, foot, y(end) - 0.05, y(t.length) - 0.05, 0, stone, STONE);
        for (let i = 0; i < A.n; i++) { const s0 = A.from + i * (A.span + A.pier); if (i) wall(s0 - A.pier, s0, A.spring, A.spring, y(s0) - 0.05, y(s0) - 0.05, 0, stone, STONE);
          for (let k = 0; k < N; k++) { const u = k => s0 + R - Math.cos(Math.PI * k / N) * R, p = u(k), r = u(k + 1), h = k => A.spring + (A.crown - A.spring) * Math.sin(Math.PI * k / N); wall(p, r, h(k), h(k + 1), y(p) - 0.05, y(r) - 0.05, 0, stone, STONE);
            const o = 0.55, P = k => [s0 + R - Math.cos(Math.PI * k / N) * (R + o), A.spring + (A.crown + o - A.spring) * Math.sin(Math.PI * k / N)], [p1, h1] = P(k), [r1, g1] = P(k + 1), v = [[p, h(k)], [r, h(k + 1)], [r1, g1], [p1, h1]].map(([s, h]) => { const c = t.at(s, q + side * 0.08); return [c[0], h, c[2]]; }); face(v, n(s0 + R, side), hex(k % 2 ? '#a49d90' : '#968f82')); } }
      }
      for (let i = 0; i < A.n; i++) { const s0 = A.from + i * (A.span + A.pier), N = 24; for (let k = 0; k < N; k++) { const a = Math.PI * k / N, c = Math.PI * (k + 1) / N, P = (a, q) => { const v = t.at(s0 + R - Math.cos(a) * R, q); return [v[0], A.spring + (A.crown - A.spring) * Math.sin(a), v[2]]; }, m = along(s0 + R), g = (a + c) / 2; face([P(a, -b.l), P(c, -b.l), P(c, b.r), P(a, b.r)], [m[0] * Math.cos(g), -Math.sin(g), m[2] * Math.cos(g)], stone, STONE, [[a * R, 0], [c * R, 0], [c * R, b.l + b.r], [a * R, b.l + b.r]]); }
        if (i) { const p = s0 - A.pier, r = s0; prism([flat(p, -b.l), flat(p + A.pier / 2, -b.l - 1.7), flat(r, -b.l), flat(r, b.r), flat(p + A.pier / 2, b.r + 1.7), flat(p, b.r)], foot, A.spring + 0.9, stone, { kind: STONE, top: pale }); } }
      for (const [p, r] of [[0, A.from], [end, t.length]]) solids.add([ccw([flat(p, -b.l), flat(r, -b.l), flat(r, b.r), flat(p, b.r)])], foot, y(p) - 0.2);
      for (const [q, s] of [[-b.l, 'l'], [b.r, 'r']]) { const k = Math.sign(q), [f, e] = b.rail[s]; run(q, q + k * 0.28, -0.42, -0.02, f, e, pale, { solid: false }); run(q - k * 0.42, q + k * 0.06, -0.02, 0.92, f, e, stone, { kind: STONE }); run(q - k * 0.5, q + k * 0.14, 0.92, 1.08, f, e, pale, { solid: false });
        for (let s = f + 3; s < e; s += 14) lamp(t.at(s, q - k * 0.18), 1.08); }
    } else if (b.kind === 'concrete') {
      const F = b.fill, lo = s => heightAt(...flat(s, 0)) - 7; prism([flat(0, -b.l), ...t.cuts.filter(c => c > 0 && c < F).map(c => flat(c, -b.l)), flat(F, -b.l), flat(F, b.r), ...t.cuts.filter(c => c > 0 && c < F).reverse().map(c => flat(c, b.r)), flat(0, b.r)], -24, Math.min(y(0), y(F)) - 0.35, conc);
      run(-b.l, b.r, -0.38, -0.03, 0, t.length, conc); for (const q of [-5.6, -2, 1.6, 5]) run(q - 0.22, q + 0.22, -1.75, -0.38, F, t.length, hex('#5f6a63'), { solid: false, step: 12 });
      for (const s of b.piers) { const u = along(s), p = t.at(s, (b.r - b.l) / 2); prism(rect(p[0], p[2], [u[0], u[2]], 1.5, b.l + b.r - 1), y(s) - 2.7, y(s) - 1.75, conc, { under: true }); for (const q of [-b.l + 2.2, 0, b.r - 2.2]) { const c = t.at(s, q); prism(rect(c[0], c[2], [u[0], u[2]], 1.2, 1.2), -28, y(s) - 2.7, conc); } }
      for (const [q, s] of [[-b.l, 'l'], [b.r, 'r']]) { const k = Math.sign(q), [f, e] = b.rail[s]; run(q - k * 0.3, q, -0.03, 0.72, f, e, conc); const post = hex('#8d9296'), top = []; pieces(f, e, (p, r) => { const a = t.at(p, q - k * 0.15), c = t.at(r, q - k * 0.15); for (const h of [0.95, 1.2]) bar([a[0], a[1] + h, a[2]], [c[0], c[1] + h, c[2]], 0.09, post); bar([a[0], a[1] + 0.7, a[2]], [a[0], a[1] + 1.2, a[2]], 0.09, post); top.push(p); }, 2.5); }
    } else { // the footbridge: planks on steel beams, wooden posts and rails, stone abutments
      const wood = hex('#7a6248'), dark = hex('#4a4239'); pieces(0, t.length, (p, q) => prism([flat(p + 0.02, -b.l), flat(q - 0.02, -b.l), flat(q - 0.02, b.r), flat(p + 0.02, b.r)], y(p) - 0.07, y(p) + 0.01, hex(Math.round(p / 0.3) % 3 ? '#8f7a60' : '#84705a'), { solid: false, under: true }), 0.3);
      for (const q of [-0.72, 0.72]) run(q - 0.1, q + 0.1, -0.62, -0.07, 0, t.length, dark, { solid: false });
      for (const s of b.piers) { const p = t.at(s), u = along(s); prism(rect(p[0], p[2], [u[0], u[2]], 0.7, 2.6), heightAt(p[0], p[2]) - 1, p[1] - 0.62, hex('#8f897d'), { kind: STONE }); }
      for (const [s, g] of [[0, -1], [t.length, 1]]) { // an earth ramp down to the path
        const p = t.at(s), u = along(s).map(v => v * g), at = d => [p[0] + u[0] * d, p[2] + u[2] * d], N = 16, L = 5, h = d => p[1] + (heightAt(...at(L)) + 0.03 - p[1]) * d / L; if (p[1] - heightAt(...at(1)) < 0.25) continue;
        for (let i = 0; i < N; i++) { const a = at(L * i / N), b = at(L * (i + 1) / N), v = [-u[2] * 1.2, u[0] * 1.2]; prism([[a[0] - v[0], a[1] - v[1]], [b[0] - v[0], b[1] - v[1]], [b[0] + v[0], b[1] + v[1]], [a[0] + v[0], a[1] + v[1]]], p[1] - 4, [h(L * i / N), h(L * (i + 1) / N), h(L * (i + 1) / N), h(L * i / N)], hex('#b3ada0')); } }
      for (const s of [0.4, t.length - 0.4]) { const p = t.at(s), u = along(s); prism(rect(p[0], p[2], [u[0], u[2]], 1.2, 3.8), heightAt(p[0], p[2]) - 2, p[1] - 0.08, hex('#a7a093'), { kind: STONE }); }
      for (const k of [-1, 1]) { const q = k < 0 ? -b.l : b.r; pieces(0, t.length, (p, r) => { const a = t.at(p, q), c = t.at(r, q); bar([a[0], a[1] - 0.3, a[2]], [a[0], a[1] + 1.12, a[2]], 0.1, wood); bar([a[0], a[1] + 1.12, a[2]], [c[0], c[1] + 1.12, c[2]], 0.16, wood, 0.06); for (const h of [0.18, 0.36, 0.54, 0.72, 0.9]) bar([a[0], a[1] + h, a[2]], [c[0], c[1] + h, c[2]], 0.035, steel, 0.05); solids.add([ccw([flat(p, q - 0.08), flat(r, q - 0.08), flat(r, q + 0.08), flat(p, q + 0.08)])], y(p) - 0.5, y(p) + 1.12); }, 2); }
    }
  }
  function lamp(p, h) { const c = hex('#2b2f2e'); bar([p[0], p[1] + h, p[2]], [p[0], p[1] + h + 2.9, p[2]], 0.11, c); prism(rect(p[0], p[2], [1, 0], 0.34, 0.34), p[1] + h + 2.9, p[1] + h + 3.4, hex('#f4efe0'), { solid: false, under: true }); prism(rect(p[0], p[2], [1, 0], 0.42, 0.42), p[1] + h + 3.4, p[1] + h + 3.5, c, { solid: false, under: true }); }

  // ---- stairs. Each step starts where the ground has fallen by one more riser, so a flight is steep where the hill is
  function flight(pts, w, { n = 0, col = '#bfbab0', cheek = true } = {}) {
    const line = pts.map(p => [p[0], p[1], 0]); if (heightAt(...pts[0]) < heightAt(...pts[pts.length - 1])) line.reverse(); const t = track(line), L = t.length, M = Math.ceil(L / 0.05), h = [];
    B = batch(pts[0][0], pts[0][1]); for (let i = 0; i <= M; i++) { const s = L * i / M; let y = -1e9; for (const q of [-0.5, -0.25, 0, 0.25, 0.5]) { const p = t.at(s, w * q); y = Math.max(y, heightAt(p[0], p[2])); } h.push(y); } for (let i = M - 1; i >= 0; i--) h[i] = Math.max(h[i], h[i + 1]);
    const drop = h[0] - h[M]; if (drop < 0.3) return; const steps = n || Math.max(2, Math.round(drop / 0.165)), rise = drop / steps, edge = [0]; for (let k = 1; k < steps; k++) { let i = h.findIndex(y => y <= h[0] - rise * k + 1e-6); edge.push(L * i / M); } edge.push(L);
    for (let k = 1; k < edge.length; k++) if (edge[k] - edge[k - 1] < 0.28) edge[k] = Math.min(L + 0.28 * steps, edge[k - 1] + 0.28);
    const c = hex(col), top = hex(col, 1.12), flat = (s, q) => { const p = t.at(s, q); return [p[0], p[2]]; };
    for (let k = 0; k < steps; k++) { const y = h[0] - rise * k + 0.02; prism([flat(edge[k], -w / 2), flat(edge[k + 1] + 0.03, -w / 2), flat(edge[k + 1] + 0.03, w / 2), flat(edge[k], w / 2)], y - rise - 0.5, y, c, { top }); }
    if (cheek) for (const q of [-1, 1]) for (let k = 0; k < steps; k += 1) { const y = h[0] - rise * k + 0.22; prism([flat(edge[k], q * w / 2), flat(edge[k + 1], q * w / 2), flat(edge[k + 1], q * (w / 2 + 0.28)), flat(edge[k], q * (w / 2 + 0.28))], y - rise - 0.9, [y, y - rise, y - rise, y], c); }
    if (cheek && drop > 0.6) { const col = hex('#3a3f42'), q = w / 2 + 0.14; for (const m of [-1, 1]) { const P = k => { const p = t.at(edge[k], m * q); return [p[0], h[0] - rise * k + 1.12, p[2]]; }, ks = []; for (let k = 0; k <= steps; k += Math.max(1, Math.round(steps / Math.ceil(L / 2)))) ks.push(k); if (ks[ks.length - 1] !== steps) ks.push(steps); ks.forEach((k, i) => { const a = P(k); bar([a[0], a[1] - 0.9, a[2]], a, 0.045, col); if (i) bar(P(ks[i - 1]), a, 0.05, col); }); } }
  }
  for (const f of data.flights || []) flight([f.a, f.b], f.w, { n: f.n, col: f.col, cheek: false });
  const taken = (data.flights || []).map(f => [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2, f.w / 2]);
  for (const p of data.paths) if (p.k === 'steps') { const q = toPts(p.p); if (!taken.some(t => Math.hypot(q[0][0] - t[0], q[0][1] - t[1]) < t[2])) flight(q, p.w); }

  // ---- courts: nets, and the fence round them
  for (const c of data.courts || []) {
    const [x, z] = c.at, v = [-c.u[1], c.u[0]], y = heightAt(x, z), net = hex('#2d3134'), a = [x - v[0] * 6.4, z - v[1] * 6.4], b = [x + v[0] * 6.4, z + v[1] * 6.4]; B = batch(x, z);
    prism(rect(x, z, v, 12.8, 0.03), y + 0.12, y + 0.86, net, { solid: false }); solids.add([ccw(rect(x, z, v, 12.8, 0.1))], y - 1, y + 0.95); prism(rect(x, z, v, 12.8, 0.05), y + 0.86, y + 0.93, hex('#eeeeea'), { solid: false, under: true }); for (const p of [a, b]) bar([p[0], y - 0.2, p[1]], [p[0], y + 1.07, p[1]], 0.08, net);
  }
  for (const f of data.fences || []) {
    const r = toPts(f.r), col = hex('#1f2624'), screen = hex('#23402f'); r.forEach((p, i) => { if (f.open && i === r.length - 1) return; const q = r[(i + 1) % r.length], [ux, uz, L] = unit(p, q), n = Math.max(1, Math.round(L / 3)); B = batch(p[0], p[1]);
      for (let k = 0; k < n; k++) { const a = [p[0] + ux * L * k / n, p[1] + uz * L * k / n], b = [p[0] + ux * L * (k + 1) / n, p[1] + uz * L * (k + 1) / n], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ya = heightAt(...a), yb = heightAt(...b); bar([a[0], ya - 0.3, a[1]], [a[0], ya + 3, a[1]], 0.07, col); bar([a[0], ya + 3, a[1]], [b[0], yb + 3, b[1]], 0.05, col);
        if (f.gates.some(g => Math.hypot(g[0] - m[0], g[1] - m[1]) < 1.8)) continue; solids.add([ccw(rect(m[0], m[1], [ux, uz], L / n, 0.12))], ya - 1, ya + 3); const g = (y0, y1, c) => prism(rect(m[0], m[1], [ux, uz], L / n, 0.02), ya + y0, [ya + y1, yb + y1, yb + y1, ya + y1], c, { solid: false }); g(0.05, 1.95, screen); for (const h of [2.2, 2.45, 2.7]) bar([a[0], ya + h, a[1]], [b[0], yb + h, b[1]], 0.014, col); }
    });
  }

  // ---- raised terraces with their low walls, handrails, and tables under umbrellas
  for (const d of data.decks || []) { const r = toPts(d.r); B = batch(...r[0]); prism(r, Math.min(...r.map(p => heightAt(...p))) - 1.2, d.y, hex(d.col), { kind: STONE, top: hex(d.top) }); }
  for (const w of data.parapets || []) { const l = toPts(w.l); for (let i = 0; i + 1 < l.length; i++) { const [x, z, L] = unit(l[i], l[i + 1]), m = [(l[i][0] + l[i + 1][0]) / 2, (l[i][1] + l[i + 1][1]) / 2]; B = batch(...m); prism(rect(...m, [x, z], L + w.w, w.w), w.y - 0.1, w.y + w.h, hex(w.col), { kind: STONE, solid: false }); prism(rect(...m, [x, z], L + w.w + 0.1, w.w + 0.1), w.y + w.h, w.y + w.h + 0.09, hex('#bdb9af'), { solid: false, under: true }); solids.add([ccw(rect(...m, [x, z], L, w.w))], w.y - 1, w.y + w.h + 0.09); } }
  for (const [x, z, y, X, Z, Y] of data.handrails || []) { const c = hex('#9a9ea1'); B = batch(x, z); bar([x, y + 0.92, z], [X, Y + 0.92, Z], 0.05, c); for (const p of [[x, y, z], [X, Y, Z]]) bar([p[0], p[1] - 0.3, p[2]], [p[0], p[1] + 0.92, p[2]], 0.05, c); }
  for (const [x, z, y] of data.tables || []) { const iron = hex('#34383b'), blue = hex('#1d3657'), pale = hex('#264468'); B = batch(x, z); bar([x, y, z], [x, y + 2.5, z], 0.05, iron); const disc = (r, n = 8) => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * 2 * Math.PI) * r, z + Math.sin(i / n * 2 * Math.PI) * r]); prism(disc(0.55), y + 0.70, y + 0.74, iron, { solid: false, under: true }); solids.add([ccw(disc(0.5))], y, y + 0.74);
    const e = disc(1.45), top = [x, y + 2.62, z]; e.forEach((p, i) => { const q = e[(i + 1) % 8], a = [p[0], y + 2.12, p[1]], b = [q[0], y + 2.12, q[1]], n = normal(a, b, top).map((v, _, m) => m[1] < 0 ? -v : v), c = i % 2 ? pale : blue; B.tri([[a], [top], [b]], n, c); B.tri([[a], [b], [top]], n.map(v => -v), c); });
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + x, c = [x + Math.cos(a) * 1.0, z + Math.sin(a) * 1.0], u = [-Math.sin(a), Math.cos(a)]; prism(rect(...c, u, 0.44, 0.42), y + 0.42, y + 0.46, iron, { solid: false, under: true }); prism(rect(c[0] + Math.cos(a) * 0.2, c[1] + Math.sin(a) * 0.2, u, 0.44, 0.04), y + 0.46, y + 0.88, iron, { solid: false }); for (const [s, t] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) { const f = [c[0] + u[0] * s + Math.cos(a) * t, c[1] + u[1] * s + Math.sin(a) * t]; bar([f[0], y, f[1]], [f[0], y + 0.42, f[1]], 0.03, iron); } } }

  // ---- benches and blocks of stone
  for (const b of data.blocks || []) { const t = b.on * Math.PI / 180, y = b.y ?? heightAt(...b.at); B = batch(...b.at); prism(rect(...b.at, [Math.cos(t), Math.sin(t)], b.l, b.w), y - (b.deep || 0.4), y + b.h, hex(b.col), { top: hex(b.col, 1.08) }); }

  // ---- rings of stones: a labyrinth, a fire pit
  for (const [x, z, R, h, c] of data.circles || []) { const n = Math.max(7, Math.round(2 * Math.PI * R / 0.62)); B = batch(x, z); for (let i = 0; i < n; i++) { if (R > 1 && h < 0.3 && i === 0) continue; const a = i / n * 2 * Math.PI, p = [x + Math.cos(a) * R, z + Math.sin(a) * R], y = heightAt(...p), k = 0.36 + 0.16 * Math.sin(i * 7.3 + R); prism(rect(...p, [-Math.sin(a), Math.cos(a)], k, 0.26 + h * 0.3), y - 0.2, y + h * (0.75 + 0.35 * Math.sin(i * 3.1)), hex(c, 0.92 + 0.1 * Math.sin(i * 5)), { solid: h > 0.35 }); } }

  if (data.stadium) buildStadium({ hex, prism, bar, face, solids, heightAt, batch: (x, z) => { B = batch(x, z); } });

  // ---- goals
  for (const a of data.areas) if (/football|hockey|soccer/.test(a.field?.kind)) {
    const f = a.field, white = hex('#f2f2ee'), at = (p, q) => [f.at[0] + f.u[0] * p - f.u[1] * q, f.at[1] + f.u[1] * p + f.u[0] * q], foot = a.field.kind === 'football', hockey = a.field.kind === 'hockey'; B = batch(...f.at);
    for (const s of [-1, 1]) { const L = foot ? 54.864 : hockey ? 45.7 : Math.min(52.5, f.long / 2 - 5), w = foot ? 2.82 : hockey ? 1.83 : 3.66, h = foot ? 3.05 : hockey ? 2.14 : 2.44, P = (p, q, y) => { const g = at(s * p, q); return [g[0], heightAt(...at(s * L, 0)) + y, g[1]]; }, bars = foot ? [[P(L + 2, 0, -1), P(L + 2, 0, 2.2)], [P(L + 2, 0, 2.2), P(L, 0, h)], [P(L, -w, h), P(L, w, h)], [P(L, -w, h), P(L, -w, 10.6)], [P(L, w, h), P(L, w, 10.6)]] : [[P(L, -w, 0), P(L, -w, h)], [P(L, w, 0), P(L, w, h)], [P(L, -w, h), P(L, w, h)], [P(L, -w, h), P(L + 1.8, -w, 0)], [P(L, w, h), P(L + 1.8, w, 0)], [P(L + 1.8, -w, 0.05), P(L + 1.8, w, 0.05)]];
      for (const [p, q] of bars) bar(p, q, foot ? 0.16 : 0.1, white); const post = foot ? [[L + 2, 0]] : [[L, -w], [L, w]]; for (const [p, q] of post) { const g = at(s * p, q); solids.addTrunk(g[0], g[1], 0.14, heightAt(...g) - 1, heightAt(...g) + h); } }
  }

  // ---- solar trackers: a panel on a post, all turned to the sun
  for (let i = 0; i < (data.solar || []).length; i += 3) {
    const [x, z, turn] = data.solar.slice(i, i + 3), y = heightAt(x, z), u = [Math.cos(turn), Math.sin(turn)]; let v = [-u[1], u[0]]; if (v[0] < 0) v = v.map(k => -k); B = batch(x, z); const steel = hex('#8f9498'), glass = hex('#23406f'), t = 0.66, C = Math.cos(t), S = Math.sin(t), n = [v[0] * S, C, v[1] * S];
    const P = (p, q, d = 0) => [x + u[0] * p + v[0] * q * C + n[0] * d, y + 3 - q * S + n[1] * d, z + u[1] * p + v[1] * q * C + n[2] * d]; bar([x, y - 0.5, z], [x, y + 3, z], 0.26, steel); solids.addTrunk(x, z, 0.2, y - 1, y + 3);
    face([P(-3.4, -2.3), P(3.4, -2.3), P(3.4, 2.3), P(-3.4, 2.3)], n, hex('#c5ccd2')); face([P(-3.4, -2.3, -0.05), P(-3.4, 2.3, -0.05), P(3.4, 2.3, -0.05), P(3.4, -2.3, -0.05)], n.map(k => -k), steel);
    for (let a = 0; a < 6; a++) for (let b = 0; b < 2; b++) { const p = -3.36 + a * 1.12, q = -2.26 + b * 2.26; face([P(p + 0.03, q + 0.03, 0.02), P(p + 1.09, q + 0.03, 0.02), P(p + 1.09, q + 2.23, 0.02), P(p + 0.03, q + 2.23, 0.02)], n, glass); }
  }
}
