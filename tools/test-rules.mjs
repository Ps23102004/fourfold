// tools/test-rules.mjs: the game types, scoring and health-recovery rules (public/js/rules.js). Pure, no browser.
import * as R from '../public/js/rules.js';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// game types
ok(R.GAME_TYPES.map((t) => t.id).join() === 'auto,ffa,teams,dm,tdm,trial', 'game types listed in order');
ok(Object.isFrozen(R.GAME_TYPES) && R.GAME_TYPES.every((t) => t.name && t.blurb), 'game types are frozen and described');
ok(R.GAME_TYPES.find((t) => t.id === 'tdm').teams && R.GAME_TYPES.find((t) => t.id === 'dm').target && R.GAME_TYPES.find((t) => t.id === 'ffa').lives, 'type flags (teams, target, lives)');
ok(R.isDeathmatch('dm') && R.isDeathmatch('tdm') && !R.isDeathmatch('ffa'), 'isDeathmatch');
ok(R.isTeamMode('teams') && R.isTeamMode('tdm') && !R.isTeamMode('dm'), 'isTeamMode');
ok([2, 4, 6].every(R.canTeams) && [0, 1, 3, 5, 7, 8, NaN, '4', null].every((c) => !R.canTeams(c)), 'canTeams: even 2..6 only');

// lives and rounds and targets
ok(R.livesFor('ffa') === 3 && R.livesFor('teams') === 1 && R.livesFor('dm') === 0 && R.livesFor('duel', 4) === 4, 'livesFor defaults');
ok(R.livesFor('ffa', 5) === 5 && R.livesFor('ffa', 6) === 3 && R.livesFor('ffa', 0) === 3 && R.livesFor('ffa', '2') === 3 && R.livesFor('teams', 2.5) === 1, 'livesFor range and types');
ok(R.roundsToWin('ffa') === 2 && R.roundsToWin('teams') === 3 && R.roundsToWin('teams', 2) === 2 && R.roundsToWin('duel') === 3 && R.roundsToWin('dm') === 1 && R.roundsToWin('trial') === 1, 'roundsToWin');
ok(R.killTarget('dm') === 10 && R.killTarget('tdm') === 15 && R.killTarget('ffa') === 0 && R.killTarget('dm', 5) === 5 && R.killTarget('dm', 30) === 30 && R.killTarget('dm', 31) === 10 && R.killTarget('dm', 4) === 10, 'killTarget');

// settings
const c0 = R.cleanRules({});
ok(c0.mode === 'auto' && c0.lives === null && c0.kills === null && c0.minutes === 5 && c0.regen === true && c0.pickups === true, 'cleanRules defaults');
ok(R.cleanRules({ mode: 'tdm', lives: 4, kills: 20, minutes: 8, regen: false, pickups: false }).pickups === false, 'cleanRules keeps good values');
const bad = R.cleanRules({ mode: 'zzz', lives: 9, kills: 'x', minutes: 99, regen: 0, pickups: 'no' });
ok(bad.mode === 'auto' && bad.lives === null && bad.kills === null && bad.minutes === 5 && bad.regen === true && bad.pickups === true, 'cleanRules cleans garbage (regen/pickups off only for exactly false)');
ok([null, [], 5, 'x', undefined].every((v) => R.cleanRules(v).mode === 'auto'), 'cleanRules takes non-objects');
const src = { mode: 'dm' }; ok(R.cleanRules(src) !== src, 'cleanRules returns a new object');
ok(R.validRules({}) && R.validRules({ mode: 'tdm', lives: null, kills: 10, minutes: 3, regen: true, pickups: false }), 'validRules accepts good and missing fields');
ok(!R.validRules(null) && !R.validRules([]) && !R.validRules({ mode: 'x' }) && !R.validRules({ lives: 9 }) && !R.validRules({ kills: '10' }) && !R.validRules({ minutes: 1 }) && !R.validRules({ regen: 1 }) && !R.validRules({ pickups: 'y' }), 'validRules rejects each bad field');

// scoring
const st = {};
ok(R.awardKO(st, 'a', 'b', false) === 1 && st.b.k === 1 && st.b.p === 1 && st.a.d === 1, 'a knock-out is 1 point, a death is counted');
ok(R.awardKO(st, 'a', 'b', true) === 2 && st.b.p === 3 && st.b.k === 2, 'a finisher is 2 points');
ok(R.awardKO(st, 'b', null, false) === -1 && st.b.p === 2 && st.b.d === 1, 'a death with no killer costs a point');
ok(R.awardKO(st, 'c', 'c', false) === -1 && st.c.p === 0 && st.c.d === 1, 'a self knock-out never goes below 0');
ok(R.awardKO(st, 'a', '', false) === -1, 'an empty killer id is no killer');

const E = (id, num, k, d, p) => ({ id, num, k, d, p });
const sorted = R.rankEntries([E('a', 2, 3, 1, 5), E('b', 1, 3, 1, 5), E('c', 3, 4, 2, 5), E('d', 4, 9, 0, 4), E('e', 5, 2, 0, 5)]);
ok(sorted.map((e) => e.id).join('') === 'ebacd', 'rank: points, then fewer deaths, then more kills, then lower number');
const input = [E('a', 1, 0, 0, 0), E('b', 2, 1, 0, 1)]; const before = JSON.stringify(input);
ok(R.rankEntries(input)[0].id === 'b' && JSON.stringify(input) === before, 'rankEntries does not mutate its input');
const tt = R.teamTotals([E('a', 0, 2, 1, 3), E('b', 1, 1, 0, 1), E('c', 2, 4, 2, 6)], (e) => e.num & 1);
ok(tt[0].k === 6 && tt[0].p === 9 && tt[0].d === 3 && tt[1].p === 1, 'teamTotals sums by team');

// deathmatch end
const T = (e) => e.num & 1;
ok(!R.deathmatchWinner('dm', [E('a', 0, 9, 0, 9), E('b', 1, 2, 5, 2)], T, 10, false).done, 'dm not done below the target');
const w1 = R.deathmatchWinner('dm', [E('a', 0, 10, 3, 10), E('b', 1, 2, 5, 2)], T, 10, false);
ok(w1.done && w1.winner === 'a' && !w1.draw, 'dm done at the kill target, winner is the fighter id');
const w2 = R.deathmatchWinner('tdm', [E('a', 0, 6, 2, 6), E('b', 1, 4, 1, 4), E('c', 2, 5, 2, 5), E('d', 3, 3, 3, 3)], T, 15, false);
ok(!w2.done, 'tdm: team totals (11 and 7) below the target of 15 are not done');
const w3 = R.deathmatchWinner('tdm', [E('a', 0, 8, 2, 8), E('b', 1, 4, 1, 4), E('c', 2, 7, 2, 7), E('d', 3, 3, 3, 3)], T, 15, false);
ok(w3.done && w3.winner === 0, 'tdm done when a team total reaches the target, winner is the team number');
const w4 = R.deathmatchWinner('dm', [E('a', 0, 3, 1, 4), E('b', 1, 5, 2, 5)], T, 10, true);
ok(w4.done && w4.winner === 'b', 'time up: most points wins');
ok(R.deathmatchWinner('dm', [E('a', 0, 3, 1, 4), E('b', 1, 3, 1, 4)], T, 10, true).draw, 'time up with everything equal is a draw');
ok(R.deathmatchWinner('dm', [], T, 10, true).draw && !R.deathmatchWinner('dm', [], T, 10, false).done, 'no fighters: draw on time, never done early');
ok(R.deathmatchWinner('dm', [E('a', 0, 1, 0, 1), E('b', 1, 1, 0, 1)], T, 0, false).done === false, 'target 0 means only the clock ends it');

// regeneration (Qwen's part, checked here)
ok(R.regenStep(65, 6, .1) === 65 && R.regenStep(80, 6, .1) === 80, 'regen: nothing at or above the cap');
ok(R.regenStep(30, 4.9, .1) === 30 && R.regenStep(30, 5, .1) > 30, 'regen waits REGEN_DELAY');
let hp = 30; for (let i = 0; i < 300; i++) hp = R.regenStep(hp, 6, 1 / 60);
ok(near(hp, 45, .01), 'regen: 3 hp/s over 5 s from 30 gives 45');
hp = 60; for (let i = 0; i < 600; i++) hp = R.regenStep(hp, 6, 1 / 60);
ok(hp === 65, 'regen stops at the cap');
ok(R.regenStep(0, 9, .1) === 0 && R.regenStep(-5, 9, .1) === -5 && Number.isNaN(R.regenStep(NaN, 9, .1)), 'regen leaves a dead or bad hp alone');
ok(R.regenStep(30, NaN, .1) === 30 && R.regenStep(30, 9, NaN) === 30 && R.regenStep(30, 9, -1) === 30, 'regen: bad time or dt changes nothing');
ok(near(R.regenStep(30, 9, 10), 30.75), 'regen clamps dt to 0.25 s');
ok(R.regenStep(30, 9, .1, { delay: 1, rate: 10, cap: 100 }) === 31, 'regen takes options');

// lotus
ok(R.lotusReady(null, 5) && R.lotusReady(undefined, 5), 'lotus never taken is ready');
ok(!R.lotusReady(100, 124.9) && R.lotusReady(100, 125) && R.lotusReady(100, 110, 10) && !R.lotusReady(100, 109, 10), 'lotus ready after the respawn time');
ok(!R.lotusReady(NaN, 5) && !R.lotusReady(1, NaN), 'lotus bad times are not ready');
ok(R.lotusHeal(30) === 70 && R.lotusHeal(80) === 100 && R.lotusHeal(100) === 100 && R.lotusHeal(0) === 0 && Number.isNaN(R.lotusHeal(NaN)), 'lotus heals 40 up to 100, not the dead');
ok(R.lotusTouch(0, 0, 0, 1.4, 0, 0) && !R.lotusTouch(0, 0, 0, 1.5, 0, 0) && R.lotusTouch(0, 2, 0, 0, 0, 0) && !R.lotusTouch(0, 2.1, 0, 0, 0, 0), 'lotus touch radius 1.4, height 2');
ok(R.lotusTouch(0, 0, 0, 1, 0, .9) && !R.lotusTouch(0, 0, 0, 1, 0, 1) && !R.lotusTouch(NaN, 0, 0, 0, 0, 0) && !R.lotusTouch(0, 0, 0, 0, Infinity, 0), 'lotus touch is horizontal distance and rejects bad input');
ok(R.LOTUS_COUNT === 4 && R.LOTUS_FIRST === 10 && R.DM_RESPAWN === 3 && R.POINTS.finisher === 2, 'constants');

console.log(fails ? `\n${fails} of ${n} FAILED` : `\nall rules checks passed (${n})`);
process.exit(fails ? 1 : 0);
