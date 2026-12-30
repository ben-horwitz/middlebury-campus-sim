// lifts.js: the Snow Bowl's three chairlifts, each modelled on photographs of the real one (Lift Blog's galleries):
//   Sheehan         Skytrac fixed-grip quad, 2023: blue barrel-roofed drive on a concrete pier, galvanized towers
//   Worth Mountain  Doppelmayr-CTEC triple, 2009: pale blue cab on four round legs, dark towers with grey heads
//   Bailey Falls    CTEC triple, 1988: black throughout, the cab hung between two splayed portals
// and a carpet lift. Line and tower positions are OpenStreetMap's; sizes are read off the photographs.
// A lift is one endless loop of cable: up on your right, round the top wheel, down on your left, round the bottom one.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from './look.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), clamp = THREE.MathUtils.clamp;
export const join = list => mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
export const rod = (a, b, r, hex, n = 8, r2 = r) => { const d = b.clone().sub(a), l = d.length(); return paint(new THREE.CylinderGeometry(r2, r, l, n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(l))).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), hex); };
export const block = (w, h, d, x, y, z, hex, turn = 0) => paint(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0).rotateY(turn).translate(x, y, z), hex);
export const HANG = 2.35, SIDE = 2.3; // a seat hangs this far under the cable; each side runs this far from the middle
const GALV = '#a9b1b7', PALE = '#9dbdd6', BLACK = '#23262a', CONCRETE = '#b3aea2', RUBBER = '#1b1d20', GLASS = '#26333d', SNOW = '#eef2f6';
const MAKE = { Sheehan: { tower: GALV, head: GALV, foot: '#2f6db0' }, Worth: { tower: '#2f2c2b', head: '#9aa1a6', foot: CONCRETE }, Bailey: { tower: BLACK, head: BLACK, foot: CONCRETE } };
const kindOf = n => Object.keys(MAKE).find(k => n.startsWith(k)) || 'Worth';

const tube = (pts, r, hex, n = 6) => pts.slice(1).map((p, i) => rod(V(...pts[i]), V(...p), r, hex, n));
const wheel = (x, y, z, r, hex, rim = RUBBER) => [paint(new THREE.CylinderGeometry(r, r, 0.09, 16).rotateZ(Math.PI / 2).translate(x, y, z), rim), paint(new THREE.CylinderGeometry(r * 0.68, r * 0.68, 0.11, 12).rotateZ(Math.PI / 2).translate(x, y, z), hex)];
// a train of sheaves along the cable, over it or under it, on its rocker beam
function sheaves(x, y, z, n, hex, over, dy = 0) { const o = [], gap = 0.52, r = 0.21; for (let i = 0; i < n; i++) { const s = (i - (n - 1) / 2) * gap; o.push(...wheel(x, y + (over ? r : -r) + dy * s, z + s, r, '#cfd4d8')); } const e = (n - 1) / 2 * gap + 0.2, h = y + (over ? r : -r), q = x > 0 ? 0.13 : -0.13; o.push(rod(V(x + q, h - dy * e, z - e), V(x + q, h + dy * e, z + e), 0.055, hex, 4)); return o; }
function bullwheel(y, hex, rimHex = RUBBER) { const o = [paint(new THREE.TorusGeometry(SIDE, 0.10, 8, 40).rotateX(Math.PI / 2).translate(0, y, 0), rimHex), paint(new THREE.TorusGeometry(SIDE - 0.17, 0.09, 6, 40).rotateX(Math.PI / 2).translate(0, y, 0), hex), paint(new THREE.CylinderGeometry(0.42, 0.42, 0.42, 16).translate(0, y, 0), hex)]; for (let i = 0; i < 8; i++) o.push(paint(new THREE.BoxGeometry(SIDE - 0.3, 0.16, 0.13).translate((SIDE - 0.3) / 2 + 0.2, y, 0).rotateY(i * Math.PI / 4), hex)); return o; }
const rail = (pts, h, hex) => { const o = [...tube(pts.map(([x, y, z]) => [x, y + h, z]), 0.028, hex, 5), ...tube(pts.map(([x, y, z]) => [x, y + h * 0.5, z]), 0.022, hex, 5)]; for (const [x, y, z] of pts) o.push(rod(V(x, y, z), V(x, y + h, z), 0.028, hex, 5)); return o; };
function ladder(a, b, w, hex) { const o = [], d = b.clone().sub(a), n = Math.round(d.length() / 0.32); for (const e of [-w / 2, w / 2]) o.push(rod(a.clone().setX(a.x + e), b.clone().setX(b.x + e), 0.025, hex, 5)); for (let i = 1; i < n; i++) { const p = a.clone().addScaledVector(d, i / n); o.push(rod(p.clone().setX(p.x - w / 2), p.clone().setX(p.x + w / 2), 0.016, hex, 4)); } return o; }

// an operator's shed: walls, door, windows, a roof of one slope (or a cap), snow lying on it
function shed(x, y, z, turn, wall, trim, slope = 0.5) {
  const w = 2.6, d = 2.4, h = 2.35, o = [block(w, h + 1, d, 0, -1, 0, wall), block(0.9, 2.0, 0.06, -0.55, 0, d / 2 + 0.02, trim), block(0.5, 0.62, 0.05, -0.55, 1.15, d / 2 + 0.05, GLASS)];
  for (const [a, b, r] of [[0.68, d / 2 + 0.02, 0], [w / 2 + 0.02, 0.45, Math.PI / 2], [w / 2 + 0.02, -0.5, Math.PI / 2], [-w / 2 - 0.02, 0.2, Math.PI / 2]]) o.push(block(0.82, 1.12, 0.05, a, 0.98, b, trim, r), block(0.64, 0.94, 0.08, a, 1.07, b, GLASS, r));
  const a = Math.atan2(slope, d), L = Math.hypot(d, slope) + 0.7, side = new THREE.Shape(); side.moveTo(-d / 2, 0); side.lineTo(d / 2, 0); side.lineTo(d / 2, slope);
  o.push(paint(new THREE.ExtrudeGeometry(side, { depth: w, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(w / 2, h, 0), wall)); for (const [t, hex, k, m] of [[0.12, wall, 0.07, 0], [0.16, SNOW, 0.20, 0.1]]) o.push(paint(new THREE.BoxGeometry(w + 0.6 - m, t, L - m).rotateX(-a).translate(0, h + slope / 2 + k, 0), hex));
  return o.map(g => g.rotateY(turn).translate(x, y, z));
}

// ---- the stations. Drawn around the wheel's axis at the cable's height: the line leaves toward -z, the ground is at g < 0
function hood() { // the Skytrac drive's blue shell: a barrel roof whose far end curves down
  const Z = 14, A = 14, L = 6.4, W = 2.5, H = 2.75, pos = [], c = [], blue = new THREE.Color('#1c37a0'), dark = new THREE.Color('#1a232e'), z0 = -2.9;
  const at = (i, j) => { const t = i / Z, a = j / A * Math.PI, k = Math.sqrt(Math.max(0.05, 1 - Math.pow(t, 2.6) * 0.86)), w = W * (0.97 - 0.10 * t * t), q = Math.cos(a); return [-Math.sign(q) * Math.pow(Math.abs(q), 0.72) * w, 0.42 + H * k * Math.pow(Math.sin(a), 0.78), z0 + L * t]; };
  const quad = (a, b, d, e, hex) => { for (const p of [a, b, d, a, d, e]) { pos.push(...p); c.push(hex.r, hex.g, hex.b); } };
  for (let i = 0; i < Z; i++) for (let j = 0; j < A; j++) quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), (j === 2 || j === 3 || j === A - 3 || j === A - 4) && [2, 3, 5, 6, 8, 9].includes(i) ? dark : blue);
  for (const i of [0, Z]) for (let j = 0; j < A; j++) { const m = [0, 0.42, z0 + L * i / Z], p = at(i, j), q = at(i, j + 1); i ? quad(p, m, m, q, blue) : quad(m, p, q, m, blue); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}
function cab(w, d, h, y, z, hex, slope) { // a drive room with raking glazed sides over straight ones
  const s = new THREE.Shape(), m = h * 0.45; s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, m); s.lineTo(w / 2 - slope, h); s.lineTo(-w / 2 + slope, h); s.lineTo(-w / 2, m);
  const o = [paint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, y, z - d / 2), hex), block(w - slope * 2 + 0.2, 0.12, d + 0.15, 0, y + h, z, SNOW)], a = Math.atan2(slope, h - m), n = 4;
  for (const e of [-1, 1]) for (let i = 0; i < n; i++) { const q = z - d / 2 + d * (i + 0.5) / n; o.push(block(0.04, m * 0.66, d / n - 0.24, e * (w / 2 + 0.01), y + m * 0.17, q, GLASS), paint(new THREE.BoxGeometry(0.04, (h - m) * 0.82, d / n - 0.18).rotateZ(e * a).translate(e * (w / 2 - slope / 2 + 0.015), y + (m + h) / 2, q), '#7e95a3')); }
  o.push(block(0.8, h * 0.74, 0.04, -w * 0.18, y + 0.05, z + d / 2 + 0.02, hex), block(0.55, 0.62, 0.05, w * 0.2, y + h * 0.40, z + d / 2 + 0.02, GLASS), block(0.5, 0.6, 0.05, -w * 0.18, y + h * 0.42, z + d / 2 + 0.03, GLASS)); return o;
}
function station(kind, top, g) {
  const o = [], S = SIDE, solid = [];
  if (kind === 'Sheehan') {
    o.push(...bullwheel(0, GALV)); const pier = top ? [1.05, 1.9, -1.9] : [1.05, 2.0, -2.3]; o.push(block(pier[0], -g - 0.35 + 1, pier[1], 0, g - 1, pier[2], CONCRETE)); solid.push([0, pier[2], 0.95]);
    for (const e of [-0.62, 0.62]) o.push(block(0.24, 0.36, top ? 5.6 : 6.6, e, -0.42, top ? -2.6 : -3.4, GALV)); // two girders on the pier
    const zs = top ? -4.6 : -5.3, n = top ? 4 : 8; for (const e of [-S, S]) o.push(...sheaves(e, 0, zs - (n > 4 ? 0.5 : 0), n, GALV, false)); for (const z of top ? [zs] : [zs + 1, zs - 1.4]) o.push(block(S * 2 + 0.3, 0.26, 0.26, 0, -0.62, z, GALV));
    o.push(...tube([[-1.7, -0.45, zs], [-1.9, 1.35, zs]], 0.09, GALV), ...tube([[1.7, -0.45, zs], [1.9, 1.35, zs]], 0.09, GALV), rod(V(-2.4, 1.4, zs), V(2.4, 1.4, zs), 0.10, GALV, 4));
    if (!top) { o.push(hood(), rod(V(0, g + 0.2, -6.6), V(0, -0.5, -4.4), 0.34, GALV, 12), ...ladder(V(0.7, g + 0.1, -6.9), V(0.7, -0.2, -4.6), 0.4, GALV), block(1.5, 0.6, 1.2, 0, g - 0.2, -6.7, CONCRETE), ...rail([[-1.5, -0.3, -3.1], [-1.5, -0.3, -6.9], [1.5, -0.3, -6.9], [1.5, -0.3, -3.1]], 1.0, GALV), ...ladder(V(-0.35, 0.4, -3.0), V(-0.35, 3.5, -3.0), 0.4, GALV)); solid.push([0, -6.6, 0.8]); }
    else o.push(...ladder(V(0.9, g, -2.95), V(0.9, 0.4, -2.95), 0.4, GALV), ...rail([[-1.4, -0.2, -1.2], [-1.4, -0.2, -4.4], [1.4, -0.2, -4.4], [1.4, -0.2, -1.2]], 0.95, GALV));
    return { o, solid, shed: ['#5d6b72', '#eef0ee', 0.35] };
  }
  if (kind === 'Worth' && !top) {
    o.push(...bullwheel(0, '#3a3f45'));
    for (const [x, z, r] of [[-3.7, 2.2, 0.42], [3.7, 2.2, 0.42], [-3.7, -3.4, 0.30], [3.7, -3.4, 0.30]]) { o.push(rod(V(x, g - 0.6, z), V(x, 0.75, z), r, PALE, 18), paint(new THREE.CylinderGeometry(r + 0.18, r + 0.2, 0.3, 18).translate(x, g + 0.12, z), CONCRETE), paint(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.12, 18).translate(x, 0.8, z), PALE)); solid.push([x, z, r + 0.1]); }
    for (const e of [-3.7, 3.7]) o.push(rod(V(e, 0.55, 2.4), V(e, 0.55, -3.6), 0.24, PALE, 14)); o.push(block(7.4, 0.42, 0.4, 0, 0.35, 2.2, PALE), block(7.4, 0.36, 0.34, 0, 0.36, -1.0, PALE), block(3.4, 0.16, 4.8, 0, 0.72, 0.8, PALE));
    o.push(...cab(2.9, 3.6, 2.35, 0.88, 0.5, PALE, 0.62), ...rail([[-1.7, 0.88, 2.4], [-1.7, 0.88, 3.4], [1.7, 0.88, 3.4], [1.7, 0.88, 2.4]], 1.0, PALE), block(3.6, 0.10, 1.3, 0, 0.78, 2.9, PALE), block(1.5, 0.42, 0.05, 0.1, 2.05, 2.34, '#22335c'), ...ladder(V(2.3, g, 4.9), V(2.3, 0.9, 3.4), 0.5, GALV));
    for (const e of [-S, S]) o.push(...sheaves(e, 0, -4.5, 8, GALV, false)); o.push(block(S * 2 + 0.3, 0.3, 0.3, 0, -0.66, -4.5, GALV), rod(V(0, -0.5, -4.5), V(0, 0.4, -1.0), 0.16, GALV, 6)); for (const e of [-1, 1]) o.push(rod(V(e * 1.5, -0.5, -4.5), V(e * 1.5, 1.8, -4.5), 0.09, GALV, 4), rod(V(e * 1.5, 1.8, -5.9), V(e * 1.5, 1.8, -2.9), 0.09, GALV, 4));
    return { o, solid, shed: null };
  }
  if (kind === 'Worth') {
    o.push(...bullwheel(0, BLACK), rod(V(0, g - 0.6, 0), V(0, -0.1, 0), 0.30, BLACK, 14)); solid.push([0, 0, 0.4]); o.push(block(0.34, 0.34, 3.4, 0, -0.62, -1.5, GALV), block(S * 2 + 0.3, 0.26, 0.26, 0, -0.62, -2.9, GALV)); for (const e of [-S, S]) o.push(...sheaves(e, 0, -2.9, 4, GALV, false));
    for (const e of [-1, 1]) o.push(rod(V(e * 1.4, -0.4, -2.9), V(e * 1.7, 1.2, -2.9), 0.07, GALV, 4)); o.push(rod(V(-2.4, 1.25, -2.9), V(2.4, 1.25, -2.9), 0.08, GALV, 4)); return { o, solid, shed: ['#4a3527', '#6b4c34', 0.75] };
  }
  if (!top) { // Bailey Falls: two portals, legs splayed wide, the drive room slung from them
    o.push(...bullwheel(0, BLACK)); for (const z of [1.9, -4.0]) { const rake = z > 0 ? 0.7 : -0.7; for (const e of [-1, 1]) { o.push(rod(V(e * 4.3, g - 0.6, z + rake), V(e * 2.5, 3.0, z), 0.27, BLACK, 14), paint(new THREE.SphereGeometry(0.28, 12, 8).translate(e * 2.5, 3.0, z), BLACK)); solid.push([e * 4.3, z + rake, 0.42]); } o.push(rod(V(-2.5, 3.0, z), V(2.5, 3.0, z), 0.27, BLACK, 14)); }
    for (const e of [-1, 1]) o.push(rod(V(e * 2.95, 0.55, 4.2), V(e * 2.95, 0.55, -4.6), 0.21, BLACK, 12), rod(V(e * 2.95, 0.55, -4.6), V(e * 2.6, 0.95, -5.7), 0.21, BLACK, 12)); o.push(block(0.24, 0.24, 6.6, 0, 2.95, -1.0, BLACK), block(5.9, 0.22, 0.3, 0, 0.45, 3.9, BLACK), block(5.9, 0.22, 0.3, 0, 0.45, -1.2, BLACK), block(4.4, 0.14, 5.2, 0, 0.6, 1.6, BLACK));
    o.push(...cab(3.0, 3.6, 2.2, 0.74, 1.3, '#2a2d31', 0.7), ...rail([[-2.1, 0.74, 0.2], [-2.1, 0.74, 4.1], [2.1, 0.74, 4.1], [2.1, 0.74, 0.2]], 1.0, BLACK), ...ladder(V(-2.6, g + 0.1, 4.6), V(-2.2, 0.8, 3.2), 0.5, BLACK)); for (const e of [-S, S]) o.push(...sheaves(e, 0, -5.0, 6, BLACK, false)); o.push(block(S * 2 + 0.3, 0.26, 0.26, 0, -0.62, -5.0, BLACK), rod(V(0, -0.5, -5.0), V(0, 0.5, -1.2), 0.15, BLACK, 6));
    return { o, solid, shed: ['#5a3a30', '#eef0ee', 0.8] };
  }
  o.push(...bullwheel(0, BLACK), paint(new THREE.BoxGeometry(0.85, 3.6, 1.35).rotateX(0.30).translate(0, -1.75, -1.75), BLACK), block(1.3, -g - 2.4 + 1, 2.2, 0, g - 1, -2.4, '#8c877c'), block(0.8, 0.5, 2.6, 0, -0.65, -0.9, BLACK)); solid.push([0, -2.4, 1.1]);
  o.push(block(S * 2 + 0.7, 0.34, 0.34, 0, -0.55, -3.0, BLACK)); for (const e of [-S, S]) o.push(...sheaves(e, 0, -3.0, 2, BLACK, false)); return { o, solid, shed: ['#4a3227', '#8a6a48', 0.8] };
}

// ---- a tower: tube, footing, ladder, crossarm with a sheave train each side, and the lifting frame above it
function tower(kind, h, g, dy) {
  const m = MAKE[kind], t = m.tower, k = m.head, o = [rod(V(0, g - 0.8, 0), V(0, h + 0.2, 0), 0.36, t, 16, 0.29), block(1.15, 1.5, 1.15, 0, g - 1, 0, CONCRETE), ...ladder(V(0.46, g + 1.6, 0), V(0.42, h, 0), 0.02, k), ...ladder(V(0, g + 1.4, 0.44), V(0, h + 0.1, 0.38), 0.36, k)], y = h - 0.62, S = SIDE;
  if (kind === 'Sheehan') o.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 1.7, 14).translate(0, g + 1.1, 0), m.foot)); // the blue pad
  o.push(block(S * 2 + 0.2, 0.30, 0.34, 0, y - 0.15, 0, k)); for (const e of [-1, 1]) { o.push(rod(V(e * 1.15, y, 0), V(e * 1.62, y + 2.15, 0), 0.085, k, 4), ...sheaves(e * S, h, 0, kind === 'Sheehan' ? 6 : 4, k, false, dy)); o.push(block(0.5, 0.06, 1.5, e * 1.75, y + 0.16, 0, k)); }
  o.push(block(4.9, 0.17, 0.17, 0, y + 2.12, 0, k), ...rail([[-1.3, y + 0.1, 0.4], [0, y + 0.1, 0.4], [1.3, y + 0.1, 0.4]], 1.0, k)); return o;
}

export function makeLift(L, F, solids) {
  const pts = []; for (let i = 0; i < L.p.length; i += 2) pts.push([L.p[i], L.p[i + 1]]);
  const [a, b] = [pts[0], pts[pts.length - 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], right = [-dir[1], dir[0]], parts = [];
  if (L.k === 'carpet') { const N = 24, at = s => { const x = a[0] + dir[0] * s, z = a[1] + dir[1] * s; return V(x, F.heightAt(x, z) + 0.12, z); };
    for (let i = 0; i < N; i++) { const p = at(i / N * len), q = at((i + 1) / N * len), g = new THREE.BoxGeometry(0.75, 0.1, p.distanceTo(q) + 0.05); const m = new THREE.Matrix4().lookAt(p, q, UP); g.applyMatrix4(m).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2); parts.push(paint(g, i % 2 ? '#3a3d41' : '#44484d')); }
    return { ...L, len, dir, right, geo: join(parts), at: s => at(clamp(s, 0, len)), chairs: 0, speed: 2.4 }; }
  const kind = kindOf(L.n), turn = Math.atan2(-dir[0], -dir[1]);
  // towers where OpenStreetMap has them; the cable is raised until it clears the ground between them
  const T = pts.map(p => { const s = (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1], x = a[0] + dir[0] * s, z = a[1] + dir[1] * s; return { s, x, z, g: F.heightAt(x, z), h: 0 }; }).sort((p, q) => p.s - q.s); T.forEach((t, i) => { t.h = t.g + (i === 0 || i === T.length - 1 ? 3.35 : 8.2); });
  const cable = s => { let i = 0; while (i < T.length - 2 && s > T[i + 1].s) i++; const p = T[i], q = T[i + 1], w = q.s - p.s || 1, t = clamp((s - p.s) / w, 0, 1); return p.h + (q.h - p.h) * t - 4 * Math.min(2.2, w * 0.016) * t * (1 - t); };
  for (let pass = 0; pass < 14; pass++) for (let s = 14; s < len - 14; s += 5) { const need = F.heightAt(a[0] + dir[0] * s, a[1] + dir[1] * s) + 5.2 * Math.min(1, s / 45, (len - s) / 45) + 0.4 - cable(s); if (need > 0) { let i = 0; while (i < T.length - 2 && s > T[i + 1].s) i++; if (i > 0) T[i].h += need * 0.7; if (i + 1 < T.length - 1) T[i + 1].h += need * 0.7; } }
  const at = (s, side = SIDE) => { s = clamp(s, 0, len); return V(a[0] + dir[0] * s + right[0] * side, cable(s), a[1] + dir[1] * s + right[1] * side); };
  // the whole loop: 0..len up, half round the top, len back down, half round the bottom. -> where, and which way it faces
  const ARC = Math.PI * SIDE, loop = 2 * (len + ARC), onLoop = (s, out) => {
    s = ((s % loop) + loop) % loop; let x, z, y, t = turn;
    if (s < len) { x = SIDE; z = s; } else if (s < len + ARC) { const q = (s - len) / SIDE; x = Math.cos(q) * SIDE; z = len + Math.sin(q) * SIDE; t = turn + q; } else if (s < 2 * len + ARC) { x = -SIDE; z = 2 * len + ARC - s; t = turn + Math.PI; } else { const q = (s - 2 * len - ARC) / SIDE; x = -Math.cos(q) * SIDE; z = -Math.sin(q) * SIDE; t = turn + Math.PI + q; }
    y = cable(clamp(z, 0, len)); out.set(a[0] + dir[0] * z + right[0] * x, y, a[1] + dir[1] * z + right[1] * x); return t; };
  const place = (list, t, yaw, y) => { for (const g of list) parts.push(g.rotateY(yaw).translate(t.x, y, t.z)); }, spot = (t, yaw, x, z) => [t.x + Math.cos(yaw) * x + Math.sin(yaw) * z, t.z - Math.sin(yaw) * x + Math.cos(yaw) * z];
  T.forEach((t, i) => {
    if (i && i < T.length - 1) { const dy = (cable(t.s - 2) - cable(t.s + 2)) / 4; place(tower(kind, t.h - t.g, 0, dy), t, turn, t.g); solids.push([t.x, t.z, 0.62]); return; }
    const top = i > 0, yaw = top ? turn + Math.PI : turn, low = Math.min(t.g, ...[-5, 5].map(e => F.heightAt(...spot(t, yaw, 0, e)))) - t.h, q = station(kind, top, low); place(q.o, t, yaw, t.h); for (const [x, z, r] of q.solid) solids.push([...spot(t, yaw, x, z), r]);
    if (q.shed) { const [x, z] = spot(t, yaw, top ? -6.4 : 6.6, -2.4), y = F.heightAt(x, z); parts.push(...shed(x, y, z, yaw + (top ? 1 : -1) * Math.PI / 2, ...q.shed)); solids.push([x, z, 1.9]); }
  });
  for (const e of [-SIDE, SIDE]) for (let i = 0; i + 1 < T.length; i++) { const w = T[i + 1].s - T[i].s, k = Math.max(2, Math.ceil(w / 14)); for (let j = 0; j < k; j++) parts.push(rod(at(T[i].s + w * j / k + 0.01, e), at(T[i].s + w * (j + 1) / k - 0.01, e), 0.024, '#33383d', 5)); }
  const chairs = Math.floor(loop / 24); return { ...L, kind, len, dir, right, turn, at, onLoop, loop, gap: loop / chairs, geo: join(parts), chairs, speed: 9 };
}

export function chairShape(kind) { // hangs from the cable at y = 0, facing -z (uphill)
  const o = [], Y = -HANG, S = '#c3c9ce', D = '#2a2d31', arc = (cx, cy, r, a0, a1, z, n = 5) => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + (a1 - a0) * i / n; return [cx + Math.cos(t) * r, cy + Math.sin(t) * r, z]; }), H = Math.PI / 2;
  o.push(block(0.09, 0.16, 0.42, 0, -0.06, 0, S)); // the grip
  if (kind === 'Sheehan') { // quad: a straight stem to a yoke, a wide flat frame, dark slatted seat and back
    const w = 1.06; o.push(...tube([[0, 0, 0], [0, -0.75, 0.05], [0, -1.0, 0.24], [0, -1.12, 0.40]], 0.036, S), rod(V(-0.2, -1.12, 0.40), V(0.2, -1.12, 0.40), 0.05, S));
    for (const e of [-1, 1]) o.push(...tube([[e * 0.12, -1.12, 0.40], [e * 0.44, -1.17, 0.40], [e * 0.56, -1.34, 0.40], [e * 0.60, Y + 0.02, 0.38], [e * 0.60, Y - 0.05, -0.2]], 0.030, S), ...tube([[e * w, Y + 0.72, 0.42], [e * w, Y + 0.02, 0.34], [e * w, Y - 0.05, -0.24]], 0.024, S), rod(V(e * w, Y + 0.34, 0.36), V(e * w, Y + 0.32, -0.16), 0.028, D));
    o.push(rod(V(-w, Y + 0.72, 0.42), V(w, Y + 0.72, 0.42), 0.024, S)); for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.52; o.push(block(0.47, 0.055, 0.44, x, Y - 0.03, 0.04, D)); for (const y of [0.16, 0.36]) o.push(block(0.47, 0.14, 0.035, x, Y + y, 0.35, D)); } return join(o);
  }
  // triple: the stem sweeps out in a J to a bail bent round the whole chair, corners rounded; steel slats behind, dark seat
  const w = 0.80, r = 0.30, T = Y + 1.16, z = 0.36; o.push(...tube([[0, 0, 0], [0.02, -0.5, 0.05], [-0.02, -0.82, 0.18], [-0.05, T + 0.06, z]], 0.036, S), rod(V(-0.18, T + 0.02, z), V(0.18, T + 0.02, z), 0.05, S));
  o.push(...tube([...arc(w - r, T - r, r, H, 0, z), [w, Y + 0.18, z], [w * 0.98, Y - 0.05, z - 0.1], [w * 0.96, Y - 0.06, -0.2]], 0.030, S), ...tube([...arc(-w + r, T - r, r, H, Math.PI, z), [-w, Y + 0.18, z], [-w * 0.98, Y - 0.05, z - 0.1], [-w * 0.96, Y - 0.06, -0.2]], 0.030, S), rod(V(-w + r, T, z), V(w - r, T, z), 0.030, S), rod(V(-w * 0.96, Y - 0.06, -0.2), V(w * 0.96, Y - 0.06, -0.2), 0.026, S));
  for (const e of [-1, 1]) o.push(rod(V(e * w, Y + 0.36, z), V(e * w * 0.97, Y + 0.34, -0.14), 0.026, S)); for (const y of [0.14, 0.28, 0.42]) o.push(block(w * 2 - 0.06, 0.09, 0.03, 0, Y + y, z, kind === 'Bailey' ? '#8f989d' : S)); o.push(block(w * 2 - 0.08, 0.06, 0.44, 0, Y - 0.03, 0.05, D)); return join(o);
}

// ---- a snowmobile, facing -z: tunnel and seat, cowl and screen, two skis, one wide track. Our own design, no maker's marks
export function sledShape() {
  const o = [], C = '#1d3f8f', K = '#1c1f23', W = '#e9edf2', S = '#8d959c';
  const side = (pts, w, hex, x = 0) => { const s = new THREE.Shape(); pts.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y)); return paint(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(w / 2 + x, 0, 0), hex); };
  o.push(side([[-0.35, 0.06], [-0.10, 0.02], [1.15, 0.02], [1.38, 0.14], [1.36, 0.30], [1.15, 0.36], [-0.30, 0.36]], 0.38, K)); // the track
  for (let i = 0; i < 13; i++) o.push(block(0.40, 0.035, 0.03, 0, 0.0, -0.10 + i * 0.105, '#33373c'));
  o.push(side([[-0.45, 0.30], [1.42, 0.38], [1.42, 0.44], [-0.45, 0.46]], 0.50, S), side([[-0.18, 0.46], [1.30, 0.44], [1.34, 0.62], [1.05, 0.70], [0.55, 0.70], [0.15, 0.78], [-0.12, 0.84]], 0.32, K)); // tunnel, seat
  for (const e of [-1, 1]) o.push(side([[-0.75, 0.24], [0.75, 0.24], [0.75, 0.28], [-0.75, 0.28]], 0.17, S, e * 0.33));
  o.push(side([[-1.42, 0.34], [-1.30, 0.26], [-0.40, 0.26], [-0.10, 0.50], [-0.16, 0.86], [-0.48, 0.98], [-0.95, 0.80], [-1.36, 0.52]], 0.62, C), side([[-1.30, 0.40], [-0.52, 0.52], [-0.44, 0.74], [-1.05, 0.62]], 0.66, W), side([[-1.44, 0.24], [-1.34, 0.20], [-0.40, 0.20], [-0.40, 0.27], [-1.32, 0.27], [-1.44, 0.34]], 0.52, K)); // cowl
  o.push(paint(new THREE.BoxGeometry(0.46, 0.34, 0.02).rotateX(0.75).translate(0, 1.06, -0.55), '#5a6c78'), block(0.34, 0.09, 0.05, 0, 0.62, -1.24, '#fff6d8'));
  o.push(rod(V(0, 0.80, -0.42), V(0, 1.04, -0.20), 0.03, K), rod(V(-0.38, 1.05, -0.12), V(0, 1.07, -0.22), 0.018, K), rod(V(0.38, 1.05, -0.12), V(0, 1.07, -0.22), 0.018, K));
  for (const e of [-0.47, 0.47]) { o.push(rod(V(Math.sign(e) * 0.2, 0.42, -0.85), V(e, 0.24, -0.98), 0.026, S), rod(V(Math.sign(e) * 0.2, 0.26, -0.75), V(e, 0.14, -0.98), 0.026, S), rod(V(e, 0.05, -1.0), V(e, 0.46, -0.94), 0.04, K), side([[-1.62, 0.18], [-1.52, 0.10], [-1.36, 0.02], [-0.50, 0.0], [-0.50, 0.03], [-1.34, 0.06], [-1.56, 0.20]], 0.15, C, e), ...tube([[e, 0.17, -1.55], [e, 0.22, -1.40], [e, 0.07, -1.18]], 0.014, K)); }
  o.push(rod(V(-0.22, 0.50, 1.40), V(0.22, 0.50, 1.40), 0.022, S), block(0.30, 0.06, 0.03, 0, 0.52, 1.36, '#c4281f')); return join(o);
}
