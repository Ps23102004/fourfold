// Physics check of every void candidate: place a fighter on the cell and see whether it falls out of the court. Run: node tools/crowd/holes2.mjs
import './../stubs.mjs';
import { prepareArena } from '../sim.mjs';
import { createSpells } from '../../public/js/spells.js';
import { createMatch } from '../../public/js/match.js';
import { newFighter, attachController } from '../../public/js/player.js';
const noop = () => {};
for (const id of ['mandir', 'swarga', 'naraka', 'kailash', 'samudra']) {
  const arena = prepareArena(id), B = arena.bounds, C = arena.colliders; let time = 0;
  const net = { id: 'host', isHost: () => true, count: () => 2, now: () => time, ev: noop, setRoom: noop };
  const ctx = { scene: {}, cam: null, net, arena, fx: { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop }, sfx: { play: noop }, hud: { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop }, now: () => time, fighters: [], me: null, frozen: false, spells: null, match: null, setBots: noop, freeze() {}, respawn: noop, onKO: noop, onThaw: noop, hitStop: noop };
  ctx.spells = createSpells(ctx); ctx.match = createMatch(ctx); ctx.spells.clear(); ctx.match.state.mode = 'duel'; ctx.match.state.phase = 'fight';
  let f = null;
  const g = (x, z) => arena.groundAt(x, z, 80), ok = (v) => Number.isFinite(v) && v > arena.killY + 1;
  const cells = [];
  for (let x = B.x0 + .5; x < B.x1; x += 1) for (let z = B.z0 + .5; z < B.z1; z += 1) {
    if (ok(g(x, z))) continue;
    let inside = false, near = false;
    for (const c of C) { if (c.y1 - (c.y0 ?? 0) <= 1) continue; if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) { inside = true; break; } if (x > c.x0 - 1.2 && x < c.x1 + 1.2 && z > c.z0 - 1.2 && z < c.z1 + 1.2) near = true; }
    if (inside || !near) continue;
    const nb = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dz]) => g(x + dx, z + dz)).filter(ok); if (nb.length < 3) continue;
    cells.push([x, z, Math.max(...nb), Math.min(...nb)]);
  }
  const fell = [];
  const patches = [];
  for (const [x, z, y0, yMin] of cells) {
    ctx.fighters.length = 0; f = newFighter({ id: 'a', num: 1, name: 'a', el: 'fire', bot: false }); ctx.fighters.push(f); attachController(ctx, f); f.team = 1; f.b.x = x; f.b.z = z; f.b.y = y0;
    for (let i = 0; i < 90; i++) { time += 1 / 60; f.update(1 / 60); ctx.spells.update(1 / 60); ctx.spells.events.length = 0; }
    if (f.b.y < y0 - 3) { fell.push([x, z]); patches.push([+(x - .6).toFixed(2), +(x + .6).toFixed(2), +(z - .6).toFixed(2), +(z + .6).toFixed(2), +yMin.toFixed(2)]); }
  }
  const cl = new Map(); for (const [x, z] of fell) { const k = `${Math.round(x / 4) * 4},${Math.round(z / 4) * 4}`; cl.set(k, (cl.get(k) || 0) + 1); }
  if (process.argv[2] === 'json' && id !== 'kailash') console.log('PATCH ' + id + ' ' + JSON.stringify(patches));
  console.log(`${id}: ${cells.length} void candidates, ${fell.length} really fall; clusters ${[...cl].map(([k, v]) => k + ':' + v).join(' ')}`);
}
