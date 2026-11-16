// The per-address connection cap behind a proxy: only the header the proxy appends is believed, and a refused connection creates no room.
import { spawn } from 'node:child_process';
import WebSocket from 'ws';      // socket.io's own dependency (it can set request headers, the built-in WebSocket cannot)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0; const ok = (c, m) => { if (c) console.log('ok -', m); else { failed++; console.log('FAIL -', m); } };
async function withServer(env, port, fn) {
  const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port), NO_HTTPS: '1', ...env }, stdio: 'ignore' });
  try { for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break; } catch { /* up soon */ } await sleep(150); } await fn(); } finally { srv.kill(); }
}
const open = (port, room, headers) => new Promise((res) => {
  const o = { full: false }; o.ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket&room=${room}`, { headers });
  o.ws.on('message', (m) => { const f = String(m); if (f[0] === '0') o.ws.send('40'); if (f.startsWith('42') && f.includes('"full"')) o.full = true; });
  o.ws.on('open', () => setTimeout(() => res(o), 120)); o.ws.on('error', () => res(o));
});
const rooms = async (port) => (await (await fetch(`http://127.0.0.1:${port}/healthz`)).json()).rooms;
const base = 3560 + Math.floor(Math.random() * 30);

await withServer({ TRUST_PROXY: '1' }, base, async () => {
  const all = [];
  for (let i = 0; i < 26; i++) all.push(await open(base, 'A' + i, { 'x-forwarded-for': `10.0.0.${i}, 7.7.7.7` }));      // the visitor invents the first entry; the proxy's own (last) is the same
  ok(all.slice(0, 24).every((c) => !c.full) && all.slice(24).every((c) => c.full), 'behind a proxy a visitor cannot dodge the cap by inventing a leading x-forwarded-for entry');
  ok((await rooms(base)) === 24, 'the two refused connections created no room');
  const other = await open(base, 'B', { 'x-forwarded-for': '10.1.1.1, 8.8.8.8' }); ok(!other.full, 'another address is still let in');
  for (const c of [...all, other]) c.ws.close();
});
await withServer({ TRUST_PROXY: 'cloudflare' }, base + 1, async () => {
  const all = [];
  for (let i = 0; i < 25; i++) all.push(await open(base + 1, 'C' + i, { 'cf-connecting-ip': '5.5.5.5', 'x-forwarded-for': `1.1.1.${i}` }));
  ok(all.slice(0, 24).every((c) => !c.full) && all[24].full, 'with TRUST_PROXY=cloudflare only cf-connecting-ip counts');
  for (const c of all) c.ws.close();
});
await withServer({}, base + 2, async () => {
  const all = [];
  for (let i = 0; i < 25; i++) all.push(await open(base + 2, 'D' + i, { 'x-forwarded-for': `1.1.1.${i}`, 'cf-connecting-ip': `2.2.2.${i}` }));
  ok(all.slice(0, 24).every((c) => !c.full) && all[24].full, 'with no proxy setting the headers are ignored (the socket address counts)');
  for (const c of all) c.ws.close();
});
if (failed) { console.log(failed + ' check(s) FAILED'); process.exit(1); }
console.log('PASS test-ipcap');
