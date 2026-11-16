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
const open = async (el, weapon = '') => { const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(`http://localhost:${PORT}/?room=${ROOM}#dev&auto=${el}&q=low${weapon ? '&weapon=' + weapon : ''}`); await p.waitForFunction(() => window.ff && window.ff.me, null, { timeout: 60000 }); return { p, errs }; };
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const humans = (p) => p.evaluate(() => ff.ctx.fighters.filter((f) => !f.bot).map((f) => f.id + ':' + f.el));
try {
  const A = await open('fire', 'khanda'); await A.p.waitForTimeout(1500); const B = await open('water', 'shamsher');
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
  // weapons (docs/ROUND8-WEAPONS.md): each page sees the other's weapon and its mesh; a blow is decided on the victim's client from the CASTER's weapon
  const wOf = (p, id) => p.evaluate((i) => { const f = ff.ctx.fighters.find((q) => q.id === i); return f && { w: f.weapon, mesh: !!(f.model && f.model.weaponMesh && f.model.weaponMesh()) }; }, id);
  const idA = await A.p.evaluate(() => ff.net.id), idB = await B.p.evaluate(() => ff.net.id);
  const aSeenByB = await wOf(B.p, idA), bSeenByA = await wOf(A.p, idB);
  ok(aSeenByB && aSeenByB.w === 'khanda' && aSeenByB.mesh && bSeenByA && bSeenByA.w === 'shamsher' && bSeenByA.mesh, `each page sees the other's weapon and its mesh (B sees A: ${JSON.stringify(aSeenByB)}, A sees B: ${JSON.stringify(bSeenByA)})`);
  await B.p.evaluate(() => { const f = ff.me; f.weapon = 'trishul'; ff.net.pick(f.el, f.color, 'trishul'); });
  await A.p.waitForTimeout(500);
  const sw = await wOf(A.p, idB); ok(sw && sw.w === 'trishul', `B changes weapon (a pick): A sees ${JSON.stringify(sw)}`);
  await B.p.evaluate(() => { const f = ff.me; f.weapon = 'shamsher'; ff.net.pick(f.el, f.color, 'shamsher'); });      // back
  await B.p.evaluate(() => ff.net.pick('water', '#2a9df4', 'gada'));      // a foreign weapon: the server keeps the old one
  await A.p.waitForTimeout(500);
  const keep = await wOf(A.p, idB); ok(keep && keep.w === 'shamsher', `a weapon that is not Varuna's is refused by the server (A still sees ${keep && keep.w})`);
  // a blow: A (khanda, fire) strikes B 1.8 m ahead; B's own client decides the damage from A's weapon: round(8 x 1.0 x 0.9) = 7
  const base = await A.p.evaluate(() => { const f = ff.me, sp = ff.arena.spawns[0]; f.respawn(sp); return { x: f.b.x, y: f.b.y, z: f.b.z }; });
  await B.p.evaluate((b) => { const f = ff.me; f.b.x = b.x; f.b.z = b.z + 1.8; f.b.y = b.y; f.b.vx = f.b.vz = 0; f.hp = 100; }, base);
  await B.p.waitForTimeout(600);
  await A.p.evaluate(() => { const f = ff.me; f.yaw = 0; ff.ctx.spells.melee(f, { dx: 0, dz: 1, n: 0, reach: 2.4 }); });
  await B.p.waitForTimeout(500);
  const hp = await B.p.evaluate(() => ff.me.hp), want = await B.p.evaluate(async () => Math.round((await import('/js/weapons.js')).effBlow('fire', 'khanda', 0).dmg));
  ok(want === 7 && hp <= 100 - want + .01 && hp >= 100 - want - 1.5, `B's own client took the khanda's damage (${want}) from A's blow: hp ${hp}`);
  // the swing travels as an act name: A strikes with the real controller (the J key); B's page, which only gets A's state, sees A swing a weapon act (fighter.js w_*)
  await B.p.evaluate((b) => { const f = ff.me; f.b.x = b.x; f.b.z = b.z + 1.8; f.b.y = b.y; f.b.vx = f.b.vz = 0; f.hp = 100; }, base);
  await A.p.evaluate(() => { ff.look(0, 0); });      // the camera drives the facing: look along +z, at B
  await A.p.waitForTimeout(200);
  await A.p.keyboard.down('KeyJ');
  const swingSeen = await B.p.evaluate(async (id) => { const seen = new Set(); for (let i = 0; i < 60; i++) { const f = ff.ctx.fighters.find((q) => q.id === id); if (f) seen.add(f.act); if ([...seen].some((a) => a.startsWith('w_'))) return [...seen]; await new Promise((r) => setTimeout(r, 15)); } return [...seen]; }, idA);
  await A.p.keyboard.up('KeyJ');
  ok(swingSeen.some((a) => a.startsWith('w_')), `B's page sees A swing a weapon act (acts seen: ${swingSeen.join(' ')})`);
  await A.p.waitForTimeout(500);
  // a spell: A shoots a bolt (the cast is relayed by the server and only accepted from the owner of the caster); B's page must then simulate a shot of A's
  await B.p.evaluate((b) => { const f = ff.me; f.b.x = b.x + 5; f.b.z = b.z + 12; f.b.vx = f.b.vz = 0; }, base);      // out of the way
  await A.p.evaluate(() => { const f = ff.me; f.yaw = 0; ff.ctx.spells.cast(f, 'primary', { ox: f.b.x, oy: f.b.y + 1.4, oz: f.b.z, dx: 0, dy: 0, dz: 1, tx: f.b.x, ty: f.b.y + 1.4, tz: f.b.z + 10, pow: 2, n: 0 }); });
  const shotSeen = await B.p.evaluate(async (id) => { for (let i = 0; i < 40; i++) { if (ff.ctx.spells.shots.some((s) => s.owner === id || s.el === 'fire')) return true; await new Promise((r) => setTimeout(r, 15)); } return false; }, idA);
  ok(shotSeen, "A's bolt (a spell cast) reaches B's page and is simulated there");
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
