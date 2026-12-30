// signs.js: the campus signpost. Each blade names a place, says how far it is, and points the way you would turn to face
// it; click one to go there. The strip along the top is a compass with the same places marked on it. The list is
// data/<name>-style.json "places": { n: name, at: [x, z], from: [x, z] where you arrive, go: 'golf' starts a round }.
const far = m => m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;

export function createSigns({ places = [], player, go }) {
  const post = document.getElementById('blades'), strip = document.getElementById('compass'), c = strip.getContext('2d'), toggle = document.getElementById('places');
  const blades = places.map(p => { const b = document.createElement('button'); b.className = `blade${p.go ? ' special' : ''}`; b.innerHTML = '<span></span><i></i>'; b.firstChild.textContent = p.n; b.addEventListener('click', () => { shut(); go(p); }); post.append(b); return b; });
  const shut = () => { document.body.classList.remove('post-open'); toggle.setAttribute('aria-expanded', 'false'); };
  toggle.addEventListener('click', () => { const on = document.body.classList.toggle('post-open'); toggle.setAttribute('aria-expanded', String(on)); });
  const turn = (p, at) => { const want = Math.atan2(-(at[0] - p.x), -(at[1] - p.z)), d = player.state.camYaw - want; return Math.atan2(Math.sin(d), Math.cos(d)); }; // + is to the right
  let next = 0;
  function update(now) {
    const p = player.pos;
    if (now > next) { next = now + 300; places.forEach((q, i) => { const d = Math.hypot(q.at[0] - p.x, q.at[1] - p.z), b = blades[i]; b.lastChild.textContent = q.go === 'ski' ? '' : far(d); b.classList.toggle('left', turn(p, q.at) < 0); }); }
    if (!strip.clientWidth) return; const k = Math.min(2, devicePixelRatio || 1), W = strip.clientWidth, H = strip.clientHeight; if (strip.width !== Math.round(W * k)) { strip.width = Math.round(W * k); strip.height = Math.round(H * k); }
    c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H); const head = -player.state.camYaw, view = 1.25, X = a => W / 2 + Math.atan2(Math.sin(a - head), Math.cos(a - head)) / view * W / 2;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < 48; i++) { const a = i / 48 * 2 * Math.PI, x = X(a); if (x < 6 || x > W - 6) continue; const big = i % 12 === 0, mid = i % 6 === 0; c.globalAlpha = Math.min(1, Math.min(x, W - x) / 40); c.fillStyle = big ? '#ffe9b8' : '#f4ecd8';
      if (mid) { c.font = `${big ? 800 : 600} ${big ? 17 : 12}px "National Park", system-ui, sans-serif`; c.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i / 6], x, 13); } else c.fillRect(x - 0.5, 10, 1, i % 3 ? 4 : 7); }
    for (const q of places) { const x = X(Math.atan2(q.at[0] - p.x, -(q.at[1] - p.z))); if (x < 4 || x > W - 4) continue; c.globalAlpha = Math.min(1, Math.min(x, W - x) / 40); c.fillStyle = q.go ? '#f0a63c' : '#fff'; c.beginPath(); c.moveTo(x, 23); c.lineTo(x - 4, 30); c.lineTo(x + 4, 30); c.fill(); }
    c.globalAlpha = 1; c.fillStyle = '#e8622c'; c.fillRect(W / 2 - 1, 0, 2, 5);
  }
  return { update, shut };
}
