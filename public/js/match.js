import { awardKO, canTeams, cleanRules, deathmatchWinner, DM_RESPAWN, isDeathmatch, killTarget, livesFor, roundsToWin, validRules } from './rules.js';

const PHASES = new Set(['warmup', 'countdown', 'fight', 'roundEnd', 'matchEnd']);
const MODES = new Set(['trial', 'duel', 'ffa', 'teams', 'dm', 'tdm']);
const SETTING_MODES = new Set(['auto', 'trial', 'duel', 'ffa', 'teams', 'dm', 'tdm']);

const COUNTDOWN_TIME = 3;
const ROUND_TIME = 150;
const ROUND_END_TIME = 3.5;
const MATCH_END_TIME = 8;
const MAX_LIVES = 5;      // rules.js livesFor: 1..5
const RESPAWN_TIME = DM_RESPAWN;      // seconds a knocked-out fighter waits before coming back (lives and deathmatch)
const MAX_TIMER = 601;      // a deathmatch can run 10 minutes: the snapshot timer limit

const TRIAL_STAGES = [
  { bots: 1, skill: 0, title: 'Master of Stone' },
  { bots: 1, skill: 1, title: 'Master of Tides' },
  { bots: 1, skill: 2, title: 'Master of Flame' },
  { bots: 2, skill: 1, title: 'Twin Winds' },
  { bots: 2, skill: 2, title: 'Masters of Four' },
];

const MAX_NUM = 16;      // per-num and per-team arrays: people 0..5, AI 6..10 (ROUND4.md section 1)
const isFillBots = v => typeof v === 'string' && /^fill[2-6]$/.test(v);
// AI seats: a count 0..5 or "fill to N" (fill2 .. fill6: AI brings the court up to N fighters); anything else is the default, fill to 4
const cleanBots = (v, d = 'fill4') => (isFillBots(v) ? v : Number.isFinite(v) ? Math.max(0, Math.min(5, Math.trunc(v))) : d);
const validBots = v => isFillBots(v) || (Number.isInteger(v) && v >= 0 && v <= 5);

const clampInt = (value, lo, hi, fallback) => {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(lo, Math.min(hi, Math.trunc(value)));
};

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createMatch(ctx) {
  const state = {
    phase: 'warmup',
    mode: autoMode(ctx.fighters.length),
    round: 0,
    t: 0,
    scores: {},
    lives: {},
    stats: {},      // fighter id -> { k: kills, d: deaths, p: points } (rules.js awardKO), the whole match
    target: 0,      // kills to win in deathmatch / team deathmatch, else 0
    winner: null,
    settings: { mode: 'auto', bots: 'fill4', skill: 1, finishers: true, ...cleanRules({}) },      // AI level 0 Easy, 1 Normal, 2 Hard, 3 Master
  };

  const down = new Set();
  const respawnJobs = new Array();
  const healthTotals = new Float64Array(MAX_NUM);
  const teamPresent = new Uint8Array(MAX_NUM);
  const aliveTeams = new Uint8Array(MAX_NUM);
  let roundSerial = 0;      // counts round starts; a client that sees it change clears its spells and mends the props
  let seenSerial = null;

  let publishTimer = 0;
  let frozen = false;
  let wasHost = !!ctx.net.isHost();
  let pendingMatchWinner;
  let advanceRound = false;
  let trialStage = 0;
  let trialRetries = 2;
  let trialLosses = 0;
  let trialHumanId;
  pendingMatchWinner = null;
  trialHumanId = null;

  // 1 trial, 2 duel, 3 ffa, 4 teams 2 v 2, 5 ffa, 6 teams 3 v 3
  function autoMode(count) {
    if (count <= 1) return 'trial';
    if (count === 2) return 'duel';
    return count === 4 || count === 6 ? 'teams' : 'ffa';
  }

  // lives bookkeeping applies to Last Standing and to Team Battle with more than one life
  const usesLives = () => state.mode === 'ffa' || (state.mode === 'teams' && livesFor('teams', state.settings.lives) > 1);
  const startLives = () => livesFor(state.mode, state.settings.lives);

  function knownFighter(id) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      if (ctx.fighters[i].id === id) return ctx.fighters[i];
    }
    return null;
  }

  function safeName(f) {
    return typeof f?.name === 'string' && f.name.length > 0 ? f.name.slice(0, 80) : 'Unknown fighter';
  }

  function teamOf(f) {
    if (!f || !Number.isInteger(f.num)) return -1;
    if (state.phase === 'warmup' && !state.round) return f.num;      // warm-up (round 0; start() sets round 1 before it places anyone) is everyone for himself: the mode of the last (or first, 'trial') match must not put every bot on one side against the people
    if (state.mode === 'trial') return f.bot ? 1 : 0;
    if (state.mode !== 'teams' && state.mode !== 'tdm') return f.num;

    let rank = 0;
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const other = ctx.fighters[i];
      if (other !== f && Number.isFinite(other.num) && other.num < f.num) rank += 1;
    }
    return rank & 1;
  }

  function assignTeams() {
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      ctx.fighters[i].team = teamOf(ctx.fighters[i]);
    }
  }

  function setFrozen(on) {
    if (frozen === on) return;
    frozen = on;
    ctx.freeze(on);
  }

  function winnerLabel(team) {
    if (team === null || team === undefined) return 'Draw';
    if (state.mode === 'teams' || state.mode === 'tdm') return `Team ${team + 1}`;
    if (state.mode === 'trial') {
      if (team === 1) return 'The Masters';
      const human = knownFighter(trialHumanId);
      return safeName(human);
    }
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i];
      if (teamOf(f) === team) return safeName(f);
    }
    return `Fighter ${team + 1}`;
  }

  function statsCopy() {
    const out = {};
    for (const id of Object.keys(state.stats)) { const e = state.stats[id]; out[id] = { k: e.k, d: e.d, p: e.p }; }
    return out;
  }

  function snapshot() {
    const downIds = new Array();
    for (const id of down) downIds.push(id);

    const pending = new Array(respawnJobs.length);
    for (let i = 0; i < respawnJobs.length; i += 1) {
      pending[i] = { id: respawnJobs[i].id, t: respawnJobs[i].t };
    }

    return {
      phase: state.phase,
      mode: state.mode,
      round: state.round,
      t: state.t,
      time: state.t,
      scores: { ...state.scores },
      lives: { ...state.lives },
      stats: statsCopy(),
      target: state.target,
      winner: state.winner,
      settings: { ...state.settings },
      ...(typeof ctx.arenaId === 'string' ? { arena: ctx.arenaId } : {}),      // the host's arena: late joiners on a server without GET /room
      _down: downIds,
      _pending: pending,
      _trial: { stage: trialStage, retries: trialRetries, losses: trialLosses, human: trialHumanId },
      _flow: { winner: pendingMatchWinner, advance: advanceRound },
      rs: roundSerial,
    };
  }

  function publish(respawns, to) {
    if (!ctx.net.isHost()) return;
    const snap = snapshot();
    const event = {
      ...snap,
      ...(respawns?.length > 0 ? { respawn: respawns } : {}),
      ...(to ? { to } : {}),
    };
    ctx.net.ev('match', event);
    ctx.net.setRoom?.(snap);
    publishTimer = 0;
  }

  function configureTrialStage() {
    const stage = TRIAL_STAGES[trialStage];
    ctx.setBots(stage.bots, stage.skill);
    trialHumanId = null;
    let lowestNum = Infinity;
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i];
      if (!f.bot && f.num < lowestNum) {
        trialHumanId = f.id;
        lowestNum = f.num;
      }
    }
    assignTeams();
  }

  function spawnForRound(orderedIndex, f, sideCounts) {
    const count = ctx.arena?.spawns?.length || 12;
    if (state.mode === 'teams' || state.mode === 'tdm' || state.mode === 'trial') {      // team 0 the first half of the ring, team 1 the second
      const team = teamOf(f) === 0 ? 0 : 1;
      const start = team === 0 ? 0 : Math.floor(count / 2);
      const spawn = start + sideCounts[team];
      sideCounts[team] += 1;
      return spawn % count;
    }
    const i = orderedIndex * 2;      // even indices first: six fighters on twelve spawns stand 60 degrees apart
    return i < count ? i : (i + 1) % count;
  }

  function beginRound() {
    respawnJobs.length = 0;
    down.clear();
    state.lives = {};
    state.winner = null;
    pendingMatchWinner = null;
    advanceRound = false;
    assignTeams();
    roundSerial += 1;
    seenSerial = roundSerial;
    ctx.spells?.clear?.();

    const ordered = ctx.fighters.slice().sort((a, b) => a.num - b.num);
    const sideCounts = [0, 0];
    const remoteRespawns = new Array();
    for (let i = 0; i < ordered.length; i += 1) {
      const f = ordered[i];
      const spawn = spawnForRound(i, f, sideCounts);
      f.alive = true;
      f.hp = 100;
      if (usesLives()) state.lives[f.id] = startLives();
      if (f.local) ctx.respawn(f, spawn);
      else remoteRespawns.push({ id: f.id, spawn });
    }

    state.phase = 'countdown';
    state.t = COUNTDOWN_TIME;
    setFrozen(true);
    if (isDeathmatch(state.mode)) ctx.hud?.card(state.mode === 'dm' ? 'Deathmatch' : 'Team Deathmatch', `First to ${state.target} kills`, 1.8);
    else ctx.hud?.card(`Round ${state.round}`, state.mode === 'trial' ? `Stage ${trialStage + 1} of ${TRIAL_STAGES.length}` : '', 1.8);
    if (state.mode === 'trial') {
      ctx.hud?.card(TRIAL_STAGES[trialStage].title, `Stage ${trialStage + 1} of ${TRIAL_STAGES.length}`, 2.4);
    }
    publish(remoteRespawns, null);
  }

  function beginFight() {
    state.phase = 'fight';
    state.t = isDeathmatch(state.mode) ? state.settings.minutes * 60 : ROUND_TIME;
    state.winner = null;
    setFrozen(false);
    ctx.hud?.card(`Round ${state.round}`, 'Fight!', 1.4);
    publish(null, null);
  }

  function beginMatchEnd(winner) {
    state.phase = 'matchEnd';
    state.t = MATCH_END_TIME;
    state.winner = winner;
    pendingMatchWinner = winner;
    respawnJobs.length = 0;
    setFrozen(true);
    ctx.hud?.card(winner === null ? 'Draw' : 'Match Winner', winner === null ? 'Nobody takes it' : winnerLabel(winner), 3);
    publish(null, null);
  }

  function returnToWarmup() {
    state.phase = 'warmup';
    state.round = 0;
    state.t = 0;
    state.scores = {};
    state.lives = {};
    state.stats = {};
    state.target = 0;
    state.winner = null;
    pendingMatchWinner = null;
    advanceRound = false;
    trialStage = 0;
    trialRetries = 2;
    trialLosses = 0;
    respawnJobs.length = 0;
    down.clear();
    setFrozen(false);
    publish(null, null);
  }

  function scoreFor(team) {
    return Number.isInteger(state.scores[team]) ? state.scores[team] : 0;
  }

  function endRound(winner) {
    state.phase = 'roundEnd';
    state.t = ROUND_END_TIME;
    state.winner = winner;
    respawnJobs.length = 0;
    setFrozen(true);
    advanceRound = false;
    pendingMatchWinner = null;

    if (winner === null) {
      ctx.hud?.card('Round Draw', 'Round replayed', 2.5);
      publish(null, null);
      return;
    }

    state.scores[winner] = scoreFor(winner) + 1;
    ctx.hud?.card('Round Winner', winnerLabel(winner), 2.5);

    if (state.mode === 'trial') {
      if (winner === 0) {
        trialStage += 1;
        trialLosses = 0;
        if (trialStage >= TRIAL_STAGES.length) pendingMatchWinner = 0;
      } else {
        trialLosses += 1;
        if (trialLosses >= 2 || trialRetries <= 0) pendingMatchWinner = 1;
        else trialRetries -= 1;
      }
    } else {
      const needed = roundsToWin(state.mode, state.settings.lives);
      if (state.scores[winner] >= needed) pendingMatchWinner = winner;
      else advanceRound = true;
    }
    publish(null, null);
  }

  function afterRoundEnd() {
    if (pendingMatchWinner !== null) {
      beginMatchEnd(pendingMatchWinner);
      return;
    }

    if (state.mode === 'trial') {
      state.round = trialStage + 1;
      configureTrialStage();
    } else if (advanceRound) {
      state.round += 1;
    }
    beginRound();
  }

  function onlyAliveTeam() {
    aliveTeams.fill(0);
    let count = 0;
    let last = -1;
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i];
      if (!f.alive || down.has(f.id)) continue;
      const team = teamOf(f);
      if (team < 0 || team >= MAX_NUM || aliveTeams[team]) continue;
      aliveTeams[team] = 1;
      count += 1;
      last = team;
    }
    return count === 1 ? last : count === 0 ? null : -1;
  }

  // the one team (a lone fighter in Last Standing) that still has a fighter with lives left: -1 more than one, null none
  function onlyFfaContender() {
    aliveTeams.fill(0);
    let count = 0;
    let last = -1;
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i];
      if ((state.lives[f.id] ?? 0) <= 0) continue;
      const team = teamOf(f);
      if (team < 0 || team >= MAX_NUM || aliveTeams[team]) continue;
      aliveTeams[team] = 1;
      count += 1;
      last = team;
    }
    return count === 1 ? last : count === 0 ? null : -1;
  }

  // deathmatch: build the ranking entries and ask rules.js whether the match is over
  function dmResult(timeUp) {
    const entries = [];
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i], e = state.stats[f.id];
      entries.push({ id: f.id, num: f.num, k: e ? e.k : 0, d: e ? e.d : 0, p: e ? e.p : 0 });
    }
    const r = deathmatchWinner(state.mode, entries, teamOf, state.target, timeUp);
    if (!r.done) return null;
    if (r.draw || r.winner === null || r.winner === undefined) return { winner: null };
    if (state.mode === 'tdm') return { winner: r.winner };
    const f = knownFighter(r.winner);      // deathmatch: the winner is a fighter id; its number is its team
    return { winner: f ? f.num : null };
  }

  function announceKO(victim, by) {
    if (by) ctx.hud?.feed(`${safeName(by)} knocked out ${safeName(victim)}`);
    else ctx.hud?.feed(`${safeName(victim)} was knocked out`);
  }

  function processKO(victimId, byId) {
    if (state.phase !== 'fight' || down.has(victimId)) return;
    const victim = knownFighter(victimId);
    const by = byId === null || byId === undefined ? null : knownFighter(byId);
    if (!victim || (byId !== null && byId !== undefined && !by)) return;

    down.add(victimId);
    victim.alive = false;
    announceKO(victim, by);
    awardKO(state.stats, victimId, by ? by.id : null, !!(victim.status && victim.status.finv > 0));      // a finisher is worth 2

    if (isDeathmatch(state.mode)) {      // endless respawn; the match ends at the kill target
      respawnJobs.push({ id: victimId, t: RESPAWN_TIME });
      const result = dmResult(false);
      if (result) beginMatchEnd(result.winner);
      else publish(null, null);
      return;
    }

    if (usesLives()) {
      const lives = state.lives[victimId];
      if (!Number.isInteger(lives) || lives <= 0 || lives > MAX_LIVES) return;
      state.lives[victimId] = lives - 1;
      if (lives > 1) respawnJobs.push({ id: victimId, t: RESPAWN_TIME });
      const winner = onlyFfaContender();
      if (winner !== -1) endRound(winner);
      else publish(null, null);
      return;
    }

    const winner = onlyAliveTeam();
    if (winner !== -1) endRound(winner);
    else publish(null, null);
  }

  function farthestSpawn(f) {
    const spawns = ctx.arena?.spawns;
    if (!Array.isArray(spawns) || spawns.length === 0) return 0;
    let best = 0;
    let bestDistance = -1;

    for (let i = 0; i < spawns.length; i += 1) {
      const spawn = spawns[i];
      let nearest = Infinity;
      for (let j = 0; j < ctx.fighters.length; j += 1) {
        const enemy = ctx.fighters[j];
        if (enemy === f || !enemy.alive || down.has(enemy.id)) continue;
        if (!Number.isFinite(enemy.b?.x) || !Number.isFinite(enemy.b?.z)) continue;
        const dx = spawn.x - enemy.b.x;
        const dz = spawn.z - enemy.b.z;
        const distance = dx * dx + dz * dz;
        if (distance < nearest) nearest = distance;
      }
      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = i;
      }
    }
    return best;
  }

  function runRespawns(dt) {
    for (let i = respawnJobs.length - 1; i >= 0; i -= 1) {
      const job = respawnJobs[i];
      job.t -= dt;
      if (job.t > 0) continue;
      const f = knownFighter(job.id);
      respawnJobs.splice(i, 1);
      if (!f || state.phase !== 'fight' || (!isDeathmatch(state.mode) && (state.lives[f.id] ?? 0) <= 0)) continue;
      const spawn = farthestSpawn(f);
      down.delete(f.id);
      f.alive = true;
      f.hp = 100;
      if (f.local) {
        ctx.respawn(f, spawn);
        if (f.status && !(f.status.inv > 1.5)) f.status.inv = 1.5;      // a short grace so a respawn is not a free kill
        publish(null, null);
      } else {
        publish([{ id: f.id, spawn }], null);
      }
    }
  }

  function timeoutWinner() {
    healthTotals.fill(0);
    teamPresent.fill(0);
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i];
      const team = teamOf(f);
      if (team < 0 || team >= MAX_NUM) continue;
      const hp = Number.isFinite(f.hp) ? Math.max(0, Math.min(100, f.hp)) : 0;
      healthTotals[team] += hp + (usesLives() ? 1000 * Math.max(0, state.lives[f.id] ?? 0) : 0);
      teamPresent[team] = 1;
    }

    let best = -1;
    let bestHealth = -1;
    let tied = false;
    for (let team = 0; team < MAX_NUM; team += 1) {
      if (!teamPresent[team]) continue;
      if (healthTotals[team] > bestHealth) {
        best = team;
        bestHealth = healthTotals[team];
        tied = false;
      } else if (healthTotals[team] === bestHealth) {
        tied = true;
      }
    }
    return tied || best < 0 ? null : best;
  }

  function sanitizeSettings(settings) {
    const source = isRecord(settings) ? settings : {};
    const mode = SETTING_MODES.has(source.mode) ? source.mode : 'auto';
    return {
      ...cleanRules(source),      // mode, lives, kills, minutes, regen, pickups (rules.js)
      mode,
      bots: cleanBots(source.bots),
      skill: clampInt(source.skill, 0, 3, 1),
      finishers: source.finishers !== false,
    };
  }

  function start(settings) {
    if (!ctx.net.isHost() || state.phase !== 'warmup') return;
    const clean = sanitizeSettings(settings);
    state.settings = clean;

    if (clean.mode !== 'trial') ctx.setBots(clean.bots, clean.skill);
    const count = ctx.fighters.length;
    let mode = clean.mode === 'auto' ? autoMode(count) : clean.mode;
    // Teams only for an even number of 2 to 6 fighters, Last Standing for 3 or more, deathmatch for 2 or more; otherwise the count decides
    if (((mode === 'teams' || mode === 'tdm') && !canTeams(count)) || (mode === 'ffa' && count < 3) || (mode === 'dm' && count < 2)) mode = autoMode(count);
    state.mode = mode;
    state.round = 1;
    state.scores = {};
    state.lives = {};
    state.stats = {};
    state.target = killTarget(mode, clean.kills);
    state.winner = null;
    pendingMatchWinner = null;
    advanceRound = false;
    trialStage = 0;
    trialRetries = 2;
    trialLosses = 0;

    if (state.mode === 'trial') configureTrialStage();
    else assignTeams();
    beginRound();
  }

  function validSettings(value) {
    return isRecord(value)
      && SETTING_MODES.has(value.mode)
      && validBots(value.bots)
      && Number.isInteger(value.skill) && value.skill >= 0 && value.skill <= 3
      && (value.finishers === undefined || typeof value.finishers === 'boolean')
      && validRules(value);
  }

  function validScores(value) {
    if (!isRecord(value)) return false;
    const keys = Object.keys(value);
    if (keys.length > MAX_NUM) return false;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const team = Number(key);
      if (!Number.isInteger(team) || team < 0 || team >= MAX_NUM || String(team) !== key) return false;
      if (!Number.isInteger(value[key]) || value[key] < 0 || value[key] > 99) return false;
    }
    return true;
  }

  function validLives(value) {
    if (!isRecord(value)) return false;
    const keys = Object.keys(value);
    if (keys.length > MAX_NUM) return false;
    for (let i = 0; i < keys.length; i += 1) {
      const id = keys[i];
      if (!knownFighter(id)) return false;
      if (!Number.isInteger(value[id]) || value[id] < 0 || value[id] > MAX_LIVES) return false;
    }
    return true;
  }

  function validStats(value) {
    if (value === undefined) return true;      // an older host sends none
    if (!isRecord(value)) return false;
    const keys = Object.keys(value);
    if (keys.length > MAX_NUM) return false;
    for (let i = 0; i < keys.length; i += 1) {
      const e = value[keys[i]];
      if (!isRecord(e)) return false;
      for (const f of ['k', 'd', 'p']) if (!Number.isInteger(e[f]) || e[f] < 0 || e[f] > 999) return false;
    }
    return true;
  }

  function validIdArray(value) {
    if (!Array.isArray(value) || value.length > MAX_NUM) return false;
    for (let i = 0; i < value.length; i += 1) {
      if (!knownFighter(value[i])) return false;
      for (let j = 0; j < i; j += 1) if (value[j] === value[i]) return false;
    }
    return true;
  }

  function validRespawns(value) {
    if (value === undefined) return true;
    if (!Array.isArray(value) || value.length > MAX_NUM) return false;
    const spawnCount = ctx.arena?.spawns?.length || 12;
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      if (!isRecord(item) || !knownFighter(item.id)) return false;
      if (!Number.isInteger(item.spawn) || item.spawn < 0 || item.spawn >= spawnCount) return false;
      for (let j = 0; j < i; j += 1) if (value[j].id === item.id) return false;
    }
    return true;
  }

  function validPending(value) {
    if (!Array.isArray(value) || value.length > MAX_NUM) return false;
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      if (!isRecord(item) || !knownFighter(item.id)) return false;
      if (!Number.isFinite(item.t) || item.t < 0 || item.t > RESPAWN_TIME) return false;
      for (let j = 0; j < i; j += 1) if (value[j].id === item.id) return false;
    }
    return true;
  }

  // a fighter that left (or that this client has not met yet) is dropped from the lists, not a reason to refuse
  // the whole snapshot: refusing froze every client's match after one person left a free-for-all
  const knownOnly = (o) => { if (!isRecord(o)) return o; const r = {}; for (const id of Object.keys(o)) if (knownFighter(id)) r[id] = o[id]; return r; };
  const knownIds = (a, key) => Array.isArray(a) ? a.filter(x => knownFighter(key ? (isRecord(x) ? x[key] : null) : x)) : a;
  function parseSnapshot(ev) {
    if (!isRecord(ev) || !PHASES.has(ev.phase) || !MODES.has(ev.mode)) return null;
    ev = { ...ev, lives: knownOnly(ev.lives), stats: knownOnly(ev.stats), _down: knownIds(ev._down), _pending: knownIds(ev._pending, 'id'), respawn: knownIds(ev.respawn, 'id') };
    const timer = Number.isFinite(ev.time) ? ev.time : Number.isFinite(ev.t) ? ev.t : NaN;
    if (!Number.isFinite(timer) || timer < 0 || timer > MAX_TIMER) return null;
    if (!Number.isInteger(ev.round) || ev.round < 0 || ev.round > 999) return null;
    if (!validScores(ev.scores) || !validLives(ev.lives) || !validStats(ev.stats) || !validSettings(ev.settings)) return null;
    if (ev.target !== undefined && (!Number.isInteger(ev.target) || ev.target < 0 || ev.target > 30)) return null;
    if (ev.winner !== null && (!Number.isInteger(ev.winner) || ev.winner < 0 || ev.winner >= MAX_NUM)) return null;
    if (ev.rs !== undefined && (!Number.isInteger(ev.rs) || ev.rs < 0)) return null;
    if (!validRespawns(ev.respawn)) return null;

    const downValue = ev._down === undefined ? [] : ev._down;
    const pendingValue = ev._pending === undefined ? [] : ev._pending;
    const trialValue = ev._trial === undefined
      ? { stage: trialStage, retries: trialRetries, losses: trialLosses, human: trialHumanId }
      : ev._trial;
    const flowValue = ev._flow === undefined
      ? { winner: null, advance: false }
      : ev._flow;

    if (!validIdArray(downValue) || !validPending(pendingValue)) return null;
    if (!isRecord(trialValue)
      || !Number.isInteger(trialValue.stage) || trialValue.stage < 0 || trialValue.stage > TRIAL_STAGES.length
      || !Number.isInteger(trialValue.retries) || trialValue.retries < 0 || trialValue.retries > 2
      || !Number.isInteger(trialValue.losses) || trialValue.losses < 0 || trialValue.losses > 2
      || (trialValue.human !== null && !knownFighter(trialValue.human))) return null;
    if (!isRecord(flowValue)
      || (flowValue.winner !== null && (!Number.isInteger(flowValue.winner) || flowValue.winner < 0 || flowValue.winner >= MAX_NUM))
      || typeof flowValue.advance !== 'boolean') return null;

    return {
      phase: ev.phase,
      mode: ev.mode,
      round: ev.round,
      t: timer,
      scores: { ...ev.scores },
      lives: { ...ev.lives },
      stats: ev.stats ? Object.fromEntries(Object.entries(ev.stats).map(([id, e]) => [id, { k: e.k, d: e.d, p: e.p }])) : {},
      target: ev.target ?? 0,
      winner: ev.winner,
      settings: { ...cleanRules(ev.settings), ...ev.settings, finishers: ev.settings.finishers !== false },
      rs: ev.rs ?? null,
      respawn: ev.respawn || null,
      down: downValue.slice(),
      pending: pendingValue.map(item => ({ id: item.id, t: item.t })),
      trial: { ...trialValue },
      flow: { ...flowValue },
    };
  }

  function announcePhase(previousPhase) {
    if (previousPhase === state.phase) return;
    if (state.phase === 'fight') ctx.hud?.card(`Round ${state.round}`, 'Fight!', 1.4);
    else if (state.phase === 'roundEnd') {
      if (state.winner === null) ctx.hud?.card('Round Draw', 'Round replayed', 2.5);
      else ctx.hud?.card('Round Winner', winnerLabel(state.winner), 2.5);
    } else if (state.phase === 'matchEnd' && state.winner !== null) {
      ctx.hud?.card('Match Winner', winnerLabel(state.winner), 3);
    }
  }

  function applySnapshot(parsed) {
    const previousPhase = state.phase;
    state.phase = parsed.phase;
    state.mode = parsed.mode;
    state.round = parsed.round;
    state.t = parsed.t;
    state.scores = parsed.scores;
    state.lives = parsed.lives;
    state.stats = parsed.stats;
    state.target = parsed.target;
    state.winner = parsed.winner;
    state.settings = parsed.settings;
    pendingMatchWinner = parsed.flow.winner;
    advanceRound = parsed.flow.advance;
    trialStage = parsed.trial.stage;
    trialRetries = parsed.trial.retries;
    trialLosses = parsed.trial.losses;
    trialHumanId = parsed.trial.human;
    // the round-start signal: the host cleared its spells and props at beginRound; every client does the same once.
    // The first snapshot a client sees (welcome or a join) only sets the mark, so a late joiner keeps what sync sent it.
    if (parsed.rs !== null) {
      if (seenSerial !== null && parsed.rs !== seenSerial) ctx.spells?.clear?.();
      seenSerial = parsed.rs;
      roundSerial = parsed.rs;      // a client that becomes host carries the count on
    }

    down.clear();
    for (let i = 0; i < parsed.down.length; i += 1) down.add(parsed.down[i]);
    respawnJobs.length = 0;
    for (let i = 0; i < parsed.pending.length; i += 1) respawnJobs.push(parsed.pending[i]);

    assignTeams();
    for (let i = 0; i < ctx.fighters.length; i += 1) {
      const f = ctx.fighters[i], alive = !down.has(f.id);
      // a knocked-out local fighter comes back only through respawn(): reviving it here left it at 0 hp and,
      // in warm-up (no 'down' list), stopped the warm-up respawn timer for good
      if (!(alive && f.local && f.hp <= 0)) f.alive = alive;
    }
    setFrozen(state.phase === 'countdown' || state.phase === 'roundEnd' || state.phase === 'matchEnd');

    if (parsed.respawn && ctx.me) {
      for (let i = 0; i < parsed.respawn.length; i += 1) {
        const item = parsed.respawn[i];
        if (item.id === ctx.me.id) ctx.respawn(ctx.me, item.spawn);
      }
    }
    announcePhase(previousPhase);
  }

  function onKO(victimId, byId) {
    const victim = knownFighter(victimId);
    const by = byId === null || byId === undefined ? null : knownFighter(byId);
    if (!victim || (byId !== null && byId !== undefined && !by) || state.phase !== 'fight') return;

    if (!ctx.net.isHost()) {
      if (down.has(victimId)) return;
      down.add(victimId);
      victim.alive = false;
      ctx.net.ev('ko', { victim: victimId, by: by ? by.id : null });
      return;
    }
    processKO(victimId, by ? by.id : null);
  }

  function onNet(ev) {
    if (!isRecord(ev)) return;
    if (ev.t === 'match') {
      if (ctx.net.isHost()) return;
      const parsed = parseSnapshot(ev);
      if (parsed) applySnapshot(parsed);
      return;
    }
    if (ev.t !== 'ko' || !ctx.net.isHost()) return;
    if (typeof ev.victim !== 'string') return;
    if (ev.by !== null && ev.by !== undefined && typeof ev.by !== 'string') return;
    if (!knownFighter(ev.victim)) return;
    if (ev.by !== null && ev.by !== undefined && !knownFighter(ev.by)) return;
    if (ev.from !== undefined && (typeof ev.from !== 'string' || ev.from !== ev.victim)) return;
    processKO(ev.victim, ev.by ?? null);
  }

  function sync(to) {
    if (!ctx.net.isHost() || typeof to !== 'string' || to.length === 0 || to.length > 128) return;
    publish(null, to);
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (dt > 0.25) dt = 0.25;

    const host = !!ctx.net.isHost();
    if (host !== wasHost) {
      wasHost = host;
      publishTimer = 0;
      if (host) publish(null, null);
    }

    if (state.t > 0) {
      state.t -= dt;
      if (state.t < 0) state.t = 0;
    }
    if (!host) return;

    if (state.phase === 'fight' && respawnJobs.length > 0) runRespawns(dt);

    if (state.t <= 0) {
      if (state.phase === 'countdown') beginFight();
      else if (state.phase === 'fight') {
        if (isDeathmatch(state.mode)) { const r = dmResult(true); beginMatchEnd(r ? r.winner : null); }
        else endRound(timeoutWinner());
      }
      else if (state.phase === 'roundEnd') afterRoundEnd();
      else if (state.phase === 'matchEnd') returnToWarmup();
    }

    publishTimer += dt;
    if (publishTimer >= 0.5) publish(null, null);
  }

  // after the host changed the arena everyone is back in warm-up there; the host panel's choices come along
  function setSettings(settings) {
    if (state.phase === 'warmup') { state.settings = sanitizeSettings(settings); publish(null, null); }      // the lobby and late joiners read the settings from the room snapshot
  }

  // would this fighter's knock-out end the match? (a finisher that ends the match is watched by every client)
  function decisive(victimId) {
    const victim = knownFighter(victimId);
    if (!victim || state.phase !== 'fight' || down.has(victimId)) return false;
    if (isDeathmatch(state.mode)) {      // would one more knock-out by someone else reach the target? (no state is changed)
      const own = teamOf(victim), sums = {};
      for (let i = 0; i < ctx.fighters.length; i += 1) {
        const f = ctx.fighters[i], t = teamOf(f), e = state.stats[f.id];
        sums[t] = (sums[t] || 0) + (e ? e.k : 0);
      }
      for (const t of Object.keys(sums)) if (Number(t) !== own && sums[t] + 1 >= state.target) return true;
      return false;
    }
    let winner = -1;
    if (usesLives()) {
      if ((state.lives[victimId] ?? 0) > 1) return false;
      const lives = state.lives[victimId];
      state.lives[victimId] = 0;
      winner = onlyFfaContender();
      state.lives[victimId] = lives;
    } else {
      down.add(victimId);
      winner = onlyAliveTeam();
      down.delete(victimId);
    }
    if (winner === -1 || winner === null) return false;
    if (state.mode === 'trial') return winner === 1 ? trialLosses + 1 >= 2 || trialRetries <= 0 : trialStage + 1 >= TRIAL_STAGES.length;
    return scoreFor(winner) + 1 >= roundsToWin(state.mode, state.settings.lives);
  }

  return { state, start, update, onKO, teamOf, onNet, sync, setSettings, decisive };
}
