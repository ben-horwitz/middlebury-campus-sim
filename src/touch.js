// touch.js: phone and tablet controls. The left half of the screen is a stick that appears under your thumb (push it to
// the rim to run), the right half turns the camera, and the buttons jump, fly, rise and sink. Shown on the first touch.
const REACH = 52, RUN = 1.0; // pixels from the middle of the stick to its rim

export function createTouch({ dom, player }) {
  const $ = id => document.getElementById(id), stick = $('stick'), knob = $('knob'), st = player.state;
  let move = null, look = null, shown = false;
  const show = () => { if (!shown) { shown = true; document.body.classList.add('touch'); } };
  const letGo = () => { move = null; st.stick.x = st.stick.y = 0; stick.classList.remove('on'); };
  dom.addEventListener('touchstart', e => {
    e.preventDefault(); show(); dom.focus({ preventScroll: true });
    for (const t of e.changedTouches) {
      if (!move && t.clientX < innerWidth * 0.45 && t.clientY > innerHeight * 0.25) { move = { id: t.identifier, x: t.clientX, y: t.clientY }; stick.style.left = `${t.clientX}px`; stick.style.top = `${t.clientY}px`; knob.style.transform = ''; stick.classList.add('on'); }
      else if (!look) look = { id: t.identifier, x: t.clientX, y: t.clientY };
    }
  }, { passive: false });
  dom.addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (move?.id === t.identifier) {
        let x = (t.clientX - move.x) / REACH, y = (t.clientY - move.y) / REACH; const l = Math.hypot(x, y); if (l > RUN) { x /= l; y /= l; }
        knob.style.transform = `translate(${x * REACH}px, ${y * REACH}px)`; const dead = l < 0.14; st.stick.x = dead ? 0 : x; st.stick.y = dead ? 0 : -y; stick.classList.toggle('run', l > 0.98);
      } else if (look?.id === t.identifier) { player.turn((t.clientX - look.x) * 0.0055, (t.clientY - look.y) * 0.0045); look.x = t.clientX; look.y = t.clientY; }
    }
  }, { passive: false });
  const end = e => { for (const t of e.changedTouches) { if (move?.id === t.identifier) letGo(); if (look?.id === t.identifier) look = null; } };
  addEventListener('touchend', end); addEventListener('touchcancel', end); addEventListener('blur', () => { letGo(); look = null; st.up = st.down = false; });

  // hold: up and down while flying; tap: jump, fly
  const hold = (id, on) => { const b = $(id), set = v => e => { e.preventDefault(); b.classList.toggle('held', v); on(v); }; b.addEventListener('pointerdown', set(true)); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, set(false)); b.addEventListener('contextmenu', e => e.preventDefault()); };
  hold('up', v => { if (st.fly) st.up = v; else { st.up = false; if (v) player.jump(); } }); hold('down', v => { st.down = v && st.fly; });
  $('fly').addEventListener('click', () => { player.setFly(!st.fly); st.up = st.down = false; });
  return { update() { if (document.body.classList.contains('flying') !== st.fly) { document.body.classList.toggle('flying', st.fly); $('fly').textContent = st.fly ? 'Land' : 'Fly'; $('up').textContent = st.fly ? 'Up' : 'Jump'; } } };
}
