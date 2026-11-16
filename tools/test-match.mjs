import assert from 'node:assert/strict';
import './stubs.mjs';
import { fakeNet } from './stubs.mjs';
import { createMatch } from '../public/js/match.js';

const DT = 1 / 60;
const RULE_DEFAULTS = { lives: null, kills: null, minutes: 5, regen: true, pickups: true };      // rules.js cleanRules defaults

function fighter(id, num, options = {}) {
  const normalized = Object.assign({ name: undefined, bot: false, local: true, hp: 100 }, options);
  return {
    id,
    num,
    name: normalized.name ?? id,
    bot: normalized.bot,
    local: normalized.local,
    team: -1,
    alive: true,
    hp: normalized.hp,
  };
}

function makeCtx(initialFighters, initiallyHost = true) {
  let host = initiallyHost;
  let clock = 0;
  const net = fakeNet(initiallyHost);
  const respawns = new Array();
  const freezes = new Array();
  const botCalls = new Array();
  const room = new Array();
  const cards = new Array();
  const feed = new Array();
  let clears = 0;

  net.isHost = () => host;
  net.now = () => clock;
  net.setRoom = snapshot => room.push(structuredClone(snapshot));

  const ctx = {
    fighters: initialFighters,
    me: initialFighters.find(f => !f.bot) ?? null,
    arena: {
      spawns: [
        { x: -12, y: 0, z: -12 }, { x: -4, y: 0, z: -12 },
        { x: 4, y: 0, z: -12 }, { x: 12, y: 0, z: -12 },
        { x: -12, y: 0, z: 12 }, { x: -4, y: 0, z: 12 },
        { x: 4, y: 0, z: 12 }, { x: 12, y: 0, z: 12 },
      ],
    },
    net,
    now: () => clock,
    spells: { clear() { clears += 1; } },
    freeze(on) { freezes.push(on); },
    respawn(f, spawn) {
      respawns.push({ id: f.id, spawn });
      f.alive = true;
      f.hp = 100;
    },
    setBots(n, skill) {
      botCalls.push([n, skill]);
      for (let i = ctx.fighters.length - 1; i >= 0; i -= 1) {
        if (ctx.fighters[i].bot) ctx.fighters.splice(i, 1);
      }
      for (let i = 0; i < n; i += 1) {
        ctx.fighters.push(fighter(`bot${i}`, 6 + i, {
          bot: true,
          local: true,
          name: `Bot ${i + 1}`,
        }));
      }
    },
    hud: {
      card(title, sub, secs) { cards.push([title, sub, secs]); },
      feed(text) { feed.push(text); },
    },
  };

  return {
    ctx,
    net,
    respawns,
    freezes,
    botCalls,
    room,
    cards,
    feed,
    get clears() { return clears; },
    setHost(value) { host = value; },
    advanceClock(dt) { clock += dt; },
  };
}

function step(env, match, seconds) {
  const frames = Math.ceil(seconds * 60);
  for (let i = 0; i < frames; i += 1) {
    env.advanceClock(DT);
    match.update(DT);
  }
}

function enterFight(env, match) {
  step(env, match, 3.1);
  assert.equal(match.state.phase, 'fight');
}

function nextFight(env, match) {
  step(env, match, 3.6);
  assert.equal(match.state.phase, 'countdown');
  enterFight(env, match);
}

function knockOutAll(match, ids, by) {
  for (const id of ids) match.onKO(id, by);
}

function testDuel() {
  const env = makeCtx([fighter('a', 0, { name: 'A' }), fighter('b', 1, { name: 'B' })]);
  const match = createMatch(env.ctx);

  assert.equal(match.state.phase, 'warmup');
  match.start({ mode: 'auto', bots: 0, skill: 0 });
  assert.equal(match.state.mode, 'duel');
  assert.equal(match.state.phase, 'countdown');
  assert.equal(env.clears, 1);
  assert.equal(env.respawns.length, 2);
  assert.equal(env.freezes[env.freezes.length - 1], true);

  for (let round = 1; round <= 3; round += 1) {
    enterFight(env, match);
    assert.equal(env.freezes[env.freezes.length - 1], false);
    match.onKO('b', 'a');
    assert.equal(match.state.phase, 'roundEnd');
    assert.equal(match.state.scores[0], round);
    if (round < 3) {
      step(env, match, 3.6);
      assert.equal(match.state.phase, 'countdown');
      assert.equal(env.clears, round + 1);
      assert.equal(env.respawns.length, (round + 1) * 2);
    }
  }

  step(env, match, 3.6);
  assert.equal(match.state.phase, 'matchEnd');
  assert.equal(match.state.winner, 0);
  assert.equal(match.state.scores[0], 3);
  step(env, match, 8.1);
  assert.equal(match.state.phase, 'warmup');
  console.log('ok 1 - duel phases, scores, freeze, and round reset');
}

function eliminateFfa(env, match, victim, by) {
  for (let life = 2; life >= 0; life -= 1) {
    match.onKO(victim, by);
    assert.equal(match.state.lives[victim], life);
    if (life > 0) {
      const before = env.respawns.length;
      step(env, match, 2.9);
      assert.equal(env.respawns.length, before);
      step(env, match, 0.2);
      assert.ok(env.respawns.length > before);
      assert.equal(match.state.phase, 'fight');
    }
  }
}

function testFfa() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2)]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'ffa', bots: 0, skill: 0 });
  enterFight(env, match);

  eliminateFfa(env, match, 'b', 'a');
  eliminateFfa(env, match, 'c', 'a');
  assert.equal(match.state.phase, 'roundEnd');
  assert.equal(match.state.scores[0], 1);

  nextFight(env, match);
  assert.deepEqual(match.state.lives, { a: 3, b: 3, c: 3 });
  eliminateFfa(env, match, 'b', 'a');
  eliminateFfa(env, match, 'c', 'a');
  assert.equal(match.state.scores[0], 2);
  step(env, match, 3.6);
  assert.equal(match.state.phase, 'matchEnd');
  assert.equal(match.state.winner, 0);
  console.log('ok 2 - ffa lives, delayed respawn, and first to two');
}

function testTeams() {
  const env = makeCtx([
    fighter('a', 0), fighter('b', 1), fighter('c', 2), fighter('d', 3),
  ]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'teams', bots: 0, skill: 0 });
  assert.deepEqual(env.ctx.fighters.map(f => match.teamOf(f)), [0, 1, 0, 1]);
  enterFight(env, match);
  match.onKO('b', 'a');
  assert.equal(match.state.phase, 'fight');
  match.onKO('d', 'c');
  assert.equal(match.state.phase, 'roundEnd');
  assert.equal(match.state.scores[0], 1);
  console.log('ok 3 - teams alternate and require both opponents down');
}

function testTrial() {
  const env = makeCtx([fighter('hero', 0, { name: 'Hero' })]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'trial', bots: 0, skill: 0 });
  assert.deepEqual(env.botCalls[0], [1, 0]);

  for (let stage = 0; stage < 4; stage += 1) {
    enterFight(env, match);
    const bots = env.ctx.fighters.filter(f => f.bot).map(f => f.id);
    knockOutAll(match, bots, 'hero');
    assert.equal(match.state.phase, 'roundEnd');
    step(env, match, 3.6);
    assert.equal(match.state.phase, 'countdown');
  }
  assert.deepEqual(env.botCalls.slice(0, 5), [[1, 0], [1, 1], [1, 2], [2, 1], [2, 2]]);

  enterFight(env, match);
  match.onKO('hero', 'bot0');
  assert.equal(match.state.phase, 'roundEnd');
  step(env, match, 3.6);
  assert.equal(match.state.phase, 'countdown');
  enterFight(env, match);
  match.onKO('hero', 'bot0');
  step(env, match, 3.6);
  assert.equal(match.state.phase, 'matchEnd');
  assert.equal(match.state.winner, 1);
  console.log('ok 4 - trial stages and two-failure termination');
}

function testTimeout() {
  const env = makeCtx([fighter('a', 0, { hp: 80 }), fighter('b', 1, { hp: 40 })]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'duel', bots: 0, skill: 0 });
  enterFight(env, match);
  env.ctx.fighters[0].hp = 80;
  env.ctx.fighters[1].hp = 40;
  step(env, match, 150.1);
  assert.equal(match.state.phase, 'roundEnd');
  assert.equal(match.state.winner, 0);
  assert.equal(match.state.scores[0], 1);
  console.log('ok 5 - time-out awards the healthiest side');
}

function deliver(source, targetMatch, cursor) {
  while (cursor.i < source.net.sent.length) {
    const ev = source.net.sent[cursor.i++];
    if (ev.t === 'match' || ev.t === 'ko') targetMatch.onNet(structuredClone(ev));
  }
}

function pairedStep(firstEnv, firstMatch, secondEnv, secondMatch, seconds, firstCursor, secondCursor) {
  const frames = Math.ceil(seconds * 60);
  for (let i = 0; i < frames; i += 1) {
    firstEnv.advanceClock(DT);
    secondEnv.advanceClock(DT);
    firstMatch.update(DT);
    deliver(firstEnv, secondMatch, firstCursor);
    secondMatch.update(DT);
    deliver(secondEnv, firstMatch, secondCursor);
  }
}

function comparableState(state) {
  const copy = structuredClone(state);
  delete copy.t;
  return copy;
}

function testNetworkingAndMigration() {
  const firstEnv = makeCtx([
    fighter('a', 0, { local: true }), fighter('b', 1, { local: false }),
  ], true);
  const secondEnv = makeCtx([
    fighter('a', 0, { local: false }), fighter('b', 1, { local: true }),
  ], false);
  secondEnv.ctx.me = secondEnv.ctx.fighters[1];
  const first = createMatch(firstEnv.ctx);
  const second = createMatch(secondEnv.ctx);
  const firstCursor = { i: 0 };
  const secondCursor = { i: 0 };

  first.start({ mode: 'duel', bots: 0, skill: 0 });
  deliver(firstEnv, second, firstCursor);
  pairedStep(firstEnv, first, secondEnv, second, 3.1, firstCursor, secondCursor);

  for (let round = 0; round < 2; round += 1) {
    first.onKO('b', 'a');
    deliver(firstEnv, second, firstCursor);
    pairedStep(firstEnv, first, secondEnv, second, 3.6, firstCursor, secondCursor);
    pairedStep(firstEnv, first, secondEnv, second, 3.1, firstCursor, secondCursor);
  }

  assert.deepEqual(comparableState(second.state), comparableState(first.state));
  assert.ok(Math.abs(second.state.t - first.state.t) < 0.6);

  firstEnv.setHost(false);
  secondEnv.setHost(true);
  second.onKO('b', 'a');
  deliver(secondEnv, first, secondCursor);
  pairedStep(firstEnv, first, secondEnv, second, 3.6, firstCursor, secondCursor);
  assert.equal(second.state.phase, 'matchEnd');
  assert.equal(second.state.winner, 0);
  assert.deepEqual(comparableState(second.state), comparableState(first.state));
  assert.ok(Math.abs(second.state.t - first.state.t) < 0.6);
  console.log('ok 6 - snapshots converge and a migrated host continues');
}

function testMalformedNetwork() {
  const clientEnv = makeCtx([fighter('a', 0), fighter('b', 1)], false);
  const client = createMatch(clientEnv.ctx);
  const beforeClient = structuredClone(client.state);
  const huge = Array.from({ length: 100 }, (_, i) => ({ id: `x${i}`, spawn: i }));
  const badMatches = [
    null,
    { t: 'match', phase: 'wat', mode: 'duel', round: 1, scores: {}, lives: {}, winner: null, settings: { mode: 'auto', bots: 0, skill: 0 } },
    { t: 'match', phase: 'fight', mode: 'duel', round: 1, time: Number.NaN, scores: {}, lives: {}, winner: null, settings: { mode: 'auto', bots: 0, skill: 0 } },
    { t: 'match', phase: 'fight', mode: 'duel', round: 1, scores: {}, lives: { stranger: 3 }, winner: null, settings: { mode: 'auto', bots: 0, skill: 0 } },
    { t: 'match', phase: 'fight', mode: 'duel', round: 1, scores: {}, lives: {}, winner: null, settings: { mode: 'auto', bots: 0, skill: 0 }, respawn: huge },
  ];
  for (const ev of badMatches) assert.doesNotThrow(() => client.onNet(ev));
  assert.deepEqual(client.state, beforeClient);

  const hostEnv = makeCtx([fighter('a', 0), fighter('b', 1)], true);
  const host = createMatch(hostEnv.ctx);
  host.start({ mode: 'duel', bots: 0, skill: 0 });
  enterFight(hostEnv, host);
  const beforeHost = structuredClone(host.state);
  const badKos = [
    { t: 'ko', victim: 4, by: 'a' },
    { t: 'ko', victim: 'stranger', by: 'a' },
    { t: 'ko', victim: 'b', by: 'stranger' },
    { t: 'ko', victim: 'b', by: Number.NaN },
  ];
  for (const ev of badKos) assert.doesNotThrow(() => host.onNet(ev));
  assert.deepEqual(host.state, beforeHost);
  console.log('ok 7 - malformed match and ko events are inert');
}

// warm-up on a non-host client: the host's 2 Hz snapshot has no 'down' list, and it used to set a knocked-out
// local fighter back to alive at 0 hp, which also stopped main.js's warm-up respawn timer for good
function testWarmupSnapshotKeepsLocalKO() {
  const hostEnv = makeCtx([fighter('a', 0, { local: true }), fighter('b', 1, { local: false })], true);
  const clientEnv = makeCtx([fighter('a', 0, { local: false }), fighter('b', 1, { local: true })], false);
  const host = createMatch(hostEnv.ctx), client = createMatch(clientEnv.ctx);
  const me = clientEnv.ctx.fighters[1];
  me.alive = false; me.hp = 0;
  host.sync && host.sync();
  step(hostEnv, host, 1.2);
  assert.ok(hostEnv.net.sent.some(ev => ev.t === 'match'), 'host published a warm-up snapshot');
  deliver(hostEnv, client, { i: 0 });
  assert.equal(client.state.phase, 'warmup');
  assert.equal(me.alive, false, 'a knocked-out local fighter stays down until it respawns');
  assert.equal(clientEnv.ctx.fighters[0].alive, true, 'remote fighters still follow the snapshot');
  console.log('ok 8 - a warm-up snapshot does not revive a knocked-out local fighter');
}

// the arena change (ROUND3.md section 4): the host's snapshot names its arena; after the reload the kept settings come
// back in warm-up only and are cleaned; an arena with fewer than 8 spawns still gets valid spawn indices
function testArenaFlow() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1)]);
  env.ctx.arenaId = 'naraka';
  const match = createMatch(env.ctx);
  step(env, match, 1.2);
  const snap = env.net.sent.filter(ev => ev.t === 'match').pop();
  assert.equal(snap && snap.arena, 'naraka', 'the match snapshot carries the arena');
  assert.ok(env.room.length && env.room[env.room.length - 1].arena === 'naraka', 'and so does the room copy');
  assert.equal(typeof match.setSettings, 'function');
  match.setSettings({ mode: 'teams', bots: 9, skill: -4, junk: 1 });
  assert.deepEqual(match.state.settings, { mode: 'teams', bots: 5, skill: 0, finishers: true, ...RULE_DEFAULTS }, 'kept settings are cleaned');
  match.setSettings({ mode: 'nonsense' }); assert.equal(match.state.settings.mode, 'auto');
  match.start({ mode: 'duel', bots: 0, skill: 0 }); assert.notEqual(match.state.phase, 'warmup');
  match.setSettings({ mode: 'ffa', bots: 2, skill: 2 }); assert.equal(match.state.settings.mode, 'duel', 'not while a match runs');
  const small = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2), fighter('d', 3)]);
  small.ctx.arena.spawns.length = 3;
  const m2 = createMatch(small.ctx);
  m2.start({ mode: 'ffa', bots: 0, skill: 0 });
  for (const r of small.respawns) assert.ok(r.spawn >= 0 && r.spawn < 3, 'spawn index inside a 3-spawn arena: ' + r.spawn);
  assert.ok(small.respawns.length >= 4);
  console.log('ok 9 - arena in the snapshot, kept settings, any spawn count');
}

// ROUND4.md section 1: six fighters, modes by count, 3 v 3, twelve spawns split by team
const ring12 = () => Array.from({ length: 12 }, (_, i) => ({ x: Math.sin(i / 12 * Math.PI * 2) * 20, y: 0, z: Math.cos(i / 12 * Math.PI * 2) * 20 }));
function testModesByCount() {
  const want = { 1: 'trial', 2: 'duel', 3: 'ffa', 4: 'teams', 5: 'ffa', 6: 'teams' };
  for (let n = 2; n <= 6; n += 1) {
    const env = makeCtx(Array.from({ length: n }, (_, i) => fighter('p' + i, i)));
    env.ctx.arena.spawns = ring12();
    const match = createMatch(env.ctx);
    match.start({ mode: 'auto', bots: 0, skill: 0 });
    assert.equal(match.state.mode, want[n], n + ' fighters');
    const spots = env.respawns.map(r => r.spawn);
    assert.equal(new Set(spots).size, n, 'every fighter has its own spawn');
  }
  // the host's choice: Free-for-all for 3 or more, Teams only for 4 or 6
  const pick = (n, mode) => { const env = makeCtx(Array.from({ length: n }, (_, i) => fighter('p' + i, i))); const m = createMatch(env.ctx); m.start({ mode, bots: 0, skill: 0 }); return m.state.mode; };
  assert.equal(pick(4, 'ffa'), 'ffa'); assert.equal(pick(6, 'ffa'), 'ffa'); assert.equal(pick(3, 'ffa'), 'ffa');
  assert.equal(pick(5, 'teams'), 'ffa', 'no uneven teams'); assert.equal(pick(3, 'teams'), 'ffa'); assert.equal(pick(2, 'ffa'), 'duel');
  // a duel or free-for-all on twelve spawns: even indices first
  const env = makeCtx(Array.from({ length: 6 }, (_, i) => fighter('p' + i, i)));
  env.ctx.arena.spawns = ring12();
  createMatch(env.ctx).start({ mode: 'ffa', bots: 0, skill: 0 });
  assert.deepEqual(env.respawns.map(r => r.spawn).sort((a, b) => a - b), [0, 2, 4, 6, 8, 10]);
  console.log('ok 10 - modes by count, the host\'s choice, even spawns first');
}

function testTeams3v3() {
  // two people (num 0, 1) and four AI (num 6..9), as main.js seats them
  const fs = [fighter('a', 0), fighter('b', 1), fighter('bot0', 6, { bot: true }), fighter('bot1', 7, { bot: true }), fighter('bot2', 8, { bot: true }), fighter('bot3', 9, { bot: true })];
  const env = makeCtx(fs);
  env.ctx.arena.spawns = ring12();
  env.ctx.setBots = () => {};
  const match = createMatch(env.ctx);
  match.start({ mode: 'auto', bots: 'fill6', skill: 1 });
  assert.equal(match.state.mode, 'teams');
  assert.equal(match.state.settings.bots, 'fill6');
  const teams = fs.map(f => match.teamOf(f));
  assert.deepEqual(teams, [0, 1, 0, 1, 0, 1], 'three on each side');
  for (const r of env.respawns) {
    const t = match.teamOf(fs.find(f => f.id === r.id));
    assert.ok(t === 0 ? r.spawn < 6 : r.spawn >= 6 && r.spawn < 12, 'team ' + t + ' spawn ' + r.spawn);
  }
  enterFight(env, match);
  const team1 = fs.filter(f => match.teamOf(f) === 1).map(f => f.id);
  assert.equal(match.decisive(team1[0]), false, 'two of the team still stand');
  match.onKO(team1[0], 'a'); match.onKO(team1[1], 'a');
  assert.equal(match.state.phase, 'fight', 'one of three still stands');
  assert.equal(match.decisive(team1[2]), false, 'round one of three: not the match');
  match.onKO(team1[2], 'a');
  assert.equal(match.state.phase, 'roundEnd');
  assert.equal(match.state.scores[0], 1);
  for (let round = 2; round <= 3; round += 1) {
    nextFight(env, match);
    match.onKO(team1[0], 'a'); match.onKO(team1[1], 'a');
    assert.equal(match.decisive(team1[2]), round === 3, 'the last knock-out of round ' + round);
    match.onKO(team1[2], 'a');
  }
  step(env, match, 3.6);
  assert.equal(match.state.phase, 'matchEnd'); assert.equal(match.state.winner, 0);
  // per-num state reaches nums past 7: an ffa of six with AI nums 6..9 keeps its scores and lives valid on a client
  const fenv = makeCtx(fs.map(f => fighter(f.id, f.num, { bot: f.bot })));
  fenv.ctx.setBots = () => {};
  const host = createMatch(fenv.ctx);
  host.start({ mode: 'ffa', bots: 4, skill: 0 });
  enterFight(fenv, host);
  for (const id of ['a', 'b', 'bot0', 'bot1']) for (let l = 0; l < 3; l += 1) { host.onKO(id, 'bot3'); step(fenv, host, 3.2); }
  assert.equal(host.decisive('bot2'), false, 'ffa: three lives left');
  for (let l = 0; l < 2; l += 1) { host.onKO('bot2', 'bot3'); step(fenv, host, 3.2); }
  assert.equal(host.decisive('bot2'), false, 'round one of two');
  host.onKO('bot2', 'bot3');
  assert.equal(host.state.phase, 'roundEnd'); assert.equal(host.state.scores[9], 1, 'num 9 scores');
  const cenv = makeCtx(fs.map(f => fighter(f.id, f.num, { bot: f.bot, local: false })), false);
  const client = createMatch(cenv.ctx);
  deliver(fenv, client, { i: 0 });
  assert.equal(client.state.phase, 'roundEnd'); assert.equal(client.state.scores[9], 1);
  console.log('ok 11 - teams 3 v 3, team spawns, nums past 7, and the decisive knock-out');
}

function testFinishersSetting() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1)]);
  const match = createMatch(env.ctx);
  assert.equal(match.state.settings.finishers, true, 'on by default');
  assert.equal(match.state.settings.bots, 'fill4', 'fill to 4 by default');
  match.setSettings({ mode: 'auto', bots: 'fill6', skill: 1, finishers: false });
  assert.deepEqual(match.state.settings, { mode: 'auto', bots: 'fill6', skill: 1, finishers: false, ...RULE_DEFAULTS });
  match.setSettings({ mode: 'auto', bots: 'fill9', skill: 1, finishers: 'no' });
  assert.deepEqual(match.state.settings, { mode: 'auto', bots: 'fill4', skill: 1, finishers: true, ...RULE_DEFAULTS }, 'junk is cleaned');
  match.start({ mode: 'duel', bots: 0, skill: 0, finishers: false });
  assert.equal(match.state.settings.finishers, false);
  const client = createMatch(makeCtx([fighter('a', 0, { local: false }), fighter('b', 1)], false).ctx);
  deliver(env, client, { i: 0 });
  assert.equal(client.state.settings.finishers, false, 'the setting reaches every client');
  const before = structuredClone(client.state);
  client.onNet({ ...env.net.sent.filter(e => e.t === 'match').pop(), settings: { mode: 'auto', bots: 0, skill: 0, finishers: 'x' } });
  assert.deepEqual(client.state, before, 'a malformed finishers value is refused');
  console.log('ok 12 - the finishers setting');
}

// ROUND4.md section 6: the host clears at round start; every client clears once on the round-start signal
function testRoundResetSignal() {
  const hostEnv = makeCtx([fighter('a', 0, { local: true }), fighter('b', 1, { local: false })], true);
  const clientEnv = makeCtx([fighter('a', 0, { local: false }), fighter('b', 1, { local: true })], false);
  clientEnv.ctx.me = clientEnv.ctx.fighters[1];
  const host = createMatch(hostEnv.ctx), client = createMatch(clientEnv.ctx);
  const hc = { i: 0 }, cc = { i: 0 };
  pairedStep(hostEnv, host, clientEnv, client, 1.2, hc, cc);
  assert.equal(clientEnv.clears, 0, 'warm-up snapshots clear nothing');
  host.start({ mode: 'duel', bots: 0, skill: 0 });
  pairedStep(hostEnv, host, clientEnv, client, 3.2, hc, cc);
  assert.equal(hostEnv.clears, 1); assert.equal(clientEnv.clears, 1, 'the client cleared at round start');
  pairedStep(hostEnv, host, clientEnv, client, 2, hc, cc);
  assert.equal(clientEnv.clears, 1, 'once per round, not per snapshot');
  host.onKO('b', 'a');
  pairedStep(hostEnv, host, clientEnv, client, 3.8, hc, cc);
  assert.equal(host.state.phase, 'countdown'); assert.equal(hostEnv.clears, 2); assert.equal(clientEnv.clears, 2, 'and again next round');
  // a late joiner's first snapshot only sets the mark: it keeps what the host's sync sent it
  const lateEnv = makeCtx([fighter('a', 0, { local: false }), fighter('b', 1, { local: false }), fighter('c', 2)], false);
  const late = createMatch(lateEnv.ctx);
  host.sync('late'); deliver(hostEnv, late, { i: hostEnv.net.sent.length - 1 });
  assert.equal(late.state.phase, 'countdown'); assert.equal(lateEnv.clears, 0);
  console.log('ok 13 - the round-start signal clears spells and props on every client');
}

// a person who left mid free-for-all stays in the host's lives and down list: clients must still take the snapshot
function testLeaverKeepsSync() {
  const hostEnv = makeCtx([fighter('a', 0), fighter('b', 1, { local: false }), fighter('c', 2, { local: false })], true);
  const host = createMatch(hostEnv.ctx);
  host.start({ mode: 'ffa', bots: 0, skill: 0 });
  enterFight(hostEnv, host);
  host.onKO('c', 'a');
  hostEnv.ctx.fighters.splice(2, 1);      // c leaves; the host's state still names it
  step(hostEnv, host, .6);
  const clientEnv = makeCtx([fighter('a', 0, { local: false }), fighter('b', 1)], false);
  const client = createMatch(clientEnv.ctx);
  deliver(hostEnv, client, { i: hostEnv.net.sent.length - 1 });
  assert.equal(client.state.phase, 'fight', 'the snapshot naming a departed fighter is still taken');
  assert.equal(client.state.mode, 'ffa');
  assert.ok(!('c' in client.state.lives), 'the departed fighter is dropped from lives');
  console.log('ok 14 - a fighter leaving mid-match does not freeze the clients');
}

// round 6: the warm-up is everyone for himself. Before, the match was created with one fighter (autoMode(1) = 'trial') and the
// mode stayed 'trial' through the warm-up, so every bot sat on team 1 against the person: four or five bots on him alone.
function testWarmupNoSides() {
  const env = makeCtx([fighter('me', 0), fighter('bot0', 1, { bot: true }), fighter('bot1', 2, { bot: true }), fighter('bot2', 3, { bot: true })]);
  const match = createMatch(env.ctx);
  assert.equal(match.state.phase, 'warmup');
  const t = env.ctx.fighters.map(f => match.teamOf(f));
  assert.equal(new Set(t).size, t.length, 'warm-up: no two fighters share a side: ' + t);
  match.start({ mode: 'trial', bots: 0, skill: 0 });
  assert.ok(env.ctx.fighters.every(f => match.teamOf(f) === (f.bot ? 1 : 0)), 'a trial match still puts the AI on one side');
  console.log('ok - warm-up has no sides (no bot team against the person)');
}

// ---------- round 7: game types, lives, kills/minutes limits, stats (docs/ROUND7-MODES.md) ----------
function testDeathmatch() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2)]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'dm', bots: 0, skill: 0, kills: 5 });
  assert.equal(match.state.mode, 'dm');
  assert.equal(match.state.target, 5);
  assert.deepEqual(env.ctx.fighters.map(f => match.teamOf(f)), [0, 1, 2], 'dm: everyone is a side');
  enterFight(env, match);
  assert.equal(match.state.t > 299 && match.state.t <= 300, true, 'default 5 minutes');
  for (let i = 0; i < 4; i += 1) { match.onKO('b', 'a'); step(env, match, 3.1); }
  assert.equal(match.state.phase, 'fight', 'dm: still fighting below the target');
  assert.equal(match.state.stats.a.k, 4);
  assert.equal(match.state.stats.b.d, 4);
  assert.ok(env.respawns.filter(r => r.id === 'b').length >= 4, 'dm: endless respawn (no lives)');
  assert.deepEqual(match.state.lives, {}, 'dm: no lives');
  match.onKO('c', 'a');
  assert.equal(match.state.phase, 'matchEnd', 'dm: the fifth kill ends the match');
  assert.equal(match.state.winner, 0, 'dm: the winner number is the fighter number');
  assert.equal(match.state.stats.a.p, 5);
  step(env, match, 8.1);
  assert.equal(match.state.phase, 'warmup');
  assert.deepEqual(match.state.stats, {}, 'stats are cleared back in warm-up');
  console.log('ok 20 - deathmatch to the kill target, endless respawn, stats');
}

function testDeathmatchTime() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1)]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'dm', bots: 0, skill: 0, minutes: 2, kills: 30 });
  enterFight(env, match);
  assert.ok(match.state.t > 119 && match.state.t <= 120, 'minutes setting');
  match.onKO('b', 'a');
  step(env, match, 121);
  assert.equal(match.state.phase, 'matchEnd', 'dm: the clock ends it');
  assert.equal(match.state.winner, 0, 'dm: most points wins on time');

  const env2 = makeCtx([fighter('a', 0), fighter('b', 1)]);
  const m2 = createMatch(env2.ctx);
  m2.start({ mode: 'dm', bots: 0, skill: 0, minutes: 2, kills: 30 });
  enterFight(env2, m2);
  step(env2, m2, 121);
  assert.equal(m2.state.phase, 'matchEnd');
  assert.equal(m2.state.winner, null, 'dm: nobody scored is a draw');
  assert.ok(env2.cards.some(c => c[0] === 'Draw'));
  console.log('ok 21 - deathmatch time limit, winner and draw');
}

function testTeamDeathmatch() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2), fighter('d', 3)]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'tdm', bots: 0, skill: 0, kills: 5 });
  assert.equal(match.state.mode, 'tdm');
  assert.deepEqual(env.ctx.fighters.map(f => match.teamOf(f)), [0, 1, 0, 1], 'tdm: teams alternate');
  enterFight(env, match);
  match.onKO('b', 'a'); step(env, match, 3.1);
  match.onKO('d', 'c'); step(env, match, 3.1);
  match.onKO('b', 'c'); step(env, match, 3.1);
  match.onKO('d', 'a'); step(env, match, 3.1);
  assert.equal(match.state.phase, 'fight', 'tdm: the team total is 4');
  assert.equal(match.decisive('b'), true, 'a finisher on a victim would end it');
  match.onKO('b', 'c');
  assert.equal(match.state.phase, 'matchEnd');
  assert.equal(match.state.winner, 0, 'tdm: winner is the team number');
  console.log('ok 22 - team deathmatch sums the team');

  const odd = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2)]);
  const m3 = createMatch(odd.ctx);
  m3.start({ mode: 'tdm', bots: 0, skill: 0 });
  assert.equal(m3.state.mode, 'ffa', 'tdm needs an even number: three fighters fall back');
  console.log('ok 23 - team types fall back for an odd court');
}

function testLivesSetting() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2)]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'ffa', bots: 0, skill: 0, lives: 5 });
  enterFight(env, match);
  assert.deepEqual(match.state.lives, { a: 5, b: 5, c: 5 });
  for (let life = 4; life >= 0; life -= 1) {
    match.onKO('b', 'a');
    assert.equal(match.state.lives.b, life);
    if (life > 0) step(env, match, 3.1);
  }
  assert.equal(match.state.phase, 'fight', 'b is out, c is still in');
  assert.equal(env.ctx.fighters.find(f => f.id === 'b').alive, false);

  const one = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2)]);
  const m1 = createMatch(one.ctx);
  m1.start({ mode: 'ffa', bots: 0, skill: 0, lives: 1 });
  enterFight(one, m1);
  m1.onKO('b', 'a'); m1.onKO('c', 'a');
  assert.equal(m1.state.phase, 'roundEnd', 'one life: the first knock-outs end it');
  console.log('ok 24 - Last Standing with 5 lives and with 1');
}

function testTeamLives() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2), fighter('d', 3)]);
  const match = createMatch(env.ctx);
  match.start({ mode: 'teams', bots: 0, skill: 0, lives: 2 });
  enterFight(env, match);
  assert.deepEqual(match.state.lives, { a: 2, b: 2, c: 2, d: 2 });
  match.onKO('b', 'a');
  assert.equal(match.state.lives.b, 1);
  step(env, match, 3.1);
  assert.equal(env.ctx.fighters.find(f => f.id === 'b').alive, true, 'team battle with lives: respawns');
  match.onKO('b', 'a'); match.onKO('d', 'c');
  assert.equal(match.state.phase, 'fight', 'd has one life left: team 1 is not out');
  step(env, match, 3.1);
  match.onKO('d', 'c');
  assert.equal(match.state.phase, 'roundEnd', 'team 1 is out of lives');
  assert.equal(match.state.scores[0], 1);
  step(env, match, 3.6); enterFight(env, match);
  match.onKO('b', 'a'); step(env, match, 3.1); match.onKO('b', 'a'); match.onKO('d', 'c'); step(env, match, 3.1); match.onKO('d', 'c');
  step(env, match, 3.6);
  assert.equal(match.state.phase, 'matchEnd', 'two lives: first to two rounds');
  console.log('ok 25 - team battle with lives');
}

function testFinisherPoints() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1), fighter('c', 2)]);
  env.ctx.fighters[1].status = { finv: 1 };
  const match = createMatch(env.ctx);
  match.start({ mode: 'dm', bots: 0, skill: 0 });
  enterFight(env, match);
  match.onKO('b', 'a');
  assert.equal(match.state.stats.a.p, 2, 'a finisher is worth 2');
  step(env, match, 3.1);
  env.ctx.fighters[1].status = {};
  match.onKO('b', 'a');
  assert.equal(match.state.stats.a.p, 3);
  match.onKO('c', null);
  assert.equal(match.state.stats.c.p, 0, 'a fall never goes below 0');
  assert.equal(match.state.stats.c.d, 1);
  console.log('ok 26 - finisher and fall points');
}

function testRulesSettings() {
  const env = makeCtx([fighter('a', 0), fighter('b', 1)]);
  const match = createMatch(env.ctx);
  match.setSettings({ mode: 'tdm', bots: 0, skill: 2, lives: 9, kills: 'x', minutes: 3, regen: false, pickups: 0 });
  assert.equal(match.state.settings.lives, null, 'lives 9 is cleaned');
  assert.equal(match.state.settings.kills, null);
  assert.equal(match.state.settings.minutes, 3);
  assert.equal(match.state.settings.regen, false);
  assert.equal(match.state.settings.pickups, true, 'pickups off only for exactly false');
  match.setSettings({ mode: 'zzz' });
  assert.equal(match.state.settings.mode, 'auto');

  // the host publishes, another browser reads: new fields, stats and a long timer survive; garbage and old snapshots behave
  const hostEnv = makeCtx([fighter('a', 0, { local: true }), fighter('b', 1, { local: false })], true);
  const guestEnv = makeCtx([fighter('a', 0, { local: false }), fighter('b', 1, { local: true })], false);
  guestEnv.ctx.me = guestEnv.ctx.fighters[1];
  const host = createMatch(hostEnv.ctx), guest = createMatch(guestEnv.ctx), cur = { i: 0 };
  host.start({ mode: 'dm', bots: 0, skill: 0, kills: 20, minutes: 10, lives: 4, regen: false });
  host.onKO('b', 'a');
  deliver(hostEnv, guest, cur);
  assert.equal(guest.state.mode, 'dm');
  assert.equal(guest.state.target, 20);
  assert.equal(guest.state.settings.minutes, 10);
  assert.equal(guest.state.settings.regen, false);
  assert.equal(guest.state.settings.lives, 4);
  assert.deepEqual(guest.state.stats, host.state.stats);
  const snap = structuredClone(hostEnv.net.sent.filter(e => e.t === 'match').pop());
  step(hostEnv, host, 3.1);
  assert.ok(host.state.t > 599 && host.state.t <= 600, 'ten minutes');
  deliver(hostEnv, guest, cur);
  assert.ok(guest.state.t > 590, 'a 10 minute timer is accepted by a client');

  for (const bad of [{ settings: { ...snap.settings, lives: 9 } }, { settings: { ...snap.settings, kills: 'x' } }, { stats: { a: { k: -1, d: 0, p: 0 } } }, { stats: { a: { k: 1000, d: 0, p: 0 } } }, { stats: 5 }, { target: 31 }, { mode: 'zzz' }]) {
    const before = JSON.stringify(guest.state);
    guest.onNet({ ...structuredClone(snap), ...bad });
    assert.equal(JSON.stringify(guest.state), before, 'garbage snapshot is ignored: ' + JSON.stringify(bad).slice(0, 40));
  }
  const old = structuredClone(snap); delete old.stats; delete old.target; delete old.settings.lives; delete old.settings.kills; delete old.settings.minutes; delete old.settings.regen; delete old.settings.pickups;
  guest.onNet(old);
  assert.deepEqual(guest.state.stats, {}, 'an older host without stats still loads');
  assert.equal(guest.state.settings.minutes, 5);
  console.log('ok 27 - rule settings cleaned, synced and validated');
}

testDuel();
testLeaverKeepsSync();
testArenaFlow();
testWarmupSnapshotKeepsLocalKO();
testFfa();
testTeams();
testTrial();
testTimeout();
testNetworkingAndMigration();
testMalformedNetwork();
testModesByCount();
testTeams3v3();
testFinishersSetting();
testRoundResetSignal();
testWarmupNoSides();
console.log('all match tests passed');
testDeathmatch();
testDeathmatchTime();
testTeamDeathmatch();
testLivesSetting();
testTeamLives();
testFinisherPoints();
testRulesSettings();
