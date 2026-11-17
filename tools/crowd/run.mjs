// Crowd orchestrator: turns the 1000 personas into matches of 1 to 6 fighters and plays them across worker processes.
// Run: node tools/crowd/run.mjs [maxSeconds] [workers]
import fs from 'node:fs';
import os from 'node:os';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const { personas } = JSON.parse(fs.readFileSync('crowd-out/personas.json', 'utf8'));
const maxSeconds = Number(process.argv[2]) || 90, W = Number(process.argv[3]) || Math.max(1, os.cpus().length - 2);
let s = 777; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const order = personas.map((p, i) => [rnd(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const matches = []; let at = 0, id = 0;
const SIZES = [1, 2, 2, 2, 3, 3, 4, 4, 5, 6, 6];      // a spread over solo, duel, free-for-all and team sizes
while (at < order.length) {
  const n = Math.min(SIZES[Math.floor(rnd() * SIZES.length)], order.length - at), group = order.slice(at, at + n).map((i) => personas[i]); at += n;
  matches.push({ id: id++, seed: 1000 + id * 7, arena: group[0].arena, els: group.map((p) => p.deva), skills: group.map((p) => p.skill), weapons: group.map((p) => p.weapon), personas: group });
}
console.log(`${personas.length} players in ${matches.length} matches on ${W} workers, ${maxSeconds}s of game time each`);
const chunks = Array.from({ length: W }, () => []); matches.forEach((m, i) => chunks[i % W].push(m));
const results = []; let done = 0, finished = 0; const t0 = Date.now();
await new Promise((resolve) => {
  for (const chunk of chunks) {
    const w = fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), { execArgv: ['--max-old-space-size=2048'] });
    w.on('message', (m) => {
      if (m.progress) { done++; if (done % 20 === 0) console.log(`${done}/${matches.length} matches, ${((Date.now() - t0) / 1000).toFixed(0)} s`); }
      if (m.done) { results.push(...m.done); w.kill(); if (++finished === W) resolve(); }
    });
    w.on('exit', (code) => { if (code && code !== 0 && !chunk.__fin) { chunk.__fin = 1; } });
    w.send({ matches: chunk, maxSeconds });
  }
});
results.sort((a, b) => a.id - b.id);
fs.writeFileSync('crowd-out/results.json', JSON.stringify({ players: personas.length, matches: results.length, maxSeconds, wallSeconds: (Date.now() - t0) / 1000, results }, null, 1));
console.log(`done: ${results.length} matches in ${((Date.now() - t0) / 1000).toFixed(0)} s; crashed ${results.filter((r) => !r.ok).length}`);
