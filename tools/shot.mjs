// tools/shot.mjs: drive the real game in headless Chrome (GPU) for screenshots and checks. node tools/shot.mjs <scenario> [outdir]
// Starts its own server on PORT (default 3051). Scenarios are functions below; each gets { page, ff, shot(name), step(sec) }.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
const require = createRequire(homedir() + '/.local/lib/node_modules/@playwright/cli/node_modules/');
const { chromium } = require('playwright-core');
const PORT = +process.env.PORT || 3051, OUT = process.argv[3] || process.env.SHOTS || '/tmp/ff-shots';
import fs from 'node:fs'; fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function run(scenario, { hash = 'dev&auto=fire&bots=fill4&skill=1&q=low', room = 'SHOT' + Math.floor(Math.random() * 1e4), width = 1280, height = 720, lobby = false } = {}) {
  const srv = spawn(process.execPath, ['server.js'], { cwd: process.env.FF_ROOT || process.cwd(), env: { ...process.env, PORT: String(PORT), NO_HTTPS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/room`)).ok) break; } catch { /* up soon */ } await sleep(150); }
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${PORT}/?room=${room}#${hash}`);
    if (lobby) { await page.waitForSelector('#lobby-weapons .wcard', { state: 'attached', timeout: 60000 }); await page.waitForSelector('[data-go="fighter"]', { timeout: 30000 }); await sleep(800); await page.click('[data-go="fighter"]'); await page.waitForSelector('#lobby-weapons .wcard', { state: 'visible', timeout: 30000 }); }
    else await page.waitForFunction(() => window.ff && window.ff.me && window.ff.me.model, null, { timeout: 60000 });
    const step = (sec) => page.evaluate((s) => window.ff.step(s), sec);
    const shot = async (name) => { const f = `${OUT}/${name}.png`; await page.screenshot({ path: f }); console.log('shot', f); return f; };
    await scenario({ page, shot, step, errors, sleep });
    if (errors.length) console.log('page errors:', errors.slice(0, 8).join(' | '));
    return errors;
  } finally { try { await browser?.close(); } catch { /* closed */ } srv.kill(); }
}
if (process.argv[1] && /[\\/]shot\.mjs$/.test(process.argv[1])) {
  const name = process.argv[2] || 'basic';
  const S = {
    basic: async ({ shot, step }) => { await step(2); await shot('basic'); },
    lobby: async ({ page, shot, sleep }) => {
      for (const el of ['fire', 'water', 'earth', 'wind', 'storm', 'shade']) {
        await page.click(`[data-el="${el}"]`); await sleep(1500);
        const n = await page.locator('#lobby-weapons .wcard').count();
        for (let i = 0; i < n; i++) { await page.locator('#lobby-weapons .wcard').nth(i).click(); await sleep(900); await shot(`lobby-${el}-${i}`); }
      }
    },
    // every weapon of every deva: idle from behind, then mid-swing against a still bot 2 m ahead
    weapons: async ({ page, shot, step, sleep }) => {
      await page.evaluate(() => { const b = window.ff.bots[0]; b.brain.update = () => {}; });
      const kits = await page.evaluate(async () => (await import('/js/weapons.js')).KIT);
      for (const el of Object.keys(kits)) for (const w of kits[el]) {
        await page.evaluate(([el, w]) => window.ff.setEl(el, w), [el, w]);
        await page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; f.respawn(ff.arena.spawns[0]); ff.camSet(f.yaw, -.12, 2.7); });
        await step(.6); await shot(`w-${el}-${w}-idle`);
        await page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; b.b.x = f.b.x + Math.sin(f.yaw) * 2; b.b.z = f.b.z + Math.cos(f.yaw) * 2; b.b.y = f.b.y; b.hp = 100; });
        await page.keyboard.down('KeyJ'); await step(.14); await shot(`w-${el}-${w}-swing`); await page.keyboard.up('KeyJ'); await step(.8);
      }
    },
    // each weapon body alone on a plain ground, three views (front, side, 3/4), to judge the shapes
    gallery: async ({ page, shot }) => {
      for (const view of [0, 1, 2]) {
      await page.evaluate(async (v) => {
        const THREE = await import('three'), { buildWeapon, WEAPON_BODIES } = await import('/js/weapons-mesh.js');
        document.body.innerHTML = ''; document.body.style.margin = 0; document.body.style.background = '#2a2530';
        const W = 1280, H = 720, cv = document.createElement('canvas'); cv.width = W; cv.height = H; document.body.appendChild(cv);
        const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); r.setSize(W, H, false); r.setClearColor(0x2a2530);
        const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x555566, 1.6)); const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(2, 4, 3); sc.add(dl);
        const cols = 3, rows = Math.ceil(WEAPON_BODIES.length / cols), cw = W / cols, ch = H / rows; r.setScissorTest(true);
        WEAPON_BODIES.forEach((id, i) => {
          const b = buildWeapon(THREE, id, 0xffb040), g = b.group; sc.add(g); const x = (i % cols) * cw, y = H - (Math.floor(i / cols) + 1) * ch;
          r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch);
          const cam = new THREE.PerspectiveCamera(30, cw / ch, .1, 40), L = b.len, d = L * 2.7, az = [0, Math.PI / 2, Math.PI / 4][v], el = [.05, .05, .35][v];
          cam.position.set(Math.sin(az) * d * Math.cos(el), L * .42 + Math.sin(el) * d, Math.cos(az) * d * Math.cos(el)); cam.lookAt(0, L * .42, 0);
          r.render(sc, cam); sc.remove(g);
        });
      }, view);
      await shot('gallery' + view);
      }
    },
    // every weapon held, seen from the front-left (the weapon is on the camera's side): idle and mid-swing against a still bot
    hold: async ({ page, shot, step, sleep }) => {
      const YAW = +process.env.HOLD_YAW || 0;
      await page.evaluate(() => { const b = window.ff.bots[0]; b.brain.update = () => {}; });
      const kits = await page.evaluate(async () => (await import('/js/weapons.js')).KIT), seen = new Set();
      for (const el of Object.keys(kits)) for (const w of kits[el]) {
        if (seen.has(el + w)) continue; seen.add(el + w);
        await page.evaluate(([el, w]) => window.ff.setEl(el, w), [el, w]);
        await page.evaluate((yaw) => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; f.respawn(ff.arena.spawns[0]); b.b.x = f.b.x + Math.sin(f.yaw) * 6; b.b.z = f.b.z + Math.cos(f.yaw) * 6; ff.camSet(f.yaw + yaw, -.1, 3.4); }, YAW);
        await step(.6); await shot(`h-${el}-${w}-idle`);
        await page.evaluate((yaw) => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; b.b.x = f.b.x + Math.sin(f.yaw) * 2; b.b.z = f.b.z + Math.cos(f.yaw) * 2; b.b.y = f.b.y; b.hp = 100; ff.camSet(f.yaw + yaw, -.1, 4.2); }, YAW);
        await page.keyboard.down('KeyJ'); await step(.2); await shot(`h-${el}-${w}-swing`); await page.keyboard.up('KeyJ'); await step(.8);
      }
    },
    // the bow's arrows in flight and a heavy weapon's finisher flourish
    fx: async ({ page, shot, step }) => {
      await page.evaluate(() => { const b = window.ff.bots[0]; b.brain.update = () => {}; });
      const place = (d, yaw) => page.evaluate(([d, yaw]) => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; f.respawn(ff.arena.spawns[0]); b.b.x = f.b.x + Math.sin(f.yaw) * d; b.b.z = f.b.z + Math.cos(f.yaw) * d; b.b.y = f.b.y; b.hp = 100; ff.camSet(f.yaw, -.1, 3.2); }, [d, yaw]);
      for (const [el, w] of [['storm', 'dhanush'], ['fire', 'dhanush'], ['wind', 'dhanush']]) {
        await page.evaluate(([el, w]) => window.ff.setEl(el, w), [el, w]); await place(9, 0); await step(.5);
        await page.keyboard.down('KeyZ'); await step(.05); await page.keyboard.down('KeyJ'); await step(.1); await page.keyboard.up('KeyJ'); await step(.22); await shot(`fx-arrow-${el}`); await page.keyboard.up('KeyZ'); await step(.8);      // Z aims, J (left mouse) then shoots (docs/CONTROLS.md)
      }
      for (const [el, w] of [['earth', 'gada'], ['earth', 'parashu'], ['wind', 'chakra'], ['fire', 'khanda'], ['water', 'trishul'], ['water', 'pasha']]) {
        await page.evaluate(([el, w]) => window.ff.setEl(el, w), [el, w]); await place(1.8, 0); await step(.5);
        for (let i = 0; i < 4; i++) { await page.keyboard.down('KeyJ'); await step(.08); await page.keyboard.up('KeyJ'); await step(.34); if (i === 3) break; }
        await step(.05); await shot(`fx-ender-${el}-${w}`); await step(.9);
      }
    },
    // the console-standard controls (docs/CONTROLS.md): the weapon at rest from the front (never across the face), a light blow with nobody near (the weapon
    // still swings), the held heavy blow winding up and landing, aiming (Z) with a shot, and a fake DualSense's L2 snapping the crosshair onto a bot 15 degrees off
    controls: async ({ page, shot, step }) => {
      const EL = process.env.CTL_EL || 'fire', W = process.env.CTL_W || 'shakti';
      await page.evaluate(() => { for (const b of window.ff.bots) { b.brain.update = () => {}; b.f.input.mx = b.f.input.mz = 0; } });
      await page.evaluate(([el, w]) => window.ff.setEl(el, w), [EL, W]);
      const away = () => page.evaluate(() => { const ff = window.ff, f = ff.me; ff.bots.forEach((b, i) => { b.f.b.x = f.b.x + 30 + i * 3; b.f.b.z = f.b.z + 30; b.f.b.vx = b.f.b.vz = 0; }); });
      await page.evaluate(() => { const ff = window.ff, f = ff.me; f.respawn(ff.arena.spawns[0]); ff.camSet(f.yaw, -.1, 3.5); });
      await away(); await step(.6);
      await page.evaluate(() => window.ff.camFree({ a: 0, x: 3, y: 1.6, at: 1.25, fov: 40 })); await step(.1); await shot('ctl-front-idle');
      await page.evaluate(() => window.ff.camFree(null)); await step(.2); await shot('ctl-back-idle');
      await page.keyboard.down('KeyJ'); await step(.12); await shot('ctl-light-air'); await page.keyboard.up('KeyJ'); await step(.5);
      const act1 = await page.evaluate(() => window.ff.me.act);
      await page.keyboard.down('KeyK'); await step(1.1); await shot('ctl-heavy-windup'); const wind = await page.evaluate(() => [window.ff.me.act, window.ff.me.charge.toFixed(2)]);
      await page.keyboard.up('KeyK'); await step(.22); await shot('ctl-heavy-land'); const land = await page.evaluate(() => window.ff.me.act); await step(.8);
      // aim: a bot 11 m ahead and a little to the side; Z held pulls the camera in, J shoots
      await page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f, a = f.yaw + .05; b.b.x = f.b.x + Math.sin(a) * 11; b.b.z = f.b.z + Math.cos(a) * 11; b.b.y = f.b.y; b.hp = 100; });
      await page.keyboard.down('KeyZ'); await step(.35); await shot('ctl-aim'); await page.keyboard.down('KeyJ'); await step(.08); await page.keyboard.up('KeyJ'); await step(.18); await shot('ctl-aim-shot'); await page.keyboard.up('KeyZ'); await step(.6);
      // a fake DualSense: L2 with a bot 15 degrees off the crosshair snaps onto it
      await page.evaluate(() => { const p = { id: 'fake DualSense (STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) }; window.__pad = p; Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [p] }); });
      await page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f, a = f.yaw + .26; b.b.x = f.b.x + Math.sin(a) * 12; b.b.z = f.b.z + Math.cos(a) * 12; b.b.y = f.b.y; });
      await step(.3); const yaw0 = await page.evaluate(() => window.ff.me.yaw);
      await page.evaluate(() => { window.__pad.buttons[6] = { pressed: true, value: 1 }; }); await step(.4); await shot('ctl-pad-l2-snap');
      const snap = await page.evaluate(() => ({ lock: window.ff.ctx.aimLock, bot: window.ff.bots[0].f.id, yaw: window.ff.me.yaw }));
      await page.evaluate(() => { window.__pad.buttons[6] = { pressed: false, value: 0 }; window.__pad.buttons[2] = { pressed: true, value: 1 }; }); await step(.1); const sq = await page.evaluate(() => window.ff.me.act);
      await page.evaluate(() => { window.__pad.buttons[2] = { pressed: false, value: 0 }; }); await step(.5);
      console.log(JSON.stringify({ lightAct: act1, windup: wind, landAct: land, padL2: { turnedDeg: +((snap.yaw - yaw0) * 180 / Math.PI).toFixed(1), locked: snap.lock === snap.bot }, padSquareAct: sq }));
    },
    // the look-first round (ROUND8 section 11): every weapon from the chase camera and from a close camera that orbits the fighter, idle and in the first swing.
    // LOOK_TAG names the set (before / after); LOOK_ONLY=el:weapon,... limits it; the frames are LOOK_TAG-<el>-<weapon>-<view>.png
    look: async ({ page, shot, step }) => {
      const TAG = process.env.LOOK_TAG || 'look', ONLY = (process.env.LOOK_ONLY || '').split(',').filter(Boolean);
      await page.evaluate(() => { const b = window.ff.bots[0]; b.brain.update = () => {}; });
      const kits = await page.evaluate(async () => (await import('/js/weapons.js')).KIT), seen = new Set();
      await page.addStyleTag({ content: '#hud, #lobby, .hud, #title, #cine, #banner, #ann, [id^="hud"], [class*="hud"] { display: none !important }' });
      const pin = () => page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; b.b.x = f.b.x + Math.sin(f.yaw) * 1.9; b.b.z = f.b.z + Math.cos(f.yaw) * 1.9; b.b.y = f.b.y; b.b.vx = b.b.vz = 0; b.hp = 100; });
      const orbit = (a, x = 4.6, y = 1.7, at = 1.25) => page.evaluate((o) => window.ff.camFree(o), a === null ? null : { a, x, y, at, fov: 42 });
      for (const el of Object.keys(kits)) for (const w of kits[el]) {
        if (seen.has(el + w)) continue; seen.add(el + w); if (ONLY.length && !ONLY.includes(el + ':' + w)) continue;
        await page.evaluate(([el, w]) => window.ff.setEl(el, w), [el, w]);
        await page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; f.respawn(ff.arena.spawns[0]); b.b.x = f.b.x + Math.sin(f.yaw) * 1.9; b.b.z = f.b.z + Math.cos(f.yaw) * 1.9; b.b.y = f.b.y; b.hp = 100; ff.camSet(f.yaw, -.12, 3.4); });
        await orbit(null); await step(.7); await shot(`${TAG}-${el}-${w}-chase`);
        await orbit(.75); await step(.1); await shot(`${TAG}-${el}-${w}-idle`);
        await pin(); await page.keyboard.down('KeyJ'); await step(.07); await shot(`${TAG}-${el}-${w}-s1`); await pin(); await step(.06); await shot(`${TAG}-${el}-${w}-s2`); await pin(); await step(.07); await shot(`${TAG}-${el}-${w}-s3`);
        await page.keyboard.up('KeyJ'); await orbit(null); await step(.9);
      }
    },
    // a string of blows with one weapon (LOOK_TAG, LOOK_ONLY=el:weapon): J tapped every 0.34 s, a frame every 0.085 s, from the orbit camera
    combo: async ({ page, shot, step }) => {
      const TAG = process.env.LOOK_TAG || 'combo', [el, w] = (process.env.LOOK_ONLY || 'fire:khanda').split(':'), TAPS = +process.env.LOOK_TAPS || 4;
      await page.addStyleTag({ content: '#hud, #lobby, .hud, #title, #cine, #banner, #ann, [id^="hud"], [class*="hud"] { display: none !important }' });
      await page.evaluate(() => { const b = window.ff.bots[0]; b.brain.update = () => {}; });
      await page.evaluate(([el, w]) => window.ff.setEl(el, w), [el, w]);
      await page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; f.respawn(ff.arena.spawns[0]); b.b.x = f.b.x + Math.sin(f.yaw) * 1.9; b.b.z = f.b.z + Math.cos(f.yaw) * 1.9; b.b.y = f.b.y; ff.camSet(f.yaw, -.12, 3.4); ff.camFree({ a: .75, x: 4.6, y: 1.7, at: 1.25, fov: 42 }); });
      const DIST = +process.env.LOOK_DIST || 1.9, pin = () => page.evaluate((d) => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; b.b.x = f.b.x + Math.sin(f.yaw) * d; b.b.z = f.b.z + Math.cos(f.yaw) * d; b.b.y = f.b.y; b.b.vx = b.b.vz = 0; b.hp = 100; }, DIST);
      await pin(); await step(.3); await page.evaluate(() => window.ff.freeze(true));
      const DT = +process.env.LOOK_DT || .085, per = Math.max(1, Math.round(.34 / DT)), frames = +process.env.LOOK_FRAMES || Math.round(TAPS * .34 / DT) + 2;
      for (let i = 0; i < frames; i++) {
        await pin(); if (i % per === 0 && i / per < TAPS) await page.keyboard.down('KeyJ');
        await step(DT * .47); if (i % per === 0) await page.keyboard.up('KeyJ'); await pin(); await step(DT * .53); await shot(`${TAG}-${el}-${w}-c${String(i).padStart(2, '0')}`);
      }
    },
    // the kicks and a combo: a still bot 2 m ahead; frames at the contact of each blow
    kicks: async ({ page, shot, step }) => {
      await page.evaluate(() => { window.ff.bots[0].brain.update = () => {}; const ff = window.ff, f = ff.me; f.respawn(ff.arena.spawns[0]); ff.camSet(f.yaw + .6, -.1, 3.4); });
      const place = () => page.evaluate(() => { const ff = window.ff, f = ff.me, b = ff.bots[0].f; b.b.x = f.b.x + Math.sin(f.yaw) * 1.9; b.b.z = f.b.z + Math.cos(f.yaw) * 1.9; b.b.y = f.b.y; b.hp = 100; b.b.vx = b.b.vz = 0; });
      const tap = async (key, hold = .06) => { await page.keyboard.down(key); await step(hold); await page.keyboard.up(key); };
      await step(.5); await place();
      await tap('KeyX'); await step(.13); await shot('kick-front'); await step(1);
      await place(); await tap('KeyJ'); await step(.12); await tap('KeyX'); await step(.14); await shot('kick-sweep'); await step(1.2);
      await place(); await tap('KeyJ'); await step(.1); await tap('KeyJ'); await step(.1); await tap('KeyX'); await step(.16); await shot('kick-round'); await step(1.2);
      await place(); await tap('KeyJ'); await step(.1); await tap('KeyJ'); await step(.1); await tap('KeyJ'); await step(.1); await tap('KeyX'); await step(.2); await shot('kick-axe'); await step(1.2);
      await place(); await tap('KeyX'); await step(.1); await tap('KeyX'); await step(.14); await shot('kick-side'); await step(1);
      await place(); await page.keyboard.down('KeyJ'); for (let i = 0; i < 5; i++) { await step(.25); await place(); } await shot('mash-held'); await page.keyboard.up('KeyJ');
    },
    // frames per second with six fighters fighting on High (rAF in headless Chrome on the real GPU)
    perf: async ({ page }) => {
      await page.waitForTimeout(6000);
      const r = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(), ms = []; let last = t0; const tick = (t) => { n++; ms.push(t - last); last = t; if (t - t0 < 8000) requestAnimationFrame(tick); else { ms.sort((a, b) => a - b); res({ fps: +(n / ((t - t0) / 1000)).toFixed(1), p50: +ms[ms.length >> 1].toFixed(1), p95: +ms[Math.floor(ms.length * .95)].toFixed(1), max: +ms[ms.length - 1].toFixed(1), fighters: window.ff.ctx.fighters.length }); } }; requestAnimationFrame(tick); }));
      console.log('PERF', JSON.stringify(r));
    },
  };
  await run(S[name] || S.basic, name === 'lobby' ? { hash: 'dev', lobby: true } : (name === 'weapons' || name === 'kicks' || name === 'gallery' || name === 'hold' || name === 'fx' || name === 'look' || name === 'combo') ? { hash: 'dev&auto=fire&bots=1&skill=0&q=low' } : name === 'perf' ? { hash: 'dev&auto=fire&bots=fill6&skill=2&q=high' } : {});
}
