// layer.js: everything on the ground that has a sharp edge: roads with their lines, concrete walks with their joints,
// crosswalks, courts, golf greens and bunkers, garden beds. All of it is one flat mesh, drawn from straight above into
// two pictures: one of the whole map, and one of the part you are looking at, redrawn as you move, at about 8 cm a pixel.
// The ground shader (terrain.js) reads them through layer(p).
//
// A pixel's alpha says what it is: 0 lawn (nothing here), 0.5 short grass or soil, 1 something hard. Colours are square
// roots of linear light, multiplied by alpha.
import * as THREE from 'three';
import { Q } from './quality.js';
import { toPts, closest } from './geom.js';

const C = { asphalt: '#6b6c6e', lot: '#747577', concrete: '#c9c6bf', kerb: '#b9b7b1', gravel: '#b3a993', dirt: '#8a7558', grass: '#5f6c36', brick: '#9a6a56', wood: '#8d7a62', yellow: '#c9971c', white: '#eeeeea',
  lip: '#46592a', first: '#5b7631', fairway: '#6d8d3b', tee: '#769843', green: '#7ea551', fringe: '#64873a', sand: '#e6dab9' };
const MAJOR = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified']), LINED = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
export const layerUniforms = { uFar: { value: null }, uClose: { value: null }, uWin: { value: new THREE.Vector4(0, 0, 1, 0) } };

// an outline moved outwards by d
export const grown = (r, d) => { const n = r.length, a = r.reduce((t, p, i) => { const q = r[(i + 1) % n]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1; return r.map((p, i) => { const b = r[(i + n - 1) % n], c = r[(i + 1) % n], x = c[0] - b[0], z = c[1] - b[1], l = Math.hypot(x, z) || 1; return [p[0] + a * z / l * d, p[1] - a * x / l * d]; }); };

export const soft = (r, n = 2) => { for (; n > 0; n--) r = r.flatMap((p, i) => { const q = r[(i + 1) % r.length]; return [[p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]]; }); return r; }; // no corners on a mown edge
export function buildLayer(data, field, renderer) {
  const P = [], K = [], A = [], col = new THREE.Color(); // position x, z; colour and alpha; along, across, half width, kind
  const tone = (hex, a = 1) => { col.set(hex); return [Math.sqrt(col.r), Math.sqrt(col.g), Math.sqrt(col.b), a]; };
  const tri = (a, b, c, k, u = NONE, v = NONE, w = NONE) => { P.push(a[0], a[1], b[0], b[1], c[0], c[1]); K.push(...k, ...k, ...k); A.push(...u, ...v, ...w); };
  function fill(rings, hex, alpha = 1, kind = 0, way = 0) { // way: the direction it is mown in
    const V = r => r.map(p => new THREE.Vector2(p[0], p[1])), outer = V(rings[0]), holes = rings.slice(1).map(V), all = [outer, ...holes].flat(), k = tone(hex, alpha), at = p => [p.x, p.y, way, kind];
    for (const f of THREE.ShapeUtils.triangulateShape(outer, holes)) tri(...f.map(i => [all[i].x, all[i].y]), k, ...f.map(i => at(all[i])));
  }
  // a line of a given width, `off` metres to its right, with joins that keep the width and round ends if asked
  function strip(pts, w, hex, { kind = 0, off = 0, round = true, alpha = 1 } = {}) {
    pts = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.02); const n = pts.length; if (n < 2) return; const k = tone(hex, alpha), h = w / 2;
    const dir = pts.slice(1).map((p, i) => { const l = Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]); return [(p[0] - pts[i][0]) / l, (p[1] - pts[i][1]) / l, l]; }); let s = 0;
    const side = (i, t) => { const a = dir[Math.max(0, i - 1)], b = dir[Math.min(n - 2, i)], mx = -a[1] - b[1], mz = a[0] + b[0], l = Math.hypot(mx, mz) || 1, q = Math.max(0.45, (mx * -b[1] + mz * b[0]) / l); return [pts[i][0] + mx / l * t / q, pts[i][1] + mz / l * t / q]; };
    for (let i = 0; i < n - 1; i++) {
      const a = side(i, off - h), b = side(i, off + h), c = side(i + 1, off + h), d = side(i + 1, off - h), e = s + dir[i][2], u0 = [s, -h, h, kind], u1 = [s, h, h, kind], v0 = [e, -h, h, kind], v1 = [e, h, h, kind];
      tri(a, b, c, k, u0, u1, v1); tri(a, c, d, k, u0, v1, v0); s = e;
    }
    if (round) for (const i of [0, n - 1]) { const o = side(i, off), z = [0.4, 0, h, kind]; for (let j = 0; j < 14; j++) { const t = j / 14 * 6.2832, q = (j + 1) / 14 * 6.2832; tri(o, [o[0] + Math.cos(t) * h, o[1] + Math.sin(t) * h], [o[0] + Math.cos(q) * h, o[1] + Math.sin(q) * h], k, z, z, z); } }
  }
  const line = (pts, w, hex, alpha = 1) => strip(pts, w, hex, { round: false, alpha }), frame = f => ({ fill, strip, line, at: (p, q) => [f.at[0] + f.u[0] * p - f.u[1] * q, f.at[1] + f.u[1] * p + f.u[0] * q] });

  // ---- golf: fairways, tees, greens with their fringe, sand
  const g = data.golf;
  if (g) {
    const way = r => { const x = r.reduce((s, p) => s + p[0], 0) / r.length, z = r.reduce((s, p) => s + p[1], 0) / r.length; let best = 1e18, a = 0; for (const h of g.holes) { const q = toPts(h.p); for (let i = 0; i + 1 < q.length; i++) { const d = closest(x, z, ...q[i], ...q[i + 1])[2]; if (d < best) { best = d; a = Math.atan2(q[i + 1][1] - q[i][1], q[i + 1][0] - q[i][0]); } } } return a; }; // stripes run the way the hole does
    for (const f of g.fairway) fill([grown(soft(toPts(f.r[0])), 3)], C.first, 0.5, 0);
    for (const f of g.green) fill([grown(soft(toPts(f.r[0])), 5)], C.first, 0.5, 0);
    for (const f of g.fairway) { const r = f.r.map(r => soft(toPts(r))); fill(r, C.fairway, 0.5, 4, way(r[0])); }
    for (const f of g.tee) { const r = toPts(f.r[0]); fill([grown(r, 1.6)], C.first, 0.5, 0); fill([r], C.tee, 0.5, 5, way(r)); }
    for (const f of g.green) { const r = soft(toPts(f.r[0])); fill([grown(r, 1.8)], C.fringe, 0.5, 0); fill([r], C.green, 0.5, 5, way(r) + 0.6); }
    for (const f of g.bunker) { const r = soft(toPts(f.r[0])); fill([grown(r, 0.55)], C.lip, 0.5, 0); fill([r], C.sand, 0.5, 6); fill([r, grown(r, -0.45).reverse()], '#c3b48e', 0.5, 6); }
  }
  for (const b of data.beds || []) fill([toPts(b.r)], b.c, b.hard ? 1 : 0.5, b.kind ?? 7);

  // ---- paved areas and courts
  for (const a of data.areas) if (a.k === 'paving') fill(a.rings.map(toPts), a.c || C.lot, 1, a.joint ? 8 : 0);
  for (const a of data.areas) if (a.field?.kind) { const f = a.field; if (/ball$/.test(f.kind) && f.home) diamond(f, toPts(a.rings[0]), { fill, line, strip }); else pitch(f, f.kind, frame(f)); }
  if (data.track) track(data.track, frame(data.track));
  for (const c of data.courts || []) court(c, frame(c));
  // ---- roads and walks. Drives go under the walks that cross them; streets go over the walks that end at them
  const roads = data.paths.filter(p => p.k === 'road').map(p => ({ ...p, q: toPts(p.p) })), walks = data.paths.filter(p => p.k !== 'road' && !(p.b && p.k === 'path' && (data.bridges || []).some(b => b.kind === 'foot' && Math.hypot(p.p[0] - b.line[2][0], p.p[1] - b.line[2][1]) < 3))).map(p => ({ ...p, q: toPts(p.p) })), streets = roads.filter(r => MAJOR.has(r.c)), paved = r => !r.s;
  for (const r of roads) if (!MAJOR.has(r.c)) strip(r.q, r.w, r.s ? C[r.s] : C.asphalt, { kind: r.s ? 7 : 2, alpha: r.s === 'grass' ? 0.5 : 1 });
  for (const r of walks) if (r.s && !r.x) strip(r.q, r.w, C[r.s], { kind: 7, alpha: r.s === 'grass' || r.s === 'dirt' ? 0.5 : 1 });
  for (const r of walks) if (!r.s && !r.x) strip(r.q, r.w, C.concrete, { kind: 1 });
  for (const r of streets) if (paved(r)) strip(r.q, r.w + 0.34, C.kerb);
  for (const r of streets) strip(r.q, r.w, paved(r) ? C.asphalt : C[r.s], { kind: 2 });

  // ---- paint: yellow down the middle, white along the edges, none where another street joins
  const joints = new Map(); for (const r of streets) r.q.forEach((p, i) => { const k = `${p[0]},${p[1]}`, l = joints.get(k) || []; l.push([r, i === 0 || i === r.q.length - 1]); joints.set(k, l); });
  const meet = []; for (const [k, l] of joints) if (l.length > 2 || (l.length === 2 && l.some(e => !e[1]))) { const [x, z] = k.split(',').map(Number); meet.push([x, z, Math.max(...l.map(e => e[0].w)) * 0.5 + 2.5]); }
  const runs = (q, keep) => { const out = []; let cur = []; for (let i = 0; i + 1 < q.length; i++) { const a = q[i], b = q[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 1.5)); for (let k = i ? 1 : 0; k <= n; k++) { const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]; if (keep(p)) cur.push(p); else { if (cur.length > 2) out.push(cur); cur = []; } } } if (cur.length > 2) out.push(cur); return out; };
  const open = p => !meet.some(m => (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 < m[2] * m[2]);
  const zebra = [];
  for (const r of streets) {
    if (!paved(r) || !LINED.has(r.c)) continue;
    for (const q of runs(r.q, open)) {
      if (!r.one) for (const o of [-0.13, 0.13]) strip(q, 0.11, C.yellow, { off: o, round: false });
      if (r.w >= 8 || r.one) for (const o of [-1, 1]) strip(q, 0.11, r.one && o < 0 ? C.yellow : C.white, { off: o * (r.w / 2 - (r.one ? 0.45 : 0.9)), round: false });
    }
  }
  // crosswalks, only as far as the road goes
  for (const w of walks) if (w.x) {
    const on = p => roads.some(r => { for (let i = 0; i + 1 < r.q.length; i++) if (closest(p[0], p[1], ...r.q[i], ...r.q[i + 1])[2] < (r.w / 2 - 0.25) ** 2) return true; return false; });
    const all = runs(w.q, () => true)[0]; if (!all) { strip(w.q, w.w, C.concrete, { kind: 1 }); continue; }
    strip(w.q, w.w, C.concrete, { kind: 1 }); const fine = []; for (let i = 0; i + 1 < all.length; i++) for (let k = 0; k < 6; k++) fine.push([all[i][0] + (all[i + 1][0] - all[i][0]) * k / 6, all[i][1] + (all[i + 1][1] - all[i][1]) * k / 6]);
    let cur = []; const done = () => { if (cur.length > 4) { strip(cur, 3.4, C.asphalt, { round: false, kind: 2 }); if (w.m === 'lines') for (const o of [-1.25, 1.25]) strip(cur, 0.3, C.white, { off: o, round: false }); else strip(cur, 2.6, C.white, { round: false, kind: 3 }); zebra.push(cur[cur.length >> 1]); } cur = []; };
    for (const p of fine) if (on(p)) cur.push(p); else done(); done();
  }
  for (const s of data.stalls || []) { const [x, z, ux, uz, n, w, d] = s; for (let i = 0; i <= n; i++) { const a = [x + ux * w * i, z + uz * w * i]; line([a, [a[0] - uz * d, a[1] + ux * d]], 0.11, C.white); } } // parking spaces

  for (const [x0, z0, x1, z1, w] of data.hatch || []) { const q = Array.from({ length: 13 }, (_, i) => [x0 + (x1 - x0) * i / 12, z0 + (z1 - z0) * i / 12]); strip(q, w + 0.7, C.asphalt, { round: false, kind: 2 }); strip(q, w, C.white, { round: false, kind: 3 }); } // striped walkways across a lot

  // ---- the two pictures
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 2)); geo.setAttribute('aCol', new THREE.Float32BufferAttribute(K, 4)); geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(A, 4));
  const uRect = { value: new THREE.Vector4() }, mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { uRect },
    vertexShader: 'attribute vec4 aCol, aRoad; varying vec4 vCol, vRoad; varying vec2 vP; uniform vec4 uRect; void main() { vCol = aCol; vRoad = aRoad; vP = position.xy; gl_Position = vec4((position.xy - uRect.xy) / uRect.zw * 2.0 - 1.0, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec4 vCol, vRoad; varying vec2 vP;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float groove(float x, float every, float w, float px) { float d = abs(fract(x / every + 0.5) - 0.5) * every; return (1.0 - smoothstep(w, w + px, d)) * min(1.0, w * 2.5 / px); }
      void main() {
        vec3 c = vCol.rgb; float a = vCol.a, px = max(length(vec2(dFdx(vP.x), dFdy(vP.y))) * 0.7, 1e-4); int kind = int(vRoad.w + 0.5); float side = vRoad.z - abs(vRoad.y);
        if (kind == 1) { // concrete: poured in slabs, each a shade of its own, a tooled joint between them
          float slab = floor(vRoad.x / 1.55), wide = step(3.2, vRoad.z * 2.0); c *= 0.965 + 0.05 * hash(vec2(slab, floor(vRoad.z * 100.0)));
          c *= 1.0 - 0.34 * max(groove(vRoad.x, 1.55, 0.022, px), wide * groove(vRoad.y, 1.6, 0.022, px)); c *= 1.0 - 0.10 * (1.0 - smoothstep(0.03, 0.03 + px, side));
        } else if (kind == 2) { c *= 1.0 - 0.05 * smoothstep(0.35, 0.0, abs(abs(vRoad.y) - vRoad.z * 0.5) - 0.35); c *= 0.97 + 0.05 * hash(vec2(floor(vRoad.x / 23.0), vRoad.z)); // darker where the wheels run
        } else if (kind == 3) { if (fract(vRoad.x / 1.1) > 0.52) discard;                     // zebra bars
        } else if (kind == 4) { float s = cos(vRoad.z), t = sin(vRoad.z), q = fract((vP.y * s - vP.x * t) / 9.0), w = min(0.25, px / 9.0); c *= 0.955 + 0.085 * smoothstep(0.5 - w, 0.5 + w, q) * smoothstep(1.0, 1.0 - 2.0 * w, q) + 0.025 * step(0.5, fract((vP.x * s + vP.y * t) / 13.0)); // mown up and back, and lightly across
        } else if (kind == 5) { float s = cos(vRoad.z), t = sin(vRoad.z); c *= 0.97 + 0.035 * step(0.5, fract((vP.y * s - vP.x * t) / 2.4)) + 0.02 * step(0.5, fract((vP.x * s + vP.y * t) / 2.4)); // greens and tees: narrow, both ways
        } else if (kind == 6) { c *= 0.97 + 0.04 * sin((vP.x + 0.4 * sin(vP.y * 2.0)) * 14.0) * step(px, 0.2);   // raked sand
        } else if (kind == 9) { c *= 0.94 + 0.10 * hash(floor(vP * 26.0)) * step(px, 0.03) + 0.04 * hash(vec2(floor(vRoad.x), 3.0));      // rubber granules
        } else if (kind == 8) { c *= 1.0 - 0.30 * max(groove(vP.x * 0.985 + vP.y * 0.173, 1.5, 0.022, px), groove(vP.y * 0.985 - vP.x * 0.173, 1.5, 0.022, px)); } // paving slabs
        gl_FragColor = vec4(c * a, a);
      }`,
  }));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); mesh.frustumCulled = false; const scene = new THREE.Scene(), cam = new THREE.Camera(); scene.add(mesh);
  // lettering on the football field: end zones and yard numbers, painted from a small picture of it (plain lettering, no logo)
  const F = data.areas.find(a => a.field?.kind === 'football')?.field;
  if (F) {
    const Y = 0.9144, S = 24, cv = document.createElement('canvas'), g = cv.getContext('2d'), w = 50, l = 112; cv.width = w * S; cv.height = l * S; g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const put = (t, across, along, turn, h, wide) => { g.save(); g.translate((across + w / 2) * S, (along + l / 2) * S); g.rotate(turn); g.font = `800 ${h * S * 1.4}px "National Park", Georgia, serif`; g.scale(wide ? wide * S / g.measureText(t).width : 1, 1); g.fillText(t, 0, h * S * 0.06); g.restore(); };
    put('MIDDLEBURY', 0, -55 * Y, 0, 5.4, 43); put('PANTHERS', 0, 55 * Y, Math.PI, 5.4, 36);
    for (let y = -40; y <= 40; y += 10) for (const s of [-1, 1]) put(String(50 - Math.abs(y)).split('').join('\u200a '), s * 17.6, y * Y, s * -Math.PI / 2, 1.9);
    const map = new THREE.CanvasTexture(cv); map.anisotropy = 8; const c = (p, q) => [F.at[0] + F.u[0] * p - F.u[1] * q, F.at[1] + F.u[1] * p + F.u[0] * q], a = c(-l / 2, w / 2), b = c(-l / 2, -w / 2), d = c(l / 2, -w / 2), e = c(l / 2, w / 2), q = new THREE.BufferGeometry(); // u runs south: across runs west to east
    q.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...e, ...b, ...b, ...e, ...d], 2)); q.setAttribute('aUv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0], 2)); q.boundingSphere = geo.boundingSphere || new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.Mesh(q, new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { uRect, map: { value: map } }, vertexShader: 'attribute vec2 aUv; varying vec2 vUv; uniform vec4 uRect; void main() { vUv = aUv; gl_Position = vec4((position.xy - uRect.xy) / uRect.zw * 2.0 - 1.0, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).r < 0.5) discard; gl_FragColor = vec4(vec3(0.95) * 0.5, 0.5); }' })); m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  }
  const target = (w, h, samples) => new THREE.WebGLRenderTarget(w, h, { samples, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
  const big = Math.min(Q.ground, renderer.capabilities.maxTextureSize), k = big / Math.max(field.W, field.D), far = target(Math.round(field.W * k), Math.round(field.D * k), 0), near = target(Q.window, Q.window, 4), clear = new THREE.Color();
  function draw(rt, x, z, w, d) { const o = renderer.getRenderTarget(), a = renderer.getClearAlpha(); renderer.getClearColor(clear); uRect.value.set(x, z, w, d); renderer.setClearColor(0, 0); renderer.setRenderTarget(rt); renderer.clear(); const auto = renderer.shadowMap.autoUpdate; renderer.render(scene, cam); renderer.shadowMap.autoUpdate = auto; renderer.setRenderTarget(o); renderer.setClearColor(clear, a); }
  draw(far, field.x0, field.z0, field.W, field.D); layerUniforms.uFar.value = far.texture; layerUniforms.uClose.value = near.texture;
  let size = 0, cx = 1e9, cz = 1e9;
  return {
    triangles: P.length / 6, zebra, far,
    // keep the sharp picture over what the camera sees: right around you on foot, wider the higher you fly
    follow(camera, ground) {
      const up = Math.max(0, camera.position.y - ground), want = Math.min(1000, Math.max(Q.window / 12.5, up * 3.4)), e = camera.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, S = size && want < size * 1.15 && want > size * 0.6 ? size : want, t = S / Q.window * 8;
      const x = Math.round((camera.position.x - e[8] / l * S * 0.33) / t) * t, z = Math.round((camera.position.z - e[10] / l * S * 0.33) / t) * t;
      if (S === size && Math.hypot(x - cx, z - cz) < S * 0.07) return; size = S; cx = x; cz = z; layerUniforms.uWin.value.set(x - S / 2, z - S / 2, S, 1); draw(near, x - S / 2, z - S / 2, S, S);
    },
  };
}
const NONE = [0, 0, 0, 0];

// Find the courts and playing fields among the mapped pitches, before the lawn is painted: they are drawn here instead.
export function readFields(data) {
  data.courts ||= [];
  for (const a of data.areas) {
    if (a.k !== 'pitch') continue; const r = toPts(a.rings[0]), n = r.length, size = Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % n]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
    const L = i => Math.hypot(r[(i + 1) % n][0] - r[i][0], r[(i + 1) % n][1] - r[i][1]), k = r.map((_, i) => i).sort((i, j) => L(j) - L(i))[0], l = L(k), u = [(r[(k + 1) % n][0] - r[k][0]) / l, (r[(k + 1) % n][1] - r[k][1]) / l];
    const P = r.map(p => p[0] * u[0] + p[1] * u[1]), S = r.map(p => p[1] * u[0] - p[0] * u[1]), p0 = (Math.min(...P) + Math.max(...P)) / 2, s0 = (Math.min(...S) + Math.max(...S)) / 2, long = Math.max(...P) - Math.min(...P), wide = Math.max(...S) - Math.min(...S);
    a.field = { at: [u[0] * p0 - u[1] * s0, u[1] * p0 + u[0] * s0], u, long, wide, size }; for (const f of data.fields || []) if (Math.hypot(f.near[0] - a.field.at[0], f.near[1] - a.field.at[1]) < (f.within || 14)) Object.assign(a.field, f); // only fields the aerial shows marked get lines and goals: the rest is mown grass
    if (a.c && parseInt(a.c.slice(5), 16) > parseInt(a.c.slice(1, 3), 16) + 15 && size > 120 && size < 320 && n <= 6) { a.sharp = true; data.courts.push({ at: a.field.at, u, c: a.c, bare: true }); }
  }
}

// A tennis court: { at: [x, z], u: direction of its length, run: [length, width] of the surface around it, c, out }
function court(c, { fill, line, at }) {
  const box = (p, q) => [at(-p, -q), at(p, -q), at(p, q), at(-p, q)], L = 11.885, W = 5.485, S = 4.115, T = 6.4, w = '#f2f2ee';
  if (c.run) fill([box(c.run[0] / 2, c.run[1] / 2)], c.out); fill([box(L, W)], c.c);
  for (const s of [-1, 1]) { line([at(-L, W * s), at(L, W * s)], 0.09, w); line([at(-L, S * s), at(L, S * s)], 0.07, w); line([at(L * s, -W), at(L * s, W)], 0.12, w); line([at(T * s, -S), at(T * s, S)], 0.07, w); } line([at(-T, 0), at(T, 0)], 0.07, w);
}

// The running track: { at, u, half: half the straight, r: radius to the inside, lanes, lane, chute } in metres
function track(t, { fill, strip, line, at }) {
  const oval = R => { const p = []; for (const s of [1, -1]) for (let i = 0; i <= 40; i++) { const a = -Math.PI / 2 + Math.PI * i / 40; p.push(at(s * (t.half + Math.cos(a) * R), s * Math.sin(a) * R)); } return p; }, red = '#8f453c', white = '#f0efea', W = t.lanes * t.lane, loop = r => [...r, r[0]];
  fill([oval(t.r + W + 0.25), oval(t.r - 0.15)], red, 1, 9); const [e, q0, q1] = t.chute, c = [at(e, q0), at(-t.half * Math.sign(-e) * -1, q0), at(-t.half * Math.sign(-e) * -1, q1), at(e, q1)]; fill([c], red, 1, 9);
  strip(loop(oval(t.r - 0.12)), 0.14, '#d8d5cc', { round: false }); for (let i = 0; i <= t.lanes; i++) strip(loop(oval(t.r + i * t.lane)), 0.07, white, { round: false });
  for (let i = 0; i <= t.lanes; i++) line([at(e, t.r + i * t.lane), at(Math.sign(e) * t.half, t.r + i * t.lane)], 0.07, white);           // the sprint chute's lanes run on
  const S = Math.sign(e), num = (p, q, n) => { const G = ['010110010010111', '111001111100111', '111001011001111', '101101111001001', '111100111001111', '111100111101111', '111001010010010', '111101111101111'][n - 1]; for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (G[j * 3 + i] === '1') { const x = p + S * (j * 0.21 - 0.42), y = q + (1 - i) * 0.2 * S, b = (a, c) => at(x + a, y + c); fill([[b(-0.11, -0.105), b(0.11, -0.105), b(0.11, 0.105), b(-0.11, 0.105)]], white); } };
  const f = -S * t.half; line([at(f, t.r), at(f, t.r + W)], 0.12, white);                                                              // the finish, at the end of the straight
  for (const d of [100, 110]) { const p = f + S * d; if (Math.abs(p) < Math.abs(e)) line([at(p, t.r), at(p, t.r + W)], 0.07, white); }     // where the 100 m and the hurdles start
  for (let i = 0; i < t.lanes; i++) { const q = t.r + (i + 0.5) * t.lane; num(f + S * 1.3, q, i + 1); num(f + S * 98, q, i + 1); const o = i * t.lane * Math.PI, a = o * 2 / (t.r + (i + 0.3) * t.lane) / 2; for (const [k, m] of [[1, a], [0.5, a / 2]]) if (m > 0 && m < 3) { const A = (r, z) => at(f - S * Math.sin(z) * r, Math.cos(z) * r); line([A(t.r + i * t.lane, m), A(t.r + (i + 1) * t.lane, m)], 0.08, k === 1 ? white : '#e8c33a'); } } // staggered starts round the bend
  for (let k = 0; k < 9; k++) for (let i = 0; i < t.lanes; i++) line([at(f + S * (13.7 + k * 9.14), t.r + (i + 0.12) * t.lane), at(f + S * (13.7 + k * 9.14), t.r + (i + 0.26) * t.lane)], 0.12, '#e8c33a'); // hurdle marks
  for (const d of t.pads || []) fill([d.r.map(p => p)], d.sand ? '#dccfae' : red, 1, d.sand ? 6 : 9);
}

// Lines on grass and turf: football (yards), soccer, field hockey
// A ball diamond: { home, base: metres between bases, skin: true when the infield is all dirt, foul: length of the lines }.
// Second base lies straight along `dir` from home.
function diamond(f, ring, { fill, line, strip }) {
  const DIRT = '#5a4234', TURF = '#2f5540', W = '#f4f4f0', [hx, hz] = f.home, k = Math.SQRT1_2, P = (a, b) => [hx + (a - b) * k, hz + (a + b) * k], circle = (x, z, r, a = 0, b = 2 * Math.PI) => Array.from({ length: 41 }, (_, i) => { const t = a + (b - a) * i / 40; return [x + Math.cos(t) * r, z + Math.sin(t) * r]; }); // P: metres up the first-base line and the third-base line; the field opens south
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length, inner = ring.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz); return [x + (cx - x) / l * 4.6, z + (cz - z) / l * 4.6]; }), B = f.base;
  fill([ring], DIRT, 0.5); fill([inner], TURF, 0.5, 4); const R = f.reach, m = [hx, hz + f.mound], from = Math.atan2(P(R * 1.02, 0)[1] - m[1], P(R * 1.02, 0)[0] - m[0]);
  const arc = circle(m[0], m[1], R, 0, 2 * Math.PI).filter(([x, z]) => z - hz > Math.abs(x - hx) - 1.6); arc.sort((a, b) => Math.atan2(a[0] - hx, a[1] - hz) - Math.atan2(b[0] - hx, b[1] - hz)); fill([[P(-1.2, -1.2), ...arc]], DIRT, 0.5);
  if (!f.skin) { fill([[P(1.8, 1.8), P(B - 1.5, 1.8), P(B - 1.5, B - 1.5), P(1.8, B - 1.5)]], TURF, 0.5, 4); fill([circle(...m, 2.75)], DIRT, 0.5); }
  fill([circle(hx, hz, f.skin ? 2.6 : 3.9)], DIRT, 0.5); for (const e of [P(f.foul, 0), P(0, f.foul)]) line([[hx, hz], e], 0.12, W, 0.5);
  for (const b of [P(B - 0.2, 0.2), P(B, B), P(0.2, B - 0.2)]) fill([circle(...b, 0.32)], W, 0.5); fill([[[hx - 0.25, hz - 0.2], [hx + 0.25, hz - 0.2], [hx + 0.25, hz + 0.05], [hx, hz + 0.28], [hx - 0.25, hz + 0.05]]], W, 0.5); fill([[[m[0] - 0.4, m[1] - 0.09], [m[0] + 0.4, m[1] - 0.09], [m[0] + 0.4, m[1] + 0.09], [m[0] - 0.4, m[1] + 0.09]]], W, 0.5);
  for (const s of [-1, 1]) line([[hx + s * 0.4, hz - 0.95], [hx + s * 1.6, hz - 0.95], [hx + s * 1.6, hz + 0.95], [hx + s * 0.4, hz + 0.95], [hx + s * 0.4, hz - 0.95]], 0.08, W, 0.5); if (f.skin) line(circle(...m, 2.44), 0.08, W, 0.5);
}

function pitch(f, kind, { fill, line, at }) {
  const w = '#f4f4f0', box = (p, q) => [at(-p, -q), at(p, -q), at(p, q), at(-p, q), at(-p, -q)], arc = (p, q, r, a, b) => Array.from({ length: 33 }, (_, i) => { const t = a + (b - a) * i / 32; return at(p + Math.cos(t) * r, q + Math.sin(t) * r); });
  const put = (P, t) => line(P, t, w, 0.5);
  if (kind === 'football') {
    const Y = 0.9144, L = 60 * Y, W = 26.667 * Y; fill([box(60.4, 34.4).slice(0, 4)], '#8d8f90', 1, 9); fill([[at(-47, 32), at(44, 32), at(44, 39.6), at(-47, 39.6)]], '#8d8f90', 1, 9); fill([box(57.6, 32.6).slice(0, 4)], '#2a5f41', 0.5); fill([box(L + 1.5, W + 1.6).slice(0, 4)], '#1b2450', 0.5); fill([box(50 * Y, W).slice(0, 4)], '#2a5f41', 0.5); for (let k = -10; k < 10; k += 2) fill([[at(k * 5 * Y, -W), at((k + 1) * 5 * Y, -W), at((k + 1) * 5 * Y, W), at(k * 5 * Y, W)]], '#27583c', 0.5);
    for (const s of [-1, 1]) fill([[at(-30 * Y, s * W), at(30 * Y, s * W), at(30 * Y, s * (W + 1.7)), at(-30 * Y, s * (W + 1.7))]], w, 0.5); put(box(L, W), 0.3); for (let y = -50; y <= 50; y += 5) put([at(y * Y, -W), at(y * Y, W)], 0.12);
    for (let y = -49; y < 50; y++) if (y % 5) for (const q of [-W + 0.6, -6.1, 6.1, W - 0.6]) put([at(y * Y, q - 0.32), at(y * Y, q + 0.32)], 0.1);
    for (const s of [-1, 1]) { const e = [at(s * 50 * Y, -W), at(s * L, -W), at(s * L, W), at(s * 50 * Y, W)]; fill([e], '#1b2450', 0.5); put(box(L, W), 0.3); put([at(s * 50 * Y, -W), at(s * 50 * Y, W)], 0.2); }
  } else if (kind === 'hockey') {
    const L = 45.7, W = 27.5; fill([box(L + 5, W + 4).slice(0, 4)], '#2c479c', 0.5); fill([box(L, W).slice(0, 4)], '#55803a', 0.5); put(box(L, W), 0.1); for (const p of [-22.9, 0, 22.9]) put([at(p, -W), at(p, W)], 0.1);
    for (const s of [-1, 1]) put([at(s * L, -16.4), ...Array.from({ length: 25 }, (_, i) => { const a = Math.PI * i / 24; return at(s * (L - Math.sin(a) * 14.63), -Math.cos(a) * 16.4); }), at(s * L, 16.4)], 0.1);
  } else {
    const L = Math.min(52.5, f.long / 2 - 5), W = Math.min(34, f.wide / 2 - 4), P = at; put(box(L, W), 0.12); put([P(0, -W), P(0, W)], 0.12); put(arc(0, 0, 9.15, 0, 6.2832), 0.12);
    for (const s of [-1, 1]) { put([P(s * L, -20.15), P(s * (L - 16.5), -20.15), P(s * (L - 16.5), 20.15), P(s * L, 20.15)], 0.12); put([P(s * L, -9.15), P(s * (L - 5.5), -9.15), P(s * (L - 5.5), 9.15), P(s * L, 9.15)], 0.12); }
  }
}

export const LAYER = /* glsl */`
uniform sampler2D uFar, uClose; uniform vec4 uWin;
vec4 layer(vec2 p) {                                                 // what lies on the lawn here (layer.js)
  vec4 f = texture2D(uFar, guv(p)); if (uWin.w < 0.5) return f;
  vec2 q = (p - uWin.xy) / uWin.z, e = min(q, 1.0 - q); vec4 n = texture2D(uClose, q);
  return mix(f, n, smoothstep(0.0, 0.03, min(e.x, e.y)));
}`;
