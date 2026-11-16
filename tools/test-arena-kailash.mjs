// Headless checks for public/js/arena-kailash.js (Mount Kailash): node tools/test-arena-kailash.mjs
// Same contract as tools/test-arena.mjs (docs/CONTRACT.md 'arena.js', ROUND3.md 4, ROUND4.md 1, 6, 7, 8), with this
// arena's own layout: the court, and beyond the crevasse the camp and ridge (west), the kora field and ice cave (east).
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArena } from '../public/js/arena-kailash.js';
import { moveBody, raycast } from '../public/js/physics.js';
import { assertSpawns } from './spawn-check.mjs';
import { HP } from '../public/js/destruct.js';

const t0 = Date.now();
const scene = new THREE.Scene();
const a = createArena(scene, null);
const buildMs = Date.now() - t0;
console.log(`built in ${buildMs} ms (headless, textures painted on stub canvases)`);
const C = a.colliders;
const fin = (...v) => v.every(Number.isFinite);
const D = a.destruct;
const propCols = new Set(); for (const p of D.list) for (const c of p.cols) propCols.add(c);
const S = C.filter((c) => !propCols.has(c));      // the static colliders

// ---------- top-down height map of the colliders (1 m cells, north up) ----------
{
  const ch = (h) => h === -Infinity || h < -1 ? ' ' : h < -0.3 ? '~' : h < -0.1 ? '-' : h < 0.2 ? '.' : h < 0.45 ? ':' : h < 0.9 ? 'o' : h < 1.2 ? 't' : h < 1.7 ? 's' : h < 2.2 ? '2' : h < 2.7 ? '=' : h < 3.2 ? 'r' : h < 9.5 ? String(Math.min(9, Math.round(h))) : '#';
  console.log('\nheight map (x -48..47 left to right, z -44 top .. 43 bottom; " " void, ~ open water, - ice, . snow, : kerb/step, o cover to 0.9 m, t terrace 1, s shelf 1.6, = platform 2.5, r ridge 3, digits metres)');
  for (let z = -44; z < 44; z++) {
    let row = '';
    for (let x = -48; x < 48; x++) row += ch(a.groundAt(x + 0.5, z + 0.5, 12));
    console.log(String(z).padStart(4) + row);
  }
}

// ---------- API shape ----------
assert.ok(Array.isArray(C) && C.length > 0, 'colliders');
for (const c of C) assert.ok(fin(c.x0, c.x1, c.y0, c.y1, c.z0, c.z1) && c.x0 < c.x1 && c.y0 < c.y1 && c.z0 < c.z1, 'collider box ' + JSON.stringify(c));
assert.equal(a.spawns.length, 12, '12 spawns');
for (const s of a.spawns) assert.ok(fin(s.x, s.y, s.z, s.yaw), 'spawn fields');
const B = a.bounds;
assert.ok(fin(B.x0, B.x1, B.z0, B.z1) && B.x0 < B.x1 && B.z0 < B.z1, 'bounds');
assert.ok(B.x0 <= -44 && B.x1 >= 44 && B.x0 >= -48 && B.x1 <= 48 && B.z0 <= -40 && B.z1 >= 38 && B.z0 >= -48 && B.z1 <= 48, 'bounds about +-46 m ' + JSON.stringify(B));
assert.ok(Number.isFinite(a.killY) && a.killY <= -8, 'killY');
for (const k of ['water', 'ice', 'lava']) assert.ok(Array.isArray(a[k]), k + ' is an array');
assert.ok(a.water.length > 0 && a.lava.length === 0, 'water, no lava on Kailash');
for (const w of a.water) assert.ok(fin(w.x0, w.x1, w.z0, w.z1, w.y) && w.x0 < w.x1 && w.z0 < w.z1, 'water rect');
assert.ok(Array.isArray(a.braziers) && a.braziers.length >= 4);
for (const b of a.braziers) assert.ok(fin(b.x, b.y, b.z, b.r) && b.r > 0, 'brazier');
assert.equal(a.bannerSpots.length, 8, '8 banner spots');
for (const s of a.bannerSpots) assert.ok(fin(s.x, s.y, s.z, s.yaw) && s.w === 1.6 && s.h === 2.6, 'banner spot');
for (const k of ['groundAt', 'update', 'follow', 'resetBreakables', 'inWater']) assert.equal(typeof a[k], 'function', k);
assert.ok(a.group && a.group.isObject3D && a.group.parent === scene, 'group');
assert.ok(a.sun && a.sun.isDirectionalLight && a.sun.castShadow && a.sun.shadow.mapSize.x === 2048, 'sun');
assert.ok(a.hemi && a.hemi.isHemisphereLight, 'hemi');
{ const cam = a.sun.shadow.camera; assert.ok(cam.right - cam.left >= 48 && cam.top - cam.bottom >= 48, 'shadow box ~50 m'); }
a.follow(10, -5); assert.ok(Math.abs(a.sun.target.position.x - 10) < 0.5 && Math.abs(a.sun.target.position.z + 5) < 0.5, 'follow moves the shadow box');
assert.deepEqual(a.lastFollow, [10, -5], 'lastFollow (quality.js re-follows after a shadow-map change)'); a.follow(0, 0);
assert.ok(scene.fog && scene.fog.color, 'fog');
let points = 0, dirs = 0, hemis = 0, shadowPoints = 0;
scene.traverse((o) => { if (o.isPointLight) { points++; if (o.castShadow) shadowPoints++; } if (o.isDirectionalLight) dirs++; if (o.isHemisphereLight) hemis++; });
assert.ok(points <= 8 && shadowPoints === 0 && dirs === 1 && hemis === 1, `lights: ${points} point, ${dirs} dir, ${hemis} hemi`);
{
  const m = a.mirror; assert.ok(m && m.meshes.length && Number.isFinite(m.y) && m.box && m.box.isBox3, 'mirror');
  for (const u of m.uniforms) assert.ok(u.tRefl && u.uReflMat && u.uReflMat.value.isMatrix4 && u.uRefl, 'mirror uniforms');
}
console.log('api shape ok');
assertSpawns(a);   // no spawn faces a wall: tools/spawn-check.mjs

// ---------- hazards: ice rects well-formed, on a real floor, not overlapping each other or the water ----------
{
  assert.ok(a.ice.length >= 4, 'the lake and the frozen pool');
  for (const r of a.ice) {
    assert.ok(fin(r.x0, r.x1, r.z0, r.z1, r.y) && r.x0 < r.x1 && r.z0 < r.z1, 'ice rect');
    for (const [fx, fz] of [[0.1, 0.1], [0.5, 0.5], [0.9, 0.9], [0.1, 0.9], [0.9, 0.1]]) {
      const x = r.x0 + (r.x1 - r.x0) * fx, z = r.z0 + (r.z1 - r.z0) * fz;
      assert.ok(Math.abs(a.groundAt(x, z, r.y + 0.3) - r.y) < 0.01, `ice at ${x},${z} lies on the floor at y ${r.y}`);
    }
  }
  for (let i = 0; i < a.ice.length; i++) for (let j = i + 1; j < a.ice.length; j++) {
    const p = a.ice[i], q = a.ice[j]; assert.ok(p.x1 <= q.x0 || q.x1 <= p.x0 || p.z1 <= q.z0 || q.z1 <= p.z0, 'ice rects overlap');
  }
  for (const w of a.water) for (const r of a.ice) assert.ok(w.x1 <= r.x0 || r.x1 <= w.x0 || w.z1 <= r.z0 || r.z1 <= w.z0, 'water and ice rects do not overlap');
  for (const w of a.water) {
    const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2, g = a.groundAt(x, z, w.y + 0.3);
    assert.ok(g < w.y && w.y - g < 0.6, `water ${JSON.stringify(w)} is shallow (bed ${g})`);
    assert.ok(a.inWater(x, z, g) && !a.inWater(x, z, g + 1.5) && !a.inWater(x + 30, z, 0), 'inWater');
  }
  // the ice is open: nothing taller than a kerb on it
  for (const r of a.ice) for (const c of C) {
    if (c.y1 <= r.y + 0.42 || c.x1 <= r.x0 || c.x0 >= r.x1 || c.z1 <= r.z0 || c.z0 >= r.z1) continue;
    assert.fail('obstacle on the ice: ' + JSON.stringify(c));
  }
  console.log('hazards ok:', a.ice.length, 'ice,', a.water.length, 'water, the ice is clear');
}

// ---------- destructible props (ROUND4 6) ----------
{
  const L = D.list;
  assert.equal(a.breakables, L, 'arena.breakables is destruct.list');
  assert.ok(L.length >= 40, `>= 40 props (${L.length})`);
  const kinds = new Set(L.map((p) => p.kind)), topple = L.filter((p) => p.topple), trees = L.filter((p) => p.kind === 'tree');
  assert.ok(kinds.size >= 6, 'at least 6 kinds: ' + [...kinds]);
  assert.ok(topple.length >= 8, `at least 8 topple (${topple.length})`);
  assert.ok(trees.length >= 6, `at least 6 trees (${trees.length})`);
  const byKind = {}; for (const p of L) byKind[p.kind] = (byKind[p.kind] || 0) + 1;
  // props are where the fights are: in the court and in every district
  const inArea = (f) => L.filter((p) => f(p.x, p.z)).length;
  for (const [name, f] of [['court', (x) => Math.abs(x) < 24], ['camp and ridge', (x) => x < -26], ['kora field', (x, z) => x > 26 && z < 20], ['ice cave', (x, z) => x > 26 && z >= 20]])
    assert.ok(inArea(f) >= 5, `props in the ${name}: ${inArea(f)}`);
  for (const p of L) {
    assert.ok(fin(p.x, p.y, p.z, p.r, p.h, p.hp) && p.hp === p.maxHp && typeof p.hit === 'function' && p.broken === false && p.stage === 0, 'prop record');
    assert.ok(p.maxHp === (p.kind === 'custom' ? p.maxHp : HP[p.kind]), 'health from destruct.js');
    for (const c of p.cols) c.off = true;
    const g = a.groundAt(p.x, p.z, p.y + 0.05);
    for (const c of p.cols) c.off = false;
    assert.ok(Math.abs(g - p.y) < 0.02, `prop ${p.id} ${p.kind} at ${p.x},${p.z} stands on a floor at ${p.y} (found ${g})`);
  }
  // nothing destructible is also static: no static collider stands inside a prop's footprint above its base
  for (const p of L) for (const c of S) {
    if (c.y1 <= p.y + 0.3 || c.y0 >= p.y + p.h) continue;
    const ox = Math.min(c.x1, p.x + p.r * 0.5) - Math.max(c.x0, p.x - p.r * 0.5), oz = Math.min(c.z1, p.z + p.r * 0.5) - Math.max(c.z0, p.z - p.r * 0.5);
    assert.ok(ox <= 0 || oz <= 0, `prop ${p.id} ${p.kind} at ${p.x},${p.z} overlaps a static collider ${JSON.stringify(c)}`);
  }
  // hit: stages, collapse, colliders off, the drawn shape follows (custom props), reset restores everything
  const offN = C.filter((c) => c.off).length;
  const cust = a.group.getObjectByName('kailash-props'), M4 = new THREE.Matrix4();
  const custScale = () => { let s = 0; cust.traverse((o) => { if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M4); s += Math.abs(M4.determinant()); } }); return s; };
  const whole = custScale();
  assert.ok(whole > 0, 'custom props are drawn');
  const p0 = L.find((p) => p.kind === 'custom');
  assert.equal(D.hit(p0.id, p0.maxHp * 0.4, { x: p0.x - 1, y: p0.y + 1, z: p0.z, dx: 1, dy: 0, dz: 0, el: 'earth' }), 1, 'stage 1 at 60%');
  a.update(1 / 60, 1);
  assert.ok(custScale() !== whole, 'a damaged custom prop leans (its matrix changes)');
  for (const p of L) D.hit(p.id, 9999, { x: p.x - 1, y: p.y + 1, z: p.z, dx: 1, dy: 0, dz: 0, el: 'earth' });
  for (let f = 0; f < 120; f++) a.update(1 / 60, 1 + f / 60, []);
  assert.ok(L.every((p) => p.broken), 'every prop breaks');
  assert.ok(C.filter((c) => c.off).length >= offN + propCols.size, 'broken props turn their colliders off');
  assert.ok(custScale() < 1e-9, 'broken custom props are no longer drawn');
  const st = D.stats(); assert.ok(st.bodies > 0, 'collapse makes debris bodies');
  console.log(`  after breaking all: ${st.bodies} bodies, ${st.calls} draw calls, ${st.tris} triangles of props and debris, ${D.rubble.length} rubble piles`);
  a.resetBreakables(); a.update(1 / 60, 3);
  assert.ok(L.every((p) => !p.broken && p.hp === p.maxHp), 'reset mends every prop');
  assert.equal(C.filter((c) => c.off).length, offN, 'reset turns the colliders back on');
  assert.ok(Math.abs(custScale() - whole) < 1e-6 * whole, 'reset draws the custom props whole again');
  // fire: a deodar takes fire, chars, stands as a skeleton; a tent burns with a flame of its own
  const tree = trees[0], tent = L.find((p) => p.kind === 'custom' && p.burns);
  D.hit(tree.id, 5, { x: tree.x - 1, z: tree.z, el: 'fire' }); D.hit(tent.id, 5, { x: tent.x - 1, z: tent.z, el: 'fire' });
  assert.ok(tree.burning > 0 && tent.burning > 0, 'fire ignites a tree and a tent');
  for (let f = 0; f < 60; f++) a.update(1 / 60, 4 + f / 60, []);
  assert.ok(F_K(tent) > 0, 'a burning tent shows a flame');
  for (let f = 0; f < 360; f++) a.update(1 / 60, 5 + f / 60, []);
  assert.ok(tree.charred && tree.stage === 2 && !tree.broken, 'the tree stands charred');
  a.resetBreakables(); for (let f = 0; f < 120; f++) a.update(1 / 60, 12 + f / 60, []);
  assert.ok(F_K(tent) === 0, 'reset puts the tent fire out');
  console.log(`props ok: ${L.length} props, kinds ${JSON.stringify(byKind)}, ${topple.length} topple, ${trees.length} trees, ${L.filter((p) => p.burns).length} burn, ${propCols.size} colliders`);
}
function F_K(p) {      // the strongest flames.js flame set at a prop
  let k = 0; for (const s of a.flameFx.sources) if (Math.hypot(s.x - p.x, s.z - p.z) < p.r + 0.5 && s.y >= p.y - 0.1 && s.y < p.y + p.h + 0.5) k = Math.max(k, s.k); return k;
}

// ---------- flames (ROUND4 7): every real fire is a flames.js flame; arena.flames drives them ----------
{
  const fl = a.flames;
  assert.ok(Array.isArray(fl) && fl.length >= 10, `>= 10 arena flames (${fl.length})`);
  const kinds = {}; for (const e of fl) { assert.ok(fin(e.x, e.y, e.z, e.r, e.k) && typeof e.kind === 'string' && e.idx.length > 0, 'flame record'); kinds[e.kind] = (kinds[e.kind] || 0) + 1; }
  assert.ok(fl.filter((e) => e.kind !== 'diya').length >= 8, 'at least 8 real fires besides the diya clusters');
  let old = 0; a.group.traverse((o) => { if (o.material && o.material.isShaderMaterial && /aSeed/.test(o.material.vertexShader) && /fbm/.test(o.material.fragmentShader) && o.material.blending === THREE.AdditiveBlending && o.name !== 'flames') old++; if (o.isInstancedMesh && o.material.isShaderMaterial && /vH = p.y/.test(o.material.vertexShader)) old++; });
  assert.equal(old, 0, 'no old flame cards or diya flame shader left');
  const fm = a.group.getObjectByName('flames'); assert.ok(fm, 'flames.js meshes are in the arena group');
  // k is read back: dim a fire, the flame follows; put it back
  const e = fl.find((q) => q.kind === 'brazier'), i = e.idx[0];
  e.k = 0; for (let f = 0; f < 90; f++) a.update(1 / 60, 20 + f / 60);
  assert.ok(a.flameFx.sources[i].k === 0 && a.flameFx.level[i] < 0.02, 'a fire dimmed through arena.flames goes down');
  e.k = 1.4; e.lx = 0.5; for (let f = 0; f < 90; f++) a.update(1 / 60, 22 + f / 60);
  assert.ok(Math.abs(a.flameFx.sources[i].k - 1.4) < 1e-5 && Math.abs(a.flameFx.sources[i].lx - 0.5) < 1e-5 && a.flameFx.level[i] > 1.2, 'and burns taller, leaning, when wrath raises it');
  e.k = 1; e.lx = 0;
  // a lamp stand's flame dies with its bowl
  const lamp = a.breakables.find((p) => p.kind === 'lamp'), le = fl.find((q) => q.kind === 'torch' && Math.hypot(q.x - lamp.x, q.z - lamp.z) < 0.1);
  assert.ok(le, 'each lamp stand has its flame record');
  D.hit(lamp.id, lamp.maxHp * 0.7, { x: lamp.x - 1, z: lamp.z, dx: 1, dz: 0 }); for (let f = 0; f < 30; f++) a.update(1 / 60, 25 + f / 60);
  assert.ok(lamp.stage >= 2 && le._k === 0, 'the lamp stand is out at stage 2');
  a.resetBreakables(); for (let f = 0; f < 30; f++) a.update(1 / 60, 26 + f / 60);
  assert.ok(le._k === 1, 'and lit again after the reset');
  console.log('flames ok:', fl.length, 'records', JSON.stringify(kinds), 'driving', fl.reduce((s, q) => s + q.idx.length, 0), 'flames.js instances, index', i);
}

// ---------- groundAt agrees with the colliders (independent check: a ray straight down) ----------
{
  let n = 0;
  for (let i = 0; i < 6000; i++) {
    const x = B.x0 + (B.x1 - B.x0) * ((i * 0.618034) % 1), z = B.z0 + (B.z1 - B.z0) * ((i * 0.41421 + 0.3) % 1);
    const g = a.groundAt(x, z, 50), h = raycast(C, x, 50, z, 0, -1, 0, 200);
    const want = h ? 50 - h.dist : -Infinity;
    if (want === -Infinity || g === -Infinity) assert.equal(g, want, `groundAt(${x}, ${z})`); else assert.ok(Math.abs(g - want) < 1e-6, `groundAt(${x},${z}) ${g} vs ray ${want}`);
    n++;
  }
  assert.ok(Math.abs(a.groundAt(8, -27, 50) - 2.5) < 1e-6 && a.groundAt(8, -27, 2) < 2.5, 'fromY: the shrine platform is 2.5 up, below it nothing');
  // no holes in the playable floors (static colliders only: props stand on these)
  const hole = (x0, x1, z0, z1, y, name, tol = 0.25) => { for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) assert.ok(a.groundAt(x, z, y + 0.2) >= y - tol, `hole in the ${name} at ${x},${z}`); };
  hole(-24, 24, -22, 22, 0, 'snow field', 0.45); hole(-14, 14, -32, -22, 2.5, 'platform'); hole(-10, 10, 22, 32, 1.6, 'shelf');
  hole(26.2, 46.5, -42, 32, 0, 'kora field', 0.25); hole(-46.5, -26.2, -20, 32, 0, 'camp'); hole(-46.5, -26.2, -42, -20, 3, 'ridge'); hole(31, 41, -24, -12, 1, 'chorten terrace'); hole(32, 37.5, 32, 41, 0, 'ice cave');
  console.log('groundAt ok:', n, 'samples, no holes in the floors');
}

// ---------- spawns (ROUND4 1): 12 round a ring, clear floor, facing the centre, 9 m apart ----------
{
  const ang = a.spawns.map((s) => (Math.atan2(s.z, s.x) + Math.PI * 2) % (Math.PI * 2));
  a.spawns.forEach((s, i) => {
    assert.ok(s.x > B.x0 + 3 && s.x < B.x1 - 3 && s.z > B.z0 + 3 && s.z < B.z1 - 3, `spawn ${i} well inside bounds`);
    if (i) assert.ok(ang[i] > ang[i - 1], `spawn ${i} follows spawn ${i - 1} round the ring`);
    assert.ok(Math.abs(ang[i] - i * Math.PI / 6) < 0.42, `spawn ${i} near its place on the ring (${(ang[i] * 180 / Math.PI).toFixed(0)} deg)`);
    const top = a.groundAt(s.x, s.z, s.y + 0.5);
    assert.ok(Math.abs(top - s.y) <= 0.01, `spawn ${i} stands on a collider top (${top} vs ${s.y})`);
    for (const r of a.ice) assert.ok(!(s.x > r.x0 - 1 && s.x < r.x1 + 1 && s.z > r.z0 - 1 && s.z < r.z1 + 1), `spawn ${i} not on the ice`);
    for (const c of C) {
      if (c.y1 <= s.y + 0.42 || c.y0 >= s.y + 1.8) continue;
      const dx = Math.max(c.x0 - s.x, 0, s.x - c.x1), dz = Math.max(c.z0 - s.z, 0, s.z - c.z1);
      assert.ok(Math.hypot(dx, dz) >= 1, `spawn ${i} has 1 m of clear floor (collider ${JSON.stringify(c)})`);
    }
    for (let k = 0; k < 16; k++) { const q = k / 16 * Math.PI * 2; assert.ok(Math.abs(a.groundAt(s.x + Math.cos(q) * 2, s.z + Math.sin(q) * 2, s.y + 0.5) - s.y) < 0.45, `spawn ${i}: floor all round`); }
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), d = Math.hypot(s.x, s.z);
    assert.ok((-s.x * fx - s.z * fz) / d > 0.7, `spawn ${i} faces the centre (within 45 degrees: some turn off a wall, see spawn-check.mjs)`);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(s.x - a.spawns[j].x, s.z - a.spawns[j].z) >= 9, `spawns ${i} and ${j} at least 9 m apart`);
  });
  // six fighters take the even ones: no two of them start closer than 18 m
  const ev = a.spawns.filter((_, i) => !(i & 1));
  for (let i = 0; i < 6; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(ev[i].x - ev[j].x, ev[i].z - ev[j].z) >= 18, `even spawns ${i * 2} and ${j * 2} spread out`);
  console.log('spawns ok:', a.spawns.map((s) => `(${s.x},${s.y},${s.z})`).join(' '));
}

// ---------- colliders: count, extent, nothing floating over the open floor ----------
assert.ok(C.length < 800, `collider count ${C.length} < 800`);
for (const c of C) assert.ok(c.x0 >= B.x0 - 7 && c.x1 <= B.x1 + 7 && c.z0 >= B.z0 - 7 && c.z1 <= B.z1 + 7, 'collider far outside bounds: ' + JSON.stringify(c));
for (const c of C) if (c.y0 > 0.5 && c.y0 < 12 && c.x0 > B.x0 && c.x1 < B.x1 && c.z1 < 31 && !(Math.abs(c.x0 + c.x1) < 28 && c.z1 < -22)) {      // (the shrine and its trishul stand on the platform)
  assert.ok(a.groundAt((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, c.y0 + 1e-6) >= c.y0 - 0.01, 'a floating collider over the field: ' + JSON.stringify(c));
}
console.log('colliders ok:', C.length, `(${S.length} static, ${propCols.size} of props)`);

// ---------- flood fill with moveBody-sized bodies (props in place) ----------
const G = 0.5, GX0 = -48, GZ0 = -44, GNX = 192, GNZ = 180;
const near = new Map();
function local(i, j) {
  const k = i * GNZ + j; let l = near.get(k); if (l) return l;
  const x = GX0 + (i + 0.5) * G, z = GZ0 + (j + 0.5) * G; l = [];
  for (const c of C) if (c.x0 < x + 1.5 && c.x1 > x - 1.5 && c.z0 < z + 1.5 && c.z1 > z - 1.5) l.push(c);
  near.set(k, l); return l;
}
const body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
const DT = 1 / 60;
function stepTo(i, j, y, di, dj) {
  const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= GNX || nj >= GNZ) return null;
  const tx = GX0 + (ni + 0.5) * G, tz = GZ0 + (nj + 0.5) * G;
  Object.assign(body, { x: GX0 + (i + 0.5) * G, y, z: GZ0 + (j + 0.5) * G, vx: 0, vy: 0, vz: 0 });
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
const cellOf = (x, z) => [Math.floor((x - GX0) / G), Math.floor((z - GZ0) / G)];
const xz = (n) => [GX0 + (n[0] + 0.5) * G, GZ0 + (n[1] + 0.5) * G];
function settleAt(x, z, y) { const [i, j] = cellOf(x, z); Object.assign(body, { x: GX0 + (i + 0.5) * G, y: y + 0.05, z: GZ0 + (j + 0.5) * G, vx: 0, vy: 0, vz: 0 }); for (let s = 0; s < 60; s++) moveBody(body, C, DT); return [i, j, Math.round(body.y * 100) / 100]; }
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
  const goals = [
    ['the centre of the frozen lake', (n, x, z) => Math.abs(n[2] + 0.2) < 0.01 && Math.hypot(x, z) < 1],
    ['the open lead', (n, x, z) => Math.abs(n[2] + 0.4) < 0.01 && Math.abs(x) < 1.5 && z < -4.8],
    ['the shrine platform (y 2.5)', (n, x, z) => n[2] === 2.5 && z < -23 && Math.abs(x) < 10],
    ['the shrine door', (n, x, z) => n[2] === 3.2 && z > -26.5 && z < -25.5 && Math.abs(x) < 0.8],
    ['the south shelf (y 1.6)', (n, x, z) => n[2] === 1.6 && z > 23 && z < 31 && Math.abs(x) < 6],
    ['the shelf cave mouth', (n, x, z) => n[2] === 1.6 && z > 32.2 && Math.abs(x) < 1.6],
    ['the camp', (n, x, z) => n[2] === 0 && x < -40 && z > 0 && z < 20],
    ['the ridge shelf (y 3)', (n, x, z) => n[2] === 3 && x < -30 && z < -36],
    ['the kora field', (n, x, z) => n[2] === 0 && x > 40 && z > -8 && z < 8],
    ['the chorten terrace (y 1)', (n, x, z) => n[2] === 1 && x > 34 && x < 38 && z > -20 && z < -16],
    ['the kora north end', (n, x, z) => n[2] === 0 && x > 30 && z < -39],
    ['the frozen pool', (n, x, z) => Math.abs(n[2] + 0.2) < 0.01 && x > 40 && z > 27],
    ['inside the ice cave', (n, x, z) => n[2] === 0 && x > 33 && x < 36.5 && z > 39],
  ];
  const found = goals.map(([name, f]) => { const n = A.out.find((q) => { const [x, z] = xz(q); return f(q, x, z); }); assert.ok(n, `spawns reach ${name}`); return [name, n]; });
  for (const [name, st] of [...found, ...starts.slice(1).map((s, i) => ['spawn ' + (i + 1), s])]) {
    const Bk = flood(st);
    for (let i = 0; i < 12; i++) assert.ok(Bk.seen.has(key(...starts[i])), `${name} reaches spawn ${i} (nobody gets stuck)`);
  }
  const lv = {}; for (const n of A.out) lv[n[2]] = (lv[n[2]] || 0) + 1;
  assert.ok(Object.keys(lv).filter((h) => lv[h] > 100).length >= 5, 'at least five floor heights with room to fight');
  const area = A.out.length * G * G;
  assert.ok(area >= 5200, `walkable floor ${area} m2 >= 5200`);
  const east = A.out.filter((n) => xz(n)[0] > 25).length * G * G, west = A.out.filter((n) => xz(n)[0] < -25).length * G * G;
  console.log(`flood fill ok in ${Date.now() - ft} ms: ${A.out.length} standing cells = ${area} m2 of walkable floor (west ${west}, court ${area - east - west}, east ${east}); by height:`, Object.entries(lv).sort((p, q) => q[1] - p[1]).slice(0, 9).map(([h, n]) => `${h}:${n}`).join(' '));
}

// ---------- ring-outs: walking off every open edge falls below killY ----------
{
  const edgesOut = [
    ['crevasse east, from the court', 22.5, 0, 1, 0], ['crevasse east, far south', 22.5, 20, 1, 0], ['crevasse east, from the field', 28, -3, -1, 0], ['crevasse east, north', 28, -20, -1, 0],
    ['crevasse west, from the court', -22.5, 0, -1, 0], ['crevasse west, north', -22.5, -16, -1, 0], ['crevasse west, from the camp', -28, 3, 1, 0], ['crevasse west, south', -28, 19, 1, 0],
    ['east edge', 44, 6, 1, 0], ['east edge north', 44, -34, 1, 0], ['kora north edge', 34, -40, 0, -1], ['west edge', -44, -6, -1, 0], ['ridge west edge', -44, -32, -1, 0], ['ridge north edge', -32, -40, 0, -1],
    ['north-east gulf beside the platform', 14.7, -26, 0, -1], ['north-west gulf beside the platform', -14.7, -26, 0, -1], ['the gulf north of the court corner', 20, -30, 0, -1],
  ];
  for (const [name, x, z, dx, dz] of edgesOut) {
    const y0 = a.groundAt(x, z, 12);
    const b = { x, y: y0 + 0.02, z, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: false, step: 0.42 };
    let t = 0; for (; t < 8 && b.y >= a.killY; t += DT) { b.vx = dx * 6; b.vz = dz * 6; moveBody(b, C, DT); }
    assert.ok(b.y < a.killY, `${name}: a body walking off falls below killY (ended at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})`);
  }
  console.log('ring-out edges ok:', edgesOut.length);
}

// ---------- long sight lines at fighter height pass near cover ----------
{
  const pts = [];
  for (let x = -45; x <= 45; x += 2.5) for (let z = -40; z <= 30; z += 2.5) { const g = a.groundAt(x, z, 4); if ([0, 1, 1.6, 2.5, 3].some((h) => Math.abs(g - h) < 0.01) && Math.max(Math.abs(x), Math.abs(z)) > 8) pts.push([x, z, g]); }      // on the floors, not on a step
  const cover = C.filter((c) => c.y1 >= 0.9 && c.y0 <= 4.2);
  let long = 0, bad = 0, worst = null;
  for (let p = 0; p < pts.length; p++) for (let q = p + 1; q < pts.length; q++) {
    const [x0, z0, g0] = pts[p], [x1, z1, g1] = pts[q], L = Math.hypot(x1 - x0, z1 - z0); if (L <= 30 || Math.abs(g0 - g1) > 0.6) continue;
    const dx = (x1 - x0) / L, dz = (z1 - z0) / L, y = g0 + 1.2;
    if (raycast(C, x0, y, z0, dx, 0, dz, L)) continue;
    long++;
    let nearCover = false;
    for (let s = 1; s < L - 1 && !nearCover; s += 0.75) {
      const x = x0 + dx * s, z = z0 + dz * s;
      for (const c of cover) { if (c.y1 < y - 0.3) continue; const ex = Math.max(c.x0 - x, 0, x - c.x1), ez = Math.max(c.z0 - z, 0, z - c.z1); if (ex * ex + ez * ez < 9) { nearCover = true; break; } }
    }
    if (!nearCover) { bad++; worst = [x0, z0, x1, z1]; }
  }
  assert.equal(bad, 0, `${bad} long open sight line(s) pass no cover, e.g. ${worst}`);
  console.log(`sight lines ok: ${long} clear lines longer than 30 m at 1.2 m height, every one passes within 3 m of cover`);
}

// ---------- determinism: two builds give the same colliders, spawns, hazards, props and flames ----------
{
  const b2 = createArena(new THREE.Scene(), null);
  const cols = (L) => JSON.stringify(L.map(({ x0, x1, y0, y1, z0, z1 }) => [x0, x1, y0, y1, z0, z1]));
  assert.equal(cols(b2.colliders), cols(a.colliders), 'colliders differ between builds');
  assert.equal(JSON.stringify([b2.spawns, b2.ice, b2.water, b2.braziers, b2.bannerSpots, b2.breakables.map((q) => [q.kind, q.x, q.y, q.z, q.yaw, q.s]), b2.flames.map((q) => [q.x, q.y, q.z, q.kind])]),
    JSON.stringify([a.spawns, a.ice, a.water, a.braziers, a.bannerSpots, a.breakables.map((q) => [q.kind, q.x, q.y, q.z, q.yaw, q.s]), a.flames.map((q) => [q.x, q.y, q.z, q.kind])]), 'data differs between builds');
  console.log('determinism ok');
}

// ---------- render budget (ROUND4 1: under 90 draw calls without the props, 700k triangles, 800 colliders) ----------
{
  scene.updateMatrixWorld(true);
  const propG = [D.group, a.group.getObjectByName('kailash-props')];
  const inProps = (o) => { for (let q = o; q; q = q.parent) if (propG.includes(q)) return true; return false; };
  let draws = 0, tris = 0, pDraws = 0, pTris = 0; const byKind = {};
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine) || o.visible === false) return;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1);
    if (inProps(o)) { if (!o.isInstancedMesh || o.count > 0) pDraws++; pTris += n; return; }
    draws += Array.isArray(o.material) ? o.material.length : 1; tris += n;
    const k = o.isInstancedMesh ? 'instanced' : o.material.isShaderMaterial ? 'shader' : 'merged';
    byKind[k] = (byKind[k] || 0) + 1;
  });
  console.log(`budget: ${draws} draw calls (${JSON.stringify(byKind)}), ${Math.round(tris)} triangles without the props; props ${pDraws} calls, ${Math.round(pTris)} triangles; ${C.length} colliders`);
  assert.ok(draws < 90, `draw calls ${draws} < 90`);
  assert.ok(tris + pTris < 700000, `triangles ${tris + pTris} < 700k`);
}

// ---------- picture stability (ROUND4 8): follow snaps to the live shadow box, no coplanar upward faces ----------
{
  const s = a.sun, cam = s.shadow.camera, keep = [cam.left, cam.right, cam.top, cam.bottom, s.shadow.mapSize.x];
  for (const [half, map] of [[25, 2048], [35, 4096]]) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half }); s.shadow.mapSize.set(map, map);
    const t = half * 2 / map, d = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
    for (let k = 0; k < 40; k++) {
      a.follow(-45 + 90 * ((k * 0.618) % 1), -40 + 80 * ((k * 0.414 + 0.2) % 1));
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
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position || o.geometry.isInstancedBufferGeometry) return; const me = id++, g = o.geometry, pos = g.attributes.position, ix = g.index, nt = (ix ? ix.count : pos.count) / 3;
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
  console.log('picture stability ok:', faces.length, 'upward faces checked, follow snaps to the live shadow box');
}

// ---------- 600 frames of update: no throw, no NaN ----------
{
  for (let f = 0; f < 600; f++) a.update(1 / 60, 30 + f / 60, []);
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

// ---------- bots in the bigger realm (reported, not failed: bot.js is another builder's) ----------
try {
  const { runMatch } = await import('./sim.mjs');
  for (const [els, mode] of [[['fire', 'water', 'earth', 'wind'], 'ffa'], [['storm', 'shade', 'fire', 'wind', 'earth', 'water'], 'ffa']]) {
    const r = runMatch({ seed: 4242 + els.length, els, skills: els.map((_, i) => 1 + (i & 1)), mode, arena: 'kailash', maxSeconds: 90, validate: false });
    console.log(`bots: ${els.length} in ${mode}: ended ${r.ended}, ${r.koCount} KOs, ${r.selfRingouts} self ring-outs, stuck ${r.stuckSeconds}/${Math.round(r.livingBotSeconds)} s, ${r.msPerFrame.toFixed(3)} ms/frame`);
  }
} catch (e) { console.log('bots: not run (' + (e && e.message) + ')'); }

console.log('\nALL KAILASH ARENA TESTS PASSED');
