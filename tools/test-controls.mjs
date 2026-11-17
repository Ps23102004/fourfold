// tools/test-controls.mjs: the console-standard controls (docs/CONTROLS.md) beyond the button table of test-input.mjs:
// the charged heavy blow's damage and its validation, the shot's aim assist (pad wider than mouse, aiming wider than the hip, never bots),
// and the weapons' rest direction (on his right side, never across the face).
import './stubs.mjs';
import assert from 'node:assert/strict';
import { prepareArena } from './sim.mjs';
import { createSpells } from '../public/js/spells.js';
import { createMatch } from '../public/js/match.js';
import { newFighter, attachController } from '../public/js/player.js';
import { WEAPONS } from '../public/js/weapons.js';

let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
const DT = 1 / 60, noop = () => {};
function world() {
  const arena = prepareArena('mandir'), fighters = []; let time = 0;
  const net = { id: 'host', isHost: () => true, count: () => 2, now: () => time, ev: noop, setRoom: noop };
  const ctx = { scene: {}, cam: null, net, arena, fx: { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop }, sfx: { play: noop },
    hud: { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop }, now: () => time, fighters, me: null, frozen: false, spells: null, match: null, setBots: noop,
    freeze(on) { ctx.frozen = !!on; }, respawn: noop, onKO: noop, onThaw: noop, hitStop: noop };
  ctx.spells = createSpells(ctx); ctx.match = createMatch(ctx); ctx.spells.clear(); ctx.match.state.mode = 'duel'; ctx.match.state.phase = 'fight';
  const sp = arena.spawns[0], gy = arena.groundAt(sp.x, sp.z, sp.y + 3);
  const add = (id, el, dx, dz, bot = false) => { const f = newFighter({ id, num: fighters.length + 1, name: id, el, bot }); fighters.push(f); attachController(ctx, f); f.b.x = sp.x + dx; f.b.z = sp.z + dz; f.b.y = gy; f.team = fighters.length; return f; };
  const step = (s) => { for (let i = 0, k = Math.round(s / DT); i < k; i++) { time += DT; for (const f of fighters) f.update(DT); ctx.spells.update(DT); ctx.spells.events.length = 0; } };
  return { ctx, add, step, sp, gy };
}

// 1. the charged heavy blow: x1.3 at level 1, x1.7 at level 2, only on the Double Smash; a level on another blow or out of range is refused
{
  const dealt = (ch) => { const w = world(), a = w.add('a', 'fire', 0, 0), v = w.add('v', 'earth', 0, 1.5); w.step(.5); v.hp = 100; v.status.inv = 0;
    w.ctx.spells.melee(a, { n: 11, dx: 0, dz: 1, ch }); w.step(.2); return 100 - v.hp; };
  const d0 = dealt(0), d1 = dealt(1), d2 = dealt(2);
  ok(d0 > 0 && Math.abs(d1 / d0 - 1.3) < .08 && Math.abs(d2 / d0 - 1.7) < .08, `charged Double Smash: ${d0} / ${d1} / ${d2} dmg (x1, x1.3, x1.7)`);
}
// the receivers' validation: a level is legal only on the Double Smash (k 11), and only 1 or 2; a refused cast deals nothing
{
  const w = world(), a = w.add('a', 'fire', 0, 0), v = w.add('v', 'earth', 0, 1.5); w.step(.5);
  let id = 9000;
  const take = (extra) => { v.hp = 100; v.status.inv = 0; w.ctx.spells.onNet({ t: 'cast', from: 'a', melee: 1, id: ++id, f: 'a', n: 1, team: 1, el: 'fire', ts: w.ctx.now(), x: a.b.x, y: a.b.y, z: a.b.z, dx: 0, dz: 1, reach: 2.2, k: 11, bz: 0, ar: 0, cn: 0, ...extra }); w.step(.1); return 100 - v.hp; };
  const plain = take({}), good = take({ ch: 2 }), onJab = take({ k: 0, ch: 2 }), three = take({ ch: 3 });
  ok(plain > 0 && good > plain, `over the net a level-2 Double Smash lands harder (${plain} -> ${good})`);
  ok(onJab === 0 && three === 0, `a level on the Jab, or a level 3, is refused (dmg ${onJab}, ${three})`);
}
// 2. the shot's aim assist: a person's shot is pulled onto a foe a few degrees off the crosshair; a bot's is not; a mouse needs to be closer than a pad
{
  const shotAt = (deg, { pad = true, aimOn = true, bot = false } = {}) => {
    const w0 = world(), Y = w0.sp.yaw || 0, r = Y + deg * Math.PI / 180;      // along the spawn's facing: the open court (a pillar stands 4 m off its side)
    const w = w0, a = w.add('a', 'fire', 0, 0, bot), v = w.add('v', 'earth', Math.sin(r) * 12, Math.cos(r) * 12);
    w.step(.4); let cast = null; const real = w.ctx.spells.cast; w.ctx.spells.cast = (f, slot, o) => { if (f === a && slot === 'primary') cast = { tx: o.tx, tz: o.tz, dx: o.dx, dz: o.dz }; return real.call(w.ctx.spells, f, slot, o); };
    a.input.yaw = Y; a.input.pitch = 0; a.input.aim = aimOn; a.input.pad = pad;
    if (bot) a.input.primary = true; else a.input.fire = true;
    w.step(DT * 2); a.input.fire = a.input.primary = false; w.step(.3);
    if (!cast) return NaN; let g = (Math.atan2(cast.dx, cast.dz) - Y) * 180 / Math.PI; g = ((g + 540) % 360) - 180; return g;
  };
  const padAim = shotAt(6), mouseAim = shotAt(6, { pad: false }), mouseNear = shotAt(2, { pad: false }), hip = shotAt(6, { aimOn: false }), botS = shotAt(6, { bot: true }), far = shotAt(20);
  ok(Math.abs(padAim - 6) < 1.5, `pad, aiming, foe 6 deg off: the shot goes at him (${padAim.toFixed(1)} deg)`);
  ok(Math.abs(mouseAim) < .5 && Math.abs(mouseNear - 2) < 1.2, `mouse, aiming: 6 deg off is a miss (${mouseAim.toFixed(1)}), 2 deg off is pulled on (${mouseNear.toFixed(1)})`);
  ok(Math.abs(hip) < .5, `pad from the hip: 6 deg off is not pulled (${hip.toFixed(1)} deg)`);
  ok(Math.abs(botS) < .5 || !Number.isFinite(botS), `a bot gets no assist (${botS})`);
  ok(Math.abs(far) < .5, `20 deg off is outside every cone (${far.toFixed(1)} deg)`);
}
// 2b. the charged shot of an armed person: the weapon's copies (bow 3 / 5 arrows, others 1 / 3), each shot carrying the weapon for the vfx; unarmed or a bot: one
{
  const volley = (el, weapon, hold, bot = false) => {
    const w = world(), a = w.add('a', el, 0, 0, bot); a.weapon = weapon; w.step(.4); a.focus = 100; a.input.yaw = w.sp.yaw || 0;
    const shots = []; const real = w.ctx.spells.cast; w.ctx.spells.cast = (f, slot, o) => { const id = real.call(w.ctx.spells, f, slot, o); if (f === a && slot === 'heavy') { const s = w.ctx.spells.shots.find((q) => q.id === id); shots.push({ pow: o.pow, wp: s && s.wp }); } return id; };
    if (bot) a.input.heavy = true; else a.input.fire = true;
    w.step(hold); a.input.fire = a.input.heavy = false; w.step(.5); return shots;
  };
  const sp3 = volley('fire', 'shakti', 1.4), sp2 = volley('fire', 'shakti', .6), none = volley('fire', null, 1.4), botV = volley('fire', 'shakti', 1.4, true);
  ok(sp3.length === 3 && sp3.every((q) => q.wp === 'shakti') && sp3[0].pow === 3 && sp3.slice(1).every((q) => q.pow === 2), `full charge, spear: 3 thrown spears (${sp3.map((q) => q.wp + '/' + q.pow).join(' ')})`);
  ok(sp2.length === 1, `half charge, spear: 1 (${sp2.length})`);

  ok(none.length === 1 && !none[0].wp && botV.length === 1, `no weapon: one shot, no weapon in it (${none.length}); a bot's heavy: one (${botV.length})`);
}
// 2c. the bow drawn by hand: the draw sets the arrow's power, past full draw the fire arrow and then three, focus drains while it is held
{
  const draw = (hold) => {
    const w = world(), a = w.add('a', 'fire', 0, 0); a.weapon = 'dhanush'; w.step(.4); a.focus = 100; a.input.yaw = w.sp.yaw || 0;
    const out = { shots: [], acts: new Set() }; const real = w.ctx.spells.cast;
    w.ctx.spells.cast = (f, slot, o) => { const id = real.call(w.ctx.spells, f, slot, o); if (f === a) { const s = w.ctx.spells.shots.find((q) => q.id === id); out.shots.push({ slot, pow: o.pow, dr: o.dr, wp: s && s.wp, v: s ? Math.hypot(s.vx, s.vy, s.vz) : 0, dmg: s && s.dmg }); } return id; };
    a.input.fire = true; for (let t = 0; t < hold; t += DT) { w.step(DT); out.acts.add(a.act); } out.focus = a.focus; a.input.fire = false; w.step(.5); return out;
  };
  const tap = draw(.08), half = draw(.4), full = draw(.75), fire1 = draw(1.25), fire3 = draw(1.6);
  ok(tap.acts.has('w_bowdraw') && full.acts.has('w_bowdraw'), 'R2 held with a bow: he draws (act w_bowdraw)');
  ok(tap.shots.length === 1 && tap.shots[0].slot === 'primary' && tap.shots[0].dr < .1 && full.shots.length === 1 && full.shots[0].dr === 1, `a tap looses an undrawn arrow (draw ${tap.shots[0] && tap.shots[0].dr}), a full draw a drawn one (${full.shots[0] && full.shots[0].dr})`);
  ok(full.shots[0].v > half.shots[0].v * 1.15 && half.shots[0].v > tap.shots[0].v * 1.15 && full.shots[0].dmg > tap.shots[0].dmg * 3, `the harder the draw, the faster and harder the arrow (speed ${tap.shots[0].v.toFixed(0)} / ${half.shots[0].v.toFixed(0)} / ${full.shots[0].v.toFixed(0)} m/s, dmg ${tap.shots[0].dmg} -> ${full.shots[0].dmg})`);
  ok(fire1.shots.length === 1 && fire1.shots[0].slot === 'heavy' && fire1.shots[0].wp === 'dhanush', `held past full draw: the fire arrow (${fire1.shots.map((q) => q.slot + '/' + q.pow).join(' ')})`);
  ok(fire3.shots.length === 3 && fire3.shots.every((q) => q.slot === 'heavy' && q.wp === 'dhanush') && fire3.shots[0].pow === 3, `a full load: three fire arrows (${fire3.shots.map((q) => q.slot + '/' + q.pow).join(' ')})`);
  ok(fire3.focus < 100 - 4 && tap.focus === 100, `holding the full draw drains focus (${tap.focus} -> ${fire3.focus.toFixed(1)} before the shot)`);
}
// 3. every weapon rests on his right side (fighter frame +x is his left): a long shaft never crosses his face
for (const [id, w] of Object.entries(WEAPONS)) ok(w.carry[0] <= 0 && w.carry[1] > 0, `${id} rests at his right side, pointing up (${w.carry.join(', ')})`);
console.log(`all control checks passed (${n})`);
