# FOURFOLD

**A multiplayer 3D arena fighter for the browser, built around six Hindu devas.** Pick a god, pick a weapon, and fight up to five others (people and AI together) in five hand-built realms. No install for players: one link, any desktop Chrome.

![Yama in Naraka, Yama's hall of lava and basalt](docs/img/naraka.jpg)

| Mount Kailash | Mountain Mandir | Swarga Lok |
|---|---|---|
| ![Varuna on Mount Kailash](docs/img/kailash.jpg) | ![Mountain Mandir at dusk](docs/img/mandir.jpg) | ![Indra's heaven, Swarga Lok](docs/img/swarga.jpg) |

## Quick start

```bash
git clone https://github.com/Ps23102004/fourfold.git
cd fourfold
npm install
npm start
```

Open <http://localhost:3000> and press **Play**. Needs Node 18 or newer. Or with Docker: `docker compose up --build`.

## What is in it

- **Six devas, each with their own kit:** fire, water, earth, wind, storm and judgment, with 4 spells, a heavy and light attack, a grab, an ultimate and a wrath meter.
- **Five realms with living terrain:** lava that burns, ice that is slippery, a tide that rises and falls, destructible walls and pillars.
- **Online rooms up to 6 fighters,** humans and AI bots mixed, with in-browser voice chat. Share a link and everyone lands in the same room.
- **Match modes:** Last Standing, Team Battle, Deathmatch, Team Deathmatch and Solo Trial, with scoring, finishers and an MVP results screen.
- **Keyboard and mouse or gamepad.**
- **Built in code:** procedural VFX, cloth, lightning, flames and fracture; only the base character models are third party (CC0).

Three.js (WebGL) in the browser, Node + Express + Socket.IO on the server. Started as a CSCI 310 final project.

## The devas and realms

| Deva | Element | Style |
|---|---|---|
| **Agni** | Fire | fast, relentless, burns |
| **Varuna** | Water | control: soak, chill, freeze, shove |
| **Bhumi Devi** | Earth | slow, heavy, builds walls and pillars |
| **Vayu** | Wind | speed, shoves, ring-outs |
| **Indra** | Storm (lightning) | the vajra: fast, chains between foes, stuns |
| **Yama** | Shade (judgment) | the danda and the noose: marks, binds, drains |

| Arena | What it is |
|---|---|
| **Mountain Mandir** | a temple court above the clouds at dusk |
| **Swarga Lok** | Indra's heaven: white marble, the wish tree, Airavata's plinth |
| **Naraka** | Yama's hall: basalt islands, a lava channel (it burns) and the river Vaitarani |
| **Mount Kailash** | snow, prayer flags and a frozen pool (ice is slippery) |
| **Kshira Sagara** | the ocean of milk by moonlight, with a tide that rises and falls |

## Run it

### With Docker (what the assignment asks for)

```bash
docker compose up --build
```

Then open <http://localhost:3000>. Stop with Ctrl+C.

### With Node (18 or newer)

```bash
npm install
```

```bash
npm start
```

Then open <http://localhost:3000>. Another port: `PORT=3010 npm start`.

### Playing with a friend (no download for them)

Your friend needs only a **desktop browser** and the link: nothing to install, no account. Chrome (and Edge, which is the same engine) is what it was tested in; Firefox and Safari have not been tried. A keyboard and mouse, or a gamepad. Phones and tablets are not supported. The first load is about 35 MB (150 files), then the browser keeps it.

| Where is your friend? | What you do | What they do |
|---|---|---|
| Same Wi-Fi | Run the game (below). The lobby's *Invite* box shows your address. | Open `http://<your address>:3000`. For voice chat, open the `https://` address shown there (accept the browser's one-time warning). |
| Anywhere, tonight, free | `deploy/share-now.sh` (needs `brew install cloudflared` once). It prints a `https://....trycloudflare.com` link; keep your computer awake while you play. | Open that link. Voice works. |
| Anywhere, always on | Host it on a server: [docs/HOSTING.md](docs/HOSTING.md) has the Oracle Always Free steps (`deploy/deploy-oracle.sh <ip>`), and Fly.io. | Open your server's link. |

Everyone who opens the **same link** lands in the same room (add `?room=NAME` to make a private one). The first person in is the host and picks the arena and rules; everyone else just picks a deva and weapon and fights. A room holds up to 6 fighters, people and AI together.

### Playing with more than one person

The front screen is a quiet title menu over the live realm: **Play** (Match Setup, then your deva, name, robe colour and emblem), **Quick Play** (straight to your deva with the current setup), **Options** and **Controls**, all reachable with the keyboard (arrows, Enter, Esc) or a gamepad. **Match Setup** holds everything about the match and the room. The first fighter in is the host, and the host's choices apply to everyone:

- **Game type**: *Automatic* (by the number of fighters), *Last Standing* (everyone for themselves, 1 to 5 lives each, the last one standing wins the round, first to two rounds), *Team Battle* (two teams, 1v1 to 3v3, with lives), *Deathmatch* (endless respawns, first to 5 to 30 kills or the most points when 2 to 10 minutes run out), *Team Deathmatch* (the same with two teams: the team total counts) and *Solo Trial*. In the court the host can change all of it with **H** or the pause menu's **Match settings**.
- **Scoring**: a knock-out is 1 point, a finisher 2, falling with no one to credit costs 1. The top bar shows the score or the lives, the fighter list shows kills, **Tab** shows kills, deaths and points ranked, and a results screen with the winner and an MVP closes every match.
- **Health recovery** (each can be switched off): after 5 seconds without damage you regenerate 3 hp per second up to 65 hp, and four **health lotuses** per realm give +40 hp and grow back after 25 seconds.

- **Realm**: Mountain Mandir, Swarga Lok, Naraka, Mount Kailash or Kshira Sagara.
- **Fighters in the court** (2 to 6, people and AI together): the room size. People are let in up to it.
- **Empty seats**: *AI fills them* (the AI steps aside as friends join) or *Keep open* (no AI, wait for friends).
- **AI level**: Easy, Normal (the default), Hard or Master. Measured against a stand-in person in one-on-one duels (all devas, both sides), the person wins about 75% against Easy, 46% against Normal, 28% against Hard and 4% against Master; in a free-for-all, Easy and Normal bots no longer gang up on the person. Hard reads 60% of blows as they wind up; Master reads every blow, parries shots and avoids every area effect.
- **Invite**: the link to this room with a Copy button, the addresses on your network, **Create private room** and **Join with code**. A page at `/?room=CODE` plays in room CODE; with no code, a page on your computer or network is in the shared room `MAIN` (as before) and a page on a hosted server gets a private room of its own, so the invite link is simply its address.
- **Voice chat**: Off, Listen, Push to talk (hold **B**) or Open mic.

Anyone who enters later sees the host's choices read only (the pause menu also has **Copy invite link** and shows the room code). The host can still change everything in the warm-up (**H**), then start the match.

- Same computer: open <http://localhost:3000> in two browser windows.
- Same network: other players open `http://<your computer's IP address>:3000`.
- One to six players. Examples: 6 fighters with *AI fills them* and four friends in gives four people and two AI; the same room with *Keep open* gives a four-person match and two seats left for late friends. An AI gives up its seat when a person joins.
- Friends on the same Wi-Fi or network open `http://<your computer's address>:3000`; the lobby shows the exact address with a Copy button. Inside Docker the game cannot see your computer's address: set `PUBLIC_HOST` in `docker-compose.yml` (a commented line shows how) or just tell them the address yourself.

If the connection drops for a moment (Wi-Fi, a server restart), the page reconnects and puts you back in the court as the same fighter.

Use Chrome, Edge or Safari. Click the game once so it can capture the mouse.

### Voice chat

Choose it in the lobby or in the pause menu (Esc). The browser asks for the microphone the first time. Everyone's voice goes straight between the browsers, not through the server.

- On the computer running the game it works at `http://localhost:3000`.
- For friends on other computers, browsers only allow the microphone on https, so they open the **https** address the lobby shows (`https://<address>:3443`). The server makes a self-signed certificate for it, so they accept the browser's warning once. If the https address is missing there, the computer has no `openssl`; the game then works over http, with voice on the host's computer only.
- Voice works over the internet on a https link (the share-now tunnel, or a hosted server); it uses public STUN servers, and players behind strict NATs may need a TURN server (not set up).
- **B** talks when the mode is Push to talk. Players who are talking get a note mark in the list at the top left.

## How to play

1. Type a name, choose your deva, pick a colour, and (optional) upload an emblem image.
2. Everyone joins the **warm-up** in the arena and can practise freely.
3. The host (the first player in) picks the realm in the lobby, or presses **H** in the warm-up to choose the arena, the mode, the AI fighters and whether finishers are on, then starts the match. Changing the arena reloads the game for everyone and puts them back in automatically.
4. Every fighter has a health bar over the head; the list at the top left shows everyone.

### Controls

| Action | Keyboard / mouse | Gamepad (PS layout) |
|---|---|---|
| Move / look | WASD / mouse | left stick / right stick |
| Jump; again in the air: double jump; **hold in the air: fly** | Space | Cross |
| Dash (2 charges, brief invulnerability) | Shift | Circle |
| Strike: ranged string; a 4-blow martial chain when the enemy is in reach | Left mouse or J | R2 |
| Heavy: hold to charge (3 sizes); a tap in reach is the Smash | Right mouse or K | L2 |
| **Kick** (free of focus; chains with Strike, see Combos) | X or the mouse's back button | Share |
| **Change weapon** (warm-up only; the lobby picks it first) | B | |
| Shape: build with your element where you aim | Q | L1 |
| Move skill | E | R1 |
| Special | F | Square |
| Ultimate (when the meter is full; if not, a note says how full it is) | R | Triangle |
| **Techniques 1 to 4** | 1 2 3 4 | D-pad |
| **Grab, then throw** | G (again to throw) | L3 |
| Guard (raised at the last moment it reflects the shot) | C or Ctrl | R3 |
| **Wrath** (when the wrath bar is full) | V | L3 + R3 together |
| **Finisher** (a foe at 20 health or less, in reach) | G | L3 |
| Emote wheel: hold, pick with a direction or 1 to 4 | T | Touchpad |
| **Move list** (every move of your deva) | M | |
| Scoreboard / menu (graphics quality is in the menu) | Tab / Esc | Options (the menu) / the Home (PS, Xbox) button for the scoreboard; Share is Kick |
| Match settings (host only): arena, mode, AI fighters, AI skill | H | from the menu |

Jump at a ledge and keep pushing toward it to climb onto it (walls you built included).

In the warm-up (before the host starts the match) the ultimate and wrath meters refill by themselves so you can try every power; they are emptied when the match starts, so nobody begins a match with a full meter. The warm-up is everyone against everyone (the AI fighters are not one team against you). When a power is refused, a short note says why (not ready, cooling down, not enough focus, guarding). **Controller test** (pause menu, reachable with the pad: Options, D-pad, Cross) lights every button and says what it does for your deva; a controller only appears after one of its buttons is pressed.

**Graphics quality** (Options or the pause menu, or `#q=low|medium|high|ultra`): Low, Medium, High and Ultra. **Frame rate**: *Smooth (60)* (the default) draws every other tick of a 120 or 144 Hz screen (a steady 60 or 72 fps) instead of letting a frame of 9 to 17 ms swing between 120, 80 and 60 fps, and changes nothing on a 60 or 90 Hz screen; *Unlimited* runs at the screen's own rate. **Brightness**: -1 to +1 stops on top of the automatic exposure, saved in the browser. Brightness is set automatically per scene (one exposure, tone map and bloom for the whole picture): bright realms are brought down, a very dark scene (Naraka, the Samudra shore at night) is lifted by up to 0.6 stops, and whenever more than 3% of the picture would burn out (a fighter beside a lamp, a bright sea) the exposure comes down by up to 0.6 stops. Measured in Chrome on an M3 Pro at 1512x900 (Retina), six fighters fighting, interleaved with the version before (2026-11-15). On an otherwise idle machine at 60 Hz both versions hold 60 fps on High and Ultra; this one has 0 to 1 frames over 25 ms in 25 s where the old one had 2 to 10, and the first seconds of a match do 7 times less shader work in the background (34 programs and 2 warm-up steps instead of 247 and 120). With other heavy work running on the same Mac, High went from 39-45 fps with 210-232 frames over 25 ms to 46-57 fps with 15-122. What changed: the pool mirror is Ultra's alone and drawn every other frame, High's sun shadow map is 2048 (the 70 m reach is kept), the other tiers warm up only while a menu is open, the exposure meter reads back three times a second instead of ten, and far fighters' cloth (past 20 m) is not simulated. Low draws at 0.8 of the window's pixels and lights spells with 4 lights.

### Combos

Strike is **L**, a tap of Heavy is **H**, Kick is **K**. Strings run when a foe is in reach, or within about 1.6 m beyond it (*strike assist*: the first blow steps in, so mashing Strike from a few metres away makes a string instead of a row of bolts).

| String | Move |
|---|---|
| L L L L | the chain: jab, cross, spin kick, rising finisher |
| L H | Breaker: breaks a guard |
| L L H | Launcher: throws the foe up; jump to follow |
| L K | Sweep: a low kick that knocks down and slips under a guard |
| L L K | Roundhouse: throws the foe far |
| L L L K | Axe Kick: a finisher that stuns |
| K / K K | Front Kick / Side Kick |
| L L L H | the deva's signature ender (Agneya Burst, Tidal Crash, Mountain Fall, Hundred Palms, Vajra Verdict, Sentence) |
| H H | Double Smash |
| mash L after L L L | Flurry: every press adds a blow |
| L L in the air | Air Strikes |
| H in the air | Meteor: spikes the foe down |
| Dash, then H | Ram |

The counter shows the hits of a combo; long combos do less per hit and the victim bursts free after ten.

### Weapons

Every deva carries one of two or three Hindu weapons, chosen on the deva screen (remembered per deva; **B** swaps in the warm-up). The first is the signature. The deva's element rides every blow, so the same khanda burns in Agni's hand and shocks in Indra's. A weapon changes blow speed, reach, push and the finisher; none is better at raw damage per second (damage and blow time scale together).

| Deva | Weapons (first = signature) |
|---|---|
| Agni | Shakti (spear), Khanda (sword), Dhanush-baan (bow) |
| Varuna | Pasha (noose), Shamsher (curved sabre), Trishul (trident) |
| Bhumi Devi | Gada (mace), Parashu (axe), Trishul |
| Vayu | Chakra (discus), Dhanush-baan, Shamsher |
| Indra | Vajra, Indradhanush (the rainbow bow), Khanda |
| Yama | Danda, Kaladanda (the mace), Pasha |

Gada and Parashu are slow and break guards, Shamsher is the mash weapon (a ten-blow Flurry), Shakti and Pasha reach furthest, Chakra cuts all round on its finisher, the bow shoots stronger arrows and fights worse up close. Each weapon is a separate object in the hand (bright steel, wood and gold; only a thin edge glows in the deva's colour) and is *swung*: Strike plays that weapon's own swing, and a string of blows uses different swings (the sword slashes forehand, backhand, spins and cleaves; the spear thrusts; the mace and axe chop and smash; the discus slashes and spins; the noose whips; the bow draws and looses at range and bashes up close). The swings change what you see, not the numbers. Kicks are the foot's and are never changed by the weapon. Design and numbers: `docs/ROUND8-WEAPONS.md`.

### Wrath

Dealing and taking damage fills the wrath bar. At 100 press **V** (L3 + R3): a shock ring throws foes back, then for 12 seconds
you hit harder, take less, and the realm answers for you every few seconds:
Agni's fire leaps from the lamps and braziers of the arena, Varuna raises waterspouts and rain, Bhumi Devi hurls the rubble of
broken things, Vayu sends tornadoes, Indra darkens the sky and calls bolts, Yama's messengers rise from the ground and seize.

### Finishers and emotes

A foe at 20 health or less can be finished with Grab: a short cinematic with the deva's own weapon or element
(the host can switch finishers off). Hold **T** for four emotes per deva: Pranam, Dhyana, the conch, and the deva's own sign.

### The world breaks

Pillars, statues, lamp posts, shrines, stalls, carts, urns and trees take damage in stages (cracks, then pieces missing) and then
collapse into pieces that fall and stay for the round. Tall things topple and hurt whoever they land on. Trees burn under fire
and water puts them out.

### The four techniques of each deva (keys 1 to 4)

| Deva | 1 | 2 | 3 | 4 | Flight | Throw |
|---|---|---|---|---|---|---|
| Agni | Fire Tornado | Flame Pillars | Phoenix Dive | Blaze Aura | Jet Flight | Burning Hurl |
| Varuna | Frost Stair (ice steps you can run up) | Ice Spikes | Riptide (pulls foes in) | Healing Rain | Waterspout | Frozen Slam |
| Bhumi Devi | Stone Stair | Fissure | Rock Barrage | Stone Skin | Stone Disc | Earth Slam |
| Vayu | Vacuum | Blade Fan | Whirlwind Kick | Zephyr Veil | Soar | Sky Toss |
| Indra | Chain Lightning | Rainbow Bow | Thunder Drop | Storm Mantle | Cloud Ride | Thunder Grip |
| Yama | Soul Drain (hold) | Karma Mirror | Buffalo Charge | Death's Shroud | Shade Drift | Grip of Judgment |

Indra's other moves: Spark Bolts, Vajra Throw, Storm Cloud, Lightning Step, Thunderclap, and the ultimate Airavata's Charge (he rides the white elephant).
Yama's: Danda Strikes, Kaladanda, Gate of Naraka, Shadow Walk, Pasha (the noose), and the ultimate Final Judgment.

Full descriptions, numbers and the hand-to-hand moves: press **M** in the game, or read `docs/MOVES.md` (first four devas) and `docs/ROUND3.md` (Indra, Yama, the arenas).

### Rules that change with the number of players

| Players | Mode |
|---|---|
| 1 | **Trial of the Masters**: you against the bot masters |
| 2 | **Duel**: best of 5 rounds |
| 3 or 5 | **Free-for-all**: 3 lives each, last one standing takes the round |
| 4 or 6 | **Teams 2 v 2 or 3 v 3** (or free-for-all, the host chooses): friendly fire off |

### Things worth trying

- Elements react when they meet: fire + water makes a steam cloud, water + earth makes mud,
  a fire shot into Vayu's cyclone makes a fire tornado, fire melts an ice wall.
- The cycle Water > Fire > Wind > Earth > Water decides which shot wins when two collide; Storm beats Water and Shade beats Storm.
- Lightning conducts: Indra's damage is 25% higher on a soaked or chilled target, and a thunderbolt through a puddle electrifies it.
- Yama's mark makes a fighter take 20% more damage for 5 s; his noose roots and drags; Final Judgment hits harder the more health the target has lost.
- Arenas matter: lava in Naraka burns, ice on Kailash slides, the tide on Kshira Sagara covers and uncovers the flats.
- Every arena has open edges. Knocking someone off is a knock-out.
- Stand on Bhumi's rising pillar for high ground, ride a friend's updraft, free a frozen
  team-mate by hitting them.
- Build a Frost Stair or Stone Stair and fight from the top; fire melts ice steps, boulders smash stone ones.
- A guard stops strikes but not a grab; a dodge beats a grab; a hard hit on the holder frees the victim.
- Agni and Vayu are the strong fliers. Flight burns focus and does not refill until you land.
- Standing in the pool gives Varuna faster focus; a fire shot through the big brazier gets stronger.

## Assignment requirements

| Requirement | Where it is |
|---|---|
| Web3D | Three.js r187, `public/js/` |
| Real-time message library, server-side JavaScript | Socket.IO, `server.js` and `public/js/net.js` |
| Docker | `Dockerfile`, `docker-compose.yml` |
| Interaction between players | fighting; element reactions between two players' abilities; freeing a frozen team-mate; riding a friend's updraft |
| See other players' location and action | every client shows every fighter with the same animations (20 position updates a second; every cast is sent as an event and replayed) |
| Uploaded custom texture | your emblem image hangs on banners on the temple wall for everyone to see |
| Game flow changes with multiple players | the mode table above (Trial, Duel, Free-for-all, Teams 2 v 2 and 3 v 3); bots fill empty seats; the host's arena choice moves every player; finishers and props are decided for everyone |

## How the multi-player works

- The server only relays messages and keeps the rooms (one per code from the page's address, `MAIN` without one; six seats each; the oldest
  player is the host). It drops a room 20 s after its last page leaves and caps what a page may send (40 positions and 120 events a second).
- Each browser simulates its own fighter and sends its position 20 times a second.
- Casting an ability sends one event; every browser replays the same shot, wall or zone.
- The player who is hit decides the hit (so what you dodge on your screen misses).
- The host decides shot-against-shot results, reactions, damage to scenery, round scores and runs the bots.
- A finisher is agreed by the victim's own browser, so it cannot be forced on a healthy fighter.

## Project layout

```
server.js              Express + Socket.IO relay
public/index.html      page, lobby and HUD markup
public/js/main.js      game loop, camera, networking glue
public/js/player.js    fighter controller (movement, combat, statuses, combos, wrath, finishers)
public/js/combo.js     combo string matcher
public/js/weapons.js   the weapons: table, kits, effBlow (shared by the controller, the victim's client and the bots)
public/js/weapons-mesh.js  the weapon bodies, built in code
public/js/feel.js      hit-stop, shake and sound pitch by weapon weight
public/js/cine.js      cinematic camera for finishers and the awakening
public/js/fighter.js   animated deva models and the animation system
public/js/heroskin.js  faces, skin shading, body markings, outline
public/js/regalia.js   crown, halo, armour, jewelry (cloth.js: moving cloth)
public/js/quality.js   graphics tiers: shadows, ambient occlusion, pool reflection
public/js/nameplates.js health bars over the fighters
public/js/elements.js  the six kits as data
public/js/spells.js    shots, constructs, zones, reactions
public/js/vfx.js       effects (shaders, particles, lights, heat shimmer sources)
public/js/lightning.js lightning bolt paths
public/js/flames.js    the flame used by every lamp, torch and brazier
public/js/destruct.js  destructible scenery and its falling pieces (fracture.js cuts the pieces)
public/js/mounts.js    Airavata and Yama's buffalo
public/assets/cine/    short clips: a wrath cut-in and a victory clip per deva
public/js/arenas.js    the list of arenas
public/js/arena.js     the temple court (arena-swarga / -naraka / -kailash / -samudra.js: the others)
public/js/match.js     modes, rounds, scoring
public/js/bot.js       bot players
public/js/hud.js       lobby and HUD
tools/                 headless tests and the balance harness
docs/DESIGN.md         game design
docs/MOVES.md          every move, the grab and flight rules, the module contract
docs/ROUND3.md         Indra and Yama, the five arenas, effects and tilt rules
docs/ROUND4.md         combos, wrath, finishers, emotes, destruction, six fighters, mounts
docs/ROUND7-MODES.md   game types, scoring, health lotus
docs/ROUND8-WEAPONS.md weapons, kicks, strike assist, mash combos
docs/CONTRACT.md       module interfaces
docs/DEV_NOTEBOOK.md   developer notebook (iterations)
docs/concepts/         concept art for the devas and the arena
```

## Tests

```bash
npm test
```

runs every headless suite in `tools/` (`test-*.mjs` and `hud-check.mjs`): spells, match rules (game types, lives, kill and time limits, scoring: `test-match.mjs`, `test-rules.mjs`), health regeneration and the lotus (`test-lotus.mjs`), every arena, bots (about 1,600 matches: the AI levels against a stand-in person, gang-up fairness, no idle or stuck bots), multiplayer server (`test-net.mjs`: rooms kept apart, host hand-over, room size, rate limits, room clean-up; `test-server.mjs`), exposure, voice, input and the HUD. One suite alone: `node tools/test-net.mjs`; `node tools/test-bots.mjs --quick` for a short bot run.

`node tools/e2e-multiplayer.mjs` (needs Chrome and Playwright) opens two real pages in one private room and checks that they see each other, that movement syncs and that a dropped connection comes back as the same fighter.

`node tools/balance-weapons.mjs` plays mirror duels of each deva with each of its weapons (target: no weapon under 35% or over 65%); `node tools/mash.mjs fire` shows what comes out when Strike is mashed at a still foe, by distance; `node tools/shot.mjs <lobby|weapons|kicks>` drives the real game in headless Chrome for screenshots.

`node tools/balance.mjs` plays bot-against-bot matches and prints the win rate of each element against each other.

## Hosting

Online play needs one always-on Node server (Socket.IO keeps every room in memory). See [docs/HOSTING.md](docs/HOSTING.md): the Oracle Always Free VM is free and always on (`deploy/deploy-oracle.sh`), Fly.io is the paid easy option (about $2-4 a month, `fly.toml` included), Render's free tier works for a demo, and a Cloudflare quick tunnel lets friends play on your own Mac right now.

## Credits

- Character models and animation: Quaternius, CC0 (Universal Base Characters, Modular Outfits
  Fantasy, Universal Animation Library 1 and 2). See `public/assets/CREDITS.txt`.
- Three.js, Socket.IO, Express.
- Everything else (arena, effects, faces, crowns and jewelry, sounds, game code) is made in code for this project.
- Built with AI helpers as described in `docs/DEV_NOTEBOOK.md` (Claude as lead and builders, GPT 6.1 Sol for the bots, Bonsai 2 27B for the health bars, Qwen 3.8 27B for the lightning paths, the combo matcher and the fracture cutter)
- The clips in `public/assets/cine/` were generated on my own computer with HunyuanVideo 1.5 (ComfyUI), each starting from a still of the deva taken in this game..

## Licence

MIT for the original code and content (see `LICENSE`). Third-party assets keep their own licences, listed under Credits.
