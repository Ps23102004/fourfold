# Round 4 — wrath, combos, finishers, a world that breaks, wider realms, six fighters

This is the design and the agreement between builders for round 4. Names in `code font` are exact.
Code maps of the state before this round (exact identifiers and line numbers) are in `.worker/maps/`:
`controller.md`, `simnet.md`, `arenas.md`, `visuals.md`, `bots-tools.md`. Read the ones for your area first.

## 0. What the user asked (his words)

> "The moves are really okay, but we can add some combos like smashing the button ... right now it is just the same thing. Add a rage bar, where you press L3 R3 as you do in God of War, and it gives you immense rage and immense power ... controlling the environment ... Agni Dev can get all the surrounding Agni moving by what he wants, like the diyas, lamps and flames; Varun Dev can get the water moving or make storms; Indra the lightning or clouds; Yama can get the dead out; Vayu tornadoes ... more aura.
> There should be things which can be destructed ... they shouldn't just disappear, they should have real physics. If I keep attacking it, it should have the signs of destruction, and then scramble in pieces and fall down ... and it should have an impact. Trees: Agni can flame it or destroy it.
> Expand the areas, the courts are really small right now ... we can add 6 players because we have 6 devas.
> The flames are not really good right now. Surrounding flames like lamps and buildings: a lot of fluctuating. When I rose above the temple the things were fluctuating, always getting different things. There was no option to select any other map.
> The bull of Yama was not that great looking: give it real structure. For Indra it should be Airavat.
> Cutscenes when he is about to kill someone ... they kill brutally, like snap the neck, or kill by their vajra: give them their original element, their original things.
> Emotes should not be thumbs up; something related to them, their aura, their own elements according to Hindu culture."

Tone: the devas keep their dignity and their iconography. Finishers are fierce in what happens (a noose, a vajra, fire) but show **no blood and no dismemberment**: a defeated deva falls as light, embers, water, dust or shadow. The host can switch finishers off.

## 1. Numbers that change everywhere: six fighters, bigger realms

- `MAXF = 6` fighters in the court (people + AI). Server seats 6 (`slot` 0..5). People have `num` 0..5. AI fighters have ids `bot0`..`bot4` and `num = 6 + i` (6..10). Every per-fighter bit mask uses `1 << (f.num & 15)`; every per-num array has 16 slots. Cast ids stay `f.num * 1e6 + counter`.
- AI seats: None, 1..5, "Fill to 4" (default), "Fill to 6". People + AI never exceed 6.
- Modes by fighter count when Mode is automatic: 1 Trial, 2 Duel, 3 Free-for-all, 4 Teams 2 v 2, 5 Free-for-all, 6 Teams 3 v 3. The host may pick Free-for-all for any count of 3 or more, and Teams for 4 or 6. Two teams only.
- Every arena has **12 spawns** on a ring (index order goes round the ring; even indices are used first, so six fighters start 60 degrees apart), `bannerSpots` stays 8. Person `num n` first spawns at `spawns[(n * 2) % 12]`, AI `i` at `spawns[(i * 2 + 1) % 12]`; Teams: team 0 takes indices 0..5, team 1 takes 6..11.
- Arenas grow to about **2.3 times the floor**: `bounds` about ±46 m (was ±30), playable floor at least 5,200 m². Budgets per arena: colliders under 800, triangles under 700,000, draw calls under 90 without the destructible props, point lights at most 8 owned by the arena.
- Act names may be up to **16 characters** (the snapshot cut `slice(0,12)` becomes 16).
- There is **no time scaling of the simulation**. Slow motion, hit-stop and cutscenes are camera, animation speed and screen effects only.

## 2. Combos (`COMBOS`, `combo.js`)

Tokens: `L` = Strike pressed, `H` = Heavy tapped (released before the charge threshold `t2`). A string continues while presses are at most 0.55 s apart. Strings only run when a foe is in melee reach at the first token (out of reach, Strike is still the ranged string and Heavy still charges).

| String | Where | Name | What it does |
|---|---|---|---|
| `L L L L` | ground | the chain (exists) | jab, cross, spin kick, rising finisher |
| `L H` | ground | **Breaker** | shoulder check: breaks a guard (guard drops, 0.5 s stagger), 10 |
| `L L H` | ground | **Launcher** | rising blow, launches (ky 13), 11. Jump during its recovery follows the foe up |
| `L L L H` | ground | **Signature** | the deva's own ender, table below |
| `H H` | ground | **Double Smash** | two heavy palms, the second knocks down, 10 + 14 |
| mash `L` after `L L L` | ground | **Flurry** | 3 or more presses within 0.5 s: rapid blows, 3 each, up to 8, each press extends it; then the rising finisher |
| `L L` | air | **Air Strikes** | two air blows, 7 each, keep both fighters aloft |
| `H` | air, foe in reach | **Meteor** | spike straight down (ky -16), 13, a ground shock where the foe lands (radius 3, 6) |
| Dash then `H` | ground | **Ram** | armoured shoulder charge 4 m, 12, knock-back 12 |

Signature enders (`EL[el].combo.sig`): Agni **Agneya Burst** (flame uppercut, a fire pillar under the foe, 16, burn 2); Varuna **Tidal Crash** (a wave through everyone in front, 14, wet 2 and chill 1); Bhumi **Mountain Fall** (a boulder brought down overhead, 18, stun 0.5); Vayu **Hundred Palms** (six fast palms then a cyclone that carries the foe up, 15); Indra **Vajra Verdict** (overhead vajra blow and a bolt from the sky, 16, stun 0.3, conducts); Yama **Sentence** (staff sweep and overhead, 16, mark 5).

Data (`elements.js`): `MELEE` gains entries 7..15: Breaker 7, Launcher 8, Signature 9, Smash 10 and 11, Flurry blow 12, Air Strike 13, Meteor 14, Ram 15 (fields as today plus `breakGuard`, `launch`, `spike`). `export const COMBOS = [{ id, seq: 'LLH', ctx: 'ground' | 'air', k, name, desc }]`. Per deva `EL[el].combo = { sig: { name, desc, act, dmg, kb, ky, radius, status } }`.

`public/js/combo.js` (pure, no imports; written by the local Qwen model from a spec, reviewed by the controller builder):
`createCombo(table, opts) -> { press(tok, t, air) -> { id, k, n } | null, mash(t) -> count, reset(), seq() }`. `press` appends a token (history is cleared when the gap exceeds `opts.gap = 0.55` or the context changes), and returns the entry whose `seq` equals the whole history for that `ctx`; if none, the history restarts from this token. `mash(t)` is the number of `L` presses in the last 0.5 s.

Combo counter: hits by one attacker on one victim at most 2 s apart count up. The cast carries `cn` (the count before this hit). The victim's client scales damage: hits 6..9 x0.8, 10 and later x0.6. After 10 hits in one combo the victim bursts free (0.4 s invulnerable, pushes the attacker back 3 m). The HUD shows the attacker "N HITS" and the total.

## 3. Wrath (the rage meter)

- Field `f.rage` 0..100 (snapshot `rg`), status `rage` = seconds left (snapshot `s[17]`), `f.rageT` not needed remotely.
- It fills: +0.6 per point of damage dealt, +0.9 per point taken, +2 per combo ender, +6 per knock-out. Knocked out: halved.
- Input: `inp.rage`: key **V**, gamepad **L3 + R3 together** (both down within 0.12 s; while the chord is held neither grab nor guard fires; L3 alone still grabs after the 0.12 s window, R3 alone still guards).
- **Awakening** (needs `f.rage >= 100`, not held, not stunned): act `awaken`, 0.9 s, invulnerable. Cast key `rage` (`EL[el].rage`): a shock ring (radius 7, 10 damage, knock-back 12), own burn, chill, root, mark and stun are cleared, then `status.rage = 12`. When it ends `f.rage = 0`.
- **While in wrath**: damage dealt x1.3 (the victim's client reads the attacker's `status.rage`), damage taken x0.7, hits under 15 do not stagger, focus refills twice as fast, run speed x1.1, the ultimate meter fills x1.5.
- **The realm answers** (`EL[el].wrath`, cast key `wrath`): every 1.5 s the caster's client casts one strike at each of the 2 nearest foes within 28 m. Receivers accept it only while the caster's `status.rage > 0` and at most once per 1.2 s per caster. The strike starts from the arena where it can:

| Deva | Wrath strike | Source in the arena |
|---|---|---|
| Agni | **Tongues of Agni**: a fire serpent leaps from a flame to the foe (homing, speed 30, 9, burn 2) | nearest of `arena.flames` within 40 m of the target (that flame dims for 2 s), else his own halo. All arena flames lean toward him and burn taller while he rages |
| Varuna | **Tide**: after 0.5 s a waterspout bursts under the foe (10, ky 9, wet 2). Rain falls over the whole realm (foes get wet 1 every 3 s) | drawn as a stream arcing from the nearest `arena.water` or `arena.ice` rect within 45 m; pools churn; else from the rain |
| Bhumi Devi | **Avalanche**: two rocks tear loose and are hurled (9 each, knock-back 6) | the nearest pile in `arena.destruct.rubble` within 25 m (its chunks lift and fly), else torn from the ground beside her |
| Vayu | **Twister**: a tornado (radius 2.2, 4 s) chases the foe at 7 m/s: pulls, 5 per second, at most 3 alive | throws loose debris into the air (`arena.destruct.impulse`) |
| Indra | **Sky Father**: the sky darkens; 0.45 s after a mark on the ground a bolt strikes from the cloud deck (11, stun 0.2, conducts) | the sky |
| Yama | **Host of the Dead**: a Yamaduta (a robed messenger of Yama made of shadow, carrying a noose) rises from the ground at the foe and seizes him (8, root 0.8, mark 3) | the ground; in Naraka they wade out of the river |

- Look: `model.setRage(k)` (0..1): the halo grows by half and brightens, eyes glow, body markings at full, hair and cloth lift, a second great mandala turns behind the deva, the deva's own sign crowns them (Agni a crown of flame, Varuna two water makaras circling, Bhumi orbiting stones and flowering vines, Vayu ribbons of wind and feathers, Indra crawling arcs and small clouds, Yama dark flame and crimson eyes).
- HUD: a "WRATH" bar under focus; at 100 it pulses and shows "V" or "L3+R3"; the screen edge glows in the element's colour while raging.

## 4. Finishers

- A fighter is **finishable** when `hp <= FIN_HP` (20), alive, not invulnerable, and the match setting `finishers` is on (default on; the host can switch it off in the H panel).
- The attacker presses Grab within 3 m, facing a finishable foe: instead of a grab the cast carries `fin: 1, v: victimId`. The victim's client decides (the same checks, distance at most 3.5 m) and answers `fack`. Then for `EL[el].finisher.dur` seconds: attacker `status.fin`, victim `status.finv` (snapshot `s[18]`, `s[19]`), both invulnerable to everyone else, inputs locked. The victim's client puts its body 1.25 m in front of the attacker, facing him, on the ground; all lifting, kneeling and falling is animation, not physics. At `finisher.hit` seconds the victim's client takes its remaining health as damage of kind `finisher` (knock-out credited to the attacker). The attacker gains 30 wrath and 25 ultimate.
- Acts: attacker `finA`, victim `finV`; the victim's pose follows the attacker's element (`s.fk` = index of the attacker's element in `ELEMENTS`, passed to `model.update`).
- Camera: on the attacker's and the victim's clients `cine.js` plays the finisher's shots (below) with letterbox bars; others keep playing. If the knock-out ends the match, every client watches.

| Deva | Finisher (`EL[el].finisher`) | Beats |
|---|---|---|
| Agni | **Agni Pariksha** (the trial by fire), 3.0 s | seizes the foe by the throat and lifts; a pillar of sacrificial flame takes the foe; he lets go; the foe kneels and falls as scattering embers |
| Varuna | **Varuna Pasha**, 3.2 s | a noose of water coils neck and limbs and lifts the foe into a sphere of water; it flash-freezes; he closes his fist; the shell of ice shatters and the foe drops |
| Bhumi Devi | **Bhu Samadhi** (taken by the earth), 3.0 s | the ground opens, stone hands draw the foe down to the chest; she brings her palms together; two slabs slam shut; dust |
| Vayu | **Prana Hara** (taker of breath), 3.0 s | he draws the breath out of the foe as a white stream; the foe clutches the throat and kneels; a cyclone lifts and drives the foe down |
| Indra | **Vajra Prahara**, 3.0 s | the butt of the vajra drops the foe to the knees; he raises the vajra, the sky fills it; he drives it down through the chest and the bolt runs out into the ground |
| Yama | **Yama Pasha** (the sentence), 3.4 s | the noose loops the neck; one sharp pull; he draws the shining soul out along the rope into his palm; the body sinks down |

## 5. Emotes (`EL[el].emotes`, four each)

Hold **T** (touchpad) to open the wheel, pick with a direction or 1..4; a tap plays the first. Acts: `em_pranam` (folded hands, a bow, the halo flares), `em_dhyana` (seated in the air, the mandala turns; loops until moved), `em_shankha` (blows a conch: a ring of sound in the element's colour), and the signature, act `em_sign`:
Agni **Yajna** (kneels, a havan fire kindles, an offering, seven tongues leap); Varuna **Makara** (his makara, made of water, circles and leaps); Bhumi **Vasundhara** (touches the earth: grass, flowers and a sapling rise); Vayu **Pavana** (lifts into a seated spin; his antelope, made of wind, runs a ring); Indra **Indradhanush** (raises the vajra: thunder, a rainbow overhead, Airavata trumpets behind him); Yama **Dharma Tula** (the scales of judgment appear, he weighs; the buffalo stands behind; the danda strikes the ground).
The winner of a match plays the signature. Emotes travel only as the act name.

## 6. Destructible scenery (`public/js/destruct.js`, `fracture.js`)

One manager per arena. The arena calls it while building; everything else goes through `ctx.arena.destruct` (alias `D`).

```js
createDestruct(scene, arena, { style }) -> D        // style: palette per realm { stone, stone2, wood, bark, leaf, metal, clay, snow? }
D.add(spec) -> prop
  // spec: { kind, x, y, z, yaw, s (scale), hp, mat, burns, topple, mesh?, cols? }
  // kind: 'pillar' | 'lamp' | 'statue' | 'tree' | 'shrine' | 'wall' | 'arch' | 'stall' | 'cart' | 'urn' | 'jar' | 'crate' | 'rock' | 'idol' | 'custom'
  // built-in kinds are drawn and instanced by D (own carved look, tinted by style); 'custom' takes mesh (an Object3D the arena built) and is broken up from its bounding box
  // D creates the collider boxes itself unless cols is given
prop: { id, kind, x, y, z, r, h, hp, maxHp, stage, burning, broken, cols, hit(dmg, info), reset() }   // a superset of the old breakable record
D.list                       // every prop; arena.breakables = D.list
D.hit(id, dmg, info) -> stage   // info: { x, y, z, dx, dy, dz, el, by }: apply damage here and now (visual and collider); called on every client from the host's decision
D.ignite(id, seconds)        // fire takes hold (props with burns)
D.impulse(x, y, z, r, power, up)   // push loose debris (blasts, twisters, a fighter running through)
D.rubble                     // settled piles [{ x, y, z, n }]
D.state() -> array, D.apply(array)   // late joiners
D.reset()                    // round start: everything whole again
D.update(dt, time, fighters) // debris physics, fire, falling trunks
D.onStage = null             // (prop, stage, info) => {} for dust, sparks, sound
D.stats() -> { props, bodies, calls, tris }
```

- **Stages**: 0 whole; 1 at 66% health: cracks spread over the surface, chips fly off, dust; 2 at 33%: real pieces missing (a pillar loses its capital and a bite of the shaft, a statue its head or an arm, a tree its branches, a wall its top course), larger debris falls; 3 at 0: collapse.
- **Collapse**: the prop is replaced by its fracture pieces (`fracture.js`), each a rigid body: position, rotation, linear and angular velocity, gravity 30, bounce and friction against the ground (`arena.groundAt`) and the arena's boxes, sleeping when slow. Pieces start with the push of the blow that broke the prop. Pieces stay for the round; over the body cap (600) the oldest sleeping ones sink away. Fighters and blasts shove loose pieces.
- **Topple** (`topple: true`: pillars, trees, lamp posts, tall statues): at stage 3 the upper part falls as one long body away from the blow, lands after about 0.9 s and only then breaks up. The host makes the landing strip a hit (`18` damage, knock-down) through spells.
- **Fire** (`burns: true`: trees, stalls, carts, crates): fire damage ignites. Flames climb for about 4 s, leaves char and fall as embers, a burning prop hurts within 2.5 m (a `burn` zone made by spells) and then stands as a charred skeleton (stage 2). Water douses it.
- Health: jar 15, crate 30 to 50, urn 40, lamp 60, stall or cart 80, tree 90, rock 100, wall section 110, pillar 130, shrine 150, statue or idol 160, arch 200.
- Damage sources (spells, host decides): every shot, blast, melee blow in reach, zone tick and ultimate. Multipliers: earth x2, fire against wood x2, storm x1.25. A destroyed prop's colliders are off until reset.
- Wire: the host's `clash` carries `bk: [id, dmg, ix, iy, iz, dx, dz, elIndex]`; every client calls `D.hit`. `sync` to a joiner carries `D.state()`. Round start resets props on **every** client (today only the host clears).
- `public/js/fracture.js` (pure; Qwen from a spec): `fractureBox(w, h, d, n, seed) -> [{ x, y, z, w, h, d }]` (about n jittered pieces that tile the box) and `fractureCyl(r, h, n, seed)` (rings of wedges, as boxes).

## 7. Arenas (five files) and their contract additions

Each realm keeps its landmarks and gets about 2.3 times the floor by adding districts around the old court, with height changes, long sight lines broken by cover, and edges to fall from.
New or changed fields on the arena object: `spawns` (12), `bounds` (bigger), `destruct` (the manager, and `breakables = destruct.list`), `flames: [{ x, y, z, r, kind, k }]` (every real fire: braziers, pyres, torches, lamp towers, and one entry per cluster of small diyas; at least 10; `k` is its strength 0..1.5 that wrath may change and the arena draws), `water`, `lava`, `ice` (always arrays), `update(dt, time)` also steps `destruct` and the flames.
Per arena at least **40 props** of at least 6 kinds, at least 8 that topple, at least 6 trees (the realm's own: ashoka and champa in the mandir, parijata in Swarga, burnt trees and bone-white trunks in Naraka, deodars on Kailash, palms on the shore), set where fights happen. Things that are destructible must not also exist in the merged static geometry.
Flames are drawn with `public/js/flames.js`; no arena keeps its own tiny flame shader.

`public/js/flames.js`: `createFlames(scene, { max }) -> F`; `F.add({ x, y, z, size, kind }) -> i` (`kind`: 'diya' | 'torch' | 'brazier' | 'pyre'), `F.set(i, k, leanX, leanZ)`, `F.sources` (the same records the arena exposes), `F.update(dt, time, camera)`. Instanced, one or two draw calls, layered flame with a core, tongues and embers, the shared detail noise; steady at any distance (a far flame becomes a calm glow of bounded brightness, never a flickering bright pixel).

## 8. Flames and the "fluctuating" picture

Seen from high above the temple the picture flickers. Suspects are listed in `.worker/maps/arenas.md` section 5 (tiny HDR diya flames with no distance fade, bead garlands casting shadows, coplanar faces, the mirror and heat passes switching, the shadow box edge, the automatic step-down). It is found by **measuring**: a still camera, time stepping, per-pixel change between frames, then hiding one thing at a time. Fixes go in `quality.js` and the arena files. The shadow box grows to 70 m on high and ultra and fades out at its edge.

## 9. Mounts (`public/js/mounts.js`)

`createMount(kind, opts) -> { group, seat(out), update(dt, { speed, yaw, t }), setGhost(a), dispose }`, `kind`: 'airavata' | 'buffalo'. Real articulated models built in code: body sections with proper silhouettes, a neck and head that move, two-joint legs with a walk and a gallop tied to speed, tail, ears. **Airavata**: white, four tusks, the trunk in eight sections that curls and lifts, large ears that fan, a gold-and-blue caparison, a jewelled headpiece, small howdah. **Yama's buffalo**: black hide, a heavy hump and neck, wide curved horns, a red-and-gold saddle cloth, a bell, ember-red eyes. Lit like the fighters, with a rim of the element's light; about 6,000 to 10,000 triangles each.
- Yama's Buffalo Charge uses the buffalo with Yama seated on it.
- **Indra rides Airavata**: Airavata's Charge becomes a ride like the buffalo: `ult.self = { type: 'ride', speed: 20, dur: 1.5, steer: 0.5 }`, zone kind `airavata` attached to Indra, radius 2.6, 40 damage, knock-back 16. The seat is higher (`mount.seat`), the `ride` act takes the seat height from `s.seat`.

## 10. HUD and lobby

Wrath bar, combo counter, the finisher prompt over a finishable foe ("G FINISH"), emote wheel, six rows everywhere, AI seat choices of section 1, `Teams 3 v 3`, a "Finishers" switch for the host. **The realm picker is visible**: the host sees the five realm cards in the lobby before joining and a line in warm-up ("H: realm, mode, AI fighters"); everyone sees the current realm. The move list gains Combos, Wrath, Finisher and Emotes. `hud.cine(on)` shows letterbox bars and hides the HUD; `hud.cutscene(url) -> Promise` plays a video clip full screen (skippable) and is used only if `public/assets/cine/index.json` lists a clip (`rage-<el>`, `win-<el>`); with no file the game is unchanged.

## 11. Camera (`public/js/cine.js`)

`createCine(ctx) -> { play(name, a, b), active, update(dt, cam) -> bool, stop() }`. A shot list per finisher and for the awakening: each shot `{ t0, t1, from, to, look, fov }` in the attacker's frame (side, up, back), eased. While active it owns the camera and calls `hud.cine(true)`. Awakening: a 0.9 s push-in from the front and a pull back. Combo enders: a small field-of-view kick and 80 ms of animation hit-stop (models only).

## 12. Who owns what

| Area | Files |
|---|---|
| Simulation | `elements.js`, `spells.js`, `tools/test-spells.mjs` |
| Controller | `player.js`, `input.js`, `combo.js` (Qwen), `tools/test-player.mjs`, `tools/test-combo.mjs` |
| Game glue | `main.js`, `net.js`, `server.js`, `match.js`, `cine.js`, `tools/test-match.mjs` |
| Fighters | `fighter.js`, `heroskin.js`, `char-demo.html`, `tools/test-anim.mjs` |
| Regalia | `regalia.js`, `cloth.js` |
| HUD | `hud.js`, `nameplates.js`, `index.html`, `hud-demo.html`, `tools/hud-check.mjs` |
| Destruction | `destruct.js`, `fracture.js` (Qwen), `destruct-demo.html`, `tools/test-destruct.mjs` |
| Fire | `flames.js`, then `vfx.js`, `lightning.js`, `vfx-demo.html`, `tools/test-vfx.mjs` |
| Mounts | `mounts.js`, `mount-demo.html`, `tools/test-mounts.mjs` |
| Picture stability | `quality.js`; `arena.js` until the arena builders start |
| Arenas | `arena.js`, `arena-swarga.js`, `arena-naraka.js`, `arena-kailash.js`, `arena-samudra.js`, their tests, `arena-demo.html` (mandir builder only) |
| Bots | `bot.js`, `tools/sim.mjs`, `tools/test-bots.mjs`, `tools/balance.mjs` (GPT 6.1 Sol, supervised) |

Cross-module rules: the victim's client decides every hit, grab and finisher on itself; the host decides props, clashes and the match; a cast is replayed identically on every client; cosmetic motion (debris, cloth, camera) is never synced and never read by the simulation, except `destruct.rubble` and colliders switched off, which change only on the host's word.
