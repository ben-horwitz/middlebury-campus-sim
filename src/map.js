// map.js: the campus map. A small one sits in the corner on a computer; M, or the Map button, opens the big one: drag to
// move, wheel or pinch to zoom, tap a spot (or pick a name from the search) and press Go here. North is up. Everything is
// drawn from the same data as the ground outside, in metres.
import { toPts, inside, centroid, area } from './geom.js';

const LOOK = {
  fall: { land: '#dfe0c6', grass: '#cfdcac', wood: '#a9bf8b', pitch: '#b7d08f', fairway: '#b5d487', green: '#8fc46c', sand: '#efe2b8', water: '#8fbcd0', paving: '#d3d0c6', roadEdge: '#b3ab98', road: '#ffffff', path: '#f6efdc', house: '#c9b9a0', named: '#9c6b4a', line: '#6f5238' },
  winter: { land: '#e4eaeb', grass: '#dbe5e3', wood: '#b4c8c0', pitch: '#dce7e2', fairway: '#dbe8dd', green: '#c3dbc6', sand: '#e9e4d2', water: '#a5c6d8', paving: '#c6cccf', roadEdge: '#87939a', road: '#ffffff', path: '#aab4b9', house: '#c4b8ab', named: '#8b5f45', line: '#5f4634' },
};
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function createMap({ data, field, places = [], shops = [], player, season, allowed, onGo }) {
  const $ = id => document.getElementById(id), board = $('map'), cv = $('m-view'), g = cv.getContext('2d'), mini = $('mini'), mg = mini.getContext('2d'), find = $('m-find'), list = $('m-list');
  const X0 = field.x0, Z0 = field.z0, W = field.W, D = field.D;
  // ---- what is drawn, as ready-made outlines in world metres
  const shape = list => { const p = new Path2D(); for (const rings of list) for (const r of rings) { r.forEach(([x, z], i) => i ? p.lineTo(x, z) : p.moveTo(x, z)); p.closePath(); } return p; };
  const areas = k => shape(data.areas.filter(a => k.includes(a.k)).map(a => a.rings.map(toPts))), course = k => shape((data.golf?.[k] || []).map(a => a.r.map(toPts)));
  const land = [['grass', areas(['grass', 'park', 'field'])], ['wood', areas(['wood'])], ['pitch', areas(['pitch'])], ['fairway', course('fairway')], ['green', course('green')], ['green', course('tee')], ['sand', course('bunker')], ['water', areas(['water'])], ['paving', areas(['paving'])]];
  const lines = new Map(); for (const p of data.paths) { const k = `${p.k === 'road' ? 'road' : 'path'} ${Math.max(1, Math.round(p.w || 2))}`; if (!lines.has(k)) lines.set(k, new Path2D()); const l = lines.get(k); toPts(p.p).forEach(([x, z], i) => i ? l.lineTo(x, z) : l.moveTo(x, z)); }
  const roofs = data.buildings.map(b => ({ n: b.name, rings: b.rings.map(toPts) })), plainRoofs = shape(roofs.filter(b => !b.n).map(b => b.rings)), namedRoofs = shape(roofs.filter(b => b.n).map(b => b.rings));
  // ---- names: the signpost's places first, then buildings by size, then the shops
  const names = [], seen = new Set(), add = (n, at, rank, more) => { const k = plain(n); if (seen.has(k)) return; seen.add(k); names.push({ n, k, at, rank, ...more }); };
  for (const p of places) if (p.go !== 'ski') add(p.n, p.at, 0, { from: p.from, up: p.up });
  for (const b of roofs.filter(b => b.n).sort((a, b) => Math.abs(area(b.rings[0])) - Math.abs(area(a.rings[0])))) { const c = centroid(b.rings[0]); add(b.n, c, names.some(q => q.rank === 0 && inside(b.rings, ...q.at)) ? 4 : Math.abs(area(b.rings[0])) > 900 ? 1 : 2, { b }); } // 4: the signpost already names it; still found by a search
  for (const q of names) { const b = q.b || roofs.find(b => inside(b.rings, ...q.at)); if (b) q.drop = Math.max(...b.rings[0].map(p => p[1])) - q.at[1], q.lift = q.at[1] - Math.min(...b.rings[0].map(p => p[1])); }
  for (const s of shops) add(s.n, s.at, 3, { from: [s.at[0] + s.out[0] * 5, s.at[1] + s.out[1] * 5] });

  function scene(c, k, hue) { // k: pixels per metre, so thin things stay visible when far out
    const L = LOOK[hue]; c.fillStyle = L.land; c.fillRect(X0, Z0, W, D); for (const [n, p] of land) { c.fillStyle = L[n]; c.fill(p, 'evenodd'); }
    c.lineCap = c.lineJoin = 'round'; for (const kind of ['path', 'edge', 'road']) for (const [key, p] of lines) { const [what, w] = key.split(' '); if (what !== (kind === 'path' ? 'path' : 'road') || (kind === 'path' && k < 0.35)) continue; c.strokeStyle = kind === 'path' ? L.path : kind === 'edge' ? L.roadEdge : L.road; c.lineWidth = Math.max(+w, (kind === 'path' ? 0.9 : 1.6) / k) + (kind === 'edge' ? 2 / k : 0); c.stroke(p); }
    c.fillStyle = L.house; c.fill(plainRoofs, 'evenodd'); c.fillStyle = L.named; c.fill(namedRoofs, 'evenodd'); c.strokeStyle = L.line; c.lineWidth = 0.8 / k; c.stroke(namedRoofs);
  }
  const me = (c, x, y, s) => { c.save(); c.translate(x, y); c.rotate(-player.state.camYaw); c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.72, s * 0.8); c.lineTo(0, s * 0.42); c.lineTo(-s * 0.72, s * 0.8); c.closePath(); c.fillStyle = '#e8622c'; c.strokeStyle = '#fff'; c.lineWidth = s * 0.42; c.lineJoin = 'round'; c.stroke(); c.fill(); c.restore(); };

  // ---- the big one
  let open = false, cx = 0, cz = 0, k = 1, w = 0, h = 0, r = 1, asked = false, lo = 0.2; const HI = 5;
  const keep = () => { k = Math.min(HI, Math.max(lo, k)); cx = Math.min(X0 + W, Math.max(X0, cx)); cz = Math.min(Z0 + D, Math.max(Z0, cz)); }, redraw = () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; if (open) draw(); }); } };
  const world = (x, y) => [cx + (x - w / 2) / k, cz + (y - h / 2) / k], screen = ([x, z]) => [(x - cx) * k + w / 2, (z - cz) * k + h / 2];
  function size() { w = cv.clientWidth; h = cv.clientHeight; r = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(w * r); cv.height = Math.round(h * r); lo = Math.min(w / W, h / D) * 0.95; }
  function draw() {
    if (!w) return; const L = LOOK[season()]; g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = L.wood; g.fillRect(0, 0, w, h); g.setTransform(r * k, 0, 0, r * k, r * (w / 2 - cx * k), r * (h / 2 - cz * k)); scene(g, k, season()); g.setTransform(r, 0, 0, r, 0, 0);
    const used = [], p = screen([player.pos.x, player.pos.z]); used.push([p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14]); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    // a name goes under its building, or over it, or on it if that is all the room there is
    for (const q of names) { if (q.rank === 4 || (q.rank === 1 && k < 0.55) || (q.rank === 2 && k < 1.3) || (q.rank === 3 && k < 1.8)) continue; let [x, y] = screen(q.at); const Y = q.drop === undefined ? [y] : [y + q.drop * k + 10, y - q.lift * k - 10, y]; if (x < -60 || y < -20 || x > w + 60 || y > h + 20) continue;
      g.font = `${q.rank ? 650 : 800} ${q.rank ? 12.5 : 14.5}px "National Park", system-ui, sans-serif`; const t = g.measureText(q.n).width / 2 + 4, box = y => [x - t, y - 9, x + t, y + 9], spot = Y.find(y => { const b = box(y); return !used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]); }); if (spot === undefined) continue; y = spot; used.push(box(y)); g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 4; g.strokeText(q.n, x, y); g.fillStyle = q.rank === 3 ? '#7a3b12' : '#1f3a2e'; g.fillText(q.n, x, y); }
    me(g, ...p, 12); if (pin) { const [x, y] = screen(pin.at); g.beginPath(); g.arc(x, y - 20, 10, Math.PI * 0.85, Math.PI * 0.15); g.lineTo(x, y); g.closePath(); g.fillStyle = '#1f3a2e'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); g.fill(); g.beginPath(); g.arc(x, y - 20, 3.6, 0, 7); g.fillStyle = '#fff'; g.fill(); }
    const bar = [20, 50, 100, 200, 500].find(m => m * k > 60) || 500; g.fillStyle = '#1f3a2e'; g.fillRect(14, h - 20, bar * k, 3); g.fillRect(14, h - 25, 2, 8); g.fillRect(12 + bar * k, h - 25, 2, 8); g.font = '650 12px "National Park", system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(`${bar} m`, 14, h - 34); g.textAlign = 'center'; g.fillText('N', w - 24, h - 14); g.beginPath(); g.moveTo(w - 24, h - 42); g.lineTo(w - 18, h - 24); g.lineTo(w - 30, h - 24); g.fill();
  }
  function show(on) {
    if (on === open || (on && !allowed())) return; open = on; board.hidden = !on; document.body.classList.toggle('mapping-campus', on); dispatchEvent(new Event('blur')); // lets go of any key or stick that was held
    if (!on) { find.value = ''; search(); choose(null); down.clear(); dragging = false; return onGo(); } document.exitPointerLock?.(); size(); cx = player.pos.x; cz = player.pos.z; k = Math.max(lo, Math.min(w, h) / 620); keep(); draw();
  }
  function go(at, face, up = 0.04) { const fly = player.state.fly; player.go(...at); if (fly) player.setFly(true); if (face) { player.look(Math.atan2(-(face[0] - player.pos.x), -(face[1] - player.pos.z)), fly ? -0.25 : up); player.state.yaw = player.state.camYaw; } player.state.roll = 0; show(false); }
  // Where to stand to look at a building: on a walk nearby, back from its walls. Anywhere else, the spot itself.
  const walks = data.paths.filter(p => p.k !== 'road' || (p.w || 0) < 7).map(p => toPts(p.p));
  function stand(q) {
    const b = q.n && roofs.find(b => b.n === q.n && inside(b.rings, ...q.at)) || q.n && roofs.filter(b => b.n === q.n).sort((a, b) => Math.hypot(a.rings[0][0][0] - q.at[0], a.rings[0][0][1] - q.at[1]) - Math.hypot(b.rings[0][0][0] - q.at[0], b.rings[0][0][1] - q.at[1]))[0]; if (!b) return null;
    const c = centroid(b.rings[0]), wall = p => { let d = 1e9; b.rings[0].forEach((a, i, r) => { const e = r[(i + 1) % r.length], x = e[0] - a[0], z = e[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * z) / (x * x + z * z || 1))); d = Math.min(d, Math.hypot(a[0] + x * t - p[0], a[1] + z * t - p[1])); }); return d; }; let best = null;
    for (const w of walks) for (let i = 0; i + 1 < w.length; i++) { const [a, e] = [w[i], w[i + 1]], L = Math.hypot(e[0] - a[0], e[1] - a[1]), n = Math.ceil(L / 4) || 1; for (let j = 0; j <= n; j++) { const p = [a[0] + (e[0] - a[0]) * j / n, a[1] + (e[1] - a[1]) * j / n]; if (Math.hypot(p[0] - c[0], p[1] - c[1]) > 130) continue; const d = wall(p), s = Math.abs(d - 20); if (d < 9 || (best && s >= best.s) || roofs.some(o => inside(o.rings, ...p) || inside(o.rings, (p[0] * 2 + c[0]) / 3, (p[1] * 2 + c[1]) / 3) && o !== b)) continue; best = { s, p, c }; } }
    return best;
  }
  const visit = q => { const s = q.from ? null : stand(q); if (s) go(s.p, s.c, 0.1); else go(q.from || q.at, q.from && q.at, q.up); };
  // a tap picks a place; the button under the map takes you there
  let pin = null; const card = $('m-card'); function choose(q) { pin = q; card.hidden = !q; if (q) $('m-name').textContent = q.n || 'This spot'; redraw(); }
  $('m-go').addEventListener('click', () => { if (pin) visit(pin); });

  // ---- hands: one finger or the mouse moves it, two fingers or the wheel zoom, a tap goes there
  const zoom = (x, y, f) => { const a = world(x, y); k *= f; keep(); const b = world(x, y); cx += a[0] - b[0]; cz += a[1] - b[1]; keep(); redraw(); }, down = new Map(); let moved = 0, far = 0, many = false, start = null;
  const at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, spread = () => { const [a, b] = [...down.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  const slack = e => e.pointerType === 'mouse' ? 5 : 14; let dragging = false;
  cv.addEventListener('pointerdown', e => { if (e.button) return; try { cv.setPointerCapture(e.pointerId); } catch { /* already up */ } if (!down.size) { moved = far = 0; many = false; start = at(e); } down.set(e.pointerId, at(e)); if (down.size > 1) many = true; find.blur(); });
  cv.addEventListener('pointermove', e => { const was = down.get(e.pointerId); if (!was) return; const now = at(e), two = down.size === 2 && spread(); down.set(e.pointerId, now); moved = Math.hypot(now[0] - start[0], now[1] - start[1]); far = Math.max(far, moved); if (two) { const s = spread(); cx -= (s[1] - two[1]) / k; cz -= (s[2] - two[2]) / k; zoom(s[1], s[2], s[0] / (two[0] || 1)); } else if (far > slack(e)) { const f = dragging ? was : start; dragging = true; cx -= (now[0] - f[0]) / k; cz -= (now[1] - f[1]) / k; keep(); redraw(); } });
  const up = e => { if (!down.delete(e.pointerId) || e.type !== 'pointerup' || down.size || many || far > slack(e)) { if (!down.size) dragging = false; return; } const p = world(...at(e)); if (p[0] < X0 + 8 || p[1] < Z0 + 8 || p[0] > X0 + W - 8 || p[1] > Z0 + D - 8) return; const near = 14 / k, b = roofs.find(b => b.n && inside(b.rings, ...p)), q = b ? names.find(n => n.n === b.n && Math.hypot(n.at[0] - p[0], n.at[1] - p[1]) < 200) : names.find(n => (n.rank < 3 || k >= 1.8) && Math.hypot(n.at[0] - p[0], n.at[1] - p[1]) < near); choose(q || { n: '', at: p }); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('wheel', e => { e.preventDefault(); zoom(...at(e), Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  board.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m; if (m === 'close') show(false); else if (m === 'in' || m === 'out') zoom(w / 2, h / 2, m === 'in' ? 1.5 : 1 / 1.5); else if (m === 'me') { cx = player.pos.x; cz = player.pos.z; redraw(); } });

  // ---- search
  let hits = []; function search() { const q = plain(find.value.trim()); hits = q ? names.filter(n => n.k.includes(q)).sort((a, b) => (b.k.startsWith(q) - a.k.startsWith(q)) || a.rank - b.rank).slice(0, 7) : []; list.replaceChildren(...hits.map(n => { const b = document.createElement('button'); b.textContent = n.n; b.addEventListener('click', () => { find.value = ''; search(); find.blur(); cx = n.at[0]; cz = n.at[1]; k = Math.max(k, 1.4); keep(); choose(n); }); return b; })); if (q && !hits.length) { const p = document.createElement('p'); p.textContent = 'No place by that name.'; list.append(p); } list.hidden = !q; }
  find.addEventListener('input', search);
  addEventListener('keydown', e => { // while it is open the keys belong to it, and nothing outside moves
    if (e.ctrlKey || e.metaKey || e.altKey) return; const typing = e.target === find; if (!open) { if (e.code === 'KeyM' && !e.repeat && allowed()) { e.preventDefault(); show(true); } return; }
    e.stopImmediatePropagation(); if (e.code === 'Escape' || (e.code === 'KeyM' && !typing)) { e.preventDefault(); return show(false); } if (typing) { if (e.code === 'Enter' && hits[0]) list.firstChild.click(); return; }
    if (e.code === 'Enter' && pin) { e.preventDefault(); return visit(pin); }
    const s = 70 / k, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.code]; if (d) { e.preventDefault(); cx += d[0]; cz += d[1]; keep(); redraw(); } else if (e.key === '+' || e.key === '=') zoom(w / 2, h / 2, 1.3); else if (e.key === '-') zoom(w / 2, h / 2, 1 / 1.3);
  }, true);
  addEventListener('resize', () => { if (open) { size(); keep(); draw(); } }); for (const b of [mini, $('m-open')]) b.addEventListener('click', () => show(true));

  // ---- the small one: a picture of the whole map made once a season, and the piece around you copied from it
  let base = null, hue = '', next = 0; const S = 1;
  function update(now) {
    if (open || now < next || !mini.clientWidth) return; next = now + 90; const n = mini.clientWidth, q = Math.min(2, devicePixelRatio || 1); if (mini.width !== Math.round(n * q)) mini.width = mini.height = Math.round(n * q);
    if (hue !== season()) { hue = season(); base ||= document.createElement('canvas'); base.width = Math.round(W * S); base.height = Math.round(D * S); const c = base.getContext('2d'); c.setTransform(S, 0, 0, S, -X0 * S, -Z0 * S); scene(c, S, hue); }
    const R = player.state.fly ? 260 : 150, m = mini.width; mg.fillStyle = LOOK[hue].wood; mg.fillRect(0, 0, m, m); mg.drawImage(base, (player.pos.x - R - X0) * S, (player.pos.z - R - Z0) * S, R * 2 * S, R * 2 * S, 0, 0, m, m); me(mg, m / 2, m / 2, 9 * q);
  }
  return { get on() { return open; }, show, update, get view() { return { cx, cz, k, w, h }; }, screen, names };
}
