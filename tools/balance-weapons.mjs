// tools/balance-weapons.mjs: mirror duels of one deva with each pair of its weapons (and with no weapon), Hard bots, both sides, a few seeds.
// docs/ROUND8-WEAPONS.md section 6: target each weapon's win rate 35..65%. node tools/balance-weapons.mjs [el ...] [--seeds=N] [--skill=N]
import { prepareArena, runMatch } from './sim.mjs';
import { kitOf } from '../public/js/weapons.js';
const args = process.argv.slice(2), seedsN = +(args.find((a) => a.startsWith('--seeds=')) || '--seeds=3').split('=')[1], skill = +(args.find((a) => a.startsWith('--skill=')) || '--skill=2').split('=')[1];
const els = args.filter((a) => !a.startsWith('--')); if (!els.length) els.push('fire', 'water', 'earth', 'wind', 'storm', 'shade');
const arenas = ['mandir', 'swarga', 'kailash'];
let worst = 100, best = 0;
for (const el of els) {
  const ws = [...kitOf(el), null], wins = new Map(ws.map((w) => [w, 0])), games = new Map(ws.map((w) => [w, 0])), t0 = Date.now();
  for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
    for (let s = 1; s <= seedsN; s++) for (const side of [0, 1]) {
      const arena = arenas[(s + side) % arenas.length]; prepareArena(arena);
      const pair = side ? [ws[j], ws[i]] : [ws[i], ws[j]];
      const r = runMatch({ arena, els: [el, el], skills: [skill, skill], weapons: pair, seed: 100 * s + 7 * i + j, mode: 'duel' });
      games.set(ws[i], games.get(ws[i]) + 1); games.set(ws[j], games.get(ws[j]) + 1);
      if (r.winnerIndex >= 0) { const w = pair[r.winnerIndex]; wins.set(w, wins.get(w) + 1); }      // a draw (no winner at the time limit) counts for nobody
    }
  }
  const row = ws.map((w) => { const rate = wins.get(w) / games.get(w) * 100; if (w) { worst = Math.min(worst, rate); best = Math.max(best, rate); } return `${w || 'none'} ${rate.toFixed(0)}% (${wins.get(w)}/${games.get(w)})`; });
  console.log(`${el.padEnd(6)} ${row.join('   ')}   [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
}
console.log(`weapon win rates (not counting 'none'): lowest ${worst.toFixed(0)}%, highest ${best.toFixed(0)}%`);
