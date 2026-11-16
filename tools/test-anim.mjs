// Headless check of the fighter animation tables (fighter.js): every act the moves need has an animation, every
// procedural pose runs over its whole length without NaN, every strike lands in front at the contact moment, nothing
// tilts past the limits of docs/ROUND3.md section 1, and the danda reaches (pose targets; the in-browser check with the
// real skeleton is window.demo.measure in char-demo.html and model.propPos).
import './stubs.mjs';
import assert from 'node:assert/strict';
import { ACTS, PROC, mkPose, TILT, LOOKS, RIDE_SEAT, actH, PAIR, LIFT, COLLAR, NECK_OK, finKey, pairWeights, hangShift, groundShift, gripPoint, CHOREO } from '../public/js/fighter.js';
import { FIN_BEAT, finKeyT } from '../public/js/vfx.js';
import { CINE_SHOTS, createCine } from '../public/js/cine.js';
import { raycast } from '../public/js/physics.js';
import { EL, MELEE, ELEMENTS } from '../public/js/elements.js';

const ELS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
const NEW = 'mkick upper airkick lunge ppalm grab hold hurl gslam held thrown fly hover mantle dive whirl buff fan whip kfront ksweep kaxe kside'.split(' ');
const R3 = 'blink staffL staffR staffSpin noose bow drain ride'.split(' ');          // round 3 (ROUND3.md section 3)
// round 4 (ROUND4.md sections 2-5): combos, the ender, the awakening, the finishers, the emotes; plus every act elements.js names
const R4 = 'breaker launcher smash1 smash2 flurry airjab airjab2 airstrike meteor ramH sig signature awaken finA finV em_pranam em_dhyana em_shankha em_sign'.split(' ');
const DATA = [...MELEE.map((m) => m.act), ...ELEMENTS.flatMap((el) => [EL[el].combo?.sig?.act, EL[el].rage?.act, ...(EL[el].emotes || []).map((e) => e.act)])].filter(Boolean);
for (const a of [...NEW, ...R3, ...R4, ...DATA]) {
  assert.ok(ACTS[a], `act ${a} has an animation`); assert.ok(a.length <= (R3.includes(a) || NEW.includes(a) ? 12 : 16), `${a} fits the snapshot`);
  assert.ok(ACTS[a].clip, `${a} has a base clip`); if (ACTS[a].proc) assert.ok(PROC[ACTS[a].proc], `${a} pose function exists`);
}
for (const el of ELS) { const L = LOOKS[el]; assert.ok(L && L.deity && L.skin && L.cloth && L.body, `LOOKS.${el} complete`); }
assert.ok(LOOKS.storm.prop && LOOKS.shade.prop && LOOKS.shade.prop.tip > 1, 'Indra and Yama hold a prop');
// the limits are the design's
assert.ok(TILT.aim <= .2 && TILT.fly <= .35 && TILT.flyFast <= .5 && TILT.bank <= .15 && TILT.run <= .08 && TILT.react <= .5, 'tilt limits as designed');
for (const [a, d] of Object.entries(ACTS)) if (d.proc && d.H && d.len) for (const el of ELS) assert.ok(actH(d, el) < d.len, `${a}: contact before rest`);

let n = 0;
const worst = { rx: 0, rz: 0, sp: 0, sr: 0 };
for (const el of ELS) for (const [a, d] of Object.entries(ACTS)) for (const fk of a === 'finV' ? [0, 1, 2, 3, 4, 5] : [0]) {
  if (!d.proc) continue;
  // a fast forward flight (12 m/s), banking hard: the case that tilted most
  const c = { k: 1.02, el, fk, s: { vx: 3, vy: 2, vz: 12, grounded: false }, H: actH(d, el), time: .7, dt: 1 / 60, yr: 2.5, tum: -2, frx: 0, frz: 0, facing: 0, pin: [1, 2, 3, 4, 5, 6] };
  for (let t = 0; t <= (d.len || 1) + .2; t += .01) {
    const P = mkPose(); PROC[d.proc](P, t, c); c.time += .01;
    for (const [k, v] of Object.entries(P)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${el} ${a} t=${t.toFixed(2)} ${k}`);
    for (const l of P.l) for (const k of ['w', 'x', 'y', 'z', 'px', 'py', 'pz']) assert.ok(Number.isFinite(l[k]), `${el} ${a} limb ${k}`);
    // tilt: whole-body pitch / roll and spine lean (the thrown tumble is a tumble; whirl's spin is about the vertical)
    if (d.proc !== 'thrown' && !d.lie) {          // lie: a finisher story lays the victim down
      const pitchMax = d.proc === 'fly' ? (el === 'fire' || el === 'wind' ? TILT.flyFast : TILT.fly) : TILT.body, rollMax = d.proc === 'fly' || d.proc === 'hover' ? TILT.bank : TILT.body;
      assert.ok(Math.abs(P.rx) <= pitchMax + 1e-6, `${el} ${a} t=${t.toFixed(2)}: body pitch ${P.rx.toFixed(3)} > ${pitchMax}`);
      assert.ok(Math.abs(P.rz) <= rollMax + 1e-6, `${el} ${a} t=${t.toFixed(2)}: body roll ${P.rz.toFixed(3)} > ${rollMax}`);
      assert.ok(Math.abs(P.sp) <= TILT.spine + 1e-6 && Math.abs(P.sr) <= TILT.spine + 1e-6, `${el} ${a} t=${t.toFixed(2)}: spine lean ${P.sp.toFixed(3)} / ${P.sr.toFixed(3)}`);
      worst.rx = Math.max(worst.rx, Math.abs(P.rx)); worst.rz = Math.max(worst.rz, Math.abs(P.rz)); worst.sp = Math.max(worst.sp, Math.abs(P.sp)); worst.sr = Math.max(worst.sr, Math.abs(P.sr));
    }
    n++;
  }
  if (d.strike && actH(d, el)) {                     // at the contact moment the striking limb's target is in front, at strike height
    const P = mkPose(); PROC[d.proc](P, actH(d, el), c); const l = P.l[d.strike[0] * 2 + d.strike[1]];
    const lz = l.z + (l.f === 1 ? P.oz : 0), ly = l.y + (l.f === 1 ? P.oy : 0);     // body-frame targets go with the step / crouch
    assert.ok(l.w > .9 && lz > .3, `${el} ${a}: strike target in front (z ${lz.toFixed(2)})`);
    const LOW = { airkick: [-9, .6], ksweep: [-9, .4], kfront: [.8, 9], kaxe: [.5, 9], kside: [.8, 9] }[a] || [1.1, 9];      // each blow's own strike height (the round 8 kicks: front kick at the belly, sweep at the ankle)
    assert.ok(ly > LOW[0] && ly < LOW[1], `${el} ${a}: strike height (y ${ly.toFixed(2)})`);
    if (d.prop) {                                    // the danda, both hands on it, points ahead and its tip reaches about 2.6 m
      assert.ok(P.g.w > .9 && P.g.z > .8, `${a}: staff points forward (${P.g.z.toFixed(2)})`); assert.ok(P.two > .5, `${a}: two-handed`);
      const tip = l.z + P.g.z * 1.1 * c.k;             // regalia holds the 1.7 m danda a third of the way up: 1.13 m past the fist
      assert.ok(tip > 2.2 * c.k, `${a}: staff tip reaches ${tip.toFixed(2)} m`);
    }
  }
}
// riding: the seat is raised, both knees out round the mount's barrel
{ const P = mkPose(); PROC.ride(P, .3, { k: 1, el: 'shade', time: 0 }); assert.ok(P.oy > RIDE_SEAT * .8 && P.l[2].x > .2 && P.l[3].x < -.2, 'ride: seated astride'); }
// ---- round 4 finishers: the two bodies meet. The sim stands the victim 1.25 m in front, facing the attacker; a hand target
// in the attacker's frame (f 0) must reach the victim's body where the story says, at the beat the story says.
const GAP = 1.25, pose = (act, el, fk, t) => { const P = mkPose(); PROC[ACTS[act].proc](P, t, { k: 1, el, fk, time: t, dt: 1 / 60, H: 0 }); return P; };
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
for (const el of ELS) {
  const F = EL[el].finisher, fk = ELEMENTS.indexOf(el); assert.ok(F && F.dur >= 3 && F.dur <= 3.4 && F.hit > 0 && F.hit < F.dur, `${el}: finisher data`);
  // the victim's body point (x, y up, z forward in his frame) seen from the attacker: z flips round the gap
  const vp = (V, x, y, z) => [-(x + V.ox), y + V.oy, GAP - (z + V.oz)];
  const at = (u) => u * F.hit;                       // a fraction of the way to the knock-out, in game seconds
  const A = (t) => pose('finA', el, 0, t), V = (t) => pose('finV', 'fire', fk, t);
  const hand = (P, i) => [P.l[i].x, P.l[i].y, P.l[i].z];
  if (el === 'fire') { for (const u of [.2, .5]) { const a = A(at(u)), v = V(at(u)); const d = near(hand(a, 1), vp(v, 0, 1.47, .1)); assert.ok(d < .2, `Agni's hand on the throat at ${at(u).toFixed(2)} s (${d.toFixed(2)} m)`); } }
  if (el === 'storm') { const t = F.hit, a = A(t), v = V(t), tip = hand(a, 1).map((x, i) => x + [a.g.x, a.g.y, a.g.z][i] * .24); const d = near(tip, vp(v, 0, 1.2, .12)); assert.ok(d < .45, `the vajra toward the chest at the hit (${d.toFixed(2)} m; the pair constraint pins the tip, PAIR.storm.tip)`); }
  if (el === 'shade') { const a = A(at(.25)); assert.ok(a.l[0].z > .55 && a.open > .5, 'Yama casts the noose toward the foe'); }
  if (el === 'water' || el === 'earth') { const a = A(at(.5)); assert.ok(a.l[0].z > .3 && a.l[1].z > .3, `${el}: both hands toward the foe`); }
  // the victim ends defeated: down on the knees, sunk or laid down, never standing; the attacker ends on his feet
  const vEnd = V(F.dur), aEnd = A(F.dur); assert.ok(vEnd.oy < -.3, `${el}: the victim ends down (oy ${vEnd.oy.toFixed(2)})`); assert.ok(Math.abs(aEnd.oy) < .1, `${el}: the attacker ends standing`);
  // the victim is still on his feet or held before the knock-out's build-up (no early collapse)
  assert.ok(V(at(.1)).oy > -.1, `${el}: the victim is standing at the seizing`);
}
// emotes end where the game's data says (dur) and the dhyana floats
{ const P = mkPose(); PROC.em_dhyana(P, 2, { k: 1, el: 'fire', time: 2 }); assert.ok(P.oy > .3 && P.l[2].y > .7, 'dhyana: seated in the air'); }
// riding: the seat height from s.seat (Airavata's back is higher and broader than the buffalo's)
{ const a = mkPose(), b = mkPose(); PROC.ride(a, .3, { k: 1, el: 'storm', time: 0, seat: 2.6 }); PROC.ride(b, .3, { k: 1, el: 'shade', time: 0, seat: 1.3 });
  assert.ok(a.oy > b.oy + 1 && a.l[2].x > b.l[2].x, 'ride: the elephant seat is higher and wider'); }
// ---- round 6: the pair constraint as pure math (fighter.js PAIR, pairWeights, hangShift, groundShift, gripPoint)
{
  // the bodies' key time and the vfx's key time are the same stretch, so a sphere vanishes when the body drops
  for (const el of ELS) {
    assert.deepEqual(FIN_BEAT[el], CHOREO.finA[el].beat, `${el}: vfx FIN_BEAT matches the choreography's beats`);
    assert.deepEqual(CHOREO.finV[el].beat, CHOREO.finA[el].beat, `${el}: attacker and victim share the beats`);
    const F = EL[el].finisher;
    for (let t = 0; t <= F.dur; t += .05) assert.ok(Math.abs(finKey(t, el) - finKeyT(t, el)) < 1e-9, `${el}: key time at ${t.toFixed(2)}`);
    assert.ok(Math.abs(finKey(F.hit, el) - CHOREO.finA[el].beat[0]) < 1e-9 && Math.abs(finKey(F.dur, el) - CHOREO.finA[el].beat[1]) < 1e-9, `${el}: the knock-out and the end land on the beats`);
  }
  const step = (spec, from, to) => { const out = []; for (let t = from; t <= to + 1e-9; t += .02) out.push([t, pairWeights(spec, t)]); return out; };
  // a throat grip: reach -> hang with no gap (some weight always joins hand and neck), never both pinned (no loop), released by the end
  for (const el of ['fire', 'hold']) {
    const S = PAIR[el]; assert.ok(S.hand === 1 && S.to === 'throat' && S.hang, `${el}: a one-handed throat grip that carries the victim`);
    if (el === 'fire') {
      for (const [t, W] of step(S, S.reach[1], S.hang[2])) { assert.ok(W.reach + W.hang > .95, `fire ${t.toFixed(2)}: hand and neck joined (${(W.reach + W.hang).toFixed(2)})`); assert.ok(W.reach * W.hang < .26, 'never both pinned'); }
      const end = pairWeights(S, 3); assert.ok(end.hang === 0 && end.reach === 0 && end.ground === 1, 'fire: let go, then the floor carries him');
    }
  }
  // supported windows: the victim is off the floor only while a hand, the sphere or the cyclone holds him
  for (const el of ELS) for (const [t, W] of step(PAIR[el], 0, 3.4)) assert.ok(Math.abs(W.ground + Math.max(W.hang, W.carry) - 1) < 1e-9, `${el} ${t.toFixed(2)}: grounded unless supported`);
  assert.ok(PAIR.water.carry && PAIR.wind.carry && PAIR.earth.sink && PAIR.storm.tip, 'the sphere, the cyclone, the burial and the vajra are declared');
  // hangShift: brings the neck to the grip, never lifts the root more than LIFT, never drags more than .8 m sideways
  const o = {}, n = { x: 0, y: 1.6, z: 1.25 };
  hangShift(n, { x: 0, y: 1.75, z: .85 }, 0, 0, 1, o); assert.ok(Math.abs(o.y - .15) < 1e-9 && Math.abs(o.z + .4) < 1e-9 && o.x === 0, 'hang: neck onto the grip');
  hangShift(n, { x: 0, y: 2.6, z: 1.25 }, 0, 0, 1, o); assert.ok(Math.abs(o.y - LIFT) < 1e-9, `hang: a lift clamps at LIFT (${o.y})`);
  hangShift(n, { x: 0, y: 2.6, z: 1.25 }, .3, 0, 1, o); assert.ok(Math.abs(o.y - (LIFT - .3)) < 1e-9, 'hang: the lift counts what the root already rose');
  hangShift(n, { x: 3, y: 1.6, z: 1.25 }, 0, 0, 1, o); assert.ok(Math.abs(Math.hypot(o.x, o.z) - .8) < 1e-9, 'hang: at most .8 m sideways');
  hangShift(n, { x: 0, y: 1.7, z: 1.05 }, 0, 0, .5, o); assert.ok(Math.abs(o.y - .05) < 1e-9 && Math.abs(o.z + .1) < 1e-9, 'hang: weighted');
  // groundShift: an unsupported body rests on the floor (down when hovering, up when sunk); the burial only ever goes down
  assert.ok(groundShift(.2, 0) === -.2 && groundShift(-.1, 0) === .1 && groundShift(.2, 1) === -.2 && groundShift(-.5, 1) === 0, 'ground: rests on the floor; the earth only takes');
  // gripPoint: the throat just in front of the neck, toward the attacker, COLLAR out; the face point in front of the head
  const Q = { neck: { x: 0, y: 1.6, z: 1.25 }, head: { x: 0, y: 1.72, z: 1.25 }, yaw: Math.PI }, g = {};
  gripPoint(Q, 'throat', 0, 0, g); assert.ok(Math.abs(g.z - (1.25 - COLLAR)) < 1e-9 && Math.abs(g.y - 1.59) < 1e-9, 'grip: the front of the throat');
  assert.ok(COLLAR < NECK_OK, 'a hand on the throat counts as contact');
  gripPoint(Q, 'face', 0, 0, g); assert.ok(g.z < 1.25 && g.z > .8 && g.y > 1.7, 'grip: a hand in front of the mouth');
}
// ---- the cinema (cine.js): at a finisher's contact beat the camera is never behind the attacker's body, and it sees the
// victim's face side as well as the attacker's (shots are in the attacker's frame: [side, up, back]; the victim at back -1.25)
{
  const CON = { fire: [.4, 1.9], water: [.5, 2.1], earth: [.4, 2.0], wind: [.4, 1.6], storm: [1.6, 2.3], shade: [.6, 2.4] };
  for (const el of ELS) {
    const L = CINE_SHOTS[el], [c0, c1] = CON[el], k = L.dur / EL[el].finisher.dur;
    for (let gt = c0; gt <= c1; gt += .1) {
      const ts = gt * k, s = L.shots.find((q) => ts < q.t1) || L.shots[L.shots.length - 1], u = Math.max(0, Math.min(1, (ts - s.t0) / (s.t1 - s.t0))), e = u * u * (3 - 2 * u);
      const P = s.from.map((v, i) => v + (s.to[i] - v) * e), T = s.look.map((v, i) => v + (s.look2[i] - v) * e);
      // the attacker's torso: a vertical segment at the origin, radius .3, from .9 to 1.7 m; the line of sight to the victim's
      // neck (or, for the burial, where he goes down) must clear it, and the look point must not turn away from the pair
      const N = [0, el === 'earth' ? .5 : 1.4, -1.25], d = N.map((v, i) => v - P[i]), len = Math.hypot(...d); let clear = true;
      const fw = T.map((v, i) => v - P[i]), cosv = (fw[0] * d[0] + fw[1] * d[1] + fw[2] * d[2]) / (Math.hypot(...fw) * len) || 0;
      assert.ok(cosv > Math.cos(28 * Math.PI / 180), `${el} ${gt.toFixed(1)} s: the victim is in the frame (${(Math.acos(cosv) * 180 / Math.PI).toFixed(0)} deg off the look)`);
      for (let j = 1; j < 40; j++) { const p = P.map((v, i) => v + d[i] * j / 40); if (Math.hypot(p[0], p[2]) < .3 && p[1] > .9 && p[1] < 1.7) clear = false; }
      assert.ok(clear, `${el} ${gt.toFixed(1)} s: the attacker's body does not hide the victim (camera ${P.map((v) => v.toFixed(1))})`);
      // the camera is not behind the attacker (back > 0.6 with |side| < 1) and not behind the victim (back < -1.85 with |side| < 1)
      assert.ok(!(P[2] > .6 && Math.abs(P[0]) < 1) && !(P[2] < -1.85 && Math.abs(P[0]) < 1), `${el} ${gt.toFixed(1)} s: both faces in view (camera ${P.map((v) => v.toFixed(1))})`);
      assert.ok(len > .8, `${el}: the camera is not inside the pair`);
    }
  }
}
// ---- the cine camera keeps clear of a prop beside the lens (r6 final): a box .3-.7 m to the side of where the camera would sit,
// missed by the centre line from the subject, must still pull the camera in, and the camera never ends inside it
{
  const mkCam = () => ({ fov: 50, position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, lookAt(x, y, z) { this.L = [x, y, z]; }, updateProjectionMatrix() {} });
  const A = { el: 'fire', b: { x: 0, y: 0, z: 0 }, yaw: 0 }, B = { el: 'wind', b: { x: 0, y: 0, z: 1.25 } }, arena = { colliders: [] };
  const run = () => { const c = createCine({ fighters: [A, B], arena }), cam = mkCam(); c.play('finisher', A, B); c.update(.05, cam); return cam; };
  const c0 = run(), P = c0.position, L = c0.L, dx = P.x - L[0], dz = P.z - L[2], h = Math.hypot(dx, dz), ux = dx / h, uz = dz / h, sx = -uz, sz = ux;
  const d0 = Math.hypot(P.x - L[0], P.y - L[1], P.z - L[2]), bx = P.x + sx * .5 - ux * .35, bz = P.z + sz * .5 - uz * .35;
  const box = { x0: bx - .2, x1: bx + .2, y0: P.y - .6, y1: P.y + .6, z0: bz - .2, z1: bz + .2 };
  arena.colliders.push(box);
  assert.ok(!raycast(arena.colliders, L[0], L[1], L[2], dx / d0, (P.y - L[1]) / d0, dz / d0, d0), 'the test box is off the centre line');
  const c1 = run(), Q = c1.position, d1 = Math.hypot(Q.x - L[0], Q.y - L[1], Q.z - L[2]);
  assert.ok(d1 < d0 - .3, `cine: a prop beside the lens pulls the camera in (${d0.toFixed(2)} -> ${d1.toFixed(2)} m)`);
  assert.ok(!(Q.x > box.x0 && Q.x < box.x1 && Q.y > box.y0 && Q.y < box.y1 && Q.z > box.z0 && Q.z < box.z1), 'cine: the camera is never inside the prop');
}
console.log('ok - pair constraint: grips join hand and neck, lifts clamp at LIFT, unsupported victims rest on the floor, vfx key time = pose key time; cine contact beats keep both faces in view');
console.log(`ok - ${R4.length} round 4 acts (+ ${DATA.length} named in elements.js) for six devas; finisher hands meet the foe; victims end defeated`);
console.log(`ok - ${NEW.length + R3.length} acts animated for ${ELS.length} devas, ${n} pose samples finite, strikes land in front, the danda reaches`);
console.log(`ok - tilt within limits: worst body pitch ${worst.rx.toFixed(2)}, roll ${worst.rz.toFixed(2)}, spine ${worst.sp.toFixed(2)} / ${worst.sr.toFixed(2)} rad`);
console.log('ALL ANIM TESTS PASSED');
