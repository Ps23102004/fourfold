// FOURFOLD: the Hindu weapons (docs/ROUND8-WEAPONS.md). Pure data and pure helpers, no THREE: the controller (timing, reach), the victim's
// client (damage, push, riders), the bots, the HUD and the tests all read the same table through effBlow().
// A weapon is a modifier layer over the existing blow table (elements.js MELEE / MELEE_EL / the Signature). `null` is "no weapon": the
// legacy numbers, the baseline the bot levels were tuned on (the headless sim and every old test use it).
import { EL, MELEE, MELEE_EL } from './elements.js';

// dmg / spd: damage and blow time x. reach: metres added. arc: cone degrees (null = the blow's own). kb: push x. guard: seconds of guard break
// per blow on a guarding foe. fin: riders on a finisher blow (the 4th chain blow, the Signature, the power palm, Axe Kick): stun / down / root
// seconds, pull = the foe is dragged toward the wielder at this speed (m/s) instead of pushed, arc = a replacement cone. flurry: max blows of the mash Flurry. min: closest a blow can land (noose).
// bow: the ranged string (Strike with no foe in reach): dmg x, cd x, speed x. trail: swing trail width (m) and length (m); w8: weight class
// 1 light .. 3 heavy (hit-stop, shake, sound); carry: the way the fist points the weapon at rest (fighter frame: x right, y up, z forward); sfx: sound family; mesh: builder key in weapons-mesh.js ('own' = the deva's own baked prop).
export const WEAPONS = {
  shakti:   { name: 'Shakti', carry: [0, .8, .6], hindi: 'शक्ति', type: 'spear', desc: 'The spear of Agni: long, narrow thrusts. Reach is its edge.', dmg: 1, spd: 1, reach: .7, arc: 55, kb: 1.1, guard: 0, fin: {}, flurry: 8, trail: { w: .05, len: 1.5 }, w8: 2, sfx: 'pierce', mesh: 'shakti' },
  khanda:   { name: 'Khanda', carry: [0, .55, .85], hindi: 'खंडा', type: 'sword', desc: 'The straight double-edged sword: fast and even.', dmg: .9, spd: .9, reach: .2, arc: 75, kb: .9, guard: 0, fin: {}, flurry: 8, trail: { w: .1, len: 1.1 }, w8: 1, sfx: 'blade', mesh: 'khanda' },
  dhanush:  { name: 'Dhanush-baan', carry: [0, .85, .5], hindi: 'धनुष', type: 'bow', desc: 'Bow and arrows: arrows from afar, a bow-bash up close.', dmg: .75, spd: .8, reach: -.1, arc: 70, kb: .8, guard: 0, fin: {}, flurry: 8, bow: { dmg: 1.25, cd: 1.15, speed: 1.2 }, trail: { w: .06, len: .9 }, w8: 1, sfx: 'bow', mesh: 'dhanush' },
  pasha:    { name: 'Pasha', carry: [0, .35, .9], hindi: 'पाश', type: 'noose', desc: 'The noose of Varuna: a whip with reach that snares and drags.', dmg: .9, spd: .92, reach: 1, arc: 40, kb: .8, guard: 0, fin: { root: .5, pull: 2.5 }, flurry: 8, min: .6, trail: { w: .04, len: 2.4 }, w8: 1, sfx: 'whip', mesh: 'pasha' },
  shamsher: { name: 'Shamsher', carry: [0, .5, .85], hindi: 'शमशीर', type: 'sabre', desc: 'The curved talwar: very fast, made for mashing.', dmg: .8, spd: .8, reach: .1, arc: 85, kb: .85, guard: 0, fin: {}, flurry: 10, trail: { w: .12, len: 1.2 }, w8: 1, sfx: 'blade', mesh: 'shamsher' },
  trishul:  { name: 'Trishul', carry: [0, .8, .6], hindi: 'त्रिशूल', type: 'trident', desc: 'The trident: good reach, and the finisher stuns.', dmg: 1.1, spd: 1.12, reach: .5, arc: 60, kb: 1, guard: 0, fin: { stun: .4 }, flurry: 8, trail: { w: .08, len: 1.4 }, w8: 2, sfx: 'pierce', mesh: 'trishul' },
  gada:     { name: 'Gada', carry: [0, .7, .7], hindi: 'गदा', type: 'mace', desc: 'The mace: slow and heavy, breaks guards, the finisher stuns.', dmg: 1.3, spd: 1.3, reach: .1, arc: 80, kb: 1.5, guard: .2, fin: { stun: .5 }, flurry: 8, trail: { w: .18, len: 1.0 }, w8: 3, sfx: 'blunt', mesh: 'gada' },
  parashu:  { name: 'Parashu', carry: [0, .75, .65], hindi: 'परशु', type: 'axe', desc: 'The battle-axe: the slowest and the hardest; breaks guards and props.', dmg: 1.4, spd: 1.4, reach: 0, arc: 75, kb: 1.2, guard: .3, fin: { down: .8 }, flurry: 8, props: 2, trail: { w: .2, len: 1.0 }, w8: 3, sfx: 'blunt', mesh: 'parashu' },
  chakra:   { name: 'Chakra', carry: [0, .8, .5], hindi: 'चक्र', type: 'discus', desc: 'The war discus: wide arcs, short reach; the finisher cuts all round.', dmg: .85, spd: .82, reach: -.1, arc: 130, kb: .8, guard: 0, fin: { arc: 360 }, flurry: 8, trail: { w: .14, len: 1.2, ring: 1 }, w8: 1, sfx: 'blade', mesh: 'chakra' },
  vajra:    { name: 'Vajra', hindi: 'वज्र', type: 'relic', desc: "Indra's thunderbolt: the blows chain with lightning.", dmg: 1, spd: 1, reach: 0, arc: null, kb: 1, guard: 0, fin: {}, flurry: 8, trail: { w: .12, len: .9 }, w8: 2, sfx: 'zap', mesh: 'own' },
  danda:    { name: 'Danda', hindi: 'दंड', type: 'staff', desc: "Yama's staff of judgment: long reach, marks the foe.", dmg: 1, spd: 1, reach: 0, arc: null, kb: 1, guard: 0, fin: {}, flurry: 8, trail: { w: .1, len: 1.6 }, w8: 2, sfx: 'blunt', mesh: 'own' },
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
