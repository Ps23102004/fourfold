// Server checks: room size (cap), seats, the voice-chat relay (rtc), the arena keep list. Starts server.js on a spare port and talks to it
// with a minimal Socket.IO client over the WebSocket that comes with Node (no extra packages).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const PORT = 3490 + Math.floor(Math.random() * 40);
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), NO_HTTPS: '1' }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (c, m) => { if (c) console.log('ok -', m); else { failed++; console.log('FAIL -', m); } };

class Client {
  constructor(name) { this.name = name; this.events = []; this.waiters = []; }
  async open() {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/socket.io/?EIO=4&transport=websocket`);
    this.ws.onmessage = (m) => this.onFrame(String(m.data));
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    const t0 = Date.now(); while (!this.id && Date.now() - t0 < 3000) await sleep(20);
  }
  onFrame(f) {
    if (f === '2') { this.ws.send('3'); return; }                       // engine.io ping -> pong
    if (f[0] === '0') { this.ws.send('40'); return; }                    // engine.io open -> connect the default namespace
    if (f.startsWith('40')) { try { this.id = JSON.parse(f.slice(2)).sid; } catch { this.id = 'x'; } return; }
    if (f.startsWith('42')) { const [ev, data] = JSON.parse(f.slice(2)); this.events.push([ev, data]); this.waiters = this.waiters.filter((w) => !(w.ev === ev && (w.res(data), true))); }
  }
  emit(ev, data) { this.ws.send('42' + JSON.stringify([ev, data])); }
  count(ev) { return this.events.filter(([e]) => e === ev).length; }
  last(ev) { const l = this.events.filter(([e]) => e === ev); return l.length ? l[l.length - 1][1] : undefined; }
  close() { try { this.ws.close(); } catch { /* gone */ } }
}

try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/room`); if (r.ok) break; } catch { /* not up yet */ } await sleep(150); }
  const room0 = await (await fetch(`http://127.0.0.1:${PORT}/room`)).json();
  ok(room0.cap === 6 && room0.seats === 6 && room0.players === 0, '/room: an empty room has 6 seats');
  ok(room0.urls && Array.isArray(room0.urls.http), '/room lists the addresses friends can use');

  const A = new Client('A'), B = new Client('B'), C = new Client('C'), D = new Client('D');
  for (const c of [A, B, C, D]) await c.open();
  A.emit('join', { name: 'A', el: 'fire', color: '#d9482b' }); await sleep(150);
  B.emit('join', { name: 'B', el: 'water', color: '#2e3f8f' }); await sleep(150);
  ok(A.last('welcome') && A.last('welcome').cap === 6 && A.last('welcome').host === A.id, 'welcome carries the room size and the host');

  B.emit('cap', { n: 2 }); await sleep(100);
  ok(A.count('cap') === 0, 'a person who is not the host cannot change the room size');
  A.emit('cap', { n: 3 }); await sleep(150);
  ok(A.last('cap') && A.last('cap').n === 3 && B.last('cap') && B.last('cap').n === 3, 'the host sets the room size and everyone is told');
  A.emit('cap', { n: 1 }); A.emit('cap', { n: 9 }); A.emit('cap', { n: 'x' }); await sleep(100);
  ok((await (await fetch(`http://127.0.0.1:${PORT}/room`)).json()).cap === 3, 'sizes outside 2..6 are refused');

  C.emit('join', { name: 'C', el: 'earth', color: '#2f8f6b' }); await sleep(150);
  D.emit('join', { name: 'D', el: 'wind', color: '#e0a020' }); await sleep(150);
  ok(D.count('full') === 1 && C.count('welcome') === 1, 'with a room of 3 the fourth person is told the court is full');
  A.emit('cap', { n: 2 }); await sleep(150);
  ok((await (await fetch(`http://127.0.0.1:${PORT}/room`)).json()).cap === 3, 'the room never shrinks below the people already in it');

  // weapons (docs/ROUND8-WEAPONS.md): a weapon only ever belongs to its deva; the server is where an unknown or foreign id is turned into the default
  {
    const w = A.last('welcome').players, wj = C.last('joined');
    ok(w[A.id] && w[A.id].weapon === 'shakti', 'a join without a weapon gets the deva\'s signature (Agni: shakti)');
    A.emit('pick', { el: 'fire', color: '#d9482b', weapon: 'khanda' }); await sleep(120);
    ok(B.last('pick') && B.last('pick').weapon === 'khanda' && B.last('pick').id === A.id, 'a pick with a weapon of the deva is relayed with it');
    A.emit('pick', { el: 'fire', color: '#d9482b', weapon: 'gada' }); await sleep(120);
    ok(B.last('pick').weapon === 'khanda', 'a weapon of another deva is refused: the old choice stays');
    A.emit('pick', { el: 'fire', color: '#d9482b', weapon: '__proto__' }); A.emit('pick', { el: 'fire', color: '#d9482b', weapon: { x: 1 } }); await sleep(120);
    ok(B.last('pick').weapon === 'khanda', 'garbage weapon ids are refused');
    A.emit('pick', { el: 'water', color: '#d9482b', weapon: 'khanda' }); await sleep(120);
    ok(B.last('pick').el === 'water' && B.last('pick').weapon === 'pasha', 'changing deva with a weapon that does not fit gives the new deva\'s signature');
    A.emit('pick', { el: 'fire', color: '#d9482b', weapon: 'shakti' }); await sleep(120);
  }

  // voice chat relay
  B.emit('rtc', { to: C.id, data: { k: 'hello' } }); await sleep(150);
  ok(C.count('rtc') === 1 && C.last('rtc').from === B.id && C.last('rtc').data.k === 'hello', 'a voice message reaches only the player it is for, with the sender id');
  ok(A.count('rtc') === 0 && B.count('rtc') === 0, 'nobody else receives it');
  B.emit('rtc', { to: 'nobody', data: { k: 'hello' } }); B.emit('rtc', { to: B.id, data: { k: 'hello' } }); B.emit('rtc', 'junk'); B.emit('rtc', null); await sleep(150);
  ok(C.count('rtc') === 1 && B.count('rtc') === 0, 'unknown targets, itself and garbage are dropped');
  B.emit('rtc', { to: C.id, data: { sdp: 'x'.repeat(13000) } }); await sleep(150);
  ok(C.count('rtc') === 1, 'a message over 12,000 characters is dropped');
  D.emit('rtc', { to: C.id, data: { k: 'hello' } }); await sleep(150);
  ok(C.count('rtc') === 1, 'a person who has not joined the court cannot send voice messages');
  for (let i = 0; i < 150; i++) A.emit('rtc', { to: C.id, data: { k: 'ice', i } });
  await sleep(500);
  ok(C.count('rtc') > 1 && C.count('rtc') <= 1 + 80, 'a flood is cut at 80 messages a second (got ' + (C.count('rtc') - 1) + ')');

  // the arena keep list: AI fill to N and the AI level up to Master survive; nonsense does not
  A.emit('arena', { id: 'swarga', keep: { bots: 'fill5', skill: 3, mode: 'ffa', finishers: false } }); await sleep(200);
  const k1 = B.last('arena') && B.last('arena').keep;
  ok(k1 && k1.bots === 'fill5' && k1.skill === 3 && k1.mode === 'ffa' && k1.finishers === false, 'the arena change keeps fill-to-N, Master and the settings');
  A.emit('arena', { id: 'naraka', keep: { bots: 'fill9', skill: 7, mode: 'bogus' } }); await sleep(200);
  const k2 = B.last('arena') && B.last('arena').keep;
  ok(k2 && k2.bots === 0 && k2.skill === 0 && k2.mode === 'auto', 'nonsense settings fall back to safe values');

  // one address may hold only 24 connections: the 25th and later are turned away with "full" (a public server cannot be filled from one machine)
  const many = []; for (let i = 0; i < 24; i++) { const c = new Client('m' + i); await c.open(); many.push(c); }
  await sleep(200);
  ok(many.slice(0, 20).every((c) => c.count('full') === 0) && many.slice(20).some((c) => c.count('full') > 0), 'a single address cannot hold more than 24 connections');
  for (const c of many) c.close();
  await sleep(300);
  const again = new Client('again'); await again.open(); await sleep(150);
  ok(again.count('full') === 0, 'connections are released when they close');
  again.close();
  for (const c of [A, B, C, D]) c.close();
} catch (e) { failed++; console.log('FAIL - exception', e && e.stack || e); }
srv.kill();
if (failed) { console.log(failed + ' check(s) FAILED'); process.exit(1); }
console.log('PASS test-server');
