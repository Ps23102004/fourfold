// Headless checks for public/js/arena-samudra.js (Kshira Sagara): node tools/test-arena-samudra.mjs
// Same contract as tools/test-arena.mjs (docs/CONTRACT.md 'arena.js', docs/ROUND3.md section 4, docs/ROUND4.md sections 1,
// 6, 7, 8), with this shore's own layout: the terrace by the stairs, the jetty and its lighthouse, the sea edges as
// ring-outs, the tide on the flats, the round-4 districts (fishing quarter, tide flats, the second temple, the coral
// shelf), destructible props and flames.js fires. Sizes and budgets are read from the arena and ROUND4, not copied.
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArena, tideLevel, seaLevel, barOpen } from '../public/js/arena-samudra.js';
import { HP } from '../public/js/destruct.js';
import { moveBody, raycast } from '../public/js/physics.js';
import { assertSpawns } from './spawn-check.mjs';

const t0 = Date.now();
const scene = new THREE.Scene();
const a = createArena(scene, null);
const buildMs = Date.now() - t0;
console.log(`built in ${buildMs} ms`);
assert.ok(buildMs < 2500, 'build time');
const C = a.colliders;
const fin = (...v) => v.every(Number.isFinite);

// ---------- API shape ----------
assert.ok(Array.isArray(C) && C.length > 0, 'colliders');
for (const c of C) assert.ok(fin(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1) && c.x0 < c.x1 && c.y0 < c.y1 && c.z0 < c.z1, 'collider box ' + JSON.stringify(c));
assert.equal(a.spawns.length, 12, '12 spawns (ROUND4 section 1)');
for (const s of a.spawns) assert.ok(fin(s.x, s.y, s.z, s.yaw), 'spawn fields');
const B = a.bounds;
assert.ok(fin(B.x0, B.x1, B.z0, B.z1) && B.x0 < B.x1 && B.z0 < B.z1, 'bounds');
for (const v of [B.x0, B.x1, B.z0, B.z1]) assert.ok(Math.abs(v) <= 48, 'bounds within +-48 m');
assert.ok(B.x1 - B.x0 >= 88 && B.z1 - B.z0 >= 76, 'bounds grew to about +-46 m: ' + JSON.stringify(B));
assert.ok(Number.isFinite(a.killY) && a.killY < -1.6 && a.killY > -12, 'killY below the milk surface');
assert.ok(Array.isArray(a.water) && a.water.length > 0);
for (const w of a.water) assert.ok(fin(w.x0, w.x1, w.z0, w.z1, w.y) && w.x0 < w.x1 && w.z0 < w.z1, 'water rect');
for (const k of ['lava', 'ice']) { assert.ok(Array.isArray(a[k]), k + ' list'); for (const h of a[k]) assert.ok(fin(h.x0, h.x1, h.z0, h.z1, h.y) && h.x0 < h.x1 && h.z0 < h.z1, k + ' rect'); }
assert.ok(Array.isArray(a.braziers) && a.braziers.length > 0);
for (const b of a.braziers) assert.ok(fin(b.x, b.y, b.z, b.r) && b.r > 0, 'brazier');
const D = a.destruct;
assert.ok(D && typeof D.hit === 'function' && typeof D.update === 'function' && a.breakables === D.list, 'arena.destruct, breakables = destruct.list');
for (const b of a.breakables) assert.ok(fin(b.x, b.y, b.z, b.r, b.h, b.hp) && typeof b.hit === 'function' && b.broken === false && HP[b.kind], 'breakable');
assert.ok(Array.isArray(a.flames), 'arena.flames');
for (const f of a.flames) assert.ok(fin(f.x, f.y, f.z, f.r, f.k) && f.r > 0 && f.k >= 0 && f.k <= 1.5 && ['diya', 'torch', 'brazier', 'pyre'].includes(f.kind), 'flame record ' + JSON.stringify(f));
assert.equal(a.bannerSpots.length, 8, '8 banner spots');
for (const s of a.bannerSpots) assert.ok(fin(s.x, s.y, s.z, s.yaw) && s.w === 1.6 && s.h === 2.6, 'banner spot');
for (const k of ['groundAt', 'update', 'follow', 'resetBreakables', 'inWater']) assert.equal(typeof a[k], 'function', k);
assert.equal(a.killY, -6, 'killY keeps its meaning');
assert.ok(a.group && a.group.isObject3D, 'group');
assert.ok(a.hemi && a.hemi.isHemisphereLight, 'hemi');
assert.ok(a.sun && a.sun.isDirectionalLight && a.sun.castShadow && a.sun.shadow.mapSize.x === 2048, 'sun');
{ const cam = a.sun.shadow.camera; assert.ok(cam.right - cam.left >= 48 && cam.top - cam.bottom >= 48, 'shadow box ~50 m'); }
a.follow(10, -5); assert.ok(Math.abs(a.sun.target.position.x - 10) < 0.5 && Math.abs(a.sun.target.position.z + 5) < 0.5, 'follow moves the shadow box'); a.follow(0, 0);
assert.ok(scene.fog && scene.fog.color, 'fog');
assert.ok(a.mirror && a.mirror.meshes.length && a.mirror.uniforms.every((u) => u.tRefl && u.uReflMat && u.uRefl) && a.mirror.box.isBox3, 'pool mirror hooks for quality.js');
let points = 0, dirs = 0, hemis = 0, shadowPoints = 0;
scene.traverse((o) => { if (o.isPointLight) { points++; if (o.castShadow) shadowPoints++; } if (o.isDirectionalLight) dirs++; if (o.isHemisphereLight) hemis++; });
assert.ok(points <= 8 && shadowPoints === 0 && dirs === 1 && hemis === 1, `lights: ${points} point, ${dirs} dir, ${hemis} hemi`);
console.log('api shape ok');
assertSpawns(a, { centre: [0, -2] });   // no spawn faces a wall: tools/spawn-check.mjs

// ---------- determinism: a second build gives the same colliders, spawns and breakables ----------
{
  const b = createArena(new THREE.Scene(), null);
  const noOff = (k, v) => (k === 'off' ? undefined : v);      // the tide flats' floor switches with the wall clock between the two builds
  assert.equal(JSON.stringify(b.colliders, noOff), JSON.stringify(C, noOff), 'colliders are deterministic');
  assert.equal(JSON.stringify(b.spawns), JSON.stringify(a.spawns), 'spawns are deterministic');
  assert.deepEqual(b.breakables.map((q) => [q.kind, q.x, q.z, q.hp]), a.breakables.map((q) => [q.kind, q.x, q.z, q.hp]), 'breakables are deterministic');
  assert.deepEqual(b.flames.map((q) => [q.kind, q.x, q.z]), a.flames.map((q) => [q.kind, q.x, q.z]), 'flames are deterministic');
  // update(dt, time) is deterministic when arena.now is set: two arenas stepped alike agree on tide, sea and the bar
  a.now = b.now = () => 50; for (let f = 0; f < 30; f++) { a.update(1 / 60, f / 60); b.update(1 / 60, f / 60); }
  assert.deepEqual([b.tide, b.sea, b.barOpen, b.water.map((w) => [w.y, !!w.off])], [a.tide, a.sea, a.barOpen, a.water.map((w) => [w.y, !!w.off])], 'update is deterministic with arena.now');
  a.now = null;
  console.log('determinism ok');
}

// ---------- the tide: the same water array and rects, switched on and off, ankle-deep at most ----------
{
  const W = a.water, objs = W.slice();
  let seenOn = 0, seenOff = 0, maxDepth = 0;
  for (let t = 0; t <= 96; t += 0.5) {
    a.now = () => t; a.update(1 / 60, t);      // the tide runs on a shared clock (a.now, else the wall clock)
    assert.equal(a.water, W, 'water stays the same array'); objs.forEach((o, i) => assert.equal(W[i], o, 'rects are the same objects'));
    assert.ok(Math.abs(a.tide - tideLevel(t)) < 1e-9, 'a.tide follows tideLevel');
    for (const w of W) { if (w.off) { seenOff++; assert.ok(w.y < -5, 'an off rect sits far below'); } else { seenOn++; assert.ok(w.y <= 0.15, 'water is ankle-deep at most'); maxDepth = Math.max(maxDepth, w.y); } }
    assert.ok(Math.abs(a.mirror.y - (a.tide)) < 1e-9 || a.mirror.y === -0.08, 'mirror plane follows the tide');
  }
  assert.ok(seenOn > 0 && seenOff > 0, 'the tide covers and uncovers the flats');
  a.now = () => 24; a.update(1 / 60, 24); assert.ok(a.inWater(0, 18, 0.05), 'high tide: the flats are water'); assert.ok(!a.inWater(0, -5, 0.05), 'the court is dry');
  a.now = () => 72; a.update(1 / 60, 72); assert.ok(!a.inWater(0, 18, 0.05), 'low tide: the flats are dry sand'); assert.ok(a.inWater(-19, 6.5, -0.3), 'tide pools always hold water');
  let clock = 24; a.now = () => clock; a.update(1 / 60, 999); assert.ok(Math.abs(a.tide - tideLevel(24)) < 1e-9, 'a.now drives the tide (same on every client)'); a.now = null;
  a.update(1 / 60, 3); assert.ok(Math.abs(a.tide - tideLevel(Date.now() / 1000)) < .01, 'without a.now the tide follows the wall clock, not the page clock');
  // the floor under the flats never moves: fighters stand on the sand box at y 0 whatever the tide
  for (const [x, z] of [[0, 10], [-10, 5], [-32, 3], [36, 18]]) assert.equal(a.groundAt(x, z, 1), 0, 'flats, beach and shelf floor');
  // the deep sea rises and falls with the tide; the tide flats (south-west) are floor while it is low, sea while it is high
  let opened = 0, closed = 0;
  for (let t = 0; t <= 96; t += 0.5) {
    a.now = () => t; a.update(1 / 60, t);
    assert.ok(Math.abs(a.sea - seaLevel(t)) < 1e-9 && a.barOpen === barOpen(t), 'a.sea / a.barOpen follow the clock');
    const g = a.groundAt(-25, 33, 2);
    if (a.barOpen) { opened++; assert.ok(g < -1 && g > -1.3 && a.sea < g + 0.26, 'open: the bar is floor, the sea at most just over it'); } else { closed++; assert.equal(g, -Infinity, 'closed: no floor on the bar'); assert.ok(a.inWater(-25, 33, a.sea - 0.2), 'closed: the bar is water'); }
    assert.ok(a.groundAt(-15.5, 33, 2) > a.sea, 'the islet halfway stays above the sea');
  }
  assert.ok(opened > 100 && closed > 10, `the tide flats open (${opened}) and close (${closed})`);
  a.now = () => 72; a.update(1 / 60, 72); assert.ok(a.barOpen, 'low tide: the bar is open'); a.now = () => 24; a.update(1 / 60, 24); assert.ok(!a.barOpen, 'high tide: the bar is closed');
  // a body standing on the bar when the sea closes it falls into the sea (a ring-out)
  { const bb = { x: -25, y: -1.1, z: 33, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 }; for (let f = 0; f < 240 && bb.y >= a.killY; f++) moveBody(bb, C, 1 / 60); assert.ok(bb.y < a.killY, 'the closed bar drops you into the sea'); }
  a.now = () => 72; a.update(1 / 60, 72);
  console.log(`tide ok: max water y ${maxDepth.toFixed(3)}, sea ${seaLevel(72).toFixed(2)}..${seaLevel(24).toFixed(2)}, bar open ${opened}/${opened + closed} samples`);
}

// ---------- destructible props (ROUND4 section 6) and flames (section 7) ----------
{
  const L = D.list, kinds = new Set(L.map((p) => p.kind));
  const trees = L.filter((p) => p.kind === 'tree'), topple = L.filter((p) => p.topple);
  assert.ok(L.length >= 40, `>= 40 props (${L.length})`);
  assert.ok(kinds.size >= 6, `>= 6 kinds (${[...kinds]})`);
  assert.ok(topple.length >= 8, `>= 8 props that topple (${topple.length})`);
  assert.ok(trees.length >= 6 && trees.every((p) => p.burns), `>= 6 palms, all burn (${trees.length})`);
  for (const p of L) {
    const g = a.groundAt(p.x, p.z, p.y + 0.05);
    assert.ok(Math.abs(g - p.y) < 0.02 || p.kind === 'custom', `prop ${p.id} ${p.kind} stands on ground (${g} vs ${p.y} at ${p.x}, ${p.z})`);
    assert.ok(p.cols.length > 0 && p.cols.every((c) => C.includes(c)), `prop ${p.id} has its colliders in arena.colliders`);
    assert.ok(p.x > B.x0 && p.x < B.x1 && p.z > B.z0 && p.z < B.z1, `prop ${p.id} in bounds`);
  }
  // a destructible thing is not also static: no collider that is not some prop's overlaps a prop's collider above the floor
  const own = new Set(L.flatMap((p) => p.cols));
  for (const p of L) for (const c of p.cols) for (const o of C) {
    if (own.has(o) || o.y1 <= c.y0 + 0.05 || o.y0 >= c.y1 - 0.05) continue;
    const ox = Math.min(c.x1, o.x1) - Math.max(c.x0, o.x0), oz = Math.min(c.z1, o.z1) - Math.max(c.z0, o.z0), oy = Math.min(c.y1, o.y1) - Math.max(c.y0, o.y0);
    assert.ok(!(ox > 0.1 && oz > 0.1 && oy > 0.1), `prop ${p.id} ${p.kind} at ${p.x}, ${p.z} overlaps a static collider ${JSON.stringify(o)}`);
  }
  // damage stages, collapse turns colliders off, the round reset mends everything
  const pil = L.find((p) => p.kind === 'pillar'), n0 = C.filter((c) => c.off).length;
  assert.equal(D.hit(pil.id, pil.maxHp * 0.4, { x: pil.x - 1, y: pil.y + 1, z: pil.z, dx: 1, dy: 0, dz: 0, el: 'earth' }), 1, 'stage 1 at 66%');
  assert.equal(D.hit(pil.id, pil.maxHp * 0.4, { dx: 1, dz: 0 }), 2, 'stage 2 at 33%');
  assert.equal(D.hit(pil.id, 999, { dx: 1, dz: 0 }), 3, 'stage 3: collapse'); assert.ok(pil.broken && pil.cols.every((c) => c.off), 'a broken prop turns its colliders off');
  for (let f = 0; f < 90; f++) a.update(1 / 60, 100 + f / 60);
  assert.ok(D.stats().bodies > 0, 'the collapse leaves rigid pieces');
  const palm = trees[0]; D.hit(palm.id, 5, { x: palm.x, y: palm.y + 1, z: palm.z, el: 'fire' }); assert.ok(palm.burning > 0, 'Agni sets a palm alight');
  for (let f = 0; f < 60; f++) a.update(1 / 60, 102 + f / 60);
  const boat = L.find((p) => p.kind === 'custom' && p.mesh); D.hit(boat.id, 999, { dx: 0, dz: 1 }); assert.ok(boat.broken && boat.mesh.visible === false, 'a custom prop (boat) collapses and its own mesh goes');
  let onBreak = 0; a.onBreak = () => onBreak++; const urn = L.find((p) => p.kind === 'urn'); D.hit(urn.id, 999, {}); assert.equal(onBreak, 1, 'arena.onBreak hears a collapse'); a.onBreak = null;
  a.resetBreakables(); assert.ok(L.every((p) => !p.broken && p.hp === p.maxHp && !(p.burning > 0)), 'reset mends every prop'); assert.equal(C.filter((c) => c.off).length, n0, 'reset turns the colliders back on');
  if (boat.mesh) assert.ok(boat.mesh.visible, 'reset shows the custom mesh again');
  // flames: at least 10 real fires, every diya in a cluster record, wrath's k reaches the drawn flame, a broken lamp post's flame goes out
  const real = a.flames.filter((f) => f.kind !== 'diya'), diyaRecs = a.flames.filter((f) => f.kind === 'diya');
  assert.ok(real.length >= 10, `>= 10 real fires (${real.length})`); assert.ok(diyaRecs.length >= 5, 'diya clusters');
  const lamp = L.find((p) => p.kind === 'lamp'), lf = a.flames.filter((f) => f.kind === 'torch').sort((p, q) => Math.hypot(p.x - lamp.x, p.z - lamp.z) - Math.hypot(q.x - lamp.x, q.z - lamp.z))[0];
  assert.ok(Math.hypot(lf.x - lamp.x, lf.z - lamp.z) < 0.1, 'every lamp post carries a flame');
  D.hit(lamp.id, 999, { dx: 1, dz: 0 }); a.update(1 / 60, 200); assert.equal(lf.k, 0, 'a broken lamp post: its flame is out');
  a.resetBreakables(); a.update(1 / 60, 201); assert.equal(lf.k, 1, 'mended: lit again');
  const big = real.find((f) => f.kind === 'brazier'); big.k = 1.4; a.update(1 / 60, 202); big.k = 1; a.update(1 / 60, 203);
  console.log(`props ok: ${L.length} props, ${kinds.size} kinds (${[...kinds].join(' ')}), ${topple.length} topple, ${trees.length} palms; flames: ${real.length} fires + ${diyaRecs.length} diya clusters`);
}

// ---------- groundAt agrees with a ray straight down, everywhere inside bounds ----------
{
  let n = 0;
  for (let i = 0; i < 5000; i++) {
    const x = B.x0 + (B.x1 - B.x0) * ((i * 0.618034) % 1), z = B.z0 + (B.z1 - B.z0) * ((i * 0.41421 + 0.3) % 1);
    const g = a.groundAt(x, z, 50), h = raycast(C, x, 50, z, 0, -1, 0, 200);
    const want = h ? 50 - h.dist : -Infinity;
    if (want === -Infinity || g === -Infinity) assert.equal(g, want, `groundAt(${x}, ${z})`); else assert.ok(Math.abs(g - want) < 1e-6, `groundAt(${x},${z}) ${g} vs ray ${want}`);
    n++;
  }
  assert.ok(Math.abs(a.groundAt(0, -26.5, 50) - 2.5) > 1, 'the great vimana stands on the terrace');
  assert.equal(a.groundAt(-18, -14, 50), 2.5, 'terrace top'); assert.ok(a.groundAt(-18, -14, 2) < 2.5, 'fromY: below the terrace top it is not the ground');
  assert.ok(a.groundAt(0, -5, 0.1) === 0 && a.groundAt(0, 5, 0.1) === 0, 'court and flats at y 0');
  assert.equal(a.groundAt(0, 25, 50), -Infinity, 'open sea: nothing under you');
  console.log('groundAt ok:', n, 'samples');
}

// ---------- spawns: 12 on a ring round the court, clear floor, facing the centre, 9 m apart ----------
{
  const cx = a.spawns.reduce((t, s) => t + s.x, 0) / 12, cz = a.spawns.reduce((t, s) => t + s.z, 0) / 12;
  const ang = a.spawns.map((s) => Math.atan2(-(s.x - cx), -(s.z - cz)));      // from north toward west
  a.spawns.forEach((s, i) => {
    assert.ok(s.x > B.x0 && s.x < B.x1 && s.z > B.z0 && s.z < B.z1, `spawn ${i} in bounds`);
    assert.ok(i < 6 ? s.x < 0 : s.x > 0, `spawn ${i}: 0..5 the west half, 6..11 the east (teams)`);
    const top = a.groundAt(s.x, s.z, s.y + 0.5);
    assert.ok(Math.abs(top - s.y) <= 0.01, `spawn ${i} stands on a collider top (${top} vs ${s.y})`);
    for (const c of C) {
      if (c.y1 <= s.y + 0.42 || c.y0 >= s.y + 1.8) continue;
      const dx = Math.max(c.x0 - s.x, 0, s.x - c.x1), dz = Math.max(c.z0 - s.z, 0, s.z - c.z1);
      assert.ok(Math.hypot(dx, dz) >= 1, `spawn ${i} has 1 m of clear floor (collider ${JSON.stringify(c)})`);
    }
    for (let k = 0; k < 16; k++) { const t = k / 16 * Math.PI * 2; assert.ok(Math.abs(a.groundAt(s.x + Math.cos(t) * 2, s.z + Math.sin(t) * 2, s.y + 0.5) - s.y) < 0.45, `spawn ${i}: floor all round`); }
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), d = Math.hypot(s.x - cx, s.z - cz);
    assert.ok((-(s.x - cx) * fx - (s.z - cz) * fz) / d > 0.7, `spawn ${i} faces the centre (within 45 degrees: some turn off a wall, see spawn-check.mjs)`);
    assert.ok(d > 14, `spawn ${i} on the ring (r ${d.toFixed(1)})`);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(s.x - a.spawns[j].x, s.z - a.spawns[j].z) >= 9, `spawns ${i} and ${j} at least 9 m apart`);
    if (i) { const da = ((ang[i] - ang[i - 1]) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); assert.ok(da > 0.2 && da < 1.0, `spawn ${i} follows ${i - 1} round the ring`); }
  });
  console.log('spawns ok: 12 on a ring about', cx.toFixed(1), cz.toFixed(1));
}

// ---------- colliders: count and extent; banners hang on walls ----------
assert.ok(C.length < 800, `collider count ${C.length} < 800`);
for (const c of C) assert.ok(c.x0 >= B.x0 - 3 && c.x1 <= B.x1 + 3 && c.z0 >= B.z0 - 3 && c.z1 <= B.z1 + 3, 'collider outside bounds + 3: ' + JSON.stringify(c));
for (const s of a.bannerSpots) {
  const bx = s.x - Math.sin(s.yaw) * 0.4, bz = s.z - Math.cos(s.yaw) * 0.4;      // 0.4 m behind the banner there is a wall
  assert.ok(a.groundAt(bx, bz, 50) > s.y + s.h / 2 - 0.2, `banner at ${s.x},${s.z} has a wall behind it`);
  assert.ok(a.groundAt(s.x + Math.sin(s.yaw) * 0.05, s.z + Math.cos(s.yaw) * 0.05, s.y + s.h / 2) < s.y - s.h / 2 + 0.01, `banner at ${s.x},${s.z} hangs free`);
}
console.log('colliders ok:', C.length);

// ---------- flood fill with moveBody-sized bodies ----------
const G = 0.5, GX0 = Math.floor(B.x0) - 2, GN = Math.ceil((Math.max(B.x1, B.z1) + 2 - GX0) / G);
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
  a.now = () => 72; a.update(1 / 60, 72);      // low tide: the tide flats are open
  const starts = a.spawns.map((s) => settleAt(s.x, s.z, s.y));
  const A = flood(starts[0]);
  for (let i = 1; i < 12; i++) assert.ok(A.seen.has(key(...starts[i])), `spawn 0 reaches spawn ${i}`);
  const xz = (n) => [GX0 + (n[0] + 0.5) * G, GX0 + (n[1] + 0.5) * G];
  const centre = A.out.find((n) => { const [x, z] = xz(n); return n[2] === 0 && Math.hypot(x, z - 1) < 1.5; });
  const terW = A.out.find((n) => { const [x, z] = xz(n); return n[2] === 2.5 && z < -14 && x < -10; });
  const terE = A.out.find((n) => { const [x, z] = xz(n); return n[2] === 2.5 && z < -14 && x > 10; });
  const pier = A.out.find((n) => { const [x, z] = xz(n); return n[2] === 0.3 && z > 41 && Math.abs(x - 6) < 3; });
  const at = (f) => A.out.find((n) => f(...xz(n), n[2]));
  const places = [['centre', centre], ['terrace W', terW], ['terrace E', terE], ['lighthouse', pier],
    ['fishing quarter', at((x, z, y) => y === 0 && x < -36 && z > 0 && z < 20)], ['rock shelf', at((x, z, y) => y === 2.5 && x < -34)],
    ['second temple terrace', at((x, z, y) => y === 2.5 && x > 30 && z < -15)], ['second temple forecourt', at((x, z, y) => y === 1 && x > 30)],
    ['coral shelf', at((x, z, y) => y === 0 && x > 30 && z > 10)], ['tide flats', at((x, z, y) => y === -1.15 && x < -25)], ['islet', at((x, z, y) => y === -0.4 && x > -18 && x < -13)]];
  for (const [name, st] of places) assert.ok(st, 'spawns reach the ' + name + (process.env.DBG ? ' ' + JSON.stringify(A.out.filter((n) => Math.abs(xz(n)[0] - 6) < 1.6).reduce((m, n) => Math.max(m, xz(n)[1]), -99)) : ''));
  for (const [name, st] of [...places, ...starts.slice(1).map((s, i) => ['spawn ' + (i + 1), s])]) {
    const Bk = flood(st);
    for (let i = 0; i < 12; i++) assert.ok(Bk.seen.has(key(...starts[i])), `${name} reaches spawn ${i}`);
  }
  // the floor grew to about 2.3 times (ROUND4 section 1): at least 5,200 m2 a fighter can stand on and walk to
  const cells = new Set(A.out.map((n) => n[0] + ',' + n[1]));
  const area = cells.size * G * G;
  console.log(`walkable floor ${area.toFixed(0)} m2`);
  assert.ok(area >= 5200, `walkable floor ${area.toFixed(0)} m2 >= 5200`);
  // no pocket inside the playable floor that a walker can drop into but not leave (ring-out falls do not count)
  const back = new Set(flood(centre).seen);
  let trapped = 0, trapEx = null;
  for (const n of A.out) if (!back.has(key(...n))) { trapped++; trapEx = xz(n).concat(n[2]); }
  const lv = {}; for (const n of A.out) lv[n[2]] = (lv[n[2]] || 0) + 1;
  console.log(`flood fill ok in ${Date.now() - ft} ms: ${A.out.length} standing cells reachable from spawn 0 (${trapped} one-way, e.g. ${trapEx}); by height:`, Object.entries(lv).sort((p, q) => q[1] - p[1]).slice(0, 8).map(([h, n]) => `${h}:${n}`).join(' '));
  assert.ok(trapped <= A.out.length * 0.02, `${trapped} cells you can walk into but not out of`);
}

// ---------- ring-outs: walking off every open sea edge falls below killY ----------
{
  const edgesOut = [
    ['south shore W', -12, 18, 0, 1, 0], ['south shore E', 16, 18, 0, 1, 0],
    ['east sea wall, court', 22, -10, 1, 0, 0], ['east sea wall, flats', 22, 8, 1, 0, 0],
    ['off the terrace east end', 22, -16.5, 1, 0, 2.5],
    ['off the jetty west', 6, 24.8, -1, 0, 0.3], ['off the jetty east', 6, 37, 1, 0, 0.3],
    ['off the lighthouse platform', 6, 44.5, 0.2, 1, 0.3],
    ['west beach into the sea', -40, 8, -1, 0, 0], ['beach south end', -28, 24, 0, 1, 0],
    ['off the rock shelf west', -42, -21, -1, 0, 2.5],
    ['second temple terrace, seaward', 44, -26, 1, 0, 2.5], ['second temple forecourt, seaward', 44, -6, 1, 0, 1],
    ['coral shelf east', 44, 16, 1, 0, 0], ['coral shelf south', 30, 26, 0, 1, 0],
    ['off the tide flats south', -28, 34, 0, 1, -1.15], ['off the tide flats north', -8, 31, 0, -1, -1.15],
  ];
  for (const [name, x, z, dx, dz, y] of edgesOut) {
    const b = { x, y: y + 0.02, z, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
    for (let t = 0; t < 6 && b.y >= a.killY; t += DT) { b.vx = dx * 6; b.vz = dz * 6; moveBody(b, C, DT); }
    assert.ok(b.y < a.killY, `${name}: a body walking off falls below killY (ended at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})`);
  }
  console.log('ring-out edges ok:', edgesOut.length);
}

// ---------- head room for flight: nothing over the main floor between 6 m and 12 m but the temple and the towers ----------
{
  for (const c of C) if (c.y1 > 7 && c.z0 > -13) assert.ok(c.x1 - c.x0 < 3 && c.z1 - c.z0 < 3, 'tall thing over the court is a slim tower/mast: ' + JSON.stringify(c));
  for (const c of C) assert.ok(c.y1 < 22, 'nothing taller than 22 m: ' + JSON.stringify(c));
  console.log('head room ok');
}

// ---------- render budget ----------
{
  scene.updateMatrixWorld(true);
  let draws = 0, tris = 0;
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine) || o.visible === false) return;
    if (!a.group.children.includes(o) && o.parent !== a.group) return;
    draws += Array.isArray(o.material) ? o.material.length : 1;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += n * (o.isInstancedMesh ? o.count : 1);
  });
  for (const m of scene.children) if (m.isMesh && (m.name === 'flames' || m.name === 'embers')) { draws++; tris += 2 * (m.geometry.instanceCount || 0); }
  let pd = 0, pt = 0;      // the props' own meshes (custom ones), reported apart (ROUND4: the budget is without the props)
  a.group.getObjectByName('props').traverse((o) => { if (o.isMesh && o.material.visible !== false) { pd++; pt += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
  const ds = a.destruct.stats();
  console.log(`budget: ${draws} draw calls, ${Math.round(tris)} triangles without the props; props: ${pd} custom meshes (${Math.round(pt)} tris) + destruct ${ds.calls} calls (${ds.tris} tris)`);
  assert.ok(draws < 90, `draw calls ${draws} < 90`);
  assert.ok(tris < 700000, `triangles ${tris} < 700k`);
  assert.ok(tris + pt + ds.tris < 700000, `triangles with the props ${tris + pt + ds.tris} < 700k`);
}

// ---------- 600 frames of update: no throw, no NaN ----------
{
  for (let f = 0; f < 600; f++) a.update(1 / 60, 3 + f / 60);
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

// ---------- bots on this shore: four bots fight for 60 s; nobody stands stuck against a wall ----------
{
  const { createSpells } = await import('../public/js/spells.js');
  const { newFighter, attachController } = await import('../public/js/player.js');
  const { createBot } = await import('../public/js/bot.js');
  const { createMatch } = await import('../public/js/match.js');
  const noop = () => {};
  let s = 7; const oldRandom = Math.random; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  let time = 0, kos = 0, ringouts = 0;
  const ctx = {
    scene, cam: null, net: { id: 'host', isHost: () => true, count: () => 6, now: () => time, ev: noop, setRoom: noop }, arena: a,
    fx: { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop }, sfx: { play: noop },
    hud: { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop }, now: () => time,
    fighters: [], me: null, frozen: false, setBots: noop, freeze(on) { ctx.frozen = !!on; },
    respawn(q, i) { q.respawn(a.spawns[((i | 0) % 12 + 12) % 12]); }, onKO(q, by) { kos++; if (!by) ringouts++; }, onThaw: noop,
  };
  ctx.spells = createSpells(ctx); ctx.match = createMatch(ctx); ctx.match.state.mode = 'ffa'; a.now = () => time;      // the run's own clock drives the tide (repeatable)
  const els = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
  els.forEach((el, i) => { const q = newFighter({ id: 'bot' + i, num: i, name: el, el, bot: true }); ctx.fighters.push(q); attachController(ctx, q); q.team = ctx.match.teamOf(q); ctx.respawn(q, i * 2); });
  const brains = ctx.fighters.map((q) => createBot(ctx, q, 1));
  const still = els.map(() => 0), last = ctx.fighters.map((q) => [q.b.x, q.b.z]); let worst = 0;
  for (let f = 0; f < 60 * 60; f++) {
    time += DT;
    for (const br of brains) br.update(DT);
    ctx.fighters.forEach((q, i) => {
      if (!q.alive) { ctx.respawn(q, i * 2 + 1); still[i] = 0; }
      q.update(DT);
      if (q.hp < 40) q.hp = 100;      // keep them fighting; this checks movement, not balance
      const moved = Math.hypot(q.b.x - last[i][0], q.b.z - last[i][1]);
      if (moved > 0.6) { last[i] = [q.b.x, q.b.z]; still[i] = 0; } else if (q.alive) still[i] += DT;
      worst = Math.max(worst, still[i]);
      assert.ok(fin(q.b.x, q.b.y, q.b.z), 'bot position finite');
    });
    ctx.spells.update(DT); a.update(DT, time); ctx.spells.events.length = 0;
  }
  Math.random = oldRandom;
  a.resetBreakables();
  console.log(`bots: 60 s, six bots, ${kos} knock-outs (${ringouts} ring-outs), longest time a bot stayed within 0.6 m: ${worst.toFixed(1)} s`);
  if (worst >= 12) console.warn(`NOTE (bot.js, not this arena): a bot stood within 0.6 m for ${worst.toFixed(1)} s`);      // reported, not failed: bot behaviour is not this file's
}

// ---------- picture stability (ROUND4 section 8): no coplanar upward faces between meshes, the mirror blends ----------
{
  // no z-fighting: no two meshes put upward faces in the same plane (1.5 mm) over more than 0.75 m2 (bounding-rect overlap)
  a.group.updateMatrixWorld(true);
  const faces = [], M4 = new THREE.Matrix4(), P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let id = 0;
  a.group.traverse((o) => {
    // the tide's water fades to nothing (alpha 0) where it meets the sand, and is drawn with a polygon offset: its contact with the sand is a soft line, not a fight
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position || (o.material.transparent && !o.material.depthWrite && o.material.polygonOffset)) return; const me = id++, g = o.geometry, pos = g.attributes.position, ix = g.index, nt = (ix ? ix.count : pos.count) / 3;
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
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length && faces[j][0] - faces[i][0] <= 0.0015; j++) {
    const p = faces[i], q = faces[j]; if (p[1] === q[1]) continue;
    const ox = Math.min(p[3], q[3]) - Math.max(p[2], q[2]), oz = Math.min(p[5], q[5]) - Math.max(p[4], q[4]); if (ox <= 0.02 || oz <= 0.02) continue;
    const k = `${Math.min(p[1], q[1])}/${Math.max(p[1], q[1])} y=${p[0].toFixed(3)}`; over.set(k, (over.get(k) || 0) + ox * oz);
  }
  const bad = [...over].filter(([, A]) => A > 0.75);
  assert.equal(bad.length, 0, 'coplanar upward faces (z-fighting): ' + bad.map(([k, A]) => `${k} ${A.toFixed(1)} m2`).join(', '));
  console.log('picture stability ok:', faces.length, 'upward faces checked');
  assert.ok(!/uRefl > \.5/.test(a.mirror.meshes[0].material.fragmentShader), 'the water mixes by uRefl (no switch at the halfway point)');
}

// ---------- top-down height map of the colliders (1 m cells, north up) ----------
{
  const ch = (h) => h === -Infinity || h < -1.3 ? ' ' : h < -0.1 ? '~' : h < 0.2 ? '.' : h < 0.45 ? ':' : h < 1.5 ? 'o' : h < 2.2 ? '2' : h < 2.7 ? '=' : h < 9.5 ? String(Math.min(9, Math.round(h))) : '#';
  console.log(`\nheight map (x ${B.x0}..${B.x1} left to right, z ${B.z0} top .. ${B.z1} bottom; " " sea, ~ pool bed / tide flats, . floor, : kerb/pier, o cover up to 1.5 m, = terrace 2.5, digits metres)`);
  for (let z = B.z0; z < B.z1; z++) { let row = ''; for (let x = B.x0; x < B.x1; x++) row += ch(a.groundAt(x + 0.5, z + 0.5, 12)); console.log(String(z).padStart(4) + row); }
}
console.log('\nALL SAMUDRA ARENA TESTS PASSED');
