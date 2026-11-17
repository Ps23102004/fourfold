// Do plain bots finish a free-for-all inside the real round limit (154 s)? Run: node tools/crowd/ffa.mjs [matches]
import './../stubs.mjs';
import { runMatch } from '../sim.mjs';
const N = Number(process.argv[2]) || 24, ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
let s = 99; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
let ended = 0, tSum = 0; const times = [];
for (let k = 0; k < N; k++) {
  const n = k % 2 ? 5 : 3, els = Array.from({ length: n }, () => ELS[Math.floor(rnd() * 6)]);
  const r = runMatch({ seed: 800 + k, arena: ['mandir', 'swarga', 'naraka', 'kailash', 'samudra'][k % 5], els, skills: els.map(() => 2), lotus: true, maxSeconds: 160 });
  if (r.ended) ended++; times.push(Math.round(r.time));
}
console.log(`free-for-all, plain bots, 160 s limit: ${ended} of ${N} finished; times ${times.join(' ')}`);
