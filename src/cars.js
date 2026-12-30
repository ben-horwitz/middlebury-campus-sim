// cars.js: shapes of cars, trucks and vans, each of our own design (no badges or makes). A body is a row of rounded
// cross-sections from nose to tail, a glasshouse sits on it the same way, then wheels, lamps, mirrors and plates.
// carShape(kind, fine): one geometry facing -z, wheels on y = 0. aTint says where the paint colour goes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from './look.js';

const GLASS = '#1a2127', BLACK = '#17181a', TRIM = '#26292c', RIM = '#a4a9ae';
// len, w: size; belt: where the windows start; body: [t along the length, bottom, top, width]; cab: [t, base, top, how far in the roof sits]
const KINDS = {
  sedan: { len: 4.65, w: 1.82, r: 0.33, axle: [0.19, 0.79], body: [[0, 0.36, 0.62, 0.80], [0.02, 0.26, 0.70, 0.93], [0.10, 0.22, 0.78, 1], [0.28, 0.22, 0.90, 1], [0.60, 0.22, 0.95, 1], [0.85, 0.22, 0.99, 1], [0.98, 0.28, 0.94, 0.93], [1, 0.40, 0.84, 0.82]], cab: [[0.25, 0.86, 0.87], [0.40, 0.88, 1.40], [0.50, 0.90, 1.45], [0.66, 0.90, 1.41], [0.84, 0.93, 0.98]] },
  wagon: { len: 4.75, w: 1.86, r: 0.36, axle: [0.19, 0.79], body: [[0, 0.42, 0.72, 0.82], [0.02, 0.32, 0.80, 0.94], [0.10, 0.28, 0.90, 1], [0.28, 0.28, 1.00, 1], [0.60, 0.28, 1.04, 1], [0.90, 0.28, 1.08, 1], [0.99, 0.34, 1.05, 0.95], [1, 0.45, 0.95, 0.86]], cab: [[0.25, 0.96, 0.97], [0.39, 0.98, 1.55], [0.50, 1.00, 1.62], [0.85, 1.02, 1.60], [0.965, 1.04, 1.12]], rails: 1.64 },
  suv: { len: 4.62, w: 1.88, r: 0.37, axle: [0.19, 0.80], body: [[0, 0.45, 0.82, 0.84], [0.02, 0.33, 0.93, 0.95], [0.10, 0.29, 1.02, 1], [0.27, 0.29, 1.08, 1], [0.60, 0.29, 1.12, 1], [0.92, 0.29, 1.14, 1], [0.99, 0.36, 1.10, 0.95], [1, 0.48, 1.0, 0.86]], cab: [[0.25, 1.04, 1.05], [0.37, 1.06, 1.62], [0.48, 1.08, 1.70], [0.86, 1.10, 1.66], [0.975, 1.12, 1.20]] },
  hatch: { len: 4.1, w: 1.77, r: 0.32, axle: [0.18, 0.82], body: [[0, 0.38, 0.68, 0.82], [0.02, 0.27, 0.76, 0.94], [0.10, 0.23, 0.84, 1], [0.27, 0.23, 0.94, 1], [0.60, 0.23, 0.98, 1], [0.90, 0.23, 1.02, 1], [0.985, 0.30, 0.98, 0.94], [1, 0.42, 0.88, 0.84]], cab: [[0.22, 0.90, 0.91], [0.38, 0.92, 1.44], [0.52, 0.94, 1.50], [0.82, 0.96, 1.42], [0.97, 0.98, 1.06]] },
  pickup: { len: 5.6, w: 1.98, r: 0.40, axle: [0.17, 0.77], body: [[0, 0.52, 0.95, 0.86], [0.015, 0.40, 1.04, 0.96], [0.08, 0.36, 1.12, 1], [0.24, 0.36, 1.16, 1], [0.60, 0.36, 1.18, 1], [0.97, 0.40, 1.20, 1], [0.99, 0.44, 1.19, 0.98], [1, 0.52, 1.1, 0.94]], cab: [[0.225, 1.13, 1.14], [0.32, 1.14, 1.76], [0.40, 1.15, 1.84], [0.57, 1.16, 1.82], [0.605, 1.17, 1.25]], bed: [0.625, 0.965] },
  van: { len: 5.0, w: 1.98, r: 0.36, axle: [0.19, 0.80], body: [[0, 0.42, 0.78, 0.84], [0.02, 0.30, 0.90, 0.95], [0.09, 0.26, 1.00, 1], [0.22, 0.26, 1.06, 1], [0.60, 0.26, 1.08, 1], [0.95, 0.26, 1.10, 1], [0.99, 0.34, 1.08, 0.97], [1, 0.45, 1.0, 0.90]], cab: [[0.17, 1.01, 1.02], [0.33, 1.04, 1.68], [0.44, 1.05, 1.76], [0.90, 1.07, 1.76], [0.985, 1.08, 1.22]] },
};
export const CARS = Object.keys(KINDS), size = k => [KINDS[k].len, KINDS[k].w];

export function carShape(kind, fine) {
  const K = KINDS[kind], { len: L, w: W, r } = K, parts = [], add = (g, hex, tint = 0) => { g = paint(g.index ? g.toNonIndexed() : g, hex); g.deleteAttribute('uv'); g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(tint), 1)); parts.push(g); return g; }, z = t => (t - 0.5) * L;
  const lerp = (T, t, k) => { let i = 0; while (i < T.length - 2 && t > T[i + 1][0]) i++; const u = Math.min(1, Math.max(0, (t - T[i][0]) / (T[i + 1][0] - T[i][0]))), e = u * u * (3 - 2 * u) * 0.6 + u * 0.4; return T[i][k] + (T[i + 1][k] - T[i][k]) * e; };
  // a tube of cross-sections: ring(t, v 0..1) gives a point; colour by where it is
  const loft = (ts, m, ring, tone) => {
    const P = [], C = [], T = [], c = new THREE.Color(), pts = ts.map(t => Array.from({ length: m }, (_, i) => ring(t, i / m))), tri = (a, d, b, t0, t1) => { for (const p of [a, b, d]) P.push(...p); const [hex, tint] = tone([(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3], (t0 + t1) / 2); c.set(hex); for (let k = 0; k < 3; k++) { C.push(c.r, c.g, c.b); T.push(tint); } };
    for (let i = 0; i + 1 < ts.length; i++) for (let j = 0; j < m; j++) { const a = pts[i][j], b = pts[i][(j + 1) % m], d = pts[i + 1][j], e = pts[i + 1][(j + 1) % m]; tri(a, d, b, ts[i], ts[i + 1]); tri(b, d, e, ts[i], ts[i + 1]); }
    for (const [i, s] of [[0, 1], [ts.length - 1, 0]]) { const q = pts[i], o = q.reduce((s, p) => s.map((v, k) => v + p[k] / m), [0, 0, 0]); for (let j = 0; j < m; j++) s ? tri(o, q[j], q[(j + 1) % m], ts[i], ts[i]) : tri(o, q[(j + 1) % m], q[j], ts[i], ts[i]); }
    // smooth normals, but keep creases sharper than 40 degrees
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); const N = g.attributes.normal.array, map = new Map(), key = i => `${P[i * 3].toFixed(3)},${P[i * 3 + 1].toFixed(3)},${P[i * 3 + 2].toFixed(3)}`, O = N.slice(); for (let i = 0; i < P.length / 3; i++) { const k = key(i); if (!map.has(k)) map.set(k, []); map.get(k).push(i); }
    for (const l of map.values()) for (const i of l) { let x = 0, y = 0, w = 0; for (const j of l) if (O[i * 3] * O[j * 3] + O[i * 3 + 1] * O[j * 3 + 1] + O[i * 3 + 2] * O[j * 3 + 2] > 0.70) { x += O[j * 3]; y += O[j * 3 + 1]; w += O[j * 3 + 2]; } const n = Math.hypot(x, y, w) || 1; N.set([x / n, y / n, w / n], i * 3); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aTint', new THREE.Float32BufferAttribute(T, 1)); parts.push(g);
  };
  const sq = (a, n) => Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** (2 / n), sy = (a, n) => Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** (2 / n), span = (a, b, n, more) => [...new Set([...Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n), ...more])].sort((x, y) => x - y);
  loft(span(0, 1, fine ? 22 : 5, K.body.map(b => b[0])), fine ? 20 : 8, (t, v) => { const a = v * 2 * Math.PI, y0 = lerp(K.body, t, 1), y1 = lerp(K.body, t, 2), w = lerp(K.body, t, 3) * W / 2, s = sy(a, 4.5); return [sq(a, 5) * w * (1 - 0.05 * Math.max(0, s)), (y0 + y1) / 2 + s * (y1 - y0) / 2, z(t)]; }, p => (p[1] < lerp(K.body, p[2] / L + 0.5, 1) + 0.07 ? [TRIM, 0] : ['#ffffff', 1]));
  const c0 = K.cab[0][0], c1 = K.cab[K.cab.length - 1][0], pillars = K.bed ? [0.34, 0.47, 0.585] : kind === 'sedan' ? [0.40, 0.55, 0.71] : [0.385, 0.54, 0.71, 0.90];
  loft(span(c0, c1, fine ? 26 : 5, [...K.cab.map(c => c[0]), ...(fine ? pillars.flatMap(p => [p - 0.008, p + 0.008]) : [])]), fine ? 20 : 8, (t, v) => { const a = v * 2 * Math.PI, y0 = lerp(K.cab, t, 1) - 0.06, y1 = lerp(K.cab, t, 2), s = sy(a, 5), h = (s + 1) / 2; return [sq(a, 6) * W / 2 * (0.93 - 0.17 * h * Math.min(1, (y1 - y0) / 0.5)), y0 + h * (y1 - y0), z(t)]; }, (p, t) => {
    const roof = lerp(K.cab, t, 2), top = roof - p[1] < 0.055, side = Math.abs(p[0]) > W * 0.30, mid = t > K.cab[1][0] && t < K.cab[K.cab.length - 2][0]; if (top && mid) return ['#ffffff', 1]; if (side && pillars.some(q => Math.abs(t - q) < 0.009)) return [kind === 'van' ? '#ffffff' : BLACK, kind === 'van' ? 1 : 0]; return [GLASS, 0]; });
  if (K.rails && fine) for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.035, 0.035, L * 0.40).translate(s * W * 0.34, K.rails, z(0.64)), BLACK);
  if (K.bed) { const [a, b] = K.bed, y = lerp(K.body, 0.8, 2); add(new THREE.BoxGeometry(W * 0.80, 0.02, (b - a) * L).translate(0, y + 0.004, z((a + b) / 2)), '#1c1e20'); for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.07, (b - a) * L).translate(s * W * 0.44, y + 0.02, z((a + b) / 2)), '#ffffff', 1); }
  for (const t of K.axle) for (const s of [-1, 1]) { const x = s * (W / 2 - 0.10), n = fine ? 22 : 10, disc = (R, h, off, hex) => add(new THREE.CylinderGeometry(R, R, h, n).rotateZ(Math.PI / 2).translate(x + s * off, R > r ? r + 0.01 : r, z(t)), hex); disc(r + 0.055, 0.2, 0.008, BLACK); disc(r, 0.22, 0.012, '#1f2022'); if (fine) { disc(r * 0.66, 0.226, 0.013, RIM); disc(r * 0.54, 0.228, 0.0135, '#3b3e42'); for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(0.02, r * 1.24, r * 0.17).rotateX(k * Math.PI / 5).translate(x + s * 0.122, r, z(t)), RIM); } }
  const yf = lerp(K.body, 0.02, 2), yb = lerp(K.body, 0.98, 2), box = (w, h, d, x, y, q, hex) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, q), hex);
  for (const s of [-1, 1]) { box(W * 0.22, 0.12, 0.10, s * W * 0.33, yf - 0.13, z(0.012), '#e8ecee'); box(W * 0.16, 0.17, 0.08, s * W * 0.37, yb - 0.13, z(0.992), '#a01512'); if (fine) add(new THREE.BoxGeometry(0.17, 0.12, 0.09).translate(s * (W / 2 + 0.05), lerp(K.cab, 0.33, 1) + 0.08, z(K.cab[0][0] + 0.10)), '#ffffff', 1); }
  box(W * 0.44, 0.15, 0.06, 0, yf - 0.16, z(0.004), BLACK); if (fine) { box(W * 0.6, 0.10, 0.06, 0, yf - 0.36, z(0.008), BLACK); box(0.31, 0.155, 0.03, 0, yb - 0.30, z(1.001), '#dfe5e2'); } // the plate is blank
  return mergeGeometries(parts);
}
