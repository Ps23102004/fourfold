// Headless tests for elements.js + spells.js:  node tools/test-spells.mjs
import { fakeFx } from './stubs.mjs';
import { box, moveBody, GRAVITY } from '../public/js/physics.js';
import { ELEMENTS, EL, BEATS, SLOTS, MELEE, MELEE_EL, MAXHP, powOf, costOf, COMBOS, FIN_HP, CAST_KEYS } from '../public/js/elements.js';
import { createSpells, ballistic, SHOT_G, MAX_SHOTS, MAX_PIECES, MAX_ZONES, OWNER_PIECES, OWNER_ZONES, TOPPLE } from '../public/js/spells.js';

let fails = 0, passes = 0;
function check(name, cond, detail = '') {
  if (cond) { passes++; console.log('PASS ' + name); } else { fails++; console.log('FAIL ' + name + (detail ? '  -- ' + detail : '')); }
}
const near = (a, b, e) => Math.abs(a - b) <= e;
const DT = 1 / 60;
const CONDUCT = 1.25;      // lightning on a wet / chilled target; mirrors `const CONDUCT` in public/js/spells.js (not exported)
const conduct = (d) => Math.round(d * CONDUCT * 10) / 10;
const clock = { t: 1000 };

// ---------- fake world ----------
function makeWorld() {
  const colliders = [box(0, -1, 0, 120, 1, 120), box(10, 0, 0, 1, 4, 8)];      // floor (top y=0) and a 4 m wall at x=10
  const brk = (x, z) => ({ x, y: 0, z, r: 0.5, h: 1, hp: 20, broken: false, hits: [], hit(d) { this.hits.push(d); this.hp -= d; if (this.hp <= 0) this.broken = true; } });
  return {
    colliders, bounds: { x0: -50, x1: 50, z0: -50, z1: 50 }, killY: -20,
    water: [{ x0: -20, x1: -14, z0: -20, z1: -14, y: 0 }],
    braziers: [{ x: -10, y: 1.4, z: 10, r: 0.8 }],
    breakables: [brk(-6, 30), brk(6, 30)],
    groundAt(x, z, fromY = 50) {
      let best = -Infinity;
      for (const c of colliders) if (!c.off && x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1 && c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1;
      return best;
    },
  };
}
function mkF(id, num, el, team, x, z, local = true) {
  return {
    id, num, el, team, local, alive: true, name: id, color: '#fff', hp: 100, focus: 100, ult: 0,
    b: { x, y: 0, z, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: true, step: 0.4 },
    yaw: 0, pitch: 0, act: 'idle', at: 0, charge: 0,
    status: { burn: 0, chill: 0, frozen: 0, stun: 0, down: 0, slow: 0, inv: 0, guard: 0, wet: 0 },
    env: null, calls: [], verdict: 'hit',
    hurt(d, kx, ky, kz, info) {
      this.calls.push({ d, kx, ky, kz, kind: info.kind, el: info.el, by: info.by, sid: info.sid, st: { ...info.status }, t: clock.t, combo: info.combo, bg: info.breakGuard });
      return typeof this.verdict === 'function' ? this.verdict() : this.verdict;
    },
  };
}
function inst({ host = true, id = 'me', bus = null, mode = 'ffa' } = {}) {
  const sent = [], log = [];
  const net = { id, isHost: () => host, count: () => 2, now: () => clock.t,
    ev(t, d = {}) { const m = JSON.parse(JSON.stringify({ ...d, t, from: typeof d.f === 'string' && t === 'cast' && typeof d.s === 'string' ? d.f : id })); sent.push(m); if (bus) bus.post(id, m); } };
  const ctx = { net, now: () => clock.t, arena: makeWorld(), fighters: [], match: { state: { mode } }, fx: fakeFx, sfx: { play() {} } };
  const sp = createSpells(ctx); ctx.spells = sp;
  const I = { ctx, sp, net, sent, log, base: ctx.arena.colliders.length };
  if (bus) bus.nodes.set(id, I);
  return I;
}
function flush(I) { for (const e of I.sp.events) I.log.push({ ...e }); I.sp.events.length = 0; }
function step(list, n = 1, each) {
  for (let i = 0; i < n; i++) {
    clock.t += DT;
    for (const I of list) { I.sp.update(DT); flush(I); }
    if (each) each(i);
  }
}
function castAt(I, f, slot, tx, ty, tz, pow = 2, n = 0) {
  const ox = f.b.x, oy = f.b.y + 1.4, oz = f.b.z;
  let dx = tx - ox, dy = ty - oy, dz = tz - oz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  const id = I.sp.cast(f, slot, { ox, oy, oz, dx, dy, dz, tx, ty, tz, pow, n });
  flush(I);
  return id;
}
const shotById = (I, id) => I.sp.shots.find((s) => s.id === id);
const speed = (s) => Math.hypot(s.vx, s.vy, s.vz);
const evs = (I, type, what) => I.log.filter((e) => e.type === type && (what === undefined || e.what === what || e.kind === what));

// ======================================================================
console.log('--- 0. data');
{
  let ok = true;
  for (const el of ELEMENTS) for (const slot of SLOTS) {
    const a = EL[el][slot];
    for (const k of ['name', 'desc', 'cd', 'cost', 'windup', 'recover', 'anim']) if (a[k] === undefined) { ok = false; console.log('  missing', el, slot, k); }
    if (slot === 'primary' && !(Array.isArray(a.anim) && a.anim.length === 3)) ok = false;
    if (slot === 'heavy' && !(a.charge && a.charge.t2 < a.charge.t3)) ok = false;
    if (slot === 'move' && !a.self) ok = false;
  }
  check('every ability has the controller fields', ok);
  check('SLOTS = the six old slots + t1..t4', SLOTS.join() === 'primary,heavy,shape,move,special,ult,t1,t2,t3,t4');
  let kit = true;
  for (const el of ELEMENTS) {
    const fl = EL[el].fly, g = EL[el].grab;
    for (const k of ['name', 'desc', 'speed', 'climb', 'drain', 'hoverDrain', 'ceiling']) if (fl[k] === undefined) { kit = false; console.log('  fly missing', el, k); }
    for (const k of ['name', 'desc', 'dmg', 'speed', 'up']) if (g[k] === undefined) { kit = false; console.log('  grab missing', el, k); }
    const M = MELEE_EL[el]; if (!M || !(M.dmg > 0) || !(M.kb > 0) || !M.finisher) kit = false;
  }
  check('every kit has fly and grab entries, MELEE_EL for each element', kit);
  check('MELEE: the 7 old blows keep their acts and numbers, 21 in all (16 + the five kicks of round 8)', MELEE.length === 21 && MELEE.slice(0, 7).map((m) => m.act).join() === 'jabL,jabR,mkick,upper,airkick,lunge,ppalm'
    && MELEE.slice(0, 7).map((m) => m.dmg).join() === '8,9,11,13,12,12,15' && MELEE.slice(0, 7).map((m) => m.kb + '/' + m.ky).join() === '3/1,4/1,7/2,4/11,6/-10,10/2,14/3' && MELEE[2].arc === 100 && MELEE[5].reach === 2.6);
  check('technique numbers match docs/MOVES.md (cd / cost)', [['fire', 10, 30, 8, 26, 11, 30, 16, 28], ['water', 9, 24, 8, 26, 9, 22, 20, 35], ['earth', 9, 24, 9, 26, 10, 28, 20, 30], ['wind', 10, 24, 6, 20, 9, 24, 14, 26]]
    .every(([el, ...n]) => ['t1', 't2', 't3', 't4'].every((t, i) => EL[el][t].cd === n[i * 2] && EL[el][t].cost === n[i * 2 + 1])));
  check('powOf: tap = 2, held = 3', powOf(0.05, 'fire') === 2 && powOf(1.2, 'earth') === 3);
  check('costOf heavy cost / cost3', costOf('water', 'heavy', 2) === EL.water.heavy.cost && costOf('water', 'heavy', 3) === EL.water.heavy.cost3);
}

// ======================================================================
console.log('--- 1. every element x every slot');
// what each technique must create right after the cast (caster at (0,0,-5) aiming +z at (0,*,6))
function techMade(I, el, slot, A, id, C) {
  const S = I.sp.shots, Z = I.sp.zones, P = I.sp.constructs, key = el + '.' + slot;
  const tg = Z.filter((z) => z.kind === 'telegraph'), why = `shots=${S.map((s) => s.kind)} zones=${Z.map((z) => z.kind + ':' + z.what)} pieces=${P.length}`;
  const ids = (a) => a.every((e) => e.id >= id && e.id < id + 16);
  let ok = false;
  switch (key) {
    case 'fire.t1': { const z = Z[0]; ok = Z.length === 1 && z.kind === 'firetornado' && z.tk === 1 && z.base === 'cyclone' && z.r === A.radius && z.h === A.h && z.life === A.dur && near(Math.hypot(z.vx, z.vz), A.dist / A.dur, 1e-9) && z.vz > 0 && z.dmg === A.dmg; break; }
    case 'fire.t2': ok = tg.length === 5 && tg.every((z, i) => z.what === 'pillar' && near(z.life, A.delay + A.every * i, 1e-9) && near(z.z, -5 + A.first + A.gap * i, 1e-6) && near(z.x, 0, 1e-6)) && ids(tg); break;
    case 'fire.t3': ok = Z.length === 1 && Z[0].kind === 'burn' && Z[0].r === A.groundR && Z[0].life === A.groundLife && evs(I, 'slam', 'dive').length === 1; break;
    case 'fire.t4': ok = Z.length === 1 && Z[0].kind === 'blaze' && Z[0].att === 'C' && Z[0].r === A.radius && Z[0].life === A.dur; break;
    case 'water.t1': case 'earth.t1': {
      const kind = el === 'water' ? 'ice' : 'stone';
      ok = P.length === A.steps && P.every((p, i) => p.kind === kind && p.hp === A.hp && p.life === A.life && p.gid === id && near(p.y + p.h, 0.4 * (i + 1), 1e-6) && near(p.delay, i * 0.06, 1e-9))
        && I.ctx.arena.colliders.length === I.base + A.steps && ids(P) && P.every((p, i) => near(p.z, -5 + 1.4 + i, 1e-6) && p.w === 2 && p.d === 1);
      break;
    }
    case 'water.t2': case 'earth.t2': {
      const what = el === 'water' ? 'spike' : 'fissure';
      ok = tg.length === A.n && tg.every((z) => z.what === what) && tg.filter((z) => z.rid).length === A.keep.length && ids(tg) && tg.every((z) => !z.rid || (z.rid >= id + 8 && z.rid < id + 16));
      break;
    }
    case 'water.t3': ok = S.length === 1 && S[0].kind === 'whip' && S[0].rmax === A.reach && S[0].dmg === A.dmg && S[0].kb === A.kb && near(S[0].cone, A.cone * Math.PI / 360, 1e-9); break;
    case 'water.t4': ok = Z.length === 1 && Z[0].kind === 'rain' && Z[0].r === A.radius && Z[0].life === A.dur && near(Z[0].z, 6, 1e-6) && Z[0].heal === A.heal; break;
    case 'earth.t3': ok = S.length === A.n && S.every((s, i) => s.kind === 'boulder' && near(s.wait, A.wait + A.every * i, 1e-9) && s.dmg === A.dmg && s.vsBuild === A.vsBuild && s.vx === 0 && s.vy === 0) && ids(S); break;
    case 'wind.t1': ok = tg.length === 1 && tg[0].what === 'vacuum' && tg[0].r === A.radius && tg[0].life === A.delay && near(tg[0].z, 6, 1e-6); break;
    case 'wind.t2': {
      const ang = S.map((s) => Math.atan2(s.vx, s.vz) * 180 / Math.PI).sort((a, b) => a - b);
      ok = S.length === A.n && S.every((s) => s.kind === 'slash' && s.dmg === A.dmg && s.kb === A.kb && near(speed(s), A.speed, 1e-6)) && near(ang[0], -A.fan / 2, 0.5) && near(ang[4], A.fan / 2, 0.5) && ids(S);
      break;
    }
    case 'wind.t3': ok = Z.length === 1 && Z[0].kind === 'whirl' && Z[0].att === 'C' && Z[0].dmg === A.dmg && Z[0].pow === A.kb && Z[0].ky === A.ky; break;
    case 'earth.t4': case 'wind.t4': ok = S.length === 0 && Z.length === 0 && P.length === 0 && evs(I, 'cast').some((e) => e.what === slot); break;
  }
  return [ok, why];
}
// Indra and Yama (docs/ROUND3.md section 3), same rig as techMade
function devaMade(I, el, slot, A, id, C) {
  const S = I.sp.shots, Z = I.sp.zones, P = I.sp.constructs, key = el + '.' + slot;
  const why = `shots=${S.map((s) => s.kind)} zones=${Z.map((z) => z.kind + ':' + z.what)} pieces=${P.length}`;
  const ids = (a) => a.every((e) => e.id >= id && e.id < id + 16), none = S.length === 0 && Z.length === 0 && P.length === 0;
  let ok = false;
  switch (key) {
    case 'storm.shape': ok = Z.length === 1 && Z[0].kind === 'stormcloud' && Z[0].r === A.radius && Z[0].h === A.h && Z[0].life === A.life && near(Z[0].z, 6, 1e-6); break;
    case 'storm.move': { const im = evs(I, 'impact', 'blink'); ok = none && im.length === 2 && near(im[1].z, 6, 1e-6) && evs(I, 'arc', 'blink').length === 1 && C.calls.length === 0; break; }
    case 'storm.special': ok = S.length === 1 && S[0].kind === 'clap' && S[0].rmax === A.radius && S[0].dmg === A.dmg && S[0].st.stun === A.status.stun; break;
    case 'storm.ult': ok = S.length === 0 && Z.length === 1 && Z[0].kind === 'airavata' && Z[0].att === 'C' && Z[0].r === A.radius && Z[0].life === A.self.dur && Z[0].dmg === A.dmg && Z[0].pow === A.kb && A.self.type === 'ride'; break;
    case 'storm.t1': ok = none && evs(I, 'arc', 'chain').length === 1; break;       // nobody under the crosshair: a strike at the aim point
    case 'storm.t2': ok = S.length === 3 && S.every((s, i) => s.kind === 'arrow' && s.g === A.g && s.dmg === 9 && s.kb === 4 && s.i === i) && ids(S); break;
    case 'storm.t3': ok = none && evs(I, 'slam', 'drop').length === 1 && evs(I, 'arc', 'drop').length === 1; break;
    case 'storm.t4': case 'shade.t2': ok = none && evs(I, 'cast').some((e) => e.what === slot); break;
    case 'shade.shape': {
      const g = Z[0];
      ok = P.length === 6 && P.every((p) => p.kind === 'gate' && p.hp === 110 && p.life === 9 && p.h === 3.5 && p.gid === id) && ids(P) && Z.length === 1 && g.kind === 'grasp' && g.rid === id && g.r === 3
        && near(Math.hypot(g.x1 - g.x, g.z1 - g.z), 5, 1e-6) && I.ctx.arena.colliders.length === I.base + 6;
      break;
    }
    case 'shade.move': ok = Z.length === 1 && Z[0].kind === 'shadow' && Z[0].att === 'C'; break;
    case 'shade.special': ok = S.length === 1 && S[0].kind === 'noose' && S[0].kb === A.kb && S[0].dmg === A.dmg && near(S[0].life, A.reach / A.speed, 1e-9) && S[0].st.root === A.status.root; break;
    case 'shade.ult': ok = Z.length === 1 && Z[0].kind === 'telegraph' && Z[0].what === 'judgment' && Z[0].r === 7 && Z[0].life === 1; break;
    case 'shade.t1': ok = Z.length === 1 && Z[0].kind === 'drain' && Z[0].att === 'C' && Z[0].life === 1.5; break;
    case 'shade.t3': ok = Z.length === 1 && Z[0].kind === 'buffalo' && Z[0].att === 'C' && Z[0].dmg === 16 && Z[0].pow === 12; break;
    case 'shade.t4': ok = Z.length === 1 && Z[0].kind === 'shroud' && Z[0].r === 5 && Z[0].life === 6 && near(Z[0].z, -5, 1e-9); break;
  }
  return [ok, why];
}
for (const el of ELEMENTS) for (const slot of SLOTS) for (const pow of slot === 'heavy' ? [2, 3] : [1]) {
  const I = inst();
  const C = mkF('C', 0, el, 0, 0, -5); I.ctx.fighters.push(C);
  const A = EL[el][slot];
  const tag = `${el}.${slot}${slot === 'heavy' ? ' pow' + pow : ''}`;
  const id = castAt(I, C, slot, 0, slot === 'primary' || slot === 'heavy' ? 1.4 : 0, 6, pow);
  const casts = I.sent.filter((m) => m.t === 'cast');
  const castOk = casts.length === 1 && Number.isInteger(casts[0].id) && casts[0].id === id && id >= 0 && id < 1e6;
  const S = I.sp.shots, Z = I.sp.zones, P = I.sp.constructs;
  let ok = false, why = '';
  const sh = S[0];
  switch (slot) {
    case 'primary':
      ok = S.length === 1 && sh.id === id && sh.kind === A.kind && sh.pow === 1 && near(speed(sh), A.speed, 1e-6) && sh.r === A.r && sh.life === A.life && sh.dmg === A.dmg;
      why = JSON.stringify(sh && { k: sh.kind, p: sh.pow, v: speed(sh), r: sh.r, l: sh.life });
      break;
    case 'heavy':
      if (A.kind === 'boulder') {
        const b = ballistic(0, 1.4, -5, 0, 1.4, 6, {});
        ok = S.length === 1 && sh.kind === 'boulder' && sh.pow === pow && near(sh.vx, b.vx, 1e-6) && near(sh.vy, b.vy, 1e-6) && near(sh.vz, b.vz, 1e-6) && sh.g === SHOT_G && sh.r === A.r[pow] && sh.dmg === A.dmg[pow];
      } else ok = S.length === 1 && sh.kind === A.kind && sh.pow === pow && near(speed(sh), A.speed, 1e-6) && sh.r === A.r[pow] && sh.life === A.life && sh.dmg === A.dmg[pow];
      why = JSON.stringify(sh && { k: sh.kind, p: sh.pow, v: speed(sh), r: sh.r });
      break;
    case 'shape':
      if (el === 'fire') ok = Z.length === 1 && Z[0].kind === 'fireline' && near(Math.hypot(Z[0].x1 - Z[0].x, Z[0].z1 - Z[0].z), A.len, 1e-6) && Z[0].h === A.h && Z[0].life === A.life;
      else if (el === 'wind') ok = Z.length === 1 && Z[0].kind === 'updraft' && Z[0].r === A.radius && Z[0].h === A.h && Z[0].life === A.life;
      else {
        const kind = el === 'water' ? 'ice' : 'stone';
        ok = P.length === 6 && P.every((p) => p.kind === kind && p.hp === A.hp && p.life === A.life && p.h === A.h && p.gid === id) && I.ctx.arena.colliders.length === I.base + 6
          && new Set(P.map((p) => p.id)).size === 6 && P.every((p) => p.id >= id && p.id < id + 16);
      }
      why = `zones=${Z.map((z) => z.kind)} pieces=${P.length}`;
      break;
    case 'move':
      C.act = el === 'water' ? 'surf' : 'dash';
      if (el === 'fire') { const t0 = Z.length === 1 && Z[0].kind === 'trail'; step([I], 30); ok = t0 && I.sp.zones.filter((z) => z.kind === 'burn' && z.life === A.trailLife).length === 4; }
      else if (el === 'water') { const t0 = Z.length === 1 && Z[0].kind === 'surfer'; step([I], 30); ok = t0 && I.sp.zones.filter((z) => z.kind === 'slick' && z.life === A.slickLife).length >= 3; }
      else if (el === 'earth') ok = Z.length === 1 && Z[0].kind === 'ram' && Z[0].life === A.self.dur && Z[0].dmg === A.dmg;
      else ok = Z.length === 1 && Z[0].kind === 'gust';
      why = `zones=${I.sp.zones.map((z) => z.kind)}`;
      break;
    case 'special':
      if (el === 'fire') ok = S.length === 1 && sh.kind === 'ring' && sh.rmax === A.radius && sh.dmg === A.dmg;
      else if (el === 'water') ok = Z.length === 1 && Z[0].kind === 'telegraph' && Z[0].what === 'geyser' && Z[0].life === A.delay;
      else if (el === 'earth') ok = S.length === 1 && sh.kind === 'cone' && sh.rmax === A.reach && sh.dmg === A.dmg;
      else ok = Z.length === 1 && Z[0].kind === 'cyclone' && Z[0].life === A.dur && near(Math.hypot(Z[0].vx, Z[0].vz), A.dist / A.dur, 1e-6);
      why = `shots=${S.map((s) => s.kind)} zones=${Z.map((z) => z.kind + ':' + z.what)}`;
      break;
    case 'ult':
      if (el === 'fire') ok = Z.length === 1 && Z[0].what === 'meteor' && Z[0].life === A.delay && S.length === 1 && S[0].kind === 'meteor';
      else if (el === 'water') ok = S.length === 1 && sh.kind === 'wave' && sh.r === A.width / 2 && near(speed(sh), A.speed, 1e-6) && near(sh.life, A.dist / A.speed, 1e-9) && sh.dmg === A.dmg;
      else if (el === 'earth') ok = Z.length === 1 && Z[0].what === 'fist' && Z[0].life === A.delay;
      else ok = Z.length === 2 && Z.some((z) => z.what === 'tempest' && z.life === A.dur) && Z.some((z) => z.kind === 'tempest' && z.r === A.radius);
      why = `shots=${S.map((s) => s.kind)} zones=${Z.map((z) => z.kind + ':' + z.what)}`;
      break;
    default: [ok, why] = techMade(I, el, slot, A, id, C);
  }
  if ((el === 'storm' || el === 'shade') && slot !== 'primary' && slot !== 'heavy') [ok, why] = devaMade(I, el, slot, A, id, C);
  if (el === 'storm' && slot === 'primary') ok = ok && sh.jd === 0;       // only the third bolt jumps
  if (el === 'storm' && slot === 'heavy') ok = ok && sh.jd === (pow === 3 ? 13 : 0) && (pow < 3 || sh.st.stun === 0.6);
  if (el === 'shade' && slot === 'heavy') ok = ok && (pow < 3 || sh.st.mark === 5);
  check(`cast ${tag}: creates what the design says, one 'cast' event with first id`, ok && castOk, why + ` casts=${casts.length}`);
}
{
  // earth shape variants: own feet -> 5 m pillar; under an enemy -> launch
  const I = inst();
  const C = mkF('C', 0, 'earth', 0, 3, 3), E = mkF('E', 1, 'fire', 1, 3, 12); I.ctx.fighters.push(C, E);
  castAt(I, C, 'shape', 3.5, 0, 3.4);
  const p = I.sp.constructs[0];
  check('earth shape at own feet: one 1.6 m pillar 5 m tall under the caster', I.sp.constructs.length === 1 && p.kind === 'pillar' && p.w === 1.6 && p.h === 5 && p.x === 3 && p.z === 3);
  castAt(I, C, 'shape', 3.6, 0, 12.5);
  const c = E.calls[0];
  check('earth shape under an enemy: launches them (10 damage, up 12)', I.sp.constructs.length === 2 && c && c.d === 10 && c.ky === 12 && c.kind === 'launch', JSON.stringify(c));
}

// ======================================================================
console.log('--- 2. accuracy');
{
  const I = inst();
  const C = mkF('C', 0, 'fire', 0, 0, 0); I.ctx.fighters.push(C);
  const T = [18, 2, 24];
  const id = I.sp.cast(C, 'primary', { ox: 0, oy: 1.4, oz: 0, dx: 0, dy: 0, dz: 1, tx: T[0], ty: T[1], tz: T[2], n: 0 });
  let s = shotById(I, id), px = s.x, py = s.y, pz = s.z, best = Infinity;
  for (let i = 0; i < 120 && shotById(I, id); i++) {
    step([I]); s = shotById(I, id); if (!s) break;
    const vx = s.x - px, vy = s.y - py, vz = s.z - pz, l2 = vx * vx + vy * vy + vz * vz;
    let u = l2 ? ((T[0] - px) * vx + (T[1] - py) * vy + (T[2] - pz) * vz) / l2 : 0; u = Math.max(0, Math.min(1, u));
    best = Math.min(best, Math.hypot(px + vx * u - T[0], py + vy * u - T[1], pz + vz * u - T[2]));
    px = s.x; py = s.y; pz = s.z;
  }
  check(`strike shot passes within 0.05 m of the aim point 30 m away (closest ${best.toFixed(5)} m)`, best < 0.05);
}
{
  const I = inst();
  const C = mkF('C', 0, 'earth', 0, 0, 0); I.ctx.fighters.push(C);
  const id = I.sp.cast(C, 'heavy', { ox: 0, oy: 1.4, oz: 0, dx: 0, dy: 0, dz: 1, tx: 0, ty: 0, tz: 15, pow: 2 });
  const b = ballistic(0, 1.4, 0, 0, 0, 15, {});
  const t0 = clock.t;
  let mid = null, land = null;
  for (let i = 0; i < 200 && !land; i++) {
    step([I]);
    const s = shotById(I, id), t = clock.t - t0;
    if (s && !mid && t >= 0.4) mid = { t, z: s.z, y: s.y };
    const imp = evs(I, 'impact').find((e) => e.id === id);
    if (imp) land = { t, x: imp.x, y: imp.y, z: imp.z };
  }
  const yAt = mid && 1.4 + b.vy * mid.t - 0.5 * SHOT_G * mid.t * mid.t;
  check(`boulder follows gravity (y at t=${mid && mid.t.toFixed(3)}: ${mid && mid.y.toFixed(4)} vs ${yAt && yAt.toFixed(4)})`, mid && near(mid.y, yAt, 0.01) && near(mid.z, b.vz * mid.t, 0.01));
  check(`boulder lands where the ballistic formula says (${land && land.z.toFixed(3)} vs 15, t ${land && land.t.toFixed(3)} vs ${b.T.toFixed(3)})`,
    land && near(land.z, 15, 0.5) && near(land.x, 0, 0.01) && near(land.y, 0, 0.01) && near(land.t, b.T, 0.05));
}

// ======================================================================
console.log('--- 3. hits');
function hitRig(opts = {}) {
  const I = inst({ mode: opts.mode || 'ffa' });
  const A = mkF('A', 0, opts.el || 'fire', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 10, opts.local !== false);
  V.verdict = opts.verdict || 'hit';
  I.ctx.fighters.push(A, V);
  return { I, A, V };
}
{
  const { I, A, V } = hitRig();
  const id = castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 60);
  const c = V.calls[0];
  check('hostile shot through a local fighter: hurt once with designed damage and status', V.calls.length === 1 && c.d === EL.fire.primary.dmg && c.st.burn === EL.fire.primary.status.burn && c.el === 'fire' && c.kind === 'bolt' && c.sid === id && c.by === 'A', JSON.stringify(V.calls));
  check("hit: shot consumed, 'hit' event sent", !shotById(I, id) && I.sent.some((m) => m.t === 'hit' && m.sid === id && m.v === 'hit') && evs(I, 'hit').length === 1);
  check('owner never hit by own shot', A.calls.length === 0);
}
{
  const { I, A, V } = hitRig({ verdict: 'pass' });
  const id = castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 25);
  const s = shotById(I, id);
  check("verdict 'pass': shot flies on, hurt called once only", V.calls.length === 1 && s && s.z > 11 && !I.sent.some((m) => m.t === 'hit'));
}
{
  const { I, A, V } = hitRig({ verdict: 'guard' });
  const id = castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 40);
  check("verdict 'guard' on pow 1: shot consumed", V.calls.length === 1 && !shotById(I, id) && I.sent.some((m) => m.t === 'hit' && m.v === 'guard'));
}
{
  const { I, A, V } = hitRig({ verdict: 'guard' });
  const id = castAt(I, A, 'heavy', 0, 1.2, 10, 3);
  step([I], 18);
  const s = shotById(I, id);
  check("verdict 'guard' on pow 3: shot not consumed", V.calls.length === 1 && s && s.z > 11, JSON.stringify(s && { z: s.z }));
}
{
  const { I, A, V } = hitRig({ verdict: 'reflect' });
  V.yaw = Math.PI;
  const id = castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 60);
  const r = I.sent.find((m) => m.t === 'refl');
  check("verdict 'reflect': new owner/team, flies along the guard's aim, 'refl' sent, hits the thrower", r && r.f === 'V' && r.team === 1 && r.vz < -35 && A.calls.length === 1 && A.calls[0].by === 'V' && A.calls[0].sid === id && evs(I, 'reflect').length === 1,
    JSON.stringify({ r, a: A.calls }));
}
{
  const { I, A, V } = hitRig({ mode: 'teams' });
  const M = mkF('M', 2, 'earth', 0, 0, 5); I.ctx.fighters.push(M);
  castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 60);
  check('teams: shot passes through a team mate and hits the enemy behind', M.calls.length === 0 && V.calls.length === 1);
}
{
  const { I, A, V } = hitRig({ mode: 'teams' });
  const M = mkF('M', 2, 'earth', 0, 0, 5); M.status.frozen = 1; I.ctx.fighters.push(M);
  castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 60);
  check("teams: a team mate's shot frees a frozen friend (kind 'free', 0 damage)", M.calls.length === 1 && M.calls[0].kind === 'free' && M.calls[0].d === 0 && V.calls.length === 0);
}
{
  const { I, A, V } = hitRig({ local: false });
  const id = castAt(I, A, 'primary', 0, 1.2, 10);
  step([I], 25);
  check('a remote fighter is never hurt by this client (shot flies on)', V.calls.length === 0 && shotById(I, id) && !I.sent.some((m) => m.t === 'hit'));
}
{
  const { I, A, V } = hitRig({ el: 'fire' });
  castAt(I, A, 'heavy', 0, 1.2, 10, 3);
  const N = mkF('N', 2, 'wind', 2, 1.5, 10.5); I.ctx.fighters.push(N);
  step([I], 40);
  check('pow 3 lance on a fighter bursts: splash on a bystander (splashDmg[3])', V.calls.length === 1 && V.calls[0].d === EL.fire.heavy.dmg[3] && N.calls.length === 1 && N.calls[0].d === EL.fire.heavy.splashDmg[3] && N.calls[0].kind === 'splash');
}
{
  const I = inst();
  const A = mkF('A', 0, 'earth', 0, 0, 0), V = mkF('V', 1, 'fire', 1, 0, 1.6), W = mkF('W', 2, 'fire', 2, 0, -1.6); I.ctx.fighters.push(A, V, W);
  I.sp.melee(A, { dx: 0, dz: 1, reach: 2.2, n: 2 });
  flush(I);
  const c = V.calls[0];
  check('melee spin kick (k 2, earth): 11 x1.25, push 7; behind is safe', c && c.d === Math.round(11 * MELEE_EL.earth.dmg) && near(c.kz, 7, 1e-9) && c.ky === 2 && W.calls.length === 0 && I.sent.filter((m) => m.t === 'cast' && m.melee).length === 1, JSON.stringify(c));
}

// ======================================================================
console.log('--- 4. pow rule and BEATS');
function duel(ea, pa, eb, pb) {
  const I = inst();
  const A = mkF('A', 0, ea, 0, 0, 0), B = mkF('B', 1, eb, 1, 0, 20); B.yaw = Math.PI;
  I.ctx.fighters.push(A, B);
  const slotA = pa === 3 && ea !== 'earth' ? 'heavy' : 'primary', slotB = pb === 3 && eb !== 'earth' ? 'heavy' : 'primary';
  const ia = castAt(I, A, slotA, 0, 1.4, 20, 3), ib = castAt(I, B, slotB, 0, 1.4, 0, 3);
  shotById(I, ia).pow = pa; shotById(I, ib).pow = pb;
  for (let i = 0; i < 60 && !I.log.some((e) => e.type === 'clash'); i++) step([I]);
  return { I, ia, ib, A, B };
}
{
  let ok = true; const bad = [];
  for (const ea of ELEMENTS) for (const eb of ELEMENTS) {
    const { I, ia, ib } = duel(ea, 1, eb, 1);
    const sa = shotById(I, ia), sb = shotById(I, ib);
    const win = BEATS[ea] === eb ? 'A' : BEATS[eb] === ea ? 'B' : 'tie';
    const got = sa && !sb ? 'A' : sb && !sa ? 'B' : !sa && !sb ? 'tie' : 'none';
    const surv = sa || sb;
    if (got !== win || (surv && surv.pow !== 1) || !I.log.some((e) => e.type === 'clash')) { ok = false; bad.push(`${ea}v${eb}:${got}`); }
  }
  check('4x4 element matrix at equal pow: favoured survives with pow 1, others tie', ok, bad.join(' '));
}
{
  const r1 = duel('fire', 3, 'fire', 1), s1 = shotById(r1.I, r1.ia);
  const r2 = duel('water', 3, 'fire', 1), s2 = shotById(r2.I, r2.ia);
  const r3 = duel('fire', 3, 'water', 1), s3 = shotById(r3.I, r3.ia);
  const r4 = duel('wind', 3, 'earth', 2), s4 = shotById(r4.I, r4.ia);
  check('pow 3 vs pow 1 (same element): survivor pow 2, damage and radius scaled', s1 && s1.pow === 2 && near(s1.dmg, EL.fire.heavy.dmg[3] * 2 / 3, 0.1) && s1.r < EL.fire.heavy.r[3] && !shotById(r1.I, r1.ib));
  check('pow 3 water vs pow 1 fire: water survives pow 2', s2 && s2.pow === 2 && !shotById(r2.I, r2.ib));
  check('pow 3 fire vs pow 1 water (water +1): fire survives pow 2', s3 && s3.pow === 2 && !shotById(r3.I, r3.ib));
  check('pow 3 wind vs pow 2 earth: wind survives pow 1', s4 && s4.pow === 1 && !shotById(r4.I, r4.ib));
}
{
  const want = { 'fire|water': 'steam', 'fire|wind': 'burn', 'earth|fire': 'burn', 'earth|water': 'mud', 'water|wind': 'sleet', 'earth|wind': 'dust' };
  let ok = true; const bad = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const ea = ELEMENTS[i], eb = ELEMENTS[j];
    const pa = 1 + (BEATS[eb] === ea ? 1 : 0), pb = 1 + (BEATS[ea] === eb ? 1 : 0);
    const { I, ia, ib } = duel(ea, pa, eb, pb);
    const key = [ea, eb].sort().join('|'), w = want[key];
    const z = I.sp.zones[0];
    const good = !shotById(I, ia) && !shotById(I, ib) && (w === 'sleet' ? evs(I, 'clash', 'sleet').length > 0 && I.sp.zones.length === 0 : I.sp.zones.length === 1 && z.kind === w);
    if (!good) { ok = false; bad.push(`${key}:${I.sp.zones.map((q) => q.kind)}`); }
  }
  check('ties leave the right reaction (steam, firestorm, molten, mud, sleet, dust)', ok, bad.join(' '));
}

// ======================================================================
console.log('--- 5. reactions table');
{
  const { I } = duel('fire', 2, 'water', 1);
  const z = I.sp.zones[0];
  const P = mkF('P', 3, 'earth', 3, z.x, z.z); P.b.y = z.y; I.ctx.fighters.push(P);
  step([I]);
  check('Fire + Water: steam cloud r 4, 4 s, blocks sight, puts out burn', z.kind === 'steam' && z.r === 4 && z.life === 4 && P.env.blind && P.env.douse);
}
function fireLineRig() {
  const I = inst();
  const F = mkF('F', 0, 'fire', 0, 0, -8); I.ctx.fighters.push(F);
  castAt(I, F, 'shape', 0, 0, 0);
  return { I, F };
}
{
  const { I } = fireLineRig();
  const W = mkF('W', 1, 'wind', 1, 0, -6); I.ctx.fighters.push(W);
  const id = castAt(I, W, 'primary', 0, 1.4, 10);
  step([I], 25);
  const s = shotById(I, id);
  check('Fire + Wind: a wind shot crossing fire becomes a fire shot (+50% damage, burn)', s && s.el === 'fire' && s.lit === 1 && near(s.dmg, EL.wind.primary.dmg * 1.5, 1e-9) && evs(I, 'react', 'firestorm').length === 1);
}
{
  const I = inst();
  const W = mkF('W', 0, 'wind', 0, -4, -6), F = mkF('F', 1, 'fire', 1, 0, -9), E = mkF('E', 2, 'earth', 2, 0.5, 0);
  I.ctx.fighters.push(W, F, E);
  castAt(I, W, 'shape', 0, 0, 0);
  const id = castAt(I, F, 'primary', 0, 1.4, 0);
  step([I], 40);
  const z = I.sp.zones[0];
  const burns = E.calls.filter((c) => c.kind === 'dot' && c.st.burn === 2);
  check('Fire + Wind: fire shot into an Updraft makes a fire tornado that burns those inside', z && z.kind === 'firetornado' && !shotById(I, id) && burns.length >= 1, `${z && z.kind} ${E.calls.length}`);
}
{
  const { I } = fireLineRig();
  const B = mkF('B', 1, 'earth', 1, 2, -8); I.ctx.fighters.push(B);
  const id = castAt(I, B, 'heavy', 2, 0, 3, 2);
  step([I], 30);
  const s = shotById(I, id) ;
  const ev = evs(I, 'react', 'molten');
  check('Fire + Earth: a boulder crossing fire turns molten (+6 damage, burn)', ev.length === 1 && (!s || (s.molten === 1 && s.dmg === EL.earth.heavy.dmg[2] + 6)), JSON.stringify(s && { m: s.molten, d: s.dmg }));
}
{
  const { I } = duel('water', 2, 'earth', 1);
  const z = I.sp.zones[0];
  const P = mkF('P', 3, 'fire', 3, z.x, z.z); P.b.y = z.y; I.ctx.fighters.push(P);
  step([I]);
  check('Water + Earth: mud, 45% slow, r 3.5, 6 s', z.kind === 'mud' && z.r === 3.5 && z.life === 6 && near(P.env.slow, 0.55, 1e-9));
}
{
  const I = inst();
  const W = mkF('W', 0, 'wind', 0, -4, -6), S = mkF('S', 1, 'water', 1, 0, -9), E = mkF('E', 2, 'fire', 2, 3, 2), FAR = mkF('X', 3, 'fire', 3, 20, 20);
  I.ctx.fighters.push(W, S, E, FAR);
  castAt(I, W, 'shape', 0, 0, 0);
  castAt(I, S, 'primary', 0, 1.4, 0);
  step([I], 30);
  const c = E.calls.find((q) => q.kind === 'sleet');
  check('Water + Wind: water into an Updraft becomes a hail burst: chill to all within 5 m', c && c.st.chill === 2.5 && FAR.calls.length === 0 && evs(I, 'react', 'sleet').length === 1);
}
{
  const { I } = duel('wind', 1, 'earth', 2);
  const z = I.sp.zones[0];
  const P = mkF('P', 3, 'fire', 3, z.x, z.z); P.b.y = z.y; I.ctx.fighters.push(P);
  step([I], 30);
  const dots = P.calls.filter((c) => c.kind === 'dot');
  check('Wind + Earth: dust storm r 4, 4 s, blocks sight, 3 damage/s', z.kind === 'dust' && z.r === 4 && z.life === 4 && P.env.blind && dots.length === 2 && dots[0].d === 0.75 && dots[0].kx === 0, `${dots.length}`);
}
function iceWallRig(el = 'water') {
  const I = inst();
  const Wt = mkF('Wt', 0, el, 0, 0, 6); Wt.yaw = Math.PI; I.ctx.fighters.push(Wt);
  castAt(I, Wt, 'shape', 0, 0, 0);
  step([I], 40);
  return { I, Wt };
}
{
  const { I } = iceWallRig();
  const F = mkF('F', 1, 'fire', 1, 0.5, -10); I.ctx.fighters.push(F);
  const piece = I.sp.constructs.find((p) => p.x === 0.5);
  castAt(I, F, 'primary', 0.5, 1.4, 5); step([I], 30);
  const hp1 = piece.hp;
  castAt(I, F, 'primary', 0.5, 1.4, 5); step([I], 30);
  castAt(I, F, 'primary', 0.5, 1.4, 5); step([I], 30);
  check('Fire on Ice Wall: melts 4x faster, leaves a wet slick', hp1 === EL.water.shape.hp - 4 * EL.fire.primary.dmg && piece.dead !== false && !I.sp.constructs.includes(piece) && I.sp.zones.some((z) => z.kind === 'slick') && evs(I, 'melt').length >= 1 && evs(I, 'break').length === 1,
    `hp1=${hp1} zones=${I.sp.zones.map((z) => z.kind)}`);
}
{
  const { I } = fireLineRig();
  const W = mkF('W', 1, 'water', 1, 0, -6); I.ctx.fighters.push(W);
  const id = castAt(I, W, 'primary', 0, 1.4, 10);
  step([I], 30);
  check('Water on Fire Line: the line goes out, steam', !I.sp.zones.some((z) => z.kind === 'fireline') && I.sp.zones.some((z) => z.kind === 'steam') && !shotById(I, id));
}
{
  const { I } = iceWallRig();
  const B = mkF('B', 1, 'earth', 1, 0.5, -10); I.ctx.fighters.push(B);
  castAt(I, B, 'heavy', 0.5, 0, 0, 2);
  step([I], 60);
  const r2 = iceWallRig('earth');
  const B2 = mkF('B', 1, 'earth', 1, 0.5, -10); r2.I.ctx.fighters.push(B2);
  castAt(r2.I, B2, 'heavy', 0.5, 0, 0, 2);
  step([r2.I], 60);
  const hit = r2.I.sp.constructs.find((p) => p.x === 0.5);
  check('Boulder on any wall: triple damage, the ice wall shatters around the hit', evs(I, 'break').length >= 2 && hit && hit.hp === 120 - 66, `${evs(I, 'break').length} ${hit && hit.hp}`);
}
{
  const I = inst();
  const F = mkF('F', 0, 'fire', 0, -10, 6); I.ctx.fighters.push(F);
  const id = castAt(I, F, 'primary', -10, 1.4, 20);
  step([I], 12);
  const s = shotById(I, id);
  check("brazier: a fire shot through the flame gains +1 pow (once)", s && s.pow === 2 && s.boosted === 1 && evs(I, 'react', 'boost').length === 1);
}
{
  const I = inst();
  const A = mkF('A', 0, 'earth', 0, -6, 20); I.ctx.fighters.push(A);
  castAt(I, A, 'primary', -6, 0.6, 35);
  step([I], 60);
  const b = I.ctx.arena.breakables[0];
  check('breakables: a shot smashes into a jar (hit(dmg) on the host)', b.hits.length === 1 && b.hits[0] === EL.earth.primary.dmg && evs(I, 'impact', 'breakable').length === 1);
}

// ======================================================================
console.log('--- 6. constructs');
for (const el of ['water', 'earth']) {
  const { I } = iceWallRig(el);
  const base = I.base, kind = el === 'water' ? 'ice' : 'stone';
  check(`${kind} wall adds 6 colliders`, I.ctx.arena.colliders.length === base + 6 && I.sp.constructs.every((p) => p.rise === 1));
  const B = mkF('B', 1, 'earth', 1, 0.5, -10); I.ctx.fighters.push(B);
  const id = castAt(I, B, 'primary', 0.5, 1.4, 5);
  step([I], 30);
  const imp = evs(I, 'impact').find((e) => e.id === id);
  const piece = I.sp.constructs.find((p) => p.x === 0.5);
  check(`${kind} wall blocks a shot: stops at the wall with an 'impact' normal, piece takes damage`, imp && near(imp.z, -0.5 - (el === 'earth' ? 0.1 : 0), 0.01) && imp.nz === -1 && !shotById(I, id) && piece.hp === piece.maxHp - EL.earth.primary.dmg, JSON.stringify(imp));
  let n = 0;
  while (I.sp.constructs.includes(piece) && n++ < 40) { castAt(I, B, 'primary', 0.5, 1.4, 5); step([I], 25); }
  check(`${kind} wall breaks piece by piece and removes the collider`, !I.sp.constructs.includes(piece) && I.sp.constructs.length === 5 && I.ctx.arena.colliders.length === base + 5 && !I.ctx.arena.colliders.includes(piece.col));
  step([I], 60 * 13);
  check(`${kind} wall expires and removes every collider`, I.sp.constructs.length === 0 && I.ctx.arena.colliders.length === base);
}
{
  const I = inst();
  const C = mkF('C', 0, 'earth', 0, 0, -6), C2 = mkF('C2', 1, 'water', 1, 8, -6); I.ctx.fighters.push(C, C2);
  castAt(I, C, 'shape', 0, 0, 0); castAt(I, C2, 'shape', 8, 0, 0); castAt(I, C, 'shape', 0, 0, -5.5);
  step([I], 30);
  const had = I.ctx.arena.colliders.length;
  I.sp.clear();
  check('sp.clear() removes every construct collider', had === I.base + 13 && I.ctx.arena.colliders.length === I.base && I.sp.constructs.length === 0 && I.sp.zones.length === 0 && I.sp.shots.length === 0, `${had}`);
}
{
  const I = inst();
  const P = mkF('P', 0, 'earth', 0, 3, 3); I.ctx.fighters.push(P);
  for (let i = 0; i < 10; i++) moveBody(P.b, I.ctx.arena.colliders, DT);
  castAt(I, P, 'shape', 3.4, 0, 3.3);
  step([I], 60, () => moveBody(P.b, I.ctx.arena.colliders, DT));
  check(`a fighter standing where a pillar rises ends on top of it (y=${P.b.y.toFixed(3)})`, near(P.b.y, 5, 0.01) && P.b.onGround && near(P.b.x, 3, 0.01));
}
{
  const I = inst();
  const C = mkF('C', 0, 'water', 0, 0, -6), X = mkF('X', 1, 'fire', 1, 0.6, 0.1); I.ctx.fighters.push(C, X);
  castAt(I, C, 'shape', 0, 0, 0);
  const ov = (p) => { const b = X.b; return Math.min(Math.min(p.x + p.w / 2, b.x + b.r) - Math.max(p.x - p.w / 2, b.x - b.r), Math.min(p.z + p.d / 2, b.z + b.r) - Math.max(p.z - p.d / 2, b.z - b.r)); };
  check('a wall never spawns a piece overlapping a fighter (> 0.2 m)', I.sp.constructs.length === 5 && I.sp.constructs.every((p) => ov(p) <= 0.2));
}
{
  const I = inst();
  const C = mkF('C', 0, 'earth', 0, 0, 0); I.ctx.fighters.push(C);
  castAt(I, C, 'shape', 10, 0, 10);       // diagonal aim: staircase
  const P = I.sp.constructs;
  const xs = new Set(P.map((p) => p.x)), zs = new Set(P.map((p) => p.z));
  check('diagonal aim: a staircase of 6 axis-aligned pieces that touch', P.length === 6 && xs.size === 6 && zs.size === 6);
}

// ======================================================================
console.log('--- 7. zones write f.env');
{
  const I = inst();
  const W = mkF('W', 0, 'wind', 0, 0, -6), U = mkF('U', 1, 'fire', 1, 0.5, 0); I.ctx.fighters.push(W, U);
  castAt(I, W, 'shape', 0, 0, 0);
  step([I]);
  const lifted = U.env.ay > GRAVITY;
  U.b.x = 10; U.b.z = 10; step([I]);
  check('updraft lifts anyone inside; env resets when they leave', lifted && U.env.ay === 0 && U.env.ax === 0);
}
{
  const I = inst();
  const W = mkF('W', 0, 'wind', 0, 0, -3), E = mkF('E', 1, 'fire', 1, 2.5, -1.5); I.ctx.fighters.push(W, E);
  castAt(I, W, 'special', 0, 1.4, 10);
  step([I]);
  const z = I.sp.zones[0], toward = E.env.ax * (z.x - E.b.x) + E.env.az * (z.z - E.b.z);
  check('cyclone pulls a foe toward its centre (and spins)', toward > 0 && Math.abs(E.env.ax * (z.z - E.b.z) - E.env.az * (z.x - E.b.x)) > 1);
}
function inject(I, kind, x, z, life = 5) {
  I.sp.onNet({ t: 'clash', c: 900 + I.sp.zones.length + Math.floor(Math.random() * 1e6), what: 'mud', el: 'earth', x, y: 0, z, ts: clock.t,
    zs: [{ id: 5e9 + Math.floor(Math.random() * 1e8), kind, el: kind === 'steam' ? 'water' : 'earth', owner: '', team: -1, x, y: 0, z, r: 3, h: 3, life }] });
  flush(I);
}
{
  const I = inst();
  const P = mkF('P', 0, 'fire', 0, 0, 0); I.ctx.fighters.push(P);
  inject(I, 'mud', 0, 0); step([I]);
  const slow = P.env.slow;
  P.b.x = 20; step([I]);
  check('mud slows (0.55) and resets when leaving', near(slow, 0.55, 1e-9) && P.env.slow === 1);
  inject(I, 'steam', 20, 0); step([I]);
  const blind = P.env.blind;
  P.b.x = -30; step([I]);
  check('steam blinds and resets when leaving', blind && !P.env.blind);
  P.b.x = -17; P.b.z = -17; step([I]);
  check('standing in the pool sets env.water', P.env.water === true);
}

// ======================================================================
console.log('--- 8. telegraphs');
for (const [el, slot] of [['water', 'special'], ['fire', 'ult'], ['earth', 'ult'], ['wind', 'ult']]) {
  const { delay = EL[el][slot].dur, dmg, ky } = EL[el][slot];
  const I = inst();
  const C = mkF('C', 0, el, 0, 0, 0), E = mkF('E', 1, 'fire', 1, 0, 8); I.ctx.fighters.push(C, E);
  const t0 = clock.t;
  castAt(I, C, slot, 0, 0, 8);
  let at = null;
  for (let i = 0; i < 300 && at === null; i++) { step([I]); const c = E.calls.find((q) => q.d === dmg); if (c) at = c.t - t0; }
  const c = E.calls.find((q) => q.d === dmg);
  const extra = el === 'earth' ? I.sp.constructs.some((p) => p.kind === 'rock' && p.hp === EL.earth.ult.rockHp) : el === 'fire' ? I.sp.zones.some((z) => z.kind === 'burn' && z.life === EL.fire.ult.groundLife) : true;
  check(`${EL[el][slot].name}: effect at ${delay}s (fired at ${at && at.toFixed(3)}s) with ${dmg} damage, up ${ky}`, at !== null && Math.abs(at - delay) <= DT + 1e-6 && c.ky === ky && extra);
}

// ======================================================================
console.log('--- 9. two instances over a loopback bus');
function makeBus() {
  const nodes = new Map(), q = [];
  return {
    nodes, q,
    post(from, m) { for (const [id, I] of nodes) if (id !== from && (m.to === undefined || m.to === id)) q.push([I, m]); },
    deliver({ dup = false, reverse = false } = {}) {
      const batch = q.splice(0); if (reverse) batch.reverse();
      for (const [I, m] of batch) { I.sp.onNet(JSON.parse(JSON.stringify(m))); if (dup) I.sp.onNet(JSON.parse(JSON.stringify(m))); flush(I); }
      return batch.length;
    },
  };
}
function pair(elH = 'fire', elC = 'water') {
  const bus = makeBus();
  const H = inst({ host: true, id: 'h', bus }), C = inst({ host: false, id: 'c', bus });
  const hA = mkF('h', 0, elH, 0, 0, 0), rB = mkF('c', 1, elC, 1, 0, 10, false);
  const cB = mkF('c', 1, elC, 1, 0, 10), rA = mkF('h', 0, elH, 0, 0, 0, false);
  cB.yaw = rB.yaw = Math.PI;
  H.ctx.fighters.push(hA, rB); C.ctx.fighters.push(cB, rA);
  return { bus, H, C, hA, rB, cB, rA };
}
const snap = (I) => JSON.stringify({
  z: I.sp.zones.filter((z) => !z.att).map((z) => z.id + z.kind).sort(),
  p: I.sp.constructs.map((p) => p.id + ':' + p.hp).sort(),
  c: I.ctx.arena.colliders.length,
});
{
  const { bus, H, C, hA } = pair();
  const id = castAt(H, hA, 'primary', 5, 1.4, 30);
  step([H, C], 6);
  bus.deliver();
  const a = shotById(H, id), b = shotById(C, id);
  check(`a cast appears on the other client with the same id, positions within 0.5 m after fast-forward (${a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z).toFixed(4) : '-'} m)`,
    a && b && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.5);
  const { bus: bus2, H: H2, C: C2, hA: hA2 } = pair('earth', 'water');
  castAt(H2, hA2, 'shape', 0, 0, 6);
  step([H2, C2], 3); bus2.deliver();
  check('a wall cast makes identical piece ids on both clients', snap(H2) === snap(C2) && C2.sp.constructs.length === 6);
}
{
  const { bus, H, C, hA, rB, cB } = pair();
  const id = castAt(H, hA, 'primary', 0, 1.2, 10);
  for (let i = 0; i < 40; i++) { step([H, C]); if (i % 3 === 2) bus.deliver(); }
  bus.deliver();
  check("a hit is decided by the victim's client and removes the shot on both", cB.calls.length === 1 && rB.calls.length === 0 && !shotById(H, id) && !shotById(C, id)
    && C.sent.some((m) => m.t === 'hit' && m.sid === id) && evs(H, 'hit').some((e) => e.id === id));
}
{
  const { bus, H, C, hA, cB } = pair('fire', 'water');
  cB.b.z = 20; H.ctx.fighters[1].b.z = 20; C.ctx.fighters[1].b.z = 20;
  const ia = castAt(H, hA, 'primary', 0, 1.4, 20), ib = castAt(C, cB, 'primary', 0, 1.4, 0);
  bus.deliver();
  let seen = false;
  for (let i = 0; i < 60; i++) { step([H, C]); bus.deliver(); if (!seen && evs(C, 'clash').length) seen = true; }
  const hc = H.sent.find((m) => m.t === 'clash');
  check('a clash decided by the host is reproduced on the other client', hc && seen && !C.sent.some((m) => m.t === 'clash') && !shotById(C, ia) && evs(C, 'clash')[0].id === hc.c && hc.rm[0] === ia);
}
{
  // duplicated + re-ordered delivery: both end in the same state
  const { bus, H, C, hA, cB } = pair('fire', 'earth');
  const W = mkF('w', 2, 'wind', 2, -8, 0), rW = mkF('w', 2, 'wind', 2, -8, 0, false); H.ctx.fighters.push(W); C.ctx.fighters.push(rW);
  const script = [
    () => castAt(H, W, 'shape', -8, 0, 6),             // updraft
    () => castAt(C, cB, 'shape', 0, 0, 5),             // stone wall between them
    () => castAt(H, hA, 'shape', 6, 0, 3),             // fire line
    () => castAt(H, hA, 'primary', -8, 1.4, 6),        // fire into the updraft -> fire tornado
    () => castAt(C, cB, 'primary', 0.5, 1.4, 0),       // earth shot into its own wall? no: aimed back at h, the wall is in front
    () => castAt(H, hA, 'heavy', 0.5, 1.4, 10, 3),     // lance into the stone wall (host decides damage)
    () => castAt(C, cB, 'heavy', 0, 0, 0, 2),          // boulder
    () => castAt(H, W, 'primary', 6, 1.4, 3),          // wind through the fire line
  ];
  for (let i = 0; i < 240; i++) {
    if (i % 20 === 0 && script[i / 20]) script[i / 20]();
    step([H, C]);
    if (i % 4 === 3) bus.deliver({ dup: true, reverse: true });
  }
  bus.deliver({ dup: true, reverse: true }); step([H, C], 5); bus.deliver({ dup: true, reverse: true });
  const a = snap(H), b = snap(C);
  check('duplicated and re-ordered events leave both clients in the same state', a === b && H.sp.constructs.length > 0 && H.sp.zones.length > 0, `\n   host ${a}\n   cli  ${b}`);
  // a hit or clash arriving before its cast: the shot is never created
  const fresh = inst({ host: false, id: 'f' });
  const castMsg = H.sent.find((m) => m.t === 'cast' && m.s === 'primary');
  fresh.sp.onNet({ t: 'hit', sid: castMsg.id, f: 'c', v: 'hit', x: 0, y: 1, z: 5 });
  fresh.sp.onNet(castMsg);
  check('a hit arriving before its cast: the shot is never created', fresh.sp.shots.length === 0);
  // late joiner
  const J = inst({ host: false, id: 'J', bus });
  H.sp.syncFor('J'); bus.deliver();
  const hz = JSON.stringify(H.sp.zones.filter((z) => !z.att).map((z) => z.id).sort()), jz = JSON.stringify(J.sp.zones.map((z) => z.id).sort());
  check('a late joiner receives constructs (hp, age) and zones', snap(H) === snap(J) && hz === jz && J.sp.constructs.every((p) => p.age > 0), `\n   host ${snap(H)}\n   join ${snap(J)}`);
}
{
  // a cast received late fires its telegraph at the same moment as on the caster
  const bus = makeBus();
  const H = inst({ host: true, id: 'h', bus }), C = inst({ host: false, id: 'c', bus });
  const hA = mkF('h', 0, 'water', 0, 0, 0), rA = mkF('h', 0, 'water', 0, 0, 0, false);
  H.ctx.fighters.push(hA); C.ctx.fighters.push(rA);
  const t0 = clock.t;
  castAt(H, hA, 'special', 0, 0, 8);
  let th = null, tc = null;
  for (let i = 0; i < 60; i++) {
    step([H, C]);
    if (i === 11) bus.deliver();
    const gz = (I) => I.log.some((e) => e.type === 'spawn' && e.kind === 'geyser');
    if (th === null && gz(H)) th = clock.t - t0;
    if (tc === null && gz(C)) tc = clock.t - t0;
  }
  check(`telegraph on a client that got the cast 0.2 s late fires at the same moment (${th && th.toFixed(3)} / ${tc && tc.toFixed(3)})`, th !== null && tc !== null && Math.abs(th - tc) <= DT + 1e-6);
}

// ======================================================================
console.log('--- 10. fuzz');
{
  // collect valid templates
  const T = inst();
  const fs = ELEMENTS.map((el, i) => mkF('p' + i, i, el, i, i * 3 - 4, -6));
  const foe = mkF('foe', 5, 'fire', 5, 20, 8); T.ctx.fighters.push(...fs, foe);
  for (const f of fs) for (const slot of SLOTS) castAt(T, f, slot, f.b.x + 1, 0.5, 6, 3);
  castAt(T, fs[2], 'shape', 20.3, 0, 8.2);
  T.sp.melee(fs[0], { dx: 0, dz: 1, n: 1 }); T.sp.melee(fs[1], { dx: 0, dz: 1, n: 6 });
  T.sp.grab(fs[0], { dx: 0, dz: 1, v: 'p1' }); T.sp.throwHeld(fs[0], { v: 'p1', g: 5, dx: 0, dy: 0, dz: 1 }); T.sp.release(fs[0], 'p1');
  step([T], 40);
  T.sp.syncFor('x');      // not host? it is host: produces sync
  const templates = T.sent.filter((m) => m.t !== 'hit');
  const R = inst({ host: false, id: 'r' });
  const bad = {
    id: [NaN, -1, 3.5, 'x', null, 1e14, {}], f: [5, null, {}, 'x'.repeat(100), ''], el: ['ice', 5, null, 'constructor', '__proto__'],
    s: ['kick', 5, null, 'constructor', 'toString'], ts: [NaN, 'x', null, Infinity], team: [3.5, 'x', 1e9, -5, null],
    pow: [0, 4, 2.5, 'x', null], k: [3, -1, 1.5, 'x'], reach: [0, 100, NaN, 'x'],
    x: [NaN, Infinity, 1e9, 'x', null], y: [NaN, -1e6, 'x'], z: [NaN, 1e9, {}], ox: [NaN, 1e9], oy: [Infinity], tx: [NaN, 'x'], tz: [1e9], dx: [NaN, 5, 'x', null], dy: [7, NaN], dz: [NaN, -9],
    c: [NaN, -2, 'x', 1.5], what: ['boom', 5, null], rm: ['x', new Array(70).fill(1)],
  };
  const castFields = ['id', 'f', 'el', 's', 'ts', 'team', 'pow', 'k', 'x', 'ox', 'oy', 'tx', 'tz', 'dx', 'dy'];
  const meleeFields = ['id', 'f', 'el', 'ts', 'team', 'k', 'x', 'y', 'dx', 'reach'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const corrupt = (o, field) => { const v = pick(bad[field] || [NaN]); if (v === undefined) delete o[field]; else o[field] = v; return o; };
  let thrown = 0;
  for (let i = 0; i < 3000; i++) {
    let m;
    const r = Math.random();
    if (r < 0.1) m = { t: pick(['cast', 'hit', 'clash', 'refl', 'sync', 'cx', 'zz', undefined]), [pick(['a', 'id', 'x', 'pc', 'z'])]: pick([1, 'q', null, [], {}, NaN]) };
    else if (r < 0.12) m = pick([null, 5, 'cast', [], undefined]);
    else {
      m = JSON.parse(JSON.stringify(pick(templates)));
      if (m.t === 'cast') corrupt(m, pick(m.melee ? meleeFields : castFields));
      else if (m.t === 'clash') {
        const which = Math.random();
        if (which < 0.5) corrupt(m, pick(['c', 'what', 'x', 'y', 'z']));
        else { for (const k of ['zs', 's', 'p', 'bl', 'zu', 'bk']) delete m[k]; m.zs = [{ id: 7e9 + i, kind: pick(['steam', 'lava', 5]), el: 'water', owner: '', team: -1, x: pick([0, NaN, 1e9]), y: 0, z: 0, r: pick([3, NaN, -1, 1e3]), h: 3, life: 4 }]; m.zs[0][pick(['kind', 'x', 'r', 'el', 'team', 'life'])] = pick([NaN, 'x', null, 99999]); m.c = 8e9 + i; }
      } else if (m.t === 'sync') {
        for (const e of [...(m.c || []), ...(m.z || [])]) e[pick(['id', 'kind', 'el', 'x', 'y', 'w', 'h', 'r', 'age', 'life', 'hp', 'team', 'owner'])] = pick([NaN, 'x', null, -5, 1e9, {}]);
      } else if (m.t === 'refl') corrupt(m, pick(['x', 'f', 'team']));
    }
    try { R.sp.onNet(m); } catch (e) { thrown++; }
    R.sp.update(DT); R.sp.events.length = 0;
  }
  check(`3000 malformed events never throw (${thrown + R.sp.netErrors} errors) and never create an entity`, thrown === 0 && R.sp.netErrors === 0 && R.sp.shots.length === 0 && R.sp.zones.length === 0 && R.sp.constructs.length === 0 && R.ctx.arena.colliders.length === R.base,
    `shots ${R.sp.shots.length} zones ${R.sp.zones.map((z) => z.kind)} pieces ${R.sp.constructs.length}`);
}
{
  const I = inst();
  const F = ELEMENTS.map((el, i) => mkF('p' + i, i, el, i % 2, Math.cos(i * 1.57) * 10, Math.sin(i * 1.57) * 10));
  I.ctx.fighters.push(...F);
  const verdicts = ['hit', 'hit', 'hit', 'guard', 'pass', 'reflect'];
  for (const f of F) f.verdict = () => verdicts[Math.floor(Math.random() * verdicts.length)];
  const rnd = (a, b) => a + Math.random() * (b - a);
  let nan = null, capBad = null;
  const isBad = (v) => typeof v === 'number' && !Number.isFinite(v);
  const scan = () => {
    for (const a of [I.sp.shots, I.sp.zones, I.sp.constructs]) for (const e of a) for (const k in e) if (isBad(e[k])) return `${e.kind}.${k}`;
    for (const f of F) for (const k in f.env) if (isBad(f.env[k])) return `env.${k}`;
    for (const f of F) for (const c of f.calls) for (const k of ['d', 'kx', 'ky', 'kz']) if (isBad(c[k])) return `hurt.${k}`;
    for (const c of I.ctx.arena.colliders) for (const k of ['x0', 'x1', 'y0', 'y1', 'z0', 'z1']) if (isBad(c[k])) return 'collider';
    return null;
  };
  for (let i = 0; i < 60 * 60; i++) {
    I.ctx.match.state.mode = i < 1800 ? 'ffa' : 'teams';
    for (const f of F) {
      if (Math.random() < 0.06) {
        f.yaw = rnd(-3.14, 3.14); f.pitch = rnd(-0.5, 0.6); f.status.frozen = Math.random() < 0.1 ? 1 : 0;
        f.act = Math.random() < 0.5 ? 'surf' : 'idle';
        if (Math.random() < 0.1) I.sp.melee(f, { dx: Math.sin(f.yaw), dz: Math.cos(f.yaw), n: Math.floor(rnd(0, 3)) });
        else castAt(I, f, pick2(SLOTS), rnd(-55, 55), rnd(-2, 8), rnd(-55, 55), Math.floor(rnd(1, 4)), Math.floor(rnd(0, 3)));
      }
      const e = f.env || { ax: 0, ay: 0, az: 0, slow: 1 };
      f.b.vx = (Math.random() - 0.5) * 8 * e.slow + e.ax * DT; f.b.vz = (Math.random() - 0.5) * 8 * e.slow + e.az * DT; f.b.vy += e.ay * DT;
      moveBody(f.b, I.ctx.arena.colliders, DT);
      if (f.b.y < -15 || Math.abs(f.b.x) > 45 || Math.abs(f.b.z) > 45) { f.b.x = rnd(-20, 20); f.b.z = rnd(-20, 20); f.b.y = 0; f.b.vy = 0; }
    }
    step([I]);
    if (I.sp.shots.length > MAX_SHOTS || I.sp.zones.length > MAX_ZONES || I.sp.constructs.length > MAX_PIECES) capBad = capBad || `${I.sp.shots.length}/${I.sp.zones.length}/${I.sp.constructs.length}`;
    if (I.ctx.arena.colliders.length !== I.base + I.sp.constructs.length) capBad = capBad || 'collider count drift';
    if (i % 30 === 0 && !nan) nan = scan();
  }
  nan = nan || scan();
  const casts = I.sent.filter((m) => m.t === 'cast').length;
  I.sp.clear();
  check(`60 s of 4 fighters casting at random (${casts} casts): no NaN anywhere`, !nan, nan);
  check('caps respected every frame (160 shots, 60 zones, 120 pieces), colliders = static + pieces', !capBad, capBad);
  check('no leaked collider after sp.clear()', I.ctx.arena.colliders.length === I.base);
}
function pick2(a) { return a[Math.floor(Math.random() * a.length)]; }

// ======================================================================
console.log('--- 11. speed');
{
  const I = inst();
  const F = []; for (let i = 0; i < 8; i++) F.push(mkF('p' + i, i, ELEMENTS[i % 4], i, Math.cos(i * 0.785 + 0.3) * 9, Math.sin(i * 0.785 + 0.3) * 9));
  I.ctx.fighters.push(...F);
  for (const f of F) f.verdict = 'pass';
  // 120 pieces: 20 stone walls on a grid
  const Es = [0, 1, 2, 3].map((k) => mkF('e' + k, 8 + k, 'earth', 8 + k, 0, 0));      // 5 walls each: under the per-owner cap
  for (let i = 0; i < 20; i++) { const E = Es[i % 4]; E.b.x = -36 + (i % 5) * 18 - 3; E.b.z = -36 + Math.floor(i / 5) * 18; castAt(I, E, 'shape', E.b.x + 3, 0, E.b.z + 0.01); }
  const pieces = I.sp.constructs.length;
  const kinds = ['burn', 'mud', 'dust', 'steam', 'slick'];
  let zid = 6e9;
  const topZones = () => {
    let k = 0;
    while (I.sp.zones.length < 60 && k++ < 80) {
      const x = (Math.random() - 0.5) * 80, z = (Math.random() - 0.5) * 80, kind = kinds[zid % 5];
      I.sp.onNet({ t: 'clash', c: zid, what: 'mud', el: 'earth', x, y: 0, z, ts: clock.t, zs: [{ id: zid++, kind, el: kind === 'burn' ? 'fire' : 'earth', owner: '', team: -1, x, y: 0, z, r: 3, h: 3, life: 30 }] });
    }
  };
  const topShots = () => {
    let k = 0;
    while (I.sp.shots.length < 160 && k++ < 400) {
      const f = F[k % 8];
      I.sp.cast(f, Math.random() < 0.8 ? 'primary' : 'heavy', { ox: f.b.x, oy: 1.4, oz: f.b.z, tx: (Math.random() - 0.5) * 90, ty: 1 + Math.random() * 3, tz: (Math.random() - 0.5) * 90, pow: 2 + (Math.random() < 0.5 ? 1 : 0) });
    }
    I.sp.events.length = 0; I.sent.length = 0;
  };
  topZones(); topShots();
  const counts = `${I.sp.shots.length} shots, ${I.sp.zones.length} zones, ${pieces} pieces, 8 fighters`;
  for (let i = 0; i < 30; i++) { topZones(); topShots(); clock.t += DT; I.sp.update(DT); I.sp.events.length = 0; }   // warm up the JIT
  let total = 0, frames = 0, sumShots = 0;
  for (let i = 0; i < 300; i++) {
    topZones(); topShots(); sumShots += I.sp.shots.length;
    clock.t += DT;
    const t0 = performance.now(); I.sp.update(DT); total += performance.now() - t0; frames++;
    I.sp.events.length = 0; I.sent.length = 0;
  }
  const avg = total / frames;
  console.log(`    load: ${counts}; avg ${Math.round(sumShots / frames)} shots during timing`);
  check(`average sp.update ${avg.toFixed(3)} ms (< 1.5 ms)`, avg < 1.5 && pieces === 120);
}

// ======================================================================
console.log('--- 12. point-blank (reviewer regression)');
for (const ox of [9.6, 10.0]) {                    // static wall spans x 9.5..10.5: the hand is inside it
  const I = inst(); const C = mkF('C', 0, 'fire', 0, 9.0, 0), T = mkF('T', 1, 'fire', 1, 14, 0); I.ctx.fighters.push(C, T);
  I.sp.cast(C, 'primary', { ox, oy: 1.4, oz: 0, dx: 1, dy: 0, dz: 0, tx: 14, ty: 1.4, tz: 0, pow: 1 }); flush(I);
  step([I], 30);
  check(`hand inside the wall (x=${ox}): shot stops there, target behind is safe`, T.calls.length === 0 && evs(I, 'impact').length === 1);
}
{
  const I = inst(); const C = mkF('C', 0, 'water', 0, 0, 0); I.ctx.fighters.push(C);
  castAt(I, C, 'shape', 0, 0, 6); step([I], 40);
  const p = I.sp.constructs[2], S = mkF('S', 2, 'fire', 2, p.x, 3), T = mkF('T', 1, 'fire', 1, p.x, 12); I.ctx.fighters.push(S, T);
  I.sp.cast(S, 'primary', { ox: p.x, oy: 1.4, oz: p.z, dx: 0, dy: 0, dz: 1, tx: p.x, ty: 1.4, tz: 12, pow: 1 }); flush(I);
  step([I], 40);
  check('shot spawned inside an ice piece stops and damages it', T.calls.length === 0 && p.hp < p.maxHp);
}

// ======================================================================
console.log('--- 13. techniques: numbers on a target');
function techRig(el, slot, vx, vz, { tx = 0, ty = 0, tz = 10, team = 1, foeEl = 'fire' } = {}) {
  const I = inst();
  const C = mkF('C', 0, el, 0, 0, 0), V = mkF('V', 1, foeEl, team, vx, vz); I.ctx.fighters.push(C, V);
  const id = castAt(I, C, slot, tx, ty, tz);
  return { I, C, V, id };
}
{
  const A = EL.fire.t2, { I, V } = techRig('fire', 't2', 0, A.first + A.gap);
  step([I], 60);
  const c = V.calls[0];
  check('Flame Pillars: 14 damage, launch 9, burn 2 from the 2nd pillar', V.calls.length === 1 && c.d === A.dmg && c.ky === A.ky && c.st.burn === 2 && c.kind === 'pillar' && evs(I, 'impact', 'pillar').length === 5, JSON.stringify(V.calls));
}
for (const el of ['water', 'earth']) {
  const A = EL[el].t2, { I, V } = techRig(el, 't2', 0, A.len / A.n);
  step([I], 60);
  const c = V.calls[0], kind = el === 'water' ? 'ice' : 'rock', what = el === 'water' ? 'spike' : 'fissure';
  const ok = V.calls.length === 1 && c.d === A.dmg && c.ky === A.ky && (el === 'water' ? c.st.wet === 2 : c.st.stun === 0.3) && c.kind === what;
  const P = I.sp.constructs;
  check(`${el === 'water' ? 'Ice Spikes' : 'Fissure'}: ${A.dmg} damage + rider; leaves ${A.keep.length} ${kind} pieces ${A.piece.join('x')} (${A.pieceHp} hp, ${A.pieceLife} s)`,
    ok && P.length === A.keep.length && P.every((p) => p.kind === kind && p.w === A.piece[0] && p.h === A.piece[1] && p.hp === A.pieceHp && p.life === A.pieceLife), JSON.stringify(V.calls) + ' pieces ' + P.length);
  step([I], Math.ceil((A.pieceLife + 0.4) * 60));
  check(`  ${what} pieces expire after ${A.pieceLife} s and free their colliders`, I.sp.constructs.length === 0 && I.ctx.arena.colliders.length === I.base);
}
{
  const A = EL.wind.t1, { I, V } = techRig('wind', 't1', 4, 10, { tz: 10 });
  step([I], 30);
  const c = V.calls[0];
  check('Vacuum: 8 damage after 0.35 s and a pull INTO the centre (14)', V.calls.length === 1 && c.d === A.dmg && near(c.kx, -A.pull, 1e-6) && near(c.kz, 0, 1e-6) && evs(I, 'impact', 'vacuum').length === 1, JSON.stringify(c));
}
{
  const A = EL.wind.t2, { I, V } = techRig('wind', 't2', 0, 6, { ty: 1.4, tz: 6 });
  step([I], 30);
  check('Blade Fan: the middle blade hits for 7, push 5; the others miss', V.calls.length === 1 && V.calls[0].d === A.dmg && near(V.calls[0].kz, A.kb, 1e-6), JSON.stringify(V.calls));
}
{
  const A = EL.water.t3, { I, V } = techRig('water', 't3', 1, 8);
  const W = mkF('W', 2, 'fire', 2, 6, 3); I.ctx.fighters.push(W);       // 63 degrees off the axis: outside the 40 degree cone
  step([I], 40);
  const c = V.calls[0];
  check('Riptide: 10 damage, wet 1, PULLED toward the caster (push -15); outside the cone is safe', V.calls.length === 1 && c.d === A.dmg && c.st.wet === 1 && c.kz < -14 && c.kx < 0 && W.calls.length === 0, JSON.stringify(V.calls) + JSON.stringify(W.calls));
}
{
  const A = EL.fire.t3, { I, V } = techRig('fire', 't3', 3, 0, { tx: 0, tz: 0 });
  const far = mkF('far', 2, 'fire', 2, 8, 0); I.ctx.fighters.push(far);
  const c = V.calls[0];
  check('Phoenix Dive landing: 26 damage within 4.5 m, pushed out 11, burn 2; burning ground r 3', V.calls.length === 1 && c.d === A.dmg && near(c.kx, A.kb, 1e-6) && c.st.burn === 2 && far.calls.length === 0
    && I.sp.zones.some((z) => z.kind === 'burn' && z.r === 3));
}
{
  const A = EL.fire.t1, { I, V } = techRig('fire', 't1', 0, 6);
  step([I], 60);
  const dots = V.calls.filter((c) => c.kind === 'dot');
  check('Fire Tornado travels, burns (2 per 0.25 s, burn 2) and pulls', dots.length >= 2 && dots.every((c) => c.d === A.dmg && c.st.burn === 2) && I.sp.zones[0].z > 4.5, `${dots.length} z=${I.sp.zones[0] && I.sp.zones[0].z}`);
  step([I], 200);
  check('  Fire Tornado ends after 3.2 s, 16 m away', I.sp.zones.length === 0 && evs(I, 'expire', 'firetornado').some((e) => near(e.z, 1.5 + 16, 0.5)));
}
{
  const A = EL.fire.t4, { I, C, V } = techRig('fire', 't4', 1.5, 0);
  C.status.blaze = 6;
  step([I], 45);
  const dots = V.calls.filter((c) => c.kind === 'dot');
  check('Blaze Aura: foes within 2.6 m take 1.25 per tick (5 per second); the owner is not hurt', dots.length >= 1 && dots.every((c) => c.d === A.dmg && c.el === 'fire') && C.calls.length === 0);
  C.b.x = 8; C.b.z = 8; step([I]);
  check('  the aura follows its owner', near(I.sp.zones[0].x, 8, 1e-9));
  C.status.blaze = 0; step([I], 2);
  check('  a water hit (status.blaze back to 0) ends the aura on every client', I.sp.zones.length === 0);
}
{
  const A = EL.wind.t3, { I, C, V } = techRig('wind', 't3', 0, 2);
  for (let i = 0; i < 30; i++) { C.b.vz = A.self.speed; C.b.z += C.b.vz * DT; step([I]); }
  const c = V.calls[0];
  check('Whirlwind Kick: 14 damage, push 12 along the spin, lift 6, once', V.calls.length === 1 && c.d === A.dmg && near(c.kz, A.kb, 1e-6) && c.ky === A.ky && c.kind === 'whirl', JSON.stringify(V.calls));
}
{
  const A = EL.earth.t3, { I, V } = techRig('earth', 't3', 0, 15, { tz: 15 });
  const t0 = clock.t, hitT = [];
  for (let i = 0; i < 150; i++) { const n = V.calls.length; step([I]); if (V.calls.length > n) hitT.push(clock.t - t0); }
  const early = I.log.filter((e) => e.type === 'impact' && e.kind === 'boulder');
  check(`Rock Barrage: hover ${A.wait} s, then 3 boulders 0.18 s apart, ${A.dmg} each`, V.calls.length === 3 && V.calls.every((c) => c.d === A.dmg) && hitT[0] > A.wait + 0.3 && near(hitT[1] - hitT[0], A.every, 0.05) && near(hitT[2] - hitT[1], A.every, 0.05),
    `${V.calls.map((c) => c.d)} t=${hitT.map((t) => t.toFixed(2))} impacts=${early.length}`);
}
{
  // Healing Rain: heals the owner and allies (local only), soaks foes, puts out burn on everyone inside
  const A = EL.water.t4, I = inst({ mode: 'teams' });
  const C = mkF('C', 0, 'water', 0, 0, 0), Al = mkF('Al', 1, 'fire', 0, 1, 8), Fo = mkF('Fo', 2, 'fire', 1, -1, 8), rAl = mkF('rAl', 3, 'earth', 0, 0, 9, false);
  for (const f of [C, Al, Fo, rAl]) { f.heals = []; f.heal = function (n) { this.heals.push(n); }; }
  I.ctx.fighters.push(C, Al, Fo, rAl);
  C.b.z = 6;                                                   // the owner stands in its own rain too
  castAt(I, C, 't4', 0, 0, 8);
  step([I], 61);
  const wet = Fo.calls.filter((c) => c.st.wet === 1 && c.d === 0);
  check(`Healing Rain: owner and ally heal ${A.heal} per tick (~6 per second)`, Al.heals.length >= 3 && Al.heals.every((h) => h === A.heal) && C.heals.length >= 3 && near(Al.heals.reduce((a, b) => a + b, 0), 6, 1.6), `${Al.heals.length} ${C.heals.length}`);
  check('  a remote ally shows heal events but is healed only on its own client', rAl.heals.length === 0 && evs(I, 'heal').some((e) => e.what === 'rAl'));
  check('  foes are not healed; they get wet +1 once a second', Fo.heals.length === 0 && wet.length >= 1 && wet.length <= 2, `${wet.length}`);
  check('  everyone inside has env.douse (burn goes out)', Al.env.douse && Fo.env.douse);
  inject(I, 'burn', 0, 8); step([I], 20);
  check('  rain puts out a burn zone it overlaps (host)', !I.sp.zones.some((z) => z.kind === 'burn') && evs(I, 'react', 'douse').length >= 1);
}

// ======================================================================
console.log('--- 14. melee by move index');
function meleeRig(el, k, { vy = 0, vz = 1.6, vx = 0, st = {} } = {}) {
  const I = inst();
  const A = mkF('A', 0, el, 0, 0, 0), V = mkF('V', 1, 'water', 1, vx, vz); if (vy < 0) A.b.y = -vy; else V.b.y = vy;      // a foe below: the attacker stands above the floor, not the victim inside it
  Object.assign(A.status, st); I.ctx.fighters.push(A, V);
  I.sp.melee(A, { dx: 0, dz: 1, n: k }); flush(I);
  return { I, A, V, c: V.calls[0] };
}
for (const el of ELEMENTS) {
  let ok = true, why = '';
  for (let k = 0; k < 7; k++) {
    const M = MELEE[k], R = MELEE_EL[el], { I, c } = meleeRig(el, k, k === 4 ? { vy: -1.5, vz: 1.2 } : {});
    const fin = k === 3 || k === 6, dmg = Math.round(M.dmg * R.dmg), ky = k === 3 && R.finisher.ky ? R.finisher.ky : M.ky;
    const S = (fin && R.finisher.status) || R.status || {};
    const good = c && c.d === dmg && near(c.kz, M.kb * R.kb, 1e-9) && c.ky === ky && Object.keys(S).every((s) => c.st[s] === S[s]) && evs(I, 'hit', 'melee')[0].pow === k + 1;
    if (!good) { ok = false; why += ` k${k}:${JSON.stringify(c)}`; }
  }
  check(`melee k 0..6 (${el}): damage x${MELEE_EL[el].dmg}, push x${MELEE_EL[el].kb}, riders, finisher`, ok, why);
}
{
  const a = meleeRig('fire', 0, { st: { blaze: 3 } }).c, b = meleeRig('earth', 1, { st: { armor: 3 } }).c;
  check('Blaze Aura melee x1.5 and burn 2; Stone Skin melee x1.3', a && a.d === Math.round(8 * 1.5) && a.st.burn === 2 && b && b.d === Math.round(9 * MELEE_EL.earth.dmg * EL.earth.t4.melee), JSON.stringify([a, b]));
  const k0 = meleeRig('fire', 0, { vx: 1.3, vz: 1.3 }).c, k2 = meleeRig('fire', 2, { vx: 1.3, vz: 1.3 }).c;
  check('spin kick arc 100: hits 45 degrees off the facing, the jab (70) does not', !k0 && k2 && k2.d === 11);
  const dk = meleeRig('wind', 4, { vy: -2.5, vz: 1 }).c, nj = meleeRig('wind', 0, { vy: -2.5, vz: 1 }).c;
  check('dive kick reaches a foe 2.5 m below and spikes him down (ky -10); a jab does not', dk && dk.ky === -10 && !nj);
  const lu = meleeRig('earth', 5, { vz: 2.9 }).c, jb = meleeRig('earth', 0, { vz: 2.9 }).c;
  check('lunge reach 2.6 (a jab at the same distance misses)', lu && lu.d === Math.round(12 * MELEE_EL.earth.dmg) && !jb);
  const R = inst({ host: false, id: 'r' });
  const base = { t: 'cast', melee: 1, id: 77, f: 'q', n: 1, team: 1, el: 'fire', ts: clock.t, x: 0, y: 0, z: 0, dx: 0, dz: 1, reach: 2.2, k: 6 };
  const V = mkF('V', 2, 'water', 2, 0, 1.5); R.ctx.fighters.push(V);
  R.sp.onNet({ ...base, k: MELEE.length }); R.sp.onNet({ ...base, id: 78, k: 2.5 }); R.sp.onNet({ ...base, id: 79, bz: 2 }); R.sp.onNet({ ...base, id: 80, ar: 'x' });
  const bad = V.calls.length;
  R.sp.onNet({ ...base, id: 81 });
  check('melee events: k outside the MELEE table, bz/ar not 0/1 are rejected; a valid power palm lands (15)', bad === 0 && V.calls.length === 1 && V.calls[0].d === 15);
}

// ======================================================================
console.log('--- 15. grab, throw, release');
function grabPair(elH, opts = {}) {
  const { bus, H, C, hA, rB, cB, rA } = pair(elH, opts.victimEl || 'water');
  hA.b.z = 8.4; rA.b.z = 8.4;                                  // 1.6 m in front of the victim at z 10, facing +z
  const rec = (f) => { f.got = []; };
  rec(hA); rec(cB); rec(rA); rec(rB);
  hA.onHeld = function (v) { this.got.push(['held', v]); };
  rA.onHeld = function (v) { this.got.push(['held!', v]); };          // remote copy: must never be called
  cB.onGrab = opts.accept === undefined ? function (by) { this.got.push(['grab', by]); return true; } : opts.accept;
  cB.onThrown = function (vx, vy, vz, dmg, info) { this.got.push(['thrown', vx, vy, vz, dmg, { ...info, status: { ...info.status } }]); };
  cB.onFreed = function () { this.got.push(['freed']); };
  cB.status.held = 1;
  return { bus, H, C, hA, rB, cB, rA };
}
{
  const { bus, H, C, hA, cB, rA } = grabPair('fire');
  const g = H.sp.grab(hA, { dx: 0, dz: 1 });
  const m = H.sent.find((x) => x.t === 'cast' && x.grab);
  check('grab picks the foe in front (2.4 m, 60 degrees) and sends one event', g > 0 && m && m.v === 'c');
  bus.deliver(); bus.deliver();
  check("the victim's client asks victim.onGrab(holder) and acknowledges; the holder's onHeld(victim) runs on the holder's client only",
    JSON.stringify(cB.got) === '[["grab","h"]]' && JSON.stringify(hA.got) === '[["held","c"]]' && rA.got.length === 0 && evs(H, 'grab').length === 1 && evs(C, 'grab').length === 1 && evs(H, 'grab')[0].what === 'c');
  // a bystander next to the victim on the victim's client (bystanders on the host get the burst there)
  const By = mkF('by', 3, 'earth', 3, 1, 11.5); C.ctx.fighters.push(By);
  H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); flush(H); bus.deliver();
  const t = cB.got.find((x) => x[0] === 'thrown'), G = EL.fire.grab;
  check('Burning Hurl: onThrown(18 along the aim, +6 up, 12 damage, burn 3, info.by/el/down) on the victim client',
    t && near(t[3], G.speed, 1e-9) && near(t[2], G.up, 1e-9) && t[4] === G.dmg && t[5].by === 'h' && t[5].el === 'fire' && t[5].status.burn === 3 && t[5].down === 0.7, JSON.stringify(t));
  check('  the release burst hurts other foes within 3 m for 8 (not the victim)', By.calls.length === 1 && By.calls[0].d === G.splashDmg && evs(C, 'throw').length === 1 && evs(H, 'throw')[0].what === 'fire');
  H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); bus.deliver();
  check('  a second throw does nothing (the hold is spent)', cB.got.filter((x) => x[0] === 'thrown').length === 1);
}
for (const [el, chk] of [
  ['water', (t, G) => t[5].status.wet === 3 && near(t[3], G.speed, 1e-9)],
  ['earth', (t, G) => t[1] === 0 && t[3] === 0 && t[2] === G.up && t[4] === 20 && t[5].down === 1.0],
  ['wind', (t, G) => t[4] === G.dmg && near(t[3], 20, 1e-9) && t[2] === 14]]) {
  const { bus, H, C, hA, cB } = grabPair(el);
  const g = H.sp.grab(hA, { dx: 0, dz: 1 }); bus.deliver(); bus.deliver();
  const By = mkF('by', 3, 'fire', 3, -1, 10.5); C.ctx.fighters.push(By);
  H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); bus.deliver();
  const t = cB.got.find((x) => x[0] === 'thrown'), G = EL[el].grab;
  const extra = el === 'earth' ? By.calls.length === 1 && By.calls[0].d === 6 && evs(C, 'slam', 'gslam').length === 1 : By.calls.length === 0;
  check(`${G.name}: throw numbers from the kit`, t && chk(t, G) && extra, JSON.stringify(t) + ' by ' + By.calls.length);
}
{
  const { bus, H, hA, cB } = grabPair('water');
  cB.status.chill = 2;
  const g = H.sp.grab(hA, { dx: 0, dz: 1 }); bus.deliver(); bus.deliver();
  H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); bus.deliver();
  const t = cB.got.find((x) => x[0] === 'thrown');
  check('Frozen Slam on a chilled victim: frozen 1.5 s instead of wet', t && t[5].status.freeze === 1.5 && t[5].status.wet === 0);
}
{
  const { bus, H, hA, cB } = grabPair('fire', { accept: function () { return false; } });
  H.sp.grab(hA, { dx: 0, dz: 1 }); bus.deliver(); bus.deliver();
  const r1 = hA.got.length === 0 && evs(H, 'grab').length === 0;
  const p2 = grabPair('fire'); delete p2.cB.onGrab;
  p2.H.sp.grab(p2.hA, { dx: 0, dz: 1 }); p2.bus.deliver(); p2.bus.deliver();
  const p3 = grabPair('fire'); p3.cB.b.z = 14;
  p3.H.sp.grab(p3.hA, { dx: 0, dz: 1, v: 'c' }); p3.bus.deliver(); p3.bus.deliver();
  check('a refused grab (onGrab false), a missing onGrab, or a foe out of reach: no hold, nothing thrown', r1 && p2.hA.got.length === 0 && p3.hA.got.length === 0 && p3.cB.got.length === 0);
}
{
  const { bus, H, C, hA, cB } = grabPair('wind');
  const g = H.sp.grab(hA, { dx: 0, dz: 1 }); bus.deliver(); bus.deliver();
  H.sp.release(hA, 'c'); bus.deliver();
  H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); bus.deliver();
  check('release: victim.onFreed() on its own client; a throw after it does nothing', JSON.stringify(cB.got.map((x) => x[0])) === '["grab","freed"]');
}
{
  // forgeries: a third client cannot hold, throw or free someone else's fighter
  const { bus, H, C, hA, cB } = grabPair('fire');
  const X = inst({ host: false, id: 'x', bus });
  const g = H.sp.grab(hA, { dx: 0, dz: 1 }); bus.deliver(); bus.deliver();
  const ts = clock.t;
  X.net.ev('cast', { thr: 1, id: 4242, f: 'h', n: 0, team: 0, el: 'fire', ts, x: 0, y: 0, z: 8.4, dx: 0, dy: 0, dz: 1, v: 'c', g });   // pretends to be h
  X.net.ev('cast', { rel: 1, id: 4243, f: 'h', n: 0, team: 0, el: 'fire', ts, v: 'c' });
  X.net.ev('cast', { gack: 1, id: 4244, f: 'h', v: 'c', el: 'fire', ts, x: 0, y: 0, z: 10 });                                       // pretends to be c
  const before = hA.got.length;
  bus.deliver();
  const thr0 = cB.got.filter((x) => x[0] !== 'grab').length;
  // the timeout: HOLD_MAX (1.8 s) later the hold record is gone, a late throw does nothing
  step([H, C], 120);
  H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); bus.deliver();
  check('forged throw / release / acknowledgement from another client are ignored', thr0 === 0 && hA.got.length === before);
  check('  a throw after the hold timed out (1.8 s) does nothing', cB.got.filter((x) => x[0] === 'thrown').length === 0);
  const bad = [{ thr: 1, id: 1, f: 'h', el: 'fire', team: 0, ts, x: NaN, y: 0, z: 0, dx: 0, dy: 0, dz: 1, v: 'c', g: 0 }, { grab: 1, id: 2, f: 'h', el: 'ice', team: 0, ts, x: 0, y: 0, z: 0, dx: 0, dz: 1, v: 'c' },
    { grab: 1, id: 3, f: 'h', el: 'fire', team: 0, ts, x: 0, y: 0, z: 0, dx: 3, dz: 1, v: 'c' }, { rel: 1, id: 4, f: 'h', el: 'fire', team: 0, ts, v: 5 }, { gack: 1, id: 5, f: 'h', v: 'h', el: 'fire', x: 0, y: 0, z: 0 }];
  const R = inst({ host: false, id: 'r' }); let thrown = 0;
  for (const m of bad) try { R.sp.onNet({ ...m, t: 'cast' }); } catch (e) { thrown++; }
  check('  malformed grab messages are rejected without throwing', thrown === 0 && R.sp.netErrors === 0 && R.sp.events.length === 0);
}
{
  // forgeries found in review: a declared position, an acknowledgement for a grab never made, two kinds in one message,
  // a throw with no accepted grab behind it, and a wall between the two
  const p1 = grabPair('fire'); p1.rA.b.x = 40; p1.rA.b.z = 40;                    // the victim's client sees the holder far away
  p1.H.sp.grab(p1.hA, { dx: 0, dz: 1, v: 'c' }); p1.bus.deliver(); p1.bus.deliver();
  check('  a grab whose holder is far away on the victim\'s client is refused, whatever x,y,z the message declares', p1.cB.got.length === 0 && p1.hA.got.length === 0);
  const p2 = grabPair('fire');
  p2.C.net.ev('cast', { gack: 1, id: 99, f: 'h', v: 'c', el: 'fire', ts: clock.t, x: 0, y: 0, z: 10 }); p2.bus.deliver();
  check('  an acknowledgement for a grab the holder never made does not make it hold', p2.hA.got.length === 0);
  const p3 = grabPair('fire'); p3.cB.calls.length = 0;
  for (const [i, extra] of [[{ rel: 1, x: undefined, y: undefined, z: undefined }], [{ grab: 1, reach: 1e9, z: 8.4 }], [{ thr: 1, dy: 0, g: 0 }]].entries())
    p3.H.net.ev('cast', { melee: 1, id: 700 + i, f: 'h', n: 0, team: 0, el: 'fire', ts: clock.t, x: 0, y: 0, z: -40, dx: 1, dz: 0, k: 6, reach: 4, bz: 1, ar: 1, v: 'zz', ...extra[0] });
  p3.bus.deliver();
  check('  a message carrying two kinds (melee + grab / throw / release) is rejected', p3.cB.calls.length === 0 && p3.cB.got.length === 0);
  const p4 = grabPair('fire'); const By = mkF('by', 3, 'earth', 3, 1, 9.5); p4.C.ctx.fighters.push(By);
  p4.H.sp.throwHeld(p4.hA, { v: 'c', dx: 0, dy: 0, dz: 1 }); p4.bus.deliver();
  check('  a throw with no accepted grab is not a free area attack', By.calls.length === 0);
  const p5 = grabPair('fire'); for (const I of [p5.H, p5.C]) I.ctx.arena.colliders.push(box(0, 0, 9.2, 4, 4, 0.3));
  p5.H.sp.grab(p5.hA, { dx: 0, dz: 1, v: 'c' }); p5.bus.deliver(); p5.bus.deliver();
  check('  no grab through a wall', p5.cB.got.length === 0);
  const W = inst(), A = mkF('A', 0, 'fire', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 1.8); W.ctx.fighters.push(A, V); W.ctx.arena.colliders.push(box(0, 0, 0.9, 4, 4, 0.5));
  W.sp.melee(A, { dx: 0, dz: 1, n: 0 });
  check('  no blow through a wall', V.calls.length === 0);
  const Rm = inst({ host: false, id: 'r' }), Ar = mkF('a', 0, 'fire', 0, 0, 0, false), Vr = mkF('v', 1, 'water', 1, 0, 3.5); Rm.ctx.fighters.push(Ar, Vr);
  Rm.sp.onNet({ t: 'cast', from: 'a', melee: 1, id: 801, f: 'a', n: 0, team: 0, el: 'fire', ts: clock.t, x: 0, y: 0, z: 0, dx: 0, dz: 1, k: 0, reach: 4, bz: 1, ar: 1 });
  Vr.b.z = 1.6; Rm.sp.onNet({ t: 'cast', from: 'a', melee: 1, id: 802, f: 'a', n: 0, team: 0, el: 'fire', ts: clock.t, x: 0, y: 0, z: 0, dx: 0, dz: 1, k: 0, reach: 4, bz: 1, ar: 1 });
  check('  a remote jab claiming 4 m reach and both multipliers is capped by what the snapshot shows', Vr.calls.length === 1 && Vr.calls[0].d === 8, JSON.stringify(Vr.calls.map((c) => c.d)));
}
{
  // host bots: holder and victim on the same client, all direct
  const I = inst();
  const A = mkF('bot0', 4, 'earth', 0, 0, 0), V = mkF('bot1', 5, 'fire', 1, 0, 1.5); V.got = []; A.got = [];
  A.onHeld = (v) => A.got.push(v); V.onGrab = () => true; V.onThrown = (...a) => V.got.push(a); V.status.held = 1; I.ctx.fighters.push(A, V);
  const g = I.sp.grab(A, {}); I.sp.throwHeld(A, { v: 'bot1', g });
  check('bot grabs bot on the host: onHeld and onThrown both run locally', A.got[0] === 'bot1' && V.got.length === 1 && V.got[0][3] === 20);
}

// ======================================================================
console.log('--- 16. stairs: a body walks up them');
function climb(world, dirx, dirz, extra = []) {
  const I = inst(); I.ctx.arena.colliders.push(...extra); I.base = I.ctx.arena.colliders.length;
  const C = mkF('C', 0, world, 0, 0, 0); I.ctx.fighters.push(C);
  castAt(I, C, 't1', dirx * 8, 0, dirz * 8);
  step([I], 60);
  const b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0.4, h: 1.8, onGround: true, step: 0.42 }, l = Math.hypot(dirx, dirz);
  let top = 0;
  for (let i = 0; i < 240; i++) { b.vx = dirx / l * 5; b.vz = dirz / l * 5; moveBody(b, I.ctx.arena.colliders, DT); if (b.onGround && b.y > top) top = b.y; if (b.y < top - 1) break; }
  const P = I.sp.constructs, high = Math.max(...P.map((p) => p.y + p.h));
  return { I, top, high, n: P.length };
}
for (const [el, dx, dz, name] of [['water', 0, 1, 'straight (+z)'], ['earth', 1, 0, 'straight (+x)'], ['water', 1, 1, 'diagonal'], ['earth', -1, 0.95, 'diagonal (snapped)']]) {
  const r = climb(el, dx, dz);
  check(`${el} stair ${name}: 8 steps, a body with step-up 0.42 walks to the top (${r.top.toFixed(2)} of ${r.high.toFixed(2)} m)`, r.n === 8 && near(r.high, 3.2, 1e-6) && r.top >= 3.2 - 1e-6);
}
{
  // uneven ground: a 0.25 m slab under the far half of the stair, and a 0.3 m arena step across it
  const slab = box(0, 0, 6, 6, 0.25, 6), kerb = box(0, 0, 2.9, 6, 0.3, 0.6);
  const r = climb('earth', 0, 1, [slab]);
  check(`stair over a 0.25 m slab still connects (top ${r.top.toFixed(2)} m, highest step ${r.high.toFixed(2)})`, r.top >= 3.2 - 1e-6 && near(r.high, 3.2, 1e-6));
  const k = climb('water', 0, 1, [kerb]);
  check(`stair across an arena step still connects (top ${k.top.toFixed(2)} m)`, k.top >= 3.2 - 1e-6);
  const tall = box(0, 0, 4.4, 6, 1.6, 1), t = climb('water', 0, 1, [tall]);
  check(`a block as high as a step needs no step: skipped, the climb carries on over it (top ${t.top.toFixed(2)} m)`, t.top >= 3.2 - 1e-6 && t.n === 7);
}
{
  const I = inst();
  const C = mkF('C', 0, 'earth', 0, 0, 0), V = mkF('V', 1, 'fire', 1, 0, 3.4); I.ctx.fighters.push(C, V);
  castAt(I, C, 't1', 0, 0, 8);
  const buried = I.sp.constructs.some((p) => Math.abs(p.z - 3.4) < 0.5 + 0.4 && p.y + p.h > 0.45);
  const zs = I.sp.constructs.map((p) => p.z).sort((a, b) => a - b), gap = zs.some((z, i) => i && z - zs[i - 1] > 1.01);
  check('the stair stops before a step that would bury a fighter (no unwalkable gap)', I.sp.constructs.length >= 1 && I.sp.constructs.length < 8 && !buried && !gap, zs.join(' '));
}

// ======================================================================
console.log('--- 17. melting, smashing, reactions with the new things');
{
  const I = inst();
  const W = mkF('W', 0, 'water', 0, 0, 0), F = mkF('F', 1, 'fire', 1, 6, 3.4); F.yaw = -Math.PI / 2; I.ctx.fighters.push(W, F);
  castAt(I, W, 't1', 0, 0, 8); step([I], 60);
  const p = I.sp.constructs[2];
  castAt(I, F, 'heavy', p.x, p.y + p.h * 0.5, p.z, 2); step([I], 30);
  check('fire shots melt a Frost Stair step (x4) into a wet slick', !I.sp.constructs.includes(p) && I.sp.constructs.length === 7 && I.sp.zones.some((z) => z.kind === 'slick') && evs(I, 'melt').length >= 1);
}
{
  const I = inst();
  const W = mkF('W', 0, 'water', 0, 0, 0); I.ctx.fighters.push(W);
  castAt(I, W, 't1', 0, 0, 8); step([I], 60);
  inject(I, 'burn', 0, 3); step([I], 120);
  check('a fire zone touching the Frost Stair melts the steps it covers (host, 40 hp/s) and leaves slicks', I.sp.constructs.length <= 4 && I.sp.zones.filter((z) => z.kind === 'slick').length >= 3, `${I.sp.constructs.length} pieces`);
}
{
  const I = inst();
  const W = mkF('W', 0, 'water', 0, 0, 0); I.ctx.fighters.push(W);
  castAt(I, W, 't2', 0, 0, 10); step([I], 60);
  const n0 = I.sp.constructs.length;
  inject(I, 'burn', 0, 4); inject(I, 'burn', 0, 8); inject(I, 'burn', 0, 12); step([I], 90);
  check('ice spikes melt in fire zones', n0 === 3 && I.sp.constructs.length === 0);
}
{
  const I = inst();
  const E = mkF('E', 0, 'earth', 0, 0, 0), B = mkF('B', 1, 'earth', 1, 6, 4.4); I.ctx.fighters.push(E, B);
  castAt(I, E, 't1', 0, 0, 8); step([I], 60);
  const p = I.sp.constructs[3];
  castAt(I, B, 'heavy', p.x, p.y + p.h, p.z, 3); step([I], 60);
  check('a pow 3 boulder (x3 vs constructs) smashes a Stone Stair step', !I.sp.constructs.includes(p) && evs(I, 'break').length >= 1);
}
{
  const I = inst();
  const F = mkF('F', 0, 'fire', 0, 0, 0), W = mkF('W', 1, 'water', 1, 0, 14); W.yaw = Math.PI; I.ctx.fighters.push(F, W);
  castAt(I, F, 't1', 0, 0, 10); step([I], 6);
  castAt(I, W, 'primary', 0, 1.4, 2); step([I], 40);
  check('a water shot into the Fire Tornado: it is gone (not turned into a cyclone) and steam rises', !I.sp.zones.some((z) => z.kind === 'firetornado' || z.kind === 'cyclone') && I.sp.zones.some((z) => z.kind === 'steam'));
}
{
  // caps: one owner spamming stairs and pillars cannot grow memory past the per-owner caps
  const I = inst();
  const E = mkF('E', 0, 'earth', 0, 0, 0), F = mkF('F', 1, 'fire', 1, 20, 0); I.ctx.fighters.push(E, F);
  for (let i = 0; i < 12; i++) { E.b.x = (i % 6) * 6 - 18; E.b.z = Math.floor(i / 6) * 12 - 20; castAt(I, E, 't1', E.b.x, 0, E.b.z + 8); step([I], 2); }
  for (let i = 0; i < 12; i++) { castAt(I, F, 't2', 20, 0, 10); castAt(I, F, 't1', 20, 0, 10); }
  const own = I.sp.constructs.filter((p) => p.owner === 'E').length, oz = I.sp.zones.filter((z) => z.owner === 'F').length;
  check(`per-owner caps: ${own} pieces (<= ${OWNER_PIECES}), ${oz} zones (<= ${OWNER_ZONES}); colliders = static + pieces`, own <= OWNER_PIECES && own >= OWNER_PIECES - 8 && oz <= OWNER_ZONES && I.ctx.arena.colliders.length === I.base + I.sp.constructs.length);
}

// ======================================================================
console.log('--- 18. replay on a second client, validation, late joiners');
const snapAll = (I) => JSON.stringify({
  s: I.sp.shots.map((s) => s.id + s.kind + ':' + s.dmg).sort(),
  z: I.sp.zones.map((z) => z.id + z.kind + ':' + z.what + ':' + z.rid).sort(),
  p: I.sp.constructs.map((p) => [p.id, p.kind, p.x, p.y, p.w, p.h, p.d, p.hp].join()).sort(),
});
for (const el of ELEMENTS) for (const slot of ['t1', 't2', 't3', 't4']) {
  const { bus, H, C, hA } = pair(el, 'water');
  hA.b.z = -6; C.ctx.fighters[1].b.z = -6;
  castAt(H, hA, slot, 2, slot === 't3' && el === 'fire' ? 0 : 0.5, 6);
  bus.deliver();
  const same0 = snapAll(H) === snapAll(C);
  step([H, C], 30); bus.deliver();
  const same1 = snapAll(H) === snapAll(C);
  check(`${el}.${slot} replays on the other client with the same entities (at once and 0.5 s later)`, same0 && same1, `\n   host ${snapAll(H)}\n   cli  ${snapAll(C)}`);
}
{
  const T = inst(), C = mkF('C', 0, 'water', 0, 0, 0), E = mkF('E', 1, 'earth', 1, 3, 0); T.ctx.fighters.push(C, E);
  castAt(T, C, 't1', 0, 0, 8); castAt(T, C, 't2', 0, 0, 8); castAt(T, E, 't1', 3, 0, 8); castAt(T, E, 't2', 3, 0, 8);
  const [st, sp, es, ep] = T.sent.filter((m) => m.t === 'cast');
  const R = inst({ host: false, id: 'r' });
  const tw = (m, f) => { const c = JSON.parse(JSON.stringify(m)); f(c); R.sp.onNet(c); };
  tw(st, (c) => { c.pc[4] = 50; });                         // a 50 m step
  tw(st, (c) => { c.id++; c.pc[0] = 40; });                 // a step far from the caster
  tw(st, (c) => { c.id += 2; c.pc.push(1, 2); });           // not a whole number of pieces
  tw(es, (c) => { c.pc = new Array(54).fill(1); });         // 9 pieces
  tw(sp, (c) => { c.pc[3] = 9; });                          // burst index out of range
  tw(sp, (c) => { c.id++; c.pc[4] = 2; });                  // keep not 0/1
  tw(ep, (c) => { c.pc[0] = NaN; });
  tw(ep, (c) => { c.id++; c.pc[2] = 60; });                 // a burst 60 m away
  tw(st, (c) => { c.id += 3; c.s = 't5'; });
  tw(st, (c) => { c.id += 4; c.k = 3; });
  check('invalid technique events (bad stair boxes, far pieces, bad burst list, unknown slot) create nothing', R.sp.constructs.length === 0 && R.sp.zones.length === 0 && R.sp.netErrors === 0);
  R.sp.onNet(st); R.sp.onNet(sp);
  check('  the untouched events do create them', R.sp.constructs.length === 8 && R.sp.zones.length === 6);
}
{
  // late joiner: stairs, spike pieces, rain, a moving fire tornado and a blaze aura all arrive
  const bus = makeBus();
  const H = inst({ host: true, id: 'h', bus });
  const W = mkF('h', 0, 'water', 0, 0, 0), Fr = mkF('bot0', 4, 'fire', 1, 10, 0), Ea = mkF('bot1', 5, 'earth', 2, -10, 0); H.ctx.fighters.push(W, Fr, Ea);
  castAt(H, W, 't1', 0, 0, 8); castAt(H, W, 't2', 8, 0, 8); castAt(H, W, 't4', 0, 0, -10); castAt(H, Fr, 't1', 10, 0, 12); castAt(H, Fr, 't4', 10, 0, 0); castAt(H, Ea, 't2', -10, 0, 12);
  step([H], 60); bus.q.length = 0;
  const J = inst({ host: false, id: 'J', bus });
  J.ctx.fighters.push(mkF('h', 0, 'water', 0, 0, 0, false), mkF('bot0', 4, 'fire', 1, 10, 0, false), mkF('bot1', 5, 'earth', 2, -10, 0, false));
  J.ctx.fighters[1].status.blaze = 5;
  H.sp.syncFor('J'); bus.deliver();
  const kinds = (I) => JSON.stringify(I.sp.zones.map((z) => z.id + z.kind + z.tk + z.base + (z.att || '')).sort());
  const ft = J.sp.zones.find((z) => z.kind === 'firetornado'), hft = H.sp.zones.find((z) => z.kind === 'firetornado');
  check('late joiner gets stairs, spike / stub pieces, rain, the fire tornado (moving, tk, base) and the blaze aura', snap(H) === snap(J) && kinds(H) === kinds(J) && ft && ft.vz === hft.vz && ft.tk === 1 && ft.base === 'cyclone'
    && J.sp.zones.some((z) => z.kind === 'rain') && J.sp.zones.some((z) => z.kind === 'blaze' && z.att === 'bot0') && J.sp.constructs.filter((p) => p.kind === 'ice').length === 8 + 3, `\n   host ${kinds(H)}\n   join ${kinds(J)}`);
}

// ======================================================================
console.log('--- 19. Indra (storm) and Yama (shade)');
// a fighter whose hurt really takes health (mirror, judgment)
function hpF(id, num, el, team, x, z, local = true) {
  const f = mkF(id, num, el, team, x, z, local), h = f.hurt;
  f.hurt = function (d, kx, ky, kz, info) { this.hp -= d; return h.call(this, d, kx, ky, kz, info); };
  f.heals = []; f.heal = function (n) { this.heals.push(n); return n; };
  return f;
}
{
  const S = EL.storm, Y = EL.shade, num = (el, slot) => [EL[el][slot].cd, EL[el][slot].cost];
  // structure after a retune: every slot has a name, a finite positive cd and cost; the charge ladders ascend
  const pos = (v) => Number.isFinite(v) && v > 0;
  check('storm / shade: every slot has a name and a finite positive cd and cost', ['storm', 'shade'].every((el) => SLOTS.every((k) => EL[el][k] && typeof EL[el][k].name === 'string' && EL[el][k].name && (k === 'ult' ? Number.isFinite(EL[el][k].cd) && EL[el][k].cd > 0 : pos(EL[el][k].cd)) && Number.isFinite(EL[el][k].cost) && (k === 'ult' ? EL[el][k].cost >= 0 : pos(EL[el][k].cost)))));
  check('  numbers: dmg arrays ascend (Spark < third bolt, Vajra / Kaladanda by charge), full charge costs more, colours', ['storm', 'shade'].every((el) => {
      const P = EL[el].primary, H = EL[el].heavy, d = H.dmg.slice(1);
      return pos(P.speed) && pos(P.dmg) && P.dmg3 > P.dmg && d.length === 3 && d.every(pos) && d[0] < d[1] && d[1] < d[2] && H.cost3 > H.cost;
    }) && pos(S.primary.jump) && S.color === '#ffd84a' && Y.color === '#7a3cff');
  check('  fly (Cloud Ride, Shade Drift), grabs, MELEE_EL, BEATS storm>water, shade>storm',
    [S.fly, Y.fly].every((f) => [f.speed, f.climb, f.drain, f.hoverDrain, f.ceiling].every(pos))
    && [S.grab, Y.grab].every((g) => pos(g.dmg) && pos(g.speed) && pos(g.up)) && S.grab.status.stun > 0 && Y.grab.status.mark > 0 && Y.grab.heal > 0
    && pos(MELEE_EL.storm.dmg) && MELEE_EL.storm.finisher.status.stun > 0 && MELEE_EL.shade.dmg > 1 && MELEE_EL.shade.reach > MELEE[0].reach && MELEE_EL.shade.finisher.status.mark > 0
    && BEATS.storm === 'water' && BEATS.shade === 'storm');
  const acts = new Set(['jabL', 'jabR', 'kick', 'palm', 'throw', 'raise', 'stomp', 'spin', 'slam', 'sweep', 'channel', 'dash', 'surf', 'leap', 'whip', 'fan', 'buff', 'whirl',
    'blink', 'staffL', 'staffR', 'staffSpin', 'noose', 'bow', 'drain', 'ride']);
  check('  every anim of the new kits is a known act (new acts at most 12 characters)', ['storm', 'shade'].every((el) => SLOTS.every((s) => [].concat(EL[el][s].anim).every((a) => acts.has(a) && a.length <= 12))));
}
{
  // Spark Bolts: the third jumps to the foe nearest the victim (distance, then id) for 4; the first does not
  const I = inst();
  const C = mkF('C', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 10), Wa = mkF('a', 2, 'fire', 2, 3, 10), Wb = mkF('b', 3, 'fire', 3, -3, 10), Far = mkF('far', 4, 'fire', 4, 7, 10);
  I.ctx.fighters.push(C, V, Wa, Wb, Far);
  castAt(I, C, 'primary', 0, 1.2, 10, 1, 2); step([I], 30);
  const h = I.sent.find((m) => m.t === 'hit');
  check('Spark Bolt 3: 8 on the victim, jumps for 4 to the nearest foe (a tie goes to the lower id), arc event, j in the hit message',
    V.calls.length === 1 && V.calls[0].d === 8 && Wa.calls.length === 1 && Wa.calls[0].d === 4 && Wa.calls[0].kind === 'spark' && Wb.calls.length === 0 && Far.calls.length === 0
    && h && h.j === 'a' && evs(I, 'arc', 'spark').some((e) => e.what === 'a' && near(e.x1, 3, 1e-9)), JSON.stringify([V.calls, Wa.calls, Wb.calls, h]));
  castAt(I, C, 'primary', 0, 1.2, 10, 1, 0); step([I], 30);
  check('  the first bolt of the string does not jump', V.calls.length === 2 && V.calls[1].d === 6 && Wa.calls.length === 1);
}
{
  // jump across clients: the victim's client names the next foe; that foe's own client hurts it
  const { bus, H, C, hA, cB } = pair('storm', 'water');
  const W = mkF('bot0', 4, 'fire', 2, 3, 10), rW = mkF('bot0', 4, 'fire', 2, 3, 10, false); H.ctx.fighters.push(W); C.ctx.fighters.push(rW);
  castAt(H, hA, 'heavy', 0, 1.2, 10, 3);
  for (let i = 0; i < 40; i++) { step([H, C]); bus.deliver(); }
  check('Vajra Throw pow 3 (two clients): 26 + stun 0.6 on the victim; its client names bot0, the host hurts bot0 for 13',
    cB.calls.length === 1 && cB.calls[0].d === 26 && cB.calls[0].st.stun === 0.6 && W.calls.length === 1 && W.calls[0].d === 13 && rW.calls.length === 0 && evs(H, 'arc', 'spark').length === 1,
    JSON.stringify([cB.calls, W.calls]));
  // a forged hit naming bot0 for a shot that does not jump does nothing
  const id = castAt(H, hA, 'heavy', 0, 1.2, -10, 2); step([H, C], 3); bus.deliver();
  H.sp.onNet({ t: 'hit', sid: id, f: 'c', v: 'hit', x: 0, y: 1.4, z: -2, j: 'bot0', from: 'c' });
  check('  a hit naming a jump target for a pow 2 vajra hurts nobody', W.calls.length === 1);
}
{
  // conducts: lightning on a wet or chilled target x CONDUCT with a 'conduct' react; fire on a wet target is not
  const go = (el, st) => { const { I, A, V } = hitRig({ el }); Object.assign(V.status, st); castAt(I, A, 'primary', 0, 1.2, 10); step([I], 30); return { I, c: V.calls[0] }; };
  const w = go('storm', { wet: 1 }), ch = go('storm', { chill: 2 }), dry = go('storm', {}), fw = go('fire', { wet: 2 });
  check('conducts: storm on wet / chilled x CONDUCT with a react event; dry unchanged; fire on wet unchanged',
    w.c.d === conduct(EL.storm.primary.dmg) && ch.c.d === w.c.d && w.c.d > dry.c.d && dry.c.d === EL.storm.primary.dmg && fw.c.d === EL.fire.primary.dmg && evs(w.I, 'react', 'conduct').length === 1 && evs(dry.I, 'react', 'conduct').length === 0);
}
{
  // Storm Cloud: the host strikes the foe nearest the centre once a second; rain soaks once per 2 s
  const { bus, H, C, hA, cB } = pair('storm', 'water');
  const W = mkF('bot0', 4, 'fire', 2, 2, 10), rW = mkF('bot0', 4, 'fire', 2, 2, 10, false); H.ctx.fighters.push(W); C.ctx.fighters.push(rW);
  castAt(H, hA, 'shape', 0, 0, 10); bus.deliver();
  for (let i = 0; i < 132; i++) { step([H, C]); bus.deliver(); }
  const strikes = cB.calls.filter((c) => c.kind === 'strike'), soak = cB.calls.filter((c) => c.kind === 'dot' && c.st.wet === 1 && c.d === 0);
  check('Storm Cloud: 2 strikes of 7 in 2.2 s on the foe nearest its centre (decided by the host, applied on the victim client), the other foe is soaked but not struck',
    strikes.length === 2 && strikes.every((c) => c.d === 7 && c.el === 'storm') && W.calls.filter((c) => c.kind === 'strike').length === 0 && H.sent.filter((m) => m.t === 'clash' && m.what === 'strike').length === 2
    && !C.sent.some((m) => m.t === 'clash') && soak.length === 1 && W.calls.some((c) => c.st.wet === 1) && evs(C, 'arc', 'strike').length === 2, JSON.stringify(cB.calls.map((c) => c.kind + c.d)));
  const z = C.sp.zones.find((q) => q.kind === 'stormcloud'), n = cB.calls.length;
  C.sp.onNet({ t: 'clash', c: 9e10 + 1, what: 'strike', el: 'storm', x: 0, y: 0, z: 10, ts: clock.t, zid: 12345, hv: ['c'] });
  cB.b.z = 30; C.sp.onNet({ t: 'clash', c: 9e10 + 2, what: 'strike', el: 'storm', x: 0, y: 0, z: 10, ts: clock.t, zid: z.id, hv: ['c'] });
  check('  a strike for an unknown cloud, or on a fighter not under it, does nothing', cB.calls.length === n);
}
{
  // Lightning Step: bursts at both ends (5, radius 2), never on the caster
  const I = inst();
  const C = mkF('C', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 1.5), W = mkF('W', 2, 'fire', 2, 0.5, 12), X = mkF('X', 3, 'fire', 3, 0, 6); I.ctx.fighters.push(C, V, W, X);
  castAt(I, C, 'move', 0, 0, 12);
  check('Lightning Step: 5 damage at the start and at the far end, nothing in between or on the caster', V.calls.length === 1 && V.calls[0].d === 5 && W.calls.length === 1 && W.calls[0].d === 5 && X.calls.length === 0 && C.calls.length === 0);
}
{
  // Thunderclap: everyone within 6 m, jumping does not help, stun 0.5; Airavata: the lane
  const I = inst();
  const C = mkF('C', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'water', 1, 4, 0), U = mkF('U', 2, 'fire', 2, -4, 0), O = mkF('O', 3, 'fire', 3, 0, 9); U.b.y = 1.5; I.ctx.fighters.push(C, V, U, O);
  castAt(I, C, 'special', 0, 0, 5); step([I], 30);
  check('Thunderclap: its dmg and stun within its radius, even in the air; 9 m away is safe', V.calls.length === 1 && V.calls[0].d === EL.storm.special.dmg && V.calls[0].st.stun === EL.storm.special.status.stun && U.calls.length === 1 && O.calls.length === 0);
  // Airavata's Charge is a ride now (docs/ROUND4.md section 9): the zone rides on Indra, each foe once, nobody beside the path
  const A = EL.storm.ult, J = inst();
  const D = mkF('D', 0, 'storm', 0, 0, 0), L = mkF('L', 1, 'water', 1, 0, 15), Out = mkF('Out', 2, 'fire', 2, A.radius + 3, 15); J.ctx.fighters.push(D, L, Out);
  castAt(J, D, 'ult', 0, 0, 20);
  for (let i = 0; i < Math.round(A.self.dur / DT); i++) { D.b.vz = A.self.speed; D.b.z += A.self.speed * DT; step([J]); }
  step([J], 30);
  check("Airavata's Charge (ride): its dmg and push along the ride, once; beside the path is safe; gone after the ride", L.calls.length === 1 && L.calls[0].d === A.dmg && near(L.calls[0].kz, A.kb, 1e-6) && L.calls[0].ky === A.ky
    && L.calls[0].kind === 'airavata' && Out.calls.length === 0 && J.sp.zones.length === 0 && J.sp.shots.length === 0, JSON.stringify(L.calls));
}
{
  // Chain Lightning: crosshair target, then nearest to the last link (distance, then id), t1.dmg per link
  const I = inst();
  const C = mkF('C', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 15), Wb = mkF('wb', 2, 'fire', 2, 5, 15), Wa = mkF('wa', 3, 'fire', 3, -5, 15), X = mkF('X', 4, 'fire', 4, -5, 21), Far = mkF('far', 5, 'fire', 5, 30, 15);
  I.ctx.fighters.push(C, V, Wb, Wa, X, Far);
  castAt(I, C, 't1', 0, 1.15, 15);
  const m = I.sent.find((q) => q.t === 'cast' && q.s === 't1');
  check('Chain Lightning: [V, wa (tie with wb broken by id), X]; t1.dmg per link; three arcs', m.ch.join() === 'V,wa,X' && V.calls[0].d === EL.storm.t1.dmg[0] && Wa.calls[0].d === EL.storm.t1.dmg[1] && X.calls[0].d === EL.storm.t1.dmg[2] && Wb.calls.length === 0 && Far.calls.length === 0
    && evs(I, 'arc', 'chain').map((e) => e.pow).join() === '1,2,3', JSON.stringify(m.ch));
  // the same event on another client where only X is local: it hurts X once, the others are remote there
  const R = inst({ host: false, id: 'r' });
  const rf = (f, local) => { const g = mkF(f.id, f.num, f.el, f.team, f.b.x, f.b.z, local); return g; };
  const rX = rf(X, true), rest = [C, V, Wb, Wa, Far].map((f) => rf(f, false)); R.ctx.fighters.push(...rest, rX);
  R.sp.onNet(JSON.parse(JSON.stringify(m)));
  check('  replayed on the client that simulates X: X takes the damage of its link, nothing else is hurt there', rX.calls.length === 1 && rX.calls[0].d === EL.storm.t1.dmg[2] && rest.every((f) => f.calls.length === 0));
  const bad = (f) => { const c = JSON.parse(JSON.stringify(m)); c.id += 100 + Math.floor(Math.random() * 1000); f(c); R.sp.onNet(c); };
  bad((c) => { c.ch = ['far', 'X']; });            // link 0 nowhere near the crosshair
  bad((c) => { c.ch = ['V', 'X']; });              // X is 7.8 m from V: fine... but then the X client must hurt with link 2 damage (dmg[1])
  const n1 = rX.calls.length, d1 = rX.calls[n1 - 1].d;
  bad((c) => { c.ch = ['V', 'wb', 'wa', 'X']; });   // four links
  bad((c) => { c.ch = ['V', 'V']; });               // duplicate
  bad((c) => { c.ch = ['C']; });                    // the caster
  bad((c) => { c.ch = [5]; });
  bad((c) => { rX.b.x = 20; c.ch = ['V', 'X']; });  // X walked far from V: its client refuses the link
  rX.b.x = -5;
  check('  a forged chain: link 0 far from the crosshair stops it; too many links, duplicates, the caster, non-strings are rejected; a link far from the last is refused by its target',
    n1 === 2 && d1 === EL.storm.t1.dmg[1] && rX.calls.length === 2 && R.sp.netErrors === 0, JSON.stringify(rX.calls.map((c) => c.d)));
}
{
  // Rainbow Bow at 20 m: the middle arrow hits for 9, push 4; Thunder Drop landing
  const I = inst();
  const C = mkF('C', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 20); I.ctx.fighters.push(C, V);
  castAt(I, C, 't2', 0, 1.3, 20); step([I], 60);
  check('Rainbow Bow: the middle arrow hits for 9 (push 4), the side arrows spread past', V.calls.length === 1 && V.calls[0].d === 9 && near(V.calls[0].kz, 4, 0.2) && I.sp.shots.length === 0, JSON.stringify(V.calls));
  const A = EL.storm.t3, { I: J, V: W } = techRig('storm', 't3', 3, 0, { tx: 0, tz: 0 });
  const far = mkF('far', 2, 'fire', 2, 8, 0); J.ctx.fighters.push(far);
  check('Thunder Drop landing: 24 within 4 m, stun 0.4, a slam event; 8 m away is safe', W.calls.length === 1 && W.calls[0].d === A.dmg && W.calls[0].st.stun === 0.4 && far.calls.length === 0 && evs(J, 'slam', 'drop').length === 1);
}
{
  // Storm Mantle: strikers are shocked (on their own client), his blows chain 4 to the foe nearest the one he hits
  const { bus, H, C, hA, rB, cB, rA } = pair('storm', 'fire');
  hA.status.mantle = 4; rA.status.mantle = 1;                 // the snapshot shows it on the other client
  cB.b.z = 1.6; rB.b.z = 1.6; cB.yaw = rB.yaw = Math.PI;
  C.sp.melee(cB, { dx: 0, dz: -1, n: 0 }); flush(C);
  bus.deliver(); bus.deliver();
  check('Storm Mantle: a fire jab on Indra (host) is answered by a t4.shock damage shock, stun t4.shockStun, applied on the striker\'s own client only',
    hA.calls.length === 1 && hA.calls[0].d === 8 && cB.calls.length === 1 && cB.calls[0].d === EL.storm.t4.shock && cB.calls[0].kind === 'mantle' && cB.calls[0].st.stun === EL.storm.t4.shockStun && rB.calls.length === 0
    && H.sent.filter((m) => m.t === 'cast' && m.ret).length === 1 && !C.sent.some((m) => m.ret), JSON.stringify([hA.calls, cB.calls]));
  const I = inst();
  const A = mkF('A', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 1.6), W = mkF('W', 2, 'fire', 2, 3, 1.6), X = mkF('X', 3, 'fire', 3, -4, 1.6); I.ctx.fighters.push(A, V, W, X);
  A.status.mantle = 3; I.sp.melee(A, { dx: 0, dz: 1, n: 0 }); flush(I);
  check('  his jab chains t4.chain to the foe nearest the victim (W at 3 m, not X at 4 m) with an arc', V.calls.length === 1 && V.calls[0].d === 8 && W.calls.length === 1 && W.calls[0].d === EL.storm.t4.chain && W.calls[0].kind === 'chain' && X.calls.length === 0 && evs(I, 'arc', 'mantle').length === 1);
  const R = inst({ host: false, id: 'r' });
  const rA2 = mkF('A', 0, 'storm', 0, 0, 0, false), rW = mkF('W', 2, 'fire', 2, 3, 1.6); R.ctx.fighters.push(rA2, rW);
  const m = I.sent.find((q) => q.t === 'cast' && q.melee);
  R.sp.onNet({ ...JSON.parse(JSON.stringify(m)), from: 'A' });
  check('  a remote Indra whose snapshot shows no mantle gets no chain', m.mt === 1 && m.cj === 'W' && rW.calls.length === 0);
  rA2.status.mantle = 1; R.sp.onNet({ ...JSON.parse(JSON.stringify(m)), id: m.id + 1, from: 'A' });
  check('  ...and with it showing, the chain lands on W\'s client', rW.calls.length === 1 && rW.calls[0].d === EL.storm.t4.chain);
}
{
  // Yama's staff: reach 2.6 (a fist at 2.85 m misses), x1.15, the finisher marks; Kaladanda pow 3 marks; Pasha roots and drags
  const sj = meleeRig('shade', 0, { vz: 2.85 }).c, fj = meleeRig('fire', 0, { vz: 2.85 }).c, sf = meleeRig('shade', 3).c;
  check('Yama staff reach 2.6 (fist misses at 2.85 m), 8 x1.15 = 9, the rising finisher marks 5 s', sj && sj.d === 9 && !fj && sf && sf.d === Math.round(13 * 1.15) && sf.st.mark === 5);
  const { I, V } = hitRig({ el: 'shade' });
  castAt(I, I.ctx.fighters[0], 'heavy', 0, 1.2, 10, 3); step([I], 30);
  check('Kaladanda pow 3: 32 and mark 5', V.calls.length === 1 && V.calls[0].d === 32 && V.calls[0].st.mark === 5);
  const J = inst();
  const C = mkF('C', 0, 'shade', 0, 0, 0), P = mkF('P', 1, 'water', 1, 0, 8), Q = mkF('Q', 2, 'fire', 2, 0, 9.5); J.ctx.fighters.push(C, P, Q);
  castAt(J, C, 'special', 0, 1.2, 8); step([J], 40);
  check('Pasha: the first foe caught takes its dmg, is rooted for status.root, dragged toward Yama (push = kb, negative); the one behind is safe', P.calls.length === 1 && P.calls[0].d === EL.shade.special.dmg && P.calls[0].st.root === EL.shade.special.status.root && EL.shade.special.kb < 0 && near(P.calls[0].kz, EL.shade.special.kb, 0.01) && Q.calls.length === 0);
}
{
  // Gate of Naraka: a wall that blocks, shadows that slow near it, chipped harder by lightning, the shadows end with the gate
  const I = inst();
  const C = mkF('C', 0, 'shade', 0, 0, 0), V = mkF('V', 1, 'water', 1, 2, 12), X = mkF('X', 2, 'fire', 2, 6, 16), St = mkF('St', 3, 'storm', 3, 0, 20); St.yaw = Math.PI;
  I.ctx.fighters.push(C, V, X, St);
  castAt(I, C, 'shape', 0, 0, 10); step([I], 30);
  check('Gate: foes within 3 m slowed to 0.55, 6 m away not', near(V.env.slow, 0.55, 1e-9) && X.env.slow === 1);
  const id = castAt(I, St, 'primary', 0, 1.4, 0); step([I], 30);
  const p = I.sp.constructs.find((q) => near(q.x, 0.5, 0.6));
  check('  a Spark Bolt chips a gate piece x1.5 (110 -> 101)', p && I.sp.constructs.some((q) => q.hp === 101) && !shotById(I, id) && C.calls.length === 0, I.sp.constructs.map((q) => q.hp).join());
  for (const q of I.sp.constructs) q.hp = 0.01;
  castAt(I, St, 'heavy', -2.5, 1.4, 0, 3); castAt(I, St, 'heavy', 2.5, 1.4, 0, 3);
  for (let i = 0; i < 40; i++) { for (const q of I.sp.constructs) { I.sp.onNet({ t: 'clash', c: 7e10 + i * 10 + I.sp.constructs.indexOf(q), what: 'chip', el: 'storm', x: q.x, y: 1, z: q.z, ts: clock.t, p: [q.id, 0] }); } step([I]); }
  check('  when the gate is gone its shadows go too', I.sp.constructs.length === 0 && !I.sp.zones.some((z) => z.kind === 'grasp'));
}
{
  // Final Judgment: dmg + `missing` of the missing health, on each victim's own client; marked
  const I = inst();
  const C = mkF('C', 0, 'shade', 0, 0, 0), V = hpF('V', 1, 'water', 1, 0, 10), W = hpF('W', 2, 'fire', 2, 3, 12), O = hpF('O', 3, 'fire', 3, 0, 20), R = mkF('R', 4, 'earth', 4, -2, 10, false);
  V.hp = 40; I.ctx.fighters.push(C, V, W, O, R);
  const t0 = clock.t; castAt(I, C, 'ult', 0, 0, 10);
  step([I], 58);
  const early = V.calls.length;
  step([I], 4);
  check('Final Judgment: after 1 s, dmg + missing x 60 lost on the wounded, dmg on the whole, mark; outside and remote untouched',
    early === 0 && V.calls.length === 1 && near(V.calls[0].d, EL.shade.ult.dmg + EL.shade.ult.missing * (MAXHP - 40), 1e-9) && V.calls[0].st.mark === EL.shade.ult.status.mark && W.calls[0].d === EL.shade.ult.dmg && O.calls.length === 0 && R.calls.length === 0 && evs(I, 'impact', 'judgment').length === 1, JSON.stringify([V.calls, W.calls]));
}
{
  // Soul Drain: t1.dmg per 0.25 s to the foe nearest in the 30 degree cone; Yama heals half on his own client; ends with the act
  const { bus, H, C, hA, cB, rA } = pair('shade', 'water');
  cB.b.z = 6; C.ctx.fighters[0].b.z = 6; H.ctx.fighters[1].b.z = 6;
  const W = mkF('bot0', 4, 'fire', 2, 3, 3), rW = mkF('bot0', 4, 'fire', 2, 3, 3, false); H.ctx.fighters.push(W); C.ctx.fighters.push(rW);      // 45 degrees off
  hA.heals = []; hA.heal = function (n) { this.heals.push(n); }; rA.heals = []; rA.heal = function (n) { this.heals.push(n); };
  hA.act = rA.act = 'drain';
  castAt(H, hA, 't1', 0, 1, 6); bus.deliver();
  for (let i = 0; i < 60; i++) { step([H, C]); bus.deliver(); }
  const d = cB.calls.filter((c) => c.kind === 'drain');
  check('Soul Drain: 4 ticks of t1.dmg in 1 s on the victim (its client), Yama heals dmg x heal each on his own, the foe outside the cone is safe',
    d.length === 4 && d.every((c) => c.d === EL.shade.t1.dmg) && hA.heals.length === 4 && hA.heals.every((h) => h === EL.shade.t1.dmg * EL.shade.t1.heal) && rA.heals.length === 0 && W.calls.length === 0 && evs(C, 'arc', 'drain').length === 4
    && H.sp.zones.find((z) => z.kind === 'drain').tgt === 'c', `${d.length} ${hA.heals}`);
  hA.act = rA.act = 'idle'; step([H, C], 20);
  const J = inst(), Y = hpF('Y', 0, 'shade', 0, 0, 0), T = mkF('T', 1, 'water', 1, 0, 5); Y.act = 'drain'; J.ctx.fighters.push(Y, T);
  castAt(J, Y, 't1', 0, 1, 5); step([J], 120);
  check('  a full 1.5 s channel ticks six times', T.calls.filter((c) => c.kind === 'drain').length === 6 && Y.heals.length === 6 && !J.sp.zones.length, `${T.calls.length} ${Y.heals}`);
  { // the foe the controller locked on (o.v) is the only one drained, even with a nearer foe in the cone; it travels in the cast
    const K = inst(), Y2 = hpF('Y', 0, 'shade', 0, 0, 0), N = mkF('N', 1, 'water', 1, 0, 4), Fr = mkF('F', 2, 'fire', 2, 0.3, 6); Y2.act = 'drain'; K.ctx.fighters.push(Y2, N, Fr);
    K.sp.cast(Y2, 't1', { ox: 0, oy: 1.4, oz: 0, dx: 0, dy: 0, dz: 1, tx: 0, ty: 1, tz: 6, pow: 2, n: 0, v: 'F' }); const ce = K.sent.find((m) => m.t === 'cast' && m.s === 't1'); flush(K); step([K], 60);
    check('  Soul Drain drains only the locked foe (cast dv), not the nearer one', ce && ce.dv === 'F' && Fr.calls.filter((c) => c.kind === 'drain').length >= 3 && N.calls.length === 0, `${ce && ce.dv} ${Fr.calls.length} ${N.calls.length}`);
  }
  check('  the channel ends when Yama stops (on both clients)', !H.sp.zones.some((z) => z.kind === 'drain') && !C.sp.zones.some((z) => z.kind === 'drain') && cB.calls.filter((c) => c.kind === 'drain').length === 4);
}
{
  // Karma Mirror: `share` of what he really lost goes back, applied by the attacker's own client; two mirrors do not loop
  const bus = makeBus();
  const H = inst({ host: true, id: 'h', bus }), C = inst({ host: false, id: 'c', bus });
  const Yh = hpF('h', 0, 'shade', 0, 0, 0), rY = mkF('h', 0, 'shade', 0, 0, 0, false), Ac = hpF('c', 1, 'shade', 1, 0, 10), rAc = mkF('c', 1, 'shade', 1, 0, 10, false);
  Ac.yaw = rAc.yaw = Math.PI; Yh.status.mirror = 3; rY.status.mirror = 1; Ac.status.mirror = 3; rAc.status.mirror = 1;
  H.ctx.fighters.push(Yh, rAc); C.ctx.fighters.push(Ac, rY);
  castAt(C, Ac, 'primary', 0, 1.2, 0);
  for (let i = 0; i < 40; i++) { step([H, C]); bus.deliver(); }
  const back = Ac.calls.filter((c) => c.kind === 'mirror');
  check('Karma Mirror: Yama takes 10, the attacker (a Yama with his own mirror) takes share x 10 back on his own client, and nothing bounces again',
    Yh.calls.length === 1 && Yh.calls[0].d === 10 && back.length === 1 && near(back[0].d, 10 * EL.shade.t2.share, 1e-9) && back[0].by === 'h' && Yh.calls.length === 1
    && [...H.sent, ...C.sent].filter((m) => m.ret).length === 1 && rAc.calls.length === 0, JSON.stringify([Yh.calls, Ac.calls]));
  const ret = H.sent.find((m) => m.ret), n = Ac.calls.length;
  const tw = (f) => { const m = JSON.parse(JSON.stringify(ret)); m.id = 9e5 + Math.floor(Math.random() * 1e5); f(m); C.sp.onNet(m); };
  tw((m) => { m.from = 'x'; });                 // not sent by the mirror's own client
  tw((m) => { m.dmg = 80; });
  tw((m) => { m.w = 'blaze'; });
  tw((m) => { m.el = 'fire'; });
  tw((m) => { m.melee = 1; });
  tw((m) => { m.w = 'mantle'; m.el = 'storm'; m.dmg = 5; });     // h is no Indra
  rY.status.mirror = 0; tw(() => {});                            // the snapshot shows no mirror
  check('  forged answers (wrong sender, too much, unknown kind, wrong element, mixed flags, no mirror in the snapshot) do nothing', Ac.calls.length === n && C.sp.netErrors === 0);
  rY.status.mirror = 1;
  for (let i = 0; i < 4; i++) tw((m) => { m.dmg = 40; });
  check('  one mirror hands back at most 60 per 5 s', Ac.calls.length - n === 2 && near(Ac.calls.slice(n).reduce((a, c) => a + c.d, 0), 60 - back[0].d, 1e-9), JSON.stringify(Ac.calls.slice(n).map((c) => c.d)));
}
{
  // Buffalo Charge: rides on Yama, 16 and push 12 once per foe
  const { I, C, V } = techRig('shade', 't3', 0, 3);
  for (let i = 0; i < 40; i++) { C.b.vz = 18; C.b.z += 18 * DT; step([I]); }
  check('Buffalo Charge: 16, push 12 along the ride, once', V.calls.length === 1 && V.calls[0].d === 16 && near(V.calls[0].kz, 12, 1e-6) && V.calls[0].kind === 'buffalo');
}
{
  // Death's Shroud: blinds and withers foes (4 per second), restores Yama (3 per second); fire burns its edge away (host)
  const I = inst();
  const C = hpF('C', 0, 'shade', 0, 0, 0), V = mkF('V', 1, 'water', 1, 2, 1), Fi = mkF('Fi', 2, 'fire', 2, 0, -12); I.ctx.fighters.push(C, V, Fi);
  castAt(I, C, 't4', 0, 0, 5); step([I], 125);
  const d = V.calls.filter((c) => c.kind === 'dot');
  check("Death's Shroud: foes inside blinded, 4 per second; Yama heals 3 per second", V.env.blind && d.length === 2 && d.every((c) => c.d === 4 && c.el === 'shade') && C.heals.length === 2 && C.heals.every((h) => h === 3), `${d.length} ${C.heals}`);
  castAt(I, Fi, 'primary', 0, 1.4, 0); step([I], 30);
  check('  a fire bolt through it burns 1.5 m off its radius (5 -> 3.5)', I.sp.zones.find((z) => z.kind === 'shroud').r === 3.5 && evs(I, 'react', 'burnaway').length === 1);
}
{
  // lightning electrifies water: a slick, the arena pool; a storm + water shot tie leaves a shock zone
  const I = inst();
  const C = mkF('C', 0, 'storm', 0, 0, 0), V = mkF('V', 1, 'fire', 1, 0.5, 8); V.status.wet = 1; I.ctx.fighters.push(C, V);
  inject(I, 'slick', 0, 8);
  castAt(I, C, 'heavy', 0, 0.3, 8, 2); step([I], 40);
  const sh = I.sp.zones.find((z) => z.kind === 'shock');
  check('a vajra through a slick electrifies it: a shock zone (storm, owner the caster) that hurts the wet foe standing in it (x CONDUCT)',
    sh && sh.owner === 'C' && sh.el === 'storm' && V.calls.some((c) => c.kind === 'dot' && c.el === 'storm' && c.d === conduct(2)) && C.calls.length === 0, JSON.stringify(I.sp.zones.map((z) => z.kind)));
  const J = inst();
  const D = mkF('D', 0, 'storm', 0, -17, -24); J.ctx.fighters.push(D);
  castAt(J, D, 'primary', -17, 0.2, -16); step([J], 20);
  check('  a bolt skimming the arena pool electrifies it', J.sp.zones.some((z) => z.kind === 'shock' && z.x > -20 && z.x < -14));
  const { I: K } = duel('storm', 1, 'water', 2);
  check('  storm vs water shots that tie leave a shock zone', K.sp.zones.length === 1 && K.sp.zones[0].kind === 'shock', JSON.stringify(K.sp.zones.map((z) => z.kind)));
}
{
  // grabs: Thunder Grip stuns; Grip of Judgment marks and restores Yama on his own client
  for (const el of ['storm', 'shade']) {
    const { bus, H, hA, cB, rA } = grabPair(el);
    hA.heals = []; hA.heal = function (n) { this.heals.push(n); }; rA.heals = []; rA.heal = function (n) { this.heals.push(n); };
    const g = H.sp.grab(hA, { dx: 0, dz: 1 }); bus.deliver(); bus.deliver();
    H.sp.throwHeld(hA, { v: 'c', g, dx: 0, dy: 0, dz: 1 }); flush(H); bus.deliver();
    const t = cB.got.find((x) => x[0] === 'thrown'), G = EL[el].grab;
    const ok = t && t[4] === G.dmg && near(t[3], G.speed, 1e-9) && t[2] === G.up && (el === 'storm' ? t[5].status.stun === G.status.stun : t[5].status.mark === G.status.mark && hA.heals.join() === String(G.heal) && rA.heals.length === 0 && evs(H, 'heal', 'grab').length === 1);
    check(`${G.name}: ${G.dmg}, ${G.speed} + ${G.up} up, ${el === 'storm' ? 'stun ' + G.status.stun : 'mark ' + G.status.mark + ' and Yama heals ' + G.heal + ' on his own client'}`, ok, JSON.stringify(t));
  }
}
{
  // replay of every remaining slot of the two kits on a second client, and junk storm / shade events
  for (const el of ['storm', 'shade']) for (const slot of ['primary', 'heavy', 'shape', 'move', 'special', 'ult']) {
    const { bus, H, C, hA } = pair(el, 'water');
    hA.b.z = -6; C.ctx.fighters[1].b.z = -6;
    castAt(H, hA, slot, 2, 0.5, 6, 3, 2);
    bus.deliver();
    const same0 = snapAll(H) === snapAll(C);
    step([H, C], 20); bus.deliver();
    check(`${el}.${slot} replays on the other client with the same entities`, same0 && snapAll(H) === snapAll(C), `\n   host ${snapAll(H)}\n   cli  ${snapAll(C)}`);
  }
  const T = inst(), Sg = mkF('S', 0, 'storm', 0, 0, 0), Yg = mkF('Y', 1, 'shade', 1, 3, 0); T.ctx.fighters.push(Sg, Yg);
  castAt(T, Yg, 'shape', 3, 0, 8); castAt(T, Sg, 't1', 0, 1, 8);
  const [gate, chain] = T.sent.filter((m) => m.t === 'cast');
  const R = inst({ host: false, id: 'r' });
  const tw = (m, f) => { const c = JSON.parse(JSON.stringify(m)); f(c); R.sp.onNet(c); };
  tw(gate, (c) => { c.pc[4] = 50; }); tw(gate, (c) => { c.id++; c.pc = new Array(42).fill(1); }); tw(chain, (c) => { c.ch = 'V'; });
  tw(chain, (c) => { c.id++; c.ch = [{}]; });
  castAt(T, Sg, 'move', 0, 0, 10); const blink = T.sent.filter((m) => m.t === 'cast').pop();
  tw(blink, (c) => { c.tz = 40; });                                 // a Lightning Step burst 40 m away: farther than the 12 m kit allows
  R.sp.onNet({ t: 'cast', melee: 1, id: 77, f: 'S', n: 0, team: 0, el: 'storm', ts: clock.t, x: 0, y: 0, z: 0, dx: 0, dz: 1, reach: 2.2, k: 0, mt: 2 });
  R.sp.onNet({ t: 'cast', melee: 1, id: 78, f: 'S', n: 0, team: 0, el: 'storm', ts: clock.t, x: 0, y: 0, z: 0, dx: 0, dz: 1, reach: 2.2, k: 0, mt: 1, cj: {} });
  R.sp.onNet({ t: 'cast', ret: 1, grab: 1, id: 79, f: 'S', n: 0, team: 0, el: 'storm', ts: clock.t, x: 0, y: 0, z: 0, w: 'mantle', v: 'q', dmg: 5 });
  check('invalid gate boxes, chain lists, a too-far blink, melee mt / cj and mixed flags create nothing', R.sp.constructs.length === 0 && R.sp.zones.length === 0 && R.sp.netErrors === 0 && !R.sp.events.some((e) => e.what === 'blink'));
  tw(blink, () => {});
  check('  the untouched blink does (two bursts)', R.sp.events.filter((e) => e.type === 'impact' && e.what === 'blink').length === 2);
  tw(gate, () => {});
  check('  the untouched gate does', R.sp.constructs.length === 6 && R.sp.zones.length === 1);
}
{
  // late joiner: storm cloud, gate + shadows, a burnt shroud, a shock zone
  const bus = makeBus();
  const H = inst({ host: true, id: 'h', bus });
  const S = mkF('h', 0, 'storm', 0, 0, 0), Y = mkF('bot0', 4, 'shade', 1, 10, 0); H.ctx.fighters.push(S, Y);
  castAt(H, S, 'shape', 0, 0, 10); castAt(H, Y, 'shape', 10, 0, 10); castAt(H, Y, 't4', 10, 0, 0);
  H.sp.zones.find((z) => z.kind === 'shroud').r = 3.5;
  step([H], 30); bus.q.length = 0;
  const J = inst({ host: false, id: 'J', bus });
  J.ctx.fighters.push(mkF('h', 0, 'storm', 0, 0, 0, false), mkF('bot0', 4, 'shade', 1, 10, 0, false));
  H.sp.syncFor('J'); bus.deliver();
  const kinds = (I) => JSON.stringify(I.sp.zones.map((z) => [z.id, z.kind, z.r, z.rid, z.x1, z.z1].join()).sort());
  check('late joiner gets the storm cloud, the gate (6 gate pieces) with its shadows (segment, rid) and the shroud at its burnt radius', snap(H) === snap(J) && kinds(H) === kinds(J)
    && J.sp.constructs.filter((p) => p.kind === 'gate').length === 6 && J.sp.zones.some((z) => z.kind === 'shroud' && z.r === 3.5), `\n   host ${kinds(H)}\n   join ${kinds(J)}`);
}

// ======================================================================
console.log('--- 20. round 4 data (docs/ROUND4.md sections 2..5)');
{
  const acts = ['breaker', 'launcher', 'signature', 'smash1', 'smash2', 'flurry', 'airstrike', 'meteor', 'ram'];
  check('MELEE 7..15: Breaker .. Ram with breakGuard, launch, spike and the Meteor shock', MELEE.slice(7, 16).map((m) => m.act).join() === acts.join()
    && MELEE[7].breakGuard > 0 && MELEE[8].launch && MELEE[14].spike && MELEE[14].ky < 0 && MELEE[14].shock.radius > 0 && MELEE[9].sig && MELEE.every((m) => m.act.length <= 16 && m.reach > 0 && m.arc > 0));
  const ids = COMBOS.map((c) => c.id);
  check('COMBOS: every string of the table, each pointing at a MELEE blow, no two alike', ['chain', 'breaker', 'launcher', 'signature', 'smash', 'flurry', 'air', 'meteor', 'ram'].every((i) => ids.includes(i))
    && COMBOS.every((c) => Number.isInteger(c.k) && MELEE[c.k] && (c.ctx === 'ground' || c.ctx === 'air') && /^[LHK]*$/.test(c.seq) && c.name && c.desc)
    && new Set(COMBOS.filter((c) => c.seq).map((c) => c.ctx + c.seq)).size === COMBOS.filter((c) => c.seq).length);
  let ok = true, why = '';
  for (const el of ELEMENTS) {
    const K = EL[el], S = K.combo && K.combo.sig, R = K.rage, W = K.wrath, F = K.finisher, E = K.emotes;
    const good = S && S.name && S.act && S.act.length <= 16 && S.dmg > 0 && R && R.act === 'awaken' && R.radius > 0 && R.time > 0 && W && ['serpent', 'spout', 'rubble', 'twister', 'skybolt', 'preta'].includes(W.kind)
      && W.n >= 1 && W.every > W.gap && F && F.name && F.hit > 0 && F.hit < F.dur && Array.isArray(E) && E.length === 4 && E.every((m) => m.id && m.name && /^em_/.test(m.act) && m.act.length <= 16 && m.dur > 0 && typeof m.loop === 'boolean');
    if (!good) { ok = false; why += ' ' + el; }
  }
  check('every deva: combo.sig, rage, wrath (one of the six kinds), finisher (hit before the end), four emotes', ok, why);
  check('the six wrath kinds are one each; FIN_HP 20; cast keys rage and wrath', new Set(ELEMENTS.map((el) => EL[el].wrath.kind)).size === 6 && FIN_HP === 20 && CAST_KEYS.join() === 'rage,wrath');
  check("Indra's ultimate is a ride (no lane fields)", EL.storm.ult.self.type === 'ride' && EL.storm.ult.radius > 0 && EL.storm.ult.width === undefined);
}

console.log('--- 21. six fighters');
{
  const I = inst();
  const C = mkF('bot0', 6, 'storm', 6, 0, 0), V = mkF('V', 2, 'water', 2, 3, 0), W = mkF('W', 10, 'fire', 10, -3, 0), X = mkF('X', 8, 'earth', 8, 0, 3), Y = mkF('Y', 0, 'wind', 0, 0, -3);
  I.ctx.fighters.push(C, V, W, X, Y); C.bot = true;
  castAt(I, C, 'special', 0, 0, 5); step([I], 30);
  check('a Thunderclap by num 6 hits nums 2, 10, 8 and 0 once each (masks are 1 << (num & 15))', [V, W, X, Y].every((f) => f.calls.length === 1));
}

console.log('--- 22. combo blows');
for (const el of ELEMENTS) {
  let ok = true, why = '';
  for (let k = 7; k < MELEE.length; k++) {
    const M = MELEE[k], R = MELEE_EL[el], S = M.sig ? EL[el].combo.sig : null;
    const place = k === 13 ? { vy: 2, vz: 1.2 } : k === 14 ? { vy: -2, vz: 1.2 } : {};
    const { I, c } = meleeRig(el, k, place);
    const dmg = Math.round(S ? S.dmg : M.dmg * R.dmg), kb = S ? S.kb : M.kb * R.kb, ky = S ? S.ky : M.ky;
    const rid = S ? S.status : M.finisher && R.finisher.status ? R.finisher.status : R.status;
    const good = c && c.d === dmg && near(c.kz, kb, 1e-9) && c.ky === ky && Object.keys(rid || {}).every((s) => c.st[s] === rid[s]) && (!M.down || c.st.down === M.down)
      && evs(I, 'hit', 'melee')[0].pow === k + 1 && evs(I, 'cast', 'melee')[0].what === (S ? S.act : M.act);
    if (!good) { ok = false; why += ` k${k}:${JSON.stringify(c)}`; }
  }
  check(`combo blows k 7..15 (${el}): numbers from MELEE / combo.sig, riders, the deva's signature act`, ok, why);
}
{
  const I = inst();
  const A = mkF('A', 0, 'earth', 0, 0, 0), V = mkF('V', 1, 'fire', 1, 0, 1.6); V.status.guard = 1; I.ctx.fighters.push(A, V);
  I.sp.melee(A, { dx: 0, dz: 1, n: 7 }); flush(I);
  check('Breaker on a guarding foe: his guard drops, a stagger of breakGuard, info.breakGuard', V.status.guard === 0 && V.calls[0].st.stun === MELEE[7].breakGuard && V.calls[0].bg === MELEE[7].breakGuard);
  const J = inst(), S = EL.water.combo.sig;
  const B = mkF('B', 0, 'water', 0, 0, 0), F1 = mkF('F1', 1, 'fire', 1, 0, S.radius - 0.4), F2 = mkF('F2', 2, 'fire', 2, 1, 1.5), Bk = mkF('Bk', 3, 'fire', 3, 0, -2); J.ctx.fighters.push(B, F1, F2, Bk);
  J.sp.melee(B, { dx: 0, dz: 1, n: 9 }); flush(J);
  check(`Tidal Crash: a wave through everyone in front within ${S.radius} m (beyond the reach), wet and chill; not behind`, F1.calls.length === 1 && F2.calls.length === 1 && Bk.calls.length === 0
    && F1.calls[0].d === S.dmg && F1.calls[0].st.wet === S.status.wet && F1.calls[0].st.chill === S.status.chill);
  check('  the Signature leaves a cosmetic sig zone (what = element) in front', J.sp.zones.some((z) => z.kind === 'sig' && z.what === 'water' && z.dmg === 0));
}
{
  // Meteor: the shock where the spiked foe lands, after the fall the attacker computed
  const I = inst();
  const A = mkF('A', 0, 'fire', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 1.2), W = mkF('W', 2, 'water', 2, 1.5, 1.2); A.b.y = 4; V.b.y = 3; I.ctx.fighters.push(A, V, W);
  I.sp.melee(A, { dx: 0, dz: 1, n: 14 }); flush(I);
  const m = I.sent.find((q) => q.melee && q.k === 14), T = (-16 + Math.sqrt(256 + 2 * GRAVITY * 3)) / GRAVITY;
  check('Meteor: the cast carries the landing point under the foe and the fall time', m && m.gx === 0 && m.gy === 0 && near(m.gz, 1.2, 1e-9) && near(m.gt, T, 2e-3), JSON.stringify(m));
  const before = W.calls.length; step([I], Math.floor(T / DT) - 2); const mid = W.calls.length; step([I], 6);
  check(`  the ground shock (${MELEE[14].shock.dmg}) lands when he does, on foes beside him`, before === 0 && mid === 0 && W.calls.length === 1 && W.calls[0].d === MELEE[14].shock.dmg && W.calls[0].kind === 'mshock');
  const R = inst({ host: false, id: 'r' }); R.ctx.fighters.push(mkF('V', 1, 'water', 1, 0, 1.2));
  R.sp.onNet({ ...m, id: m.id + 1e5, gx: 30 }); R.sp.onNet({ ...m, id: m.id + 2e5, k: 0 }); R.sp.onNet({ ...m, id: m.id + 3e5, cn: -1 }); R.sp.onNet({ ...m, id: m.id + 4e5, gt: 9 });
  check('  a shock far from the blow, on a blow without one, a bad cn or fall time: rejected', R.sp.zones.length === 0 && R.ctx.fighters[0].calls.length === 0);
}
{
  // the combo counter on the victim's client: 6..9 x0.8, 10 x0.6, then the burst
  const I = inst();
  const A = mkF('A', 0, 'fire', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 1.6); I.ctx.fighters.push(A, V);
  const base = Math.round(MELEE[0].dmg * MELEE_EL.fire.dmg), d = [];
  for (let i = 0; i < 11; i++) { I.sp.melee(A, { dx: 0, dz: 1, n: 0, cn: i }); flush(I); d.push(V.calls[V.calls.length - 1].d); if (i === 9) var inv = V.status.inv; step([I], 18); }
  const want = [1, 1, 1, 1, 1, 0.8, 0.8, 0.8, 0.8, 0.6, 1].map((k) => Math.round(base * k * 10) / 10);
  check('combo scaling on the victim: hits 6..9 x0.8, 10 x0.6, a fresh count after the burst', d.join() === want.join(), d.join() + ' vs ' + want.join());
  check('  after 10 hits he bursts free (inv 0.4, event burst) and the attacker is thrown back', near(inv, 0.4, 1e-9) && evs(I, 'burst').length === 1 && A.calls.some((c) => c.kind === 'burst' && c.kz < 0));
  check('  hit events carry by and the count (cn)', evs(I, 'hit', 'melee').map((e) => e.cn).join() === '1,2,3,4,5,6,7,8,9,10,1' && evs(I, 'hit', 'melee').every((e) => e.by === 'A'));
  step([I], 130); I.sp.melee(A, { dx: 0, dz: 1, n: 0 }); flush(I);
  check('  more than 2 s between blows starts a new combo', V.calls[V.calls.length - 1].combo === 1);
}
{
  // two clients: the victim's client answers a melee blow so the attacker's HUD can count it; the burst throws him back there
  const { bus, H, C, hA, rB, cB } = pair('fire', 'water');
  const dealtTo = []; let kills = 0; hA.onDealt = (d, k) => dealtTo.push([d, k]); hA.onKill = () => kills++;
  cB.b.z = rB.b.z = 1.6; const h0 = cB.hurt; cB.hurt = function (d, ...r) { this.hp -= d; return h0.call(this, d, ...r); };
  for (let i = 0; i < 10; i++) { H.sp.melee(hA, { dx: 0, dz: 1, n: 0 }); flush(H); bus.deliver(); bus.deliver(); step([H, C], 18); }
  const ev = evs(H, 'hit', 'melee');
  check("melee receipts: the attacker's client gets a hit event per blow with by, cn and the damage really taken", ev.length === 10 && ev.every((e, i) => e.by === 'h' && e.cn === i + 1) && ev[0].d === 8 && rB.calls.length === 0, JSON.stringify(ev.map((e) => [e.cn, e.d])));
  check('  wrath for a remote victim: the attacker\'s own client credits each landed blow with its damage and blow (onDealt)', dealtTo.length === 10 && dealtTo.every((x, i) => x[0] === ev[i].d && x[1] === 0), JSON.stringify(dealtTo));
  rB.alive = false; step([H], 2);
  check('  a knock-out of that victim within 2 s of the blow is his (onKill once)', kills === 1);
  rB.alive = true;
  check('  the tenth bursts: inv on the victim, the attacker pushed back on his own client', cB.status.inv === 0.4 && hA.calls.some((c) => c.kind === 'burst') && evs(H, 'burst').length === 1);
  const n = evs(H, 'hit', 'melee').length;
  H.sp.onNet({ t: 'hit', mh: 1, sid: 5, f: 'c', by: 'h', v: 'hit', k: 0, cn: 3, d: 8, bst: 1, x: 0, y: 0, z: 1.6, from: 'h' });      // forged: the attacker speaking for the victim
  check('  a receipt not sent by the victim\'s own client is ignored', evs(H, 'hit', 'melee').length === n && hA.calls.filter((c) => c.kind === 'burst').length === 1);
}

console.log('--- 23. wrath');
function wrathRig(el, { vx = 0, vz = 10, rage = 10 } = {}) {
  const I = inst();
  const C = mkF('C', 0, el, 0, 0, 0), V = mkF('V', 1, 'fire', 1, vx, vz); C.status.rage = rage; C.rage = 0; I.ctx.fighters.push(C, V);
  return { I, C, V };
}
const wcast = (I, C, V, src) => { const o = { v: V.id, tx: V.b.x, ty: V.b.y, tz: V.b.z, ...(src || {}) }; const id = I.sp.cast(C, 'wrath', o); flush(I); return id; };
const raged = (d) => Math.round(d * EL.fire.rage.dealt * 10) / 10;
{
  const R = EL.fire.rage, { I, C, V } = wrathRig('fire', { vz: 5, rage: 0 });
  C.rage = 50; const no = I.sp.cast(C, 'rage', {}); flush(I);
  C.rage = 100; C.status.burn = 3; C.status.root = 1; const yes = I.sp.cast(C, 'rage', {}); flush(I);
  step([I], 40);
  check('awakening: refused below a full meter; at 100 a shock ring (its dmg, push), own burn / root cleared, status.rage set', !no && yes && I.sent.filter((m) => m.s === 'rage').length === 1
    && V.calls.length === 1 && V.calls[0].d === R.dmg && V.calls[0].kind === 'awaken' && near(Math.hypot(V.calls[0].kx, V.calls[0].kz), R.kb, 1e-6) && C.status.burn === 0 && C.status.root === 0 && C.status.rage === R.time);
  C.rage = 100; const again = I.sp.cast(C, 'rage', {});
  check('  a second awakening right after is refused', !again);
}
{
  const { I, C, V } = wrathRig('storm', { rage: 0 });
  const a = wcast(I, C, V);
  C.status.rage = 5; const V2 = mkF('V2', 2, 'fire', 2, 6, 6); I.ctx.fighters.push(V2);
  const b = wcast(I, C, V), c = wcast(I, C, V2), d = wcast(I, C, V);
  step([I], Math.ceil(EL.storm.wrath.gap / DT) + 1); const e = wcast(I, C, V);
  check('wrath strikes: none without status.rage; up to n per gap window (one cast each or one for both); again after the gap', !a && b && c && !d && e && I.sent.filter((m) => m.s === 'wrath').length === 3);
  const J = inst();
  const C2 = mkF('C2', 0, 'storm', 0, 0, 0), T1 = mkF('T1', 1, 'fire', 1, 4, 8), T2 = mkF('T2', 2, 'fire', 2, -4, 8); C2.status.rage = 5; J.ctx.fighters.push(C2, T1, T2);
  const id = J.sp.cast(C2, 'wrath', { targets: [{ v: 'T1' }, { v: 'T2' }, { v: 'C2' }] }); flush(J);
  const m = J.sent.find((q) => q.s === 'wrath');
  check('  one cast may carry both strikes (o.targets): w = 6 numbers each, wv = ids, sx..sz = the first source', id && m.wv.join() === 'T1,T2' && m.w.length === 12 && m.sx === m.w[3] && J.sp.zones.filter((z) => z.kind === 'skybolt').length === 2);
}
{
  const A = EL.fire.wrath, { I, V } = (() => { const r = wrathRig('fire', { vx: 0, vz: 12 }); return r; })();
  const C = I.ctx.fighters[0];
  wcast(I, C, V, { sx: -10, sy: 1, sz: 4 });
  const s = I.sp.shots.find((q) => q.kind === 'serpent');
  for (let i = 0; i < Math.ceil(A.life / DT) && !V.calls.length; i++) { V.b.x += 4 * DT; step([I]); }
  check(`Tongues of Agni: a serpent from the flame (sx) homes on a moving foe: ${raged(A.dmg)} (x1.3 in wrath), burn`, s && s.sx === -10 && V.calls.length === 1 && V.calls[0].d === raged(A.dmg) && V.calls[0].st.burn === A.status.burn && V.calls[0].kind === 'serpent', JSON.stringify(V.calls));
}
{
  const A = EL.water.wrath, { I, C, V } = wrathRig('water');
  wcast(I, C, V, { sx: -20, sy: 0, sz: -20 });
  step([I], Math.floor(A.delay / DT) - 2); const early = V.calls.length; step([I], 4);
  check(`Tide: the spout bursts after ${A.delay} s: ${raged(A.dmg)}, up ${A.ky}, wet`, early === 0 && V.calls.length === 1 && V.calls[0].d === raged(A.dmg) && V.calls[0].ky === A.ky && V.calls[0].st.wet === A.status.wet && I.sp.zones.some((z) => z.kind === 'spout' && z.k === 1 && z.sx === -20));
}
{
  const A = EL.earth.wrath, { I, C, V } = wrathRig('earth', { vz: 8 });
  wcast(I, C, V, { sx: 3, sy: 0, sz: 2 });
  const rocks = I.sp.shots.filter((q) => q.kind === 'rubble'), hang = rocks.length === A.rocks && rocks.every((q) => q.wait > 0 && Math.hypot(q.x - 3, q.z - 2) < 2);
  step([I], 150);
  check(`Avalanche: ${A.rocks} rocks hang at the pile, then fly: ${raged(A.dmg)} each`, hang && V.calls.length === A.rocks && V.calls.every((c) => c.d === raged(A.dmg)), JSON.stringify(V.calls.map((c) => c.d)));
}
{
  const A = EL.wind.wrath, { I, C, V } = wrathRig('wind', { vz: 6 });
  wcast(I, C, V, { sx: 0, sy: 0, sz: 0 });
  for (let i = 0; i < 120; i++) { V.b.z += 3 * DT; step([I]); }
  const tick = Math.round(A.dps / 4 * EL.fire.rage.dealt * 10) / 10, z = I.sp.zones.find((q) => q.kind === 'twister');
  check(`Twister: chases the foe at ${A.speed} m/s and wears him down (${tick} a tick in wrath), pulling`, z && Math.hypot(z.x - V.b.x, z.z - V.b.z) < A.radius && V.calls.length >= 4 && V.calls.every((c) => c.d === tick && c.el === 'wind'), JSON.stringify([z && [z.x, z.z], V.b.z, V.calls.length]));
  for (let i = 0; i < 4; i++) { step([I], Math.ceil(A.gap / DT) + 1); wcast(I, C, V, { sx: 0, sy: 0, sz: 0 }); }
  check(`  at most ${A.max} twisters of one Vayu at once`, I.sp.zones.filter((q) => q.kind === 'twister').length === A.max);
}
for (const el of ['storm', 'shade']) {
  const A = EL[el].wrath, { I, C, V } = wrathRig(el);
  wcast(I, C, V);
  step([I], Math.floor(A.delay / DT) - 2); const early = V.calls.length; step([I], 4);
  const S = A.status, c = V.calls[0];
  check(`${A.name}: after ${A.delay} s, ${raged(A.dmg)} with ${Object.keys(S).join(' and ')}`, early === 0 && V.calls.length === 1 && c.d === raged(A.dmg) && Object.keys(S).every((k) => c.st[k] === S[k]) && c.kind === A.kind, JSON.stringify(V.calls));
}
{
  const I = inst();
  const A = mkF('A', 0, 'fire', 0, 0, 0), V = mkF('V', 1, 'water', 1, 0, 10); V.status.rage = 3; I.ctx.fighters.push(A, V);
  castAt(I, A, 'primary', 0, 1.4, 10); step([I], 30);
  check('damage taken while in wrath is x0.7', V.calls.length === 1 && V.calls[0].d === Math.round(EL.fire.primary.dmg * EL.fire.rage.taken * 10) / 10);
}
{
  const A = EL.water.wrath, I = inst();
  const W = mkF('W', 0, 'water', 0, 0, 0), V = mkF('V', 1, 'fire', 1, 30, 30), Al = mkF('Al', 2, 'fire', 0, -30, 0); W.status.rage = 12; I.ctx.fighters.push(W, V, Al);
  I.ctx.match.state.mode = 'teams';
  step([I], Math.round((A.rain * 2 + 0.9) / DT));      // the first soak a rain period after the wrath is seen (on the 0.25 s tick)
  const soaks = V.calls.filter((c) => c.st.wet === A.rainWet && c.d === 0);
  check(`Varuna in wrath: rain soaks every foe anywhere (wet ${A.rainWet} every ${A.rain} s); not his team-mate`, soaks.length === 2 && Al.calls.length === 0 && soaks.every((c) => c.by === 'W'), JSON.stringify(V.calls));
}
{
  // replay: the receiver accepts a wrath cast only while the caster's snapshot shows status.rage
  const { bus, H, C, hA, rA, cB } = pair('storm', 'water');
  hA.status.rage = 8; rA.status.rage = 0;
  wcast(H, hA, H.ctx.fighters[1]); bus.deliver();
  const none = C.sp.zones.filter((z) => z.kind === 'skybolt').length;
  rA.status.rage = 8; step([H, C], Math.ceil(EL.storm.wrath.gap / DT) + 1); wcast(H, hA, H.ctx.fighters[1]); bus.deliver();
  step([H, C], 40); bus.deliver();
  const forged = C.sp.zones.filter((z) => z.kind === 'skybolt').length;      // status.rage shown with no awakening seen: still refused
  hA.rage = rA.rage = 100; H.sp.cast(hA, 'rage', {}); flush(H); bus.deliver(); rA.status.rage = 8;
  step([H, C], Math.ceil(EL.storm.wrath.gap / DT) + 1); wcast(H, hA, H.ctx.fighters[1]); bus.deliver();
  step([H, C], 40); bus.deliver();
  check('wrath replay: refused while the caster shows no wrath, or shows it with no awakening seen (a forged strike); accepted after the awakening; the victim\'s client hurts', none === 0 && forged === 0 && C.sp.zones.some((z) => z.kind === 'skybolt') && cB.calls.length === 1 && cB.calls[0].kind === 'skybolt');
}

console.log('--- 24. finishers');
function finPair(opts = {}) {
  const P = pair('fire', 'water');
  P.cB.b.z = P.rB.b.z = 2; P.cB.hp = P.rB.hp = opts.hp ?? 15;
  return P;
}
{
  const F = EL.fire.finisher, { bus, H, C, hA, cB } = finPair();
  hA.rage = 0; hA.ult = 0;
  const id = H.sp.finish(hA, 'c'); flush(H); bus.deliver(); bus.deliver();
  check('finisher: the victim\'s client accepts (finv = dur when no controller), answers fack; the attacker gets fin, +30 wrath, +25 ult', id && cB.status.finv === F.dur
    && C.sent.some((m) => m.fack && m.id === id) && hA.status.fin === F.dur && hA.rage === 30 && hA.ult === 25 && evs(H, 'fin').length === 1 && evs(C, 'fin').length === 1 && evs(C, 'fin')[0].pow === 0);
  step([H, C], Math.floor(F.hit / DT) - 3); const early = cB.calls.length; step([H, C], 6);
  check(`  at ${F.hit} s the victim's client takes its remaining health, kind finisher, credited to the attacker`, early === 0 && cB.calls.length === 1 && cB.calls[0].kind === 'finisher' && cB.calls[0].d === 15 && cB.calls[0].by === 'h');
}
{
  const { bus, H, C, hA, cB } = finPair(); let seen = null, ack = null;
  cB.onFin = (a, el, F) => { seen = [a, el, F.name]; return true; }; hA.onFinAck = (v) => { ack = v; };
  H.sp.grab(hA, { fin: 1, v: 'c', dx: 0, dz: 1 }); flush(H); bus.deliver(); bus.deliver();
  step([H, C], 240);
  check('  with a controller: grab {fin: 1} routes to the finisher, onFin(attacker, el, finisher) / onFinAck(victim); the knock-out is the controller\'s', seen && seen[0] === 'h' && seen[1] === 'fire' && seen[2] === EL.fire.finisher.name && ack === 'c' && cB.calls.length === 0);
  const { bus: b2, H: H2, C: C2, hA: a2, cB: v2 } = finPair(); v2.onFin = () => false;
  H2.sp.finish(a2, 'c'); b2.deliver();
  check('  onFin false refuses: no fack', !C2.sent.some((m) => m.fack));
}
{
  const tryFin = (setup) => { const P = finPair(); setup(P); P.H.sp.finish(P.hA, 'c'); flush(P.H); P.bus.deliver(); P.bus.deliver(); return P; };
  const healthy = tryFin((P) => { P.cB.hp = P.rB.hp = 100; }), off = tryFin((P) => { P.C.ctx.match.state.settings = { finishers: false }; });
  const far = tryFin((P) => { P.cB.b.z = P.rB.b.z = 6; }), inv = tryFin((P) => { P.cB.status.inv = 0.3; });
  check('forged / refused finishers: a healthy victim, finishers switched off, too far, invulnerable: no fack, no lock', [healthy, off, far, inv].every((P) => !P.C.sent.some((m) => m.fack) && !(P.cB.status.finv > 0) && !(P.hA.status.fin > 0) && P.cB.calls.length === 0));
  const P = finPair(); let ack = 0; P.hA.onFinAck = () => { ack++; };
  const id = P.H.sp.finish(P.hA, 'c'); P.bus.q.length = 0;
  P.H.sp.onNet({ t: 'cast', fack: 1, id, f: 'h', v: 'c', el: 'fire', ts: clock.t, x: 0, y: 0, z: 2, from: 'h' });      // the attacker forging the victim's answer
  check('  a fack not sent by the victim\'s client is ignored', ack === 0 && !evs(P.H, 'fin').length);
}

console.log('--- 25. props (ctx.arena.destruct)');
function fakeD(list) {
  return { list, hits: [], ign: [], imp: 0, resets: 0, applied: null, rubble: [],
    hit(id, dmg, info) { const p = list.find((q) => q.id === id); this.hits.push({ id, dmg, el: info.el, x: info.x, dx: info.dx, dz: info.dz }); if (p) { p.hp -= dmg; if (p.hp <= 0) p.broken = true; } return 0; },
    ignite(id) { this.ign.push(id); const p = list.find((q) => q.id === id); if (p) p.burning = 4; },
    impulse() { this.imp++; }, state() { return list.map((p) => [p.id, p.hp]); }, apply(a) { this.applied = a; },
    reset() { this.resets++; for (const p of list) { p.hp = p.maxHp; p.broken = false; p.burning = 0; p.fall = null; } } };
}
const prop = (id, kind, x, z, o = {}) => ({ id, kind, x, y: 0, z, r: 0.6, h: 3, hp: 500, maxHp: 500, broken: false, burning: 0, burns: kind === 'tree', cols: [], ...o });
function withD(I, list) { const D = fakeD(list); I.ctx.arena.destruct = D; I.ctx.arena.breakables = D.list; return D; }
{
  let ok = true, why = '';
  for (const [el, kind] of [['fire', 'tree'], ['fire', 'pillar'], ['earth', 'pillar'], ['storm', 'pillar'], ['wind', 'tree']]) {
    const I = inst(), D = withD(I, [prop(7, kind, 0, 1.8)]), A = mkF('A', 0, el, 0, 0, 0); I.ctx.fighters.push(A);
    I.sp.melee(A, { dx: 0, dz: 1, n: 0 }); flush(I);
    const k = (el === 'earth' ? 2 : el === 'storm' ? 1.25 : 1) * (el === 'fire' && kind === 'tree' ? 2 : 1), want = Math.round(Math.round(MELEE[0].dmg * MELEE_EL[el].dmg) * k * 10) / 10;
    const c = I.sent.find((m) => m.t === 'clash' && m.what === 'smash');
    if (!(D.hits.length === 1 && D.hits[0].dmg === want && D.hits[0].el === el && c && c.bk.length === 8 && c.bk[0] === 7 && c.bk[7] === ELEMENTS.indexOf(el))) { ok = false; why += ` ${el}/${kind}:${JSON.stringify(D.hits)}`; }
  }
  check('a melee blow on a prop: the host sends bk [id, dmg, ix, iy, iz, dx, dz, el]; earth x2, fire on wood x2, storm x1.25', ok, why);
  const I = inst(), D = withD(I, [prop(7, 'tree', 0, 1.8)]), A = mkF('A', 0, 'fire', 0, 0, 0); I.ctx.fighters.push(A);
  I.sp.melee(A, { dx: 0, dz: 1, n: 0 }); flush(I);
  check('  fire takes hold of a prop that burns (D.ignite when D.hit did not)', D.ign.join() === '7' && D.list[0].burning > 0);
  const N = inst({ host: false, id: 'n' }), DN = withD(N, [prop(7, 'pillar', 0, 1.8)]), B = mkF('n', 0, 'earth', 0, 0, 0); N.ctx.fighters.push(B);
  N.sp.melee(B, { dx: 0, dz: 1, n: 0 }); castAt(N, B, 'primary', 0, 1.4, 1.8); step([N], 20);
  check('  a client that is not the host decides nothing on props', DN.hits.length === 0 && !N.sent.some((m) => m.t === 'clash'));
}
{
  // two clients: a shot on a prop is decided by the host and applied on both
  const { bus, H, C, hA } = pair('fire', 'water');
  const DH = withD(H, [prop('p1', 'pillar', 0, 5)]), DC = withD(C, [prop('p1', 'pillar', 0, 5)]);
  castAt(H, hA, 'primary', 0, 1.4, 5); bus.deliver();
  for (let i = 0; i < 30; i++) { step([H, C]); bus.deliver(); }
  check('a shot on a prop: one hit on the host, the same on the other client (D.hit with the impact point)', DH.hits.length === 1 && DC.hits.length === 1 && DH.hits[0].dmg === EL.fire.primary.dmg && JSON.stringify(DH.hits) === JSON.stringify(DC.hits), JSON.stringify([DH.hits, DC.hits]));
  const J = inst({ host: false, id: 'J' }); J.net.hostId = 'h'; const DJ = withD(J, [prop('p1', 'pillar', 0, 5)]);
  const forged = { t: 'clash', c: 1e10 + 77, what: 'smash', el: 'earth', x: 0, y: 1, z: 5, ts: clock.t, bk: ['p1', 400, 0, 1, 5, 0, 1, 2] };
  J.sp.onNet({ ...forged, from: 'c' }); const fromClient = DJ.hits.length;
  J.sp.onNet({ ...forged, c: 1e10 + 78, from: 'h' });
  check('a bk from a client that is not the host is ignored; from the host it applies', fromClient === 0 && DJ.hits.length === 1 && DJ.hits[0].dmg === 400);
  J.sp.onNet({ ...forged, c: 1e10 + 79, from: 'h', bk: ['p1', 'x', 0, 1, 5, 0, 1, 2, 'nope', 5, 0, 0, 0, 0, 0, 9] });
  check('  malformed bk entries are skipped', DJ.hits.length === 1 && J.sp.netErrors === 0);
}
{
  // every damage source reaches props: ring, telegraph blast, ultimate, zone ticks, a ramming zone once
  const run = (el, slot, P, tx, tz, n = 120, move) => {
    const I = inst(), D = withD(I, [P]), A = mkF('A', 0, el, 0, 0, 0); I.ctx.fighters.push(A);
    castAt(I, A, slot, tx, 0, tz);
    for (let i = 0; i < n; i++) { if (move) { A.b.vz = move; A.b.z += move * DT; } step([I]); }
    return D.hits;
  };
  const ring = run('fire', 'special', prop(1, 'pillar', 4, 0), 0, 5, 40);
  const gey = run('water', 'special', prop(1, 'pillar', 0, 10), 0, 10, 60);
  const ult = run('fire', 'ult', prop(1, 'pillar', 0, 20), 0, 20, 80);
  const dive = run('fire', 't3', prop(1, 'pillar', 0.5, 0.5), 0, 5, 120);
  const ram = run('shade', 't3', prop(1, 'pillar', 0, 6), 0, 10, 70, 18);
  check('props take a ring once, a telegraph blast, an ultimate (and its burning ground), a landing blast and then its burn zone ticks, a ramming zone once',
    ring.length === 1 && ring[0].dmg === EL.fire.special.dmg && gey.length === 1 && gey[0].dmg === EL.water.special.dmg && ult[0].dmg === EL.fire.ult.dmg && ult.slice(1).every((h) => h.dmg === 1.5)
      && dive[0].dmg === EL.fire.t3.dmg && dive.length > 4 && dive.slice(1).every((h) => h.dmg === 1.5) && ram.length === 1 && ram[0].dmg === EL.shade.t3.dmg,
    JSON.stringify({ ring, gey, ult, dive: dive.length, ram }));
}
{
  // topple: the host turns the fallen trunk into a strip hit on every client; burning props are burn zones
  const { bus, H, C, hA, cB } = pair('fire', 'water');
  const P = prop('t1', 'pillar', 0, 7), DH = withD(H, [P]); withD(C, [prop('t1', 'pillar', 0, 7)]);
  const off = mkF('off', 2, 'earth', 2, 8, 10); C.ctx.fighters.push(off);
  step([H, C]); P.fall = { x0: 0, z0: 7, x1: 0, z1: 13, t: 0.9 };
  step([H, C], 50); const early = cB.calls.length; bus.deliver();
  step([H, C], 10); bus.deliver();
  check(`a toppled trunk lands after its t: ${TOPPLE.dmg} and a knock-down on the fighters under it (their own client), not beside it`, early === 0 && cB.calls.length === 1 && cB.calls[0].d === TOPPLE.dmg && cB.calls[0].st.down > 0 && cB.calls[0].kind === 'topple' && off.calls.length === 0 && hA.calls.length === 0
    && H.sent.filter((m) => m.what === 'topple').length === 1);
  P.burning = 4; step([H, C], 20); bus.deliver(); step([H, C], 20); bus.deliver();
  const bz = (I) => I.sp.zones.filter((z) => z.kind === 'burn' && Math.hypot(z.x - P.x, z.z - P.z) < 0.01);
  check('a burning prop is one burn zone made by the host, on both clients', bz(H).length === 1 && bz(C).length === 1 && H.sent.filter((m) => m.what === 'ignite').length === 1 && bz(C)[0].r === 2.5);
  void DH;
}
{
  // late joiner and round start
  const bus = makeBus(), H = inst({ host: true, id: 'h', bus }), DH = withD(H, [prop(1, 'pillar', 0, 5), prop(2, 'tree', 3, 5)]);
  DH.list[0].hp = 120;
  const J = inst({ host: false, id: 'J', bus }), DJ = withD(J, [prop(1, 'pillar', 0, 5), prop(2, 'tree', 3, 5)]);
  H.sp.syncFor('J'); bus.deliver();
  check('a late joiner gets D.state() in sync and D.apply runs', JSON.stringify(DJ.applied) === JSON.stringify(DH.state()));
  J.ctx.match.state.phase = 'fight'; inject(J, 'mud', 0, 0); step([J]);
  const before = [DJ.resets, J.sp.zones.length];
  J.ctx.match.state.phase = 'countdown'; step([J]);
  H.sp.clear();
  check('round start: a client that is not the host clears itself and resets props when the match goes to countdown; clear() resets D', before[0] === 0 && before[1] === 1 && DJ.resets === 1 && J.sp.zones.length === 0 && DH.resets === 1);
}
{
  // Bhumi's twister / Vayu's debris: the twister shoves loose debris through D.impulse (cosmetic, every client)
  const { I, C, V } = wrathRig('wind', { vz: 6 }); const D = withD(I, []);
  wcast(I, C, V, { sx: 0, sy: 0, sz: 0 }); step([I], 60);
  check('a twister throws loose debris (D.impulse)', D.imp > 0);
}

{
  // a spell cast is accepted only from the client that owns its caster (or from the host, for a bot): nobody fires in another's name
  const I = inst(), C = mkF('C', 0, 'fire', 0, 0, 0); I.ctx.fighters.push(C);
  castAt(I, C, 'primary', 0, 1.4, 10);
  const m = I.sent.find((q) => q.t === 'cast' && q.s === 'primary');
  const R = inst({ host: false, id: 'r' }); R.ctx.fighters.push(mkF('C', 0, 'fire', 0, 0, 0, false));
  R.sp.onNet({ ...JSON.parse(JSON.stringify(m)), from: 'evil' });
  check('a spell cast relayed from a client that does not own the caster is ignored', m.from === 'C' && R.sp.shots.length === 0);
  R.sp.onNet({ ...JSON.parse(JSON.stringify(m)), id: m.id + 1, from: 'C' });
  check('  the same cast from its owner is accepted', R.sp.shots.length === 1);
  // a bot's cast comes from the host (the bot runs there), never from another client
  const Hh = inst(), bf = mkF('bot0', 1, 'fire', 1, 0, 0); bf.bot = true; Hh.ctx.fighters.push(bf);
  castAt(Hh, bf, 'primary', 0, 1.4, 10);
  const bm = Hh.sent.find((q) => q.t === 'cast' && q.s === 'primary');
  const Rb = inst({ host: false, id: 'r' }); Rb.net.hostId = 'h'; const hostId = 'h'; Rb.ctx.fighters.push(mkF('bot0', 1, 'fire', 1, 0, 0, false));
  Rb.sp.onNet({ ...JSON.parse(JSON.stringify(bm)), from: 'evil' });
  const forgedBot = Rb.sp.shots.length;
  Rb.sp.onNet({ ...JSON.parse(JSON.stringify(bm)), id: bm.id + 1, from: hostId });
  check("a bot's spell is accepted from the host only", forgedBot === 0 && Rb.sp.shots.length === 1, `host=${hostId} forged=${forgedBot} after=${Rb.sp.shots.length}`);
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
