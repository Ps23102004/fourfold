// Scan every arena for ground holes: places inside the bounds where a fighter standing beside a wall (collider) has no ground under the next step.
import './../stubs.mjs';
import { prepareArena } from '../sim.mjs';
const IDS = ['mandir', 'swarga', 'naraka', 'kailash', 'samudra'];
for (const id of IDS) {
  const a = prepareArena(id), B = a.bounds || { x0: -48, x1: 48, z0: -48, z1: 48 }, C = a.colliders || [];
  let holes = [], n = 0;
  const g = (x, z) => a.groundAt(x, z, 80);
  for (let x = B.x0 + .5; x < B.x1; x += 1) for (let z = B.z0 + .5; z < B.z1; z += 1) {
    const h = g(x, z); n++;
    if (Number.isFinite(h) && h > a.killY + 1) continue;
    // a void cell: report it only if it lies OUTSIDE every collider, within 1.2 m of a tall one, and most cells 2 m around it are standable ground (a pit inside the court, not the world outside it)
    let inside = false, near = false;
    for (const c of C) { if (c.y1 - (c.y0 ?? 0) <= 1) continue; if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) { inside = true; break; } if (x > c.x0 - 1.2 && x < c.x1 + 1.2 && z > c.z0 - 1.2 && z < c.z1 + 1.2) near = true; }
    if (inside || !near) continue;
    let ok = 0; for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const q = g(x + dx, z + dz); if (Number.isFinite(q) && q > a.killY + 1) ok++; }
    if (ok >= 3) holes.push([x, z, Number.isFinite(h) ? +h.toFixed(1) : null, !!(a.inWater && a.inWater(x, h > -1e6 ? h : 0, z))]);
  }
  console.log(`${id}: bounds x ${B.x0}..${B.x1} z ${B.z0}..${B.z1}, killY ${a.killY}, ${C.length} colliders, void cells beside a wall: ${holes.length}`);
  // cluster into 4 m cells
  const cl = new Map(); for (const [x, z] of holes) { const k = `${Math.round(x / 4) * 4},${Math.round(z / 4) * 4}`; cl.set(k, (cl.get(k) || 0) + 1); }
  if (process.argv[2]) console.log('  cells', holes.map(([x,z,h,w])=>`(${x},${z},${h}${w?',water':''})`).join(' '));
  console.log('  clusters (4 m cells, count):', [...cl].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}:${v}`).join('  '));
}
