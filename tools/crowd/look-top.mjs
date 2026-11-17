// Top-down view of a suspected hole. Run: node tools/crowd/look-top.mjs <arena> <outdir> <x> <z>
import { run } from '../shot.mjs';
const [arena, out, x, z] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5]];
process.env.SHOTS = out;
await run(async ({ page, shot, step }) => {
  await page.evaluate(([x, z]) => {
    const ff = window.ff, f = ff.me, a = ff.arena, ok = (v) => Number.isFinite(v) && v > a.killY + 1;
    let best = null;
    for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]]) { const g = a.groundAt(x + dx, z + dz, 80); if (ok(g)) { best = [x + dx, z + dz, g]; break; } }
    f.respawn(a.spawns[0]); f.b.x = best[0]; f.b.z = best[1]; f.b.y = best[2]; f.hp = 100000; f.maxHp = 100000;
    for (const b of ff.bots) { b.brain.update = () => {}; b.f.b.x = 999; }
    ff.freeze(true);
  }, [x, z]);
  await step(.3);
  await page.evaluate(() => window.ff.camFree({ a: 0, x: 0.01, y: 16, at: 0, fov: 60 }));
  await step(.2);
  await shot(`${arena}-top-${x}_${z}`);
}, { hash: `dev&auto=fire&bots=fill2&skill=1&q=medium&arena=${arena}` });
