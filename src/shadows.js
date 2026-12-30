// shadows.js: the sun's shadow maps. The scene is drawn from the sun into depth textures that sunlight() (look.js)
// reads: A, fine, ~70 m around you; B, coarse, ~420 m around you; P, just the panther, redrawn every frame. A and B are
// redrawn only when you have moved far enough or something changed, so standing still costs nothing.
import * as THREE from 'three';
import { Q } from './quality.js';
import { U, noShadow } from './look.js';

export function createShadows({ renderer, scene, hide, player, onPass }) {
  const make = (size, radius, depth) => {
    const t = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    t.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    return { t, radius, depth, size, cam: new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0, depth * 2), at: new THREE.Vector3(1e9, 0, 0) };
  };
  const A = make(Q.shadow, 70, 260), B = make(Q.shadow, 420, 700), P = make(512, 3, 8), right = new THREE.Vector3(), up = new THREE.Vector3();

  function draw(m, centre, uTex, uMat, only) {
    const c = m.cam, s = U.uSunDir.value, step = 2 * m.radius / m.size;
    c.up.set(0, 1, 0); c.position.copy(centre).addScaledVector(s, m.depth); c.lookAt(centre); c.updateMatrixWorld();
    right.setFromMatrixColumn(c.matrixWorld, 0); up.setFromMatrixColumn(c.matrixWorld, 1); // whole-texel steps: edges do not crawl
    const a = c.position.dot(right), b = c.position.dot(up);
    c.position.addScaledVector(right, Math.round(a / step) * step - a).addScaledVector(up, Math.round(b / step) * step - b);
    c.updateMatrixWorld(); c.updateProjectionMatrix();
    const keep = [U.uShadowA.value, U.uShadowB.value, U.uShadowP.value], off = [...hide, ...(only ? scene.children.filter(o => o !== only) : [player])].filter(o => o.visible), was = only?.visible;
    U.uShadowA.value = U.uShadowB.value = U.uShadowP.value = noShadow; U.uDepthPass.value = 1;
    off.forEach(o => { o.visible = false; }); if (only) only.visible = true;
    renderer.setRenderTarget(m.t); renderer.clear(); renderer.render(scene, c); renderer.setRenderTarget(null);
    off.forEach(o => { o.visible = true; }); if (only) only.visible = was;
    [U.uShadowA.value, U.uShadowB.value, U.uShadowP.value] = keep; U.uDepthPass.value = 0;
    uTex.value = m.t.depthTexture; uMat.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
  }
  let dirty = true;
  const mid = new THREE.Vector3();
  return {
    refresh() { dirty = true; },
    update(focus, showPlayer) {
      const a = dirty || A.at.distanceTo(focus) > 7, b = dirty || B.at.distanceTo(focus) > 70;
      if (a || b) {
        onPass(focus, b ? 460 : 90);
        if (b) { draw(B, focus, U.uShadowB, U.uMatB); B.at.copy(focus); }
        if (a) { draw(A, focus, U.uShadowA, U.uMatA); A.at.copy(focus); }
        dirty = false;
      }
      if (showPlayer) draw(P, mid.copy(player.position).setY(player.position.y + 0.6), U.uShadowP, U.uMatP, player); else U.uShadowP.value = noShadow;
      return a || b;
    },
  };
}
