// panther.js: the panther you play, modelled on photographs of Middlebury's panther: the bronze by the stadium (heavy
// shoulders, head carried low, curled tail) and the parade costume (plain black fur, wide head, round ears set out to
// the sides, open jaws). It is our own sculpt: no college logo or lettering is used or traced.
//
// One continuous skin. The cat is described as soft-joined capsules hung on a skeleton (FLESH); at load time they are
// melted together into one skin (skin.js). Every frame the skeleton moves and the skin follows.
// The gait advances with distance walked, so a planted paw stays planted: a four-beat walk that opens into a bounding
// run. onStep(x, z, yaw, front) fires as each paw lands (snow.js presses the track there). It faces -z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidMaterial, paint } from './look.js';
import { buildSkin } from './skin.js';

const FUR = '#222227', DEEP = '#141417', MUZZLE = '#2d2d33', S = 1.16;
const ball = (r, x, y, z, hex, sx = 1, sy = 1, sz = 1) => paint(new THREE.SphereGeometry(r, 18, 12).scale(sx, sy, sz).translate(x, y, z), hex);
const join = list => mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));

export function createPanther(onStep) {
  const rig = new THREE.Group(), body = new THREE.Group(), bones = [], flesh = []; rig.scale.setScalar(S); rig.add(body);
  const bone = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); g.userData.i = bones.push(g) - 1; return g; };
  // a capsule between a and b in a bone's own space, radius ra to rb, squashed sideways by w; k: how softly it melts in
  const put = (b, a, c, ra, rb, w = 1, k = 0.05, part = 0) => flesh.push({ b: b.userData.i, a, c, ra, rb, w, k, part });

  const trunk = bone(body), neck = bone(body, 0, 0.655, -0.42), head = bone(neck, 0, 0.055, -0.262);
  put(trunk, [0, 0.60, 0.40], [0, 0.61, 0.20], 0.140, 0.126, 0.90, 0.10); put(trunk, [0, 0.605, 0.20], [0, 0.590, -0.10], 0.126, 0.152, 0.90, 0.10); put(trunk, [0, 0.585, -0.10], [0, 0.590, -0.34], 0.156, 0.168, 0.92, 0.10);
  put(trunk, [0, 0.700, -0.22], [0, 0.690, -0.36], 0.080, 0.092, 1.0, 0.11); put(trunk, [0, 0.545, -0.42], [0, 0.56, -0.38], 0.115, 0.12, 1.0, 0.08); // withers, chest
  put(neck, [0, 0.0, 0.02], [0, 0.040, -0.20], 0.132, 0.098, 0.98, 0.10); put(neck, [0, -0.06, -0.04], [0, 0.0, -0.18], 0.100, 0.074, 1.0, 0.09);
  put(head, [0, 0.022, 0.030], [0, 0.024, -0.018], 0.082, 0.082, 1.22, 0.04); put(head, [0, 0.010, -0.050], [0, 0.000, -0.112], 0.050, 0.038, 1.12, 0.03);       // skull, bridge and muzzle
  for (const s of [1, -1]) {
    put(head, [s * 0.058, -0.012, 0.000], [s * 0.050, -0.016, -0.038], 0.048, 0.040, 1, 0.03);                                             // cheeks
    put(head, [s * 0.023, -0.016, -0.100], [s * 0.025, -0.017, -0.122], 0.030, 0.026, 1, 0.012);                                           // upper lips
    put(head, [s * 0.016, 0.044, -0.092], [s * 0.066, 0.064, -0.058], 0.0150, 0.0165, 1, 0.022);                                           // brow, low in the middle: the glare
    put(head, [s * 0.082, 0.062, 0.022], [s * 0.106, 0.092, 0.022], 0.030, 0.0235, 1, 0.016, 1);                                           // ears
    put(head, [s * 0.036, -0.056, -0.010], [s * 0.014, -0.094, -0.092], 0.024, 0.019, 1, 0.010);                                           // lower jaw, open
  }
  put(head, [0, -0.095, -0.088], [0, -0.096, -0.100], 0.021, 0.019, 1.2, 0.012);

  // legs: hip, knee and hock (or shoulder, elbow and wrist), then the long foot down to the toes
  const legs = [[-1, 0, 0.0, 0.0], [-1, 1, 0.25, 0.45], [1, 0, 0.5, 0.12], [1, 1, 0.75, 0.57]].map(([side, front, walk, run]) => {
    const L = { side, front, walk, run, down: true, u: front ? 0.235 : 0.245, l: front ? 0.27 : 0.27, hip: new THREE.Vector3(side * 0.092, front ? 0.545 : 0.565, front ? -0.335 : 0.40), upper: bone(body), lower: bone(body), foot: bone(rig), toe: bone(rig) };
    const k = 0.035;
    if (front) { put(L.upper, [side * 0.012, 0.06, 0.0], [0, -0.13, 0], 0.112, 0.084, 0.74, 0.06); put(L.upper, [0, -0.12, 0], [0, -L.u, 0], 0.078, 0.060, 0.90, k); put(L.lower, [0, 0, 0], [0, -0.12, 0], 0.062, 0.053, 0.95, k); put(L.lower, [0, -0.12, 0], [0, -L.l, 0], 0.052, 0.043, 1.0, k); }
    else { put(L.upper, [side * 0.008, 0.01, 0.01], [0, -0.12, 0.012], 0.132, 0.106, 0.70, 0.06); put(L.upper, [0, -0.11, 0.0], [0, -L.u, 0], 0.100, 0.064, 0.78, k); put(L.lower, [0, 0, 0.004], [0, -0.13, 0.010], 0.065, 0.052, 0.9, k); put(L.lower, [0, -0.13, 0.006], [0, -L.l, 0], 0.047, 0.036, 0.95, k); }
    L.shank = front ? [0, 0.085, 0.012] : [0, 0.165, 0.085];                                                                                     // wrist or hock, above and behind the ball of the foot
    put(L.foot, L.shank, [0, 0.036, 0.004], front ? 0.041 : 0.035, 0.036, 1.05, 0.025);
    put(L.toe, [0, 0.034, 0.008], [0, 0.030, -0.034], 0.042, 0.036, 1.35, 0.02);
    for (const [x, z] of [[-0.040, -0.044], [-0.014, -0.064], [0.014, -0.064], [0.040, -0.044]]) put(L.toe, [x, 0.026, z + 0.014], [x, 0.021, z], 0.0205, 0.0190, 1, 0.006);
    return L;
  });
  const tail = []; let to = body; for (let i = 0; i < 10; i++) { const g = bone(to, 0, i ? 0 : 0.655, i ? 0.092 : 0.50), r = j => 0.040 - j * 0.0015; put(g, [0, 0, i ? 0 : -0.06], [0, 0, 0.092], i ? r(i) : 0.048, r(i + 1), 1, i ? 0.03 : 0.07, 2); to = g; tail.push(g); }

  // ---- motion
  const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), K = new THREE.Vector3(), V = new THREE.Vector3(), POLE = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), M = new THREE.Matrix4();
  let phase = 0, run = 0, go = 0, time = 0, turn = 0;
  // moved: metres this frame; speed m/s; dyaw: turning rate; sink: how deep the paws stand in snow; vy: upward speed
  function pose(dt, { moved, speed, air, yaw, dyaw, sink, vy }) {
    time += dt; run += ((speed > 5.2 ? 1 : 0) - run) * Math.min(1, dt * 5); go += (Math.min(1, speed / 0.9) - go) * Math.min(1, dt * 9); turn += (Math.max(-1, Math.min(1, dyaw * 0.35)) - turn) * Math.min(1, dt * 6);
    const stride = (0.98 + 1.55 * run) * S, duty = 0.64 - 0.36 * run; phase = (phase + moved / stride) % 1;
    const w = phase * Math.PI * 2, bound = run * go, snow = sink / S, lift = 0.07 + 0.08 * run + Math.min(0.2, snow * 0.7);
    body.position.y = (air ? 0.05 : go * (0.007 * Math.sin(w * 2) * (1 - run) + 0.045 * bound * Math.sin(w + 0.6)) - 0.015 * go + (1 - go) * 0.003 * Math.sin(time * 1.7)) - snow * 0.25;
    body.rotation.set(air ? THREE.MathUtils.clamp(vy * 0.05, -0.25, 0.3) : bound * 0.08 * Math.sin(w + 2.1), turn * 0.10, turn * 0.10 + go * (1 - run) * 0.02 * Math.sin(w)); body.updateMatrix(); M.copy(body.matrix).invert();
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
      L.upper.position.copy(A); L.upper.quaternion.setFromUnitVectors(DOWN, V.subVectors(K, A).normalize()); L.lower.position.copy(K); L.lower.quaternion.setFromUnitVectors(DOWN, V.subVectors(B, K).normalize());
    }
    const nod = go * (1 - run) * 0.045 * Math.sin(w * 2 + 1);
    neck.rotation.set(-0.12 * go - 0.18 * bound - body.rotation.x * 0.6 + nod + (1 - go) * 0.03 * Math.sin(time * 0.6), turn * 0.2 + (1 - go) * 0.14 * Math.sin(time * 0.37) * Math.sin(time * 0.23), 0);
    head.rotation.set(0.10 * go + 0.16 * bound - nod - 0.04, turn * 0.25 + (1 - go) * 0.22 * Math.sin(time * 0.37) * Math.sin(time * 0.23), 0);
    tail.forEach((g, i) => { g.rotation.set((i === 0 ? 0.95 - 0.75 * bound : i < 4 ? 0.05 : i < 6 ? -0.24 : -0.46) + 0.025 * Math.sin(time * 0.9 - i), Math.sin(time * (1.1 + go) - i * 0.5) * (0.06 + 0.03 * go) - turn * 0.10, 0); });
  }

  // ---- the skin, made once in the standing pose
  pose(0, { moved: 0, speed: 0, air: false, yaw: 0, dyaw: 0, sink: 0, vy: 0 });
  const mat = solidMaterial(1), fur = new THREE.Color(FUR), deep = new THREE.Color(DEEP), muzzle = new THREE.Color(MUZZLE), headAt = head.userData.i, tailAt = tail[0].userData.i;
  rig.scale.setScalar(1); rig.updateMatrixWorld(true); const hz = head.getWorldPosition(new THREE.Vector3()).z;
  const body3 = buildSkin({
    rig, bones, flesh, mat, cell: 0.012, lo: [-0.228, -0.012, -0.90], n: [38, 77, 218], soft: b => b >= tailAt ? 0.07 : 0.026,
    colour(tone, b, p) { tone.copy(fur).lerp(deep, Math.max(0, 1 - p.y / 0.25) * 0.8); if (b === headAt && p.z < hz - 0.085) tone.lerp(muzzle, Math.min(1, (hz - 0.085 - p.z) / 0.04)); if (b >= tailAt + 8) tone.copy(deep); },
  }), { field } = body3;
  const V3 = new THREE.Vector3(), skinAt = (x, y) => { for (let z = -0.03; z > -0.25; z -= 0.001) { V3.set(x, y, z).applyMatrix4(head.matrixWorld); if (field(V3.x, V3.y, V3.z) > 0) return z; } return -0.1; }; // head-space depth of the face at (x, y)
  const ez = skinAt(0.046, 0.026), nz = skinAt(0, 0.014), fang = (x, y, z, l, r, up) => paint(new THREE.ConeGeometry(r, l, 10).rotateX(up ? 0.1 : Math.PI - 0.1).translate(x, y, z), '#b9b199');
  const hard = (g, to) => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; to.add(m); };
  const eye = s => [ball(0.0165, 0, 0, 0.0035, '#050505', 1.3, 0.78, 0.8), ball(0.0148, 0, 0, 0, '#c9a24a', 1.22, 0.72, 0.8), ball(0.0066, 0, 0, -0.0098, '#030303', 0.8, 1.2, 0.5)].map(g => g.rotateY(-s * 0.32).rotateZ(s * 0.30).translate(s * 0.046, 0.026, ez + 0.006));
  hard(join([
    ...eye(1), ...eye(-1), ball(0.0145, 0, 0.012, nz + 0.004, '#1b1618', 1.55, 0.85, 0.75),
    ball(0.030, 0, -0.052, -0.050, '#3d1216', 1.15, 0.75, 1.6), paint(new THREE.SphereGeometry(0.02, 14, 10).scale(0.95, 0.36, 2.3).rotateX(-0.42).translate(0, -0.074, -0.066), '#8a3a40'),           // mouth, tongue
    ...[1, -1].flatMap(s => [fang(s * 0.026, -0.046, -0.126, 0.025, 0.0062, false), fang(s * 0.019, -0.073, -0.110, 0.018, 0.0050, true), ball(0.020, s * 0.108, 0.090, 0.003, '#2b2426', 0.8, 0.9, 0.35)]),
    ...[-1.5, -0.5, 0.5, 1.5].flatMap(i => [ball(0.0042, i * 0.0085, -0.043, -0.139, '#b9b199', 0.9, 1.3, 0.7)]),
  ]), head);

  rig.scale.setScalar(S);
  return { rig, update(dt, o) { pose(dt, o); if (rig.visible) body3.update(); } };
}
