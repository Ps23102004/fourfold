# FOURFOLD — round 3 (design + contract, 2026-11-14)

The user played the build with the new moves and said (condensed): "it's really good ... make sure they don't tilt
as much ... their actions are really great but their powers are not high quality, it just doesn't look good, like
fire; it should have texture and light the environment ... I loved the design of the court; there should be 4-5
options for arena: Swarg Lok, Nark, Himalaya and others ... make the models more distinguished and looking great:
face, eyes, body with muscles ... add more characters with their powers: Yamraj, Indra (with Agni, Varun, Bhumi and
others), each with distinct powers and good-looking textures and clothing as described in the Hindu books ... make
the powers more creative and high definition."

Names in `code` are exact. docs/MOVES.md and docs/CONTRACT.md still hold; this file adds to them.

## 1. Tilt
Fighters lean and pitch too much. Limits (animation only, no gameplay change): chest lean with the aim at most
0.2 rad; flight body pitch at most 0.35 rad from upright (Agni and Vayu may reach 0.5 only at full forward speed),
banking at most 0.15 rad; run / strafe lean at most 0.08 rad; hit-reaction and landing leans halved. Strike and
kick poses keep their reach (contact points must still measure right in tools/test-anim.mjs).

## 2. Powers must look high quality
What is wrong today: flat additive sheets, little internal detail, effects do not light the court or the fighters.
Target for every element (fire first):
- Texture: layered detail inside each effect (procedural noise / flipbook-style shader work or generated textures:
  licking flame tongues with dark cores and bright edges, embers, smoke that is lit by its fire; water with
  refraction-like highlights, foam and droplets; rock with real surface, cracks and dust; air with visible streaks,
  leaves and distortion). Nothing may look like a flat coloured card.
- Light: effects light the environment and the fighters. Real point lights where it counts (more of them on higher
  quality tiers, with sane falloff), plus cheap light pools (glow decals on the ground and walls under and around
  every fire, bolt and spark), light on fighters from nearby effects, long shots that carry a moving light.
- Air: heat shimmer / distortion behind fire and wind on the higher tiers; sparks and embers that drift and fade.
- Impact: every hit, launch and landing has anticipation, a hard flash frame, debris and a lingering trace (scorch,
  frost, crack, dust).
- Discipline that must stay: nothing whites out the screen (premultiplied half-opaque flames, modest multipliers,
  the fade when an effect is closer than about 5 m to the camera), no per-frame allocation, pools not exceeded,
  the low tier costs no more than today.

## 3. Two new devas (six in all)
`ELEMENTS` becomes `['fire','water','earth','wind','storm','shade']`. Everything keyed by element grows two entries
(kits, looks, regalia, effects colours, HUD, bots, server validation, tests). `BEATS` adds `storm: 'water'`,
`shade: 'storm'`. Colours: storm `#ffd84a` (lightning gold, violet-white core), shade `#7a3cff` (deep violet with
crimson and bone-white accents).

### Indra — Storm (`storm`): king of the devas, wielder of the vajra, rider of the white elephant Airavata
Look (from the texts and the iconography): golden-fair skin, regal and broad, a tall jewelled kirita crown, gold and
white silk with royal blue, the vajra (double-ended thunderbolt) in his right hand, a rainbow (Indradhanush) motif,
"thousand eyes" as a pattern of eye-shaped marks on his arms and chest (subtle, dignified), clouds and lightning.
Fast, bursty, chains between foes, stuns.

| Slot | Name | What it does | cd / cost |
|---|---|---|---|
| `primary` | Spark Bolts | Lightning darts: speed 60, damage 6 (third: 8 and it jumps to one more foe within 6 m for 4). Melee chain with the vajra as a mace. | 0.3 / 4 |
| `heavy` | Vajra Throw | Hold to charge and hurl the vajra: 12 / 18 / 26; charged it stuns 0.6 s and arcs to one more foe for half. | 0.9 / 16, 28 |
| `shape` | Storm Cloud | A cloud at the aim point (radius 4, 6 m up, 7 s): every second a bolt strikes one foe under it for 7; rain under it soaks (wet +1 per 2 s). | 7 / 25 |
| `move` | Lightning Step | Blink up to 12 m along the aim, instantly; a spark burst at both ends (5 damage, radius 2). | 4.5 / 18 |
| `special` | Thunderclap | A shock ring around him (radius 6): 12 damage, stun 0.5. | 9 / 30 |
| `ult` | Airavata's Charge | A spectral white elephant wreathed in lightning charges a 30 m lane, 5 m wide: 40 damage, push 16. | meter |
| `t1` | Chain Lightning | A bolt to the foe under the crosshair (range 24) that jumps to up to two more within 8 m: 14, 10, 7. | 8 / 24 |
| `t2` | Rainbow Bow | Three prismatic arrows in a tight spread that arc slightly and pierce one foe each: 9 each, push 4. | 7 / 22 |
| `t3` | Thunder Drop | Vanish and come down on the aim point (up to 16 m) with a lightning strike: 24 within 4 m, stun 0.4. Self-move `{type:'dive'}`-like (reuse the dive path). | 11 / 30 |
| `t4` | Storm Mantle | 6 s: anyone who strikes him in melee is shocked (5 damage, stun 0.2), his own melee blows chain 4 damage to one more foe, +10% run speed. Status `st.mantle`. | 16 / 28 |
| `fly` | Cloud Ride | Rides a small storm cloud: speed 9, climb 7, drain 8 / 4. | |
| `grab` | Thunder Grip | 14 damage, stun 0.6, thrown at 16 + 6 up. | |
Rule: lightning damage to a soaked or chilled target is x1.25 (the "conducts" reaction; x1.4 before the balance pass; shows a spark burst).

### Yama — Shade (`shade`): Dharmaraja, lord of death and justice
Look: dark green-black skin, stern and heavy-built, red garments, a tall iron-and-gold crown, the danda (staff of
judgment) in his right hand and the pasha (noose) at his belt, a buffalo motif (horned shoulder guards), garlands;
his light is a cold violet with crimson. Portrayed as the just judge (Dharmaraja), not as a demon. Slow, heavy,
controlling; marks, binds and drains.

| Slot | Name | What it does | cd / cost |
|---|---|---|---|
| `primary` | Danda Strikes | Heavy bolts of force from the staff: speed 34, damage 10 (third 14). Melee chain with the staff, reach 2.6. | 0.4 / 6 |
| `heavy` | Kaladanda | Hold to charge and hurl the staff of judgment: 14 / 22 / 32; charged it MARKS the target (takes +20% damage for 5 s). | 1.0 / 16, 28 |
| `shape` | Gate of Naraka | A dark stone gate rises at the aim point (a solid wall 6 x 3.5 m, 110 health, 9 s); foes within 3 m of it are slowed by grasping shadows. | 7 / 25 |
| `move` | Shadow Walk | Sink into his own shadow and travel 10 m in 0.45 s, untouchable, passing through fighters (not walls). | 4.5 / 18 |
| `special` | Pasha | Throw the noose in a line (16 m): the first foe hit takes 10, is bound in place 1.2 s (`st.root`) and dragged 6 m toward him. | 9 / 28 |
| `ult` | Final Judgment | A great wheel of dharma appears at the aim point (radius 7); after 1 s every foe inside takes 25 plus a quarter of the health they are missing, and is marked. | meter |
| `t1` | Soul Drain | A channel for up to 1.5 s on the foe in a 30 degree cone (12 m): 5 damage every 0.25 s, half of it heals him. | 10 / 26 |
| `t2` | Karma Mirror | 4 s: 40% of the damage he takes is also dealt to whoever dealt it. Status `st.mirror`. | 16 / 26 |
| `t3` | Buffalo Charge | Rides his spectral buffalo forward 1.2 s at 18 m/s, steerable: 16 damage, push 12 to anyone hit. Self-move like Rock Slide. | 10 / 26 |
| `t4` | Death's Shroud | A dome of darkness around him (radius 5, 6 s, stays where cast): foes inside cannot see far (blind) and take 4 per second; he heals 3 per second inside. | 18 / 32 |
| `fly` | Shade Drift | Drifts as a shadow: speed 8, climb 6, drain 9 / 5. | |
| `grab` | Grip of Judgment | 14 damage, marked 5 s, he heals 8, thrown at 15 + 5 up. | |
New statuses: `mark` (victim takes +20%), `root` (cannot move, can still act), `mantle`, `mirror` (snapshot indices
13..16 in that order). New acts (max 12 characters): `blink staffL staffR staffSpin noose bow drain ride`.
Props in the hand: Indra's vajra, Yama's danda (regalia builds them and attaches them to `hand_r`; strike and
throw animations must look right holding them).

### The first four devas also get closer to the texts (looks only, kits unchanged)
Agni: red-gold skin, flame hair, seven tongues of flame motif, ram-horn curls on the shoulder guards. Varuna:
sea-blue, makara (sea creature) motifs, a conch and the pasha at his belt, pearls. Vayu: pale, a deer / antelope
motif, a white banner or streamer, light feathers. Bhumi Devi: earth-green and gold, lotus in the crown and on the
belt, vines, a dignified sari-style drape over the armour.

## 4. Arenas (five to choose from)
Registry: `public/js/arenas.js` (`ARENAS`, `arenaById`). Each arena is its own module `public/js/arena-<id>.js`
exporting `createArena(scene, renderer)` with EXACTLY the contract of arena.js (docs/CONTRACT.md "arena.js"): the
one shared `colliders` array of boxes, 8 `spawns`, `bounds`, `killY`, `water`, `braziers`, `breakables`,
`bannerSpots` (8), `groundAt`, `update(dt, time)`, `sun`, `hemi`, `follow(x, z)`, `resetBreakables`, `inWater`,
`group`, plus two optional new lists the controller will honour:
- `lava`: `[{x0,x1,z0,z1,y}]` standing in it burns (6 damage per second and the burn status);
- `ice`: `[{x0,x1,z0,z1,y}]` slippery ground (less grip: acceleration and braking x0.35).
Viewer: `/arena-demo.html#arena=<id>` (keys 1-8 spawn views, O overview, C colliders, `window.demo.view(n)`,
`window.demo.step(s)`). Each arena must be as rich as the mandir (the user "loved the design of the court"), have
its own layout (cover, two heights, open edges or hazards, room for four fighters and for flight), read clearly
from the over-the-shoulder camera, and cost about the same (the mandir: about 55 draw calls and 350k triangles in
the colour pass). Fighters must stand out against it.

| id | Place | Mood and features |
|---|---|---|
| `mandir` | Mountain Mandir (exists) | dusk temple court above the clouds |
| `swarga` | Swarga Lok, Indra's heaven | bright golden morning above towering clouds; white marble and gold; Amaravati's domes; the Kalpavriksha wish tree with jewelled fruit; a rainbow bridge; lotus pools; apsara pavilions; a statue of Airavata; floating islands; open edges |
| `naraka` | Naraka, Yama's realm | black basalt hall under a red ember sky; rivers and falls of lava (`lava`); the Vaitarani river; iron pillars and chains; Yama's throne and the scales of judgment; watch fires; broken bridges over fire; grim but dignified (no gore) |
| `kailash` | Mount Kailash, the high Himalaya | blue dawn, snow and blowing spindrift; a frozen lake (`ice`); a small stone shrine with a trident and a bell; prayer flags; deodar trees; cairns; ice walls and a cave mouth; cliff edges into cloud |
| `samudra` | Kshira Sagara, the ocean of milk | moonlit shore temple on pale glowing water; shallow tidal flats (`water`) that the tide covers and uncovers; Mount Mandara and the serpent Vasuki as a far silhouette; shell and coral forms; lighthouse-like lamp towers |

Choosing: the host picks the arena in the host panel (H). The server keeps `room.arena` and serves it at
`GET /room` (JSON `{arena}`); `main.js` reads it before it loads the arena module. When the host changes the arena
the server tells every client (`arena` event) and each client reloads into it and rejoins by itself with the same
name, deva, colour and emblem (kept in sessionStorage). Late joiners get the room's arena the same way. Dev
override: `#arena=<id>` in the URL.

## 5. Models
A second pass on faces, eyes and bodies for all six: more geometry where it matters (subdivide the head and torso
if needed, keeping skin weights), real depth at the eyes and lips, distinct face shapes and ages, muscle definition
that reads at fighting distance (sculpt + painted or generated detail normals), better hair and beard shapes than
the stock helmet-like meshes.

## 6. Who owns what
See the brief of each builder. One owner per file; needs from another module go through this document's names.


## Balance pass (2026-11-14, after the build)

`public/js/elements.js` is the source of truth; where a number above differs, the file wins. Changed from the kits above after bot duels (`node tools/balance.mjs 20 2` and `20 1`):

- Indra down: conduct x1.4 -> x1.25; Chain Lightning 14/10/7, cd 8, reach 24 -> 11/8/5, cd 10, reach 20; Thunderclap 12 and stun 0.5, cd 9 -> 10 and stun 0.3, cd 11; Storm Mantle shock 5, stun 0.2, chain 4, cd 16 -> shock 3, stun 0.1, chain 3, cd 18; Lightning Step cd 4.5, cost 18 -> cd 6, cost 20; Thunder Grip 14 and stun 0.6 -> 13 and stun 0.4; melee x0.95, finisher stun 0.3 -> 0.2.
- Yama up: Danda Strikes speed 34, cd 0.4, cost 6 -> speed 44, cd 0.36, cost 5; Pasha root 1.2 -> 1.5 s; Final Judgment 25 -> 28; Soul Drain 5 -> 6 per tick; Karma Mirror share 0.4 for 4 s, cd 16 -> share 0.5 for 5 s, cd 14.
- Result (win rate over all pairings, skill 2 / skill 1): fire 48 / 36, water 35 / 64, earth 57 / 47, wind 49 / 48, storm 59 / 62 (was 73 / 69), shade 52 / 43 (was 41 / 30).
- AI seats take a random free deva (was: the first free one in order, so Indra and Yama never appeared with one player).
