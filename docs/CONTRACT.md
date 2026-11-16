# FOURFOLD — module contract

Read `docs/DESIGN.md` first (the game, the four kits, reactions, arena, art direction), then `docs/MOVES.md`
(techniques t1-t4, hand-to-hand, grab and throw, flight, mantle: the agreement for the expanded move sets), then
`docs/ROUND3.md` (six devas: Indra `storm` and Yama `shade`; five arenas and how the host picks one).
No build step: plain ES modules in `public/js`, Three.js r187 from `three` and `three/addons/...`
(import map in `index.html`; in node, `three` resolves from `node_modules`).
Y is up. Units are metres. A fighter is 1.8 m tall. Gravity 30 m/s².
Angles: `yaw` 0 looks along +z; forward = `(sin(yaw), 0, cos(yaw))`. `pitch` > 0 looks up.
Aim direction = `(sin(yaw)·cos(pitch), sin(pitch), cos(yaw)·cos(pitch))`.

## Who owns which file
| File | Owner |
|---|---|
| `main.js`, `player.js`, `fighter.js`, `input.js`, `net.js`, `physics.js`, `fx.js`, `audio.js`, `server.js` | lead |
| `arena.js` | arena builder |
| `vfx.js` | effects builder |
| `elements.js`, `spells.js` | spells builder |
| `index.html`, `hud.js` | interface builder |
| `match.js`, `bot.js` | rules builder |
| `banners.js` | local model |

Edit only your own files. If you need something from another file, write it under "Needs from lead"
in your final report. Never reassign a shared array (`arena.colliders`, `ctx.fighters`,
`spells.shots` ...): mutate in place.

## Who simulates what (networking)
A relay server only forwards messages. One client is the **host** (`net.isHost()`).
- **Fighters**: every client simulates its own fighter; the host also simulates bots. A fighter with
  `f.local === true` is simulated here. Everyone else's fighter is a remote: its body is interpolated
  from 20 Hz snapshots.
- **Casting** is an event. The caster's client calls `spells.cast(...)`, which creates the entities
  locally and sends `net.ev('cast', {...})`; every other client creates the same entities from the
  event. All clients then fly the shots themselves (same code, same numbers).
- **A shot hitting a fighter** is decided by the client that simulates that fighter (the victim sees
  what hit them; dodges feel right). It applies the damage and sends `net.ev('hit', {...})` so everyone
  removes the shot and shows the impact.
- **Shot against shot, shot against construct/zone, reactions** are decided by the host, which sends
  `net.ev('clash', {...})`. Other clients do not resolve these themselves; they apply the event.
- **A shot hitting the static arena** is decided by everyone locally (same geometry everywhere).
- **Match state** (phase, round, scores) is decided by the host (`match.js`).
- Every event handler must be idempotent and must validate numbers from the network
  (`Number.isFinite`, clamp to sane ranges). Player names are untrusted text: never `innerHTML`.
- `net.ev(type, data)` sends `{...data, t: type}` to all OTHER clients (add `to: id` for one client);
  it does not loop back, so apply your own change locally first. Incoming events are routed by the
  lead to the owner's `onNet(ev)`; `ev.from` is the sender id. Event types: `cast`, `hit`, `clash`,
  `cx`, `refl`, `sync` (spells.js) · `match`, `ko` (match.js) · `arena` (main.js: the relay copy of an arena change, honoured only from the host).
- `ctx.now()` is a clock in seconds shared by all clients (server time). Put `ts: ctx.now()` in cast
  events; a receiver advances a new shot by `clamp(ctx.now() - ev.ts, 0, 0.25)` seconds.

## Shared objects

### `ctx` (passed to every `create...`)
```
ctx.scene, ctx.cam            THREE.Scene, THREE.PerspectiveCamera
ctx.net                       id, isHost(), count(), ev(type, data), now()
ctx.now()                     shared clock, seconds
ctx.arena                     see arena.js
ctx.spells                    see spells.js
ctx.match                     see match.js
ctx.fighters                  array of every fighter record in the arena (local, bots, remotes)
ctx.me                        this client's own fighter record (null before joining)
ctx.fx                        sparks(x,y,z,n,color,speed), dust(x,y,z,n), ring(x,y,z,color,maxR,dur), addShake(a)
ctx.sfx                       play(name, volume = 1)
ctx.hud                       see hud.js
ctx.respawn(f, i)             put fighter f on arena.spawns[i], full health, clear status (host calls for bots, sends for players)
ctx.setBots(n, skill)         host: wish for n bots (0..3, skill 0..2); runs min(n, 4 - humans) of them (see AI seats)
ctx.freeze(on)                no movement or casting while on (countdown, round end)
ctx.arenaId                   the id of the arena this page loaded ('mandir' when the wanted one fell back)
ctx.setArena(id) -> bool      host only: move the room to another arena (the HUD's picker). False when not host, unknown id,
                              the current arena, or a change already under way. Everyone reloads into it (see "Arenas")
```

### Fighter record `f` (elements of `ctx.fighters`)
```
f.id        string: socket id, or 'bot0'..'bot3'
f.num       0..7, unique in the room (players 0..3, bots 4..7): use for entity ids
f.name, f.el ('fire'|'water'|'earth'|'wind'|'storm'|'shade'), f.color ('#rrggbb'), f.team (number)
f.local     true when this client simulates it
f.bot       true for bots
f.alive     false while knocked out / waiting to respawn
f.hp 0..100, f.focus 0..100, f.ult 0..100
f.b         body {x, y, z, vx, vy, vz, r: 0.4, h: 1.8, onGround}  (x,y,z = feet). Remotes: interpolated position, estimated velocity.
f.yaw, f.pitch                 where it aims
f.act, f.at                    current action name and seconds since it began (drives animation)
f.charge    0..1 while holding a heavy, else 0
f.status    seconds left (0 = off): {burn, chill, frozen, stun, down, slow, inv (dodging), guard (1 while guarding),
            armor (Stone Skin), blaze (Blaze Aura), veil (Zephyr Veil / Whirlwind Kick), held (being held: safety timeout 1.7),
            hold (holding someone: 0.9 until the throw), mark (judged: takes x1.2 damage), root (bound: cannot walk, jump, dash, fly or
            use a moving skill; can still strike and cast), mantle (Storm Mantle), mirror (Karma Mirror)}, fly (1 while flying), and wet: 0..3 stacks.
            Remote copies only know on/off (1) for everything but frozen and wet.
f.env       written by spells.js every frame for LOCAL fighters, read by player.js next frame:
            {ax, ay, az (acceleration from zones, m/s²), slow (speed multiplier 0..1, 1 = none), water (standing in the pool), blind (inside steam/dust)}
f.hurt(dmg, kx, ky, kz, info)  LOCAL fighters only. Applies damage, knock-back velocity (kx,ky,kz m/s) and statuses.
            Armour halves damage and pushes x0.3 and ignores stun / down; veil turns any shot (info.sid set, not 'melee'/'dot') into 'reflect';
            a water hit or wet ends blaze; a blow of 8+ (as thrown, before armour or ice soften it) ends flight and breaks a hold the fighter has.
            Mark multiplies everything taken by 1.2 (before armour); status.root (s) also ends flight and any self-move but a dive.
            Karma Mirror's hand-back and Storm Mantle's shock are spells.js's (it wraps hurt); the controller only keeps the timers.
            info = {by: fighterId, el, kind, sid (shot id or 0), status: {burn, wet, chill, freeze, stun, down, slow, mark, root}}  (all optional)
            returns 'pass' (dodging: the shot flies on), 'hit', 'guard' (blocked: reduced damage), or 'reflect' (perfect guard)
f.handPos(side, out)           world position of a hand (0 left, 1 right) -> out (THREE.Vector3)
f.footPos(side, out)           world position of a foot (0 left, 1 right) -> out (model.footPos, or a guess beside the feet)
f.heal(v) -> healed            LOCAL fighters: +v health (max 100, at most 50 per call), puts out burn. Remotes: 0
f.onGrab(holderId) -> bool     the victim's client: accept a grab (false when dead, invulnerable, already held or holding, Stone Skin,
                               in its own grab reach, or a team-mate in teams mode). Accepting: status.held = 1.7 (0.9 s hold + 0.25 s throw windup + a slow round trip), act 'held', flight
                               and every action cancelled; from then on the victim's controller keeps the body 0.9 m in front of the holder
                               and 0.35 m up, and frees itself when the holder is gone or dead or 1.7 s pass
f.onHeld(victimId)             the holder's client, after the acknowledgement: status.hold = 0.9, act 'hold', walks at 45%, no casting,
                               no jump or dash. Throws on grab / primary again or when hold runs out: act hurl (earth gslam) with wind .25 (.2), and
                               spells.throwHeld(f, {v, g: the grab id, dx, dy, dz}) at that release moment, still holding until then. If the holder is
                               itself held (both grabbed each other) it calls spells.release at once: nobody holds
f.onThrown(vx, vy, vz, dmg, info)   the victim's client: info = {by, el, status, down}. Damage through hurt, then velocity, act
                               'thrown', no control until it lands, then knock-down for info.down (default 0.7 s)
f.onFreed()                    the victim's client: the hold broke (no damage)
Remote records have no-op versions of heal / onGrab (false) / onHeld / onThrown / onFreed.
f.chestPos(out), f.headPos(out)
f.cds       {primary, heavy, shape, move, special, ult, t1, t2, t3, t4, grab}: seconds of cooldown left (HUD)
f.dashes    dash charges ready (0..2)
f.input     the control struct below (bots write it; the lead fills it from devices for the player)
```

### Input struct `f.input` (what a human or a bot "presses" this frame)
```
{ mx, mz,        move, -1..1. mz = -1 is forward (toward where yaw looks), mx = +1 is right
  yaw, pitch,    aim angles (radians)
  jump, dash, primary, heavy, shape, move, special, ult, guard, emote,
  t1, t2, t3, t4, grab }   booleans: held this frame
```
`heavy` is hold-to-charge, release-to-throw; a tap (released before charge.t2) with a foe in reach is the power palm.
`jump` held for 0.2 s in the air (after the double jump, or while falling) starts flight; in flight `jump` climbs, `guard`
descends, the look direction steers, `dash` air-dashes out. `grab` grabs, and grabs again to throw.
Devices: 1 2 3 4 / d-pad up, right, down, left = t1..t4; G / L3 = grab; T / touchpad (button 17) = emote.
The controller detects presses and releases itself. Bots write the same struct.

Controller behaviour worth knowing (player.js):
- `primary` with a foe in reach (2.2 m, in front) is a hand-to-hand blow: the 4-blow chain k = 0..3 (acts jabL jabR mkick upper),
  k = 4 airkick (airborne, foe below within 3 m), k = 5 lunge (within 0.35 s after a dash, foe within 6.6 m: dashes in, then strikes),
  k = 6 ppalm (tapped heavy). Each blow calls `spells.melee(f, {dx, dz, n: k, reach})` at contact; `f.wind` = seconds to contact.
- Self-moves: `{type:'dive'}` is a ballistic leap to the aim point (range, at most 18 m); `spells.cast(f, 't3', o)` is called at
  the landing with o.tx, o.ty, o.tz = the fighter's feet, only if it really lands (not when hit out of it, frozen, grabbed, or the match freezes).
  `{type:'spin'}` moves forward with status.veil for its length and casts at the start.
- t4 puts the status on the caster at release: fire blaze 6 s (run x1.15), earth armor 6 s (run x0.85), wind veil 4 s (run x1.2, one more air jump),
  storm mantle 6 s (run x1.1); shade t2 puts mirror 4 s (the kit's `dur` wins).
- Lightning Step (`self.type 'blink'`, storm move): instant, up to `self.dist` (12) m toward the crosshair. Walls cut it short (five rays from
  step, waist and head height; the body never ends inside a box); it lands only on ground inside `arena.bounds` with no drop over 2.5 m, so
  aiming level past a cliff stops at the edge. Only a crosshair pointed DOWN past the edge into nothing goes over. Cast `move` once with
  o.ox.. = the start and o.tx.. = the end (his feet), before the body moves. Act `blink`. Not while rooted.
- Shadow Walk (`'shadow'`, shade move): 10 m in 0.45 s, status.inv for its length, passes through fighters (no push-apart), not walls. Act `blink`.
- Buffalo Charge (`'ride'`, shade t3): a steerable self-move like Rock Slide (speed 18, 1.2 s, steer 0.6), the ram cast as it sets off. Act `ride`.
- Thunder Drop (storm t3, `self.type 'dive'`, range 16): the same path as Phoenix Dive; the landing casts the slot that started it.
- Soul Drain (shade t1, kit `anim 'drain'`, `dur reach cone`): needs a foe in the cone (none: nothing spent). One cast with o.v = that foe;
  spells.js drains while his act is 'drain'. The controller holds the act up to `dur` (1.5 s) and drops it when the button is released, the foe
  leaves the cone (85% of its angle, 1.5 m range slack) or dies, or he is hit for 8+, stunned, frozen or grabbed.
- Staff: Yama's blows use acts `staffL staffR staffSpin` and reach `MELEE_EL.shade.reach` (2.6).
- Hazards (ROUND3.md section 4, optional on the arena): standing or wading in `arena.lava` costs 6 per second (1 every 0.25 s, kind 'dot', el
  fire, plus the burn it keeps lit at 1 per 0.5 s); flying over it is safe. On `arena.ice` the ground grip (acceleration and braking) is x0.35. Arenas without the lists
  behave as before.
- Mantle (automatic): airborne, pushing into a box whose top is 0.3-1.5 m above the feet with head room: act 'mantle' 0.45 s, no control.
  The controller pushes `{type:'mantle', el, x, y, z, nx, nz, what: fighterId}` into spells.events on the client that simulates it.
- Flight: status.fly, acts fly / hover, numbers from `EL[el].fly`; starts only when able to act and focus > 4; focus drains and does
  not come back until he lands again (one tank per trip); a hard ceiling above the ground below; a leash 6 m outside `arena.bounds`;
  ends on landing, dash, empty focus, a blow of 8+, frozen, grabbed, the match freeze. No dive kick while flying.
- Blows and grabs need a clear line chest to chest: a wall between turns a strike into a shot (player.js) and spells.js refuses the blow
  or the grab on the victim's client.

### `physics.js`
`box(x, y, z, w, h, d)` -> collider `{x0,x1,y0,y1,z0,z1}` (x,z centre, y BOTTOM). `off === true` = ignored.
`moveBody(b, colliders, dt)` moves a body with gravity and keeps it out of the boxes (steps up kerbs lower than `b.step`).
`raycast(colliders, ox,oy,oz, dx,dy,dz, max, skip?, out?)` -> `{dist, x,y,z, nx,ny,nz, c}` or `null`.
All collision is axis-aligned boxes. Anything round or rotated is approximated with several boxes.

## Module APIs

### `elements.js` (data, spells builder)
```js
export const ELEMENTS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
export const BEATS = { water: 'fire', fire: 'wind', wind: 'earth', earth: 'water', storm: 'water', shade: 'storm' };
export const EL = { fire: { name: 'Fire', color: '#ff6a1c', glow: 0xff6a1c, primary: {...}, heavy: {...}, shape: {...}, move: {...}, special: {...}, ult: {...} }, ... };
```
Every ability object has at least these fields, which the LEAD's controller reads (add your own for the sim):
```
name      display name
cd        cooldown, seconds (primary: seconds per hit of the string)
cost      focus
windup    seconds from button to release (the animation's anticipation)
recover   seconds after release before the next action
anim      one of: 'jabL' 'jabR' 'kick' 'palm' (two-hand push) 'throw' (overhand) 'raise' (both arms up) 'stomp' 'spin' 'slam' (overhead down) 'sweep' 'channel' 'dash' 'surf' 'leap'
          primary: anim is an array of 3 (the string)
charge    heavy only: {t2, t3} seconds held for pow 2 and pow 3 (pow 1 below t2 does not exist: a tap throws pow 2 after windup)
range     max distance of the aim point for placed things (shape, special, ult), metres
self      move skills (and any ability that moves the caster): {type: 'dash'|'jet'|'surf'|'slide'|'leap'|'dive'|'spin'|'blink'|'shadow'|'ride', speed, dur,
          steer (0..1), air (usable in the air), charges?, vy?, dist? (blink), inv? (untouchable for its length)}
channel   Soul Drain: anim 'drain' with dur, reach, cone on the ability (or a `channel` object holding them). The dur counts
          from the cast (the end of the windup), so spells' zone gets all its ticks (6: 30 damage, 15 healed). The foe the controller
          locked on (o.v) travels in the cast as dv and is the only one drained
```

### `spells.js` (gameplay simulation, spells builder) — no rendering, no DOM; must run in node
`createSpells(ctx)` -> `sp`:
```
sp.shots       array of {id, el, kind, owner (fighter id), team, pow, x,y,z, vx,vy,vz, r, age, life, molten, lit, ...}
               kind: 'bolt' 'lance' 'orb' 'boulder' 'slash' 'gust' 'ring' 'cone' 'wave' 'meteor' 'tornado' ...
sp.constructs  array of {id, gid (pieces of one wall share it), el, kind: 'stone'|'ice'|'pillar'|'rock'|'gate' (Gate of Naraka), owner, team, x,y,z (base centre), w,h,d, hp, maxHp, age, life, rise (0..1 growth), col (its collider, pushed into arena.colliders)}
               A wall is 6 pieces of 1 m in a row across the aim direction (pieces are axis-aligned boxes; they rise 0.06 s apart).
sp.zones       array of {id, kind, el, owner, team, x,y,z, r, h, age, life, pow, ...}
               kind: 'fireline' 'burn' 'steam' 'mud' 'slick' 'dust' 'updraft' 'cyclone' 'firetornado' 'tempest' 'telegraph' 'geyser' 'fist' ...
               'fireline' also has x1,z1 (the other end). 'telegraph' has `what` (the thing about to happen) and counts down.
sp.events      array, refilled every update, cleared by the lead at the end of the frame. Effects and sound read it:
               {type: 'cast'|'spawn'|'impact'|'hit'|'clash'|'react'|'break'|'expire'|'melt'|'reflect', el, kind, pow, x,y,z, nx,ny,nz?, id?, what?}
sp.cast(f, slot, o)   slot: any of SLOTS = 'primary' 'heavy' 'shape' 'move' 'special' 'ult' 't1' 't2' 't3' 't4' (elements.js).
               o = {ox,oy,oz (origin: the casting hand), dx,dy,dz (unit aim direction), tx,ty,tz (aim point: where the crosshair ray meets the world, at most 60 m away), pow (1..3), n (0..2: which hit of the strike string)}
               Creates the entities locally and sends the 'cast' event. Called by the lead's controller at the release moment (cooldowns, focus and timing are the controller's job).
sp.melee(f, o)        a strike that connects by hand or foot: o = {dx, dz, reach, n}, n = move index k 0..6 (MOVES.md section 2,
                      table MELEE / MELEE_EL in elements.js). Each client checks ITS local fighters against the blow.
sp.grab(f, o) -> id   o = {dx, dz, v?}: reach 2.4 m, 60 degrees (v names the victim; leave it '' to take the nearest foe). The victim's client calls victim.onGrab(f.id); on true it
                      acknowledges and the holder's client calls holder.onHeld(victimId); emits event 'grab'.
sp.throwHeld(f, o)    o = {v: victimId, g: the id grab() returned, dx, dy, dz}: the release burst / quake on other foes happens only on
                      clients that saw that grab accepted; the victim's client calls victim.onThrown(vx, vy, vz, dmg, info); events 'throw' / 'slam'.
sp.release(f, victimId)   the hold broke: the victim's client calls victim.onFreed().
                      Wire: all four are type 'cast' told apart by ONE flag: grab (attempt), gack (the victim's client accepted; only it may send it,
                      and the holder's client calls onHeld only for a grab it made at that victim), thr (throw), rel (release). A message with
                      more than one of melee / grab / gack / thr / rel is dropped. The victim's client checks reach against its own copy of the
                      holder (with lag slack), not only the declared position; a remote attacker's melee reach and blaze / armour multipliers are
                      capped by what its snapshot shows.
sp.update(dt)         advance everything; resolve as described under "Who simulates what"; write f.env for local fighters
sp.onNet(ev)          'cast' 'hit' 'clash' 'cx' 'refl' 'sync'
sp.syncFor(id)        host: send the live constructs and zones to a client that just joined
sp.clear()            new round: remove everything (and its colliders)
```
Hit rules: a shot or zone never hurts its owner or (when `match.state.mode === 'teams'`) the owner's team, except healing/freeing effects.
Melee: the attacker's client sends `net.ev('cast', {melee: 1, ...})`; each client checks ITS local fighters against the blow (cone 70°, reach ~2.2 m) and calls `f.hurt`.
Ring-out and knock-outs are the lead's job (`player.js` watches `arena.killY` and `hp <= 0`).

### `vfx.js` (rendering of spells and statuses, effects builder)
`createVfx(scene, ctx)` -> `{update(dt, time)}`. Draws `sp.shots`, `sp.constructs`, `sp.zones` every frame
(pool meshes; entities appear and vanish constantly), plays one-off effects for `sp.events`, and draws
fighter statuses from `ctx.fighters`: charge glow at the hands (`f.charge`, `f.handPos`), burn flames,
frozen ice block, wet drips, chill frost, guard shield, dash trail (`f.act === 'dash'`).
No per-frame allocations. Shader materials are welcome. Budget: under 120 draw calls for all effects in a busy fight.

### `arena.js` (arena builder)
`createArena(scene, renderer)` -> `a`:
```
a.colliders     the ONE shared collider array (static boxes; spells.js adds/removes construct colliders)
a.spawns        8 spawn points {x, y, z, yaw} spread around the court, facing the centre, clear line of sight not required
a.bounds        {x0, x1, z0, z1}: nothing playable outside
a.killY         a fighter below this height is knocked out (the cloud sea)
a.water         [{x0,x1,z0,z1,y, off?}] shallow water (the pool). A rect with off: true is dry right now (Samudra's tide; its y is
                then -9 too): readers that pick a rect to walk to must skip it
a.braziers      [{x,y,z,r}] open flames a shot can pass through
a.breakables    [{x,y,z,r,h,hp, hit(dmg), broken}] jars and crates (spells.js damages them)
a.bannerSpots   8 places for emblem banners {x,y,z,yaw,w,h}
a.groundAt(x, z, fromY = 50)   -> height of the highest collider top at or below fromY (or -Infinity)
a.update(dt, time)             flags, water, lantern flicker, petals, clouds
a.sun                          the shadow-casting DirectionalLight (the lead moves its shadow box with the camera: a.follow(x, z))
a.lava, a.ice                  optional [{x0,x1,z0,z1,y}] hazards (ROUND3.md section 4)
```

### Arenas (registry `arenas.js`, choice: main.js + server.js)
`ARENAS` = [{id, name, file, blurb}] (`mandir swarga naraka kailash samudra`), `arenaById(id)` (unknown -> mandir). Each `arena-<id>.js`
exports `createArena(scene, renderer)` with the contract above; the mandir is `arena.js` (the headless tools import it directly).
- The server keeps `room.arena` (default 'mandir', only ids from its fixed list) and serves `GET /room` -> `{arena}` (no-store). The welcome
  also carries `arena`. When the room has been empty for 20 s it goes back to the mandir (20 s, not at once: during a change everyone
  reloads and the room is empty for a moment).
- Boot order (main.js): `#arena=<id>` (dev override) wins, else GET /room, else the arena this tab was sent to, else the mandir; the module
  is loaded BEFORE the renderer pipeline and everything else. A missing module, or one that throws, falls back to the mandir with a console
  warning (`ctx.arenaId` then says 'mandir').
- Change: the host calls `ctx.setArena(id)` -> socket message `arena` `{id, keep: {bots, skill, mode}}`; the server checks host and id, clears
  the room's match and sends every client `arena` `{id, keep}`. Each client stores `ff.rejoin` in sessionStorage `{t, arena, keep, name, el,
  color, emblem}` and reloads; the reload (within 60 s, used once) joins at once with those, skipping the lobby. Whoever is host after the
  reload restores the bots (`setBots(keep.bots, keep.skill)`) and the panel's mode (`match.setSettings`). A match in progress ends: the new
  page starts in warm-up. A late joiner (or a tab that missed the message) whose loaded arena differs from the room's moves the same way.
- Spawns, banner spots and the camera's lobby view come from the arena: nothing assumes the mandir's 8 spawn layout beyond `spawns.length`.
The arena owns sky, fog and all lights. The lead owns the renderer, tone mapping (Neutral) and post-processing (ambient occlusion + bloom).

### `hud.js` + `index.html` (interface builder)
`createHud(ctx)` -> `hud`:
```
hud.showLobby(opts) / hud.hideLobby()      opts: {onJoin({name, el, color, emblem (data URL or null)}), onPick(el, color)}; the lobby has a transparent centre: the lead renders a 3D preview of the chosen fighter behind it
hud.showHost(on, onStart(settings))        host-only panel in warm-up: mode (auto/duel/ffa/teams/trial), bots 0..3, bot skill, Start
hud.update(dt)                             reads ctx.me (hp, focus, ult, cds, dashes, charge, status, el) and ctx.match.state; shows nothing game-related when ctx.me is null
hud.toast(text, secs), hud.card(title, sub, secs), hud.feed(text)
hud.hitMarker(kill), hud.hurtFrom(angle)   crosshair feedback; red arc toward where damage came from (angle relative to the view)
hud.pop(x, y, z, text, color)              floating damage number at a world position (uses ctx.cam)
hud.scoreboard(on), hud.menu               pause / controls menu (Esc): volume, effects on/off, controls list for keyboard and gamepad
```

### `match.js` (rules builder)
`createMatch(ctx)` -> `m`:
```
m.state     {phase: 'warmup'|'countdown'|'fight'|'roundEnd'|'matchEnd', mode: 'trial'|'duel'|'ffa'|'teams', round, t (seconds left in the phase),
             scores: {[team]: roundsWon}, lives: {[fighterId]: n}, winner (team or null), settings: {mode: 'auto'|..., bots, skill}}
m.start(settings)        host: leave warm-up and begin
m.update(dt)             host decides; everyone counts timers down
m.onKO(victimId, byId)   called by the lead on the client that owns the victim (and forwarded as 'ko')
m.teamOf(f)              team number for a fighter under the current mode
m.onNet(ev), m.sync(to)  'match' snapshots (2 Hz and on every change), late joiners; the snapshot also names `arena` (ctx.arenaId)
m.setSettings(s)         warm-up only: take the host panel's {mode, bots, skill} (cleaned), used after an arena change
```

### `bot.js` (rules builder, later)
`createBot(ctx, f, skill)` -> `{update(dt)}`: writes `f.input` every frame. It sees only what a player could (positions, shots, telegraphs).

### `banners.js` (local model)
`createBanners(scene, spots)` -> `{set(i, texture, color), update(dt, time)}`: cloth banners waving in the wind, showing each player's emblem.

## Snapshot (main.js, 20 Hz, `net.sendState`)
```
{x, y, z, w (yaw), p (pitch), vx, vy, vz, g (on ground 0/1), a (act, at most 12 characters), t (f.at), aw (f.wind), hp, fo, ul, ch, al,
 s: [burn, chill, frozen (seconds), stun|down, guard, wet (0..3), inv, fly, armor, blaze, veil, held, hold, mark, root, mantle, mirror],   (indices 7..16 are 0/1)
 bots?: [{id, el, name, ...the same fields}]}   (the host only)
```
The animation state given to `model.update(dt, s)`: `{x, y, z, yaw, pitch, vx, vy, vz, grounded, act, at, wind, frozen, st (f.status)}`.

## AI seats (main.js, host)
`ctx.setBots(n, skill)` keeps n as the wish (0..3; the host panel's "fill to 4" is 3) and runs min(n, 4 - humans) bots.
A new bot takes a deva nobody in the court plays yet (names Agni, Varuna, Bhumi, Vayu, Indra, Yama). When a human joins a bot leaves; when one leaves the bot comes back (humans are counted from `ctx.fighters`, because net.js
emits 'left' before it drops the player).

## Frame order (main.js)
input -> every local fighter's controller (`player.update`) -> `spells.update` -> `arena.update` -> fighters' animation -> `vfx.update` -> `match.update` -> `hud.update` -> `net.sendState` (20 Hz) -> render -> `spells.events.length = 0`.

## Rules for all code
- Match `docs/DESIGN.md` art direction. Build everything from Three.js primitives, canvas textures and shaders (no downloaded assets except the fighter models the lead loads).
- No per-frame allocations in update loops (reuse vectors, pool objects). Merge static geometry, use instancing.
- Run `node --check` on every file. Modules that are pure logic (`elements.js`, `spells.js`, `match.js`, `bot.js`) must import and run in node; write a small test next to your work in `tools/` (for canvas/DOM stubs import `tools/stubs.mjs` first).
- Do not start servers on port 3000 or 3001, do not open browsers, do not commit to git.
- When patching by string replacement never append a `// comment` to the end of a single-line `if (...) { ... }`.

## Round 4 (as built; the design is docs/ROUND4.md)
- Six fighters (`ctx.maxF = 6`); hit masks `1 << (num & 15)`. Settings `{ mode, bots: 0..5 | 'fill4' | 'fill6', skill, finishers }`; `match.decisive(id)`.
- Snapshot adds `rg` (rounded f.rage), `s[17]` status.rage, `s[18]` fin, `s[19]` finv (seconds), `fk` (attacker's ELEMENTS index on a finisher victim), `seat` (rider seat height). Act names up to 16 chars (awaken, finA, finV, em_*, breaker, launcher, sig_<el>, smash1/2, flurry, airstrike, meteor, ram, ride). Match snapshots carry `rs` (round-start counter): every client calls `ctx.spells.clear()` when it changes, which also resets `arena.destruct`.
- Cast keys: `melee {n 0..15, cn}`, `rage`, `wrath {targets: [{v, tx..tz, sx..sz}]}`, finisher `fin` / `fack`. A remote fighter counts as raging only inside `EL[el].rage.time` + 1 s of an awakening ('rage' cast) the receiver accepted; status.rage alone is not trusted. Wrath strikes: at most `wrath.n` per window of 0.8 x `wrath.gap` (slack for network jitter). Mutual finishers within 1 s: only the higher id's request is accepted.
- Wrath credit: `f.onDealt(d, k)` (+dealt x d, +ender when blow k is an ender that landed), `f.onKill()` (+ko), `f.gainRage(v)`. Local victims credit in player.js; remote victims are credited by spells.js from the melee receipt / shot 'hit' message, and a knock-out of that victim within 2 s of the blow.
- A finisher victim keeps act `finV` (and finv, fk) after the knock-out until `finisher.dur`, then `dead`.
- Melee receipt `'hit' {mh: 1, sid, f, by, v, k, cn, d, bst, x, y, z}`; hit events carry `by`, `cn` (this victim's count INCLUDING this hit), `d`.
- `arena.destruct` (destruct.js): `list, hit, ignite, impulse, rubble, state, apply, reset, update`; host clash `bk = [id, dmg, ix, iy, iz, dx, dz, elIndex]`, `'topple'`, `'ignite'` (a host burn zone carrying `pid`: it never hits its own prop). `arena.flames`, water/ice and destruct rubble are wrath sources (fallbacks when absent).
- Mounts: zones `airavata` / `buffalo` attached to the rider; vfx sets `f.seat`; main.js raises the play camera by the seat while act is `ride`.
- Cinematics: `createCine(ctx)` -> `{ play('finisher'|'awaken', a, b), active, update(dt, cam), stop() }`; `hud.cine(on)` letterbox (hides #hud, #card, #toast); `hud.cutscene(url) -> Promise<boolean>`.
- Input: `inp.rage` (V or L3+R3), `inp.emote` / `inp.emoteN` (-1 none, -2 closed by the menu: play nothing).

## Round 6 (playtest fixes)
- **Warm-up has no sides:** `match.teamOf(f)` returns `f.num` while `phase === 'warmup'` and `round === 0`. (Before, the mode stayed `autoMode(1) = 'trial'` through the warm-up, which put every bot on team 1 against the people.) `start()` sets round 1 before it places anyone, so a match's own teams are used for spawns.
- **Practice meters (player.js `PRACTICE {ult 25, rage 25, focus 60}` per s):** people only, warm-up only. When the phase leaves warm-up the meters the practice filled are emptied (`f.ult = 0`, `f.rage = 0` unless wrath is running), so a person never starts a match ahead of the bots.
- **Bot focus registry:** `ctx.botFocus` (WeakMap fighter -> foe or null), written by each bot after every target choice and when it goes for a finisher. `pressureOn(q)` counts registered bots on q, and people facing q (within ~20 degrees, 20 m). Foe cost `GANG_COST = [0, 6, 18, 32, 46]` m for 0..4+ others. A bot only rushes a finishable foe nobody else is already on (or its own target).
- **Finisher pair constraint (fighter.js `PAIR`, `LIFT 0.35`, `COLLAR 0.11`, `NECK_OK 0.12`):** main.js passes `s.partner = partnerPts(f)` (the partner's bone points from the previous frame: neck = throat, head, chest, hips, handL, handR, root, yaw, tip) and stores `f.pp = f.model.pts(f.pp)` after the model loop. Remote copies work the same way from the snapshot status (fin, finv, hold, held). vfx.js draws finishers in the same key time as the bodies (`FIN_BEAT`, `finKeyT`).
- **Exposure (one owner, quality.js):** scene-linear HDR -> pre-bloom meter (64x36 log-luminance, async readback every 6 frames, median of 5) -> bloom (threshold 1.45 / exposure) -> grade (highlight gamut compression) -> OutputPass (Neutral tone map, sRGB). quality.js writes `renderer.toneMappingExposure` every frame: no other file may set it. `arena.exposure` (optional, default 1) is a multiplier after the meter (Naraka 1.2). `scene.userData.fxCap = 3 / exposure`, published for effects (vfx.js does not read it yet). `pipe.exposure {ev, target, key, on, value}`, `pipe.settleExposure()`.
- **Tiers:** `CFG` exported from quality.js. Only the scene pass is multisampled (MSAA 2 on every tier above Low); effect passes are created once and kept across `setTier`; shaders of the other tiers are compiled ahead in the background.
- **Controller test:** `hud.padTest(on)`, `hud.padTest.isOpen()`; menu row order Resume, Volume, Effects, Quality, Move list, Match settings, Controller test, Leave. While the menu is open the game input is zeroed (Triangle there lights the box, it does not cast).
- **Refusal toasts:** player.js calls `ctx.hud.toast(text, 1)` for the local person only (texts in docs/ROUND4.md wording: "Ultimate not ready: N%", "Wrath not ready: N%", "<power>: cooling down N s", "Not enough focus: <power> needs N", ...).

