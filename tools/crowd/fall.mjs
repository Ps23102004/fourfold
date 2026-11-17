// Does a fighter placed in a suspected void strip fall? Run: node tools/crowd/fall.mjs <arena> <x> <z>
import './../stubs.mjs';
import { prepareArena } from '../sim.mjs';
import { createSpells } from '../../public/js/spells.js';
import { createMatch } from '../../public/js/match.js';
import { newFighter, attachController } from '../../public/js/player.js';
const [id, X, Z] = [process.argv[2], +process.argv[3], +process.argv[4]];
const arena = prepareArena(id), noop = () => {}; let time = 0;
const net = { id: 'host', isHost: () => true, count: () => 2, now: () => time, ev: noop, setRoom: noop };
const ctx = { scene: {}, cam: null, net, arena, fx: { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0, update: noop }, sfx: { play: noop }, hud: { card: noop, toast: noop, feed: noop, hitMarker: noop, hurtFrom: noop, pop: noop, update: noop }, now: () => time, fighters: [], me: null, frozen: false, spells: null, match: null, setBots: noop, freeze() {}, respawn: noop, onKO: noop, onThaw: noop, hitStop: noop };
ctx.spells = createSpells(ctx); ctx.match = createMatch(ctx); ctx.spells.clear(); ctx.match.state.mode = 'duel'; ctx.match.state.phase = 'fight';
const f = newFighter({ id: 'a', num: 1, name: 'a', el: 'fire', bot: false }); ctx.fighters.push(f); attachController(ctx, f);
const gy = arena.groundAt(X - 3, Z, 80); f.b.x = X; f.b.z = Z; f.b.y = Number.isFinite(gy) ? gy : 0; f.team = 1;
const log = [];
for (let i = 0; i < 180; i++) { time += 1 / 60; f.update(1 / 60); ctx.spells.update(1 / 60); ctx.spells.events.length = 0; if (i % 30 === 0) log.push(`${(i / 60).toFixed(1)}s y=${f.b.y.toFixed(2)} onGround=${f.b.onGround} hp=${Math.round(f.hp)}`); }
console.log(`${id} (${X}, ${Z}) groundAt=${arena.groundAt(X, Z, 80)}: ${log.join(' | ')}`);
