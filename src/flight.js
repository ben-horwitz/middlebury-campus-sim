// flight.js: how a golf ball flies, bounces and rolls. Drag and lift grow with the square of the speed through the air, and
// lift comes from backspin; tilt the spin and the ball curves. Each club has a launch angle and a spin rate, and the ball
// speed is worked out so a clean full swing in still air carries what the club should.
export const YD = 0.9144, G = 9.81, R = 0.02135;
const K = 0.5 * 1.21 * Math.PI * R * R / 0.0459, RPM = 2 * Math.PI / 60;
// name, carry in yards, launch angle in degrees, backspin in rpm
export const CLUBS = [['Driver', 230, 12.5, 2700], ['3 wood', 210, 12, 3500], ['5 wood', 195, 13.5, 4300], ['4 iron', 178, 14.5, 4800], ['5 iron', 167, 15.5, 5300], ['6 iron', 156, 17, 6000], ['7 iron', 145, 18.5, 6700], ['8 iron', 133, 20.5, 7500], ['9 iron', 120, 23, 8200], ['Pitching wedge', 107, 26, 8800], ['Gap wedge', 90, 29, 9200], ['Sand wedge', 72, 33, 9400], ['Chip', 28, 24, 3600], ['Putter', 30, 0, 0]];
export const PUTTER = CLUBS.length - 1, CHIP = PUTTER - 1;

// what the ball lands and rolls on: name, bounce, speed kept, rolling friction (m/s2), how much a spinning ball checks,
// least and most of the distance you get from it, how much wilder it makes a miss, how much spin it leaves
export const LIE = {
  tee: { name: 'Tee', up: 0.30, keep: 0.66, roll: 2.6, bite: 0.05, least: 1, most: 1, wild: 1, spin: 1 },
  fairway: { name: 'Fairway', up: 0.30, keep: 0.66, roll: 2.6, bite: 0.05, least: 0.98, most: 1, wild: 1, spin: 1 },
  first: { name: 'First cut', up: 0.24, keep: 0.54, roll: 4.2, bite: 0.04, least: 0.94, most: 1, wild: 1.2, spin: 0.85 },
  fringe: { name: 'Fringe', up: 0.27, keep: 0.60, roll: 1.7, bite: 0.10, least: 0.97, most: 1, wild: 1, spin: 0.95 },
  green: { name: 'Green', up: 0.25, keep: 0.60, roll: 0.72, bite: 0.17, least: 1, most: 1, wild: 1, spin: 1 },
  rough: { name: 'Rough', up: 0.16, keep: 0.38, roll: 7.5, bite: 0.02, least: 0.76, most: 0.92, wild: 1.7, spin: 0.5 },
  tall: { name: 'Tall grass', up: 0.06, keep: 0.18, roll: 14, bite: 0, least: 0.42, most: 0.68, wild: 2.6, spin: 0.35 },
  sand: { name: 'Bunker', up: 0.02, keep: 0.14, roll: 16, bite: 0, least: 0.62, most: 0.80, wild: 1.8, spin: 0.7 },
};

// One step of flight. s: { v: [x, y, z], spin (rad/s), axis: [x, z] level direction it spins about, tilt }
export function air(s, wind, up, dt) {
  const w = Math.min(1.25, 0.55 + up * 0.03), v = s.v, x = v[0] - wind[0] * w, y = v[1], z = v[2] - wind[1] * w, q = Math.hypot(x, y, z) || 1e-6, S = Math.min(0.5, s.spin * R / q), cd = 0.215 + 0.30 * S, cl = Math.min(0.30, 0.055 + 0.95 * S) * Math.min(1, S * 30);
  const c = Math.cos(s.tilt), a = [s.axis[0] * c, -Math.sin(s.tilt), s.axis[1] * c], l = [a[1] * z - a[2] * y, a[2] * x - a[0] * z, a[0] * y - a[1] * x], k = K * q * dt;
  v[0] -= k * (cd * x - cl * l[0]); v[1] -= k * (cd * y - cl * l[1]) + G * dt; v[2] -= k * (cd * z - cl * l[2]); s.spin *= 1 - 0.045 * dt;
}
// Landing on ground whose normal is n: gives back the speed straight up off it.
export function bounce(s, n, l) {
  const v = s.v, q = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], t = [v[0] - q * n[0], v[1] - q * n[1], v[2] - q * n[2]], T = Math.hypot(...t) || 1e-6, b = -q * l.up * Math.max(0.55, 1 + q * 0.018), keep = Math.max(-1.6, T * l.keep - s.spin * R * l.bite * 2);
  for (let i = 0; i < 3; i++) v[i] = t[i] / T * keep + b * n[i]; s.spin *= 0.35; s.tilt *= 0.3; return b;
}
export const launch = (club, speed, d, spin = 1, tilt = 0) => { const t = CLUBS[club][2] * Math.PI / 180, c = Math.cos(t) * speed; return { v: [d[0] * c, Math.sin(t) * speed, d[1] * c], spin: CLUBS[club][3] * RPM * spin * Math.min(1, 0.4 + speed / 60), axis: [-d[1], d[0]], tilt }; }; // spins about the line to its right, top edge coming back
function carry(club, speed) { const s = launch(club, speed, [1, 0]); let x = 0, y = 0; for (let i = 0; i < 1600; i++) { air(s, [0, 0], 0, 1 / 100); x += s.v[0] / 100; y += s.v[1] / 100; if (y <= 0) break; } return x; }
const kept = new Map();
export function speedFor(club, metres) { // the ball speed that carries this far over level ground
  const key = club * 4096 + Math.round(metres * 5); if (kept.has(key)) return kept.get(key); let a = 0, b = 95; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (carry(club, m) < metres) a = m; else b = m; } if (kept.size > 4000) kept.clear(); kept.set(key, b); return b;
}
export const puttSpeed = m => Math.sqrt(2 * LIE.green.roll * Math.max(0, m));
