# Round 8: Hindu weapons, kicks, strike effects, mash combos

Design and contract (2026-11-16). **Section 9 (amendments after the GPT-6.1 Sol review) supersedes anything above it that it contradicts.** Numbers are defaults; they live in ONE new file, `public/js/weapons.js` (pure data and pure
helpers, no THREE), exactly as `rules.js` does for round 7. Everything in `elements.js` (MELEE, COMBOS, MELEE_EL, kits) stays as
it is: a weapon is a *modifier layer* over the existing blow table, so the tuned bot levels and every old test remain valid for
the default weapon.

## 0. What exists today (read before changing anything)
- Six devas: Agni (fire), Varuna (water), Bhumi Devi (earth), Vayu (wind), Indra (storm), Yama (shade). Only Indra (vajra) and Yama
  (danda) hold a prop (baked into the regalia mesh, `regalia.js`, `jewels.prop`); the other four fight bare-handed.
- Strike (`primary`) is a ranged bolt string, or with a foe within 2.2 m in front a **hand-to-hand blow** (`MELEE` by index `k`).
  `player.js strikeTok()` turns each press into a token for `combo.js` (`L` strike, `H` heavy tap): Chain `LLLL`, Breaker `LH`,
  Launcher `LLH`, Signature `LLLH` (the deva's own ender, `EL[el].combo.sig`), Smash `HH`, Flurry (mash after `LLL`), Air `LL`/`H`,
  Ram (dash + heavy). Presses made during a blow are queued (`mq`, up to 6, 0.8 s).
- Damage is decided on the **victim's client** from the attacker's cast message (`spells.melee` sends `{melee:1, k, reach, dx, dz,
  bz, ar, cn ...}`; `doMelee` reads `MELEE[k]`, `MELEE_EL[el]`). So any weapon number that changes damage MUST be derivable
  from the message plus shared tables, and validated (`validCast`).
- There is already a combo counter in the HUD (`hud.js`, `#combo`, fed by `hit` events with `cn`).

### Why "mashing the attack button gives no combo" (measured, see section 7)
1. A string only starts when a foe is within **2.2 m and inside a 57 degree cone** at the first press; at 2.5 to 4 m (where a person
   actually stands while mashing) every press is a ranged bolt, so no combo ever starts.
2. The Spin Kick (3rd blow) knocks the foe 1.5 m past reach; the 4th press then fell back to a bolt unless the "follow" lunge fires.
3. Only one string exists per deva, all blows look and feel alike, and there is no kick, so nothing rewards variation.
The fix is **strike assist** (a foe within weapon reach + 1.6 m in a 100 degree cone turns the press into a blow with a step-in),
more strings (kick tokens), per-weapon finishers and a real counter with finisher feedback. See section 5.

## 1. Weapons
A weapon is chosen per deva (2 to 3 each, the first is the deva's **signature** and the default). Elements infuse every weapon:
the trail, sparks and the rider status of the blow come from the deva's element (fire burns, water soaks, earth stuns on the
finisher, wind lifts, storm shocks, shade marks), so "power syncs with the weapon" literally: the same khanda is a flaming sword in
Agni's hand and a lightning blade in Indra's.

Stat columns (multipliers on the existing blow, unless noted):
`dmg` damage x, `spd` blow time x (windup and recovery; below 1 is faster), `reach` metres added to the blow's reach, `arc` cone
degrees (replaces the blow's arc when set), `kb` push x, `guard` seconds of guard break on EVERY blow (0 = none),
`fin` the weapon's own finisher rider (see below), `flurry` max blows of the mash Flurry (default 8).
**Balance rule: `dmg / spd` stays within 0.96 to 1.06 for every weapon (equal sustained damage), so a weapon is never better at
raw damage per second; it trades reach, speed, push, guard-break, arc and finisher.** The default (signature) weapon of each deva is
exactly the numbers shipped today (dmg 1, spd 1, reach 0), so existing balance holds.

| id | name | type | dmg | spd | reach | arc | kb | guard | finisher rider (LLLH ender and the 4th blow) | feel |
|---|---|---|---|---|---|---|---|---|---|---|
| `shakti` | Shakti (spear of Agni) | spear | 1.00 | 1.00 | +0.7 | 55 | 1.1 | 0 | longer lunge (+1 m) on the Lunge and Ram | long, narrow thrusts; reach is its edge |
| `khanda` | Khanda (straight sword) | sword | 0.90 | 0.90 | +0.2 | 75 | 0.9 | 0 | 4th blow adds a second slash (+4 dmg) | fast and even |
| `dhanush` | Dhanush-baan (bow and arrows) | bow | melee 0.70 | melee 0.80 | -0.1 | 70 | 0.8 | 0 | ranged string x1.30 dmg, x1.2 speed, cd x1.1 | archer: arrows at range, a bow-bash in reach |
| `pasha` | Pasha (noose of Varuna) | noose | 0.90 | 0.92 | +1.0 | 40 | 0.8 | 0 | finisher roots the foe 0.5 s and drags him in | whip reach, snares |
| `shamsher` | Shamsher / talwar (curved sabre) | sabre | 0.80 | 0.80 | +0.1 | 85 | 0.85 | 0 | `flurry` 10; Lunge +1 m | very fast; the mash weapon |
| `trishul` | Trishul (trident) | trident | 1.10 | 1.12 | +0.5 | 60 | 1.0 | 0 | finisher: three prongs, hits every foe within 1.6 m of the target (splash 40%) | reach and crowd control |
| `gada` | Gada (mace) | mace | 1.30 | 1.30 | +0.1 | 80 | 1.5 | 0.20 | finisher: stun 0.5 s | slow, heavy, breaks guards |
| `parashu` | Parashu (battle-axe) | axe | 1.40 | 1.40 | 0 | 75 | 1.2 | 0.30 | finisher: knock-down 0.8 s; props take x2 | the slowest, the hardest |
| `chakra` | Chakra (war discus) | discus | 0.85 | 0.82 | -0.1 | 130 | 0.8 | 0 | finisher is a 360 degree spin (everyone within reach) | wide arcs; short reach |
| `vajra` | Vajra (thunderbolt) | relic | 1.00 | 1.00 | 0 | (as is) | 1.0 | 0 | stun 0.2 (as is) | Indra's signature, unchanged |
| `danda` | Danda (staff of Yama) | staff | 1.00 | 1.00 | 0 (2.6 as is) | (as is) | 1.0 | 0 | mark 5 s (as is) | Yama's signature, unchanged |

`dmg/spd`: shakti 1.00, khanda 1.00, dhanush melee 0.875 (made up on the ranged string), pasha 0.98, shamsher 1.00, trishul 0.98, gada
1.00, parashu 1.00, chakra 1.04, vajra 1.00, danda 1.00.

### Per-deva kits (first = signature = default)
| Deva | 1 (signature) | 2 | 3 |
|---|---|---|---|
| Agni (fire) | `shakti` | `khanda` | `dhanush` |
| Varuna (water) | `pasha` | `shamsher` | `trishul` |
| Bhumi Devi (earth) | `gada` | `parashu` | `trishul` |
| Vayu (wind) | `chakra` | `dhanush` | `shamsher` |
| Indra (storm) | `vajra` | `dhanush` (Indradhanush, the rainbow bow) | `khanda` |
| Yama (shade) | `danda` | `gada` (the Kaladanda mace) | `pasha` |

Element infusion per blow, unchanged from today (`MELEE_EL`): fire burn 1 s (2 s on a finisher), water wet, earth x1.1 and finisher
stun 0.4, wind finisher ky 15, storm finisher stun 0.2, shade finisher mark 5. The weapon's own `fin` rider stacks with it
(the longer of two stuns, not a sum).

### Signature enders (`L L L H`)
Each deva keeps today's ender with the signature weapon. With another weapon the ender is **that weapon's**: same damage budget
(dmg 16 base x the weapon's `dmg`), the weapon's rider, and a weapon-specific act/trail (section 4). Damage table (before the deva's
`MELEE_EL.dmg`): spear 16, sword 14+4, bow-bash 11 plus an arrow volley, noose 14, sabre 12, trident 17, mace 21, axe 22, discus 14 x2
(two spins), as `weapons.js SIG`. Resulting finisher damage per press stays within +/- 8% of 16 per second of time spent.

## 2. Kicks
New input `kick` (`inp.kick`): key **X**, mouse back button, gamepad **Share** (the scoreboard stays on Tab, and on the pad moves to the Home button). A kick uses the foot,
never the weapon, so a deva can mix them; it costs 0 focus, and has its own tiny cooldown (the blow's recovery).

| k | move | token | when | dmg | kb / ky | windup / recover | reach | notes |
|---|---|---|---|---|---|---|---|---|
| 16 | Front Kick | `K` | ground | 7 | 8 / 1 | 0.12 / 0.20 | 2.0 | the "get off me" push; act `kick` |
| 17 | Sweep | `LK` | after a blow | 9 | 3 / 0 | 0.16 / 0.26 | 2.1 | knock-down 0.6 s; low, so Guard does not stop it (guard break 0.2) |
| 18 | Roundhouse | `LLK` | after 2 blows | 12 | 11 / 2 | 0.18 / 0.28 | 2.2 | act `mkick`; arc 100 |
| 19 | Axe Kick | `LLLK` | after 3 blows | 15 | 3 / -4 | 0.22 / 0.34 | 2.2 | act `airkick`; stun 0.4 s, a finisher: element finisher rider applies |
| 20 | Side Kick | `KK` | second kick | 10 | 13 / 2 | 0.14 / 0.24 | 2.2 | act `lunge`; ring-out tool |
| 4 | Dive Kick | `K` in the air | foe below | as today | | | | the existing airkick (token `K` in the air = `H` Meteor stays) |

Kicks are blows in the same table (`MELEE` entries 16..20), so damage, push, guard break, hit events, combo counting, the burst at 10
hits, props and the HUD list work with no new path. A kick is not changed by the weapon (`dmg/kb` x1) except Blaze Aura / Stone Skin
which already scale every blow.

## 3. Mash combos, buffering and the counter
Tokens: `L` strike, `H` heavy tap, `K` kick, `D` dash. Strings (ground unless said):

| string | name | blows | finisher? |
|---|---|---|---|
| `LLLL` | Chain | jab, cross, spin kick, rising finisher | rising finisher (launches) |
| `LLLH` | Signature | three blows + the weapon's own ender | yes |
| `LLH` | Launcher | | launches |
| `LH` | Breaker | guard-breaking shoulder | |
| `HH` | Double Smash | | knock-down |
| `LK` / `LLK` / `LLLK` / `K` / `KK` | Sweep / Roundhouse / Axe Kick / Front / Side | kick routes (section 2) | Axe Kick |
| `LLL` + mash | Flurry | up to `flurry` (8, shamsher 10) rapid blows, then the rising finisher | yes |
| air `LL`, air `H` | Air strikes, Meteor | as today | |
| `D H` | Ram | as today | |

**Input buffer.** Every Strike, Heavy-tap and Kick press is a token that is queued while a blow plays and played the moment the
blow's recovery ends; the queue is 3 deep (was 6, 0.8 s) and a token older than **0.30 s** is dropped (so a mash 0.4 s ago does not
fire after a pause), except that a held button repeats at the pace of the blows. Tokens are never lost between the end of a string and
the start of the next (the matcher keeps its history for a 0.55 s gap, as today).
**Strike assist** (the real fix of "no combo when I mash"): a Strike or Kick press with a foe within `reach + 1.6 m` (weapon reach) in
a 100 degree cone, line of sight clear, starts/continues a hand-to-hand string and the blow steps toward the foe (the existing
`FOLLOW` lunge, up to 1.6 m, never off a ledge). With no foe in that zone the press is the ranged shot as today.
**Counter.** `f.comboN` (existing) shows the running hits; the HUD counter pulses on each hit, goes gold on a finisher and shows the
string's name (`Chain`, `Roundhouse` ...). Hit-stop and shake scale with the finisher (section 4). The burst at 10 hits (`BURST_N`) and
the damage scaling at 5 hits (x0.8) and 9 (x0.6) are unchanged.

## 4. Strike effects, feedback
All effects are cheap and shared: no new point lights, shared geometries and materials, no per-frame allocation.
- **Trail:** the striking hand or foot already leaves an element-coloured trail (vfx). With a weapon the trail is drawn from the weapon
  tip (`model.propPos`) and its width and length follow `weapons.js` (`trail: {w, len}`): wide for the mace and axe, thin and long for the
  spear and noose, a full ring for the discus.
- **Hit sparks:** per element colour, count and speed by weapon weight; a finisher adds a ring and a flash (`fx.ring`, `fx.sparks`).
- **Element burst on a finisher:** fire embers, water droplets, earth chips, wind streaks, lightning forks, shade smoke (the
  existing `emit('hit', el, 'melee', ...)` event, vfx chooses by `el`, now also by weapon type via `ev.w`).
- **Hit-stop:** a local freeze of 0.03 s on a normal hit, 0.06 s on a heavy weapon, 0.09 s on a finisher, applied to the attacker's
  own animation and camera (not the simulation or the network clock), through `ctx.hitStop(seconds)`.
- **Camera shake / rumble:** already on every blow; scaled by weapon weight (gada, parashu strong).
- **Sound:** swing and hit sounds per weapon class (`audio.js` has `swing`, `thud`, `zap`; a weapon maps to one of a small set, with a
  pitch variation per hit so mashing does not machine-gun one sample).
- **Weapon mesh:** built in code (no assets), a `THREE.Group` child of the right-hand bone, sized in `weapons-mesh.js`; Indra's vajra and Yama's
  danda keep their baked regalia prop when they are the chosen weapon (the baked prop is hidden when another weapon is chosen).

## 5. Choosing a weapon, saving, network
- **UI:** the lobby deva screen gets a row under the deva preview: three weapon cards (icon, name, one line, a 3-bar stat strip: speed, power,
  reach). Click or Left/Right on the row picks it; the choice is remembered per deva (`localStorage fourfold.weapon.<el>`) and
  shown in the move list (M) with the moves it changes. Pressing **B** in the warm-up cycles the weapon (so it can be tried on a dummy bot
  at once); the card row is the same widget.
- **Wire:** `net.join({name, el, color, weapon})`, `net.pick(el, color, weapon)` and the server's `joined`/`pick` events carry
  `weapon` (a short id, validated against the deva's kit on the server: an unknown id becomes the deva's default, so a hacked client
  cannot hold another deva's weapon). Everyone's `f.weapon` is set from it; the model builds the weapon mesh from it.
- **Casts:** `spells.melee(f, o)` adds `w` (the weapon id) to the cast; `validCast` accepts `w` only if it is in the caster's deva kit
  (and `e.el === f.el`, which the receiver also checks against the caster's record), and the victim's client derives dmg/kb/rider from
  `weapons.js`. A remote claim is capped as the reach claim already is. A ranged string (bow) carries `w` too.
- **Bots:** `bot.js` reads reach, speed and the strike-assist distance from `weapons.js` (`reachOf(f)`); bots get a random weapon of their
  deva in the game (`main.js addFighter`), the signature in the headless sim (so the tuned levels stay valid), and use kicks and strings
  like a person does (same input record, no allocation in `update`).

## 6. Balance
- `dmg/spd` in 0.96..1.06 for all weapons (table above); reach is paid for with spd or arc or kb.
- Re-measure: `tools/balance-weapons.mjs` (mirror duels of one deva with each pair of its weapons, 3 seeds both sides; target each weapon's
  win rate 35..65%); `tools/test-bots.mjs` must stay green with the default weapon (stand-in person 1v1 Easy ~75%, Normal ~46%,
  Hard ~28%, Master ~4%). Any retune is stated with the measured numbers.
- A weapon must never be strictly best: the bow is the only ranged weapon but is weak in reach, the mace/axe are slow (open to dashes and
  guard-breaks are not needed against a guard), the spear and noose are weak up close (the foe inside reach 1 m is not hit by the
  noose: min range 0.6 m).

## 7. Tests and verification (what each phase adds)
1. `tools/test-weapons.mjs`: tables (every deva has 2 to 3 weapons, first is the default, ids unique and valid, dmg/spd rule, every
   weapon has a trail, a mesh key and a finisher), pure helpers (stat lookup, combo-window and buffer maths, validation), network
   validation (`validCast` rejects a foreign weapon).
2. `tools/test-kicks.mjs`: the new blows and strings in the matcher; strike assist; buffer; counter.
3. `tools/mash.mjs` (a measurement and a test): a stand-in presses Strike at 8 Hz at distances 1.5 to 4 m against an idle dummy and
   reports the blows that come out: before vs after.
4. Real browser: screenshots of each weapon, the kicks, the effects, the selection screen and a combo.

## 8. Phases
(1) data + selection + network + models; (2) kicks; (3) effects and feedback; (4) mash combos, buffer, assist, counter; (5) bots;
(6) HUD move list; (7) README/docs/MOVES.md. Each ends with its tests and a local commit.

## 9. Amendments after the Sol design review (these win over sections 1 to 8)
Sol (GPT-6.1) reviewed sections 1 to 8 against the code; the findings that were right and what changed:
1. **Baseline.** "No weapon" (`f.weapon === null`, the legacy numbers) is the tuned baseline and is what the headless sim, `test-bots.mjs` and
   every old test use, so they stay valid. In the game every fighter has a weapon (default = the deva's signature). Weapons are balanced
   against each other by `dmg/spd` and measured against the baseline in `tools/balance-weapons.mjs`.
2. **One pure resolver.** `weapons.js effBlow(el, weaponId, k)` returns `{dmg, kb, ky, reach, arc, windup, recover, guard, status, down, stun, root,
   ender}` for blow `k` and is used by BOTH the attacker's controller (timing, reach, assist) and the victim's `doMelee` (damage, push, riders).
   `MELEE_EL` and the Signature are folded in there. Reach = max(blow reach, deva reach) + weapon reach (may be negative, floor 0.8). The cast's
   reach claim and the receiver's cap use `effBlow(...).reach` (+0.6 slack), not the old table. `elements.js` gains `MELEE[16..20]` (kicks); no
   existing entry changes.
3. **No weapon id in the cast.** Damage is derived from the **caster's own record** (`byId(e.f).weapon`, set from the server's validated `joined`/`pick`
   events), so a cast cannot claim a weapon. Weapon changes are accepted only in the lobby and the warm-up, so a swap never races a fight.
   `validCast` additionally requires, for melee casts, `ownerOk(e.f, e.from)` and `e.el === caster.el` (the finding on the baseline commit).
   Combat stays client-trusted as the rest of the game is (a hacked client can send any legal `k`); there is no server-side timing check. Stated, not hidden.
4. **Finishers are single-geometry.** No splash, no extra hits, no new ids: a weapon's ender is the same single blow with other numbers (damage, push, arc,
   status). Chakra's spin is arc 360; the trident's rider is a stun; the noose's is a root 0.5 s plus a pull (negative push); the khanda's "second slash" is
   folded into its damage. Ender damage = the deva's signature damage x the weapon's `dmg` (so the budget is `dmg/spd` like every blow; section 1's SIG list is dropped).
5. **Bow.** Melee 0.75 dmg / 0.80 spd (0.94); the ranged string is the specialty: dmg x1.25, cooldown x1.15 (1.09 per second) and speed x1.2. It is the one weapon
   outside the 0.96 to 1.06 band on purpose, and `balance-weapons.mjs` measures it.
6. **Buffer.** The existing queue (`mq`: up to 6 blows, 0.8 s) is kept as it is; the "0.30 s / 3 deep" rule is dropped. The measured cause of "no combo when
   mashing" is reach and facing (section 0), not the buffer. Kicks are queued the same way (tokens resolved at the press). Held buttons repeat at the pace of
   the blows (as today).
7. **Kick path.** Kicks go through `begin('primary', 2, k)` with `k >= 16`, cost 0 focus, no cooldown beyond the blow itself, and are never turned into a ranged
   shot: a kick with no foe whiffs. Strike assist applies to Strike and Kick (not Heavy). Air `K` = the existing Dive Kick (k 4) when a foe is below, else nothing; air
   `H` stays the Meteor. Wind's lift stays on k 3 only (kicks do not inherit it); the Axe Kick's push is downward and gives only its stun.
8. **Assist** uses the absolute effective reach (`effBlow(...).reach`) plus 1.6 m, a 100 degree cone, line of sight, never off a ledge or while rooted, and the
   existing `FOLLOW` step-in generalised; with no foe the press is the ranged shot as before.
9. **Hit-stop** is the attacker's animation and camera only, started from a confirmed local hit event (not from the cast), 0.03/0.06/0.09 s, capped at 0.1 s.
10. **Phase order** (shippable pieces, measured): A strike assist + `tools/mash.mjs` (the measurement, before/after) -> B `weapons.js` + `effBlow` + selection +
    network + one weapon mesh pipeline + all stats -> C remaining meshes -> D kicks -> E effects -> F bots -> G move list -> H docs. Controller and network tests
    ship in the phase that changes the behaviour.
11. **Noose minimum range** 1.0 m (fighters touch at 0.8 m, so a 0.6 m dead zone could never matter; no hit closer than that); the spear has none. Guard break per hit on the mace (0.20) and axe (0.30) applies only to a foe
    that is guarding (as `breakGuard` does today), not as a stun.
12. **Hit-stop** only on finishers, and on ordinary blows only for the heavy weapons (gada, parashu): a mash of light blows at 8 hits a second would otherwise freeze the models a quarter of the time. (Found while wiring it, not in the Sol review.)

## 10. What was built (2026-11-16) and how it was checked
Commits (local, nothing pushed): baseline `016b1ba`; lotus seeking + late-join sync; strike assist; `weapons.js` + `effBlow`; weapons phase 1 (wiring, selection, network, models);
kicks; effects, bots, move list; review fixes; Qwen helpers. Run `git log --oneline` for the list.

- **Strike assist (the measured mash problem).** `tools/mash.mjs fire`, before: every Strike press from 2.4 m and beyond was a ranged bolt (0 blows, 11 bolts at 2.4 / 3.0 / 3.6 / 4.5 m).
  After: 17 to 19 blows and a finisher from 1.4 m to 3.6 m at 8 Hz, bolts again at 4.5 m. `tools/test-mash.mjs` (108 checks, six devas, 4 and 8 Hz). People only: bots keep the tuned ranges.
- **Weapons.** 11 weapons in 6 kits (`weapons.js`), 9 code-built bodies (`weapons-mesh.js`; the vajra and danda are the baked relics), chosen on the deva screen (cards with a speed / power / reach strip,
  remembered per deva), changed with B in the warm-up, validated by the server against the deva's kit, shown to everyone (`join`, `pick`, `joined`, `welcome`, bot snapshots).
  Damage, push, reach, arc, guard break and finisher riders come from `effBlow(el, weapon, k)` on the attacker's and the victim's client (the caster's own record; the cast carries no weapon).
  Two real browsers (`tools/e2e-multiplayer.mjs`) check that each sees the other's weapon and mesh, that a pick relays, that a foreign weapon is refused, and that the victim's client takes the
  khanda's 7 damage from the attacker's blow.
- **Kicks.** X / mouse back / pad Share. Front Kick, Sweep, Roundhouse, Axe Kick, Side Kick; strings K, LK, LLK, LLLK, KK; free of focus; never scaled by the weapon; a whiff is a whiff.
  `tools/test-kicks.mjs` (29): the matcher, every string in play, no focus cost, whiff, step-in. The air `K` is the old Dive Kick and costs the strike's 4 focus (the one exception).
- **Feel.** Swing trail from the weapon tip, hit sparks by weight, weapon sound families with a different pitch per blow, shake by weight, hit-stop on finishers and for heavy weapons (`feel.js`, `tools/test-feel.mjs`).
- **Bots** read the weapon's reach; armed bots end strings with kicks (13 kicks in 6 free-for-alls in `tools/test-weapon-play.mjs`); bots get a random weapon of their deva in the game and none in the sim.
- **Balance** (`tools/balance-weapons.mjs --seeds=8..10`, Hard bots, mirror duels, three realms): after one retune (bow melee 0.80/0.80 and arrows x1.3 at cooldown x1.12; chakra 0.84, arc 120) every
  weapon sits between 33% and 63% (lowest: Indra's bow 33%, highest: Vayu's chakra 63%; the unarmed baseline between 42% and 67%). Bots do not play archers well, so the bow numbers say little about people.
- **Bot levels untouched.** `tools/test-bots.mjs` (unarmed sim) gives the stand-in person Easy 75.0%, Normal 45.8%, Hard 28.5%, Master 4.2%: the same numbers as before this round.

### Round 8b: the follow-up pass
- **Shapes.** The first weapon bodies were too thin and read dark (full-metal materials have nothing to reflect without an environment map). Now: half-metal bright steel, gold and iron, thicker shafts and heads (spear leaf, trident prongs, khanda and shamsher blades, mace head, bearded axe with a back spike, chakra rim, bow limbs), and the Pasha rebuilt as a rope coiled on the handle running out to a knotted noose loop. `node tools/shot.mjs gallery` renders every body alone from three views; `hold` and `weapons` show them in the game.
- **Carry.** From the over-the-shoulder camera a weapon pointing forward is hidden behind the body. The idle carry now leans out to the right and mostly up, so the head of every weapon shows beside the shoulder.
- **Trails.** The swing trail takes its width and length from each weapon's `trail` record (the heavy axe leaves a broad short smear, the noose a long thin one).
- **Arrows.** A bow-wielder's Strike at range now draws an arrow (a bright shaft, a head glow in the deva's colour, a short streak; Indra's are rainbow-coloured). The shot is the deva's bolt with the bow's numbers; `bw` marks it for the drawing only.
- **Finisher flourishes.** On a finishing blow (`isFinisher`) the weapon leaves its own mark where the foe is hit: the discus a full ring, mace and axe a ground crack with dust and rubble, spear and trident a lance of light through the foe, the noose a rope snare, sword and sabre a cross cut, the bow a bash crack. It is the eye's part only: the numbers (stun, down, root, circle) were already the weapon's.
- **Owner check.** `validCast` now refuses any spell cast that is not relayed from the client that owns its caster (or from the host, for a bot): `tools/test-spells.mjs` stamps its relayed casts with the caster's id (what the real relay does) and has a new check that a forged cast is ignored and the owner's is accepted (362 checks).
- **Pad.** Share stays Kick; the scoreboard is now on the Home (PS / Xbox) button.
- **Server.** One address may hold 24 connections (`MAX_CONN_PER_IP`; behind a proxy set `TRUST_PROXY=1`), so a public server cannot be filled from one machine (`tools/test-server.mjs`).
- **Hosting.** `deploy/` holds a Caddy + Docker stack, `deploy-oracle.sh` (Oracle Always Free), `share-now.sh` (free Cloudflare tunnel); the steps are in `docs/HOSTING.md`.

### Not done, or done only in part
- The weapons' own **Signature enders** have the flourish above but not their own *pose* (the arm and body still do the deva's Signature act); the numbers are the weapon's.
- **Direction variants** of Strike (a forward or backward press giving another blow) are not built; the kick tokens are the variants.
- Kailash: a hurt bot cannot reliably reach a lotus across the ring's gap (the 1.5 m walk map and the edge back-off); it is reported, not asserted, in `tools/test-bot-lotus.mjs`.
- Untested: a real gamepad (Share as Kick, Home as scoreboard), the mouse back button in a real browser, Firefox and Safari, a real Oracle account (the deploy scripts are syntax-checked and the Docker + Caddy stack was run and joined over wss locally), and the Cloudflare tunnel script (not run: starting a public tunnel needs the owner's go-ahead).

## 11. Round 8c: weapons that read as weapons (design, before building)

Parth's verdict after playing: the weapons are still bad, "getting from skin", there is no weapon combat, and the shapes are not great. Frames of the build before this round
(`LOOK_TAG=before node tools/shot.mjs look <dir>`, chase camera and a close orbiting camera, idle and the first swing) show:

**What is wrong (looked at, every weapon):**
1. *Colour.* The scene is graded orange and the deva's skin and cloth are saturated; steel built as `0xeef2f8` at metalness .5 renders dark purple-brown there, and the wood is dark, so the
   weapon is the same dark orange-brown as the body and reads as part of it. A weapon needs its own value range: bright cool steel, pale wood, bright gold, a small emissive floor so it is never darker than the skin, and the deva's colour only on edges and runes.
2. *Size and silhouette.* Bodies are about 1.0 to 1.8 m long but thin (blades 7 to 10 cm, shafts 3 cm), so at chase distance they are a stick. Heads, blades, the axe and the mace head must be 1.4 to 1.7x larger in the cross-section.
3. *Hand.* In idle the weapon points mostly up beside the head or hides behind the thigh; the khanda is not visible at all from the chase camera.
4. *Combat.* A blow only plays the deva's fist act (jab, cross, upper...) with the weapon dangling at its carry direction: no arc, no windup, the weapon never leads the motion.

**Design.**
- *Swing acts.* New procedural acts `w_slashR, w_slashL, w_rise, w_smash, w_side, w_thrust, w_thrust2, w_spin, w_whip, w_whip2, w_bash, w_flurry, w_draw` in `fighter.js`, built like the staff blows
  (`staffBlow`): keyframed right-hand path, a keyframed weapon direction `P.g` (so the mesh visibly sweeps: the blade leads, the arm follows), spine twist, a step in, left hand joins on long weapons (`P.two`). Contact is the act's `H`; the controller's windup/recover (and so every number from `effBlow` and `timeMul`) are unchanged.
- *Which swing.* `weapons.js` gets a pure `swingOf(type, k)`: weapon type x blow index -> act name (null for kicks, air blows and the baked relics' own staff acts). The controller (`player.js blow(k)`) puts that act into `f.act`, so it travels in the state like any act and remote clients animate it from the act name alone. Each weapon type gives each string step a different swing: sword/sabre alternate forehand and backhand and finish overhead; spear and trident thrust and finish with a lunge; mace and axe chop side-to-side and finish overhead; discus slashes and spins; the noose whips overhand then sidearm; the bow bashes, and the ranged Strike plays `w_draw` (draw to the cheek and loose).
- *Trail and impact.* The trail already follows `wMesh.tip`; it is redone as a short ribbon of the blade's actual edge, wide in proportion to the blade, and brightest at the contact frame. Hit sparks stay by weight; the finisher flourishes of 8b stay.
- *Bodies.* Rebuilt larger with distinct silhouettes (khanda with a broad leaf blade and basket guard; shamsher curved; shakti with a leaf head and tassel; trishul with a wide trident; gada with a ribbed spiked head; parashu a broad bearded crescent; chakra a bladed ring with a hand grip; dhanush a recurve with the string; pasha a coiled rope and loop) on pale steel, warm wood, bright gold.
- *Colour.* Materials get an emissive floor so they never go darker than the deva; the deva's glow colour is limited to the edge strip and runes.
- *Idle.* A guard carry per type that the chase camera can see (the head clear of the shoulder and the body).

**Verification.** Contact sheets (`look`) before and after for every weapon, Read as images; `tools/test-anim.mjs` and a new `tools/test-swings.mjs` (every act exists, the pose reaches its target at `H`, the weapon direction at `H` points at the foe's side, no NaN, every (type, k) maps to a defined act); the suites, the bot suite and the e2e (the act name travels over the network).

### 11.1 What was built (round 8c) and what still looks weak

**Looked at first** (`LOOK_TAG=before node tools/shot.mjs look <dir>` and `combo`; frames Read as images). A finding worth keeping: the first look at the "before" build showed that every earlier weapon capture had the fighter *facing away* from the foe
(the shot scenarios turned the camera round, and the camera drives the facing), so the Strike was a ranged bolt, not a blow: the swings had never been seen. `look`/`combo` now keep the fighter facing the foe, freeze the live clock (`ff.freeze`, so frames are exact) and use an orbit camera (`ff.camFree`).

**Per weapon, before:** khanda thin pale blade against the halo, hilt at the hip; shakti and trishul a thin stick; gada a small spiked head above the head; parashu head out of frame; chakra invisible on the back; bow a thin curve at the hip; pasha a coil with a loop floating off the hand; vajra and danda the baked props, tiny and dark. In every swing the same fist/cast pose played and the weapon only dangled.

**Done**
- *Colour.* The orange grade and saturated skin made dark-metal weapons read as part of the body. Steel, wood, gold, iron and rope are now light, low-metalness materials with an emissive floor; only the `glow` strip takes the deva's colour.
- *Size and shape.* The weapon is drawn 1.3x (`WSCALE`); khanda and shamsher blades are about 1.4x broader, the bow limbs, chakra rim and noose rope chunkier; the vajra (gold ribbed grip, four curved prongs each end, glow spike) and the danda (iron shaft, gold bands, skull head with horns, crimson ring) are now code-built bodies too. Idle carry leans out and up so the head shows from the chase camera.
- *Swings.* 11 procedural acts (`w_slashR, w_slashL, w_rise, w_smash, w_side, w_thrust, w_thrust2, w_spin, w_whip, w_flurry`, and `w_draw` for the bow's ranged Strike) steer the held weapon along `P.g` through an arc (the blade leads, the arm follows, the torso twists, the body steps in; the left hand joins on spear, trident, mace and axe). `weapons.js swingOf(el, weapon, k)` picks one per weapon type and blow: sword and sabre alternate forehand and backhand and finish overhead or rising, spear and trident thrust and lunge, mace and axe chop side-to-side and finish overhead, the discus slashes and spins, the noose whips, the bow bashes. The four-blow chain swings at least three different ways for every weapon (`tools/test-swings.mjs`). Kicks, the air blows, the Ram and Yama's own staff acts are unchanged, and **the Signature keeps the deva's own choreography** (Sol's review: its effects and contact times are keyed to it).
- *Timing untouched.* The act only changes what is drawn: `blow(k)` still returns the windup, recovery, reach from `effBlow`/`timeMul`; the pose's anticipation is squeezed into that windup as for every act.
- *Network.* The swing is an act name in the synced fighter state (like the fist acts); the receiver only accepts names that are own keys of `ACTS`. `tools/e2e-multiplayer.mjs` checks that a second real page sees the first swing `w_slashR`.
- *Bots.* A bot's string logic read the table acts (`jabR`, `upper`, `launcher`...); armed bots now read the blow index the controller keeps (`f.blowK`, `f.blowN`) so their palm, rise and launcher follow-ups still fire.
- *Trails and impact.* The trail follows the real weapon tip with the weapon's own width and length; the flourishes on finishers of 8b stay; hit sparks scale with the weapon's weight.

**Reviews.** Design: Sol (GPT-6.1) before building (act-sync, IK reach, two-hand grips, emissive caveats, "verify with motion not sheets" folded into the tests and frame strips). Result: Sol after (Signature precedence fixed; bot act literals audited and fixed; its two dev-hook notes are accepted as dev-only). Qwen wrote nothing in this round: nothing was a tiny pure helper.

**Verified by looking** (frame strips Read): khanda four-blow string (slash, backhand, spin, finisher), gada string, shakti string, bow bash string and the ranged draw-and-loose; the chase-camera idle of all 18 weapon/deva pairs; the orbit idle and first swing of all 18.
**Still weak, honestly:** shamsher, trishul, parashu, chakra, pasha, vajra and danda swings were only seen in three frames each (contact sheets), not as full strips; the spear and trident thrusts are foreshortened when the camera is behind the fighter; the vajra is small at the hip in idle; the Pasha's loop beside the head in idle reads oddly; the Flurry and finisher VFX cover the weapon for a few frames; no real gamepad, no Firefox or Safari.
