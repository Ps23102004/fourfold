# Controls (2026-11-16)

The pad follows the console standard for third-person action games. Before this round, Strike swung the weapon only when a foe stood
within about 2 m; at any other range it fired the deva's power bolt, so a person never felt they were fighting with the weapon. Now the
weapon has its own buttons and always swings, and shooting has its own button with an aim and aim assist.

| Action | Pad (PlayStation names) | Keyboard and mouse |
|---|---|---|
| Move · look | left stick · right stick | W A S D · mouse |
| Jump · hold in the air: fly | ✕ | Space |
| Dodge | ○ | Shift |
| Light weapon blow (always the weapon; mash for the string) | □ | left mouse · J |
| Heavy weapon blow · hold to charge it | △ | right mouse · K |
| Aim (camera over the shoulder, slower look, aim assist) | L2 | hold Z or the middle mouse |
| Shoot: the bow's arrows, everyone else's power bolts · hold to charge the heavy shot | R2 | Z held + left mouse (or J) |
| Use the chosen power (marked on the bar) | R1 | Q shape · E move · F special |
| Choose the next power (Shape, Move, Special) | tap L1 | (direct keys) |
| Ultimate | L1 + R1 | R |
| Techniques 1 to 4 | d-pad ↑ → ↓ ← | 1 2 3 4 |
| Wrath | L3 + R3 together | V |
| Grab · throw · finisher | L3 | G |
| Guard | R3 (held) | C |
| Kick | Share | X · mouse back button |
| Emote wheel | touchpad | T |
| Menu · scores | Options · PS | Esc · Tab |

## Rules (the code: `public/js/input.js`, `public/js/player.js`, `public/js/main.js`)
- `input.js` fills `inp.light`, `inp.strong`, `inp.fire`, `inp.aim`, `inp.pad` for people and sets `inp.primary` / `inp.heavy` false.
  Bots keep writing `primary` / `heavy` (a blow with a foe in reach, else the ranged string), so the tuned bot levels are unchanged.
- Light: `strikeTok(true)`. The same string tokens as Strike (chain, Flurry, Lunge after a dodge, Dive Kick, air strings), and the
  strike assist still steps in on a foe a step away; with nobody in reach the weapon swings at the air (in the air: Jab and Cross, no hang).
- Heavy tapped: `strongTap()`, an `H` token (Smash, Breaker, Launcher, Signature, Double Smash, the Ram after a dodge, the Meteor in the
  air) whatever the range. Held past the heavy's `t2` (0.25 s) on the ground: the act `w_wind` (the weapon raised), and on release the
  Double Smash with charge level 1 (x1.3) or, past `t3` (1 s), level 2 (x1.7 and a 0.4 s guard break). The level travels in the melee
  cast as `ch` (only legal on k 11, values 1 or 2; `spells.js` `validCast`).
- Fire pressed: the ranged string (`begin('primary', 2, SHOT)`), never a blow, also when it waits in the buffer (a bot's buffered Strike still re-decides blow or shot when it comes out, as before). Held past `t2`: the heavy's charge; let go it is always the
  charged shot.
- Melee aim assist (people): a blow that would hit a foe within 72 degrees of the facing goes at him.
- Shot aim assist (people, `player.js aim()` with the cast's speed): pulled onto the foe nearest the crosshair line (the nearest point of
  his body, feet to head) inside a cone: pad aiming 9 degrees, pad from the hip 5, mouse aiming 4, mouse from the hip 2. The pull leads
  him by his velocity over the flight time (at most 0.8 s). Walls block it; teammates are skipped.
- Camera assist (pad only, `main.js aimAssist`): L2 snaps onto the foe nearest the crosshair within 30 degrees (0.16 s), then a foe
  within 7 degrees slows the stick to 55% and is followed gently. The crosshair turns red on the held foe (`ctx.aimLock`).
- Weapons rest at his right side (`weapons.js` `carry`, fighter frame +x is his LEFT): a long shaft no longer crosses his face.

## Tests
- `tools/test-input.mjs`: every action through fake keyboard, mouse and DualSense events, for all six devas (210 rows), plus human-timed strings.
- `tools/test-controls.mjs`: charged blow damage (14 / 18 / 24) and its validation, the aim-assist cones (pad, mouse, hip, bots), weapon rest directions.
- `node tools/shot.mjs controls`: frames of the stance from the front, a light blow at the air, the wind-up and the landing, aiming and a shot,
  and a fake DualSense's L2 snapping onto a bot 15 degrees off.
