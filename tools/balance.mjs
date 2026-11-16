// Element balance by bot duels: node tools/balance.mjs [gamesPerPairing=24] [skill=1] [arena=mandir] [vsSkill]
// Skills 0..3 (3 = Master). With vsSkill the row deva plays at `skill` and the column deva at `vsSkill` (mirrors included,
// sides alternate), so the matrix and the overall column are the row skill's win rates against the other skill.
// Prints each element's win rate against each other (row vs column) and its overall rate. Uses the real game code.
import './stubs.mjs';
import { runMatch } from './sim.mjs';
import { ELEMENTS } from '../public/js/elements.js';
const N = +(process.argv[2] || 24), skill = +(process.argv[3] ?? 1), arena = process.argv[4] || 'mandir';
const vsArg = process.argv[5], vs = vsArg === undefined ? skill : +vsArg, versus = vs !== skill;
const wins = ELEMENTS.map(() => new Uint16Array(ELEMENTS.length)), games = ELEMENTS.map(() => new Uint16Array(ELEMENTS.length));
const damage = ELEMENTS.map(() => Object.create(null)); let draws = 0, secs = 0, n = 0;
const addDamage = (r, bot, el) => {
  const prefix = `dmg.bot${bot}.`;
  for (const key in r.counts) if (key.startsWith(prefix)) {
    const kind = key.slice(prefix.length); damage[el][kind] = (damage[el][kind] || 0) + r.counts[key];
  }
  const comboPrefix = `comboDmg.bot${bot}.`; let combo = 0;
  for (const key in r.counts) if (key.startsWith(comboPrefix)) {
    const kind = `combo.${key.slice(comboPrefix.length)}`, dealt = r.counts[key];
    damage[el][kind] = (damage[el][kind] || 0) + dealt; combo += dealt;
  }
  if (combo) damage[el].melee = Math.max(0, (damage[el].melee || 0) - combo);      // combo enders are named separately, not counted twice
};
if (versus) for (let a = 0; a < ELEMENTS.length; a++) for (let b = 0; b < ELEMENTS.length; b++) for (let k = 0; k < N; k++) {
  const swap = k & 1, els = swap ? [ELEMENTS[b], ELEMENTS[a]] : [ELEMENTS[a], ELEMENTS[b]], skills = swap ? [vs, skill] : [skill, vs];
  const r = runMatch({ seed: 9001 + a * 977 + b * 131 + k * 53, els, skills, mode: 'duel', arena });
  games[a][b]++; n++; secs += r.time || 0;
  addDamage(r, swap, a);
  if (r.winnerIndex === swap) wins[a][b]++; else if (r.winnerIndex < 0) draws++;
}
else for (let a = 0; a < ELEMENTS.length; a++) for (let b = a + 1; b < ELEMENTS.length; b++) for (let k = 0; k < N; k++) {
  const swap = k & 1, els = swap ? [ELEMENTS[b], ELEMENTS[a]] : [ELEMENTS[a], ELEMENTS[b]];
  const r = runMatch({ seed: 9001 + a * 977 + b * 131 + k * 53, els, skills: [skill, skill], mode: 'duel', arena });
  games[a][b]++; games[b][a]++; n++; secs += r.time || 0;
  addDamage(r, 0, ELEMENTS.indexOf(els[0])); addDamage(r, 1, ELEMENTS.indexOf(els[1]));
  const w = r.winnerIndex >= 0 ? ELEMENTS.indexOf(els[r.winnerIndex]) : -1;
  if (w === a) wins[a][b]++; else if (w === b) wins[b][a]++; else draws++;
}
const pct = (x, y) => (y ? Math.round(x / y * 100) : 0);
console.log(`${N} duels per pairing, skill ${skill}${versus ? ` (rows) vs skill ${vs} (columns)` : ''}, arena ${arena}; draws ${draws}; average match ${(secs / n).toFixed(0)} s`);
console.log('         ' + ELEMENTS.map((e) => e.padStart(6)).join('') + '   overall');
ELEMENTS.forEach((e, i) => { let w = 0, g = 0; const row = ELEMENTS.map((_, j) => { if (i === j && !versus) return '     -'; w += wins[i][j]; g += games[i][j]; return String(pct(wins[i][j], games[i][j])).padStart(5) + '%'; }).join(''); console.log(e.padEnd(9) + row + String(pct(w, g)).padStart(8) + '%'); });
console.log('\ndamage share by dealt-damage kind');
ELEMENTS.forEach((e, i) => {
  let total = 0; for (const kind in damage[i]) total += damage[i][kind];
  const parts = Object.keys(damage[i]).sort((a, b) => damage[i][b] - damage[i][a]).map((kind) => `${kind}=${(damage[i][kind] / Math.max(1, total) * 100).toFixed(1)}%`);
  console.log(`${e.padEnd(9)} ${parts.join(' ') || 'none'}`);
});
