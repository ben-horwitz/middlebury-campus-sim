// player.js: input, walking, flying, and a third-person camera (the characters are panther.js and rider.js).
//
// - WASD / arrows to walk (relative to where the camera looks), Shift to sprint, Space to jump. Click the canvas for
//   pointer lock, then the mouse turns the camera; dragging works too.
// - F toggles flying: WASD moves where the camera looks (up and down too), Space rises, C sinks, Shift is fast, and the
//   mouse wheel sets the speed. You slide along walls and over roofs, and can land on them.
// - Everything solid is in solids.js: walls, roofs, stairs, columns, trunks. The ground is heightAt(), the same surface
//   the GPU draws. Fast moves are cut into short steps, so nothing is ever jumped through.
// - Touch (touch.js) sets state.stick, state.up and state.down; keys and touch can be mixed.
// - The step phase advances by distance walked, not by time, so the feet never slide whatever the speed.
// - The camera sits over the shoulder at ~4.5 m and pulls in when a building or the ground is in the way (a short
//   march along the view ray against the same footprints), snapping in fast and easing back out.
// - Snow slows you by its depth: open drifts are hard going, a plowed path is not (snow.js).
import * as THREE from 'three';
import { createPanther } from './panther.js';
import { createRider } from './rider.js';
import { createGolfer } from './golfer.js';

const R = 0.42, STEP = 0.55, TALL = 1.6, HULL = 0.9, WALK = 3.4, SPRINT = 12, EYE = 1.12;
const CAST = { panther: { eye: 1.3, dist: 4.7 }, rider: { eye: 1.42, dist: 4.7 } }, CRUISE = 13, FAST = 34; // the electric scooter: cruising and flat out, m/s
const FLY = 28, FLY_MIN = 6, FLY_MAX = 120, CEILING = 450; // metres per second, metres above the ground

export function createPlayer({ camera, dom, heightAt, solids, bound, snow }) {
  const pos = new THREE.Vector3(0, heightAt(0, 0), 0);
  const st = { stick: { x: 0, y: 0 }, up: false, down: false, yaw: 0, camYaw: 0, camPitch: -0.18, vy: 0, ground: true, speed: 0, camDist: 4.3, who: 'panther', roll: 0, sprint: false, fly: false, flySpeed: FLY };
  const keys = new Set();

  const cat = createPanther((dx, dz, yaw, _, speed) => { // a foot lands: press it into the snow, throw up some powder
    const x = pos.x + dx, z = pos.z + dz, d = snow.depthAt(x, z); if (!d) return; const deep = Math.min(d * 0.8, 0.30), quick = speed > 6;
    snow.stamp(x, z, 0.098 + deep * 0.12, deep, yaw, 1.45 + deep + (quick ? 0.4 : 0));
    if (d > 0.05) snow.kick(x, heightAt(x, z) + d * 0.8, z, Math.sin(yaw) * speed * 0.35, Math.cos(yaw) * speed * 0.35, quick ? 9 : 2);
  });
  const rig = new THREE.Group(); rig.rotation.order = 'YXZ'; rig.add(cat.rig); let lastYaw = 0, sink = 0, rider = null; const golfers = {}; let sinceTrack = 0;
  function become(who) { // the football player is built the first time it is picked
    if (who === 'rider' && !rider) { rider = createRider(); rig.add(rider.rig); }
    st.who = who in CAST ? who : 'panther'; st.roll = 0; cat.rig.visible = st.who === 'panther'; for (const g of Object.values(golfers)) g.rig.visible = false; if (rider) rider.rig.visible = st.who === 'rider';
  }
  function tyres(moved, depth) { // the wheels cut one narrow groove, pressed every 20 cm
    sinceTrack += moved; if (!depth || !st.ground || sinceTrack < 0.2) return; sinceTrack = 0;
    const d = Math.min(depth * 0.6, 0.15), s = Math.sin(st.yaw), c = Math.cos(st.yaw); snow.stamp(pos.x + s * 0.4, pos.z + c * 0.4, 0.042, d, st.yaw, 4.2);
    if (depth > 0.05 && st.speed > 3) snow.kick(pos.x + s * 0.5, heightAt(pos.x, pos.z) + depth, pos.z + c * 0.5, s * st.speed * 0.4, c * st.speed * 0.4, st.speed > 8 ? 4 : 1);
  }

  // ---- input
  addEventListener('keydown', e => { if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); keys.add(e.code); if (st.busy) return; if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey) setFly(!st.fly); if (e.code === 'Space') jump(); });
  function jump() { if (st.ground && !st.fly) { st.vy = 5.4; st.ground = false; } }
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  function setFly(on) {
    st.fly = on; st.vy = 0; st.ground = false;
    if (!on) return; pos.y = Math.max(pos.y, heightAt(pos.x, pos.z) + 25); // lift off high enough to see over the trees
    for (let n = 0; n < 60 && solids.hit(pos.x, pos.y + EYE, pos.z, HULL); n++) pos.y += 1;
  }
  dom.addEventListener('wheel', e => { if (st.fly) { e.preventDefault(); st.flySpeed = Math.min(FLY_MAX, Math.max(FLY_MIN, st.flySpeed * Math.exp(-e.deltaY * 0.001))); } }, { passive: false });
  // some embedded views refuse pointer lock (as an exception or a rejected promise): dragging still turns the camera
  dom.addEventListener('click', e => { if (e.pointerType === 'touch') return; try { dom.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag instead */ } });
  let drag = false;
  dom.addEventListener('mousedown', () => { drag = true; });
  addEventListener('mouseup', () => { drag = false; });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement !== dom && !drag) return;
    st.camYaw -= e.movementX * 0.0025;
    st.camPitch = Math.min(0.9, Math.max(-1.2, st.camPitch - e.movementY * 0.0025));
  });

  // ---- moving without passing through anything
  function travel(dx, dz) { // walk by (dx, dz) in steps no longer than half the body, sliding along walls
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (R * 0.5)));
    for (let i = 0; i < n; i++) {
      const x = pos.x, z = pos.z; pos.x = Math.min(bound[2] - 10, Math.max(bound[0] + 10, x + dx / n)); pos.z = Math.min(bound[3] - 10, Math.max(bound[1] + 10, z + dz / n));
      if (!solids.push(pos, R, TALL, STEP)) { pos.x = x; pos.z = z; break; } // a corner too tight to enter
      const g = Math.max(heightAt(pos.x, pos.z), solids.floor(pos.x, pos.z, pos.y + STEP)); if (st.ground) { if (g > pos.y || pos.y - g < 0.45) pos.y = g; }
    }
  }
  const wall = (x, y, z) => y < heightAt(x, z) + 0.25 || solids.hit(x, y, z, 0.36);

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  function flyStep(dt) {
    const cp = Math.cos(st.camPitch), dir = new THREE.Vector3(-Math.sin(st.camYaw) * cp, Math.sin(st.camPitch), -Math.cos(st.camYaw) * cp);
    const ahead = st.stick.y + (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const side = st.stick.x + (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    move.copy(dir).multiplyScalar(ahead).addScaledVector(right, side);
    move.y += (keys.has('Space') || keys.has('KeyE') || st.up ? 1 : 0) - (keys.has('KeyC') || keys.has('KeyQ') || st.down ? 1 : 0);
    if (move.lengthSq() > 1) move.normalize(); move.multiplyScalar(st.flySpeed * (st.sprint ? 2.5 : 1) * dt);
    // every move is checked, the lift over rising ground included; a move that would end inside something is not made
    const inside = (x, y, z) => solids.hit(x, y + EYE, z, HULL * 0.8), over = (x, y, z) => { const g = heightAt(x, z); return Math.min(g + CEILING, Math.max(g + 0.5, y)); };
    if (inside(pos.x, pos.y, pos.z)) { // only after arriving somewhere tight: out by the nearest clear way
      out: for (let d = 0.3; d < 12; d += 0.3) for (const [x, y, z] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]]) { const X = pos.x + x * d, Z = pos.z + z * d, Y = over(X, pos.y + y * d, Z); if (!inside(X, Y, Z)) { pos.set(X, Y, Z); break out; } }
    } else {
      const eye = { x: pos.x, y: pos.y + EYE, z: pos.z }; solids.glide(eye, move.x, move.y, move.z, HULL);
      const x = Math.min(bound[2] + 600, Math.max(bound[0] - 600, eye.x)), z = Math.min(bound[3] + 600, Math.max(bound[1] - 600, eye.z)), y = over(x, eye.y - EYE, z);
      if (!inside(x, y, z)) pos.set(x, y, z); else { const up = over(pos.x, eye.y - EYE, pos.z); if (!inside(pos.x, up, pos.z)) pos.y = up; }
    }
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
    move.addScaledVector(fwd, st.stick.y).addScaledVector(right, st.stick.x); if (move.lengthSq() > 1) move.normalize(); // the stick can also be pushed gently
    st.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(st.stick.x, st.stick.y) > 0.98;
    if (st.fly) return flyStep(dt);
    const x0 = pos.x, z0 = pos.z; let dx = 0, dz = 0;
    if (st.who === 'rider') { // momentum: push up to speed, steer, coast to a stop
      const on = move.lengthSq() > 0, top = on ? (st.sprint ? FAST : CRUISE) / (1 + 1.3 * snow.depthAt(pos.x, pos.z) + 1.4 * snow.wet(pos.x, pos.z)) : 0;
      if (on) { const want = Math.atan2(-move.x, -move.z); st.yaw += Math.atan2(Math.sin(want - st.yaw), Math.cos(want - st.yaw)) * Math.min(1, dt * 5); }
      st.roll += Math.max(-(on ? 14 : 7) * dt, Math.min((st.sprint ? 15 : 9) * dt, top - st.roll));
      dx = -Math.sin(st.yaw) * st.roll * dt; dz = -Math.cos(st.yaw) * st.roll * dt;
    } else if (move.lengthSq() > 0) {
      move.multiplyScalar((st.sprint ? SPRINT : WALK) / (1 + 2.6 * snow.depthAt(pos.x, pos.z) + 1.4 * snow.wet(pos.x, pos.z)) * dt);
      dx = move.x; dz = move.z;
      const want = Math.atan2(-move.x, -move.z); // turn toward where it walks
      st.yaw += Math.atan2(Math.sin(want - st.yaw), Math.cos(want - st.yaw)) * Math.min(1, dt * 12);
    }
    travel(dx, dz);
    const land = heightAt(pos.x, pos.z), g = Math.max(land, solids.floor(pos.x, pos.z, pos.y + STEP)), indoors = g > land + 0.05; // indoors: on something built, where no snow lies
    st.vy = Math.max(-40, st.vy - 14 * dt); pos.y += st.vy * dt;
    if (pos.y <= g) { pos.y = g; st.vy = 0; st.ground = true; }
    else if (st.ground && pos.y - g < 0.4 && st.vy <= 0) pos.y = g; // stick to downhill slopes

    const moved = Math.hypot(pos.x - x0, pos.z - z0), depth = indoors ? 0 : snow.depthAt(pos.x, pos.z);
    if (st.who === 'rider') { st.roll = Math.min(st.roll, moved / Math.max(dt, 1e-3) + 0.5); tyres(moved, depth); }
    st.speed += (moved / Math.max(dt, 1e-3) - st.speed) * Math.min(1, dt * 10); sink += (Math.min(depth * 0.8 + (indoors ? 0 : 0.4 * snow.wet(pos.x, pos.z)), 0.40) - sink) * Math.min(1, dt * 6);
    rig.position.set(pos.x, pos.y + depth + 0.012, pos.z); // stands on the snow, paws sunk into it
    rig.rotation.y = st.yaw;
    const dyaw = Math.atan2(Math.sin(st.yaw - lastYaw), Math.cos(st.yaw - lastYaw)) / Math.max(dt, 1e-3); lastYaw = st.yaw;
    (st.who === 'rider' ? rider : cat).update(dt, { moved, speed: st.speed, air: !st.ground && pos.y > g + 0.08, yaw: st.yaw, dyaw, sink: st.ground ? sink : 0, vy: st.vy, going: move.lengthSq() > 0 });
    const lie = indoors ? 0 : heightAt(pos.x - Math.sin(st.yaw) * 0.5, pos.z - Math.cos(st.yaw) * 0.5) - heightAt(pos.x + Math.sin(st.yaw) * 0.5, pos.z + Math.cos(st.yaw) * 0.5);
    rig.rotation.x = Math.atan(lie); // along the slope

    // camera: orbit the pivot, pull in when blocked
    const pivot = new THREE.Vector3(pos.x, pos.y + CAST[st.who].eye + depth, pos.z);
    const dir = new THREE.Vector3(Math.sin(st.camYaw) * Math.cos(st.camPitch), -Math.sin(st.camPitch), Math.cos(st.camYaw) * Math.cos(st.camPitch));
    const want = CAST[st.who].dist * (st.sprint ? 1.12 : 1);
    let free = want;
    for (let t = 0.1; t <= want; t += 0.2) { const p = pivot.clone().addScaledVector(dir, t); if (wall(p.x, p.y - depth, p.z)) { free = Math.max(0.02, t - 0.3); break; } }
    st.camDist = free < st.camDist ? free : st.camDist + (free - st.camDist) * Math.min(1, dt * 3);
    camera.position.copy(pivot).addScaledVector(dir, st.camDist);
    rig.visible = st.camDist > 1.5; // pressed against a wall: don't fill the screen with the back of the character
    camera.lookAt(pivot);
    const fov = (camera.aspect < 1 ? 75 : 55) + (st.who === 'rider' ? Math.min(16, st.speed * 0.5) : st.sprint && moved > 0 ? 5 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  }

  return {
    bound, stand(dt, x, z, yaw, swing) { // hold still at a spot (golf.js runs its own camera); swing: what the club is doing
      pos.set(x, heightAt(x, z), z); st.yaw = yaw; st.speed = st.roll = 0; const depth = snow.depthAt(x, z); rig.visible = true; rig.position.set(x, pos.y + depth + 0.012, z); rig.rotation.set(0, yaw, 0); lastYaw = yaw;
      const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0); st.camYaw -= side * dt * (keys.has('ShiftLeft') ? 0.12 : 0.6);
      if (!swing) return; const who = st.who; if (!golfers[who]) { golfers[who] = who === 'rider' ? createRider('golf') : createGolfer(); rig.add(golfers[who].rig); } // on two feet with a club, whoever you are
      cat.rig.visible = false; if (rider) rider.rig.visible = false; for (const k in golfers) golfers[k].rig.visible = k === who; golfers[who].update(dt, swing);
    },
    rig, pos, state: st, update, setFly, jump, become,
    go(x, z) { // to (x, z), or to the nearest open ground when something stands there
      const land = (a, b) => { const g = heightAt(a, b), on = solids.floor(a, b, g + 1.8), y = [g, on].find(y => y >= g && solids.clear({ x: a, y, z: b }, R, TALL, STEP)); if (y === undefined) return false; pos.set(a, y, b); return true; }; // the ground, or a terrace built over it
      if (!land(x, z)) { pos.set(x, heightAt(x, z), z); solids.push(pos, R, TALL, STEP); let ok = land(pos.x, pos.z); for (let k = 0; k < 8000 && !ok; k++) { const a = k * 2.4, d = 0.8 * Math.sqrt(k); ok = land(x + Math.cos(a) * d, z + Math.sin(a) * d); } }
      st.vy = 0;
    },
    turn(dx, dy) { st.camYaw -= dx; st.camPitch = Math.min(0.9, Math.max(-1.2, st.camPitch - dy)); },
    look(yaw, pitch = st.camPitch) { st.camYaw = yaw; st.camPitch = pitch; },
  };
}
