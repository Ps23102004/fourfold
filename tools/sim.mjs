// @ts-nocheck -- this plain-JS harness deliberately assembles mutable runtime records from several modules.
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArena as createMandir } from '../public/js/arena.js';
import { createArena as createSwarga } from '../public/js/arena-swarga.js';
import { createArena as createNaraka } from '../public/js/arena-naraka.js';
import { createArena as createKailash } from '../public/js/arena-kailash.js';
import { createArena as createSamudra } from '../public/js/arena-samudra.js';
import { createSpells } from '../public/js/spells.js';
import { createMatch } from '../public/js/match.js';
import { newFighter, attachController } from '../public/js/player.js';
import { createBot, navFor } from '../public/js/bot.js';
import { createLotus } from '../public/js/lotus.js';
import { raycast } from '../public/js/physics.js';
import { COMBOS, EL, MELEE } from '../public/js/elements.js';

const DT = 1 / 60;
const SLOT_NAMES = ['primary', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4'];
const BUTTONS = ['jump', 'dash', 'primary', 'kick', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4', 'grab', 'guard', 'rage', 'emote'];
const IDLE_LIMIT = 1.5;      // a free bot with a living foe that neither moves nor presses anything for this long is "idle"
const COMBO_K = new Array(MELEE.length).fill(null);
for (let i = 0; i < COMBOS.length; i++) COMBO_K[COMBOS[i].k] = COMBOS[i];
const BUSY_ACT = new Set(MELEE.map((m) => m.act));
for (const el in EL) if (EL[el].combo && EL[el].combo.sig) BUSY_ACT.add(EL[el].combo.sig.act);

function pressing(inp) {
  if (inp.mx || inp.mz) return true;
  for (let i = 0; i < BUTTONS.length; i++) if (inp[BUTTONS[i]]) return true;
  return false;
}
const noop = () => {};
const hud = { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop };
const sfx = { play: noop };
const fx = { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop };
const ARENA_FACTORIES = { mandir: createMandir, swarga: createSwarga, naraka: createNaraka, kailash: createKailash, samudra: createSamudra };
const arenaCache = Object.create(null);

function arenaFor(id) {
  const make = ARENA_FACTORIES[id];
  assert.ok(make, `unknown arena ${id}`);
  if (!arenaCache[id]) {
    const scene = new THREE.Scene();
    arenaCache[id] = { scene, arena: make(scene, null) };
  }
  return arenaCache[id];
}

export function prepareArena(id = 'mandir') {
  return arenaFor(id).arena;
}

function rngFor(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function finiteRecord(record, where) {
  for (const key in record) {
    const value = record[key];
    if (typeof value === 'number') assert.ok(Number.isFinite(value), `${where}.${key} is ${value}`);
  }
}

function validateState(ctx, seed, frame) {
  for (let i = 0; i < ctx.fighters.length; i++) {
    const f = ctx.fighters[i], tag = `seed ${seed} frame ${frame} fighter ${f.id}`;
    finiteRecord(f, tag); finiteRecord(f.b, `${tag}.b`); finiteRecord(f.status, `${tag}.status`);
    finiteRecord(f.env, `${tag}.env`); finiteRecord(f.cds, `${tag}.cds`); finiteRecord(f.input, `${tag}.input`);
  }
  const groups = [ctx.spells.shots, ctx.spells.zones, ctx.spells.constructs];
  const names = ['shot', 'zone', 'construct'];
  for (let g = 0; g < groups.length; g++) {
    const list = groups[g];
    for (let i = 0; i < list.length; i++) finiteRecord(list[i], `seed ${seed} frame ${frame} ${names[g]} ${i}`);
  }
}

function bump(record, key, amount = 1) {
  record[key] = (record[key] || 0) + amount;
}

function standingInLava(arena, q) {
  const list = arena.lava;
  if (!q.alive || q.status.fly > 0 || !Array.isArray(list) || !list.length) return false;
  const x = q.b.x, z = q.b.z, y = q.b.y;
  for (let i = 0; i < list.length; i++) {
    const h = list[i];
    if (!h || x <= h.x0 || x >= h.x1 || z <= h.z0 || z >= h.z1) continue;
    const g = arena.groundAt ? arena.groundAt(x, z, y + .6) : y;
    if (Number.isFinite(g) && g < h.y + .35 && y < h.y + .35 && y > h.y - 3) return true;
  }
  return false;
}

function hasLivingEnemy(ctx, q) {
  for (let i = 0; i < ctx.fighters.length; i++) {
    const o = ctx.fighters[i];
    if (o !== q && o.alive && (ctx.match.state.mode !== 'teams' || o.team !== q.team)) return true;
  }
  return false;
}

function fighterIndex(ctx, q) {
  for (let i = 0; i < ctx.fighters.length; i++) if (ctx.fighters[i] === q) return i;
  return -1;
}

function fighterByNum(ctx, num) {
  for (let i = 0; i < ctx.fighters.length; i++) if (ctx.fighters[i].num === num) return ctx.fighters[i];
  return null;
}

function foesWithin(ctx, q, radius, time = 0, koAt = null) {
  let n = 0;
  for (let i = 0; i < ctx.fighters.length; i++) {
    const o = ctx.fighters[i];
    if (o !== q && (o.alive || (koAt && time - koAt[i] < .5)) && (ctx.match.state.mode !== 'teams' || o.team !== q.team)
        && Math.hypot(o.b.x - q.b.x, o.b.z - q.b.z) <= radius) n++;
  }
  return n;
}

function wallDetail(arena, q, colProps) {
  const C = arena.colliders || []; let best = null, bd = Infinity;
  for (let i = 0; i < C.length; i++) {
    const c = C[i]; if (c.off || c.y1 <= q.b.y + .3 || c.y0 >= q.b.y + 1.8) continue;      // the floor under him is not the wall in front
    const dx = q.b.x < c.x0 ? c.x0 - q.b.x : q.b.x > c.x1 ? q.b.x - c.x1 : 0;
    const dz = q.b.z < c.z0 ? c.z0 - q.b.z : q.b.z > c.z1 ? q.b.z - c.z1 : 0, d = Math.hypot(dx, dz);
    if (d < bd) { bd = d; best = c; }
  }
  const p = best ? colProps.get(best) : null;
  return best ? { distance: bd, collider: { x0: best.x0, x1: best.x1, z0: best.z0, z1: best.z1, y1: best.y1 }, prop: p ? { id: p.id, kind: p.kind, stage: p.stage, hp: p.hp } : null } : null;
}

export function mergeCounts(into, from) {
  for (const key in from) bump(into, key, from[key]);
  return into;
}

export function runMatch(options = {}) {
  const seed = Number.isFinite(options.seed) ? options.seed | 0 : 1;
  const arenaId = typeof options.arena === 'string' ? options.arena : 'mandir';
  const built = arenaFor(arenaId), scene = built.scene, arena = built.arena;
  const els = options.els || ['fire', 'earth'];
  assert.ok(Array.isArray(els) && els.length >= 1 && els.length <= 6, 'runMatch requires 1..6 fighters');
  const skills = options.skills || els.map(() => 1);
  assert.equal(skills.length, els.length, 'skills must have one entry per fighter');
  const mode = options.mode || (els.length === 1 ? 'trial' : els.length === 2 ? 'duel' : els.length === 3 || els.length === 5 ? 'ffa' : 'teams');
  const maxSeconds = Number.isFinite(options.maxSeconds) ? options.maxSeconds : 154;
  const trace = !!options.trace, validate = options.validate !== false;
  const practice = !!options.practice, primeUlt = !!options.primeUlt;
  const oldRandom = Math.random;
  Math.random = rngFor(seed);
  let time = 0, frame = 0, nextTrace = 0, koCount = 0, selfRingouts = 0, friendlyDamage = 0, stuckSeconds = 0, livingBotSeconds = 0;
  let wallPushSeconds = 0, botWallMs = 0, lotusTakes = 0, lotus = null;
  const nF = els.length, damageBy = Object.create(null), counts = Object.create(null);
  const prevDash = new Array(nF).fill(false), prevGuard = new Array(nF).fill(false), prevJump = new Array(nF).fill(false), prevGrab = new Array(nF).fill(false);
  const prevFly = new Array(nF).fill(false), flyFocus0 = new Float64Array(nF), lastDamageKind = new Array(nF).fill(null);
  const lastDamageAt = new Float64Array(nF), lastLavaAt = new Float64Array(nF), idleT = new Float64Array(nF), prevFin = new Float64Array(nF);
  const prevAct = new Array(nF).fill(''), wallHold = new Float64Array(nF), idleLog = [], wallPushLog = [];
  const koAt = new Float64Array(nF); koAt.fill(-99);
  // gang-up measurement: damage each fighter takes, its living seconds, its first knock-out, and every .5 s how many living
  // foes are on it (one that hit it in the last second, or one facing it within 15 degrees and 18 m)
  const dmgTaken = new Float64Array(nF), aliveSec = new Float64Array(nF), firstKO = new Float64Array(nF).fill(-1);
  const hitAt = new Float64Array(nF * nF).fill(-99), onHist = Array.from({ length: nF }, () => new Array(nF).fill(0));
  let nextPressure = .5;
  lastDamageAt.fill(-99); lastLavaAt.fill(-99);
  let idleMax = 0;
  const stuckX = new Float64Array(els.length * 5), stuckY = new Float64Array(els.length * 5), stuckZ = new Float64Array(els.length * 5);
  let sampleSecond = 0;
  const koLog = [], colProps = new Map(), D = arena.destruct;
  if (D && Array.isArray(D.list)) for (let i = 0; i < D.list.length; i++) {
    const p = D.list[i], C = Array.isArray(p.cols) ? p.cols : [];
    for (let j = 0; j < C.length; j++) colProps.set(C[j], p);
  }
  if ('now' in arena) arena.now = null;      // the arenas' optional shared clock is a number or null, never a function

  const net = {
    id: 'host', isHost: () => true, count: () => els.length, now: () => time,
    ev: (t) => { if (t === 'lotus') lotusTakes++; }, setRoom: noop,
  };
  const ctx = {
    scene, cam: null, net, arena, fx, sfx, hud, now: () => time,
    fighters: [], me: null, frozen: false, spells: null, match: null,
    setBots: noop,
    freeze(on) { ctx.frozen = !!on; },
    respawn(q, index) { q.respawn(arena.spawns[((index | 0) % arena.spawns.length + arena.spawns.length) % arena.spawns.length]); },
    onKO(q, by) {
      koCount++;
      if (!by) selfRingouts++;
      const ringout = q.b.y < arena.killY;
      const qi = fighterIndex(ctx, q), lava = !ringout && (standingInLava(arena, q) || time - (lastLavaAt[qi] ?? -99) <= 1.5);
      bump(counts, ringout ? 'death.ringout' : lava ? 'death.lava' : 'death.foe');
      const kind = by && time - (lastDamageAt[qi] ?? -99) < 6 ? lastDamageKind[qi] || null : null;
      if (kind === 'throw') bump(counts, 'ko.throw');
      if (kind === 'finisher') bump(counts, 'fin.ko');
      koLog.push({ victim: q.id, by: by || null, kind, time });
      if (qi >= 0) { koAt[qi] = time; if (firstKO[qi] < 0) firstKO[qi] = time; }
    },
    onThaw: noop,
  };
  ctx.spells = createSpells(ctx);
  ctx.match = createMatch(ctx);
  if (options.lotus) lotus = ctx.lotus = createLotus(ctx);      // health lotuses and regeneration, as in the game (off by default: the tuned bot levels were measured without them)
  ctx.spells.clear(); arena.destruct?.reset?.(); arena.resetBreakables?.();
  if (D && Array.isArray(D.list)) for (let i = 0; i < D.list.length; i++) assert.ok(!D.list[i].broken && D.list[i].stage === 0, `${arenaId} prop ${i} was not whole at match start`);
  arena.update?.(0, 0, ctx.fighters);

  try {
    for (let i = 0; i < els.length; i++) {
      assert.ok(EL[els[i]], `unknown element ${els[i]}`);
      const q = newFighter({ id: `bot${i}`, num: 6 + i, name: `${els[i]}-${skills[i]}`, el: els[i], bot: true });
      if (options.weapons && options.weapons[i]) q.weapon = options.weapons[i];      // ROUND8: a weapon per fighter (null / omitted: none, the tuned baseline)
      ctx.fighters.push(q); attachController(ctx, q);
      const originalHurt = q.hurt;
      q.hurt = (dmg, kx, ky, kz, info = {}) => {
        if (info.by) { lastDamageKind[i] = String(info.kind || '?'); lastDamageAt[i] = time; }
        if (info.breakGuard > 0) bump(counts, 'combo.breaker.vsGuard');
        const before = q.hp, result = originalHurt(dmg, kx, ky, kz, info), dealt = Math.max(0, before - q.hp);
        if (dealt > 0 && info.by) {
          bump(damageBy, info.by, dealt); dmgTaken[i] += dealt;
          for (let j = 0; j < ctx.fighters.length; j++) if (ctx.fighters[j].id === info.by) { hitAt[i * nF + j] = time; break; }
          bump(counts, 'dmg.' + String(info.by) + '.' + String(info.kind || '?'), dealt);      // damage by attacker and kind, for balance work
          let attacker = null;
          for (let j = 0; j < ctx.fighters.length; j++) if (ctx.fighters[j].id === info.by) { attacker = ctx.fighters[j]; break; }
          if (attacker && ctx.match.state.mode === 'teams' && attacker.team === q.team) friendlyDamage += dealt;
        }
        return result;
      };
      q.onRespawn = () => { if (primeUlt) q.ult = 100; };
    }
    const make = options.createBot || createBot;      // a different bot module can be passed in to compare against the current one
    const brains = ctx.fighters.map((q, i) => make(ctx, q, skills[i] ?? 1));
    if (practice) {
      ctx.match.state.mode = mode;
      for (let i = 0; i < ctx.fighters.length; i++) {
        ctx.fighters[i].team = ctx.match.teamOf(ctx.fighters[i]);
        ctx.respawn(ctx.fighters[i], i);      // neighbouring spawns: on the round-4 ring (12 spawns, ~46 m courts) opposite ones are 65 m apart and a 48 s probe is spent walking
      }
    } else ctx.match.start({ mode, bots: 0, skill: 1 });
    if (Number.isFinite(options.hp0)) for (const q of ctx.fighters) q.hp = options.hp0;
    if (lotus && options.regen === false) ctx.match.state.settings = { ...(ctx.match.state.settings || {}), regen: false };
    for (let i = 0; i < ctx.fighters.length; i++) for (let j = i + 1; j < ctx.fighters.length; j++) {
      const a = ctx.fighters[i].b, b = ctx.fighters[j].b;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .1, `fighters ${i} and ${j} shared a spawn`);
    }

    const startWall = performance.now();
    const maxFrames = Math.ceil(maxSeconds / DT);
    for (; frame < maxFrames; frame++) {
      time += DT;
      if (practice && primeUlt) {
        for (let i = 0; i < ctx.fighters.length; i++) {
          const q = ctx.fighters[i];
          if (!q.alive) ctx.respawn(q, i * 2);
          if ((frame % (6 * 60)) === 0) q.ult = 100;
          if (q.hp < 65) q.hp = Math.min(100, q.hp + 1.2);
        }
      }
      const botStart = performance.now();
      for (let i = 0; i < brains.length; i++) brains[i].update(DT);
      botWallMs += performance.now() - botStart;
      for (let i = 0; i < ctx.fighters.length; i++) {
        const q = ctx.fighters[i];
        q.team = ctx.match.teamOf(q);
        if (q.input.dash && !prevDash[i]) bump(counts, 'dodge');
        if (q.input.guard && !prevGuard[i]) bump(counts, 'guard');
        if (q.input.jump && !prevJump[i] && !q.b.onGround) bump(counts, 'doubleJump');
        if (q.input.grab && !prevGrab[i]) { bump(counts, `s${skills[i] ?? 1}.grabPress`); bump(counts, `${q.el}.grabPress`); }
        const qs = q.status;
        if (q.alive && !ctx.frozen && ctx.match.state.phase === 'fight' && qs.held <= 0 && qs.frozen <= 0 && qs.stun <= 0 && qs.down <= 0 && qs.hold <= 0
            && qs.fin <= 0 && qs.finv <= 0 && q.act !== 'awaken'      // a finisher (3 s, input locked) and the awakening are not idleness
            && !pressing(q.input) && hasLivingEnemy(ctx, q)) idleT[i] += DT;
        else {
          if (idleT[i] > IDLE_LIMIT) idleLog.push({ id: q.id, el: q.el, at: time - idleT[i], dur: idleT[i], x: q.b.x, z: q.b.z, yaw: q.input.yaw, pitch: q.input.pitch });
          if (idleT[i] > idleMax) idleMax = idleT[i];
          idleT[i] = 0;
        }
        prevDash[i] = q.input.dash; prevGuard[i] = q.input.guard; prevJump[i] = q.input.jump; prevGrab[i] = q.input.grab;
        if (q.local) q.update(DT);
        if (q.status.fin > 0 && prevFin[i] <= 0) bump(counts, 'fin.start');
        prevFin[i] = q.status.fin;
        if (q.act !== prevAct[i] && q.act.startsWith('em_')) {
          bump(counts, `emote.${q.act}`);
          if (foesWithin(ctx, q, 25) > 0) bump(counts, 'emote.inFight');
        }
        prevAct[i] = q.act;
        const st0 = q.status, stick = Math.hypot(q.input.mx, q.input.mz) > .5, speed = Math.hypot(q.b.vx, q.b.vz);
        const wallFree = q.alive && q.b.onGround && hasLivingEnemy(ctx, q) && st0.held <= 0 && st0.frozen <= 0 && st0.stun <= 0 && st0.down <= 0 && st0.root <= 0
          && st0.guard <= 0 && st0.fin <= 0 && st0.finv <= 0 && q.act !== 'charge' && q.act !== 'drain' && q.act !== 'awaken'
          && !q.act.startsWith('em_') && !BUSY_ACT.has(q.act);
        if (wallFree && stick && speed < .6) {
          wallHold[i] += DT;
          if (wallHold[i] > .5) {
            wallPushSeconds += DT; bump(counts, 'wallPush', DT); bump(counts, `wallPush.${q.el}`, DT);
            if (wallPushLog.length < 6 && wallHold[i] - DT <= .5) wallPushLog.push({ id: q.id, el: q.el, time, x: q.b.x, y: q.b.y, z: q.b.z, yaw: q.yaw, nearest: wallDetail(arena, q, colProps) });
          }
        } else wallHold[i] = 0;
        if (q.alive) {      // flight bookkeeping: seconds alive, flying, hovering, sorties and the focus left when each one ends
          const sk = skills[i] ?? 1, flying = q.status.fly > 0;
          livingBotSeconds += DT; aliveSec[i] += DT;
          if (standingInLava(arena, q)) lastLavaAt[i] = time;
          bump(counts, `${q.el}.aliveSec`, DT);
          if (flying) {
            bump(counts, `${q.el}.flySec`, DT); bump(counts, `s${sk}.flySec`, DT);
            if (q.act === 'hover') bump(counts, `${q.el}.hoverSec`, DT);
            if (!prevFly[i]) { bump(counts, `${q.el}.flyStart`); bump(counts, `s${sk}.flyStart`); flyFocus0[i] = q.focus; }
          } else if (prevFly[i]) {
            bump(counts, `${q.el}.flyEnd`); bump(counts, `${q.el}.flyEndFocus`, q.focus); bump(counts, `${q.el}.flyUsed`, Math.max(0, flyFocus0[i] - q.focus));
            if (q.focus < 1) bump(counts, `${q.el}.flyEmpty`);
          }
          prevFly[i] = flying;
        } else prevFly[i] = false;
      }
      ctx.spells.update(DT);
      if (lotus) lotus.update(DT);
      arena.update(DT, time, ctx.fighters);
      if (!practice) ctx.match.update(DT);
      if (time + 1e-9 >= nextPressure) {
        nextPressure += .5;
        if (ctx.match.state.phase === 'fight' || practice) for (let i = 0; i < nF; i++) {
          const q = ctx.fighters[i]; if (!q.alive) continue;
          let on = 0;
          for (let j = 0; j < nF; j++) {
            const o = ctx.fighters[j]; if (j === i || !o.alive || (ctx.match.state.mode === 'teams' && o.team === q.team)) continue;
            const dx = q.b.x - o.b.x, dz = q.b.z - o.b.z, d = Math.hypot(dx, dz), yaw = Number.isFinite(o.input.yaw) ? o.input.yaw : o.yaw;
            if (time - hitAt[i * nF + j] <= 1 || (d <= 18 && d > .1 && (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d > .966)) on++;
          }
          onHist[i][on]++;
        }
      }
      const wholeSecond = Math.floor(time + 1e-9);
      while (sampleSecond < wholeSecond) {
        sampleSecond++;
        const slot = sampleSecond % 5;
        for (let i = 0; i < ctx.fighters.length; i++) {
          const q = ctx.fighters[i], k = i * 5 + slot;
          if (sampleSecond >= 5 && q.alive && hasLivingEnemy(ctx, q)) {
            let p = i * 5 + ((sampleSecond - 4) % 5), px = stuckX[p], py = stuckY[p], pz = stuckZ[p], moved = 0;
            for (let s = sampleSecond - 3; s < sampleSecond; s++) {
              p = i * 5 + (s % 5); moved += Math.hypot(stuckX[p] - px, stuckY[p] - py, stuckZ[p] - pz); px = stuckX[p]; py = stuckY[p]; pz = stuckZ[p];
            }
            moved += Math.hypot(q.b.x - px, q.b.y - py, q.b.z - pz);
            const st = q.status;
            if (st.held <= 0 && st.frozen <= 0 && st.stun <= 0 && st.down <= 0 && st.root <= 0 && st.fin <= 0 && st.finv <= 0 && moved < .5) { stuckSeconds++; bump(counts, 'stuck'); bump(counts, `stuck.${q.el}`); }
          }
          stuckX[k] = q.b.x; stuckY[k] = q.b.y; stuckZ[k] = q.b.z;
        }
      }
      for (let i = 0; i < ctx.spells.events.length; i++) {
        const e = ctx.spells.events[i];
        if (e.type === 'cast') {
          const slot = SLOT_NAMES.includes(e.what) ? e.what : '';
          if (slot) bump(counts, `${e.el}.${slot}`);
          if (e.kind === 'melee') {
            bump(counts, 'melee'); bump(counts, `${e.el}.melee`); bump(counts, `blow.${e.what}`);
            const row = COMBO_K[(e.pow | 0) - 1];
            if (row) {
              bump(counts, `combo.cast.${row.id}`);
              const caster = fighterByNum(ctx, Math.floor(e.id / 1e6)), ci = caster ? fighterIndex(ctx, caster) : -1;
              if (ci >= 0) { bump(counts, `s${skills[ci] ?? 1}.combo.cast.${row.id}`); bump(counts, `combo.cast.bot${ci}.${row.id}`); }
            }
          }
          else if (e.kind === 'grab') bump(counts, `${e.el}.grab`);
          if (e.what === 'rage') {
            bump(counts, 'wrath.awaken');
            const caster = fighterByNum(ctx, Math.floor(e.id / 1e6));
            if (!caster || foesWithin(ctx, caster, 15, time, koAt) === 0) bump(counts, 'wrath.awaken.far');      // a foe knocked out this very moment still counts (the bot pressed while he stood)
          } else if (e.what === 'wrath') {
            bump(counts, 'wrath.strike');      // one realm answer (a cast of up to wrath.n strikes; spells does not report how many)
          }
        } else if (e.type === 'hit' && e.kind === 'melee') {
          const row = COMBO_K[(e.pow | 0) - 1];
          if (row && e.d > 0) {
            bump(counts, `combo.${row.id}`); bump(counts, `damage.combo.${row.id}`, e.d);
            if (e.by) {
              bump(counts, `comboDmg.${e.by}.${row.id}`, e.d);
              const caster = ctx.fighters.find((q) => q.id === e.by), ci = caster ? fighterIndex(ctx, caster) : -1;
              if (ci >= 0) bump(counts, `s${skills[ci] ?? 1}.combo.${row.id}`);
            }
          }
        } else if (e.type === 'hit' && e.kind === 'topple') {
          bump(counts, 'topple.hits');
        } else if (e.type === 'throw') bump(counts, `${e.el}.throw`);
        else if (e.type === 'grab') bump(counts, `${e.el}.grabbed`);
        else if (e.type === 'reflect') bump(counts, 'reflect');
        else if (e.type === 'react') bump(counts, `reaction.${e.what}`);
        else if (e.type === 'spawn') bump(counts, `zone.${e.kind}`);
      }
      ctx.spells.events.length = 0;
      if (validate) validateState(ctx, seed, frame);
      if (trace && time + 1e-9 >= nextTrace) {
        const parts = [];
        for (let i = 0; i < ctx.fighters.length; i++) {
          const q = ctx.fighters[i];
          parts.push(`${q.id}:${q.el} hp=${q.hp.toFixed(0)} p=(${q.b.x.toFixed(1)},${q.b.y.toFixed(1)},${q.b.z.toFixed(1)}) a=${q.act}`);
        }
        console.log(`${time.toFixed(0).padStart(3)}s ${ctx.match.state.phase} ${parts.join(' | ')}`);
        nextTrace += 1;
      }
      if (!practice && (ctx.match.state.phase === 'roundEnd' || ctx.match.state.phase === 'matchEnd')) break;
    }
    for (let i = 0; i < ctx.fighters.length; i++) {
      const q = ctx.fighters[i];
      if (idleT[i] > IDLE_LIMIT) idleLog.push({ id: q.id, el: q.el, at: time - idleT[i], dur: idleT[i], x: q.b.x, z: q.b.z, yaw: q.input.yaw, pitch: q.input.pitch });
      if (idleT[i] > idleMax) idleMax = idleT[i];
    }
    const wallMs = performance.now() - startWall;
    let propsBroken = 0, propsToppled = 0;
    if (D && Array.isArray(D.list)) for (let i = 0; i < D.list.length; i++) { if (D.list[i].broken) propsBroken++; if (D.list[i].fall) propsToppled++; }
    counts['props.broken'] = propsBroken; counts['props.toppled'] = propsToppled;
    let winnerIndex = -1;
    for (let i = 0; i < ctx.fighters.length; i++) if (ctx.fighters[i].team === ctx.match.state.winner) { winnerIndex = i; break; }
    return {
      seed, arena: arenaId, els: els.slice(), skills: skills.slice(), mode, time, frames: frame + 1, wallMs,
      msPerFrame: wallMs / Math.max(1, frame + 1), botMsPerFrame: botWallMs / Math.max(1, frame + 1), phase: ctx.match.state.phase,
      winnerTeam: ctx.match.state.winner, winnerIndex, koCount, selfRingouts, friendlyDamage, stuckSeconds, livingBotSeconds,
      wallPushSeconds, lotusTakes, damageBy, counts, koLog, idleMax, idleLog, wallPushLog,
      pressure: { dmgTaken: Array.from(dmgTaken), aliveSec: Array.from(aliveSec), firstKO: Array.from(firstKO), onHist },
      ended: practice ? true : ctx.match.state.phase === 'roundEnd' || ctx.match.state.phase === 'matchEnd',
      koFinish: !practice && ctx.match.state.phase === 'roundEnd' && koCount > 0 && time < 153 - DT,
    };
  } finally {
    ctx.spells.clear();
    ctx.spells.events.length = 0;
    Math.random = oldRandom;
  }
}

export const SIM_DT = DT;

// A stand-in for a person at the keyboard (round 6 gang-up measurement): no reading of spells, no spacing, no flight. Every .3 s it
// turns to the nearest living foe it is not allied with, walks at him to about 3 m (never off ground it cannot stand on), taps the
// primary about three times a second while he is within 22 m, now and then a heavy, and guards for a moment after being hit.
// A person also walks round a wall to a foe he knows is behind it (mandir's duel spawns have the 16 m prakara wall between them;
// walking straight, the stand-in stood at it punching stone for whole rounds): when the foe is out of sight or the walk has not
// moved it for .6 s, the next point comes from the bots' walk map (bot.js navFor), three cells down a breadth-first field.
export function createHumanProxy(ctx, f) {
  const inp = f.input, hit = { dist: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, c: null };
  let foe = null, pickT = 0, tapT = 0, guardT = 0, lastHp = f.hp, heavyT = 2;
  let routeT = 0, routing = false, wx = 0, wz = 0, stallT = 0, dist = null, queue = null;
  function ground(x, z, y) {
    const g = ctx.arena.groundAt ? ctx.arena.groundAt(x, z, y + 1.5) : y;
    return Number.isFinite(g) && g > ctx.arena.killY + 1 && g > y - 4;
  }
  function inSight(q) {
    const sx = f.b.x, sy = f.b.y + 1.45, sz = f.b.z, dx = q.b.x - sx, dy = q.b.y + 1 - sy, dz = q.b.z - sz, d = Math.hypot(dx, dy, dz);
    if (d < .3) return true;
    const h = raycast(ctx.arena.colliders, sx, sy, sz, dx / d, dy / d, dz / d, d, null, hit);
    return !h || h.dist >= d - .5;
  }
  function route(q) {
    const N = navFor(ctx.arena), n = N.nx * N.nz, cs = 1.5;
    if (!dist || dist.length !== n) { dist = new Int16Array(n); queue = new Int32Array(n); }
    const cell = (x, z) => Math.min(N.nz - 1, Math.max(0, Math.floor((z - N.z0) / cs))) * N.nx + Math.min(N.nx - 1, Math.max(0, Math.floor((x - N.x0) / cs)));
    const DX = [1, 1, 0, -1, -1, -1, 0, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1];
    dist.fill(-1); const goal = cell(q.b.x, q.b.z), me = cell(f.b.x, f.b.z);
    let head = 0, tail = 0; dist[goal] = 0; queue[tail++] = goal;
    while (head < tail) {
      const c = queue[head++]; if (c === me) break;
      const i = c % N.nx, j = (c / N.nx) | 0;
      for (let k = 0; k < 8; k++) {
        const i2 = i + DX[k], j2 = j + DZ[k]; if (i2 < 0 || j2 < 0 || i2 >= N.nx || j2 >= N.nz) continue;
        const nb = j2 * N.nx + i2; if (dist[nb] >= 0 || !(N.link[nb] & (1 << ((k + 4) & 7)))) continue;
        dist[nb] = dist[c] + 1; queue[tail++] = nb;
      }
    }
    routing = false; if (dist[me] <= 0) return;
    let c = me;
    for (let step = 0; step < 3; step++) {
      const i = c % N.nx, j = (c / N.nx) | 0; let next = -1;
      for (let k = 0; k < 8; k++) {
        if (!(N.link[c] & (1 << k))) continue;
        const nb = (j + DZ[k]) * N.nx + i + DX[k];
        if (dist[nb] >= 0 && dist[nb] < dist[c] && (next < 0 || dist[nb] < dist[next])) next = nb;
      }
      if (next < 0) break; c = next;
    }
    if (c !== me) { routing = true; wx = N.x0 + (c % N.nx + .5) * cs; wz = N.z0 + (((c / N.nx) | 0) + .5) * cs; }
  }
  return {
    update(dt) {
      const pushed = inp.mz !== 0 && f.b.onGround && Math.hypot(f.b.vx, f.b.vz) < .6;
      inp.mx = inp.mz = 0; inp.primary = inp.heavy = inp.guard = inp.jump = inp.dash = false;
      if (!f.alive || ctx.frozen) { lastHp = f.hp; routing = false; return; }
      if (f.hp < lastHp - 3 && Math.random() < .35) guardT = .45;
      lastHp = f.hp; pickT -= dt; tapT -= dt; guardT -= dt; heavyT -= dt; routeT -= dt;
      stallT = pushed ? stallT + dt : 0;
      if (pickT <= 0 || !foe || foe.alive === false) {
        pickT = .3; foe = null; let bd = Infinity;
        for (const q of ctx.fighters) {
          if (q === f || q.alive === false || (ctx.match.state.mode === 'teams' && q.team === f.team)) continue;
          const d = Math.hypot(q.b.x - f.b.x, q.b.z - f.b.z); if (d < bd) { bd = d; foe = q; }
        }
      }
      if (!foe) return;
      const dx = foe.b.x - f.b.x, dz = foe.b.z - f.b.z, d = Math.hypot(dx, dz) || 1;
      if (routeT <= 0) { routeT = .5; if (d > 3 && (stallT > .6 || !inSight(foe))) route(foe); else routing = false; }
      if (routing && Math.hypot(wx - f.b.x, wz - f.b.z) < .8) routeT = 0;
      inp.yaw = Math.atan2(dx, dz); inp.pitch = Math.atan2(foe.b.y + 1 - f.b.y - 1.45, d);
      if (guardT > 0) { inp.guard = true; return; }
      if (routing) {      // look where it walks, as a person rounding a wall does; its taps would only hit the wall
        const rx = wx - f.b.x, rz = wz - f.b.z, rl = Math.hypot(rx, rz) || 1;
        inp.yaw = Math.atan2(rx, rz); inp.pitch = 0;
        if (ground(f.b.x + rx / rl * 1.5, f.b.z + rz / rl * 1.5, f.b.y)) inp.mz = -1;
        if (stallT > .4 && f.b.onGround) inp.jump = true;      // a step or a kerb in the way: hop it (the controller mantles)
        return;
      }
      if (d > 3 && ground(f.b.x + dx / d * 2, f.b.z + dz / d * 2, f.b.y)) inp.mz = -1;      // stick forward (the controller's -mz is "ahead")
      if (d < 22 && tapT <= 0) { tapT = .33; if (heavyT <= 0 && d < 12) { inp.heavy = true; heavyT = 2.5; } else inp.primary = true; }
    },
  };
}
