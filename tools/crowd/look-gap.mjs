// Screenshots of suspected gaps. Run: node tools/crowd/look-gap.mjs <arena> <outdir> <x> <z> <yawDeg>
import { run } from '../shot.mjs';
const [arena, out, x, z, yawDeg] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5], +process.argv[6]];
process.env.SHOTS = out || '/tmp/ff-gap';
await run(async ({ page, shot, step }) => {
  await page.evaluate(([x, z, yaw]) => { const ff = window.ff, f = ff.me; f.respawn(ff.arena.spawns[0]); f.b.x = x; f.b.z = z; f.b.y = ff.arena.groundAt(x, z, 80); f.yaw = yaw * Math.PI / 180; for (const b of ff.bots) b.brain.update = () => {}; ff.freeze(true); }, [x, z, yawDeg]);
  await step(.5);
  for (const [name, a, dist, h] of [['near', 0, 3.2, 1.7], ['high', 0.0, 9, 6]]) {
    await page.evaluate(([a, dist, h]) => window.ff.camFree({ a, x: -dist, y: h, at: 1.0, fov: 55 }), [a, dist, h]); await step(.1); await shot(`${arena}-${x}-${z}-${name}`);
  }
}, { hash: `dev&auto=fire&bots=fill2&skill=1&q=medium&arena=${arena}` });
