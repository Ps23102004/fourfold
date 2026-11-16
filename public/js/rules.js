// FOURFOLD: the rules of the game types, scoring and health recovery (docs/ROUND7-MODES.md). Pure: no imports, no DOM, no
// randomness, so match.js, lotus.js, hud.js and the headless tests all read the same numbers from here.
// regenStep and the lotus* functions at the end were written by the local Qwen3.8-27B model from a spec and checked by
// tools/test-rules.mjs; the rest was written by Claude (the same model, given the same spec, spent 14,000 tokens thinking and returned nothing).

export const REGEN_DELAY = 5;      // seconds without damage before health comes back
export const REGEN_RATE = 3;      // hp per second while it does
export const REGEN_CAP = 65;      // regeneration stops here; only a lotus heals above it
export const LOTUS_COUNT = 4;
export const LOTUS_HEAL = 40;
export const LOTUS_RESPAWN = 25;
export const LOTUS_FIRST = 10;      // seconds into a round before the first lotus is ready
export const LOTUS_RADIUS = 1.4;
export const LOTUS_HEIGHT = 2;
export const DM_RESPAWN = 3;
export const SPAWN_PROTECT = 2;
export const DEFAULT_MINUTES = 5;
export const POINTS = { kill: 1, finisher: 2, fall: -1 };

const MODES = ['auto', 'trial', 'duel', 'ffa', 'teams', 'dm', 'tdm'];

// what the setup screens list, in order
export const GAME_TYPES = Object.freeze([
  { id: 'auto', name: 'Automatic', blurb: 'The game picks by the number of fighters: a trial alone, a duel for two, teams for four or six.', teams: false, lives: false, target: false },
  { id: 'ffa', name: 'Last Standing', blurb: 'Everyone for themselves. Lose all your lives and you are out. The last one standing wins the round.', teams: false, lives: true, target: false },
  { id: 'teams', name: 'Team Battle', blurb: 'Two teams, 1v1 to 3v3. A team is out when all its fighters are. The last team standing wins the round.', teams: true, lives: true, target: false },
  { id: 'dm', name: 'Deathmatch', blurb: 'Everyone for themselves with endless respawns. First to the kill target, or the most points when time runs out.', teams: false, lives: false, target: true },
  { id: 'tdm', name: 'Team Deathmatch', blurb: 'Two teams with endless respawns. The team total counts: first to the kill target, or the most points at the time limit.', teams: true, lives: false, target: true },
  { id: 'trial', name: 'Solo Trial', blurb: 'One person against a ladder of masters, stage by stage.', teams: false, lives: false, target: false },
]);

export const isDeathmatch = (mode) => mode === 'dm' || mode === 'tdm';
export const isTeamMode = (mode) => mode === 'teams' || mode === 'tdm';
export const canTeams = (count) => Number.isInteger(count) && count >= 2 && count <= 6 && count % 2 === 0;

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// lives each: the choice (1..5) or the mode's default (Last Standing 3, Team Battle 1); 0 where lives are not used
export function livesFor(mode, lives) {
  if (intIn(lives, 1, 5)) return lives;
  return mode === 'ffa' ? 3 : mode === 'teams' ? 1 : 0;
}

// rounds a side needs to win the match
export function roundsToWin(mode, lives) {
  if (mode === 'ffa') return 2;
  if (mode === 'teams') return livesFor('teams', lives) === 1 ? 3 : 2;
  if (mode === 'duel') return 3;
  return 1;
}

export function killTarget(mode, kills) {
  if (intIn(kills, 5, 30)) return kills;
  return mode === 'tdm' ? 15 : mode === 'dm' ? 10 : 0;
}

const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// untrusted input -> a clean new object
export function cleanRules(source) {
  const s = plain(source) ? source : {};
  return {
    mode: MODES.includes(s.mode) ? s.mode : 'auto',
    lives: intIn(s.lives, 1, 5) ? s.lives : null,
    kills: intIn(s.kills, 5, 30) ? s.kills : null,
    minutes: intIn(s.minutes, 2, 10) ? s.minutes : DEFAULT_MINUTES,
    regen: s.regen !== false,
    pickups: s.pickups !== false,
  };
}

// a snapshot's settings: every field that is present must be valid; missing fields are fine
export function validRules(v) {
  if (!plain(v)) return false;
  if (v.mode !== undefined && !MODES.includes(v.mode)) return false;
  if (v.lives !== undefined && v.lives !== null && !intIn(v.lives, 1, 5)) return false;
  if (v.kills !== undefined && v.kills !== null && !intIn(v.kills, 5, 30)) return false;
  if (v.minutes !== undefined && !intIn(v.minutes, 2, 10)) return false;
  if (v.regen !== undefined && typeof v.regen !== 'boolean') return false;
  if (v.pickups !== undefined && typeof v.pickups !== 'boolean') return false;
  return true;
}

// ---- scoring: stats is { fighterId: { k, d, p } }. Returns the points the killer got (the fall penalty when nobody did).
export function awardKO(stats, victimId, killerId, finisher) {
  const get = (id) => stats[id] || (stats[id] = { k: 0, d: 0, p: 0 });
  const victim = get(victimId);
  victim.d += 1;
  if (typeof killerId === 'string' && killerId.length > 0 && killerId !== victimId) {
    const killer = get(killerId), pts = finisher ? POINTS.finisher : POINTS.kill;
    killer.k += 1;
    killer.p += pts;
    return pts;
  }
  victim.p = Math.max(0, victim.p + POINTS.fall);
  return POINTS.fall;
}

// best first: points, then fewer deaths, then more kills, then the lower fighter number
export function rankEntries(entries) {
  return entries.slice().sort((a, b) => (b.p - a.p) || (a.d - b.d) || (b.k - a.k) || (a.num - b.num));
}

export function teamTotals(entries, teamOf) {
  const out = {};
  for (const e of entries) {
    const t = teamOf(e), r = out[t] || (out[t] = { k: 0, d: 0, p: 0 });
    r.k += e.k; r.d += e.d; r.p += e.p;
  }
  return out;
}

// has a deathmatch ended, and who won? dm: winner is a fighter id; tdm: a team number. A full tie is a draw.
export function deathmatchWinner(mode, entries, teamOf, target, timeUp) {
  const none = { done: false, winner: null, draw: false };
  const rows = [];      // { key, k, d, p, num }
  if (mode === 'tdm') {
    const totals = teamTotals(entries, teamOf);
    for (const t of Object.keys(totals)) rows.push({ key: Number(t), ...totals[t], num: Number(t) });
  } else {
    for (const e of entries) rows.push({ key: e.id, k: e.k, d: e.d, p: e.p, num: e.num });
  }
  const reached = target > 0 && rows.some((r) => r.k >= target);
  if (!reached && !timeUp) return none;
  if (rows.length === 0) return { done: true, winner: null, draw: true };
  const order = rows.slice().sort((a, b) => (b.p - a.p) || (a.d - b.d) || (b.k - a.k));
  const [x, y] = order;
  if (y && x.p === y.p && x.d === y.d && x.k === y.k) return { done: true, winner: null, draw: true };
  return { done: true, winner: x.key, draw: false };
}

// ---- health recovery (the three below and lotusReady / lotusHeal / lotusTouch: Qwen3.8-27B)
export function regenStep(hp, sinceHurt, dt, opts = {}) {
  const delay = Number.isFinite(opts.delay) ? opts.delay : REGEN_DELAY;
  const rate = Number.isFinite(opts.rate) ? opts.rate : REGEN_RATE;
  const cap = Number.isFinite(opts.cap) ? opts.cap : REGEN_CAP;

  if (
    !Number.isFinite(hp) ||
    hp <= 0 ||
    hp >= cap ||
    !Number.isFinite(sinceHurt) ||
    sinceHurt < delay
  ) {
    return hp;
  }

  if (!Number.isFinite(dt)) {
    return hp;
  }

  const clampedDt = Math.min(0.25, Math.max(0, dt));
  return Math.min(cap, hp + rate * clampedDt);
}

export function lotusReady(takenAt, now, respawn) {
  if (takenAt === null || takenAt === undefined) {
    return true;
  }

  if (!Number.isFinite(takenAt) || !Number.isFinite(now)) {
    return false;
  }

  const effectiveRespawn = Number.isFinite(respawn) ? respawn : LOTUS_RESPAWN;
  return now - takenAt >= effectiveRespawn;
}

export function lotusHeal(hp) {
  if (!Number.isFinite(hp) || hp <= 0) {
    return hp;
  }

  return Math.min(100, hp + LOTUS_HEAL);
}

export function lotusTouch(fx, fy, fz, px, py, pz) {
  if (
    !Number.isFinite(fx) ||
    !Number.isFinite(fy) ||
    !Number.isFinite(fz) ||
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    !Number.isFinite(pz)
  ) {
    return false;
  }

  const horizontalDistance = Math.hypot(fx - px, fz - pz);
  const verticalDistance = Math.abs(fy - py);

  return horizontalDistance <= LOTUS_RADIUS && verticalDistance <= LOTUS_HEIGHT;
}
