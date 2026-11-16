// tools/test-swings.mjs: the weapon swings (docs/ROUND8-WEAPONS.md section 11): every blow of every weapon maps to a defined pose, the poses are finite and reachable and put the weapon
// out in front at the contact moment, kicks and the relics' own acts are untouched, and in play an armed string swings different weapon acts, with the numbers (timing) unchanged.
import './stubs.mjs';
import assert from 'node:assert/strict';
import { ACTS, PROC, mkPose, actH } from '../public/js/fighter.js';
import { WEAPONS, KIT, kitOf, swingOf, SWING_ACTS, drawAct, handsOf, timeMul } from '../public/js/weapons.js';
import { ELEMENTS, MELEE } from '../public/js/elements.js';
import { mash } from './mash.mjs';
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };

// 1. every swing act is a real pose
for (const a of SWING_ACTS) ok(ACTS[a] && ACTS[a].proc && PROC[ACTS[a].proc] && ACTS[a].clip, `${a}: an act with a pose function`);
ok(SWING_ACTS.every((a) => a.length <= 16), 'swing act names fit the snapshot');
// 2. every (deva, weapon, blow) maps to a defined act or to none; kicks, air blows, the Ram and the danda keep their own
const HAND = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12], OWN = [4, 13, 14, 15];
let mapped = 0;
for (const el of ELEMENTS) for (const w of kitOf(el)) {
  if (w === 'danda') { ok(HAND.every((k) => swingOf(el, w, k) === null), `${el}/${w}: Yama's staff keeps its own staff acts`); continue; }
  for (const k of HAND) { const a = swingOf(el, w, k); if (!(a && ACTS[a])) assert.fail(`${el}/${w} k=${k}: ${a}`); mapped++; }
  for (const k of OWN) if (swingOf(el, w, k) !== null) assert.fail(`${el}/${w} k=${k} must keep its act`);
  MELEE.forEach((m, k) => { if (m.kick && swingOf(el, w, k) !== null) assert.fail(`${el}/${w}: kick ${k} must stay a kick`); });
}
ok(mapped > 150, `every hand blow of every weapon maps to a swing (${mapped} pairs); kicks, air blows and the Ram keep theirs`);
ok(swingOf('fire', null, 0) === null && swingOf('fire', 'gada', 0) === null && swingOf('fire', 'khanda', -1) === null && swingOf('fire', 'khanda', '0') === null && swingOf('__proto__', 'khanda', 0) === null, 'no weapon, a foreign weapon or a bad index: no swing');
ok(drawAct('fire', 'dhanush') === 'w_draw' && drawAct('fire', 'khanda') === null, 'only a bow draws');
// 3. variety: a string of the chain's four blows uses at least three different swings with every weapon that is not a staff
for (const el of ELEMENTS) for (const w of kitOf(el)) { if (w === 'danda') continue; const s = new Set([0, 1, 2, 3].map((k) => swingOf(el, w, k))); ok(s.size >= 3, `${el}/${w}: the four-blow chain swings ${s.size} different ways (${[...s].join(' ')})`); }
// 4. the poses: finite and reachable through the whole act, the weapon steered at full weight, out in front at the contact moment
const SH = [-.2, 1.45, 0];      // the right shoulder (fighter frame, k = 1)
for (const a of SWING_ACTS) {
  const d = ACTS[a], H = actH(d, 'fire'); let reachMax = 0, bad = 0;
  for (const two of [0, .9]) for (let t = 0; t <= (d.len || 1.2); t += .01) {
    const P = mkPose(); PROC[d.proc](P, t, { k: 1, el: 'fire', time: t, dt: 1 / 60, H, two }); const l = P.l[1], g = P.g;
    if (![l.x, l.y, l.z, g.x, g.y, g.z, P.sy, P.sp, P.oz].every(Number.isFinite)) bad++;
    reachMax = Math.max(reachMax, Math.hypot(l.x - SH[0], l.y - SH[1], l.z - P.oz - SH[2]));      // the body steps in by oz and carries the shoulder with it
  }
  ok(bad === 0, `${a}: finite through its whole length`);
  ok(reachMax < 1.15, `${a}: the hand stays within the arm's reach of the shoulder (max ${reachMax.toFixed(2)} m)`);
  if (d.H) {
    const P = mkPose(); PROC[d.proc](P, H, { k: 1, el: 'fire', time: H, dt: 1 / 60, H, two: 0 }); const l = P.l[1];
    ok(P.g.w === 1 && Math.abs(Math.hypot(P.g.x, P.g.y, P.g.z) - 1) < 1e-6, `${a}: the weapon is steered at full weight, a unit direction`);
    ok(l.z + P.oz >= .55 || a === 'w_spin', `${a}: the hand is out in front at the contact moment (z ${(l.z + P.oz).toFixed(2)})`);
    if (a === 'w_thrust' || a === 'w_thrust2') ok(P.g.z > .8, `${a}: the point faces the foe at the contact moment (g.z ${P.g.z.toFixed(2)})`);
    if (a === 'w_smash') ok(P.g.y < .1 && P.g.z > .6, `${a}: the head comes down in front at the contact moment`);
  }
}
// 5. in play: an armed string swings the weapon's acts, the first blow of two weapons differs, kicks still kick, and timing is the controller's (unchanged by the swing)
{
  const kh = mash({ el: 'fire', weapon: 'khanda', dist: 1.8, hz: 6, secs: 4, dummyEl: 'earth' }), gd = mash({ el: 'earth', weapon: 'gada', dist: 1.8, hz: 6, secs: 4, dummyEl: 'fire' }), sk = mash({ el: 'fire', weapon: 'shakti', dist: 1.8, hz: 6, secs: 4, dummyEl: 'earth' });
  const none = mash({ el: 'fire', weapon: null, dist: 1.8, hz: 6, secs: 4, dummyEl: 'earth' });
  ok(kh.acts.some((a) => a.startsWith('w_')) && kh.acts.filter((a) => a.startsWith('w_')).length >= kh.acts.filter((a) => !a.startsWith('w_')).length / 2, `the sword mashes into swings: ${kh.acts.slice(0, 8).join(' ')}`);
  ok(new Set(kh.acts).size >= 3, `a sword string uses at least three acts (${[...new Set(kh.acts)].join(' ')})`);
  ok(sk.acts.includes('w_thrust') && !sk.acts.includes('w_slashR'), `a spear thrusts (${[...new Set(sk.acts)].join(' ')})`);
  ok(gd.acts.some((a) => a === 'w_side' || a === 'w_smash'), `a mace swings heavy (${[...new Set(gd.acts)].join(' ')})`);
  ok(none.acts.every((a) => !a.startsWith('w_')), `no weapon: the fists' own acts (${[...new Set(none.acts)].join(' ')})`);
  ok(kh.blows > 0 && Math.abs(kh.blows - none.blows) <= none.blows * .5 + 2, `blow count unchanged in kind: ${kh.blows} armed vs ${none.blows} bare in 4 s`);
  ok(handsOf('earth', 'gada') > 0 && handsOf('fire', 'khanda') === 0 && handsOf('fire', 'shakti') > 0, 'long weapons are two-handed in a swing, swords one-handed');
  ok(timeMul('fire', 'khanda', 0) === WEAPONS.khanda.spd, 'blow time is still the weapon table\'s');
}
// 6. the Signature keeps the deva's own choreography (its VFX and contact times are keyed to it), whatever the weapon: the swing never replaces it
{
  const src = (await import('node:fs')).readFileSync(new URL('../public/js/player.js', import.meta.url), 'utf8');
  ok(/act = \(sig && sig\.act\) \|\| \(W0 && swingOf\(/.test(src), 'player.js: the deva\'s Signature act comes before the weapon swing');
  ok(/f\.blowK = k; f\.blowN/.test(src), 'player.js keeps which blow the act is, for the bots');
}
{
  const bot = (await import('node:fs')).readFileSync(new URL('../public/js/bot.js', import.meta.url), 'utf8');
  ok(/for \(const a of SWING_ACTS\) STRIKE_ACT\[a\] = 1/.test(bot) && /tabAct\(\)/.test(bot), 'bot.js: weapon swings count as strike acts and the bot reads the blow behind them');
}
console.log(`\nall swing checks passed (${n})`);
