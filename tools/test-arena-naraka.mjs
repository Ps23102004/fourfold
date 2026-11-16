// Headless checks for public/js/arena-naraka.js (Naraka, Yama's realm): node tools/test-arena-naraka.mjs
// Same contract as tools/test-arena.mjs (docs/CONTRACT.md 'arena.js', docs/ROUND3.md section 4) plus the round 4
// additions (docs/ROUND4.md sections 1, 6, 7, 8): 12 spawns on a ring, a realm about 2.3 times larger, destructible
// props through destruct.js, every fire through flames.js, picture-stability fixes. Set FAST=1 to skip the bot matches.
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArena } from '../public/js/arena-naraka.js';
import { moveBody, raycast } from '../public/js/physics.js';
import { assertSpawns } from './spawn-check.mjs';
import { HP } from '../public/js/destruct.js';

const t0 = Date.now();
const scene = new THREE.Scene();
const a = createArena(scene, null);
const buildMs = Date.now() - t0;
console.log(`built in ${buildMs} ms`);
const C = a.colliders;
const fin = (...v) => v.every(Number.isFinite);
const B = a.bounds;
const D = a.destruct;
const propCols = new Set(); for (const p of D.list) for (const c of p.cols) propCols.add(c);
const STATIC = C.filter((c) => !propCols.has(c));

// ---------- API shape ----------
assert.ok(Array.isArray(C) && C.length > 0, 'colliders');
for (const c of C) assert.ok(fin(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1) && c.x0 < c.x1 && c.y0 < c.y1 && c.z0 < c.z1, 'collider box ' + JSON.stringify(c));
assert.equal(a.spawns.length, 12, '12 spawns');
for (const s of a.spawns) assert.ok(fin(s.x, s.y, s.z, s.yaw), 'spawn fields');
assert.ok(fin(B.x0, B.x1, B.z0, B.z1) && B.x0 < B.x1 && B.z0 < B.z1, 'bounds');
assert.ok(B.x0 >= -48 && B.x1 <= 48 && B.z0 >= -48 && B.z1 <= 48 && B.x1 - B.x0 >= 88, `bounds about +-46 m: ${JSON.stringify(B)}`);
assert.equal(a.killY, -12, 'killY');
for (const k of ['water', 'lava', 'ice']) assert.ok(Array.isArray(a[k]), k + ' is an array');
assert.ok(a.water.length >= 2, 'water: the channel and the wide Vaitarani');
for (const w of a.water) assert.ok(fin(w.x0, w.x1, w.z0, w.z1, w.y) && w.x0 < w.x1 && w.z0 < w.z1, 'water rect');
assert.ok(a.lava.length > 0, 'lava list');
for (const l of a.lava) assert.ok(fin(l.x0, l.x1, l.z0, l.z1, l.y) && l.x0 < l.x1 && l.z0 < l.z1, 'lava rect');
assert.ok(Array.isArray(a.braziers) && a.braziers.length > 0);
for (const b of a.braziers) assert.ok(fin(b.x, b.y, b.z, b.r) && b.r > 0, 'brazier');
assert.equal(a.bannerSpots.length, 8, '8 banner spots');
for (const s of a.bannerSpots) assert.ok(fin(s.x, s.y, s.z, s.yaw) && s.w === 1.6 && s.h === 2.6, 'banner spot');
for (const k of ['groundAt', 'update', 'follow', 'resetBreakables', 'inWater', 'inLava']) assert.equal(typeof a[k], 'function', k);
assert.ok(a.group && a.group.isObject3D && a.hemi && a.hemi.isHemisphereLight && Array.isArray(a.lastFollow), 'group, hemi, lastFollow');
assert.ok(a.sun && a.sun.isDirectionalLight && a.sun.castShadow && a.sun.shadow.mapSize.x === 2048, 'sun');
{ const cam = a.sun.shadow.camera; assert.ok(cam.right - cam.left >= 48 && cam.top - cam.bottom >= 48, 'shadow box ~50 m'); }
a.follow(10, -5); assert.ok(Math.abs(a.sun.target.position.x - 10) < 0.5 && Math.abs(a.sun.target.position.z + 5) < 0.5, 'follow moves the shadow box'); a.follow(0, 0);
assert.ok(a.sun.target.parent === a.group && a.group.position.lengthSq() === 0, 'the sun target is in world space');
assert.ok(scene.fog && scene.fog.color, 'fog');
if (a.mirror) { assert.ok(Array.isArray(a.mirror.meshes) && a.mirror.meshes.length && Number.isFinite(a.mirror.y) && a.mirror.box && Array.isArray(a.mirror.uniforms), 'mirror hooks');
  for (const u of a.mirror.uniforms) assert.ok(u.tRefl && u.uReflMat && u.uRefl, 'mirror uniforms tRefl, uReflMat, uRefl');
  for (const w of a.water) assert.ok(a.mirror.box.containsPoint(new THREE.Vector3((w.x0 + w.x1) / 2, w.y, (w.z0 + w.z1) / 2)), 'the mirror box covers every pool'); }
let points = 0, dirs = 0, hemis = 0, shadowPoints = 0;
scene.traverse((o) => { if (o.isPointLight) { points++; if (o.castShadow) shadowPoints++; } if (o.isDirectionalLight) dirs++; if (o.isHemisphereLight) hemis++; });
assert.ok(points <= 8 && shadowPoints === 0 && dirs === 1 && hemis === 1, `lights: ${points} point, ${dirs} dir, ${hemis} hemi`);
// r6 readability: the fill must not be near black (it was 0.5 x #7a5258 / #1a0806: 7-66% of each spawn view under luma 8).
// Compared with the mandir's own fill: at least half of it (the realm stays darker than the dusk court), and the sun keeps
// some green so stone reads as stone, not as a pure red silhouette. arena.exposure: a dark realm may lift a little.
{
  const { createArena: mandir } = await import('../public/js/arena.js');
  const m = mandir(new THREE.Scene(), null), lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const fill = (h) => h.intensity * (lum(h.color) + lum(h.groundColor)) / 2, mine = fill(a.hemi), ref = fill(m.hemi);
  assert.ok(mine >= 0.5 * ref, `hemisphere fill ${mine.toFixed(3)} vs the mandir's ${ref.toFixed(3)}`);
  assert.ok(a.sun.color.g / a.sun.color.r >= 0.2, `sun colour keeps some green: ${a.sun.color.getHexString()}`);
  const ex = a.exposure === undefined ? 1 : a.exposure;
  assert.ok(ex >= 1 && ex <= 1.5, `arena.exposure ${ex}: at most +0.6 EV`);
  console.log(`lighting ok: fill ${mine.toFixed(3)} (mandir ${ref.toFixed(3)}), sun #${a.sun.color.getHexString()}, exposure ${ex}`);
}
console.log('api shape ok');
assertSpawns(a);   // no spawn faces a wall: tools/spawn-check.mjs

// ---------- determinism: two builds give the same colliders and props; update runs on arena.now when set ----------
{
  const s2 = new THREE.Scene(), b2 = createArena(s2, null);
  assert.equal(b2.colliders.length, C.length, 'same collider count');
  assert.deepEqual(b2.colliders.map((c) => [c.x0, c.x1, c.y0, c.y1, c.z0, c.z1]), C.map((c) => [c.x0, c.x1, c.y0, c.y1, c.z0, c.z1]), 'same colliders');
  assert.deepEqual(b2.spawns, a.spawns, 'same spawns');
  assert.deepEqual(b2.destruct.list.map((p) => [p.kind, p.x, p.y, p.z, p.hp]), D.list.map((p) => [p.kind, p.x, p.y, p.z, p.hp]), 'same props');
  const lights = (sc) => { const v = []; sc.traverse((o) => { if (o.isPointLight) v.push(o.intensity); }); return v; };
  const s3 = new THREE.Scene(), b3 = createArena(s3, null);
  b2.now = 7.25; b3.now = 7.25; b2.update(1 / 60, 3); b3.update(1 / 60, 123);
  assert.deepEqual(lights(s2), lights(s3), 'update(dt, time) follows arena.now');
  console.log('determinism ok');
}

// ---------- hazards: lava and water are channels in the floor, with their beds solid and walkable out of ----------
for (const l of [...a.lava, ...a.water]) {
  for (let i = 0; i < 40; i++) {
    const x = l.x0 + 0.3 + (l.x1 - l.x0 - 0.6) * ((i * 0.618) % 1), z = l.z0 + 0.3 + (l.z1 - l.z0 - 0.6) * ((i * 0.414) % 1);
    const g = a.groundAt(x, z, 0.05);
    assert.ok(g > a.killY && g <= 0.01, `hazard bed or bridge under (${x.toFixed(1)}, ${z.toFixed(1)}): ${g}`);
  }
}
for (const w of a.water) assert.ok(a.inWater((w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2 + 4.1, w.y - 0.2), 'inWater in the river');
console.log('hazards ok:', a.lava.length, 'lava,', a.water.length, 'water');

// ---------- destructible props (destruct.js): count, kinds, toppling, trees, placement, breaking, burning ----------
{
  const L = D.list, kinds = new Set(L.map((p) => p.kind));
  assert.ok(a.breakables === L, 'arena.breakables is destruct.list');
  assert.ok(L.length >= 40, `>= 40 props (${L.length})`);
  assert.ok(kinds.size >= 6, `>= 6 kinds (${[...kinds].join(' ')})`);
  assert.ok(L.filter((p) => p.topple).length >= 8, `>= 8 topple (${L.filter((p) => p.topple).length})`);
  const trees = L.filter((p) => p.kind === 'tree');
  assert.ok(trees.length >= 6, `>= 6 trees (${trees.length})`);
  assert.ok(trees.some((p) => p.parts[0].hex !== trees[0].parts[0].hex), 'burnt trees and bone-white trunks both');
  for (const p of L) {
    assert.ok(fin(p.x, p.y, p.z, p.r, p.h, p.hp) && typeof p.hit === 'function' && p.broken === false && p.hp > 0 && p.maxHp >= Math.min(HP[p.kind], 60), 'prop record ' + p.kind);
    const g = a.groundAt(p.x, p.z, p.y + 0.05);
    assert.ok(Math.abs(g - p.y) < 0.02, `${p.kind} ${p.id} at (${p.x}, ${p.z}) stands on a floor top (${g} vs ${p.y})`);
    for (const c of p.cols) for (const s of STATIC) {          // nothing breakable is built into a wall or another fixed thing
      if (s.y1 <= p.y + 0.05 || s.y0 >= p.y + Math.min(p.h, 3)) continue;
      const ox = Math.min(c.x1, s.x1) - Math.max(c.x0, s.x0), oz = Math.min(c.z1, s.z1) - Math.max(c.z0, s.z0);
      assert.ok(ox <= 0.02 || oz <= 0.02, `${p.kind} ${p.id} at (${p.x}, ${p.z}) overlaps a fixed collider ${JSON.stringify(s)}`);
    }
    for (const q of L) if (q.id > p.id) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > (p.r + q.r) * 0.75, `props ${p.id} ${p.kind} and ${q.id} ${q.kind} overlap`);
  }
  // break a pillar (it topples), burn a tree, crack a wall; the colliders follow; reset makes all whole
  const off0 = C.filter((c) => c.off).length;
  const pil = L.find((p) => p.kind === 'pillar' && p.s >= 1), tree = trees[0], wall = L.find((p) => p.kind === 'wall'), lamp = L.find((p) => p.kind === 'lamp');
  assert.equal(D.hit(wall.id, wall.maxHp * 0.5, { x: wall.x - 1, y: wall.y + 1, z: wall.z, dx: 1, dy: 0, dz: 0, el: 'earth' }), 1, 'a wall cracks at half health (stage 1)');
  assert.ok(wall.cols.every((c) => !c.off), 'a cracked wall still blocks');
  assert.equal(D.hit(pil.id, 999, { x: pil.x - 1, y: pil.y + 1, z: pil.z, dx: 1, dy: 0, dz: 0, el: 'storm' }), 3, 'a pillar breaks');
  assert.ok(pil.broken && pil.cols.every((c) => c.off) && pil.fall, 'a broken pillar topples and its colliders go off');
  D.hit(tree.id, 10, { x: tree.x, y: tree.y + 1, z: tree.z, dx: 0, dy: 0, dz: 1, el: 'fire' });
  assert.ok(tree.burning > 0, 'fire sets a tree burning');
  D.hit(lamp.id, 999, { x: lamp.x + 1, y: lamp.y + 1, z: lamp.z, dx: -1, dy: 0, dz: 0, el: 'earth' });
  for (let f = 0; f < 120; f++) a.update(1 / 60, 10 + f / 60, []);
  const st = D.stats(); assert.ok(st.bodies > 0, 'pieces fly'); assert.ok(tree.charred || tree.burnAge > 1.5, 'the tree burns on');
  const lampRec = a.flames.find((f) => f.prop === lamp);
  assert.ok(lampRec && lampRec.kd === 0, "a fallen lamp's fire is out");
  assert.ok(C.filter((c) => c.off).length > off0, 'broken props turn their colliders off');
  a.resetBreakables();
  assert.ok(L.every((p) => !p.broken && p.hp === p.maxHp && p.stage === 0), 'reset: every prop whole');
  assert.equal(C.filter((c) => c.off).length, off0, 'reset: colliders back');
  for (let f = 0; f < 4; f++) a.update(1 / 60, 13 + f / 60, []);
  assert.ok(lampRec.kd > 0, "reset: the lamp's fire burns again");
  console.log(`props ok: ${L.length} props, ${kinds.size} kinds (${[...kinds].join(' ')}), ${L.filter((p) => p.topple).length} topple, ${trees.length} trees, ${L.reduce((n, p) => n + p.cols.length, 0)} prop colliders`);
}

// ---------- fire (flames.js): every real fire is listed, each with its strength, and the strength is drawn ----------
{
  const F = a.flames, real = F.filter((f) => f.kind !== 'diya');
  assert.ok(Array.isArray(F) && real.length >= 10, `>= 10 real fires (${real.length})`);
  for (const f of F) assert.ok(fin(f.x, f.y, f.z, f.r, f.k) && f.r > 0 && ['diya', 'torch', 'brazier', 'pyre'].includes(f.kind) && f.ids.length, 'flame record ' + JSON.stringify({ ...f, prop: undefined }));
  assert.ok(F.some((f) => f.kind === 'diya' && f.ids.length > 1), 'diyas are listed as clusters');
  for (const f of F) for (const g of F) if (f !== g && f.ids.some((i) => g.ids.includes(i))) assert.fail('a flame belongs to two records');
  let found = 0; scene.traverse((o) => { if (o.name === 'flames' || o.name === 'embers') found++; });
  assert.equal(found, 2, 'flames.js draws them (two meshes in the scene)');
  // wrath changes k: the arena carries it to the flames on its next update
  const r = real[0]; r.k = 0.3; a.update(1 / 60, 20, []); assert.equal(r.kd, 0.3, 'k is drawn'); r.k = 1; a.update(1 / 60, 20.02, []);
  console.log(`flames ok: ${real.length} fires (${['torch', 'brazier', 'pyre'].map((k) => `${real.filter((f) => f.kind === k).length} ${k}`).join(', ')}), ${F.length - real.length} diya clusters of ${F.filter((f) => f.kind === 'diya').reduce((n, f) => n + f.ids.length, 0)} diyas`);
}

// ---------- groundAt agrees with the colliders (a ray straight down) and works everywhere inside bounds ----------
{
  let n = 0;
  for (let i = 0; i < 4000; i++) {
    const x = B.x0 + (B.x1 - B.x0) * ((i * 0.618034) % 1), z = B.z0 + (B.z1 - B.z0) * ((i * 0.41421 + 0.3) % 1);
    const g = a.groundAt(x, z, 50), h = raycast(C, x, 50, z, 0, -1, 0, 200);
    const want = h ? 50 - h.dist : -Infinity;
    if (want === -Infinity || g === -Infinity) assert.equal(g, want, `groundAt(${x}, ${z})`); else assert.ok(Math.abs(g - want) < 1e-6, `groundAt(${x},${z}) ${g} vs ray ${want}`);
    n++;
  }
  assert.ok(Math.abs(a.groundAt(-12, -26, 50) - 2.5) < 1e-6 && a.groundAt(-12, -26, 2) < 2.5, 'fromY: dais 2.5, below it the slab');
  console.log('groundAt ok:', n, 'samples');
}

// ---------- spawns: 12 on a ring, in index order round it; clear floor, facing the centre, 9 m apart ----------
{
  const ang = a.spawns.map((s) => Math.atan2(s.x, -s.z));
  let turn = 0; for (let i = 0; i < 12; i++) { let d = ang[(i + 1) % 12] - ang[i]; while (d < 0) d += Math.PI * 2; assert.ok(d > 0.25 && d < 1.0, `spawn ${i} -> ${(i + 1) % 12} goes on round the ring (${d.toFixed(2)} rad)`); turn += d; }
  assert.ok(Math.abs(turn - Math.PI * 2) < 1e-6, 'the ring closes once');
  a.spawns.forEach((s, i) => {
    assert.ok(s.x > B.x0 && s.x < B.x1 && s.z > B.z0 && s.z < B.z1, `spawn ${i} in bounds`);
    const top = a.groundAt(s.x, s.z, s.y + 0.5);
    assert.ok(Math.abs(top - s.y) <= 0.01, `spawn ${i} stands on a collider top (${top} vs ${s.y})`);
    for (const c of C) {
      if (c.y1 <= s.y + 0.42 || c.y0 >= s.y + 1.8) continue;
      const dx = Math.max(c.x0 - s.x, 0, s.x - c.x1), dz = Math.max(c.z0 - s.z, 0, s.z - c.z1);
      assert.ok(Math.hypot(dx, dz) >= 1, `spawn ${i} has 1 m of clear floor (collider ${JSON.stringify(c)})`);
    }
    for (let k = 0; k < 16; k++) { const g = k / 16 * Math.PI * 2; assert.ok(Math.abs(a.groundAt(s.x + Math.cos(g) * 2, s.z + Math.sin(g) * 2, s.y + 0.5) - s.y) < 0.45, `spawn ${i}: floor all round`); }
    for (const l of [...a.lava, ...a.water]) assert.ok(s.x < l.x0 - 2 || s.x > l.x1 + 2 || s.z < l.z0 - 2 || s.z > l.z1 + 2, `spawn ${i} is 2 m clear of lava and water`);
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), d = Math.hypot(s.x, s.z);
    assert.ok((-s.x * fx - s.z * fz) / d > 0.7, `spawn ${i} faces the centre (within 45 degrees: some turn off a wall, see spawn-check.mjs)`);
  });
  let m = Infinity; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) m = Math.min(m, Math.hypot(a.spawns[i].x - a.spawns[j].x, a.spawns[i].z - a.spawns[j].z));
  assert.ok(m >= 9, `spawns spread out (closest pair ${m.toFixed(1)} m)`);
  const six = [0, 2, 4, 6, 8, 10].map((i) => a.spawns[i]); let m6 = Infinity; for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) m6 = Math.min(m6, Math.hypot(six[i].x - six[j].x, six[i].z - six[j].z));
  console.log(`spawns ok: closest pair ${m.toFixed(1)} m, the six first spawns at least ${m6.toFixed(1)} m apart`);
}

// ---------- colliders: count and extent ----------
assert.ok(C.length < 800, `collider count ${C.length} < 800`);
for (const c of C) assert.ok(c.x0 >= B.x0 - 9 && c.x1 <= B.x1 + 9 && c.z0 >= B.z0 - 9 && c.z1 <= B.z1 + 9, 'collider outside bounds + 9: ' + JSON.stringify(c));
console.log('colliders ok:', C.length, `(${STATIC.length} fixed, ${C.length - STATIC.length} on props)`);

// ---------- head room for flight: nothing over the main floor lower than 12 m except the props that stand on it ----------
{
  let bad = 0;
  for (let x = -20; x <= 20; x += 2) for (let z = -20; z <= 20; z += 2) if (a.groundAt(x, z, 50) > 12) bad++;
  assert.equal(bad, 0, 'nothing above 12 m over the main floor');
}

// ---------- flood fill with moveBody-sized bodies (copied from tools/test-arena.mjs), window +-48 m ----------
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
const xz = (n) => [GX0 + (n[0] + 0.5) * G, GX0 + (n[1] + 0.5) * G];
const inLavaXZ = (x, z) => a.lava.some((l) => x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1);
function neighbours(i, j, y, avoidLava) {
  const k = key(i, j, y) + (avoidLava ? 'L' : ''); let e = edges.get(k); if (e) return e;
  e = []; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = stepTo(i, j, y, di, dj); if (n && !(avoidLava && n[2] < -0.1 && inLavaXZ(...xz(n)))) e.push(n); }
  edges.set(k, e); return e;
}
const cellOf = (x, z) => [Math.floor((x - GX0) / G), Math.floor((z - GX0) / G)];
function settleAt(x, z, y) { const [i, j] = cellOf(x, z); Object.assign(body, { x: GX0 + (i + 0.5) * G, y: y + 0.05, z: GX0 + (j + 0.5) * G, vx: 0, vy: 0, vz: 0 }); for (let s = 0; s < 60; s++) moveBody(body, C, DT); return [i, j, Math.round(body.y * 100) / 100]; }
function flood(start, avoidLava = false) {
  const seen = new Set([key(...start)]), q = [start], out = [];
  while (q.length) { const n = q.pop(); out.push(n); for (const m of neighbours(...n, avoidLava)) { const k = key(...m); if (!seen.has(k)) { seen.add(k); q.push(m); } } }
  return { seen, out };
}
let floorCells = null;
{
  const ft = Date.now();
  const starts = a.spawns.map((s) => settleAt(s.x, s.z, s.y));
  const A = flood(starts[0], true);
  for (let i = 1; i < 12; i++) assert.ok(A.seen.has(key(...starts[i])), `spawn 0 reaches spawn ${i} without touching lava`);
  const find = (name, fn) => { const n = A.out.find((q) => fn(...xz(q), q[2])); assert.ok(n, `spawns reach ${name}`); return [name, n]; };
  const places = [
    find('the centre', (x, z, y) => Math.hypot(x, z) < 3 && y >= 0),
    find('the dais (2.5 m) by the stairs', (x, z, y) => y === 2.5 && z < -23 && Math.abs(x) > 6),
    find('the south terrace (1.26 m)', (x, z, y) => Math.abs(y - 1.26) < 0.01 && z > 23 && z < 27),
    find('the far bank (0.84 m)', (x, z, y) => y === 0.84 && x < -33),
    find('the ferry deck', (x, z, y) => Math.abs(y) < 0.01 && x < -28 && x > -29.5 && z > 4 && z < 7),
    find('the field of pillars', (x, z, y) => y === 0 && x > 31 && Math.abs(z) > 8),
    find('the fire platform (1.2 m)', (x, z, y) => Math.abs(y - 1.2) < 0.01 && x > 36 && x < 40),
    find('the lower court (-0.8 m)', (x, z, y) => y === -0.8 && z > 31),
  ];
  for (const [name, st] of [...places, ...starts.slice(1).map((s, i) => ['spawn ' + (i + 1), s])]) {
    const Bk = flood(st, true);
    for (let i = 0; i < 12; i++) assert.ok(Bk.seen.has(key(...starts[i])), `${name} reaches spawn ${i}`);
  }
  // fall into the lava or a river: you can always walk back out
  for (const [nm, h] of [['lava', a.lava[0]], ['channel', a.water[0]], ['Vaitarani', a.water[1]]]) {
    const st = settleAt((h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2 + 3.3, 0);
    assert.ok(flood(st).seen.has(key(...starts[0])), `out of the ${nm}: walk back to spawn 0`);
  }
  // the ring round the hall: the court joins the far bank and the field without going through the hall
  {
    const hall = (x, z) => x > -25 && x < 25 && z < 29;
    const seen = new Set(), q = [places[7][1]]; seen.add(key(...q[0])); let bank = false, field = false;
    while (q.length) { const n = q.pop(); const [x, z] = xz(n); if (x < -33 && n[2] === 0.84) bank = true; if (x > 31 && n[2] === 0) field = true; for (const m of neighbours(...n, true)) { const k = key(...m); const [mx, mz] = xz(m); if (!seen.has(k) && !hall(mx, mz)) { seen.add(k); q.push(m); } } }
    assert.ok(bank && field, 'the lower court joins the far bank and the field round the outside');
  }
  floorCells = A.out;
  const area = A.out.length * G * G, lv = {}; for (const n of A.out) lv[n[2]] = (lv[n[2]] || 0) + 1;
  assert.ok(area >= 5200, `walkable floor ${area} m2 >= 5200 m2`);
  console.log(`flood fill ok in ${Date.now() - ft} ms: ${A.out.length} lava-free standing cells (${area} m2) from spawn 0; by height:`, Object.entries(lv).sort((p, q) => q[1] - p[1]).slice(0, 8).map(([h, n]) => `${h}:${n}`).join(' '));
}

// ---------- ring-outs: walking off the open edges falls below killY ----------
{
  const edgesOut = [['far bank, west edge', -44.8, -12, -1, 0], ['far bank, west edge S', -44.8, 17, -1, 0], ['far bank, north edge', -40, -29, 0, -1],
    ['off the end of the Vaitarani', -28, 19, 0, 1], ['east of the hall (between causeways)', 24.2, 8, 1, 0], ['east of the hall N', 24.2, -12, 1, 0],
    ['off the narrow causeway', 27.5, 20.5, 0, 1], ['field, east edge', 44.8, -2, 1, 0], ['field, north edge', 38, -27, 0, -1],
    ['court, south edge', 10, 43.5, 0, 1], ['court, south edge W', -28, 43.5, 0, 1], ['court, east end', 43.3, 36, 1, 0], ['court into the gap', 28, 30.2, 0, -1]];
  for (const [name, x, z, dx, dz] of edgesOut) {
    const b = { x, y: a.groundAt(x, z, 5) + 0.02, z, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
    assert.ok(b.y > -1.5, `${name}: starts on a floor (${b.y})`);
    let t = 0; for (; t < 6 && b.y >= a.killY; t += DT) { b.vx = dx * 6; b.vz = dz * 6; moveBody(b, C, DT); }
    assert.ok(b.y < a.killY, `${name}: a body walking off falls below killY (ended at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})`);
  }
  console.log('ring-out edges ok:', edgesOut.length);
}

// ---------- long sight lines at fighter height pass near cover (props count as cover) ----------
{
  const pts = [];
  for (let x = -45; x <= 45; x += 3) for (let z = -36; z <= 45; z += 3) { const g = a.groundAt(x, z, 3.2); if (g > -1 && Math.abs(a.groundAt(x, z, g + 0.3) - g) < 0.01 && Math.max(Math.abs(x), Math.abs(z)) > 7) pts.push([x, z, g]); }
  const cover = C.filter((c) => c.y1 - c.y0 >= 0.8);
  let long = 0, bad = 0, worst = '';
  for (let p = 0; p < pts.length; p++) for (let q = p + 1; q < pts.length; q++) {
    const [x0, z0, y0] = pts[p], [x1, z1, y1] = pts[q], L = Math.hypot(x1 - x0, z1 - z0); if (L <= 32) continue;
    const dx = (x1 - x0) / L, dz = (z1 - z0) / L, dy = (y1 - y0) / L;
    if (raycast(C, x0, y0 + 1.2, z0, dx, dy, dz, L)) continue;
    long++;
    let nearCover = false;
    for (let s = 1; s < L - 1 && !nearCover; s += 0.75) {
      const x = x0 + dx * s, z = z0 + dz * s, y = y0 + 1.2 + dy * s;
      for (const c of cover) { if (c.y1 < y - 0.6 || c.y0 > y + 0.3) continue; const ex = Math.max(c.x0 - x, 0, x - c.x1), ez = Math.max(c.z0 - z, 0, z - c.z1); if (ex * ex + ez * ez < 3 * 3) { nearCover = true; break; } }
    }
    if (!nearCover) { bad++; if (bad < 6) worst += ` [${x0},${z0} -> ${x1},${z1}]`; }
  }
  assert.ok(bad <= long * 0.01, `${bad} of ${long} long open sight lines pass no cover:${worst}`);
  console.log(`sight lines ok: ${long} clear lines longer than 32 m, ${bad} pass no cover within 3 m`);
}

// ---------- render budget and build time ----------
{
  scene.updateMatrixWorld(true);
  let draws = 0, tris = 0, propDraws = 0, propTris = 0; const byKind = {};
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine) || o.visible === false) return;
    let inProps = false; for (let p = o; p; p = p.parent) if (p === D.group) inProps = true;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1);
    if (inProps) { if (!o.isInstancedMesh || o.count > 0) propDraws++; propTris += n; return; }
    draws += Array.isArray(o.material) ? o.material.length : 1; tris += n;
    const k = o.isInstancedMesh ? 'instanced' : o.material.isShaderMaterial ? 'shader' : 'merged';
    byKind[k] = (byKind[k] || 0) + 1;
  });
  console.log(`budget: ${draws} draw calls without the props (${JSON.stringify(byKind)}), ${Math.round(tris)} triangles; props ${propDraws} calls, ${Math.round(propTris)} triangles`);
  assert.ok(draws < 90, `draw calls ${draws} < 90`);
  assert.ok(tris + propTris < 700000, `triangles ${tris + propTris} < 700k`);
  assert.ok(buildMs < 4000, `build ${buildMs} ms (node, no GPU) < 4 s`);
}

// ---------- 600 frames of update with fighters walking through debris: no throw, no NaN ----------
{
  const fighters = [{ b: { x: -34, y: 0.84, z: 0, vx: 3, vz: 0, r: 0.4, h: 1.8 }, alive: true }];
  D.hit(D.list.find((p) => p.kind === 'urn' && p.x < -30).id, 999, { x: -33, y: 1, z: -6, dx: 1, dy: 0, dz: 0 });
  for (let f = 0; f < 600; f++) { a.update(1 / 60, 3 + f / 60, fighters); fighters[0].b.x = -34 + Math.sin(f / 60) * 2; }
  a.follow(-12.3, 7.7); a.follow(0, 0);
  scene.updateMatrixWorld(true);
  let n = 0;
  scene.traverse((o) => {
    for (const v of o.matrixWorld.elements) assert.ok(Number.isFinite(v), 'NaN in matrixWorld of ' + o.type);
    if (o.isInstancedMesh) for (const v of o.instanceMatrix.array) assert.ok(Number.isFinite(v), 'NaN in instanceMatrix');
    if (o.isLight) assert.ok(Number.isFinite(o.intensity) && o.intensity >= 0, 'light intensity');
    n++;
  });
  a.resetBreakables();
  console.log('update x600 ok:', n, 'objects checked');
}

// ---------- picture stability (ROUND4 section 8): follow snaps to the texel of the box it has now; no coplanar faces ----------
{
  const s = a.sun, cam = s.shadow.camera, keep = [cam.left, cam.right, cam.top, cam.bottom, s.shadow.mapSize.x];
  for (const [half, map] of [[25, 2048], [35, 4096]]) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half }); s.shadow.mapSize.set(map, map);
    const t = half * 2 / map, d = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
    for (let k = 0; k < 40; k++) {
      a.follow(-40 + 80 * ((k * 0.618) % 1), -36 + 80 * ((k * 0.414 + 0.2) % 1));
      d.subVectors(s.position, s.target.position).normalize(); ax.set(0, 1, 0).cross(d).normalize(); ay.crossVectors(d, ax);
      const u = s.target.position.dot(ax) / t, v = s.target.position.dot(ay) / t;
      assert.ok(Math.abs(u - Math.round(u)) < 1e-3 && Math.abs(v - Math.round(v)) < 1e-3, `follow snaps to ${t.toFixed(4)} m texels (${u}, ${v})`);
    }
  }
  Object.assign(cam, { left: keep[0], right: keep[1], top: keep[2], bottom: keep[3] }); s.shadow.mapSize.set(keep[4], keep[4]); a.follow(0, 0);
  // no two meshes put upward faces within EPS of one plane over more than 0.75 m2 (bounding-rect overlap); props excluded
  const EPS = 0.004;
  a.group.updateMatrixWorld(true);
  const faces = [], M4 = new THREE.Matrix4(), P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let id = 0;
  a.group.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position) return;
    for (let p = o; p; p = p.parent) if (p === D.group) return;
    const me = id++, g = o.geometry, pos = g.attributes.position, ix = g.index, nt = (ix ? ix.count : pos.count) / 3;
    for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, M4); M4.premultiply(o.matrixWorld); } else M4.copy(o.matrixWorld);
      for (let f = 0; f < nt; f++) {
        for (let j = 0; j < 3; j++) P[j].fromBufferAttribute(pos, ix ? ix.getX(f * 3 + j) : f * 3 + j).applyMatrix4(M4);
        e1.subVectors(P[1], P[0]).cross(e2.subVectors(P[2], P[0])); const L = e1.length(); if (L < 2e-4 || e1.y / L < 0.9995) continue;
        faces.push([P[0].y, me, Math.min(P[0].x, P[1].x, P[2].x), Math.max(P[0].x, P[1].x, P[2].x), Math.min(P[0].z, P[1].z, P[2].z), Math.max(P[0].z, P[1].z, P[2].z)]);
      }
    }
  });
  faces.sort((p, q) => p[0] - q[0]); const over = new Map();
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length && faces[j][0] - faces[i][0] <= EPS; j++) {
    const p = faces[i], q = faces[j]; if (p[1] === q[1]) continue;
    const ox = Math.min(p[3], q[3]) - Math.max(p[2], q[2]), oz = Math.min(p[5], q[5]) - Math.max(p[4], q[4]); if (ox <= 0.02 || oz <= 0.02) continue;
    const k = `${Math.min(p[1], q[1])}/${Math.max(p[1], q[1])} y=${p[0].toFixed(3)}`; over.set(k, (over.get(k) || 0) + ox * oz);
  }
  const bad = [...over].filter(([, A]) => A > 0.75);
  assert.equal(bad.length, 0, 'coplanar upward faces (z-fighting): ' + bad.map(([k, A]) => `${k} ${A.toFixed(1)} m2`).join(', '));
  console.log(`picture stability ok: ${faces.length} upward faces, none within ${EPS * 1000} mm of another mesh's`);
}

// ---------- six AI fighters fight here (reported, not failed: bot behaviour belongs to bot.js) ----------
if (!process.env.FAST) {
  const { runMatch } = await import('./sim.mjs');
  const els = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
  for (const [i, mode] of [[0, 'ffa'], [1, 'teams']]) {
    const t = Date.now();
    try {
      const r = runMatch({ seed: 880001 + i * 7919, els, skills: [2, 2, 1, 2, 1, 2], mode, arena: 'naraka', maxSeconds: 45, validate: false });
      const c = r.counts || {};
      console.log(`bots (${mode}, 6 fighters, ${r.time.toFixed(0)} s sim in ${Date.now() - t} ms): ${r.koCount} KOs, ring-outs ${c['death.ringout'] || 0}, lava ${c['death.lava'] || 0}, stuck ${r.stuckSeconds} of ${Math.round(r.livingBotSeconds)} bot-seconds, idle max ${r.idleMax.toFixed(1)} s`);
    } catch (e) { console.log(`bots (${mode}): the sim did not run here: ${e.message.split('\n')[0]}`); }
  }
}

// ---------- top-down height map (1.5 m cells, north up) ----------
if (process.env.MAP) {
  const inL = (x, z) => a.lava.some((l) => x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1);
  const ch = (h, x, z) => h === -Infinity || h < -2 ? ' ' : inL(x, z) && h < 0 ? '*' : h < -0.6 ? '_' : h < -0.1 ? '~' : h < 0.2 ? '.' : h < 0.45 ? ':' : h < 0.9 ? ',' : h < 1.5 ? 'o' : h < 2.2 ? '2' : h < 2.7 ? '=' : h < 9.5 ? String(Math.min(9, Math.round(h))) : '#';
  console.log('\nheight map (x -48..48, z -40 top .. 48 bottom; " " void, * lava, ~ river, _ court, . floor, , bank, o cover to 1.5 m, = dais 2.5, digits metres)');
  for (let z = -40; z < 48; z += 1.5) { let row = ''; for (let x = -48; x < 48; x += 1) row += ch(a.groundAt(x + 0.5, z + 0.5, 12), x + 0.5, z + 0.5); console.log(String(z).padStart(6) + row); }
}
console.log('\nALL NARAKA ARENA TESTS PASSED');
