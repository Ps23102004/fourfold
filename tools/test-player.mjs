// Controller checks (player.js): flight, the melee chain, power palm, grab / throw / break, mantle, Phoenix Dive,
// Whirlwind Kick, the self buffs and the resets. A flat floor and a fake spells module that records calls.
// node tools/test-player.mjs
import { fakeFx } from './stubs.mjs';
import assert from 'node:assert/strict';
import { box } from '../public/js/physics.js';
import { EL, ELEMENTS, MELEE, COMBOS, FIN_HP } from '../public/js/elements.js';
import { fillInput, keys, pad, newInput, CHORD } from '../public/js/input.js';
import { newFighter, attachController, COMBO_TABLE, RAGE, CHAN_MIN, PRACTICE } from '../public/js/player.js';
import { createSpells } from '../public/js/spells.js';

const DT = 1 / 60;
function world() {
  const colliders = [box(0, -2, 0, 80, 2, 80)];
  const arena = { colliders, killY: -12, spawns: [{ x: 0, y: 0, z: 0, yaw: 0 }],
    groundAt: (x, z, y = 50) => { let g = -Infinity; for (const c of colliders) if (!c.off && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && c.y1 <= y + .01 && c.y1 > g) g = c.y1; return g; } };
  const calls = [];
  const ctx = { arena, fighters: [], me: null, frozen: false, now: () => 0, match: { state: { mode: 'ffa' } }, events: [] };
  const byId = (id) => ctx.fighters.find((q) => q.id === id);
  ctx.spells = {
    events: [],
    cast(f, slot, o) {      // a wrath cast carries its strikes in o.targets: one record per strike here
      if (slot === 'wrath' && Array.isArray(o.targets)) { for (const q of o.targets) calls.push({ fn: 'cast', f: f.id, slot, cast: calls.length, tx: q.tx, tz: q.tz, v: q.v, sx: q.sx, sy: q.sy, sz: q.sz }); return; }
      calls.push({ fn: 'cast', f: f.id, slot, tx: o.tx, tz: o.tz, x: f.b.x, z: f.b.z, v: o.v, sx: o.sx, sy: o.sy, sz: o.sz, pow: o.pow });
    },
    melee(f, o) {
      calls.push({ fn: 'melee', f: f.id, n: o.n, reach: o.reach, cn: o.cn, act: f.act });
      if (MELEE[o.n] && MELEE[o.n].launch) for (const v of ctx.fighters) if (v !== f && Math.hypot(v.b.x - f.b.x, v.b.z - f.b.z) < 3) { v.b.vy = MELEE[o.n].ky; v.b.onGround = false; }      // the Launcher's lift, as spells gives it
    },
    grab(f, o) {          // the real one checks reach on the victim's client and acknowledges; here everyone is local
      calls.push({ fn: 'grab', f: f.id, v: o.v, fin: o.fin });
      if (o.fin) { const v = byId(o.v); if (v && v.onFin(f.id)) f.onFinAck(v.id); return 1; }      // the finisher exchange: fin, then fack
      for (const v of ctx.fighters) {
        if (o.v && v.id !== o.v) continue;      // like the real one: a named victim is the only one asked
        if (v === f || Math.hypot(v.b.x - f.b.x, v.b.z - f.b.z) > 2.4) continue;
        if (v.onGrab(f.id)) { f.onHeld(v.id); return 1; }
      }
      return 0;
    },
    throwHeld(f, o) { calls.push({ fn: 'throwHeld', f: f.id, v: o.v }); const v = byId(o.v); v && v.onThrown(o.dx * 18, 6, o.dz * 18, 12, { by: f.id, el: f.el, status: { burn: 3 }, down: .7 }); return 1; },
    release(f, id) { calls.push({ fn: 'release', f: f.id, v: id }); const v = byId(id); v && v.onFreed(); },
  };
  const add = (id, el, x, z, yaw = 0) => { const f = newFighter({ id, num: ctx.fighters.length, el }); ctx.fighters.push(f); attachController(ctx, f); f.respawn({ x, y: 0, z, yaw }); f.status.inv = 0; f.input.yaw = yaw; return f; };
  const step = (s) => { for (let i = 0, n = Math.round(s / DT); i < n; i++) for (const f of ctx.fighters) f.update(DT); };
  return { ctx, calls, add, step, colliders };
}
const settle = (w) => w.step(.3);
let passed = 0; const ok = (name) => { passed++; console.log('ok -', name); };

// --- flight: jump, hold jump in the air, push forward looking up, then descend and land
for (const el of ELEMENTS) {      // all six devas fly, numbers from EL[el].fly
  const w = world(), f = w.add('a', el, 0, 0); settle(w);
  f.input.jump = true; w.step(.7);
  assert.equal(f.status.fly, 1, el + ' flies after holding jump');
  const fo = f.focus; f.input.jump = false; f.input.mz = -1; f.input.pitch = .5; w.step(1.2);
  assert.ok(f.b.z > 3 && f.b.y > 1.5, el + ' flies forward and up: ' + f.b.z.toFixed(1) + ' ' + f.b.y.toFixed(1));
  assert.ok(f.focus < fo - 3, el + ' flight drains focus');
  assert.ok(f.act === 'fly', el + ' act fly: ' + f.act);
  const ceil = el === 'earth' ? 6 : 12; f.input.jump = true; f.input.mz = 0; f.focus = 100; w.step(3);
  assert.ok(f.b.y < ceil + .5, el + ' stays under the ceiling: ' + f.b.y.toFixed(2));
  f.input.jump = false; w.step(.8); assert.equal(f.act, 'hover', el + ' hovers when still');
  f.input.guard = true; w.step(4); f.input.guard = false;
  assert.equal(f.status.fly, 0, el + ' landing ends the flight'); assert.ok(f.b.onGround);
}
ok('flight for every element');
{ // a dash leaves flight; empty focus leaves flight
  const w = world(), f = w.add('a', 'wind', 0, 0); settle(w); f.input.jump = true; w.step(.7); assert.equal(f.status.fly, 1);
  f.input.dash = true; w.step(DT); f.input.dash = false; assert.equal(f.status.fly, 0, 'dash ends flight');
  const g = world(), q = g.add('a', 'fire', 0, 0); settle(g); q.input.jump = true; g.step(.7); q.focus = 1; q.input.jump = false; q.input.mz = -1; g.step(.4); assert.equal(q.status.fly, 0, 'empty focus ends flight');
  const h = world(), r = h.add('a', 'fire', 0, 0); settle(h); r.input.jump = true; h.step(.7); r.hurt(10, 1, 0, 0, { by: 'x' }); assert.equal(r.status.fly, 0, 'a blow of 8+ ends flight');
  ok('flight exits');
}

// --- melee: the 4-blow chain in reach, ranged when nobody is close
{
  const w = world(), a = w.add('a', 'earth', 0, 0, 0), v = w.add('v', 'fire', 0, 1.6, Math.PI); settle(w);
  const ns = [], acts = [];
  for (let i = 0; i < 4; i++) { a.input.primary = true; w.step(DT); acts.push(a.act); a.input.primary = false; w.step(.45); v.b.x = a.b.x; v.b.z = a.b.z + 1.6; }
  for (const c of w.calls) if (c.fn === 'melee') ns.push(c.n);
  assert.deepEqual(ns, [0, 1, 2, 3], 'chain k 0..3: ' + ns); assert.deepEqual(acts, ['jabL', 'jabR', 'mkick', 'upper']);
  v.b.z = 20; w.calls.length = 0; w.step(1); a.input.primary = true; w.step(.2); a.input.primary = false; w.step(.3);
  assert.ok(w.calls.some((c) => c.fn === 'cast' && c.slot === 'primary') && !w.calls.some((c) => c.fn === 'melee'), 'ranged string when no foe in reach');
  // power palm: heavy tapped in reach
  v.b.z = a.b.z + 1.5; v.b.x = a.b.x; w.calls.length = 0; w.step(1); a.input.heavy = true; w.step(.1); a.input.heavy = false; w.step(.5);
  const H1 = COMBO_TABLE.find((c) => c.seq === 'H' && c.ctx === 'ground').k; assert.ok(w.calls.some((c) => c.fn === 'melee' && c.n === H1), 'tap heavy in reach = the first palm of the Double Smash, k ' + H1);
  // lunge after a dash
  v.b.z = a.b.z + 5; w.calls.length = 0; w.step(1); a.input.dash = true; a.input.mz = 1; w.step(DT); a.input.dash = false; a.input.mz = 0; w.step(.3); v.b.x = a.b.x; v.b.z = a.b.z + 5;
  a.input.primary = true; w.step(DT); a.input.primary = false; w.step(.6);
  assert.ok(w.calls.some((c) => c.fn === 'melee' && c.n === 5), 'strike right after a dash = lunge');
  ok('melee chain, heavy tap, lunge');
}
{ // dive kick from the air onto a foe below
  const w = world(), a = w.add('a', 'wind', 0, 0, 0), v = w.add('v', 'fire', 0, 1.5, Math.PI); settle(w);
  a.input.jump = true; w.step(.25); a.input.jump = false; a.input.primary = true; w.step(DT); a.input.primary = false; w.step(.4);
  assert.ok(w.calls.some((c) => c.fn === 'melee' && c.n === 4), 'strike in the air near a foe = dive kick');
  ok('dive kick');
}

// --- grab and throw
{
  const w = world(), a = w.add('a', 'fire', 0, 0, 0), v = w.add('v', 'water', 0, 1.5, Math.PI); settle(w);
  a.input.grab = true; w.step(.3); a.input.grab = false;
  assert.ok(v.status.held > 0 && a.status.hold > 0, 'grab caught'); assert.equal(v.act, 'held'); assert.equal(a.act, 'hold');
  a.input.mz = -1; w.step(.3); a.input.mz = 0;
  assert.ok(Math.abs(v.b.z - (a.b.z + .9)) < .15 && Math.abs(v.b.y - (a.b.y + .35)) < .15, 'held body at the front: ' + (v.b.z - a.b.z).toFixed(2));
  const hp = v.hp; a.input.grab = true; w.step(DT); a.input.grab = false;
  assert.equal(a.act, 'hurl'); assert.ok(!w.calls.some((c) => c.fn === 'throwHeld'), 'the throw winds up before the victim leaves');
  w.step(.3);
  assert.ok(w.calls.some((c) => c.fn === 'throwHeld'), 'grab again throws'); assert.equal(v.act, 'thrown'); assert.ok(v.hp < hp, 'throw hurts'); assert.ok(v.status.burn > 0);
  w.step(2); assert.ok(v.b.z > a.b.z + 4, 'thrown far: ' + (v.b.z - a.b.z).toFixed(1)); assert.ok(v.status.down > 0 || v.act === 'getup' || v.act === 'idle', 'knocked down on landing');
  // a later grab picks whoever is in reach now, not the last victim (the shared options object once kept o.v)
  w.step(3); const v1 = w.add('v1', 'earth', a.b.x, a.b.z + 1.5, Math.PI); w.step(.5); v1.b.x = a.b.x; v1.b.z = a.b.z + 1.5; a.input.yaw = 0;
  w.calls.length = 0; a.input.grab = true; w.step(.3); a.input.grab = false;
  assert.ok(w.calls.some((c) => c.fn === 'grab' && !c.v) && v1.status.held > 0, 'second grab on a new victim: ' + JSON.stringify(w.calls.filter((c) => c.fn === 'grab')));
  // the hold runs out on its own
  const w2 = world(), a2 = w2.add('a', 'wind', 0, 0, 0), v2 = w2.add('v', 'earth', 0, 1.5, Math.PI); settle(w2);
  a2.input.grab = true; w2.step(.3); a2.input.grab = false; w2.step(1.3);
  assert.ok(w2.calls.some((c) => c.fn === 'throwHeld'), 'throw after 0.9 s');
  // a blow of 8+ on the holder frees the victim
  const w3 = world(), a3 = w3.add('a', 'wind', 0, 0, 0), v3 = w3.add('v', 'earth', 0, 1.5, Math.PI); settle(w3);
  a3.input.grab = true; w3.step(.3); a3.input.grab = false; a3.hurt(10, 0, 0, -2, { by: 'z' });
  assert.equal(a3.status.hold, 0); assert.equal(v3.status.held, 0, 'hold broken'); assert.ok(w3.calls.some((c) => c.fn === 'release'));
  // Stone Skin, dodging and team mates refuse
  const w4 = world(), a4 = w4.add('a', 'wind', 0, 0, 0), v4 = w4.add('v', 'earth', 0, 1.5, Math.PI); settle(w4); v4.status.armor = 3;
  a4.input.grab = true; w4.step(.3); assert.equal(v4.status.held, 0, 'Stone Skin: grabs fail');
  v4.status.armor = 0; w4.ctx.match.state.mode = 'teams'; a4.team = v4.team = 1; a4.input.grab = false; w4.step(1.2); a4.input.grab = true; w4.step(.3); assert.equal(v4.status.held, 0, 'team mates cannot be grabbed');
  // the holder dies: victim free; the victim dies: holder free
  const w5 = world(), a5 = w5.add('a', 'fire', 0, 0, 0), v5 = w5.add('v', 'water', 0, 1.5, Math.PI); settle(w5);
  a5.input.grab = true; w5.step(.3); a5.input.grab = false; v5.hurt(200, 0, 0, 0, {}); w5.step(DT);
  assert.equal(a5.status.hold, 0, 'victim KO ends the hold'); assert.equal(a5.act === 'hold', false);
  const w6 = world(), a6 = w6.add('a', 'fire', 0, 0, 0), v6 = w6.add('v', 'water', 0, 1.5, Math.PI); settle(w6);
  a6.input.grab = true; w6.step(.3); a6.input.grab = false; w6.ctx.fighters.splice(0, 1); w6.step(DT); w6.ctx.fighters.unshift(a6);
  assert.equal(v6.status.held, 0, 'holder gone: victim frees himself');
  // both grab each other on the same frame: never both held
  const w7 = world(), a7 = w7.add('a', 'fire', 0, 0, 0), v7 = w7.add('v', 'water', 0, 1.5, Math.PI); settle(w7);
  a7.input.grab = v7.input.grab = true; w7.step(.3);
  assert.ok(!(a7.status.held > 0 && v7.status.held > 0), 'mutual grab'); assert.ok(!(a7.status.hold > 0 && a7.status.held > 0) && !(v7.status.hold > 0 && v7.status.held > 0));
  ok('grab, throw, breaks, refusals');
}

// --- mantle onto a 1.2 m wall
{
  const w = world(); w.colliders.push(box(0, 0, 3, 4, 1.2, 1.4));
  const f = w.add('a', 'water', 0, 1.6, 0); settle(w);
  f.input.mz = -1; f.input.jump = true; w.step(DT); f.input.jump = false; w.step(.62); f.input.mz = 0; w.step(.3);
  assert.ok(Math.abs(f.b.y - 1.2) < .05 && f.b.onGround, 'mantled onto the wall: y ' + f.b.y.toFixed(2));
  // too tall: no mantle
  const g = world(); g.colliders.push(box(0, 0, 3, 4, 4, 1.4)); const q = g.add('a', 'water', 0, 1.6, 0); settle(g);
  q.input.mz = -1; q.input.jump = true; g.step(DT); q.input.jump = false; g.step(1.2); assert.ok(q.b.y < .1, 'a 4 m wall cannot be mantled');
  ok('mantle');
}

// --- techniques: Phoenix Dive casts on landing only, Whirlwind Kick veils, the t4 buffs
{
  const fake = !EL.fire.t3;
  if (fake) EL.fire.t3 = { name: 'Phoenix Dive', cd: 11, cost: 30, windup: 0, recover: .3, anim: 'leap', range: 18, self: { type: 'dive' } };
  const w = world(), f = w.add('a', 'fire', 0, 0, 0); settle(w);
  f.input.t3 = true; w.step(DT); f.input.t3 = false; assert.equal(f.act, 'leap'); w.step(1.6);
  const c = w.calls.find((q) => q.fn === 'cast' && q.slot === 't3');
  assert.ok(c && c.z > 8 && Math.abs(c.tz - c.z) < .01, 'dive lands far and casts at his feet: ' + (c && c.z.toFixed(1)));
  const w2 = world(), f2 = w2.add('a', 'fire', 0, 0, 0); settle(w2); f2.input.t3 = true; w2.step(DT); f2.input.t3 = false; w2.step(.2); f2.hurt(10, 3, 2, 0, {}); w2.step(2);
  assert.ok(!w2.calls.some((q) => q.fn === 'cast' && q.slot === 't3'), 'hit out of the dive: no blast');
  if (fake) delete EL.fire.t3;
  const fakeW = !EL.wind.t3;
  if (fakeW) EL.wind.t3 = { name: 'Whirlwind Kick', cd: 9, cost: 24, windup: 0, recover: .2, anim: 'spin', self: { type: 'spin', speed: 14, dur: .5 } };
  const w3 = world(), g = w3.add('a', 'wind', 0, 0, 0); settle(w3); g.input.t3 = true; w3.step(DT); g.input.t3 = false;
  assert.equal(g.act, 'whirl'); assert.ok(g.status.veil > 0); assert.equal(g.hurt(10, 0, 0, 0, { sid: 5, kind: 'bolt' }), 'reflect', 'veil reflects shots');
  w3.step(.6); assert.ok(g.b.z > 5, 'whirl travels: ' + g.b.z.toFixed(1)); assert.ok(w3.calls.some((q) => q.fn === 'cast' && q.slot === 't3'));
  if (fakeW) delete EL.wind.t3;
  const fakeE = !EL.earth.t4;
  if (fakeE) EL.earth.t4 = { name: 'Stone Skin', cd: 18, cost: 30, windup: .2, recover: .3, anim: 'buff' };
  const w4 = world(), e = w4.add('a', 'earth', 0, 0, 0); settle(w4); e.input.t4 = true; w4.step(DT); e.input.t4 = false; w4.step(.6);
  assert.ok(e.status.armor > 5, 'Stone Skin on'); const hp = e.hp; e.hurt(20, 10, 0, 0, {}); assert.ok(Math.abs(hp - e.hp - 20 * EL.earth.t4.dmgTaken) < .01, 'Stone Skin damage share'); assert.ok(Math.abs(e.b.vx - 3) < .01, 'push x0.3');
  assert.ok(e.cds.t4 > 15, 'cooldown t4');
  if (fakeE) delete EL.earth.t4;
  ok('techniques' + (fake || fakeW || fakeE ? ' (kit entries faked: spells builder not done)' : ''));
}

// --- heal, footPos, resets
{
  const w = world(), f = w.add('a', 'water', 0, 0); settle(w); f.hp = 50; f.status.burn = 2; assert.equal(f.heal(6), 6); assert.equal(f.status.burn, 0);
  const o = { x: 0, y: 0, z: 0 }; f.footPos(1, o); assert.ok(Number.isFinite(o.x + o.y + o.z));
  f.status.fly = 1; f.status.blaze = 3; f.status.armor = 2; f.status.veil = 1; f.status.held = .5; f.status.hold = .4; f.cds.t2 = 4; f.respawn({ x: 0, y: 0, z: 0 });
  for (const k of ['fly', 'armor', 'blaze', 'veil', 'held', 'hold']) assert.equal(f.status[k], 0, k + ' reset');
  assert.equal(f.cds.t2, 0);
  const r = newFighter({ id: 'r', num: 3, el: 'wind' }); assert.equal(r.onGrab('x'), false); r.onHeld('x'); r.onThrown(1, 1, 1, 1, {}); r.onFreed(); assert.equal(r.heal(5), 0);
  ok('heal, footPos, resets, remote stubs');
}
// --- integration regressions: flight cannot be refuelled in the air, fliers stay near the court, no fists through walls,
// the round freeze stops a Phoenix Dive
{
  for (const el of ['fire', 'wind']) {
    const w = world(), f = w.add('a', el, 0, 0); settle(w); w.ctx.arena.bounds = { x0: -35, x1: 35, z0: -35, z1: 35 };
    f.input.jump = true; let air = 0; for (let i = 0; i < 40 / DT; i++) { w.step(DT); if (f.status.fly) air += DT; }
    const nominal = 100 / (el === 'fire' ? 6 : 3) + 2;      // a full tank at hover drain, plus a little
    assert.ok(air < nominal, el + ' flight time is bounded by one tank: ' + air.toFixed(1) + ' s');
    const g = world(), q = g.add('a', el, 0, 0); settle(g); g.ctx.arena.bounds = { x0: -35, x1: 35, z0: -35, z1: 35 };
    q.input.jump = true; g.step(.7); q.input.jump = false; q.input.mz = -1; let zmax = 0; for (let i = 0; i < 10 / DT; i++) { g.step(DT); if (q.status.fly) zmax = Math.max(zmax, q.b.z); }
    assert.ok(zmax > 30 && zmax <= 35 + 6.01, el + ' flight is leashed to the court: z ' + zmax.toFixed(1));
  }
  const w = world(), a = w.add('a', 'earth', 0, 0, 0), v = w.add('v', 'fire', 0, 1.8, Math.PI); settle(w);
  w.colliders.push(box(0, 0, .9, 4, 4, .5)); v.b.z = 1.8; v.b.x = 0;
  a.input.primary = true; w.step(DT); a.input.primary = false; w.step(.5);
  assert.ok(!w.calls.some((c) => c.fn === 'melee'), 'no blow through a wall');
      // grabs through a wall are refused by spells.js on the victim's client (tools/test-spells.mjs section 15)
  const d = world(), p = d.add('a', 'fire', 0, 0, 0); settle(d); p.input.pitch = -.3;
  p.input.t3 = true; d.step(DT); p.input.t3 = false; d.step(.3); d.ctx.frozen = true; d.step(2);
  assert.ok(!d.calls.some((c) => c.fn === 'cast' && c.slot === 't3'), 'the round freeze stops the Phoenix Dive blast');
  ok('flight budget and leash, walls stop blows, freeze stops the dive');
}

// ===== round 3: Indra (storm) and Yama (shade) on the controller side, hazards (docs/ROUND3.md sections 3 and 4)
// Kit entries the spells builder has not written yet are faked with the fields the controller reads, and removed after.
const fakes = [];
function fakeKit(el, slot, entry) {
  if (!EL[el]) { EL[el] = { ...EL.fire, name: el, color: '#ffffff', glow: 0xffffff, fakeEl: 1 }; fakes.push([el]); }
  if (!EL[el][slot] || EL[el][slot].fakeFor || EL[el].fakeEl) { EL[el][slot] = { ...entry, fakeFor: 1 }; fakes.push([el, slot]); }
  return EL[el][slot];
}
const unfake = () => { for (const [el, slot] of fakes.reverse()) { if (slot) delete EL[el][slot]; else delete EL[el]; } fakes.length = 0; };
const faked = () => fakes.length > 0;
{ // statuses: mark, root, mantle, mirror
  fakeKit('storm', 't4', { name: 'Storm Mantle', cd: 16, cost: 28, windup: .2, recover: .3, anim: 'buff' });
  fakeKit('shade', 't2', { name: 'Karma Mirror', cd: 16, cost: 26, windup: .2, recover: .3, anim: 'buff' });
  const w = world(), a = w.add('a', 'water', 0, 0); settle(w);
  a.hurt(10, 0, 0, 0, { by: 'x', status: { mark: 5 } }); assert.equal(a.status.mark, 5); const hp = a.hp; a.hurt(10, 0, 0, 0, { by: 'x' });
  assert.ok(Math.abs(hp - a.hp - 12) < 1e-9, 'marked: x1.2 (' + (hp - a.hp) + ')');
  w.step(5.1); assert.equal(a.status.mark, 0, 'mark wears off');
  // root: no walking, no jump, no dash, no flight, no moving skill; strikes still go
  a.hurt(2, 0, 0, 0, { by: 'x', status: { root: 1.2 } }); assert.ok(a.status.root > 1);
  const z0 = a.b.z; a.input.mz = -1; a.input.jump = true; w.step(.3); a.input.jump = false; a.input.dash = true; w.step(DT); a.input.dash = false;
  a.input.move = true; w.step(DT); a.input.move = false; w.step(.2);
  assert.ok(Math.abs(a.b.z - z0) < .05 && a.b.y < .05, 'rooted: stays put ' + (a.b.z - z0).toFixed(2)); assert.equal(a.dashes, 2, 'rooted: no dash'); assert.ok(!w.calls.some((c) => c.slot === 'move'), 'rooted: no moving skill');
  a.input.primary = true; w.step(DT); a.input.primary = false; w.step(.3); assert.ok(w.calls.some((c) => c.fn === 'cast' && c.slot === 'primary'), 'rooted: can still strike');
  w.step(1); a.input.mz = -1; w.step(.4); a.input.mz = 0; assert.ok(a.b.z > z0 + 1, 'root ends'); assert.equal(a.status.root, 0);
  const g = world(), q = g.add('a', 'wind', 0, 0); settle(g); q.input.jump = true; g.step(.7); assert.equal(q.status.fly, 1); q.hurt(1, 0, 0, 0, { status: { root: 1 } }); assert.equal(q.status.fly, 0, 'root ends flight');
  // Storm Mantle: +10% run speed for 6 s
  const m = world(), s = m.add('s', 'storm', 0, 0), p = m.add('p', 'storm', 4, 0); settle(m);
  s.input.t4 = true; m.step(DT); s.input.t4 = false; m.step(.6); assert.ok(s.status.mantle > 5, 'Storm Mantle on: ' + s.status.mantle.toFixed(2));
  s.input.mz = p.input.mz = -1; m.step(1); assert.ok(Math.abs(s.b.z / p.b.z - 1.1) < .03, 'mantle runs 10% faster: ' + (s.b.z / p.b.z).toFixed(3));
  // Karma Mirror: the controller puts the status on for the kit's dur (spells.js answers the attacker: tools/test-spells.mjs)
  const k = world(), y = k.add('y', 'shade', 0, 0); settle(k);
  y.input.t2 = true; k.step(DT); y.input.t2 = false; k.step(.6); const MD = EL.shade.t2.dur; assert.ok(y.status.mirror > MD - 1 && y.status.mirror <= MD, 'Karma Mirror on: ' + y.status.mirror.toFixed(2));
  const hm = y.hp; y.hurt(10, 0, 0, 0, { by: 'x' }); assert.equal(hm - y.hp, 10, 'he still takes the blow himself');
  k.step(MD - .3); assert.equal(y.status.mirror, 0, 'mirror wears off after its dur'); assert.ok(y.cds.t2 > EL.shade.t2.cd - MD - 1, 'mirror cd still running');
  // resets: respawn and KO clear the new statuses
  for (const key of ['mark', 'root', 'mantle', 'mirror']) y.status[key] = 2;
  y.respawn({ x: 0, y: 0, z: 0 }); for (const key of ['mark', 'root', 'mantle', 'mirror']) assert.equal(y.status[key], 0, key + ' reset on respawn');
  for (const key of ['mark', 'root', 'mantle', 'mirror']) y.status[key] = 2;
  y.status.inv = 0; y.hurt(500, 0, 0, 0, {}); for (const key of ['mark', 'root', 'mantle', 'mirror']) assert.equal(y.status[key], 0, key + ' reset on KO');
  ok('statuses mark, root, mantle, mirror' + (faked() ? ' (kits faked)' : '')); unfake();
}
{ // Lightning Step: blinks along the aim, stops at walls and ledges, never inside geometry, off the edge only when aimed there
  const LS = { name: 'Lightning Step', cd: 4.5, cost: 18, windup: 0, recover: .1, anim: 'blink', self: { type: 'blink', dist: 12, air: true } };
  const blinkFrom = (cols, pitch, x = 0, z = 0) => {
    fakeKit('storm', 'move', LS);
    const w = world(); w.colliders.length = 0; for (const c of cols) w.colliders.push(c);
    const f = w.add('s', 'storm', x, z, 0); settle(w); f.input.pitch = pitch; w.step(DT);
    const z0 = f.b.z; f.input.move = true; w.step(DT); f.input.move = false;
    const c = w.calls.find((q) => q.fn === 'cast' && q.slot === 'move');
    w.step(.5); return { w, f, z0, c, inside: w.colliders.some((q) => !q.off && f.b.x - f.b.r < q.x1 && f.b.x + f.b.r > q.x0 && f.b.y + .02 < q.y1 && f.b.y + f.b.h > q.y0 && f.b.z - f.b.r < q.z1 && f.b.z + f.b.r > q.z0) };
  };
  const floor = box(0, -2, 0, 80, 2, 80);
  let r = blinkFrom([floor], 0);
  assert.ok(Math.abs(r.f.b.z - r.z0 - 12) < .3 && r.f.b.onGround, 'open floor: 12 m ' + (r.f.b.z - r.z0).toFixed(2)); assert.equal(r.f.act === 'blink' || r.f.act === 'idle', true);
  assert.ok(r.c && Math.abs(r.c.tz - r.f.b.z) < .3, 'the cast carries the end point');
  r = blinkFrom([floor], -.25); assert.ok(r.f.b.z - r.z0 > 4 && r.f.b.z - r.z0 < 7, 'blinks to the spot on the floor he aims at: ' + (r.f.b.z - r.z0).toFixed(2));
  r = blinkFrom([floor, box(0, 0, 5, 6, 4, .3)], 0); assert.ok(r.f.b.z < 4.86 - r.f.b.r + .01 && !r.inside, 'wall: stops in front ' + r.f.b.z.toFixed(2));
  r = blinkFrom([floor, box(0, 0, 5, 6, 4, .05)], .1); assert.ok(r.f.b.z < 5 && !r.inside, 'thin wall: not through it ' + r.f.b.z.toFixed(2));
  r = blinkFrom([floor, box(1.2, 0, 6, 1, 4, 1)], 0); assert.ok(!r.inside, 'a pillar beside the path: never inside geometry');
  const ledge = box(0, -2, -14, 40, 2, 40);      // floor ends at z = 6, a far wall in the cloud sea catches the aim at z = 30
  r = blinkFrom([ledge, box(0, -20, 30, 40, 40, 1)], 0, 0, 2); assert.ok(r.f.b.z <= 6 && r.f.b.onGround && r.f.alive, 'toward a cliff: stops at the edge ' + r.f.b.z.toFixed(2));
  r = blinkFrom([ledge], .05, 0, 2); assert.ok(r.f.b.z <= 6 && r.f.b.onGround && r.f.alive, 'level at the open sky past a cliff: stops at the edge ' + r.f.b.z.toFixed(2));
  r = blinkFrom([ledge], -.12, 0, 2); assert.ok(r.f.b.z > 7 && !r.f.b.onGround, 'aimed into the cloud sea: goes over the edge ' + r.f.b.z.toFixed(2));
  r = blinkFrom([floor, box(0, 0, 8, 6, 1, 6)], 0); assert.ok(!r.inside && r.f.b.z < 5, 'a low block ahead (above the step height) is a wall ' + r.f.b.z.toFixed(2));
  r = blinkFrom([floor, box(0, 0, 8, 6, .3, 20)], -.05); assert.ok(!r.inside && Math.abs(r.f.b.y - .3) < .05 && r.f.b.z > 6, 'onto a kerb: stands on it ' + r.f.b.y.toFixed(2));
  r = blinkFrom([floor, box(0, 1.15, 5, 6, .45, .4)], .12); assert.ok(r.f.b.z < 5 && !r.inside, 'a beam at chest height: not through it ' + r.f.b.z.toFixed(2));
  const d = world(); d.colliders.length = 0; d.colliders.push(box(0, -2, 0, 80, 2, 80)); d.ctx.arena.bounds = { x0: -40, x1: 40, z0: -40, z1: 5 };
  fakeKit('storm', 'move', LS); const q = d.add('s', 'storm', 0, 0, 0); settle(d); q.input.pitch = -.15; q.input.move = true; d.step(DT); q.input.move = false; assert.ok(q.b.z <= 5, 'stays inside the bounds ' + q.b.z.toFixed(2));
  d.step(5); q.hurt(1, 0, 0, 0, { status: { root: 2 } }); d.calls.length = 0; q.input.move = true; d.step(DT); q.input.move = false; assert.ok(!d.calls.some((c) => c.slot === 'move'), 'no blink while rooted');
  ok('Lightning Step safety' + (faked() ? ' (kit faked)' : '')); unfake();
}
{ // Shadow Walk: 0.45 s untouchable, through fighters, not through walls; Buffalo Charge: a steerable ride; Thunder Drop: the dive path
  fakeKit('shade', 'move', { name: 'Shadow Walk', cd: 4.5, cost: 18, windup: 0, recover: .1, anim: 'dash', self: { type: 'shadow', speed: 22, dur: .45, air: true } });
  const w = world(), y = w.add('y', 'shade', 0, 0, 0), v = w.add('v', 'fire', 0, 4, Math.PI); settle(w);
  y.input.move = true; w.step(DT); y.input.move = false; assert.equal(y.act, 'blink'); assert.ok(y.status.inv > .3);
  assert.equal(y.hurt(20, 0, 0, 0, { by: 'v', sid: 3 }), 'pass', 'untouchable'); assert.equal(v.onGrab ? y.onGrab('v') : false, false, 'cannot be grabbed');
  w.step(.6); assert.ok(y.b.z > 9 && y.b.z < 11.5, 'travels about 10 m through the fighter in the way: ' + y.b.z.toFixed(2)); assert.ok(Math.abs(v.b.z - 4) < .2, 'the fighter he passed was not shoved');
  const g = world(); g.colliders.push(box(0, 0, 4, 6, 4, .5)); const y2 = g.add('y', 'shade', 0, 0, 0); settle(g); y2.input.move = true; g.step(DT); y2.input.move = false; g.step(.6);
  assert.ok(y2.b.z < 3.8, 'not through walls ' + y2.b.z.toFixed(2));
  fakeKit('shade', 't3', { name: 'Buffalo Charge', cd: 10, cost: 26, windup: 0, recover: .2, anim: 'ride', self: { type: 'ride', speed: 18, dur: 1.2, steer: .6, air: false } });
  const r = world(), b = r.add('y', 'shade', 0, 0, 0); settle(r); b.input.t3 = true; r.step(DT); b.input.t3 = false; assert.equal(b.act, 'ride');
  r.step(.4); b.input.yaw = Math.PI / 2; r.step(.9); assert.ok(b.b.x > 3 && b.b.z > 5, 'steerable ride: ' + b.b.x.toFixed(1) + ' ' + b.b.z.toFixed(1)); assert.ok(r.calls.some((c) => c.fn === 'cast' && c.slot === 't3'));
  fakeKit('storm', 't3', { name: 'Thunder Drop', cd: 11, cost: 30, windup: 0, recover: .4, anim: 'leap', range: 16, self: { type: 'dive', air: true } });
  const t = world(), s = t.add('s', 'storm', 0, 0, 0); settle(t); s.input.t3 = true; t.step(DT); s.input.t3 = false; assert.equal(s.act, 'leap'); t.step(1.6);
  const c = t.calls.find((q) => q.fn === 'cast' && q.slot === 't3'); assert.ok(c && c.z > 8 && c.z < 16.5 && Math.abs(c.tz - c.z) < .01, 'Thunder Drop lands and casts at his feet: ' + (c && c.z.toFixed(1)));
  ok('Shadow Walk, Buffalo Charge, Thunder Drop' + (faked() ? ' (kits faked)' : '')); unfake();
}
{ // Soul Drain: one cast that names the foe; the act 'drain' lasts while held, up to 1.5 s; released, aim moved off, hit hard: it ends
  const run = (setup) => { const w = world(), y = w.add('y', 'shade', 0, 0, 0), v = w.add('v', 'fire', .5, 7, Math.PI); settle(w); setup && setup.pre && setup.pre(w, y, v);
    y.input.t1 = true; w.step(DT); let t = 0; const T = setup && setup.at, done = { hit: false };
    while (t < 2.2) { w.step(DT); t += DT; if (T !== undefined && !done.hit && t >= T) { done.hit = true; setup.mid(w, y, v); } if (y.act !== 'drain') break; }
    y.input.t1 = false; w.step(.3); return { w, y, t, casts: w.calls.filter((c) => c.fn === 'cast' && c.slot === 't1') }; };
  // the 1.5 s run from the cast (the end of the windup), so spells' drain zone, made at the cast, gets all six of its ticks
  const wu = EL.shade.t1.windup || 0;
  let r = run(); assert.equal(r.casts.length, 1, 'one cast'); assert.ok(Math.abs(r.t - 1.5 - wu) < .05, 'held: drains 1.5 s after the windup, got ' + r.t.toFixed(2));
  assert.ok(r.y.cds.t1 > 7, 'cooldown paid once');
  r = run({ at: .8, mid: (w, y) => { y.input.t1 = false; } }); assert.ok(Math.abs(r.t - .8) < .05, 'released: ends ' + r.t.toFixed(2));
  r = run({ at: .3, mid: (w, y) => { y.input.t1 = false; } }); assert.ok(Math.abs(r.t - wu - CHAN_MIN) < .05, 'released early: still drains ' + CHAN_MIN + ' s, ends ' + r.t.toFixed(2));
  r = run({ at: .6, mid: (w, y) => { y.input.yaw = 1.2; } }); assert.ok(Math.abs(r.t - .6) < .05, 'aim moved off: ends ' + r.t.toFixed(2));
  r = run({ at: .6, mid: (w, y) => { y.hurt(10, 0, 0, -2, { by: 'v' }); } }); assert.ok(r.t < .65, 'hit hard: ends ' + r.t.toFixed(2));
  r = run({ at: .05, mid: (w, y) => { y.input.t1 = false; } }); assert.equal(r.casts.length, 1, 'tapped (let go during the windup): the drain still goes, the focus and cooldown were paid');
  assert.ok(Math.abs(r.t - wu - CHAN_MIN) < .05, 'a tap drains ' + CHAN_MIN + ' s: ' + r.t.toFixed(2));
  r = run({ pre: (w, y, v) => { v.b.z = 20; } }); assert.equal(r.casts.length, 0, 'no foe in the cone: nothing'); assert.equal(r.y.cds.t1, 0, 'and nothing spent');
  const w = world(), y = w.add('y', 'shade', 0, 0, 0); w.add('v', 'fire', .5, 7, Math.PI); settle(w); w.ctx.spells.cast = (f, slot, o) => w.calls.push({ slot, v: o.v });
  y.input.t1 = true; w.step(.3); assert.deepEqual(w.calls.filter((c) => c.slot === 't1'), [{ slot: 't1', v: 'v' }], 'the cast names the foe (o.v)');
  { // with the real spells.js: a full hold gives all six ticks (6 x dmg damage, half of it healed by `heal`), windup included
    const w = world(); let clk = 1000; w.ctx.now = () => clk; w.ctx.fx = fakeFx; w.ctx.sfx = { play() {} };
    w.ctx.net = { id: 'y', isHost: () => true, count: () => 1, now: () => clk, ev() {} };
    w.ctx.spells = createSpells(w.ctx);
    const y = w.add('y', 'shade', 0, 0, 0), v = w.add('v', 'fire', .5, 7, Math.PI); settle(w); y.hp = 50; const h0 = v.hp;
    y.input.t1 = true; for (let i = 0; i < 150; i++) { clk += DT; for (const f of w.ctx.fighters) f.update(DT); w.ctx.spells.update(DT); w.ctx.spells.events.length = 0; }
    y.input.t1 = false; w.step(.3);
    const D = EL.shade.t1, tot = 6 * D.dmg; assert.equal(h0 - v.hp, tot, 'real spells: a full Soul Drain deals ' + tot + ', got ' + (h0 - v.hp)); assert.equal(y.hp, 50 + tot * D.heal, 'and heals ' + tot * D.heal + ', hp ' + y.hp);
  }
  ok('Soul Drain channel' + (faked() ? ' (kit faked)' : '')); unfake();
}
{ // Pasha: the caught foe is dragged about 6 m toward Yama (ROUND3.md), then held by the root
  const w = world(), v = w.add('v', 'fire', 0, 10, 0); settle(w); const z0 = v.b.z, kb = EL.shade.special.kb;
  v.hurt(EL.shade.special.dmg, 0, 0, kb, { by: 'y', el: 'shade', status: { ...EL.shade.special.status } }); w.step(2);
  assert.ok(Math.abs(z0 - v.b.z - 6) < .5, 'Pasha drags about 6 m, got ' + (z0 - v.b.z).toFixed(2));
  ok('Pasha drag ' + (z0 - v.b.z).toFixed(1) + ' m');
}
{ // a rooted fighter can still strike, but the string's step-in and the lunge do not move him
  const w = world(), a = w.add('a', 'fire', 0, 0, 0); w.add('e', 'water', 0, 1.9, Math.PI); settle(w); a.status.root = 1.2; const z0 = a.b.z;
  for (let i = 0; i < 3; i++) { a.input.primary = true; w.step(.1); a.input.primary = false; w.step(.2); }
  assert.ok(Math.abs(a.b.z - z0) < .1, 'rooted: no step-in, moved ' + (a.b.z - z0).toFixed(2));
  ok('root holds through the melee string');
}
{ // Yama's staff reaches 2.6 m and uses the staff acts; others still 2.2
  if (!EL.shade) fakeKit('shade', 'name', 'Shade');
  const w = world(), y = w.add('y', 'shade', 0, 0, 0), v = w.add('v', 'fire', 0, 2.5, Math.PI); settle(w);
  y.input.primary = true; w.step(DT); assert.equal(y.act, 'staffL', 'staff act: ' + y.act); y.input.primary = false; w.step(.4);
  assert.ok(w.calls.some((c) => c.fn === 'melee' && c.reach >= 2.6), 'staff blow at 2.5 m');
  const g = world(), a = g.add('a', 'fire', 0, 0, 0); g.add('v', 'water', 0, 4.4, Math.PI); settle(g); a.input.primary = true; g.step(DT); a.input.primary = false; g.step(.4);
  assert.ok(!g.calls.some((c) => c.fn === 'melee'), 'fists do not reach 4.4 m (a person gets strike assist out to reach + 1.6 m = 3.8 m, ROUND8 section 3)');
  ok('staff reach' + (faked() ? ' (kit faked)' : '')); unfake();
}
{ // hazards: lava burns 6 per second when standing in it, not when flying over; ice: a third of the grip; arenas without lists: as before
  const w = world(); w.ctx.arena.lava = [{ x0: -3, x1: 3, z0: -3, z1: 3, y: 0 }];
  const f = w.add('a', 'earth', 0, 0); settle(w); f.status.inv = 0; const hp = f.hp; w.step(1);
  assert.ok(hp - f.hp >= 5 && hp - f.hp < 7.5, 'lava: about 6 per second with the burn: ' + (hp - f.hp).toFixed(1)); assert.ok(f.status.burn > 0);
  const g = world(); g.ctx.arena.lava = [{ x0: -30, x1: 30, z0: -30, z1: 30, y: 0 }]; const q = g.add('a', 'wind', 0, 0); q.input.jump = true; g.step(.7); assert.equal(q.status.fly, 1);
  q.status.burn = 0; const hq = q.hp; g.step(1); assert.ok(q.hp === hq, 'flying over lava is safe');
  const i = world(); i.ctx.arena.ice = [{ x0: -30, x1: 30, z0: -30, z1: 0, y: 0 }];
  const a = i.add('a', 'water', 0, -10), b = i.add('b', 'water', 4, 10); settle(i); a.input.mz = b.input.mz = -1; i.step(.06);
  assert.ok(a.b.vz < b.b.vz * .6, 'ice: slow to get going ' + a.b.vz.toFixed(2) + ' vs ' + b.b.vz.toFixed(2)); i.step(1); a.input.mz = b.input.mz = 0; const za = a.b.z, zb = b.b.z; i.step(1);
  assert.ok(a.b.z - za > (b.b.z - zb) * 2.5, 'ice: long to stop ' + (a.b.z - za).toFixed(2) + ' vs ' + (b.b.z - zb).toFixed(2));
  const n = world(); n.ctx.arena.lava = null; n.ctx.arena.ice = 'junk'; const p = n.add('a', 'fire', 0, 0); settle(n); n.step(1); assert.equal(p.hp, 100, 'no or bad lists: no hazard');
  ok('lava and ice');
}

// ===== round 4 (docs/ROUND4.md sections 2..5, 9): strings, wrath, finishers, emotes, Indra's ride, the pad chord and the wheel
const tapK = (w, f, key, s = DT) => { f.input[key] = true; w.step(s); f.input[key] = false; w.step(DT); };
const tapH = (w, f) => tapK(w, f, 'heavy', 3 * DT);      // released well before t2: a tap
const blows = (w) => w.calls.filter((c) => c.fn === 'melee').map((c) => c.n);
const pair = (el = 'fire', d = 1.6) => { const w = world(), a = w.add('a', el, 0, 0, 0), v = w.add('v', 'water', 0, d, Math.PI); settle(w); return { w, a, v, keep: () => { v.b.x = a.b.x; v.b.z = a.b.z + d; v.b.y = a.b.y; } }; };
const row = (seq, ctx = 'ground') => COMBOS.find((c) => c.seq === seq && c.ctx === ctx);
{ // every ground string of the table lands its blow, at a calm pace (0.3 s between presses) and pressed fast (0.06 s: the presses wait their turn)
  const S = [['LLLL', [0, 1, 2, row('LLLL').k]], ['LH', [0, row('LH').k]], ['LLH', [0, 1, row('LLH').k]], ['LLLH', [0, 1, 2, row('LLLH').k]], ['HH', [10, row('HH').k]]];
  for (const el of ['fire', 'shade']) for (const gap of [.3, .06]) for (const [seq, want] of S) {
    const { w, a, keep } = pair(el); a.focus = 100;
    for (const t of seq) { t === 'L' ? tapK(w, a, 'primary') : tapH(w, a); keep(); w.step(Math.max(0, gap - 4 * DT)); keep(); }
    w.step(1.2);
    const exp = seq === 'LLLL' && gap < .25 ? [0, 1, 2, COMBOS.find((c) => c.id === 'flurry').k, 3] : want;      // four presses that fast are a mash: one Flurry blow, then the finisher
    assert.deepEqual(blows(w), exp, el + ' ' + seq + ' at ' + gap + ' s: ' + blows(w));
    if (seq === 'LLLH') { const c = w.calls.find((q) => q.fn === 'melee' && q.n === 9); assert.equal(c.act, EL[el].combo.sig.act, 'the Signature plays the deva act ' + c.act); }
  }
  ok('every ground string lands its blow (Chain, Breaker, Launcher, Signature, Double Smash), calm and fast, Agni and Yama');
}
{ // the Flurry: mash after L L L; each press one more blow (at most MELEE max), then the rising finisher
  const F = COMBOS.find((c) => c.id === 'flurry'), MAX = MELEE[F.k].max;
  for (const n of [5, 14]) {
    const { w, a, keep } = pair('earth');
    for (let i = 0; i < 3; i++) { tapK(w, a, 'primary'); keep(); w.step(.3); keep(); }
    for (let i = 0; i < n; i++) { tapK(w, a, 'primary'); keep(); w.step(.05); }
    for (let i = 0; i < 40; i++) { w.step(.05); keep(); }
    const B = blows(w), fl = B.filter((k) => k === F.k).length;
    assert.deepEqual(B.slice(0, 3), [0, 1, 2]); assert.equal(B[B.length - 1], 3, 'ends with the rising finisher: ' + B);
    assert.ok(fl >= 3 && fl <= MAX, n + ' mashes: ' + fl + ' flurry blows (max ' + MAX + '): ' + B);
    if (n > MAX + 2) assert.equal(fl, MAX, 'capped at ' + MAX);
  }
  const { w, a, keep } = pair('earth'); for (let i = 0; i < 5; i++) { tapK(w, a, 'primary'); keep(); w.step(.4); keep(); } w.step(1);
  assert.ok(!blows(w).includes(F.k), 'calm presses never flurry: ' + blows(w));
  ok('Flurry: mash extends it up to ' + MAX + ', then the rising finisher; calm presses do not mash');
}
{ // the Launcher's follow-up: jump in its recovery follows the foe up, then L L in the air = Air Strikes; H in the air = Meteor
  const { w, a, v } = pair('wind');
  tapK(w, a, 'primary'); w.step(.15); tapK(w, a, 'primary'); w.step(.15); tapH(w, a); w.step(.3);
  assert.equal(blows(w).pop(), row('LLH').k, 'launcher'); assert.ok(!v.b.onGround, 'foe launched');
  tapK(w, a, 'jump'); assert.ok(a.b.vy > 12, 'follows up: vy ' + a.b.vy.toFixed(1));
  w.step(.12); v.b.x = a.b.x; v.b.z = a.b.z + 1.4; v.b.y = a.b.y + .3;
  tapK(w, a, 'primary'); v.b.y = a.b.y + .3; w.step(.2); v.b.y = a.b.y + .3; v.b.vy = a.b.vy; tapK(w, a, 'primary'); v.b.y = a.b.y + .3; v.b.vy = a.b.vy; w.step(.25);
  const air = row('LL', 'air').k, B = blows(w); assert.deepEqual(B.slice(-2), [air, air], 'two air strikes: ' + B); assert.ok(!a.b.onGround, 'still aloft');
  v.b.y = a.b.y; v.b.vy = a.b.vy; tapH(w, a); w.step(.3);
  assert.equal(blows(w).pop(), row('H', 'air').k, 'then the Meteor');
  ok('Launcher follow-up jump, Air Strikes, Meteor');
}
{ // the Ram: a dash, then Heavy: an armoured charge at the foe; a hit during it neither stops nor pushes him
  const R = COMBOS.find((c) => c.id === 'ram'), { w, a, v } = pair('earth', 5.5);
  a.input.mz = -1; tapK(w, a, 'dash'); a.input.mz = 0; w.step(.3); v.b.x = a.b.x; v.b.z = a.b.z + 5;
  tapH(w, a); assert.equal(a.act, MELEE[R.k].act, 'ram act: ' + a.act);
  const z0 = a.b.z; a.hurt(12, 0, 0, -20, { by: 'v' }); w.step(.1); assert.ok(a.b.z > z0, 'armoured: keeps charging'); assert.equal(a.act, MELEE[R.k].act);
  w.step(.5); assert.ok(blows(w).includes(R.k), 'ram blow k ' + R.k);
  const q = pair('fire', 5.5); q.a.input.mz = -1; tapK(q.w, q.a, 'dash'); q.a.input.mz = 0; q.w.step(.1); q.v.b.x = q.a.b.x; q.v.b.z = q.a.b.z + 5;
  assert.equal(q.a.act, 'dash', 'still dodging'); tapH(q.w, q.a); q.w.step(.6); assert.ok(blows(q.w).includes(R.k), 'Heavy tapped during the dash: the Ram when it ends ' + blows(q.w));
  ok('Ram after a dash (and pressed during it), armoured');
}
{ // out of reach nothing changes: Strike is the ranged string, a tapped Heavy is a pow 2 heavy, a held one charges
  const { w, a } = pair('fire', 9);
  tapK(w, a, 'primary'); w.step(.4); tapH(w, a); w.step(1.2); a.input.heavy = true; w.step(1.1); a.input.heavy = false; w.step(.8);
  const casts = w.calls.filter((c) => c.fn === 'cast').map((c) => c.slot + c.pow);
  assert.deepEqual(casts, ['primary1', 'heavy2', 'heavy3'], 'ranged: ' + casts); assert.equal(blows(w).length, 0);
  const q = pair('fire'); q.a.input.heavy = true; q.w.step(1.1); q.a.input.heavy = false; q.w.step(.8);      // charged in reach: still the charged shot
  assert.ok(q.w.calls.some((c) => c.fn === 'cast' && c.slot === 'heavy' && c.pow === 3) && !blows(q.w).length, 'a charged heavy stays a charged heavy in reach');
  ok('out of reach Strike stays ranged and Heavy charges as before');
}
{ // the combo count: the cast carries the count before the blow; 2 s apart starts again; f.comboN for the HUD
  const { w, a, keep } = pair('water');
  for (let i = 0; i < 4; i++) { tapK(w, a, 'primary'); keep(); w.step(.3); keep(); }
  assert.deepEqual(w.calls.filter((c) => c.fn === 'melee').map((c) => c.cn), [0, 1, 2, 3]); assert.equal(a.comboN, 4);
  w.step(2.1); assert.equal(a.comboN, 0, 'counter fades'); w.calls.length = 0; tapK(w, a, 'primary'); w.step(.3);
  assert.equal(w.calls.find((c) => c.fn === 'melee').cn, 0, 'a new combo after 2 s');
  ok('combo count cn');
}
{ // wrath gains: taken, dealt (local attacker), enders, knock-outs; halved on a knock-out
  const { w, a, v, keep } = pair('fire');
  a.hurt(10, 0, 0, 0, { by: 'v' }); assert.ok(Math.abs(a.rage - 10 * RAGE.taken) < 1e-9, 'taken: ' + a.rage); assert.ok(Math.abs(v.rage - 10 * RAGE.dealt) < 1e-9, 'dealt: ' + v.rage);
  w.step(.6); a.rage = 0; for (let i = 0; i < 4; i++) { tapK(w, a, 'primary'); keep(); w.step(.3); keep(); } w.step(.4); assert.equal(a.rage, 0, 'a thrown ender that did not land pays nothing: ' + a.rage);
  v.hurt(5, 0, 0, 0, { by: 'a', kind: 'melee', mk: 3 }); assert.ok(Math.abs(a.rage - 5 * RAGE.dealt - RAGE.ender) < 1e-9, 'landed ender: ' + a.rage); a.rage = 0; v.hp = 100; v.rage = 0;
  a.rage = 0; v.rage = 50; v.hp = 5; v.hurt(10, 0, 0, 0, { by: 'a' }); assert.equal(v.alive, false);
  assert.ok(Math.abs(v.rage - (50 + 10 * RAGE.taken) / 2) < 1e-9, 'halved on KO: ' + v.rage); assert.ok(Math.abs(a.rage - 10 * RAGE.dealt - RAGE.ko) < 1e-9, 'ko: ' + a.rage);
  ok('wrath fills (taken, dealt, enders, knock-outs) and halves on a knock-out');
}
{ // the awakening, the wrath modifiers, the realm's strikes and their sources, the end
  for (const el of ELEMENTS) {
    const w = world(); w.ctx.arena.flames = [{ x: 3, y: 1, z: 12, r: .3, kind: 'brazier', k: 1 }]; w.ctx.arena.water = [{ x0: -20, x1: -10, z0: 0, z1: 10, y: -.2 }]; w.ctx.arena.destruct = { rubble: [{ x: 4, y: 0, z: -3, n: 6 }] };
    const a = w.add('a', el, 0, 0, 0), v1 = w.add('v1', 'water', 0, 10, Math.PI), v2 = w.add('v2', 'earth', 6, 6), v3 = w.add('v3', 'wind', 0, 35); settle(w);
    for (const f of [v1, v2, v3]) f.input.yaw = f.yaw;
    a.rage = 100; a.status.burn = 2; a.status.root = 1; a.status.mark = 3;
    tapK(w, a, 'rage');
    const R = EL[el].rage, W = EL[el].wrath;
    assert.equal(a.act, R.act, el + ' awakens: ' + a.act); assert.ok(a.status.inv > 0, 'untouchable'); assert.equal(a.hurt(30, 0, 0, 0, { by: 'v1' }), 'pass');
    assert.ok(w.calls.some((c) => c.fn === 'cast' && c.slot === 'rage'), 'casts rage'); assert.equal(a.status.burn + a.status.root + a.status.mark, 0, 'own burn, root and mark cleared');
    assert.ok(Math.abs(a.status.rage - R.time) < .1, 'status.rage ' + a.status.rage);
    a.input.mz = -1; w.step(R.dur - .15); assert.ok(Math.abs(a.b.z) < .05, 'stands his ground while awakening'); a.input.mz = 0;
    w.step(.2); assert.notEqual(a.act, R.act, 'awakening ends after ' + R.dur + ' s');
    w.step(.4); const S = w.calls.filter((c) => c.fn === 'cast' && c.slot === 'wrath');
    assert.deepEqual(S.map((c) => c.v).sort(), ['v1', 'v2'], el + ' strikes the 2 nearest within ' + W.reach + ' m: ' + S.map((c) => c.v));
    for (const c of S) assert.ok([c.sx, c.sy, c.sz].every(Number.isFinite), 'source finite');
    const s1 = S.find((c) => c.v === 'v1');
    if (el === 'fire') assert.deepEqual([s1.sx, s1.sy, s1.sz], [3, 1, 12], 'Agni: from the brazier');
    if (el === 'water') assert.deepEqual([s1.sx, s1.sz], [-10, 10], 'Varuna: from the nearest point of the pool');
    if (el === 'earth') assert.deepEqual([s1.sx, s1.sz], [4, -3], 'Bhumi: from the rubble pile');
    if (el === 'storm') assert.ok(s1.sy > v1.b.y + 15, 'Indra: from the sky');
    if (el === 'shade') { assert.deepEqual([s1.sx, s1.sz], [-10, 10], 'Yama: the dead wade out of the water 10 m away'); const s2 = S.find((c) => c.v === 'v2'); assert.ok(Math.abs(s2.sx - v2.b.x) < .01 && Math.abs(s2.sz - v2.b.z) < .01 && Math.abs(s2.sy) < .05, 'Yama: else out of the ground under the foe'); }
    const per = Math.max(W.every, W.gap || 0); w.step(per); assert.equal(w.calls.filter((c) => c.fn === 'cast' && c.slot === 'wrath').length, 4, 'again ' + per + ' s later');
    // modifiers: no stagger under 15, run x1.1, focus x2, ult x1.5
    a.status.stun = 0; a.hurt(RAGE.stagger - 1, 0, 0, 0, { by: 'v1' }); assert.ok(a.status.stun <= 0 && a.act !== 'hurtHead', 'no stagger under ' + RAGE.stagger); a.hurt(RAGE.stagger, 0, 0, 0, { by: 'v1' }); assert.ok(a.status.stun > 0, 'a blow of ' + RAGE.stagger + ' still staggers'); w.step(.3);
    const u = a.ult; a.gainUlt(10); assert.ok(Math.abs(a.ult - u - 10 * RAGE.ult) < 1e-9, 'ult x' + RAGE.ult);
    if (el === 'fire') {
      const p = w.add('p', 'fire', -6, 0, 0); p.status.inv = 0; p.input.yaw = 0; w.step(.3); a.input.mz = p.input.mz = -1; const za = a.b.z, zp = p.b.z; w.step(1); a.input.mz = p.input.mz = 0;
      assert.ok(Math.abs((a.b.z - za) / (p.b.z - zp) - RAGE.speed) < .03, 'runs x' + RAGE.speed + ': ' + ((a.b.z - za) / (p.b.z - zp)).toFixed(3));
      a.focus = p.focus = 10; w.step(.5); assert.ok(Math.abs((a.focus - 10) / (p.focus - 10) - RAGE.focus) < .05, 'focus x' + RAGE.focus);
    }
    w.step(R.time); assert.equal(a.status.rage, 0, 'wrath ends'); assert.equal(a.rage, 0, 'meter empty');
    const n = w.calls.filter((c) => c.fn === 'cast' && c.slot === 'wrath').length; w.step(2); assert.equal(w.calls.filter((c) => c.fn === 'cast' && c.slot === 'wrath').length, n, 'no strikes after');
  }
  { // sources without the arena's lists: sensible fallbacks; not full: V does nothing; KO in wrath ends it
    const w = world(), a = w.add('a', 'water', 0, 0, 0), v = w.add('v', 'fire', 0, 8); settle(w); a.rage = 99; tapK(w, a, 'rage'); assert.equal(a.status.rage, 0, 'needs ' + EL.water.rage.need);
    a.rage = 100; tapK(w, a, 'rage'); w.step(1.3); const c = w.calls.find((q) => q.slot === 'wrath'); assert.ok(c && c.sy > v.b.y + 10, 'Varuna with no water: from the rain');
    a.status.inv = 0; a.hurt(500, 0, 0, 0, {}); assert.equal(a.status.rage, 0); assert.equal(a.rage, 0, 'KO in wrath: gone');
    const g = world(), e = g.add('e', 'earth', 0, 0, 0); g.add('v', 'fire', 0, 8); settle(g); e.rage = 100; tapK(g, e, 'rage'); g.step(1.3); const ce = g.calls.find((q) => q.slot === 'wrath');
    assert.ok(ce && Math.hypot(ce.sx, ce.sz) < 2.5 && Math.hypot(ce.sx, ce.sz) > .5, 'Bhumi with no rubble: torn from the ground beside her');
  }
  ok('wrath for six devas: awakening, modifiers, strikes at the 2 nearest from the realm, the end');
}
{ // finishers: grab a finishable foe -> fin / fack; both locked and untouchable; the victim 1.25 m in front; the KO at hit; rewards
  for (const el of ['fire', 'storm', 'shade']) {
    const { w, a, v } = pair(el, 1.8); const kos = []; w.ctx.match.onKO = (id, by) => kos.push([id, by]);
    const F = EL[el].finisher; v.hp = FIN_HP; w.step(DT); assert.equal(a.canFin, 'v', 'prompt: canFin');
    const r0 = a.rage, u0 = a.ult; tapK(w, a, 'grab', DT); w.step(.2);
    assert.ok(w.calls.some((c) => c.fn === 'grab' && c.fin === 1 && c.v === 'v'), 'the grab is the finisher');
    assert.ok(a.status.fin > 0 && v.status.finv > 0, 'statuses fin / finv'); assert.equal(a.act, 'finA'); assert.equal(v.act, 'finV');
    assert.equal(v.fk, ELEMENTS.indexOf(el), 'fk = the attacker element'); assert.equal(v.hold || v.status.held, 0);
    w.step(.2); const fx = a.b.x + Math.sin(a.yaw) * 1.25, fz = a.b.z + Math.cos(a.yaw) * 1.25;
    assert.ok(Math.hypot(v.b.x - fx, v.b.z - fz) < .05 && v.b.onGround, 'victim 1.25 m in front, on the ground: ' + Math.hypot(v.b.x - a.b.x, v.b.z - a.b.z).toFixed(2));
    assert.ok(Math.abs(Math.cos(v.yaw - a.yaw - Math.PI) - 1) < 1e-6, 'facing him');
    assert.equal(v.hurt(30, 0, 0, 0, { by: 'x' }), 'pass', 'nobody else hurts the victim'); assert.equal(a.hurt(30, 0, 0, 0, { by: 'x' }), 'pass', 'or the attacker');
    a.input.mz = -1; v.input.mz = -1; v.input.primary = true; const az = a.b.z; w.step(.3); a.input.mz = v.input.mz = 0; v.input.primary = false;
    assert.ok(Math.abs(a.b.z - az) < .02, 'attacker locked'); assert.equal(v.act, 'finV', 'victim locked');
    w.step(F.hit - .75); assert.ok(v.alive, 'alive before the hit');
    w.step(.3); assert.equal(v.alive, false, 'knocked out at ' + F.hit + ' s'); assert.deepEqual(kos, [['v', 'a']], 'credited to the attacker');
    assert.ok(a.rage >= r0 + RAGE.fin, 'wrath +' + RAGE.fin + ': ' + a.rage); assert.ok(a.ult >= u0 + RAGE.finUlt, 'ult +' + RAGE.finUlt);
    w.step(F.dur - F.hit + .1); assert.equal(a.status.fin, 0); assert.notEqual(a.act, 'finA', 'attacker free after ' + F.dur + ' s'); assert.equal(a.status.inv, 0);
  }
  const refuse = (setup) => { const { w, a, v } = pair('fire', 1.8); v.hp = FIN_HP; setup(w, a, v); w.step(DT); tapK(w, a, 'grab', DT); w.step(.3); return { w, a, v }; };
  let r = refuse((w, a, v) => { v.hp = FIN_HP + 1; }); assert.ok(r.v.status.finv === 0 && r.v.status.held > 0, 'healthy foe: a plain grab');
  r = refuse((w) => { w.ctx.match.state.settings = { finishers: false }; }); assert.ok(r.v.status.finv === 0 && r.a.canFin === '', 'host switched finishers off');
  r = refuse((w, a, v) => { v.status.inv = 2; }); assert.equal(r.v.status.finv, 0, 'an untouchable foe cannot be finished');
  const q = pair('fire', 1.8); q.v.hp = 10; assert.equal(q.v.onFin('a'), true); const q2 = pair('fire', 1.8); q2.v.hp = 10; q2.v.b.z = 4; assert.equal(q2.v.onFin('a'), false, 'victim decides: farther than 3.5 m refused');
  const q3 = pair('fire', 1.8); q3.v.hp = 10; q3.v.onFin('a'); q3.ctx = q3.w.ctx; q3.w.ctx.fighters.splice(0, 1); q3.w.step(.1); assert.ok(q3.v.status.finv === 0 && q3.v.alive && q3.v.status.inv === 0, 'attacker gone: the victim is free');
  ok('finishers: exchange, locks, placement, KO at hit, rewards, refusals');
}
{ // emotes: tap T plays the first; the wheel picks; Dhyana loops until moved; f.emote(3) is the winner's signature
  const E = EL.fire.emotes, w = world(), a = w.add('a', 'fire', 0, 0, 0); settle(w);
  tapK(w, a, 'emote', .1); assert.equal(a.act, E[0].act, 'tap: ' + a.act); w.step(E[0].dur + .1); assert.equal(a.act, 'idle', 'ends after its dur');
  a.input.emote = true; a.input.emoteN = 1; w.step(.2); assert.equal(a.act, 'idle', 'nothing while the wheel is open'); a.input.emote = false; w.step(DT); a.input.emoteN = -1;
  assert.equal(a.act, E[1].act); w.step(E[1].dur + 2); assert.equal(a.act, E[1].act, 'Dhyana loops'); a.input.mz = -1; w.step(.1); a.input.mz = 0; assert.equal(a.act, 'idle', 'moving ends it');
  w.ctx.frozen = true; a.emote(3); w.step(1); assert.equal(a.act, E[3].act, 'the winner plays the signature while the round is frozen'); w.ctx.frozen = false;
  const k = world(), y = k.add('y', 'shade', 0, 0, 0); settle(k); y.input.emote = true; y.input.emoteN = 2; k.step(.1); y.input.emote = false; k.step(DT); assert.equal(y.act, EL.shade.emotes[2].act);
  ok('emotes: tap, wheel pick, Dhyana loop, the signature');
}
{ // Indra's ultimate is a ride on Airavata: the data's self ride, steerable, the cast as he sets off
  const U = EL.storm.ult, w = world(), s = w.add('s', 'storm', 0, 0, 0); settle(w); s.ult = 100;
  tapK(w, s, 'ult'); assert.equal(s.act, 'ride'); assert.ok(w.calls.some((c) => c.fn === 'cast' && c.slot === 'ult'), 'ult cast');
  w.step(.5); const z = s.b.z; assert.ok(Math.abs(z - U.self.speed * .5) < 2.5, 'rides at ' + U.self.speed + ' m/s: ' + z.toFixed(1));
  s.input.yaw = Math.PI / 2; w.step(U.self.dur - .5); assert.ok(s.b.x > 1, 'steers'); w.step(.5); assert.notEqual(s.act, 'ride', 'ends after ' + U.self.dur + ' s');
  ok('Indra rides Airavata');
}
{ // input.js: V and the pad chord L3+R3 (0.12 s rule), grab and guard alone, the emote wheel
  let t = 100; const inp = newInput(), b = pad.b, run = (frames) => { const out = []; for (const [l, r] of frames) { b[10] = l; b[11] = r; fillInput(inp, 0, 0, t); out.push([inp.grab, inp.guard, inp.rage]); t += 1 / 60; } return out; };
  pad.on = true; b.length = 18; b.fill(false);
  let o = run([[1, 0], [1, 1], [1, 1], [1, 1], [0, 0]]); assert.ok(o.slice(1).every(([g, d]) => !g && !d), 'chord: no grab or guard'); assert.ok(o[1][2] && o[3][2], 'chord = rage'); assert.equal(o[4][2], false);
  o = run(Array(12).fill([1, 0])); const first = o.findIndex(([g]) => g); assert.ok(first > 0 && Math.abs(first / 60 - CHORD) < 1.5 / 60, 'L3 alone grabs after ' + CHORD + ' s: frame ' + first); assert.ok(!o.some((q) => q[2]));
  o = run([[0, 0], [1, 0], [1, 0], [0, 0], [0, 0]]); assert.deepEqual(o.map((q) => q[0]), [false, false, false, true, false], 'a quick L3 tap grabs on release');
  o = run(Array(12).fill([0, 1])); assert.ok(o[11][1] && !o[0][1] && !o[11][0], 'R3 alone guards after the window');
  o = run([[1, 0], ...Array(10).fill([1, 0]), [1, 1], [1, 1]]); assert.ok(!o[12][2] && o[12][0], 'R3 joining late is not a chord: L3 keeps grabbing');
  b.fill(false); pad.on = false; run([[0, 0]]);
  keys.KeyV = true; fillInput(inp, 0, 0); assert.equal(inp.rage, true, 'V'); keys.KeyV = false;
  keys.KeyT = true; fillInput(inp, 0, 0); assert.equal(inp.emote, true); assert.equal(inp.emoteN, -1, 'wheel open, nothing picked');
  keys.Digit3 = true; keys.KeyW = true; fillInput(inp, 0, 0); assert.equal(inp.emoteN, 2, '3 picks the third'); assert.equal(inp.t3, false, 'no technique while the wheel is open'); assert.equal(inp.mz, 0, 'no walking');
  keys.Digit3 = false; keys.KeyD = true; keys.KeyW = false; fillInput(inp, 0, 0); assert.equal(inp.emoteN, 1, 'D points right: the second');
  keys.KeyT = false; keys.KeyD = false; fillInput(inp, 0, 0); assert.equal(inp.emote, false); assert.equal(inp.emoteN, 1, 'the pick stays readable on release');
  keys.KeyT = true; fillInput(inp, 0, 0); assert.equal(inp.emoteN, -1, 'reopened: reset'); keys.KeyT = false; fillInput(inp, 0, 0);
  ok('input: V, the L3+R3 chord and its 0.12 s rule, grab and guard alone, the emote wheel');
}
{ // with the real spells.js: the awakening ring, one wrath cast with both strikes accepted, the finisher exchange to the knock-out, cn on the wire
  const real = (fl) => { const w = world(); let clk = 1000; w.ctx.now = () => clk; w.ctx.fx = fakeFx; w.ctx.sfx = { play() {} }; const sent = [];
    w.ctx.net = { id: 'a', isHost: () => true, count: () => 1, now: () => clk, ev(t, d) { sent.push([t, JSON.parse(JSON.stringify(d))]); } };
    if (fl) w.ctx.arena.flames = fl; w.ctx.spells = createSpells(w.ctx);
    const step = (sec) => { for (let i = 0; i < Math.round(sec / DT); i++) { clk += DT; for (const f of w.ctx.fighters) f.update(DT); w.ctx.spells.update(DT); w.ctx.spells.events.length = 0; } };
    return { w, sent, step }; };
  { const { w, sent, step } = real([{ x: 2, y: 1, z: 9, r: .3, kind: 'brazier', k: 1 }]);
    const a = w.add('a', 'fire', 0, 0, 0), v1 = w.add('v1', 'water', 0, 8, Math.PI), v2 = w.add('v2', 'earth', 5, 5); step(.3); a.rage = 100;
    a.input.rage = true; step(DT); a.input.rage = false;
    assert.ok(sent.some(([t, d]) => t === 'cast' && d.s === 'rage'), 'real spells: the awakening is sent');
    step(1.5); const W = sent.filter(([t, d]) => t === 'cast' && d.s === 'wrath');
    assert.equal(W.length, 1, 'one wrath cast'); assert.deepEqual(W[0][1].wv.slice().sort(), ['v1', 'v2'], 'carrying both strikes');
    assert.deepEqual(W[0][1].w.slice(3, 6), [2, 1, 9], 'from the brazier');
    step(EL.fire.wrath.every); assert.equal(sent.filter(([t, d]) => t === 'cast' && d.s === 'wrath').length, 2, 'and again one interval later, accepted (no gap refusal)');
  }
  { const { w, sent, step } = real(); const kos = []; w.ctx.match.onKO = (id, by) => kos.push([id, by]);
    const a = w.add('a', 'storm', 0, 0, 0), v = w.add('v', 'fire', 0, 1.8, Math.PI); step(.3); v.hp = FIN_HP;
    a.input.grab = true; step(DT); a.input.grab = false; step(.3);
    assert.ok(sent.some(([t, d]) => t === 'cast' && d.fin === 1 && d.v === 'v'), 'fin sent'); assert.ok(sent.some(([t, d]) => t === 'cast' && d.fack === 1), 'fack sent');
    assert.ok(a.status.fin > 0 && v.status.finv > 0, 'both locked');
    step(EL.storm.finisher.hit); assert.equal(v.alive, false, 'real spells: knocked out at hit'); assert.deepEqual(kos, [['v', 'a']]);
    step(EL.storm.finisher.dur); assert.equal(a.status.fin, 0);
  }
  { const { w, sent, step } = real(), a = w.add('a', 'earth', 0, 0, 0), v = w.add('v', 'water', 0, 1.5, Math.PI); step(.3);
    for (let i = 0; i < 3; i++) { a.input.primary = true; step(DT); a.input.primary = false; step(.35); v.b.x = a.b.x; v.b.z = a.b.z + 1.5; }
    assert.deepEqual(sent.filter(([t, d]) => t === 'cast' && d.melee).map(([, d]) => d.cn), [0, 1, 2], 'cn on the wire');
  }
  ok('real spells.js: awakening, one wrath cast for two strikes, finisher to the knock-out, cn');
}
{ // round 6: warm-up practice meters (people only), refusals told on the HUD, a power pressed mid-string comes out after it
  const w = world(), a = w.add('a', 'fire', 0, 0, 0), v = w.add('v', 'earth', 0, 1.6, Math.PI); settle(w);
  const toasts = []; w.ctx.me = a; w.ctx.hud = { toast: (t) => toasts.push(t) }; w.ctx.match.state.phase = 'warmup';
  a.ult = 0; a.rage = 0; v.bot = true; v.ult = 0; w.step(1);
  assert.ok(Math.abs(a.ult - PRACTICE.ult) < 1 && Math.abs(a.rage - PRACTICE.rage) < 1, 'warm-up: +' + PRACTICE.ult + '/s each: ' + a.ult.toFixed(1) + ' ' + a.rage.toFixed(1));
  assert.equal(v.ult, 0, 'a bot gets no practice');
  w.ctx.match.state.phase = 'fight'; w.step(DT); assert.ok(a.ult === 0 && a.rage === 0, 'the match starts: practice meters taken back: ' + a.ult + ' ' + a.rage);
  a.ult = 40; a.rage = 10; w.step(1); assert.ok(a.ult === 40 && a.rage === 10, 'a fight: no refill');
  a.input.ult = true; w.step(DT); a.input.ult = false; w.step(DT); assert.ok(toasts.includes('Ultimate not ready: 40%'), 'told: ' + toasts);
  a.input.rage = true; w.step(DT); a.input.rage = false; w.step(DT); assert.ok(toasts.includes('Wrath not ready: 10%'), 'told: ' + toasts);
  a.ult = 100; w.calls.length = 0;
  for (const k of ['primary', 'primary', 'primary', 'heavy']) { a.input[k] = true; w.step(.08); a.input[k] = false; w.step(.12); }
  a.input.ult = true; w.step(.1); a.input.ult = false; w.step(2);
  assert.ok(w.calls.some((c) => c.fn === 'melee' && c.n === COMBO_TABLE.find((e) => e.seq === 'LLLH').k), 'the Signature came out');
  assert.ok(w.calls.some((c) => c.fn === 'cast' && c.slot === 'ult'), 'Triangle pressed during the Signature: the ultimate follows it');
  ok('practice meters, refusal toasts, ultimate buffered through a string');
}
console.log(passed + ' groups passed');
