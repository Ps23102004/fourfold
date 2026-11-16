// Keyboard, mouse and gamepad. Everything ends up in one small "input struct" (see docs/CONTRACT.md):
// the same struct a bot writes, so the controller never knows which device (or mind) is driving.
export const keys = {}, pressed = {}, mouse = { dx: 0, dy: 0, wheel: 0, locked: false, b0: false, b1: false, b2: false, b3: false };
export const pad = { on: false, lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, b: [] };
const padPrev = [];
const dead = (v) => (Math.abs(v) < .16 ? 0 : (v - Math.sign(v) * .16) / .84);

export function initInput(canvas) {
  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (!keys[e.code]) pressed[e.code] = true;
    keys[e.code] = true;
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.b0 = mouse.b1 = mouse.b2 = mouse.b3 = false; });
  canvas.addEventListener('mousedown', (e) => {
    if (!mouse.locked) { canvas.requestPointerLock?.(); return; }
    if (e.button === 0) mouse.b0 = true; else if (e.button === 1) { mouse.b1 = true; e.preventDefault && e.preventDefault(); } else if (e.button === 2) mouse.b2 = true; else if (e.button === 3) { mouse.b3 = true; e.preventDefault(); }
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) mouse.b0 = false; else if (e.button === 1) mouse.b1 = false; else if (e.button === 2) mouse.b2 = false; else if (e.button === 3) mouse.b3 = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => { mouse.locked = document.pointerLockElement === canvas; if (!mouse.locked) mouse.b0 = mouse.b1 = mouse.b2 = false; });
  addEventListener('mousemove', (e) => { if (mouse.locked) { mouse.dx += e.movementX; mouse.dy += e.movementY; } });
  addEventListener('wheel', (e) => { mouse.wheel += e.deltaY; }, { passive: true });
}

// a trigger's pull 0..1. Some mappings report the triggers as plain buttons (pressed, value 0): then pressed is a full pull
const trig = (x) => (!x ? 0 : x.value > 0 ? x.value : x.pressed ? 1 : 0);
function firstPad() {
  const list = navigator.getGamepads ? navigator.getGamepads() : [];
  for (let i = 0; i < list.length; i++) if (list[i] && list[i].connected) return list[i];
  return null;
}
// once per frame, before anything reads the input. Standard layout: 0 cross, 1 circle, 2 square, 3 triangle,
// 4 L1, 5 R1, 6 L2, 7 R2, 8 share, 9 options, 10 L3, 11 R3, 12 up 13 down 14 left 15 right (d-pad), 16 home, 17 touchpad.
export function pollPad() {
  const g = firstPad();
  if (!g) { if (pad.on) { pad.on = false; pad.lx = pad.ly = pad.rx = pad.ry = pad.l2 = pad.r2 = 0; pad.b.length = 0; } return; }
  pad.on = true;
  pad.lx = dead(g.axes[0] || 0); pad.ly = dead(g.axes[1] || 0); pad.rx = dead(g.axes[2] || 0); pad.ry = dead(g.axes[3] || 0);
  pad.l2 = trig(g.buttons[6]); pad.r2 = trig(g.buttons[7]);
  for (let i = 0; i < 18; i++) {
    const down = !!(g.buttons[i] && g.buttons[i].pressed); pad.b[i] = down;
    if (down && !padPrev[i]) { if (i === 9) pressed.Escape = true; if (i === 16) pressed.Tab = true; if (i === 0) pressed.PadCross = true; }
    padPrev[i] = down;
  }
}
export function rumble(strength, ms) {          // DualSense rumble where the browser supports it
  const g = pad.on && firstPad();
  try { g && g.vibrationActuator && g.vibrationActuator.playEffect && g.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * .6 }).catch(() => {}); } catch { /* optional */ }
}
export function endFrame() { for (const k in pressed) pressed[k] = false; mouse.dx = mouse.dy = mouse.wheel = 0; }

// Look deltas for this frame (radians): mouse plus right stick.
// aiming (L2, Z, middle mouse) slows it, so a small target can be held under the crosshair
export function lookDelta(dt, out, aiming = false) {
  const k = aiming ? .55 : 1;
  out.x = (mouse.dx * .0024 + pad.rx * 3.1 * dt) * k; out.y = (mouse.dy * .0021 + pad.ry * 2.0 * dt) * k; return out;
}
// L3 + R3 (Wrath, ROUND4.md section 3): both down within CHORD s of each other. While the chord is held neither grabs nor
// guards; L3 alone grabs (R3 alone guards) once held past CHORD, and a quicker tap still grabs (guards) on its release.
export const CHORD = .12;
let l3 = -1, r3 = -1, chord = false, wheel = false, wheelN = -1;
// The pad follows the console standard (docs/CONTROLS.md): Square light weapon blow, Triangle heavy (held: charged), Circle dodge, Cross jump
// (held in the air: fly), L2 aim, R2 shoot (the bow's arrows, everyone else's power bolts; held: the charged shot), R1 casts the chosen power,
// L1 picks the next one (a tap), L1 + R1 the ultimate, the d-pad the techniques, L3 + R3 wrath. Q / E / F / R stay direct on the keyboard.
export const PSEL = ['shape', 'move', 'special'];
export const padSel = { i: 0 };      // which power R1 casts (the HUD marks it); L1 tapped alone moves it on
let l1T = -1, l1Used = false;
// Fill the fighter's input struct from the devices. yaw/pitch are owned by the camera code and passed in.
export function fillInput(inp, yaw, pitch, now = performance.now() / 1000) {
  const x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + pad.lx, z = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0) + pad.ly, l = Math.hypot(x, z);
  inp.mx = l > 1 ? x / l : x; inp.mz = l > 1 ? z / l : z; inp.yaw = yaw; inp.pitch = pitch;
  const b = pad.b, L3 = !!b[10], R3 = !!b[11];
  const tapG = !L3 && l3 >= 0 && !chord && now - l3 < CHORD, tapD = !R3 && r3 >= 0 && !chord && now - r3 < CHORD;
  l3 = L3 ? (l3 < 0 ? now : l3) : -1; r3 = R3 ? (r3 < 0 ? now : r3) : -1;
  if (l3 >= 0 && r3 >= 0 && Math.abs(l3 - r3) <= CHORD) chord = true; else if (l3 < 0 && r3 < 0) chord = false;
  inp.jump = !!(keys.Space || b[0]); inp.dash = !!(keys.ShiftLeft || keys.ShiftRight || b[1]);
  inp.kick = !!keys.KeyX || mouse.b3 || !!b[8];      // Kick: X, the mouse's back button, the pad's Share (ROUND8 section 2)
  // the weapon and the aim: the left mouse (J) is the light blow, or the shot while Z / the middle mouse aims; the right mouse (K) the heavy blow
  const aimK = !!keys.KeyZ || mouse.b1, lmb = mouse.b0 || !!keys.KeyJ;
  inp.aim = aimK || pad.l2 > .35; inp.pad = pad.on;
  inp.light = (lmb && !aimK) || !!b[2]; inp.strong = mouse.b2 || !!keys.KeyK || !!b[3]; inp.fire = (lmb && aimK) || pad.r2 > .35;
  inp.primary = inp.heavy = false;      // the bots' strike and heavy (melee or ranged by range); people have the buttons above
  // R1 casts the chosen power; L1 tapped alone picks the next, L1 held with R1 is the ultimate
  const L1 = !!b[4], R1 = !!b[5];
  if (L1 && l1T < 0) { l1T = now; l1Used = false; }
  if (L1 && R1) l1Used = true;
  if (!L1 && l1T >= 0) { if (!l1Used) padSel.i = (padSel.i + 1) % PSEL.length; l1T = -1; }
  const sel = PSEL[padSel.i], r1p = R1 && !L1;
  inp.shape = !!keys.KeyQ || (r1p && sel === 'shape'); inp.move = !!keys.KeyE || (r1p && sel === 'move'); inp.special = !!keys.KeyF || (r1p && sel === 'special');
  inp.ult = !!keys.KeyR || (L1 && R1); inp.sel = sel;
  inp.guard = !!keys.KeyC || (!chord && r3 >= 0 && now - r3 >= CHORD) || tapD;
  inp.rage = !!keys.KeyV || chord;
  // techniques on 1-4 and the d-pad (up, right, down, left: the four points of the cross, clockwise); grab on G / L3
  inp.t1 = !!(keys.Digit1 || b[12]); inp.t2 = !!(keys.Digit2 || b[15]); inp.t3 = !!(keys.Digit3 || b[13]); inp.t4 = !!(keys.Digit4 || b[14]);
  inp.grab = !!keys.KeyG || (!chord && l3 >= 0 && now - l3 >= CHORD) || tapG;
  // the emote wheel: held T / touchpad opens it; 1..4 or the d-pad pick, or the stick / WASD pointing up, right, down, left.
  // While it is open he stands still and the techniques do not fire; on release the controller plays inp.emoteN (-1: the first)
  const em = !!(keys.KeyT || b[17]);
  if (em && !wheel) wheelN = -1;
  wheel = em;
  if (wheel) {
    const d = [inp.t1, inp.t2, inp.t3, inp.t4].indexOf(true);
    if (d >= 0) wheelN = d; else if (l > .5) wheelN = Math.abs(x) > Math.abs(z) ? (x > 0 ? 1 : 3) : (z < 0 ? 0 : 2);
    inp.mx = inp.mz = 0; inp.t1 = inp.t2 = inp.t3 = inp.t4 = false;
  }
  inp.emote = wheel; inp.emoteN = wheelN;
  return inp;
}
// primary / heavy: the bots' Strike and Heavy (a blow with a foe in reach, else the ranged string / the charged power). light / strong / fire / aim:
// a person's weapon blows (never a shot), the shot (never a blow) and the aim (docs/CONTROLS.md). pad: the input came from a gamepad (aim assist strength)
export const newInput = () => ({ mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, dash: false, primary: false, kick: false, heavy: false, shape: false, move: false, special: false, ult: false, guard: false, emote: false,
  t1: false, t2: false, t3: false, t4: false, grab: false, rage: false, emoteN: -1, light: false, strong: false, fire: false, aim: false, pad: false, sel: 'shape' });
