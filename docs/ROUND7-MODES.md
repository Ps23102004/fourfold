# Round 7: game types, scoring, health recovery, match setup

Contract for the work in this round. Every number here is a default the code takes from `public/js/rules.js` (one place).
Existing behaviour must not change unless a line below says so: `tools/test-match.mjs` and `tools/test-bots.mjs` keep passing.

## Why
The player could not see how to pick a realm or a room code (they lived behind the "Play with Friends" screen and the host panel
on **H**), there was one scoring style (round wins), once beaten down there was no way to get health back, and no team deathmatch,
no choice of how many lives, no results screen.

## Game types (`settings.mode`)
| mode | name | rule |
|---|---|---|
| `auto` | Automatic | as today: 1 person = `trial`, 2 = `duel`, 4 or 6 = `teams`, else `ffa` |
| `trial` | Solo Trial | unchanged |
| `duel` | Duel | unchanged (first to 3 rounds) |
| `ffa` | Last Standing | everyone for themselves, `lives` lives each (1 to 5, default 3). Out of lives = out. Last fighter standing wins the round; first to 2 rounds wins |
| `teams` | Team Battle | two teams (1v1, 2v2, 3v3: needs an even number of fighters, 2 to 6), `lives` lives each (default 1, as today). A team is out when all its members are out. Last team standing wins the round. First to 3 rounds when `lives` is 1, else 2 |
| `dm` | Deathmatch | free for all, endless respawn, one round. Ends when someone reaches `kills` (5 to 30, default 10) or `minutes` (2 to 10, default 5) run out. Most points wins |
| `tdm` | Team Deathmatch | as `dm` with two teams: the team total counts. `kills` is the team target (default 15) |

Settings object (all new fields optional, so an older host or snapshot still works):
`{ mode, bots, skill, finishers, lives, kills, minutes, regen, pickups }`
- `lives`: `null` or an integer 1..5 (`null` = the mode's default: ffa 3, teams 1). Used by `ffa` and `teams` only.
- `kills`: integer 5..30 or `null` (default by mode). `minutes`: integer 2..10, default 5. Used by `dm` and `tdm` only.
- `regen` (default true), `pickups` (default true): the two health-recovery rules below.

## Scoring (per fighter, live)
- Points: a knock-out is +1, a finisher knock-out is +2, falling or dying with no one to credit is -1 (never below 0 total).
- Stats kept per fighter id: `{ k: kills, d: deaths, p: points }` in `state.stats`, published in the host snapshot.
- Team score (`teams`, `tdm`): the sum of its members' points. Round wins for `ffa`/`teams` stay in `state.scores` as today.
- Ranking: points descending, then fewer deaths, then more kills, then lower fighter number. Same order for the scoreboard, the
  results screen and the match winner in `dm`/`tdm`. A tie on all four at the time limit is a draw.

## Health recovery (every game type; `regen` and `pickups` can be turned off in the setup)
- Out-of-combat regeneration: a living fighter that has not taken damage for `REGEN_DELAY` = 5 s heals `REGEN_RATE` = 3 hp/s, up to
  `REGEN_CAP` = 65 hp (never above it; a fighter already above the cap is not touched). Taking damage resets the delay. Only while the
  phase is `fight`, or `warmup`.
- Health lotus (pickup): 4 pickups per realm at fixed ground points, +`LOTUS_HEAL` = 40 hp (up to 100), back `LOTUS_RESPAWN` = 25 s
  after being taken, first available `LOTUS_FIRST` = 10 s into a round. Touched at 1.4 m horizontal and 2 m vertical.
  Fighters that are down or frozen cannot take one. Each client decides for its own local fighters (people and, on the host, bots) and
  broadcasts `net.ev('lotus', { i, t })`; everyone hides pickup `i` until `t` (shared clock, `net.now()`) + `LOTUS_RESPAWN`.
- A round start (`beginRound`) resets regen timers and shows all lotuses after `LOTUS_FIRST`.

## Files and who touches what (do not edit files outside your task)
| task | creates / edits |
|---|---|
| T1a | creates `public/js/rules.js`, `tools/test-rules.mjs` |
| T1b | edits `public/js/match.js`, `tools/test-match.mjs` (uses `rules.js`) |
| T2 | creates `public/js/lotus.js`, `tools/test-lotus.mjs`; edits `public/js/main.js` (a few lines to create it, call `update`, wire the net event) and `public/js/player.js` only for the damage timestamp |
| T3 | edits `public/js/hud.js`, `public/index.html`, `public/js/menu.js` (match setup screen, scoreboard, top bar, results) |

## Style
Plain ES modules, no new dependencies, no allocation in per-frame code, comments say why. After editing run `node --check` on each file.

## What was built (2026-11-16)
- `public/js/rules.js` (pure rules, `tools/test-rules.mjs`, 48 checks), `public/js/match.js` (modes, lives, stats, limits; `tools/test-match.mjs` gained 7 sections), `public/js/lotus.js` + `lotusmesh.js` (`tools/test-lotus.mjs`, 51 checks), `public/js/hud.js` and `public/index.html` (Match Setup screen, host panel, match bar, fighter list, scoreboard, results, pause menu invite), `main.js` and `server.js` (settings carried through room setup and arena changes).
- Not done: bots do not walk to a health lotus when hurt (they take one only if they pass over it); a late joiner does not see which lotuses were already taken.
- Written by the local Qwen3.8-27B: `regenStep` and the three `lotus*` helpers in `rules.js`. Everything else by Claude: Qwen (a thinking model) spent its whole token budget thinking on every larger brief and returned nothing, so only briefs of a few small functions worked.
