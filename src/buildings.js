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
import { toPts, hash, area, Grid } from './geom.js';

const CHUNK = 250;
const SMALL = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'shed', 'garage', 'hut', 'cabin']);

// Per vertex: position, normal, color, aFac (u along the wall, v above the pad, wall top above the pad, kind),
// aStyle (floor height, window width, bay width, span of whole bays). kind 0 = roof, 1 = facade, 2 = plain wall.
class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.F = []; this.S = []; }
  tri(verts, n, col, fac = [], style = NO_STYLE) { // verts: [[x, y, z], [u, v]?]
    for (const [p, uv] of verts) {
      this.P.push(...p); this.N.push(...n); this.C.push(...col);
      this.F.push(uv ? uv[0] : 0, uv ? uv[1] : 0, fac[0] ?? 0, fac[1] ?? 0); this.S.push(...style);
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
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}
const NO_STYLE = [3.6, 0, 1, 0];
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
function walls(B, r, y0, y1, base, top, col, kind, style) {
  const bay = style[2];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) continue;
    const count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2, st = [style[0], style[1], bay, count * bay];
    const v0 = y0 - base, v1 = y1 - base;
    B.quad([[a[0], y0, a[1]], [-o, v0]], [[b[0], y0, b[1]], [L - o, v0]], [[b[0], y1, b[1]], [L - o, v1]], [[a[0], y1, a[1]], [-o, v1]],
      outward(a, b), col, [top, kind], st);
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
function pitchedRoof(B, box, shape, eave, rise, wallCol, roofCol, base) {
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
  const r0 = at(-half, 0, rise), r1 = at(half, 0, rise);
  face(at(-L, -W, yE), at(L, -W, yE), r1, r0);
  face(at(L, W, yE), at(-L, W, yE), r0, r1);
  if (shape === 'gabled') { // gable end walls, on the wall plane
    for (const sgn of [-1, 1]) {
      const a = at(sgn * L0 / 2, -W0 / 2, 0), b = at(sgn * L0 / 2, W0 / 2, 0), c = at(sgn * L0 / 2, 0, rise);
      B.tri([[a, [0, a[1] - base]], [b, [0, b[1] - base]], [c, [0, c[1] - base]]], [ux * sgn, 0, uz * sgn], wallCol, [0, 2]);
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
    const bay = style[2], count = Math.max(0, Math.floor((L - 1) / bay)), o = (L - count * bay) / 2, st = [style[0], style[1], bay, count * bay], n = Math.ceil(L);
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
const KIND = { stone: 1.3, clapboard: 1.2, smooth: 1, glass: 0.8, zinc: 2 };
function parts(B, list, base) {
  for (const p of list) {
    const [y0, y1] = p.y, wall = rgb(p.wall || palette.wall), roof = rgb(p.roof || p.wall), kind = KIND[p.mat || 'zinc'], st = [3.6, 1.6, 3, 0];
    if (p.box) { // a wing with a gabled or hipped roof: box [cx, cz, ux, uz, length, width], ridge height
      const [x, z, ux, uz, l, w] = p.box, q = (s, t) => [x + ux * s - uz * t, z + uz * s + ux * t];
      walls(B, [q(-l / 2, w / 2), q(l / 2, w / 2), q(l / 2, -w / 2), q(-l / 2, -w / 2)], y0, y1, base, y1 - base, wall, kind, st);
      pitchedRoof(B, [...p.box, l * w], p.shape || 'gabled', y1, p.ridge - y1, wall, roof, base); continue;
    }
    if (p.poly) {
      const r = toPts(p.poly); if (r.reduce((t, q, i) => { const n = r[(i + 1) % r.length]; return t + q[0] * n[1] - n[0] * q[1]; }, 0) > 0) r.reverse();
      walls(B, r, y0, y1, base, y1 - base, wall, kind, st); cap(B, [r], y1, roof); continue;
    }
    const [a0, a1] = p.a.map(THREE.MathUtils.degToRad), n = Math.ceil((a1 - a0) * p.r[0] / 1.5), [cx, cz] = p.c, h = y1 - y0, slope = p.r[0] - p.r[1], m = Math.hypot(h, slope) || 1;
    const at = (k, r) => { const t = a0 + (a1 - a0) * k / n; return [cx + Math.cos(t) * r, cz + Math.sin(t) * r]; };
    for (let k = 0; k < n; k++) {
      const [a, b, c, d] = [at(k, p.r[0]), at(k + 1, p.r[0]), at(k + 1, p.r[1]), at(k, p.r[1])], t = a0 + (a1 - a0) * (k + 0.5) / n, L = (a1 - a0) / n * p.r[0];
      B.quad([[a[0], y0, a[1]], [L * k, y0 - base]], [[b[0], y0, b[1]], [L * (k + 1), y0 - base]], [[c[0], y1, c[1]], [L * (k + 1), y1 - base]], [[d[0], y1, d[1]], [L * k, y1 - base]],
        [Math.cos(t) * h / m, slope / m, Math.sin(t) * h / m], wall, slope > 0.1 ? [0, 0] : [y1 - base, kind], [3.6, 1.6, 3, 1e4]);
      const e = p.inner; // flat top: a full disc, or the ring out from an inner radius
      if (e === undefined) B.tri([[[cx, y1, cz]], [[c[0], y1, c[1]]], [[d[0], y1, d[1]]]], [0, 1, 0], roof);
      else if (e < p.r[1]) { const f = at(k + 1, e), g = at(k, e); B.quad([[d[0], y1, d[1]]], [[c[0], y1, c[1]]], [[f[0], y1, f[1]]], [[g[0], y1, g[1]]], [0, 1, 0], roof);
        B.quad([[g[0], y0, g[1]]], [[f[0], y0, f[1]]], [[f[0], y1, f[1]]], [[g[0], y1, g[1]]], [-Math.cos(t), 0, -Math.sin(t)], wall); }
    }
  }
}

export function buildBuildings(data, heightAt, skip = new Set()) {
  const chunks = new Map(), grid = new Grid(16), records = [];
  let extruded = 0;
  const hsl = {};
  for (const b of data.buildings) {
    const rings = b.rings.map(toPts), outer = rings[0];
    // level pad: median ground along the outline (sampled every ~4 m)
    const g = [];
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i], q = outer[(i + 1) % outer.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4));
      for (let k = 0; k < n; k++) g.push(heightAt(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n));
    }
    g.sort((x, y) => x - y);
    const base = g[g.length >> 1], foot = g[0] - 0.6;
    const top = b.top !== undefined ? Math.max(base + 2, b.top) : base + b.h, H = top - base; // measured, or estimated from tags
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of outer) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    const rec = { id: b.id, name: b.name, rings, base, top, h: H, box: [x0, z0, x1, z1] };
    records.push(rec);
    grid.add(rec, x0, z0, x1, z1);
    if (skip.has(b.id)) continue;
    extruded++;

    const key = `${Math.floor((x0 + x1) / 2 / CHUNK)},${Math.floor((z0 + z1) / 2 / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, new Batch());
    const B = chunks.get(key), j = hash(b.id);
    // facade grammar: floor height from levels, window size and rhythm varied per building
    const small = SMALL.has(b.kind) || (b.h < 11 && area(outer) < 330);
    // material: the building's own entry, else clapboard for houses and limestone for everything larger
    const own = b.style || {}, mat = own.mat || (small ? 'clapboard' : 'stone');
    new THREE.Color(own.wall || (small ? palette.houses[Math.floor(hash(b.id + 'c') * palette.houses.length)] : palette.wall)).getHSL(hsl);
    const wall = new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l + (own.wall ? 0 : (j - 0.5) * 2 * palette.wallJitter)).toArray();
    const FACADE = KIND[mat], roofHex = b.rc || own.roof, roofCol = rgb(roofHex || palette.roofPitched, roofHex ? 1 : 0.9 + j * 0.2);
    const fh = b.lv ? Math.min(5, Math.max(2.8, ((b.eave !== undefined ? Math.max(2, b.eave - base) : b.h - 1.5)) / b.lv)) : small ? 2.9 : 3.6;
    const ww = small ? 1.0 : 1.2 + hash(b.id + 'w') * 0.8, style = [fh, ww, ww + (small ? 1.8 : 1.1 + hash(b.id + 'b') * 1.4), 0];

    if (own.parts) { parts(B, own.parts, base); continue; }
    for (const t of b.towers || []) tower(B, t, own.tower ? rgb(own.tower) : wall, rgb(palette.trim), own.spire ? rgb(own.spire) : roofCol);
    if (b.grid) { gridRoof(B, rings, b.grid, foot, base, wall, roofCol, style, FACADE); continue; }
    let box = b.roof ? obb(outer) : null;
    const pitched = box && rings.length === 1 && area(outer) / box[6] > 0.72;
    if (pitched) {
      const rise = b.eave !== undefined ? top - Math.max(base + 1.5, Math.min(b.eave, top - 0.3))
        : Math.min(box[5] / 2 * Math.tan(THREE.MathUtils.degToRad(small ? 35 : 28)), H * 0.45), eave = top - rise;
      if (b.roof === 'gabled2') box = [box[0], box[1], -box[3], box[2], box[5], box[4], box[6]]; // ridge across the long axis
      for (const r of rings) walls(B, r, foot, eave, base, eave - base, wall, FACADE, style);
      pitchedRoof(B, box, b.roof === 'gabled2' ? 'gabled' : b.roof, eave, rise, wall, roofCol, base);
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

  const material = buildingMaterial(), group = new THREE.Group();
  let triangles = 0;
  for (const B of chunks.values()) { const m = B.mesh(material); triangles += B.P.length / 9; group.add(m); }
  return { group, grid, records, material, stats: { buildings: extruded, chunks: chunks.size, drawCalls: chunks.size, triangles } };
}

// The ONE material for every extruded building. Restyle the facade here (window shapes, bands, glass) or add more
// window types keyed on an extra attribute; keep it a single shared material.
function buildingMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: { ...U, uTrim: { value: new THREE.Color(palette.trim) }, uBase: { value: new THREE.Color(palette.base) }, uGlass: { value: new THREE.Color(palette.glass) } },
    vertexShader: /* glsl */`
      attribute vec4 aFac, aStyle;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle;
      void main() {
        vWorld = position; vN = normal; vCol = color; vFac = aFac; vStyle = aStyle;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform vec3 uTrim, uBase, uGlass;
      varying vec3 vWorld, vN, vCol; varying vec4 vFac, vStyle;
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
          ao = mix(0.62, 1.0, smoothstep(-0.2, 2.6, h)) * mix(0.72, 1.0, smoothstep(0.0, 0.7, abs(top - h)));                          // darker at the foot and under the eave
          if (kind < 0.9) { // glass wall: panes between thin mullions
            vec2 e = min(vec2(fract(u / 1.5), fract(h / 1.8)), 1.0 - vec2(fract(u / 1.5), fract(h / 1.8))) * vec2(1.5, 1.8);
            glassy = mix(0.9, smoothstep(0.05, 0.05 + fw, min(e.x, e.y)), detail); glass = pane(n, v, vnoise(vec2(floor(u / 1.5), floor(h / 1.8)) * 3.7));
          } else if (kind < 1.5) {
            col = mix(col, uBase * 0.8, (1.0 - smoothstep(0.55 - fw, 0.55 + fw, h)) * 0.8);
            col = mix(col, uTrim * 0.9, smoothstep(top - 0.5 - fw, top - 0.5 + fw, h) * (1.0 - smoothstep(top + 0.02, top + 0.02 + fw, h)));
            if (kind > 1.25) { // laid stone: courses of uneven height, blocks of uneven length and shade, recessed joints
              float row0 = floor(h / 0.38 + 0.25 * vnoise(vec2(floor(u / 6.0), 3.0))), row = row0, len = 0.55 + 0.6 * vnoise(vec2(row * 7.3, 5.0)), bu = u / len + vnoise(vec2(row * 3.1, 40.0)) * 9.0, id = floor(bu), f = fract(h / 0.38 + 0.25 * vnoise(vec2(floor(u / 6.0), 3.0)));
              float t = vnoise(vec2(id * 5.3, row * 3.7)), e = min(min(fract(bu), 1.0 - fract(bu)) * len, min(f, 1.0 - f) * 0.38);
              vec3 tint = mix(vec3(0.80, 0.78, 0.76), vec3(1.14, 1.10, 1.02), t); tint = mix(tint, vec3(1.02, 0.90, 0.74), 0.55 * smoothstep(0.66, 0.8, vnoise(vec2(id * 2.9 + 11.0, row * 6.1))));
              col *= mix(vec3(1.0), tint * (0.93 + 0.18 * (vnoise(wall * 26.0) * 0.6 + vnoise(wall * 61.0) * 0.4)) * mix(0.60, 1.0, smoothstep(0.004, 0.018 + fw, e)), detail);
            } else if (kind > 1.1) { float b = fract(h / 0.14); col *= 1.0 - detail * (0.42 * (1.0 - smoothstep(0.05, 0.05 + fw * 7.0, b)) + 0.06 * (1.0 - b)); }
            else col *= 1.0 - 0.18 * detail * (1.0 - smoothstep(0.006, 0.02 + fw, min(fract(h / 0.62) * 0.62, fract(u / 1.24 + 0.5 * floor(h / 0.62)) * 1.24)));   // dressed blocks
            float fh = vStyle.x, ww = vStyle.y, bay = vStyle.z, span = vStyle.w, fl = floor(h / fh), fy = h - fl * fh, wh = fh * 0.52, cx = (fract(u / bay) - 0.5) * bay;
            vec2 at = vec2(cx, fy - fh * 0.3 - wh * 0.5), q = abs(at) - vec2(ww, wh) * 0.5; float d = max(q.x, q.y), on = step(0.0, u) * step(u, span) * step(0.6, h) * step(h, top - 0.9);
            float open = (1.0 - smoothstep(-fw, fw, d)) * on, frame = (1.0 - smoothstep(-fw, fw, d - 0.11)) * on - open, sill = on * step(abs(at.x), ww * 0.5 + 0.16) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(at.y + wh * 0.5 + 0.10)));
            float bars = 1.0 - smoothstep(0.018, 0.018 + fw, min(min(abs(at.x), abs(at.y)), min(abs(abs(at.x) - ww * 0.27), abs(abs(at.y) - wh * 0.25) + 0.006)));
            float sash = max(bars, 1.0 - smoothstep(0.05, 0.05 + fw, -d)) * open, shadow = smoothstep(-0.30, -0.02, at.y - wh * 0.5) * 0.65 + 0.35 * smoothstep(ww * 0.5 - 0.14, ww * 0.5, at.x * sign(n.x + n.z + 0.01));
            col *= 1.0 - 0.30 * detail * on * (1.0 - open) * smoothstep(0.30, 0.05, d) * step(at.y, -wh * 0.5);                             // the sill's shadow
            float id = vnoise(vec2(floor(u / bay) * 3.3, fl * 5.9) + floor(vWorld.y - h)), blind = step(at.y, wh * (0.5 - 0.62 * smoothstep(0.55, 0.9, id))) ;
            col = mix(col, uTrim * 0.92, max(frame, sill) * detail); col = mix(col, uTrim * (1.0 - 0.45 * shadow), sash * detail);
            glass = mix(uTrim * 0.30, pane(n, v, id), mix(1.0, blind, 0.8)) * (1.0 - 0.55 * shadow); glassy = mix(on * ww * wh / (bay * fh) * 0.86, open * (1.0 - sash), detail);
            if (uWinter > 0.5) col = mix(col, SNOW, detail * on * step(abs(at.x), ww * 0.5 + 0.14) * (1.0 - smoothstep(0.05, 0.05 + fw, abs(at.y + wh * 0.5 - 0.02 + 0.05 * vnoise(vec2(u * 3.0, fl))))));  // snow on the sills
          }
          if (uWinter > 0.5) col = mix(col, SNOW, (1.0 - smoothstep(0.0, 0.10, h - uSnow * (0.75 + 0.8 * fbm(vec2(u * 0.7, 2.0)))) ) * 0.95); // drifted against the foot
        } else { // roofs: slate courses on the slopes, membrane or gravel on the flats
          float slope = 1.0 - n.y, fw = fwidth(vWorld.y) + fwidth(wall.x), detail = 1.0 - smoothstep(0.05, 0.3, fw), row = floor(vWorld.y / 0.14), run = wall.x / 0.3 + 0.5 * mod(row, 2.0);
          float slate = smoothstep(0.06, 0.2, slope);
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
