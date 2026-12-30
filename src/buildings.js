// buildings.js: every ordinary building, extruded from its OSM footprint.
//
// - Each building stands on a level pad: the median ground height along its outline. Walls start below the lowest
//   ground point so nothing floats on a slope; facade details are measured from the pad so doors and floors line up.
// - Flat roofs get a parapet. roof:shape gabled / hipped / pyramidal get a simple pitched roof over the footprint's
//   minimum-area rectangle (only when the footprint is close to that rectangle; otherwise flat).
// - Everything is batched into ~250 m chunks: one merged geometry and one draw call per chunk, all sharing ONE
//   ShaderMaterial. The shader draws windows, floor lines, a base course and a cornice band from per-vertex attributes
//   (no textures, no extra geometry), and fades the detail out with distance before it can shimmer.
// - Landmark ids (src/landmarks/) are skipped here; they still collide via their footprint.
import * as THREE from 'three';
import { U, LIGHT, FOG, palette } from './look.js';
import { createSolids, roofMap } from './solids.js';
import { createHomes } from './homes.js';
import { decorate } from './details.js';
import { toPts, hash, area, Grid } from './geom.js';

const CHUNK = 250;
const SMALL = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'shed', 'garage', 'hut', 'cabin']);

// Per vertex: position, normal, color, aFac (u along the wall, v above the pad, wall top above the pad, kind),
// aStyle (floor height, window width, bay width, span of whole bays). kind 0 = roof, 1 = facade, 2 = plain wall.
// aWin (window height, sill height within the floor, type, height of the ground storey), aExt (fall of the wall top per
// metre of u, foot above the pad, ground-storey window height, its sill). Window types: 0 six over six, 1 round-arched,
// 2 one over one, 3 two over two, 4 large panes in dark frames, 5 triple sash under a transom; + 100 sets them in pairs; type + 10 * ground-storey type.
class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.F = []; this.S = []; this.W = []; this.X = []; }
  tri(verts, n, col, fac = [], style = NO_STYLE) { // verts: [[x, y, z], [u, v]?]
    for (const [p, uv] of verts) {
      this.P.push(...p); this.N.push(...n); this.C.push(...col);
      this.F.push(uv ? uv[0] : 0, uv ? uv[1] : 0, uv?.[2] ?? fac[0] ?? 0, fac[1] ?? 0); this.S.push(style[0], style[1], style[2], style[3]); const w = style.win || NO_WIN; this.W.push(w[0], w[1], w[2], w[3]); this.X.push(fac[3] ?? 0, fac[4] ?? -99, w[4], w[5]);
    }
  }
  quad(a, b, c, d, n, col, fac, style) { this.tri([a, b, c, a, c, d], n, col, fac, style); }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.F, 4));
    g.setAttribute('aStyle', new THREE.Float32BufferAttribute(this.S, 4));
    g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.W, 4));
    g.setAttribute('aExt', new THREE.Float32BufferAttribute(this.X, 4));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}
const NO_STYLE = [3.6, 0, 1, 0], NO_WIN = [0, 0, 0, 0, 0, 0];
const rgb = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };

// Outward wall normal of edge a->b (outer rings are counter-clockwise in x/z, holes the other way; fetch_campus.py
// orients them), so this points away from the solid for both.
const outward = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dz / L, 0, -dx / L]; };

// Miter-offset a ring by d metres toward its solid side.
function inset(r, d) {
  return r.map((p, i) => {
    const n1 = outward(r[(i - 1 + r.length) % r.length], p), n2 = outward(p, r[(i + 1) % r.length]);
    let mx = n1[0] + n2[0], mz = n1[2] + n2[2]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = d / Math.max(0.5, mx * n1[0] + mz * n1[2]);
    return [p[0] - mx * k, p[1] - mz * k];
  });
}

// Walls of one ring from y0 to y1. Window bays are centred on each wall, so corners never cut a window in half.
// On a hillside a wall runs on down past the pad: whole storeys that stand clear of the ground there get windows too.
// Splits a wall into runs of window bays, each with how many storeys it goes down: [from, to, storeys] in metres along it.
let ground = null;
function storeys(a, b, L, o, bay, count, base, style, kind) {
  const fh = style[0], win = style.win; if (!ground || kind < 0.9 || kind > 1.45 || !count || !win || !win[0] || win[3] > 0 || win[4] > 0) return [[0, L, 0]];
  const at = s => ground(a[0] + (b[0] - a[0]) * s / L, a[1] + (b[1] - a[1]) * s / L), runs = [];
  for (let k = 0; k < count; k++) { const s0 = k ? o + k * bay : 0, s1 = k === count - 1 ? L : o + (k + 1) * bay, n = Math.max(0, Math.floor((base - Math.max(at(s0), at((s0 + s1) / 2), at(s1)) + 0.35) / fh)); const l = runs[runs.length - 1]; if (l && l[2] === n) l[1] = s1; else runs.push([s0, s1, n]); }
  return runs;
}

function walls(B, r, y0, y1, base, top, col, kind, style) {
  const bay = style[2];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) continue;
    const count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2, st = [style[0], style[1], bay, count * bay]; st.win = style.win;
    for (const [s0, s1, n] of y0 < base - style[0] * 0.9 ? storeys(a, b, L, o, bay, count, base, style, kind) : [[0, L, 0]]) {
      const d = n * style[0], v0 = y0 - base + d, v1 = y1 - base + d, P = s => [a[0] + (b[0] - a[0]) * s / L, a[1] + (b[1] - a[1]) * s / L], p = P(s0), q = P(s1);
      B.quad([[p[0], y0, p[1]], [s0 - o, v0]], [[q[0], y0, q[1]], [s1 - o, v0]], [[q[0], y1, q[1]], [s1 - o, v1]], [[p[0], y1, p[1]], [s0 - o, v1]],
        outward(a, b), col, [top + d, kind], st);
    }
  }
}

function cap(B, rings, y, col) {
  const V = THREE.Vector2, contour = rings[0].map(p => new V(p[0], p[1])), holes = rings.slice(1).map(r => r.map(p => new V(p[0], p[1])));
  const all = [contour, ...holes].flat();
  for (const f of THREE.ShapeUtils.triangulateShape(contour, holes)) B.tri(f.map(i => [[all[i].x, y, all[i].y]]), [0, 1, 0], col);
}

// Minimum-area rectangle over the convex hull edges: [cx, cz, ux, uz (long axis), L, W].
function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const p of r) { const s = p[0] * ux + p[1] * uz, t = -p[0] * uz + p[1] * ux; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    if (!best || (s1 - s0) * (t1 - t0) < best.A) best = { A: (s1 - s0) * (t1 - t0), ux, uz, s: (s0 + s1) / 2, t: (t0 + t1) / 2, L: s1 - s0, W: t1 - t0 };
  }
  const { ux, uz, s, t } = best, cx = s * ux - t * uz, cz = s * uz + t * ux;
  return best.L >= best.W ? [cx, cz, ux, uz, best.L, best.W, best.A] : [cx, cz, -uz, ux, best.W, best.L, best.A];
}

// Gabled, hipped or pyramidal roof over the rectangle, ridge along the long axis, 0.4 m overhang.
function pitchedRoof(B, box, shape, eave, rise, wallCol, roofCol, base, run, kind = 2, ends = false) {
  const [cx, cz, ux, uz, L0, W0] = box, ov = 0.4, L = L0 / 2 + ov, W = W0 / 2 + ov;
  const at = (s, t, y) => [cx + ux * s - uz * t, eave + y, cz + uz * s + ux * t];
  const half = shape === 'gabled' ? L : shape === 'pyramidal' ? 0 : Math.max(0, L - W);
  const ridge = rise * (W / (W0 / 2)); // the overhang continues the slope down past the eave line
  const yE = rise - ridge;
  const face = (a, b, c, d) => { // planar quad (or triangle when c == d), normal from its corners
    const e1 = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), e2 = new THREE.Vector3(...c).sub(new THREE.Vector3(...a));
    let n = e1.cross(e2).normalize(); if (n.y < 0) n.negate();
    B.tri([[a], [b], [c]], n.toArray(), roofCol);
    if (c !== d) B.tri([[a], [c], [d]], n.toArray(), roofCol);
  };
  if (B.solid && L0 > 2 && W0 > 2 && shape !== 'deck') { // the eaves stick out past the walls
    const c = (s, t) => { const q = at(s, t, 0); return [q[0], q[2]]; }, r = [c(-L, -W), c(L, -W), c(L, W), c(-L, W)]; B.solid(r, eave + yE - 0.05, eave + 0.12);
  }
  if (shape === 'deck') { // steep slopes up to a flat top, `run` metres in from the walls
    if (ends) { // stone end walls instead of slopes at the two ends
      const w = W0 / 2 - run, o = rise * ov / run;
      for (const g of [-1, 1]) { face(at(-L, g * W, -o), at(L, g * W, -o), at(L, g * w, rise), at(-L, g * w, rise));
        const x = g * L0 / 2, a = at(x, -W0 / 2, 0), b = at(x, W0 / 2, 0), c = at(x, w, rise), d = at(x, -w, rise), v = (q, u) => [q, [u, q[1] - base]];
        B.quad(v(a, 0), v(b, W0), v(c, W0 / 2 + w), v(d, W0 / 2 - w), [ux * g, 0, uz * g], wallCol, [99, kind]); }
      face(at(-L, -w, rise), at(L, -w, rise), at(L, w, rise), at(-L, w, rise)); return;
    }
    const k = (run + ov) / run, y = rise - rise * k, e = [[-L, -W], [L, -W], [L, W], [-L, W]], i = e.map(([a, b]) => [a - Math.sign(a) * (run + ov), b - Math.sign(b) * (run + ov)]);
    for (let q = 0; q < 4; q++) { const n = (q + 1) % 4; face(at(...e[q], y), at(...e[n], y), at(...i[n], rise), at(...i[q], rise)); } face(...i.map(p => at(...p, rise))); return;
  }
  const r0 = at(-half, 0, rise), r1 = at(half, 0, rise);
  face(at(-L, -W, yE), at(L, -W, yE), r1, r0);
  face(at(L, W, yE), at(-L, W, yE), r0, r1);
  if (shape === 'gabled') { // gable end walls, on the wall plane
    for (const sgn of [-1, 1]) {
      const a = at(sgn * L0 / 2, -W0 / 2, 0), b = at(sgn * L0 / 2, W0 / 2, 0), c = at(sgn * L0 / 2, 0, rise);
      B.tri([[a, [0, a[1] - base]], [b, [W0, b[1] - base]], [c, [W0 / 2, c[1] - base]]], [ux * sgn, 0, uz * sgn], wallCol, [99, kind]); // the same stone, brick or boards as the wall below
    }
  } else {
    face(at(L, -W, yE), at(L, W, yE), r1, r1);
    face(at(-L, W, yE), at(-L, -W, yE), r0, r0);
  }
}

// The measured roof (b.grid, tools/bake_lidar.py): 1 m cells of real roof height, clipped to the footprint. Steep steps
// (a tower's side, a dormer's cheek) take the wall colour. Walls follow the roof's own edge.
function gridRoof(B, rings, g, foot, base, wallCol, roofCol, style, kind) {
  const nz = g.v.length / g.nx, pal = g.pal && g.pal.map(h => rgb(h)); // colours measured cell by cell (tools/bake_ortho.py)
  const colour = (x, z) => pal ? pal[+g.c[Math.min(Math.max(Math.round(z - g.z0), 0), nz - 1) * g.nx + Math.min(Math.max(Math.round(x - g.x0), 0), g.nx - 1)]] : roofCol;
  const at = (x, z) => {
    const fx = Math.min(Math.max(x - g.x0, 0), g.nx - 1.001), fz = Math.min(Math.max(z - g.z0, 0), nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * g.nx + i, V = g.v;
    return Math.max(base + 1.5, g.y0 + ((V[k] * (1 - u) + V[k + 1] * u) * (1 - v) + (V[k + g.nx] * (1 - u) + V[k + g.nx + 1] * u) * v) / 10);
  };
  const clip = (poly, axis, lim, sign) => { // keep the side where sign * (p[axis] - lim) >= 0
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], a = sign * (p[axis] - lim), b = sign * (q[axis] - lim);
      if (a >= 0) out.push(p);
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    return out;
  };
  const V = THREE.Vector2, contour = rings[0].map(p => new V(...p)), holes = rings.slice(1).map(r => r.map(p => new V(...p))), all = [contour, ...holes].flat();
  const flat = p => [p[0], at(p[0], p[1]), p[1]];
  for (const f of THREE.ShapeUtils.triangulateShape(contour, holes)) {
    const t = f.map(i => [all[i].x, all[i].y]), xs = t.map(p => p[0]), zs = t.map(p => p[1]);
    for (let i = Math.floor(Math.min(...xs)); i < Math.max(...xs); i++) {
      const strip = clip(clip(t, 0, i, 1), 0, i + 1, -1);
      if (strip.length < 3) continue;
      for (let j = Math.floor(Math.min(...zs)); j < Math.max(...zs); j++) {
        const cell = colour(i + 0.5, j + 0.5);
        const c = clip(clip(strip, 1, j, 1), 1, j + 1, -1);
        for (let k = 1; k + 1 < c.length; k++) {
          const p = [flat(c[0]), flat(c[k]), flat(c[k + 1])];
          const e1 = p[1].map((v, m) => v - p[0][m]), e2 = p[2].map((v, m) => v - p[0][m]);
          let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          const L = Math.hypot(...n); if (L < 1e-6) continue;
          n = n.map(v => v / L * (n[1] < 0 ? -1 : 1));
          B.tri(p.map(v => [v]), n, n[1] < 0.35 ? wallCol : cell);
        }
      }
    }
  }
  for (const r of rings) for (let i = 0; i < r.length; i++) { // walls in ~1 m steps along the edge
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) continue;
    const bay = style[2], count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2, st = [style[0], style[1], bay, count * bay], n = Math.ceil(L); st.win = style.win;
    const tops = Array.from({ length: n + 1 }, (_, k) => at(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n));
    const low = [...tops].sort((x, y) => x - y)[Math.floor(n * 0.2)] - base; // windows stop below the wall's usual eave
    for (let k = 0; k < n; k++) {
      const P = m => [a[0] + (b[0] - a[0]) * m / n, a[1] + (b[1] - a[1]) * m / n], p = P(k), q = P(k + 1), u = L * k / n - o, w = L * (k + 1) / n - o;
      B.quad([[p[0], foot, p[1]], [u, foot - base]], [[q[0], foot, q[1]], [w, foot - base]], [[q[0], tops[k + 1], q[1]], [w, tops[k + 1] - base]], [[p[0], tops[k], p[1]], [u, tops[k] - base]],
        outward(a, b), wallCol, [low, kind], st);
    }
  }
}

// Towers, cupolas and big chimneys (b.towers, tools/bake_lidar.py): stacked boxes, then a spire to the apex.
function tower(B, [cx, cz, ux, uz, foot, tiers, apex], wallCol, trimCol, roofCol) {
  const at = (s, t, y) => [cx + ux * s - uz * t, y, cz + uz * s + ux * t];
  let y0 = foot;
  tiers.forEach(([l, w, y1], i) => {
    const c = [[-l, -w], [l, -w], [l, w], [-l, w]], last = i === tiers.length - 1, tip = last && apex - y1 > 1 ? apex : y1 + 0.01;
    { const q = c.map(([e, f]) => { const v = at(e, f, 0); return [v[0], v[2]]; }); B.solid(area(q) < 0 ? q.reverse() : q, y0, y1); }
    for (let k = 0; k < 4; k++) {
      const a = c[k], b = c[(k + 1) % 4], s = (a[0] + b[0]) / 2, t = (a[1] + b[1]) / 2, L = Math.hypot(s, t) || 1;
      const n = [(ux * s - uz * t) / L, 0, (uz * s + ux * t) / L];
      B.quad([at(...a, y0)], [at(...b, y0)], [at(...b, y1)], [at(...a, y1)], n, wallCol);
      const h = tip - y1, m = Math.hypot(h, L), sn = [n[0] * h / m, L / m, n[2] * h / m]; // the spire's face (a flat cap when tip = top)
      B.tri([[at(...a, y1)], [at(...b, y1)], [at(0, 0, tip)]], sn, h > 1 ? roofCol : trimCol);
    }
    y0 = y1;
  });
}

// A building composed by hand (data/<name>-style.json "parts"), for shapes the scan only blurs. Each part is a prism
// { poly: [x, z, ...] } or a ring sector { c: [x, z], r: [bottom, top], a: [from, to] in degrees from east toward south },
// with y: [bottom, top], wall / roof colours and mat (glass, zinc, stone, smooth).
function outlines(list, base) { // the ground plan of a hand-composed building
  return list.filter(p => !p.open && (p.y[0] < base + 2 || p.r && p.inner)).map(p => {
    if (p.ex) { const [x, z, ux, uz, s0, s1] = p.ex, [t0, t1] = p.wallT || [p.prof[0][0], p.prof[p.prof.length - 1][0]], r = [[s0, t0], [s1, t0], [s1, t1], [s0, t1]].map(([s, t]) => [x + ux * s - uz * t, z + uz * s + ux * t]); return [area(r) < 0 ? r.reverse() : r]; }
    if (p.box) { const [x, z, ux, uz, l, w] = p.box; return [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [x + ux * s * l / 2 - uz * t * w / 2, z + uz * s * l / 2 + ux * t * w / 2])]; }
    if (p.poly) { const r = toPts(p.poly); return [area(r) < 0 ? r.reverse() : r]; }
    const r = p.r[0], n = Math.ceil((p.a[1] - p.a[0]) / 8), arc = []; for (let i = 0; i <= n; i++) { const t = (p.a[0] + (p.a[1] - p.a[0]) * i / n) * Math.PI / 180; arc.push([p.c[0] + Math.cos(t) * r, p.c[1] + Math.sin(t) * r]); }
    return [p.a[1] - p.a[0] < 359 ? [...arc, p.c] : arc];
  });
}
const KIND = { plain: 2, stone: 1.3, brick: 1.4, clapboard: 1.2, smooth: 1, glass: 0.8, zinc: 2.05, metal: 1.05 };
const windows = w => { const s = [w.fh || 3.3, w.w, w.bay, 0]; s.win = [w.h, w.sill ?? 0.8, (w.type || 0) + 10 * (w.gtype || 0) + (w.pairs ? 100 : 0), w.lift || 0, w.gh || 0, w.gsill || 0]; return s; };
function parts(B, list, base, own, ownKind, foot, same) {
  for (const p of list) {
    const [y0, y1] = p.y, wall = same?.[0] || rgb(p.wall || palette.wall), roof = same?.[1] || rgb(p.roof || p.wall), kind = same?.[2] || (p.mat ? KIND[p.mat] : 2), proud = same?.[3] || 0.4, st = p.win ? typeof p.win === 'object' ? windows(p.win) : own : [3.6, 1.6, 3, 0];
    if (p.box) { // a wing with a gabled or hipped roof: box [cx, cz, ux, uz, length, width], ridge height
      const [x, z, ux, uz, l, w] = p.box, q = (s, t) => [x + ux * s - uz * t, z + uz * s + ux * t];
      walls(B, [q(-l / 2, -w / 2), q(l / 2, -w / 2), q(l / 2, w / 2), q(-l / 2, w / 2)], p.win ? foot : y0, y1, base, y1 - base, wall, kind, st);
      for (const [a, b] of p.win ? [[q(l / 2, w / 2), q(-l / 2, w / 2)], [q(l / 2, -w / 2), q(l / 2, w / 2)], [q(-l / 2, -w / 2), q(l / 2, -w / 2)], [q(-l / 2, w / 2), q(-l / 2, -w / 2)]] : []) slab(B, a, b, outward(a, b), y1 - (same ? 0.3 : 0.5), y1 + 0.04, proud, rgb(palette.trim, 0.96), base);
      pitchedRoof(B, [...p.box, l * w], p.shape || 'gabled', y1, p.ridge - y1, wall, roof, base, p.run, kind, p.ends); if (p.deco) decorate(B, p.deco, [[q(-l / 2, -w / 2), q(l / 2, -w / 2), q(l / 2, w / 2), q(-l / 2, w / 2)]], base, wall, roof, rgb, st, kind); continue;
    }
    if (p.ex) { extrusion(B, p, base, wall, roof, kind, st); continue; }
    if (p.poly) {
      const r = toPts(p.poly); if (r.reduce((t, q, i) => { const n = r[(i + 1) % r.length]; return t + q[0] * n[1] - n[0] * q[1]; }, 0) < 0) r.reverse();
      if (p.plane) { // one sloping roof over the whole outline: height = a + bx * x + bz * z
        const [a, bx, bz] = p.plane, at = q => a + bx * q[0] + bz * q[1], n = new THREE.Vector3(-bx, 1, -bz).normalize().toArray(), V = THREE.Vector2;
        r.forEach((q, i) => { const e = r[(i + 1) % r.length], L = Math.hypot(e[0] - q[0], e[1] - q[1]); if (L < 0.05) return;
          const t0 = at(q), t1 = at(e), bay = st[2], count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2, s = [st[0], st[1], bay, count * bay]; s.win = st.win;
          B.quad([[q[0], y0, q[1]], [-o, y0 - base, t0 - base]], [[e[0], y0, e[1]], [L - o, y0 - base, t1 - base]], [[e[0], t1, e[1]], [L - o, t1 - base, t1 - base]], [[q[0], t0, q[1]], [-o, t0 - base, t0 - base]], outward(q, e), wall, [0, kind, 0, (t1 - t0) / L, -99], s); });
        for (const f of THREE.ShapeUtils.triangulateShape(r.map(q => new V(...q)), [])) B.tri(f.map(i => [[r[i][0], at(r[i]), r[i][1]]]), n, roof);
        continue;
      }
      walls(B, r, y0, y1, base, y1 - base, wall, kind, st); cap(B, [r], y1, roof); if (p.deco) decorate(B, p.deco, [r], base, wall, roof, rgb, st, kind); continue;
    }
    const [a0, a1] = p.a.map(THREE.MathUtils.degToRad), n = p.n || Math.ceil((a1 - a0) * p.r[0] / 1.5), [cx, cz] = p.c, h = y1 - y0, slope = p.r[0] - p.r[1], m = Math.hypot(h, slope) || 1;
    const at = (k, r) => { const t = a0 + (a1 - a0) * k / n; return [cx + Math.cos(t) * r, cz + Math.sin(t) * r]; };
    for (let k = 0; k < n; k++) {
      const [a, b, c, d] = [at(k, p.r[0]), at(k + 1, p.r[0]), at(k + 1, p.r[1]), at(k, p.r[1])], t = a0 + (a1 - a0) * (k + 0.5) / n, L = (a1 - a0) / n * p.r[0];
      B.quad([[a[0], y0, a[1]], [L * k, y0 - base]], [[b[0], y0, b[1]], [L * (k + 1), y0 - base]], [[c[0], y1, c[1]], [L * (k + 1), y1 - base]], [[d[0], y1, d[1]], [L * k, y1 - base]],
        [Math.cos(t) * h / m, slope / m, Math.sin(t) * h / m], wall, slope > 0.1 ? [0, 0] : [y1 - base, kind], p.win ? ((w, q) => { q.win = w.win; return q; })(st, [st[0], st[1], L, 1e4]) : [3.6, 1.6, 3, 1e4]);
      const e = p.inner; // flat top: a full disc, or the ring out from an inner radius
      if (e === undefined) B.tri([[[cx, y1, cz]], [[c[0], y1, c[1]]], [[d[0], y1, d[1]]]], [0, 1, 0], roof);
      else if (e < p.r[1]) { const f = at(k + 1, e), g = at(k, e); B.quad([[d[0], y1, d[1]]], [[c[0], y1, c[1]]], [[f[0], y1, f[1]]], [[g[0], y1, g[1]]], [0, 1, 0], roof);
        B.quad([[g[0], y0, g[1]]], [[f[0], y0, f[1]]], [[f[0], y1, f[1]]], [[g[0], y1, g[1]]], [-Math.cos(t), 0, -Math.sin(t)], wall); }
    }
    const inn = p.inner === undefined ? 0 : p.inner; if (p.a[1] - p.a[0] < 359 && inn < p.r[1]) for (const k of [0, n]) { // close the two ends of the curve
      const c = at(k, p.r[0]), d = at(k, inn), t = k ? a1 : a0, g = k ? 1 : -1, L = p.r[0] - inn; B.quad([[c[0], y0, c[1]], [0, y0 - base]], [[d[0], y0, d[1]], [L, y0 - base]], [[d[0], y1, d[1]], [L, y1 - base]], [[c[0], y1, c[1]], [0, y1 - base]], [-Math.sin(t) * g, 0, Math.cos(t) * g], wall, [y1 - base, kind], [3.6, 1.6, 3, 0]); }
  }
}

// A curved or bent roof carried along a line: ex [x, z, ux, uz, from, to] and prof [[t, height], ...], t metres to the
// right of the line. The walls stand under it between wallT (the roof may run on past them); side: what they are made of
// (null: none), endGlass: a tall window in each end, [t0, t1, sill height].
function extrusion(B, p, base, wall, roof, kind, st) {
  const [x, z, ux, uz, s0, s1] = p.ex, P = p.prof, ov = p.open ? 0 : 0.45, at = (s, t, y) => [x + ux * s - uz * t, y, z + uz * s + ux * t], T0 = P[0][0], T1 = P[P.length - 1][0], [w0, w1] = p.wallT || [T0, T1];
  const h = t => { for (let i = 0; i + 1 < P.length; i++) if (t <= P[i + 1][0]) { const k = Math.max(0, (t - P[i][0]) / (P[i + 1][0] - P[i][0])); return P[i][1] + (P[i + 1][1] - P[i][1]) * k; } return P[P.length - 1][1]; };
  const edge = rgb('#5f6568'), top = P.map((q, i) => i === 0 ? [q[0] - ov, h(T0) - (P[1][1] - P[0][1]) / (P[1][0] - P[0][0]) * ov] : i === P.length - 1 ? [q[0] + ov, q[1] + (q[1] - P[i - 1][1]) / (q[0] - P[i - 1][0]) * ov] : q), a = s0 - ov, b = s1 + ov;
  for (let i = 0; i + 1 < top.length; i++) {
    const [t, y] = top[i], [r, v] = top[i + 1], L = Math.hypot(r - t, v - y), k = -(v - y) / L, up = (r - t) / L, n = [-uz * k, up, ux * k], u = Math.max(0.1, up);
    B.quad([at(a, t, y), [a, 50]], [at(b, t, y), [b, 50]], [at(b, r, v), [b, 50]], [at(a, r, v), [a, 50]], n, roof, [99, 2.05]);
    B.quad([at(a, t, y - 0.24 / u)], [at(a, r, v - 0.24 / u)], [at(b, r, v - 0.24 / u)], [at(b, t, y - 0.24 / u)], n.map(q => -q), edge);
    for (const [s, g] of [[a, -1], [b, 1]]) B.quad([at(s, t, y - 0.24 / u)], [at(s, r, v - 0.24 / u)], [at(s, r, v)], [at(s, t, y)], [ux * g, 0, uz * g], edge);
  }
  for (const [e, g] of [[top[0], -1], [top[top.length - 1], 1]]) B.quad([at(a, e[0], e[1] - 0.24)], [at(b, e[0], e[1] - 0.24)], [at(b, ...e)], [at(a, ...e)], [-uz * g, 0, ux * g], edge);
  if (p.open) return;
  const foot = p.y[0], face = (c, d, m, col, style) => { const U = Math.hypot(d[0] - c[0], d[2] - c[2]); return (lo, hc, hd, off, k) => B.quad([[c[0] + m[0] * off, lo, c[2] + m[2] * off], [0, lo - base]], [[d[0] + m[0] * off, lo, d[2] + m[2] * off], [U, lo - base]], [[d[0] + m[0] * off, hd, d[2] + m[2] * off], [U, hd - base]], [[c[0] + m[0] * off, hc, c[2] + m[2] * off], [0, hc - base]], m, col, [hc - base, k], style); };
  [[w0, -1], [w1, 1]].forEach(([t, g], i) => { const s = p.side?.[i]; if (s === null) return; const n = [-uz * g, 0, ux * g], y = h(t) - 0.2, L = s1 - s0, bay = st[2], count = Math.floor((L - 1) / bay), o = (L - count * bay) / 2, W = [st[0], st[1], bay, count * bay]; W.win = st.win;
    const c = at(s0, t, 0), d = at(s1, t, 0); if (s === 'glass') face(c, d, n, rgb('#566069'), NO_STYLE)(foot, y, y, 0, 0.8); else B.quad([[c[0], foot, c[2]], [-o, foot - base]], [[d[0], foot, d[2]], [L - o, foot - base]], [[d[0], y, d[2]], [L - o, y - base]], [[c[0], y, c[2]], [-o, y - base]], n, wall, [y - base, kind], W); });
  const cuts = [...new Set([w0, w1, ...P.map(q => q[0]), ...(p.endGlass || []).flatMap(e => [e[0], e[1]])].filter(t => t >= w0 && t <= w1))].sort((c, d) => c - d);
  [[s0, -1], [s1, 1]].forEach(([s, g], i) => { const n = [ux * g, 0, uz * g], e = p.endGlass?.[i]; for (let j = 0; j + 1 < cuts.length; j++) { const t = cuts[j], r = cuts[j + 1], c = at(s, t, 0), d = at(s, r, 0), U = t - w0, V = r - w0, q = (lo, y, v, off, k, col) => B.quad([[c[0] + n[0] * off, lo, c[2] + n[2] * off], [U, lo - base]], [[d[0] + n[0] * off, lo, d[2] + n[2] * off], [V, lo - base]], [[d[0] + n[0] * off, v, d[2] + n[2] * off], [V, v - base]], [[c[0] + n[0] * off, y, c[2] + n[2] * off], [U, y - base]], n, col, [99, k], NO_STYLE);
    q(foot, h(t) - 0.1, h(r) - 0.1, 0, kind, wall); if (e && t >= e[0] - 0.01 && r <= e[1] + 0.01) q(e[2], h(t) - 0.75, h(r) - 0.75, 0.05, 0.8, rgb('#566069')); } });
}

// Clean planes cut from the scan (b.faces, b.walls: tools/bake_roofs.py), with real walls where one roof steps down to
// the next, and a cornice along every level eave.
function faceRoof(B, b, foot, base, wallCol, roofCol, style, kind, trim) {
  const V = THREE.Vector2;
  for (const [a, bx, bz, hex, ...rings] of b.faces) {
    const rs = rings.map(toPts), n = new THREE.Vector3(-bx, 1, -bz).normalize().toArray(), all = rs.flat(), c = hex && !b.style?.oneRoof ? rgb(hex) : roofCol;
    for (const f of THREE.ShapeUtils.triangulateShape(rs[0].map(p => new V(...p)), rs.slice(1).map(r => r.map(p => new V(...p))))) B.tri(f.map(i => [[all[i][0], a + bx * all[i][0] + bz * all[i][1], all[i][1]]]), n, c);
  }
  for (let i = 0; i < b.walls.length; i += 8) {
    const [x0, z0, x1, z1, t0, t1, f0, f1] = b.walls.slice(i, i + 8), out = f0 === null, a = [x0, z0], e = [x1, z1], L = Math.hypot(x1 - x0, z1 - z0), y0 = out ? foot : f0, y1 = out ? foot : f1;
    const bay = style[2], count = Math.max(0, Math.floor((L - 0.7) / bay)), o = (L - count * bay) / 2, st = [style[0], style[1], bay, count * bay]; st.win = style.win;
    const step = !out && (t0 + t1 - f0 - f1) / 2 < 2.4, n = outward(a, e);
    for (const [s0, s1, m] of out && foot < base - style[0] * 0.9 ? storeys(a, e, L, o, bay, count, base, style, kind) : [[0, L, 0]]) {
      const k0 = s0 / L, k1 = s1 / L, X = k => x0 + (x1 - x0) * k, Z = k => z0 + (z1 - z0) * k, Y = k => y0 + (y1 - y0) * k, U = k => t0 + (t1 - t0) * k, d = m * style[0] - base;
      B.quad([[X(k0), Y(k0), Z(k0)], [s0 - o, Y(k0) + d, U(k0) + d]], [[X(k1), Y(k1), Z(k1)], [s1 - o, Y(k1) + d, U(k1) + d]], [[X(k1), U(k1), Z(k1)], [s1 - o, U(k1) + d, U(k1) + d]], [[X(k0), U(k0), Z(k0)], [s0 - o, U(k0) + d, U(k0) + d]],
        n, wallCol, [0, step ? 2 : kind, 0, (t1 - t0) / L, out ? -99 : Math.max(f0, f1) - base], st);
    }
    if (trim && Math.abs(t1 - t0) < 0.12 && L > 1.5 && !step) slab(B, a, e, n, t0 - 0.42, t0 + 0.04, 0.24, trim, base);
  }
}

// A strip standing proud of a wall: cornices, string courses.
function slab(B, a, b, n, y0, y1, d, col, base) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L * d, uz = (b[1] - a[1]) / L * d; // run on past the corners
  const p = [a[0] - ux, a[1] - uz], q = [b[0] + ux, b[1] + uz], P = [p[0] + n[0] * d, p[1] + n[2] * d], Q = [q[0] + n[0] * d, q[1] + n[2] * d], v = (p, y) => [[p[0], y, p[1]], [0, y - base]], F = [y1 - base + 9, 2];
  B.quad(v(P, y0), v(Q, y0), v(Q, y1), v(P, y1), n, col, F); B.quad(v(p, y1), v(P, y1), v(Q, y1), v(q, y1), [0, 1, 0], col, F); B.quad(v(p, y0), v(q, y0), v(Q, y0), v(P, y0), [0, -1, 0], col, F);
  B.quad(v(p, y0), v(P, y0), v(P, y1), v(p, y1), [-ux / d, 0, -uz / d], col, F); B.quad(v(q, y0), v(q, y1), v(Q, y1), v(Q, y0), [ux / d, 0, uz / d], col, F);
}

export function buildBuildings(data, heightAt, skip = new Set(), extra) {
  ground = heightAt; const chunks = new Map(), grid = new Grid(16), records = [], solids = createSolids(), drawn = [];
  let extruded = 0;
  const hsl = {}, homes = createHomes(data.paths, heightAt, hash);
  for (const b of data.buildings) {
    const rings = b.rings.map(toPts), outer = rings[0];
    // level pad: median ground along the outline (sampled every ~4 m)
    const g = [];
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i], q = outer[(i + 1) % outer.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4));
      for (let k = 0; k < n; k++) g.push(heightAt(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n));
    }
    g.sort((x, y) => x - y);
    const base = b.style?.pad ?? g[g.length >> 1], foot = g[0] - 0.6;
    const top = b.top !== undefined ? Math.max(base + 2, b.top) : base + b.h, H = top - base; // measured, or estimated from tags
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of outer) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    const rec = { id: b.id, name: b.name, rings, base, top, h: H, box: [x0, z0, x1, z1] };
    records.push(rec);
    grid.add(rec, x0, z0, x1, z1);
    if (skip.has(b.id)) { solids.add(rings, -1e9, top); continue; }
    extruded++;

    const key = `${Math.floor((x0 + x1) / 2 / CHUNK)},${Math.floor((z0 + z1) / 2 / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, new Batch());
    const B = chunks.get(key), j = hash(b.id);
    drawn.push([B, B.P.length, rec, b.style?.parts ? outlines(b.style.parts, base) : b.boxes ? [rings, ...outlines(b.boxes.map(q => ({ box: q, y: [base, q[6]] })), base)] : [rings, ...outlines(b.style?.add || [], base)], b.style?.parts ? -1e9 : Math.min(base + 1.6, top - 0.5)]); B.solid = (ring, y0, y1) => solids.add([ring], y0, y1);
    // facade grammar: floor height from levels, window size and rhythm varied per building
    const small = SMALL.has(b.kind) || (b.h < 11 && area(outer) < 330) || (!b.style?.mat && !b.style?.parts && area(outer) < 700); // this town builds its houses in wood
    // material: the building's own entry, else clapboard for houses and limestone for everything larger
    const own = b.style || {}, mat = own.mat || (small ? 'clapboard' : 'stone');
    new THREE.Color(own.wall || (small ? palette.houses[Math.floor(hash(b.id + 'c') * palette.houses.length)] : palette.wall)).getHSL(hsl);
    const wall = new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l + (own.wall ? 0 : (j - 0.5) * 2 * palette.wallJitter)).toArray();
    const FACADE = KIND[mat], roofHex = own.oneRoof ? own.roof : b.rc || own.roof, roofCol = rgb(roofHex || palette.roofPitched, roofHex ? 1 : 0.9 + j * 0.2);
    const fh = b.lv ? Math.min(5, Math.max(2.8, ((b.eave !== undefined ? Math.max(2, b.eave - base) : b.h - 1.5)) / b.lv)) : small ? 2.9 : 3.6;
    // windows: the building's own (style "win": measured off photos), else a plain sash of house or hall size
    const w = own.win || {}, ww = w.w ?? (small ? 0.9 : 1.15), floor = w.fh ?? fh, style = [floor, ww, w.bay ?? ww + (small ? 1.7 : 1.5 + hash(b.id + 'b') * 0.7), 0];
    style.win = [w.h ?? (small ? 1.5 : Math.min(1.85, floor * 0.52)), w.sill ?? (small ? 0.85 : 1.0), (w.type ?? (small ? 3 : 0)) + 10 * (w.gtype ?? 0) + (w.pairs ? 100 : 0), w.lift ?? 0, w.gh ?? 0, w.gsill ?? 0];
    const cornice = small ? rgb(palette.trim) : rgb(own.cornice || palette.trim, own.cornice ? 1 : 0.93);

    if (small && !own.parts && !b.boxes && !b.faces && !b.roof && b.eave === undefined && area(outer) > 25 && !b.towers) b.roof = 'gabled'; // not in the scan: a plain gable is likelier than a flat top
    const plain = small && !b.style?.name && !own.parts && !own.deco, shell = plain && !b.boxes && !b.faces && b.roof && rings.length === 1 ? obb(outer) : null; let homely = b.boxes;
    if (shell && area(outer) / shell[6] > 0.72) { const t = b.roof === 'gabled2', e = b.eave !== undefined ? Math.max(base + 1.5, Math.min(b.eave, top - 0.3)) : top - Math.min(shell[5] / 2 * 0.7, H * 0.45);
      homely = [t ? [shell[0], shell[1], -shell[3], shell[2], shell[5], shell[4], e, top, false] : [...shell.slice(0, 6), e, top, b.roof !== 'gabled']]; }
    if (own.deco) decorate(B, own.deco, rings, base, wall, roofCol, rgb, style, FACADE, own.parts?.filter(p => p.y[0] < base + 2 && (p.box || p.poly) && p.mat !== 'glass').map(p => ({ ring: outlines([p], base)[0][0], top: p.plane ? 1e9 : p.y[1] })).map(s => (area(s.ring) < 0 ? { ...s, ring: [...s.ring].reverse() } : s)));
    else if (plain && homely) decorate(B, homes({ ...b, boxes: homely }, base, style, b.boxes ? null : outer), rings, base, wall, roofCol, rgb, style, FACADE);
    if (!own.parts && b.boxes) { // a house: a few wings, each with its own plain roof
      const boxes = b.boxes.map(([x, z, ux, uz, l, w, e, r, hip]) => ({ box: [x, z, ux, uz, l, w], y: [foot, Math.max(e, base + 1.8)], ridge: Math.max(r, base + 2.1), shape: hip ? 'hipped' : 'gabled', win: 1 }));
      parts(B, boxes, base, style, FACADE, foot, [wall, roofCol, FACADE, small ? 0.22 : 0.4]); continue;
    }
    if (own.parts) { parts(B, own.parts, base, style, FACADE, foot); continue; }
    for (const t of b.towers || []) tower(B, t, own.tower ? rgb(own.tower) : wall, rgb(palette.trim), own.spire ? rgb(own.spire) : roofCol);
    if (own.add) parts(B, own.add, base, style, FACADE, foot);
    if (b.faces) { faceRoof(B, b, foot, base, wall, roofCol, style, FACADE, cornice); continue; }
    if (b.grid) { gridRoof(B, rings, b.grid, foot, base, wall, roofCol, style, FACADE); continue; }
    let box = b.roof ? obb(outer) : null;
    const pitched = box && rings.length === 1 && area(outer) / box[6] > 0.72;
    if (pitched) {
      const rise = b.eave !== undefined ? top - Math.max(base + 1.5, Math.min(b.eave, top - 0.3))
        : Math.min(box[5] / 2 * Math.tan(THREE.MathUtils.degToRad(small ? 35 : 28)), H * 0.45), eave = top - rise;
      if (b.roof === 'gabled2') box = [box[0], box[1], -box[3], box[2], box[5], box[4], box[6]]; // ridge across the long axis
      for (const r of rings) walls(B, r, foot, eave, base, eave - base, wall, FACADE, style);
      if (!small) for (const r of rings) r.forEach((p, i) => { const q = r[(i + 1) % r.length], n = outward(p, q); if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1.5 && (b.roof === 'hipped' || Math.abs(n[0] * box[2] + n[2] * box[3]) < 0.5)) slab(B, p, q, n, eave - 0.42, eave + 0.04, 0.3, cornice, base); });
      pitchedRoof(B, box, b.roof === 'gabled2' ? 'gabled' : b.roof, eave, rise, wall, roofCol, base, undefined, FACADE);
      if (b.roof !== 'pyramidal') for (let k = 0; k < 5; k++) { // the roof may run over a notch in the walls: solid there too, in five treads
        const w = (box[5] / 2 + 0.4) * (k + 1) / 5, l = box[4] / 2 + 0.4 - (b.roof === 'hipped' ? box[5] / 2 + 0.4 - w : 0), c = (s, t) => [box[0] + box[2] * s - box[3] * t, box[1] + box[3] * s + box[2] * t], h = eave + rise * (1 - w / (box[5] / 2 + 0.4));
        const r = [c(-l, -w), c(l, -w), c(l, w), c(-l, w)]; B.solid(area(r) < 0 ? r.reverse() : r, eave - 0.1, h + 0.1); }
    } else if (area(outer) > 80) { // flat roof with a 0.7 m parapet
      const par = top + 0.7, trim = rgb(palette.trim), ins = rings.map(r => inset(r, 0.3));
      for (const r of rings) walls(B, r, foot, par, base, par - base, wall, FACADE, style);
      for (const r of ins) walls(B, [...r].reverse(), top, par, base, 0, trim, 2, NO_STYLE); // inner face, facing the roof
      rings.forEach((r, k) => { const s = ins[k]; // parapet top
        for (let i = 0; i < r.length; i++) { const n = (i + 1) % r.length;
          B.quad([[r[i][0], par, r[i][1]]], [[r[n][0], par, r[n][1]]], [[s[n][0], par, s[n][1]]], [[s[i][0], par, s[i][1]]], [0, 1, 0], trim); } });
      cap(B, ins, top, b.rc ? roofCol : rgb(palette.roof, 0.94 + j * 0.12));
    } else {
      for (const r of rings) walls(B, r, foot, top, base, top - base, wall, FACADE, style);
      cap(B, rings, top, b.rc ? roofCol : rgb(palette.roof));
    }
  }

  drawn.forEach(([B, from, rec, shapes, low], i) => { // solid up to the roof as drawn
    let to = B.P.length; for (let k = i + 1; k < drawn.length; k++) if (drawn[k][0] === B) { to = drawn[k][1]; break; }
    const box = [...rec.box]; for (const [r] of shapes) for (const [x, z] of r) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); }
    const map = roofMap(B.P, from, to, box, rec.top, low); for (const s of shapes) solids.add(s, -1e9, map);
  });

  const material = buildingMaterial(), group = new THREE.Group();
  let triangles = 0;
  extra?.({ solids, rgb, batch: (x, z) => { const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`; if (!chunks.has(key)) chunks.set(key, new Batch()); return chunks.get(key); } });
  for (const B of chunks.values()) { const m = B.mesh(material); triangles += B.P.length / 9; group.add(m); }
  return { group, grid, records, solids, material, stats: { buildings: extruded, chunks: chunks.size, drawCalls: chunks.size, triangles } };
}

// The ONE material for every extruded building. Restyle the facade here (window shapes, bands, glass) or add more
// window types keyed on an extra attribute; keep it a single shared material.
function buildingMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: { ...U, uTrim: { value: new THREE.Color(palette.trim) }, uBase: { value: new THREE.Color(palette.base) }, uGlass: { value: new THREE.Color(palette.glass) } },
    vertexShader: /* glsl */`
      attribute vec4 aFac, aStyle, aWin, aExt;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle, vWin, vExt;
      void main() {
        vWorld = position; vN = normal; vCol = color; vFac = aFac; vStyle = aStyle; vWin = aWin; vExt = aExt;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform vec3 uTrim, uBase, uGlass;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle, vWin, vExt;
      float inked(float x, float w) { return floor(x) * w + min(fract(x), w); }
      float stripe(float x, float w, float f) { f = max(f * 1.4, 1e-4); return (inked(x + f * 0.5, w) - inked(x - f * 0.5, w)) / f; } // share of a pixel f wide covered by lines w wide, one per unit: fades to an even tone, no ripples
      vec3 pane(vec3 n, vec3 v, float room) { // dark room behind, sky and trees reflected in front
        vec3 r = reflect(-v, n); float f = 0.05 + 0.75 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 out0 = mix(vec3(0.09, 0.09, 0.07) + uWinter * 0.10, skyColor(r) * 1.1, smoothstep(-0.02, 0.22, r.y + 0.10 * (vnoise(vWorld.xz * 0.7 + r.xz * 9.0) - 0.5)));
        return uGlass * (0.16 + 0.3 * room) + out0 * (f + 0.10);
      }
      void main() {
        if (uDepthPass > 0.5) { gl_FragColor = vec4(1.0); return; }
        vec3 n = normalize(vN), v = normalize(cameraPosition - vWorld), col = vCol; if (!gl_FrontFacing && dot(n, v) < 0.0) n = -n;
        float u = vFac.x, h = vFac.y, top = vFac.z, kind = vFac.w, ao = 1.0, glassy = 0.0; vec3 glass = vec3(0.0);
        vec2 wall = vec2(abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x, vWorld.y);
        if (kind > 0.5) {
          float fw = max(fwidth(u), fwidth(h)) + 1e-4, detail = 1.0 - smoothstep(0.12, 0.5, fw);
          col *= 0.86 + 0.26 * fbm(wall * vec2(0.55, 0.3)) - 0.10 * smoothstep(0.55, 0.8, vnoise(vec2(wall.x * 1.7, wall.y * 0.16)));   // weather and rain streaks
          if (abs(kind - 1.05) < 0.02 || abs(kind - 2.05) < 0.02) { float f = fwidth(u), q = fract(u / 0.46) * 0.46; col *= 1.0 - 0.34 * (1.0 - smoothstep(0.03, 0.03 + f * 1.5, q)) * (1.0 - smoothstep(0.10, 0.28, f)); } // standing seams
          ao = mix(0.62, 1.0, smoothstep(-0.2, 2.6, h)) * mix(0.72, 1.0, smoothstep(0.0, 0.7, abs(top - h)));                          // darker at the foot and under the eave
          if (kind < 0.9) { // glass wall: panes between thin mullions
            vec2 e = min(vec2(fract(u / 1.5), fract(h / 1.8)), 1.0 - vec2(fract(u / 1.5), fract(h / 1.8))) * vec2(1.5, 1.8);
            glassy = mix(0.9, smoothstep(0.05, 0.05 + fw, min(e.x, e.y)), detail); glass = pane(n, v, vnoise(vec2(floor(u / 1.5), floor(h / 1.8)) * 3.7));
          } else if (kind < 1.5) {
            col = mix(col, uBase * 0.8, (1.0 - smoothstep(0.55 - fw, 0.55 + fw, h)) * 0.8);
            col = mix(col, uTrim * 0.9, smoothstep(top - 0.5 - fw, top - 0.5 + fw, h) * (1.0 - smoothstep(top + 0.02, top + 0.02 + fw, h)));
            if (kind > 1.35) { // brick
              col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))), 0.30) * 1.18;
              float br = floor(h / 0.076), bx = u / 0.215 + 0.5 * mod(br, 2.0), fh1 = fwidth(h) / 0.076, fu = fwidth(u) / 0.215, near = 1.0 - smoothstep(0.35, 1.0, max(fh1, fu));
              float bed = stripe(h / 0.076 + 0.07, 0.14, fh1), head = mix(0.05, stripe(bx + 0.025, 0.05, fu), 1.0 - smoothstep(0.3, 0.8, fh1));
              col *= mix(1.0, 0.90 + 0.22 * vnoise(vec2(floor(bx) * 3.7, br * 5.1)), near); col = mix(col, vec3(0.62, 0.58, 0.53), 0.5 * (bed + head * (1.0 - bed)));
            } else if (kind > 1.25) { // laid stone, quarry-faced
              float r0 = h / 0.44 + 0.3 * vnoise(vec2(u * 0.13, 3.0)), row = floor(r0), f = fract(r0), hh = 0.44;
              float bay0 = floor(u / 1.7 + row * 0.37), part = step(0.42, vnoise(vec2(bay0 * 4.7, row * 9.1))), cut = 0.36 + 0.3 * vnoise(vec2(bay0 * 2.3 + 9.0, row * 5.3)); // random ashlar: some courses split in two
              if (part > 0.5) { float up = step(cut, f); hh *= up > 0.5 ? 1.0 - cut : cut; f = up > 0.5 ? (f - cut) / (1.0 - cut) : f / cut; row += 0.5 * up; }
              float len = 0.42 + 0.5 * vnoise(vec2(row * 7.3, bay0 * 3.0)), bu = fract(u / 1.7 + floor(row) * 0.37) * 1.7 / len, id = floor(bu) + bay0 * 7.0, e = min(min(min(fract(bu), 1.0 - fract(bu)) * len, (1.7 / len - bu) * len), min(f, 1.0 - f) * hh);
              float t = vnoise(vec2(id * 5.3, row * 3.7)); vec3 tint = mix(vec3(0.76, 0.77, 0.80), vec3(1.16, 1.14, 1.09), t); tint = mix(tint, vec3(1.0, 0.89, 0.76), 0.5 * smoothstep(0.68, 0.82, vnoise(vec2(id * 2.9 + 11.0, row * 6.1))));
              col *= mix(vec3(1.0), tint * (0.90 + 0.24 * (vnoise(wall * 19.0) * 0.6 + vnoise(wall * 57.0) * 0.4)) * mix(0.74, 1.0, smoothstep(0.0, 0.016 + fw, e)), detail);
            } else if (kind > 1.1) { float f = fwidth(h) / 0.14; col *= 1.0 - 0.42 * stripe(h / 0.14, 0.10, f) - 0.06 * mix(0.5, 1.0 - fract(h / 0.14), 1.0 - smoothstep(0.3, 0.8, f)); }
            else col *= 1.0 - 0.18 * detail * (1.0 - smoothstep(0.006, 0.02 + fw, min(fract(h / 0.62) * 0.62, fract(u / 1.24 + 0.5 * floor(h / 0.62)) * 1.24)));   // dressed blocks
            float fh = vStyle.x, ww = vStyle.y, bay = vStyle.z, span = vStyle.w, lift = vWin.w, low = step(h, lift), fl = low > 0.5 ? -1.0 : floor((h - lift) / fh), y0 = low > 0.5 ? 0.0 : lift + fl * fh;
            float wh = low > 0.5 ? vExt.z : vWin.x, sl = low > 0.5 ? vExt.w : vWin.y, tz = floor(vWin.z + 0.5), pairs = step(99.5, tz), t2 = mod(tz, 100.0), type = low > 0.5 ? floor(t2 / 10.0 + 0.01) : mod(t2, 10.0), cx = (fract(u / bay) - 0.5) * bay, topc = top - vExt.x * cx - abs(vExt.x) * ww * 0.5;
            if (pairs > 0.5) { float k = floor(u / bay) - (floor(span / bay + 0.5) - 1.0) * 0.5; cx -= sign(k) * (mod(floor(abs(k) + 0.6), 2.0) * 2.0 - 1.0) * min(0.5 * (bay - ww) - 0.12, 0.17 * bay) * step(0.6, abs(k)); }
            vec2 at = vec2(cx, h - y0 - sl - wh * 0.5), q = abs(at) - vec2(ww, wh) * 0.5; float d = max(q.x, q.y), arched = step(0.5, type) * step(type, 1.5), modern = step(3.5, type) * step(type, 4.5);
            if (arched > 0.5 && at.y > (wh - ww) * 0.5) d = length(at - vec2(0.0, (wh - ww) * 0.5)) - ww * 0.5;
            float on = type > 6.5 ? 1.0 : step(0.0, u) * step(u, span) * step(0.1, wh) * step(y0 + sl + wh + 0.45, topc) * step(vExt.y + 0.25, y0 + sl);
            float open = (1.0 - smoothstep(-fw, fw, d)) * on, frame = (1.0 - smoothstep(-fw, fw, d - 0.10)) * on - open, six = step(5.5, type), sill = on * step(abs(at.x), ww * 0.5 + 0.14) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(at.y + wh * 0.5 + 0.10)));
            if (type > 6.5) { open = on; frame = 0.0; sill = 0.0; d = -9.0; } else if (six > 0.5) { float bar = (at.y + wh * 0.5 - wh * 0.61); open *= 1.0 - (smoothstep(-fw, fw, bar) - smoothstep(-fw, fw, bar - wh * 0.12)); frame = 0.0; sill = 0.0; } // a square light, a bar of the wall's own stone, a transom light
            float gx = six > 0.5 ? 9.0 : type > 4.5 ? abs(abs(at.x) - ww / 6.0) : type < 1.5 ? min(abs(abs(at.x) - ww / 6.0), 9.0) : type < 2.5 ? 9.0 : type < 3.5 ? abs(at.x) : abs(fract(at.x / 1.1 + 0.5) - 0.5) * 1.1, gy = type < 1.5 ? abs(abs(at.y) - wh * 0.25) : 9.0;
            float bars = max(1.0 - smoothstep(type > 4.5 ? 0.05 : 0.012, (type > 4.5 ? 0.05 : 0.012) + fw, min(gx, gy)), (1.0 - smoothstep(0.03, 0.03 + fw, abs(at.y - (type > 4.5 ? wh * 0.22 : 0.0)))) * (1.0 - six));
            float sash = max(bars, 1.0 - smoothstep(0.05, 0.05 + fw, -d)) * open * step(type, 6.5), shadow = smoothstep(-0.30, -0.02, at.y - wh * 0.5) * 0.65 + 0.35 * smoothstep(ww * 0.5 - 0.14, ww * 0.5, at.x * sign(n.x + n.z + 0.01));
            col *= 1.0 - 0.30 * detail * on * (1.0 - open) * smoothstep(0.30, 0.05, d) * step(at.y, -wh * 0.5);                             // the sill's shadow
            float id = vnoise(vec2(floor(u / bay) * 3.3, fl * 5.9) + floor(vWorld.y - h)), blind = step(at.y, wh * (0.5 - (0.30 - arched) * smoothstep(0.55, 0.9, id))) ;
            vec3 joinery = mix(uTrim, vec3(0.16, 0.17, 0.18), max(modern, six)); col = mix(col, joinery * 0.92, max(frame, sill * (1.0 - modern)) * detail); col = mix(col, joinery * (1.0 - 0.45 * shadow), sash * detail);
            glass = mix(uTrim * 0.30, pane(n, v, id), mix(1.0, blind, 0.8)) * (1.0 - 0.55 * shadow); glassy = mix(on * ww * wh / (bay * max(low > 0.5 ? lift : fh, 1.0)) * 0.86, open * (1.0 - sash), detail);
            if (uWinter > 0.5) col = mix(col, SNOW, (1.0 - 0.6 * six) * detail * on * step(abs(at.x), ww * 0.5 + 0.14) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(at.y + wh * 0.5 - 0.02 + 0.05 * vnoise(vec2(u * 3.0, fl))))));  // snow on the sills
          }
          if (uWinter > 0.5) col = mix(col, SNOW, (1.0 - smoothstep(0.0, 0.10, h - uSnow * (0.75 + 0.8 * fbm(vec2(u * 0.7, 2.0)))) ) * 0.95); // drifted against the foot
        } else { // roofs: slate courses on the slopes, membrane or gravel on the flats
          float slope = 1.0 - n.y, fw = fwidth(vWorld.y) + fwidth(wall.x), detail = 1.0 - smoothstep(0.05, 0.3, fw), row = floor(vWorld.y / 0.14), run = wall.x / 0.3 + 0.5 * mod(row, 2.0);
          float slate = smoothstep(0.09, 0.2, slope);
          col *= 0.84 + 0.30 * fbm(vWorld.xz * 0.45 + vWorld.y);
          col *= mix(1.0, (0.82 + 0.36 * vnoise(vec2(floor(run) * 3.1, row * 7.7))) * (1.0 - 0.30 * (1.0 - smoothstep(0.0, 0.3, fract(vWorld.y / 0.14)))), slate * detail);
          if (uWinter > 0.5) { // lies deep on flats, slides off steep slate and metal in patches, stays along the eaves
            float hold = uSnow * 2.6 + 0.62 - slope * 2.35 + 0.75 * (fbm(vec2(wall.x * 0.42, vWorld.y * 0.5)) - 0.5); float s = smoothstep(0.18, 0.42, hold) * step(0.25, n.y);
            col = mix(col, SNOW * (0.95 + 0.06 * fbm(vWorld.xz * 0.8)), s); n = normalize(n + s * 0.22 * vec3(vnoise(vWorld.xz * 0.7) - 0.5, 0.0, vnoise(vWorld.xz * 0.7 + 40.0) - 0.5));
          }
        }
        vec3 c = mix(shade(col, n, vWorld, ao), glass * mix(0.75, 1.0, ao), glassy);
        if (glassy > 0.0) c += glassy * uSun * sunlight(vWorld, n) * pow(max(dot(reflect(-v, n), uSunDir), 0.0), 220.0) * 2.0;
        gl_FragColor = vec4(film(fog(c, vWorld)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
