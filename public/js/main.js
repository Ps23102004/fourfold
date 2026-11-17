// FOURFOLD — boot, main loop and glue. Frame order is in docs/CONTRACT.md.
import * as THREE from 'three';
import { createPipeline, TIERS } from './quality.js';
import { net } from './net.js';
import { initInput, pollPad, fillInput, lookDelta, endFrame, keys, pressed, mouse, pad } from './input.js';
import { createFx } from './fx.js';
import { sfx } from './audio.js';
import { box, raycast } from './physics.js';
import { EL, ELEMENTS } from './elements.js';
import { newFighter, attachController } from './player.js';
import { loadFighterAssets, createFighterModel } from './fighter.js';
import { ARENAS, arenaById } from './arenas.js';
import { createCine } from './cine.js';
import { createLotus } from './lotus.js';
import { validWeapon, defaultWeapon, kitOf, infoOf, WEAPONS } from './weapons.js';
import { hitStop as hitStopFor, shakeFor, swingRate } from './feel.js';      // ROUND8 section 4: what a blow feels like, by weapon weight
import { cleanRules } from './rules.js';
import { MELEE } from './elements.js';

const HASH = location.hash, DEV = HASH.includes('dev');
const hv = (k, d) => { const m = new RegExp(k + '=([^&]+)').exec(HASH); return m ? m[1] : d; };
const opt = async (p) => { try { return await import(p); } catch (e) { console.warn('[fourfold] optional module not loaded:', p, e && e.message); return null; } };
const [spellsM, vfxM, hudM, matchM, botM, bannersM] = await Promise.all(['./spells.js', './vfx.js', './hud.js', './match.js', './bot.js', './banners.js'].map(opt));
// sessionStorage, quietly: a private window without it just does not rejoin by itself
const store = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* no storage */ } return null; };
const isArena = (id) => typeof id === 'string' && ARENAS.some((a) => a.id === id);
// after an arena change this tab reloads and rejoins by itself as the same fighter (one use, and only for a minute)
let rejoin = store('ff.rejoin'); store('ff.rejoin', null);
if (!rejoin || typeof rejoin !== 'object' || !(Date.now() - rejoin.t < 60000)) rejoin = null;
const MAXF = 6;      // fighters in the court, people + AI (ROUND4.md section 1)
const isFill = (v) => typeof v === 'string' && /^fill[2-6]$/.test(v);      // fill to N: AI brings the court up to N fighters
const keepOf = (k) => { k = k && typeof k === 'object' ? k : {}; const int = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : 0);
  return { bots: isFill(k.bots) ? k.bots : int(k.bots, 5), skill: int(k.skill, 3), ...cleanRules(k), finishers: k.finishers !== false }; };      // cleanRules: mode (incl. dm, tdm), lives, kills, minutes, regen, pickups
// AI seats wanted (0..5, 'fill4', 'fill6') -> how many AI fighters sit beside this many people; people + AI never exceed six
const seatsFor = (want, humans) => { const h = Math.max(1, humans); return isFill(want) ? Math.max(0, Math.min(MAXF - h, +want.slice(4) - h)) : Math.max(0, Math.min(5, want | 0, MAXF - h)); };

// ---- renderer
const canvas = document.getElementById('game') || document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'game' }));
// antialias off on the canvas: every frame goes through the post chain, whose scene target is multisampled (quality.js)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight, false);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, .1, 900);

// ---- world
function fallbackArena() {          // a plain test floor, used only until arena.js exists
  const colliders = [box(0, -2, 0, 70, 2, 70)];
  scene.background = new THREE.Color(0x2b2f45); scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x54463a, 1.2));
  const sun = new THREE.DirectionalLight(0xffdcae, 2.6); sun.position.set(18, 30, 12); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 90 }); scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshStandardMaterial({ color: 0x6a6f80, roughness: .9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  scene.add(new THREE.GridHelper(70, 70, 0x8a8fa0, 0x565b6b));
  for (const [x, z, w, h, d] of [[6, 4, 2, 3, 2], [-7, -5, 4, 1.2, 1], [0, -12, 8, 2.5, 3], [-12, 8, 1.2, 4, 1.2]]) { colliders.push(box(x, 0, z, w, h, d)); const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x8b8068, roughness: .8 })); m.position.set(x, h / 2, z); m.castShadow = m.receiveShadow = true; scene.add(m); }
  const spawns = []; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; spawns.push({ x: Math.sin(a) * 16, y: 0, z: Math.cos(a) * 16, yaw: a + Math.PI }); }
  return { colliders, spawns, bounds: { x0: -35, x1: 35, z0: -35, z1: 35 }, killY: -12, water: [], braziers: [], breakables: [], bannerSpots: [], sun, groundAt: (x, z, y = 50) => { let b = -Infinity; for (const c of colliders) if (!c.off && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && c.y1 <= y + .01 && c.y1 > b) b = c.y1; return b; }, update() {}, follow() {} };
}
// ---- the arena: a dev override (#arena=id), else the room's choice (GET /room, read before the module loads), else what this
// tab was sent to on its last reload, else the mandir. An arena whose module is missing or fails falls back to the mandir.
const devArena = isArena(hv('arena')) ? hv('arena') : null;
async function roomArena() {
  try { const r = await fetch(net.roomUrl(), { cache: 'no-store', signal: AbortSignal.timeout(3000) }); const j = r.ok ? await r.json() : null; return j && isArena(j.arena) ? j.arena : null; }
  catch { return null; }      // an older server without GET /room: the welcome's match snapshot names the host's arena
}
const wantArena = devArena || await roomArena() || (rejoin && isArena(rejoin.arena) ? rejoin.arena : null) || 'mandir';
async function loadArena(id) {
  const A = arenaById(id);
  if (HASH.includes('flat')) return { a: fallbackArena(), id: A.id };
  for (const file of A.id === 'mandir' ? [A.file] : [A.file, './arena.js']) {
    const m = await opt(file);
    try { if (m && typeof m.createArena === 'function') return { a: m.createArena(scene, renderer), id: file === A.file ? A.id : 'mandir' }; }
    catch (e) { console.warn('[fourfold] arena failed to build:', file, e); }
    scene.clear(); scene.background = null; scene.fog = null; scene.environment = null;      // whatever a failed build left behind
    if (file === A.file && A.id !== 'mandir') console.warn('[fourfold] arena "' + A.id + '" is not available yet: loading the Mountain Mandir instead');
  }
  return { a: fallbackArena(), id: 'mandir' };
}
const { a: arena, id: arenaId } = await loadArena(wantArena);
// render quality: tier from #q=, the pause menu (saved) or a guess from the GPU; it steps itself down when frames are slow
const pipe = createPipeline(renderer, scene, cam, { arena, hash: HASH });
const composer = pipe.composer;
addEventListener('resize', () => { pipe.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
const fx = createFx(scene);
const noHud = new Proxy({}, { get: (o, k) => (k === 'menu' ? {} : () => {}) });

const ctx = {
  scene, cam, net, arena, arenaId, roomArena: wantArena, fx, sfx, now: () => net.now(), fighters: [], me: null, frozen: false, camRay: { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1 },
  spells: null, match: null, hud: noHud, cine: null, maxF: MAXF,
  respawn(f, i) { if (f && f.local) f.respawn(arena.spawns[((i | 0) % arena.spawns.length + arena.spawns.length) % arena.spawns.length]); },
  setBots(n, skill) { setBots(n, skill); },
  // host: move the room to another arena (the HUD's picker). Everyone reloads into it and rejoins; bots and settings come along
  setArena(id) {
    if (!net.isHost() || !isArena(id) || id === wantArena || moving) return false;
    const set = ctx.match && ctx.match.state && ctx.match.state.settings, keep = keepOf({ ...set, bots: botWant, skill: botSkill, finishers: !set || set.finishers !== false });
    net.setArena(id, keep);
    net.ev('arena', { id, keep });      // ponytail: the same news through the plain relay, for a server that predates the 'arena' message; drop once every server is new
    moveTo(id, keep); return true;
  },
  freeze(on) { ctx.frozen = !!on; },
  setBrightness(v) { pipe.setBrightness(v); },      // Options / pause menu: -1..+1 stops, saved by quality.js
  brightness: () => pipe.userEV,
  onKO(f, by) { const k = by && ctx.fighters.find((q) => q.id === by); if (f === ctx.me && k) ctx.hud.feed('Knocked out by ' + k.name); if (k === ctx.me && f !== ctx.me) { ctx.hud.hitMarker(true); sfx.play('win', .5); } fx.addShake(f === ctx.me ? .6 : .2); },
  onThaw(f) { fx.sparks(f.b.x, f.b.y + 1, f.b.z, 30, 0xbfe8ff, 6); sfx.play('heavy', .6); },
};
ctx.spells = spellsM ? spellsM.createSpells(ctx) : null;
// a new round also mends the scenery (the destructible props, or the old jars and crates). match.js calls this on the host
// at beginRound and on every other client when the host's round-start signal arrives
if (ctx.spells) { const clear = ctx.spells.clear; ctx.spells.clear = () => { clear(); if (arena.destruct && arena.destruct.reset) arena.destruct.reset(); else if (arena.resetBreakables) arena.resetBreakables(); }; }
ctx.match = matchM ? matchM.createMatch(ctx) : null;
const cine = ctx.cine = createCine(ctx);
const lotus = ctx.lotus = createLotus(ctx);      // regeneration and the health lotuses (docs/ROUND7-MODES.md)
const vfx = vfxM && ctx.spells ? vfxM.createVfx(scene, ctx) : null;
if (hudM && !HASH.includes('nohud')) ctx.hud = hudM.createHud(ctx);
const hud = ctx.hud;
const banners = bannersM && arena.bannerSpots && arena.bannerSpots.length ? bannersM.createBanners(scene, arena.bannerSpots) : null;
initInput(canvas);

// ---- fighters
const texLoader = new THREE.TextureLoader();
const emblemTex = (data) => { if (!data || typeof data !== 'string' || !data.startsWith('data:image/')) return null; const t = texLoader.load(data); t.colorSpace = THREE.SRGBColorSpace; return t; };
async function giveModel(f) {
  const el = f.el, tok = f.modelTok = (f.modelTok || 0) + 1;
  const m = await createFighterModel({ el, color: f.color, weapon: f.weapon, emblem: f.emblemTex || null, quality: pipe.tier === 'low' ? 'low' : 'high' });      // weak machines: no outline, cloth or living parts
  // its shaders compile in the background before it is shown (else the first frame with it froze compiling them)
  if (tok === f.modelTok && ctx.fighters.includes(f)) await pipe.precompile(m.group).catch(() => {});
  if (tok !== f.modelTok || f.el !== el || !ctx.fighters.includes(f)) { m.dispose(); return; }      // changed again or left while loading
  if (m.setWeapon) m.setWeapon(f.weapon);      // the weapon may have changed while the model loaded
  const old = f.model; if (old) old.dispose(); f.model = m; scene.add(m.group);
}
function addFighter(info, local) {
  let f = ctx.fighters.find((q) => q.id === info.id);
  if (f) return f;
  f = newFighter(info); f.tx = 0; f.ty = 0; f.tz = 0; f.tyaw = 0; f.fresh = true;
  ctx.fighters.push(f);
  if (local) attachController(ctx, f);
  giveModel(f);
  return f;
}
function removeFighter(id) {
  const i = ctx.fighters.findIndex((q) => q.id === id); if (i < 0) return;
  const f = ctx.fighters[i]; ctx.fighters.splice(i, 1); if (f.model) f.model.dispose();
}
const bots = [];                    // {f, brain}: host only
function simpleBrain(f, skill) {    // used only until bot.js exists
  let t = 0, strafe = 1, fire = 0;
  return { update(dt) {
    const inp = f.input; let best = null, bd = 1e9;
    for (const e of ctx.fighters) { if (e === f || !e.alive || e.team === f.team) continue; const d = Math.hypot(e.b.x - f.b.x, e.b.z - f.b.z); if (d < bd) { bd = d; best = e; } }
    t += dt; if (t > 1.4) { t = 0; strafe = Math.random() < .5 ? -1 : 1; }
    inp.primary = inp.heavy = inp.shape = inp.move = inp.special = inp.ult = inp.dash = inp.jump = inp.guard = inp.t1 = inp.t2 = inp.t3 = inp.t4 = inp.grab = false;
    if (!best) { inp.mx = inp.mz = 0; return; }
    const lead = bd / 34; const tx = best.b.x + best.b.vx * lead, tz = best.b.z + best.b.vz * lead, ty = best.b.y + 1.1;
    inp.yaw = Math.atan2(tx - f.b.x, tz - f.b.z); inp.pitch = Math.atan2(ty - (f.b.y + 1.4), bd);
    inp.mx = strafe * .9; inp.mz = bd > 14 ? -1 : bd < 6 ? .8 : 0;
    fire += dt; if (fire > (skill > 1 ? .2 : skill > 0 ? .5 : .9)) { inp.primary = true; if (fire > 1.2) fire = 0; }
    if (Math.random() < dt * (.15 + skill * .2)) inp.shape = true; if (Math.random() < dt * (.1 + skill * .15)) inp.special = true; if (f.ult >= 100) inp.ult = true;
    if (Math.random() < dt * (.2 + skill * .3)) inp.dash = true;
  } };
}
let botWant = 0, botSkill = 1;
function setBots(n, skill = 1) {
  if (!net.isHost()) return;
  botWant = isFill(n) ? n : Math.max(0, Math.min(5, n | 0)); botSkill = skill;
  const humans = ctx.fighters.reduce((c, q) => c + (q.bot ? 0 : 1), 0);      // counted from the court (net.players still holds one who is leaving)
  n = seatsFor(botWant, humans);      // humans + AI never exceed 6: a bot gives its seat to a human who joins
  const taken = new Set(ctx.fighters.filter((q) => !q.bot).map((q) => q.el));      // a human who (re)joined after the bots were seated keeps the deva; the bot takes another
  for (let j = bots.length - 1; j >= 0; j--) if (taken.has(bots[j].f.el)) { removeFighter(bots[j].f.id); bots.splice(j, 1); }
  while (bots.length > n) { const b = bots.pop(); removeFighter(b.f.id); }
  const names = { fire: 'Agni', water: 'Varuna', earth: 'Bhumi', wind: 'Vayu', storm: 'Indra', shade: 'Yama' };
  while (bots.length < n) {
    const used = new Set(ctx.fighters.map((q) => q.el)), free = ELEMENTS.filter((e) => !used.has(e)), el = free[Math.random() * free.length | 0] || ELEMENTS[0];      // any deva nobody plays yet, so all six turn up
    let i = 0; while (ctx.fighters.some((q) => q.id === 'bot' + i)) i++;      // first free id: a removed bot leaves a hole
    const kit = kitOf(el), f = addFighter({ id: 'bot' + i, num: 6 + i, name: (names[el] || EL[el].name) + ' (bot)', el, bot: true, weapon: kit[Math.random() * kit.length | 0] || null }, true);      // a bot carries any weapon of its deva (the sim keeps none: the tuned levels)
    const sp = arena.spawns[(i * 2 + 1) % arena.spawns.length]; f.respawn(sp);      // the odd spawns: people stand on the even ones
    bots.push({ f, brain: botM ? botM.createBot(ctx, f, skill) : simpleBrain(f, skill), skill });
  }
  for (const b of bots) if (b.skill !== skill) { b.skill = skill; b.brain = botM ? botM.createBot(ctx, b.f, skill) : simpleBrain(b.f, skill); }
}

// the host's wishes from the lobby (hud.js): the room size, whether AI fills the empty seats, and how good the AI is
ctx.applyRoom = (r) => {
  if (!net.isHost() || !r || (DEV && hv('auto'))) return;      // a dev URL with auto= brings its own AI seats
  const size = Math.max(2, Math.min(MAXF, r.size | 0)), skill = Math.max(0, Math.min(3, r.skill | 0)), bots = r.fill === false ? 0 : 'fill' + size;
  net.setCap(size);
  const set = (ctx.match && ctx.match.state && ctx.match.state.settings) || {};
  const rules = cleanRules({ ...set, ...r });      // the setup screen's game type, lives, kills, minutes, regen and pickups (rules.js)
  if (ctx.match && ctx.match.setSettings) ctx.match.setSettings({ ...rules, bots, skill, finishers: set.finishers !== false });
  setBots(bots, skill);
};

// the spawn point farthest from every living enemy
function farSpawn(f) {
  let best = arena.spawns[0], bd = -1;
  for (const sp of arena.spawns) { let d = 1e9; for (const e of ctx.fighters) if (e !== f && e.alive) d = Math.min(d, Math.hypot(e.b.x - sp.x, e.b.z - sp.z)); if (d > bd) { bd = d; best = sp; } }
  return best;
}
// ---- snapshots (20 Hz)
const snap = (f) => ({ x: +f.b.x.toFixed(2), y: +f.b.y.toFixed(2), z: +f.b.z.toFixed(2), w: +f.yaw.toFixed(3), p: +f.pitch.toFixed(2), vx: +f.b.vx.toFixed(1), vy: +f.b.vy.toFixed(1), vz: +f.b.vz.toFixed(1), g: f.b.onGround ? 1 : 0,
  a: f.act, t: +f.at.toFixed(2), aw: f.wind, hp: Math.round(f.hp), fo: Math.round(f.focus), ul: Math.round(f.ult), ch: +f.charge.toFixed(2), al: f.alive ? 1 : 0,
  s: [f.status.burn > 0 ? 1 : 0, f.status.chill > 0 ? 1 : 0, +Math.max(0, f.status.frozen).toFixed(1), f.status.stun > 0 || f.status.down > 0 ? 1 : 0, f.status.guard ? 1 : 0, f.status.wet | 0, f.status.inv > 0 ? 1 : 0,
    f.status.fly ? 1 : 0, f.status.armor > 0 ? 1 : 0, f.status.blaze > 0 ? 1 : 0, f.status.veil > 0 ? 1 : 0, f.status.held > 0 ? 1 : 0, f.status.hold > 0 ? 1 : 0,
    f.status.mark > 0 ? 1 : 0, f.status.root > 0 ? 1 : 0, f.status.mantle > 0 ? 1 : 0, f.status.mirror > 0 ? 1 : 0,
    secs(f.status.rage), secs(f.status.fin), secs(f.status.finv)],
  rg: Math.round(num(f.rage)), ...(f.status.finv > 0 ? { fk: fkOf(f) } : {}), ...(Number.isFinite(f.seat) ? { seat: +f.seat.toFixed(2) } : {}) });
const secs = (v) => (v > 0 ? +Math.min(99, v).toFixed(1) : 0);      // a status as seconds left, for the ones a client times itself (wrath, finisher)
// the attacker's element index for a finisher's victim (s.fk): the controller's f.fk, else the element of the one holding the finisher
function fkOf(f) {
  if (Number.isInteger(f.fk) && f.fk >= 0 && f.fk < ELEMENTS.length) return f.fk;
  const a = nearest(f, (q) => q.status.fin > 0, 6);
  return a ? Math.max(0, ELEMENTS.indexOf(a.el)) : 0;
}
// the pair constraint (fighter.js PAIR): the bones of the one this fighter is joined to (finisher or throat hold), from that
// model's previous frame; the same on every client, so every client sees the hand on the neck
function partnerPts(f) {
  const a = f.act, st = f.status;
  const p = a === 'finA' || st.fin > 0 ? nearest(f, (q) => q.status.finv > 0, 4) : a === 'finV' || st.finv > 0 ? nearest(f, (q) => q.status.fin > 0, 4)
    : a === 'hold' ? nearest(f, (q) => q.act === 'held' || q.status.held > 0, 2.5) : a === 'held' ? nearest(f, (q) => q.act === 'hold' || q.status.hold > 0, 2.5) : null;
  return p && p.model && p.pp ? p.pp : undefined;
}
function nearest(f, ok, within = 1e9) {
  let best = null, bd = within;
  for (const q of ctx.fighters) { if (q === f || !ok(q)) continue; const d = Math.hypot(q.b.x - f.b.x, q.b.z - f.b.z); if (d < bd) { bd = d; best = q; } }
  return best;
}
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
function applySnap(f, s) {
  if (!s || typeof s !== 'object') return;
  f.tx = Math.max(-200, Math.min(200, num(s.x))); f.ty = Math.max(-200, Math.min(200, num(s.y))); f.tz = Math.max(-200, Math.min(200, num(s.z))); f.tyaw = num(s.w);
  f.pitch = Math.max(-1.3, Math.min(1.3, num(s.p))); f.b.vx = Math.max(-80, Math.min(80, num(s.vx))); f.b.vz = Math.max(-80, Math.min(80, num(s.vz))); f.b.vy = Math.max(-80, Math.min(80, num(s.vy))); f.b.onGround = !!s.g;
  const a = typeof s.a === 'string' ? s.a.slice(0, 16) : 'idle', t = Math.max(0, num(s.t));
  if (a !== f.act || t < f.at - .15) { f.act = a; f.at = t; f.wind = Math.max(0, Math.min(2, num(s.aw))); }
  f.hp = Math.max(0, Math.min(100, num(s.hp, 100))); f.focus = num(s.fo, 100); f.ult = num(s.ul); f.charge = Math.max(0, Math.min(1, num(s.ch))); f.alive = !!s.al;
  if (Array.isArray(s.s)) { const st = f.status; st.burn = s.s[0] ? 1 : 0; st.chill = s.s[1] ? 1 : 0; st.frozen = num(s.s[2]); st.stun = s.s[3] ? .1 : 0; st.guard = s.s[4] ? 1 : 0; st.wet = num(s.s[5]) | 0; st.inv = s.s[6] ? .1 : 0;
    st.fly = s.s[7] ? 1 : 0; st.armor = s.s[8] ? 1 : 0; st.blaze = s.s[9] ? 1 : 0; st.veil = s.s[10] ? 1 : 0; st.held = s.s[11] ? 1 : 0; st.hold = s.s[12] ? 1 : 0;
    st.mark = s.s[13] ? 1 : 0; st.root = s.s[14] ? 1 : 0; st.mantle = s.s[15] ? 1 : 0; st.mirror = s.s[16] ? 1 : 0;
    st.rage = Math.max(0, Math.min(99, num(s.s[17]))); st.fin = Math.max(0, Math.min(9, num(s.s[18]))); st.finv = Math.max(0, Math.min(9, num(s.s[19]))); }
  f.rage = Math.max(0, Math.min(100, num(s.rg))); f.fk = Number.isInteger(s.fk) && s.fk >= 0 && s.fk < ELEMENTS.length ? s.fk : undefined; f.seat = Number.isFinite(s.seat) ? Math.max(0, Math.min(6, s.seat)) : undefined;
  if (f.fresh) { f.b.x = f.tx; f.b.y = f.ty; f.b.z = f.tz; f.yaw = f.tyaw; f.fresh = false; }
}
function tickRemote(f, dt) {
  const k = 1 - Math.exp(-dt * 16), b = f.b;
  b.x += (f.tx - b.x) * k + b.vx * dt * .0; b.y += (f.ty - b.y) * k; b.z += (f.tz - b.z) * k;
  f.yaw += Math.atan2(Math.sin(f.tyaw - f.yaw), Math.cos(f.tyaw - f.yaw)) * k; f.at += dt;
}

// ---- network
net.on('welcome', () => {
  for (const [id, p] of net.players) {
    const f = addFighter({ id, num: p.slot | 0, name: p.name, el: p.el, color: p.color, weapon: p.weapon }, id === net.id);
    if (p.emblem) setEmblem(f, p.emblem);
    if (id !== net.id && p.s) applySnap(f, p.s);
  }
  ctx.me = ctx.fighters.find((q) => q.id === net.id) || null;
  if (ctx.me) { ctx.me.respawn(arena.spawns[(ctx.me.num * 2) % arena.spawns.length]); camYaw = ctx.me.yaw; if (myEmblem) { setEmblem(ctx.me, myEmblem); net.sendEmblem(myEmblem); } }
  if (net.room && ctx.match && ctx.match.onNet) ctx.match.onNet({ ...net.room, t: 'match', time: net.room.t, from: net.hostId, room: 1 });
  const keep = rejoin && rejoin.keep ? keepOf(rejoin.keep) : null;
  if (keep) { botWant = keep.bots; botSkill = keep.skill; ctx.match && ctx.match.setSettings && ctx.match.setSettings(keep); if (net.isHost()) setBots(botWant, botSkill); }      // keep carries finishers too
  enterGame();
  // a late joiner (or a tab that missed the change) whose arena is not the room's: off to the room's arena, rejoining by itself
  const ra = isArena(net.arena) ? net.arena : net.room && isArena(net.room.arena) ? net.room.arena : null;
  if (ra && ra !== wantArena && !devArena) moveTo(ra, keep);
});
net.on('joined', (id, p) => {
  addFighter({ id, num: p.slot | 0, name: p.name, el: p.el, color: p.color, weapon: p.weapon }, false); hud.feed(String(p.name) + ' entered the court');
  if (net.isHost()) { setBots(botWant, botSkill); setTimeout(() => { ctx.spells && ctx.spells.syncFor && ctx.spells.syncFor(id); ctx.match && ctx.match.sync && ctx.match.sync(id); lotus.syncFor(id); }, 500); }
});
net.on('left', (id) => { const f = ctx.fighters.find((q) => q.id === id); if (f) hud.feed(f.name + ' left'); removeFighter(id); for (const q of [...ctx.fighters]) if (q.bot && !q.local && q.owner === id) removeFighter(q.id); if (net.isHost()) setBots(botWant, botSkill); });
net.on('state', (id, s) => {
  const f = ctx.fighters.find((q) => q.id === id); if (f && !f.local) applySnap(f, s);
  if (s && Array.isArray(s.bots) && id === net.hostId && !net.isHost()) {      // the host's bots
    const seen = new Set();
    for (const bs of s.bots.slice(0, 5)) {
      if (!bs || typeof bs.id !== 'string' || !/^bot[0-4]$/.test(bs.id)) continue; seen.add(bs.id);
      let f2 = ctx.fighters.find((q) => q.id === bs.id);
      if (!f2) { f2 = addFighter({ id: bs.id, num: 6 + +bs.id[3], name: String(bs.name || 'Bot').slice(0, 20), el: bs.el, bot: true, weapon: bs.w }, false); f2.owner = id; }
      else if (f2.local) continue;
      if (f2.el !== bs.el && EL[bs.el]) { f2.el = bs.el; f2.weapon = validWeapon(bs.el, bs.w); giveModel(f2); }
      else if (f2.weapon !== validWeapon(f2.el, bs.w)) { f2.weapon = validWeapon(f2.el, bs.w); if (f2.model && f2.model.setWeapon) f2.model.setWeapon(f2.weapon); }
      applySnap(f2, bs);
    }
    for (const q of [...ctx.fighters]) if (q.bot && !q.local && !seen.has(q.id)) removeFighter(q.id);
  }
});
// The host changed (the host's tab was hidden, or the host left). Bots keep their place and health: the new host takes
// over the copies it has been watching; a client that stops being host turns its bots into copies that follow the new one.
net.on('host', () => {
  if (net.isHost()) {
    const copies = ctx.fighters.filter((q) => q.bot && !q.local).sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const q of copies) {
      const hp = q.hp, alive = q.alive, focus = q.focus, ult = q.ult, at = { x: q.b.x, y: q.b.y, z: q.b.z, yaw: q.yaw };
      attachController(ctx, q); q.respawn(at); q.status.inv = 0;
      q.hp = alive ? Math.max(1, hp) : 30; q.focus = focus; q.ult = ult;      // ponytail: a bot that was down comes back hurt rather than staying down; track KO state per bot if lives must be exact across a host change
      bots.push({ f: q, brain: botM ? botM.createBot(ctx, q, botSkill) : simpleBrain(q, botSkill), skill: botSkill });
    }
    const st = ctx.match && ctx.match.state, set = st && st.settings;
    // in a match the host's settings say how many AI seats; in warm-up what this tab wanted. Never fewer than the copies taken over
    let want = st && st.phase !== 'warmup' && set ? set.bots : botWant;
    if (!isFill(want)) want = Math.max(bots.length, want | 0);
    setBots(want, set && Number.isFinite(set.skill) ? set.skill | 0 : botSkill);
  } else {
    for (const b of bots.splice(0)) { const q = b.f; q.local = false; q.update = () => {}; q.hurt = () => 'pass'; q.respawn = () => {}; q.tx = q.b.x; q.ty = q.b.y; q.tz = q.b.z; q.tyaw = q.yaw; q.fresh = false; }
  }
  refreshHost();
});
net.on('pick', (id, el, color, weapon) => {
  const f = ctx.fighters.find((q) => q.id === id); if (!f || !EL[el]) return;
  const w = validWeapon(el, weapon) || defaultWeapon(el), same = f.el === el;
  f.el = el; f.color = color; f.weapon = w;      // the caster's own record is what every client reads a blow's weapon from (spells.js doMelee)
  if (same && f.model && f.model.setWeapon) { f.model.setWeapon(w); if (f.model.setColor) f.model.setColor(color); } else giveModel(f);      // a same-deva pick keeps the model: weapon and colour only
});
net.on('emblem', (id, data) => { const f = ctx.fighters.find((q) => q.id === id); if (f) setEmblem(f, data); });
net.on('full', () => { if (!lobbyOn) showLobby(); hud.lobbyMsg ? hud.lobbyMsg('The court is full (' + (net.cap || 6) + ' fighters). Ask the host to make room, or try again in a moment.') : 0; });
net.on('arena', (id, keep) => moveTo(id, keep));
// The connection dropped and came back: the server sees a new socket that never joined, so this fighter would be invisible
// to everyone. Reload and rejoin as the same fighter, the way an arena change does (the court resets for this page only).
net.on('reconnect', () => {
  if (moving || !ctx.me) return;
  moving = true; net.setRoom = () => {};
  const set = ctx.match && ctx.match.state && ctx.match.state.settings, me = ctx.me;
  store('ff.rejoin', { t: Date.now(), arena: wantArena, keep: keepOf({ ...set, bots: botWant, skill: botSkill, finishers: !set || set.finishers !== false }), name: me.name, el: me.el, color: me.color, weapon: me.weapon, emblem: myEmblem });
  hud.card && hud.card('Reconnecting', 'Back into the court in a moment', 2);
  setTimeout(() => location.reload(), 300);
});

// ---- voice chat (voice.js): signalling goes through the server (net.rtc), the audio goes straight between the browsers
const VKEY = 'fourfold.voice', VMODES = ['off', 'listen', 'ptt', 'open'];
let voice = null, voiceMode = 'off';      // the mode is remembered in this browser
try { voiceMode = localStorage.getItem(VKEY) || 'off'; } catch { /* private mode */ }
if (!VMODES.includes(voiceMode)) voiceMode = 'off';
ctx.voiceModeNow = () => voiceMode;
ctx.voiceVolume = (v) => { if (voice) voice.setVolume(v); };
ctx.voiceMode = async (mode) => {
  if (!voice || !VMODES.includes(mode)) return { ok: false, reason: 'Voice chat is not available in this build.' };
  let r = { ok: true, reason: '' };
  if (mode === 'off') { await voice.setMic('off'); await voice.setEnabled(false); }
  else {
    r = await voice.setEnabled(true);
    if (!r.ok) mode = 'off';
    else if (mode === 'listen') r = await voice.setMic('off');
    else { r = await voice.setMic(mode); if (!r.ok) mode = 'listen'; }      // no microphone or refused: still hear the others
  }
  voiceMode = mode; try { localStorage.setItem(VKEY, mode); } catch { /* private mode */ }
  if (mode !== 'off' && net.id) for (const id of net.players.keys()) if (id !== net.id) voice.peerJoined(id);
  return r;
};
opt('./voice.js').then((m) => {
  if (!m || !m.createVoice) return;
  // across the internet the browsers need a STUN server to find each other; on a LAN they still pick the direct route
  const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  voice = ctx.voice = m.createVoice({ selfId: () => net.id, send: (to, data) => net.rtc(to, data), iceServers,
    ...(HASH.includes('fakemic') ? { getMedia: () => Promise.resolve(m.fakeMicStream(window.AudioContext || window.webkitAudioContext)) } : {}) });      // #fakemic: a test tone instead of a microphone
  net.on('rtc', (from, data) => voice.onSignal(from, data));
  net.on('joined', (id) => { if (voiceMode !== 'off') voice.peerJoined(id); });
  net.on('left', (id) => voice.peerLeft(id));
  net.on('welcome', () => { if (voiceMode !== 'off') ctx.voiceMode(voiceMode); });      // in the court now: connect to the others
});
const typing = (e) => { const t = e.target && e.target.tagName; return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT'; };
addEventListener('keydown', (e) => { if (e.code === 'KeyB' && !e.repeat && voice && voiceMode === 'ptt' && !typing(e) && !e.ctrlKey && !e.metaKey) voice.ptt(true); });
addEventListener('keyup', (e) => { if (e.code === 'KeyB' && voice) voice.ptt(false); });
addEventListener('blur', () => { if (voice) voice.ptt(false); });
net.on('ev:arena', (e) => { if (e && e.from === net.hostId) moveTo(e.id, e.keep); });      // the relay copy (see ctx.setArena)
for (const t of ['cast', 'hit', 'clash', 'cx', 'refl', 'sync']) net.on('ev:' + t, (e) => { if ((t === 'clash' || t === 'sync') && e.from !== net.hostId) return; ctx.spells && ctx.spells.onNet(e); });      // only the host decides clashes
for (const t of ['match', 'ko']) net.on('ev:' + t, (e) => ctx.match && ctx.match.onNet(e));
net.on('ev:lotus', (e) => lotus.onNet(e));
// eight banner spots: person n takes spot n, and the first two people also the last two spots
function setEmblem(f, data) { const t = emblemTex(data); f.emblemTex = t; if (f.model) f.model.setEmblem(t); if (banners) { banners.set(f.num % 8, t, f.color || EL[f.el].color); if (f.num + 6 < 8) banners.set(f.num + 6, t, f.color || EL[f.el].color); } }

// ---- arena change: save who we are, reload into the new arena; the reload rejoins by itself (see rejoin above)
let moving = false;
function moveTo(id, keep) {
  if (moving || !isArena(id) || id === wantArena) return;
  moving = true;
  net.setRoom = () => {};      // the old arena's match must not reach the server after it cleared the room (the reload starts in warm-up)
  const me = ctx.me;
  store('ff.rejoin', { t: Date.now(), arena: id, keep: keepOf(keep), ...(me ? { name: me.name, el: me.el, color: me.color, weapon: me.weapon, emblem: myEmblem } : {}) });
  hud.card && hud.card(arenaById(id).name, 'The host moved the fight', 2);
  setTimeout(() => { if (devArena) location.hash = HASH.replace(/arena=[^&]*/, 'arena=' + id); location.reload(); }, 300);      // a moment for the host's message to leave
}

// ---- lobby
let playing = false, myEmblem = null, preview = null, previewEl = '', previewBusy = false, choice = { el: hv('auto', 'fire'), color: null, weapon: null };
async function setPreview(el, color, weapon) {
  choice.el = EL[el] ? el : 'fire'; choice.color = color || null; choice.weapon = validWeapon(choice.el, weapon) || defaultWeapon(choice.el);
  if (previewBusy) return; previewBusy = true;
  while (previewEl !== choice.el) { const want = choice.el, m = await createFighterModel({ el: want, color: choice.color }); if (preview) preview.dispose(); preview = m; previewEl = want; if (!playing) scene.add(m.group); else m.dispose(); }
  if (preview) { preview.setColor(choice.color); if (preview.setWeapon) preview.setWeapon(choice.weapon); }
  previewBusy = false;
}
// B in the warm-up: the next weapon of my deva; everyone is told (net.pick), and only here (a swap never races a fight: ROUND8 section 9)
function cycleWeapon() {
  const me = ctx.me; if (!me) return;
  const kit = kitOf(me.el); if (kit.length < 2) return;
  const w = kit[(Math.max(0, kit.indexOf(me.weapon)) + 1) % kit.length];
  me.weapon = w; if (me.model && me.model.setWeapon) me.model.setWeapon(w);
  net.pick(me.el, me.color, w);
  const info = infoOf(me.el, w); hud.toast && hud.toast(info ? info.name + ': ' + info.desc : w, 2);
}
function refreshHost() { if (playing && hud.showHost) hud.showHost(hostPanel && net.isHost() && (!ctx.match || !ctx.match.state || ctx.match.state.phase === 'warmup'), (settings) => { hostPanel = false; ctx.match && ctx.match.start(settings); refreshHost(); }); }
let hostPanel = false;      // H (or the menu) opens the host's match settings; the mouse is freed while it is open
function enterGame() {
  playing = true; hud.hideLobby && hud.hideLobby(); if (preview) { preview.dispose(); preview = null; previewEl = ''; }
  sfx.init && sfx.init(); refreshHost();
  hud.card && hud.card('The Court of Four', net.isHost() ? 'Warm-up. Press H to set up and start the match.' : 'Warm-up: practise freely. The host starts the match.', 4);
}
await loadFighterAssets();
document.getElementById('loading')?.remove();
net.connect();
let lobbyOn = false;
function showLobby() {
  lobbyOn = true;
  if (hud.showLobby) try { hud.showLobby({
    onPick: (el, color, weapon) => setPreview(el, color, weapon),
    onJoin: ({ name, el, color, emblem, weapon }) => { myEmblem = emblem || null; choice.el = EL[el] ? el : 'fire'; choice.weapon = validWeapon(choice.el, weapon) || defaultWeapon(choice.el); sfx.init && sfx.init(); net.join({ name, el: choice.el, color: color || EL[choice.el].color, weapon: choice.weapon }); },
  }); } catch (e) { console.error('[fourfold] the lobby failed to open', e); }      // a broken lobby must not stop the game loop
}
const rejoining = !!(rejoin && typeof rejoin.name === 'string');
if (rejoining) {      // back from an arena change: the same name, deva, colour and emblem, straight into the court
  choice.el = EL[rejoin.el] ? rejoin.el : 'fire'; myEmblem = typeof rejoin.emblem === 'string' ? rejoin.emblem : null;
  net.join({ name: rejoin.name, el: choice.el, color: typeof rejoin.color === 'string' ? rejoin.color : EL[choice.el].color, weapon: validWeapon(choice.el, rejoin.weapon) || defaultWeapon(choice.el) });
} else showLobby();
setPreview(choice.el, null);
if (DEV && hv('auto') && !rejoining) setTimeout(() => net.join({ name: 'Dev', el: hv('auto'), color: EL[hv('auto')] ? EL[hv('auto')].color : '#ffffff', weapon: hv('weapon') || undefined }), 400);
if (hud.menu) { hud.menu.onVolume = (v) => sfx.setVolume && sfx.setVolume(v); hud.menu.onEffects = (on) => { pipe.post = !!on; };
  if (hud.menu.setQuality) { hud.menu.setQuality(pipe.tier, TIERS); hud.menu.onQuality = (t) => pipe.setTier(t, true); pipe.onTier = (t) => hud.menu.setQuality(t); }
  if (hud.menu.setFps) { hud.menu.setFps(pipe.fpsCap); hud.menu.onFps = (n) => pipe.setFpsCap(n); }      // frame rate: 60 (steady) or 0 (the screen's own)
  hud.menu.onLeave = () => location.reload(); }

// ---- camera
let devCam = null;
let camYaw = Math.PI, camPitch = -.05, camDist = 3.5, sendT = 0, time = 0, lastPhase = '', botsWanted = isFill(hv('bots')) ? hv('bots') : +hv('bots', 0);
let hitStop = 0, lastAct = '', pendingClip = null;
const look2 = { x: 0, y: 0 }, pivot = new THREE.Vector3(), want = new THREE.Vector3(), tmp = new THREE.Vector3(), fwd = new THREE.Vector3();
let camRide = 0;
// ---- aim (docs/CONTROLS.md): L2 / Z / the middle mouse pulls the camera in over the shoulder and slows the look. On a pad it also assists:
// L2 snaps the crosshair onto the foe nearest it within AIM.snap degrees, then a foe within AIM.stick slows the stick and is followed gently.
// The shot itself is pulled onto the foe by player.js aim() (people, pad or mouse). ctx.aimLock: the id the crosshair is held on ('' none)
const AIM = { snap: 30, stick: 7, range: 45, snapT: .16 };
let aimK = 0, aimWas = false, snapT = 0, snapId = '';
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function aimFoe(me, maxDeg, id = '') {
  const r = ctx.camRay, cos = Math.cos(maxDeg * Math.PI / 180), M = ctx.match && ctx.match.state, team = M && (M.mode === 'teams' || M.mode === 'tdm');
  let best = null, bc = cos;
  for (const e of ctx.fighters) {
    if (e === me || !e.alive || (team && e.team === me.team) || (id && e.id !== id)) continue;
    const ex = e.b.x - r.ox, ey = e.b.y + 1.1 - r.oy, ez = e.b.z - r.oz, d = Math.hypot(ex, ey, ez);
    if (d < 1.5 || d > AIM.range) continue;
    const c = (ex * r.dx + ey * r.dy + ez * r.dz) / d;
    if (c > bc && !raycast(arena.colliders, r.ox, r.oy, r.oz, ex / d, ey / d, ez / d, d - .6)) { bc = c; best = e; }
  }
  return best;
}
// turn the camera toward foe e by the share k of the way (0..1)
function aimTurn(e, k) {
  const r = ctx.camRay, ex = e.b.x - r.ox, ey = e.b.y + 1.1 - r.oy, ez = e.b.z - r.oz;
  camYaw += wrapA(Math.atan2(ex, ez) - camYaw) * k; camPitch += (Math.atan2(ey, Math.hypot(ex, ez)) - camPitch) * k;
}
function aimAssist(me, dt, aiming) {
  ctx.aimLock = '';
  if (!aiming || !pad.on) { aimWas = aiming; snapT = 0; return; }
  if (!aimWas) { const e = aimFoe(me, AIM.snap); if (e) { snapT = AIM.snapT; snapId = e.id; } }
  aimWas = true;
  if (snapT > 0) { snapT -= dt; const e = aimFoe(me, 90, snapId); if (e) { aimTurn(e, Math.min(1, dt * 16)); ctx.aimLock = e.id; } else snapT = 0; return; }
  const e = aimFoe(me, AIM.stick);
  if (e) { look2.x *= .55; look2.y *= .55; aimTurn(e, Math.min(1, dt * 3)); ctx.aimLock = e.id; }      // friction on the stick, and a gentle follow
}
function camera(dt, raw) {
  const me = ctx.me;
  if (!playing || !me) {            // lobby: the chosen fighter on a slow turntable
    const sp = arena.spawns[0] || { x: 0, y: 0, z: 0, yaw: 0 }, a = time * .25;
    if (preview) preview.update(dt, { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw + Math.sin(a) * .5, pitch: 0, vx: 0, vz: 0, grounded: true, act: 'idle', at: 0 });
    // the menu (hud.js / menu.js) may own the camera here: ctx.menuCam(dt, cam, time, spawn, arena) returns true when it placed it
    if (!(ctx.menuCam && ctx.menuCam(dt, cam, time, sp, arena))) {
      const fx2 = Math.sin(sp.yaw), fz2 = Math.cos(sp.yaw);
      cam.position.set(sp.x + fx2 * 3.4 - fz2 * .0, sp.y + 1.45, sp.z + fz2 * 3.4); cam.lookAt(sp.x, sp.y + 1.05, sp.z); cam.fov = 40; cam.updateProjectionMatrix();
    }
    arena.follow && arena.follow(sp.x, sp.z); return;
  }
  const aiming = !!(me.input && me.input.aim) && me.alive !== false;
  lookDelta(raw, look2, aiming);
  if (cine.update(dt, cam)) {      // a finisher or the awakening owns the camera; the play camera picks up where it was
    if (me.model) me.model.group.visible = true; camDist = 3.5;
    const r = ctx.camRay; r.ox = cam.position.x; r.oy = cam.position.y; r.oz = cam.position.z;
    arena.follow && arena.follow(me.b.x, me.b.z); return;
  }
  aimAssist(me, raw, aiming);
  aimK += ((aiming ? 1 : 0) - aimK) * Math.min(1, raw * 12);
  camYaw -= look2.x; camPitch = Math.max(-1.15, Math.min(1.25, camPitch - look2.y));
  const cp = Math.cos(camPitch), dx = Math.sin(camYaw) * cp, dy = Math.sin(camPitch), dz = Math.cos(camYaw) * cp, rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
  const rideW = me.act === 'ride' && Number.isFinite(me.seat) ? me.seat : 0;      // on a mount: ride above and behind it, not inside it
  camRide += (rideW - camRide) * Math.min(1, raw * 4);
  const b = me.b, side = .62 + aimK * .14, up = 1.58 + camRide - aimK * .04;
  pivot.set(b.x + rx * side, b.y + up, b.z + rz * side);
  let d = 3.5 + camRide * 1.2 + (me.charge > 0 && me.act !== 'w_wind' ? -.4 : 0) - aimK * 1.5;
  const h = raycast(arena.colliders, pivot.x, pivot.y, pivot.z, -dx, -dy, -dz, d + .3);
  if (h) d = Math.max(.5, h.dist - .3);
  camDist = d < camDist ? d : camDist + (d - camDist) * Math.min(1, raw * 5);
  want.set(pivot.x - dx * camDist, pivot.y - dy * camDist + .12, pivot.z - dz * camDist);
  cam.position.copy(want);
  if (fx.shake > 0) { cam.position.x += (Math.random() - .5) * fx.shake * .3; cam.position.y += (Math.random() - .5) * fx.shake * .3; }
  tmp.set(pivot.x + dx * 20, pivot.y + dy * 20, pivot.z + dz * 20); cam.lookAt(tmp);
  const fov = (me.charge > 0 ? 62 - me.charge * 7 : 62) - aimK * 12 - (me.act === 'w_bowdraw' ? 4 : 0); if (Math.abs(cam.fov - fov) > .1) { cam.fov += (fov - cam.fov) * Math.min(1, raw * 8); cam.updateProjectionMatrix(); }
  if (DEV && devCam) { const f = devCam; cam.position.set(b.x + f.x * Math.sin(me.yaw + f.a) , b.y + f.y, b.z + f.x * Math.cos(me.yaw + f.a)); cam.lookAt(b.x, b.y + f.at, b.z); cam.fov = f.fov || 40; cam.updateProjectionMatrix(); }      // dev: a close camera that orbits the fighter (tools/shot.mjs)
  const r = ctx.camRay; r.ox = cam.position.x; r.oy = cam.position.y; r.oz = cam.position.z; r.dx = dx; r.dy = dy; r.dz = dz;
  if (me.model) me.model.group.visible = camDist > .9;
  arena.follow && arena.follow(b.x, b.z);
}

// ---- cinema: finishers, the awakening, combo enders, the winner's clip
// A finisher plays on the attacker's and the victim's clients; when its knock-out ends the match every client watches it.
function watchCine(me) {
  for (const f of ctx.fighters) {
    const on = f.status.fin > 0;
    if (on && !f.cineFin) {
      const v = nearest(f, (q) => q.status.finv > 0, 6) || (me !== f && me.status.finv > 0 ? me : null);
      if ((f === me || v === me || (v && ctx.match && ctx.match.decisive && ctx.match.decisive(v.id))) && cine.name !== 'finisher') cine.play('finisher', f, v);
    }
    f.cineFin = on;
  }
  // my own fack lands before the attacker's snapshot says fin: start on my side at once
  if (me.status.finv > 0 && !me.cineFinv && cine.name !== 'finisher') { const a = nearest(me, (q) => q.status.fin > 0, 6) || nearest(me, (q) => q.alive, 3.5); if (a) { cine.play('finisher', a, me); a.cineFin = true; } }
  me.cineFinv = me.status.finv > 0;
  if (me.act === 'awaken' && lastAct !== 'awaken') {      // the deva's wrath clip as a cut-in band if one is installed (the play camera stays, so the band never covers a close-up); else the in-engine shot
    const u = clipUrl('rage-' + me.el);
    if (u && hud.cutin) hud.cutin(u); else if (!cine.active) cine.play('awaken', me);
  }
  lastAct = me.act;
}
// the enders of a string: the chain's and the palm's finishers, and the round-4 enders (Breaker, Launcher, Signature, Smash, Meteor, Ram)
const ender = (k) => { const M = MELEE[k]; return !!M && !!(M.finisher || M.ender || M.breakGuard || M.launch || M.spike || k === 9 || k === 11 || k === 15); };
function comboKick(s = .08) { hitStop = Math.max(hitStop, s); if (!cine.active) { cam.fov += 5; cam.updateProjectionMatrix(); } }      // the play camera eases it back
// ---- what a blow sounds and feels like, by the attacker's weapon (docs/ROUND8-WEAPONS.md section 4). The attacker is found by the id of the cast (fighter number x 1e6)
const attackerOf = (e) => (e && e.id ? ctx.fighters.find((q) => q.num === Math.floor(e.id / 1e6)) : null);
const w8Of = (f) => (f && WEAPONS[f.weapon] ? WEAPONS[f.weapon].w8 : 2);
function swingSound(e, v) {
  const f = e.kind === 'melee' ? attackerOf(e) : null, w = f && WEAPONS[f.weapon];
  if (w && !(MELEE[e.pow - 1] && MELEE[e.pow - 1].kick)) sfx.play(w.sfx, v * .7, swingRate(f.comboN | 0)); else sfx.play(e.pow >= 2 ? 'throw' : 'swing', v * .7, e.kind === 'melee' && f ? swingRate(f.comboN | 0) : 1);
}
function hitSound(e, v) {
  const f = e.kind === 'melee' ? attackerOf(e) : null, w = f && WEAPONS[f.weapon];
  sfx.play(w && w.w8 === 3 ? 'heavy' : 'hit', v, e.kind === 'melee' ? swingRate((e.cn | 0) + 1) : 1);
  if (w && (w.sfx === 'blade' || w.sfx === 'pierce')) sfx.play('clang', v * .3, swingRate((e.cn | 0) + 2));
}
// my own landed blow: a hit-stop (the models' animation only) and a shake that grow with the weapon's weight and a finisher; a finisher also kicks the camera
function meleeFeel(e) {
  const fin = ender(e.pow - 1), w8 = w8Of(ctx.me);
  const s = hitStopFor(w8, fin, e.cn | 0);
  if (fin) comboKick(s); else if (w8 === 3) hitStop = Math.max(hitStop, s);      // an ordinary blow freezes the models only with a heavy weapon: a mash of light blows must not stutter (8 hits a second x 0.03 s is a quarter of the time)
  ctx.fx && ctx.fx.addShake(shakeFor(w8, fin) * .5);
}
// optional clips: /assets/cine/index.json (the server answers {} when there is none) names win-<el> and rage-<el>
let clips = null;
fetch('/assets/cine/index.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { clips = j && typeof j === 'object' ? j : null; }).catch(() => {});
function clipUrl(name) {
  if (!clips) return null;
  const list = Array.isArray(clips) ? clips : Array.isArray(clips.clips) ? clips.clips : null;
  let v = list ? list.find((c) => c === name || (c && (c.name === name || c.id === name))) : clips[name];
  if (v && typeof v === 'object') v = v.url || v.file || v.src;
  if (typeof v !== 'string' || !v || /^(javascript|data):/i.test(v)) return null;
  if (v === name) v = name + '.mp4';
  return /^(https?:)?\//.test(v) ? v : '/assets/cine/' + v;
}
function winClip() {
  const st = ctx.match && ctx.match.state; if (!st || st.winner === null || st.winner === undefined) return null;
  const me = ctx.me, w = me && ctx.match.teamOf(me) === st.winner ? me : ctx.fighters.find((f) => ctx.match.teamOf(f) === st.winner);
  return w ? clipUrl('win-' + w.el) : null;
}

// ---- loop
const FAR2 = 20 * 20;      // past 20 m a fighter's cloth is not simulated: at that size its sway does not show
const clock = { t0: performance.now() / 1000, last: performance.now() / 1000, getDelta() { const n = performance.now() / 1000, d = n - this.last; this.last = n; return d; }, getElapsedTime() { return performance.now() / 1000 - this.t0; } };      // THREE.Clock is deprecated in r187 (a console warning on every load); this keeps its two calls
let stepDt = 0, skipDraw = false, devFreeze = false;      // devFreeze: the live loop barely advances, so ff.step() is the only clock (tools/shot.mjs frame-by-frame captures)
const frame = () => {
  const raw = stepDt || (devFreeze ? (clock.getDelta(), 1e-4) : Math.max(1e-4, Math.min(clock.getDelta(), 1 / 30))), dt = raw;
  time += dt; pollPad();
  if (hud.gamepad !== pad.on) hud.gamepad = pad.on;
  pipe.warmOthers = !playing || !!(typeof hud.menu === 'function' && hud.menu.isOpen());      // the other quality tiers warm up only where one can be picked
  const me = ctx.me;
  if (playing && me) {
    if (pressed.Escape && hud.moves && hud.moves.isOpen && hud.moves.isOpen()) hud.moves(false);      // Esc closes the move list before it opens the menu
    else if (pressed.Escape && typeof hud.menu === 'function') { const open = !hud.menu.isOpen(); hud.menu(open); if (open) document.exitPointerLock && document.exitPointerLock(); }
    if (pressed.KeyB && ctx.me && ctx.match && ctx.match.state && ctx.match.state.phase === 'warmup') cycleWeapon();      // the warm-up: try each weapon on a bot
    if (pressed.KeyH && net.isHost()) { hostPanel = !hostPanel; if (hostPanel) document.exitPointerLock && document.exitPointerLock(); refreshHost(); }
    if (me.alive) me.respawnIn = undefined;
    if (hud.scoreboard) hud.scoreboard(!!keys.Tab);
    camera(dt, raw);
    fillInput(me.input, camYaw, camPitch);
    if ((typeof hud.menu === 'function' && hud.menu.isOpen()) || hostPanel) { const i = me.input; i.mx = i.mz = 0; i.light = i.strong = i.fire = i.aim = i.primary = i.heavy = i.shape = i.move = i.special = i.ult = i.jump = i.dash = i.guard = i.t1 = i.t2 = i.t3 = i.t4 = i.grab = i.emote = i.rage = false; i.emoteN = -2; }      // -2: the wheel was closed by the menu, play nothing
    if (net.isHost()) { if (botsWanted && !bots.length && (!ctx.match || ctx.match.state.phase === 'warmup')) setBots(botsWanted, +hv('skill', 1)); for (const b of bots) b.brain.update(dt); }
    const teams = ctx.match && ctx.match.teamOf;
    const warm = !ctx.match || ctx.match.state.phase === 'warmup';
    for (const f of ctx.fighters) {
      if (teams) f.team = ctx.match.teamOf(f);
      if (f.local) {
        f.update(dt);
        if (warm) { if (!f.alive) { f.downFor = (f.downFor || 0) + dt; if (f === me) me.respawnIn = Math.max(0, 3 - f.downFor); if (f.downFor >= 3) { f.downFor = 0; f.respawn(farSpawn(f)); } } else f.downFor = 0; }      // warm-up: nobody stays down
      } else tickRemote(f, dt);
    }
    ctx.spells && ctx.spells.update(dt);
    lotus.update(dt);
    arena.update && arena.update(dt, time, ctx.fighters); banners && banners.update(dt, time);      // the arena steps its destruct and flames
    // a combo ender freezes the models for 80 ms (animation only: the simulation keeps its own time)
    const mdt = hitStop > 0 ? 0 : dt; hitStop = Math.max(0, hitStop - dt);
    for (const f of ctx.fighters) if (f.model) {
      f.rageK = (f.rageK || 0) + ((f.status.rage > 0 ? 1 : 0) - (f.rageK || 0)) * Math.min(1, dt * 4);      // the wrath look eases in and out
      f.model.setRage && f.model.setRage(f.rageK);
      f.model.update(mdt, { x: f.b.x, y: f.b.y, z: f.b.z, yaw: f.yaw, pitch: f.pitch, vx: f.b.vx, vy: f.b.vy, vz: f.b.vz, grounded: f.b.onGround, act: f.act, at: f.at, wind: f.wind, frozen: f.status.frozen > 0, st: f.status,
        fk: f.status.finv > 0 ? fkOf(f) : -1, seat: Number.isFinite(f.seat) ? f.seat : undefined, partner: partnerPts(f),
        far: f !== me && (f.b.x - cam.position.x) ** 2 + (f.b.z - cam.position.z) ** 2 > FAR2 });      // far: cloth rides the body rigidly (regalia.js)
    }
    for (const f of ctx.fighters) if (f.model && f.model.pts) f.pp = f.model.pts(f.pp || {});      // read by the partner next frame
    watchCine(me);
    cam.updateMatrixWorld();
    vfx && vfx.update(dt, time);
    if (ctx.match) {
      ctx.match.update(dt);
      const ph = ctx.match.state.phase; if (ph !== lastPhase) { lastPhase = ph; refreshHost(); if (ph === 'matchEnd') pendingClip = winClip(); }
      if (pendingClip && !cine.active) { const u = pendingClip; pendingClip = null; if (hud.cutscene) Promise.resolve(hud.cutscene(u)).catch(() => {}); }
    }
    if (ctx.spells) {
      for (const e of ctx.spells.events) {
        const d = Math.hypot((e.x ?? 0) - cam.position.x, (e.z ?? 0) - cam.position.z), v = Math.max(.08, 1 - d / 45);
        if (e.type === 'cast') swingSound(e, v); else if (e.type === 'impact') sfx.play('thud', v * .6); else if (e.type === 'hit') { hitSound(e, v); if (me && e.id && Math.floor(e.id / 1e6) === me.num && e.what !== 'pass') { hud.hitMarker(false); me.gainUlt && me.gainUlt(e.pow >= 3 ? 14 : e.pow === 2 ? 8 : 4); if (e.kind === 'melee') meleeFeel(e); } }
        else if (e.type === 'clash' || e.type === 'react' || e.type === 'reflect') sfx.play('zap', v); else if (e.type === 'break') sfx.play('heavy', v * .8);
      }
    }
    if (voice) voice.update(dt);
    hud.update && hud.update(dt);
    if ((sendT -= dt) <= 0) { sendT = .05; const s = snap(me); if (bots.length) s.bots = bots.map((b) => ({ id: b.f.id, el: b.f.el, w: b.f.weapon, name: b.f.name, ...snap(b.f) })); net.sendState(s); }
  } else { camera(dt, raw); arena.update && arena.update(dt, time); }      // the front screens read the pad themselves (hud.js)
  fx.update(dt);
  if (!skipDraw) pipe.render();
  if (ctx.spells) ctx.spells.events.length = 0;
  endFrame();
  // if the machine cannot hold 42 fps: fewer pixels, then a lower tier (quality.js)
  if (!stepDt) pipe.tick(raw);
};
renderer.setAnimationLoop(pipe.pace(frame));      // frame pacing (quality.js): a steady rate rather than one that swings
if (DEV) window.ff = { freeze(on) { devFreeze = !!on; }, camFree(o) { devCam = o || null; }, camSet(yaw, pitch, dist) { camYaw = yaw; camPitch = pitch; if (dist) camDist = dist; }, setEl(el, weapon) { const f = ctx.me; f.el = el; f.weapon = validWeapon(el, weapon) || defaultWeapon(el); return giveModel(f); }, lotus, ctx, net, scene, cam, renderer, composer, pipe, arena, bots, THREE, cine, get me() { return ctx.me; }, get voice() { return voice; }, setBots, setEmblem,
  get tier() { return pipe.tier; }, setTier: (t) => pipe.setTier(t), draw: () => pipe.render(),
  look(yaw, pitch) { camYaw = yaw; if (pitch !== undefined) camPitch = pitch; },
  step(seconds = 1) { stepDt = 1 / 60; const n = Math.round(seconds * 60); try { for (let i = 0; i < n; i++) { skipDraw = i < n - 1; frame(); } } finally { stepDt = 0; skipDraw = false; } } };
