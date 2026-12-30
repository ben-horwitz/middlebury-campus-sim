// golf.js: a round on the campus course. The holes, greens and bunkers are the mapped ones (data.golf, from OpenStreetMap);
// pars, handicaps and yardages are the scorecard's (data/<name>-golf.json), and every tee is where the card's yards put it;
// the ground is the scanned one, so putts break the way the land falls. flight.js has the physics.
//
// Turn to aim. Hold Space (or the Swing button, or the mouse once it is captured) and let go at the power you want; the
// marker swings back down, and a second tap as it crosses the line is the strike. Early goes left, late goes right. A putt
// needs only the first part. Up and Down move the mark on the meter, and the ring on the ground, to the distance you want
// (it starts at the pin's). Q and E change the club, Enter goes on to the next hole. Your card is kept in this browser.
import * as THREE from 'three';
import { U, solidMaterial, paint } from './look.js';
import { toPts, inside } from './geom.js';
import { grown, soft } from './layer.js';
import { YD, G, CLUBS, PUTTER, CHIP, LIE, air, bounce, launch, speedFor, puttSpeed } from './flight.js';

const DT = 1 / 120, ROLL = G * 5 / 7, LINE = 0.13, OVER = 1.08; // the strike line on the meter; how far past full it goes
const TERM = ['Albatross', 'Eagle', 'Birdie', 'Par', 'Bogey', 'Double bogey', 'Triple bogey'];

export function createGolf({ data, card, scene, camera, dom, player, heightAt, solids, trunks, ground, snow, season, onChange }) {
  const holes = data.golf?.holes; if (!holes?.length || !card) return { on: false, start() {}, stop() {}, update() {} };
  const $ = s => box.querySelector(s), box = document.getElementById('golf'), st = player.state;
  box.innerHTML = `<div class="sign card-top"><b id="g-hole"></b><span id="g-info"></span><label>Tees <select id="g-tees">${Object.keys(card.tees).map(t => `<option>${t}</option>`).join('')}</select></label></div>
    <canvas id="g-map" width="260" height="380" aria-label="Map of the hole"></canvas>
    <div id="g-say" role="status"></div>
    <div id="g-play"><div id="g-dist"></div><div class="row"><button data-g="less" aria-label="Longer club">‹</button><span id="g-club"></span><button data-g="more" aria-label="Shorter club">›</button></div><div class="row"><button data-n="-1" aria-label="Shorter">▼</button><span id="g-aim"></span><button data-n="1" aria-label="Farther">▲</button></div><div id="g-meter"><i></i><u></u><s></s><b></b></div><button id="g-swing">Hold to swing</button></div>
    <div id="g-next"><button data-g="next">Next hole</button><button data-g="again">Play it again</button></div>
    <div class="row g-foot"><button data-g="card">Scorecard</button><button data-g="skip">Skip hole</button><button data-g="quit">Leave the course</button></div>
    <div id="g-card" hidden></div>`;

  // ---- the course: polygons with their boxes, so a look-up is cheap
  const flat = l => (l || []).map(a => { const r = a.r.map(toPts), xs = r[0].map(p => p[0]), zs = r[0].map(p => p[1]); return { r, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), c: middle(r[0]) }; });
  const middle = r => { let a = 0, x = 0, z = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length], k = p[0] * q[1] - q[0] * p[1]; a += k; x += (p[0] + q[0]) * k; z += (p[1] + q[1]) * k; }); return Math.abs(a) < 1e-6 ? r[0] : [x / (3 * a), z / (3 * a)]; };
  const wide = (l, d) => flat(l.map(a => ({ r: [grown(soft(toPts(a.r[0])), d).flat()] })));
  const land = { fringe: wide(data.golf.green, 1.8), first: [...wide(data.golf.fairway, 3), ...wide(data.golf.green, 5)], green: flat(data.golf.green), sand: flat(data.golf.bunker), tee: flat(data.golf.tee), fairway: flat(data.golf.fairway) }, water = data.areas.filter(a => a.k === 'water').map(a => ({ r: a.rings }));
  const on = (list, x, z) => list.some(a => x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1 && inside(a.r, x, z)), long = longGrass(data.links), lie = (x, z) => ['green', 'sand', 'tee', 'fringe', 'fairway', 'first'].find(k => on(land[k], x, z)) || (long(x, z) > 0.5 ? 'tall' : 'rough');
  const wood = new Map(); for (const [x, z, h, k] of trunks) { const key = `${x >> 4},${z >> 4}`; (wood.get(key) || wood.set(key, []).get(key)).push([x, z, h, k]); }
  const near = (x, z) => { const o = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) o.push(...wood.get(`${(x >> 4) + i},${(z >> 4) + j}`) || []); return o; };

  const layout = (i, tee) => { // the hole's line from the tee the card names to the middle of the green
    const line = toPts(holes[i].p), end = line[line.length - 1], pin = [...land.green].sort((a, b) => far(a.c, end) - far(b.c, end))[0].c, at = card.spots?.[tee]?.[i] || line[0]; return { line: [at, ...line.slice(1, -1), pin], tee: at, pin };
  };
  function far(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  // ---- things to see
  const mat = solidMaterial(0.2), cloth = solidMaterial(0), group = new THREE.Group(), mesh = (g, hex, m = mat) => { const q = new THREE.Mesh(paint(g, hex), m); q.frustumCulled = false; group.add(q); return q; }; cloth.side = THREE.DoubleSide; group.visible = false; scene.add(group);
  const RAD = 0.028, ball = mesh(new THREE.SphereGeometry(RAD, 20, 14), '#fbfbf7'), white = ball.geometry, yellow = paint(new THREE.SphereGeometry(RAD, 20, 14), '#f6ea12'), pole = mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 8).translate(0, 1.2, 0), '#f1efe6'), cup = mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.02, 24), '#15181a'), flag = mesh(new THREE.PlaneGeometry(0.62, 0.40, 8, 2).translate(0.32, 2.18, 0), '#d8482c', cloth), blocks = [0, 1].map(() => mesh(new THREE.BoxGeometry(0.22, 0.14, 0.12), '#ffffff'));
  const ring = mesh(new THREE.RingGeometry(0.86, 1.0, 48).rotateX(-Math.PI / 2), '#ffffff', cloth), path = Array.from({ length: 22 }, () => mesh(new THREE.SphereGeometry(0.06, 8, 6), '#ffffff'));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: spot_(), sizeAttenuation: false, depthTest: false, transparent: true })); halo.scale.setScalar(0.034); halo.renderOrder = 9; group.add(halo); // finds the ball for you when it is far off, whatever its size
  const read = greenReader(group), turf = spray(group), sound = sounds();
  const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 })); trail.frustumCulled = false; group.add(trail);

  const sw = $('#g-swing');
  let hole = 0, tee = 'Blue' in card.tees ? 'Blue' : Object.keys(card.tees)[0], spot = null, strokes = 0, club = 0, mode = 'off', power = 0, held = -1, wait = 0, before = null, wind = [0, 0], was = null, marks = [], struck = 0, hitAt = 9, down = -1, top = 0, S = null, fell = null, word = '', plan = null, push = 0, pushed = 0, sure = false;
  const p = new THREE.Vector3(), v = new THREE.Vector3(), cam = new THREE.Vector3(), eye = new THREE.Vector3(), key = `golf2:${card.name}`; let kept = {}; try { kept = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* private window */ } kept.score ||= {}; tee = kept.tee in card.tees ? kept.tee : tee;
  const save = () => { try { localStorage.setItem(key, JSON.stringify({ ...kept, tee, hole })); } catch { /* nothing kept */ } }, say = t => { $('#g-say').textContent = t; }, yards = m => Math.round(m / YD), floor = (x, z) => heightAt(x, z);
  const gap = () => far([p.x, p.z], spot.pin), aim = () => [-Math.sin(st.camYaw), -Math.cos(st.camYaw)];

  function face() { player.look(Math.atan2(-(target()[0] - p.x), -(target()[1] - p.z)), -0.10); }
  function target() { // the next bend of the hole while the green is out of reach
    if (gap() < 225 * YD || spot.line.length < 3) return spot.pin; let best = spot.pin; for (let i = 1; i < spot.line.length - 1; i++) { const d = far(spot.line[i], [p.x, p.z]); if (d > 90 && far(spot.line[i], spot.pin) < gap() - 40) { best = spot.line[i]; break; } } return best; }
  const full = c => CLUBS[c][1] * YD, take = l => (l.least + l.most) / 2, under = () => LIE[strokes ? lie(p.x, p.z) : 'tee'], sent = (c, f) => full(c) * (c === PUTTER ? f * f : f * take(under())); // a putt's power is its speed
  const normal = (x, z) => { const a = floor(x + 0.5, z) - floor(x - 0.5, z), b = floor(x, z + 0.5) - floor(x, z - 0.5), m = Math.hypot(a, 1, b); return [-a / m, 1 / m, -b / m]; };
  // How far along its line a clean, straight swing would end up on this ground; trees, water and wind are left to the player.
  function ghost(c, f, d) {
    const h = 1 / 60, o = under(); let x = p.x, z = p.z, y = p.y + 0.03, fly = c !== PUTTER, l = LIE[lie(x, z)], k = 0; const s = fly ? launch(c, speedFor(c, sent(c, f)), d, o.spin) : { v: [d[0] * puttSpeed(sent(c, f)), 0, d[1] * puttSpeed(sent(c, f))] }, v = s.v;
    for (let n = 0; n < 1800; n++) {
      if (fly) { air(s, [0, 0], y - p.y, h); x += v[0] * h; y += v[1] * h; z += v[2] * h; const g = floor(x, z); if (y <= g) { y = g; l = LIE[lie(x, z)]; if (bounce(s, normal(x, z), l) < 0.7) fly = false; } }
      else { const q = Math.hypot(v[0], v[2]), a = floor(x + 0.5, z) - floor(x - 0.5, z), b = floor(x, z + 0.5) - floor(x, z - 0.5); if (q < 0.06) break; if (++k % 12 === 0) l = LIE[lie(x, z)]; const r = Math.max(0, q - l.roll * h) / q; v[0] = v[0] * r - a * ROLL * h; v[2] = v[2] * r - b * ROLL * h; x += v[0] * h; z += v[2] * h; }
    }
    return (x - p.x) * d[0] + (z - p.z) * d[1];
  }
  function pick() { // what a caddie would hand you
    const l = strokes ? lie(p.x, p.z) : 'tee', d = gap(); if (l === 'green' || (l === 'fringe' && d < 14)) return PUTTER; if (d < 24) return CHIP; if (l === 'sand' && d < 70) return CHIP - 1; const least = { tee: 0, sand: 5, tall: 6, rough: 3 }[l] ?? 1, u = [(spot.pin[0] - p.x) / d, (spot.pin[1] - p.z) / d]; for (let c = CHIP; c > least; c--) if (ghost(c, 0.98, u) >= d) return c; return least;
  }
  let asked = '', answer = 1;
  function need() { // the power that would stop it by the pin; more than 1 when it is out of reach
    const key = `${club},${strokes},${p.x.toFixed(2)},${p.z.toFixed(2)},${Math.round(st.camYaw * 25)}`; if (key === asked) return answer; asked = key;
    const d = gap() + (club === PUTTER ? 0.35 : 0), u = aim(); if (ghost(club, 1, u) < d) return answer = 1.01; let a = 0, b = 1; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (ghost(club, m, u) < d) a = m; else b = m; } return answer = b;
  }

  const level = () => { const d = gap(); return club === PUTTER ? Math.sqrt((d + 0.3) / full(PUTTER)) : d / sent(club, 1); }; // the power that carries to the pin on level ground in still air: the rest is yours to judge

  // the distance you mean to hit it: the pin's until you change it. In metres, on level ground
  const unit = () => club === PUTTER ? 0.3048 : YD, most = () => sent(club, club === PUTTER ? 1 : OVER), mark = () => plan === null ? Math.min(1, level()) : club === PUTTER ? Math.sqrt(plan / full(PUTTER)) : plan / sent(club, 1);
  function nudge(n) { if (mode !== 'aim' || held >= 0 || down >= 0) return; const u = unit(); plan = Math.max(u, Math.min(most(), (Math.round(sent(club, mark()) / u) + n) * u)); mapAt = 1; }

  function setUp(i) { // stand on the tee
    hole = (i + 18) % 18; spot = layout(hole, tee); strokes = 0; before = null; p.set(spot.tee[0], floor(...spot.tee), spot.tee[1]); const a = Math.random() * 6.283, w = Math.random() * 5; wind = [Math.cos(a) * w, Math.sin(a) * w];
    const [x, z] = spot.pin, y = floor(x, z); pole.position.set(x, y, z); cup.position.set(x, y + 0.006, z); read.build(land.green.find(g => far(g.c, spot.pin) < 0.1), floor); flag.position.set(x, y, z); address(); face(); club = pick(); show(); map();
    const u = aim(), hue = { Blue: '#2458b8', White: '#f7f7f2', Gold: '#d8a93a', Red: '#c23a2c' }[tee]; blocks.forEach((b, k) => { const s = k ? 2.2 : -2.2, bx = p.x - u[1] * s, bz = p.z + u[0] * s; paint(b.geometry, hue); b.position.set(bx, floor(bx, bz) + 0.07, bz); b.rotation.y = st.camYaw; });
    say(`Hole ${hole + 1}. ${card.par[hole] === 3 ? 'One good swing gets you there.' : document.body.classList.contains('touch') ? 'Drag to aim. Hold for power, then tap at the line.' : 'Turn to aim. Hold Space for power, then tap it at the line.'}`); save();
  }
  function address() { mode = 'aim'; sure = false; power = 0; held = -1; down = -1; plan = null; push = 0; sw.textContent = 'Hold to swing'; fell = null; marks = []; trail.visible = false; box.classList.remove('done', 'flying'); }
  function show() {
    const l = strokes ? lie(p.x, p.z) : 'tee', o = LIE[l], [name, c] = CLUBS[club], d = gap(), up = floor(...spot.pin) - p.y;
    $('#g-hole').textContent = `Hole ${hole + 1}`; $('#g-info').textContent = `Par ${card.par[hole]} · ${card.tees[tee][hole]} yd · Handicap ${card.hcp[hole]}`; $('#g-tees').value = tee;
    $('#g-dist').innerHTML = `<b>${d < 25 ? `${Math.round(d * 3.281)} ft` : `${yards(d)} yd`}</b> to the pin${Math.abs(up) > 1 ? `, ${Math.abs(Math.round(up * 3.281))} ft ${up > 0 ? 'up' : 'down'}` : ''}<br>${o.name}${o.least < 0.95 && club !== PUTTER ? `, ${Math.round(o.least * 100)}–${Math.round(o.most * 100)}% distance` : ''}<i class="g-br"> · </i>Stroke ${strokes + 1} · wind ${Math.round(Math.hypot(...wind) * 2.237)} mph <span id="g-wind">↑</span>`;
    if (mode === 'aim' && down < 0) sw.textContent = short() ? 'Tap to knock it in' : 'Hold to swing';
    $('#g-club').textContent = club === PUTTER ? name : `${name} · ${Math.round(c * take(o))} yd`; 
  }

  // err: the timing of the strike, 0 clean, -1 early (left), 1 late (right), past that a real mishit
  const dice = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  const short = () => club === PUTTER && gap() <= 1.6; // five feet or less: a quick tap knocks it straight in
  function tapIn() { const d = gap(), q = puttSpeed(d + 0.35); before = p.clone(); fell = null; strokes++; struck = hitAt = 0; power = 0.12; sure = true; v.set((spot.pin[0] - p.x) / (d || 1) * q, 0, (spot.pin[1] - p.z) / (d || 1) * q); mode = 'roll'; marks = [p.clone()]; trail.visible = false; box.classList.add('flying'); sound.putt(0.12); cam.copy(camera.position); }
  function strike(err = 0) {
    const u = aim(), o = under(), f = Math.max(0.02, power), over = Math.max(0, f - 1) * 12, putt = club === PUTTER; if (Math.abs(err) < 0.2) err = 0; const wild = o.wild * (1 + over) * (0.6 + 0.4 * Math.min(1, f));
    const turn = putt ? dice() * 0.012 : (err * 0.030 + dice() * 0.014) * wild, tilt = Math.max(-0.7, Math.min(0.7, (err * 0.26 + dice() * 0.05) * wild)), c = Math.cos(turn), n = Math.sin(turn), d = [u[0] * c - u[1] * n, u[0] * n + u[1] * c], got = o.least + (o.most - o.least) * Math.random();
    before = p.clone(); fell = null; const l = strokes ? lie(p.x, p.z) : 'tee'; strokes++; struck = 0; hitAt = 0; down = -1;
    if (putt) { const q = puttSpeed(full(club) * f * f) * (1 + dice() * 0.02); v.set(d[0] * q, 0, d[1] * q); mode = 'roll'; word = ''; sound.putt(f); }
    else { S = launch(club, speedFor(club, full(club) * f * got * (1 + dice() * 0.018) * (1 - 0.07 * err * err)), d, o.spin * (0.94 + Math.random() * 0.12), tilt); v.set(...S.v); p.y += 0.03; mode = 'fly'; word = err === 0 ? 'Pure.' : Math.abs(err) > 1.25 ? (err < 0 ? 'Hooked it.' : 'Sliced it.') : Math.abs(err) > 0.55 ? (err < 0 ? 'Early: pulled left.' : 'Late: pushed right.') : 'Solid.'; sound.hit(f, l === 'sand', err); if (l !== 'tee') turf.burst(p, d, l === 'sand' ? '#e6dab9' : '#4c5f2a', l === 'sand' ? 1.5 : 1); }
    marks = [p.clone()]; trail.visible = !putt; box.classList.add('flying'); say(word); cam.copy(camera.position);
  }
  const slope = () => [(floor(p.x + 0.5, p.z) - floor(p.x - 0.5, p.z)), (floor(p.x, p.z + 0.5) - floor(p.x, p.z - 0.5))];
  const wet = () => ground.wet(p.x, p.z) > 0.5, holed = q => { const d = far([p.x, p.z], spot.pin); return (d < 0.068 && q < 1.75) || (d < 0.035 && q < 2.4); } ;

  function step() { // one 120th of a second
    const kind = lie(p.x, p.z), l = LIE[kind], y = floor(p.x, p.z), x0 = p.x, y0 = p.y, z0 = p.z;
    if (mode === 'fly') {
      S.v = v.toArray(); air(S, wind, p.y - before.y, DT); v.set(...S.v); p.addScaledVector(v, DT);
      for (const [x, z, h, k] of near(p.x, p.z)) { const d = Math.hypot(p.x - x, p.z - z), up = p.y - floor(x, z); if (up > h) continue; if (d < 0.18 + h * 0.016) { const n = [(p.x - x) / (d || 1), (p.z - z) / (d || 1)], q = v.x * n[0] + v.z * n[1]; if (q < 0) { v.x = (v.x - 2 * q * n[0]) * 0.4; v.z = (v.z - 2 * q * n[1]) * 0.4; say('Off the trunk.'); } } else if (!struck && up > h * 0.3 && d < h * (k === 'p' ? 0.14 : 0.24)) { v.multiplyScalar(0.35 + 0.35 * Math.random()); v.x += dice() * 4; v.z += dice() * 4; S.spin *= 0.2; struck = 40; say('Into the branches.'); } }
      if (struck) struck--;
      const g = floor(p.x, p.z); if (p.y <= g) { p.y = g; if (!fell) { fell = p.clone(); sound.land(kind, v.length()); if (kind === 'sand') turf.burst(p, [v.x / 20, v.z / 20], '#e6dab9', 0.8); } S.v = v.toArray(); const up = bounce(S, normal(p.x, p.z), l); v.set(...S.v); if (up < 0.7) { mode = 'roll'; v.y = 0; } }
    } else {
      const s = Math.hypot(v.x, v.z), [a, b] = sure ? [0, 0] : slope(); if (s < 0.06 && Math.hypot(a, b) * ROLL < l.roll * 1.15) return rest(); const k = Math.max(0, s - l.roll * DT) / (s || 1); v.x = v.x * k - a * ROLL * DT; v.z = v.z * k - b * ROLL * DT; p.x += v.x * DT; p.z += v.z * DT; const g = floor(p.x, p.z); p.y = g; if (holed(s)) return inTheHole();
      for (const [x, z, h] of near(p.x, p.z)) { const d = Math.hypot(p.x - x, p.z - z); if (d < 0.15 + h * 0.016) { p.x = x0; p.z = z0; v.multiplyScalar(-0.3); break; } }
    }
    if (solids.hit(p.x, p.y + 0.06, p.z, 0.05)) { p.set(x0, y0, z0); v.x *= -0.35; v.z *= -0.35; v.y *= 0.5; if (solids.hit(p.x, p.y + 0.06, p.z, 0.05)) { p.y += 0.3; } }
    if (y - p.y > 3) p.y = y;
    const B = data.terrain; if (p.x < player.bound[0] + 12 || p.x > player.bound[2] - 12 || p.z < player.bound[1] + 12 || p.z > player.bound[3] - 12) return penalty('Off the map'); if (B && p.y - floor(p.x, p.z) < 0.1 && wet()) return penalty('In the water');
  }
  function penalty(why) { strokes++; p.copy(before); say(`${why}. One stroke, and play it again from there.`); mode = 'rest'; wait = 1.2; if (strokes >= card.par[hole] + 7) finish(); }
  function rest() { p.y = floor(p.x, p.z); mode = 'rest'; wait = 0.9; const l = lie(p.x, p.z); say(l === 'green' ? `On the green, ${Math.round(gap() * 3.281)} ft left.` : `${fell ? `${yards(far([before.x, before.z], [fell.x, fell.z]))} carry, ${yards(far([before.x, before.z], [p.x, p.z]))} in all. ` : ''}${LIE[l].name}, ${yards(gap())} yd left.`); if (strokes >= card.par[hole] + 7) { say('Picked up.'); finish(); } }
  function inTheHole() { sound.cup(); const d = strokes - card.par[hole]; p.set(spot.pin[0], floor(...spot.pin) - 0.03, spot.pin[1]); say(strokes === 1 ? 'Hole in one!' : `${TERM[d + 3] || `${d} over`}${d <= 0 ? '!' : '.'} ${strokes} on a par ${card.par[hole]}.`); finish(); }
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
    const u = aim(), c = T([p.x, p.z]), far_ = sent(club, mark()), e = T([p.x + u[0] * far_, p.z + u[1] * far_]); if (mode === 'aim' && club !== PUTTER) { g2.strokeStyle = '#fff'; g2.lineWidth = 2; g2.setLineDash([7, 6]); g2.beginPath(); g2.moveTo(...c); g2.lineTo(...e); g2.stroke(); g2.setLineDash([]); g2.beginPath(); g2.arc(...e, 6, 0, 7); g2.stroke(); }
    const f = T(b); g2.strokeStyle = '#1b1b1b'; g2.lineWidth = 2; g2.beginPath(); g2.moveTo(...f); g2.lineTo(f[0], f[1] - 18); g2.stroke(); g2.fillStyle = '#d8482c'; g2.fillRect(f[0], f[1] - 18, 12, 8); g2.fillStyle = '#fff'; g2.strokeStyle = '#1b1b1b'; g2.beginPath(); g2.arc(...c, 5, 0, 7); g2.fill(); g2.stroke();
  }

  // ---- input
  const press = () => { if (mode !== 'aim') return; if (down >= 0) return strike((LINE - down) / 0.075); if (held < 0) { held = 0; power = 0; } };
  const let_ = () => { if (held < 0 || mode !== 'aim') return; const quick = held < 0.3; held = -1; if (quick && short()) return tapIn(); if (power < 0.03) { power = 0; return; } if (club === PUTTER) return strike(); down = top = LINE + (1 - LINE) * power / OVER; sw.textContent = 'Tap at the line'; };
  const act = { less() { if (down >= 0) return; plan = null; club = Math.max(0, club - 1); show(); map(); }, more() { if (down >= 0) return; plan = null; club = Math.min(PUTTER, club + 1); show(); map(); }, next() { if (hole === 17) { sheet(true); address(); setUp(0); sheet(true); } else setUp(hole + 1); }, again() { setUp(hole); }, card() { sheet(); }, skip() { setUp(hole + 1); }, quit() { stop(); }, clear() { kept.score = {}; save(); sheet(false); setUp(0); } };
  box.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { act[b.dataset.g](); dom.focus(); } }); $('#g-tees').addEventListener('change', e => { tee = e.target.value; setUp(hole); dom.focus(); });
  sw.addEventListener('pointerdown', e => { e.preventDefault(); try { sw.setPointerCapture(e.pointerId); } catch { /* already up */ } press(); }); sw.addEventListener('pointerup', let_); sw.addEventListener('pointercancel', () => { held = -1; power = 0; }); sw.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => { if (mode === 'off' || e.ctrlKey || e.metaKey) return; if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) press(); } else if (e.repeat) return; else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') { e.preventDefault(); push = e.code === 'ArrowUp' ? 1 : -1; pushed = 0; nudge(push); } else if (e.code === 'KeyQ') act.less(); else if (e.code === 'KeyE') act.more(); else if (e.code === 'Enter' && mode === 'done') { e.preventDefault(); act.next(); } });
  addEventListener('keyup', e => { if (e.code === 'Space') let_(); if (/^Arrow(Up|Down)$/.test(e.code)) push = 0; }); addEventListener('blur', () => { push = 0; });
  for (const b of box.querySelectorAll('[data-n]')) { const n = +b.dataset.n; b.addEventListener('pointerdown', e => { e.preventDefault(); push = n; pushed = 0; nudge(n); }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, () => { push = 0; }); b.addEventListener('click', e => { if (!e.detail) nudge(n); }); b.addEventListener('contextmenu', e => e.preventDefault()); } dom.addEventListener('mousedown', () => { if (mode !== 'off' && document.pointerLockElement === dom) press(); }); addEventListener('mouseup', e => { if (e.target !== sw) let_(); });

  function start(n = kept.hole || 0) { if (mode !== 'off') return; was = season(); st.busy = true; if (st.fly) player.setFly(false); group.visible = true; box.hidden = false; document.body.classList.add('golfing'); mode = 'aim'; onChange?.(true, was); setUp(n); }
  function stop() { if (mode === 'off') return; mode = 'off'; lift = 0; camera.clearViewOffset(); st.busy = false; group.visible = false; box.hidden = true; $('#g-card').hidden = true; document.body.classList.remove('golfing'); player.become(st.who); player.go(p.x, p.z); onChange?.(false, was); }

  let mapAt = 0, idle = 0, lift = 0;
  function frame_(on) { // on an upright phone the controls cover the bottom of the picture: raise it until the ball clears them
    let want = 0; if (on) { camera.updateMatrixWorld(); eye.set(p.x, p.y, p.z).project(camera); want = Math.max(0, Math.min(0.45, (1 - eye.y) / 2 + lift - ($('#g-play').offsetTop - 26) / innerHeight)); }
    if (Math.abs(want - lift) < 1e-3 && !want) { if (lift || camera.view?.enabled) { lift = 0; camera.clearViewOffset(); } return; } lift += (want - lift) * 0.15; const w = innerWidth, h = innerHeight; camera.setViewOffset(w, h, 0, h * lift, w, h);
  }
  function update(dt) {
    idle += dt; if (mode === 'aim' || mode === 'done') { if (held >= 0) { held += dt; const t = held / (club === PUTTER ? 1.9 : 1.15) % 2; power = (t < 1 ? t : 2 - t) * (club === PUTTER ? 1 : OVER); } if (down >= 0) { down -= dt * (1.05 + 0.35 * power) * (under().wild > 1.5 ? 1.12 : 1); if (down <= 0) strike(1.4); } } else if (mode === 'rest') { if ((wait -= dt) < 0) { address(); face(); club = pick(); show(); map(); } }
    else for (let i = Math.round(Math.min(dt, 0.1) / DT); i > 0 && (mode === 'fly' || mode === 'roll'); i--) step();
    if (push && (pushed += dt) > 0.35) { const n = Math.floor((pushed - 0.35) * 24); if (n) { nudge(push * n); pushed -= n / 24; } } // held down, it runs
    if (st.stick.x && mode === 'aim' && down < 0) st.camYaw -= st.stick.x * dt * 0.8;
    const u = aim(), moving = mode === 'fly' || mode === 'roll', B = moving || mode === 'rest' ? before : p, snowy = snow.depthAt(p.x, p.z);
    hitAt += dt; const gone = moving || mode === 'rest', off = 0.84; // standing to the ball, side on to the hole
    player.stand(dt, B.x + u[1] * off, B.z - u[0] * off, st.camYaw - Math.PI / 2, { back: held >= 0 ? Math.min(1, power) : down >= 0 ? Math.min(1, power) * Math.max(0, (down - LINE) / (top - LINE)) : 0, through: gone ? Math.min(1, 0.05 + hitAt / 0.32) : 0, putt: club === PUTTER });
    const r = RAD; ball.geometry = U.uWinter.value > 0.5 ? yellow : white; ball.position.set(p.x, p.y + r + snowy, p.z);
    if (moving || mode === 'rest') { // follow the ball, a little behind and above
      const sp = Math.hypot(v.x, v.z), d = sp > 0.5 && moving ? [v.x / sp, v.z / sp] : [-Math.sin(st.camYaw), -Math.cos(st.camYaw)], back = club === PUTTER ? 3.4 : 11, up = club === PUTTER ? 1.7 : 4.5; eye.set(p.x - d[0] * back, 0, p.z - d[1] * back); eye.y = Math.max(p.y + up, floor(eye.x, eye.z) + 1.6); cam.lerp(eye, 1 - Math.exp(-dt * (club === PUTTER ? 3 : 2.4))); cam.y = Math.max(cam.y, floor(cam.x, cam.z) + 1.2); camera.position.copy(cam); camera.lookAt(p.x, p.y + 0.3, p.z);
    } else if (mode === 'done') { const a = idle * 0.18; eye.set(p.x + Math.cos(a) * 6, 0, p.z + Math.sin(a) * 6); eye.y = floor(eye.x, eye.z) + 2.6; camera.position.lerp(eye, 1 - Math.exp(-dt * 2)); camera.lookAt(p.x, p.y + 1, p.z); }
    else { const h = club === PUTTER ? 2.0 : 1.85, bk = (club === PUTTER ? 3.6 : 4.0) * (camera.aspect < 1 ? 1.45 : 1), x = p.x - u[0] * bk, z = p.z - u[1] * bk; camera.position.set(x, Math.max(p.y + h, floor(x, z) + 0.9), z); const f = 30, t = Math.tan(Math.max(-0.7, Math.min(0.5, st.camPitch))); camera.lookAt(p.x + u[0] * f, p.y + h + t * (f + bk) , p.z + u[1] * f); }
    frame_(camera.aspect < 1 && mode === 'aim');
    const fov = camera.aspect < 1 ? 72 : 55; if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
    const away = camera.position.distanceTo(ball.position); ball.scale.setScalar(Math.max(1, Math.min(1.7, away * 0.12))); ball.position.y += r * (ball.scale.x - 1); halo.visible = away > 9 && mode !== 'done'; halo.position.copy(ball.position); read.show(club === PUTTER && mode !== 'done' && mode !== 'fly', U.uTime.value, snowy); turf.update(dt);
    const fd = camera.position.distanceTo(pole.position), fs = Math.max(1, fd / 95); pole.scale.set(fs, 1 + (fs - 1) * 0.5, fs); flag.scale.setScalar(1 + (fs - 1) * 0.5); flag.rotation.y = Math.atan2(-wind[1], wind[0]) + 0.12 * Math.sin(idle * 3);
    const A = flag.geometry.attributes.position; for (let i = 0; i < A.count; i++) { const x = A.getX(i); A.setZ(i, Math.sin(idle * 6 - x * 9) * 0.05 * x / 0.6); } A.needsUpdate = true;
    if (moving) { const q = marks[marks.length - 1]; if (q.distanceTo(p) > 0.8 && marks.length < 700) marks.push(p.clone()); trail.geometry.dispose(); trail.geometry = new THREE.BufferGeometry().setFromPoints(marks.length > 1 ? marks : [p, p]); }
    const showing = mode === 'aim', R = club === PUTTER ? sent(PUTTER, mark()) : sent(club, held >= 0 || down >= 0 ? power : mark()); ring.visible = showing && club !== PUTTER; // where it would carry on level ground
    path.forEach((m, i) => { const s = (i + 1) / path.length * R, x = p.x + u[0] * s, z = p.z + u[1] * s; m.visible = showing && club === PUTTER; if (!m.visible) return; m.position.set(x, floor(x, z) + 0.02 + snowy, z); m.scale.setScalar(Math.max(0.22, camera.position.distanceTo(m.position) * 0.03)); });
    if (showing) { const x = p.x + u[0] * R, z = p.z + u[1] * R; ring.position.set(x, floor(x, z) + 0.12 + snowy, z); ring.scale.setScalar(Math.max(0.6, camera.position.distanceTo(ring.position) * 0.012)); }
    const at = f => club === PUTTER ? f * 100 : (LINE + (1 - LINE) * f / OVER) * 100; $('#g-meter i').style.width = `${power ? at(power) : 0}%`; $('#g-meter').classList.toggle('putt', club === PUTTER); { const b = $('#g-meter b'); b.hidden = down < 0; b.style.left = `${Math.max(0, down) * 100}%`; } const w = $('#g-wind'); if (w) w.style.transform = `rotate(${Math.atan2(wind[0], -wind[1]) + st.camYaw}rad)`;
    { const n = mode === 'aim' ? mark() : 2, m = $('#g-meter u'); m.hidden = n > OVER; m.style.left = `${Math.min(99, at(n))}%`; if (n < 2) { const t = `Aim for ${Math.round(sent(club, n) / unit())} ${club === PUTTER ? 'ft' : 'yd'}`, e = $('#g-aim'); if (e.textContent !== t) e.textContent = t; } }
    if ((mapAt += dt) > (moving || held >= 0 ? 0.15 : 0.2)) { mapAt = 0; map(); }
  }
  return { get on() { return mode !== 'off'; }, get state() { return { hole, mode, strokes, club, p: p.toArray(), pin: spot?.pin, gap: spot && gap(), need: spot && need(), score: kept.score }; }, start, stop, update, press, release: let_, setPower(f, err = 0) { held = -1; power = f; strike(err); }, setUp, layout, lie, debugPlace(x, z) { strokes = 2; p.set(x, floor(x, z), z); address(); face(); club = PUTTER; show(); } };
}

// ---- the long grass, read from the same small picture the ground shader colours it by (terrain.js: tall)
function longGrass(L) {
  if (!L?.img) return () => 0; const c = document.createElement('canvas'); c.width = L.img.width; c.height = L.img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(L.img, 0, 0); const px = g.getImageData(0, 0, c.width, c.height).data, W = (L.nx - 1) * L.dx, D = (L.nz - 1) * L.dz;
  return (x, z) => { const i = Math.floor((x - L.x0) / W * c.width), j = Math.floor((z - L.z0) / D * c.height); if (i < 0 || j < 0 || i >= c.width || j >= c.height) return 0; const o = (j * c.width + i) * 4, t = Math.min(1, Math.max(0, ((px[o] - px[o + 1]) / (px[o] + px[o + 1] + 1) + 0.055) / 0.085)); return t * t * (3 - 2 * t); };
}

// ---- reading a green: a grid laid on it, blue where it is level, yellow, then red where it is steep, with beads running downhill
function greenReader(group) {
  const time = { value: 0 }, grid = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }));
  const beads = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time }, vertexShader: 'attribute vec4 aRun; uniform float time; varying float vA; void main() { float t = fract(aRun.w + time * 0.45); vA = sin(t * 3.1416); vec4 m = modelViewMatrix * vec4(position + aRun.xyz * (t - 0.5), 1.0); gl_Position = projectionMatrix * m; gl_PointSize = clamp(projectionMatrix[1][1] * 17.0 / -m.z, 1.5, 6.0); }', fragmentShader: 'varying float vA; void main() { if (length(gl_PointCoord - 0.5) > 0.5) discard; gl_FragColor = vec4(1.0, 1.0, 0.92, vA * 0.95); }' }));
  for (const m of [grid, beads]) { m.frustumCulled = false; m.visible = false; m.renderOrder = 3; group.add(m); } const col = new THREE.Color();
  return {
    build(green, floor) {
      const P = [], C = [], B = [], A = []; if (green) { const tone = k => { const t = Math.min(1, k / 0.07); return col.setHSL(0.58 - 0.58 * t, 0.9, 0.55); }, steep = (x, z) => [(floor(x + 0.6, z) - floor(x - 0.6, z)) / 1.2, (floor(x, z + 0.6) - floor(x, z - 0.6)) / 1.2];
        const put = (x, z) => { const [a, b] = steep(x, z), c = tone(Math.hypot(a, b)); P.push(x, floor(x, z) + 0.018, z); C.push(c.r, c.g, c.b); }, in_ = (x, z) => inside(green.r, x, z);
        for (let x = Math.ceil(green.x0); x < green.x1; x++) for (let z = Math.ceil(green.z0); z < green.z1; z++) { if (!in_(x, z)) continue; for (const [i, j] of [[1, 0], [0, 1]]) if (in_(x + i, z + j)) for (let k = 0; k < 2; k++) { put(x + i * k / 2, z + j * k / 2); put(x + i * (k + 1) / 2, z + j * (k + 1) / 2); }
          const X = x + 0.5, Z = z + 0.5, [a, b] = steep(X, Z), s = Math.hypot(a, b); if (s < 0.004 || !in_(X, Z)) continue; const l = Math.min(1.5, 0.2 + s * 22) / s; B.push(X, floor(X, Z) + 0.03, Z); A.push(-a * l, -s * s * l, -b * l, (x * 0.37 + z * 0.61) % 1); } }
      for (const m of [grid, beads]) { m.geometry.dispose(); m.geometry = new THREE.BufferGeometry(); } grid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); grid.geometry.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); beads.geometry.setAttribute('position', new THREE.Float32BufferAttribute(B, 3)); beads.geometry.setAttribute('aRun', new THREE.Float32BufferAttribute(A, 4));
    },
    show(on, t, lift) { grid.visible = beads.visible = on; grid.position.y = beads.position.y = lift; time.value = t % 1000; },
  };
}

// a ring that marks the ball from far away
function spot_() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.lineWidth = 9; g.strokeStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(32, 32, 24, 0, 7); g.stroke(); g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke(); return new THREE.CanvasTexture(c); }

// turf or sand thrown up by a strike
function spray(group) {
  const N = 46, at = new Float32Array(N * 3).fill(-999), v = [], m = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 0.045, transparent: true, depthWrite: false })); m.geometry.setAttribute('position', new THREE.BufferAttribute(at, 3)); m.frustumCulled = false; m.visible = false; group.add(m); let age = 9;
  return {
    burst(p, d, hex, k) { m.material.color.set(hex); m.visible = true; age = 0; for (let i = 0; i < N; i++) { at.set([p.x, p.y + 0.02, p.z], i * 3); const s = k * (0.8 + Math.random() * 2.4), a = (Math.random() - 0.5) * 1.3; v[i] = [(d[0] * Math.cos(a) - d[1] * Math.sin(a)) * s, k * (0.8 + Math.random() * 2.4), (d[0] * Math.sin(a) + d[1] * Math.cos(a)) * s]; } },
    update(dt) { if (age > 1.4) { m.visible = false; return; } age += dt; m.material.opacity = Math.max(0, 1 - age / 1.3); for (let i = 0; i < N; i++) { if (!v[i]) continue; v[i][1] -= G * dt; for (let k = 0; k < 3; k++) at[i * 3 + k] += v[i][k] * dt; } m.geometry.attributes.position.needsUpdate = true; },
  };
}

// short sounds made on the spot: the strike, a putt, the landing, the cup
function sounds() {
  let ctx; const wake = () => { try { ctx ||= new AudioContext(); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx.state !== 'closed'; } catch { return false; } };
  const noise = (len, freq, q, loud, type = 'bandpass') => { const n = Math.round(ctx.sampleRate * len), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-6 * i / n); const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = loud; s.connect(f).connect(g).connect(ctx.destination); s.start(); };
  const tone = (freq, len, loud, wait = 0) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + wait; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + len); g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len); };
  return {
    hit(f, sand, err) { if (!wake()) return; if (sand) noise(0.22, 900, 0.6, 0.5); else { noise(0.06, err ? 1700 : 2600, 1.2, 0.35 + 0.4 * f); tone(err ? 420 : 760, 0.07, 0.10 + 0.12 * f); } },
    putt(f) { if (wake()) { tone(980, 0.05, 0.08 + 0.1 * f); noise(0.025, 2200, 1, 0.12); } }, land(l, v) { if (wake()) noise(0.1, l === 'sand' ? 700 : 260, 0.7, Math.min(0.3, v * 0.01), l === 'sand' ? 'bandpass' : 'lowpass'); }, cup() { if (wake()) for (const [i, w] of [[620, 0], [540, 0.09], [480, 0.16]]) tone(i, 0.07, 0.14, w); },
  };
}
