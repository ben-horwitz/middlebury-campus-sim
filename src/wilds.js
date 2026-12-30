// wilds.js: the trees beyond the mapped square, out to about 3 km. They are far away, so each is a few triangles with a
// leafy, broken edge; they stand where the horizon shader paints woods, with loose rows and clumps between the fields.
import * as THREE from 'three';
import { U, LIGHT, FOG, noiseData, NOISE } from './look.js';
import { Q } from './quality.js';

const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, m = NOISE - 1, at = (a, b) => noiseData[((b & m) * NOISE + (a & m)) * 4] / 255; return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
const fbm = (x, z) => vn(x, z) * 0.5 + vn(x * 2.03 + 17, z * 2.03 + 17) * 0.27 + vn(x * 4.1 + 41, z * 4.1 + 41) * 0.15 + vn(x * 8.3, z * 8.3) * 0.08;
const FALL = ['#8a4a22', '#96602a', '#7a3a20', '#6e6a34', '#5c6a34', '#4f5f30', '#a07a32', '#8c2f22', '#6f5a30', '#a8872f'].map(c => new THREE.Color(c)), FIR = new THREE.Color('#24382a');

const wooded = (x, y, z) => fbm(x / 420, z / 420) * 0.62 + Math.min(0.5, Math.max(0, y / 260)) + (fbm(x / 34, z / 34) - 0.5) * 0.12 > 0.31 || vn(x / 46, z / 46) * vn(x / 17 + 9, z / 17) > 0.40;
const evergreen = (x, z, r) => fbm(x / 150 + 50, z / 150 + 50) + r * 0.35 > 0.76, SEAM = 330, past = (x, z, b) => Math.max(b[0] - x, x - b[2], b[1] - z, z - b[3]); // how far outside the mapped rectangle

export function horizonHeight(H) {
  const { r, n, h } = H; return (x, z) => { // the horizon mesh, as it is drawn
    const d = Math.hypot(x, z), a = (Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1 * n; let i = 0; while (i + 2 < r.length && r[i + 1] < d) i++;
    const y = (i, k) => h[i * n + k % n] - (i === 0 ? 14 : i < 3 ? 2.5 : 0), k = Math.floor(a), f = a - k, t = Math.max(0, Math.min(1, (d - r[i]) / (r[i + 1] - r[i])));
    return (y(i, k) * (1 - f) + y(i, k + 1) * f) * (1 - t) + (y(i + 1, k) * (1 - f) + y(i + 1, k + 1) * f) * t;
  };
}

// Just past the edge you can walk right up to them, so there they are the campus's own trees: [x, z, height, species].
export function edgeTrees(H, box) {
  const heightAt = horizonHeight(H), pts = []; let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; pts.length < Q.edge && t < Q.edge * 20; t++) {
    const x = box[0] - SEAM + rand() * (box[2] - box[0] + 2 * SEAM), z = box[1] - SEAM + rand() * (box[3] - box[1] + 2 * SEAM); if (past(x, z, box) < 6 || !wooded(x, heightAt(x, z), z)) continue;
    pts.push([x, z, 9 + rand() * 10, evergreen(x, z, rand()) ? 'p' : 'mmraoebom'[Math.floor(rand() * 9)]]);
  }
  return pts;
}

export function buildWilds(H, box) {
  const heightAt = horizonHeight(H);
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const S = 16, sectors = Array.from({ length: S }, () => []), c = new THREE.Color(); let left = Q.wilds;
  for (let tries = 0; left > 0 && tries < Q.wilds * 14; tries++) {
    const a = rand() * Math.PI * 2, d = 1130 * Math.pow(3.3, Math.pow(rand(), 0.8)), x = Math.sin(a) * d + (box[0] + box[2]) / 4, z = -Math.cos(a) * d + (box[1] + box[3]) / 4; if (past(x, z, box) < SEAM) continue;
    const y = heightAt(x, z); if (!wooded(x, y, z)) continue;
    const fir = evergreen(x, z, rand()), H0 = (fir ? 11 : 9) + rand() * 9; c.copy(fir ? FIR : FALL[Math.floor(rand() * FALL.length)]).multiplyScalar(0.8 + rand() * 0.4);
    sectors[Math.floor((Math.atan2(x, z) / (Math.PI * 2) + 1) % 1 * S)].push(x, y - 0.6, z, H0, c.r, c.g, c.b, fir ? 1 : 0); left--;
  }
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...U },
    vertexShader: /* glsl */`
      attribute vec4 aAt, aTone; varying vec3 vWorld, vN, vTone; varying vec4 vLocal;
      void main() {
        float t = position.y, fir = aTone.a, H = aAt.w, R = H * mix(0.36, 0.20, fir), s = mix(sqrt(max(0.0, 1.0 - pow(abs(t * 2.0 - 0.92) / 1.08, 2.2))), 1.0 - t, fir), spin = aAt.x * 1.7, wob = 0.70 + 0.60 * fract(sin(dot(position.xz + t * 3.0, vec2(12.9, 78.2)) + aAt.x) * 437.5);
        vec2 q = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xz; vLocal = vec4(position.xz, t, fir); vTone = aTone.rgb;
        vN = normalize(vec3(q.x, mix(t * 1.5 - 0.5, 0.45, fir), q.y)); vWorld = aAt.xyz + vec3(q.x * R * s * wob, H * (0.10 + 0.90 * t), q.y * R * s * wob);
        vec3 v = vWorld - cameraPosition; float d = length(v), k = d < 3000.0 ? d : 3000.0 + 1650.0 * log(d / 3000.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + v / max(d, 1.0) * k, 1.0);
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vWorld, vN, vTone; varying vec4 vLocal;
      void main() {
        vec3 view = vWorld - cameraPosition, n = normalize(vN); float d = length(view), leaf = vnoise(vec2(vWorld.x + vWorld.z * 0.7, vWorld.y * 1.2) * 1.3) * 0.6 + vnoise(vec2(vWorld.z - vWorld.x * 0.4, vWorld.y) * 3.1) * 0.4;
        float open = abs(dot(n, view / d)), bare = uWinter * (1.0 - vLocal.w);
        if (open + leaf * 0.9 < mix(0.56, 0.95, bare)) discard;
        vec3 c = vTone * (0.55 + 0.9 * leaf); c = mix(c, vec3(0.27, 0.25, 0.24) * (0.7 + 0.6 * leaf) + 0.05, bare); c = mix(c, SNOW * 0.9, uWinter * smoothstep(0.35, 0.75, n.y * 0.6 + leaf * 0.7) * mix(0.45, 0.75, vLocal.w));
        c *= uSun * (0.25 + 0.75 * max(dot(n, uSunDir), 0.0)) * 0.85 + ambient(n, 0.55 + 0.45 * vLocal.z);
        gl_FragColor = vec4(film(hazeAt(c, view / d, d)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const crown = new THREE.SphereGeometry(1, 7, 5), p = crown.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = Math.hypot(p.getX(i), p.getZ(i)) || 1; p.setXYZ(i, p.getX(i) / k, (y + 1) / 2, p.getZ(i) / k); }
  const group = new THREE.Group(); group.name = 'wilds';
  for (const s of sectors) {
    if (!s.length) continue; const g = new THREE.InstancedBufferGeometry(), b = new THREE.InstancedInterleavedBuffer(new Float32Array(s), 8); g.index = crown.index; g.setAttribute('position', p);
    g.setAttribute('aAt', new THREE.InterleavedBufferAttribute(b, 4, 0)); g.setAttribute('aTone', new THREE.InterleavedBufferAttribute(b, 4, 4)); g.instanceCount = s.length / 8;
    const box = new THREE.Box3(), v = new THREE.Vector3(); for (let i = 0; i < s.length; i += 8) box.expandByPoint(v.set(s[i], s[i + 1] + 8, s[i + 2])); g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 14; group.add(new THREE.Mesh(g, mat));
  }
  return group;
}
