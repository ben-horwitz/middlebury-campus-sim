// ski.js: skiing at the Snow Bowl. It is a place of its own, a dozen miles from campus with no road between: you pick a
// lift and a run on the trail map, ride the chair up and ski down. No clock and no score.
//
// The mountain is data/<name>-bowl.json (tools/bake_bowl.py): USGS laser-scanned ground and trees, OpenStreetMap's lifts
// and trails. It is its own scene, loaded the first time you go and drawn instead of the campus.
// The football player skis, the panther snowboards on all fours. slide() is the physics. Trees, towers and buildings are solid.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, LIGHT, FOG, solidMaterial, paint } from './look.js';
import { buildSky, buildHorizon } from './sky.js';
import { buildTrees } from './trees.js';
import { createShadows } from './shadows.js';
import { createPanther } from './panther.js';
import { createRider, skiShape } from './rider.js';
import { LITE } from './quality.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), clamp = THREE.MathUtils.clamp, G = 9.81;
const join = list => mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
const rod = (a, b, r, hex, n = 8) => { const d = b.clone().sub(a), l = d.length(); return paint(new THREE.CylinderGeometry(r, r, l, n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(l))).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), hex); };
const block = (w, h, d, x, y, z, hex, turn = 0) => paint(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0).rotateY(turn).translate(x, y, z), hex);
const LEVEL = { novice: ['Easier', '#3f9d57'], easy: ['Easier', '#3f9d57'], intermediate: ['More difficult', '#2f6fc0'], advanced: ['Most difficult', '#15181c'], glade: ['Most difficult, in the trees', '#15181c'] };
const mark = d => `<svg viewBox="0 0 20 20" aria-hidden="true">${{ novice: '<circle cx="10" cy="10" r="7.500" fill="#3f9d57"/>', easy: '<circle cx="10" cy="10" r="7.500" fill="#3f9d57"/>', intermediate: '<path d="M3 3h14v14H3z" fill="#3b82d6"/>', advanced: '<path d="M10 1l9 9-9 9-9-9z" fill="#0c0f12"/>', glade: '<path d="M10 1l9 9-9 9-9-9z" fill="#0c0f12"/>' }[d]}</svg>`;

// ---- the ground: heights on a 6 m grid, read back smoothly (bicubic), so skis do not feel the grid
function makeGround(T) {
  const { x0, z0, d, n } = T, h = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0, a = 0; i < n; i++) { a += T.h[j * n + i]; h[j * n + i] = a / 10; }
  const at = (i, j) => h[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)], cub = (a, b, c, e, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - e + t * (3 * (b - c) + e - a)));
  const heightAt = (x, z) => { const u = (x - x0) / d, v = (z - z0) / d, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, r = k => cub(at(i - 1, k), at(i, k), at(i + 1, k), at(i + 2, k), s); return cub(r(j - 1), r(j), r(j + 1), r(j + 2), t); };
  return { h, n, d, x0, z0, W: (n - 1) * d, at, heightAt, slope: (x, z) => [(heightAt(x + 0.8, z) - heightAt(x - 0.8, z)) / 1.6, (heightAt(x, z + 0.8) - heightAt(x, z - 0.8)) / 1.6] };
}

function snowMaterial(open, patch, near) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uOpen: { value: open }, uPatch: { value: patch } }, defines: near ? { NEAR: 1 } : {},
    vertexShader: 'varying vec3 vWorld, vN; void main() { vWorld = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vWorld, vN; uniform sampler2D uOpen; uniform vec4 uPatch;
      void main() {
        vec2 p = vWorld.xz;
        #ifndef NEAR
          if (p.x > uPatch.x && p.x < uPatch.z && p.y > uPatch.y && p.y < uPatch.w) discard; // the finer mesh around you is there
        #endif
        vec3 n = normalize(vN); float dist = distance(cameraPosition, vWorld), close = 1.0 - smoothstep(8.0, 45.0, dist), mid = 1.0 - smoothstep(40.0, 260.0, dist);
        float o = smoothstep(0.25, 0.7, texture2D(uOpen, (p + 1140.0) / 2280.0).r);
        vec2 w = p * mat2(0.9, 0.43, -0.43, 0.9);                                                      // skied-in ruts and soft ridges, longer down the hill
        n = normalize(n + mid * 0.11 * vec3(vnoise(w * vec2(1.1, 0.35)) - 0.5, 0.0, vnoise(w * vec2(1.1, 0.35) + 60.0) - 0.5) + close * vec3(vnoise(p * 3.1) - 0.5, 0.0, vnoise(p * 3.1 + 40.0) - 0.5) * mix(0.16, 0.09, o) + close * 0.12 * vec3(vnoise(p * 14.0) - 0.5, 0.0, vnoise(p * 14.0 + 90.0) - 0.5));
        vec3 c = SNOW * (0.93 + 0.09 * fbm(p * 0.35));
        c = mix(c, vec3(0.42, 0.41, 0.41) * (0.75 + 0.5 * fbm(p / 9.0)), (1.0 - o) * smoothstep(120.0, 700.0, dist) * 0.62);        // woods from far off: brush and trunks among the snow
        c = shade(c, n, vWorld, mix(0.86, 1.0, o));
        vec2 s = floor(p * 42.0); vec3 v = normalize(cameraPosition - vWorld), q = fract(sin(vec3(dot(s, vec2(12.9, 78.2)), dot(s, vec2(39.3, 11.1)), dot(s, vec2(73.1, 52.2)))) * 43758.5) - 0.5;
        c += uSun * close * sunlight(vWorld, n) * smoothstep(0.996, 1.0, dot(normalize(n + q * 1.4), normalize(v + uSunDir))) * 0.5 * (1.0 - smoothstep(0.08, 0.30, length(fract(p * 42.0) - 0.5)));
        gl_FragColor = vec4(film(fog(c, vWorld)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

function buildGround(F, open) {
  const { n, d, x0, z0, h } = F, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), v = V(0, 0, 0), group = new THREE.Group(), patch = new THREE.Vector4(0, 0, 0, 0), wide = snowMaterial(open, patch, false);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 3; pos.set([x0 + i * d, h[j * n + i], z0 + j * d], k); v.set(F.at(i - 1, j) - F.at(i + 1, j), 2 * d, F.at(i, j - 1) - F.at(i, j + 1)).normalize(); nor.set([v.x, v.y, v.z], k); }
  const P = new THREE.BufferAttribute(pos, 3), N = new THREE.BufferAttribute(nor, 3), CUT = 48;
  for (let J = 0; J < n - 1; J += CUT) for (let I = 0; I < n - 1; I += CUT) {
    const ix = [], b = new THREE.Box3(); for (let j = J; j < Math.min(n - 1, J + CUT); j++) for (let i = I; i < Math.min(n - 1, I + CUT); i++) { const a = j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); b.expandByPoint(v.set(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2])); b.expandByPoint(v.set(pos[(a + n + 1) * 3], pos[(a + n + 1) * 3 + 1], pos[(a + n + 1) * 3 + 2])); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', N); g.setIndex(ix); g.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 8; group.add(new THREE.Mesh(g, wide));
  }
  // the finer mesh that follows you, melting into the wide one at its rim
  const M = LITE ? 88 : 120, S = 1.3, half = M * S / 2, fp = new Float32Array((M + 1) ** 2 * 3), fn = new Float32Array((M + 1) ** 2 * 3), ix = [], g = new THREE.BufferGeometry();
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const a = j * (M + 1) + i; ix.push(a, a + M + 1, a + 1, a + 1, a + M + 1, a + M + 2); }
  g.setAttribute('position', new THREE.BufferAttribute(fp, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(fn, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix);
  const fine = new THREE.Mesh(g, snowMaterial(open, patch, true)); fine.frustumCulled = false; group.add(fine); let cx = 1e9, cz = 1e9;
  const flat = (x, z) => { const u = clamp((x - x0) / d, 0, n - 1.001), w = clamp((z - z0) / d, 0, n - 1.001), i = Math.floor(u), j = Math.floor(w), s = u - i, t = w - j, a = F.at(i, j), b = F.at(i + 1, j), c = F.at(i, j + 1), e = F.at(i + 1, j + 1); return s + t < 1 ? a + (b - a) * s + (c - a) * t : e + (c - e) * (1 - s) + (b - e) * (1 - t); }; // exactly the wide mesh's triangles
  return { group, follow(x, z) {
    if (Math.hypot(x - cx, z - cz) < 14) return; cx = Math.round(x / S) * S; cz = Math.round(z / S) * S; const row = M + 1;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { const k = (j * row + i) * 3, X = cx + i * S - half, Z = cz + j * S - half, e = Math.min(i, j, M - i, M - j) / 9; fp[k] = X; fp[k + 2] = Z; let y = F.heightAt(X, Z); if (e < 1) y += (flat(X, Z) - y) * (1 - e); fp[k + 1] = y - (e === 0 ? 0.25 : 0); }
    for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { const k = (j * row + i) * 3, y = (a, b) => fp[(clamp(b, 1, M - 1) * row + clamp(a, 1, M - 1)) * 3 + 1]; v.set(y(i - 1, j) - y(i + 1, j), 2 * S, y(i, j - 1) - y(i, j + 1)).normalize(); fn[k] = v.x; fn[k + 1] = v.y; fn[k + 2] = v.z; }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true; patch.set(cx - half + S, cz - half + S, cx + half - S, cz + half - S);
  } };
}

// ---- a lift: a sagging loop of cable over towers, up on your right and down on your left, with its chairs
const HANG = 2.35, SIDE = 2.3;
function makeLift(L, F, solids) {
  const pts = []; for (let i = 0; i < L.p.length; i += 2) pts.push([L.p[i], L.p[i + 1]]);
  const [a, b] = [pts[0], pts[pts.length - 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], right = [-dir[1], dir[0]], parts = [], STEEL = '#7d858c', DARK = '#3b4045';
  if (L.k === 'carpet') { const N = 24, at = s => { const x = a[0] + dir[0] * s, z = a[1] + dir[1] * s; return V(x, F.heightAt(x, z) + 0.12, z); };
    for (let i = 0; i < N; i++) { const p = at(i / N * len), q = at((i + 1) / N * len), g = new THREE.BoxGeometry(0.75, 0.1, p.distanceTo(q) + 0.05); const m = new THREE.Matrix4().lookAt(p, q, UP); g.applyMatrix4(m).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2); parts.push(paint(g, i % 2 ? '#3a3d41' : '#44484d')); }
    return { ...L, len, dir, right, geo: join(parts), at: s => at(clamp(s, 0, len)), chairs: 0, speed: 2.4 }; }
  // towers where OpenStreetMap has them; the cable is raised until it clears the ground between them
  const T = pts.map(p => { const s = (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1], x = a[0] + dir[0] * s, z = a[1] + dir[1] * s; return { s, x, z, g: F.heightAt(x, z), h: 0 }; }).sort((p, q) => p.s - q.s); T.forEach((t, i) => { t.h = t.g + (i === 0 || i === T.length - 1 ? 3.15 : 8.2); });
  const cable = s => { let i = 0; while (i < T.length - 2 && s > T[i + 1].s) i++; const p = T[i], q = T[i + 1], w = q.s - p.s || 1, t = clamp((s - p.s) / w, 0, 1); return p.h + (q.h - p.h) * t - 4 * Math.min(2.2, w * 0.016) * t * (1 - t); };
  for (let pass = 0; pass < 14; pass++) for (let s = 14; s < len - 14; s += 5) { const need = F.heightAt(a[0] + dir[0] * s, a[1] + dir[1] * s) + 5.2 * Math.min(1, s / 45, (len - s) / 45) + 0.4 - cable(s); if (need > 0) { let i = 0; while (i < T.length - 2 && s > T[i + 1].s) i++; if (i > 0) T[i].h += need * 0.7; if (i + 1 < T.length - 1) T[i + 1].h += need * 0.7; } }
  const at = (s, side = SIDE) => { s = clamp(s, 0, len); return V(a[0] + dir[0] * s + right[0] * side, cable(s), a[1] + dir[1] * s + right[1] * side); }, turn = Math.atan2(-dir[0], -dir[1]);
  T.forEach((t, i) => {
    if (i && i < T.length - 1) { parts.push(rod(V(t.x, t.g - 1, t.z), V(t.x, t.h + 0.5, t.z), 0.34, STEEL, 14), rod(at(t.s, -SIDE - 0.5).setY(t.h + 0.45), at(t.s, SIDE + 0.5).setY(t.h + 0.45), 0.17, STEEL)); for (const e of [-SIDE, SIDE]) parts.push(block(0.22, 0.30, 2.4, t.x + right[0] * e, t.h + 0.02, t.z + right[1] * e, DARK, turn)); solids.push([t.x, t.z, 0.5]); }
    else { const back = i ? 2.4 : -2.4, x = t.x + dir[0] * back, z = t.z + dir[1] * back; parts.push(paint(new THREE.CylinderGeometry(SIDE, SIDE, 0.16, 28).translate(t.x, t.h, t.z), DARK), block(2.7, 1.25, 4.6, t.x, t.h + 0.25, t.z, '#25472f', turn), block(0.9, t.h - t.g + 1.3, 0.9, x, t.g - 1, z, STEEL, turn)); solids.push([x, z, 0.8]);
      const hx = t.x + right[0] * -7 + dir[0] * back, hz = t.z + right[1] * -7 + dir[1] * back, y = F.heightAt(hx, hz); parts.push(block(2.8, 3.6, 2.8, hx, y - 1.1, hz, '#6b4c34', turn), block(3.5, 0.28, 3.5, hx, y + 2.5, hz, '#e9edf2', turn)); solids.push([hx, hz, 1.9]); } // the attendant's hut
  });
  for (const e of [-SIDE, SIDE]) for (let i = 0; i + 1 < T.length; i++) { const w = T[i + 1].s - T[i].s, k = Math.max(2, Math.ceil(w / 14)); for (let j = 0; j < k; j++) parts.push(rod(at(T[i].s + w * j / k + 0.01, e), at(T[i].s + w * (j + 1) / k - 0.01, e), 0.03, DARK, 5)); }
  return { ...L, len, dir, right, turn, at, geo: join(parts), chairs: Math.floor(len / 24), speed: 9 };
}
function chairShape(seats) { // hangs from the cable at y = 0, facing -z (uphill)
  const w = seats * 0.52, o = [], S = '#5d656d', Y = -HANG; o.push(rod(V(0, 0.05, 0), V(0, -0.35, 0.32), 0.035, S), rod(V(0, -0.35, 0.32), V(0, Y + 0.95, 0.42), 0.035, S), rod(V(-w / 2, Y + 0.95, 0.42), V(w / 2, Y + 0.95, 0.42), 0.03, S));
  for (const e of [-w / 2, w / 2]) o.push(rod(V(e, Y + 0.95, 0.42), V(e, Y, 0.28), 0.026, S), rod(V(e, Y, 0.28), V(e, Y - 0.02, -0.22), 0.026, S), rod(V(e, Y + 0.32, 0.32), V(e, Y + 0.30, -0.18), 0.022, S));
  o.push(block(w, 0.06, 0.46, 0, Y - 0.02, 0.03, '#1e3f6b')); for (const y of [0.24, 0.44, 0.64]) o.push(block(w, 0.13, 0.04, 0, Y + y, 0.35, '#1e3f6b')); return join(o);
}

function house(r, F, solids) { // a gabled building on the footprint's best rectangle
  const p = []; for (let i = 0; i < r.length; i += 2) p.push([r[i], r[i + 1]]); let best = null;
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t), u = p.map(q => q[0] * c + q[1] * s), v = p.map(q => -q[0] * s + q[1] * c), o = { t, u0: Math.min(...u), u1: Math.max(...u), v0: Math.min(...v), v1: Math.max(...v) }; o.a = (o.u1 - o.u0) * (o.v1 - o.v0); if (!best || o.a < best.a) best = o; });
  const { t, u0, u1, v0, v1 } = best, c = Math.cos(t), s = Math.sin(t), mu = (u0 + u1) / 2, mv = (v0 + v1) / 2, x = mu * c - mv * s, z = mu * s + mv * c; let L = u1 - u0, W = v1 - v0, turn = -t; if (W > L) { [L, W] = [W, L]; turn += Math.PI / 2; }
  const y = Math.min(...p.map(q => F.heightAt(...q))), top = Math.max(...p.map(q => F.heightAt(...q))) - y + (best.a > 200 ? 5 : 2.8), rise = W * 0.30, o = [block(L, top + 1, W, 0, -1, 0, best.a > 200 ? '#7a5a40' : '#5f4a3a')];
  const gable = new THREE.Shape(); gable.moveTo(-W / 2, 0); gable.lineTo(W / 2, 0); gable.lineTo(0, rise); o.push(paint(new THREE.ExtrudeGeometry(gable, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2).rotateY(Math.PI / 2).translate(0, top, 0), '#7a5a40'));
  for (const e of [-1, 1]) o.push(paint(new THREE.BoxGeometry(L + 1, 0.35, Math.hypot(W / 2, rise) + 0.7).rotateX(e * Math.atan2(rise, W / 2)).translate(0, top + rise / 2 + 0.12, e * (W / 4 + 0.15)), '#e9edf2'));
  if (best.a > 60) for (const e of [-1, 1]) for (let i = 0, k = Math.floor(L / 3); i < k; i++) o.push(block(1.5, 1.4, 0.08, (i + 0.5) * L / k - L / 2, top - 2.1, e * (W / 2 + 0.03), '#33414c'));
  solids.push({ x, z, c: Math.cos(turn), s: Math.sin(turn), L: L / 2, W: W / 2 }); return join(o).rotateY(turn).translate(x, y, z);
}

// the panther's snowboard, in its own scale: waisted, both ends turned up, lying along z under four paws
function boardShape() {
  const L = 1.34, W = 0.335, g = new THREE.BoxGeometry(W, 0.016, L, 8, 1, 40), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getZ(i) / L, u = p.getX(i) / W, end = Math.max(0, Math.abs(t) - 0.38) / 0.12, round = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, Math.abs(t) - 0.36) / 0.142, 2))); p.setX(i, u * W * (0.86 + 0.8 * Math.min(0.175, t * t * 1.3)) * Math.max(0.12, round)); p.setY(i, p.getY(i) + 0.075 * end * end - 0.012); }
  g.computeVertexNormals(); const o = paint(g, '#14264c'), c = o.attributes.color, w = new THREE.Color('#e9edf2'); for (let i = 0; i < p.count; i++) if (Math.abs(Math.abs(p.getX(i)) - 0.055) < 0.03 || Math.abs(p.getZ(i)) > 0.55) c.setXYZ(i, w.r, w.g, w.b); // two pale stripes and tips
  return join([o.translate(0, 0, 0.03), ...[-0.33, 0.40].map(z => paint(new THREE.BoxGeometry(0.27, 0.01, 0.15).translate(0, 0.000, z), '#2a2d31'))]);
}

export async function createSki({ name, renderer, camera, player, onLeave }) {
  const res = await fetch(`data/${name}-bowl.json`); if (!res.ok) throw new Error('no mountain'); const D = await res.json(), F = makeGround(D.terrain), $ = id => document.getElementById(id);
  let plain = null; const heightAt = (x, z) => plain === null ? F.heightAt(x, z) : z * plain, slope = (x, z) => plain === null ? F.slope(x, z) : [0, plain]; // plain: the test bench's even slope
  const open = new THREE.DataTexture(Uint8Array.from(D.open, c => c * 28), 380, 380, THREE.RedFormat); open.magFilter = open.minFilter = THREE.LinearFilter; open.unpackAlignment = 1; open.needsUpdate = true;
  const scene = new THREE.Scene(), ground = buildGround(F, open), sky = buildSky(), far = buildHorizon(D.horizon, [F.x0, F.z0, F.x0 + F.W, F.z0 + F.W]), solids = [], inside = (x, z) => Math.abs(x) < 1130 && Math.abs(z) < 1130;
  const pts = []; for (let i = 0; i < D.sp.length; i++) pts.push([D.trees[i * 3], D.trees[i * 3 + 1], D.trees[i * 3 + 2], D.sp[i]]); const trees = buildTrees(pts, heightAt, renderer);
  const lifts = D.lifts.map(l => makeLift(l, F, solids)), mat = solidMaterial(0), built = join([...lifts.map(l => l.geo), ...D.houses.filter(h => inside(h.r[0], h.r[1])).map(h => house(h.r, F, solids))]); const still = new THREE.Mesh(built, mat);
  const chairs = lifts.map(l => { if (!l.chairs) return null; const m = new THREE.InstancedMesh(chairShape(l.seats), mat, l.chairs * 2); m.frustumCulled = false; return m; });
  const cells = new Map(), put = (x, z, r) => { const k = `${Math.floor(x / 8)},${Math.floor(z / 8)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push([x, z, r]); }; for (const [x, z, h] of pts) put(x, z, Math.min(0.5, 0.08 + h * 0.015)); for (const s of solids) if (Array.isArray(s)) put(...s); const boxes = solids.filter(s => !Array.isArray(s));

  // ---- the skier: whoever you are on campus, on skis
  const rig = new THREE.Group(), cat = createPanther(() => {}), pro = createRider(true); { const m = new THREE.Mesh(boardShape(), solidMaterial(0.4)); cat.rig.add(m); }
  rig.add(cat.rig, pro.rig); const TR = 700, tp = new Float32Array(TR * 8 * 3), tg = new THREE.BufferGeometry(); // the two grooves your skis leave
  { const ix = []; for (let i = 0; i < TR; i++) for (const o of [0, 2]) { const a = i * 8 + o, b = a + 4; ix.push(a, b, a + 1, a + 1, b, b + 1); } tg.setIndex(ix); tg.setAttribute('position', new THREE.BufferAttribute(tp, 3).setUsage(THREE.DynamicDrawUsage)); }
  const trail = new THREE.Mesh(tg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { ...U }, vertexShader: 'varying vec3 vWorld; void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${LIGHT} varying vec3 vWorld; void main() { gl_FragColor = vec4(vec3(0.36, 0.44, 0.56), 0.42 * (1.0 - smoothstep(30.0, 130.0, distance(vWorld, cameraPosition)))); }` })); trail.frustumCulled = false; tg.boundingSphere = new THREE.Sphere(V(0, 0, 0), 5000);
  const SPRAY = 160, sp = new Float32Array(SPRAY * 3).fill(-9999), sv = new Float32Array(SPRAY * 4), sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
  const spray = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U }, vertexShader: 'void main() { vec4 v = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = clamp(210.0 / -v.z, 1.0, 60.0); }', fragmentShader: 'void main() { float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), 0.32 * smoothstep(0.5, 0.1, r)); }' })); spray.frustumCulled = false; sg.boundingSphere = new THREE.Sphere(V(0, 0, 0), 5000); let sprayAt = 0;
  scene.add(sky.mesh, ground.group, far, trees.group, still, ...chairs.filter(Boolean), rig, trail, spray);
  const shadows = createShadows({ renderer, scene, player: rig, onPass: trees.forShadow, hide: [sky.mesh, ground.group, far, trail, spray] });

  // ---- the board: a trail map seen from the lodge, summit at the top
  const box = $('ski'); box.innerHTML = `<div id="s-board" class="sign" role="dialog" aria-label="Snow Bowl trail map"><div class="s-head"><b>Snow Bowl</b><button data-s="home">Back to campus</button></div><div class="s-body"><div id="s-map"></div><div id="s-pick"><h3>Pick a lift</h3><div id="s-lifts"></div><div id="s-second" hidden><h3>Pick a run down</h3><div id="s-runs"></div></div></div></div></div>
    <div id="s-hud" class="sign"><span id="s-name"></span><span id="s-speed"></span></div><p id="s-say" role="status"></p>
    <div id="s-foot"><button data-s="map">Trail map</button><button data-s="skip">Skip to the top</button><button data-s="again">Get me back on the trail</button></div><div id="s-pad"><button data-hold="brake">Slow</button><button data-hold="jump">Jump</button></div>`;
  const all = [...D.lifts.flatMap(l => l.p), ...D.runs.flatMap(r => r.p)], X = all.filter((_, i) => i % 2 === 0), Z = all.filter((_, i) => i % 2), x0 = Math.min(...X) - 40, x1 = Math.max(...X) + 40, z0 = Math.min(...Z) - 40, z1 = Math.max(...Z) + 40;
  const line = p => { let s = ''; for (let i = 0; i < p.length; i += 2) s += `${i ? 'L' : 'M'}${(x1 - p[i]).toFixed(0)} ${(z1 - p[i + 1]).toFixed(0)}`; return s; };
  $('s-map').innerHTML = `<svg viewBox="0 0 ${(x1 - x0).toFixed(0)} ${(z1 - z0).toFixed(0)}" role="img" aria-label="Trails and lifts"><rect width="100%" height="100%" fill="#dfe8ea"/>${D.runs.map((r, i) => `<path d="${line(r.p)}" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round"/>`).join('')}${D.runs.map((r, i) => `<path data-run="${i}" d="${line(r.p)}" fill="none" stroke="${LEVEL[r.d][1]}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${r.d === 'glade' ? '4 18' : 'none'}"/>`).join('')}<path id="s-way" fill="none" stroke="#f0a63c" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>${D.lifts.map((l, i) => `<path data-lift="${i}" d="${line(l.p)}" fill="none" stroke="#c23a2b" stroke-width="7"/>`).join('')}</svg>`;
  $('s-lifts').innerHTML = lifts.map((l, i) => `<button data-lift="${i}"><b>${l.n}</b><i>${Math.round((l.at(l.len).y - l.at(0).y) * 3.281 / 10) * 10} ft up</i></button>`).join('');
  let lift = -1, route = null, mode = 'board', back = 'board';
  const EASE = ['novice', 'easy', 'intermediate', 'advanced', 'glade'];
  function pickLift(i) {
    lift = i; for (const b of $('s-lifts').children) b.setAttribute('aria-pressed', String(+b.dataset.lift === i)); $('s-second').hidden = false; $('s-way').setAttribute('d', '');
    const list = D.routes.map((r, k) => ({ ...r, k, ...{ n: D.runs[r.run].n, d: D.runs[r.run].d } })).filter(r => r.lift === i).sort((a, b) => EASE.indexOf(a.d) - EASE.indexOf(b.d) || a.pre - b.pre);
    requestAnimationFrame(() => $('s-second').scrollIntoView({ block: 'nearest' }));
    $('s-runs').innerHTML = list.map(r => `<button data-route="${r.k}" title="${LEVEL[r.d][0]}">${mark(r.d)}<b>${r.n}</b><i>${(r.len / 1609).toFixed(1)} mi</i></button>`).join('');
  }
  const showWay = k => $('s-way').setAttribute('d', k === undefined ? '' : line(D.routes[k].p));
  box.addEventListener('pointerover', e => { const b = e.target.closest('[data-route]'); if (b) showWay(+b.dataset.route); });

  // ---- riding and skiing
  const pos = V(0, 0, 0), vel = V(0, 0, 0), cam = V(0, 0, 0), aim = V(0, 0, 0), nor = V(0, 1, 0), want = V(0, 0, 0), fwd = V(0, 0, 0), side = V(0, 0, 0), basis = new THREE.Matrix4(), q = new THREE.Quaternion();
  let yaw = 0, dyaw = 0, s = 0, clock = 0, air = false, near = 0, fall = 0, W = [], tuck = false, lean = 0, edge = 0, brake = 0, push = 0, ti = 0, lastT = null, rowT = null, sayT = 0, moved = 0; const keys = new Set(), hold = { brake: false, jump: false };
  const say = (t, sec = 4) => { $('s-say').textContent = t; sayT = sec; }, touch = () => document.body.classList.contains('touch');
  const setMode = m => { mode = m; box.className = m; player.state.stick.x = player.state.stick.y = 0; if (m === 'board') document.exitPointerLock?.(); };
  const steerSay = () => touch() ? 'Push the stick left and right to turn. Hold Slow to brake.' : 'Left and right to turn, down to slow, up to tuck.';
  function ride(k) {
    route = D.routes[k]; lift = route.lift; W = []; for (let i = 0; i < route.p.length; i += 2) W.push([route.p[i], route.p[i + 1]]); s = 0; near = 0; fall = 0; vel.set(0, 0, 0); air = false; lastT = rowT = null; tp.fill(0); tg.attributes.position.needsUpdate = true;
    const r = D.runs[route.run]; $('s-name').innerHTML = `${mark(r.d)}${r.n}`; $('s-speed').textContent = lifts[lift].n; player.look(Math.atan2(-lifts[lift].dir[0], -lifts[lift].dir[1]), 0); setMode('ride'); say(`Riding ${lifts[lift].n} up to ${r.n}.`); snap = true; shadows.refresh();
  }
  let snap = true, cross = 0; // cross: skis turned across the way they are going, to stop
  const toward = i => { const a = W[Math.min(i, W.length - 1)], b = W[Math.min(i + 3, W.length - 1)]; return a === b ? yaw : Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])); };
  function drop(i) { near = Math.min(i, W.length - 2); pos.set(W[near][0], 0, W[near][1]); pos.y = heightAt(pos.x, pos.z); vel.set(0, 0, 0); edge = brake = push = 0; yaw = toward(near); air = false; fall = 0; lastT = rowT = null; snap = true; }
  function unload() { drop(1); setMode('ski'); say(steerSay(), 7); shadows.refresh(); }
  const press = c => (keys.has(c) ? 1 : 0);
  function hit() { // solid things: slide along them, or tumble when hit fast
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [x, z, r] of cells.get(`${Math.floor(pos.x / 8) + i},${Math.floor(pos.z / 8) + j}`) || []) { const dx = pos.x - x, dz = pos.z - z, d = Math.hypot(dx, dz), m = r + 0.38; if (d < m && pos.y - heightAt(x, z) < 6) bump(dx / (d || 1), dz / (d || 1), m - d); }
    for (const b of boxes) { const dx = pos.x - b.x, dz = pos.z - b.z, u = dx * b.c - dz * b.s, v = dx * b.s + dz * b.c, eu = b.L + 0.5 - Math.abs(u), ev = b.W + 0.5 - Math.abs(v); if (eu > 0 && ev > 0) { const [nu, nv, e] = eu < ev ? [Math.sign(u) || 1, 0, eu] : [0, Math.sign(v) || 1, ev]; bump(nu * b.c + nv * b.s, -nu * b.s + nv * b.c, e); } }
  }
  function bump(nx, nz, e) { pos.x += nx * e; pos.z += nz * e; const v = vel.x * nx + vel.z * nz; if (v < 0) { const hard = -v > 5; vel.x -= v * nx * (hard ? 1.25 : 1); vel.z -= v * nz * (hard ? 1.25 : 1); if (hard && !fall) { vel.multiplyScalar(0.15); fall = 1.6; say('Oof. Shake it off.', 2.5); puff(60, 3); } } }
  function puff(n, k) { for (let i = 0; i < n; i++) { const o = sprayAt++ % SPRAY; sp.set([pos.x + (Math.random() - 0.5) * 0.7, pos.y + 0.08, pos.z + (Math.random() - 0.5) * 0.7], o * 3); sv.set([vel.x * 0.45 + (Math.random() - 0.5) * k, 0.6 + Math.random() * k * 0.7, vel.z * 0.45 + (Math.random() - 0.5) * k, 0.8], o * 4); } }
  // One step of real skiing, in SI units. Along the ground: gravity's pull down the slope, glide friction (0.04 of the load on
  // packed snow, more in deep), air drag (0.0041 v2 standing, 0.0015 v2 tucked: 80 kg, drag area 0.55 and 0.2 m2). Across the
  // skis: the edges hold up to a limit that grows as they tilt, and past it they skid and the skid eats speed. A turn is a
  // carve: no tighter than the sidecut allows (13 m skis, 8 m board, tighter as they tilt), nor than 0.9 g of lean can hold.
  function slide(dt) {
    const st = player.state.stick, board = player.state.who !== 'rider', turn = clamp(press('ArrowRight') + press('KeyD') - press('ArrowLeft') - press('KeyA') + st.x, -1, 1), braking = !!(press('ArrowDown') || press('KeyS') || hold.brake || st.y < -0.75), v = Math.hypot(vel.x, vel.z); tuck = !braking && !fall && (press('ArrowUp') || press('KeyW') || st.y > 0.8) && Math.abs(turn) < 0.4;
    fall = Math.max(0, fall - dt); edge += clamp((fall ? 0 : turn) - edge, -dt * 4.2, dt * 4.2); brake += clamp((braking ? 1 : 0) - brake, -dt * 5, dt * 5); // tipping onto the other edge takes about half a second
    const [gx, gz] = slope(pos.x, pos.z), cos2 = 1 / (1 + gx * gx + gz * gz), load = G * Math.sqrt(cos2) * clamp(1 + push / G, 0.15, 2.6), sc = board ? 8 : 13;
    const curve = edge * Math.min(1 / (sc * 0.62), 0.9 * load / Math.max(1, v * v)), pivot = edge * (1.5 / (1 + v * v / 12) + brake * 1.5); // slow, or skidding on purpose, the skis are steered round under you
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); side.set(Math.cos(yaw), 0, -Math.sin(yaw)); let a = vel.x * fwd.x + vel.z * fwd.z, b = vel.x * side.x + vel.z * side.z;
    const drift = v > 1 && !air ? -Math.atan2(b, Math.abs(a) + 0.01) * 1.6 * (1 - Math.abs(edge)) * (1 - brake) : 0; dyaw = air ? -edge * 1.2 : -(curve * Math.max(0, a) + pivot) + drift; if (fall) dyaw = 0; yaw += dyaw * dt; // flat skis swing back to where they are going
    if (!air) {
      vel.x -= gx * G * cos2 * dt; vel.z -= gz * G * cos2 * dt; fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); side.set(Math.cos(yaw), 0, -Math.sin(yaw)); a = vel.x * fwd.x + vel.z * fwd.z; b = vel.x * side.x + vel.z * side.z;
      const run = gx * fwd.x + gz * fwd.z, across = Math.abs(gx * side.x + gz * side.z), flat = 1 / Math.sqrt(1 + run * run), tilt = Math.min(1.2, Math.atan(v * v * Math.abs(curve) / G) + Math.atan(across)), hold2 = (0.45 + 0.95 * Math.sin(tilt)) * load * (fall ? 0.4 : 1);
      const skid = Math.min(Math.abs(b), hold2 * dt); b -= Math.sign(b) * skid; const slipping = Math.abs(b);
      const o = plain !== null ? 1 : D.open[clamp(Math.floor((pos.z + 1140) / 6), 0, 379) * 380 + clamp(Math.floor((pos.x + 1140) / 6), 0, 379)] / 9, v3 = a / flat, mu = 0.04 + (1 - o) * 0.07 + brake * 0.46 + Math.min(0.12, slipping * 0.03) + (fall ? 0.5 : 0);
      a -= Math.sign(a) * Math.min(Math.abs(a), (mu * load + (tuck ? 0.0015 : 0.0041) * v3 * v3) * flat * dt);
      if (!braking && !fall && a < (tuck ? 3.4 : 2.6) && run < 0.3) a += (1.5 + mu * load + Math.max(0, run) * G) * dt; // hardly moving: poles, or a pushing paw
      vel.x = fwd.x * a + side.x * b; vel.z = fwd.z * a + side.z * b; if ((slipping > 0.6 || brake > 0.4) && v > 2.5 && Math.random() < dt * 90) puff(1 + Math.round(brake * 2), 1.4 + v * 0.06);
      if (hold.jump && !fall) { vel.y += 2.7; air = true; pos.y += 0.02; } // a hop of about 40 cm
    } else { const k = 1 - 0.0041 * Math.hypot(v, vel.y) * dt; vel.multiplyScalar(k); }
    hold.jump = false; const h0 = heightAt(pos.x, pos.z); pos.x += vel.x * dt; pos.z += vel.z * dt; if (plain === null) { pos.x = clamp(pos.x, -1090, 1090); pos.z = clamp(pos.z, -1090, 1090); hit(); } const h = heightAt(pos.x, pos.z), climb = clamp((h - h0) / dt, -40, 40);
    if (air) {
      vel.y -= G * dt; pos.y += vel.y * dt; push = -G;
      if (pos.y <= h) { const [sx, sz] = slope(pos.x, pos.z), c = 1 / Math.sqrt(1 + sx * sx + sz * sz), into = (vel.y - vel.x * sx - vel.z * sz) * c; vel.x += into * sx * c; vel.z += into * sz * c; vel.y = climb; pos.y = h; air = false; push = 0; if (into < -2) puff(20, 2); if (into < -8.5 && !fall) { fall = 1.6; vel.multiplyScalar(0.3); say('Hard landing.', 2.5); } } // the slope takes the part of your speed that runs into it
    } else {
      const free = vel.y - G * dt; if (climb < free - 0.02 && pos.y + free * dt > h + 0.015 && v > 4) { vel.y = free; pos.y += free * dt; air = true; } else { push += (clamp((climb - vel.y) / dt, -12, 16) - push) * Math.min(1, dt * 9); vel.y = climb; pos.y = h; } // the ground drops away faster than you fall: you are flying
    }
    // where along the way down: only to know the trail's end and where to put you back
    for (let i = near, best = Math.hypot(W[near][0] - pos.x, W[near][1] - pos.z); i < Math.min(W.length, near + 14); i++) { const d = Math.hypot(W[i][0] - pos.x, W[i][1] - pos.z); if (d < best) { best = d; near = i; } }
    if (plain === null && lifts.some(l => Math.hypot(l.p[0] - pos.x, l.p[1] - pos.z) < 16) && near > W.length * 0.5) { setMode('board'); pickLift(lifts.reduce((b, l, i) => Math.hypot(l.p[0] - pos.x, l.p[1] - pos.z) < Math.hypot(lifts[b].p[0] - pos.x, lifts[b].p[1] - pos.z) ? i : b, 0)); }
    moved = v * dt; if (!air && (!lastT || Math.hypot(pos.x - lastT.x, pos.z - lastT.z) > 0.55)) { if (!lastT) lastT = pos.clone(); const hx = pos.x - lastT.x, hz = pos.z - lastT.z, l = Math.hypot(hx, hz) || 1, rx = -hz / l, rz = hx / l; lastT.copy(pos); const row = [];
      (player.state.who === 'rider' ? [-0.15, -0.06, 0.06, 0.15] : [-0.21, 0.0, 0.0, 0.21]).forEach((e, i) => { const x = pos.x + rx * e, z = pos.z + rz * e; row.push(x, heightAt(x, z) + 0.02, z); }); if (rowT) { const k = ti++ % TR * 24; tp.set(rowT, k); tp.set(row, k + 12); } rowT = row; tg.attributes.position.needsUpdate = true; } else if (air) lastT = rowT = null;
  }

  function frame(dt) {
    U.uTime.value += dt; clock += dt; if (sayT > 0 && (sayT -= dt) <= 0) $('s-say').textContent = ''; const who = player.state.who === 'rider' ? pro : cat; cat.rig.visible = who === cat; pro.rig.visible = who === pro; let speed = 0, sit = false;
    const L = lifts[Math.max(0, lift)];
    if (mode === 'ride') {
      const left = L.len - s; s += dt * L.speed * clamp(Math.min(s / 14 + 0.3, left / 14 + 0.3), 0.3, 1); if (s >= L.len - 0.5) unload();
      else { const c = L.at(s); if (L.chairs) { c.y -= HANG; sit = true; } pos.copy(c); if (sit) pos.y += who === pro ? -0.52 : 0.04; else pos.y += 0.05; yaw = L.turn ?? Math.atan2(-L.dir[0], -L.dir[1]); dyaw = 0; }
    }
    if (mode === 'ski') { const n = Math.max(1, Math.ceil(dt / 0.017)); for (let i = 0; i < n && mode === 'ski'; i++) slide(dt / n); speed = vel.length(); $('s-speed').textContent = `${Math.round(speed * 2.237)} mph`; }
    // the figure lies with the slope and leans into its turns
    const [gx, gz] = sit || air ? [0, 0] : slope(pos.x, pos.z); want.set(-gx, 1, -gz).normalize(); nor.lerp(want, snap ? 1 : Math.min(1, dt * 12)).normalize(); lean += (clamp(Math.atan(dyaw * speed / G), -0.75, 0.75) * (air ? 0 : 1) - lean) * Math.min(1, dt * 9); const stop = mode === 'ski' ? brake * Math.min(1, Math.max(0, speed - 3.5) / 4) : 0; cross += ((stop ? (edge < -0.1 ? 1 : edge > 0.1 ? -1 : Math.sign(cross) || 1) * stop * 1.1 : 0) - cross) * Math.min(1, dt * 7);
    const roll = who === cat ? lean * 0.62 : lean; fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); fwd.addScaledVector(nor, -fwd.dot(nor)).normalize(); side.crossVectors(fwd, nor); if (mode === 'ski') { want.copy(nor).addScaledVector(side, V(0, 1, 0).dot(side) * 0.8).normalize(); } else want.copy(nor); side.crossVectors(fwd, want).normalize(); basis.makeBasis(side, want, fwd.clone().negate()); rig.quaternion.setFromRotationMatrix(basis).multiply(q.setFromAxisAngle(V(0, 0, 1), roll)); if (Math.abs(cross) > 0.01) rig.quaternion.multiply(q.setFromAxisAngle(UP, cross)).multiply(q.setFromAxisAngle(V(0, 0, 1), -cross * 0.32)); if (fall) rig.quaternion.multiply(q.setFromAxisAngle(V(0, 0, 1), 1.35 * Math.min(1, fall * 2, (1.6 - fall) * 5)));
    rig.position.copy(pos); if (mode === 'ski') rig.position.addScaledVector(nor, Math.sin(Math.abs(roll) + Math.abs(cross) * 0.3 + Math.acos(clamp(nor.dot(want), -1, 1)) * 0.8) * (who === cat ? 0.19 : 0.10)); if (mode !== 'board') who.update(dt, { moved: 0, speed: who === pro ? speed : 0, air: false, yaw, dyaw, sink: 0, vy: 0, going: false, tuck, brake: brake > 0.3 && speed < 6, sit, crouch: (tuck ? 0.13 : speed > 1 ? 0.06 : 0.02) + Math.abs(lean) * 0.06 }); if (who === cat) cat.rig.position.y = 0.035;
    // chairs: up on the right, down on the left; yours is where you are
    const M = basis, one = V(1, 1, 1), qu = new THREE.Quaternion(); lifts.forEach((l, i) => { const m = chairs[i]; if (!m) return; const gap = l.len / l.chairs, off = i === lift && mode === 'ride' ? s % gap : clock * 5 % gap;
      for (let k = 0; k < l.chairs; k++) { const a = off + k * gap; m.setMatrixAt(k, M.compose(l.at(a), qu.setFromAxisAngle(UP, l.turn), one)); m.setMatrixAt(k + l.chairs, M.compose(l.at(l.len - a, -SIDE), qu.setFromAxisAngle(UP, l.turn + Math.PI), one)); } m.instanceMatrix.needsUpdate = true; });
    for (let i = 0; i < SPRAY; i++) if (sv[i * 4 + 3] > 0) { sv[i * 4 + 3] -= dt; sv[i * 4 + 1] -= 5 * dt; for (let k = 0; k < 3; k++) sp[i * 3 + k] += sv[i * 4 + k] * dt; if (sv[i * 4 + 3] <= 0) sp[i * 3 + 1] = -9999; } sg.attributes.position.needsUpdate = true;
    // camera
    if (mode === 'board') { const a = clock * 0.02 + 0.3; cam.set(-150 + Math.sin(a) * 60, 0, -1010); cam.y = heightAt(cam.x, cam.z) + 60; aim.set(-160, 170, 100); }
    else if (mode === 'ride') { const y = player.state.camYaw, p = player.state.camPitch ?? 0, d = 5.6; want.set(pos.x + Math.sin(y) * d * Math.cos(p), pos.y + 1.7 - Math.sin(p) * d, pos.z + Math.cos(y) * d * Math.cos(p)); want.x -= Math.cos(y) * 1.9; want.z += Math.sin(y) * 1.9; want.y = Math.max(want.y, heightAt(want.x, want.z) + 0.8); cam.lerp(want, snap ? 1 : Math.min(1, dt * 7)); aim.set(pos.x, pos.y + 1.2, pos.z); }
    else { const v = speed > 2 ? Math.atan2(-vel.x, -vel.z) : yaw, d = 5.0 + speed * 0.07, m = yaw + Math.atan2(Math.sin(v - yaw), Math.cos(v - yaw)) * 0.6; want.set(pos.x + Math.sin(m) * d, 0, pos.z + Math.cos(m) * d); want.y = Math.max(heightAt(want.x, want.z) + 1.5, pos.y + 2.3); cam.lerp(want, snap ? 1 : Math.min(1, dt * 6.5)); cam.y = Math.max(cam.y, heightAt(cam.x, cam.z) + 1.0); const f = V(-Math.sin(m), 0, -Math.cos(m)), e = 9 + speed * 0.5; aim.lerp(want.set(pos.x + f.x * e, (heightAt(pos.x + f.x * e, pos.z + f.z * e) + pos.y) / 2 + 1.0, pos.z + f.z * e), snap ? 1 : Math.min(1, dt * 7)); }
    snap = false; camera.position.copy(cam); camera.lookAt(aim); const fov = 55 + (mode === 'ski' ? Math.min(13, speed * 0.55) : 0); if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
    const fc = window.toolkit?.freeCam; if (fc) { camera.position.set(...fc.pos); camera.lookAt(...fc.at); }
    camera.updateMatrixWorld(); sky.update(camera.position); ground.follow(mode === 'board' ? camera.position.x : pos.x, mode === 'board' ? camera.position.z : pos.z); rig.visible = mode !== 'board'; want.copy(mode === 'board' ? aim.set(-240, 25, -720) : pos); shadows.update(want, rig.visible); trees.select(camera); renderer.render(scene, camera);
  }

  // a test bench: a plain slope of so many degrees falling toward -z, entered at v m/s (toolkit.ski.lab in the console)
  const lab = (deg, v = 0) => { plain = Math.tan(deg * Math.PI / 180); W = [[0, 0], [0, -1e7]]; near = 0; mode = 'ski'; pos.set(0, 0, 0); vel.set(0, -v * plain, -v); yaw = 0; edge = brake = push = fall = 0; air = false; }; lab.step = slide;
  const act = { home: () => api.stop(), map: () => { back = mode; setMode('board'); if (lift >= 0) pickLift(lift); }, skip: unload, again: () => { drop(near); say(steerSay()); } };
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.lift) pickLift(+b.dataset.lift); else if (b.dataset.route) ride(+b.dataset.route); else if (b.dataset.s) act[b.dataset.s](); $('view').focus({ preventScroll: true }); });
  for (const b of box.querySelectorAll('[data-hold]')) { b.addEventListener('pointerdown', e => { e.preventDefault(); hold[b.dataset.hold] = true; }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => { if (b.dataset.hold === 'brake') hold.brake = false; }); b.addEventListener('contextmenu', e => e.preventDefault()); }
  addEventListener('keydown', e => { if (!api.on || e.ctrlKey || e.metaKey) return; keys.add(e.code); if (e.code === 'Space' && !e.repeat) { e.preventDefault(); if (mode === 'ski') hold.jump = true; } if (e.code === 'KeyR' && mode === 'ski') act.again(); if (e.code === 'Escape' || e.code === 'KeyM') { if (mode !== 'board') act.map(); } });
  addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); hold.brake = false; });
  const api = {
    on: false, lab, frame, scene, D, lifts, pos, vel, heightAt, ride, unload, trunks: cells, get mode() { return mode; }, get s() { return s; }, set s(v) { s = v; }, get yaw() { return yaw; }, get near() { return near; }, get way() { return W; }, get fallen() { return fall > 0; }, get air() { return air; },
    start() { api.on = true; player.state.busy = true; box.hidden = false; document.body.classList.add('skiing'); snap = true; lift = -1; $('s-second').hidden = true; for (const b of $('s-lifts').children) b.setAttribute('aria-pressed', 'false'); showWay(); setMode('board'); shadows.refresh(); },
    stop() { if (!api.on) return; api.on = false; keys.clear(); setMode('board'); player.state.busy = false; box.hidden = true; document.body.classList.remove('skiing'); camera.fov = 55; camera.updateProjectionMatrix(); onLeave?.(); },
  };
  return api;
}
