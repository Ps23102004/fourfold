# Crowd test: 1,000 synthetic players on FOURFOLD (2026-11-17)

A crowd of synthetic players, written by NVIDIA Nemotron, played FOURFOLD to look for bugs. It reuses the approach of the
"A Thousand Players" project (Nemotron Nano writes the players, a deterministic headless engine plays them, Nemotron Ultra reads
the results, code checks the model's claims). The Market Brawl engine of that project cannot run FOURFOLD, so the harness here
(`tools/crowd/`) drives FOURFOLD's own headless simulator (`tools/sim.mjs`) instead.

## What ran

| Step | What | Result |
|---|---|---|
| Personas | Nemotron Nano (`NVIDIA-Nemotron-3-Nano-30B-A3B`, via Nebius Token Factory), 26 calls | 1,000 personas, all from the model (0 fallback); 5,945 tokens in, 62,752 out. Each has a deva, a skill 0 to 3, a "chaos" level (how often the player mashes random buttons or walks into odd places), an arena and a bio. Weapons were chosen in code from the deva's own kit. |
| Crowd | `tools/crowd/run.mjs`: the 1,000 players in 286 matches of 1 to 6 fighters, all five arenas, 90 game seconds each, 9 worker processes | 67 s wall time. 0 crashed matches. `validateState` (no NaN or infinite value in any fighter, shot, zone or construct) never fired. |
| Report | `tools/crowd/report.mjs`: one call to Nemotron Ultra (`Nemotron-3-Ultra-550b-a55b`) over a summary of the run | 5 findings (2,732 tokens in, 3,929 out). Code checked that every cited match id exists (all did). |
| Check of each finding | `tools/crowd/experiment.mjs`, `hotspots.mjs`, `ffa.mjs`, `probe.mjs` | See below. |
| Real browser | The black-box mode of the "A Thousand Players" repo (`blackbox/cli.mjs`) against the running server, 75 s, plus Nemotron Super-VL on three screenshots | Run 1 found one console warning (below); after the fix, run 2 had 0 findings and the vision model saw no glitch. It only reached the menu and pause screens, so it says little about fighting. |

## Findings, and what each one turned out to be

1. **Mandir: bots get stuck and push into walls (real, not fixed).** Ultra flagged Mandir (1.61 stuck seconds per 1,000 living
   seconds against 0.12 to 0.85 elsewhere). The controlled check is the same 40 seeds on every arena with plain bots (no erratic
   input): Mandir stuck 4.50 per 1,000 s, wall-push 11.4 per 1,000 s; the other arenas 0.15 to 1.30 and 1.7 to 4.6. So it is the map
   or the bot's navigation, not the erratic personas (erratic players lowered it to 0.58, because they wander out of the trap).
   The worst spot is the pillar ring round the pool: pillar #6 at (12.5, 5.2) next to spawn 0, hit 24 times in 40 matches, plus
   a low wall at (16, -30). Suspected cause (a guess): the bots' navigation grid uses 1.5 m cells and a single thin ray between
   cells, so a 1.4 m pillar can slip between two rays. I tried three rays 0.4 m apart: Mandir stuck fell from 4.50 to 3.05 but
   pillar #6 was still hit, so it was not the whole cause, and I reverted it rather than change the tuned bots on the day of
   submission. Effect in play: an AI fighter spends a few seconds pushing a pillar at the start of a match. Players are not affected.
2. **Free-for-all "unfinished" (false alarm).** Ultra flagged 74 of 83 free-for-all matches as unfinished. They were cut off at my
   90 s limit. With the real 154 s round limit, 24 of 24 plain-bot free-for-alls finished (round clock 153 s, or earlier on a win).
3. **Self-ringouts on Swarga and Naraka (expected).** 1.90 and 1.35 per match with erratic players against 0.10 and 0.03 with plain
   bots, so it is erratic players walking off open edges, not a map defect.
4. **Frame cost in 6-fighter matches (not a bug).** The worst was 1.72 ms per simulated frame headless against a 0.46 mean; far under
   the 16.7 ms budget.
5. **AI idle 1.5 s (by design).** 1.5 s is the cap the harness counts as idle; mean was 0.27 s.

## Fixed after the first report (2026-11-17, second pass)

- **Floor seams (fixed in Mandir and Swarga).** A physics scan (`tools/crowd/holes2.mjs`) puts a fighter on every spot of every
  arena where the ground query finds nothing next to a wall, and checks whether it falls. In Mandir two 1 m cells beside the western
  pool (around (-29.5, +-3.5)) and in Swarga six cells (around (-38, 9) and (-34.5, +-2.5)) really dropped a fighter out of the court (more than 3 m in
  1.5 s, then a knock-out). Each is now a 1.2 m floor tile that is drawn (pale stone) and has its collision, flush with the floor around it
  (`public/js/seals.js`, added in `arena.js` and `arena-swarga.js` before the meshes are merged). The scan then finds no falling cell
  in either arena. A first version used invisible collision only; `tools/crowd/visible-floor.mjs` showed those cells have open sky under
  them, so the tiles are visible now, otherwise a fighter would have stood on thin air.
- **Gaps left alone.** The scan still finds falling cells in Naraka (beside the carpeted stair, around (+-4, -33)), Samudra (the tide
  channel and four spots along x = 25) and Kailash (the crevasse, crossed by four rock bridges). `visible-floor.mjs` shows there is no
  visible floor under any of them, only open air or water, and patching them cell by cell made the void grow, so they are open edges and
  designed gaps, not floor that is drawn but has no collision. I could not tell which one, if any, is the empty space you saw.
- **Bots sliding along the Mandir pillar (not fixed, tried twice).** The cause is the bots' route map: its cells are 1.5 m wide and the
  bot walks in straight lines between cell centres, so it clips the corner of pillar #6 beside spawn 0 and slides along it. Blocking the cells
  round every slim obstacle removed that hotspot and cut Mandir wall-push by 29%, but `tools/test-bots.mjs` then failed 5 checks (Mandir
  stuck seconds 72 of 1,835, the Easy and Normal duel win rates, the Signature and Breaker counts). Blocking only the carved pillars
  gave 2 failures (Signature cast 0 times by skill-2 bots, and it never landed). Both versions are reverted: the AI levels were tuned
  against the old routes and the full suite passes only with them.

## Found by the real browser and fixed

- `THREE.Clock: This module has been deprecated` in the browser console on every load (Three.js r187). Replaced by a small timer
  with the same two calls in `public/js/main.js` and `public/js/quality.js`. The warning is gone in the second black-box run;
  `hud-check` and `exposure` tests pass.

## Limits

- The synthetic players are bots with erratic input added on top, not people; findings are samples, not proof.
- The headless engine has no renderer, no network and no controller input, so it cannot find drawing, networking or pad bugs.
- One Ultra call, one run per seed set. Ultra's titles and causes are model claims; only the match ids and the numbers I re-measured
  are checked.
- Not tested: real players over the internet, a real controller.

Files: `crowd-out/personas.json` (the 1,000 players), `crowd-out/results.json` (every match), `crowd-out/ultra-findings.json`.
