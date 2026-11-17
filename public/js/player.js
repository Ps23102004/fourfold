// The fighter record and its controller. A record exists for every fighter in the arena; the controller is
// attached only where the fighter is simulated (this client's own fighter, and bots on the host).
// The controller reads f.input (devices or a bot), so it never knows who is driving.
// Moves, flight, grab and mantle follow docs/MOVES.md (sections 1-7 and 10).
import { moveBody, raycast, GRAVITY } from './physics.js';
import * as ELS from './elements.js';
import { newInput, rumble } from './input.js';
import { createCombo } from './combo.js';
import { validWeapon, timeMul, reachAdd, flurryMax, bowOf, REACH_MIN, swingOf, drawAct, BOW, bowDrawAt, bowLoadAt } from './weapons.js';
import { comboWindowLeft, bufferFull } from './wmath.js';

const { EL, powOf, chargeOf } = ELS;
export const RUN = 6.3, JUMP = 9.6, MAXHP = 100;
const DODGE = { speed: 16, dur: .27, inv: .26 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const appr = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));
const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
const SLOTS = ['primary', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4'];
const SELF_ACT = { jet: 'thrust', dash: 'thrust', surf: 'surf', slide: 'surf', leap: 'leap', dive: 'leap', spin: 'whirl', lunge: 'lunge', blink: 'blink', shadow: 'blink', ride: 'ride' };
const STAFF = { shade: ['staffL', 'staffR', 'staffSpin'] };      // Yama strikes with the danda (ROUND3.md section 3) until MELEE_EL says otherwise
const MARK = 1.2, TIMED = ['mark', 'root', 'mantle', 'mirror'];      // marked: damage taken x1.2. Karma Mirror's 40% back is spells.js's (it wraps the hurt)
// hand-to-hand by move index k (MOVES.md section 2). windup = seconds from the press to contact: the animation lines its
// hit moment up with f.wind, so the blow lands when the fist or foot does. Damage and push live in elements.js MELEE.
const BLOWS = [
  { act: 'jabL', windup: .09, recover: .14, reach: 2.2 }, { act: 'jabR', windup: .1, recover: .14, reach: 2.2 },
  { act: 'mkick', windup: .16, recover: .2, reach: 2.3 }, { act: 'upper', windup: .18, recover: .3, reach: 2.2 },
  { act: 'airkick', windup: .1, recover: .25, reach: 3 }, { act: 'lunge', windup: .1, recover: .25, reach: 2.6 },
  { act: 'ppalm', windup: .2, recover: .32, reach: 2.2 },
  // round 4 combo blows k 7..15 (ROUND4.md section 2): breaker, launcher, signature, smash 1 and 2, flurry, air strike, meteor, ram
  { act: 'breaker', windup: .16, recover: .3, reach: 2.4 }, { act: 'launcher', windup: .18, recover: .36, reach: 2.2 },
  { act: 'signature', windup: .24, recover: .42, reach: 2.4 }, { act: 'smash1', windup: .16, recover: .24, reach: 2.2 },
  { act: 'smash2', windup: .2, recover: .4, reach: 2.2 }, { act: 'flurry', windup: .05, recover: .06, reach: 2.2 },
  { act: 'airstrike', windup: .08, recover: .16, reach: 2.6 }, { act: 'meteor', windup: .12, recover: .3, reach: 3 },
  { act: 'ram', windup: .1, recover: .3, reach: 2.6 },
  // round 8 kicks k 16..20 (ROUND8 section 2): front kick, sweep, roundhouse, axe kick, side kick. Not scaled by the weapon (weapons.js timeMul)
  { act: 'kfront', windup: .12, recover: .2, reach: 2.0 }, { act: 'ksweep', windup: .16, recover: .26, reach: 2.1 }, { act: 'mkick', windup: .18, recover: .28, reach: 2.2 },
  { act: 'kaxe', windup: .22, recover: .34, reach: 2.2 }, { act: 'kside', windup: .14, recover: .24, reach: 2.2 },
];
// The strings combo.js matches: elements.js COMBOS plus the openers that are not table rows of their own (the first blows of
// the chain, the first palm of the Double Smash, the first air strike). seq '' rows (Flurry, Ram) are found by id.
const COMBOS = ELS.COMBOS || [];
export const COMBO_TABLE = [...COMBOS.filter((c) => c.seq), ...[['L', 'ground', 0], ['LL', 'ground', 1], ['LLL', 'ground', 2], ['H', 'ground', 10], ['L', 'air', 13]]
  .filter(([s, c]) => !COMBOS.some((e) => e.seq === s && e.ctx === c)).map(([seq, ctx, k]) => ({ id: 'open' + seq + ctx, seq, ctx, k }))];
const FLURRY = COMBOS.find((c) => c.id === 'flurry'), RAM = COMBOS.find((c) => c.id === 'ram');
const ENDERS = new Set([3, 7, 8, 9, 11, 14, 15, 19]);
// the ground blows that continue a string: the blow before knocked the foe back (the Spin Kick sends him 1.5 m past reach), so
// these step in after him (a short lunge) instead of swinging at the air. SLACK: how far past reach a string still follows.
const FOLLOW = new Set([1, 2, 3, 7, 8, 9, 11, 17, 18, 19, 20]), SLACK = 2.8;
// strike assist (docs/ROUND8-WEAPONS.md section 3): a person mashing Strike stands 2.5 to 4 m from the foe, not inside the 2.2 m blow; a press with a foe within
// reach + ASSIST in front starts a string and the blow steps in (the FOLLOW lunge). Bots aim exactly and keep their tuned ranges, so it is for people only.
const ASSIST = 1.6, SHOT = -5;      // SHOT: begin()'s forceK for a person's R2: the ranged string, never a blow, also when it waited in the buffer
      // blows that end a string: +wrath each
// wrath gains and the modifiers that live in the controller (ROUND4.md section 3); the awakening and the strikes are EL[el].rage / .wrath
// warm-up practice (people only, never bots, never in a match): the ultimate and wrath meters refill and focus comes back
// fast, so every power can be tried before the match starts. Per second.
export const PRACTICE = { ult: 25, rage: 25, focus: 60 };
export const RAGE = { dealt: .6, taken: .9, ender: 2, ko: 6, fin: 30, finUlt: 25, stagger: 15, focus: 2, speed: 1.1, ult: 1.5 };
const FIN_HP = ELS.FIN_HP ?? 20, FIN = { dur: 3, hit: 2.3 };
const EMOTES = [{ act: 'em_pranam', dur: 2.2 }, { act: 'em_dhyana', dur: 4, loop: true }, { act: 'em_shankha', dur: 2.4 }, { act: 'em_sign', dur: 3.2 }];
const isEm = (a) => a === 'emote' || (typeof a === 'string' && a.startsWith('em_'));
// flight numbers when the kit has no `fly` entry yet (MOVES.md section 4)
const FLY = { fire: { speed: 12, climb: 9, drain: 11, hoverDrain: 6, ceiling: 12 }, water: { speed: 7, climb: 8, drain: 10, hoverDrain: 5, ceiling: 12 },
  earth: { speed: 6.5, climb: 4, drain: 8, hoverDrain: 4, ceiling: 6 }, wind: { speed: 10, climb: 8, drain: 6, hoverDrain: 3, ceiling: 12 },
  storm: { speed: 9, climb: 7, drain: 8, hoverDrain: 4, ceiling: 12 }, shade: { speed: 8, climb: 6, drain: 9, hoverDrain: 5, ceiling: 12 } };
const ARMOR_DMG = EL.earth.t4.dmgTaken ?? .5;      // Stone Skin: the share of damage that still gets through (elements.js)
// the self buffs: which slot puts which status on the caster at release, and for how long (the kit's `dur` wins)
const BUFF = { fire: ['t4', 'blaze', 6], earth: ['t4', 'armor', 6], wind: ['t4', 'veil', 4], storm: ['t4', 'mantle', 6], shade: ['t2', 'mirror', 4] };
const _o = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1, tx: 0, ty: 0, tz: 0, pow: 1, n: 0, reach: 2.2, v: '', g: 0, hit: false, cn: 0, fin: 0, sx: 0, sy: 0, sz: 0, targets: null };      // shared by every controller: v, g, cn and fin are reset after each use
const _hand = { x: 0, y: 0, z: 0 };
export const CHAN_MIN = .5;      // a channel (Soul Drain) runs at least this long after its windup even when the key was only tapped: the focus and cooldown are spent, so something must happen

export function newFighter(info) {
  const f = {
    id: info.id, num: info.num, name: info.name || 'Wanderer', el: EL[info.el] ? info.el : 'fire', color: info.color || null, team: info.num,
    local: false, bot: !!info.bot, weapon: null,      // weapon: an id from weapons.js KIT (null = none, the legacy numbers)
 alive: true, hp: MAXHP, focus: 100, ult: 0,
    b: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: .4, h: 1.8, onGround: false, step: .42 },
    yaw: 0, pitch: 0, act: 'idle', at: 0, wind: 0, charge: 0,
    status: { burn: 0, chill: 0, frozen: 0, stun: 0, down: 0, slow: 0, inv: 0, guard: 0, wet: 0, fly: 0, armor: 0, blaze: 0, veil: 0, held: 0, hold: 0, mark: 0, root: 0, mantle: 0, mirror: 0, rage: 0, fin: 0, finv: 0 },
    rage: 0, fk: -1, comboN: 0, canFin: '',      // wrath 0..100; fk: the finisher's element index (ELEMENTS); comboN: hits in my current string; canFin: a foe I may finish now
    env: { ax: 0, ay: 0, az: 0, slow: 1, water: false, blind: false },
    cds: { primary: 0, heavy: 0, shape: 0, move: 0, special: 0, ult: 0, t1: 0, t2: 0, t3: 0, t4: 0, grab: 0 }, dashes: 2,
    input: newInput(), model: null,
    handPos(side, out) { if (f.model) return f.model.handPos(side, out); out.x = f.b.x + Math.sin(f.yaw) * .4; out.y = f.b.y + 1.3; out.z = f.b.z + Math.cos(f.yaw) * .4; return out; },
    footPos(side, out) {
      if (f.model && f.model.footPos) return f.model.footPos(side, out);
      const s = side ? .12 : -.12; out.x = f.b.x - Math.cos(f.yaw) * s; out.y = f.b.y + .06; out.z = f.b.z + Math.sin(f.yaw) * s; return out;
    },
    chestPos(out) { if (f.model) return f.model.chestPos(out); out.x = f.b.x; out.y = f.b.y + 1.3; out.z = f.b.z; return out; },
    headPos(out) { if (f.model) return f.model.headPos(out); out.x = f.b.x; out.y = f.b.y + 1.65; out.z = f.b.z; return out; },
    // remote copies: the client that simulates the fighter answers these
    hurt() { return 'pass'; }, heal() { return 0; }, onGrab() { return false; }, onHeld() {}, onThrown() {}, onFreed() {}, update() {}, respawn() {},
    onFin() { return false; }, onFinAck() {}, onDealt() {}, gainRage() {}, onKill() {}, emote() {},
  };
  f.weapon = validWeapon(f.el, info.weapon);      // an id of this deva's kit or null
  return f;
}

// Makes f a locally simulated fighter. ctx: see docs/CONTRACT.md. Returns f.
export function attachController(ctx, f) {
  const b = f.b, st = f.status, inp = f.input, prev = newInput();
  let kit = EL[f.el], kitEl = f.el;
  f.local = true;
  let busyT = 0, pending = null, pendT = 0, pendSlot = '', pendPow = 1, pendN = 0, pendK = -1, buffer = '', bufferT = 0;
  let strN = 0, strT = 9, chainN = 0, lastChain = false, charging = false, chargeT = 0, guardT = 0, castIdle = 9, knockT = 0, coyote = 0, airJumps = 1, jumpCut = false;
  let self = null, selfT = 0, sdx = 0, sdy = 0, sdz = 0, dashRegen = 0, moveCh = 1, moveRegen = 0, burnTick = 0, wetT = 0, getupT = 0;
  let popQ = false, finTail = 0, lastBy = null, lastByT = 0, freezeDmg = 0, deadT = 0, dashedT = 9, stepT = 0, diveAir = 0;
  let flyHold = 0, lastGround = 0, grabT = 0, heldId = null, holderId = null, thrown = 0, thrownAir = 0, mantle = null, mantleCd = 0;
  let grabId = 0, throwT = 0, flewAir = false;      // grabId: our last grab (so only that hold can be thrown); throwT: the throw's windup; flewAir: flew since the last landing
  let diveSlot = 't3', chan = null, lavaT = 0;      // diveSlot: which technique a dive casts on landing; chan: a channel in progress (Soul Drain)
  const mantleEv = { type: 'mantle', el: f.el, kind: 'mantle', pow: 1, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, id: 0, what: f.id };
  // round 4. cm: this fighter's string matcher; mq: blows pressed during a blow, played in order; clock: sim seconds
  const cm = createCombo(COMBO_TABLE, { gap: .55 }), mq = [];
  let hWant = false, clock = 0, lastL = -9, flurry = 0, flPlayed = 0, launchT = 0, superT = 0, cn = 0, cnT = 9, cnV = '', bufPow = 2, hDown = -9, hTapQ = 0;
  let practiced = false, awakeT = 0, wrathT = 0, finBy = '', finV = '', finT = 0, finHit = 0, finDone = false, finTgt = '', emoteE = EMOTES[0];
  // people's buttons (docs/CONTROLS.md): fDown / sDown when fire / strong went down; chFire: this charge is the held shot; wCharge: a heavy weapon blow winding up
  // (wChargeT s), chNext / pendCh: its charge level (1, 2) for the blow; bufK: the blow index a buffered press keeps (-2 a shot); airAlt: the air whiffs alternate
  let fDown = -1, fHeldP = false, chFire = false, sDown = -1, wCharge = false, wChargeT = 0, chNext = 0, pendCh = 0, bufK = -1, airAlt = 0;
  let volNext = false, pendVol = false;
  let bowT = -1, bowQ = false, drNext = -1, pendDr = -1;      // a person's bow: seconds since the nock (-1 not drawing), R2 pressed while busy (draws when free), the draw the next arrow carries      // the charged shot of an armed person: the weapon's divine copies (release() casts the extra ones)

  const setAct = (a, wind = 0) => { f.act = a; f.at = 0; f.wind = wind; };
  // why a press did nothing, for the person at the keys (bots and remote copies say nothing): a refusal must not look like a broken button
  const tell = (t) => { if (f === ctx.me && !f.bot && ctx.hud && ctx.hud.toast) ctx.hud.toast(t, 1); };
  const label = (slot) => (kit[slot] && kit[slot].name) || slot;
  // the act a fighter falls back to when nothing else is going on
  const bowW = () => !!bowOf(f.el, validWeapon(f.el, f.weapon));
  const rest = () => (st.held > 0 ? 'held' : st.hold > 0 ? 'hold' : st.fly ? (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz > 6 ? 'fly' : 'hover') : !f.bot && inp.aim && bowW() ? 'w_aimbow' : 'idle');      // aiming a bow: it stays raised and drawn
  const idle = () => { const r = rest(); if (f.act !== r) setAct(r); };
  const can = () => f.alive && st.frozen <= 0 && st.stun <= 0 && st.down <= 0 && st.held <= 0 && thrown <= 0 && knockT <= 0 && !ctx.frozen && !self && !mantle && st.fin <= 0 && st.finv <= 0 && awakeT <= 0;
  const fwdX = () => Math.sin(f.yaw), fwdZ = () => Math.cos(f.yaw);
  const teams = () => ctx.match && ctx.match.state && ctx.match.state.mode === 'teams';
  const sp = (name) => (ctx.spells && typeof ctx.spells[name] === 'function' ? ctx.spells[name] : null);      // the spells builder may not have it yet
  const byId = (id) => { if (!id) return null; const F = ctx.fighters; for (let i = 0; i < F.length; i++) if (F[i].id === id) return F[i]; return null; };
  const flyOf = () => { const k = kit.fly, d = FLY[f.el] || FLY.wind; return k ? { speed: fin(k.speed, d.speed), climb: fin(k.climb, d.climb), drain: fin(k.drain, d.drain), hoverDrain: fin(k.hoverDrain, d.hoverDrain), ceiling: fin(k.ceiling, d.ceiling) } : d; };
  // a blow's act and reach for this deva: MELEE_EL[el].acts / .reach win (Yama's staff reaches 2.6), then the shared table
  const blow = (k) => {
    const B = BLOWS[k], M = ELS.MELEE && ELS.MELEE[k], E = ELS.MELEE_EL && ELS.MELEE_EL[f.el], S = STAFF[f.el];
    const sig = k === 9 && kit.combo && kit.combo.sig;      // the Signature ender takes the deva's own act
    const W0 = validWeapon(f.el, f.weapon), act = (sig && sig.act) || (W0 && swingOf(f.el, W0, k)) || (E && E.acts && E.acts[k]) || (S && S[k]) || (M && M.act) || B.act;      // an armed blow swings the weapon (weapons.js swingOf)
    let reach = Math.max(fin(M && M.reach, B.reach), k === 4 ? 0 : fin(E && E.reach, S ? 2.6 : 0));
    const W = validWeapon(f.el, f.weapon);
    if (W) reach = Math.max(REACH_MIN, reach + reachAdd(f.el, W, k));      // the weapon's reach and speed (weapons.js); no weapon = the legacy numbers
    const tm = W ? timeMul(f.el, W, k) : 1;
    return { act, windup: B.windup * tm, recover: B.recover * tm, reach };
  };
  const inHaz = (list, lava) => {      // standing in an arena hazard (ROUND3.md section 4); arenas without the list have none
    if (!Array.isArray(list) || st.fly) return false;
    for (const h of list) if (h && b.x > h.x0 && b.x < h.x1 && b.z > h.z0 && b.z < h.z1 && b.y < fin(h.y) + .35 && (lava || b.onGround) && b.y > fin(h.y) - (lava ? 3 : .4)) return true;
    return false;
  };

  // Where the crosshair points: a ray from the camera (the human player) or the eyes (bots), stopped by the arena
  // and by fighters. Fills o with the casting hand as origin, the direction from hand to that point, and the point.
  // assist: a cast that flies (the kit's speed, m/s) is pulled onto the foe nearest the crosshair inside the aim-assist cone (people only,
  // docs/CONTROLS.md): wider aiming than from the hip, wider on a pad than with a mouse, and led by his velocity over the flight time
  function aim(o, side, range, assist = 0) {
    const cp = Math.cos(f.pitch); let dx = Math.sin(f.yaw) * cp, dy = Math.sin(f.pitch), dz = Math.cos(f.yaw) * cp;
    let ox = b.x, oy = b.y + 1.55, oz = b.z;
    if (f === ctx.me && !f.bot && ctx.camRay) { const r = ctx.camRay; dx = r.dx; dy = r.dy; dz = r.dz; const t = (b.x - r.ox) * dx + (b.y + 1.5 - r.oy) * dy + (b.z - r.oz) * dz; ox = r.ox + dx * t; oy = r.oy + dy * t; oz = r.oz + dz * t; }   // start beside the fighter, not at the lens: nothing behind him counts
    if (assist > 0 && !f.bot) {
      const deg = inp.aim ? (inp.pad ? 9 : 4) : (inp.pad ? 5 : 2), cos = Math.cos(deg * Math.PI / 180);
      let best = null, bc = cos;
      for (const e of ctx.fighters) {
        if (e === f || !e.alive || (teams() && e.team === f.team) || walled(e)) continue;
        const ex = e.b.x - ox, ez = e.b.z - oz, h = Math.hypot(ex, ez), ey = clamp(oy + dy * h / Math.max(.2, Math.hypot(dx, dz)), e.b.y + .3, e.b.y + 1.75) - oy, d = Math.hypot(ex, ey, ez);      // the nearest point of his body (feet to head) to the crosshair line
        if (d < 1 || d > range) continue;
        const c = (ex * dx + ey * dy + ez * dz) / d; if (c > bc) { bc = c; best = e; }
      }
      if (best) {
        const d0 = Math.hypot(best.b.x - ox, best.b.y + 1.1 - oy, best.b.z - oz), lt = Math.min(.8, d0 / assist);
        const ex = best.b.x + fin(best.b.vx) * lt - ox, ey = best.b.y + 1.1 - oy, ez = best.b.z + fin(best.b.vz) * lt - oz, d = Math.hypot(ex, ey, ez);
        dx = ex / d; dy = ey / d; dz = ez / d;
      }
    }
    let dist = range;
    const h = raycast(ctx.arena.colliders, ox, oy, oz, dx, dy, dz, range);
    if (h) dist = h.dist;
    for (const e of ctx.fighters) {                       // a fighter under the crosshair: aim at the body, not at the wall behind
      if (e === f || !e.alive) continue;
      const cx = e.b.x - ox, cy = e.b.y + .95 - oy, cz = e.b.z - oz, t = cx * dx + cy * dy + cz * dz;
      if (t < .5 || t > dist) continue;
      const px = cx - dx * t, py = cy - dy * t, pz = cz - dz * t;
      if (px * px + pz * pz < .55 * .55 && Math.abs(py) < 1.05) dist = t;
    }
    o.tx = ox + dx * dist; o.ty = oy + dy * dist; o.tz = oz + dz * dist; o.hit = dist < range;      // hit: the crosshair is on something (not the open sky or the cloud sea)
    f.handPos(side, _hand); o.ox = _hand.x; o.oy = _hand.y; o.oz = _hand.z;
    let ax = o.tx - o.ox, ay = o.ty - o.oy, az = o.tz - o.oz; const l = Math.hypot(ax, ay, az);
    if (l < 1.2 || ax * dx + ay * dy + az * dz < 0) { o.dx = dx; o.dy = dy; o.dz = dz; } else { o.dx = ax / l; o.dy = ay / l; o.dz = az / l; }
    return o;
  }
  // the nearest enemy within reach in front (cos: how far off the facing it may be); below: only foes not above us (dive kick)
  function foe(reach, cos = .55, below = false, dyMax = 1.6) {
    let best = null, bd = reach;
    for (const e of ctx.fighters) {
      if (e === f || !e.alive || (teams() && e.team === f.team)) continue;
      const ex = e.b.x - b.x, ez = e.b.z - b.z, d = Math.hypot(ex, ez), dy = e.b.y - b.y;
      if (d >= bd || (below ? dy > .4 || dy < -3.2 : Math.abs(dy) > dyMax)) continue;
      if ((d < .6 || (ex * fwdX() + ez * fwdZ()) / d > cos) && !walled(e)) { best = e; bd = d; }
    }
    return best;
  }
  // a wall between our chest and theirs (then a strike is a shot the wall stops, not a blow through it)
  function walled(e) {
    const tx = e.b.x - b.x, ty = e.b.y - b.y, tz = e.b.z - b.z, l = Math.hypot(tx, ty, tz);
    return l > .5 && !!raycast(ctx.arena.colliders, b.x, b.y + 1.2, b.z, tx / l, ty / l, tz / l, l - .3);
  }
  // Which blow a Strike press becomes (ROUND4.md section 2), or -2 for the ranged string. Decided on the press itself, so a
  // press made during a blow still counts in the string (it waits in mq). Strings need a foe in reach at the first token.
  // noShot (a person's light blow, docs/CONTROLS.md): never the ranged string; with nobody in reach the weapon still swings (a string at the air)
  function strikeTok(noShot = false) {
    if (!sp('melee')) return -2;
    if (!b.onGround && !st.fly) {
      const e = foe(blow(13).reach, .3, false, fin(ELS.MELEE[13] && ELS.MELEE[13].dy, 2.6));
      if (e && !e.b.onGround) { const r = cm.press('L', clock, true); return r ? r.k : 13; }      // both aloft (the Launcher's follow-up): air strikes
      cm.reset(); return foe(3, .3, true) ? 4 : noShot ? (airAlt ^= 1) : -2;      // coming down on a foe: the dive kick; a swing at the air alternates Jab and Cross (no hang, no bounce)
    }
    if (flurry > 0 && FLURRY) { lastL = clock; cm.press('L', clock, false); flurry = Math.min(flurry + 1, flMax()); return -3; }      // in a Flurry every press extends it, even with the foe knocked out of reach
    if (dashedT < .35 && foe(6.6, .6)) { cm.reset(); flurry = flPlayed = 0; return 5; }
    if (!noShot && !foe(blow(0).reach + Math.max(cm.seq() ? SLACK : 0, f.bot ? 0 : ASSIST))) { cm.reset(); flurry = flPlayed = 0; return -2; }      // a string in progress follows the knock-back (begin steps in)
    const was = cm.seq(), r = cm.press('L', clock, false); lastL = clock;
    if (FLURRY && (flurry > 0 || ((was === 'LLL' || was === 'LLLL') && cm.mash(clock) >= fin(FLURRY.mash, 3)))) {
      // mash after L L L: the Flurry. Each press adds one blow (up to MELEE max), played as fast as the blows go; then the rising finisher
      if (!flurry) { const i = mq.findIndex((q) => q.k === 3); if (i >= 0) mq.splice(i, 1); }      // a rising finisher still waiting moves to the end
      flurry = Math.min(flurry + 1, flMax());
      return -3;
    }
    flurry = flPlayed = 0;
    return r ? r.k : 0;
  }
  // A Kick press (ROUND8 section 2): token K of the string matcher. On the ground it is a kick with or without a foe (a whiff is a whiff: it is never turned into a
  // ranged shot); in the air it is the Dive Kick when a foe is below, else nothing (-4). Kicks cost no focus (begin).
  function kickTok() {
    if (!sp('melee')) return -4;
    if (!b.onGround && !st.fly) { cm.reset(); return foe(3, .3, true) ? 4 : -4; }
    if (st.fly) return -4;
    flurry = flPlayed = 0; lastL = clock;
    const r = cm.press('K', clock, false);
    return r ? r.k : 16;
  }
  // Heavy released before t2 (a tap): a string token when a foe is in reach (the Ram right after a dash, the Meteor in the air);
  // otherwise what a tap always was: a pow-2 heavy if it was charging, nothing if it was pressed during a blow
  function heavyTap(charged, pow) {
    const air = !b.onGround && !st.fly;
    if (sp('melee')) {
      if (!air && RAM && dashedT < .4 && foe(6.6, .6)) { cm.reset(); flurry = flPlayed = 0; return begin('heavy', 2, RAM.k); }
      if (foe((air ? blow(14).reach : blow(10).reach) + (cm.seq() ? (air ? 1 : SLACK) : 0), air ? .3 : .55, false, air ? 3.2 : 1.6)) { flurry = flPlayed = 0; const r = cm.press('H', clock, air); if (r) return begin('heavy', 2, r.k); }
    }
    cm.reset();
    return charged ? begin('heavy', pow) : false;
  }
  // a person's heavy blow tapped (Triangle / right mouse): an H token whatever the range, never the power (that is the held shot). In the air the Meteor on a foe, else a Smash at the air
  function strongTap() {
    if (!sp('melee')) return false;
    const air = !b.onGround && !st.fly;
    if (st.fly) return false;
    if (!air && RAM && dashedT < .4 && foe(6.6, .6)) { cm.reset(); flurry = flPlayed = 0; return begin('heavy', 2, RAM.k); }
    flurry = flPlayed = 0;
    if (air && !foe(blow(14).reach + 1, .3, false, 3.2)) { cm.reset(); return begin('heavy', 2, 10); }
    const r = cm.press('H', clock, air); return begin('heavy', 2, r ? r.k : 10);
  }
  const flMax = () => (validWeapon(f.el, f.weapon) ? flurryMax(f.el, f.weapon) : fin(ELS.MELEE[FLURRY.k] && ELS.MELEE[FLURRY.k].max, 8));      // the Flurry's most blows (the shamsher mashes to 10)
  const addRage = (v) => { if (f.alive && st.rage <= 0 && v > 0) f.rage = Math.min(100, f.rage + v); };
  const credit = (id, d, k) => { const a = id && id !== f.id && byId(id); if (a && a.local && a.onDealt) a.onDealt(d, k); };      // the attacker simulated here: his wrath now; remote ones hear it from main.js
  // ---- wrath (ROUND4.md section 3)
  function awaken() {
    const R = kit.rage || {};
    cancel(); breakHold(); st.guard = 0; mq.length = 0; buffer = '';
    awakeT = fin(R.dur, .9); busyT = awakeT; st.inv = Math.max(st.inv, awakeT);
    st.burn = st.chill = st.root = st.mark = st.stun = 0;
    st.rage = fin(R.time, 12); wrathT = .2; f.rage = 100;      // the first strike 0.2 s after the awakening
    setAct(R.act || 'awaken');
    const c = sp('cast'); if (c) { _o.ox = b.x; _o.oy = b.y + 1; _o.oz = b.z; _o.dx = fwdX(); _o.dy = 0; _o.dz = fwdZ(); _o.tx = b.x; _o.ty = b.y; _o.tz = b.z; _o.pow = 3; _o.n = 0; c(f, 'rage', _o); }
    ctx.sfx && ctx.sfx.play('zap'); if (f === ctx.me) { ctx.fx && ctx.fx.addShake(.5); rumble(1, 300); }
  }
  const gnd = (x, z, y) => { const g = ctx.arena.groundAt ? ctx.arena.groundAt(x, z, y + 2) : -Infinity; return Number.isFinite(g) && g > y - 8 ? g : y; };
  // nearest point of a rect list ({x0,x1,z0,z1,y}) to (x, z) within R, written into o.s*
  function nearRect(list, x, z, R, o) {
    let bd = R, hit = false;
    if (Array.isArray(list)) for (const r of list) { if (!r) continue; const px = clamp(x, r.x0, r.x1), pz = clamp(z, r.z0, r.z1), d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; o.sx = px; o.sy = fin(r.y); o.sz = pz; hit = true; } }
    return hit;
  }
  // where the realm's answer starts for this target (the cast carries it; spells only checks it is finite and near)
  function wrathSrc(e, W, o) {
    const A = ctx.arena, tx = e.b.x, ty = e.b.y, tz = e.b.z, R = fin(W.src, 40) || 40;
    o.sx = b.x; o.sy = b.y + 2.2; o.sz = b.z;      // his own halo, the fallback
    if (f.el === 'fire') { let bd = R; if (Array.isArray(A.flames)) for (const s of A.flames) { const d = s ? Math.hypot(s.x - tx, s.z - tz) : 1e9; if (d < bd) { bd = d; o.sx = s.x; o.sy = s.y; o.sz = s.z; } } }
    else if (f.el === 'water') { if (!nearRect(A.water, tx, tz, R, o) && !nearRect(A.ice, tx, tz, R, o)) { o.sx = tx; o.sy = ty + 14; o.sz = tz; } }      // else from the rain
    else if (f.el === 'earth') {
      let bd = fin(W.src, 25) || 25, hit = false; const P = A.destruct && A.destruct.rubble;
      if (Array.isArray(P)) for (const p of P) { const d = p ? Math.hypot(p.x - b.x, p.z - b.z) : 1e9; if (d < bd) { bd = d; o.sx = p.x; o.sy = p.y; o.sz = p.z; hit = true; } }
      if (!hit) { const sx = b.x - fwdZ() * 1.6, sz = b.z + fwdX() * 1.6; o.sx = sx; o.sy = gnd(sx, sz, b.y); o.sz = sz; }      // torn from the ground beside her
    } else if (f.el === 'wind') { o.sx = b.x; o.sy = gnd(b.x, b.z, b.y); o.sz = b.z; }
    else if (f.el === 'storm') { o.sx = tx; o.sy = ty + 24; o.sz = tz; }      // the cloud deck
    else if (f.el === 'shade') { if (!nearRect(A.water, tx, tz, 15, o)) { o.sx = tx; o.sy = gnd(tx, tz, ty); o.sz = tz; } }      // out of the ground, or wading out of the river
  }
  function wrathStrike() {
    const W = kit.wrath, c = sp('cast'); if (!W || !c) return;
    const near = [];
    for (const e of ctx.fighters) {
      if (e === f || !e.alive || (teams() && e.team === f.team) || (e.status && e.status.finv > 0)) continue;
      const d = Math.hypot(e.b.x - b.x, e.b.y - b.y, e.b.z - b.z); if (d <= fin(W.reach, 28)) near.push([d, e]);
    }
    near.sort((p, q) => p[0] - q[0]);
    const T = []; for (let i = 0; i < Math.min(near.length, fin(W.n, 2)); i++) { const e = near[i][1], q = { v: e.id, tx: e.b.x, ty: e.b.y, tz: e.b.z, sx: 0, sy: 0, sz: 0 }; wrathSrc(e, W, q); T.push(q); }
    if (!T.length) return;
    // one cast carries every strike (receivers take one wrath cast per caster per `gap` s); o.v / tx / sx.. repeat the first
    const q = T[0]; _o.ox = b.x; _o.oy = b.y + 1.4; _o.oz = b.z; _o.tx = q.tx; _o.ty = q.ty; _o.tz = q.tz; _o.sx = q.sx; _o.sy = q.sy; _o.sz = q.sz; _o.dx = fwdX(); _o.dy = 0; _o.dz = fwdZ(); _o.pow = 1; _o.n = 0; _o.v = q.v;
    _o.targets = T; c(f, 'wrath', _o); _o.targets = null; _o.v = ''; _o.sx = _o.sy = _o.sz = 0;
  }
  // ---- finishers (ROUND4.md section 4)
  const finOn = () => !(ctx.match && ctx.match.state && ctx.match.state.settings && ctx.match.state.settings.finishers === false);
  const finOf = (el) => ({ ...FIN, ...(EL[el] && EL[el].finisher) });
  const finishable = (e) => !!e && e.alive && e.hp <= FIN_HP && finOn() && !(e.status && (e.status.inv > 0 || e.status.fin > 0 || e.status.finv > 0)) && !(teams() && e.team === f.team);
  function finEnd() { st.fin = st.finv = 0; finBy = finV = ''; f.fk = -1; if (f.alive) { st.inv = 0; idle(); } }
  // ---- emotes (ROUND4.md section 5): four per deva, the act only
  function playEmote(n) { const L = Array.isArray(kit.emotes) && kit.emotes.length ? kit.emotes : EMOTES; emoteE = L[clamp(n | 0, 0, L.length - 1)] || EMOTES[0]; setAct(emoteE.act || 'em_pranam'); }
  function cancel() { bowT = -1; bowQ = false; charging = false; wCharge = false; f.charge = 0; pending = null; self = null; grabT = 0; mantle = null; chan = null; mq.length = 0; }
  function endFly() { if (st.fly) { st.fly = 0; flyHold = 0; if (f.act === 'fly' || f.act === 'hover') setAct('idle'); } }
  function breakHold() {          // the holder lets go (hit, frozen, dead, cancelled): the victim's client frees itself
    if (st.hold <= 0 && !heldId) return;
    const id = heldId; st.hold = 0; heldId = null; throwT = 0;
    const r = sp('release'); if (r && id) r(f, id);
    if (f.act === 'hold') setAct('idle');
  }
  function free() { st.held = 0; holderId = null; if (f.act === 'held') setAct('idle'); }

  function startSelf(s) {
    if (!Number.isFinite(s.speed)) s = { ...s, speed: s.type === 'shadow' ? 22 : 16 };      // Shadow Walk: 10 m in 0.45 s
    self = s; selfT = fin(s.dur, .4);
    const cp = Math.cos(f.pitch), ml = Math.hypot(inp.mx, inp.mz);
    if (s.type === 'jet') { sdx = Math.sin(f.yaw) * cp; sdy = Math.sin(f.pitch); sdz = Math.cos(f.yaw) * cp; }
    else if (s.type === 'dash' || s.type === 'dodge') { if (ml > .2) { sdx = (-inp.mz * fwdX() - inp.mx * fwdZ()) / ml; sdz = (-inp.mz * fwdZ() + inp.mx * fwdX()) / ml; } else { sdx = fwdX(); sdz = fwdZ(); } sdy = 0; }
    else { sdx = fwdX(); sdz = fwdZ(); sdy = 0; }
    if (s.vy) { b.vy = s.vy; b.onGround = false; }
    if (s.type === 'spin') st.veil = Math.max(st.veil, selfT);      // Whirlwind Kick turns shots back while it spins
    if (s.type === 'shadow' || s.inv === true) st.inv = Math.max(st.inv, selfT);      // Shadow Walk: untouchable, and through fighters (the push-apart below skips him)
    if (s.type === 'dodge') { st.inv = Math.max(st.inv, DODGE.inv); setAct('dash'); } else setAct(s.act || SELF_ACT[s.type] || 'thrust');
    ctx.sfx && ctx.sfx.play('swing');
  }
  // Phoenix Dive: a ballistic arc to the aim point; the blast is cast by land() only if he really comes down
  function startDive(a) {
    aim(_o, 1, 60);
    const R = fin(a.range, 18); let tx = _o.tx - b.x, tz = _o.tz - b.z; const d = Math.hypot(tx, tz);
    if (d > R) { tx *= R / d; tz *= R / d; }
    const gy = ctx.arena.groundAt ? ctx.arena.groundAt(b.x + tx, b.z + tz, Math.max(_o.ty, b.y) + 1) : -Infinity;
    const ty = Number.isFinite(gy) ? gy : b.y, T = clamp(.55 + Math.min(d, R) / 28, .55, 1.1);
    b.vx = tx / T; b.vz = tz / T; b.vy = clamp((ty - b.y) / T + .5 * GRAVITY * T, 6, 22); b.onGround = false;
    self = { type: 'dive', dur: T + 1.5 }; selfT = self.dur; diveAir = 0; endFly(); setAct('leap');
    ctx.sfx && ctx.sfx.play('jump');
  }
  function land() {
    self = null; busyT = .35; setAct('dive', 0);
    const c = sp('cast'); if (!c) return;
    _o.ox = b.x; _o.oy = b.y + .2; _o.oz = b.z; _o.dx = fwdX(); _o.dy = 0; _o.dz = fwdZ(); _o.tx = b.x; _o.ty = b.y; _o.tz = b.z; _o.pow = 3; _o.n = 0;
    c(f, diveSlot, _o);      // Phoenix Dive and Thunder Drop: the blast where he really came down
    if (f === ctx.me) { ctx.fx && ctx.fx.addShake(.45); rumble(.9, 200); }
  }
  // Lightning Step: an instant blink up to `dist` m toward the crosshair. Walls cut it short (never inside geometry); over the
  // court it ends only above solid ground inside the bounds, so it never drops him off an edge, unless the crosshair is on the
  // open sky or the cloud sea (aimed there). Casts the move with o = the start (ox..) and the end (tx..: his feet there).
  function blink(a) {
    const R = fin(a.self.dist, fin(a.range, 12)), cols = ctx.arena.colliders, ga = ctx.arena.groundAt, B = ctx.arena.bounds;
    aim(_o, 1, 60);
    const voidAim = !_o.hit && aimDir(_d).dy < -.05;      // only looking DOWN past the edge into the cloud sea; level at the open sky stops at the edge
    let dx = _o.tx - b.x, dz = _o.tz - b.z, want = Math.hypot(dx, dz);
    if (want < .3) { dx = fwdX(); dz = fwdZ(); want = R; } else { dx /= want; dz /= want; }
    want = Math.min(want, R);
    const x0 = b.x, y0 = b.y, z0 = b.z, grounded = b.onGround;
    let max = want;
    for (const hy of [b.step + .08, .6, 1, 1.35, b.h - .1]) { const h = raycast(cols, x0, y0 + hy, z0, dx, 0, dz, want + b.r); if (h) max = Math.min(max, h.dist - b.r - .05); }
    let ex = x0, ey = y0, ez = z0;
    for (let s = Math.floor(Math.max(0, max) / .25) * .25; s > .2; s -= .25) {      // the farthest spot that is safe to stand on
      const px = x0 + dx * s, pz = z0 + dz * s;
      let g = ga ? ga(px, pz, y0 + b.step + .05) : -Infinity, py;
      if (voidAim) py = Number.isFinite(g) && g > y0 - .3 ? Math.max(y0, g) : y0;
      else {
        if (!Number.isFinite(g) || (grounded && g < y0 - 2.5)) continue;      // a drop of more than 2.5 m is a ledge: not there
        if (B && (px < B.x0 || px > B.x1 || pz < B.z0 || pz > B.z1)) continue;
        py = grounded ? g : Math.max(y0, g);
      }
      if (boxHits(cols, px, py, pz)) continue;
      ex = px; ey = py; ez = pz; break;
    }
    const c = sp('cast');      // cast before the body moves: spells.js takes the start from the body and the end from tx..
    if (c) { _o.ox = x0; _o.oy = y0 + 1; _o.oz = z0; _o.tx = ex; _o.ty = ey; _o.tz = ez; _o.dx = dx; _o.dy = 0; _o.dz = dz; _o.pow = 1; _o.n = 0; c(f, 'move', _o); }
    b.x = ex; b.y = ey; b.z = ez; b.vx = b.vz = 0; b.vy = Math.max(0, b.vy); b.onGround = false;
    setAct('blink'); ctx.sfx && ctx.sfx.play('zap', .8);
    if (f === ctx.me) { ctx.fx && ctx.fx.addShake(.15); rumble(.4, 60); }
  }
  function boxHits(cols, x, y, z) {      // would the body standing at (x, y, z) overlap a box?
    for (const c of cols) if (!c.off && x - b.r < c.x1 && x + b.r > c.x0 && y + .02 < c.y1 && y + b.h > c.y0 && z - b.r < c.z1 && z + b.r > c.z0) return true;
    return false;
  }
  // Soul Drain: the foe nearest the aim line inside the cone (full angle `cone` degrees), in range, in sight
  const aimDir = (o) => { if (f === ctx.me && !f.bot && ctx.camRay) { o.dx = ctx.camRay.dx; o.dy = ctx.camRay.dy; o.dz = ctx.camRay.dz; } else { const cp = Math.cos(f.pitch); o.dx = Math.sin(f.yaw) * cp; o.dy = Math.sin(f.pitch); o.dz = Math.cos(f.yaw) * cp; } return o; };
  const _d = { dx: 0, dy: 0, dz: 1 };
  function coneAt(e, range, cos) {      // cosine of the angle between the aim and the foe's chest, or -2 when out of range or behind a wall
    aimDir(_d);
    const ex = e.b.x - b.x, ey = e.b.y + 1.1 - (b.y + 1.4), ez = e.b.z - b.z, d = Math.hypot(ex, ey, ez);
    if (d > range || d < .1 || walled(e)) return -2;
    const c = (ex * _d.dx + ey * _d.dy + ez * _d.dz) / d;
    return c >= cos ? c : -2;
  }
  function drainFoe(ch) {
    let best = null, bc = -2; const cos = Math.cos(fin(ch.cone, 30) * Math.PI / 360);
    for (const e of ctx.fighters) { if (e === f || !e.alive || (teams() && e.team === f.team)) continue; const c = coneAt(e, fin(ch.reach ?? ch.range, 12), cos); if (c > bc) { bc = c; best = e; } }
    return best;
  }
  const chanOf = (a) => (a && (a.channel || a.anim === 'drain') ? a.channel || a : null);      // Soul Drain: {dur, reach, cone} on the kit
  // Soul Drain is ONE cast (o.v = the foe it locked on); spells.js drains while his act is 'drain'. The controller holds that act
  // up to `dur` s and drops it when the button is released, the foe leaves the cone (with some slack) or dies, or he is hit hard.
  function channelTick(dt) {
    const c = chan, e = byId(c.v), loose = Math.cos(Math.min(80, fin(c.ch.cone, 30) * .85) * Math.PI / 180);
    c.t += dt;
    if ((!inp[c.slot] && c.t >= CHAN_MIN) || !e || !e.alive || !can() || st.hold > 0 || c.t >= c.dur || coneAt(e, fin(c.ch.reach ?? c.ch.range, 12) + 1.5, loose) < -1) {
      chan = null; if (pending && pendSlot === c.slot) pending = null;      // let go during the windup: nothing is cast
      busyT = Math.min(busyT, .1); if (f.act === 'drain') idle();
    }
  }
  function begin(slot, pow = 2, forceK = -1) {
    const a = kit[slot]; if (!a) return false;
    if (st.hold > 0 || st.held > 0) return false;
    if (st.fly && (a.ground || (a.self && a.self.air === false))) { tell(label(slot) + ': land first'); return false; }      // ground-only abilities wait for the ground
    if (slot === 'ult') { if (f.ult < 100) { tell('Ultimate not ready: ' + Math.floor(f.ult) + '%'); return false; } }
    if (slot === 'move' && a.self && a.self.charges ? moveCh <= 0 : f.cds[slot] > 0) { if (f.cds[slot] >= .5 && slot !== 'primary' && slot !== 'heavy') tell(label(slot) + ': cooling down ' + Math.ceil(f.cds[slot]) + ' s'); return false; }
    if (busyT > 0 || (forceK >= 0 && mq.length && !popQ)) {      // a blow pressed during a blow (or while others still wait) waits its turn (up to 3, in order) so fast strings are not lost; other presses buffer as before
      if (forceK >= 0) { if (!bufferFull(mq.length, 6)) mq.push({ slot, pow, k: forceK, t: clock, ch: chNext }); } else { buffer = slot; bufPow = pow; bufK = forceK === SHOT ? SHOT : -1; bufferT = 1.2; }      // a Strike re-decides blow or shot when it comes out (as before); a person's shot stays a shot      // kept through the blows still queued: a power pressed mid-string comes out when the string is over (1.2 s at most)
      return false;
    }
    if (a.self && a.self.air === false && !b.onGround) { tell(label(slot) + ': land first'); return false; }
    if (a.self && st.root > 0) { tell('Bound: no moving skills'); return false; }      // bound by the Pasha: no moving skills, strikes and casts still go
    const k = forceK >= 0 ? forceK : forceK === -1 && slot === 'primary' ? strikeTok() : -1;      // -2: the ranged string, decided at the press
    const cost = k >= 16 ? 0 : slot === 'heavy' && pow >= 3 ? a.cost3 : fin(a.cost);      // kicks are free
    if (f.focus < cost) { tell('Not enough focus: ' + label(slot) + ' needs ' + cost); return false; }
    const ch = chanOf(a), tgt = ch && drainFoe(ch);
    if (ch && !tgt) { tell(label(slot) + ': no foe in front of you'); return false; }      // nothing to drain: nothing spent
    f.focus -= cost; castIdle = 0; if (slot === 'ult') f.ult = 0;
    if (slot === 'primary') { lastChain = k >= 0 && k <= 3; if (k < 0) strN = strT < .75 ? (strN + 1) % 3 : 0; strT = 0; }
    if (slot === 'move' && a.self && a.self.charges) { moveCh--; } else if (k < 0) f.cds[slot] = fin(a.cd, 1) * (slot === 'primary' && validWeapon(f.el, f.weapon) && bowOf(f.el, f.weapon) ? bowOf(f.el, f.weapon).cd : 1);      // the bow draws a little slower, the arrow hits harder (spells.js)      // blows are paced by their own windup and recovery, not the slot's cooldown
    pendSlot = slot; pendPow = pow; pendN = k >= 0 ? k : strN; pendK = k; pending = a; pendCh = k === 11 ? chNext : 0; chNext = 0; pendVol = slot === 'heavy' && volNext; pendDr = slot === 'primary' ? drNext : -1;
    if (k >= 0) {                                         // a blow by hand or foot
      const B = blow(k); pendT = B.windup; busyT = B.windup + B.recover;
      const ram = RAM && k === RAM.k; if (ram) superT = B.windup + .4;      // the Ram is armoured: no stagger, no push while it runs
      if ((k === 5 || ram) && !(st.root > 0)) { const e = foe(6.6, .6), go = e ? clamp(Math.hypot(e.b.x - b.x, e.b.z - b.z) - 1.1, 0, 4) : 0; if (go > .3) { startSelf({ type: 'lunge', speed: 18, dur: go / 18, act: B.act }); f.wind = go / 18 + B.windup; if (ram) superT += go / 18; return true; } }
      const opener = (k === 0 || k === 10 || k === 16) && !f.bot;      // the first blow of a string steps in only from beyond its reach (strike assist); inside it, nothing changes
      if ((FOLLOW.has(k) || opener) && b.onGround && !(st.root > 0)) { const e = foe(B.reach + SLACK, .55), d = e ? Math.hypot(e.b.x - b.x, e.b.z - b.z) : 0; if (d > B.reach - (opener ? 0 : .5)) { const go = clamp(d - 1.2, 0, SLACK + 1); startSelf({ type: 'lunge', speed: 16, dur: go / 16, act: B.act }); f.wind = go / 16 + B.windup; return true; } }      // after him
      if (k === 4) { b.vy = Math.min(b.vy, -4); b.vx = fwdX() * 5; b.vz = fwdZ() * 5; }
      setAct(B.act, B.windup); f.blowK = k; f.blowN = (f.blowN | 0) + 1; stepT = k === 4 ? 0 : .12;      // which blow this act is (bots read it: a weapon swing is not named after the blow)
      return true;
    }
    pendT = fin(a.windup); busyT = pendT + fin(a.recover);
    if (ch) { const dur = clamp(fin(ch.dur, 1.5), .2, 3); chan = { slot, ch, v: tgt.id, t: -pendT, dur }; busyT = Math.max(busyT, pendT + dur + fin(a.recover)); /* counted from the cast, not the press: the windup is not channel time */ setAct('drain', pendT); return true; }
    if (a.self && a.self.type === 'blink') { pending = null; blink(a); return true; }
    if (a.self && a.self.type === 'dive') { pending = null; diveSlot = slot; startDive(a); }
    else if (a.self) { startSelf(a.self); if (pendT <= 0 || a.self.type === 'spin' || a.self.type === 'ride') release(); }      // a ride casts its ram as it sets off
    else setAct((slot === 'primary' && drawAct(f.el, validWeapon(f.el, f.weapon))) || (slot === 'primary' ? a.anim[strN] : a.anim), pendT);      // a bow draws and looses
    return true;
  }
  function release() {
    const a = pending, slot = pendSlot, k = pendK; pending = null;
    if (!a || !ctx.spells) return;
    if (k >= 0) {
      const m = sp('melee'); if (!m) return;
      // the combo count: blows on the same foe at most 2 s apart count up; the cast carries the count before this one (victims scale it)
      const tg = foe(blow(k).reach + .6, .3, false, 3.2);
      if (tg && tg.id === cnV && cnT < 2) cn++; else cn = 0;
      cnV = tg ? tg.id : ''; cnT = 0; f.comboN = tg ? cn + 1 : 0;
      _o.dx = fwdX(); _o.dy = 0; _o.dz = fwdZ(); _o.n = k; _o.reach = blow(k).reach; _o.pow = 1; _o.cn = cn; _o.ch = pendCh; pendCh = 0;
      if (tg && !f.bot) { const tx = tg.b.x - b.x, tz = tg.b.z - b.z, tl = Math.hypot(tx, tz); if (tl > .3) { _o.dx = tx / tl; _o.dz = tz / tl; } }      // melee aim assist (people): the blow goes at the foe it would hit within 72 degrees of the facing, not past him
      m(f, _o); _o.cn = 0; _o.ch = 0;
      if (k === 4) { b.vy = 5; b.vx *= .3; b.vz *= .3; }      // the dive kick bounces the kicker back up
      if (k === 8) launchT = .7;      // the Launcher: a jump now follows the foe up
      if (k === 13) { b.vy = Math.max(b.vy, 4); b.onGround = false; }      // air strikes hang in the air
      if (f === ctx.me) { ctx.fx && ctx.fx.addShake(k >= 3 ? .14 : .05); rumble(k >= 3 ? .5 : .25, k >= 3 ? 90 : 45); }
      return;
    }
    const side = slot === 'primary' ? (pendN === 0 ? 0 : 1) : 1;
    aim(_o, side, a.range ? Math.min(60, a.range + 6) : 60, a.speed);
    if (a.range) {                                         // placed things: not further than the ability reaches
      const rx = _o.tx - b.x, rz = _o.tz - b.z, d = Math.hypot(rx, rz);
      if (d > a.range) { _o.tx = b.x + rx / d * a.range; _o.tz = b.z + rz / d * a.range; }
    }
    _o.pow = slot === 'heavy' ? pendPow : slot === 'primary' ? 1 : 3; _o.n = pendN;
    _o.v = chan && chan.slot === slot ? chan.v : ''; _o.dr = slot === 'primary' ? pendDr : -1;
    ctx.spells.cast(f, slot, _o); _o.v = ''; _o.dr = -1;
    if (slot === 'heavy' && pendVol) volley();
    const bf = BUFF[f.el]; if (bf && bf[0] === slot) st[bf[1]] = Math.max(st[bf[1]], fin(a.dur, bf[2]));
    if (f === ctx.me) { ctx.fx && ctx.fx.addShake(slot === 'primary' ? .04 : slot === 'heavy' ? .12 + .08 * pendPow : .25); rumble(slot === 'primary' ? .2 : .6, slot === 'primary' ? 40 : 120); }
    if (slot === 'heavy') { b.vx -= _o.dx * (1.5 + pendPow); b.vz -= _o.dz * (1.5 + pendPow); }      // recoil
  }
  // the charged shot of an armed person (docs/CONTROLS.md): the weapon's divine copies, loaded with the element, in a fan round the aimed one.
  // A bow looses 3 arrows (5 at full charge), every other weapon 1 copy (3 at full charge). The extra ones are the heavy at power 2 (spells.js draws the weapon in each)
  function volley() {
    pendVol = false;
    const bow = bowW(), n = pendPow >= 3 ? 2 : 0, stp = bow ? .085 : .13;
    const ox = _o.ox, oz = _o.oz, tx = _o.tx, tz = _o.tz, dx = _o.dx, dz = _o.dz, rx = tx - ox, rz = tz - oz;
    for (let i = 1; i <= n; i++) {
      const a = stp * Math.ceil(i / 2) * (i % 2 ? 1 : -1), c = Math.cos(a), sn = Math.sin(a);
      _o.dx = dx * c + dz * sn; _o.dz = -dx * sn + dz * c; _o.tx = ox + rx * c + rz * sn; _o.tz = oz - rx * sn + rz * c; _o.pow = 2;
      ctx.spells.cast(f, 'heavy', _o);
    }
    _o.dx = dx; _o.dz = dz; _o.tx = tx; _o.tz = tz;
  }
  // let go of a drawn bow (d: the draw 0..1, L: the load 0..1): a plain arrow at the draw's power, past half a load the element arrow, a full load three
  function loose(d, L) {
    bowT = -1; bowQ = false; f.charge = 0;
    let ok = false;
    if (L >= .5) { volNext = true; ok = begin('heavy', L >= 1 && f.focus >= fin(kit.heavy.cost3) ? 3 : 2); volNext = false; }
    if (!ok) { drNext = L > 0 ? 1 : d; begin('primary', 2, SHOT); drNext = -1; }      // no focus or the heavy cooling down: still the full-power arrow
    if (pending) setAct('w_loose', pendT); else idle();
  }
  // the throw winds up first (the clip's release moment), still holding; hurl() lets go
  function throwNow() {
    throwT = f.el === 'earth' ? .2 : .25; st.hold = throwT + .05;
    setAct(f.el === 'earth' ? 'gslam' : 'hurl', throwT); busyT = throwT + .4; f.cds.grab = 1.2;
  }
  function hurl() {
    const id = heldId; st.hold = 0; heldId = null; throwT = 0;
    aim(_o, 1, 60); _o.v = id; _o.g = grabId;
    const t = sp('throwHeld'); if (t && id) t(f, _o);
    _o.v = ''; _o.g = 0;
    if (f === ctx.me) { ctx.fx && ctx.fx.addShake(.3); rumble(.7, 120); }
  }
  // airborne and pushing into a wall whose top is 0.3-1.5 m above the feet, with room to stand up there: climb on
  function tryMantle(wx, wz, ml) {
    const nx = b.wnx || 0, nz = b.wnz || 0;
    if ((!nx && !nz) || -(wx * nx + wz * nz) < .5 * ml) return;
    const px = b.x - nx * (b.r + .45), pz = b.z - nz * (b.r + .45), cols = ctx.arena.colliders;
    const h = raycast(cols, px, b.y + 1.55, pz, 0, -1, 0, 1.25);      // starts inside anything taller than 1.55: no hit, too high
    if (!h || h.ny !== 1) return;
    const top = h.y; if (top - b.y < .3 || top - b.y > 1.5) return;
    if (raycast(cols, px, top + .02, pz, 0, 1, 0, b.h) || raycast(cols, b.x, b.y + b.h - .05, b.z, 0, 1, 0, top - b.y + .1)) return;      // head room up there and on the way up
    cancel(); mantle = { x0: b.x, y0: b.y, z0: b.z, x1: px, y1: top + .01, z1: pz, t: 0 }; endFly();
    b.vx = b.vy = b.vz = 0; setAct('mantle');
    if (ctx.spells && ctx.spells.events) { mantleEv.el = f.el; mantleEv.x = b.x - nx * b.r; mantleEv.y = top; mantleEv.z = b.z - nz * b.r; mantleEv.nx = nx; mantleEv.nz = nz; ctx.spells.events.push(mantleEv); }
    ctx.sfx && ctx.sfx.play('jump', .5);
  }
  function ko(by) {
    if (!f.alive) return;
    breakHold(); free(); endFly(); thrown = 0;
    f.rage = st.rage > 0 ? 0 : f.rage * .5;      // knocked out: wrath ends, the meter is halved
    f.alive = false; f.hp = 0; deadT = 0; cancel(); st.guard = 0; st.frozen = 0; st.burn = 0; st.blaze = st.armor = st.veil = st.mantle = st.mirror = st.root = st.mark = 0;
    const tail = finDone && st.finv > 0 && finBy === by ? st.finv : 0;      // finished: the finV choreography plays out its fall
    st.rage = st.fin = 0; st.finv = tail; awakeT = 0; finBy = finV = ''; f.comboN = 0;
    if (tail > 0) finTail = tail; else { f.fk = -1; setAct('dead'); }
    const k = by || (lastByT < 6 ? lastBy : null), kf = k && byId(k);
    if (kf && kf.local && kf !== f && kf.onKill) kf.onKill();      // a killer simulated here; spells.js credits remote victims
    ctx.match && ctx.match.onKO && ctx.match.onKO(f.id, k);
    ctx.onKO && ctx.onKO(f, k);
  }

  f.hurt = (dmg, kx = 0, ky = 0, kz = 0, info = {}) => {
    if (!f.alive || st.inv > 0) return 'pass';
    info = info || {};
    dmg = Number.isFinite(dmg) ? clamp(dmg, 0, 200) : 0; kx = fin(kx); ky = fin(ky); kz = fin(kz);
    const raw = dmg;      // 'a blow of 8+' is the blow as thrown, before Stone Skin or ice soften it
    if (st.mark > 0) dmg *= MARK;      // judged: takes a fifth more from everything
    const s = info.status || null, dot = info.kind === 'dot', armor = st.armor > 0;
    if (st.veil > 0 && info.sid && !dot && info.kind !== 'melee') {      // Zephyr Veil / Whirlwind Kick: the shot goes back where he looks
      ctx.fx && ctx.fx.ring(b.x, b.y + 1.1, b.z, EL[f.el].glow, 1.8, .25); ctx.sfx && ctx.sfx.play('pickup', .7); return 'reflect';
    }
    if (info.el === 'water' || (s && s.wet)) st.blaze = 0;      // water puts out Blaze Aura
    if (st.guard && !dot) {
      const kl = Math.hypot(kx, kz), front = kl < .01 || -(kx * fwdX() + kz * fwdZ()) / kl > .15;
      if (front) {
        if (guardT < .22 && info.sid) { ctx.fx && ctx.fx.ring(b.x + fwdX() * .6, b.y + 1.2, b.z + fwdZ() * .6, EL[f.el].glow, 1.6, .25); ctx.sfx && ctx.sfx.play('pickup'); f.ult = Math.min(100, f.ult + 6); return 'reflect'; }
        const gd = dmg * .3 * (armor ? ARMOR_DMG : 1); f.hp -= gd; addRage(gd * RAGE.taken); credit(info.by, gd);
        b.vx += kx * .2; b.vz += kz * .2; f.focus = Math.max(0, f.focus - dmg * .6); f.model && f.model.flash(); ctx.sfx && ctx.sfx.play('thud');
        if (f.hp <= 0) ko(info.by);
        return 'guard';
      }
    }
    if (armor) { dmg *= ARMOR_DMG; kx *= .3; ky *= .3; kz *= .3; }      // Stone Skin
    if (st.frozen > 0) { freezeDmg += dmg; if (info.el === 'fire' || freezeDmg >= 15 || info.free) { st.frozen = 0; ctx.onThaw && ctx.onThaw(f); } dmg *= .6; }
    f.hp -= dmg; if (info.by && info.by !== f.id) { lastBy = info.by; lastByT = 0; }
    f.ult = Math.min(100, f.ult + dmg * .5 * (st.rage > 0 ? RAGE.ult : 1));
    addRage(dmg * RAGE.taken); credit(info.by, dmg, info.mk);
    const tough = superT > 0 || info.kind === 'finisher';      // the Ram's armour: no push, no stagger
    if (s) {
      if (s.burn) { st.burn = Math.max(st.burn, s.burn); if (st.frozen > 0) st.frozen = 0; }      // fire thaws ice, but a soaked fighter stays soaked
      if (s.wet) { st.wet += s.wet; wetT = 5; st.burn = 0; if (st.wet >= 3) { st.wet = 0; st.chill = Math.max(st.chill, 3); } }
      if (s.chill) st.chill = Math.max(st.chill, s.chill);
      if (s.freeze && st.frozen <= 0) { st.frozen = s.freeze; freezeDmg = 0; b.vx = b.vz = 0; cancel(); endFly(); breakHold(); }
      if (s.stun && !armor) st.stun = Math.max(st.stun, s.stun);
      if (s.slow) st.slow = Math.max(st.slow, s.slow);
      if (s.mark) st.mark = Math.max(st.mark, clamp(fin(s.mark), 0, 10));
      if (s.root) { st.root = Math.max(st.root, clamp(fin(s.root), 0, 4)); endFly(); if (self && self.type !== 'dive') self = null; }
      if (s.down && st.down <= 0 && !armor) { st.down = s.down + .9; getupT = .9; setAct('down'); cancel(); endFly(); breakHold(); }
    }
    if ((kx || ky || kz) && !tough) { b.vx = kx; b.vz = kz; if (ky > 0) { b.vy = Math.max(b.vy, ky); b.onGround = false; } else if (ky < 0) b.vy = Math.min(b.vy, ky); knockT = Math.max(knockT, Math.min(.5, .12 + Math.hypot(kx, kz) * .02)); self = null; mantle = null; }
    if (!dot && raw >= 3) {
      f.model && f.model.flash();
      // light hits sting but do not interrupt: only a real blow (8+) staggers, breaks a charge, a flight or a hold. Otherwise the fastest strings would stun-lock
      if (raw >= (st.rage > 0 ? RAGE.stagger : 8) && !tough) { endFly(); breakHold(); chan = null; mq.length = 0; if (!armor) { charging = false; wCharge = false; bowT = -1; f.charge = 0; pending = null; grabT = 0; if (st.down <= 0 && st.frozen <= 0 && st.held <= 0) { setAct(Math.random() < .5 ? 'hurt' : 'hurtHead'); st.stun = Math.max(st.stun, .2); } } }
      else if (!pending && !charging && !self && !st.guard && (f.act === 'idle' || f.act === 'hover') && st.down <= 0) setAct('hurt');
      if (f === ctx.me) { rumble(Math.min(1, .3 + dmg / 30), 160); ctx.fx && ctx.fx.addShake(Math.min(.6, .1 + dmg / 50)); ctx.hud && ctx.hud.hurtFrom && ctx.hud.hurtFrom(Math.atan2(-kx, -kz) - f.yaw); }
      ctx.sfx && ctx.sfx.play('hurt', f === ctx.me ? 1 : .5);
    }
    if (f.hp <= 0) ko(info.by);
    return 'hit';
  };
  f.heal = (v) => {          // Healing Rain ticks (spells.js calls it for local fighters)
    if (!f.alive || !Number.isFinite(v) || v <= 0) return 0;
    const h0 = f.hp; f.hp = Math.min(MAXHP, f.hp + Math.min(v, 50)); st.burn = 0; return f.hp - h0;
  };
  // ---- grab and throw (MOVES.md section 3). The victim's client decides and keeps the victim's body; the holder's decides the throw
  f.onGrab = (hid) => {
    const h = byId(hid);
    if (!f.alive || !h || h === f || !h.alive || st.inv > 0 || st.held > 0 || st.armor > 0 || st.hold > 0 || grabT > 0 || thrown > 0 || (teams() && h.team === f.team)) return false;
    breakHold(); cancel(); endFly(); st.guard = 0; busyT = 0; buffer = '';
    st.held = 1.7; holderId = hid; setAct('held');      // 0.9 s hold + the throw windup + a slow round trip (spells HOLD_MAX 1.8)
    if (f === ctx.me) rumble(.6, 120);
    return true;
  };
  f.onHeld = (vid) => {
    const r = sp('release');
    if (!f.alive || st.held > 0 || st.frozen > 0 || st.hold > 0 || !byId(vid)) { if (r && vid && vid !== heldId) r(f, vid); return; }      // both grabbed each other (or a second catch): nobody extra is held
    cancel(); endFly(); st.guard = 0; busyT = 0; st.hold = .9; heldId = vid; setAct('hold');
  };
  f.onThrown = (vx, vy, vz, dmg, info) => {
    if (!f.alive) return;
    info = info || {}; free();
    const inv = st.inv; st.inv = 0;
    f.hurt(fin(dmg), 0, 0, 0, { by: typeof info.by === 'string' ? info.by : null, el: info.el, kind: 'throw', sid: 0, status: info.status || null });
    st.inv = Math.max(0, inv);
    if (!f.alive) return;
    b.vx = clamp(fin(vx), -40, 40); b.vy = clamp(fin(vy), -40, 40); b.vz = clamp(fin(vz), -40, 40); if (b.vy > 0) b.onGround = false;
    cancel(); thrown = clamp(fin(info.down, .7), .2, 2); thrownAir = 0; knockT = .2; setAct('thrown');
    if (info.by) { lastBy = info.by; lastByT = 0; }
  };
  f.onFreed = () => free();
  // ---- finisher exchange: the victim's client decides (onFin, true = accept and spells answers fack); the attacker's hears onFinAck
  f.onFin = (aid) => {
    const a = byId(aid);
    if (!a || a === f || !a.alive || !a.b || !f.alive || f.hp > FIN_HP || !finOn() || st.inv > 0 || st.fin > 0 || st.finv > 0 || (teams() && a.team === f.team)) return false;
    if (Math.hypot(a.b.x - b.x, a.b.z - b.z) > 3.5 || Math.abs(a.b.y - b.y) > 2) return false;
    const F = finOf(a.el);
    breakHold(); free(); cancel(); endFly(); st.guard = 0; busyT = 0; buffer = ''; thrown = 0; knockT = 0;
    st.finv = fin(F.dur, 3); st.inv = st.finv; finBy = aid; finT = 0; finHit = fin(F.hit, 2.3); finDone = false; f.fk = ELS.ELEMENTS.indexOf(a.el);
    setAct('finV');
    return true;
  };
  f.onFinAck = (vid) => {
    if (!f.alive || st.fin > 0 || st.finv > 0 || !byId(vid)) return;
    const F = finOf(f.el);
    breakHold(); cancel(); endFly(); st.guard = 0; busyT = 0; buffer = '';
    st.fin = fin(F.dur, 3); st.inv = st.fin; finV = vid; finT = 0; finHit = fin(F.hit, 2.3); finDone = false; f.fk = ELS.ELEMENTS.indexOf(f.el);
    setAct('finA');
  };
  f.onDealt = (d, k) => addRage(fin(d) * RAGE.dealt + (ENDERS.has(k) ? RAGE.ender : 0));      // an ender pays only when it lands
  f.gainRage = (v) => addRage(fin(v));
  f.onKill = () => addRage(RAGE.ko);
  f.emote = (n) => { if (!f.alive || st.fin > 0 || st.finv > 0) return; cancel(); busyT = 0; playEmote(n); };      // the match's winner plays the signature (n 3)

  f.respawn = (p) => {
    breakHold(); free();
    b.x = p.x; b.y = p.y + .05; b.z = p.z; b.vx = b.vy = b.vz = 0; f.yaw = inp.yaw = p.yaw ?? Math.atan2(-p.x, -p.z); f.pitch = 0;
    f.alive = true; f.hp = MAXHP; f.focus = 100; f.charge = 0; f.dashes = 2; moveCh = (kit.move.self && kit.move.self.charges) || 1;
    for (const k in st) st[k] = 0; st.inv = 1.2; for (const k in f.cds) f.cds[k] = 0;
    cancel(); busyT = 0; knockT = 0; lastBy = null; buffer = ''; thrown = 0; flyHold = 0; mantleCd = 0; chainN = 0; lastChain = false; dashedT = 9; stepT = 0; heldId = holderId = null; grabId = 0; throwT = 0; flewAir = false; chan = null; lavaT = 0;
    cm.reset(); flurry = flPlayed = 0; launchT = 0; superT = 0; cn = 0; cnV = ''; awakeT = 0; finTail = 0; finBy = finV = ''; f.fk = -1; f.comboN = 0; f.canFin = '';      // f.rage is kept (halved at the knock-out)
    setAct('idle');
    f.onRespawn && f.onRespawn(p);
  };

  f.update = (dt) => {
    if (kitEl !== f.el) { kit = EL[f.el]; kitEl = f.el; moveCh = (kit.move.self && kit.move.self.charges) || 1; }
    f.at += dt; busyT -= dt; strT += dt; castIdle += dt; knockT -= dt; coyote -= dt; lastByT += dt; bufferT -= dt; dashedT += dt; stepT -= dt; mantleCd -= dt;
    clock += dt; launchT -= dt; superT -= dt; if ((cnT += dt) > 2) f.comboN = 0;
    for (const k in f.cds) if (f.cds[k] > 0) f.cds[k] = Math.max(0, f.cds[k] - dt);
    if (f.dashes < 2 && (dashRegen += dt) >= 2.4) { f.dashes++; dashRegen = 0; }
    const mc = kit.move.self && kit.move.self.charges;
    if (mc) { if (moveCh < mc && (moveRegen += dt) >= kit.move.cd) { moveCh++; moveRegen = 0; } f.cds.move = moveCh > 0 ? 0 : Math.max(.01, kit.move.cd - moveRegen); }
    // statuses
    if (st.inv > 0) st.inv -= dt; if (st.stun > 0) st.stun -= dt; if (st.chill > 0) st.chill -= dt; if (st.slow > 0) st.slow -= dt; if (st.frozen > 0) st.frozen = Math.max(0, st.frozen - dt);
    if (st.blaze > 0) st.blaze = Math.max(0, st.blaze - dt); if (st.armor > 0) st.armor = Math.max(0, st.armor - dt); if (st.veil > 0) st.veil = Math.max(0, st.veil - dt);
    for (const k of TIMED) if (st[k] > 0) st[k] = Math.max(0, st[k] - dt);
    if (st.wet > 0 && (wetT -= dt) <= 0) st.wet = 0;
    if (st.burn > 0) { st.burn -= dt; if ((burnTick += dt) >= .5) { burnTick = 0; if (f.alive) { f.hp -= 1; f.model && f.model.flash(); if (f.hp <= 0) ko(lastBy); } } if (f.env.water || f.env.douse) st.burn = 0; }
    if (st.blaze > 0 && (f.env.water || f.env.douse)) st.blaze = 0;
    if (st.down > 0) { st.down -= dt; if (st.down <= getupT && f.act === 'down') setAct('getup'); if (st.down <= 0) idle(); }
    if (ctx.frozen || st.frozen > 0) { endFly(); breakHold(); }
    if (ctx.frozen && (self || pending || charging)) { cancel(); if (b.onGround) idle(); }      // a round that ends mid-dive or mid-windup casts nothing      // countdown, round end, encased in ice: nobody flies or holds

    if (!f.alive && finTail > 0 && (finTail -= dt, st.finv = Math.max(0, finTail)) <= 0) { finTail = 0; f.fk = -1; setAct('dead'); }
    if (!f.alive) { deadT += dt; b.vx = appr(b.vx, 0, 20 * dt); b.vz = appr(b.vz, 0, 20 * dt); if (b.y > ctx.arena.killY - 20) moveBody(b, ctx.arena.colliders, dt); for (const k in prev) prev[k] = inp[k]; return; }

    const practice = !f.bot && !!(ctx.match && ctx.match.state && ctx.match.state.phase === 'warmup');
    if (practice) { f.ult = Math.min(100, f.ult + PRACTICE.ult * dt); if (st.rage <= 0 && awakeT <= 0) f.rage = Math.min(100, f.rage + PRACTICE.rage * dt); }
    else if (practiced) { f.ult = 0; if (st.rage <= 0) f.rage = 0; }      // the match starts: what the practice gave is taken back (bots get none)
    practiced = practice;
    // ---- wrath: the awakening, then status.rage counts down while the realm answers every `every` s
    if (awakeT > 0 && (awakeT -= dt) <= 0) { awakeT = 0; idle(); }
    if (st.rage > 0) {
      const R = kit.rage || {}, W = kit.wrath || {};
      st.rage = Math.max(0, st.rage - dt); f.rage = st.rage > 0 ? 100 * st.rage / fin(R.time, 12) : 0;      // the bar drains while it lasts
      if (st.rage > 0 && awakeT <= 0 && st.fin <= 0 && (wrathT -= dt) <= 0) { wrathT = Math.max(fin(W.every, 1.5), fin(W.gap, 0)); wrathStrike(); }      // never faster than receivers accept (gap)
    }
    // ---- finisher: attacker (fin) and victim (finv) are locked and untouchable; the victim's client keeps its body 1.25 m in front
    // of the attacker, facing him, on the ground, and takes the knock-out at `hit` s (lifting and kneeling are animation)
    if (st.fin > 0 || st.finv > 0) {
      finT += dt;
      if (st.fin > 0) {
        st.fin = Math.max(0, st.fin - dt); st.inv = Math.max(st.inv, st.fin);
        if (!finDone && finT >= finHit) { finDone = true; addRage(RAGE.fin); f.gainUlt(RAGE.finUlt); }
        if (st.fin <= 0) finEnd();
      } else {
        const a = byId(finBy);
        st.finv = Math.max(0, st.finv - dt); st.inv = Math.max(st.inv, st.finv);
        if (!a || !a.alive) finEnd();
        else {
          const tx = a.b.x + Math.sin(a.yaw) * 1.25, tz = a.b.z + Math.cos(a.yaw) * 1.25, k = 1 / Math.max(dt, 1e-3);
          b.vx = clamp((tx - b.x) * k, -40, 40); b.vz = clamp((tz - b.z) * k, -40, 40); b.vy = Math.min(b.vy, 0);
          moveBody(b, ctx.arena.colliders, dt); b.vx = b.vz = 0;      // walls still stop him
          f.yaw = a.yaw + Math.PI;
          if (!finDone && finT >= finHit) {
            finDone = true; st.inv = 0; st.guard = st.armor = st.frozen = st.veil = 0;
            f.hurt(Math.max(1, f.hp), 0, 0, 0, { by: finBy, el: a.el, kind: 'finisher' });
            if (f.alive) ko(finBy);
          } else if (st.finv <= 0) finEnd();
        }
        if (st.finv > 0 || !f.alive) { for (const k2 in prev) prev[k2] = inp[k2]; return; }
      }
    }

    // ---- held by someone: the victim's own client keeps the body 0.9 m in front of the holder, 0.35 m up
    if (st.held > 0) {
      st.held -= dt; const h = byId(holderId);
      if (!h || !h.alive || st.held <= 0) free();
      else {
        const tx = h.b.x + Math.sin(h.yaw) * .9, ty = h.b.y + .35, tz = h.b.z + Math.cos(h.yaw) * .9, k = 1 / Math.max(dt, 1e-3);
        b.vx = clamp((tx - b.x) * k, -40, 40); b.vy = clamp((ty - b.y) * k, -40, 40) + GRAVITY * dt; b.vz = clamp((tz - b.z) * k, -40, 40);
        moveBody(b, ctx.arena.colliders, dt); b.vx = b.vz = 0; b.vy = 0;      // walls still stop him: nobody is pushed into the rock
        f.yaw = h.yaw + Math.PI;
        if (b.y < ctx.arena.killY) ko(h.id);
        for (const k2 in prev) prev[k2] = inp[k2];
        return;
      }
    }

    const ok = can(), frozenNow = st.frozen > 0, holding = st.hold > 0;
    const locked = st.fin > 0 || awakeT > 0;      // finishing or awakening: he stands his ground
    if (st.stun <= 0 && st.down <= 0 && !frozenNow && !mantle && !locked) { f.yaw = inp.yaw; f.pitch = clamp(inp.pitch, -1.2, 1.3); }
    // who I could finish right now (the HUD's prompt, the bots' cue)
    { const e = finOn() && ok && !holding ? foe(3) : null; f.canFin = finishable(e) ? e.id : ''; }

    // ---- holding someone: throw on grab or strike again, or when the hold runs out; a victim that vanished ends it
    if (holding) {
      const v = byId(heldId);
      if (!v || !v.alive) { st.hold = 0; heldId = null; idle(); }
      else if (throwT > 0) { if ((throwT -= dt) <= 0) hurl(); }
      else if ((st.hold -= dt) <= 0 || (f.at > .12 && ((inp.grab && !prev.grab) || (inp.primary && !prev.primary) || (inp.light && !prev.light)))) throwNow();
    }

    // ---- actions
    // a Heavy tapped during a dodge waits for its end: the Ram is pressed while still dashing
    const t2 = fin(kit.heavy.charge && kit.heavy.charge.t2, .25), t3 = fin(kit.heavy.charge && kit.heavy.charge.t3, 1);
    // a person's R2 held past a tap charges the heavy shot: the same charge as the Heavy, but let go it is always the shot, never a blow (docs/CONTROLS.md)
    if (inp.fire && !prev.fire) fDown = clock; else if (!inp.fire) fDown = -1;
    const bowP = !f.bot && bowW(), fHeld = !bowP && fDown >= 0 && clock - fDown >= t2, hvNow = inp.heavy || fHeld, hvPrev = prev.heavy || fHeldP; fHeldP = fHeld;
    if (inp.heavy && !prev.heavy) hDown = clock;
    if (!inp.heavy && prev.heavy && clock - hDown < t2 && self && self.type === 'dodge') hTapQ = clock;
    if (inp.strong && !prev.strong) sDown = clock;
    if (!inp.strong && prev.strong && self && self.type === 'dodge') hTapQ = -clock;      // negative: a person's heavy blow tapped in a dodge (the Ram)
    if (ok && !holding) {
      if (inp.rage && !prev.rage && st.rage <= 0 && f.rage < fin(kit.rage && kit.rage.need, 100)) tell('Wrath not ready: ' + Math.floor(f.rage) + '%');
      else if (inp.rage && !prev.rage && f.rage >= fin(kit.rage && kit.rage.need, 100) && st.rage <= 0) awaken();
      else if (inp.dash && !prev.dash && f.dashes > 0 && st.root <= 0) { f.dashes--; endFly(); charging = false; f.charge = 0; pending = null; grabT = 0; busyT = Math.min(busyT, 0); startSelf({ type: 'dodge', speed: DODGE.speed, dur: DODGE.dur }); }
    }
    if (can() && !holding) {
      const g = inp.guard && !charging && !pending && !st.fly;      // in flight the guard button descends
      if (g) { if (!st.guard) { st.guard = 1; guardT = 0; setAct('guard'); } else guardT += dt; f.focus = Math.max(0, f.focus - 6 * dt); if (f.focus <= 0) st.guard = 0; }
      else if (st.guard) { st.guard = 0; if (f.act === 'guard') idle(); }
      if (st.guard && inp.grab && !prev.grab) tell('Guard cannot grab: let go of guard first');
      else if (st.guard && SLOTS.some((k) => k !== 'primary' && k !== 'heavy' && inp[k] && !prev[k])) tell('Guarding: let go of guard to use a power');
      if (!st.guard) {
        // heavy: hold to grow, release to throw; a tap with a foe in reach is the power palm
        // a person's bow (docs/CONTROLS.md): R2 down nocks and draws (the pose and the bend follow the act's time), held at full draw the element loads and
        // focus drains, let go (or out of focus) looses at the draw's power. Pressed during a blow, the draw starts when the blow is over, if still held
        if (bowP && inp.fire && !prev.fire) bowQ = true;
        if (!inp.fire) bowQ = false;
        if (bowP && bowQ && bowT < 0 && !charging && !wCharge && !pending && busyT <= 0) { bowQ = false; bowT = 0; setAct('w_bowdraw'); }
        if (bowT >= 0) {
          bowT += dt; castIdle = 0;
          const d = bowDrawAt(bowT), L = bowLoadAt(bowT);
          if (d >= 1) f.focus = Math.max(0, f.focus - BOW.drain * dt);
          f.charge = .5 * d + .5 * L;
          if (f.act !== 'w_bowdraw') bowT = -1;      // something else took the body (a dodge, a blow): the draw is lost
          else if (!inp.fire || (d >= 1 && f.focus <= 0)) loose(d, L);
        }
        if (hvNow && !hvPrev) { hWant = true; if (f.focus < kit.heavy.cost) tell('Not enough focus: ' + label('heavy') + ' needs ' + kit.heavy.cost); }
        if (!hvNow) hWant = false;
        if (hWant && !charging && !wCharge && !pending && f.cds.heavy <= 0 && f.focus >= kit.heavy.cost && busyT <= 0) { hWant = false; charging = true; chFire = fHeld && !inp.heavy; chargeT = chFire ? t2 : 0; setAct(chFire && validWeapon(f.el, f.weapon) ? (bowW() ? 'w_aimbow' : 'w_wind') : 'charge'); }      // a person's shot held with a weapon: the element loads into the weapon (the bow drawn, others raised)      // pressed during a blow and still held: the charge starts when the blow is over
        // a person's heavy weapon blow held (Triangle / right mouse): the weapon is raised and winds up; let go and it comes down, the Double Smash
        // at x1.3 past t2 and x1.7 (and a guard break) past t3, spells.js MELEE_CH. A tap is a string token (strongTap)
        if (!wCharge && !charging && inp.strong && sDown >= 0 && clock - sDown >= t2 && !pending && busyT <= 0 && !mq.length && b.onGround && sp('melee')) { wCharge = true; wChargeT = t2; cm.reset(); flurry = flPlayed = 0; setAct('w_wind'); }
        if (charging) {
          chargeT += dt; f.charge = chargeOf(chargeT, f.el); castIdle = 0;
          if (!hvNow) {
            charging = false; f.charge = 0;
            let pow = powOf(chargeT, f.el); if (pow >= 3 && f.focus < kit.heavy.cost3) pow = 2;
            if (chFire) { volNext = !!validWeapon(f.el, f.weapon); begin('heavy', Math.max(2, pow)); volNext = false; } else if (chargeT < t2) heavyTap(true, pow); else { cm.reset(); begin('heavy', pow); }
          }
        } else if (wCharge) {
          wChargeT += dt; f.charge = chargeOf(wChargeT, f.el); castIdle = 0;
          if (!inp.strong) { wCharge = false; f.charge = 0; chNext = wChargeT >= t3 ? 2 : 1; begin('heavy', chNext === 2 ? 3 : 2, 11); chNext = 0; }
        } else {
          if (!inp.heavy && prev.heavy && clock - hDown < t2) heavyTap(false);      // tapped during a blow: still a token of the string
          else if (hTapQ > 0 && busyT <= 0) { if (clock - hTapQ < .35) heavyTap(false); hTapQ = 0; }
          else if (hTapQ < 0 && busyT <= 0) { if (clock + hTapQ < .35) strongTap(); hTapQ = 0; }
          if (!inp.strong && prev.strong && !(self && self.type === 'dodge')) strongTap();      // a person's heavy blow, tapped (or held through a blow and let go before it wound up)
          // Strike: each press is a token (held, it repeats at the pace of the blows, or of the ranged string's cooldown)
          if (inp.primary && (!prev.primary || (f.cds.primary <= 0 && busyT <= 0 && !mq.length && !flurry))) { const k = strikeTok(); if (k !== -3) begin('primary', 2, k); }      // -3: a Flurry press, played below
          // a person's light blow (Square / left mouse): the same tokens, but the weapon always swings, in reach or not; R2 is the shot, never a blow
          if (bowT < 0 && inp.light && (!prev.light || (busyT <= 0 && !mq.length && !flurry))) { const k = strikeTok(true); if (k !== -3) begin('primary', 2, k); }
          if (!bowP && inp.fire && !prev.fire) begin('primary', 2, SHOT);
          if (inp.kick && !prev.kick) { const k = kickTok(); if (k !== -4) begin('primary', 2, k); }
          if (inp.shape && !prev.shape) begin('shape');
          if (inp.move && !prev.move) begin('move');
          if (inp.special && !prev.special) begin('special');
          if (inp.ult && !prev.ult) begin('ult');
          if (inp.t1 && !prev.t1) begin('t1'); if (inp.t2 && !prev.t2) begin('t2'); if (inp.t3 && !prev.t3) begin('t3'); if (inp.t4 && !prev.t4) begin('t4');
          if (inp.grab && !prev.grab && f.cds.grab <= 0 && busyT <= 0 && !pending && grabT <= 0) { finTgt = f.canFin; grabT = .18; busyT = .42; f.cds.grab = .8; setAct('grab', .18); ctx.sfx && ctx.sfx.play('swing', .6); }
          while (mq.length && comboWindowLeft(clock, mq[0].t, .8) <= 0) mq.shift();      // pressed too long ago: dropped
          if (busyT <= 0 && !pending && mq.length) { const q = mq.shift(); popQ = true; chNext = q.ch || 0; begin(q.slot, q.pow, q.k); popQ = false; }
          else if (buffer && bufferT > 0 && busyT <= 0) { const s2 = buffer, k2 = bufK; buffer = ''; bufK = -1; begin(s2, bufPow, k2); }
          if (flurry > 0 && busyT <= 0 && !pending && !mq.length) {      // the Flurry plays its blows; when they are spent and the mash stopped (or is full): the rising finisher
            if (flPlayed < flurry) { flPlayed++; begin('primary', 2, FLURRY.k); }
            else if (flPlayed >= flMax() || clock - lastL > .45) { flurry = flPlayed = 0; cm.reset(); begin('primary', 2, 3); }
          }
        }
      }
      // emotes: the wheel opens while T is held (inp.emote), the pick is inp.emoteN; it plays on release (a tap plays the first)
      if (!inp.emote && prev.emote && inp.emoteN !== -2 && !pending && !charging && b.onGround) playEmote(inp.emoteN >= 0 ? inp.emoteN : 0);
    } else if (st.guard && !ok) st.guard = 0;
    if (grabT > 0 && (grabT -= dt) <= 0) {      // the reach lands: spells.js asks the victim (a finishable foe: the finisher instead, fin 1)
      const gr = sp('grab'), fe = finTgt && byId(finTgt); finTgt = '';
      if (gr && can()) { _o.dx = fwdX(); _o.dz = fwdZ(); if (finishable(fe) && Math.hypot(fe.b.x - b.x, fe.b.z - b.z) <= 3.2) { _o.v = fe.id; _o.fin = 1; gr(f, _o); _o.fin = 0; _o.v = ''; } else { _o.v = ''; grabId = gr(f, _o) || 0; } }
    }
    if (pending && !self) { pendT -= dt; if (pendT <= 0) release(); }
    if (chan) channelTick(dt);
    if (!pending && !chan && !charging && !wCharge && bowT < 0 && !self && !mantle && thrown <= 0 && !st.guard && grabT <= 0 && busyT <= -.12 && st.down <= 0 && !locked && st.fin <= 0 && !isEm(f.act) && f.act !== 'hurt' && f.act !== 'hurtHead') idle();
    if ((f.act === 'hurt' || f.act === 'hurtHead') && f.at > .32) idle();
    if (isEm(f.act) && (Math.hypot(inp.mx, inp.mz) > .3 || (inp.jump && !prev.jump) || (!emoteE.loop && f.at > fin(emoteE.dur, 4)))) idle();      // Dhyana loops until he moves

    // ---- flight: hold jump in the air (after the double jump, or while falling)
    if (!st.fly) {
      if (ok && !holding && st.root <= 0 && !b.onGround && inp.jump && (airJumps <= 0 || b.vy < 0) && f.focus > 4) { if ((flyHold += dt) >= .2) { st.fly = 1; flyHold = 0; jumpCut = true; flewAir = true; b.vy = Math.max(b.vy, 1);      // catch the fall: flight starts with a lift
        ctx.sfx && ctx.sfx.play('jump', .6); ctx.fx && ctx.fx.ring(b.x, b.y, b.z, EL[f.el].glow, 1.6, .3); } }
      else flyHold = 0;
    }

    // ---- movement
    const ml = Math.hypot(inp.mx, inp.mz);
    let wx = 0, wz = 0;
    if (ml > .05) { wx = -inp.mz * fwdX() - inp.mx * fwdZ(); wz = -inp.mz * fwdZ() + inp.mx * fwdX(); }
    const buff = (st.blaze > 0 ? 1.15 : 1) * (st.armor > 0 ? .85 : 1) * (st.veil > 0 ? 1.2 : 1) * (st.mantle > 0 ? 1.1 : 1) * (st.rage > 0 ? RAGE.speed : 1);
    const slow = Math.min(f.env.slow, st.chill > 0 ? .55 : 1, st.slow > 0 ? .55 : 1) * (charging || wCharge ? .55 : bowT >= 0 ? .6 : st.guard ? .45 : holding ? .45 : pending ? .8 : inp.aim ? .75 : 1) * buff;
    const e = f.env;
    let flyTop = Infinity;
    if (mantle) {                                          // up the face first, then over the lip
      const m = mantle, u = Math.min(1, (m.t += dt) / .45);
      if (u < .6) { const q = u / .6; b.y = m.y0 + (m.y1 - m.y0) * (1 - (1 - q) * (1 - q)); }
      else { const q = (u - .6) / .4; b.y = m.y1; b.x = m.x0 + (m.x1 - m.x0) * q; b.z = m.z0 + (m.z1 - m.z0) * q; }
      b.vx = b.vy = b.vz = 0;
      if (u >= 1) { mantle = null; mantleCd = .4; b.onGround = true; coyote = .1; airJumps = st.veil > 0 ? 2 : 1; idle(); }
    } else {
      if (self) {
        selfT -= dt;
        if (self.type === 'jet') { b.vx = sdx * self.speed; b.vy = sdy * self.speed; b.vz = sdz * self.speed; }
        else if (self.type === 'dive') { diveAir += dt; if (f.act === 'leap' && b.vy < 0) setAct('dive'); }      // ballistic: gravity does the rest
        else {
          if (self.steer) { const k = self.steer * 6 * dt; sdx += (fwdX() - sdx) * k; sdz += (fwdZ() - sdz) * k; const l = Math.hypot(sdx, sdz) || 1; sdx /= l; sdz /= l; }
          b.vx = sdx * self.speed; b.vz = sdz * self.speed; if ((self.type === 'dash' || self.type === 'dodge' || self.type === 'spin' || self.type === 'lunge' || self.type === 'shadow') && !b.onGround) b.vy = Math.max(b.vy, -2);
        }
        if (self && selfT <= 0) {
          const keep = self.type === 'jet' ? .3 : .35; b.vx *= keep; b.vz *= keep; if (self.type === 'jet') b.vy *= .35;
          if (self.type === 'dodge') dashedT = 0;
          self = null; if (!pending) idle();
        }
      } else if (frozenNow) { b.vx = appr(b.vx, 0, 30 * dt); b.vz = appr(b.vz, 0, 30 * dt); }
      else if (knockT > 0 || st.down > 0 || thrown > 0) { if (b.onGround) { b.vx = appr(b.vx, 0, 14 * dt); b.vz = appr(b.vz, 0, 14 * dt); } }
      else if (st.fly) {
        // along the look direction: look up and push forward to climb, look down to dive; jump climbs, guard descends
        const fl = flyOf(), cp = Math.cos(f.pitch), lx = Math.sin(f.yaw) * cp, ly = Math.sin(f.pitch), lz = Math.cos(f.yaw) * cp, fw = -inp.mz, sd = inp.mx;
        const s = fl.speed * Math.min(1, slow / buff * 1.05);
        let tvx = (lx * fw - fwdZ() * sd * .8) * s, tvz = (lz * fw + fwdX() * sd * .8) * s, tvy = ly * fw * s;
        if (inp.jump) tvy += fl.climb; if (inp.guard) tvy -= fl.climb * 1.2;
        tvy = clamp(tvy, -s * 1.3, fl.climb);
        const moving = ml > .1 || inp.jump || inp.guard;
        if (!moving) tvy = Math.sin(f.at * 2.4) * .35;      // hovering bobs a little
        let g = ctx.arena.groundAt ? ctx.arena.groundAt(b.x, b.z, b.y + .1) : -Infinity; if (!Number.isFinite(g)) g = lastGround;
        if (b.y > g + fl.ceiling - .6) tvy = Math.min(tvy, (g + fl.ceiling - b.y) * 2);
        flyTop = g + fl.ceiling;
        const B = ctx.arena.bounds;      // a leash: fliers turn back a little past the court's edge
        if (B) { if (b.x < B.x0 - 2) tvx = Math.max(tvx, s); else if (b.x > B.x1 + 2) tvx = Math.min(tvx, -s); if (b.z < B.z0 - 2) tvz = Math.max(tvz, s); else if (b.z > B.z1 + 2) tvz = Math.min(tvz, -s); }
        const k = 1 - Math.exp(-(moving ? 3.2 : 2.4) * dt);      // smooth: a flier eases into speed and out of it
        b.vx += (tvx - b.vx) * k; b.vy += (tvy - b.vy) * k; b.vz += (tvz - b.vz) * k;
        f.focus -= (moving ? fl.drain : fl.hoverDrain) * dt; if (f.focus <= 0) { f.focus = 0; endFly(); }
        if (f.act === 'fly' || f.act === 'hover' || f.act === 'idle') idle();
      } else {
        const spd = ctx.frozen || st.stun > 0 || st.root > 0 || locked ? 0 : RUN * slow, k = (b.onGround ? 62 : 20) * dt * (inHaz(ctx.arena.ice) ? .35 : 1);      // ice: a third of the grip
        let tvx = wx * spd, tvz = wz * spd;
        if (stepT > 0 && !(st.root > 0) && !foe(1.1, .3)) { tvx += fwdX() * 3; tvz += fwdZ() * 3; }      // each blow steps in a little so the string stays connected (not while rooted, not into a foe already at arm's length: he would slide round us)
        b.vx = appr(b.vx, tvx, k); b.vz = appr(b.vz, tvz, k);
        if (ok && !holding && st.root <= 0 && inp.jump && !prev.jump) {
          if (launchT > 0) {      // after the Launcher: up after the foe (he flies at its ky), the blow's recovery cut short
            const M = ELS.MELEE[8]; b.vy = fin(M && M.ky, 13) * 1.04; b.onGround = false; coyote = 0; jumpCut = true; launchT = 0; busyT = Math.min(busyT, 0); pending = null; mq.length = 0;
            cm.reset(); setAct('leap'); ctx.sfx && ctx.sfx.play('jump');
          } else if (coyote > 0) { b.vy = JUMP; coyote = 0; jumpCut = false; ctx.sfx && ctx.sfx.play('jump'); ctx.fx && ctx.fx.dust(b.x, b.y, b.z, 5); }
          else if (airJumps > 0) { airJumps--; b.vy = JUMP * .92; jumpCut = true; ctx.sfx && ctx.sfx.play('jump'); ctx.fx && ctx.fx.ring(b.x, b.y, b.z, EL[f.el].glow, 1.4, .25); ctx.fx && ctx.fx.sparks(b.x, b.y + .2, b.z, 14, EL[f.el].glow, 4); }
        }
        if (!inp.jump && b.vy > 3 && !jumpCut) { b.vy *= .55; jumpCut = true; }
      }
      // zones push and lift (written by spells.js last frame)
      if (e.ax || e.ay || e.az) { const pk = st.armor > 0 ? .3 : 1; b.vx += e.ax * dt * pk; b.vy += e.ay * dt * pk; b.vz += e.az * dt * pk; if (e.ay > 0) b.onGround = false; }
      const wasG = b.onGround, vy0 = b.vy;
      if ((self && self.type === 'jet') || (st.fly && knockT <= 0)) b.vy += GRAVITY * dt;      // a knocked flier drops a little      // no gravity while the jet burns or he flies (moveBody subtracts it again)
      moveBody(b, ctx.arena.colliders, dt);
      if (st.fly && b.y > flyTop) { b.y = flyTop; if (b.vy > 0) b.vy = 0; }      // the ceiling is hard
      if (st.fly && ctx.arena.bounds) { const B = ctx.arena.bounds; b.x = clamp(b.x, B.x0 - 6, B.x1 + 6); b.z = clamp(b.z, B.z0 - 6, B.z1 + 6); }      // and so is the leash, 6 m out
      if (b.onGround) {
        coyote = .1; airJumps = st.veil > 0 ? 2 : 1; lastGround = b.y; flewAir = false;
        if (!wasG && vy0 < -9) { ctx.fx && ctx.fx.dust(b.x, b.y, b.z, 7); ctx.sfx && ctx.sfx.play('land', .7); }
        if (st.fly) endFly();
        if (self && self.type === 'dive' && diveAir > .1) land();
      }
      if (thrown > 0) {
        thrownAir += dt;
        if ((b.onGround && thrownAir > .05) || thrownAir > 4) { st.down = thrown + .9; getupT = .9; thrown = 0; knockT = 0; setAct('down'); ctx.fx && ctx.fx.dust(b.x, b.y, b.z, 10); ctx.sfx && ctx.sfx.play('land'); }
      }
      if (!b.onGround && b.wall && ok && !st.fly && mantleCd <= 0 && ml > .3 && b.vy < 7) tryMantle(wx, wz, ml);
    }
    // do not stand inside another fighter (a held victim is placed by its own client; Shadow Walk passes through)
    const shadow = !!(self && self.type === 'shadow');
    for (const o of ctx.fighters) {
      if (o === f || !o.alive || o.id === heldId || (o.status && o.status.held > 0) || shadow || (o.el === 'shade' && o.act === 'blink' && o.status && o.status.inv > 0)) continue;
      const ox = b.x - o.b.x, oz = b.z - o.b.z, d = Math.hypot(ox, oz), min = b.r + o.b.r;
      if (d < min && Math.abs(o.b.y - b.y) < 1.7) { if (d < .02) { b.x += Math.cos(f.num * 1.7) * .1; b.z += Math.sin(f.num * 1.7) * .1; } else { const k = (min - d) * .5 / d; b.x += ox * k; b.z += oz * k; } }
    }
    // focus (none back while flying) and the fall into the clouds
    if (!st.fly && !flewAir && bowT < 0) f.focus = Math.min(100, f.focus + Math.max(practice ? PRACTICE.focus : 0, (castIdle > 1.5 ? 26 : 14) * (e.water && f.el === 'water' ? 1.5 : 1) * (st.rage > 0 ? RAGE.focus : 1)) * dt);
    if (b.y < ctx.arena.killY) ko(lastByT < 6 ? lastBy : null);
    // lava (ROUND3.md section 4): standing or wading in it burns, 6 per second in all (4 from the lava, 2 from the burn it keeps lit); flying over it is safe
    if (f.alive && inHaz(ctx.arena.lava, true)) { st.burn = Math.max(st.burn, 1); if ((lavaT += dt) >= .25) { lavaT -= .25; f.hurt(1, 0, 0, 0, { el: 'fire', kind: 'dot', status: { burn: 1.5 } }); } } else lavaT = 0;
    for (const k in prev) prev[k] = inp[k];
  };
  f.gainUlt = (v) => { f.ult = Math.min(100, f.ult + fin(v) * (st.rage > 0 ? RAGE.ult : 1)); };
  return f;
}
