// FOURFOLD — the four kits as data. Numbers follow docs/DESIGN.md; the lead's controller reads
// name/cd/cost/windup/recover/anim/charge/range/self, spells.js reads the rest.
// Arrays indexed by pow ([unused, pow1, pow2, pow3]).

export const ELEMENTS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
export const BEATS = { water: 'fire', fire: 'wind', wind: 'earth', earth: 'water', storm: 'water', shade: 'storm' };
export const SLOTS = ['primary', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4'];

const fire = {
  name: 'Fire', color: '#ff6a1c', glow: 0xff6a1c,
  primary: { name: 'Ember Jabs', desc: 'Quick fire bolts; up close it becomes a four-blow burning martial string.', cd: 0.3, cost: 4, windup: 0.08, recover: 0.1, anim: ['jabL', 'jabR', 'kick'],
    kind: 'bolt', speed: 36, dmg: 5, dmg3: 7, r: 0.26, life: 1.9, kb: 1.5, status: { burn: 1.2 } },
  heavy: { name: 'Flare Lance', desc: 'Hold to charge a piercing spear of flame; fully charged it explodes.', cd: 0.8, cost: 16, cost3: 28, windup: 0.12, recover: 0.3, anim: 'throw', charge: { t2: 0.25, t3: 1.0 },
    kind: 'lance', speed: 44, dmg: [0, 10, 15, 24], r: [0, 0.28, 0.42, 0.62], life: 1.6, kb: [0, 3, 5, 8],
    splash: [0, 0, 0, 3], splashDmg: [0, 0, 0, 12], status: [null, { burn: 2 }, { burn: 2 }, { burn: 3 }] },
  shape: { name: 'Fire Line', desc: 'Draws a burning wall across the ground that scorches anyone crossing it.', cd: 6, cost: 25, windup: 0.3, recover: 0.3, anim: 'sweep', range: 28,
    len: 7, h: 3, life: 5, halfW: 0.6, dmg: 6, status: { burn: 1.5 } },
  move: { name: 'Jet Step', desc: 'A rocket dash that leaves a trail of burning ground behind you.', cd: 4, cost: 18, windup: 0, recover: 0.1, anim: 'dash',
    self: { type: 'jet', speed: 34, dur: 0.35, steer: 0, air: true }, trailLife: 1.5, trailR: 1.2, dot: 1, status: { burn: 1 } },
  special: { name: 'Cinder Ring', desc: 'A ring of fire bursts out around you; jump over it to dodge.', cd: 9, cost: 30, windup: 0.4, recover: 0.35, anim: 'stomp',
    radius: 6, grow: 0.45, dmg: 10, kb: 9, status: { burn: 1.5 } },
  ult: { name: 'Sunfall', desc: 'Leap up and call a meteor down on the aim point.', cd: 1, cost: 0, windup: 0.5, recover: 0.6, anim: 'leap', range: 40,
    self: { type: 'leap', speed: 5, dur: 0.7, steer: 0.3, air: true, vy: 12 },
    delay: 0.9, radius: 6, dmg: 45, kb: 12, ky: 6, groundLife: 4, groundR: 5, status: { burn: 3 } },
  t1: { name: 'Fire Tornado', desc: 'A burning vortex travels forward, pulling foes in and lifting them through the flames.',
    cd: 10, cost: 30, windup: 0.35, recover: 0.35, anim: 'spin', dist: 16, dur: 3.2, radius: 2.4, h: 7, dmg: 2, status: { burn: 2 } },
  t2: { name: 'Flame Pillars', desc: 'Five fire geysers erupt one after another in a line ahead of you.',
    cd: 8, cost: 26, windup: 0.3, recover: 0.3, anim: 'raise', n: 5, first: 3, gap: 2.2, delay: 0.3, every: 0.14, radius: 1.3, dmg: 14, ky: 9, status: { burn: 2 } },
  t3: { name: 'Phoenix Dive', desc: 'Leap in a burning arc to the aim point and crash down in an explosion.',
    cd: 11, cost: 30, windup: 0.15, recover: 0.4, anim: 'leap', range: 18, self: { type: 'dive', speed: 18, dur: 0.9, steer: 0.3, air: true, vy: 13 },
    radius: 4.5, dmg: 26, kb: 11, ky: 6, groundR: 3, groundLife: 3, status: { burn: 2 } },
  t4: { name: 'Blaze Aura', desc: 'Your fists burn for 6 s: harder blows, a scorching aura and faster feet.',
    cd: 16, cost: 28, windup: 0.25, recover: 0.2, anim: 'buff', dur: 6, radius: 2.6, dmg: 1.25, melee: 1.5, speed: 1.15, status: { burn: 1 } },
  fly: { name: 'Jet Flight', desc: 'Hold Jump in the air to fly on jets of fire.', speed: 12, climb: 9, drain: 11, hoverDrain: 6, ceiling: 12 },
  grab: { name: 'Burning Hurl', desc: 'Grab a foe and hurl him away in flames; the burst burns anyone near.',
    dmg: 12, speed: 18, up: 6, status: { burn: 3 }, splash: 3, splashDmg: 8, down: 0.7 },
};

const water = {
  name: 'Water', color: '#2a9df4', glow: 0x2a9df4,
  primary: { name: 'Tide Darts', desc: 'Fast water darts that soak; close in, a four-blow flowing string.', cd: 0.28, cost: 4, windup: 0.08, recover: 0.1, anim: ['jabL', 'jabR', 'palm'],
    kind: 'bolt', speed: 42, dmg: 8, dmg3: 11, r: 0.34, life: 1.8, kb: 2, status: { wet: 1 } },
  heavy: { name: 'Tidal Orb', desc: 'Hold to charge a heavy orb of water; fully charged it freezes.', cd: 0.9, cost: 16, cost3: 28, windup: 0.12, recover: 0.3, anim: 'palm', charge: { t2: 0.25, t3: 1.0 },
    kind: 'orb', speed: 40, dmg: [0, 12, 20, 28], r: [0, 0.45, 0.7, 1.0], life: 2.0, kb: [0, 4, 8, 9],
    splash: [0, 0, 0, 0], splashDmg: [0, 0, 0, 0], status: [null, { wet: 1 }, { wet: 2 }, { freeze: 1.7, wet: 1 }] },
  shape: { name: 'Ice Wall', desc: 'Raises a wall of ice for cover; fire melts it into a slick.', cd: 6, cost: 25, windup: 0.3, recover: 0.3, anim: 'raise', range: 25,
    w: 6, h: 3.5, thick: 1.0, hp: 60, life: 8 },
  move: { name: 'Wave Ride', desc: 'Surf forward on a wave that leaves slippery water behind.', cd: 4, cost: 18, windup: 0, recover: 0.15, anim: 'surf',
    self: { type: 'surf', speed: 20, dur: 1, steer: 0.8, air: false }, slickLife: 3, slickR: 1.6, slow: 0.7 },
  special: { name: 'Geyser', desc: 'A water spout erupts under the aim point and throws foes up.', cd: 7, cost: 26, windup: 0.35, recover: 0.3, anim: 'raise', range: 30,
    delay: 0.45, radius: 2.7, dmg: 22, ky: 13, status: { wet: 2 } },
  ult: { name: 'Deluge', desc: 'A huge wave rolls forward and sweeps everyone away.', cd: 1, cost: 0, windup: 0.5, recover: 0.6, anim: 'palm',
    width: 12, dist: 26, speed: 16, h: 3.5, dmg: 35, kb: 14, status: { wet: 3 } },
  t1: { name: 'Frost Stair', desc: 'An ice staircase rises toward the aim; anyone can run up it, fire melts it.',
    cd: 9, cost: 24, windup: 0.3, recover: 0.3, anim: 'raise', range: 12, steps: 8, rise: 0.4, w: 2, depth: 1, hp: 40, life: 10 },
  t2: { name: 'Ice Spikes', desc: 'A row of ice spikes erupts forward and leaves spikes behind as cover.',
    cd: 8, cost: 26, windup: 0.3, recover: 0.3, anim: 'sweep', n: 6, len: 12, delay: 0.15, every: 0.12, radius: 1.2, dmg: 12, ky: 5, status: { wet: 2 },
    piece: [1, 1.8, 1], pieceHp: 30, pieceLife: 5, keep: [1, 3, 5] },
  t3: { name: 'Riptide', desc: 'A water whip lashes a cone ahead and drags foes toward you.',
    cd: 9, cost: 22, windup: 0.25, recover: 0.3, anim: 'whip', reach: 12, cone: 40, grow: 0.35, dmg: 10, kb: -15, ky: 2, status: { wet: 1 } },
  t4: { name: 'Healing Rain', desc: 'Rain at the aim point heals you and allies, puts out fire and soaks foes.',
    cd: 20, cost: 35, windup: 0.4, recover: 0.3, anim: 'channel', range: 20, radius: 5, h: 8, dur: 6, heal: 1.5, status: { wet: 1 } },
  fly: { name: 'Waterspout', desc: 'Hold Jump in the air to ride a column of water.', speed: 7, climb: 8, drain: 10, hoverDrain: 5, ceiling: 12 },
  grab: { name: 'Frozen Slam', desc: 'Grab a foe and slam him away soaked; a chilled foe freezes solid.',
    dmg: 12, speed: 16, up: 5, status: { wet: 3 }, freeze: 1.5, down: 0.7 },
};

const earth = {
  name: 'Earth', color: '#c9a15a', glow: 0xc9a15a,
  primary: { name: 'Stone Shards', desc: 'Heavy rock shards; up close, a four-blow crushing string.', cd: 0.36, cost: 6, windup: 0.12, recover: 0.16, anim: ['jabL', 'jabR', 'slam'],
    kind: 'bolt', speed: 33, dmg: 11, dmg3: 15, r: 0.34, life: 2.2, kb: 5, status: null },
  heavy: { name: 'Boulder', desc: 'Hold to charge, then lob a boulder in an arc; smashes walls.', cd: 1.0, cost: 16, cost3: 28, windup: 0.12, recover: 0.35, anim: 'throw', charge: { t2: 0.25, t3: 1.0 },
    kind: 'boulder', speed: 30, dmg: [0, 14, 22, 34], r: [0, 0.45, 0.6, 0.85], life: 4, kb: [0, 6, 8, 12],
    splash: [0, 0, 2, 3], splashDmg: [0, 0, 6, 12], status: [null, null, null, { down: 0.8 }], vsBuild: 3 },
  shape: { name: 'Stone Raise', desc: 'Raises a stone wall, a pillar under your feet, or launches a foe from below.', cd: 6, cost: 25, windup: 0.3, recover: 0.3, anim: 'raise', range: 25,
    w: 6, h: 3.5, thick: 1.2, hp: 120, life: 12, selfR: 1.6, pillarW: 1.6, pillarH: 5, launchH: 2.2, launchLife: 6, launchDmg: 10, launchKy: 12 },
  move: { name: 'Rock Slide', desc: 'Charge forward on sliding rock, ramming anyone in the way.', cd: 4, cost: 18, windup: 0, recover: 0.15, anim: 'surf',
    self: { type: 'slide', speed: 16, dur: 1.1, steer: 0.4, air: false }, dmg: 12, kb: 10, ramR: 1.3 },
  special: { name: 'Quake Stomp', desc: 'A stomp sends a shock cone forward that stuns grounded foes.', cd: 9, cost: 30, windup: 0.4, recover: 0.4, anim: 'stomp',
    reach: 10, cone: 60, grow: 0.5, dmg: 12, kb: 5, status: { stun: 0.4 } },
  ult: { name: 'Colossus Fist', desc: 'A giant stone fist crashes down on the aim point and stays as cover.', cd: 1, cost: 0, windup: 0.5, recover: 0.6, anim: 'slam', range: 35,
    delay: 0.8, radius: 3, dmg: 50, ky: 15, rock: 2.6, rockHp: 150, rockLife: 15 },
  t1: { name: 'Stone Stair', desc: 'A stone staircase rises toward the aim: high ground and cover.',
    cd: 9, cost: 24, windup: 0.3, recover: 0.3, anim: 'raise', range: 12, steps: 8, rise: 0.4, w: 2, depth: 1, hp: 90, life: 14 },
  t2: { name: 'Fissure', desc: 'The ground splits forward in eruptions that launch foes and leave rock stubs.',
    cd: 9, cost: 26, windup: 0.35, recover: 0.35, anim: 'slam', n: 6, len: 14, delay: 0.15, every: 0.12, radius: 1.3, dmg: 13, ky: 10, status: { stun: 0.3 },
    piece: [1.2, 1.4, 1.2], pieceHp: 60, pieceLife: 8, keep: [1, 4] },
  t3: { name: 'Rock Barrage', desc: 'Three boulders rise beside you and fly at the aim point one after another.',
    cd: 10, cost: 28, windup: 0.3, recover: 0.35, anim: 'throw', range: 40, n: 3, wait: 0.3, every: 0.18, side: 1.3, lift: 2.4,
    r: 0.55, life: 4, dmg: 16, kb: 8, splash: 2, splashDmg: 6, vsBuild: 3 },
  t4: { name: 'Stone Skin', desc: 'For 6 s: a third less damage, no stagger, grabs fail and blows hit harder, but slower.',
    cd: 20, cost: 30, windup: 0.3, recover: 0.2, anim: 'buff', dur: 6, dmgTaken: 0.65, push: 0.3, melee: 1.15, speed: 0.85 },
  fly: { name: 'Stone Disc', desc: 'Hold Jump in the air to stand on a floating stone slab.', speed: 6.5, climb: 4, drain: 8, hoverDrain: 4, ceiling: 6 },
  grab: { name: 'Earth Slam', desc: 'Grab a foe and slam him into the ground; the quake hurts anyone near.',
    dmg: 20, speed: 0, up: -8, status: null, splash: 3, splashDmg: 6, down: 1.0, slam: true },
};

const wind = {
  name: 'Wind', color: '#b8f2d8', glow: 0xb8f2d8,
  primary: { name: 'Air Slashes', desc: 'Fast cutting gusts; up close, a four-blow whirling string.', cd: 0.3, cost: 4, windup: 0.08, recover: 0.1, anim: ['jabL', 'jabR', 'spin'],
    kind: 'slash', speed: 46, dmg: 6, dmg3: 9, r: 0.3, life: 1.4, kb: 4, status: null },
  heavy: { name: 'Gale Burst', desc: 'Hold to charge a blast of wind that hurls foes far away.', cd: 0.8, cost: 16, cost3: 28, windup: 0.12, recover: 0.3, anim: 'palm', charge: { t2: 0.25, t3: 1.0 },
    kind: 'gust', speed: 34, dmg: [0, 8, 12, 18], r: [0, 0.6, 0.9, 1.3], life: 1.6, kb: [0, 8, 14, 22],
    splash: [0, 0, 0, 0], splashDmg: [0, 0, 0, 0], status: [null, null, null, null] },
  shape: { name: 'Updraft', desc: 'A column of rising air that lifts anyone standing in it.', cd: 6, cost: 25, windup: 0.3, recover: 0.3, anim: 'raise', range: 28,
    radius: 2.2, h: 9, life: 7, lift: 46 },
  move: { name: 'Tailwind', desc: 'A very fast dash with two charges, usable in the air.', cd: 4, cost: 18, windup: 0, recover: 0.05, anim: 'dash',
    self: { type: 'dash', speed: 52, dur: 0.25, steer: 0, air: true, charges: 2 } },
  special: { name: 'Cyclone', desc: 'A spinning cyclone travels forward, pulling foes in and lifting them.', cd: 9, cost: 30, windup: 0.4, recover: 0.35, anim: 'spin',
    dist: 14, dur: 3, radius: 2.4, h: 6, dps: 6, pull: 22, lift: 40 },
  ult: { name: 'Tempest', desc: 'A storm at the aim point drags everyone in, then blasts them out.', cd: 1, cost: 0, windup: 0.5, recover: 0.6, anim: 'channel', range: 35,
    dur: 4, radius: 9, h: 8, pull: 24, dmg: 30, kb: 24, ky: 8 },
  t1: { name: 'Vacuum', desc: 'An implosion at the aim point sucks everyone nearby into its centre.',
    cd: 10, cost: 24, windup: 0.3, recover: 0.3, anim: 'palm', range: 22, delay: 0.35, radius: 6, dmg: 8, pull: 14, ky: 3 },
  t2: { name: 'Blade Fan', desc: 'Five air blades fly out in a fan.',
    cd: 6, cost: 20, windup: 0.2, recover: 0.25, anim: 'fan', n: 5, fan: 40, speed: 40, r: 0.3, life: 1.0, dmg: 9, kb: 5 },
  t3: { name: 'Whirlwind Kick', desc: 'Spin forward kicking everything on the path; shots that touch you bounce back.',
    cd: 9, cost: 24, windup: 0.1, recover: 0.25, anim: 'whirl', self: { type: 'spin', speed: 14, dur: 0.5, steer: 0.2, air: true },
    radius: 1.4, dmg: 14, kb: 12, ky: 6 },
  t4: { name: 'Zephyr Veil', desc: 'For 4 s shots that hit you turn back, you run faster and get one more air jump.',
    cd: 14, cost: 26, windup: 0.25, recover: 0.2, anim: 'buff', dur: 4, speed: 1.2, jumps: 1 },
  fly: { name: 'Soar', desc: 'Hold Jump in the air to soar on the wind; the best flier.', speed: 10, climb: 8, drain: 6, hoverDrain: 3, ceiling: 12 },
  grab: { name: 'Sky Toss', desc: 'Grab a foe and toss him high into the sky: the ring-out tool.',
    dmg: 14, speed: 20, up: 14, status: null, down: 0.7 },
};

// Indra, king of the devas: the vajra, the storm cloud, Airavata. Lightning (el 'storm') conducts: x1.25 on a wet or chilled target.
const storm = {
  name: 'Storm', color: '#ffd84a', glow: 0xffd84a, core: '#efe4ff', accent: '#3a5cc8',
  primary: { name: 'Spark Bolts', desc: 'Fast lightning darts; every third one jumps to a second foe. Up close, the vajra as a mace.', cd: 0.3, cost: 4, windup: 0.08, recover: 0.1, anim: ['jabL', 'jabR', 'throw'],
    kind: 'bolt', speed: 60, dmg: 6, dmg3: 8, r: 0.24, life: 1.2, kb: 1.5, status: null, jump: 4, jumpR: 6 },
  heavy: { name: 'Vajra Throw', desc: 'Hold to charge and hurl the thunderbolt; fully charged it stuns and arcs to one more foe.', cd: 0.9, cost: 16, cost3: 28, windup: 0.12, recover: 0.3, anim: 'throw', charge: { t2: 0.25, t3: 1.0 },
    kind: 'vajra', speed: 50, dmg: [0, 12, 18, 26], r: [0, 0.3, 0.38, 0.5], life: 1.4, kb: [0, 3, 5, 7],
    splash: [0, 0, 0, 0], splashDmg: [0, 0, 0, 0], status: [null, null, null, { stun: 0.6 }], jump: [0, 0, 0, 13], jumpR: 8 },
  shape: { name: 'Storm Cloud', desc: 'A thundercloud over the aim point strikes one foe under it every second and soaks them with rain.', cd: 7, cost: 25, windup: 0.3, recover: 0.3, anim: 'raise', range: 30,
    radius: 4, h: 6, life: 7, dmg: 7, soak: 2, status: { wet: 1 } },
  move: { name: 'Lightning Step', desc: 'Blink up to 12 m along the aim in a flash; sparks burst at both ends.', cd: 6, cost: 20, windup: 0, recover: 0.1, anim: 'blink', range: 12,
    self: { type: 'blink', dist: 12, speed: 0, dur: 0, steer: 0, air: true }, radius: 2, dmg: 5, kb: 3, ky: 2 },
  special: { name: 'Thunderclap', desc: 'A shock ring bursts out around you and stuns everyone it reaches.', cd: 11, cost: 30, windup: 0.35, recover: 0.35, anim: 'stomp',
    radius: 6, grow: 0.3, dmg: 10, kb: 6, status: { stun: 0.3 } },
  ult: { name: "Airavata's Charge", desc: 'Indra rides the white elephant Airavata, wreathed in lightning, trampling everyone in the way.', cd: 1, cost: 0, windup: 0.5, recover: 0.6, anim: 'ride',
    self: { type: 'ride', speed: 20, dur: 1.5, steer: 0.5, air: false }, radius: 2.6, dmg: 40, kb: 16, ky: 5 },
  t1: { name: 'Chain Lightning', desc: 'A bolt strikes the foe under the crosshair and jumps to two more nearby.',
    cd: 10, cost: 24, windup: 0.2, recover: 0.3, anim: 'palm', reach: 20, aimR: 2, jumpR: 8, dmg: [11, 8, 5] },
  t2: { name: 'Rainbow Bow', desc: 'Indra\'s bow looses three prismatic arrows in a tight spread.',
    cd: 7, cost: 22, windup: 0.25, recover: 0.3, anim: 'bow', n: 3, fan: 8, speed: 55, g: 8, r: 0.25, life: 1.6, dmg: 9, kb: 4 },
  t3: { name: 'Thunder Drop', desc: 'Vanish into the sky and come down on the aim point as a lightning strike.',
    cd: 11, cost: 30, windup: 0.15, recover: 0.4, anim: 'leap', range: 16, self: { type: 'dive', speed: 18, dur: 0.9, steer: 0.3, air: true, vy: 13 },
    radius: 4, dmg: 24, kb: 8, ky: 5, status: { stun: 0.4 } },
  t4: { name: 'Storm Mantle', desc: 'For 6 s whoever strikes you is shocked, your blows chain to a second foe and you run faster.',
    cd: 18, cost: 28, windup: 0.25, recover: 0.2, anim: 'buff', dur: 6, shock: 3, shockStun: 0.1, chain: 3, chainR: 6, speed: 1.1 },
  fly: { name: 'Cloud Ride', desc: 'Hold Jump in the air to ride a small storm cloud.', speed: 9, climb: 7, drain: 8, hoverDrain: 4, ceiling: 12 },
  grab: { name: 'Thunder Grip', desc: 'Grab a foe, shock him stiff and hurl him away.',
    dmg: 13, speed: 16, up: 6, status: { stun: 0.4 }, down: 0.7 },
};

// Yama, Dharmaraja: the danda of judgment and the pasha. Slow, heavy, marks (+20% damage taken), binds and drains.
const shade = {
  name: 'Shade', color: '#7a3cff', glow: 0x7a3cff, core: '#efe6d0', accent: '#c41e3a',
  primary: { name: 'Danda Strikes', desc: 'Heavy bolts of force from the staff; up close, staff blows with a long reach.', cd: 0.36, cost: 5, windup: 0.1, recover: 0.14, anim: ['staffL', 'staffR', 'staffSpin'],
    kind: 'bolt', speed: 44, dmg: 10, dmg3: 14, r: 0.36, life: 1.8, kb: 4, status: null },
  heavy: { name: 'Kaladanda', desc: 'Hold to charge and hurl the staff of judgment; fully charged it marks the target.', cd: 1.0, cost: 16, cost3: 28, windup: 0.14, recover: 0.35, anim: 'throw', charge: { t2: 0.25, t3: 1.0 },
    kind: 'danda', speed: 40, dmg: [0, 14, 22, 32], r: [0, 0.35, 0.45, 0.6], life: 1.6, kb: [0, 4, 6, 9],
    splash: [0, 0, 0, 0], splashDmg: [0, 0, 0, 0], status: [null, null, null, { mark: 5 }] },
  shape: { name: 'Gate of Naraka', desc: 'A dark stone gate rises at the aim point; grasping shadows slow foes near it.', cd: 7, cost: 25, windup: 0.3, recover: 0.3, anim: 'raise', range: 25,
    w: 6, h: 3.5, thick: 1.0, hp: 110, life: 9, near: 3, slow: 0.55 },
  move: { name: 'Shadow Walk', desc: 'Sink into your shadow and glide 10 m, untouchable, through fighters but not walls.', cd: 4.5, cost: 18, windup: 0, recover: 0.1, anim: 'blink',
    self: { type: 'shadow', speed: 22.2, dur: 0.45, steer: 0, air: false, inv: true, through: true } },
  special: { name: 'Pasha', desc: 'Throw the noose: the first foe it catches is bound in place and dragged to you.', cd: 9, cost: 28, windup: 0.3, recover: 0.3, anim: 'noose',
    reach: 16, speed: 40, r: 0.45, dmg: 10, kb: -15.6, status: { root: 1.5 } },
  ult: { name: 'Final Judgment', desc: 'The wheel of dharma turns over the aim point; every foe inside is judged by the health he has lost.', cd: 1, cost: 0, windup: 0.5, recover: 0.6, anim: 'slam', range: 30,
    delay: 1, radius: 7, dmg: 28, missing: 0.25, status: { mark: 5 } },
  t1: { name: 'Soul Drain', desc: 'Channel on the foe in front of you: his life flows to you while you hold it.',
    cd: 10, cost: 26, windup: 0.15, recover: 0.2, anim: 'drain', dur: 1.5, reach: 12, cone: 30, dmg: 6, heal: 0.5 },
  t2: { name: 'Karma Mirror', desc: 'For 4 s, part of every blow you take falls back on whoever dealt it.',
    cd: 14, cost: 26, windup: 0.2, recover: 0.2, anim: 'buff', dur: 5, share: 0.5 },
  t3: { name: 'Buffalo Charge', desc: 'Ride your spectral buffalo forward, ramming everyone in the way.',
    cd: 10, cost: 26, windup: 0.15, recover: 0.2, anim: 'ride', self: { type: 'ride', speed: 18, dur: 1.2, steer: 0.6, air: false }, radius: 1.5, dmg: 16, kb: 12, ky: 4 },
  t4: { name: "Death's Shroud", desc: 'A dome of darkness: foes inside are blinded and wither, you are restored.',
    cd: 18, cost: 32, windup: 0.35, recover: 0.3, anim: 'channel', radius: 5, h: 4, dur: 6, dps: 4, heal: 3 },
  fly: { name: 'Shade Drift', desc: 'Hold Jump in the air to drift as a shadow.', speed: 8, climb: 6, drain: 9, hoverDrain: 5, ceiling: 12 },
  grab: { name: 'Grip of Judgment', desc: 'Grab a foe, judge him (marked) and cast him away; you are restored a little.',
    dmg: 14, speed: 15, up: 5, status: { mark: 5 }, heal: 8, down: 0.7 },
};

export const EL = { fire, water, earth, wind, storm, shade };
export const MAXHP = 100;          // Final Judgment reads the health a victim is missing
export const FIN_HP = 20;          // at or below this a foe can be finished (docs/ROUND4.md section 4)
// cast keys beside SLOTS: the awakening ring and the wrath strikes (spells.cast(f, 'rage' | 'wrath', o))
export const CAST_KEYS = ['rage', 'wrath'];

// ---- round 4: signature enders, wrath, finishers, emotes (docs/ROUND4.md sections 2..5) ----
// sig: the L L L H ender (MELEE k 9). radius > 0 hits everyone in front within it (Tidal Crash), else the blow's reach.
// rage: the awakening (act 'awaken'): a shock ring, then status.rage = time seconds. wrath: the realm answering, one
// cast every `every` s carrying a strike at each of the n nearest foes within reach; src = how far its source may be
// from the target. finisher: dur seconds, the knock-out at hit seconds. emotes: four acts each.
const RAGE = { act: 'awaken', dur: 0.9, radius: 7, grow: 0.35, dmg: 10, kb: 12, ky: 4, time: 12, need: 100, dealt: 1.3, taken: 0.7 };
const WRATH = { every: 3, n: 2, reach: 28, gap: 1.2 };      // 4 strikes in 12 s of wrath: about a third of a health bar if every one lands
const emotes = (sign, signDesc) => [
  { id: 'pranam', name: 'Pranam', desc: 'Folded hands and a bow; the halo flares.', act: 'em_pranam', dur: 2.2, loop: false },
  { id: 'dhyana', name: 'Dhyana', desc: 'Seated in the air in meditation; the mandala turns.', act: 'em_dhyana', dur: 4, loop: true },
  { id: 'shankha', name: 'Shankha', desc: 'Blows the conch: a ring of sound.', act: 'em_shankha', dur: 2.4, loop: false },
  { id: 'sign', name: sign, desc: signDesc, act: 'em_sign', dur: 3.2, loop: false },
];
const R4 = {
  fire: {
    sig: { name: 'Agneya Burst', desc: 'A flame uppercut and a pillar of fire under the foe.', act: 'sig_fire', dmg: 16, kb: 3, ky: 12, radius: 0, status: { burn: 2 } },
    rage: { name: 'Awakening of Agni' },
    wrath: { name: 'Tongues of Agni', desc: 'Fire serpents leap from the flames of the realm at your foes.', kind: 'serpent', src: 40, speed: 30, turn: 6, r: 0.5, life: 2.4, dmg: 7, kb: 3, status: { burn: 2 }, dim: 2 },
    finisher: { name: 'Agni Pariksha', desc: 'The trial by fire: seized by the throat, taken by a pillar of sacrificial flame.', dur: 3.0, hit: 2.2 },
    emotes: emotes('Yajna', 'Kneels at a havan fire; an offering, and seven tongues leap.'),
  },
  water: {
    sig: { name: 'Tidal Crash', desc: 'A wave through everyone in front.', act: 'sig_water', dmg: 14, kb: 9, ky: 3, radius: 4, status: { wet: 2, chill: 1 } },
    rage: { name: 'Awakening of Varuna' },
    wrath: { name: 'Tide', desc: 'Waterspouts burst under your foes; rain falls over the whole realm.', kind: 'spout', src: 45, delay: 0.5, radius: 2, h: 6, life: 1.3, dmg: 7, ky: 9, status: { wet: 2 }, rain: 3, rainWet: 1 },
    finisher: { name: 'Varuna Pasha', desc: 'A noose of water, a sphere that freezes, and the shell of ice shatters.', dur: 3.2, hit: 2.5 },
    emotes: emotes('Makara', 'His makara, made of water, circles and leaps.'),
  },
  earth: {
    sig: { name: 'Mountain Fall', desc: 'A boulder brought down overhead.', act: 'sig_earth', dmg: 18, kb: 5, ky: 2, radius: 0, status: { stun: 0.5 } },
    rage: { name: 'Awakening of Bhumi' },
    wrath: { name: 'Avalanche', desc: 'Rocks tear loose from the rubble and are hurled at your foes.', kind: 'rubble', src: 25, rocks: 2, wait: 0.3, stagger: 0.15, r: 0.55, life: 4, dmg: 4, kb: 6 },
    finisher: { name: 'Bhu Samadhi', desc: 'Taken by the earth: stone hands draw the foe down and two slabs close.', dur: 3.0, hit: 2.3 },
    emotes: emotes('Vasundhara', 'Touches the earth: grass, flowers and a sapling rise.'),
  },
  wind: {
    sig: { name: 'Hundred Palms', desc: 'Six fast palms, then a cyclone that carries the foe up.', act: 'sig_wind', dmg: 15, kb: 4, ky: 15, radius: 0, status: null },
    rage: { name: 'Awakening of Vayu' },
    wrath: { name: 'Twister', desc: 'Tornadoes chase your foes, pulling them in and throwing debris.', kind: 'twister', src: 0, radius: 2.2, h: 7, dur: 4, speed: 7, dps: 3, pull: 14, max: 3 },
    finisher: { name: 'Prana Hara', desc: 'The taker of breath: the breath drawn out, a cyclone lifts and drives the foe down.', dur: 3.0, hit: 2.4 },
    emotes: emotes('Pavana', 'Lifts into a seated spin; his antelope of wind runs a ring.'),
  },
  storm: {
    sig: { name: 'Vajra Verdict', desc: 'An overhead vajra blow and a bolt from the sky.', act: 'sig_storm', dmg: 16, kb: 5, ky: 2, radius: 0, status: { stun: 0.3 } },
    rage: { name: 'Awakening of Indra' },
    wrath: { name: 'Sky Father', desc: 'The sky darkens; a bolt strikes each foe a moment after a mark on the ground.', kind: 'skybolt', src: 0, delay: 0.45, radius: 1.6, life: 0.8, dmg: 7, status: { stun: 0.2 } },
    finisher: { name: 'Vajra Prahara', desc: 'The vajra drops the foe to the knees, fills with the sky and is driven down.', dur: 3.0, hit: 2.3 },
    emotes: emotes('Indradhanush', 'Raises the vajra: thunder, a rainbow, and Airavata trumpets behind him.'),
  },
  shade: {
    sig: { name: 'Sentence', desc: 'A staff sweep and an overhead blow that marks.', act: 'sig_shade', dmg: 16, kb: 5, ky: 2, radius: 0, status: { mark: 5 } },
    rage: { name: 'Awakening of Yama' },
    wrath: { name: 'Host of the Dead', desc: 'Yamadutas, messengers of Yama made of shadow, rise and seize your foes with the noose.', kind: 'preta', src: 0, delay: 0.6, radius: 1.4, life: 1.6, dmg: 6, status: { root: 0.8, mark: 3 } },
    finisher: { name: 'Yama Pasha', desc: 'The sentence: the noose, one sharp pull, the shining soul drawn out along the rope.', dur: 3.4, hit: 2.6 },
    emotes: emotes('Dharma Tula', 'The scales of judgment appear; the buffalo stands behind; the danda strikes the ground.'),
  },
};
for (const el of ELEMENTS) {
  const r = R4[el];
  EL[el].combo = { sig: r.sig };
  EL[el].rage = { ...RAGE, name: r.rage.name, desc: 'At full wrath (V, or L3 + R3): a shock ring and 12 s of wrath: harder blows, less damage taken, and the realm answers.' };
  EL[el].wrath = { ...WRATH, ...r.wrath };
  EL[el].finisher = r.finisher;
  EL[el].emotes = r.emotes;
}

// Hand-to-hand by move index k (docs/MOVES.md section 2). arc: full cone angle in degrees; reach in metres.
export const MELEE = [
  { name: 'Jab', act: 'jabL', dmg: 8, kb: 3, ky: 1, reach: 2.2, arc: 70 },
  { name: 'Cross', act: 'jabR', dmg: 9, kb: 4, ky: 1, reach: 2.2, arc: 70 },
  { name: 'Spin Kick', act: 'mkick', dmg: 11, kb: 7, ky: 2, reach: 2.2, arc: 100 },
  { name: 'Rising Finisher', act: 'upper', dmg: 13, kb: 4, ky: 11, reach: 2.2, arc: 70, finisher: true },
  { name: 'Dive Kick', act: 'airkick', dmg: 12, kb: 6, ky: -10, reach: 3, arc: 80, air: true, bounce: 5 },
  { name: 'Lunge', act: 'lunge', dmg: 12, kb: 10, ky: 2, reach: 2.6, arc: 70, lunge: 4, after: 0.35 },
  { name: 'Power Palm', act: 'ppalm', dmg: 15, kb: 14, ky: 3, reach: 2.2, arc: 70, finisher: true },
  // round 4 combo blows (docs/ROUND4.md section 2). breakGuard: seconds of stagger on a guarding foe (his guard drops);
  // launch: a rising blow the attacker may follow up; spike: straight down; dy: how far up or down a foe may be (default 1.6)
  { name: 'Breaker', act: 'breaker', dmg: 10, kb: 6, ky: 1, reach: 2.4, arc: 80, breakGuard: 0.5 },
  { name: 'Launcher', act: 'launcher', dmg: 11, kb: 1.5, ky: 13, reach: 2.2, arc: 70, launch: true },
  { name: 'Signature', act: 'signature', dmg: 16, kb: 6, ky: 3, reach: 2.4, arc: 90, finisher: true, sig: true },      // numbers per deva: EL[el].combo.sig
  { name: 'Smash', act: 'smash1', dmg: 10, kb: 4, ky: 1, reach: 2.2, arc: 70 },
  { name: 'Double Smash', act: 'smash2', dmg: 14, kb: 10, ky: 4, reach: 2.2, arc: 70, down: 0.8, finisher: true },
  { name: 'Flurry', act: 'flurry', dmg: 3, kb: 0.6, ky: 0.4, reach: 2.2, arc: 80, max: 8 },
  { name: 'Air Strike', act: 'airstrike', dmg: 7, kb: 1.5, ky: 6, reach: 2.6, arc: 90, dy: 2.6 },      // keeps both fighters aloft
  { name: 'Meteor', act: 'meteor', dmg: 13, kb: 1, ky: -16, reach: 3, arc: 90, air: true, spike: true, shock: { radius: 3, dmg: 6 } },
  { name: 'Ram', act: 'ram', dmg: 12, kb: 12, ky: 2, reach: 2.6, arc: 80, lunge: 4 },
  // round 8 kicks (docs/ROUND8-WEAPONS.md section 2): the foot's blows, never changed by the weapon. They are blows of the same table, so push, guard break,
  // hit events, the combo count and props all work as for the hand. kick: true marks them (weapons.js).
  { name: 'Front Kick', act: 'kfront', dmg: 7, kb: 8, ky: 1, reach: 2.0, arc: 70, kick: true },
  { name: 'Sweep', act: 'ksweep', dmg: 9, kb: 3, ky: 0, reach: 2.1, arc: 80, kick: true, down: 0.6, breakGuard: 0.2 },
  { name: 'Roundhouse', act: 'mkick', dmg: 12, kb: 11, ky: 2, reach: 2.2, arc: 100, kick: true },
  { name: 'Axe Kick', act: 'kaxe', dmg: 15, kb: 3, ky: -4, reach: 2.2, arc: 70, kick: true, finisher: true },
  { name: 'Side Kick', act: 'kside', dmg: 10, kb: 13, ky: 2, reach: 2.2, arc: 70, kick: true },
];
// strings for combo.js (L = Strike, H = Heavy tapped). seq '' never matches a press: the Flurry comes from mash() after
// L L L, the Ram from Heavy right after a dash; the controller finds those two by id.
export const COMBOS = [
  { id: 'chain', seq: 'LLLL', ctx: 'ground', k: 3, name: 'Chain', desc: 'Jab, cross, spin kick and the rising finisher.' },
  { id: 'breaker', seq: 'LH', ctx: 'ground', k: 7, name: 'Breaker', desc: 'A shoulder check that breaks a guard and staggers.' },
  { id: 'launcher', seq: 'LLH', ctx: 'ground', k: 8, name: 'Launcher', desc: 'A rising blow that launches; jump to follow the foe up.' },
  { id: 'signature', seq: 'LLLH', ctx: 'ground', k: 9, name: 'Signature', desc: "The deva's own ender." },
  { id: 'smash', seq: 'HH', ctx: 'ground', k: 11, name: 'Double Smash', desc: 'Two heavy palms; the second knocks down.' },
  { id: 'flurry', seq: '', ctx: 'ground', k: 12, mash: 3, name: 'Flurry', desc: 'Mash Strike after three blows: rapid blows, then the rising finisher.' },
  { id: 'air', seq: 'LL', ctx: 'air', k: 13, name: 'Air Strikes', desc: 'Two blows in the air that keep the foe aloft.' },
  { id: 'meteor', seq: 'H', ctx: 'air', k: 14, name: 'Meteor', desc: 'Spike the foe straight down; the ground shakes where he lands.' },
  { id: 'ram', seq: '', ctx: 'ground', k: 15, dash: true, name: 'Ram', desc: 'Dash, then Heavy: an armoured shoulder charge.' },
  // round 8: kick routes (token K = Kick)
  { id: 'kick', seq: 'K', ctx: 'ground', k: 16, name: 'Front Kick', desc: 'A quick kick that pushes the foe off you.' },
  { id: 'sweep', seq: 'LK', ctx: 'ground', k: 17, name: 'Sweep', desc: 'A low kick after a blow: knocks the foe down and slips under a guard.' },
  { id: 'round', seq: 'LLK', ctx: 'ground', k: 18, name: 'Roundhouse', desc: 'A big kick after two blows that throws the foe far.' },
  { id: 'axe', seq: 'LLLK', ctx: 'ground', k: 19, name: 'Axe Kick', desc: 'The heel comes down on the foe after three blows: a finisher that stuns.' },
  { id: 'side', seq: 'KK', ctx: 'ground', k: 20, name: 'Side Kick', desc: 'A second kick: a hard side kick that is a ring-out tool.' },
];
// element riders on every blow; finisher (k 3 and the power palm) replaces status, and ky on the rising finisher
export const MELEE_EL = {
  fire: { dmg: 1, kb: 1, status: { burn: 1 }, finisher: { status: { burn: 2 } } },
  water: { dmg: 1, kb: 1, status: { wet: 1 }, finisher: { status: { wet: 2 } } },
  earth: { dmg: 1.1, kb: 1, status: null, finisher: { status: { stun: 0.4 } } },
  wind: { dmg: 1, kb: 1, status: null, finisher: { ky: 15 } },      // kb was 1.3: the spin kick threw the foe out of reach of the 4th press (L L L H failed)
  storm: { dmg: 0.95, kb: 1, status: null, finisher: { status: { stun: 0.2 } } },
  shade: { dmg: 1.15, kb: 1, reach: 2.6, status: null, finisher: { status: { mark: 5 } } },      // the danda reaches further than a fist
};

// ---- small pure helpers (HUD, bots, controller) ----

// pow of a heavy held for `held` seconds (a tap still throws pow 2)
export function powOf(held, el) {
  const c = EL[el] && EL[el].heavy.charge;
  return c && held >= c.t3 ? 3 : 2;
}
// 0..1 progress toward pow 3 (for a charge bar)
export function chargeOf(held, el) {
  const c = EL[el] && EL[el].heavy.charge;
  return c ? Math.max(0, Math.min(1, held / c.t3)) : 0;
}
export function costOf(el, slot, pow = 2) {
  const a = EL[el] && EL[el][slot];
  if (!a) return 0;
  return slot === 'heavy' && pow >= 3 ? a.cost3 : a.cost;
}
// what a shot of this slot does: {speed, dmg, r} (n: string index for primary)
export function shotStats(el, slot, pow = 1, n = 0) {
  const a = EL[el] && EL[el][slot];
  if (!a || !a.kind) return null;
  if (slot === 'primary') return { speed: a.speed, dmg: n === 2 ? a.dmg3 : a.dmg, r: a.r };
  return { speed: a.speed, dmg: a.dmg[pow], r: a.r[pow] };
}
// the favoured element against another (+1 pow in a clash)
export const beats = (a, b) => BEATS[a] === b;
// effective pow of shot a against b
export const effPow = (elA, powA, elB) => powA + (BEATS[elA] === elB ? 1 : 0);
