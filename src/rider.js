// rider.js: the other character, a football player on an electric scooter with the ball tucked under one arm.
// On the golf course the scooter and ball stay behind and it plays with a club; at the Snow Bowl it skis.
//
// Uniform from photographs of Middlebury home games: navy jersey and pants, white numerals, belt, socks and gloves, navy
// helmet with white wings and stripes. The number is 00, so it is nobody's in particular; no logo, lettering or likeness.
// Both feet stay on the deck: a motor in the back wheel does the work. The player tucks in when going flat out and leans
// into turns. Everything faces -z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidMaterial, paint } from './look.js';
import { buildSkin } from './skin.js';
import { ironShape } from './golfer.js';

const NAVY = '#13264d', WHITE = '#dfe0e2', STEEL = '#8d9299', BLACK = '#17181b', LEATHER = '#6e3a20', WHEEL = 0.112, GLOW = '#7cc4ff', DECK = 0.125;
const join = list => mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), DOWN = V(0, -1, 0);
const tube = (pts, r, hex, closed = false) => paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p)), closed), pts.length * 8, r, 8, closed), hex);
const rod = (a, b, r, hex) => { const d = V(...b).sub(V(...a)), l = d.length(); return paint(new THREE.CylinderGeometry(r, r, l, 14).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(l))).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex); };

// one ski: waisted, turned up at the tip, lying along z with the foot at the middle
export function skiShape(length, width, hex) {
  const g = new THREE.BoxGeometry(width, 0.022, length, 2, 1, 26), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getZ(i) / length, tip = Math.max(0, -t - 0.36) / 0.14, tail = Math.max(0, t - 0.44) / 0.06; p.setX(i, p.getX(i) * (0.74 + 1.5 * Math.min(0.17, t * t * 1.4)) * (1 - 0.85 * tip * tip) * (1 - 0.35 * tail)); p.setY(i, p.getY(i) + 0.13 * tip * tip + 0.02 * tail); }
  g.computeVertexNormals(); return join([paint(g, hex), paint(new THREE.BoxGeometry(width * 0.72, 0.03, 0.30).translate(0, 0.024, 0.0), BLACK)]);
}

export function createRider(kit = 'scooter') { // or 'ski': on skis with poles (ski.js); or 'golf': on foot with a club (golf.js)
  const ski = kit === 'ski', golf = kit === 'golf', scoot = kit === 'scooter';
  const rig = new THREE.Group(), lean = new THREE.Group(), bones = [], flesh = [], cloth = solidMaterial(0), shiny = solidMaterial(0.4); rig.add(lean);
  const hard = (g, to, m = shiny) => { const q = new THREE.Mesh(g, m); q.frustumCulled = false; to.add(q); return q; };
  const bone = parent => { const g = new THREE.Group(); parent.add(g); g.userData.i = bones.push(g) - 1; return g; };
  const put = (b, a, c, ra, rb, w = 1, k = 0.04) => flesh.push({ b: b.userData.i, a, c, ra, rb, w, k });

  // ---- the scooter: deck, back fender, and everything that turns with the bars
  const steer = new THREE.Group(), front = new THREE.Group(), back = new THREE.Group(); lean.add(steer, back); steer.add(front); steer.position.set(0, 0, -0.44); front.position.set(0, WHEEL, 0); back.position.set(0, WHEEL, 0.40);
  const deck = new THREE.Shape(); deck.moveTo(-0.055, -0.34); deck.lineTo(0.055, -0.34); deck.quadraticCurveTo(0.082, -0.30, 0.082, -0.2); deck.lineTo(0.082, 0.22); deck.quadraticCurveTo(0.08, 0.31, 0.04, 0.33); deck.lineTo(-0.04, 0.33); deck.quadraticCurveTo(-0.08, 0.31, -0.082, 0.22); deck.lineTo(-0.082, -0.2); deck.quadraticCurveTo(-0.082, -0.30, -0.055, -0.34);
  const plate = (h, y, hex, s = 1) => paint(new THREE.ExtrudeGeometry(deck, { depth: h, bevelEnabled: false, curveSegments: 8 }).rotateX(Math.PI / 2).scale(s, 1, s).translate(0, y, 0), hex);
  if (scoot) hard(join([plate(0.055, DECK - 0.004, BLACK, 1.12), plate(0.012, DECK - 0.036, GLOW, 1.14), plate(0.006, DECK, '#2b2d31', 1.02), rod([0, 0.105, -0.31], [0, 0.26, -0.425], 0.019, STEEL), rod([-0.032, 0.105, 0.30], [-0.032, WHEEL, 0.40], 0.009, STEEL), rod([0.032, 0.105, 0.30], [0.032, WHEEL, 0.40], 0.009, STEEL),
    paint(new THREE.CylinderGeometry(0.128, 0.128, 0.066, 20, 1, true, -0.5, 1.6).rotateZ(Math.PI / 2).translate(0, WHEEL, 0.40), NAVY), paint(new THREE.BoxGeometry(0.05, 0.022, 0.012).translate(0, 0.20, 0.512), '#ff2a22')]), lean).material.side = THREE.DoubleSide;
  const BAR = 1.0, GRIP = 0.10; // the stem rakes back toward the rider
  if (scoot) hard(join([rod([0, 0.21, 0.012], [0, BAR, GRIP], 0.024, BLACK), rod([0, 0.24, 0.015], [0, 0.50, 0.042], 0.031, NAVY), paint(new THREE.BoxGeometry(0.10, 0.055, 0.03).rotateX(-0.7).translate(0, BAR + 0.02, GRIP - 0.005), BLACK), paint(new THREE.BoxGeometry(0.075, 0.035, 0.004).rotateX(-0.7).translate(0, BAR + 0.034, GRIP + 0.008), GLOW), paint(new THREE.CylinderGeometry(0.036, 0.030, 0.05, 18).rotateX(Math.PI / 2).translate(0, 0.84, 0.045), BLACK), paint(new THREE.CylinderGeometry(0.030, 0.030, 0.006, 18).rotateX(Math.PI / 2).translate(0, 0.84, 0.018), '#fffbe8'), rod([-0.27, BAR, GRIP], [0.27, BAR, GRIP], 0.0125, STEEL), rod([-0.28, BAR, GRIP], [-0.16, BAR, GRIP], 0.018, BLACK), rod([0.16, BAR, GRIP], [0.28, BAR, GRIP], 0.018, BLACK),
    rod([-0.03, 0.225, 0.013], [-0.03, WHEEL, 0], 0.009, STEEL), rod([0.03, 0.225, 0.013], [0.03, WHEEL, 0], 0.009, STEEL), rod([-0.036, 0.225, 0.013], [0.036, 0.225, 0.013], 0.013, STEEL)]), steer);
  const wheel = () => join([paint(new THREE.TorusGeometry(WHEEL - 0.024, 0.024, 12, 32).rotateY(Math.PI / 2), BLACK), rod([-0.024, 0, 0], [0.024, 0, 0], 0.058, STEEL), rod([-0.028, 0, 0], [0.028, 0, 0], 0.02, NAVY), ...[0, 1, 2, 3, 4].map(i => { const a = i * 1.2566; return rod([0, 0, 0], [0, Math.cos(a) * 0.08, Math.sin(a) * 0.08], 0.0085, WHITE); })]);
  if (scoot) { hard(wheel(), front); hard(wheel(), back); }

  // ---- the player
  const pelvis = bone(lean), torso = bone(pelvis), head = new THREE.Group(); torso.position.set(0, 0.07, 0); torso.add(head); head.position.set(0, 0.655, -0.025);
  put(pelvis, [-0.075, -0.01, 0.01], [0.075, -0.01, 0.01], 0.128, 0.128, 1, 0.08); put(torso, [0, 0.0, 0], [0, 0.26, 0], 0.128, 0.150, 1.22, 0.10);
  for (const s of [-1, 1]) { put(torso, [s * 0.07, 0.30, -0.02], [s * 0.09, 0.40, -0.005], 0.135, 0.125, 1, 0.08); put(torso, [s * 0.08, 0.475, 0], [s * 0.225, 0.450, 0], 0.098, 0.094, 1, 0.05); }
  put(torso, [0, 0.50, 0], [0, 0.59, -0.02], 0.07, 0.062, 1, 0.05);
  const side = s => {
    const L = { s, thigh: bone(lean), shin: bone(lean), foot: bone(lean), upper: bone(lean), fore: bone(lean), hand: bone(lean) };
    put(L.thigh, [0, 0.0, 0.005], [0, -0.22, 0], 0.112, 0.084, 1, 0.05); put(L.thigh, [0, -0.22, 0], [0, -0.43, 0], 0.084, 0.064, 1, 0.04);
    put(L.shin, [0, 0, 0], [0, -0.15, 0.018], 0.062, 0.062, 1, 0.04); put(L.shin, [0, -0.15, 0.018], [0, -0.41, 0], 0.060, 0.040, 1, 0.04);
    put(L.foot, [0, 0.048, 0.055], [0, 0.040, -0.145], 0.045, 0.037, 1.12, 0.03); put(L.foot, [0, 0.10, 0.02], [0, 0.055, -0.04], 0.044, 0.045, 1, 0.03);
    put(L.upper, [0, 0.01, 0], [0, -0.13, 0], 0.084, 0.074, 1, 0.04); put(L.upper, [0, -0.13, 0], [0, -0.29, 0], 0.062, 0.050, 1, 0.012); put(L.fore, [0, 0, 0], [0, -0.09, 0], 0.052, 0.054, 1, 0.03); put(L.fore, [0, -0.09, 0], [0, -0.25, 0], 0.053, 0.036, 1, 0.03);
    put(L.hand, [-0.022, -0.02, 0], [0.022, -0.02, 0], 0.040, 0.040, 1, 0.025); put(L.hand, [-0.028, -0.052, -0.018], [0.028, -0.052, -0.018], 0.027, 0.027, 1, 0.02);
    return L;
  };
  const left = side(-1), right = side(1);
  const gear = []; if (ski) for (const L of [left, right]) { const m = hard(skiShape(1.66, 0.092, NAVY), L.foot); m.position.y = -0.045; gear.push(m, hard(join([rod([0, -0.03, 0.02], [0, -1.02, 0.42], 0.008, STEEL), rod([0, 0.05, -0.01], [0, -0.09, 0.044], 0.017, BLACK), paint(new THREE.CylinderGeometry(0.045, 0.045, 0.008, 14).rotateX(0.38).translate(0, -0.94, 0.388), BLACK)]), L.hand)); }

  const A = V(0, 0, 0), B = V(0, 0, 0), D = V(0, 0, 0), K = V(0, 0, 0), W = V(0, 0, 0), M = new THREE.Matrix4(), E = new THREE.Euler();
  const limb = (up, low, a, b, u, l, pole) => { // two bones from a to b, bending toward pole; returns where the end really got to
    D.subVectors(b, a); let len = D.length(); D.divideScalar(len || 1); len = Math.min((u + l) * 0.998, Math.max(0.12, len)); B.copy(a).addScaledVector(D, len);
    const c = Math.acos(THREE.MathUtils.clamp((u * u + len * len - l * l) / (2 * u * len), -1, 1)); W.copy(pole).addScaledVector(D, -pole.dot(D)).normalize(); K.copy(a).addScaledVector(D, Math.cos(c) * u).addScaledVector(W, Math.sin(c) * u);
    up.position.copy(a); up.quaternion.setFromUnitVectors(DOWN, W.subVectors(K, a).normalize()); low.position.copy(K); low.quaternion.setFromUnitVectors(DOWN, W.subVectors(B, K).normalize()); return B;
  };
  const leg = (L, x, y, z, turn, tip, out) => { L.foot.position.set(x, y, z); L.foot.rotation.set(tip, turn, 0); A.set(L.s * 0.092, -0.03, 0.01).applyMatrix4(pelvis.matrix); W.set(0, 0.10, 0.015).applyEuler(L.foot.rotation).add(L.foot.position); limb(L.thigh, L.shin, A, W.clone(), 0.44, 0.43, V(out, 0.1, -1)); };
  let phase = 0, push = 0, tuck = 0, bend = 0, bank = 0, air = 0, time = 0;
  const ease = (v, to, k) => v + (to - v) * Math.min(1, k);

  function glide(dt, o) { // on skis: knees and ankles flexed, hands ahead; tucked when going flat out; or sitting on the chair
    time += dt; tuck = ease(tuck, o.tuck ? 1 : 0, dt * 4); bend = ease(bend, o.brake ? 1 : 0, dt * 6); air = ease(air, o.air ? 1 : 0, dt * 9); const sit = o.sit ? 1 : 0, sled = o.sit === 'sled'; for (const m of gear) m.visible = !sled; const wide = 0.105 + bend * 0.12, turn = THREE.MathUtils.clamp(o.dyaw * 0.35, -1, 1); bank = ease(bank, turn, dt * 6);
    pelvis.position.set(0, sit ? 0.60 : 0.86 - tuck * 0.20 - air * 0.08 - Math.abs(bank) * 0.06 + 0.012 * Math.sin(time * 7) * Math.min(1, o.speed / 12), sit ? 0.10 : 0.13 + tuck * 0.10); pelvis.rotation.set(sit ? 0.05 : -0.42 - tuck * 0.35, -bank * 0.12, 0);
    torso.rotation.set(sit ? -0.05 : -0.22 - tuck * 0.42, bank * 0.16, bank * 0.22); pelvis.updateMatrix(); torso.updateMatrix(); M.multiplyMatrices(pelvis.matrix, torso.matrix);
    head.rotation.set(sit ? 0.05 : 0.46 + tuck * 0.58, bank * 0.25 + (sit ? 0.4 * Math.sin(time * 0.5) : 0), -bank * 0.2);
    if (sled) { pelvis.position.set(0, 0.84, 0.36); pelvis.rotation.set(-0.12, 0, 0); torso.rotation.set(-0.30, 0, bank * -0.18); head.rotation.set(0.34, bank * -0.3, 0); pelvis.updateMatrix(); torso.updateMatrix(); M.multiplyMatrices(pelvis.matrix, torso.matrix); } // astride the snowmobile
    for (const L of [left, right]) {
      if (sled) leg(L, L.s * 0.34, 0.30, -0.16, L.s * -0.08, 0, L.s * 0.5); else if (sit) leg(L, L.s * 0.13, 0.10, -0.42, 0, 0.12, L.s * 0.1); else leg(L, L.s * wide, 0.05, 0.02 - L.s * bank * 0.10, L.s * bend * 0.24, 0, L.s * 0.12);
      A.set(L.s * 0.225, 0.435, 0).applyMatrix4(M); limb(L.upper, L.fore, A, sled ? V(L.s * 0.35, 1.07 - bank * L.s * 0.02, -0.10 + bank * L.s * 0.10) : sit ? V(L.s * 0.20, 0.72, -0.22) : V(L.s * (0.36 - tuck * 0.22), 0.98 - tuck * 0.10, -0.38 - tuck * 0.10), 0.29, 0.26, V(L.s * 0.8, -0.5, 0.5));
      L.hand.position.copy(B); L.hand.rotation.set(sit ? 0.9 : 0.50 + tuck * 0.85, L.s * -0.12, 0);
    }
  }
  // ---- golf: the ball in front, the hole off the left shoulder. The hands swing round a point at the breastbone, the club
  // hinges at the wrists, and hips, shoulders and back heel follow. o: { back 0..1, through 0..1, putt }
  const CHEST = V(0, 1.33, -0.20), REACH = 0.50, TEE = V(0, 0.02, -0.84), LONG = CHEST.distanceTo(TEE) - REACH, club = new THREE.Group(), fall = TEE.clone().sub(CHEST).normalize(), H = V(0, 0, 0), C = V(0, 0, 0); let swing = 0;
  if (golf) { hard(ironShape(LONG), club); lean.add(club); }
  function address(dt, { back = 0, through = 0, putt = false }) {
    time += dt; const goal = through > 0 ? -through * (putt ? 0.45 : 2.25) : back * (putt ? 0.45 : 2.05); swing += (goal - swing) * Math.min(1, dt * (through > 0 ? 22 : 12)); const big = putt ? 0 : swing / 2.1, on = Math.max(0, -big);
    pelvis.position.set(-0.07 * on, 0.90 + 0.03 * on + 0.003 * Math.sin(time * 1.8), 0.10 - 0.05 * on); pelvis.rotation.set(-0.26 + 0.14 * on, -0.45 * big, 0); torso.rotation.set(-0.24 + 0.14 * on, -0.75 * big, 0); head.rotation.set(-0.10 + 0.20 * on, 1.0 * Math.max(0, big) + 0.7 * Math.max(0, on - 0.3), 0);
    pelvis.updateMatrix(); torso.updateMatrix(); M.multiplyMatrices(pelvis.matrix, torso.matrix);
    const heel = Math.max(0, on - 0.3); leg(left, -0.23, 0, 0, 0.22, 0, -0.15); leg(right, 0.23, 0.02 * heel, 0, -0.12 + 0.5 * heel, -0.9 * heel, 0.15);
    H.copy(fall).multiplyScalar(Math.cos(swing)).addScaledVector(V(1, 0, 0), Math.sin(swing)); club.position.copy(CHEST).addScaledVector(H, REACH); const c = swing + (putt ? 0 : Math.sign(swing) * Math.min(1.35, Math.abs(swing) * 0.85)); C.copy(fall).multiplyScalar(Math.cos(c)).addScaledVector(V(1, 0, 0), Math.sin(c)); club.quaternion.setFromUnitVectors(DOWN, C);
    for (const L of [left, right]) { A.set(L.s * 0.225, 0.435, 0).applyMatrix4(M); H.copy(club.position).addScaledVector(C, L.s > 0 ? 0.08 : 0); H.x += L.s * 0.012; limb(L.upper, L.fore, A, H, 0.29, 0.26, V(L.s * 0.7, -0.7, 0.4)); L.hand.position.copy(B); L.hand.quaternion.copy(L.fore.quaternion); }
  }
  function pose(dt, o, rest) {
    if (ski && !rest) return glide(dt, o);
    if (golf && !rest) return address(dt, o);
    time += dt; tuck = ease(tuck, o.speed > 8.5 ? 1 : 0, dt * 4); push = 0; air = ease(air, o.air ? 1 : 0, dt * 9);
    phase = push > 0.05 ? (phase + o.moved / 4.6) % 1 : 0; bank = ease(bank, THREE.MathUtils.clamp(o.dyaw * o.speed * 0.045, -0.38, 0.38), dt * 6);
    rig.position.y = -Math.min(o.sink, 0.12); rig.rotation.x = air * THREE.MathUtils.clamp(o.vy * 0.06, -0.2, 0.3); lean.rotation.z = bank; steer.rotation.y = THREE.MathUtils.clamp(o.dyaw * 0.10, -0.5, 0.5); front.rotation.x = back.rotation.x -= o.moved / WHEEL;
    // the pushing foot: swing forward to the ground, sweep back with it, step on again
    let fx = 0.030, fy = DECK, fz = 0.185, tip = 0, dip = 0; const s = x => x * x * (3 - 2 * x), p = phase;
    const G0 = 0.16, G1 = G0 + 0.52 / 4.6, G2 = 0.48; let gx = fx, gy = fy, gz = fz;
    if (p < G0) { const t = s(p / G0); gx = fx + (0.165 - fx) * Math.min(1, t * 1.6); gz = fz + (-0.12 - fz) * t; gy = DECK * (1 - t) + 0.10 * Math.sin(t * Math.PI); tip = 0.15 * t; dip = t; }
    else if (p < G1) { const t = (p - G0) / (G1 - G0); gx = 0.165; gy = 0; gz = -0.12 + 0.52 * t; tip = 0.15 - 0.75 * Math.max(0, t - 0.35); dip = 1; }
    else if (p < G2) { const t = s((p - G1) / (G2 - G1)); gx = 0.165 + (fx - 0.165) * Math.max(0, t * 1.5 - 0.5); gz = 0.40 + (fz - 0.40) * t; gy = DECK * t + 0.17 * Math.sin(t * Math.PI); tip = -0.5 * (1 - t); dip = 1 - t; }
    fx += (gx - fx) * push; fy += (gy - fy) * push; fz += (gz - fz) * push; tip *= push; dip *= push; bend = ease(bend, dip, dt * 12);
    pelvis.position.set(0.012 - bend * 0.03, 0.965 - bend * 0.055 - tuck * 0.15 - air * 0.10 + 0.004 * Math.sin(time * 1.8), 0.075 + tuck * 0.10); pelvis.rotation.set(-0.12 - bend * 0.14 - tuck * 0.30, 0.10, 0);
    torso.rotation.set(-0.14 - bend * 0.10 - tuck * 0.36, -0.14, -bank * 0.35);
    if (rest) { pelvis.position.set(0, 0.965, 0); pelvis.rotation.set(0, 0, 0); torso.rotation.set(0, 0, 0); }
    pelvis.updateMatrix(); torso.updateMatrix(); M.multiplyMatrices(pelvis.matrix, torso.matrix);
    head.rotation.set(0.22 + bend * 0.18 + tuck * 0.52, 0.04 + 0.5 * steer.rotation.y + (o.speed < 0.3 ? 0.35 * Math.sin(time * 0.45) * Math.sin(time * 0.19) : 0), -bank * 0.5);
    if (rest) { // arms and legs apart, so nothing melts together
      for (const L of [left, right]) { leg(L, L.s * 0.20, 0, 0, 0, 0, 0); A.set(L.s * 0.225, 0.435, 0).applyMatrix4(M); limb(L.upper, L.fore, A, V(L.s * 0.62, 1.05, 0), 0.29, 0.26, V(0, 0, 1)); L.hand.position.copy(B); L.hand.quaternion.copy(L.fore.quaternion); } return;
    }
    leg(left, -0.022, DECK, -0.075, 0.10, 0, -0.35); leg(right, fx, fy, fz, -0.18 * (1 - push), tip, 0.35);
    // right hand steers; the left arm keeps the ball
    steer.updateMatrix(); A.set(0.225, 0.435, 0).applyMatrix4(M); W.set(0.215, BAR + 0.035, GRIP + 0.035).applyMatrix4(steer.matrix); limb(right.upper, right.fore, A, W.clone(), 0.29, 0.26, V(0.8, -0.5, 0.6)); right.hand.position.copy(B); right.hand.rotation.set(0.95, 0, 0);
    A.set(-0.225, 0.435, 0).applyMatrix4(M); limb(left.upper, left.fore, A, V(-0.235, 0.165, -0.235).applyMatrix4(M), 0.29, 0.26, V(-0.7, -0.4, 1)); left.hand.position.copy(B); left.hand.quaternion.copy(left.fore.quaternion).multiply(new THREE.Quaternion().setFromEuler(E.set(-0.6, 0, 0)));
  }

  const still = { moved: 0, speed: 0, dyaw: 0, sink: 0, vy: 0, air: false, going: false }; pose(0, still, true);
  const navy = new THREE.Color(NAVY), white = new THREE.Color(WHITE), black = new THREE.Color(BLACK), is = (b, ...l) => l.some(g => g.userData.i === b);
  const skin = buildSkin({
    rig, bones, flesh, mat: cloth, cell: 0.0155, lo: [-0.79, -0.03, -0.24], n: [103, 110, 32], soft: () => 0.03,
    colour(tone, b, p, q) { // white: belt, sleeves below the jersey, gloves, socks, shoes
      tone.copy(navy);
      if (is(b, pelvis, torso) && Math.abs(p.y - 1.045) < 0.021) tone.copy(white);
      if (is(b, left.upper, right.upper) && q.y < -0.150 || is(b, left.fore, right.fore, left.hand, right.hand)) tone.copy(white);
      if (is(b, left.shin, right.shin) && q.y < -0.09 || is(b, left.foot, right.foot)) tone.copy(white); if (is(b, left.foot, right.foot) && q.y < 0.018) tone.copy(black);
    },
  });
  // numerals: block zeros laid on the jersey, front and back
  const top = torso.getWorldPosition(V(0, 0, 0)), P = [], N = [], zero = (cx, cy, w, h, t, dir) => {
    const ring = q => { const x = w / 2 - q, y = h / 2 - q, c = 0.026 - q * 0.45; return [[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]]; }, a = ring(0), b = ring(t);
    const lay = (x, y) => { let z = dir * 0.30; for (; dir * z > 0; z -= dir * 0.002) if (skin.field(cx + x + top.x, cy + y + top.y, z + top.z) < 0) break; return [cx + x, cy + y, z + dir * 0.006]; };
    for (let i = 0; i < 8; i++) { const j = (i + 1) % 8, m = 5; for (let u = 0; u < m; u++) for (let v = 0; v < 2; v++) { const at = (s, r) => { const o = [0, 1].map(k => a[i][k] + (a[j][k] - a[i][k]) * s), n = [0, 1].map(k => b[i][k] + (b[j][k] - b[i][k]) * s); return lay(o[0] + (n[0] - o[0]) * r, o[1] + (n[1] - o[1]) * r); }; const q = [at(u / m, v / 2), at((u + 1) / m, v / 2), at((u + 1) / m, (v + 1) / 2), at(u / m, (v + 1) / 2)]; for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...q[k]); N.push(q[k][0] * 2.2, 0.1, dir); } } }
  };
  for (const s of [-1, 1]) { zero(s * 0.073, 0.285, 0.118, 0.20, 0.032, -1); zero(s * 0.082, 0.300, 0.132, 0.235, 0.036, 1); }
  const num = new THREE.BufferGeometry(); num.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); num.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); num.computeBoundingSphere(); const numMat = solidMaterial(0); numMat.side = THREE.DoubleSide; hard(paint(num, WHITE), torso, numMat);

  // helmet: a shell with the face cut out, painted wings and three stripes, a dark visor and a white mask
  const shell = new THREE.SphereGeometry(1, 96, 72), sp = shell.attributes.position, sc = new Float32Array(sp.count * 3), keep = [], cut = (x, y, z) => z < -0.28 && y < 0.30 && y > -1 && Math.abs(x) < 0.80 || y < -0.72;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i), brow = z < 0 && y > 0.25 && y < 0.50 + 0.10 * Math.abs(x) && z < -0.05, wing = y > 0.22 && y < 0.55 && z < 0.28 - 1.1 * (y - 0.22) && z > -0.62 && Math.abs(x) > 0.55;
    const lane = Math.abs(x) < 0.085 || Math.abs(Math.abs(x) - 0.36) < 0.075, stripe = lane && y > -0.25 && (z > -0.35 || y > 0.4), c = brow || wing || stripe ? white : navy; sc.set([c.r, c.g, c.b], i * 3); sp.setXYZ(i, x * 0.128, y * 0.137, z * 0.158);
  }
  shell.setAttribute('color', new THREE.BufferAttribute(sc, 3)); const ix = shell.index.array; for (let t = 0; t < ix.length; t += 3) { const m = [0, 1, 2].map(k => (sp.getX(ix[t + k]) + 0) / 0.128), y = [0, 1, 2].map(k => sp.getY(ix[t + k]) / 0.137), z = [0, 1, 2].map(k => sp.getZ(ix[t + k]) / 0.158); if (![0, 1, 2].every(k => cut(m[k], y[k], z[k]))) keep.push(ix[t], ix[t + 1], ix[t + 2]); }
  shell.setIndex(keep); shell.computeVertexNormals(); const helmet = solidMaterial(0.45); helmet.side = THREE.DoubleSide; hard(shell, head, helmet);
  const visor = new THREE.SphereGeometry(1, 40, 20, 0, Math.PI, 1.02, 0.75).rotateY(Math.PI).scale(0.115, 0.125, 0.150);
  hard(join([
    paint(new THREE.SphereGeometry(0.105, 24, 18).scale(0.95, 1.12, 1.05).translate(0, -0.012, 0.004), '#0d0e12'), paint(visor, '#0b0f1a'),
    ...[[-0.030, 0.176, 0.092], [-0.066, 0.186, 0.094], [-0.102, 0.178, 0.086]].map(([y, z, x]) => tube([[-0.112, y + 0.012, -0.055], [-x, y, -z * 0.80], [-0.040, y - 0.004, -z], [0.040, y - 0.004, -z], [x, y, -z * 0.80], [0.112, y + 0.012, -0.055]], 0.0052, WHITE)),
    ...[-1, 1].flatMap(s => [tube([[s * 0.036, -0.030, -0.177], [s * 0.036, -0.068, -0.187], [s * 0.034, -0.106, -0.179]], 0.0050, WHITE), tube([[s * 0.108, 0.030, -0.080], [s * 0.112, -0.030, -0.060], [s * 0.108, -0.092, -0.060]], 0.0052, WHITE), tube([[s * 0.108, -0.070, -0.020], [s * 0.070, -0.118, -0.085], [0, -0.126, -0.115]], 0.0055, WHITE)]),
    paint(new THREE.SphereGeometry(0.030, 14, 10).scale(1.1, 0.7, 0.7).translate(0, -0.124, -0.112), WHITE),
  ]), head);
  if (scoot) {
  const ball = new THREE.SphereGeometry(1, 28, 18), bp = ball.attributes.position; for (let i = 0; i < bp.count; i++) { const y = bp.getY(i), r = Math.pow(Math.max(0, 1 - y * y), 0.28); bp.setXYZ(i, bp.getX(i) * r * 0.083, y * 0.142, bp.getZ(i) * r * 0.083); } ball.computeVertexNormals(); // pointed ends
  const held = new THREE.Group(); held.position.set(-0.262, 0.215, -0.115); held.rotation.set(1.25, 0, 0.12); torso.add(held);
  hard(join([paint(ball, LEATHER), ...[-0.03, -0.015, 0, 0.015, 0.03].map(y => rod([-0.0805, y, 0.012], [-0.0805, y, -0.012], 0.0028, WHITE)), rod([-0.0820, -0.04, 0], [-0.0820, 0.04, 0], 0.0026, WHITE)]), held);
  }

  return { rig, update(dt, o) { pose(dt, { ...o, going: o.going ?? true }); if (rig.visible) skin.update(); } };
}
