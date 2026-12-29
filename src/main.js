// main.js: load one baked campus (data/<name>.json, pick it with ?data=<name>; default: middlebury),
// build the world in stages while the HTML loading bar moves, then run the loop.
//
// The world, in drawing terms: sky dome, terrain (one mesh + far plane), building chunks (one draw call per 250 m),
// landmarks, tree cells (one InstancedMesh per prototype per cell), the player. Everything shares the uniforms and
// shader chunks in look.js.
import * as THREE from 'three';
import { makeHeightField, buildTerrain } from './terrain.js';
import { paintGround } from './ground.js';
import { buildBuildings } from './buildings.js';
import { buildTrees } from './trees.js';
import { buildSky } from './sky.js';
import { createPlayer } from './player.js';
import { installDebug } from './debug.js';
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
  const data = await load(name);
  const style = await fetch(`data/${encodeURIComponent(name)}-style.json`).then(r => (r.ok ? r.json() : null)).catch(() => null); // optional
  if (style) data.fields = style.fields;
  if (style) for (const b of data.buildings) { const { name: _, ...s } = style.buildings[b.id] || {}; b.style = s; if (s.towers) b.towers = s.towers; }
  const credits = data.credits || [];
  $('credit-more').textContent = credits.filter(c => !c.includes('OpenStreetMap')).map(c => ` · ${c}`).join(''); // the OSM credit is always in the HTML
  const slow = setTimeout(() => bar(0.6, 'Still building: big campuses take a while'), 12000);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);

  bar(0.45, 'Terrain and ground'); await tick();
  const field = makeHeightField(data.terrain), { heightAt } = field;
  const ground = paintGround(data, field, renderer);
  scene.add(buildTerrain(field, ground.texture));

  bar(0.6, 'Buildings'); await tick();
  const buildings = buildBuildings(data, heightAt, new Set(Object.keys(LANDMARKS)));
  const landmarks = buildLandmarks(buildings.records, heightAt);
  scene.add(buildings.group, landmarks.group);

  bar(0.8, 'Trees and sky'); await tick();
  const trees = buildTrees(data, heightAt, buildings, ground);
  const sky = buildSky();
  scene.add(trees.group, sky.mesh);

  const player = createPlayer({ camera, dom: canvas, heightAt, buildings });
  scene.add(player.rig);
  // spawn at the campus's start point (else the origin), or the nearest point to it outside every building (spiral search)
  const start = SPAWN[name] || { x: 0, z: 0, yaw: 0 };
  player.look(start.yaw, start.pitch);
  for (let k = 0, a = 0; k < 400; k++, a += 0.7) {
    const r = k * 0.8, x = start.x + Math.cos(a) * r, z = start.z + Math.sin(a) * r;
    if (!buildings.grid.at(x, z).some(b => inside(b.rings, x, z))) { player.go(x, z); break; }
  }

  // place names, at most 4 times a second: the first building in the direction you look (within 150 m), else the
  // smallest named area you are standing in
  const named = data.areas.filter(a => a.name).map(a => ({ name: a.name, rings: a.rings.map(toPts) })).map(a => ({ ...a, size: Math.abs(area(a.rings[0])) })).sort((a, b) => a.size - b.size);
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
    if (t - placeAt < 250) return; placeAt = t;
    const p = player.pos;
    $('place').textContent = (player.state.fly ? below() : ahead(p)) || named.find(a => inside(a.rings, p.x, p.z))?.name || '';
  };

  const resize = () => {
    const w = innerWidth || 1280, h = innerHeight || 800; // a hidden pane can report 0x0
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize); resize();

  const frame = dt => {
    player.update(dt);
    const fc = window.toolkit?.freeCam; // debug: a free camera { pos: [x, y, z], at: [x, y, z] }
    if (fc) { camera.position.set(...fc.pos); camera.lookAt(...fc.at); }
    sky.update(camera.position); trees.update(camera.position);
    place(performance.now());
    renderer.render(scene, camera);
  };
  const info = { name, buildings: buildings.stats, landmarks: landmarks.stats, trees: trees.stats };
  installDebug({ renderer, frame, player, heightAt, info });
  console.info('toolkit: built', info);

  let last = performance.now();
  renderer.setAnimationLoop(t => { frame(Math.min(0.1, (t - last) / 1000)); last = t; });
  clearTimeout(slow);
  bar(1, '');
  $('loading').classList.add('done');
}

main().catch(e => { console.error(e); if (!$('loading').classList.contains('error')) fail(`Something went wrong: ${e.message}`); });
