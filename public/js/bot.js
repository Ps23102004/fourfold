// Visibility-limited arena AI. The bot only writes the same input record a human controller uses.
// All scratch state is captured once in createBot; update() allocates no objects or arrays.
import { COMBOS, EL, FIN_HP, MELEE, MELEE_EL, shotStats } from './elements.js';
import { reachOf, validWeapon, SWING_ACTS } from './weapons.js';      // a bot reads its weapon's reach like the controller does (ROUND8)
import { GRAVITY, raycast } from './physics.js';
import { ballistic } from './spells.js';

// The four levels (Easy, Normal, Hard, Master), tuned against the stand-in for a person (tools/sim.mjs createHumanProxy) in
// 1v1: it should win about 70% against Easy, about half against Normal, a quarter against Hard and almost never against Master
// (tools/test-bots.mjs section o). Every level plays by the same rules and numbers; only how fast and how well it plays differs.
// Normal was a practised player (0.25 s, 4 degrees, 55% advanced moves) and Hard was no better than it (51% bot v bot): Easy
// and Normal now think and aim like people still learning, Hard reads most blows as they wind up (as Master does, a little later).
const REACTION = [0.55, 0.3, 0.12, 0.05];      // seconds between decisions (and the lag before it sees what changed); was .45, .25 for 0, 1
const AIM_ERROR = [12, 6, 1.2, 0.3];      // degrees of wandering aim on shots (melee is aimed exactly); was 9, 4
const LEAD = [0.2, 0.55, 1, 1];      // share of the foe's motion it leads a shot by; was .25, .68
const ADVANCED = [0.14, 0.45, 0.9, 0.97];      // how often it picks a technique, special, grab or charged Heavy when one fits; was .18, .55
const NOTICE = [0.3, 0.6, 0.96, 1];      // the chance it notices a shot coming at it in time to dodge or guard; was .38, .72
const GANG_COST = [0, 6, 18, 32, 46];      // metres added to a foe already taken by 0, 1, 2, 3, 4+ other fighters
const REFLEX_SEE = [0, 0, 0.12, 0.06];      // how long a foe's blow must be under way before it is read (a quick human reads a windup in about 0.06 s)
const READ = [0, 0, 0.6, 1];      // the share of blows it reads at all: Master every one, Hard three in five (it misses some, as people do)
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const CLIFF_DX = [1, .70710678, 0, -.70710678, -1, -.70710678, 0, .70710678];
const CLIFF_DZ = [0, .70710678, 1, .70710678, 0, -.70710678, -1, -.70710678];
const HAZARD = { burn: 1, dust: 1, mud: 1, stormcloud: 1, grasp: 1, shroud: 1, twister: 1 };
const GROUND_ATTACK = { ring: 1, cone: 1, wave: 1 };
const MASTER_HAZARD = { cyclone: 1, firetornado: 1, tempest: 1, shock: 1, steam: 1 };      // a Master also walks out of these (they pull or tick)
const COMBO = Object.create(null);
for (let i = 0; i < COMBOS.length; i++) COMBO[COMBOS[i].id] = COMBOS[i];

const STRIKE_ACT = Object.create(null);      // acts of a blow in progress: a new string waits for it
for (let i = 0; i < MELEE.length; i++) STRIKE_ACT[MELEE[i].act] = 1;
for (const el in EL) if (EL[el].combo && EL[el].combo.sig) STRIKE_ACT[EL[el].combo.sig.act] = 1;
for (const a of SWING_ACTS) STRIKE_ACT[a] = 1;      // the weapon swings (fighter.js w_*) are blows too: a bot recognises a foe's swing and does not start a string over its own

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// ---- a coarse walk map per arena (round 4: 2.3x courts with walls, moats and terraces that straight lines and the spawn ring
// cannot get round). Cells of 1.5 m hold the top ground height; a link joins two neighbours when the step up is at most 1.2 m
// (a jump and the mantle), the drop at most 4 m, and nothing stands between them at chest height. Built once per arena on first
// need (about 4k ground probes and 30k short rays), shared by every bot; destructible props count as obstacles.
// the kick that ends a string of n light blows (ROUND8 section 2): Sweep after 1, Roundhouse after 2, Axe Kick after 3 (found once, not per frame)
const KICK_END = [null, 'LK', 'LLK', 'LLLK'].map((seq) => (seq ? COMBOS.find((c) => c.ctx === 'ground' && c.seq === seq) || null : null));
const NAV = new WeakMap(), NAV_DX = [1, 1, 0, -1, -1, -1, 0, 1], NAV_DZ = [0, 1, 1, 1, 0, -1, -1, -1], NAV_CS = 1.5;
const navRay = { dist: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, c: null };
export function navFor(arena) {      // exported for tools/sim.mjs: the stand-in for a person walks round walls on the same map
  let N = NAV.get(arena); if (N) return N;
  const B = arena.bounds || { x0: -48, x1: 48, z0: -48, z1: 48 }, nx = Math.max(1, Math.ceil((B.x1 - B.x0) / NAV_CS)), nz = Math.max(1, Math.ceil((B.z1 - B.z0) / NAV_CS));
  const h = new Float32Array(nx * nz), link = new Uint8Array(nx * nz), C = arena.colliders, lava = Array.isArray(arena.lava) ? arena.lava : null;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = B.x0 + (i + .5) * NAV_CS, z = B.z0 + (j + .5) * NAV_CS, g = arena.groundAt ? arena.groundAt(x, z, 80) : NaN;
    let ok = Number.isFinite(g) && g > arena.killY + 1;
    if (ok && lava) for (const r of lava) if (r && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && g < (r.y || 0) + .35) { ok = false; break; }
    h[j * nx + i] = ok ? g : NaN;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, hc = h[c]; if (hc !== hc) continue;
    for (let d = 0; d < 8; d++) {
      const i2 = i + NAV_DX[d], j2 = j + NAV_DZ[d]; if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= nz) continue;
      const hn = h[j2 * nx + i2]; if (hn !== hn || hn - hc > 1.2 || hc - hn > 4) continue;
      const l = d & 1 ? NAV_CS * Math.SQRT2 : NAV_CS, ux = NAV_DX[d] * NAV_CS / l, uz = NAV_DZ[d] * NAV_CS / l;
      if (raycast(C, B.x0 + (i + .5) * NAV_CS - ux * .3, Math.max(hc, hn) + 1.3, B.z0 + (j + .5) * NAV_CS - uz * .3, ux, 0, uz, l + .6, null, navRay)) continue;
      link[c] |= 1 << d;
    }
  }
  N = { x0: B.x0, z0: B.z0, nx, nz, h, link };
  NAV.set(arena, N);
  return N;
}

export function createBot(ctx, f, skill) {
  skill = clamp(skill | 0, 0, 3);
  const master = skill === 3;
  const inp = f.input;
  const reaction = REACTION[skill], error = AIM_ERROR[skill] * DEG;
  const primaryStats = shotStats(f.el, 'primary', 1, 0);
  const heavyStats = shotStats(f.el, 'heavy', 3, 0);
  const ray = { dist: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, c: null };
  const edgeOk = new Uint8Array(8);
  let navDist = null, navQ = null;
  const ray2 = { dist: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, c: null };
  const bal = { vx: 0, vy: 0, vz: 0, T: 0 };

  let target = null, lockT = 0, unseenT = 0, decideT = 0;
  let ox = 0, oy = 0, oz = 0, ovx = 0, ovy = 0, ovz = 0;
  let strafe = Math.random() < .5 ? -1 : 1, strafeT = .65 + Math.random() * 1.1;
  let wanderT = 0, errYaw = 0, errPitch = 0, errYawGoal = 0, errPitchGoal = 0;
  let desiredX = 0, desiredZ = 0, aimX = 0, aimY = 0, aimZ = 0;
  let hasLos = false, distance = 99, closing = 0;
  let charging = false, chargeT = 0, primaryPlan = false;
  let palmPending = false, palmNext = true, palmWait = 0, palmPulse = 0, lungeT = 0;
  let meleeT = 0, retreatT = 0, prevAct = '', prevBlow = 0;
  // the blow's own table act (jabL, jabR, upper...): an armed fighter's blows play weapon swings (w_*, fighter.js), the blow index is what the controller kept in f.blowK
  const tabAct = () => (typeof f.act === 'string' && f.act.startsWith('w_') && MELEE[f.blowK] ? MELEE[f.blowK].act : f.act);
  let healStayT = 0, healX = 0, healZ = 0;
  let guardT = 0, evadeT = 0, evadeX = 0, evadeZ = 0;
  let dashPulseT = 0, jumpPulseT = 0;
  let underFire = false, incomingT = 99, incomingX = 0, incomingZ = 0, lavaDanger = false;
  let dangerJump = false, hazardX = 0, hazardZ = 0, hazardOn = false;
  let nearEdge = false, inwardX = 0, inwardZ = 0, iceOn = false;
  let assist = null, feedZone = null, specialAim = 0;
  let shapeStyle = 0; // earth: 1 pillar, 2 wall/launch
  let lastShape = 9, lastMove = 9, lastSpecial = 9, lastGrab = 9, grabPlanT = 0;
  let lastT1 = 13, lastT2 = 9, lastT3 = 10, lastT4 = 16, lastTechnique = 9;
  let edgeAimX = 0, edgeAimZ = 0, aimMode = 0;
  const moveSelf = EL[f.el].move && EL[f.el].move.self;
  const moveRun = f.el === 'storm' ? 12 : f.el === 'shade' ? 10 : moveSelf ? moveSelf.speed * moveSelf.dur + 1.5 : 12;      // how far the move carries: all of it must be ground, whatever the foe's distance
  let lungeDash = false;      // set when the dash this frame is the lunge: it must point at the foe
  let moveLockT = 0, moveLockYaw = 0;      // a steering move (Wave Ride, Rock Slide) bends toward the look yaw: keep it fixed so a target swap cannot swing the ride off a cliff
  const moveSteer = EL[f.el].move && EL[f.el].move.self && EL[f.el].move.self.steer > 0 ? EL[f.el].move.self.dur : 0;
  let flightKind = 0, flightPhase = 0, flightPhaseT = 0, flightT = 0, flightCooldown = 0;
  let flightGoalX = 0, flightGoalY = 0, flightGoalZ = 0, lastHp = f.hp;
  let channelT = 0, channelTarget = null, nearbyFoes = 0, focusedFoes = 0;
  const focus = ctx.botFocus || (ctx.botFocus = new WeakMap());      // fighter -> the foe its bot is on (shared by every bot of this game)
  let arenaCenterX = 0, arenaCenterZ = 0, arenaBaseY = 0;
  let s0Held = false;
  let motionSampleT = 0, motionX = 0, motionZ = 0, motionReady = false, stallT = 0, unstickT = 0, unstickX = 0, unstickZ = 0;
  let quietT = 0, pushT = 0, stallRepeat = false;      // quietT: seconds with a living foe and neither stick nor button (the watchdog's clock); pushT: grounded seconds of stick input in the current motion sample
  let routeOn = false, routeX = 0, routeZ = 0, routeStall = false, routeT = 0, blindT = 0, edgeAge = 9, edgeX = 1e9, edgeZ = 1e9;      // blindT: seconds the target has been out of sight (a long wall between us: go round by waypoints)
  let routeSampleT = 0, routeSampleX = f.b.x, routeSampleZ = f.b.z;
  let blockT = 0, blockSide = strafe;
  let comboRow = null, comboTarget = null, comboN = 0, comboI = 0, comboPhase = 0, comboWait = 0, comboCooldown = 0;
  let followStage = 0, followT = 0, ramPhase = 0, ramT = 0;
  const comboQueue = new Array(16).fill('');
  const breakerAt = new Float64Array(6); breakerAt.fill(-99);
  let finTarget = null, finTryT = 0, finGrabT = 0;
  let emoteT = 8 + Math.random() * 12, emotePulse = 0, emotePick = 0;
  let weakPropShot = false, coverProp = null, toppleDanger = false, propHitDanger = false, propClock = 0;
  let propArena = null, propList = null, propLen = -1, propMap = new Map(), propHp = new Float64Array(0);
  const fallSeen = new Map();
  // health lotus (docs/ROUND7-MODES.md): a hurt bot with no foe close walks to the nearest ready lotus; the same rules as a person
  // (the pickup is the controller's, the walk is ordinary input). Easy never; Normal below 40 hp; Hard and Master below 60.
  const LOTUS_BELOW = [0, 40, 60, 60];
  let lotusOn = false, lotusX = 0, lotusZ = 0, lotusSince = 0, lotusPause = 0, lotusRouteT = 0, lotusRoute = false, lotusWX = 0, lotusWZ = 0;
  const reserve = skill >= 2 ? 20 : skill === 1 ? 10 : 0;
  const bounds = ctx.arena.bounds;
  const arenaScale = bounds ? Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0) / 60 : 1;
  const spawns = ctx.arena.spawns;
  if (spawns && spawns.length) {
    for (let i = 0; i < spawns.length; i++) { arenaCenterX += spawns[i].x; arenaCenterZ += spawns[i].z; arenaBaseY += spawns[i].y || 0; }
    arenaCenterX /= spawns.length; arenaCenterZ /= spawns.length; arenaBaseY /= spawns.length;
  } else if (ctx.arena.bounds) {
    arenaCenterX = (ctx.arena.bounds.x0 + ctx.arena.bounds.x1) * .5;
    arenaCenterZ = (ctx.arena.bounds.z0 + ctx.arena.bounds.z1) * .5;
  }

  function resetButtons() {
    inp.jump = false; inp.dash = false; inp.primary = false; inp.heavy = false; inp.kick = false;
    inp.shape = false; inp.move = false; inp.special = false; inp.ult = false;
    inp.t1 = false; inp.t2 = false; inp.t3 = false; inp.t4 = false; inp.grab = false;
    inp.guard = false; inp.rage = false; inp.emote = false; inp.emoteN = -1;
  }

  function friendly(q) {
    return q !== f && q.team === f.team;
  }

  function enemy(q) {
    return q !== f && q.alive !== false && !friendly(q);
  }

  function finishable(q) {
    const s = q && q.status;
    return !!(q && enemy(q) && q.hp <= FIN_HP && s && s.inv <= 0 && s.fin <= 0 && s.finv <= 0
      && (!ctx.match || !ctx.match.state || !ctx.match.state.settings || ctx.match.state.settings.finishers !== false));
  }

  function refreshProps() {
    const arena = ctx.arena, list = arena.destruct && Array.isArray(arena.destruct.list) ? arena.destruct.list
      : Array.isArray(arena.breakables) ? arena.breakables : null;
    if (arena === propArena && list === propList && (list ? list.length : 0) === propLen) return;
    propArena = arena; propList = list; propLen = list ? list.length : 0; propMap = new Map(); propHp = new Float64Array(propLen); fallSeen.clear();
    for (let i = 0; i < propLen; i++) {
      const p = list[i]; propHp[i] = Number.isFinite(p.hp) ? p.hp : 0;
      const C = Array.isArray(p.cols) ? p.cols : null;
      if (C) for (let j = 0; j < C.length; j++) propMap.set(C[j], p);
    }
  }

  function targetSight() {
    weakPropShot = false; coverProp = null;
    if (!target) return false;
    const sx = f.b.x, sy = f.b.y + 1.45, sz = f.b.z, tx = target.b.x, ty = target.b.y + 1, tz = target.b.z;
    const dx = tx - sx, dy = ty - sy, dz = tz - sz, d = Math.hypot(dx, dy, dz);
    if (d < .2) return true;
    const ux = dx / d, uy = dy / d, uz = dz / d, h = raycast(ctx.arena.colliders, sx, sy, sz, ux, uy, uz, d, null, ray);
    if (!h || h.dist >= d - .48) return true;
    const p = propMap.get(h.c);
    if (!p || p.broken) return false;
    coverProp = p;
    if (!(p.hp < 30)) return false;
    const back = raycast(ctx.arena.colliders, tx, ty, tz, -ux, -uy, -uz, d, null, ray2);
    weakPropShot = !!(back && propMap.get(back.c) === p);      // both ends see the same weak prop: there is no wall behind it
    return weakPropShot;
  }

  function edgeSafe(x, z, y) {
    if (!safeGround(x, z, y + 2)) return false;
    for (let i = 0; i < 8; i++) if (!safeGround(x + CLIFF_DX[i] * 3, z + CLIFF_DZ[i] * 3, y + 3)) return false;
    return true;
  }

  function visiblePoint(x, y, z) {
    const sx = f.b.x, sy = f.b.y + 1.45, sz = f.b.z;
    const dx = x - sx, dy = y - sy, dz = z - sz, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < .2) return true;
    const h = raycast(ctx.arena.colliders, sx, sy, sz, dx / d, dy / d, dz / d, d, null, ray);
    return !h || h.dist >= d - .48;
  }

  function lavaAt(x, z, ground) {
    const L = ctx.arena.lava;
    if (!Array.isArray(L)) return false;
    for (let i = 0; i < L.length; i++) {
      const h = L[i];
      if (h && x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1 && ground < h.y + .35) return true;      // a bridge above the river is ground, not lava
    }
    return false;
  }

  function iceAt(x, z, ground) {
    const L = ctx.arena.ice;
    if (!Array.isArray(L)) return false;
    for (let i = 0; i < L.length; i++) {
      const h = L[i];
      if (h && x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1 && ground > h.y - .45 && ground < h.y + .45) return true;
    }
    return false;
  }

  function safeGround(x, z, fromY) {
    const B = ctx.arena.bounds;
    if (B && (x < B.x0 + .35 || x > B.x1 - .35 || z < B.z0 + .35 || z > B.z1 - .35)) return false;
    const g = ctx.arena.groundAt(x, z, fromY);
    return Number.isFinite(g) && g > ctx.arena.killY + 1 && !lavaAt(x, z, g);
  }

  function groundExists(x, z, fromY) {      // edge throws seek the void, never a lava patch that safeGround also rejects
    const B = ctx.arena.bounds;
    if (B && (x < B.x0 + .35 || x > B.x1 - .35 || z < B.z0 + .35 || z > B.z1 - .35)) return false;
    const g = ctx.arena.groundAt(x, z, fromY);
    return Number.isFinite(g) && g > ctx.arena.killY + 1;
  }

  function scanEdges() {
    inwardX = 0; inwardZ = 0; nearEdge = false;
    const y = f.b.y + 1.05, here = ctx.arena.groundAt(f.b.x, f.b.z, f.b.y + 1.2);
    iceOn = Number.isFinite(here) && iceAt(f.b.x, f.b.z, here);
    const near = iceOn ? 1.5 : 1, far = iceOn ? 3.8 : 2.5;
    for (let i = 0; i < 8; i++) {
      const dx = CLIFF_DX[i], dz = CLIFF_DZ[i];
      edgeOk[i] = 1;
      if (!safeGround(f.b.x + dx * near, f.b.z + dz * near, y) || !safeGround(f.b.x + dx * far, f.b.z + dz * far, y + 1)) {
        inwardX -= dx; inwardZ -= dz; nearEdge = true; edgeOk[i] = 0;
      }
    }
    if (nearEdge) {
      let l = Math.hypot(inwardX, inwardZ);
      if (l < .1) {
        const tx = target ? target.b.x - f.b.x : arenaCenterX - f.b.x, tz = target ? target.b.z - f.b.z : arenaCenterZ - f.b.z, tl = Math.hypot(tx, tz) || 1;
        let best = -2; inwardX = inwardZ = 0;
        for (let i = 0; i < 8; i++) {
          const dx = CLIFF_DX[i], dz = CLIFF_DZ[i];
          if (!safeGround(f.b.x + dx * near, f.b.z + dz * near, y) || !safeGround(f.b.x + dx * far, f.b.z + dz * far, y + 1)) continue;
          const score = (dx * tx + dz * tz) / tl; if (score > best) { best = score; inwardX = dx; inwardZ = dz; }
        }
        if (best < -1) { inwardX = arenaCenterX - f.b.x; inwardZ = arenaCenterZ - f.b.z; }      // over the void: back toward the court
        l = Math.hypot(inwardX, inwardZ) || 1;      // surrounded platform: take its safe lane toward the foe, never the unsafe geometric centre
      }
      inwardX /= l; inwardZ /= l;
      // round 4: the bigger courts put walls right at the drops. Inward into a wall pins the bot there for good, so take the
      // open safe direction nearest to inward instead (one knee-height ray per direction, only while this happens)
      const C = ctx.arena.colliders;
      if (raycast(C, f.b.x, f.b.y + .6, f.b.z, inwardX, 0, inwardZ, 1.2, null, ray)) {
        let best = -2, bx = 0, bz = 0;
        for (let i = 0; i < 8; i++) {
          if (!edgeOk[i]) continue;
          const dx = CLIFF_DX[i], dz = CLIFF_DZ[i], score = dx * inwardX + dz * inwardZ;
          if (score > best && !raycast(C, f.b.x, f.b.y + .6, f.b.z, dx, 0, dz, 1.2, null, ray)) { best = score; bx = dx; bz = dz; }
        }
        if (best > -2) { inwardX = bx; inwardZ = bz; }
      }
    }
  }

  function safeTravel(dx, dz, dist) {
    const l = Math.hypot(dx, dz);
    if (l < .1) return false;
    dx /= l; dz /= l;
    if (!safeGround(f.b.x + dx * 1.2, f.b.z + dz * 1.2, f.b.y + 1.2)
        || !safeGround(f.b.x + dx * dist, f.b.z + dz * dist, f.b.y + 3)) return false;
    return !iceOn || safeGround(f.b.x + dx * (dist + 2), f.b.z + dz * (dist + 2), f.b.y + 4);      // low grip needs braking room
  }

  function openTravel(dx, dz, dist) {
    const l = Math.hypot(dx, dz);
    if (l < .1) return false;
    dx /= l; dz /= l;
    for (let d = 1.5; d <= dist; d += 1.5) {
      if (!safeGround(f.b.x + dx * d, f.b.z + dz * d, f.b.y + 4)) return false;
    }
    return safeGround(f.b.x + dx * dist, f.b.z + dz * dist, f.b.y + 4);
  }

  function clearWay(dx, dz, dist) {      // ground under the whole way and no box in it at knee or chest height
    const l = Math.hypot(dx, dz);
    if (l < .1 || !safeTravel(dx, dz, dist) || !openTravel(dx, dz, dist)) return false;
    dx /= l; dz /= l;
    const C = ctx.arena.colliders;
    return !raycast(C, f.b.x, f.b.y + .6, f.b.z, dx, 0, dz, dist, null, ray) && !raycast(C, f.b.x, f.b.y + 1.3, f.b.z, dx, 0, dz, dist, null, ray);
  }

  function routeClear(dx, dz, dist, wy) {      // a long lane for waypoint routing: ground every 2 m (the new courts have moats a
    const l = Math.hypot(dx, dz); if (l < .1) return false; dx /= l; dz /= l;      // 3-sample probe walked straight into) and no wall at chest height
    const top = Math.max(f.b.y, wy) + 4;
    for (let d = 2; d < dist; d += 2) if (!safeGround(f.b.x + dx * d, f.b.z + dz * d, top)) return false;
    if (!safeGround(f.b.x + dx * dist, f.b.z + dz * dist, top)) return false;
    return !raycast(ctx.arena.colliders, f.b.x, f.b.y + 1.4, f.b.z, dx, 0, dz, dist, null, ray);      // knee height is left to the mantle: steps and ramps
  }

  // routing: a distance field from the target's cell over the walk map (breadth-first, reverse links), then the cell three
  // steps down the field from mine is the next point to walk to. Fixed arrays per bot; one field every half second at most.
  function navCell(N, x, z) {
    const i = clamp(Math.floor((x - N.x0) / NAV_CS), 0, N.nx - 1), j = clamp(Math.floor((z - N.z0) / NAV_CS), 0, N.nz - 1);
    return j * N.nx + i;
  }

  // the walk-map search behind selectRoute (and the lotus walk): the next waypoint (wayX, wayZ) from here toward (gx, gz), or false
  let wayX = 0, wayZ = 0;
  function bfsRoute(gx, gz) {
    const N = navFor(ctx.arena), n = N.nx * N.nz;
    if (!navDist || navDist.length !== n) { navDist = new Int16Array(n); navQ = new Int32Array(n); }      // once per arena size
    navDist.fill(-1);
    let head = 0, tail = 0, goal = navCell(N, gx, gz);
    if (N.h[goal] !== N.h[goal]) {      // the foe is airborne over a gap or on a prop: start from the nearest walkable cell around him
      let best = -1, bd = 1e9; const gi = goal % N.nx, gj = (goal / N.nx) | 0;
      for (let j = Math.max(0, gj - 3); j <= Math.min(N.nz - 1, gj + 3); j++) for (let i = Math.max(0, gi - 3); i <= Math.min(N.nx - 1, gi + 3); i++) {
        const c = j * N.nx + i; if (N.h[c] === N.h[c] && (i - gi) * (i - gi) + (j - gj) * (j - gj) < bd) { bd = (i - gi) * (i - gi) + (j - gj) * (j - gj); best = c; }
      }
      if (best < 0) return false;
      goal = best;
    }
    navDist[goal] = 0; navQ[tail++] = goal;
    const me = navCell(N, f.b.x, f.b.z);
    while (head < tail) {
      const c = navQ[head++]; if (c === me) break;
      const i = c % N.nx, j = (c / N.nx) | 0;
      for (let k = 0; k < 8; k++) {
        const i2 = i + NAV_DX[k], j2 = j + NAV_DZ[k]; if (i2 < 0 || j2 < 0 || i2 >= N.nx || j2 >= N.nz) continue;
        const nb = j2 * N.nx + i2; if (navDist[nb] >= 0 || !(N.link[nb] & (1 << ((k + 4) & 7)))) continue;      // can the neighbour step to c?
        navDist[nb] = navDist[c] + 1; navQ[tail++] = nb;
      }
    }
    if (navDist[me] <= 0) return false;      // no walk from here (or already there): the old behaviour
    let c = me;
    for (let step = 0; step < 3; step++) {      // three cells (4.5 m) down the field
      const i = c % N.nx, j = (c / N.nx) | 0; let nextC = -1;
      for (let k = 0; k < 8; k++) {
        if (!(N.link[c] & (1 << k))) continue;
        const nb = (j + NAV_DZ[k]) * N.nx + i + NAV_DX[k];
        if (navDist[nb] >= 0 && navDist[nb] < navDist[c] && (nextC < 0 || navDist[nb] < navDist[nextC])) nextC = nb;
      }
      if (nextC < 0) break;
      c = nextC;
    }
    if (c === me) return false;
    wayX = N.x0 + (c % N.nx + .5) * NAV_CS; wayZ = N.z0 + (((c / N.nx) | 0) + .5) * NAV_CS;
    return true;
  }

  function selectRoute() {
    if (!target) { routeOn = false; return; }
    const dx = target.b.x - f.b.x, dz = target.b.z - f.b.z, d = Math.hypot(dx, dz);
    if (d < 2.5 || (hasLos && d <= 22) || (d <= 25 && !routeStall && blindT < 2.5) || routeClear(dx, dz, d, target.b.y)) { routeOn = false; routeStall = false; return; }      // near or in sight: the old spacing logic; the walk map is for far foes and blocked walks
    routeStall = false;
    routeOn = bfsRoute(target.b.x, target.b.z);
    if (routeOn) { routeX = wayX; routeZ = wayZ; }
  }

  function countFoes(x, z, r) {
    let n = 0; const F = ctx.fighters, rr = r * r;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q)) continue;
      const dx = q.b.x - x, dz = q.b.z - z;
      if (dx * dx + dz * dz <= rr) n++;
    }
    return n;
  }

  function countLane(dx, dz, length, halfWidth) {
    let n = 0; const l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, F = ctx.fighters;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q)) continue;
      const rx = q.b.x - f.b.x, rz = q.b.z - f.b.z, along = rx * ux + rz * uz, side = Math.abs(rx * uz - rz * ux);
      if (along > 0 && along <= length && side <= halfWidth && visiblePoint(q.b.x, q.b.y + 1, q.b.z)) n++;
    }
    return n;
  }

  function targetInCover() {
    if (!target) return false;
    const C = ctx.spells.constructs;
    for (let i = 0; i < C.length; i++) {
      const c = C[i]; if (c.dead || c.owner !== target.id) continue;
      if (Math.abs(c.x - target.b.x) < 4 && Math.abs(c.z - target.b.z) < 4) return true;
    }
    const Z = ctx.spells.zones;
    for (let i = 0; i < Z.length; i++) {
      const z = Z[i]; if (z.owner !== target.id || z.kind !== 'shroud') continue;
      if (Math.hypot(z.x - target.b.x, z.z - target.b.z) < z.r + .5) return true;
    }
    return false;
  }

  // Spreading out (round 6: with five bots every one picked the nearest or weakest foe and kept him while he stayed in sight).
  // Each bot publishes its foe in ctx.botFocus; a foe already taken by other fighters costs more the more there are, a bot that
  // is the third (or later) on one foe looks again, its own foe is kept unless another is clearly better, and each bot has a
  // small fixed liking per foe so equal choices differ. (Measured and dropped: re-choosing every 2.5 s, and a bonus for whoever
  // hit me in the last 3 s: both drew more bots onto the stand-in for a person, who walks in and hits whoever is nearest. Also
  // measured and dropped at the level retune: a 1.35-1.6x crowd cost and a lower keep limit for Easy and Normal bots; over 120
  // matches the person's damage share was 0.86-1.04x fair with or without them.)
  // Fighters that are not bots (people) count as "on" a foe when they face him from close by: the same fighter records a bot
  // reads, no one is preferred for being a person.
  // With a single foe (a duel) none of this changes the choice.
  function pressureOn(q) {
    const F = ctx.fighters; let n = 0;
    for (let j = 0; j < F.length; j++) {
      const o = F[j]; if (o === f || o === q || o.alive === false || o.team === q.team) continue;
      const t = focus.get(o);
      if (t !== undefined) { if (t === q) n++; continue; }
      const dx = q.b.x - o.b.x, dz = q.b.z - o.b.z, d = Math.hypot(dx, dz);
      if (d <= 20 && d > .1 && (dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw)) / d > .94) n++;
    }
    return n;
  }

  function chooseTarget() {
    if (target && enemy(target)) {
      const vis = visiblePoint(target.b.x, target.b.y + 1, target.b.z);
      if (vis) unseenT = 0; else unseenT += reaction;
      if (lockT < 1.5 || (unseenT < .7 && pressureOn(target) < 2)) return;      // a foe in sight is kept, unless two others are on him too
    }
    let best = null, bestScore = 1e9, hidden = null, hiddenScore = 1e9;
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q)) continue;
      const dx = q.b.x - f.b.x, dz = q.b.z - f.b.z, d = Math.hypot(dx, dz);
      let score = d + q.hp * .035;
      const others = pressureOn(q);
      score += GANG_COST[others < GANG_COST.length ? others : GANG_COST.length - 1];
      score += ((((f.num | 0) * .6180339887 + (q.num | 0) * .7548776662) * 7.13) % 1) * 4;      // this bot's own liking for this foe, 0..4 m
      if (q === target) score -= 4;      // hysteresis: a switch needs a clearly better foe
      if (f.status.rage > 0 && d > 28) score += 6;
      if (q.status.frozen > 0) score -= 5;
      if (q.status.down > 0) score -= 3.5;
      if (q.status.chill > 0 || q.status.stun > 0) score -= 1.5;
      if (finishable(q)) score -= 8;
      else {
        let crowd = 0;
        for (let j = 0; j < F.length; j++) {
          const o = F[j]; if (o === f || o === q || o.alive === false) continue;
          if (ctx.match && ctx.match.state && ctx.match.state.mode === 'teams' && !friendly(o)) continue;
          if (Math.hypot(o.b.x - q.b.x, o.b.z - q.b.z) <= 4) crowd++;
        }
        score += crowd * 4;
      }
      if (visiblePoint(q.b.x, q.b.y + 1, q.b.z)) {
        if (score < bestScore) { bestScore = score; best = q; }
      } else if (score < hiddenScore) { hiddenScore = score; hidden = q; }
    }
    if (!best) best = hidden; // navigate toward the last known enemy, but hasLos still gates all direct fire
    if (best !== target) { target = best; lockT = 0; unseenT = 0; }
  }

  function observeTarget() {
    if (!target) return;
    ox = target.b.x; oy = target.b.y; oz = target.b.z;
    ovx = target.b.vx; ovy = target.b.vy; ovz = target.b.vz;
    const dx = ox - f.b.x, dz = oz - f.b.z;
    distance = Math.hypot(dx, dz);
    closing = distance > .01 ? -((ovx - f.b.vx) * dx + (ovz - f.b.vz) * dz) / distance : 0;
    hasLos = targetSight();
  }

  function scanTeamOptions() {
    assist = null; feedZone = null;
    if (skill < 2) return;
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) {
      const q = F[i];
      if (friendly(q) && q.alive !== false && q.status.frozen > 0 && visiblePoint(q.b.x, q.b.y + 1, q.b.z)) { assist = q; return; }
    }
    if (f.el !== 'fire' && f.el !== 'water') return;
    const Z = ctx.spells.zones;
    for (let i = 0; i < Z.length; i++) {
      const z = Z[i];
      if ((z.kind === 'cyclone' || z.kind === 'updraft') && z.owner !== f.id) {
        let owner = null;
        for (let j = 0; j < F.length; j++) if (F[j].id === z.owner) { owner = F[j]; break; }
        if (owner && friendly(owner) && visiblePoint(z.x, z.y + 1, z.z)) { feedZone = z; return; }
      }
    }
  }

  function scanThreats() {
    underFire = false; incomingT = 99; dangerJump = false;
    hazardOn = false; hazardX = 0; hazardZ = 0; toppleDanger = false; propHitDanger = false;
    nearbyFoes = 0; focusedFoes = 0;
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q)) continue;
      const dx = f.b.x - q.b.x, dz = f.b.z - q.b.z, d = Math.hypot(dx, dz);
      if (d <= 8) nearbyFoes++;
      if (d <= 8) focusedFoes++;
      else if (d <= 24 && d > .1 && (dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) / d > .78 && visiblePoint(q.b.x, q.b.y + 1, q.b.z)) focusedFoes++;
      // a master sometimes blocks a blow it sees coming (a foe starting a strike at arm's length, facing it), which is what makes
      // the Breaker worth having; never while it is swinging itself, so trades still happen
      if (skill >= 2 && d < 2.8 && d > .1 && STRIKE_ACT[q.act] && q.at < .12 && !STRIKE_ACT[f.act] && !comboRow && guardT <= 0
          && (dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) / d > .6 && Math.random() < .3) guardT = .35;
    }
    const S = ctx.spells.shots;
    for (let i = 0; i < S.length; i++) {
      const s = S[i]; if (s.owner === f.id || (s.team === f.team && s.owner !== '')) continue;
      if (GROUND_ATTACK[s.kind]) {
        const d = Math.hypot(f.b.x - s.x, f.b.z - s.z);
        if (f.b.onGround && d < s.r + 2.2 && d > Math.max(0, s.r - 3.2)) dangerJump = true;
        continue;
      }
      const rx = f.b.x - s.x, ry = f.b.y + .9 - s.y, rz = f.b.z - s.z;
      const vv = s.vx * s.vx + s.vy * s.vy + s.vz * s.vz;
      if (vv < 1) continue;
      const t = clamp((rx * s.vx + ry * s.vy + rz * s.vz) / vv, 0, .6);
      const px = s.x + s.vx * t - f.b.x, py = s.y + s.vy * t - (f.b.y + .9), pz = s.z + s.vz * t - f.b.z;
      const R = .9 + (s.r || .3);
      if (px * px + py * py + pz * pz < R * R) {
        underFire = true;
        if (t < incomingT) { incomingT = t; incomingX = s.vx; incomingZ = s.vz; }
      }
    }
    const Z = ctx.spells.zones;
    for (let i = 0; i < Z.length; i++) {
      const z = Z[i]; if (z.owner === f.id || (z.team === f.team && z.owner !== '')) continue;
      const dx = f.b.x - z.x, dz = f.b.z - z.z, d = Math.hypot(dx, dz);
      if (z.kind === 'telegraph' || ((z.kind === 'spout' || z.kind === 'skybolt' || z.kind === 'preta') && !z.k)) {
        if (d < z.r + 1.5 && (master || z.life - z.age < 1.1 + reaction)) {      // a Master never stands in a known telegraph
          hazardOn = true; hazardX += d > .05 ? dx / d : 1; hazardZ += d > .05 ? dz / d : 0;
        }
      } else if (z.kind === 'grasp') {
        const vx = z.x1 - z.x, vz = z.z1 - z.z, l2 = vx * vx + vz * vz;
        const q = clamp(((f.b.x - z.x) * vx + (f.b.z - z.z) * vz) / (l2 || 1), 0, 1);
        const ex = f.b.x - z.x - vx * q, ez = f.b.z - z.z - vz * q;
        if (ex * ex + ez * ez < (z.r + .6) * (z.r + .6)) { hazardOn = true; hazardX += ex || 1; hazardZ += ez; }
      } else if ((HAZARD[z.kind] && d < z.r + .5) || (master && MASTER_HAZARD[z.kind] && d < z.r + 1.6)) {
        hazardOn = true; hazardX += d > .05 ? dx / d : 1; hazardZ += d > .05 ? dz / d : 0;
      } else if (z.kind === 'fireline') {
        const vx = z.x1 - z.x, vz = z.z1 - z.z, l2 = vx * vx + vz * vz;
        const q = clamp(((f.b.x - z.x) * vx + (f.b.z - z.z) * vz) / (l2 || 1), 0, 1);
        const ex = f.b.x - z.x - vx * q, ez = f.b.z - z.z - vz * q;
        if (ex * ex + ez * ez < 1.5) { hazardOn = true; hazardX += ex || 1; hazardZ += ez; }
      }
    }
    if (propList) for (let i = 0; i < propLen; i++) {
      const p = propList[i], hp = Number.isFinite(p.hp) ? p.hp : 0, hit = hp < propHp[i] - .01; propHp[i] = hp;
      if (p.fall) {
        let seen = fallSeen.get(p.id);
        if (seen === undefined) { seen = propClock; fallSeen.set(p.id, seen); }
        const pending = Number.isFinite(ctx.arena.now) ? ctx.arena.now < p.fall.t + .1 : propClock - seen < 1;
        if (pending) {
          const vx = p.fall.x1 - p.fall.x0, vz = p.fall.z1 - p.fall.z0, l2 = vx * vx + vz * vz || 1;
          const q = clamp(((f.b.x - p.fall.x0) * vx + (f.b.z - p.fall.z0) * vz) / l2, 0, 1);
          let ex = f.b.x - p.fall.x0 - vx * q, ez = f.b.z - p.fall.z0 - vz * q, ed = Math.hypot(ex, ez);
          if (ed < 1.7) {
            if (ed < .05) { const l = Math.sqrt(l2); ex = -vz / l; ez = vx / l; } else { ex /= ed; ez /= ed; }
            hazardOn = toppleDanger = true; hazardX += ex; hazardZ += ez;
          }
        }
      } else if (p.topple && p.stage === 2 && hit) {
        const dx = f.b.x - p.x, dz = f.b.z - p.z, d = Math.hypot(dx, dz);
        if (d < p.h && safeTravel(dx || 1, dz, Math.min(3, p.h - d + 1))) {
          hazardOn = propHitDanger = true; hazardX += d > .05 ? dx / d : 1; hazardZ += d > .05 ? dz / d : 0;
        }
      }
    }
    lavaDanger = false;
    const L = ctx.arena.lava;
    if (f.status.fly <= 0 && Array.isArray(L)) {
      for (let i = 0; i < L.length; i++) {
        const h = L[i], m = .8;
        if (!h || f.b.x <= h.x0 - m || f.b.x >= h.x1 + m || f.b.z <= h.z0 - m || f.b.z >= h.z1 + m) continue;
        const g = ctx.arena.groundAt(f.b.x, f.b.z, f.b.y + 1.2);
        if (!Number.isFinite(g) || g >= h.y + .35) continue;
        const dl = Math.abs(f.b.x - (h.x0 - m)), dr = Math.abs(h.x1 + m - f.b.x), db = Math.abs(f.b.z - (h.z0 - m)), dt = Math.abs(h.z1 + m - f.b.z);
        const best = Math.min(dl, dr, db, dt);
        hazardX = best === dl ? -1 : best === dr ? 1 : 0; hazardZ = best === db ? -1 : best === dt ? 1 : 0;
        hazardOn = lavaDanger = true; break;
      }
    }
    if (lavaDanger) return;      // leaving lava beats every combat plan
    if (f.status.burn > 0 && f.el === 'water' && ctx.arena.water) {
      let bd = 1e9, wx = 0, wz = 0;
      for (let i = 0; i < ctx.arena.water.length; i++) {
        const w = ctx.arena.water[i];
        if (w.off) continue;      // a tide-drained flat (samudra) is dry sand
        const x = (w.x0 + w.x1) * .5, z = (w.z0 + w.z1) * .5;
        const d = (x - f.b.x) * (x - f.b.x) + (z - f.b.z) * (z - f.b.z);
        if (d < bd) { bd = d; wx = x; wz = z; }
      }
      const wr = 20 * arenaScale;
      if (bd < wr * wr) { hazardOn = true; hazardX = wx - f.b.x; hazardZ = wz - f.b.z; }
    }
  }

  function nearestTargetCliff() {
    if (!target) return 0;
    const y = target.b.y + 1.2;
    let best = 0, bestAlign = -2;
    const ax = target.b.x - f.b.x, az = target.b.z - f.b.z, al = Math.hypot(ax, az) || 1;
    for (let i = 0; i < 8; i++) {
      const dx = CLIFF_DX[i], dz = CLIFF_DZ[i];
      if (groundExists(target.b.x + dx * 2.5, target.b.z + dz * 2.5, y)) continue;
      const a = (ax / al) * dx + (az / al) * dz;
      if (a > bestAlign) { bestAlign = a; best = a > .25 ? 1 : 0; }
    }
    return best;
  }

  function targetCliff(push) {
    if (!target) return false;
    const y = target.b.y + 2, fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    let found = false, best = -2, bx = 0, bz = 0;
    for (let i = 0; i < 8; i++) {
      const dx = CLIFF_DX[i], dz = CLIFF_DZ[i];
      if (groundExists(target.b.x + dx * 2.5, target.b.z + dz * 2.5, y)) continue;
      const score = fx * dx + fz * dz;
      if (!found || score > best) { found = true; best = score; bx = dx; bz = dz; }
    }
    if (found) { edgeAimX = target.b.x + bx * push; edgeAimZ = target.b.z + bz * push; }
    return found;
  }

  function setAim(slot) {
    let tx = ox, ty = oy + 1, tz = oz;
    if (assist) { tx = assist.b.x; ty = assist.b.y + 1; tz = assist.b.z; }
    else if (feedZone) { tx = feedZone.x; ty = feedZone.y + 1; tz = feedZone.z; }
    else if (target) {
      if (aimMode !== 5) {
        let speed = 34;
        const ss = slot === 'heavy' ? heavyStats : primaryStats;
        if (ss && ss.speed) speed = ss.speed;
        let t = distance / speed * LEAD[skill];
        if (slot === 'heavy' && f.el === 'earth') {
          ballistic(f.b.x, f.b.y + 1.3, f.b.z, ox, oy + .5, oz, bal);
          t = bal.T * LEAD[skill];
          ballistic(f.b.x, f.b.y + 1.3, f.b.z, ox + ovx * t, oy + ovy * t, oz + ovz * t, bal);
          t = bal.T * LEAD[skill];
        }
        tx += ovx * t; ty += ovy * t; tz += ovz * t;
      }
    }
    if (specialAim === 1 || aimMode === 1) { // Own feet: earth pillar or Healing Rain.
      tx = f.b.x + Math.sin(f.yaw) * .45; ty = f.b.y; tz = f.b.z + Math.cos(f.yaw) * .45;
    } else if (aimMode === 2 && target) { // Self-moving attacks land at the foe's feet.
      tx = ox + ovx * .15; ty = oy; tz = oz + ovz * .15;
    } else if (aimMode === 3) {
      tx = edgeAimX; ty = target ? target.b.y : f.b.y; tz = edgeAimZ;
    } else if (aimMode === 4) {
      tx = flightGoalX; ty = flightGoalY; tz = flightGoalZ;
    }
    aimX = tx; aimY = ty; aimZ = tz;
    const dx = tx - f.b.x, dz = tz - f.b.z, dh = Math.hypot(dx, dz), baseYaw = Math.atan2(dx, dz);
    const exact = meleeT > 0 || f.status.hold > 0 || flightKind > 0 || aimMode === 5;
    inp.yaw = baseYaw + (exact ? 0 : errYaw);
    inp.pitch = clamp(Math.atan2(ty - (f.b.y + 1.45), dh) + (exact ? 0 : errPitch), -1.2, 1.3);
  }

  function chooseMovement() {
    desiredX = 0; desiredZ = 0;
    if (!target) return;
    if (healStayT > 0) {
      const hx = healX - f.b.x, hz = healZ - f.b.z;
      const hd = Math.hypot(hx, hz);
      if (hd > 3.6) { desiredX = hx; desiredZ = hz; }
      else if (hd > .6) { desiredX = hx * .12 + hz / hd * strafe; desiredZ = hz * .12 - hx / hd * strafe; }
      else { desiredX = Math.cos(inp.yaw) * strafe; desiredZ = -Math.sin(inp.yaw) * strafe; }      // circle inside the healing zone instead of looking stuck
      return;
    }
    if (routeOn && !(hasLos && distance < 22)) {
      const rx = routeX - f.b.x, rz = routeZ - f.b.z;
      if (Math.hypot(rx, rz) > .8 && safeTravel(rx, rz, 2) && openTravel(rx, rz, 2)) { desiredX = rx; desiredZ = rz; return; }
      routeOn = false;
    }
    const dx = ox - f.b.x, dz = oz - f.b.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const impaired = target.status.frozen > 0 || target.status.chill > 0 || target.status.down > 0 || target.status.stun > 0;
    if (!hasLos && !routeOn) {
      if (blockT <= 0) {
        blockSide = strafe;
        if (!clearWay(uz * blockSide, -ux * blockSide, 4) && clearWay(-uz * blockSide, ux * blockSide, 4)) blockSide = -blockSide;
        blockT = 2.2;      // keep one side long enough to clear the obstacle instead of switching sides every strafe beat
      }
      const sx = uz * blockSide, sz = -ux * blockSide;
      if (clearWay(sx, sz, 3)) { desiredX = sx + ux * .18; desiredZ = sz + uz * .18; return; }
    }
    if (coverProp && coverProp.stage <= 1 && (underFire || f.hp < 45)) {
      desiredX = uz * strafe * .35; desiredZ = -ux * strafe * .35; return;      // intact cover is useful; cracked-open cover is not
    }
    if (retreatT > 0 || f.status.mark > 0 || wrathKite() || (master && f.focus < 15 && meleeT <= 0 && distance < 12) || (f.hp < 40 && (target.status.mantle > 0 || target.status.mirror > 0))
        || (meleeT > 0 && f.hp < target.hp - 25 && !impaired)) {
      desiredX = -ux + uz * strafe * .35; desiredZ = -uz - ux * strafe * .35; return;
    }
    if (meleeT > 0) {
      const close = f.status.rage > 0 ? 1.15 : 1.35, far = f.status.rage > 0 ? 1.65 : 1.85;
      const radial = d > far ? 1 : d < close ? -1 : 0;
      desiredX = ux * radial + uz * strafe * .18;
      desiredZ = uz * radial - ux * strafe * .18;
      return;
    }
    let lo = 8, hi = 14, circle = .75;
    if (f.el === 'fire') { lo = 4; hi = 10; circle = .72; }
    else if (f.el === 'water') { lo = 10; hi = 16; circle = .8; }
    else if (f.el === 'earth') { lo = 8; hi = 14; circle = .42; }
    else if (f.el === 'wind') { lo = 8; hi = 14; circle = 1; }
    else if (f.el === 'storm') { lo = f.status.mantle > 0 ? 2 : 7; hi = f.status.mantle > 0 ? 4 : 13; circle = .7; }
    else { lo = 5; hi = 10; circle = .45; }
    let radial = d > hi ? 1 : d < lo ? -1 : 0;
    if (!hasLos) { radial = 1; circle = .25; }
    desiredX = ux * radial + uz * strafe * circle;
    desiredZ = uz * radial - ux * strafe * circle;
    if (charging && !underFire && d > lo) { desiredX *= .45; desiredZ *= .45; }
  }

  function worldMove(wx, wz) {
    const l = Math.hypot(wx, wz);
    if (l < .04) { inp.mx = 0; inp.mz = 0; return; }
    wx /= l; wz /= l;
    const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
    inp.mx = clamp(-wx * cy + wz * sy, -1, 1);
    inp.mz = clamp(-wx * sy - wz * cy, -1, 1);
  }

  function enough(slot, extra = reserve) {
    const a = EL[f.el][slot];
    return !!a && f.cds[slot] <= 0 && f.focus >= a.cost + extra;
  }

  function techniqueReady(slot, last, spacing, emergency = false) {
    if (!enough(slot, emergency ? 0 : reserve) || last < spacing || lastTechnique < (skill === 0 ? 6 : 1.2)) return false;
    if (skill === 0 && slot !== 't2' && slot !== 't4') return false;
    return Math.random() < ADVANCED[skill] * (skill === 0 ? .55 : 1);
  }

  function pressTechnique(slot) {
    inp[slot] = true; lastTechnique = 0;
    if (slot === 't1') lastT1 = 0;
    else if (slot === 't2') lastT2 = 0;
    else if (slot === 't3') lastT3 = 0;
    else lastT4 = 0;
  }

  function impairedTarget() {
    if (!target) return false;
    const st = target.status;
    return st.frozen > 0 || st.chill > 0 || st.down > 0 || st.stun > 0 || target.act === 'thrown';
  }

  function allyNear(r) {      // a Master builds no stair where its steps could box a team mate in
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) if (friendly(F[i]) && F[i].alive !== false && Math.hypot(F[i].b.x - f.b.x, F[i].b.z - f.b.z) < r) return true;
    return false;
  }

  function healingFriend() {
    if (f.el !== 'water') return null;
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!friendly(q) || q.alive === false || q.hp >= 50) continue;
      if (Math.hypot(q.b.x - f.b.x, q.b.z - f.b.z) <= 15) return q;
    }
    return null;
  }

  function techniqueFits() {
    if (!target || f.status.fly > 0 || flightPhase > 0 || (nearEdge && (f.el === 'fire' || f.el === 'wind'))) return false;
    const groundFoe = target.b.onGround || Math.abs(target.b.y - f.b.y) < 1;
    const impaired = impairedTarget();
    const burstHold = f.hp < 40 && target.status.mirror > 0;
    const mantleHold = f.hp < 40 && target.status.mantle > 0;
    if (f.el === 'fire') {
      if (f.status.blaze <= 0 && distance >= 4 && distance <= 14 && f.focus >= EL.fire.t4.cost + 25 && techniqueReady('t4', lastT4, 8)) {
        pressTechnique('t4'); meleeT = 3.4; return true;
      }
      if (!burstHold && !mantleHold && distance >= 4 && distance <= 11.5 && groundFoe && hasLos && techniqueReady('t2', lastT2, 3.2)) {
        pressTechnique('t2'); return true;
      }
      if (!burstHold && !mantleHold && distance >= 6 && distance <= 15 && groundFoe && hasLos && (closing > 0 || impaired || skill >= 2) && techniqueReady('t1', lastT1, 4)) {
        pressTechnique('t1'); return true;
      }
      if (!burstHold && !mantleHold && skill > 0 && distance >= 8 && distance <= 18 && groundFoe && hasLos
          && safeTravel(ox - f.b.x, oz - f.b.z, Math.max(2, distance - 1.2))
          && openTravel(ox - f.b.x, oz - f.b.z, Math.max(2, distance - 1.2)) && safeGround(ox, oz, oy + 3)
          && techniqueReady('t3', lastT3, 5)) {
        aimMode = 2; pressTechnique('t3'); return true;
      }
    } else if (f.el === 'water') {
      const friend = healingFriend();
      if ((friend || (f.hp < (skill >= 2 ? 65 : 55) && distance > 6)) && techniqueReady('t4', lastT4, 8, f.hp < 35)) {
        if (friend) { assist = friend; aimMode = 0; healX = friend.b.x; healZ = friend.b.z; }
        else { aimMode = 1; healX = f.b.x; healZ = f.b.z; }
        healStayT = 6; pressTechnique('t4'); return true;
      }
      if (skill > 0 && f.b.onGround && lastT1 > 12 && (target.b.y > f.b.y + 2 || !hasLos) && !(master && allyNear(6)) && techniqueReady('t1', lastT1, 12)) {
        pressTechnique('t1'); return true;
      }
      if (!burstHold && !mantleHold && distance >= 4 && distance <= 12.5 && groundFoe && hasLos && (closing > 0 || impaired || skill >= 2)
          && techniqueReady('t2', lastT2, 3.2)) {
        pressTechnique('t2'); return true;
      }
      if (!burstHold && !mantleHold && skill > 0 && distance >= 5 && distance <= 12 && hasLos && !nearEdge && techniqueReady('t3', lastT3, 4)) {
        pressTechnique('t3'); meleeT = 3; return true;
      }
    } else if (f.el === 'earth') {
      if (skill > 0 && f.status.armor <= 0 && f.hp < 65 && enough('t4', 0) && lastT4 > 8 && lastTechnique > 1.2) {
        pressTechnique('t4'); if (distance < 6) meleeT = 3; return true;      // Stone Skin must come out before a fast melee burst can finish her
      }
      if (f.status.armor <= 0 && (underFire || distance <= 5 || (distance >= 6 && distance <= 14))
          && f.focus >= EL.earth.t4.cost + 25 && techniqueReady('t4', lastT4, 8, f.hp < 35)) {
        pressTechnique('t4'); if (distance < 6) meleeT = 3; return true;
      }
      if (skill > 0 && f.b.onGround && lastT1 > 12 && (target.b.y > f.b.y + 2 || !hasLos) && !(master && allyNear(6)) && techniqueReady('t1', lastT1, 12)) {
        pressTechnique('t1'); return true;
      }
      if (!burstHold && !mantleHold && distance >= 4 && distance <= 13.5 && groundFoe && hasLos && (closing > 0 || impaired || skill >= 2)
          && techniqueReady('t2', lastT2, 3.5)) {
        pressTechnique('t2'); return true;
      }
      if (!burstHold && !mantleHold && distance >= 9 && distance <= 30 && (hasLos || skill >= 2) && techniqueReady('t3', lastT3, 4)) {
        pressTechnique('t3'); return true;
      }
    } else if (f.el === 'wind') {
      if (f.status.veil <= 0 && (underFire || (distance >= 4 && distance <= 14)) && f.focus >= EL.wind.t4.cost + 25
          && techniqueReady('t4', lastT4, 7, underFire)) {
        pressTechnique('t4'); return true;
      }
      if (!burstHold && !mantleHold && skill > 0 && distance >= 3 && distance <= 8.5 && groundFoe && hasLos
          && safeTravel(ox - f.b.x, oz - f.b.z, 7) && techniqueReady('t3', lastT3, 4, underFire)) {
        pressTechnique('t3'); return true;
      }
      if (!burstHold && !mantleHold && skill > 0 && distance >= 7 && distance <= 20 && !nearEdge && techniqueReady('t1', lastT1, 4)) {
        if (skill >= 2 && targetCliff(3)) aimMode = 3;
        pressTechnique('t1'); return true;
      }
      if (!burstHold && !mantleHold && distance >= 4 && distance <= 16 && hasLos && techniqueReady('t2', lastT2, 2.5)) {
        pressTechnique('t2'); return true;
      }
    } else if (f.el === 'storm') {
      const linked = countFoes(ox, oz, 8) >= 2, conducts = target.status.wet > 0 || target.status.chill > 0;
      if (f.status.mantle <= 0 && (distance <= 5.8 || (distance <= 10 && closing > -1))
          && f.focus >= EL.storm.t4.cost + 18 && techniqueReady('t4', lastT4, 7, f.hp < 35)) {
        pressTechnique('t4'); meleeT = 4; return true;
      }
      if (!burstHold && !mantleHold && hasLos && distance <= 24 && (distance >= 10 || linked || conducts)
          && techniqueReady('t1', lastT1, 3.5)) {
        aimMode = 5; pressTechnique('t1'); return true;
      }
      if (!burstHold && !mantleHold && distance >= 6 && distance <= 22 && hasLos && techniqueReady('t2', lastT2, 3)) {
        pressTechnique('t2'); return true;
      }
      if (!burstHold && !mantleHold && f.status.root <= 0 && distance >= 7 && distance <= 16 && hasLos && groundFoe
          && safeGround(ox, oz, oy + 3) && safeTravel(ox - f.b.x, oz - f.b.z, distance)
          && openTravel(ox - f.b.x, oz - f.b.z, distance) && techniqueReady('t3', lastT3, 5)) {
        aimMode = 2; pressTechnique('t3'); return true;
      }
    } else if (f.el === 'shade') {
      const closeFoes = countFoes(f.b.x, f.b.z, 5);
      if (f.status.mirror <= 0 && (focusedFoes >= 2 || underFire || (distance <= 3.2 && target.act.indexOf('hurt') === 0))
          && techniqueReady('t2', lastT2, 7, underFire || f.hp < 35)) {
        pressTechnique('t2'); return true;
      }
      if (closeFoes >= 2 || (f.hp < 65 && distance <= 5)) {
        if (techniqueReady('t4', lastT4, 9, f.hp < 35)) {
          healX = f.b.x; healZ = f.b.z; healStayT = 6; pressTechnique('t4'); meleeT = 3; return true;
        }
      }
      if (!burstHold && !mantleHold && f.hp < 75 && distance <= 11 && hasLos && channelT <= 0
          && techniqueReady('t1', lastT1, 5, f.hp < 35 || target.status.root > 0)) {
        aimMode = 5; channelTarget = target; channelT = 1.52; pressTechnique('t1'); return true;
      }
      if (!burstHold && !mantleHold && f.status.root <= 0 && f.b.onGround && distance >= 4 && distance <= 22 && hasLos
          && safeTravel(ox - f.b.x, oz - f.b.z, 22) && openTravel(ox - f.b.x, oz - f.b.z, 22)
          && techniqueReady('t3', lastT3, 5, underFire)) {
        aimMode = 5; pressTechnique('t3'); meleeT = 3; return true;
      }
    }
    return false;
  }

  // Master: a foe in wrath shrugs off blows under 15 (no stagger) and hits harder, so his 12 s are waited out at range
  function wrathKite() {
    return master && !!target && target.status.rage > 0 && f.status.rage <= 0 && target.hp > FIN_HP + 8;
  }

  function meleeMode(advanced) {
    if (!target || !hasLos || Math.abs(target.b.y - f.b.y) > 1.7) return;
    if (wrathKite()) { meleeT = 0; return; }
    if (f.hp < 40 && (target.status.mantle > 0 || target.status.mirror > 0)) { meleeT = 0; return; }
    const impaired = impairedTarget(), lowFocus = f.focus < reserve + EL[f.el].heavy.cost;
    const reach = reachOf(f.el, f.weapon, 0);      // the weapon's reach (no weapon: the deva's)
    let wants = false;
    if (skill === 0) wants = distance < reach + .05;
    else if (f.el === 'fire') wants = distance < 6.2 && (advanced || impaired || f.status.blaze > 0 || lowFocus);
    else if (f.el === 'earth') wants = distance < 3.6 && (advanced || impaired || f.status.armor > 0);
    else if (f.el === 'water') wants = distance < 5 && (impaired || target.status.chill > 0 || (advanced && lowFocus));
    else if (f.el === 'wind') wants = distance < 5.2 && (impaired || advanced);
    else if (f.el === 'storm') wants = distance < 5.5 && (f.status.mantle > 0 || impaired || advanced);
    else wants = distance < 5.5 && (target.status.root > 0 || target.status.mark > 0 || impaired || advanced);
    if (skill > 0 && target.status.guard > 0 && distance < 6) wants = true;      // round 4: a turtle is answered with the Breaker (L H), so close in on it
    if (wants) meleeT = Math.max(meleeT, f.el === 'wind' ? 1.55 : f.el === 'shade' ? 2.6 : 2.25);
  }

  function grabFits() {
    if (skill < 1 || !target || distance > 2.15 || !hasLos || lastGrab < 2 || f.cds.grab > 0 || f.act !== 'idle') return false;      // a press while the fighter is mid-move is ignored by the controller (and would burn the 2 s wait)
    const st = target.status, own = f.status;
    if (own.frozen > 0 || own.stun > 0 || own.down > 0 || own.held > 0
        || st.inv > 0 || st.armor > 0 || st.held > 0 || target.alive === false
        || (f.hp < 40 && (st.mantle > 0 || st.mirror > 0))) return false;
    const guard = st.guard > 0 || target.act === 'guard';
    if (skill === 1) return guard;
    const still = Math.hypot(target.b.vx, target.b.vz) < 1.5;
    const recovering = target.act === 'charge' || target.act === 'raise' || target.act === 'channel'
      || target.act === 'throw' || target.act === 'buff' || target.act === 'fan' || target.act === 'whip';
    return guard || still || recovering;
  }

  function throwPlan() {
    let victim = target;
    if (!victim || victim.status.held <= 0) {
      const F = ctx.fighters; victim = null;
      for (let i = 0; i < F.length; i++) {
        if (F[i] !== f && F[i].status.held > 0 && enemy(F[i])) { victim = F[i]; break; }
      }
    }
    if (victim) target = victim;
    if (f.el === 'earth') { inp.grab = f.at > .14; return; }
    let found = false, best = -2, bx = 0, bz = 0;
    const vx = victim ? victim.b.x : f.b.x, vy = victim ? victim.b.y : f.b.y, vz = victim ? victim.b.z : f.b.z;
    const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    for (let i = 0; i < 8; i++) {
      const dx = CLIFF_DX[i], dz = CLIFF_DZ[i];
      if (groundExists(vx + dx * 2.5, vz + dz * 2.5, vy + 2)) continue;
      const score = fx * dx + fz * dz;
      if (!found || score > best) { found = true; best = score; bx = dx; bz = dz; }
    }
    if (!found) {
      bx = arenaCenterX - vx; bz = arenaCenterZ - vz; const l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l;
    }
    flightGoalX = vx + bx * 10; flightGoalZ = vz + bz * 10; flightGoalY = f.b.y + 1.45 + Math.tan(.15) * 10;
    aimMode = 4; setAim('primary');
    if (f.at > .14 && (Math.abs(angleDelta(inp.yaw, f.yaw)) < 10 * DEG || f.status.hold < .3)) inp.grab = true;
  }

  function findSafeFlightGoal() {
    for (let r = 2; r <= 14 * arenaScale; r += 2) {
      for (let i = 0; i < 8; i++) {
        const x = f.b.x + CLIFF_DX[i] * r, z = f.b.z + CLIFF_DZ[i] * r;
        if (!safeGround(x, z, f.b.y + 20)) continue;
        flightGoalX = x; flightGoalY = ctx.arena.groundAt(x, z, f.b.y + 20) + 2; flightGoalZ = z;
        return true;
      }
    }
    return false;
  }

  function gapToTarget() {
    if (!target || distance < 5 * arenaScale || distance > 24 * arenaScale) return false;
    const dx = (ox - f.b.x) / distance, dz = (oz - f.b.z) / distance;
    let gap = false;
    for (let d = 2; d < distance - 1; d += 2) {
      if (!safeGround(f.b.x + dx * d, f.b.z + dz * d, f.b.y + 5)) { gap = true; break; }
    }
    return gap && safeGround(ox, oz, oy + 3);
  }

  function beginFlight(kind, gx, gy, gz) {
    if (skill === 0 || (f.el !== 'fire' && f.el !== 'wind' && f.el !== 'storm') || flightCooldown > 0 || f.status.fly > 0) return false;
    flightKind = kind; flightGoalX = gx; flightGoalY = gy; flightGoalZ = gz; flightT = 0; flightPhaseT = 0;
    flightPhase = !f.b.onGround && f.b.vy < 0 ? 3 : 1;
    charging = false; chargeT = 0; palmPending = false; meleeT = 0;
    return true;
  }

  function considerFlight() {
    if (skill === 0 || (f.el !== 'fire' && f.el !== 'wind' && f.el !== 'storm') || flightKind > 0
        || f.status.frozen > 0 || f.status.held > 0) return;
    // catching a fall ignores the sortie cooldown: it is the one flight that must never wait (round 4's moats and terraces)
    if (!f.b.onGround && f.b.vy < -3 && f.focus > 25 && !safeGround(f.b.x, f.b.z, f.b.y + 1) && findSafeFlightGoal()) {
      const g = ctx.arena.groundAt(flightGoalX, flightGoalZ, f.b.y + 20);
      beginFlight(1, flightGoalX, g + 2, flightGoalZ); return;
    }
    if (flightCooldown > 0 || !target || !f.b.onGround) return;
    const nextCost = f.el === 'fire' ? EL.fire.t1.cost : f.el === 'storm' ? EL.storm.t1.cost : EL.wind.t2.cost;
    if (f.focus < nextCost + 20) return;
    if (gapToTarget()) { beginFlight(2, ox, oy + 2, oz); return; }
    if (skill < 2) return;
    if (f.focus >= nextCost + 20 && distance >= 6 && distance <= 18 && (!hasLos || oy > f.b.y + 3)) {
      const dx = ox - f.b.x, dz = oz - f.b.z, l = Math.hypot(dx, dz) || 1;
      const gx = f.b.x + dx / l * 4, gz = f.b.z + dz / l * 4, g = ctx.arena.groundAt(gx, gz, f.b.y + 12);
      beginFlight(3, gx, (Number.isFinite(g) ? g : f.b.y) + 5, gz);
    }
  }

  function flightControl(dt) {
    if (flightKind <= 0) return false;
    if (f.status.fly <= 0 && flightPhase === 0) {
      flightKind = 0; flightCooldown = 4; return false;
    }
    aimMode = 4;
    if (flightPhase === 1) {
      inp.jump = true; flightPhase = 2; flightPhaseT = 0;
    } else if (flightPhase === 2) {
      flightPhaseT += dt;
      if (!f.b.onGround && flightPhaseT >= dt) { flightPhase = 3; flightPhaseT = 0; }
    } else if (flightPhase === 3) {
      inp.jump = true;
      if (f.status.fly > 0) { flightPhase = 0; flightT = 0; }
      else if (f.b.onGround) flightPhaseT += dt;      // landed before flight caught: a held jump never jumps again
    }
    if (flightPhase >= 2 && flightPhaseT > .5) { flightKind = 0; flightPhase = 0; flightCooldown = 1.5; return false; }      // take-off failed (the jump was swallowed by a busy act, or it landed first): without this it stood under its goal for good
    if (flightPhase > 0) {
      setAim('primary'); worldMove(flightGoalX - f.b.x, flightGoalZ - f.b.z); return true;
    }
    flightT += dt;
    const d = Math.hypot(flightGoalX - f.b.x, flightGoalZ - f.b.z);
    if (flightKind === 5) {
      // descend only onto safe ground: over a void (round 4's moats and chasms) glide to the nearest safe ground first
      if (!safeGround(f.b.x, f.b.z, f.b.y + 1) && (flightPhaseT >= 0 || Math.hypot(flightGoalX - f.b.x, flightGoalZ - f.b.z) > 1.2)) {
        if (flightPhaseT >= 0 && findSafeFlightGoal()) flightPhaseT = -1;      // pick the landing once per glide
        aimMode = 4; setAim('primary'); inp.pitch = .05; inp.mz = -1; inp.mx = 0; return true;
      }
      flightPhaseT = 0;
      setAim('primary'); inp.guard = true; inp.pitch = -.65; inp.mz = -1; inp.mx = 0; return true;
    }
    if ((flightKind === 3 && flightT >= .9 || flightKind === 2) && target) {
      aimMode = 0; setAim('primary'); inp.mz = -1; inp.mx = 0;
      if (hasLos && f.cds.primary <= 0 && f.focus > reserve + EL[f.el].primary.cost) inp.primary = true;
    } else {
      setAim('primary'); inp.pitch = Math.max(inp.pitch, flightKind === 1 ? .25 : .18); inp.mz = -1; inp.mx = 0;
    }
    const stopFocus = flightKind === 1 ? 12 : 30;
    if (f.focus < stopFocus || flightT >= 3 || d < (flightKind === 3 ? 2 : 2.8)) flightKind = 5;
    return true;
  }

  function updateMeleeState(dt) {
    if (f.act !== prevAct || (typeof f.act === 'string' && f.act.startsWith('w_') && (f.blowN | 0) !== prevBlow)) {      // (two weapon swings of the same name in a row are two blows)
      const ta = tabAct();
      if (ta === 'jabR' && skill > 0 && palmNext) { palmPending = true; palmNext = false; palmWait = 1.6; }
      if (ta === 'ppalm') meleeT = Math.max(meleeT, 1.2);
      if (ta === 'upper') { palmNext = true; retreatT = f.el === 'wind' ? 1 : .65; meleeT = 0; }
      if (skill > 0 && !comboRow && !followStage && target && enemy(target) && f.b.onGround) chainEnder(ta);
      prevAct = f.act; prevBlow = f.blowN | 0;
    }
    if (meleeT > 0) meleeT -= dt;
    if (retreatT > 0) retreatT -= dt;
    if (healStayT > 0) healStayT -= dt;
    if (lungeT > 0) lungeT -= dt;
    if (palmPending && (palmWait -= dt) <= 0) palmPending = false;
  }

  function abortCombo() {
    comboRow = null; comboTarget = null; comboN = comboI = comboPhase = 0; comboWait = 0; ramPhase = 0; followStage = 0; followT = 0;
  }

  function queueCombo(row, extraL = 0) {
    if (!row || !target || !enemy(target)) return false;
    comboRow = row; comboTarget = target; comboN = comboI = comboPhase = 0; comboWait = 0;
    const seq = row.seq || '';
    for (let i = 0; i < seq.length && comboN < comboQueue.length; i++) comboQueue[comboN++] = seq[i];
    for (let i = 0; i < extraL && comboN < comboQueue.length; i++) comboQueue[comboN++] = 'L';
    return comboN > 0;
  }

  function breakerIndex(q) {
    const F = ctx.fighters;
    for (let i = 0; i < F.length && i < breakerAt.length; i++) if (F[i] === q) return i;
    return 0;
  }

  // The plain chain (held Strike) is the usual way into reach, so the strings mostly branch off it: as each chain blow starts,
  // the history the controller holds is L, LL or LLL, and one Heavy tap now turns it into the Breaker, the Launcher or the
  // Signature (COMBOS rows found by their seq). A tap during the blow is queued by the controller, well inside the 0.55 s gap.
  function chainEnder(act) {
    const n = act === 'jabL' ? 1 : act === 'jabR' ? 2 : act === 'mkick' ? 3 : 0;
    if (!n || comboCooldown > 0) return;
    const st = target.status, d = Math.hypot(target.b.x - f.b.x, target.b.z - f.b.z);
    if (d > 3.2 || (f.hp < 40 && (st.mantle > 0 || st.mirror > 0))) return;
    if (f.weapon && skill >= 1 && d < 2.6) {      // armed bots also finish a string with a kick (ROUND8 section 2): the Sweep under a guard, else the Roundhouse / Axe Kick now and then
      const kr = KICK_END[n];
      if (kr && Math.random() < (kr.id === 'sweep' && st.guard > 0 ? .5 : skill >= 2 ? .2 : .1)) { comboRow = kr; comboTarget = target; comboN = comboI = comboPhase = 0; comboWait = 0; comboQueue[comboN++] = 'K'; return; }
    }
    let row = null;
    for (let i = 0; i < COMBOS.length; i++) { const c = COMBOS[i]; if (c.ctx === 'ground' && c.seq.length === n + 1 && c.seq[n] === 'H' && c.seq.indexOf('H') === n) { row = c; break; } }
    if (!row) return;
    const mix = (skill === 1 ? .35 : .7) + (f.status.rage > 0 ? .15 : 0);      // Normal finishes fewer strings than it starts (was .45)
    if (row.id === 'breaker') { if (!(st.guard > 0) && Math.random() > .12) return; }
    else if (row.id === 'launcher') { if (skill < 2 || Math.random() > .35 || !edgeSafe(f.b.x, f.b.z, f.b.y) || !edgeSafe(target.b.x, target.b.z, target.b.y)) return; }
    else if (Math.random() > mix) {
      if (n === 3 && COMBO.flurry && (impairedTarget() || !edgeSafe(target.b.x, target.b.z, target.b.y)) && Math.random() < .3) {
        comboRow = COMBO.flurry; comboTarget = target; comboN = comboI = comboPhase = 0; comboWait = 0;      // the mash: L presses only
        for (let i = 0; i < Math.max(3, COMBO.flurry.mash || 3) + 2 && comboN < comboQueue.length; i++) comboQueue[comboN++] = 'L';
      }
      return;
    }
    comboRow = row; comboTarget = target; comboN = comboI = comboPhase = 0; comboWait = 0; comboQueue[comboN++] = 'H';
    if (row.id === 'launcher') { followStage = 1; followT = 0; }
  }

  function startMeleeString() {
    if (!target || comboRow || ramPhase || followStage || comboCooldown > 0 || !f.b.onGround || STRIKE_ACT[f.act] || f.act === 'charge' || !hasLos) return false;
    const st = target.status, hold = f.hp < 40 && (st.mantle > 0 || st.mirror > 0);
    if (hold || !enemy(target)) return false;
    if (skill === 0) return Math.random() < .2 && queueCombo(COMBO.smash);
    if (st.guard > 0 && COMBO.breaker) {
      const i = breakerIndex(target);
      if (propClock - breakerAt[i] >= 1.5) { breakerAt[i] = propClock; return queueCombo(COMBO.breaker); }
    }
    const mix = (skill === 1 ? .3 : .6) + (f.status.rage > 0 ? .15 : 0);      // Normal opens with a combo less often (was .4)
    if (Math.random() >= mix) return false;
    const safeLaunch = skill >= 2 && edgeSafe(f.b.x, f.b.z, f.b.y) && edgeSafe(target.b.x, target.b.z, target.b.y);
    const r = Math.random();
    if (safeLaunch && r < .18 && queueCombo(COMBO.launcher)) { followStage = 1; followT = 0; return true; }
    const cornered = !edgeSafe(target.b.x, target.b.z, target.b.y);
    if ((impairedTarget() || cornered) && r < .5 && COMBO.flurry && COMBO.chain) {
      const n = Math.min(8, Math.max(3, COMBO.flurry.mash || 3) + 2);
      comboRow = COMBO.flurry; comboTarget = target; comboN = comboI = comboPhase = 0; comboWait = 0;
      const seq = COMBO.chain.seq || '';
      for (let i = 0; i < Math.min(3, seq.length); i++) comboQueue[comboN++] = seq[i];
      for (let i = 0; i < n && comboN < comboQueue.length; i++) comboQueue[comboN++] = 'L';
      return true;
    }
    if (r >= .55 && queueCombo(COMBO.smash)) return true;      // the chain itself already branches into the Breaker, Launcher and Signature (chainEnder)
    return queueCombo(COMBO.signature);
  }

  function playCombo(dt) {
    if (!comboRow) return false;
    const q = comboTarget, st = f.status;
    if (!q || !enemy(q) || q !== target || st.held > 0 || st.stun > 0 || st.frozen > 0 || st.down > 0
        || lavaDanger || toppleDanger || (underFire && incomingT <= .35) || dangerJump) { abortCombo(); return false; }
    const dx = q.b.x - f.b.x, dz = q.b.z - f.b.z, d = Math.hypot(dx, dz), M = MELEE[comboRow.k] || MELEE[0];
    if (d > M.reach + 1 || Math.abs(q.b.y - f.b.y) > (comboRow.ctx === 'air' ? 3.2 : 2.1)) { abortCombo(); return false; }
    inp.yaw = Math.atan2(dx, dz); inp.pitch = 0; desiredX = desiredZ = 0;
    if (d > 1.25 && safeTravel(dx, dz, Math.min(2, d))) { desiredX = dx; desiredZ = dz; }      // early blows push: walk the short safe step that keeps the queued ender in reach
    primaryPlan = false; palmPending = false; charging = false; inp.heavy = false;
    if (comboWait > 0) { comboWait -= dt; return true; }
    if (comboI >= comboN) { comboRow = null; if (!followStage) comboTarget = null; comboCooldown = .35; return false; }
    const tok = comboQueue[comboI];
    if (!comboPhase) {
      if (tok === 'L') inp.primary = true; else if (tok === 'K') inp.kick = true; else inp.heavy = true;
      comboPhase = 1; return true;
    }
    comboPhase = 0; comboI++; comboWait = tok === 'L' ? .06 : 0;      // release is the H token; queue the next edge while the prior blow is safely inside its windup
    return true;
  }

  function followLauncher(dt) {
    if (!followStage || !comboTarget) return false;
    followT += dt;
    if (followT > 2.2 || !enemy(comboTarget) || lavaDanger || toppleDanger) { abortCombo(); return false; }
    target = comboTarget; observeTarget();
    if (comboRow) return false;
    if (followStage === 1 && tabAct() === 'launcher' && f.at >= .18) {
      inp.jump = true; jumpPulseT = .18; followStage = 2; return true;
    }
    if (followStage === 2 && !f.b.onGround && !target.b.onGround && distance <= 3.6) {
      if (queueCombo(COMBO.air)) { followStage = 3; return true; }
    } else if (followStage === 3 && !comboRow) {
      if (!f.b.onGround && !target.b.onGround && distance <= 3.7 && queueCombo(COMBO.meteor)) { followStage = 4; return true; }
      abortCombo();
    } else if (followStage === 4 && !comboRow) { followStage = 0; followT = 0; comboTarget = null; }
    return followStage > 0;
  }

  function handleRam(dt) {
    if (!ramPhase) return false;
    if (!target || !enemy(target) || (ramT -= dt) <= 0 || lavaDanger || toppleDanger) { ramPhase = 0; return false; }
    const dx = target.b.x - f.b.x, dz = target.b.z - f.b.z;
    inp.yaw = Math.atan2(dx, dz); desiredX = dx; desiredZ = dz; primaryPlan = false;
    if (ramPhase === 1) { inp.heavy = true; ramPhase = 2; }
    else { inp.heavy = false; ramPhase = 0; }
    return true;
  }

  function finisherRisk(q) {
    if (!ctx.match || !ctx.match.state || ctx.match.state.mode !== 'teams') {
      const F = ctx.fighters;
      for (let i = 0; i < F.length; i++) {
        const o = F[i]; if (o === q || !enemy(o) || o.hp <= FIN_HP) continue;
        if (Math.hypot(o.b.x - q.b.x, o.b.z - q.b.z) < 4) return true;
      }
      return false;
    }
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) if (friendly(F[i]) && F[i].alive !== false && Math.hypot(F[i].b.x - q.b.x, F[i].b.z - q.b.z) < 10) return false;
    return countFoes(q.b.x, q.b.z, 4) > 1;
  }

  function handleFinisher(dt) {
    if (skill === 0) return false;      // novices never grab (section g), so they never finish
    if (!finTarget || !finishable(finTarget) || finTryT > 2) {
      finTarget = null; finTryT = 0;
      const F = ctx.fighters; let bd = 6.01;
      for (let i = 0; i < F.length; i++) {
        const q = F[i]; if (!finishable(q) || finisherRisk(q) || (q !== target && pressureOn(q) > 0)) continue;      // a low foe someone else is already on is not a reason for every bot near him to rush in
        const d = Math.hypot(q.b.x - f.b.x, q.b.z - f.b.z); if (d < bd) { bd = d; finTarget = q; }
      }
    }
    if (!finTarget || hazardOn || (underFire && incomingT < .3)) return false;
    finTryT += dt; target = finTarget; focus.set(f, target); observeTarget(); abortCombo();
    const dx = target.b.x - f.b.x, dz = target.b.z - f.b.z, d = Math.hypot(dx, dz);
    inp.yaw = Math.atan2(dx, dz); inp.pitch = 0; desiredX = desiredZ = 0; primaryPlan = false;
    if (d > 2.4) { if (safeTravel(dx, dz, Math.min(d - 1.9, 4))) { desiredX = dx; desiredZ = dz; } }
    else if (f.canFin === target.id && finGrabT <= 0) { inp.grab = true; finGrabT = .18; }
    worldMove(desiredX, desiredZ);
    return true;
  }

  function escapeFinisherRange() {
    if (f.hp > FIN_HP || f.status.rage > 0) return false;
    const F = ctx.fighters; let ax = 0, az = 0, close = false;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q) || finishable(q)) continue;
      const dx = f.b.x - q.b.x, dz = f.b.z - q.b.z, d = Math.hypot(dx, dz);
      if (d < 4.5) { const k = 1 / Math.max(.2, d); ax += dx * k; az += dz * k; close = true; }
    }
    if (!close) return false;
    meleeT = 0; abortCombo(); desiredX = ax; desiredZ = az; primaryPlan = hasLos && distance > 4.5;
    if (f.focus > 12) inp.guard = true;
    if (f.dashes > 0 && dashPulseT <= 0 && safeTravel(ax, az, 5.2) && openTravel(ax, az, 5.2)) { inp.dash = true; dashPulseT = .22; }
    return true;
  }

  function maybeEmote() {
    if (!f.alive || ctx.frozen) return false;
    if (emotePulse) {
      inp.emoteN = emotePick;
      if (emotePulse === 2) { inp.emote = true; emotePulse = 1; } else emotePulse = 0;
      return true;
    }
    if (emoteT > 0 || f.status.fly > 0 || !f.b.onGround || f.status.fin > 0 || f.status.finv > 0) return false;
    emoteT = 1;      // look again in a second, not every frame (the sight tests below are raycasts)
    let living = 0, near = false, seen = false;
    const F = ctx.fighters;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q)) continue; living++;
      if (Math.hypot(q.b.x - f.b.x, q.b.z - f.b.z) < 25) near = true;
      if (visiblePoint(q.b.x, q.b.y + 1, q.b.z)) seen = true;
    }
    const phase = ctx.match && ctx.match.state ? ctx.match.state.phase : 'fight';
    if ((phase === 'fight' && living > 0) || near || seen) return false;
    const g0 = ctx.arena.groundAt(f.b.x, f.b.z, f.b.y + 1), gx = ctx.arena.groundAt(f.b.x + .6, f.b.z, f.b.y + 1), gz = ctx.arena.groundAt(f.b.x, f.b.z + .6, f.b.y + 1);
    if (!Number.isFinite(g0) || !Number.isFinite(gx) || !Number.isFinite(gz) || Math.abs(gx - g0) > .12 || Math.abs(gz - g0) > .12) return false;
    emotePick = (Math.random() * 4) | 0; emotePulse = 2; emoteT = 20; return true;
  }

  function decideAction() {
    primaryPlan = false; specialAim = 0; shapeStyle = 0; aimMode = 0;
    if (!target && !assist && !feedZone) return;
    if (assist || feedZone) { primaryPlan = true; return; }
    if (comboRow || ramPhase || followStage) return;      // token edges own the attack buttons until this string is finished
    const impaired = impairedTarget();
    const advanced = Math.random() < ADVANCED[skill];
    const attackHold = f.hp < 40 && (target.status.mantle > 0 || target.status.mirror > 0);
    const meleeReach = reachOf(f.el, f.weapon, 0);

    if (healStayT > 0) { primaryPlan = hasLos && distance < 22; return; }
    const rs = f.status, rageNeed = EL[f.el].rage && EL[f.el].rage.need || 100, foes15 = countFoes(f.b.x, f.b.z, 13);      // 15 m in the brief; 13 keeps a foe that steps away during the press inside it
    if (f.rage >= rageNeed && rs.rage <= 0 && foes15 > 0 && rs.held <= 0 && rs.stun <= 0 && rs.frozen <= 0 && rs.down <= 0 && rs.fin <= 0 && rs.finv <= 0) {
      const g = ctx.arena.groundAt(f.b.x, f.b.z, f.b.y + 2), highGap = rs.fly > 0 && (!Number.isFinite(g) || f.b.y > g + 3);
      if (!highGap) { inp.rage = true; abortCombo(); return; }
    }
    meleeMode(advanced);
    if (grabFits() && Math.random() < ADVANCED[skill]) {
      inp.grab = true; lastGrab = 0; grabPlanT = .4; meleeT = 0; return;
    }
    if (meleeT > 0 && distance < meleeReach + .15 && hasLos && !attackHold) {
      if (startMeleeString()) return;
      primaryPlan = true; return;
    }
    if (techniqueFits()) return;
    if (!attackHold && f.ult >= 100 && f.cds.ult <= 0) {
      let useful = f.el === 'water' ? distance < 24 : f.el === 'wind' ? distance < 28 : distance < 32;
      if (f.el === 'storm') useful = distance <= 26 && hasLos && countLane(ox - f.b.x, oz - f.b.z, 30, 2.5) >= 1;
      else if (f.el === 'shade') useful = distance <= 30 && hasLos && ((target.hp < 70 && (impaired || distance < 12)) || target.hp < 45 || countFoes(ox, oz, 7) >= 2);      // round 4: fights end sooner (wrath, finishers), so a full meter is rare: judge any hurt foe in reach
      if (useful && (hasLos || f.el === 'fire' || f.el === 'earth' || f.el === 'wind')) { if (f.el === 'shade') aimMode = 2; inp.ult = true; return; }
    }
    if (skill >= 1 && distance >= 3 && distance <= 6 && hasLos && f.dashes > 0 && dashPulseT <= 0
        && (f.hp < 100 || target.hp < 100 || impaired)
        && safeTravel(ox - f.b.x, oz - f.b.z, 5.2) && openTravel(ox - f.b.x, oz - f.b.z, 5.2) && Math.random() < (skill >= 2 ? .18 : .12)) {
      inp.dash = true; dashPulseT = .22; ramPhase = 1; ramT = .3; lungeDash = true; return;      // the Heavy edge follows next frame: the controller queues the Ram during the dodge
    }
    if (!attackHold && f.cds.special <= 0 && f.focus >= EL[f.el].special.cost + reserve && advanced) {
      let fits = false;
      if (f.el === 'fire') fits = distance < 7.2;
      else if (f.el === 'water') fits = distance > 3 && distance < 26;
      else if (f.el === 'earth') fits = distance < 10.5 && target.b.onGround;
      else if (f.el === 'wind') fits = distance > 3 && distance < 16;
      else if (f.el === 'storm') fits = distance <= 5.5;
      else { fits = distance >= 6 && distance <= 16 && hasLos; if (fits) { aimMode = 5; meleeT = 3; } }
      if (fits) { inp.special = true; lastSpecial = 0; return; }
    }
    if (f.cds.shape <= 0 && f.focus >= EL[f.el].shape.cost + reserve && advanced && lastShape > 2.5) {
      let fits = false;
      if (f.el === 'fire') fits = distance < 17 && (closing > 1.5 || impaired || distance < 9);
      else if (f.el === 'water') fits = underFire || distance < 10 || f.hp < 55;
      else if (f.el === 'earth') {
        fits = underFire || (f.b.onGround && f.b.y < arenaBaseY + 2 && lastShape > 7) || distance < 11;
        shapeStyle = underFire || f.b.y >= arenaBaseY + 2 ? 2 : 1;
        if (shapeStyle === 1) specialAim = 1;
      } else if (f.el === 'wind') fits = distance < 15 || target.b.y > f.b.y + 1;
      else if (f.el === 'storm') {
        const speed = Math.hypot(target.b.vx, target.b.vz), st = target.status;
        fits = !attackHold && distance <= 30 && hasLos && (speed < 1.5 || st.guard > 0 || st.root > 0 || st.stun > 0 || st.frozen > 0
          || target.act === 'charge' || target.act === 'drain' || targetInCover());
        if (fits) aimMode = 2;
      } else {
        fits = (underFire && distance >= 12) || (distance <= 18 && (closing > 0 || impaired));
        if (fits && underFire && distance >= 12) {
          flightGoalX = (f.b.x + ox) * .5; flightGoalZ = (f.b.z + oz) * .5;
          const g = ctx.arena.groundAt(flightGoalX, flightGoalZ, Math.max(f.b.y, oy) + 4);
          flightGoalY = Number.isFinite(g) ? g : f.b.y; aimMode = 4;
        } else if (fits) aimMode = 2;
      }
      if (fits) { inp.shape = true; lastShape = 0; return; }
    }
    if (f.status.root <= 0 && f.cds.move <= 0 && f.focus >= EL[f.el].move.cost + reserve && advanced && lastMove > 1.4) {
      let fits = false;
      let dx = aimX - f.b.x, dz = aimZ - f.b.z;
      if (f.el === 'fire') fits = distance > 12;
      else if (f.el === 'water') fits = distance < 8 || hazardOn;
      else if (f.el === 'earth') fits = distance > 13;
      else if (f.el === 'wind') fits = distance > 9 || underFire;
      else if (f.el === 'storm') {
        const escape = (f.hp < 45 && distance < 5) || underFire || nearEdge;
        if (escape) {
          dx = nearEdge ? inwardX : f.b.x - ox; dz = nearEdge ? inwardZ : f.b.z - oz;
          const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          flightGoalX = f.b.x + dx * 12; flightGoalZ = f.b.z + dz * 12;
          const g = ctx.arena.groundAt(flightGoalX, flightGoalZ, f.b.y + 4); flightGoalY = Number.isFinite(g) ? g : f.b.y; aimMode = 4;
        } else { dx = ox - f.b.x; dz = oz - f.b.z; aimMode = 2; }
        fits = escape || (distance >= 9 && distance <= 14 && Math.abs(oy - f.b.y) < 1.5);
      } else {
        const escape = underFire || (f.hp < 45 && distance < 4);
        if (escape) {
          dx = nearEdge ? inwardX : f.b.x - ox; dz = nearEdge ? inwardZ : f.b.z - oz;
          const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          flightGoalX = f.b.x + dx * 10; flightGoalZ = f.b.z + dz * 10;
          const g = ctx.arena.groundAt(flightGoalX, flightGoalZ, f.b.y + 4); flightGoalY = Number.isFinite(g) ? g : f.b.y; aimMode = 4;
        } else { dx = ox - f.b.x; dz = oz - f.b.z; aimMode = 2; }
        fits = f.b.onGround && (escape || (distance >= 8 && distance <= 12));
      }
      const travel = moveRun;
      if (fits && safeTravel(dx, dz, travel) && openTravel(dx, dz, travel)) {
        inp.move = true; lastMove = 0; return;
      }
    }
    const mayArc = f.el === 'earth';
    if (!attackHold && !charging && f.cds.heavy <= 0 && f.focus >= EL[f.el].heavy.cost3 + reserve && (hasLos || mayArc)) {
      const favorable = impaired || distance > (f.el === 'fire' ? 9 : 11) || (f.el === 'wind' && nearestTargetCliff())
        || (f.el === 'storm' && countFoes(ox, oz, 8) >= 2) || (f.el === 'shade' && target.status.mark <= 0);
      if (favorable && Math.random() < ADVANCED[skill] * .72) { charging = true; chargeT = 0; inp.heavy = true; return; }
    }
    if (hasLos && !attackHold) {
      if (meleeT > 0) primaryPlan = distance < 2.3;
      else if (distance < meleeReach) primaryPlan = true;
      else if (skill === 0) primaryPlan = distance < 18 && Math.random() < (f.el === 'fire' ? .7 : .55);
      else if (f.el === 'fire') primaryPlan = distance < 18;
      else if (f.el === 'storm') primaryPlan = distance < 26 && Math.random() < ((target.status.wet > 0 || target.status.chill > 0) ? .98 : .82 + skill * .08);
      else primaryPlan = distance < 22 && Math.random() < (.72 + skill * .13);
    }
  }

  // ---- Master (skill 3), and Hard for READ[2] of blows, seen a little later: read the foe's blow while it winds up (f.act,
  // f.at, f.wind are on every fighter, as a human sees the animation) and answer it: a long windup in my reach is beaten by a
  // quicker blow of mine (a blow of 8+ cancels his), a short one is guarded, the Breaker is stepped out of, a grab is struck.
  // Returns 1 guard, 2 strike, 3 step back.
  const jabStaggers = MELEE[0].dmg * ((MELEE_EL[f.el] && MELEE_EL[f.el].dmg) || 1) >= 8;
  let reflexQ = null, parryWait = false, readQ = null, readAct = '', readOk = false;
  const reflexSee = REFLEX_SEE[skill], reads = READ[skill] > 0;
  function masterMelee() {
    reflexQ = null;
    if (f.status.fly > 0 || !f.b.onGround) return 0;
    const F = ctx.fighters; let best = null, rem = 9, bd = 0;
    for (let i = 0; i < F.length; i++) {
      const q = F[i]; if (!enemy(q) || !(STRIKE_ACT[q.act] || q.act === 'grab')) continue;
      const dx = f.b.x - q.b.x, dz = f.b.z - q.b.z, d = Math.hypot(dx, dz), lunges = q.act === 'lunge' || q.act === 'ram';
      if (d > (lunges ? 6.8 : 3.3) || d < .05 || Math.abs(q.b.y - f.b.y) > 1.8 || (dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)) / d < .45) continue;
      const r = (q.wind || 0) - q.at;
      if (q.at < reflexSee || r < -.03 || r >= rem) continue;      // a blow is seen reflexSee s after it starts, not on its first frame
      best = q; rem = r; bd = d;
    }
    if (!best) return 0;
    if (best !== readQ || best.act !== readAct) { readQ = best; readAct = best.act; readOk = READ[skill] >= 1 || Math.random() < READ[skill]; }      // one roll per blow (Master draws none: its random stream is as before)
    if (!readOk) return 0;
    reflexQ = best;
    const free = (f.act === 'idle' || f.act === 'guard') && f.cds.primary <= 0;
    const tough = best.act === 'ram' || best.status.armor > 0 || best.status.rage > 0;
    const myReach = reachOf(f.el, f.weapon, 0) + .1;
    if (best.act === 'grab') return free && rem > .1 && bd < myReach ? 2 : 3;
    if (free && jabStaggers && !tough && rem > .12 && bd < myReach) return 2;
    if (best.act === 'breaker') return 3;
    return 1;
  }

  function masterReflex() {
    const r = masterMelee();
    if (!r) return false;
    const q = reflexQ, ax = f.b.x - q.b.x, az = f.b.z - q.b.z;
    abortCombo(); ramPhase = 0; charging = false; chargeT = 0; palmPending = false; primaryPlan = false; evadeT = 0;
    inp.yaw = Math.atan2(-ax, -az); inp.pitch = 0; desiredX = desiredZ = 0;
    if (r === 1) { guardT = Math.max(guardT, (q.wind || 0) - q.at + .08); inp.guard = true; }
    else if (r === 2) { guardT = 0; inp.primary = true; meleeT = Math.max(meleeT, 1); }
    else {
      guardT = 0; desiredX = ax; desiredZ = az;
      if (f.dashes > 0 && dashPulseT <= 0 && safeTravel(ax, az, 5.2) && openTravel(ax, az, 5.2)) { inp.dash = true; dashPulseT = .22; }
    }
    if (nearEdge && r !== 2) { desiredX = inwardX; desiredZ = inwardZ; }
    worldMove(desiredX, desiredZ);
    return true;
  }

  function pressing() {
    return inp.mx || inp.mz || inp.jump || inp.dash || inp.primary || inp.heavy || inp.shape || inp.move || inp.special || inp.ult
      || inp.t1 || inp.t2 || inp.t3 || inp.t4 || inp.grab || inp.guard || inp.rage || inp.emote;
  }

  // the direction a dodge pressed now would take (player.js startSelf: the stick in the frame of the look yaw, else forward)
  function dashSafe() {
    const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw), ml = Math.hypot(inp.mx, inp.mz);
    const dx = ml > .2 ? -(inp.mx * cy + inp.mz * sy) : sy, dz = ml > .2 ? inp.mx * sy - inp.mz * cy : cy;
    return safeTravel(dx, dz, 5.2) && openTravel(dx, dz, 5.2);
  }

  function update(dt) {
    think(dt);
    if (inp.dash && !dashSafe()) inp.dash = false;      // last word on every dodge, whichever plan pressed it: a dodge runs ~5 m and cannot be steered
    const st = f.status;
    if (!f.alive || ctx.frozen || !target || !enemy(target) || pressing() || st.held > 0 || st.frozen > 0 || st.stun > 0 || st.down > 0 || st.hold > 0) { quietT = 0; return; }
    if ((quietT += dt) < 1.5) return;
    quietT = 0;      // watchdog: whatever plan left it standing is dropped and it walks at the foe (or round it, when on top of it)
    flightKind = 0; flightPhase = 0; charging = false; chargeT = 0; channelT = 0; channelTarget = null; palmPending = false;
    const dx = target.b.x - f.b.x, dz = target.b.z - f.b.z;
    if (nearEdge) worldMove(inwardX, inwardZ);
    else if (Math.hypot(dx, dz) > 1.5) { if (safeTravel(dx, dz, 2)) worldMove(dx, dz); else if (routeOn) worldMove(routeX - f.b.x, routeZ - f.b.z); }
    else worldMove(dz * strafe || 1, -dx * strafe);
  }

  function pickLotus() {
    const L = ctx.lotus;
    if (!L || !L.nearestReady || skill === 0 || !f.alive || propClock < lotusPause) { lotusOn = false; return; }
    const hurt = f.hp < (lotusOn ? 90 : LOTUS_BELOW[skill]);      // keep walking until mostly healed, so a lotus is not abandoned at the first +1
    if (!hurt || (target && distance < (lotusOn ? 4 : 6)) || f.status.fly > 0) { lotusOn = false; return; }
    const p = L.nearestReady(f.b.x, f.b.z, 40);
    if (!p || Math.abs(p.y - f.b.y) > 4) { lotusOn = false; return; }
    if (!lotusOn) { lotusOn = true; lotusSince = propClock; }
    else if (propClock - lotusSince > 20) { lotusOn = false; lotusPause = propClock + 15; return; }      // stuck behind something: give up for a while
    lotusX = p.x; lotusZ = p.z;
    if (propClock >= lotusRouteT) {      // round walls and moats by the walk map, like a far foe; in a clear lane walk straight
      lotusRouteT = propClock + .4;
      const dx = lotusX - f.b.x, dz = lotusZ - f.b.z, d = Math.hypot(dx, dz);
      lotusRoute = d > 2.5 && !routeClear(dx, dz, d, p.y) && bfsRoute(lotusX, lotusZ);
      if (lotusRoute) { lotusWX = wayX; lotusWZ = wayZ; }
    }
  }

  function think(dt) {
    resetButtons(); lungeDash = false;
    refreshProps(); propClock += dt; comboCooldown -= dt; finGrabT -= dt; emoteT -= dt; routeT -= dt; blindT = target && !hasLos ? blindT + dt : 0;
    lastShape += dt; lastMove += dt; lastSpecial += dt; lastGrab += dt;
    lastT1 += dt; lastT2 += dt; lastT3 += dt; lastT4 += dt; lastTechnique += dt; lockT += dt;
    dashPulseT -= dt; jumpPulseT -= dt; flightCooldown -= dt; grabPlanT -= dt; blockT -= dt;
    if (f.status.fin > 0 || f.status.finv > 0) { inp.mx = inp.mz = 0; abortCombo(); return; }
    if (maybeEmote()) { inp.mx = inp.mz = 0; return; }
    if (!f.alive || ctx.frozen) {
      inp.mx = inp.mz = 0; charging = false; chargeT = 0; flightKind = flightPhase = 0; lastHp = f.hp; return;
    }

    const hardHit = lastHp - f.hp >= 8; lastHp = f.hp;
    if (hardHit) { channelT = 0; channelTarget = null; }
    // edges: a fresh scan whenever the bot has moved 0.35 m, or every sixth frame (every second one in the air). 16 ground
    // probes per scan were half the bot's cost with six bots; the near probe is 1 m out, so a 0.35 m old answer still holds
    if (++edgeAge >= (f.b.onGround ? 6 : 2) || Math.abs(f.b.x - edgeX) + Math.abs(f.b.z - edgeZ) > .35) { scanEdges(); edgeAge = 0; edgeX = f.b.x; edgeZ = f.b.z; }
    motionSampleT += dt;
    routeSampleT += dt;
    if (routeSampleT >= 2) {
      routeSampleT -= 2;
      routeStall = routeOn && Math.hypot(f.b.x - routeSampleX, f.b.z - routeSampleZ) < 1;
      routeSampleX = f.b.x; routeSampleZ = f.b.z;
    }
    if (f.b.onGround && (inp.mx || inp.mz)) pushT += dt;      // last frame's stick: the input this sample's motion came from
    if (motionSampleT >= 1) {
      motionSampleT -= 1;
      const moved = Math.hypot(f.b.x - motionX, f.b.z - motionZ), st = f.status;
      if (motionReady && target && st.held <= 0 && st.frozen <= 0 && st.stun <= 0 && st.down <= 0 && st.root <= 0 && channelT <= 0 && moved < .35) stallT += pushT > .8 ? 2 : 1;      // walking into a wall (swarga's Airavata plinth) sidesteps after one second, standing still after two
      else { stallT = 0; if (moved > 1.5) stallRepeat = false; }
      pushT = 0;
      motionX = f.b.x; motionZ = f.b.z; motionReady = true;
      if (stallT >= 2 && master) {      // Master: every one of the eight ways is tried (a post beside a terrace wall closes the three above), the
        let best = -9, bx = 0, bz = 0;      // one nearest the foe (or the route) that is ground and free of boxes wins; a repeat stall turns further
        const gx = routeOn ? routeX - f.b.x : target ? target.b.x - f.b.x : arenaCenterX - f.b.x, gz = routeOn ? routeZ - f.b.z : target ? target.b.z - f.b.z : arenaCenterZ - f.b.z, gl = Math.hypot(gx, gz) || 1;
        for (let i = 0; i < 8; i++) {
          const dx = CLIFF_DX[i], dz = CLIFF_DZ[i];
          let score = (dx * gx + dz * gz) / gl + Math.random() * .6;
          if (stallRepeat && dx * unstickX + dz * unstickZ > .5) score -= 2;
          if (score > best && clearWay(dx, dz, 2.5)) { best = score; bx = dx; bz = dz; }
        }
        if (best > -9) { unstickX = bx; unstickZ = bz; unstickT = 1.1; stallRepeat = true; }
        else if (jumpPulseT <= 0 && f.b.onGround) { inp.jump = true; jumpPulseT = .3; }
        stallT = 0;
      } else if (stallT >= 2) {      // blocked: first the way the arena opens, then either side of the foe's line; each must be ground AND free of boxes
        let dx = arenaCenterX - f.b.x, dz = arenaCenterZ - f.b.z;
        if (!clearWay(dx, dz, 3)) { dx = target ? target.b.z - f.b.z : inwardZ; dz = target ? f.b.x - target.b.x : -inwardX; }
        if (!clearWay(dx, dz, 3)) { dx = -dx; dz = -dz; }
        if (clearWay(dx, dz, 3)) { unstickX = dx; unstickZ = dz; unstickT = 1.25; }
        else if (jumpPulseT <= 0 && f.b.onGround) { inp.jump = true; jumpPulseT = .3; }      // boxed in: a jump lets the controller mantle out
        stallT = 0;
      }
    }
    strafeT -= dt;
    if (strafeT <= 0) { strafe = -strafe; strafeT = .55 + Math.random() * (1.3 - skill * .2); }
    wanderT -= dt;
    if (wanderT <= 0) {
      wanderT = .8 + Math.random() * 1.2;
      errYawGoal = (Math.random() * 2 - 1) * error;
      errPitchGoal = (Math.random() * 2 - 1) * error * .42;
    }
    const ek = Math.min(1, dt * 1.5);
    errYaw += angleDelta(errYawGoal, errYaw) * ek; errPitch += (errPitchGoal - errPitch) * ek;

    if (channelT > 0) {
      if (!channelTarget || !enemy(channelTarget) || hardHit) { channelT = 0; channelTarget = null; }
      else { target = channelTarget; observeTarget(); aimMode = 5; inp.t1 = true; channelT -= dt; }
    }
    decideT -= dt;
    if (decideT <= 0) {
      decideT += reaction;
      if (decideT <= 0) decideT = reaction;
      if (channelT <= 0) chooseTarget(); focus.set(f, target || null); observeTarget(); scanTeamOptions(); scanThreats(); if (routeT <= 0 || routeStall || (routeOn && Math.hypot(routeX - f.b.x, routeZ - f.b.z) < 1.2)) { routeT = .4; selectRoute(); }      // routing probes a dozen long lanes: twice a second is plenty
      if (underFire && Math.random() > NOTICE[skill]) { underFire = false; incomingT = 99; }
      considerFlight(); pickLotus();
      if (!charging && channelT <= 0 && flightKind <= 0 && f.status.hold <= 0) decideAction();
    } else if (target) {
      distance = Math.hypot(ox - f.b.x, oz - f.b.z);
    }
    updateMeleeState(dt);

    if (f.status.held > 0 || f.status.frozen > 0 || f.status.stun > 0 || f.status.down > 0) {
      charging = false; chargeT = 0; palmPending = false; primaryPlan = false; channelT = 0; channelTarget = null;
      if (nearEdge && f.status.held <= 0) worldMove(inwardX, inwardZ); else { inp.mx = 0; inp.mz = 0; }
      return;
    }
    if (f.status.hold > 0) {
      charging = false; chargeT = 0; primaryPlan = false; palmPending = false;
      desiredX = nearEdge ? inwardX : 0; desiredZ = nearEdge ? inwardZ : 0;
      throwPlan(); worldMove(desiredX, desiredZ); return;
    }

    if (reads && !lavaDanger && masterReflex()) return;      // a blow winding up at me (once read) outranks every plan
    if (handleFinisher(dt)) return;
    // a foe turtling in reach: the Breaker at once (not only at the next decision tick: a guard lasts about half a second)
    if (skill > 0 && !comboRow && !followStage && !ramPhase && target && target.status.guard > 0 && distance < 2.6 && hasLos && f.b.onGround
        && !STRIKE_ACT[f.act] && COMBO.breaker) {
      const i = breakerIndex(target);
      if (propClock - breakerAt[i] >= 1.5) { breakerAt[i] = propClock; queueCombo(COMBO.breaker); }
    }

    if (ramPhase && handleRam(dt)) { worldMove(desiredX, desiredZ); return; }
    if (comboRow && playCombo(dt)) { worldMove(desiredX, desiredZ); return; }
    if (followStage && nearEdge && f.b.onGround) abortCombo();      // the follow-up never walks a bot off a ledge after its foe
    if (followStage && followLauncher(dt)) {
      const tx = target ? target.b.x - f.b.x : 0, tz = target ? target.b.z - f.b.z : 0;
      if (target && (!f.b.onGround || safeTravel(tx, tz, 2))) worldMove(tx, tz); else worldMove(0, 0);
      return;
    }

    if (channelT > 0 && channelTarget) { target = channelTarget; observeTarget(); aimMode = 5; inp.t1 = true; }
    setAim(charging ? 'heavy' : 'primary');
    const aimLos = weakPropShot || visiblePoint(aimX, aimY, aimZ);
    if (target && f.hp < 40 && (target.status.mantle > 0 || target.status.mirror > 0)) {
      charging = false; chargeT = 0; inp.heavy = false; primaryPlan = false; palmPending = false;
    }
    if (charging) {
      chargeT += dt; inp.heavy = true; primaryPlan = false;
      if (chargeT >= 1.08 && f.charge >= .96 && (f.el === 'earth' || aimLos)) { inp.heavy = false; charging = false; chargeT = 0; }
      else if (chargeT > 1.45 && f.charge <= 0) { inp.heavy = false; charging = false; chargeT = 0; }
      else if (master && chargeT > 1.6 && !aimLos) { inp.heavy = false; charging = false; chargeT = 0; }      // the foe went behind cover: let go rather than stand charging for good
    }
    chooseMovement();
    escapeFinisherRange();
    let lotusWalking = false;      // walking to a lotus with no foe close: a narrow bridge or a rim is walked (safeTravel checks the ground ahead), not backed away from
    if (lotusOn && !hazardOn && evadeT <= 0 && !underFire && !charging && channelT <= 0 && f.status.root <= 0) {
      const lx = (lotusRoute ? lotusWX : lotusX) - f.b.x, lz = (lotusRoute ? lotusWZ : lotusZ) - f.b.z;
      if (safeTravel(lx, lz, 2)) { desiredX = lx; desiredZ = lz; lotusWalking = true; }
    }
    if (channelT > 0) { desiredX = 0; desiredZ = 0; primaryPlan = false; inp.t1 = true; }
    const w = f.b.wall;
    if (w && f.b.onGround && jumpPulseT <= 0 && f.status.root <= 0 && channelT <= 0 && (desiredX || desiredZ)
        && w.y1 - f.b.y > .42 && w.y1 - f.b.y < 1.5 && Math.hypot(f.b.vx, f.b.vz) < 1) { inp.jump = true; jumpPulseT = .5; }
    if (unstickT > 0) {
      unstickT -= dt;
      if (!safeTravel(unstickX, unstickZ, 2)) unstickT = 0;      // the sidestep checked 3 m of ground but runs ~8: stop where the ground ends (round 4: mandir's kund edge)
      else if (f.status.root <= 0 && channelT <= 0) { desiredX = unstickX; desiredZ = unstickZ; }
    }
    if (grabPlanT > 0 && target) {
      const gx = target.b.x - f.b.x, gz = target.b.z - f.b.z, gd = Math.hypot(gx, gz);
      inp.yaw = Math.atan2(gx, gz); inp.pitch = 0;
      if (gd > 1.7) { desiredX = gx; desiredZ = gz; } else { desiredX = 0; desiredZ = 0; }
      primaryPlan = false;
    }
    if (hardHit && f.status.fly > 0) flightKind = 5;
    if (flightControl(dt)) return;

    if (lungeT > 0 && f.act !== 'dash' && f.act !== 'thrust' && target && distance < 6.7) {
      primaryPlan = true; meleeT = Math.max(meleeT, 1.2);
    }
    if (palmPending && !charging) {
      primaryPlan = false;
      if (palmPulse > 0) { palmPulse -= dt; inp.heavy = true; }
      else if (f.act === 'idle' && f.cds.heavy <= 0 && f.focus >= EL[f.el].heavy.cost && target && distance < 2.3) {
        palmPending = false; palmPulse = .1; inp.heavy = true;
      }
    } else if (palmPulse > 0) {
      palmPulse -= dt; inp.heavy = palmPulse > 0;
    }
    if (hazardOn) {
      desiredX = hazardX; desiredZ = hazardZ;
      if (lavaDanger) {      // only lava drops every plan: a cloud, a gate's grasp or a burn is walked out of while still fighting
        abortCombo();
        primaryPlan = false; charging = false; inp.heavy = false;
        inp.shape = inp.special = inp.ult = inp.t1 = inp.t2 = inp.t3 = inp.t4 = inp.move = false; channelT = 0; channelTarget = null;
      }
    }
    if (dangerJump && jumpPulseT <= 0 && (f.b.onGround || (skill > 0 && f.b.vy < 5.5))) { inp.jump = true; jumpPulseT = .18; dangerJump = false; }
    if (master && underFire) {      // a shot met with the guard raised just before it lands goes back (player.js: guard < 0.22 s): wait for it
      incomingT -= dt;
      const l = Math.hypot(incomingX, incomingZ) || 1, front = -(incomingX * Math.sin(f.yaw) + incomingZ * Math.cos(f.yaw)) / l > .35;
      parryWait = front && !charging && f.status.fly <= 0 && f.status.root <= 0;
      if (parryWait && incomingT <= .13) { guardT = Math.max(guardT, .2); underFire = false; incomingT = 99; }
    } else parryWait = false;
    if (underFire && incomingT <= .35 && !parryWait) {
      abortCombo();
      const l = Math.hypot(incomingX, incomingZ) || 1;
      let sx = incomingZ / l, sz = -incomingX / l;
      if (!safeTravel(sx, sz, 4)) { sx = -sx; sz = -sz; }
      evadeX = sx; evadeZ = sz; evadeT = .34;
      const windCounter = f.el === 'wind' && skill >= 2 && enough('t3') && lastT3 > 4
        && safeTravel(ox - f.b.x, oz - f.b.z, 7);
      const reflect = skill >= 2 && Math.random() < .34;
      if (windCounter) { inp.t3 = true; lastT3 = lastTechnique = 0; }
      else if (f.dashes > 0 && !reflect && dashPulseT <= 0 && safeTravel(sx, sz, 5.2) && openTravel(sx, sz, 5.2)) { inp.dash = true; dashPulseT = .22; lungeDash = false; }
      else if (!reflect || incomingT < .2) { guardT = reflect ? .2 : .45; }
    }
    if (evadeT > 0) { evadeT -= dt; desiredX = evadeX; desiredZ = evadeZ; }
    if (f.status.mark > 0 && (underFire || distance < 5)) guardT = Math.max(guardT, .3);
    if (guardT > 0) { guardT -= dt; inp.guard = true; primaryPlan = false; inp.heavy = false; }
    if (nearEdge && !lotusWalking && f.status.down <= 0 && f.status.stun <= 0) {
      if (unstickT > 0 && f.status.root <= 0) { desiredX = unstickX; desiredZ = unstickZ; }      // a column on the inward line: the sidestep (clearWay checked its ground) wins, or the bot pushes into the column for good
      else { desiredX = inwardX; desiredZ = inwardZ; }
      inp.move = false; if (EL[f.el].t3 && EL[f.el].t3.self) inp.t3 = false; primaryPlan = false;
      const outward = -(f.b.vx * inwardX + f.b.vz * inwardZ);
      if (f.dashes > 0 && outward > 2 && dashPulseT <= 0 && openTravel(inwardX, inwardZ, 5.2)) {      // a dash runs ~5 m: only if that much ground lies inward
        inp.yaw = Math.atan2(inwardX, inwardZ); inp.dash = true; dashPulseT = .22; lungeDash = false;
      }
      if (!f.b.onGround && skill > 0 && f.b.vy < -3 && flightKind <= 0) considerFlight();
      if (flightControl(dt)) return;
    }
    if (inp.move) {
      const travel = moveRun;
      let mx = Math.sin(inp.yaw), mz = Math.cos(inp.yaw);
      if (f.el === 'wind') { mx = aimX - f.b.x; mz = aimZ - f.b.z; desiredX = mx; desiredZ = mz; }
      if (!safeTravel(mx, mz, travel) || !openTravel(mx, mz, travel)) inp.move = false;
    }
    if (f.status.root > 0) {
      desiredX = desiredZ = 0; inp.dash = false; inp.move = false;
      if (EL[f.el].t3 && EL[f.el].t3.self) inp.t3 = false;
      if (underFire || f.status.mark > 0) inp.guard = true;
    }
    if (primaryPlan && !charging && palmPulse <= 0 && guardT <= 0 && aimLos) inp.primary = true;
    if (skill === 0 && !f.b.onGround && target && target.b && !target.b.onGround) inp.primary = false;      // a novice never starts air strikes (the controller makes any Strike with both aloft one)
    if (skill === 0) { if (!f.b.onGround) inp.heavy = s0Held; s0Held = !!inp.heavy; }      // nor a Meteor: in the air a novice neither starts nor lets go of a Heavy (a tap there is the spike), it waits to land
    if (lungeDash && inp.dash && target) { desiredX = ox - f.b.x; desiredZ = oz - f.b.z; }      // a dash goes where the stick points: aim it at the foe it was checked toward
    if ((inp.move && moveSteer > 0) || (inp.t3 && f.el === 'shade')) { moveLockT = inp.t3 ? EL.shade.t3.self.dur + .25 : moveSteer; moveLockYaw = inp.yaw; }      // the extra quarter covers the controller's input buffer before the ride begins
    else if (moveLockT > 0) { moveLockT -= dt; inp.yaw = moveLockYaw; }
    worldMove(desiredX, desiredZ);
  }

  return { update };
}
