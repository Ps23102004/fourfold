// Headless checks for public/js/arena.js (the mountain mandir): node tools/test-arena.mjs
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArena } from '../public/js/arena.js';
import { HP } from '../public/js/destruct.js';
import { moveBody, raycast } from '../public/js/physics.js';
import { assertSpawns } from './spawn-check.mjs';

const t0 = Date.now();
const scene = new THREE.Scene();
const a = createArena(scene, null);
console.log(`built in ${Date.now() - t0} ms`);
const C = a.colliders, D = a.destruct;
const fin = (...v) => v.every(Number.isFinite);
const propCols = new Set(); for (const p of D.list) for (const c of p.cols) propCols.add(c);
const S = C.filter((c) => !propCols.has(c));          // the static colliders

// ---------- API shape (docs/CONTRACT.md 'arena.js', docs/ROUND4.md sections 1 and 7) ----------
assert.ok(Array.isArray(C) && C.length > 0, 'colliders');
for (const c of C) assert.ok(fin(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1) && c.x0 < c.x1 && c.y0 < c.y1 && c.z0 < c.z1, 'collider box ' + JSON.stringify(c));
assert.equal(a.spawns.length, 12, '12 spawns');
for (const s of a.spawns) assert.ok(fin(s.x, s.y, s.z, s.yaw), 'spawn fields');
const B = a.bounds;
assert.ok(fin(B.x0, B.x1, B.z0, B.z1) && B.x0 <= -44 && B.x1 >= 44 && B.z0 <= -44 && B.z1 >= 44 && B.x1 <= 50 && B.z1 <= 50, 'bounds about +-46 m ' + JSON.stringify(B));
assert.equal(a.killY, -12, 'killY');
for (const k of ['water', 'lava', 'ice']) assert.ok(Array.isArray(a[k]), k + ' is an array');
assert.ok(a.water.length > 0);
for (const w of a.water) assert.ok(fin(w.x0, w.x1, w.z0, w.z1, w.y) && w.x0 < w.x1 && w.z0 < w.z1, 'water rect');
assert.ok(Array.isArray(a.braziers) && a.braziers.length > 0);
for (const b of a.braziers) assert.ok(fin(b.x, b.y, b.z, b.r) && b.r > 0, 'brazier');
assert.equal(a.bannerSpots.length, 8, '8 banner spots');
for (const s of a.bannerSpots) assert.ok(fin(s.x, s.y, s.z, s.yaw) && s.w === 1.6 && s.h === 2.6, 'banner spot');
assert.equal(typeof a.groundAt, 'function'); assert.equal(typeof a.update, 'function'); assert.equal(typeof a.follow, 'function');
assert.ok(a.sun && a.sun.isDirectionalLight && a.sun.castShadow && a.sun.shadow.mapSize.x === 2048, 'sun');
{ const cam = a.sun.shadow.camera; assert.ok(cam.right - cam.left >= 48 && cam.top - cam.bottom >= 48, 'shadow box ~50 m'); }
a.follow(10, -5); assert.ok(Math.abs(a.sun.target.position.x - 10) < 0.5 && Math.abs(a.sun.target.position.z + 5) < 0.5, 'follow moves the shadow box'); a.follow(0, 0);
assert.ok(Array.isArray(a.lastFollow) && a.lastFollow.length === 2, 'lastFollow');
assert.ok(scene.fog && scene.fog.color, 'fog');
let points = 0, dirs = 0, hemis = 0, shadowPoints = 0;
scene.traverse((o) => { if (o.isPointLight) { points++; if (o.castShadow) shadowPoints++; } if (o.isDirectionalLight) dirs++; if (o.isHemisphereLight) hemis++; });
assert.ok(points <= 8 && shadowPoints === 0 && dirs === 1 && hemis === 1, `lights: ${points} point, ${dirs} dir, ${hemis} hemi`);
console.log('api shape ok');
assertSpawns(a);   // no spawn faces a wall: tools/spawn-check.mjs

// ---------- destructible props (docs/ROUND4.md section 6) ----------
{
  assert.ok(D && typeof D.hit === 'function' && typeof D.reset === 'function' && typeof D.update === 'function', 'arena.destruct');
  assert.equal(a.breakables, D.list, 'arena.breakables is destruct.list');
  const kinds = {}; for (const p of D.list) kinds[p.kind] = (kinds[p.kind] || 0) + 1;
  const topple = D.list.filter((p) => p.topple).length, trees = kinds.tree || 0;
  assert.ok(D.list.length >= 40, `${D.list.length} props >= 40`);
  assert.ok(Object.keys(kinds).length >= 6, 'at least 6 kinds of prop: ' + JSON.stringify(kinds));
  assert.ok(topple >= 8, `${topple} props topple >= 8`);
  assert.ok(trees >= 6, `${trees} trees >= 6`);
  for (const p of D.list) {
    assert.ok(fin(p.x, p.y, p.z, p.r, p.h, p.hp) && p.hp === p.maxHp && p.broken === false && p.cols.length > 0, 'prop ' + p.kind);
    assert.ok(p.x > B.x0 && p.x < B.x1 && p.z > B.z0 && p.z < B.z1, `prop ${p.id} ${p.kind} inside bounds`);
    const g = a.groundAt(p.x, p.z, p.y + 0.05);
    assert.ok(Number.isFinite(g) && Math.abs(g - p.y) < 0.02, `prop ${p.id} ${p.kind} at (${p.x}, ${p.z}) stands on the floor (${p.y} vs ${g})`);
  }
  // a destructible thing is no longer also static: no static collider takes up half of a prop's box
  for (const p of D.list) for (const c of p.cols) {
    const v = (c.x1 - c.x0) * (c.y1 - c.y0) * (c.z1 - c.z0);
    for (const s of S) {
      const ox = Math.min(c.x1, s.x1) - Math.max(c.x0, s.x0), oy = Math.min(c.y1, s.y1) - Math.max(c.y0, s.y0), oz = Math.min(c.z1, s.z1) - Math.max(c.z0, s.z0);
      if (ox > 0 && oy > 0 && oz > 0) assert.ok(ox * oy * oz < v * 0.5, `prop ${p.id} ${p.kind} still has a static collider in it: ${JSON.stringify(s)}`);
    }
  }
  // a jar breaks at once and its collider goes off; reset puts it back
  const jar = D.list.find((p) => p.kind === 'jar'), off0 = C.filter((c) => c.off).length;
  assert.equal(D.hit(jar.id, 1, { x: jar.x - 1, y: jar.y + 0.5, z: jar.z }), 0, 'a scratch does not crack a jar');
  D.hit(jar.id, 999, { x: jar.x - 1, y: jar.y + 0.5, z: jar.z, dx: 1, dy: 0, dz: 0 }); assert.equal(jar.broken, true);
  assert.ok(C.filter((c) => c.off).length > off0, 'a broken prop turns its colliders off');
  // a ring pillar cracks, loses pieces and topples; its rubble settles
  const pil = D.list.find((p) => p.kind === 'pillar' && Math.hypot(p.x, p.z) < 15);
  for (const want of [1, 2]) { D.hit(pil.id, pil.maxHp * 0.34 + 1, { x: pil.x - 1, y: 1.5, z: pil.z, dx: 1, dy: 0, dz: 0, el: 'earth' }); assert.equal(pil.stage, want, 'pillar stage ' + want); }
  D.hit(pil.id, 999, { x: pil.x - 1, y: 1.5, z: pil.z, dx: 1, dy: 0, dz: 0 }); assert.ok(pil.broken && pil.fall, 'the pillar topples');
  for (let f = 0; f < 120; f++) a.update(1 / 60, 10 + f / 60);
  assert.ok(D.rubble.length >= 2, 'the jar and the pillar leave rubble');
  // fire takes a tree
  const tr = D.list.find((p) => p.kind === 'tree');
  D.hit(tr.id, 5, { x: tr.x - 1, y: 1, z: tr.z, el: 'fire' }); assert.ok(tr.burning > 0, 'fire ignites a tree');
  for (let f = 0; f < 60; f++) a.update(1 / 60, 12 + f / 60);
  assert.ok(a.flamesFx.sources.some((s) => s.k > 0.05 && Math.hypot(s.x - tr.x, s.z - tr.z) < 4 && s.y > tr.y + 0.3), 'the burning tree has flames (flames.js)');
  D.reset(); a.update(1 / 60, 14);
  assert.ok(!jar.broken && !pil.broken && !(tr.burning > 0) && C.filter((c) => c.off).length === off0, 'reset makes everything whole');
  console.log(`props ok: ${D.list.length} props, ${Object.keys(kinds).length} kinds ${JSON.stringify(kinds)}, ${topple} topple, ${trees} trees`);
}

// ---------- flames (docs/ROUND4.md sections 7 and 8) ----------
{
  const real = a.flames.filter((f) => f.kind !== 'diya'), F = a.flamesFx;
  assert.ok(real.length >= 10, `${real.length} real fires >= 10`);
  assert.ok(a.flames.some((f) => f.kind === 'diya'), 'diya clusters listed');
  for (const f of a.flames) assert.ok(fin(f.x, f.y, f.z, f.r, f.k) && f.r > 0 && f.k >= 0 && f.k <= 1.5 && ['diya', 'torch', 'brazier', 'pyre'].includes(f.kind), 'flame record ' + JSON.stringify(f));
  assert.ok(real.some((f) => f.kind === 'pyre' && Math.hypot(f.x - 17.5, f.z + 17.5) < 1), 'the havan fire');
  // no flame shader or flame card of the arena's own is left: only flames.js draws fire
  let own = 0; a.group.traverse((o) => { if (o.parent !== D.group && o.material && o.material.isShaderMaterial && o.material.blending === THREE.AdditiveBlending) own++; });      // destruct.js's embers are its own
  assert.equal(own, 0, 'the arena keeps no flame cards of its own');
  // wrath: a flame's k and lean pass through to flames.js on the next update
  const torch = real.find((f) => f.kind === 'torch'), clus = a.flames.find((f) => f.kind === 'diya' && f.idx.length > 3);
  torch.k = 1.5; torch.lx = 0.6; clus.k = 0.3; a.update(1 / 60, 20);
  assert.ok(torch.idx.every((i) => F.sources[i].k === 1.5 && Math.abs(F.sources[i].lx - 0.6) < 1e-6), 'wrath raises a torch');
  assert.ok(clus.idx.every((i) => Math.abs(F.sources[i].k - 0.3) < 1e-6), 'a diya cluster dims as one');
  torch.k = 1; torch.lx = 0; clus.k = 1; a.update(1 / 60, 20.1);
  // a lamp tower knocked half down goes dark, and lights again at round start
  const lampE = real.find((f) => f.kind === 'torch' && f.link >= 0), lp = D.list.find((p) => p.kind === 'lamp' && Math.hypot(p.x - lampE.x, p.z - lampE.z) < 0.5);
  assert.ok(lp, 'the torch belongs to a lamp tower prop');
  D.hit(lp.id, lp.maxHp * 0.7, { x: lp.x - 1, y: 1, z: lp.z, dx: 1, dy: 0, dz: 0 }); a.update(1 / 60, 21);
  assert.ok(lp.stage >= 2 && lampE.idx.every((i) => F.sources[i].k === 0), 'a cracked lamp tower goes dark');
  D.reset(); a.update(1 / 60, 22);
  assert.ok(lampE.idx.every((i) => F.sources[i].k === 1), 'reset lights it again');
  console.log(`flames ok: ${real.length} real fires (${['pyre', 'brazier', 'torch'].map((k) => real.filter((f) => f.kind === k).length + ' ' + k).join(', ')}), ${a.flames.length - real.length} diya clusters, ${F.count} flames in flames.js`);
}

// ---------- groundAt agrees with the colliders (independent check: a ray straight down) ----------
{
  let n = 0;
  for (let i = 0; i < 6000; i++) {
    const x = -48 + 96 * ((i * 0.618034) % 1), z = -48 + 96 * ((i * 0.41421 + 0.3) % 1);
    const g = a.groundAt(x, z, 50), h = raycast(C, x, 50, z, 0, -1, 0, 200);
    const want = h ? 50 - h.dist : -Infinity;
    if (want === -Infinity || g === -Infinity) assert.equal(g, want, `groundAt(${x}, ${z})`); else assert.ok(Math.abs(g - want) < 1e-6, `groundAt(${x},${z}) ${g} vs ray ${want}`);
    n++;
  }
  assert.ok(Math.abs(a.groundAt(0, -26, 50) - 2.5) < 1e-6 && a.groundAt(0, -26, 2) < 2.5, 'fromY');
  console.log('groundAt ok:', n, 'samples');
}

// ---------- spawns: 12 going round a ring, each on clear floor facing the centre, 9 m or more apart ----------
{
  let prevAng = null, turn = 0;
  a.spawns.forEach((s, i) => {
    assert.ok(s.x > B.x0 && s.x < B.x1 && s.z > B.z0 && s.z < B.z1, `spawn ${i} in bounds`);
    const top = a.groundAt(s.x, s.z, s.y + 0.5);
    assert.ok(Math.abs(top - s.y) <= 0.01, `spawn ${i} stands on a collider top (${top} vs ${s.y})`);
    for (const c of C) {
      if (c.y1 <= s.y + 0.42 || c.y0 >= s.y + 1.8) continue;      // floor and kerbs are fine, things above the head too
      const dx = Math.max(c.x0 - s.x, 0, s.x - c.x1), dz = Math.max(c.z0 - s.z, 0, s.z - c.z1);
      assert.ok(Math.hypot(dx, dz) >= 1, `spawn ${i} has 1 m of clear floor (collider ${JSON.stringify(c)})`);
    }
    for (let k = 0; k < 16; k++) { const ang = k / 16 * Math.PI * 2; assert.ok(Math.abs(a.groundAt(s.x + Math.cos(ang) * 2, s.z + Math.sin(ang) * 2, s.y + 0.5) - s.y) < 0.45, `spawn ${i}: floor all round`); }
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), d = Math.hypot(s.x, s.z);
    assert.ok((-s.x * fx - s.z * fz) / d > 0.7, `spawn ${i} faces the centre (within 45 degrees: some turn off a wall, see spawn-check.mjs)`);
    const n = a.spawns[(i + 1) % 12]; assert.ok(Math.hypot(n.x - s.x, n.z - s.z) >= 9, `spawn ${i} is 9 m or more from the next`);
    for (const o of a.spawns) if (o !== s) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) >= 9, `spawns ${i} and ${a.spawns.indexOf(o)} 9 m apart`);
    const ang = Math.atan2(s.z, s.x); if (prevAng !== null) { let da = ang - prevAng; while (da < 0) da += Math.PI * 2; assert.ok(da > 0.05 && da < Math.PI * 0.6, `spawn ${i} goes on round the ring`); turn += da; } prevAng = ang;
  });
  { let da = Math.atan2(a.spawns[0].z, a.spawns[0].x) - prevAng; while (da < 0) da += Math.PI * 2; turn += da; }
  assert.ok(Math.abs(turn - Math.PI * 2) < 1e-6, 'the spawns go once round');
  const ev = a.spawns.filter((_, i) => i % 2 === 0); let md = Infinity; for (const p of ev) for (const q of ev) if (p !== q) md = Math.min(md, Math.hypot(p.x - q.x, p.z - q.z));
  assert.ok(md >= 18, `the six even spawns stand ${md.toFixed(1)} m or more apart`);
  console.log(`spawns ok: 12 round the ring, the six first ones at least ${md.toFixed(1)} m apart`);
}

// ---------- colliders: count and extent ----------
assert.ok(C.length < 800, `collider count ${C.length} < 800`);
for (const c of C) assert.ok(c.x0 >= B.x0 - 9 && c.x1 <= B.x1 + 9 && c.z0 >= B.z0 - 9 && c.z1 <= B.z1 + 9, 'collider outside bounds + 9: ' + JSON.stringify(c));
console.log('colliders ok:', C.length, `(${S.length} static, ${C.length - S.length} on props)`);

// ---------- walkable ring round the court's pool (5 m of floor with nothing taller than a kerb) ----------
{
  let pool = 0; for (const w of a.water) if (Math.abs(w.x0 + w.x1) < 1 && Math.abs(w.z0 + w.z1) < 13) pool = Math.max(pool, Math.abs(w.x0), Math.abs(w.x1), Math.abs(w.z0), Math.abs(w.z1));
  assert.ok(pool > 5 && pool < 7, 'the court pool');
  const r0 = pool + 0.45, r1 = r0 + 5;                         // pool edge + its kerb
  for (const c of C) {
    if (c.y1 <= 0.42 || c.y0 >= 1.8) continue;
    const cx = Math.max(c.x0, Math.min(0, c.x1)), cz = Math.max(c.z0, Math.min(0, c.z1));       // nearest point of the box to the centre
    const near = Math.max(Math.abs(cx), Math.abs(cz));
    if (near >= r1) continue;
    const far = Math.max(Math.max(Math.abs(c.x0), Math.abs(c.x1)), Math.max(Math.abs(c.z0), Math.abs(c.z1)));
    assert.ok(far <= r0, `obstacle in the walkable ring round the pool: ${JSON.stringify(c)}`);
  }
  console.log(`ring round the pool ok: clear from ${r0} to ${r1} m (square ring)`);
}

// ---------- flood fill with moveBody-sized bodies ----------
// Nodes: a body standing at a 0.5 m cell centre at some height. Edges: walking 0.5 m to a neighbour cell with the
// real moveBody (step 0.42), then settling under gravity. Walking off an edge counts (a drop), a fall below killY does not.
const G = 0.5, GX0 = -49, GN = 196;
const near = new Map();          // cell -> colliders within 1.5 m (keeps moveBody cheap)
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
  if (Math.abs(body.x - tx) > 0.08 || Math.abs(body.z - tz) > 0.08) return null;           // blocked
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
  const find = (name, f) => { const n = A.out.find((n) => { const [x, z] = xz(n); return f(x, z, n[2]); }); assert.ok(n, 'spawns reach ' + name); return [name, n]; };
  const places = [
    find('the north terrace by the stairs', (x, z, y) => y === 2.5 && z < -22.5 && z > -29.5 && Math.abs(x) < 10),
    find('the south balcony by the stairs', (x, z, y) => y === 2.5 && z > 21.5 && z < 27 && Math.abs(x) < 6.5),
    find('the outlying rock over the rope bridge', (x, z, y) => Math.abs(y) < 0.01 && Math.hypot(x + 26, z) < 3 && x < -23.5),
    find('the court centre', (x, z, y) => Math.abs(y) < 0.01 && Math.hypot(x, z) > 8 && Math.hypot(x, z) < 9),
    find('the tank bed in the ghat quarter', (x, z, y) => Math.abs(y + 1.6) < 0.01 && x > 34 && x < 41),
    find('the upper terrace behind the temple', (x, z, y) => y === 5 && z < -39),
    find('the bazaar street', (x, z, y) => y === 2.5 && z > 31),
    find('the garden', (x, z, y) => Math.abs(y) < 0.01 && x < -33),
    find('the north-west garden by its gate', (x, z, y) => Math.abs(y) < 0.01 && x < -13 && z < -24),
  ];
  // and back: every spawn reached from each of those, and from every other spawn
  for (const [name, st] of [...places, ...starts.slice(1).map((s, i) => ['spawn ' + (i + 1), s])]) {
    const Bk = flood(st);
    for (let i = 0; i < 12; i++) assert.ok(Bk.seen.has(key(...starts[i])), `${name} reaches spawn ${i}`);
  }
  // the walkable floor: every 0.5 m cell a body can stand in (at any height), counted once
  const cells = new Set(A.out.map((n) => n[0] * GN + n[1])), area = cells.size * G * G;
  assert.ok(area >= 5200, `walkable floor ${area} m2 >= 5200 m2`);
  const lv = {}; for (const n of A.out) lv[n[2]] = (lv[n[2]] || 0) + 1;
  console.log(`flood fill ok in ${Date.now() - ft} ms: ${A.out.length} standing cells reachable from spawn 0, ${area} m2 of walkable floor; by height:`, Object.entries(lv).sort((p, q) => q[1] - p[1]).slice(0, 10).map(([h, n]) => `${h}:${n}`).join(' '));
}

// ---------- ring-outs: walking off every open edge falls below killY ----------
{
  const edgesOut = [
    ['east chasm, middle gap', 21, 0, 1, 0, 0], ['ghat quarter, east edge', 45.8, -11, 1, 0, 0], ['ghat quarter, east edge S', 46, 11, 1, 0, 0],
    ['ghat quarter, north edge', 37, -24, 0, -1, 0], ['ghat quarter, south edge', 37, 24, 0, 1, 0],
    ['garden, west edge S', -45, 14, -1, 0, 0],
    ['off the side of the rope bridge (no rails)', -19.7, 0, 0, 1, 0], ['west bay north edge', -20, -8.5, 0, 1, 0], ['west bay south edge', -20, 8.5, 0, -1, 0],
    ['outlying platform', -26, 0, -1, 0, 0], ['garden, west edge', -45, -14, -1, 0, 0], ['garden, down the walk', -39, 28.5, 0, 1, 0],
    ['north garden, east edge', 21.5, -33, 1, 0, 0], ['upper terrace, north gap', 14, -44, 0, -1, 5], ['upper terrace, west end', -29, -42, -1, 0, 5],
    ['bazaar, south end', 6, 45, 0, 1, 2.5], ['bazaar, the alley', 19, 37.5, 1, 0, 2.5], ['south garden, east edge', 21.5, 26.5, 1, 0, 0],
  ];
  for (const [name, x, z, dx, dz, y] of edgesOut) {
    const b = { x, y: y + 0.02, z, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
    for (let t = 0; t < 8 && b.y >= a.killY; t += DT) { b.vx = dx * 6; b.vz = dz * 6; moveBody(b, C, DT); }
    assert.ok(b.y < a.killY, `${name}: a body walking off falls below killY (ended at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})`);
  }
  console.log('ring-out edges ok:', edgesOut.length);
}

// ---------- long sight lines at fighter height pass near cover (props count: they stand until broken) ----------
{
  const pts = [];
  for (let x = -46; x <= 46; x += 1.5) for (let z = -46; z <= 46; z += 1.5) { const g = a.groundAt(x, z, 6); if ([0, 2.5, 5].some((h) => Math.abs(g - h) < 0.01) && Math.max(Math.abs(x), Math.abs(z)) > 7) pts.push([x, z, g]); }
  const cover = C.filter((c) => c.y1 - c.y0 >= 0.8);
  let long = 0, bad = 0, worst = null;
  for (let p = 0; p < pts.length; p++) for (let q = p + 1; q < pts.length; q++) {
    const [x0, z0, y0] = pts[p], [x1, z1, y1] = pts[q]; if (y0 !== y1) continue;
    const L = Math.hypot(x1 - x0, z1 - z0); if (L <= 30) continue;
    const dx = (x1 - x0) / L, dz = (z1 - z0) / L;
    if (raycast(C, x0, y0 + 1.2, z0, dx, 0, dz, L)) continue;
    long++;
    let nearCover = false;
    for (let s = 1; s < L - 1 && !nearCover; s += 0.5) {
      const x = x0 + dx * s, z = z0 + dz * s;
      for (const c of cover) { if (c.y1 < y0 + 0.9 || c.y0 > y0 + 1.2) continue; const ex = Math.max(c.x0 - x, 0, x - c.x1), ez = Math.max(c.z0 - z, 0, z - c.z1); if (ex * ex + ez * ez < 2.5 * 2.5) { nearCover = true; break; } }
    }
    if (!nearCover) { bad++; worst = [x0, z0, x1, z1, y0]; }
  }
  assert.equal(bad, 0, `${bad} long open sight line(s) pass no cover, e.g. ${worst}`);
  console.log(`sight lines ok: ${long} clear lines longer than 30 m at 1.2 m over every floor (0, 2.5, 5), each passes within 2.5 m of cover`);
}

// ---------- render budget (docs/ROUND4.md section 1): the props are counted apart ----------
{
  scene.updateMatrixWorld(true);
  let draws = 0, tris = 0, pDraws = 0, pTris = 0; const byKind = {};
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine) || o.visible === false) return;
    let isProp = !!D.list.find((p) => p.mesh === o); for (let q = o; q && !isProp; q = q.parent) if (q === D.group) isProp = true;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1);
    if (isProp) { if (n > 0) pDraws++; pTris += n; return; }
    draws += Array.isArray(o.material) ? o.material.length : 1; tris += n;
    const k = o.isInstancedMesh ? 'instanced' : o.material.isShaderMaterial ? 'shader' : 'merged';
    byKind[k] = (byKind[k] || 0) + 1;
  });
  console.log(`budget: ${draws} draw calls (${JSON.stringify(byKind)}), ${Math.round(tris)} triangles; props ${pDraws} draw calls, ${Math.round(pTris)} triangles`);
  assert.ok(draws < 90, `draw calls ${draws} < 90 (without the props)`);
  assert.ok(tris + pTris < 700000, `triangles ${Math.round(tris + pTris)} < 700k (with the props)`);
}

// ---------- 600 frames of update: no throw, no NaN; update(dt, time) repeats for the same times ----------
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
  const snap = () => { const l = []; scene.traverse((o) => { if (o.isPointLight) l.push(o.intensity); }); return l.concat(Array.from(a.flamesFx.level.slice(0, 64))); };
  a.update(1 / 60, 50); const s1 = snap(); for (let f = 0; f < 30; f++) a.update(1 / 60, 60 + f); a.update(1 / 60, 50); a.update(1 / 60, 50);
  let clock = 50; a.now = () => clock; a.update(1 / 60, 999); a.now = null;
  assert.deepEqual(snap().map((v) => v.toFixed(4)), s1.map((v) => v.toFixed(4)), 'lights and flame levels follow the time given (or arena.now)');
  console.log('update x600 ok:', n, 'objects checked');
}

// ---------- bots: four fight for 40 s on this big floor (reported, not asserted: bot.js is not this file's) ----------
{
  const { createSpells } = await import('../public/js/spells.js');
  const { newFighter, attachController } = await import('../public/js/player.js');
  const { createBot } = await import('../public/js/bot.js');
  const { createMatch } = await import('../public/js/match.js');
  const noop = () => {};
  let s = 7; const oldRandom = Math.random; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  let time = 0, kos = 0, ringouts = 0;
  const ctx = {
    scene, cam: null, net: { id: 'host', isHost: () => true, count: () => 4, now: () => time, ev: noop, setRoom: noop }, arena: a,
    fx: { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop }, sfx: { play: noop },
    hud: { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop }, now: () => time,
    fighters: [], me: null, frozen: false, setBots: noop, freeze(on) { ctx.frozen = !!on; },
    respawn(q, i) { q.respawn(a.spawns[((i | 0) % 12 + 12) % 12]); }, onKO(q, by) { kos++; if (!by) ringouts++; }, onThaw: noop,
  };
  try {
    ctx.spells = createSpells(ctx); ctx.match = createMatch(ctx); ctx.match.state.mode = 'ffa';
    const els = ['fire', 'water', 'earth', 'wind'];
    els.forEach((el, i) => { const q = newFighter({ id: 'bot' + i, num: i, name: el, el, bot: true }); ctx.fighters.push(q); attachController(ctx, q); q.team = ctx.match.teamOf(q); ctx.respawn(q, i * 2); });
    const brains = ctx.fighters.map((q) => createBot(ctx, q, 1));
    const still = [0, 0, 0, 0], last = ctx.fighters.map((q) => [q.b.x, q.b.z]); let worst = 0, broke = 0;
    for (let f = 0; f < 40 * 60; f++) {
      time += DT;
      for (const br of brains) br.update(DT);
      ctx.fighters.forEach((q, i) => {
        if (!q.alive) { ctx.respawn(q, i * 2 + 1); still[i] = 0; }
        q.update(DT);
        if (q.hp < 40) q.hp = 100;
        const moved = Math.hypot(q.b.x - last[i][0], q.b.z - last[i][1]);
        if (moved > 0.6) { last[i] = [q.b.x, q.b.z]; still[i] = 0; } else if (q.alive) still[i] += DT;
        worst = Math.max(worst, still[i]);
        assert.ok(fin(q.b.x, q.b.y, q.b.z), 'bot position finite');
      });
      ctx.spells.update(DT); a.update(DT, time, ctx.fighters); ctx.spells.events.length = 0;
    }
    broke = D.list.filter((p) => p.stage > 0).length;
    console.log(`bots (report): 40 s, ${kos} knock-outs (${ringouts} ring-outs), ${broke} props damaged, longest time a bot stayed within 0.6 m: ${worst.toFixed(1)} s`);
  } catch (e) { console.log('bots (report): the bot run threw:', e.message); }
  Math.random = oldRandom;
  D.reset(); a.update(1 / 60, 1);
}

// ---------- top-down height map of the colliders (1 m cells, north up) ----------
{
  const ch = (h) => h === -Infinity || h < -2.5 ? ' ' : h < -0.1 ? '~' : h < 0.2 ? '.' : h < 0.45 ? ':' : h < 1.5 ? 'o' : h < 2.2 ? '2' : h < 2.7 ? '=' : h < 9.5 ? String(Math.min(9, Math.round(h))) : '#';
  console.log('\nheight map (x -48..47 left to right, z -48 top .. 47 bottom; " " void, ~ pool or tank, . floor, : kerb/step/stone, o cover up to 1.5 m, = 2.5 m, digits metres)');
  for (let z = -48; z < 48; z++) {
    let row = '';
    for (let x = -48; x < 48; x++) row += ch(a.groundAt(x + 0.5, z + 0.5, 12));
    console.log(String(z).padStart(4) + row);
  }
}
// ---------- picture stability (docs/ROUND4.md section 8) ----------
{
  // quality.js: 70 m shadow box on high and ultra, the shadow-edge fade patched into three's chunk
  const Q = await import('../public/js/quality.js');
  assert.ok(Q.SHADOW_BOX.high === 70 && Q.SHADOW_BOX.ultra === 70 && Q.SHADOW_BOX.low >= 48 && Q.SHADOW_BOX.medium >= 48, 'shadow box per tier ' + JSON.stringify(Q.SHADOW_BOX));
  // r6 perf budget (measured at 1512x900 CSS, DPR 2, six fighters): render scale caps keep high under ~12 ms and ultra
  // near 60 fps; each tier is at least the one below it; every multisampled tier uses one sample count, so a switch between
  // them reuses the GPU pipelines already built; AO on high and ultra stays at most half resolution.
  {
    const C = Q.CFG, T = Q.TIERS;
    assert.ok(C.high.pr <= 1.25 && C.ultra.pr <= 1.5 && C.medium.pr <= 1.25, 'render-scale caps ' + T.map((t) => C[t].pr));
    for (let i = 1; i < T.length; i++) { const a = C[T[i - 1]], b = C[T[i]]; assert.ok(b.pr >= a.pr && b.lights >= a.lights && b.shadow >= a.shadow && b.ao >= a.ao && b.refl >= a.refl, T[i] + ' is at least ' + T[i - 1]); }
    const ms = new Set(T.filter((t) => C[t].msaa > 0).map((t) => C[t].msaa)); assert.ok(ms.size === 1, 'one MSAA sample count above low: ' + [...ms]);
    assert.ok(C.high.ao > 0 && C.ultra.ao > 0 && C.high.ao <= .5 && C.ultra.ao <= .5 && C.ultra.aoN >= C.high.aoN, 'AO on high/ultra at half resolution or less');
    assert.ok(T.every((t) => C[t].lights <= 12), 'light counts within vfx.js NLMAX (12)');
  }
  assert.ok(THREE.ShaderChunk.shadowmap_pars_fragment.includes('/ 0.12, 0.0, 1.0 )'), 'shadow fades out at the box edge');
  // follow() snaps to whole texels of the box and map the sun has NOW (quality.js resizes both per tier)
  const s = a.sun, cam = s.shadow.camera, keep = [cam.left, cam.right, cam.top, cam.bottom, s.shadow.mapSize.x];
  for (const [half, map] of [[25, 2048], [35, 4096]]) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half }); s.shadow.mapSize.set(map, map);
    const t = half * 2 / map, d = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
    for (let k = 0; k < 40; k++) {
      a.follow(-45 + 90 * ((k * 0.618) % 1), -45 + 90 * ((k * 0.414 + 0.2) % 1));
      d.subVectors(s.position, s.target.position).normalize(); ax.set(0, 1, 0).cross(d).normalize(); ay.crossVectors(d, ax);
      const u = s.target.position.dot(ax) / t, v = s.target.position.dot(ay) / t;
      assert.ok(Math.abs(u - Math.round(u)) < 1e-3 && Math.abs(v - Math.round(v)) < 1e-3, `follow snaps to ${t.toFixed(4)} m texels (${u}, ${v})`);
    }
  }
  Object.assign(cam, { left: keep[0], right: keep[1], top: keep[2], bottom: keep[3] }); s.shadow.mapSize.set(keep[4], keep[4]); a.follow(0, 0);
  // no z-fighting: no two meshes put upward faces in the same plane (1.5 mm) over more than 0.75 m2 (bounding-rect overlap)
  a.group.updateMatrixWorld(true);
  const faces = [], M4 = new THREE.Matrix4(), P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let id = 0;
  a.group.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position) return; const me = id++, g = o.geometry, pos = g.attributes.position, ix = g.index, nt = (ix ? ix.count : pos.count) / 3;
    for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, M4); M4.premultiply(o.matrixWorld); } else M4.copy(o.matrixWorld);
      for (let f = 0; f < nt; f++) {
        for (let j = 0; j < 3; j++) P[j].fromBufferAttribute(pos, ix ? ix.getX(f * 3 + j) : f * 3 + j).applyMatrix4(M4);
        e1.subVectors(P[1], P[0]).cross(e2.subVectors(P[2], P[0])); const L = e1.length(); if (L < 2e-4 || e1.y / L < 0.9995) continue;
        faces.push([P[0].y, me, Math.min(P[0].x, P[1].x, P[2].x), Math.max(P[0].x, P[1].x, P[2].x), Math.min(P[0].z, P[1].z, P[2].z), Math.max(P[0].z, P[1].z, P[2].z)]);
      }
    }
  });
  faces.sort((p, q) => p[0] - q[0]); const over = new Map(), ex = new Map();
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length && faces[j][0] - faces[i][0] <= 0.0015; j++) {
    const p = faces[i], q = faces[j]; if (p[1] === q[1]) continue;
    const ox = Math.min(p[3], q[3]) - Math.max(p[2], q[2]), oz = Math.min(p[5], q[5]) - Math.max(p[4], q[4]); if (ox <= 0.02 || oz <= 0.02) continue;
    const k = `${Math.min(p[1], q[1])}/${Math.max(p[1], q[1])} y=${p[0].toFixed(3)}`; over.set(k, (over.get(k) || 0) + ox * oz); if (!ex.has(k)) ex.set(k, `(${p[2].toFixed(1)}, ${p[4].toFixed(1)})`);
  }
  const bad = [...over].filter(([, A]) => A > 0.75);
  assert.equal(bad.length, 0, 'coplanar upward faces (z-fighting): ' + bad.map(([k, A]) => `${k} ${A.toFixed(1)} m2 e.g. near ${ex.get(k)}`).join(', '));
  console.log('picture stability ok:', faces.length, 'upward faces checked, shadow box', JSON.stringify(Q.SHADOW_BOX));
}

console.log('\nALL ARENA TESTS PASSED');
