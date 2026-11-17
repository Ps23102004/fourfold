// Sends a summary of the crowd run to Nemotron Ultra (NVIDIA, via Nebius) and asks for findings; code then checks every cited match id exists.
// Run: node --env-file=<.env with NEBIUS_API_KEY> tools/crowd/report.mjs
import fs from 'node:fs';
const ULTRA = 'nvidia/Nemotron-3-Ultra-550b-a55b', URL = 'https://api.tokenfactory.nebius.com/v1/chat/completions';
const key = process.env.NEBIUS_API_KEY; if (!key) { console.error('NEBIUS_API_KEY is not set'); process.exit(1); }
const { results } = JSON.parse(fs.readFileSync('crowd-out/results.json', 'utf8'));
const { personas } = JSON.parse(fs.readFileSync('crowd-out/personas.json', 'utf8'));
const byId = new Map(personas.map((p) => [p.id, p]));
const ok = results.filter((r) => r.ok), n = ok.length;
const sum = (f) => ok.reduce((a, r) => a + f(r), 0), mean = (f) => +(sum(f) / n).toFixed(2);
function group(keyFn) {
  const g = {};
  for (const r of ok) for (let i = 0; i < r.els.length; i++) { const k = keyFn(r, i); (g[k] ||= { fighters: 0, matches: new Set(), selfRingouts: 0, stuckSec: 0, wallPush: 0, livingSec: 0 }); const o = g[k]; o.fighters++; o.matches.add(r.id); }
  return g;
}
const perArena = {}, perMode = {};
for (const r of ok) {
  for (const [map, k] of [[perArena, r.arena], [perMode, r.mode]]) { const o = (map[k] ||= { matches: 0, unfinished: 0, selfRingouts: 0, stuckSec: 0, wallPushSec: 0, livingSec: 0, koCount: 0 }); o.matches++; o.unfinished += r.ended ? 0 : 1; o.selfRingouts += r.selfRingouts; o.stuckSec += r.stuckSeconds; o.wallPushSec += +r.wallPushSeconds.toFixed(1); o.livingSec += r.livingBotSeconds; o.koCount += r.koCount; }
}
for (const m of [perArena, perMode]) for (const o of Object.values(m)) { o.stuckPer1000LivingSec = +(o.stuckSec / o.livingSec * 1000).toFixed(2); o.livingSec = Math.round(o.livingSec); }
const archetype = {};
for (const r of ok) for (const pid of r.personaIds) { const p = byId.get(pid); const a = (archetype[p.archetype] ||= { players: 0 }); a.players++; }
const top = (key, k = 8) => [...ok].sort((a, b) => b[key] - a[key]).slice(0, k).map((r) => ({ matchId: r.id, arena: r.arena, mode: r.mode, fighters: r.els.length, [key]: +r[key].toFixed(2), devas: r.els.join(',') }));
const summary = {
  game: 'FOURFOLD, a 3D arena fighter (six elemental devas, five arenas, 1 to 6 fighters, bots with human-style erratic input added on top)',
  crowd: { players: 1000, personasWrittenBy: 'Nemotron Nano', matches: n, crashedMatches: results.length - n, gameSecondsPerMatchLimit: 90, matchesFinishedWithinLimit: ok.filter((r) => r.ended).length, noKnockoutInMatch: ok.filter((r) => r.koCount === 0).length },
  means: { stuckSeconds: mean((r) => r.stuckSeconds), wallPushSeconds: mean((r) => r.wallPushSeconds), selfRingouts: mean((r) => r.selfRingouts), idleMaxSeconds: mean((r) => r.idleMax), lotusTakes: mean((r) => r.lotusTakes), friendlyDamage: mean((r) => r.friendlyDamage), msPerFrame: mean((r) => r.msPerFrame) },
  perArena, perMode, archetypesInCrowd: archetype,
  worstMatches: { stuckSeconds: top('stuckSeconds'), wallPushSeconds: top('wallPushSeconds'), selfRingouts: top('selfRingouts'), idleMax: top('idleMax', 5), msPerFrame: top('msPerFrame', 5) },
  notes: 'validateState throws on any NaN or infinite value in a fighter, shot, zone or construct; none was thrown. A match that does not finish in 90 game seconds is not necessarily a bug (a full round can last 154 s).',
};
const prompt = `You are a game QA analyst. Below is a summary of a headless crowd run of 1000 synthetic players (written by Nemotron Nano) over ${n} matches of a 3D arena fighting game. Find the most important findings: possible bugs, balance or map problems, and anything suspicious. Use ONLY numbers that appear in the summary. Reply with ONLY JSON: {"findings":[{"title":"...","severity":"high|medium|low","evidence":"one or two sentences using numbers from the summary","matchIds":[ids from worstMatches],"suspectedCause":"a short guess, marked as a guess","nextCheck":"one concrete step to confirm"}]} with at most 6 findings, each field under 60 words, and say plainly if an apparent anomaly is probably just a result of the erratic-input personas.\n\nSUMMARY:\n${JSON.stringify(summary)}`;
const t0 = Date.now();
const res = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model: ULTRA, messages: [{ role: 'user', content: prompt }], max_tokens: 20000, temperature: 0.2 }), signal: AbortSignal.timeout(14 * 60_000) });
const text = await res.text(); if (!res.ok) { console.error('HTTP', res.status, text.slice(0, 300)); process.exit(2); }
const j = JSON.parse(text), content = j.choices?.[0]?.message?.content || '';
let findings = []; fs.writeFileSync('crowd-out/ultra-raw.txt', content);
const clean = content.replace(/<think>[\s\S]*?<\/think>/g, '');
const at = clean.indexOf('{"findings"') >= 0 ? clean.indexOf('{"findings"') : clean.indexOf('{');
try { findings = JSON.parse(clean.slice(at, clean.lastIndexOf('}') + 1)).findings || []; } catch (e) { console.error('Ultra did not return parseable JSON (raw reply saved to crowd-out/ultra-raw.txt)'); }
const known = new Set(results.map((r) => r.id)), listed = new Set([...Object.values(summary.worstMatches).flat().map((m) => m.matchId)]);
for (const f of findings) { const bad = (f.matchIds || []).filter((id) => !known.has(id)); f.verified = { matchIdsExist: bad.length === 0, matchIdsInSummary: (f.matchIds || []).every((id) => listed.has(id)), dropped: bad }; f.matchIds = (f.matchIds || []).filter((id) => known.has(id)); }
fs.writeFileSync('crowd-out/ultra-findings.json', JSON.stringify({ model: ULTRA, seconds: (Date.now() - t0) / 1000, tokensIn: j.usage?.prompt_tokens, tokensOut: j.usage?.completion_tokens, summary, findings }, null, 1));
console.log(`Ultra: ${findings.length} findings in ${((Date.now() - t0) / 1000).toFixed(0)} s (${j.usage?.prompt_tokens} in / ${j.usage?.completion_tokens} out tokens)`);
for (const f of findings) console.log(`- [${f.severity}] ${f.title} (matches ${f.matchIds.join(',')})`);
