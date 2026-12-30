// crowd.js: people. Two figures (short hair, long hair), each one smooth skin melted together like the panther's (skin.js),
// drawn many times over; the graphics card swings their arms and legs, so a crowd costs one draw call per figure.
// Each person: place and heading, stride, how much they sit, and colours for coat, trousers, skin, hair and pack.
// In winter everyone's coat is thicker and the hair colour becomes a wool hat. They face -z. Nobody in particular.
import * as THREE from 'three';
import { U, LIGHT, FOG, solidMaterial } from './look.js';
import { buildSkin } from './skin.js';

const NONE = { r: -1, g: 0, b: 0 }, V = (x, y, z) => new THREE.Vector3(x, y, z);
// bones: 0 trunk, 1 head, 2 3 thighs, 4 5 shins and feet, 6 7 upper arms, 8 9 forearms and hands (left, then right)
const HIP = 0.92, KNEE = 0.50, SHO = 1.40, ELB = 1.14;
function figure(long, C) { // C: how fine, in metres
  const rig = new THREE.Group(), flesh = [], at = [[0, 0.95, 0], [0, 1.50, 0], [-0.09, HIP, 0], [0.09, HIP, 0], [-0.10, KNEE, 0], [0.10, KNEE, 0], [-0.185, SHO, 0], [0.185, SHO, 0], [-0.245, ELB, 0.01], [0.245, ELB, 0.01]];
  const bones = at.map((p, i) => { const g = new THREE.Group(); g.position.set(...p); g.userData.i = i; rig.add(g); return g; }), put = (b, a, c, ra, rb, w = 1, k = 0.04) => flesh.push({ b, a: V(...a).sub(bones[b].position).toArray(), c: V(...c).sub(bones[b].position).toArray(), ra, rb, w, k });
  put(0, [-0.05, 0.93, 0.005], [0.05, 0.93, 0.005], 0.105, 0.105, 1, 0.07); put(0, [0, 0.98, 0], [0, 1.18, -0.005], 0.108, 0.122, 1.25, 0.09); put(0, [-0.07, 1.33, 0], [0.07, 1.33, 0], 0.112, 0.112, 1, 0.08); put(0, [-0.15, 1.395, 0], [0.15, 1.395, 0], 0.062, 0.062, 1, 0.06); put(0, [0, 1.40, 0], [0, 1.50, -0.01], 0.052, 0.048, 1, 0.035);
  put(1, [0, 1.60, -0.012], [0, 1.655, 0.006], 0.082, 0.096, 0.93, 0.04); put(1, [0, 1.555, -0.045], [0, 1.56, -0.05], 0.042, 0.036, 1.1, 0.03); put(1, [0, 1.612, -0.098], [0, 1.590, -0.112], 0.011, 0.016, 1, 0.018); for (const s of [-1, 1]) put(1, [s * 0.088, 1.61, 0.005], [s * 0.090, 1.59, 0.008], 0.016, 0.012, 0.7, 0.012);
  if (long) { put(1, [0, 1.68, 0.035], [0, 1.56, 0.070], 0.098, 0.072, 1, 0.03); put(1, [-0.045, 1.55, 0.07], [-0.05, 1.42, 0.085], 0.05, 0.034, 1, 0.03); put(1, [0.045, 1.55, 0.07], [0.05, 1.42, 0.085], 0.05, 0.034, 1, 0.03); } else put(1, [0, 1.68, 0.012], [0, 1.66, 0.03], 0.096, 0.09, 0.97, 0.02);
  [-1, 1].forEach((s, i) => {
    put(2 + i, [s * 0.088, 0.90, 0], [s * 0.098, 0.52, 0], 0.088, 0.062, 1, 0.04); put(4 + i, [s * 0.10, 0.50, 0.004], [s * 0.102, 0.14, 0.012], 0.062, 0.049, 1, 0.04); put(4 + i, [s * 0.103, 0.045, 0.045], [s * 0.106, 0.038, -0.12], 0.045, 0.038, 1.05, 0.03);
    put(6 + i, [s * 0.188, 1.385, 0], [s * 0.243, 1.16, 0.008], 0.060, 0.047, 1, 0.045); put(8 + i, [s * 0.246, 1.13, 0.006], [s * 0.268, 0.93, -0.012], 0.046, 0.034, 1, 0.03); put(8 + i, [s * 0.270, 0.885, -0.018], [s * 0.270, 0.835, -0.025], 0.036, 0.026, 0.75, 0.02);
  });
  put(0, [-0.05, 1.30, 0.165], [0.05, 1.30, 0.165], 0.085, 0.085, 1, 0.015); put(0, [-0.055, 1.08, 0.165], [0.055, 1.08, 0.165], 0.095, 0.095, 1, 0.015); // the pack
  const lo = [-0.40, -0.03, -0.21], n = [0.80, 1.85, 0.50].map(v => Math.ceil(v / C / 3) * 3), kind = (tone, b, p) => { // the colour holds a number: which of the person's colours to use
    let k = 0; if (b === 1) k = p.z > -0.035 - Math.max(0, p.y - 1.60) * 0.45 && (long || p.y > 1.585) || p.y > 1.712 ? 3 : 2; else if (b === 0) k = p.z > 0.118 && p.y < 1.40 ? 4 : p.y > 1.462 ? 2 : p.y < 0.90 ? 1 : 0; else if (b === 2 || b === 3) k = p.y > 0.885 ? 0 : 1; else if (b === 4 || b === 5) k = p.y < 0.105 ? 5 : 1; else if (b >= 8) k = p.y < 0.905 ? 2 : 0; tone.setRGB(k / 8, 0, 0); };
  const skin = buildSkin({ rig, bones, flesh, mat: solidMaterial(0), cell: C, lo, n, soft: () => 0.028, colour: kind, mellow: 3 }), g = skin.geo, P = [...g.attributes.position.array], N = [...g.attributes.normal.array], K = [...g.attributes.color.array], W = Array.from(skin.who), H = Array.from(skin.how), I = [...g.index.array];
  const bead = (r, x, y, z, k, sx = 1, sy = 1) => { const s = new THREE.SphereGeometry(r, 8, 6).scale(sx, sy, 0.6).translate(x, y, z), o = P.length / 3; P.push(...s.attributes.position.array); N.push(...s.attributes.normal.array); for (let i = 0; i < s.attributes.position.count; i++) { K.push(k / 8, 0, 0); W.push(1, 0, 0, 0); H.push(1, 0, 0, 0); } I.push(...Array.from(s.index.array, i => i + o)); };
  for (const s of [-1, 1]) { bead(0.0115, s * 0.033, 1.628, -0.0875, 6, 1.25, 0.62); bead(0.0074, s * 0.033, 1.628, -0.0912, 7); bead(0.010, s * 0.036, 1.652, -0.090, 7, 1.8, 0.4); } bead(0.012, 0, 1.560, -0.0905, 8, 1.9, 0.45); // eyes, brows, mouth
  const out = new THREE.InstancedBufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); out.setAttribute('aKind', new THREE.Float32BufferAttribute(K.filter((_, i) => i % 3 === 0).map(k => k * 8), 1)); out.setAttribute('aWho', new THREE.Float32BufferAttribute(W, 4)); out.setAttribute('aHow', new THREE.Float32BufferAttribute(H, 4)); out.setIndex(I); return out;
}
const material = () => new THREE.ShaderMaterial({
  uniforms: { ...U },
  vertexShader: /* glsl */`
    attribute vec4 aWho, aHow, iAt, iDo; attribute float aKind; attribute vec3 iCoat, iLegs, iSkin, iHair, iPack; varying vec3 vCol, vN, vWorld; uniform float uWinter, uTime;
    vec3 P, N; float phase, amp, sit, talk;
    vec3 rx(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z); }
    void bone(float id, out vec3 p, out vec3 n) { // a joint turned forward by a, then the one below it back by k
      p = P; n = N; if (id < 0.5) return;
      if (id < 1.5) { float a = 0.05 * sin(uTime * 0.7 + phase) * (1.0 - amp), y = 0.35 * sin(uTime * 0.23 + phase * 3.0) * (1.0 - amp); vec3 o = vec3(0.0, 1.50, 0.0); p -= o; p = vec3(cos(y) * p.x - sin(y) * p.z, p.y, sin(y) * p.x + cos(y) * p.z); n = vec3(cos(y) * n.x - sin(y) * n.z, n.y, sin(y) * n.x + cos(y) * n.z); p = rx(p, a) + o; n = rx(n, a); return; }
      bool leg = id < 5.5, low = id > 7.5 || (id > 3.5 && leg); float s = mod(id, 2.0) < 0.5 ? 0.0 : 3.14159, f = phase + s, a, k;
      if (leg) { a = mix(0.46 * amp * sin(f), 1.42, sit); k = -mix(0.04 + 1.05 * amp * pow(max(0.0, cos(f - 0.25)), 1.6), 1.35, sit); }
      else { a = mix(-0.40 * amp * sin(f), 0.55, sit); k = 0.20 + 0.35 * amp + 0.5 * sit; if (s < 1.0) k += talk * (1.1 + 0.4 * sin(uTime * 2.1 + phase)); a += talk * 0.15 * step(s, 1.0); }
      float side = s < 1.0 ? -1.0 : 1.0; vec3 o = leg ? vec3(side * 0.09, ${HIP}, 0.0) : vec3(side * 0.185, ${SHO.toFixed(2)}, 0.0), q = leg ? vec3(side * 0.10, ${KNEE.toFixed(2)}, 0.0) : vec3(side * 0.245, ${ELB}, 0.01);
      if (low) { p = rx(p - q, k) + q; n = rx(n, k); } p = rx(p - o, a) + o; n = rx(n, a);
    }
    void main() {
      phase = iDo.x; amp = iDo.y; sit = iDo.z; talk = iDo.w; P = position; N = normal; float coat = 1.0 - step(0.5, aKind); P += normal * coat * uWinter * 0.017; bool hat = uWinter > 0.5 && aKind > 2.5 && aKind < 3.5; if (hat && position.y > 1.635) P += normal * uWinter * 0.007;
      if (iPack.r < 0.0 && aWho.x < 0.5 && P.y < 1.42) { P.z = min(P.z, 0.105 - 0.03 * smoothstep(0.12, 0.2, abs(P.x))); } // no pack: flatten it into the back
      vec3 a, n, p = vec3(0.0), m = vec3(0.0); bone(aWho.x, a, n); p += a * aHow.x; m += n * aHow.x; if (aHow.y > 0.01) { bone(aWho.y, a, n); p += a * aHow.y; m += n * aHow.y; } if (aHow.z > 0.01) { bone(aWho.z, a, n); p += a * aHow.z; m += n * aHow.z; } p /= aHow.x + step(0.01, aHow.y) * aHow.y + step(0.01, aHow.z) * aHow.z;
      p.y += amp * (0.022 * abs(cos(phase)) - 0.030) - sit * 0.50; if (sit > 0.0 && aWho.x < 1.5) p.z += (p.y - 0.4) * 0.22 * sit; p = rx(p, -0.035 * amp);
      float c = cos(iAt.w), s = sin(iAt.w); mat3 R = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); vN = R * normalize(m); vec4 w = vec4(R * p * (0.965 + 0.07 * fract(iAt.w * 0.0 + iCoat.g * 7.0 + iSkin.r * 3.0)) + iAt.xyz, 1.0); vWorld = w.xyz;
      vCol = aKind < 0.5 ? iCoat : aKind < 1.5 ? iLegs : aKind < 2.5 ? iSkin : aKind < 3.5 ? (hat && position.y < 1.635 ? vec3(0.045, 0.026, 0.016) * (1.0 + 3.0 * fract(iLegs.b * 91.0 + iCoat.r * 57.0)) : iHair) : aKind < 4.5 ? (iPack.r < 0.0 ? iCoat : iPack) : aKind < 5.5 ? vec3(0.055, 0.045, 0.04) : aKind < 6.5 ? vec3(0.50, 0.47, 0.44) : aKind < 7.5 ? vec3(0.03, 0.022, 0.018) : iSkin * vec3(0.62, 0.36, 0.34);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`${LIGHT}${FOG} varying vec3 vCol, vN, vWorld;
    void main() { if (uDepthPass > 0.5) { gl_FragColor = vec4(1.0); return; } vec3 n = normalize(vN); gl_FragColor = vec4(film(fog(shade(vCol, n, vWorld, 0.6 + 0.4 * smoothstep(-0.6, 0.5, n.y)), vWorld)), 1.0);
      #include <colorspace_fragment>
    }`,
});

export function createCrowd(most, fine) {
  const mat = material(), group = new THREE.Group(), sets = [[0, fine ? 0.0165 : 0.0215], [1, fine ? 0.0165 : 0.0215], [0, 0.036], [1, 0.036]].map(([long, C]) => {
    const g = figure(!!long, C), a = {}; for (const [k, n] of [['iAt', 4], ['iDo', 4], ['iCoat', 3], ['iLegs', 3], ['iSkin', 3], ['iHair', 3], ['iPack', 3]]) { a[k] = new THREE.InstancedBufferAttribute(new Float32Array(most * n), n).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a[k]); }
    g.instanceCount = 0; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; group.add(m); return { g, a, n: 0 };
  });
  return { group, points: sets.map(s => s.g.attributes.position.count),
    begin() { for (const s of sets) s.n = 0; },
    // p: { x, y, z, yaw, phase, amp, sit, talk, long, coat, legs, skin, hair, pack }
    draw(p, winter, near) { const s = sets[(p.long ? 1 : 0) + (near ? 0 : 2)], i = s.n; if (i >= most) return; s.n++; const a = s.a; a.iAt.setXYZW(i, p.x, p.y, p.z, p.yaw); a.iDo.setXYZW(i, p.phase, p.amp, p.sit || 0, p.talk || 0); const c = (k, v) => a[k].setXYZ(i, v.r, v.g, v.b); c('iCoat', p.coat); c('iLegs', p.legs); c('iSkin', p.skin); c('iHair', winter ? p.hat : p.hair); c('iPack', p.pack || NONE); },
    end() { for (const s of sets) { s.g.instanceCount = s.n; for (const k in s.a) s.a[k].needsUpdate = true; } },
  };
}
