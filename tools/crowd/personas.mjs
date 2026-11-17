// Writes 1000 player personas with Nemotron Nano (NVIDIA, via Nebius Token Factory), the same model the "A Thousand Players" project uses.
// Run:  node --env-file=<path to the .env that holds NEBIUS_API_KEY> tools/crowd/personas.mjs [count]
// The key is read from the environment by Node only; this file never prints or stores it.
import fs from 'node:fs';
import { KIT } from '../../public/js/weapons.js';
const NANO = 'nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B';
const URL = 'https://api.tokenfactory.nebius.com/v1/chat/completions';
const ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
const ARENAS = ['mandir', 'swarga', 'naraka', 'kailash', 'samudra'];
const N = Number(process.argv[2]) || 1000, BATCH = 40;
const key = process.env.NEBIUS_API_KEY;
if (!key) { console.error('NEBIUS_API_KEY is not set'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0, tokensIn = 0, tokensOut = 0;

async function nano(n, batchNo) {
  const prompt = `Write ${n} distinct player personas for a 3D arena fighting game. Reply with ONLY a JSON array, no prose. Each item: {"name": short handle, "archetype": one of ["button-masher","turtle","aggressive-rusher","kiter","combo-hunter","edge-camper","flyer","grabber","confused-newbie","speed-runner","exploit-hunter","chaotic"], "deva": one of ${JSON.stringify(ELS)}, "style": one of ["melee","ranged","mixed"], "skill": integer 0 to 3 (0 clumsy, 3 expert), "chaos": number 0 to 1 (how often the player mashes random buttons or walks into odd places), "arena": one of ${JSON.stringify(ARENAS)}, "bio": one short sentence}. Vary them widely; batch number ${batchNo}.`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(URL, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: NANO, messages: [{ role: 'user', content: prompt }], max_tokens: 9000, temperature: 0.9, chat_template_kwargs: { enable_thinking: false } }),
    });
    const text = await res.text();
    if (res.status === 429 || res.status >= 500) { await sleep(1500 * 2 ** attempt); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    const j = JSON.parse(text); calls++; tokensIn += j.usage?.prompt_tokens || 0; tokensOut += j.usage?.completion_tokens || 0;
    const c = j.choices?.[0]?.message?.content || '';
    const a = c.indexOf('['), b = c.lastIndexOf(']');
    try { return JSON.parse(c.slice(a, b + 1)); } catch { await sleep(500); }
  }
  return [];
}

const valid = (p) => p && typeof p === 'object' && ELS.includes(p.deva) && ARENAS.includes(p.arena) && Number.isFinite(p.skill) && Number.isFinite(p.chaos) && typeof p.name === 'string';
const out = [], batches = Math.ceil(N / BATCH);
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (;;) {
    const i = next++; if (i >= batches) return;
    const got = await nano(BATCH, i + 1);
    for (const p of got) if (valid(p)) out.push(p);
    console.log(`batch ${i + 1}/${batches}: ${got.filter(valid).length} valid of ${got.length}`);
  }
}));
// weapons are chosen in code from the deva's own kit (a model never picks an id the game would refuse); skill and chaos are clamped
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const personas = out.slice(0, N).map((p, i) => {
  const kit = KIT[p.deva] || [];
  const ranged = kit.filter((w) => w === 'dhanush'), melee = kit.filter((w) => w !== 'dhanush');
  const pool = p.style === 'ranged' && ranged.length ? ranged : p.style === 'melee' && melee.length ? melee : kit;
  return { id: i, name: String(p.name).slice(0, 24), archetype: String(p.archetype || ''), deva: p.deva, weapon: pool.length ? pool[Math.floor(rnd() * pool.length)] : null, skill: Math.max(0, Math.min(3, Math.round(p.skill))), chaos: Math.max(0, Math.min(1, p.chaos)), arena: p.arena, bio: String(p.bio || '').slice(0, 120), source: 'nemotron-nano' };
});
const fromModel = personas.length;
while (personas.length < N) {      // the model fell short: fill with seeded-random personas, marked as such in the file
  const i = personas.length, deva = ELS[Math.floor(rnd() * 6)], kit = KIT[deva] || [];
  personas.push({ id: i, name: `fill${i}`, archetype: 'random', deva, weapon: kit.length ? kit[Math.floor(rnd() * kit.length)] : null, skill: Math.floor(rnd() * 4), chaos: Math.round(rnd() * 100) / 100, arena: ARENAS[Math.floor(rnd() * 5)], bio: '', source: 'fallback' });
}
fs.mkdirSync('crowd-out', { recursive: true });
fs.writeFileSync('crowd-out/personas.json', JSON.stringify({ model: NANO, requested: N, fromModel, fallback: N - fromModel, calls, tokensIn, tokensOut, personas }, null, 1));
console.log(`personas: ${fromModel} from Nemotron Nano, ${N - fromModel} fallback; ${calls} calls, ${tokensIn} in / ${tokensOut} out tokens`);
