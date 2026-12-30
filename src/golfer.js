// golfer.js: the panther stood up on two legs with a club in its paws, for the golf course. Everywhere else it goes on all
// fours (panther.js). The same blue plush cartoon cat and navy jersey, our own design; no college logo or lettering.
//
// update(dt, { back, through, putt }): back 0..1 how far the club is drawn, through 0..1 how far past the ball it has swung.
// It faces -z, the ball lies in front of it and the hole is off its left shoulder.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidMaterial, paint } from './look.js';
import { buildSkin } from './skin.js';

const FUR = '#4d71a0', DEEP = '#30507c', PALE = '#dfe6ee', NAVY = '#14264c', WHITE = '#eceef0', INK = '#0b0e16';
const V = (x, y, z) => new THREE.Vector3(x, y, z), DOWN = V(0, -1, 0);
const ball = (r, x, y, z, hex, sx = 1, sy = 1, sz = 1, turn = 0) => paint(new THREE.SphereGeometry(r, 28, 20).scale(sx, sy, sz).rotateY(turn).translate(x, y, z), hex);
const tube = (pts, r, hex) => paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), pts.length * 7, r, 8), hex);
const join = list => mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));

// an iron hanging down from the grip, LONG metres to the head
export function ironShape(LONG) { return join([paint(new THREE.CylinderGeometry(0.008, 0.006, LONG, 8).translate(0, -LONG / 2, 0), '#c3c8cd'), paint(new THREE.CylinderGeometry(0.016, 0.013, 0.30, 10).translate(0, 0.03, 0), '#1b1d20'), paint(new THREE.BoxGeometry(0.034, 0.05, 0.10).translate(0, -LONG + 0.01, -0.035), '#8f979e')]); }

export function createGolfer() {
  const rig = new THREE.Group(), body = new THREE.Group(), bones = [], flesh = []; rig.add(body);
  const bone = (to, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); to.add(g); g.userData.i = bones.push(g) - 1; return g; };
  const put = (b, a, c, ra, rb, w = 1, k = 0.05) => flesh.push({ b: b.userData.i, a, c, ra, rb, w, k });

  const HIP = 0.66, pelvis = bone(body, 0, HIP, 0), torso = bone(pelvis, 0, 0.08, 0), head = bone(torso, 0, 0.60, -0.02);
  put(pelvis, [-0.07, 0.02, 0.0], [0.07, 0.02, 0.0], 0.178, 0.178, 1, 0.09); put(torso, [0, 0.04, -0.035], [0, 0.20, -0.02], 0.200, 0.195, 1.10, 0.12);
  put(torso, [-0.09, 0.38, 0], [0.09, 0.38, 0], 0.150, 0.150, 1, 0.10); put(torso, [0, 0.46, 0], [0, 0.56, -0.01], 0.125, 0.125, 1, 0.07);
  put(head, [0, 0.17, 0.02], [0, 0.225, 0.02], 0.262, 0.245, 1.12, 0.08);                                                              // the big head
  for (const s of [1, -1]) {
    put(head, [s * 0.125, 0.095, -0.05], [s * 0.10, 0.075, -0.10], 0.150, 0.130, 1, 0.09);                                             // cheeks
    put(head, [s * 0.062, 0.085, -0.225], [s * 0.050, 0.095, -0.255], 0.098, 0.086, 1.1, 0.035);                                       // muzzle puffs
    put(head, [s * 0.195, 0.400, 0.03], [s * 0.230, 0.470, 0.035], 0.092, 0.066, 1.1, 0.05);                                           // round ears
  }
  put(head, [0, -0.010, -0.135], [0, -0.012, -0.175], 0.090, 0.074, 1.25, 0.03);                                                       // chin

  const legs = [-1, 1].map(s => { const L = { s, thigh: bone(body), shin: bone(body), foot: bone(rig), down: true };
    put(L.thigh, [0, 0, 0], [0, -0.26, 0], 0.142, 0.112, 1, 0.07); put(L.shin, [0, 0, 0], [0, -0.24, 0], 0.112, 0.094, 1, 0.05);
    put(L.foot, [0, 0.088, 0.03], [0, 0.076, -0.135], 0.096, 0.090, 1.22, 0.05); for (const t of [-1, 0, 1]) put(L.foot, [t * 0.068, 0.060, -0.17], [t * 0.074, 0.054, -0.215 + Math.abs(t) * 0.02], 0.055, 0.050, 1, 0.012); return L; });
  const arms = [-1, 1].map(s => { const A = { s, upper: bone(torso, s * 0.215, 0.405, 0), fore: null, hand: null }; A.fore = bone(A.upper, 0, -0.25, 0); A.hand = bone(A.fore, 0, -0.24, 0);
    put(A.upper, [0, 0.0, 0], [0, -0.23, 0], 0.104, 0.086, 1, 0.07); put(A.fore, [0, 0, 0], [0, -0.22, 0], 0.084, 0.076, 1, 0.04); put(A.hand, [0, -0.03, 0], [0, -0.075, -0.005], 0.098, 0.092, 1, 0.03);
    for (const t of [-1, 0, 1]) put(A.hand, [t * 0.045 * 0.4, -0.125, t * 0.055], [t * 0.02, -0.165, t * 0.062], 0.042, 0.038, 1, 0.014); put(A.hand, [-s * 0.055, -0.035, -0.055], [-s * 0.075, -0.075, -0.085], 0.043, 0.038, 1, 0.02); return A; });
  const tail = []; for (let i = 0, to = pelvis; i < 8; i++) { const g = bone(to, 0, i ? 0 : -0.01, i ? 0.105 : 0.14); put(g, [0, 0, 0], [0, 0, 0.105], i === 7 ? 0.056 : 0.047, i > 5 ? 0.056 : 0.047, 1, 0.035); tail.push(g); to = g; }

  // ---- the club, held in both paws
  const club = new THREE.Group(), REACH = 0.44, CHEST = V(0, 1.10, -0.10), BALL = V(0, 0.02, -0.84), LONG = CHEST.distanceTo(BALL) - REACH; rig.add(club);
  const iron = new THREE.Mesh(ironShape(LONG), solidMaterial(0.4)); iron.frustumCulled = false; club.add(iron);

  // ---- motion
  const A = V(0, 0, 0), B = V(0, 0, 0), D = V(0, 0, 0), K = V(0, 0, 0), W = V(0, 0, 0), POLE = V(0, 0, 0), M = new THREE.Matrix4(), I = new THREE.Quaternion(), U = 0.27, Q = 0.27, sin = Math.sin;
  let time = 0, swing = 0;
  const bend = (a, b, u, l, pole) => { D.subVectors(b, a); let len = D.length(); D.divideScalar(len || 1); len = Math.min((u + l) * 0.997, Math.max(0.12, len)); B.copy(a).addScaledVector(D, len); const c = Math.acos(THREE.MathUtils.clamp((u * u + len * len - l * l) / (2 * u * len), -1, 1)); POLE.copy(pole).addScaledVector(D, -pole.dot(D)).normalize(); K.copy(a).addScaledVector(D, Math.cos(c) * u).addScaledVector(POLE, sin(c) * u); };
  const down = BALL.clone().sub(CHEST).normalize(), along = V(1, 0, 0), dir = a => V(0, 0, 0).addScaledVector(down, Math.cos(a)).addScaledVector(along, sin(a));
  function pose(dt, { back = 0, through = 0, putt = false } = {}, rest) {
    time += dt; const goal = through > 0 ? -through * (putt ? 0.45 : 2.25) : back * (putt ? 0.45 : 2.05); swing += (goal - swing) * Math.min(1, dt * (through > 0 ? 22 : 12)); const big = putt ? 0 : swing / 2.1;
    body.position.set(-0.04 * -big, -0.035 + 0.004 * sin(time * 1.8), 0); body.rotation.set(0, 0, 0); pelvis.rotation.set(-0.10, -0.38 * big, 0); torso.rotation.set(-0.20, -0.62 * big, 0); head.rotation.set(-0.12, 0.80 * Math.max(0, big) + 0.55 * Math.max(0, -big - 0.3), 0); // eyes on the ball, then after it
    if (rest) { body.position.set(0, 0, 0); for (const g of [pelvis, torso, head]) g.rotation.set(0, 0, 0); }
    body.updateMatrix(); pelvis.updateMatrix(); torso.updateMatrix(); M.copy(body.matrix).invert();
    for (const L of legs) {
      const x = L.s * (rest ? 0.17 : 0.20); L.foot.position.set(x, 0, 0); L.foot.rotation.set(0, -L.s * 0.16, 0); if (!rest && L.s > 0 && big < -0.3) { L.foot.rotation.x = 0.9 * (big + 0.3); L.foot.position.y = -0.05 * (big + 0.3); } // the back heel comes up
      W.set(0, 0.13, 0.03).applyEuler(L.foot.rotation).add(L.foot.position).applyMatrix4(M); A.set(L.s * (rest ? 0.13 : 0.11), HIP - 0.02, 0); bend(A, W.clone(), U, Q, V(L.s * 0.25, 0, -1));
      L.thigh.position.copy(A); L.thigh.quaternion.setFromUnitVectors(DOWN, W.subVectors(K, A).normalize()); L.shin.position.copy(K); L.shin.quaternion.setFromUnitVectors(DOWN, W.subVectors(B, K).normalize());
    }
    if (rest) { for (const q of arms) { q.upper.rotation.set(0, 0, q.s * 0.95); q.fore.rotation.set(0, 0, 0); q.hand.rotation.set(0, 0, 0); } }
    else {
      const h = dir(swing).multiplyScalar(REACH).add(CHEST), cock = putt ? 0 : Math.sign(swing) * Math.min(1.35, Math.abs(swing) * 0.85), c = dir(swing + cock); club.position.copy(h); club.quaternion.setFromUnitVectors(DOWN, c);
      M.multiplyMatrices(body.matrix, pelvis.matrix).multiply(torso.matrix).invert();
      for (const q of arms) { W.copy(h).addScaledVector(c, q.s > 0 ? 0.07 : -0.03).applyMatrix4(M); A.copy(q.upper.position); bend(A, W.clone(), 0.25, 0.29, V(q.s * 0.7, -0.6, 0.5)); q.upper.quaternion.setFromUnitVectors(DOWN, W.subVectors(K, A).normalize()); I.copy(q.upper.quaternion).invert(); q.fore.quaternion.setFromUnitVectors(DOWN, W.subVectors(B, K).normalize().applyQuaternion(I)); q.hand.rotation.set(0.1, 0, 0); }
    }
    tail.forEach((g, i) => g.rotation.set(rest ? 0 : [0.55, -0.10, -0.25, -0.32, -0.35, -0.30, 0.10, 0.35][i], rest ? 0 : 0.10 * sin(time * 1.6 - i * 0.55), 0));
  }

  // ---- the skin, made once with arms and legs apart
  pose(0, {}, true);
  const plush = solidMaterial(0), shiny = solidMaterial(0.55), C = Object.fromEntries(Object.entries({ FUR, DEEP, PALE, NAVY, WHITE }).map(([k, v]) => [k, new THREE.Color(v)])), ix = (...l) => new Set(l.map(g => g.userData.i));
  const HEAD = ix(head), TRUNK = ix(pelvis, torso), UPPER = ix(...arms.map(a => a.upper)), HAND = ix(...arms.map(a => a.hand)), FOOT = ix(...legs.map(l => l.foot)), TAIL = ix(...tail.slice(6)), step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const api = buildSkin({
      rig, bones, flesh, mat: plush, cell: 0.0175, lo: [-0.80, -0.04, -0.40], n: [92, 112, 84], soft: () => 0.035, mellow: 6,
      colour(tone, b, p, q) {
        tone.copy(C.FUR);
        if (HEAD.has(b)) { const m = Math.hypot(q.x / 0.175, (q.y - 0.055) / 0.150, (q.z + 0.27) / 0.150); tone.lerp(C.PALE, 1 - step(0.92, 1.06, m)); const e = Math.hypot((Math.abs(q.x) - 0.218) / 0.060, (q.y - 0.445) / 0.066); if (q.z < 0.02 && q.y > 0.36) tone.lerp(C.DEEP, 1 - step(0.8, 1.05, e)); }
        const shirt = TRUNK.has(b) ? p.y > 0.735 && p.y < 1.265 : UPPER.has(b) && q.y > -0.165;
        if (shirt) { tone.copy(C.NAVY); tone.lerp(C.WHITE, TRUNK.has(b) ? 1 - step(0.758, 0.788, p.y) : 1 - step(0.020, 0.042, Math.abs(q.y + 0.110))); }
        if (FOOT.has(b)) tone.lerp(C.PALE, 1 - step(-0.16, -0.12, q.z)); if (HAND.has(b)) tone.lerp(C.PALE, 1 - step(-0.13, -0.10, q.y)); if (TAIL.has(b)) tone.copy(C.DEEP);
      },
    }), { field } = api;
  // ---- the face: set on the surface of the head
  const T = V(0, 0, 0), at = (x, y) => { for (let z = -0.42; z < 0; z += 0.002) { T.set(x, y, z).applyMatrix4(head.matrixWorld); if (field(T.x, T.y, T.z) < 0) return z; } return -0.2; };
  const hard = (list, m) => { const q = new THREE.Mesh(join(list), m); q.frustumCulled = false; head.add(q); }, eye = s => {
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
  return { rig, update(dt, o) { pose(dt, o); if (rig.visible) api.update(); } };
}
