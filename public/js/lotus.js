// FOURFOLD: health recovery (docs/ROUND7-MODES.md). Two rules that give a beaten fighter a way back:
//  - regeneration: out of combat for REGEN_DELAY seconds, health comes back at REGEN_RATE up to REGEN_CAP;
//  - the health lotus: LOTUS_COUNT pickups on fixed ground points of the realm, +LOTUS_HEAL, back after LOTUS_RESPAWN seconds.
// Every browser decides for its own fighters (people, and the bots on the host) and tells the others with one event, so no
// one waits on the host to heal. The numbers and the maths are in rules.js.
import * as THREE from 'three';
import { createLotusMesh } from './lotusmesh.js';
import { LOTUS_COUNT, LOTUS_FIRST, LOTUS_HEAL, LOTUS_RESPAWN, lotusHeal, lotusReady, lotusTouch, regenStep } from './rules.js';

// The same points in every browser (no randomness): spawn points spread round the court, pulled toward its middle, kept only
// where there is ground, no lava and room between lotuses. Exported for the headless test.
export function lotusPositions(arena) {
  const sp = (arena && arena.spawns) || [];
  if (!sp.length || typeof arena.groundAt !== 'function') return [];
  let cx = 0, cz = 0;
  for (const s of sp) { cx += s.x; cz += s.z; }
  cx /= sp.length; cz /= sp.length;
  const b = arena.bounds, lava = Array.isArray(arena.lava) ? arena.lava : [], out = [];
  const ground = (x, z, y) => { const g = arena.groundAt(x, z, y + 3); return Number.isFinite(g) && g > (arena.killY ?? -50) + 1 ? g : NaN; };
  const valid = (x, z, y) => {
    const g = ground(x, z, y);
    if (!Number.isFinite(g)) return NaN;
    if (b && (x < b.x0 + 1 || x > b.x1 - 1 || z < b.z0 + 1 || z > b.z1 - 1)) return NaN;
    for (const r of lava) if (r && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && g < (r.y || 0) + .35) return NaN;
    for (const p of out) if (Math.hypot(p.x - x, p.z - z) < 1.2) return NaN;
    return g;
  };
  for (let k = 0; k < LOTUS_COUNT; k += 1) {
    const s = sp[Math.floor(k * sp.length / LOTUS_COUNT)], tries = [];
    for (const pull of [.4, .25, .1, 0]) tries.push([s.x + (cx - s.x) * pull, s.z + (cz - s.z) * pull]);
    for (let i = 0; i < 8; i += 1) { const a = i * Math.PI / 4; tries.push([s.x + Math.cos(a) * 3, s.z + Math.sin(a) * 3]); }
    for (const [x, z] of tries) { const g = valid(x, z, s.y || 0); if (Number.isFinite(g)) { out.push({ x, y: g, z }); break; } }
  }
  return out;
}

export function createLotus(ctx) {
  const positions = lotusPositions(ctx.arena);
  const group = new THREE.Group(); group.name = 'lotuses';
  const flowers = positions.map(() => createLotusMesh(THREE));
  const scale = new Float32Array(positions.length), takenAt = new Array(positions.length).fill(null);
  positions.forEach((p, i) => { flowers[i].group.position.set(p.x, p.y + .05, p.z); flowers[i].group.visible = false; group.add(flowers[i].group); });
  ctx.scene.add(group);

  const track = new Map();      // fighter id -> { hp, hurtAt, alive }: when it last took damage (read from its hp falling)
  let lastPhase = '', time = 0;
  const settings = () => (ctx.match && ctx.match.state && ctx.match.state.settings) || {};
  const phase = () => (ctx.match && ctx.match.state ? ctx.match.state.phase : 'warmup');

  function take(i, f, now) {
    takenAt[i] = now;
    const before = f.hp;
    if (typeof f.heal === 'function') f.heal(LOTUS_HEAL);
    if (!(f.hp > before)) f.hp = lotusHeal(f.hp);      // a fighter without a controller
    const p = positions[i];
    if (ctx.fx && ctx.fx.sparks) ctx.fx.sparks(p.x, p.y + 1, p.z, 24, 0xffe08a, 5);
    if (ctx.sfx && ctx.sfx.play) ctx.sfx.play('win', .4);
    if (f === ctx.me && ctx.hud && ctx.hud.feed) ctx.hud.feed('You took a health lotus');
    ctx.net.ev('lotus', { i, t: now });
  }

  function update(dt) {
    if (!(dt > 0)) return;
    if (dt > .25) dt = .25;
    time += dt;
    const now = ctx.net.now(), ph = phase(), st = settings();
    if (ph !== lastPhase) {      // the first lotus of a round is ready LOTUS_FIRST seconds in; warm-up has them from the start
      if (ph === 'fight') takenAt.fill(now + LOTUS_FIRST - LOTUS_RESPAWN);
      else if (ph === 'warmup') takenAt.fill(null);
      lastPhase = ph;
    }
    const live = ph === 'fight' || ph === 'warmup';

    // regeneration: only fighters this browser owns; damage is seen as hp falling
    const regen = live && st.regen !== false;
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i];
      if (!f.local) continue;
      let r = track.get(f.id);
      if (!r) { r = { hp: f.hp, hurtAt: now, alive: !!f.alive }; track.set(f.id, r); }
      if (!f.alive) { r.alive = false; r.hp = f.hp; r.hurtAt = now; continue; }
      if (!r.alive) { r.alive = true; r.hurtAt = now; }      // a respawn starts the clock
      if (f.hp < r.hp - 1e-6) r.hurtAt = now;
      else if (regen) f.hp = regenStep(f.hp, now - r.hurtAt, dt);
      r.hp = f.hp;
    }

    // lotuses
    const on = live && st.pickups !== false;
    for (let i = 0; i < positions.length; i += 1) {
      const ready = on && lotusReady(takenAt[i], now, LOTUS_RESPAWN);
      if (ready) {
        for (let j = 0; j < ctx.fighters.length; j += 1) {
          const f = ctx.fighters[j];
          if (!f.local || !f.alive || f.hp >= 99.5 || (f.status && f.status.frozen > 0)) continue;
          if (lotusTouch(f.b.x, f.b.y, f.b.z, positions[i].x, positions[i].y, positions[i].z)) { take(i, f, now); break; }
        }
      }
      const show = on && lotusReady(takenAt[i], now, LOTUS_RESPAWN) ? 1 : 0;
      scale[i] += (show - scale[i]) * Math.min(1, dt * 10);
      const g = flowers[i].group;
      g.visible = scale[i] > .02;
      if (g.visible) { g.scale.setScalar(scale[i]); g.rotation.y += flowers[i].group.userData.spin * dt; g.position.y = positions[i].y + .05 + Math.sin(time * 2 + i) * .06; }
    }
  }

  // the lotus a bot (or anything) should walk to: the nearest one that is ready now and within maxD metres, or null. Returns the
  // entry of `positions` itself (x, y, z), so nothing is allocated per call.
  function nearestReady(x, z, maxD = 1e9) {
    const st = settings();
    if (!(phase() === 'fight' || phase() === 'warmup') || st.pickups === false) return null;
    const now = ctx.net.now();
    let best = null, bd = maxD * maxD;
    for (let i = 0; i < positions.length; i += 1) {
      if (!lotusReady(takenAt[i], now, LOTUS_RESPAWN)) continue;
      const d = (positions[i].x - x) ** 2 + (positions[i].z - z) ** 2;
      if (d < bd) { bd = d; best = positions[i]; }
    }
    return best;
  }

  // host only: tell one late joiner which lotuses are taken (the state of every one, as shared-clock times; null = never taken)
  function syncFor(to) {
    if (!ctx.net.isHost() || typeof to !== 'string' || !to || to.length > 128) return;
    ctx.net.ev('lotus', { to, s: takenAt.map((t) => (Number.isFinite(t) ? t : null)) });
  }

  // another browser's fighter took lotus i at its shared-clock time t; or the host's full state for a late joiner (ev.s)
  function onNet(ev) {
    if (ev && typeof ev === 'object' && Array.isArray(ev.s)) {
      if (ev.from !== ctx.net.hostId || ev.s.length !== positions.length) return;      // only the host's word, one slot per lotus
      const now = ctx.net.now();
      for (const t of ev.s) if (t !== null && (!Number.isFinite(t) || t < now - 120 || t > now + 60)) return;      // a round start sets t up to LOTUS_FIRST ahead
      for (let i = 0; i < positions.length; i += 1) takenAt[i] = ev.s[i];
      lastPhase = phase();      // this is the state for the phase we are in: do not let the next frame reset it
      return;
    }
    if (!ev || typeof ev !== 'object' || !Number.isInteger(ev.i) || ev.i < 0 || ev.i >= positions.length) return;
    const now = ctx.net.now();
    if (!Number.isFinite(ev.t) || Math.abs(ev.t - now) > 5) return;
    takenAt[ev.i] = ev.t;
  }

  function dispose() {
    ctx.scene.remove(group);
    for (const f of flowers) f.dispose();
  }

  return { update, onNet, nearestReady, syncFor, positions, dispose, get takenAt() { return takenAt; } };
}
