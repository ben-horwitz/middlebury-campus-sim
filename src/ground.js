// ground.js: paint land cover into one canvas texture that the terrain shader samples in world space.
//
// Order matters (later paints over earlier): base ground, lawns and parks, woods, pitches, paving, water, then roads,
// paths and steps as round-capped strokes of their real width. Variation at two scales (big soft patches, small dabs)
// keeps large lawns from reading as flat fills. A second, coarse mask (1 px per metre) records where trees must not
// grow (paths, roads, water, pitches, paving); trees.js asks it through blocked(x, z).
import * as THREE from 'three';
import { palette } from './look.js';
import { toPts, rng } from './geom.js';

const AREA_ORDER = ['grass', 'park', 'wood', 'pitch', 'paving', 'water'];
const NO_TREES = new Set(['pitch', 'paving', 'water']);

function paint(ctx, data, field, s, mask) {
  const { x0, z0 } = field, X = x => (x - x0) * s, Z = z => (z - z0) * s;
  const ring = r => { ctx.moveTo(X(r[0][0]), Z(r[0][1])); for (const p of r) ctx.lineTo(X(p[0]), Z(p[1])); ctx.closePath(); };
  for (const k of AREA_ORDER) {
    if (mask && !NO_TREES.has(k)) continue;
    for (const a of data.areas) if (a.k === k) {
      ctx.fillStyle = mask ? '#fff' : a.c || palette[k];
      ctx.beginPath(); a.rings.map(toPts).forEach(ring); ctx.fill('evenodd');
      if (!mask && k === 'pitch') markings(ctx, toPts(a.rings[0]), a, s, X, Z, data.fields || []);
    }
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const k of ['road', 'path', 'steps']) {
    ctx.strokeStyle = mask ? '#fff' : palette[k];
    for (const p of data.paths) if (p.k === k) {
      const pts = toPts(p.p);
      ctx.lineWidth = (p.w + (mask ? 2 : 0)) * s;
      ctx.beginPath(); ctx.moveTo(X(pts[0][0]), Z(pts[0][1]));
      for (const q of pts) ctx.lineTo(X(q[0]), Z(q[1]));
      ctx.stroke();
    }
  }
}

// Court lines on hard courts, and the coloured edges of single fields (data/<name>-style.json "fields": the running
// track around its infield, the hockey turf's border), matched by a point inside them.
function markings(ctx, r, a, s, X, Z, fields) {
  const inside = ([x, z]) => r.reduce((c, p, i) => { const q = r[(i + 1) % r.length]; return (p[1] > z) !== (q[1] > z) && x < (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]) + p[0] ? !c : c; }, false);
  const f = fields.find(f => inside(f.at)), size = Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  if (f) {
    ctx.save(); ctx.clip();
    ctx.fillStyle = f.fill; ctx.fill();
    for (const [w, c] of f.edge) { ctx.strokeStyle = c; ctx.lineWidth = 2 * w * s; ctx.stroke(); }
    ctx.restore();
  } else if (a.c && parseInt(a.c.slice(5), 16) > parseInt(a.c.slice(1, 3), 16) + 15 && size > 120 && size < 320 && r.length <= 6) { // a tennis court
    const L = i => Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]);
    const k = r.map((_, i) => i).sort((i, j) => L(j) - L(i))[0], A = r[k], B = r[(k + 1) % r.length], w = size / L(k), l = L(k);
    const u = [(B[0] - A[0]) / l, (B[1] - A[1]) / l], c = r.reduce((t, p) => [t[0] + p[0] / r.length, t[1] + p[1] / r.length], [0, 0]);
    const at = (p, q) => [X(c[0] + u[0] * p - u[1] * q), Z(c[1] + u[1] * p + u[0] * q)], line = (...P) => { ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(...at(...p)) : ctx.moveTo(...at(...p))); ctx.stroke(); };
    ctx.strokeStyle = 'rgba(245,245,240,.85)'; ctx.lineWidth = 0.35 * s;
    const h = l / 2 - 0.3, v = w / 2 - 0.3, i = v * 0.75, e = h * 0.54;
    line([-h, -v], [h, -v], [h, v], [-h, v], [-h, -v]); line([-h, -i], [h, -i]); line([-h, i], [h, i]);
    line([-e, -i], [-e, i]); line([e, -i], [e, i]); line([-e, 0], [e, 0]); line([0, -v], [0, v]);
  }
}

export function paintGround(data, field, renderer) {
  const s = Math.min(2, 4096 / Math.max(field.W, field.D)); // pixels per metre
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(field.W * s); canvas.height = Math.ceil(field.D * s);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = palette.ground; ctx.fillRect(0, 0, canvas.width, canvas.height);
  paint(ctx, data, field, s, false);
  // variation: big soft patches, then small dabs, both faint so the palette still reads
  const r = rng(1);
  for (let i = 0; i < canvas.width * canvas.height / 9000; i++) {
    const x = r() * canvas.width, y = r() * canvas.height, rad = (8 + r() * 30) * s;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, r() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,240,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < canvas.width * canvas.height / 120; i++) {
    ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.035)';
    ctx.fillRect(r() * canvas.width, r() * canvas.height, 1 + r() * 2 * s, 1 + r() * 2 * s);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  // tree mask, 1 px per metre
  const m = document.createElement('canvas');
  m.width = Math.ceil(field.W); m.height = Math.ceil(field.D);
  const mc = m.getContext('2d', { willReadFrequently: true });
  paint(mc, data, field, 1, true);
  const px = mc.getImageData(0, 0, m.width, m.height).data;
  const blocked = (x, z) => {
    const i = Math.floor(x - field.x0), j = Math.floor(z - field.z0);
    return i < 0 || j < 0 || i >= m.width || j >= m.height || px[(j * m.width + i) * 4] > 127;
  };
  return { texture: tex, blocked };
}
