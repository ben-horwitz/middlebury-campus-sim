// player.js: input, walking, flying, and a third-person camera (the characters are panther.js and rider.js).
//
// - WASD / arrows to walk (relative to where the camera looks), Shift to sprint, Space to jump. Click the canvas for
//   pointer lock, then the mouse turns the camera; dragging works too.
// - F toggles flying: WASD moves where the camera looks (up and down too), Space rises, C sinks, Shift is fast, and the
//   mouse wheel sets the speed. Flying passes over and through buildings; landing inside one steps you out of it.
// - Collision is 2D against building footprints (cheap, exact enough), plus terrain height from heightAt(), so the
//   player walks on the same surface the GPU draws.
// - The step phase advances by distance walked, not by time, so the feet never slide whatever the speed.
// - The camera sits over the shoulder at ~4.5 m and pulls in when a building or the ground is in the way (a short
//   march along the view ray against the same footprints), snapping in fast and easing back out.
// - Snow slows you by its depth: open drifts are hard going, a plowed path is not (snow.js).
import * as THREE from 'three';
import { createPanther } from './panther.js';
import { createRider } from './rider.js';
import { inside, closest } from './geom.js';

const R = 0.42, WALK = 3.4, SPRINT = 10.5, EYE = 1.12;
const CAST = { panther: { eye: EYE, dist: 4.3 }, rider: { eye: 1.42, dist: 4.7 } }, CRUISE = 6, FAST = 14; // the scooter: cruising and flat out, m/s
const FLY = 28, FLY_MIN = 6, FLY_MAX = 120, CEILING = 450; // metres per second, metres above the ground

export function createPlayer({ camera, dom, heightAt, buildings, snow }) {
  const pos = new THREE.Vector3(0, heightAt(0, 0), 0);
  const st = { yaw: 0, camYaw: 0, camPitch: -0.18, vy: 0, ground: true, speed: 0, camDist: 4.3, who: 'panther', roll: 0, sprint: false, fly: false, flySpeed: FLY };
  const keys = new Set();

  const cat = createPanther((dx, dz, yaw, front, speed) => { // a paw lands: press it into the snow, throw up some powder
    const x = pos.x + dx, z = pos.z + dz, d = snow.depthAt(x, z); if (!d) return;
    const deep = Math.min(d * 0.8, 0.30), quick = speed > 6;
    snow.stamp(x, z, 0.062 + deep * 0.16, deep, yaw, 1.15 + deep * 1.6 + (quick ? 0.5 : 0));
    if (d > 0.18 && front) snow.stamp(pos.x, pos.z, 0.17, (d - 0.12) * 0.42, yaw, 1.7); // the chest pushes a furrow between the holes
    if (d > 0.05) snow.kick(x, heightAt(x, z) + d * 0.8, z, Math.sin(yaw) * speed * 0.35, Math.cos(yaw) * speed * 0.35, quick ? 9 : 2);
  });
  const rig = new THREE.Group(); rig.rotation.order = 'YXZ'; rig.add(cat.rig); let lastYaw = 0, sink = 0, rider = null, sinceTrack = 0;
  function become(who) { // the football player is built the first time he is picked
    if (who === 'rider' && !rider) { rider = createRider(); rig.add(rider.rig); }
    st.who = who in CAST ? who : 'panther'; st.roll = 0; cat.rig.visible = st.who === 'panther'; if (rider) rider.rig.visible = st.who === 'rider';
  }
  function tyres(moved, depth) { // the wheels cut one narrow groove, pressed every 20 cm
    sinceTrack += moved; if (!depth || !st.ground || sinceTrack < 0.2) return; sinceTrack = 0;
    const d = Math.min(depth * 0.6, 0.15), s = Math.sin(st.yaw), c = Math.cos(st.yaw); snow.stamp(pos.x + s * 0.4, pos.z + c * 0.4, 0.042, d, st.yaw, 4.2);
    if (depth > 0.05 && st.speed > 3) snow.kick(pos.x + s * 0.5, heightAt(pos.x, pos.z) + depth, pos.z + c * 0.5, s * st.speed * 0.4, c * st.speed * 0.4, st.speed > 8 ? 4 : 1);
  }

  // ---- input
  addEventListener('keydown', e => { if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); keys.add(e.code); if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey) setFly(!st.fly); if (e.code === 'Space' && st.ground && !st.fly) { st.vy = 5.4; st.ground = false; } });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  function setFly(on) {
    st.fly = on; st.vy = 0; st.ground = false;
    if (on) pos.y = Math.max(pos.y, heightAt(pos.x, pos.z) + 25); // lift off high enough to see over the trees
  }
  dom.addEventListener('wheel', e => { if (st.fly) { e.preventDefault(); st.flySpeed = Math.min(FLY_MAX, Math.max(FLY_MIN, st.flySpeed * Math.exp(-e.deltaY * 0.001))); } }, { passive: false });
  // some embedded views refuse pointer lock (as an exception or a rejected promise): dragging still turns the camera
  dom.addEventListener('click', () => { try { dom.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag instead */ } });
  let drag = false;
  dom.addEventListener('mousedown', () => { drag = true; });
  addEventListener('mouseup', () => { drag = false; });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement !== dom && !drag) return;
    st.camYaw -= e.movementX * 0.0025;
    st.camPitch = Math.min(0.9, Math.max(-1.2, st.camPitch - e.movementY * 0.0025));
  });

  // ---- collision: push the circle out of nearby footprint edges (only below the roof)
  const near = (x, z) => { const s = new Set(); for (const [a, b] of [[R, R], [-R, R], [R, -R], [-R, -R]]) for (const r of buildings.grid.at(x + a, z + b)) s.add(r); return s; };
  function collide() {
    for (const b of near(pos.x, pos.z)) {
      if (pos.y > b.top - 0.2 || pos.y + 1.8 < b.base - 2) continue;
      let best = null;
      for (const r of b.rings) for (let i = 0; i < r.length; i++) {
        const c = closest(pos.x, pos.z, ...r[i], ...r[(i + 1) % r.length]);
        if (!best || c[2] < best[2]) best = c;
      }
      if (!best) continue;
      const d = Math.sqrt(best[2]), into = inside(b.rings, pos.x, pos.z);
      if (!into && d >= R) continue;
      const nx = (pos.x - best[0]) / (d || 1), nz = (pos.z - best[1]) / (d || 1), s = into ? -1 : 1; // inside: out past the nearest edge
      pos.x = best[0] + nx * s * R; pos.z = best[1] + nz * s * R;
    }
  }
  const solid = (x, y, z) => y < heightAt(x, z) + 0.25 || [...buildings.grid.at(x, z)].some(b => y < b.top + 0.7 && y > b.base - 3 && inside(b.rings, x, z));

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  function flyStep(dt) {
    const cp = Math.cos(st.camPitch), dir = new THREE.Vector3(-Math.sin(st.camYaw) * cp, Math.sin(st.camPitch), -Math.cos(st.camYaw) * cp);
    const ahead = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    move.copy(dir).multiplyScalar(ahead).addScaledVector(right, side);
    move.y += (keys.has('Space') || keys.has('KeyE') ? 1 : 0) - (keys.has('KeyC') || keys.has('KeyQ') ? 1 : 0);
    if (move.lengthSq() > 0) pos.addScaledVector(move.normalize(), st.flySpeed * (st.sprint ? 2.5 : 1) * dt);
    pos.x = Math.min(1500, Math.max(-1500, pos.x)); pos.z = Math.min(1500, Math.max(-1500, pos.z));
    const g = heightAt(pos.x, pos.z);
    pos.y = Math.min(g + CEILING, Math.max(g + 0.5, pos.y));
    rig.visible = false; // first person: nothing between you and the campus
    camera.position.set(pos.x, pos.y + EYE, pos.z);
    camera.lookAt(camera.position.x + dir.x, camera.position.y + dir.y, camera.position.z + dir.z);
    if (Math.abs(camera.fov - 65) > 0.05) { camera.fov += (65 - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  }

  function update(dt) {
    dt = Math.min(dt, 0.05);
    fwd.set(-Math.sin(st.camYaw), 0, -Math.cos(st.camYaw)); right.set(-fwd.z, 0, fwd.x);
    move.set(0, 0, 0);
    if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
    if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
    if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
    st.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    if (st.fly) return flyStep(dt);
    const x0 = pos.x, z0 = pos.z;
    if (st.who === 'rider') { // momentum: push up to speed, steer, coast to a stop
      const on = move.lengthSq() > 0, top = on ? (st.sprint ? FAST : CRUISE) / (1 + 4 * snow.depthAt(pos.x, pos.z)) : 0;
      if (on) { const want = Math.atan2(-move.x, -move.z); st.yaw += Math.atan2(Math.sin(want - st.yaw), Math.cos(want - st.yaw)) * Math.min(1, dt * 5); }
      st.roll += Math.max(-(on ? 7 : 3.5) * dt, Math.min((st.sprint ? 7 : 5) * dt, top - st.roll));
      pos.x -= Math.sin(st.yaw) * st.roll * dt; pos.z -= Math.cos(st.yaw) * st.roll * dt;
    } else if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar((st.sprint ? SPRINT : WALK) / (1 + 2.6 * snow.depthAt(pos.x, pos.z)) * dt);
      pos.add(move);
      const want = Math.atan2(-move.x, -move.z); // turn toward where it walks
      st.yaw += Math.atan2(Math.sin(want - st.yaw), Math.cos(want - st.yaw)) * Math.min(1, dt * 12);
    }
    collide();
    const g = heightAt(pos.x, pos.z);
    st.vy -= 14 * dt; pos.y += st.vy * dt;
    if (pos.y <= g) { pos.y = g; st.vy = 0; st.ground = true; }
    else if (st.ground && pos.y - g < 0.4 && st.vy <= 0) pos.y = g; // stick to downhill slopes

    const moved = Math.hypot(pos.x - x0, pos.z - z0), depth = snow.depthAt(pos.x, pos.z);
    if (st.who === 'rider') { st.roll = Math.min(st.roll, moved / Math.max(dt, 1e-3) + 0.5); tyres(moved, depth); }
    st.speed += (moved / Math.max(dt, 1e-3) - st.speed) * Math.min(1, dt * 10); sink += (Math.min(depth * 0.8, 0.30) - sink) * Math.min(1, dt * 6);
    rig.position.set(pos.x, pos.y + depth + 0.012, pos.z); // stands on the snow, paws sunk into it
    rig.rotation.y = st.yaw;
    const dyaw = Math.atan2(Math.sin(st.yaw - lastYaw), Math.cos(st.yaw - lastYaw)) / Math.max(dt, 1e-3); lastYaw = st.yaw;
    (st.who === 'rider' ? rider : cat).update(dt, { moved, speed: st.speed, air: !st.ground && pos.y > g + 0.08, yaw: st.yaw, dyaw, sink: st.ground ? sink : 0, vy: st.vy, going: move.lengthSq() > 0 });
    const lie = heightAt(pos.x - Math.sin(st.yaw) * 0.5, pos.z - Math.cos(st.yaw) * 0.5) - heightAt(pos.x + Math.sin(st.yaw) * 0.5, pos.z + Math.cos(st.yaw) * 0.5);
    rig.rotation.x = Math.atan(lie); // along the slope

    // camera: orbit the pivot, pull in when blocked
    const pivot = new THREE.Vector3(pos.x, pos.y + CAST[st.who].eye + depth, pos.z);
    const dir = new THREE.Vector3(Math.sin(st.camYaw) * Math.cos(st.camPitch), -Math.sin(st.camPitch), Math.cos(st.camYaw) * Math.cos(st.camPitch));
    const want = CAST[st.who].dist * (st.sprint ? 1.12 : 1);
    let free = want;
    for (let t = 0.3; t <= want; t += 0.25) { const p = pivot.clone().addScaledVector(dir, t); if (solid(p.x, p.y - depth, p.z)) { free = Math.max(0.3, t - 0.3); break; } }
    st.camDist = free < st.camDist ? free : st.camDist + (free - st.camDist) * Math.min(1, dt * 3);
    camera.position.copy(pivot).addScaledVector(dir, st.camDist);
    rig.visible = st.camDist > 1.5; // pressed against a wall: don't fill the screen with the back of the character
    camera.lookAt(pivot);
    const fov = (camera.aspect < 1 ? 75 : 55) + (st.sprint && moved > 0 ? 4 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  }

  return {
    rig, pos, state: st, update, setFly, become,
    go(x, z) { pos.set(x, heightAt(x, z), z); st.vy = 0; },
    look(yaw, pitch = st.camPitch) { st.camYaw = yaw; st.camPitch = pitch; },
  };
}
