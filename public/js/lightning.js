// lightning.js – pure-math jagged lightning path computation
let S = 1;
const scratch = new Float32Array(65 * 3); // one-time buffer for chain links

function seedOf(s) {
  return Number.isFinite(s) ? ((Math.floor(s * 9973) ^ 0x9e3779b9) >>> 0) || 1 : 1;
}
function next() {
  S ^= S << 13; S >>>= 0;
  S ^= S >>> 17;
  S ^= S << 5; S >>>= 0;
  return S / 4294967296;
}
export function rng(seed) {
  S = seedOf(seed);
  return next();
}
export function bolt(ax, ay, az, bx, by, bz, seed, out, maxPoints, jag = 0.18, offset = 0) {
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
      !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz)) return 0;
  const cap = Math.floor(Math.min(maxPoints, out.length / 3));
  if (!(cap >= 2)) return 0;      // also refuses a NaN budget (a NaN comparison is always false)
  // largest 2^k+1 <= cap with k<=6
  let count = 2;
  for (let k = 1; k <= 6; k++) {
    const c = (1 << k) + 1;
    if (c <= cap) count = c; else break;
  }
  if (!Number.isFinite(jag) || jag < 0) jag = 0;
  if (jag > 1) jag = 1;
  S = seedOf(seed + offset * 7.31);
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
  out[0] = ax; out[1] = ay; out[2] = az;
  out[(count - 1) * 3] = bx; out[(count - 1) * 3 + 1] = by; out[(count - 1) * 3 + 2] = bz;
  if (L < 1e-6) {
    for (let i = 1; i < count - 1; i++) {
      out[i * 3] = ax; out[i * 3 + 1] = ay; out[i * 3 + 2] = az;
    }
    return count;
  }
  const invL = 1 / L;
  const Dx = dx * invL, Dy = dy * invL, Dz = dz * invL;
  // helper H perpendicular to D
  let Hx = 0, Hy = 1, Hz = 0;
  if (Math.abs(Dy) > 0.9) { Hx = 1; Hy = 0; Hz = 0; }
  // P1 = normalize(cross(D,H))
  let p1x = Dy * Hz - Dz * Hy;
  let p1y = Dz * Hx - Dx * Hz;
  let p1z = Dx * Hy - Dy * Hx;
  const invP1 = 1 / Math.sqrt(p1x * p1x + p1y * p1y + p1z * p1z);
  p1x *= invP1; p1y *= invP1; p1z *= invP1;
  // P2 = cross(D,P1)
  const p2x = Dy * p1z - Dz * p1y;
  const p2y = Dz * p1x - Dx * p1z;
  const p2z = Dx * p1y - Dy * p1x;
  const denom = count - 1;
  for (let step = denom >> 1; step >= 1; step >>= 1) {
    const amp = jag * L * (step / denom);
    for (let m = step; m < denom; m += step * 2) {
      const i0 = (m - step) * 3, i1 = (m + step) * 3, im = m * 3;
      out[im] = (out[i0] + out[i1]) * 0.5;
      out[im + 1] = (out[i0 + 1] + out[i1 + 1]) * 0.5;
      out[im + 2] = (out[i0 + 2] + out[i1 + 2]) * 0.5;
      const o1 = (next() * 2 - 1) * amp;
      const o2 = (next() * 2 - 1) * amp;
      out[im] += o1 * p1x + o2 * p2x;
      out[im + 1] += o1 * p1y + o2 * p2y;
      out[im + 2] += o1 * p1z + o2 * p2z;
    }
  }
  return count;
}
export function branch(out, count, seed, fork, maxFork, len = 0.45, jag = 0.22) {
  if (count < 3 || maxFork < 2) return 0;
  S = seedOf(seed + 0.5);
  const i0 = 1 + Math.floor(next() * (count - 2));
  const s0x = out[i0 * 3], s0y = out[i0 * 3 + 1], s0z = out[i0 * 3 + 2];
  // local direction at i0
  let ddx = out[(i0 + 1) * 3] - out[(i0 - 1) * 3];
  let ddy = out[(i0 + 1) * 3 + 1] - out[(i0 - 1) * 3 + 1];
  let ddz = out[(i0 + 1) * 3 + 2] - out[(i0 - 1) * 3 + 2];
  let dLen = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
  if (dLen < 1e-8) { ddx = 0; ddy = -1; ddz = 0; dLen = 1; }
  ddx /= dLen; ddy /= dLen; ddz /= dLen;
  // turn aside with random perturbation
  ddx += (next() * 2 - 1) * 0.9;
  ddy += (next() * 2 - 1) * 0.9;
  ddz += (next() * 2 - 1) * 0.9;
  dLen = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
  if (dLen < 1e-8) { ddx = 0; ddy = -1; ddz = 0; dLen = 1; }
  ddx /= dLen; ddy /= dLen; ddz /= dLen;
  // total bolt length for scaling
  const tx = out[0], ty = out[1], tz = out[2];
  const lx = out[(count - 1) * 3], ly = out[(count - 1) * 3 + 1], lz = out[(count - 1) * 3 + 2];
  const total = Math.sqrt((lx - tx) * (lx - tx) + (ly - ty) * (ly - ty) + (lz - tz) * (lz - tz));
  const length = len * total;
  const ex = s0x + ddx * length, ey = s0y + ddy * length, ez = s0z + ddz * length;
  return bolt(s0x, s0y, s0z, ex, ey, ez, seed * 3.7 + 1, fork, Math.min(maxFork, 17), jag);
}
export function chain(pts, n, seed, out, maxPoints, jag = 0.18) {
  if (n < 2) return 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(pts[i * 3]) || !Number.isFinite(pts[i * 3 + 1]) ||
        !Number.isFinite(pts[i * 3 + 2])) return 0;
  }
  const cap = Math.floor(Math.min(maxPoints, out.length / 3));
  const per = Math.floor((cap - 1) / (n - 1));
  if (!(per >= 1)) return 0;
  let total = 0;
  for (let j = 0; j < n - 1; j++) {
    const c = bolt(pts[j * 3], pts[j * 3 + 1], pts[j * 3 + 2],
      pts[(j + 1) * 3], pts[(j + 1) * 3 + 1], pts[(j + 1) * 3 + 2],
      seed + j * 1.618, scratch, per + 1, jag);
    const skip = j === 0 ? 0 : 1; // avoid doubling joints
    for (let i = skip; i < c && total < cap; i++) {
      out[total * 3] = scratch[i * 3];
      out[total * 3 + 1] = scratch[i * 3 + 1];
      out[total * 3 + 2] = scratch[i * 3 + 2];
      total++;
    }
    if (total >= cap) break;
  }
  return total;
}
