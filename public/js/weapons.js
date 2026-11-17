// FOURFOLD: the Hindu weapons (docs/ROUND8-WEAPONS.md). Pure data and pure helpers, no THREE: the controller (timing, reach), the victim's
// client (damage, push, riders), the bots, the HUD and the tests all read the same table through effBlow().
// A weapon is a modifier layer over the existing blow table (elements.js MELEE / MELEE_EL / the Signature). `null` is "no weapon": the
// legacy numbers, the baseline the bot levels were tuned on (the headless sim and every old test use it).
import { EL, MELEE, MELEE_EL } from './elements.js';

// dmg / spd: damage and blow time x. reach: metres added. arc: cone degrees (null = the blow's own). kb: push x. guard: seconds of guard break
// per blow on a guarding foe. fin: riders on a finisher blow (the 4th chain blow, the Signature, the power palm, Axe Kick): stun / down / root
// seconds, pull = the foe is dragged toward the wielder at this speed (m/s) instead of pushed, arc = a replacement cone. flurry: max blows of the mash Flurry. min: closest a blow can land (noose).
// bow: the ranged string (Strike with no foe in reach): dmg x, cd x, speed x. trail: swing trail width (m) and length (m); w8: weight class
// 1 light .. 3 heavy (hit-stop, shake, sound); two: how far the left hand joins the right on the shaft in a swing (0 = one-handed); carry: the way the fist points the weapon at rest (fighter frame: +x is HIS LEFT, y up, z forward: a negative x keeps a long shaft out at his right side, clear of the face); sfx: sound family; mesh: builder key in weapons-mesh.js.
export const WEAPONS = {
  shakti:   { name: 'Shakti', two: 0.9, carry: [-.18, 1, .14], hindi: 'शक्ति', type: 'spear', desc: 'The spear of Agni: long, narrow thrusts. Reach is its edge.', dmg: 1, spd: 1, reach: .7, arc: 55, kb: 1.1, guard: 0, fin: {}, flurry: 8, trail: { w: .05, len: 1.5 }, w8: 2, sfx: 'pierce', mesh: 'shakti' },
  khanda:   { name: 'Khanda', carry: [-.3, .55, .8], hindi: 'खंडा', type: 'sword', desc: 'The straight double-edged sword: fast and even.', dmg: .9, spd: .9, reach: .2, arc: 75, kb: .9, guard: 0, fin: {}, flurry: 8, trail: { w: .1, len: 1.1 }, w8: 1, sfx: 'blade', mesh: 'khanda' },
  dhanush:  { name: 'Dhanush-baan', carry: [-.12, 1, .2], hindi: 'धनुष', type: 'bow', desc: 'Bow and arrows: arrows from afar, a bow-bash up close.', dmg: .8, spd: .8, reach: -.1, arc: 70, kb: .8, guard: 0, fin: {}, flurry: 8, bow: { dmg: 1.3, cd: 1.12, speed: 1.2 }, trail: { w: .06, len: .9 }, w8: 1, sfx: 'bow', mesh: 'dhanush' },
  pasha:    { name: 'Pasha', carry: [-.45, .7, .25], hindi: 'पाश', type: 'noose', desc: 'The noose of Varuna: a whip with reach that snares and drags.', dmg: .9, spd: .92, reach: 1, arc: 40, kb: .8, guard: 0, fin: { root: .5, pull: 2.5 }, flurry: 8, min: 1, trail: { w: .04, len: 2.4 }, w8: 1, sfx: 'whip', mesh: 'pasha' },
  shamsher: { name: 'Shamsher', carry: [-.3, .55, .8], hindi: 'शमशीर', type: 'sabre', desc: 'The curved talwar: very fast, made for mashing.', dmg: .8, spd: .8, reach: .1, arc: 85, kb: .85, guard: 0, fin: {}, flurry: 10, trail: { w: .12, len: 1.2 }, w8: 1, sfx: 'blade', mesh: 'shamsher' },
  trishul:  { name: 'Trishul', two: 0.9, carry: [-.18, 1, .14], hindi: 'त्रिशूल', type: 'trident', desc: 'The trident: good reach, and the finisher stuns.', dmg: 1.1, spd: 1.12, reach: .5, arc: 60, kb: 1, guard: 0, fin: { stun: .4 }, flurry: 8, trail: { w: .08, len: 1.4 }, w8: 2, sfx: 'pierce', mesh: 'trishul' },
  gada:     { name: 'Gada', two: 0.9, carry: [-.2, 1, -.15], hindi: 'गदा', type: 'mace', desc: 'The mace: slow and heavy, breaks guards, the finisher stuns.', dmg: 1.3, spd: 1.3, reach: .1, arc: 80, kb: 1.5, guard: .2, fin: { stun: .5 }, flurry: 8, trail: { w: .18, len: 1.0 }, w8: 3, sfx: 'blunt', mesh: 'gada' },
  parashu:  { name: 'Parashu', two: 0.9, carry: [-.2, 1, -.15], hindi: 'परशु', type: 'axe', desc: 'The battle-axe: the slowest and the hardest; breaks guards and props.', dmg: 1.4, spd: 1.4, reach: 0, arc: 75, kb: 1.2, guard: .3, fin: { down: .8 }, flurry: 8, props: 2, trail: { w: .2, len: 1.0 }, w8: 3, sfx: 'blunt', mesh: 'parashu' },
  chakra:   { name: 'Chakra', carry: [-.4, .9, .15], hindi: 'चक्र', type: 'discus', desc: 'The war discus: wide arcs, short reach; the finisher cuts all round.', dmg: .84, spd: .82, reach: -.1, arc: 120, kb: .8, guard: 0, fin: { arc: 360 }, flurry: 8, trail: { w: .14, len: 1.2, ring: 1 }, w8: 1, sfx: 'blade', mesh: 'chakra' },
  vajra:    { name: 'Vajra', carry: [-.3, 1, .3], hindi: 'वज्र', type: 'relic', desc: "Indra's thunderbolt: the blows chain with lightning.", dmg: 1, spd: 1, reach: 0, arc: null, kb: 1, guard: 0, fin: {}, flurry: 8, trail: { w: .12, len: .9 }, w8: 2, sfx: 'zap', mesh: 'vajra' },
  danda:    { name: 'Danda', two: .9, carry: [-.18, 1, .14], hindi: 'दंड', type: 'staff', desc: "Yama's staff of judgment: long reach, marks the foe.", dmg: 1, spd: 1, reach: 0, arc: null, kb: 1, guard: 0, fin: {}, flurry: 8, trail: { w: .1, len: 1.6 }, w8: 2, sfx: 'blunt', mesh: 'danda' },
};
// each deva's weapons: the first is the signature and the default
export const KIT = {
  fire: ['shakti', 'khanda', 'dhanush'],
  water: ['pasha', 'shamsher', 'trishul'],
  earth: ['gada', 'parashu', 'trishul'],
  wind: ['chakra', 'dhanush', 'shamsher'],
  storm: ['vajra', 'dhanush', 'khanda'],
  shade: ['danda', 'gada', 'pasha'],
};
// Indra's bow is the rainbow bow, Yama's mace the Kaladanda (names for the screens; the stats are the weapon's)
export const ALIAS = { storm: { dhanush: { name: 'Indradhanush', hindi: 'इन्द्रधनुष', desc: "Indra's rainbow bow: prismatic arrows from afar, a bow-bash up close." } }, shade: { gada: { name: 'Kaladanda', hindi: 'कालदण्ड', desc: "Yama's iron mace of time: slow and heavy, breaks guards, the finisher stuns." } } };

const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);      // never the prototype chain: an id like 'constructor' or '__proto__' is not a deva
export const kitOf = (el) => (own(KIT, el) ? KIT[el] : []);
export const defaultWeapon = (el) => (own(KIT, el) ? KIT[el][0] : null);
// the id if it belongs to this deva's kit, else null (a foreign or unknown id is never honoured)
export const validWeapon = (el, id) => (typeof id === 'string' && own(KIT, el) && KIT[el].includes(id) ? id : null);
// the record for display (deva aliases applied) or null
export function infoOf(el, id) {
  const w = WEAPONS[validWeapon(el, id)]; if (!w) return null;
  const a = own(ALIAS, el) && ALIAS[el][validWeapon(el, id)];
  return a ? { ...w, ...a } : w;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const IDENT = { dmg: 1, spd: 1, reach: 0, arc: null, kb: 1, guard: 0, fin: {}, flurry: 8 };
const rec = (el, id) => WEAPONS[validWeapon(el, id)] || IDENT;
export const REACH_MIN = .8;

// Kicks never take the weapon's numbers (they are the foot's), except reach stays the table's.
export const isKick = (k) => !!(MELEE[k] && MELEE[k].kick);

// Is this blow a finisher for the weapon's rider (the 4th chain blow, the power palm, the Signature, the Axe Kick)?
export const isFinisher = (k) => !!(MELEE[k] && MELEE[k].finisher);

// The reach of blow k for this deva and weapon (metres): the longer of the blow's and the deva's, plus the weapon's, never below REACH_MIN.
// Used by the controller, the cast and the receiver's cap, so all three agree.
export function reachOf(el, id, k) {
  const M = MELEE[k], R = MELEE_EL[el]; if (!M) return 2.2;
  const base = Math.max(M.reach, (R && R.reach) || 0), W = M.kick ? IDENT : rec(el, id);
  return Math.max(REACH_MIN, base + W.reach);
}

// metres the weapon adds to blow k's reach (none for a kick)
export const reachAdd = (el, id, k) => (isKick(k) ? 0 : rec(el, id).reach);

// Blow time x for the weapon (windup and recovery are multiplied by this); kicks and the air blows are not weapon blows.
export const timeMul = (el, id, k) => (isKick(k) || (MELEE[k] && MELEE[k].air) ? 1 : rec(el, id).spd);

// What blow k does when el's fighter wields weapon id (null = no weapon: the legacy numbers). Unrounded damage (the caller applies Blaze Aura /
// Stone Skin and rounds). Same function on the attacker's and the victim's client, so both agree.
export function effBlow(el, id, k) {
  const M = MELEE[k], K = own(EL, el) ? EL[el] : null, R = own(MELEE_EL, el) ? MELEE_EL[el] : null; if (!M || !R || !K) return null;
  const S = M.sig && K && K.combo ? K.combo.sig : null, W = M.kick ? IDENT : rec(el, id), fini = !!M.finisher;
  const baseDmg = S ? S.dmg : M.dmg * R.dmg;
  const kb = (S ? S.kb : M.kb * R.kb) * W.kb;
  let ky = S ? S.ky : k === 3 && R.finisher.ky ? R.finisher.ky : M.ky;
  let status = S ? S.status : fini && R.finisher.status ? R.finisher.status : R.status;
  const out = { dmg: baseDmg * W.dmg, kb, ky, status, reach: reachOf(el, id, k), arc: W.arc == null ? M.arc : W.arc, guard: Math.max(M.breakGuard || 0, W.guard || 0), down: M.down || 0, stun: 0, root: 0, pull: 0, min: W.min || 0, props: W.props || 1 };
  if (fini && !M.kick && W.fin) {      // the weapon's finisher rider stacks with the element's (the longer of two stuns)
    const f = W.fin;
    if (f.stun) out.stun = f.stun;
    if (f.down) out.down = Math.max(out.down, f.down);
    if (f.root) out.root = f.root;
    if (f.pull) out.kb = -f.pull;      // dragged in, not thrown past the wielder
    if (f.arc) out.arc = f.arc;
  }
  if (W.guard && !M.kick) out.guard = Math.max(out.guard, W.guard);
  return out;
}

// the ranged string (Strike with no foe in reach) of a bow-wielder; everyone else shoots as the kit says
export function bowOf(el, id) { const b = rec(el, id).bow; return b || null; }
export const flurryMax = (el, id) => rec(el, id).flurry || 8;

// ---- which swing (docs/ROUND8-WEAPONS.md section 11). The acts are fighter.js's procedural poses (w_*); the controller puts the one chosen here into f.act, so remote clients
// animate it from the act name alone. Pure presentation: windup, recovery, damage, reach and push all stay effBlow's and timeMul's. Blow indices k are elements.js MELEE:
// 0 Jab, 1 Cross, 2 Spin Kick (the chain's third), 3 the chain's finisher, 5 Lunge, 6 Power Palm, 7 Breaker, 8 Launcher, 9 Signature, 10 Smash, 11 Double Smash, 12 Flurry.
// Kicks, the air blows (4, 13, 14) and the Ram (15) keep their own acts.
const SW = {
  sword:   { 0: 'w_slashR', 1: 'w_slashL', 2: 'w_spin', 3: 'w_smash', 5: 'w_thrust', 6: 'w_side', 7: 'w_side', 8: 'w_rise', 9: 'w_smash', 10: 'w_slashR', 11: 'w_smash', 12: 'w_flurry' },
  sabre:   { 0: 'w_slashR', 1: 'w_slashL', 2: 'w_spin', 3: 'w_rise', 5: 'w_thrust', 6: 'w_slashL', 7: 'w_slashR', 8: 'w_rise', 9: 'w_spin', 10: 'w_slashR', 11: 'w_slashL', 12: 'w_flurry' },
  spear:   { 0: 'w_thrust', 1: 'w_thrust', 2: 'w_spin', 3: 'w_thrust2', 5: 'w_thrust2', 6: 'w_thrust', 7: 'w_side', 8: 'w_rise', 9: 'w_thrust2', 10: 'w_thrust', 11: 'w_smash', 12: 'w_flurry' },
  trident: { 0: 'w_thrust', 1: 'w_slashL', 2: 'w_spin', 3: 'w_thrust2', 5: 'w_thrust2', 6: 'w_thrust', 7: 'w_side', 8: 'w_rise', 9: 'w_thrust2', 10: 'w_slashR', 11: 'w_smash', 12: 'w_flurry' },
  mace:    { 0: 'w_side', 1: 'w_slashL', 2: 'w_smash', 3: 'w_smash', 5: 'w_smash', 6: 'w_side', 7: 'w_side', 8: 'w_rise', 9: 'w_smash', 10: 'w_side', 11: 'w_smash', 12: 'w_flurry' },
  axe:     { 0: 'w_slashR', 1: 'w_slashL', 2: 'w_side', 3: 'w_smash', 5: 'w_smash', 6: 'w_side', 7: 'w_side', 8: 'w_rise', 9: 'w_smash', 10: 'w_slashR', 11: 'w_smash', 12: 'w_flurry' },
  discus:  { 0: 'w_slashR', 1: 'w_slashL', 2: 'w_spin', 3: 'w_spin', 5: 'w_thrust', 6: 'w_slashL', 7: 'w_slashR', 8: 'w_rise', 9: 'w_spin', 10: 'w_slashR', 11: 'w_spin', 12: 'w_flurry' },
  bow:     { 0: 'w_slashR', 1: 'w_slashL', 2: 'w_spin', 3: 'w_smash', 5: 'w_thrust', 6: 'w_side', 7: 'w_side', 8: 'w_rise', 9: 'w_smash', 10: 'w_slashR', 11: 'w_smash', 12: 'w_flurry' },
  noose:   { 0: 'w_whip', 1: 'w_slashR', 2: 'w_spin', 3: 'w_whip', 5: 'w_whip', 6: 'w_slashL', 7: 'w_slashR', 8: 'w_rise', 9: 'w_whip', 10: 'w_whip', 11: 'w_whip', 12: 'w_flurry' },
};
SW.relic = SW.sword;      // Indra's vajra is swung like a sword in one hand (a staff, Yama's danda, keeps its own staff acts)
export const SWING_ACTS = [...new Set(Object.values(SW).flatMap((t) => Object.values(t))), 'w_draw'];
// the swing act for blow k with weapon id of deva el, or null (no weapon, a kick, an air blow, the danda, an unmapped blow)
export function swingOf(el, id, k) {
  const w = WEAPONS[validWeapon(el, id)]; if (!w || !Number.isInteger(k) || isKick(k)) return null;
  const t = Object.hasOwn(SW, w.type) ? SW[w.type] : null; return t && Object.hasOwn(t, k) ? t[k] : null;
}
// the bow's ranged Strike (draw to the cheek and loose), or null
export const drawAct = (el, id) => (bowOf(el, id) ? 'w_draw' : null);
export const handsOf = (el, id) => rec(el, id).two || 0;
// ---- the bow drawn by hand (docs/CONTROLS.md, people's R2): nock, then the string comes back over `pull` s (draw 0 -> 1); held at full draw the
// element loads into the arrow over `load` s while focus drains `drain` a second. Let go: draw < 1 a plain arrow whose speed and damage follow the draw
// (spells.js BOW_SHOT), load >= .5 the fire (element) arrow, load 1 three of them. The fighter's pose and the bow's bend read the draw off the act's time.
export const BOW = { nock: .12, pull: .55, load: .8, drain: 7 };
export const bowDrawAt = (t) => Math.min(1, Math.max(0, (t - BOW.nock) / BOW.pull));
export const bowLoadAt = (t) => Math.min(1, Math.max(0, (t - BOW.nock - BOW.pull) / BOW.load));
