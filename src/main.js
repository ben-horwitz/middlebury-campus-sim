// main.js: load one baked campus (data/<name>.json, pick it with ?data=<name>; default: middlebury),
// build the world in stages while the HTML loading bar moves, then run the loop.
//
// The world, in drawing terms: sky dome, terrain (one mesh + far plane), building chunks (one draw call per 250 m),
// landmarks, tree cells (one InstancedMesh per prototype per cell), the player. Everything shares the uniforms and
// shader chunks in look.js.
import * as THREE from 'three';
import { makeHeightField, buildTerrain, buildGrass } from './terrain.js';
import { buildWilds, edgeTrees, horizonHeight } from './wilds.js';
import { paintGround, treeMask } from './ground.js';
import { buildLayer, readFields } from './layer.js';
import { buildBuildings } from './buildings.js';
import { placeTrees, paintLitter, buildTrees } from './trees.js';
import { buildSky, buildHorizon } from './sky.js';
import { createShadows } from './shadows.js';
import { createSnow } from './snow.js';
import { U, SEASONS, setSeason, setWeather } from './look.js';
import { createTouch } from './touch.js';
import { Q, TOUCH } from './quality.js';
import { createPlayer } from './player.js';
import { installDebug } from './debug.js';
import { buildShops } from './shops.js';
import { createSigns } from './signs.js';
import { createGolf } from './golf.js';
import { createMap } from './map.js';
import { createLife } from './life.js';
import { buildStructures, buildDecks } from './built.js';
import { lowerGround } from './stadium.js';
import { LANDMARKS, buildLandmarks } from './landmarks/index.js';
import { toPts, inside, area } from './geom.js';

const DEFAULT = 'middlebury';
// where the walk starts, by campus: local metres and yaw (0 = north, PI / 2 = west). Others start at the origin.
const SPAWN = { middlebury: { x: -32, z: -60, yaw: 1.926, pitch: 0.06 } }; // the main quad, looking up the hill to the chapel through a gap in the trees

const $ = id => document.getElementById(id);
const bar = (p, text) => { $('bar').style.transform = `scaleX(${p})`; if (text) $('status').textContent = text; };
const tick = () => new Promise(r => setTimeout(r, 0)); // let the bar paint between build stages
const fail = msg => { $('status').textContent = msg; $('loading').classList.add('error'); throw new Error(msg); };

async function load(name) { // streamed, so the bar moves while the file downloads
  const res = await fetch(`data/${encodeURIComponent(name)}.json`).catch(() => null);
  if (!res || !res.ok) fail(`Could not load data/${name}.json. Run tools/fetch_campus.py first (see README).`);
  const total = +res.headers.get('Content-Length') || 0, reader = res.body.getReader(), parts = [];
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (total) bar(0.4 * got / total);
  }
  return JSON.parse(await new Blob(parts).text());
}

async function main() {
  const canvas = $('view');
  if (!canvas.getContext('webgl2')) fail('This needs WebGL 2. Try a recent Chrome, Firefox or Safari.');
  const name = new URLSearchParams(location.search).get('data') || DEFAULT;
  bar(0.02, `Loading ${name}`);
  const optional = f => fetch(`data/${encodeURIComponent(name)}-${f}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [data, style, horizon, card] = await Promise.all([load(name), optional('style'), optional('horizon'), optional('golf')]);
  if (style) { Object.assign(data, style.ground); data.areas.push(...style.paving || []); } for (const at of data.ponds || []) for (const f of (data.golf?.bunker || []).filter(f => inside([toPts(f.r[0])], ...at))) { data.golf.bunker.splice(data.golf.bunker.indexOf(f), 1); data.areas.push({ k: 'water', rings: f.r }); } // mapped as sand, but there is water in it
  readFields(data);
  for (const e of style?.shores || []) for (const w of data.areas) if (w.k === 'water') w.rings = w.rings.map((r, i) => i && inside([toPts(r)], ...e.at) ? e.ring : r); // islands redrawn from the aerial
  if (style) for (const b of data.buildings) { const { name: _, ...s } = style.buildings[b.id] || {}; b.style = s; if (s.towers) b.towers = s.towers; }
  const credits = [...(data.credits || []), ...(horizon?.credit ? [horizon.credit] : [])];
  for (const c of [...credits, 'Lettering: National Park typeface (SIL Open Font License)', 'Built on the Stanford Simulator campus toolkit and three.js (MIT)']) if (!c.includes('OpenStreetMap')) { const li = document.createElement('li'); li.textContent = c; $('credit-more').firstChild.append(li); } // the OSM credit is always in the HTML
  for (const b of document.querySelectorAll('[data-drop]')) b.addEventListener('click', () => { const el = $(b.dataset.drop); el.hidden = !el.hidden; b.setAttribute('aria-expanded', String(!el.hidden)); });
  addEventListener('pointerdown', e => { for (const b of document.querySelectorAll('[data-drop][aria-expanded=true]')) if (!b.parentElement.contains(e.target)) b.click(); }); // tap anywhere else to close
  if (card?.links && data.golf) { // the golf course's own ground, in more detail
    const [bin, img] = await Promise.all([fetch(`data/${encodeURIComponent(name)}-links.bin`).then(r => r.ok ? r.arrayBuffer() : null), new THREE.ImageLoader().loadAsync(`data/${encodeURIComponent(name)}-links.jpg`)]).catch(() => []);
    if (bin && img) { const L = card.links, q = new Int16Array(bin), h = new Float32Array(L.nx * L.nz); for (let j = 0; j < L.nz; j++) for (let i = 0, t = 0; i < L.nx; i++) h[j * L.nx + i] = (t += q[j * L.nx + i]) / 100; data.links = { ...L, h, img }; }
    for (const p of card.pads || []) data.golf.tee.push({ r: [p] });
  }
  const slow = setTimeout(() => bar(0.6, 'Still building: big campuses take a while'), 12000);

  const renderer = new THREE.WebGLRenderer({ canvas, context: canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance' }) }); // opaque: leaf edges use alpha for coverage only
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pixels));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);

  bar(0.45, 'Buildings'); await tick();
  if (data.stadium) lowerGround(data.terrain); const field = makeHeightField(data.terrain, data.links), { heightAt } = field, box = [field.x0, field.z0, field.x0 + field.W, field.z0 + field.D];
  const buildings = buildBuildings(data, heightAt, new Set(Object.keys(LANDMARKS)), kit => buildStructures(data, heightAt, kit));
  const landmarks = buildLandmarks(buildings.records, heightAt);

  bar(0.6, 'Ground'); await tick();
  await Promise.race([document.fonts.load('750 80px "National Park"'), new Promise(r => setTimeout(r, 2500))]).catch(() => {}); // the shop boards and the football field are lettered with it
  let pts = [];
  const ground = paintGround(data, field, renderer, (...a) => { pts = placeTrees(data, buildings, { blocked: treeMask(data, field) }); paintLitter(pts)(...a); });
  if (data.links) { const t = new THREE.Texture(data.links.img); t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; ground.rough = t; }
  const past = horizon && horizonHeight(horizon), terrain = buildTerrain(field, ground, past), layer = buildLayer(data, field, renderer), grass = buildGrass();

  bar(0.75, 'Growing trees'); await tick();
  const trees = buildTrees(horizon ? [...pts, ...edgeTrees(horizon, box)] : pts, (x, z) => past && (x < box[0] - 3 || x > box[2] + 3 || z < box[1] - 3 || z > box[3] + 3) ? past(x, z) : heightAt(x, z), renderer), sky = buildSky(), far = horizon && buildHorizon(horizon, box);
  const snow = createSnow({ field, ground, heightAt });
  scene.add(sky.mesh, terrain, buildDecks(data), buildings.group, landmarks.group, trees.group, grass, ...snow.group); if (far) scene.add(far, buildWilds(horizon, box));
  for (const [x, z, h, k] of pts) { const y = heightAt(x, z); buildings.solids.addTrunk(x, z, Math.min(0.55, 0.05 + h * 0.016) * (k === 'p' ? 0.9 : 1), y - 1, y + h * 0.5); } // about as thick as they are drawn
  bar(0.9, 'Light'); await tick();

  const shops = buildShops({ shops: style?.shops, heightAt, solids: buildings.solids }); scene.add(shops.group);
  const player = createPlayer({ camera, dom: canvas, heightAt, solids: buildings.solids, snow, bound: box });
  scene.add(player.rig); const touch = createTouch({ dom: canvas, player }); if (TOUCH) document.body.classList.add('touch');
  bar(0.94, 'People arriving'); await tick(); const life = createLife({ data, heightAt, solids: buildings.solids, snow, player }); scene.add(life.group);
  const shadows = createShadows({ renderer, scene, player: player.rig, onPass: trees.forShadow, hide: [life.moving, sky.mesh, terrain, grass, ...snow.group, ...(far ? [far] : [])] });

  // ---- season and weather: the buttons, keys 1 and 2, N for snowfall, ?season=winter in the address
  const SKY = [0, 0.45, 0.92], SAY = ['Let it snow', 'Snow harder', 'Stop the snow']; let level = 0, over = 0, season = '';
  const choose = s => {
    season = s; U.uOvercast.value = over = 0; if (s === 'fall') level = 0; snow.state.fall = SKY[level]; setSeason(s); grass.visible = s === 'fall'; shadows.refresh();
    for (const b of document.querySelectorAll('[data-season]')) b.setAttribute('aria-pressed', String(b.dataset.season === s)); $('snowfall').hidden = s !== 'winter'; $('bowl').hidden = s !== 'winter'; if (s !== 'winter') $('bowl-ask').hidden = true; $('snowfall').textContent = SAY[level];
  };
  const snowfall = () => { if (season !== 'winter') choose('winter'); level = (level + 1) % 3; snow.state.fall = SKY[level]; $('snowfall').textContent = SAY[level]; };
  for (const b of document.querySelectorAll('[data-season]')) b.addEventListener('click', () => { choose(b.dataset.season); canvas.focus(); });
  $('snowfall').addEventListener('click', () => { snowfall(); canvas.focus(); });
  addEventListener('keydown', e => { if (e.repeat || e.ctrlKey || e.metaKey || ski?.on && e.code !== 'KeyN') return; if (e.code === 'Digit1') choose('fall'); if (e.code === 'Digit2') choose('winter'); if (e.code === 'KeyN') snowfall(); });
  const as = who => { player.become(who); for (const b of document.querySelectorAll('[data-as]')) b.setAttribute('aria-pressed', String(b.dataset.as === player.state.who)); };
  for (const b of document.querySelectorAll('[data-as]')) b.addEventListener('click', () => { as(b.dataset.as); canvas.focus(); });
  addEventListener('keydown', e => { if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey) as(player.state.who === 'panther' ? 'rider' : 'panther'); });
  const query = new URLSearchParams(location.search), asked = query.get('season'); as(query.get('as') || 'panther'); choose(asked in SEASONS ? asked : 'winter');

  // ---- the Snow Bowl: a mountain of its own, fetched the first time you go (ski.js)
  let ski = null, going = false;
  const skiing = async () => {
    $('bowl-ask').hidden = true; if (going || ski?.on) return; going = true; const b = $('bowl'), was = b.textContent; b.textContent = 'Driving up';
    try { if (golf.on) golf.stop(); if (!ski) { await tick(); ski = await (await import('./ski.js')).createSki({ name, renderer, camera, player, snow, onLeave: () => { scene.add(...snow.air); shadows.refresh(); canvas.focus(); } }); if (window.toolkit) window.toolkit.ski = ski; } choose('winter'); if (player.state.fly) player.setFly(false); ski.start(); }
    catch (e) { console.error(e); b.textContent = 'Could not load the mountain'; setTimeout(() => { b.textContent = was; }, 4000); going = false; return; }
    b.textContent = was; going = false;
  };
  $('bowl').addEventListener('click', skiing); $('bowl-go').addEventListener('click', skiing); $('bowl-no').addEventListener('click', () => { $('bowl-ask').hidden = true; canvas.focus(); });

  const golf = createGolf({ data, card, scene, camera, dom: canvas, player, heightAt, solids: buildings.solids, trunks: pts, ground, snow, season: () => season, onChange: (on, was) => choose(on ? 'fall' : was) }); // the course opens in fall
  const signs = createSigns({ places: style?.places, player, go: p => { if (p.go === 'golf') golf.start(); else if (p.go === 'ski') skiing(); else { if (player.state.fly) player.setFly(false); player.go(...p.from); player.look(Math.atan2(-(p.at[0] - player.pos.x), -(p.at[1] - player.pos.z)), p.up ?? 0.04); player.state.yaw = player.state.camYaw; player.state.roll = 0; } canvas.focus(); } });
  const map = createMap({ data, field, places: style?.places, shops: shops.placed, player, season: () => season, allowed: () => !golf.on && !ski?.on, onGo: () => { $('bowl-ask').hidden = true; canvas.focus(); } });
  addEventListener('keydown', e => { if (e.code === 'KeyG' && !ski?.on && !e.repeat && !e.ctrlKey && !e.metaKey) golf.on ? golf.stop() : golf.start(); });

  // spawn at the campus's start point (else the origin), or the nearest point to it outside every building (spiral search)
  const start = SPAWN[name] || { x: 0, z: 0, yaw: 0 };
  player.look(start.yaw, start.pitch); player.state.yaw = start.yaw;
  for (let k = 0, a = 0; k < 400; k++, a += 0.7) {
    const r = k * 0.8, x = start.x + Math.cos(a) * r, z = start.z + Math.sin(a) * r;
    if (buildings.solids.clear({ x, y: heightAt(x, z), z }, 0.5, 1.6, 0.55)) { player.go(x, z); break; }
  }

  // place names, at most 4 times a second: the first building in the direction you look (within 150 m), else the
  // smallest named area you are standing in
  const named = data.areas.filter(a => a.name).map(a => ({ name: a.name, rings: a.rings.map(toPts) })).concat(data.stadium ? [{ name: 'Alumni Stadium', rings: [[[-280, 766], [-245.5, 766], [-245.5, 857], [-280, 857]]] }] : []).map(a => ({ ...a, size: Math.abs(area(a.rings[0])) })).sort((a, b) => a.size - b.size);
  const ahead = p => {
    const dx = -Math.sin(player.state.camYaw), dz = -Math.cos(player.state.camYaw);
    for (let d = 1; d < 150; d += 1.5) {
      const x = p.x + dx * d, z = p.z + dz * d, b = buildings.grid.at(x, z).find(b => inside(b.rings, x, z));
      if (b) return b.name || '';
    }
    return '';
  };
  // from the air: the building nearest the point on the ground (or roof) the middle of the screen looks at
  const below = () => {
    const d = camera.getWorldDirection(new THREE.Vector3()), p = camera.position;
    for (let t = 2; t < 700; t += 2) {
      const x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t, b = buildings.grid.at(x, z).find(b => y < b.top && inside(b.rings, x, z));
      if (b) return b.name || '';
      if (y < heightAt(x, z)) return '';
    }
    return '';
  };
  let placeAt = 0;
  const place = t => {
    if (golf.on || t - placeAt < 250) return; placeAt = t;
    const p = player.pos;
    $('place').textContent = (player.state.fly ? below() : ahead(p)) || named.find(a => inside(a.rings, p.x, p.z))?.name || '';
  };

  const resize = () => {
    const w = innerWidth || 1280, h = innerHeight || 800; // a hidden pane can report 0x0
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 200)); resize();

  const focus = new THREE.Vector3(), aim = new THREE.Vector3();
  const frame = dt => {
    if (ski?.on) { snow.update(dt, player.pos, camera, renderer.domElement.height, false); const sky = snow.state.sky; if (Math.abs(sky - over) > 0.004) { over = sky; setWeather(over); } ski.frame(dt); return; }
    U.uTime.value += dt; if (golf.on) golf.update(dt); else { if (!map.on) player.update(dt); signs.update(performance.now()); map.update(performance.now()); } touch.update();
    const fc = window.toolkit?.freeCam; // debug: a free camera { pos: [x, y, z], at: [x, y, z] }
    if (fc) { camera.position.set(...fc.pos); camera.lookAt(...fc.at); }
    camera.updateMatrixWorld(); sky.update(camera.position); life.update(dt, camera);
    const walking = !player.state.fly && !fc, want = snow.state.sky; snow.update(dt, player.pos, camera, renderer.domElement.height, !player.state.fly);
    if (Math.abs(want - over) > 0.004) { over = want; setWeather(over); }
    // shadows follow you; from the air, the ground you are looking at
    if (walking) focus.copy(player.pos); else { camera.getWorldDirection(aim); const t = aim.y < -0.05 ? Math.min(160, (camera.position.y - heightAt(camera.position.x, camera.position.z)) / -aim.y) : 60; focus.copy(camera.position).addScaledVector(aim, t); focus.y = heightAt(focus.x, focus.z); }
    layer.follow(camera, heightAt(camera.position.x, camera.position.z)); shadows.update(focus, player.rig.visible); trees.select(camera);
    place(performance.now());
    renderer.render(scene, camera);
  };
  const info = { name, buildings: buildings.stats, landmarks: landmarks.stats, trees: trees.stats, life: life.stats };
  installDebug({ renderer, frame, player, heightAt, info, camera, records: buildings.records, solids: buildings.solids, trunks: pts, snow, choose, snowfall, golf, map, ground, life, shops: shops.placed });
  console.info('toolkit: built', info);

  // keep it smooth: if frames run long for a while, draw fewer pixels; if there is room, draw more
  let last = performance.now(), slowFor = 0, ratio = renderer.getPixelRatio(); const best = ratio;
  renderer.setAnimationLoop(t => {
    const ms = t - last; last = t; frame(Math.min(0.1, ms / 1000)); if (ms > 400) return;
    slowFor += ms > 27 ? 1 : ms < 18 ? -0.25 : 0; slowFor = Math.max(-300, slowFor);
    if (slowFor > 45 && ratio > 0.55) { ratio = Math.max(0.55, ratio * 0.84); renderer.setPixelRatio(ratio); slowFor = 0; } else if (slowFor <= -300 && ratio < best) { ratio = Math.min(best, ratio * 1.1); renderer.setPixelRatio(ratio); slowFor = 0; }
  });
  clearTimeout(slow);
  bar(1, '');
  $('loading').classList.add('done');
  if (season === 'winter') setTimeout(() => { if (season === 'winter' && !golf.on && !ski?.on && !map.on) $('bowl-ask').hidden = false; }, 5000);
}

main().catch(e => { console.error(e); if (!$('loading').classList.contains('error')) fail(`Something went wrong: ${e.message}`); });
