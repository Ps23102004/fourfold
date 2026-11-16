// public/js/menu.js — the front screen's camera (hud.js hands it to main.js as ctx.menuCam).
// Title, friends, options, controls: a high wide shot that orbits spawn 0 a few degrees a second with a slight breath of FOV,
// kept 2 m above the ground and inside the arena. Fighter select: the close shot of the preview fighter at spawn (main.js's old
// turntable framing). A change of shot is a 1.2 s eased move. Pure math on the camera it is given: no DOM, no allocation per frame.
const MOVE = 1.2;                                             // seconds for a move between shots
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fin = (v, d) => (Number.isFinite(v) ? v : d);

export function createMenuCam() {
  let shot = 'wide', k = 1, placed = false;
  const from = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 40 }, cur = { ...from }, want = { ...from };

  function wide(time, sp, arena, o) {
    const a = fin(sp.yaw, 0) + 2.4 + time * 0.045;            // ~2.6 degrees a second
    const r = 15 + Math.sin(time * 0.05) * 1.5;               // and a slow dolly in and out
    o.x = sp.x + Math.sin(a) * r; o.z = sp.z + Math.cos(a) * r; o.y = sp.y + 7.5;
    const b = arena && arena.bounds;
    if (b && Number.isFinite(b.x0)) { o.x = clamp(o.x, b.x0 + 2, b.x1 - 2); o.z = clamp(o.z, b.z0 + 2, b.z1 - 2); }
    o.lx = sp.x; o.ly = sp.y + 1.2; o.lz = sp.z;
    o.fov = 46 + Math.sin(time * 0.21) * 1.2;
  }
  function close(sp, o) {
    const fx = Math.sin(fin(sp.yaw, 0)), fz = Math.cos(fin(sp.yaw, 0));
    o.x = sp.x + fx * 3.4; o.y = sp.y + 1.45; o.z = sp.z + fz * 3.4;
    o.lx = sp.x; o.ly = sp.y + 1.05; o.lz = sp.z; o.fov = 38;
  }
  const ground = (arena, x, z) => { if (!arena || typeof arena.groundAt !== 'function') return -Infinity; const g = arena.groundAt(x, z); return Number.isFinite(g) ? g : -Infinity; };

  return {
    // 'close' frames the fighter (fighter select); anything else is the wide drift
    shot(s) { s = s === 'close' ? 'close' : 'wide'; if (s === shot) return; shot = s; if (placed) { Object.assign(from, cur); k = 0; } },
    update(dt, cam, time, sp, arena) {
      if (!cam || !sp) return false;
      if (shot === 'close') close(sp, want); else wide(fin(time, 0), sp, arena, want);
      if (!placed) { placed = true; k = 1; }
      k = Math.min(1, k + Math.max(0, fin(dt, 0)) / MOVE);
      const e = ease(k);
      for (const key in want) cur[key] = from[key] + (want[key] - from[key]) * e;
      const lift = shot === 'close' ? 2 * (1 - e) : 2;          // the wide shot stays 2 m up; a move down to the close shot lets go of it smoothly
      if (lift > 0) cur.y = Math.max(cur.y, ground(arena, cur.x, cur.z) + lift);
      cam.position.set(cur.x, cur.y, cur.z);
      cam.lookAt(cur.lx, cur.ly, cur.lz);
      if (Math.abs(cam.fov - cur.fov) > 1e-3) { cam.fov = cur.fov; cam.updateProjectionMatrix(); }
      return true;
    },
  };
}
