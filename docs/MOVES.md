# FOURFOLD — expanded move sets (design + contract, 2026-11-13)

The user's request: many more moves, different for each deva; fire and wind FLY; water and earth BUILD things you
can run on and block with; ice melts when fire hits it; real hand-to-hand martial arts mixed with powers; grab an
enemy and throw him; a health meter over every fighter; 1 to 4 players with AI filling the empty seats or not.

This file is the agreement between the builders. Names in `code` are exact. Numbers are starting values.

## 1. What every fighter can do (controls)

| Action | Keyboard / mouse | Gamepad | Input field |
|---|---|---|---|
| Strike (ranged string; a 4-hit martial chain when a foe is in reach) | LMB or J | R2 | `primary` |
| Heavy (hold to charge; a tap in reach = power palm) | RMB or K | L2 | `heavy` |
| Shape (build) | Q | L1 | `shape` |
| Move skill | E | R1 | `move` |
| Special | F | Square | `special` |
| Ultimate | R | Triangle | `ult` |
| **Technique 1-4** (new) | 1 2 3 4 | D-pad up, right, down, left | `t1` `t2` `t3` `t4` |
| **Grab / throw** (new) | G | L3 | `grab` |
| Jump, double jump; **hold in the air to fly** (new) | Space | Cross | `jump` |
| Dash (2 charges, brief invulnerability); in flight: air-dash and stop flying | Shift | Circle | `dash` |
| Guard (raised at the last moment it reflects); in flight: descend | C or Ctrl | R3 | `guard` |
| Emote | T | Touchpad (button 17) | `emote` |
| Move list | M (also in the pause menu and the lobby) | | (HUD only) |
| **Mantle** (new, automatic): jump at a ledge whose top is within reach and keep pushing toward it | | | |

`SLOTS` becomes `['primary','heavy','shape','move','special','ult','t1','t2','t3','t4']` (elements.js, used by
spells.js, player.js, hud.js, bot.js). The input struct gains `t1 t2 t3 t4 grab` (booleans).

## 2. Hand-to-hand

A strike with a foe in reach (2.2 m, in front) is a melee blow instead of a shot, as now, but the string in reach is
four blows, and there are three situational blows. `spells.melee(f, o)` takes `o.n` = move index `k`:

| k | Move | act | When | Damage | Push (kb / ky) | Notes |
|---|---|---|---|---|---|---|
| 0 | Jab | `jabL` | 1st in reach | 8 | 3 / 1 | |
| 1 | Cross | `jabR` | 2nd | 9 | 4 / 1 | |
| 2 | Spin kick | `mkick` | 3rd | 11 | 7 / 2 | arc 100 degrees |
| 3 | Rising finisher | `upper` | 4th | 13 | 4 / 11 | launches; element rider (below) |
| 4 | Dive kick | `airkick` | strike while airborne with a foe within 3 m below/in front | 12 | 6 / -10 | spikes the foe down; attacker bounces up 5 |
| 5 | Lunge | `lunge` | strike within 0.35 s after a dash | 12 | 10 / 2 | attacker lunges up to 4 m; reach 2.6 |
| 6 | Power palm | `ppalm` | heavy tapped (not charged) with a foe in reach | 15 | 14 / 3 | costs the heavy's cost; element burst |

Element riders on every blow: Fire burn 1 s (finisher 2 s); Water wet +1 (finisher +2); Earth damage x1.1,
finisher stun 0.4; Wind push x1.3, finisher ky 15. With Blaze Aura melee x1.5; with Stone Skin x1.15.
The table lives in elements.js as `MELEE` (array by k) plus `MELEE_EL[el]`.

## 3. Grab and throw (all devas)

Fighting triangle: a strike beats a grab (being hit for 8+ breaks the hold), a grab beats a guard (guard does not
stop it), a dodge or Stone Skin beats a grab.

1. `grab` pressed: act `grab` (0.18 s reach), then `spells.grab(f, o)`: reach 2.4 m, 60 degree arc.
2. The victim's own client decides: accepted unless invulnerable, already held, dead, or under Stone Skin
   (`st.armor > 0`). Accepted: victim `st.held = 1.1` (seconds left, a safety timeout), act `held`, all actions
   cancelled; the victim's client keeps the victim's body at the holder's front (0.9 m ahead, 0.35 m up) every frame.
3. The holder gets the acknowledgement: `st.hold = 0.9`, act `hold`, walks at 45% speed, cannot cast.
4. Throw: `grab` or `primary` again, or the 0.9 s run out: act `hurl` (Earth: `gslam`), `spells.throwHeld(f, o)`
   toward the aim. The victim's client applies it: `st.held = 0`, act `thrown`, damage and velocity from the table,
   knock-down 0.7 s on landing.
5. The hold breaks (victim freed, no damage) if the holder takes a blow of 8+, is frozen, dies, or 1.1 s pass.

| Deva | Throw (`grab` entry in the kit) | Effect |
|---|---|---|
| Agni | Burning Hurl | 12 damage, velocity 18 along the aim + 6 up, burn 3 s; a burst at release hurts other foes within 3 m for 8 |
| Varuna | Frozen Slam | 12 damage, 16 + 5 up, wet +3 (chilled); a chilled victim is frozen 1.5 s instead |
| Bhumi | Earth Slam (`gslam`) | slammed down at the holder's feet: 20 damage, knock-down 1.0 s, a quake ring hurts other foes within 3 m for 6 |
| Vayu | Sky Toss | 14 damage, 20 along the aim + 14 up (the ring-out tool) |

## 4. Flight (hold Jump in the air)

Hold `jump` for 0.2 s while airborne (after the double jump, or while falling) to start flying: `st.fly = 1`, act
`fly` (moving) / `hover` (still). While flying: W moves along the LOOK direction (look up and push forward to
climb, look down to dive), strafing works, `jump` held climbs straight up, `guard` descends, shots and heavies can
be thrown, ground-only abilities cannot. Flight ends on landing, on `dash` (air-dash out), when focus is empty,
when hit for 8+, frozen or grabbed. Ceiling: 12 m above the ground below (Bhumi 6 m). No focus regeneration in
flight. Kit entry `fly`:

| Deva | `fly.name` | speed | climb | focus per s (moving / hover) | Feel |
|---|---|---|---|---|---|
| Agni | Jet Flight | 12 | 9 | 11 / 6 | fast, loud: fire jets from hands and feet |
| Varuna | Waterspout | 7 | 8 | 10 / 5 | rides a column of water that reaches down to the ground |
| Bhumi | Stone Disc | 6.5 | 4 | 8 / 4 | stands on a floating slab, low and slow |
| Vayu | Soar | 10 | 8 | 6 / 3 | the best flier; keeps height for free-ish |

## 5. The four techniques of each deva (`t1`..`t4`)

### Agni — Fire: flies on fire, burns everything
| Slot | Name | What it does | cd / cost |
|---|---|---|---|
| `t1` | **Fire Tornado** | A burning vortex travels 16 m forward over 3.2 s (radius 2.4, 7 m tall): pulls foes in, lifts them, 8 damage per second and burn. Zone `firetornado` that moves. anim `spin` | 10 / 30 |
| `t2` | **Flame Pillars** | Five fire geysers erupt in a line ahead, first at 3 m, 2.2 m apart, 0.14 s apart (each telegraphed 0.3 s): 14 damage, launch 9, burn 2. Telegraph `what:'pillar'`. anim `raise` | 8 / 26 |
| `t3` | **Phoenix Dive** | Leap in an arc to the aim point (up to 18 m) and crash down: 26 damage within 4.5 m, push 11, burn 2, burning ground 3 s (radius 3). Self-move `{type:'dive'}`; the blast is cast on landing. acts `leap` then `dive` | 11 / 30 |
| `t4` | **Blaze Aura** | 6 s: fists burn (melee x1.5 and burn), foes within 2.6 m take 5 per second, +15% run speed. A water hit ends it. Status `st.blaze`; zone `blaze` attached to the owner. anim `buff` | 16 / 28 |

### Varuna — Water: builds ice, controls, heals
| Slot | Name | What it does | cd / cost |
|---|---|---|---|
| `t1` | **Frost Stair** | An ice staircase rises from just in front of you toward the aim: 8 steps, each 2 m wide, 1 m deep, 0.4 m higher than the last (3.2 m at the top), 40 health each, 10 s. Anyone can run up it. Fire melts a step into a wet slick. Pieces kind `ice`. anim `raise` | 9 / 24 |
| `t2` | **Ice Spikes** | A row of spikes erupts forward: six bursts over 12 m, 0.12 s apart: 12 damage, wet +2 (two hits chill). Every second burst leaves an ice spike (1 x 1.8 x 1 m, 30 health, 5 s) as cover. Telegraph `what:'spike'`. anim `sweep` | 8 / 26 |
| `t3` | **Riptide** | A water whip lashes a 40 degree cone 12 m long: 10 damage, wet +1, and PULLS foes toward you (push -15). Shot kind `whip`. anim `whip` | 9 / 22 |
| `t4` | **Healing Rain** | Rain over a 5 m circle at the aim point (range 20) for 6 s: you and allies heal 6 per second, burn goes out; foes inside get wet +1 per second. Zone `rain`. anim `channel` | 20 / 35 |

### Bhumi Devi — Earth: builds rock, endures, crushes
| Slot | Name | What it does | cd / cost |
|---|---|---|---|
| `t1` | **Stone Stair** | A stone staircase, same shape as the Frost Stair: 8 steps to 3.2 m, 90 health each, 14 s. Pieces kind `stone`. anim `raise` | 9 / 24 |
| `t2` | **Fissure** | The ground splits along 14 m: six eruptions 0.12 s apart: 13 damage, launch 10, stun 0.3. The 2nd and 5th leave a rock stub (1.2 x 1.4 x 1.2 m, 60 health, 8 s). Telegraph `what:'fissure'`. anim `slam` | 9 / 26 |
| `t3` | **Rock Barrage** | Three boulders rise beside her and fly at the aim point 0.18 s apart (each 16 damage, push 8, splash 2 m for 6, triple damage to constructs). Shots kind `boulder` with a short hover (`wait`). anim `throw` | 10 / 28 |
| `t4` | **Stone Skin** | 6 s: takes a third less damage, cannot be staggered, pushes on her are x0.3, grabs fail, melee x1.15, runs 15% slower. Status `st.armor`. anim `buff` | 20 / 30 |

### Vayu — Wind: flies on air, shoves, juggles
| Slot | Name | What it does | cd / cost |
|---|---|---|---|
| `t1` | **Vacuum** | An implosion at the aim point (range 22, radius 6) after 0.35 s: 8 damage and everyone is pulled to its centre (speed 14). Telegraph `what:'vacuum'`. anim `palm` | 10 / 24 |
| `t2` | **Blade Fan** | Five air slashes in a 40 degree fan: 9 damage each, push 5. Shots kind `slash`. anim `fan` | 6 / 20 |
| `t3` | **Whirlwind Kick** | Spin forward 7 m in 0.5 s: shots that touch him are reflected, foes on the path take 14, push 12, lift 6. Self-move `{type:'spin'}` with `st.veil` for its length; zone `whirl` attached. act `whirl` | 9 / 24 |
| `t4` | **Zephyr Veil** | 4 s: shots that hit him are turned back, +20% run speed, one more air jump. Status `st.veil`. anim `buff` | 14 / 26 |

Every kit entry also gets `desc`: one plain sentence for the move list (existing slots too).

## 6. Building, climbing, melting
- Stairs: steps are ordinary construct pieces (solid boxes), rise one after another, and the body's step-up
  (0.42 m) walks them. Directions snap to 8 ways like walls. Up to 8 pieces per cast.
- Mantle: airborne, moving into a wall, the wall's top between 0.3 and 1.5 m above the feet, head room above it:
  the fighter climbs onto it (act `mantle`, 0.45 s, no control, invulnerable no). So: jump + double jump + mantle
  gets you on top of your own Ice Wall or Stone wall; pillars and stairs give high ground too.
- Fire on ice (walls, stairs, spikes): melts into a wet slick (already true for walls; must hold for the new
  pieces). Boulders smash constructs (already true). Healing Rain and any water hit put out Blaze Aura and burn.

## 7. New state that travels in the snapshot
`f.status` gains: `fly` (0/1), `armor`, `blaze`, `veil`, `held`, `hold` (seconds left; remote copies only need
non-zero). New acts (names are at most 12 characters): `mkick upper airkick lunge ppalm grab hold hurl gslam held
thrown fly hover mantle dive whirl buff fan whip`.
Model API gains `footPos(side, out)` (0 left, 1 right) beside `handPos`; `f.footPos` exists on every record.
`f.heal(amount)` on local fighters (Healing Rain).

## 8. Events the effects need (spells.events / vfx)
Zones (`zone.kind`): `firetornado` (moving, existing look), `rain`, `blaze` (attached), `whirl` (attached),
telegraphs with `what` = `pillar | spike | fissure | vacuum` (the burst is drawn when the telegraph ends).
Shots: `whip` (expanding cone, water); the rest reuse existing kinds.
Events (`type`): existing `cast`, `hit`, `break`, `react` stay; new `grab` (catch: at the victim), `throw`
(at release, `what` = element), `slam` (Earth Slam / dive landing, at the ground), `heal` (a heal tick on a fighter),
`mantle`. Statuses on fighters drawn by vfx from `f.status`: `fly` (per element), `armor`, `blaze`, `veil`, `held`.
Melee: the striking hand or foot leaves an element-coloured trail during `jabL jabR mkick upper airkick lunge ppalm`.

## 9. AI seats and health meters
- Host panel: Mode (Auto, Duel, Free-for-all, Teams, Trial); AI fighters: None, 1, 2, 3, or "Fill to 4"; AI skill.
  Humans + AI never exceed 4; if a human joins, an AI leaves.
- Every fighter has a nameplate over the head: name, health bar in the team/element colour, small status pips,
  hidden for yourself. The roster (top-left) stays.

## 10. Module contract for the new mechanics (exact names)

**elements.js** (owner: spells builder). `SLOTS` as in section 1. Each kit `EL[el]` gains `t1 t2 t3 t4` (same
fields the controller already reads: `name, desc, cd, cost, windup, recover, anim, range?, self?` plus whatever
spells.js needs), `fly: {name, desc, speed, climb, drain, hoverDrain, ceiling}`, `grab: {name, desc, dmg, speed, up,
status, splash?, splashDmg?, down?, slam?}`. Top level: `MELEE` (array by k: `{name, act, dmg, kb, ky, reach, arc}`),
`MELEE_EL[el]` (`{dmg, kb, finisher: {status?, ky?}, status?}`). Existing exports keep working.

**spells.js** (owner: spells builder). Wire types stay `cast, hit, cx, refl, clash, sync` (main.js routes exactly
these): new messages are told apart by their fields, so the routing does not change.
- `cast(f, slot, o)` accepts `t1..t4`. Fire `t3` (Phoenix Dive) is cast by the controller at the moment of landing,
  with the fighter's own position as the target.
- `melee(f, o)`: `o.n` is the move index k = 0..6 (section 2); `o.reach` optional.
- `grab(f, o) -> id`: `o.dx, o.dz`. On the client that simulates a foe in reach it calls
  `victim.onGrab(holderId) -> boolean`; when true it sends the acknowledgement; on every client the acknowledgement
  calls `holder.onHeld(victimId)` where the holder is local, and emits a `grab` event at the victim.
- `throwHeld(f, o) -> id`: `o.v` = victim id, `o.dx, o.dy, o.dz` = aim. On the victim's client:
  `victim.onThrown(vx, vy, vz, dmg, info)` with `info = {by, el, status, down}`; splash and slam effects per the kit;
  emits `throw` (and `slam` for Earth).
- `release(f, victimId)`: the hold broke. On the victim's client: `victim.onFreed()`.
- Healing Rain: each tick, for every LOCAL fighter inside that is the owner or an ally: `f.heal(amount)`; emits `heal`.
- Damage still goes through `f.hurt(dmg, kx, ky, kz, info)`; armour, veil and the rest are the controller's business.
- Everything new must be validated on receipt like the existing casts (ids, numbers, ranges, element), and must not
  let one client hurt, move or hold another client's fighter except through that fighter's own callbacks.

**player.js / input.js / main.js glue** (owner: controller builder). The fighter record gains `onGrab, onHeld,
onThrown, onFreed, heal, footPos`, statuses `fly armor blaze veil held hold`, cooldowns `t1..t4`. The victim's own
controller keeps a held body at the holder's front; the holder's controller decides when to throw or release.
Snapshot: `s.s` (status array) gains indices 7..12 = `fly, armor, blaze, veil, held, hold`. The state object given
to `model.update(dt, s)` gains `vy` and `st` (the status object).

**fighter.js animation** (owner: animation builder): every act in section 7 has a clip or a procedural pose;
`model.footPos(side, out)`.

**vfx.js** (owner: effects builder): section 8.

**hud.js / index.html / nameplates.js** (owner: HUD builder): four technique slots (keys 1-4), grab and flight
hints, the move list (M), host panel AI seats, nameplates.

**bot.js, tools/sim.mjs, tools/test-bots.mjs, tools/balance.mjs** (owner: bot builder): bots use the techniques,
the melee chain, grab and (fire, wind) flight; the simulator knows the new input fields.

## 11. Balance pass (2026-11-14)
Bot duels showed Earth winning 70-80% and Wind 26%: Earth's melee rider, Stone Skin and Wind's weak melee were the
cause. Numbers above are the retuned ones (Earth melee x1.1, Stone Skin a third less damage and cd 20, Wind melee x1,
Blade Fan 9, Sky Toss 14, Air Slashes 6/9). Hard-skill bot duels now sit between 40% and 57% per element.

## 12. Round 8 (2026-11-16): weapons and kicks
Weapons, kicks, strike assist and the new strings are specified in `docs/ROUND8-WEAPONS.md`. In this file's terms: `SLOTS` is unchanged; the input struct gains
`kick` (X, the mouse's back button, the pad's Share); `MELEE` gains k 16 to 20 (Front Kick, Sweep, Roundhouse, Axe Kick, Side Kick), `COMBOS` gains the K strings
(`K`, `LK`, `LLK`, `LLLK`, `KK`); acts `kfront ksweep kaxe kside` (the Roundhouse reuses `mkick`). Fighter records gain `weapon` (an id of the deva's kit or null),
carried by `join`, `pick`, `joined`, `welcome` and the bots' snapshots; a blow's damage, push, reach and riders come from `weapons.js effBlow(el, weapon, k)`, read from the
caster's own record on every client (a cast carries no weapon id). `begin('primary', 2, k)` with `k >= 16` costs no focus.

## 13. Weapon swings (round 8c)

An armed blow plays the weapon's swing instead of the deva's fist pose (`weapons.js swingOf`, poses `w_*` in `fighter.js`); the table below is the blow index k (MELEE) by weapon type. Kicks, the air blows (4, 13, 14), the Ram (15), the Signature (9, the deva's own choreography) and Yama's danda keep their acts. Timing, reach and damage are the weapon's numbers (section 12), not the swing's.

| Type | Jab 0 | Cross 1 | Spin 2 | Finisher 3 | Lunge 5 | Smash 10 | D.Smash 11 | Flurry 12 |
|---|---|---|---|---|---|---|---|---|
| sword | w_slashR | w_slashL | w_spin | w_smash | w_thrust | w_slashR | w_smash | w_flurry |
| sabre | w_slashR | w_slashL | w_spin | w_rise | w_thrust | w_slashR | w_slashL | w_flurry |
| spear | w_thrust | w_thrust | w_spin | w_thrust2 | w_thrust2 | w_thrust | w_smash | w_flurry |
| trident | w_thrust | w_slashL | w_spin | w_thrust2 | w_thrust2 | w_slashR | w_smash | w_flurry |
| mace | w_side | w_slashL | w_smash | w_smash | w_smash | w_side | w_smash | w_flurry |
| axe | w_slashR | w_slashL | w_side | w_smash | w_smash | w_slashR | w_smash | w_flurry |
| discus | w_slashR | w_slashL | w_spin | w_spin | w_thrust | w_slashR | w_spin | w_flurry |
| bow | w_slashR | w_slashL | w_spin | w_smash | w_thrust | w_slashR | w_smash | w_flurry |
| noose | w_whip | w_slashR | w_spin | w_whip | w_whip | w_whip | w_whip | w_flurry |

The bow's ranged Strike plays `w_draw` (draw to the cheek and loose). Also 6 Power Palm, 7 Breaker and 8 Launcher map to `w_side`/`w_slashL`/`w_rise` as `weapons.js` says.
