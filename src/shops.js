// shops.js: the shop fronts in town. The list is data/<name>-style.json "shops", one run of wall each:
//   { a, b: the two ends of the wall as seen from the street (left, right), or at + out + w: a point near the wall, the way
//     it faces and a width; y: height of the walk (else the ground), top: height of the shop floor's front, bays: [...] }
// A bay is { w: share of the run, n: the sign's text, col: the painted timber, bg, fg, s: small second line,
//   door: 'l' | 'c' | 'r' | 0, awn: awning colour, stripe, oriel: a glazed bay that stands out, pier: stone pier at its left }.
// is: 'marquis' draws the cinema. The Marquis, its neighbours and the Battell Block follow photographs; the rest are the
// plain timber fronts of the same street with names and addresses from OpenStreetMap. Plain lettering of our own, no logos.
import * as THREE from 'three';
import { solidMaterial, paint } from './look.js';

const CW = 1024, RH = 128, GLASS = '#445763', STONE = '#8d8a83';
export function buildShops({ shops = [], heightAt, solids }) {
  const group = new THREE.Group(), blocks = []; if (!shops.length) return { group, blocks, placed: [] };
  const rows = shops.reduce((t, s) => t + (s.bays?.length || 1) + 1, 1), cv = document.createElement('canvas'); cv.width = CW; cv.height = THREE.MathUtils.ceilPowerOfTwo(rows * RH);
  const c = cv.getContext('2d'), H = cv.height, geos = [], signs = [], placed = []; let row = 0, M = null;
  const put = (g, hex) => geos.push(paint(g.index ? g.toNonIndexed() : g, hex).applyMatrix4(M));
  const box = (x0, x1, y0, y1, z0, z1, hex) => put(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), hex);
  const poly = (P, hex) => { // a flat convex face, corners anticlockwise as seen from outside
    const v = [], n = [], q = new THREE.Vector3(...P[1]).sub(new THREE.Vector3(...P[0])).cross(new THREE.Vector3(...P[2]).sub(new THREE.Vector3(...P[0]))).normalize(); for (let i = 1; i < P.length - 1; i++) for (const p of [P[0], P[i], P[i + 1]]) { v.push(...p); n.push(q.x, q.y, q.z); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(v.length / 3 * 2).fill(0), 2)); put(g, hex); };
  const text = (t, px, wt, x, y, max) => { do c.font = `${wt} ${px}px "National Park", Georgia, serif`; while (c.measureText(t).width > max && (px -= 3) > 16); c.fillText(t, x, y); };
  const letter = (b, frame) => { // paint one board, give back its row
    c.fillStyle = b.bg; c.fillRect(0, row * RH, CW, RH); if (frame) { c.strokeStyle = b.fg; c.lineWidth = 4; c.strokeRect(9, row * RH + 9, CW - 18, RH - 18); } c.fillStyle = b.fg; c.textAlign = 'center'; c.textBaseline = 'middle'; text(b.n, b.s ? 68 : 86, 750, CW / 2, row * RH + (b.s ? 50 : 67), CW - 70); if (b.s) text(b.s, 30, 600, CW / 2, row * RH + 97, CW - 70); return row++; };
  const face = (g, r, x0 = 0, x1 = 1) => { g = g.toNonIndexed(); const q = g.attributes.uv; for (let k = 0; k < q.count; k++) q.setXY(k, x0 + (x1 - x0) * q.getX(k), 1 - (r + 0.97 - 0.94 * q.getY(k)) * RH / H); signs.push(g.applyMatrix4(M)); };
  const board = (r, x, y, w, h, z) => face(new THREE.PlaneGeometry(w, h).translate(x, y, z), r);

  function awning(x0, x1, y, d, hex, stripe) { // cloth on a frame: a slope, a valance, closed ends
    const n = stripe ? Math.max(4, Math.round((x1 - x0) / 0.34)) : 1, w = (x1 - x0) / n, y0 = y - 0.95, v = 0.24; for (let k = 0; k < n; k++) { const h = stripe && k % 2 ? '#dfe6dc' : hex, a = x0 + w * k, b = a + w; poly([[a, y0, d], [b, y0, d], [b, y, 0.1], [a, y, 0.1]], h); poly([[b, y0 - 0.01, d], [a, y0 - 0.01, d], [a, y - 0.01, 0.1], [b, y - 0.01, 0.1]], hex); poly([[a, y0 - v, d], [b, y0 - v, d], [b, y0, d], [a, y0, d]], h); poly([[b, y0 - v, d - 0.01], [a, y0 - v, d - 0.01], [a, y0, d - 0.01], [b, y0, d - 0.01]], hex); }
    if (!stripe) { poly([[x0, y0, 0.1], [x0, y0, d], [x0, y, 0.1]], hex); poly([[x1, y0, d], [x1, y0, 0.1], [x1, y, 0.1]], hex); }
  }
  function door(x, hex, top, z = 0) { // glazed door under a transom light, and its step
    const T = Math.min(3.0, top); box(x - 0.62, x + 0.62, 0, T, z, z + 0.09, hex); box(x - 0.46, x + 0.46, 0.06, 2.12, z + 0.09, z + 0.12, hex); box(x - 0.31, x + 0.31, 0.72, 1.96, z + 0.12, z + 0.135, GLASS); if (T > 2.6) box(x - 0.46, x + 0.46, 2.24, T - 0.1, z + 0.09, z + 0.105, GLASS); box(x + 0.35, x + 0.385, 0.9, 1.22, z + 0.12, z + 0.18, '#c9b27a'); box(x - 0.8, x + 0.8, -0.5, 0.06, z, z + 0.75, '#aaa79f');
  }
  function window_(x0, x1, hex, y0, y1, z = 0) { // plate glass: panelled base, slim posts, a row of top lights
    const L = x1 - x0, n = Math.max(1, Math.round(L / 1.5)), p = 0.09, split = y1 - 0.62; box(x0, x1, y0, 0.62, z, z + 0.13, hex); for (let i = 0; i < n; i++) box(x0 + L * i / n + 0.14, x0 + L * (i + 1) / n - 0.14, 0.14, 0.5, z + 0.13, z + 0.15, hex);
    box(x0, x1, 0.62, y1, z, z + 0.04, hex); box(x0, x1, y1 - p, y1, z, z + 0.12, hex); box(x0, x1, 0.62, 0.71, z, z + 0.17, hex); box(x0, x1, split - 0.04, split + 0.04, z, z + 0.1, hex); for (let i = 0; i <= n; i++) { const x = x0 + (L - p) * i / n; box(x, x + p, 0.7, y1 - 0.05, z, z + 0.12, hex); if (i < n) { const a = x + p, b = x0 + (L - p) * (i + 1) / n; box(a, b, 0.71, split - 0.04, z + 0.04, z + 0.055, GLASS); box(a, b, split + 0.04, y1 - p, z + 0.04, z + 0.055, GLASS); } }
  }
  function oriel(x0, x1, hex, y1, r) { // the glazed bay that stands out over the walk, with a sheet-metal roof
    const D = 0.62, e = 0.5, P = [[x0, 0], [x0 + e, D], [x1 - e, D], [x1, 0]]; for (let i = 0; i < 3; i++) { const [a, z] = P[i], [b, w] = P[i + 1], L = Math.hypot(b - a, w - z), ux = (b - a) / L, uz = (w - z) / L, nx = -uz, nz = ux, q = (s, y, d) => [a + ux * s + nx * d, y, z + uz * s + nz * d], pane = (s0, s1, v0, v1, d, h) => poly([q(s0, v0, d), q(s1, v0, d), q(s1, v1, d), q(s0, v1, d)], h);
      pane(0, L, -0.5, y1, 0, hex); const n = i === 1 ? Math.max(1, Math.round(L / 1.3)) : 1; for (let k = 0; k < n; k++) { const s0 = L * k / n + 0.07, s1 = L * (k + 1) / n - 0.07; pane(s0, s1, 0.66, y1 - 0.72, 0.02, GLASS); pane(s0, s1, y1 - 0.62, y1 - 0.1, 0.02, r === undefined || i !== 1 ? GLASS : hex); } const R = [[x0, 0.1], [x0 + e, 0.1], [x1 - e, 0.1], [x1, 0.1]]; poly([[a, y1, z], [b, y1, w], [R[i + 1][0], y1 + 0.55, 0.02], [R[i][0], y1 + 0.55, 0.02]], '#4e635c'); }
    if (r !== undefined) board(r, (x0 + x1) / 2, y1 - 0.36, Math.min(1.9, x1 - x0 - 1.2), 0.3, D + 0.03);
  }
  function bay(b, x0, x1, top) {
    const hex = b.col, L = x1 - x0, r = b.n ? letter(b, 0) : undefined; if (b.pier) { box(x0 - 0.42, x0 + 0.42, -1.2, top, 0, 0.3, STONE); for (let v = 0.45; v < top - 0.2; v += 0.5) box(x0 - 0.42, x0 + 0.42, v, v + 0.03, 0.3, 0.303, '#66635d'); box(x0 - 0.47, x0 + 0.47, top - 0.28, top, 0, 0.35, '#c2beb4'); x0 += 0.42; } if (b.last) x1 -= 0.42;
    const f = b.oriel ? 0.4 : 0.55, g = top - f; box(x0, x1, g, top, 0, 0.16, b.fascia || hex); box(x0, x1, top, top + 0.1, 0, 0.26, b.fascia || hex);
    let a = x0, e = x1; const dw = 1.3; if (b.door) { const at = b.door === 'l' ? x0 + dw / 2 : b.door === 'r' ? x1 - dw / 2 : (x0 + x1) / 2; if (b.oriel || b.door !== 'c') { door(at, b.dcol || hex, g); if (b.door === 'l') a += dw; else e -= dw; } else { window_(x0, at - dw / 2, hex, -0.6, g); window_(at + dw / 2, x1, hex, -0.6, g); door(at, b.dcol || hex, g); a = e; } }
    if (e - a > 0.6) if (b.oriel) { box(a, e, -0.6, g, 0, 0.03, hex); oriel(a + 0.1, e - 0.1, hex, Math.min(g - 0.55, 2.75), r); } else window_(a, e, hex, -0.6, g);
    if (r !== undefined && !b.oriel) { if (b.awn) board(r, (x0 + x1) / 2, g - 0.95 - 0.12 + (b.low || 0), Math.min(L * 0.8, 3.2), 0.22, 1.335); else board(r, (x0 + x1) / 2, top - f / 2, Math.min(x1 - x0 - 0.1, f * 8), f - 0.06, 0.175); } if (b.awn) awning(x0 + 0.1, x1 - 0.1, g + 0.05, 1.32, b.awn, b.stripe);
  }
  function marquis(W) { // the cinema: brick below, stepped cream and blue panels above, the V-shaped sign and a thin steel canopy
    const cream = '#cfcbb4', blue = '#1b4aa0', deep = '#163a86', tan = '#e0c795', wood = '#a4602c', X = f => W * f; box(0, W, -1, 3.6, 0, 0.1, '#7d4334'); box(0, X(0.17), 3.6, 8.35, 0, 0.18, cream); box(X(0.75), W, 3.6, 8.95, 0, 0.18, cream); for (let v = 4.2; v < 8.6; v += 0.62) { if (v < 8.3) box(0, X(0.17), v, v + 0.025, 0.18, 0.186, '#9d9a88'); box(X(0.75), W, v, v + 0.025, 0.18, 0.186, '#9d9a88'); }
    box(X(0.17), X(0.75), 3.6, 9.0, 0, 0.3, deep); box(X(0.205), X(0.715), 3.6, 8.6, 0.3, 0.36, blue); box(X(0.235), X(0.38), 3.6, 7.6, 0.36, 0.42, tan); box(X(0.50), X(0.665), 3.6, 7.9, 0.36, 0.42, tan); box(X(0.47), X(0.585), 3.6, 5.9, 0.42, 0.47, '#ecd9ae');
    const t0 = X(0.32), t1 = X(0.56), b0 = X(0.415), b1 = X(0.465), y0 = 3.75, y1 = 9.5, z = 1.0; poly([[b0, y0, z], [b1, y0, z], [t1, y1, z], [t0, y1, z]], blue); poly([[b0, y0, 0.3], [b0, y0, z], [t0, y1, z], [t0, y1, 0.3]], deep); poly([[b1, y0, z], [b1, y0, 0.3], [t1, y1, 0.3], [t1, y1, z]], deep); poly([[t0, y1, z], [t1, y1, z], [t1, y1, 0.3], [t0, y1, 0.3]], deep); poly([[t1, y0, 0.3], [t0, y0, 0.3], [t0, y1, 0.3], [t1, y1, 0.3]], deep);
    const r = row++; c.fillStyle = blue; c.fillRect(0, r * RH, CW, RH); c.fillStyle = '#d9e2ee'; c.textAlign = 'center'; c.textBaseline = 'middle'; [...'MARQUIS'].forEach((l, i) => { text(l, 112, 800, 64 + i * 128, r * RH + 68, 120); face(new THREE.PlaneGeometry(0.62, 0.62).translate((b0 + b1) / 2, 8.75 - i * 0.7, z + 0.012), r, i / 8 + 0.004, (i + 1) / 8 - 0.004); });
    box(0, W, 3.45, 3.72, 0, 1.55, '#1d1e20'); for (const f of [0.08, 0.25, 0.42, 0.6, 0.78, 0.94]) { const x = X(f), a = [x, 4.9, 0.4], b = [x, 3.72, 1.45], w = 0.03; for (const k of [1, -1]) poly(k > 0 ? [[x - w, b[1], b[2]], [x + w, b[1], b[2]], [x + w, a[1], a[2]], [x - w, a[1], a[2]]] : [[x + w, b[1] - 0.05, b[2]], [x - w, b[1] - 0.05, b[2]], [x - w, a[1] - 0.05, a[2]], [x + w, a[1] - 0.05, a[2]]], '#1d1e20'); }
    box(X(0.29), X(0.66), 0, 3.4, 0.1, 0.18, wood); for (let i = 0; i < 4; i++) { const w = X(0.37) / 4, a = X(0.29) + w * i; box(a + 0.1, a + w - 0.1, 0.35, 2.15, 0.18, 0.2, GLASS); box(a + 0.1, a + w - 0.1, 2.4, 3.2, 0.18, 0.2, GLASS); box(a + w / 2 - 0.02, a + w / 2 + 0.02, 0.9, 1.3, 0.2, 0.27, '#c9b27a'); }
    for (const [f, w, hex] of [[0.09, 1.5, '#5d2a26'], [0.23, 0.8, '#b04a33'], [0.73, 0.9, '#8e3b2c'], [0.87, 1.3, '#d9b431']]) { const x = X(f); box(x - w / 2, x + w / 2, 0.8, 2.3, 0.1, 0.16, wood); box(x - w / 2 + 0.07, x + w / 2 - 0.07, 0.87, 2.23, 0.16, 0.175, hex); box(x - w / 2 + 0.16, x + w / 2 - 0.16, 1.0, 1.35, 0.175, 0.18, '#e9e3d3'); }
  }
  const wall = (x, z, o) => { for (let d = 5; d > -9; d -= 0.04) { const X = x + o[0] * d, Z = z + o[1] * d; if (solids.hit(X, heightAt(X, Z) + 1.6, Z, 0.02)) return d; } return null; };
  for (const s of shops) {
    let W, o, x, z; if (s.a) { const [ax, az] = s.a, [bx, bz] = s.b; W = Math.hypot(bx - ax, bz - az); const r = [(bx - ax) / W, (bz - az) / W]; o = [-r[1], r[0]]; x = ax + o[0] * 0.03; z = az + o[1] * 0.03; }
    else { const L = Math.hypot(...s.out); o = [s.out[0] / L, s.out[1] / L]; W = s.w || 4; const d = wall(...s.at, o); if (d === null) continue; const cx = s.at[0] + o[0] * (d + 0.05), cz = s.at[1] + o[1] * (d + 0.05); x = cx - o[1] * W / 2; z = cz + o[0] * W / 2; }
    const r = [o[1], -o[0]], top = s.top || 3.3, bays = s.bays || [s], sum = bays.reduce((t, b) => t + (b.share || 1), 0); let u = 0;
    if (s.a) { r[0] = (s.b[0] - s.a[0]) / W; r[1] = (s.b[1] - s.a[1]) / W; }
    const at = (u, y) => { M = new THREE.Matrix4().makeBasis(new THREE.Vector3(r[0], 0, r[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(o[0], 0, o[1])).setPosition(x + r[0] * u, y, z + r[1] * u); }, ground = u => s.y ?? heightAt(x + r[0] * u + o[0] * 0.7, z + r[1] * u + o[1] * 0.7);
    if (s.is === 'marquis') { at(0, ground(W / 2)); marquis(W); placed.push({ n: s.n, at: [x + r[0] * W / 2, z + r[1] * W / 2], out: o, y: ground(W / 2) }); continue; }
    if (s.is === 'board') { at(0, s.y); board(letter(s, 0), W / 2, 0, W, s.h || 0.8, s.z || 0.02); if (s.z) box(0, W, -(s.h || 0.8) / 2, (s.h || 0.8) / 2, s.z - 0.08, s.z - 0.01, s.bg); continue; }
    for (const [i, b] of bays.entries()) { const w = W * (b.share || 1) / sum, y = ground(u + w / 2); at(u, y); const flat = s.a && s.y === undefined ? top + (ground(W / 2) - y) : top; bay({ col: '#2d4a3e', bg: '#2d4a3e', fg: '#f4ecd8', ...b, last: s.piers && i === bays.length - 1 }, 0, w, Math.max(2.3, flat)); if (b.n) placed.push({ n: b.n, at: [x + r[0] * (u + w / 2), z + r[1] * (u + w / 2)], out: o, y }); u += w; if (s.piers && i === bays.length - 1) { box(w - 0.42, w + 0.0, -1.2, flat, 0, 0.3, STONE); } }
  }
  const join = l => { const n = l.reduce((t, g) => t + g.attributes.position.count, 0), out = new THREE.BufferGeometry(); for (const [k, d] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) { if (!l[0].attributes[k]) continue; const a = new Float32Array(n * d); let p = 0; for (const g of l) { a.set(g.attributes[k].array, p); p += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(a, d)); } return out; };
  if (!placed.length) return { group, placed };
  group.add(new THREE.Mesh(join(geos), solidMaterial(0.1)));
  // the lettering takes the same light as everything else: the solid material, with the board painted on by its texture
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; const m = solidMaterial(0.1); m.uniforms.uSign = { value: map }; m.vertexShader = m.vertexShader.replace('void main() {', 'varying vec2 vSign; void main() { vSign = uv;'); m.fragmentShader = `uniform sampler2D uSign; varying vec2 vSign;\n${m.fragmentShader}`.replace('shade(vCol,', 'shade(texture2D(uSign, vSign).rgb,');
  const faces = join(signs); faces.setAttribute('color', new THREE.BufferAttribute(new Float32Array(faces.attributes.position.count * 3).fill(1), 3)); group.add(new THREE.Mesh(faces, m)); group.traverse(o => { o.matrixAutoUpdate = false; });
  return { group, placed };
}
