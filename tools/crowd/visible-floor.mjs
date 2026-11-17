// For each arena's void cells (no collision ground), is there a VISIBLE surface in the scene near floor height? Visible floor with no collision = a real hole.
// Run: node tools/crowd/visible-floor.mjs <arena> "x,z;x,z;..."
import { run } from '../shot.mjs';
const arena = process.argv[2], cells = process.argv[3].split(';').map((s) => s.split(',').map(Number));
process.env.SHOTS = '/tmp/ff-vf';
await run(async ({ page, step }) => {
  await step(.3);
  const out = await page.evaluate((cells) => {
    const ff = window.ff, THREE = ff.THREE, a = ff.arena, rc = new THREE.Raycaster(), res = []; rc.camera = ff.cam;
    ff.scene.updateMatrixWorld(true);
    const ok = (v) => Number.isFinite(v) && v > a.killY + 1;
    for (const [x, z] of cells) {
      const nb = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dz]) => a.groundAt(x + dx, z + dz, 80)).filter(ok), floor = nb.length ? Math.min(...nb) : 0;
      rc.set(new THREE.Vector3(x, floor + 6, z), new THREE.Vector3(0, -1, 0)); rc.far = 60;
      let hits = []; try { hits = rc.intersectObjects(ff.scene.children, true).filter((h) => h.object.visible && h.object.isMesh && !h.object.isSprite && !h.object.isPoints); } catch (e) { hits = []; }
      const first = hits[0];
      res.push({ x, z, floor: +floor.toFixed(2), hitY: first ? +first.point.y.toFixed(2) : null, mat: first ? (first.object.material && (first.object.material.name || first.object.material.type)) + ' ' + (first.object.name || '') : null });
    }
    return res;
  }, cells);
  for (const r of out) console.log(`(${r.x}, ${r.z}) neighbour floor ${r.floor}: first visible surface below at y=${r.hitY} ${r.mat}  -> ${r.hitY !== null && r.hitY > r.floor - 0.6 ? 'VISIBLE FLOOR, no collision (hole)' : 'no visible floor (empty space / water)'}`);
}, { hash: `dev&auto=fire&bots=fill2&skill=1&q=low&arena=${arena}` });
