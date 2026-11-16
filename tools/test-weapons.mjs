// tools/test-weapons.mjs: the weapon tables and effBlow (public/js/weapons.js), docs/ROUND8-WEAPONS.md.
import assert from 'node:assert/strict';
import { EL, ELEMENTS, MELEE, MELEE_EL } from '../public/js/elements.js';
import { WEAPONS, KIT, kitOf, defaultWeapon, validWeapon, infoOf, effBlow, reachOf, timeMul, bowOf, flurryMax } from '../public/js/weapons.js';
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// 1. tables
for (const el of ELEMENTS) {
  const kit = kitOf(el);
  ok(kit.length >= 2 && kit.length <= 3, `${el}: 2 to 3 weapons (${kit.join(', ')})`);
  ok(new Set(kit).size === kit.length && kit.every((id) => WEAPONS[id]), `${el}: ids unique and defined`);
  ok(defaultWeapon(el) === kit[0], `${el}: the signature (${kit[0]}) is the default`);
}
ok(Object.keys(KIT).length === ELEMENTS.length, 'a kit for every element');
for (const [id, w] of Object.entries(WEAPONS)) {
  ok(w.name && w.hindi && w.desc && w.type && w.mesh && w.sfx && w.trail && w.trail.w > 0 && w.trail.len > 0 && [1, 2, 3].includes(w.w8), `${id}: has name, text, trail, weight class, sound and mesh key`);
  ok(w.dmg > 0 && w.spd > 0 && w.kb > 0 && w.reach > -.5 && w.reach < 1.5, `${id}: numbers in range`);
  if (!w.bow) { const r = w.dmg / w.spd; ok(r >= .96 && r <= 1.06, `${id}: dmg/spd ${r.toFixed(3)} in 0.96..1.06`); }
  else { const r = w.dmg / w.spd, rb = w.bow.dmg / w.bow.cd; ok(r >= .96 && rb > 1.1 && rb < 1.2, `${id}: melee ${r.toFixed(2)}, ranged ${rb.toFixed(2)} per second`); }
}
const used = new Set(Object.values(KIT).flat()); ok([...Object.keys(WEAPONS)].every((id) => used.has(id)), 'every weapon belongs to some deva');
for (const el of ELEMENTS) for (const id of kitOf(el)) ok(typeof WEAPONS[id].mesh === 'string' && WEAPONS[id].mesh === id, `${el}/${id}: every weapon, the vajra and danda included, has a code-built body`);
ok(KIT.storm[0] === 'vajra' && KIT.shade[0] === 'danda', "Indra's default is the vajra, Yama's the danda");

// 2. validation: a weapon only belongs to its deva
ok(validWeapon('fire', 'khanda') === 'khanda' && validWeapon('fire', 'gada') === null && validWeapon('fire', 'x') === null, 'validWeapon: kit members only');
for (const bad of [null, undefined, 5, {}, [], 'constructor', '__proto__', 'toString', 'KHANDA', '']) ok(validWeapon('fire', bad) === null, `validWeapon rejects ${JSON.stringify(bad)}`);
ok(validWeapon('nope', 'khanda') === null && validWeapon('__proto__', 'khanda') === null, 'validWeapon: unknown deva');
ok(infoOf('storm', 'dhanush').name === 'Indradhanush' && infoOf('shade', 'gada').name === 'Kaladanda' && infoOf('fire', 'dhanush').name === 'Dhanush-baan', 'aliases for the screens');
ok(infoOf('fire', 'gada') === null, 'infoOf: foreign weapon is null');

// 3. no weapon = the legacy numbers, exactly (the sim and every old test run on this)
for (const el of ELEMENTS) for (let k = 0; k < MELEE.length; k++) {
  const M = MELEE[k], R = MELEE_EL[el], S = M.sig ? EL[el].combo.sig : null, fini = !!M.finisher, e = effBlow(el, null, k);
  const dmg = S ? S.dmg : M.dmg * R.dmg, kb = S ? S.kb : M.kb * R.kb, ky = S ? S.ky : k === 3 && R.finisher.ky ? R.finisher.ky : M.ky;
  const st = S ? S.status : fini && R.finisher.status ? R.finisher.status : R.status;
  assert.ok(near(e.dmg, dmg) && near(e.kb, kb) && near(e.ky, ky) && e.status === st && near(e.reach, Math.max(M.reach, R.reach || 0)) && e.arc === M.arc && e.guard === (M.breakGuard || 0) && e.down === (M.down || 0) && e.stun === 0 && e.root === 0 && e.pull === 0);
  assert.ok(timeMul(el, null, k) === 1);
}
ok(true, `no weapon: effBlow equals the legacy formula for every deva and every blow (${ELEMENTS.length * MELEE.length})`);
ok(effBlow('fire', null, 999) === null && effBlow('nope', null, 0) === null, 'effBlow: unknown blow or deva is null');
ok(effBlow('shade', 'danda', 0).reach === 2.6 && effBlow('storm', 'vajra', 0).dmg === effBlow('storm', null, 0).dmg, 'the signature weapons of Yama and Indra are the legacy numbers');

// 4. what a weapon changes
{
  const g = effBlow('earth', 'gada', 3), b = effBlow('earth', null, 3);
  ok(near(g.dmg, b.dmg * 1.3) && near(g.kb, b.kb * 1.5) && g.guard === .2 && g.stun === .5 && g.reach > b.reach, 'gada: x1.3 damage, x1.5 push, guard break, finisher stun, +reach');
  ok(timeMul('earth', 'gada', 3) === 1.3 && timeMul('earth', 'gada', 14) === 1, 'gada is slower; the air Meteor is not a weapon blow');
  ok(effBlow('earth', 'parashu', 3).down >= .8 && effBlow('earth', 'parashu', 0).down === 0 && effBlow('earth', 'parashu', 0).guard === .3, 'parashu: knock-down only on a finisher, guard break on every blow');
  ok(effBlow('wind', 'chakra', 3).arc === 360 && effBlow('wind', 'chakra', 0).arc === 120, 'chakra: 360 degrees on the finisher, 120 otherwise');
  const p = effBlow('water', 'pasha', 3), p0 = effBlow('water', null, 3);
  ok(p.root === .5 && p.kb < 0 && p.kb > -4 && p0.kb > 0 && p.min === 1 && reachOf('water', 'pasha', 0) >= 3, 'pasha: root, a pull, a dead zone, whip reach');
  ok(reachOf('fire', 'shakti', 0) > reachOf('fire', 'khanda', 0) && reachOf('fire', 'khanda', 0) > reachOf('fire', 'dhanush', 0), 'reach order: spear > sword > bow');
  ok(reachOf('fire', 'dhanush', 0) >= .8, 'reach never below 0.8 m');
  ok(bowOf('fire', 'dhanush') && bowOf('fire', 'dhanush').speed === 1.2 && bowOf('fire', 'khanda') === null && bowOf('fire', null) === null, 'only the bow changes the ranged string');
  ok(flurryMax('water', 'shamsher') === 10 && flurryMax('water', null) === 8 && flurryMax('water', 'pasha') === 8, 'shamsher mashes to 10 blows');
  ok(effBlow('fire', 'khanda', 3).status.burn === 2, 'the element rider survives the weapon (burn on the finisher)');
  ok(effBlow('fire', 'gada', 0).dmg === effBlow('fire', null, 0).dmg, 'a weapon outside the deva\'s kit is not honoured');
}
console.log(`\nall weapon checks passed (${n})`);
