// sky.js: the sky dome (clear-sky colour, sun disc and glow, two drifting cloud layers) and the country out to 60 km.
//
// Clouds are noise on two flat layers, thinned toward the horizon, lit on the side toward the sun and grey below.
// The horizon is the real terrain around the campus (data/<name>-horizon.json, tools/bake_horizon.py): the Green
// Mountains to the east, the Adirondacks to the west. Its shader squeezes far distances to fit the depth range, but
// keeps every direction exact, and hazes it by the true distance.
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';

export function buildSky() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(8800, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...U, },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`${LIGHT}
      uniform float uClouds;
      varying vec3 vDir;
      float cloud(vec2 p, float cover) { // billows: broad shapes eaten away by finer ones
        vec2 w = vec2(vnoise(p * 1.7 + 9.0), vnoise(p * 1.7 + 77.0)) - 0.5;
        float f = fbm(p + w * 0.7) * 0.72 + fbm(p * 4.3 + w) * 0.28;
        return smoothstep(1.0 - cover, 1.0 - cover + 0.24, f + 0.13);
      }
      void main() {
        vec3 d = normalize(vDir), c = skyColor(d);
        float s = max(dot(d, uSunDir), 0.0);
        c += uSun * (1.0 - uOvercast) * (smoothstep(0.99988, 0.99995, s) * 30.0 + 0.5 * pow(s, 900.0));
        if (d.y > 0.005) {
          vec2 p = d.xz / (d.y + 0.09), drift = vec2(uTime * 0.0022, uTime * 0.0009), t = uSunDir.xz * 0.10;
          float low = cloud(p * 1.15 + drift, uClouds), lit = clamp(0.62 + (low - cloud(p * 1.15 + drift + t, uClouds)) * 1.2, 0.0, 1.0);
          float high = smoothstep(0.5, 0.95, fbm(vec2(p.x * 0.7 + p.y * 0.25, p.y * 2.6) + drift * 0.6 + 31.0)) * 0.22;
          float fade = smoothstep(0.01, 0.16, d.y);
          vec3 sunlit = uSun * 0.50 + uSkyAmb * 0.75, under = uSkyAmb * 0.95 + uSun * 0.14;
          c = mix(c, uSun * 0.27 + uSkyAmb * 0.6, high * fade * (1.0 - uOvercast));
          c = mix(c, mix(under, sunlit, lit) + uSun * 0.5 * pow(s, 14.0) * (1.0 - low) * low, low * fade * mix(0.93, 0.75, uOvercast));
        }
        gl_FragColor = vec4(film(c), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -1; mesh.frustumCulled = false;
  return { mesh, update: cam => mesh.position.copy(cam) };
}

export function buildHorizon(H, box) { // box: the mapped rectangle [x0, z0, x1, z1], which has its own ground
  const { r, n, h } = H, pos = [], idx = [];
  r.forEach((d, i) => { for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; pos.push(Math.sin(a) * d, h[i * n + k] - (i === 0 ? 14 : i < 3 ? 2.5 : 0), -Math.cos(a) * d); } });
  for (let i = 0; i + 1 < r.length; i++) for (let k = 0; k < n; k++) { const a = i * n + k, b = i * n + (k + 1) % n; idx.push(a, b, a + n, b, b + n, a + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...U, uBox: { value: new THREE.Vector4(box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1) } },
    vertexShader: /* glsl */`
      varying vec3 vWorld, vN;
      void main() {
        vWorld = position; vN = normal; vec3 v = position - cameraPosition; float d = length(v), s = d < 3000.0 ? d : 3000.0 + 1650.0 * log(d / 3000.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + v / max(d, 1.0) * min(s, 8500.0), 1.0);
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vWorld, vN; uniform vec4 uBox;
      void main() {
        vec2 off = max(uBox.xy - vWorld.xz, vWorld.xz - uBox.zw); float past = max(off.x, off.y); if (past < 0.0) discard;
        vec3 n = normalize(vN), v = vWorld - cameraPosition; float d = length(v), steep = 1.0 - n.y;
        float lay = fbm(vWorld.xz / 420.0), fine = fbm(vWorld.xz / 34.0), tone = fbm(vWorld.xz / 150.0 + 50.0);
        float wood = smoothstep(0.30, 0.345, lay * 0.62 + clamp(vWorld.y / 260.0, 0.0, 0.5) + steep * 1.3 + (fine - 0.5) * 0.12); // valley fields, wooded hills
        wood *= 1.0 - 0.7 * (1.0 - smoothstep(250.0, 700.0, past));                                                // real trees stand there (wilds.js)
        float dark = smoothstep(0.40, 0.72, tone + clamp((vWorld.y - 450.0) / 900.0, 0.0, 0.3));                                   // evergreens, more of them high up
        vec3 field = mix(vec3(0.10, 0.165, 0.045), vec3(0.18, 0.18, 0.075), smoothstep(0.35, 0.7, fbm(floor(vWorld.xz / 190.0) * 7.3)));
        vec3 leaf = mix(mix(vec3(0.20, 0.095, 0.035), vec3(0.17, 0.12, 0.04), smoothstep(0.3, 0.7, fine)), vec3(0.10, 0.12, 0.04), smoothstep(0.45, 0.7, tone * 0.6 + fine * 0.4));
        vec3 fir = vec3(0.028, 0.05, 0.032);
        vec3 fall = mix(field, mix(leaf, fir, dark) * (0.6 + 0.7 * fine), wood);
        float close = 1.0 - smoothstep(300.0, 1500.0, d); fall *= 1.0 + close * 0.7 * (fbm(vWorld.xz / 7.0) - 0.5);
        vec3 bare = mix(vec3(0.24, 0.225, 0.22), fir * 1.5 + 0.07, dark) * (0.65 + 0.6 * fine) + 0.10;                          // snow between bare trunks
        vec3 winter = mix(SNOW * 0.94, bare, wood * 0.88);
        vec3 c = mix(fall, winter, uWinter);
        c *= uSun * max(dot(n, uSunDir), 0.0) * mix(1.0, 0.78, wood) + ambient(n, mix(1.0, 0.8, wood));
        gl_FragColor = vec4(film(hazeAt(c, v / d, d)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false; mesh.name = 'horizon';
  return mesh;
}
