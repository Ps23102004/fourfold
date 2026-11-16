// Browser end-to-end multiplayer check (not part of npm test: it needs Chrome and Playwright).
// Starts server.js on a spare port, opens two real pages in one private room and checks that they see each other, that
// movement syncs, and that a dropped connection comes back as the same fighter (main.js "reconnect").
// Run: node tools/e2e-multiplayer.mjs   (PLAYWRIGHT_CORE=<path to playwright-core> if it is not found)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_CORE || [process.env.HOME + '/.local/lib/node_modules/@playwright/cli/node_modules/playwright-core', 'playwright-core', 'playwright']
  .find((p) => { try { require.resolve(p); return true; } catch { return false; } });
if (!pwPath) { console.log('skip: playwright-core not found (set PLAYWRIGHT_CORE)'); process.exit(0); }
const { chromium } = require(pwPath);
const PORT = 39500 + Math.floor(Math.random() * 400), ROOM = 'E2E' + (Math.random() * 1e5 | 0);
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), NO_HTTPS: '1' }, stdio: 'ignore' });
process.on('exit', () => srv.kill());      // also when something below throws
for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 150)); }
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const open = async (el) => { const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(`http://localhost:${PORT}/?room=${ROOM}#dev&auto=${el}&q=low`); await p.waitForFunction(() => window.ff && window.ff.me, null, { timeout: 60000 }); return { p, errs }; };
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const humans = (p) => p.evaluate(() => ff.ctx.fighters.filter((f) => !f.bot).map((f) => f.id + ':' + f.el));
try {
  const A = await open('fire'); await A.p.waitForTimeout(1500); const B = await open('water');
  await A.p.waitForTimeout(2500);
  const ha = await humans(A.p), hb = await humans(B.p);
  ok(ha.length === 2 && hb.length === 2, `both pages see two people (A: ${ha}, B: ${hb})`);
  ok(await A.p.evaluate(() => ff.net.isHost()) && !(await B.p.evaluate(() => ff.net.isHost())), 'the first page is the host');
  ok((await A.p.evaluate(() => ff.net.code)) === ROOM, 'the page plays in the room named in its address');
  // movement: put A somewhere new; B must see A there within half a second
  const target = await A.p.evaluate(() => { const sp = ff.arena.spawns[3]; ff.me.respawn(sp); return { x: sp.x, z: sp.z, id: ff.net.id }; });
  await B.p.waitForTimeout(700);
  const seen = await B.p.evaluate((id) => { const f = ff.ctx.fighters.find((q) => q.id === id); return f && { x: f.b.x, z: f.b.z }; }, target.id);
  ok(seen && Math.hypot(seen.x - target.x, seen.z - target.z) < 1.5, `B sees A move to spawn 3 (${JSON.stringify(seen)} vs ${target.x.toFixed(1)},${target.z.toFixed(1)})`);
  // drop B's connection: socket.io reconnects, the page reloads and rejoins as the same water fighter
  const oldB = await B.p.evaluate(() => ff.net.id);
  await B.p.evaluate(() => ff.net._socket.io.engine.close());
  await B.p.waitForTimeout(1500);
  await B.p.waitForFunction(() => window.ff && window.ff.me && window.ff.net.id, null, { timeout: 60000 });
  await B.p.waitForTimeout(2500);
  const nb = await B.p.evaluate(() => ({ id: ff.net.id, el: ff.me.el, name: ff.me.name }));
  ok(nb.id !== oldB && nb.el === 'water', `after the drop B is back in the court as the same deva (${JSON.stringify(nb)})`);
  const ha2 = await humans(A.p);
  ok(ha2.length === 2 && ha2.some((s) => s.startsWith(nb.id)), `A sees B again and no ghost of the old connection (${ha2})`);
  ok(!A.errs.length && !B.errs.length, 'no page errors' + (A.errs.length + B.errs.length ? ': ' + [...A.errs, ...B.errs].slice(0, 3).join(' | ') : ''));
} catch (e) { fails++; console.log('FAIL', e.message.split('\n')[0]); }
await browser.close();
srv.kill();
console.log(fails ? `${fails} FAILED` : 'multiplayer e2e passed'); process.exit(fails ? 1 : 0);
