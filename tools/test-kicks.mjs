// tools/test-kicks.mjs: the kicks of round 8 (docs/ROUND8-WEAPONS.md section 2): the token K, the strings LK / LLK / LLLK / KK, no focus cost, whiffs, weapons not scaling them.
import assert from 'node:assert/strict';
import { mash } from './mash.mjs';
import { MELEE, COMBOS } from '../public/js/elements.js';
import { createCombo } from '../public/js/combo.js';
import { COMBO_TABLE } from '../public/js/player.js';
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };

// 1. the matcher: K routes, priorities, resets
{
  const table = COMBO_TABLE;      // the strings the controller matches: the table plus the openers (L, LL, LLL, H)
  const run = (toks, gap = .2) => { const cm = createCombo(table, { gap: .55 }); let t = 0, last = null; for (const x of toks) { last = cm.press(x, t, false); t += gap; } return last; };
  ok(run('K').k === 16, 'K -> Front Kick'); ok(run('KK').k === 20, 'KK -> Side Kick'); ok(run('LK').k === 17, 'LK -> Sweep');
  ok(run('LLK').k === 18, 'LLK -> Roundhouse'); ok(run('LLLK').k === 19, 'LLLK -> Axe Kick'); ok(run('LLLL').k === 3 && run('LLLH').k === 9, 'the old strings are unchanged (LLLL chain, LLLH signature)');
  ok(run('KKK').k === 16, 'a third K starts over (Front Kick)'); ok(run('LH').k === 7 && run('LLH').k === 8, 'LH Breaker and LLH Launcher survive the new tokens');
  ok(run('KL') && run('KL').k === 0, 'K then L: the strike starts a new string (Jab)');
  ok(run('LK', 1) .k === 16, 'a kick after a pause (beyond the 0.55 s gap) is a fresh Front Kick, not a Sweep');
  const cm = createCombo(table, { gap: .55 }); ok(cm.press('X', 0, false) === null && cm.press(undefined, 0, false) === null, 'unknown tokens are ignored');
}
// 2. the blow table
for (const k of [16, 17, 18, 19, 20]) ok(MELEE[k].kick && MELEE[k].dmg > 0 && MELEE[k].act && MELEE[k].act.length <= 12, `blow ${k} ${MELEE[k].name}: a kick, act ${MELEE[k].act}`);
ok(MELEE[19].finisher && !MELEE[16].finisher, 'the Axe Kick is the kick finisher');
// 3. in play (the controller, a foe 1.8 m ahead, button presses)
const once = (script, o = {}) => mash({ el: 'fire', dist: 1.8, script, secs: 2.5, dummyEl: 'earth', ...o });
{
  let r = once([['kick', .1]]);
  ok(r.blows === 1 && r.seq === 'kfront' && r.shots === 0, `one tap: a Front Kick (${r.seq})`);
  ok(r.focus >= 99, `kicks cost no focus (focus ${r.focus.toFixed(1)})`);
  ok(r.dealt > 6 && r.dealt < 12, `Front Kick deals about 7 (${r.dealt.toFixed(1)})`);
  r = once([['kick', .1], ['kick', .45]]); ok(r.seq === 'kfront kside', `K K: ${r.seq}`);
  r = once([['primary', .1], ['kick', .4]]); ok(r.seq.split(' ').pop() === 'ksweep', `L K: ${r.seq}`);
  r = once([['primary', .1], ['primary', .36], ['kick', .64]]); ok(r.seq.split(' ').pop() === 'mkick' && r.counts.Roundhouse === 1, `L L K: ${r.seq}`);
  r = once([['primary', .1], ['primary', .36], ['primary', .64], ['kick', .98]]); ok(r.seq.split(' ').pop() === 'kaxe' && r.finishers >= 1, `L L L K: ${r.seq}`);
  r = once([['kick', .1]], { noFoe: true }); ok(r.blows === 1 && r.shots === 0 && r.seq === 'kfront', 'a kick with no foe whiffs: still a kick, never a bolt');
  r = once([['kick', .1]], { dist: 3.4 }); ok(r.blows === 1 && r.seq === 'kfront', 'a kick steps in from beyond reach (strike assist)');
  r = once([['kick', .1]], { dist: 6 }); ok(r.dealt === 0, 'a foe 6 m away is not hit');
  const a = once([['kick', .1]], { weapon: null }), b = once([['kick', .1]], { weapon: 'khanda' }), c = once([['kick', .1]], { el: 'earth', weapon: 'gada', dummyEl: 'fire' }), d = once([['kick', .1]], { el: 'earth', weapon: null, dummyEl: 'fire' });
  ok(Math.abs(a.dealt - b.dealt) < .01 && Math.abs(c.dealt - d.dealt) < .01, 'the weapon does not change a kick (khanda, gada)');
  r = once([['primary', .1], ['primary', .36], ['primary', .64], ['kick', .98]], { weapon: 'gada', el: 'earth', dummyEl: 'fire' });
  ok(r.seq.split(' ').pop() === 'kaxe', `with a gada (slow blows) the string still reaches the Axe Kick: ${r.seq}`);
}
console.log(`\nall kick checks passed (${n})`);
