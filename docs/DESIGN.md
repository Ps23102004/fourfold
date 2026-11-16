# FOURFOLD — design

CSCI 310 final project: multi-player Web3D game (Three.js + Socket.IO). Due Tuesday 2026-11-17.
An original elemental arena fighter. Genre references the user likes: skill-shot elemental PvP arena
games (third-person, martial-arts casting, raised cover, big readable effects). Everything here —
name, kits, arena, look, code — is our own.

## Update 2026-11-13 (user decisions)
- The four fighters are the devas of the elements, in the **Warrior** design the user chose from concept sheets (`docs/concepts/*-B-warrior.png`): **Agni** (fire), **Varuna** (water), **Vayu** (wind), **Bhumi Devi** (earth). Respectful, dignified portrayals: war crown (mukut), halo, element shoulder guards, chest harness with a jewel, bracers, war belt, battle dhoti, tilak.
- The arena is the **Mountain mandir at dusk** (`docs/concepts/arena-A-mountain-mandir.png`): an Indian stone temple court above the clouds (shikhara towers, kund with lotuses, diyas, marigolds, torana, banyan, bells). Wherever this document says monastery, pagoda, prayer flags or lanterns, read mandir, torana, saffron flags and diyas.
- Fighter models and animation: CC0 packs by Quaternius (see `public/assets/CREDITS.txt`); crown, armour and jewelry are built in code (`fighter.js`).

## Pitch
Four schools of elemental martial arts meet at a mountain-top monastery at dusk. One to four
players each pick an element (Fire, Water, Earth, Wind) and fight in the Court of Four: aimed
shots, charged heavies, things you BUILD out of your element (walls, pillars, updrafts, fire
lines), fast movement skills, and reactions when two elements meet (steam, mud, firestorm...).
Every shot goes where the crosshair points. Big moves have a wind-up you can read and dodge.

## Fighter
Human martial artist, about 1.8 m tall, third-person over-the-shoulder camera. The body always
faces where the crosshair looks (strafe movement). Health 100. Focus 100 (pays for abilities,
regenerates 14/s, 26/s after 1.5 s without casting). Ultimate meter 0..100: +1 per damage dealt,
+0.5 per damage taken.

## Controls
| Action | Keyboard / mouse | Gamepad |
|---|---|---|
| Move / look | WASD / mouse | left stick / right stick |
| Jump (again in the air: element double jump) | Space | Cross |
| Dash (2 charges, brief invulnerability) | Shift | Circle |
| Strike: 3-hit string, each hit throws a small shot; a melee blow when an enemy is in reach | Left mouse | R2 |
| Heavy: hold to charge (3 sizes), release to throw | Right mouse | L2 |
| Shape: build with your element where you aim | Q | L1 |
| Move skill | E | R1 |
| Special | F | Square |
| Ultimate (meter full) | R | Triangle |
| Guard (hold; raised at the last moment it deflects) | C or Ctrl | R3 |
| Emote | T | D-pad |

## The four kits
Numbers are starting values (damage out of 100 health). `pow` is shot size 1..3.

### Fire — fast, relentless, burns
- **Strike — Ember Jabs.** Shots: speed 36, damage 5, burn 1.2 s. Third hit of the string: damage 7. Fastest string (0.3 s per hit).
- **Heavy — Flare Lance.** pow 2: 15 damage. pow 3: 24 and it bursts (radius 3, 12 splash). Speed 44, straight.
- **Shape — Fire Line.** A 7 m line of flame, 3 m tall, 5 s, across your aim point. Crossing it: 6 damage + burn. Blocks sight. Not solid.
- **Move — Jet Step.** Rocket 12 m where you look (up too), 0.35 s. Leaves a short fire trail (burn zone 1.5 s).
- **Special — Cinder Ring.** A ring expands from you to 6 m: 10 damage, burn, knock-back 9. Jump over it.
- **Ultimate — Sunfall.** Leap, then a fire meteor lands on your aim point 0.9 s later (telegraph ring): 45 damage in 6 m, burning ground 4 s.

### Water — control: soak, chill, freeze, shove
- **Strike — Tide Darts.** Speed 42, damage 8, adds 1 Wet. 3 Wet = Chilled (45% slow, 3 s).
- **Heavy — Tidal Orb.** pow 2: 20 damage + push 8. pow 3: 28 and Freeze 1.7 s (encased; 15 damage, any fire, or a team-mate's hit breaks it). Speed 40, straight.
- **Shape — Ice Wall.** Solid wall 6 m x 3.5 m, 60 health, 8 s. Fire melts it into a wet slick.
- **Move — Wave Ride.** Surf forward 1 s at 20 m/s; steerable; leaves a slick (enemies slide, 30% slow, 3 s).
- **Special — Geyser.** Erupts under your aim point after 0.45 s (telegraph): 22 damage, launches upward 13, soaks (2 Wet).
- **Ultimate — Deluge.** A 12 m wide wave rolls 26 m forward: 35 damage, pushes 14, puts out every fire it touches, soaks.

### Earth — slow, heavy, builds
- **Strike — Stone Shards.** Speed 33, damage 11, small knock-back. Slow string (0.36 s per hit).
- **Heavy — Boulder.** Arcs under gravity. pow 2: 22. pow 3: 34 + knock-down 0.8 s. Smashes constructs (triple damage to them).
- **Shape — Stone Raise.** Aim at the ground near your own feet (within 1.6 m): a pillar lifts you 5 m (high ground). Under an enemy: launches them (10 damage, up 12). Anywhere else: a solid wall 6 m x 3.5 m, 120 health, 12 s. Pieces rise one after another.
- **Move — Rock Slide.** Ride a rolling slab 1.1 s at 16 m/s: ramming a foe does 12 damage + knock-back 10.
- **Special — Quake Stomp.** A shockwave in a 60 degree cone, 10 m: 12 damage + stagger 0.4 s to anyone on the ground. Jump it.
- **Ultimate — Colossus Fist.** A giant stone fist erupts at your aim point after 0.8 s (telegraph): 50 damage, launch 15; leaves a big rock (cover, 150 health, 15 s).

### Wind — speed, shove, ring-outs
- **Strike — Air Slashes.** Speed 46, damage 5, small push. Hard to see.
- **Heavy — Gale Burst.** pow 2: 12 damage, push 14. pow 3: 18 damage, push 22 (ring-out tool). Wide shot (radius 0.9/1.3), speed 34.
- **Shape — Updraft.** A column of rising air (radius 2.2, 9 m tall, 7 s). Anyone inside is lifted (allies ride it, foes get juggled). Bends pow-1 shots that cross it upward.
- **Move — Tailwind.** Dash 13 m in the move direction, also in the air; 2 charges (4 s each).
- **Special — Cyclone.** A tornado travels 14 m forward over 3 s: pulls in, spins and lifts foes (6 damage/s). Swallows elements thrown into it (see reactions).
- **Ultimate — Tempest.** A huge vortex at your aim point for 4 s pulls everyone toward its centre, then bursts: 30 damage, knock-back 24.

## When elements meet
**Shot against shot.** Each shot has `pow` 1..3. The cycle Water > Fire > Wind > Earth > Water gives the
favoured element +1. Higher wins and flies on, weakened by the loser's pow. Equal: both dissolve and
leave a reaction where they met.

**Reactions** (shot+shot ties, a shot into a zone/construct, a zone over a zone). They are terrain you can use, alone or with a team-mate:

| Meeting | Result |
|---|---|
| Fire + Water | **Steam cloud**: blocks sight, radius 4, 4 s; puts out burn |
| Fire + Wind | **Firestorm**: the fire grows: a wind shot crossing fire becomes a fire shot (+50% damage, burn); a fire shot into a Cyclone/Updraft makes a **fire tornado** (burn to all inside) |
| Fire + Earth | **Molten**: a boulder crossing fire turns molten (+burn, +6 damage) |
| Water + Earth | **Mud**: slow zone (45%), radius 3.5, 6 s |
| Water + Wind | **Sleet**: water into Updraft/Cyclone becomes a hail burst: chill to all within 5 m |
| Wind + Earth | **Dust storm**: blocks sight, 3 damage/s, radius 4, 4 s |
| Fire on Ice Wall | wall melts fast, leaves a wet slick |
| Water on Fire Line | the line goes out, steam |
| Boulder on any wall | wall shatters (rock/ice chunks) |

Team play: free a frozen friend with fire or a hit, ride a friend's Updraft, feed a friend's Cyclone,
build a wall for a friend to shoot from.

## Arena — the Court of Four
Not a blank box. A mountain-top monastery courtyard at dusk above a sea of cloud:
- Octagonal stone court about 46 m across, a shallow reflecting pool with stepping stones in the centre.
- Four shrines at the compass points: Fire (great brazier, lanterns), Water (fountain and a fall into the pool), Earth (standing stones, boulders), Wind (tall prayer flags, chimes).
- Height: two raised terraces (2.5 m) with stairs, a pagoda gate, a bell tower, a rope bridge to a small side platform.
- Cover: pillars, low walls, stone lanterns, clay jars and crates that break.
- Ring-out: two sides are open cliff with broken parapets. Falling into the clouds is a knock-out.
- Alive: flags and banners in the wind (each player's uploaded emblem hangs on a banner), petals and leaves drifting, lantern light flickering, water rippling, birds, slow clouds.
- Pool: standing in water gives Water fighters +50% focus regeneration; braziers: a Fire shot that passes through a brazier's flame gains +1 pow.

## Modes — the rules change with the player count
| Players | Mode |
|---|---|
| 1 | **Trial of the Masters**: duel AI masters of each element in turn (they get harder). Bots can also fill empty seats in any mode. |
| 2 | **Duel**: best of 5 rounds |
| 3 | **Free-for-all**: 3 lives each, last one standing takes the round, first to 2 rounds |
| 4 | **Teams 2 v 2** (or free-for-all, host's choice): best of 5 rounds; friendly fire off; team reactions matter |

Before the host starts the match everyone is in **warm-up** in the arena: free practice, training dummies.

## Assignment requirements
| Requirement | Where |
|---|---|
| Real-time message library, server-side JS | Socket.IO relay, `server.js` |
| Docker | `Dockerfile`, `docker-compose.yml` |
| Interaction between players | fighting, team reactions, freeing a frozen friend, riding a friend's updraft |
| See other players' location and action | 20 Hz snapshots drive the same animated fighter on every client; casts are events |
| Uploaded custom texture | your emblem image: on your fighter's back banner and on your banner in the arena |
| Rules change with player count | the modes table above |

## Art direction
Stylised, painterly, saturated, readable at a glance. Golden-hour sky (orange to violet), warm lantern
and brazier light against cool blue shadow, light haze, a sea of cloud below. Smooth-shaded low-poly
forms with soft bevels (the fighters are stylised low-poly humans). Element effects are the brightest
things on screen: emissive, with bloom. Fire: orange-white core, red edge, sparks, heat shimmer.
Water: deep blue, white foam edge, droplets, glassy ice (pale cyan, internal cracks). Earth: warm grey
rock with ochre cracks, dust, chunky debris. Wind: pale mint-white crescents and spirals, leaves
caught in it. Each element has one signature colour used everywhere (HUD, shots, glow on hands):
fire #ff6a1c, water #2a9df4, earth #c9a15a, wind #b8f2d8.

## Code map
`docs/CONTRACT.md` has the module APIs and who owns which file.
