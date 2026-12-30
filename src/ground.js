// ground.js: paint land cover into one canvas texture that the terrain shader samples in world space.
//
// Order matters (later paints over earlier): base ground, lawns and parks, woods, pitches, paving, water, then roads,
// paths and steps as round-capped strokes of their real width. Variation at two scales (big soft patches, small dabs)
// keeps large lawns from reading as flat fills. A second, coarse mask (1 px per metre) records where trees must not
// grow (paths, roads, water, pitches, paving); trees.js asks it through blocked(x, z).
import * as THREE from 'three';
import { Q } from './quality.js';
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
      if (!mask && a.strips) { // bands of paler stone, both ways: [colour, width, spacing, direction x, z]
        const [c, w, step, ux, uz] = a.strips, r = toPts(a.rings[0]), m = r.reduce((t, p) => [t[0] + p[0] / r.length, t[1] + p[1] / r.length], [0, 0]); ctx.save(); ctx.clip(); ctx.strokeStyle = c; ctx.lineWidth = w * s;
        for (const [dx, dz] of [[ux, uz], [-uz, ux]]) for (let q = -40; q <= 40; q += step) { const x = m[0] - dz * q, z = m[1] + dx * q; ctx.beginPath(); ctx.moveTo(X(x - dx * 60), Z(z - dz * 60)); ctx.lineTo(X(x + dx * 60), Z(z + dz * 60)); ctx.stroke(); }
        ctx.restore();
      }
    }
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const k of ['road', 'path', 'steps']) {
    ctx.strokeStyle = mask ? '#fff' : palette[k];
    for (const p of data.paths) if (p.k === k) {
      const pts = toPts(p.p);
      ctx.lineWidth = (p.w + (mask === true ? 2 : 0)) * s;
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
    if (f.hockey) { // the playing lines: [centre x, z, direction x, z, length, width] in metres
      const [cx, cz, ux, uz, L, W] = f.hockey, at = (p, q) => [X(cx + ux * p - uz * q), Z(cz + uz * p + ux * q)], line = (...P) => { ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(...at(...p)) : ctx.moveTo(...at(...p))); ctx.stroke(); };
      ctx.strokeStyle = 'rgba(248,248,244,.95)'; ctx.lineWidth = 0.42 * s; line([-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2], [-L / 2, -W / 2]);
      for (const p of [-L / 4, 0, L / 4]) line([p, -W / 2], [p, W / 2]);
      for (const e of [-1, 1]) line(...Array.from({ length: 25 }, (_, i) => { const a = Math.PI * i / 24; return [e * (L / 2 - Math.sin(a) * 14.6), Math.cos(a) * 16.4]; }));
    }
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

// Where no tree can stand, 1 px per metre: paths, roads, water, pitches, paving and buildings with a little room around.
export function treeMask(data, field) {
  const m = document.createElement('canvas'); m.width = Math.ceil(field.W); m.height = Math.ceil(field.D);
  const mc = m.getContext('2d', { willReadFrequently: true });
  paint(mc, data, field, 1, true); mc.fillStyle = mc.strokeStyle = '#fff'; mc.lineWidth = 2.4;
  for (const b of data.buildings) { mc.beginPath(); for (const r of b.rings) { toPts(r).forEach((p, i) => i ? mc.lineTo(p[0] - field.x0, p[1] - field.z0) : mc.moveTo(p[0] - field.x0, p[1] - field.z0)); mc.closePath(); } mc.fill('evenodd'); mc.stroke(); }
  const px = mc.getImageData(0, 0, m.width, m.height).data;
  return (x, z) => { const i = Math.floor(x - field.x0), j = Math.floor(z - field.z0); return i < 0 || j < 0 || i >= m.width || j >= m.height || px[(j * m.width + i) * 4] > 127; };
}

export function paintGround(data, field, renderer, litter = () => {}) {
  const s = Math.min(2, Q.ground / Math.max(field.W, field.D)); // pixels per metre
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
  litter(ctx, x => (x - field.x0) * s, z => (z - field.z0) * s, s); // fallen leaves (trees.js)
  paint(ctx, { ...data, areas: [] }, field, s, false);              // swept paths and roads stay clear of them
  const tex = new THREE.CanvasTexture(canvas); tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const blocked = treeMask(data, field);

  // what the plows clear: roads, paths, steps and paving, 2 px per metre, and the same blurred (~4 m) to know its edges
  const w = Math.min(Q.plow, Math.ceil(field.W * 2)), d = Math.min(Q.plow, Math.ceil(field.D * 2)), c = document.createElement('canvas'); c.width = w; c.height = d;
  const pc = c.getContext('2d', { willReadFrequently: true }), k = w / field.W; pc.fillStyle = '#000'; pc.fillRect(0, 0, w, d);
  paint(pc, { areas: data.areas.filter(a => a.k === 'paving'), paths: data.paths }, field, k, 'plow');
  const img = pc.getImageData(0, 0, w, d).data, plow = new Uint8Array(w * d); for (let i = 0; i < plow.length; i++) plow[i] = img[i * 4];
  // open water, less the bridges over it
  pc.fillStyle = '#000'; pc.fillRect(0, 0, w, d); paint(pc, { areas: data.areas.filter(a => a.k === 'water'), paths: [] }, field, k, 'plow');
  const im2 = pc.getImageData(0, 0, w, d).data, wet = new Uint8Array(w * d); for (let i = 0; i < wet.length; i++) wet[i] = Math.max(0, im2[i * 4] - plow[i]);
  const q = 8, nw = Math.ceil(w / q), nd = Math.ceil(d / q), near = new Uint8Array(nw * nd);
  for (let j = 0; j < nd; j++) for (let i = 0; i < nw; i++) { let t = 0; for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) t += plow[Math.min(d - 1, j * q + b) * w + Math.min(w - 1, i * q + a)]; near[j * nw + i] = t / (q * q); }
  const map = (a, W, H) => { const t = new THREE.DataTexture(a, W, H, THREE.RedFormat); t.unpackAlignment = 1; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  const read = (a, W, H) => (x, z) => { // bilinear, as the GPU reads it
    const u = Math.min(W - 1.001, Math.max(0, (x - field.x0) / field.W * W - 0.5)), v = Math.min(H - 1.001, Math.max(0, (z - field.z0) / field.D * H - 0.5)), i = u | 0, j = v | 0, f = u - i, g = v - j, o = j * W + i;
    return ((a[o] * (1 - f) + a[o + 1] * f) * (1 - g) + (a[o + W] * (1 - f) + a[o + W + 1] * f) * g) / 255;
  };
  return { texture: tex, blocked, plowTexture: map(plow, w, d), nearTexture: map(near, nw, nd), wetTexture: map(wet, w, d), wet: read(wet, w, d), plowed: read(plow, w, d), near: read(near, nw, nd) };
}
