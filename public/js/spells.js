// FOURFOLD — gameplay simulation of every ability (no rendering, runs in node).
// See docs/CONTRACT.md 'spells.js' and 'Who simulates what'. Entities are pooled objects; dead ones are
// compacted out before anything else can read the arrays (end of update / onNet / cast / clear).
//
// What the techniques t1..t4, melee and grabs make (docs/MOVES.md sections 2, 3, 5, 8), for vfx and sound:
//  Shots (sp.shots):
//   'whip'      Riptide. Expanding cone on the ground plane: x,y,z (caster's feet), dx,dz (unit axis), r (current reach,
//               grows from r0 to rmax over grow seconds), cone (half angle, radians), age, life. Water.
//   'boulder'   Rock Barrage reuses it. wait > 0: hovering beside Bhumi (x,y,z fixed, no velocity) until wait reaches 0,
//               then it flies ballistically at tx,ty,tz. slot 't3'.
//   'slash'     Blade Fan: five ordinary slashes (slot 't2').
//  Zones (sp.zones):
//   'firetornado' Fire Tornado (tk = 1): moves with vx,vz; r 2.4, h 7. Water (shot, wave, slick, rain) removes it with steam.
//   'telegraph' what = 'pillar' (Flame Pillars, fire), 'spike' (Ice Spikes, water), 'fissure' (Fissure, earth),
//               'vacuum' (Vacuum, wind, r = pull radius). Draw the warning while it lives; the burst happens when it
//               ends ('expire' is not emitted for telegraphs: look for the 'impact' event with the same what).
//   'rain'      Healing Rain: x,y,z (ground), r 5, h 8, life 6.
//   'blaze'     Blaze Aura: attached to its owner (att = fighter id, follows the body), r 2.6, life up to 6; ends early
//               when the owner's status.blaze is back to 0 (a water hit). Also drawn from f.status.blaze.
//   'whirl'     Whirlwind Kick: attached to its owner, r 1.4, life 0.5.
//   'burn'      Phoenix Dive leaves one (r 3, 3 s) where it lands.
//  Constructs (sp.constructs): Frost Stair = 8 'ice' pieces, Stone Stair = 8 'stone' pieces (gid = cast id, rising 0.06 s
//   apart, step k is 0.4*(k+1) m tall above the stair's base). Ice Spikes leave 'ice' pieces 1 x 1.8 x 1, Fissure leaves
//   'rock' stubs 1.2 x 1.4 x 1.2 (each made when its telegraph bursts). Fire melts ice pieces (shots and fire zones).
//  Events (sp.events, {type, el, kind, pow, x,y,z, nx,ny,nz, id, what}):
//   'cast'     every technique: kind = slot ('t1'..'t4') or the shot kind, what = slot. Stone Skin / Zephyr Veil only make this.
//   'impact'   a telegraph burst: kind = what = 'pillar' | 'spike' | 'fissure' | 'vacuum', at the ground.
//   'slam'     Phoenix Dive landing (el fire, kind 'dive') and Earth Slam (el earth, kind 'gslam'), at the ground.
//   'grab'     a catch, at the victim (kind 'grab', what = victim id).
//   'throw'    a release throw, at the victim; what = the thrower's element, kind = 'hurl' | 'gslam'.
//   'heal'     a Healing Rain tick on an allied fighter (any client, local or not), at its chest; what = fighter id.
//   'hit'      kind 'melee' carries pow = k + 1 (1..7) so the blow is known; kind 'throw' for a thrown victim.
//
// Indra (el 'storm') and Yama (el 'shade'), docs/ROUND3.md section 3:
//  Shots:
//   'bolt'      Spark Bolts / Danda Strikes (primary, el storm / shade). A third Spark Bolt has jd (jump damage) and jr.
//   'vajra'     Vajra Throw (heavy, storm, pow 2..3); pow 3 also has jd 13 / jr 8 and stuns. Flies straight like a lance.
//   'danda'     Kaladanda (heavy, shade, pow 2..3); pow 3 marks.
//   'clap'      Thunderclap (special, storm): an expanding shock ring at the caster's feet like 'ring' (r grows r0..rmax over
//               grow seconds) but it cannot be jumped (hits everyone within 3 m of its height). Stuns 0.5.
//   'elephant'  Airavata's Charge (ult, storm): a lane like 'wave' (x,y,z moving with vx,vz; dx,dz unit; r = half width 2.5;
//               h 4; life 1.5 = 30 m). Draw the spectral white elephant at x,y,z facing dx,dz.
//   'arrow'     Rainbow Bow (t2, storm): three arrows, slight gravity (g 8); i = 0..2 is the arrow's place in the spread
//               (shot ids id..id+2): give each a band of the rainbow.
//   'noose'     Pasha (special, shade): a fast line throw, 16 m in 0.4 s from the hand; the first foe caught is rooted and
//               dragged (kb < 0). Draw a rope from the caster's hand to x,y,z.
//  Zones:
//   'stormcloud' Storm Cloud (shape, storm): x,y,z = the ground under it, r 4, h 6 (the cloud floats at y + h), life 7.
//               Rain falls inside r; a strike every second shows as an 'arc' event (kind 'strike').
//   'shock'     Electrified water (storm, owner = the caster of the bolt): r, h 1, life 1.5, hurts foes standing in it.
//   'grasp'     Gate of Naraka's grasping shadows (shade): a segment x,z -> x1,z1 along the gate, r 3, life 9; rid = the gate's
//               gid (it ends when the gate is gone). Foes inside are slowed.
//   'shroud'    Death's Shroud (t4, shade): a dome at the cast point, r 5 (a fire hit burns it smaller), h 4, life 6.
//   'drain'     Soul Drain (t1, shade): attached to its owner (att), life up to 1.5; tgt = the fighter id being drained now
//               ('' none). It lasts while the owner's act is 'drain'. An 'arc' (kind 'drain') each 0.25 s from tgt to owner.
//   'buffalo'   Buffalo Charge (t3, shade): attached, r 1.5, life 1.2: draw the spectral buffalo under the owner.
//   'shadow'    Shadow Walk (move, shade): attached, r 0.8, life 0.5: draw the shadow pool / trail; no gameplay.
//   'telegraph' what = 'judgment' (Final Judgment, shade, r 7, 1 s): the wheel of dharma; the verdict is an 'impact'.
//  Constructs: Gate of Naraka = 6 'gate' pieces (stone-like: lightning chips it, boulders smash it), 110 hp each, 9 s.
//  Events:
//   'arc'      a lightning / drain segment from x,y,z to x1,y1,z1 (extra fields on this event only); kind = 'spark' (Spark Bolt
//              jump, Vajra arc), 'chain' (Chain Lightning, pow = link 1..3), 'strike' (Storm Cloud), 'blink' (Lightning Step
//              start -> end), 'mantle' (Storm Mantle's melee chain and shock-back), 'drop' (Thunder Drop, sky -> ground),
//              'drain' (Soul Drain, victim -> Yama), 'mirror' (Karma Mirror, Yama -> the attacker). what = target id or ''.
//   'impact'   what = 'blink' (Lightning Step burst, at both ends), 'judgment', 'clap'; 'slam' kind 'drop' (Thunder Drop landing).
//   'react'    kind 'conduct' (lightning on a wet or chilled fighter: x1.25, draw a spark burst at x,y,z), 'shock' (water
//              electrified), 'strike', 'burnaway' (fire ate the edge of a shroud), from host decisions as before.
//   'heal'     also Soul Drain (kind 'drain'), Death's Shroud (kind 'shroud') and Grip of Judgment (kind 'grab') on Yama.
//  Rules: lightning (any el 'storm' damage) to a wet or chilled target is x1.25 ("conducts"). Statuses the controller owns,
//   passed in info.status: mark (seconds, +20% taken), root (seconds, cannot move); read from f.status: mantle, mirror.
//   Karma Mirror and Storm Mantle answer on the victim's client: a 'cast' {ret: 1, w: 'mirror'|'mantle', v: attacker, dmg}
//   that the attacker's own client applies (kind 'mirror' / 'mantle'; these never answer back, so two mirrors cannot loop).
//  Reactions: lightning through a slick, rain, geyser or an arena pool electrifies it ('shock' zone); a storm shot does x1.5
//   to constructs; a fire shot through a shroud burns 1.5 m off its radius (not below 2); storm + water shots tie into 'shock'.
//  Who decides: Storm Cloud strikes are the host's (clash 'strike', hv = [target id]); chains and jumps are chosen by the
//   caster's (or the first victim's) client, nearest by distance then id, and checked again by each target's own client.
//
// Round 4 (docs/ROUND4.md sections 1..6, 9):
//  Melee k 7..15 (Breaker .. Ram, elements.js MELEE). The cast carries cn (the attacker's combo count before the blow).
//   The victim's client keeps its own count per attacker (hits at most 2 s apart) and scales: hit 6..9 x0.8, 10 on x0.6;
//   after 10 it bursts free (status.inv 0.4, the attacker pushed back), event 'burst'. It answers every melee blow that
//   lands with a 'hit' {mh: 1, sid: cast id, f: victim, by: attacker, v, k, cn: hits so far, d: damage taken, bst}, so
//   every client gets a 'hit' event kind 'melee' with by, cn and d (hit events carry by / cn / d where known: melee and shots).
//   k 9 (Signature) uses EL[el].combo.sig and leaves a 'sig' zone (cosmetic, what = el, life 0.9) in front of the
//   attacker for vfx; k 14 (Meteor) leaves a telegraph what 'mshock' where the foe will land (the attacker's view).
//  Wrath: cast keys 'rage' (shot kind 'awaken': a ring like 'clap', r 7) and 'wrath' (one cast, up to 2 strikes: e.w =
//   [tx, ty, tz, sx, sy, sz] per strike, e.wv = target ids, e.sx..sz = the first source). Accepted while the caster's
//   status.rage > 0, at most once per 1.2 s per caster. Kinds: shots 'serpent' (Agni: homing at tgt, flies through walls),
//   'rubble' (Bhumi: hovers at the pile for wait, then a ballistic rock); zones 'spout' (Varuna), 'skybolt' (Indra),
//   'preta' (Yama): a mark for dl seconds, then the strike (z.k = 1 once struck); 'twister' (Vayu: chases tgt at 7 m/s,
//   pulls, 5 / s). Zones and shots of the wrath keep sx, sy, sz (the source in the arena) for drawing.
//   Damage dealt by a fighter with status.rage > 0 is x1.3, taken by one is x0.7 (every hurt goes through hurt()).
//   While a Varuna rages his foes get wet 1 every 3 s.
//  Finishers: spells.finish(f, victimId) (or grab(f, { fin: 1, v })) sends a 'cast' {fin: 1, v}; the victim's client
//   checks it (hp <= FIN_HP, alive, not invulnerable, 3.5 m, the match setting finishers) and calls v.onFin(attackerId,
//   el, finisher) (false refuses), then answers {fack: 1}; the attacker's client calls a.onFinAck(victimId, el, finisher).
//   At finisher.hit seconds the victim's client hurts it by its remaining health, kind 'finisher'. Events: 'fin' (at the
//   victim, el = attacker's element, what = victim id, pow = the element's index in ELEMENTS).
//  Props (ctx.arena.destruct = D, or the old breakables when absent): the host decides every shot, blast, melee blow, zone
//   tick and ultimate on a prop and sends clash 'smash' with bk = [id, dmg, ix, iy, iz, dx, dz, elIndex] per prop (old
//   breakables: [index, dmg]); every client calls D.hit. Toppling props land as a host clash 'topple' (a strip hit, 18,
//   knock-down); burning props are 'burn' zones made by the host (clash 'ignite'). sync carries D.state(); clear() resets D,
//   and every client clears itself when the match goes to 'countdown' (round start).
//  Indra's ultimate is a ride: zone 'airavata' attached to him (r 2.6, hits each foe once), like 'buffalo'.
import { GRAVITY, raycast } from './physics.js';
import { ELEMENTS, BEATS, EL, SLOTS, MELEE, MELEE_EL, MAXHP, FIN_HP, CAST_KEYS } from './elements.js';
import { effBlow, reachOf, validWeapon, bowOf } from './weapons.js';      // ROUND8: the weapon is the CASTER's own record (f.weapon), never a field of the cast

export const MAX_SHOTS = 160, MAX_PIECES = 120, MAX_ZONES = 60;
export const OWNER_PIECES = 36, OWNER_ZONES = 24;    // per fighter, so one spammer cannot crowd everyone else out
export const SHOT_G = GRAVITY;                    // boulders fall with the same gravity as fighters
const RESERVE = 16;                               // ids reserved per cast (first id = the cast id)
const SUB = 0.35;                                 // longest shot sub-step, metres
const RISE = 0.35, SINK = 0.3;                    // construct growth / shrink seconds
const PROJ = { bolt: 1, lance: 1, orb: 1, boulder: 1, slash: 1, gust: 1, vajra: 1, danda: 1, arrow: 1, rubble: 1 };
const ZONE_KINDS = ['fireline', 'burn', 'steam', 'mud', 'slick', 'dust', 'updraft', 'cyclone', 'firetornado', 'tempest',
  'telegraph', 'geyser', 'fist', 'trail', 'surfer', 'ram', 'gust', 'rain', 'blaze', 'whirl',
  'stormcloud', 'shock', 'grasp', 'shroud', 'drain', 'buffalo', 'shadow', 'airavata', 'spout', 'twister', 'skybolt', 'preta', 'sig'];
const ATTACHED = { trail: 1, surfer: 1, ram: 1, whirl: 1, drain: 1, buffalo: 1, shadow: 1, airavata: 1 };      // ride on a fighter for a moment: never synced
const NOSYNC = { spout: 1, twister: 1, skybolt: 1, preta: 1, sig: 1 };      // a second or four of wrath: a late joiner does without
const REACT_ZONES = ['steam', 'mud', 'dust', 'burn', 'slick', 'shock'];
const PIECE_KINDS = ['stone', 'ice', 'pillar', 'rock', 'gate'];
const WHATS = ['geyser', 'meteor', 'fist', 'tempest', 'pillar', 'spike', 'fissure', 'vacuum', 'judgment', 'mshock'];
const CLASH_WHAT = ['beat', 'tie', 'steam', 'firestorm', 'molten', 'mud', 'sleet', 'dust', 'firetornado', 'melt', 'chip',
  'smash', 'boost', 'douse', 'strike', 'shock', 'burnaway', 'topple', 'ignite'];
const COMBO_GAP = 2, BURST_N = 10, BURST_INV = 0.4, BURST_PUSH = 10;      // a combo: hits at most 2 s apart; 10 hits and the victim bursts free
const MSHOCK = (MELEE.find((m) => m.shock) || {}).shock, SIGM = MELEE.find((m) => m.sig);
const FIN_REACH = 3.5;
export const TOPPLE = { dmg: 18, down: 1, halfW: 1.1 };      // a toppled trunk landing on fighters (docs/ROUND4.md section 6)
const WOOD = { tree: 1, stall: 1, cart: 1, crate: 1 };
const PROP_X = { earth: 2, storm: 1.25 };      // damage to props by element (fire against wood x2)
const WATERZ = { slick: 1, rain: 1, geyser: 1 };      // lightning electrifies these
const CONDUCT = 1.25, SLACK = 3;                       // SLACK: metres of lag a target's own client allows on a chain or jump
const RET_MAX = 60, RET_WIN = 5;                      // a mirror / mantle sender may hand back at most 60 damage per 5 s
const VERDICTS = ['hit', 'guard', 'reflect', 'pass'];
// which element a zone counts as in reactions (tempest, telegraphs, emitters do not react)
const ZEL = { burn: 'fire', fireline: 'fire', firetornado: 'fire', slick: 'water', geyser: 'water', mud: 'earth', dust: 'earth',
  updraft: 'wind', cyclone: 'wind', steam: 'steam', rain: 'water' };
const FIREZ = { burn: 1, fireline: 1, firetornado: 1, blaze: 1 };     // zones that melt ice
const ST_BURN15 = { burn: 1.5 }, ST_BURN2 = { burn: 2 }, ST_CHILL = { chill: 2.5 };
const COS30 = Math.cos(Math.PI / 6);
const GRAB_REACH = 2.4, GRAB_COS = Math.cos(Math.PI / 6), GRAB_SLACK = 0.9, GRAB_SLACK_COS = Math.cos(Math.PI / 4), HOLD_MAX = 1.8;      // > the victim's 1.7 s safety: a throw that left in time still lands after a slow round trip

const fin = Number.isFinite;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const okId = (v) => Number.isInteger(v) && v >= 0 && v < 1e13;
const okStr = (v) => typeof v === 'string' && v.length <= 64;
const okEl = (v) => typeof v === 'string' && ELEMENTS.indexOf(v) >= 0;
const okTeam = (v) => Number.isInteger(v) && v >= -1 && v <= 64;
const arr = (a) => Array.isArray(a) && a.length <= 64;
const num = (v, lo, hi) => fin(v) && v >= lo && v <= hi;

function ringSet(n) {
  const s = new Set(), q = new Array(n); let i = 0;
  return {
    has: (k) => s.has(k),
    add(k) { if (s.has(k)) return; const o = q[i]; if (o !== undefined) s.delete(o); q[i] = k; i = (i + 1) % n; s.add(k); },
  };
}

// distance² from (px,pz) to the segment (ax,az)-(bx,bz) on the ground plane
function segD2(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
  let t = l2 > 1e-9 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0; t = clamp(t, 0, 1);
  const dx = px - ax - vx * t, dz = pz - az - vz * t;
  return dx * dx + dz * dz;
}

// launch velocity that lands a boulder exactly on (tx,ty,tz): flight time grows with distance
export function ballistic(ox, oy, oz, tx, ty, tz, out) {
  const dx = tx - ox, dz = tz - oz, dh = Math.sqrt(dx * dx + dz * dz), T = 0.35 + dh / 30;
  out.vx = dx / T; out.vz = dz / T; out.vy = (ty - oy + 0.5 * SHOT_G * T * T) / T; out.T = T;
  return out;
}

export function createSpells(ctx) {
  const shots = [], constructs = [], zones = [], events = [];
  const shotPool = [], zonePool = [], piecePool = [], evPool = [], locals = [], cand = [];
  const castSeen = ringSet(4096), clashSeen = ringSet(2048), gone = ringSet(8192);
  const counters = new Map();
  const held = new Map(), ackSeen = ringSet(1024), mine = new Map();      // mine: grab id -> victim id, for grabs made here    // held: victim id (simulated here) -> {by, g (grab id), t} after we accepted a grab
  let hostSeq = Math.floor(Math.random() * 1e6) * 1000, clashSeq = Math.floor(Math.random() * 1e9), dotAcc = 0;
  const ray = { dist: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, c: null };
  const bal = { vx: 0, vy: 0, vz: 0, T: 0 };
  const st = { burn: 0, wet: 0, chill: 0, freeze: 0, stun: 0, down: 0, slow: 0, mark: 0, root: 0 };
  const retBudget = new Map();      // sender id -> {t, sum}: what one mirror / mantle has handed back lately
  const stTmp = { burn: 0, wet: 0, chill: 0 };
  const info = { by: '', el: '', kind: '', sid: 0, status: st };
  const combos = new Map();        // victim id + '|' + attacker id -> {n, t}: the combo count the victim's client keeps
  const fins = new Map(), finMine = new Map(), finAsk = new Map();      // fins: victim id (simulated here) -> {by, el, id, t, done}; finMine: fin cast id -> victim id
  const wrathT = new Map(), rageT = new Map(), rainT = new Map();      // caster id -> last accepted time; victim id -> next Varuna rain soak
  const pend = [], fallSeen = new Map(), fallDue = [], burnZ = new Map();      // host: prop hits this frame; topples seen / due; burning prop -> zone id
  let lastPhase = '', propTick = 0;

  const now = () => (ctx.now ? ctx.now() : ctx.net.now());
  const D = () => ctx.arena.destruct || null;
  const finOn = () => { const s = ctx.match && ctx.match.state && ctx.match.state.settings; return !(s && s.finishers === false); };
  // a remote fighter's wrath counts only inside the time of an awakening this client accepted (a client cannot just
  // claim status.rage); fighters simulated here are trusted
  const raging = (f) => {
    if (!(f && f.status && f.status.rage > 0)) return false;
    if (f.local) return true;
    const W = rageT.get(f.id), R = EL[f.el] && EL[f.el].rage;
    return !!(W && now() - W.t <= ((R && R.time) || 12) + 1);
  };
  const isHost = () => !!(ctx.net && ctx.net.isHost());
  const teams = () => !!(ctx.match && ctx.match.state && ctx.match.state.mode === 'teams');
  const fighters = () => ctx.fighters || [];
  const send = (t, d) => { if (ctx.net) ctx.net.ev(t, d); };
  const hostId = () => 1e10 + (hostSeq++ % 1e9);
  function ground(x, z, fromY) { const g = ctx.arena.groundAt ? ctx.arena.groundAt(x, z, fromY) : -Infinity; return fin(g) ? g : NaN; }
  function okPos(x, y, z) {
    const B = ctx.arena.bounds;
    return fin(x) && fin(y) && fin(z) && y > -100 && y < 200 && (!B || (x > B.x0 - 40 && x < B.x1 + 40 && z > B.z0 - 40 && z < B.z1 + 40));
  }
  function hostile(owner, team, f) {
    if (f.id === owner) return false;
    if (owner === '') return true;
    return !(teams() && f.team === team);
  }
  function byId(id) { const F = fighters(); for (let i = 0; i < F.length; i++) if (F[i].id === id) return F[i]; return null; }
  // the relay stamps every event with its sender: a fighter is spoken for by its own client, a bot by the host
  function ownerOk(fid, from) {
    if (from === undefined) return true;                  // applied locally (or a test without a relay)
    if (fid === from) return true;
    const f = byId(fid), hid = ctx.net && ctx.net.hostId;
    if (!((f && f.bot) || (typeof fid === 'string' && fid.startsWith('bot')))) return false;
    return hid === undefined || hid === null || from === hid;
  }

  // ---------- events (pooled; the lead sets events.length = 0) ----------
  function emit(type, el, kind, pow, x, y, z, nx, ny, nz, id, what) {
    if (events.length >= 512) return null;
    let e = evPool[events.length];
    if (!e) { e = {}; evPool[events.length] = e; }
    e.type = type; e.el = el; e.kind = kind; e.pow = pow; e.x = x; e.y = y; e.z = z; e.nx = nx; e.ny = ny; e.nz = nz; e.id = id; e.what = what;
    e.by = ''; e.cn = 0; e.d = 0;
    events.push(e);
    return e;
  }

  // ---------- statuses / hurting ----------
  function clearSt() { st.burn = st.wet = st.chill = st.freeze = st.stun = st.down = st.slow = st.mark = st.root = 0; }
  function addSt(src) { if (src) for (const k in src) if (k in st && src[k] > st[k]) st[k] = src[k]; }
  // every hurt goes through here: lightning conducts on a wet or chilled body, and Karma Mirror hands back a share of
  // what the victim really lost (its own client measures the health before and after)
  function hurt(f, dmg, kx, ky, kz, by, el, kind, sid) {
    const s0 = f.status;
    if (el === 'storm' && dmg > 0 && s0 && (s0.wet > 0 || s0.chill > 0)) {
      dmg = Math.round(dmg * CONDUCT * 10) / 10;
      if (kind !== 'dot' && f.b) emit('react', 'storm', 'conduct', 1, f.b.x, f.b.y + 1.1, f.b.z, 0, 1, 0, sid, 'conduct');
    }
    dmg = wrathK(f, dmg, by, kind);
    info.by = by; info.el = el; info.kind = kind; info.sid = sid; info.status = st;
    const h0 = f.hp, v = (f.hurt && f.hurt(dmg, kx, ky, kz, info)) || 'hit';
    took = fin(h0) && fin(f.hp) ? Math.max(0, h0 - f.hp) : 0;
    mirrored(f, h0, by, kind);
    return v;
  }
  let took = 0;      // what the last hurt really cost (the victim's own client measures it)
  // wrath: x1.3 dealt by a raging attacker (as this client sees his status), x0.7 taken while raging; a finisher is exact
  function wrathK(f, dmg, by, kind) {
    if (!(dmg > 0) || kind === 'finisher' || kind === 'awaken') return dmg;      // the awakening ring itself is plain
    const R = EL.fire.rage; let k = 1;
    if (typeof by === 'string' && by && by !== f.id && raging(byId(by))) k *= R.dealt;
    if (raging(f)) k *= R.taken;
    return k === 1 ? dmg : Math.round(dmg * k * 10) / 10;
  }
  function mirrored(f, h0, by, kind) {
    if (kind === 'mirror' || kind === 'mantle' || typeof by !== 'string' || !by || by === f.id || !f.local || f.el !== 'shade') return;
    const s = f.status; if (!s || !(s.mirror > 0) || !fin(h0) || !fin(f.hp)) return;
    const took = h0 - f.hp; if (took > 0.05) answer(f, by, 'mirror', took * EL.shade.t2.share);
  }
  function emitArc(el, kind, pow, x, y, z, x1, y1, z1, id, what) {
    const e = emit('arc', el, kind, pow, x, y, z, 0, 1, 0, id, what);
    if (e) { e.x1 = x1; e.y1 = y1; e.z1 = z1; }
  }
  // chest height of a fighter (or a point) for arcs
  const chestY = (f) => f.b.y + 1.15;
  // the fighter nearest to (x, z) within r that is hostile to owner, alive and not skipped; ties by id: every client agrees
  function nearestFoe(x, y, z, r, owner, team, skip) {
    const F = fighters(); let best = null, bd = Infinity;
    for (let i = 0; i < F.length; i++) {
      const g = F[i]; if (g.alive === false || !g.b || !hostile(owner, team, g) || (skip && skip.indexOf(g.id) >= 0)) continue;
      const d = Math.hypot(g.b.x - x, g.b.z - z); if (d > r + g.b.r || Math.abs(g.b.y - y) > 4) continue;
      if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && best && g.id < best.id)) { bd = d; best = g; }
    }
    return best;
  }
  // everything hostile and local within r of a point (distance to the body's vertical segment)
  function blast(x, y, z, r, dmg, kb, ky, el, kind, owner, team, stSrc, sid, skip) {
    const F = fighters(); let n = 0;
    if (dmg > 0 && isHost()) propsNear(x, y, z, r, dmg, el, owner);
    for (let i = 0; i < F.length; i++) {
      const f = F[i]; if (!f.local || f.alive === false || f.id === skip || !hostile(owner, team, f)) continue;
      const b = f.b, dx = b.x - x, dz = b.z - z, dy = y < b.y ? b.y - y : y > b.y + b.h ? y - b.y - b.h : 0, R = r + b.r;
      if (dx * dx + dz * dz + dy * dy > R * R) continue;
      const dh = Math.sqrt(dx * dx + dz * dz), ux = dh > 0.01 ? dx / dh : 0, uz = dh > 0.01 ? dz / dh : 0, k = kb < 0 ? kb * Math.min(1, dh / 3) : kb;      // a pull eases off near the centre
      clearSt(); addSt(stSrc);
      hurt(f, dmg, ux * k, ky, uz * k, owner, el, kind, sid);
      emit('hit', el, kind, 1, b.x, b.y + 1, b.z, -ux, 0, -uz, sid, kind); n++;
    }
    return n;
  }

  // ---------- pools ----------
  function newShot() {
    const s = shotPool.pop() || {};
    s.id = 0; s.el = 'fire'; s.kind = 'bolt'; s.owner = ''; s.team = -1; s.pow = 1; s.x = s.y = s.z = 0; s.vx = s.vy = s.vz = 0;
    s.r = 0.3; s.age = 0; s.life = 1; s.dmg = 0; s.kb = 0; s.g = 0; s.molten = 0; s.lit = 0; s.boosted = 0; s.splash = 0; s.sdmg = 0;
    s.mask = 0; s.dead = false; s.st = null; s.slot = ''; s.rc = 0; s.lz = 0; s.dx = 0; s.dz = 0; s.r0 = 0; s.rmax = 0; s.grow = 0;
    s.h = 0; s.vis = 0; s.vsBuild = 1; s.x0 = s.y0 = s.z0 = 0; s.wait = 0; s.tx = s.ty = s.tz = 0; s.cone = 0; s.ky = 0; s.jd = 0; s.jr = 0; s.wz = 0; s.i = 0;
    s.tgt = ''; s.sx = s.sy = s.sz = 0; s.turn = 0; s.pm = null; s.bw = 0;
    return s;
  }
  function newZone() {
    const z = zonePool.pop() || {};
    z.id = 0; z.kind = 'burn'; z.base = 'burn'; z.el = 'fire'; z.owner = ''; z.team = -1; z.x = z.y = z.z = 0; z.x1 = z.z1 = 0; z.r = 1; z.h = 1;
    z.age = 0; z.life = 1; z.pow = 1; z.what = ''; z.rid = 0; z.att = ''; z.af = null; z.k = 0; z.vx = z.vz = 0; z.mask = 0; z.dmg = 0;
    z.st = null; z.dead = false; z.hidden = false; z.molten = 0; z.tk = 0; z.ky = 0; z.heal = 0; z.sec = false; z.tgt = ''; z.seen = 0;
    z.dl = 0; z.sx = z.sy = z.sz = 0; z.pull = 0; z.pm = null;
    return z;
  }
  function liveCount(a) { let n = 0; for (let i = 0; i < a.length; i++) if (!a[i].dead) n++; return n; }
  function oldest(a, owner) {
    let b = null;
    for (let i = 0; i < a.length; i++) { const e = a[i]; if (e.dead || (owner !== null && e.owner !== owner)) continue; if (!b || e.age > b.age || (e.age === b.age && e.id < b.id)) b = e; }
    return b;
  }
  function ownCount(a, owner) { let n = 0; for (let i = 0; i < a.length; i++) if (!a[i].dead && a[i].owner === owner) n++; return n; }
  function makeRoom(a, max, owner, kill, per) {
    if (per && owner) while (ownCount(a, owner) >= per) { const v = oldest(a, owner); if (!v) break; kill(v); }
    while (liveCount(a) >= max) { const v = oldest(a, owner) || oldest(a, null); if (!v) break; kill(v); }
  }
  function compact(a, pool) {
    for (let i = a.length - 1; i >= 0; i--) if (a[i].dead) { pool.push(a[i]); const last = a.pop(); if (i < a.length) a[i] = last; }
  }
  function compactAll() { compact(shots, shotPool); compact(zones, zonePool); compact(constructs, piecePool); }
  function findIn(a, id) { for (let i = 0; i < a.length; i++) if (!a[i].dead && a[i].id === id) return a[i]; return null; }
  const findShot = (id) => findIn(shots, id), findZone = (id) => findIn(zones, id), findPiece = (id) => findIn(constructs, id);
  const exists = (id) => gone.has(id) || findShot(id) || findZone(id) || findPiece(id);

  function killShot(s) { s.dead = true; }
  function killZone(z) { z.dead = true; }
  function killPiece(p) {
    p.dead = true;
    const C = ctx.arena.colliders, i = C.indexOf(p.col);
    if (i >= 0) C.splice(i, 1);
  }

  function mkShot(id, el, kind, owner, team, pow, x, y, z, vx, vy, vz, r, life, dmg, kb) {
    if (exists(id)) return null;
    makeRoom(shots, MAX_SHOTS, owner, killShot);
    const s = newShot();
    s.id = id; s.el = el; s.kind = kind; s.owner = owner; s.team = team; s.pow = pow; s.x = s.x0 = x; s.y = s.y0 = y; s.z = s.z0 = z;
    s.vx = vx; s.vy = vy; s.vz = vz; s.r = r; s.life = life; s.dmg = dmg; s.kb = kb;
    shots.push(s);
    return s;
  }
  function mkZone(id, kind, el, owner, team, x, y, z, r, h, life, what = '') {
    if (exists(id)) return null;
    makeRoom(zones, MAX_ZONES, owner, killZone, OWNER_ZONES);
    const o = newZone();
    o.id = id; o.kind = o.base = kind; o.el = el; o.owner = owner; o.team = team; o.x = x; o.y = y; o.z = z; o.r = r; o.h = h; o.life = life; o.what = what;
    if (kind === 'burn') { o.dmg = 1.5; o.st = ST_BURN15; }
    else if (kind === 'dust') o.dmg = 0.75;
    else if (kind === 'cyclone') o.dmg = 2;
    else if (kind === 'firetornado') { o.dmg = 2; o.st = ST_BURN2; }
    else if (kind === 'trail' || kind === 'surfer') o.hidden = true;
    else if (kind === 'blaze') { o.dmg = EL.fire.t4.dmg; o.st = EL.fire.t4.status; }
    else if (kind === 'rain') { o.heal = EL.water.t4.heal; o.st = EL.water.t4.status; }
    else if (kind === 'shock') o.dmg = 2;
    else if (kind === 'shroud') { o.dmg = EL.shade.t4.dps; o.heal = EL.shade.t4.heal; }
    else if (kind === 'drain') o.dmg = EL.shade.t1.dmg;
    else if (kind === 'buffalo') { const A = EL.shade.t3; o.dmg = A.dmg; o.pow = A.kb; o.ky = A.ky; }
    else if (kind === 'airavata') { const A = EL.storm.ult; o.dmg = A.dmg; o.pow = A.kb; o.ky = A.ky; }
    else if (kind === 'twister') { const A = EL.wind.wrath; o.dmg = A.dps / 4; o.pull = A.pull; }      // a tick is a quarter second
    zones.push(o);
    if (!o.hidden) emit('spawn', el, kind, 1, x, y, z, 0, 1, 0, id, kind === 'telegraph' ? what : kind);
    return o;
  }
  function mkPiece(id, gid, el, kind, owner, team, x, y, z, w, h, d, hp, life, delay) {
    if (exists(id)) return null;
    makeRoom(constructs, MAX_PIECES, owner, killPiece, OWNER_PIECES);
    const p = piecePool.pop() || { col: { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, off: true, piece: null } };
    p.id = id; p.gid = gid; p.el = el; p.kind = kind; p.owner = owner; p.team = team; p.x = x; p.y = y; p.z = z; p.w = w; p.h = h; p.d = d;
    p.hp = p.maxHp = hp; p.age = 0; p.life = life; p.delay = delay; p.rise = 0; p.dead = false;
    const c = p.col; c.x0 = x - w / 2; c.x1 = x + w / 2; c.z0 = z - d / 2; c.z1 = z + d / 2; c.y0 = y; c.y1 = y; c.off = true; c.piece = p;
    ctx.arena.colliders.push(c);
    constructs.push(p);
    emit('spawn', el, kind, 1, x, y, z, 0, 1, 0, id, 'construct');
    return p;
  }
  function breakPiece(p) {
    if (p.dead) return;
    gone.add(p.id);
    emit('break', p.el, p.kind, 1, p.x, p.y + p.h * p.rise * 0.5, p.z, 0, 1, 0, p.id, p.kind);
    killPiece(p);
  }

  // ---------- ids ----------
  function nextCastId(f) {
    let c = counters.get(f.id);
    if (c === undefined || c > 1e6 - 2 * RESERVE) c = Math.floor(Math.random() * 500000);
    counters.set(f.id, c + RESERVE);
    return (f.num | 0) * 1e6 + c;
  }

  // ---------- casting ----------
  function cast(f, slot, o) {
    if (!f || !f.b || !EL[f.el] || (SLOTS.indexOf(slot) < 0 && CAST_KEYS.indexOf(slot) < 0)) return 0;
    o = o || {};
    if (slot === 'wrath' && !wrathTargets(f, o)) return 0;
    const el = f.el, A = EL[el][slot], b = f.b;
    const cy = Math.cos(f.pitch || 0);
    let dx = fin(o.dx) ? o.dx : Math.sin(f.yaw || 0) * cy, dy = fin(o.dy) ? o.dy : Math.sin(f.pitch || 0), dz = fin(o.dz) ? o.dz : Math.cos(f.yaw || 0) * cy;
    const ox = fin(o.ox) ? o.ox : b.x, oy = fin(o.oy) ? o.oy : b.y + 1.4, oz = fin(o.oz) ? o.oz : b.z;
    let l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; dx /= l; dy /= l; dz /= l;
    let tx = fin(o.tx) ? o.tx : ox + dx * 60, ty = fin(o.ty) ? o.ty : oy + dy * 60, tz = fin(o.tz) ? o.tz : oz + dz * 60;
    // shots fly from the hand straight at the aim point: exactly where the crosshair points
    const ax = tx - ox, ay = ty - oy, az = tz - oz, al = Math.sqrt(ax * ax + ay * ay + az * az);
    if (al > 0.5 && ax * dx + ay * dy + az * dz > 0) { dx = ax / al; dy = ay / al; dz = az / al; }
    const id = nextCastId(f);
    const e = { id, f: f.id, n: f.num | 0, team: Number.isInteger(f.team) ? f.team : -1, el, s: slot, ts: now(),
      x: b.x, y: b.y, z: b.z, ox, oy, oz, dx, dy, dz, tx, ty, tz, pow: clamp(o.pow | 0, 1, 3), k: clamp(o.n | 0, 0, 2) };
    if (slot === 'primary' && fin(o.dr) && o.dr >= 0) e.dr = Math.round(clamp(o.dr, 0, 1) * 100) / 100;      // a drawn bow: how far (BOW_SHOT)
    if (A.range) {                                // placed things: clamp to range, measured from the feet
      const hx = e.tx - b.x, hz = e.tz - b.z, d = Math.sqrt(hx * hx + hz * hz);
      if (d > A.range) { const k = A.range / d; e.tx = b.x + hx * k; e.tz = b.z + hz * k; const g = ground(e.tx, e.tz, Math.max(e.ty, b.y) + 2); e.ty = fin(g) ? g : b.y; }
    }
    if (slot === 'shape' && el === 'earth') {
      const ds = Math.hypot(e.tx - b.x, e.tz - b.z);
      if (ds <= A.selfR) { e.sub = 'pillar'; e.px = b.x; e.pz = b.z; const g = ground(b.x, b.z, b.y + 0.3); e.py = fin(g) ? g : b.y; }
      else {
        let foe = null, best = A.selfR;
        const F = fighters();
        for (let i = 0; i < F.length; i++) {
          const g = F[i]; if (g.alive === false || !hostile(f.id, e.team, g)) continue;
          const d = Math.hypot(g.b.x - e.tx, g.b.z - e.tz); if (d < best) { best = d; foe = g; }
        }
        if (foe) { e.sub = 'launch'; e.px = foe.b.x; e.pz = foe.b.z; const g = ground(foe.b.x, foe.b.z, foe.b.y + 0.3); e.py = fin(g) ? g : foe.b.y; }
        else { e.sub = 'wall'; e.pc = wallLayout(e, A); }
      }
    } else if (slot === 'shape' && (el === 'water' || el === 'shade')) e.pc = wallLayout(e, A);
    else if (slot === 't1' && el === 'storm') e.ch = chainPick(e, A);
    else if (slot === 't1' && el === 'shade' && okStr(o.v) && o.v !== f.id) e.dv = o.v;      // Soul Drain: the foe the controller locked on
    else if (slot === 't1' && (el === 'water' || el === 'earth')) e.pc = stairLayout(e, A);
    else if (slot === 't2' && (el === 'water' || el === 'earth')) e.pc = lineLayout(e, A);
    else if (slot === 'wrath') { e.w = wT.slice(); e.wv = wV.slice(); e.sx = e.w[3]; e.sy = e.w[4]; e.sz = e.w[5]; }
    if (!applyCast(e, 0)) return 0;      // a wrath strike out of turn (or without wrath) is not sent either
    send('cast', e);
    compactAll(); flushProps();
    return id;
  }
  // the wrath strikes the controller asks for: o.targets = [{ v, tx, ty, tz, sx, sy, sz }] (up to wrath.n), or one strike
  // given in o itself (v = target id, tx.. = where it stands, sx.. = the source the caster chose; no source: his halo)
  const wT = [], wV = [];
  function wrathTargets(f, o) {
    const A = EL[f.el].wrath, list = Array.isArray(o.targets) ? o.targets : [o];
    wT.length = 0; wV.length = 0;
    for (let i = 0; i < list.length && wV.length < A.n; i++) {
      const q = list[i]; if (!q) continue;
      const g = okStr(q.v) && q.v ? byId(q.v) : null;
      const tx = fin(q.tx) ? q.tx : g && g.b ? g.b.x : NaN, ty = fin(q.ty) ? q.ty : g && g.b ? g.b.y : NaN, tz = fin(q.tz) ? q.tz : g && g.b ? g.b.z : NaN;
      if (!fin(tx) || !fin(ty) || !fin(tz)) continue;
      const own = !(fin(q.sx) && fin(q.sy) && fin(q.sz));
      wT.push(r3(tx), r3(ty), r3(tz), r3(own ? f.b.x : q.sx), r3(own ? f.b.y + 2.2 : q.sy), r3(own ? f.b.z : q.sz));
      wV.push(okStr(q.v) ? q.v : '');
    }
    return wV.length > 0;
  }

  // Chain Lightning, on the caster's client: the foe nearest the crosshair ray (within reach, a clear line), then up to
  // two more, each the nearest to the last link (distance, then id). Out: fighter ids.
  function chainPick(e, A) {
    const F = fighters(), out = []; let first = null, bp = Infinity;
    for (let i = 0; i < F.length; i++) {
      const g = F[i]; if (g.alive === false || !g.b || !hostile(e.f, e.team, g)) continue;
      const p = rayOff(e, g); if (p < 0 || p > A.aimR + g.b.r) continue;
      if (Math.hypot(g.b.x - e.x, g.b.z - e.z) > A.reach + g.b.r || walled(e.x, e.y, e.z, g.b)) continue;
      if (p < bp - 1e-9 || (Math.abs(p - bp) <= 1e-9 && first && g.id < first.id)) { bp = p; first = g; }
    }
    if (!first) return out;
    out.push(first.id);
    let last = first;
    while (out.length < A.dmg.length) {
      const n = nearestFoe(last.b.x, last.b.y, last.b.z, A.jumpR, e.f, e.team, out); if (!n) break;
      out.push(n.id); last = n;
    }
    return out;
  }
  // how far a fighter's chest is from the cast's aim ray (-1 when behind the hand)
  function rayOff(e, g) {
    const px = g.b.x - e.ox, py = chestY(g) - e.oy, pz = g.b.z - e.oz, t = px * e.dx + py * e.dy + pz * e.dz;
    if (t < 0) return -1;
    return Math.hypot(px - e.dx * t, py - e.dy * t, pz - e.dz * t);
  }

  // 6 one-metre pieces across the aim direction, straight when the aim is near an axis, a staircase on a
  // diagonal; each sits on the ground under it; a piece that would bury a fighter by > 0.2 m is skipped
  function wallLayout(e, A) {
    let hx = e.tx - e.x, hz = e.tz - e.z, l = Math.sqrt(hx * hx + hz * hz);
    if (l < 0.3) { hx = e.dx; hz = e.dz; l = Math.sqrt(hx * hx + hz * hz); }
    if (l < 1e-6) { hx = 0; hz = 1; l = 1; }
    hx /= l; hz /= l;
    let px = -hz, pz = hx;
    if (Math.abs(px) < 0.26) { px = 0; pz = pz < 0 ? -1 : 1; } else if (Math.abs(pz) < 0.26) { pz = 0; px = px < 0 ? -1 : 1; }
    const m = Math.max(Math.abs(px), Math.abs(pz)), step = 1 / m, alongX = Math.abs(px) >= Math.abs(pz);
    const w = alongX ? 1 : A.thick, d = alongX ? A.thick : 1, out = [];
    const F = fighters();
    for (let i = 0; i < 6; i++) {
      const cx = e.tx + px * (i - 2.5) * step, cz = e.tz + pz * (i - 2.5) * step;
      const gy = ground(cx, cz, e.ty + 1.5);
      if (!fin(gy)) continue;
      let blocked = false;
      for (let j = 0; j < F.length && !blocked; j++) {
        const b = F[j].b; if (F[j].alive === false || !b) continue;
        const ox = Math.min(cx + w / 2, b.x + b.r) - Math.max(cx - w / 2, b.x - b.r);
        const oz = Math.min(cz + d / 2, b.z + b.r) - Math.max(cz - d / 2, b.z - b.r);
        const oy = Math.min(gy + A.h, b.y + b.h) - Math.max(gy, b.y);
        if (oy > 0 && Math.min(ox, oz) > 0.2) blocked = true;
      }
      if (!blocked) out.push(cx, gy, cz, w, A.h, d);
    }
    return out;
  }

  // does a box (centre x,z, size w,d, from gy to top) bury a fighter? (feet inside it by more than a step)
  function buries(cx, cz, w, d, gy, top) {
    const F = fighters();
    for (let j = 0; j < F.length; j++) {
      const b = F[j].b; if (F[j].alive === false || !b) continue;
      const ox = Math.min(cx + w / 2, b.x + b.r) - Math.max(cx - w / 2, b.x - b.r);
      const oz = Math.min(cz + d / 2, b.z + b.r) - Math.max(cz - d / 2, b.z - b.r);
      if (Math.min(ox, oz) > 0.2 && top > b.y + 0.45 && gy < b.y + b.h) return true;
    }
    return false;
  }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  function flatAim(e) {
    let hx = e.tx - e.x, hz = e.tz - e.z, l = Math.sqrt(hx * hx + hz * hz);
    if (l < 0.5) { hx = e.dx; hz = e.dz; l = Math.sqrt(hx * hx + hz * hz); }
    if (l < 1e-6) { hx = 0; hz = 1; l = 1; }
    return [hx / l, hz / l];
  }

  // Frost / Stone Stair: steps climbing away from the caster toward the aim, snapped to 8 directions like walls.
  // Straight: boxes w across x depth along, end to end. Diagonal: 1.5 m squares that overlap, so a body walking the
  // diagonal always stands on one. Each step stands on the ground under it and its TOP is one rise above the last, so
  // uneven ground or arena stairs underneath change box heights, not the climb; ground already higher than the next top
  // needs no step (the climb carries on from there); the stair stops at a drop into nothing and before a step that would
  // bury a fighter. Out: [x, y, z, w, h, d] per step.
  function stairLayout(e, A) {
    const [hx, hz] = flatAim(e), a = Math.round(Math.atan2(hx, hz) / (Math.PI / 4)) * (Math.PI / 4);
    const ux = r3(Math.sin(a)), uz = r3(Math.cos(a)), diag = Math.abs(ux) > 0.1 && Math.abs(uz) > 0.1, alongX = Math.abs(ux) > 0.5;
    const w = diag ? 1.5 : alongX ? A.depth : A.w, d = diag ? 1.5 : alongX ? A.w : A.depth, t0 = diag ? 1.6 : 1.4, out = [];
    const g0 = ground(e.x, e.z, e.y + 0.5);
    let top = fin(g0) ? g0 : e.y;
    for (let i = 0; i < A.steps; i++) {
      const t = t0 + i * A.depth, cx = r3(e.x + ux * t), cz = r3(e.z + uz * t);
      top += A.rise;
      const g = ground(cx, cz, top + 1);
      if (!fin(g) || g < top - 6) break;
      if (g >= top - 0.15) { top = Math.max(top, g); continue; }
      if (buries(cx, cz, w, d, g, top)) break;      // stop short of a fighter: a missing step would leave a gap no one can walk
      out.push(cx, r3(g), cz, w, r3(top - g), d);
    }
    return out;
  }
  // Ice Spikes / Fissure: n bursts along the aim, each on the ground; out: [x, y, z, i, keep] (keep = leaves a piece)
  function lineLayout(e, A) {
    const [hx, hz] = flatAim(e), out = [];
    for (let i = 0; i < A.n; i++) {
      const t = (i + 1) * A.len / A.n, cx = r3(e.x + hx * t), cz = r3(e.z + hz * t), g = ground(cx, cz, e.y + 2);
      if (!fin(g) || g < e.y - 6) continue;
      const keep = A.keep.indexOf(i) >= 0 && !buries(cx, cz, A.piece[0], A.piece[2], g, g + A.piece[1]) ? 1 : 0;
      out.push(cx, r3(g), cz, i, keep);
    }
    return out;
  }

  // a person's heavy weapon blow held past the heavy's t2 / t3 (player.js wCharge): the Double Smash (CH_K) lands harder, and full it breaks a guard
  const CH_K = 11, MELEE_CH = [1, 1.3, 1.7], CH_GUARD = .4;
  // a hand-drawn arrow (player.js loose, e.dr = the draw 0..1): speed x (sp0 + sp1 d), damage x (dm0 + dm1 d): a snatched arrow is slow and light, a full draw fast and hard
  const BOW_SHOT = { sp0: .55, sp1: .75, dm0: .5, dm1: 1.7 };
  function melee(f, o) {
    if (!f || !f.b || !EL[f.el]) return 0;
    o = o || {};
    let dx = fin(o.dx) ? o.dx : Math.sin(f.yaw || 0), dz = fin(o.dz) ? o.dz : Math.cos(f.yaw || 0);
    const l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l;
    const id = nextCastId(f), k = clamp(o.n | 0, 0, MELEE.length - 1), st0 = f.status || {};
    const e = { melee: 1, id, f: f.id, n: f.num | 0, team: Number.isInteger(f.team) ? f.team : -1, el: f.el, ts: now(),
      x: f.b.x, y: f.b.y, z: f.b.z, dx, dz, reach: clamp(validWeapon(f.el, f.weapon) ? (fin(o.reach) ? o.reach : reachOf(f.el, f.weapon, k)) : Math.max(fin(o.reach) ? o.reach : 0, MELEE[k].reach, MELEE_EL[f.el].reach || 0), 0.5, 4), k,
      bz: st0.blaze > 0 ? 1 : 0, ar: st0.armor > 0 ? 1 : 0, cn: clamp(o.cn | 0, 0, 99) };
    if (k === CH_K && (o.ch === 1 || o.ch === 2)) e.ch = o.ch;      // a held heavy weapon blow (docs/CONTROLS.md): its charge level
    if (MELEE[k].shock) {      // Meteor: the ground under the foe it spikes (as the attacker sees him) and when he lands there
      const F = fighters(); let v = null, bd = Infinity;
      for (let i = 0; i < F.length; i++) {
        const g = F[i]; if (g.alive === false || !g.b || !hostile(f.id, e.team, g) || !inBlow(e, MELEE[k], g.b)) continue;
        const d = Math.hypot(g.b.x - e.x, g.b.z - e.z); if (d < bd) { bd = d; v = g; }
      }
      const gy = v ? ground(v.b.x, v.b.z, v.b.y + 0.3) : NaN;
      if (v && fin(gy) && gy > v.b.y - 30) {
        const h = Math.max(0, v.b.y - gy), s = -MELEE[k].ky;      // thrown down at s m/s, then gravity: h = s t + g t² / 2
        e.gx = r3(v.b.x); e.gy = r3(gy); e.gz = r3(v.b.z); e.gt = r3(clamp((-s + Math.sqrt(s * s + 2 * GRAVITY * h)) / GRAVITY, 0.05, 2));
      }
    }
    if (f.el === 'storm' && st0.mantle > 0) {      // Storm Mantle: the blow chains to the foe nearest the one it hits (the attacker's view)
      e.mt = 1; e.cj = '';
      const F = fighters(); let v = null, bd = Infinity;
      for (let i = 0; i < F.length; i++) {
        const g = F[i]; if (g.alive === false || !g.b || !hostile(f.id, e.team, g) || !inBlow(e, MELEE[k], g.b)) continue;
        const d = Math.hypot(g.b.x - e.x, g.b.z - e.z); if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && v && g.id < v.id)) { bd = d; v = g; }
      }
      const n = v && nearestFoe(v.b.x, v.b.y, v.b.z, EL.storm.t4.chainR, f.id, e.team, [v.id]);
      if (n) e.cj = n.id;
    }
    applyCast(e, 0);
    send('cast', e);
    flushProps();
    return id;
  }

  // a blow by move index k (MELEE) with the element's rider; Blaze Aura (bz) and Stone Skin (ar) on the attacker scale it
  function inBlow(e, M, b, arc = M.arc, min = 0) {
    const dx = b.x - e.x, dz = b.z - e.z, d = Math.sqrt(dx * dx + dz * dz), dy = b.y - e.y;
    if (d > e.reach + b.r || d < min || (M.air ? dy > 1.2 || dy < -3.5 : Math.abs(dy) > (M.dy || 1.6))) return false;      // min: the noose's dead zone
    return !(d > 0.6 && (dx * e.dx + dz * e.dz) / d < Math.cos(arc * Math.PI / 360));
  }
  // the Signature's shape: Tidal Crash (radius) hits everyone in front within it, the others are blows in reach
  const SIG_WAVE = { arc: 180, dy: 2 };
  function sigIn(e, S, b, arc = SIGM.arc, min = 0) {
    if (!(S.radius > 0)) return inBlow(e, SIGM, b, arc, min);
    if (min && Math.hypot(b.x - e.x, b.z - e.z) < min) return false;      // the noose's dead zone applies to the wave too
    const r = e.reach; e.reach = Math.max(r, S.radius); const ok = inBlow(e, SIG_WAVE, b); e.reach = r; return ok;
  }
  function doMelee(e) {
    const M = MELEE[e.k], R = MELEE_EL[e.el], F = fighters(), fini = !!M.finisher, a = byId(e.f), as = a && !a.local && a.status;
    const S = M.sig ? EL[e.el].combo.sig : null;
    const wid = a ? validWeapon(e.el, a.weapon) : null, B = effBlow(e.el, wid, e.k);      // the caster's own weapon (null: the legacy numbers)
    if (as) {      // a remote attacker's claims are capped by what its snapshot shows
      e.bz = e.bz && as.blaze > 0 ? 1 : 0; e.ar = e.ar && as.armor > 0 ? 1 : 0; e.mt = e.mt && as.mantle > 0 ? 1 : 0;
      e.reach = Math.min(e.reach, wid ? B.reach + 0.6 : Math.max(M.reach, R.reach || 0) + 0.6);
    }
    const mult = (e.bz ? EL.fire.t4.melee : 1) * (e.ar ? EL.earth.t4.melee : 1) * (e.ch ? MELEE_CH[e.ch] : 1);
    const dmg = Math.round(B.dmg * mult), gB = Math.max(B.guard || 0, e.ch === 2 ? CH_GUARD : 0);
    const kb = B.kb, ky = B.ky, stSrc = B.status, T4 = EL.storm.t4;
    if (S) { const z = mkZone(e.id + 1, 'sig', e.el, e.f, e.team, e.x + e.dx * 1.4, e.y, e.z + e.dz * 1.4, S.radius || 1.5, 3, 0.9, e.el); if (z) { z.x1 = e.dx; z.z1 = e.dz; } }
    if (M.shock && okPos(e.gx, e.gy, e.gz)) mkZone(e.id + 2, 'telegraph', e.el, e.f, e.team, e.gx, e.gy, e.gz, M.shock.radius, 0.2, e.gt, 'mshock');
    if (isHost()) propsMelee(e, M, S, dmg * B.props, B);
    for (let i = 0; i < F.length; i++) {
      const f = F[i]; if (!f.local || f.alive === false || !f.b || !hostile(e.f, e.team, f)) continue;
      const b = f.b;
      if (!(S ? sigIn(e, S, b, B.arc, B.min) : inBlow(e, M, b, B.arc, B.min)) || walled(e.x, e.y, e.z, b)) continue;
      clearSt(); addSt(stSrc); if (e.bz && st.burn < 2) st.burn = 2;
      if (B.down && st.down < B.down) st.down = B.down;
      if (B.stun && st.stun < B.stun) st.stun = B.stun;      // a weapon's finisher riders (weapons.js): stacks with the element's, the longer wins
      if (B.root && st.root < B.root) st.root = B.root;
      const s0 = f.status, guarding = !!(s0 && s0.guard > 0);
      if (gB && guarding) { s0.guard = 0; if (st.stun < gB) st.stun = gB; }      // the Breaker, the mace and the axe drop the guard
      const n = comboCount(f.id, e.f, e.cn), sc = n >= BURST_N - 1 ? 0.6 : n >= 5 ? 0.8 : 1;      // n = hits before this one
      info.mk = e.k; info.combo = n + 1; info.breakGuard = gB && guarding ? gB : 0; info.launch = !!M.launch; info.spike = !!M.spike;
      const v = hurt(f, sc === 1 ? dmg : Math.round(dmg * sc * 10) / 10, e.dx * kb, ky, e.dz * kb, e.f, e.el, 'melee', 0);
      info.mk = -1; info.combo = 0; info.breakGuard = 0; info.launch = false; info.spike = false;
      const landed = v === 'hit' || v === 'guard', d = took, bst = landed && n + 1 >= BURST_N;
      if (landed) combos.set(f.id + '|' + e.f, { n: bst ? 0 : n + 1, t: now() });
      if (combos.size > 64) combos.delete(combos.keys().next().value);
      const ev = emit('hit', e.el, 'melee', e.k + 1, b.x, b.y + 1.2, b.z, -e.dx, 0, -e.dz, e.id, 'melee');
      if (ev) { ev.by = e.f; ev.cn = n + 1; ev.d = Math.round(d * 10) / 10; }
      if (landed) {
        if (bst) burst(f, a, e);
        send('hit', { mh: 1, sid: e.id, f: f.id, by: e.f, v, k: e.k, cn: n + 1, d: Math.round(d * 10) / 10, bst: bst ? 1 : 0, x: r3(b.x), y: r3(b.y), z: r3(b.z) });
      }
      if (f.el === 'storm' && f.status && f.status.mantle > 0 && f.alive !== false) answer(f, e.f, 'mantle', T4.shock);      // Storm Mantle shocks the striker
    }
    const c = e.mt && typeof e.cj === 'string' && e.cj ? byId(e.cj) : null;      // Storm Mantle: the blow chains on
    if (!c || !c.b || c.id === e.f || c.alive === false || !hostile(e.f, e.team, c)) return;
    const hx = e.x + e.dx, hz = e.z + e.dz;
    emitArc('storm', 'mantle', 1, hx, e.y + 1.2, hz, c.b.x, chestY(c), c.b.z, e.id, c.id);
    if (c.local && Math.hypot(c.b.x - e.x, c.b.z - e.z) <= e.reach + T4.chainR + SLACK) {
      clearSt(); hurt(c, T4.chain, 0, 0, 0, e.f, 'storm', 'chain', 0);
      emit('hit', 'storm', 'chain', 1, c.b.x, chestY(c), c.b.z, 0, 1, 0, e.id, 'chain');
    }
  }
  // the victim's own count of blows from one attacker (at most COMBO_GAP apart); the cast's cn is only the attacker's view
  function comboCount(vid, aid) {
    const c = combos.get(vid + '|' + aid);
    return c && now() - c.t <= COMBO_GAP ? c.n : 0;
  }
  // ten hits in one combo: the victim bursts free (a moment untouchable) and the attacker is thrown back
  function burst(f, a, e) {
    if (f.status) f.status.inv = Math.max(f.status.inv || 0, BURST_INV);
    emit('burst', f.el, 'burst', 1, f.b.x, f.b.y + 1, f.b.z, 0, 1, 0, e.id, e.f);
    if (a && a.local) pushBack(a, f.b.x, f.b.z);
  }
  function pushBack(a, x, z) {
    if (!a.b) return;
    let dx = a.b.x - x, dz = a.b.z - z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    clearSt(); hurt(a, 0, dx * BURST_PUSH, 3, dz * BURST_PUSH, '', a.el, 'burst', 0);
  }

  // ---------- props (docs/ROUND4.md section 6): the host decides every blow on them, every client applies it ----------
  const propInfo = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, el: '', by: '' };
  function propList() { const d = D(); return (d && d.list) || ctx.arena.breakables || null; }
  function propById(id) { const L = propList(); if (L) for (let i = 0; i < L.length; i++) if (L[i] && L[i].id === id) return L[i]; return null; }
  // host: queue damage on one prop (sent at the end of the frame as one 'smash' clash per 8 props)
  function propHit(i, p, dmg, el, x, y, z, dx, dz) {
    if (!p || p.broken || !(dmg > 0)) return;
    if (D()) {
      const k = (PROP_X[el] || 1) * (el === 'fire' && (WOOD[p.kind] || p.mat === 'wood') ? 2 : 1), l = Math.hypot(dx, dz) || 1;
      pend.push(p.id, Math.round(dmg * k * 10) / 10, r3(x), r3(y), r3(z), r3(dx / l), r3(dz / l), Math.max(0, ELEMENTS.indexOf(el)));
    } else pend.push(i, Math.round(dmg));
  }
  function flushProps() {
    if (!pend.length) return;
    const stride = D() ? 8 : 2, L = propList();
    for (let i = 0; i < pend.length; i += 64) {
      const bk = pend.slice(i, i + 64), p = stride === 2 && L ? L[bk[0]] : null;
      const c = stride === 8 ? clash('smash', ELEMENTS[bk[7]] || 'earth', bk[2], bk[3], bk[4]) : clash('smash', 'earth', p ? p.x : 0, p ? p.y + 0.5 : 0, p ? p.z : 0);
      c.bk = bk; commit(c);
    }
    pend.length = 0;
  }
  function propsNear(x, y, z, r, dmg, el, owner) {
    const L = propList(); if (!L) return;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p || p.broken) continue;
      const dx = p.x - x, dz = p.z - z, R = r + (p.r || 0.5);
      if (dx * dx + dz * dz > R * R || y < p.y - r || y > p.y + (p.h || 1) + r) continue;
      propHit(i, p, dmg, el, x, y, z, dx, dz);
    }
  }
  function propsMelee(e, M, S, dmg, B) {
    const L = propList(); if (!L) return;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p || p.broken || !(S ? sigIn(e, S, p, B.arc, B.min) : inBlow(e, M, p, B.arc, B.min))) continue;
      propHit(i, p, dmg, e.el, p.x - e.dx * (p.r || 0.5), e.y + 1.2, p.z - e.dz * (p.r || 0.5), e.dx, e.dz);
    }
  }
  // host, 4 times a second: zones wear props down (the ramming kinds once each)
  const ONCE = { ram: 1, whirl: 1, buffalo: 1, airavata: 1 };
  function propsZone(z) {
    if (!(z.dmg > 0) || z.dl > 0 || z.kind === 'drain' || z.kind === 'telegraph' || z.kind === 'shroud') return;      // a delayed strike hits props through its blast
    const L = propList(); if (!L) return;
    const once = ONCE[z.kind], el = ZEL[z.kind] === 'fire' || z.kind === 'blaze' ? 'fire' : z.el;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p || p.broken || (once && z.pm && z.pm.has(i)) || (z.pid !== undefined && p.id === z.pid)) continue;
      if (p.y > z.y + z.h || p.y + (p.h || 1) < z.y - 0.3) continue;
      const R = z.r + (p.r || 0.5);
      if (z.kind === 'fireline' ? segD2(p.x, p.z, z.x, z.z, z.x1, z.z1) > R * R : (p.x - z.x) * (p.x - z.x) + (p.z - z.z) * (p.z - z.z) > R * R) continue;
      if (once) (z.pm || (z.pm = new Set())).add(i);
      propHit(i, p, z.dmg, el, p.x, p.y + 1, p.z, p.x - z.x, p.z - z.z);
    }
  }
  // host: a toppled prop's trunk lands (D sets prop.fall = { x0, z0, x1, z1, t }); a burning prop is a burn zone
  function propWatch(tick) {
    const d = D(); if (!d || !d.list) return;
    const t = now();
    for (let i = 0; i < d.list.length; i++) {
      const p = d.list[i]; if (!p) continue;
      const fl = p.fall;
      if (fl && typeof fl === 'object' && fallSeen.get(p.id) !== fl) {
        fallSeen.set(p.id, fl);
        if (fin(fl.x0) && fin(fl.z0) && fin(fl.x1) && fin(fl.z1)) fallDue.push({ t: t + (num(fl.t, 0.2, 5) ? fl.t : 0.9), fl });      // t: seconds to landing
      }
      if (tick && p.burning && !p.broken) {
        const zid = burnZ.get(p.id);
        if (zid && findZone(zid)) continue;
        const c = clash('ignite', 'fire', p.x, p.y + 1, p.z), q = zoneAt('burn', p.x, p.y + 0.5, p.z, '', -1, 2.5, (p.h || 2) + 1, 4);
        q.pid = p.id; c.zs = [q]; burnZ.set(p.id, q.id); commit(c);      // pid: its own fire must not keep re-lighting it (water could never douse it)
      }
    }
    for (let i = fallDue.length - 1; i >= 0; i--) {
      if (t < fallDue[i].t) continue;
      const { fl } = fallDue[i]; fallDue.splice(i, 1);
      const mx = (fl.x0 + fl.x1) / 2, mz = (fl.z0 + fl.z1) / 2, g = ground(mx, mz, 50), gy = fin(g) ? g : 0;
      const c = clash('topple', 'earth', mx, gy, mz); c.ts = [r3(fl.x0), r3(fl.z0), r3(fl.x1), r3(fl.z1), r3(gy)];
      commit(c);
    }
  }
  // every client: the fallen trunk strikes the fighters it simulates along the strip
  function toppleHit(T) {
    const [x0, z0, x1, z1, gy] = T; let ux = x1 - x0, uz = z1 - z0; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
    const F = fighters();
    for (let i = 0; i < F.length; i++) {
      const f = F[i], b = f.b; if (!f.local || f.alive === false || !b) continue;
      const R = TOPPLE.halfW + b.r;
      if (segD2(b.x, b.z, x0, z0, x1, z1) > R * R || b.y > gy + 3 || b.y + b.h < gy - 0.5) continue;
      clearSt(); st.down = TOPPLE.down;
      hurt(f, TOPPLE.dmg, ux * 6, 3, uz * 6, '', 'earth', 'topple', 0);
      emit('hit', 'earth', 'topple', 2, b.x, b.y + 1, b.z, -ux, 0, -uz, 0, 'topple');
    }
  }

  // ---------- grab and throw (docs/MOVES.md section 3) ----------
  // Every message is a 'cast' told apart by a flag: grab (the attempt), gack (the victim's client accepted it), thr (the
  // throw), rel (the hold broke). Only the client that simulates the victim changes the victim, through its own callbacks.
  function flatDir(f, o) {
    let dx = fin(o.dx) ? o.dx : Math.sin(f.yaw || 0), dz = fin(o.dz) ? o.dz : Math.cos(f.yaw || 0);
    const l = Math.sqrt(dx * dx + dz * dz); if (l < 1e-6) { dx = 0; dz = 1; } else { dx /= l; dz /= l; }
    return [dx, dz];
  }
  // a wall between two bodies (chest to chest) stops fists and grabs
  function walled(x, y, z, b) {
    const ox = x, oy = y + 1.2, oz = z, tx = b.x - ox, ty = b.y + 1.2 - oy, tz = b.z - oz, l = Math.sqrt(tx * tx + ty * ty + tz * tz);
    return l > 0.5 && !!raycast(ctx.arena.colliders, ox, oy, oz, tx / l, ty / l, tz / l, l - 0.3);
  }
  function inGrab(x, y, z, dx, dz, g, slack) {
    const b = g.b, px = b.x - x, pz = b.z - z, d = Math.sqrt(px * px + pz * pz);
    if (d > GRAB_REACH + b.r + slack || Math.abs(b.y - y) > 1.5 + slack) return false;
    return d < 0.6 || (px * dx + pz * dz) / d >= (slack ? GRAB_SLACK_COS : GRAB_COS);
  }
  // ---------- finishers (docs/ROUND4.md section 4) ----------
  // the attacker's client asks; the victim's client decides and answers 'fack'; the knock-out lands at finisher.hit
  function finish(f, o) {
    if (!f || !f.b || !EL[f.el]) return 0;
    const v = typeof o === 'string' ? o : o && typeof o.v === 'string' ? o.v : '';
    if (!v || v === f.id) return 0;
    const [dx, dz] = flatDir(f, typeof o === 'object' && o ? o : {}), id = nextCastId(f);
    finMine.set(id, v); if (finMine.size > 32) finMine.delete(finMine.keys().next().value);
    finAsk.set(f.id, { v, t: now() });
    const e = { fin: 1, id, f: f.id, n: f.num | 0, team: Number.isInteger(f.team) ? f.team : -1, el: f.el, ts: now(), x: f.b.x, y: f.b.y, z: f.b.z, dx, dz, v };
    applyCast(e, 0);
    send('cast', e);
    return id;
  }
  function doFin(e) {
    emit('cast', e.el, 'fin', 1, e.x, e.y + 1.2, e.z, e.dx, 0, e.dz, e.id, e.v);
    const v = byId(e.v); if (!v || !v.local || !finishable(v, e)) return;
    const q = finAsk.get(v.id);      // both grabbed each other within a round trip: the lower id's request loses, so only one is finished
    if (q && q.v === e.f && now() - q.t < 1 && v.id < e.f) return;
    const F = EL[e.el].finisher;
    if (typeof v.onFin === 'function' && v.onFin(e.f, e.el, F) === false) return;      // the controller may still say no
    if (typeof v.onFin !== 'function' && v.status) v.status.finv = F.dur;
    fins.set(v.id, { by: e.f, el: e.el, id: e.id, t: now(), done: false, own: typeof v.onFin !== 'function' });      // own: no controller to land the blow
    const a = { fack: 1, id: e.id, f: e.f, v: v.id, el: e.el, ts: now(), x: r3(v.b.x), y: r3(v.b.y), z: r3(v.b.z) };
    doFack(a);
    send('cast', a);
  }
  // the victim's own client: low enough, alive, not untouchable or already in a finisher, close to the attacker
  function finishable(v, e) {
    const s = v.status || {}, a = byId(e.f);
    if (!finOn() || v.alive === false || !v.b || !(v.hp <= FIN_HP) || !hostile(e.f, e.team, v) || fins.has(v.id) || held.has(v.id)) return false;
    if (s.inv > 0 || s.fin > 0 || s.finv > 0 || s.held > 0 || s.hold > 0) return false;
    if (Math.hypot(v.b.x - e.x, v.b.z - e.z) > FIN_REACH || Math.abs(v.b.y - e.y) > 1.6) return false;
    return !(a && !a.local && a.b && Math.hypot(v.b.x - a.b.x, v.b.z - a.b.z) > FIN_REACH + 1);
  }
  function validFin(e) {
    return ownerOk(e.f, e.from) && okStr(e.v) && e.v !== '' && e.v !== e.f && okPos(e.x, e.y, e.z) && num(e.dx, -1.01, 1.01) && num(e.dz, -1.01, 1.01);
  }
  function validFack(a) {
    return okId(a.id) && okStr(a.f) && a.f !== '' && okStr(a.v) && a.v !== '' && a.v !== a.f && okEl(a.el) && okPos(a.x, a.y, a.z) && ownerOk(a.v, a.from) && !a.fin && !a.gack && !a.melee && !a.grab;
  }
  const finAck = ringSet(256);
  function doFack(a) {
    if (finAck.has(a.id)) return;
    finAck.add(a.id);
    const F = EL[a.el].finisher;
    emit('fin', a.el, 'finisher', ELEMENTS.indexOf(a.el), a.x, a.y + 1, a.z, 0, 1, 0, a.id, a.v);
    const h = byId(a.f);
    if (!h || !h.local || finMine.get(a.id) !== a.v) return;
    finMine.delete(a.id);
    if (typeof h.onFinAck === 'function') h.onFinAck(a.v, a.el, F);
    else if (h.status) { h.status.fin = F.dur; h.rage = Math.min(100, (h.rage || 0) + 30); h.ult = Math.min(100, (h.ult || 0) + 25); }
  }
  // the victim's client, each frame: at finisher.hit it loses what health it has left (credited to the attacker)
  function finTick() {
    const t = now();
    for (const [vid, q] of fins) {
      const F = EL[q.el].finisher, v = byId(vid);
      if (!v || !v.local || t - q.t > F.dur + 0.5) { fins.delete(vid); continue; }
      if (q.done || t - q.t < F.hit) continue;
      q.done = true;
      if (!q.own || v.alive === false || !(v.hp > 0)) continue;      // the controller lands its own knock-out (player.js)
      clearSt();
      hurt(v, v.hp, 0, 0, 0, q.by, q.el, 'finisher', q.id);
      emit('hit', q.el, 'finisher', 3, v.b.x, chestY(v), v.b.z, 0, 1, 0, q.id, 'finisher');
    }
  }

  function grab(f, o) {
    if (!f || !f.b || !EL[f.el]) return 0;
    o = o || {};
    if (o.fin) return finish(f, o);
    const [dx, dz] = flatDir(f, o), team = Number.isInteger(f.team) ? f.team : -1, F = fighters();
    let v = typeof o.v === 'string' ? o.v : '';
    if (!v) {                                     // nearest foe in reach and in front, as this client sees them
      let best = Infinity;
      for (let i = 0; i < F.length; i++) {
        const g = F[i]; if (g === f || g.alive === false || !g.b || !hostile(f.id, team, g) || !inGrab(f.b.x, f.b.y, f.b.z, dx, dz, g, 0)) continue;
        const d = Math.hypot(g.b.x - f.b.x, g.b.z - f.b.z); if (d < best) { best = d; v = g.id; }
      }
    }
    const id = nextCastId(f);
    if (v) { mine.set(id, v); if (mine.size > 64) mine.delete(mine.keys().next().value); }
    const e = { grab: 1, id, f: f.id, n: f.num | 0, team, el: f.el, ts: now(), x: f.b.x, y: f.b.y, z: f.b.z, dx, dz, v };
    applyCast(e, 0);
    send('cast', e);
    return id;
  }
  function doGrab(e) {
    emit('cast', e.el, 'grab', 1, e.x, e.y + 1.2, e.z, e.dx, 0, e.dz, e.id, 'grab');
    const v = e.v ? byId(e.v) : null;
    if (!v || !v.local || v.alive === false || !v.b || v.id === e.f || !hostile(e.f, e.team, v) || held.has(v.id)) return;
    if (!inGrab(e.x, e.y, e.z, e.dx, e.dz, v, GRAB_SLACK) || walled(e.x, e.y, e.z, v.b)) return;
    const hb = byId(e.f);      // the holder as this client sees it, not only where the message says it stands
    if (hb && !hb.local && hb.b && !inGrab(hb.b.x, hb.b.y, hb.b.z, e.dx, e.dz, v, GRAB_SLACK + 0.8)) return;
    if (typeof v.onGrab !== 'function' || v.onGrab(e.f) !== true) return;       // dodging, Stone Skin, already held: the controller says no
    held.set(v.id, { by: e.f, g: e.id, t: now() });
    const a = { gack: 1, id: e.id, f: e.f, v: v.id, el: e.el, ts: now(), x: v.b.x, y: v.b.y, z: v.b.z };
    doAck(a);
    send('cast', a);
  }
  function validAck(a) {
    return okId(a.id) && okStr(a.f) && a.f !== '' && okStr(a.v) && a.v !== '' && a.v !== a.f && okEl(a.el) && okPos(a.x, a.y, a.z) && ownerOk(a.v, a.from) && !a.melee && !a.grab && !a.thr && !a.rel;
  }
  function doAck(a) {
    if (ackSeen.has(a.id)) return;
    ackSeen.add(a.id);
    emit('grab', a.el, 'grab', 1, a.x, a.y + 1, a.z, 0, 1, 0, a.id, a.v);
    const h = byId(a.f);
    if (h && h.local && typeof h.onHeld === 'function' && mine.get(a.id) === a.v) { mine.delete(a.id); h.onHeld(a.v); }
  }
  function throwHeld(f, o) {
    if (!f || !f.b || !EL[f.el] || !o || typeof o.v !== 'string' || !o.v) return 0;
    const cp = Math.cos(f.pitch || 0);
    let dx = fin(o.dx) ? o.dx : Math.sin(f.yaw || 0) * cp, dy = fin(o.dy) ? o.dy : Math.sin(f.pitch || 0), dz = fin(o.dz) ? o.dz : Math.cos(f.yaw || 0) * cp;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (l < 1e-6) { dx = 0; dy = 0; dz = 1; } else { dx /= l; dy /= l; dz /= l; }
    const id = nextCastId(f), g = fin(o.g) && okId(o.g) ? o.g : 0;
    const e = { thr: 1, id, f: f.id, n: f.num | 0, team: Number.isInteger(f.team) ? f.team : -1, el: f.el, ts: now(), x: f.b.x, y: f.b.y, z: f.b.z, dx, dy, dz, v: o.v, g };
    applyCast(e, 0);
    send('cast', e);
    return id;
  }
  function doThrow(e) {
    const G = EL[e.el].grab;
    let hx = e.dx, hz = e.dz, hl = Math.sqrt(hx * hx + hz * hz); if (hl < 1e-4) { hx = 0; hz = 1; } else { hx /= hl; hz /= hl; }
    const rx = e.x + hx * 0.9, rz = e.z + hz * 0.9, ry = e.y + 0.35, kind = G.slam ? 'gslam' : 'hurl';
    emit('throw', e.el, kind, 1, rx, ry + 0.8, rz, hx, 0, hz, e.id, e.el);
    const real = e.g > 0 && ackSeen.has(e.g);      // a throw with no accepted grab behind it is not a free area attack
    if (G.slam && real) emit('slam', 'earth', 'gslam', 2, e.x + hx * 0.6, e.y, e.z + hz * 0.6, 0, 1, 0, e.id, 'gslam');
    if (G.splash && real) blast(rx, ry + 0.4, rz, G.splash, G.splashDmg, G.slam ? 3 : 6, 3, e.el, 'throw', e.f, e.team, G.status, e.id, e.v);
    if (G.heal && real) {                          // Grip of Judgment restores the holder (on the holder's own client)
      const hf = byId(e.f);
      if (hf && hf.b) { emit('heal', e.el, 'grab', 1, hf.b.x, chestY(hf), hf.b.z, 0, 1, 0, e.id, hf.id); if (hf.local && typeof hf.heal === 'function') hf.heal(G.heal); }
    }
    const v = byId(e.v), h = v && held.get(v.id);
    if (!v || !v.local || !h || h.by !== e.f || (e.g && h.g !== e.g)) return;
    held.delete(v.id);
    if (now() - h.t > HOLD_MAX || (v.status && typeof v.status.held === 'number' && v.status.held <= 0)) return;    // already slipped out
    let vx, vy, vz;
    if (G.slam) { vx = 0; vy = G.up; vz = 0; }
    else { const ay = Math.max(-0.2, e.dy); vx = e.dx * G.speed; vy = ay * G.speed + G.up; vz = e.dz * G.speed; }
    clearSt(); addSt(G.status);
    if (G.freeze && v.status && v.status.chill > 0) { st.wet = 0; st.freeze = G.freeze; }
    st.down = G.down || 0;
    info.by = e.f; info.el = e.el; info.kind = 'throw'; info.sid = e.id; info.status = st; info.down = st.down;
    const h0 = v.hp;
    if (typeof v.onThrown === 'function') v.onThrown(vx, vy, vz, wrathK(v, G.dmg, e.f, 'throw'), info);
    mirrored(v, h0, e.f, 'throw');
    info.down = undefined;
    emit('hit', e.el, 'throw', 2, v.b.x, v.b.y + 1, v.b.z, -hx, 0, -hz, e.id, 'throw');
  }
  function release(f, victimId) {
    if (!f || !EL[f.el] || typeof victimId !== 'string' || !victimId) return 0;
    const id = nextCastId(f);
    const e = { rel: 1, id, f: f.id, n: f.num | 0, team: Number.isInteger(f.team) ? f.team : -1, el: f.el, ts: now(), v: victimId };
    applyCast(e, 0);
    send('cast', e);
    return id;
  }
  function doRelease(e) {
    const v = byId(e.v), h = v && held.get(v.id);
    if (!v || !v.local || !h || h.by !== e.f) return;
    held.delete(v.id);
    if (typeof v.onFreed === 'function') v.onFreed();
  }

  // Karma Mirror / Storm Mantle: the victim's client hands damage back; only the attacker's own client applies it
  function answer(f, attackerId, w, dmg) {
    if (!f || !f.b || typeof attackerId !== 'string' || !attackerId || attackerId === f.id || !(dmg > 0)) return 0;
    const id = nextCastId(f);
    const e = { ret: 1, id, f: f.id, n: f.num | 0, team: Number.isInteger(f.team) ? f.team : -1, el: f.el, ts: now(), w, v: attackerId,
      dmg: Math.round(Math.min(dmg, w === 'mirror' ? 40 : EL.storm.t4.shock) * 10) / 10, x: f.b.x, y: f.b.y, z: f.b.z };
    applyCast(e, 0);
    send('cast', e);
    return id;
  }
  function doRet(e) {
    const src = byId(e.f), a = byId(e.v);
    if (!src || !src.b || src.el !== e.el) return;
    if (!src.local && !(src.status && src.status[e.w] > 0)) return;      // a remote sender must show the status in its snapshot
    if (a && a.b) emitArc(e.el, e.w, 1, src.b.x, chestY(src), src.b.z, a.b.x, chestY(a), a.b.z, e.id, a.id);
    if (!a || !a.local || a.alive === false || !a.b) return;
    // ponytail: no proof the attacker really hit him (the victim's client decides hits); at least he must be in reach of it: any shot for
    // the mirror, melee for the mantle. A per-hit receipt (the sid of the blow) would close it fully.
    if (Math.hypot(a.b.x - src.b.x, a.b.y - src.b.y, a.b.z - src.b.z) > (e.w === 'mantle' ? 8 : 40)) return;
    const t = now(); let B = retBudget.get(e.f);
    if (!B || t - B.t > RET_WIN) { B = { t, sum: 0 }; retBudget.set(e.f, B); if (retBudget.size > 32) retBudget.delete(retBudget.keys().next().value); }
    const d = Math.min(e.dmg, RET_MAX - B.sum); if (!(d > 0)) return;
    B.sum += d;
    clearSt(); if (e.w === 'mantle') st.stun = EL.storm.t4.shockStun;
    hurt(a, d, 0, 0, 0, e.f, e.el, e.w, 0);
    emit('hit', e.el, e.w, 1, a.b.x, chestY(a), a.b.z, 0, 1, 0, e.id, e.w);
  }

  function validCast(e) {
    if (!okId(e.id) || !okStr(e.f) || e.f === '' || !okEl(e.el) || !fin(e.ts) || !okTeam(e.team)) return false;
    { const c = byId(e.f); if (c && c.el !== e.el) return false; }      // a cast names its caster's own element (the caster's record is what the weapon and the kit are read from)
    if ((e.melee ? 1 : 0) + (e.grab ? 1 : 0) + (e.thr ? 1 : 0) + (e.rel ? 1 : 0) + (e.gack ? 1 : 0) + (e.ret ? 1 : 0) + (e.fin ? 1 : 0) + (e.fack ? 1 : 0) > 1) return false;      // one message is one kind
    if (e.fin) return validFin(e);
    if (e.ret) {
      if (!ownerOk(e.f, e.from) || !okStr(e.v) || e.v === '' || e.v === e.f || !okPos(e.x, e.y, e.z)) return false;
      if (e.w === 'mirror') return e.el === 'shade' && num(e.dmg, 0.01, 40);
      return e.w === 'mantle' && e.el === 'storm' && e.dmg === EL.storm.t4.shock;
    }
    if (e.grab || e.thr || e.rel) {
      if (!ownerOk(e.f, e.from) || !okStr(e.v)) return false;
      if (e.rel) return e.v !== '' && e.v !== e.f;
      if (!okPos(e.x, e.y, e.z) || !num(e.dx, -1.01, 1.01) || !num(e.dz, -1.01, 1.01)) return false;
      if (e.grab) return Math.abs(Math.hypot(e.dx, e.dz) - 1) < 0.1;
      return e.v !== '' && e.v !== e.f && (e.g === 0 || okId(e.g)) && num(e.dy, -1.01, 1.01) && Math.abs(Math.hypot(e.dx, e.dy, e.dz) - 1) < 0.1;
    }
    if (e.melee) {
      if (!ownerOk(e.f, e.from) || !Number.isInteger(e.k) || e.k < 0 || e.k >= MELEE.length) return false;      // only the fighter's owner (or the host, for a bot) may strike for it
      if ((e.bz !== undefined && e.bz !== 0 && e.bz !== 1) || (e.ar !== undefined && e.ar !== 0 && e.ar !== 1)) return false;
      if ((e.mt !== undefined && e.mt !== 0 && e.mt !== 1) || (e.cj !== undefined && !okStr(e.cj))) return false;
      if (e.cn !== undefined && !(Number.isInteger(e.cn) && e.cn >= 0 && e.cn <= 99)) return false;
      if (e.ch !== undefined && !(e.k === CH_K && (e.ch === 1 || e.ch === 2))) return false;      // a charge level only on the held heavy blow
      if (e.gx !== undefined && (!MELEE[e.k].shock || !okPos(e.gx, e.gy, e.gz) || !num(e.gt, 0.05, 2) || Math.hypot(e.gx - e.x, e.gz - e.z) > 4.5 || e.gy > e.y + 1)) return false;      // the Meteor's shock: under the foe, in reach
      return okPos(e.x, e.y, e.z) && num(e.dx, -1.01, 1.01) && num(e.dz, -1.01, 1.01) && Math.abs(Math.hypot(e.dx, e.dz) - 1) < 0.1 && num(e.reach, 0.5, 4);
    }
    if (!ownerOk(e.f, e.from)) return false;      // a spell is cast for its own caster only (or by the host, for a bot): nobody fires a shot in someone else's name
    if (!(e.k === 0 || e.k === 1 || e.k === 2)) return false;
    if (typeof e.s !== 'string' || (SLOTS.indexOf(e.s) < 0 && CAST_KEYS.indexOf(e.s) < 0)) return false;
    if (!okPos(e.x, e.y, e.z) || !okPos(e.ox, e.oy, e.oz) || !okPos(e.tx, e.ty, e.tz)) return false;
    if (!num(e.dx, -1.01, 1.01) || !num(e.dy, -1.01, 1.01) || !num(e.dz, -1.01, 1.01)) return false;
    if (Math.abs(Math.hypot(e.dx, e.dy, e.dz) - 1) > 0.1) return false;
    if (!Number.isInteger(e.pow) || e.pow < 1 || e.pow > 3) return false;
    if (e.dr !== undefined && !(e.s === 'primary' && num(e.dr, 0, 1))) return false;      // a bow's draw, 0..1, on an arrow only
    if (e.s === 'wrath') {                            // up to n strikes, each a target in reach and a source (finite, near the target)
      const A = EL[e.el].wrath, w = e.w, wv = e.wv;
      if (!Array.isArray(w) || !Array.isArray(wv) || !wv.length || wv.length > A.n || w.length !== wv.length * 6) return false;
      for (let i = 0; i < wv.length; i++) {
        const j = i * 6;
        if (!okStr(wv[i]) || wv[i] === e.f || !okPos(w[j], w[j + 1], w[j + 2]) || !okPos(w[j + 3], w[j + 4], w[j + 5])) return false;
        if (Math.hypot(w[j] - e.x, w[j + 2] - e.z) > A.reach + SLACK) return false;
        if (Math.hypot(w[j + 3] - w[j], w[j + 5] - w[j + 2]) > Math.max(A.src, A.reach) + SLACK) return false;      // no source in the arena: his own halo, within reach
      }
      return true;
    }
    const R = (e.el === 'storm' || e.el === 'shade') && EL[e.el][e.s].range;      // a Lightning Step burst, a cloud or a wheel no farther than the kit allows
    if (R && Math.hypot(e.tx - e.x, e.tz - e.z) > R + 1) return false;
    if (e.s === 'shape' && e.el === 'earth' && e.sub !== 'wall') {
      if (e.sub !== 'pillar' && e.sub !== 'launch') return false;
      if (!okPos(e.px, e.py, e.pz)) return false;
    } else if (e.s === 'shape' && (e.el === 'earth' || e.el === 'water' || e.el === 'shade')) {
      if (!boxes(e.pc, 36, 0.5, 2, 0.5, 6)) return false;
    } else if (e.s === 't1' && e.el === 'storm') {
      if (!Array.isArray(e.ch) || e.ch.length > EL.storm.t1.dmg.length || !e.ch.every((v) => okStr(v) && v !== '' && v !== e.f)) return false;
      if (new Set(e.ch).size !== e.ch.length) return false;
    } else if (e.s === 't1' && (e.el === 'earth' || e.el === 'water')) {
      if (!boxes(e.pc, 6 * EL[e.el].t1.steps, 0.5, 2.5, 0.05, 6.5)) return false;
      for (let i = 0; i < e.pc.length; i += 6) if (Math.hypot(e.pc[i] - e.x, e.pc[i + 2] - e.z) > 14) return false;     // a stair starts at the caster
    } else if (e.s === 't2' && (e.el === 'earth' || e.el === 'water')) {
      const pc = e.pc, A = EL[e.el].t2;
      if (!Array.isArray(pc) || pc.length > 5 * A.n || pc.length % 5) return false;
      for (let i = 0; i < pc.length; i += 5) {
        if (!okPos(pc[i], pc[i + 1], pc[i + 2]) || Math.hypot(pc[i] - e.x, pc[i + 2] - e.z) > A.len + 2) return false;
        if (!Number.isInteger(pc[i + 3]) || pc[i + 3] < 0 || pc[i + 3] >= A.n || (pc[i + 4] !== 0 && pc[i + 4] !== 1)) return false;
      }
    }
    return true;
  }
  // [x, y, z, w, h, d] per piece
  function boxes(pc, max, s0, s1, h0, h1) {
    if (!Array.isArray(pc) || pc.length > max || pc.length % 6) return false;
    for (let i = 0; i < pc.length; i += 6) {
      if (!okPos(pc[i], pc[i + 1], pc[i + 2]) || !num(pc[i + 3], s0, s1) || !num(pc[i + 4], h0, h1) || !num(pc[i + 5], s0, s1)) return false;
    }
    return true;
  }

  // the one place entities are made from a cast: the caster (lag 0) and every receiver run the same code
  function applyCast(e, lag) {
    if (castSeen.has(e.id)) return false;
    castSeen.add(e.id);
    const el = e.el, ow = e.f, tm = e.team, id = e.id;
    if (e.melee) { emit('cast', el, 'melee', e.k + 1, e.x, e.y + 1.2, e.z, e.dx, 0, e.dz, id, MELEE[e.k].sig ? EL[el].combo.sig.act : MELEE[e.k].act); doMelee(e); return true; }
    if (e.grab) { doGrab(e); return true; }
    if (e.thr) { doThrow(e); return true; }
    if (e.rel) { doRelease(e); return true; }
    if (e.ret) { doRet(e); return true; }
    if (e.fin) { doFin(e); return true; }
    const A = EL[el][e.s];
    if ((e.s === 'rage' || e.s === 'wrath') && !wrathOk(e, A)) return false;
    emit('cast', el, A.kind || e.s, e.pow, e.ox, e.oy, e.oz, e.dx, e.dy, e.dz, id, e.s);
    if (e.s === 'rage') { awaken(e, A); if (lag > 0) fastForward(id, lag); return true; }
    if (e.s === 'wrath') { wrathCast(e, A); if (lag > 0) fastForward(id, lag); return true; }
    let hx = e.dx, hz = e.dz, hl = Math.sqrt(hx * hx + hz * hz);
    if (hl < 1e-4) { hx = 0; hz = 1; } else { hx /= hl; hz /= hl; }
    const tg = ground(e.tx, e.tz, e.ty + 1.5), ty = fin(tg) ? tg : e.ty;
    let s = null, z = null;
    if ((el === 'storm' || el === 'shade') && e.s !== 'primary' && e.s !== 'heavy') castDeva(e, A, hx, hz, ty);
    else switch (e.s) {
      case 'primary': {
        const cr = byId(e.f), bw = cr ? bowOf(el, validWeapon(el, cr.weapon)) : null, dr = bw && fin(e.dr) ? e.dr : -1;      // the bow-wielder's arrows (weapons.js); drawn by hand, the draw sets their power
        const sp = A.speed * (bw ? bw.speed : 1) * (dr >= 0 ? BOW_SHOT.sp0 + BOW_SHOT.sp1 * dr : 1), dm = (e.k === 2 ? A.dmg3 : A.dmg) * (bw ? bw.dmg : 1) * (dr >= 0 ? BOW_SHOT.dm0 + BOW_SHOT.dm1 * dr : 1);
        s = mkShot(id, el, A.kind, ow, tm, 1, e.ox, e.oy, e.oz, e.dx * sp, e.dy * sp, e.dz * sp, A.r, A.life, bw ? Math.round(dm * 10) / 10 : dm, A.kb);
        if (s) { s.st = A.status; s.slot = 'primary'; if (bw) { s.bw = 1; s.wp = 'dhanush'; } if (A.jump && e.k === 2) { s.jd = A.jump; s.jr = A.jumpR; } }
        break;
      }
      case 'heavy': {
        const p = e.pow < 2 ? 2 : e.pow;
        if (A.kind === 'boulder') {
          ballistic(e.ox, e.oy, e.oz, e.tx, e.ty, e.tz, bal);
          s = mkShot(id, el, A.kind, ow, tm, p, e.ox, e.oy, e.oz, bal.vx, bal.vy, bal.vz, A.r[p], Math.max(A.life, bal.T + 1.5), A.dmg[p], A.kb[p]);
          if (s) s.g = SHOT_G;
        } else s = mkShot(id, el, A.kind, ow, tm, p, e.ox, e.oy, e.oz, e.dx * A.speed, e.dy * A.speed, e.dz * A.speed, A.r[p], A.life, A.dmg[p], A.kb[p]);
        // an armed caster's heavy is his weapon thrown, loaded with the element (docs/CONTROLS.md): vfx.js draws the weapon in it (s.wp, from the caster's own record);
        // the relics whose heavy already is the relic (Vajra Throw, Kaladanda) draw nothing more
        const cw = byId(e.f), wid = cw ? validWeapon(el, cw.weapon) : null;
        if (s && wid && !(wid === A.kind)) s.wp = wid;
        if (s) { s.st = A.status[p]; s.splash = A.splash[p]; s.sdmg = A.splashDmg[p]; s.vsBuild = A.vsBuild || 1; s.slot = 'heavy'; if (A.jump && A.jump[p]) { s.jd = A.jump[p]; s.jr = A.jumpR; } }
        break;
      }
      case 'shape':
        if (el === 'fire') {
          const px = -hz * A.len / 2, pz = hx * A.len / 2;
          z = mkZone(id, 'fireline', 'fire', ow, tm, e.tx - px, ty, e.tz - pz, A.halfW, A.h, A.life);
          if (z) { z.x1 = e.tx + px; z.z1 = e.tz + pz; z.dmg = A.dmg; z.st = A.status; }
        } else if (el === 'wind') {
          z = mkZone(id, 'updraft', 'wind', ow, tm, e.tx, ty, e.tz, A.radius, A.h, A.life);
        } else if (el === 'earth' && e.sub !== 'wall') {
          const self = e.sub === 'pillar';
          mkPiece(id, id, 'earth', 'pillar', ow, tm, e.px, e.py, e.pz, A.pillarW, self ? A.pillarH : A.launchH, A.pillarW, A.hp, self ? A.life : A.launchLife, 0);
          if (!self) {                                  // the owner client of the enemy applies the launch
            const F = fighters();
            for (let i = 0; i < F.length; i++) {
              const f = F[i]; if (!f.local || f.alive === false || !hostile(ow, tm, f)) continue;
              const b = f.b;
              if (Math.abs(b.x - e.px) < A.pillarW / 2 + b.r && Math.abs(b.z - e.pz) < A.pillarW / 2 + b.r && b.y > e.py - 1 && b.y < e.py + 2.5) {
                clearSt(); hurt(f, A.launchDmg, 0, A.launchKy, 0, ow, el, 'launch', id);
                emit('hit', el, 'launch', 2, b.x, b.y + 0.5, b.z, 0, 1, 0, id, 'launch');
              }
            }
          }
        } else {
          const pc = e.pc || [];
          for (let i = 0, k = 0; i + 5 < pc.length; i += 6, k++) {
            mkPiece(id + k, id, el, el === 'water' ? 'ice' : 'stone', ow, tm, pc[i], pc[i + 1], pc[i + 2], pc[i + 3], pc[i + 4], pc[i + 5], A.hp, A.life, k * 0.06);
          }
        }
        break;
      case 'move':
        if (el === 'fire') { z = mkZone(id, 'trail', 'fire', ow, tm, e.x, e.y, e.z, A.trailR, 1.5, A.self.dur + 0.1); if (z) { z.att = ow; z.rid = id + 1; } }
        else if (el === 'water') { z = mkZone(id, 'surfer', 'water', ow, tm, e.x, e.y, e.z, A.slickR, 0.5, A.self.dur + 0.25); if (z) { z.att = ow; z.rid = id + 1; } }
        else if (el === 'earth') { z = mkZone(id, 'ram', 'earth', ow, tm, e.x, e.y, e.z, A.ramR, 1.8, A.self.dur); if (z) { z.att = ow; z.dmg = A.dmg; z.pow = A.kb; } }
        else mkZone(id, 'gust', 'wind', ow, tm, e.x, e.y, e.z, 1.6, 2, 0.4);
        break;
      case 'special':
        if (el === 'fire') {
          s = mkShot(id, el, 'ring', ow, tm, 2, e.x, e.y + 0.1, e.z, 0, 0, 0, 0.5, A.grow + 0.08, A.dmg, A.kb);
          if (s) { s.r0 = 0.5; s.rmax = A.radius; s.grow = A.grow; s.st = A.status; }
        } else if (el === 'water') {
          z = mkZone(id, 'telegraph', el, ow, tm, e.tx, ty, e.tz, A.radius, 0.2, A.delay, 'geyser'); if (z) z.rid = id + 1;
        } else if (el === 'earth') {
          s = mkShot(id, el, 'cone', ow, tm, 2, e.x, e.y, e.z, 0, 0, 0, 0.5, A.grow + 0.05, A.dmg, A.kb);
          if (s) { s.r0 = 0.5; s.rmax = A.reach; s.grow = A.grow; s.dx = hx; s.dz = hz; s.st = A.status; }
        } else {
          z = mkZone(id, 'cyclone', el, ow, tm, e.x + hx * 1.5, e.y, e.z + hz * 1.5, A.radius, A.h, A.dur);
          if (z) { z.vx = hx * A.dist / A.dur; z.vz = hz * A.dist / A.dur; }
        }
        break;
      case 'ult':
        if (el === 'fire') {
          z = mkZone(id, 'telegraph', el, ow, tm, e.tx, ty, e.tz, A.radius, 0.2, A.delay, 'meteor'); if (z) z.rid = id + 1;
          const sx = e.tx - hx * 10, sy = ty + 22, sz = e.tz - hz * 10;   // the falling meteor: visual only, lands with the telegraph
          s = mkShot(id + 2, el, 'meteor', ow, tm, 3, sx, sy, sz, (e.tx - sx) / A.delay, (ty - sy) / A.delay, (e.tz - sz) / A.delay, 1.4, A.delay, 0, 0);
          if (s) s.vis = 1;
        } else if (el === 'water') {
          s = mkShot(id, el, 'wave', ow, tm, 3, e.x + hx * 1.2, e.y, e.z + hz * 1.2, hx * A.speed, 0, hz * A.speed, A.width / 2, A.dist / A.speed, A.dmg, A.kb);
          if (s) { s.dx = hx; s.dz = hz; s.h = A.h; s.st = A.status; }
        } else if (el === 'earth') {
          z = mkZone(id, 'telegraph', el, ow, tm, e.tx, ty, e.tz, A.radius, 0.2, A.delay, 'fist'); if (z) z.rid = id + 1;
        } else {
          z = mkZone(id, 'telegraph', el, ow, tm, e.tx, ty, e.tz, A.radius, 0.2, A.dur, 'tempest'); if (z) z.rid = id + 1;
          mkZone(id + 1, 'tempest', el, ow, tm, e.tx, ty, e.tz, A.radius, A.h, A.dur);
        }
        break;
      case 't1':
        if (el === 'fire') {                            // Fire Tornado: a cyclone that burns (base 'cyclone' = the pulling kind)
          z = mkZone(id, 'firetornado', el, ow, tm, e.x + hx * 1.5, e.y, e.z + hz * 1.5, A.radius, A.h, A.dur);
          if (z) { z.base = 'cyclone'; z.tk = 1; z.vx = hx * A.dist / A.dur; z.vz = hz * A.dist / A.dur; z.dmg = A.dmg; z.st = A.status; }
        } else if (el === 'wind') {
          mkZone(id, 'telegraph', el, ow, tm, e.tx, ty, e.tz, A.radius, 0.2, A.delay, 'vacuum');
        } else {                                        // Frost / Stone Stair
          const pc = e.pc || [];
          for (let i = 0, k = 0; i + 5 < pc.length; i += 6, k++) {
            mkPiece(id + k, id, el, el === 'water' ? 'ice' : 'stone', ow, tm, pc[i], pc[i + 1], pc[i + 2], pc[i + 3], pc[i + 4], pc[i + 5], A.hp, A.life, k * 0.06);
          }
        }
        break;
      case 't2':
        if (el === 'fire') {                            // Flame Pillars
          for (let i = 0; i < A.n; i++) {
            const t = A.first + A.gap * i, px = e.x + hx * t, pz = e.z + hz * t, g = ground(px, pz, e.y + 2.5);
            mkZone(id + i, 'telegraph', el, ow, tm, px, fin(g) && g > e.y - 6 ? g : e.y, pz, A.radius, 0.2, A.delay + A.every * i, 'pillar');
          }
        } else if (el === 'wind') {                     // Blade Fan
          const sp = A.speed, hy = e.dy, flat = Math.sqrt(Math.max(0, 1 - hy * hy));
          for (let i = 0; i < A.n; i++) {
            const a = (i - (A.n - 1) / 2) * (A.fan / (A.n - 1)) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
            const rx = (hx * c + hz * sn) * flat, rz = (hz * c - hx * sn) * flat;
            s = mkShot(id + i, el, 'slash', ow, tm, 1, e.ox, e.oy, e.oz, rx * sp, hy * sp, rz * sp, A.r, A.life, A.dmg, A.kb);
            if (s) s.slot = 't2';
          }
          s = null;
        } else {                                        // Ice Spikes / Fissure: bursts that may leave a piece (id + 8 + i)
          const pc = e.pc || [], what = el === 'water' ? 'spike' : 'fissure';
          for (let i = 0; i + 4 < pc.length; i += 5) {
            const k = pc[i + 3];
            z = mkZone(id + k, 'telegraph', el, ow, tm, pc[i], pc[i + 1], pc[i + 2], A.radius, 0.2, A.delay + A.every * k, what);
            if (z && pc[i + 4]) z.rid = id + 8 + k;
          }
        }
        break;
      case 't3':
        if (el === 'fire') {                            // Phoenix Dive: cast at the landing, on the caster's own feet
          emit('slam', el, 'dive', 2, e.x, e.y, e.z, 0, 1, 0, id, 'dive');
          blast(e.x, e.y + 0.5, e.z, A.radius, A.dmg, A.kb, A.ky, el, 'dive', ow, tm, A.status, id, '');
          const g = ground(e.x, e.z, e.y + 0.5);
          mkZone(id + 1, 'burn', el, ow, tm, e.x, fin(g) && g > e.y - 3 ? g : e.y, e.z, A.groundR, 1.5, A.groundLife);
        } else if (el === 'water') {                    // Riptide: a cone that pulls
          s = mkShot(id, el, 'whip', ow, tm, 2, e.x, e.y, e.z, 0, 0, 0, 0.5, A.grow + 0.05, A.dmg, A.kb);
          if (s) { s.r0 = 0.5; s.rmax = A.reach; s.grow = A.grow; s.dx = hx; s.dz = hz; s.cone = A.cone * Math.PI / 360; s.st = A.status; s.ky = A.ky; s.slot = 't3'; }
        } else if (el === 'earth') {                    // Rock Barrage: hover beside her, then fly at the aim point
          for (let i = 0; i < A.n; i++) {
            const side = (i - (A.n - 1) / 2) * A.side * 2 / Math.max(1, A.n - 1);
            const bx = e.x - hz * side - hx * 0.3, by = e.y + A.lift + (i === (A.n - 1) / 2 ? 0.4 : 0), bz = e.z + hx * side - hz * 0.3;
            const wait = A.wait + A.every * i;
            ballistic(bx, by, bz, e.tx, e.ty, e.tz, bal);
            s = mkShot(id + i, el, 'boulder', ow, tm, 2, bx, by, bz, 0, 0, 0, A.r, wait + Math.max(A.life, bal.T + 1.5), A.dmg, A.kb);
            if (s) { s.wait = wait; s.tx = e.tx; s.ty = e.ty; s.tz = e.tz; s.splash = A.splash; s.sdmg = A.splashDmg; s.vsBuild = A.vsBuild; s.slot = 't3'; }
          }
          s = null;
        } else {                                        // Whirlwind Kick: rides on its owner
          z = mkZone(id, 'whirl', el, ow, tm, e.x, e.y, e.z, A.radius, 1.8, A.self.dur + 0.05);
          if (z) { z.att = ow; z.dmg = A.dmg; z.pow = A.kb; z.ky = A.ky; }
        }
        break;
      case 't4':
        if (el === 'fire') { z = mkZone(id, 'blaze', el, ow, tm, e.x, e.y, e.z, A.radius, 2, A.dur); if (z) z.att = ow; }
        else if (el === 'water') mkZone(id, 'rain', el, ow, tm, e.tx, ty, e.tz, A.radius, A.h, A.dur);
        break;                                          // Stone Skin, Zephyr Veil: statuses owned by the controller
    }
    if (lag > 0) fastForward(id, lag);
    return true;
  }

  // Indra and Yama: everything but the strike string and the heavy (those are ordinary shots above)
  function castDeva(e, A, hx, hz, ty) {
    const el = e.el, ow = e.f, tm = e.team, id = e.id;
    let s = null, z = null;
    switch (el + '.' + e.s) {
      case 'storm.shape': mkZone(id, 'stormcloud', el, ow, tm, e.tx, ty, e.tz, A.radius, A.h, A.life); break;
      case 'storm.move':                                // Lightning Step: the cast carries both ends (the body and tx,ty,tz)
        emitArc(el, 'blink', 1, e.x, e.y + 1, e.z, e.tx, e.ty + 1, e.tz, id, ow);
        emit('impact', el, 'blink', 1, e.x, e.y, e.z, 0, 1, 0, id, 'blink');
        blast(e.x, e.y + 1, e.z, A.radius, A.dmg, A.kb, A.ky, el, 'blink', ow, tm, null, id, '');
        emit('impact', el, 'blink', 1, e.tx, e.ty, e.tz, 0, 1, 0, id, 'blink');
        blast(e.tx, e.ty + 1, e.tz, A.radius, A.dmg, A.kb, A.ky, el, 'blink', ow, tm, null, id, '');
        break;
      case 'storm.special':                             // Thunderclap
        s = mkShot(id, el, 'clap', ow, tm, 2, e.x, e.y + 0.1, e.z, 0, 0, 0, 0.5, A.grow + 0.08, A.dmg, A.kb);
        if (s) { s.r0 = 0.5; s.rmax = A.radius; s.grow = A.grow; s.st = A.status; s.slot = 'special'; }
        break;
      case 'storm.ult':                                 // Airavata's Charge: Indra rides the elephant (the controller moves him)
        z = mkZone(id, 'airavata', el, ow, tm, e.x, e.y, e.z, A.radius, 3.5, A.self.dur); if (z) z.att = ow;
        break;
      case 'storm.t1': chainCast(e, A); break;
      case 'storm.t2': {                                // Rainbow Bow: three arrows in a tight spread
        const hy = e.dy, flat = Math.sqrt(Math.max(0, 1 - hy * hy));
        for (let i = 0; i < A.n; i++) {
          const a = (i - (A.n - 1) / 2) * (A.fan / Math.max(1, A.n - 1)) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
          const rx = (hx * c + hz * sn) * flat, rz = (hz * c - hx * sn) * flat;
          s = mkShot(id + i, el, 'arrow', ow, tm, 1, e.ox, e.oy, e.oz, rx * A.speed, hy * A.speed, rz * A.speed, A.r, A.life, A.dmg, A.kb);
          if (s) { s.g = A.g; s.slot = 't2'; s.i = i; }
        }
        break;
      }
      case 'storm.t3':                                  // Thunder Drop: cast at the landing, on the caster's own feet
        emitArc(el, 'drop', 1, e.x, e.y + 30, e.z, e.x, e.y, e.z, id, '');
        emit('slam', el, 'drop', 2, e.x, e.y, e.z, 0, 1, 0, id, 'drop');
        blast(e.x, e.y + 0.5, e.z, A.radius, A.dmg, A.kb, A.ky, el, 'drop', ow, tm, A.status, id, '');
        break;
      case 'shade.shape': {                             // Gate of Naraka: 6 gate pieces and the grasping shadows along them
        const pc = e.pc || []; let n = 0;
        for (let i = 0; i + 5 < pc.length; i += 6, n++) mkPiece(id + n, id, el, 'gate', ow, tm, pc[i], pc[i + 1], pc[i + 2], pc[i + 3], pc[i + 4], pc[i + 5], A.hp, A.life, n * 0.06);
        if (n) { z = mkZone(id + 8, 'grasp', el, ow, tm, pc[0], pc[1], pc[2], A.near, 3, A.life); if (z) { z.x1 = pc[pc.length - 6]; z.z1 = pc[pc.length - 4]; z.rid = id; } }
        break;
      }
      case 'shade.move': z = mkZone(id, 'shadow', el, ow, tm, e.x, e.y, e.z, 0.8, 0.3, A.self.dur + 0.05); if (z) z.att = ow; break;
      case 'shade.special':                             // Pasha: the noose flies from the hand; kb < 0 drags toward Yama
        s = mkShot(id, el, 'noose', ow, tm, 2, e.ox, e.oy, e.oz, e.dx * A.speed, e.dy * A.speed, e.dz * A.speed, A.r, A.reach / A.speed, A.dmg, A.kb);
        if (s) { s.st = A.status; s.slot = 'special'; }
        break;
      case 'shade.ult': mkZone(id, 'telegraph', el, ow, tm, e.tx, ty, e.tz, A.radius, 0.2, A.delay, 'judgment'); break;
      case 'shade.t1': z = mkZone(id, 'drain', el, ow, tm, e.x, e.y, e.z, A.reach, 2, A.dur); if (z) { z.att = ow; z.lock = okStr(e.dv) ? e.dv : ''; } break;
      case 'shade.t3': z = mkZone(id, 'buffalo', el, ow, tm, e.x, e.y, e.z, A.radius, 1.8, A.self.dur); if (z) z.att = ow; break;
      case 'shade.t4': { const g = ground(e.x, e.z, e.y + 0.5); mkZone(id, 'shroud', el, ow, tm, e.x, fin(g) && g > e.y - 3 ? g : e.y, e.z, A.radius, A.h, A.dur); break; }
      // storm.t4 Storm Mantle and shade.t2 Karma Mirror: statuses owned by the controller
    }
  }
  // Chain Lightning on every client: each link is drawn; the client that simulates a link checks it is believable from
  // where it sees the caster and the last link, then hurts it. A link that fails stops the chain there.
  function chainCast(e, A) {
    const ch = Array.isArray(e.ch) ? e.ch : [], hb = byId(e.f);
    let px = e.ox, py = e.oy, pz = e.oz, prev = null;
    if (!ch.length) emitArc('storm', 'chain', 1, px, py, pz, e.tx, e.ty, e.tz, e.id, '');      // nobody under the crosshair: it strikes the aim point
    for (let i = 0; i < ch.length && i < A.dmg.length; i++) {
      const g = byId(ch[i]); if (!g || !g.b || g.alive === false || g.id === e.f || !hostile(e.f, e.team, g)) break;
      let ok;
      if (i === 0) {
        const off = rayOff(e, g);
        ok = off >= 0 && off <= A.aimR + g.b.r + SLACK && Math.hypot(g.b.x - e.x, g.b.z - e.z) <= A.reach + SLACK
          && !(hb && !hb.local && hb.b && Math.hypot(g.b.x - hb.b.x, g.b.z - hb.b.z) > A.reach + 2 * SLACK);
      } else ok = Math.hypot(g.b.x - prev.b.x, g.b.z - prev.b.z) <= A.jumpR + SLACK;
      if (!ok) break;
      emitArc('storm', 'chain', i + 1, px, py, pz, g.b.x, chestY(g), g.b.z, e.id, g.id);
      if (g.local) {
        clearSt(); hurt(g, A.dmg[i], 0, 0, 0, e.f, 'storm', 'chain', 0);
        emit('hit', 'storm', 'chain', i + 1, g.b.x, chestY(g), g.b.z, 0, 1, 0, e.id, 'chain');
      }
      px = g.b.x; py = chestY(g); pz = g.b.z; prev = g;
    }
  }

  // ---------- wrath (docs/ROUND4.md section 3) ----------
  // the awakening needs a full meter (or wrath already showing), at most once per 8 s; the strikes need status.rage > 0
  // (as this client sees the caster), at most wrath.n strikes per gap seconds. The caster's own client applies the same rule.
  function wrathOk(e, A) {
    const f = byId(e.f), t = now(), T = e.s === 'rage' ? rageT : wrathT, gap = e.s === 'rage' ? 8 : A.gap;
    if (!f || f.el !== e.el) return false;
    if (e.s === 'rage' ? !(raging(f) || !(typeof f.rage === 'number') || f.rage >= A.need - 1) : !raging(f)) return false;
    let W = T.get(e.f);      // a window of gap seconds holds one awakening, or up to wrath.n strikes (one cast for both or one each)
    if (!W || t - W.t >= (e.s === 'rage' ? gap - 1e-6 : gap * 0.8)) {      // strikes: slack for network jitter
      W = { t, n: 0 }; T.set(e.f, W); if (T.size > 32) T.delete(T.keys().next().value); }
    const n = e.s === 'rage' ? 1 : e.wv.length, max = e.s === 'rage' ? 1 : A.n;
    if (W.n + n > max) return false;
    W.n += n;
    return true;
  }
  // the shock ring (like the Thunderclap, it cannot be jumped); the caster's own client frees him and starts his wrath
  function awaken(e, A) {
    const s = mkShot(e.id, e.el, 'awaken', e.f, e.team, 3, e.x, e.y + 0.1, e.z, 0, 0, 0, 0.5, A.grow + 0.08, A.dmg, A.kb);
    if (s) { s.r0 = 0.5; s.rmax = A.radius; s.grow = A.grow; s.ky = A.ky; s.slot = 'rage'; }
    const f = byId(e.f), st0 = f && f.local && f.status;
    if (st0) { st0.burn = st0.chill = st0.root = st0.mark = st0.stun = 0; if (!(st0.rage > 0)) st0.rage = A.time; }
  }
  // one strike per target; vfx draws each from its source (sx, sy, sz) in the arena
  function wrathCast(e, A) {
    const el = e.el, ow = e.f, tm = e.team, w = e.w, wv = e.wv;
    for (let i = 0; i < wv.length; i++) {
      const j = i * 6, tx = w[j], ty = w[j + 1], tz = w[j + 2], sx = w[j + 3], sy = w[j + 4], sz = w[j + 5], id = e.id + i * 4;
      const g = ground(tx, tz, ty + 1.5), gy = fin(g) && g > ty - 6 ? g : ty;
      if (A.kind === 'serpent') {                   // a fire serpent leaps from the flame at the foe and hunts him
        let dx = tx - sx, dy = ty + 1.1 - (sy + 0.6), dz = tz - sz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
        const s = mkShot(id, el, 'serpent', ow, tm, 2, sx, sy + 0.6, sz, dx * A.speed, dy * A.speed, dz * A.speed, A.r, A.life, A.dmg, A.kb);
        if (s) { s.tgt = wv[i]; s.turn = A.turn; s.st = A.status; s.slot = 'wrath'; s.sx = sx; s.sy = sy; s.sz = sz; s.tx = tx; s.ty = ty; s.tz = tz; }
      } else if (A.kind === 'rubble') {             // rocks tear loose from the pile, hang a moment, then are hurled
        for (let k = 0; k < A.rocks; k++) {
          const side = (k - (A.rocks - 1) / 2) * 1.2;
          const s = mkShot(id + k, el, 'rubble', ow, tm, 2, sx + side, sy + 1.2 + k * 0.3, sz, 0, 0, 0, A.r, A.wait + A.stagger * k + A.life, A.dmg, A.kb);
          if (s) { s.wait = A.wait + A.stagger * k; s.tx = tx; s.ty = ty + 0.9; s.tz = tz; s.slot = 'wrath'; s.sx = sx; s.sy = sy; s.sz = sz; s.i = k; }
        }
      } else if (A.kind === 'twister') {            // chases its foe; at most `max` of one Vayu's alive
        let n = 0, old = null;
        for (let q = 0; q < zones.length; q++) { const z = zones[q]; if (z.dead || z.kind !== 'twister' || z.owner !== ow) continue; n++; if (!old || z.age > old.age) old = z; }
        if (n >= A.max && old) killZone(old);
        const z = mkZone(id, 'twister', el, ow, tm, sx, gy, sz, A.radius, A.h, A.dur);
        if (z) { z.tgt = wv[i]; z.sx = sx; z.sy = sy; z.sz = sz; }
      } else {                                      // spout, skybolt, preta: a mark on the ground, then the strike after dl
        const z = mkZone(id, A.kind, el, ow, tm, tx, gy, tz, A.radius, A.h || 3, A.delay + A.life);
        if (z) { z.dl = A.delay; z.dmg = A.dmg; z.ky = A.ky || 0; z.st = A.status; z.sx = sx; z.sy = sy; z.sz = sz; z.tgt = wv[i]; }
      }
    }
  }
  // the moment a spout bursts, a bolt falls or a Yamaduta seizes: every client hurts the foes it simulates
  function wrathStrike(z) {
    z.k = 1;
    emit('impact', z.el, z.kind, 2, z.x, z.y, z.z, 0, 1, 0, z.id, z.kind);
    blast(z.x, z.y + (z.kind === 'skybolt' ? 1 : 0.5), z.z, z.r, z.dmg, 0, z.ky, z.el, z.kind, z.owner, z.team, z.st, z.id, '');
  }

  // a received cast is behind by the network latency: bring its entities up to now
  function fastForward(id0, lag) {
    for (let i = 0; i < shots.length; i++) { const s = shots[i]; if (!s.dead && s.id >= id0 && s.id < id0 + RESERVE) advShot(s, lag); }
    for (let i = 0; i < zones.length; i++) { const z = zones[i]; if (!z.dead && z.id >= id0 && z.id < id0 + RESERVE) { z.age += lag; if (z.vx || z.vz) { z.x += z.vx * lag; z.z += z.vz * lag; } } }
    for (let i = 0; i < constructs.length; i++) { const p = constructs[i]; if (!p.dead && p.id >= id0 && p.id < id0 + RESERVE) p.age += lag; }
  }
  function advShot(s, t) { while (t > 1e-6 && !s.dead) { const h = t > 0.05 ? 0.05 : t; stepShot(s, h); t -= h; } }

  // ---------- shots ----------
  function stepShot(s, dt) {
    if (s.wait > 0) {                               // Rock Barrage: hovering until its turn, then away on a ballistic arc
      if (dt < s.wait) { s.wait -= dt; s.age += dt; return; }
      s.age += s.wait; dt -= s.wait; s.wait = 0;
      ballistic(s.x, s.y, s.z, s.tx, s.ty, s.tz, bal); s.vx = bal.vx; s.vy = bal.vy; s.vz = bal.vz; s.g = SHOT_G;
      if (dt <= 0) return;
    }
    s.age += dt;
    const k = s.kind;
    if (k === 'ring' || k === 'cone' || k === 'whip' || k === 'clap' || k === 'awaken') { s.r = s.r0 + (s.rmax - s.r0) * Math.min(1, s.age / s.grow); areaHits(s); }
    else if (k === 'wave') { s.x += s.vx * dt; s.z += s.vz * dt; areaHits(s); }
    else if (k === 'meteor') { s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; }
    else if (k === 'serpent') { if (serpent(s, dt)) return; }
    else if (flyShot(s, dt)) return;
    if (s.dead) return;
    if (s.age >= s.life) { killShot(s); if (!s.vis) emit('expire', s.el, s.kind, s.pow, s.x, s.y, s.z, 0, 0, 0, s.id, 'shot'); return; }
    const B = ctx.arena.bounds;
    if (B && (s.x < B.x0 - 40 || s.x > B.x1 + 40 || s.z < B.z0 - 40 || s.z > B.z1 + 40 || s.y < (ctx.arena.killY ?? -60) - 30)) killShot(s);
  }

  function inUpdraft(x, y, z) {
    for (let i = 0; i < zones.length; i++) {
      const o = zones[i]; if (o.dead || (o.kind !== 'updraft' && !(o.kind === 'firetornado' && o.base === 'updraft'))) continue;
      const dx = x - o.x, dz = z - o.z; if (dx * dx + dz * dz < o.r * o.r && y > o.y - 0.5 && y < o.y + o.h) return true;
    }
    return false;
  }

  // Tongues of Agni: turns toward its foe's chest (as this client sees him) at `turn` per second, through walls; true = used up
  function serpent(s, dt) {
    const g = s.tgt ? byId(s.tgt) : null, sp = speed3(s);
    if (g && g.b && g.alive !== false) {
      let dx = g.b.x - s.x, dy = chestY(g) - s.y, dz = g.b.z - s.z; const l = Math.hypot(dx, dy, dz) || 1, k = Math.min(1, s.turn * dt);
      dx = dx / l * sp; dy = dy / l * sp; dz = dz / l * sp;
      s.vx += (dx - s.vx) * k; s.vy += (dy - s.vy) * k; s.vz += (dz - s.vz) * k;
      const m = speed3(s) || 1; s.vx *= sp / m; s.vy *= sp / m; s.vz *= sp / m;
    }
    const n = clamp(Math.ceil(sp * dt / SUB), 1, 24), h = dt / n;
    for (let i = 0; i < n; i++) {
      s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h;
      if (touchFighters(s) === 1) return true;
    }
    return false;
  }
  const speed3 = (s) => Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);

  // moves a projectile in sub-steps; returns true when it was consumed
  function flyShot(s, dt) {
    if (s.pow === 1 && !s.g && inUpdraft(s.x, s.y, s.z)) s.vy += 30 * dt;      // updrafts bend small shots upward
    const C = ctx.arena.colliders, ex = s.x + s.vx * dt, ey = s.y + s.vy * dt, ez = s.z + s.vz * dt;
    const pad = s.r + 0.6, padY = pad + (s.g ? s.g * dt * dt + Math.abs(s.vy) * dt : 0);
    const x0 = (s.x < ex ? s.x : ex) - pad, x1 = (s.x > ex ? s.x : ex) + pad, z0 = (s.z < ez ? s.z : ez) - pad, z1 = (s.z > ez ? s.z : ez) + pad;
    const y0 = (s.y < ey ? s.y : ey) - padY, y1 = (s.y > ey ? s.y : ey) + padY;
    cand.length = 0;
    for (let i = 0; i < C.length; i++) { const c = C[i]; if (!c.off && c.x1 > x0 && c.x0 < x1 && c.z1 > z0 && c.z0 < z1 && c.y1 > y0 && c.y0 < y1) cand.push(c); }
    const spd = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz) + (s.g ? s.g * dt : 0);
    const n = clamp(Math.ceil(spd * dt / SUB), 1, 24), h = dt / n, lead = s.r < 0.35 ? s.r : 0.35, host = isHost();
    // a shot that starts inside a box (thrown point-blank with the hand inside a wall, moved by a reflect or a
    // clash) stops at once: the raycast below only sees faces it enters from outside
    for (let i = 0; i < cand.length; i++) {
      const c = cand[i];
      if (s.x > c.x0 && s.x < c.x1 && s.y > c.y0 && s.y < c.y1 && s.z > c.z0 && s.z < c.z1) {
        const ax = Math.abs(s.vx), ay = Math.abs(s.vy), az = Math.abs(s.vz);
        ray.dist = 0; ray.x = s.x; ray.y = s.y; ray.z = s.z; ray.c = c;
        ray.nx = ax >= ay && ax >= az ? -Math.sign(s.vx) : 0; ray.ny = ay > ax && ay >= az ? -Math.sign(s.vy) : 0; ray.nz = az > ax && az > ay ? -Math.sign(s.vz) : 0;
        impact(s, ray); return true;
      }
    }
    for (let i = 0; i < n; i++) {
      const vy0 = s.vy; if (s.g) s.vy -= s.g * h;
      const mx = s.vx * h, my = (vy0 + s.vy) * 0.5 * h, mz = s.vz * h, L = Math.sqrt(mx * mx + my * my + mz * mz);
      if (L > 1e-7 && cand.length) {
        const inv = 1 / L, hit = raycast(cand, s.x, s.y, s.z, mx * inv, my * inv, mz * inv, L + lead, null, ray);
        if (hit) { impact(s, hit); return true; }
      }
      s.x += mx; s.y += my; s.z += mz;
      if (touchBreakables(s, host)) return true;
      if (host && s.el === 'fire' && !s.boosted) braziers(s);
      const tf = touchFighters(s);
      if (tf === 1) return true;
      if (tf === 2) return false;                 // reflected: new direction, the candidate boxes above are stale
    }
    return false;
  }

  function impact(s, hit) {
    const p = hit.c.piece;
    s.x = hit.x; s.y = hit.y; s.z = hit.z;
    emit('impact', s.el, s.kind, s.pow, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz, s.id, p ? p.kind : 'world');
    if (s.splash) blast(hit.x + hit.nx * 0.3, hit.y + hit.ny * 0.3, hit.z + hit.nz * 0.3, s.splash, s.sdmg, s.kb * 0.7, 3, s.el, 'splash', s.owner, s.team, s.st, s.id, '');
    if (p && !p.dead && isHost()) pieceDamage(s, p, hit.x, hit.y, hit.z);
    else if (!p && isHost()) { const q = propOfCol(hit.c); if (q) propHit(q.i, q.p, s.dmg * (D() ? 1 : s.vsBuild || 1), s.el, hit.x, hit.y, hit.z, s.vx, s.vz); }
    killShot(s);
  }
  // the prop whose collider a shot struck (D makes the boxes; c.prop when it tags them, else its cols)
  const colHit = { i: 0, p: null };
  function propOfCol(c) {
    const L = propList(); if (!L || !c) return null;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p || p.broken) continue;
      if (c.prop === p || (p.cols && p.cols.indexOf(c) >= 0)) { colHit.i = i; colHit.p = p; return colHit; }
    }
    return null;
  }

  // host: a shot hit a construct piece (boulders also crack the neighbours of the same wall)
  function pieceDamage(s, p, x, y, z) {
    const fireIce = s.el === 'fire' && p.kind === 'ice';
    const d = s.dmg * (s.vsBuild || 1) * (fireIce ? 4 : 1) * (s.el === 'storm' ? 1.5 : 1);      // lightning chips stone and ice
    const c = clash(fireIce ? 'melt' : 'chip', s.el, x, y, z);
    c.p = []; c.zs = [];
    const one = (q) => {
      const hp = Math.max(0, Math.round((q.hp - d) * 10) / 10);
      c.p.push(q.id, hp);
      if (hp <= 0 && fireIce) c.zs.push({ id: hostId(), kind: 'slick', el: 'water', owner: '', team: -1, x: q.x, y: q.y, z: q.z, r: 1.6, h: 0.5, life: 4 });
    };
    one(p);
    if (s.kind === 'boulder') {
      for (let i = 0; i < constructs.length && c.p.length < 24; i++) {
        const q = constructs[i]; if (q === p || q.dead || q.gid !== p.gid) continue;
        if (Math.abs(q.x - p.x) < 1.6 && Math.abs(q.z - p.z) < 1.6) one(q);
      }
    }
    commit(c);
  }

  function touchBreakables(s, host) {
    const B = propList(); if (!B) return false;
    for (let i = 0; i < B.length; i++) {
      const b = B[i]; if (!b || b.broken) continue;
      const dx = s.x - b.x, dz = s.z - b.z, R = s.r + b.r;
      if (dx * dx + dz * dz > R * R || s.y < b.y - s.r || s.y > b.y + b.h + s.r) continue;
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      emit('impact', s.el, s.kind, s.pow, s.x, s.y, s.z, dx / d, 0, dz / d, s.id, 'breakable');
      if (s.splash) blast(s.x, s.y, s.z, s.splash, s.sdmg, s.kb * 0.7, 3, s.el, 'splash', s.owner, s.team, s.st, s.id, '');
      if (host) propHit(i, b, s.dmg * (D() ? 1 : s.vsBuild || 1), s.el, s.x, s.y, s.z, s.vx, s.vz);
      killShot(s);
      return true;
    }
    return false;
  }

  function braziers(s) {
    const B = ctx.arena.braziers; if (!B) return;
    for (let i = 0; i < B.length; i++) {
      const b = B[i], dx = s.x - b.x, dy = s.y - b.y, dz = s.z - b.z, R = s.r + b.r;
      if (dx * dx + dy * dy + dz * dz > R * R) continue;
      const c = clash('boost', 'fire', s.x, s.y, s.z);
      c.s = [shotState(s, Math.min(3, s.pow + 1), 1)];
      s.boosted = 1;
      commit(c);
      return;
    }
  }

  function touches(s, f) {
    const b = f.b, dx = s.x - b.x, dz = s.z - b.z, dy = s.y < b.y ? b.y - s.y : s.y > b.y + b.h ? s.y - b.y - b.h : 0, R = s.r + b.r;
    return dx * dx + dz * dz + dy * dy < R * R;
  }

  // only fighters simulated here; returns 1 when the shot is used up, 2 when it was reflected, 0 otherwise
  function touchFighters(s) {
    const F = fighters();
    for (let i = 0; i < F.length; i++) {
      const f = F[i]; if (!f.local || f.alive === false || !f.b) continue;
      const bit = 1 << (f.num & 15);
      if (s.mask & bit || !touches(s, f)) continue;
      if (!hostile(s.owner, s.team, f)) {
        // a team-mate's shot cracks a frozen friend free
        if (f.id !== s.owner && f.status && f.status.frozen > 0) {
          clearSt(); hurt(f, 0, 0, 0, 0, s.owner, s.el, 'free', s.id);
          consumeHit(s, f, 'hit'); return 1;
        }
        continue;
      }
      let sp = Math.sqrt(s.vx * s.vx + s.vz * s.vz); const ux = sp > 1e-6 ? s.vx / sp : 0, uz = sp > 1e-6 ? s.vz / sp : 0;
      clearSt(); addSt(s.st); if ((s.lit || s.molten) && st.burn < 2) st.burn = 2;
      const v = hurt(f, s.dmg, ux * s.kb, s.kb > 0 ? Math.min(5, 1 + s.kb * 0.25) : 0, uz * s.kb, s.owner, s.el, s.kind, s.id);
      if (v === 'pass') { s.mask |= bit; continue; }
      if (v === 'reflect') { reflect(s, f); return 2; }
      if (v === 'guard' && s.pow >= 3) { s.mask |= bit; emit('hit', s.el, s.kind, s.pow, s.x, s.y, s.z, -ux, 0, -uz, s.id, 'guard'); continue; }
      consumeHit(s, f, v === 'guard' ? 'guard' : 'hit');
      return 1;
    }
    return 0;
  }
  function consumeHit(s, f, v) {
    const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz) || 1, d = Math.round(took * 10) / 10;
    const ev = emit('hit', s.el, s.kind, s.pow, s.x, s.y, s.z, -s.vx / sp, -s.vy / sp, -s.vz / sp, s.id, v);
    if (ev) { ev.by = s.owner; ev.d = d; }
    if (s.splash) blast(s.x, s.y, s.z, s.splash, s.sdmg, s.kb * 0.7, 3, s.el, 'splash', s.owner, s.team, s.st, s.id, f.id);
    let j = '';
    if (s.jd > 0) {                                 // a jumping bolt: the victim's client names the next foe (nearest, then id)
      const n = nearestFoe(f.b.x, f.b.y, f.b.z, s.jr, s.owner, s.team, [f.id]);
      if (n) { j = n.id; jump(s, n, s.x, s.y, s.z); }
    }
    gone.add(s.id);
    killShot(s);
    const m ={ sid: s.id, f: f.id, v, x: s.x, y: s.y, z: s.z, by: s.owner, d }; if (j) m.j = j;
    send('hit', m);
  }
  // the arc of a jumping bolt; its target's own client hurts it if it is really that close to where the bolt struck
  function jump(s, n, x, y, z) {
    if (!n.b || n.alive === false || n.id === s.owner || !hostile(s.owner, s.team, n)) return;
    emitArc(s.el, 'spark', s.pow, x, y, z, n.b.x, chestY(n), n.b.z, s.id, n.id);
    if (!n.local || Math.hypot(n.b.x - x, n.b.z - z) > s.jr + n.b.r + SLACK) return;
    clearSt();
    hurt(n, s.jd, 0, 0, 0, s.owner, s.el, 'spark', 0);
    emit('hit', s.el, 'spark', s.pow, n.b.x, chestY(n), n.b.z, 0, 1, 0, s.id, 'spark');
  }
  function reflect(s, f) {
    const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz), cp = Math.cos(f.pitch || 0);
    const dx = Math.sin(f.yaw || 0) * cp, dy = Math.sin(f.pitch || 0), dz = Math.cos(f.yaw || 0) * cp;
    s.owner = f.id; s.team = Number.isInteger(f.team) ? f.team : -1; s.mask = 0; s.rc++; s.age = 0; s.tgt = '';
    s.vx = dx * sp; s.vy = dy * sp; s.vz = dz * sp;
    s.x = f.b.x + dx * (f.b.r + s.r + 0.2); s.y = f.b.y + 1.3 + dy * (f.b.r + s.r); s.z = f.b.z + dz * (f.b.r + s.r + 0.2);
    emit('reflect', s.el, s.kind, s.pow, s.x, s.y, s.z, dx, dy, dz, s.id, 'reflect');
    send('refl', { sid: s.id, f: s.owner, team: s.team, rc: s.rc, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz });
  }

  // ring, cone and wave: hit each local foe once
  // does the ring / cone / whip / wave of s reach the body b? -> its lift (and aux.x/z the push direction), or NaN
  const aux = { x: 0, z: 0, d: 0 };
  function areaGeom(s, b) {
    const dx = b.x - s.x, dz = b.z - s.z, d = Math.sqrt(dx * dx + dz * dz), h = b.h || 1;
    aux.x = d > 0.01 ? dx / d : 0; aux.z = d > 0.01 ? dz / d : 0; aux.d = d;
    if (s.kind === 'ring') return d > s.r + b.r || d < s.r - 1.0 || b.y > s.y + 0.7 ? NaN : 3;     // jump over it
    if (s.kind === 'clap' || s.kind === 'awaken') return d > s.r + b.r || d < s.r - 2 || Math.abs(b.y - s.y) > 3 ? NaN : s.ky || 3;   // these cannot be jumped
    if (s.kind === 'cone') return d > s.r + b.r || d < s.r - 2.5 || (d > 1 && (dx * s.dx + dz * s.dz) / d < COS30) || !(b.onGround || b.y - s.y < 0.3) ? NaN : 2;      // airborne fighters are not shaken
    if (s.kind === 'whip') return d > s.r + b.r || d < s.r - 4 || Math.abs(b.y - s.y) > 3 || dx * s.dx + dz * s.dz < 0 || (d > 1 && (dx * s.dx + dz * s.dz) / d < Math.cos(s.cone)) ? NaN : s.ky;      // never behind her; kb < 0 pulls toward her
    const along = dx * s.dx + dz * s.dz, lat = -dx * s.dz + dz * s.dx;
    if (along < -1.5 || along > 1.2 || Math.abs(lat) > s.r || b.y > s.y + s.h || b.y + h < s.y - 0.5) return NaN;
    aux.x = s.dx; aux.z = s.dz; return s.ky || 4;
  }
  function areaHits(s) {
    const F = fighters();
    for (let i = 0; i < F.length; i++) {
      const f = F[i]; if (!f.local || f.alive === false || !f.b || !hostile(s.owner, s.team, f)) continue;
      const bit = 1 << (f.num & 15); if (s.mask & bit) continue;
      const b = f.b, ky = areaGeom(s, b); if (ky !== ky) continue;
      const ux = aux.x, uz = aux.z, d = aux.d;
      s.mask |= bit;
      clearSt(); addSt(s.st);
      const kb = s.kb < 0 ? s.kb * Math.min(1, d / 3) : s.kb;      // a pull eases off close to the caster: no flinging through her
      hurt(f, s.dmg, ux * kb, ky, uz * kb, s.owner, s.el, s.kind, s.id);
      emit('hit', s.el, s.kind, s.pow, b.x, b.y + 1, b.z, -ux, 0, -uz, s.id, s.kind);
    }
    if (!isHost() || !(s.dmg > 0)) return;
    const L = propList(); if (!L) return;      // the host: each prop once per ring / cone / wave
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p || p.broken || (s.pm && s.pm.has(i))) continue;
      const ky = areaGeom(s, p); if (ky !== ky) continue;
      (s.pm || (s.pm = new Set())).add(i);
      propHit(i, p, s.dmg, s.el, p.x - aux.x * (p.r || 0.5), s.y + 1, p.z - aux.z * (p.r || 0.5), aux.x, aux.z);
    }
  }

  function shotState(s, np, boosted) {
    const k = np / s.pow;
    return { id: s.id, el: s.el, pow: np, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, r: Math.round(s.r * (0.5 + 0.5 * k) * 1000) / 1000,
      dmg: Math.round(s.dmg * k * 10) / 10, molten: s.molten, lit: s.lit, bo: boosted ? 1 : s.boosted };
  }

  // ---------- zones ----------
  function zoneFighters(z, dt, tick) {
    const k = z.kind;
    if (k === 'telegraph' || k === 'fist' || k === 'gust' || k === 'trail' || k === 'surfer' || k === 'drain' || k === 'shadow'
      || k === 'spout' || k === 'skybolt' || k === 'preta' || k === 'sig') return;
    const pull = k === 'cyclone' || k === 'twister' || (k === 'firetornado' && z.base === 'cyclone');
    const reach = pull ? z.r * 1.7 : k === 'tempest' ? z.r * 1.6 : z.r;
    for (let i = 0; i < locals.length; i++) {
      const f = locals[i], b = f.b, env = f.env;
      if (f.alive === false) continue;
      const foe = hostile(z.owner, z.team, f), bit = 1 << (f.num & 15);
      if (b.y + b.h < z.y - 0.3 || b.y > z.y + z.h) { if (k === 'fireline') z.mask &= ~bit; continue; }
      if (k === 'fireline') {
        const inside = segD2(b.x, b.z, z.x, z.z, z.x1, z.z1) < (z.r + b.r) * (z.r + b.r);
        if (!inside) { z.mask &= ~bit; continue; }
        if (foe && !(z.mask & bit)) {
          z.mask |= bit; clearSt(); addSt(z.st);
          hurt(f, z.dmg, 0, 0, 0, z.owner, 'fire', 'zone', z.id);
          emit('hit', 'fire', 'fireline', 1, b.x, b.y + 1, b.z, 0, 1, 0, z.id, 'zone');
        }
        continue;
      }
      if (k === 'grasp') {                          // Gate of Naraka: grasping shadows along the gate
        if (foe && segD2(b.x, b.z, z.x, z.z, z.x1, z.z1) < (z.r + b.r) * (z.r + b.r) && env.slow > EL.shade.shape.slow) env.slow = EL.shade.shape.slow;
        continue;
      }
      const dx = z.x - b.x, dz = z.z - b.z, d2 = dx * dx + dz * dz, R = reach + b.r;
      if (d2 > R * R) continue;
      const d = Math.sqrt(d2), inR = d < z.r + b.r, ux = d > 0.05 ? dx / d : 0, uz = d > 0.05 ? dz / d : 0;
      switch (k) {
        case 'updraft':
          env.ay += b.vy < 9 ? 46 : GRAVITY; break;
        case 'geyser':
          if (foe) env.ay += b.vy < 12 ? 40 : GRAVITY; break;
        case 'steam': env.blind = true; env.douse = true; break;
        case 'dust': env.blind = true; if (foe && tick) dot(f, z, 'earth'); break;
        case 'mud': if (foe && env.slow > 0.55) env.slow = 0.55; break;
        case 'slick': if (foe && env.slow > 0.7) env.slow = 0.7; break;
        case 'burn': if (foe && tick) dot(f, z, 'fire'); break;
        case 'stormcloud':                          // rain under the cloud soaks (wet +1 every 2 s); the strikes are the host's
          if (foe && z.sec) { clearSt(); st.wet = 1; hurt(f, 0, 0, 0, 0, z.owner, 'water', 'dot', z.id); }
          break;
        case 'shock': if (foe && tick) dot(f, z, 'storm'); break;
        case 'shroud':
          if (foe) { env.blind = true; if (z.sec) dot(f, z, 'shade'); }
          else if (f.id === z.owner && z.sec && typeof f.heal === 'function') { f.heal(z.heal); emit('heal', 'shade', 'shroud', 1, b.x, chestY(f), b.z, 0, 1, 0, z.id, f.id); }
          break;
        case 'twister':                             // Vayu's wrath: pulls in, carries up, 5 a second
          if (!foe) break;
          env.ax += ux * z.pull - uz * 8; env.az += uz * z.pull + ux * 8;
          if (inR) env.ay += b.vy < 7 ? 38 : GRAVITY;
          if (tick) dot(f, z, 'wind');
          break;
        case 'ram': case 'whirl': case 'buffalo': case 'airavata':   // once per foe, pushed the way the owner is moving
          if (foe && !(z.mask & bit) && inR) {
            z.mask |= bit;
            const af = z.af; let vx = af ? af.b.vx : -dx, vz = af ? af.b.vz : -dz; const vl = Math.sqrt(vx * vx + vz * vz) || 1; vx /= vl; vz /= vl;
            clearSt(); hurt(f, z.dmg, vx * z.pow, z.ky || 4, vz * z.pow, z.owner, z.el, k, z.id);
            emit('hit', z.el, k, 2, b.x, b.y + 1, b.z, -vx, 0, -vz, z.id, k);
          }
          break;
        case 'blaze': if (foe && tick && inR) dot(f, z, 'fire'); break;
        case 'rain': env.douse = true; if (foe && z.sec) dot(f, z, 'water'); break;   // heals are in stepZone (allies anywhere)
        case 'tempest':
          if (f.id !== z.owner) { const p = 24 * (0.45 + 0.55 * Math.min(1, d / z.r)); env.ax += ux * p; env.az += uz * p; if (env.ay < 8) env.ay += 8; }
          break;
        default:                                    // cyclone, firetornado
          if (!pull) { env.ay += b.vy < 9 ? 46 : GRAVITY; if (foe && tick) dot(f, z, 'fire'); break; }
          if (!foe) break;
          env.ax += ux * 22 - uz * 12; env.az += uz * 22 + ux * 12;
          if (inR) env.ay += b.vy < 7 ? 40 : GRAVITY;
          if (tick) dot(f, z, k === 'firetornado' ? 'fire' : 'wind');
      }
    }
  }
  // Healing Rain: every ally inside shows a heal; the ones simulated here get it
  function rainHeal(z) {
    const F = fighters();
    for (let i = 0; i < F.length; i++) {
      const f = F[i], b = f.b; if (f.alive === false || !b || hostile(z.owner, z.team, f)) continue;
      const dx = b.x - z.x, dz = b.z - z.z, R = z.r + b.r;
      if (dx * dx + dz * dz > R * R || b.y + b.h < z.y - 0.3 || b.y > z.y + z.h) continue;
      emit('heal', 'water', 'rain', 1, b.x, b.y + 1.2, b.z, 0, 1, 0, z.id, f.id);
      if (f.local && typeof f.heal === 'function') f.heal(z.heal);
    }
  }
  // host, once a second: the cloud strikes the foe under it nearest its centre (then by id); the target's client applies it
  function cloudStrike(z, A) {
    const F = fighters(); let best = null, bd = Infinity;
    for (let i = 0; i < F.length; i++) {
      const g = F[i]; if (g.alive === false || !g.b || !hostile(z.owner, z.team, g) || g.b.y > z.y + z.h || g.b.y + g.b.h < z.y - 1) continue;
      const d = Math.hypot(g.b.x - z.x, g.b.z - z.z); if (d > z.r + g.b.r) continue;
      if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && best && g.id < best.id)) { bd = d; best = g; }
    }
    if (!best) return;
    const c = clash('strike', 'storm', best.b.x, best.b.y, best.b.z); c.zid = z.id; c.hv = [best.id];
    commit(c);
  }
  // Soul Drain, every 0.25 s on every client: the foe in the cone nearest to Yama (then by id) as this client sees it.
  // Its own client hurts it; Yama's own client heals him for half. The channel ends when Yama stops ('drain' act) or falls.
  function drainTick(z) {
    const o = z.af, A = EL.shade.t1;
    const F = fighters(), fx = Math.sin(o.yaw || 0), fz = Math.cos(o.yaw || 0), cosA = Math.cos(A.cone * Math.PI / 360);
    let v = null, bd = Infinity;
    for (let i = 0; i < F.length; i++) {
      const g = F[i]; if (g.alive === false || !g.b || !hostile(z.owner, z.team, g) || (z.lock && g.id !== z.lock)) continue;      // a locked foe only: two foes' clients never both think they are the one
      const dx = g.b.x - o.b.x, dz = g.b.z - o.b.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d > A.reach + g.b.r || Math.abs(g.b.y - o.b.y) > 3 || (d > 0.6 && (dx * fx + dz * fz) / d < cosA) || walled(o.b.x, o.b.y, o.b.z, g.b)) continue;
      if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && v && g.id < v.id)) { bd = d; v = g; }
    }
    z.tgt = v ? v.id : '';
    if (!v) return;
    emitArc('shade', 'drain', 1, v.b.x, chestY(v), v.b.z, o.b.x, chestY(o), o.b.z, z.id, v.id);
    if (v.local) { clearSt(); hurt(v, z.dmg, 0, 0, 0, z.owner, 'shade', 'drain', 0); emit('hit', 'shade', 'drain', 1, v.b.x, chestY(v), v.b.z, 0, 1, 0, z.id, 'drain'); }
    if (o.local && typeof o.heal === 'function') { o.heal(z.dmg * A.heal); emit('heal', 'shade', 'drain', 1, o.b.x, chestY(o), o.b.z, 0, 1, 0, z.id, o.id); }
  }
  function dot(f, z, el) {
    clearSt(); addSt(z.st);
    hurt(f, z.dmg, 0, 0, 0, z.owner, el, 'dot', z.id);
  }

  function fireTelegraph(z) {
    const x = z.x, y = z.y, zz = z.z, ow = z.owner, tm = z.team;
    if (z.what === 'geyser') {
      const A = EL.water.special;
      blast(x, y, zz, A.radius, A.dmg, 0, A.ky, 'water', 'geyser', ow, tm, A.status, z.id, '');
      mkZone(z.rid, 'geyser', 'water', ow, tm, x, y, zz, A.radius, 6, 0.8);
    } else if (z.what === 'meteor') {
      const A = EL.fire.ult;
      emit('impact', 'fire', 'meteor', 3, x, y, zz, 0, 1, 0, z.id, 'meteor');
      blast(x, y, zz, A.radius, A.dmg, A.kb, A.ky, 'fire', 'meteor', ow, tm, A.status, z.id, '');
      mkZone(z.rid, 'burn', 'fire', ow, tm, x, y, zz, A.groundR, 1.5, A.groundLife);
    } else if (z.what === 'fist') {
      const A = EL.earth.ult;
      blast(x, y, zz, A.radius, A.dmg, 4, A.ky, 'earth', 'fist', ow, tm, null, z.id, '');
      mkZone(z.rid, 'fist', 'earth', ow, tm, x, y, zz, A.radius, 4, 1);
      mkPiece(z.rid + 1, z.rid + 1, 'earth', 'rock', ow, tm, x, y, zz, A.rock, A.rock, A.rock, A.rockHp, A.rockLife, 0);
    } else if (z.what === 'tempest') {
      const A = EL.wind.ult;
      emit('impact', 'wind', 'tempest', 3, x, y, zz, 0, 1, 0, z.id, 'tempest');
      blast(x, y + 1, zz, A.radius, A.dmg, A.kb, A.ky, 'wind', 'tempest', ow, tm, null, z.id, '');
    } else if (z.what === 'pillar') {
      const A = EL.fire.t2;
      emit('impact', 'fire', 'pillar', 2, x, y, zz, 0, 1, 0, z.id, 'pillar');
      blast(x, y + 0.5, zz, A.radius, A.dmg, 0, A.ky, 'fire', 'pillar', ow, tm, A.status, z.id, '');
    } else if (z.what === 'spike' || z.what === 'fissure') {
      const el = z.what === 'spike' ? 'water' : 'earth', A = EL[el].t2;
      emit('impact', el, z.what, 2, x, y, zz, 0, 1, 0, z.id, z.what);
      blast(x, y + 0.5, zz, A.radius, A.dmg, 2, A.ky, el, z.what, ow, tm, A.status, z.id, '');
      if (z.rid) mkPiece(z.rid, z.rid, el, el === 'water' ? 'ice' : 'rock', ow, tm, x, y, zz, A.piece[0], A.piece[1], A.piece[2], A.pieceHp, A.pieceLife, 0);
    } else if (z.what === 'judgment') {           // each victim's own client knows the health it is missing
      const A = EL.shade.ult;
      emit('impact', 'shade', 'judgment', 3, x, y, zz, 0, 1, 0, z.id, 'judgment');
      for (let i = 0; i < locals.length; i++) {
        const f = locals[i], b = f.b; if (f.alive === false || !hostile(ow, tm, f)) continue;
        if (Math.hypot(b.x - x, b.z - zz) > A.radius + b.r || b.y > y + 4 || b.y + b.h < y - 1) continue;
        const miss = fin(f.hp) ? clamp(MAXHP - f.hp, 0, MAXHP) : 0;
        clearSt(); addSt(A.status);
        hurt(f, Math.round((A.dmg + A.missing * miss) * 10) / 10, 0, 2, 0, ow, 'shade', 'judgment', z.id);
        emit('hit', 'shade', 'judgment', 3, b.x, chestY(f), b.z, 0, 1, 0, z.id, 'judgment');
      }
    } else if (z.what === 'mshock') {             // the Meteor's ground shock where the spiked foe lands
      const S = MSHOCK;
      emit('impact', z.el, 'mshock', 2, x, y, zz, 0, 1, 0, z.id, 'mshock');
      blast(x, y + 0.5, zz, S.radius, S.dmg, 4, 3, z.el, 'mshock', ow, tm, null, z.id, '');
    } else if (z.what === 'vacuum') {
      const A = EL.wind.t1;
      emit('impact', 'wind', 'vacuum', 2, x, y, zz, 0, 1, 0, z.id, 'vacuum');
      blast(x, y + 1, zz, A.radius, A.dmg, -A.pull, A.ky, 'wind', 'vacuum', ow, tm, null, z.id, '');     // negative push: into the centre
    }
  }

  function stepZone(z, dt, tick) {
    const prev = z.age; z.age += dt;
    if (z.att) {
      const af = byId(z.att); z.af = af;
      if (af && af.b) { z.x = af.b.x; z.y = af.b.y; z.z = af.b.z; }
    }
    if (z.kind === 'twister') {                     // chases its foe as this client sees him (only his own client is hurt by it)
      const g = z.tgt ? byId(z.tgt) : null, A = EL.wind.wrath;
      if (g && g.b && g.alive !== false) { const dx = g.b.x - z.x, dz = g.b.z - z.z, l = Math.hypot(dx, dz); z.vx = l > 0.2 ? dx / l * A.speed : 0; z.vz = l > 0.2 ? dz / l * A.speed : 0; }
      if (tick) { const d = D(); if (d && d.impulse) d.impulse(z.x, z.y + 1, z.z, z.r * 1.6, 8, 10); }      // loose debris is thrown up (cosmetic)
    }
    if (z.vx || z.vz) { z.x += z.vx * dt; z.z += z.vz * dt; const g = ground(z.x, z.z, z.y + 1.5); if (fin(g) && g > z.y - 3) z.y = g; }
    if (z.kind === 'telegraph') {
      if (z.age >= z.life) { killZone(z); fireTelegraph(z); }
      return;
    }
    if (z.dl > 0 && !z.k && z.age >= z.dl) wrathStrike(z);
    if (tick && isHost()) propsZone(z);
    if (z.kind === 'trail') {
      const A = EL.fire.move;
      while (z.k < 4 && z.age >= z.k * 0.1) { mkZone(z.rid + z.k, 'burn', 'fire', z.owner, z.team, z.x, z.y, z.z, A.trailR, 1.5, A.trailLife); z.k++; }
    } else if (z.kind === 'surfer') {
      const A = EL.water.move;
      while (z.k < 8 && z.age >= z.k * 0.15) {
        if (z.age < 0.2 || (z.af && z.af.act === 'surf')) mkZone(z.rid + z.k, 'slick', 'water', z.owner, z.team, z.x, z.y, z.z, A.slickR, 0.5, A.slickLife);
        z.k++;
      }
    } else if (z.kind === 'fireline' && (prev | 0) !== (z.age | 0)) z.mask = 0;   // standing in it burns again every second
    else if (z.kind === 'blaze' && z.age > 0.6) {
      const st0 = z.af && z.af.status;            // a water hit ends the aura (the controller clears status.blaze)
      if (!z.af || z.af.alive === false || (st0 && typeof st0.blaze === 'number' && st0.blaze <= 0)) z.life = z.age;
    } else if (z.kind === 'rain') {
      z.sec = (prev | 0) !== (z.age | 0);
      if (tick) rainHeal(z);
    } else if (z.kind === 'shroud') z.sec = (prev | 0) !== (z.age | 0);
    else if (z.kind === 'stormcloud') {
      const A = EL.storm.shape;
      z.sec = ((prev / A.soak) | 0) !== ((z.age / A.soak) | 0);
      if ((prev | 0) !== (z.age | 0) && isHost()) cloudStrike(z, A);
    } else if (z.kind === 'drain') {               // ticks by its own age (0.2, 0.45 .. 1.45: six in a full channel), not the shared dot clock
      const o = z.af;
      if (!o || !o.b || o.alive === false || (z.age > 0.2 && o.act !== 'drain')) z.life = z.age;
      else if ((((prev + 0.05) / 0.25) | 0) !== (((z.age + 0.05) / 0.25) | 0)) drainTick(z);
    }
    else if (z.kind === 'grasp' && tick && z.age > 0.5) {      // the shadows go with the gate
      let any = false; for (let i = 0; i < constructs.length && !any; i++) any = !constructs[i].dead && constructs[i].gid === z.rid;
      if (!any) z.life = z.age;
    }
    if (locals.length) zoneFighters(z, dt, tick);
    if (z.age >= z.life) { killZone(z); if (!z.hidden) emit('expire', z.el, z.kind, z.pow, z.x, z.y, z.z, 0, 1, 0, z.id, z.kind); }
  }

  // ---------- host decisions ----------
  function clash(what, el, x, y, z) { return { c: 1e10 + (clashSeq++ % 1e9), what, el, x, y, z, ts: now() }; }
  function commit(c) { applyClash(c, 0); send('clash', c); }

  function zoneAt(kind, x, y, z, owner, team, r, h, life) {
    const g = ground(x, z, y + 0.5), gy = fin(g) && g > y - 6 ? g : y - 1;
    return { id: hostId(), kind, el: kind === 'steam' || kind === 'slick' ? 'water' : kind === 'burn' ? 'fire' : kind === 'shock' ? 'storm' : 'earth', owner, team, x, y: gy, z, r, h, life };
  }
  // the reaction left where two different elements met (shot+shot tie)
  function tieReaction(c, ea, eb, x, y, z) {
    const has = (q) => ea === q || eb === q;
    if (ea === eb) return;
    if (has('fire') && has('water')) { c.r = 'steam'; c.zs = [zoneAt('steam', x, y, z, '', -1, 4, 4, 4)]; }
    else if (has('fire') && has('wind')) { c.r = 'firestorm'; c.zs = [zoneAt('burn', x, y, z, '', -1, 3, 1.5, 3)]; }
    else if (has('fire') && has('earth')) { c.r = 'molten'; const q = zoneAt('burn', x, y, z, '', -1, 2.5, 1.5, 3); q.molten = 1; c.zs = [q]; }
    else if (has('water') && has('earth')) { c.r = 'mud'; c.zs = [zoneAt('mud', x, y, z, '', -1, 3.5, 1.2, 6)]; }
    else if (has('water') && has('wind')) { c.r = 'sleet'; c.bl = [{ x, y, z, r: 5, dmg: 2, kb: 0, ky: 0, el: 'water', kind: 'sleet', owner: '', team: -1, chill: 2.5 }]; }
    else if (has('earth') && has('wind')) { c.r = 'dust'; c.zs = [zoneAt('dust', x, y, z, '', -1, 4, 4, 4)]; }
    else if (has('storm') && has('water')) { c.r = 'shock'; c.zs = [zoneAt('shock', x, y, z, '', -1, 3, 1, 1.5)]; }
    // storm and shade meet everything else without a reaction: both shots are simply gone
  }

  function shotVsShot(dt) {
    const T = teams();
    for (let i = 0; i < shots.length; i++) {
      const a = shots[i]; if (a.dead || !PROJ[a.kind] || a.wait > 0) continue;
      for (let j = i + 1; j < shots.length; j++) {
        const b = shots[j]; if (b.dead || !PROJ[b.kind] || b.wait > 0 || a.owner === b.owner || (T && a.team === b.team && a.team >= 0)) continue;
        const px = a.x - b.x, py = a.y - b.y, pz = a.z - b.z, vx = a.vx - b.vx, vy = a.vy - b.vy, vz = a.vz - b.vz, R = a.r + b.r;
        const reach = R + (Math.abs(vx) + Math.abs(vy) + Math.abs(vz)) * dt;
        if (px > reach || px < -reach || pz > reach || pz < -reach || py > reach || py < -reach) continue;
        const vv = vx * vx + vy * vy + vz * vz;
        const t = vv > 1e-9 ? clamp(-(px * vx + py * vy + pz * vz) / vv, -dt, 0) : 0;
        const qx = px + vx * t, qy = py + vy * t, qz = pz + vz * t;
        if (qx * qx + qy * qy + qz * qz > R * R) continue;
        const mx = (a.x + a.vx * t + b.x + b.vx * t) / 2, my = (a.y + a.vy * t + b.y + b.vy * t) / 2, mz = (a.z + a.vz * t + b.z + b.vz * t) / 2;
        const ea = a.pow + (BEATS[a.el] === b.el ? 1 : 0), eb = b.pow + (BEATS[b.el] === a.el ? 1 : 0);
        if (ea === eb) {
          const c = clash('tie', a.el, mx, my, mz); c.rm = [a.id, b.id];
          tieReaction(c, a.el, b.el, mx, my, mz);
          commit(c);
        } else {
          const w = ea > eb ? a : b, l = w === a ? b : a;
          const c = clash('beat', w.el, mx, my, mz); c.rm = [l.id]; c.s = [shotState(w, Math.max(1, w.pow - l.pow), 0)];
          commit(c);
        }
        if (a.dead) break;
      }
    }
  }

  function shotInZone(s, z) {
    if (s.kind === 'wave') {
      const dx = z.x - s.x, dz = z.z - s.z, along = dx * s.dx + dz * s.dz, lat = -dx * s.dz + dz * s.dx;
      return along > -1.5 - z.r && along < 1.2 + z.r && Math.abs(lat) < s.r + z.r;
    }
    if (s.y < z.y - s.r || s.y > z.y + z.h + s.r) return false;
    const R = z.r + s.r;
    if (z.kind === 'fireline') return segD2(s.x, s.z, z.x, z.z, z.x1, z.z1) < R * R;
    const dx = s.x - z.x, dz = s.z - z.z; return dx * dx + dz * dz < R * R;
  }
  // put out a fire zone: a fire tornado goes back to plain wind
  function douseOps(c, z) {
    if (z.kind === 'firetornado' && !z.tk) (c.zu || (c.zu = [])).push({ id: z.id, kind: z.base });
    else (c.zrm || (c.zrm = [])).push(z.id);
  }
  function shotVsZone() {
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]; if (s.dead || s.wait > 0 || !(PROJ[s.kind] || s.kind === 'wave')) continue;
      for (let j = 0; j < zones.length && !s.dead; j++) {
        const z = zones[j]; if (z.dead || s.lz === z.id) continue;
        if (s.el === 'storm' && WATERZ[z.kind]) {          // lightning electrifies water
          if (shotInZone(s, z)) { s.lz = z.id; const c = clash('shock', 'storm', z.x, z.y, z.z); c.zs = [zoneAt('shock', z.x, z.y + 0.5, z.z, s.owner, s.team, Math.min(z.r, 5), 1, 1.5)]; commit(c); }
          continue;
        }
        if (z.kind === 'shroud' && s.el === 'fire') {        // fire burns away the edge of Death's Shroud
          if (shotInZone(s, z)) { s.lz = z.id; const c = clash('burnaway', 'fire', s.x, s.y, s.z); c.zr = [z.id, Math.max(2, Math.round((z.r - 1.5) * 10) / 10)]; commit(c); }
          continue;
        }
        const ze = ZEL[z.kind]; if (!ze || !shotInZone(s, z)) continue;
        const k = z.kind, wind = k === 'updraft' || k === 'cyclone';
        let c = null;
        if (s.kind === 'wave') {
          if (ze === 'fire') { c = clash('douse', 'water', z.x, z.y + 0.5, z.z); douseOps(c, z); c.zs = [zoneAt('steam', z.x, z.y + 0.5, z.z, '', -1, 3, 3, 2.5)]; }
        } else if (s.el === 'fire') {
          if (k === 'slick') { c = clash('steam', 'fire', z.x, z.y + 0.5, z.z); c.zrm = [z.id]; c.rm = [s.id]; c.zs = [zoneAt('steam', z.x, z.y + 0.5, z.z, '', -1, 4, 4, 4)]; }
          else if (wind) { c = clash('firetornado', 'fire', z.x, z.y + 1, z.z); c.zu = [{ id: z.id, kind: 'firetornado' }]; c.rm = [s.id]; }
        } else if (s.el === 'water') {
          if (ze === 'fire') { c = clash('steam', 'water', s.x, s.y, s.z); douseOps(c, z); c.rm = [s.id]; c.zs = [zoneAt('steam', s.x, s.y, s.z, '', -1, 4, 4, 4)]; }
          else if (wind) { c = clash('sleet', 'water', z.x, z.y + 1.5, z.z); c.rm = [s.id]; c.bl = [{ x: z.x, y: z.y + 1.5, z: z.z, r: 5, dmg: 2, kb: 0, ky: 0, el: 'water', kind: 'sleet', owner: s.owner, team: s.team, chill: 2.5 }]; }
          else if (k === 'dust') { c = clash('mud', 'water', z.x, z.y, z.z); c.zrm = [z.id]; c.rm = [s.id]; c.zs = [zoneAt('mud', z.x, z.y + 0.5, z.z, '', -1, 3.5, 1.2, 6)]; }
        } else if (s.el === 'wind') {
          if (ze === 'fire' && !s.lit) { c = clash('firestorm', 'fire', s.x, s.y, s.z); const u = shotState(s, s.pow, 0); u.el = 'fire'; u.lit = 1; u.dmg = Math.round(s.dmg * 15) / 10; c.s = [u]; }
        } else if (s.el === 'earth') {
          if (ze === 'fire' && !s.molten) { c = clash('molten', 'fire', s.x, s.y, s.z); const u = shotState(s, s.pow, 0); u.molten = 1; u.dmg = s.dmg + 6; c.s = [u]; }
          else if (wind) { c = clash('dust', 'earth', z.x, z.y + 1, z.z); c.rm = [s.id]; c.zs = [zoneAt('dust', z.x, z.y + 0.5, z.z, s.owner, s.team, 4, 4, 4)]; }
          else if (k === 'slick') { c = clash('mud', 'earth', z.x, z.y, z.z); c.zrm = [z.id]; c.zs = [zoneAt('mud', z.x, z.y + 0.5, z.z, '', -1, 3.5, 1.2, 6)]; }
        }
        s.lz = z.id;
        if (c) commit(c);
      }
      if (s.el === 'storm' && !s.wz && !s.dead) poolShock(s);
    }
  }
  // host: lightning that reaches an arena pool electrifies the water around it (once per shot)
  function poolShock(s) {
    const W = ctx.arena.water; if (!W) return;
    for (let i = 0; i < W.length; i++) {
      const w = W[i]; if (s.x < w.x0 || s.x > w.x1 || s.z < w.z0 || s.z > w.z1 || s.y > w.y + 0.5 + s.r || s.y < w.y - 1.5) continue;
      s.wz = 1;
      const c = clash('shock', 'storm', s.x, w.y, s.z);
      c.zs = [{ id: hostId(), kind: 'shock', el: 'storm', owner: s.owner, team: s.team, x: s.x, y: w.y, z: s.z, r: 3, h: 1, life: 1.5 }];
      commit(c);
      return;
    }
  }

  function zonesTouch(a, b) {
    const R = a.r + b.r;
    if (a.kind === 'fireline') return segD2(b.x, b.z, a.x, a.z, a.x1, a.z1) < R * R;
    if (b.kind === 'fireline') return segD2(a.x, a.z, b.x, b.z, b.x1, b.z1) < R * R;
    const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz < R * R && Math.abs(a.y - b.y) < Math.max(a.h, b.h) + 1;
  }
  function zoneVsZone() {
    for (let i = 0; i < zones.length; i++) {
      const a = zones[i]; if (a.dead || !ZEL[a.kind]) continue;
      for (let j = i + 1; j < zones.length && !a.dead; j++) {
        const b = zones[j]; if (b.dead || !ZEL[b.kind] || !zonesTouch(a, b)) continue;
        const ea = ZEL[a.kind], eb = ZEL[b.kind], c = zoneReact(a, ea, b, eb) || zoneReact(b, eb, a, ea);
        if (c) commit(c);
      }
    }
  }
  function zoneReact(a, ea, b, eb) {
    const wind = a.kind === 'updraft' || a.kind === 'cyclone';
    if (a.kind === 'rain' && (b.kind === 'burn' || b.kind === 'fireline' || b.kind === 'firetornado')) {
      const c = clash('douse', 'water', b.x, b.y + 0.5, b.z); douseOps(c, b);
      if (b.kind === 'firetornado') c.zs = [zoneAt('steam', b.x, b.y + 0.5, b.z, '', -1, 3, 3, 2.5)];
      return c;
    }
    if (a.kind === 'rain') return null;
    if (ea === 'fire' && b.kind === 'slick') {
      const c = clash('steam', 'water', b.x, b.y + 0.5, b.z); c.zrm = [b.id]; douseOps(c, a); c.zs = [zoneAt('steam', b.x, b.y + 0.5, b.z, '', -1, 4, 4, 4)]; return c;
    }
    if (a.kind === 'steam' && b.kind === 'burn') { const c = clash('steam', 'water', b.x, b.y + 0.5, b.z); c.zrm = [b.id]; return c; }
    if (wind && (b.kind === 'burn' || b.kind === 'fireline')) { const c = clash('firetornado', 'fire', a.x, a.y + 1, a.z); c.zu = [{ id: a.id, kind: 'firetornado' }]; return c; }
    if (wind && b.kind === 'slick') {
      const c = clash('sleet', 'water', a.x, a.y + 1.5, a.z); c.zrm = [b.id];
      c.bl = [{ x: a.x, y: a.y + 1.5, z: a.z, r: 5, dmg: 2, kb: 0, ky: 0, el: 'water', kind: 'sleet', owner: a.owner, team: a.team, chill: 2.5 }]; return c;
    }
    if (wind && b.kind === 'mud') { const c = clash('dust', 'earth', b.x, b.y + 0.5, b.z); c.zrm = [b.id]; c.zs = [zoneAt('dust', b.x, b.y + 0.5, b.z, a.owner, a.team, 4, 4, 4)]; return c; }
    if (a.kind === 'slick' && b.kind === 'dust') { const c = clash('mud', 'earth', b.x, b.y + 0.5, b.z); c.zrm = [a.id, b.id]; c.zs = [zoneAt('mud', b.x, b.y + 0.5, b.z, '', -1, 3.5, 1.2, 6)]; return c; }
    return null;
  }

  // host, 4 times a second: fire zones melt the ice they touch (walls, stairs, spikes) into a wet slick
  function meltIce() {
    let c = null;
    for (let j = 0; j < constructs.length; j++) {
      const p = constructs[j]; if (p.dead || p.kind !== 'ice' || p.rise <= 0) continue;
      const top = p.y + p.h * p.rise, half = (p.w > p.d ? p.w : p.d) * 0.5;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i]; if (z.dead || !FIREZ[z.kind] || z.y > top + 0.2 || z.y + z.h < p.y) continue;
        const R = z.r + half;
        const d2 = z.kind === 'fireline' ? segD2(p.x, p.z, z.x, z.z, z.x1, z.z1) : (p.x - z.x) * (p.x - z.x) + (p.z - z.z) * (p.z - z.z);
        if (d2 > R * R) continue;
        if (!c) { c = clash('melt', 'fire', p.x, p.y + 0.5, p.z); c.p = []; c.zs = []; }
        const hp = Math.max(0, Math.round((p.hp - 10) * 10) / 10);
        c.p.push(p.id, hp);
        if (hp <= 0) c.zs.push({ id: hostId(), kind: 'slick', el: 'water', owner: '', team: -1, x: p.x, y: p.y, z: p.z, r: 1.6, h: 0.5, life: 4 });
        break;
      }
      if (c && c.p.length >= 48) break;
    }
    if (c) commit(c);
  }

  // ---------- applying host decisions (host itself and every receiver) ----------
  function applyClash(c, lag) {
    if (!c || !okId(c.c) || clashSeen.has(c.c) || !okPos(c.x, c.y, c.z) || typeof c.what !== 'string' || CLASH_WHAT.indexOf(c.what) < 0) return false;
    if (c.rm !== undefined && !arr(c.rm)) return false;
    clashSeen.add(c.c);
    const el = okEl(c.el) ? c.el : 'fire';
    if (c.rm) for (const id of c.rm) if (okId(id)) { gone.add(id); const s = findShot(id); if (s) killShot(s); }
    if (arr(c.s)) for (const u of c.s) {
      if (!u || !okId(u.id) || !okEl(u.el) || !Number.isInteger(u.pow) || u.pow < 1 || u.pow > 3 || !okPos(u.x, u.y, u.z)) continue;
      if (!num(u.vx, -200, 200) || !num(u.vy, -200, 200) || !num(u.vz, -200, 200) || !num(u.r, 0.05, 3) || !num(u.dmg, 0, 100)) continue;
      const s = findShot(u.id); if (!s) continue;
      s.el = u.el; s.pow = u.pow; s.x = u.x; s.y = u.y; s.z = u.z; s.vx = u.vx; s.vy = u.vy; s.vz = u.vz; s.r = u.r; s.dmg = u.dmg;
      s.molten = u.molten ? 1 : 0; s.lit = u.lit ? 1 : 0; if (u.bo) s.boosted = 1;
      if (lag > 0) advShot(s, lag);
    }
    if (arr(c.zrm)) for (const id of c.zrm) if (okId(id)) { gone.add(id); const z = findZone(id); if (z) { killZone(z); emit('expire', z.el, z.kind, 1, z.x, z.y, z.z, 0, 1, 0, id, 'react'); } }
    if (arr(c.zr)) for (let i = 0; i + 1 < c.zr.length; i += 2) {      // a shroud burnt smaller
      const z = okId(c.zr[i]) && num(c.zr[i + 1], 1, 12) ? findZone(c.zr[i]) : null;
      if (z && z.kind === 'shroud' && c.zr[i + 1] < z.r) z.r = c.zr[i + 1];
    }
    if (arr(c.hv) && okId(c.zid)) {                  // a Storm Cloud strike: the target's own client checks it stands under that cloud
      const z = findZone(c.zid), f = okStr(c.hv[0]) ? byId(c.hv[0]) : null;
      if (z && z.kind === 'stormcloud' && f && f.b && f.alive !== false && hostile(z.owner, z.team, f)) {
        emitArc('storm', 'strike', 2, z.x, z.y + z.h, z.z, f.b.x, chestY(f), f.b.z, z.id, f.id);
        if (f.local && Math.hypot(f.b.x - z.x, f.b.z - z.z) <= z.r + f.b.r + SLACK) {
          clearSt(); hurt(f, EL.storm.shape.dmg, 0, 0, 0, z.owner, 'storm', 'strike', 0);
          emit('hit', 'storm', 'strike', 2, f.b.x, chestY(f), f.b.z, 0, 1, 0, z.id, 'strike');
        }
      }
    }
    if (arr(c.zu)) for (const u of c.zu) {
      if (!u || !okId(u.id) || (u.kind !== 'firetornado' && u.kind !== 'updraft' && u.kind !== 'cyclone')) continue;
      const z = findZone(u.id); if (!z) continue;
      z.kind = u.kind; z.el = u.kind === 'firetornado' ? 'fire' : 'wind';
      z.dmg = u.kind === 'firetornado' ? 2 : u.kind === 'cyclone' ? 2 : 0; z.st = u.kind === 'firetornado' ? ST_BURN2 : null;
    }
    if (arr(c.zs)) for (const q of c.zs) {
      if (!q || !okId(q.id) || typeof q.kind !== 'string' || REACT_ZONES.indexOf(q.kind) < 0 || !okEl(q.el) || !okStr(q.owner) || !okTeam(q.team)) continue;
      if (!okPos(q.x, q.y, q.z) || !num(q.r, 0.2, 12) || !num(q.h, 0.1, 12) || !num(q.life, 0.1, 30)) continue;
      const z = mkZone(q.id, q.kind, q.el, q.owner, q.team, q.x, q.y, q.z, q.r, q.h, q.life);
      if (z) { z.molten = q.molten ? 1 : 0; if (lag > 0) z.age += lag; }
    }
    if (arr(c.p)) for (let i = 0; i + 1 < c.p.length; i += 2) {
      const id = c.p[i], hp = c.p[i + 1]; if (!okId(id) || !num(hp, 0, 1000)) continue;
      const p = findPiece(id); if (!p || hp >= p.hp) continue;
      p.hp = hp; if (hp <= 0) breakPiece(p);
    }
    const DS = D();
    if (arr(c.bk) && DS && DS.hit) for (let i = 0; i + 7 < c.bk.length; i += 8) {      // props: [id, dmg, ix, iy, iz, dx, dz, elIndex]
      const q = c.bk, id = q[i], ei = q[i + 7];
      if (!(Number.isInteger(id) || (okStr(id) && id)) || !num(q[i + 1], 0, 500) || !okPos(q[i + 2], q[i + 3], q[i + 4]) || !num(q[i + 5], -1.01, 1.01) || !num(q[i + 6], -1.01, 1.01)) continue;
      if (!Number.isInteger(ei) || ei < 0 || ei >= ELEMENTS.length) continue;
      const p = propById(id); if (!p || p.broken) continue;
      propInfo.x = q[i + 2]; propInfo.y = q[i + 3]; propInfo.z = q[i + 4]; propInfo.dx = q[i + 5]; propInfo.dy = 0; propInfo.dz = q[i + 6]; propInfo.el = ELEMENTS[ei]; propInfo.by = '';
      DS.hit(id, q[i + 1], propInfo);
      if (ELEMENTS[ei] === 'fire' && p.burns && !p.burning && !p.broken && DS.ignite) DS.ignite(id, 4);      // fire takes hold of wood (if D.hit did not already)
    }
    else if (arr(c.bk)) for (let i = 0; i + 1 < c.bk.length; i += 2) {      // the old breakables: [index, dmg]
      const B = ctx.arena.breakables, bi = c.bk[i], d = c.bk[i + 1];
      if (!B || !Number.isInteger(bi) || bi < 0 || bi >= B.length || !num(d, 0, 500)) continue;
      const b = B[bi]; if (b && !b.broken && b.hit) b.hit(d);
    }
    if (arr(c.ts) && c.ts.length === 5 && c.ts.every(fin)) toppleHit(c.ts);
    if (arr(c.bl)) for (const b of c.bl) {
      if (!b || !okPos(b.x, b.y, b.z) || !num(b.r, 0, 12) || !num(b.dmg, 0, 60) || !num(b.kb, 0, 30) || !num(b.ky, 0, 30) || !okEl(b.el) || !okStr(b.owner) || !okTeam(b.team)) continue;
      stTmp.chill = num(b.chill, 0, 5) ? b.chill : 0; stTmp.wet = num(b.wet, 0, 3) ? b.wet : 0; stTmp.burn = num(b.burn, 0, 5) ? b.burn : 0;
      blast(b.x, b.y, b.z, b.r, b.dmg, b.kb, b.ky, b.el, b.kind === 'sleet' ? 'sleet' : 'blast', b.owner, b.team, stTmp, 0, '');
    }
    const w = c.what, r = typeof c.r === 'string' && CLASH_WHAT.indexOf(c.r) >= 0 ? c.r : w;     // r: the reaction a tie left
    emit(w === 'beat' || w === 'tie' ? 'clash' : w === 'melt' ? 'melt' : w === 'chip' || w === 'smash' ? 'impact' : 'react', el, w, 1, c.x, c.y, c.z, 0, 1, 0, c.c, r);
    return true;
  }

  // ---------- network ----------
  function onNet(ev) {
    try { handle(ev); } catch (err) { api.netErrors++; }     // malformed input never breaks the frame
    compactAll(); flushProps();
  }
  function handle(ev) {
    if (!ev || typeof ev !== 'object') return;
    const lag = fin(ev.ts) ? clamp(now() - ev.ts, 0, 0.25) : 0;
    switch (ev.t) {
      case 'cast':
        if (ev.gack) { if (validAck(ev)) doAck(ev); }
        else if (ev.fack) { if (validFack(ev)) doFack(ev); }
        else if (validCast(ev)) applyCast(ev, lag);
        break;
      case 'hit': {
        if (!okId(ev.sid) || !okStr(ev.f) || !okPos(ev.x, ev.y, ev.z) || VERDICTS.indexOf(ev.v) < 0) return;
        if (ev.mh) { meleeReceipt(ev); return; }
        gone.add(ev.sid);
        const s = findShot(ev.sid); if (!s) return;
        if (s.jd > 0 && okStr(ev.j) && ev.j && Math.hypot(s.x - ev.x, s.z - ev.z) < 10) { const n = byId(ev.j); if (n && n.id !== ev.f) jump(s, n, ev.x, ev.y, ev.z); }
        s.x = ev.x; s.y = ev.y; s.z = ev.z;
        const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz) || 1;
        const he = emit('hit', s.el, s.kind, s.pow, ev.x, ev.y, ev.z, -s.vx / sp, -s.vy / sp, -s.vz / sp, s.id, ev.v);
        if (he) { he.by = s.owner; he.d = num(ev.d, 0, 200) ? ev.d : 0; }
        if (ev.v === 'hit') dealt(byId(s.owner), byId(ev.f), he ? he.d : 0);
        if (s.splash) blast(ev.x, ev.y, ev.z, s.splash, s.sdmg, s.kb * 0.7, 3, s.el, 'splash', s.owner, s.team, s.st, s.id, ev.f);
        killShot(s);
        break;
      }
      case 'refl': {
        if (!okId(ev.sid) || !okStr(ev.f) || ev.f === '' || !okTeam(ev.team) || !Number.isInteger(ev.rc) || ev.rc < 1 || ev.rc > 1000) return;
        if (!okPos(ev.x, ev.y, ev.z) || !num(ev.vx, -200, 200) || !num(ev.vy, -200, 200) || !num(ev.vz, -200, 200)) return;
        const s = findShot(ev.sid); if (!s || ev.rc <= s.rc) return;
        s.owner = ev.f; s.team = ev.team; s.rc = ev.rc; s.mask = 0; s.age = 0;
        s.x = ev.x; s.y = ev.y; s.z = ev.z; s.vx = ev.vx; s.vy = ev.vy; s.vz = ev.vz;
        emit('reflect', s.el, s.kind, s.pow, s.x, s.y, s.z, 0, 0, 0, s.id, 'reflect');
        if (lag > 0) advShot(s, lag);
        break;
      }
      case 'clash':
        if (!fromHost(ev)) return;      // only the host decides clashes, props and reactions
        applyClash(ev, lag);
        break;
      case 'sync':
        if (ev.to !== undefined && ctx.net && ev.to !== ctx.net.id) return;
        if (!fromHost(ev)) return;
        applySync(ev);
        break;
      // 'cx' is reserved: every host decision travels in 'clash'
    }
  }

  function fromHost(ev) {
    const hid = ctx.net && ctx.net.hostId;
    return ev.from === undefined || hid === undefined || hid === null || ev.from === hid;
  }
  // a melee blow landed on a fighter some other client simulates: its client tells everyone (combo counter, hit marker),
  // and a burst throws the attacker back on the attacker's own client
  // wrath for a local attacker whose blow landed on a fighter another client simulates (local victims credit him in
  // player.js); a knock-out within 2 s of his last such hit is his
  const koWatch = new Map();
  function dealt(a, v, d, k) {
    if (!a || !a.local || !v || v.local || !(d > 0)) return;
    a.onDealt && a.onDealt(d, k);
    koWatch.set(v.id, { a, t: now() });
  }
  function koCredit() {
    for (const [id, w] of koWatch) {
      const v = byId(id);
      if (!v || now() - w.t > 2) koWatch.delete(id);
      else if (v.alive === false || v.hp <= 0) { koWatch.delete(id); w.a.onKill && w.a.onKill(); }
    }
  }

  function meleeReceipt(ev) {
    if (!okStr(ev.by) || !ev.by || ev.by === ev.f || !ownerOk(ev.f, ev.from) || !Number.isInteger(ev.k) || ev.k < 0 || ev.k >= MELEE.length) return;
    if (!Number.isInteger(ev.cn) || ev.cn < 1 || ev.cn > 99 || !num(ev.d, 0, 200)) return;
    const v = byId(ev.f); if (v && v.local) return;      // its own client already showed it
    const a = byId(ev.by);
    const e = emit('hit', a ? a.el : 'fire', 'melee', ev.k + 1, ev.x, ev.y + 1.2, ev.z, 0, 1, 0, ev.sid, 'melee');
    if (e) { e.by = ev.by; e.cn = ev.cn; e.d = ev.d; }
    dealt(a, v, ev.d, ev.k);
    if (ev.bst === 1) {
      emit('burst', v ? v.el : 'fire', 'burst', 1, ev.x, ev.y + 1, ev.z, 0, 1, 0, ev.sid, ev.by);
      if (a && a.local && a.b && Math.hypot(a.b.x - ev.x, a.b.z - ev.z) < 6) pushBack(a, ev.x, ev.z);
    }
  }

  function applySync(ev) {
    const d = D();
    if (d && d.apply && Array.isArray(ev.d)) d.apply(ev.d);      // late joiner: props as the host has them
    if (arr(ev.c)) for (const q of ev.c) {
      if (!q || !okId(q.id) || !okId(q.gid) || !okEl(q.el) || typeof q.kind !== 'string' || PIECE_KINDS.indexOf(q.kind) < 0 || !okStr(q.owner) || !okTeam(q.team)) continue;
      if (!okPos(q.x, q.y, q.z) || !num(q.w, 0.3, 4) || !num(q.h, 0.3, 8) || !num(q.d, 0.3, 4) || !num(q.hp, 0.01, 1000) || !num(q.maxHp, 0.01, 1000)) continue;
      if (!num(q.age, 0, 60) || !num(q.life, 0.1, 60) || q.age >= q.life || !num(q.delay, 0, 1)) continue;
      const p = mkPiece(q.id, q.gid, q.el, q.kind, q.owner, q.team, q.x, q.y, q.z, q.w, q.h, q.d, q.maxHp, q.life, q.delay);
      if (p) { p.hp = Math.min(q.hp, q.maxHp); p.age = q.age; }
    }
    if (arr(ev.z)) for (const q of ev.z) {
      if (!q || !okId(q.id) || typeof q.kind !== 'string' || ZONE_KINDS.indexOf(q.kind) < 0 || ATTACHED[q.kind]) continue;
      if (q.kind === 'blaze' && (!okStr(q.att) || q.att === '')) continue;
      if (!okEl(q.el) || !okStr(q.owner) || !okTeam(q.team) || !okPos(q.x, q.y, q.z) || !num(q.r, 0.1, 15) || !num(q.h, 0.1, 15)) continue;
      if (!num(q.age, 0, 60) || !num(q.life, 0.05, 60) || q.age >= q.life || !num(q.x1 ?? 0, -1e4, 1e4) || !num(q.z1 ?? 0, -1e4, 1e4)) continue;
      if (q.kind === 'telegraph' && (typeof q.what !== 'string' || WHATS.indexOf(q.what) < 0 || !okId(q.rid))) continue;
      const z = mkZone(q.id, q.kind, q.el, q.owner, q.team, q.x, q.y, q.z, q.r, q.h, q.life, q.kind === 'telegraph' ? q.what : '');
      if (!z) continue;
      z.age = q.age; z.x1 = q.x1 || 0; z.z1 = q.z1 || 0; z.what = q.kind === 'telegraph' ? q.what : ''; z.rid = okId(q.rid) ? q.rid : 0;
      z.vx = num(q.vx, -30, 30) ? q.vx : 0; z.vz = num(q.vz, -30, 30) ? q.vz : 0; z.molten = q.molten ? 1 : 0;
      if (num(q.dmg, 0, 60)) z.dmg = q.dmg;
      if (q.base === 'cyclone' || q.base === 'updraft') z.base = q.base;
      z.tk = q.tk ? 1 : 0;
      if (q.kind === 'blaze') z.att = q.att;
      if (q.kind === 'fireline') z.st = EL.fire.shape.status;
    }
  }

  function syncFor(to) {
    if (!isHost()) return;
    let c = [], z = [];
    const flush = () => { if (c.length || z.length) send('sync', { to, c, z }); c = []; z = []; };
    for (let i = 0; i < constructs.length; i++) {
      const p = constructs[i]; if (p.dead) continue;
      c.push({ id: p.id, gid: p.gid, el: p.el, kind: p.kind, owner: p.owner, team: p.team, x: p.x, y: p.y, z: p.z, w: p.w, h: p.h, d: p.d,
        hp: p.hp, maxHp: p.maxHp, age: p.age, life: p.life, delay: p.delay });
      if (c.length >= 60) flush();
    }
    for (let i = 0; i < zones.length; i++) {
      const q = zones[i]; if (q.dead || (q.att && q.kind !== 'blaze')) continue;
      z.push({ id: q.id, kind: q.kind, el: q.el, owner: q.owner, team: q.team, x: q.x, y: q.y, z: q.z, r: q.r, h: q.h, age: q.age, life: q.life,
        x1: q.x1, z1: q.z1, what: q.what, rid: q.rid, vx: q.vx, vz: q.vz, dmg: q.dmg, molten: q.molten, base: q.base, tk: q.tk, att: q.att || undefined });
      if (z.length >= 60) flush();
    }
    flush();
    const d = D(); if (d && d.state) send('sync', { to, d: d.state() });
  }

  // round start, on every client (the host from match.beginRound, the others when the match goes to 'countdown')
  function clear() {
    for (let i = 0; i < shots.length; i++) shots[i].dead = true;
    for (let i = 0; i < zones.length; i++) zones[i].dead = true;
    for (let i = 0; i < constructs.length; i++) if (!constructs[i].dead) killPiece(constructs[i]);
    held.clear(); fins.clear(); finMine.clear(); finAsk.clear(); combos.clear(); wrathT.clear(); rageT.clear(); rainT.clear();
    pend.length = 0; fallSeen.clear(); fallDue.length = 0; burnZ.clear();
    const d = D(); if (d && d.reset) d.reset();
    compactAll();
  }
  // a client that is not the host learns of a new round from the match snapshot
  function roundWatch() {
    const ms = ctx.match && ctx.match.state, ph = ms && typeof ms.phase === 'string' ? ms.phase : '';
    if (ph === 'countdown' && lastPhase !== 'countdown' && lastPhase !== '' && !isHost()) api.clear();
    lastPhase = ph;
  }
  // Varuna's wrath: rain over the whole realm soaks each of his foes simulated here every few seconds
  function wrathRain() {
    const F = fighters(), t = now();
    for (let i = 0; i < locals.length; i++) {
      const f = locals[i]; if (f.alive === false) continue;
      let src = null;
      for (let j = 0; j < F.length && !src; j++) { const g = F[j]; if (g.el === 'water' && g.alive !== false && raging(g) && hostile(g.id, g.team, f)) src = g; }
      if (!src) { rainT.delete(f.id); continue; }
      const A = EL.water.wrath, due = rainT.get(f.id);
      if (due === undefined) { rainT.set(f.id, t + A.rain); continue; }
      if (t < due) continue;
      rainT.set(f.id, t + A.rain);
      clearSt(); st.wet = A.rainWet; hurt(f, 0, 0, 0, 0, src.id, 'water', 'dot', 0);
    }
  }

  // ---------- frame ----------
  function update(dt) {
    roundWatch();
    if (koWatch.size) koCredit();
    if (!(dt > 0)) return;
    if (dt > 0.1) dt = 0.1;
    const F = fighters();
    locals.length = 0;
    for (let i = 0; i < F.length; i++) {
      const f = F[i]; if (!f.local || !f.b) continue;
      let env = f.env;
      if (!env) env = f.env = { ax: 0, ay: 0, az: 0, slow: 1, water: false, blind: false, douse: false };
      env.ax = env.ay = env.az = 0; env.slow = 1; env.water = false; env.blind = false; env.douse = false;
      const W = ctx.arena.water, b = f.b;
      if (W) for (let j = 0; j < W.length; j++) { const w = W[j]; if (b.x > w.x0 && b.x < w.x1 && b.z > w.z0 && b.z < w.z1 && b.y < w.y + 0.3 && b.y > w.y - 1.5) env.water = true; }
      locals.push(f);
    }
    if (held.size) { const t = now(); for (const [k, h] of held) if (t - h.t > HOLD_MAX) held.delete(k); }
    dotAcc += dt;
    let tick = false;
    if (dotAcc >= 0.25) { tick = true; dotAcc -= 0.25; if (dotAcc > 0.25) dotAcc = 0; }

    for (let i = 0; i < constructs.length; i++) {
      const p = constructs[i]; if (p.dead) continue;
      p.age += dt;
      let r = clamp((p.age - p.delay) / RISE, 0, 1); const sink = (p.life - p.age) / SINK; if (sink < r) r = sink > 0 ? sink : 0;
      p.rise = r; p.col.y1 = p.y + p.h * r; p.col.off = r <= 0.001;
      if (p.age >= p.life) { emit('expire', p.el, p.kind, 1, p.x, p.y, p.z, 0, 1, 0, p.id, 'construct'); killPiece(p); }
    }
    for (let i = 0; i < zones.length; i++) if (!zones[i].dead) stepZone(zones[i], dt, tick);
    for (let i = 0; i < shots.length; i++) if (!shots[i].dead) stepShot(shots[i], dt);
    if (isHost()) {
      shotVsShot(dt);
      shotVsZone();
      if (tick) { zoneVsZone(); meltIce(); }
      propWatch(tick);
    }
    if (fins.size) finTick();
    if (tick) wrathRain();
    compactAll(); flushProps();
  }

  const api = { shots, constructs, zones, events, cast, melee, grab, finish, throwHeld, release, update, onNet, syncFor, clear, hostile, netErrors: 0 };
  return api;
}
