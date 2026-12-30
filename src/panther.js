// panther.js: the mascot you play: the blue plush cartoon panther, big round head, big eyes, pale muzzle and a plain navy
// jersey, but on all fours and moving like the real cat. It is our own design; no college logo or lettering is used.
//
// One continuous skin: soft-joined capsules hung on a skeleton, melted together at load time (skin.js), then moved with it.
// The gait advances with distance walked, so a planted paw stays planted: a prowling four-beat walk, shoulders rolling,
// that opens into a bounding gallop with the spine folding and stretching. onStep(x, z, yaw, front, speed) fires as each
// paw lands (snow.js presses the track there). It faces -z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidMaterial, paint } from './look.js';
import { buildSkin } from './skin.js';

const FUR = '#4d71a0', DEEP = '#30507c', PALE = '#dfe6ee', NAVY = '#14264c', WHITE = '#eceef0', INK = '#0b0e16', S = 1.3, H = 0.64; // S: the whole cat, H: the size of its head
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ball = (r, x, y, z, hex, sx = 1, sy = 1, sz = 1, turn = 0) => paint(new THREE.SphereGeometry(r, 28, 20).scale(sx, sy, sz).rotateY(turn).translate(x, y, z), hex);
const tube = (pts, r, hex) => paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), pts.length * 7, r, 8), hex);
const join = list => mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));

export function createPanther(onStep) {
  const rig = new THREE.Group(), body = new THREE.Group(), bones = [], flesh = []; rig.scale.setScalar(S); rig.add(body);
  const bone = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); g.userData.i = bones.push(g) - 1; return g; };
  // a capsule between a and b in a bone's own space, radius ra to rb, squashed sideways by w; k: how softly it melts in
  const put = (b, a, c, ra, rb, w = 1, k = 0.05, part = 0) => flesh.push({ b: b.userData.i, a, c, ra, rb, w, k, part });

  const trunk = bone(body), neck = bone(body, 0, 0.655, -0.42), head = bone(neck, 0, -0.015, -0.235);
  const face = (a, c, ra, rb, w, k) => put(head, a.map(v => v * H), c.map(v => v * H), ra * H, rb * H, w, k * H);
  put(trunk, [0, 0.60, 0.40], [0, 0.61, 0.20], 0.158, 0.142, 0.90, 0.10); put(trunk, [0, 0.605, 0.20], [0, 0.590, -0.10], 0.142, 0.172, 0.90, 0.10); put(trunk, [0, 0.585, -0.10], [0, 0.590, -0.34], 0.176, 0.190, 0.92, 0.10);
  put(trunk, [0, 0.700, -0.22], [0, 0.690, -0.36], 0.090, 0.104, 1.0, 0.11); put(trunk, [0, 0.545, -0.42], [0, 0.56, -0.38], 0.130, 0.136, 1.0, 0.08); // withers, chest
  put(neck, [0, 0.0, 0.02], [0, 0.040, -0.20], 0.132, 0.098, 0.98, 0.10); put(neck, [0, -0.06, -0.04], [0, 0.0, -0.18], 0.100, 0.074, 1.0, 0.09);
  face([0, 0.17, 0.02], [0, 0.225, 0.02], 0.262, 0.245, 1.12, 0.08);                                                              // the big head
  for (const s of [1, -1]) {
    face([s * 0.125, 0.095, -0.05], [s * 0.10, 0.075, -0.10], 0.150, 0.130, 1, 0.09);                                             // cheeks
    face([s * 0.062, 0.085, -0.225], [s * 0.050, 0.095, -0.255], 0.098, 0.086, 1.1, 0.035);                                       // muzzle puffs
    face([s * 0.195, 0.400, 0.03], [s * 0.230, 0.470, 0.035], 0.092, 0.066, 1.1, 0.05);                                           // round ears
  }
  face([0, -0.010, -0.135], [0, -0.012, -0.175], 0.090, 0.074, 1.25, 0.03);                                                       // chin

  // legs: hip, knee and hock (or shoulder, elbow and wrist), then the long foot down to the toes
  const legs = [[-1, 0, 0.0, 0.0], [-1, 1, 0.25, 0.45], [1, 0, 0.5, 0.12], [1, 1, 0.75, 0.57]].map(([side, front, walk, run]) => {
    const L = { side, front, walk, run, down: true, u: front ? 0.235 : 0.245, l: front ? 0.27 : 0.27, hip: new THREE.Vector3(side * 0.108, front ? 0.545 : 0.565, front ? -0.335 : 0.40), upper: bone(body), lower: bone(body), foot: bone(rig), toe: bone(rig) };
    const k = 0.035;
    if (front) { put(L.upper, [side * 0.012, 0.06, 0.0], [0, -0.13, 0], 0.130, 0.102, 0.74, 0.06); put(L.upper, [0, -0.12, 0], [0, -L.u, 0], 0.090, 0.073, 0.90, k); put(L.lower, [0, 0, 0], [0, -0.12, 0], 0.072, 0.065, 0.95, k); put(L.lower, [0, -0.12, 0], [0, -L.l, 0], 0.060, 0.052, 1.0, k); }
    else { put(L.upper, [side * 0.008, 0.01, 0.01], [0, -0.12, 0.012], 0.153, 0.129, 0.70, 0.06); put(L.upper, [0, -0.11, 0.0], [0, -L.u, 0], 0.116, 0.078, 0.78, k); put(L.lower, [0, 0, 0.004], [0, -0.13, 0.010], 0.075, 0.063, 0.9, k); put(L.lower, [0, -0.13, 0.006], [0, -L.l, 0], 0.055, 0.044, 0.95, k); }
    L.shank = front ? [0, 0.085, 0.012] : [0, 0.165, 0.085];                                                                                     // wrist or hock, above and behind the ball of the foot
    put(L.foot, L.shank, [0, 0.036, 0.004], front ? 0.052 : 0.046, 0.046, 1.05, 0.025);
    put(L.toe, [0, 0.034, 0.008], [0, 0.030, -0.034], 0.052, 0.046, 1.35, 0.02);
    for (const [x, z] of [[-0.040, -0.044], [-0.014, -0.064], [0.014, -0.064], [0.040, -0.044]]) put(L.toe, [x, 0.026, z + 0.014], [x, 0.021, z], 0.0265, 0.0245, 1, 0.006);
    return L;
  });
  const tail = []; let to = body; for (let i = 0; i < 10; i++) { const g = bone(to, 0, i ? 0 : 0.655, i ? 0.092 : 0.50), r = j => j > 8 ? 0.050 : 0.042 - j * 0.0008; put(g, [0, 0, i ? 0 : -0.06], [0, 0, 0.092], i ? r(i) : 0.048, r(i + 1), 1, i ? 0.03 : 0.07, 2); to = g; tail.push(g); }

  // ---- motion
  const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), K = new THREE.Vector3(), W = new THREE.Vector3(), POLE = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), M = new THREE.Matrix4();
  let phase = 0, run = 0, go = 0, time = 0, turn = 0;
  // moved: metres this frame; speed m/s; dyaw: turning rate; sink: how deep the paws stand in snow; vy: upward speed
  function pose(dt, { moved, speed, air, yaw, dyaw, sink, vy, crouch = 0 }) { // crouch: metres lower, paws where they are (on skis)
    time += dt; run += ((speed > 5.2 ? 1 : 0) - run) * Math.min(1, dt * 5); go += (Math.min(1, speed / 0.9) - go) * Math.min(1, dt * 9); turn += (Math.max(-1, Math.min(1, dyaw * 0.35)) - turn) * Math.min(1, dt * 6);
    const stride = (0.98 + 1.55 * run) * S, duty = 0.64 - 0.36 * run; phase = (phase + moved / stride) % 1;
    const w = phase * Math.PI * 2, bound = run * go, snow = sink / S, lift = 0.07 + 0.08 * run + Math.min(0.2, snow * 0.7);
    body.position.y = (air ? 0.05 : go * (0.007 * Math.sin(w * 2) * (1 - run) + 0.075 * bound * Math.sin(w + 0.6)) - 0.015 * go + (1 - go) * 0.003 * Math.sin(time * 1.7)) - snow * 0.25 - crouch;
    body.rotation.set(air ? THREE.MathUtils.clamp(vy * 0.05, -0.25, 0.3) : bound * 0.13 * Math.sin(w + 2.1), turn * 0.10, turn * 0.10 + go * (1 - run) * 0.045 * Math.sin(w)); body.updateMatrix(); M.copy(body.matrix).invert();
    for (const L of legs) {
      const p = (phase + L.walk * (1 - run) + L.run * run) % 1, reach = stride / S * duty * 0.5, planted = p < duty; let z, y = 0, tilt = 0; // tilt: heel up, toes trailing
      if (planted) { z = -reach + 2 * reach * (p / duty); tilt = Math.max(0, p / duty - 0.6) * 1.3; } else { const t = (p - duty) / (1 - duty); z = reach - 2 * reach * (t * t * (3 - 2 * t)); y = Math.sin(t * Math.PI) * lift; tilt = 0.52 * (1 - t) + 1.1 * Math.sin(t * Math.PI) * (1 - t * 0.6); }
      z *= go; y *= go; tilt *= go; if (air) { z = L.front ? -0.16 : 0.22; y = 0.14; tilt = L.front ? 0.5 : 0.8; }
      const fx = L.hip.x * 0.86, fz = L.hip.z + z + (L.front ? 0.0 : -0.005), fy = y - snow * 0.8;
      if (planted && !L.down && go > 0.3 && !air) { const c = Math.cos(yaw), s = Math.sin(yaw); onStep((fx * c + fz * s) * S, (-fx * s + fz * c) * S, yaw, L.front, speed); }
      L.down = planted; L.toe.position.set(fx, fy, fz); L.toe.rotation.set(planted ? 0 : -tilt * 0.6, 0, 0); L.foot.position.set(fx, fy + 0.03, fz); L.foot.rotation.set(-tilt * (L.front ? 0.9 : 0.55), 0, 0);
      B.set(L.shank[0], L.shank[1] - 0.03, L.shank[2]).applyEuler(L.foot.rotation).add(L.foot.position).applyMatrix4(M);
      A.copy(L.hip); D.subVectors(B, A); let len = D.length(); const max = (L.u + L.l) * 0.995, least = 0.18; D.divideScalar(len); len = Math.min(max, Math.max(least, len)); B.copy(A).addScaledVector(D, len);
      const a = Math.acos(THREE.MathUtils.clamp((L.u * L.u + len * len - L.l * L.l) / (2 * L.u * len), -1, 1)); POLE.set(0, 0, L.front ? 1 : -1).addScaledVector(D, -(L.front ? 1 : -1) * D.z).normalize(); // elbows bend back, knees forward
      K.copy(A).addScaledVector(D, Math.cos(a) * L.u).addScaledVector(POLE, Math.sin(a) * L.u);
      L.upper.position.copy(A); L.upper.quaternion.setFromUnitVectors(DOWN, W.subVectors(K, A).normalize()); L.lower.position.copy(K); L.lower.quaternion.setFromUnitVectors(DOWN, W.subVectors(B, K).normalize());
    }
    const nod = go * (1 - run) * 0.045 * Math.sin(w * 2 + 1);
    neck.rotation.set(-0.12 * go - 0.18 * bound - body.rotation.x * 0.6 + nod + (1 - go) * 0.03 * Math.sin(time * 0.6), turn * 0.2 + (1 - go) * 0.14 * Math.sin(time * 0.37) * Math.sin(time * 0.23), 0);
    head.rotation.set(0.10 * go + 0.16 * bound - nod - 0.04, turn * 0.25 + (1 - go) * 0.22 * Math.sin(time * 0.37) * Math.sin(time * 0.23), 0);
    tail.forEach((g, i) => { g.rotation.set((i === 0 ? 0.95 - 0.75 * bound : i < 4 ? 0.05 : i < 6 ? -0.24 : -0.46) + 0.025 * Math.sin(time * 0.9 - i), Math.sin(time * (1.1 + go) - i * 0.5) * (0.06 + 0.03 * go) - turn * 0.10, 0); });
  }

  // ---- the skin, made once in the standing pose
  pose(0, { moved: 0, speed: 0, air: false, yaw: 0, dyaw: 0, sink: 0, vy: 0 });
  const plush = solidMaterial(0), shiny = solidMaterial(0.55), C = Object.fromEntries(Object.entries({ FUR, DEEP, PALE, NAVY, WHITE }).map(([k, v]) => [k, new THREE.Color(v)])), ix = (...l) => new Set(l.map(g => g.userData.i));
  const HEAD = ix(head), TRUNK = ix(trunk), ARM = ix(...legs.filter(l => l.front).map(l => l.upper)), TOE = ix(...legs.map(l => l.toe)), TAIL = ix(...tail.slice(8)), step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  rig.scale.setScalar(1); rig.updateMatrixWorld(true);
  const api = buildSkin({
    rig, bones, flesh, mat: plush, cell: 0.0125, lo: [-0.2625, -0.012, -0.94], n: [43, 90, 212], soft: b => b >= tail[0].userData.i ? 0.07 : 0.028, mellow: 4,
    colour(tone, b, p, o) {
      tone.copy(C.FUR); const q = { x: o.x / H, y: o.y / H, z: o.z / H };
      if (HEAD.has(b)) { const m = Math.hypot(q.x / 0.175, (q.y - 0.055) / 0.150, (q.z + 0.27) / 0.150); tone.lerp(C.PALE, 1 - step(0.92, 1.06, m)); const e = Math.hypot((Math.abs(q.x) - 0.218) / 0.060, (q.y - 0.445) / 0.066); if (q.z < 0.02 && q.y > 0.36) tone.lerp(C.DEEP, 1 - step(0.8, 1.05, e)); }
      if (TRUNK.has(b)) { if (p.y < 0.50) tone.lerp(C.PALE, 1 - step(0.46, 0.50, p.y)); if (p.z < 0.15) { tone.copy(C.NAVY); tone.lerp(C.WHITE, step(0.108, 0.120, p.z)); } }
      if (ARM.has(b) && p.y > 0.40) { tone.copy(C.NAVY); tone.lerp(C.WHITE, 1 - step(0.425, 0.437, p.y)); }
      if (TOE.has(b)) tone.copy(C.PALE); if (TAIL.has(b)) tone.copy(C.DEEP);
    },
  }), { field } = api;
  // ---- the face: set on the surface of the head
  const T = V(0, 0, 0), at = (x, y) => { for (let z = -0.42; z < 0; z += 0.002) { T.set(x * H, y * H, z * H).applyMatrix4(head.matrixWorld); if (field(T.x, T.y, T.z) < 0) return z; } return -0.2; };
  const hard = (list, m) => { const q = new THREE.Mesh(join(list).scale(H, H, H), m); q.frustumCulled = false; head.add(q); }, eye = s => {
    const x = s * 0.098, y = 0.265, z = at(x, y), t = -s * 0.24, o = [];
    o.push(ball(0.078, x, y, z + 0.030, NAVY, 0.93, 1.18, 0.62, t), ball(0.072, x, y - 0.002, z + 0.022, '#f6f7f8', 0.92, 1.16, 0.66, t)); // rim, white
    const ix0 = x - s * 0.014, iz = z - 0.018; o.push(ball(0.039, ix0, y - 0.006, iz, '#d79a2b', 1, 1.15, 0.42, t), ball(0.025, ix0 - s * 0.002, y - 0.006, iz - 0.0085, INK, 1, 1.25, 0.42, t), ball(0.0095, ix0 + 0.013, y + 0.016, iz - 0.017, '#ffffff', 1, 1, 0.5)); // iris, pupil, glint
    return o;
  };
  const nz = at(0, 0.155), smile = []; for (let i = -6; i <= 6; i++) { const x = i * 0.0205, y = 0.035 + 0.0028 * i * i * 0.45; smile.push([x, y, at(x, y) - 0.002]); }
  const lip = at(0, 0.02);
  hard([...eye(1), ...eye(-1), ball(0.044, 0, 0.160, nz - 0.008, INK, 1.30, 0.86, 0.72), ball(0.010, 0.016, 0.180, nz - 0.036, '#8f98ab', 1.5, 0.6, 0.5)], shiny);
  hard([
    ...[-1, 1].map(s => tube([[s * 0.168, 0.375, at(s * 0.168, 0.375) - 0.004], [s * 0.115, 0.392, at(s * 0.115, 0.392) - 0.008], [s * 0.055, 0.368, at(s * 0.055, 0.368) - 0.006]], 0.0145, NAVY)),                                 // brows
    tube(smile, 0.0075, NAVY), tube([[0, 0.125, at(0, 0.125) - 0.003], [0, 0.082, at(0, 0.082) - 0.003], [0, 0.040, at(0, 0.040) - 0.003]], 0.0062, NAVY),
    paint(new THREE.SphereGeometry(0.055, 24, 14).scale(1.15, 0.42, 0.45).translate(0, 0.012, lip + 0.006), '#7d2431'), paint(new THREE.SphereGeometry(0.032, 18, 12).scale(1.15, 0.42, 0.45).translate(0, 0.004, lip - 0.010), '#d8737c'),        // open grin, tongue
    ...[-1, 1].flatMap(s => [paint(new THREE.ConeGeometry(0.0135, 0.042, 12).rotateX(Math.PI).translate(s * 0.052, 0.018, at(s * 0.052, 0.03) - 0.006), '#f4f2ea'),
      ...[0, 1, 2].map(i => { const x = s * (0.085 + 0.012 * (i % 2)), y = 0.115 - i * 0.026; return ball(0.0065, x, y, at(x, y), DEEP); }),
      ...[0, 1, 2].map(i => { const y = 0.120 - i * 0.030, z = at(s * 0.12, y); return tube([[s * 0.115, y, z], [s * 0.21, y + 0.012 - i * 0.010, z - 0.01], [s * 0.305, y + 0.018 - i * 0.026, z + 0.035]], 0.0026, '#f4f5f6'); })]),
  ], plush);
  rig.scale.setScalar(S);
  return { rig, update(dt, o) { pose(dt, o); if (rig.visible) api.update(); } };
}
