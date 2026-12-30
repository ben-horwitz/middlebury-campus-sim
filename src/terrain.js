// terrain.js: the ground mesh and heightAt(x, z), which must agree exactly.
//
// The baked grid (data.terrain) is coarse (~10-30 m). The mesh subdivides each data cell into a finer lattice whose
// vertex heights are bilinear samples of the grid, and splits every lattice quad along the same diagonal. heightAt()
// repeats exactly that: bilinear at the four lattice corners, then the triangle the point falls in. So the player,
// trees and building pads sit on the drawn surface, never floating or sinking.
import * as THREE from 'three';
import { Q } from './quality.js';
import { U, COMMON, LIGHT, FOG } from './look.js';
import { LAYER, layerUniforms } from './layer.js';

// `links`, if given, is a finer patch of ground (the golf course) laid over whole lattice cells, eased into the coarse
// surface at its rim: { x0, z0, dx, dz, nx, nz, h }.
export function makeHeightField(t, links) {
  const { x0, z0, dx, dz, nx, nz, h } = t;
  const grid = (x, z) => { // bilinear on the data grid, clamped at the edges
    const fx = Math.min(Math.max((x - x0) / dx, 0), nx - 1.0001), fz = Math.min(Math.max((z - z0) / dz, 0), nz - 1.0001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * nx + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v;
  };
  // lattice: 6.25 m cells
  const W = dx * (nx - 1), D = dz * (nz - 1);
  const sx = Math.min(512, Math.round(W / 6.25)), sz = Math.min(512, Math.round(D / 6.25)), cx = W / sx, cz = D / sz;
  const coarse = (x, z) => {
    const fx = Math.min(Math.max((x - x0) / cx, 0), sx - 1e-4), fz = Math.min(Math.max((z - z0) / cz, 0), sz - 1e-4);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const X = x0 + i * cx, Z = z0 + j * cz;
    const a = grid(X, Z), b = grid(X + cx, Z), c = grid(X, Z + cz), d = grid(X + cx, Z + cz);
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  if (!links) return { heightAt: coarse, grid, x0, z0, W, D, sx, sz, cx, cz };
  const k = Q.links, n = (links.nx - 1) / k + 1, m = (links.nz - 1) / k + 1, L = { x0: links.x0, z0: links.z0, dx: links.dx * k, dz: links.dz * k, nx: n, nz: m, h: new Float32Array(n * m) };
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const r = Math.min(i * L.dx, j * L.dz, (n - 1 - i) * L.dx, (m - 1 - j) * L.dz) / 30, w = r >= 1 ? 1 : r * r * (3 - 2 * r), y = links.h[j * k * links.nx + i * k]; L.h[j * n + i] = w === 1 ? y : coarse(L.x0 + i * L.dx, L.z0 + j * L.dz) * (1 - w) + y * w; }
  const heightAt = (x, z) => {
    const fx = (x - L.x0) / L.dx, fz = (z - L.z0) / L.dz; if (!(fx > 0 && fz > 0 && fx < n - 1 && fz < m - 1)) return coarse(x, z);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * n + i, a = L.h[o], b = L.h[o + 1], c = L.h[o + n], d = L.h[o + n + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  return { heightAt, grid, x0, z0, W, D, sx, sz, cx, cz, links: L };
}

function dot1(type) { const t = new THREE.DataTexture(type === THREE.FloatType ? new Float32Array(1) : new Uint8Array(4), 1, 1, type === THREE.FloatType ? THREE.RedFormat : THREE.RGBAFormat, type); t.needsUpdate = true; return t; } // no golf course

// What every ground shader reads: the painted map, the plowed mask and its blur, and the lattice heights.
export const groundUniforms = { uMap: { value: null }, uPlow: { value: null }, uNear: { value: null }, uWet: { value: null }, uHeight: { value: null }, uRect: { value: new THREE.Vector4() }, uLat: { value: new THREE.Vector4() }, uFresh: { value: 0 }, uLinks: { value: dot1(THREE.FloatType) }, uLinkAt: { value: new THREE.Vector4(0, 0, 1, 1) }, uRough: { value: dot1(THREE.UnsignedByteType) }, ...layerUniforms };

export const GROUND = /* glsl */`
uniform sampler2D uMap, uPlow, uNear, uWet; uniform highp sampler2D uHeight, uLinks; uniform sampler2D uRough; uniform highp vec4 uRect, uLat, uLinkAt; uniform float uFresh;
vec2 guv(vec2 p) { return (p - uRect.xy) / uRect.zw; }${LAYER}
float links(vec2 p) {                                                // 0 off the golf course, rising to 1 over its first 30 m
  vec2 s = vec2(textureSize(uLinks, 0) - 1) * uLinkAt.zw, a = p - uLinkAt.xy, b = s - a; return smoothstep(0.0, 30.0, min(min(a.x, a.y), min(b.x, b.y)));
}
float tall(vec2 p) {                                                 // 1 where the aerial shows long brown grass; golf.js reads the same picture
  vec2 s = vec2(textureSize(uLinks, 0) - 1) * uLinkAt.zw; vec3 c = textureLod(uRough, (p - uLinkAt.xy) / s, 0.0).rgb; return smoothstep(-0.055, 0.03, (c.r - c.g) / (c.r + c.g + 0.01));
}
float groundY(vec2 p) {                                              // the same two triangles per cell as heightAt()
  vec2 g = (p - uLinkAt.xy) / uLinkAt.zw, m = vec2(textureSize(uLinks, 0) - 1);
  if (g.x > 0.0 && g.y > 0.0 && g.x < m.x && g.y < m.y) {
    ivec2 o = ivec2(g); g -= vec2(o); float a = texelFetch(uLinks, o, 0).r, b = texelFetch(uLinks, o + ivec2(1, 0), 0).r, c = texelFetch(uLinks, o + ivec2(0, 1), 0).r, d = texelFetch(uLinks, o + 1, 0).r;
    return g.x + g.y <= 1.0 ? a + (b - a) * g.x + (c - a) * g.y : d + (c - d) * (1.0 - g.x) + (b - d) * (1.0 - g.y);
  }
  ivec2 n = textureSize(uHeight, 0); vec2 f = clamp((p - uLat.xy) / uLat.zw, vec2(0.0), vec2(n) - 1.001); ivec2 i = ivec2(f); f -= vec2(i);
  float a = texelFetch(uHeight, i, 0).r, b = texelFetch(uHeight, i + ivec2(1, 0), 0).r, c = texelFetch(uHeight, i + ivec2(0, 1), 0).r, d = texelFetch(uHeight, i + 1, 0).r;
  return f.x + f.y <= 1.0 ? a + (b - a) * f.x + (c - a) * f.y : d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
}
float vn0(vec2 p) { return textureLod(uNoise, (p + 0.5) / 256.0, 0.0).r; }
float snowDepth(vec2 p) {                                            // metres; depthAt() in snow.js is the same function
  float k = textureLod(uPlow, guv(p), 0.0).r, s = textureLod(uNear, guv(p), 0.0).r;
  float d = uSnow * (0.72 + 0.36 * vn0(p * 0.11) + 0.12 * vn0(p * 0.9) + 0.75 * smoothstep(0.04, 0.4, s) * (1.0 - k) * (0.7 + 0.6 * vn0(p * 0.45)));
  return mix(d, 0.012 + uFresh, smoothstep(0.25, 0.7, k));
}`;

// The ground's look, shared by the terrain and the fine snow surface (which defines TRAIL and trail(p)).
export const SURFACE = /* glsl */`
varying vec3 vWorld;
void main() {
  if (uDepthPass > 0.5) { gl_FragColor = vec4(1.0); return; }
  vec2 p = vWorld.xz, uv = guv(p); float dist = distance(vWorld, cameraPosition), close = 1.0 - smoothstep(10.0, 45.0, dist), mid = 1.0 - smoothstep(60.0, 260.0, dist);
  vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), n;
  float golf = links(p), e = golf > 0.0 ? 1.5 : 3.0; n = normalize(vec3(groundY(p - vec2(e, 0.0)) - groundY(p + vec2(e, 0.0)), 2.0 * e, groundY(p - vec2(0.0, e)) - groundY(p + vec2(0.0, e))));
  n = normalize(n * vec3(1.0 + golf * 1.3, 1.0, 1.0 + golf * 1.3));                                        // the course's rolls read better a little steeper than they are
  vec3 a = texture2D(uMap, uv).rgb; vec4 on = layer(p); float bare = 1.0;
  #ifndef DECK
    bare = 1.0 - smoothstep(0.35, 0.65, texture2D(uWet, uv).r); on *= bare;                                    // a bridge's road is on its deck, not on the water
  #endif
   vec3 top = on.a > 0.004 ? on.rgb / on.a : vec3(0.0); top *= top; float cover0 = clamp(on.a * 2.0, 0.0, 1.0), paved = clamp(on.a * 2.0 - 1.0, 0.0, 1.0), k = texture2D(uPlow, uv).r;
  #ifdef DECK
    k = 1.0; n = vec3(0.0, 1.0, 0.0); if (on.a < 0.9) on = vec4(vec3(0.62), 1.0);
  #endif
  float hard = uWinter > 0.5 ? smoothstep(0.35, 0.65, k) : paved, ao = 1.0;
  // turf: patches, clumps, then blades; paving: aggregate and stains
  float turf = 0.62 + 0.5 * fbm(p * 0.35) + mid * 0.45 * (fbm(p * 3.1) - 0.5) + close * 0.45 * (vnoise(p * vec2(31.0, 24.0)) - 0.5) + close * 0.35 * (vnoise(p * 9.0) - 0.5);
  float near = 1.0 - smoothstep(4.0, 16.0, dist); turf += near * (0.75 * (vnoise(mat2(0.8, 0.6, -0.6, 0.8) * p * vec2(150.0, 46.0)) - 0.5) + 0.75 * (vnoise(mat2(0.6, -0.8, 0.8, 0.6) * p * vec2(135.0, 40.0)) - 0.5)); // single blades
  vec3 dry = vec3(0.30, 0.24, 0.10);
  vec3 lawn = mix(a, dry * 0.8, 0.34 * smoothstep(0.5, 0.75, fbm(p * 0.13 + 7.0))) * turf;
  if (golf > 0.0) {                                                                                       // the rough: deep green and clumpy, long and tawny where it is left to grow
    float t = tall(p) * golf, clump = 0.55 + 0.9 * vnoise(p * 1.7) * vnoise(p * 0.45 + 20.0) + mid * 0.35 * (vnoise(p * vec2(6.0, 9.0)) - 0.5);
    lawn *= mix(vec3(1.0), vec3(0.74, 0.80, 0.70) * (0.72 + 0.42 * clump), golf); lawn = mix(lawn, vec3(0.34, 0.265, 0.115) * clump * turf, 0.82 * t);
  }
  lawn = mix(lawn, top * mix(1.0, turf, 0.28), cover0); a = mix(a, top, cover0);                              // mown short, dug or raked
  vec3 pave = top * (0.84 + 0.22 * fbm(p * 0.8) + close * 0.28 * (vnoise(p * 45.0) - 0.5));
  vec3 c = mix(lawn, pave, hard);
  if (uWinter > 0.5) {
    float d0 = snowDepth(p), g = dist < 30.0 ? 0.05 : 0.6;
    float hx = snowDepth(p + vec2(g, 0.0)), hz = snowDepth(p + vec2(0.0, g)), h0 = d0;
    #ifdef TRAIL
      float t = trail(p), r = 0.05; h0 -= t; hx = snowDepth(p + vec2(r, 0.0)) - trail(p + vec2(r, 0.0)); hz = snowDepth(p + vec2(0.0, r)) - trail(p + vec2(0.0, r)); g = r;
      ao = clamp(1.0 - 1.9 * max(t, 0.0), 0.42, 1.0);
    #endif
    n = normalize(n + vec3(h0 - hx, 0.0, h0 - hz) / g * mix(0.0, 0.85, mid));
    n = normalize(n + close * 0.13 * vec3(vnoise(p * 14.0) - 0.5, 0.0, vnoise(p * 14.0 + 90.0) - 0.5) + mid * 0.09 * vec3(vnoise(p * vec2(1.3, 0.6)) - 0.5, 0.0, vnoise(p * vec2(1.3, 0.6) + 60.0) - 0.5)); // crust and wind ripple
    // swept walks: crust and slush left in patches, thicker at the edges, whole again as fresh snow settles
    float left = fbm(p * 0.9) * 0.75 + vnoise(p * 6.0) * 0.25 + 0.30 * (1.0 - smoothstep(0.55, 1.0, k)) + uFresh * 16.0;
    float cover = mix(1.0, smoothstep(0.52, 0.66, left), hard);
    vec3 snow = SNOW * (0.95 + 0.06 * fbm(p * 0.6)); snow = mix(snow, vec3(0.62, 0.62, 0.62), 0.55 * hard * (1.0 - smoothstep(0.0, 0.03, uFresh)) * vnoise(p * 2.0)); // trodden grey
    c = mix(mix(a * 0.62, vec3(0.30, 0.30, 0.31), 0.45 + 0.25 * fbm(p * 0.25)), snow, mix(cover, 0.42, hard * smoothstep(60.0, 220.0, dist))); // salt-grey paving; from far off the patches blur together
  }
  c = shade(c, n, vWorld, ao);
  float wet = smoothstep(0.35, 0.65, texture2D(uWet, uv).r), pond = wet > 0.0 ? links(p) : 0.0, iced = uWinter > 0.5 ? wet * pond : 0.0; // pond: 1 on the golf course, where the banks are mown and nothing hangs over them
  if (uWinter > 0.5 && wet > 0.0) { // ice and snow at the edges, black water where the current keeps it open
    vec2 g = vec2(groundY(p + vec2(3.0, 0.0)) - groundY(p - vec2(3.0, 0.0)), groundY(p + vec2(0.0, 3.0)) - groundY(p - vec2(0.0, 3.0))) / 6.0;
    float mid4 = min(min(texture2D(uWet, guv(p + vec2(5.0, 0.0))).r, texture2D(uWet, guv(p - vec2(5.0, 0.0))).r), min(texture2D(uWet, guv(p + vec2(0.0, 5.0))).r, texture2D(uWet, guv(p - vec2(0.0, 5.0))).r));
    wet *= max(smoothstep(0.30, 0.36, fbm(p * 0.11)) * smoothstep(0.4, 0.8, mid4), smoothstep(0.10, 0.22, length(g)));
  }
  #ifdef DECK
    wet = iced = 0.0;
  #endif
  if (wet > 0.0) { // the creek and ponds: brown-green water, small ripples, the sky and its dark banks reflected
    vec2 q = p + vec2(uTime * 0.12, uTime * 0.35); float far = 1.0 / (1.0 + dist * 0.02);
    float fine = 1.0 - smoothstep(6.0, 40.0, dist); vec2 q2 = q * mat2(0.8, 0.6, -0.6, 0.8);                                             // long slow swells, small ripples only close by
    vec3 v = normalize(cameraPosition - vWorld), m = normalize(vec3((vnoise(q * vec2(0.9, 0.35)) - 0.5) * 0.09 * far + (vnoise(q2 * vec2(3.4, 1.7) + uTime * 0.4) - 0.5) * 0.055 * far + (vnoise(q * vec2(13.0, 9.0)) - 0.5) * 0.03 * fine, 1.0,
      (vnoise(q * vec2(0.5, 1.1) + 40.0) - 0.5) * 0.09 * far + (vnoise(q2 * vec2(1.9, 3.7) - uTime * 0.3) - 0.5) * 0.055 * far + (vnoise(q * vec2(8.0, 14.0) + 9.0) - 0.5) * 0.03 * fine));
    vec3 r = reflect(-v, m); r.y = abs(r.y); float f = 0.05 + 0.95 * pow(1.0 - max(dot(m, v), 0.0), 3.6);
    vec3 bed = shade(vec3(0.055, 0.060, 0.038), vec3(0.0, 1.0, 0.0), vWorld, 1.0), back = skyColor(r); f = mix(f, max(f, 0.24), pond); bed = mix(bed, bed * vec3(0.6, 0.85, 1.15), pond);
    vec2 along = normalize(r.xz + 1e-5); float shore = 90.0; for (int i = 1; i <= 9; i++) { float t = float(i * i) * 1.1; if (texture2D(uWet, guv(p + along * t)).r < 0.4) { float s0 = float((i - 1) * (i - 1)) * 1.1; for (int k = 0; k < 4; k++) { float h = (s0 + t) * 0.5; if (texture2D(uWet, guv(p + along * h)).r < 0.4) t = h; else s0 = h; } shore = t; break; } } // how far off is the bank it mirrors?
    vec2 bank = p + along * shore; float crown = 5.0 + 13.0 * vnoise(bank * 0.10) + 3.0 * vnoise(bank * 0.6); crown = mix(crown, 0.4, pond); float up = r.y / max(length(r.xz), 1e-3) * (shore + 4.0), hue = vnoise(bank * 0.13 + 31.0);
    vec3 leaves = uWinter > 0.5 ? vec3(0.13, 0.125, 0.12) : mix(mix(vec3(0.23, 0.065, 0.02), vec3(0.32, 0.19, 0.035), smoothstep(0.25, 0.5, hue)), vec3(0.07, 0.10, 0.03), smoothstep(0.5, 0.75, hue)) * (0.45 + 0.9 * vnoise(vec2(dot(bank, vec2(0.9, 0.7)), up) * 0.8)); // autumn crowns, by patches
    back = mix(shade(leaves, vec3(0.0, 1.0, 0.0), bank.xyy * vec3(1.0, 0.0, 1.0) + vec3(0.0, vWorld.y + 12.0, 0.0), 1.0) * 0.55, back, smoothstep(crown - 1.5, crown + 1.5, up));
    vec2 grade = vec2(groundY(p + vec2(3.0, 0.0)) - groundY(p - vec2(3.0, 0.0)), groundY(p + vec2(0.0, 3.0)) - groundY(p - vec2(0.0, 3.0))) / 6.0; float steep = length(grade) * (1.0 - pond);
    vec2 down = steep > 0.0 ? -grade / steep : vec2(1.0, 0.0); float foam = 0.0;                                                 // white water where the creek drops: the falls below Main Street
    if (steep > 0.12) for (int k = 0; k < 2; k++) { // foam smeared downhill and carried along, in two passes that take turns starting over
      float ph = fract(uTime * 0.7 + float(k) * 0.5), w = 1.0 - abs(2.0 * ph - 1.0), g = 0.0; vec2 o = p - down * ph * 3.2 + float(k) * 17.0;
      for (int i = 0; i < 4; i++) { vec2 z = o + down * (float(i) - 1.5) * 0.55; g += 0.6 * vnoise(z * 1.5) + 0.4 * vnoise(z * 4.6); }
      foam += w * g * 0.25;
    }
    float fall = smoothstep(0.16, 0.42, steep) * smoothstep(0.30, 0.66, foam + 0.24 * smoothstep(0.3, 0.8, steep));
    vec3 water = mix(bed, back, f) + uSun * sunlight(vWorld, vec3(0.0, 1.0, 0.0)) * 0.6 * pow(max(dot(normalize(r), uSunDir), 0.0), 400.0);
    c = mix(c, mix(water, shade(vec3(0.60, 0.64, 0.65), vec3(0.0, 1.0, 0.0), vWorld, 1.0), fall), wet);
  }
  if (iced > 0.0) { // a pond on the course freezes over: blue-grey ice with snow blown across it
    float blown = smoothstep(0.52, 0.72, fbm(p * 0.35 + 7.0)), crack = 1.0 - smoothstep(0.0, 0.02, abs(vnoise(p * 0.55 + 3.0) - 0.5));
    c = mix(c, shade(mix(vec3(0.20, 0.33, 0.41), vec3(0.50, 0.60, 0.66), max(crack * 0.5, blown * 0.8)), vec3(0.0, 1.0, 0.0), vWorld, 1.0), iced);
  }
  if (uWinter > 0.5) { // a few crystals catch the sun
    vec2 s = floor(p * 42.0); vec3 v = normalize(cameraPosition - vWorld), q = fract(sin(vec3(dot(s, vec2(12.9, 78.2)), dot(s, vec2(39.3, 11.1)), dot(s, vec2(73.1, 52.2)))) * 43758.5) - 0.5;
    c += uSun * close * sunlight(vWorld, n) * smoothstep(0.996, 1.0, dot(normalize(n + q * 1.4), normalize(v + uSunDir))) * 0.5 * (1.0 - smoothstep(0.08, 0.30, length(fract(p * 42.0) - 0.5))) * (1.0 - hard);
  }
  gl_FragColor = vec4(film(fog(c, vWorld)), 1.0);
  #include <colorspace_fragment>
}`;

// The terrain mesh, textured with the painted ground canvas (ground.js) in world space. Past its edge the country goes
// on in the horizon mesh (sky.js), or, for a campus without one, in a flat apron.
export function buildTerrain(field, ground, past) { // past(x, z): the height of the country beyond, if there is any
  const { grid, x0, z0, W, D, sx, sz, cx, cz } = field, row = sx + 1, pos = [], idx = [], h = new Float32Array(row * (sz + 1));
  for (let j = 0; j <= sz; j++) for (let i = 0; i <= sx; i++) { const x = x0 + i * cx, z = z0 + j * cz, y = grid(x, z); h[j * row + i] = y; pos.push(x, y, z); }
  const F = field.links, I0 = F && Math.round((F.x0 - x0) / cx), J0 = F && Math.round((F.z0 - z0) / cz), I1 = F && I0 + Math.round((F.nx - 1) * F.dx / cx), J1 = F && J0 + Math.round((F.nz - 1) * F.dz / cz), over = (i, j) => F && i >= I0 && i < I1 && j >= J0 && j < J1; // the finer patch takes these cells' place
  const CUT = 64, parts = []; // pieces of the mesh, so what is behind you is not drawn
  for (let J = 0; J < sz; J += CUT) for (let I = 0; I < sx; I += CUT) { const l = []; for (let j = J; j < Math.min(sz, J + CUT); j++) for (let i = I; i < Math.min(sx, I + CUT); i++) { const a = j * row + i, b = a + 1, c = a + row, d = c + 1; if (!over(i, j)) l.push(a, c, b, c, d, b); } if (l.length) parts.push(l); } // diagonal c-b: heightAt() splits the same way
  if (past) { // a sloping hem joins the edge to the country beyond
    const rim = []; for (let i = 0; i < sx; i++) rim.push([i, 0]); for (let j = 0; j < sz; j++) rim.push([sx, j]); for (let i = sx; i > 0; i--) rim.push([i, sz]); for (let j = sz; j > 0; j--) rim.push([0, j]);
    const k = pos.length / 3, n = rim.length, l = []; for (const [i, j] of rim) { const x = x0 + i * cx, z = z0 + j * cz, X = x + (i === 0 ? -45 : i === sx ? 45 : 0), Z = z + (j === 0 ? -45 : j === sz ? 45 : 0); pos.push(x, h[j * row + i], z, X, past(X, Z) - 0.4, Z); }
    for (let i = 0; i < n; i++) { const a = k + i * 2, b = k + (i + 1) % n * 2; l.push(a, b, a + 1, b, b + 1, a + 1); } parts.push(l);
  } else for (const [x, z, w, d] of [[x0 - 8000, z0 - 8000, W + 16000, 8000], [x0 - 8000, z0 + D, W + 16000, 8000], [x0 - 8000, z0, 8000, D], [x0 + W, z0, 8000, D]]) {
    const k = pos.length / 3, y = grid(x0, z0); pos.push(x, y, z, x + w, y, z, x, y, z + d, x + w, y, z + d); idx.push(k, k + 2, k + 1, k + 2, k + 3, k + 1);
  }
  if (F) {
    const k = pos.length / 3; for (let j = 0; j < F.nz; j++) for (let i = 0; i < F.nx; i++) pos.push(F.x0 + i * F.dx, F.h[j * F.nx + i], F.z0 + j * F.dz);
    for (let J = 0; J < F.nz - 1; J += 96) for (let I = 0; I < F.nx - 1; I += 96) { const l = []; for (let j = J; j < Math.min(F.nz - 1, J + 96); j++) for (let i = I; i < Math.min(F.nx - 1, I + 96); i++) { const a = k + j * F.nx + i, b = a + 1, c = a + F.nx, d = c + 1; l.push(a, c, b, c, d, b); } parts.push(l); }
    const t = new THREE.DataTexture(F.h, F.nx, F.nz, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; groundUniforms.uLinks.value = t; groundUniforms.uLinkAt.value.set(F.x0, F.z0, F.dx, F.dz); if (ground.rough) groundUniforms.uRough.value = ground.rough;
  }
  if (idx.length) parts.push(idx);
  const tex = new THREE.DataTexture(h, row, sz + 1, THREE.RedFormat, THREE.FloatType); tex.needsUpdate = true;
  Object.assign(groundUniforms.uMap, { value: ground.texture }); groundUniforms.uPlow.value = ground.plowTexture; groundUniforms.uNear.value = ground.nearTexture; groundUniforms.uWet.value = ground.wetTexture; groundUniforms.uHeight.value = tex;
  groundUniforms.uRect.value.set(x0, z0, W, D); groundUniforms.uLat.value.set(x0, z0, cx, cz);
  const at = new THREE.Float32BufferAttribute(pos, 3), group = new THREE.Group(), mat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...groundUniforms },
    vertexShader: 'varying vec3 vWorld; void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${LIGHT}${FOG}${GROUND}${SURFACE}`,
  });
  for (const l of parts) {
    const geo = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3(); geo.setAttribute('position', at); geo.setIndex(l); for (const i of l) box.expandByPoint(v.fromBufferAttribute(at, i));
    geo.boundingBox = box; geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); group.add(new THREE.Mesh(geo, mat));
  }
  return group;
}

// The same ground, on a bridge: triangles [x, y, z, ...] in local metres.
export function deckMesh(tris) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  return new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, defines: { DECK: 1 }, uniforms: { ...U, ...groundUniforms }, vertexShader: 'varying vec3 vWorld; void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }', fragmentShader: `${LIGHT}${FOG}${GROUND}${SURFACE}` }));
}

// Grass: small tufts (Q.grass of them) in a square that wraps around the camera. All of it happens in the vertex shader.
export function buildGrass() {
  const SIDE = 30, N = Q.grass, blade = [], tint = [];
  for (let b = 0; b < 5; b++) { const a = b * 2.4, r = 0.03 + 0.012 * b, w = 0.0065, x = Math.cos(a) * r, z = Math.sin(a) * r, lean = 0.03 + 0.012 * b; blade.push(x - Math.sin(a) * w, 0, z + Math.cos(a) * w, x + Math.sin(a) * w, 0, z - Math.cos(a) * w, x + Math.cos(a) * lean, 0.050 + 0.014 * ((b * 3) % 4), z + Math.sin(a) * lean); tint.push(0, 0, 1); }
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = N; g.setAttribute('position', new THREE.Float32BufferAttribute(blade, 3)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(tint, 1));
  const s = new Float32Array(N * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random(); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...U, ...groundUniforms },
    vertexShader: /* glsl */`${COMMON}${GROUND}
      attribute float aTip; attribute vec4 aSeed; varying vec3 vWorld, vCol;
      void main() {
        vec2 side = vec2(${SIDE.toFixed(1)}), p = cameraPosition.xz + mod(aSeed.xy * side - cameraPosition.xz, side) - side * 0.5;
        float a = aSeed.z * 6.283, d = distance(p, cameraPosition.xz), k = textureLod(uPlow, guv(p), 0.0).r + textureLod(uWet, guv(p), 0.0).r, s = (0.7 + 0.8 * aSeed.w) * (1.0 - smoothstep(8.0, 14.8, d)) * step(k, 0.3) * step(textureLod(uClose, (p - uWin.xy) / uWin.z, 0.0).a, 0.2);
        float golf = links(p), wild = golf > 0.0 ? tall(p) * golf : 0.0; s *= 1.0 + golf * (0.7 + 2.2 * wild);
        vec3 q = position * s; q.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.xz; q.x += aTip * 0.012 * sin(uTime * 1.9 + p.x * 0.6 + p.y * 0.4);
        vWorld = vec3(p.x + q.x, groundY(p) + q.y - 0.004, p.y + q.z);
        vec3 c = textureLod(uMap, guv(p), 0.0).rgb; vCol = mix(c, vec3(0.30, 0.25, 0.10), 0.35 * aSeed.w * aSeed.w) * (0.55 + 0.85 * aTip) * (0.8 + 0.4 * aSeed.z); vCol = mix(vCol, vec3(0.40, 0.31, 0.14) * (0.5 + 0.8 * aTip), 0.8 * wild) * (1.0 - 0.2 * golf);
        gl_Position = s > 0.02 ? projectionMatrix * viewMatrix * vec4(vWorld, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vWorld, vCol;
      void main() { if (uDepthPass > 0.5) discard; gl_FragColor = vec4(film(fog(shade(vCol, normalize(vec3(0.15, 1.0, 0.1)), vWorld, 1.0), vWorld)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false; mesh.name = 'grass';
  return mesh;
}
