// combo.js: the string matcher (ROUND4.md section 2). Reads the strings from elements.js COMBOS when the
// simulation builder has written them, else from player.js's fallback table (the same rows). node tools/test-combo.mjs
import assert from 'node:assert/strict';
import { createCombo } from '../public/js/combo.js';
import { COMBO_TABLE } from '../public/js/player.js';

const T = COMBO_TABLE, by = (seq, ctx = 'ground') => T.find((e) => e.seq === seq && e.ctx === ctx);
let passed = 0; const ok = (n) => { passed++; console.log('ok -', n); };
const run = (toks, dt = .2, air = false) => { const c = createCombo(T); let r = null, t = 0; for (const k of toks) { r = c.press(k, t, air); t += dt; } return { r, c }; };

for (const e of T) { const { r } = run(e.seq.split(''), .2, e.ctx === 'air'); assert.ok(r && r.k === e.k && r.n === e.seq.length, e.seq + ' ' + e.ctx + ' -> k ' + e.k + ', got ' + JSON.stringify(r)); }
ok('every string of the table (' + T.length + ' rows) matches its k');
for (const s of ['LH', 'LLH', 'LLLH', 'HH']) assert.ok(by(s), 'table has ' + s);
assert.ok(by('LL', 'air') && by('H', 'air'), 'air strings in the table');
ok('Breaker, Launcher, Signature, Smash, Air Strikes, Meteor present');
{ // the gap: at most 0.55 s between presses (inclusive), more restarts
  const c = createCombo(T); c.press('L', 0, false); assert.equal(c.press('H', .55, false).k, by('LH').k, 'gap 0.55 continues');
  c.reset(); c.press('L', 0, false); const r = c.press('H', .56, false); assert.equal(c.seq(), 'H'); assert.notEqual(r && r.k, by('LH').k, 'gap > 0.55 restarts');
  ok('gap rule');
}
{ // the context: a jump between presses starts a new string; an unmatched token restarts from itself
  const c = createCombo(T); c.press('L', 0, false); const r = c.press('L', .1, true); assert.equal(c.seq(), 'L'); assert.equal(r.k, by('L', 'air').k, 'air L after ground L is an air string');
  c.reset(); for (const [i, k] of ['L', 'L', 'L', 'L'].entries()) c.press(k, i * .2, false); const r5 = c.press('L', .8, false); assert.equal(c.seq(), 'L'); assert.equal(r5.k, by('L').k, 'a fifth L restarts the chain');
  assert.equal(c.press('X', 1, false), null); assert.equal(c.seq(), 'L', 'unknown token changes nothing');
  ok('context change, restart, unknown token');
}
{ // mash: L presses in the last 0.5 s
  const c = createCombo(T); for (let i = 0; i < 5; i++) c.press('L', i * .1, false); c.press('H', .45, false);
  assert.equal(c.mash(.45), 5); assert.equal(c.mash(.75), 2, 'older presses drop out'); assert.equal(c.mash(2), 0);
  const d = createCombo(T); assert.equal(d.mash(0), 0, 'separate matchers share nothing');
  ok('mash count');
}
console.log(passed + ' groups passed');
