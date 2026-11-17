// Enclosed holes in the walkable floor: flood-fill the void cells (0.25 m) and report the components that do not connect to the outside of the court.
import './../stubs.mjs';
import { prepareArena } from '../sim.mjs';
const S = .25;
for (const id of ['mandir', 'swarga', 'naraka', 'kailash', 'samudra']) {
  const a = prepareArena(id), B = a.bounds, ok = (v) => Number.isFinite(v) && v > a.killY + 1;
  const nx = Math.ceil((B.x1 - B.x0) / S), nz = Math.ceil((B.z1 - B.z0) / S), v = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = ok(a.groundAt(B.x0 + (i + .5) * S, B.z0 + (j + .5) * S, 80)) ? 0 : 1;
  const lab = new Int32Array(nx * nz), comps = []; let n = 0;
  for (let s = 0; s < nx * nz; s++) { if (!v[s] || lab[s]) continue; n++; const st = [s]; lab[s] = n; let cnt = 0, edge = false, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    while (st.length) { const c = st.pop(); cnt++; const i = c % nx, j = (c / nx) | 0; if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) edge = true; x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, j); z1 = Math.max(z1, j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const i2 = i + di, j2 = j + dj; if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= nz) continue; const c2 = j2 * nx + i2; if (v[c2] && !lab[c2]) { lab[c2] = n; st.push(c2); } } }
    comps.push({ area: cnt * S * S, edge, bb: [B.x0 + x0 * S, B.x0 + (x1 + 1) * S, B.z0 + z0 * S, B.z0 + (z1 + 1) * S].map((q) => +q.toFixed(1)) }); }
  const holes = comps.filter((c) => !c.edge && c.area >= .05).sort((p, q) => q.area - p.area);
  console.log(`${id}: ${holes.length} enclosed holes; ${holes.slice(0, 14).map((c) => `${c.area.toFixed(1)}m2 x${c.bb[0]}..${c.bb[1]} z${c.bb[2]}..${c.bb[3]}`).join(' | ')}`);
}
