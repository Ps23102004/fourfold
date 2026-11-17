// The fighter: a rigged human (CC0 models and animation clips by Quaternius, see assets/CREDITS.txt) with an outfit,
// hair, and an animation system on top of THREE.AnimationMixer.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { adorn } from './regalia.js';
import { heroSkin } from './heroskin.js';
import { EL } from './elements.js';
import { buildWeapon, setString } from './weapons-mesh.js';
import { WEAPONS, bowDrawAt, BOW } from './weapons.js';

const A = '/assets/', loader = new GLTFLoader(), cache = new Map();
const load = (url) => { if (!cache.has(url)) cache.set(url, loader.loadAsync(url)); return cache.get(url); };
export const CLIPS = {};                              // name -> THREE.AnimationClip (rotations only, plus hip height)
let ready = null;

// The clips were made on a mannequin with other limb lengths. Rotations transfer to any body with the same bone
// names; positions would stretch our characters, so only the hips' motion is kept, scaled to the character's size.
const RAW = {};                                       // name -> {clip, pelvisY}
const scaled = new Map();                             // ratio (rounded) -> {name -> clip}
function cleanClip(clip, ratio) {
  const tracks = [];
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.'), bone = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
    if (prop === 'quaternion') { if (bone !== 'root') tracks.push(t); }
    else if (prop === 'position' && bone === 'pelvis') { const v = t.values.slice(); for (let i = 0; i < v.length; i++) v[i] *= ratio; tracks.push(new THREE.VectorKeyframeTrack(t.name, t.times, v)); }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
let mannequinHip = 1;
export function clipsFor(hipY) {                      // the clip set for a character whose hips rest at hipY
  const ratio = Math.round(hipY / mannequinHip * 50) / 50;
  if (!scaled.has(ratio)) { const set = {}; for (const n in RAW) set[n] = cleanClip(RAW[n], ratio); scaled.set(ratio, set); }
  return scaled.get(ratio);
}
export function loadFighterAssets() {
  return ready ??= (async () => {
    const [a1, a2] = await Promise.all([load(A + 'anim1.glb'), load(A + 'anim2.glb')]);
    const pelvis = a1.scene.getObjectByName('pelvis'); a1.scene.updateMatrixWorld(true);
    mannequinHip = pelvis ? pelvis.getWorldPosition(new THREE.Vector3()).y : 1;
    for (const g of [a1, a2]) for (const c of g.animations) if (!RAW[c.name]) RAW[c.name] = c;
    Object.assign(CLIPS, clipsFor(mannequinHip));
    await Promise.all(['body_m', 'body_f', 'ranger_m', 'ranger_f', 'peasant_m', 'peasant_f', 'hair_simpleparted', 'hair_long', 'hair_buns', 'hair_buzzed', 'hair_beard', 'eyebrows_regular', 'eyebrows_female'].map((n) => load(A + 'chars/' + n + '.gltf')));
    return CLIPS;
  })();
}

// Keeps only the triangles of a body mesh that belong to the head and neck (an outfit covers the rest).
function headOnly(mesh) {
  const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = mesh.skeleton.bones;
  const isHead = bones.map((b) => /^(Head|neck_01)$/.test(b.name));
  const headW = (v) => { let w = 0; for (let k = 0; k < 4; k++) if (isHead[si.getComponent(v, k)]) w += sw.getComponent(v, k); return w; };
  const idx = g.index.array, keep = [];
  for (let i = 0; i < idx.length; i += 3) if (headW(idx[i]) > .45 && headW(idx[i + 1]) > .45 && headW(idx[i + 2]) > .45) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  const ng = g.clone(); ng.setIndex(keep); return ng;
}
// Keeps the triangles of a body mesh that are NOT mostly weighted to the bones matching `re` (the limbs a garment covers).
function without(mesh, re) {
  const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, hit = mesh.skeleton.bones.map((b) => re.test(b.name));
  const w = (v) => { let x = 0; for (let k = 0; k < 4; k++) if (hit[si.getComponent(v, k)]) x += sw.getComponent(v, k); return x; };
  const idx = g.index.array, keep = [];
  for (let i = 0; i < idx.length; i += 3) if (!(w(idx[i]) > .6 && w(idx[i + 1]) > .6 && w(idx[i + 2]) > .6)) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  const ng = g.clone(); ng.setIndex(keep); return ng;
}
// Builds one character: an outfit's skeleton and clothes, the head of a base body, hair and eyebrows.
// opts: {outfit: 'ranger_m'|..., body: 'body_m'|'body_f', hair: 'hair_...'|null, brows: 'eyebrows_...'|null,
//        full: true = the whole base body is the character (no outfit); then strip: /bones/ removes the body under a garment,
//        parts: [[file, /mesh name/], ...] adds single garments from outfit files, extra: [more hair files]}
export async function buildCharacter(opts) {
  await loadFighterAssets();
  const get = async (n) => (await load(A + 'chars/' + n + '.gltf'));
  const base = await get(opts.full ? opts.body : opts.outfit);
  const root = SkeletonUtils.clone(base.scene);
  let skel = null; root.traverse((o) => { if (o.isSkinnedMesh && !skel) skel = o.skeleton; });
  const byName = new Map(skel.bones.map((b) => [b.name, b]));
  if (opts.full && opts.strip) root.traverse((o) => { if (o.isSkinnedMesh && /hero/i.test(o.name)) o.geometry = without(o, opts.strip); });
  const attach = async (name, filter, only) => {       // skin another model's meshes onto OUR bones, keeping its own bind pose
    const src = await get(name); src.scene.updateMatrixWorld(true);
    src.scene.traverse((o) => {
      if (!o.isSkinnedMesh || (only && !only.test(o.name))) return;
      const bones = o.skeleton.bones.map((b) => byName.get(b.name));
      if (bones.some((b) => !b)) return;
      let geo = filter ? filter(o) : o.geometry; if (geo.index && !geo.index.count) return;
      if (only && opts.inflate) { geo = geo.clone(); const pa = geo.attributes.position, na = geo.attributes.normal; for (let i = 0; i < pa.count; i++) pa.setXYZ(i, pa.getX(i) + na.getX(i) * opts.inflate, pa.getY(i) + na.getY(i) * opts.inflate, pa.getZ(i) + na.getZ(i) * opts.inflate); }
      const m = new THREE.SkinnedMesh(geo, o.material); m.name = name + ':' + o.name;
      m.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix); m.frustumCulled = false;
      root.add(m);
    });
  };
  if (!opts.full) await attach(opts.body, headOnly);
  for (const [file, re] of opts.parts || []) await attach(file, null, re);
  if (opts.hair) await attach(opts.hair);
  for (const h of opts.extra || []) await attach(h);
  if (opts.brows && !opts.full) await attach(opts.brows);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  root.updateMatrixWorld(true);
  const hipY = byName.get('pelvis').getWorldPosition(new THREE.Vector3()).y;
  return { root, skel, bones: byName, hipY, clips: clipsFor(hipY) };
}

// ---------------------------------------------------------------------------------------------
// The animated fighter. Two animation channels, upper body and lower body, each cross-fading between
// clips, so a fighter can throw a punch with the arms while the legs keep running. Driven entirely by
// a small state (position, aim, velocity, action name + time), which is also what travels over the
// network: a remote player's fighter animates from the same numbers.
// How far a fighter may tilt (radians; docs/ROUND3.md section 1, the user found them leaning too much). aim: chest lean
// with the aim; fly / flyFast: body pitch in flight (flyFast only for the jet fliers at full forward speed); bank: roll
// in flight and hover; run: lean while running or strafing beyond the idle stance (the run clips lean 0.3-0.55 on their
// own, so the body is uprighted at the hips); react: share of a hit reaction's lean that stays; body / spine: whole-body
// and spine pitch or roll of the procedural poses (the thrown tumble is exempt).
export const TILT = { aim: .2, fly: .35, flyFast: .5, bank: .15, run: .08, react: .5, body: .35, spine: .35 };
const FAST_FLIERS = { fire: 1, wind: 1 };
const UPPER = /^(spine_02|spine_03|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;
const partCache = new WeakMap();
function parts(set, name) {                           // a clip split into its upper-body and lower-body tracks
  let m = partCache.get(set); if (!m) partCache.set(set, m = {});
  if (!m[name]) {
    const c = set[name]; if (!c) return null;
    const U = [], L = [];
    for (const t of c.tracks) (UPPER.test(t.name) ? U : L).push(t);
    m[name] = { U: new THREE.AnimationClip(name + ':U', c.duration, U), L: new THREE.AnimationClip(name + ':L', c.duration, L), dur: c.duration };
  }
  return m[name];
}
// action name -> clip. speed: playback rate. hit: the moment (seconds into the clip) of contact or release;
// the clip is started so that this moment falls exactly `wind` seconds after the action began.
// full: true = always whole body; false = arms only; undefined = whole body when standing, arms only when running.
export const ACTS = {
  jabL: { clip: 'Punch_Jab', speed: 1.5, hit: .2 }, jabR: { clip: 'Punch_Cross', speed: 1.5, hit: .3 }, kick: { clip: 'Melee_Hook', speed: 1.15, hit: .27, then: 'Melee_Hook_Rec' },
  palm: { clip: 'Spell_Simple_Shoot', speed: 1.1, hit: .06 }, channel: { clip: 'Spell_Simple_Idle_Loop', loop: true, full: false, fade: .16 }, charge: { clip: 'Spell_Simple_Idle_Loop', loop: true, full: false, fade: .2 },
  throw: { clip: 'OverhandThrow', speed: 1.5, hit: .38 }, raise: { clip: 'Chest_Open', speed: 2.1, hit: .6 }, slam: { clip: 'TreeChopping_Loop', speed: 1.1, hit: .2, full: true }, stomp: { clip: 'TreeChopping_Loop', speed: 1.1, hit: .2, full: true },
  sweep: { clip: 'Sword_Regular_B', speed: 1.1, hit: .25, then: 'Sword_Regular_A_Rec' }, spin: { clip: 'Sword_Attack', speed: 1.5, hit: .43, full: true },
  dash: { clip: 'Roll', speed: 2.3, full: true, start: .12, fade: .06 }, thrust: { clip: 'Sword_Dash', speed: 1.8, full: true, start: .12, fade: .06 }, ram: { clip: 'Shield_Dash', speed: 1.3, full: true, fade: .08 },
  surf: { clip: 'Slide_Loop', loop: true, full: true, fade: .12 }, leap: { clip: 'NinjaJump_Start', speed: 1.3, full: true, fade: .08 },
  hurt: { clip: 'Hit_Chest', speed: 1.2, full: false, fade: .04, react: true }, hurtHead: { clip: 'Hit_Head', speed: 1.2, full: false, fade: .04, react: true },
  down: { clip: 'Hit_Knockback', full: true, fade: .06, hold: true }, getup: { clip: 'LayToIdle', speed: 1.7, full: true, start: .3 }, dead: { clip: 'Death01', full: true, hold: true, fade: .1 },
  guard: { clip: 'Idle_Shield_Loop', loop: true, full: false, fade: .08 }, emote: { clip: 'Dance_Loop', loop: true, full: true, fade: .2 }, win: { clip: 'Yes', loop: true, full: true, fade: .2 },
  // Procedural moves (no clip can do them): proc = a pose function below, laid over a base clip after the mixer.
  // H = the contact moment in the pose's own time; the anticipation before it is squeezed into the controller's
  // windup, so contact lands exactly `wind` seconds after the act began. len = where the pose comes to rest.
  // strike = the limb that lands the blow ([0 hand / 1 foot, 0 left / 1 right]), for the effects' trail and the check.
  mkick: { clip: 'Idle_Loop', loop: true, full: true, proc: 'mkick', H: .22, len: .55, strike: [1, 1] },
  upper: { clip: 'Idle_Loop', loop: true, full: true, proc: 'upper', H: .24, len: .6, strike: [0, 1] },
  airkick: { clip: 'Idle_Loop', loop: true, full: true, proc: 'airkick', H: .12, len: .5, strike: [1, 1] },
  // round 8 kicks (ROUND8 section 2): the right foot strikes
  kfront: { clip: 'Idle_Loop', loop: true, full: true, proc: 'kfront', H: .2, len: .5, strike: [1, 1] },
  ksweep: { clip: 'Idle_Loop', loop: true, full: true, proc: 'ksweep', H: .22, len: .56, strike: [1, 1] },
  kaxe: { clip: 'Idle_Loop', loop: true, full: true, proc: 'kaxe', H: .3, len: .6, strike: [1, 1] },
  kside: { clip: 'Idle_Loop', loop: true, full: true, proc: 'kside', H: .2, len: .5, strike: [1, 1] },
  lunge: { clip: 'Idle_Loop', loop: true, full: true, proc: 'lunge', H: .12, len: .5, strike: [0, 1] },
  ppalm: { clip: 'Idle_Loop', loop: true, full: true, proc: 'ppalm', H: .2, len: .6, strike: [0, 1] },
  grab: { clip: 'Idle_Loop', loop: true, proc: 'grab', H: .18, len: .35, strike: [0, 1] },
  hold: { clip: 'Idle_Loop', loop: true, full: false, proc: 'hold', fi: .1 },
  held: { clip: 'Idle_Loop', loop: true, full: true, proc: 'held', fi: .08 },
  thrown: { clip: 'Idle_Loop', loop: true, full: true, proc: 'thrown', fi: .06, fo: .2 },
  hurl: { clip: 'OverhandThrow', speed: 1.5, hit: .38, full: true, proc: 'hurl', H: .25, len: .6 },
  gslam: { clip: 'TreeChopping_Loop', speed: 1.1, hit: .2, full: true, proc: 'gslam', H: .2, len: .6 },
  fly: { clip: 'Idle_Loop', loop: true, full: true, proc: 'fly', fi: .25, fo: .25 },
  hover: { clip: 'Idle_Loop', loop: true, full: true, proc: 'hover', fi: .25, fo: .25 },
  mantle: { clip: 'Idle_Loop', loop: true, full: true, proc: 'mantle', fi: .05, len: .45 },
  dive: { clip: 'Idle_Loop', loop: true, full: true, proc: 'dive', fi: .12 },
  whirl: { clip: 'Idle_Loop', loop: true, full: true, proc: 'whirl', fi: .08, len: .5 },
  buff: { clip: 'Idle_Loop', loop: true, full: true, proc: 'buff', H: .3, len: .8 },
  fan: { clip: 'Idle_Loop', loop: true, proc: 'fan', H: .16, len: .5, strike: [0, 1] },
  whip: { clip: 'Idle_Loop', loop: true, proc: 'whip', H: .2, len: .55, strike: [0, 1] },
  // round 3 (Indra, Yama). The held prop (vajra, danda) points along P.g; staff blows are two-handed (P.two).
  blink: { clip: 'Idle_Loop', loop: true, full: true, proc: 'blink', fi: .04, len: .35 },
  staffL: { clip: 'Idle_Loop', loop: true, full: true, proc: 'staffL', H: .18, len: .55, strike: [0, 1], prop: true },
  staffR: { clip: 'Idle_Loop', loop: true, full: true, proc: 'staffR', H: .2, len: .55, strike: [0, 1], prop: true },
  staffSpin: { clip: 'Idle_Loop', loop: true, full: true, proc: 'staffSpin', H: .26, len: .7, strike: [0, 1], prop: true },
  // round 8c (ROUND8 section 11): the swings of the chosen weapon (weapons.js swingOf picks one per blow), the held weapon is steered along P.g. Same timing rules as the other blows: H is the contact moment.
  w_slashR: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_slashR', H: .2, len: .55, strike: [0, 1] },
  w_slashL: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_slashL', H: .18, len: .55, strike: [0, 1] },
  w_rise: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_rise', H: .2, len: .6, strike: [0, 1] },
  w_smash: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_smash', H: .24, len: .7, strike: [0, 1] },
  w_side: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_side', H: .26, len: .75, strike: [0, 1] },
  w_thrust: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_thrust', H: .18, len: .6, strike: [0, 1] },
  w_thrust2: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_thrust2', H: .2, len: .65, strike: [0, 1] },
  w_spin: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_spin', H: .3, len: .7, strike: [0, 1] },
  w_whip: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_whip', H: .28, len: .7, strike: [0, 1] },
  w_flurry: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_flurry', fi: .05 },
  w_draw: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_draw', H: .3, len: .65 },
  w_wind: { clip: 'Idle_Loop', loop: true, full: true, proc: 'w_wind', fi: .1 },
  w_aimbow: { clip: 'Idle_Loop', loop: true, full: false, proc: 'w_aimbow', fi: .12, fo: .15 },
  w_bowdraw: { clip: 'Idle_Loop', loop: true, full: false, proc: 'w_bowdraw', fi: .08, fo: .1 },      // R2 held with a bow: nock, pull to the cheek, hold (bowDrawAt(t)); arms only
  w_loose: { clip: 'Idle_Loop', loop: true, full: false, proc: 'w_loose', fi: .02, fo: .2, len: .45 },      // the string let go: the drawing hand flies back open, the bow arm stays out      // the bow raised and drawn while he aims or charges a shot (docs/CONTROLS.md); arms only, the legs keep walking      // a heavy weapon blow held (docs/CONTROLS.md): the weapon raised high, held until it is let go
  noose: { clip: 'Idle_Loop', loop: true, full: true, proc: 'noose', H: .3, len: .7, strike: [0, 0] },
  bow: { clip: 'Idle_Loop', loop: true, full: true, proc: 'bow', H: .3, len: .65 },
  drain: { clip: 'Idle_Loop', loop: true, full: false, proc: 'drain', fi: .12, fo: .2 },
  ride: { clip: 'Idle_Loop', loop: true, full: true, proc: 'ride', fi: .15, fo: .2 },
  // round 4 (docs/ROUND4.md sections 2-5): combo blows, the signature ender (pose by deva, contact Hel[el]), the awakening,
  // the paired finisher (finA by the attacker's element, finV by s.fk = the attacker's element), the emotes.
  // lie: a finisher story lays the body down (exempt from the tilt limits)
  breaker: { clip: 'Idle_Loop', loop: true, full: true, proc: 'breaker', H: .2, len: .6, strike: [0, 0] },
  launcher: { clip: 'Idle_Loop', loop: true, full: true, proc: 'launcher', H: .22, len: .65, strike: [0, 1] },
  smash1: { clip: 'Idle_Loop', loop: true, full: true, proc: 'smash1', H: .2, len: .55, strike: [0, 1] },
  smash2: { clip: 'Idle_Loop', loop: true, full: true, proc: 'smash2', H: .28, len: .7, strike: [0, 1] },
  flurry: { clip: 'Idle_Loop', loop: true, full: true, proc: 'flurry', fi: .05 },
  airjab: { clip: 'Idle_Loop', loop: true, full: true, proc: 'airjab', H: .1, len: .4, strike: [0, 1], air: true },
  airjab2: { clip: 'Idle_Loop', loop: true, full: true, proc: 'airjab2', H: .1, len: .4, strike: [0, 0], air: true },
  meteor: { clip: 'Idle_Loop', loop: true, full: true, proc: 'meteor', H: .2, len: .55, strike: [0, 1], air: true },
  ramH: { clip: 'Shield_Dash', speed: 1.3, full: true, fade: .08, upright: true, proc: 'ramH', H: .1, len: .5, strike: [0, 0] },
  sig: { clip: 'Idle_Loop', loop: true, full: true, proc: 'sig', H: .3, Hel: { fire: .3, water: .3, earth: .45, wind: .1, storm: .42, shade: .6 }, len: 1.1, strike: [0, 1] },
  awaken: { clip: 'Idle_Loop', loop: true, full: true, proc: 'awaken', fi: .06, len: .9 },
  finA: { clip: 'Idle_Loop', loop: true, full: true, proc: 'finA', fi: .12, len: 3.4 },
  finV: { clip: 'Idle_Loop', loop: true, full: true, proc: 'finV', fi: .12, len: 3.4, lie: true },
  em_pranam: { clip: 'Idle_Loop', loop: true, full: true, proc: 'em_pranam', fi: .2, len: 3 },
  em_dhyana: { clip: 'Idle_Loop', loop: true, full: true, proc: 'em_dhyana', fi: .4, fo: .4 },
  em_shankha: { clip: 'Idle_Loop', loop: true, full: true, proc: 'em_shankha', fi: .2, len: 3 },
  em_sign: { clip: 'Idle_Loop', loop: true, full: true, proc: 'em_sign', fi: .2, len: 3.2 },
};
// Riding (Buffalo Charge): the seat (pelvis) is lifted by this much (fighter units, x k) above standing hip height;
// the mount the effects draw should have its back there (about 1.3 m above the feet).
export const RIDE_SEAT = .3;
// the clip strikes get a correction too: the fist is steered onto the chest-height line at the contact moment
Object.assign(ACTS.jabL, { proc: 'jabL', H: .14, strike: [0, 0] }); Object.assign(ACTS.jabR, { proc: 'jabR', H: .14, strike: [0, 1] });
// the throws, lunges and dashes of the stock clips fold the torso 40-65 degrees over: uprighted at the hips to within
// TILT.body of the idle stance (the legs keep their pose, so kicks keep their reach; hits are decided by the kit's numbers)
for (const a of ['throw', 'hurl', 'kick', 'sweep', 'thrust', 'ram', 'surf', 'raise', 'mantle']) if (ACTS[a]) ACTS[a].upright = true;
Object.assign(ACTS.kick, { strike: [0, 1] });              // Melee_Hook is a lunging hook punch

// ---- the procedural pose layer. Positions are in the fighter's own frame (x = his left, y up, z forward), in metres
// for a fighter whose hips stand 1 m high (scaled by k). Limbs reach their targets by two-bone IK.
const sm = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const bell = (t, a, b, c) => t < b ? sm((t - a) / (b - a)) : 1 - sm((t - b) / (c - b));
const kf = (t, K, n, out) => {                        // keyframes K = [t0, v.., t1, v.., ...] (stride n + 1), eased between keys
  const S = n + 1, m = K.length / S; let i = 1; while (i < m - 1 && t >= K[i * S]) i++;
  const a = (i - 1) * S, b = i * S, u = sm((t - K[a]) / (K[b] - K[a]));
  for (let j = 1; j <= n; j++) out[j - 1] = K[a + j] + (K[b + j] - K[a + j]) * u;
  return out;
};
const _k = [0, 0, 0], _k2 = [0, 0, 0];
// g: the held prop's direction (fighter frame, turned with the body) and its weight; two: the left hand joins the right on the staff
export const mkPose = () => ({ rx: 0, ry: 0, rz: 0, piv: 1, ox: 0, oy: 0, oz: 0, hy: 0, sp: 0, sy: 0, sr: 0, hp: 0, hyw: 0, open: 0, two: 0, g: { w: 0, x: 0, y: 1, z: 0 }, l: [0, 1, 2, 3].map(() => ({ w: 0, x: 0, y: 0, z: 0, px: 0, py: 0, pz: 1, f: 0 })) });
const clearPose = (P) => { P.rx = P.ry = P.rz = P.ox = P.oy = P.oz = P.hy = P.sp = P.sy = P.sr = P.hp = P.hyw = P.open = P.two = 0; P.piv = 1; P.g.w = 0; for (const l of P.l) l.w = 0; };
const grip = (P, w, x, y, z) => { const n = Math.hypot(x, y, z) || 1; P.g.w = w; P.g.x = x / n; P.g.y = y / n; P.g.z = z / n; };
const gripK = (P, w, K, t) => { kf(t, K, 3, _k2); grip(P, w, _k2[0], _k2[1], _k2[2]); };
// limb i (0 left hand, 1 right hand, 2 left foot, 3 right foot): target, pole (the way the elbow / knee points), frame
// (0 = the fighter's frame, 1 = the body's own frame, which turns with rx/ry/rz, 2 = the world, for planted hands)
const lim = (P, i, w, x, y, z, px, py, pz, f = 0) => { const l = P.l[i]; l.w = w; l.x = x; l.y = y; l.z = z; l.px = px; l.py = py; l.pz = pz; l.f = f; };
const limK = (P, i, w, K, t, k, px, py, pz, f) => { kf(t, K, 3, _k); lim(P, i, w, _k[0] * k, _k[1] * k, _k[2] * k, px, py, pz, f); };
const poleK = (P, i, K, t) => { kf(t, K, 3, _k2); const l = P.l[i]; l.px = _k2[0]; l.py = _k2[1]; l.pz = _k2[2]; };
const val = (t, K) => kf(t, K, 1, _k)[0];
// a fighting stance: left foot forward; fists up by the chin
const stance = (P, k, w = 1) => { lim(P, 2, w, .14 * k, .09 * k, .14 * k, .25, 0, 1); lim(P, 3, w, -.15 * k, .09 * k, -.16 * k, -.25, 0, 1); };
const guardL = (P, k, w = 1) => lim(P, 0, w, .17 * k, 1.4 * k, .34 * k, .6, -1, -.3);
const guardR = (P, k, w = 1) => lim(P, 1, w, -.15 * k, 1.36 * k, .28 * k, -.6, -1, -.3);
const K_ = {                                          // keyframe tables (fighter frame, k = 1)
  // kicks: the right foot's path [t, x, y, z] (x is toward the right foot's side, negative = to the fighter's right), the knee's pole, trunk lean and drop
  kfR: [0, -.15, .09, -.16, .09, -.12, .55, .35, .2, -.1, .98, 1.02, .32, -.12, .55, .35, .5, -.15, .09, -.16], kfRp: [0, -.25, 0, 1, .09, -.1, .4, 1, .2, -.1, .2, 1, .5, -.25, 0, 1], kfSp: [0, 0, .09, -.12, .2, -.2, .32, -.1, .5, 0],
  ksR: [0, -.15, .09, -.16, .1, -.32, .1, .25, .22, .45, .1, .95, .36, .2, .1, .55, .56, -.15, .09, -.16], ksOy: [0, 0, .1, -.22, .22, -.3, .4, -.22, .56, 0], ksSy: [0, 0, .1, -.3, .22, .5, .56, 0],
  kxR: [0, -.15, .09, -.16, .12, -.1, 1.75, .12, .22, -.1, 1.5, .6, .3, -.1, 1.05, .85, .4, -.1, .35, .8, .6, -.15, .09, -.16], kxSp: [0, 0, .12, -.25, .3, .2, .6, 0], kxOy: [0, 0, .22, .04, .3, -.12, .45, -.05, .6, 0],
  kdR: [0, -.15, .09, -.16, .1, -.35, .6, .15, .2, -.55, .98, .75, .32, -.35, .6, .2, .5, -.15, .09, -.16], kdSy: [0, 0, .08, .35, .2, .85, .32, .5, .5, 0], kdSr: [0, 0, .2, .35, .5, 0],
  mkR: [0, -.15, .09, -.16, .1, -.42, .95, .12, .22, 0, 1.4, .86, .32, -.3, 1.0, .25, .55, -.15, .09, -.16],
  mkRp: [0, -.25, 0, 1, .1, .1, .3, 1, .22, .4, 1, .2, .32, .1, .3, 1, .55, -.25, 0, 1],
  mkHy: [0, 0, .1, .55, .22, 1.15, .32, .9, .55, 0], mkSr: [0, 0, .1, -.15, .22, -.33, .32, -.25, .55, 0],
  mkSy: [0, 0, .1, -.25, .22, -.55, .32, -.4, .55, 0], mkSp: [0, 0, .22, -.15, .55, 0], mkOy: [0, 0, .1, .03, .22, .05, .4, 0],
  mkArm: [0, -.15, 1.36, .28, .22, -.38, .95, -.3, .4, -.3, 1.05, -.15, .55, -.15, 1.36, .28],
  upR: [0, -.15, 1.36, .28, .13, -.2, 1.0, .2, .24, -.06, 1.7, .34, .34, -.04, 1.92, .22, .6, -.15, 1.36, .28],
  upRp: [0, -.6, -1, -.3, .13, -.4, -1, -.2, .24, -.1, -1, .7, .34, -.3, -.2, 1, .6, -.6, -1, -.3],
  upOy: [0, 0, .13, -.15, .24, .04, .34, .1, .6, 0], upSy: [0, 0, .13, -.4, .24, .3, .34, .45, .6, 0],
  upSr: [0, 0, .13, .2, .24, -.05, .6, 0], upSp: [0, 0, .13, .15, .24, -.2, .34, -.25, .6, 0],
  akR: [0, -.1, .55, .2, .12, -.06, .15, .85, .3, -.06, .15, .85, .5, -.12, .5, .2], akRx: [0, 0, .12, -.35, .3, -.35, .5, -.12],
  luL: [0, .14, .09, .14, .12, .16, .09, .55, .5, .16, .09, .45], luR: [0, -.15, .09, -.16, .12, -.18, .09, -.5, .5, -.18, .09, -.4],
  luOy: [0, 0, .12, -.2, .35, -.18, .5, -.1], luRx: [0, 0, .12, .28, .5, .12], luSy: [0, 0, .12, .35, .5, .15],
  luH: [0, -.2, 1.15, .05, .12, -.04, 1.22, .78, .3, -.04, 1.22, .76, .5, -.15, 1.36, .28],
  ppL: [0, .17, 1.4, .34, .1, .2, 1.05, -.05, .2, .1, 1.27, .62, .4, .1, 1.27, .6, .6, .17, 1.4, .34],
  ppR: [0, -.15, 1.36, .28, .1, -.2, 1.05, -.05, .2, -.1, 1.17, .62, .4, -.1, 1.17, .6, .6, -.15, 1.36, .28],
  ppOy: [0, 0, .1, -.12, .2, -.16, .6, -.08], ppOpen: [0, 0, .1, 1, .5, 1, .6, .2], ppSp: [0, 0, .1, -.1, .2, .2, .6, 0],
  grL: [0, .17, 1.4, .34, .18, .17, 1.35, .62, .35, .17, 1.35, .6], grR: [0, -.15, 1.36, .28, .18, -.17, 1.35, .62, .35, -.17, 1.35, .6],
  grRx: [0, 0, .18, .15, .35, .1],
  buOy: [0, 0, .2, -.13, .3, 0, .6, 0, .8, 0], buSp: [0, 0, .2, .35, .3, -.25, .6, -.2, .8, 0], buHp: [0, 0, .2, .3, .3, -.25, .6, -.2, .8, 0],
  buL: [0, .12, 1.2, .2, .2, -.05, 1.1, .26, .3, .55, 1.12, .05, .6, .58, 1.15, .05, .8, .3, 1.0, .05],
  buW: [0, 1, .6, 1, .8, 0],
  faR: [0, -.15, 1.36, .28, .1, .38, 1.5, .2, .16, 0, 1.42, .65, .3, -.7, 1.35, .25, .5, -.15, 1.36, .28], faSy: [0, 0, .1, .5, .16, 0, .3, -.5, .5, 0],
  whR: [0, -.15, 1.36, .28, .12, -.3, 1.85, -.2, .2, -.05, 1.35, .6, .35, .25, .95, .35, .55, -.15, 1.36, .28],
  whSp: [0, 0, .12, -.2, .2, .1, .35, .3, .55, 0], whSy: [0, 0, .12, -.4, .2, .1, .35, .3, .55, 0],
  slOy: [0, 0, .2, -.2, .45, -.05, .6, 0], slSp: [0, 0, .2, .3, .6, 0], huSy: [0, 0, .15, -.4, .25, .35, .6, 0],
  // the danda, two-handed: right hand path, the staff's direction, torso twist and the step in. Rest = a ready guard.
  sRh: [0, -.24, 1.1, .25, .1, -.32, 1.5, .02, .2, -.08, 1.27, .8, .32, .2, 1.08, .55, .55, -.2, 1.15, .35],
  sRg: [0, 0, .9, .4, .1, -.3, .8, -.5, .2, .06, -.04, 1, .32, .75, -.3, .6, .55, .15, .6, .8],
  sRsy: [0, 0, .1, -.45, .2, .1, .32, .35, .55, 0],
  sLh: [0, -.2, 1.15, .35, .09, .18, 1.45, .1, .18, -.04, 1.27, .8, .3, -.3, 1.05, .5, .55, -.2, 1.15, .35],
  sLg: [0, .15, .6, .8, .09, .35, .75, -.5, .18, -.06, -.04, 1, .3, -.8, -.3, .5, .55, .15, .6, .8],
  sLsy: [0, 0, .09, .4, .18, -.1, .3, -.35, .55, 0],
  // the step in: a long lunge onto the front foot at the blow, so the 1.1 m of staff past the fist reaches about 2.6 m
  sOz: [0, 0, .1, -.05, .19, .68, .27, .66, .45, .2, .65, 0],
  ssH: [0, -.22, 1.15, .35, .12, -.12, 1.75, .15, .26, -.06, 1.27, .8, .45, .22, 1.12, .5, .7, -.2, 1.15, .35],
  ssSy: [0, 0, .12, .35, .26, -.05, .45, -.4, .7, 0],
  noL: [0, .2, 1.0, .2, .15, .42, 1.72, -.15, .3, .12, 1.48, .72, .45, .06, 1.3, .6, .7, .17, 1.4, .34],
  noSy: [0, 0, .15, -.45, .3, .25, .7, 0], noOpen: [0, 0, .28, 0, .32, 1, .7, .3],
  boR: [0, -.05, 1.42, .55, .12, -.05, 1.45, .5, .3, -.14, 1.5, .04, .38, -.24, 1.45, -.06, .65, -.15, 1.36, .28],
  boSy: [0, 0, .12, .55, .45, .55, .65, 0], boOpen: [0, 0, .3, 0, .34, .9, .65, .2],
  blOy: [0, 0, .06, -.12, .18, .05, .35, 0], blW: [0, 1, .25, 1, .35, 0],
};
// flight posture of each deva: tilt (how far the body lies along the flight path), arms, legs, and how it hovers
const FLY = {
  fire: { tilt: .95, arms: [.28, .82, -.32, -.2, .3, 1], legs: [.08, .09, -.05], hov: { arms: [.36, .95, .06], legs: [.1, .26, .1, -.1, .07, -.06] } },
  wind: { tilt: .9, arms: [.78, 1.45, -.06, 0, -1, -.3], legs: [.12, .09, -.1], open: 1, hov: { arms: [.42, 1.15, .14], legs: [-.06, .45, .22, .06, .42, .24], lotus: 1 } },
  water: { tilt: .28, arms: [.45, 1.3, .35, 0, -1, -.3], armR: [-.45, 1.25, -.3], legs: [.08, .09, .12], stagger: 1, oy: -.06, open: 1, hov: { arms: [.45, 1.2, .15], legs: [.08, .09, .1, -.08, .09, -.1] } },
  earth: { tilt: .15, arms: [.5, 1.15, .1, 0, -1, -.3], legs: [.28, .09, .05], oy: -.12, hov: { arms: [.5, 1.15, .1], legs: [.28, .09, .05, -.28, .09, -.05] } },
  storm: { tilt: .3, arms: [.45, 1.12, .12, 0, -1, -.3], armR: [-.3, 1.2, .3], legs: [.16, .09, .06], oy: -.06, hov: { arms: [.45, 1.12, .15], legs: [.16, .09, .06, -.16, .09, -.06] } },   // stands on his cloud
  shade: { tilt: .4, arms: [.55, 1.05, -.08, 0, -1, -.3], armR: [-.32, 1.15, .25], legs: [.07, .2, -.1], hov: { arms: [.5, 1.05, .05], legs: [.07, .22, -.05, -.07, .2, -.1] } },   // drifts, feet trailing
};
// ---- round 4: choreographies. A spec holds keyframe tracks in the pose's own time: hands / feet lh rh lf rf
// [t, x, y, z, ...] (k = 1), their poles plh.. (same stride) or pole [[x, y, z] x4], scalars rx ry rz sp sy sr hp hy hyw
// open two [t, v, ...] or a constant, offsets ox oy oz (x k), piv, the prop's direction g [t, x, y, z, ...] (weight gw);
// f = the frame of each limb (default hands in the body frame, feet in the fighter frame); feet with no track stay planted
// in the stance (free: the clip has them); fx(P, t, c) adds what keys cannot (tremors, kicking legs, a flurry).
const POLE = [[.6, -1, -.3], [-.6, -1, -.3], [.25, 0, 1], [-.25, 0, 1]], LIMB = ['lh', 'rh', 'lf', 'rf'];
const SCAL = ['rx', 'ry', 'rz', 'hy', 'sp', 'sy', 'sr', 'hp', 'hyw', 'open', 'two'], OFFS = ['ox', 'oy', 'oz'];
const tv = (K, t) => typeof K === 'number' ? K : val(t, K);
function chor(P, t, c, S) {
  if (!S) return;
  const k = c.k, F = S.f || [1, 1, 0, 0];
  for (const n of SCAL) if (S[n] !== undefined) P[n] = tv(S[n], t);
  for (const n of OFFS) if (S[n] !== undefined) P[n] = tv(S[n], t) * k;
  if (S.piv !== undefined) P.piv = S.piv * k;
  for (let i = 0; i < 4; i++) {
    const K = S[LIMB[i]], pl = (S.pole && S.pole[i]) || POLE[i];
    if (K) {
      if (K.length === 3) lim(P, i, 1, K[0] * k, K[1] * k, K[2] * k, pl[0], pl[1], pl[2], F[i]); else limK(P, i, 1, K, t, k, pl[0], pl[1], pl[2], F[i]);
      const PK = S['p' + LIMB[i]]; if (PK) poleK(P, i, PK, t);
    } else if (i > 1 && !S.free) lim(P, i, 1, (i === 2 ? .14 : -.15) * k, .09 * k, (i === 2 ? .14 : -.16) * k, pl[0], 0, 1);
  }
  if (S.g) { if (S.g.length === 3) grip(P, S.gw ?? 1, S.g[0], S.g[1], S.g[2]); else gripK(P, S.gw ?? 1, S.g, t); }
  if (S.fx) S.fx(P, t, c);
}
// mirror a hand track across the body (x -> -x)
const mx = (K) => K.map((v, i) => i % 4 === 1 ? -v : v);
const win = (t, a, b, e = .1) => sm((t - a) / e) * (1 - sm((t - b) / e));   // 1 inside [a, b], eased in and out
const KNEEL = { lf: [.13, .12, -.4], rf: [-.13, .12, -.42] }, KP = [[.25, -.4, 1], [-.25, -.4, 1]];
// the kicking legs and prying hands of a fighter held up by the throat (same as `held`), weight w
const kicking = (P, c, w) => { const a = c.time * 9; P.l[2].y += .13 * Math.sin(a) * w * c.k; P.l[2].z += .12 * Math.sin(a + 1) * w * c.k; P.l[3].y -= .13 * Math.sin(a) * w * c.k; P.l[3].z -= .12 * Math.sin(a + 1) * w * c.k; P.sr += Math.sin(c.time * 6) * .08 * w; };
const tremor = (P, c, w, a = .012) => { for (const i of [0, 1]) { P.l[i].x += Math.sin(c.time * 37 + i) * a * w * c.k; P.l[i].y += Math.cos(c.time * 41 + i * 2) * a * w * c.k; } };
const CH = {
  // ---- combo blows (contact at H)
  breaker: { H: .2, sy: [0, 0, .12, .35, .2, -.55, .4, -.45, .6, 0], rx: [0, 0, .12, .05, .2, .28, .4, .2, .6, 0], oy: [0, 0, .12, -.14, .2, -.1, .45, -.06, .6, 0], oz: [0, 0, .12, -.05, .2, .45, .45, .4, .6, .2], hp: [0, 0, .2, .15, .6, 0],
    lh: [0, .17, 1.4, .34, .12, .12, 1.25, .12, .2, .04, 1.3, .4, .45, .06, 1.32, .35, .6, .17, 1.4, .34], plh: [0, .6, -1, -.3, .12, 1, -.2, -.3, .2, 1, 0, .6, .6, .6, -1, -.3],
    rh: [0, -.15, 1.36, .28, .2, -.12, 1.3, .22, .6, -.15, 1.36, .28],
    lf: [0, .14, .09, .14, .12, .14, .09, .14, .2, .16, .09, .62, .6, .16, .09, .4], rf: [0, -.15, .09, -.16, .2, -.15, .09, -.1, .6, -.15, .09, .05] },
  launcher: { H: .22, oy: [0, 0, .12, -.26, .22, .06, .35, .1, .65, 0], sp: [0, 0, .12, .25, .22, -.2, .35, -.25, .65, 0], sy: [0, 0, .12, -.45, .22, .35, .35, .4, .65, 0], oz: [0, 0, .12, .05, .22, .18, .65, 0], hp: [0, 0, .12, .2, .22, -.2, .65, 0],
    rh: [0, -.15, 1.36, .28, .12, -.15, .95, .35, .22, -.06, 1.75, .42, .35, -.04, 2.0, .3, .65, -.15, 1.36, .28], prh: [0, -.6, -1, -.3, .12, -.5, -1, -.2, .22, -.1, -1, .6, .35, -.3, -.2, 1, .65, -.6, -1, -.3],
    lh: [0, .17, 1.4, .34, .12, .2, 1.2, .3, .22, .3, 1.05, -.1, .65, .17, 1.4, .34],
    lf: [0, .14, .09, .14, .12, .16, .09, .22, .65, .14, .09, .14], rf: [0, -.15, .09, -.16, .12, -.17, .09, -.2, .65, -.15, .09, -.16] },
  smash1: { H: .2, oy: [0, 0, .1, -.12, .2, -.15, .55, 0], oz: [0, 0, .1, -.04, .2, .35, .55, .1], sp: [0, 0, .1, -.1, .2, .2, .55, 0], rx: [0, 0, .2, .15, .55, 0], open: [0, 0, .1, 1, .45, 1, .55, .2],
    lh: [0, .17, 1.4, .34, .1, .2, 1.15, 0, .2, .13, 1.25, .65, .38, .13, 1.25, .6, .55, .17, 1.4, .34], rh: [0, -.15, 1.36, .28, .1, -.2, 1.15, 0, .2, -.13, 1.25, .65, .38, -.13, 1.25, .6, .55, -.15, 1.36, .28],
    lf: [0, .14, .09, .14, .2, .16, .09, .5, .55, .15, .09, .3], rf: [0, -.15, .09, -.16, .2, -.15, .09, -.05, .55, -.15, .09, -.1] },
  smash2: { H: .28, sp: [0, 0, .14, -.3, .28, .35, .45, .3, .7, 0], hp: [0, 0, .14, -.2, .28, .25, .7, 0], oy: [0, 0, .14, .04, .28, -.12, .45, -.2, .7, 0], oz: [0, 0, .28, .3, .7, .1], rx: [0, 0, .14, -.1, .28, .2, .7, 0],
    lh: [0, .17, 1.4, .34, .14, .07, 2.0, .05, .28, .05, 1.35, .72, .45, .07, 1.05, .65, .7, .17, 1.4, .34], rh: [0, -.15, 1.36, .28, .14, -.07, 2.0, .05, .28, -.05, 1.35, .72, .45, -.07, 1.05, .65, .7, -.15, 1.36, .28],
    pole: [[1, -.4, -.4], [-1, -.4, -.4]], lf: [0, .14, .09, .14, .28, .16, .09, .48, .7, .15, .09, .3], rf: [0, -.15, .09, -.16, .28, -.15, .09, -.05, .7, -.15, .09, -.1] },
  flurry: { oy: -.08, rx: .08, lh: [.17, 1.36, .34], rh: [-.15, 1.34, .3],
    fx(P, t, c) { const a = c.time * 34, k = c.k, eL = Math.max(0, Math.sin(a)), eR = Math.max(0, Math.sin(a + Math.PI)); P.l[0].z += .36 * eL * k; P.l[0].x -= .12 * eL * k; P.l[1].z += .36 * eR * k; P.l[1].x += .1 * eR * k; P.sy = .22 * Math.sin(a); P.hyw = -P.sy * .6; } },
  airjab: { H: .1, f: [1, 1, 1, 1], rx: [0, 0, .1, .12, .4, .05], sy: [0, -.3, .1, .35, .4, 0], rh: [0, -.15, 1.36, .28, .1, -.05, 1.35, .68, .22, -.05, 1.35, .64, .4, -.15, 1.36, .28], lh: [.2, 1.32, .25],
    lf: [.13, .5, .12], rf: [-.13, .42, -.05], pole: [0, 0, [.2, .3, 1], [-.2, .3, 1]] },
  meteor: { H: .2, f: [1, 1, 1, 1], rx: [0, -.1, .2, .33, .55, .2], sp: [0, -.25, .2, .35, .55, .2], hp: [0, -.2, .2, .2, .55, .1],
    lh: [0, .06, 1.95, .1, .2, .05, 1.15, .72, .55, .07, 1.2, .5], rh: [0, -.06, 1.95, .1, .2, -.05, 1.15, .72, .55, -.07, 1.2, .5], pole: [[1, -.4, -.4], [-1, -.4, -.4], [.2, .3, 1], [-.2, .3, 1]],
    lf: [.13, .45, -.15], rf: [-.13, .5, -.1] },
  ramH: { H: .1, free: true, sy: -.6, rx: .12, hp: .15, sp: .12, lh: [.05, 1.3, .38], plh: [0, 1, -.2, .5, 1, 1, -.2, .5], rh: [-.12, 1.25, .25] },
  awaken: { oy: [0, 0, .35, -.2, .5, .05, .9, .02], sp: [0, 0, .35, .32, .5, -.35, .9, -.3], hp: [0, 0, .35, .35, .5, -.35, .9, -.3], open: [0, 0, .35, 0, .5, 1, .9, 1],
    lh: [0, .17, 1.4, .34, .35, .06, .95, .32, .5, .78, 1.8, .05, .9, .75, 1.75, .05], rh: [0, -.15, 1.36, .28, .35, -.06, .95, .32, .5, -.78, 1.8, .05, .9, -.75, 1.75, .05],
    plh: [0, .6, -1, -.3, .35, 1, -1, .2, .5, 1, -.4, -.6, .9, 1, -.4, -.6], prh: [0, -.6, -1, -.3, .35, -1, -1, .2, .5, -1, -.4, -.6, .9, -1, -.4, -.6],
    lf: [0, .14, .09, .14, .5, .26, .09, .06, .9, .26, .09, .06], rf: [0, -.15, .09, -.16, .5, -.26, .09, -.06, .9, -.26, .09, -.06],
    fx(P, t, c) { tremor(P, c, win(t, .12, .38, .06), .01); } },
  // ---- emotes (they hold their last pose; dhyana loops)
  em_pranam: { end: 2.2, lh: [0, .2, 1.0, .15, .5, .025, 1.3, .27, 3, .025, 1.3, .27], rh: [0, -.2, 1.0, .15, .5, -.025, 1.3, .27, 3, -.025, 1.3, .27], pole: [[1, -.7, -.3], [-1, -.7, -.3]], open: [0, 0, .4, 1, 3, 1],
    sp: [0, 0, .6, 0, 1.1, .32, 1.7, .32, 2.2, 0, 3, 0], hp: [0, 0, .6, 0, 1.1, .3, 1.7, .3, 2.2, 0, 3, 0], lf: [.09, .09, .02], rf: [-.09, .09, -.02] },
  em_dhyana: { f: [1, 1, 1, 1], sp: .05, hp: .12, open: .8, lh: [.3, .93, .36], rh: [-.3, .93, .36], lf: [-.1, .84, .32], rf: [.1, .82, .36], pole: [[.6, -1, -.3], [-.6, -1, -.3], [1.5, .4, 1], [-1.5, .4, 1]],
    fx(P, t, c) { P.oy = (.38 * sm(t / .8) + Math.sin(c.time * 1.6) * .03) * c.k; P.sp += Math.sin(c.time * .9) * .02; } },
  em_shankha: { end: 3, rh: [0, -.2, 1.0, .15, .5, -.05, 1.55, .22, 2.4, -.05, 1.55, .22, 3, -.2, 1.05, .15], lh: [0, .2, 1.0, .15, .5, .08, 1.45, .22, 2.4, .08, 1.45, .22, 3, .2, 1.0, .15], prh: [0, -.6, -1, -.3, .5, -1, -.5, -.1, 3, -.6, -1, -.3],
    sp: [0, 0, .5, -.1, .8, -.2, 2.4, -.25, 3, 0], hp: [0, 0, .5, -.15, .8, -.25, 2.4, -.25, 3, 0], open: .4 },
};
// the six signature enders (ROUND4.md section 2), the Hel contact moment of each in its keys
CH.sig = {
  // Agneya Burst: coiled low, then a leaping flame uppercut
  fire: { oy: [0, 0, .18, -.3, .3, .22, .45, .18, .7, 0, .9, 0], sp: [0, 0, .18, .3, .3, -.25, .5, -.25, .9, 0], sy: [0, 0, .18, -.5, .3, .4, .5, .4, .9, 0], hp: [0, 0, .18, .15, .3, -.3, .6, -.2, .9, 0], oz: [0, 0, .3, .2, .9, 0],
    rh: [0, -.15, 1.36, .28, .18, -.2, .95, .15, .3, -.05, 1.85, .45, .45, -.03, 2.0, .3, .9, -.15, 1.36, .28], prh: [0, -.6, -1, -.3, .18, -.4, -1, -.2, .3, -.1, -1, .6, .45, -.3, -.2, 1, .9, -.6, -1, -.3],
    lh: [0, .17, 1.4, .34, .18, .2, 1.25, .3, .3, .35, .95, -.15, .9, .17, 1.4, .34],
    lf: [0, .14, .09, .14, .18, .18, .09, .25, .3, .16, .32, .3, .5, .16, .3, .3, .7, .14, .09, .14], rf: [0, -.15, .09, -.16, .18, -.17, .09, -.25, .3, -.15, .3, -.05, .7, -.15, .09, -.16] },
  // Tidal Crash: one great sweep of both open arms from low on the right, across, out to the front and left
  water: { open: 1, sy: [0, 0, .15, -.55, .3, .1, .45, .55, .9, 0], oy: [0, 0, .15, -.15, .3, -.1, .9, 0], oz: [0, 0, .3, .3, .9, 0], rx: [0, 0, .3, .12, .9, 0],
    rh: [0, -.15, 1.36, .28, .15, -.65, 1.0, .05, .3, -.05, 1.35, .72, .45, .45, 1.55, .45, .9, -.15, 1.36, .28], lh: [0, .17, 1.4, .34, .15, -.2, 1.1, .35, .3, .3, 1.3, .6, .45, .7, 1.45, .2, .9, .17, 1.4, .34],
    lf: [0, .14, .09, .14, .3, .18, .09, .5, .9, .14, .09, .14] },
  // Mountain Fall: the boulder lifted high in both hands, then brought down
  earth: { open: [0, 0, .2, 1, .8, 1, 1, .2], sp: [0, 0, .25, -.3, .45, .35, .7, .3, 1, 0], hp: [0, 0, .25, -.25, .45, .2, 1, 0], oy: [0, 0, .1, -.1, .25, .05, .45, -.18, .7, -.3, 1, 0], oz: [0, 0, .45, .25, 1, 0],
    lh: [0, .17, 1.4, .34, .25, .22, 2.05, .05, .45, .22, 1.45, .75, .7, .22, 1.0, .7, 1, .17, 1.4, .34], rh: [0, -.15, 1.36, .28, .25, -.22, 2.05, .05, .45, -.22, 1.45, .75, .7, -.22, 1.0, .7, 1, -.15, 1.36, .28],
    pole: [[1, -.4, -.1], [-1, -.4, -.1]], lf: [0, .14, .09, .14, .25, .24, .09, .2, .45, .26, .09, .45, 1, .14, .09, .14], rf: [0, -.15, .09, -.16, .25, -.24, .09, -.15, .45, -.25, .09, -.05, 1, -.15, .09, -.16] },
  // Hundred Palms: six palms in 0.6 s, then a rising palm that lifts the cyclone
  wind: { open: 1, oy: -.1, oz: [0, 0, .1, .15, .65, .2, 1, 0], lf: [0, .14, .09, .14, .1, .16, .09, .3, 1, .14, .09, .14],
    rh: [0, -.15, 1.3, .3, .65, -.15, 1.3, .3, .78, -.1, .95, .6, .88, -.05, 1.95, .45, 1, -.15, 1.36, .28], lh: [0, .17, 1.3, .3, .65, .17, 1.3, .3, .8, .3, 1.1, .1, 1, .17, 1.4, .34],
    fx(P, t, c) { if (t > .65) { P.sp = -.15 * win(t, .8, .95); return; } const n = Math.max(0, Math.floor((t - .05) / .1)), u = (t - .05) / .1 - n, e = t < .05 ? 0 : Math.sin(Math.min(1, u) * Math.PI), h = n & 1 ? 0 : 1, k = c.k;
      P.l[h].z += .38 * e * k; P.l[h].x += (h ? .12 : -.12) * e * k; P.l[h].y += .05 * e * k; P.sy = (h ? .3 : -.3) * e; P.hyw = -P.sy * .5; } },
  // Vajra Verdict: the vajra raised overhead, then the overhead blow
  storm: { rh: [0, -.15, 1.36, .28, .25, -.1, 2.05, 0, .42, -.05, 1.42, .74, .65, -.05, 1.15, .68, 1, -.15, 1.36, .28], g: [0, 0, 1, .3, .25, 0, 1, -.4, .42, 0, -.3, 1, .65, 0, -.4, 1, 1, 0, .75, .65],
    lh: [0, .17, 1.4, .34, .25, .35, 1.6, .2, .42, .3, 1.05, -.05, 1, .17, 1.4, .34], sp: [0, 0, .25, -.3, .42, .35, .65, .3, 1, 0], hp: [0, 0, .25, -.3, .42, .15, 1, 0],
    oy: [0, 0, .25, .03, .42, -.2, .7, -.18, 1, 0], oz: [0, 0, .42, .3, 1, 0], sy: [0, 0, .25, -.2, .42, .25, 1, 0], lf: [0, .14, .09, .14, .42, .18, .09, .5, 1, .14, .09, .14] },
  // Sentence: a low sweep of the danda (.25), raised overhead, brought straight down (.6)
  shade: { two: .9, rh: [0, -.2, 1.15, .35, .12, -.32, 1.3, 0, .25, -.08, 1.15, .75, .42, -.1, 1.95, .15, .6, -.05, 1.25, .78, .8, -.05, 1.2, .72, 1.1, -.2, 1.15, .35],
    g: [0, .15, .6, .8, .12, -.5, .5, -.4, .25, .3, -.1, 1, .42, 0, 1, -.3, .6, 0, -.25, 1, .8, 0, -.3, 1, 1.1, .15, .6, .8],
    sy: [0, 0, .12, -.5, .25, .35, .42, 0, 1.1, 0], sp: [0, 0, .42, -.2, .6, .3, .8, .25, 1.1, 0], oz: [0, 0, .25, .35, .42, .2, .6, .5, .85, .45, 1.1, 0], oy: [0, 0, .25, -.1, .42, 0, .6, -.15, 1.1, 0],
    lf: [0, .14, .09, .14, .25, .16, .09, .5, .42, .16, .09, .4, .6, .17, .09, .68, 1.1, .14, .09, .14], rf: [0, -.15, .09, -.16, .6, -.15, .09, .05, 1.1, -.15, .09, -.16] },
};
// the airjab's second blow, the other hand
CH.airjab2 = { ...CH.airjab, sy: [0, .3, .1, -.35, .4, 0], lh: [0, .17, 1.4, .34, .1, .05, 1.37, .68, .22, .05, 1.37, .64, .4, .17, 1.4, .34], rh: [-.2, 1.3, .22] };
// The finishers (ROUND4.md section 4): the victim stands 1.25 m in front of the attacker, facing him, on level ground. The
// attacker's hands are keyed in his own frame (f 0: they reach the victim where the story says); the victim's hands in
// his body's frame (they go with him when lifted or falling), his feet in his own frame (kneeling = KNEEL, oy -0.47).
// Beats (seconds): see each entry; finisher.hit (the knock-out) belongs at the marked moment.
const FA = [0, 0, 0, 0], FV = [1, 1, 0, 0];
CH.finA = {
  // Agni Pariksha 3.0: seizes the throat (.33), lifts (.7), calls the pillar of flame with the left hand (1.0-1.9), lets go (2.0) [hit 2.2]
  fire: { beat: [2.2, 3], f: FA, oz: [0, 0, .3, .4, 1.95, .4, 2.4, .15, 3, .1], oy: [0, 0, .3, -.06, .7, 0, 3, 0], sp: [0, 0, .3, .12, .7, -.12, 1.9, -.15, 2.3, 0, 3, -.05], sy: [0, 0, .2, -.3, .35, .25, 1.9, .2, 2.3, 0, 3, 0], hp: [0, 0, .3, 0, .7, -.12, 1.9, -.1, 2.4, .1, 3, .05],
    rh: [0, -.15, 1.36, .28, .15, -.25, 1.3, .05, .33, -.03, 1.45, .88, .7, -.03, 1.74, .74, 1.9, -.03, 1.76, .74, 2.05, -.1, 1.66, .65, 2.4, -.22, 1.1, .3, 3, -.25, 1.0, .1],
    prh: [0, -.6, -1, -.3, .33, -.8, -1, 0, .7, -1, -.6, 0, 1.9, -1, -.6, 0, 2.4, -.6, -1, -.3],
    lh: [0, .17, 1.4, .34, .33, .25, 1.15, .2, .7, .25, 1.2, .25, 1.0, .35, 1.9, .5, 1.9, .35, 1.95, .5, 2.4, .22, 1.05, .15, 3, .25, 1.0, .1],
    open: [0, 0, .2, 1, .33, .4, 1.9, .5, 2.0, 1, 2.6, .4], lf: [0, .14, .09, .14, .3, .16, .09, .6, 2.4, .16, .09, .4, 3, .15, .09, .3], rf: [0, -.15, .09, -.16, .3, -.15, .09, .05, 3, -.14, .09, 0] },
  // Varuna Pasha 3.2: casts the noose of water (.45), raises the foe into the sphere (.5-1.4), holds it as it freezes (1.4-1.9), closes the fist (2.05) [hit 2.1]
  water: { beat: [2.1, 3.2], f: FA, rh: [0, -.15, 1.36, .28, .25, -.3, 1.75, 0, .45, -.05, 1.45, .7, 1.4, -.25, 1.95, .45, 1.9, -.25, 1.95, .45, 2.05, -.14, 1.4, .42, 2.5, -.2, 1.2, .3, 3.2, -.2, 1.05, .15],
    lh: [0, .17, 1.4, .34, .45, .25, 1.2, .2, 1.4, .25, 1.95, .45, 1.9, .25, 1.95, .45, 2.05, .25, 1.6, .4, 2.5, .2, 1.2, .25, 3.2, .2, 1.05, .15],
    open: [0, 0, .3, 1, 1.9, 1, 2.0, 0, 2.8, 0, 3.2, .3], sp: [0, 0, .45, .1, 1.4, -.2, 1.9, -.22, 2.05, .1, 2.5, 0, 3.2, 0], sy: [0, 0, .25, -.35, .45, .3, 1.4, 0, 3.2, 0], hp: [0, 0, 1.4, -.25, 1.9, -.25, 2.05, .05, 3.2, 0],
    oy: [0, 0, .45, -.05, 1.4, .02, 2.05, -.08, 2.5, 0, 3.2, 0], lf: [0, .14, .09, .14, .45, .16, .09, .3, 3.2, .16, .09, .3], fx(P, t, c) { tremor(P, c, win(t, 1.45, 1.9), .015); } },
  // Bhu Samadhi 3.0: palms down, she draws the foe into the opening ground (.35-1.6), sweeps the palms together (2.0) [hit 2.0]
  earth: { beat: [2.05, 3], f: FA, open: 1, lh: [0, .17, 1.4, .34, .35, .38, 1.05, .45, 1.6, .36, .85, .5, 1.85, .3, 1.4, .45, 2.0, .03, 1.35, .34, 3, .03, 1.33, .3], rh: [0, -.15, 1.36, .28, .35, -.38, 1.05, .45, 1.6, -.36, .85, .5, 1.85, -.3, 1.4, .45, 2.0, -.03, 1.35, .34, 3, -.03, 1.33, .3],
    pole: [[1, -.6, -.2], [-1, -.6, -.2]], sp: [0, 0, .35, .2, 1.6, .3, 1.85, .05, 2.0, 0, 2.3, .15, 3, .12], hp: [0, 0, .35, .2, 1.6, .3, 2.0, 0, 2.3, .3, 3, .25], oy: [0, 0, .35, -.08, 1.6, -.2, 2.0, -.05, 3, 0],
    lf: [0, .14, .09, .14, .3, .24, .09, .12, 3, .24, .09, .12], rf: [0, -.15, .09, -.16, .3, -.24, .09, -.1, 3, -.24, .09, -.1], fx(P, t, c) { tremor(P, c, win(t, .4, 1.6), .01); } },
  // Prana Hara 3.0: the open hand to the foe's face (.4), the breath drawn out (.4-1.6), the cyclone gathered (1.6-2.0), driven down (2.4) [hit 2.4]
  wind: { beat: [2.4, 3], f: FA, rh: [0, -.15, 1.36, .28, .4, -.05, 1.55, .62, 1.6, -.12, 1.6, .32, 1.8, -.3, 1.7, .5, 2.0, -.05, 1.95, .5, 2.4, -.05, 1.0, .72, 3, -.15, 1.1, .2],
    lh: [0, .17, 1.4, .34, .4, .3, 1.25, .05, 1.6, .25, 1.3, .2, 1.8, .35, 1.6, .55, 2.0, .2, 1.6, .4, 2.4, .3, 1.1, .2, 3, .2, 1.05, .1], open: [0, 0, .3, 1, .6, .6, 1.6, .5, 1.8, 1, 3, .6],
    sp: [0, 0, .4, .12, 1.6, -.18, 2.0, -.2, 2.4, .3, 3, 0], hp: [0, 0, .4, 0, 1.6, -.1, 2.4, .2, 3, 0], oy: [0, 0, 2.0, .04, 2.4, -.22, 3, 0], oz: [0, 0, .4, .32, 1.6, .3, 2.0, .05, 2.4, .12, 3, .05], sy: [0, 0, .4, .3, 1.6, -.1, 1.9, -.35, 2.4, .25, 3, 0],
    lf: [0, .14, .09, .14, .4, .16, .09, .35, 2.4, .16, .09, .5, 3, .15, .09, .3],
    fx(P, t, c) { const w = win(t, 1.6, 2.0, .08), a = c.time * 14; P.l[0].x += Math.cos(a) * .1 * w * c.k; P.l[0].y += Math.sin(a) * .1 * w * c.k; P.l[1].x += Math.cos(a + Math.PI) * .1 * w * c.k; P.l[1].y += Math.sin(a + Math.PI) * .1 * w * c.k; } },
  // Vajra Prahara 3.0: the butt of the vajra drops the foe (.3), raised to the sky (1.2-1.6), driven down into the chest (1.9) [hit 1.9]
  storm: { beat: [1.9, 3], f: FA, rh: [0, -.15, 1.36, .28, .15, -.12, 1.55, .45, .3, -.05, 1.3, .85, .5, -.1, 1.5, .5, 1.2, -.08, 2.05, .15, 1.6, -.08, 2.1, .2, 1.9, -.04, 1.02, 1.0, 2.4, -.04, 1.0, .98, 2.7, -.15, 1.4, .5, 3, -.25, 1.6, .3],
    g: [0, 0, .75, .65, .15, 0, .2, 1, .3, 0, -.5, 1, .5, 0, .5, .8, 1.2, 0, 1, -.1, 1.6, 0, 1, -.15, 1.9, 0, -.8, .6, 2.4, 0, -.8, .6, 2.7, 0, .6, .6, 3, 0, 1, .1],
    lh: [0, .17, 1.4, .34, .3, .25, 1.1, .1, 1.2, .4, 1.75, .3, 1.6, .4, 1.8, .3, 1.9, .4, 1.2, .35, 2.4, .4, 1.2, .35, 3, .25, 1.05, .1], open: [0, 0, 1.0, 0, 1.2, 1, 1.6, 1, 1.8, 0, 3, 0],
    sp: [0, 0, .3, .15, 1.2, -.25, 1.6, -.25, 1.9, .16, 2.4, .15, 2.8, 0, 3, -.1], hp: [0, 0, .3, .1, 1.2, -.35, 1.6, -.35, 1.9, .05, 2.4, .05, 3, -.1], oy: [0, 0, .3, -.05, 1.2, .04, 1.6, .04, 1.9, -.18, 2.4, -.18, 2.8, 0, 3, 0],
    oz: [0, 0, .3, .22, 1.2, .02, 1.6, .12, 1.9, .36, 2.4, .36, 2.8, .2, 3, .15], rx: [0, 0, 1.9, .06, 2.4, .06, 2.8, 0],
    lf: [0, .14, .09, .14, .3, .16, .09, .5, 1.9, .18, .09, .75, 2.8, .16, .09, .45, 3, .16, .09, .4], rf: [0, -.15, .09, -.16, 1.9, -.15, .09, 0, 3, -.15, .09, 0], fx(P, t, c) { tremor(P, c, win(t, 1.2, 1.6) + win(t, 1.95, 2.4), .012); } },
  // Yama Pasha 3.4: the noose whirled and cast (.4), the loop lands (.6), one sharp pull (1.05), the soul drawn along the rope into his palm (1.3-2.3), the palm closes (2.6), the danda strikes the ground (3.1) [hit 2.4]
  shade: { beat: [2.6, 3.4], f: FA, lh: [0, .2, 1.0, .2, .2, .42, 1.72, -.15, .4, .12, 1.48, .72, .6, .08, 1.4, .65, .9, .08, 1.4, .65, 1.05, .28, 1.35, .15, 1.3, .2, 1.3, .5, 2.3, .14, 1.32, .32, 2.6, .1, 1.3, .28, 3.4, .17, 1.3, .3],
    rh: [0, -.24, 1.08, .22, 2.8, -.26, 1.08, .24, 2.95, -.28, 1.3, .28, 3.1, -.27, 1.0, .26, 3.4, -.26, 1.05, .24], g: [.05, 1, .12], gw: .8, open: [0, 0, .28, 0, .4, 1, 1.05, .3, 1.3, 1, 2.3, 1, 2.6, 0, 3.4, 0],
    sy: [0, 0, .15, -.45, .4, .25, .9, .2, 1.05, -.25, 1.3, 0, 3.4, 0], hyw: [0, 0, .4, -.2, 1.3, 0, 3.4, 0], sp: [0, 0, 1.05, -.12, 1.3, 0, 2.3, -.05, 3.4, 0], hp: [0, 0, 1.3, .1, 2.6, .15, 3.4, .2],
    fx(P, t, c) { const lp = t < .2 ? Math.sin(c.time * 14) * .08 * sm(t / .08) : 0; P.l[0].x += lp * c.k; P.l[0].z += Math.cos(c.time * 14) * lp * c.k; tremor(P, c, win(t, 1.4, 2.3), .006); } },
};
CH.finV = {
  // by the throat: lifted, legs kicking (.7-1.9), the flame takes him (arched back), let go (1.95), lands and kneels (2.3), slumps
  fire: { beat: [2.2, 3], f: FV, oz: [0, 0, .3, .12, .7, .3, 1.9, .3, 2.2, .12, 3, -.12], oy: [0, 0, .3, .02, .7, .18, 1.9, .2, 2.08, 0, 2.3, -.47, 3, -.5], rx: [0, 0, .3, .1, .7, .04, 1.0, 0, 1.9, -.06, 2.1, .1, 2.3, .15, 2.7, .7, 3, .85],
    sp: [0, 0, .3, .1, 1.0, -.08, 1.9, -.14, 2.3, .2, 2.7, .35, 3, .35], hp: [0, 0, .3, -.3, 1.9, -.35, 2.3, .2, 3, .5], open: [0, 0, .3, .5, 1.9, .8, 2.3, .3, 3, .6],
    lh: [0, .2, 1.0, .15, .3, .09, 1.42, .2, 1.0, .09, 1.42, .2, 1.3, .45, 1.5, .05, 1.9, .5, 1.55, 0, 2.3, .28, 1.0, .2, 3, .3, .75, .4], rh: mx([0, .2, 1.0, .15, .3, .09, 1.42, .2, 1.0, .09, 1.42, .2, 1.3, .45, 1.5, .05, 1.9, .5, 1.55, 0, 2.3, .28, 1.0, .2, 3, .3, .75, .4]),
    lf: [0, .12, .09, .08, .3, .12, .09, .14, .7, .12, .42, .1, 1.9, .12, .45, .05, 2.08, .12, .09, .05, 2.3, .13, .12, -.37, 3, .13, .12, -.37], rf: [0, -.12, .09, -.08, .3, -.12, .09, 0, .7, -.12, .4, 0, 1.9, -.12, .43, 0, 2.08, -.12, .09, 0, 2.3, -.13, .12, -.39, 3, -.13, .12, -.39],
    pole: [0, 0, KP[0], KP[1]], fx(P, t, c) { kicking(P, c, win(t, .75, 1.0) * 1 + win(t, 1.0, 1.85) * .4); } },
  // the noose of water: hands to the throat, lifted into the sphere (to 1.4), frozen still, the shell shatters (2.1), drops, kneels, falls on his side
  water: { beat: [2.1, 3.2], f: FV, oy: [0, 0, .45, .02, .6, .08, 1.4, .7, 2.1, .7, 2.3, 0, 2.45, -.47, 3.2, -.5], rx: [0, 0, .45, -.1, 1.4, -.05, 2.1, -.05, 2.3, .1, 2.6, .2, 3.2, .25], rz: [0, 0, 2.45, 0, 2.7, .3, 3.2, .7],
    hp: [0, 0, .45, -.2, 1.4, -.25, 2.1, -.25, 2.45, .3, 3.2, .4], sp: [0, 0, .45, -.15, 1.4, -.1, 2.3, .2, 3.2, .3], open: [0, 0, .55, .4, .8, .2, 2.1, .2, 3.2, .6],
    lh: [0, .2, 1.0, .15, .45, .2, 1.1, .15, .55, .09, 1.42, .2, .8, .22, 1.0, 0, 2.1, .22, 1.0, 0, 2.45, .35, .9, .25, 3.2, .45, 1.0, .1], rh: mx([0, .2, 1.0, .15, .45, .2, 1.1, .15, .55, .09, 1.42, .2, .8, .22, 1.0, 0, 2.1, .22, 1.0, 0, 2.45, .35, .9, .25, 3.2, .45, 1.0, .1]),
    lf: [0, .12, .09, .08, .6, .12, .09, .08, 1.4, .08, .75, 0, 2.1, .08, .75, 0, 2.3, .12, .09, 0, 2.45, .13, .12, -.4, 3.2, .13, .12, -.42], rf: [0, -.12, .09, -.08, .6, -.12, .09, -.08, 1.4, -.08, .73, 0, 2.1, -.08, .73, 0, 2.3, -.12, .09, 0, 2.45, -.13, .12, -.42, 3.2, -.13, .12, -.44],
    pole: [0, 0, KP[0], KP[1]], fx(P, t, c) { kicking(P, c, win(t, .6, 1.2) * .5); } },
  // the ground opens: he stumbles, is drawn down to the chest reaching up (to 1.6), the slabs close (2.05), down out of sight
  earth: { beat: [2.05, 3], f: [1, 1, 1, 1], oy: [0, 0, .3, -.05, .5, -.25, 1.0, -.65, 1.6, -1.0, 1.95, -1.05, 2.05, -1.35, 3, -1.5], rx: [0, 0, .5, .15, 1.0, -.1, 1.6, -.15, 2.05, 0, 3, 0], sp: [0, 0, .5, .25, 1.0, -.2, 2.0, -.3, 3, -.3],
    hp: [0, 0, .5, .3, 1.0, -.3, 2.0, -.4, 3, -.4], open: [0, 0, .5, 1, 3, 1], lh: [0, .2, 1.0, .15, .5, .45, 1.25, .3, 1.0, .35, 1.85, .25, 1.6, .3, 2.0, .15, 2.0, .28, 2.05, .1, 3, .25, 2.0, .05],
    rh: mx([0, .2, 1.0, .15, .5, .45, 1.25, .3, 1.0, .35, 1.85, .25, 1.6, .3, 2.0, .15, 2.0, .28, 2.05, .1, 3, .25, 2.0, .05]), lf: [0, .12, .09, .08, .5, .15, .15, .2, 3, .12, .1, .05], rf: [0, -.12, .09, -.08, .5, -.15, .12, -.1, 3, -.12, .1, -.05],
    fx(P, t, c) { const w = win(t, .5, 2.0), a = c.time * 8; P.l[0].y += Math.sin(a) * .08 * w * c.k; P.l[1].y += Math.sin(a + 2) * .08 * w * c.k; P.l[0].x += Math.cos(a) * .05 * w * c.k; P.l[1].x -= Math.cos(a + 2) * .05 * w * c.k; } },
  // the breath drawn out: arched toward him, clutching the throat, kneels (1.6), the cyclone lifts him (2.2) and drives him down (2.45), face to the ground
  wind: { beat: [2.4, 3], f: FV, oz: [0, 0, .4, .15, 1.4, .18, 1.9, 0, 2.2, -.18, 3, -.12], oy: [0, 0, 1.0, -.05, 1.6, -.47, 1.9, -.47, 2.2, .55, 2.32, .55, 2.45, -.47, 3, -.5], rx: [0, 0, .4, -.1, 1.0, .1, 1.6, .15, 1.9, .1, 2.2, -.15, 2.45, .2, 2.7, .8, 3, 1.05],
    sp: [0, 0, .4, -.25, 1.0, .15, 1.6, .25, 2.2, -.2, 2.45, .25, 3, .35], hp: [0, 0, .4, -.35, 1.0, .1, 1.6, .25, 2.2, -.3, 2.45, .3, 3, .5], open: [0, 0, .4, 1, .7, .4, 1.9, .4, 2.2, 1, 3, .7],
    lh: [0, .2, 1.0, .15, .4, .35, 1.1, .1, .7, .07, 1.44, .17, 1.6, .07, 1.44, .17, 1.9, .3, .75, .4, 2.2, .55, 1.4, 0, 2.45, .3, .6, .4, 3, .3, .5, .5],
    rh: [0, -.2, 1.0, .15, .4, -.35, 1.1, .1, .65, -.07, 1.44, .17, 1.9, -.07, 1.44, .17, 2.2, -.55, 1.4, 0, 2.45, -.3, .65, .4, 3, -.3, .5, .5],
    lf: [0, .12, .09, .08, 1.0, .12, .09, .1, 1.6, .13, .12, -.3, 1.9, .13, .12, -.3, 2.2, .12, .6, -.1, 2.32, .12, .6, -.1, 2.45, .13, .12, -.3, 3, .13, .12, -.32],
    rf: [0, -.12, .09, -.08, 1.0, -.12, .09, -.02, 1.6, -.13, .12, -.32, 1.9, -.13, .12, -.32, 2.2, -.12, .58, -.1, 2.32, -.12, .58, -.1, 2.45, -.13, .12, -.32, 3, -.13, .12, -.34],
    pole: [0, 0, KP[0], KP[1]], fx(P, t, c) { P.rz += Math.sin(c.time * 5) * .06 * win(t, .5, 1.5); } },
  // struck by the vajra's butt (.3), on his knees (.6) looking up, the vajra through the chest (1.9), arched, falls back on his folded legs
  storm: { beat: [1.9, 3], f: FV, piv: .5, oz: [0, 0, .6, .2, 1.6, .2, 1.9, .3, 3, .3], oy: [0, 0, .3, -.05, .6, -.47, 3, -.5], rx: [0, 0, .3, -.12, .6, .15, 1.6, .05, 1.85, -.02, 1.95, -.2, 2.4, -.25, 3, -1.1], sp: [0, 0, .3, -.15, .6, .2, 1.6, -.1, 1.85, -.15, 1.95, -.35, 2.4, -.35, 3, -.2],
    hp: [0, 0, .3, -.2, .6, .2, 1.0, -.3, 1.6, -.35, 1.9, -.4, 3, -.3], open: [0, 0, .6, .5, 1.9, 1, 3, .7],
    lh: [0, .2, 1.0, .15, .6, .24, .95, .1, 1.6, .24, .95, .1, 1.9, .55, 1.25, -.1, 2.4, .6, 1.3, -.1, 3, .65, 1.35, -.15], rh: mx([0, .2, 1.0, .15, .6, .24, .95, .1, 1.6, .24, .95, .1, 1.9, .55, 1.25, -.1, 2.4, .6, 1.3, -.1, 3, .65, 1.35, -.15]),
    lf: [0, .12, .09, .08, .3, .12, .09, .08, .6, ...KNEEL.lf], rf: [0, -.12, .09, -.08, .3, -.12, .09, -.08, .6, ...KNEEL.rf], pole: [0, 0, KP[0], KP[1]], fx(P, t, c) { P.sp += Math.sin(c.time * 40) * .04 * win(t, 1.9, 2.4, .05); } },
  // the noose on the neck (.6), jerked forward (1.1) onto his knees (1.45), the soul drawn out of the chest (head back, 1.45-2.4), sinks down
  shade: { beat: [2.6, 3.4], f: FV, oz: [0, 0, .9, 0, 1.1, .2, 2.4, .2, 3.4, 0], oy: [0, 0, .9, 0, 1.2, -.2, 1.45, -.47, 2.4, -.47, 3.0, -.58, 3.4, -.62], rx: [0, 0, .6, -.05, .9, -.08, 1.1, .3, 1.45, .1, 2.4, -.05, 2.8, .45, 3.4, .62],
    sp: [0, 0, .6, -.1, 1.1, .2, 1.45, 0, 2.0, -.3, 2.4, -.32, 2.8, .3, 3.4, .35], hp: [0, 0, .6, -.15, 1.1, .25, 1.45, .1, 2.0, -.35, 2.4, -.35, 2.8, .4, 3.4, .5], open: [0, 0, .8, .4, 1.45, .8, 3.4, .8],
    lh: [0, .2, 1.0, .15, .6, .2, 1.05, .15, .8, .08, 1.42, .2, 1.1, .1, 1.4, .25, 1.45, .3, 1.0, .3, 2.0, .28, .85, -.15, 2.4, .28, .85, -.15, 3.4, .3, .75, .3],
    rh: mx([0, .2, 1.0, .15, .6, .2, 1.05, .15, .8, .08, 1.42, .2, 1.1, .1, 1.4, .25, 1.45, .3, 1.0, .3, 2.0, .28, .85, -.15, 2.4, .28, .85, -.15, 3.4, .3, .75, .3]),
    lf: [0, .12, .09, .08, 1.1, .12, .09, .2, 1.45, .13, .12, -.22, 3.4, .13, .12, -.22], rf: [0, -.12, .09, -.08, 1.1, -.12, .09, .12, 1.45, -.13, .12, -.24, 3.4, -.13, .12, -.24], pole: [0, 0, KP[0], KP[1]] },
};
// the signature emote (ROUND4.md section 5), one per deva
CH.em_sign = {
  // Yajna: kneels on the right knee, cupped hands before the havan fire, the offering lifted and given (1.9)
  fire: { end: 3.2, oy: [0, 0, .6, -.42, 3.2, -.42], lf: [0, .14, .09, .14, .6, .17, .09, .38], rf: [0, -.15, .09, -.16, .6, -.14, .12, -.42], pole: [0, 0, [.25, .3, 1], [-.1, -.6, 1]],
    lh: [0, .2, 1.0, .15, .7, .08, 1.05, .45, 1.5, .08, 1.05, .5, 1.9, .12, 1.45, .6, 2.3, .1, 1.2, .5, 3.2, .08, 1.1, .45], rh: mx([0, .2, 1.0, .15, .7, .08, 1.05, .45, 1.5, .08, 1.05, .5, 1.9, .12, 1.45, .6, 2.3, .1, 1.2, .5, 3.2, .08, 1.1, .45]),
    open: [0, 0, .6, .8, 1.9, 1, 3.2, .8], sp: [0, 0, .7, .15, 1.5, .2, 1.9, -.1, 3.2, .05], hp: [0, 0, .7, .25, 1.5, .3, 1.9, -.15, 3.2, .1] },
  // Makara: turns, the left hand guiding, watching his makara circle and leap
  water: { end: 3.2, sy: [0, 0, .6, -.5, 1.4, .1, 2.2, .55, 3.2, 0], hyw: [0, 0, .6, -.6, 1.4, .1, 2.2, .65, 3.2, 0], hp: [0, 0, 1.0, -.2, 2.0, -.25, 3.2, 0], open: 1,
    lh: [0, .2, 1.0, .15, .6, -.1, 1.5, .55, 1.4, .35, 1.65, .5, 2.2, .6, 1.5, .15, 3.2, .2, 1.05, .15], rh: [0, -.2, 1.0, .15, 3.2, -.25, 1.05, .1] },
  // Vasundhara: kneels and lays the right palm on the earth, the left hand at the heart
  earth: { end: 3.2, f: [0, 0, 0, 0], oy: [0, 0, .8, -.47, 3.2, -.47], lf: [0, .14, .09, .14, .8, ...KNEEL.lf], rf: [0, -.15, .09, -.16, .8, ...KNEEL.rf], pole: [[.6, -1, -.3], [-.6, -1, -.3], KP[0], KP[1]],
    rh: [0, -.2, 1.0, .15, .8, -.15, .8, .4, 1.3, -.14, .14, .36, 2.6, -.14, .14, .36, 3.2, -.14, .55, .3], lh: [0, .2, 1.0, .15, .8, .1, .85, .25, 3.2, .1, .85, .25],
    open: 1, sp: [0, 0, .8, .1, 1.3, .35, 2.6, .35, 3.2, .1], hp: [0, 0, 1.3, .3, 2.6, .3, 3.2, .1], rx: [0, 0, 1.3, .3, 2.6, .3, 3.2, 0] },
  // Pavana: lifts into a seated spin, two full turns, arms open like wings
  wind: { end: 3.2, f: [1, 1, 1, 1], oy: [0, 0, .6, .35, 2.6, .5, 3.2, .4], ry: [0, 0, .6, 0, 2.6, 4 * Math.PI, 3.2, 4 * Math.PI], open: 1, sp: .05,
    lh: [0, .2, 1.0, .15, .6, .55, 1.35, .2, 3.2, .55, 1.35, .2], rh: [0, -.2, 1.0, .15, .6, -.55, 1.35, .2, 3.2, -.55, 1.35, .2], lf: [-.1, .84, .32], rf: [.1, .82, .36], pole: [[0, -1, -.6], [0, -1, -.6], [1.5, .4, 1], [-1.5, .4, 1]] },
  // Indradhanush: the vajra raised to the sky in the right hand, the left fist on the hip, feet wide
  storm: { end: 3.2, rh: [0, -.15, 1.36, .28, .7, -.3, 2.02, .2, 3.2, -.3, 2.02, .2], g: [0, 0, .75, .65, .7, 0, 1, 0, 3.2, 0, 1, 0], lh: [0, .17, 1.4, .34, .7, .32, 1.05, .05, 3.2, .32, 1.05, .05], plh: [0, .6, -1, -.3, .7, 1, 0, -.4, 3.2, 1, 0, -.4],
    sp: [0, 0, .7, -.2, 1.2, -.26, 1.4, -.2, 3.2, -.2], hp: [0, 0, .7, -.3, 3.2, -.3], lf: [0, .14, .09, .14, .5, .25, .09, .15], rf: [0, -.15, .09, -.16, .5, -.25, .09, -.12] },
  // Dharma Tula: the left hand holds out the scales and weighs; the danda planted, struck on the ground at the verdict (2.7)
  shade: { end: 3.2, lh: [0, .2, 1.0, .15, .7, .22, 1.25, .45, 3.2, .22, 1.25, .45], open: [0, 0, .6, 1, 3.2, 1], rh: [0, -.24, 1.08, .22, .7, -.3, 1.15, .18, 2.4, -.3, 1.15, .18, 2.55, -.3, 1.35, .2, 2.7, -.3, 1.0, .18, 3.2, -.3, 1.05, .18],
    g: [0, 1, .05], hp: [0, 0, .7, .15, 3.2, .15], fx(P, t, c) { P.l[0].y += Math.sin(t * 4.4) * .05 * win(t, .9, 2.4, .2) * c.k; } },
};
// element order of s.fk (elements.js ELEMENTS)
const FK = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
export const CHOREO = CH;                            // exported for tools/test-anim.mjs
export const PROC = {                                // exported for tools/test-anim.mjs
  jabL(P, t, c) { const w = bell(t, .04, c.H, c.H + .14); lim(P, 0, w, .08 * c.k, 1.42 * c.k, .6 * c.k, .6, -1, -.2); },
  jabR(P, t, c) { const w = bell(t, .04, c.H, c.H + .14); lim(P, 1, w, -.05 * c.k, 1.42 * c.k, .62 * c.k, -.6, -1, -.2); },
  mkick(P, t, c) {
    const k = c.k; P.hy = val(t, K_.mkHy); P.sr = val(t, K_.mkSr); P.sy = val(t, K_.mkSy); P.sp = val(t, K_.mkSp); P.oy = val(t, K_.mkOy) * k;
    P.hyw = -(P.hy + P.sy) * .6;
    limK(P, 3, 1, K_.mkR, t, k); poleK(P, 3, K_.mkRp, t);
    lim(P, 2, 1, .1 * k, .09 * k, .05 * k, Math.sin(P.hy) + .3, 0, Math.cos(P.hy));   // the support foot stays planted, the hips pivot over it
    lim(P, 0, 1, .06 * k, 1.45 * k, .3 * k, .6, -1, -.3); limK(P, 1, 1, K_.mkArm, t, k, -.6, -1, -.2);
  },
  kfront(P, t, c) {
    const k = c.k; P.sp = val(t, K_.kfSp); P.hp = -P.sp * .5;
    limK(P, 3, 1, K_.kfR, t, k); poleK(P, 3, K_.kfRp, t);
    lim(P, 2, 1, .1 * k, .09 * k, .05 * k, .25, 0, 1); guardL(P, k); guardR(P, k);
  },
  ksweep(P, t, c) {      // a low wide sweep from a crouch, the trunk turning into it
    const k = c.k; P.oy = val(t, K_.ksOy) * k; P.sy = val(t, K_.ksSy);
    limK(P, 3, 1, K_.ksR, t, k, -.3, 0, 1); lim(P, 2, 1, .12 * k, .09 * k, .1 * k, .25, 0, 1); guardL(P, k); guardR(P, k);
  },
  kaxe(P, t, c) {      // the heel goes high, then comes straight down
    const k = c.k; P.sp = val(t, K_.kxSp); P.oy = val(t, K_.kxOy) * k; P.hp = -P.sp * .4;
    limK(P, 3, 1, K_.kxR, t, k); poleK(P, 3, K_.kfRp, t);
    lim(P, 2, 1, .1 * k, .09 * k, .05 * k, .25, 0, 1); lim(P, 0, 1, .3 * k, 1.5 * k, .1 * k, .6, -1, -.3); lim(P, 1, 1, -.3 * k, 1.35 * k, .1 * k, -.6, -1, -.3);
  },
  kside(P, t, c) {      // the hips turn side-on and the foot drives out
    const k = c.k; P.sy = val(t, K_.kdSy); P.sr = val(t, K_.kdSr); P.hyw = -P.sy * .6;
    limK(P, 3, 1, K_.kdR, t, k, -.5, 0, .6); lim(P, 2, 1, .1 * k, .09 * k, .05 * k, .25, 0, 1); guardL(P, k); guardR(P, k);
  },
  upper(P, t, c) {
    const k = c.k; P.oy = val(t, K_.upOy) * k; P.sy = val(t, K_.upSy); P.sr = val(t, K_.upSr); P.sp = val(t, K_.upSp); P.hp = -P.sp * .5;
    stance(P, k); guardL(P, k); limK(P, 1, 1, K_.upR, t, k); poleK(P, 1, K_.upRp, t);
  },
  airkick(P, t, c) {
    const k = c.k; P.rx = val(t, K_.akRx); P.sp = -.1; P.hp = .25;
    limK(P, 3, 1, K_.akR, t, k, 0, .6, 1); lim(P, 2, 1, .14 * k, .5 * k, -.15 * k, .1, .3, 1);
    lim(P, 0, 1, .45 * k, 1.6 * k, -.15 * k, 1, 0, -.5); lim(P, 1, 1, -.4 * k, 1.5 * k, -.1 * k, -1, 0, -.5);
  },
  lunge(P, t, c) {
    const k = c.k; P.oy = val(t, K_.luOy) * k; P.rx = val(t, K_.luRx); P.sy = val(t, K_.luSy); P.hp = -P.rx * .7;
    limK(P, 2, 1, K_.luL, t, k, .2, 0, 1); limK(P, 3, 1, K_.luR, t, k, -.2, 0, 1);
    limK(P, 1, 1, K_.luH, t, k, -.5, -1, -.3); lim(P, 0, 1, .2 * k, 1.0 * k, -.1 * k, .5, -.3, -1);
  },
  ppalm(P, t, c) {
    const k = c.k; P.oy = val(t, K_.ppOy) * k; P.open = val(t, K_.ppOpen); P.sp = val(t, K_.ppSp); P.rx = P.sp * .6; P.hp = -P.sp;
    lim(P, 2, 1, .18 * k, .09 * k, .3 * k, .3, 0, 1); lim(P, 3, 1, -.2 * k, .09 * k, -.25 * k, -.3, 0, 1);
    limK(P, 0, 1, K_.ppL, t, k, .7, -1, -.2); limK(P, 1, 1, K_.ppR, t, k, -.7, -1, -.2);
  },
  grab(P, t, c) { const k = c.k; P.open = 1; P.rx = val(t, K_.grRx); limK(P, 0, 1, K_.grL, t, k, .7, -1, -.2); limK(P, 1, 1, K_.grR, t, k, -.7, -1, -.2); },
  // the right hand raised, holding up the foe by the throat (the pair constraint hangs him from it); the left on his chest
  hold(P, t, c) { const k = c.k; P.open = .6; P.sp = -.15; P.hp = .1; P.sy = .3; lim(P, 0, 1, .22 * k, 1.25 * k, .35 * k, .8, -1, -.2); lim(P, 1, 1, -.04 * k, 1.72 * k, .72 * k, -.8, -1, -.2); },
  held(P, t, c) {                                     // lifted by the throat: legs kicking, hands prying at the holder's grip
    const k = c.k, a = c.time * 9, b = c.time * 7; P.rx = .18; P.hp = -.35; P.sp = -.2; P.sr = Math.sin(c.time * 6) * .1; P.open = .5;
    lim(P, 2, 1, .12 * k, (.3 + .08 * Math.sin(a)) * k, (-.04 + .12 * Math.sin(a + 1)) * k, 0, .2, 1, 1);      // the legs hang and kick, clear of the holder
    lim(P, 3, 1, -.12 * k, (.3 - .08 * Math.sin(a)) * k, (-.04 - .12 * Math.sin(a + 1)) * k, 0, .2, 1, 1);
    lim(P, 0, 1, .14 * k, 1.5 * k, (.4 + .05 * Math.sin(b)) * k, .8, -1, 0, 1); lim(P, 1, 1, -.14 * k, 1.48 * k, (.4 + .05 * Math.cos(b)) * k, -.8, -1, 0, 1);
  },
  thrown(P, t, c) {                                   // tumbling backwards, tucked, arms flung out, until the ground stops it
    const k = c.k; P.rx = c.tum; P.piv = 1.0 * k; P.sp = .3; P.hp = .3; P.open = .7;
    lim(P, 2, 1, .12 * k, .62 * k, .2 * k, .2, .4, 1, 1); lim(P, 3, 1, -.12 * k, .55 * k, .25 * k, -.2, .4, 1, 1);
    lim(P, 0, 1, .55 * k, 1.45 * k, .1 * k, 1, 0, -.3, 1); lim(P, 1, 1, -.5 * k, 1.5 * k, .05 * k, -1, 0, -.3, 1);
  },
  hurl(P, t) { P.sy = val(t, K_.huSy); },
  gslam(P, t, c) { P.oy = val(t, K_.slOy) * c.k; P.sp = val(t, K_.slSp); },
  fly(P, t, c) {
    const k = c.k, d = FLY[c.el] || FLY.fire, s = c.s, sp = Math.hypot(s.vx, s.vy || 0, s.vz);
    const f = Math.sin(c.facing), g = Math.cos(c.facing), fwd = s.vx * f + s.vz * g, side = s.vx * g - s.vz * f;
    const ramp = Math.min(1, sp / 5), th = Math.max(-.4, Math.min(1.9, Math.atan2(Math.max(0, fwd), (s.vy || 0) + 1)));
    // smoothed per model, so a snapshot's jumpy velocity or a sudden stop does not snap the body round
    // pitch and bank kept within TILT: the jet fliers may reach flyFast only at full forward speed
    const pMax = TILT.fly + (FAST_FLIERS[c.el] ? (TILT.flyFast - TILT.fly) * sm((fwd - 6) / 4) : 0);
    c.frx = damp(c.frx, clamp(d.tilt * th * ramp, -.2, pMax), 5, c.dt);
    c.frz = damp(c.frz, clamp(-d.tilt * .6 * Math.atan2(side, 6) * ramp - clamp(c.yr * .25, -.6, .6) * (.4 + d.tilt * .6), -TILT.bank, TILT.bank), 5, c.dt);
    P.rx = c.frx; P.rz = c.frz;
    P.piv = .95 * k; P.oy = (d.oy || 0) * k; P.hp = -P.rx * .55; P.open = d.open || 0;
    const A = d.arms, R = d.armR || [-A[0], A[1], A[2]];
    lim(P, 0, 1, A[0] * k, A[1] * k, A[2] * k, A[3] + .5, A[4], A[5], 1); lim(P, 1, 1, R[0] * k, R[1] * k, R[2] * k, -A[3] - .5, A[4], A[5], 1);
    const L = d.legs, st = d.stagger ? 1 : 0, kick = d.tilt > .5 ? Math.sin(c.time * 5) * .04 * ramp : 0;
    lim(P, 2, 1, L[0] * k, (L[1] + kick) * k, L[2] * k, .2, 0, 1, 1); lim(P, 3, 1, -L[0] * k, (L[1] - kick) * k, (st ? -L[2] : L[2]) * k, -.2, 0, 1, 1);
    if (c.el === 'earth') P.sp = .12;                 // braced on the slab, knees bent, weight forward
  },
  hover(P, t, c) {
    const k = c.k, d = (FLY[c.el] || FLY.fire), h = d.hov, A = h.arms, L = h.legs;
    P.oy = ((d.oy || 0) + Math.sin(c.time * 2.4) * .04) * k; P.open = d.open || (c.el === 'water' ? 1 : 0); P.rz = clamp(-c.yr * .2 * d.tilt, -TILT.bank, TILT.bank);
    lim(P, 0, 1, A[0] * k, A[1] * k, A[2] * k, .8, -1, -.2, 1); lim(P, 1, 1, -A[0] * k, A[1] * k, A[2] * k, -.8, -1, -.2, 1);
    const sw = Math.sin(c.time * 1.7) * .04, out = h.lotus ? 1.2 : .2;
    lim(P, 2, 1, L[0] * k, (L[1] + sw) * k, L[2] * k, out, .3, 1, 1); lim(P, 3, 1, L[3] * k, (L[4] - sw) * k, L[5] * k, -out, .3, 1, 1);
  },
  mantle(P, t, c) {                                   // hands planted on the ledge (pinned in the world), a knee comes up, the body rolls over
    const k = c.k, u = Math.min(1, t / .45), wh = 1 - sm((u - .7) / .3);
    P.rx = Math.sin(u * Math.PI) * TILT.body; P.sp = Math.sin(u * Math.PI) * .2;
    const p = c.pin; lim(P, 0, wh, p[0], p[1], p[2], .6, .2, -1, 2); lim(P, 1, wh, p[3], p[4], p[5], -.6, .2, -1, 2);
    const kn = Math.sin(Math.min(1, u * 1.25) * Math.PI);
    lim(P, 3, 1, -.13 * k, (.09 + .5 * kn) * k, (.1 + .25 * kn) * k, -.1, .3, 1); lim(P, 2, 1 - u, .12 * k, .15 * k, -.15 * k, .1, 0, 1);
  },
  dive(P, t, c) {                                     // the Phoenix comes down fists first, knees tucked
    const k = c.k; P.rx = TILT.body; P.piv = 1.0 * k; P.hp = -.45; P.open = 0;
    lim(P, 0, 1, .14 * k, .6 * k, .6 * k, .6, 0, -1); lim(P, 1, 1, -.14 * k, .6 * k, .6 * k, -.6, 0, -1);
    lim(P, 2, 1, .13 * k, .45 * k, -.35 * k, .2, -.2, 1, 1); lim(P, 3, 1, -.13 * k, .5 * k, -.3 * k, -.2, -.2, 1, 1);
  },
  whirl(P, t, c) {                                    // two full turns with a leg straight out; ends on a whole turn so nothing unwinds
    const k = c.k, u = Math.min(1, t / .5), up = Math.sin(u * Math.PI);
    P.ry = 4 * Math.PI * (u * .85 + sm(u) * .15); P.rz = -.3 * up; P.oy = .25 * up * k; P.piv = 1.0 * k;
    lim(P, 3, up, -.85 * k, .95 * k, .1 * k, 0, 1, .2, 1); lim(P, 2, 1, .12 * k, .2 * k, 0, .2, 0, 1, 1);
    lim(P, 0, 1, .62 * k, 1.45 * k, .05 * k, 0, -1, -1, 1); lim(P, 1, 1, -.62 * k, 1.45 * k, .05 * k, 0, -1, -1, 1);
  },
  buff(P, t, c) {                                     // gather (fists crossed low, head bowed) then burst open, chest up
    const k = c.k, w = val(t, K_.buW), sh = t > .3 && t < .6 ? Math.sin(c.time * 60) * .008 : 0;
    P.oy = val(t, K_.buOy) * k; P.sp = val(t, K_.buSp); P.hp = val(t, K_.buHp);
    limK(P, 0, w, K_.buL, t, k, .7, -1, -.3); kf(t, K_.buL, 3, _k); lim(P, 1, w, (-_k[0] + sh) * k, _k[1] * k, _k[2] * k, -.7, -1, -.3);
    lim(P, 2, w, .25 * k, .09 * k, .02 * k, .5, 0, 1); lim(P, 3, w, -.25 * k, .09 * k, -.02 * k, -.5, 0, 1);
  },
  fan(P, t, c) { const k = c.k; P.open = 1; P.sy = val(t, K_.faSy); guardL(P, k); limK(P, 1, 1, K_.faR, t, k, -.5, -1, -.3); },
  whip(P, t, c) { const k = c.k; P.open = .8; P.sp = val(t, K_.whSp); P.sy = val(t, K_.whSy); guardL(P, k); limK(P, 1, 1, K_.whR, t, k, -.6, -.4, -1); },
  // ---- round 3
  blink(P, t, c) {                                    // Lightning Step / Shadow Walk: a crouch, then gone (arms swept back)
    const k = c.k, w = val(t, K_.blW); P.oy = val(t, K_.blOy) * k; P.rx = .2 * bell(t, 0, .07, .3); P.hp = -P.rx;
    lim(P, 0, w, .3 * k, .95 * k, -.25 * k, .6, -.3, -1); lim(P, 1, w, -.3 * k, .95 * k, -.25 * k, -.6, -.3, -1); stance(P, k, w);
  },
  staffR(P, t, c) { staffBlow(P, t, c, K_.sRh, K_.sRg, K_.sRsy); },     // forehand: from high on his right down across the front
  staffL(P, t, c) { staffBlow(P, t, c, K_.sLh, K_.sLg, K_.sLsy); },     // backhand: from his left
  staffSpin(P, t, c) {                                // the staff twirled once overhead, then swept flat across the front
    const k = c.k, H = c.H || .26; P.sy = val(t, K_.ssSy); P.oz = val(t, K_.sOz) * k; P.hyw = -P.sy * .6; stance(P, k);
    limK(P, 1, 1, K_.ssH, t, k, -.6, -1, -.3); lunge(P); P.two = t < H * .8 ? 0 : sm((t - H * .8) / (H * .2)) * (1 - sm((t - .5) / .2)) * .9 + sm((t - .55) / .15) * .9;
    const a = t < H ? -2 * Math.PI * (1 - sm(t / H)) : Math.min(1.3, (t - H) * 5), up = t < H ? .3 : 0, back = sm((t - .45) / .25);
    grip(P, 1, Math.sin(a) * (1 - back) + .15 * back, up * (1 - back) + .6 * back - .04, Math.cos(a) * (1 - back) + .8 * back);
  },
  noose(P, t, c) {                                    // the pasha whirled up and cast forward with the left hand; the danda stays upright
    const k = c.k; P.sy = val(t, K_.noSy); P.hyw = -P.sy * .7; P.open = val(t, K_.noOpen); stance(P, k);
    const lp = t < .15 ? Math.sin(c.time * 14) * .08 * sm(t / .08) : 0;          // a circle over the head while it gathers
    limK(P, 0, 1, K_.noL, t, k, .6, -1, -.3); P.l[0].x += lp * k; P.l[0].z += Math.cos(c.time * 14) * lp * k;
    lim(P, 1, 1, -.24 * k, 1.08 * k, .22 * k, -.6, -1, -.3); grip(P, .8, .05, 1, .12);
  },
  bow(P, t, c) {                                      // Rainbow Bow: side-on, bow arm out, the string drawn to the cheek and loosed
    const k = c.k; P.sy = val(t, K_.boSy); P.hyw = -P.sy * .85; P.open = val(t, K_.boOpen); stance(P, k);
    lim(P, 0, 1, .06 * k, 1.45 * k, .66 * k, .8, -.4, -.3); limK(P, 1, 1, K_.boR, t, k, -1, 0, -.4);
  },
  drain(P, t, c) {                                    // Soul Drain: the left hand reaches toward the victim, fingers spread; the staff upright
    const k = c.k, tr = Math.sin(c.time * 31) * .006; P.open = 1; P.sp = -.08; P.hp = .06;
    lim(P, 0, 1, (.1 + tr) * k, 1.42 * k, (.68 + tr) * k, .8, -.6, -.2); lim(P, 1, 1, -.26 * k, 1.1 * k, .2 * k, -.6, -1, -.3); grip(P, .8, .05, 1, .1);
  },
  ride(P, t, c) {                                     // seated astride the mount: seat raised, knees out round its barrel, the danda couched
    // c.seat (s.seat): the seat's height above the feet in metres (Airavata's back is higher and broader than the buffalo's)
    const k = c.k, b = Math.sin(c.time * 11) * .025, up = c.seat > 0 ? c.seat / k - 1 : RIDE_SEAT, wide = .3 + clamp(up - RIDE_SEAT, 0, 1.5) * .12;
    P.oy = (up + b) * k; P.rx = .08; P.hp = -.08; P.piv = .95 * k;
    lim(P, 2, 1, wide * k, .62 * k, .12 * k, 1, -.2, .6, 1); lim(P, 3, 1, -wide * k, .62 * k, .12 * k, -1, -.2, .6, 1);
    lim(P, 0, 1, .16 * k, 1.22 * k, .48 * k, .6, -1, -.3, 1); lim(P, 1, 1, -.22 * k, 1.2 * k, .32 * k, -.6, -1, -.3, 1); grip(P, 1, 0, .3, 1);
  },
  // ---- round 4: the choreographies above
  sig(P, t, c) { chor(P, t, c, CH.sig[c.el] || CH.sig.fire); },
  // the finisher's keys are stretched so their knock-out beat lands on the game's finisher.hit and the end on .dur
  finA(P, t, c) { finChor(P, t, c, CH.finA, c.el); },
  finV(P, t, c) { finChor(P, t, c, CH.finV, FK[c.fk | 0] || 'fire'); },
  em_sign(P, t, c) { emChor(P, t, c, CH.em_sign[c.el] || CH.em_sign.fire, 'em_sign'); },
};
// ---- round 8c: the weapon swings. Hand paths [t, x, y, z] (x = his LEFT, so the right hand starts at negative x), the weapon's direction P.g (the blade or head leads: the mesh sweeps),
// the torso twist, the step in. Arcs are kept to what the two-bone IK reaches (hand 0.65 to 0.95 of the arm's length from the shoulder); the heavy ones win their size from the torso.
// the bow (draw 0 at the string by the bow, 1 at the anchor by the cheek): the bow arm straight out at the target (the bow is in his right fist, so he draws
// with the left, to the left cheek), the torso turning side-on as he pulls; held past full draw the arms tremble more each second
function bowPose(P, c, d, over) {
  const k = c.k, tr = Math.sin(c.time * 27) * Math.min(.014, .002 + over * .007) * (d > .95 ? 1 : 0), tr2 = Math.cos(c.time * 19) * Math.min(.01, over * .005);
  P.sy = -.15 - .35 * d; P.hyw = -P.sy * .85; P.sp = -.04 * d;
  lim(P, 1, 1, (-.12 + tr2) * k, (1.45 + tr) * k, .66 * k, -.6, -.4, -.3); grip(P, 1, 0, 1, .12);
  lim(P, 0, 1, (-.06 + .12 * d + tr) * k, (1.44 + .08 * d) * k, (.56 - .46 * d) * k, .6, -1, -.3);
}
const WK = {
  rise: { h: [0, -.22, 1.15, .35, .1, -.3, .8, .25, .2, -.06, 1.35, .8, .34, .1, 1.85, .5, .6, -.22, 1.15, .35],
    g: [0, 0, .9, .4, .1, -.35, -.7, -.35, .2, 0, .45, .9, .34, .25, 1, -.1, .6, 0, .9, .4], sy: [0, 0, .1, .4, .2, -.15, .34, -.3, .6, 0], sp: [0, 0, .1, -.12, .22, .1, .6, 0] },
  smash: { h: [0, -.22, 1.1, .3, .13, -.12, 2.0, -.15, .24, -.08, 1.1, .85, .38, -.08, .85, .8, .7, -.22, 1.1, .3],
    g: [0, 0, .9, .4, .13, 0, .95, -.45, .24, 0, -.35, .95, .38, 0, -.85, .55, .7, 0, .9, .4], sy: [0, 0, .13, -.15, .24, .08, .7, 0], sp: [0, 0, .13, -.14, .24, .34, .42, .22, .7, 0] },
  side: { h: [0, -.22, 1.1, .3, .14, -.55, 1.35, -.15, .26, 0, 1.3, .85, .44, .45, 1.25, .5, .75, -.22, 1.1, .3],
    g: [0, 0, .9, .4, .14, -.95, .15, -.3, .26, .2, .05, 1, .44, .95, .1, .3, .75, 0, .9, .4], sy: [0, 0, .14, -.6, .26, .45, .44, .5, .75, 0], sp: [0, 0, .14, -.05, .26, .15, .75, 0] },
  thrust: { h: [0, -.24, 1.1, .3, .1, -.3, 1.15, -.05, .18, -.14, 1.3, .95, .32, -.14, 1.3, .9, .6, -.24, 1.1, .3],
    g: [0, 0, .9, .4, .1, .05, .25, .95, .18, 0, .1, 1, .32, 0, .1, 1, .6, 0, .9, .4], sy: [0, 0, .1, -.3, .18, .2, .32, .15, .6, 0] },
  thrust2: { h: [0, -.24, 1.1, .3, .11, -.32, 1.3, -.05, .2, -.1, 1.55, .95, .34, -.1, 1.5, .9, .65, -.24, 1.1, .3],
    g: [0, 0, .9, .4, .11, .05, .5, .85, .2, 0, .4, .92, .34, 0, .35, .93, .65, 0, .9, .4], sy: [0, 0, .11, -.35, .2, .25, .34, .2, .65, 0] },
  whip: { h: [0, -.24, 1.1, .3, .14, -.3, 1.95, -.05, .28, -.12, 1.4, .9, .42, -.06, 1.0, .8, .7, -.24, 1.1, .3],
    g: [0, 0, .9, .4, .14, .05, 1, -.3, .28, 0, .15, 1, .42, 0, -.7, .7, .7, 0, .9, .4], sy: [0, 0, .14, -.4, .28, .3, .7, 0] },
  draw: { l: [0, .17, 1.4, .34, .14, .05, 1.45, .5, .3, 0, 1.5, .12, .36, .1, 1.45, .55, .65, .17, 1.4, .34], sy: [0, 0, .12, -.5, .45, -.5, .65, 0] },
  oz: [0, 0, .1, -.04, .19, .42, .3, .4, .5, .1, .7, 0],
};
function wSwing(P, t, c, h, g, sy, sp, oz) {
  const k = c.k; P.sy = val(t, sy); P.hyw = -P.sy * .6; if (sp) P.sp = val(t, sp); P.oz = val(t, oz || WK.oz) * k;
  stance(P, k); limK(P, 1, 1, h, t, k, -.6, -1, -.3); gripK(P, 1, g, t); lunge(P);
  if (c.two > .01) P.two = c.two; else guardL(P, k);      // a long weapon: the left hand joins on the shaft; else the fist stays up
}
Object.assign(PROC, {
  w_slashR(P, t, c) { wSwing(P, t, c, K_.sRh, K_.sRg, K_.sRsy, null, K_.sOz); },
  w_slashL(P, t, c) { wSwing(P, t, c, K_.sLh, K_.sLg, K_.sLsy, null, K_.sOz); },
  w_rise(P, t, c) { const W = WK.rise; wSwing(P, t, c, W.h, W.g, W.sy, W.sp); },
  w_smash(P, t, c) { const W = WK.smash; wSwing(P, t, c, W.h, W.g, W.sy, W.sp); },
  w_side(P, t, c) { const W = WK.side; wSwing(P, t, c, W.h, W.g, W.sy, W.sp); },
  w_thrust(P, t, c) { const W = WK.thrust; wSwing(P, t, c, W.h, W.g, W.sy, null); },
  w_thrust2(P, t, c) { const W = WK.thrust2; wSwing(P, t, c, W.h, W.g, W.sy, null); },
  w_whip(P, t, c) { const W = WK.whip; wSwing(P, t, c, W.h, W.g, W.sy, null); },
  w_spin(P, t, c) {                                   // the weapon whirled once round him (the blade out level), coming in from the right to the front at H
    const k = c.k, H = c.H || .3, r = .5, ph = t < H ? -2 * Math.PI * (1 - sm(t / H)) : Math.min(1.1, (t - H) * 4), sw = Math.sin(ph), cs = Math.cos(ph);
    P.sy = ph * .3; P.hyw = -P.sy * .6; P.oz = val(t, WK.oz) * k * .6; stance(P, k);
    lim(P, 1, 1, (-.15 + r * sw) * k, 1.25 * k, (.3 + r * cs * .9) * k, -.6, -1, -.3); lunge(P); grip(P, 1, sw, .12, cs);
    if (c.two > .01) P.two = c.two * .8; else guardL(P, k);
  },
  w_flurry(P, t, c) {                                 // rapid cuts, left and right
    const k = c.k, s = Math.sin(c.time * 22), q = Math.cos(c.time * 22); P.sy = s * .25; P.hyw = -P.sy * .6; P.oz = .25 * k; stance(P, k);
    lim(P, 1, 1, (-.15 + s * .32) * k, (1.25 + q * .15) * k, .65 * k, -.6, -1, -.3); lunge(P); grip(P, 1, s * .8, .3 + q * .2, .9);
    if (c.two > .01) P.two = c.two * .7; else guardL(P, k);
  },
  w_aimbow(P, t, c) { bowPose(P, c, .1, 0); },        // aiming a bow: raised, the arrow nocked, the string barely taken
  w_bowdraw(P, t, c) { bowPose(P, c, bowDrawAt(t), Math.max(0, t - BOW.nock - BOW.pull)); },
  w_loose(P, t, c) {                                  // the release: the drawing hand springs back past the cheek and opens, the bow arm follows through
    const k = c.k, u = Math.min(1, t / .08), back = Math.min(1, t / .2);
    P.sy = -.5 * (1 - back * .6); P.hyw = -P.sy * .85; P.open = 1;
    lim(P, 1, 1, -.12 * k, (1.45 - .03 * u) * k, .66 * k, -.6, -.4, -.3); grip(P, 1, 0, 1, .12);
    lim(P, 0, 1, (.06 + .1 * u) * k, (1.52 + .03 * u) * k, (.1 - .14 * u) * k, .6, -1, -.3);
  },
  w_wind(P, t, c) {                                   // the Smash's raised moment held, the arms trembling as the charge grows
    const W = WK.smash; wSwing(P, Math.min(t, .13), c, W.h, W.g, W.sy, W.sp); P.sy += Math.sin(c.time * 31) * .025 * Math.min(1, t);
  },
  w_draw(P, t, c) {                                   // the bow held out in the right hand, the string drawn to the cheek by the left and loosed
    const k = c.k, W = WK.draw; P.sy = val(t, W.sy); P.hyw = -P.sy * .85; stance(P, k);
    lim(P, 1, 1, -.12 * k, 1.45 * k, .66 * k, -.6, -.4, -.3); grip(P, 1, 0, 1, .12); limK(P, 0, 1, W.l, t, k, .6, -1, -.3);
  },
});
for (const n of ['breaker', 'launcher', 'smash1', 'smash2', 'flurry', 'airjab', 'airjab2', 'meteor', 'ramH', 'awaken']) PROC[n] = (P, t, c) => chor(P, t, c, CH[n]);
for (const n of ['em_pranam', 'em_dhyana', 'em_shankha']) PROC[n] = (P, t, c) => emChor(P, t, c, CH[n], n);
// the names elements.js uses: the ender as 'signature' (pose by the model's deva) or 'sig_<el>', the air blow as 'airstrike'
for (const el of FK) { PROC['sig_' + el] = (P, t, c) => chor(P, t, c, CH.sig[el]); ACTS['sig_' + el] = { ...ACTS.sig, proc: 'sig_' + el, H: ACTS.sig.Hel[el], Hel: undefined }; }
ACTS.signature = ACTS.sig; ACTS.airstrike = ACTS.airjab;
// real time -> key time: [0, hit] onto [0, beat[0]], [hit, dur] onto [beat[0], beat[1]]
const stretch = (t, k0, k1, r0, r1) => !(r0 > 0) || !(r1 > r0) ? t : t < r0 ? t * k0 / r0 : k0 + (t - r0) * (k1 - k0) / (r1 - r0);
function finChor(P, t, c, T, el) { const S = T[el] || T.fire, F = EL[el] && EL[el].finisher; chor(P, F ? stretch(t, S.beat[0], S.beat[1], F.hit, F.dur) : t, c, S); }
// ---- round 6: the pair constraint (finishers, hold / held). The two bodies are separate models, so each frame each one is
// told where the other's bones really are (s.partner, world, from the partner's model of the previous frame) and corrects
// its pose: the attacker's hand goes to the victim's real throat, the victim's neck hangs from the hand that really holds it,
// and an unsupported victim's lowest knee or foot rests on the floor. Windows [a0, a1, b0, b1] in the story's key time
// (ramps in over a0-a1, out over b0-b1). hand: the attacker's gripping hand; to: what it reaches (throat, face = in front of
// the mouth); hang: the victim's neck carried by that hand (the attacker's keys lead, so the pin is reach x (1 - hang));
// carry: the victim is held up by something the vfx draws (the sphere, the cyclone); sink: the ground takes him (never pushed
// up); tip: the prop's tip pinned to the victim's chest; pry: the victim's hands at the holder's wrist; off: the other hand
// holds the victim's chest.
const W4 = (t, K) => K === undefined ? 0 : typeof K === 'number' ? K : sm((t - K[0]) / (K[1] - K[0])) * (1 - sm((t - K[2]) / (K[3] - K[2])));
export const PAIR = {
  fire: { hand: 1, to: 'throat', reach: [.18, .34, 1.9, 2.0], hang: [.34, .5, 1.92, 2.02], pry: .85 },
  water: { carry: [.5, .8, 2.1, 2.2] },
  earth: { sink: 1 },
  wind: { hand: 1, to: 'face', reach: [.25, .42, 1.62, 1.78], carry: [2.05, 2.2, 2.4, 2.5] },
  storm: { tip: [1.72, 1.9, 2.2, 2.45] },
  shade: {},
  hold: { hand: 1, to: 'throat', hang: 1, pry: .85, off: 0 },
};
export const LIFT = .35, COLLAR = .11, NECK_OK = .12;      // a throat grip lifts the root at most LIFT m; the throat sits COLLAR m past the wrist
// the key time of a finisher story at game time t (the keys are stretched onto finisher.hit / .dur, as finChor does)
export function finKey(t, el) { const S = CH.finA[el], F = EL[el] && EL[el].finisher; return S && F ? stretch(t, S.beat[0], S.beat[1], F.hit, F.dur) : t; }
export function pairWeights(spec, t) {
  const hang = W4(t, spec.hang), carry = W4(t, spec.carry);
  return { reach: W4(t, spec.reach) * (1 - hang), hang, tip: W4(t, spec.tip), carry, ground: 1 - Math.max(hang, carry) };
}
// the victim's root shift (world) that brings his neck n to the grip point g, weight w: at most .8 m sideways, and his root
// (world height ry) never more than LIFT above the floor fy
export function hangShift(n, g, ry, fy, w, out) {
  let dx = (g.x - n.x) * w, dz = (g.z - n.z) * w; const h = Math.hypot(dx, dz); if (h > .8) { dx *= .8 / h; dz *= .8 / h; }
  out.x = dx; out.z = dz; out.y = Math.min((g.y - n.y) * w, fy + LIFT - ry); return out;
}
// how far to move an unsupported body so its lowest contact (height above the floor) rests on it; sink: only ever down
export const groundShift = (low, sink) => sink ? Math.min(0, -low) : -low;
// the attacker's hand target for a grip on the partner's bones Q: the front of the throat (toward the attacker at ax, az), or a
// hand's breadth in front of the mouth
export function gripPoint(Q, to, ax, az, out) {
  if (to === 'face') { const fx = Math.sin(Q.yaw), fz = Math.cos(Q.yaw); out.x = Q.head.x + fx * .3; out.y = Q.head.y + .02; out.z = Q.head.z + fz * .3; return out; }
  let dx = ax - Q.neck.x, dz = az - Q.neck.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  out.x = Q.neck.x + dx * COLLAR; out.y = Q.neck.y - .01; out.z = Q.neck.z + dz * COLLAR; return out;
}
function emChor(P, t, c, S, act) { const E = EL[c.el] && EL[c.el].emotes && EL[c.el].emotes.find((e) => e.act === act); chor(P, E && !E.loop && E.dur > 0 && S.end ? t * S.end / E.dur : t, c, S); }
// the contact moment of an act for a deva (the signature ender's differs by deva)
export const actH = (def, el) => (def && def.Hel && def.Hel[el]) || (def && def.H) || 0;
function staffBlow(P, t, c, Kh, Kg, Ksy) {
  const k = c.k; P.sy = val(t, Ksy); P.hyw = -P.sy * .6; P.oz = val(t, K_.sOz) * k; P.sp = .08 * bell(t, .05, c.H || .2, .45);
  stance(P, k); limK(P, 1, 1, Kh, t, k, -.6, -1, -.3); gripK(P, 1, Kg, t); P.two = .9; lunge(P);
}
// the body has stepped in by oz: the striking hand goes with it and the front foot strides out under it
function lunge(P) { P.l[1].z += P.oz; P.l[2].z += P.oz * 1.1; P.l[3].z += P.oz * .25; P.oy = -.08 * Math.max(0, P.oz); }
const LOCO = ['Idle_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Loop'];
// The four fighters are the devas of the elements. skin: multiply tint of the body; glow: inner light of the skin;
// cloth: silk colour of the dhoti / sari (the player's colour choice replaces it); hair: colour, hairGlow: emissive.
export const LOOKS = {
  fire: { deity: 'Agni', full: true, body: 'body_m', strip: /^thigh_/, parts: [['peasant_m', /Legs/]], hair: 'hair_long', extra: ['hair_beard'], scale: 1.1, broad: 1.07,
    skin: [1.75, .86, .5], glow: 0xff5a14, glowK: .42, cloth: '#c41d12', hairC: '#1c1210', hairGlow: 0x000000, halo: 0xff8a2a },
  water: { deity: 'Varuna', full: true, body: 'body_m', strip: /^thigh_/, parts: [['peasant_m', /Legs/]], hair: 'hair_long', extra: ['hair_beard'], scale: 1.12, broad: 1.09,
    skin: [.32, .56, 1.6], glow: 0x1848c8, glowK: .5, flatGlow: true, cloth: '#f2f5fb', hairC: '#0e1424', hairGlow: 0x000000, halo: 0x4fb8ff },
  wind: { deity: 'Vayu', full: true, body: 'body_m', strip: /^thigh_/, parts: [['peasant_m', /Legs/]], hair: 'hair_long', extra: [], scale: 1.08, broad: 1.03,
    skin: [1.6, 1.55, 1.8], glow: 0xaaffe6, glowK: .26, cloth: '#1fa893', hairC: '#eef0f4', hairGlow: 0x6a7a80, hairGlowK: .5, halo: 0xc8ffe8 },
  earth: { deity: 'Bhumi', full: true, body: 'body_f', strip: /^thigh_|^pelvis$|^spine_0[12]$/, parts: [['peasant_f', /Body|Legs/]], hair: 'hair_long', scale: 1.07, broad: 1.03, female: true, top: '#b07a2e', topMetal: true, inflate: .016,
    skin: [1.75, 1.35, .9], glow: 0xe0a040, glowK: .3, cloth: '#1c8a48', hairC: '#120c0a', hairGlow: 0x000000, halo: 0xffd76a },
  // Indra: golden-fair, regal and broad, royal blue silk under gold and white; the vajra in the right hand (regalia builds it)
  storm: { deity: 'Indra', full: true, body: 'body_m', strip: /^thigh_/, parts: [['peasant_m', /Legs/]], hair: 'hair_long', extra: [], scale: 1.11, broad: 1.08,
    skin: [1.85, 1.45, .86], glow: 0xffd84a, glowK: .3, cloth: '#2446b0', hairC: '#1a1208', hairGlow: 0x000000, halo: 0xffe27a, prop: { tip: .24, carry: [0, .75, .65] } },
  // Yama: dark green-black, stern and heavy, red silk; the long danda (1.7 m, tip up when carried) in the right hand
  shade: { deity: 'Yama', full: true, body: 'body_m', strip: /^thigh_/, parts: [['peasant_m', /Legs/]], hair: 'hair_long', extra: ['hair_beard'], scale: 1.13, broad: 1.12,
    skin: [.36, .54, .4], glow: 0x7a3cff, glowK: .4, flatGlow: true, cloth: '#9a1420', hairC: '#07080a', hairGlow: 0x000000, halo: 0x9a5cff, prop: { tip: 1.7, carry: [.04, 1, .12] } },
};
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pw = new THREE.Quaternion(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
const TWO_HAND = -.3;                                 // where the left hand joins on the staff: this far from the right fist toward the butt (m for a 1 m hip height)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

// opts: {el, color ('#rrggbb' outfit tint, optional), emblem (THREE.Texture, optional), quality ('high' | 'low', default high)}
export async function createFighterModel(opts) {
  const look = LOOKS[opts.el] || LOOKS.fire;
  const ch = await buildCharacter(look);
  const group = new THREE.Group(); group.add(ch.root);
  const B = (n) => ch.bones.get(n), pelvis = B('pelvis'), spines = [B('spine_01'), B('spine_02'), B('spine_03')], hands = [B('hand_l'), B('hand_r')], headB = B('Head'), chestB = B('spine_03');
  // skin, face, hair, silk, eyes and outline (heroskin.js); it also sculpts the body, so it must run before adorn() measures it
  const skin = heroSkin(ch, look, opts.el, opts.quality || 'high'), mats = skin.mats, clothMats = skin.clothMats;
  // the held prop's grip axis in hand_r's own frame (thumb side of the fist: a staff held in a fist leaves it there),
  // published on ch for regalia.js: a prop should lie along ch.grip.axis from the hand, its tip ch.grip.tip metres out
  const handR = B('hand_r'), ix = B('index_01_r'), pk = B('pinky_01_r');
  const gripAxis = ix && pk && ix.parent === handR && pk.parent === handR ? ix.position.clone().sub(pk.position).normalize() : new THREE.Vector3(0, 0, 1);
  ch.grip = { bone: 'hand_r', axis: gripAxis, tip: look.prop ? look.prop.tip : 0 };
  // regalia.js may not know a new deva yet: a failure there must not lose the fighter
  let jewels;
  try { jewels = adorn(ch, look, opts.el, { quality: opts.quality || 'high' }); }
  catch (e) { console.warn('regalia failed for', opts.el, e); jewels = null; }
  if (!jewels || !jewels.sash || !jewels.halo) {
    const m = () => new THREE.MeshStandardMaterial(), halo = new THREE.Mesh(new THREE.PlaneGeometry(.01, .01), new THREE.MeshBasicMaterial({ transparent: true, visible: false }));
    jewels = { gemMat: m(), sash: m(), cloth2: m(), halo, ...(jewels || {}) };
  }
  // regalia.js measured the real grip of the prop it built (hand_r's frame): follow it, so the pose points the prop itself
  const RP = jewels.prop && Array.isArray(jewels.prop.axis) && Array.isArray(jewels.prop.tipLocal) ? jewels.prop : null;
  if (RP) gripAxis.fromArray(RP.axis).normalize();
  const sc = look.scale || 1; ch.root.scale.set(ch.root.scale.x * sc * (look.broad || 1), ch.root.scale.y * sc, ch.root.scale.z * sc * (look.broad ? 1.03 : 1));
  const setColor = (c) => { const col = c && !/^#?fff?f?f?f?$/i.test(c) ? c : look.cloth; for (const m of clothMats) m.color.set(col); jewels.sash.color.set(col); };
  setColor(opts.color);
  // emblem patch on the back
  const patchMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, side: THREE.DoubleSide, transparent: true, visible: false });
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(.3, .3), patchMat); group.add(patch);
  ch.root.updateMatrixWorld(true);
  const chestRestInv = chestB.getWorldQuaternion(new THREE.Quaternion()).invert();
  const setEmblem = (tex) => { patchMat.map = tex || null; patchMat.visible = !!tex; patchMat.needsUpdate = true; };
  setEmblem(opts.emblem);

  // ---- procedural layer set-up. IK works in the skeleton root bone's space (the body's own scale is non-uniform,
  // so world-space rotations would shear); all rest data is measured here, in the bind pose, facing +z.
  const rootB = B('root'), rsInv = new THREE.Matrix4().copy(rootB.matrixWorld).invert();
  const rsQ = (b, out) => { out.identity(); for (let o = b; o && o !== rootB; o = o.parent) out.premultiply(o.quaternion); return out; };
  const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((v) => v.transformDirection(rsInv));
  const chain = (a, b, c, F) => {
    const A = B(a), M = B(b), C = B(c), Frs = F.clone().transformDirection(rsInv);
    const rest = (bone, child) => {                   // the bone's local frame: x along the bone, y toward the outside of the bend
      const ax = child.position.clone().normalize(), f = Frs.clone().applyQuaternion(rsQ(bone, new THREE.Quaternion()).invert());
      f.addScaledVector(ax, -f.dot(ax)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, f, new THREE.Vector3().crossVectors(ax, f))).invert();
    };
    return { A, M, C, qa: rest(A, M), qb: rest(M, C) };
  };
  const BACK = new THREE.Vector3(0, 0, -1), FWD = new THREE.Vector3(0, 0, 1);
  const limbs = [chain('upperarm_l', 'lowerarm_l', 'hand_l', BACK), chain('upperarm_r', 'lowerarm_r', 'hand_r', BACK), chain('thigh_l', 'calf_l', 'foot_l', FWD), chain('thigh_r', 'calf_r', 'foot_r', FWD)];
  const feet = [B('ball_l') || B('foot_l'), B('ball_r') || B('foot_r')], neckB = B('neck_01');
  const fingers = [], fingerRest = [];
  for (const [n, b] of ch.bones) if (/^(index|middle|pinky|ring|thumb)_0[123]_[lr]$/.test(n)) { fingers.push(b); fingerRest.push(b.quaternion.clone()); }
  const K = group.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3())).y / .995;   // body size: 1 = hips 1 m high
  const lay = [{ def: null, tau: 0, w: 0, P: mkPose(), pin: [0, 0, 0, 0, 0, 0] }, { def: null, tau: 0, w: 0, P: mkPose(), pin: [0, 0, 0, 0, 0, 0] }];
  const FP = mkPose(), pc = { k: K, el: opts.el, s: null, H: 0, time: 0, dt: 0, yr: 0, tum: 0, frx: 0, frz: 0, facing: 0, pin: null, fk: 0, seat: 0 };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _z = new THREE.Vector3(), _ax = new THREE.Vector3(), _piv = new THREE.Vector3();
  const _m4 = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _e = new THREE.Euler();
  const rotRS = (bone, axis, ang) => { if (Math.abs(ang) < 1e-4) return; rsQ(bone.parent, _qb); _qa.setFromAxisAngle(axis, ang); _qr.copy(_qb).invert(); _qa.premultiply(_qr).multiply(_qb); bone.quaternion.premultiply(_qa); };
  const aim = (bone, qinv, u, n, w) => {             // turn a bone (blend w) so it points along u with its bend side toward n (root space)
    _f.copy(n).addScaledVector(u, -n.dot(u)); if (_f.lengthSq() < 1e-8) return; _f.normalize(); _z.crossVectors(u, _f);
    _qa.setFromRotationMatrix(_m4.makeBasis(u, _f, _z)).multiply(qinv); rsQ(bone.parent, _qb).invert(); _qa.premultiply(_qb);
    bone.quaternion.slerp(_qa, w);
  };
  const solve = (L, t, pole, w) => {                  // two-bone IK toward t with the joint toward pole (both root space)
    _a.setFromMatrixPosition(L.A.matrixWorld).applyMatrix4(rsInv); _b.setFromMatrixPosition(L.M.matrixWorld).applyMatrix4(rsInv); _u.setFromMatrixPosition(L.C.matrixWorld).applyMatrix4(rsInv);
    const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_u);
    _d.subVectors(t, _a); let d = _d.length(); if (d < 1e-5) return; _d.divideScalar(d); d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min((l1 + l2) * .999, d));
    _n.copy(pole).addScaledVector(_d, -pole.dot(_d)); if (_n.lengthSq() < 1e-8) return; _n.normalize();
    const ca = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    _b.copy(_a).addScaledVector(_d, l1 * ca).addScaledVector(_n, l1 * sa); t.copy(_a).addScaledVector(_d, d);
    aim(L.A, L.qa, _u.subVectors(_b, _a).normalize(), _n, w); L.A.updateMatrixWorld(true);
    _b.setFromMatrixPosition(L.M.matrixWorld).applyMatrix4(rsInv);
    aim(L.M, L.qb, _u.subVectors(t, _b).normalize(), _n, w); L.M.updateMatrixWorld(true);
  };
  const tauOf = (def, at, wind) => { const H = actH(def, opts.el); return H > 0 && wind > 0 ? (at < wind ? at / wind * H : H + at - wind) : H + at; };
  const BL = ['rx', 'ry', 'rz', 'ox', 'oy', 'oz', 'hy', 'sp', 'sy', 'sr', 'hp', 'hyw', 'open', 'two'];
  const _gd = new THREE.Vector3(); let gripW = 0;
  const _lt = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _lp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _lw = [0, 0, 0, 0];
  let lastYaw = 0;
  function procedural(dt, s, changed, def) {
    const live = !frozen; gripW = 0;
    if (changed) {                                    // the running pose becomes the one fading out; the new act's pose fades in
      const o = lay[1]; lay[1] = lay[0]; lay[0] = o;
      o.def = def && def.proc ? def : null; o.w = o.def ? Math.min(1, Math.max(0, (s.at || 0) - .05) / (o.def.fi || .08)) : 0;
      o.tau = o.def ? tauOf(def, s.at, s.wind || 0) : 0;      // an act that arrives late is already under way
      if (o.def && o.def.proc === 'mantle') { _t.set(.22 * K, 1.15 * K, .42 * K); group.localToWorld(_t); o.pin[0] = _t.x; o.pin[1] = _t.y; o.pin[2] = _t.z; _t.set(-.22 * K, 1.15 * K, .42 * K); group.localToWorld(_t); o.pin[3] = _t.x; o.pin[4] = _t.y; o.pin[5] = _t.z; }
      if (o.def && o.def.proc === 'thrown') pc.tum = 0;
    }
    const [cur, old] = lay;
    if (live) {
      pc.time += dt; pc.yr = damp(pc.yr, dt > 0 ? wrap(facing - lastYaw) / dt : 0, 6, dt);
      if (cur.def) { cur.w = Math.min(1, cur.w + dt / (cur.def.fi || .08)); cur.tau = tauOf(cur.def, s.at, s.wind || 0); } else cur.w = 0;
      if (old.def) { old.w = Math.max(0, old.w - dt / (old.def.fo || .12)); old.tau += dt; if (old.w <= 0) old.def = null; }
      if (cur.def && cur.def.proc === 'thrown') pc.tum = s.grounded ? damp(pc.tum, -1.35, 10, dt) : pc.tum - dt * 11;
    }
    lastYaw = facing;
    if (!cur.def && !old.def) { if (ch.root.position.lengthSq() || ch.root.quaternion.w < 1) { ch.root.position.set(0, 0, 0); ch.root.quaternion.identity(); } return false; }
    pc.s = s; pc.facing = facing; pc.dt = live ? dt : 0; pc.fk = s.fk ?? (s.st && s.st.fk) ?? 0; pc.seat = +s.seat || 0;
    const wc = cur.def ? cur.w : 0, wo = old.def ? old.w * (1 - wc) : 0;
    clearPose(FP); FP.piv = 0;
    for (let i = 0; i < 4; i++) { _lw[i] = 0; _lt[i].set(0, 0, 0); _lp[i].set(0, 0, 0); }
    _gd.set(0, 0, 0); gripW = 0;
    for (let j = 0; j < 2; j++) {
      const L = lay[j], w = j ? wo : wc; if (!L.def || w <= 0) continue;
      const P = L.P; clearPose(P); pc.H = actH(L.def, opts.el); pc.two = wTwo; pc.pin = L.pin; PROC[L.def.proc](P, L.tau, pc, L);
      P.rx = wrap(P.rx); P.ry = wrap(P.ry); P.rz = wrap(P.rz);
      for (const n of BL) FP[n] += P[n] * w; FP.piv += P.piv * w;
      _qr.setFromEuler(_e.set(P.rx, P.ry, P.rz, 'YXZ'));
      if (P.g.w > 0) { _t.set(P.g.x, P.g.y, P.g.z).applyQuaternion(_qr); _gd.addScaledVector(_t, P.g.w * w); gripW += P.g.w * w; }
      for (let i = 0; i < 4; i++) {                   // targets into the fighter frame, weighted
        const l = P.l[i], lw = l.w * w; if (lw <= 0) continue;
        _t.set(l.x, l.y, l.z); _n.set(l.px, l.py, l.pz);
        if (l.f === 1) { _piv.set(0, P.piv, 0); _t.sub(_piv).applyQuaternion(_qr).add(_piv); _t.x += P.ox; _t.y += P.oy; _t.z += P.oz; _n.applyQuaternion(_qr); }
        else if (l.f === 2) { group.updateMatrixWorld(); group.worldToLocal(_t); }
        _lt[i].addScaledVector(_t, lw); _lp[i].addScaledVector(_n.normalize(), lw); _lw[i] += lw;
      }
    }
    const W = wc + wo; FP.piv = W > 0 ? FP.piv / W : 1;
    // whole body: turned / tilted round a pivot at the hips, and lifted or lowered
    _qr.setFromEuler(_e.set(FP.rx, FP.ry, FP.rz, 'YXZ')); ch.root.quaternion.copy(_qr);
    _piv.set(0, FP.piv, 0); ch.root.position.copy(_piv).applyQuaternion(_qr).negate().add(_piv); ch.root.position.x += FP.ox; ch.root.position.y += FP.oy; ch.root.position.z += FP.oz;
    // hips, spine and head
    rotRS(pelvis, AX[1], FP.hy);
    _ax.copy(AX[0]).applyAxisAngle(AX[1], FP.hy); _f.copy(AX[2]).applyAxisAngle(AX[1], FP.hy);
    for (const sp of spines) { rotRS(sp, AX[1], FP.sy / 3); rotRS(sp, _ax, FP.sp / 3); rotRS(sp, _f, FP.sr / 3); }
    _ax.applyAxisAngle(AX[1], FP.sy); rotRS(neckB, AX[1], FP.hyw * .5); rotRS(headB, AX[1], FP.hyw * .5); rotRS(headB, _ax, FP.hp);
    if (FP.open > .01) for (let i = 0; i < fingers.length; i++) fingers[i].quaternion.slerp(fingerRest[i], Math.min(1, FP.open));
    group.updateMatrixWorld(true); rsInv.copy(rootB.matrixWorld).invert();
    for (let i = 0; i < 4; i++) {
      const w = _lw[i]; if (w <= .002) continue;
      _t.copy(_lt[i]).divideScalar(w); group.localToWorld(_t).applyMatrix4(rsInv);
      _n.copy(_lp[i]).transformDirection(group.matrixWorld).transformDirection(rsInv);
      solve(limbs[i], _t, _n, Math.min(1, w));
    }
    if (gripW > .01 && _gd.lengthSq() > 1e-6) {       // the prop's direction, then the left hand onto the staff behind the right
      alignGrip(_gd.normalize(), Math.min(1, gripW));
      if (FP.two > .01) {
        handR.getWorldPosition(_t); _u.copy(gripAxis).transformDirection(handR.matrixWorld); _t.addScaledVector(_u, TWO_HAND * K).applyMatrix4(rsInv);
        _n.set(.6, -1, -.3).transformDirection(group.matrixWorld).transformDirection(rsInv); solve(limbs[0], _t, _n, Math.min(1, FP.two));
      }
    }
    return true;
  }
  // turns the right hand so the held prop points along dir (fighter frame), blend w; the turn is about the wrist
  const _gA = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gI = new THREE.Quaternion();
  function alignGrip(dir, w) {
    group.updateMatrixWorld(true);
    _gA.copy(gripAxis).transformDirection(handR.matrixWorld); _v.copy(dir).transformDirection(group.matrixWorld);
    _gq.setFromUnitVectors(_gA, _v); if (w < 1) _gq.copy(_gI.identity().slerp(_gq, w));
    handR.parent.getWorldQuaternion(_pw); _q2.copy(_pw).invert(); _gq.premultiply(_q2).multiply(_pw);
    handR.quaternion.premultiply(_gq); handR.updateMatrixWorld(true);
  }

  // ---- the pair constraint (PAIR above): runs after the pose layer, with the partner's bones of the previous frame
  const ballR = Math.max(.01, Math.min(.06 * K, group.worldToLocal(feet[0].getWorldPosition(new THREE.Vector3())).y));
  const pairInfo = { role: '', on: 0, reach: 0, hang: 0, tip: 0, carry: 0, ground: 0, low: 0, foot: 0, shift: 0 };
  const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _pc = new THREE.Vector3(), _pT = new THREE.Vector3(), _pN = new THREE.Vector3(), _pQ = new THREE.Quaternion(), _pX = { x: 0, y: 0, z: 0 };
  const DEFPOLE = [[.6, -1, -.3], [-.6, -1, -.3]], _th = new THREE.Vector3();
  const throat = (out) => { neckB.getWorldPosition(out); headB.getWorldPosition(_th); return out.lerp(_th, .5); };
  function reachTo(i, tx, ty, tz, w) {                // hand i toward the world point (blend w from where the pose put it)
    hands[i].getWorldPosition(_pT); _pT.lerp(_pa.set(tx, ty, tz), Math.min(1, w)).applyMatrix4(rsInv);
    if (_lw[i] > .002) _pN.copy(_lp[i]).normalize(); else _pN.fromArray(DEFPOLE[i]);
    _pN.transformDirection(group.matrixWorld).transformDirection(rsInv); solve(limbs[i], _pT, _pN, 1);
  }
  function lowest() {                                 // the lowest knee, foot, hand, hip or head contact (world height)
    let lo = Infinity, ft = Infinity;
    for (const b of feet) ft = Math.min(ft, b.getWorldPosition(_pa).y - ballR);
    lo = ft;
    for (const L of [limbs[2], limbs[3]]) lo = Math.min(lo, L.M.getWorldPosition(_pa).y - .055 * K);
    for (const b of hands) lo = Math.min(lo, b.getWorldPosition(_pa).y - .035 * K);
    lo = Math.min(lo, headB.getWorldPosition(_pa).y - .11 * K, pelvis.getWorldPosition(_pa).y - .1 * K);
    return [lo, ft];
  }
  function pairPass(dt, s, a) {
    const Q = s.partner, role = a === 'finA' || a === 'hold' ? 'A' : a === 'finV' || a === 'held' ? 'V' : '', I = pairInfo;
    const ok = !!(role && Q && Q.neck && Q.root && Number.isFinite(Q.neck.x + Q.neck.y + Q.neck.z));
    I.on = ok ? (frozen ? I.on : damp(I.on, 1, 20, dt)) : 0; I.role = role; I.reach = I.hang = I.tip = I.carry = I.shift = 0; I.ground = 0;
    if (!ok) return;
    const el = a === 'hold' || a === 'held' ? 'hold' : role === 'A' ? opts.el : FK[pc.fk | 0] || 'fire', spec = PAIR[el] || {};
    const W = pairWeights(spec, el === 'hold' ? 0 : finKey(+s.at || 0, el)), on = I.on;
    I.reach = W.reach * on; I.hang = W.hang * on; I.tip = W.tip * on; I.carry = W.carry * on; I.ground = W.ground * on;
    group.updateMatrixWorld(true); rsInv.copy(rootB.matrixWorld).invert();
    if (role === 'A') {
      if (spec.hand !== undefined && I.reach > .002) { gripPoint(Q, spec.to, group.position.x, group.position.z, _pX); reachTo(spec.hand, _pX.x, _pX.y, _pX.z, I.reach); }
      if (spec.off !== undefined && on > .002) reachTo(spec.off, Q.chest.x + (group.position.x - Q.chest.x) * .1, Q.chest.y - .05, Q.chest.z + (group.position.z - Q.chest.z) * .1, on);
      if (I.tip > .002 && Q.chest) for (let n = 0; n < 2; n++) {      // the prop's tip onto the chest: move the hand by the tip's miss
        model.propPos(_pb); hands[1].getWorldPosition(_pc); _pc.x += (Q.chest.x - _pb.x) * I.tip; _pc.y += (Q.chest.y - .08 - _pb.y) * I.tip; _pc.z += (Q.chest.z - _pb.z) * I.tip;
        reachTo(1, _pc.x, _pc.y, _pc.z, 1); if (gripW > .01 && _gd.lengthSq() > 1e-6) alignGrip(_gd, Math.min(1, gripW));
      }
      if (gripW > .01 && _gd.lengthSq() > 1e-6 && spec.hand === 1 && I.reach > .002) alignGrip(_gd, Math.min(1, gripW));
      group.updateMatrixWorld(true);
      return;
    }
    // the victim: his neck to the holder's hand (the throat just past the wrist, away from the holder)
    const floor = a === 'held' ? Q.root.y : s.y;
    if (I.hang > .002 && spec.hand !== undefined) {
      const g = spec.hand ? Q.handR : Q.handL; let dx = group.position.x - Q.root.x, dz = group.position.z - Q.root.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      throat(_pb); _pc.set(g.x + dx * COLLAR, g.y + .01, g.z + dz * COLLAR);
      hangShift(_pb, _pc, group.position.y + ch.root.position.y, floor, I.hang, _pX);
      _pa.set(_pX.x, _pX.y, _pX.z).applyQuaternion(_pQ.copy(group.quaternion).invert()); ch.root.position.add(_pa); I.shift = _pa.length();
      group.updateMatrixWorld(true); rsInv.copy(rootB.matrixWorld).invert();
      if (spec.pry) for (let i = 0; i < 2; i++) {     // both hands pry at the arm that holds him
        const sd = i ? -1 : 1; reachTo(i, g.x - dz * .05 * sd - dx * .13, g.y - .07, g.z + dx * .05 * sd - dz * .13, spec.pry * I.hang);      // on the forearm, so the grip on the throat stays in sight
      }
    }
    let [lo, ft] = lowest();
    if (I.ground > .002) { const dy = I.ground * groundShift(lo - floor, spec.sink); ch.root.position.y += dy; lo += dy; ft += dy; }
    I.low = lo - floor; I.foot = ft - floor;
    group.updateMatrixWorld(true);
  }

  const mixer = new THREE.AnimationMixer(ch.root);
  // ---- lean limiter: the torso's lean (pelvis to neck, in the body's own frame) against the idle stance's
  const pelKids = pelvis.children.filter((b) => b.isBone && b !== spines[0]), _lm = new THREE.Matrix4(), leanBase = [0, 0], _ln = [0, 0];
  const leanOf = (out) => {
    rootB.updateMatrixWorld(true); _lm.copy(rootB.matrixWorld).invert();
    _a.setFromMatrixPosition(pelvis.matrixWorld).applyMatrix4(_lm); _b.setFromMatrixPosition(neckB.matrixWorld).applyMatrix4(_lm).sub(_a);
    const up = _b.dot(AX[1]); out[0] = Math.atan2(_b.dot(AX[2]), up); out[1] = Math.atan2(_b.dot(AX[0]), up); return out;
  };
  { const c = ch.clips.Idle_Loop, a = c && mixer.clipAction(c); if (a) { a.play(); mixer.setTime(.4); leanOf(leanBase); a.stop(); mixer.uncacheAction(c); } }
  let leanW = 0, leanLim = 0;
  const chan = { U: new Map(), L: new Map() };
  function entry(c, name) {
    let e = chan[c].get(name);
    if (!e) { const p = parts(ch.clips, name); if (!p) return null; const action = mixer.clipAction(p[c]); action.setEffectiveWeight(0); action.play(); e = { action, w: 0, target: 0, rate: 8, dur: p.dur }; chan[c].set(name, e); }
    return e;
  }
  function play(c, name, fade, speed, loop, at) {
    const e = entry(c, name); if (!e) return;
    for (const [n, o] of chan[c]) { o.target = n === name ? 1 : 0; o.rate = 1 / Math.max(.01, fade); }
    e.action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); e.action.clampWhenFinished = true; e.action.timeScale = speed; e.action.paused = false; e.action.enabled = true;
    if (at >= 0) e.action.time = Math.min(at, e.dur - .001);
  }
  const mode = { U: 'loco', L: 'loco' }, cur = { U: null, L: null };
  // wrath (ROUND4.md section 3): setRage(k) sets it; until then it follows s.st.rage (seconds of wrath left)
  let rageSet = -1, rageS = 0, rageT = 0;
  const thighs = [B('thigh_l'), B('thigh_r')], uarms = [B('upperarm_l'), B('upperarm_r')];
  let wMesh = null, wTwo = 0, carry = look.prop ? look.prop.carry : null;
  let tipObj, lastAct = '', lastAt = 0, legYaw = 0, backward = false, lean = 0, facing = 0, first = true, flashT = 0, frozen = false, speedS = 0, airT = 0;

  const model = {
    group, el: opts.el, setColor, setEmblem,
    flash() { flashT = .14; },
    setRage(k) { rageSet = clamp(+k || 0, 0, 1); },
    // out may be a THREE.Vector3 or any {x, y, z}
    footPos(side, out) { feet[side ? 1 : 0].getWorldPosition(_p); out.x = _p.x; out.y = _p.y; out.z = _p.z; return out; },
    handPos(side, out) { hands[side ? 1 : 0].getWorldPosition(_p); out.x = _p.x; out.y = _p.y; out.z = _p.z; return out; },
    chestPos(out) { chestB.getWorldPosition(_p); out.x = _p.x; out.y = _p.y; out.z = _p.z; return out; },
    headPos(out) { headB.getWorldPosition(_p); out.x = _p.x; out.y = _p.y; out.z = _p.z; return out; },
    // the throat: halfway up the neck (neck_01 sits at its base, level with the collarbones; Head at the skull's base)
    neckPos(out) { throat(_p); out.x = _p.x; out.y = _p.y; out.z = _p.z; return out; },
    // the bones the partner of a pair needs (world): pass the result as the other model's s.partner on the next frame
    pts(o = {}) {
      const put = (k, b) => { const q = o[k] || (o[k] = { x: 0, y: 0, z: 0 }); b.getWorldPosition(_p); q.x = _p.x; q.y = _p.y; q.z = _p.z; };
      put('head', headB); { const q = o.neck || (o.neck = { x: 0, y: 0, z: 0 }); throat(_p); q.x = _p.x; q.y = _p.y; q.z = _p.z; } put('chest', chestB); put('hips', pelvis); put('handL', hands[0]); put('handR', hands[1]);
      const r = o.root || (o.root = { x: 0, y: 0, z: 0 }); r.x = group.position.x; r.y = group.position.y; r.z = group.position.z; o.yaw = facing;
      model.propPos(o.tip || (o.tip = { x: 0, y: 0, z: 0 })); return o;
    },
    pair: pairInfo,
    // the tip of the prop in the right hand (world): the tip regalia.js reports (jewels.prop.tipLocal, hand_r's frame), else a
    // child of hand_r with userData.tip, else the hand plus the grip axis times LOOKS[el].prop.tip; without a prop, the right hand
    propPos(out) {
      if (wMesh) { _p.copy(wMesh.tip); wMesh.group.localToWorld(_p); out.x = _p.x; out.y = _p.y; out.z = _p.z; return out; }      // the chosen weapon's tip (setWeapon below)
      if (tipObj === undefined) { tipObj = null; handR.traverse((o) => { if (!tipObj && o !== handR && o.userData && o.userData.tip) tipObj = o; }); }
      if (RP) { _p.fromArray(RP.tipLocal); handR.localToWorld(_p); }
      else if (tipObj) { _p.copy(tipObj.userData.tip); tipObj.localToWorld(_p); }
      else { handR.getWorldPosition(_p); if (look.prop) _p.addScaledVector(_v.copy(gripAxis).transformDirection(handR.matrixWorld), look.prop.tip); }
      out.x = _p.x; out.y = _p.y; out.z = _p.z; return out;
    },
    // frees GPU memory too: geometry, materials and each skeleton's bone texture
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(ch.root); group.removeFromParent(); for (const m of mats) m.dispose(); ch.root.traverse((o) => { if (o.isSkinnedMesh) { o.geometry.dispose(); o.skeleton.dispose(); } }); patch.geometry.dispose(); patchMat.dispose(); jewels.gemMat.dispose(); jewels.sash.dispose(); jewels.cloth2.dispose(); jewels.halo.material.dispose(); if (jewels.dispose) jewels.dispose(); },
    // s: {x, y, z, yaw, pitch, vx, vy?, vz, grounded, act, at, wind, frozen, st?, charge? (0..1: how strongly the markings glow)}
    update(dt, s) {
      group.position.set(s.x, s.y, s.z);
      facing = first ? s.yaw : facing + wrap(s.yaw - facing) * (1 - Math.exp(-dt * 22)); first = false;
      group.rotation.y = facing;
      const speed = Math.hypot(s.vx, s.vz); speedS = damp(speedS, speed, 14, dt);
      airT = s.grounded ? 0 : airT + dt;
      // which way the legs run, relative to where the chest faces
      let phi = speed > .4 ? wrap(Math.atan2(s.vx, s.vz) - facing) : 0;
      if (speed > .4) { if (!backward && Math.abs(phi) > 2.1) backward = true; else if (backward && Math.abs(phi) < 1.75) backward = false; } else backward = false;
      const wantLeg = backward ? wrap(phi - Math.sign(phi) * Math.PI) : phi;
      legYaw = damp(legYaw, mode.L === 'loco' && s.grounded ? wantLeg : 0, 12, dt);

      // actions
      const a = s.act && Object.hasOwn(ACTS, s.act) ? s.act : 'idle', def = ACTS[a];      // act names come off the network
      const changed = a !== lastAct || s.at < lastAt - .05;
      if (changed) {
        if (def) {
          const sp = def.speed || 1, wind = s.wind || 0;
          const at = def.loop ? -1 : def.hit !== undefined ? Math.max(0, def.hit - wind * sp) + s.at * sp : (def.start || 0) + s.at * sp;
          const full = def.full === true || (def.full === undefined && speedS < 1.2 && s.grounded);
          play('U', def.clip, def.fade ?? .07, sp, !!def.loop, at); mode.U = 'act'; cur.U = def;
          if (full) { play('L', def.clip, def.fade ?? .07, sp, !!def.loop, at); mode.L = 'act'; cur.L = def; } else if (mode.L === 'act') mode.L = 'loco';
        } else { mode.U = 'loco'; mode.L = 'loco'; }
      }
      lastAct = a; lastAt = s.at;
      // a finished one-shot hands the channel back (or to its recovery clip)
      for (const c of ['U', 'L']) {
        if (mode[c] !== 'act' || !cur[c] || cur[c].loop || cur[c].hold) continue;
        const e = chan[c].get(cur[c].clip);
        if (e && e.action.time >= e.dur - .03) { if (cur[c].then && ACTS[lastAct] === cur[c]) { const nx = cur[c].then; cur[c] = { clip: nx }; play(c, nx, .1, 1, false, 0); } else mode[c] = 'loco'; }
      }
      // locomotion blend for the channels that are free
      const wJog = Math.min(1, speedS / 3) * (1 - Math.min(1, Math.max(0, (speedS - 4.4) / 2))), wSpr = Math.min(1, Math.max(0, (speedS - 4.4) / 2)), air = airT > .08;
      for (const c of ['U', 'L']) {
        if (mode[c] !== 'loco') continue;
        for (const [n, o] of chan[c]) if (!LOCO.includes(n)) { o.target = 0; o.rate = 6; }
        for (const n of LOCO) { const e = entry(c, n); if (!e) continue; e.rate = 9; e.target = air ? (n === 'Jump_Loop' ? 1 : 0) : n === 'Idle_Loop' ? Math.max(0, 1 - wJog - wSpr) : n === 'Jog_Fwd_Loop' ? wJog : n === 'Sprint_Loop' ? wSpr : 0; e.action.setLoop(THREE.LoopRepeat, Infinity); e.action.paused = false; }
        const dir = backward ? -1 : 1, jog = chan[c].get('Jog_Fwd_Loop'), spr = chan[c].get('Sprint_Loop');
        if (jog) jog.action.timeScale = dir * Math.min(1.7, Math.max(.7, speedS / 3.4)); if (spr) spr.action.timeScale = dir * Math.min(1.5, Math.max(.75, speedS / 6.2));
      }
      frozen = !!s.frozen; const fdt = frozen ? 0 : dt;   // frozen: time stops, cross-fades too
      for (const c of ['U', 'L']) {
        let sum = 0;
        for (const o of chan[c].values()) { o.w += Math.sign(o.target - o.w) * Math.min(Math.abs(o.target - o.w), o.rate * fdt); sum += o.w; }
        for (const o of chan[c].values()) o.action.setEffectiveWeight(sum > 1e-4 ? o.w / sum : 0);
      }
      frozen = !!s.frozen;
      mixer.update(frozen ? 0 : dt);

      // legs turned toward the direction of travel, chest kept on the aim (so one forward run clip serves all 8 directions)
      if (Math.abs(legYaw) > .01) {
        // about the body's vertical in root space (AX[1]): the root bone is Z-up, so its local y is horizontal and a
        // turn about it rolled the whole body onto its side when strafing
        rotRS(pelvis, AX[1], legYaw);
        const back = -legYaw / spines.length;
        for (const sp of spines) rotRS(sp, AX[1], back);
      }
      // the run clips (and the hit reactions) lean the whole torso far forward or, legs turned, sideways: upright it
      // at the hips (the legs keep their pose) to within TILT.run of the idle stance; reactions keep TILT.react of theirs
      const loco = mode.L === 'loco' && mode.U === 'loco', react = mode.U === 'act' && cur.U && cur.U.react, upr = mode.U === 'act' && cur.U && cur.U.upright;
      leanW = damp(leanW, loco || upr ? 1 : react ? 1 - TILT.react : 0, 10, dt); leanLim = loco ? TILT.run : upr ? TILT.body : 0;
      if (leanW > .01 && !frozen) {
        leanOf(_ln); const ef = _ln[0] - leanBase[0], es = _ln[1] - leanBase[1];
        const cf = (ef - clamp(ef, -leanLim, leanLim)) * leanW, cs = (es - clamp(es, -leanLim, leanLim)) * leanW;
        rotRS(pelvis, AX[0], -cf); rotRS(pelvis, AX[2], cs);
        for (const b of pelKids) { rotRS(b, AX[2], -cs); rotRS(b, AX[0], cf); }
      }
      // lean the chest up or down with the aim while casting (at most TILT.aim)
      lean = damp(lean, mode.U === 'act' && cur.U && !cur.U.hold && cur.U.full !== true ? clamp(-(s.pitch || 0) * .55, -TILT.aim, TILT.aim) : 0, 10, dt);
      if (Math.abs(lean) > .01) { const sp = spines[1]; sp.parent.getWorldQuaternion(_pw); _v.set(Math.cos(facing), 0, -Math.sin(facing)); _q.setFromAxisAngle(_v, lean); _q2.copy(_pw).invert(); _q.premultiply(_q2).multiply(_pw); sp.quaternion.premultiply(_q); }
      // the wrath stance, under the poses: head lowered, the chest heaving, legs set wider, arms held off the body
      rageS = damp(rageS, rageSet >= 0 ? rageSet : s.st && s.st.rage > 0 ? 1 : 0, 4, dt);
      if (rageS > .01 && !frozen) {
        rageT += dt; const r = rageS, br = .5 + .5 * Math.sin(rageT * 3.4);
        rotRS(headB, AX[0], .16 * r); rotRS(spines[2], AX[0], -.06 * r * br); rotRS(spines[1], AX[0], .05 * r);
        rotRS(thighs[0], AX[2], .07 * r); rotRS(thighs[1], AX[2], -.07 * r); rotRS(uarms[0], AX[2], .12 * r); rotRS(uarms[1], AX[2], -.12 * r);
      }
      // the procedural pose layer (kicks, flight, grabs, ...) over whatever the clips did
      procedural(dt, s, changed, def);
      pairPass(dt, s, a);
      // the held prop: carried in its rest direction unless a pose points it
      if (carry && gripW < .99) alignGrip(_v.fromArray(carry).normalize(), (1 - gripW) * .9);      // the relic or the chosen weapon rests along its carry direction
      if (wMesh && wMesh.str) bowFrame(a, +s.at || 0);
      group.updateMatrixWorld(true);
      if (patchMat.visible) { chestB.getWorldQuaternion(_q).multiply(chestRestInv); patch.quaternion.copy(_q); chestB.getWorldPosition(_v); patch.position.copy(_v.sub(group.position)).applyQuaternion(_q2.copy(group.quaternion).invert()); patch.quaternion.premultiply(_q2); _v.set(0, .06, -.165).applyQuaternion(patch.quaternion); patch.position.add(_v); patch.rotateY(Math.PI); }
      flashT = Math.max(0, flashT - dt); if (skin.setRage) skin.setRage(rageS); skin.update(dt, s, flashT * 6);
      if (jewels.setRage) jewels.setRage(rageS);
      jewels.halo.material.opacity = .8 + Math.sin(performance.now() * .003) * .15;
      if (jewels.update) jewels.update(dt, s);
    },
  };
  // ---- the held weapon (docs/ROUND8-WEAPONS.md): a code-built body on hand_r with its grip where the fist closes and its shaft along the grip axis the
  // poses already turn (fighter.js alignGrip), so a staff pose points the weapon too. Indra's vajra and Yama's danda are the baked regalia props: they show
  // when chosen and are hidden when another weapon is. Geometry and materials are shared between fighters (weapons-mesh.js).
  let wGrip = null, propOff = false;
  const midB = B('middle_01_r'), thB = B('thumb_01_r');
  if (handR && ix && pk && midB && thB) {
    const Fd = midB.position.clone(), hs = Fd.length() || 1; Fd.normalize();
    const i1 = ix.position, p1 = pk.position;
    const Ax = gripAxis.clone();      // the axis the poses turn (regalia's measured one for Indra and Yama)
    const N = new THREE.Vector3().crossVectors(Fd, Ax).normalize(); if (N.dot(thB.position.clone().sub(midB.position)) < 0) N.negate();
    const G = RP && Array.isArray(RP.gripLocal) ? new THREE.Vector3().fromArray(RP.gripLocal) : i1.clone().lerp(p1, .5).addScaledVector(N, hs * .22).addScaledVector(Fd, -hs * .11);
    const X = new THREE.Vector3().crossVectors(Ax, N).normalize();
    wGrip = { G, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Ax, N)) };
  }
  if (jewels.prop && jewels.prop.hide) { const hide0 = jewels.prop.hide; jewels.prop.hide = function (on = true) { hide0.call(this, on || propOff); }; }      // a thrown relic coming back must not unhide it
  const WSCALE = 1.3;      // the bodies are authored in true metres; at the game's camera distance a true-size weapon is a stick, so they are drawn 30% larger (reach and damage are the table's)
  model.setWeapon = (id) => {
    if (wMesh) { handR.remove(wMesh.group); wMesh = null; }
    const b = wGrip && id ? buildWeapon(THREE, id, (EL[opts.el] && EL[opts.el].glow) || look.halo || 0xffffff) : null;      // null: the baked relic (or no weapon)
    propOff = !!b; if (jewels.prop && jewels.prop.hide) jewels.prop.hide(false);
    carry = b && WEAPONS[id] ? WEAPONS[id].carry : look.prop ? look.prop.carry : null; wTwo = id && WEAPONS[id] && WEAPONS[id].two || 0;
    if (!b) return;
    handR.updateWorldMatrix(true, false); handR.getWorldScale(_v);      // the weapon is authored in metres: undo whatever scale the hand carries
    b.group.scale.setScalar(WSCALE / (_v.x || 1)); b.group.position.copy(wGrip.G); b.group.quaternion.copy(wGrip.q);
    handR.add(b.group); wMesh = b;
  };
  model.weaponMesh = () => wMesh;
  // the bow, each frame: turned about its grip so the limbs face where he faces and the string is on his side (the fist's own roll is the clip's),
  // and the string pulled to the drawing (left) hand while he draws or holds the aim, else straight between the tips
  const bwY = new THREE.Vector3(0, 1, 0), bwA = new THREE.Vector3(), bwZ = new THREE.Vector3(), bwF = new THREE.Vector3(), bwC = new THREE.Vector3(), bwQ = new THREE.Quaternion(), bwN = new THREE.Vector3();
  function bowFrame(act, t) {
    const g = wMesh.group; g.quaternion.copy(wGrip.q); group.updateMatrixWorld(true);
    bwA.set(0, 1, 0).transformDirection(g.matrixWorld); bwZ.set(0, 0, 1).transformDirection(g.matrixWorld); bwF.set(0, 0, 1).transformDirection(group.matrixWorld);
    bwF.addScaledVector(bwA, -bwF.dot(bwA));
    if (bwF.lengthSq() > 1e-4) { bwF.normalize(); g.quaternion.multiply(bwQ.setFromAxisAngle(bwY, Math.atan2(bwC.crossVectors(bwZ, bwF).dot(bwA), bwZ.dot(bwF)))); g.updateMatrixWorld(true); }
    // the draw: the bend of the limbs; the nock follows the drawing hand while it holds the string, else it hangs where the draw puts it
    const d = act === 'w_bowdraw' ? bowDrawAt(t) : act === 'w_aimbow' ? .1 : act === 'w_draw' ? (t < .3 ? t / .3 : t < .36 ? 1 : 0) : 0, s2 = wMesh.str;
    bwN.copy(s2.rest); bwN.z -= .55 * d;
    if (act === 'w_draw' || act === 'w_aimbow' || act === 'w_bowdraw') { hands[0].getWorldPosition(bwC); g.worldToLocal(bwC); if (bwC.z < s2.rest.z && bwC.distanceTo(s2.rest) < .9) bwN.copy(bwC); }      // only behind the bow, never through it
    setString(THREE, s2, bwN, d, !(act === 'w_loose' || (act === 'w_draw' && t > .33)));      // the arrow is gone from the string once loosed
  }
  const dispose0 = model.dispose; model.dispose = () => { if (wMesh) { handR.remove(wMesh.group); wMesh = null; } dispose0(); };
  if (opts.weapon) model.setWeapon(opts.weapon);
  return model;
}
