// Where do plain (no erratic input) bots stand still or push a wall on one arena? Run: node tools/crowd/hotspots.mjs <arena> [matches]
import './../stubs.mjs';
import { runMatch } from '../sim.mjs';
import { createBot } from '../../public/js/bot.js';
const arena = process.argv[2] || 'mandir', N = Number(process.argv[3]) || 40;
const ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
let s = 4242; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const cells = new Map(), push = new Map();
for (let k = 0; k < N; k++) {
  const els = [0, 1, 2].map(() => ELS[Math.floor(rnd() * 6)]);
  const make = (ctx, f, skill) => { const b = createBot(ctx, f, skill); let t = 0, still = 0, last = null, rep = false;
    return { update(dt) { b.update(dt); t += dt; if (Math.floor(t) !== Math.floor(t - dt)) { const p = [f.b.x, f.b.y, f.b.z], st = f.status;
      if (last && f.alive && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < .3 && st.held <= 0 && st.frozen <= 0 && st.stun <= 0 && st.down <= 0 && st.root <= 0) still++; else { still = 0; rep = false; }
      if (still >= 3 && !rep) { rep = true; const key = `${Math.round(p[0] / 2) * 2},${Math.round(p[2] / 2) * 2}`; const c = cells.get(key) || { n: 0, els: new Set(), y: p[1], acts: new Set() }; c.n++; c.els.add(f.el); c.acts.add(f.act); cells.set(key, c); }
      last = p; } } }; };
  const r = runMatch({ seed: 5000 + k * 13, arena, els, skills: [2, 2, 2], weapons: [null, null, null], lotus: true, maxSeconds: 60, createBot: make });
  for (const w of r.wallPushLog) { const key = `${Math.round(w.x / 2) * 2},${Math.round(w.z / 2) * 2}`; const c = push.get(key) || { n: 0, nearest: null }; c.n++; c.nearest = w.nearest && w.nearest.prop ? `${w.nearest.prop.kind}#${w.nearest.prop.id}` : (w.nearest ? JSON.stringify(w.nearest.collider).slice(0, 80) : ''); push.set(key, c); }
}
console.log('STANDING STILL >= 3 s (2 m cells):'); for (const [k, c] of [...cells].sort((a, b) => b[1].n - a[1].n).slice(0, 8)) console.log(' ', k, 'y=' + c.y.toFixed(1), 'x' + c.n, [...c.els].join('/'), [...c.acts].join('/'));
console.log('WALL PUSH >= .5 s:'); for (const [k, c] of [...push].sort((a, b) => b[1].n - a[1].n).slice(0, 8)) console.log(' ', k, 'x' + c.n, c.nearest);
