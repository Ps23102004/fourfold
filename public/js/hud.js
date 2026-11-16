// public/js/hud.js — the DOM interface: lobby, in-game HUD, host panel, scoreboard, pause menu.
// All markup and CSS live in index.html; this module only looks elements up and writes to them.
// Rules kept here: text from players goes in with textContent only; update() writes a style or text
// only when its value changed; no allocations in update() beyond the strings a changed value needs.
import { Vector3 } from 'three';
import { createMenuCam } from './menu.js';
import { kitOf, infoOf, defaultWeapon, validWeapon } from './weapons.js';
import { clamp01 } from './wmath.js';
import { GAME_TYPES, canTeams, isDeathmatch, livesFor, rankEntries, teamTotals } from './rules.js';

// Fallbacks only: every name, colour and kit below is read from elements.js first (EL[el].name, .color, .deva, .tag, .rider),
// so a seventh deva that brings those fields needs no change here.
const COL = { fire: '#ff6a1c', water: '#2a9df4', earth: '#c9a15a', wind: '#b8f2d8', storm: '#ffd84a', shade: '#7a3cff' };
const NAME = { fire: 'Fire', water: 'Water', earth: 'Earth', wind: 'Wind', storm: 'Storm', shade: 'Shade' };
const DEVA = { fire: 'Agni', water: 'Varuna', earth: 'Bhumi Devi', wind: 'Vayu', storm: 'Indra', shade: 'Yama' };      // the deva of each element
const EPI = { fire: 'deva of fire', water: 'deva of the waters', earth: 'goddess of the earth', wind: 'deva of the wind',
  storm: 'king of the devas', shade: 'Dharmaraja, lord of justice' };
const TAG = { fire: 'fast, relentless, burns', water: 'control: soak, chill, freeze, shove', earth: 'slow, heavy, builds', wind: 'speed, shove, ring-outs',
  storm: 'the vajra and the lightning: fast, chains, stuns', shade: 'the staff of judgment and the noose: marks, binds' };
const ORDER = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
// realm colours for the picker swatches (arenas.js has no colours; an arena record's own `color` wins)
const ARENA_COL = { mandir: ['#e0883a', '#2a1830'], swarga: ['#f6d77a', '#6fa6e0'], naraka: ['#e0391f', '#140808'], kailash: ['#bfe4ff', '#1d3a66'], samudra: ['#cfeee6', '#16304a'] };
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const SLOTS = ['primary', 'heavy', 'shape', 'move', 'special', 'ult', 't1', 't2', 't3', 't4'];
const NS = SLOTS.length;
const REACH = 2.4, REACH_COS = Math.cos(Math.PI / 6);  // spells.grab: 2.4 m, a 60 degree arc in front
// move list: keyboard keys and gamepad glyphs per slot, and the moves every deva shares (docs/MOVES.md 1-4)
// the pad follows the console standard (docs/CONTROLS.md): R2 shoots, R1 casts the power L1 picked, L1 + R1 the ultimate
const KEYS = { primary: [['Z+LMB'], ['R2']], heavy: [['Z+LMB'], ['R2']], shape: [['Q'], ['L1\u2192R1']], move: [['E'], ['L1\u2192R1']], special: [['F'], ['L1\u2192R1']],
  ult: [['R'], ['L1+R1']], t1: [['1'], ['\u2191']], t2: [['2'], ['\u2192']], t3: [['3'], ['\u2193']], t4: [['4'], ['\u2190']] };
const SLOT_LBL = { primary: 'Shot', heavy: 'Charged shot', shape: 'Shape', move: 'Move skill', special: 'Special', ult: 'Ultimate', t1: 'Technique 1', t2: 'Technique 2', t3: 'Technique 3', t4: 'Technique 4' };
const RIDER = { fire: 'Every blow burns; the finisher burns longer.', water: 'Every blow soaks; the finisher soaks twice.',
  earth: 'The finisher stuns.', wind: 'The finisher launches high.',
  storm: 'The vajra swings as a mace; lightning on a soaked or chilled foe hits 40% harder.', shade: 'The danda is a staff; a marked foe takes 20% more from everything.' };
const BLOW_K = { chain: [0, 1, 2, 3], dive: [4], lunge: [5], palm: [10], kick: [16] };      // a Heavy tap in reach opens the H string (player.js COMBO_TABLE 'H': the Smash), not the old power palm      // MELEE indices of the shared moves
const SHARED = [
  { id: 'weapon', isNew: 1, k: [['B'], []], name: 'Weapon', desc: () => '' },
  { id: 'kick', isNew: 1, k: [['X', 'mouse back'], ['Share']], name: 'Kick', n: '7 dmg', desc: () => 'A kick with the foot, never the weapon, free of focus. Chain it: after one blow a Sweep, after two a Roundhouse, after three an Axe Kick; two kicks make a Side Kick.' },
  { id: 'chain', k: [['LMB', 'J'], ['\u25A1']], name: 'Light weapon blows', n: '8 · 9 · 11 · 13 dmg', desc: el => 'Your weapon, every press, in reach or not: four blows make a string, the fourth the finisher; with a foe a step away you step in. ' + riderOf(el) },
  { id: 'dive', isNew: 1, k: [['LMB', 'J'], ['\u25A1']], pre: 'airborne', name: 'Dive kick', n: '12 dmg', desc: () => 'Light blow in the air with a foe below or ahead: spikes him down and bounces you up.' },
  { id: 'lunge', isNew: 1, k: [['Shift', 'LMB'], ['\u25CB', '\u25A1']], name: 'Lunge', n: '12 dmg', desc: () => 'Light blow right after a dodge: you lunge into the blow.' },
  { id: 'palm', isNew: 1, k: [['RMB', 'K'], ['\u25B3']], pre: 'tap', name: 'Heavy weapon blow', n: '', desc: () => 'Tap: a heavy blow. Tap again for the Double Smash; after light blows it ends the string (see Combos).' },
  { id: 'wcharge', isNew: 1, k: [['RMB', 'K'], ['\u25B3']], pre: 'hold', name: 'Charged heavy blow', n: 'x1.3 · x1.7', desc: () => 'Hold the heavy blow: the weapon is raised and the charge builds; let go and it comes down. A quarter second hits 30% harder, a full second 70% harder and breaks a guard.' },
  { id: 'aim', isNew: 1, k: [['Z', 'mid mouse'], ['L2']], pre: 'hold', name: 'Aim and shoot', n: '', desc: () => 'Hold to aim over the shoulder, then shoot (left mouse while aiming, or R2 any time): the bow looses arrows, every other weapon the deva\'s power bolts; hold the shot to charge it. Shots are pulled onto the foe nearest the crosshair; on a pad L2 snaps onto a foe near it and follows him.' },
  { id: 'grab', isNew: 1, k: [['G'], ['L3']], name: 'grab', desc: 'grab' },
  { id: 'fly', isNew: 1, k: [['Space'], ['\u2715']], pre: 'hold', name: 'fly', desc: 'fly' },
  { id: 'dash', k: [['Shift'], ['\u25CB']], name: 'Dash', n: '2 charges', desc: () => 'A quick dodge with a moment of invulnerability: it beats a grab. In flight: air-dash and stop flying.' },
  { id: 'guard', k: [['C'], ['R3']], name: 'Guard · reflect', desc: () => 'Blocks most damage; raised at the last moment it turns shots back. It does not stop a grab. In flight: descend.' },
  { id: 'mantle', isNew: 1, k: null, name: 'Mantle', desc: () => 'Jump at a ledge and keep pushing toward it to climb on top: walls, stairs, pillars, your own ice and stone.' },
];
const MODE = { trial: 'Trial of the Masters', duel: 'Duel', ffa: 'Last Standing', teams: 'Teams · 2 v 2', dm: 'Deathmatch', tdm: 'Team Deathmatch' };
const modeName = (mode, n) => (mode === 'teams' ? 'Teams · ' + (n >= 6 ? '3 v 3' : n <= 2 ? '1 v 1' : '2 v 2') : MODE[mode] || '');
const isTeams = mode => mode === 'teams' || mode === 'tdm';
// mode by fighter count when the host leaves Mode on Auto (docs/ROUND4.md section 1)
const AUTO = ['trial', 'trial', 'duel', 'ffa', 'teams', 'ffa', 'teams'];
const MAXF = 6;                                             // people + AI in the court
const PHASE = { warmup: 'Warm-up', countdown: 'Ready', fight: '', roundEnd: 'Round over', matchEnd: 'Match over' };
const WIN = { duel: 3, teams: 3, ffa: 2 };                 // rounds needed to take the match (pips per side)
// Round 4 text shown until elements.js brings its own (EL[el].combo.sig, .rage, .wrath, .finisher, .emotes, COMBOS).
// Names and the beats only: every number in the HUD comes from the data (MELEE, FIN_HP, .dur), never from here.
const COMBOS0 = [
  { seq: 'LH', ctx: 'ground', k: 7, name: 'Breaker', desc: 'A shoulder check that breaks a guard and staggers.' },
  { seq: 'LLH', ctx: 'ground', k: 8, name: 'Launcher', desc: 'A rising blow that launches him; jump during its recovery to follow him up.' },
  { seq: 'LLLH', ctx: 'ground', k: 9, name: 'Signature', desc: '' },
  { seq: 'HH', ctx: 'ground', k: 11, name: 'Double Smash', desc: 'Two heavy palms; the second knocks him down.' },
  { seq: '', mash: 3, ctx: 'ground', k: 12, name: 'Flurry', desc: 'Mash Strike after three blows: rapid blows, each press extends it, then the rising finisher.' },
  { seq: 'LL', ctx: 'air', k: 13, name: 'Air Strikes', desc: 'Two blows in the air that keep you both aloft.' },
  { seq: 'H', ctx: 'air', k: 14, name: 'Meteor', desc: 'Spike him straight down; the ground shakes where he lands.' },
  { seq: 'DH', ctx: 'ground', k: 15, name: 'Ram', desc: 'Dash, then Heavy: an armoured shoulder charge that throws him back.' },
];
const SIG0 = { fire: ['Agneya Burst', 'A flame uppercut and a pillar of fire under him; he burns.'], water: ['Tidal Crash', 'A wave through everyone in front of you; soaks and chills.'],
  earth: ['Mountain Fall', 'A boulder brought down on him from overhead; stuns.'], wind: ['Hundred Palms', 'Six fast palms, then a cyclone carries him up.'],
  storm: ['Vajra Verdict', 'An overhead blow of the vajra and a bolt from the sky; stuns and conducts.'], shade: ['Sentence', 'A sweep of the staff and an overhead blow; marks him.'] };
const WRATH0 = { fire: ['Tongues of Agni', 'Fire serpents leap from the flames of the realm at your foes; every flame leans toward you.'],
  water: ['Tide', 'Waterspouts burst under your foes, drawn from the water of the realm; rain falls everywhere.'],
  earth: ['Avalanche', 'Rocks tear loose from rubble or the ground and are hurled at your foes.'], wind: ['Twister', 'Tornadoes chase your foes, pull them in and throw debris.'],
  storm: ['Sky Father', 'The sky darkens; a mark on the ground, then a bolt from the clouds.'], shade: ['Host of the Dead', 'Yamadutas rise from the ground at your foes and seize them with the noose.'] };
const FIN0 = { fire: ['Agni Pariksha', 'The trial by fire: a pillar of sacrificial flame takes him, and he falls as embers.'],
  water: ['Varuna Pasha', 'A noose of water lifts him into a sphere that freezes and shatters.'], earth: ['Bhu Samadhi', 'The earth opens and stone hands draw him down; two slabs close.'],
  wind: ['Prana Hara', 'You draw the breath out of him, then a cyclone drives him down.'], storm: ['Vajra Prahara', 'The vajra drops him to his knees, fills with the sky and strikes.'],
  shade: ['Yama Pasha', 'The noose, one sharp pull, and the soul drawn out along the rope into your palm.'] };
const SIGN0 = { fire: 'Yajna', water: 'Makara', earth: 'Vasundhara', wind: 'Pavana', storm: 'Indradhanush', shade: 'Dharma Tula' };
const EMOTE0 = ['Pranam', 'Dhyana', 'Shankha'];
const TOK = { L: [['LMB'], ['\u25A1']], H: [['RMB'], ['\u25B3']], D: [['Shift'], ['○']], K: [['X'], ['Share']] };   // combo string tokens -> keys
const FIN_R = 6;                                            // the finisher prompt shows over finishable foes this close
const TEAM_COL = ['#f0b64e', '#7fb0ff'];                    // Sun and Moon in teams mode
const TEAM_NAME = ['Sun', 'Moon'];
const LIVES = ['', '◆', '◆◆', '◆◆◆', '◆◆◆◆', '◆◆◆◆◆'];
const EMBLEM_MAX = 300000;                                  // data-URL characters (< 300 kB)
const EMPTY = {};

let EL = {};                                               // filled from /js/elements.js when it exists

// keyboard focus must never stay on a control that is hidden: Space/Enter would click it during play
const blurIn = root => { const a = document.activeElement; if (a && a !== document.body && a.blur && root && root.contains && root.contains(a)) a.blur(); };
const fin = (v, d) => (Number.isFinite(v) ? v : d);
const kitOk = e => !!e && typeof e === 'object';
const validEl = el => typeof el === 'string' && (has(COL, el) || (has(EL, el) && kitOk(EL[el])));
const elOk = el => (validEl(el) ? el : 'earth');
const nameOf = el => { const e = has(EL, el) && EL[el]; return e && typeof e.name === 'string' && e.name ? e.name : NAME[el] || (typeof el === 'string' && el ? el[0].toUpperCase() + el.slice(1) : 'Earth'); };
const devaOf = el => { const e = has(EL, el) && EL[el]; return e && typeof e.deva === 'string' && e.deva ? e.deva : DEVA[el] || nameOf(el); };
const epiOf = el => { const e = has(EL, el) && EL[el]; return e && typeof e.epithet === 'string' && e.epithet ? e.epithet : EPI[el] || 'deva of ' + nameOf(el).toLowerCase(); };
const tagOf = el => { const e = has(EL, el) && EL[el]; return e && typeof e.tag === 'string' && e.tag ? e.tag : TAG[el] || ''; };
const riderOf = el => { const e = has(EL, el) && EL[el]; return e && typeof e.rider === 'string' && e.rider ? e.rider : RIDER[el] || ''; };
const ab = (el, slot) => { const e = has(EL, el) && EL[el]; return kitOk(e) ? e[slot] : undefined; };
const abName = (el, slot) => { const a = ab(el, slot); return a && typeof a.name === 'string' && a.name ? a.name : '–'; };
const kit = (el, key) => { const a = ab(el, key); return a && typeof a === 'object' ? a : EMPTY; };
const str = (v, d) => (typeof v === 'string' && v ? v : d);
const elColor = el => { const e = has(EL, el) && EL[el]; return (e && /^#[0-9a-f]{6}$/i.test(e.color)) ? e.color : COL[elOk(el)] || '#c9a15a'; };

// change-only writers -------------------------------------------------------
function txt(el, v) { if (el._t !== v) { el._t = v; el.textContent = v; } }
function cls(el, c, on) { on = !!on; const f = el._f || (el._f = {}); if (f[c] !== on) { f[c] = on; el.classList.toggle(c, on); } }
function changed(el, k, n) { const s = el._n || (el._n = {}); if (s[k] === n) return false; s[k] = n; return true; }

export function createHud(ctx) {
  const $ = id => document.getElementById(id);
  const ui = $('ui');
  const v3 = new Vector3();
  let W = window.innerWidth || 1280, H = window.innerHeight || 720;
  window.addEventListener && window.addEventListener('resize', () => { W = window.innerWidth; H = window.innerHeight; });

  const hud = { gamepad: false };
  let padShown = false, curEl = null, slowT = 0;

  // ---------------- element data (another engineer's file: may be missing) ----------------
  // a deva whose kit is missing (storm and shade arrive with another builder's elements.js) shows as "coming" and cannot be chosen
  let kitGiven = false, kitsKnown = false;
  const avail = el => !kitsKnown || (has(EL, el) && kitOk(EL[el]) && kitOk(EL[el].primary));
  let GD = {};                                              // the module itself: COMBOS, MELEE, FIN_HP (round 4, maybe not there yet)
  import('./elements.js').then(m => { if (m) GD = m; if (!kitGiven && m && m.EL && typeof m.EL === 'object') EL = m.EL; kitsKnown = true; refreshAbilities(); }).catch(() => {});
  // a demo page can hand in a kit (the names from docs/MOVES.md) before elements.js has them
  // extra (optional): stand-ins for the module's other exports ({ COMBOS, MELEE, FIN_HP })
  hud.useKit = (k, extra) => { if (extra && typeof extra === 'object') GD = { ...GD, ...extra }; if (k && typeof k === 'object') { EL = k; kitGiven = true; kitsKnown = true; refreshAbilities(); } };

  // ---------------- round 4 data, read with guards (another builder's; may be missing) ----------------
  const combos = () => (Array.isArray(GD.COMBOS) && GD.COMBOS.length ? GD.COMBOS : COMBOS0);
  const meleeDmg = k => { const M = Array.isArray(GD.MELEE) && GD.MELEE[k]; return M && Number.isFinite(M.dmg) ? M.dmg : NaN; };
  // what blow k deals for this deva: the table's damage times the deva's rider, rounded as spells.js does it
  const blowDmg = (k, el) => { if (k === 9) return sigOf(el).dmg; const d = meleeDmg(k), R = GD.MELEE_EL && GD.MELEE_EL[el]; return Number.isFinite(d) ? Math.round(d * fin(R && R.dmg, 1)) : NaN; };
  // the deva's rider numbers from MELEE_EL: harder or lighter blows, how far they push, how far the danda reaches
  const riderNums = el => { const R = GD.MELEE_EL && GD.MELEE_EL[el]; if (!R) return ''; const pc = (v, w, up, dn) => Number.isFinite(v) && Math.round(Math.abs(v - 1) * 100) > 0 ? ' ' + w + ' ' + Math.round(Math.abs(v - 1) * 100) + '% ' + (v > 1 ? up : dn) + '.' : '';
    return pc(R.dmg, 'Blows hit', 'harder', 'lighter') + pc(R.kb, 'Blows push', 'farther', 'less') + (Number.isFinite(R.reach) ? ' Reach ' + num(R.reach) + ' m.' : ''); };
  const meleeOf = k => (Array.isArray(GD.MELEE) && GD.MELEE[k]) || EMPTY;
  const named = (o, d) => ({ name: str(o && o.name, d[0]), desc: str(o && o.desc, d[1]) });
  const sigOf = el => { const c = kit(el, 'combo'), s = c.sig && typeof c.sig === 'object' ? c.sig : null; return { ...named(s, SIG0[el] || ['Signature', '']), dmg: s && Number.isFinite(s.dmg) ? s.dmg : NaN }; };
  const wrathOf = el => { const w = kit(el, 'wrath'); return { ...named(w, WRATH0[el] || ['Wrath', '']), every: w.every, n: w.n, reach: w.reach, dmg: w.dmg, dps: w.dps }; };
  const finOf = el => named(kit(el, 'finisher'), FIN0[el] || ['Finisher', '']);
  const emotesOf = el => { const e = ab(el, 'emotes'), out = [];
    for (let i = 0; i < 4; i++) { const x = Array.isArray(e) ? e[i] : null; out.push(str(x && x.name, i < 3 ? EMOTE0[i] : SIGN0[el] || 'Signature')); }
    return out; };
  const comboName = (el, k) => { if (k === 9) return sigOf(el).name; const c = combos().find(x => x && x.k === k); if (c) return str(c.name, ''); const M = Array.isArray(GD.MELEE) && GD.MELEE[k]; return M && M.finisher ? str(M.name, '') : ''; };
  // a foe the player could finish now (docs/ROUND4.md section 4): low, alive, not invulnerable, not already in a finisher, finishers on
  const finishersOn = () => { const m = ctx.match && ctx.match.state, s = m && m.settings; return !(s && s.finishers === false); };
  function finishable(f, me) {
    if (!f || !me || f === me || f.alive === false || !f.b) return false;
    const hp = fin(f.hp, 100), st = f.status || EMPTY;
    if (!(hp > 0 && hp <= fin(GD.FIN_HP, 20)) || fin(st.inv, 0) > 0 || fin(st.fin, 0) > 0 || fin(st.finv, 0) > 0 || !finishersOn()) return false;
    const m = ctx.match && ctx.match.state;
    return !(m && m.mode === 'teams' && teamOf(f) === teamOf(me));
  }

  // nameplates over every other fighter's head (the scene is the lead's; the plates are ours)
  let plates = null;
  if (ctx.scene) import('./nameplates.js').then(m => { if (m && typeof m.createNameplates === 'function') plates = m.createNameplates(ctx.scene, ctx, { finishable: f => finishable(f, ctx.me) }); }).catch(e => console.warn('nameplates', e));
  hud.plates = () => plates;

  // ---------------- controls table: one template, cloned into lobby and menu ----------------
  const tpl = $('controls-tpl');
  for (const host of [$('lobby-controls'), $('menu-controls')]) if (tpl && tpl.content && host) host.appendChild(tpl.content.cloneNode(true));

  // =====================================================================
  // LOBBY
  // =====================================================================
  const lobby = $('lobby'), lName = $('lobby-name'), lColor = $('lobby-color'), lSw = $('lobby-swatches');
  const lFile = $('lobby-emblem'), lPrev = $('lobby-emblem-preview'), lFrame = $('lobby-emblem-frame'), lClear = $('lobby-emblem-clear'), lNote = $('lobby-emblem-note');
  const lMsg = $('lobby-msg'), lJoin = $('lobby-join'), lChosen = $('lobby-chosen'), lChosenTag = $('lobby-chosen-tag'), lCards = $('lobby-cards');
  const cards = lCards.querySelectorAll ? Array.from(lCards.querySelectorAll('[data-el]')) : [];
  const lSlots = $('lobby-slots'), lPrevT = $('lobby-prev-t'), lMoves = $('lobby-moves'), lArena = $('lobby-arena'), lEpi = $('lobby-epi'), lEmUp = $('lobby-emblem-up');
  // the front's screens: title, fighter select, play with friends, options, controls (one shown at a time; Esc / Circle back to the title)
  const SCR = ['title', 'fighter', 'friends', 'options', 'controls'], scrEls = {};
  for (const k of SCR) scrEls[k] = $('scr-' + k);
  const titleMenu = $('title-menu'), titleItems = titleMenu.querySelectorAll ? Array.from(titleMenu.querySelectorAll('[data-go]')) : [];
  const ctlMoves = $('ctl-moves'), frNext = $('fr-next'), lWeapons = $('lobby-weapons'), lWDesc = $('lobby-weapon-desc');
  let scr = 'title', introDone = false;
  const lastFocus = {};
  // the camera behind the front (main.js calls ctx.menuCam in its lobby branch and keeps its own turntable when it returns false)
  const mcam = createMenuCam();
  ctx.menuCam = (dt, cam, time, sp, arena) => mcam.update(dt, cam, time, sp, arena);
  const pref = load();
  const sel = { el: has(COL, pref.el) ? pref.el : 'fire', color: /^#[0-9a-f]{6}$/i.test(pref.color) ? pref.color : '#b3262e', emblem: null, weapons: pref.weapons && typeof pref.weapons === 'object' ? { ...pref.weapons } : {} };
  const weaponOf = el => validWeapon(el, sel.weapons[el]) || defaultWeapon(el);      // the choice is remembered per deva
  let lobbyOpts = null, lobbyOn = false, joining = false, joinTimer = 0, padRaf = 0;
  let mvOn = false, mvEl = 'fire', mvPinned = false;   // move list overlay: open, which deva it shows, chosen by a tab
  if (typeof pref.name === 'string') lName.value = pref.name.slice(0, 16);

  function load() { try { return JSON.parse(localStorage.getItem('fourfold.lobby')) || {}; } catch { return {}; } }
  function save() { try { localStorage.setItem('fourfold.lobby', JSON.stringify({ name: lName.value, el: sel.el, color: sel.color, weapons: sel.weapons })); } catch { /* private mode */ } }

  const cardEls = () => (cards.length ? cards.map(c => c.dataset.el) : ORDER);
  // the six-move preview under the cards shows the chosen deva
  function refreshSlots() {
    txt(lPrevT, 'Powers of ' + devaOf(sel.el));
    if (!lSlots.querySelectorAll) return;
    for (const li of lSlots.querySelectorAll('[data-slot]')) {
      const span = li.querySelector('span');
      if (span) span.textContent = avail(sel.el) ? abName(sel.el, li.dataset.slot) : '–';
    }
  }
  function refreshAbilities() {
    for (const card of cards) {
      const el = card.dataset.el, ok = avail(el), nm = card.querySelector('.nm'), tg = card.querySelector('.tg');
      if (nm) nm.textContent = devaOf(el);
      if (tg) tg.textContent = ok ? nameOf(el) : 'Coming soon';
      card.title = ok ? tagOf(el) : devaOf(el) + ' is not in this build yet';
      cls(card, 'coming', !ok);
      card.setAttribute('aria-disabled', ok ? 'false' : 'true');
      const c = elColor(el); if (ok && c && card.style && card.style.setProperty) card.style.setProperty('--c', c);
    }
    if (kitsKnown && !avail(sel.el)) { const f = cardEls().find(avail); if (f) pickEl(f); }
    refreshSlots();
    curEl = null; ewEl = '';            // re-apply slot titles, charge ticks and emote names on the next update
    if (mvOn) renderMoves();
  }

  function pickEl(el, quiet) {
    if (!validEl(el) || !avail(el)) return;
    sel.el = el;
    for (const c of cards) { cls(c, 'sel', c.dataset.el === el); c.setAttribute('aria-pressed', c.dataset.el === el ? 'true' : 'false'); }
    lChosen.textContent = devaOf(el); lEpi.textContent = epiOf(el);
    lChosenTag.textContent = tagOf(el);
    ui.style.setProperty('--el', elColor(el));
    refreshSlots(); renderWeapons();
    if (!quiet) emitPick();
  }
  // the weapon row (docs/ROUND8-WEAPONS.md section 5): the deva's two or three weapons as cards with a speed / power / reach strip; the first is the signature
  const bar = (v) => Math.max(8, Math.round(clamp01(v) * 100)) + '%';
  function renderWeapons() {
    if (!lWeapons || !lWeapons.appendChild) return;
    const kit = kitOf(sel.el), cur = weaponOf(sel.el);
    while (lWeapons.firstChild) lWeapons.removeChild(lWeapons.firstChild);
    for (const id of kit) {
      const w = infoOf(sel.el, id), b = document.createElement('button');
      b.type = 'button'; b.className = 'wcard' + (id === cur ? ' sel' : ''); b.dataset.w = id; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', id === cur ? 'true' : 'false');
      b.title = w.desc;
      const nm = document.createElement('span'); nm.className = 'wn'; nm.textContent = w.name + (id === kit[0] ? ' \u2605' : '');
      const hi = document.createElement('span'); hi.className = 'wh'; hi.textContent = w.hindi;
      b.appendChild(nm); b.appendChild(hi);
      const row = (label, v) => { const r = document.createElement('span'), i = document.createElement('i'); r.className = 'wb'; r.textContent = label; i.style.setProperty('--v', bar(v)); r.appendChild(i); b.appendChild(r); };
      row('Speed', 1 / w.spd / 1.3); row('Power', w.dmg / 1.45); row('Reach', (2.2 + w.reach) / 3.4);
      b.addEventListener('click', () => pickWeapon(id));
      lWeapons.appendChild(b);
    }
    const w = infoOf(sel.el, cur); if (lWDesc && w) lWDesc.textContent = w.desc + (cur === kit[0] ? ' (signature)' : '');
  }
  function pickWeapon(id) {
    if (!validWeapon(sel.el, id)) return;
    sel.weapons[sel.el] = id; renderWeapons(); emitPick();
  }
  function pickColor(c) {
    if (!/^#[0-9a-f]{6}$/i.test(c)) return;
    sel.color = c.toLowerCase();
    lColor.value = sel.color;
    let any = false;
    for (const b of lSw.querySelectorAll ? lSw.querySelectorAll('[data-c]') : []) { const on = b.dataset.c === sel.color; any = any || on; cls(b, 'sel', on); }
    cls(lColor.parentElement || lColor, 'sel', !any);
    emitPick();
  }
  function emitPick() {
    save();
    if (lobbyOpts && typeof lobbyOpts.onPick === 'function') { try { lobbyOpts.onPick(sel.el, sel.color, weaponOf(sel.el)); } catch (e) { console.error(e); } }
  }

  lMoves.addEventListener('click', () => hud.moves(true, sel.el));
  // the deva list: focus shows a deva (the preview follows), a click picks it, Enter (or Cross) picks it and enters the court
  for (const c of cards) {
    c.addEventListener('click', () => pickEl(c.dataset.el));
    c.addEventListener('focus', () => { if (c.dataset.el !== sel.el) pickEl(c.dataset.el); });
    c.addEventListener('keydown', e => { if (e.target !== c || e.key !== 'Enter') return; e.preventDefault(); if (avail(c.dataset.el)) { pickEl(c.dataset.el); join(); } });
  }
  lSw.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('[data-c]'); if (b) pickColor(b.dataset.c); });
  lColor.addEventListener('input', () => pickColor(lColor.value));
  lName.addEventListener('input', save);
  lName.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); join(); } });
  lJoin.addEventListener('click', join);
  for (const b of titleItems) {
    b.addEventListener('click', () => go(b.dataset.go));
    b.addEventListener('mouseenter', () => { if (b.focus) b.focus({ preventScroll: true }); });      // the pointer and the keys share one highlight
  }
  ctlMoves.addEventListener('click', () => hud.moves(true));
  frNext.addEventListener('click', () => go('fighter'));
  lEmUp.addEventListener('click', () => lFile.click());

  // screens. go() shows one, points the camera, and puts the focus where it was on that screen (else on its first control)
  function firstOf(s) {
    if (s === 'fighter') return cards.find(c => c.dataset.el === sel.el) || cards[0];
    const r = lobbyRows(s).map(only).filter(x => x.length)[0];
    return r ? r[selIn(r)] : null;
  }
  function go(s, quiet) {
    if (!scrEls[s]) return;
    const a = document.activeElement;
    if (a && scrEls[scr].contains && scrEls[scr].contains(a)) lastFocus[scr] = a;
    scr = s; lobby.dataset.scr = s;
    for (const k of SCR) cls(scrEls[k], 'on', k === s);
    mcam.shot(s === 'fighter' ? 'close' : 'wide');
    if (s === 'options') { if (optBox && setBox) optBox.appendChild(setBox); showBright(); }
    if (s === 'friends') { roomCheck(); renderRoom(); }
    if (quiet) return;
    const f = lastFocus[s] && shown(lastFocus[s]) ? lastFocus[s] : firstOf(s);
    if (f && f.focus) f.focus({ preventScroll: true });
  }
  const back = () => { if (scr !== 'title') go('title'); };
  // keys on the front (and arrows in the pause menu): up / down walk the rows, left / right walk a row or adjust, Enter picks, Esc goes back.
  // The rows are the gamepad's (padRows), so the keyboard and the pad always agree
  window.addEventListener && window.addEventListener('keydown', e => {
    const inMenu = menuOn && !mvOn && !ptOn && !lobbyOn;
    if (e.defaultPrevented || (!inMenu && (!lobbyOn || rejoinOn || mvOn || ptOn))) return;
    const t = e.target, tag = t && t.tagName, k = e.key;
    if (k === 'Escape') {
      if (inMenu) { if (tag === 'INPUT') padBack(); return; }      // input.js does not see Esc from a slider: close the menu here
      e.preventDefault(); if (tag === 'INPUT' && t.blur && scr === 'title') t.blur(); back(); return;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); padMove(k === 'ArrowUp' ? -1 : 1, 0); return; }
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && tag !== 'INPUT') { e.preventDefault(); padMove(0, k === 'ArrowLeft' ? -1 : 1); return; }
    if (k === 'Enter' && !e.repeat) {
      if (tag === 'INPUT' && t.type === 'checkbox') { e.preventDefault(); t.click(); return; }
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT' || tag === 'LABEL') return;      // they handle Enter themselves
      if (lobbyOn && scr === 'fighter') join();
    }
  });

  // emblem: any image -> centred square crop -> 256 x 256 PNG data URL under 300 kB
  lFile.addEventListener('change', () => { const f = lFile.files && lFile.files[0]; lFile.value = ''; if (f) readEmblem(f); });
  lClear.addEventListener('click', () => setEmblem(null, 'Any image. It flies on your banner.'));
  function emblemNote(t, err) { lNote.textContent = t; cls(lNote, 'err', err); }
  function setEmblem(url, note) {
    sel.emblem = url;
    const g = lPrev.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    if (url) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, 256, 256); im.src = url; }
    cls(lFrame, 'has', !!url); cls(lClear, 'hide', !url);
    emblemNote(note, false);
  }
  function readEmblem(file) {
    if (!/^image\//.test(file.type || '')) return emblemNote('That file is not an image. Try a PNG or JPG.', true);
    if (file.size > 25e6) return emblemNote('That image is too large (25 MB at most).', true);
    emblemNote('Reading…', false);
    const rd = new FileReader();
    rd.onerror = () => emblemNote('That file could not be read.', true);
    rd.onload = () => {
      const img = new Image();
      img.onerror = () => emblemNote('That image could not be opened. Try a PNG or JPG.', true);
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight, s = Math.min(w, h);
        if (!s) return emblemNote('That image has no size. Try a PNG or JPG.', true);
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d');
        let url = '';
        try {
          g.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 256, 256);
          url = c.toDataURL('image/png');
          // photos can exceed the budget as PNG: drop colour precision until it fits
          for (const mask of [0xf0, 0xe0, 0xc0]) {
            if (url.length < EMBLEM_MAX) break;
            g.clearRect(0, 0, 256, 256);
            g.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 256, 256);
            const d = g.getImageData(0, 0, 256, 256), p = d.data;
            for (let i = 0; i < p.length; i += 4) { p[i] &= mask; p[i + 1] &= mask; p[i + 2] &= mask; }
            g.putImageData(d, 0, 0);
            url = c.toDataURL('image/png');
          }
        } catch { return emblemNote('That image could not be used here. Try a PNG or JPG.', true); }
        if (!url.startsWith('data:image/png') || url.length >= EMBLEM_MAX) return emblemNote('That image is too detailed to fit. Try a simpler one.', true);
        setEmblem(url, 'Emblem ready · ' + Math.round(url.length * 0.75 / 1024) + ' kB');
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  function join() {
    if (!lobbyOn || joining) return;
    const name = (lName.value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) || 'Wanderer';
    joining = true; lJoin.disabled = true; lMsg.textContent = '';
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => { joining = false; lJoin.disabled = false; }, 4000);   // in case nobody answers
    save();
    if (lobbyOpts && typeof lobbyOpts.onJoin === 'function') {
      try { lobbyOpts.onJoin({ name, el: sel.el, color: sel.color, emblem: sel.emblem, weapon: weaponOf(sel.el) }); }
      catch (e) { console.error(e); hud.lobbyMsg('Something went wrong. Try again.'); }
    }
  }

  // gamepad on the front: the shared navigation (padNavPoll, layer 'l') walks the rows, Cross presses, Circle goes back.
  // Square opens the move list on fighter select.
  let sqPrev = false;
  function padPoll() {
    padRaf = lobbyOn ? requestAnimationFrame(padPoll) : 0;
    if (!lobbyOn) return;
    syncPad();
    padNavPoll(1 / 60);
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    let sq = false;
    if (pads) for (const p of pads) if (p && p.buttons && p.buttons[2] && p.buttons[2].pressed) sq = true;
    if (sq && !sqPrev && !mvOn && !rejoinOn && scr === 'fighter') hud.moves(true, sel.el);
    sqPrev = sq;
  }

  // a rejoin after an arena change: the page was reloaded by the realm switch and main.js joins again by itself, so the lobby
  // must not flash. index.html already put `rejoin` on <html> before the first paint; here the loading screen gets its name
  // and the lobby stays hidden until the join succeeds (hideLobby) or fails (lobbyMsg) or 15 s are up.
  let ARENAS = null;                                          // from arenas.js: [{id, name, file, blurb}]
  const arenaOf = id => (ARENAS && ARENAS.find(a => a.id === id)) || null;
  const arenaName = id => { const a = arenaOf(id); return a && a.name ? a.name : typeof id === 'string' && id ? id[0].toUpperCase() + id.slice(1) : ''; };
  let rejoinOn = false, rejoinTimer = 0, rejoinArena = '';
  const curArena = () => (typeof ctx.arenaId === 'string' && ctx.arenaId) || rejoinArena || '';
  const isHost = () => !!(ctx.net && typeof ctx.net.isHost === 'function' && ctx.net.isHost());
  const roomUrl = () => (ctx.net && typeof ctx.net.roomUrl === 'function' ? ctx.net.roomUrl() : '/room');      // this page's room (net.js)
  const aLoad = $('arena-load'), aName = $('al-name');
  const readRejoin = () => { try { const r = (typeof window !== 'undefined' && window.__ffRejoin) || JSON.parse(sessionStorage.getItem('fourfold.rejoin')), t = r && +r.t; return t && Date.now() - (t < 1e11 ? t * 1000 : t) < 15000 ? { r, left: 15000 - (Date.now() - (t < 1e11 ? t * 1000 : t)) } : null; } catch { return null; } };
  function loadingShow(id) { txt(aName, 'Loading ' + (arenaName(id) || 'the court') + '\u2026'); cls(aLoad, 'on', true); }
  function loadingHide() { cls(aLoad, 'on', false); if (document.documentElement && document.documentElement.classList) document.documentElement.classList.remove('rejoin'); }
  function endRejoin() {
    if (!rejoinOn) return;
    rejoinOn = false; clearTimeout(rejoinTimer); loadingHide();
    if (lobbyOn) { cls(lobby, 'off', false); cls(ui, 'in-lobby', true); go(scr); }
  }
  const rj = readRejoin();
  if (!rj) loadingHide();                                      // the key was too old by the time this module loaded: show the lobby
  if (rj) {
    rejoinOn = true; rejoinTimer = setTimeout(endRejoin, Math.max(500, rj.left));
    if (rj.r && validEl(rj.r.el)) sel.el = rj.r.el;
    const m = /arena=([a-z0-9_-]+)/.exec((typeof location !== 'undefined' && location.hash) || ''); if (m) rejoinArena = m[1]; else if (rj.r && typeof rj.r.arena === 'string') rejoinArena = rj.r.arena;
    loadingShow(rejoinArena);
    // the room's arena is on the server; ask for its name so the screen can say where we are going
    if (typeof fetch === 'function') fetch(roomUrl()).then(r => r.json()).then(j => { if (j && typeof j.arena === 'string') { rejoinArena = j.arena; syncArena(); } }).catch(() => {});
  }

  hud.showLobby = (opts = {}) => {
    lobbyOpts = opts || {};
    lobbyOn = true; joining = false; lJoin.disabled = false; clearTimeout(joinTimer);
    lMsg.textContent = typeof lobbyOpts.message === 'string' ? lobbyOpts.message : '';
    pickEl(sel.el, true); pickColor(sel.color);               // pickColor emits onPick once so the preview matches
    if (!introDone) { introDone = true; cls(lobby, 'intro', true); setTimeout(() => cls(lobby, 'intro', false), 2600); }      // the title's staggered fade, once
    if (!rejoinOn) { cls(lobby, 'off', false); cls(ui, 'in-lobby', true); }
    go(lMsg.textContent ? 'fighter' : 'title', rejoinOn);      // after the lobby is visible: a hidden button cannot take the focus
    syncArena(); roomCheck(); showBright();
    if (!padRaf && typeof requestAnimationFrame === 'function') padRaf = requestAnimationFrame(padPoll);
  };
  hud.hideLobby = () => {
    lobbyOn = false; joining = false; clearTimeout(joinTimer);
    cls(lobby, 'off', true); cls(ui, 'in-lobby', false);
    rejoinOn = false; clearTimeout(rejoinTimer); loadingHide();
    blurIn(ui);
  };
  hud.lobbyMsg = text => {
    lMsg.textContent = text == null ? '' : String(text).slice(0, 140); joining = false; lJoin.disabled = false; clearTimeout(joinTimer); endRejoin();
    if (lMsg.textContent && lobbyOn && !rejoinOn && scr !== 'fighter') go('fighter');      // the message belongs beside Enter the Court
  };

  // =====================================================================
  // IN-GAME HUD elements and pools
  // =====================================================================
  const hudEl = $('hud');
  const hpBar = $('hp-bar'), hpFill = $('hp-fill'), hpGhost = $('hp-ghost'), hpNum = $('hp-num'), foFill = $('fo-fill'), foNum = $('fo-num'), elBadge = $('el-badge');
  const slotEls = [$('sl-primary'), $('sl-heavy'), $('sl-shape'), $('sl-move'), $('sl-special'), $('sl-ult'), $('sl-t1'), $('sl-t2'), $('sl-t3'), $('sl-t4')];
  const slots = slotEls.map((el, i) => ({ el, cd: el.querySelector('.cd'), cdt: el.querySelector('.cdt'), tn: i > 5 ? el.querySelector('.tn') : null, tc: i > 5 ? el.querySelector('.tc') : null, max: 0, was: 0, ping: 0 }));
  const hGrab = $('hint-grab'), hGrabT = $('hint-grab-t'), hFly = $('hint-fly'), hFlyT = $('hint-fly-t'), hFlySub = $('hint-fly-sub');
  const ultFill = slotEls[5].querySelector('.fill'), ultPct = $('ult-pct');
  const dashEls = [$('dash0'), $('dash1')];
  // status pills: one per key, markup (colour, icon) in index.html as #st-<key>; wet shows a stack count, the rest seconds left
  const ST_KEYS = ['burn', 'wet', 'chill', 'frozen', 'stun', 'mark', 'root', 'mantle', 'mirror', 'armor', 'blaze', 'veil'];
  const stEls = {}, stVal = {};
  for (const k of ST_KEYS) { stEls[k] = $('st-' + k); stVal[k] = stEls[k].querySelector('.v'); }
  const xhair = $('xhair'), wHint = $('hint-wpn-t');
  let wHintId = '';
  const xhCharge = $('xh-charge'), xhRing = $('xh-ring'), xhTicks = $('xh-ticks'), xhHit = $('xh-hit'), xhKill = $('xh-kill');
  const ticks = xhTicks.querySelectorAll ? Array.from(xhTicks.querySelectorAll('line')) : [];
  const hurtArcs = $('hurt').querySelectorAll ? Array.from($('hurt').querySelectorAll('path')).map(el => ({ el, t: 0 })) : [];
  const vignette = $('vignette'), frost = $('frost'), blind = $('blind'), ko = $('ko'), koSub = $('ko-sub'), koCount = $('ko-count');
  const toastEl = $('toast'), cardEl = $('card'), cardTitle = $('card-title'), cardSub = $('card-sub');
  const mbar = $('mbar'), mMode = $('m-mode'), mTimer = $('m-timer'), mPhase = $('m-phase'), mRound = $('m-round'), mLives = $('m-lives'), mWait = $('m-wait'), mPractice = $('m-practice');
  const sideL = $('m-scores-l'), sideR = $('m-scores-r');
  // round 4: wrath bar, its screen glow, the combo counter, finisher prompts, the emote wheel, letterbox and cutscene
  const wrRow = $('wr-row'), wrBar = $('wr-bar'), wrFill = $('wr-fill'), wrKey = $('wr-key'), wrNum = $('wr-num'), wrGlow = $('wrath-glow');
  const cbBox = $('combo'), cbN = $('cb-n'), cbDmg = $('cb-dmg'), cbName = $('cb-name');
  const finBox = $('fins'), wheel = $('ewheel'), ewHint = $('ew-hint'), cineEl = $('cine'), csBox = $('cutscene'), csVid = $('cs-video');

  const mk = (tag, c, parent) => { const e = document.createElement(tag); if (c) e.className = c; if (parent) parent.appendChild(e); return e; };
  const keyTag = (parent, k, g) => { mk('kbd', '', parent).textContent = k; mk('span', 'gp', parent).textContent = g; };
  // finisher prompts: a marker and "G FINISH" over each finishable foe in range (pooled; five foes at most)
  const fins = [];
  for (let i = 0; i < 5; i++) { const el = mk('div', 'finm', finBox); mk('i', 'fm-ring', el); const t = mk('span', 'fm-t', el); keyTag(t, 'G', 'L3'); mk('b', '', t).textContent = 'FINISH'; fins.push(el); }
  // emote wheel: four choices, up / right / down / left = 1 / 2 / 3 / 4 (the technique keys and the d-pad)
  const ewOpts = [0, 1, 2, 3].map(i => { const el = mk('div', 'ew-o ew-' + i, wheel); mk('kbd', '', el).textContent = String(i + 1); return { el, nm: mk('b', '', el) }; });
  let cbHits = 0, cbTotal = 0, cbT = 9, cbNameT = 0, ewT = 0, ewEl = '', wrDur = 12, wrMaxSeen = 0, cineOn = false;

  // score groups: up to six (alternating sides), each with a name and 3 pips
  const groups = [];
  for (let i = 0; i < MAXF; i++) {
    const el = mk('div', 'sgroup');
    const nm = mk('div', 'nm', el), pipBox = mk('div', 'pips', el);
    const pips = [mk('i', 'pip', pipBox), mk('i', 'pip', pipBox), mk('i', 'pip', pipBox)];
    if (i % 2 === 0) sideL.insertBefore(el, sideL.firstChild); else sideR.appendChild(el);
    cls(el, 'hide', true);
    groups.push({ el, nm, pips, team: null });
  }
  // free-for-all lives: 8 entries
  const lives = [];
  for (let i = 0; i < 8; i++) { const el = mk('div', 'life', mLives); const nm = mk('span', '', el), b = mk('b', '', el); cls(el, 'hide', true); lives.push({ el, nm, b }); }
  // fighter list rows
  const flist = $('flist'), rows = [];
  for (let i = 0; i < 8; i++) {
    const el = mk('div', 'frow', flist);
    const dot = mk('i', 'dot', el), nm = mk('span', 'nm', el), tag = mk('span', 'tag', el), hpn = mk('span', 'hpn', el), bar = mk('div', 'fbar', el), fill = mk('i', '', bar);
    cls(el, 'hide', true);
    rows.push({ el, dot, nm, tag, hpn, fill });
  }
  // team headings in teams mode (Sun / Moon), moved in front of their first row when the grouping changes
  const fheads = [0, 1].map(t => { const el = mk('div', 'fhead', flist); el.textContent = TEAM_NAME[t]; el.style.setProperty('--c', TEAM_COL[t]); cls(el, 'hide', true); return el; });
  const order = [];
  let rosterKey = '';
  // kill feed lines
  const feedBox = $('feed'), feedLines = [];
  for (let i = 0; i < 5; i++) feedLines.push({ el: mk('div', 'fline', feedBox), t: 99 });
  // floating numbers
  const popBox = $('pops'), pops = [];
  for (let i = 0; i < 24; i++) pops.push({ el: mk('div', 'pop', popBox), x: 0, y: 0, z: 0, t: 1, life: 0.9, s: 1, dx: 0 });
  let popI = 0;
  // scoreboard rows
  const sb = $('scoreboard'), sbRows = $('sb-rows'), sbSub = $('sb-sub'), sbTitle = $('sb-title'), sbr = [];
  for (let i = 0; i < 8; i++) {
    const tr = mk('tr', '', sbRows);
    const c0 = mk('td', '', tr), dot = mk('span', 'dot', c0), nm = mk('span', '', c0);
    sbr.push({ tr, dot, nm, school: mk('td', '', tr), side: mk('td', '', tr), k: mk('td', 'n', tr), d: mk('td', 'n', tr), p: mk('td', 'n', tr), lives: mk('td', 'n', tr), hp: mk('td', 'n', tr) });
    cls(tr, 'hide', true);
  }

  // results screen rows (the match is over): rank, name, K, D, points; the best is the MVP
  const resEl = $('results'), rsHead = $('rs-head'), rsSub = $('rs-sub'), rsRows = $('rs-rows'), rsFoot = $('rs-foot'), rsr = [];
  for (let i = 0; i < 8; i++) { const tr = mk('tr', '', rsRows), c0 = mk('td', '', tr), c1 = mk('td', '', tr), nm = mk('span', '', c1), tag = mk('span', 'mvp', c1); tag.textContent = 'MVP'; rsr.push({ tr, c0, nm, tag, k: mk('td', 'n', tr), d: mk('td', 'n', tr), p: mk('td', 'n', tr) }); cls(tr, 'hide', true); }
  function renderResults(m, fs, nf, me, mode) {
    const ranked = rankEntries(entriesOf(m, fs, nf));
    const won = m.winner === null || m.winner === undefined ? null : teamOf(me) === m.winner;
    txt(rsHead, won === null ? 'Draw' : won ? 'Victory' : 'Defeat');
    txt(rsSub, won === null ? 'Nobody takes it' : (isTeams(mode) ? teamLabel(mode, m.winner) : teamLabel(mode, m.winner)) + ' wins');
    for (let i = 0; i < 8; i++) {
      const R = rsr[i], e = i < ranked.length ? ranked[i] : null;
      cls(R.tr, 'hide', !e); if (!e) continue;
      txt(R.c0, String(i + 1)); txt(R.nm, typeof e.f.name === 'string' ? e.f.name.slice(0, 22) + (e.f.bot && !/\(bot\)/.test(e.f.name) ? ' (bot)' : '') : '?');
      cls(R.tag, 'hide', !(i === 0 && e.p > 0)); txt(R.k, String(e.k)); txt(R.d, String(e.d)); txt(R.p, String(e.p)); cls(R.tr, 'me', e.f === me);
    }
    txt(rsFoot, 'Back to warm-up in ' + Math.max(0, Math.ceil(fin(m.t, 0))) + ' s');
  }

  // timers
  let ghost = 100, ghostHold = 0, lastHp = 100, hitT = 0, killT = 0, toastT = 0, cardT = 0, sbOn = false;
  let t2frac = 0.5;

  // =====================================================================
  // element / slots setup (runs when ctx.me.el changes or elements.js arrives)
  // =====================================================================
  function applyEl(el) {
    curEl = el;
    const e = elOk(el);
    ui.style.setProperty('--el', elColor(e));
    elBadge.textContent = devaOf(e).toUpperCase(); elBadge.title = nameOf(e) + ' \u00b7 ' + epiOf(e);
    for (let i = 0; i < NS; i++) {
      const a = ab(e, SLOTS[i]), cost = a && Number.isFinite(a.cost) && a.cost > 0 ? a.cost : 0;
      slotEls[i].title = abName(e, SLOTS[i]) + (cost ? ' · ' + cost + ' focus' : '') + (a && typeof a.desc === 'string' ? '\n' + a.desc : '');
      slots[i].max = 0;
      if (slots[i].tn) { txt(slots[i].tn, abName(e, SLOTS[i])); txt(slots[i].tc, cost ? String(cost) : ''); }
    }
    txt(hFlyT, str(kit(e, 'fly').name, 'Flight'));
    const ch = ab(e, 'heavy') && ab(e, 'heavy').charge;
    t2frac = ch && Number.isFinite(ch.t2) && Number.isFinite(ch.t3) && ch.t3 > 0 ? Math.min(0.95, Math.max(0.05, ch.t2 / ch.t3)) : 0.5;
    // the charge ring is a 300 degree arc from 120 deg (lower left) clockwise; ticks at pow 1 (start), pow 2, pow 3 (full)
    const fr = [0, t2frac, 1];
    for (let i = 0; i < ticks.length; i++) ticks[i].setAttribute('transform', 'rotate(' + (120 + fr[i] * 300).toFixed(1) + ' 32 32)');
  }

  // a foe within grab reach: 2.4 m, in a 60 degree arc in front of where we aim
  function foeInReach(me) {
    const fs = ctx.fighters, b = me.b;
    if (!Array.isArray(fs) || !b) return false;
    const fx = Math.sin(fin(me.yaw, 0)), fz = Math.cos(fin(me.yaw, 0));
    const teams = ctx.match && ctx.match.state && ctx.match.state.mode === 'teams', mine = teams ? teamOf(me) : null;
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i], o = f && f.b;
      if (!o || f === me || f.alive === false || (teams && teamOf(f) === mine)) continue;
      const dx = o.x - b.x, dz = o.z - b.z, d2 = dx * dx + dz * dz;
      if (!(d2 <= REACH * REACH) || Math.abs(o.y - b.y) > 1.6) continue;
      const d = Math.sqrt(d2);
      if (d < 0.4 || (dx * fx + dz * fz) / d >= REACH_COS) return true;
    }
    return false;
  }

  // =====================================================================
  // per-frame update
  // =====================================================================
  hud.update = (dt) => {
    dt = Math.min(0.1, Math.max(0, fin(dt, 0.016)));
    const me = ctx.me;
    syncPad(); padNavPoll(dt);
    const showHud = !!me && !lobbyOn;
    cls(hudEl, 'off', !showHud);
    if (plates) { plates.setVisible(showHud && !cineOn); if (showHud) plates.update(dt); }
    if (mvOn && !mvPinned) { const want = lobbyOn || !me ? sel.el : elOk(me.el); if (want !== mvEl) { mvEl = want; renderMoves(); } }   // follow the deva in play unless a tab was picked

    // global overlays run even without a fighter
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) cls(toastEl, 'on', false); }
    if (cardT > 0) { cardT -= dt; if (cardT <= 0) cls(cardEl, 'on', false); }
    if (ptOn) ptUpdate();
    for (let i = 0; i < feedLines.length; i++) { const l = feedLines[i]; if (l.t < 6) { l.t += dt; if (l.t >= 6) cls(l.el, 'on', false); } }

    slowT += dt;
    if (slowT >= 0.1) { slowT = 0; slow(); }
    if (!showHud) return;

    if (me.el !== curEl) applyEl(me.el);
    applyPick(dt);
    const st = me.status || EMPTY;

    // health with a damage ghost that holds, then drains
    const hp = Math.max(0, Math.min(100, fin(me.hp, 100)));
    if (hp < lastHp) ghostHold = 0.45;
    if (hp >= ghost) { ghost = hp; ghostHold = 0; }
    else if (ghostHold > 0) ghostHold -= dt;
    else ghost = Math.max(hp, ghost - 70 * dt);
    lastHp = hp;
    let q = Math.round(hp * 5) / 500;
    if (changed(hpFill, 'x', q)) hpFill.style.transform = 'scaleX(' + q + ')';
    q = Math.round(ghost * 5) / 500;
    if (changed(hpGhost, 'x', q)) hpGhost.style.transform = 'scaleX(' + q + ')';
    q = Math.ceil(hp);
    if (changed(hpNum, 'v', q)) hpNum.textContent = q;
    cls(hpBar, 'low', hp > 0 && hp < 30);

    const focus = Math.max(0, Math.min(100, fin(me.focus, 100)));
    q = Math.round(focus * 5) / 500;
    if (changed(foFill, 'x', q)) foFill.style.transform = 'scaleX(' + q + ')';
    q = Math.floor(focus);
    if (changed(foNum, 'v', q)) foNum.textContent = q;

    // ability slots
    const cds = me.cds || EMPTY;
    const e = elOk(me.el);
    for (let i = 0; i < NS; i++) {
      const s = slots[i];
      const cd = Math.max(0, fin(cds[SLOTS[i]], 0));
      if (cd > s.max) s.max = cd;
      if (cd <= 0) s.max = 0;
      q = s.max > 0 ? Math.round(cd / s.max * 100) / 100 : 0;
      if (changed(s.cd, 'f', q)) s.cd.style.setProperty('--cd', q);
      q = cd <= 0 ? 0 : cd < 1 ? Math.ceil(cd * 10) / 10 : Math.ceil(cd);
      if (changed(s.cdt, 'v', q)) s.cdt.textContent = q === 0 ? '' : q < 1 ? q.toFixed(1) : q;
      cls(s.el, 'cool', cd > 0);
      const a = ab(e, SLOTS[i]);
      cls(s.el, 'low', !!a && Number.isFinite(a.cost) && focus < a.cost);
      if (s.was > 0 && cd <= 0) { s.ping = 0.45; cls(s.el, 'ping', true); }
      s.was = cd;
      if (s.ping > 0) { s.ping -= dt; if (s.ping <= 0) cls(s.el, 'ping', false); }
    }
    const ult = Math.max(0, Math.min(100, fin(me.ult, 0)));
    q = Math.round(ult) / 100;
    if (changed(ultFill, 'u', q)) { ultFill.style.setProperty('--u', q); ultPct.textContent = Math.round(ult) + '%'; }
    cls(slotEls[5], 'ready', ult >= 100 && fin(cds.ult, 0) <= 0);
    cls(ultPct, 'hide', ult >= 100);
    const dashes = fin(me.dashes, 2);
    cls(dashEls[0], 'on', dashes >= 1); cls(dashEls[1], 'on', dashes >= 2);

    // wrath (me.rage 0..100, status.rage = seconds left): fills, pulses with its key at 100, drains while raging; the edge glows
    const rage = fin(me.rage, NaN), rg = Math.max(0, fin(st.rage, 0)), raging = rg > 0 && me.alive !== false;
    cls(wrRow, 'hide', false);       // always shown, empty at 0: the player should see there is a meter to fill
    wrMaxSeen = raging ? Math.max(wrMaxSeen, rg) : 0;
    const rk = kit(e, 'rage'); wrDur = fin(rk.time, 0) > 0 ? rk.time : fin(rk.dur, 0) > 0 ? rk.dur : wrMaxSeen || 12;      // rk.dur is the 0.9 s shock-ring animation; rk.time the 12 s of wrath
    q = raging ? Math.round(Math.min(1, rg / wrDur) * 200) / 200 : Math.round(Math.max(0, Math.min(100, fin(rage, 0))) * 2) / 200;
    if (changed(wrFill, 'x', q)) wrFill.style.transform = 'scaleX(' + q + ')';
    const full = !raging && fin(rage, 0) >= 100 && me.alive !== false;
    cls(wrBar, 'full', full); cls(wrBar, 'raging', raging); cls(wrKey, 'on', full); cls(wrGlow, 'on', raging);
    q = raging ? Math.ceil(rg) : full ? -1 : Math.floor(Math.max(0, fin(rage, 0)));
    if (changed(wrNum, 'v', q)) wrNum.textContent = q < 0 ? '' : raging ? q + 's' : q;

    // combo counter: my hits from this frame's spells events (the lead clears them each frame); 2 s apart at most
    const evs = ctx.spells && ctx.spells.events;
    if (Array.isArray(evs) && Number.isFinite(me.num)) for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || ev.type !== 'hit' || !Number.isFinite(ev.id) || Math.floor(ev.id / 1e6) !== me.num || ev.what === 'pass' || ev.what === 'guard' || ev.what === 'reflect') continue;
      if (cbT > 2) { cbHits = 0; cbTotal = 0; }
      cbHits = Math.max(cbHits + 1, Number.isFinite(ev.cn) ? ev.cn : 0); cbT = 0;      // ev.cn already counts this hit
      const k = ev.kind === 'melee' && Number.isFinite(ev.pow) ? ev.pow - 1 : -1, d = Number.isFinite(ev.dmg) ? ev.dmg : k >= 0 ? meleeDmg(k) : NaN;
      if (Number.isFinite(d) && d > 0) cbTotal += d;
      const nm = k >= 0 ? comboName(e, k) : '';
      if (nm) { txt(cbName, nm); cbNameT = 1.6; }
    }
    cbT += dt; if (cbNameT > 0) cbNameT -= dt;
    const cbOn = (cbHits >= 2 && cbT < 2) || cbNameT > 0;
    cls(cbBox, 'on', cbOn); cls(cbName, 'on', cbNameT > 0); cls(cbBox, 'solo', cbHits < 2 || cbT >= 2);
    if (cbOn) {
      txt(cbN, String(cbHits)); txt(cbDmg, cbTotal > 0 ? Math.round(cbTotal) + ' damage' : '');
      q = Math.round(Math.max(0, 1 - cbT / 0.16) * 20) / 20;
      if (changed(cbBox, 's', q)) cbBox.style.setProperty('--bump', (1 + q * 0.3).toFixed(2));
    }

    // finisher prompts over every finishable foe within 6 m; "near" when he is in reach for the grab (3 m)
    let fi = 0;
    const fsAll = Array.isArray(ctx.fighters) ? ctx.fighters : EMPTY, camF = ctx.cam;
    if (me.alive !== false && me.b && camF) for (let i = 0; i < fsAll.length && fi < fins.length; i++) {
      const f = fsAll[i];
      if (!finishable(f, me)) continue;
      const dx = f.b.x - me.b.x, dz = f.b.z - me.b.z, d = Math.sqrt(dx * dx + dz * dz);
      if (!(d <= FIN_R)) continue;
      if (typeof f.headPos === 'function') f.headPos(v3); else v3.set(f.b.x, f.b.y + 1.7, f.b.z);
      v3.y += 0.95; v3.project(camF);
      if (!(v3.z < 1 && v3.z > -1)) continue;
      const el = fins[fi++];
      el.style.transform = 'translate(' + ((v3.x * 0.5 + 0.5) * W).toFixed(1) + 'px,' + ((0.5 - v3.y * 0.5) * H).toFixed(1) + 'px) translate(-50%,-100%)';
      cls(el, 'on', true); cls(el, 'near', d <= 3);
    }
    for (; fi < fins.length; fi++) cls(fins[fi], 'on', false);

    // emote wheel: opens after T (touchpad) is held a moment; the controller picks (input.emoteN 0..3), the wheel shows it
    const inp = me.input || EMPTY, ewN = Number.isInteger(inp.emoteN) && inp.emoteN >= 0 && inp.emoteN < 4 ? inp.emoteN : -1;
    ewT = inp.emote && me.alive !== false && !menuOn ? ewT + dt : 0;
    cls(wheel, 'on', ewT >= 0.18);
    if (ewT >= 0.18) {
      const n = emotesOf(e);
      if (ewEl !== e) { ewEl = e; for (let i = 0; i < 4; i++) txt(ewOpts[i].nm, n[i]); }
      for (let i = 0; i < 4; i++) cls(ewOpts[i].el, 'sel', ewN === i);
      txt(ewHint, ewN >= 0 ? n[ewN] : padShown ? 'tilt to choose, let go' : '1–4 or move, let go of T');
    }

    // grab hint: lit with a foe in reach, "Throw" while holding one; flight: lit while flying, "hold" when airborne
    const holding = fin(st.hold, 0) > 0, flying = fin(st.fly, 0) > 0, air = !!me.b && me.b.onGround === false;
    txt(hGrabT, holding ? 'Throw' : 'Grab');
    cls(hGrab, 'on', holding || (me.alive !== false && foeInReach(me)));
    cls(hFly, 'on', flying);
    cls(hFly, 'ask', air && !flying && me.alive !== false);
    txt(hFlySub, flying ? (padShown ? 'R3 descend' : 'C descend') : air && me.alive !== false ? (padShown ? 'hold \u2715' : 'hold Space') : '');

    // statuses
    for (let i = 0; i < ST_KEYS.length; i++) {
      const k = ST_KEYS[i], v = Math.max(0, fin(st[k], 0));
      cls(stEls[k], 'on', v > 0);
      q = k === 'wet' ? Math.round(v) : Math.ceil(v * 10) / 10;
      if (v > 0 && changed(stVal[k], 'v', q)) stVal[k].textContent = k === 'wet' ? '×' + q : q.toFixed(1);
    }

    // crosshair: tighter while aiming, red on the foe the aim assist holds (main.js ctx.aimLock); charge ring, hit markers
    cls(xhair, 'aim', !!(me.input && me.input.aim)); cls(xhair, 'lock', !!ctx.aimLock);
    // the pad's power picker: R1 casts the marked power, L1 marks the next (input.js padSel)
    for (let i = 2; i <= 4; i++) { const on = padShown && !!me.input && me.input.sel === SLOTS[i]; cls(slotEls[i], 'psel', on); if (changed(slotEls[i], 'g', on ? 'R1' : 'L1')) slotEls[i].querySelector('.gp').textContent = on ? 'R1' : 'L1'; }
    if (wHint && me.weapon !== wHintId) { wHintId = me.weapon; const w = infoOf(me.el, me.weapon); txt(wHint, w ? w.name : 'Fists'); }
    const ch = Math.max(0, Math.min(1, fin(me.charge, 0)));
    cls(xhCharge, 'on', ch > 0);
    q = Math.round(ch * 200) / 200;
    if (changed(xhRing, 'c', q)) xhRing.style.strokeDasharray = (q * 83.333).toFixed(2) + ' 100';
    cls(xhCharge, 'p2', ch >= t2frac && ch < 0.999);
    cls(xhCharge, 'p3', ch >= 0.999);
    if (hitT > 0) hitT = Math.max(0, hitT - dt);
    q = Math.round(hitT / 0.2 * 50) / 50;
    if (changed(xhHit, 'o', q)) { xhHit.style.opacity = q; xhHit.setAttribute('transform', 'translate(32 32) scale(' + (1 + q * 0.25).toFixed(3) + ') translate(-32 -32)'); }
    if (killT > 0) killT = Math.max(0, killT - dt);
    q = Math.round(killT / 0.55 * 50) / 50;
    if (changed(xhKill, 'o', q)) { xhKill.style.opacity = q; xhKill.setAttribute('transform', 'translate(32 32) scale(' + (0.85 + q * 0.4).toFixed(3) + ') translate(-32 -32)'); }

    // damage direction arcs
    for (let i = 0; i < hurtArcs.length; i++) {
      const h = hurtArcs[i];
      if (h.t > 0) h.t = Math.max(0, h.t - dt);
      q = Math.round(h.t / 0.8 * 50) / 50;
      if (changed(h.el, 'o', q)) h.el.style.opacity = q;
    }

    // floating numbers: re-projected every frame so they stay on the spot that was hit
    const cam = ctx.cam;
    for (let i = 0; i < pops.length; i++) {
      const p = pops[i];
      if (p.t >= p.life) continue;
      p.t += dt;
      const k = Math.min(1, p.t / p.life);
      if (k >= 1 || !cam) { p.el.style.opacity = 0; p.t = p.life; continue; }
      const rise = 1 - (1 - k) * (1 - k);
      v3.set(p.x + p.dx * rise, p.y + 0.35 + rise * 1.1, p.z).project(cam);
      if (v3.z > 1 || v3.z < -1) { p.el.style.opacity = 0; continue; }
      const sx = (v3.x * 0.5 + 0.5) * W, sy = (0.5 - v3.y * 0.5) * H;
      const sc = p.s * (k < 0.12 ? 1.5 - k / 0.12 * 0.5 : 1);
      p.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%) scale(' + sc.toFixed(3) + ')';
      p.el.style.opacity = k > 0.6 ? ((1 - k) / 0.4).toFixed(2) : 1;
    }

    // screen overlays
    q = hp < 35 && me.alive !== false ? Math.round((35 - hp) / 35 * 50) / 50 : 0;
    if (changed(vignette, 'o', q)) vignette.style.opacity = q;
    cls(frost, 'on', fin(st.frozen, 0) > 0);
    cls(blind, 'on', !!(me.env && me.env.blind));
    const down = me.alive === false;
    cls(ko, 'on', down);
    if (down) {
      const r = fin(me.respawnIn, NaN);
      const m = ctx.match && ctx.match.state;
      const out = m && m.lives && m.lives[me.id] === 0;
      txt(koSub, out ? 'Out of lives. Watch the court.' : Number.isFinite(r) && r > 0 ? 'Rising again in' : 'Wait for the next round');
      q = Number.isFinite(r) && r > 0 && !out ? Math.ceil(r) : -1;
      if (changed(koCount, 'v', q)) koCount.textContent = q < 0 ? '' : q;
    }
  };

  // ---------------- 10 Hz: match bar, fighter list, scoreboard ----------------
  const teamsSeen = [];
  const byTeam = (a, b) => a - b;
  function teamOf(f) {
    const m = ctx.match;
    if (m && typeof m.teamOf === 'function') { try { const t = m.teamOf(f); if (Number.isFinite(t)) return t; } catch { /* fall through */ } }
    return fin(f.team, 0);
  }
  function teamColor(mode, team) {
    if (isTeams(mode)) return TEAM_COL[((team % 2) + 2) % 2];
    const fs = ctx.fighters || EMPTY;
    for (let i = 0; i < fs.length; i++) if (fs[i] && teamOf(fs[i]) === team) return /^#[0-9a-f]{6}$/i.test(fs[i].color) ? fs[i].color : elColor(fs[i].el);
    return '#d9b56c';
  }
  function teamLabel(mode, team) {
    if (isTeams(mode)) return TEAM_NAME[((team % 2) + 2) % 2];
    const fs = ctx.fighters || EMPTY;
    for (let i = 0; i < fs.length; i++) if (fs[i] && teamOf(fs[i]) === team) return typeof fs[i].name === 'string' ? fs[i].name.slice(0, 16) : '';
    return '';
  }

  const sidePts = [];
  // one entry per fighter for the ranking in rules.js: kills, deaths, points from the host's stats; team from the match
  function entriesOf(m, fs, nf) {
    const out = [], st = m && m.stats && typeof m.stats === 'object' ? m.stats : EMPTY;
    for (let i = 0; i < nf; i++) { const f = fs[i]; if (!f) continue; const e = st[f.id]; out.push({ id: f.id, num: fin(f.num, i), k: e ? fin(e.k, 0) : 0, d: e ? fin(e.d, 0) : 0, p: e ? fin(e.p, 0) : 0, team: teamOf(f), f }); }
    return out;
  }
  let lastMyP = 0;
  function slow() {
    const me = ctx.me, fs = Array.isArray(ctx.fighters) ? ctx.fighters : EMPTY, nf = Math.min(8, fs.length || 0);
    const m = ctx.match && ctx.match.state;
    const mode = m && m.mode;

    // ---- match bar ----
    cls(mbar, 'on', !!m && !!me && !lobbyOn);
    if (m) {
      const lvEach = mode === 'ffa' || mode === 'teams' ? livesFor(mode, m.settings && m.settings.lives) : 0;
      txt(mMode, modeName(mode, nf) + (isDeathmatch(mode) && m.target > 0 ? ' \u00b7 first to ' + m.target : lvEach > 1 ? ' \u00b7 ' + lvEach + ' lives' : ''));
      txt(mPhase, PHASE[m.phase] || '');
      const r = fin(m.round, 0);
      if (changed(mRound, 'r', r)) mRound.textContent = r > 0 ? 'Round ' + r : '';
      const timed = m.phase === 'countdown' || m.phase === 'fight' || m.phase === 'roundEnd';
      const secs = timed ? Math.max(0, Math.ceil(fin(m.t, 0))) : -1;
      if (changed(mTimer, 's', secs)) mTimer.textContent = secs < 0 ? '—' : m.phase === 'countdown' ? String(secs) : (secs / 60 | 0) + ':' + String(secs % 60).padStart(2, '0');
      cls(mTimer, 'urgent', m.phase === 'fight' && secs >= 0 && secs <= 10);
      // warm-up: everyone sees the realm; the host is told where the realm, mode and AI seats are chosen
      const warm = m.phase === 'warmup' && !hostOn && !lobbyOn, realm = arenaName(curArena());
      cls(mWait, 'hide', !warm);
      cls(mPractice, 'hide', !(m.phase === 'warmup' && !lobbyOn));      // player.js PRACTICE: the meters refill in warm-up
      if (warm) txt(mWait, (realm ? realm + ' \u00b7 ' : '') + (isHost() ? (padShown ? 'Options, then Match settings: game type, realm, lives, AI' : 'H: match settings \u00b7 game type, realm, lives, AI') : 'Warm-up \u00b7 waiting for the host to begin'));

      // score pips: one group per side (teams), per fighter (duel, ffa); none in the trial
      teamsSeen.length = 0;
      if (WIN[mode]) {
        for (let i = 0; i < nf; i++) { const f = fs[i]; if (!f) continue; const t = teamOf(f); if (teamsSeen.indexOf(t) < 0) teamsSeen.push(t); }
        teamsSeen.sort(byTeam);
      } else if (isDeathmatch(mode)) {      // deathmatch: points. Team Deathmatch shows the two teams, Deathmatch the two best fighters
        const ent = entriesOf(m, fs, nf);
        sidePts.length = 0;
        if (mode === 'tdm') { const tt = teamTotals(ent, e => e.team); teamsSeen.push(0, 1); sidePts[0] = tt[0] ? tt[0].p : 0; sidePts[1] = tt[1] ? tt[1].p : 0; }
        else { const top = rankEntries(ent).slice(0, 2); for (const e of top) { teamsSeen.push(e.team); sidePts[e.team] = e.p; } }
      }
      const scores = m.scores || EMPTY, need = WIN[mode] || 0;
      for (let g = 0; g < groups.length; g++) {
        const G = groups[g], on = g < teamsSeen.length;
        cls(G.el, 'hide', !on);
        if (!on) continue;
        const t = teamsSeen[g];
        const col = teamColor(mode, t);
        if (changed(G.el, 'c', col)) G.el.style.setProperty('--c', col);
        txt(G.nm, teamLabel(mode, t) + (isDeathmatch(mode) ? ' \u00b7 ' + fin(sidePts[t], 0) : ''));
        const won = fin(scores[t], 0);
        for (let p = 0; p < 3; p++) { cls(G.pips[p], 'hide', p >= need); cls(G.pips[p], 'on', p < won); }
      }
      // lives (free-for-all)
      const showLives = (mode === 'ffa' || (mode === 'teams' && lvEach > 1)) && m.lives;
      for (let i = 0; i < 8; i++) {
        const L = lives[i], f = showLives && i < nf ? fs[i] : null;
        cls(L.el, 'hide', !f);
        if (!f) continue;
        const n = Math.max(0, Math.min(5, fin(m.lives[f.id], 0) | 0));
        txt(L.nm, typeof f.name === 'string' ? f.name.slice(0, 16) : '');
        txt(L.b, n ? LIVES[n] : '✕');
        cls(L.el, 'out', n === 0);
        if (changed(L.el, 'c', f.el)) L.el.style.setProperty('--c', elColor(f.el));
      }
    } else cls(mWait, 'hide', true);

    // ---- fighter list: element colour, name, health; grouped under Sun / Moon in teams mode ----
    const myTeam = me ? teamOf(me) : null, teams = isTeams(mode);
    order.length = 0;
    for (let i = 0; i < nf; i++) if (fs[i]) order.push(i);
    if (teams) order.sort((a, b) => (teamOf(fs[a]) & 1) - (teamOf(fs[b]) & 1) || a - b);
    else if (m && m.stats && (isDeathmatch(mode))) order.sort((a, b) => fin((m.stats[fs[b].id] || EMPTY).p, 0) - fin((m.stats[fs[a].id] || EMPTY).p, 0) || a - b);
    let key = teams ? 't' : 'f';
    for (let j = 0; j < order.length; j++) key += teams ? (teamOf(fs[order[j]]) & 1) : '';
    if (key !== rosterKey) {                // move the headings in front of each team's first row
      rosterKey = key;
      for (let t = 0; t < 2; t++) {
        let first = -1;
        for (let j = 0; j < order.length && teams; j++) if ((teamOf(fs[order[j]]) & 1) === t) { first = j; break; }
        cls(fheads[t], 'hide', first < 0);
        if (first >= 0) flist.insertBefore(fheads[t], rows[first].el);
      }
    }
    if (!me) { cls(fheads[0], 'hide', true); cls(fheads[1], 'hide', true); rosterKey = ''; }
    for (let i = 0; i < 8; i++) {
      const R = rows[i], f = i < order.length ? fs[order[i]] : null;
      cls(R.el, 'hide', !f || !me);
      if (!f || !me) continue;
      txt(R.nm, typeof f.name === 'string' ? f.name.slice(0, 16) : '?');
      if (changed(R.el, 'el', f.el)) R.el.style.setProperty('--c', elColor(f.el));
      const t = teams ? teamOf(f) & 1 : -1;
      if (changed(R.el, 'tc', t)) { cls(R.el, 'teamed', t >= 0); if (t >= 0) R.el.style.setProperty('--tc', TEAM_COL[t]); }
      const isMe = f === me, ally = !isMe && teams && teamOf(f) === myTeam, down = f.alive === false;
      const sk = m && m.stats ? m.stats[f.id] : null, role = isMe ? 'you' : ally ? 'ally' : f.bot ? 'AI' : '';
      txt(R.tag, sk ? (role ? role + ' \u00b7 ' : '') + fin(sk.k, 0) + 'K' : role);
      cls(R.el, 'me', isMe); cls(R.el, 'ally', ally); cls(R.el, 'ko', down);
      const hp = Math.max(0, Math.min(100, fin(f.hp, 100)));
      txt(R.hpn, down ? 'down' : String(Math.ceil(hp)));
      if (ctx.voice && f) cls(R.el, 'talk', ctx.voice.speaking(f.id) > 0.12);
      const q = down ? 0 : Math.round(hp) / 100;
      if (changed(R.fill, 'x', q)) R.fill.style.transform = 'scaleX(' + q + ')';
    }

    // ---- +points for the person ----
    const myP = m && m.stats && me && m.stats[me.id] ? fin(m.stats[me.id].p, 0) : 0;
    if (me && myP > lastMyP && m.phase === 'fight') { const d = myP - lastMyP; hud.toast('+' + d + (d > 1 ? ' points · finisher' : ' point'), 1.2); }
    lastMyP = myP;

    // ---- results: the match is over ----
    const resOn = !!m && m.phase === 'matchEnd' && !!me && !lobbyOn;
    cls(resEl, 'on', resOn);
    if (resOn) renderResults(m, fs, nf, me, mode);

    // ---- host panel: seats ----
    if (hostOn) hostSeats();

    // ---- scoreboard ----
    if (sbOn) {
      txt(sbTitle, m && MODE[mode] ? modeName(mode, nf) : 'The Court');
      const dmSub = m && isDeathmatch(mode) ? (m.target > 0 ? 'First to ' + m.target + ' \u00b7 ' : '') + (m.phase === 'fight' ? (Math.max(0, Math.ceil(fin(m.t, 0))) / 60 | 0) + ':' + String(Math.max(0, Math.ceil(fin(m.t, 0))) % 60).padStart(2, '0') + ' left' : '') : '';
      const realm = arenaName(curArena());
      txt(sbSub, dmSub ? (realm ? realm + ' \u00b7 ' : '') + dmSub : (realm ? realm + (m && fin(m.round, 0) > 0 ? ' \u00b7 ' : '') : '') + (m && fin(m.round, 0) > 0 ? 'Round ' + m.round + (PHASE[m.phase] ? ' · ' + PHASE[m.phase] : '') : ''));
      for (let i = 0; i < 8; i++) {
        const S = sbr[i], f = i < order.length ? fs[order[i]] : null;
        cls(S.tr, 'hide', !f);
        if (!f) continue;
        txt(S.nm, typeof f.name === 'string' ? f.name.slice(0, 22) + (f.bot && !/\(bot\)/.test(f.name) ? ' (bot)' : '') : '?');
        if (changed(S.dot, 'el', f.el)) S.dot.style.setProperty('--c', elColor(f.el));
        txt(S.school, has(EL, f.el) || has(COL, f.el) ? devaOf(f.el) + ' \u00b7 ' + nameOf(f.el) : '–');
        const t = teamOf(f);
        txt(S.side, isTeams(mode) ? TEAM_NAME[((t % 2) + 2) % 2] : isDeathmatch(mode) ? '–' : m && m.scores ? fin(m.scores[t], 0) + ' won' : '–');
        const sk = m && m.stats ? m.stats[f.id] : null;
        txt(S.k, sk ? String(fin(sk.k, 0)) : '–'); txt(S.d, sk ? String(fin(sk.d, 0)) : '–'); txt(S.p, sk ? String(fin(sk.p, 0)) : '–');
        const lv = m && m.lives ? m.lives[f.id] : undefined;
        txt(S.lives, Number.isFinite(lv) ? String(lv) : '–');
        txt(S.hp, f.alive === false ? 'down' : String(Math.ceil(Math.max(0, fin(f.hp, 100)))));
        cls(S.tr, 'me', f === me); cls(S.tr, 'ko', f.alive === false);
      }
    }
  }

  // =====================================================================
  // one-shot calls
  // =====================================================================
  hud.toast = (text, secs = 2.5) => { toastEl.textContent = text == null ? '' : String(text).slice(0, 160); toastT = Math.max(0.3, fin(secs, 2.5)); cls(toastEl, 'on', true); };
  hud.card = (title, sub, secs = 2.2) => {
    cardTitle.textContent = title == null ? '' : String(title).slice(0, 60);
    cardSub.textContent = sub == null ? '' : String(sub).slice(0, 120);
    cardT = Math.max(0.3, fin(secs, 2.2)); cls(cardEl, 'on', true);
  };
  // el (optional): the deva of whoever the line is about; its colour edges the line, so a seventh deva needs nothing here
  hud.feed = (text, el) => {
    const l = feedLines[feedLines.length - 1];                // the oldest line moves to the top
    feedLines.pop(); feedLines.unshift(l);
    l.el.textContent = text == null ? '' : String(text).slice(0, 140);
    l.el.style.setProperty('--c', validEl(el) ? elColor(el) : 'var(--gold)');
    feedBox.insertBefore(l.el, feedBox.firstChild);
    l.t = 0; cls(l.el, 'on', true);
  };
  hud.hitMarker = kill => { if (kill) killT = 0.55; else hitT = 0.2; };
  let hurtI = 0;
  hud.hurtFrom = angle => {
    if (!Number.isFinite(angle) || !hurtArcs.length) return;
    const h = hurtArcs[hurtI]; hurtI = (hurtI + 1) % hurtArcs.length;
    h.t = 0.8;
    h.el.setAttribute('transform', 'rotate(' + (angle * 180 / Math.PI).toFixed(1) + ')');
  };
  hud.pop = (x, y, z, text, color) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const p = pops[popI]; popI = (popI + 1) % pops.length;
    p.x = x; p.y = y; p.z = z; p.t = 0;
    const s = text == null ? '' : String(text).slice(0, 12);
    const n = Math.abs(parseFloat(s)) || 0;
    p.s = 0.85 + Math.min(n, 50) / 32;                        // 5 -> ~1, 50 -> ~2.4
    p.life = 0.75 + Math.min(n, 50) / 100;
    p.dx = (Math.random() - 0.5) * 0.8;
    p.el.textContent = s;
    p.el.style.color = typeof color === 'string' && /^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i.test(color) ? color : Number.isFinite(color) ? '#' + (color & 0xffffff).toString(16).padStart(6, '0') : '#fff';
  };

  // ---------------- host panel ----------------
  // Fighters in the court = room size 2..6 (people + AI). AI fighters: None, 1..5, or Fill (AI brings the court up to the room size
  // and steps aside as people join). Mode: auto picks by fighter count; Free-for-all needs 3 or more, Teams 4 or 6 (two teams only).
  // AI skill 0 Easy .. 3 Master. Finishers: on by default.
  const hostEl = $('host'), hMode = $('host-mode'), hBots = $('host-bots'), hSkill = $('host-skill'), hStart = $('host-start'), hSeats = $('host-seats'), hFin = $('host-fin'), hSize = $('host-size');
  const hArenas = $('host-arenas'), hArenaNote = $('host-arena-note');
  let arenaBtns = [];
  const hostSet = { mode: 'auto', size: 4, bots: 'fill', skill: 1 };      // skill 1 Normal by default (Hard was the default and beat most players)      // bots: 'fill' or a count 0..5
  let hostOn = false, hostCb = null;
  const segBtns = box => (box && box.querySelectorAll ? Array.from(box.querySelectorAll('[data-v]')) : []);
  if (hMode) { hMode.textContent = ''; for (const t of GAME_TYPES) { const b = mk('button', '', hMode); b.type = 'button'; b.dataset.v = t.id; b.textContent = t.name; b.title = t.blurb; } }      // the one list of game types (rules.js)
  Object.assign(hostSet, { lives: null, kills: null, minutes: 5, regen: true, pickups: true });
  const hLives = $('host-lives'), hKills = $('host-kills'), hMin = $('host-min'), hRegen = $('host-regen'), hLotus = $('host-lotus'), hxLives = $('hx-lives'), hxKills = $('hx-kills'), hxMin = $('hx-min');
  const botBtns = segBtns(hBots), modeBtns = segBtns(hMode), sizeBtns = segBtns(hSize), skillBtns = segBtns(hSkill);
  function seg(box, key, num) {
    if (!box) return;
    box.addEventListener('click', e => {
      const b = e.target && e.target.closest && e.target.closest('[data-v]');
      if (!b || b.disabled) return;
      hostSet[key] = num && b.dataset.v !== 'fill' ? Number(b.dataset.v) : b.dataset.v;
      for (const x of segBtns(box)) cls(x, 'sel', x === b);
      if (key === 'mode' && b.dataset.v === 'teams3') { hostSet.size = 6; hostSet.bots = 'fill'; }      // 3 v 3 is six fighters: AI fills the court
      if (key === 'size' || key === 'bots' || key === 'mode') hostSeats();
    });
  }
  seg(hMode, 'mode', false); seg(hSize, 'size', true); seg(hBots, 'bots', true); seg(hSkill, 'skill', true);
  const segSet = (box, fn) => { if (box) box.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('[data-v]'); if (!b || b.disabled) return; fn(b.dataset.v); hostSeats(); }); };
  segSet(hLives, v => { hostSet.lives = v === 'def' ? null : Number(v); }); segSet(hKills, v => { hostSet.kills = v === 'def' ? null : Number(v); }); segSet(hMin, v => { hostSet.minutes = Number(v); });
  if (hRegen) hRegen.addEventListener('change', () => { hostSet.regen = !!hRegen.checked; }); if (hLotus) hLotus.addEventListener('change', () => { hostSet.pickups = !!hLotus.checked; });
  function humans() { let n = 0; const fs = Array.isArray(ctx.fighters) ? ctx.fighters : EMPTY; for (let i = 0; i < fs.length; i++) if (fs[i] && !fs[i].bot) n++; return Math.max(1, Math.min(MAXF, n)); }
  const aiOf = (v, free) => (v === 'fill' ? free : Math.min(free, v | 0));
  const modeOk = (v, n) => v === 'auto' || v === 'trial' || (v === 'duel' && n === 2) || (v === 'ffa' && n >= 3) || ((v === 'teams' || v === 'tdm') && canTeams(n)) || (v === 'dm' && n >= 2);      // 3 v 3 is always offered: choosing it fills the court
  // how many AI seats the current choice takes now; greys out the room sizes, counts and modes that do not fit
  function hostSeats() {
    const h = humans(), free = Math.max(0, hostSet.size - h);
    if (hostSet.size < h) hostSet.size = h < 2 ? 2 : h;
    if (hostSet.bots !== 'fill' && !(hostSet.bots <= free)) hostSet.bots = 'fill';      // a human joined or the room shrank: the old count no longer fits
    for (const b of sizeBtns) { b.disabled = Number(b.dataset.v) < h; cls(b, 'sel', Number(b.dataset.v) === hostSet.size); }
    for (const b of botBtns) { const v = b.dataset.v; b.disabled = v !== 'fill' && Number(v) > free; cls(b, 'sel', v === String(hostSet.bots)); }
    for (const b of skillBtns) cls(b, 'sel', Number(b.dataset.v) === hostSet.skill);
    const ai = aiOf(hostSet.bots, free), n = h + ai;
    if (!modeOk(hostSet.mode, n)) hostSet.mode = 'auto';
    const ty = GAME_TYPES.find(t => t.id === hostSet.mode) || GAME_TYPES[0];
    cls(hxLives, 'hide', !ty.lives); cls(hxKills, 'hide', !ty.target); cls(hxMin, 'hide', !ty.target);
    for (const b of segBtns(hLives)) cls(b, 'sel', b.dataset.v === (hostSet.lives === null ? 'def' : String(hostSet.lives)));
    for (const b of segBtns(hKills)) cls(b, 'sel', b.dataset.v === (hostSet.kills === null ? 'def' : String(hostSet.kills)));
    for (const b of segBtns(hMin)) cls(b, 'sel', b.dataset.v === String(hostSet.minutes));
    if (hRegen && hRegen.checked !== hostSet.regen) hRegen.checked = hostSet.regen; if (hLotus && hLotus.checked !== hostSet.pickups) hLotus.checked = hostSet.pickups;
    for (const b of modeBtns) { b.disabled = !modeOk(b.dataset.v, n); cls(b, 'sel', b.dataset.v === hostSet.mode); }
    const auto = modeName(AUTO[Math.min(MAXF, n)], n);
    txt(hSeats, h + (h === 1 ? ' human' : ' humans') + ' · AI takes ' + (ai === 0 ? 'no seats' : ai === 1 ? '1 seat' : ai + ' seats') + ' · ' + n + (n === 1 ? ' fighter' : ' fighters') +
      (hostSet.mode === 'auto' ? ' · Auto: ' + auto : hostSet.mode === 'teams' || hostSet.mode === 'tdm' ? ' · ' + modeName('teams', n) : '') + (free === 0 ? ' (the court is full)' : ''));
    return ai;
  }
  hStart.addEventListener('click', () => {
    if (typeof hostCb !== 'function') return;
    hostSeats();
    try { if (ctx.net && typeof ctx.net.setCap === 'function') ctx.net.setCap(hostSet.size); } catch (e) { console.error(e); }      // the room size the server lets people in up to
    try { hostCb({ mode: hostSet.mode, bots: hostSet.bots === 'fill' ? 'fill' + hostSet.size : hostSet.bots, skill: hostSet.skill, finishers: hFin.checked !== false, lives: hostSet.lives, kills: hostSet.kills, minutes: hostSet.minutes, regen: hostSet.regen, pickups: hostSet.pickups }); } catch (e) { console.error(e); }
  });
  hud.showHost = (on, onStart) => {
    hostOn = !!on; if (typeof onStart === 'function') hostCb = onStart;
    if (hostOn) {      // start from what the room has now: its size, and the AI seats and level the last settings chose
      const cap = ctx.net && Number.isInteger(ctx.net.cap) ? ctx.net.cap : 0; if (cap >= 2) hostSet.size = cap;
      const st = ctx.match && ctx.match.state && ctx.match.state.settings;
      if (st) { if (Number.isInteger(st.skill)) hostSet.skill = st.skill; if (typeof st.bots === 'string') hostSet.bots = 'fill'; else if (Number.isInteger(st.bots)) hostSet.bots = st.bots;
        if (GAME_TYPES.some(t => t.id === st.mode)) hostSet.mode = st.mode; hostSet.lives = Number.isInteger(st.lives) ? st.lives : null; hostSet.kills = Number.isInteger(st.kills) ? st.kills : null; hostSet.minutes = Number.isInteger(st.minutes) ? st.minutes : 5; hostSet.regen = st.regen !== false; hostSet.pickups = st.pickups !== false; }
    }
    cls(hostEl, 'on', hostOn); if (hostOn) hostSeats(); else blurIn(hostEl); slow();
  };

  // ---------------- scoreboard ----------------
  hud.scoreboard = on => { sbOn = !!on; cls(sb, 'on', sbOn); if (sbOn) slow(); };

  // ---------------- cinematics: letterbox bars in and the HUD out (eased in CSS), and full-screen clips ----------------
  hud.cine = on => { cineOn = !!on; cls(ui, 'cine', cineOn); cls(cineEl, 'on', cineOn); if (plates) plates.setVisible(!cineOn && !!ctx.me && !lobbyOn); };
  // plays a clip over everything; any key, click or pad button skips. Always resolves (true when it played to the end or was
  // skipped, false when the file failed), so a missing clip never holds the game. One at a time: a second call ends the first.
  // a cut-in: the clip plays in a slanted band over the upper screen, muted, taking no input; the game goes on underneath
  const ciBox = $('cutin'), ciVid = $('ci-video'); let ciT = 0;
  hud.cutin = url => {
    if (typeof url !== 'string' || !url || !ciVid || typeof ciVid.play !== 'function') return;
    const end = () => { clearTimeout(ciT); cls(ciBox, 'on', false); ciVid.onended = ciVid.onerror = null; try { ciVid.pause(); } catch { /* gone */ } };
    end(); ciVid.muted = true; ciVid.src = url; ciVid.onended = ciVid.onerror = end; ciT = setTimeout(end, 3200);
    const p = ciVid.play(); if (p && p.then) p.then(() => cls(ciBox, 'on', true), end); else cls(ciBox, 'on', true);
  };
  let csDone = null;
  hud.cutscene = url => new Promise(resolve => {
    if (csDone) csDone(false);
    if (typeof url !== 'string' || !url || !csVid || typeof csVid.play !== 'function') { resolve(false); return; }
    let over = false, raf = 0, armed = false;
    const prev = [];
    const end = ok => {
      if (over) return; over = true; csDone = null;
      clearTimeout(guard); if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      for (const t of ['keydown', 'pointerdown']) window.removeEventListener && window.removeEventListener(t, skip, true);
      csVid.onended = csVid.onerror = null; try { csVid.pause(); csVid.removeAttribute('src'); csVid.load(); } catch { /* already gone */ }
      cls(csBox, 'on', false); resolve(ok);
    };
    const skip = e => { if (!armed) return; if (e && e.preventDefault) e.preventDefault(); if (e && e.stopPropagation) e.stopPropagation(); end(true); };
    const poll = () => {                                      // pad: any button pressed after the clip began (held ones must be let go first)
      if (over) return;
      const pads = navigator.getGamepads ? navigator.getGamepads() : null; let any = false;
      if (pads) for (const g of pads) if (g && g.buttons) for (let i = 0; i < g.buttons.length; i++) { const on = !!(g.buttons[i] && g.buttons[i].pressed); if (on && !prev[i] && armed) any = true; prev[i] = on; }
      if (any) return end(true);
      raf = requestAnimationFrame(poll);
    };
    csDone = end;
    const guard = setTimeout(() => { if (!(csVid.readyState >= 2)) end(false); }, 5000);   // nothing to show after 5 s: give up
    csVid.onended = () => end(true); csVid.onerror = () => end(false);
    csVid.muted = false; csVid.src = url; cls(csBox, 'on', true);
    setTimeout(() => { armed = true; }, 250);                // the key that started it must not skip it
    for (const t of ['keydown', 'pointerdown']) window.addEventListener && window.addEventListener(t, skip, true);
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(poll);
    let p; try { p = csVid.play(); } catch { end(false); return; }
    if (p && p.catch) p.catch(() => { csVid.muted = true; const q = csVid.play(); if (q && q.catch) q.catch(() => end(false)); });   // autoplay rules: try muted once
  });

  // ---------------- pause menu: hud.menu(on), hud.menu.isOpen(), callbacks set by the lead ----------------
  const menuEl = $('menu'), mVol = $('menu-volume'), mVolVal = $('menu-vol-val'), mFx = $('menu-fx'), mHost = $('menu-host'), mArena = $('menu-arena');
  let menuOn = false;
  const call = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch (e) { console.error(e); } } };
  // the settings block (volume, voice, graphics, frame rate, brightness, effects) is one set of controls: it sits in the pause
  // menu while that is open and on the front's Options screen while that shows, so both always agree
  const setBox = $('settings'), optBox = $('opt-box'), menuSide = $('menu-side'), setFps = $('set-fps'), setBright = $('set-bright'), setBrightVal = $('set-bright-val');
  const menu = on => {
    menuOn = on === undefined ? !menuOn : !!on; cls(menuEl, 'on', menuOn);
    if (menuOn) { if (menuSide && setBox) menuSide.insertBefore(setBox, $('menu-moves')); showBright(); if (mRoom) { const c = ctx.net && typeof ctx.net.code === 'string' ? ctx.net.code : ''; mRoom.textContent = c ? (c === 'MAIN' ? 'Room MAIN (your network)' : 'Room code ' + c) : ''; } }
    if (!menuOn) { blurIn(menuEl); if (ptOn) padTest(false); }
    return menuOn;
  };
  menu.isOpen = () => menuOn;
  menu.onVolume = null; menu.onEffects = null; menu.onLeave = null; menu.onResume = null;
  menu.onHost = null;      // optional: the lead's own way to open the host panel; without it the H key is pressed for the player
  hud.menu = menu;
  $('menu-resume').addEventListener('click', () => { menu(false); call(menu.onResume); });
  $('menu-leave').addEventListener('click', () => { menu(false); call(menu.onLeave); });
  // a key tap the game reads exactly as if it were typed (input.js listens on window): lets a pad reach H, the host panel
  function keyTap(code, key) { if (typeof KeyboardEvent !== 'function' || !window.dispatchEvent) return; for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code, key })); }
  mHost.addEventListener('click', () => { menu(false); if (typeof menu.onHost === 'function') call(menu.onHost); else keyTap('KeyH', 'h'); });
  mVol.addEventListener('input', () => { const v = Math.max(0, Math.min(100, Number(mVol.value) || 0)); mVolVal.textContent = v; call(menu.onVolume, v / 100); });
  mFx.addEventListener('change', () => call(menu.onEffects, !!mFx.checked));
  // graphics tier: the lead fills the list (setQuality(tier, tiers)) and gets the player's pick through onQuality
  const mInvite = $('menu-invite'), mRoom = $('menu-room');
  if (mInvite) mInvite.addEventListener('click', () => {
    let link = ''; try { link = ctx.net && typeof ctx.net.inviteUrl === 'function' ? ctx.net.inviteUrl() : ''; } catch { /* none */ }
    if (!link) return;
    const done = () => { mInvite.textContent = 'Link copied'; setTimeout(() => { mInvite.textContent = 'Copy invite link'; }, 1400); };
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(link).then(done, () => {}); return; } } catch { /* fall through */ }
    try { const ta = document.createElement('textarea'); ta.value = link; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch { /* selectable below */ }
  });
  const mQ = $('menu-quality'); menu.onQuality = null;
  menu.setQuality = (t, list) => { if (!mQ) return; if (list) mQ.replaceChildren(...list.map(v => Object.assign(document.createElement('option'), { value: v, textContent: v[0].toUpperCase() + v.slice(1) }))); mQ.value = t; };
  if (mQ) mQ.addEventListener('change', () => call(menu.onQuality, mQ.value));
  // frame rate: Smooth (60) or Unlimited (0); main.js wires setFps / onFps to quality.js
  menu.onFps = null;
  menu.setFps = n => { for (const b of segBtns(setFps)) cls(b, 'sel', Number(b.dataset.v) === Number(n)); };
  setFps.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('[data-v]'); if (!b) return; const n = Number(b.dataset.v); menu.setFps(n); call(menu.onFps, n); });
  // brightness -1..+1: main.js / quality.js keep and save it (ctx.brightness(), ctx.setBrightness(v)); the slider only shows and sets it
  const brightNow = () => { try { const v = typeof ctx.brightness === 'function' ? Number(ctx.brightness()) : 0; return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0; } catch { return 0; } };
  function showBright(v = brightNow()) { v = Math.round(v * 10) / 10; setBright.value = String(v); txt(setBrightVal, v > 0 ? '+' + v.toFixed(1) : v < 0 ? '\u2212' + (-v).toFixed(1) : '0'); }
  setBright.addEventListener('input', () => {
    const v = Math.max(-1, Math.min(1, Math.round((Number(setBright.value) || 0) * 10) / 10));
    if (typeof ctx.setBrightness === 'function') { try { ctx.setBrightness(v); } catch (e) { console.error(e); } }
    showBright(v);
  });

  // ---------------- move list (M, the pause menu, the lobby cards): hud.moves(on, el), hud.moves.isOpen() ----------------
  const mvBox = $('moves'), mvTitle = $('mv-title'), mvSub = $('mv-sub'), mvTabs = $('mv-tabs'), mvPow = $('mv-powers'), mvShared = $('mv-shared');
  const tabBtns = mvTabs.querySelectorAll ? Array.from(mvTabs.querySelectorAll('[data-el]')) : [];
  function keyCell(parent, k, pre) {
    const c = mk('div', 'mv-k', parent);
    if (!k) { mk('span', 'or', c).textContent = 'automatic'; return; }
    if (pre) mk('span', 'or', c).textContent = pre;
    for (const t of k[0]) mk('kbd', '', c).textContent = t;
    mk('span', 'or', c).textContent = '/';
    for (const t of k[1]) mk('span', 'gp', c).textContent = t;
  }
  function mvRow(parent, k, pre, isNew) {
    const el = mk('div', 'mv-row', parent);
    keyCell(el, k, pre);
    const t = mk('div', 'mv-t', el), b = mk('b', '', t), d = mk('span', '', t), n = mk('div', 'mv-n', el);
    cls(el, 'new', !!isNew);
    return { el, b, d, n };
  }
  const powRows = SLOTS.map(slot => mvRow(mvPow, KEYS[slot], slot === 'heavy' ? 'hold' : slot === 'primary' ? 'aim' : '', slot[0] === 't'));
  // round 4 sections: Combos (COMBOS and the deva's signature ender) and Wrath, Finisher, Emotes. Combo rows are made as the
  // table needs them and hidden when it shrinks (the key cell is rebuilt only when the string changes)
  const mvCombo = $('mv-combos'), mvWrath = $('mv-wrath'), comboRows = [];
  const seqKeys = seq => { const k = [[], []]; for (const ch of String(seq || '')) { if (ch === 'M') continue; const t = TOK[ch] || [[ch], [ch]]; k[0].push(...t[0]); k[1].push(...t[1]); } return k; };
  const wrRows = { awake: mvRow(mvWrath, [['V'], ['L3+R3']], 'at 100', 1), strike: mvRow(mvWrath, null, '', 1), fin: mvRow(mvWrath, [['G'], ['L3']], 'low foe', 1),
    emote: mvRow(mvWrath, [['T'], ['Touchpad']], 'hold', 1) };
  const sharedRows = SHARED.map(m => mvRow(mvShared, m.k, m.pre, m.isNew));
  const num = v => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '');
  function renderMoves() {
    const el = elOk(mvEl), deva = devaOf(el);
    mvBox.style.setProperty('--el', elColor(el));
    txt(mvTitle, deva + ' \u00b7 ' + nameOf(el));
    txt(mvSub, (avail(el) ? tagOf(el) : 'Not in this build yet') + '. Press M to close; the fight goes on behind this list.');
    for (const b of tabBtns) { cls(b, 'sel', b.dataset.el === el); b.disabled = !avail(b.dataset.el); }
    for (let i = 0; i < NS; i++) {
      const slot = SLOTS[i], a = kit(el, slot), R = powRows[i];
      txt(R.b, SLOT_LBL[slot] + ' · ' + abName(el, slot));
      txt(R.d, str(a.desc, '–'));
      const cost = Number.isFinite(a.cost) && a.cost > 0 ? (slot === 'heavy' && Number.isFinite(a.cost3) ? a.cost + '–' + a.cost3 : String(a.cost)) + ' focus' + (slot === 'primary' ? ' a hit' : '') : '';
      const cd = slot === 'ult' ? 'meter at 100%' : slot !== 'primary' && Number.isFinite(a.cd) && a.cd >= 1 ? 'cd ' + num(a.cd) + ' s' : '';
      txt(R.n, cd && cost ? cd + ' · ' + cost : cd || cost || (a.name ? '' : '–'));
    }
    const g = kit(el, 'grab'), fl = kit(el, 'fly');
    for (let i = 0; i < SHARED.length; i++) {
      const m = SHARED[i], R = sharedRows[i];
      if (m.id === 'weapon') {
        const pl = ctx.me, wid = pl && pl.el === el && pl.weapon ? pl.weapon : weaponOf(el), w = infoOf(el, wid), W = kitOf(el)[0] === wid;
        if (w) {
          txt(R.b, 'Weapon \u00b7 ' + w.name + (W ? ' \u2605' : ''));
          txt(R.d, w.desc + ' Press B in the warm-up to change it. The element rides every blow; the weapon changes the speed, the reach and the finisher; kicks are the foot\'s.');
          txt(R.n, 'damage x' + num(w.dmg) + ' \u00b7 time x' + num(w.spd) + ' \u00b7 reach ' + (w.reach >= 0 ? '+' : '') + num(w.reach) + ' m' + (w.bow ? ' \u00b7 arrows x' + num(w.bow.dmg) : ''));
        } else { txt(R.b, 'Weapon'); txt(R.d, ''); txt(R.n, ''); }
      } else if (m.id === 'grab') {
        txt(R.b, 'Grab and throw · ' + str(g.name, '–'));
        txt(R.d, str(g.desc, 'Grab a foe in reach.') + ' G or Strike throws. It beats a guard; a blow of 8 or more breaks the hold.');
        txt(R.n, Number.isFinite(g.dmg) ? num(g.dmg) + ' dmg' : '');
      } else if (m.id === 'fly') {
        txt(R.b, 'Flight · ' + str(fl.name, '–'));
        txt(R.d, str(fl.desc, 'Hold Jump in the air to fly.') + ' Fly where you look; Jump climbs, Guard descends, Dash drops out. Burns focus.');
        txt(R.n, Number.isFinite(fl.drain) ? num(fl.drain) + ' focus/s' : '');
      } else {
        const bk = BLOW_K[m.id], ds = bk ? bk.map(k => blowDmg(k, el)) : null, ok = ds && ds.every(Number.isFinite);      // the real damage for this deva, not the table's base
        txt(R.b, m.name);
        txt(R.d, m.desc(el) + (m.id === 'chain' ? riderNums(el) : m.id === 'lunge' && Number.isFinite(meleeOf(5).lunge) ? ' It carries you up to ' + num(meleeOf(5).lunge) + ' m.' : ''));
        txt(R.n, ok ? ds.map(num).join(' \u00b7 ') + ' dmg' : m.n || '');
      }
    }
    renderCombos(el);
  }
  function renderCombos(el) {
    const L = combos();
    for (let i = 0; i < L.length; i++) {
      // the data writes Flurry as { mash: 3 } and Ram as { dash: true } with an empty seq: spell them out as tokens
      const c = L[i] || EMPTY, seq = str(c.seq, '') || (Number.isFinite(c.mash) ? 'L'.repeat(c.mash) + 'M' : c.dash ? 'DH' : ''), air = c.ctx === 'air', mash = seq.includes('M');
      let R = comboRows[i];
      if (!R) R = comboRows[i] = { ...mvRow(mvCombo, null, '', 1), seq: null };
      cls(R.el, 'hide', false); cls(R.el, 'wide', true);
      const pre = (air ? 'airborne' : '') + (mash ? (air ? ', ' : '') + 'then mash' : '');
      if (R.seq !== seq + pre) {                            // the key cell only changes with the string
        R.seq = seq + pre;
        const kc = R.el.querySelector && R.el.querySelector('.mv-k');
        if (kc && kc.remove) kc.remove();
        const nk = mk('div', 'mv-k', null); const ks = seqKeys(seq);
        for (const t of ks[0]) mk('kbd', '', nk).textContent = t;
        mk('span', 'or', nk).textContent = '/';
        for (const t of ks[1]) mk('span', 'gp', nk).textContent = t;
        if (pre) mk('span', 'or', nk).textContent = pre;
        if (R.el.insertBefore) R.el.insertBefore(nk, R.el.firstChild);
      }
      const sig = c.k === 9, sg = sig ? sigOf(el) : null;
      txt(R.b, sig ? 'Signature · ' + sg.name : str(c.name, '–'));
      txt(R.d, sig ? sg.desc || str(c.desc, '') : str(c.desc, ''));
      const M = meleeOf(c.k);
      if (Number.isFinite(c.mash)) {                        // the Flurry: how it is done, read from player.js / combo.js (three presses of Strike inside half a second after a string of three)
        const mx = fin(M.max, 8), d = blowDmg(c.k, el), rf = blowDmg(3, el);
        txt(R.d, 'Strike on a foe in reach; when your last ' + c.mash + ' presses fall inside half a second, the fourth starts the Flurry instead of the chain. Every press after that adds one blow, up to ' + mx + '. Stop tapping for half a second and the Rising Finisher' + (Number.isFinite(rf) ? ' (' + num(rf) + ')' : '') + ' ends it.');
        txt(R.n, Number.isFinite(d) ? num(d) + ' per press, up to ' + mx : '');
        continue;
      }
      // every blow of the string: the openers (L L L are Jab, Cross, Spin Kick; a first H the Smash; an air L the Air Strike), then its own
      const ks = (c.dash ? [] : [...seq].slice(0, -1)).map((ch, j) => (ch === 'H' ? 10 : air ? 13 : j)); ks.push(c.k);
      const ds = ks.map(k => blowDmg(k, el)), sum = ds.reduce((a, x) => a + x, 0), sh = M.shock && Number.isFinite(M.shock.dmg) ? M.shock.dmg : 0;
      txt(R.n, ds.every(Number.isFinite) ? (ds.length > 1 ? ds.map(num).join(' + ') + ' = ' + num(sum) : num(ds[0])) + ' dmg' + (sh ? ' + ' + num(sh) + ' on landing' : '') : '');
    }
    for (let i = L.length; i < comboRows.length; i++) cls(comboRows[i].el, 'hide', true);
    const w = wrathOf(el), f = finOf(el), rk = kit(el, 'rage'), fk = kit(el, 'finisher'), em = emotesOf(el);
    txt(wrRows.awake.b, 'Awakening' + (str(rk.name, '') ? ' · ' + rk.name : ''));
    txt(wrRows.awake.d, str(rk.desc, 'The wrath meter fills as you deal and take blows. At 100, awaken: a shock ring throws foes back and your burns, chills and binds fall away. Then, for ' + num(fin(rk.time, 12)) + ' s, you hit harder, take less, and light blows do not stagger you.'));
    txt(wrRows.awake.n, Number.isFinite(rk.dealt) && Number.isFinite(rk.taken) ? 'x' + num(rk.dealt) + ' dealt, x' + num(rk.taken) + ' taken' : '');
    txt(wrRows.strike.b, 'The realm answers · ' + w.name);
    txt(wrRows.strike.d, w.desc + (Number.isFinite(w.every) ? ' Every ' + num(w.every) + ' s while your wrath lasts' + (Number.isFinite(w.n) ? ', at the ' + (w.n === 1 ? 'nearest foe' : w.n + ' nearest foes') : '') + (Number.isFinite(w.reach) ? ' within ' + num(w.reach) + ' m' : '') + '.' : ''));
    txt(wrRows.strike.n, Number.isFinite(w.dmg) ? num(w.dmg) + ' dmg each' : Number.isFinite(w.dps) ? num(w.dps) + ' dmg/s' : '');
    txt(wrRows.fin.b, 'Finisher · ' + f.name);
    txt(wrRows.fin.d, f.desc + ' Grab a foe at ' + num(fin(GD.FIN_HP, 20)) + ' health or less, within 3 m, with G or L3. The host can switch finishers off.');
    txt(wrRows.fin.n, Number.isFinite(fk.dur) ? num(fk.dur) + ' s' : '');
    txt(wrRows.emote.b, 'Emotes · ' + em.join(', '));
    txt(wrRows.emote.d, 'Hold T for the wheel and pick with 1 to 4 or a direction; a tap plays ' + em[0] + '. The winner of a match plays ' + em[3] + '.');
    txt(wrRows.emote.n, '');
  }
  const moves = (on, el) => {
    mvOn = on === undefined ? !mvOn : !!on;
    if (mvOn) { mvPinned = !!el && validEl(el); mvEl = mvPinned ? el : lobbyOn || !ctx.me ? sel.el : elOk(ctx.me.el); renderMoves(); }
    cls(mvBox, 'on', mvOn);
    if (!mvOn) blurIn(mvBox);
    return mvOn;
  };
  moves.isOpen = () => mvOn;
  hud.moves = moves;
  mvTabs.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('[data-el]'); if (b && validEl(b.dataset.el) && avail(b.dataset.el)) { mvEl = b.dataset.el; mvPinned = true; renderMoves(); } });
  $('mv-close').addEventListener('click', () => moves(false));
  $('menu-moves').addEventListener('click', () => moves(true));
  // M is the HUD's own key (the game does not read it); Esc closes the list in the lobby (in play Esc is the pause menu)
  window.addEventListener && window.addEventListener('keydown', e => {
    const tag = e.target && e.target.tagName;
    if (e.repeat || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) moves();      // Cmd+M and friends belong to the browser
    else if (e.key === 'Escape' && mvOn && lobbyOn) moves(false);
  });

  // =====================================================================
  // REALMS (arenas.js): the picker in the host panel, the name in the lobby, menu and scoreboard
  // =====================================================================
  // the same five cards twice: in the host panel (H, warm-up) and in the lobby, where whoever will host picks before entering
  const lRealms = $('lobby-realms'), lRealmNote = $('lobby-realm-note');
  let lobbyBtns = [], lobbyPick = null, pickWait = 0, roomPlayers = -1;
  function arenaCard(box, a, c, onPick) {
    const b = mk('button', c, box);
    b.type = 'button'; b.dataset.arena = a.id;
    const col = Array.isArray(a.color) ? a.color : ARENA_COL[a.id] || ['#d9b56c', '#2a1f1a'];
    b.style.setProperty('--a1', col[0]); b.style.setProperty('--a2', col[1] || '#2a1f1a');
    mk('div', 'as', b); mk('b', '', b).textContent = a.name; mk('span', '', b).textContent = a.blurb || '';
    b.addEventListener('click', () => onPick(a.id));
    return b;
  }
  function buildArenaCards() {
    if (!ARENAS || !hArenas.appendChild) return;
    arenaBtns = ARENAS.map(a => arenaCard(hArenas, a, 'acard', chooseArena));
    lobbyBtns = lRealms && lRealms.appendChild ? ARENAS.map(a => arenaCard(lRealms, a, 'acard lrealm', pickRealm)) : [];
  }
  // a pick in the lobby is only a wish until we are in the court: then the host's client moves the room (everyone reloads)
  function pickRealm(id) { if (!arenaOf(id) || roomPlayers > 0) return; lobbyPick = id === curArena() ? null : id; syncArena(); }
  // who is in the room before we join: GET /room may say (players); a server that does not leaves the cards open to everyone
  function roomCheck() { if (typeof fetch === 'function') fetch(roomUrl(), { cache: 'no-store' }).then(r => r.json()).then(j => { roomInfo = j && typeof j === 'object' ? j : null; roomPlayers = j && Number.isFinite(j.players) ? j.players : -1; if (roomPlayers > 0) lobbyPick = null; syncArena(); }).catch(() => {}); }
  function applyPick(dt) {
    applyWish(); if (typeof hud.voiceTick === 'function') hud.voiceTick();
    if (!lobbyPick || !ctx.me || lobbyOn) return;
    pickWait += dt;
    if (isHost()) { const id = lobbyPick; lobbyPick = null; if (id !== curArena()) chooseArena(id); }
    else if (pickWait > 1.5) { hud.toast('The host chooses the realm: this court is in ' + (arenaName(curArena()) || 'the mandir') + '.', 4); lobbyPick = null; }
  }
  // choosing reloads every client into the new realm (main.js): show the loading screen at once; if nothing happens, take it away again
  function chooseArena(id) {
    // the loaded realm counts as current only when it is also the room's (a module that failed fell back to the mandir)
    if (!isHost() || typeof ctx.setArena !== 'function' || (id === curArena() && id === (ctx.roomArena || id)) || !arenaOf(id)) return;
    loadingShow(id);
    try { ctx.setArena(id); } catch (e) { console.error(e); loadingHide(); return; }
    setTimeout(() => { if (!rejoinOn) loadingHide(); }, 8000);
  }
  function syncArena() {
    const id = curArena(), nm = arenaName(id), can = isHost() && typeof ctx.setArena === 'function';
    txt(lArena, nm || '\u2013');
    const realm = lArena.closest && lArena.closest('.realm'); if (realm) cls(realm, 'hide', !nm);
    txt(mArena, nm ? 'Realm: ' + nm + (isHost() ? '' : ' (the host chooses)') : '');
    txt(hArenaNote, typeof ctx.setArena !== 'function' ? 'Choosing a realm is not available in this build.' : 'A new realm reloads the court for everyone; each player rejoins by themselves.');
    for (const b of arenaBtns) { cls(b, 'sel', b.dataset.arena === id); if (b.disabled !== !can) b.disabled = !can; b.title = can ? '' : 'Only the host can change the realm'; }
    const want = lobbyPick || id, closed = roomPlayers > 0;
    for (const b of lobbyBtns) { cls(b, 'sel', b.dataset.arena === want); cls(b, 'here', b.dataset.arena === id); if (b.disabled !== closed) b.disabled = closed; }
    txt(lRealmNote, closed ? 'The host has chosen ' + (nm || 'the realm') + '.' : lobbyPick ? arenaName(lobbyPick) + ' opens when you enter, if you are the host.' : 'The first fighter in is the host and picks.');
    // the menu's Match settings button: the host, while the court is in warm-up (the only time the panel can show)
    const m = ctx.match && ctx.match.state;
    cls(mHost, 'hide', !(isHost() && (!m || m.phase === 'warmup')));
    if (rejoinOn && nm) loadingShow(id);
  }
  import('./arenas.js').then(m => { if (m && Array.isArray(m.ARENAS)) { ARENAS = m.ARENAS; buildArenaCards(); syncArena(); } }).catch(() => {});

  // =====================================================================
  // ROOM SETUP in the lobby: how many fighters, whether AI fills the empty seats, how good the AI is, who to invite, voice chat.
  // Before anyone is in the court these are the wishes of whoever enters first (the host): main.js applies them when that player
  // is in (ctx.applyRoom). With the room taken they show what the host chose, read only.
  // =====================================================================
  const lrSize = $('lr-size'), lrFill = $('lr-fill'), lrSkill = $('lr-skill'), lrNote = $('lr-note'), lrSeats = $('lr-seats'), lrInvite = $('lr-invite');
  const lrType = $('lr-type'), lrTypeBlurb = $('lr-type-blurb'), lrLives = $('lr-lives'), lrKills = $('lr-kills'), lrMin = $('lr-min'), lrRegen = $('lr-regen'), lrLotus = $('lr-lotus');
  const lrLivesRow = $('lr-lives-row'), lrKillsRow = $('lr-kills-row'), lrMinRow = $('lr-min-row');
  if (lrType) for (const t of GAME_TYPES) { const b = mk('button', '', lrType); b.type = 'button'; b.dataset.v = t.id; b.textContent = t.name; b.setAttribute('aria-label', t.name + '. ' + t.blurb); }
  const lrVoice = $('lr-voice'), lrVoiceNote = $('lr-voice-note'), lrVoiceRow = $('lr-voice-row'), lrBox = $('lobby-room');
  const roomWish = { size: 4, fill: true, skill: 1, mode: 'auto', lives: null, kills: null, minutes: 5, regen: true, pickups: true };      // rules.js game type and limits
  const SKILL_NAME = ['Easy', 'Normal', 'Hard', 'Master'];
  let roomInfo = null, inviteKey = '';
  let wishSent = !!readRejoin();      // a page that reloads into a new realm brings the host's settings itself: the lobby defaults must not override them
  const isFillSet = v => typeof v === 'string' && /^fill/.test(v);
  function roomClosed() {
    const closed = roomPlayers > 0 && !!roomInfo;
    if (closed) {      // the host's choices, as the server knows them
      if (Number.isInteger(roomInfo.cap) && roomInfo.cap >= 2) roomWish.size = roomInfo.cap;
      const st = roomInfo.settings;
      if (st) { roomWish.fill = isFillSet(st.bots) || st.bots > 0; if (Number.isInteger(st.skill)) roomWish.skill = st.skill;
        if (GAME_TYPES.some(t => t.id === st.mode)) roomWish.mode = st.mode; roomWish.lives = Number.isInteger(st.lives) ? st.lives : null; roomWish.kills = Number.isInteger(st.kills) ? st.kills : null; roomWish.minutes = Number.isInteger(st.minutes) ? st.minutes : 5; roomWish.regen = st.regen !== false; roomWish.pickups = st.pickups !== false; }
    }
    return closed;
  }
  function copyText(t, btn) {
    const done = () => { if (btn) { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1400); } };
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(done, () => {}); return; } } catch { /* fall through */ }
    try { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch { /* the address stays selectable */ }
  }
  // invite: this page's own link (net.js: ?room=CODE, or no code for the LAN room MAIN) first, then the LAN addresses the server
  // reports (/room urls), carrying the room code when the room is a private one
  const lrLink = $('lr-link'), lrCopy = $('lr-copy'), lrRoom = $('lr-room'), lrRoomNote = $('lr-room-note'), lrNew = $('lr-new'), lrCode = $('lr-code'), lrGo = $('lr-go');
  const roomCode = () => (ctx.net && typeof ctx.net.code === 'string' ? ctx.net.code : '');
  const withRoom = url => { const c = roomCode(); if (!c || c === 'MAIN') return url; try { const x = new URL(url); x.searchParams.set('room', c); return x.toString(); } catch { return url; } };
  let codeErr = '';
  lrCopy.addEventListener('click', () => { if (lrLink.textContent) copyText(lrLink.textContent, lrCopy); });
  function toRoom(code) { try { const u = new URL(location.href); u.searchParams.set('room', code); location.assign(u.toString()); } catch (e) { console.error(e); } }      // the hash (dev flags) stays
  lrNew.addEventListener('click', () => { import('./net.js').then(m => toRoom(m.newRoomCode())).catch(e => console.error(e)); });
  function joinCode() {
    const c = String(lrCode.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (!c) { codeErr = 'Type the room code a friend sent you.'; renderInvite(); if (lrCode.focus) lrCode.focus(); return; }
    toRoom(c);
  }
  lrGo.addEventListener('click', joinCode);
  lrCode.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); joinCode(); } });
  lrCode.addEventListener('input', () => { codeErr = ''; });
  function renderInvite() {
    let link = ''; try { link = ctx.net && typeof ctx.net.inviteUrl === 'function' ? ctx.net.inviteUrl() : ''; } catch { /* no link */ }
    const code = roomCode();
    txt(lrLink, link); cls(lrCopy, 'hide', !link);
    txt(lrRoom, code ? (code === 'MAIN' ? 'Room MAIN' : 'Private room ' + code) : '');
    txt(lrRoomNote, codeErr || (code === 'MAIN' ? 'Anyone on your network who opens the game without a code joins this room.' : code ? 'Only people with this link or the code ' + code + ' join this room.' : ''));
    cls(lrRoomNote, 'err', !!codeErr);
    const u = roomInfo && roomInfo.urls, key = u ? JSON.stringify(u) + code : '-';
    if (key === inviteKey || !lrInvite) return; inviteKey = key;
    lrInvite.textContent = '';
    const list = u ? [...(u.https || []).map(x => [withRoom(x), 'with voice']), ...(u.http || []).map(x => [withRoom(x), 'game'])] : [];
    if (!list.length) { const n = mk('div', 'note', lrInvite); n.textContent = 'No network address found: connect to Wi-Fi or a network so friends can join from their computers.'; return; }
    for (const [url, tag] of list.slice(0, 4)) {
      const row = mk('div', 'inv', lrInvite), code = mk('code', '', row), btn = mk('button', '', row);
      code.textContent = url; code.title = tag; btn.type = 'button'; btn.textContent = 'Copy'; btn.addEventListener('click', () => copyText(url, btn));
      if (tag === 'with voice') { const t = mk('span', '', row); t.textContent = 'voice'; }
    }
    const n = mk('div', 'note', lrInvite); n.textContent = 'Friends type one of these into their browser (same Wi-Fi or network). The https one lets them use the microphone: they accept the browser warning once.';
  }
  function renderRoom() {
    if (!lrBox) return;
    const closed = roomClosed();
    const mark = (box, v) => { for (const b of segBtns(box)) { cls(b, 'sel', b.dataset.v === String(v)); if (b.disabled !== closed) b.disabled = closed; } };
    const ty = GAME_TYPES.find(t => t.id === roomWish.mode) || GAME_TYPES[0];
    if (ty.teams && (roomWish.size & 1)) roomWish.size = 4;      // teams need an even court
    mark(lrSize, roomWish.size); mark(lrFill, roomWish.fill ? 'ai' : 'open'); mark(lrSkill, roomWish.skill);
    mark(lrType, roomWish.mode); mark(lrLives, roomWish.lives === null ? 'def' : roomWish.lives); mark(lrKills, roomWish.kills === null ? 'def' : roomWish.kills); mark(lrMin, roomWish.minutes);
    mark(lrRegen, roomWish.regen ? 'on' : 'off'); mark(lrLotus, roomWish.pickups ? 'on' : 'off');
    cls(lrLivesRow, 'hide', !ty.lives); cls(lrKillsRow, 'hide', !ty.target); cls(lrMinRow, 'hide', !ty.target);
    if (ty.teams && !closed) for (const b of segBtns(lrSize)) if (Number(b.dataset.v) & 1) b.disabled = true;
    txt(lrTypeBlurb, ty.blurb);
    const n = roomWish.size, people = closed ? roomPlayers : 1;
    txt(lrSeats, closed ? roomPlayers + ' of ' + n + ' seats taken' : '');
    txt(lrNote, (closed ? 'The host chose: ' : '') + 'up to ' + n + ' fighters. ' + (roomWish.fill ? 'AI fills the empty seats and steps aside as friends join.' : 'Empty seats stay open for friends; no AI.') +
      ' AI level: ' + SKILL_NAME[roomWish.skill] + '. Full court: ' + modeName(AUTO[n], n) + (people > n ? '' : '.'));
    renderInvite(); renderVoice();
  }
  function clickSeg(box, key, num) {
    if (!box) return;
    box.addEventListener('click', e => {
      const b = e.target && e.target.closest && e.target.closest('[data-v]');
      if (!b || b.disabled || roomPlayers > 0) return;
      const v = b.dataset.v;
      if (key === 'fill') roomWish.fill = v === 'ai'; else if (key === 'regen' || key === 'pickups') roomWish[key] = v === 'on'; else if (v === 'def') roomWish[key] = null; else roomWish[key] = num ? Number(v) : v;
      renderRoom();
    });
  }
  clickSeg(lrSize, 'size', true); clickSeg(lrFill, 'fill', false); clickSeg(lrSkill, 'skill', true);
  clickSeg(lrType, 'mode', false); clickSeg(lrLives, 'lives', true); clickSeg(lrKills, 'kills', true); clickSeg(lrMin, 'minutes', true); clickSeg(lrRegen, 'regen', false); clickSeg(lrLotus, 'pickups', false);
  // the first fighter in is the host: its client applies the wishes once it is in the court
  function applyWish() {
    if (wishSent || !ctx.me || lobbyOn || !isHost()) return;
    wishSent = true;
    if (typeof ctx.applyRoom === 'function') { try { ctx.applyRoom({ size: roomWish.size, fill: roomWish.fill, skill: roomWish.skill, mode: roomWish.mode, lives: roomWish.lives, kills: roomWish.kills, minutes: roomWish.minutes, regen: roomWish.regen, pickups: roomWish.pickups }); } catch (e) { console.error(e); } }
  }

  // ---- voice chat controls (lobby and pause menu share them); the engine is main.js's ctx.voice
  const mnVoice = $('mn-voice'), mnVoiceNote = $('mn-voice-note'), mnVoiceVol = $('mn-voice-vol'), mnVoiceVolVal = $('mn-voice-vol-val'), mnVoiceBox = $('mn-voice-box'), chip = $('voicechip');
  const VOICE_HELP = { off: 'Talk to friends in the court: choose Listen, Push to talk or Open mic.', listen: 'You hear friends; your microphone stays off.', ptt: 'Hold B to talk.', open: 'Your microphone is open.' };
  let voiceErr = '';      // the last refusal (mic denied, no mic): shown until the next choice
  function renderVoice() {
    const have = typeof ctx.voiceMode === 'function' && ctx.voice;
    if (lrVoiceRow) cls(lrVoiceRow, 'hide', !have); if (mnVoiceBox) cls(mnVoiceBox, 'hide', !have);
    if (!have) return;
    const mode = typeof ctx.voiceModeNow === 'function' ? ctx.voiceModeNow() : 'off', sup = ctx.voice.supported ? ctx.voice.supported() : { ok: true };
    for (const box of [lrVoice, mnVoice]) for (const b of segBtns(box)) cls(b, 'sel', b.dataset.v === mode);
    const note = !sup.ok && mode === 'off' ? sup.reason : VOICE_HELP[mode] || '';
    txt(lrVoiceNote, voiceErr || note); txt(mnVoiceNote, voiceErr);      // r6 verifier: the 400 ms room tick re-renders this, so a refused mic's reason must outlive it
    if (mnVoiceNote && !sup.ok) txt(mnVoiceNote, sup.reason);
  }
  async function chooseVoice(mode) {
    if (typeof ctx.voiceMode !== 'function') return;
    let r = null; try { r = await ctx.voiceMode(mode); } catch (e) { r = { ok: false, reason: String(e && e.message || e) }; }
    voiceErr = r && !r.ok && r.reason ? r.reason : '';
    renderVoice();
  }
  for (const box of [lrVoice, mnVoice]) if (box) box.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('[data-v]'); if (b && !b.disabled) chooseVoice(b.dataset.v); });
  if (mnVoiceVol) mnVoiceVol.addEventListener('input', () => { const v = Math.max(0, Math.min(100, Number(mnVoiceVol.value) || 0)); txt(mnVoiceVolVal, String(v)); if (typeof ctx.voiceVolume === 'function') ctx.voiceVolume(v / 100); });
  let chipKey = '';
  hud.voiceTick = () => {      // the small "mic" chip in the court and the talking marks in the fighter list; called from update()
    const v = ctx.voice; let key = 'x', text = '', talk = false;
    if (v && typeof ctx.voiceModeNow === 'function') {
      const mode = ctx.voiceModeNow(); talk = !!v.talking;
      key = mode + (talk ? 't' : '');
      text = mode === 'off' ? '' : mode === 'listen' ? 'Voice: listening' : mode === 'ptt' ? (talk ? 'Talking' : 'Voice: hold B') : (talk ? 'Talking' : 'Mic open');
    }
    if (key !== chipKey) { chipKey = key; txt(chip, text); cls(chip, 'hide', !text); cls(chip, 'talk', talk); }
  };

  let roomTick = 0;
  setInterval(() => { syncArena(); renderRoom(); if (++roomTick % 8 === 1 && !ctx.me) roomCheck(); }, 400);      // while nobody is in the court yet, ask the server every few seconds who is in the room (friends join while you set it up)                                // the lobby has no per-frame update, so the realm name keeps its own slow tick

  // ---------------- controller test (pause menu): the pad's 18 buttons and 4 axes, live, with what each does for this deva ----------------
  const ptBox = $('padtest'), ptStatus = $('pt-status'), ptBtns = $('pt-btns'), ptAxes = $('pt-axes'), ptClose = $('pt-close'), mPadT = $('menu-padtest');
  let ptOn = false, ptKey = '';
  const PT_NAME = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'PS', 'Touchpad'];
  // what each button does (input.js fillInput): slot buttons name the deva's power
  const PT_DO = ['Jump · hold to fly', 'Dodge', 'Light weapon blow', 'Heavy weapon blow · hold to charge', 'Next power · with R1: Ultimate', 'Use the chosen power', 'Aim', 'primary', 'Kick', 'Menu', 'Grab · finisher (L3+R3: Wrath)', 'Guard (L3+R3: Wrath)', 't1', 't3', 't4', 't2', '(the browser\u2019s)', 'Emote wheel'];
  const ptRows = PT_NAME.map(n => { const el = mk('div', 'ptb', ptBtns); mk('b', '', el).textContent = n; return { el, t: mk('span', '', el), bar: mk('i', '', el) }; });
  const ptAx = ['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y'].map(n => { const el = mk('div', 'pta', ptAxes); mk('span', '', el).textContent = n; const tr = mk('div', '', el); const dot = mk('i', '', tr); const v = mk('b', '', el); return { dot, v }; });
  function ptLabels() {
    const el = ctx.me ? elOk(ctx.me.el) : sel.el;
    if (ptKey === el) return; ptKey = el;
    for (let i = 0; i < PT_DO.length; i++) { const d = PT_DO[i]; txt(ptRows[i].t, SLOT_LBL[d] ? SLOT_LBL[d] + ' \u00b7 ' + abName(el, d) : d); }
  }
  function ptUpdate() {
    ptLabels();
    const pads = navigator.getGamepads ? navigator.getGamepads() : null; let g = null;
    if (pads) for (const p of pads) if (p && p.connected !== false && p.buttons) { g = p; break; }
    txt(ptStatus, g ? String(g.id || 'Controller').slice(0, 60) + (g.mapping === 'standard' ? '' : ' \u00b7 not the standard layout: buttons may differ') : 'No controller found: press any button on it. Browsers hide a controller until one of its buttons is pressed.');
    const B = g ? g.buttons : EMPTY, chord = !!(B[10] && B[10].pressed && B[11] && B[11].pressed);
    for (let i = 0; i < ptRows.length; i++) {
      const x = B[i], v = x ? Math.max(fin(x.value, 0), x.pressed ? 1 : 0) : 0;
      cls(ptRows[i].el, 'on', !!(x && x.pressed) || (i >= 10 && i <= 11 && chord));
      const q = Math.round(v * 20) / 20; if (changed(ptRows[i].bar, 'v', q)) ptRows[i].bar.style.setProperty('--v', q);
    }
    for (let i = 0; i < 4; i++) { const a = g && g.axes ? fin(g.axes[i], 0) : 0, q = Math.round(a * 100) / 100; if (changed(ptAx[i].v, 'v', q)) { ptAx[i].v.textContent = q.toFixed(2); ptAx[i].dot.style.setProperty('--x', q); } }
  }
  const padTest = on => { ptOn = !!on; cls(ptBox, 'on', ptOn); if (ptOn) { ptKey = ''; ptUpdate(); } else blurIn(ptBox); return ptOn; };
  padTest.isOpen = () => ptOn;
  hud.padTest = padTest;
  mPadT.addEventListener('click', () => padTest(true));
  ptClose.addEventListener('click', () => padTest(false));

  // =====================================================================
  // GAMEPAD NAVIGATION: Options opens the menu (main.js); from there the d-pad moves, left / right adjust a slider, a choice or a
  // tab, Cross presses, Circle goes back. The topmost of: move list (from the menu or lobby), menu, host panel owns the pad.
  // Rows are rebuilt on every key press (cheap), so nothing here runs per frame while no pad is touched.
  // =====================================================================
  const mResume = $('menu-resume'), mMovesBtn = $('menu-moves'), mLeave = $('menu-leave'), mvClose = $('mv-close');
  const pb = new Array(18).fill(false), ph = new Array(18).fill(0);
  let padEl = null, padLayer = '', padDt = 1 / 60, padMem = {};      // padMem: where the cursor was in a layer that another one covers
  const shown = e => !!e && !e.disabled && e.offsetParent !== null;     // fake DOMs have no offsetParent: undefined !== null
  const only = list => list.filter(shown);
  const qsa = (root, sel) => (root && root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : []);
  const settingsRows = () => [[mVol], segBtns(mnVoice), [mnVoiceVol], [mQ], segBtns(setFps), [setBright], [mFx]];
  // the front's rows, screen by screen (the keyboard's arrows walk the same rows)
  function lobbyRows(s) {
    const one = e => [e];
    if (s === 'title') return titleItems.map(one);
    if (s === 'fighter') return [...cards.map(one), [lName], qsa(lSw, '[data-c]'), [lEmUp, lClear], [lMoves], [lJoin]];
    if (s === 'friends') return [...lobbyBtns.map(one), segBtns(lrType), segBtns(lrSize), segBtns(lrFill), segBtns(lrSkill), segBtns(lrLives), segBtns(lrKills), segBtns(lrMin), segBtns(lrRegen), segBtns(lrLotus), segBtns(lrVoice), [lrCopy], ...qsa(lrInvite, 'button').map(one), [lrNew, lrCode, lrGo], [frNext]];
    if (s === 'options') return settingsRows();
    if (s === 'controls') return [[ctlMoves]];
    return [];
  }
  function padRows() {
    if (mvOn) return [only(tabBtns), only([mvClose])].filter(r => r.length);
    if (ptOn) return [only([ptClose])].filter(r => r.length);
    if (menuOn) return [[mResume], ...settingsRows(), [mMovesBtn], [mHost], [mPadT], [mLeave]].map(only).filter(r => r.length);
    if (hostOn) return [only(arenaBtns), ...only(modeBtns).map(b => [b]), only(segBtns(hLives)), only(segBtns(hKills)), only(segBtns(hMin)), only([hRegen, hLotus]), only(sizeBtns), only(botBtns), only(skillBtns), only([hFin]), only([hStart])].filter(r => r.length);
    if (lobbyOn && !rejoinOn) return lobbyRows(scr).map(only).filter(r => r.length);
    return null;
  }
  function setPad(e) {
    if (padEl && padEl !== e) cls(padEl, 'pf', false);
    padEl = e || null; if (e && padLayer) padMem[padLayer] = e;
    if (e) { cls(e, 'pf', true); if (e.scrollIntoView) e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    if (e && e.focus && (lobbyOn || menuOn) && document.activeElement !== e) { try { e.focus({ preventScroll: true }); } catch { /* not focusable */ } }      // the keys and screen readers follow the cursor
  }
  const selIn = row => Math.max(0, row.findIndex(e => e.classList && e.classList.contains('sel')));
  function padMove(dr, dc) {
    const rows = padRows(); if (!rows) return;
    let r = -1, c = 0;
    const a = document.activeElement, at = a && rows.some(x => x.includes(a)) ? a : padEl;      // the keyboard's focus counts as the cursor
    for (let i = 0; i < rows.length && r < 0; i++) { const j = rows[i].indexOf(at); if (j >= 0) { r = i; c = j; } }
    if (r < 0) return setPad(rows[0][selIn(rows[0])]);                 // the first press only shows the cursor
    if (dr) { r = (r + dr + rows.length) % rows.length; c = rows[r].length > 1 ? selIn(rows[r]) : 0; }
    else if (rows[r].length > 1) {
      c = Math.max(0, Math.min(rows[r].length - 1, c + dc));
      if (mvOn && r === 0) rows[r][c].click();                          // moving along the tabs shows that deva
    } else padAdjust(rows[r][0], dc);
    setPad(rows[r][c]);
  }
  function padAdjust(e, dc) {
    if (!e || !dc) return;
    if (e.tagName === 'SELECT' && e.options && e.options.length) { e.selectedIndex = (e.selectedIndex + dc + e.options.length) % e.options.length; if (typeof Event === 'function') e.dispatchEvent(new Event('change')); }
    else if (e.type === 'range') { const st = Number(e.step) || 5, lo = Number.isFinite(parseFloat(e.min)) ? parseFloat(e.min) : 0, hi = Number.isFinite(parseFloat(e.max)) ? parseFloat(e.max) : 100;
      e.value = String(+Math.max(lo, Math.min(hi, (Number(e.value) || 0) + dc * st)).toFixed(3)); if (typeof Event === 'function') e.dispatchEvent(new Event('input')); }
  }
  function padPress() {
    const e = padEl;
    if (!shown(e)) return;
    if (lobbyOn && cards.includes(e)) { if (avail(e.dataset.el)) { pickEl(e.dataset.el); join(); } return; }      // Cross on a deva: that deva, into the court
    if (e.tagName === 'SELECT') padAdjust(e, 1); else if (e.click) e.click();
    if (padRows() && padEl && !shown(padEl)) setPad(null);
  }
  function padBack() {
    if (mvOn) moves(false);
    else if (menuOn) { menu(false); call(menu.onResume); }
    else if (hostOn) { if (typeof menu.onHost === 'function') call(menu.onHost); else keyTap('KeyH', 'h'); }
    else if (lobbyOn) back();
  }
  // keeps the .pad class (glyphs instead of keys) right even where hud.update does not run (the lobby)
  function syncPad() { if (hud.gamepad !== padShown) { padShown = !!hud.gamepad; cls(ui, 'pad', padShown); } }
  // returns true while an overlay owns the pad
  function padNavPoll(dt) {
    padDt = dt;
    const layer = ptOn ? 'p' : mvOn && (menuOn || lobbyOn) ? 'm' : menuOn ? 'u' : hostOn ? 'h' : lobbyOn && !rejoinOn ? 'l' + scr : '';
    if (layer !== padLayer) {
      padLayer = layer; setPad(null); pb[0] = pb[1] = true; if (!layer) padMem = {};
      // on the front, go() has already put the focus where it belongs
      if (layer && padShown && layer[0] !== 'l') { const r = padRows(), back = padMem[layer]; if (back && shown(back)) setPad(back); else if (r && r.length) setPad(r[0][selIn(r[0])]); }
    }   // buttons held on entry do not fire
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    if (!pads) return !!layer;
    const now = pb.slice().fill(false); let sx = 0, sy = 0, ry = 0;
    for (const g of pads) if (g && g.buttons) {
      for (let i = 0; i < 16; i++) if (g.buttons[i] && g.buttons[i].pressed) now[i] = true;
      if (g.axes) { sx = sx || g.axes[0] || 0; sy = sy || g.axes[1] || 0; ry = ry || g.axes[3] || 0; }
    }
    if (sx < -0.6) now[14] = true; else if (sx > 0.6) now[15] = true;
    if (sy < -0.6) now[12] = true; else if (sy > 0.6) now[13] = true;
    const fire = i => { const was = pb[i], on = now[i]; pb[i] = on; if (!on) { ph[i] = 0; return false; } if (!was) { ph[i] = 0; return true; } if (i < 12) return false; ph[i] += padDt; if (ph[i] >= 0.4) { ph[i] = 0.3; return true; } return false; };
    const up = fire(12), dn = fire(13), lf = fire(14), rt = fire(15), ok = fire(0), back = fire(1);
    for (let i = 2; i < 12; i++) pb[i] = now[i];
    if (!layer) return false;
    if (up) padMove(-1, 0); else if (dn) padMove(1, 0); else if (lf) padMove(0, -1); else if (rt) padMove(0, 1);
    if (ok) padPress(); else if (back && layer !== 'p') padBack();
    if (layer === 'm' && Math.abs(ry) > 0.25) { const box = mvBox.querySelector && mvBox.querySelector('.mv-cols'); if (box) box.scrollTop += ry * 520 * padDt; }
    return true;
  }
  hud.padNav = padNavPoll;                                    // the demo and the checks drive it directly

  pickEl(sel.el, true);
  return hud;
}
