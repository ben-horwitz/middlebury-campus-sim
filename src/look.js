// look.js: light, sky colour, haze and tone, shared by every material.
//
// The model is a small physical one: one sun with real shadow maps (shadows.js), a sky that lights whatever faces up,
// light bounced off the ground, haze that takes the sky's own colour with distance, and a filmic tone curve at the
// end. SEASONS holds everything that differs between fall and winter; setSeason() changes it live.
// Colours are sRGB hex here; THREE.Color converts them to linear for the shaders.
import * as THREE from 'three';
import { Q } from './quality.js';

export const palette = {
  // buildings (extruded OSM footprints)
  // Middlebury: gray limestone halls, white marble and white clapboard, slate roofs (single buildings: data/*-style.json)
  wall: '#c6c1b5',        // larger buildings with no entry of their own; each jitters its value a little around this
  houses: ['#f0eee8', '#f0eee8', '#e9e4d6', '#d9dcdc', '#e6dcbc', '#b9c0bd', '#6b4a42'], // clapboard houses pick one
  wallJitter: 0.03,
  roof: '#8b8d90',        // flat roofs
  roofPitched: '#5d6067', // hipped and gabled roofs
  trim: '#f1eee6',        // parapet / cornice band
  base: '#9d988d',        // base course along the ground
  glass: '#3f4a55',       // window glass
  // ground paint
  ground: '#5b6c39', grass: '#596d38', park: '#586b38', field: '#6b6c3c', wood: '#575a36', pitch: '#4f6e34',
  water: '#3f5560', path: '#a9a49a', road: '#5f6062', steps: '#aaa59b', paving: '#6a6a6a',
};


export const SEASONS = {
  // a clear October afternoon: low warm sun, deep blue sky, fair-weather cumulus
  fall: { elevation: 34, azimuth: 222, sun: [2.75, 2.35, 1.80], zenith: [0.060, 0.190, 0.62], horizon: [0.48, 0.68, 0.94], sky: [0.43, 0.515, 0.66], bounce: [0.165, 0.165, 0.135], haze: 1 / 24000, clouds: 0.36, exposure: 0.62 },
  // a cold bright January day after snow: lower, whiter sun, paler sky, light thrown back up by the snow
  winter: { elevation: 27, azimuth: 214, sun: [2.45, 2.2, 1.85], zenith: [0.075, 0.23, 0.68], horizon: [0.58, 0.76, 1.00], sky: [0.42, 0.54, 0.76], bounce: [0.36, 0.38, 0.43], haze: 1 / 20000, clouds: 0.32, exposure: 0.55 },
};

const u = v => ({ value: v }), v3 = () => new THREE.Vector3(1, 1, 1);
const far = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); far.needsUpdate = true; // "nothing in the way"

// One tiling noise texture, read by the shaders and (snow depth) by the player: both see the same numbers.
export const NOISE = 256;
export const noiseData = (() => {
  const n = NOISE, d = new Uint8Array(n * n * 4); let a = 7;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < d.length; i++) d[i] = r() * 256;
  return d;
})();
const noise = new THREE.DataTexture(noiseData, NOISE, NOISE); // in texels: one lattice value per texel, linear between
noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.generateMipmaps = true; noise.needsUpdate = true;

// Shared uniforms: every material spreads these in, so changing one value here changes the whole world.
export const U = {
  uSunDir: u(new THREE.Vector3(0, 1, 0)), uSun: u(v3()), uZenith: u(v3()), uHorizon: u(v3()), uSkyAmb: u(v3()), uBounce: u(v3()),
  uHaze: u(1 / 24000), uClouds: u(0.4), uExposure: u(0.6), uOvercast: u(0), uTime: u(0), uNoise: u(noise),
  uWinter: u(0), uSnow: u(0),                    // 1 in winter; snow depth on open ground in metres
  uDepthPass: u(0),                              // 1 while a shadow map is drawn: materials only cut their outline
  uShadowA: u(far), uShadowB: u(far), uShadowP: u(far), uMatA: u(new THREE.Matrix4()), uMatB: u(new THREE.Matrix4()), uMatP: u(new THREE.Matrix4()),
};
export const noShadow = far;

let current = SEASONS.fall;
export function setSeason(name) { current = SEASONS[name]; U.uWinter.value = name === 'winter' ? 1 : 0; setWeather(U.uOvercast.value); }
export function setWeather(o) { // o: 0 clear .. 1 snowing hard. Cloud takes the sun and evens out the light
  const s = current, e = THREE.MathUtils.degToRad(s.elevation), a = THREE.MathUtils.degToRad(s.azimuth);
  U.uSunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); // -z is north
  const mix = (t, x, y) => t.fromArray(x).lerp(new THREE.Vector3(...y), o);
  mix(U.uSun.value, s.sun, [0.35, 0.36, 0.38]); mix(U.uZenith.value, s.zenith, [0.66, 0.71, 0.78]); mix(U.uHorizon.value, s.horizon, [0.80, 0.83, 0.87]);
  mix(U.uSkyAmb.value, s.sky, [0.95, 0.99, 1.07]); mix(U.uBounce.value, s.bounce, [0.5, 0.52, 0.55]);
  U.uHaze.value = s.haze * (1 - o) + o / 700; U.uClouds.value = s.clouds * (1 - o) + o; U.uExposure.value = s.exposure; U.uOvercast.value = o;
}

export const LIGHT = /* glsl */`
uniform vec3 uSunDir, uSun, uZenith, uHorizon, uSkyAmb, uBounce;
uniform float uExposure, uOvercast, uDepthPass, uWinter, uSnow, uTime;
uniform sampler2D uNoise; uniform highp sampler2D uShadowA, uShadowB, uShadowP; uniform mat4 uMatA, uMatB, uMatP;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float vnoise(vec2 p) { return texture2D(uNoise, (p + 0.5) / 256.0).r; }                  // smooth, one value per unit
float fbm(vec2 p) { return vnoise(p) * 0.5 + vnoise(p * 2.03 + 17.0) * 0.27 + vnoise(p * 4.1 + 41.0) * 0.15 + vnoise(p * 8.3) * 0.08; }
vec3 skyColor(vec3 d) {                                                                  // the clear sky, no clouds
  float h = max(d.y, 0.0), s = max(dot(d, uSunDir), 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.6));
  c += uSun * (1.0 - uOvercast) * (0.035 * pow(s, 5.0) + 0.10 * pow(s, 48.0)) * mix(vec3(1.0, 0.86, 0.68), vec3(1.0), h);
  return c;
}
float smap(highp sampler2D t, mat4 m, vec3 p, float texel, float bias) {
  vec3 q = (m * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(q, vec3(0.002))) || any(greaterThan(q, vec3(0.998)))) return -1.0;
  float a = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) * 6.283, s = 0.0; vec2 r = vec2(cos(a), sin(a)) * texel;
  s += step(q.z - bias, texture2D(t, q.xy).r);
  s += step(q.z - bias, texture2D(t, q.xy + r * 1.1).r) + step(q.z - bias, texture2D(t, q.xy - r * 1.1).r);
  s += step(q.z - bias, texture2D(t, q.xy + vec2(-r.y, r.x) * 2.0).r) + step(q.z - bias, texture2D(t, q.xy + vec2(r.y, -r.x) * 2.0).r);
  return s * 0.2;
}
float sunlight(vec3 p, vec3 n) {                                                          // 0 in shadow .. 1 in the sun
  float g = 1.0 - clamp(dot(n, uSunDir), 0.0, 1.0); g *= g;                                   // light skimming a wall needs a wider berth, or the wall shades itself in stripes
  float a = smap(uShadowA, uMatA, p + n * (0.07 + 0.22 * g), 1.0 / ${Q.shadow}.0, 0.00025), me = smap(uShadowP, uMatP, p + n * 0.03, 1.0 / 512.0, 0.0012);
  if (a < 0.0) { a = smap(uShadowB, uMatB, p + n * (0.6 + 1.0 * g), 1.0 / ${Q.shadow}.0, 0.0008); if (a < 0.0) a = 1.0; }
  return a * abs(me);
}
vec3 ambient(vec3 n, float ao) { return mix(uBounce, uSkyAmb, 0.5 + 0.5 * n.y) * ao; }
vec3 shade(vec3 albedo, vec3 n, vec3 p, float ao) { return albedo * (uSun * max(dot(n, uSunDir), 0.0) * sunlight(p, n) + ambient(n, ao)); }
vec3 film(vec3 c) { c *= uExposure; return clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0); }  // filmic curve
const vec3 SNOW = vec3(0.86, 0.885, 0.92);
`;

// The part of it a vertex shader may use (shadow lookups need the pixel's position).
export const COMMON = LIGHT.slice(0, LIGHT.indexOf('float smap('));

// Haze: distance takes the colour of the sky behind it. d is the true distance (the horizon mesh squeezes its own).
export const FOG = /* glsl */`
uniform float uHaze;
vec3 hazeAt(vec3 col, vec3 dir, float d) {
  vec3 to = skyColor(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.4 + 0.015, dir.z)));
  return mix(col, to, vec3(1.0) - exp(-d * uHaze * vec3(0.85, 1.0, 1.28)));
}
vec3 fog(vec3 col, vec3 wp) { vec3 v = wp - cameraPosition; float d = length(v); return hazeAt(col, v / max(d, 1e-3), d); }`;

// One shared material for anything coloured per vertex (trees, the player, hand-built landmarks). Instanced meshes
// with instance colours multiply them in where the vertex attribute aTint says so. Share it: a new ShaderMaterial
// per object costs a program switch.
export function solidMaterial(gloss = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uGloss: u(gloss) },
    vertexColors: true,
    vertexShader: /* glsl */`
      varying vec3 vCol, vN, vWorld;
      #ifdef USE_INSTANCING_COLOR
      attribute float aTint; // how much the per-instance colour applies (trees: crown 1, trunk 0)
      #endif
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vCol = color;
        #ifdef USE_INSTANCING_COLOR
        vCol *= mix(vec3(1.0), instanceColor, aTint);
        #endif
        vec4 wp = m * vec4(position, 1.0); vWorld = wp.xyz;
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vCol, vN, vWorld;
      uniform float uGloss;
      void main() {
        if (uDepthPass > 0.5) { gl_FragColor = vec4(1.0); return; }
        vec3 n = normalize(vN), v = normalize(cameraPosition - vWorld), c = shade(vCol, n, vWorld, 0.55 + 0.45 * smoothstep(-0.6, 0.5, n.y));
        if (uGloss > 0.5) { vec3 q = vWorld * 90.0; n = normalize(n + 0.30 * vec3(vnoise(q.xy + q.z * 0.31) - 0.5, vnoise(q.yz + q.x * 0.37) - 0.5, vnoise(q.zx + q.y * 0.29) - 0.5) * (1.0 - smoothstep(2.0, 9.0, distance(vWorld, cameraPosition)))); } // short fur
        c += uGloss * (skyColor(reflect(-v, n)) * 0.085 * pow(1.0 - max(dot(n, v), 0.0), 2.5) + uSun * sunlight(vWorld, n) * 0.05 * pow(max(dot(n, normalize(v + uSunDir)), 0.0), 22.0));
        gl_FragColor = vec4(film(fog(c, vWorld)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// Paint a geometry with one colour as a vertex attribute (so differently coloured parts can be merged into one mesh).
export function paint(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
