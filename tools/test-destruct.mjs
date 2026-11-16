// Headless checks for public/js/destruct.js and fracture.js:  node tools/test-destruct.mjs
// fracture tiles its box; stages at the right health; colliders off and back on; debris at rest above the floor within
// 6 s and never under it or far away; two managers agree; reset; state round trip; the body cap; draw calls; timing.
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDestruct, HP, KINDS } from '../public/js/destruct.js';
import { fractureBox, fractureCyl, rand } from '../public/js/fracture.js';

let fails = 0;
const ok = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { fails++; console.log('FAIL', name, '\n     ', e.message); } };
const FLOOR = () => ({ x0: -60, x1: 60, y0: -1, y1: 0, z0: -60, z1: 60 });
function court(extra = []) {
  const arena = { colliders: [FLOOR(), { x0: 8, x1: 14, y0: 0, y1: 0.6, z0: 6, z1: 9 }, ...extra], killY: -12 };
  const D = createDestruct(new THREE.Scene(), arena, { style: 'mandir' });
  const kinds = KINDS.filter((k) => k !== 'custom');
  kinds.forEach((k, i) => D.add({ kind: k, x: (i % 5) * 6 - 12, z: Math.floor(i / 5) * 7 - 7, variant: k === 'tree' ? ['broad', 'conifer', 'palm', 'bare'][i % 4] : undefined }));
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1, 0.9), new THREE.MeshStandardMaterial({ color: 0x887766 })); m.position.set(14, 0.5, -10); m.updateMatrixWorld();
  D.add({ kind: 'custom', x: 14, z: -10, mesh: m });
  return { D, arena };
}
const run = (D, sec, fighters = []) => { for (let i = 0; i < sec * 60; i++) D.update(1 / 60, (run.t = (run.t || 0) + 1 / 60), fighters); };
const breakAll = (D, frac = 1.01) => { for (const p of D.list) D.hit(p.id, p.maxHp * frac, { dx: 1, dz: 0.3, x: p.x - 1, y: p.y + 1, z: p.z, el: 'earth' }); };

ok('fracture: boxes tile the box, deterministic, bad input', () => {
  for (const [w, h, d, n] of [[1, 2, 0.5, 9], [4.2, 0.6, 0.7, 14], [0.3, 0.3, 0.3, 1]]) {
    const a = fractureBox(w, h, d, n, 7), b = fractureBox(w, h, d, n, 7);
    assert.equal(a.length, n); assert.deepEqual(a, b);
    const vol = a.reduce((s, p) => s + p.w * p.h * p.d, 0); assert.ok(Math.abs(vol - w * h * d) < 1e-9, 'volume ' + vol);
    for (const p of a) { assert.ok(p.x - p.w / 2 >= -w / 2 - 1e-9 && p.x + p.w / 2 <= w / 2 + 1e-9 && p.y - p.h / 2 >= -1e-9 && p.y + p.h / 2 <= h + 1e-9); }
  }
  assert.notDeepEqual(fractureBox(1, 1, 1, 8, 1), fractureBox(1, 1, 1, 8, 2));
  assert.deepEqual(fractureBox(0, 1, 1, 4, 1), []); assert.deepEqual(fractureBox(1, 1, 1, NaN, 1).length, 1);
  const c = fractureCyl(0.5, 3, 12, 3); assert.ok(c.length >= 12 && c.every((p) => Number.isFinite(p.ry) && Math.hypot(p.x, p.z) < 0.5));
  const r = rand(5), s = rand(5); assert.equal(r(), s());
});

ok('stages at 66% / 33% / 0 health, from the game data', () => {
  const { D } = court();
  for (const p of D.list) {
    assert.equal(p.maxHp, HP[p.kind], p.kind);
    assert.equal(D.hit(p.id, p.maxHp * 0.3, { dx: 1, dz: 0 }), 0, p.kind + ' at 70%');
    assert.equal(D.hit(p.id, p.maxHp * 0.06, { dx: 1, dz: 0 }), 1, p.kind + ' at 64%');
    assert.equal(D.hit(p.id, p.maxHp * 0.32, { dx: 1, dz: 0 }), 2, p.kind + ' at 32%');
    assert.equal(D.hit(p.id, p.maxHp, { dx: 1, dz: 0 }), 3, p.kind + ' at 0');
    assert.ok(p.broken && p.hp === 0);
  }
});

ok('colliders off when destroyed, on again after reset; arena owns them', () => {
  const { D, arena } = court();
  const n = arena.colliders.length; assert.ok(n > D.list.length + 1);
  for (const p of D.list) { assert.ok(p.cols.length >= 1); for (const c of p.cols) assert.ok(arena.colliders.includes(c) && !c.off); }
  breakAll(D); for (const p of D.list) for (const c of p.cols) assert.equal(c.off, true, p.kind);
  D.reset(); for (const p of D.list) { assert.equal(p.hp, p.maxHp); assert.equal(p.stage, 0); assert.equal(p.broken, false); for (const c of p.cols) assert.equal(c.off, false); }
  assert.equal(D.stats().bodies, 0); assert.equal(D.rubble.length, 0); assert.equal(arena.colliders.length, n);
});

ok('debris comes to rest above the floor within 6 s, none under it or beyond 40 m', () => {
  const { D } = court(); breakAll(D); run(D, 6);
  const s = D.stats(); assert.ok(s.bodies > 150, 'bodies ' + s.bodies); assert.ok(s.awake <= s.bodies * 0.03, 'awake ' + s.awake + ' of ' + s.bodies);
  for (const b of D.bodies) {
    const p = D.list[b.owner], low = b.y - Math.min(b.hx, b.hy, b.hz);
    assert.ok(Number.isFinite(b.x + b.y + b.z + b.qx + b.qw), 'NaN');
    assert.ok(low > -0.03, `${p.kind} piece under the floor y=${b.y.toFixed(3)}`);
    assert.ok(Math.hypot(b.x - p.x, b.z - p.z) < 40, p.kind + ' piece flew too far');
  }
  assert.ok(D.rubble.length >= D.list.length, 'rubble piles');
});

ok('topple: lands in about 0.9 s along prop.fall, onStage reports the landing', () => {
  const { D } = court(); const p = D.list.find((q) => q.kind === 'pillar'); let land = null;
  D.onStage = (q, s, info) => { if (s === 4) land = { t: run.t, info }; };
  const t0 = run.t || 0; D.hit(p.id, 999, { dx: 0, dz: 1 });
  assert.ok(p.fall && p.fall.z1 > p.fall.z0 + 2 && Math.abs(p.fall.x1 - p.fall.x0) < 0.2, 'falls away from the blow');
  run(D, 2); assert.ok(land, 'landed'); assert.ok(Math.abs(land.t - t0 - 0.9) < 0.12, 'landing after ' + (land.t - t0).toFixed(2));
});

ok('two managers fed the same blows agree piece by piece', () => {
  const A = court().D, B = court().D;
  for (const D of [A, B]) { breakAll(D, 0.5); for (let i = 0; i < 60; i++) D.update(1 / 60, i / 60, []); breakAll(D, 1); for (let i = 0; i < 180; i++) D.update(1 / 60, 1 + i / 60, []); }
  assert.equal(A.bodies.length, B.bodies.length);
  for (let i = 0; i < A.bodies.length; i++) { const a = A.bodies[i], b = B.bodies[i]; assert.ok(Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 1e-9, 'body ' + i); }
  assert.deepEqual(A.state(), B.state());
});

ok('state round trip for a late joiner', () => {
  const A = court().D, B = court().D;
  A.hit(0, 50, { dx: 1, dz: 0 }); A.hit(3, 999, { dx: 0, dz: 1 }); A.hit(7, 40, { dx: -1, dz: 0 });
  const tree = A.list.find((p) => p.kind === 'tree'); A.ignite(tree.id, 6); run(A, 5);
  const st = JSON.parse(JSON.stringify(A.state())); B.apply(st);
  assert.deepEqual(B.state().map((s) => [s[0], s[3]]), st.map((s) => [s[0], s[3]]));
  for (let i = 0; i < A.list.length; i++) { assert.equal(B.list[i].stage, A.list[i].stage, A.list[i].kind); assert.equal(B.list[i].broken, A.list[i].broken); }
  B.apply(null); B.apply([[NaN], 'x']);   // junk is ignored
});

ok('fire: climbs, chars the leaves, leaves a skeleton at stage 2; water douses', () => {
  const { D } = court(); const t = D.list.find((p) => p.kind === 'tree' && p.parts.some((q) => q.fl.includes('f')));
  D.hit(t.id, 5, { el: 'fire' }); assert.ok(t.burning > 0);
  run(D, 5); assert.ok(t.charred && t.stage === 2 && !t.broken, 'charred skeleton'); assert.ok(t.parts.every((q) => !q.fl.includes('f') || q.hidden));
  const s = D.list.find((p) => p.kind === 'stall'); D.ignite(s.id, 8); run(D, 1); D.hit(s.id, 0.01, { el: 'water' }); assert.equal(s.burning, 0);
  assert.equal(D.ignite(D.list.find((p) => p.kind === 'pillar').id, 5), false, 'stone does not burn');
});

ok('body cap: never over 600; the oldest resting pieces sink away', () => {
  const extra = []; const { D } = court();
  for (let r = 0; r < 4; r++) { breakAll(D); run(D, 3); assert.ok(D.stats().bodies <= 600, 'bodies ' + D.stats().bodies); D.reset(); }
  for (let i = 0; i < 40; i++) D.add({ kind: 'wall', x: (i % 8) * 5 - 20, z: 20 + Math.floor(i / 8) * 2.5 });
  breakAll(D); run(D, 4); assert.ok(D.stats().bodies <= 600 && D.stats().bodies > 500, 'bodies ' + D.stats().bodies); assert.ok(D.bodies.length <= 680);
});

ok('fighters and blasts shove loose pieces', () => {
  const { D } = court(); const p = D.list.find((q) => q.kind === 'crate'); D.hit(p.id, 999, { dx: 1, dz: 0 }); run(D, 3);
  const mine = D.bodies.filter((b) => b.owner === p.id), x0 = mine.map((b) => b.x);
  const f = { alive: true, b: { x: p.x - 2, y: 0, z: p.z, vx: 6, vz: 0, r: 0.4, h: 1.8 } };
  for (let i = 0; i < 60; i++) { f.b.x += 0.1; D.update(1 / 60, 10 + i / 60, [f]); }
  assert.ok(mine.some((b, i) => Math.abs(b.x - x0[i]) > 0.2), 'walked through');
  const n = D.impulse(p.x + 3, 0.3, p.z, 6, 12, 4); assert.ok(n > 0); D.update(1 / 60, 12, []); assert.ok(mine.some((b) => !b.sleep));
});

ok('cost: at most 12 draw calls; update under 0.6 ms with 300 awake bodies', () => {
  const { D } = court(); breakAll(D);
  for (let i = 0; i < 10; i++) D.update(1 / 60, i / 60, []);
  assert.ok(D.stats().calls <= 12, 'calls ' + D.stats().calls);
  let t = 0, n = 0;
  for (let k = 0; k < 3; k++) {        // fresh collapses keep about 300 pieces awake while timing
    D.reset(); breakAll(D); for (let i = 0; i < 4; i++) D.update(1 / 60, i / 60, []);
    for (let i = 0; i < 20; i++) { if (D.stats().awake < 300) break; const a = performance.now(); D.update(1 / 60, 1 + i / 60, []); t += performance.now() - a; n++; }
  }
  assert.ok(n >= 10, 'frames with 300 awake: ' + n);
  console.log(`      ${(t / n).toFixed(3)} ms per update with >= 300 awake (${n} frames), ${D.stats().calls} calls, ${D.stats().tris} tris`);
  assert.ok(t / n < 0.6, (t / n).toFixed(3) + ' ms');
});

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log('\nall destruct checks passed');
