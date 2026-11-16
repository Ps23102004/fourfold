// Headless checks for public/js/mounts.js:  node tools/test-mounts.mjs
// 1. builds both mounts: triangle budget (6,000..10,000 modelled; the ink hull repeats the hide), at most 6 draw calls,
//    finite geometry, every vertex skinned to bones that exist, weights summing to 1
// 2. through standing, walking, the ride speed from elements.js (EL.shade.t3 / EL.storm.ult) and the rearing start:
//    no skinned vertex below the ground, the seat finite and at the right height, no NaN in any bone
// 3. feet plant: a foot on the ground stays put in the world while the body passes over it (walk)
// 4. footfall order: walk LH LF RH RF (both); buffalo gallop LH RH LF RF
// 5. static scan of the update path: no `new`, no array/object literals, no closures, no for..of
// 6. setGhost and dispose
import './stubs.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createMount } from '../public/js/mounts.js';
import { EL } from '../public/js/elements.js';

const RIDE = { buffalo: EL.shade.t3.self.speed, airavata: EL.storm.ult.self.speed };
const SEAT = { buffalo: [1.4, 1.8], airavata: [3.3, 4.0] };
const v = new THREE.Vector3(), s = new THREE.Vector3();
const out = [];

function minY(m) {          // lowest skinned vertex of the solid meshes, in the mount's own space
  m.group.updateMatrixWorld(true); let lo = 1e9;
  for (const me of m.meshes) {
    if (me.name === 'ink') continue; const p = me.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 1) { v.fromBufferAttribute(p, i); me.applyBoneTransform(i, v); if (v.y < lo) lo = v.y; }
  }
  return lo;
}

for (const kind of ['airavata', 'buffalo']) {
  const m = createMount(kind);
  // ---- 1. budgets
  const solid = m.meshes.filter((x) => x.name !== 'ink'), tris = solid.reduce((t, x) => t + x.geometry.index.count / 3, 0);
  assert.ok(m.meshes.length <= 6, `${kind}: ${m.meshes.length} draw calls`);
  assert.ok(tris >= 6000 && tris <= 10000, `${kind}: ${tris} triangles`);
  const nb = m.skeleton.bones.length;
  for (const me of m.meshes) {
    const P = me.geometry.attributes.position.array, SI = me.geometry.attributes.skinIndex.array, SW = me.geometry.attributes.skinWeight.array;
    assert.ok(P.every(Number.isFinite), `${kind} ${me.name}: NaN position`);
    for (let i = 0; i < SW.length; i += 4) { assert.ok(Math.abs(SW[i] + SW[i + 1] + SW[i + 2] + SW[i + 3] - 1) < 1e-3, `${kind} ${me.name}: weights`); for (let k = 0; k < 4; k++) assert.ok(SI[i + k] < nb, `${kind}: bone index`); }
  }
  // ---- 2. ground and seat through every gait and the rear
  const runs = [['stand', 0, 1e9], ['walk', 1.5, 1e9], ['trot', 4, 1e9], ['ride', RIDE[kind], 1e9], ['rear', RIDE[kind], 0], ['rear-still', 0, 0]];
  let lowest = 1e9, seatLo = 1e9, seatHi = -1e9;
  for (const [name, speed, t0] of runs) {
    const mm = createMount(kind); let t = t0;
    for (let f = 0; f < 150; f++) {
      mm.update(1 / 60, { speed, yaw: 0, t }); t += 1 / 60;
      for (const b of mm.skeleton.bones) assert.ok(Number.isFinite(b.position.x + b.position.y + b.position.z + b.quaternion.x + b.quaternion.w), `${kind} ${name}: NaN bone`);
      mm.seat(s); assert.ok(Number.isFinite(s.x + s.y + s.z), `${kind} ${name}: seat not finite`);
      seatLo = Math.min(seatLo, s.y); if (name !== 'rear' && name !== 'rear-still') seatHi = Math.max(seatHi, s.y);
      if (f % 5 === 0) { const y = minY(mm); lowest = Math.min(lowest, y); assert.ok(y > -0.02, `${kind} ${name} frame ${f}: a vertex ${y.toFixed(3)} below the ground`); }
    }
    mm.dispose();
  }
  assert.ok(seatLo >= SEAT[kind][0] - .15 && seatHi <= SEAT[kind][1], `${kind}: seat ${seatLo.toFixed(2)}..${seatHi.toFixed(2)}`);
  // ---- 3 + 4. feet plant and footfall order (walk; and the buffalo's gallop)
  const order = (speed, frames = 600) => {
    const mm = createMount(kind), soles = [0, 1, 2, 3].map((i) => mm.group.getObjectByName('sole' + i)), down = [1, 1, 1, 1], strikes = [], last = [null, null, null, null];
    let slip = 0, z = 0;
    for (let f = 0; f < frames; f++) {
      z += speed / 60; mm.group.position.z = z; mm.update(1 / 60, { speed, yaw: 0 }); mm.group.updateMatrixWorld(true);
      soles.forEach((o, i) => {
        o.getWorldPosition(v); const on = v.y < .004;
        if (on && !down[i] && f > 120) strikes.push(i);
        if (on && down[i] && last[i] && f > 120) slip = Math.max(slip, Math.abs(v.z - last[i]));
        down[i] = on; last[i] = on ? v.z : null;
      });
    }
    mm.dispose(); return { strikes, slip };
  };
  const NAME = ['LF', 'RF', 'LH', 'RH'], seq = (st) => st.slice(0, 8).map((i) => NAME[i]).join(' ');
  const cyc = (st, want) => { const s0 = seq(st).split(' '), k = s0.indexOf(want[0]); return s0.slice(k, k + 4).join(' ') === want.join(' '); };
  const w = order(1.5);
  assert.ok(w.strikes.length >= 8, `${kind}: walk has ${w.strikes.length} footfalls`);
  assert.ok(cyc(w.strikes, ['LH', 'LF', 'RH', 'RF']), `${kind}: walk order ${seq(w.strikes)}`);
  assert.ok(w.slip < .008, `${kind}: planted foot slides ${w.slip.toFixed(3)} m in a frame at a walk`);
  let gal = '';
  if (kind === 'buffalo') { const g = order(RIDE[kind], 300); gal = seq(g.strikes); assert.ok(cyc(g.strikes, ['LH', 'RH', 'LF', 'RF']), `buffalo: gallop order ${gal}`); }
  // ---- 6. ghost and dispose
  m.setGhost(1); assert.equal(m.ghost, 1); m.setGhost(-3); assert.equal(m.ghost, 0); m.setGhost(.4); assert.equal(m.ghost, .4);
  m.update(0); m.update(1 / 60, {}); m.update(NaN, { speed: 3 }); m.seat(s); assert.ok(Number.isFinite(s.y), `${kind}: seat after odd input`);
  m.dispose();
  out.push(`${kind}: ${tris} tris (+${solid[0].geometry.index.count / 3} ink), ${m.meshes.length} draws, ${nb} bones; lowest vertex ${lowest.toFixed(3)} m; seat ${seatLo.toFixed(2)}..${seatHi.toFixed(2)} m; walk ${seq(w.strikes)}, slip ${w.slip.toFixed(4)} m${gal ? '; gallop ' + gal : ''}`);
}

// ---- 5. static scan of the update path
const SRC = fs.readFileSync(new URL('../public/js/mounts.js', import.meta.url), 'utf8');
const FUNCS = ['update', 'solveLeg', 'bodyPt', 'fk', 'local', 'spring', 'damp', 'lerp', 'smooth', 'clamp', 'wrapA', 'ang', 'rearOf', 'seat', 'setGhost'];
function bodyAt(src, idx) { let depth = 0; const i = src.indexOf('{', idx); for (let j = i; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1); } throw new Error('unbalanced'); }
const clean = (b) => b.replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'/g, "''");
const BAD = [[/\bnew\s/, 'new'], [/(?:[=(,:?]|\breturn)\s*[[{]/, 'array/object literal'], [/=>/, 'closure'], [/for\s*\(\s*(?:const|let|var)\s+\w+\s+of\b/, 'for..of'], [/\.(?:map|filter|forEach|reduce|slice|concat|splice)\(/, 'allocating array method'], [/`/, 'template string']];
const problems = [];
for (const name of FUNCS) {
  const mt = new RegExp(`function ${name}\\s*\\(`).exec(SRC); if (!mt) { problems.push('missing ' + name); continue; }
  const b = clean(bodyAt(SRC, mt.index)); for (const [re, what] of BAD) if (re.test(b)) problems.push(`${name}: ${what}: ${b.match(re)[0]}`);
}
assert.deepEqual(problems, [], 'allocation in the update path');
out.push(`static scan: ${FUNCS.length} update-path functions clean`);
console.log(out.join('\n'));
console.log('test-mounts: all passed');
