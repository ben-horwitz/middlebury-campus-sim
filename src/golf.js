// golf.js: a round on the campus course. The holes, greens, tees and bunkers are the mapped ones (data.golf, from
// OpenStreetMap); pars, handicaps and yardages are the scorecard's (data/<name>-golf.json); the ground is the scanned one,
// so putts break the way the land falls.
//
// Turn to aim, hold Space (or the Swing button, or the mouse once it is captured) and let go at the power you want. The
// ball flies, bounces and rolls by what it lands on: green, fairway, rough or sand. Trees and buildings stop it; water
// costs a stroke. Q and E change the club, Enter goes on to the next hole. Your card is kept in this browser.
import * as THREE from 'three';
import { U, solidMaterial, paint } from './look.js';
import { toPts, inside, area } from './geom.js';

const YD = 0.9144, G = 9.81, DT = 1 / 120;
const CLUBS = [['Driver', 235, 17], ['3 wood', 212, 19], ['5 wood', 192, 21], ['4 iron', 172, 22], ['5 iron', 160, 24], ['6 iron', 150, 27], ['7 iron', 138, 30], ['8 iron', 126, 33], ['9 iron', 113, 37], ['Pitching wedge', 98, 41], ['Gap wedge', 80, 46], ['Sand wedge', 60, 52], ['Chip', 26, 30], ['Putter', 34, 0]]; // name, carry in yards, launch angle
const PUTTER = CLUBS.length - 1;
const LIE = { // bounce, speed kept on a bounce, rolling friction (m/s2), distance you get from it
  tee: ['Tee', 0.34, 0.68, 2.4, 1], green: ['Green', 0.28, 0.62, 0.95, 1], fairway: ['Fairway', 0.34, 0.70, 2.3, 1], rough: ['Rough', 0.20, 0.45, 5.5, 0.88], sand: ['Bunker', 0.03, 0.18, 14, 0.62],
};
const TERM = ['Albatross', 'Eagle', 'Birdie', 'Par', 'Bogey', 'Double bogey', 'Triple bogey'];

export function createGolf({ data, card, scene, camera, dom, player, heightAt, solids, trunks, ground, snow, season, onChange }) {
  const holes = data.golf?.holes; if (!holes?.length || !card) return { on: false, start() {}, stop() {}, update() {} };
  const $ = s => box.querySelector(s), box = document.getElementById('golf'), st = player.state;
  box.innerHTML = `<div class="sign card-top"><b id="g-hole"></b><span id="g-info"></span><label>Tees <select id="g-tees">${Object.keys(card.tees).map(t => `<option>${t}</option>`).join('')}</select></label></div>
    <canvas id="g-map" width="260" height="380" aria-label="Map of the hole"></canvas>
    <div id="g-say" role="status"></div>
    <div id="g-play"><div id="g-dist"></div><div class="row"><button data-g="less" aria-label="Longer club">‹</button><span id="g-club"></span><button data-g="more" aria-label="Shorter club">›</button></div><div id="g-meter"><i></i><u></u></div><button id="g-swing">Hold to swing</button></div>
    <div id="g-next"><button data-g="next">Next hole</button><button data-g="again">Play it again</button></div>
    <div class="row g-foot"><button data-g="card">Scorecard</button><button data-g="skip">Skip hole</button><button data-g="quit">Leave the course</button></div>
    <div id="g-card" hidden></div>`;

  // ---- the course: polygons with their boxes, so a look-up is cheap
  const flat = l => (l || []).map(a => { const r = a.r.map(toPts), xs = r[0].map(p => p[0]), zs = r[0].map(p => p[1]); return { r, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), c: middle(r[0]) }; });
  const middle = r => { let a = 0, x = 0, z = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length], k = p[0] * q[1] - q[0] * p[1]; a += k; x += (p[0] + q[0]) * k; z += (p[1] + q[1]) * k; }); return Math.abs(a) < 1e-6 ? r[0] : [x / (3 * a), z / (3 * a)]; };
  const land = { green: flat(data.golf.green), sand: flat(data.golf.bunker), tee: flat(data.golf.tee), fairway: flat(data.golf.fairway) }, water = data.areas.filter(a => a.k === 'water').map(a => ({ r: a.rings }));
  const on = (list, x, z) => list.some(a => x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1 && inside(a.r, x, z)), lie = (x, z) => ['green', 'sand', 'tee', 'fairway'].find(k => on(land[k], x, z)) || 'rough';
  const wood = new Map(); for (const [x, z, h, k] of trunks) { const key = `${x >> 4},${z >> 4}`; (wood.get(key) || wood.set(key, []).get(key)).push([x, z, h, k]); }
  const near = (x, z) => { const o = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) o.push(...wood.get(`${(x >> 4) + i},${(z >> 4) + j}`) || []); return o; };

  const layout = (i, tee) => { // the hole's line, walked back from the green by the yards on the card, then to the nearest mown tee
    const line = toPts(holes[i].p), end = line[line.length - 1], pinAt = [...land.green].sort((a, b) => far(a.c, end) - far(b.c, end))[0].c; let left = card.tees[tee][i] * YD, at = null;
    const L = [...line.slice(0, -1), pinAt]; for (let k = L.length - 1; k > 0 && !at; k--) { const d = far(L[k], L[k - 1]); if (left <= d || k === 1) { const t = Math.min(left / d, (d + 60) / d); at = [L[k][0] + (L[k - 1][0] - L[k][0]) * t, L[k][1] + (L[k - 1][1] - L[k][1]) * t]; } else left -= d; }
    const pad = [...land.tee].sort((a, b) => far(a.c, at) - far(b.c, at))[0]; if (pad && far(pad.c, at) < 45) at = pad.c; return { line: [at, ...L.slice(1)], tee: at, pin: pinAt };
  };
  function far(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  // ---- things to see
  const mat = solidMaterial(0.2), cloth = solidMaterial(0), group = new THREE.Group(), mesh = (g, hex, m = mat) => { const q = new THREE.Mesh(paint(g, hex), m); q.frustumCulled = false; group.add(q); return q; }; cloth.side = THREE.DoubleSide; group.visible = false; scene.add(group);
  const ball = mesh(new THREE.SphereGeometry(0.04, 20, 14), '#fbfbf7'), white = ball.geometry, yellow = paint(new THREE.SphereGeometry(0.04, 20, 14), '#f6ea12'), pole = mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 8).translate(0, 1.2, 0), '#f1efe6'), cup = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 24), '#15181a'), flag = mesh(new THREE.PlaneGeometry(0.62, 0.40, 8, 2).translate(0.32, 2.18, 0), '#d8482c', cloth), blocks = [0, 1].map(() => mesh(new THREE.BoxGeometry(0.22, 0.14, 0.12), '#ffffff'));
  const ring = mesh(new THREE.RingGeometry(0.86, 1.0, 48).rotateX(-Math.PI / 2), '#ffffff', cloth), path = Array.from({ length: 22 }, () => mesh(new THREE.SphereGeometry(0.06, 8, 6), '#ffffff'));
  const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 })); trail.frustumCulled = false; group.add(trail);

  let hole = 0, tee = 'White', spot = null, strokes = 0, club = 0, mode = 'off', power = 0, held = -1, wait = 0, before = null, wind = [0, 0], was = null, marks = [], struck = 0, hitAt = 9;
  const p = new THREE.Vector3(), v = new THREE.Vector3(), cam = new THREE.Vector3(), eye = new THREE.Vector3(), key = `golf:${card.name}`; let kept = {}; try { kept = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* private window */ } kept.score ||= {}; tee = kept.tee in card.tees ? kept.tee : tee;
  const save = () => { try { localStorage.setItem(key, JSON.stringify({ ...kept, tee, hole })); } catch { /* nothing kept */ } }, say = t => { $('#g-say').textContent = t; }, yards = m => Math.round(m / YD), floor = (x, z) => heightAt(x, z);
  const gap = () => far([p.x, p.z], spot.pin), aim = () => [-Math.sin(st.camYaw), -Math.cos(st.camYaw)];

  function face() { player.look(Math.atan2(-(target()[0] - p.x), -(target()[1] - p.z)), -0.10); }
  function target() { // the next bend of the hole while the green is out of reach
    if (gap() < 225 * YD || spot.line.length < 3) return spot.pin; let best = spot.pin; for (let i = 1; i < spot.line.length - 1; i++) { const d = far(spot.line[i], [p.x, p.z]); if (d > 90 && far(spot.line[i], spot.pin) < gap() - 40) { best = spot.line[i]; break; } } return best; }
  // How far a swing would really send it on this ground, rolling out included; trees, water and wind are left to the player.
  function ghost(c, f, d) {
    const h = 1 / 50, full = CLUBS[c][1] * YD * (c === PUTTER || !strokes ? 1 : LIE[lie(p.x, p.z)][4]), t = CLUBS[c][2] * Math.PI / 180; let x = 0, y = p.y, vx, vy = 0, air = c !== PUTTER, l = LIE.green, k = 0; const at = s => floor(p.x + d[0] * s, p.z + d[1] * s), ground_ = () => LIE[lie(p.x + d[0] * x, p.z + d[1] * x)];
    if (air) { const q = Math.sqrt(full * f * G / Math.sin(2 * t)); vx = q * Math.cos(t); vy = q * Math.sin(t); y += 0.05; } else { vx = Math.sqrt(2 * LIE.green[3] * full * f); l = ground_(); }
    for (let n = 0; n < 1500; n++) {
      if (air) { vy -= G * h; x += vx * h; y += vy * h; const g = at(x); if (y <= g) { y = g; l = ground_(); const a = at(x + 0.5) - at(x - 0.5), m = Math.hypot(a, 1), nx = -a / m, ny = 1 / m, q = vx * nx + vy * ny, r = l[2] * (1 - CLUBS[c][2] / 130), b = -q * l[1]; vx = (vx - q * nx) * r + b * nx; vy = (vy - q * ny) * l[2] + b * ny; if (b < 0.9) air = false; } }
      else { const a = at(x + 0.5) - at(x - 0.5); if (vx < 0.06) break; if (++k % 10 === 0) l = ground_(); vx = Math.max(0, vx - l[3] * h) - a * G * 0.7 * h; x += vx * h; }
    }
    return x;
  }
  function pick() { const l = lie(p.x, p.z), d = gap(); if (l === 'green') return PUTTER; const u = [(spot.pin[0] - p.x) / d, (spot.pin[1] - p.z) / d]; for (let c = PUTTER - 1; c > 0; c--) if (ghost(c, 0.98, u) >= d) return c; return l === 'tee' || strokes === 0 ? 0 : 1; }
  const reach = () => club === PUTTER ? CLUBS[club][1] * YD : CLUBS[club][1] * YD * (strokes ? LIE[lie(p.x, p.z)][4] : 1);
  let asked = '', answer = 1;
  function need() { // the power that would stop it by the pin; more than 1 when it is out of reach
    const key = `${club},${strokes},${p.x.toFixed(2)},${p.z.toFixed(2)},${Math.round(st.camYaw * 25)}`; if (key === asked) return answer; asked = key;
    const d = gap() + (club === PUTTER ? 0.35 : 0), u = aim(); if (ghost(club, 1, u) < d) return answer = Math.max(1.01, d / reach()); let a = 0, b = 1; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (ghost(club, m, u) < d) a = m; else b = m; } return answer = b;
  }

  function setUp(i) { // stand on the tee
    hole = (i + 18) % 18; spot = layout(hole, tee); strokes = 0; before = null; p.set(spot.tee[0], floor(...spot.tee), spot.tee[1]); const a = Math.random() * 6.283, w = Math.random() * 5; wind = [Math.cos(a) * w, Math.sin(a) * w];
    const [x, z] = spot.pin, y = floor(x, z); pole.position.set(x, y, z); cup.position.set(x, y + 0.006, z); flag.position.set(x, y, z); address(); face(); club = pick(); show(); map();
    const u = aim(), hue = { Blue: '#2458b8', White: '#f7f7f2', Gold: '#d8a93a', Red: '#c23a2c' }[tee]; blocks.forEach((b, k) => { const s = k ? 2.2 : -2.2, bx = p.x - u[1] * s, bz = p.z + u[0] * s; paint(b.geometry, hue); b.position.set(bx, floor(bx, bz) + 0.07, bz); b.rotation.y = st.camYaw; });
    say(`Hole ${hole + 1}. ${card.par[hole] === 3 ? 'One good swing gets you there.' : document.body.classList.contains('touch') ? 'Drag to aim, then hold the button.' : 'Turn to aim, then hold Space.'}`); save();
  }
  function address() { mode = 'aim'; power = 0; held = -1; marks = []; trail.visible = false; box.classList.remove('done', 'flying'); }
  function show() {
    const l = strokes ? lie(p.x, p.z) : 'tee', [name, c] = CLUBS[club], d = gap(), up = floor(...spot.pin) - p.y;
    $('#g-hole').textContent = `Hole ${hole + 1}`; $('#g-info').textContent = `Par ${card.par[hole]} · ${card.tees[tee][hole]} yd · Handicap ${card.hcp[hole]}`; $('#g-tees').value = tee;
    $('#g-dist').innerHTML = `<b>${d < 25 ? `${Math.round(d * 3.281)} ft` : `${yards(d)} yd`}</b> to the pin${Math.abs(up) > 1 ? `, ${Math.abs(Math.round(up * 3.281))} ft ${up > 0 ? 'up' : 'down'}` : ''}<br>${LIE[l][0]} · stroke ${strokes + 1} · wind ${Math.round(Math.hypot(...wind) * 2.237)} mph <span id="g-wind">↑</span>`;
    $('#g-club').textContent = club === PUTTER ? name : `${name} · ${Math.round(c * (strokes ? LIE[l][4] : 1))} yd`; 
  }

  function strike() {
    const [, , deg] = CLUBS[club], u = aim(), f = Math.max(0.02, power), over = f > 0.97 ? (Math.random() - 0.5) * 0.07 : (Math.random() - 0.5) * 0.012, c = Math.cos(over), s = Math.sin(over), d = [u[0] * c - u[1] * s, u[0] * s + u[1] * c]; before = p.clone(); strokes++; struck = 0; hitAt = 0;
    if (club === PUTTER) { const q = Math.sqrt(2 * LIE.green[3] * reach() * f); v.set(d[0] * q, 0, d[1] * q); mode = 'roll'; } else { const t = deg * Math.PI / 180, q = Math.sqrt(reachFrom(before) * f * G / Math.sin(2 * t)); v.set(d[0] * q * Math.cos(t), q * Math.sin(t), d[1] * q * Math.cos(t)); p.y += 0.05; mode = 'fly'; }
    marks = [p.clone()]; trail.visible = true; box.classList.add('flying'); say(''); cam.copy(camera.position);
  }
  const reachFrom = q => CLUBS[club][1] * YD * (strokes > 1 ? LIE[lie(q.x, q.z)][4] : 1);
  const slope = () => [(floor(p.x + 0.5, p.z) - floor(p.x - 0.5, p.z)), (floor(p.x, p.z + 0.5) - floor(p.x, p.z - 0.5))];
  const wet = () => ground.wet(p.x, p.z) > 0.5, holed = q => far([p.x, p.z], spot.pin) < 0.13 + 0.05 / Math.max(0.4, q) && q < 3.4 && p.y - floor(p.x, p.z) < 0.12;

  function step() { // one 120th of a second
    const l = LIE[lie(p.x, p.z)], y = floor(p.x, p.z), x0 = p.x, y0 = p.y, z0 = p.z;
    if (mode === 'fly') {
      v.y -= G * DT; v.x += wind[0] * 0.10 * DT; v.z += wind[1] * 0.10 * DT; p.addScaledVector(v, DT);
      for (const [x, z, h, k] of near(p.x, p.z)) { const d = Math.hypot(p.x - x, p.z - z), up = p.y - floor(x, z); if (up > h) continue; if (d < 0.18 + h * 0.016) { const n = [(p.x - x) / (d || 1), (p.z - z) / (d || 1)], q = v.x * n[0] + v.z * n[1]; if (q < 0) { v.x = (v.x - 2 * q * n[0]) * 0.4; v.z = (v.z - 2 * q * n[1]) * 0.4; say('Off the trunk.'); } } else if (!struck && up > h * 0.3 && d < h * (k === 'p' ? 0.14 : 0.24)) { v.multiplyScalar(0.55); struck = 40; say('Into the branches.'); } }
      if (struck) struck--;
      const g = floor(p.x, p.z); if (p.y <= g) { p.y = g; const [a, b] = slope(), m = Math.hypot(a, 1, b), n = [-a / m, 1 / m, -b / m], q = v.x * n[0] + v.y * n[1] + v.z * n[2], spin = 1 - CLUBS[club][2] / 130; const t = [v.x - q * n[0], v.y - q * n[1], v.z - q * n[2]]; v.set(t[0] * l[2] * spin - q * l[1] * n[0], t[1] * l[2] - q * l[1] * n[1], t[2] * l[2] * spin - q * l[1] * n[2]); if (-q * l[1] < 0.9) { mode = 'roll'; v.y = 0; } }
    } else {
      const s = Math.hypot(v.x, v.z), [a, b] = slope(); if (s < 0.06 && Math.hypot(a, b) * G * 0.7 < l[3]) return rest(); const k = Math.max(0, s - l[3] * DT) / (s || 1); v.x = v.x * k - a * G * 0.7 * DT; v.z = v.z * k - b * G * 0.7 * DT; p.x += v.x * DT; p.z += v.z * DT; const g = floor(p.x, p.z); p.y = g; if (holed(s)) return inTheHole();
      for (const [x, z, h] of near(p.x, p.z)) { const d = Math.hypot(p.x - x, p.z - z); if (d < 0.15 + h * 0.016) { p.x = x0; p.z = z0; v.multiplyScalar(-0.3); break; } }
    }
    if (solids.hit(p.x, p.y + 0.06, p.z, 0.05)) { p.set(x0, y0, z0); v.x *= -0.35; v.z *= -0.35; v.y *= 0.5; if (solids.hit(p.x, p.y + 0.06, p.z, 0.05)) { p.y += 0.3; } }
    if (y - p.y > 3) p.y = y;
    const B = data.terrain; if (p.x < player.bound[0] + 12 || p.x > player.bound[2] - 12 || p.z < player.bound[1] + 12 || p.z > player.bound[3] - 12) return penalty('Off the map'); if (B && p.y - floor(p.x, p.z) < 0.1 && wet()) return penalty('In the water');
  }
  function penalty(why) { strokes++; p.copy(before); say(`${why}. One stroke, and play it again from there.`); mode = 'rest'; wait = 1.2; if (strokes >= card.par[hole] + 7) finish(); }
  function rest() { p.y = floor(p.x, p.z); mode = 'rest'; wait = 0.9; const l = lie(p.x, p.z); say(l === 'green' ? `On the green, ${Math.round(gap() * 3.281)} ft left.` : `${LIE[l][0]}. ${yards(gap())} yd left.`); if (strokes >= card.par[hole] + 7) { say('Picked up.'); finish(); } }
  function inTheHole() { const d = strokes - card.par[hole]; p.set(spot.pin[0], floor(...spot.pin) - 0.03, spot.pin[1]); say(strokes === 1 ? 'Hole in one!' : `${TERM[d + 3] || `${d} over`}${d <= 0 ? '!' : '.'} ${strokes} on a par ${card.par[hole]}.`); finish(); }
  function finish() { mode = 'done'; kept.score[hole] = strokes; save(); box.classList.remove('flying'); box.classList.add('done'); $('[data-g=next]').textContent = hole === 17 ? 'See the card' : 'Next hole'; }

  function sheet(open) {
    const el = $('#g-card'); if (open === undefined) open = el.hidden; el.hidden = !open; if (!open) return; const Y = card.tees[tee], sum = (f, a, b) => { let t = 0; for (let i = a; i < b; i++) t += f(i); return t; }, played = Object.keys(kept.score).map(Number), over = played.reduce((t, i) => t + kept.score[i] - card.par[i], 0);
    const half = (a, t) => { const N = Array.from({ length: 9 }, (_, i) => a + i), row = (h, f, total) => `<tr><th>${h}</th>${N.map(i => `<td class="${i === hole ? 'now' : ''}">${f(i)}</td>`).join('')}<td class="sum">${total}</td></tr>`; return `<table>${row('Hole', i => i + 1, t)}${row('Yards', i => Y[i], sum(i => Y[i], a, a + 9))}${row('Par', i => card.par[i], sum(i => card.par[i], a, a + 9))}${row('You', i => kept.score[i] ?? '', sum(i => kept.score[i] || 0, a, a + 9) || '')}</table>`; };
    el.innerHTML = `<h2>${card.name}</h2>${half(0, 'Out')}${half(9, 'In')}<p>${played.length ? `${played.length} hole${played.length > 1 ? 's' : ''} played, ${over === 0 ? 'level par' : `${Math.abs(over)} ${over > 0 ? 'over' : 'under'} par`}.` : 'No holes played yet.'}</p><div class="row"><button data-g="card">Close</button><button data-g="clear">Start a new card</button></div>`;
  }

  // ---- the little map, tee at the bottom
  const cv = $('#g-map'), g2 = cv.getContext('2d');
  function map() {
    const a = spot.tee, b = spot.pin, L = far(a, b), uz = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let lo = -14, hi = 14; for (const q of spot.line) { const s = -(q[0] - a[0]) * uz[1] + (q[1] - a[1]) * uz[0]; lo = Math.min(lo, s - 25); hi = Math.max(hi, s + 25); }
    const W = cv.width, D = cv.height, k = Math.min((D - 70) / L, W / (hi - lo)), mid = (lo + hi) / 2, T = q => { const dx = q[0] - a[0], dz = q[1] - a[1]; return [W / 2 + (-dx * uz[1] + dz * uz[0] - mid) * k, D - 32 - (dx * uz[0] + dz * uz[1]) * k]; };
    g2.fillStyle = '#37502c'; g2.fillRect(0, 0, W, D); const put = (l, c) => { g2.fillStyle = c; for (const q of l) { if (far(q.c, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) > L + 140) continue; g2.beginPath(); for (const r of q.r) { r.forEach((e, i) => { const [x, y] = T(e); i ? g2.lineTo(x, y) : g2.moveTo(x, y); }); g2.closePath(); } g2.fill('evenodd'); } };
    put(land.fairway, '#6f9a4c'); put(land.tee, '#86b35c'); put(water.map(w => ({ r: w.r.map(toPts), c: w.r[0].slice(0, 2) })), '#3f6d86'); put(land.sand, '#e4d3a2'); put(land.green, '#a5cf74');
    g2.fillStyle = '#22361e'; for (const [x, z, h] of trunks) { if (Math.abs(x - (a[0] + b[0]) / 2) > L || Math.abs(z - (a[1] + b[1]) / 2) > L) continue; const q = T([x, z]); if (q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > D) continue; g2.beginPath(); g2.arc(...q, Math.max(1.5, h * 0.2 * k), 0, 7); g2.fill(); }
    const u = aim(), c = T([p.x, p.z]), e = T([p.x + u[0] * reach(), p.z + u[1] * reach()]); if (mode === 'aim' && club !== PUTTER) { g2.strokeStyle = '#fff'; g2.lineWidth = 2; g2.setLineDash([7, 6]); g2.beginPath(); g2.moveTo(...c); g2.lineTo(...e); g2.stroke(); g2.setLineDash([]); g2.beginPath(); g2.arc(...e, 6, 0, 7); g2.stroke(); }
    const f = T(b); g2.strokeStyle = '#1b1b1b'; g2.lineWidth = 2; g2.beginPath(); g2.moveTo(...f); g2.lineTo(f[0], f[1] - 18); g2.stroke(); g2.fillStyle = '#d8482c'; g2.fillRect(f[0], f[1] - 18, 12, 8); g2.fillStyle = '#fff'; g2.strokeStyle = '#1b1b1b'; g2.beginPath(); g2.arc(...c, 5, 0, 7); g2.fill(); g2.stroke();
  }

  // ---- input
  const press = () => { if (mode === 'aim' && held < 0) { held = 0; power = 0; } }, let_ = () => { if (held >= 0 && mode === 'aim') { held = -1; if (power < 0.008) { power = 0; return; } strike(); } };
  const act = { less() { club = Math.max(0, club - 1); show(); map(); }, more() { club = Math.min(PUTTER, club + 1); show(); map(); }, next() { if (hole === 17) { sheet(true); address(); setUp(0); sheet(true); } else setUp(hole + 1); }, again() { setUp(hole); }, card() { sheet(); }, skip() { setUp(hole + 1); }, quit() { stop(); }, clear() { kept.score = {}; save(); sheet(false); setUp(0); } };
  box.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { act[b.dataset.g](); dom.focus(); } }); $('#g-tees').addEventListener('change', e => { tee = e.target.value; setUp(hole); dom.focus(); });
  const sw = $('#g-swing'); sw.addEventListener('pointerdown', e => { e.preventDefault(); sw.setPointerCapture?.(e.pointerId); press(); }); sw.addEventListener('pointerup', let_); sw.addEventListener('pointercancel', () => { held = -1; power = 0; }); sw.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => { if (mode === 'off' || e.ctrlKey || e.metaKey) return; if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) press(); } else if (e.repeat) return; else if (e.code === 'KeyQ') act.less(); else if (e.code === 'KeyE') act.more(); else if (e.code === 'Enter' && mode === 'done') { e.preventDefault(); act.next(); } });
  addEventListener('keyup', e => { if (e.code === 'Space') let_(); }); dom.addEventListener('mousedown', () => { if (mode !== 'off' && document.pointerLockElement === dom) press(); }); addEventListener('mouseup', e => { if (e.target !== sw) let_(); });

  function start(n = kept.hole || 0) { if (mode !== 'off') return; was = season(); st.busy = true; if (st.fly) player.setFly(false); group.visible = true; box.hidden = false; document.body.classList.add('golfing'); mode = 'aim'; onChange?.(true, was); setUp(n); }
  function stop() { if (mode === 'off') return; mode = 'off'; st.busy = false; group.visible = false; box.hidden = true; $('#g-card').hidden = true; document.body.classList.remove('golfing'); player.become(st.who); player.go(p.x, p.z); onChange?.(false, was); }

  let mapAt = 0, idle = 0;
  function update(dt) {
    idle += dt; if (mode === 'aim' || mode === 'done') { if (held >= 0) { held += dt; const t = held / 1.25 % 2; power = t < 1 ? t : 2 - t; } } else if (mode === 'rest') { if ((wait -= dt) < 0) { address(); face(); club = pick(); show(); map(); } }
    else for (let i = Math.round(Math.min(dt, 0.1) / DT); i > 0 && (mode === 'fly' || mode === 'roll'); i--) step();
    if (st.stick.x && mode === 'aim') st.camYaw -= st.stick.x * dt * 0.8;
    const u = aim(), moving = mode === 'fly' || mode === 'roll', B = moving || mode === 'rest' ? before : p, snowy = snow.depthAt(p.x, p.z);
    hitAt += dt; const gone = moving || mode === 'rest', off = 0.84; // standing to the ball, side on to the hole
    player.stand(dt, B.x + u[1] * off, B.z - u[0] * off, st.camYaw - Math.PI / 2, { back: held >= 0 ? power : 0, through: gone ? Math.min(1, 0.05 + hitAt / 0.32) : 0, putt: club === PUTTER });
    const r = 0.04; ball.geometry = U.uWinter.value > 0.5 ? yellow : white; ball.position.set(p.x, p.y + r + snowy, p.z);
    if (moving || mode === 'rest') { // follow the ball, a little behind and above
      const sp = Math.hypot(v.x, v.z), d = sp > 0.5 && moving ? [v.x / sp, v.z / sp] : [-Math.sin(st.camYaw), -Math.cos(st.camYaw)], back = club === PUTTER ? 3.4 : 11, up = club === PUTTER ? 1.7 : 4.5; eye.set(p.x - d[0] * back, 0, p.z - d[1] * back); eye.y = Math.max(p.y + up, floor(eye.x, eye.z) + 1.6); cam.lerp(eye, 1 - Math.exp(-dt * (club === PUTTER ? 3 : 2.4))); cam.y = Math.max(cam.y, floor(cam.x, cam.z) + 1.2); camera.position.copy(cam); camera.lookAt(p.x, p.y + 0.3, p.z);
    } else if (mode === 'done') { const a = idle * 0.18; eye.set(p.x + Math.cos(a) * 6, 0, p.z + Math.sin(a) * 6); eye.y = floor(eye.x, eye.z) + 2.6; camera.position.lerp(eye, 1 - Math.exp(-dt * 2)); camera.lookAt(p.x, p.y + 1, p.z); }
    else { const h = club === PUTTER ? 1.5 : 1.75, bk = club === PUTTER ? 3.0 : 3.8, x = p.x - u[0] * bk, z = p.z - u[1] * bk; camera.position.set(x, Math.max(p.y + h, floor(x, z) + 0.9), z); const f = 30, t = Math.tan(Math.max(-0.7, Math.min(0.5, st.camPitch))); camera.lookAt(p.x + u[0] * f, p.y + h + t * (f + bk) , p.z + u[1] * f); }
    const fov = camera.aspect < 1 ? 72 : 55; if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
    const away = camera.position.distanceTo(ball.position); ball.scale.setScalar(Math.max(1, away * 0.075)); ball.position.y += r * (ball.scale.x - 1); // always big enough to find
    const fd = camera.position.distanceTo(pole.position), fs = Math.max(1, fd / 95); pole.scale.set(fs, 1 + (fs - 1) * 0.5, fs); flag.scale.setScalar(1 + (fs - 1) * 0.5); flag.rotation.y = Math.atan2(-wind[1], wind[0]) + 0.12 * Math.sin(idle * 3);
    const A = flag.geometry.attributes.position; for (let i = 0; i < A.count; i++) { const x = A.getX(i); A.setZ(i, Math.sin(idle * 6 - x * 9) * 0.05 * x / 0.6); } A.needsUpdate = true;
    if (moving) { const q = marks[marks.length - 1]; if (q.distanceTo(p) > 0.8 && marks.length < 700) marks.push(p.clone()); trail.geometry.dispose(); trail.geometry = new THREE.BufferGeometry().setFromPoints(marks.length > 1 ? marks : [p, p]); }
    const showing = mode === 'aim', R = reach() * (held >= 0 ? power : Math.min(1, need())), t = CLUBS[club][2] * Math.PI / 180; ring.visible = showing; path.forEach((m, i) => { const s = (i + 1) / path.length * R, x = p.x + u[0] * s, z = p.z + u[1] * s, y = club === PUTTER ? floor(x, z) + 0.02 : Math.max(floor(x, z) + 0.05, p.y + s * Math.tan(t) * (1 - s / Math.max(R, 0.1))); m.visible = showing && R > 0.5; m.position.set(x, y, z); m.scale.setScalar(Math.max(club === PUTTER ? 0.35 : 0.6, Math.hypot(x - camera.position.x, z - camera.position.z) * 0.035)); });
    if (showing) { const x = p.x + u[0] * R, z = p.z + u[1] * R; ring.position.set(x, floor(x, z) + 0.08 + snowy, z); ring.scale.setScalar(club === PUTTER ? 0.2 : Math.max(1.2, R * 0.022)); }
    $('#g-meter i').style.width = `${power * 100}%`; const w = $('#g-wind'); if (w) w.style.transform = `rotate(${Math.atan2(wind[0], -wind[1]) + st.camYaw}rad)`;
    { const n = mode === 'aim' ? need() : 2, m = $('#g-meter u'); m.hidden = n > 1; m.style.left = `${Math.min(1, n) * 100}%`; } // the mark to stop at
    if ((mapAt += dt) > (moving || held >= 0 ? 0.15 : 0.2)) { mapAt = 0; map(); }
  }
  return { get on() { return mode !== 'off'; }, get state() { return { hole, mode, strokes, club, p: p.toArray(), pin: spot?.pin, gap: spot && gap(), need: spot && need(), score: kept.score }; }, start, stop, update, press, release: let_, setPower(f) { held = 0; power = f; let_(); }, setUp, layout, lie };
}
