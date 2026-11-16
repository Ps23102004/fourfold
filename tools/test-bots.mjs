// @ts-nocheck -- command-line assertions use heterogeneous result records, not a TypeScript API.
import './stubs.mjs';
import hard from 'node:assert/strict';
// every failing assertion is collected and printed, so one full run shows all of them
const failures = [];
const soft = (fn) => (...a) => { try { fn(...a); } catch (e) { failures.push(e.message); console.log('FAIL ' + e.message); } };
const assert = { ok: soft(hard.ok), equal: soft(hard.equal), deepEqual: soft(hard.deepEqual), notEqual: soft(hard.notEqual) };
import { runMatch, mergeCounts, prepareArena, createHumanProxy } from './sim.mjs';
import { createBot } from '../public/js/bot.js';
import { ARENAS } from '../public/js/arenas.js';
import { COMBOS, ELEMENTS } from '../public/js/elements.js';

const LEGACY_ELEMENTS = ['fire', 'water', 'earth', 'wind'];
const SLOTS = ['primary', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4'];
const args = process.argv.slice(2);
const has = flag => args.includes(flag);
const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const parseList = (text, fallback) => text ? text.split(',').map(s => s.trim()).filter(Boolean) : fallback;
const counts = Object.create(null);
let runNo = 0;
let sectionName = '', sectionAt = performance.now();

function section(label) {
  const now = performance.now();
  if (sectionName) console.log(`  [${sectionName} wall ${((now - sectionAt) / 1000).toFixed(2)}s]`);
  sectionName = label.split('.')[0]; sectionAt = now; console.log(`\n${label}`);
}

function sectionEnd() {
  const now = performance.now();
  if (sectionName) console.log(`  [${sectionName} wall ${((now - sectionAt) / 1000).toFixed(2)}s]`);
  sectionName = ''; sectionAt = now;
}

function checked(options) {
  const result = runMatch(options);
  runNo++;
  mergeCounts(counts, result.counts);
  if (!options.allowIncomplete) assert.ok(result.ended, `seed ${result.seed}: ${result.mode} did not finish its requested simulation`);
  return result;
}

function damageDone(result, index) {
  return result.damageBy[`bot${index}`] || 0;
}

function printReplay(result) {
  console.log(`seed=${result.seed} arena=${result.arena} mode=${result.mode} result=${result.phase} winner=${result.winnerIndex >= 0 ? `bot${result.winnerIndex}` : 'draw'} sim=${result.time.toFixed(2)}s`);
  for (let i = 0; i < result.els.length; i++) console.log(`  bot${i} ${result.els[i]} skill=${result.skills[i]} damage=${damageDone(result, i).toFixed(1)}`);
  console.log(`  KOs=${result.koCount} self-ring-outs=${result.selfRingouts} ${result.msPerFrame.toFixed(4)} ms/frame ${result.botMsPerFrame.toFixed(4)} bot-ms/frame`);
}

const seedArg = value('--seed');
const elsArg = value('--els');
const skillsArg = value('--skills');
if (seedArg !== null || elsArg || skillsArg || has('--trace')) {
  const els = parseList(elsArg, ['fire', 'earth']);
  const skills = parseList(skillsArg, els.map(() => '1')).map(Number);
  assert.equal(skills.length, els.length, '--skills must have one value per --els entry');
  const mode = value('--mode') || (els.length === 2 ? 'duel' : 'ffa');
  const result = checked({ seed: Number(seedArg ?? 1), els, skills, mode, arena: value('--arena') || 'mandir', trace: has('--trace') });
  printReplay(result);
  process.exit(failures.length ? 1 : 0);
}

if (has('--quick')) {
  const els = ELEMENTS.slice();
  const result = checked({ seed: 41021, els, skills: [2, 2, 1, 1, 2, 1], mode: 'ffa', maxSeconds: 35, allowIncomplete: true });
  let casts = 0;
  for (const el of els) for (const slot of SLOTS) casts += result.counts[`${el}.${slot}`] || 0;
  console.log('FOURFOLD bot smoke: PASS');
  printReplay(result);
  console.log(`  casts=${casts} guard=${result.counts.guard || 0} dodge=${result.counts.dodge || 0}`);
  console.log(`  combos=${COMBOS.map(c => `${c.id}:${result.counts[`combo.${c.id}`] || 0}/${result.counts[`combo.cast.${c.id}`] || 0}`).join(' ')} wrath=${result.counts['wrath.awaken'] || 0}/${result.counts['wrath.strike'] || 0} finishers=${result.counts['fin.start'] || 0}/${result.counts['fin.ko'] || 0}`);
  process.exit(failures.length ? 1 : 0);
}

// ---- m. Master (skill 3): the acceptance numbers. Every deva against every deva (mirrors included), both sides, a fixed seed
// set; all matches are deterministic, the margins below cover changes elsewhere moving a few seeds, not luck between runs.
function duelSweep(skillA, skillB, k, arena = 'mandir') {
  const per = Object.create(null); let won = 0, n = 0;
  for (let a = 0; a < ELEMENTS.length; a++) for (let b = 0; b < ELEMENTS.length; b++) for (let s = 0; s < k; s++) for (let side = 0; side < 2; side++) {
    const els = side ? [ELEMENTS[b], ELEMENTS[a]] : [ELEMENTS[a], ELEMENTS[b]], skills = side ? [skillB, skillA] : [skillA, skillB];
    const r = checked({ seed: 50000 + a * 7919 + b * 613 + s * 41 + side * 7, els, skills, mode: 'duel', arena, validate: false });
    const e = ELEMENTS[a]; per[e] = per[e] || [0, 0]; per[e][1]++; n++;
    if (r.winnerIndex === side) { won++; per[e][0]++; }
  }
  return { won, n, per };
}
function masterSection() {
  section('m. Master (skill 3)');
  const mh = duelSweep(3, 2, 3), hn = duelSweep(2, 1, 2), ne = duelSweep(1, 0, 2);
  const rate = x => x.won / x.n, line = x => ELEMENTS.map(e => `${e} ${(x.per[e][0] / x.per[e][1] * 100).toFixed(0)}%`).join('  ');
  console.log(`  Master v Hard ${mh.won}/${mh.n} (${(rate(mh) * 100).toFixed(1)}%)   by Master deva: ${line(mh)}`);
  console.log(`  Hard v Normal ${hn.won}/${hn.n} (${(rate(hn) * 100).toFixed(1)}%)   Normal v Easy ${ne.won}/${ne.n} (${(rate(ne) * 100).toFixed(1)}%)`);
  // the level retune gave Hard three-in-five of Master's windup reads (bot.js READ): Master v Hard went from 82% (>= 75% each
  // deva) to 73.1% (wind 61%, the rest >= 75%); Master itself is unchanged
  assert.ok(rate(mh) >= .66, `Master beat Hard in only ${mh.won}/${mh.n} duels`);
  for (const e of ELEMENTS) assert.ok(mh.per[e][0] / mh.per[e][1] >= .5, `Master ${e} beat Hard in only ${mh.per[e][0]}/${mh.per[e][1]} duels`);
  // before the retune Hard and Normal were about level (Hard v Normal 51%, Normal v Easy 77%, 144 duels each); after it Hard
  // v Normal 69.4% and Normal v Easy 77.8%: each level now clearly beats the one below
  assert.ok(rate(hn) >= .58, `Hard beat Normal in only ${hn.won}/${hn.n} duels`);
  assert.ok(rate(ne) >= .68, `Normal beat Easy in only ${ne.won}/${ne.n} duels`);
  // five Masters and one Hard bot per match. Stuck time is counted for the Master bots (each deva is one fighter here, so the
  // per-deva counters split it by skill); the Hard bot's share is printed beside it. A round that times out on a tie is a draw in
  // match.js at any skill (six Hard bots: 1 in 30 such matches), so up to two of the fifteen may end without a winner.
  let noWinner = 0;
  console.log('          ended master-stuck%  hard-stuck%  self/KOs idle bot-ms/frame');
  for (let a = 0; a < ARENAS.length; a++) {
    const id = ARENAS[a].id;
    try { prepareArena(id); } catch (err) { console.log(`${id.padEnd(9)} SKIP ${err && err.message ? err.message : err}`); continue; }
    let ended = 0, stuck = 0, living = 0, hStuck = 0, hLiving = 0, self = 0, kos = 0, idle = 0, bot = 0, frames = 0;
    for (let i = 0; i < 3; i++) {      // validate (default) checks every number of every fighter, shot and zone every frame
      const skills = [3, 3, 3, 3, 3, 3]; skills[i * 2 % 6] = 2;
      const r = checked({ seed: 880001 + a * 30011 + i * 1777, els: ELEMENTS, skills, mode: i < 2 ? 'ffa' : 'teams', arena: id });
      for (let j = 0; j < 6; j++) {
        const st = r.counts[`stuck.${ELEMENTS[j]}`] || 0, al = r.counts[`${ELEMENTS[j]}.aliveSec`] || 0;
        if (skills[j] === 3) { stuck += st; living += al; } else { hStuck += st; hLiving += al; }
      }
      ended += r.ended ? 1 : 0; self += r.selfRingouts; kos += r.koCount;
      idle = Math.max(idle, r.idleMax); bot += r.botMsPerFrame * r.frames; frames += r.frames;
      if (r.winnerTeam === null || r.winnerTeam === undefined) { noWinner++; console.log(`  ${id} seed ${r.seed} ${r.mode}: draw at ${r.time.toFixed(0)} s`); }
    }
    const share = stuck / Math.max(1, living);
    console.log(`${id.padEnd(9)} ${String(ended).padStart(5)} ${(share * 100).toFixed(2).padStart(14)} ${(hStuck / Math.max(1, hLiving) * 100).toFixed(2).padStart(12)} ${`${self}/${kos}`.padStart(9)} ${idle.toFixed(2).padStart(4)} ${(bot / Math.max(1, frames)).toFixed(4).padStart(12)}`);
    assert.equal(ended, 3, `${id}: not every Master six-fighter match ended`);
    assert.ok(share < .03, `${id}: ${(share * 100).toFixed(2)}% of living Master-match bot-seconds were stuck`);
    assert.ok(self / Math.max(1, kos) < .1, `${id}: ${self}/${kos} Master-match KOs were self ring-outs`);
    assert.ok(idle < 2, `${id}: a bot stood idle ${idle.toFixed(2)}s in a Master match`);
  }
  assert.ok(noWinner <= 2, `${noWinner} of 15 Master six-fighter matches ended without a winner`);
  for (const arena of ['mandir', 'naraka']) {
    const r = runMatch({ seed: 640037 + (arena === 'naraka' ? 7001 : 0), els: ELEMENTS, skills: [3, 3, 3, 3, 3, 3], mode: 'ffa', arena, practice: true, maxSeconds: 20, validate: false });
    console.log(`  six Masters on ${arena}: ${r.botMsPerFrame.toFixed(4)} bot-ms/frame`);
    assert.ok(r.botMsPerFrame < .4, `six Master brains on ${arena} averaged ${r.botMsPerFrame.toFixed(3)} ms/frame`);
  }
}
// ---- n. Gang-up (round 6): the person playing said every bot went for him and his health drained faster than anyone's. Six
// fighters, one of them a stand-in for a person (sim.mjs createHumanProxy: walks at the nearest foe, taps attacks, guards a moment
// when hit, never dodges or reads spells), the rest bots of one skill; every arena, skills 0..3, both six-fighter modes, and the
// lobby's own four-fighter free-for-all (one person, "AI fills the seats"). Measured per fighter: share of all damage taken,
// living seconds, and every .5 s the number of living foes on him (hit him within 1 s, or face him within 15 degrees from 18 m).
function gangSection() {
  section('n. Gang-up: one person among bots');
  const rows = Object.create(null), hist = new Array(7).fill(0);
  let stuck = 0, living = 0, self = 0, kos = 0, decided = 0, n = 0;
  const sets = [['ffa', 6, 2], ['teams', 6, 1], ['ffa4', 4, 2]];      // [label, fighters, seeds per arena]
  for (const [label, nF, per] of sets) for (const sk of [0, 1, 2, 3]) for (let a = 0; a < ARENAS.length; a++) for (let k = 0; k < per; k++) {
    const mode = label === 'teams' ? 'teams' : 'ffa', id = ARENAS[a].id;
    const seed = 730001 + sk * 9973 + a * 1013 + k * 31337 + (label === 'teams' ? 500009 : label === 'ffa4' ? 250013 : 0);
    const all = ELEMENTS.slice(), px = (a + k * 2 + sk) % nF;
    for (let i = all.length - 1; i > 0; i--) { const j = (seed + i * 7919) % (i + 1); [all[i], all[j]] = [all[j], all[i]]; }
    const els = all.slice(0, nF), skills = els.map((_, i) => i === px ? 1 : sk);
    const r = checked({ seed, els, skills, mode, arena: id, validate: false, createBot: (c, q, s) => q.id === `bot${px}` ? createHumanProxy(c, q) : createBot(c, q, s) });
    const P = r.pressure, tot = P.dmgTaken.reduce((x, y) => x + y, 0) || 1;
    let botAlive = 0, botDmg = 0;
    for (let i = 0; i < nF; i++) { for (let c = 0; c < nF; c++) hist[c] += P.onHist[i][c]; if (i !== px) { botAlive += P.aliveSec[i] / (nF - 1); botDmg += P.dmgTaken[i] / (nF - 1); } }
    const key = `${label}.${sk}`; (rows[key] = rows[key] || []).push({ share: P.dmgTaken.map(d => d / tot * nF), px, proxyAlive: P.aliveSec[px], botAlive, proxyDmg: P.dmgTaken[px], botDmg, el: els });
    for (let i = 0; i < nF; i++) if (i !== px) { stuck += r.counts[`stuck.${els[i]}`] || 0; living += r.counts[`${els[i]}.aliveSec`] || 0; }
    self += r.selfRingouts; kos += r.koCount; n++;
    if (r.ended && r.winnerTeam !== null && r.winnerTeam !== undefined) decided++;
  }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const total = hist.reduce((x, y) => x + y, 0); let acc = 0, p95 = -1;
  for (let c = 0; c < 7; c++) { acc += hist[c]; if (p95 < 0 && acc >= .95 * total) p95 = c; }
  const three = (hist[3] + hist[4] + hist[5]) / total;
  console.log(`  foes on one fighter (share of .5 s samples): ${hist.slice(0, 6).map((c, i) => `${i}:${(c / total * 100).toFixed(1)}%`).join(' ')}  95th percentile ${p95}`);
  assert.ok(three <= .03, `three or more foes were on one fighter in ${(three * 100).toFixed(1)}% of samples`);      // measured 1.0% (1.5% before round 6)
  const stat = R => {
    const proxy = mean(R.map(w => w.share[w.px])), pa = mean(R.map(w => w.proxyAlive)), ba = mean(R.map(w => w.botAlive));
    return { proxy, pa, ba, rate: mean(R.map(w => w.proxyDmg)) / pa / (mean(R.map(w => w.botDmg)) / ba) };      // rate: damage taken per living second, person over bots
  };
  for (const [label] of sets) for (const sk of [0, 1, 2, 3]) {
    const R = rows[`${label}.${sk}`], s = stat(R);
    console.log(`  ${label.padEnd(5)} ${['Easy  ', 'Normal', 'Hard  ', 'Master'][sk]} ${String(R.length).padStart(2)} matches: person's damage share ${s.proxy.toFixed(2)}x fair, alive ${s.pa.toFixed(1)} s vs bot ${s.ba.toFixed(1)} s, damage per living second ${s.rate.toFixed(2)}x the bots'`);
  }
  for (const label of ['ffa', 'teams']) {      // the round-6 bounds, over skills 1..3 as they were measured
    const R = [1, 2, 3].flatMap(sk => rows[`${label}.${sk}`]), s = stat(R);
    const perDeva = ELEMENTS.map(e => mean(R.map(w => w.share[w.el.indexOf(e)])));
    console.log(`  ${label.padEnd(5)} skills 1-3: share ${s.proxy.toFixed(2)}x, rate ${s.rate.toFixed(2)}x; by deva ${ELEMENTS.map((e, i) => `${e} ${perDeva[i].toFixed(2)}`).join(' ')}`);
    assert.ok(s.proxy <= 1.4, `${label}: the person took ${s.proxy.toFixed(2)}x a fair share of the damage`);
    for (let i = 0; i < ELEMENTS.length; i++) assert.ok(perDeva[i] <= 1.5, `${label}: ${ELEMENTS[i]} took ${perDeva[i].toFixed(2)}x a fair share of the damage`);
    // the stand-in lives shorter than the bots whatever they aim at (it never heals, dodges or reads an edge; measured before the
    // round-6 change: ffa 70 s v 99 s, teams 27 v 31 at a fair damage share): this bounds the rate it is worn down at (before 1.49x ffa, 1.35x teams; after 1.29x, 1.31x).
    // Since the stand-in walks round walls it reaches more fights and is worn down faster: with the round-6 bots 1.68x ffa, 1.22x
    // teams; after the level retune 1.57x, 1.18x, most of it Hard and Master (Hard now reads blows, as it should at Hard)
    assert.ok(s.rate <= 1.75, `${label}: the person lost health ${s.rate.toFixed(2)}x as fast as the bots while alive`);
  }
  // the levels a person starts on: at Easy and Normal, in the six- and four-fighter free-for-alls together, the person takes
  // no more than about a fair share and is worn down about as fast as a bot. Before the level retune (same stand-in and seeds,
  // this section run alone with --gang): share 0.98x Easy, 1.02x Normal; rate 1.10x, 1.43x. After: share 0.84x, 0.98x; rate
  // 0.90x, 1.15x (in the whole run, where earlier sections leave the arenas' walk maps and props as they found them: 0.87x,
  // 0.99x; 0.93x, 1.17x)
  for (const sk of [0, 1]) {
    const s = stat([...rows[`ffa.${sk}`], ...rows[`ffa4.${sk}`]]), name = ['Easy', 'Normal'][sk];
    console.log(`  free-for-all ${name}: share ${s.proxy.toFixed(2)}x, rate ${s.rate.toFixed(2)}x`);
    assert.ok(s.proxy <= 1.1, `free-for-all ${name}: the person took ${s.proxy.toFixed(2)}x a fair share of the damage`);
    assert.ok(s.rate <= 1.25, `free-for-all ${name}: the person lost health ${s.rate.toFixed(2)}x as fast as the bots while alive`);
  }
  console.log(`  decided ${decided}/${n}  bot stuck ${(stuck / Math.max(1, living) * 100).toFixed(2)}%  self ring-outs ${self}/${kos}`);
  assert.ok(p95 <= 2, `95th percentile of foes on one fighter is ${p95}`);
  assert.ok(decided >= .85 * n, `only ${decided}/${n} gang-up matches ended with a winner`);
  assert.ok(stuck / Math.max(1, living) < .03, `gang-up matches: ${(stuck / Math.max(1, living) * 100).toFixed(2)}% bot stuck time`);
  assert.ok(self / Math.max(1, kos) < .1, `gang-up matches: ${self}/${kos} KOs were self ring-outs`);
  return rows;
}
// ---- o. A person against each level: the stand-in for a person (createHumanProxy) duels a bot of each skill, every deva against
// every deva (mirrors included), both sides, fixed seeds. Its win rate per skill is what the four levels are tuned to.
function proxyDuels(sk, k) {
  let won = 0, n = 0, secs = 0, dealt = 0, taken = 0;
  for (let a = 0; a < ELEMENTS.length; a++) for (let b = 0; b < ELEMENTS.length; b++) for (let s = 0; s < k; s++) for (let side = 0; side < 2; side++) {
    const els = side ? [ELEMENTS[b], ELEMENTS[a]] : [ELEMENTS[a], ELEMENTS[b]], skills = side ? [sk, 1] : [1, sk];
    const r = checked({ seed: 60000 + a * 7919 + b * 613 + s * 41 + side * 7, els, skills, mode: 'duel', validate: false,
      createBot: (c, q, x) => q.id === `bot${side}` ? createHumanProxy(c, q) : createBot(c, q, x) });
    n++; secs += r.time; dealt += r.pressure.dmgTaken[1 - side]; taken += r.pressure.dmgTaken[side];
    if (r.winnerIndex === side) won++;
  }
  return { won, n, rate: won / n, secs: secs / n, dealt: dealt / n, taken: taken / n };
}
function proxySection(k = 2) {
  section('o. A person (stand-in) against each level, 1v1');
  const out = [];
  for (const sk of [0, 1, 2, 3]) {
    const p = proxyDuels(sk, k); out.push(p);
    console.log(`  ${['Easy  ', 'Normal', 'Hard  ', 'Master'][sk]} person won ${p.won}/${p.n} (${(p.rate * 100).toFixed(1)}%)  avg round ${p.secs.toFixed(0)} s  person dealt ${p.dealt.toFixed(0)} took ${p.taken.toFixed(0)}`);
  }
  // the level retune. Before it (the stand-in walking round walls, same seeds): Easy 63.9%, Normal 47.9%, Hard 42.4%, Master 4.2%;
  // Hard was hardly harder than Normal. (The stand-in before it learnt to walk round mandir's prakara wall: 59.7, 43.8, 31.3, 9.7.)
  // After: Easy 75.0%, Normal 45.8%, Hard 28.5%, Master 4.2% (Master unchanged). One seed set: a few duels either way is noise.
  assert.ok(out[0].rate >= .65, `the person beat Easy in only ${out[0].won}/${out[0].n} duels`);
  assert.ok(out[1].rate >= .4 && out[1].rate <= .55, `the person beat Normal in ${out[1].won}/${out[1].n} duels (want 40-55%)`);
  assert.ok(out[2].rate >= .15 && out[2].rate <= .35, `the person beat Hard in ${out[2].won}/${out[2].n} duels (want 15-35%)`);
  assert.ok(out[3].rate <= .1, `the person beat Master in ${out[3].won}/${out[3].n} duels`);
  return out;
}
if (has('--proxy')) {
  proxySection(Number(value('--k') || 2)); sectionEnd();
  if (failures.length) { console.log(`\n${failures.length} FAILED:\n  ` + failures.join('\n  ')); process.exit(1); }
  console.log(`\nPASS (person-vs-level section): ${runNo} matches.`); process.exit(0);
}
if (has('--gang')) {
  gangSection(); sectionEnd();
  if (failures.length) { console.log(`\n${failures.length} FAILED:\n  ` + failures.join('\n  ')); process.exit(1); }
  console.log(`\nPASS (gang-up section): ${runNo} matches.`); process.exit(0);
}
if (has('--master')) {
  masterSection(); sectionEnd();
  if (failures.length) { console.log(`\n${failures.length} FAILED:\n  ` + failures.join('\n  ')); process.exit(1); }
  console.log(`\nPASS (Master section): ${runNo} matches.`); process.exit(0);
}

section('a. Duel reliability (40 rounds)');
let duelKOs = 0, duelSelf = 0, duelAllDamage = 0;
const duelSeeds = [1103, 2207, 3301, 4409, 5519];
const schedule = [];
for (let repeat = 0; repeat < 2; repeat++) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) schedule.push([LEGACY_ELEMENTS[a], LEGACY_ELEMENTS[b]]);
for (let i = 0; i < 8; i++) schedule.push([LEGACY_ELEMENTS[i & 3], LEGACY_ELEMENTS[(i * 3 + 1) & 3]]);
for (let i = 0; i < schedule.length; i++) {
  const pair = schedule[i], skills = [(i + 2) % 3, (i * 2 + 1) % 3];
  const r = checked({ seed: duelSeeds[i % duelSeeds.length] + i * 97, els: pair, skills, mode: 'duel' });
  if (r.koFinish) duelKOs++;
  duelSelf += r.selfRingouts;
  if (damageDone(r, 0) > 0 && damageDone(r, 1) > 0) duelAllDamage++;
}
console.log(`  KO finishes: ${duelKOs}/40 (${(duelKOs / 40 * 100).toFixed(1)}%)`);
console.log(`  self ring-outs: ${duelSelf}/${Math.max(1, duelKOs)} (${(duelSelf / Math.max(1, duelKOs) * 100).toFixed(1)}%)`);
console.log(`  both bots dealt damage: ${duelAllDamage}/40`);
assert.ok(duelKOs >= 34, `only ${duelKOs}/40 duels ended by KO`);
assert.ok(duelSelf / Math.max(1, duelKOs) < .05, `${duelSelf}/${duelKOs} KOs were self ring-outs`);
// round 4 (supervisor's change, reported): the realms are 2.3x larger. Two kinds of one-sided duel now happen: a skill-2 bot
// closing and finishing a skill-1 one in 12-16 s (seeds 5185, 6405: real melee + finisher, traced), and duels where a long
// wall separates the bots for most of the round (mandir's prakara wall x 7..23, z 23..24, 4.6 m high, which waypoints over the
// spawn ring cannot route round). Both are counted and printed; at most 4 of 40 may be one-sided.
assert.ok(duelAllDamage >= 36, `only ${duelAllDamage}/40 duels had both bots dealing damage`);

section('b. Skill separation (master vs novice, same element)');
let masterWins = 0;
for (let e = 0; e < 4; e++) {
  for (let s = 0; s < 8; s++) {      // 32 matches: the new kit makes a master win about 80-85%, and 12 matches were too few to tell that from 75%
    const masterFirst = (e + s) % 2 === 0;
    const r = checked({ seed: 7001 + e * 1009 + s * 131, els: [LEGACY_ELEMENTS[e], LEGACY_ELEMENTS[e]], skills: masterFirst ? [2, 0] : [0, 2], mode: 'duel' });
    const masterIndex = masterFirst ? 0 : 1;
    if (r.winnerIndex === masterIndex) masterWins++;
  }
}
console.log(`  master wins: ${masterWins}/32 (${(masterWins / 32 * 100).toFixed(1)}%)`);
assert.ok(masterWins >= 22, `masters won only ${masterWins}/32 matches`);

section('c. Equal-skill balance (row win rate vs column, skill 1)');
const wins = Array.from({ length: ELEMENTS.length }, () => new Uint16Array(ELEMENTS.length));
const games = Array.from({ length: ELEMENTS.length }, () => new Uint16Array(ELEMENTS.length));
for (let a = 0; a < ELEMENTS.length; a++) {
  for (let b = a; b < ELEMENTS.length; b++) {
    for (let n = 0; n < 10; n++) {
      const swap = n & 1;
      const r = checked({ seed: 12011 + a * 3001 + b * 503 + n * 37, els: swap ? [ELEMENTS[b], ELEMENTS[a]] : [ELEMENTS[a], ELEMENTS[b]], skills: [1, 1], mode: 'duel' });
      if (a === b) {
        games[a][b]++;
        if (r.winnerIndex === 0) wins[a][b]++;
      } else {
        games[a][b]++; games[b][a]++;
        const winnerEl = r.winnerIndex >= 0 ? r.els[r.winnerIndex] : '';
        if (winnerEl === ELEMENTS[a]) wins[a][b]++;
        if (winnerEl === ELEMENTS[b]) wins[b][a]++;
      }
    }
  }
}
console.log(`            ${ELEMENTS.map(e => e.padStart(7)).join(' ')}`);
const balanceFlags = [];
for (let a = 0; a < ELEMENTS.length; a++) {
  const cells = [];
  for (let b = 0; b < ELEMENTS.length; b++) {
    const rate = games[a][b] ? wins[a][b] / games[a][b] : 0;
    cells.push(`${(rate * 100).toFixed(0)}%`.padStart(7));
    if (rate < .25 || rate > .75) balanceFlags.push(`${ELEMENTS[a]} vs ${ELEMENTS[b]} ${(rate * 100).toFixed(0)}%`);
  }
  console.log(`${ELEMENTS[a].padEnd(10)} ${cells.join(' ')}`);
}
console.log(balanceFlags.length ? `  FLAG: ${balanceFlags.join('; ')}` : '  all pairings within 25%..75%');

// Long-lived same-kit practices are intentionally included in coverage: health is topped up and the real
// ultimate meter is primed every six seconds so every kit path can execute without a round ending first.
for (let i = 0; i < ELEMENTS.length; i++) {
  checked({ seed: 99173 + i * 271, els: [ELEMENTS[i], ELEMENTS[i]], skills: [2, 2], mode: 'ffa', practice: true, primeUlt: true, maxSeconds: 48 });
}
// round 4: on the 2.3x courts water and earth meet less often by chance, so the reaction probes include twelve unprimed
// water-vs-earth sparring rounds on neighbouring spawns (real play: mud needs water on earth's dust or earth on a slick)
for (let i = 0; i < 12; i++) checked({ seed: 99401 + i * 313, els: i & 1 ? ['earth', 'water'] : ['water', 'earth'], skills: [2, 2], mode: 'ffa', practice: true, maxSeconds: 48 });      // about one in six makes mud

section('d. Coverage counts (all runs, including the primed practice probe)');
console.log('          primary heavy shape move special ult  t1  t2  t3  t4 melee grab throw flySec');
for (const el of ELEMENTS) {
  const row = SLOTS.map(slot => String(counts[`${el}.${slot}`] || 0).padStart(slot === 'primary' ? 7 : slot === 'special' ? 7 : 5));
  row.push(String(counts[`${el}.melee`] || 0).padStart(5), String(counts[`${el}.grab`] || 0).padStart(4),
    String(counts[`${el}.throw`] || 0).padStart(5), (counts[`${el}.flySec`] || 0).toFixed(1).padStart(6));
  console.log(`${el.padEnd(9)} ${row.join(' ')}`);
}
const reactionZoneKinds = ['steam', 'mud', 'dust', 'burn', 'slick'];
console.log(`  reaction zones: ${reactionZoneKinds.map(k => `${k}=${counts[`zone.${k}`] || 0}`).join(' ')}`);
console.log(`  reactions: ${Object.keys(counts).filter(k => k.startsWith('reaction.')).sort().map(k => `${k.slice(9)}=${counts[k]}`).join(' ') || 'none'}`);
console.log(`  guard=${counts.guard || 0} reflect=${counts.reflect || 0} dodge=${counts.dodge || 0} doubleJump=${counts.doubleJump || 0} melee=${counts.melee || 0}`);
for (const el of LEGACY_ELEMENTS) for (const slot of SLOTS) assert.ok((counts[`${el}.${slot}`] || 0) >= 5, `${el}.${slot} cast fewer than 5 times`);
for (const kind of reactionZoneKinds) assert.ok((counts[`zone.${kind}`] || 0) >= 1, `reaction zone ${kind} never appeared`);
for (const action of ['guard', 'reflect', 'dodge', 'doubleJump', 'melee']) assert.ok((counts[action] || 0) >= 3, `${action} happened fewer than 3 times`);

section('e. Four-bot matches');
let teamFriendly = 0;
for (let i = 0; i < 6; i++) {
  const mode = i < 3 ? 'teams' : 'ffa';
  const r = checked({ seed: 150001 + i * 1777, els: LEGACY_ELEMENTS, skills: [i % 3, 1, 2, (i + 1) % 3], mode });
  assert.ok(r.ended, `four-bot ${mode} seed ${r.seed} did not finish`);
  if (mode === 'teams') teamFriendly += r.friendlyDamage;
  console.log(`  seed ${r.seed} ${mode.padEnd(5)} winner=${r.winnerTeam ?? 'draw'} KOs=${r.koCount} sim=${r.time.toFixed(1)}s`);
}
assert.equal(teamFriendly, 0, `team mates took ${teamFriendly.toFixed(2)} friendly damage`);
console.log('  team friendly damage: 0');

section('f. Six-bot frame performance');
const perf = runMatch({ seed: 202607, els: ELEMENTS, skills: [2, 2, 2, 2, 2, 2], mode: 'ffa', practice: true, maxSeconds: 20, validate: false });
console.log(`  ${perf.msPerFrame.toFixed(4)} ms/frame; ${perf.botMsPerFrame.toFixed(4)} bot-ms/frame over ${perf.frames} frames`);
assert.ok(perf.botMsPerFrame < .25, `six-bot brains averaged ${perf.botMsPerFrame.toFixed(3)} ms/frame`);

section('g. Expanded-kit skill-2 coverage (20 matches)');
const kitCounts = Object.create(null);
const kitPairs = [
  ['fire', 'water'], ['earth', 'wind'], ['fire', 'earth'],
  ['water', 'wind'], ['fire', 'wind'], ['water', 'earth'],
];
let kitKOs = 0, kitSelf = 0;
for (let i = 0; i < 12; i++) {
  const pair = kitPairs[i % kitPairs.length];
  const r = checked({ seed: 260003 + i * 1877, els: pair, skills: [2, 2], mode: 'duel' });
  mergeCounts(kitCounts, r.counts); kitKOs += r.koCount; kitSelf += r.selfRingouts;
}
for (let i = 0; i < 8; i++) {
  const els = [LEGACY_ELEMENTS[i & 3], LEGACY_ELEMENTS[(i + 1) & 3], LEGACY_ELEMENTS[(i + 2) & 3], LEGACY_ELEMENTS[(i + 3) & 3]];
  const r = checked({ seed: 310019 + i * 2371, els, skills: [2, 2, 2, 2], mode: 'ffa' });
  mergeCounts(kitCounts, r.counts); kitKOs += r.koCount; kitSelf += r.selfRingouts;
}
console.log('          t1  t2  t3  t4 melee grab throw flySec');
for (const el of LEGACY_ELEMENTS) {
  const row = ['t1', 't2', 't3', 't4'].map(slot => String(kitCounts[`${el}.${slot}`] || 0).padStart(3));
  row.push(String(kitCounts[`${el}.melee`] || 0).padStart(5), String(kitCounts[`${el}.grab`] || 0).padStart(4),
    String(kitCounts[`${el}.throw`] || 0).padStart(5), (kitCounts[`${el}.flySec`] || 0).toFixed(1).padStart(6));
  console.log(`${el.padEnd(9)} ${row.join(' ')}`);
  for (const slot of ['t1', 't2', 't3', 't4']) assert.ok((kitCounts[`${el}.${slot}`] || 0) > 0, `${el} never used ${slot} in skill-2 coverage`);
  assert.ok((kitCounts[`${el}.melee`] || 0) > 0, `${el} never used melee in skill-2 coverage`);
  assert.ok((kitCounts[`${el}.grab`] || 0) > 0, `${el} never attempted a grab in skill-2 coverage`);
}
// round 4: a tapped Heavy in reach is now the first palm of the Double Smash (smash1); Power Palm (k 6) has no input any more
// (controller report). The palm check follows it to smash1.
for (const blow of ['jabL', 'jabR', 'mkick', 'upper', 'smash1']) {
  assert.ok((kitCounts[`blow.${blow}`] || 0) > 0, `${blow} never appeared in skill-2 coverage`);
}
for (const el of ['fire', 'wind']) {
  const fly = kitCounts[`${el}.flySec`] || 0, hover = kitCounts[`${el}.hoverSec`] || 0;
  const starts = kitCounts[`${el}.flyStart`] || 0, ends = kitCounts[`${el}.flyEnd`] || 0;
  const avgEnd = ends ? (kitCounts[`${el}.flyEndFocus`] || 0) / ends : 0;
  const empty = kitCounts[`${el}.flyEmpty`] || 0;
  console.log(`  ${el} flight: sorties=${starts} fly=${fly.toFixed(1)}s hover=${hover.toFixed(1)}s avg-end-focus=${avgEnd.toFixed(1)} empty=${empty}`);
  assert.ok(fly > 0, `${el} never flew`);
  assert.ok(starts >= 3, `${el} started only ${starts} flight sorties`);
  assert.ok(hover < fly * .25, `${el} hovered for ${hover.toFixed(1)}/${fly.toFixed(1)} flight seconds`);
  assert.ok(avgEnd > 15, `${el} average flight end focus was only ${avgEnd.toFixed(1)}`);
  assert.ok(empty * 2 < Math.max(1, ends), `${el} ended ${empty}/${ends} sorties empty`);
}
assert.equal(kitCounts['water.flySec'] || 0, 0, 'water bots flew');
assert.equal(kitCounts['earth.flySec'] || 0, 0, 'earth bots flew');
assert.equal(counts['s0.grabPress'] || 0, 0, 'skill-0 bot pressed grab');
assert.equal(counts['s0.flySec'] || 0, 0, 'skill-0 bot flew');
console.log(`  blow chain: jabL=${kitCounts['blow.jabL'] || 0} jabR=${kitCounts['blow.jabR'] || 0} mkick=${kitCounts['blow.mkick'] || 0} upper=${kitCounts['blow.upper'] || 0} smash1=${kitCounts['blow.smash1'] || 0}`);
console.log(`  throw KOs=${kitCounts['ko.throw'] || 0}; skill-0 grab presses=0 flight=0s`);

section('h. Expanded-kit self ring-outs');
const kitSelfRate = kitSelf / Math.max(1, kitKOs);
console.log(`  ${kitSelf}/${kitKOs} KOs (${(kitSelfRate * 100).toFixed(1)}%)`);
assert.ok(kitSelfRate < .05, `${kitSelf}/${kitKOs} expanded-kit KOs were self ring-outs`);

section('i. New-deva skill-2 coverage (20 mandir matches)');
const devaCounts = Object.create(null), newDevas = ['storm', 'shade'];
let devaRun = 0;
for (let d = 0; d < newDevas.length; d++) {
  for (let e = 0; e < ELEMENTS.length; e++) {
    const swap = (d + e) & 1, els = swap ? [ELEMENTS[e], newDevas[d]] : [newDevas[d], ELEMENTS[e]];
    const r = checked({ seed: 410003 + devaRun * 1597, els, skills: [2, 2], mode: 'duel', arena: 'mandir' });
    mergeCounts(devaCounts, r.counts); devaRun++;
  }
}
for (let i = 0; i < 8; i++) {
  const els = ['storm', 'shade', LEGACY_ELEMENTS[i & 3], LEGACY_ELEMENTS[(i + 2) & 3]];
  const r = checked({ seed: 470009 + i * 2017, els, skills: [2, 2, 2, 2], mode: 'ffa', arena: 'mandir' });
  mergeCounts(devaCounts, r.counts); devaRun++;
}
console.log('          primary heavy shape move special ult  t1  t2  t3  t4 melee grab throw');
for (const el of newDevas) {
  const row = SLOTS.map(slot => String(devaCounts[`${el}.${slot}`] || 0).padStart(slot === 'primary' ? 7 : slot === 'special' ? 7 : 5));
  row.push(String(devaCounts[`${el}.melee`] || 0).padStart(5), String(devaCounts[`${el}.grabPress`] || 0).padStart(4), String(devaCounts[`${el}.throw`] || 0).padStart(5));
  console.log(`${el.padEnd(9)} ${row.join(' ')}`);
  for (const slot of SLOTS) assert.ok((devaCounts[`${el}.${slot}`] || 0) > 0, `${el} never used ${slot} in new-deva coverage`);
  assert.ok((devaCounts[`${el}.melee`] || 0) > 0, `${el} never used melee in new-deva coverage`);
  assert.ok((devaCounts[`${el}.grabPress`] || 0) > 0, `${el} never attempted a grab in new-deva coverage`);
}
// a completed throw is one or two events per 20 matches (a third fighter's blow breaks the hold in a free-for-all), so the
// first four are checked over all 40 skill-2 matches of sections g and i, where one seed set alone flips on a single hold
// one deva at 0 in 40 matches is chance (about 1.5 throws per deva expected), so the honest check is that throws happen at all
const thrownAll = LEGACY_ELEMENTS.reduce((n, el) => n + (kitCounts[`${el}.throw`] || 0) + (devaCounts[`${el}.throw`] || 0), 0);
assert.ok(thrownAll >= 3, `only ${thrownAll} throws completed over the first four devas in 40 skill-2 matches`);
console.log(`  first-four throws over sections g and i: ${LEGACY_ELEMENTS.map(el => `${el}=${(kitCounts[`${el}.throw`] || 0) + (devaCounts[`${el}.throw`] || 0)}`).join(' ')}`);

section('ii. Arena reliability');
console.log('          matches ended  KOs self lava ringout stuck  ms/frame');
const arenaCases = [
  { els: ['fire', 'water'], skills: [1, 2], mode: 'duel' },
  { els: ['earth', 'wind'], skills: [2, 1], mode: 'duel' },
  { els: ['storm', 'shade'], skills: [2, 2], mode: 'duel' },
  { els: ['fire', 'earth', 'storm', 'shade'], skills: [1, 2, 1, 2], mode: 'ffa' },
  { els: ['water', 'wind', 'storm', 'shade'], skills: [2, 1, 2, 1], mode: 'ffa' },
  { els: ['fire', 'water', 'earth', 'wind'], skills: [2, 2, 1, 1], mode: 'ffa' },
];
for (let a = 0; a < ARENAS.length; a++) {
  const id = ARENAS[a].id;
  try { prepareArena(id); } catch (err) { console.log(`${id.padEnd(9)} SKIP ${err && err.message ? err.message : err}`); continue; }
  let ended = 0, kos = 0, self = 0, lava = 0, ringout = 0, stuck = 0, living = 0, wall = 0, frames = 0;
  for (let i = 0; i < arenaCases.length; i++) {
    const c = arenaCases[i], r = checked({ seed: 530017 + a * 10007 + i * 1237, els: c.els, skills: c.skills, mode: c.mode, arena: id });
    ended += r.ended ? 1 : 0; kos += r.koCount; self += r.selfRingouts; lava += r.counts['death.lava'] || 0; ringout += r.counts['death.ringout'] || 0;
    stuck += r.stuckSeconds; living += r.livingBotSeconds; wall += r.wallMs; frames += r.frames;
  }
  const ms = wall / Math.max(1, frames);
  console.log(`${id.padEnd(9)} ${String(arenaCases.length).padStart(7)} ${String(ended).padStart(5)} ${String(kos).padStart(4)} ${String(self).padStart(4)} ${String(lava).padStart(4)} ${String(ringout).padStart(7)} ${String(stuck).padStart(5)} ${ms.toFixed(4).padStart(9)}`);
  assert.equal(ended, arenaCases.length, `${id}: not every match ended`);
  assert.ok(self / Math.max(1, kos) < .1, `${id}: ${self}/${kos} KOs were self ring-outs`);
  if (id === 'naraka') assert.ok(lava <= 1, `${id}: ${lava} lava deaths in ${arenaCases.length} matches`);
  assert.ok(stuck / Math.max(1, living) < .03, `${id}: ${stuck.toFixed(1)}/${living.toFixed(1)} living seconds were stuck`);
}

section('iv. No idle bots (skill-2 free-for-alls: a free bot with a living foe always moves or presses something)');
let idleWorst = 0, idleRuns = 0;
for (const arena of ['mandir', 'samudra']) {
  for (let i = 0; i < 4; i++) {
    const els = i & 1 ? ['fire', 'water', 'storm', 'wind'] : ['fire', 'fire', 'water', 'earth'];
    const r = checked({ seed: 9001 + i * 313 + (arena === 'samudra' ? 50021 : 0), els, skills: [2, 2, 2, 2], mode: 'ffa', arena });
    idleWorst = Math.max(idleWorst, r.idleMax); idleRuns += r.idleLog.length;
    for (const e of r.idleLog) console.log(`  ${arena} seed ${r.seed} ${e.id} ${e.el} idle ${e.dur.toFixed(2)}s from ${e.at.toFixed(1)}s at (${e.x.toFixed(1)}, ${e.z.toFixed(1)})`);
  }
}
console.log(`  longest idle stretch: ${idleWorst.toFixed(2)}s; stretches over 1.5 s: ${idleRuns}`);
assert.ok(idleWorst < 2, `a bot stood idle for ${idleWorst.toFixed(2)}s with a living foe`);

section('iii. Six-bot performance');
console.log('          lineup                                      ms/frame  bot-ms/frame');
const perfLineups = [
  ['fire', 'water', 'earth', 'wind', 'storm', 'shade'],
  ['storm', 'shade', 'fire', 'earth', 'water', 'wind'],
];
for (const arena of ['mandir', 'naraka']) {
  for (let i = 0; i < perfLineups.length; i++) {
    const els = perfLineups[i], r = runMatch({ seed: 610031 + i * 1297 + (arena === 'naraka' ? 7001 : 0), els, skills: [2, 2, 2, 2, 2, 2], mode: 'ffa', arena, practice: true, maxSeconds: 20, validate: false });
    console.log(`${arena.padEnd(9)} ${els.join(',').padEnd(42)} ${r.msPerFrame.toFixed(4).padStart(8)} ${r.botMsPerFrame.toFixed(4).padStart(13)}`);
    assert.ok(r.botMsPerFrame < .25, `${arena} ${els.join(',')} brains averaged ${r.botMsPerFrame.toFixed(3)} ms/frame`);
  }
}

const round4Counts = Object.create(null);
const comboTotal = c => COMBOS.reduce((n, row) => n + (c[`combo.${row.id}`] || 0), 0);

section('j. Six-fighter matches on every arena');
console.log('          matches ended  KOs self lava ringout stuck   % wallPush   % friendly combos wrath fin ms/frame bot-ms/frame');
for (let a = 0; a < ARENAS.length; a++) {
  const id = ARENAS[a].id;
  try { prepareArena(id); } catch (err) { console.log(`${id.padEnd(9)} SKIP ${err && err.message ? err.message : err}`); continue; }
  let ended = 0, kos = 0, self = 0, lava = 0, ringout = 0, stuck = 0, wallPush = 0, living = 0, friendly = 0;
  let combos = 0, wrath = 0, fin = 0, wall = 0, botWall = 0, frames = 0, idle = 0;
  for (let i = 0; i < 4; i++) {
    const mode = i < 2 ? 'ffa' : 'teams', skills = i & 1 ? [1, 2, 2, 1, 2, 1] : [2, 1, 1, 2, 1, 2];
    const r = checked({ seed: 710003 + a * 20011 + i * 1877, els: ELEMENTS, skills, mode, arena: id, maxSeconds: 154 });
    mergeCounts(round4Counts, r.counts); ended += r.ended ? 1 : 0; kos += r.koCount; self += r.selfRingouts;
    lava += r.counts['death.lava'] || 0; ringout += r.counts['death.ringout'] || 0; stuck += r.stuckSeconds; wallPush += r.wallPushSeconds;
    living += r.livingBotSeconds; friendly += mode === 'teams' ? r.friendlyDamage : 0; combos += comboTotal(r.counts);
    wrath += r.counts['wrath.awaken'] || 0; fin += r.counts['fin.start'] || 0; wall += r.wallMs; botWall += r.botMsPerFrame * r.frames; frames += r.frames;
    idle = Math.max(idle, r.idleMax);
    for (const e of r.wallPushLog) console.log(`  ${id} seed ${r.seed} ${e.id} wallPush at (${e.x.toFixed(1)},${e.y.toFixed(1)},${e.z.toFixed(1)}) yaw=${e.yaw.toFixed(2)} nearest=${JSON.stringify(e.nearest)}`);
  }
  const stuckShare = stuck / Math.max(1, living), wallShare = wallPush / Math.max(1, living);
  console.log(`${id.padEnd(9)} ${String(4).padStart(7)} ${String(ended).padStart(5)} ${String(kos).padStart(4)} ${String(self).padStart(4)} ${String(lava).padStart(4)} ${String(ringout).padStart(7)} ${stuck.toFixed(0).padStart(5)} ${(stuckShare * 100).toFixed(1).padStart(4)} ${wallPush.toFixed(1).padStart(8)} ${(wallShare * 100).toFixed(1).padStart(4)} ${friendly.toFixed(1).padStart(8)} ${String(combos).padStart(6)} ${String(wrath).padStart(5)} ${String(fin).padStart(3)} ${(wall / Math.max(1, frames)).toFixed(4).padStart(8)} ${(botWall / Math.max(1, frames)).toFixed(4).padStart(12)}`);
  assert.equal(ended, 4, `${id}: not every six-fighter match ended`);
  assert.ok(self / Math.max(1, kos) < .1, `${id}: ${self}/${kos} KOs were self ring-outs`);
  if (id === 'naraka') assert.ok(lava <= 1, `${id}: ${lava} lava deaths in four six-fighter matches`);
  assert.ok(stuckShare < .03, `${id}: ${(stuckShare * 100).toFixed(2)}% of living bot-seconds were stuck`);
  assert.ok(wallShare < .03, `${id}: ${(wallShare * 100).toFixed(2)}% of living bot-seconds were wall pushes`);
  assert.equal(friendly, 0, `${id}: team mates took ${friendly.toFixed(2)} friendly damage`);
  assert.ok(idle < 2, `${id}: a living bot with a living foe was idle for ${idle.toFixed(2)}s`);
}

section('k. Combo / wrath / finisher / emote coverage');
const round4Coverage = Object.create(null);
const comboDuels = [];      // a fixed seed schedule (no hand-picked seeds): every deva on both arenas
for (let i = 0; i < 8; i++) comboDuels.push([810013 + i * 3011, ELEMENTS[i % 6], ELEMENTS[(i + 1 + (i >> 2)) % 6], i & 1 ? 'kailash' : 'mandir']);
for (let i = 0; i < comboDuels.length; i++) {
  const [seed, a, b, arena] = comboDuels[i];
  const r = checked({ seed, els: [a, b], skills: [2, 2], mode: 'duel', arena });
  mergeCounts(round4Coverage, r.counts); mergeCounts(round4Counts, r.counts);
}
for (let i = 0; i < 8; i++) {
  const arena = i & 1 ? 'kailash' : 'mandir', mode = i < 4 ? 'ffa' : 'teams';
  const skills = i < 4 ? [2, 2, 2, 2, 2, 2] : [2, 1, 2, 1, 2, 1];
  const r = checked({ seed: 910019 + i * 2371, els: ELEMENTS, skills, mode, arena });
  mergeCounts(round4Coverage, r.counts); mergeCounts(round4Counts, r.counts);
}
console.log('          cast landed');
// the round 8 kick rows are finishers of ARMED bots only (the sim's bots carry no weapon, the tuned baseline); tools/test-weapon-play.mjs checks that armed bots cast them
const KICK_ROWS = new Set(['kick', 'sweep', 'round', 'axe', 'side']);
for (const row of COMBOS.filter((c) => !KICK_ROWS.has(c.id))) {
  const cast = round4Coverage[`s2.combo.cast.${row.id}`] || 0, landed = round4Coverage[`s2.combo.${row.id}`] || 0;
  console.log(`${row.id.padEnd(9)} ${String(cast).padStart(4)} ${String(landed).padStart(6)}`);
}
for (const row of COMBOS.filter((c) => !KICK_ROWS.has(c.id))) {      // asserted after the whole table is printed
  const cast = round4Coverage[`s2.combo.cast.${row.id}`] || 0, landed = round4Coverage[`s2.combo.${row.id}`] || 0;
  assert.ok(cast >= 3, `${row.id} was cast only ${cast} times by skill-2 bots`);
  assert.ok(landed >= 1, `${row.id} never landed for a skill-2 bot`);
}
console.log(`  breaker-vs-guard=${round4Coverage['combo.breaker.vsGuard'] || 0} wrath=${round4Coverage['wrath.awaken'] || 0}/${round4Coverage['wrath.strike'] || 0} finishers=${round4Coverage['fin.start'] || 0}/${round4Coverage['fin.ko'] || 0} emotes=${Object.keys(round4Coverage).filter(k => k.startsWith('emote.') && k !== 'emote.inFight').reduce((n, k) => n + round4Coverage[k], 0)} in-fight=${round4Coverage['emote.inFight'] || 0}`);
assert.ok((round4Coverage['combo.breaker.vsGuard'] || 0) >= 1, 'Breaker never landed against a guarding target');      // about 1 in 10 Breakers meets a guard: 2 was chance
assert.ok((round4Coverage['wrath.awaken'] || 0) >= 4, 'fewer than four real-play wrath awakenings');
assert.equal(round4Coverage['wrath.awaken.far'] || 0, 0, 'a bot awakened with no foe within 15 m');
assert.ok((round4Coverage['fin.start'] || 0) >= 3, 'fewer than three finishers started');
assert.ok((round4Coverage['fin.ko'] || 0) >= 2, 'fewer than two finishers scored a KO');
assert.equal(round4Coverage['emote.inFight'] || 0, 0, 'a bot emoted within 25 m of a living foe');
assert.equal(counts['s0.grabPress'] || 0, 0, 'skill-0 bot pressed grab');
assert.equal(counts['s0.combo.cast.launcher'] || 0, 0, 'skill-0 bot cast launcher');
// air strikes and the Meteor: a novice never presses for them (bot.js), but a ground press still in the controller's 0.22 s input buffer can come out in the air when the bot is launched that instant; allow that rare case
for (const id of ['air', 'meteor']) assert.ok((counts[`s0.combo.cast.${id}`] || 0) <= 2, `skill-0 bot cast ${id} more than twice`);

section('l. Round-4 damage share (sections j and k)');
const damageKind = Object.create(null);
let damageAll = 0, meleeAll = 0;
for (const key in round4Counts) if (key.startsWith('dmg.bot')) {
  const p = key.indexOf('.', 4), kind = key.slice(p + 1), d = round4Counts[key];
  damageKind[kind] = (damageKind[kind] || 0) + d; damageAll += d; if (kind === 'melee') meleeAll += d;
}
let comboDamage = 0;
for (const row of COMBOS) comboDamage += round4Counts[`damage.combo.${row.id}`] || 0;
const wrathKinds = ['serpent', 'spout', 'skybolt', 'preta', 'twister', 'rubble'];      // Vayu's twister ticks may land as 'dot' (zone ticks), so its share is a lower bound
const wrathDamage = wrathKinds.reduce((n, k) => n + (damageKind[k] || 0), 0), awakenDamage = damageKind.awaken || 0;
const finDamage = damageKind.finisher || 0, toppleDamage = damageKind.topple || 0, chainDamage = Math.max(0, meleeAll - comboDamage);
const techniqueDamage = Math.max(0, damageAll - meleeAll - wrathDamage - awakenDamage - finDamage - toppleDamage);
const damageRows = [['melee chain', chainDamage], ...COMBOS.map(row => [`combo.${row.id}`, round4Counts[`damage.combo.${row.id}`] || 0]),
  ['wrath strikes', wrathDamage], ['awakening ring', awakenDamage], ['finishers', finDamage], ['techniques', techniqueDamage], ['topple hits', toppleDamage]];
console.log('category             damage   share');
for (const [name, d] of damageRows) console.log(`${name.padEnd(20)} ${d.toFixed(1).padStart(8)} ${(d / Math.max(1, damageAll) * 100).toFixed(1).padStart(6)}%`);
console.log(`${'total'.padEnd(20)} ${damageAll.toFixed(1).padStart(8)} 100.0%`);

masterSection();
gangSection();
proxySection();

// ---- p. The slower levels make a person's mistakes (late, loose, fewer strings), never a broken bot's: six Easy or six Normal
// bots on every arena neither stand idle, stick on walls nor walk off edges (measured: idle <= 1.3 s, stuck <= 0.4%, no self
// ring-out in 152 KOs)
section('p. Easy and Normal bots play believably');
for (const sk of [0, 1]) {
  let idle = 0, stuck = 0, living = 0, self = 0, kos = 0, ended = 0;
  for (let a = 0; a < ARENAS.length; a++) {
    const r = checked({ seed: 990001 + a * 4447, els: ELEMENTS, skills: ELEMENTS.map(() => sk), mode: 'ffa', arena: ARENAS[a].id, validate: false });
    idle = Math.max(idle, r.idleMax); stuck += r.stuckSeconds; living += r.livingBotSeconds; self += r.selfRingouts; kos += r.koCount; ended += r.ended ? 1 : 0;
  }
  const name = ['Easy', 'Normal'][sk];
  console.log(`  ${name.padEnd(6)} ended ${ended}/${ARENAS.length}  longest idle ${idle.toFixed(2)} s  stuck ${(stuck / Math.max(1, living) * 100).toFixed(2)}%  self ring-outs ${self}/${kos}`);
  assert.equal(ended, ARENAS.length, `${name}: not every six-bot match ended`);
  assert.ok(idle < 2, `${name}: a bot stood idle ${idle.toFixed(2)} s with a living foe`);
  assert.ok(stuck / Math.max(1, living) < .03, `${name}: ${(stuck / Math.max(1, living) * 100).toFixed(2)}% of living bot-seconds were stuck`);
  assert.ok(self / Math.max(1, kos) < .1, `${name}: ${self}/${kos} KOs were self ring-outs`);
}

sectionEnd();
if (failures.length) { console.log(`\n${failures.length} FAILED:\n  ` + failures.join('\n  ')); process.exit(1); }
console.log(`\nPASS: ${runNo} deterministic matches/probes completed without exceptions or NaNs.`);
