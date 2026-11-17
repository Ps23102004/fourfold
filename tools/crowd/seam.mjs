// Fine scan (0.1 m) around a suspected seam. Run: node tools/crowd/seam.mjs <arena> <x> <z> [r]
import './../stubs.mjs';
import { prepareArena } from '../sim.mjs';
const [id, X, Z, R] = [process.argv[2], +process.argv[3], +process.argv[4], +process.argv[5] || 2.5];
const a = prepareArena(id), ok = (v) => Number.isFinite(v) && v > a.killY + 1;
let xs = [], zs = [];
for (let x = X - R; x <= X + R; x += .1) for (let z = Z - R; z <= Z + R; z += .1) if (!ok(a.groundAt(x, z, 80))) { xs.push(x); zs.push(z); }
if (!xs.length) { console.log('no void'); process.exit(); }
console.log(`${id} void within ${R} m of (${X}, ${Z}): x ${Math.min(...xs).toFixed(1)}..${Math.max(...xs).toFixed(1)}, z ${Math.min(...zs).toFixed(1)}..${Math.max(...zs).toFixed(1)}, ${xs.length} samples (0.01 m2 each) = ${(xs.length * .01).toFixed(2)} m2`);
const x0 = Math.min(...xs) - .6, x1 = Math.max(...xs) + .6, z0 = Math.min(...zs) - .6, z1 = Math.max(...zs) + .6;
for (const c of a.colliders) if (c.x1 > x0 && c.x0 < x1 && c.z1 > z0 && c.z0 < z1) console.log('  collider', JSON.stringify({ x0: +c.x0.toFixed(2), x1: +c.x1.toFixed(2), z0: +c.z0.toFixed(2), z1: +c.z1.toFixed(2), y0: +(c.y0 ?? 0).toFixed(2), y1: +c.y1.toFixed(2) }));
