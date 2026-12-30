// stadium.js: Youngman Field at Alumni Stadium. The plan is traced from the state's aerial, the heights are the USGS laser
// scan's, and the look follows the college's drone photograph of September 2026: concrete tiers with plank seats bent
// in at both ends, two tunnels under the top deck, the white gabled press box with its arch, light towers, scoreboards.
// Also the two ball diamonds' dugouts and stands. Drawn with the buildings' material, and solid.
const FLOOR = -1.35, WALK = 4.78, DECK = 8.16;
const mix = (a, b, t) => a + (b - a) * t, on = (l, t) => [mix(l[0][0], l[1][0], t), mix(l[0][1], l[1][1], t)];

// The ground under the tiers is lowered before the terrain is built, so it never shows through the seats.
export function lowerGround(t) {
  for (let j = 0; j < t.nz; j++) for (let i = 0; i < t.nx; i++) { const x = t.x0 + i * t.dx, z = t.z0 + j * t.dz; if (x < -273 || x > -247 || z < 767 || z > 857) continue; t.h[j * t.nx + i] = x > -258 ? FLOOR : x > -266 ? 3.3 : 7.6; }
}

export function buildStadium({ hex, prism, bar, face, solids, batch, heightAt }) {
  batch(-262, 812); const conc = hex('#b3ada1'), pale = hex('#c4beb2'), stair = hex('#cfcabf'), plank = hex('#b7a08c'), white = hex('#f1f2f0'), dark = hex('#20262c'), glass = hex('#39444e'), rail = hex('#9aa3a8'), green = hex('#8cc4a6'), steel = hex('#a9b0b4');
  // three panels of seats, north, middle and south: each line runs from its north end to its south end
  const P = [
    { front: [[-245.9, 767.0], [-250.0, 794.6]], back: [[-257.9, 768.2], [-261.3, 794.6]], up0: [[-260.3, 769.3], [-263.8, 790.8]], up1: [[-267.0, 769.9], [-270.0, 790.8]], deck: [[-269.6, 770.0], [-272.6, 788.0]], cuts: [0.30, 0.64], round: 0 },
    { front: [[-250.0, 794.6], [-250.0, 828.2]], back: [[-261.3, 794.6], [-261.3, 828.2]], up0: [[-264.2, 795.0], [-264.2, 827.8]], up1: [[-270.0, 795.0], [-270.0, 827.8]], cuts: [0, 0.31, 0.67, 1] },
    { front: [[-250.0, 828.2], [-245.7, 855.6]], back: [[-261.3, 828.2], [-257.7, 854.0]], up0: [[-263.8, 832.0], [-260.1, 853.6]], up1: [[-270.0, 832.0], [-266.8, 853.2]], deck: [[-272.6, 834.6], [-269.4, 853.0]], cuts: [0.33, 0.68], round: 1 },
  ];
  const tier = (front, back, n, y0, y1, cuts, round) => {
    const L = Math.hypot(front[1][0] - front[0][0], front[1][1] - front[0][1]), D = Math.hypot(back[0][0] - front[0][0], back[0][1] - front[0][1]), at = (d, t) => { const a = on(front, t), b = on(back, t); return [mix(a[0], b[0], d), mix(a[1], b[1], d)]; };
    for (let k = 0; k < n; k++) {
      const y = mix(y0, y1, k / (n - 1)), a = k / n, b = (k + 1) / n, r = 4.2, dep = Math.max(0, r - (a + b) / 2 * D), cut = (r - Math.sqrt(Math.max(0, r * r - dep * dep))) / L, t0 = round === 0 ? cut : 0, t1 = round === 1 ? 1 - cut : 1; // the front corner is rounded
      prism([at(a, t0), at(b, t0), at(b, t1), at(a, t1)], y - 2.2, y, conc, { top: pale });
      const gaps = cuts.map(c => [c - 0.6 / L, c + 0.6 / L]); let from = t0 + 0.25 / L; const s0 = a + (b - a) * 0.42, s1 = a + (b - a) * 0.80;
      for (const [g0, g1] of [...gaps, [t1 - 0.25 / L, 2]]) { if (g0 - from > 1 / L) { const M = Math.max(1, Math.round((g0 - from) * L / 6)); prism([at(s0, from), at(s1, from), at(s1, g0), at(s0, g0)], y + 0.36, y + 0.43, plank, { solid: false, under: true }); for (let m = 0; m <= M; m++) { const p = at((s0 + s1) / 2, mix(from, g0, 0.02 + 0.96 * m / M)); bar([p[0], y, p[1]], [p[0], y + 0.38, p[1]], 0.07, steel); } } from = Math.max(from, g1); } // plank seats
      for (const c of cuts) { const u0 = Math.max(t0, c - 0.55 / L), u1 = Math.min(t1, c + 0.55 / L); if (k < n - 1 && u1 > u0) prism([at(mix(a, b, 0.5), u0), at(b, u0), at(b, u1), at(mix(a, b, 0.5), u1)], y, y + (y1 - y0) / (n - 1) / 2, stair, { solid: false }); } // half steps
    }
    return at;
  };
  const fence = (pts, y, gap = 2) => { for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / gap)); for (const h of [0.35, 0.70, 1.05]) bar([a[0], y + h, a[1]], [b[0], y + h, b[1]], 0.04, rail); for (let k = 0; k <= n; k++) { const p = on([a, b], k / n); bar([p[0], y, p[1]], [p[0], y + 1.05, p[1]], 0.05, rail); } } };
  for (const p of P) {
    const lower = tier(p.front, p.back, 13, 0.50, 4.46, p.cuts, p.round), r = p.round;
    const F = []; for (let i = 0; i <= 14; i++) { let t = i / 14, d = 0; const L = 27.8, e = r === 0 ? t * L : r === 1 ? (1 - t) * L : 99; if (e < 4.2) d = (4.2 - Math.sqrt(4.2 ** 2 - (4.2 - e) ** 2)) / 12; F.push(lower(d, t)); }
    for (let i = 0; i < 14; i++) { const a = F[i], b = F[i + 1], x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z), n = [z / l * 0.25, -x / l * 0.25]; prism([a, b, [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]], FLOOR - 0.4, 0.95, conc, { top: pale }); } fence(F.filter((_, i) => i % 2 === 0), 0.95); // the wall at the front
    prism([on(p.back, 0), on(p.up0, 0), on(p.up0, 1), on(p.back, 1)], WALK - 2, WALK, conc, { top: hex('#cdbfa9') }); // the walk between the tiers
    const upper = tier(p.up0, p.up1, 6, 5.98, 7.86, p.cuts, -1); { const a = upper(0, 0), b = upper(0, 1); prism([a, b, [b[0] + 0.18, b[1]], [a[0] + 0.18, a[1]]], WALK - 1, 6.15, conc, { top: pale }); fence([a, b], 6.15); }
    for (const e of p.round === 0 ? [0] : p.round === 1 ? [1] : []) for (const [l0, l1] of [[p.front, p.back], [p.up0, p.up1]]) { const a = on(l0, e), b = on(l1, e), y = l0 === p.front ? [FLOOR, 4.9] : [WALK, DECK], s = e ? 0.25 : -0.25; const st = l0 === p.front ? on([a, b], 0.36) : a; prism([st, b, [b[0], b[1] + s], [st[0], st[1] + s]], FLOOR - 0.4, [l0 === p.front ? 2.6 : 6.6, y[1], y[1], l0 === p.front ? 2.6 : 6.6], conc, { top: pale }); fence([st, b], y[1] - 0.6); } // the end walls
    if (p.deck) prism([on(p.up1, 0), on(p.deck, 0), on(p.deck, 1), on(p.up1, 1)], DECK - 1.2, DECK, conc, { top: hex('#dcdcd6') });
  }
  prism([[-270, 790.8], [-277.2, 789.8], [-277.2, 833.4], [-270, 832.0]], DECK - 1.2, DECK, conc, { top: hex('#dcdcd6') }); prism([[-270, 790.8], [-272.8, 787.8], [-277.2, 789.8]], DECK - 1.2, DECK, conc, { top: hex('#dcdcd6') }); prism([[-270, 832], [-277.2, 833.4], [-272.8, 834.8]], DECK - 1.2, DECK, conc, { top: hex('#dcdcd6') }); // the top deck
  fence([[-269.9, 770.2], [-270.1, 790.6]].map((p, i) => [p[0] + (i ? 0 : 2.9), p[1]]), DECK); fence([[-270.1, 790.8], [-270.1, 832]], DECK); fence([[-270.1, 832.2], [-266.9, 853]], DECK);
  for (const [a, b] of [[789.8, 803], [821, 833.4]]) prism([[-277.2, a], [-277.7, a], [-277.7, b], [-277.2, b]], DECK - 1, 9.25, conc, { top: pale }); // planters behind it
  for (const [z0, z1] of [[790.8, 794.9], [827.9, 832.0]]) { // the tunnels: a ramp's width between two walls, a dark doorway under the deck
    prism([[-261.3, z0], [-270, z0], [-270, z1], [-261.3, z1]], WALK - 2, WALK, conc, { top: hex('#cdbfa9') }); for (const z of [z0, z1 - 0.2]) prism([[-264.2, z], [-270, z], [-270, z + 0.2], [-264.2, z + 0.2]], WALK, [6.4, 8.1, 8.1, 6.4], conc, { top: pale });
    face([[-269.95, WALK, z1 - 0.2], [-269.95, WALK, z0 + 0.2], [-269.95, 7.35, z0 + 0.2], [-269.95, 7.35, z1 - 0.2]], [1, 0, 0], dark); face([[-269.94, 7.35, z1], [-269.94, 7.35, z0], [-269.94, DECK, z0], [-269.94, DECK, z1]], [1, 0, 0], conc); solids.add([[[-270.3, z0], [-269.9, z0], [-269.9, z1], [-270.3, z1]]], WALK - 1, DECK); }
  for (const z of [783.5, 796.5, 799.5, 824, 827.5, 841]) { const x = z < 789 || z > 835 ? -270.4 : -274, y = DECK; bar([x, y, z], [x, y + 0.72, z], 0.08, rail); prism([[x - 0.45, z - 0.45], [x + 0.45, z - 0.45], [x + 0.45, z + 0.45], [x - 0.45, z + 0.45]], y + 0.72, y + 0.76, white, { solid: false, under: true }); solids.addTrunk(x, z, 0.4, y, y + 0.8); } // picnic tables

  // ---- the press box: a gable end toward the field, an arch through the middle
  const X0 = -279.6, X1 = -273.8, Z = 812, H = 8.8, EAVE = 12.6, TOP = 17.7, by = DECK, roof = z => TOP - (TOP - EAVE) * Math.abs(z - Z) / H, arch = z => Math.abs(z - Z) < 1.25 ? by + 1.9 + Math.sqrt(1.5625 - (z - Z) ** 2) : 0;
  for (const [x, n] of [[X1, 1], [X0, -1]]) {
    const wall = (z0, z1, lo0, lo1, hi0, hi1, c, o = 0) => { const X = x + n * o, q = [[X, lo1, z1], [X, lo0, z0], [X, hi0, z0], [X, hi1, z1]]; face(n > 0 ? q : [q[1], q[0], q[3], q[2]], [n, 0, 0], c); };
    for (let k = -44; k < 44; k++) { const z0 = Z + k * 0.2, z1 = z0 + 0.2, a = arch(z0 + 1e-4) || by, b = arch(z1 - 1e-4) || by, notch = (z, y) => Math.abs(z - Z) < 0.9 ? Math.min(y, TOP + 0.05 - Math.sqrt(0.81 - (z - Z) ** 2)) : y; const m = Math.abs(z0 + 0.1 - Z) < 1.25; if (!m) wall(z0, z1, by, by, by + 1, by + 1, conc, 0.03); wall(z0, z1, m ? a : by + 1, m ? b : by + 1, notch(z0, roof(z0)), notch(z1, roof(z1)), white); }
    const band = (z0, z1, y0, y1, n0, slant) => { const w = (z1 - z0) / n0; for (let k = 0; k < n0; k++) { const a = z0 + w * k + 0.07, b = z0 + w * (k + 1) - 0.07, m = (a + b) / 2, lim = z => (slant ? Math.min(y1, roof(z) - 0.42) : y1); if (lim(m) - y0 < 0.25) continue; wall(a, b, y0, y0, Math.max(y0, lim(a)), Math.max(y0, lim(b)), glass, 0.04); wall(m - 0.025, m + 0.025, y0, y0, Math.max(y0, lim(m)), Math.max(y0, lim(m)), white, 0.05); wall(a, b, mix(y0, lim(m), 0.5) - 0.025, mix(y0, lim(m), 0.5) + 0.0, mix(y0, lim(m), 0.5) + 0.03, mix(y0, lim(m), 0.5) + 0.03, white, 0.05); } };
    band(Z - 8.2, Z - 2.6, by + 1.7, by + 3.0, 4); band(Z + 2.6, Z + 8.2, by + 1.7, by + 3.0, 4); band(Z - 6.6, Z + 6.6, by + 4.5, by + 5.8, 9, true); band(Z - 3.7, Z + 3.7, by + 7.1, by + 8.3, 5, true);
  }
  for (const s of [-1, 1]) { // side walls, the passage's walls, and the roof with its overhang
    const z = Z + s * H, n = [0, 0, s], q = [[X0, by, z], [X1, by, z], [X1, EAVE, z], [X0, EAVE, z]]; face(s > 0 ? q : [q[1], q[0], q[3], q[2]], n, white);
    const p = Z + s * 1.25, w = [[X0, by, p], [X1, by, p], [X1, by + 1.9, p], [X0, by + 1.9, p]]; face(s < 0 ? w : [w[1], w[0], w[3], w[2]], [0, 0, -s], pale);
    const e = 0.55, k = (TOP - EAVE) / H, A = [X0 - 0.5, TOP + 0.14, Z + s * 0.7 - s * 0.7], len = Math.hypot(1, k), N = [0, 1 / len, s * k / len], out = Z + s * (H + e), yo = EAVE - e * k + 0.14, r = [[X0 - 0.5, yo, out], [X1 + 0.5, yo, out], [X1 + 0.5, A[1], Z], [X0 - 0.5, A[1], Z]]; face(s > 0 ? r : [r[1], r[0], r[3], r[2]], N, green); face((s > 0 ? [r[1], r[0], r[3], r[2]] : r).map(v => [v[0], v[1] - 0.14, v[2]]), N.map(v => -v), white);
    for (const x of [X0 - 0.5, X1 + 0.5]) bar([x, yo - 0.12, out], [x, A[1] - 0.12, Z], 0.10, white, 0.26); bar([X0 - 0.5, yo - 0.08, out], [X1 + 0.5, yo - 0.08, out], 0.1, white, 0.18);
    const side = s < 0 ? [[X0, Z - H], [X1, Z - H], [X1, Z - 1.25], [X0, Z - 1.25]] : [[X0, Z + 1.25], [X1, Z + 1.25], [X1, Z + H], [X0, Z + H]]; solids.add([side], by - 1, (x, z) => roof(z) + 0.15);
  }
  for (let k = 0; k < 10; k++) { const a = Math.PI * k / 10, b = Math.PI * (k + 1) / 10, p = t => [Z - Math.cos(t) * 1.25, by + 1.9 + Math.sin(t) * 1.25], u = p(a), v = p(b), m = (a + b) / 2; face([[X0, u[1], u[0]], [X0, v[1], v[0]], [X1, v[1], v[0]], [X1, u[1], u[0]]], [0, -Math.sin(m), Math.cos(m)], pale); } solids.add([[[X0, Z - 1.25], [X1, Z - 1.25], [X1, Z + 1.25], [X0, Z + 1.25]]], by + 3, (x, z) => roof(z) + 0.15);
  bar([X0 + 0.4, TOP + 0.05, Z], [X1 + 0.52, TOP + 0.05, Z], 0.95, dark, 0.35); for (const z of [798.5, 803.2, 820.8, 825.5]) { bar([-276.6, DECK, z], [-276.6, 17.5, z], 0.09, steel); solids.addTrunk(-276.6, z, 0.07, DECK, 17); } // the ridge vent; flagpoles

  // ---- light towers, scoreboards, the shed by the gate
  for (const [x, z] of [[-178.5, 753.5], [-178.5, 872.5], [-243.6, 750.5], [-243.6, 874.0]]) {
    batch(x, z); const y = heightAt(x, z), T = y + 24, s = x < -210 ? 1 : -1; bar([x, y - 0.5, z], [x, T, z], 0.42, steel); solids.addTrunk(x, z, 0.3, y - 1, T);
    for (const h of [0, 1.1]) { bar([x, T - 0.7 - h, z - 2.3], [x, T - 0.7 - h, z + 2.3], 0.14, steel); for (let k = 0; k < 6; k++) { const c = z - 2.2 + k * 0.88; bar([x + s * 0.15, T - 0.72 - h, c], [x + s * 0.75, T - 1.0 - h, c], 0.52, hex('#c9ced1'), 0.3); } }
  }
  for (const [x, z, s] of [[-192.5, 746.0, 1], [-192.5, 876.8, -1]]) {
    batch(x, z); const y = heightAt(x, z), navy = hex('#14234a'), amber = hex('#d8902c'), W = 4.3, Y0 = y + 2.2, Y1 = y + 6.2, at = (a, b, h0, h1, c, o) => { const Zf = z + s * o, q = [[x + a, h0, Zf], [x + b, h0, Zf], [x + b, h1, Zf], [x + a, h1, Zf]]; face(s > 0 ? q : [q[1], q[0], q[3], q[2]], [0, 0, s], c); };
    for (const o of [-2.6, 2.6]) { bar([x + o, y - 0.5, z], [x + o, Y1 - 0.2, z], 0.32, hex('#23272b')); solids.addTrunk(x + o, z, 0.25, y - 1, Y1); } prism([[x - W, z - 0.2], [x + W, z - 0.2], [x + W, z + 0.2], [x - W, z + 0.2]], Y0, Y1, navy, { solid: false, under: true }); solids.add([[[x - W, z - 0.2], [x + W, z - 0.2], [x + W, z + 0.2], [x - W, z + 0.2]]], Y0, Y1);
    const box = (a, b, h0, h1) => { at(a, b, Y0 + h0, Y0 + h1, dark, 0.22); const n = Math.max(1, Math.round((b - a) / 0.55)), w = (b - a) / n; for (let k = 0; k < n; k++) { const p = a + w * k + 0.12, r = a + w * (k + 1) - 0.12; for (const [i, j, u, v] of [[p, p + 0.07, 0.12, 1], [r - 0.07, r, 0.12, 1], [p, r, 0.12, 0.2], [p, r, 0.92, 1]]) at(i, j, Y0 + mix(h0, h1, u * 0.88), Y0 + mix(h0, h1, v * 0.88), amber, 0.24); } }; // all zeros: nobody has kicked off
    box(-3.7, -2.4, 2.0, 3.2); box(2.4, 3.7, 2.0, 3.2); box(-1.2, 1.2, 2.2, 3.4); box(-0.3, 0.3, 0.9, 1.7); box(-3.5, -2.9, 0.4, 1.2); box(2.9, 3.5, 0.4, 1.2); at(-W, W, Y1 - 0.2, Y1 - 0.12, white, 0.22);
  }
  { batch(-175, 733); const [x0, x1, z0, z1] = [-177.2, -172.8, 729.6, 737.2], y = heightAt(-175, 733.4), xm = (x0 + x1) / 2; prism([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y - 0.6, y + 2.6, white); for (const s of [-1, 1]) { const o = xm + s * 2.6, r = [[o, y + 2.45, z1 + 0.3], [o, y + 2.45, z0 - 0.3], [xm, y + 3.9, z0 - 0.3], [xm, y + 3.9, z1 + 0.3]]; face(s > 0 ? r : [r[1], r[0], r[3], r[2]], [s * 0.49, 0.87, 0], green); } for (const [z, s] of [[z0, -1], [z1, 1]]) { const q = [[x0, y + 2.5, z], [x1, y + 2.5, z], [xm, y + 3.85, z], [xm, y + 3.85, z]]; face(s > 0 ? q : [q[1], q[0], q[3], q[2]], [0, 0, s], white); } }

  // ---- the ball diamonds: dugouts, seats behind the plate, the net
  const box = (a, b, w, y0, y1, c, o = {}) => { const x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z), n = [-z / l * w / 2, x / l * w / 2]; prism([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], y0, y1, c, o); };
  for (const D of [{ h: [650, 534], dug: [[[618.3, 543.2], [631.0, 531.2]], [[668.2, 532.4], [681.0, 544.6]]], seats: [[633.0, 527.6], [640.0, 521.2], [660.0, 521.2], [667.0, 527.6]] }, { h: [738.3, 480], dug: [[[714.6, 490.4], [727.4, 478.4]], [[750.2, 477.6], [762.4, 489.6]]], seats: [[729.0, 476.4], [735.0, 472.0], [742.6, 472.0], [747.8, 475.8]] }]) {
    batch(...D.h); const y = heightAt(...D.h); for (const [a, b] of D.dug) { box(a, b, 2.9, y + 2.35, y + 2.6, white, { solid: false, under: true }); const out = [(a[0] + b[0]) / 2 - D.h[0], (a[1] + b[1]) / 2 - D.h[1]], x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z), n = [-z / l, x / l], s = n[0] * out[0] + n[1] * out[1] > 0 ? 1 : -1, off = (p, d) => [p[0] + n[0] * s * d, p[1] + n[1] * s * d]; box(off(a, 1.35), off(b, 1.35), 0.2, y - 1, y + 2.4, hex('#39434f')); box(off(a, 0.8), off(b, 0.8), 0.4, y, y + 0.45, plank); box(off(a, -1.35), off(b, -1.35), 0.06, y, y + 1.0, dark); for (const t of [0, 0.33, 0.66, 1]) { const p = off(on([a, b], t), -1.35); bar([p[0], y, p[1]], [p[0], y + 2.4, p[1]], 0.1, dark); } }
    const S = D.seats, c = [D.h[0], D.h[1]], push = (p, d) => { const x = p[0] - c[0], z = p[1] - c[1], l = Math.hypot(x, z); return [p[0] + x / l * d, p[1] + z / l * d]; }; for (let i = 0; i < 3; i++) for (let k = 0; k < 6; k++) prism([push(S[i], k * 0.8), push(S[i + 1], k * 0.8), push(S[i + 1], (k + 1) * 0.8), push(S[i], (k + 1) * 0.8)], y - 1, y + 0.7 + k * 0.38, conc, { top: k % 2 ? hex('#8b939a') : hex('#9aa2a8') });
    for (let i = 0; i < 3; i++) { const a = push(S[i], -0.4), b = push(S[i + 1], -0.4), net = hex('#2c3135'); for (const p of [a, b]) bar([p[0], y, p[1]], [p[0], y + 7, p[1]], 0.14, net); solids.add([[a, b, [b[0], b[1] - 0.1], [a[0], a[1] - 0.1]]], y - 1, y + 7); for (let k = 0; k < 15; k++) bar([a[0], y + k * 0.5, a[1]], [b[0], y + k * 0.5, b[1]], 0.018, net); const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5); for (let k = 1; k < n; k++) { const p = on([a, b], k / n); bar([p[0], y, p[1]], [p[0], y + 7, p[1]], 0.018, net); } }
  }
}
