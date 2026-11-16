// Shared spawn-safety check for every arena test: no spawn may face a wall, stand in a prop or on a bad floor.
// checkSpawns(arena, { centre: [x, z] }) -> list of failure strings (empty = all 12 spawns fine).
import { raycast } from '../public/js/physics.js';

const R = 0.6, H = 1.9, EYE = 1.6, LIFT = 0.4;                   // body radius, height, eye height, step lift (as probeOut)
const hits = (cols, x, y, z, r = R, h = H) => cols.find((c) => !c.off && x - r < c.x1 && x + r > c.x0 && y + LIFT < c.y1 && y + h > c.y0 && z - r < c.z1 && z + r > c.z0);

const box = (c) => `[${c.x0.toFixed(1)}..${c.x1.toFixed(1)}, y ${c.y0.toFixed(1)}..${c.y1.toFixed(1)}, ${c.z0.toFixed(1)}..${c.z1.toFixed(1)}]`;

export function checkSpawns(a, opts) { return a.spawns.flatMap((s, i) => checkSpawn(a, i, opts)); }

export function checkSpawn(a, i, { centre = [0, 0] } = {}) {
  const C = a.colliders, bad = [], s = a.spawns[i];
  {
    const f = (m) => `spawn ${i} (${s.x}, ${s.z}, yaw ${s.yaw.toFixed(2)}): ${m}`;
    const ray = (da, max) => { const y = s.yaw + da, h = raycast(C, s.x, s.y + EYE, s.z, Math.sin(y), 0, Math.cos(y), max); return h ? h.dist : Infinity; };
    for (const [da, need] of [[0, 8], [Math.PI / 6, 5], [-Math.PI / 6, 5]]) { const d = ray(da, need); if (d < need) bad.push(f(`ray ${(da * 57.3) | 0} deg blocked at ${d.toFixed(1)} m (need ${need})`)); }
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    for (const d of [0, 3]) { const g = a.groundAt(s.x + fx * d, s.z + fz * d, s.y + 0.6); if (!(Math.abs(g - s.y) <= 0.5)) bad.push(f(`floor ${d} m ahead is ${g}, spawn y ${s.y}`)); }
    if (hits(C, s.x, s.y, s.z)) bad.push(f('body overlaps a collider ' + box(hits(C, s.x, s.y, s.z))));
    const n = a.spawns[(i + 1) % a.spawns.length]; if (Math.hypot(n.x - s.x, n.z - s.z) < 9) bad.push(f(`next spawn only ${Math.hypot(n.x - s.x, n.z - s.z).toFixed(1)} m away`));
    const len = Math.hypot(centre[0] - s.x, centre[1] - s.z), wx = (centre[0] - s.x) / len, wz = (centre[1] - s.z) / len;
    // the walk uses the real player body (r .4, h 1.8, step .42, player.js) and follows the floor up and down
    let y = s.y; for (let d = 0.25; d <= 6; d += 0.25) {
      const px = s.x + wx * d, pz = s.z + wz * d;
      let g = -Infinity; for (const [ox, oz] of [[0, 0], [.4, .4], [-.4, .4], [.4, -.4], [-.4, -.4]]) g = Math.max(g, a.groundAt(px + ox, pz + oz, y + 0.47));   // the box stays on a ledge until its whole footprint is off it
      if (g > -Infinity) y = g;
      const w = hits(C, px, y, pz, 0.4, 1.8); if (w) { bad.push(f(`walk to the centre hits a collider after ${d} m (at y ${y}, ${box(w)})`)); break; } }
  }
  return bad;
}

export function assertSpawns(a, opts) {
  const bad = checkSpawns(a, opts);
  if (bad.length) throw new Error('spawn check failed:\n  ' + bad.join('\n  '));
  console.log(`spawns ok: all ${a.spawns.length} clear (8 m ahead, 5 m at +-30 deg, floor, body, 9 m apart, 6 m walk to the centre)`);
}
