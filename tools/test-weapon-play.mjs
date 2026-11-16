// tools/test-weapon-play.mjs: weapons in play (controller + spells, a still foe): blow speed, the noose's dead zone, the bow's arrows, reach.
import assert from 'node:assert/strict';
import { mash } from './mash.mjs';
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
const run = (o) => mash({ secs: 6, hz: 6, ...o });
{
  const fast = [['primary', .1], ['primary', .17], ['primary', .24]], third = (w, el = 'water', dm = 'earth') => { const r = mash({ el, weapon: w, dist: 1.8, script: fast, secs: 3, dummyEl: dm }); return r.times[2]; };
  const s = third('shamsher'), b = third(null), t = third('trishul');
  ok(s < b && b < t, `blow speed: the third blow of a fast string lands at ${s} s (shamsher) < ${b} s (none) < ${t} s (trishul)`);
  const g = run({ el: 'earth', weapon: 'gada', dist: 1.8, dummyEl: 'fire' }), e = run({ el: 'earth', weapon: null, dist: 1.8, dummyEl: 'fire' });
  const gt = third('gada', 'earth', 'fire'), et = third(null, 'earth', 'fire'); ok(gt > et, `a mace is slower: its third blow lands at ${gt} s, bare hands at ${et} s`);
  ok(Math.abs(g.dealt / e.dealt - 1) < .35, `but not worse in damage: ${g.dealt.toFixed(0)} vs ${e.dealt.toFixed(0)} (equal damage per second within a third)`);
}
{
  const near = run({ el: 'water', weapon: 'pasha', dist: .4, secs: 2 }), far = run({ el: 'water', weapon: 'pasha', dist: 1.2, secs: 2 }), nf = run({ el: 'water', weapon: null, dist: .4, secs: 2 });
  ok(near.dealt === 0 || near.dealt < far.dealt * .5, `the noose's dead zone: ${near.dealt.toFixed(0)} dealt at 0.4 m, ${far.dealt.toFixed(0)} at 1.2 m`);
  ok(nf.dealt > 0, 'a fist hits at 0.4 m');
  const r = run({ el: 'water', weapon: 'pasha', dist: 3.0, secs: 3 }); ok(r.dealt > 0 && r.shots === 0, `the noose reaches 3 m: ${r.dealt.toFixed(0)} dealt`);
  const k = run({ el: 'fire', weapon: 'khanda', dist: 3.0, secs: 3 }); ok(k.blows > 0, 'the sword reaches 3 m with strike assist');
}
{
  const bow = run({ el: 'fire', weapon: 'dhanush', dist: 4.2, hz: 8, secs: 6 }), none = run({ el: 'fire', weapon: null, dist: 4.2, hz: 8, secs: 6 });      // 4.2 m: beyond the assist, before mandir's walls
  ok(bow.shots > 0 && none.shots > 0 && bow.dealt > none.dealt * 1.02, `arrows hit harder per second than bolts: ${bow.dealt.toFixed(0)} vs ${none.dealt.toFixed(0)} (${bow.shots} vs ${none.shots} shots)`);
  ok(bow.shots <= none.shots, `and are drawn no faster (${bow.shots} <= ${none.shots} shots)`);
}
console.log(`\nall weapon play checks passed (${n})`);
