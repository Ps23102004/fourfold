// Finds a Mandir match where a bot pushes pillar #6 and prints that bot's first seconds. Run: node tools/crowd/trace-pillar.mjs
import './../stubs.mjs';
import { runMatch } from '../sim.mjs';
import { createBot } from '../../public/js/bot.js';
const ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
let s = 4242; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
for (let k = 0; k < 40; k++) {
  const els = [0, 1, 2].map(() => ELS[Math.floor(rnd() * 6)]), seed = 5000 + k * 13, rows = [];
  const make = (ctx, f, skill) => { const b = createBot(ctx, f, skill); let t = 0, nextRow = 0; return { update(dt) { b.update(dt); t += dt; if (t >= nextRow && t < 9) { nextRow += .5; const o = ctx.fighters.find((q) => q !== f && q.alive); rows.push(`${f.id} t=${t.toFixed(1)} pos=(${f.b.x.toFixed(1)},${f.b.z.toFixed(1)}) v=(${f.b.vx.toFixed(1)},${f.b.vz.toFixed(1)}) in.move=${!!f.input.move} m=(${(f.input.mx || 0).toFixed(1)},${(f.input.mz || 0).toFixed(1)}) yaw=${(f.input.yaw || 0).toFixed(2)} act=${f.act} foe=(${o ? o.b.x.toFixed(1) + ',' + o.b.z.toFixed(1) : '-'})`); } } }; };
  const r = runMatch({ seed, arena: 'mandir', els, skills: [2, 2, 2], weapons: [null, null, null], lotus: true, maxSeconds: 20, createBot: make });
  const hit = r.wallPushLog.find((w) => w.time < 9 && w.nearest && w.nearest.prop && w.nearest.prop.id === 6);
  if (hit) { console.log(`match k=${k} seed ${seed} ${els.join('/')}: push at t=${hit.time.toFixed(1)} by ${hit.id}`); console.log(rows.filter((r) => r.startsWith(hit.id + ' ')).join('\n')); break; }
}
