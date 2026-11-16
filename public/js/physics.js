export const GRAVITY = 30;

export function box(x, y, z, w, h, d) {
  return { x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h, z0: z - d / 2, z1: z + d / 2 };
}

export function bodyBox(b) {
  return { x0: b.x - b.r, x1: b.x + b.r, y0: b.y, y1: b.y + b.h, z0: b.z - b.r, z1: b.z + b.r };
}

export function overlaps(a, b) {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0 && a.z0 < b.z1 && a.z1 > b.z0;
}

const hit = (b, c) => b.x - b.r < c.x1 && b.x + b.r > c.x0 && b.y < c.y1 && b.y + b.h > c.y0 && b.z - b.r < c.z1 && b.z + b.r > c.z0;

// Moves a body one step and keeps it out of the boxes. Each axis only resolves a contact the body could
// have reached by moving on that axis this step; anything deeper (spawned inside, shoved by a moving
// drawer, squeezed into a corner) is slid out the shortest way at the end. Without that last rule a body
// touching two walls in a corner was "landed" on top of the wall.
export function moveBody(b, colliders, dt) {
  b.vy -= GRAVITY * dt; b.onGround = false; b.hitWall = false; b.ground = null; b.wall = null;      // wall: what it ran into sideways, wnx/wnz: which way that wall faces
  const n = colliders.length;
  const stepY = Math.abs(b.vy) * dt + .35;
  b.y += b.vy * dt;
  for (let i = 0; i < n; i++) {
    const c = colliders[i]; if (c === b.ignore || c.off || !hit(b, c)) continue;
    if (b.vy <= 0 && c.y1 - b.y <= stepY) { b.y = c.y1; b.vy = 0; b.onGround = true; b.ground = c; }
    else if (b.vy > 0 && b.y + b.h - c.y0 <= stepY) { b.y = c.y0 - b.h; b.vy = 0; }
  }
  const stepX = Math.abs(b.vx) * dt + .3;
  b.x += b.vx * dt;
  for (let i = 0; i < n; i++) {
    const c = colliders[i]; if (c === b.ignore || c.off || !hit(b, c)) continue;
    if (b.step && b.vy <= 0 && c.y1 - b.y <= b.step) { b.y = c.y1; b.onGround = true; b.ground = c; continue; }      // a low kerb: step up onto it
    if (b.vx > 0 && b.x + b.r - c.x0 <= stepX) { b.x = c.x0 - b.r; b.wnx = -1; } else if (b.vx < 0 && c.x1 - (b.x - b.r) <= stepX) { b.x = c.x1 + b.r; b.wnx = 1; } else continue;
    b.vx = 0; b.hitWall = true; b.wall = c; b.wnz = 0;
  }
  const stepZ = Math.abs(b.vz) * dt + .3;
  b.z += b.vz * dt;
  for (let i = 0; i < n; i++) {
    const c = colliders[i]; if (c === b.ignore || c.off || !hit(b, c)) continue;
    if (b.step && b.vy <= 0 && c.y1 - b.y <= b.step) { b.y = c.y1; b.onGround = true; b.ground = c; continue; }
    if (b.vz > 0 && b.z + b.r - c.z0 <= stepZ) { b.z = c.z0 - b.r; b.wnz = -1; } else if (b.vz < 0 && c.z1 - (b.z - b.r) <= stepZ) { b.z = c.z1 + b.r; b.wnz = 1; } else continue;
    b.vz = 0; b.hitWall = true; b.wall = c; b.wnx = 0;
  }
  for (let i = 0; i < n; i++) {
    const c = colliders[i]; if (c === b.ignore || c.off || !hit(b, c)) continue;
    const up = c.y1 - b.y, xl = b.x + b.r - c.x0, xr = c.x1 - (b.x - b.r), zl = b.z + b.r - c.z0, zr = c.z1 - (b.z - b.r);
    const m = Math.min(up, xl, xr, zl, zr);
    if (m === up) { b.y = c.y1; if (b.vy < 0) b.vy = 0; b.onGround = true; b.ground = c; }
    else if (m === xl) b.x = c.x0 - b.r; else if (m === xr) b.x = c.x1 + b.r; else if (m === zl) b.z = c.z0 - b.r; else b.z = c.z1 + b.r;
    b.hitWall = true;
  }
}

// A car is longer than the square its body uses, so its nose and tail are tested too: a box of half-width r
// at (b.x + ox, b.z + oz), from lift above the wheels (so kerbs and steps it can climb do not count) to the roof.
// Whatever it overlaps pushes the whole body out sideways, the shortest way.
export function probeOut(b, colliders, ox, oz, r, lift = .4) {
  const px = b.x + ox, pz = b.z + oz, y0 = b.y + lift, y1 = b.y + b.h;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c === b.ignore || c.off || !(px - r < c.x1 && px + r > c.x0 && y0 < c.y1 && y1 > c.y0 && pz - r < c.z1 && pz + r > c.z0)) continue;
    const xl = px + r - c.x0, xr = c.x1 - (px - r), zl = pz + r - c.z0, zr = c.z1 - (pz - r), m = Math.min(xl, xr, zl, zr);
    if (m === xl) b.x -= xl; else if (m === xr) b.x += xr; else if (m === zl) b.z -= zl; else b.z += zr;
    b.hitWall = true; return true;
  }
  return false;
}

export function groundBelow(x, z, y, colliders) {
  let best = -Infinity;
  for (const c of colliders) {
    if (c.off) continue;
    if (c.x0 < x && c.x1 > x && c.z0 < z && c.z1 > z && c.y1 <= y + 0.01) {
      if (c.y1 > best) best = c.y1;
    }
  }
  return best;
}

// Ray against the boxes: returns the nearest hit within max, or null. (ox,oy,oz) origin, (dx,dy,dz) unit direction.
// out: {dist, x, y, z, nx, ny, nz, c} (c = the collider hit). Colliders with off === true or === skip are ignored.
const _hit = { dist: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, c: null };
export function raycast(colliders, ox, oy, oz, dx, dy, dz, max = 100, skip = null, out = _hit) {
  let best = max, bc = null, bn = 0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i]; if (c.off || c === skip) continue;
    let t0 = 0, t1 = best, ax = 0;
    for (let a = 0; a < 3; a++) {
      const o = a === 0 ? ox : a === 1 ? oy : oz, d = a === 0 ? dx : a === 1 ? dy : dz, lo = a === 0 ? c.x0 : a === 1 ? c.y0 : c.z0, hi = a === 0 ? c.x1 : a === 1 ? c.y1 : c.z1;
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 1; t1 = 0; break; } continue; }
      let n = (lo - o) / d, f = (hi - o) / d; if (n > f) { const s = n; n = f; f = s; }
      if (n > t0) { t0 = n; ax = a; } if (f < t1) t1 = f; if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 < best && t0 > 0) { best = t0; bc = c; bn = ax; }
  }
  if (!bc) return null;
  out.dist = best; out.x = ox + dx * best; out.y = oy + dy * best; out.z = oz + dz * best; out.c = bc;
  out.nx = bn === 0 ? -Math.sign(dx) : 0; out.ny = bn === 1 ? -Math.sign(dy) : 0; out.nz = bn === 2 ? -Math.sign(dz) : 0;
  return out;
}
