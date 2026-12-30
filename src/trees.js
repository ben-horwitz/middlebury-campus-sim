// trees.js: every tree, by species, bare or in leaf.
//
// Shapes. Each species group (SPECIES) has one tree grown at load time. Points are scattered through its crown shape;
// each, nearest the trunk first, joins the closest limb already there by a curved branch, and limbs thicken with the
// number of twigs they carry. That gives an elm its vase, an oak its spread, a birch its airy column. Conifers grow
// whorls of drooping boughs. Leaves are cards cut from an atlas drawn here (maple, oval, oak, locust, pine, spruce,
// cedar, bare twigs), so you see sky and branches through a crown.
// Seasons. In fall each tree takes one of its species' colours, turning from the outside of the crown inward. In winter
// broadleaf cards switch to fine bare twigs, and snow settles on whatever faces up.
// Cost. Three levels of detail per species; the lists are re-sorted when the camera moves or turns (select()).
// Where they stand and what they are: tools/bake_lidar.py (place, height) and tools/bake_trees.py (species).
import * as THREE from 'three';
import { Q } from './quality.js';
import { U, LIGHT, FOG } from './look.js';
import { toPts, inside, rng } from './geom.js';

const CARD = { maple: 0, oval: 1, oak: 2, locust: 3, pine: 4, spruce: 5, cedar: 6, twig: 7 };
// H, R: height and crown radius the model is grown at; base: where the crown starts; wide(t): crown radius from its foot
// (0) to its top (1); rise: how steeply limbs climb; n: limbs, branches, twigs; card: leaf and size; wide0: true spread
const dome = (a, b) => t => Math.pow(Math.sin(Math.PI * Math.min(1, a + (1 - a) * t)), b);
export const SPECIES = {
  m: { name: 'sugar maple', H: 17, R: 5.6, base: 0.2, wide: dome(0.17, 0.62), rise: 0.55, n: [26, 100, 330], card: ['maple', 1.5], bark: '#6d665d', fall: ['#d8761c', '#e2932a', '#c9501b', '#dba236', '#b63c1a', '#e08420'] },
  r: { name: 'red maple', H: 14, R: 4.3, base: 0.2, wide: dome(0.16, 0.6), rise: 0.7, n: [24, 90, 290], card: ['maple', 1.4], bark: '#77716a', fall: ['#b2261b', '#c23a1d', '#9a1f22', '#cc5a22'] },
  n: { name: 'Norway maple', H: 14, R: 5.4, base: 0.18, wide: dome(0.22, 0.45), rise: 0.45, n: [26, 100, 340], card: ['maple', 1.6], bark: '#5e574f', fall: ['#c8ac34', '#9aa03a', '#d2b43a', '#7f8f38'] },
  o: { name: 'oak', H: 17, R: 7.2, base: 0.17, wide: dome(0.25, 0.42), rise: 0.22, n: [26, 100, 330], card: ['oak', 1.6], bark: '#5b534a', fall: ['#8c4a22', '#a05c2a', '#7c3a1e', '#a87838', '#7d7436'] },
  a: { name: 'ash', H: 17, R: 5.2, base: 0.26, wide: dome(0.14, 0.6), rise: 0.7, n: [22, 80, 260], card: ['locust', 1.5], bark: '#746c60', fall: ['#c69a38', '#8c5a50', '#b78836', '#a9a044'] },
  e: { name: 'elm', H: 21, R: 8.2, base: 0.26, wide: t => t < 0.72 ? 0.34 + 0.9 * t : Math.sqrt(Math.max(0, 1 - ((t - 0.72) / 0.28) ** 2)), rise: 1.15, n: [28, 110, 360], card: ['oval', 1.5], bark: '#665d52', fall: ['#c8a83a', '#a3a246', '#b8993a', '#8f9642'] },
  b: { name: 'birch', H: 13, R: 3.1, base: 0.16, wide: dome(0.2, 0.75), rise: 0.95, n: [26, 80, 230], card: ['oval', 1.05], bark: '#d9d4c8', stems: 3, fall: ['#dbb437', '#e2c049', '#c8a534'] },
  g: { name: 'locust', H: 15, R: 5.2, base: 0.32, wide: dome(0.26, 0.5), rise: 0.6, n: [18, 64, 210], card: ['locust', 1.5], bark: '#5d5146', fall: ['#d8bc44', '#c3b54a', '#a9aa4a'] },
  c: { name: 'crabapple', H: 6, R: 3.1, base: 0.2, wide: dome(0.28, 0.45), rise: 0.35, n: [22, 70, 210], card: ['oval', 0.85], bark: '#655c55', fall: ['#a5462b', '#b8702e', '#8c5a34', '#98883a'] },
  t: { name: 'linden', H: 16, R: 5.0, base: 0.16, wide: t => Math.pow(Math.sin(Math.PI * Math.min(1, 0.3 + 0.7 * t)), 0.7), rise: 0.6, n: [26, 100, 330], card: ['oval', 1.5], bark: '#6a635a', fall: ['#bf9f3a', '#8f9a45', '#a6a040', '#c9ab45'] },
  p: { name: 'white pine', H: 22, R: 4.6, base: 0.22, conifer: 'pine', wide: t => (0.86 + 0.14 * Math.sin(t * 23)) * Math.pow(1 - t, 0.5) * Math.min(1, 0.6 + t * 2) + 0.08, droop: -0.18, whorls: 22, per: 6, card: ['pine', 1.5], bark: '#5d5148', green: ['#4d6a3e', '#577243', '#466238'] },
  s: { name: 'spruce', H: 18, R: 3.7, base: 0.05, conifer: 'spruce', wide: t => 0.06 + 0.94 * Math.pow(1 - t, 0.9), droop: 0.32, whorls: 34, per: 7, card: ['spruce', 1.2], bark: '#5b5049', green: ['#38502f', '#3f5735', '#4b6350', '#334829'] },
  h: { name: 'cedar', H: 12, R: 2.4, base: 0.04, conifer: 'cedar', wide: t => 0.08 + 0.92 * Math.pow(1 - t, 0.65), droop: 0.12, whorls: 32, per: 7, card: ['cedar', 1.0], bark: '#6b5a4c', green: ['#47603a', '#3f5735', '#526a40'] },
  l: { name: 'larch', H: 18, R: 3.3, base: 0.1, conifer: 'larch', wide: t => 0.08 + 0.92 * Math.pow(1 - t, 0.85), droop: 0.08, whorls: 26, per: 6, card: ['pine', 1.1], bark: '#6a5b4c', fall: ['#cf9c34', '#c48b2a'] },
};
const NEAR = Q.near, MID = Q.mid;

// ---------------------------------------------------------------- the leaf atlas: 8 tiles, R = light and shade, G = 1 leaf / 0 wood, A = shape
function atlas(renderer) {
  const T = 512, cv = document.createElement('canvas'); cv.width = T * 4; cv.height = T * 2; const g = cv.getContext('2d'), r = rng(11);
  const leafCol = () => `rgb(${Math.round(135 + r() * 120)},255,0)`, wood = () => `rgb(${Math.round(120 + r() * 60)},0,0)`;
  const stick = (x, y, a, l, w) => { const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.strokeStyle = wood(); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + X) / 2 + (r() - 0.5) * l * 0.15, (y + Y) / 2 + (r() - 0.5) * l * 0.15, X, Y); g.stroke(); return [X, Y]; };
  const outline = pts => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill(); };
  const MAPLE = [[0, 0], [.22, -.1], [.62, -.02], [.42, -.24], [.98, -.42], [.56, -.5], [.66, -.74], [.3, -.62], [.2, -.86], [0, -1.15], [-.2, -.86], [-.3, -.62], [-.66, -.74], [-.56, -.5], [-.98, -.42], [-.42, -.24], [-.62, -.02], [-.22, -.1]];
  const OAK = [[0, 0], [.14, -.12], [.34, -.2], [.16, -.34], [.5, -.48], [.2, -.6], [.46, -.82], [.18, -.9], [.12, -1.2], [-.12, -1.2], [-.18, -.9], [-.46, -.82], [-.2, -.6], [-.5, -.48], [-.16, -.34], [-.34, -.2], [-.14, -.12]];
  const OVAL = [[0, 0], [.26, -.2], [.36, -.48], [.24, -.8], [0, -1.12], [-.24, -.8], [-.36, -.48], [-.26, -.2]];
  const leaf = (x, y, a, s, shape) => { const sq = 0.45 + r() * 0.55, c = Math.cos(a), k = Math.sin(a); g.fillStyle = leafCol(); outline(shape.map(([u, v]) => { u *= s * sq; v *= s; return [x + u * c - v * k, y + u * k + v * c]; })); };
  const tile = (i, f) => { g.save(); g.translate((i % 4) * T, (i >> 2) * T); g.beginPath(); g.rect(6, 6, T - 12, T - 12); g.clip(); f(); g.restore(); };
  const spray = (put, twigs, per) => { // a leafy branch end, growing up from the middle of the bottom edge
    const main = []; let x = T / 2, y = T - 8, a = -Math.PI / 2; for (let i = 0; i < 6; i++) { a += (r() - 0.5) * 0.25; [x, y] = stick(x, y, a, 62, 7 - i); main.push([x, y, a]); }
    for (let i = 0; i < twigs; i++) { const [px, py, pa] = main[Math.min(5, Math.floor(r() * 6))], s = i % 2 ? 1 : -1; let q = [px, py], b = pa + s * (0.45 + r() * 0.9); for (let k = 0; k < 3; k++) { b += (r() - 0.5) * 0.4; q = stick(...q, b, 30 + r() * 38, 2.2); for (let j = 0; j < per; j++) put(q[0] + (r() - 0.5) * 34, q[1] + (r() - 0.5) * 34, r() * 6.283); } }
  };
  tile(CARD.maple, () => spray((x, y, a) => leaf(x, y, a, 27 + r() * 13, MAPLE), 24, 3));
  tile(CARD.oval, () => spray((x, y, a) => leaf(x, y, a, 23 + r() * 11, OVAL), 26, 4));
  tile(CARD.oak, () => spray((x, y, a) => leaf(x, y, a, 34 + r() * 14, OAK), 24, 3));
  tile(CARD.locust, () => spray((x, y, a) => { const l = 62, c = Math.cos(a), k = Math.sin(a); for (let i = 0; i < 7; i++) for (const s of [-1, 1]) leaf(x + c * l * i / 7, y + k * l * i / 7, a + Math.PI / 2 + s * 1.1, 12 + r() * 4, OVAL); }, 18, 2));
  const needles = (x, y, a, n, l, spread, w) => { for (let i = 0; i < n; i++) { const b = a + (r() - 0.5) * spread; g.strokeStyle = leafCol(); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l * (0.7 + r() * 0.4), y + Math.sin(b) * l * (0.7 + r() * 0.4)); g.stroke(); } };
  const bough = (side, len, fn) => { let p = [T / 2, T - 8]; for (let i = 0; i < 15; i++) { const t = i / 15; p = stick(p[0], p[1], -Math.PI / 2 + (r() - 0.5) * 0.08, 31, 6 * (1 - t) + 1.5); for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * (side + r() * 0.25), l = len * (1 - t * 0.78) * (0.75 + r() * 0.35); const e = stick(p[0], p[1], a, l, 2.2); fn(p, e, a, l); } } };
  tile(CARD.pine, () => bough(0.75, 200, (p, e, a, l) => { for (let t = 0.3; t <= 1.01; t += 0.18) needles(p[0] + (e[0] - p[0]) * t, p[1] + (e[1] - p[1]) * t, a, 26, 44, 2.2, 1.9); }));
  tile(CARD.spruce, () => bough(0.95, 215, (p, e, a, l) => { for (let t = 0; t <= 1.01; t += 17 / l) needles(p[0] + (e[0] - p[0]) * t, p[1] + (e[1] - p[1]) * t, a, 8, 24, 2.3, 2.3); }));
  tile(CARD.cedar, () => bough(0.7, 170, (p, e, a, l) => { for (let t = 0; t <= 1.01; t += 11 / l) needles(p[0] + (e[0] - p[0]) * t, p[1] + (e[1] - p[1]) * t, a, 6, 25, 1.7, 5.5); }));
  tile(CARD.twig, () => { const shoot = (x, y, a, l, w, k) => { const n = Math.max(2, Math.round(l / 34)); for (let i = 0; i < n; i++) { a += (r() - 0.5) * 0.22; [x, y] = stick(x, y, a, l / n, w * (1 - i / n * 0.5)); if (k) shoot(x, y, a + (i % 2 ? 1 : -1) * (0.45 + r() * 0.35), l * (0.40 + r() * 0.22) * (1 - i / n * 0.45), w * 0.62, k - 1); } }; for (const s of [-0.34, 0.02, 0.36]) shoot(T / 2, T - 8, -Math.PI / 2 + s, 440 - Math.abs(s) * 150, 5, 2); });
  // leaves must not darken or thin out as the picture shrinks: spread the colour under the transparent parts
  const im = g.getImageData(0, 0, cv.width, cv.height), d = im.data, S = 32, W = cv.width; for (let y = 0; y < cv.height; y += S) for (let x = 0; x < W; x += S) { let R = 0, G = 0, n = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = ((y + j) * W + x + i) * 4; if (d[k + 3] > 128) { R += d[k]; G += d[k + 1]; n++; } } R = n ? R / n : 180; G = n ? G / n : 255; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = ((y + j) * W + x + i) * 4; if (d[k + 3] < 90) { d[k] = R; d[k + 1] = G; } } }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), W, cv.height); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- geometry
class Mesh { // wood: aLeaf.x < 0. Leaves: aLeaf = [how far out in the crown 0..1, a random number, atlas tile]
  constructor() { this.P = []; this.N = []; this.T = []; this.L = []; this.C = []; this.I = []; }
  vert(p, n, u, v, l, c) { this.P.push(...p); this.N.push(...n); this.T.push(u, v); this.L.push(...l); this.C.push(...c); return this.P.length / 3 - 1; }
  limb(a, b, ra, rb, k, col) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1; d.forEach((v, i) => { d[i] = v / L; });
    const e = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], x = norm(cross(e, d)), y = cross(d, x), o = this.P.length / 3;
    for (let i = 0; i <= k; i++) { const t = i / k * Math.PI * 2, n = [0, 1, 2].map(q => x[q] * Math.cos(t) + y[q] * Math.sin(t)); this.vert(a.map((v, q) => v + n[q] * ra), n, i / k, a[1], [-1, 0, 0], col); this.vert(b.map((v, q) => v + n[q] * rb), n, i / k, b[1], [-1, 0, 0], col); }
    for (let i = 0; i < k; i++) { const q = o + i * 2; this.I.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  }
  card(foot, dir, side, len, wid, n, leaf) { // stands on `foot`, growing along dir
    const o = this.P.length / 3, c = [1, 1, 1]; for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) this.vert([0, 1, 2].map(q => foot[q] + dir[q] * len * v + side[q] * wid * (u - 0.5)), n, u, 1 - v, leaf, c);
    this.I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  geometry() {
    const g = new THREE.InstancedBufferGeometry(); g.setIndex(this.I); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.T, 2)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(this.L, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); return g;
  }
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function broadleaf(s, seed) {
  const r = rng(seed), nodes = [], col = new THREE.Color(s.bark).toArray(), { H, R } = s, y0 = H * s.base, add = (p, up) => { nodes.push({ p, up, tips: 0, kids: 0 }); return nodes.length - 1; };
  for (let k = 0; k < (s.stems || 1); k++) { // the stem, or a clump of them, leaning a little and losing itself in the crown
    let up = -1, a = r() * 6.3, lean = s.stems ? 0.13 : 0.03, x = s.stems ? Math.cos(k * 2.1) * 0.18 : 0, z = s.stems ? Math.sin(k * 2.1) * 0.18 : 0; if (s.stems) a = k * 2.1;
    for (let y = -0.4; y < H * (s.rise > 1 ? 0.42 : 0.74); y += 0.55) { up = add([x, y, z], up); a += (r() - 0.5) * (s.stems ? 0.2 : 1.2); x += Math.cos(a) * lean; z += Math.sin(a) * lean; }
  }
  const point = out => { for (;;) { const t = r(), w = s.wide(t), a = r() * 6.283, q = Math.sqrt(out + (1 - out) * r()); if (r() < w + 0.15) return [Math.cos(a) * w * R * q, y0 + (H - y0) * (t * 0.985), Math.sin(a) * w * R * q]; } };
  const tiers = s.n.map((n, i) => { const seen = [], gap = R * [0.42, 0.2, 0.1][i]; for (let k = 0; k < n * 12 && seen.length < n; k++) { const p = point([0.35, 0.3, 0.45][i]); if (seen.every(q => dist(p, q) > gap)) seen.push(p); } return seen.sort((a, b) => Math.hypot(a[0], a[2]) - Math.hypot(b[0], b[2])); });
  const ends = [[], [], []];
  tiers.forEach((pts, tier) => { for (const p of pts) {
    let best = 0, cost = Infinity; // the closest limb, preferring one below so branches climb
    nodes.forEach((n, i) => { if (n.p[1] < y0 * 0.8 && n.p[1] < H * 0.12) return; const h = Math.hypot(p[0] - n.p[0], p[2] - n.p[2]), under = p[1] - n.p[1] - h * s.rise * (tier ? 0.45 : 1), c = Math.hypot(h, p[1] - n.p[1]) + Math.max(0, -under) * 1.5; if (c < cost) { cost = c; best = i; } });
    const a = nodes[best].p, L = dist(a, p), m = Math.max(1, Math.round(L / [0.85, 0.8, 0.9][tier])), bend = [a[0] + (p[0] - a[0]) * 0.55, a[1] + (p[1] - a[1]) * (s.rise > 1 ? 0.62 : 0.36), a[2] + (p[2] - a[2]) * 0.55]; let up = best;
    for (let i = 1; i <= m; i++) { const t = i / m, q = lerp(lerp(a, bend, t), lerp(bend, p, t), t); up = add(i < m ? q.map(v => v + (r() - 0.5) * 0.12 * L / m) : p, up); }
    nodes[up].tips++; ends[tier].push(up);
  } });
  for (let i = nodes.length - 1; i > 0; i--) if (nodes[i].up >= 0) nodes[nodes[i].up].tips += nodes[i].tips;
  const total = Math.max(...nodes.map(n => n.tips)), thick = H * 0.0165 * (s.stems ? 0.62 : 1); nodes.forEach(n => { n.r = Math.max(0.008, thick * Math.pow(Math.max(n.tips, 0.3) / total, 0.47)); });
  const build = (least, sides, tierList, size, count) => {
    const M = new Mesh(); nodes.forEach(n => { if (n.up < 0 || n.r < least) return; const u = nodes[n.up], flare = u.p[1] < 0.3 ? 1.35 : 1; M.limb(u.p, n.p, Math.min(u.r, n.r * 1.7) * flare, n.r, n.r > 0.1 ? sides : n.r > 0.03 ? Math.max(3, sides - 3) : 3, col); });
    const mid = [0, y0 + (H - y0) * 0.45, 0];
    for (const i of tierList.flatMap(t => ends[t])) for (let k = 0; k < count; k++) {
      const p = nodes[i].p, u = nodes[nodes[i].up].p, along = norm([p[0] - u[0], p[1] - u[1], p[2] - u[2]]), out = norm([p[0] - mid[0], (p[1] - mid[1]) * 0.8, p[2] - mid[2]]);
      const dir = norm(along.map((v, q) => v * 0.7 + out[q] * 0.5 + (r() - 0.5) * 1.3 + (q === 1 ? 0.12 : 0))), rnd = [r() - 0.5, r() - 0.5, r() - 0.5], side = norm(cross(dir, norm(rnd))), l = s.card[1] * size * (0.8 + r() * 0.45);
      const e = Math.min(1, Math.hypot(p[0] / R, (p[1] - mid[1]) / (H - y0) * 1.9, p[2] / R)); // 0 in the heart of the crown, 1 at its skin
      M.card(p.map((v, q) => v - dir[q] * l * 0.32), dir, side, l, l, norm(out.map((v, q) => v + rnd[q] * 0.7 + (q === 1 ? 0.25 : 0))), [e, r(), CARD[s.card[0]]]);
    }
    return M.geometry();
  };
  return [build(0, 8, [1, 2], 1, 2), build(0.028, 5, [0, 1], 1.75, 1), build(0.085, 4, [0], 3.1, 2)];
}

function conifer(s, seed) {
  const { H, R } = s, col = new THREE.Color(s.bark).toArray(), pine = s.conifer === 'pine';
  const build = (step, per, sides, twigs, fat) => {
    const r = rng(seed), M = new Mesh(), y0 = H * s.base, n = Math.round(s.whorls / step), gap = (H * 0.985 - H * s.base) / n, rad = y => H * 0.0125 * (1 - y / H * 0.93) + 0.01;
    for (let i = 0; i < 6; i++) M.limb([0, i ? H * i / 6 : -0.4, 0], [0, H * (i + 1) / 6 * 0.985, 0], rad(H * i / 6), rad(H * (i + 1) / 6), sides, col);
    for (let i = 0; i < n; i++) { const t = (i + r() * 0.5) / n, y = y0 + (H * 0.985 - y0) * t, a0 = r() * 6.3; for (let k = 0; k < per; k++) {
      const a = a0 + (k + (r() - 0.5) * 0.7) / per * 6.283, L = R * s.wide(t) * (pine ? 0.45 + r() * 0.75 : 0.75 + r() * 0.4), drop = s.droop * (1 - t * 1.25) + (r() - 0.5) * 0.12, dir = norm([Math.cos(a), -drop, Math.sin(a)]), side = norm(cross(dir, [0, 1, 0])), up = cross(side, dir), foot = [0, y, 0]; if (up[1] < 0) up.forEach((v, q) => { up[q] = -v; });
      const tip = foot.map((v, q) => v + dir[q] * L), leaf = e => [e, r(), CARD[s.card[0]]];
      if (twigs && L > 0.6) M.limb(foot, lerp(foot, tip, 0.85), Math.min(0.05, L * 0.013), 0.008, 3, col);
      const nrm = q => norm([dir[0] * 0.55 + up[0] * 0.7 + side[0] * q, 0.75, dir[2] * 0.55 + up[2] * 0.7 + side[2] * q]);
      if (pine && L > 1.4) { // tufts carried on the outer half of long bare limbs, tips turned up
        for (let j = 0; j < (twigs ? 4 : 2); j++) { const f = lerp(foot, tip, 0.34 + 0.18 * j * (twigs ? 1 : 1.7)), b = (j % 2 ? 0.7 : -0.7) * (0.6 + r() * 0.5), d2 = norm(dir.map((v, q) => v + side[q] * b + (q === 1 ? 0.28 : 0))), w = s.card[1] * 1.15 * fat; M.card(f, d2, norm(cross(d2, [0, 1, 0]).map((v, q) => v + (q === 1 ? (r() - 0.5) * 1.1 : 0))), w * 1.25, w, nrm(b), leaf(0.45 + 0.15 * j)); }
      } else if (twigs && L > 0.9) { // a flat bough, with smaller sprays hanging off both sides of it
        const roll = (r() - 0.5) * 0.5, sd = norm(side.map((v, q) => v * Math.cos(roll) + up[q] * Math.sin(roll))); M.card(foot.map((v, q) => v + dir[q] * L * 0.08), dir, sd, L * 0.98, L * 0.52, nrm(0), leaf(0.6));
        for (let j = 0; j < 5; j++) { const f = 0.22 + j * 0.16, h = j % 2 ? 1 : -1, d2 = norm(dir.map((v, q) => v * 0.9 + side[q] * h * (0.55 + r() * 0.5) + (q === 1 ? -0.1 - r() * 0.38 : 0))), tilt = (r() - 0.5) * 1.7, across = norm(cross(d2, [0, 1, 0])), over = cross(across, d2), w = L * (0.62 - 0.32 * f) * (0.85 + r() * 0.3);
          M.card(lerp(foot, tip, f), d2, norm(across.map((v, q) => v * Math.cos(tilt) + over[q] * Math.sin(tilt))), w, w * 0.62, nrm(h * 0.7), leaf(0.5 + 0.1 * j)); }
      } else for (const b of twigs ? [-0.75, 0.1, 0.8] : [-0.6, 0.6]) { const sd = norm(side.map((v, q) => v * Math.cos(b) + up[q] * Math.sin(b))); M.card(foot.map((v, q) => v + dir[q] * L * 0.06), dir, sd, L * 1.05, Math.max(0.6, gap * 1.9, L * 0.85 * fat), nrm(b), leaf(0.75)); }
    } }
    for (let k = 0; k < 2; k++) M.card([0, H * 0.9, 0], [0, 1, 0], [Math.cos(k * 1.57), 0, Math.sin(k * 1.57)], H * 0.12, H * 0.055, [0, 1, 0], [0.8, r(), CARD[s.card[0]]]);
    return M.geometry();
  };
  return [build(1, s.per, 8, true, 1), build(1.3, s.per - 1, 5, false, 1.35), build(3.4, 4, 4, false, 2.1)];
}

function material(map) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexColors: true, alphaToCoverage: true, uniforms: { ...U, uAtlas: { value: map } },
    vertexShader: /* glsl */`
      attribute vec3 aLeaf; attribute vec4 aPlace, aTone, aKind; uniform float uWinter, uTime;
      varying vec3 vWorld, vN, vBark, vTone; varying vec2 vUv, vCell; varying vec3 vLeaf; varying float vGreen, vFoot;
      void main() { // aPlace: x, y, z, turn. aTone: colour, how much is still green. aKind: width, height, 1 broadleaf / 0 evergreen, random
        float c = cos(aPlace.w), s = sin(aPlace.w); mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
        vec3 q = position * vec3(aKind.x, aKind.y, aKind.x); vWorld = aPlace.xyz + turn * q; vN = normalize(turn * (normal / vec3(aKind.x, aKind.y, aKind.x)));
        float w = aLeaf.x < 0.0 ? 0.0 : 1.0, g = uTime * 1.3 + vWorld.x * 0.12 + vWorld.z * 0.09;
        vWorld.xz += q.y * 0.0016 * vec2(sin(g), cos(g * 0.83)) + w * 0.035 * vec2(sin(uTime * 3.1 + aLeaf.y * 40.0 + vWorld.x), cos(uTime * 2.7 + aLeaf.y * 60.0));
        float bare = uWinter * aKind.z, tile = bare > 0.5 ? 7.0 : aLeaf.z; vCell = vec2(mod(tile, 4.0), floor(tile / 4.0)); vUv = uv; vBark = color; vTone = aTone.rgb; vGreen = aTone.a; vLeaf = vec3(aLeaf.x, aLeaf.y, bare); vFoot = q.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        if (bare * w > 0.5 && aLeaf.y < 0.34) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // winter crowns are thinner
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform sampler2D uAtlas; varying vec3 vWorld, vN, vBark, vTone; varying vec2 vUv, vCell; varying vec3 vLeaf; varying float vGreen, vFoot;
      void main() {
        vec3 n = normalize(vN), v = normalize(cameraPosition - vWorld); float a = 1.0;
        if (vLeaf.x < 0.0) { // bark: furrows up the stem
          if (uDepthPass > 0.5) { gl_FragColor = vec4(1.0); return; } if (vFoot > 2.2 && distance(cameraPosition, vWorld) < 5.0) discard; // twigs in front of the camera
          float f = vnoise(vec2(vUv.x * 22.0, vFoot * 2.3)) * 0.6 + vnoise(vec2(vUv.x * 47.0 + 9.0, vFoot * 7.0)) * 0.4, birch = step(0.5, vBark.r);
          vec3 c = vBark * mix(0.62 + 0.75 * f, 1.0 - 0.75 * smoothstep(0.62, 0.72, vnoise(vec2(vUv.x * 5.0, vFoot * 11.0))), birch);
          c = mix(c, SNOW, uWinter * smoothstep(0.30, 0.62, n.y + 0.35 * (f - 0.5)) * 0.95);
          c = mix(c, SNOW, uWinter * 0.8 * smoothstep(0.62, 0.8, vnoise(vec2(vFoot * 1.1, vUv.x * 3.0)) + 0.25 * dot(n.xz, normalize(vec2(-0.8, -0.5))))); // plastered on the windward side
          gl_FragColor = vec4(film(fog(shade(c, n, vWorld, 0.72), vWorld)), 1.0);
        } else {
          vec2 cell = clamp(vUv, 0.01, 0.99), at = (cell + vCell) / vec2(4.0, 2.0); vec4 t = texture2D(uAtlas, at);
          vec2 fw = fwidth(vUv * 512.0); float lod = max(0.0, log2(max(fw.x, fw.y))); a = t.a * (1.0 + lod * (vLeaf.z > 0.5 ? 0.10 : vCell.y > 0.5 ? 0.09 : 0.20));
          if (uDepthPass > 0.5) { if (a < mix(0.45, 0.3, vLeaf.z)) discard; gl_FragColor = vec4(1.0); return; }
          a = vLeaf.z > 0.5 ? min(1.0, a * 1.25) : step(0.45, a); a *= smoothstep(1.4, 5.2, distance(cameraPosition, vWorld)); if (a < 0.08) discard; // leaves right in front of the camera thin out
          float in0 = 1.0 - smoothstep(0.25, 0.95, vLeaf.x), leaf = t.g;
          vec3 green = vec3(0.115, 0.17, 0.045), tone = mix(vTone, vTone * vec3(1.05, 1.16, 0.9), fract(vLeaf.y * 7.0) - 0.3);
          vec3 c = mix(tone, green, vGreen * smoothstep(0.15, 0.85, in0 + (vLeaf.y - 0.5) * 0.7)) * (0.30 + 0.66 * t.r) * (0.80 + 0.36 * vLeaf.y); c = mix(vec3(luma(c)), c, 0.86);
          vec3 wood = mix(vec3(0.150, 0.128, 0.113), vec3(0.115, 0.100, 0.092), vLeaf.y) * (0.45 + 0.9 * t.r); c = mix(wood, c, leaf);
          if (uWinter > 0.5) { // snow lies on boughs and along the tops of twigs
            float lie = mix(smoothstep(0.46, 0.80, n.y * 0.62 + 0.50 * t.r - 0.20 + 0.3 * (vnoise(vWorld.xz * 2.1 + vWorld.y) - 0.5)), 0.16 * smoothstep(0.62, 0.70, t.r + 0.14 * (vLeaf.y - 0.5)), vLeaf.z); c = mix(c, SNOW, lie * 0.92);
          }
          float ao = mix(1.0, 0.45, in0) * mix(0.75, 1.0, smoothstep(-0.6, 0.6, n.y)), sun = sunlight(vWorld, n), facing = dot(n, uSunDir), wrap = max(0.0, facing * 0.72 + 0.28);
          float glow = mix(0.55, 0.12, max(uWinter, 0.0)) * leaf * (0.35 + 0.65 * pow(max(dot(-v, uSunDir), 0.0), 3.0)); // light through the leaves
          vec3 lit = c * (uSun * sun * wrap + ambient(n, ao)) + c * sqrt(max(c, 0.0)) * uSun * sun * glow * 0.9;
          gl_FragColor = vec4(film(fog(lit, vWorld)), a);
        }
        #include <colorspace_fragment>
      }`,
  });
}

export function placeTrees(data, buildings, ground) { // [x, z, height, species letter]
  const clear = [...(data.solar || []).flatMap((v, i, a) => i % 3 ? [] : [[v, a[i + 1], 6.5]]), ...(data.courts || []).filter(c => !c.bare).map(c => [...c.at, 21]), ...(data.clear || [])];
  for (const b of data.bridges || []) for (let i = 0; i + 1 < b.line.length; i++) { const p = b.line[i], q = b.line[i + 1], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4); for (let k = 0; k <= n; k++) clear.push([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n, b.r + 1.5]); }
  const wallAt = (x, z) => { let best = 99; const seen = new Set(); for (const dx of [-7, 0, 7]) for (const dz of [-7, 0, 7]) for (const b of buildings.grid.at(x + dx, z + dz)) { if (seen.has(b)) continue; seen.add(b); const r = b.rings[0]; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], ex = q[0] - p[0], ez = q[1] - p[1], t = Math.min(1, Math.max(0, ((x - p[0]) * ex + (z - p[1]) * ez) / (ex * ex + ez * ez || 1))); best = Math.min(best, Math.hypot(x - p[0] - ex * t, z - p[1] - ez * t)); } } return best; };
  const fit = (x, z, h, kind) => { // a crown stops at a wall: grow it smaller there, or not at all
    if (clear.some(c => Math.hypot(x - c[0], z - c[1]) < c[2])) return 0; const D = wallAt(x, z); if (D < 1.3) return 0; const room = D + 0.7; let k = h; while (k > h * 0.45 && spread(kind, k) > room) k *= 0.92; return spread(kind, k) > room + 0.6 ? 0 : k; };
  const r = rng(42), pts = [], L = data.lidar, solid = (x, z) => buildings.grid.at(x, z).some(b => inside(b.rings, x, z));
  if (L?.trees) { // the scan sees treetops; a trunk stands on the nearest clear ground under its crown, or there is none
    for (let i = 0, k = 0; i < L.trees.length; i += 4, k++) {
      const [x, z, h] = [L.trees[i], L.trees[i + 1], L.trees[i + 2]], kind = L.sp?.[k] || (L.trees[i + 3] ? 'p' : 'm'), far = Math.max(1.5, spread(kind, h)); let at = ground.blocked(x, z) ? null : [x, z];
      for (let d = 0.75; !at && d <= far; d += 0.75) for (let a = 0; a < 12; a++) { const px = x + Math.cos(a * 0.5236) * d, pz = z + Math.sin(a * 0.5236) * d; if (!ground.blocked(px, pz)) { at = [px, pz]; break; } }
      const g = at && fit(at[0], at[1], h, kind); if (g) pts.push([at[0], at[1], g, kind]);
    }
    return pts;
  }
  // a campus with no scan: mapped trees, then groves scattered through woods and parks
  const any = () => 'mmraoetbps'[Math.floor(r() * 10)];
  for (let i = 0; i < data.trees.length; i += 2) if (!solid(data.trees[i], data.trees[i + 1])) pts.push([data.trees[i], data.trees[i + 1], 8 + r() * 9, any()]);
  const scatter = (ring, step, keep) => { const xs = ring[0].map(p => p[0]), zs = ring[0].map(p => p[1]); for (let x = Math.min(...xs); x < Math.max(...xs); x += step) for (let z = Math.min(...zs); z < Math.max(...zs); z += step) { const px = x + r() * step, pz = z + r() * step; if (r() < keep && inside(ring, px, pz) && !ground.blocked(px, pz) && !solid(px, pz)) pts.push([px, pz, 8 + r() * 11, any()]); } };
  for (const a of data.areas) if (a.k === 'wood') scatter(a.rings.map(toPts), 6, 0.7); else if (a.k === 'park') scatter(a.rings.map(toPts), 13, 0.4);
  return pts;
}

// How wide a crown grows for a height, by species (a scan sees tree tops, not crown edges).
const spread = (k, h) => { const s = SPECIES[k]; return s.conifer ? Math.min(s.R * 1.35, s.R * (0.25 + 0.75 * h / s.H)) : Math.min(s.R * 1.25, s.R * (0.22 + 0.78 * h / s.H)); };

export function paintLitter(pts) { // fallen leaves under each broadleaf, thickest near the trunk, blown a little east
  return (ctx, X, Z, s) => { const r = rng(5); for (const [x, z, h, k] of pts) { const sp = SPECIES[k]; if (!sp.fall || h < 4) continue; const w = spread(k, h) * 1.25, c = sp.fall[Math.floor(r() * sp.fall.length)], g = ctx.createRadialGradient(X(x + 0.7), Z(z), 0, X(x + 0.7), Z(z), w * s);
    ctx.globalAlpha = 0.15; g.addColorStop(0, c); g.addColorStop(0.55, c); g.addColorStop(1, c + '00'); ctx.fillStyle = g; ctx.fillRect(X(x + 0.7 - w), Z(z - w), 2 * w * s, 2 * w * s); ctx.globalAlpha = 0.42;
    for (let i = 0; i < w * 16; i++) { const a = r() * 6.3, d = w * 1.15 * Math.pow(r(), 0.7), q = 0.8 + r() * 1.3; ctx.fillStyle = sp.fall[Math.floor(r() * sp.fall.length)]; ctx.fillRect(X(x + 0.7 + Math.cos(a) * d), Z(z + Math.sin(a) * d), q, q); } } ctx.globalAlpha = 1; };
}

const GREEN = new THREE.Color('#5d7034'); // some have not turned yet
export function buildTrees(pts, heightAt, renderer) {
  const mat = material(atlas(renderer)), group = new THREE.Group(), kinds = Object.keys(SPECIES), sets = {}, r = rng(9), c = new THREE.Color(); let models = 0;
  kinds.forEach((k, n) => {
    const s = SPECIES[k], list = pts.filter(p => p[3] === k); if (!list.length) return;
    const place = new Float32Array(list.length * 4), tone = new Float32Array(list.length * 4), kind = new Float32Array(list.length * 4), size = new Float32Array(list.length), cols = s.fall || s.green;
    list.forEach(([x, z, h], i) => {
      const w = spread(k, h) * (0.9 + r() * 0.2); size[i] = Math.max(h, w);
      place.set([x, heightAt(x, z), z, r() * 6.283], i * 4); c.set(cols[Math.floor(r() * cols.length)]).offsetHSL((r() - 0.5) * 0.025, -0.07, (r() - 0.5) * 0.05 - 0.02); if (s.fall && r() < 0.14) c.lerp(GREEN, 0.5 + 0.4 * r());
      const q = r(); tone.set([c.r, c.g, c.b, s.fall ? q * q * 0.95 : 0], i * 4); kind.set([w / s.R, h / s.H, s.fall ? 1 : 0, r()], i * 4);
    });
    const lods = (s.conifer ? conifer : broadleaf)(s, 100 + n).map(g => {
      const buf = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4).setUsage(THREE.DynamicDrawUsage)); ['aPlace', 'aTone', 'aKind'].forEach((a, i) => g.setAttribute(a, buf[i]));
      g.instanceCount = 0; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; group.add(m); return { g, m, buf, tris: g.index.count / 3 };
    });
    sets[k] = { n: list.length, src: [place, tone, kind], size, lods }; models++;
  });
  const seenAt = new THREE.Vector3(1e9, 0, 0), seenDir = new THREE.Vector3(), dir = new THREE.Vector3(); let stale = true, tris = 0;
  // choose each tree's level of detail; skip those behind the camera (all = true keeps them: they still cast shadows)
  function fill(eye, look, cone, all, reach) {
    tris = 0;
    for (const s of Object.values(sets)) {
      const count = [0, 0, 0], [place, tone, kind] = s.src;
      for (let i = 0; i < s.n; i++) {
        const o = i * 4, dx = place[o] - eye.x, dy = place[o + 1] + s.size[i] * 0.5 - eye.y, dz = place[o + 2] - eye.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), R = s.size[i];
        if (all ? d > reach + R : d > R * 1.5 + 4 && (dx * look.x + dy * look.y + dz * look.z) / d < cone - R / d) continue;
        const l = d < NEAR ? 0 : d < MID ? 1 : 2, L = s.lods[l], q = count[l]++ * 4;
        for (let b = 0; b < 3; b++) { const A = L.buf[b].array, S = s.src[b]; A[q] = S[o]; A[q + 1] = S[o + 1]; A[q + 2] = S[o + 2]; A[q + 3] = S[o + 3]; }
      }
      s.lods.forEach((L, l) => { L.g.instanceCount = count[l]; L.m.visible = count[l] > 0; if (count[l]) L.buf.forEach(b => { b.clearUpdateRanges(); b.addUpdateRange(0, count[l] * 4); b.needsUpdate = true; }); tris += count[l] * L.tris; });
    }
  }
  return {
    group, stats: { trees: pts.length, species: models, get triangles() { return Math.round(tris); } },
    forShadow(focus, reach) { fill(focus, dir, 0, true, reach); stale = true; },
    select(camera) {
      camera.getWorldDirection(dir); if (!stale && seenAt.distanceTo(camera.position) < 2.5 && seenDir.dot(dir) > 0.996) return;
      const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)); fill(camera.position, dir, Math.cos(Math.min(3, half + 0.14)), false); seenAt.copy(camera.position); seenDir.copy(dir); stale = false;
    },
  };
}
