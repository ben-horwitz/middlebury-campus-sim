// snow.js: the snow you can touch, and what falls through the air.
//
// Depth. snowDepth(p) in the shaders and depthAt(x, z) here are the same function of the same textures: open ground
// carries `depth` metres shaped by drifts; plowed roads and paths carry a thin crust plus whatever fell since the last
// plowing, with a bank thrown up along both sides.
// Tracks. Around you the ground is a fine mesh (0.2 m) lifted by that depth and pressed down by a 1024 x 1024 track
// map (~5 cm cells) that wraps as you move. Every paw that lands is remembered, so tracks are still there when you come
// back, until new snow fills them.
// Weather. While it snows the depth grows (sped up: about a centimetre every eight seconds), old tracks soften and
// fill, and the plows come round once the paths have collected 6 cm. In fall the same particles are drifting leaves.
import * as THREE from 'three';
import { Q } from './quality.js';
import { U, COMMON, LIGHT, FOG, NOISE, noiseData } from './look.js';
import { groundUniforms, GROUND, SURFACE } from './terrain.js';

const SPAN = 48, N = 1024, CELL = SPAN / N, ZERO = 64, UNIT = 0.65 / 255; // track map: byte 64 is untouched, more is deeper
const START = 0.28, MOST = 0.85, KEEP = 6;

export function createSnow({ field, ground, heightAt }) {
  // ---- depth, as the shaders compute it
  const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, m = NOISE - 1, at = (a, b) => noiseData[((b & m) * NOISE + (a & m)) * 4] / 255; return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
  const st = { depth: START, fresh: 0, fall: 0, sky: 0, press: 0 }, step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const depthAt = (x, z) => {
    if (!U.uWinter.value) return 0;
    const k = ground.plowed(x, z), s = ground.near(x, z), d = st.depth * (0.72 + 0.36 * vn(x * 0.11, z * 0.11) + 0.12 * vn(x * 0.9, z * 0.9) + 0.75 * step(0.04, 0.4, s) * (1 - k) * (0.7 + 0.6 * vn(x * 0.45, z * 0.45)));
    const p = step(0.25, 0.7, k); return d * (1 - p) + (0.012 + st.fresh) * p;
  };

  // ---- track map
  const data = new Uint8Array(N * N).fill(ZERO), tex = new THREE.DataTexture(data, N, N, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const kept = new Map(), key = (i, j) => `${i},${j}`, mod = v => ((v % N) + N) % N;
  let ci = 1e9, cj = 1e9, snowed = 0; // window centre in cells of KEEP metres; metres of snow since the start (ages tracks)
  function press({ x, z, r, d, yaw, long, at }) {
    d = d * Math.exp(-(snowed - at) / 0.05) / UNIT; if (d < 3) return;
    const R = r * 1.9, c = Math.cos(yaw), s = Math.sin(yaw), i0 = Math.floor((x - R * long) / CELL), i1 = Math.ceil((x + R * long) / CELL), j0 = Math.floor((z - R * long) / CELL), j1 = Math.ceil((z + R * long) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) * CELL - x, dz = (j + 0.5) * CELL - z, a = dx * c - dz * s, b = (dx * s + dz * c) / long, q = Math.hypot(a, b) / r, k = mod(j) * N + mod(i);
      if (q < 1.15) data[k] = Math.max(data[k], Math.min(255, ZERO + d * (1 - step(0.55, 1.15, q))));
      else if (q < 1.9 && data[k] <= ZERO) data[k] = Math.min(data[k], Math.max(0, ZERO - d * 0.22 * Math.sin((q - 1.15) / 0.75 * Math.PI))); // the rim pushed up around it
    }
    tex.needsUpdate = true;
  }
  function stamp(x, z, r, d, yaw, long = 1) {
    if (d < 0.004) return;
    const p = { x, z, r, d, yaw, long, at: snowed }, k = key(Math.floor(x / KEEP), Math.floor(z / KEEP));
    if (!kept.has(k)) kept.set(k, []); const l = kept.get(k); l.push(p); if (l.length > 400) l.shift();
    press(p);
  }
  const HALF = SPAN / KEEP / 2;
  function scroll(x, z) { // blocks of KEEP metres entering the window: wiped, then their remembered tracks pressed again
    const i = Math.floor(x / KEEP), j = Math.floor(z / KEEP); if (i === ci && j === cj) return;
    const w = Math.round(KEEP / CELL), fresh = [];
    for (let b = j - HALF; b < j + HALF; b++) for (let a = i - HALF; a < i + HALF; a++) {
      if (a >= ci - HALF && a < ci + HALF && b >= cj - HALF && b < cj + HALF) continue;
      for (let q = 0; q < w; q++) { const o = mod(b * w + q) * N + mod(a * w); data.fill(ZERO, o, o + w); }
      fresh.push(key(a, b));
    }
    ci = i; cj = j; for (const k of fresh) kept.get(k)?.forEach(press); tex.needsUpdate = true;
  }
  function soften(n) { for (let i = 0; i < data.length; i++) { const v = data[i]; if (v > ZERO) data[i] = Math.max(ZERO, v - n - ((v - ZERO) >> 4)); else if (v < ZERO) data[i] = Math.min(ZERO, v + n); } tex.needsUpdate = true; }

  // ---- the fine snow surface
  const SIDE = 240, S = 0.2, g = new THREE.PlaneGeometry(SIDE * S, SIDE * S, SIDE, SIDE).rotateX(-Math.PI / 2); g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const uAt = { value: new THREE.Vector2() }, uTrail = { value: tex };
  const surface = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...U, ...groundUniforms, uAt, uTrail },
    vertexShader: /* glsl */`${COMMON}${GROUND}
      uniform vec2 uAt; uniform sampler2D uTrail; varying vec3 vWorld;
      void main() {
        vec2 p = position.xz + uAt; float d = snowDepth(p), edge = smoothstep(20.0, 23.5, max(abs(position.x), abs(position.z)));
        float t = (texture2D(uTrail, p / ${SPAN.toFixed(1)}).r * 255.0 - ${ZERO}.0) * ${UNIT.toFixed(6)};
        vWorld = vec3(p.x, groundY(p) + mix(max(d - t, 0.004) + 0.012, -0.12, edge), p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */`#define TRAIL
      ${LIGHT}${FOG}${GROUND}
      uniform sampler2D uTrail;
      float trail(vec2 p) { return (texture2D(uTrail, p / ${SPAN.toFixed(1)}).r * 255.0 - ${ZERO}.0) * ${UNIT.toFixed(6)}; }
      ${SURFACE}`,
  }));
  surface.frustumCulled = false; surface.visible = false; surface.name = 'snow';

  // ---- what falls: 9000 points in a box that wraps around the camera (snow, or a few big leaves), and kicked-up powder
  const F = Q.flakes, seeds = new Float32Array(F * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(F * 3), 3)); fg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const uShare = { value: 0 }, uPx = { value: 800 };
  const flakes = new THREE.Points(fg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...U, uShare, uPx },
    vertexShader: /* glsl */`${COMMON}
      attribute vec4 aSeed; uniform float uShare, uPx; varying float vA, vSeed; varying vec3 vWorld;
      void main() {
        float leaf = 1.0 - uWinter; vec3 box = mix(vec3(17.0, 12.0, 17.0), vec3(46.0, 26.0, 46.0), leaf);
        float v = mix(1.1 + aSeed.w * 0.9, 0.9 + aSeed.w * 0.6, leaf), sway = mix(0.35, 0.9, leaf);
        vec3 p = aSeed.xyz * box - vec3(-uTime * 0.7, uTime * v, uTime * 0.25);
        p.xz += sway * vec2(sin(uTime * (0.7 + aSeed.w) + aSeed.x * 40.0), cos(uTime * (0.6 + aSeed.y) + aSeed.z * 40.0));
        p = cameraPosition + mod(p - cameraPosition + box * 0.5, box) - box * 0.5; vWorld = p; vSeed = aSeed.w;
        vec4 e = viewMatrix * vec4(p, 1.0); float d = -e.z, on = step(fract(aSeed.w * 7.31 + aSeed.x), uShare);
        vA = on * smoothstep(0.4, 1.6, d) * (1.0 - smoothstep(mix(6.0, 16.0, leaf), mix(8.5, 23.0, leaf), d));
        gl_Position = projectionMatrix * e; gl_PointSize = vA > 0.0 ? clamp(mix(0.026 + 0.026 * aSeed.w, 0.11, leaf) * uPx / max(d, 0.3), 1.3, 34.0) : 0.0;
      }`,
    fragmentShader: /* glsl */`${LIGHT}
      varying float vA, vSeed; varying vec3 vWorld;
      void main() {
        if (uDepthPass > 0.5 || vA <= 0.0) discard;
        vec2 q = gl_PointCoord * 2.0 - 1.0; vec3 c; float a;
        if (uWinter > 0.5) { a = 1.0 - smoothstep(0.2, 1.0, length(q)); c = SNOW * (uSun * 0.6 + uSkyAmb * 1.5 + 0.25); }
        else { float t = uTime * (1.5 + vSeed * 2.0) + vSeed * 50.0; q = mat2(cos(t), sin(t), -sin(t), cos(t)) * q; q.y /= 0.25 + 0.7 * abs(sin(t * 1.3)); // a tumbling leaf
          a = 1.0 - smoothstep(0.55, 0.7, length(q) * (1.0 + 0.3 * abs(sin(atan(q.y, q.x) * 2.5)))); c = mix(vec3(0.5, 0.2, 0.03), vec3(0.6, 0.42, 0.06), fract(vSeed * 9.0)) * (uSun * 0.5 + uSkyAmb); }
        gl_FragColor = vec4(film(c), a * vA * 0.92);
        #include <colorspace_fragment>
      }`,
  }));
  flakes.frustumCulled = false;
  const K = 260, puffs = Array.from({ length: K }, () => ({ life: 0, v: new THREE.Vector3() })), pg = new THREE.BufferGeometry(), pp = new Float32Array(K * 3), pa = new Float32Array(K); let next = 0;
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('aA', new THREE.BufferAttribute(pa, 1));
  const powder = new THREE.Points(pg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...U, uPx },
    vertexShader: /* glsl */`attribute float aA; uniform float uPx; varying float vA; void main() { vA = aA; vec4 e = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * e; gl_PointSize = aA > 0.0 ? (0.05 + 0.16 * (1.0 - aA)) * uPx / max(-e.z, 0.4) : 0.0; }`,
    fragmentShader: /* glsl */`${LIGHT} varying float vA; void main() { if (uDepthPass > 0.5) discard; float a = 1.0 - smoothstep(0.0, 1.0, length(gl_PointCoord * 2.0 - 1.0)); gl_FragColor = vec4(film(SNOW * (uSun * 0.5 + uSkyAmb)), a * vA * 0.5);
      #include <colorspace_fragment>
    }`,
  }));
  powder.frustumCulled = false;
  function kick(x, y, z, vx, vz, n) { for (let i = 0; i < n; i++) { const q = puffs[next], o = next * 3; next = (next + 1) % K; q.life = 1; pp[o] = x + (Math.random() - 0.5) * 0.2; pp[o + 1] = y; pp[o + 2] = z + (Math.random() - 0.5) * 0.2; q.v.set(vx * 0.4 + (Math.random() - 0.5) * 1.3, 0.7 + Math.random() * 1.5, vz * 0.4 + (Math.random() - 0.5) * 1.3); } }

  function update(dt, pos, cam, height, walking) {
    const winter = U.uWinter.value > 0; uPx.value = height / (2 * Math.tan(cam.fov * Math.PI / 360));
    const want = winter ? st.fall : 0; st.sky += Math.sign(want - st.sky) * Math.min(Math.abs(want - st.sky), dt * 0.25);
    uShare.value = winter ? st.sky : 0.012; flakes.visible = uShare.value > 0;
    if (winter && st.sky > 0) {
      const d = dt * st.sky / 800; st.depth = Math.min(MOST, st.depth + d); st.fresh += d; snowed += d; st.press += d;
      if (st.fresh > 0.06) st.plow = true; if (st.press > 0.004) { st.press = 0; soften(2); }
    }
    if (st.plow) { st.fresh = Math.max(0, st.fresh - dt * 0.01); if (!st.fresh) st.plow = false; }
    U.uSnow.value = winter ? st.depth : 0; groundUniforms.uFresh.value = st.fresh;
    surface.visible = winter && walking;
    if (winter) { scroll(pos.x, pos.z); uAt.value.set(Math.round(pos.x / S) * S, Math.round(pos.z / S) * S); }
    let any = false;
    puffs.forEach((q, i) => { if (q.life <= 0) return; any = true; q.life = Math.max(0, q.life - dt * 1.5); q.v.y -= 5 * dt; pp[i * 3] += q.v.x * dt; pp[i * 3 + 1] += q.v.y * dt; pp[i * 3 + 2] += q.v.z * dt; pa[i] = q.life; });
    powder.visible = any; if (any) { pg.attributes.position.needsUpdate = true; pg.attributes.aA.needsUpdate = true; }
  }
  return { group: [surface, flakes, powder], air: [flakes, powder], surface, state: st, depthAt, wet: (x, z) => U.uWinter.value ? 0 : ground.wet(x, z), stamp, kick, update };
}
