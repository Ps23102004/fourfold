// tools/mash.mjs: what comes out when a person mashes Strike (and Kick) at a foe that stands still, by distance. A measurement and a
// test (docs/ROUND8-WEAPONS.md section 0 and 7): a press with a foe in assist range must be a blow, not a bolt, so mashing gives strings.
import './stubs.mjs';
import { prepareArena } from './sim.mjs';
import { createSpells } from '../public/js/spells.js';
import { createMatch } from '../public/js/match.js';
import { newFighter, attachController } from '../public/js/player.js';
import { MELEE } from '../public/js/elements.js';

const DT = 1 / 60, noop = () => {};
export function mash({ el = 'fire', dist = 2.5, hz = 8, secs = 4, weapon = null, press = 'primary', yawOff = 0, dummyEl = 'earth', script = null, noFoe = false } = {}) {
  const arena = prepareArena('mandir'), scene = {}, fighters = [];
  let time = 0;
  const net = { id: 'host', isHost: () => true, count: () => 2, now: () => time, ev: noop, setRoom: noop };
  const ctx = { scene, cam: null, net, arena, fx: { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop }, sfx: { play: noop },
    hud: { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop }, now: () => time, fighters, me: null, frozen: false, spells: null, match: null, setBots: noop,
    freeze(on) { ctx.frozen = !!on; }, respawn: noop, onKO: noop, onThaw: noop, hitStop: noop };
  ctx.spells = createSpells(ctx); ctx.match = createMatch(ctx); ctx.spells.clear();
  const a = newFighter({ id: 'a', num: 1, name: 'a', el }), d = newFighter({ id: 'd', num: 2, name: 'd', el: dummyEl });
  if (weapon !== null) a.weapon = weapon;
  fighters.push(a, d); attachController(ctx, a); attachController(ctx, d);
  ctx.match.state.mode = 'duel'; ctx.match.state.phase = 'fight'; a.team = 1; d.team = 2;
  const sp = arena.spawns[0], gy = arena.groundAt(sp.x, sp.z, sp.y + 3);
  a.b.x = sp.x; a.b.z = sp.z; a.b.y = gy; a.yaw = 0; d.b.x = sp.x; d.b.z = sp.z + (noFoe ? 40 : dist); d.b.y = gy; d.yaw = Math.PI;
  let dealt = 0, lastHp = 100;
  let focus0 = 100; const counts = {}, seq = [], times = [], acts = []; let blows = 0, shots = 0, maxCn = 0, fin = 0, maxHp = d.hp;
  const period = 1 / hz;
  for (let f = -60; f < secs * 60; f++) {      // one second to land first
    time += DT;
    const ph = (time % period) / period;
    a.input.yaw = Math.sin(yawOff) ; a.input.yaw = yawOff; a.input.pitch = 0;
    if (script) { const tt = f / 60; a.input.primary = a.input.kick = a.input.heavy = false; for (const [btn, t0] of script) if (tt >= t0 && tt < t0 + .05) a.input[btn] = true; }
    else a.input[press] = f >= 0 && ph < .5;
    dealt += Math.max(0, lastHp - d.hp); d.hp = Math.max(60, d.hp); lastHp = d.hp; d.focus = 100; if (!script) a.focus = Math.max(a.focus, 50);
    a.update(DT); d.update(DT); ctx.spells.update(DT); arena.update && arena.update(DT, time, fighters);
    for (const e of ctx.spells.events) if (e.type === 'cast' && e.id && (e.kind === 'melee' || e.what === 'primary') && e.id !== undefined) {
      if (e.kind === 'melee' && (e.el === el)) { blows++; const k = (e.pow | 0) - 1; counts[MELEE[k].name] = (counts[MELEE[k].name] || 0) + 1; seq.push(MELEE[k].act); acts.push(a.act); times.push(+(time - 1).toFixed(3)); if (MELEE[k].finisher) fin++; }
      else if (e.what === 'primary') shots++;
    }
    maxCn = Math.max(maxCn, a.comboN);
    ctx.spells.events.length = 0;
  }
  return { times, focus: a.focus, dealt, dist, hz, blows, shots, finishers: fin, maxCn, counts, seq: seq.slice(0, 14).join(' '), acts };
}
if (process.argv[1] && /[\\/]mash\.mjs$/.test(process.argv[1])) {
  const el = process.argv[2] || 'fire';
  for (const dist of [1.4, 2.0, 2.4, 3.0, 3.6, 4.5]) { const r = mash({ el, dist }); console.log(`${el} d=${dist}  blows ${String(r.blows).padStart(2)}  bolts ${String(r.shots).padStart(2)}  finishers ${r.finishers}  max counter ${r.maxCn}  ${r.seq}`); }
}
