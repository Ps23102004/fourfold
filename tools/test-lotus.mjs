// tools/test-lotus.mjs: regeneration and the health lotus (public/js/lotus.js), headless.
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArena as mandir } from '../public/js/arena.js';
import { createArena as swarga } from '../public/js/arena-swarga.js';
import { createArena as naraka } from '../public/js/arena-naraka.js';
import { createArena as kailash } from '../public/js/arena-kailash.js';
import { createArena as samudra } from '../public/js/arena-samudra.js';
import { createLotus, lotusPositions } from '../public/js/lotus.js';
import { LOTUS_COUNT, LOTUS_FIRST, LOTUS_RESPAWN } from '../public/js/rules.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const near = (a, b, e = .01) => Math.abs(a - b) <= e;

// 1. the five realms: four lotuses each, on ground, off the lava, apart, and the same on a second build
for (const [name, make] of [['mandir', mandir], ['swarga', swarga], ['naraka', naraka], ['kailash', kailash], ['samudra', samudra]]) {
  const a = make(new THREE.Scene(), null), b = make(new THREE.Scene(), null);
  const p = lotusPositions(a), q = lotusPositions(b);
  ok(p.length === LOTUS_COUNT, `${name}: ${LOTUS_COUNT} lotus points (got ${p.length})`);
  ok(p.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) && v.y > a.killY + 1), `${name}: every point has ground`);
  let apart = true; for (let i = 0; i < p.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(p[i].x - p[j].x, p[i].z - p[j].z) < 1.2) apart = false;
  ok(apart, `${name}: lotuses at least 1.2 m apart`);
  const lava = Array.isArray(a.lava) ? a.lava : [];
  ok(p.every((v) => !lava.some((r) => v.x > r.x0 && v.x < r.x1 && v.z > r.z0 && v.z < r.z1 && v.y < (r.y || 0) + .35)), `${name}: none in lava`);
  ok(JSON.stringify(p) === JSON.stringify(q), `${name}: the same points on every build`);
}

// a flat test court, a fake clock and net, and fake fighters
function setup(settings = {}, phase = 'warmup') {
  const scene = new THREE.Scene(), sent = [], clock = { t: 100 };
  const arena = { spawns: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: Math.cos(i * .785) * 12, y: 0, z: Math.sin(i * .785) * 12, yaw: 0 })), groundAt: () => 0, killY: -20 };
  const mk = (id, hp, local = true) => ({ id, local, alive: true, hp, b: { x: 99, y: 0, z: 99 }, status: { frozen: 0 }, heal(v) { const h0 = this.hp; this.hp = Math.min(100, this.hp + v); return this.hp - h0; } });
  const ctx = { scene, arena, fighters: [], me: null, net: { now: () => clock.t, ev: (t, d) => sent.push([t, d]), isHost: () => true, hostId: 'host' }, match: { state: { phase, settings } }, fx: null, sfx: null, hud: null };
  const lotus = createLotus(ctx);
  const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { clock.t += 1 / 60; lotus.update(1 / 60); } };
  return { ctx, lotus, sent, clock, mk, run };
}

// 2. regeneration
{
  const s = setup(); const f = s.mk('a', 30); s.ctx.fighters.push(f);
  s.run(5.5); ok(f.hp > 30 && f.hp < 45, 'regen starts after the delay, not before (hp ' + f.hp.toFixed(1) + ' after 5.5 s)');
  s.run(5); ok(near(f.hp, 46.5, .5), 'regen is 3 hp/s: 5 s more gives +15 (hp ' + f.hp.toFixed(1) + ')');
  s.run(20); ok(f.hp === 65, 'regen stops at 65');
  f.hp = 40; s.run(2); ok(f.hp === 40, 'damage resets the delay');
  s.run(4); ok(f.hp > 40, 'then it regenerates again');
  const dead = s.mk('d', 20); dead.alive = false; s.ctx.fighters.push(dead); s.run(10); ok(dead.hp === 20, 'a fighter that is down is not healed');
  f.alive = false; s.run(1); f.alive = true; f.hp = 30; const h = f.hp; s.run(3); ok(f.hp === h, 'a respawn restarts the delay');
}
{
  const s = setup({ regen: false }); const f = s.mk('a', 30); s.ctx.fighters.push(f); s.run(15); ok(f.hp === 30, 'regen off in the settings');
  const t = setup(); const r = t.mk('r', 30, false); t.ctx.fighters.push(r); t.run(15); ok(r.hp === 30, 'a fighter another browser owns is not touched');
  const c = setup({}, 'countdown'); const g = c.mk('c', 30); c.ctx.fighters.push(g); c.run(15); ok(g.hp === 30, 'no regen while the round is frozen');
}

// 3. pickups
{
  const s = setup(); const p = s.lotus.positions[0]; const f = s.mk('a', 30); f.b = { x: p.x, y: p.y, z: p.z }; s.ctx.fighters.push(f);
  s.run(1 / 60); ok(f.hp === 70 && s.lotus.takenAt[0] !== null, 'standing on a ready lotus heals 40 and takes it');
  ok(s.sent.length === 1 && s.sent[0][0] === 'lotus' && s.sent[0][1].i === 0, 'the take is broadcast');
  f.hp = 30; s.run(1); ok(f.hp < 40, 'a taken lotus gives nothing more (hp ' + f.hp.toFixed(1) + ')');
  const home = { ...f.b }; f.b = { x: 99, y: 0, z: 99 };      // step off while it grows back
  s.run(LOTUS_RESPAWN + 1); f.hp = 30; f.b = home; s.run(1 / 60); ok(f.hp >= 69, 'ready again after the respawn time (hp ' + f.hp.toFixed(1) + ')');
  const full = setup(); const q = full.lotus.positions[1]; const g = full.mk('g', 100); g.b = { x: q.x, y: q.y, z: q.z }; full.ctx.fighters.push(g);
  full.run(1); ok(full.lotus.takenAt[1] === null && full.sent.length === 0, 'a fighter at full health leaves it');
  const fz = setup(); const r = fz.lotus.positions[2]; const z = fz.mk('z', 30); z.b = { x: r.x, y: r.y, z: r.z }; z.status.frozen = 2; fz.ctx.fighters.push(z);
  fz.run(1 / 60); ok(fz.lotus.takenAt[2] === null, 'a frozen fighter cannot take one');
  const hi = setup(); const t = hi.lotus.positions[0]; const air = hi.mk('h', 30); air.b = { x: t.x, y: t.y + 3, z: t.z }; hi.ctx.fighters.push(air);
  hi.run(1 / 60); ok(hi.lotus.takenAt[0] === null, 'three metres up is out of reach');
  const off = setup({ pickups: false }); const u = off.lotus.positions[0]; const w = off.mk('w', 30); w.b = { x: u.x, y: u.y, z: u.z }; off.ctx.fighters.push(w);
  off.run(1 / 60); ok(w.hp === 30, 'pickups off in the settings');
}
{
  const s = setup({}, 'countdown'); const p = s.lotus.positions[0]; const f = s.mk('a', 30); f.b = { x: p.x, y: p.y, z: p.z }; s.ctx.fighters.push(f);
  s.run(1 / 60); ok(f.hp === 30, 'no pickups while frozen');
  s.ctx.match.state.phase = 'fight'; s.run(1 / 60); ok(f.hp === 30, 'a fight round: the first lotus is not ready at once');
  s.run(LOTUS_FIRST - 1); ok(f.hp < 70 && s.lotus.takenAt[0] > 0 && f.hp < 45, 'still not ready just before LOTUS_FIRST');
  s.run(2); ok(f.hp >= 65, 'ready LOTUS_FIRST seconds into the round (hp ' + f.hp.toFixed(1) + ')');
}

// 4. the net event
{
  const s = setup(); s.run(1 / 60); const now = s.clock.t;      // one frame first: entering warm-up clears the lotuses
  s.lotus.onNet({ i: 0, t: now });
  ok(s.lotus.takenAt[0] === now, 'another browser taking a lotus is honoured');
  for (const bad of [null, undefined, 5, 'x', {}, { i: 9, t: now }, { i: -1, t: now }, { i: 'a', t: now }, { i: 1.5, t: now }, { i: 1, t: NaN }, { i: 1, t: now + 100 }, { i: 1, t: now - 100 }]) s.lotus.onNet(bad);
  ok(s.lotus.takenAt[1] === null && s.lotus.takenAt[2] === null && s.lotus.takenAt[3] === null, 'garbage events are ignored');
  const g = s.mk('a', 30); const p = s.lotus.positions[0]; g.b = { x: p.x, y: p.y, z: p.z }; s.ctx.fighters.push(g); s.run(1 / 60);
  ok(g.hp < 40, 'a lotus taken elsewhere is not available here');
  s.lotus.dispose(); ok(s.ctx.scene.children.length === 0, 'dispose removes the lotuses');
}

// 5. nearestReady: the bots' way to the next lotus
{
  const s = setup(); s.run(1 / 60); const P = s.lotus.positions;
  const p0 = P[0], q = s.lotus.nearestReady(p0.x + .5, p0.z);
  ok(q === P[0], 'nearestReady: the lotus beside you');
  ok(s.lotus.nearestReady(p0.x, p0.z, .1) === P[0] && s.lotus.nearestReady(p0.x + 50, p0.z + 50, 5) === null, 'nearestReady: respects the range');
  s.lotus.onNet({ i: 0, t: s.clock.t });
  const q2 = s.lotus.nearestReady(p0.x, p0.z); ok(q2 !== P[0] && q2 !== null, 'nearestReady: skips a taken lotus');
  for (let i = 1; i < P.length; i++) s.lotus.onNet({ i, t: s.clock.t });
  ok(s.lotus.nearestReady(p0.x, p0.z) === null, 'nearestReady: null when all are taken');
  s.run(LOTUS_RESPAWN + .5); ok(s.lotus.nearestReady(p0.x, p0.z) === P[0], 'nearestReady: ready again after the respawn');
  const off = setup({ pickups: false }); ok(off.lotus.nearestReady(0, 0) === null, 'nearestReady: null with pickups off');
  const cd = setup({}, 'countdown'); ok(cd.lotus.nearestReady(0, 0) === null, 'nearestReady: null while the round is frozen');
}

// 6. a late joiner is told which lotuses are taken
{
  const h = setup({}, 'fight'); h.run(1 / 60); h.run(LOTUS_FIRST + 1);      // the host: a round under way, lotuses ready
  h.lotus.onNet({ i: 1, t: h.clock.t }); h.lotus.onNet({ i: 3, t: h.clock.t - 5 });
  h.sent.length = 0; h.lotus.syncFor('joiner');
  ok(h.sent.length === 1 && h.sent[0][0] === 'lotus' && h.sent[0][1].to === 'joiner' && h.sent[0][1].s.length === 4, 'host: one targeted sync message');
  const msg = { ...h.sent[0][1], from: 'host', t: 'lotus' };
  const j = setup({}, 'fight'); j.clock.t = h.clock.t; j.run(1 / 60);      // the joiner: starts a round of its own (nothing taken yet)
  j.lotus.onNet(msg);
  ok(j.lotus.takenAt[1] === h.lotus.takenAt[1] && j.lotus.takenAt[3] === h.lotus.takenAt[3], 'joiner: sees the taken lotuses');
  ok(j.lotus.nearestReady(j.lotus.positions[1].x, j.lotus.positions[1].z) !== j.lotus.positions[1], 'joiner: a taken lotus is not offered');
  j.run(1 / 60); ok(j.lotus.takenAt[1] === h.lotus.takenAt[1], 'joiner: the next frame does not wipe it (same phase)');
  const fresh = setup({}, 'fight'); fresh.clock.t = h.clock.t; fresh.lotus.onNet(msg);      // synced BEFORE its first frame, in a fight: must survive the round-start reset
  fresh.run(1 / 60); ok(fresh.lotus.takenAt[1] === h.lotus.takenAt[1], 'joiner: a sync that arrives before the first frame survives it');
  const bad = setup({}, 'fight'); bad.run(1 / 60); const before = JSON.stringify(bad.lotus.takenAt);
  for (const m of [{ ...msg, from: 'someone' }, { ...msg, s: [1, 2] }, { ...msg, s: [NaN, null, null, null] }, { ...msg, s: [bad.clock.t + 9999, null, null, null] }, { ...msg, s: 'abcd' }]) bad.lotus.onNet(m);
  ok(JSON.stringify(bad.lotus.takenAt) === before, 'joiner: a sync not from the host, or malformed, is ignored');
  const guest = setup(); guest.ctx.net.isHost = () => false; guest.sent.length = 0; guest.lotus.syncFor('x'); ok(guest.sent.length === 0, 'a guest never sends the sync');
}

console.log(fails ? `\n${fails} of ${n} FAILED` : `\nall lotus checks passed (${n})`);
process.exit(fails ? 1 : 0);
