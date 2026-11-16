// Every button through the REAL input path: fake window key / mouse events and a fake DualSense (navigator.getGamepads,
// Chrome standard mapping, 18 buttons, 4 axes) -> input.js pollPad / fillInput -> player.js controller -> the real spells.js.
// For each deva and each action, on keyboard and on pad, asserts the effect happened. Prints the table.
// node tools/test-input.mjs            (--quiet: only failures and the summary)
import { fakeFx } from './stubs.mjs';
import assert from 'node:assert/strict';
import { box } from '../public/js/physics.js';
import { EL, ELEMENTS, COMBOS, FIN_HP } from '../public/js/elements.js';
import { initInput, pollPad, fillInput, endFrame, CHORD, keys, padSel } from '../public/js/input.js';
import { newFighter, attachController, COMBO_TABLE, PRACTICE } from '../public/js/player.js';
import { defaultWeapon } from '../public/js/weapons.js';
import { createSpells } from '../public/js/spells.js';

const QUIET = process.argv.includes('--quiet');
// ---- the fake browser: window / document / canvas listeners, pointer lock, one gamepad
const L = {}, D = {}, C = {};
const on = (m) => (t, fn) => (m[t] ||= []).push(fn), fire = (m, t, e) => (m[t] || []).forEach((fn) => fn(e));
globalThis.addEventListener = on(L);
document.addEventListener = on(D);
const canvas = { addEventListener: on(C), requestPointerLock() { document.pointerLockElement = canvas; fire(D, 'pointerlockchange', {}); } };
const gp = { id: 'DualSense Wireless Controller (STANDARD GAMEPAD)', connected: true, mapping: 'standard', buttons: [], axes: [0, 0, 0, 0] };
for (let i = 0; i < 18; i++) gp.buttons.push({ pressed: false, touched: false, value: 0 });
let padOn = true;
Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [padOn ? gp : null, null, null, null] });
initInput(canvas);
const ev = (code) => ({ code, key: code, target: null, repeat: false, preventDefault() {} });
const PAD = { cross: 0, circle: 1, square: 2, triangle: 3, L1: 4, R1: 5, L2: 6, R2: 7, share: 8, options: 9, L3: 10, R3: 11, up: 12, down: 13, left: 14, right: 15, ps: 16, touchpad: 17 };
// a binding: { k: 'KeyJ' } | { m: 0 / 2 } | { b: [indices] }
function press(bd, down) {
  if (bd.k) fire(L, down ? 'keydown' : 'keyup', ev(bd.k));
  else if (bd.m !== undefined) { if (down) fire(C, 'mousedown', { button: bd.m }); else fire(L, 'mouseup', { button: bd.m }); }
  else for (const i of bd.b) gp.buttons[i] = { pressed: down, touched: down, value: down ? 1 : 0 };
}

// ---- the world: a flat court, the real spells, a fighter driven by the devices and a dummy in front of him
const DT = 1 / 60;
function world(el, { dummy = 1.6, phase = 'fight', foeEl = 'earth' } = {}) {
  const colliders = [box(0, -2, 0, 120, 2, 120)];
  const arena = { colliders, killY: -12, bounds: { x0: -55, x1: 55, z0: -55, z1: 55 }, spawns: [{ x: 0, y: 0, z: 0, yaw: 0 }],
    groundAt: (x, z, y = 50) => { let g = -Infinity; for (const c of colliders) if (!c.off && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && c.y1 <= y + .01 && c.y1 > g) g = c.y1; return g; } };
  const clock = { t: 100 }, toasts = [];
  const net = { id: 'me', isHost: () => true, count: () => 1, now: () => clock.t, ev() {} };
  const ctx = { net, arena, fighters: [], me: null, frozen: false, now: () => clock.t, fx: fakeFx, sfx: { play() {} },
    match: { state: { mode: 'ffa', phase, settings: { finishers: true } } }, hud: { toast: (t) => toasts.push(t) } };
  const sp = createSpells(ctx); ctx.spells = sp;
  const log = [], hits = [];
  for (const fn of ['cast', 'melee', 'grab', 'throwHeld']) { const real = sp[fn]; sp[fn] = (f, ...a) => { if (f && f.id === 'me') log.push({ fn, slot: a[0], n: a[0] && a[0].n, ch: a[0] && a[0].ch, k: a[1] && a[1].n, t: clock.t, act: f.act }); return real.call(sp, f, ...a); }; }
  const add = (id, e, x, z, yaw) => { const f = newFighter({ id, num: ctx.fighters.length, el: e }); ctx.fighters.push(f); attachController(ctx, f); f.respawn({ x, y: 0, z, yaw }); f.status.inv = 0; f.input.yaw = yaw; return f; };
  const me = add('me', el, 0, 0, 0); ctx.me = me; padSel.i = 0;      // R1 casts Shape until L1 picks the next
  const dm = dummy ? add('dummy', foeEl, 0, dummy, Math.PI) : null;
  let pin = !!dm;
  const frame = () => {
    pollPad(); fillInput(me.input, 0, 0, clock.t);
    for (const f of ctx.fighters) f.update(DT);
    sp.update(DT); for (const e of sp.events) if (e.type === 'hit' && e.kind === 'melee' && e.what !== 'pass' && e.what !== 'guard') hits.push(e.pow - 1); sp.events.length = 0;
    if (pin && dm && dm.alive && dm.status.held <= 0 && dm.status.finv <= 0) { dm.b.x = 0; dm.b.z = dummy; dm.b.vx = dm.b.vz = 0; }      // a training post: it stays put
    endFrame(); clock.t += DT;
  };
  const run = (s) => { for (let i = 0, n = Math.round(s / DT); i < n; i++) frame(); };
  const tap = (bd, hold = .1, after = .6) => { press(bd, true); run(hold); press(bd, false); run(after); };
  return { ctx, sp, me, dm, log, hits, toasts, clock, run, tap, frame, unpin() { pin = false; } };
}
const fresh = (w) => { const f = w.me; f.focus = 100; for (const k in f.cds) f.cds[k] = 0; w.log.length = 0; w.toasts.length = 0; };
const casts = (w, slot) => w.log.filter((c) => c.fn === 'cast' && c.slot === slot);
const blows = (w) => w.log.filter((c) => c.fn === 'melee').map((c) => c.n);
let fails = 0; const rows = [];
function cell(name, fn) { try { const r = fn(); return r === undefined || r === true ? 'ok' : 'FAIL ' + r; } catch (e) { return 'FAIL ' + e.message; } }

// ---- the actions: keyboard binding, pad binding, how to press it, what must happen
// the pad is the console standard (docs/CONTROLS.md): Square light blow, Triangle heavy blow (held: charged), R2 the shot (held: charged), L2 aim,
// R1 the chosen power (L1 picks the next), L1 + R1 the ultimate. Keyboard: J / left mouse light, K / right mouse heavy, Z held + J / left mouse the shot
const SQ = { b: [PAD.square] }, TRI = { b: [PAD.triangle] }, L1 = { b: [PAD.L1] }, R1 = { b: [PAD.R1] };
const shotKb = (w, bd, hold = .1, after = .6) => { press({ k: 'KeyZ' }, true); w.run(.05); press(bd, true); w.run(hold); press(bd, false); w.run(.05); press({ k: 'KeyZ' }, false); w.run(after); };
const pick = (w, n) => { for (let i = 0; i < n; i++) w.tap(L1, .08, .08); };      // L1 taps: the next power each
const ACTIONS = [
  { a: 'light blow (in reach)', kb: { k: 'KeyJ' }, kb2: { m: 0 }, pad: SQ, test: (w) => blows(w).includes(0) || 'no blow k0: ' + JSON.stringify(w.log.map((c) => c.fn)) },
  { a: 'light blow (nobody near): swings', dummy: 0, pre: (w) => { w.me.weapon = defaultWeapon(w.me.el); }, kb: { k: 'KeyJ' }, kb2: { m: 0 }, pad: SQ, test: (w) => (blows(w).length > 0 && !casts(w, 'primary').length && /^w_|^staff/.test(w.log.find((c) => c.fn === 'melee').act)) || 'blows ' + JSON.stringify(blows(w)) + ' shots ' + casts(w, 'primary').length },
  { a: 'shot (foe in reach: still a shot)', kb: { k: 'KeyJ' }, kb2: { m: 0 }, pad: { b: [PAD.R2] }, custom: (w, bd, dev) => (dev === 'pad' ? w.tap(bd) : shotKb(w, bd)), test: (w) => (casts(w, 'primary').length > 0 && !blows(w).length) || 'shots ' + casts(w, 'primary').length + ' blows ' + JSON.stringify(blows(w)) },
  { a: 'heavy tap (in reach)', kb: { k: 'KeyK' }, kb2: { m: 2 }, pad: TRI, test: (w) => blows(w).length > 0 || 'no heavy blow' },
  { a: 'heavy tap (nobody near): swings', dummy: 0, kb: { k: 'KeyK' }, kb2: { m: 2 }, pad: TRI, test: (w) => (blows(w).length > 0 && !casts(w, 'heavy').length) || 'no heavy blow' },
  { a: 'heavy held 1.1 s: charged blow', hold: 1.1, kb: { k: 'KeyK' }, kb2: { m: 2 }, pad: TRI, test: (w) => (blows(w).includes(11) && w.log.some((c) => c.fn === 'melee' && c.ch === 2)) || 'blows ' + JSON.stringify(blows(w)) },
  { a: 'charged shot (shot held)', dummy: 0, kb: { k: 'KeyJ' }, pad: { b: [PAD.R2] }, custom: (w, bd, dev) => (dev === 'pad' ? w.tap(bd, 1.1, .8) : shotKb(w, bd, 1.1, .8)), test: (w) => casts(w, 'heavy').length > 0 || 'no heavy cast' },
  { a: 'aim (L2, Z, middle mouse)', kb: { k: 'KeyZ' }, kb2: { m: 1 }, pad: { b: [PAD.L2] }, release: true, hold: .2, test: (w) => w.me.input.aim === true || 'aim ' + w.me.input.aim },
  { a: 'shape', kb: { k: 'KeyQ' }, pad: R1, after: 1.5, test: (w) => casts(w, 'shape').length > 0 || 'no shape cast' },
  { a: 'move', kb: { k: 'KeyE' }, pad: R1, after: 2.5, custom: (w, bd, dev) => { if (dev === 'pad') pick(w, 1); w.tap(bd, .1, 2.5); }, test: (w) => casts(w, 'move').length > 0 || 'no move cast' },
  { a: 'special', kb: { k: 'KeyF' }, pad: R1, after: 2.5, custom: (w, bd, dev) => { if (dev === 'pad') pick(w, 2); w.tap(bd, .1, 2.5); }, test: (w) => casts(w, 'special').length > 0 || 'no special cast' },
  { a: 'L1 three times: back to shape', kb: null, pad: R1, after: 1.5, custom: (w, bd) => { pick(w, 3); w.tap(bd, .1, 1.5); }, test: (w) => (casts(w, 'shape').length > 0 && !casts(w, 'move').length) || 'casts ' + JSON.stringify(w.log.map((c) => c.slot)) },
  { a: 'ultimate (meter 100)', pre: (w) => { w.me.ult = 100; }, kb: { k: 'KeyR' }, pad: { b: [PAD.L1, PAD.R1] }, after: 3, test: (w) => (casts(w, 'ult').length > 0 && w.me.ult < 100 && !casts(w, 'shape').length) || 'no ult cast, ult ' + w.me.ult },
  { a: 'ultimate pressed mid-blow', pre: (w) => { w.me.ult = 100; }, kb: { k: 'KeyR' }, pad: { b: [PAD.L1, PAD.R1] }, after: 3,
    custom: (w, bd, dev) => { const S = dev === 'pad' ? SQ : { k: 'KeyJ' }, H = dev === 'pad' ? TRI : { k: 'KeyK' }; w.tap(S, .08, .1); w.tap(S, .08, .1); w.tap(S, .08, .1); w.tap(H, .08, .05); w.tap(bd, .1, 3); }, test: (w) => casts(w, 'ult').length > 0 || 'lost: ' + JSON.stringify(w.log.map((c) => c.fn + (c.slot && c.slot.n !== undefined ? c.slot.n : ''))) },
  { a: 'technique tapped mid-heavy', kb: { k: 'Digit2' }, pad: { b: [PAD.right] }, after: 3,
    custom: (w, bd, dev) => { const H = dev === 'pad' ? TRI : { k: 'KeyK' }; w.dm.b.z = 9; w.tap(H, .6, .02); w.tap(bd, .1, 3); }, test: (w) => casts(w, 't2').length > 0 || 'lost t2' },
  { a: 'heavy held from mid-blow', kb: { k: 'KeyK' }, pad: TRI, after: 1,
    custom: (w, bd, dev) => { const S = dev === 'pad' ? SQ : { k: 'KeyJ' }; w.tap(S, .08, .03); press(bd, true); w.run(1.2); press(bd, false); w.run(1); }, test: (w) => blows(w).includes(11) || 'no charged blow: ' + JSON.stringify(blows(w)) },
  { a: 'grab while guarding: told why', kb: { k: 'KeyG' }, pad: { b: [PAD.L3] }, custom: (w, bd, dev) => { const G = dev === 'pad' ? { b: [PAD.R3] } : { k: 'KeyC' }; press(G, true); w.run(.3); w.tap(bd, .2, .1); press(G, false); w.run(.1); },
    test: (w) => w.toasts.some((t) => /Guard cannot grab/.test(t)) || 'toasts ' + JSON.stringify(w.toasts) },
  { a: 'power on cooldown: told why', kb: { k: 'KeyF' }, pad: R1, custom: (w, bd, dev) => { if (dev === 'pad') pick(w, 2); w.tap(bd, .1, 2.5); w.tap(bd, .1, .1); }, test: (w) => w.toasts.some((t) => /cooling down \d+ s/.test(t)) || 'toasts ' + JSON.stringify(w.toasts) },
  { a: 'no focus: told why', pre: (w) => { w.me.focus = 2; }, kb: { k: 'KeyQ' }, pad: R1, hold: .05, after: .05, test: (w) => w.toasts.some((t) => /Not enough focus/.test(t)) || 'toasts ' + JSON.stringify(w.toasts) },
  { a: 'ultimate (meter 63): told why', pre: (w) => { w.me.ult = 63; }, kb: { k: 'KeyR' }, pad: { b: [PAD.L1, PAD.R1] }, test: (w) => (!casts(w, 'ult').length && w.toasts.some((t) => /Ultimate not ready: 63%/.test(t))) || 'toasts ' + JSON.stringify(w.toasts) },
  ...[1, 2, 3, 4].map((n) => ({ a: 'technique ' + n, kb: { k: 'Digit' + n }, pad: { b: [[0, PAD.up, PAD.right, PAD.down, PAD.left][n]] }, after: 3, test: (w) => casts(w, 't' + n).length > 0 || 'no t' + n + ' cast' })),
  { a: 'grab then throw', dummy: 1.2, kb: { k: 'KeyG' }, pad: { b: [PAD.L3] }, hold: .2, after: .3,
    test: (w, bd) => { if (w.me.status.hold <= 0) return 'no hold: dummy held ' + w.dm.status.held; w.tap(bd, .2, .8); return w.log.some((c) => c.fn === 'throwHeld') || 'no throw'; } },
  { a: 'finisher (foe at ' + FIN_HP + ')', dummy: 1.2, pre: (w) => { w.dm.hp = FIN_HP; }, kb: { k: 'KeyG' }, pad: { b: [PAD.L3] }, hold: .2, after: .4, test: (w) => w.me.status.fin > 0 || 'no finisher: fin ' + w.me.status.fin },
  { a: 'guard (held)', kb: { k: 'KeyC' }, pad: { b: [PAD.R3] }, hold: .5, after: 0, test: (w) => w.me.status.guard === 1 || 'guard ' + w.me.status.guard, release: true },
  { a: 'dash', kb: { k: 'ShiftLeft' }, pad: { b: [PAD.circle] }, hold: .05, after: .05, test: (w) => (w.me.dashes === 1 && w.me.act === 'dash') || 'dashes ' + w.me.dashes + ' act ' + w.me.act },
  { a: 'jump', dummy: 0, kb: { k: 'Space' }, pad: { b: [PAD.cross] }, hold: .1, after: .05, test: (w) => (!w.me.b.onGround && w.me.b.vy > 0) || 'vy ' + w.me.b.vy },
  { a: 'double jump', dummy: 0, kb: { k: 'Space' }, pad: { b: [PAD.cross] }, hold: .1, after: .15, test: (w, bd) => { const v0 = w.me.b.vy; press(bd, true); w.frame(); const v1 = w.me.b.vy; press(bd, false); w.run(.1); return (v1 > 7 && v1 > v0 + 3) || 'vy ' + v0.toFixed(1) + ' -> ' + v1.toFixed(1); } },
  { a: 'flight (hold in the air)', dummy: 0, kb: { k: 'Space' }, pad: { b: [PAD.cross] }, hold: .1, after: .15, test: (w, bd) => { w.tap(bd, .08, .1); w.tap(bd, .6, 0); return w.me.status.fly === 1 || 'fly ' + w.me.status.fly; } },
  { a: 'emote (tap)', kb: { k: 'KeyT' }, pad: { b: [PAD.touchpad] }, hold: .1, after: .1, test: (w) => /^em_/.test(w.me.act) || 'act ' + w.me.act },
  { a: 'emote wheel pick 3', kb: { k: 'KeyT' }, pad: { b: [PAD.touchpad] }, custom: (w, bd, dev) => { press(bd, true); w.run(.3); const p = dev === 'pad' ? { b: [PAD.down] } : { k: 'Digit3' }; press(p, true); w.run(.1); press(p, false); press(bd, false); w.run(.1); },
    test: (w) => { const L2 = EL[w.me.el].emotes; const want = (Array.isArray(L2) && L2[2] && L2[2].act) || 'em_shankha'; return (w.me.act === want && !casts(w, 't3').length) || 'act ' + w.me.act + ' want ' + want; } },
  { a: 'wrath (meter 100)', pre: (w) => { w.me.rage = 100; }, kb: { k: 'KeyV' }, pad: { b: [PAD.L3, PAD.R3] }, hold: .15, after: .3, test: (w) => (w.me.status.rage > 0 && w.me.status.guard === 0 && w.me.status.hold === 0) || 'rage ' + w.me.status.rage + ' guard ' + w.me.status.guard },
  { a: 'wrath (meter 40): told why', pre: (w) => { w.me.rage = 40; }, kb: { k: 'KeyV' }, pad: { b: [PAD.L3, PAD.R3] }, hold: .15, after: .3, test: (w) => (w.me.status.rage <= 0 && w.toasts.some((t) => /Wrath not ready: 40%/.test(t))) || 'toasts ' + JSON.stringify(w.toasts) },
];

for (const el of ELEMENTS) {
  for (const A of ACTIONS) {
    const res = {};
    for (const dev of ['kb', 'kb2', 'pad']) {
      const bd = A[dev]; if (!bd) continue;
      res[dev] = cell(A.a, () => {
        const w = world(el, { dummy: A.dummy ?? 1.6 }); w.run(.3); fresh(w); A.pre && A.pre(w);
        if (bd.m !== undefined) { press(bd, true); press(bd, false); w.run(.05); }      // the first click only takes the pointer lock
        if (A.custom) A.custom(w, bd, dev);
        else if (A.release) { press(bd, true); w.run(A.hold); const r = A.test(w, bd); press(bd, false); w.run(.1); return r; }
        else w.tap(bd, A.hold ?? .1, A.after ?? .6);
        const r = A.test(w, bd);
        for (const k in keys) if (keys[k]) fire(L, 'keyup', ev(k));
        return r;
      });
      if (res[dev] !== 'ok') fails++;
    }
    rows.push([el, A.a, res.kb, res.kb2 ?? '', res.pad]);
  }
}
// the table
const W = [7, 30, 30, 10, 30];
const line = (r) => r.map((c, i) => String(c ?? '').slice(0, 60).padEnd(W[i])).join(' | ');
if (!QUIET) console.log(line(['deva', 'action', 'keyboard', 'mouse', 'pad']));
for (const r of rows) if (!QUIET || r.slice(2).some((c) => c && c !== 'ok')) console.log(line(r));

// ---- human hands: presses 80-150 ms long, 150-300 ms apart (seeded), every named string must come out
function rnd(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const blowK = (id) => { const c = COMBOS.find((e) => e.id === id); return c ? c.k : -9; };
const STRINGS = [
  ['LLLL (chain)', 'LLLL', 3], ['LLH Launcher', 'LLH', blowK(COMBO_TABLE.find((e) => e.seq === 'LLH' && e.ctx === 'ground')?.id)], ['LLLH Signature', 'LLLH', COMBO_TABLE.find((e) => e.seq === 'LLLH')?.k],
  ['LH Breaker', 'LH', COMBO_TABLE.find((e) => e.seq === 'LH' && e.ctx === 'ground')?.k], ['HH Double Smash', 'HH', COMBO_TABLE.find((e) => e.seq === 'HH' && e.ctx === 'ground')?.k],
];
const hum = [];
for (const el of ELEMENTS) for (const [name, seq, k] of STRINGS) for (const dev of ['kb', 'pad']) for (let seed = 1; seed <= 4; seed++) {
  const r = rnd(seed * 97 + el.length), w = world(el); w.unpin(); w.run(.3); fresh(w);      // a real foe: the blows knock him back
  for (const t of seq) {
    const bd = dev === 'kb' ? { k: t === 'L' ? 'KeyJ' : 'KeyK' } : { b: [t === 'L' ? PAD.square : PAD.triangle] };
    w.tap(bd, .08 + r() * .07, .15 + r() * .15);
  }
  w.run(1);
  const got = blows(w), okk = w.hits.includes(k);      // the named blow came out AND landed on him (a spells 'hit' event for that blow)
  if (!okk) { fails++; hum.push(el + ' ' + dev + ' seed ' + seed + ' ' + name + ': want k ' + k + ', blows ' + JSON.stringify(got) + ' landed ' + JSON.stringify(w.hits) + ' dist ' + Math.hypot(w.dm.b.x, w.dm.b.z).toFixed(1)); }
}
// the Flurry: L L L then a mash of 7 in a second; dash then H (the Ram)
const FL = COMBOS.find((e) => e.id === 'flurry'), RAM = COMBOS.find((e) => e.id === 'ram');
for (const el of ELEMENTS) for (const dev of ['kb', 'pad']) {
  const L1 = dev === 'kb' ? { k: 'KeyJ' } : { b: [PAD.square] }, H1 = dev === 'kb' ? { k: 'KeyK' } : { b: [PAD.triangle] }, DS = dev === 'kb' ? { k: 'ShiftLeft' } : { b: [PAD.circle] };
  { const w = world(el); w.run(.3); fresh(w); for (let i = 0; i < 3; i++) w.tap(L1, .1, .2); for (let i = 0; i < 7; i++) w.tap(L1, .07, .07); w.run(1.5);
    const n = blows(w).filter((k) => k === FL.k).length; if (n < 3) { fails++; hum.push(el + ' ' + dev + ' Flurry: ' + n + ' flurry blows ' + JSON.stringify(blows(w))); } }
  { const w = world(el, { dummy: 4 }); w.run(.3); fresh(w); w.tap(DS, .08, .12); w.tap(H1, .1, .8);
    if (!blows(w).includes(RAM.k)) { fails++; hum.push(el + ' ' + dev + ' dash then H: ' + JSON.stringify(blows(w))); } }
  { // air: the Launcher (L L H), jump after it, then L L in the air
    const w = world(el); w.run(.3); fresh(w); w.tap(L1, .1, .2); w.tap(L1, .1, .2); w.unpin(); w.tap(H1, .1, .25);
    w.tap(dev === 'kb' ? { k: 'Space' } : { b: [PAD.cross] }, .08, .12); w.tap(L1, .08, .15); w.tap(L1, .08, .6);
    const air = COMBO_TABLE.filter((e) => e.ctx === 'air').map((e) => e.k); if (!blows(w).some((k) => air.includes(k))) { fails++; hum.push(el + ' ' + dev + ' air string after the Launcher: ' + JSON.stringify(blows(w))); } }
}
console.log(hum.length ? 'human-timing failures:\n  ' + hum.join('\n  ') : 'human timing: every string at 80-150 ms presses, 150-300 ms apart, on keyboard and pad');

// ---- the L3 + R3 rule: pressed within CHORD s of each other = wrath and neither grab nor guard; L3 alone grabs
{
  const w = world('fire'); w.run(.3); fresh(w); w.me.rage = 100;
  press({ b: [PAD.L3] }, true); w.run(CHORD * .6); press({ b: [PAD.R3] }, true); w.run(.2); press({ b: [PAD.L3, PAD.R3] }, false); w.run(.3);
  assert.ok(w.me.status.rage > 0, 'L3 then R3 0.07 s later: wrath'); assert.ok(!w.log.some((c) => c.fn === 'grab'), 'no grab during the chord');
  const v = world('fire'); v.run(.3); fresh(v); v.me.rage = 100;
  press({ b: [PAD.L3] }, true); v.run(.3); press({ b: [PAD.R3] }, true); v.run(.2); press({ b: [PAD.L3, PAD.R3] }, false); v.run(.3);
  assert.ok(v.me.status.rage <= 0, 'R3 0.3 s after L3: not the chord');
  console.log('ok - L3+R3 chord rule (' + CHORD + ' s)');
}
// ---- practice: in warm-up the ultimate and wrath meters refill and focus comes back fast; in a fight nothing changes
{
  const w = world('water', { phase: 'warmup' }); w.run(.3); w.me.ult = 0; w.me.rage = 0; w.me.focus = 10; w.run(4.2);
  assert.ok(w.me.ult >= 100 && w.me.rage >= 100, 'warm-up refills: ult ' + w.me.ult + ' rage ' + w.me.rage);
  assert.ok(w.me.focus >= 100, 'warm-up focus ' + w.me.focus);
  assert.ok(PRACTICE && PRACTICE.ult > 0 && PRACTICE.rage > 0, 'PRACTICE rates exported');
  const b = newFighter({ id: 'bot1', num: 9, el: 'fire', bot: true }); w.ctx.fighters.push(b); attachController(w.ctx, b); b.respawn({ x: 9, y: 0, z: 9 }); b.ult = 0; w.run(2);
  assert.equal(b.ult, 0, 'bots get no practice refill');
  const g = world('water', { phase: 'fight' }); g.run(.3); g.me.ult = 0; g.me.rage = 0; g.run(4);
  assert.ok(g.me.ult === 0 && g.me.rage === 0, 'a fight refills nothing: ult ' + g.me.ult + ' rage ' + g.me.rage);
  console.log('ok - practice meters in warm-up only, people only');
}
// ---- triggers: analog pull past .35 shoots, a light touch does not; a digital trigger (pressed, value 0) still shoots
{
  const w = world('fire'); w.run(.3); fresh(w);
  const shots = () => casts(w, 'primary').length;
  gp.buttons[PAD.R2] = { pressed: true, value: .2 }; w.run(.1); gp.buttons[PAD.R2] = { pressed: false, value: 0 }; w.run(.5); assert.equal(shots(), 0, 'R2 at 0.2: nothing');
  gp.buttons[PAD.R2] = { pressed: true, value: .6 }; w.run(.1); gp.buttons[PAD.R2] = { pressed: false, value: 0 }; w.run(.5); assert.equal(shots(), 1, 'R2 at 0.6: a shot');
  gp.buttons[PAD.R2] = { pressed: true, value: 0 }; w.run(.1); gp.buttons[PAD.R2] = { pressed: false, value: 0 }; w.run(.5); assert.equal(shots(), 2, 'a digital R2 (pressed, value 0): a shot');
  assert.equal(blows(w).length, 0, 'R2 never swings the weapon');
  console.log('ok - trigger thresholds');
}
// ---- the browser hides a pad until a button is pressed: no pad means nothing is pressed and nothing breaks
{
  padOn = false; const w = world('fire'); w.run(.3); fresh(w); w.run(.5); assert.ok(!w.log.length, 'no pad: no actions'); padOn = true;
  console.log('ok - no pad connected');
}
console.log(fails ? fails + ' FAILED' : 'all input checks passed (' + rows.length + ' rows x devices)');
process.exit(fails ? 1 : 0);
