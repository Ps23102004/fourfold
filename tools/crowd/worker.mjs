// One crowd worker: plays the matches it is given in the headless FOURFOLD sim and reports one record per match.
// Persona skill picks the bot level; persona chaos adds human-style erratic input (random buttons, walking, spinning) on top of the bot.
import '../stubs.mjs';
import { runMatch } from '../sim.mjs';
import { createBot } from '../../public/js/bot.js';
const BUTTONS = ['jump', 'dash', 'primary', 'kick', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4', 'grab', 'guard', 'rage'];
const FIELDS = ['light', 'strong', 'fire', 'aim'];      // the buttons a person's device sets (the bot never does)

function makeCreateBot(personas, seed) {
  let s = (seed ^ 0x9e3779b9) >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  return (ctx, f, skill) => {
    const idx = Number(String(f.id).replace('bot', '')), p = personas[idx] || { chaos: 0 };
    const brain = createBot(ctx, f, skill);
    let burst = 0, held = [], mx = 0, mz = 0, yaw = 0;
    return {
      update(dt) {
        brain.update(dt);
        if (!(p.chaos > 0)) return;
        const inp = f.input;
        if (burst <= 0 && rnd() < p.chaos * 0.9 * dt) {      // start an erratic burst of about half a second
          burst = .25 + rnd() * .6; held = [];
          for (const b of BUTTONS) if (rnd() < .22) held.push(b);
          for (const b of FIELDS) if (rnd() < .12) held.push(b);
          mx = rnd() < .6 ? Math.round(rnd() * 2 - 1) : 0; mz = rnd() < .6 ? Math.round(rnd() * 2 - 1) : 0; yaw = rnd() * 6.2832;
        }
        if (burst > 0) {
          burst -= dt;
          for (const b of held) inp[b] = true;
          if (mx || mz) { inp.mx = mx; inp.mz = mz; }
          inp.yaw = yaw;
          if (burst <= 0) for (const b of held) inp[b] = false;
        }
      },
    };
  };
}

process.on('message', (job) => {
  const out = [];
  for (const m of job.matches) {
    const personas = m.personas;
    const rec = { id: m.id, seed: m.seed, arena: m.arena, els: m.els, skills: m.skills, weapons: m.weapons, chaos: personas.map((p) => p.chaos), personaIds: personas.map((p) => p.id) };
    try {
      const r = runMatch({ seed: m.seed, arena: m.arena, els: m.els, skills: m.skills, weapons: m.weapons, lotus: true, maxSeconds: job.maxSeconds, createBot: makeCreateBot(personas, m.seed) });
      Object.assign(rec, { ok: true, mode: r.mode, time: r.time, phase: r.phase, ended: r.ended, koCount: r.koCount, selfRingouts: r.selfRingouts, friendlyDamage: r.friendlyDamage, stuckSeconds: r.stuckSeconds, livingBotSeconds: r.livingBotSeconds, wallPushSeconds: r.wallPushSeconds, idleMax: r.idleMax, lotusTakes: r.lotusTakes, msPerFrame: r.msPerFrame, winnerIndex: r.winnerIndex, propsBroken: r.counts['props.broken'], reactions: Object.keys(r.counts).filter((k) => k.startsWith('reaction.')).length });
    } catch (e) {
      Object.assign(rec, { ok: false, error: String(e && e.message || e).slice(0, 300), stack: String(e && e.stack || '').split('\n').slice(0, 4).join(' | ').slice(0, 400) });
    }
    out.push(rec);
    process.send({ progress: 1 });
  }
  process.send({ done: out });
});
