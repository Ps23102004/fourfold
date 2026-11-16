// Headless checks for public/js/vfx.js:  node tools/test-vfx.mjs
// 1. 1200 frames of random churn (every entity kind, unknown kinds, missing fields, every event, every status):
//    no exception, no NaN, stable object count, pools bounded.
// 2. Busy fight: draw calls < 120, triangles < 150k.
// 3. Vanished entities: visuals gone within 0.5 s.
// 4. Static scan of the update path: no `new`, no array/object literals, no closures, no for..of.
// 2d. Round 4 (docs/ROUND4.md sections 2-6, 9): six devas in wrath, the six finishers, the emotes, the new blows, every wrath
//    strike, Airavata and the buffalo (mounts.js) with the rider's seat, the arena's flames leaning, props' stages and impulses.
// 0. lightning.js (pure math): determinism, bounds, NaN, zero-length bolts, forks, chains, no allocation per call.
// 2c. Indra and Yama (docs/ROUND3.md section 3) and the arena hazards: every new kind, arc and status drawn, budgets.
// 5. GLSL: three generates the real shader sources through a fake WebGL2 context; on macOS they are compiled
//    with the system OpenGL 4.1 compiler (python3 + ctypes), plus a lint for integer literals that GLSL ES rejects.
import './stubs.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as THREE from 'three';
import { fakeFx } from './stubs.mjs';
import { createVfx, makeNoiseTex } from '../public/js/vfx.js';
import { bolt, branch, chain, rng } from '../public/js/lightning.js';
import { createFlames } from '../public/js/flames.js';
import { EL, ELEMENTS as EL6 } from '../public/js/elements.js';

// ---------------------------------------------------------------- 0. lightning.js
{
  const A = new Float32Array(65 * 3), B = new Float32Array(65 * 3), F = new Float32Array(17 * 3);
  const n = bolt(0, 5, 0, 3, 0, 4, 1.25, A, 65, 0.2, 0);
  assert.equal(n, 65, 'a 65-point budget gives 65 points');
  assert.deepEqual([A[0], A[1], A[2]], [0, 5, 0]); assert.deepEqual([A[192], A[193], A[194]], [3, 0, 4], 'bolt ends exactly at B');
  assert.equal(bolt(0, 5, 0, 3, 0, 4, 1.25, B, 65, 0.2, 0), 65); assert.deepEqual(A, B, 'same inputs, same bolt');
  bolt(0, 5, 0, 3, 0, 4, 1.25, B, 65, 0.2, 0.05); assert.notDeepEqual(A, B, 'a new offset re-rolls the shape');
  rng(99); bolt(0, 5, 0, 3, 0, 4, 1.25, B, 65, 0.2, 0); assert.deepEqual(A, B, 'earlier calls do not change a bolt');
  // points stay near the segment: every offset is perpendicular, the sum of amplitudes is under jag * L
  const L = Math.hypot(3, 5, 4);
  for (let i = 0; i < n; i++) {
    const px = A[i * 3], py = A[i * 3 + 1] - 5, pz = A[i * 3 + 2], t = (px * 3 - py * 5 + pz * 4) / (L * L), dx = px - 3 * t, dy = py + 5 * t, dz = pz - 4 * t;
    assert.ok(Math.hypot(dx, dy, dz) <= 0.2 * L + 1e-4, 'a bolt point strays too far: ' + i);
  }
  for (const [cap, want] of [[2, 2], [3, 3], [4, 3], [9, 9], [16, 9], [17, 17], [1000, 65], [1, 0], [0, 0], [NaN, 0]]) assert.equal(bolt(0, 0, 0, 1, 1, 1, 3, A, cap), want, 'count for maxPoints ' + cap);
  assert.equal(bolt(0, 0, 0, 1, 1, 1, 3, new Float32Array(10 * 3), 65), 9, 'never past out.length');
  const C = new Float32Array(20); C.fill(7); assert.equal(bolt(0, 0, 0, 1, 1, 1, 3, C, 65), 5); assert.ok(C.slice(15).every((v) => v === 7), 'wrote past the points it returned');
  assert.equal(bolt(NaN, 0, 0, 1, 1, 1, 3, A, 65), 0, 'non-finite input writes nothing');
  assert.equal(bolt(0, 0, 0, 1, Infinity, 1, 3, A, 65), 0);
  const z = bolt(2, 2, 2, 2, 2, 2, 3, A, 17); assert.equal(z, 17); for (let i = 0; i < z * 3; i++) assert.equal(A[i], 2, 'zero-length bolt: every point at A');
  for (const s of [NaN, -5, 1e9]) { const m = bolt(0, 0, 0, 0, -9, 0, s, A, 33, 0.3); assert.equal(m, 33); for (let i = 0; i < m * 3; i++) assert.ok(Number.isFinite(A[i]), 'NaN in a bolt with seed ' + s); }
  for (const j of [NaN, -1, 5]) { const m = bolt(0, 0, 0, 0, -9, 0, 1, A, 33, j); for (let i = 0; i < m * 3; i++) assert.ok(Number.isFinite(A[i])); }
  assert.equal(bolt(0, 0, 0, 0, -9, 0, 1, A, 33, NaN)  && A[16 * 3], 0, 'non-finite jag is a straight bolt');
  // forks start on the bolt and stay finite; chains pass through every waypoint
  const nb = bolt(0, 6, 0, 0, 0, 0, 4, A, 33, 0.2);
  const m = branch(A, nb, 4, F, 17); assert.ok(m >= 2 && m <= 17, 'fork point count ' + m);
  let onBolt = false; for (let i = 1; i < nb - 1; i++) if (A[i * 3] === F[0] && A[i * 3 + 1] === F[1] && A[i * 3 + 2] === F[2]) onBolt = true;
  assert.ok(onBolt, 'a fork starts on an interior point of its bolt');
  assert.equal(branch(A, 2, 4, F, 17), 0); assert.equal(branch(A, nb, 4, F, 1), 0);
  const W = new Float32Array([0, 0, 0, 2, 1, 0, 4, 0, 1, 6, 2, 2]), nc = chain(W, 4, 8, A, 25);
  assert.ok(nc >= 4 && nc <= 25, 'chain count ' + nc);
  for (let w = 0; w < 4; w++) { let hit = false; for (let i = 0; i < nc; i++) if (Math.abs(A[i * 3] - W[w * 3]) + Math.abs(A[i * 3 + 1] - W[w * 3 + 1]) + Math.abs(A[i * 3 + 2] - W[w * 3 + 2]) < 1e-6) hit = true; assert.ok(hit, 'chain misses waypoint ' + w); }
  assert.equal(chain(W, 1, 8, A, 25), 0); assert.equal(chain(new Float32Array([0, 0, 0, NaN, 1, 1]), 2, 8, A, 25), 0); assert.equal(chain(W, 4, 8, A, 3), 0, 'too small a budget for 3 links');
  const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../public/js/lightning.js'), 'utf8');
  assert.ok(!/^import /m.test(src), 'lightning.js must not import anything');
  const body = src.replace(/^const scratch = new Float32Array\(65 \* 3\);.*$/m, '');
  assert.ok(!/\bnew\s/.test(body.replace(/\/\/.*$/gm, '')), 'allocation in lightning.js outside the one scratch buffer');
  // speed: a 65-point bolt plus two forks, the whole frame's worth (40 arcs) many times over
  const t0 = performance.now(); for (let i = 0; i < 20000; i++) { const k = bolt(0, 9, 0, i % 7, 0, 3, i, A, 65); branch(A, k, i, F, 17); branch(A, k, i + 1, F, 17); }
  console.log('lightning.js: deterministic, bounded, finite, forks and chains ok;', ((performance.now() - t0) / 20000 * 1000).toFixed(2), 'us per bolt + 2 forks');
}

// compiles each captured stage with the macOS OpenGL 4.1 core compiler (CGL offscreen context, no window)
const PY = String.raw`
import ctypes, sys, json, re
gl = ctypes.CDLL('/System/Library/Frameworks/OpenGL.framework/OpenGL')
attrs = (ctypes.c_int * 3)(99, 0x3200, 0)
pix = ctypes.c_void_p(); n = ctypes.c_int(); ctx = ctypes.c_void_p()
assert gl.CGLChoosePixelFormat(attrs, ctypes.byref(pix), ctypes.byref(n)) == 0
assert gl.CGLCreateContext(pix, None, ctypes.byref(ctx)) == 0
gl.CGLSetCurrentContext(ctx)
gl.glCreateShader.restype = ctypes.c_uint
bad = 0; ok = 0
for j in json.load(open(sys.argv[1])):
    s = gl.glCreateShader(0x8B31 if j['kind'] == 'v' else 0x8B30)
    gl.glShaderSource(s, 1, (ctypes.c_char_p * 1)(j['src'].encode()), None); gl.glCompileShader(s)
    st = ctypes.c_int(); gl.glGetShaderiv(s, 0x8B81, ctypes.byref(st))
    if st.value: ok += 1; continue
    bad += 1
    log = ctypes.create_string_buffer(16384); gl.glGetShaderInfoLog(s, 16384, None, log); log = log.value.decode()
    print('FAIL', j['name'], j['kind']); print(log)
    lines = j['src'].split('\n')
    for m in re.finditer(r'0:(\d+)', log):
        k = int(m.group(1)); print('   line', k, ':', lines[k - 1].strip() if 0 < k <= len(lines) else '')
print('glsl compile (macOS OpenGL 4.1): %d stages compiled, %d failed' % (ok, bad))
sys.exit(1 if bad else 0)
`;
const here = path.dirname(new URL(import.meta.url).pathname);
const SRC = fs.readFileSync(path.join(here, '../public/js/vfx.js'), 'utf8');
const ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade', 'void', undefined];
const SHOT_KINDS = ['bolt', 'lance', 'orb', 'boulder', 'slash', 'gust', 'ring', 'cone', 'wave', 'meteor', 'tornado', 'whip', 'firetornado', 'dart', 'mystery', 'vajra', 'danda', 'clap', 'elephant', 'arrow', 'noose', 'awaken', 'serpent', 'rubble', undefined];
const CON_KINDS = ['stone', 'ice', 'pillar', 'rock', 'gate', 'blob', undefined];
const ZONE_KINDS = ['fireline', 'burn', 'steam', 'mud', 'slick', 'dust', 'updraft', 'cyclone', 'firetornado', 'tempest', 'telegraph', 'geyser', 'fist', 'sleet', 'ram', 'gust', 'trail', 'surfer', 'rain', 'blaze', 'whirl',
  'stormcloud', 'shock', 'grasp', 'shroud', 'drain', 'buffalo', 'shadow', 'airavata', 'spout', 'skybolt', 'preta', 'twister', 'sig', 'weird', undefined];
const EV_TYPES = ['cast', 'spawn', 'impact', 'hit', 'clash', 'react', 'break', 'expire', 'melt', 'reflect', 'grab', 'throw', 'slam', 'heal', 'mantle', 'arc', 'fin', 'burst', 'bogus'];
const ACTS = ['idle', 'dash', 'jabL', 'jabR', 'mkick', 'upper', 'airkick', 'lunge', 'ppalm', 'grab', 'hold', 'hurl', 'gslam', 'held', 'thrown', 'fly', 'hover', 'mantle', 'dive', 'leap', 'whirl', 'buff', 'fan', 'whip',
  'blink', 'staffL', 'staffR', 'staffSpin', 'noose', 'bow', 'drain', 'ride',
  'breaker', 'launcher', 'smash1', 'smash2', 'flurry', 'airjab', 'airjab2', 'airstrike', 'meteor', 'ramH', 'sig', 'signature', 'sig_fire', 'sig_shade', 'awaken', 'finA', 'finV', 'em_pranam', 'em_dhyana', 'em_shankha', 'em_sign', 'em_bogus', 'bogusAct'];
const NEW_ST = ['fly', 'armor', 'blaze', 'veil', 'held', 'hold', 'mark', 'root', 'mantle', 'mirror', 'rage', 'fin', 'finv'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const R = (a, b) => a + Math.random() * (b - a);
const maybe = (v, p = 0.9) => (Math.random() < p ? v : undefined);

let shakes = 0;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
cam.position.set(0, 6, 18); cam.lookAt(0, 1, 0); cam.updateMatrixWorld(true);
const sp = { shots: [], constructs: [], zones: [], events: [] };
const fighters = [];
const ctx = { scene, cam, spells: sp, fighters, fx: { ...fakeFx, addShake(a) { assert.ok(Number.isFinite(a) && a >= 0); shakes++; } }, now: () => 0,
  arena: { groundAt: () => 0, lava: [{ x0: -8, x1: -2, z0: -8, z1: 8, y: 0 }, null, { x0: 'a' }], ice: [{ x0: 2, x1: 8, z0: -8, z1: 8, y: 0 }] } };
const vfx = createVfx(scene, ctx);
const G = vfx.groups;

let nextId = 1;
function makeShot() {
  const el = pick(ELS), s = { id: maybe(nextId++, 0.95), el, kind: pick(SHOT_KINDS), owner: 'p', team: 0, pow: maybe(Math.floor(R(1, 4))), x: R(-15, 15), y: R(0.5, 3), z: R(-15, 15), vx: R(-30, 30), vy: R(-3, 3), vz: R(-30, 30), r: maybe(R(0.1, 1.2)), age: 0, life: maybe(R(0.5, 3)) };
  if (Math.random() < 0.15) s.molten = true;
  if (Math.random() < 0.15) s.lit = true;
  if (Math.random() < 0.03) s.x = NaN;
  if (s.kind === 'boulder' && Math.random() < 0.5) s.wait = R(0, 1);
  if (s.kind === 'arrow') s.i = pick([0, 1, 2, NaN, undefined]);
  if (Math.random() < 0.2) s.jd = R(0, 5);
  return s;
}
function makeCon() {
  const spike = Math.random() < 0.25;
  return { id: maybe(nextId++, 0.95), gid: 1, el: pick(ELS), kind: pick(CON_KINDS), what: spike ? 'spike' : undefined, x: R(-12, 12), y: 0, z: R(-12, 12), w: maybe(spike ? 1 : 1), h: maybe(spike ? 1.8 : 3.5), d: maybe(1), hp: 60, maxHp: maybe(60), age: 0, life: 8, rise: maybe(0) };
}
function makeZone() {
  const z = { id: maybe(nextId++, 0.95), kind: pick(ZONE_KINDS), el: pick(ELS), x: R(-12, 12), y: 0, z: R(-12, 12), r: maybe(R(1, 6)), h: maybe(R(2, 9)), age: 0, life: maybe(R(1, 6)), pow: 1, owner: pick(['a', 'b', undefined]), what: pick(['meteor', 'fist', 'pillar', 'spike', 'fissure', 'vacuum', 'bogus', undefined]) };
  if (z.kind === 'fireline' || Math.random() < 0.2) { z.x1 = z.x + R(-7, 7); z.z1 = z.z + R(-7, 7); }
  if (Math.random() < 0.5) z.tgt = pick(['f0', 'f1', 'f2', 'nobody', 5, undefined]);
  if (z.kind === 'telegraph' && Math.random() < 0.3) z.what = 'judgment';
  if (Math.random() < 0.2) z.af = pick([fighters[0], { b: { x: NaN } }, 'f1', null]);
  return z;
}
function makeFighter(i) {
  const f = { id: 'f' + i, num: i, el: pick(['fire', 'water', 'earth', 'wind', 'storm', 'shade']), alive: true, hp: 100, ult: 0, charge: 0, yaw: R(0, 6), pitch: 0, act: 'idle', at: 0,
    b: { x: R(-8, 8), y: 0, z: R(-8, 8), vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: true }, status: { burn: 0, chill: 0, frozen: 0, stun: 0, down: 0, slow: 0, inv: 0, guard: 0, wet: 0, fly: 0, armor: 0, blaze: 0, veil: 0, held: 0, hold: 0, mark: 0, root: 0, mantle: 0, mirror: 0 } };
  if (i % 2 === 0) {   // half of them have the helper functions, half do not (fall back to f.b)
    f.handPos = (side, out) => out.set(f.b.x + (side ? 0.3 : -0.3), f.b.y + 1.3, f.b.z + 0.4);
    f.chestPos = (out) => out.set(f.b.x, f.b.y + 1.25, f.b.z);
    f.headPos = (out) => out.set(f.b.x, f.b.y + 1.7, f.b.z);
    f.footPos = (side, out) => out.set(f.b.x + (side ? 0.15 : -0.15), f.b.y + 0.1, f.b.z);
    if (i % 4 === 0) f.model = { propPos: (out) => out.set(f.b.x + 0.5, f.b.y + 1.6, f.b.z + 0.9) };      // fighter.js: the prop's tip
  }
  return f;
}
function randomEvent() {
  const e = { type: pick(EV_TYPES), el: pick(ELS), kind: pick([...SHOT_KINDS, 'stone', 'ice', 'tempest', 'cyclone']), pow: maybe(Math.floor(R(1, 4))), x: R(-12, 12), y: R(0, 3), z: R(-12, 12), what: pick(['steam', 'mud', 'firestorm', 'molten', 'sleet', 'dust', undefined]) };
  if (Math.random() < 0.5) { e.nx = R(-1, 1); e.ny = R(-1, 1); e.nz = R(-1, 1); }
  if (Math.random() < 0.1) { e.nx = 0; e.ny = 0; e.nz = 0; }
  if (Math.random() < 0.5 && sp.constructs.length) e.id = pick(sp.constructs).id;
  if (e.type === 'hit' && Math.random() < 0.5) { e.kind = 'melee'; e.what = 'melee'; e.n = maybe(Math.floor(R(0, 8))); }
  if (e.type === 'throw') e.what = pick(['fire', 'water', 'earth', 'wind', 'storm', 'shade', undefined]);
  if (e.type === 'arc') { e.kind = pick(['spark', 'chain', 'strike', 'blink', 'mantle', 'drop', 'drain', 'mirror', 'bogus']); e.x1 = maybe(R(-12, 12)); e.y1 = R(0, 30); e.z1 = R(-12, 12); }
  if (e.type === 'impact' && Math.random() < 0.3) e.kind = pick(['blink', 'clap', 'judgment']);
  if (e.type === 'react' && Math.random() < 0.4) e.what = pick(['conduct', 'shock', 'strike', 'burnaway']);
  if (e.type === 'slam' && Math.random() < 0.3) e.kind = 'drop';
  if (Math.random() < 0.03) e.y = undefined;
  return e;
}
const removeRandom = (arr) => { if (arr.length) arr.splice(Math.floor(Math.random() * arr.length), 1); };

// ---------------------------------------------------------------- finite checks
function checkFinite(label) {
  scene.updateMatrixWorld(true);
  vfx.root.traverse((o) => {
    if (!o.visible) return;
    for (const v of o.matrixWorld.elements) assert.ok(Number.isFinite(v), `${label}: NaN in matrixWorld of ${o.type}`);
    if (o.isLight) assert.ok(Number.isFinite(o.intensity) && o.position.toArray().every(Number.isFinite), `${label}: light NaN`);
    if (!o.isMesh) return;
    const g = o.geometry;
    let n = Infinity;
    if (o.isInstancedMesh) n = o.count; else if (g.isInstancedBufferGeometry) n = g.instanceCount;
    const lim = (attr, perInstance) => (perInstance ? Math.min(attr.count, n) : g.drawRange.count === Infinity ? attr.count : Math.min(attr.count, g.drawRange.count));
    const scan = (attr, name, perInstance) => {
      const c = lim(attr, perInstance) * attr.itemSize, a = attr.array;
      for (let i = 0; i < c; i++) if (!Number.isFinite(a[i])) assert.fail(`${label}: NaN in ${name}[${i}] of ${o.type}`);
    };
    if (o.isInstancedMesh) scan(o.instanceMatrix, 'instanceMatrix', true);
    for (const [name, attr] of Object.entries(g.attributes)) {
      if (attr.isInstancedBufferAttribute) scan(attr, name, true);
      else if (attr.usage === THREE.DynamicDrawUsage) scan(attr, name, false);
    }
  });
}
function countObjects() { let n = 0; scene.traverse(() => n++); return n; }
function drawStats() {
  let calls = 0, tris = 0;
  vfx.root.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const g = o.geometry, per = (g.index ? g.index.count : g.attributes.position.count) / 3;
    let inst = 1;
    if (o.isInstancedMesh) inst = o.count; else if (g.isInstancedBufferGeometry) inst = g.instanceCount;
    if (inst <= 0) return;
    const range = g.drawRange.count === Infinity ? per : Math.min(per, g.drawRange.count / 3);
    calls++; tris += range * inst;
  });
  return { calls, tris: Math.round(tris) };
}

// ---------------------------------------------------------------- 1. churn
const DT = 1 / 60;
let t = 0, warmCount = -1, maxRecords = 0;
for (let i = 0; i < 4; i++) fighters.push(makeFighter(i));
for (let frame = 0; frame < 1200; frame++) {
  sp.events.length = 0;
  if (Math.random() < 0.5 && sp.shots.length < 30) sp.shots.push(makeShot());
  if (Math.random() < 0.08 && sp.constructs.length < 16) sp.constructs.push(makeCon());
  if (Math.random() < 0.06 && sp.zones.length < 10) sp.zones.push(makeZone());
  if (Math.random() < 0.35) removeRandom(sp.shots);
  if (Math.random() < 0.04) removeRandom(sp.constructs);
  if (Math.random() < 0.04) removeRandom(sp.zones);
  for (const s of sp.shots) { s.x += num(s.vx) * DT; s.z += num(s.vz) * DT; s.age += DT; if (Math.random() < 0.02) s.pow = Math.floor(R(1, 4)); }
  for (const c of sp.constructs) { c.rise = Math.min(1, (c.rise ?? 1) + DT * 4); c.age += DT; if (Math.random() < 0.05) c.hp = Math.max(0, c.hp - 10); }
  for (const z of sp.zones) { z.age += DT; if (z.kind === 'cyclone') z.x += DT * 4; }
  const ne = Math.floor(R(0, 4));
  for (let k = 0; k < ne; k++) sp.events.push(randomEvent());
  if (Math.random() < 0.01) sp.events.push(null, 5, { type: 'hit' });
  for (const f of fighters) {
    if (!f.status || !f.b || !Number.isFinite(f.b.x)) continue;
    f.charge = Math.random() < 0.3 ? Math.min(1, f.charge + DT) : (Math.random() < 0.02 ? 0 : f.charge);
    for (const k of ['burn', 'chill', 'frozen', 'stun', 'down', 'inv', 'guard', ...NEW_ST]) if (Math.random() < 0.01) f.status[k] = f.status[k] > 0 ? 0 : R(0.5, 2);
    if (Math.random() < 0.01) f.status.wet = Math.floor(R(0, 4));
    if (Math.random() < 0.05) { f.act = pick(ACTS); f.at = 0; } else f.at += DT;
    f.b.vx = R(-8, 8); f.b.vz = R(-8, 8); f.b.y = f.status.fly > 0 ? R(1, 6) : 0;
    f.ult = Math.random() < 0.01 ? 100 : f.ult;
    f.b.x += R(-0.1, 0.1); f.b.z += R(-0.1, 0.1);
    if (Math.random() < 0.003) f.alive = !f.alive;
  }
  if (frame === 600) { fighters.push({ id: 'broken' }, { id: 'nob', b: { x: NaN, y: 0, z: 0 } }, { id: 'minimal', b: { x: 1, y: 0, z: 1 }, el: 'wind', status: { guard: 1, wet: 3, frozen: 1 }, charge: 0.5 }); }
  if (frame === 900) fighters.splice(4);
  t += DT;
  vfx.update(DT, t);
  maxRecords = Math.max(maxRecords, vfx.stats().records);
  if (frame % 50 === 0) checkFinite('churn frame ' + frame);
  if (frame === 200) warmCount = countObjects();
  if (frame > 200) assert.equal(countObjects(), warmCount, 'object count in the scene changed after warm-up');
}
function num(v) { return Number.isFinite(v) ? v : 0; }
checkFinite('churn end');
const st1 = vfx.stats();
console.log('churn: 1200 frames ok; objects', warmCount, 'maxRecords', maxRecords, 'stats', JSON.stringify(st1), 'shakes', shakes);
assert.ok(maxRecords < 120, 'records grew without bound');

// ---------------------------------------------------------------- 2. busy fight
sp.shots.length = 0; sp.constructs.length = 0; sp.zones.length = 0; sp.events.length = 0; fighters.length = 0;
for (let i = 0; i < 40; i++) vfx.update(DT, (t += DT));
const kinds = ['bolt', 'lance', 'orb', 'boulder', 'slash', 'gust', 'ring', 'cone', 'wave', 'meteor', 'tornado', 'bolt', 'bolt', 'slash', 'orb', 'bolt', 'boulder', 'lance', 'gust', 'bolt'];
const els = ['fire', 'fire', 'water', 'earth', 'wind', 'wind', 'fire', 'earth', 'water', 'fire', 'wind', 'water', 'earth', 'wind', 'water', 'fire', 'earth', 'fire', 'wind', 'earth'];
for (let i = 0; i < 20; i++) sp.shots.push({ id: 1000 + i, el: els[i], kind: kinds[i], pow: 1 + (i % 3), x: i - 10, y: 1.5, z: 0, vx: 0, vy: 0, vz: 30, r: 0.4, age: 0, life: 2 });
for (let i = 0; i < 12; i++) sp.constructs.push({ id: 2000 + i, el: i < 6 ? 'earth' : 'water', kind: i < 6 ? 'stone' : 'ice', x: i - 6, y: 0, z: 8, w: 1, h: 3.5, d: 1, hp: 60 - i * 4, maxHp: 60, age: 0, life: 8, rise: 0.5 });
['fireline', 'steam', 'mud', 'updraft', 'cyclone', 'tempest', 'telegraph', 'burn'].forEach((k, i) => sp.zones.push({ id: 3000 + i, kind: k, el: 'fire', x: i * 3 - 12, y: 0, z: -6, x1: i * 3 - 8, z1: -6, r: 3, h: 6, age: 0.5, life: 5 }));
for (let i = 0; i < 4; i++) {
  const f = makeFighter(i); f.el = ['fire', 'water', 'earth', 'wind'][i];
  Object.assign(f.status, { burn: 1, wet: 3, chill: 1, frozen: i === 1 ? 1 : 0, stun: 1, guard: 1, inv: 0.2 }); f.charge = 0.7; f.ult = 100; f.act = 'dash';
  fighters.push(f);
}
let worst = { calls: 0, tris: 0 };
for (let i = 0; i < 90; i++) {
  sp.events.length = 0;
  for (const s of sp.shots) { s.z += s.vz * DT; s.age += DT; if (s.z > 20) s.z = -20; }
  for (const c of sp.constructs) c.rise = Math.min(1, c.rise + DT);
  for (const z of sp.zones) z.age += DT;
  for (let k = 0; k < 6; k++) sp.events.push({ type: EV_TYPES[(i + k) % 10], el: els[k], kind: 'bolt', pow: 3, x: k, y: 1, z: 2, nx: 0, ny: 0, nz: -1, id: 2000 + k });
  vfx.update(DT, (t += DT));
  const d = drawStats(); if (d.calls > worst.calls) worst.calls = d.calls; if (d.tris > worst.tris) worst.tris = d.tris;
}
checkFinite('busy');
console.log('busy fight (20 shots, 12 pieces, 8 zones, 4 fighters with every status):', JSON.stringify(worst), JSON.stringify(vfx.stats()));
assert.ok(worst.calls < 120, 'draw calls over budget');
assert.ok(worst.tris < 150000, 'triangles over budget');


// ---------------------------------------------------------------- 2b. every new effect at once (docs/MOVES.md section 8)
sp.shots.length = 0; sp.constructs.length = 0; sp.zones.length = 0; sp.events.length = 0; fighters.length = 0;
for (let i = 0; i < 40; i++) vfx.update(DT, (t += DT));
const ELS4 = ['fire', 'water', 'earth', 'wind'];
for (let i = 0; i < 8; i++) {
  const f = makeFighter(i * 2); f.el = ELS4[i % 4]; f.b.y = i < 4 ? 3 : 0;
  Object.assign(f.status, { fly: i < 4 ? 1 : 0, armor: 1, blaze: 1, veil: 1, held: i >= 4 ? 1 : 0, hold: i === 0 ? 1 : 0, burn: 1, wet: 2 });
  f.act = ['jabL', 'mkick', 'ppalm', 'airkick', 'dive', 'upper', 'lunge', 'jabR'][i]; f.at = 0.1;
  fighters.push(f);
}
sp.zones.push({ id: 5001, kind: 'firetornado', el: 'fire', x: -6, y: 0, z: -6, r: 2.4, h: 7, age: 0, life: 9 }, { id: 5002, kind: 'rain', el: 'water', x: 6, y: 0, z: -6, r: 5, age: 0, life: 9 },
  { id: 5003, kind: 'blaze', el: 'fire', x: 0, y: 0, z: 0, r: 2.6, age: 0, life: 9 }, { id: 5004, kind: 'whirl', el: 'wind', x: 3, y: 0, z: 0, r: 1.4, h: 2.4, age: 0, life: 9 },
  { id: 5005, kind: 'firetornado', el: 'fire', x: 8, y: 0, z: 6, r: 2.4, h: 7, age: 0, life: 9 });
sp.shots.push({ id: 5100, el: 'water', kind: 'whip', x: 0, y: 1.3, z: 6, vx: 24, vy: 0, vz: 0, r: 0.5, age: 0, life: 0.55 });
for (let i = 0; i < 3; i++) sp.shots.push({ id: 5110 + i, el: 'earth', kind: 'boulder', pow: 2, x: -9, y: 2 + i * 0.4, z: i, vx: 10, vy: 5, vz: 0, r: 0.55, age: 0, life: 3, wait: 5 });
for (let i = 0; i < 8; i++) sp.constructs.push({ id: 5200 + i, el: i < 4 ? 'water' : 'earth', kind: i < 4 ? 'ice' : 'stone', what: i % 2 ? 'spike' : '', x: i - 4, y: 0, z: 9, w: i % 2 ? 1 : 2, h: i % 2 ? 1.8 : 0.4 * (i + 1), d: 1, hp: 40, maxHp: 40, age: 0, life: 9, rise: 1 });
let worst2 = { calls: 0, tris: 0 }, telN = 0;
const full = new Set();
for (let i = 0; i < 120; i++) {
  sp.events.length = 0;
  for (const z of sp.zones) z.age += DT;
  for (const s of sp.shots) s.age += DT;
  // telegraphs that end every few frames: their bursts must overlap
  for (let k = sp.zones.length - 1; k >= 0; k--) if (sp.zones[k].kind === 'telegraph' && sp.zones[k].age >= sp.zones[k].life) sp.zones.splice(k, 1);
  if (i % 6 === 0) ['pillar', 'spike', 'fissure', 'vacuum'].forEach((w, j) => sp.zones.push({ id: 6000 + telN++, kind: 'telegraph', what: w, el: ELS4[j], owner: 'o' + j, x: j * 3 - 6, y: 0, z: 4 + (i % 12), r: w === 'vacuum' ? 6 : 0.9, age: 0, life: 0.2 }));
  if (i % 10 === 0) for (const [type, el, what] of [['slam', 'fire'], ['slam', 'earth'], ['throw', 'fire', 'fire'], ['throw', 'water', 'water'], ['throw', 'wind', 'wind'], ['grab', 'earth'], ['heal', 'water'], ['mantle', 'earth'], ['hit', 'wind', 'melee'], ['hit', 'fire', 'melee'], ['impact', 'fire', 'pillar'], ['impact', 'wind', 'vacuum'], ['zorp', 'void']])
    sp.events.push({ type, el, what, kind: what === 'melee' ? 'melee' : type === 'impact' ? what : '', n: 3, pow: 2, x: R(-5, 5), y: 1, z: R(-5, 5), nx: 1, ny: 0, nz: 0 });
  for (const f of fighters) f.at = (f.at + DT) % 0.4;
  vfx.update(DT, (t += DT));
  const d = drawStats(); if (d.calls > worst2.calls) worst2.calls = d.calls; if (d.tris > worst2.tris) worst2.tris = d.tris;
  for (const [name, g] of Object.entries(G)) if (g && g.cap && g.n >= g.cap) full.add(name);
  for (const [name, ps] of Object.entries(G.particles)) if (ps.n >= ps.cap) full.add('particles.' + name);
}
checkFinite('all new effects');
const pc = Object.fromEntries(Object.entries(G.particles).map(([k, v]) => [k, v.n + '/' + v.cap]));
console.log('all new effects at once (5 zones, whip, 3 hovering boulders, 8 pieces, 8 fighters with every new status, telegraph bursts, events):', JSON.stringify(worst2), 'particles', JSON.stringify(pc), 'tx live', G.tx.filter((o) => o.t < o.dur).length);
assert.ok(worst2.calls < 120, 'draw calls over budget with every new effect');
assert.ok(worst2.tris < 150000, 'triangles over budget with every new effect');
assert.deepEqual([...full].filter((n) => !n.startsWith('particles.')), [], 'an instanced pool ran full: ' + [...full].join(' '));
assert.ok(G.tx.some((o) => o.type === 1) && G.tx.some((o) => o.type === 4), 'telegraph ends did not start their bursts');
// let the last bursts (a telegraph that ends starts one, up to 0.8 s) finish before the vanish check
sp.zones.length = 0; sp.shots.length = 0; sp.constructs.length = 0; fighters.length = 0; sp.events.length = 0;
for (let i = 0; i < 90; i++) vfx.update(DT, (t += DT));
assert.ok(G.tx.every((o) => o.t >= o.dur), 'a burst outlived its duration');
// ---------------------------------------------------------------- 2c. Indra and Yama, the arena hazards
{
  sp.shots.length = 0; sp.constructs.length = 0; sp.zones.length = 0; sp.events.length = 0; fighters.length = 0;
  for (let i = 0; i < 40; i++) vfx.update(DT, (t += DT));
  const F6 = [];
  for (let i = 0; i < 8; i++) {
    const f = makeFighter(i * 2); f.el = i % 2 ? 'shade' : 'storm'; f.b.y = i < 2 ? 3 : 0; f.b.x = i * 2 - 7; f.b.z = 2;
    Object.assign(f.status, { fly: i < 2 ? 1 : 0, mantle: i % 2 ? 0 : 1, mirror: i % 2 ? 1 : 0, mark: 1, root: i >= 6 ? 1 : 0, wet: 1 });
    f.act = ['jabL', 'staffL', 'jabR', 'staffR', 'upper', 'staffSpin', 'idle', 'drain'][i]; f.at = 0.1; f.charge = i === 4 || i === 5 ? 0.8 : 0;
    fighters.push(f); F6.push(f);
  }
  // two fighters on the arena hazards: one in the lava, one sliding on ice
  F6[6].b.x = -5; F6[6].status.root = 0; F6[7].b.x = 5; F6[7].b.vx = 6;
  const yama = F6[1], indra = F6[0];
  sp.shots.push({ id: 9001, el: 'storm', kind: 'bolt', pow: 1, x: -6, y: 1.4, z: 0, vx: 60, vy: 0, vz: 0, r: 0.15, jd: 4 },
    { id: 9002, el: 'storm', kind: 'vajra', pow: 3, x: -4, y: 1.4, z: -2, vx: 40, vy: 0, vz: 5, r: 0.4 },
    { id: 9003, el: 'shade', kind: 'bolt', pow: 3, x: -2, y: 1.4, z: -3, vx: 30, vy: 0, vz: 0, r: 0.3 },
    { id: 9004, el: 'shade', kind: 'danda', pow: 3, x: 0, y: 1.4, z: -4, vx: 30, vy: 2, vz: 0, r: 0.4 },
    { id: 9005, el: 'storm', kind: 'clap', pow: 2, x: 4, y: 0.1, z: -5, vx: 0, vy: 0, vz: 0, r: 3, age: 0.1, life: 0.4 },
    { id: 9006, el: 'storm', kind: 'elephant', pow: 3, x: -8, y: 0, z: 8, vx: 20, vy: 0, vz: 0, r: 2.5, h: 4, life: 1.5 },
    { id: 9007, el: 'storm', kind: 'arrow', pow: 1, i: 0, x: 0, y: 1.5, z: 6, vx: 50, vy: 2, vz: -3, r: 0.12 },
    { id: 9008, el: 'storm', kind: 'arrow', pow: 1, i: 1, x: 0, y: 1.5, z: 6, vx: 50, vy: 2, vz: 0, r: 0.12 },
    { id: 9009, el: 'storm', kind: 'arrow', pow: 1, i: 2, x: 0, y: 1.5, z: 6, vx: 50, vy: 2, vz: 3, r: 0.12 },
    { id: 9010, el: 'shade', kind: 'noose', pow: 2, owner: yama.id, x: 3, y: 1.3, z: 3, vx: 40, vy: 0, vz: 0, r: 0.4 });
  sp.zones.push({ id: 9101, kind: 'stormcloud', el: 'storm', x: -6, y: 0, z: -8, r: 4, h: 6, age: 0, life: 9 },
    { id: 9102, kind: 'shock', el: 'storm', x: 6, y: 0, z: -8, r: 3, h: 1, age: 0, life: 9 },
    { id: 9103, kind: 'grasp', el: 'shade', x: -3, y: 0, z: 10, x1: 3, z1: 10, r: 3, age: 0, life: 9 },
    { id: 9104, kind: 'shroud', el: 'shade', x: 8, y: 0, z: 8, r: 5, h: 4, age: 0, life: 9 },
    { id: 9105, kind: 'drain', el: 'shade', owner: yama.id, af: yama, tgt: indra.id, x: 0, y: 0, z: 0, r: 12, age: 0, life: 9 },
    { id: 9106, kind: 'buffalo', el: 'shade', owner: F6[3].id, af: F6[3], x: 0, y: 0, z: 0, r: 1.5, age: 0, life: 9 },
    { id: 9107, kind: 'shadow', el: 'shade', owner: F6[5].id, af: F6[5], x: 0, y: 0, z: 0, r: 0.8, age: 0, life: 9 },
    { id: 9108, kind: 'telegraph', what: 'judgment', el: 'shade', x: 0, y: 0, z: -10, r: 7, h: 0.2, age: 0, life: 9 });
  for (let i = 0; i < 6; i++) sp.constructs.push({ id: 9200 + i, gid: 9200, el: 'shade', kind: 'gate', x: -3 + i, y: 0, z: 12, w: 1, h: 3.5, d: 0.6, hp: 110 - i * 15, maxHp: 110, age: 0, life: 9, rise: 0.3 });
  let worst3 = { calls: 0, tris: 0 }, maxBoltV = 0, maxArcs = 0, maxOrbs = 0, maxClouds = 0;
  const full3 = new Set();
  const ARCS = ['spark', 'chain', 'strike', 'blink', 'mantle', 'drop', 'drain', 'mirror'];
  for (let i = 0; i < 150; i++) {
    sp.events.length = 0;
    for (const z of sp.zones) z.age += DT;
    for (const s2 of sp.shots) { s2.x += s2.vx * DT * 0.2; s2.z += s2.vz * DT * 0.2; if (s2.x > 12) s2.x = -12; }
    for (const c of sp.constructs) c.rise = Math.min(1, c.rise + DT * 2);
    if (i % 5 === 0) for (const kind of ARCS) sp.events.push({ type: 'arc', el: kind === 'drain' || kind === 'mirror' ? 'shade' : 'storm', kind, pow: 1 + (i % 3), x: R(-6, 6), y: kind === 'strike' || kind === 'drop' ? 10 : 1.2, z: R(-6, 6), x1: R(-6, 6), y1: 1.1, z1: R(-6, 6), what: '' });
    if (i % 10 === 0) for (const [type, el, kind, what] of [['impact', 'storm', 'blink', 'blink'], ['impact', 'shade', 'judgment', 'judgment'], ['slam', 'storm', 'drop', 'drop'], ['react', 'storm', 'conduct', 'conduct'],
      ['react', 'storm', 'shock', 'shock'], ['react', 'fire', 'burnaway', 'burnaway'], ['heal', 'shade', 'drain', ''], ['grab', 'storm', 'grab', ''], ['grab', 'shade', 'grab', ''], ['throw', 'storm', 'hurl', 'storm'], ['throw', 'shade', 'hurl', 'shade'],
      ['hit', 'storm', 'melee', 'melee'], ['hit', 'shade', 'melee', 'melee'], ['hit', 'storm', 'chain', 'chain'], ['impact', 'storm', 'bolt', ''], ['impact', 'shade', 'bolt', ''], ['cast', 'storm', 't1', ''], ['cast', 'shade', 't4', '']])
      sp.events.push({ type, el, kind, what, n: 3, pow: 2, x: R(-5, 5), y: 1, z: R(-5, 5), nx: 1, ny: 0, nz: 0, id: 9108 });
    for (const f of fighters) f.at = (f.at + DT) % 0.5;
    vfx.update(DT, (t += DT));
    const d = drawStats(); if (d.calls > worst3.calls) worst3.calls = d.calls; if (d.tris > worst3.tris) worst3.tris = d.tris;
    maxBoltV = Math.max(maxBoltV, G.bolts.n); maxArcs = Math.max(maxArcs, G.arcs.filter((o) => o.t < o.dur).length); maxOrbs = Math.max(maxOrbs, G.orbs.n); maxClouds = Math.max(maxClouds, G.clouds.n);
    for (const [name, g] of Object.entries(G)) if (g && g.cap && g.n >= g.cap) full3.add(name);
    if (i === 30) {
      for (const g of ['orbs', 'clouds', 'vajras', 'staffs', 'elephants']) assert.ok(G[g].n > 0, 'nothing drawn in ' + g);
      assert.ok(G.mounts.some((M) => M.kind === 'buffalo' && M.m.group.visible), 'the Buffalo Charge does not draw the buffalo (mounts.js)');
      assert.ok(G.bolts.n > 0, 'no lightning drawn');
      assert.ok(G.columns.n >= 6, 'the Gate of Naraka is not drawn');
      const ty = new Set(); for (let k = 0; k < G.decals.n; k++) ty.add(Math.round(G.decals.ap.array[k * 4]));
      for (const want of [14, 15, 16, 17, 18]) assert.ok(ty.has(want), 'decal type ' + want + ' (scar, shock, shadow, wheel, root) not drawn: ' + [...ty].join(','));
      const lavaFire = G.fireG.n; assert.ok(lavaFire >= 2, 'no burning feet in the lava');
    }
  }
  checkFinite('Indra and Yama');
  const pc3 = Object.fromEntries(Object.entries(G.particles).map(([k, v]) => [k, v.n + '/' + v.cap]));
  console.log('Indra and Yama at once (10 shots, 8 zones, a 6-piece gate, 8 fighters with every new status, arcs and events, both hazards):', JSON.stringify(worst3),
    'bolt verts', maxBoltV + '/' + G.bolts.cap, 'arcs', maxArcs + '/' + G.arcs.length, 'orbs', maxOrbs + '/' + G.orbs.cap, 'clouds', maxClouds + '/' + G.clouds.cap, 'particles', JSON.stringify(pc3));
  assert.ok(worst3.calls < 120, 'draw calls over budget with Indra and Yama');
  assert.ok(worst3.tris < 200000, 'triangles over budget with Indra and Yama: ' + worst3.tris);
  assert.deepEqual([...full3], [], 'a pool ran full with Indra and Yama: ' + [...full3].join(' '));
  assert.ok(maxBoltV < G.bolts.cap * 0.9, 'the lightning strip buffer is nearly full');
  // a shroud seen from inside: the dome is drawn, and the effect lights stay finite; nothing lingers after
  sp.zones.length = 0; sp.shots.length = 0; sp.constructs.length = 0; fighters.length = 0; sp.events.length = 0;
  for (let i = 0; i < 90; i++) vfx.update(DT, (t += DT));
  assert.equal(G.bolts.n, 0, 'lightning lingers'); assert.equal(G.orbs.n, 0); assert.equal(G.elephants.n, 0); assert.ok(G.mounts.every((M) => !M.m.group.visible), 'a mount lingers');
}

// ---------------------------------------------------------------- 2d. round 4: six fighters in wrath, finishers, emotes, mounts, props
{
  sp.shots.length = 0; sp.constructs.length = 0; sp.zones.length = 0; sp.events.length = 0; fighters.length = 0;
  for (let i = 0; i < 40; i++) vfx.update(DT, (t += DT));
  // the arena: flames records (flames.js sources), a water pool, a destruct manager stand-in that records what vfx asks of it
  const sets = [], impulses = [], A0 = ctx.arena;
  const flames = []; for (let i = 0; i < 12; i++) flames.push({ i, x: -20 + i * 4, y: 1, z: -14, r: 0.3, kind: i % 3 ? 'torch' : 'brazier', k: 1, lx: 0, lz: 0 });
  const props = [{ id: 0, kind: 'tree', x: 6, y: 0, z: -10, r: 0.6, h: 5, burning: 2, broken: false }, { id: 1, kind: 'pillar', x: -6, y: 0, z: -10, r: 0.5, h: 4, burning: 0, broken: false }];
  const D = { list: props, rubble: [{ x: 4, y: 0, z: 4, n: 12 }], onStage: null, impulse(x, y, z, r, p, up) { assert.ok(Number.isFinite(x + y + z + r + p + up), 'impulse NaN'); impulses.push(r); return 0; } };
  ctx.arena = { ...A0, flames, water: [{ x0: 10, x1: 16, z0: 8, z1: 14, y: 0 }], ice: [], destruct: D, flameSet(i, k, lx, lz) { assert.ok(Number.isInteger(i) && Number.isFinite(k + lx + lz), 'flameSet input'); sets.push([i, k, lx, lz]); } };
  const sounds = []; ctx.sfx = { play(n, v) { assert.ok(typeof n === 'string' && Number.isFinite(v) && v >= 0, 'sound cue'); sounds.push(n); } };
  // six devas, every one raging; the first pair a finisher (attacker and victim), the rest emoting and in the new blows
  const F = [];
  for (let i = 0; i < 6; i++) {
    const f = makeFighter(0); f.id = 'r' + i; f.num = i; f.el = EL6[i]; f.b.x = -10 + i * 4; f.b.z = 0; f.yaw = 0;
    Object.assign(f.status, { rage: 6 }); f.handPos = (side, out) => out.set(f.b.x + (side ? -0.3 : 0.3), f.b.y + 1.3, f.b.z + 0.4);
    f.chestPos = (out) => out.set(f.b.x, f.b.y + 1.2, f.b.z); f.headPos = (out) => out.set(f.b.x, f.b.y + 1.7, f.b.z);
    fighters.push(f); F.push(f);
  }
  const vict = [];
  for (let i = 0; i < 6; i++) { const v = makeFighter(1); v.id = 'v' + i; v.el = EL6[(i + 1) % 6]; v.b.x = F[i].b.x; v.b.z = 1.25; v.status.finv = 3; v.act = 'finV'; v.fk = i; v.headPos = (out) => out.set(v.b.x, v.b.y + 1.7, v.b.z); vict.push(v); }
  const SIGN = ['em_sign', 'em_pranam', 'em_dhyana', 'em_shankha'], BLOWS = ['flurry', 'sig_fire', 'breaker', 'launcher', 'smash2', 'meteor', 'airstrike', 'ramH', 'signature'];
  const id0 = 20000; let worst4 = { calls: 0, tris: 0 }, seen = new Set(), mountMax = 0, seatA = 0, seatB = 0, cpu = 0;
  const full4 = new Set();
  const trisOf = (o) => (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  const phase = (n) => (n < 300 ? 'fin' : n < 600 ? 'emote' : 'blows');
  for (let n = 0; n < 900; n++) {
    sp.events.length = 0;
    const ph = phase(n), tt = (n % 300) * DT;
    if (n === 300 || n === 600) { fighters.length = 6; for (const v of vict) v.status.finv = 0; }
    if (n === 0) for (const v of vict) fighters.push(v);
    for (let i = 0; i < 6; i++) {
      const f = F[i];
      if (ph === 'fin') { f.act = 'finA'; f.status.fin = 3; f.at = tt % (EL[f.el].finisher.dur + 0.2); vict[i].at = f.at; }
      else if (ph === 'emote') { f.status.fin = 0; f.act = tt < 3.2 ? 'em_sign' : SIGN[1 + (i % 3)]; f.at = tt < 3.2 ? tt : tt - 3.2; }
      else { f.act = BLOWS[(i + Math.floor(tt / 0.6)) % BLOWS.length]; f.at = tt % 0.6; }
    }
    // the wrath strikes and the rides, each re-made as its life runs out
    if (n % 90 === 0) {
      const W = (el) => EL[el].wrath, base = id0 + n * 10;
      sp.shots.length = 0; sp.zones.length = 0;
      sp.shots.push({ id: base, el: 'fire', kind: 'serpent', x: -10, y: 2, z: -12, vx: 0, vy: 0, vz: W('fire').speed, r: W('fire').r, age: 0, life: W('fire').life, sx: -20, sy: 1, sz: -14, tgt: 'r1' },
        { id: base + 1, el: 'earth', kind: 'rubble', x: 4, y: 1.5, z: 4, vx: 0, vy: 0, vz: 0, r: W('earth').r, age: 0, life: 3, wait: W('earth').wait, sx: 4, sy: 0, sz: 4 },
        { id: base + 2, el: 'fire', kind: 'awaken', x: -10, y: 0.1, z: 0, r: 0.5, age: 0, life: EL.fire.rage.grow + 0.08 });
      sp.zones.push({ id: base + 3, kind: 'spout', el: 'water', x: 0, y: 0, z: 6, r: W('water').radius, h: W('water').h, age: 0, life: W('water').delay + W('water').life, dl: W('water').delay, sx: 13, sy: 0, sz: 11, tgt: 'r2' },
        { id: base + 4, kind: 'skybolt', el: 'storm', x: 4, y: 0, z: 6, r: W('storm').radius, age: 0, life: W('storm').delay + W('storm').life, dl: W('storm').delay },
        { id: base + 5, kind: 'preta', el: 'shade', x: 8, y: 0, z: 6, r: W('shade').radius, age: 0, life: W('shade').delay + W('shade').life, dl: W('shade').delay, tgt: 'r0' },
        { id: base + 6, kind: 'twister', el: 'wind', x: -4, y: 0, z: 6, r: W('wind').radius, h: W('wind').h, age: 0, life: W('wind').dur, tgt: 'r3' },
        { id: base + 7, kind: 'airavata', el: 'storm', x: 0, y: 0, z: 0, r: EL.storm.ult.radius, age: 0, life: EL.storm.ult.self.dur, af: F[4], owner: 'r4' },
        { id: base + 8, kind: 'buffalo', el: 'shade', x: 0, y: 0, z: 0, r: 1.5, age: 0, life: 1.2, af: F[5], owner: 'r5' },
        { id: base + 9, kind: 'telegraph', what: 'mshock', el: 'earth', x: -2, y: 0, z: -4, r: 3, age: 0, life: 0.3 });
      for (let i = 0; i < 6; i++) sp.zones.push({ id: base + 20 + i, kind: 'sig', el: EL6[i], what: EL6[i], x: -10 + i * 4, y: 0, z: 1.4, x1: 0, z1: 1, r: EL[EL6[i]].combo.sig.radius || 1.5, h: 3, age: 0, life: 0.9 });
    }
    for (const s2 of sp.shots) { s2.age += DT; s2.z += s2.vz * DT; if (s2.wait > 0) s2.wait = Math.max(0, s2.wait - DT); }
    for (const z2 of sp.zones) z2.age += DT;
    if (n % 30 === 0) for (let k2 = 7; k2 <= 15; k2++) sp.events.push({ type: 'hit', el: EL6[k2 % 6], kind: 'melee', what: 'melee', pow: k2 + 1, x: R(-8, 8), y: 1.2, z: R(-2, 2), nx: 0, ny: 0, nz: -1, id: 1 });
    if (n % 45 === 0) sp.events.push({ type: 'fin', el: 'shade', kind: 'finisher', pow: 5, x: 0, y: 1, z: 1, what: 'v5' }, { type: 'burst', el: 'wind', x: 2, y: 1, z: 0 }, { type: 'impact', el: 'earth', kind: 'mshock', what: 'mshock', pow: 2, x: -2, y: 0, z: -4, id: id0 + 9 }, { type: 'slam', el: 'earth', x: 3, y: 0, z: 3 });
    const c0 = performance.now(); vfx.update(DT, (t += DT)); cpu += performance.now() - c0;
    const d = drawStats(); let mv = 0;
    for (const M of G.mounts) if (M.m.group.visible) { mv++; for (const o of M.m.meshes) if (o.visible) { d.calls++; d.tris += trisOf(o); } }
    if (d.calls > worst4.calls) worst4.calls = d.calls; if (d.tris > worst4.tris) worst4.tris = d.tris; mountMax = Math.max(mountMax, mv);
    for (const g of ['dutas', 'makaras', 'antelopes', 'hands', 'scalesG', 'kunds', 'saplings', 'tufts', 'iceBalls', 'skyC', 'fireG', 'waterG', 'columnsW', 'funnels', 'rocks', 'waves']) if (G[g].n > 0) seen.add(g);
    for (const [name, g] of Object.entries(G)) if (g && g.cap && g.n >= g.cap) full4.add(name);
    if (Number.isFinite(F[4].seat)) seatA = Math.max(seatA, F[4].seat); if (Number.isFinite(F[5].seat)) seatB = Math.max(seatB, F[5].seat);
    if (n % 60 === 0) checkFinite('round 4 frame ' + n);
  }
  checkFinite('round 4');
  console.log('round 4 (six devas in wrath, six finishers, the emotes, the new blows, every wrath strike, both mounts, props):', JSON.stringify(worst4), 'mounts at once', mountMax,
    'vfx.update', (cpu / 900).toFixed(2), 'ms/frame', 'flame sets', sets.length, 'impulses', impulses.length, 'sounds', sounds.length);
  for (const g of ['dutas', 'makaras', 'antelopes', 'hands', 'scalesG', 'kunds', 'saplings', 'tufts', 'iceBalls', 'skyC']) assert.ok(seen.has(g), 'never drawn: ' + g);
  assert.ok(mountMax >= 2, 'Airavata and the buffalo are not drawn under their riders');
  assert.ok(seatA > 2.4 && seatB > 1 && seatA > seatB, 'the rider seat heights (f.seat) from mount.seat: ' + seatA.toFixed(2) + ' / ' + seatB.toFixed(2));
  assert.ok(worst4.calls < 120, 'draw calls over budget in the round 4 fight: ' + worst4.calls);
  assert.ok(worst4.tris < 320000, 'triangles over budget in the round 4 fight: ' + worst4.tris);
  assert.deepEqual([...full4], [], 'a pool ran full in the round 4 fight: ' + [...full4].join(' '));
  // a Yamaduta wears a rounded cowl, never a pointed hood, and carries a noose, not a staff: nothing rises above the head
  { const p = G.dutas.mesh.geometry.attributes.position; let top = 0, x = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) > top) { top = p.getY(i); x = p.getX(i); }
    assert.ok(top < 2.15 && Math.abs(x) < 0.25, 'the Yamaduta has a peak or a staff above the cowl: ' + top.toFixed(2) + ' m at x ' + x.toFixed(2)); }
  // the realm's flames lean toward the raging Agni and burn taller, through the arena's flameSet
  const agni = F[0], lean = sets.filter(([i, k, lx]) => k > 1.05 && Math.sign(lx) === Math.sign(agni.b.x - flames[i].x));
  assert.ok(lean.length >= 4, 'the arena flames do not lean toward Agni: ' + lean.length);
  assert.ok(impulses.length > 10, 'blasts and twisters do not shove the loose debris (destruct.impulse)');
  // props: the stage hook is ours and survives every stage (and junk)
  assert.equal(D.onStage, vfx.onStage, 'vfx did not install destruct.onStage');
  for (const st of [1, 2, 3, 4]) for (const p of props) D.onStage(p, st, { x: p.x + 2, y: 0.5, z: p.z, dx: 1, dz: 0, el: 'storm', land: st === 4 });
  D.onStage(props[0], 2, { el: 'fire', burn: true }); D.onStage(null, 1); D.onStage({ x: NaN }, 3, null); D.onStage({ x: 1, y: 0, z: 1 }, 9, {});
  assert.ok(sounds.includes('heavy') && sounds.includes('thud'), 'no sound cues for the prop stages: ' + sounds.join(','));
  // when the wrath ends the flames go back to the arena's own strength, unleaning
  for (const f of F) f.status.rage = 0;
  sets.length = 0; for (let i = 0; i < (EL.fire.wrath.dim + 0.5) / DT; i++) vfx.update(DT, (t += DT));      // a dimmed source flame comes back after wrath.dim
  assert.ok(flames.every((s) => Math.abs(s.k - 1) < 1e-6 && s.lx === 0 && s.lz === 0), 'the flames did not settle back after the wrath');
  sp.shots.length = 0; sp.zones.length = 0; fighters.length = 0; sp.events.length = 0;
  for (let i = 0; i < 60; i++) vfx.update(DT, (t += DT));
  assert.ok(G.mounts.every((M) => !M.m.group.visible), 'a mount lingers after its ride');
  ctx.arena = A0; delete ctx.sfx;
  // the cost of a busy fight: four fighters as before, then six in wrath with the round's effects (CPU of vfx.update)
  const busy = (nf, rage) => {
    fighters.length = 0; sp.shots.length = 0; sp.zones.length = 0;
    for (let i = 0; i < nf; i++) { const f = makeFighter(i); f.el = EL6[i]; f.status.rage = rage; f.act = rage ? BLOWS[i] : 'jabL'; fighters.push(f); }
    for (let i = 0; i < 20; i++) sp.shots.push({ id: 31000 + i, el: EL6[i % 6], kind: 'bolt', pow: 2, x: i - 10, y: 1.5, z: 0, vx: 0, vy: 0, vz: 20, r: 0.3, age: 0, life: 9 });
    for (let i = 0; i < 30; i++) vfx.update(DT, (t += DT));
    const c1 = performance.now(); for (let i = 0; i < 240; i++) { for (const f of fighters) f.at = (f.at + DT) % 0.6; vfx.update(DT, (t += DT)); } return (performance.now() - c1) / 240;
  };
  const b4 = busy(4, 0), b6 = busy(6, 6);
  console.log('cost (CPU, vfx.update): four fighters', b4.toFixed(2), 'ms · six raging fighters', b6.toFixed(2), 'ms');
  fighters.length = 0; sp.shots.length = 0; for (let i = 0; i < 200; i++) vfx.update(DT, (t += DT));      // the rain and the sky deck ease out
  assert.equal(G.skyC.n, 0, 'the sky deck lingers long after the wrath');
}

// ---------------------------------------------------------------- 3. vanish
sp.shots.length = 0; sp.constructs.length = 0; sp.zones.length = 0; sp.events.length = 0; fighters.length = 0;
const ENTITY_GROUPS = ['columns', 'rocks', 'ices', 'waterG', 'columnsW', 'waves', 'fireG', 'flames', 'sheets', 'funnels', 'crescs', 'discs', 'shields', 'orbs', 'clouds', 'vajras', 'staffs', 'elephants', 'buffalos',
  'dutas', 'makaras', 'antelopes', 'hands', 'scalesG', 'kunds', 'saplings', 'tufts', 'iceBalls', 'skyC'];
let gone = -1;
for (let i = 0; i < 40; i++) {
  vfx.update(DT, (t += DT));
  const busy = vfx.stats().records > 0 || ENTITY_GROUPS.some((g) => G[g].n > 0) || G.rib.n > 0 || G.fists.some((m) => m.visible);
  if (!busy && gone < 0) gone = (i + 1) * DT;
}
console.log('vanish: every entity visual hidden/recycled after', gone.toFixed(3), 's');
assert.ok(gone >= 0 && gone <= 0.5 + 1e-6, 'a vanished entity was still drawn after 0.5 s');
// one entity at a time too: the record is recycled and the same id can come back
sp.shots.push({ id: 7, el: 'fire', kind: 'bolt', pow: 2, x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 20, r: 0.3 });
vfx.update(DT, (t += DT)); assert.equal(G.fireG.n, 1);
sp.shots.length = 0; for (let i = 0; i < 31; i++) vfx.update(DT, (t += DT));
assert.equal(vfx.stats().records, 0); assert.equal(G.fireG.n, 0);
console.log('vanish: single shot recycled ok; churn records bounded; scene object count stable at', countObjects());

// ---------------------------------------------------------------- 3b. light budget, light pools, heat sources, detail texture
{
  const lit = () => G.lights.filter((l) => l.visible).length;
  sp.zones.push({ id: 8001, kind: 'fireline', el: 'fire', x: -4, y: 0, z: 0, x1: 4, z1: 0, h: 3, age: 0.5, life: 9 }, { id: 8002, kind: 'firetornado', el: 'fire', x: 0, y: 0, z: 5, r: 2.4, h: 7, age: 0, life: 9 },
    { id: 8003, kind: 'tempest', el: 'wind', x: 6, y: 0, z: -4, r: 6, age: 0, life: 9 });
  for (let i = 0; i < 16; i++) sp.shots.push({ id: 8100 + i, el: i % 2 ? 'fire' : 'water', kind: 'bolt', pow: 1 + (i % 3), x: i - 8, y: 1.5, z: 3, vx: 0, vy: 0, vz: 20, r: 0.3, age: 0, life: 2 });
  const counts = {};
  for (const n of [6, 8, 10, 12, 99, undefined]) {
    scene.userData.fxLights = n; for (let i = 0; i < 3; i++) vfx.update(DT, (t += DT));
    counts[n] = lit();
    assert.equal(lit(), n === undefined ? 6 : Math.min(n, 12), 'visible point lights do not follow scene.userData.fxLights=' + n);
    assert.ok(G.lights.filter((l) => !l.visible).every((l) => l.intensity === 0), 'a switched-off light kept its intensity');
    assert.ok(G.lights.filter((l) => l.visible && l.intensity > 0).length === lit(), 'busy scene: not every light in the budget was used');
  }
  const H = scene.userData.fxHeat, hn = H && H.n;
  assert.ok(H && H.n > 0 && H.n <= 8, 'heat sources not published (or over 8): ' + (H && H.n));
  for (let i = 0; i < H.n * 6; i++) assert.ok(Number.isFinite(H.data[i]), 'NaN in heat source data');
  assert.ok([...Array(H.n).keys()].some((i) => H.data[i * 6 + 5] === 1) && [...Array(H.n).keys()].some((i) => H.data[i * 6 + 5] === 0), 'heat sources should hold both fire heat and wind');
  const pools = G.decals.n;
  assert.ok(pools > 10, 'no light pools on the ground under fires and shots: ' + pools);
  checkFinite('lighting');
  sp.zones.length = 0; sp.shots.length = 0; for (let i = 0; i < 40; i++) vfx.update(DT, (t += DT));
  assert.equal(scene.userData.fxHeat.n, 0, 'heat sources linger after the effects are gone');
  // the detail texture: every channel centred on 0.5 and seamless (the wrap step is no bigger than an ordinary step)
  const tex = makeNoiseTex(64), D = tex.image.data, N = 64;
  for (let c = 0; c < 4; c++) {
    let m = 0, step = 0, wrap = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { m += D[(j * N + i) * 4 + c]; if (i < N - 1) step += Math.abs(D[(j * N + i + 1) * 4 + c] - D[(j * N + i) * 4 + c]); }
    for (let j = 0; j < N; j++) wrap += Math.abs(D[(j * N) * 4 + c] - D[(j * N + N - 1) * 4 + c]);
    m /= N * N; step /= N * (N - 1); wrap /= N;
    assert.ok(Math.abs(m - 127.5) < 8, `noise channel ${c} mean ${m}`);
    assert.ok(wrap < step * 2.5 + 2, `noise channel ${c} does not tile: wrap step ${wrap.toFixed(1)} vs ${step.toFixed(1)}`);
  }
  console.log('lighting: visible lights per budget', JSON.stringify(counts), '· heat sources', hn, '· ground light pools', pools, '· noise texture tiles and is centred');
  scene.userData.fxLights = 6;
}

// ---------------------------------------------------------------- 3c. flames.js: the realm's fires (docs/ROUND4.md section 7)
{
  const sc = new THREE.Scene(), F = createFlames(sc, { max: 300 });
  assert.equal(F.meshes.length, 2, 'flames: two draw calls (flames, embers)');
  assert.ok(F.meshes.every((m) => m.parent === sc && m.frustumCulled === false), 'flames meshes in the scene, never culled as a whole');
  const KS = ['diya', 'torch', 'brazier', 'pyre', 'lamp?', undefined];
  for (let i = 0; i < 260; i++) F.add({ x: R(-40, 40), y: R(0, 6), z: R(-40, 40), size: maybe(R(0.5, 2)), kind: pick(KS), k: maybe(R(0, 1.5)) });
  assert.equal(F.add({ x: NaN, y: 0, z: 0 }), -1, 'non-finite flame refused'); assert.equal(F.add(), -1, 'empty flame refused');
  for (let i = 0; i < 60; i++) F.add({ x: i * 0.4, y: 0.1, z: 3, kind: 'diya' });
  assert.equal(F.count, 300); assert.equal(F.add({ x: 0, y: 0, z: 0 }), -1, 'past max refused');
  assert.equal(F.sources.length, 300); for (const s of F.sources) assert.ok(['diya', 'torch', 'brazier', 'pyre'].includes(s.kind) && s.r > 0 && s.k >= 0 && s.k <= 1.5, 'flame source record');
  assert.ok(Array.isArray(sc.userData.fxFlames) && sc.userData.fxFlames.includes(F.cand), 'flames register their light candidates');
  const cam2 = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500); cam2.position.set(0, 10, 20); cam2.updateMatrixWorld(true);
  let tt = 0;
  for (let f = 0; f < 400; f++) {
    if (Math.random() < 0.3) F.set(Math.floor(R(-5, 310)), pick([R(0, 1.5), NaN, -1, 9]), pick([R(-1, 1), NaN, 99, undefined]), pick([R(-1, 1), undefined]));
    F.update(pick([DT, DT, NaN, -1, 5]), maybe(tt += DT, 0.8), maybe(cam2, 0.9));
    assert.ok(F.cand.n <= 16, 'too many flame light candidates');
    for (let i = 0; i < F.cand.n * 6; i++) assert.ok(Number.isFinite(F.cand.data[i]), 'NaN in flame candidates');
  }
  for (const m of F.meshes) for (const [nm, a] of Object.entries(m.geometry.attributes)) if (a.isInstancedBufferAttribute) for (let i = 0; i < m.geometry.instanceCount * 4; i++) assert.ok(Number.isFinite(a.array[i]), 'NaN in flames ' + nm);
  for (let i = 0; i < 300; i++) { const k = F.level[i]; assert.ok(Number.isFinite(k) && k >= 0 && k < 2, 'flame level'); }
  // strength eases: set, one frame later it moved part way, a second later it is there
  F.set(0, 1.5, 0.5, 0); for (let i = 0; i < 120; i++) F.update(DT, tt += DT, cam2); const a0 = F.meshes[0].geometry.attributes.iK.array[0];
  F.set(0, 0, 0, 0); F.update(DT, tt += DT, cam2); const a1 = F.meshes[0].geometry.attributes.iK.array[0];
  assert.ok(a0 === 1.5 && a1 > 1 && a1 < a0, 'a flame put out fades, it does not pop: ' + a0 + ' -> ' + a1);
  for (let i = 0; i < 90; i++) F.update(DT, tt += DT, cam2);
  assert.equal(F.meshes[0].geometry.attributes.iK.array[0], 0, 'a flame put out ends at 0');
  // nothing per frame is random: same time, same candidates
  const snap = () => Array.from(F.cand.data.slice(0, F.cand.n * 6));
  F.update(0, 50, cam2); const c1 = snap(); F.update(0, 50, cam2); assert.deepEqual(snap(), c1, 'flame candidates differ for the same time');
  // vfx.js takes the candidates: with no effects at all, the arena fires get the effect lights and the big ones shimmer
  const sc2 = new THREE.Scene(), v2 = createVfx(sc2, { cam: cam2 }), F2 = createFlames(sc2, { max: 8 });
  F2.add({ x: 0, y: 0, z: 0, kind: 'pyre' }); F2.add({ x: 3, y: 1, z: 0, kind: 'brazier' }); F2.add({ x: -2, y: 1.5, z: 0, kind: 'torch' });
  for (let i = 0; i < 30; i++) { F2.update(DT, i * DT, cam2); v2.update(DT); }
  assert.ok(v2.stats().lights >= 3, 'vfx gives the arena fires its lights: ' + v2.stats().lights);
  assert.ok(sc2.userData.fxHeat.n >= 1, 'the pyre does not shimmer');
  F2.dispose(); assert.ok(!sc2.userData.fxFlames.length && !sc2.children.some((o) => o.name === 'flames'), 'dispose removes flames and their candidates');
  for (let i = 0; i < 80; i++) v2.update(DT);
  assert.equal(v2.stats().lights, 0, 'the lights fade out after the fires are gone');
  console.log('flames: 300 flames churned (bad input refused, eased strength, bounded finite candidates), vfx lights them, dispose clean');
}

// ---------------------------------------------------------------- 4. static scan of the update path
const UPDATE_FUNCS = ['groundBelow', 'ringAt', 'decalLine', 'txAdd', 'txRate', 'drawFireTornado', 'drawRain', 'drawBlazeZone', 'drawWhirl', 'teleTick', 'teleEnd', 'isBurst', 'teleBurst', 'stepTx', 'txPillar', 'txSpike',
  'txErupt', 'txImplode', 'txFireRing', 'txGust', 'drawWhip', 'drawHover', 'meleeHit', 'grabFx', 'throwFx', 'slamFx', 'healFx', 'limbPos', 'meleeLimb', 'drawMelee', 'holderOf', 'drawMoves', 'drawFly', 'update', 'syncList', 'getRec', 'drawRec', 'drawShot', 'shotTrail', 'drawFireShot', 'drawWaterShot', 'drawRockShot', 'drawWindShot', 'drawGenericShot', 'drawGust',
  'drawCinderRing', 'drawQuake', 'drawWave', 'drawMeteor', 'drawVortex', 'drawConstruct', 'drawZone', 'drawFireline', 'drawFist', 'handleEvent', 'getF', 'frate', 'drawFighter',
  'stepFlashes', 'stepDecals', 'stepDebris', 'ground', 'shakeAt', 'lightCand', 'heatCand', 'pickHeat', 'pickLights', 'flameCands', 'flash', 'decal', 'debris', 'burst', 'smoke', 'leaves', 'trailAdd', 'trailAlive', 'rate', 'setDirQ', 'mat',
  'fById', 'propTip', 'sparks', 'wisps', 'motes', 'zap', 'arcAdd', 'stepArcs', 'drawRainbow', 'loopAt', 'drawSparkBolt', 'drawForceBolt', 'drawVajra', 'drawDanda', 'radialArcs', 'drawClap', 'drawElephant', 'drawArrow', 'drawNoose',
  'puffAt', 'drawStormCloud', 'drawShock', 'drawGate', 'drawGrasp', 'drawShroud', 'drawDrain', 'drawBuffalo', 'drawShadowWalk', 'drawJudgment', 'txVerdict', 'txDrop', 'drawMantle', 'inHaz', 'drawHazard', 'conductFx', 'blinkFx', 'mirrorFlash', 'drainPulse',
  // round 4
  'sm01', 'bell', 'crossed', 'chestOf', 'headOf', 'push', 'ropePts', 'r4Fighter', 'afterImages', 'dissolve', 'drawRage', 'drawAwaken', 'txAwake', 'wrathWorld', 'leanFlames', 'dimFlame', 'churn', 'stirRubble',
  'shadeGround', 'realmRain', 'skyDeck', 'drawSerpent', 'drawRubble', 'drawSpout', 'drawSkybolt', 'drawPreta', 'drawTwister', 'isSig', 'comboLimb', 'comboTwo', 'comboWin', 'comboHit', 'mshockFx', 'drawSig', 'finStartFx',
  'finFoe', 'drawFin', 'finFire', 'finWater', 'finEarth', 'finWind', 'finStorm', 'finShade', 'drawEmote', 'txSound', 'emSign', 'useMount', 'mountOpacity', 'mountsEnd', 'drawMountZone', 'ghostMount', 'propFire', 'hookProps', 'cue', 'onStage'];
const UPDATE_METHODS = { IG: ['begin', 'add', 'end'], Bill: ['begin', 'push', 'end'], PSys: ['style', 'emit', 'copy', 'step'], Ribbon: ['begin', 'vert', 'strip', 'poly', 'end'] };
function bodyAt(src, idx) {
  let i = src.indexOf('{', idx), depth = 0;
  for (let j = i; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1); }
  throw new Error('unbalanced');
}
function clean(b) { return b.replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'/g, "''").replace(/case\s+[^:]+:\s*\{/g, '').replace(/default:\s*\{/g, ''); }
const BAD = [[/\bnew\s/, 'new'], [/(?:[=(,:?]|\breturn)\s*[\[{]/, 'array/object literal'], [/=>/, 'closure'], [/for\s*\(\s*(?:const|let|var)\s+\w+\s+of\b/, 'for..of'], [/\.(?:map|filter|forEach|reduce|slice|concat|splice)\(/, 'allocating array method'], [/`/, 'template string']];
const problems = [];
const scanned = [];
for (const name of UPDATE_FUNCS) {
  const m = new RegExp(`function ${name}\\s*\\(`).exec(SRC);
  if (!m) { problems.push('missing function ' + name); continue; }
  const b = clean(bodyAt(SRC, m.index));
  for (const [re, what] of BAD) if (re.test(b)) problems.push(`${name}: ${what}: ${b.match(re)[0]}`);
  scanned.push(name);
}
for (const [cls, ms] of Object.entries(UPDATE_METHODS)) {
  const ci = SRC.indexOf(`class ${cls} `); const cb = bodyAt(SRC, ci);
  for (const name of ms) {
    const m = new RegExp(`\\n\\s+${name}\\([^)]*\\)\\s*\\{`).exec(cb);
    if (!m) { problems.push(`missing method ${cls}.${name}`); continue; }
    const b = clean(bodyAt(cb, m.index));
    for (const [re, what] of BAD) if (re.test(b)) problems.push(`${cls}.${name}: ${what}: ${b.match(re)[0]}`);
    scanned.push(cls + '.' + name);
  }
}
assert.deepEqual(problems, [], 'allocation in the update path');
console.log(`static scan: ${scanned.length} update-path functions clean:`, scanned.join(' '));

// ---------------------------------------------------------------- 5. GLSL
// integer literals where GLSL ES 3.00 wants floats (desktop GL would accept them silently)
const glslBlocks = [...(SRC + fs.readFileSync(path.join(here, '../public/js/flames.js'), 'utf8')).matchAll(/\/\* glsl \*\/`([^`]*)`/g)].map((m) => m[1]);
const patch = [...SRC.matchAll(/'#include <(?:begin_vertex|emissivemap_fragment)>', `([^`]*)`/g)].map((m) => m[1]);
const intLint = [];
for (const blk of [...glslBlocks, ...patch]) {
  for (const line of blk.split('\n')) {
    if (/^\s*#|for \(int/.test(line)) continue;
    const l = line.replace(/\$\{[^}]*\}/g, '').replace(/\[\d+\]/g, '[]').replace(/\b\w*\d\w*\b(?=\s*\()/g, 'f').replace(/\b[a-zA-Z_]\w*\d\b/g, 'id').replace(/\bvec[234]\b|\bmat[234]\b/g, 'T');
    for (const m of l.matchAll(/(?<![\w.])\d+(?![\w.])/g)) intLint.push(line.trim() + '   <- ' + m[0]);
  }
}
assert.deepEqual(intLint, [], 'integer literals in GLSL');
console.log(`glsl lint: ${glslBlocks.length + patch.length} shader blocks, no integer literals`);

const sources = captureShaders();
console.log(`glsl capture: three generated ${sources.length} shader stages for the vfx materials`);
if (process.platform === 'darwin') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-glsl-'));
  const jf = path.join(tmp, 'shaders.json');
  fs.writeFileSync(jf, JSON.stringify(sources.map((s) => ({ ...s, src: s.src.replace('#version 300 es', '#version 410').replace(/^precision .*$/gm, '') }))));
  let out = '';
  try { out = execFileSync('python3', ['-I', '-c', PY, jf], { encoding: 'utf8' }); }
  catch (e) { console.log(e.stdout || ''); console.log(e.stderr || ''); assert.fail('GLSL compile failed'); }
  console.log(out.trim());
} else console.log('glsl compile: skipped (needs macOS OpenGL)');
console.log('ALL VFX TESTS PASSED');

function captureShaders() {
  const caught = []; let idc = 1;
  const P = { VERSION: 'WebGL 2.0', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_SIZE: 4096, MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32,
    MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 15, MAX_FRAGMENT_UNIFORM_VECTORS: 224, MAX_CUBE_MAP_TEXTURE_SIZE: 4096, MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 256, MAX_SAMPLES: 4,
    MAX_VIEWPORT_DIMS: new Int32Array([4096, 4096]), COLOR_CLEAR_VALUE: new Float32Array(4), SCISSOR_BOX: new Int32Array(4), VIEWPORT: new Int32Array(4) };
  let canvas;
  const gl = new Proxy({}, { get(o, k) {
    if (k === 'getParameter') return (p) => P[p] ?? 0;
    if (k === 'getExtension') return () => ({});
    if (k === 'getSupportedExtensions') return () => [];
    if (k === 'getContextAttributes') return () => ({ alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default' });
    if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
    if (k === 'shaderSource') return (s, src) => { s.src = src; };
    if (k === 'createShader') return (type) => ({ type, id: idc++ });
    if (k === 'attachShader') return (p, s) => { caught.push({ kind: s.type === 'VERTEX_SHADER' ? 'v' : 'f', src: s.src }); };
    if (k === 'getProgramParameter') return (p, q) => (q === 'LINK_STATUS' ? true : 0);
    if (k === 'getShaderParameter') return () => true;
    if (k === 'getProgramInfoLog' || k === 'getShaderInfoLog') return () => '';
    if (k === 'getAttribLocation') return () => -1;
    if (k === 'getUniformLocation') return () => null;
    if (k === 'isContextLost') return () => false;
    if (k === 'canvas') return canvas;
    if (k === 'drawingBufferWidth' || k === 'drawingBufferHeight') return 512;
    if (typeof k === 'string' && k.startsWith('create')) return () => ({ id: idc++ });
    if (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)) return k;
    return () => {};
  } });
  canvas = { width: 512, height: 512, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl };
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.shadowMap.enabled = true;
  const sc = new THREE.Scene();
  sc.add(new THREE.DirectionalLight(0xffffff, 2), new THREE.HemisphereLight(0xffffff, 0x333333, 1));
  const v = createVfx(sc, { cam });
  const fl = createFlames(sc, { max: 4 }); fl.add({ x: 0, y: 0, z: 0, kind: 'pyre' }); sc.fog = new THREE.FogExp2(0x333333, 0.01);
  sc.traverse((o) => { o.visible = true; if (o.isInstancedMesh) o.count = 1; });
  renderer.compile(sc, cam);
  return caught.map((s, i) => ({ name: 'program ' + Math.floor(i / 2), ...s }));
}
