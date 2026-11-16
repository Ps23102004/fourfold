// FOURFOLD — the cinematic camera (docs/ROUND4.md section 11): finishers and the awakening. It moves the camera, the field
// of view and the letterbox only; the simulation runs at its own speed underneath (there is no time scaling).
import { EL } from './elements.js';
import { raycast } from './physics.js';

// A shot is { t0, t1, from, to, look, look2, fov, fov2 }: camera and look points as [side, up, back] in the attacker's frame
// taken when the shot list starts (side + is his right, back + is behind him; the victim stands at back -1.25), eased.
const S = (t0, t1, from, to, look, fov, fov2 = fov, look2 = look) => ({ t0, t1, from, to, look, look2, fov, fov2 });
const V = -1.25;
// lengths as in the table of section 4; a finisher whose data says another length stretches its shots to fit
const SHOTS = {
  fire: { dur: 3.0, shots: [      // Agni Pariksha: the grip and lift, the pillar of flame, the fall as embers
    S(0, .9, [2.2, 1.0, .4], [1.8, 1.3, -.2], [0, 1.6, V + .35], 44, 40),
    S(.9, 2.0, [-2.9, .9, -2.7], [-3.4, 2.1, -3.1], [0, 1.6, V], 50, 54, [0, 2.2, V]),      // r6 final: closer (was 3.5-4.2 m out): the hand on the throat reads
    S(2.0, 3.0, [.9, 2.0, 1.8], [1.2, 1.8, 2.6], [0, .9, V], 46, 52, [0, .5, V])] },
  water: { dur: 3.2, shots: [     // Varuna Pasha: the noose, the sphere that freezes, the closing fist and the shatter
    S(0, 1.0, [-2.4, 1.2, .6], [-2.0, 1.4, 0], [0, 1.4, V], 46),
    S(1.0, 2.2, [3.2, 1.6, -.2], [2.6, 2.8, -3.6], [0, 2.0, V], 48, 42),
    S(2.2, 3.2, [.7, 1.7, 2.0], [.5, 1.5, 1.2], [0, 1.6, V], 50, 44, [0, 1.0, V])] },
  earth: { dur: 3.0, shots: [     // Bhu Samadhi: the ground takes the foe, her palms meet, the slabs close
    S(0, 1.1, [1.6, 3.4, -4.6], [1.2, 2.6, -4.0], [0, .6, V], 50, 50, [0, .3, V]),
    S(1.1, 2.0, [-2.3, 1.5, -.8], [-2.0, 1.4, -.6], [0, 1.1, -.5], 42, 40, [0, .9, -.6]),      // her palms meeting and the foe going down, both in frame
    S(2.0, 3.0, [-4.0, 1.8, -.5], [-4.8, 2.3, .2], [0, .5, V], 55, 60)] },      // r6 final: over the slabs (from .5 m up the closing slab hid him)
  wind: { dur: 3.0, shots: [      // Prana Hara: the breath drawn out, the foe kneels, the cyclone lifts and drives down
    S(0, 1.2, [3.0, 1.5, -.6], [2.6, 1.5, -.6], [0, 1.5, V / 2], 45),
    S(1.2, 2.0, [-2.5, 1.0, -2.6], [-2.3, .9, -2.3], [0, 1.0, V * .8], 44),      // three-quarter: his face and the kneeling foe's profile
    S(2.0, 3.0, [-3.0, 1.0, -3.0], [-3.6, 3.0, -3.6], [0, 1.4, V], 54, 58, [0, 2.6, V])] },
  storm: { dur: 3.0, shots: [     // Vajra Prahara: down to the knees, the vajra raised to the sky, driven down with the bolt
    S(0, .8, [2.0, 1.3, .8], [1.8, 1.2, .2], [0, 1.1, V + .25], 44),
    S(.8, 1.9, [-1.6, .4, -2.6], [-1.8, .3, -2.2], [0, 1.6, V / 2], 52, 48, [0, 2.4, 0]),      // r6 final: was [0, 2.2, 0] -> [0, 3, 0], mostly sky
    S(1.9, 3.0, [4.0, 1.6, -.6], [4.8, 2.0, -.6], [0, 1.0, V / 1.5], 50, 56)] },
  shade: { dur: 3.4, shots: [     // Yama Pasha: the noose, one pull, the soul drawn along the rope, the body sinks
    S(0, 1.0, [-2.7, 1.6, -2.5], [-2.4, 1.5, -2.1], [0, 1.5, -.45], 44),      // from the foe's side: the noose flies across, both faces seen
    S(1.0, 2.4, [2.8, 1.4, -.4], [2.2, 1.6, .4], [0, 1.5, V / 1.5], 46, 42),
    S(2.4, 3.4, [-.8, 2.0, 1.6], [-1.0, 2.4, 2.4], [0, .9, V], 46, 52, [0, .4, V])] },
  // the awakening: a push-in from the front, then a pull back that ends where the play camera sits
  awaken: { dur: .9, shots: [
    S(0, .5, [.4, 1.4, -4.8], [.2, 1.5, -2.2], [0, 1.4, 0], 50, 42),
    // swing round his side: a straight line from the front to behind him went through his body at about 0.7 s
    S(.5, .68, [.2, 1.5, -2.2], [2.0, 1.7, -.4], [0, 1.5, 0], 42, 48),
    S(.68, .9, [2.0, 1.7, -.4], [.62, 1.9, 3.6], [0, 1.5, 0], 48, 62, [.62, 1.6, -20])] },
};
export const CINE_SHOTS = SHOTS;

const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, k) => a + (b - a) * k;

export function createCine(ctx) {
  let list = null, dur = 0, t = 0, A = null, B = null, yaw = 0, scale = 1;
  const P = { x: 0, y: 0, z: 0 }, L = { x: 0, y: 0, z: 0 };
  // a point of the attacker's frame: his live position (he is held still), the yaw he had when the shots began
  const at = (v, out) => { const sx = -Math.cos(yaw), sz = Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw), b = A.b;
    out.x = b.x + sx * v[0] - fx * v[2]; out.y = b.y + v[1]; out.z = b.z + sz * v[0] - fz * v[2]; return out; };
  const api = {
    active: false, name: '',
    // name: 'finisher' (the attacker's own shots) or 'awaken'; a = the attacker (or the deva awakening), b = the victim
    play(name, a, b = null) {
      if (!a || !a.b) return false;
      const key = name === 'awaken' ? 'awaken' : SHOTS[a.el] ? a.el : 'fire', L0 = SHOTS[key];
      const want = key === 'awaken' ? L0.dur : EL[a.el]?.finisher?.dur;
      dur = Number.isFinite(want) && want > .3 && want < 8 ? want : L0.dur; scale = dur / L0.dur;
      list = L0.shots; t = 0; A = a; B = b; yaw = Number.isFinite(a.yaw) ? a.yaw : 0;
      api.active = true; api.name = name; api.a = a; api.b = b;
      ctx.hud?.cine?.(true);
      return true;
    },
    stop() { if (!api.active) return; api.active = false; api.name = ''; list = A = B = api.a = api.b = null; ctx.hud?.cine?.(false); },
    // owns the camera while a shot list runs; false when there is nothing to play (the play camera takes over)
    update(dt, cam) {
      if (!api.active) return false;
      t += dt;
      if (t >= dur || !ctx.fighters.includes(A) || (B && !ctx.fighters.includes(B))) { api.stop(); return false; }
      const ts = t / scale; let s = list[list.length - 1];
      for (const q of list) if (ts < q.t1) { s = q; break; }
      const k = ease(Math.max(0, Math.min(1, (ts - s.t0) / (s.t1 - s.t0))));
      at([lerp(s.from[0], s.to[0], k), lerp(s.from[1], s.to[1], k), lerp(s.from[2], s.to[2], k)], P);
      at([lerp(s.look[0], s.look2[0], k), lerp(s.look[1], s.look2[1], k), lerp(s.look[2], s.look2[2], k)], L);
      // a wall between the subject and the camera pulls the camera in. r6 final: not only on the centre line: rays to points .6 m
      // beside, .5 m above and .6 m behind the camera too, so a column or a wall block next to the lens (20-25% of the frame) is
      // not left in front of it, and the camera keeps about .6 m free round it
      const dx = P.x - L.x, dy = P.y - L.y, dz = P.z - L.z, d = Math.hypot(dx, dy, dz) || 1;
      let r = 1;
      const C = ctx.arena && ctx.arena.colliders;
      if (C) {
        const ux = dx / d, uz = dz / d, hl = Math.hypot(ux, uz) || 1, sx = -uz / hl, sz = ux / hl;
        for (let i = 0; i < 5; i++) {
          const ox = i === 1 ? sx * .6 : i === 2 ? -sx * .6 : i === 4 ? ux / hl * .6 : 0, oy = i === 3 ? .5 : 0, oz = i === 1 ? sz * .6 : i === 2 ? -sz * .6 : i === 4 ? uz / hl * .6 : 0;
          const ex = dx + ox, ey = dy + oy, ez = dz + oz, e = Math.hypot(ex, ey, ez) || 1, h = raycast(C, L.x, L.y, L.z, ex / e, ey / e, ez / e, e);
          if (h) r = Math.min(r, Math.max(.4, h.dist * d / e - .3) / d);      // the hit's depth along the centre line, less a margin
        }
      }
      cam.position.set(L.x + dx * r, L.y + dy * r, L.z + dz * r); cam.lookAt(L.x, L.y, L.z);
      const fov = lerp(s.fov, s.fov2, k); if (Math.abs(cam.fov - fov) > .01) { cam.fov = fov; cam.updateProjectionMatrix(); }
      return true;
    },
  };
  return api;
}
