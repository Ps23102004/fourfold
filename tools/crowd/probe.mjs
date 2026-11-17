// Re-plays chosen crowd matches and logs where and why a fighter stands still or pushes a wall. Run: node tools/crowd/probe.mjs <id,id,...> [chaos 0|1]
import './../stubs.mjs';
import fs from 'node:fs';
import { runMatch } from '../sim.mjs';
import { createBot } from '../../public/js/bot.js';
const ids = (process.argv[2] || '').split(',').map(Number), useChaos = process.argv[3] !== '0';
const { results } = JSON.parse(fs.readFileSync('crowd-out/results.json', 'utf8'));
for (const id of ids) {
  const m = results.find((r) => r.id === id); if (!m) continue;
  const log = [];
  const make = (ctx, f, skill) => {
    const b = createBot(ctx, f, skill), idx = Number(f.id.replace('bot', '')); let t = 0, still = 0, last = null, reported = false;
    return { update(dt) { b.update(dt); t += dt; if (Math.floor(t) !== Math.floor(t - dt)) {
      const p = [f.b.x, f.b.y, f.b.z]; const st = f.status;
      if (last && f.alive && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < .3 && st.held <= 0 && st.frozen <= 0 && st.stun <= 0 && st.down <= 0 && st.root <= 0) still++; else { still = 0; reported = false; }
      if (still >= 3 && !reported) { reported = true; log.push({ who: f.id, el: f.el, t: +t.toFixed(1), pos: p.map((v) => +v.toFixed(2)), act: f.act, onGround: f.b.onGround, mx: f.input.mx, mz: f.input.mz, yaw: +(f.input.yaw || 0).toFixed(2), hp: Math.round(f.hp) }); }
      last = p; } } };
  };
  const r = runMatch({ seed: m.seed, arena: m.arena, els: m.els, skills: m.skills, weapons: m.weapons, lotus: true, maxSeconds: 90, createBot: make });
  console.log(`match ${id} ${m.arena} ${m.els.join('/')} stuckSeconds=${r.stuckSeconds} wallPush=${r.wallPushSeconds.toFixed(1)}`);
  for (const l of log) console.log('  still', JSON.stringify(l));
  for (const w of r.wallPushLog) console.log('  wallpush', JSON.stringify({ id: w.id, t: +w.time.toFixed(1), x: +w.x.toFixed(2), y: +w.y.toFixed(2), z: +w.z.toFixed(2), nearest: w.nearest }));
}
