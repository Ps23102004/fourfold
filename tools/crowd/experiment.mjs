// Controlled check: the same seeds on every arena, with and without erratic-input players, to tell an arena or bot bug from a persona effect.
import fs from 'node:fs';
import os from 'node:os';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ARENAS = ['mandir', 'swarga', 'naraka', 'kailash', 'samudra'], ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
const PER = Number(process.argv[2]) || 40, W = Math.max(1, os.cpus().length - 2);
let s = 4242; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const matches = []; let id = 0;
for (const chaos of [0, 0.8]) for (const arena of ARENAS) for (let k = 0; k < PER; k++) {
  const els = [0, 1, 2].map(() => ELS[Math.floor(rnd() * 6)]);
  matches.push({ id: id++, seed: 5000 + k * 13, arena, els, skills: [2, 2, 2], weapons: [null, null, null], personas: els.map((_, i) => ({ id: i, chaos })), cond: chaos });
}
const chunks = Array.from({ length: W }, () => []); matches.forEach((m, i) => chunks[i % W].push(m));
const results = []; let fin = 0;
await new Promise((resolve) => { for (const c of chunks) { const w = fork(fileURLToPath(new URL('./worker.mjs', import.meta.url))); w.on('message', (m) => { if (m.done) { results.push(...m.done); w.kill(); if (++fin === W) resolve(); } }); w.send({ matches: c, maxSeconds: 60 }); } });
const byId = new Map(matches.map((m) => [m.id, m]));
const table = {};
for (const r of results) { const m = byId.get(r.id), key = `${m.arena} chaos=${m.cond}`; const t = (table[key] ||= { matches: 0, crashed: 0, stuckSec: 0, wallPushSec: 0, selfRingouts: 0, living: 0, idleMax: 0 }); t.matches++; if (!r.ok) { t.crashed++; continue; } t.stuckSec += r.stuckSeconds; t.wallPushSec += r.wallPushSeconds; t.selfRingouts += r.selfRingouts; t.living += r.livingBotSeconds; t.idleMax = Math.max(t.idleMax, r.idleMax); }
for (const [k, t] of Object.entries(table)) console.log(k.padEnd(20), `matches ${t.matches} crashed ${t.crashed} stuck/1000s ${(t.stuckSec / t.living * 1000).toFixed(2)} wallPush/1000s ${(t.wallPushSec / t.living * 1000).toFixed(1)} selfRingouts/match ${(t.selfRingouts / t.matches).toFixed(2)} idleMax ${t.idleMax.toFixed(2)}`);
fs.writeFileSync('crowd-out/experiment.json', JSON.stringify({ table, results }, null, 1));
