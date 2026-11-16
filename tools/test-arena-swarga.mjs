// Headless checks for public/js/arena-swarga.js (Swarga Lok, round 4: the realm at about 2.3 times its old floor, its
// destructible props and its flames): node tools/test-arena-swarga.mjs [--quick]
// Same contract as tools/test-arena.mjs (docs/ROUND4.md sections 1, 6, 7, 8), this arena's own layout checks, and bot
// matches on it (tools/sim.mjs is reused by redirecting its arena.js import to arena-swarga.js; sim.mjs is untouched).
import './stubs.mjs';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { createArena } from '../public/js/arena-swarga.js';
import { HP } from '../public/js/destruct.js';
import { moveBody, raycast } from '../public/js/physics.js';
import { assertSpawns } from './spawn-check.mjs';

const QUICK = process.argv.includes('--quick');
const t0 = Date.now();
const scene = new THREE.Scene();
const a = createArena(scene, null);
const buildMs = Date.now() - t0;
console.log(`built in ${buildMs} ms`);
const C = a.colliders, D = a.destruct;
const fin = (...v) => v.every(Number.isFinite);
const propCols = new Set(); for (const p of D.list) for (const c of p.cols) propCols.add(c);
const SC = C.filter((c) => !propCols.has(c));      // the static colliders

// ---------- API shape (docs/CONTRACT.md 'arena.js', docs/ROUND4.md sections 1, 6, 7) ----------
assert.ok(Array.isArray(C) && C.length > 0, 'colliders');
for (const c of C) assert.ok(fin(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1) && c.x0 < c.x1 && c.y0 < c.y1 && c.z0 < c.z1, 'collider box ' + JSON.stringify(c));
assert.equal(a.spawns.length, 12, '12 spawns');
for (const s of a.spawns) assert.ok(fin(s.x, s.y, s.z, s.yaw), 'spawn fields');
const B = a.bounds;
assert.ok(fin(B.x0, B.x1, B.z0, B.z1) && B.x0 < B.x1 && B.z0 < B.z1 && Math.max(-B.x0, B.x1, -B.z0, B.z1) <= 48 && Math.min(-B.x0, B.x1, -B.z0, B.z1) >= 44, 'bounds about +-46');
assert.equal(a.killY, -12, 'killY');
for (const k of ['water', 'lava', 'ice']) assert.ok(Array.isArray(a[k]), k + ' is always an array');
assert.ok(a.water.length > 0);
for (const k of ['water', 'lava', 'ice']) for (const w of a[k]) assert.ok(fin(w.x0, w.x1, w.z0, w.z1, w.y) && w.x0 < w.x1 && w.z0 < w.z1, k + ' rect');
assert.ok(Array.isArray(a.braziers) && a.braziers.length > 0);
for (const b of a.braziers) assert.ok(fin(b.x, b.y, b.z, b.r) && b.r > 0, 'brazier');
assert.equal(a.bannerSpots.length, 8, '8 banner spots');
for (const s of a.bannerSpots) assert.ok(fin(s.x, s.y, s.z, s.yaw) && s.w === 1.6 && s.h === 2.6, 'banner spot');
for (const k of ['groundAt', 'update', 'follow', 'resetBreakables', 'inWater']) assert.equal(typeof a[k], 'function', k);
assert.ok(a.group && a.group.isObject3D && a.group.parent === scene, 'group in the scene');
assert.ok(a.hemi && a.hemi.isHemisphereLight, 'hemi');
assert.ok(Array.isArray(a.lastFollow) && a.lastFollow.length === 2, 'lastFollow (quality.js re-snaps the sun from it)');
assert.ok(a.sun && a.sun.isDirectionalLight && a.sun.castShadow && a.sun.shadow.mapSize.x === 2048 && a.sun.target.parent, 'sun, its target in the scene');
{ const cam = a.sun.shadow.camera; assert.ok(cam.right - cam.left >= 48 && cam.top - cam.bottom >= 48, 'shadow box ~50 m'); }
a.follow(10, -5); assert.ok(Math.abs(a.sun.target.position.x - 10) < 0.5 && Math.abs(a.sun.target.position.z + 5) < 0.5, 'follow moves the shadow box'); a.follow(0, 0);
// follow snaps to whole texels of the box and map the sun has NOW (quality.js resizes both per tier)
{
  const s = a.sun, cam = s.shadow.camera, keep = [cam.left, cam.right, cam.top, cam.bottom, s.shadow.mapSize.x];
  for (const [half, map] of [[25, 2048], [35, 4096]]) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half }); s.shadow.mapSize.set(map, map);
    const t = half * 2 / map, d = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
    for (let k = 0; k < 30; k++) {
      a.follow(-40 + 80 * ((k * 0.618) % 1), -40 + 80 * ((k * 0.414 + 0.2) % 1));
      d.subVectors(s.position, s.target.position).normalize(); ax.set(0, 1, 0).cross(d).normalize(); ay.crossVectors(d, ax);
      const u = s.target.position.dot(ax) / t, v = s.target.position.dot(ay) / t;
      assert.ok(Math.abs(u - Math.round(u)) < 1e-3 && Math.abs(v - Math.round(v)) < 1e-3, `follow snaps to ${t.toFixed(4)} m texels (${u}, ${v})`);
    }
  }
  Object.assign(cam, { left: keep[0], right: keep[1], top: keep[2], bottom: keep[3] }); s.shadow.mapSize.set(keep[4], keep[4]); a.follow(0, 0);
}
assert.ok(scene.fog && scene.fog.color, 'fog');
// the pool mirror hook quality.js uses: meshes, y, a box round the water, uniforms with tRefl / uReflMat / uRefl
{
  const m = a.mirror; assert.ok(m && m.meshes.length && Number.isFinite(m.y) && m.box && m.box.isBox3, 'mirror');
  for (const u of m.uniforms) assert.ok(u.tRefl && u.uReflMat && u.uReflMat.value.isMatrix4 && u.uRefl, 'mirror uniforms');
  for (const w of a.water) assert.ok(m.box.containsPoint(new THREE.Vector3(w.x0, m.y, w.z0)) && m.box.containsPoint(new THREE.Vector3(w.x1, m.y, w.z1)), 'mirror box covers every pool');
  for (const mesh of m.meshes) assert.ok(/uRefl > \.001\) .*mix\(rc, texture2D\(tRefl/.test(mesh.material.fragmentShader), 'water mixes the mirror by uRefl (0..1 blend), not a switch at .5');
}
let points = 0, dirs = 0, hemis = 0, shadowPoints = 0;
scene.traverse((o) => { if (o.isPointLight) { points++; if (o.castShadow) shadowPoints++; } if (o.isDirectionalLight) dirs++; if (o.isHemisphereLight) hemis++; });
assert.ok(points <= 8 && shadowPoints === 0 && dirs === 1 && hemis === 1, `lights: ${points} point, ${dirs} dir, ${hemis} hemi`);
for (const w of a.water) { const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2; assert.ok(a.inWater(x, z, w.y) && !a.inWater(x, z, 1.5), 'inWater pool'); assert.ok(a.groundAt(x, z, 1) < 0 && a.groundAt(x, z, 1) > -0.45, 'pool bed is shallow'); }
assert.ok(!a.inWater(0, 12, 0), 'dry floor is not water');
for (const b of a.braziers) { const g = a.groundAt(b.x, b.z, b.y); assert.ok(g > b.y - 1.2 && g < b.y, 'brazier flame sits on its urn'); }
console.log(`api shape ok (${points} point lights)`);
assertSpawns(a);   // no spawn faces a wall: tools/spawn-check.mjs

// ---------- destructible props (docs/ROUND4.md section 6) ----------
{
  const L = D.list, kinds = new Set(L.map((p) => p.kind));
  assert.equal(a.breakables, L, 'arena.breakables is destruct.list');
  assert.ok(L.length >= 40, `>= 40 props (${L.length})`);
  assert.ok(kinds.size >= 6, `>= 6 kinds (${[...kinds]})`);
  assert.ok(L.filter((p) => p.topple).length >= 8, '>= 8 topple');
  assert.ok(L.filter((p) => p.kind === 'tree').length >= 6, '>= 6 trees');
  assert.ok(L.filter((p) => p.kind === 'tree').every((p) => p.burns), 'trees burn');
  for (const p of L) {
    assert.ok(fin(p.x, p.y, p.z, p.r, p.h, p.hp) && typeof p.hit === 'function' && p.broken === false && p.cols.length >= 1, 'prop ' + p.kind);
    if (p.kind !== 'custom') assert.equal(p.maxHp, HP[p.kind], 'health from the game data: ' + p.kind);
    assert.ok(p.x > B.x0 && p.x < B.x1 && p.z > B.z0 && p.z < B.z1, 'prop in bounds');
    assert.ok(Math.abs(a.groundAt(p.x, p.z, p.y + 0.01) - p.y) < 0.02, `${p.kind} ${p.id} stands on the floor (${a.groundAt(p.x, p.z, p.y + 0.01)} vs ${p.y})`);
    // nothing of the old static build left where a prop stands: no static collider inside its body
    for (const c of SC) {
      if (c.y1 <= p.y + 0.3 || c.y0 >= p.y + p.h - 0.2) continue;
      const r = Math.min(p.r, 0.4); assert.ok(c.x1 <= p.x - r || c.x0 >= p.x + r || c.z1 <= p.z - r || c.z0 >= p.z + r, `static collider inside ${p.kind} ${p.id} at (${p.x}, ${p.z}): ${JSON.stringify(c)}`);
    }
  }
  // a blow at every stage; the colliders go at collapse and come back with reset; fire takes a tree
  const pil = L.find((p) => p.kind === 'pillar'), n0 = C.filter((c) => c.off).length;
  assert.equal(D.hit(pil.id, pil.maxHp * 0.36, { x: pil.x - 1, y: pil.y + 1, z: pil.z, dx: 1, dy: 0, dz: 0, el: 'wind' }), 1, 'stage 1 at 64%');
  assert.equal(D.hit(pil.id, pil.maxHp * 0.36, { x: pil.x - 1, y: pil.y + 1, z: pil.z, dx: 1, dy: 0, dz: 0, el: 'wind' }), 2, 'stage 2 at 28%');
  assert.equal(D.hit(pil.id, pil.maxHp, { x: pil.x - 1, y: pil.y + 1, z: pil.z, dx: 1, dy: 0, dz: 0, el: 'wind' }), 3, 'collapse');
  assert.ok(pil.broken && C.filter((c) => c.off).length > n0, 'a broken prop turns its colliders off');
  const tr = L.find((p) => p.kind === 'tree'); D.hit(tr.id, 10, { x: tr.x - 1, y: tr.y + 1, z: tr.z, dx: 1, dy: 0, dz: 0, el: 'fire' }); D.ignite(tr.id, 4);
  const lamp = L.find((p) => p.kind === 'lamp'), lf = a.flames.find((f) => f.prop === lamp);
  assert.ok(lf, 'each lamp stand carries a flame in arena.flames');
  D.hit(lamp.id, lamp.maxHp * 2, { x: lamp.x - 1, y: lamp.y + 1, z: lamp.z, dx: 1, dy: 0, dz: 0, el: 'earth' });
  for (let f = 0; f < 120; f++) a.update(1 / 60, 1 + f / 60, []);
  assert.ok(tr.burning > 0 || tr.charred, 'fire takes a tree');
  assert.equal(lf._k, 0, 'a broken lamp stand puts out its flame');
  assert.ok(D.stats().bodies > 0, 'collapse makes debris bodies');
  a.resetBreakables(); a.update(1 / 60, 3, []);
  assert.equal(C.filter((c) => c.off).length, n0, 'reset brings the colliders back');
  assert.ok(L.every((p) => !p.broken && p.hp === p.maxHp) && lf._k === 1 && D.stats().bodies === 0, 'reset makes everything whole');
  console.log(`props ok: ${L.length} props, ${kinds.size} kinds (${[...kinds].join(', ')}), ${L.filter((p) => p.topple).length} topple, ${L.filter((p) => p.kind === 'tree').length} trees`);
}

// ---------- flames (docs/ROUND4.md section 7) ----------
{
  const FL = a.flames, real = FL.filter((f) => f.kind !== 'diya');
  assert.ok(Array.isArray(FL) && real.length >= 10, `>= 10 real fires (${real.length})`);
  for (const f of FL) assert.ok(fin(f.x, f.y, f.z, f.r, f.k) && ['diya', 'torch', 'brazier', 'pyre'].includes(f.kind) && f.k >= 0 && f.k <= 1.5, 'flame record ' + JSON.stringify({ x: f.x, kind: f.kind }));
  for (const b of a.braziers) assert.ok(FL.some((f) => f.kind === 'brazier' && Math.hypot(f.x - b.x, f.z - b.z) < 0.01), 'every brazier burns in arena.flames');
  // the game's strength reaches the drawing (wrath changes k; the arena draws it)
  const f = real[0]; f.k = 1.4; f.lx = 0.3; a.update(1 / 60, 4, []); assert.ok(f._k === 1.4 && f._lx === 0.3, 'k and lean are drawn');
  f.k = 1; f.lx = 0; a.update(1 / 60, 4.1, []);
  let old = 0; scene.traverse((o) => { if (o.isInstancedMesh && o.material.isShaderMaterial && /vH = p\.y \/ \.08/.test(o.material.vertexShader || '')) old++; if (o.isMesh && o.geometry.attributes.aSeed && /licking flame|fbm\(vec2\(vUv\.x \* 3\./.test(o.material.fragmentShader || '')) old++; });
  assert.equal(old, 0, 'no own flame shader or flame cards left');
  const flameMeshes = []; scene.traverse((o) => { if (o.name === 'flames' || o.name === 'embers') flameMeshes.push(o); });
  assert.equal(flameMeshes.length, 2, 'one flames.js manager (two draws)');
  console.log(`flames ok: ${FL.length} records (${real.length} real fires, ${FL.length - real.length} diya clusters)`);
}

// ---------- determinism: two builds agree; update depends on (dt, time) only ----------
{
  const s2 = new THREE.Scene(), a2 = createArena(s2, null);
  assert.equal(a2.colliders.length, C.length, 'same collider count');
  assert.deepEqual(a2.colliders.map((c) => [c.x0, c.x1, c.y0, c.y1, c.z0, c.z1]), C.map((c) => [c.x0, c.x1, c.y0, c.y1, c.z0, c.z1]), 'same colliders');
  assert.deepEqual(a2.spawns, a.spawns, 'same spawns');
  assert.deepEqual(a2.breakables.map((b) => [b.kind, b.x, b.y, b.z, b.hp]), a.breakables.map((b) => [b.kind, b.x, b.y, b.z, b.hp]), 'same props');
  const s3 = new THREE.Scene(), a3 = createArena(s3, null);
  a2.now = () => 7; a3.now = () => 7;
  for (const q of [a2, a3]) { q.destruct.hit(3, 999, { x: 0, y: 1, z: 0, dx: 1, dy: 0, dz: 0, el: 'earth' }); for (let f = 0; f < 90; f++) q.update(1 / 60, 2 + f / 60, []); }
  assert.deepEqual(a2.destruct.state(), a3.destruct.state(), 'same prop state');
  const bodies = (q) => q.destruct.bodies.map((b) => [b.x, b.y, b.z].map((v) => Math.round(v * 1e4)));
  assert.deepEqual(bodies(a2), bodies(a3), 'same debris after the same updates');
  console.log('determinism ok');
}

// ---------- groundAt agrees with the colliders (a ray straight down), everywhere inside the bounds ----------
{
  let n = 0;
  for (let i = 0; i < 8000; i++) {
    const x = B.x0 + 0.01 + (B.x1 - B.x0 - 0.02) * ((i * 0.618034) % 1), z = B.z0 + 0.01 + (B.z1 - B.z0 - 0.02) * ((i * 0.41421 + 0.3) % 1);
    const g = a.groundAt(x, z, 50), h = raycast(C, x, 50, z, 0, -1, 0, 200);
    const want = h ? 50 - h.dist : -Infinity;
    if (want === -Infinity || g === -Infinity) assert.equal(g, want, `groundAt(${x}, ${z})`); else assert.ok(Math.abs(g - want) < 1e-6, `groundAt(${x},${z}) ${g} vs ray ${want}`);
    n++;
  }
  assert.ok(Math.abs(a.groundAt(0, -26, 50) - 2.5) < 1e-6 && a.groundAt(0, -26, 2) < 2.5, 'fromY: the terrace is 2.5, below it nothing');
  assert.ok(Math.abs(a.groundAt(-27.5, 1.5, 1)) < 1e-6, 'island floor at 0');
  console.log('groundAt ok:', n, 'samples');
}

// ---------- no holes: every point of the walkable floors has solid ground under it ----------
// (the layout: court, terrace, the two forecourt wings, Nandana, the Rangashala, the Gandharva and Pearl terraces, the quay)
const SOLID = [['court', -19.9, 19.9, -20.9, 17.9, 0], ['terrace', -15.9, 15.9, -30.9, -21.1, 2.5], ['east wing', 16.1, 41.9, -30.9, -21.1, 2.5], ['east wing back', 12.1, 41.9, -41.9, -31, 2.5],
  ['west wing', -41.9, -16.1, -30.9, -21.1, 2.5], ['west wing back', -41.9, -12.1, -41.9, -31, 2.5], ['Nandana', 24.1, 44.9, -20.9, 26.9, 0], ['Rangashala', -14.9, 14.9, 23.1, 38.9, 1.5],
  ['Gandharva terrace', -43.9, -25.1, 10.1, 33.9, 2.5], ['Pearl terrace', 19.1, 43.9, 30.1, 44.9, 1.5], ['cloud quay', -44.9, -36.1, -17.9, 7.9, 1.5]];
{
  let area = 0;
  for (const [name, x0, x1, z0, z1, y] of SOLID) {
    area += (x1 - x0) * (z1 - z0);
    for (let x = x0; x <= x1; x += 0.37) for (let z = z0; z <= z1; z += 0.37) {
      if (a.water.some((w) => x > w.x0 - 0.01 && x < w.x1 + 0.01 && z > w.z0 - 0.01 && z < w.z1 + 0.01)) continue;
      const g = a.groundAt(x, z, y + 0.01);
      assert.ok(g > y - 0.3, `${name}: hole at (${x.toFixed(2)}, ${z.toFixed(2)}): ground ${g} under a ${y} floor`);
    }
  }
  for (let k = 0; k < 400; k++) { const r = Math.sqrt(k / 400) * 4.1, t = k * 2.39996; assert.ok(a.groundAt(-29.5 + Math.cos(t) * r, Math.sin(t) * r, 0.01) > -0.01, 'island disc solid'); }
  console.log(`no holes in ${SOLID.length} floors (${Math.round(area)} m2 by rectangle)`);
}

// ---------- every static collider has drawn geometry at it (props draw their own) ----------
{
  scene.updateMatrixWorld(true);
  const boxes = [];
  scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.material && !o.material.isShaderMaterial && o.geometry && o.visible) { o.geometry.computeBoundingBox(); boxes.push(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  scene.traverse((o) => { if (o.isInstancedMesh && !o.material.isShaderMaterial) { o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox, m = new THREE.Matrix4(); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); if (m.elements[0] === 0 && m.elements[5] === 0) continue; boxes.push(bb.clone().applyMatrix4(m)); } } });
  let bad = 0, worst = null;
  for (const c of SC) {
    const p = new THREE.Vector3((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2);
    if (!boxes.some((bb) => bb.distanceToPoint(p) < 0.5)) { bad++; worst = c; }
  }
  assert.equal(bad, 0, `${bad} collider(s) with nothing drawn near their centre, e.g. ${JSON.stringify(worst)}`);
  console.log('every static collider has drawn geometry at it');
}

// ---------- spawns: 12 round a ring, facing the centre, clear floor, 9 m or more apart ----------
{
  const ang = a.spawns.map((s) => Math.atan2(s.z, s.x));
  let turn = 0; for (let i = 0; i < 12; i++) { let d = ang[(i + 1) % 12] - ang[i]; while (d <= -Math.PI) d += Math.PI * 2; while (d > Math.PI) d -= Math.PI * 2; assert.ok(d > 0.15, `spawn ${i + 1} follows spawn ${i} round the ring`); turn += d; }
  assert.ok(Math.abs(turn - Math.PI * 2) < 1e-6, 'the ring closes once round the centre');
  a.spawns.forEach((s, i) => {
    assert.ok(s.x > B.x0 && s.x < B.x1 && s.z > B.z0 && s.z < B.z1, `spawn ${i} in bounds`);
    const top = a.groundAt(s.x, s.z, s.y + 0.5);
    assert.ok(Math.abs(top - s.y) <= 0.01, `spawn ${i} stands on a collider top (${top} vs ${s.y})`);
    for (const c of C) {
      if (c.y1 <= s.y + 0.42 || c.y0 >= s.y + 1.8) continue;
      const dx = Math.max(c.x0 - s.x, 0, s.x - c.x1), dz = Math.max(c.z0 - s.z, 0, s.z - c.z1);
      assert.ok(Math.hypot(dx, dz) >= 1, `spawn ${i} has 1 m of clear floor (collider ${JSON.stringify(c)})`);
    }
    for (let k = 0; k < 16; k++) { const t = k / 16 * Math.PI * 2; assert.ok(Math.abs(a.groundAt(s.x + Math.cos(t) * 2.5, s.z + Math.sin(t) * 2.5, s.y + 0.5) - s.y) < 0.45, `spawn ${i}: floor all round`); }
    for (const w of a.water) assert.ok(s.x < w.x0 - 1 || s.x > w.x1 + 1 || s.z < w.z0 - 1 || s.z > w.z1 + 1, `spawn ${i} not in a pool`);
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), d = Math.hypot(s.x, s.z);
    assert.ok((-s.x * fx - s.z * fz) / d > 0.7, `spawn ${i} faces the centre (within 45 degrees: some turn off a wall, see spawn-check.mjs)`);
    const nx = a.spawns[(i + 1) % 12]; assert.ok(Math.hypot(s.x - nx.x, s.z - nx.z) >= 9, `spawn ${i} is 9 m or more from the next`);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(s.x - a.spawns[j].x, s.z - a.spawns[j].z) >= 9, `spawns ${i} and ${j} spread out`);
  });
  const even = a.spawns.filter((_, i) => i % 2 === 0); let minE = Infinity;
  for (let i = 0; i < 6; i++) for (let j = 0; j < i; j++) minE = Math.min(minE, Math.hypot(even[i].x - even[j].x, even[i].z - even[j].z));
  assert.ok(minE >= 20, `six fighters start far apart (closest even spawns ${minE.toFixed(1)} m)`);
  console.log(`spawns ok: 12 round the ring, the six first ones at least ${minE.toFixed(0)} m apart`);
}

// ---------- colliders: count and extent ----------
assert.ok(C.length < 800, `collider count ${C.length} < 800`);
for (const c of C) assert.ok(c.x0 >= B.x0 - 9 && c.x1 <= B.x1 + 9 && c.z0 >= B.z0 - 9 && c.z1 <= B.z1 + 9, 'collider outside bounds + 9: ' + JSON.stringify(c));
console.log(`colliders ok: ${C.length} (${SC.length} static, ${C.length - SC.length} on props)`);

// ---------- flood fill with moveBody-sized bodies (cells 0.5 m; real step 0.42; drops count, falls below killY do not) ----------
const G = 0.5, GX0 = -48, GN = 192;
const near = new Map();
function local(i, j) {
  const k = i * GN + j; let l = near.get(k); if (l) return l;
  const x = GX0 + (i + 0.5) * G, z = GX0 + (j + 0.5) * G; l = [];
  for (const c of C) if (c.x0 < x + 1.5 && c.x1 > x - 1.5 && c.z0 < z + 1.5 && c.z1 > z - 1.5) l.push(c);
  near.set(k, l); return l;
}
const body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
const DT = 1 / 60;
function stepTo(i, j, y, di, dj) {
  const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) return null;
  const tx = GX0 + (ni + 0.5) * G, tz = GX0 + (nj + 0.5) * G;
  Object.assign(body, { x: GX0 + (i + 0.5) * G, y, z: GX0 + (j + 0.5) * G, vx: 0, vy: 0, vz: 0 });
  const cols = local(ni, nj);
  for (let s = 0; s < 12; s++) {
    body.vx = di * 4; body.vz = dj * 4; body.vy = Math.min(body.vy, 0);
    moveBody(body, cols, DT);
    if ((di && (tx - body.x) * di <= 0.001) || (dj && (tz - body.z) * dj <= 0.001)) break;
  }
  if (Math.abs(body.x - tx) > 0.08 || Math.abs(body.z - tz) > 0.08) return null;
  body.vx = body.vz = 0; body.x = tx; body.z = tz;
  for (let s = 0; s < 150 && !(body.onGround && body.vy === 0 && s > 0); s++) { moveBody(body, cols, DT); if (body.y < a.killY) return null; }
  if (!body.onGround || Math.abs(body.x - tx) > 0.05 || Math.abs(body.z - tz) > 0.05) return null;
  return [ni, nj, Math.round(body.y * 100) / 100];
}
const edges = new Map();
const key = (i, j, y) => `${i},${j},${y}`;
function neighbours(i, j, y) {
  const k = key(i, j, y); let e = edges.get(k); if (e) return e;
  e = []; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = stepTo(i, j, y, di, dj); if (n) e.push(n); }
  edges.set(k, e); return e;
}
const cellOf = (x, z) => [Math.floor((x - GX0) / G), Math.floor((z - GX0) / G)];
function settleAt(x, z, y) { const [i, j] = cellOf(x, z); Object.assign(body, { x: GX0 + (i + 0.5) * G, y: y + 0.05, z: GX0 + (j + 0.5) * G, vx: 0, vy: 0, vz: 0 }); for (let s = 0; s < 60; s++) moveBody(body, C, DT); return [i, j, Math.round(body.y * 100) / 100]; }
function flood(start) {
  const seen = new Set([key(...start)]), q = [start], out = [];
  while (q.length) { const n = q.pop(); out.push(n); for (const m of neighbours(...n)) { const k = key(...m); if (!seen.has(k)) { seen.add(k); q.push(m); } } }
  return { seen, out };
}
{
  const ft = Date.now();
  const starts = a.spawns.map((s) => settleAt(s.x, s.z, s.y));
  const A = flood(starts[0]);
  for (let i = 1; i < 12; i++) assert.ok(A.seen.has(key(...starts[i])), `spawn 0 reaches spawn ${i}`);
  const xz = (n) => [GX0 + (n[0] + 0.5) * G, GX0 + (n[1] + 0.5) * G];
  const at = (y, f) => A.out.find((n) => { const [x, z] = xz(n); return Math.abs(n[2] - y) < 0.01 && f(x, z); });
  const places = [
    ['the centre by the statue', at(0, (x, z) => Math.hypot(x, z - 7.5) < 1.5)], ['the terrace by the stairs', at(2.5, (x, z) => z < -22.5 && z > -29 && Math.abs(x) < 10)],
    ['the wish-tree platform', at(1, (x, z) => Math.hypot(x - 14, z + 9.5) < 3)], ['the island over the rainbow bridge', at(0, (x, z) => Math.hypot(x + 29.5, z) < 3.5 && x < -26.5)],
    ['inside a pavilion', at(0.25, (x, z) => Math.hypot(x + 14, z - 13) < 1)], ['Nandana by the upper pool', at(0, (x, z) => x > 36 && x < 40 && z > -3 && z < 1)],
    ['the east wing cloister', at(2.5, (x, z) => x > 28 && x < 33 && z > -38.5 && z < -37.8)], ['the west wing cloister', at(2.5, (x, z) => x < -28 && x > -33 && z > -38.5 && z < -37.8)],
    ['the dancers\' dais on the Rangashala', at(1.75, (x, z) => Math.hypot(x, z - 31) < 1.5)], ['the Gandharva terrace', at(2.5, (x, z) => x < -38 && z > 18 && z < 24)],
    ['the Pearl terrace mandapa', at(1.5, (x, z) => Math.hypot(x - 32, z - 38.5) < 3 && Math.hypot(x - 32, z - 38.5) > 1)], ['the cloud quay', at(1.5, (x, z) => x < -39 && Math.abs(z + 14) < 2)],
  ];
  for (const [name, n] of places) assert.ok(n, 'spawn 0 reaches ' + name);
  for (const [name, st] of [...places.filter((_, k) => k % 2), ...starts.slice(1).filter((_, i) => i % 3 === 0).map((s, i) => ['spawn ' + (1 + i * 3), s])]) {
    const Bk = flood(st);
    for (let i = 0; i < 12; i++) assert.ok(Bk.seen.has(key(...starts[i])), `${name} reaches spawn ${i}`);
  }
  // the reachable standing floor (a body's centre can stand in each counted cell), by distinct cell
  const cells = new Set(A.out.map((n) => n[0] * GN + n[1])), m2 = cells.size * G * G;
  assert.ok(m2 >= 5200, `walkable floor ${m2.toFixed(0)} m2 >= 5200`);
  const lv = {}; for (const n of A.out) lv[n[2]] = (lv[n[2]] || 0) + 1;
  console.log(`flood fill ok in ${Date.now() - ft} ms: ${A.out.length} standing cells, ${m2.toFixed(0)} m2 of walkable floor (the round-3 court: about 1800); by height:`, Object.entries(lv).sort((p, q) => q[1] - p[1]).slice(0, 8).map(([h, n]) => `${h}:${n}`).join(' '));
}

// ---------- ring-outs: walking off every open edge falls below killY ----------
{
  const edgesOut = [
    ['court east, between bridges', 18.5, -1.5, 1, 0], ['court east N', 18.5, -15, 1, 0], ['court south, between the stair-bridges', 0, 16.5, 0, 1], ['court south W', -17, 16.5, 0, 1], ['court south E', 17, 16.5, 0, 1],
    ['court west N', -18.5, -9, -1, 0], ['court west S', -18.5, 7, -1, 0],
    ['off the side of the rainbow bridge', -23, 0, 0, 1], ['island N', -29.5, -0.6, 0, -1], ['island S', -28.5, 0.6, 0, 1], ['island SW', -31.5, 2.0, -0.7, 0.7],
    ['off a Nandana bridge', 22, -7, 0, 1], ['Nandana east', 43, -10, 1, 0], ['Nandana south', 40, 25, 0, 1],
    ['east wing end', 40, -28, 1, 0], ['west wing end', -40, -28, -1, 0], ['east wing front, over the gap', 21.2, -25, 0, 1],
    ['Rangashala south', 2, 37, 0, 1], ['Rangashala west', -13, 36, -1, 0], ['off a stair-bridge', 6, 20, 1, 0],
    ['Gandharva terrace west', -42, 26, -1, 0], ['Gandharva terrace south', -38, 32, 0, 1], ['Pearl terrace east', 42, 38, 1, 0], ['cloud quay west', -43, -3, -1, 0],
  ];
  const fails = [];
  for (const [name, x, z, dx, dz] of edgesOut) {
    const b = { x, y: a.groundAt(x, z, 3.2) + 0.02, z, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
    if (!(b.y > -1)) { fails.push(`${name}: does not start on a floor`); continue; }
    let t = 0; for (; t < 10 && b.y >= a.killY; t += DT) { b.vx = dx * 6; b.vz = dz * 6; moveBody(b, C, DT); }
    if (!(b.y < a.killY)) fails.push(`${name}: a body walking off does not fall below killY (ended at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})`);
  }
  assert.equal(fails.length, 0, fails.join('; '));
  console.log('ring-out edges ok:', edgesOut.length);
}

// ---------- head room: open sky over the fighting floor (nothing within 12 m above most of it) ----------
{
  let open = 0, n = 0;
  for (const [, x0, x1, z0, z1, y] of SOLID) for (let x = x0 + 0.5; x <= x1; x += 1) for (let z = z0 + 0.5; z <= z1; z += 1) {
    const g = a.groundAt(x, z, y + 0.5); if (g < y - 0.5) continue; n++;
    if (!raycast(C, x, g + 2, z, 0, 1, 0, 10)) open++;
  }
  assert.ok(open / n > 0.85, `open sky over ${Math.round(open / n * 100)}% of the floors (want > 85%)`);
  console.log(`head room ok: ${Math.round(open / n * 100)}% of the floors have 12 m of open sky`);
}

// ---------- long sight lines at fighter height pass near cover (each level: the court and Nandana, the terrace and wings) ----------
{
  const cover = C.filter((c) => c.y1 >= 0.9 && c.y0 <= 1.2);
  let long = 0, bad = 0, worst = null;
  for (const [y, rects] of [[0, SOLID.filter((r) => r[5] === 0)], [2.5, SOLID.filter((r) => r[5] === 2.5)], [1.5, SOLID.filter((r) => r[5] === 1.5)]]) {
    const pts = [];
    for (const [, x0, x1, z0, z1] of rects) for (let x = x0 + 0.5; x <= x1; x += 2) for (let z = z0 + 0.5; z <= z1; z += 2) if (Math.abs(a.groundAt(x, z, y + 0.3) - y) < 0.01 && Math.hypot(x, z) > 7) pts.push([x, z]);
    const cv = C.filter((c) => c.y1 >= y + 0.9 && c.y0 <= y + 1.2);
    for (let p = 0; p < pts.length; p++) for (let q = p + 1; q < pts.length; q++) {
      const [x0, z0] = pts[p], [x1, z1] = pts[q], L = Math.hypot(x1 - x0, z1 - z0); if (L <= 30) continue;
      const dx = (x1 - x0) / L, dz = (z1 - z0) / L;
      if (raycast(C, x0, y + 1.2, z0, dx, 0, dz, L)) continue;
      let along = true; for (let s = 1; s < L - 1 && along; s += 1) along = Math.abs(a.groundAt(x0 + dx * s, z0 + dz * s, y + 0.3) - y) < 0.5;
      if (!along) continue;        // a view across a gap or down to a lower floor is a vista, not a duel on one floor
      long++;
      let nearCover = false;
      for (let s = 1; s < L - 1 && !nearCover; s += 0.5) {
        const x = x0 + dx * s, z = z0 + dz * s;
        for (const c of cv) { const ex = Math.max(c.x0 - x, 0, x - c.x1), ez = Math.max(c.z0 - z, 0, z - c.z1); if (ex * ex + ez * ez < 3 * 3) { nearCover = true; break; } }
      }
      if (!nearCover) { bad++; worst = [y, x0, z0, x1, z1]; if (process.env.DBG) console.log('   open line', y, x0, z0, '->', x1, z1); }
    }
  }
  assert.ok(cover.length > 0);
  assert.equal(bad, 0, `${bad} long open sight line(s) pass no cover, e.g. y ${worst}`);
  console.log(`sight lines ok: ${long} clear lines longer than 30 m at 1.2 m over the floors, every one passes within 3 m of cover`);
}

// ---------- render budget (colour pass, everything visible; the props counted apart) ----------
{
  a.update(1 / 60, 5, []);
  scene.updateMatrixWorld(true);
  let draws = 0, tris = 0, pd = 0, ptris = 0; const byKind = {};
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine) || o.visible === false) return;
    let q = o, inD = false; while (q) { if (q === D.group) inD = true; q = q.parent; }
    const k = (Array.isArray(o.material) ? o.material.length : 1), g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const t = o.isPoints ? 0 : n * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1);
    if (inD) { pd += k; ptris += t; return; }
    draws += k; tris += t;
    const kind = o.isInstancedMesh ? 'instanced' : o.material.isShaderMaterial ? 'shader' : o.isPoints ? 'points' : 'merged';
    byKind[kind] = (byKind[kind] || 0) + 1;
  });
  const st = D.stats();
  console.log(`budget: ${draws} draw calls without the props (${JSON.stringify(byKind)}), ${Math.round(tris)} triangles; props: ${pd} draws, ${Math.round(ptris)} triangles (stats ${JSON.stringify(st)})`);
  assert.ok(draws < 90, `draw calls ${draws} < 90 without the props`);
  assert.ok(tris + ptris < 700000, `triangles ${Math.round(tris + ptris)} < 700k`);
  assert.ok(buildMs < 3000, `build ${buildMs} ms (headless)`);
}

// ---------- picture stability: no two meshes put upward faces within 5 mm of each other over more than 0.75 m2 ----------
// (the detector of tools/test-arena.mjs, its window widened from 1.5 to 5 mm: the faces that flickered here were 2 mm apart)
{
  a.group.updateMatrixWorld(true);
  const faces = [], M4 = new THREE.Matrix4(), P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let id = 0;
  a.group.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position || o.geometry.isInstancedBufferGeometry) return; const me = id++, g = o.geometry, pos = g.attributes.position, ix = g.index, nt = (ix ? ix.count : pos.count) / 3;
    for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, M4); if (M4.elements[0] === 0 && M4.elements[5] === 0) continue; M4.premultiply(o.matrixWorld); } else M4.copy(o.matrixWorld);
      for (let f = 0; f < nt; f++) {
        for (let j = 0; j < 3; j++) P[j].fromBufferAttribute(pos, ix ? ix.getX(f * 3 + j) : f * 3 + j).applyMatrix4(M4);
        e1.subVectors(P[1], P[0]).cross(e2.subVectors(P[2], P[0])); const L = e1.length(); if (L < 2e-4 || e1.y / L < 0.9995) continue;
        faces.push([P[0].y, me, Math.min(P[0].x, P[1].x, P[2].x), Math.max(P[0].x, P[1].x, P[2].x), Math.min(P[0].z, P[1].z, P[2].z), Math.max(P[0].z, P[1].z, P[2].z)]);
      }
    }
  });
  faces.sort((p, q) => p[0] - q[0]); const over = new Map();
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length && faces[j][0] - faces[i][0] <= 0.005; j++) {
    const p = faces[i], q = faces[j]; if (p[1] === q[1]) continue;
    const ox = Math.min(p[3], q[3]) - Math.max(p[2], q[2]), oz = Math.min(p[5], q[5]) - Math.max(p[4], q[4]); if (ox <= 0.02 || oz <= 0.02) continue;
    const k = `${Math.min(p[1], q[1])}/${Math.max(p[1], q[1])} y=${p[0].toFixed(3)} near (${((Math.max(p[2], q[2]) + Math.min(p[3], q[3])) / 2).toFixed(1)}, ${((Math.max(p[4], q[4]) + Math.min(p[5], q[5])) / 2).toFixed(1)})`;
    over.set(k, (over.get(k) || 0) + ox * oz);
  }
  const bad = [...over].filter(([, A]) => A > 0.75);
  assert.equal(bad.length, 0, 'coplanar upward faces (z-fighting): ' + bad.map(([k, A]) => `${k} ${A.toFixed(1)} m2`).join(', '));
  console.log('picture stability ok:', faces.length, 'upward faces checked (5 mm window)');
}

// ---------- 600 frames of update: no throw, no NaN ----------
{
  for (let f = 0; f < 600; f++) a.update(1 / 60, 3 + f / 60, []);
  a.follow(-12.3, 7.7); a.follow(0, 0);
  scene.updateMatrixWorld(true);
  let n = 0;
  scene.traverse((o) => {
    for (const v of o.matrixWorld.elements) assert.ok(Number.isFinite(v), 'NaN in matrixWorld of ' + o.type);
    if (o.isInstancedMesh) for (const v of o.instanceMatrix.array) assert.ok(Number.isFinite(v), 'NaN in instanceMatrix');
    if (o.isLight) assert.ok(Number.isFinite(o.intensity) && o.intensity >= 0, 'light intensity');
    n++;
  });
  console.log('update x600 ok:', n, 'objects checked');
}

// ---------- bots play on it: tools/sim.mjs with its arena.js import pointed at arena-swarga.js ----------
// Bot behaviour belongs to bot.js: the numbers are reported; only a broken run fails here.
{
  register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
    if (s === '../public/js/arena.js' && c.parentURL && c.parentURL.endsWith('/tools/sim.mjs')) s = '../public/js/arena-swarga.js';
    return next(s, c); }`), import.meta.url);
  const { runMatch } = await import('./sim.mjs');
  const { createBot } = await import('../public/js/bot.js');
  const ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
  const where = [];
  let seen = false, stuck = 0, samples = 0, kos = 0, selfRing = 0, secs = 0;
  const runs = QUICK ? 2 : 6;
  for (let r = 0; r < runs; r++) {
    const els = [ELS[r % 6], ELS[(r + 2) % 6], ELS[(r + 3) % 6], ELS[(r + 5) % 6]];
    const track = [];
    const make = (ctx, q, sk) => {
      if (!seen) { seen = true; assert.equal(ctx.arena.colliders.length, C.length, 'sim runs on Swarga Lok'); }
      const brain = createBot(ctx, q, sk), tr = { q, hist: [] }; track.push(tr);
      let t = 0;
      return { ...brain, update(dt) { brain.update(dt); t += dt; if (t >= 0.5) { t = 0; tr.hist.push([q.alive && q.b.onGround && !q.grabbedBy && !(q.status.stun > 0) && !(q.status.frozen > 0) && Math.hypot(q.input.mx, q.input.mz) > 0.5, q.b.x, q.b.z]); } } };
    };
    const res = runMatch({ seed: 7 + r * 31, els, skills: [1, 2, 1, 2], maxSeconds: QUICK ? 40 : 90, createBot: make });
    kos += res.koCount; selfRing += res.selfRingouts; secs += res.time;
    // stuck: 4 s in a row wanting to move, on the ground, free, and not getting 0.8 m anywhere
    for (const { hist } of track) for (let k = 8; k < hist.length; k++) {
      samples++;
      let want = true; for (let m = k - 8; m <= k; m++) if (!hist[m][0]) { want = false; break; }
      if (!want) continue;
      let far = 0; for (let m = k - 8; m < k; m++) far = Math.max(far, Math.hypot(hist[m][1] - hist[k][1], hist[m][2] - hist[k][2]));
      if (far < 0.8) { stuck++; if (where.length < 400) where.push(hist[k][1].toFixed(0) + ',' + hist[k][2].toFixed(0)); }
    }
  }
  console.log(`bots: ${runs} four-bot matches, ${secs.toFixed(0)} s, ${kos} KOs (${selfRing} walked or fell off by themselves), stuck ${stuck} of ${samples} half-second samples (${(stuck / Math.max(1, samples) * 100).toFixed(2)}%)`);
  if (stuck) { const cnt = {}; for (const w of where) cnt[w] = (cnt[w] || 0) + 1; console.log('  stuck at (x,z: samples):', Object.entries(cnt).sort((p, q) => q[1] - p[1]).slice(0, 12).map(([w, n]) => `${w}:${n}`).join('  ')); }
  assert.ok(seen && samples > 0, 'the bot matches ran');
  if (stuck / Math.max(1, samples) >= 0.01) console.log('  NOTE: bots stuck >= 1% of the time on this layout (bot.js steering), reported, not failed');
  if (selfRing > Math.max(2, kos * 0.35)) console.log(`  NOTE: bots ring themselves out often: ${selfRing} of ${kos} KOs (reported, not failed)`);
}

// ---------- top-down height map (1 m cells, north up) ----------
{
  const ch = (h) => h === -Infinity || h < -1 ? ' ' : h < -0.1 ? '~' : h < 0.2 ? '.' : h < 0.45 ? ':' : h < 1.3 ? 'o' : h < 1.7 ? '-' : h < 2.2 ? '2' : h < 2.7 ? '=' : h < 9.5 ? String(Math.min(9, Math.round(h))) : '#';
  console.log('\nheight map (x -46..45 left to right, z -46 top .. 45 bottom; " " void, ~ pool, . floor, : step, o cover, - deck 1.5, = deck 2.5, digits metres)');
  for (let z = -46; z < 46; z++) {
    let row = '';
    for (let x = -46; x < 46; x++) row += ch(a.groundAt(x + 0.5, z + 0.5, 12));
    console.log(String(z).padStart(4) + row);
  }
}
console.log('\nALL SWARGA ARENA TESTS PASSED');
