// Throw-away checks for index.html + hud.js (no browser):
//  1. every id hud.js looks up with $('...') exists exactly once in index.html; unused ids are listed
//  2. no innerHTML / outerHTML / insertAdjacentHTML in hud.js
//  3. smoke run: createHud on a tiny fake DOM, a fake ctx, 20 s of updates plus every API call
//  4. the new parts: technique slots, grab / flight hints, the move list, AI seats in the host panel,
//     roster grouping, nameplates (created, packed pips, hidden in the lobby, dropped when a fighter leaves)
//  5. round 3: six deva cards ("coming" while a kit is missing), the new status pills, the realm picker and the realm name,
//     the loading screen and the rejoin key, gamepad navigation of the menu / move list / host panel
import './stubs.mjs';
import { readFileSync } from 'node:fs';

const root = new URL('../public/', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const js = readFileSync(new URL('js/hud.js', root), 'utf8');
let fail = 0;
const bad = m => { fail++; console.log('FAIL', m); };

// ---- 1. ids ----
const count = {};
for (const m of html.matchAll(/\sid="([^"]+)"/g)) count[m[1]] = (count[m[1]] || 0) + 1;
const used = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]));
for (const id of used) if (count[id] !== 1) bad(`id "${id}" appears ${count[id] || 0} times in index.html`);
for (const m of js.matchAll(/ST_KEYS = \[([^\]]+)\]/g)) for (const k of m[1].match(/'([a-z]+)'/g)) { const id = 'st-' + k.replace(/'/g, ''); used.add(id); if (count[id] !== 1) bad(`status pill ${id} appears ${count[id] || 0} times`); }
const unused = Object.keys(count).filter(id => !used.has(id));
console.log(`ids: ${used.size} looked up by hud.js, all present once: ${[...used].every(id => count[id] === 1)}`);
console.log(`ids in markup not used by hud.js: ${unused.join(', ') || 'none'}`);
for (const [id, n] of Object.entries(count)) if (n > 1) bad(`duplicate id "${id}" x${n}`);

// ---- 2. no HTML injection sinks ----
const sinks = js.match(/\b(innerHTML|outerHTML|insertAdjacentHTML)\b/g);
if (sinks) bad('hud.js uses ' + sinks.join(', ')); else console.log('innerHTML/outerHTML/insertAdjacentHTML in hud.js: none');

// ---- 3. smoke run on a fake DOM ----
const listeners = new Map();
class El {
  constructor(id, tag = 'div') {
    this.id = id; this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.value = ''; this.files = []; this.disabled = false;
    this._cls = new Set(); this._attr = {}; this.textContent = '';
    const self = this;
    this.style = new Proxy({ setProperty(k, v) { self.style[k] = String(v); } }, {});
    this.classList = { toggle: (c, on) => (on ?? !self._cls.has(c)) ? self._cls.add(c) : self._cls.delete(c), add: c => self._cls.add(c), remove: c => self._cls.delete(c), contains: c => self._cls.has(c) };
    this.content = { cloneNode: () => new El(null, 'fragment') };
  }
  get offsetParent() { return this._cls.has('hide') ? null : {}; }
  // elements without an id (made by hud.js) keep their own listeners, so one click does not reach every anonymous button
  _ls(t) { if (this.id) { const k = this.id + ':' + t; if (!listeners.has(k)) listeners.set(k, []); return listeners.get(k); } const m = this._own || (this._own = {}); return m[t] || (m[t] = []); }
  click() { for (const fn of this._ls('click')) fn({ target: { closest: () => this } }); if (this.onClick) this.onClick(); }
  dispatchEvent(ev) { for (const fn of this._ls(ev.type)) fn(ev); }
  closest() { return null; }
  set className(v) { this._cls = new Set(v.split(/\s+/).filter(Boolean)); }
  get firstChild() { return this.children[0] || null; }
  get parentElement() { return null; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; }
  insertBefore(c, ref) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); const j = ref ? this.children.indexOf(ref) : -1; j >= 0 ? this.children.splice(j, 0, c) : this.children.push(c); return c; }
  querySelector(sel) { const q = this._q || (this._q = {}); return q[sel] || (q[sel] = new El(null)); }
  querySelectorAll(sel) {
    const q = this._qa || (this._qa = {});
    if (q[sel]) return q[sel];
    const btns = (k, vs, id) => vs.map(v => { const b = new El(id ? id + v : null, 'button'); b.dataset[k] = v; if (id) byId[id + v] = b; return b; });
    return (q[sel] = sel === 'path' ? [new El(null), new El(null), new El(null), new El(null)] : sel === 'line' ? [new El(null), new El(null), new El(null)]
      : this.id === 'host-bots' && sel === '[data-v]' ? btns('v', ['0', '1', '2', '3', '4', '5', 'fill'])
      : this.id === 'host-size' && sel === '[data-v]' ? btns('v', ['2', '3', '4', '5', '6'])
      : this.id === 'host-mode' && sel === '[data-v]' ? btns('v', ['auto', 'ffa', 'teams', 'dm', 'tdm', 'trial'])
      : this.id === 'host-skill' && sel === '[data-v]' ? btns('v', ['0', '1', '2', '3'])
      : this.id === 'host-lives' && sel === '[data-v]' ? btns('v', ['def', '1', '2', '3', '4', '5'])
      : this.id === 'host-kills' && sel === '[data-v]' ? btns('v', ['def', '5', '10', '15', '20', '30'])
      : this.id === 'host-min' && sel === '[data-v]' ? btns('v', ['2', '3', '5', '8', '10'])
      : this.id === 'lobby-cards' && sel === '[data-el]' ? btns('el', ['fire', 'water', 'earth', 'wind', 'storm', 'shade'], 'card-')
      : this.id === 'mv-tabs' && sel === '[data-el]' ? btns('el', ['fire', 'water', 'earth', 'wind', 'storm', 'shade']).map(b => { b.onClick = () => { for (const fn of listeners.get('mv-tabs:click') || []) fn({ target: { closest: () => b } }); }; return b; }) : []);
  }
  addEventListener(t, fn) { this._ls(t).push(fn); }
  setAttribute(k, v) { this._attr[k] = String(v); }
  getAttribute(k) { return this._attr[k]; }
  getContext() { return document.createElement('canvas').getContext('2d'); }
  blur() {}
}
const byId = {};
const realCreate = document.createElement;
globalThis.document = {
  getElementById: id => { if (count[id] !== 1) bad('lookup of missing id ' + id); return byId[id] || (byId[id] = new El(id)); },
  createElement: tag => (tag === 'canvas' ? Object.assign(realCreate(), { tagName: 'CANVAS' }) : new El(null, tag)),
  addEventListener() {}, body: { appendChild() {} }, documentElement: { classList: { remove() {} } },
};
const winKeys = [];
const sentKeys = [];
globalThis.window.innerWidth = 1280; globalThis.window.innerHeight = 720; globalThis.window.addEventListener = (t, fn) => { if (t === 'keydown') winKeys.push(fn); };
globalThis.window.dispatchEvent = e => { sentKeys.push(e.code + ':' + e.type); };
globalThis.KeyboardEvent = class extends Event { constructor(t, o) { super(t); Object.assign(this, o); } };
const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.navigator ??= {};
try { Object.defineProperty(globalThis.navigator, 'getGamepads', { value: () => [pad], configurable: true }); } catch { globalThis.navigator = { getGamepads: () => [pad] }; }

const THREE = await import('three');
const { createHud } = await import('../public/js/hud.js');
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 200); cam.position.set(0, 1.6, 0); cam.lookAt(0, 1.6, -10); cam.updateMatrixWorld();
const f = (id, el, team, x = 0, z = -6) => ({ id, name: id, el, color: '#b3262e', team, alive: true, hp: 100, focus: 100, ult: 0, cds: {}, dashes: 2, charge: 0, status: {}, env: {},
  yaw: 0, b: { x, y: 0, z, onGround: true }, headPos(o) { return o.set(this.b.x, this.b.y + 1.7, this.b.z); } });
const me = f('me', 'water', 0, 0, 0);
const scene = new THREE.Scene();
const ctx = { cam, scene, me: null, fighters: [me, f('p1', 'fire', 1), { id: 'junk' }], match: { state: undefined, teamOf: x => x.team }, net: { isHost: () => true } };
const hud = createHud(ctx);
await new Promise(r => setTimeout(r, 50));        // let the elements.js and nameplates.js imports settle

let picked = null, joined = null;
hud.showLobby({ onPick: (el, c) => { picked = [el, c]; }, onJoin: o => { joined = o; } });
for (const fn of listeners.get('lobby-join:click') || []) fn();
if (!picked) bad('onPick not called on showLobby'); if (!joined || joined.name !== 'Wanderer' || joined.el !== 'fire') bad('onJoin payload wrong: ' + JSON.stringify(joined));
hud.lobbyMsg('The court is full');
if (byId['lobby-msg'].textContent !== 'The court is full') bad('lobbyMsg');
hud.hideLobby();

hud.update(0.016);                                  // no fighter yet
if (!byId.hud._cls.has('off')) bad('hud should be hidden while ctx.me is null');
ctx.me = me;
let started = null;
hud.showHost(true, s => { started = s; });
for (const fn of listeners.get('host-start:click') || []) fn();
if (!started || started.mode !== 'auto') bad('host start payload: ' + JSON.stringify(started));
hud.scoreboard(true);
let vol = null; hud.menu.onVolume = v => { vol = v; };
hud.menu(true); byId['menu-volume'].value = '40'; for (const fn of listeners.get('menu-volume:input') || []) fn();
if (vol !== 0.4) bad('menu volume callback ' + vol);
hud.menu(false);

const phases = ['warmup', 'countdown', 'fight', 'roundEnd', 'matchEnd'], modes = ['duel', 'ffa', 'teams', 'trial', undefined];
const t0 = performance.now();
for (let i = 0; i < 1200; i++) {
  const t = i / 60;
  if (i % 120 === 0) ctx.match.state = i % 240 ? { phase: phases[(i / 120) % 5], mode: modes[(i / 120) % 5], round: 2, t: 30 - t, scores: { 0: 1, 1: 2 }, lives: { me: 2, p1: 0 } } : undefined;
  me.hp = 50 + 50 * Math.cos(t); me.focus = (t * 20) % 100; me.ult = Math.min(100, t * 9); me.charge = (t % 2) / 2; me.dashes = i % 3;
  me.cds.heavy = Math.max(0, 2 - (t % 3)); me.cds.shape = i % 200 === 0 ? 'x' : 1;
  me.status = { burn: t % 4 < 1 ? 1 : 0, wet: i % 4, frozen: t % 5 < 1 ? 0.5 : 0, chill: NaN };
  me.env = i % 300 < 50 ? { blind: true } : null;
  me.alive = !(i % 400 < 60); me.respawnIn = 3 - (i % 400) / 60;
  if (i === 600) me.el = 'nonsense';
  if (i % 30 === 0) { hud.pop(Math.sin(t), 1, -5, String(i % 50), '#ff6a1c'); hud.hurtFrom(t); hud.hitMarker(i % 90 === 0); hud.feed('<b>x</b> ' + i); }
  if (i % 200 === 0) { hud.card('Round 2', 'Fight', 1); hud.toast('hello', 1); }
  hud.update(1 / 60);
}
hud.pop(NaN, 0, 0, '5'); hud.hurtFrom(undefined); hud.update(undefined); hud.update(-1);

// ---- 4. the new parts ----
const kitOf = el => ({ name: el[0].toUpperCase() + el.slice(1), color: '#ff6a1c', primary: { name: 'P', cost: 4, desc: 'p' }, heavy: { name: 'H', cost: 16, cost3: 28, cd: 0.8 },
  t1: { name: 'Fire Tornado', cd: 10, cost: 30, desc: 'A burning vortex.' }, t2: { name: 'Flame Pillars', cd: 8, cost: 26 }, t3: { name: 'Phoenix Dive', cd: 11, cost: 30 },
  fly: { name: 'Jet Flight', desc: 'Fast.', drain: 11 }, grab: { name: 'Burning Hurl', desc: 'Burns.', dmg: 12 } });
hud.useKit({ fire: kitOf('fire'), water: kitOf('water'), earth: kitOf('earth'), wind: kitOf('wind') });
me.el = 'fire'; me.alive = true; me.hp = 100; me.focus = 20; me.status = {}; me.cds = { t1: 4 }; me.env = {}; ctx.match.state = { phase: 'warmup', mode: 'ffa', round: 0, t: 0 };
hud.update(0.016);
const t1 = byId['sl-t1'], t4 = byId['sl-t4'];
if (t1.querySelector('.tn').textContent !== 'Fire Tornado') bad('t1 name: ' + t1.querySelector('.tn').textContent);
if (t1.querySelector('.tc').textContent !== '30') bad('t1 cost: ' + t1.querySelector('.tc').textContent);
if (!t1._cls.has('cool') || !t1._cls.has('low')) bad('t1 should show cooldown and not-enough-focus');
if (t4.querySelector('.tn').textContent !== '–') bad('missing t4 should show a dash: ' + t4.querySelector('.tn').textContent);
if (!/Fire Tornado · 30 focus/.test(t1.title)) bad('t1 title ' + t1.title);
// grab hint: foe 2 m straight ahead (yaw 0 looks along +z) lights it; behind does not; holding says Throw
const foe = ctx.fighters[1]; foe.b.x = 0; foe.b.z = 2; hud.update(0.016);
if (!byId['hint-grab']._cls.has('on')) bad('grab hint should light with a foe 2 m in front');
foe.b.z = -2; hud.update(0.016);
if (byId['hint-grab']._cls.has('on')) bad('grab hint lit for a foe behind');
foe.b.z = 2.9; hud.update(0.016);
if (byId['hint-grab']._cls.has('on')) bad('grab hint lit for a foe 2.9 m away');
me.status = { hold: 0.5 }; hud.update(0.016);
if (byId['hint-grab-t'].textContent !== 'Throw' || !byId['hint-grab']._cls.has('on')) bad('holding should show Throw');
// flight hint
if (byId['hint-fly-t'].textContent !== 'Jet Flight') bad('flight name ' + byId['hint-fly-t'].textContent);
me.status = {}; me.b.onGround = false; hud.update(0.016);
if (!byId['hint-fly']._cls.has('ask') || !/hold Space/.test(byId['hint-fly-sub'].textContent)) bad('airborne should ask to hold Space');
me.status = { fly: 1 }; hud.update(0.016);
if (!byId['hint-fly']._cls.has('on') || byId['hint-fly']._cls.has('ask')) bad('flying should light the flight hint');
me.status = {}; me.b.onGround = true;
// move list
hud.moves(true, 'fire');
if (!byId.moves._cls.has('on') || !hud.moves.isOpen()) bad('move list should open');
if (byId['mv-title'].textContent !== 'Agni · Fire') bad('move list title ' + byId['mv-title'].textContent);
const texts = el => [el.textContent, ...el.children.flatMap(texts)];
const pw = texts(byId['mv-powers']).join(' | '), sh = texts(byId['mv-shared']).join(' | ');
if (byId['mv-powers'].children.length !== 10) bad('move list power rows ' + byId['mv-powers'].children.length);
if (!/Technique 1 · Fire Tornado/.test(pw) || !/A burning vortex/.test(pw) || !/cd 10 s · 30 focus/.test(pw)) bad('move list t1 row: ' + pw.slice(0, 300));
if (!/Grab and throw · Burning Hurl/.test(sh) || !/Flight · Jet Flight/.test(sh) || !/Mantle/.test(sh)) bad('move list shared rows: ' + sh.slice(0, 300));
for (const fn of winKeys) fn({ code: 'KeyM', key: 'm', target: { tagName: 'CANVAS' } });
if (hud.moves.isOpen()) bad('M should close the move list');
for (const fn of winKeys) fn({ code: 'KeyM', key: 'm', target: { tagName: 'INPUT' } });
if (hud.moves.isOpen()) bad('M typed into a text field must not open the list');
// host panel: Fill brings the court up to the room size (4 by default); room sizes, counts and modes that do not fit are greyed out
ctx.fighters.push(f('p2', 'earth', 2, 5, 5));              // humans: me, p1, p2 (junk has no bot flag and counts too)
ctx.fighters.splice(2, 1);                                  // drop the junk record: 3 humans
started = null;
hud.showHost(true, s => { started = s; });
for (const fn of listeners.get('host-start:click') || []) fn();
if (!started || started.bots !== 'fill4') bad('fill with 3 humans in a room of 4 starts "fill4" (one AI): ' + JSON.stringify(started));
const bb = byId['host-bots'].querySelectorAll('[data-v]');
if (!bb[2].disabled || bb[1].disabled) bad('with 1 free seat, 2 AI must be disabled and 1 AI allowed');
const sb0 = byId['host-size'].querySelectorAll('[data-v]');
if (!sb0[0].disabled || sb0[1].disabled || sb0[2].disabled) bad('with 3 humans room size 2 must be disabled, 3 and 4 allowed');
if (!/3 humans · AI takes 1 seat · 4 fighters/.test(byId['host-seats'].textContent)) bad('seats note: ' + byId['host-seats'].textContent);
for (const fn of listeners.get('host-bots:click') || []) fn({ target: { closest: () => bb[2] } });   // disabled: ignored
for (const fn of listeners.get('host-bots:click') || []) fn({ target: { closest: () => bb[0] } });   // None
for (const fn of listeners.get('host-start:click') || []) fn();
if (started.bots !== 0) bad('None should start 0 AI: ' + JSON.stringify(started));
ctx.fighters.push(f('bot0', 'wind', 3, 3, 3)); ctx.fighters[3].bot = true;                           // a bot is not a human
for (const fn of listeners.get('host-bots:click') || []) fn({ target: { closest: () => bb[6] } });
for (const fn of listeners.get('host-start:click') || []) fn();
if (started.bots !== 'fill4') bad('bots must not count as humans: ' + JSON.stringify(started));
hud.showHost(false);
// roster grouping in teams mode
ctx.match.state = { phase: 'fight', mode: 'teams', round: 1, t: 60, scores: {}, lives: {} };
ctx.fighters.forEach((q, i) => { q.team = i % 2; });
for (let i = 0; i < 12; i++) hud.update(0.016);             // > 0.1 s: the 10 Hz pass runs
const heads = byId.flist.children.filter(c => c._cls.has('fhead'));
if (heads.length !== 2 || heads.some(h => h._cls.has('hide'))) bad('teams mode should show the Sun and Moon headings');
const visRows = byId.flist.children.filter(c => c._cls.has('frow') && !c._cls.has('hide'));
if (visRows.length !== 4 || !visRows.every(r => r._cls.has('teamed'))) bad('roster rows in teams mode: ' + visRows.length);
// nameplates
const np = hud.plates();
if (!np) bad('nameplates were not created');
else {
  const grp = scene.getObjectByName('nameplates');
  hud.update(0.016);
  if (!grp || grp.children.length !== 3) bad('plates: want 3 (everyone but me), got ' + (grp && grp.children.length));
  if (grp && !grp.visible) bad('plates hidden in play');
  ctx.fighters[1].status = { burn: 2, fly: 1 }; ctx.fighters[1].hp = 40; hud.update(0.016);
  hud.showLobby({}); hud.update(0.016);
  if (grp.visible) bad('plates must hide while the lobby is open');
  hud.hideLobby();
  ctx.fighters.pop(); hud.update(0.016);
  if (grp.children.length !== 2) bad('a fighter that left keeps its plate');
  console.log('nameplates: ' + grp.children.length + ' plates, visible ' + grp.visible);
}
// ---- 5. round 3 ----
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tap = i => { pad.buttons[i].pressed = true; hud.update(1 / 30); pad.buttons[i].pressed = false; hud.update(1 / 30); };
const has = (id, c) => byId[id]._cls.has(c);
const cardEl = el => byId['card-' + el];
// six cards: only four kits exist at this point, so storm and shade are "coming" and cannot be chosen
if (!cardEl('storm')._cls.has('coming')) bad('storm card should be "coming" while its kit is missing');
if (cardEl('shade').querySelector('.tg').textContent !== 'Coming soon') bad('coming card text: ' + cardEl('shade').querySelector('.tg').textContent);
if (cardEl('fire')._cls.has('coming') || cardEl('fire').querySelector('.nm').textContent !== 'Agni') bad('fire card: ' + cardEl('fire').querySelector('.nm').textContent);
if (cardEl('wind').querySelector('.nm').textContent !== 'Vayu' || cardEl('earth').querySelector('.nm').textContent !== 'Bhumi Devi') bad('deva names on the cards');
let picks = 0; hud.showLobby({ onPick: () => { picks++; } }); const p0 = picks;
for (const fn of listeners.get('card-storm:click') || []) fn({});
if (picks !== p0 || !/Agni|Varuna|Bhumi|Vayu/.test(byId['lobby-chosen'].textContent)) bad('a coming deva was chosen: ' + byId['lobby-chosen'].textContent);
for (const fn of listeners.get('card-wind:click') || []) fn({});
if (!/^Vayu/.test(byId['lobby-chosen'].textContent) || picks === p0) bad('choosing wind: ' + byId['lobby-chosen'].textContent);
if (!/Vayu/.test(byId['lobby-prev-t'].textContent)) bad('powers heading: ' + byId['lobby-prev-t'].textContent);
// six kits arrive (a stand-in for elements.js with storm and shade): nothing is "coming" any more, chosen text is data driven
hud.useKit({ fire: kitOf('fire'), water: kitOf('water'), earth: kitOf('earth'), wind: kitOf('wind'), storm: { ...kitOf('storm'), color: '#ffd84a' }, shade: { ...kitOf('shade'), color: '#7a3cff' }, seventh: { ...kitOf('seventh'), color: '#123456', deva: 'Soma', tag: 'the moon', epithet: 'lord of the plants' } });
if (cardEl('storm')._cls.has('coming') || cardEl('shade')._cls.has('coming')) bad('storm / shade should be available once their kits exist');
for (const fn of listeners.get('card-shade:click') || []) fn({});
if (byId['lobby-chosen'].textContent !== 'Yama' || byId['lobby-epi'].textContent !== 'Dharmaraja, lord of justice') bad('Yama text: ' + byId['lobby-chosen'].textContent + ' / ' + byId['lobby-epi'].textContent);      // front rebuild: name and epithet on two lines
for (const fn of listeners.get('card-storm:click') || []) fn({});
if (!/^Indra/.test(byId['lobby-chosen'].textContent)) bad('Indra text: ' + byId['lobby-chosen'].textContent);
hud.hideLobby();
// status pills for the new statuses and a seventh element with no HUD code
me.el = 'seventh'; me.alive = true; me.hp = 100; me.status = { mark: 3.2, root: 1, mantle: 5, mirror: 2.5, armor: 4 }; me.cds = {}; ctx.match.state = { phase: 'fight', mode: 'duel', round: 1, t: 50, scores: {}, lives: {} };
hud.update(0.016);
for (const k of ['mark', 'root', 'mantle', 'mirror', 'armor']) if (!has('st-' + k, 'on')) bad('status pill ' + k + ' should show');
if (byId['st-mark'].querySelector('.v').textContent !== '3.2') bad('mark value ' + byId['st-mark'].querySelector('.v').textContent);
if (has('st-burn', 'on')) bad('burn pill lit without burn');
if (byId['el-badge'].textContent !== 'SOMA') bad('badge for a seventh deva: ' + byId['el-badge'].textContent);
if (!/#123456/.test(byId.ui?.style?.['--el'] ?? '#123456') && byId.ui) bad('--el for a seventh deva');
me.el = 'water'; me.status = {}; ctx.match.state.phase = 'warmup';
// realms: the picker, the names, choosing
let chose = null; ctx.setArena = id => { chose = id; }; ctx.arenaId = 'mandir';
await sleep(450);                                                    // the arenas.js import and the 400 ms sync tick
const aBtns = byId['host-arenas'].children;
if (aBtns.length !== 5) bad('arena picker has ' + aBtns.length + ' cards, want 5');
if (byId['lobby-arena'].textContent !== 'Mountain Mandir') bad('lobby realm name: ' + byId['lobby-arena'].textContent);
if (!aBtns[0]._cls.has('sel') || aBtns[1]._cls.has('sel')) bad('current realm should be highlighted');
if (!/Realm: Mountain Mandir/.test(byId['menu-arena'].textContent)) bad('menu realm: ' + byId['menu-arena'].textContent);
if (aBtns.some(b => b.disabled)) bad('host should be able to pick a realm');
if (byId['menu-host']._cls.has('hide')) bad('host menu should offer Match settings');
for (const fn of listeners.get('lobby-moves:click') || []) fn({}); if (!hud.moves.isOpen()) bad('All moves button should open the move list'); hud.moves(false);
ctx.match.state.phase = 'fight'; await sleep(450);
if (!byId['menu-host']._cls.has('hide')) bad('Match settings must hide once the match runs');
ctx.match.state.phase = 'warmup';
for (let i = 0; i < 12; i++) hud.update(0.016);
hud.scoreboard(true); hud.update(0.016); for (let i = 0; i < 8; i++) hud.update(0.016);
if (!/^Mountain Mandir/.test(byId['sb-sub'].textContent)) bad('scoreboard should name the realm: ' + byId['sb-sub'].textContent); hud.scoreboard(false);
aBtns[1].click();
if (chose !== 'swarga' || !has('arena-load', 'on') || byId['al-name'].textContent !== 'Loading Swarga Lok…') bad('choosing a realm: ' + chose + ' / ' + byId['al-name'].textContent);
chose = null; aBtns[0].click(); if (chose !== null) bad('choosing the current realm should do nothing');
byId['arena-load']._cls.delete('on'); byId['arena-load']._f = {};
ctx.net.isHost = () => false; await sleep(450);
if (!aBtns.every(b => b.disabled)) bad('a non-host must not be able to pick a realm');
if (!/the host chooses/.test(byId['menu-arena'].textContent)) bad('non-host menu note: ' + byId['menu-arena'].textContent);
if (!byId['menu-host']._cls.has('hide')) bad('non-host must not see Match settings');
aBtns[1].click(); if (chose !== null) bad('non-host click chose a realm');
ctx.net.isHost = () => true; await sleep(450);

// gamepad navigation. Options is the game's; here: the menu, then the move list from it, then back; then the host panel
hud.gamepad = true; sentKeys.length = 0;
byId['menu-volume'].type = 'range'; byId['menu-volume'].value = '80'; byId['menu-volume'].min = '0'; byId['menu-volume'].max = '100';
let vol2 = null; hud.menu.onVolume = v => { vol2 = v; };
hud.menu(true); hud.update(0.016);
if (!has('menu-resume', 'pf')) bad('opening the menu with a pad should put the cursor on Resume');
tap(13); if (!has('menu-volume', 'pf')) bad('down should move to Volume');
tap(15); if (String(byId['menu-volume'].value) !== '85' || vol2 !== 0.85) bad('right should raise the volume: ' + byId['menu-volume'].value + ' ' + vol2);
for (let i = 0; i < 5; i++) tap(13);          // volume, then graphics, frame rate, brightness, effects (front rebuild: the menu's settings grew)
if (!has('menu-moves', 'pf')) bad('cursor should be on Move list');
tap(0); if (!hud.moves.isOpen()) bad('Cross on Move list should open it');
tap(15); if (byId['mv-title'].textContent !== 'Bhumi Devi · Earth') bad('right in the tabs should show the next deva: ' + byId['mv-title'].textContent);
tap(13); if (!has('mv-close', 'pf')) bad('down from the tabs should reach Close');
tap(1); if (hud.moves.isOpen() || !hud.menu.isOpen()) bad('Circle should close the move list and keep the menu');
hud.update(0.016); if (!has('menu-moves', 'pf')) bad('the cursor should come back to Move list');
tap(1); if (hud.menu.isOpen()) bad('Circle should close the menu');
hud.menu(true); hud.update(0.016); for (let i = 0; i < 7; i++) tap(13);          // from resume: volume, graphics, frame rate, brightness, effects, moves, match settings
if (!has('menu-host', 'pf')) bad('cursor should reach Match settings: ' + Object.keys(byId).filter(k => byId[k]._cls.has('pf')) + ' hide=' + has('menu-host', 'hide'));
tap(0); if (hud.menu.isOpen() || !sentKeys.includes('KeyH:keydown')) bad('Match settings should close the menu and press H: ' + sentKeys.join());
// round 6: the controller test, reached with the pad itself (menu: ... Move list, Match settings, Controller test)
{
  hud.menu(true); hud.update(0.016); for (let i = 0; i < 8; i++) tap(13);
  if (!has('menu-padtest', 'pf')) bad('the d-pad should reach Controller test: ' + Object.keys(byId).filter(k => byId[k]._cls.has('pf')));
  tap(0); if (!hud.padTest.isOpen()) bad('Cross on Controller test should open it');
  const box = byId['pt-btns'].children, lit = () => box.map((e, i) => (e._cls.has('on') ? i : -1)).filter(i => i >= 0);
  if (box.length !== 18) bad('18 button boxes: ' + box.length);
  pad.buttons[3].pressed = true; hud.update(0.016); if (lit().join() !== '3') bad('Triangle lights box 3: ' + lit());
  if (!/Heavy weapon/.test(box[3].children[1].textContent)) bad('Triangle says Heavy weapon blow: ' + box[3].children[1].textContent);
  if (!/Shot/.test(box[7].children[1].textContent) || !/Aim/.test(box[6].children[1].textContent) || !/Light weapon/.test(box[2].children[1].textContent) || !/Ultimate/.test(box[4].children[1].textContent)) bad('R2 Shot, L2 Aim, Square light blow, L1 (+R1 Ultimate)');
  pad.buttons[3].pressed = false; pad.buttons[10].pressed = pad.buttons[11].pressed = true; hud.update(0.016); if (lit().join() !== '10,11' || !/Wrath/.test(box[10].children[1].textContent)) bad('L3+R3: ' + lit());
  pad.buttons[10].pressed = pad.buttons[11].pressed = false; pad.axes[0] = .5; hud.update(0.016); if (byId['pt-axes'].children[0].children[2].textContent !== '0.50') bad('axis 0 shows 0.50');
  pad.axes[0] = 0; tap(1); if (!hud.padTest.isOpen()) bad('Circle is tested, it must not close the controller test');
  const real = navigator.getGamepads; Object.defineProperty(navigator, 'getGamepads', { value: () => [null, null], configurable: true }); hud.update(0.016);
  if (!/No controller found: press any button/.test(byId['pt-status'].textContent)) bad('no pad: ' + byId['pt-status'].textContent);
  Object.defineProperty(navigator, 'getGamepads', { value: real, configurable: true });
  hud.menu(false); if (hud.padTest.isOpen()) bad('closing the menu (Options) closes the controller test');
  hud.update(0.016);
}
let hostStart = null, sawFin = false; hud.showHost(true, st => { hostStart = st; }); hud.update(0.016);
if (!aBtns[0]._cls.has('pf')) bad('opening the host panel with a pad should put the cursor on the current realm');
tap(15); tap(0); if (chose !== 'swarga') bad('Cross on a realm card should choose it: ' + chose);
tap(13); if (!byId['host-mode'].querySelectorAll('[data-v]').some(b => b._cls.has('pf'))) bad('down from the realms should walk the mode list');
for (let i = 0; i < 14 && !has('host-start', 'pf'); i++) { if (has('host-fin', 'pf')) sawFin = true; tap(13); }   // modes that fit, bots, skill, finishers, start
if (!has('host-start', 'pf')) bad('the d-pad should reach Start match');
if (!sawFin) bad('the d-pad should pass the Finishers switch');
tap(0); if (!hostStart || hostStart.skill !== 1) bad('Cross on Start should start (default AI level Normal): ' + JSON.stringify(hostStart));
sentKeys.length = 0; tap(1); if (!sentKeys.includes('KeyH:keydown')) bad('Circle in the host panel should press H to close it');
hud.showHost(false); hud.update(0.016);

// ---- 6. round 4: six seats, wrath, combo counter, finisher prompt, emote wheel, move list, cinematics, the lobby realm pick ----
{
  const G = await import('../public/js/elements.js');                // numbers come from the game data, never copied here
  const FIN = Number.isFinite(G.FIN_HP) ? G.FIN_HP : 20;
  hud.gamepad = false; hud.update(0.016);
  const r4kit = el => ({ ...kitOf(el), rage: { name: 'Awakening', dur: 0.9, time: 12 }, combo: { sig: { name: 'Sig of ' + el, desc: 'd', dmg: 16 } },
    finisher: { name: 'Fin of ' + el, desc: 'f', dur: 3 }, emotes: [{ name: 'Pranam' }, { name: 'Dhyana' }, { name: 'Shankha' }, { name: 'Sign of ' + el }] });
  hud.useKit(Object.fromEntries(['fire', 'water', 'earth', 'wind', 'storm', 'shade'].map(el => [el, r4kit(el)])));
  // six seats: one human, every AI choice; Teams 3 v 3 fills the court; the Finishers switch
  ctx.fighters = [me]; me.bot = false; me.num = 0;
  const go = v => { for (const fn of listeners.get('host-bots:click') || []) fn({ target: { closest: () => bb[v] } }); };
  const mb = byId['host-mode'].querySelectorAll('[data-v]');
  let st6 = null; hud.showHost(true, s => { st6 = s; });
  const start = () => { st6 = null; for (const fn of listeners.get('host-start:click') || []) fn(); return st6 || {}; };
  for (const fn of listeners.get('host-mode:click') || []) fn({ target: { closest: () => mb[0] } });
  const sz = byId['host-size'].querySelectorAll('[data-v]'), size = i => { for (const fn of listeners.get('host-size:click') || []) fn({ target: { closest: () => sz[i] } }); };
  size(4); go(5); if (bb[5].disabled || start().bots !== 5) bad('one human in a room of 6 can seat 5 AI: ' + JSON.stringify(st6));
  size(2); go(6); if (start().bots !== 'fill4') bad('Fill in a room of 4 starts fill4: ' + JSON.stringify(st6));
  size(4); go(6); if (start().bots !== 'fill6') bad('Fill in a room of 6 starts fill6: ' + JSON.stringify(st6));
  size(0); go(6); if (start().bots !== 'fill2') bad('Fill in a room of 2 starts fill2: ' + JSON.stringify(st6));
  size(4); go(4); if (!mb[2].disabled || !mb[4].disabled || mb[1].disabled || mb[3].disabled) bad('5 fighters: Teams and Team Deathmatch must be off, Last Standing and Deathmatch on');
  go(6);      // Fill: the court is six
  for (const fn of listeners.get('host-mode:click') || []) fn({ target: { closest: () => mb[2] } });
  const s3 = start(); if (s3.mode !== 'teams' || s3.bots !== 'fill6') bad('Teams 3 v 3 should start teams and fill to 6: ' + JSON.stringify(s3));
  if (s3.finishers !== true) bad('finishers default on: ' + JSON.stringify(s3));
  // round 7: game types, lives, kills, time and the two health rules travel with the start
  if (s3.lives !== null || s3.kills !== null || s3.minutes !== 5 || s3.regen !== true || s3.pickups !== true) bad('rule defaults in the host settings: ' + JSON.stringify(s3));
  for (const fn of listeners.get('host-mode:click') || []) fn({ target: { closest: () => mb[4] } });
  for (const fn of listeners.get('host-kills:click') || []) fn({ target: { closest: () => byId['host-kills'].querySelectorAll('[data-v]')[3] } });
  for (const fn of listeners.get('host-min:click') || []) fn({ target: { closest: () => byId['host-min'].querySelectorAll('[data-v]')[1] } });
  byId['host-regen'].checked = false; for (const fn of listeners.get('host-regen:change') || []) fn({});
  const s4 = start(); if (s4.mode !== 'tdm' || s4.kills !== 15 || s4.minutes !== 3 || s4.regen !== false || s4.pickups !== true) bad('Team Deathmatch with 15 kills, 3 minutes and no regeneration: ' + JSON.stringify(s4));
  byId['host-regen'].checked = true; for (const fn of listeners.get('host-regen:change') || []) fn({});
  for (const fn of listeners.get('host-mode:click') || []) fn({ target: { closest: () => mb[1] } });
  for (const fn of listeners.get('host-lives:click') || []) fn({ target: { closest: () => byId['host-lives'].querySelectorAll('[data-v]')[5] } });
  const s5 = start(); if (s5.mode !== 'ffa' || s5.lives !== 5) bad('Last Standing with 5 lives: ' + JSON.stringify(s5));
  byId['host-fin'].checked = false; if (start().finishers !== false) bad('the Finishers switch off: ' + JSON.stringify(st6)); byId['host-fin'].checked = true;
  if (!/Auto|6 fighters/.test(byId['host-seats'].textContent)) bad('seats note: ' + byId['host-seats'].textContent);
  hud.showHost(false);
  // six rows, six score groups, the 3 v 3 label
  for (let i = 1; i < 6; i++) ctx.fighters.push({ ...f('f' + i, ['fire', 'water', 'earth', 'wind', 'storm', 'shade'][i], i, i * 2, -8), bot: i > 2, num: i > 2 ? 3 + i : i });
  ctx.match.state = { phase: 'fight', mode: 'ffa', round: 1, t: 60, scores: { 0: 1 }, lives: { me: 2 } };
  for (let i = 0; i < 8; i++) hud.update(0.016);
  const vis = c => !c._cls.has('hide');
  if (byId.flist.children.filter(c => c._cls.has('frow') && vis(c)).length !== 6) bad('six fighter rows');
  const sgs = [...byId['m-scores-l'].children, ...byId['m-scores-r'].children].filter(vis);
  if (sgs.length !== 6) bad('free-for-all of six should show six score groups: ' + sgs.length);
  ctx.fighters.forEach((q, i) => { q.team = i % 2; }); ctx.match.state.mode = 'teams'; for (let i = 0; i < 8; i++) hud.update(0.016);
  if (byId['m-mode'].textContent !== 'Teams · 3 v 3') bad('teams of six label: ' + byId['m-mode'].textContent);
  ctx.fighters.forEach((q, i) => { q.team = i; }); ctx.match.state.mode = 'duel';
  // wrath
  me.el = 'fire'; me.alive = true; me.hp = 100; me.status = {}; delete me.rage; hud.update(0.016);
  if (has('wr-row', 'hide')) bad('the wrath bar is shown (empty) even before any wrath is gained');
  me.rage = 40; hud.update(0.016);
  if (has('wr-row', 'hide') || byId['wr-fill'].style.transform !== 'scaleX(0.4)' || String(byId['wr-num'].textContent) !== '40') bad('wrath 40: ' + byId['wr-fill'].style.transform + ' ' + byId['wr-num'].textContent);
  if (has('wr-key', 'on')) bad('the wrath key shows before 100');
  me.rage = 100; hud.update(0.016);
  if (!has('wr-bar', 'full') || !has('wr-key', 'on') || has('wrath-glow', 'on')) bad('wrath at 100 should pulse and show the key');
  me.rage = 0; me.status = { rage: 6 }; hud.update(0.016);
  if (!has('wr-bar', 'raging') || !has('wrath-glow', 'on') || byId['wr-fill'].style.transform !== 'scaleX(0.5)' || byId['wr-num'].textContent !== '6s') bad('raging: ' + byId['wr-fill'].style.transform + ' ' + byId['wr-num'].textContent);
  me.status = {}; hud.update(0.016); if (has('wrath-glow', 'on')) bad('the glow stays after wrath');
  // combo counter: my hits only, the total from MELEE, the ender's name, gone 2 s after the last hit
  const evs = []; ctx.spells = { events: evs };
  const hit = (k, what = 'hit', who = 0) => { evs.length = 0; evs.push({ type: 'hit', kind: 'melee', pow: k + 1, id: who * 1e6 + 7, what }); hud.update(0.05); evs.length = 0; };
  hit(0); if (has('combo', 'on') && !has('combo', 'solo')) bad('one hit is not a combo');
  hit(1); hit(2, 'pass'); hit(2, 'hit', 1);
  if (!has('combo', 'on') || byId['cb-n'].textContent !== '2') bad('two hits: ' + byId['cb-n'].textContent);
  const tot = G.MELEE[0].dmg + G.MELEE[1].dmg;
  if (byId['cb-dmg'].textContent !== tot + ' damage') bad('combo total ' + byId['cb-dmg'].textContent + ' want ' + tot);
  hit(9); if (byId['cb-n'].textContent !== '3' || byId['cb-name'].textContent !== 'Sig of fire' || !has('cb-name', 'on')) bad('signature ender: ' + byId['cb-name'].textContent);
  for (let i = 0; i < 45; i++) hud.update(0.05);
  if (has('combo', 'on')) bad('the counter should fade 2 s after the last hit');
  hit(0); if (byId['cb-n'].textContent !== '3' && has('combo', 'on') && !has('combo', 'solo')) bad('a new string starts again');
  for (let i = 0; i < 45; i++) hud.update(0.05);      // spells' cn counts the hit itself: cn 1 then cn 2 reads 2 hits, not 3
  { const h2 = (cn) => { evs.length = 0; evs.push({ type: 'hit', kind: 'melee', pow: 11, id: 7, what: 'hit', cn }); hud.update(0.05); evs.length = 0; };
    h2(1); h2(2); if (byId['cb-n'].textContent !== '2') bad('cn 1, cn 2 should read 2 hits: ' + byId['cb-n'].textContent); }
  // finisher prompt: a foe at FIN_HP 4 m in front; not when farther than 6 m, healthier, an ally, or finishers off
  const fm = byId.fins.children, foe6 = ctx.fighters[1];
  ctx.match.state = { phase: 'fight', mode: 'duel', round: 1, t: 60, scores: {}, lives: {}, settings: { finishers: true } };
  me.b.x = 0; me.b.z = 0; foe6.b.x = 0; foe6.b.z = -4; foe6.hp = FIN; foe6.alive = true; foe6.status = {};
  for (const q of ctx.fighters) if (q !== me && q !== foe6) q.hp = 100;
  hud.update(0.016);
  if (!fm[0]._cls.has('on') || fm[1]._cls.has('on')) bad('one finisher prompt over the low foe');
  foe6.b.z = -2.5; hud.update(0.016); if (!fm[0]._cls.has('near')) bad('the prompt brightens within grab reach');
  foe6.b.z = -7; hud.update(0.016); if (fm[0]._cls.has('on')) bad('no prompt beyond 6 m');
  foe6.b.z = -4; foe6.hp = FIN + 1; hud.update(0.016); if (fm[0]._cls.has('on')) bad('no prompt above FIN_HP');
  foe6.hp = FIN; foe6.status = { inv: 1 }; hud.update(0.016); if (fm[0]._cls.has('on')) bad('no prompt on an invulnerable foe');
  foe6.status = {}; ctx.match.state.settings.finishers = false; hud.update(0.016); if (fm[0]._cls.has('on')) bad('no prompt with finishers off');
  ctx.match.state.settings.finishers = true; ctx.match.state.mode = 'teams'; foe6.team = me.team; hud.update(0.016); if (fm[0]._cls.has('on')) bad('no prompt over an ally');
  foe6.team = 1; me.team = 0; ctx.match.state.mode = 'duel';
  // emote wheel: a tap does not open it; held, it names the deva's four and shows the controller's pick
  me.input = { emote: true }; hud.update(0.1); if (has('ewheel', 'on')) bad('a tap of T must not open the wheel');
  me.input.emoteN = 3; hud.update(0.15);
  const ew = byId.ewheel.children;
  if (!has('ewheel', 'on') || !ew[3]._cls.has('sel') || ew[0]._cls.has('sel')) bad('the wheel should open and show choice 4');
  if (!texts(byId.ewheel).includes('Sign of fire') || byId['ew-hint'].textContent !== 'Sign of fire') bad('wheel names: ' + texts(byId.ewheel).join('|'));
  me.input = { emote: false }; hud.update(0.016); if (has('ewheel', 'on')) bad('the wheel closes when T is let go');
  // move list: combo rows from COMBOS (or the stand-in table), the signature by name, wrath, finisher and emotes
  hud.moves(true, 'storm');
  const cb = texts(byId['mv-combos']).join(' | '), wr = texts(byId['mv-wrath']).join(' | ');
  const nC = (Array.isArray(G.COMBOS) && G.COMBOS.length) || 8;
  if (byId['mv-combos'].children.filter(vis).length !== nC) bad('combo rows ' + byId['mv-combos'].children.length + ' want ' + nC);
  if (!/Signature · Sig of storm/.test(cb) || !/Breaker|Launcher/.test(cb)) bad('combo rows: ' + cb.slice(0, 300));
  if (!/Awakening/.test(wr) || !/Finisher · Fin of storm/.test(wr) || !/Sign of storm/.test(wr) || !new RegExp(FIN + ' health').test(wr)) bad('wrath rows: ' + wr.slice(0, 400));
  hud.moves(false);
  // the move list's numbers, computed here from the real data (MELEE, MELEE_EL, COMBOS, EL): every blow of every string, the
  // deva's own signature, the Flurry, wrath, finisher. hud.useKit hands the HUD the real module in place of the stubs above.
  {
    hud.useKit(G.EL, G);
    const n1 = v => String(Math.round(v * 10) / 10);
    const bd = (k, el) => (k === 9 ? G.EL[el].combo.sig.dmg : Math.round(G.MELEE[k].dmg * G.MELEE_EL[el].dmg));
    for (const el of ['fire', 'water', 'earth', 'wind', 'storm', 'shade']) {
      hud.moves(true, el);
      const rows = byId['mv-combos'].children.filter(vis), E = G.EL[el];
      if (rows.length !== G.COMBOS.length) bad(el + ': combo rows ' + rows.length + ' want ' + G.COMBOS.length);
      G.COMBOS.forEach((c, i) => {
        const t = texts(rows[i]).join(' | '), R = rows[i].children[rows[i].children.length - 1].textContent;
        let want;
        if (c.mash) { const mx = G.MELEE[c.k].max; want = bd(c.k, el) + ' per press, up to ' + mx; if (!t.includes(mx + '.') || !new RegExp('Rising Finisher \\(' + bd(3, el) + '\\)').test(t)) bad(el + ' Flurry text: ' + t); }
        else {
          const ks = c.dash ? [c.k] : [...c.seq].map((ch, j, a) => (j === a.length - 1 ? c.k : ch === 'H' ? 10 : c.ctx === 'air' ? 13 : j)), ds = ks.map(k => bd(k, el));
          const sh = G.MELEE[c.k].shock ? ' + ' + G.MELEE[c.k].shock.dmg + ' on landing' : '';
          want = (ds.length > 1 ? ds.map(n1).join(' + ') + ' = ' + n1(ds.reduce((a, b) => a + b, 0)) : n1(ds[0])) + ' dmg' + sh;
        }
        if (R !== want) bad(el + ' ' + c.name + ' damage cell "' + R + '" want "' + want + '"');
      });
      const sh2 = texts(byId['mv-shared']).join(' | '), ch = [0, 1, 2, 3].map(k => bd(k, el)).join(' \u00b7 ') + ' dmg';
      if (!sh2.includes(ch) || !sh2.includes(bd(4, el) + ' dmg') || !sh2.includes(bd(5, el) + ' dmg') || !sh2.includes(bd(10, el) + ' dmg')) bad(el + ' shared rows should carry this deva\'s numbers (' + ch + '): ' + sh2.slice(0, 500));
      const cb = texts(byId['mv-combos']).join(' | '), wr = texts(byId['mv-wrath']).join(' | ');
      if (!cb.includes('Signature · ' + E.combo.sig.name)) bad(el + ' signature name');
      if (!/Double Smash/.test(cb) || !new RegExp(bd(10, el) + ' \\+ ' + bd(11, el) + ' = ').test(cb)) bad(el + ' Double Smash should show both blows: ' + cb.slice(0, 600));
      const wrs = byId['mv-wrath'].children.filter(vis), awake = wrs[0].children[wrs[0].children.length - 1].textContent, strike = wrs[1].children[wrs[1].children.length - 1].textContent;
      if (awake !== 'x' + n1(E.rage.dealt) + ' dealt, x' + n1(E.rage.taken) + ' taken') bad(el + ' rage multipliers: ' + awake);
      const sd = Number.isFinite(E.wrath.dmg) ? n1(E.wrath.dmg) + ' dmg each' : n1(E.wrath.dps) + ' dmg/s';
      if (strike !== sd) bad(el + ' wrath strike damage "' + strike + '" want "' + sd + '"');
      if (!wr.includes('Every ' + n1(E.wrath.every) + ' s') || !wr.includes(E.wrath.n + ' nearest') || !wr.includes('within ' + n1(E.wrath.reach) + ' m')) bad(el + ' wrath interval/targets: ' + wr.slice(0, 500));
      if (!wr.includes('Finisher · ' + E.finisher.name) || !wr.includes('at ' + G.FIN_HP + ' health or less') || !wr.includes(n1(E.rage.time) + ' s')) bad(el + ' finisher row / wrath time: ' + wr.slice(0, 700));
      if (!/Hold T for the wheel/.test(wr) || !wr.includes(E.emotes[3].name)) bad(el + ' emote row');
    }
    hud.moves(false);
    console.log('move list: every string, signature, Flurry, wrath, finisher numbers match the data for six devas');
  }
  // cinematics: letterbox on and off; a clip that cannot play resolves at once (false) and never blocks
  hud.cine(true); if (!has('ui', 'cine') || !has('cine', 'on')) bad('hud.cine(true) letterbox');
  hud.cine(false); if (has('ui', 'cine')) bad('hud.cine(false)');
  const r1 = await hud.cutscene('/assets/cine/none.mp4'); if (r1 !== false) bad('a clip with no player should resolve false');
  const v = byId['cs-video']; v.play = () => Promise.reject(new Error('no file')); v.pause = () => {}; v.load = () => {}; v.removeAttribute = () => {};
  const r2 = await Promise.race([hud.cutscene('/assets/cine/none.mp4'), sleep(800).then(() => 'stuck')]);
  if (r2 !== false || has('cutscene', 'on')) bad('a clip that fails should resolve false and hide: ' + r2);
  v.play = () => { setTimeout(() => v.onended && v.onended(), 30); return Promise.resolve(); };
  if ((await hud.cutscene('/x.mp4')) !== true) bad('a clip played to the end resolves true');
  // the lobby realm pick: five cards; the pick moves the room once we are in the court as host, never for a guest
  await sleep(450);
  const lr = byId['lobby-realms'].children;
  if (lr.length !== 5) bad('lobby realm cards: ' + lr.length);
  ctx.arenaId = 'mandir'; chose = null; ctx.net.isHost = () => false;
  hud.showLobby({}); lr[2].click(); await sleep(450);
  if (!lr[2]._cls.has('sel') || !lr[0]._cls.has('here') || !/Naraka opens when you enter/.test(byId['lobby-realm-note'].textContent)) bad('lobby pick: ' + byId['lobby-realm-note'].textContent);
  hud.hideLobby(); ctx.net.isHost = () => true; hud.update(0.016);
  if (chose !== 'naraka') bad('the host who picked in the lobby should move the room: ' + chose);
  chose = null; byId['arena-load']._cls.delete('on'); byId['arena-load']._f = {};
  hud.showLobby({}); lr[3].click(); hud.hideLobby(); ctx.net.isHost = () => false;
  for (let i = 0; i < 40; i++) hud.update(0.05);
  if (chose !== null || !/The host chooses the realm/.test(byId.toast.textContent)) bad('a guest pick must only explain: ' + chose + ' ' + byId.toast.textContent);
  // warm-up line: everyone sees the realm; the host gets the key (or the pad's way)
  ctx.net.isHost = () => true; ctx.match.state = { phase: 'warmup', mode: 'ffa', round: 0, t: 0 }; for (let i = 0; i < 8; i++) hud.update(0.016);
  if (has('m-wait', 'hide') || !/Mountain Mandir · H: match settings/.test(byId['m-wait'].textContent)) bad('host warm-up line: ' + byId['m-wait'].textContent);
  hud.gamepad = true; for (let i = 0; i < 8; i++) hud.update(0.016);
  if (!/Options, then Match settings/.test(byId['m-wait'].textContent)) bad('pad warm-up line: ' + byId['m-wait'].textContent);
  if (has('m-practice', 'hide') || !/Practice: ultimate and wrath refill until the match starts/.test(byId['m-practice'].textContent || html)) bad('warm-up: the practice tag shows');
  hud.gamepad = false; ctx.net.isHost = () => false; for (let i = 0; i < 8; i++) hud.update(0.016);
  if (!/waiting for the host/.test(byId['m-wait'].textContent)) bad('guest warm-up line: ' + byId['m-wait'].textContent);
  ctx.net.isHost = () => true; delete ctx.spells;
  console.log('round 4: six seats, Teams 3 v 3, Finishers switch, wrath bar, combo counter, finisher prompt, emote wheel, move list, cine, cutscene, lobby realm pick, warm-up line checked');
}

// the rejoin: a young key skips the lobby and shows the loading screen; a stale key shows the lobby
{
  const was = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: () => JSON.stringify({ name: 'Kiran', el: 'water', color: '#2e3f8f', emblem: null, t: Date.now() - 2000 }) };
  const h2 = createHud({ ...ctx, arenaId: 'naraka' });
  byId['lobby']._cls.add('off'); byId['arena-load']._f = {};
  h2.showLobby({});
  if (!has('lobby', 'off') || !has('arena-load', 'on')) bad('a rejoin must keep the lobby hidden and show the loading screen');
  await sleep(450);
  if (byId['al-name'].textContent !== 'Loading Naraka…') bad('loading screen name: ' + byId['al-name'].textContent);
  h2.hideLobby(); if (has('arena-load', 'on')) bad('hideLobby should end the loading screen');
  byId['arena-load']._f = {}; byId['lobby']._cls.add('off'); byId['lobby']._f = {};
  h2.showLobby({}); h2.lobbyMsg('The court is full');
  globalThis.sessionStorage = { getItem: () => JSON.stringify({ t: Date.now() - 20000 }) };
  const h3 = createHud(ctx); byId['lobby']._cls.add('off'); byId['lobby']._f = {}; h3.showLobby({});
  if (has('lobby', 'off')) bad('a stale rejoin key must show the lobby');
  globalThis.sessionStorage = was;
}
// front rebuild: the frame-rate choice and the brightness slider (shared by Options and the pause menu)
{
  let fps = null; hud.menu.onFps = n => { fps = n; };
  for (const fn of listeners.get('set-fps:click') || []) fn({ target: { closest: () => ({ dataset: { v: '0' } }) } });
  if (fps !== 0) bad('Unlimited should call onFps(0): ' + fps);
  let got = null; ctx.brightness = () => -0.4; ctx.setBrightness = v => { got = v; };
  hud.menu(true); if (byId['set-bright'].value !== '-0.4' || byId['set-bright-val'].textContent !== '\u22120.4') bad('brightness shows ctx.brightness(): ' + byId['set-bright'].value + ' ' + byId['set-bright-val'].textContent);
  byId['set-bright'].value = '0.30000000000000004'; for (const fn of listeners.get('set-bright:input') || []) fn();
  if (got !== 0.3 || byId['set-bright-val'].textContent !== '+0.3') bad('brightness input: ' + got + ' ' + byId['set-bright-val'].textContent);
  hud.menu(false); delete ctx.brightness; delete ctx.setBrightness;
  if (typeof ctx.menuCam !== 'function') bad('hud.js should hand main.js ctx.menuCam');
  const c = new THREE.PerspectiveCamera(50, 1.6, .1, 500), sp = { x: 12.5, y: 0, z: 0, yaw: -1.57 }, arena = { bounds: { x0: -48, x1: 48, z0: -48, z1: 48 }, groundAt: () => 5 };
  for (let i = 0; i < 120; i++) ctx.menuCam(1 / 60, c, i / 60, sp, arena);
  if (!(c.position.y >= 7 - 1e-6)) bad('the wide shot stays 2 m above the ground: ' + c.position.y);
  if (Math.hypot(c.position.x - sp.x, c.position.z - sp.z) < 10) bad('the wide shot should be wide: ' + c.position.toArray());
  console.log('front: frame rate, brightness, menu camera checked');
}
console.log('round 3: six deva cards, status pills, realm picker, loading screen, pad navigation checked');
console.log('new parts: techniques, grab/flight hints, move list, AI seats, roster groups, nameplates checked');
console.log(`smoke: 1200 frames in ${(performance.now() - t0).toFixed(0)} ms, no exceptions; feed first line textContent = ${JSON.stringify(byId.feed.children[0].textContent)}`);
  // round 7: live scoring. Deathmatch bar, team deathmatch bar, kills in the list, ranked scoreboard, results, bad data
  {
    const F = [{ id: 'a', num: 0, name: 'Agni', el: 'fire', hp: 80, alive: true }, { id: 'b', num: 1, name: 'Varuna', el: 'water', hp: 60, alive: true }, { id: 'c', num: 2, name: 'Bhumi', el: 'earth', hp: 100, alive: true, bot: true }, { id: 'd', num: 3, name: 'Vayu', el: 'wind', hp: 40, alive: true, bot: true }];
    ctx.fighters = F; ctx.me = F[0];
    const savedTeamOf = ctx.match.teamOf, savedState = ctx.match.state, savedF = ctx.fighters, savedMe = ctx.me, deep = (el) => (el.textContent || '') + ' ' + (el.children || []).map(deep).join(' ');
    ctx.match.teamOf = (f) => f.num;
    const dm = { phase: 'fight', mode: 'dm', round: 1, t: 187, target: 10, scores: {}, lives: {}, winner: null, settings: { mode: 'dm', lives: null, kills: 10, minutes: 5 },
      stats: { a: { k: 3, d: 1, p: 4 }, b: { k: 5, d: 2, p: 5 }, c: { k: 0, d: 4, p: 0 }, d: { k: 1, d: 3, p: 1 } } };
    ctx.match.state = dm; for (let i = 0; i < 8; i++) hud.update(0.1);
    if (!/Deathmatch · first to 10/.test(byId['m-mode'].textContent)) bad('deathmatch bar mode text: ' + byId['m-mode'].textContent);
    if (byId['m-timer'].textContent !== '3:07') bad('deathmatch timer counts the minutes: ' + byId['m-timer'].textContent);
    const sides = [byId['m-scores-l'], byId['m-scores-r']].map(deep).join('|');
    if (!/Varuna · 5/.test(sides) || !/Agni · 4/.test(sides)) bad('deathmatch sides show the best two with points: ' + sides);
    ctx.match.state = { ...dm, mode: 'tdm', settings: { mode: 'tdm', kills: 10 }, target: 15 };
    ctx.match.teamOf = (f) => f.num & 1;
    for (let i = 0; i < 8; i++) hud.update(0.1);
    if (!/Team Deathmatch · first to 15/.test(byId['m-mode'].textContent)) bad('team deathmatch bar: ' + byId['m-mode'].textContent);
    const tsides = [byId['m-scores-l'], byId['m-scores-r']].map(deep).join('|');
    if (!/Sun · 4/.test(tsides) || !/Moon · 6/.test(tsides)) bad('team deathmatch team totals (Sun 4 = a + c, Moon 6 = b + d): ' + tsides);
    // Last Standing and Team Battle with lives show them
    ctx.match.state = { phase: 'fight', mode: 'ffa', round: 1, t: 90, target: 0, scores: { 0: 0 }, lives: { a: 5, b: 3, c: 1, d: 0 }, stats: {}, winner: null, settings: { mode: 'ffa', lives: 5 } };
    ctx.match.teamOf = (f) => f.num; for (let i = 0; i < 8; i++) hud.update(0.1);
    if (!/Last Standing · 5 lives/.test(byId['m-mode'].textContent)) bad('last standing shows the lives each: ' + byId['m-mode'].textContent);
    // scoreboard ranked columns
    ctx.match.state = dm; ctx.match.teamOf = (f) => f.num; hud.scoreboard(true); for (let i = 0; i < 4; i++) hud.update(0.1);
    const sbText = byId['sb-rows'].textContent;
    if (sbText.indexOf('Varuna') > sbText.indexOf('Agni') || sbText.indexOf('Agni') > sbText.indexOf('Vayu') || sbText.indexOf('Vayu') > sbText.indexOf('Bhumi')) bad('scoreboard ranks by points (Varuna 5, Agni 4, Vayu 1, Bhumi 0): ' + sbText);
    hud.scoreboard(false);
    // results
    ctx.match.state = { ...dm, phase: 'matchEnd', t: 6.2, winner: 1 }; for (let i = 0; i < 4; i++) hud.update(0.1);
    if (!has('results', 'on') || byId['rs-head'].textContent !== 'Defeat' || !/Varuna wins/.test(byId['rs-sub'].textContent) || !/warm-up in 7 s/.test(byId['rs-foot'].textContent)) bad('results panel for a lost match: ' + byId['results']._cls.has('on') + ' ' + byId['rs-head'].textContent + ' ' + byId['rs-sub'].textContent + ' ' + byId['rs-foot'].textContent);
    ctx.match.state = { ...dm, phase: 'matchEnd', t: 3, winner: 0 }; for (let i = 0; i < 4; i++) hud.update(0.1);
    if (byId['rs-head'].textContent !== 'Victory') bad('results for a won match: ' + byId['rs-head'].textContent);
    ctx.match.state = { ...dm, phase: 'matchEnd', t: 3, winner: null }; for (let i = 0; i < 4; i++) hud.update(0.1);
    if (byId['rs-head'].textContent !== 'Draw') bad('results for a draw: ' + byId['rs-head'].textContent);
    ctx.match.state = { ...dm, phase: 'warmup', t: 0 }; for (let i = 0; i < 4; i++) hud.update(0.1);
    if (has('results', 'on')) bad('results hide after the match end phase');
    // bad data must never throw
    let threw = '';
    try {
      for (const st of [{ phase: 'fight', mode: 'dm', stats: 5, t: NaN, target: 'x', settings: null }, { phase: 'matchEnd', mode: 'tdm', stats: { a: { k: 'x', d: null, p: NaN } }, t: -3, winner: 99 }, { phase: 'fight', mode: 'ffa', lives: null, stats: undefined, settings: { lives: 'q' } }, { phase: 'matchEnd', mode: 'dm', stats: {}, winner: undefined }]) { ctx.match.state = st; for (let i = 0; i < 3; i++) hud.update(0.1); }
      ctx.fighters = []; ctx.match.state = { ...dm, phase: 'matchEnd' }; hud.update(0.1);
    } catch (e) { threw = e.message; }
    if (threw) bad('scoring display threw on bad data: ' + threw);
    ctx.match.teamOf = savedTeamOf; ctx.match.state = savedState; ctx.fighters = savedF; ctx.me = savedMe;
  }
console.log(fail ? `${fail} check(s) FAILED` : 'all hud checks passed');
process.exit(fail ? 1 : 0);
