// shops.js: the places to eat in town, each with a sign board, a hanging sign, a door and (where it has one) an awning.
// The list is data/<name>-style.json "shops": { n: sign text, at: [x, z] near the wall, out: [x, z] the way the front
// faces, w: board width, bg, fg, awn: awning colour, s: small second line, low: board height above the ground }.
// Names and addresses are OpenStreetMap's; boards are plain lettering of our own, no logos.
import * as THREE from 'three';
import { solidMaterial, paint } from './look.js';

const CW = 1024, RH = 128;
export function buildShops({ shops = [], heightAt, solids }) {
  const group = new THREE.Group(), blocks = []; if (!shops.length) return { group, blocks, placed: [] };
  const cv = document.createElement('canvas'); cv.width = CW; cv.height = THREE.MathUtils.ceilPowerOfTwo(shops.length * RH); const c = cv.getContext('2d'), H = cv.height, geos = [], signs = [], placed = [];
  const add = (g, hex, m) => { geos.push(paint(g.toNonIndexed(), hex).applyMatrix4(m)); };
  shops.forEach((s, i) => {
    const L = Math.hypot(...s.out), o = [s.out[0] / L, s.out[1] / L], u = [-o[1], o[0]]; let d = 5, x = 0, z = 0, y = 0, hit = false; // walk in from the street until the wall
    for (; d > -9 && !hit; d -= 0.04) { x = s.at[0] + o[0] * d; z = s.at[1] + o[1] * d; y = heightAt(x, z); hit = solids.hit(x, y + 1.6, z, 0.02); } if (!hit) return; x += o[0] * 0.05; z += o[1] * 0.05; y = s.y ?? heightAt(x + o[0] * 0.6, z + o[1] * 0.6); // y: where the walk is a bridge deck
    const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(-u[0], 0, -u[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(o[0], 0, o[1])).setPosition(x, y, z); // x along the wall, y up, z out of it
    const w = s.w || 4, up = s.low || 3.15, bh = w * 0.125 < 0.45 ? 0.5 : Math.min(0.75, w * 0.125), T = (g, a, b, e) => g.translate(a, b, e), Bx = (a, b, e) => new THREE.BoxGeometry(a, b, e);
    c.fillStyle = s.bg; c.fillRect(0, i * RH, CW, RH); c.strokeStyle = s.fg; c.lineWidth = 4; c.strokeRect(9, i * RH + 9, CW - 18, RH - 18); c.fillStyle = s.fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    const fit = (t, px, wt, y0) => { do c.font = `${wt} ${px}px "National Park", Georgia, serif`; while (c.measureText(t).width > CW - 70 && (px -= 3) > 16); c.fillText(t, CW / 2, i * RH + y0); }; fit(s.n, s.s ? 68 : 82, 750, s.s ? 50 : 67); if (s.s) fit(s.s, 30, 600, 97);
    add(T(Bx(w, bh, 0.10), 0, up, 0.05), s.bg, M);
    const face = (g, m) => { g = g.toNonIndexed(); const q = g.attributes.uv; for (let k = 0; k < q.count; k++) q.setY(k, 1 - (i + 1 - q.getY(k)) * RH / H); signs.push(g.applyMatrix4(m)); };
    face(T(new THREE.PlaneGeometry(w, bh), 0, up, 0.112), M);
    // a sign on a bracket, readable as you come along the walk
    const hx = w / 2 + 0.35, hy = up + 0.15; add(T(Bx(0.04, 0.04, 1.25), hx, hy + 0.32, 0.62), '#1c1d1f', M); add(T(Bx(0.06, 0.40, 1.10), hx, hy, 0.68), s.bg, M); for (const k of [1, -1]) face(T(new THREE.PlaneGeometry(1.06, 0.36).rotateY(k * Math.PI / 2), hx + k * 0.036, hy, 0.68), M);
    // the door: frame, glass, handle, step
    add(T(Bx(1.22, 2.38, 0.10), 0, 1.19, 0.05), s.trim || '#ece7da', M); add(T(Bx(0.98, 2.16, 0.12), 0, 1.10, 0.06), s.door || s.bg, M); add(T(Bx(0.70, 1.25, 0.13), 0, 1.38, 0.065), '#2b3a42', M); add(T(Bx(0.035, 0.32, 0.05), 0.38, 1.02, 0.15), '#c9b27a', M); add(T(Bx(1.7, 0.14, 0.9), 0, 0.03, 0.45), '#b9b7b0', M);
    if (s.awn) { const n = Math.max(6, Math.round(w / 0.42)), aw = w / n, g = up - bh / 2 - 0.06; for (let k = 0; k < n; k++) { const hue = k % 2 ? '#efe9da' : s.awn, a = -w / 2 + aw * (k + 0.5); add(T(Bx(aw, 0.03, 1.16).rotateX(0.42), a, g - 0.24, 0.55), hue, M); add(T(Bx(aw, 0.17, 0.02), a, g - 0.55, 1.08), hue, M); } }
    placed.push({ n: s.n, at: [x, z], out: o, y });
  });
  const join = l => { const n = l.reduce((t, g) => t + g.attributes.position.count, 0), out = new THREE.BufferGeometry(); for (const [k, d] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) { if (!l[0].attributes[k]) continue; const a = new Float32Array(n * d); let p = 0; for (const g of l) { a.set(g.attributes[k].array, p); p += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(a, d)); } return out; };
  if (!placed.length) return { group, placed };
  group.add(new THREE.Mesh(join(geos), solidMaterial(0.1)));
  // the lettering takes the same light as everything else: the solid material, with the board painted on by its texture
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; const m = solidMaterial(0.1); m.uniforms.uSign = { value: map }; m.vertexShader = m.vertexShader.replace('void main() {', 'varying vec2 vSign; void main() { vSign = uv;'); m.fragmentShader = `uniform sampler2D uSign; varying vec2 vSign;\n${m.fragmentShader}`.replace('shade(vCol,', 'shade(texture2D(uSign, vSign).rgb,');
  const faces = join(signs); faces.setAttribute('color', new THREE.BufferAttribute(new Float32Array(faces.attributes.position.count * 3).fill(1), 3)); group.add(new THREE.Mesh(faces, m)); group.traverse(o => { o.matrixAutoUpdate = false; });
  return { group, placed };
}
