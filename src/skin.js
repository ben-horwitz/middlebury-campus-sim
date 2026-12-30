// skin.js: one smooth, moving skin over a skeleton. `flesh` is a list of soft-joined capsules hung on bones; they are
// melted into a distance field, the field is covered with a mesh (surface nets) and every point is tied to the bones
// nearest it. Built once, in whatever pose the bones are in; update() then makes the skin follow them.
// flesh: { b: bone, a, c: ends in the bone's space, ra, rb: radii, w: sideways stretch, k: how softly it melts in }
import * as THREE from 'three';

export function buildSkin({ rig, bones, flesh, mat, cell: C, lo, n, soft, colour, mellow = 0 }) {
  rig.updateMatrixWorld(true);
  const rest = bones.map(b => b.matrixWorld.clone().invert()), prims = flesh.map(f => ({ ...f, a: new THREE.Vector3(...f.a).applyMatrix4(bones[f.b].matrixWorld), c: new THREE.Vector3(...f.c).applyMatrix4(bones[f.b].matrixWorld) }));
  const dist = (f, x, y, z) => { const w = 1 / f.w, ax = f.a.x, dx = f.c.x - ax, dy = f.c.y - f.a.y, dz = f.c.z - f.a.z, px = x - ax, py = y - f.a.y, pz = z - f.a.z, t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz))), ex = (px - dx * t) * w, ey = py - dy * t, ez = pz - dz * t; return Math.sqrt(ex * ex + ey * ey + ez * ez) - f.ra - (f.rb - f.ra) * t; };
  const field = (x, y, z) => { let d = 1; for (const f of prims) { const e = dist(f, x, y, z); if (e > d + f.k) continue; const h = Math.max(0, f.k - Math.abs(d - e)) / f.k; d = Math.min(d, e) - h * h * f.k * 0.25; } return d; };
  const id = (i, j, k) => (k * n[1] + j) * n[0] + i, val = new Float32Array(n[0] * n[1] * n[2]).fill(1);
  for (let k = 0; k < n[2]; k += 3) for (let j = 0; j < n[1]; j += 3) for (let i = 0; i < n[0]; i += 3) { // coarse blocks far from the skin are skipped
    const near = field(lo[0] + (i + 1) * C, lo[1] + (j + 1) * C, lo[2] + (k + 1) * C); for (let c = k; c < Math.min(k + 3, n[2]); c++) for (let b = j; b < Math.min(j + 3, n[1]); b++) for (let a = i; a < Math.min(i + 3, n[0]); a++) val[id(a, b, c)] = Math.abs(near) > C * 4.2 ? near : field(lo[0] + a * C, lo[1] + b * C, lo[2] + c * C);
  }
  const at = new Int32Array(val.length).fill(-1), P = [], I = [], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map(q => val[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]); let c = 0, s = [0, 0, 0];
    for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]); for (let q = 0; q < 3; q++) s[q] += (a >> q & 1) + ((b >> q & 1) - (a >> q & 1)) * t; c++; }
    if (c) { at[id(i, j, k)] = P.length / 3; P.push(lo[0] + (i + s[0] / c) * C, lo[1] + (j + s[1] / c) * C, lo[2] + (k + s[2] / c) * C); }
  }
  const quad = (a, b, c, d, flip) => { if (Math.min(a, b, c, d) < 0) return; flip ? I.push(a, c, b, a, d, c) : I.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const o = val[id(i, j, k)] < 0;
    if (o !== val[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], !o);
    if (o !== val[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], !o);
    if (o !== val[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], !o);
  }
  const count = P.length / 3, p0 = new Float32Array(P), n0 = new Float32Array(P.length), col = new Float32Array(P.length), who = new Uint8Array(count * 4), how = new Float32Array(count * 4), tone = new THREE.Color(), p3 = new THREE.Vector3(), q3 = new THREE.Vector3();
  for (let v = 0; v < count; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], e = 0.004, g = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)], l = Math.hypot(...g) || 1; n0.set(g.map(q => q / l), v * 3);
    const near = new Map(); for (const f of prims) near.set(f.b, Math.min(near.get(f.b) ?? 9, dist(f, x, y, z))); const best = [...near].sort((a, b) => a[1] - b[1]).slice(0, 4), [b0, d0] = best[0]; let sum = 0;
    best.forEach(([b, d], q) => { const w = Math.exp(-(d - d0) / soft(b0)); who[v * 4 + q] = b; how[v * 4 + q] = w; sum += w; }); for (let q = 0; q < 4; q++) how[v * 4 + q] /= sum;
    colour(tone, b0, p3.set(x, y, z), q3.copy(p3).applyMatrix4(rest[b0])); col.set([tone.r, tone.g, tone.b], v * 3); // the point in the standing pose, and in its bone's space
  }
  for (let k = 0; k < mellow; k++) { // even out the shading over the seams between the capsules
    const m = n0.slice(); for (let t = 0; t < I.length; t += 3) for (let q = 0; q < 3; q++) { const a = I[t + q] * 3, b = I[t + (q + 1) % 3] * 3; for (let e = 0; e < 3; e++) { m[a + e] += n0[b + e] * 0.35; m[b + e] += n0[a + e] * 0.35; } }
    for (let v = 0; v < m.length; v += 3) { const l = Math.hypot(m[v], m[v + 1], m[v + 2]) || 1; n0[v] = m[v] / l; n0[v + 1] = m[v + 1] / l; n0[v + 2] = m[v + 2] / l; }
  }
  const geo = new THREE.BufferGeometry(), posA = new THREE.BufferAttribute(p0.slice(), 3).setUsage(THREE.DynamicDrawUsage), nrmA = new THREE.BufferAttribute(n0.slice(), 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posA); geo.setAttribute('normal', nrmA); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(I);
  const skin = new THREE.Mesh(geo, mat); skin.frustumCulled = false; rig.add(skin);

  const mats = bones.map(() => new THREE.Matrix4()), inv = new THREE.Matrix4(), T = new THREE.Matrix4();
  function update() {
    rig.updateMatrixWorld(true); inv.copy(rig.matrixWorld).invert(); bones.forEach((b, i) => mats[i].multiplyMatrices(T.multiplyMatrices(inv, b.matrixWorld), rest[i]));
    const p = posA.array, m = nrmA.array;
    for (let v = 0; v < count; v++) {
      const i = v * 3, x = p0[i], y = p0[i + 1], z = p0[i + 2], a = n0[i], b = n0[i + 1], c = n0[i + 2]; let X = 0, Y = 0, Z = 0, NX = 0, NY = 0, NZ = 0;
      for (let q = v * 4, e = q + 4; q < e; q++) { const w = how[q]; if (w < 0.01) continue; const t = mats[who[q]].elements; X += w * (t[0] * x + t[4] * y + t[8] * z + t[12]); Y += w * (t[1] * x + t[5] * y + t[9] * z + t[13]); Z += w * (t[2] * x + t[6] * y + t[10] * z + t[14]); NX += w * (t[0] * a + t[4] * b + t[8] * c); NY += w * (t[1] * a + t[5] * b + t[9] * c); NZ += w * (t[2] * a + t[6] * b + t[10] * c); }
      p[i] = X; p[i + 1] = Y; p[i + 2] = Z; m[i] = NX; m[i + 1] = NY; m[i + 2] = NZ;
    }
    posA.needsUpdate = nrmA.needsUpdate = true;
  }
  return { field, update, geo, who, how }; // who, how: the four bones and weights of each point (crowd.js moves them on the graphics card)
}
