// FOURFOLD - vfx.js (effects builder). Draws spells.js state: shots, constructs, zones, one-shot events,
// and fighter statuses. Reads only; never changes simulation state.
//
// Layout: everything is pooled and drawn in a fixed set of meshes made at start (about 30 draw calls in all).
//  - Immediate instanced groups (IG): rebuilt every frame from the live records (cores, constructs, decals...).
//  - Bill: camera-facing quads (particles, glows, flashes) in one instanced draw per system.
//  - PSys: retained particles (one system per element + smoke), simulated on the CPU, drawn through a Bill.
//  - Ribbon: one dynamic triangle buffer holding every trail (shots and dashing fighters).
//  - Lights: 6 PointLights always in the scene (count never changes, so no shader recompiles), given to
//    the brightest candidates each frame.
// Update path (no allocation): update, syncList, getRec, drawRec, drawShot*, drawConstruct, drawZone*,
// drawFighter, handleEvent, stepFlashes, stepDecals, stepDebris, pickLights, burst, trailAdd, and the
// methods of PSys/Bill/IG/Ribbon.
// Round 4 (docs/ROUND4.md sections 2-6, 9): wrath (the awakening, the standing aura, the realm answering), the combo
// blows and the six signature enders, the six finisher stories, the emotes, the mounts (mounts.js models in place of
// the old spirit geometry), and the destructible props' stages (destruct.onStage) and blasts (destruct.impulse).
import * as THREE from 'three';
import { bolt, branch, chain } from './lightning.js';
import { createMount } from './mounts.js';
import { EL as GAME_EL } from './elements.js';
import { WEAPONS, isFinisher } from './weapons.js';
import { buildWeapon } from './weapons-mesh.js';

const TAU = Math.PI * 2;
const TK = 14;                       // trail points per record
const PMAX = 65;                     // points of one lightning / rope polyline (lightning.js caps a bolt at 65)
const POWK = [1, 0.85, 1.2, 1.6];    // visual size by pow
const FIRE = col('#ff6a1c'), WATER = col('#2a9df4'), EARTH = col('#c9a15a'), WIND = col('#b8f2d8'), WHITE = [1, 1, 1];
const ICE = col('#bdf3ff'), STEAM = [0.82, 0.85, 0.88], DUSTC = [0.52, 0.4, 0.27], MUDC = [0.2, 0.12, 0.06];
const LAMP = [1, 0.58, 0.26], SOOT = [0.11, 0.09, 0.08], MIST = [0.72, 0.85, 0.97], FMIST = [0.8, 0.92, 1], WTRAIL = [0.35, 0.7, 1], DTRAIL = [0.55, 0.45, 0.32];
// decal types (shader branches)
const D_SCORCH = 0, D_SPLASH = 1, D_CRACK = 2, D_SCUFF = 3, D_HEAT = 4, D_MUD = 5, D_SLICK = 6, D_TELE = 7, D_RING = 8,
  D_CONE = 9, D_SWIRL = 10, D_FROST = 11, D_BURN = 12, D_GLOW = 13, D_SCAR = 14, D_SHOCK = 15, D_SHADOW = 16, D_WHEEL = 17, D_ROOT = 18, D_MANDALA = 19;
// round 4: the element order of a finisher's s.fk (elements.js ELEMENTS), the timed bursts of the awakening and the conch
const FKS = ['fire', 'water', 'earth', 'wind', 'storm', 'shade'];
const X_AWAKE = 9, X_SOUND = 10, LEAF = [0.3, 0.62, 0.2], PETAL = [1, 0.55, 0.75], SOUL = [1, 0.93, 0.72], GOLD = [1, 0.78, 0.32];
// a finisher's or an emote's numbers from the game data, with the fallback the story was made for
function finDur(el) { const F = GAME_EL[el] && GAME_EL[el].finisher; return F && F.dur > 0 ? F.dur : 3; }
function finHit(el) { const F = GAME_EL[el] && GAME_EL[el].finisher; return F && F.hit > 0 ? F.hit : 2.3; }
// the story's key times (fighter.js CH.finA[el].beat: the knock-out, the end): the bodies' keys are stretched so the knock-out
// lands on finisher.hit, so the finisher's visuals are timed in the same key time (a sphere must vanish when the body drops)
export const FIN_BEAT = { fire: [2.2, 3], water: [2.1, 3.2], earth: [2.05, 3], wind: [2.4, 3], storm: [1.9, 3], shade: [2.6, 3.4] };
export function finKeyT(t, el) { const B = FIN_BEAT[el], h = finHit(el), d = finDur(el); if (!B || !(d > h) || !(h > 0)) return t; return t < h ? t * B[0] / h : B[0] + (t - h) * (B[1] - B[0]) / (d - h); }
// Indra and Yama (docs/ROUND3.md section 3): lightning gold with a violet-white core; deep violet with crimson and bone-white
const STORM = col('#ffd84a'), SHADE = col('#7a3cff'), BOLTW = [0.92, 0.88, 1], CRIMSON = [0.9, 0.08, 0.22], BONE = [0.96, 0.92, 0.84],
  SHADEL = [0.55, 0.32, 1], WISP = [0.82, 0.78, 1], DARKV = [0.09, 0.03, 0.14], CLOUDG = [0.42, 0.44, 0.52], ROPE = [1, 0.62, 0.3];
const RAINBOW = [[1, 0.25, 0.2], [1, 0.62, 0.15], [1, 0.95, 0.3], [0.3, 1, 0.45], [0.3, 0.6, 1], [0.6, 0.35, 1]];
// arcs (the arc pool): lightning, a strike from the sky, the drain stream, the mirror's answer, a rainbow, a rope
const A_BOLT = 0, A_STRIKE = 1, A_DRAIN = 2, A_MIRROR = 3, A_RAINBOW = 4;
// timed bursts of Indra and Yama
const X_VERDICT = 7, X_DROP = 8;
const TEAL = [0.3, 0.92, 0.8], RIPC = [0.22, 0.34, 0.42], FEATH = [0.96, 0.95, 0.9];
// timed bursts of the techniques (tx pool)
const X_PILLAR = 1, X_SPIKE = 2, X_ERUPT = 3, X_IMPLODE = 4, X_FIRERING = 5, X_GUSTRING = 6;
// Stone Skin plates: lateral, height above the feet, forward, then size x, y, z
const PLATES = [0.25, 1.42, 0.02, 0.2, 0.13, 0.17, -0.25, 1.42, 0.02, 0.2, 0.13, 0.17, 0, 1.2, 0.17, 0.25, 0.22, 0.1, 0, 1.22, -0.17, 0.27, 0.24, 0.1,
  0.15, 0.6, 0.1, 0.12, 0.2, 0.11, -0.15, 0.6, 0.1, 0.12, 0.2, 0.11, 0, 0.95, 0.15, 0.22, 0.12, 0.09];

function col(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
// element colours, looked up by name; an element this file does not know yet gets a neutral pale light (never a crash)
const EL_COL = { fire: FIRE, water: WATER, earth: EARTH, wind: WIND, storm: col('#ffd84a'), shade: col('#7a3cff') }, NEUTRAL = [0.85, 0.86, 0.92];
function elc(el) { return (typeof el === 'string' && Object.prototype.hasOwnProperty.call(EL_COL, el)) ? EL_COL[el] : NEUTRAL; }
function num(v, d) { return Number.isFinite(v) ? v : d; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function rnd(a, b) { return a + Math.random() * (b - a); }
function str(v) { return typeof v === 'string' ? v : ''; }

// ---------------------------------------------------------------- shaders
const HEAD = /* glsl */`
uniform float uTime;
uniform sampler2D uNoise;   // tiling noise texture (makeNoiseTex): r, g fbm at two scales, b cell edges, a ridges
vec4 tnoise(vec2 p) { return texture2D(uNoise, p); }
// rising flame turbulence (p in noise tiles); 0..1. Two phases of one rising, domain-warped field are cross-faded,
// each warped more as it ages and swapped while it is faded out, so tongues form, stretch and tear apart as they
// climb instead of a pattern sliding up (contrast is restored after the blend, so it does not pulse)
float flameN(vec2 p, float t) {
  vec2 w = tnoise(p * 0.5 + vec2(0.13, -t * 0.35)).rg - 0.5;
  float f0 = fract(t * 0.45), f1 = fract(t * 0.45 + 0.5), m = abs(f0 * 2.0 - 1.0);
  vec2 q = p + vec2(0.0, -t);
  float a = mix(tnoise(q + w * (0.25 + 1.2 * f0)).r, tnoise(q + w * (0.25 + 1.2 * f1) + vec2(0.5, 0.31)).r, m);
  a = 0.5 + (a - 0.5) * inversesqrt(m * m + (1.0 - m) * (1.0 - m));
  float b = tnoise(p * 2.3 + w * 1.1 + vec2(0.41, -t * 1.9)).g;
  return clamp(a * 0.62 + b * 0.38, 0.0, 1.0);
}
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash13(i); float b = hash13(i + vec3(1.0, 0.0, 0.0));
  float c = hash13(i + vec3(0.0, 1.0, 0.0)); float d = hash13(i + vec3(1.0, 1.0, 0.0));
  float e = hash13(i + vec3(0.0, 0.0, 1.0)); float g = hash13(i + vec3(1.0, 0.0, 1.0));
  float h = hash13(i + vec3(0.0, 1.0, 1.0)); float k = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s / 0.875;
}
vec3 fireRamp(float h) {
  vec3 c = mix(vec3(0.5, 0.025, 0.008), vec3(1.0, 0.3, 0.03), smoothstep(0.08, 0.42, h));
  c = mix(c, vec3(1.0, 0.7, 0.26), smoothstep(0.42, 0.72, h));
  return mix(c, vec3(1.0, 0.9, 0.66), smoothstep(0.76, 1.0, h));
}
// fire as premultiplied colour + cover: hot parts emit and add, cool parts are dark sooty red that covers what is behind
// (that dark is what gives flames their tongues and pockets instead of a flat glow), and nothing passes ~1.5x white
vec4 fireShade(float heat, float dens) {
  float a = smoothstep(0.1, 0.3, heat) * dens;
  float emit = smoothstep(0.2, 0.85, heat);
  vec3 c = fireRamp(clamp(heat, 0.0, 1.0)) * (0.2 + 0.95 * emit);
  return vec4(c * a, a * (0.8 - 0.65 * emit));
}
`;

// camera-facing quads: soft dot (0), ring (1), smoke (2), flare (3), flame puff (4), spark (5), fire-lit smoke (6),
// droplet (7); w = shape + additive amount * 0.99
const BILL_VS = /* glsl */`
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec4 iPar;
varying vec2 vUv; varying vec4 vCol; varying float vShape; varying float vAdd; varying float vSeed;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vec2 v = (modelViewMatrix * vec4(iVel, 0.0)).xy;
  float sp = length(v);
  float st = iPar.y * sp;
  vec2 ax = vec2(-sin(iPar.z), cos(iPar.z));
  if (st > 0.0001) ax = v / max(sp, 0.0001);
  vec2 px = vec2(ax.y, -ax.x);
  mv.xy += px * position.x * iPar.x + ax * position.y * (iPar.x + st);
  gl_Position = projectionMatrix * mv;
  vUv = position.xy * 2.0;
  vCol = iCol;
  vShape = floor(iPar.w + 0.001);
  vAdd = clamp((iPar.w - vShape) * 1.02, 0.0, 1.0);
  vSeed = iPar.z;
}`;
const BILL_FS = /* glsl */`
varying vec2 vUv; varying vec4 vCol; varying float vShape; varying float vAdd; varying float vSeed;
void main() {
  float d = length(vUv);
  if (d >= 1.0) discard;
  float a = 0.0; vec3 c = vCol.rgb;
  if (vShape < 0.5) { a = pow(1.0 - d, 1.7); }
  else if (vShape < 1.5) { a = smoothstep(0.6, 0.86, d) * (1.0 - smoothstep(0.86, 1.0, d)); }
  else if (vShape < 2.5 || (vShape > 5.5 && vShape < 6.5)) {
    // billowing smoke: two noise layers drifting against each other; the fire-lit kind glows ember-red underneath
    vec2 q = vUv * 0.28 + vec2(vSeed * 0.31, vSeed * 0.17);
    float n = tnoise(q + vec2(uTime * 0.03, -uTime * 0.05)).r * 0.6 + tnoise(q * 2.1 - vec2(0.0, uTime * 0.09)).g * 0.4;
    a = 1.0 - smoothstep(0.15, 1.0, d + (n - 0.5) * 0.9); a *= a; c *= 0.6 + 0.6 * n;
    if (vShape > 5.5) { float lit = clamp(0.55 - vUv.y * 0.5, 0.0, 1.0); c += vec3(1.0, 0.34, 0.07) * lit * lit * (0.35 + 0.5 * n); }
  } else if (vShape < 3.5) {
    float x = abs(vUv.x); float y = abs(vUv.y);
    a = pow(1.0 - d, 3.0) * 1.5 + max(0.0, 1.0 - x * 10.0) * (1.0 - y) * 0.7 + max(0.0, 1.0 - y * 10.0) * (1.0 - x) * 0.7;
  } else if (vShape < 4.5) {
    // flame puff: a ball of licking fire, its own seed picks the turbulence; colour cools with age through vCol
    vec2 q = vUv * 0.42 + vec2(vSeed * 0.37, vSeed * 0.71);
    float n = flameN(q, uTime * 0.9 + vSeed);
    float heat = (1.0 - d) * 1.25 + (n - 0.5) * 1.3 + vUv.y * -0.18 - 0.12;
    vec4 f = fireShade(heat * (0.55 + 0.45 * vCol.a), vCol.a);
    gl_FragColor = vec4(f.rgb * (vCol.rgb * 0.5 + 0.5), f.a * (1.0 - vAdd * 0.5));
    return;
  } else if (vShape < 5.5) {
    // spark: a white-hot streak (the quad is stretched along its velocity by the vertex shader)
    float x = abs(vUv.x); float y = abs(vUv.y);
    a = (1.0 - smoothstep(0.0, 0.9, x)) * (1.0 - y * y);
    c = mix(c, vec3(1.0, 0.92, 0.75), pow(1.0 - x, 6.0) * 0.8) * 1.5;
  } else if (vShape < 7.5) {
    // droplet: a dark body with a bright rim and one sharp highlight, so spray reads as water and not as blue dots
    vec2 h = vUv - vec2(-0.32, 0.36);
    a = smoothstep(1.0, 0.8, d);
    c = c * (0.35 + 0.65 * smoothstep(0.4, 0.95, d)) + vec3(1.2) * smoothstep(0.32, 0.0, length(h));
  } else {
    // Yama's mark (shape eight): a ring with the danda through it and a crossbar, the sign of a judged soul (not a skull)
    float ring = smoothstep(0.1, 0.0, abs(d - 0.72));
    float staff = (1.0 - smoothstep(0.05, 0.11, abs(vUv.x))) * step(abs(vUv.y), 0.86);
    float bar = (1.0 - smoothstep(0.04, 0.1, abs(vUv.y - 0.22))) * step(abs(vUv.x), 0.42);
    float dot0 = smoothstep(0.2, 0.08, length(vUv - vec2(0.0, -0.3)));
    a = max(max(ring, staff), max(bar, dot0)) + pow(1.0 - d, 2.0) * 0.25;
    c = mix(c, vec3(1.0, 0.92, 0.85), max(staff, bar) * 0.55) * 1.3;
  }
  a *= vCol.a;
  gl_FragColor = vec4(c * a, a * (1.0 - vAdd));
}`;

// shared vertex for instanced meshes that need normal/view/object position
const INST_VS = (body) => /* glsl */`
attribute vec4 aP; attribute vec4 aC;
varying vec4 vP; varying vec4 vC; varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec2 vUv;
void main() {
  vec3 p = position; vec3 nrm = normal;
  ${body}
  vObj = p; vUv = uv; vP = aP; vC = aC;
  mat4 mm = modelMatrix * instanceMatrix;
  vec4 wp = mm * vec4(p, 1.0);
  vN = normalize(mat3(mm) * nrm);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const INST_FS_HEAD = /* glsl */`
varying vec4 vP; varying vec4 vC; varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec2 vUv;
`;

// fire tongue: sphere, tail along local +z. aP: seed, stretch, taper, heat. aC.a: intensity
const FIRE_VS = INST_VS(/* glsl */`
  float t = clamp(p.z, 0.0, 1.0);
  float w = vnoise(vec3(p.xy * 2.0, uTime * 5.0 + aP.x * 13.0)) - 0.5;
  float w2 = vnoise(vec3(p.yx * 2.0 + 4.0, uTime * 5.0 + aP.x * 7.0)) - 0.5;
  p.xy *= 1.0 - aP.z * t;
  p.x += w * 0.45 * t; p.y += w2 * 0.45 * t;
  p.z += t * t * aP.y;
  p += nrm * (vnoise(p * 3.0 + vec3(0.0, 0.0, uTime * 6.0)) - 0.5) * 0.18;`);
const FIRE_FS = INST_FS_HEAD + /* glsl */`
void main() {
  // turbulence scrolls down the tail (local +z); hot white core where the body faces the eye, ragged dark-red
  // tongues with a bright rim at the edge of each tongue toward the tail
  float tail = clamp(vObj.z / (1.0 + vP.y), 0.0, 1.0);
  float facing = abs(dot(normalize(vN), normalize(vV)));
  vec2 p = vec2(vObj.x * 0.55 + vObj.y * 0.4 + vP.x * 0.29, vObj.z * 0.42);
  float n = flameN(p, uTime * 2.4 + vP.x);
  // a deeper layer seen through the first (shifted against the view): the body reads as a volume, not a painted shell
  vec3 Vn = normalize(vV);
  float n2 = flameN(p * 0.8 + Vn.xy * 0.12 + 0.37, uTime * 2.0 + vP.x * 1.7);
  n = mix(n, max(n, n2), 0.5 * facing);
  float heat = facing * (1.15 - tail * 0.95) + (n - 0.5) * 1.25 - tail * 0.18 + pow(facing, 6.0) * (1.0 - tail) * 0.25;
  heat = heat * vP.w;
  heat += (1.0 - smoothstep(0.0, 0.05, abs(heat - 0.33))) * 0.25;
  vec4 f = fireShade(heat, vC.a);
  gl_FragColor = vec4(f.rgb * vC.rgb * 1.25, f.a);
}`;

// water: orb (mode 0), column (1), wave (2). aP: seed, wobble, unused, mode
const WATER_VS = INST_VS(/* glsl */`
  if (aP.w < 0.5) {
    p += nrm * (vnoise(p * 2.0 + vec3(uTime * 3.0, aP.x * 9.0, 0.0)) - 0.5) * 0.22 * aP.y;
  } else if (aP.w < 1.5) {
    float s = vnoise(vec3(p.x * 2.0, p.y * 3.0 - uTime * 4.0, p.z * 2.0 + aP.x * 5.0));
    p.xz *= 0.85 + 0.35 * s + 0.25 * smoothstep(0.75, 1.0, p.y);
  } else {
    p.z += (vnoise(vec3(p.x * 3.0, p.y * 2.0 - uTime * 1.5, aP.x * 3.0)) - 0.5) * 0.25;
    p.y *= 1.0 - 0.85 * pow(clamp(abs(p.x * 2.0), 0.0, 1.0), 4.0);
  }`);
const WATER_FS = INST_FS_HEAD + /* glsl */`
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(vV);
  if (!gl_FrontFacing) N = -N;
  float nv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(1.0 - nv, 3.0);
  vec3 c = mix(vec3(0.03, 0.3, 0.8), vec3(0.008, 0.06, 0.2), nv * 0.7);
  vec3 L = normalize(vec3(0.4, 0.8, 0.35));
  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 48.0);
  vec3 q = vObj * 2.4 + vec3(0.0, 0.0, -uTime * 2.5) + vP.x * 3.0;
  if (vP.w > 0.5 && vP.w < 1.5) q = vec3(vObj.x * 3.0, vObj.y * 1.5 - uTime * 4.0, vObj.z * 3.0 + vP.x);
  if (vP.w > 1.5) q = vec3(vUv.x * 18.0, vUv.y * 4.0 - uTime * 1.8, vP.x);
  float n = tnoise(q.xy * 0.35 + q.z * 0.13).r * 0.6 + tnoise(q.yz * 0.5 + 0.3).g * 0.4;
  // two cell webs drifting against each other: soft moving caustics instead of one hard crackle pattern
  float cell = (tnoise(q.xy * 0.42 + vec2(uTime * 0.05, q.z * 0.11)).b + tnoise(q.yx * 0.33 - vec2(uTime * 0.04, 0.5)).b) * 0.5;
  float caust = smoothstep(0.58, 0.9, cell) * (0.5 + 0.5 * n) * 0.7;
  float foam = smoothstep(0.7, 0.86, n);      // thin streaks of foam, not blotches
  float a = clamp(0.8 + fres * 0.2, 0.0, 1.0);
  if (vP.w > 1.5) {
    foam = max(foam, smoothstep(0.72, 0.88, vUv.y + (n - 0.5) * 0.25));
    foam = max(foam, smoothstep(0.1, 0.0, vUv.y) * 0.8);
    a *= smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.42, 0.5, abs(vUv.x - 0.5)));
  }
  if (vP.w > 0.5 && vP.w < 1.5) foam = max(foam, smoothstep(0.8, 1.0, vUv.y));
  c = mix(c, vec3(0.8, 0.92, 1.0), foam * 0.85);
  c += caust * vec3(0.25, 0.65, 0.9) * (1.0 - foam);
  c += fres * vec3(0.3, 0.7, 1.0) * 1.2 + spec * vec3(1.5);
  // a refraction-like sliding highlight band: the body looks thick and moving, not painted
  c += vec3(0.5, 0.85, 1.0) * smoothstep(0.82, 0.98, tnoise(vec2(N.x * 0.35 + uTime * 0.04, N.y * 0.35 + vP.x)).r) * 0.6;
  a *= vC.a;
  gl_FragColor = vec4(c * a, a);
}`;

// ice crystal: base at y = 0, height 1. aP: damage, seed. aC.a: alpha
const ICE_VS = INST_VS('');
const ICE_FS = INST_FS_HEAD + /* glsl */`
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(vV);
  float nv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(1.0 - nv, 2.0);
  float h = clamp(vObj.y, 0.0, 1.0);
  vec3 inner = mix(vec3(0.08, 0.34, 0.5), vec3(0.6, 0.9, 1.0), h);
  vec3 q = vObj * vec3(2.2, 3.0, 2.2) + vP.y * 11.0;
  float cr = 1.0 - smoothstep(0.0, 0.025 + 0.05 * vP.x, abs(fbm(q) - 0.5));
  float cr2 = (1.0 - smoothstep(0.0, 0.03, abs(vnoise(q * 2.3 + 5.0) - 0.5))) * smoothstep(0.2, 0.6, vP.x);
  float crack = max(cr, cr2);
  vec3 L = normalize(vec3(0.4, 0.8, 0.35));
  float glint = pow(max(dot(reflect(-L, N), V), 0.0), 60.0);
  // glints fixed to the crystal, each breathing slowly (no per-frame re-roll: that was a sparkle that never sat still)
  float gh = hash13(floor(vObj * 18.0));
  float sparkle = step(0.985, gh) * (0.5 + 0.5 * sin(uTime * 2.5 + gh * 400.0)) * 1.2;
  float vein = smoothstep(0.55, 0.95, tnoise(vObj.xy * 0.45 - V.xy * 0.18 + vP.y).b) * 0.8 + smoothstep(0.7, 1.0, tnoise(vObj.zy * 0.8 - V.zy * 0.3).a) * 0.5;
  // deep blue-green body, a cold rim, white fracture planes and glints: bright only where light would catch it
  vec3 c = inner * 0.55 + vein * vec3(0.3, 0.7, 0.95) * (1.0 - fres) * 0.8 + fres * vec3(0.6, 0.9, 1.0) * 0.75 + crack * vec3(0.85, 1.0, 1.0) * (0.3 + 0.6 * vP.x) + (glint + sparkle) * vec3(1.1);
  c += vec3(0.1, 0.38, 0.5) * (1.0 - fres) * 0.3;
  float a = clamp(0.36 + fres * 0.5 + crack * 0.35, 0.0, 0.95) * vC.a;
  gl_FragColor = vec4(c * a, a);
}`;

// rotating vortex layer: open cylinder, base at y = 0, height 1. aP: seed, spin, bottom radius, mode (0 wind, 1 fire, 2 dust, 3 water)
const FUNNEL_VS = INST_VS(/* glsl */`
  float r = mix(aP.z, 1.0, pow(uv.y, 0.8));
  p.xz *= r;
  p.x += sin(uv.y * 3.0 + uTime * 2.0 + aP.x * 6.0) * 0.12 * uv.y;
  p.z += cos(uv.y * 2.5 + uTime * 1.7 + aP.x * 4.0) * 0.12 * uv.y;`);
const FUNNEL_FS = INST_FS_HEAD + /* glsl */`
void main() {
  float ang = vUv.x * 6.28318 + vUv.y * 4.0 - uTime * vP.y;
  vec3 q = vec3(cos(ang) * 1.6, sin(ang) * 1.6, vUv.y * 3.0 - uTime * 1.3 + vP.x * 9.0);
  float s = fbm(q);
  float band = smoothstep(0.42, 0.78, s);
  float edge = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
  float a = band * edge * vC.a;
  vec3 c = vC.rgb * (0.8 + band * 0.9) + vec3(pow(band, 4.0) * 0.6);
  float add = 1.0;
  if (vP.w > 0.5 && vP.w < 1.5) {
    // fire: full tongues with a ragged top, half-opaque and kept below white-hot, so a fire tornado stays
    // orange over the bright sandstone and does not wash the screen when the camera is inside it
    float fn = flameN(vec2(vUv.x * 3.0 + vUv.y * 0.6 - uTime * vP.y * 0.08, vUv.y * 1.4), uTime * 1.1 + vP.x);
    float heat = (fn * 1.7 - 0.12 - vUv.y * 0.8) * smoothstep(0.0, 0.07, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
    vec4 f = fireShade(heat * 0.85, vC.a * smoothstep(0.0, 0.35, abs(dot(normalize(vN), normalize(vV)))));
    a = f.a; c = f.rgb; add = 0.0;
    gl_FragColor = f; return;
  }
  if (vP.w > 1.5 && vP.w < 2.5) { add = 0.0; c = vC.rgb * (0.55 + 0.6 * s); a *= 0.85; }
  if (vP.w > 2.5) add = 0.4;
  gl_FragColor = vec4(c * a, a * (1.0 - add));
}`;

// flames on a sheet (mode 0, fire line) or a band around a cylinder (mode 1). aP: seed, height scale, frequency, mode
const FLAME_VS = 'varying vec2 vSc;\n' + INST_VS(/* glsl */`
  vSc = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
  p.x += (vnoise(vec3(uv * 3.0, uTime * 2.0 + aP.x)) - 0.5) * 0.08 * uv.y;`);
const FLAME_FS = INST_FS_HEAD + /* glsl */`
varying vec2 vSc;
void main() {
  // tongues of flame: warped noise rising through a height falloff; a band around a cylinder uses a whole number of
  // tiles across so the seam does not show. Half-opaque (fireShade), so fire keeps its colour over a bright background
  float fx = vP.w > 0.5 ? floor(max(vP.z * 0.5, 1.0)) : vP.z * 0.5;
  float h = vUv.y;
  // vP.y: tall bands repeat the noise up their height, so a tall jet keeps tongues the size of a short one (not stretched stripes)
  // the noise is laid out in metres: one tile across is (width or circumference) / fx, and the same up the height
  // (a little stretched, flames are taller than wide), so a tall narrow band never turns into thin hair-like streaks
  float tileW = (vP.w > 0.5 ? 6.2832 * vSc.x : vSc.x) / max(fx, 1.0);
  float hs = max(vSc.y / max(tileW, 0.05) * 0.6, 0.5);
  float n = flameN(vec2(vUv.x * fx + vP.x * 0.31, h * hs), uTime * 1.25 + vP.x);
  float heat = n * 1.7 + 0.12 - h * 1.25;
  heat = heat * smoothstep(0.0, 0.06, h) * 0.92;
  if (vP.w > 1.5) {
    // mode two: grasping shadows (Gate of Naraka): the same licking tongues, but dark violet smoke with crimson edges
    float m = smoothstep(0.12, 0.3, heat) * vC.a;
    float edge = (1.0 - smoothstep(0.0, 0.08, abs(heat - 0.22))) * vC.a;
    gl_FragColor = vec4(vec3(0.05, 0.01, 0.09) * m + vec3(0.9, 0.08, 0.22) * edge * 0.9, m * 0.85);
    return;
  }
  heat += (1.0 - smoothstep(0.0, 0.045, abs(heat - 0.3))) * 0.2 * (1.0 - h);
  // a flat sheet seen edge-on fades out (the flame bodies around it carry the shape from that side)
  // a band round a column is soft at its silhouette, so a row of them reads as fire, not as glowing tubes
  float fv = abs(dot(normalize(vN), normalize(vV)));
  float face = vP.w < 0.5 ? smoothstep(0.08, 0.4, fv) : smoothstep(0.0, 0.45, fv);
  gl_FragColor = fireShade(heat, vC.a * face);
}`;

// Indra's and Yama's bodies of light and shadow: sphere instances, aP: seed, flash 0..1 in z, mode in w
// mode 0 storm plasma (crackling gold web, violet-white core, additive) · 1 shade force (dark violet body, crimson rim,
// bone-white glints; covers) · 2 Karma Mirror shell (clear, silver-violet rim, sliding reflections) · 3 Death's Shroud
// dome (dark smoke outside; seen from inside only the far wall darkens, so the screen never goes black) · 4 storm cloud
// puff (dark slate billows lit from inside by its flashes)
const ORB_VS = INST_VS(/* glsl */`
  if (aP.w > 3.5) p += nrm * (vnoise(p * 2.2 + vec3(aP.x * 7.0, uTime * 0.35, 0.0)) - 0.5) * 0.45;
  else if (aP.w < 0.5) p += nrm * (vnoise(p * 4.0 + vec3(0.0, uTime * 9.0, aP.x)) - 0.5) * 0.18;`);
const ORB_FS = INST_FS_HEAD + /* glsl */`
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(vV);
  float mode = vP.w, nv = clamp(abs(dot(N, V)), 0.0, 1.0), fres = pow(1.0 - nv, 2.0);
  if (!gl_FrontFacing && (mode < 1.5 || mode > 3.5)) discard;
  vec2 q = vec2(atan(vObj.z, vObj.x + 0.0001) * 0.48, vObj.y * 0.7) + vP.x;
  if (mode < 0.5) {
    float web = smoothstep(0.62, 0.95, tnoise(q * 1.3 + vec2(uTime * 0.9, -uTime * 1.3)).b) + smoothstep(0.7, 0.98, tnoise(q * 2.1 - uTime * 1.7).b) * 0.7;
    float core = pow(nv, 3.0);
    vec3 c = vC.rgb * (web * 1.6 + fres * 1.2) + vec3(0.92, 0.86, 1.0) * core * 1.3;
    float a = clamp(web * 0.8 + fres * 0.6 + core, 0.0, 1.4) * vC.a * (0.8 + vP.z);
    gl_FragColor = vec4(c * a, 0.0);
  } else if (mode < 1.5) {
    float n = tnoise(q + vec2(-uTime * 0.4, uTime * 0.25)).r;
    float glint = smoothstep(0.9, 0.97, tnoise(q * 3.0 + vec2(uTime * 0.12, -uTime * 0.08)).g) * nv;      // drifting, never strobing
    vec3 c = vec3(0.06, 0.01, 0.12) * (0.6 + n) + vec3(0.95, 0.1, 0.25) * fres * 1.4 + vC.rgb * pow(fres, 4.0) * 1.2 + vec3(1.0, 0.95, 0.88) * glint;
    float a = clamp(0.75 + fres * 0.25, 0.0, 1.0) * vC.a;
    gl_FragColor = vec4(c * a, a * (0.85 - fres * 0.5));
  } else if (mode < 2.5) {
    vec3 Rf = reflect(-V, N);
    float band = smoothstep(0.55, 0.9, tnoise(vec2(Rf.x * 0.35 + Rf.z * 0.2, Rf.y * 0.6) + uTime * 0.03).r);
    float rim = pow(1.0 - nv, 3.0);
    vec3 c = vec3(0.8, 0.78, 1.0) * (rim * 1.1 + band * 0.35) + vC.rgb * rim * 0.6 + vec3(1.0, 0.9, 1.0) * vP.z * (0.25 + rim * 1.5);
    float a = clamp(rim * 0.7 + band * 0.12 + vP.z * 0.35, 0.0, 1.0) * vC.a * (gl_FrontFacing ? 1.0 : 0.35);
    gl_FragColor = vec4(c * a, a * 0.3);
  } else if (mode < 3.5) {
    float n = tnoise(q * 0.8 + vec2(uTime * 0.05, -uTime * 0.07)).r * 0.6 + tnoise(q * 1.9 - vec2(uTime * 0.11, 0.0)).g * 0.4;
    float base = 1.0 - smoothstep(0.0, 0.22, vObj.y);
    float rim = pow(1.0 - nv, 2.5) * 0.9 + base * 0.6;
    vec3 c = vec3(0.025, 0.008, 0.04) * (0.5 + n) + vec3(0.8, 0.05, 0.16) * rim * (0.6 + 0.4 * n);
    // outside: a near-opaque wall of dark smoke; inside (back faces only) the dark is a veil, not a blindfold
    float a = (gl_FrontFacing ? 0.55 + 0.4 * n : 0.38 + 0.18 * n) * vC.a;
    gl_FragColor = vec4(c * a, a);
  } else {
    float n = tnoise(q * 0.9 + vec2(uTime * 0.03, uTime * 0.02)).r * 0.65 + tnoise(q * 2.3 + uTime * 0.05).g * 0.35;
    float under = clamp(-vN.y, 0.0, 1.0);
    vec3 c = mix(vec3(0.025, 0.027, 0.04), vec3(0.11, 0.11, 0.15), n * n) * (0.7 + 0.3 * N.y);
    c += vec3(0.75, 0.72, 1.0) * vP.z * (0.6 + n) * 1.4 + vC.rgb * vP.z * under * 0.8;
    float a = smoothstep(0.05, 0.45, nv) * (0.6 + 0.35 * n) * vC.a;
    gl_FragColor = vec4(c * a, a);
  }
}`;

// spirit bodies (Airavata, Yama's buffalo): merged primitives; aLimb: swing phase, pivot y, pivot z, part (1 tusk/horn).
// aP: seed, gait rate, swing amount, mode (0 elephant of light and cloud, 1 shadow buffalo). aC: colour, alpha
const SPIRIT_VS = /* glsl */`
attribute vec4 aP; attribute vec4 aC; attribute vec4 aLimb;
varying vec4 vP; varying vec4 vC; varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec2 vUv; varying float vPart;
void main() {
  vec3 p = position; vec3 nrm = normal;
  if (aLimb.y > 0.0) {
    float a = sin(uTime * aP.y + aLimb.x) * aP.z, ca = cos(a), sa = sin(a);
    vec2 d = vec2(p.y - aLimb.y, p.z - aLimb.z);
    p.yz = vec2(aLimb.y + d.x * ca - d.y * sa, aLimb.z + d.x * sa + d.y * ca);
    nrm.yz = vec2(nrm.y * ca - nrm.z * sa, nrm.y * sa + nrm.z * ca);
  }
  vObj = p; vUv = uv; vP = aP; vC = aC; vPart = aLimb.w;
  mat4 mm = modelMatrix * instanceMatrix;
  vec4 wp = mm * vec4(p, 1.0);
  vN = normalize(mat3(mm) * nrm);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const SPIRIT_FS = INST_FS_HEAD + /* glsl */`
varying float vPart;
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(vV);
  float nv = clamp(abs(dot(N, V)), 0.0, 1.0), rim = pow(1.0 - nv, 2.2);
  // cloud streaming back through the body (the beast is running), and veins of its element's light
  vec2 q = vec2(vObj.x * 0.32 + vObj.y * 0.21, vObj.z * 0.3 + uTime * 0.6) + vP.x;
  float cl = tnoise(q).r * 0.6 + tnoise(q * 2.2 + vec2(0.0, uTime * 0.4)).g * 0.4;
  float vein = smoothstep(0.7, 0.95, tnoise(q * 1.4 - vec2(uTime * 0.2, 0.0)).b);
  float flick = 0.8 + 0.2 * sin(uTime * 5.0 + vP.x * 3.0);      // a pulse, not a strobe
  vec3 c; float a, add;
  if (vP.w < 0.5) {
    c = vec3(0.92, 0.93, 1.0) * (0.35 + 0.65 * cl) + vec3(1.0, 0.95, 0.85) * rim * 1.3 + vC.rgb * vein * 1.5 * flick;
    if (vPart > 0.5) c = vec3(1.25, 1.18, 0.95);
    a = clamp(0.22 + rim * 0.75 + cl * 0.25 + vein * 0.3, 0.0, 1.0) * vC.a; add = 0.55;
  } else if (vP.w > 1.5) {
    // mode two: a beast made of its element (the makara of water, the antelope of wind): the body in the element's own
    // colour streaming through, a pale rim, bright horns and eyes (the bright part)
    c = vC.rgb * (0.3 + 0.7 * cl) + mix(vC.rgb, vec3(1.0), 0.65) * rim * 1.35 + vec3(0.9, 0.97, 1.0) * vein * 0.45 * flick;
    if (vPart > 0.5) c = mix(vC.rgb, vec3(1.0), 0.75) * 1.25;
    a = clamp(0.3 + rim * 0.7 + cl * 0.2, 0.0, 1.0) * vC.a; add = 0.45;
  } else {
    // a solid shadow: near-black body, a violet rim, faint veins; ember-violet eyes, bone horns
    c = vec3(0.006, 0.0015, 0.011) * (0.6 + cl) + vec3(0.35, 0.12, 0.8) * pow(1.0 - nv, 4.0) * 0.6 + vC.rgb * vein * 0.03;
    // (linear: sRGB output lifts 0.03 to a pale 0.2; the rim stays thin and under the bloom threshold, or its glow washes the whole rump lavender)
    if (vPart > 1.5) c = vec3(1.7, 0.6, 2.0);
    else if (vPart > 0.5) c = vec3(0.95, 0.9, 0.8) * (0.55 + 0.45 * nv);
    a = vC.a; add = 0.0;
  }
  gl_FragColor = vec4(c * a, a * (1.0 - add));
}`;

// lightning, rope of light, drain stream, rainbow: camera-facing strips through a point list (Ribbon.poly).
// tuv: along 0..1, across -1..1, mode (0 lightning: violet-white core in a coloured halo, flickering; 1 soft band)
const BOLT_FS = /* glsl */`
varying vec4 vC; varying vec3 vT;
void main() {
  float across = max(1.0 - abs(vT.y), 0.0);   // interpolation can overshoot the edge by an ulp: pow() of a negative is NaN (black specks)
  vec3 c; float a;
  if (vT.z < 0.5) {
    float core = smoothstep(0.55, 0.95, across);
    float n = tnoise(vec2(vT.x * 3.0 - uTime * 7.0, uTime * 3.1)).r;
    a = (pow(across, 2.2) * 0.7 + core) * (0.7 + 0.6 * n) * vC.a;
    c = mix(vC.rgb * 1.4, vec3(0.95, 0.92, 1.0) * 1.6, core);
  } else {
    float n = tnoise(vec2(vT.x * 2.0 - uTime * 1.5, vT.y * 0.3)).g;
    a = pow(across, 1.6) * (0.65 + 0.5 * n) * vC.a;
    c = vC.rgb * (1.0 + pow(across, 5.0) * 0.6);
  }
  gl_FragColor = vec4(c * a, 0.0);
}`;

// wind crescent: aP: seed, intensity. aC: colour, alpha
const CRESC_VS = INST_VS('');
const CRESC_FS = INST_FS_HEAD + /* glsl */`
void main() {
  // both clamped at zero: sin(pi) and an interpolated edge go a hair negative, and pow() of a negative is NaN (black dashes under bloom)
  float tip = max(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159), 0.0);
  float core = max(1.0 - abs(vUv.y * 2.0 - 1.0), 0.0);
  float comb = tnoise(vec2(vUv.x * 0.5 - uTime * 1.6 + vP.x, vUv.y * 2.0)).a;
  float streak = 0.35 + 0.9 * smoothstep(0.35, 0.85, comb) + 0.25 * tnoise(vec2(vUv.x * 2.0 - uTime * 3.0, vUv.y * 0.25 + vP.x)).g;
  float lead = smoothstep(0.55, 1.0, vUv.y) * 0.6;
  float a = pow(core, 1.2) * pow(tip, 0.7) * streak * vC.a * vP.y;
  vec3 c = mix(vC.rgb, vec3(1.0), pow(core, 4.0) * 0.7 + lead * comb) * 1.6;
  gl_FragColor = vec4(c * a, 0.0);
}`;

// gale disc: ring geometry facing +z. aP: seed, intensity
const DISC_VS = INST_VS('');
const DISC_FS = INST_FS_HEAD + /* glsl */`
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  float ang = atan(p.y, p.x + 0.00001);
  float spiral = sin(ang * 3.0 - r * 10.0 + uTime * 25.0 + vP.x * 6.0);
  float band = smoothstep(0.35, 1.0, spiral);
  float ripple = smoothstep(0.8, 1.0, sin(r * 24.0 - uTime * 32.0));
  float rim = smoothstep(0.72, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r));
  float a = (band * 0.3 + ripple * 0.22 + rim * 0.85) * smoothstep(1.0, 0.92, r) * smoothstep(0.05, 0.35, r) * vC.a * vP.y;
  vec3 c = mix(vC.rgb, vec3(1.0), rim * 0.5) * 1.6;
  gl_FragColor = vec4(c * a, 0.0);
}`;

// guard shield: sphere section facing +z. aP: seed, intensity
const SHIELD_VS = INST_VS('');
const SHIELD_FS = INST_FS_HEAD + /* glsl */`
void main() {
  float edge = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159) * sin(clamp(vUv.y, 0.0, 1.0) * 3.14159);
  float nv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
  float fres = pow(1.0 - nv, 2.0);
  vec2 g = vUv * vec2(14.0, 9.0);
  float grid = max(smoothstep(0.9, 1.0, abs(sin(g.x * 3.14159))), smoothstep(0.9, 1.0, abs(sin(g.y * 3.14159))));
  float rip = 0.5 + 0.5 * sin(length(vObj.xy) * 18.0 - uTime * 9.0);
  float a = (0.18 + fres * 0.9 + grid * 0.25 + rip * 0.15) * smoothstep(0.0, 0.35, edge) * vC.a * vP.y;
  vec3 c = mix(vC.rgb, vec3(1.0), fres * 0.4) * 1.5;
  gl_FragColor = vec4(c * a, 0.0);
}`;

// ground and wall decals: plane 2 x 2, normal +y, local forward (uv.y = 1) is -z.
// aP: type, progress, alpha, seed. aC: colour
const DECAL_VS = INST_VS('');
const DECAL_FS = INST_FS_HEAD + /* glsl */`
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  float type = vP.x; float k = vP.y; float al = vP.z; float seed = vP.w; vec3 col = vC.rgb;
  if (type > 3.5 && type < 4.5) { r = 0.0; }
  if (r > 1.0) discard;
  float ang = atan(p.y, p.x + 0.00001);
  float n = fbm(vec3(p * 3.0, seed));
  vec3 rgb = vec3(0.0); float a = 0.0; vec3 e = vec3(0.0);
  if (type < 0.5) {
    // scorch: charred dark centre, ashy grey rim, a web of thin ember cracks that cools out with the decal's life
    float m = smoothstep(1.0, 0.3, r + (n - 0.5) * 0.6);
    float web = 1.0 - smoothstep(0.0, 0.045, abs(fbm(vec3(p * 3.2, seed)) - 0.5));
    float emb = web * smoothstep(0.85, 0.2, r) * k * k * (0.7 + 0.3 * sin(uTime * 7.0 + n * 9.0));
    float ash = smoothstep(0.35, 0.9, r) * m;
    rgb = mix(vec3(0.015, 0.012, 0.01), vec3(0.16, 0.15, 0.14), ash * 0.6); a = m * 0.85; e = vec3(1.0, 0.3, 0.05) * emb * 1.6;
  } else if (type < 1.5) {
    float m = smoothstep(1.0, 0.5, r + (n - 0.5) * 0.5);
    float foam = smoothstep(0.08, 0.0, abs(r - (0.45 + 0.4 * (1.0 - k)) + (n - 0.5) * 0.12)) * k * smoothstep(0.3, 0.6, fbm(vec3(p * 7.0, seed + 3.0)));
    rgb = mix(vec3(0.02, 0.05, 0.09), vec3(0.75, 0.88, 1.0), foam); a = max(m * 0.45, foam * 0.8);
  } else if (type < 2.5) {
    float l = 1.0 - smoothstep(0.0, 0.07, abs(sin(ang * 5.0 + (n - 0.5) * 3.0 + seed * 7.0)));
    float c1 = 1.0 - smoothstep(0.0, 0.035, abs(fbm(vec3(p * 2.5, seed + 2.0)) - 0.5));
    float crack = max(l * smoothstep(1.0, 0.25, r), c1 * smoothstep(1.0, 0.2, r));
    rgb = vec3(0.03, 0.025, 0.02); a = crack * 0.85 + smoothstep(1.0, 0.0, r) * 0.18;
    e = crack * k * k * vec3(1.0, 0.55, 0.15) * 0.3;
  } else if (type < 3.5) {
    float s = sin(ang * 3.0 + r * 10.0 - seed * 6.0);
    float m = smoothstep(0.75, 1.0, s) * smoothstep(1.0, 0.2, r);
    rgb = vec3(0.05, 0.05, 0.04); a = m * 0.2; e = col * m * k * 0.7;
  } else if (type < 4.5) {
    vec2 q = abs(p);
    float m = (1.0 - smoothstep(0.55, 1.0, q.x)) * (1.0 - smoothstep(0.0, 1.0, q.y));
    float fl = 0.7 + 0.3 * fbm(vec3(p.x * 5.0, uTime * 3.0, seed));
    rgb = vec3(0.03, 0.015, 0.01); a = m * 0.35; e = vec3(1.0, 0.3, 0.05) * m * fl * 1.3;
  } else if (type < 5.5) {
    float m = smoothstep(1.0, 0.78, r + (n - 0.5) * 0.5);
    float g = smoothstep(0.6, 0.76, fbm(vec3(p * 4.0, seed + uTime * 0.15)));
    vec2 cell = floor(p * 5.0); vec2 f = fract(p * 5.0) - 0.5;
    float hsh = hash13(vec3(cell, seed));
    float ph = fract(uTime * 0.6 + hsh);
    float bub = smoothstep(0.05, 0.0, abs(length(f) - ph * 0.35)) * step(0.55, hsh) * (1.0 - ph);
    rgb = vec3(0.07, 0.045, 0.025) + g * 0.12 + bub * 0.3; a = m * 0.92;
  } else if (type < 6.5) {
    float m = smoothstep(1.0, 0.6, r + (n - 0.5) * 0.4);
    float s = smoothstep(0.55, 0.8, fbm(vec3(p.x * 2.0 + uTime * 0.3, p.y * 6.0, seed)));
    rgb = mix(vec3(0.12, 0.3, 0.45), col, 0.4); a = m * (0.3 + 0.3 * s); e = pow(s, 4.0) * vec3(0.5, 0.8, 1.0) * 0.9 * m;
  } else if (type < 7.5) {
    float pulse = 0.7 + 0.3 * sin(uTime * 14.0);
    float e1 = smoothstep(0.07, 0.0, abs(r - 0.94));
    float fill = step(r, k) * 0.32 + smoothstep(0.05, 0.0, abs(r - k)) * 1.1;
    float tick = step(0.8, fract(ang / 6.28318 * 16.0 + uTime * 0.4)) * smoothstep(0.74, 0.78, r) * (1.0 - smoothstep(0.86, 0.9, r));
    rgb = vec3(0.0); a = smoothstep(1.0, 0.9, r) * 0.28;
    e = col * (e1 * 1.7 * pulse + fill + tick * 0.9) * (0.6 + 0.6 * k);
  } else if (type < 8.5) {
    float th = mix(0.22, 0.04, k);
    float ring = smoothstep(th, 0.0, abs(r - 0.85));
    rgb = vec3(0.08, 0.07, 0.06); a = ring * 0.25 * (1.0 - k); e = col * ring * (1.0 - k) * 2.0;
  } else if (type < 9.5) {
    float an = atan(p.x, p.y + 0.00001);
    float sector = 1.0 - smoothstep(0.45, 0.58, abs(an));
    float reveal = step(r, k);
    float front = smoothstep(0.06, 0.0, abs(r - k)) * step(0.02, k);
    float l = 1.0 - smoothstep(0.0, 0.09, abs(sin(an * 13.0 + (n - 0.5) * 4.0)));
    float c1 = 1.0 - smoothstep(0.0, 0.04, abs(fbm(vec3(p * 3.0, seed + 1.0)) - 0.5));
    float crack = max(l * smoothstep(0.1, 0.3, r), c1) * reveal * sector;
    rgb = vec3(0.04, 0.03, 0.02); a = crack * 0.85 + sector * reveal * 0.12;
    e = vec3(1.0, 0.55, 0.15) * (crack * 1.3 + front * sector * 2.2);
  } else if (type < 10.5) {
    // swept ground: thin dusty streaks along the spiral, broken by noise, not solid painted arms
    float s = sin(ang * 4.0 + r * 9.0 - uTime * 6.0 + seed + (n - 0.5) * 2.5);
    float streak = smoothstep(0.35, 0.75, fbm(vec3(ang * 6.0 + r * 4.0 - uTime * 3.0, r * 18.0, seed)));
    float band = smoothstep(0.6, 1.0, s) * smoothstep(1.0, 0.35, r) * smoothstep(0.0, 0.2, r) * (0.35 + 0.65 * streak);
    rgb = vec3(0.1, 0.09, 0.07); a = band * 0.25; e = col * band * 0.3;
  } else if (type < 11.5) {
    float m = smoothstep(1.0, 0.4, r + (n - 0.5) * 0.6);
    float cr = 1.0 - smoothstep(0.0, 0.05, abs(fbm(vec3(p * 5.0, seed)) - 0.5));
    rgb = vec3(0.75, 0.92, 1.0); a = m * (0.22 + cr * 0.5); e = cr * m * vec3(0.5, 0.85, 1.0) * 0.4;
  } else if (type < 12.5) {
    float m = smoothstep(1.0, 0.5, r + (n - 0.5) * 0.6);
    // burning ground: charred, with a web of glowing seams and a few breathing hot spots (not a solid glowing carpet)
    float web = 1.0 - smoothstep(0.0, 0.05, abs(fbm(vec3(p * 2.6, seed)) - 0.5));
    float spot = smoothstep(0.7, 0.85, fbm(vec3(p * 4.0, seed + uTime * 0.5)));
    float emb = max(web * 0.8, spot) * m;
    rgb = vec3(0.025, 0.015, 0.01); a = m * 0.75;
    e = mix(vec3(0.9, 0.18, 0.03), vec3(1.0, 0.5, 0.1), spot) * emb * 1.7 * (0.75 + 0.25 * sin(uTime * 6.0 + n * 9.0));
  } else if (type < 13.5) {
    float m = (1.0 - r) * (1.0 - r);
    e = col * m * (0.6 + 0.05 * sin(uTime * 4.0 + seed * 5.0) + 0.1 * n);
  } else if (type < 14.5) {
    // lightning scar (Lichtenberg figure): branching burnt lines out from the strike, their gold dying with the decal's life
    float br = 1.0 - smoothstep(0.0, 0.06 + 0.05 * r, abs(fbm(vec3(ang * 1.6 + seed, r * 2.5, seed)) - 0.5) * (0.6 + r));
    float br2 = 1.0 - smoothstep(0.0, 0.05, abs(tnoise(vec2(ang * 0.9 + seed, r * 0.8)).a - 0.5) * (0.5 + r));
    float lines = max(br, br2 * 0.7) * smoothstep(1.0, 0.15, r);
    float m = smoothstep(0.45, 0.0, r + (n - 0.5) * 0.3);
    rgb = vec3(0.02, 0.018, 0.025); a = max(lines * 0.75, m * 0.7);
    e = col * lines * k * k * 1.6 + vec3(0.9, 0.85, 1.0) * m * k * k * k * 1.2;
  } else if (type < 15.5) {
    // electrified water: a crawling web of sparks over a dark wet sheen
    vec2 q = p * 1.1 + seed;
    float w1 = smoothstep(0.78, 0.97, tnoise(q * 0.6 + vec2(uTime * 0.7, -uTime * 0.4)).b);
    float w2 = smoothstep(0.8, 0.98, tnoise(q * 0.9 - vec2(uTime * 0.5, uTime * 0.9)).b);
    float flick = smoothstep(0.35, 0.65, tnoise(vec2(seed * 0.37, uTime * 1.3)).r);      // crackle as a smooth surge
    float m = smoothstep(1.0, 0.6, r + (n - 0.5) * 0.4);
    rgb = vec3(0.04, 0.06, 0.1); a = m * 0.4; e = (col * 1.2 + vec3(0.5)) * max(w1, w2) * m * (0.5 + 0.8 * flick);
  } else if (type < 16.5) {
    // Yama's shadow: a pool of near-black violet with slow crimson veins (gate, shroud, shadow walk)
    float m = smoothstep(1.0, 0.35, r + (n - 0.5) * 0.5);
    float vein = 1.0 - smoothstep(0.0, 0.04, abs(fbm(vec3(p * 2.2, seed + uTime * 0.12)) - 0.5));
    rgb = vec3(0.02, 0.0, 0.035); a = m * 0.8; e = vec3(0.7, 0.05, 0.18) * vein * m * (0.4 + 0.3 * sin(uTime * 2.0 + seed));
  } else if (type < 17.5) {
    // Final Judgment: the wheel of dharma (rim, two dozen spokes, hub) with the scales of justice in the hub; it turns, and the
    // outer ring closes in like a seal as progress k reaches one
    float rim = smoothstep(0.035, 0.0, abs(r - 0.92)) + smoothstep(0.025, 0.0, abs(r - 0.84));
    float fs = fract(ang / 6.28318 * 24.0), sd = min(fs, 1.0 - fs) * 0.2618 * r;
    float spokes = (1.0 - smoothstep(0.004, 0.014, sd)) * step(0.3, r) * step(r, 0.84);
    float hub = smoothstep(0.03, 0.0, abs(r - 0.3)) + smoothstep(0.025, 0.0, abs(r - 0.22));
    vec2 sp = p / 0.2;
    float beam = (1.0 - smoothstep(0.04, 0.09, abs(sp.y - 0.25))) * step(abs(sp.x), 0.72);
    float post = (1.0 - smoothstep(0.04, 0.09, abs(sp.x))) * step(-0.7, sp.y) * step(sp.y, 0.45);
    float pans = smoothstep(0.08, 0.0, abs(length(sp - vec2(0.6, -0.2)) - 0.22)) * step(sp.y, -0.2) + smoothstep(0.08, 0.0, abs(length(sp - vec2(-0.6, -0.2)) - 0.22)) * step(sp.y, -0.2);
    float scales = max(max(beam, post), pans) * step(r, 0.2);
    float seal = smoothstep(0.05, 0.0, abs(r - mix(1.0, 0.3, k * k))) * step(0.02, k);
    float fill = smoothstep(1.0, 0.0, r) * 0.12;
    rgb = vec3(0.03, 0.0, 0.05); a = smoothstep(1.0, 0.93, r) * 0.4;
    e = col * (rim * 1.2 + spokes * 0.7 + hub + fill) * (0.5 + 0.7 * k) + vec3(1.0, 0.92, 0.82) * (scales * 1.3 + seal * 2.2) * (0.4 + 0.8 * k);
  } else if (type < 18.5) {
    // the Pasha's bind: coils of rope-light round the feet and a knot sigil
    float coil = smoothstep(0.06, 0.0, abs(r - 0.55 - 0.04 * sin(ang * 8.0 + uTime * 3.0))) + smoothstep(0.05, 0.0, abs(r - 0.78 + 0.03 * sin(ang * 6.0 - uTime * 2.0)));
    float knot = smoothstep(0.06, 0.0, abs(length(p - vec2(0.0, 0.66)) - 0.12));
    rgb = vec3(0.04, 0.0, 0.03); a = smoothstep(1.0, 0.5, r) * 0.3;
    e = col * (coil + knot) * 1.3 * (0.75 + 0.25 * sin(uTime * 6.0));
  } else {
    // a mandala (the awakening, wrath, Dhyana): an outer square with four gates, rings, sixteen petals round eight, the bindu
    float ring = smoothstep(0.02, 0.0, abs(r - 0.95)) + smoothstep(0.015, 0.0, abs(r - 0.88)) * 0.8 + smoothstep(0.015, 0.0, abs(r - 0.47)) * 0.7;
    float p16 = smoothstep(0.03, 0.0, abs(r - (0.6 + 0.22 * abs(cos(ang * 8.0))))) * step(r, 0.86);
    float p8 = smoothstep(0.03, 0.0, abs(r - (0.2 + 0.24 * abs(cos(ang * 4.0))))) * step(r, 0.46);
    vec2 qa = abs(p); float sq = max(qa.x, qa.y);
    float gate = step(0.12, min(qa.x, qa.y));
    float square = smoothstep(0.02, 0.0, abs(sq - 0.69)) * gate + smoothstep(0.015, 0.0, abs(sq - 0.64)) * gate * 0.6;
    float bindu = smoothstep(0.07, 0.03, r);
    float spin = 0.7 + 0.3 * sin(ang * 16.0 - uTime * 2.5 + seed);
    rgb = vec3(0.03, 0.02, 0.02); a = smoothstep(1.0, 0.9, r) * 0.18 * k;
    e = col * (ring * 1.1 + p16 * spin + p8 + square * 0.8 + bindu * 1.6) * (0.45 + 0.85 * k);
    e *= min(1.0, 0.75 / max(max(e.r, e.g), max(e.b, 0.0001)));      // capped below white, hue kept: bright gold lines bloomed over the deva's feet and legs
  }
  gl_FragColor = vec4((rgb * a + e) * al, a * al);
}`;

// trails: world-space triangles. c: rgba, tuv: along (0 head .. 1 tail), across (-1..1), additive amount
const RIB_VS = /* glsl */`
attribute vec4 c; attribute vec3 tuv;
varying vec4 vC; varying vec3 vT;
void main() { vC = c; vT = tuv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const RIB_FS = /* glsl */`
varying vec4 vC; varying vec3 vT;
void main() {
  float across = max(1.0 - abs(vT.y), 0.0);   // interpolation can overshoot the edge by an ulp: pow() of a negative is NaN (black specks)
  float n = vnoise(vec3(vT.x * 7.0 - uTime * 9.0, vT.y * 2.0, 0.0));
  float a = vC.a * pow(across, 1.4) * (0.6 + 0.8 * n);
  vec3 c = vC.rgb * (1.0 + pow(across, 6.0) * 0.9 * vT.z);
  gl_FragColor = vec4(c * a, a * (1.0 - vT.z));
}`;

// stone: MeshStandardMaterial patched for ochre cracks (damage, molten) per instance. aP: damage, seed, molten
function patchStone(mat, U, NOISE) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U;
    sh.vertexShader = 'attribute vec4 aP;\nvarying vec3 vRockP;\nvarying vec4 vRockA;\nvarying vec3 vRockN;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  vRockN = abs(objectNormal);
#ifdef USE_INSTANCING
  vRockP = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
  vRockP = position;
#endif
  vRockA = aP;`);
    sh.uniforms.uNoise = NOISE;
    sh.fragmentShader = HEAD + 'varying vec3 vRockP;\nvarying vec4 vRockA;\nvarying vec3 vRockN;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // rock surface, projected on the face's own plane (else a face sees one axis only and turns to stripes): grain,
    // pits and strata darken and lighten the stone and bump the normal
    vec3 rp = vRockP * 0.24 + vRockA.y;
    vec2 ra = vRockN.x > max(vRockN.y, vRockN.z) ? rp.zy : vRockN.y > vRockN.z ? rp.xz : rp.xy;
    float hgt = tnoise(ra).r * 0.5 + tnoise(ra * 2.1 + 0.37).g * 0.3 + tnoise(ra * 3.7).a * 0.2;
    diffuseColor.rgb *= 0.62 + 0.62 * hgt;
    vec3 dpx = dFdx(-vViewPosition); vec3 dpy = dFdy(-vViewPosition);
    float hx = dFdx(hgt); float hy = dFdy(hgt);
    vec3 r1 = cross(dpy, normal); vec3 r2 = cross(normal, dpx); float det = dot(dpx, r1);
    normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * 0.45);
  }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    vec3 rq = vRockP * 1.5 + vRockA.y * 7.0;
    float c1 = 1.0 - smoothstep(0.0, 0.03 + 0.05 * vRockA.x, abs(fbm(rq) - 0.5));
    float c2 = (1.0 - smoothstep(0.0, 0.02 + 0.05 * vRockA.x, abs(vnoise(rq * 2.7 + 3.0) - 0.5))) * smoothstep(0.2, 0.5, vRockA.x);
    float crack = max(c1, c2);
    float pulse = 0.75 + 0.25 * sin(uTime * 3.0 + vRockA.y * 6.0);
    vec3 glow = mix(vec3(0.9, 0.42, 0.1), vec3(1.7, 0.45, 0.06), vRockA.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.05, 0.03), vRockA.z * 0.6);
    diffuseColor.rgb *= 1.0 - crack * 0.7;
    // cracks in cold stone are dark; only molten rock (and a nearly broken piece, faintly) glows from inside
    totalEmissiveRadiance += crack * glow * (2.4 * vRockA.z + 0.35 * smoothstep(0.55, 1.0, vRockA.x)) * pulse;
    // aP.w: the black basalt of the Gate of Naraka, its cracks lit a cold crimson-violet from within
    diffuseColor.rgb *= 1.0 - 0.86 * vRockA.w;
    totalEmissiveRadiance += crack * crack * vec3(0.55, 0.06, 0.3) * vRockA.w * pulse * 0.35;
  }`);
  };
  mat.customProgramCacheKey = () => 'fourfold-stone';
}

// ---------------------------------------------------------------- geometry (built once)
function hash3(x, y, z, s) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 13.3) * 43758.5453; return h - Math.floor(h); }
// The shared detail texture, made once at start: every effect shader samples it through tnoise(), which is where the
// licking structure of flame, the caustic web of water, the veins in ice, the strata of rock and the streaks of air come
// from (a texture fetch is far cheaper per pixel than procedural fbm). Tiles seamlessly (every lattice wraps).
// r: fbm over 4..32 cells, g: finer fbm over 8..64, b: cell edges (Worley F2 - F1, bright web), a: ridges (1 - |2n - 1|).
// Each channel is normalised to mean 0.5, so shaders can use (n - 0.5) as a signed turbulence.
export function makeNoiseTex(N = 128) {
  const lat = new Map();
  const L = (P, s) => { const k = P * 97 + s; let a = lat.get(k); if (!a) { a = new Float32Array(P * P); for (let i = 0; i < P * P; i++) a[i] = hash3(i % P, (i / P) | 0, P, s); lat.set(k, a); } return a; };
  const vn = (P, s, x, y) => {
    const a = L(P, s), xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % P) + P) % P, x1 = (x0 + 1) % P, y0 = ((yi % P) + P) % P, y1 = (y0 + 1) % P;
    const p = a[y0 * P + x0] + (a[y0 * P + x1] - a[y0 * P + x0]) * ux, q = a[y1 * P + x0] + (a[y1 * P + x1] - a[y1 * P + x0]) * ux;
    return p + (q - p) * uy;
  };
  const fbm2 = (u, v, base, s) => { let t = 0, w = 0.5, n = 0; for (let o = 0; o < 4; o++) { const P = base << o; t += w * vn(P, s + o, u * P, v * P); n += w; w *= 0.5; } return t / n; };
  const G = 8, cx = new Float32Array(G * G), cy = new Float32Array(G * G);
  for (let i = 0; i < G * G; i++) { cx[i] = hash3(i, 3, 1, 91); cy[i] = hash3(i, 7, 2, 93); }
  const ch = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, k = j * N + i;
    ch[0][k] = fbm2(u, v, 4, 11); ch[1][k] = fbm2(u, v, 8, 23);
    const gx = u * G, gy = v * G, ix = Math.floor(gx), iy = Math.floor(gy);
    let f1 = 9, f2 = 9;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const qx = ix + a, qy = iy + b, c = (((qy % G) + G) % G) * G + (((qx % G) + G) % G), dx = qx + cx[c] - gx, dy = qy + cy[c] - gy, d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    ch[2][k] = 1 - Math.min(1, (f2 - f1) * 1.6);
    ch[3][k] = 1 - Math.abs(2 * fbm2(u, v, 8, 37) - 1);
  }
  const out = new Uint8Array(N * N * 4);
  for (let c = 0; c < 4; c++) {
    const a = ch[c]; let m = 0, q = 0; for (let k = 0; k < N * N; k++) m += a[k]; m /= N * N;
    for (let k = 0; k < N * N; k++) q += (a[k] - m) * (a[k] - m); const sd = Math.sqrt(q / (N * N)) || 1;
    for (let k = 0; k < N * N; k++) out[k * 4 + c] = Math.round(255 * clamp(0.5 + (a[k] - m) / sd * 0.19, 0, 1));
  }
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
// one noise texture for every effect module (vfx.js, flames.js): made on first use
let NOISE_TEX = null;
export function noiseTex() { return NOISE_TEX || (NOISE_TEX = makeNoiseTex()); }
export { HEAD as FX_GLSL };
function rockColors(g, base) {
  const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3);
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { const y = p.getY(i); if (y < y0) y0 = y; if (y > y1) y1 = y; }
  for (let i = 0; i < n; i++) {
    const t = (p.getY(i) - y0) / Math.max(1e-4, y1 - y0), v = (base ? 0.45 + 0.55 * Math.min(1, t * 2.2) : 1) * (0.85 + 0.3 * hash3(p.getX(i), p.getY(i), p.getZ(i), 2));
    c[i * 3] = v; c[i * 3 + 1] = v * 0.96; c[i * 3 + 2] = v * 0.9;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function rockGeo(detail, amp) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + amp * (hash3(Math.round(x * 100), Math.round(y * 100), Math.round(z * 100), 1) * 2 - 1);
    p.setXYZ(i, x * k, y * k * 0.85, z * k);
  }
  g.computeVertexNormals();
  return rockColors(g, false);
}
function columnGeo() {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 4, 2); g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), h = hash3(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50), 3);
    const side = 1 + (h - 0.5) * 0.22 * (y > 0.01 ? 1 : 0.3);
    p.setXYZ(i, x * side, y >= 0.999 ? y + (h - 0.5) * 0.12 : y, z * side);
  }
  g.computeVertexNormals();
  return rockColors(g, true);
}
function crystalGeo() {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 3, 2); g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), h = hash3(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50), 5);
    let ny = y;
    if (y > 0.99) ny = 1 + (Math.abs(x) < 0.01 && Math.abs(z) < 0.01 ? 0.22 : (h - 0.5) * 0.18);
    p.setXYZ(i, x * (1 + (h - 0.5) * 0.16), ny, z * (1 + (h - 0.5) * 0.16));
  }
  const ng = g.toNonIndexed(); ng.computeVertexNormals();
  return ng;
}
function crescentGeo() {
  const S = 28, pos = [], uv = [], idx = [];
  for (let i = 0; i <= S; i++) {
    const u = i / S, th = (u - 0.5) * 2.7, w = 0.36 * Math.pow(Math.cos(th * 0.55), 1.5);
    for (let j = 0; j < 2; j++) {
      pos.push(Math.sin(th), (j ? 1 : -1) * w, Math.cos(th) - 1);
      uv.push(u, j);
    }
  }
  for (let i = 0; i < S; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function waveGeo() {
  const g = new THREE.PlaneGeometry(1, 1, 36, 14), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const v = uv.getY(i);
    p.setXYZ(i, p.getX(i), Math.sin(v * 2.1) / Math.sin(2.1), 0.9 * v * v * v - 0.3 * (1 - v));
  }
  g.computeVertexNormals();
  return g;
}
function fistGeo() {
  const parts = [], m = new THREE.Matrix4();
  const add = (w, h, d, x, y, z, rx) => {
    const b = new THREE.BoxGeometry(w, h, d, 2, 2, 2).toNonIndexed();
    m.makeRotationX(rx || 0).setPosition(x, y, z); b.applyMatrix4(m); parts.push(b);
  };
  add(1.9, 1.7, 1.5, 0, 0.85, 0);               // back of the hand
  add(1.5, 1.4, 1.2, 0, -0.4, -0.05);           // wrist
  for (let i = 0; i < 4; i++) add(0.44, 0.55, 0.95, -0.69 + i * 0.46, 1.95 - Math.abs(i - 1.5) * 0.06, 0.25, 0.25);   // knuckles
  for (let i = 0; i < 4; i++) add(0.42, 0.75, 0.5, -0.69 + i * 0.46, 1.35, 0.78, 0);   // curled fingers
  add(0.5, 0.95, 0.55, 1.05, 0.95, 0.55, -0.3);  // thumb
  let n = 0; for (const b of parts) n += b.attributes.position.count;
  const pos = new Float32Array(n * 3); let o = 0;
  for (const b of parts) { pos.set(b.attributes.position.array, o); o += b.attributes.position.array.length; }
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], h = hash3(Math.round(x * 20), Math.round(y * 20), Math.round(z * 20), 7) - 0.5;
    pos[i * 3] = x + h * 0.08; pos[i * 3 + 1] = y + h * 0.06 + 0.4; pos[i * 3 + 2] = z - h * 0.08;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const ap = new Float32Array(n * 4); for (let i = 0; i < n; i++) { ap[i * 4] = 0.2; ap[i * 4 + 1] = 0.37; }
  g.setAttribute('aP', new THREE.BufferAttribute(ap, 4));
  return rockColors(g, true);
}

// merged primitives for the props and the spirit beasts. part: {g (any geometry), m (Matrix4), c ([r,g,b] vertex colour),
// limb ([phase, pivot y, pivot z, part flag])}. Writes position, normal, color and aLimb, non-indexed.
function mergeParts(parts) {
  let n = 0; const gs = [];
  for (const p of parts) { const g = (p.g.index ? p.g.toNonIndexed() : p.g.clone()); g.applyMatrix4(p.m); gs.push(g); n += g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), colr = new Float32Array(n * 3), limb = new Float32Array(n * 4);
  let o = 0;
  for (let k = 0; k < gs.length; k++) {
    const g = gs[k], c = g.attributes.position.count, P = parts[k], C = P.c || WHITE, L = P.limb || [0, 0, 0, 0];
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < c; i++) { colr.set(C, (o + i) * 3); limb.set(L, (o + i) * 4); }
    o += c; g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colr, 3)); g.setAttribute('aLimb', new THREE.BufferAttribute(limb, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pv = new THREE.Vector3(), _pw = new THREE.Vector3(), _ps = new THREE.Vector3();
// a matrix placing a unit primitive: at (x, y, z), scaled, its local +y turned toward (dx, dy, dz)
function place(x, y, z, sx, sy, sz, dx = 0, dy = 1, dz = 0) {
  _pv.set(dx, dy, dz).normalize(); _pq.setFromUnitVectors(_pw.set(0, 1, 0), _pv);
  return new THREE.Matrix4().compose(_pv.set(x, y, z), _pq, _ps.set(sx, sy, sz));
}
// a rod from a to b (a unit cylinder, length along +y)
function rod(cyl, a, b, r, c) { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz); return { g: cyl, m: place((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, r, L, r, dx, dy, dz), c }; }
// Indra's vajra: a lotus grip, and at each end five prongs (a straight one and four curved ones closing to a point). Along +z, 1 m.
function vajraGeo() {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 8), sph = new THREE.SphereGeometry(1, 12, 8), cone = new THREE.ConeGeometry(1, 1, 8);
  const G = [1, 0.78, 0.3], G2 = [0.85, 0.6, 0.2], parts = [rod(cyl, [0, 0, -0.1], [0, 0, 0.1], 0.05, G2)];
  for (const s of [-1, 1]) {
    parts.push({ g: sph, m: place(0, 0, s * 0.13, 0.085, 0.085, 0.07), c: G });
    parts.push({ g: cone, m: place(0, 0, s * 0.33, 0.035, 0.3, 0.035, 0, 0, s), c: G });
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.785, cx = Math.cos(a), cy = Math.sin(a), p0 = [cx * 0.05, cy * 0.05, s * 0.16], p1 = [cx * 0.13, cy * 0.13, s * 0.27], p2 = [cx * 0.1, cy * 0.1, s * 0.38], p3 = [0, 0, s * 0.47];
      parts.push(rod(cyl, p0, p1, 0.02, G), rod(cyl, p1, p2, 0.018, G), rod(cyl, p2, p3, 0.014, G));
    }
  }
  return mergeParts(parts);
}
// Yama's danda: a dark iron staff with gold bands and a gold finial. Along +z, 1.7 m, centred.
function dandaGeo() {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 8), sph = new THREE.SphereGeometry(1, 12, 8), I = [0.16, 0.14, 0.17], Gd = [0.95, 0.72, 0.3];
  const parts = [rod(cyl, [0, 0, -0.85], [0, 0, 0.75], 0.026, I)];
  for (const z of [-0.8, -0.3, 0.2, 0.55]) parts.push(rod(cyl, [0, 0, z - 0.025], [0, 0, z + 0.025], 0.034, Gd));
  parts.push({ g: sph, m: place(0, 0, 0.8, 0.07, 0.07, 0.09), c: Gd }, { g: sph, m: place(0, 0, 0.9, 0.04, 0.04, 0.05), c: Gd });
  return mergeParts(parts);
}
// Airavata: a great elephant facing +z, feet at y = 0, about 3.4 m at the shoulder; four tusks, a raised trunk, fanned
// ears. The legs swing on their hips (aLimb) for a running gait.
function elephantGeo() {
  const sph = new THREE.SphereGeometry(1, 18, 12), cyl = new THREE.CylinderGeometry(1, 0.85, 1, 12), cone = new THREE.ConeGeometry(1, 1, 10);
  const parts = [{ g: sph, m: place(0, 2.15, 0, 1.15, 1.08, 1.75) }, { g: sph, m: place(0, 2.75, 0.9, 0.95, 0.95, 0.9) },
    { g: sph, m: place(0, 2.75, 1.85, 0.82, 0.88, 0.78) }, { g: sph, m: place(0, 3.4, 1.8, 0.5, 0.42, 0.5) }];
  for (const s of [-1, 1]) {
    parts.push({ g: sph, m: place(s * 0.95, 2.75, 1.45, 0.12, 0.85, 0.72) });
    parts.push({ g: cone, m: place(s * 0.32, 2.05, 2.75, 0.1, 1.2, 0.1, s * 0.15, 0.35, 1), limb: [0, 0, 0, 1] });
    parts.push({ g: cone, m: place(s * 0.52, 2.15, 2.55, 0.07, 0.8, 0.07, s * 0.35, 0.5, 1), limb: [0, 0, 0, 1] });
  }
  // the trunk: overlapping spheres down a curve that sweeps forward at the tip (raised in the charge)
  for (let i = 0; i < 10; i++) { const u = i / 9, z = 2.45 + Math.sin(u * 1.9) * 0.7, y = 2.45 - u * 1.25 + Math.max(0, u - 0.7) * 2.2, r = 0.34 - u * 0.2; parts.push({ g: sph, m: place(0, y, z, r, r, r) }); }
  for (const [x, z, ph] of [[-0.65, 1.05, 0], [0.65, 1.05, Math.PI], [-0.65, -1.1, Math.PI], [0.65, -1.1, 0]]) parts.push({ g: cyl, m: place(x, 1.05, z, 0.38, 2.1, 0.38), limb: [ph, 2.1, z, 0] });
  parts.push(rod(new THREE.CylinderGeometry(1, 1, 1, 6), [0, 2.4, -1.65], [0, 1.4, -2.0], 0.06));
  return mergeParts(parts);
}
// Yama's buffalo (Mahisha): heavy, head low, the great sweeping horns; back about 1.3 m above its feet (fighter.js
// RIDE_SEAT puts the rider's seat there). Faces +z.
function buffaloGeo() {
  const sph = new THREE.SphereGeometry(1, 16, 10), cyl = new THREE.CylinderGeometry(1, 0.8, 1, 10);
  // body, broad shoulders, the hump over them, the head carried low, the muzzle
  const parts = [{ g: sph, m: place(0, 0.92, -0.1, 0.62, 0.45, 1.15) }, { g: sph, m: place(0, 1.1, 0.5, 0.74, 0.52, 0.62) },
    { g: sph, m: place(0, 1.42, 0.4, 0.44, 0.32, 0.5) },
    { g: sph, m: place(0, 0.78, 1.3, 0.34, 0.36, 0.46) }, { g: sph, m: place(0, 0.56, 1.66, 0.25, 0.21, 0.25) }];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 18; i++) { const u = i / 17, r = 0.13 - u * 0.1; parts.push({ g: sph, m: place(s * (0.26 + Math.sin(u * 2.2) * 0.75), 1.0 + u * u * 0.45, 1.36 - u * u * 0.55, r, r, r), limb: [0, 0, 0, 1] }); }
    parts.push({ g: sph, m: place(s * 0.32, 0.92, 1.18, 0.14, 0.09, 0.07) });
    parts.push({ g: sph, m: place(s * 0.22, 0.86, 1.6, 0.06, 0.045, 0.05), limb: [0, 0, 0, 2] });      // the eyes (part 2: they glow)
  }
  for (const [x, z, ph] of [[-0.36, 0.7, 0], [0.36, 0.7, Math.PI], [-0.36, -0.85, Math.PI], [0.36, -0.85, 0]]) parts.push({ g: cyl, m: place(x, 0.38, z, 0.16, 0.8, 0.16), limb: [ph, 0.78, z, 0] });
  parts.push(rod(new THREE.CylinderGeometry(1, 1, 1, 6), [0, 1.05, -1.2], [0, 0.45, -1.4], 0.04));
  return mergeParts(parts);
}
// ---- round 4 shapes (built once)
// a Yamaduta, Yama's messenger: a tall robe of shadow under a rounded cowl (a cowl, never a pointed hood), broad
// shoulders, a girdle, the right arm out to cast the noose, a coiled noose (the pasha) hanging from the left hand.
// Dignified, not a corpse: a standing figure of the dark. Faces +z, feet at y = 0, about 2.1 m; eyes part 2, rope part 1
function dutaGeo() {
  const sph = new THREE.SphereGeometry(1, 14, 10), cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
  const cowl = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);      // a cap of sphere: the open side faces down
  const ring = new THREE.TorusGeometry(1, 0.13, 6, 18);
  const parts = [{ g: new THREE.CylinderGeometry(0.24, 0.6, 1.5, 18, 3, true), m: place(0, 0.75, 0, 1, 1, 1) },
    { g: new THREE.CylinderGeometry(0.42, 0.66, 0.9, 18, 1, true), m: place(0, 0.45, -0.04, 1, 1, 1) },      // the outer mantle, falling to the ground
    { g: sph, m: place(0, 1.42, 0, 0.32, 0.36, 0.24) }, { g: sph, m: place(0, 1.62, -0.02, 0.42, 0.14, 0.25) },      // chest, shoulders
    { g: ring, m: place(0, 1.12, 0, 0.27, 0.27, 0.27, 0, 0, 1), limb: [0, 0, 0, 1] },      // the girdle
    { g: sph, m: place(0, 1.86, 0.02, 0.13, 0.16, 0.14) },      // the head, deep in the cowl
    { g: cowl, m: place(0, 1.84, -0.03, 0.2, 0.24, 0.21, 0, 0.55, -1) },      // the cowl: its crown tipped back, the face open
    { g: cowl, m: place(0, 1.68, -0.06, 0.3, 0.2, 0.26, 0, 1, -0.6) }];      // the cowl's fall over the shoulders
  for (const s of [-1, 1]) parts.push({ g: sph, m: place(s * 0.055, 1.88, 0.12, 0.03, 0.016, 0.02), limb: [0, 0, 0, 2] });
  parts.push(rod(cyl, [-0.38, 1.6, 0.02], [-0.33, 1.54, 0.62], 0.08), { g: sph, m: place(-0.33, 1.54, 0.66, 0.08, 0.08, 0.08) });      // right arm reaching out
  parts.push(rod(cyl, [0.38, 1.58, 0], [0.44, 1.1, 0.16], 0.08), { g: sph, m: place(0.44, 1.08, 0.18, 0.075, 0.075, 0.075) });
  for (let i = 0; i < 3; i++) parts.push({ g: ring, m: place(0.46 + i * 0.012, 0.86 - i * 0.03, 0.2, 0.15 - i * 0.015, 0.2 - i * 0.02, 0.15, 1, 0, 0.15), limb: [0, 0, 0, 1] });      // the coiled noose
  return mergeParts(parts);
}
// Varuna's makara, a creature of water: the curled snout, the jaws, a long body and a fish's tail fin. Along +z, about 2.8 m
function makaraGeo() {
  const sph = new THREE.SphereGeometry(1, 14, 10), parts = [{ g: sph, m: place(0, 0.02, 0.9, 0.25, 0.21, 0.36) }, { g: sph, m: place(0, -0.1, 1.08, 0.16, 0.07, 0.26) }];
  for (let i = 0; i < 5; i++) { const u = i / 4; parts.push({ g: sph, m: place(0, 0.1 + u * u * 0.42, 1.22 + Math.sin(u * 1.6) * 0.3, 0.12 - u * 0.06, 0.12 - u * 0.06, 0.12 - u * 0.06) }); }
  for (let i = 0; i < 7; i++) { const u = i / 6, r = 0.3 - u * 0.2; parts.push({ g: sph, m: place(0, 0.02 - u * 0.05, 0.55 - u * 1.7, r, r * 0.95, 0.32) }); }
  for (const s of [-1, 1]) {
    parts.push({ g: sph, m: place(s * 0.17, 0.12, 0.98, 0.04, 0.04, 0.04), limb: [0, 0, 0, 1] });
    parts.push({ g: sph, m: place(s * 0.22, -0.02, -1.4, 0.05, 0.3, 0.26, s * 0.6, 0.5, -0.6) }, { g: sph, m: place(s * 0.26, -0.2, 0.45, 0.06, 0.18, 0.1, s, -0.6, 0.2) });
  }
  parts.push({ g: sph, m: place(0, 0.3, 0.2, 0.035, 0.18, 0.36) });
  return mergeParts(parts);
}
// Vayu's antelope (the blackbuck), made of wind: slender body, long legs that swing on the hips, spiralled horns (part 1).
// Faces +z, feet at y = 0, about 1 m at the shoulder
function antelopeGeo() {
  const sph = new THREE.SphereGeometry(1, 14, 10), cyl = new THREE.CylinderGeometry(1, 0.6, 1, 8);
  const parts = [{ g: sph, m: place(0, 0.98, 0, 0.24, 0.26, 0.6) }, { g: sph, m: place(0, 1.02, 0.38, 0.22, 0.28, 0.28) }, { g: sph, m: place(0, 1.0, -0.38, 0.22, 0.25, 0.26) },
    rod(cyl, [0, 1.12, 0.52], [0, 1.52, 0.78], 0.085), { g: sph, m: place(0, 1.58, 0.88, 0.09, 0.1, 0.2) }];
  for (const s of [-1, 1]) {
    parts.push({ g: sph, m: place(s * 0.09, 1.68, 0.82, 0.03, 0.08, 0.05, s, 1, -0.4) });
    const h = [[s * 0.05, 1.66, 0.84], [s * 0.1, 1.86, 0.76], [s * 0.07, 2.04, 0.66], [s * 0.12, 2.2, 0.58]];
    for (let i = 0; i < 3; i++) parts.push({ ...rod(cyl, h[i], h[i + 1], 0.03 - i * 0.008), limb: [0, 0, 0, 1] });
  }
  for (const [x, z, ph] of [[-0.14, 0.38, 0], [0.14, 0.38, Math.PI], [-0.14, -0.4, Math.PI], [0.14, -0.4, 0]]) parts.push({ ...rod(cyl, [x, 0.9, z], [x, 0.02, z + 0.04], 0.05), limb: [ph, 0.9, z, 0] });
  parts.push(rod(cyl, [0, 1.08, -0.62], [0, 0.9, -0.72], 0.04));
  return mergeParts(parts);
}
// a stone hand rising out of the ground, palm toward +z, fingers curling over it; about 1.5 m. Stone colours (matStone)
function handGeo() {
  const box = new THREE.BoxGeometry(1, 1, 1), S = [0.62, 0.6, 0.57], S2 = [0.5, 0.48, 0.45];
  const parts = [{ g: box, m: place(0, 0.45, -0.02, 0.36, 0.9, 0.3), c: S2 }, { g: box, m: place(0, 1.0, 0, 0.44, 0.42, 0.2), c: S }];
  for (let i = 0; i < 4; i++) {
    const x = -0.16 + i * 0.107, l = i === 0 || i === 3 ? 0.24 : 0.3;
    parts.push({ g: box, m: place(x, 1.32, 0.04, 0.085, l, 0.1, 0, 1, 0.35), c: S }, { g: box, m: place(x, 1.52, 0.2, 0.08, l * 0.8, 0.09, 0, 0.6, 1), c: S });
  }
  parts.push({ g: box, m: place(0.26, 1.02, 0.1, 0.09, 0.3, 0.1, 0.6, 1, 0.5), c: S });
  return rockColors(mergeParts(parts), false);
}
// the scales of judgment (Dharma Tula): a handle, the beam and two pans on cords, in gold; held at the top, about 0.9 m wide
function scalesGeo() {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 10), sph = new THREE.SphereGeometry(1, 12, 8), G = GOLD, G2 = [0.85, 0.6, 0.22];
  const parts = [rod(cyl, [0, 0.12, 0], [0, -0.06, 0], 0.018, G2), { g: sph, m: place(0, 0.14, 0, 0.035, 0.035, 0.035), c: G }, rod(cyl, [-0.42, -0.04, 0], [0.42, -0.04, 0], 0.014, G),
    { g: sph, m: place(0, -0.04, 0, 0.03, 0.05, 0.03), c: G }];
  for (const s of [-1, 1]) {
    parts.push({ g: cyl, m: place(s * 0.4, -0.5, 0, 0.13, 0.02, 0.13), c: G });
    for (let i = 0; i < 3; i++) { const a = i * 2.094; parts.push(rod(cyl, [s * 0.4, -0.05, 0], [s * 0.4 + Math.cos(a) * 0.11, -0.49, Math.sin(a) * 0.11], 0.004, G2)); }
  }
  return mergeParts(parts);
}
// a havan kund: a square fire altar of brick in two steps, a dark hearth (centre at y = 0, 0.9 m across)
function kundGeo() {
  const box = new THREE.BoxGeometry(1, 1, 1), B = [0.72, 0.42, 0.3], B2 = [0.6, 0.36, 0.26], parts = [{ g: box, m: place(0, 0.02, 0, 0.6, 0.04, 0.6), c: [0.08, 0.05, 0.04] }];
  for (const [w, h, c] of [[0.9, 0.12, B2], [0.72, 0.24, B]]) for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2, cx = Math.sin(a) * (w - 0.1) / 2, cz = Math.cos(a) * (w - 0.1) / 2;
    parts.push({ g: box, m: place(cx, h / 2, cz, s % 2 ? 0.1 : w, h, s % 2 ? w : 0.1), c });
  }
  return mergeParts(parts);
}
// a young tree for Vasundhara: a slender trunk, three branches, clusters of leaves and blossoms (base at y = 0, 1.3 m)
function saplingGeo() {
  const cyl = new THREE.CylinderGeometry(0.6, 1, 1, 7), sph = new THREE.SphereGeometry(1, 10, 7), W = [0.38, 0.25, 0.15];
  const parts = [rod(cyl, [0, 0, 0], [0.03, 1.05, 0.02], 0.05, W)];
  for (const [x, y, z] of [[0.32, 0.95, 0.1], [-0.28, 0.85, -0.12], [0.05, 1.2, -0.3]]) parts.push(rod(cyl, [0.02, y - 0.3, 0], [x, y, z], 0.022, W));
  for (const [x, y, z, r] of [[0.32, 1.05, 0.1, 0.2], [-0.28, 0.95, -0.12, 0.18], [0.05, 1.3, -0.3, 0.2], [0.03, 1.25, 0.05, 0.24], [0.15, 1.15, -0.1, 0.16]]) parts.push({ g: sph, m: place(x, y, z, r, r * 0.8, r), c: LEAF });
  for (const [x, y, z] of [[0.38, 1.18, 0.2], [-0.32, 1.08, -0.02], [0.12, 1.45, -0.28], [-0.05, 1.42, 0.12]]) parts.push({ g: sph, m: place(x, y, z, 0.045, 0.045, 0.045), c: PETAL });
  return mergeParts(parts);
}
// a tuft of grass with two flowers (base at y = 0, about 0.4 m)
function tuftGeo() {
  const cone = new THREE.ConeGeometry(1, 1, 4), sph = new THREE.SphereGeometry(1, 8, 6), parts = [];
  for (let i = 0; i < 7; i++) { const a = i * 0.9, l = 0.28 + (i % 3) * 0.07, tx = Math.cos(a) * 0.35, tz = Math.sin(a) * 0.35; parts.push({ g: cone, m: place(tx * l * 0.5, l / 2, tz * l * 0.5, 0.025, l, 0.012, tx, 1, tz), c: [0.25 + (i % 2) * 0.08, 0.55, 0.16] }); }
  parts.push({ g: sph, m: place(0.06, 0.4, 0.03, 0.05, 0.035, 0.05), c: [1, 0.85, 0.25] }, { g: sph, m: place(-0.08, 0.34, -0.05, 0.045, 0.03, 0.045), c: PETAL });
  return mergeParts(parts);
}

// ---------------------------------------------------------------- batches
class IG {   // immediate instanced group
  constructor(geo, mat, cap, parent, order) {
    const g = geo.clone();
    this.ap = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.ac = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP', this.ap); g.setAttribute('aC', this.ac);
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false;
    this.mesh.renderOrder = order || 0;
    this.cap = cap; this.n = 0;
    parent.add(this.mesh);
  }
  begin() { this.n = 0; }
  add(m, p0, p1, p2, p3, c0, c1, c2, c3) {
    const i = this.n; if (i >= this.cap) return;
    m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const a = this.ap.array, c = this.ac.array, j = i * 4;
    a[j] = p0; a[j + 1] = p1; a[j + 2] = p2; a[j + 3] = p3;
    c[j] = c0; c[j + 1] = c1; c[j + 2] = c2; c[j + 3] = c3;
    this.n = i + 1;
  }
  end() {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    if (this.n > 0) { this.mesh.instanceMatrix.needsUpdate = true; this.ap.needsUpdate = true; this.ac.needsUpdate = true; }
  }
}

class Bill {  // immediate camera-facing quads
  constructor(cap, mat, parent, order) {
    const base = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position);
    const mk = (n) => new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage);
    this.ip = mk(3); this.iv = mk(3); this.ic = mk(4); this.ia = mk(4);
    g.setAttribute('iPos', this.ip); g.setAttribute('iVel', this.iv); g.setAttribute('iCol', this.ic); g.setAttribute('iPar', this.ia);
    g.instanceCount = 0;
    this.geo = g; this.cap = cap; this.n = 0;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false;
    parent.add(this.mesh);
  }
  begin() { this.n = 0; }
  push(x, y, z, vx, vy, vz, size, stretch, rot, r, g, b, a, w) {
    const i = this.n; if (i >= this.cap) return;
    const p = this.ip.array, v = this.iv.array, c = this.ic.array, q = this.ia.array, j = i * 3, k = i * 4;
    p[j] = x; p[j + 1] = y; p[j + 2] = z; v[j] = vx; v[j + 1] = vy; v[j + 2] = vz;
    c[k] = r; c[k + 1] = g; c[k + 2] = b; c[k + 3] = a;
    q[k] = size; q[k + 1] = stretch; q[k + 2] = rot; q[k + 3] = w;
    this.n = i + 1;
  }
  end() {
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n > 0) { this.ip.needsUpdate = true; this.iv.needsUpdate = true; this.ic.needsUpdate = true; this.ia.needsUpdate = true; }
  }
}

class PSys {  // retained particles, CPU simulated
  constructor(cap, mat, parent, order) {
    this.cap = cap; this.n = 0; this.over = 0;
    const F = () => new Float32Array(cap);
    this.px = F(); this.py = F(); this.pz = F(); this.vx = F(); this.vy = F(); this.vz = F();
    this.age = F(); this.life = F(); this.s0 = F(); this.s1 = F(); this.r = F(); this.g = F(); this.b = F(); this.a = F();
    this.grav = F(); this.drag = F(); this.st = F(); this.w = F(); this.rot = F(); this.spin = F(); this.heat = F();
    this.cfg = new Float32Array(6);
    this.bill = new Bill(cap, mat, parent, order);
  }
  // style for the following emits: gravity (m/s2, negative rises), drag (1/s), stretch (s), shape, additive 0..1, heat (fire colour cooling)
  style(grav, drag, st, shape, add, heat) { const c = this.cfg; c[0] = grav; c[1] = drag; c[2] = st; c[3] = shape + clamp(add, 0, 1) * 0.99; c[4] = heat; }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a) {
    let i = this.n;
    if (i < this.cap) this.n = i + 1; else { i = this.over; this.over = (this.over + 1) % this.cap; }
    const c = this.cfg;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = Math.max(0.02, life); this.s0[i] = s0; this.s1[i] = s1;
    this.r[i] = r; this.g[i] = g; this.b[i] = b; this.a[i] = a;
    this.grav[i] = c[0]; this.drag[i] = c[1]; this.st[i] = c[2]; this.w[i] = c[3]; this.heat[i] = c[4];
    this.rot[i] = Math.random() * TAU; this.spin[i] = (Math.random() - 0.5) * (c[3] >= 2 && c[3] < 3 ? 0.8 : 4);
  }
  copy(d, s) {
    this.px[d] = this.px[s]; this.py[d] = this.py[s]; this.pz[d] = this.pz[s]; this.vx[d] = this.vx[s]; this.vy[d] = this.vy[s]; this.vz[d] = this.vz[s];
    this.age[d] = this.age[s]; this.life[d] = this.life[s]; this.s0[d] = this.s0[s]; this.s1[d] = this.s1[s];
    this.r[d] = this.r[s]; this.g[d] = this.g[s]; this.b[d] = this.b[s]; this.a[d] = this.a[s];
    this.grav[d] = this.grav[s]; this.drag[d] = this.drag[s]; this.st[d] = this.st[s]; this.w[d] = this.w[s];
    this.rot[d] = this.rot[s]; this.spin[d] = this.spin[s]; this.heat[d] = this.heat[s];
  }
  step(dt) {
    const B = this.bill; B.begin();
    for (let i = 0; i < this.n; i++) {
      const age = this.age[i] + dt;
      if (age >= this.life[i]) { this.n--; if (i < this.n) this.copy(i, this.n); i--; continue; }
      this.age[i] = age;
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= dr; this.vz[i] *= dr; this.vy[i] = this.vy[i] * dr - this.grav[i] * dt;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.spin[i] * dt;
      const f = age / this.life[i], h = this.heat[i];
      const fade = Math.min(1, age * 20) * (1 - f) * (1 - f * 0.3);
      B.push(this.px[i], this.py[i], this.pz[i], this.vx[i], this.vy[i], this.vz[i], this.s0[i] + (this.s1[i] - this.s0[i]) * f, this.st[i], this.rot[i],
        this.r[i], this.g[i] * (1 - 0.6 * h * f), this.b[i] * (1 - 0.95 * h * f), this.a[i] * fade, this.w[i]);
    }
    if (this.over >= this.n) this.over = 0;
    B.end();
  }
}

class Ribbon {   // all trails, one draw
  constructor(capV, mat, parent, order = 2) {
    const g = new THREE.BufferGeometry();
    this.p = new THREE.BufferAttribute(new Float32Array(capV * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.c = new THREE.BufferAttribute(new Float32Array(capV * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.t = new THREE.BufferAttribute(new Float32Array(capV * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.p); g.setAttribute('c', this.c); g.setAttribute('tuv', this.t);
    g.setDrawRange(0, 0);
    this.geo = g; this.cap = capV; this.n = 0;
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false;
    parent.add(this.mesh);
    const K = Math.max(TK, PMAX) + 1;
    this.tx = new Float32Array(K); this.ty = new Float32Array(K); this.tz = new Float32Array(K); this.tu = new Float32Array(K);
    this.sx = new Float32Array(K); this.sy = new Float32Array(K); this.sz = new Float32Array(K);
  }
  // a camera-facing strip through n points of P (x, y, z each): lightning, ropes of light, streams. Width w0 at the
  // first point to w1 at the last; mode goes to tuv.z (BOLT_FS: 0 lightning, 1 soft band)
  poly(P, n, w0, w1, r, g, b, a, mode, cx, cy, cz) {
    if (n < 2) return;
    if (n > PMAX) n = PMAX;
    if (this.n + (n - 1) * 6 > this.cap) return;
    for (let i = 0; i < n; i++) {
      const i0 = i > 0 ? i - 1 : i, i1 = i < n - 1 ? i + 1 : i, j = i * 3;
      const ax = P[i0 * 3] - P[i1 * 3], ay = P[i0 * 3 + 1] - P[i1 * 3 + 1], az = P[i0 * 3 + 2] - P[i1 * 3 + 2];
      const px = P[j], py = P[j + 1], pz = P[j + 2], vx = cx - px, vy = cy - py, vz = cz - pz;
      let sx = ay * vz - az * vy, sy = az * vx - ax * vz, sz = ax * vy - ay * vx;
      const l = Math.sqrt(sx * sx + sy * sy + sz * sz), u = i / (n - 1), w = (w0 + (w1 - w0) * u) * 0.5 / (l > 1e-6 ? l : 1);
      if (l <= 1e-6) { sx = 0; sy = 1; sz = 0; }
      this.tx[i] = px; this.ty[i] = py; this.tz[i] = pz; this.tu[i] = u; this.sx[i] = sx * w; this.sy[i] = sy * w; this.sz[i] = sz * w;
    }
    const Pp = this.p.array, C = this.c.array, T = this.t.array;
    for (let i = 0; i < n - 1; i++) {
      for (let q = 0; q < 6; q++) {
        const k = q === 0 || q === 1 || q === 3 ? i : i + 1, side = q === 1 || q === 3 || q === 4 ? 1 : -1, v = this.n;
        Pp[v * 3] = this.tx[k] + this.sx[k] * side; Pp[v * 3 + 1] = this.ty[k] + this.sy[k] * side; Pp[v * 3 + 2] = this.tz[k] + this.sz[k] * side;
        C[v * 4] = r; C[v * 4 + 1] = g; C[v * 4 + 2] = b; C[v * 4 + 3] = a;
        T[v * 3] = this.tu[k]; T[v * 3 + 1] = side; T[v * 3 + 2] = mode;
        this.n = v + 1;
      }
    }
  }
  begin() { this.n = 0; }
  vert(i, k, side, r, g, b, a, add) {
    const n = this.n, P = this.p.array, C = this.c.array, T = this.t.array;
    P[n * 3] = this.tx[i] + this.sx[i] * side; P[n * 3 + 1] = this.ty[i] + this.sy[i] * side; P[n * 3 + 2] = this.tz[i] + this.sz[i] * side;
    C[n * 4] = r; C[n * 4 + 1] = g; C[n * 4 + 2] = b; C[n * 4 + 3] = a * (1 - this.tu[i]);
    T[n * 3] = this.tu[i]; T[n * 3 + 1] = side; T[n * 3 + 2] = add;
    this.n = n + 1;
  }
  // tr: ring buffer (x,y,z,time) of a record; head = live position when hasHead
  strip(tr, tn, th, hasHead, hx, hy, hz, now, life, width, r, g, b, a, add, cx, cy, cz) {
    let m = 0;
    if (hasHead) { this.tx[0] = hx; this.ty[0] = hy; this.tz[0] = hz; this.tu[0] = 0; m = 1; }
    for (let k = 0; k < tn; k++) {
      const j = ((th - k + TK) % TK) * 4, u = (now - tr[j + 3]) / life;
      if (u >= 1 || u < 0) break;
      // the newest point usually equals the live head: skip it, a zero-length first segment twists the ribbon
      if (k === 0 && hasHead && Math.abs(tr[j] - hx) + Math.abs(tr[j + 1] - hy) + Math.abs(tr[j + 2] - hz) < 1e-4) continue;
      this.tx[m] = tr[j]; this.ty[m] = tr[j + 1]; this.tz[m] = tr[j + 2]; this.tu[m] = u; m++;
    }
    if (m < 2 || this.n + (m - 1) * 6 > this.cap) return;
    for (let i = 0; i < m; i++) {
      const i0 = i > 0 ? i - 1 : i, i1 = i < m - 1 ? i + 1 : i;
      const ax = this.tx[i0] - this.tx[i1], ay = this.ty[i0] - this.ty[i1], az = this.tz[i0] - this.tz[i1];
      const vx = cx - this.tx[i], vy = cy - this.ty[i], vz = cz - this.tz[i];
      let sx = ay * vz - az * vy, sy = az * vx - ax * vz, sz = ax * vy - ay * vx;
      const l = Math.sqrt(sx * sx + sy * sy + sz * sz), w = width * 0.5 * Math.pow(1 - this.tu[i] * 0.92, 0.8) / (l > 1e-6 ? l : 1);
      if (l <= 1e-6) { sx = 0; sy = 1; sz = 0; }
      this.sx[i] = sx * w; this.sy[i] = sy * w; this.sz[i] = sz * w;
    }
    for (let i = 0; i < m - 1; i++) {
      this.vert(i, 0, -1, r, g, b, a, add); this.vert(i, 0, 1, r, g, b, a, add); this.vert(i + 1, 0, -1, r, g, b, a, add);
      this.vert(i, 0, 1, r, g, b, a, add); this.vert(i + 1, 0, 1, r, g, b, a, add); this.vert(i + 1, 0, -1, r, g, b, a, add);
    }
  }
  end() {
    this.geo.setDrawRange(0, this.n); this.mesh.visible = this.n > 0;
    if (this.n > 0) { this.p.needsUpdate = true; this.c.needsUpdate = true; this.t.needsUpdate = true; }
  }
}

// ---------------------------------------------------------------- the module
export function createVfx(scene, ctx) {
  ctx = ctx || {};
  const U = { value: 0 }, NOISE = { value: noiseTex() };
  const root = new THREE.Group(); root.name = 'vfx'; scene.add(root);

  const shaderMat = (vs, fs, o) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: U, uNoise: NOISE }, vertexShader: HEAD + vs, fragmentShader: HEAD + fs,
      transparent: true, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    if (o) Object.assign(m, o);
    return m;
  };
  const matBill = shaderMat(BILL_VS, BILL_FS);
  const matFire = shaderMat(FIRE_VS, FIRE_FS);
  const matWater = shaderMat(WATER_VS, WATER_FS, { side: THREE.DoubleSide, depthWrite: true });
  const matIce = shaderMat(ICE_VS, ICE_FS);
  const matFunnel = shaderMat(FUNNEL_VS, FUNNEL_FS, { side: THREE.DoubleSide });
  const matFlame = shaderMat(FLAME_VS, FLAME_FS, { side: THREE.DoubleSide });
  const matCresc = shaderMat(CRESC_VS, CRESC_FS, { side: THREE.DoubleSide });
  const matDisc = shaderMat(DISC_VS, DISC_FS, { side: THREE.DoubleSide });
  const matShield = shaderMat(SHIELD_VS, SHIELD_FS, { side: THREE.DoubleSide });
  const matDecal = shaderMat(DECAL_VS, DECAL_FS, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const matRib = shaderMat(RIB_VS, RIB_FS, { side: THREE.DoubleSide });
  const matStone = new THREE.MeshStandardMaterial({ color: 0xa39684, roughness: 0.92, metalness: 0, flatShading: true, vertexColors: true });
  patchStone(matStone, U, NOISE);
  const matOrb = shaderMat(ORB_VS, ORB_FS, { side: THREE.DoubleSide });
  const matSpirit = shaderMat(SPIRIT_VS, SPIRIT_FS), matSpiritD = shaderMat(SPIRIT_VS, SPIRIT_FS, { depthWrite: true });      // the buffalo is near-solid shadow: depth keeps its inner shells hidden
  const matBolt = shaderMat(RIB_VS, BOLT_FS, { side: THREE.DoubleSide });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.65, roughness: 0.3, emissive: 0x2a1c06 });

  const gSphere = new THREE.SphereGeometry(1, 20, 14);
  const gRock = rockGeo(1, 0.22), gChunk = rockGeo(0, 0.3), gCol = columnGeo(), gCrys = crystalGeo();
  const gCyl = new THREE.CylinderGeometry(1, 1, 1, 32, 8, true); gCyl.translate(0, 0.5, 0);
  const gSheet = new THREE.PlaneGeometry(1, 1, 16, 4); gSheet.translate(0, 0.5, 0);
  const gDecal = new THREE.PlaneGeometry(2, 2); gDecal.rotateX(-Math.PI / 2);
  const gDisc = new THREE.RingGeometry(0.05, 1, 40, 2);
  const gShield = new THREE.SphereGeometry(1, 24, 12, Math.PI / 2 - 0.95, 1.9, Math.PI / 2 - 0.8, 1.6);
  const gCresc = crescentGeo(), gWave = waveGeo(), gFist = fistGeo();
  const gOrb = new THREE.SphereGeometry(1, 18, 12), gVajra = vajraGeo(), gDanda = dandaGeo(), gEle = elephantGeo(), gBuf = buffaloGeo();

  // draw order: decals 0, solids, ice 1, smoke 3, trails 2, particles 4, glows 5
  const decals = new IG(gDecal, matDecal, 224, root, 0);      // ~24 of them are light pools (pickLights)
  const columns = new IG(gCol, matStone, 48, root, 0);
  const rocks = new IG(gRock, matStone, 96, root, 0);
  const chunks = new IG(gChunk, matStone, 220, root, 0);
  columns.mesh.castShadow = columns.mesh.receiveShadow = true; rocks.mesh.castShadow = rocks.mesh.receiveShadow = true;
  const ices = new IG(gCrys, matIce, 96, root, 1);
  const iceChunks = new IG(gCrys, matIce, 220, root, 1);
  const waterG = new IG(gSphere, matWater, 72, root, 1);
  const columnsW = new IG(gCyl, matWater, 12, root, 1);
  const waves = new IG(gWave, matWater, 4, root, 1);
  const fireG = new IG(gSphere, matFire, 112, root, 3);
  const flames = new IG(gCyl, matFlame, 64, root, 3);
  const sheets = new IG(gSheet, matFlame, 16, root, 3);
  const funnels = new IG(gCyl, matFunnel, 32, root, 3);
  const crescs = new IG(gCresc, matCresc, 256, root, 3);
  const discs = new IG(gDisc, matDisc, 12, root, 3);
  const shields = new IG(gShield, matShield, 8, root, 3);
  // Indra and Yama: plasma, force, mirror and shroud (orbs), storm clouds, the thrown vajra and danda, the spirit beasts
  const orbs = new IG(gOrb, matOrb, 96, root, 3);
  const clouds = new IG(gOrb, matOrb, 72, root, 3);
  const vajras = new IG(gVajra, matMetal, 8, root, 1);
  const staffs = new IG(gDanda, matMetal, 8, root, 1);
  const elephants = new IG(gEle, matSpirit, 4, root, 3);
  const buffalos = new IG(gBuf, matSpiritD, 8, root, 3);
  vajras.mesh.castShadow = staffs.mesh.castShadow = true;
  const fists = [];
  for (let i = 0; i < 2; i++) {
    const m = new THREE.Mesh(gFist, matStone); m.visible = false; m.castShadow = m.receiveShadow = true; root.add(m); fists.push(m);
  }
  const rib = new Ribbon(9000, matRib, root);
  const bolts = new Ribbon(40000, matBolt, root, 5);      // every lightning bolt, rope of light, drain stream and rainbow: one draw
  const P = {
    fire: new PSys(2000, matBill, root, 4), water: new PSys(1600, matBill, root, 4), earth: new PSys(900, matBill, root, 4),      // water: room for Varuna's rain over the realm
    wind: new PSys(1400, matBill, root, 4), smoke: new PSys(900, matBill, root, 3),
  };
  const PS = [P.smoke, P.fire, P.water, P.earth, P.wind];
  const glow = new Bill(480, matBill, root, 5);      // six fighters' wrath auras and finishers on top of the spells
  // round 4: the realm answering, the finishers, the emotes (each one draw call, and none while empty)
  const matPlant = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const dutas = new IG(dutaGeo(), matSpiritD, 8, root, 3);
  const makaras = new IG(makaraGeo(), matSpirit, 2, root, 3);
  const antelopes = new IG(antelopeGeo(), matSpirit, 2, root, 3);
  const hands = new IG(handGeo(), matStone, 8, root, 0);
  const scalesG = new IG(scalesGeo(), matMetal, 2, root, 1);
  const kunds = new IG(kundGeo(), matStone, 2, root, 0);
  const saplings = new IG(saplingGeo(), matPlant, 2, root, 0);
  const tufts = new IG(tuftGeo(), matPlant, 24, root, 0);
  const iceBalls = new IG(gSphere, matIce, 4, root, 1);
  const skyC = new IG(gOrb, matOrb, 40, root, 3);
  hands.mesh.castShadow = kunds.mesh.castShadow = saplings.mesh.castShadow = true;
  const IGS = [decals, columns, rocks, chunks, ices, iceChunks, waterG, columnsW, waves, fireG, flames, sheets, funnels, crescs, discs, shields, orbs, clouds, vajras, staffs, elephants, buffalos,
    dutas, makaras, antelopes, hands, scalesG, kunds, saplings, tufts, iceBalls, skyC];
  // the mounts (mounts.js): two of each, made once (a ride and an emote at the same time); hidden while unused
  // (their own group beside the effects root: hidden as a whole while unused, so nothing under the root stands for them)
  const MNT = [], mroot = new THREE.Group(); mroot.name = 'vfx-mounts'; scene.add(mroot);
  for (const kind of ['airavata', 'airavata', 'buffalo', 'buffalo']) {
    let m = null; try { m = createMount(kind, { quality: ctx.quality }); } catch (e) { m = null; }
    if (!m) continue;
    m.group.visible = false; mroot.add(m.group);
    const mats = []; for (const o of m.meshes) if (o.material && mats.indexOf(o.material) < 0) mats.push(o.material);
    MNT.push({ m, kind, seen: -9, who: null, op: 1, mats, t0: 0 });
  }
  // arcs: lightning and its kin, each drawn for a moment and re-rolled 20 times a second so it crackles (lightning.js)
  const NA = 48, arcs = []; let ari = 0, bph = 0;
  for (let i = 0; i < NA; i++) arcs.push({ t: 1, dur: 0, kind: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, w: 0.1, r: 1, g: 1, b: 1, hr: 1, hg: 1, hb: 1, pow: 1, seed: 0 });
  const BP = new Float32Array(PMAX * 3), FP = new Float32Array(17 * 3), CP = new Float32Array(8 * 3);

  // real point lights: NLMAX made once; the quality tier (quality.js writes scene.userData.fxLights) says how many are
  // switched on. The visible count only changes with the tier, so lit materials recompile once per tier change, never per frame.
  const NLMAX = 12, lights = []; let NL = 6;
  for (let i = 0; i < NLMAX; i++) { const l = new THREE.PointLight(0xffffff, 0, 14, 2); l.castShadow = false; l.visible = i < NL; root.add(l); lights.push(l); }
  scene.userData.fxLightObjs = lights;      // quality.js precompiles every tier's light count ahead, so a tier switch never stalls on shaders
  // heat / wind distortion sources for the screen-space pass in quality.js (high and ultra): x, y, z, radius, strength, kind (0 heat, 1 wind)
  const NH = 8, HC = 24, hcd = new Float32Array(HC * 6); let hcn = 0;
  const heatOut = { n: 0, data: new Float32Array(NH * 6) };
  scene.userData.fxHeat = heatOut;
  const LC = 64, lcx = new Float32Array(LC), lcy = new Float32Array(LC), lcz = new Float32Array(LC), lcr = new Float32Array(LC),
    lcg = new Float32Array(LC), lcb = new Float32Array(LC), lci = new Float32Array(LC), lcp = new Float32Array(LC), lcf = new Uint8Array(LC);
  let lcn = 0;
  // the light slots' last source and brightness (pickLights)
  const lsx = new Float32Array(NLMAX), lsy = new Float32Array(NLMAX), lsz = new Float32Array(NLMAX), lsI = new Float32Array(NLMAX), lsT = new Float32Array(NLMAX), lsU = new Uint8Array(NLMAX);

  // scratch
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3();
  const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const AX = new THREE.Vector3(0, 0, 1), AY = new THREE.Vector3(0, 1, 0), _ax = new THREE.Vector3();
  let camx = 0, camy = 10, camz = 20, hasCam = false, tm = 0;

  // records
  const newRec = () => ({
    cat: 0, key: null, el: '', kind: '', what: '', pow: 1, seen: 0, fade: 0, fadeDur: 0.25, age: 0, life: 0, born: 0,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, dx: 0, dy: 0, dz: 1, r: 0.25, h: 0, w: 1, d: 1, x1: 0, z1: 0, seg: false,
    hp: 1, maxHp: 1, rise: 1, wait: 0, sx: NaN, sy: NaN, sz: NaN, dl: 0, w0: 0, owner: '', burst: false, ox: 0, oy: 0, oz: 0, gy: 0, yaw0: 0, seed: 0, acc: 0, acc2: 0, acc3: 0,
    molten: false, lit: false, broke: false, melted: false, isNew: true, axx: 0, axy: 1, axz: 0, spin: 0, tgt: '', i: -1, bw: 0, af: null, fl: 0, fli: 0, jd: 0,
    tr: new Float32Array(TK * 4), tn: 0, th: 0, tl: 0.2, tw: 0.3, tc: WHITE, ta: 0.5, tadd: 1,
  });
  const pool = []; for (let i = 0; i < 160; i++) pool.push(newRec());
  const live = []; let liveN = 0;
  const maps = [new Map(), new Map(), new Map()];
  const newTr = () => ({ tr: new Float32Array(TK * 4), tn: 0, th: 0 });
  // per fighter: accumulators (frate), dash trail (tr), melee limb trails (mt, mt2), flight trails (ft, ft2)
  const newF = () => ({ f: null, seen: 0, seed: 0, mfl: -9, prevFrozen: 0, prevCharge: 0, prevArmor: 0, prevHeld: 0, guardT: 0, heldT: -9, mLimb: -1, mAt: 0,
    ac: new Float32Array(24), tr: new Float32Array(TK * 4), tn: 0, th: 0, mt: newTr(), mt2: newTr(), ft: newTr(), ft2: newTr(),
    // round 4: act time last frame and now (beats crossed), the act they belong to, wrath shown (eased), the dissolve of a
    // finished deva (start, element), the Flurry's after-images (ring of x, y, z, time)
    fp: -1, fc: 0, ract: '', rk: 0, dissT: -9, dissE: '', aiT: 0, ai: new Float32Array(32), aiH: 0 });
  const fmap = new Map(), fpool = [], flive = []; let fliveN = 0;
  for (let i = 0; i < 12; i++) fpool.push(newF());
  let frame = 0;

  // transients
  const NF = 72, fl = []; let fli = 0;
  for (let i = 0; i < NF; i++) fl.push({ t: 1, dur: 0, x: 0, y: 0, z: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: 0, shape: 0 });
  const ND = 80, dl = []; let dli = 0;
  for (let i = 0; i < ND; i++) dl.push({ t: 1, dur: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, size: 1, len: 1, type: 0, r: 1, g: 1, b: 1, seed: 0, yaw: 0 });
  const NX = 48, tx = []; let txi = 0;
  for (let i = 0; i < NX; i++) tx.push({ type: 0, t: 1, dur: 0, x: 0, y: 0, z: 0, r: 1, h: 1, seed: 0, acc: 0, fresh: false, flag: false, e: '', me: false });
  // the last fissure eruption per caster, so the crack can race from one eruption to the next
  const FQ = 8, fqo = [], fqx = new Float32Array(FQ), fqz = new Float32Array(FQ), fqt = new Float32Array(FQ); let fqi = 0;
  for (let i = 0; i < FQ; i++) fqo.push('');
  const NB = 220, bx = new Float32Array(NB), by = new Float32Array(NB), bz = new Float32Array(NB), bvx = new Float32Array(NB), bvy = new Float32Array(NB),
    bvz = new Float32Array(NB), bage = new Float32Array(NB), blife = new Float32Array(NB), bsz = new Float32Array(NB), bgy = new Float32Array(NB),
    bspin = new Float32Array(NB), bang = new Float32Array(NB), bice = new Uint8Array(NB), baxx = new Float32Array(NB), baxy = new Float32Array(NB), baxz = new Float32Array(NB);
  let bi = 0;

  // ------------------------------------------------------------ helpers (update path)
  function ground(x, y, z) {
    const a = ctx.arena;
    if (a && typeof a.groundAt === 'function') { const g = a.groundAt(x, z, y + 0.6); if (Number.isFinite(g) && g > y - 6) return g; }
    return y;
  }
  function shakeAt(x, y, z, amt) {
    const fx = ctx.fx; if (!fx || typeof fx.addShake !== 'function' || !hasCam) return;
    const d = Math.sqrt((x - camx) * (x - camx) + (y - camy) * (y - camy) + (z - camz) * (z - camz)), k = clamp(1 - d / 32, 0, 1);
    if (amt * k > 0.01) fx.addShake(amt * k * k);
  }
  function lightCand(x, y, z, C, inten, prio) {
    if (C === FIRE && inten > 8) heatCand(x, y, z, 0.6 + Math.sqrt(inten) * 0.28, Math.min(1, inten / 40), 0);
    if (lcn >= LC) return;
    lcx[lcn] = x; lcy[lcn] = y; lcz[lcn] = z; lcr[lcn] = C[0]; lcg[lcn] = C[1]; lcb[lcn] = C[2]; lci[lcn] = inten; lcp[lcn] = prio; lcf[lcn] = 0; lcn++;
  }
  // a distortion source for quality.js (fire heat, strong wind); the strongest NH are published each frame
  function heatCand(x, y, z, r, str, kind) {
    if (hcn >= HC) return;
    const j = hcn * 6; hcd[j] = x; hcd[j + 1] = y; hcd[j + 2] = z; hcd[j + 3] = r; hcd[j + 4] = str; hcd[j + 5] = kind; hcn++;
  }
  function pickHeat() {
    let n = 0; const o = heatOut.data;
    for (; n < NH; n++) {
      let best = -1, bp = 0;
      for (let i = 0; i < hcn; i++) {
        const j = i * 6; if (hcd[j + 4] <= 0) continue;
        const dx = hcd[j] - camx, dy = hcd[j + 1] - camy, dz = hcd[j + 2] - camz, p = hcd[j + 4] * hcd[j + 3] / (1 + (dx * dx + dy * dy + dz * dz) / 900);
        if (p > bp) { bp = p; best = i; }
      }
      if (best < 0) break;
      for (let c = 0; c < 6; c++) o[n * 6 + c] = hcd[best * 6 + c];
      hcd[best * 6 + 4] = 0;
    }
    heatOut.n = n;
  }
  // Lights keep their source from frame to frame: a candidate near a slot's last place goes back to that slot, a lit
  // source is preferred a little over a newcomer (hysteresis), and every slot eases its brightness instead of snapping,
  // so the lit floor does not jump about when candidates trade places (spells starting and ending, arena fires).
  function pickLights(dt) {
    const want = scene.userData && Number.isFinite(scene.userData.fxLights) ? clamp(scene.userData.fxLights | 0, 2, NLMAX) : 6;
    if (want !== NL) { NL = want; for (let j = 0; j < NLMAX; j++) { lights[j].visible = j < NL; if (j >= NL) { lights[j].intensity = 0; lsI[j] = 0; } } }
    // importance: the candidate's priority, kept up for things near the camera (a fire 40 m away matters less than one beside you)
    for (let i = 0; i < lcn; i++) {
      const dx = lcx[i] - camx, dy = lcy[i] - camy, dz = lcz[i] - camz; lcp[i] *= 1 / (1 + (dx * dx + dy * dy + dz * dz) / 1600);
      for (let j = 0; j < NL; j++) if (lsI[j] > 0.05) { const ex = lcx[i] - lsx[j], ey = lcy[i] - lsy[j], ez = lcz[i] - lsz[j]; if (ex * ex + ey * ey + ez * ez < 2.25) { lcp[i] *= 1.4; break; } }
    }
    for (let j = 0; j < NLMAX; j++) { lsU[j] = 0; lsT[j] = 0; }
    for (let c = 0; c < NL; c++) {
      let best = -1, bp = 0;
      for (let i = 0; i < lcn; i++) if (lcp[i] > bp) { bp = lcp[i]; best = i; }
      if (best < 0) break;
      lcp[best] = -1;
      // the slot: the free one that was nearest (within 2.5 m), else the darkest free one (it starts from dark)
      let s = -1, sd = 6.25;
      for (let j = 0; j < NL; j++) if (!lsU[j] && lsI[j] > 0.02) { const ex = lcx[best] - lsx[j], ey = lcy[best] - lsy[j], ez = lcz[best] - lsz[j], d = ex * ex + ey * ey + ez * ez; if (d < sd) { sd = d; s = j; } }
      if (s < 0) { let lo = 1e9; for (let j = 0; j < NL; j++) if (!lsU[j] && lsI[j] < lo) { lo = lsI[j]; s = j; } lsI[s] = 0; }
      lsU[s] = 1; lsT[s] = lci[best]; lsx[s] = lcx[best]; lsy[s] = lcy[best]; lsz[s] = lcz[best];
      lights[s].color.setRGB(lcr[best], lcg[best], lcb[best]);
    }
    const up = Math.min(1, dt * 16), down = Math.min(1, dt * 7);
    for (let j = 0; j < NL; j++) {
      const L = lights[j], T = lsT[j];
      lsI[j] += (T - lsI[j]) * (T > lsI[j] ? up : down);
      if (lsI[j] < 0.15 && T === 0) lsI[j] = 0;
      // reach grows with brightness (decay 2 with a cut-off): a fire wall lights ~10 m of floor, a spark a metre or two
      L.position.set(lsx[j], lsy[j], lsz[j]); L.intensity = lsI[j] * 0.45; L.distance = clamp(4 + Math.sqrt(lsI[j]) * 1.5, 5, 20);
    }
    // a soft light pool on the ground under every effect candidate (lit or not), so lighting reads even past the light
    // budget and on the low tier (arena fires draw their own glow, flames.js)
    let pools = 0;
    for (let i = 0; i < lcn && pools < 24; i++) {
      const I = lci[i]; if (I < 4 || lcf[i]) continue;
      const g = groundBelow(lcx[i], lcy[i], lcz[i]); if (!Number.isFinite(g)) continue;
      const hgt = lcy[i] - g, R = clamp(0.9 + Math.sqrt(I) * 0.55 + hgt * 0.35, 1, 7), a = clamp(Math.sqrt(I) / 6, 0.15, 0.9) / (1 + hgt * hgt * 0.08);
      if (a < 0.04) continue;
      _q.identity(); decals.add(mat(lcx[i], g + 0.045, lcz[i], R, 1, R), D_GLOW, 0, a, hash3(Math.round(lcx[i] * 2), 0, Math.round(lcz[i] * 2), 5) * 10, lcr[i], lcg[i], lcb[i], 0); pools++;
    }
  }
  // the arena's fires (flames.js publishes its strongest few in scene.userData.fxFlames): candidates of low priority
  // (spells win the lights near them), with heat shimmer over the big ones and no ground pool (they draw their own glow)
  function flameCands() {
    const ff = scene.userData && scene.userData.fxFlames;
    if (!Array.isArray(ff)) return;
    for (let j = 0; j < ff.length; j++) {
      const c = ff[j]; if (!c || !c.data || !(c.n > 0)) continue;
      const D = c.data, n = Math.min(c.n | 0, (D.length / 6) | 0);
      for (let i = 0; i < n; i++) {
        const o = i * 6, x = D[o], y = D[o + 1], z = D[o + 2], I = D[o + 3];
        if (!Number.isFinite(x + y + z + I) || I <= 0) continue;
        if (D[o + 4] > 0) heatCand(x, y, z, D[o + 4], D[o + 5], 0);
        if (lcn >= LC) continue;
        lcx[lcn] = x; lcy[lcn] = y; lcz[lcn] = z; lcr[lcn] = LAMP[0]; lcg[lcn] = LAMP[1]; lcb[lcn] = LAMP[2]; lci[lcn] = I; lcp[lcn] = Math.min(0.8, 0.25 + I * 0.01); lcf[lcn] = 1; lcn++;
      }
    }
  }
  // bright additive things close to the lens (the victim's camera sits ~3 m behind him) wash the screen white under bloom:
  // fade them from full at 5 m to 30% at 2 m
  function camK(x, y, z) {
    if (!hasCam) return 1;
    const d = Math.sqrt((x - camx) * (x - camx) + (y - camy) * (y - camy) + (z - camz) * (z - camz));
    return clamp((d - 1.1) / 3.9, 0.3, 1);
  }
  // camK for a tall body (a wall from (x0, z0) to (x1, z1), or a column when both ends are one point, rising y..y+H):
  // measured from its nearest point, so a curtain or a funnel the lens stands in or right beside fades too
  function camKSeg(x0, z0, x1, z1, y, H, r = 0) {
    if (!hasCam) return 1;
    const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz, t = L2 > 1e-6 ? clamp(((camx - x0) * dx + (camz - z0) * dz) / L2, 0, 1) : 0;
    let px = x0 + dx * t, pz = z0 + dz * t; const hx = camx - px, hz = camz - pz, hd = Math.sqrt(hx * hx + hz * hz);
    if (r > 0 && hd > r) { px += hx / hd * r; pz += hz / hd * r; } else if (r > 0) { px = camx; pz = camz; }      // the surface of a funnel (inside it: right here)
    return camK(px, clamp(camy, y, y + H), pz);
  }
  function flash(x, y, z, s0, s1, dur, C, a, shape) {
    const f = fl[fli]; fli = (fli + 1) % NF;
    f.t = 0; f.dur = dur; f.x = x; f.y = y; f.z = z; f.s0 = s0; f.s1 = s1; f.r = C[0]; f.g = C[1]; f.b = C[2]; f.a = a * camK(x, y, z); f.shape = shape;
  }
  function decal(type, x, y, z, nx, ny, nz, size, dur, C) {
    const d = dl[dli]; dli = (dli + 1) % ND;
    d.t = 0; d.dur = dur; d.type = type; d.x = x + nx * 0.03; d.y = y + ny * 0.03; d.z = z + nz * 0.03; d.nx = nx; d.ny = ny; d.nz = nz;
    d.size = size; d.len = 1; d.r = C[0]; d.g = C[1]; d.b = C[2]; d.seed = Math.random() * 10; d.yaw = Math.random() * TAU;
  }
  function debris(ice, x, y, z, vx, vy, vz, size, gy) {
    const i = bi; bi = (bi + 1) % NB;
    bx[i] = x; by[i] = y; bz[i] = z; bvx[i] = vx; bvy[i] = vy; bvz[i] = vz; bage[i] = 0; blife[i] = rnd(1.4, 2.4); bsz[i] = size; bgy[i] = gy;
    bspin[i] = rnd(4, 12); bang[i] = Math.random() * TAU; bice[i] = ice ? 1 : 0;
    const u = Math.random() * 2 - 1, t = Math.random() * TAU, s = Math.sqrt(1 - u * u);
    baxx[i] = s * Math.cos(t); baxy[i] = u; baxz[i] = s * Math.sin(t);
  }
  // particle burst by element: n particles, speed, biased along (nx,ny,nz) by bias (0 = sphere), scale = size
  function burst(el, x, y, z, n, speed, nx, ny, nz, bias, scale) {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, t = Math.random() * TAU, s = Math.sqrt(1 - u * u);
      let dx = s * Math.cos(t) + nx * bias, dy = u + ny * bias, dz = s * Math.sin(t) + nz * bias;
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, sp = speed * rnd(0.35, 1) / l;
      dx *= sp; dy *= sp; dz *= sp;
      if (el === 'fire') {
        if (i % 4 === 0) { P.fire.style(-3, 4, 0, 0, 1, 1); P.fire.emit(x, y, z, dx * 0.3, dy * 0.3 + 1, dz * 0.3, rnd(0.18, 0.32), 0.4 * scale, 0.1 * scale, 1, 0.75, 0.4, 0.9); }
        else { P.fire.style(-4, 2.2, 0.035, 5, 1, 1); P.fire.emit(x, y, z, dx, dy, dz, rnd(0.3, 0.7), rnd(0.04, 0.08) * scale, 0.015, 1, rnd(0.7, 0.95), rnd(0.3, 0.6), 1); }      // white-hot sparks streaking along their flight
      } else if (el === 'water') {
        const c = rnd(0.55, 1);
        P.water.style(16, 0.6, 0.03, 0, 0, 0); P.water.emit(x, y, z, dx, dy, dz, rnd(0.35, 0.7), rnd(0.05, 0.12) * scale, 0.03, 0.45 * c + 0.2, 0.75 * c + 0.15, 1, 0.9);
      } else if (el === 'earth') {
        const c = rnd(0.25, 0.6);
        P.earth.style(20, 0.4, 0.01, 0, 0, 0); P.earth.emit(x, y, z, dx, dy, dz, rnd(0.4, 0.8), rnd(0.05, 0.13) * scale, 0.04, c * 1.15, c * 0.95, c * 0.72, 1);
      } else if (el === 'storm') {     // white-gold sparks streaking out (P.wind holds Indra's sparks)
        P.wind.style(6, 2.2, 0.03, 5, 1, 0); P.wind.emit(x, y, z, dx * 1.3, dy * 1.3, dz * 1.3, rnd(0.15, 0.35), rnd(0.03, 0.06) * scale, 0.012, 1, rnd(0.8, 0.95), rnd(0.35, 0.6), 1);
      } else if (el === 'shade') {     // dark smoke that covers, crimson and bone-white motes
        if (i % 3 === 0) { P.smoke.style(-0.4, 1.5, 0, 2, 0, 0); P.smoke.emit(x, y, z, dx * 0.3, dy * 0.3 + 0.4, dz * 0.3, rnd(0.5, 0.9), 0.22 * scale, 0.6 * scale, DARKV[0], DARKV[1], DARKV[2], 0.7 * camK(x, y, z)); }
        else { const C = i % 3 === 1 ? CRIMSON : BONE; P.wind.style(0, 3, 0.04, 0, 1, 0); P.wind.emit(x, y, z, dx, dy, dz, rnd(0.2, 0.45), rnd(0.03, 0.06) * scale, 0.015, C[0], C[1], C[2], 0.9); }
      } else {
        const C = elc(el), c = rnd(0.7, 1);
        P.wind.style(0, 3.5, 0.06, 0, 1, 0); P.wind.emit(x, y, z, dx, dy, dz, rnd(0.25, 0.45), rnd(0.035, 0.07) * scale, 0.02, C[0] * c + 0.2, C[1] * c + 0.15, C[2] * c + 0.15, 0.9);
      }
    }
  }
  function smoke(x, y, z, n, rad, C, a, size, life, vy) {
    a *= camK(x, y + 1, z);
    P.smoke.style(-0.2, 0.8, 0, C === SOOT ? 6 : 2, 0, 0);      // soot rising off a fire is lit ember-red from below
    for (let i = 0; i < n; i++) {
      const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad;
      P.smoke.emit(x + Math.cos(t) * rr, y + rnd(-0.2, 0.4), z + Math.sin(t) * rr, Math.cos(t) * rnd(0.2, 1), vy * rnd(0.5, 1.2), Math.sin(t) * rnd(0.2, 1),
        life * rnd(0.7, 1.2), size * rnd(0.6, 1), size * rnd(1.3, 1.8), C[0], C[1], C[2], a);
    }
  }
  function leaves(x, y, z, n, rad, vy, swirl) {
    P.earth.style(1.5, 1.5, 0, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * TAU, rr = rad * rnd(0.3, 1), g = Math.random() < 0.6;
      P.earth.emit(x + Math.cos(t) * rr, y, z + Math.sin(t) * rr, -Math.sin(t) * swirl, vy * rnd(0.6, 1.3), Math.cos(t) * swirl,
        rnd(0.8, 1.6), rnd(0.07, 0.11), 0.06, g ? 0.22 : 0.75, g ? 0.42 : 0.42, g ? 0.1 : 0.1, 1);
    }
  }
  function trailAdd(R, x, y, z, minD) {
    const tr = R.tr;
    if (R.tn > 0) {
      const j = R.th * 4, dx = x - tr[j], dy = y - tr[j + 1], dz = z - tr[j + 2];
      if (dx * dx + dy * dy + dz * dz < minD * minD) return;
    }
    R.th = (R.th + 1) % TK; const j = R.th * 4;
    tr[j] = x; tr[j + 1] = y; tr[j + 2] = z; tr[j + 3] = tm;
    if (R.tn < TK) R.tn++;
  }
  function trailAlive(R, life) { return R.tn > 0 && tm - R.tr[R.th * 4 + 3] < life; }
  function rate(R, which, perSec, dt) {
    let a = (which === 0 ? R.acc : which === 1 ? R.acc2 : R.acc3) + perSec * dt;
    const n = Math.floor(a); a -= n;
    if (which === 0) R.acc = a; else if (which === 1) R.acc2 = a; else R.acc3 = a;
    return n > 40 ? 40 : n;
  }
  function setDirQ(dx, dy, dz) {
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 1e-6) { _q.identity(); return; }
    _ax.set(dx / l, dy / l, dz / l); _q.setFromUnitVectors(AX, _ax);
  }
  function mat(x, y, z, sx, sy, sz) { _p.set(x, y, z); _s.set(sx, sy, sz); _m.compose(_p, _q, _s); return _m; }

  // ------------------------------------------------------------ records
  function getRec(cat, e) {
    const key = e.id !== undefined && e.id !== null ? e.id : e, map = maps[cat];
    let R = map.get(key);
    if (R) return R;
    R = pool.length ? pool.pop() : newRec();
    R.cat = cat; R.key = key; R.fade = 0; R.seen = 0; R.isNew = true; R.broke = false; R.melted = false; R.burst = false; R.acc = R.acc2 = R.acc3 = 0;
    R.tn = 0; R.th = 0; R.seed = Math.random() * 10; R.born = tm; R.dx = 0; R.dy = 0; R.dz = 1;
    R.x = num(e.x, 0); R.y = num(e.y, 0); R.z = num(e.z, 0);
    const u = Math.random() * 2 - 1, t = Math.random() * TAU, s = Math.sqrt(1 - u * u);
    R.axx = s * Math.cos(t); R.axy = u; R.axz = s * Math.sin(t); R.spin = rnd(3, 8) * (Math.random() < 0.5 ? -1 : 1);
    map.set(key, R);
    live[liveN++] = R;
    return R;
  }
  function syncList(cat, arr) {
    if (!arr || typeof arr.length !== 'number') return;
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i]; if (!e || typeof e !== 'object' || e.dead === true || e.hidden === true) continue;
      const R = getRec(cat, e);
      R.seen = frame;
      R.el = str(e.el); R.kind = str(e.kind); R.what = str(e.what);
      R.pow = clamp(Math.round(num(e.pow, 1)), 1, 3);
      R.x = num(e.x, R.x); R.y = num(e.y, R.y); R.z = num(e.z, R.z);
      R.vx = num(e.vx, 0); R.vy = num(e.vy, 0); R.vz = num(e.vz, 0);
      R.r = clamp(num(e.r, cat === 2 ? 3 : 0.25), 0.05, 40);
      R.h = clamp(num(e.h, 0), 0, 60);
      R.age = clamp(num(e.age, tm - R.born), 0, 1e5); R.life = clamp(num(e.life, 0), 0, 1e5);
      R.tgt = str(e.tgt); R.i = Number.isFinite(e.i) ? e.i : -1; R.bw = e.bw === 1 ? 1 : 0; R.wp = cat === 0 && typeof e.wp === 'string' && Object.hasOwn(WEAPONS, e.wp) ? e.wp : ''; R.jd = num(e.jd, 0); R.af = e.af && typeof e.af === 'object' && e.af.b && Number.isFinite(e.af.b.x + e.af.b.y + e.af.b.z) ? e.af : null;
      R.sx = num(e.sx, NaN); R.sy = num(e.sy, NaN); R.sz = num(e.sz, NaN); R.dl = num(e.dl, 0);      // round 4: the wrath's source in the arena, its strike delay
      R.molten = !!e.molten; R.lit = !!e.lit; R.wait = clamp(num(e.wait, num(e.hover, 0)), 0, 10); R.owner = str(e.owner);
      if (cat === 1) {
        R.w = clamp(num(e.w, 1), 0.1, 30); R.d = clamp(num(e.d, 1), 0.1, 30); R.h = clamp(num(e.h, 3), 0.1, 30);
        R.maxHp = Math.max(1e-3, num(e.maxHp, 100)); R.hp = clamp(num(e.hp, R.maxHp), 0, R.maxHp); R.rise = clamp(num(e.rise, 1), 0, 1);
      }
      R.seg = cat === 2 && Number.isFinite(e.x1) && Number.isFinite(e.z1);
      if (R.seg) { R.x1 = e.x1; R.z1 = e.z1; }
      const sp = R.vx * R.vx + R.vy * R.vy + R.vz * R.vz;
      if (sp > 0.01) { const l = Math.sqrt(sp); R.dx = R.vx / l; R.dy = R.vy / l; R.dz = R.vz / l; }
      else if (Number.isFinite(e.dx) && Number.isFinite(e.dz) && e.dx * e.dx + e.dz * e.dz > 0.01) { const l = Math.sqrt(e.dx * e.dx + e.dz * e.dz); R.dx = e.dx / l; R.dy = 0; R.dz = e.dz / l; }
      if (R.isNew) {
        R.ox = R.x; R.oy = R.y; R.oz = R.z; R.gy = ground(R.x, R.y, R.z); R.yaw0 = Math.atan2(R.dx, R.dz);
        R.fadeDur = cat === 0 ? 0.22 : cat === 1 ? 0.4 : 0.4;
      }
    }
  }

  // ------------------------------------------------------------ the thrown weapons (docs/CONTROLS.md): a shot with s.wp carries the caster's weapon (a bow's: an arrow),
  // inside the element's own shot. Points fly point first; the rest tumble end over end round their middle; the chakra spins flat. Pooled per weapon and colour
  const astraPool = new Map(), _aq = new THREE.Quaternion(), _aq2 = new THREE.Quaternion(), _av = new THREE.Vector3(), _aY = new THREE.Vector3(0, 1, 0), _aX = new THREE.Vector3(1, 0, 0);
  const POINT = { shakti: 1, trishul: 1, danda: 1, dhanush: 1 };
  function astra(R, drop = false) {
    if (drop || !R.wp || R.fade !== 0) { if (R.wg) { R.wg.visible = false; astraPool.get(R.wgk).push(R.wg); R.wg = null; } return; }
    const id = R.wp === 'dhanush' ? 'arrow' : R.wp, C = elc(R.el), key = id + '|' + R.el;
    if (!R.wg) {
      let P = astraPool.get(key); if (!P) astraPool.set(key, (P = []));
      if (!P.length) { const w = buildWeapon(THREE, id, new THREE.Color(C[0], C[1], C[2]).getHex()); if (!w) { R.wp = ''; return; } w.group.userData.len = w.len; w.group.scale.setScalar(id === 'arrow' ? 1.5 : 1.2); scene.add(w.group); P.push(w.group); }
      R.wg = P.pop(); R.wgk = key; R.wg.visible = true;
    }
    const g = R.wg, L = g.userData.len * g.scale.x, age = tm - R.born;
    _av.set(R.dx, R.dy, R.dz); if (_av.lengthSq() < 1e-6) _av.set(0, 0, 1); _av.normalize();
    if (POINT[R.wp]) { g.quaternion.setFromUnitVectors(_aY, _av); g.position.set(R.x - _av.x * L * .7, R.y - _av.y * L * .7, R.z - _av.z * L * .7); }
    else if (R.wp === 'chakra') { _aq.setFromAxisAngle(_aY, age * 22); _aq2.setFromAxisAngle(_aX, Math.PI / 2); g.quaternion.copy(_aq).multiply(_aq2); g.position.set(R.x, R.y, R.z); _av.set(0, .3 * g.scale.x, 0).applyQuaternion(g.quaternion); g.position.sub(_av); }
    else {      // end over end about the axis across the flight
      _aq.setFromUnitVectors(_aY, _av); _aq2.setFromAxisAngle(_aX, age * 18); g.quaternion.copy(_aq).multiply(_aq2);
      _av.set(0, L * .5, 0).applyQuaternion(g.quaternion); g.position.set(R.x - _av.x, R.y - _av.y, R.z - _av.z);
    }
  }
  // ------------------------------------------------------------ shots
  function drawShot(R, k, dt) {
    const kind = R.kind, el = R.el;
    if (kind === 'awaken') return drawAwaken(R, k, dt);
    if (kind === 'serpent') return drawSerpent(R, k, dt);
    if (kind === 'rubble' && drawRubble(R, k, dt)) return;
    if (kind === 'clap') return drawClap(R, k, dt);
    if (kind === 'elephant') return drawElephant(R, k, dt);
    if (kind === 'vajra') return drawVajra(R, k, dt);
    if (kind === 'danda') return drawDanda(R, k, dt);
    if (kind === 'arrow') return drawArrow(R, k, dt);
    if (R.bw) return drawBowArrow(R, k, dt);
    if (kind === 'noose') return drawNoose(R, k, dt);
    if (el === 'storm' && kind !== 'tornado' && kind !== 'whip') return drawSparkBolt(R, k, dt);
    if (el === 'shade' && kind !== 'tornado' && kind !== 'whip') return drawForceBolt(R, k, dt);
    if (kind === 'ring') return drawCinderRing(R, k, dt);
    if (kind === 'cone') return drawQuake(R, k, dt);
    if (kind === 'wave') return drawWave(R, k, dt);
    if (kind === 'meteor') return drawMeteor(R, k, dt);
    if (kind === 'firetornado') return drawFireTornado(R, k, dt, true);
    if (kind === 'tornado' || kind === 'cyclone' || kind === 'tempest') return drawVortex(R, k, dt, true);
    if (kind === 'whip') return drawWhip(R, k, dt);
    if (kind === 'gust') return drawGust(R, k, dt);
    if (el === 'fire') return drawFireShot(R, k, dt);
    if (el === 'water') return drawWaterShot(R, k, dt);
    if (el === 'earth' || kind === 'boulder') return drawRockShot(R, k, dt);
    if (el === 'wind') return drawWindShot(R, k, dt);
    return drawGenericShot(R, k, dt);
  }
  function shotTrail(R, life, width, C, a, add) {
    const alive = R.fade === 0;
    R.tl = life; R.tw = width; R.tc = C; R.ta = a; R.tadd = add;
    if (alive) trailAdd(R, R.x, R.y, R.z, 0.18);
    rib.strip(R.tr, R.tn, R.th, alive, R.x, R.y, R.z, tm, life, width * (alive ? 1 : 0.6 + 0.4 * R.fade / R.fadeDur), C[0], C[1], C[2], a, add, camx, camy, camz);
  }
  function drawFireShot(R, k, dt) {
    const p = R.pow, lance = R.kind === 'lance', rad = clamp(R.r, 0.08, 2) * POWK[p] * (lance ? 1.1 : 1.2), alive = R.fade === 0;
    setDirQ(-R.dx, -R.dy, -R.dz);
    if (lance) {
      fireG.add(mat(R.x, R.y, R.z, rad * 0.75 * k, rad * 0.75 * k, rad * 1.6 * k), R.seed, 5.5, 0.25, 1.1, 1, 1, 1, k);
      fireG.add(mat(R.x, R.y, R.z, rad * 0.45 * k, rad * 0.45 * k, rad * 1.2 * k), R.seed + 3, 3, 0.2, 1.4, 1, 1, 1, k);
      glow.push(R.x, R.y, R.z, R.dx, R.dy, R.dz, rad * 2.2, 0.06, 0, FIRE[0], FIRE[1], FIRE[2], 0.55 * k, 0.99);
    } else {
      fireG.add(mat(R.x, R.y, R.z, rad * k, rad * k, rad * k), R.seed, 1.4 + p * 0.6, 0.55, 1, 1, 1, 1, k);
      glow.push(R.x, R.y, R.z, 0, 0, 0, rad * (3.5 + p), 0, 0, FIRE[0], FIRE[1] * 0.8, FIRE[2], (0.25 + 0.15 * p) * k, 0.99);
    }
    shotTrail(R, lance ? 0.3 : 0.1 + 0.06 * p, rad * (lance ? 1.6 : 1.3), FIRE, 0.8, 1);
    if (alive) {
      const n = rate(R, 0, (lance ? 90 : 25 + 25 * p), dt);
      P.fire.style(-3, 1.8, 0.03, 0, 1, 1);
      for (let i = 0; i < n; i++) P.fire.emit(R.x + rnd(-rad, rad) * 0.6, R.y + rnd(-rad, rad) * 0.6, R.z + rnd(-rad, rad) * 0.6,
        -R.vx * 0.08 + rnd(-1.5, 1.5), -R.vy * 0.08 + rnd(0, 2), -R.vz * 0.08 + rnd(-1.5, 1.5), rnd(0.25, 0.55), rnd(0.04, 0.1) * (0.8 + 0.2 * p), 0.02, 1, rnd(0.6, 0.9), rnd(0.25, 0.5), 1);
      if (p >= 2) { const m = rate(R, 1, 5 * p, dt); for (let i = 0; i < m; i++) smoke(R.x, R.y, R.z, 1, rad * 0.5, SOOT, 0.35, 0.35 * p, 0.7, 0.8); }
      // every fire shot carries a moving light (the small ones lose the light budget first, but keep their floor pool)
      lightCand(R.x, R.y, R.z, FIRE, (lance ? 30 : p >= 2 ? 10 * p : 6) * (0.92 + 0.05 * Math.sin(tm * 9 + R.seed) + 0.03 * Math.sin(tm * 5.3 + R.seed * 2)), lance ? 2 + p : p);
    }
  }
  function drawWaterShot(R, k, dt) {
    const p = R.pow, rad = clamp(R.r, 0.08, 2) * POWK[p] * 1.1, alive = R.fade === 0, dart = p === 1;
    setDirQ(R.dx, R.dy, R.dz);
    waterG.add(mat(R.x, R.y, R.z, rad * k, rad * k, rad * k * (dart ? 1.7 : 1.15)), R.seed, 1, 0, 0, 1, 1, 1, k);
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * (2.5 + p * 0.6), 0, 0, WATER[0] * 0.6, WATER[1] * 0.8 + 0.1, 1, (0.12 + 0.08 * p) * k, 0.99);
    shotTrail(R, 0.12 + 0.05 * p, rad * 1.4, WTRAIL, 0.45, 0.25);
    if (alive) {
      const n = rate(R, 0, 18 + 18 * p, dt);
      P.water.style(14, 0.8, 0.04, 0, 0, 0);
      for (let i = 0; i < n; i++) P.water.emit(R.x + rnd(-rad, rad) * 0.7, R.y + rnd(-rad, rad) * 0.7, R.z + rnd(-rad, rad) * 0.7,
        -R.vx * 0.06 + rnd(-1, 1), rnd(-0.5, 1.5), -R.vz * 0.06 + rnd(-1, 1), rnd(0.25, 0.5), rnd(0.04, 0.09), 0.02, rnd(0.4, 0.8), rnd(0.75, 0.95), 1, 0.85);
      if (p >= 2) {
        const m = rate(R, 1, 10 * p, dt); P.wind.style(0, 2, 0.05, 0, 1, 0);
        for (let i = 0; i < m; i++) P.wind.emit(R.x, R.y, R.z, -R.vx * 0.15 + rnd(-1, 1), rnd(-1, 1), -R.vz * 0.15 + rnd(-1, 1), 0.2, 0.05, 0.01, 0.6, 0.85, 1, 0.7);
      }
      lightCand(R.x, R.y, R.z, WATER, p >= 3 ? 14 : 4 + 2 * p, p);
    }
  }
  function drawRockShot(R, k, dt) {
    const p = R.pow, boulder = R.kind === 'boulder', alive = R.fade === 0;
    const rad = clamp(R.r, 0.08, 3) * POWK[p] * (boulder ? 1.05 : 0.95);
    _ax.set(R.axx, R.axy, R.axz); _q.setFromAxisAngle(_ax, R.age * R.spin * (boulder ? 0.6 : 1.4));
    if (!boulder) { setDirQ(R.dx, R.dy, R.dz); _q2.setFromAxisAngle(AX, R.age * R.spin * 2); _q.multiply(_q2); }
    const molten = R.molten ? 1 : 0;
    if (boulder && R.wait > 0 && alive) return drawHover(R, rad, dt);
    rocks.add(mat(R.x, R.y, R.z, rad * k, rad * k * 0.9, rad * k * (boulder ? 1 : 1.35)), 0.15, R.seed, molten, 0, 1, 1, 1, 1);
    if (molten) {
      setDirQ(-R.dx, -R.dy, -R.dz);
      fireG.add(mat(R.x, R.y, R.z, rad * 1.25 * k, rad * 1.25 * k, rad * 1.25 * k), R.seed, 1.8, 0.5, 0.75, 1, 1, 1, 0.8 * k);
      if (alive) lightCand(R.x, R.y, R.z, FIRE, 20, 3 + p);
    }
    shotTrail(R, boulder ? 0.35 : 0.14, rad * (boulder ? 1.4 : 0.9), molten ? FIRE : DTRAIL, molten ? 0.7 : 0.3, molten ? 1 : 0);
    if (!alive) return;
    const n = rate(R, 0, (boulder ? 30 : 10) + 8 * p, dt);
    P.earth.style(14, 0.5, 0.01, 0, 0, 0);
    for (let i = 0; i < n; i++) { const c = rnd(0.25, 0.55); P.earth.emit(R.x + rnd(-rad, rad) * 0.6, R.y + rnd(-rad, rad) * 0.5, R.z + rnd(-rad, rad) * 0.6, rnd(-1, 1), rnd(-0.5, 1.2), rnd(-1, 1), rnd(0.4, 0.8), rnd(0.04, 0.1), 0.03, c * 1.1, c * 0.95, c * 0.75, 1); }
    if (boulder) { const m = rate(R, 1, 14, dt); if (m) smoke(R.x, R.y - rad * 0.3, R.z, m, rad * 0.6, DUSTC, 0.4, rad * 1.2, 0.9, 0.5); }
    if (molten) { const m = rate(R, 2, 40, dt); P.fire.style(-3, 1.8, 0.03, 0, 1, 1); for (let i = 0; i < m; i++) P.fire.emit(R.x, R.y, R.z, rnd(-2, 2), rnd(0, 2), rnd(-2, 2), rnd(0.3, 0.6), 0.08, 0.02, 1, 0.75, 0.4, 1); }
  }
  function drawWindShot(R, k, dt) {
    const p = R.pow, rad = clamp(R.r, 0.08, 2) * POWK[p] * 2.0, alive = R.fade === 0, C = R.lit ? FIRE : WIND;
    setDirQ(R.dx, R.dy, R.dz);
    _q2.setFromAxisAngle(AX, (R.seed - 5) * 0.12); _q.multiply(_q2);
    crescs.add(mat(R.x, R.y, R.z, rad * k, rad * k, rad * k * 0.8), R.seed, 1.0, 0, 0, C[0], C[1], C[2], k);
    if (p >= 2) {
      _q2.setFromAxisAngle(AX, Math.PI * 0.5); _q.multiply(_q2);
      crescs.add(mat(R.x - R.dx * rad * 0.35, R.y - R.dy * rad * 0.35, R.z - R.dz * rad * 0.35, rad * 0.75 * k, rad * 0.75 * k, rad * 0.6 * k), R.seed + 2, 0.8, 0, 0, C[0], C[1], C[2], k);
    }
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 1.6, 0, 0, C[0], C[1], C[2], (R.lit ? 0.35 : 0.12) * k, 0.99);
    shotTrail(R, 0.08 + 0.03 * p, rad * 0.5, C, R.lit ? 0.8 : 0.45, 1);
    if (!alive) return;
    const n = rate(R, 0, 14 + 14 * p, dt);
    P.wind.style(0, 3, 0.06, 0, 1, 0);
    for (let i = 0; i < n; i++) { const t = rnd(-1.3, 1.3); P.wind.emit(R.x + Math.sin(t) * rad * R.dz, R.y + rnd(-0.1, 0.1), R.z - Math.sin(t) * rad * R.dx, -R.vx * 0.1, rnd(-0.3, 0.3), -R.vz * 0.1, rnd(0.15, 0.3), 0.03, 0.01, C[0] + 0.2, C[1] + 0.1, C[2] + 0.1, 0.8); }
    if (p >= 2 && Math.random() < dt * 4) leaves(R.x, R.y, R.z, 1, rad * 0.5, 0.5, 2);
    if (R.lit) { const m = rate(R, 1, 40, dt); P.fire.style(-3, 2, 0.03, 0, 1, 1); for (let i = 0; i < m; i++) P.fire.emit(R.x, R.y, R.z, rnd(-1.5, 1.5) - R.vx * 0.1, rnd(0, 2), rnd(-1.5, 1.5) - R.vz * 0.1, rnd(0.25, 0.5), 0.08, 0.02, 1, 0.7, 0.35, 1); lightCand(R.x, R.y, R.z, FIRE, 12, 2 + p); }
  }
  function drawGenericShot(R, k, dt) {
    const C = elc(R.el), rad = clamp(R.r, 0.08, 2) * POWK[R.pow];
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 3, 0, 0, C[0], C[1], C[2], 0.6 * k, 0.99);
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 1.1, 0, 0, 1, 1, 1, 0.9 * k, 3.99);
    shotTrail(R, 0.15, rad, C, 0.6, 1);
    if (R.fade === 0) { const n = rate(R, 0, 20, dt); if (n) burst(R.el, R.x, R.y, R.z, n, 1.5, 0, 0, 0, 0, 0.8); }
  }
  function drawGust(R, k, dt) {
    const p = R.pow, rad = clamp(R.r, 0.3, 3) * (p >= 3 ? 1.5 : 1.25), alive = R.fade === 0, C = R.lit ? FIRE : WIND;
    setDirQ(R.dx, R.dy, R.dz);
    discs.add(mat(R.x, R.y, R.z, rad * k, rad * k, rad * k), R.seed, 1, 0, 0, C[0], C[1], C[2], 0.42 * k);
    discs.add(mat(R.x - R.dx * 0.5, R.y - R.dy * 0.5, R.z - R.dz * 0.5, rad * 0.7 * k, rad * 0.7 * k, 1), R.seed + 4, 0.6, 0, 0, C[0], C[1], C[2], 0.28 * k);
    _q2.setFromAxisAngle(AX, tm * 9); _q.multiply(_q2);
    crescs.add(mat(R.x, R.y, R.z, rad * 0.8 * k, rad * 0.8 * k, rad * 0.5 * k), R.seed, 0.9, 0, 0, C[0], C[1], C[2], k);
    shotTrail(R, 0.12, rad * 1.2, C, 0.25, 1);
    heatCand(R.x, R.y, R.z, rad * 1.1, 0.6 * k, 1);
    if (!alive) return;
    const n = rate(R, 0, 50 + 20 * p, dt);
    P.wind.style(0, 2.5, 0.08, 0, 1, 0);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * TAU, ux = Math.cos(t), uy = Math.sin(t);
      // ring of streaks on the disc rim (disc plane perpendicular to the travel direction)
      _v.set(ux, uy, 0).applyQuaternion(_q);
      P.wind.emit(R.x + _v.x * rad, R.y + _v.y * rad, R.z + _v.z * rad, -R.vx * 0.25 + _v.x * 2, -R.vy * 0.25 + _v.y * 2, -R.vz * 0.25 + _v.z * 2, rnd(0.15, 0.3), 0.04, 0.01, C[0] + 0.2, C[1] + 0.1, C[2] + 0.1, 0.8);
    }
    if (Math.random() < dt * 6) leaves(R.x, R.y, R.z, 2, rad, 0.5, 3);
  }
  function drawCinderRing(R, k, dt) {
    const life = R.life > 0 ? R.life : 0.6;
    const RR = clamp(R.r > 1.2 ? R.r : 6 * clamp(R.age / life, 0, 1), 0.3, 20), gy = R.gy, alive = R.fade === 0;
    _q.identity();
    flames.add(mat(R.ox, gy, R.oz, RR, 1.1 * k, RR), R.seed, 1, Math.max(4, RR * 4), 1, 1, 1, 1, k);
    flames.add(mat(R.ox, gy, R.oz, RR * 0.97, 0.6 * k, RR * 0.97), R.seed + 3, 1, Math.max(4, RR * 6), 1, 1, 1, 1, k * 0.8);
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(R.ox, gy + 0.03, R.oz, RR * 1.08, 1, RR * 1.08), D_RING, 0.3, k, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    lightCand(R.ox, gy + 1, R.oz, FIRE, 25 * k, 5);
    if (!alive) return;
    const n = rate(R, 0, 60 + RR * 30, dt);
    P.fire.style(-3, 1.5, 0.03, 0, 1, 1);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.fire.emit(R.ox + Math.cos(t) * RR, gy + rnd(0.1, 0.8), R.oz + Math.sin(t) * RR, Math.cos(t) * 2, rnd(1, 3), Math.sin(t) * 2, rnd(0.3, 0.6), rnd(0.06, 0.12), 0.02, 1, 0.7, 0.35, 1); }
  }
  function drawQuake(R, k, dt) {
    const life = R.life > 0 ? R.life : 0.5, dx = R.x - R.ox, dz = R.z - R.oz;
    const reach = clamp(Math.max(Math.sqrt(dx * dx + dz * dz), 10 * clamp(R.age / life, 0, 1)), 0, 10), prog = reach / 10;
    _q.setFromAxisAngle(AY, R.yaw0 + Math.PI);
    decals.add(mat(R.ox, R.gy + 0.03, R.oz, 10, 1, 10), D_CONE, prog, k, R.seed, EARTH[0], EARTH[1], EARTH[2], 0);
    if (R.isNew) shakeAt(R.ox, R.gy, R.oz, 0.3);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 70, dt), s = Math.sin(R.yaw0), c = Math.cos(R.yaw0);
    for (let i = 0; i < n; i++) {
      const a = rnd(-0.5, 0.5), px = R.ox + (s * Math.cos(a) + c * Math.sin(a)) * reach, pz = R.oz + (c * Math.cos(a) - s * Math.sin(a)) * reach;
      if (i % 3 === 0) smoke(px, R.gy + 0.2, pz, 1, 0.3, DUSTC, 0.5, 0.7, 0.8, 0.6);
      else burst('earth', px, R.gy + 0.05, pz, 1, 5, 0, 1, 0, 2, 1);
    }
    if (Math.random() < dt * 14) { const a = rnd(-0.5, 0.5); debris(false, R.ox + (s * Math.cos(a) + c * Math.sin(a)) * reach, R.gy, R.oz + (c * Math.cos(a) - s * Math.sin(a)) * reach, rnd(-1, 1), rnd(4, 7), rnd(-1, 1), rnd(0.12, 0.25), R.gy); }
  }
  function drawWave(R, k, dt) {
    const W = R.r > 3 ? clamp(R.r * 2, 6, 24) : 12, H = 3.2, gy = R.gy, alive = R.fade === 0;
    if (alive && Math.random() < dt * 5) R.gy = ground(R.x, gy + 1, R.z);
    _q.setFromAxisAngle(AY, Math.atan2(R.dx, R.dz));
    waves.add(mat(R.x, gy, R.z, W, H * (0.3 + 0.7 * k), 2.2), R.seed, 1, 0, 2, 1, 1, 1, k);
    if (!alive) return;
    const n = rate(R, 0, 160, dt), rx = Math.cos(Math.atan2(R.dx, R.dz)), rz = -Math.sin(Math.atan2(R.dx, R.dz));
    P.water.style(12, 0.7, 0.04, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      const u = rnd(-0.45, 0.45) * W, hh = H * (1 - 0.85 * Math.pow(Math.abs(u / W * 2), 4));
      P.water.emit(R.x + rx * u + R.dx * 1.6, gy + hh * rnd(0.85, 1.1), R.z + rz * u + R.dz * 1.6, R.vx * 0.7 + rnd(-1, 1), rnd(1, 4), R.vz * 0.7 + rnd(-1, 1), rnd(0.4, 0.8), rnd(0.07, 0.15), 0.04, 0.8, 0.92, 1, 0.9);
    }
    const m = rate(R, 1, 18, dt);
    for (let i = 0; i < m; i++) { const u = rnd(-0.5, 0.5) * W; smoke(R.x + rx * u, gy + 0.4, R.z + rz * u, 1, 0.5, MIST, 0.35, 1.2, 0.8, 0.8); }
    if (Math.random() < dt * 8) decal(D_SPLASH, R.x + rnd(-0.3, 0.3) * W * rx, gy, R.z + rnd(-0.3, 0.3) * W * rz, 0, 1, 0, rnd(1.5, 2.5), 2.5, WATER);
  }
  function drawMeteor(R, k, dt) {
    const rad = clamp(R.r, 0.3, 4) * 1.4, alive = R.fade === 0;
    _ax.set(R.axx, R.axy, R.axz); _q.setFromAxisAngle(_ax, R.age * 3);
    rocks.add(mat(R.x, R.y, R.z, rad * 0.75 * k, rad * 0.75 * k, rad * 0.75 * k), 0.4, R.seed, 1, 0, 1, 1, 1, 1);
    setDirQ(-R.dx, -R.dy, -R.dz);
    fireG.add(mat(R.x, R.y, R.z, rad * k, rad * k, rad * k), R.seed, 3.5, 0.45, 1.1, 1, 1, 1, k);
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 6, 0, 0, FIRE[0], FIRE[1] * 0.8, FIRE[2], 0.6 * k, 0.99);
    shotTrail(R, 0.5, rad * 1.8, FIRE, 0.85, 1);
    if (!alive) return;
    lightCand(R.x, R.y, R.z, FIRE, 80, 20);
    const n = rate(R, 0, 120, dt);
    P.fire.style(-2, 1.5, 0.022, 0, 1, 1);
    for (let i = 0; i < n; i++) P.fire.emit(R.x + rnd(-rad, rad), R.y + rnd(-rad, rad), R.z + rnd(-rad, rad), rnd(-3, 3) - R.vx * 0.1, rnd(-1, 3) - R.vy * 0.1, rnd(-3, 3) - R.vz * 0.1, rnd(0.4, 0.9), rnd(0.08, 0.2), 0.03, 1, rnd(0.6, 0.9), rnd(0.25, 0.5), 1);
    const m = rate(R, 1, 30, dt); if (m) smoke(R.x, R.y, R.z, m, rad, SOOT, 0.5, rad * 1.5, 1.4, 0.5);
  }
  // cyclone, tempest, fire tornado, updraft (zones) and tornado shots
  function drawVortex(R, k, dt, isShot) {
    const kind = R.kind, fire = kind === 'firetornado' || R.lit || (isShot && R.el === 'fire'), big = kind === 'tempest', up = kind === 'updraft';
    const rad = big ? clamp(R.r, 4, 14) : up ? clamp(R.r, 1, 6) : clamp(isShot ? Math.max(R.r * 2, 1.4) : R.r, 1, 6);
    const H = up ? (R.h > 1 ? R.h : 9) : big ? 16 : R.h > 1 ? R.h : 7, gy = isShot ? R.gy : R.y;
    if (isShot && R.fade === 0 && Math.random() < dt * 4) R.gy = ground(R.x, R.y, R.z);
    const C = fire ? FIRE : WIND, mode = fire ? 1 : 0, alive = R.fade === 0, x = R.x, z = R.z;
    _q.identity();
    if (up) {
      funnels.add(mat(x, gy, z, rad, H, rad), R.seed, 2.5, 1, mode, C[0], C[1], C[2], 0.24 * k);
      funnels.add(mat(x, gy, z, rad * 0.7, H * 0.9, rad * 0.7), R.seed + 2, -3.5, 1, mode, 1, 1, 1, 0.12 * k);
    } else {
      funnels.add(mat(x, gy, z, rad * 0.75, H, rad * 0.75), R.seed, big ? 5 : 7, 0.22, mode, C[0], C[1], C[2], 0.85 * k);
      funnels.add(mat(x, gy, z, rad * 1.0, H * 1.05, rad * 1.0), R.seed + 3, big ? -3.5 : -4.5, 0.3, fire ? 1 : 2, fire ? 1 : 0.75, fire ? 1 : 0.68, fire ? 1 : 0.58, (fire ? 0.5 : 0.55) * k);
      funnels.add(mat(x, gy, z, rad * 0.35, H * 0.95, rad * 0.35), R.seed + 6, big ? 8 : 10, 0.25, mode, 1, 1, 1, 0.7 * k);
    }
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, gy + 0.03, z, rad * (up ? 1.1 : 1.4), 1, rad * (up ? 1.1 : 1.4)), D_SWIRL, 0, k, R.seed, C[0], C[1], C[2], 0);
    if (fire) lightCand(x, gy + 2, z, FIRE, 40 * k, 6);
    else heatCand(x, gy + H * 0.4, z, rad * (big ? 1.1 : 1.3), (big ? 1 : 0.7) * k, 1);
    if (R.isNew && !isShot) { flash(x, gy + 0.2, z, 1, rad * 2.2, 0.5, C, 0.8, 1); if (big) shakeAt(x, gy, z, 0.35); }
    if (!alive) return;
    const n = rate(R, 0, (up ? 30 : big ? 90 : 55), dt);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * TAU, h = Math.random(), rr = rad * (up ? rnd(0.2, 1) : (0.25 + 0.75 * Math.pow(h, 0.8)) * 0.8), c = Math.cos(t), s = Math.sin(t);
      const tang = up ? 2 : big ? 14 : 10;
      if (fire && i % 2 === 0) { P.fire.style(-4, 1, 0.022, 0, 1, 1); P.fire.emit(x + c * rr, gy + h * H, z + s * rr, -s * tang, rnd(2, 5), c * tang, rnd(0.3, 0.6), rnd(0.06, 0.14), 0.02, 1, 0.7, 0.35, 1); }
      else { P.wind.style(-1, 1.2, 0.07, 0, 1, 0); P.wind.emit(x + c * rr, gy + h * H, z + s * rr, -s * tang - c * (big ? 3 : 0), up ? rnd(5, 9) : rnd(1.5, 4), c * tang - s * (big ? 3 : 0), rnd(0.25, 0.5), 0.04, 0.01, C[0] + 0.15, C[1] + 0.1, C[2] + 0.1, 0.75); }
    }
    const m = rate(R, 1, up ? 3 : big ? 14 : 7, dt);
    for (let i = 0; i < m; i++) leaves(x, gy + rnd(0.2, H * 0.6), z, 1, rad * 0.7, up ? 4 : 3, up ? 2.5 : 9);
    if (!up) {
      const g = rate(R, 2, big ? 40 : 18, dt);
      P.earth.style(-0.5, 0.5, 0.01, 0, 0, 0);
      for (let i = 0; i < g; i++) { const t = Math.random() * TAU, rr = rad * rnd(0.3, 0.9), c = rnd(0.25, 0.5); P.earth.emit(x + Math.cos(t) * rr, gy + rnd(0, H * 0.5), z + Math.sin(t) * rr, -Math.sin(t) * 9, rnd(1, 3), Math.cos(t) * 9, rnd(0.5, 1), rnd(0.05, 0.12), 0.04, c * 1.1, c * 0.95, c * 0.75, 1); }
      if (Math.random() < dt * (big ? 6 : 3)) smoke(x, gy + 0.3, z, 1, rad, fire ? SOOT : DUSTC, 0.35, rad * 0.8, 1, 0.8);
    }
  }

  // ------------------------------------------------------------ constructs
  function drawConstruct(R, k, dt) {
    const kind = R.kind, ice = kind === 'ice' || (kind !== 'stone' && kind !== 'pillar' && kind !== 'rock' && R.el === 'water');
    const dmg = 1 - R.hp / R.maxHp, alive = R.fade === 0;
    let rise = R.rise;
    if (!alive) rise *= R.broke || R.melted ? 1 : (R.fade / R.fadeDur);
    const shrink = !alive && (R.broke || R.melted) ? R.fade / R.fadeDur : 1;
    _q.setFromAxisAngle(AY, (R.seed - 5) * 0.016);
    if (kind === 'gate') return drawGate(R, k, dt, dmg, rise, shrink, alive);
    if (R.isNew) {
      decal(ice ? D_FROST : D_CRACK, R.x, R.y, R.z, 0, 1, 0, Math.max(R.w, R.d) * 0.9, ice ? 4 : 3, ice ? ICE : EARTH);
      if (kind === 'pillar') flash(R.x, R.y + 0.1, R.z, 0.5, 2.5, 0.4, ice ? ICE : DUSTC, 0.6, 1);
      shakeAt(R.x, R.y, R.z, kind === 'rock' ? 0.15 : 0.04);
    }
    if (kind === 'rock') {
      const hy = R.h * 0.5;
      rocks.add(mat(R.x, R.y + hy * 0.9 - R.h * (1 - rise), R.z, R.w * 0.58 * shrink, hy * 1.05 * shrink, R.d * 0.58 * shrink), dmg, R.seed, 0, 0, 1, 1, 1, 1);
    } else if (ice && (R.what === 'spike' || (R.w <= 1.25 && R.d <= 1.25 && R.h > 1.3 && R.h < 2.3))) {
      // an Ice Spikes leftover: a jagged cluster of crystals, not a block
      const a0 = alive ? 1 : (R.broke ? 1 : R.fade / R.fadeDur), base = R.y - R.h * (1 - rise);
      for (let j = 0; j < 4; j++) {
        const a = R.seed + j * 1.7, c = Math.cos(a), s = Math.sin(a), off = j === 0 ? 0 : 0.26 * R.w, ww = (j === 0 ? 0.5 : 0.3) * R.w * shrink;
        _ax.set(-s, 0, c); _q.setFromAxisAngle(_ax, j === 0 ? 0.06 : 0.3 + 0.08 * j);
        ices.add(mat(R.x + c * off, base - 0.05, R.z + s * off, ww, R.h * (j === 0 ? 1.05 : 0.8 - 0.1 * j) * shrink, ww), dmg, R.seed + j, 0, 0, 1, 1, 1, a0);
      }
    } else if (ice) {
      ices.add(mat(R.x, R.y - R.h * (1 - rise), R.z, R.w * 1.02 * shrink, R.h * shrink, R.d * 1.02 * shrink), dmg, R.seed, 0, 0, 1, 1, 1, alive ? 1 : (R.broke ? 1 : R.fade / R.fadeDur));
    } else {
      columns.add(mat(R.x, R.y - R.h * (1 - rise), R.z, R.w * 1.04 * shrink, R.h * shrink, R.d * 1.04 * shrink), dmg, R.seed, 0, 0, 1, 1, 1, 1);
    }
    // rising (or sinking): dust and grit at the base
    const moving = alive ? R.rise < 0.98 : !(R.broke || R.melted);
    if (moving) {
      const n = rate(R, 0, 40 * Math.max(R.w, R.d) * (ice ? camK(R.x, R.y + 0.5, R.z) : 1), dt), hw = R.w * 0.55, hd = R.d * 0.55;      // additive frost close to the lens whites out
      for (let i = 0; i < n; i++) {
        const e = Math.random() * 4 | 0, u = rnd(-1, 1), px = R.x + (e < 2 ? u * hw : (e === 2 ? -hw : hw)), pz = R.z + (e < 2 ? (e === 0 ? -hd : hd) : u * hd);
        if (ice) { P.water.style(-0.5, 2, 0, 0, 1, 0); P.water.emit(px, R.y + 0.1, pz, rnd(-0.5, 0.5), rnd(0.5, 1.5), rnd(-0.5, 0.5), rnd(0.3, 0.6), rnd(0.04, 0.08), 0.02, 0.7, 0.95, 1, 0.8); }
        else burst('earth', px, R.y + 0.05, pz, 1, 3.5, 0, 1, 0, 1.5, 1);
      }
      const m = rate(R, 1, 8 * Math.max(R.w, R.d), dt);
      if (m) smoke(R.x, R.y + 0.2, R.z, m, Math.max(R.w, R.d) * 0.6, ice ? FMIST : DUSTC, ice ? 0.3 : 0.45, 0.9, 0.9, 0.4);
      if (!ice && alive && Math.random() < dt * 6) debris(false, R.x + rnd(-hw, hw), R.y + 0.1, R.z + rnd(-hd, hd), rnd(-1.5, 1.5), rnd(2, 4), rnd(-1.5, 1.5), rnd(0.07, 0.14), R.y);
    } else if (ice && alive && Math.random() < dt * 2) smoke(R.x, R.y + 0.15, R.z, 1, Math.max(R.w, R.d) * 0.5, FMIST, 0.18, 0.8, 1.4, 0.15);
  }

  // ------------------------------------------------------------ zones
  function drawZone(R, k, dt) {
    const kind = R.kind, C = elc(R.el), alive = R.fade === 0, life = R.life > 0 ? R.life : 4, x = R.x, y = R.y, z = R.z;
    switch (kind) {
      case 'fireline': return drawFireline(R, k, dt);
      case 'cyclone': case 'tempest': case 'updraft': return drawVortex(R, k, dt, false);
      case 'firetornado': return drawFireTornado(R, k, dt, false);
      case 'rain': return drawRain(R, k, dt);
      case 'blaze': return drawBlazeZone(R, k, dt);
      case 'whirl': return drawWhirl(R, k, dt);
      case 'fist': return drawFist(R, k, dt);
      case 'stormcloud': return drawStormCloud(R, k, dt);
      case 'shock': return drawShock(R, k, dt);
      case 'grasp': return drawGrasp(R, k, dt);
      case 'shroud': return drawShroud(R, k, dt);
      case 'drain': return drawDrain(R, k, dt);
      case 'buffalo': if (drawMountZone(R, k, dt, 'buffalo')) return; return drawBuffalo(R, k, dt);
      case 'airavata': if (drawMountZone(R, k, dt, 'airavata')) return; return drawBuffalo(R, k, dt);
      case 'spout': return drawSpout(R, k, dt);
      case 'skybolt': return drawSkybolt(R, k, dt);
      case 'preta': return drawPreta(R, k, dt);
      case 'twister': return drawTwister(R, k, dt);
      case 'sig': return drawSig(R, k, dt);
      case 'shadow': return drawShadowWalk(R, k, dt);
      case 'telegraph': {
        if (R.what === 'judgment') return drawJudgment(R, k, dt);
        const prog = clamp(R.age / life, 0, 1), rad = clamp(R.r, 0.5, 14);
        _q.identity();
        decals.add(mat(x, y + 0.04, z, rad, 1, rad), D_TELE, prog, k, R.seed, C[0], C[1], C[2], 0);
        if (alive && prog > 0.6) lightCand(x, y + 0.5, z, C, 6 * prog, 1);
        if (alive) teleTick(R, prog, rad, dt);
        return;
      }
      case 'steam': {
        const rad = clamp(R.r, 1, 10);
        if (R.isNew) smoke(x, y + 0.6, z, 14, rad * 0.6, STEAM, 0.8, 2.2, 1.6, 1.2);
        if (alive) { const n = rate(R, 0, 9 + rad * rad * 1.1, dt); if (n) smoke(x, y + rnd(0.2, 2.2), z, n, rad * 0.85, STEAM, 0.72, rnd(1.6, 2.6), rnd(1.6, 2.4), 0.4); }
        return;
      }
      case 'dust': {
        const rad = clamp(R.r, 1, 10);
        _q.setFromAxisAngle(AY, R.seed); decals.add(mat(x, y + 0.03, z, rad, 1, rad), D_SWIRL, 0, k * 0.8, R.seed, DUSTC[0], DUSTC[1], DUSTC[2], 0);
        if (alive) {
          const n = rate(R, 0, 8 + rad * rad, dt);
          P.smoke.style(-0.1, 0.6, 0, 2, 0, 0);
          for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; P.smoke.emit(x + Math.cos(t) * rr, y + rnd(0.2, 2.4), z + Math.sin(t) * rr, -Math.sin(t) * 3, rnd(0, 0.5), Math.cos(t) * 3, rnd(1.4, 2.2), rnd(1.4, 2.2), rnd(2.2, 3), DUSTC[0], DUSTC[1], DUSTC[2], 0.62); }
          const g = rate(R, 1, 30, dt); P.earth.style(2, 0.4, 0.02, 0, 0, 0);
          for (let i = 0; i < g; i++) { const t = Math.random() * TAU, rr = rad * rnd(0.2, 1); P.earth.emit(x + Math.cos(t) * rr, y + rnd(0.2, 2.5), z + Math.sin(t) * rr, -Math.sin(t) * 7, rnd(-0.5, 1), Math.cos(t) * 7, rnd(0.4, 0.8), rnd(0.04, 0.08), 0.03, 0.55, 0.45, 0.32, 1); }
        }
        return;
      }
      case 'mud': {
        const rad = clamp(R.r, 0.5, 10);
        _q.setFromAxisAngle(AY, R.seed);
        decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_MUD, 0, k, R.seed, MUDC[0], MUDC[1], MUDC[2], 0);
        if (R.isNew) { P.earth.style(18, 0.4, 0, 0, 0, 0); for (let i = 0; i < 24; i++) P.earth.emit(x + rnd(-1, 1), y + 0.2, z + rnd(-1, 1), rnd(-4, 4), rnd(3, 6), rnd(-4, 4), rnd(0.4, 0.7), rnd(0.1, 0.18), 0.08, 0.16, 0.1, 0.05, 1); }
        if (alive && Math.random() < dt * 4) { const t = Math.random() * TAU, rr = rad * rnd(0, 0.85); P.earth.style(14, 0.3, 0, 0, 0, 0); for (let i = 0; i < 4; i++) P.earth.emit(x + Math.cos(t) * rr, y + 0.05, z + Math.sin(t) * rr, rnd(-0.6, 0.6), rnd(1, 2), rnd(-0.6, 0.6), 0.35, 0.06, 0.03, 0.18, 0.11, 0.06, 1); }
        return;
      }
      case 'slick': {
        if (R.seg) {
          const dx = R.x1 - x, dz = R.z1 - z, L = Math.sqrt(dx * dx + dz * dz);
          _q.setFromAxisAngle(AY, Math.atan2(-dz, dx));
          decals.add(mat((x + R.x1) * 0.5, y + 0.035, (z + R.z1) * 0.5, L * 0.5 + 0.8, 1, clamp(R.r, 0.5, 4)), D_SLICK, 0, k, R.seed, C[0], C[1], C[2], 0);
        } else { _q.setFromAxisAngle(AY, R.seed); const rad = clamp(R.r, 0.5, 10); decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_SLICK, 0, k, R.seed, C[0], C[1], C[2], 0); }
        if (alive && Math.random() < dt * 3) { P.wind.style(0, 1, 0, 3, 1, 0); P.wind.emit(x + rnd(-1, 1) * R.r, y + 0.06, z + rnd(-1, 1) * R.r, 0, 0, 0, 0.3, 0.12, 0.02, 0.8, 0.95, 1, 0.7); }
        return;
      }
      case 'burn': {
        const rad = clamp(R.r, 0.4, 8);
        _q.setFromAxisAngle(AY, R.seed);
        decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_BURN, 0, k, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
        if (alive) {
          const n = rate(R, 0, 10 + 10 * rad * rad, dt);
          for (let i = 0; i < n; i++) {
            const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad * 0.85;
            if (i % 3 === 0) { P.fire.style(-2.5, 1.5, 0, 0, 1, 1); P.fire.emit(x + Math.cos(t) * rr, y + 0.15, z + Math.sin(t) * rr, 0, rnd(0.8, 1.6), 0, rnd(0.35, 0.6), rnd(0.25, 0.45), 0.05, 1, 0.55, 0.2, 0.8); }
            else { P.fire.style(-3, 1.5, 0.03, 0, 1, 1); P.fire.emit(x + Math.cos(t) * rr, y + 0.1, z + Math.sin(t) * rr, rnd(-0.5, 0.5), rnd(1, 3), rnd(-0.5, 0.5), rnd(0.4, 0.8), rnd(0.04, 0.08), 0.02, 1, 0.75, 0.4, 1); }
          }
          const m = rate(R, 1, 1.5 * rad, dt); if (m) smoke(x, y + 0.6, z, m, rad * 0.6, SOOT, 0.3, 0.8, 1.5, 0.8);
          lightCand(x, y + 0.6, z, FIRE, 6 + 3 * rad, 1.5);
        }
        return;
      }
      case 'geyser': {
        const rad = clamp(R.r, 0.6, 5), t = R.age, end = R.life > 0 ? clamp((R.life - t) / 0.3, 0, 1) : 1;
        const hgt = (R.h > 1 ? R.h : 7) * Math.min(1, t / 0.12) * end * k;
        _q.identity();
        if (hgt > 0.05) columnsW.add(mat(x, y, z, rad * 0.55, hgt, rad * 0.55), R.seed, 1, 0, 1, 1, 1, 1, 1);
        if (R.isNew) { decal(D_SPLASH, x, y, z, 0, 1, 0, rad * 1.4, 3, WATER); burst('water', x, y + 0.3, z, 50, 9, 0, 1, 0, 1.4, 1.3); flash(x, y + 0.2, z, 1, rad * 2.5, 0.4, MIST, 0.7, 1); shakeAt(x, y, z, 0.15); }
        if (alive && hgt > 0.5) {
          const n = rate(R, 0, 120, dt); P.water.style(14, 0.4, 0.04, 0, 0, 0);
          for (let i = 0; i < n; i++) { const a = Math.random() * TAU; P.water.emit(x + Math.cos(a) * rad * 0.4, y + hgt * rnd(0.85, 1), z + Math.sin(a) * rad * 0.4, Math.cos(a) * rnd(1, 4), rnd(2, 6), Math.sin(a) * rnd(1, 4), rnd(0.5, 0.9), rnd(0.07, 0.15), 0.04, 0.75, 0.9, 1, 0.9); }
          const m = rate(R, 1, 10, dt); if (m) smoke(x, y + hgt, z, m, rad * 0.5, MIST, 0.35, 1.2, 0.8, 1);
        }
        return;
      }
      case 'sleet': {
        const rad = clamp(R.r, 1, 8);
        _q.setFromAxisAngle(AY, R.seed);
        decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_FROST, 0, k, R.seed, ICE[0], ICE[1], ICE[2], 0);
        if (R.isNew) {
          flash(x, y + 1, z, 1, rad * 2, 0.45, ICE, 0.9, 1); flash(x, y + 1, z, 2, 0.5, 0.3, WHITE, 0.9, 3);
          for (let i = 0; i < 12; i++) debris(true, x, y + 1, z, rnd(-6, 6), rnd(2, 7), rnd(-6, 6), rnd(0.08, 0.18), y);
          P.water.style(3, 1.5, 0.05, 0, 1, 0);
          for (let i = 0; i < 70; i++) { const u = Math.random() * TAU, s = rnd(2, rad * 2); P.water.emit(x, y + 1, z, Math.cos(u) * s, rnd(-1, 3), Math.sin(u) * s, rnd(0.4, 0.8), rnd(0.04, 0.08), 0.02, 0.8, 0.97, 1, 0.9); }
        }
        if (alive && Math.random() < dt * 20) { P.water.style(4, 0.5, 0.05, 0, 1, 0); P.water.emit(x + rnd(-rad, rad), y + rnd(1, 3), z + rnd(-rad, rad), 0, -3, 0, 0.6, 0.04, 0.02, 0.85, 0.97, 1, 0.9); }
        return;
      }
      case 'ram': {
        // Rock Slide: a slab rolling under the rider, heading = travelled direction since it appeared
        let hx = x - R.ox, hz = z - R.oz; const hl = Math.sqrt(hx * hx + hz * hz);
        if (hl > 0.05) { hx /= hl; hz /= hl; } else { hx = 0; hz = 1; }
        _q.setFromAxisAngle(AY, Math.atan2(hx, hz)); _ax.set(1, 0, 0); _q2.setFromAxisAngle(_ax, R.age * 9); _q.multiply(_q2);
        rocks.add(mat(x, y + 0.45, z, 1.0 * k, 0.55 * k, 1.0 * k), 0.1, R.seed, 0, 0, 1, 1, 1, 1);
        if (alive) {
          const m = rate(R, 0, 26, dt); if (m) smoke(x - hx * 0.8, y + 0.2, z - hz * 0.8, m, 0.7, DUSTC, 0.45, 1.1, 0.8, 0.5);
          const g = rate(R, 1, 30, dt); P.earth.style(18, 0.4, 0, 0, 0, 0);
          for (let i = 0; i < g; i++) { const c = rnd(0.25, 0.5); P.earth.emit(x + rnd(-0.6, 0.6), y + 0.1, z + rnd(-0.6, 0.6), -hx * rnd(2, 5) + rnd(-1.5, 1.5), rnd(1.5, 4), -hz * rnd(2, 5) + rnd(-1.5, 1.5), rnd(0.4, 0.7), rnd(0.05, 0.1), 0.03, c * 1.1, c * 0.95, c * 0.75, 1); }
        }
        return;
      }
      case 'gust': {
        // Tailwind puff around the dashing wind fighter: a spinning crescent ring and outward streaks
        _q.setFromAxisAngle(AY, R.age * 14 + R.seed);
        crescs.add(mat(x, y + 1, z, 1.6 * k, 1.6 * k, 1.2 * k), R.seed, 0.9, 0, 0, WIND[0], WIND[1], WIND[2], k);
        if (R.isNew) { burst('wind', x, y + 1, z, 30, 6, 0, 0.2, 0, 0.5, 1.2); leaves(x, y + 0.5, z, 4, 1, 1.5, 4); }
        return;
      }
      default: {
        const rad = clamp(R.r, 0.4, 10);
        _q.identity();
        decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_GLOW, 0, k * 0.5, R.seed, C[0], C[1], C[2], 0);
        if (alive) { const n = rate(R, 0, 6 + rad * 2, dt); for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; burst(R.el, x + Math.cos(t) * rr, y + 0.2, z + Math.sin(t) * rr, 1, 1.5, 0, 1, 0, 1.5, 1); } }
      }
    }
  }
  function drawFireline(R, k, dt) {
    let x0 = R.x, z0 = R.z, x1 = R.x1, z1 = R.z1;
    if (!R.seg) { x0 = R.x - 3.5; x1 = R.x + 3.5; z1 = R.z; }
    const dx = x1 - x0, dz = z1 - z0, L = Math.max(0.5, Math.sqrt(dx * dx + dz * dz)), H = (R.h > 0.5 ? R.h : 3) * (0.15 + 0.85 * clamp(R.age / 0.25, 0, 1)) * k;
    const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5, y = R.y, alive = R.fade === 0, ux = dx / L, uz = dz / L;
    _q.setFromAxisAngle(AY, Math.atan2(-uz, ux));
    const ck = camKSeg(x0, z0, x1, z1, y, H), ka = k * ck * ck;      // cast 3-5 m ahead it is a curtain over the lower screen: fade it hard
    sheets.add(mat(mx, y, mz, L + 0.6, H, 1), R.seed, 1, L * 0.9, 0, 1, 1, 1, 0.8 * ka);
    sheets.add(mat(mx - uz * 0.25, y, mz + ux * 0.25, L + 0.3, H * 0.75, 1), R.seed + 5, 1, L * 1.2, 0, 1, 1, 1, 0.35 * ka);
    sheets.add(mat(mx + uz * 0.25, y, mz - ux * 0.25, L + 0.3, H * 0.6, 1), R.seed + 9, 1, L * 1.1, 0, 1, 1, 1, 0.3 * ka);
    decals.add(mat(mx, y + 0.035, mz, L * 0.5 + 0.8, 1, 1.6), D_HEAT, 0, k, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    // flame bodies along the wall (cylinder bands), so it has depth from every side and is not a card seen edge-on
    _q.identity();
    const nb = clamp(Math.round(L / 1.3), 2, 8);
    for (let i = 0; i < nb; i++) {
      const u = (i + 0.5) / nb - 0.5, bx = mx + ux * u * L, bz = mz + uz * u * L, hh = H * (0.7 + 0.3 * Math.sin(R.seed * 3 + i * 2.3));
      flames.add(mat(bx, y, bz, 0.55, hh, 0.55), R.seed + i * 1.7, 1, 5, 1, 1, 1, 1, 0.55 * ka);
    }
    if (R.isNew) { decal(D_SCORCH, mx, y, mz, 0, 1, 0, 1.5, 6, FIRE); }
    if (!alive) return;
    lightCand(mx, y + 1.4, mz, FIRE, 45 * (0.92 + 0.05 * Math.sin(tm * 8 + R.seed) + 0.03 * Math.sin(tm * 4.7 + R.seed * 2)), 6);
    // a long wall: heat shimmer and floor light at both ends too, not just one blob in the middle
    for (let e = -1; e <= 1; e += 2) { const ex = mx + ux * L * 0.32 * e, ez = mz + uz * L * 0.32 * e; heatCand(ex, y + H * 0.6, ez, H * 0.7, 0.9, 0); lightCand(ex, y + 1, ez, FIRE, 18, 2); }
    // embers: a few, small, drifting up out of the tongues (a dense spray of streaks reads as hair, not fire)
    const n = rate(R, 0, 5 * L, dt);
    P.fire.style(-2.5, 1.4, 0.018, 5, 1, 1);
    for (let i = 0; i < n; i++) { const u = Math.random(); P.fire.emit(x0 + dx * u + rnd(-0.3, 0.3), y + rnd(H * 0.3, H * 0.9), z0 + dz * u + rnd(-0.3, 0.3), rnd(-0.8, 0.8), rnd(1, 2.6), rnd(-0.8, 0.8), rnd(0.5, 1.1), rnd(0.025, 0.05), 0.012, 1, 0.7, 0.35, 0.9); }
    const m = rate(R, 1, 1.2 * L, dt);
    for (let i = 0; i < m; i++) { const u = Math.random(); smoke(x0 + dx * u, y + H, z0 + dz * u, 1, 0.3, SOOT, 0.35, 1, 1.6, 1.2); }
  }
  let fistN = 0;
  function drawFist(R, k, dt) {
    const t = R.age, life = R.life > 0 ? R.life : 1.2, sc = clamp(R.r * 0.45, 1.2, 2.4);
    let up = t < 0.16 ? (t / 0.16) * 1.08 : t < 0.3 ? 1.08 - (t - 0.16) / 0.14 * 0.08 : 1;
    const sink = clamp((life - t) / 0.35, 0, 1);
    up *= sink * k;
    if (R.isNew) {
      decal(D_CRACK, R.x, R.y, R.z, 0, 1, 0, sc * 2.6, 5, EARTH);
      flash(R.x, R.y + 0.2, R.z, 1, sc * 5, 0.5, DUSTC, 0.9, 1);
      for (let i = 0; i < 26; i++) debris(false, R.x + rnd(-1, 1) * sc, R.y + 0.3, R.z + rnd(-1, 1) * sc, rnd(-6, 6), rnd(5, 12), rnd(-6, 6), rnd(0.12, 0.35), R.y);
      smoke(R.x, R.y + 0.3, R.z, 16, sc * 1.6, DUSTC, 0.6, 2, 1.4, 1.5);
      burst('earth', R.x, R.y + 0.2, R.z, 60, 9, 0, 1, 0, 1.2, 1.5);
      shakeAt(R.x, R.y, R.z, 0.6);
    }
    if (fistN >= fists.length) return;
    const m = fists[fistN++];
    m.visible = up > 0.01;
    m.position.set(R.x, R.y - 3.8 * sc * (1 - Math.min(1, up)), R.z);
    m.rotation.set(0, R.yaw0 + (R.seed - 5) * 0.05, 0);
    m.scale.setScalar(sc);
    m.updateMatrix();
    if (R.fade === 0 && t < 0.3) { const n = rate(R, 0, 120, dt); for (let i = 0; i < n; i++) burst('earth', R.x + rnd(-1, 1) * sc, R.y + 0.1, R.z + rnd(-1, 1) * sc, 1, 6, 0, 1, 0, 1.5, 1.3); }
  }

  // ------------------------------------------------------------ events
  function handleEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    const x = ev.x, y = ev.y, z = ev.z;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const type = str(ev.type), el = str(ev.el), kind = str(ev.kind), pw = clamp(Math.round(num(ev.pow, 1)), 1, 3), C = elc(el);
    let nx = num(ev.nx, 0), ny = num(ev.ny, 1), nz = num(ev.nz, 0);
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (nl < 1e-4) { nx = 0; ny = 1; nz = 0; } else { nx /= nl; ny /= nl; nz /= nl; }
    const id = ev.id;
    switch (type) {
      case 'arc': {      // lightning (and its kin) from x,y,z to x1,y1,z1 (spells.js header)
        const x1 = num(ev.x1, NaN), y1 = num(ev.y1, NaN), z1 = num(ev.z1, NaN);
        if (!Number.isFinite(x1 + y1 + z1)) return;
        if (kind === 'drain') { drainPulse(x, y, z, x1, y1, z1); return; }
        if (kind === 'mirror') { arcAdd(A_MIRROR, x, y, z, x1, y1, z1, 0.3, 0.08, SHADEL, CRIMSON, 1); mirrorFlash(x, z); flash(x1, y1, z1, 0.3, 1.6, 0.2, CRIMSON, 0.9, 0); burst('shade', x1, y1, z1, 14, 4, 0, 1, 0, 0.4, 1); return; }
        const strike = kind === 'strike' || kind === 'drop';
        const w = strike ? (kind === 'drop' ? 0.26 : 0.2) : kind === 'chain' ? 0.14 - 0.02 * pw : kind === 'blink' ? 0.1 : 0.07;
        arcAdd(strike ? A_STRIKE : A_BOLT, x, y, z, x1, y1, z1, strike ? 0.42 : kind === 'chain' ? 0.34 : 0.22, w, STORM, STORM, kind === 'chain' ? 4 - pw : 1);
        flash(x1, y1, z1, 0.3, 1 + w * 8, 0.12, BOLTW, 0.9, 0); flash(x1, y1, z1, 0.4, 1.6 + w * 10, 0.25, STORM, 0.8, 1);
        sparks(x1, y1, z1, strike ? 30 : 12, strike ? 8 : 5, STORM, 0.35);
        if (strike) { const g = ground(x1, y1, z1); decal(D_SCAR, x1, g, z1, 0, 1, 0, kind === 'drop' ? 3.5 : 1.8, 6, STORM); flash(x1, g + 0.3, z1, 1, 5, 0.35, STORM, 0.8, 1); shakeAt(x1, g, z1, 0.35); }
        return;
      }
      case 'cast':
        flash(x, y, z, 0.25 * pw, 0.6 + 0.35 * pw, 0.14, C, 0.9, 0);
        flash(x, y, z, 0.15, 0.4 + 0.2 * pw, 0.1, WHITE, 0.8, 3);
        burst(el, x, y, z, 5 + 4 * pw, 2.5, 0, 0, 0, 0, 0.8);
        return;
      case 'spawn':
        if (el === 'earth') { decal(D_CRACK, x, y, z, 0, 1, 0, 1.5, 3, EARTH); smoke(x, y + 0.2, z, 3, 0.8, DUSTC, 0.45, 1, 0.9, 0.6); }
        else if (el === 'water') burst('water', x, y + 0.2, z, 10, 4, 0, 1, 0, 1, 1);
        else burst(el, x, y + 0.2, z, 8, 3, 0, 1, 0, 0.8, 1);
        flash(x, y + 0.1, z, 0.3, 1.6, 0.3, C, 0.5, 1);
        return;
      case 'impact': {
        if (kind === 'blink' || str(ev.what) === 'blink') { blinkFx(x, y, z); return; }
        if (kind === 'clap') return;     // the clap shot draws itself
        if (kind === 'judgment') { const T = id !== undefined ? maps[2].get(id) : null; txAdd(X_VERDICT, x, y, z, T ? clamp(T.r, 2, 14) : 7, 13, 0.75); return; }
        if (isBurst(kind)) {   // a technique's telegraph burst (spells.js): draw it once, at the event
          const T = id !== undefined ? maps[2].get(id) : null;
          if (T && T.burst) return;
          if (T) T.burst = true;
          teleBurst(kind, x, y, z, T ? T.r : (kind === 'vacuum' ? 6 : kind === 'mshock' ? 3 : 0.9), T ? T.owner : str(ev.what), el);
          return;
        }
        if (kind === 'spout' || kind === 'skybolt' || kind === 'preta') return;      // the wrath zones draw their own strike
        const big = kind === 'boulder' || kind === 'meteor' || kind === 'lance';
        burst(el, x, y, z, 10 + 8 * pw + (big ? 20 : 0), 4 + 1.5 * pw, nx, ny, nz, 1.2, 1 + 0.2 * pw);
        flash(x, y, z, 0.3, 0.8 + 0.5 * pw, 0.16, C, 0.9, 0);
        const dt = el === 'fire' ? D_SCORCH : el === 'water' ? D_SPLASH : el === 'earth' ? D_CRACK : el === 'wind' ? D_SCUFF : el === 'storm' ? D_SCAR : el === 'shade' ? D_SHADOW : D_GLOW;
        decal(dt, x, y, z, nx, ny, nz, 0.5 + 0.35 * pw + (big ? 0.8 : 0), el === 'wind' ? 1.2 : 5, C);
        if (el === 'earth') { for (let i = 0; i < 2 + 2 * pw + (big ? 6 : 0); i++) debris(false, x + nx * 0.2, y + ny * 0.2, z + nz * 0.2, nx * 3 + rnd(-3, 3), ny * 3 + rnd(1, 5), nz * 3 + rnd(-3, 3), rnd(0.06, 0.12) * (big ? 2 : 1), ground(x, y, z)); smoke(x, y, z, 2 + pw, 0.5, DUSTC, 0.45, 0.8 + 0.3 * pw, 0.9, 0.5); }
        if (el === 'fire') smoke(x, y, z, pw, 0.3, SOOT, 0.35, 0.6, 0.9, 0.7);
        if (el === 'water') smoke(x, y, z, pw, 0.3, MIST, 0.3, 0.6, 0.6, 0.5);
        push(x, y, z, 1.5 + pw + (big ? 3 : 0), 4 + 3 * pw + (big ? 10 : 0), 2 + pw);
        if (kind === 'meteor') { decal(D_SCORCH, x, y, z, 0, 1, 0, 5, 6, FIRE); flash(x, y + 0.5, z, 1, 12, 0.6, FIRE, 1, 1); flash(x, y + 1, z, 3, 1, 0.35, WHITE, 1, 0); burst('fire', x, y + 0.3, z, 120, 14, 0, 1, 0, 0.8, 2); smoke(x, y + 0.5, z, 20, 4, SOOT, 0.6, 2.4, 2, 1.5); shakeAt(x, y, z, 0.8); }
        else if (pw >= 3 || big) shakeAt(x, y, z, big ? 0.35 : 0.2);
        return;
      }
      case 'hit': {
        if (kind === 'melee' || str(ev.what) === 'melee') { const n = Number.isFinite(ev.n) ? ev.n : Math.round(num(ev.pow, 1)) - 1; meleeHit(el, x, y, z, nx, ny, nz, n === 3 || n === 6 || n === 7 || n === 8 || n === 9 || n === 11 || n === 14 || n === 15 || n === 19, weightOf(ev.by)); if (n >= 7) comboHit(el, n, x, y, z, nx, nz); if (isFinisher(n)) { const w = weaponOfFighter(ev.by); if (w && w.type !== 'relic' && w.type !== 'staff') weaponEnder(w, el, x, y, z, nx, nz); } return; }
        burst(el, x, y, z, 22 + 10 * pw, 6 + 2 * pw, nx, ny, nz, 0.6, 1.2 + 0.2 * pw);
        flash(x, y, z, 0.4, 1.5 + 0.5 * pw, 0.18, C, 1, 0);
        flash(x, y, z, 0.2, 1.2 + 0.4 * pw, 0.12, WHITE, 1, 3);
        flash(x, y, z, 0.3, 1.8 + 0.6 * pw, 0.3, C, 0.8, 1);
        if (el === 'earth') for (let i = 0; i < 3 * pw; i++) debris(false, x, y, z, rnd(-4, 4), rnd(2, 6), rnd(-4, 4), rnd(0.06, 0.13), ground(x, y, z));
        shakeAt(x, y, z, 0.1 + 0.08 * pw);
        return;
      }
      case 'grab': grabFx(el, x, y, z); return;
      case 'fin': finStartFx(el, x, y, z); return;
      case 'burst': flash(x, y + 0.2, z, 0.5, 3.5, 0.3, WHITE, 0.9, 1); burst(el || 'wind', x, y, z, 30, 8, 0, 0.2, 0, 0.3, 1.2); txAdd(X_GUSTRING, x, ground(x, y, z) + 0.6, z, 3, 1, 0.4); push(x, y, z, 4, 8, 3); return;
      case 'throw': throwFx(str(ev.what) || el, x, y, z, nx, nz); return;
      case 'slam': slamFx(el, x, y, z, kind); push(x, y, z, 5, 14, 6); return;
      case 'heal': healFx(x, y, z, el); return;
      case 'mantle': smoke(x, y + 0.1, z, 3, 0.4, DUSTC, 0.4, 0.5, 0.7, 0.4); burst('earth', x, y + 0.05, z, 8, 2.5, 0, 1, 0, 1, 0.8); return;
      case 'clash': case 'react': {
        const w = str(ev.what) || kind;
        if (w === 'conduct' || kind === 'conduct') { conductFx(x, y, z); return; }
        if (w === 'strike' && type === 'react') return;     // the arc draws the strike
        if (w === 'burnaway') { burst('fire', x, y, z, 30, 6, 0, 0.5, 0, 0.5, 1.2); burst('shade', x, y, z, 12, 3, 0, 1, 0, 0.5, 1); flash(x, y, z, 0.4, 2.4, 0.25, FIRE, 0.8, 1); lightCand(x, y, z, FIRE, 25, 4); return; }
        if (w === 'shock') { flash(x, y, z, 0.3, 1.8, 0.14, BOLTW, 0.9, 0); flash(x, y, z, 0.6, 4, 0.35, STORM, 0.8, 1); sparks(x, y, z, 30, 7, STORM, 0.4); for (let i = 0; i < 4; i++) arcAdd(A_BOLT, x, y + 0.3, z, x + rnd(-2.5, 2.5), y + 0.1, z + rnd(-2.5, 2.5), 0.22, 0.05, STORM, STORM, 1); shakeAt(x, y, z, 0.2); return; }
        flash(x, y, z, 0.5, 3.5, 0.35, WHITE, 0.9, 1);
        flash(x, y, z, 0.4, 2.2, 0.2, C, 1, 0);
        flash(x, y, z, 0.3, 1.2, 0.14, WHITE, 1, 3);
        decal(D_RING, x, ground(x, y, z), z, 0, 1, 0, 3, 0.45, C);
        burst(el || 'wind', x, y, z, 24, 7, 0, 0, 0, 0, 1.2); push(x, y, z, 4, 10, 4);
        if (w === 'steam') smoke(x, y, z, 12, 1.5, STEAM, 0.75, 2, 1.4, 1);
        else if (w === 'mud') { P.earth.style(18, 0.4, 0, 0, 0, 0); for (let i = 0; i < 30; i++) P.earth.emit(x, y, z, rnd(-6, 6), rnd(2, 7), rnd(-6, 6), rnd(0.4, 0.8), rnd(0.08, 0.16), 0.06, 0.16, 0.1, 0.05, 1); }
        else if (w === 'firestorm' || w === 'fire' || w === 'molten') { burst('fire', x, y, z, 50, 9, 0, 1, 0, 0.4, 1.5); lightCand(x, y, z, FIRE, 40, 8); }
        else if (w === 'sleet') { for (let i = 0; i < 8; i++) debris(true, x, y, z, rnd(-5, 5), rnd(1, 5), rnd(-5, 5), rnd(0.07, 0.15), ground(x, y, z)); burst('water', x, y, z, 30, 6, 0, 0, 0, 0, 1); }
        else if (w === 'dust') smoke(x, y, z, 10, 1.5, DUSTC, 0.65, 2, 1.4, 0.8);
        shakeAt(x, y, z, 0.25);
        return;
      }
      case 'break': {
        const R = id !== undefined ? maps[1].get(id) : null, ice = kind === 'ice' || el === 'water' || (R && R.kind === 'ice');
        let w = 1, h = 3, d = 1, gy = y;
        if (R) { R.broke = true; w = R.w; h = R.h * R.rise; d = R.d; gy = R.y; }
        const n = clamp(Math.round(w * h * d * 3), 8, 26);
        for (let i = 0; i < n; i++) debris(ice, x + rnd(-0.5, 0.5) * w, gy + rnd(0.1, 1) * h, z + rnd(-0.5, 0.5) * d, rnd(-5, 5), rnd(2, 8), rnd(-5, 5), rnd(0.12, 0.32), ground(x, gy + 0.5, z));
        smoke(x, gy + h * 0.4, z, 8, Math.max(w, d) * 0.6, ice ? FMIST : DUSTC, 0.55, 1.4, 1.2, 0.6);
        burst(ice ? 'water' : 'earth', x, gy + h * 0.5, z, 30, 6, 0, 0, 0, 0, 1.3);
        flash(x, gy + h * 0.5, z, 0.5, 2.5, 0.2, ice ? ICE : DUSTC, 0.7, 0);
        shakeAt(x, y, z, 0.3);
        return;
      }
      case 'melt': {
        const R = id !== undefined ? maps[1].get(id) : null;
        if (R) R.melted = true;
        smoke(x, y + 0.5, z, 8, 1, STEAM, 0.6, 1.4, 1.2, 1);
        P.water.style(14, 0.3, 0.04, 0, 0, 0);
        for (let i = 0; i < 40; i++) P.water.emit(x + rnd(-1, 1), y + rnd(0.2, 3), z + rnd(-1, 1), rnd(-0.5, 0.5), rnd(-1, 0.5), rnd(-0.5, 0.5), rnd(0.4, 0.8), rnd(0.05, 0.1), 0.03, 0.6, 0.85, 1, 0.9);
        decal(D_SPLASH, x, ground(x, y + 0.5, z), z, 0, 1, 0, 1.6, 3, WATER);
        return;
      }
      case 'expire': {
        if (kind === 'tempest' || kind === 'cyclone') {
          const big = kind === 'tempest';
          flash(x, y + 1, z, 1, big ? 16 : 7, 0.6, WIND, 1, 1); flash(x, y + 1.5, z, 2, 0.5, 0.4, WHITE, 0.8, 0);
          burst('wind', x, y + 2, z, big ? 120 : 50, big ? 20 : 12, 0, 0, 0, 0, 1.5);
          leaves(x, y + 1, z, big ? 30 : 12, 3, 4, 2);
          decal(D_RING, x, y, z, 0, 1, 0, big ? 10 : 5, 0.6, WIND);
          shakeAt(x, y, z, big ? 0.6 : 0.2); push(x, y, z, big ? 12 : 6, big ? 22 : 12, 8);
        } else if (kind === 'stone' || kind === 'pillar' || kind === 'rock') {
          smoke(x, y + 0.3, z, 5, 1, DUSTC, 0.45, 1.2, 1.1, 0.4);
          for (let i = 0; i < 4; i++) debris(false, x + rnd(-0.5, 0.5), y + rnd(0.2, 1.5), z + rnd(-0.5, 0.5), rnd(-1.5, 1.5), rnd(0.5, 2), rnd(-1.5, 1.5), rnd(0.08, 0.16), y);
        } else if (kind === 'ice') {
          smoke(x, y + 0.5, z, 5, 1, STEAM, 0.4, 1, 1, 0.6);
          burst('water', x, y + 1, z, 16, 2, 0, -1, 0, 0.6, 1);
        } else if (el === 'fire') smoke(x, y + 0.5, z, 6, 1, SOOT, 0.4, 1.2, 1.4, 1);
        else if (el === 'water') burst('water', x, y + 0.3, z, 12, 2.5, 0, 1, 0, 0.5, 1);
        else if (el === 'earth') smoke(x, y + 0.2, z, 4, 0.8, DUSTC, 0.4, 1, 1, 0.5);
        else burst(el || 'wind', x, y + 0.5, z, 10, 2, 0, 1, 0, 0.5, 1);
        return;
      }
      case 'reflect':
        flash(x, y, z, 0.6, 2.4, 0.25, WHITE, 1, 3);
        flash(x, y, z, 0.4, 3.0, 0.3, C, 1, 1);
        burst(el || 'wind', x, y, z, 26, 8, nx, ny, nz, 1, 1);
        P.wind.style(6, 1, 0.05, 0, 1, 0);
        for (let i = 0; i < 16; i++) P.wind.emit(x, y, z, rnd(-6, 6), rnd(0, 6), rnd(-6, 6), rnd(0.2, 0.4), 0.04, 0.01, 1, 0.95, 0.75, 1);
        shakeAt(x, y, z, 0.15);
        return;
      default:
        flash(x, y, z, 0.2, 1, 0.15, C, 0.7, 0);
        burst(el, x, y, z, 6, 2, 0, 0, 0, 0, 1);
    }
  }

  // ------------------------------------------------------------ fighters
  function getF(f) {
    let S = fmap.get(f);
    if (S) return S;
    S = fpool.length ? fpool.pop() : newF();
    S.f = f; S.seed = Math.random() * 10; S.mfl = -9; S.prevFrozen = 0; S.prevCharge = 0; S.prevArmor = 0; S.prevHeld = 0; S.guardT = 0; S.heldT = -9; S.mLimb = -1; S.mAt = 0;
    S.ac.fill(0); S.tn = 0; S.th = 0; S.mt.tn = 0; S.mt2.tn = 0; S.ft.tn = 0; S.ft2.tn = 0;
    S.fp = -1; S.fc = 0; S.ract = ''; S.rk = 0; S.dissT = -9; S.dissE = ''; S.aiT = 0; S.ai.fill(-9); S.aiH = 0;
    fmap.set(f, S); flive[fliveN++] = S;
    return S;
  }
  function frate(S, which, perSec, dt) {
    let a = S.ac[which] + perSec * dt;
    const n = Math.floor(a); a -= n; S.ac[which] = a;
    return n > 30 ? 30 : n;
  }
  function drawFighter(f, dt) {
    const b = f.b; if (!b || typeof b !== 'object') return;
    const x = num(b.x, NaN), y = num(b.y, NaN), z = num(b.z, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const S = getF(f); S.seen = frame;
    const st = f.status && typeof f.status === 'object' ? f.status : null, C = elc(f.el), yaw = num(f.yaw, 0), alive = f.alive !== false;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let cx = x, cy = y + 1.2, cz = z;
    if (typeof f.chestPos === 'function') { f.chestPos(_v); if (Number.isFinite(_v.x + _v.y + _v.z)) { cx = _v.x; cy = _v.y; cz = _v.z; } }
    // dash after-image (trail fades on its own once the dash ends)
    const dashing = alive && (f.act === 'dash' || f.act === 'thrown' || (st && num(st.inv, 0) > 0));
    if (dashing) {
      trailAdd(S, cx, cy, cz, 0.2);
      const n = frate(S, 3, 70, dt); P.wind.style(0, 4, 0.05, 0, 1, 0);
      for (let i = 0; i < n; i++) P.wind.emit(x + rnd(-0.3, 0.3), y + rnd(0.2, 1.8), z + rnd(-0.3, 0.3), -num(b.vx, 0) * 0.3, 0, -num(b.vz, 0) * 0.3, rnd(0.15, 0.3), 0.05, 0.02, C[0], C[1], C[2], 0.8);
    }
    if (S.tn > 0 && tm - S.tr[S.th * 4 + 3] < 0.35) {
      if (f.el === 'shade') rib.strip(S.tr, S.tn, S.th, dashing, cx, cy, cz, tm, 0.35, 1.0, DARKV[0], DARKV[1], DARKV[2], 0.7, 0, camx, camy, camz);      // Shadow Walk: a wake of shadow, not light
      else rib.strip(S.tr, S.tn, S.th, dashing, cx, cy, cz, tm, 0.35, 1.0, C[0], C[1], C[2], 0.45, 0.8, camx, camy, camz);
      if (f.el !== 'shade') rib.strip(S.tr, S.tn, S.th, dashing, cx, cy, cz, tm, 0.25, 0.4, 1, 1, 1, 0.25, 1, camx, camy, camz);
    }
    r4Fighter(f, S, st, C, x, y, z, cx, cy, cz, yaw, alive, dt);
    if (!alive) { S.prevCharge = 0; S.prevFrozen = 0; S.prevArmor = 0; S.prevHeld = 0; return; }
    drawMelee(f, S, C, dt);
    // charging a heavy (a drawn bow: f.charge is half draw, half load; only the load glows, on the arrow's point)
    const ch = f.act === 'w_bowdraw' ? clamp((num(f.charge, 0) - 0.5) * 2, 0, 1) : clamp(num(f.charge, 0), 0, 1);
    if (ch > 0.01) {
      let hx = cx + fx * 0.45, hy = cy, hz = cz + fz * 0.45;
      if (typeof f.handPos === 'function') {
        f.handPos(0, _a); f.handPos(1, _b);
        const sx = _a.x + _b.x, sy = _a.y + _b.y, sz = _a.z + _b.z;
        if (Number.isFinite(sx + sy + sz)) { hx = sx * 0.5; hy = sy * 0.5; hz = sz * 0.5; }
      }
      const bowA = f.act === 'w_aimbow' || f.act === 'w_bowdraw', wind = f.act === 'w_wind' || bowA, s = (0.1 + 0.3 * ch) * (bowA ? 0.4 : wind ? 0.55 : 1), el = f.el;      // a weapon loading (docs/CONTROLS.md): the element gathers small on the raised weapon's head, or on the drawn arrow's point, not a ball over the body
      if (bowA) { limbPos(f, 1, _v); if (Number.isFinite(_v.x + _v.y + _v.z)) { hx = _v.x + fx * 0.5; hy = _v.y; hz = _v.z + fz * 0.5; } }
      else if (el === 'storm' || el === 'shade' || wind) { propTip(f, _v); if (Number.isFinite(_v.x + _v.y + _v.z)) { hx = _v.x; hy = _v.y; hz = _v.z; } }
      if (el === 'storm') {      // the vajra gathers the storm: a crackling ball at its tip, arcs leaping off it
        _q.identity(); orbs.add(mat(hx, hy, hz, s * 0.7, s * 0.7, s * 0.7), S.seed, 0.2 + 0.4 * ch, 0, 0, STORM[0], STORM[1], STORM[2], 0.5 * camK(hx, hy, hz));
        for (let i = 0; i < 1 + (ch > 0.6 ? 1 : 0); i++) zap(hx, hy, hz, hx + brnd(-0.7, 0.7, S.seed + 1 + i * 7) * (0.4 + ch), hy + brnd(-0.6, 0.6, S.seed + 2 + i * 7) * (0.4 + ch), hz + brnd(-0.7, 0.7, S.seed + 3 + i * 7) * (0.4 + ch), S.seed + i + bph, 0.035, STORM, 0.9, 0, 9);
      } else if (el === 'shade') { setDirQ(0, 1, 0); orbs.add(mat(hx, hy, hz, s * 0.9, s * 0.9, s * 0.9), S.seed, 0, 0, 1, SHADE[0], SHADE[1], SHADE[2], 1); }
      else if (el === 'fire') { setDirQ(0, 1, 0); fireG.add(mat(hx, hy, hz, s, s, s), S.seed, 1.6, 0.5, 1 + 0.2 * ch, 1, 1, 1, 1); }
      else if (el === 'water') { _q.identity(); waterG.add(mat(hx, hy, hz, s, s, s), S.seed, 1.5, 0, 0, 1, 1, 1, 1); }
      else if (el === 'earth') { _ax.set(0.3, 1, 0.2).normalize(); _q.setFromAxisAngle(_ax, tm * 4); rocks.add(mat(hx, hy, hz, s, s, s), 0.5 * ch, S.seed, 0, 0, 1, 1, 1, 1); }
      else {
        _q.setFromAxisAngle(AY, tm * 12); _q2.setFromAxisAngle(AX, 0.3); _q.multiply(_q2);
        crescs.add(mat(hx, hy, hz, s * 1.6, s * 1.6, s * 1.6), S.seed, 1, 0, 0, C[0], C[1], C[2], 1);
        _q.setFromAxisAngle(AY, -tm * 9 + 1.5); _q2.setFromAxisAngle(AX, -0.5); _q.multiply(_q2);
        crescs.add(mat(hx, hy, hz, s * 1.3, s * 1.3, s * 1.3), S.seed + 1, 0.8, 0, 0, C[0], C[1], C[2], 1);
      }
      glow.push(hx, hy, hz, 0, 0, 0, s * 5, 0, 0, C[0], C[1], C[2], (0.25 + 0.35 * ch) * (el === 'storm' || el === 'shade' || wind ? 0.45 * camK(hx, hy, hz) : 1), 0.99);
      lightCand(hx, hy, hz, C, 3 + 22 * ch, 2 + 3 * ch);
      const n = frate(S, 0, 30 + 70 * ch, dt), ps = el === 'fire' ? P.fire : el === 'water' ? P.water : el === 'earth' ? P.earth : P.wind;
      ps.style(0, 0, 0.05, 0, el === 'earth' ? 0 : 1, 0);
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, t = Math.random() * TAU, q = Math.sqrt(1 - u * u), rr = rnd(0.7, 1.3), life = rnd(0.25, 0.4);
        const ox = q * Math.cos(t) * rr, oy = u * rr, oz = q * Math.sin(t) * rr;
        ps.emit(hx + ox, hy + oy, hz + oz, -ox / life, -oy / life, -oz / life, life, 0.05, 0.02, el === 'earth' ? 0.5 : C[0] * 0.7 + 0.3, el === 'earth' ? 0.42 : C[1] * 0.7 + 0.3, el === 'earth' ? 0.3 : C[2] * 0.7 + 0.3, 0.9);
      }
      if (ch >= 0.999 && S.prevCharge < 0.999) flash(hx, hy, hz, 0.2, 1.6, 0.25, C, 1, 1);
    }
    S.prevCharge = ch;
    if (!st) return;
    drawMoves(f, S, st, C, x, y, z, cx, cy, cz, yaw, dt);
    // burn
    const burn = num(st.burn, 0);
    if (burn > 0) {
      const a = clamp(burn, 0.25, 1);
      _q.identity();
      flames.add(mat(x, y, z, 0.5, 1.75, 0.5), S.seed, 1, 5, 1, 1, 1, 1, 0.85 * a);
      const n = frate(S, 1, 30, dt); P.fire.style(-3, 1.5, 0.03, 0, 1, 1);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.fire.emit(x + Math.cos(t) * 0.38, y + rnd(0.2, 1.7), z + Math.sin(t) * 0.38, rnd(-0.5, 0.5), rnd(1, 2.5), rnd(-0.5, 0.5), rnd(0.3, 0.6), rnd(0.04, 0.09), 0.02, 1, 0.72, 0.35, 1); }
      lightCand(x, y + 1, z, FIRE, 8 * a, 1.2);
    }
    // wet drips
    const wet = clamp(num(st.wet, 0), 0, 3);
    if (wet > 0) {
      const n = frate(S, 2, 4 * wet, dt); P.water.style(14, 0.2, 0.04, 0, 0, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.water.emit(x + Math.cos(t) * 0.33, y + rnd(0.5, 1.7), z + Math.sin(t) * 0.33, 0, -0.4, 0, rnd(0.4, 0.6), rnd(0.035, 0.055), 0.03, 0.45, 0.72, 1, 0.9); }
    }
    // chill / frozen
    const chill = num(st.chill, 0), frozen = num(st.frozen, 0);
    if (chill > 0 || frozen > 0) {
      _q.identity(); decals.add(mat(x, y + 0.04, z, 0.9, 1, 0.9), D_FROST, 0, 0.8, S.seed, ICE[0], ICE[1], ICE[2], 0);
      if (Math.random() < dt * 14) { P.water.style(-0.3, 1, 0, 3, 1, 0); P.water.emit(x + rnd(-0.4, 0.4), y + rnd(0.2, 1.8), z + rnd(-0.4, 0.4), 0, 0.2, 0, rnd(0.3, 0.5), rnd(0.06, 0.1), 0.02, 0.75, 0.95, 1, 0.9); }
    }
    if (frozen > 0) {
      _q.setFromAxisAngle(AY, yaw + S.seed);
      ices.add(mat(x, y - 0.05, z, 1.05, 2.15, 1.05), clamp(1 - frozen / 1.3, 0, 1) * 0.8, S.seed, 0, 0, 1, 1, 1, 1);
      if (Math.random() < dt * 2) smoke(x, y + 0.2, z, 1, 0.5, FMIST, 0.2, 0.8, 1.2, 0.2);
    } else if (S.prevFrozen > 0) {
      for (let i = 0; i < 12; i++) debris(true, x + rnd(-0.4, 0.4), y + rnd(0.2, 1.9), z + rnd(-0.4, 0.4), rnd(-4, 4), rnd(1, 5), rnd(-4, 4), rnd(0.08, 0.18), y);
      flash(x, y + 1, z, 0.5, 2.5, 0.25, ICE, 0.9, 1); burst('water', x, y + 1, z, 20, 4, 0, 0, 0, 0, 1);
    }
    S.prevFrozen = frozen;
    // stunned / knocked down: sparks circling the head
    if (num(st.stun, 0) > 0 || num(st.down, 0) > 0) {
      let hx = x, hy = y + 1.75, hz = z;
      if (typeof f.headPos === 'function') { f.headPos(_v); if (Number.isFinite(_v.x + _v.y + _v.z)) { hx = _v.x; hy = _v.y; hz = _v.z; } }
      for (let i = 0; i < 3; i++) { const a = tm * 7 + i * 2.094; glow.push(hx + Math.cos(a) * 0.3, hy + 0.3 + Math.sin(a * 2) * 0.04, hz + Math.sin(a) * 0.3, 0, 0, 0, 0.13, 0, a, 1, 0.85, 0.4, 1, 3.99); }
    }
    // guard: curved shield in front, brighter just after it is raised (the deflect window)
    if (num(st.guard, 0) > 0) {
      if (S.guardT <= 0) S.guardT = tm;
      const fresh = clamp(1 - (tm - S.guardT) / 0.25, 0, 1);
      _q.setFromAxisAngle(AY, yaw);
      shields.add(mat(cx + fx * 0.1, cy, cz + fz * 0.1, 0.95, 1.05, 0.75), S.seed, 0.8 + 1.4 * fresh, 0, 0, C[0], C[1], C[2], 1);
      if (fresh > 0) lightCand(cx + fx * 0.8, cy, cz + fz * 0.8, C, 10 * fresh, 3);
    } else S.guardT = 0;
    // Indra's and Yama's statuses
    if (num(st.mantle, 0) > 0) drawMantle(f, S, x, y, z, cx, cy, cz);
    if (num(st.mirror, 0) > 0) {
      const fv = clamp(1 - (tm - S.mfl) / 0.35, 0, 1);
      _q.setFromAxisAngle(AY, tm * 0.5 + S.seed);
      orbs.add(mat(cx, cy - 0.2, cz, 0.85, 1.2, 0.85), S.seed, 0, fv, 2, SHADEL[0], SHADEL[1], SHADEL[2], 1);
      if (fv > 0) lightCand(cx, cy, cz, SHADEL, 22 * fv, 4);
    }
    if (num(st.mark, 0) > 0) {     // marked for judgment: Yama's sigil over the head
      let hx = x, hy = y + 1.75, hz = z;
      if (typeof f.headPos === 'function') { f.headPos(_v); if (Number.isFinite(_v.x + _v.y + _v.z)) { hx = _v.x; hy = _v.y; hz = _v.z; } }
      glow.push(hx, hy + 0.55, hz, 0, 0, 0, 0.34, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.8 + 0.2 * Math.sin(tm * 5 + S.seed), 8.99);
      glow.push(hx, hy + 0.55, hz, 0, 0, 0, 0.7, 0, 0, SHADEL[0], SHADEL[1], SHADEL[2], 0.12, 0.99);
    }
    if (num(st.root, 0) > 0) {     // bound by the Pasha: coils of rope-light round the feet
      _q.setFromAxisAngle(AY, tm * 1.2 + S.seed);
      decals.add(mat(x, y + 0.05, z, 0.9, 1, 0.9), D_ROOT, 0, 1, S.seed, ROPE[0], ROPE[1], ROPE[2], 0);
      loopAt(x, y + 0.22, z, 1, 0, 0, 0, 0, 1, 0.36, 0.06, ROPE, 0.85, 0.08);
      loopAt(x, y + 0.42, z, 1, 0, 0, 0, 0, 1, 0.32, 0.05, ROPE, 0.6, 0.1);
      lightCand(x, y + 0.3, z, ROPE, 5, 1);
    }
    drawHazard(f, S, st, x, y, z, dt);
    // ultimate ready: subtle aura
    if (num(f.ult, 0) >= 100) {
      glow.push(cx, cy - 0.1, cz, 0, 0, 0, 1.5, 0, 0, C[0], C[1], C[2], 0.1 + 0.04 * Math.sin(tm * 4 + S.seed), 0.99);
      const n = frate(S, 3, 7, dt); const ps = f.el === 'fire' ? P.fire : f.el === 'water' ? P.water : P.wind;
      ps.style(-1, 0.5, 0.02, 0, 1, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU; ps.emit(x + Math.cos(t) * 0.5, y + rnd(0, 0.6), z + Math.sin(t) * 0.5, 0, rnd(0.6, 1.2), 0, rnd(0.8, 1.3), 0.05, 0.02, C[0], C[1], C[2], 0.8); }
    }
  }

  // ------------------------------------------------------------ transients
  function stepFlashes(dt) {
    for (let i = 0; i < NF; i++) {
      const f = fl[i]; if (f.t >= f.dur) continue;
      f.t += dt; const u = clamp(f.t / f.dur, 0, 1), e = 1 - (1 - u) * (1 - u);
      glow.push(f.x, f.y, f.z, 0, 0, 0, f.s0 + (f.s1 - f.s0) * e, 0, f.t * 3, f.r, f.g, f.b, f.a * (1 - u), f.shape + 0.99);
    }
  }
  function stepDecals(dt) {
    for (let i = 0; i < ND; i++) {
      const d = dl[i]; if (d.t >= d.dur) continue;
      d.t += dt; const u = clamp(d.t / d.dur, 0, 1);
      if (d.ny > 0.995) _q.setFromAxisAngle(AY, d.yaw);
      else { _ax.set(d.nx, d.ny, d.nz); _q.setFromUnitVectors(AY, _ax); }
      const grow = d.type === D_RING ? 0.3 + 0.7 * Math.sqrt(u) : 1;
      decals.add(mat(d.x, d.y, d.z, d.size * grow * d.len, 1, d.size * grow), d.type, d.type === D_RING ? u : 1 - u, Math.min(1, (1 - u) * 3), d.seed, d.r, d.g, d.b, 0);
    }
  }
  function stepDebris(dt) {
    for (let i = 0; i < NB; i++) {
      if (bage[i] >= blife[i]) continue;
      bage[i] += dt;
      bvy[i] -= 26 * dt; bx[i] += bvx[i] * dt; by[i] += bvy[i] * dt; bz[i] += bvz[i] * dt; bang[i] += bspin[i] * dt;
      if (by[i] < bgy[i] + bsz[i] * 0.5 && bvy[i] < 0) {
        by[i] = bgy[i] + bsz[i] * 0.5; bvy[i] = -bvy[i] * 0.3; bvx[i] *= 0.55; bvz[i] *= 0.55; bspin[i] *= 0.5;
        if (Math.abs(bvy[i]) < 0.6) bvy[i] = 0;
      }
      const s = bsz[i] * clamp((blife[i] - bage[i]) / 0.35, 0, 1);
      _ax.set(baxx[i], baxy[i], baxz[i]); _q.setFromAxisAngle(_ax, bang[i]);
      if (bice[i]) iceChunks.add(mat(bx[i], by[i] - s * 0.5, bz[i], s, s * 1.4, s), 0.6, i, 0, 0, 1, 1, 1, 1);
      else chunks.add(mat(bx[i], by[i], bz[i], s, s, s), 0.4, i * 0.37, 0, 0, 1, 1, 1, 1);
    }
  }

  // ------------------------------------------------------------ the expanded move sets (docs/MOVES.md section 8)
  // Every fire move has its own shape: tornado = spinning pillar with whipping tongues, pillars = vertical jets,
  // dive = a low ring of flame racing outward, aura = flames licking the body and burning fists, jets = thrust
  // cones from hands and feet, hurl = a round burst. All fire stays half-opaque (FLAME_FS / FUNNEL_FS) and lights
  // stay under the shared 0.45 factor in pickLights, so nothing whites out when it fills the view.
  function groundBelow(x, y, z) {
    const a = ctx.arena;
    if (a && typeof a.groundAt === 'function') { const g = a.groundAt(x, z, y + 0.1); if (Number.isFinite(g) && g <= y + 0.1 && g > y - 30) return g; }
    return NaN;
  }
  // a horizontal (or tilted) ring of three crescents around a centre: held rings, veil ribbons, gust rings
  function ringAt(x, y, z, rad, width, C, a, rot, tx, tz) {
    const tl = Math.sqrt(tx * tx + tz * tz);
    if (tl > 1e-4) { _ax.set(tx / tl, 0, tz / tl); _q2.setFromAxisAngle(_ax, tl); } else _q2.identity();
    for (let i = 0; i < 3; i++) {
      _q.setFromAxisAngle(AY, rot + i * 2.0944); _q.premultiply(_q2);
      _v.set(0, 0, rad).applyQuaternion(_q);
      crescs.add(mat(x + _v.x, y + _v.y, z + _v.z, rad, width, rad), i * 1.7 + rot, 1, 0, 0, C[0], C[1], C[2], a);
    }
  }
  function decalLine(type, x0, z0, x1, z1, y, width, dur, C) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.sqrt(dx * dx + dz * dz); if (L < 0.2) return;
    const d = dl[dli]; dli = (dli + 1) % ND;
    d.t = 0; d.dur = dur; d.type = type; d.x = (x0 + x1) * 0.5; d.y = y + 0.03; d.z = (z0 + z1) * 0.5; d.nx = 0; d.ny = 1; d.nz = 0;
    d.size = width; d.len = (L * 0.5 + width * 0.6) / width; d.r = C[0]; d.g = C[1]; d.b = C[2]; d.seed = Math.random() * 10; d.yaw = Math.atan2(-dz, dx);
  }
  function txAdd(type, x, y, z, r, h, dur) {
    const o = tx[txi]; txi = (txi + 1) % NX;
    o.type = type; o.t = 0; o.dur = dur; o.x = x; o.y = y; o.z = z; o.r = r; o.h = h; o.seed = Math.random() * 10; o.acc = 0; o.fresh = true; o.flag = false; o.e = ''; o.me = false;
    return o;
  }
  function txRate(o, perSec, dt) { o.acc += perSec * dt; const n = Math.floor(o.acc); o.acc -= n; return n > 40 ? 40 : n; }

  // Fire Tornado: a roaring pillar of fire (three counter-rotating flame layers, a licking skirt, whipping tongues)
  function drawFireTornado(R, k, dt, isShot) {
    const rad = clamp(isShot ? Math.max(R.r * 2, 1.4) : R.r, 1, 6), H = R.h > 1 ? R.h : 7, alive = R.fade === 0, x = R.x, z = R.z;
    if (isShot && alive && Math.random() < dt * 4) R.gy = ground(R.x, R.y, R.z);
    const gy = isShot ? R.gy : R.y;
    _q.identity();
    const ck = camKSeg(x, z, x, z, gy, H, rad), ka = k * ck;      // a lens inside the funnel sees a veil, not a wall of fire
    funnels.add(mat(x, gy, z, rad * 1.05, H, rad * 1.05), R.seed, -4.5, 0.4, 1, 1, 1, 1, 0.6 * ka);
    funnels.add(mat(x, gy, z, rad * 0.72, H * 0.96, rad * 0.72), R.seed + 3, 7.5, 0.28, 1, 1, 1, 1, 0.7 * ka);
    funnels.add(mat(x, gy, z, rad * 0.4, H * 0.88, rad * 0.4), R.seed + 6, 11, 0.35, 1, 1, 1, 1, 0.55 * ka);
    flames.add(mat(x, gy, z, rad * 0.92, H * 0.4 * k, rad * 0.92), R.seed, 1, 7, 1, 1, 1, 1, 0.7 * ka);
    flames.add(mat(x, gy + H * 0.28, z, rad * 0.78, H * 0.5 * k, rad * 0.78), R.seed + 4, 1, 5, 1, 1, 1, 1, 0.45 * ka);
    for (let i = 0; i < 6; i++) {
      const u = (i + 0.5) / 6, a = tm * (4.5 + i * 0.5) + i * 1.9 + R.seed, rr = rad * (0.4 + 0.55 * u), c = Math.cos(a), s = Math.sin(a), sz = (0.32 + 0.18 * u) * k;
      setDirQ(s, 0.6, -c);   // the tongue's tail trails its spin (the motion is (-s, c)) and rises
      fireG.add(mat(x + c * rr, gy + (0.1 + u * 0.85) * H, z + s * rr, sz, sz, sz), R.seed + i, 3.2, 0.75, 0.62, 1, 1, 1, 0.45 * k);
    }
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, gy + 0.035, z, rad * 1.25, 1, rad * 1.25), D_BURN, 0, k, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    _q.setFromAxisAngle(AY, -tm * 2);
    decals.add(mat(x, gy + 0.04, z, rad * 1.6, 1, rad * 1.6), D_SWIRL, 0, k * 0.8, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    lightCand(x, gy + 1.5, z, FIRE, 40 * k * (0.92 + 0.05 * Math.sin(tm * 7 + R.seed) + 0.03 * Math.sin(tm * 4.1 + R.seed * 2)), 7);
    lightCand(x, gy + H * 0.65, z, FIRE, 22 * k, 4);
    if (R.isNew && !isShot) { flash(x, gy + 0.3, z, 1, rad * 2.4, 0.45, FIRE, 0.7, 1); shakeAt(x, gy, z, 0.2); }
    if (!alive) return;
    const n = rate(R, 0, 110, dt);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * TAU, h = Math.random(), rr = rad * (0.3 + 0.65 * h) * rnd(0.7, 1.05), c = Math.cos(t), s = Math.sin(t);
      if (i % 3 === 0) { P.fire.style(-3, 1.2, 0, 0, 1, 1); P.fire.emit(x + c * rr, gy + h * H, z + s * rr, -s * 9, rnd(3, 6), c * 9, rnd(0.3, 0.55), rnd(0.25, 0.45), 0.08, 1, 0.5, 0.15, 0.55); }
      else { P.fire.style(-4, 0.8, 0.022, 0, 1, 1); P.fire.emit(x + c * rr, gy + h * H, z + s * rr, -s * 11, rnd(3, 7), c * 11, rnd(0.35, 0.7), rnd(0.05, 0.11), 0.02, 1, rnd(0.6, 0.85), rnd(0.25, 0.45), 1); }
    }
    const m = rate(R, 1, 12, dt); if (m) smoke(x, gy + H * 0.92, z, m, rad * 0.7, SOOT, 0.42, rad * 0.9, 1.8, 1.6);
    const g = rate(R, 2, 22, dt); P.earth.style(-0.5, 0.5, 0.01, 0, 0, 0);
    for (let i = 0; i < g; i++) { const t = Math.random() * TAU, rr = rad * rnd(0.5, 1.1), c = rnd(0.2, 0.4); P.earth.emit(x + Math.cos(t) * rr, gy + rnd(0, 1.2), z + Math.sin(t) * rr, -Math.sin(t) * 8, rnd(1, 3), Math.cos(t) * 8, rnd(0.5, 1), rnd(0.05, 0.1), 0.04, c * 1.1, c * 0.85, c * 0.7, 1); }
  }

  // Healing Rain: a dim cloud, falling streaks, ripples, a wet teal-lit circle
  function drawRain(R, k, dt) {
    const rad = clamp(R.r, 1, 10), x = R.x, y = R.y, z = R.z, alive = R.fade === 0, top = y + (R.h > 3 ? Math.min(R.h, 9) * 0.8 : 6.5);
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_SLICK, 0, k * 0.6, R.seed, WATER[0], WATER[1], WATER[2], 0);
    decals.add(mat(x, y + 0.04, z, rad * 1.02, 1, rad * 1.02), D_GLOW, 0, k * 0.15, R.seed, TEAL[0], TEAL[1], TEAL[2], 0);
    lightCand(x, y + 2.5, z, TEAL, 9 * k, 2);
    if (R.isNew) { smoke(x, top, z, 16, rad * 0.8, MIST, 0.5, 2.6, 2, 0.1); flash(x, y + 0.2, z, 1, rad * 2, 0.6, TEAL, 0.5, 1); }
    if (!alive) return;
    const m = rate(R, 1, 6 + rad, dt); if (m) { P.smoke.style(0.05, 0.4, 0, 2, 0, 0); for (let i = 0; i < m; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; P.smoke.emit(x + Math.cos(t) * rr, top + rnd(-0.3, 0.5), z + Math.sin(t) * rr, rnd(-0.3, 0.3), 0, rnd(-0.3, 0.3), rnd(1.8, 2.6), rnd(1.6, 2.4), rnd(2.4, 3.2), 0.5, 0.6, 0.68, 0.5); } }
    const n = rate(R, 0, 26 * rad, dt); P.water.style(4, 0, 0.05, 0, 0.6, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; P.water.emit(x + Math.cos(t) * rr, top - rnd(0, 0.6), z + Math.sin(t) * rr, 0.4, -15, 0, 0.42, 0.03, 0.02, 0.6, 0.85, 1, 0.55); }
    if (Math.random() < dt * (4 + rad * 2)) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad * 0.95; decal(D_RING, x + Math.cos(t) * rr, y, z + Math.sin(t) * rr, 0, 1, 0, rnd(0.25, 0.5), 0.55, RIPC); }
    const s = rate(R, 2, 3 * rad, dt); P.water.style(10, 0.5, 0.02, 0, 0, 0);
    for (let i = 0; i < s; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; P.water.emit(x + Math.cos(t) * rr, y + 0.05, z + Math.sin(t) * rr, rnd(-0.8, 0.8), rnd(1, 2), rnd(-0.8, 0.8), 0.25, 0.04, 0.01, 0.7, 0.9, 1, 0.8); }
  }

  // Blaze Aura's reach: a low ring of flame at 2.6 m around the owner (the body flames come from st.blaze)
  function drawBlazeZone(R, k, dt) {
    const rr = clamp(R.r, 0.8, 6), x = R.x, y = R.y, z = R.z;
    _q.identity();
    flames.add(mat(x, y, z, rr, 0.5 * k, rr), R.seed, 1, Math.max(6, rr * 6), 1, 1, 1, 1, 0.45 * k);
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, y + 0.03, z, rr * 1.06, 1, rr * 1.06), D_RING, 0.4, 0.6 * k, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 24 * rr, dt); P.fire.style(-3, 1.5, 0.03, 0, 1, 1);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.fire.emit(x + Math.cos(t) * rr, y + rnd(0.05, 0.4), z + Math.sin(t) * rr, -Math.cos(t) * 0.6, rnd(0.8, 2), -Math.sin(t) * 0.6, rnd(0.3, 0.5), rnd(0.04, 0.07), 0.02, 1, 0.7, 0.35, 0.9); }
  }

  // Whirlwind Kick: a spinning shell of air around the body
  function drawWhirl(R, k, dt) {
    const rad = clamp(R.r, 0.8, 3), x = R.x, y = R.y, z = R.z, H = R.h > 1 ? R.h : 2.4;
    _q.identity();
    funnels.add(mat(x, y, z, rad, H, rad), R.seed, 16, 0.75, 0, WIND[0], WIND[1], WIND[2], 0.55 * k);
    heatCand(x, y + H * 0.5, z, rad * 1.2, 0.5 * k, 1);
    funnels.add(mat(x, y + 0.1, z, rad * 0.75, H * 0.9, rad * 0.75), R.seed + 3, -12, 0.9, 0, 1, 1, 1, 0.3 * k);
    for (let j = 0; j < 3; j++) ringAt(x, y + 0.35 + j * H * 0.32, z, rad * (0.85 + 0.12 * j), 0.18, WIND, 0.6 * k, tm * (18 - j * 3) + j, 0.12 * Math.sin(tm * 3 + j), 0.12 * Math.cos(tm * 3 + j));
    _q.setFromAxisAngle(AY, -tm * 6);
    decals.add(mat(x, y + 0.04, z, rad * 1.5, 1, rad * 1.5), D_SWIRL, 0, k, R.seed, WIND[0], WIND[1], WIND[2], 0);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 70, dt); P.wind.style(0, 2, 0.06, 0, 1, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); P.wind.emit(x + c * rad, y + rnd(0.1, H), z + s * rad, -s * 14, rnd(0, 1.5), c * 14, rnd(0.15, 0.3), 0.035, 0.01, 0.85, 1, 0.95, 0.8); }
    if (Math.random() < dt * 8) leaves(x, y + 0.3, z, 1, rad, 2, 10);
  }

  // telegraphs of the techniques: what is about to erupt shows while the ring fills
  function teleTick(R, prog, rad, dt) {
    const w = R.what, x = R.x, y = R.y, z = R.z;
    if (w === 'pillar') {
      const n = rate(R, 1, 30 + 60 * prog, dt); P.fire.style(-3, 2, 0.03, 0, 1, 1);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad * 0.7; P.fire.emit(x + Math.cos(t) * rr, y + 0.05, z + Math.sin(t) * rr, 0, rnd(1, 3 + 3 * prog), 0, rnd(0.2, 0.4), rnd(0.04, 0.07), 0.02, 1, 0.65, 0.3, 1); }
      _q.identity(); decals.add(mat(x, y + 0.036, z, rad * 0.8, 1, rad * 0.8), D_BURN, 0, prog, R.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    } else if (w === 'spike') {
      _q.setFromAxisAngle(AY, R.seed); decals.add(mat(x, y + 0.036, z, rad, 1, rad), D_FROST, 0, prog, R.seed, ICE[0], ICE[1], ICE[2], 0);
      if (Math.random() < dt * 12) smoke(x, y + 0.1, z, 1, rad * 0.5, FMIST, 0.3, 0.6, 0.6, 0.3);
    } else if (w === 'fissure') {
      const n = rate(R, 1, 40 * prog + 10, dt); P.earth.style(20, 0.4, 0, 0, 0, 0);
      for (let i = 0; i < n; i++) { const c = rnd(0.25, 0.5); P.earth.emit(x + rnd(-rad, rad) * 0.6, y + 0.05, z + rnd(-rad, rad) * 0.6, rnd(-0.5, 0.5), rnd(1.5, 3.5), rnd(-0.5, 0.5), 0.3, rnd(0.04, 0.08), 0.02, c * 1.1, c * 0.95, c * 0.75, 1); }
    } else if (w === 'vacuum') {
      _q.setFromAxisAngle(AY, tm * 5); decals.add(mat(x, y + 0.04, z, rad * 1.05, 1, rad * 1.05), D_SWIRL, 0, 0.25 + 0.3 * prog, R.seed, WIND[0], WIND[1], WIND[2], 0);
      const n = rate(R, 1, 50 + 90 * prog, dt); P.wind.style(0, 0, 0.05, 0, 1, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t), h = rnd(0.2, 2.6), l = rnd(0.3, 0.45); P.wind.emit(x + c * rad, y + h, z + s * rad, -c * rad / l * 0.8, (1 - h) / l * 0.4, -s * rad / l * 0.8, l, 0.04, 0.01, 0.85, 1, 0.95, 0.7); }
    }
  }
  // a telegraph burst: from its 'impact' event (spells.js) or, failing that, when the telegraph runs out
  function teleEnd(R) { R.burst = true; teleBurst(R.what, R.x, R.y, R.z, R.r, R.owner, R.el); }
  function isBurst(w) { return w === 'pillar' || w === 'spike' || w === 'fissure' || w === 'vacuum' || w === 'mshock'; }
  function teleBurst(w, x, y, z, r, owner, el) {
    if (w === 'mshock') mshockFx(el, x, y, z, clamp(r, 1, 6));
    else if (w === 'pillar') txAdd(X_PILLAR, x, y, z, clamp(r, 0.5, 2), 6.5, 0.8);
    else if (w === 'spike') txAdd(X_SPIKE, x, y, z, clamp(r, 0.5, 2), 1.9, 0.6);
    else if (w === 'vacuum') txAdd(X_IMPLODE, x, y, z, clamp(r, 1, 10), 1, 0.45);
    else if (w === 'fissure') {
      txAdd(X_ERUPT, x, y, z, clamp(r, 0.5, 2), 1.4, 0.65);
      let j = -1; for (let i = 0; i < FQ; i++) if (fqo[i] === owner) { j = i; break; }
      if (j >= 0 && tm - fqt[j] < 0.6) decalLine(D_CRACK, fqx[j], fqz[j], x, z, y, 1.1, 4, EARTH);
      if (j < 0) { j = fqi; fqi = (fqi + 1) % FQ; fqo[j] = owner; }
      fqx[j] = x; fqz[j] = z; fqt[j] = tm;
    }
  }

  // the timed bursts
  function stepTx(dt) {
    for (let i = 0; i < NX; i++) {
      const o = tx[i]; if (o.t >= o.dur) continue;
      o.t += dt;
      const u = clamp(o.t / o.dur, 0, 1), fresh = o.fresh; o.fresh = false;
      if (o.type === X_PILLAR) txPillar(o, u, fresh, dt);
      else if (o.type === X_SPIKE) txSpike(o, u, fresh);
      else if (o.type === X_ERUPT) txErupt(o, u, fresh, dt);
      else if (o.type === X_IMPLODE) txImplode(o, u, fresh);
      else if (o.type === X_FIRERING) txFireRing(o, u, fresh, dt);
      else if (o.type === X_GUSTRING) txGust(o, u, fresh, dt);
      else if (o.type === X_VERDICT) txVerdict(o, u, fresh, dt);
      else if (o.type === X_DROP) txDrop(o, u, fresh, dt);
      else if (o.type === X_AWAKE) txAwake(o, u, fresh, dt);
      else if (o.type === X_SOUND) txSound(o, u, fresh, dt);
    }
  }
  // Flame Pillars: a geyser of fire jetting straight up
  function txPillar(o, u, fresh, dt) {
    const x = o.x, y = o.y, z = o.z, fall = u > 0.5 ? 1 - (u - 0.5) / 0.5 : 1, hh = o.h * Math.min(1, o.t / 0.07) * (0.55 + 0.45 * fall), r = o.r;
    if (fresh) {
      decal(D_SCORCH, x, y, z, 0, 1, 0, r * 1.6, 5, FIRE);
      flash(x, y + 0.4, z, 0.6, r * 4, 0.3, FIRE, 0.75, 1); flash(x, y + 1.2, z, 0.5, 2, 0.16, FIRE, 0.9, 0);
      burst('fire', x, y + 0.3, z, 36, 12, 0, 1, 0, 2.5, 1.4); smoke(x, y + 0.3, z, 4, r, SOOT, 0.4, 1, 1, 1); shakeAt(x, y, z, 0.12);
    }
    _q.identity();
    const ck0 = camK(x, camy, z), ck = ck0 * ck0 * 0.85;      // the camera height: a column the lens is inside of fades the most
    const vs = Math.max(1, hh / 2.2);
    flames.add(mat(x, y, z, r * 0.7, hh, r * 0.7), o.seed, vs, 6, 1, 1, 1, 1, 0.9 * fall * ck);
    flames.add(mat(x, y, z, r * 0.42, hh * 1.08, r * 0.42), o.seed + 3, vs, 9, 1, 1, 1, 1, 0.55 * fall * ck);
    setDirQ(0, 1, 0);
    const cs = r * (0.35 + 0.25 * fall);
    fireG.add(mat(x, y + 0.3, z, cs, cs, cs), o.seed, clamp(hh / cs - 1, 0, 14), 0.7, 0.75, 1, 1, 1, 0.75 * fall * ck);
    lightCand(x, y + hh * 0.4, z, FIRE, 38 * fall, 6);
    if (u > 0.8) return;
    const n = txRate(o, 160 * ck0, dt);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * TAU, rr = Math.random() * r * 0.5;
      if (i % 4 === 0) { P.fire.style(-2, 1.5, 0, 0, 1, 1); P.fire.emit(x + Math.cos(t) * rr, y + rnd(0, hh * 0.6), z + Math.sin(t) * rr, Math.cos(t) * 1.5, rnd(8, 14), Math.sin(t) * 1.5, rnd(0.3, 0.5), rnd(0.25, 0.4), 0.06, 1, 0.45, 0.12, 0.55); }
      else { P.fire.style(-3, 0.6, 0.022, 0, 1, 1); P.fire.emit(x + Math.cos(t) * rr, y + rnd(0, hh * 0.4), z + Math.sin(t) * rr, Math.cos(t) * rnd(1, 3), rnd(10, 18), Math.sin(t) * rnd(1, 3), rnd(0.35, 0.6), rnd(0.05, 0.1), 0.02, 1, rnd(0.6, 0.85), rnd(0.25, 0.45), 1); }
    }
    if (Math.random() < dt * 10) smoke(x, y + hh, z, 1, r * 0.5, SOOT, 0.35, 0.9, 1.2, 1.4);
  }
  // Ice Spikes: a jagged cluster of crystals bursts up, then sinks
  function txSpike(o, u, fresh) {
    const x = o.x, y = o.y, z = o.z, s = Math.min(1, o.t / 0.07) * (u > 0.6 ? 1 - (u - 0.6) / 0.4 : 1);
    if (fresh) {
      decal(D_FROST, x, y, z, 0, 1, 0, o.r * 1.6, 4, ICE);
      flash(x, y + 0.8, z, 0.4, 2.4, 0.22, ICE, 0.7, 1);
      for (let i = 0; i < 8; i++) debris(true, x, y + 0.6, z, rnd(-4, 4), rnd(3, 7), rnd(-4, 4), rnd(0.07, 0.15), y);
      burst('water', x, y + 0.5, z, 20, 5, 0, 1, 0, 1, 1); smoke(x, y + 0.3, z, 4, 0.8, FMIST, 0.4, 0.9, 0.9, 0.5); shakeAt(x, y, z, 0.08);
    }
    for (let j = 0; j < 4; j++) {
      const a = o.seed + j * 1.7, c = Math.cos(a), sn = Math.sin(a), off = j === 0 ? 0 : 0.3, hh = o.h * (j === 0 ? 1 : 0.75 - j * 0.1) * s, ww = (j === 0 ? 0.42 : 0.26) * o.r;
      _ax.set(-sn, 0, c); _q.setFromAxisAngle(_ax, j === 0 ? 0.08 : 0.35 + 0.1 * j);
      if (hh > 0.02) ices.add(mat(x + c * off, y - 0.05, z + sn * off, ww, hh, ww), 0.15, o.seed + j, 0, 0, 1, 1, 1, 1);
    }
  }
  // Fissure: jagged rock bursts out of the crack, then sinks back
  function txErupt(o, u, fresh, dt) {
    const x = o.x, y = o.y, z = o.z, s = Math.min(1, o.t / 0.08) * (u > 0.55 ? 1 - (u - 0.55) / 0.45 : 1);
    if (fresh) {
      decal(D_CRACK, x, y, z, 0, 1, 0, o.r * 1.8, 4, EARTH);
      flash(x, y + 0.3, z, 0.5, 3, 0.3, DUSTC, 0.8, 1);
      for (let i = 0; i < 12; i++) debris(false, x + rnd(-0.4, 0.4), y + 0.3, z + rnd(-0.4, 0.4), rnd(-4, 4), rnd(5, 10), rnd(-4, 4), rnd(0.1, 0.25), y);
      burst('earth', x, y + 0.2, z, 40, 9, 0, 1, 0, 1.4, 1.3); smoke(x, y + 0.3, z, 8, 1, DUSTC, 0.55, 1.5, 1.2, 1.2); shakeAt(x, y, z, 0.22);
    }
    for (let j = 0; j < 3; j++) {
      const a = o.seed + j * 2.1, c = Math.cos(a), sn = Math.sin(a), off = j === 0 ? 0 : 0.35, hh = o.h * (j === 0 ? 1 : 0.7);
      _ax.set(-sn, 0, c); _q.setFromAxisAngle(_ax, j === 0 ? 0.1 : 0.4);
      rocks.add(mat(x + c * off, y - hh * 0.9 + hh * 1.3 * s, z + sn * off, 0.32 * o.r, hh * 0.75, 0.32 * o.r), 0.35, o.seed + j, 0.25 * s, 0, 1, 1, 1, 1);
    }
    if (u < 0.5) { const n = txRate(o, 60, dt); for (let i = 0; i < n; i++) burst('earth', x + rnd(-0.5, 0.5), y + 0.1, z + rnd(-0.5, 0.5), 1, 6, 0, 1, 0, 1.6, 1.2); }
  }
  // Vacuum: everything rushes INTO the centre, then a soft pop
  function txImplode(o, u, fresh) {
    const x = o.x, y = o.y, z = o.z, r = o.r;
    if (fresh) {
      P.wind.style(0, 0, 0.07, 0, 1, 0);
      for (let i = 0; i < 160; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t), rr = r * rnd(0.7, 1.15), h = rnd(0.1, 2.8), l = rnd(0.25, 0.4); P.wind.emit(x + c * rr, y + h, z + s * rr, -c * rr / l, (1.1 - h) / l, -s * rr / l, l, rnd(0.03, 0.06), 0.01, 0.85, 1, 0.95, 0.85); }
      P.earth.style(0, 0, 0.02, 0, 0, 0);
      for (let i = 0; i < 40; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t), rr = r * rnd(0.5, 1), l = rnd(0.3, 0.45), q = rnd(0.25, 0.5); P.earth.emit(x + c * rr, y + rnd(0.05, 0.6), z + s * rr, -c * rr / l, rnd(0.5, 2), -s * rr / l, l, rnd(0.05, 0.09), 0.03, q * 1.1, q * 0.95, q * 0.75, 1); }
      leaves(x, y + 0.5, z, 8, r * 0.9, 1, -6);
      flash(x, y + 1, z, 2.5, 0.3, 0.4, WIND, 0.5, 0);
      decal(D_SWIRL, x, y, z, 0, 1, 0, r, 0.6, WIND);
    }
    const rr = Math.max(0.2, r * (1 - u));
    ringAt(x, y + 0.5, z, rr, 0.3, WIND, 0.75 * (1 - u * 0.5), tm * 14, 0, 0);
    ringAt(x, y + 1.6, z, rr * 0.85, 0.25, WIND, 0.6 * (1 - u * 0.5), -tm * 11, 0, 0);
    if (u > 0.85 && !o.flag) {
      o.flag = true;
      flash(x, y + 1, z, 0.3, 2.8, 0.25, WIND, 0.9, 1); flash(x, y + 1, z, 0.2, 1.2, 0.15, WHITE, 0.6, 3);
      burst('wind', x, y + 1, z, 40, 9, 0, 0.3, 0, 0.4, 1.2); smoke(x, y + 0.3, z, 6, 1.2, DUSTC, 0.4, 1.2, 1, 0.6); shakeAt(x, y, z, 0.3);
    }
  }
  // Phoenix Dive landing: a low ring of flame racing outward over the ground
  function txFireRing(o, u, fresh, dt) {
    const x = o.x, y = o.y, z = o.z, rr = o.r * (0.12 + 0.88 * Math.sqrt(u)), a = 1 - u;
    if (fresh) {
      decal(D_SCORCH, x, y, z, 0, 1, 0, o.r * 1.1, 6, FIRE); decal(D_BURN, x, y, z, 0, 1, 0, o.r * 0.7, 3, FIRE);
      flash(x, y + 0.5, z, 1, 4, 0.3, FIRE, 0.8, 0);
      burst('fire', x, y + 0.3, z, 70, 13, 0, 1, 0, 0.6, 1.6); smoke(x, y + 0.5, z, 12, 2, SOOT, 0.5, 1.8, 1.6, 1.2); shakeAt(x, y, z, 0.55);
    }
    _q.identity();
    flames.add(mat(x, y, z, rr, (2.2 * a + 0.3), rr), o.seed, 1, Math.max(5, rr * 5), 1, 1, 1, 1, 0.95 * a);
    flames.add(mat(x, y, z, rr * 0.92, 0.8 * a + 0.1, rr * 0.92), o.seed + 4, 1, Math.max(6, rr * 7), 1, 1, 1, 1, 0.6 * a);
    decals.add(mat(x, y + 0.035, z, rr * 1.08, 1, rr * 1.08), D_RING, u, a, o.seed, FIRE[0], FIRE[1], FIRE[2], 0);
    lightCand(x, y + 1, z, FIRE, 50 * a, 8);
    const n = txRate(o, 220 * a, dt); P.fire.style(-3, 1.6, 0.03, 0, 1, 1);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.fire.emit(x + Math.cos(t) * rr, y + rnd(0.1, 0.9), z + Math.sin(t) * rr, Math.cos(t) * 5, rnd(1.5, 4), Math.sin(t) * 5, rnd(0.3, 0.55), rnd(0.05, 0.11), 0.02, 1, 0.7, 0.35, 1); }
  }
  // Sky Toss / strong wind blows: a ring of air spreading out
  function txGust(o, u, fresh, dt) {
    const x = o.x, y = o.y, z = o.z, rr = 0.4 + o.r * Math.sqrt(u), a = 1 - u;
    if (fresh) { burst('wind', x, y, z, 30, 9, 0, 0.6, 0, 0.6, 1.2); flash(x, y, z, 0.4, o.r * 1.5, 0.25, WIND, 0.7, 1); }
    ringAt(x, y, z, rr, 0.45 * a + 0.08, WIND, 0.85 * a, tm * 9 + o.seed, 0, 0);
    ringAt(x, y + 0.5, z, rr * 0.75, 0.3 * a + 0.05, WIND, 0.6 * a, -tm * 12, 0, 0);
    const n = txRate(o, 120 * a, dt); P.wind.style(0, 2, 0.06, 0, 1, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); P.wind.emit(x + c * rr, y + rnd(-0.2, 0.5), z + s * rr, c * 8 - s * 4, rnd(0, 2), s * 8 + c * 4, rnd(0.15, 0.3), 0.04, 0.01, 0.85, 1, 0.95, 0.8); }
  }

  // Riptide: a lashing whip of water that sweeps the cone and then hauls back toward the caster
  function drawWhip(R, k, dt) {
    const life = R.life > 0 ? R.life : 0.5, u = clamp(R.age / life, 0, 1), dx = R.x - R.ox, dz = R.z - R.oz;
    const L = clamp(Math.max(Math.sqrt(dx * dx + dz * dz), R.r > 2 ? R.r : 0, 12 * Math.min(1, u * 2.2)), 0.6, 14);
    const reach = u < 0.5 ? L : L * (1 - (u - 0.5) / 0.5 * 0.8), sweep = (u - 0.4) * 0.75, ox = R.ox, oz = R.oz, gy = R.gy, oy = R.oy < gy + 0.6 ? gy + 1.2 : R.oy;   // spells gives the feet: lash from the hand
    let px = ox, py = oy, pz = oz;
    for (let i = 1; i <= 12; i++) {
      const s = i / 12, ang = R.yaw0 + sweep * s + Math.sin(s * 4 - u * 14) * 0.1 * s, rr = reach * s;
      const qx = ox + Math.sin(ang) * rr, qz = oz + Math.cos(ang) * rr, qy = oy + (gy + 0.6 - oy) * s + Math.sin(s * 3.14159) * 0.6 * (1 - u) + Math.sin(s * 9 - u * 20) * 0.12;
      const sx = qx - px, sy = qy - py, sz = qz - pz, sl = Math.sqrt(sx * sx + sy * sy + sz * sz), th = (0.3 - 0.17 * s) * k;
      setDirQ(sx, sy, sz);
      waterG.add(mat((px + qx) * 0.5, (py + qy) * 0.5, (pz + qz) * 0.5, th, th, Math.max(th, sl * 0.62)), R.seed + i, 1.2, 0, 0, 1, 1, 1, k);
      px = qx; py = qy; pz = qz;
    }
    glow.push(px, py, pz, 0, 0, 0, 1.2, 0, 0, WATER[0], WATER[1], WATER[2], 0.25 * k, 0.99);
    if (R.fade !== 0) return;
    if (R.isNew) burst('water', ox, oy, oz, 16, 4, Math.sin(R.yaw0), 0, Math.cos(R.yaw0), 1, 1);
    lightCand(px, py, pz, WATER, 10, 2);
    // spray along the whip flies back toward the caster: the pull is what this move does
    const n = rate(R, 0, 140, dt); P.water.style(9, 0.6, 0.04, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      const s = Math.random(), ang = R.yaw0 + sweep * s, rr = reach * s, bx = Math.sin(ang), bz = Math.cos(ang), sp2 = rnd(5, 10) * (0.4 + s);
      P.water.emit(ox + bx * rr + rnd(-0.2, 0.2), oy + (gy + 0.6 - oy) * s + rnd(-0.2, 0.3), oz + bz * rr + rnd(-0.2, 0.2), -bx * sp2, rnd(0.5, 2.5), -bz * sp2, rnd(0.25, 0.45), rnd(0.05, 0.1), 0.03, 0.55, 0.85, 1, 0.9);
    }
    if (Math.random() < dt * 10) smoke(px, py, pz, 1, 0.3, MIST, 0.35, 0.8, 0.6, 0.4);
  }

  // Rock Barrage: a boulder hanging beside the caster before it flies, grit streaming up into it
  function drawHover(R, rad, dt) {
    const bob = Math.sin(tm * 5 + R.seed) * 0.06, x = R.x, y = R.y + bob, z = R.z;
    _ax.set(R.axx, R.axy, R.axz); _q.setFromAxisAngle(_ax, tm * 0.8 + R.seed);
    rocks.add(mat(x, y, z, rad, rad * 0.9, rad), 0.2, R.seed, 0, 0, 1, 1, 1, 1);
    for (let i = 0; i < 2; i++) { const a = tm * 3 + i * 3.14 + R.seed, c = Math.cos(a), s = Math.sin(a); _q.setFromAxisAngle(AY, a); rocks.add(mat(x + c * rad * 1.4, y + Math.sin(a * 2) * 0.15, z + s * rad * 1.4, rad * 0.2, rad * 0.18, rad * 0.2), 0.3, R.seed + i, 0, 0, 1, 1, 1, 1); }
    glow.push(x, y, z, 0, 0, 0, rad * 3, 0, 0, EARTH[0], EARTH[1], EARTH[2], 0.15, 0.99);
    const g = groundBelow(x, y, z);
    if (Number.isFinite(g)) {
      _q.identity(); decals.add(mat(x, g + 0.035, z, rad * 1.6, 1, rad * 1.6), D_CRACK, 0, 0.6, R.seed, EARTH[0], EARTH[1], EARTH[2], 0);
      const n = rate(R, 0, 40, dt), lift = Math.max(0.5, y - g); P.earth.style(-2, 0.3, 0.02, 0, 0, 0);
      for (let i = 0; i < n; i++) { const c = rnd(0.25, 0.5), l = rnd(0.4, 0.7); P.earth.emit(x + rnd(-1, 1) * rad, g + 0.05, z + rnd(-1, 1) * rad, 0, lift / l * 0.75, 0, l, rnd(0.03, 0.07), 0.02, c * 1.1, c * 0.95, c * 0.75, 1); }
    }
    const m = rate(R, 1, 6, dt); if (m) smoke(x, y - rad, z, m, rad * 0.5, DUSTC, 0.3, rad, 0.8, -0.5);
  }

  // ---- one-shot events of the new moves
  function meleeHit(el, x, y, z, nx, ny, nz, strong, wt = 1) {      // wt: the weapon's weight (0.9 light .. 1.3 heavy), ROUND8 section 4
    const s = (strong ? 1.7 : 1) * wt, C = elc(el);
    if (el === 'fire') {
      flash(x, y, z, 0.3, 1.3 * s, 0.14, FIRE, 0.85, 0); flash(x, y, z, 0.15, 0.8 * s, 0.1, WHITE, 0.6, 3);
      burst('fire', x, y, z, Math.round(16 * s), 6 * s, nx, ny, nz, 1.3, 1.1 * s);
      P.fire.style(12, 1, 0.035, 0, 1, 1);
      for (let i = 0; i < 14 * s; i++) P.fire.emit(x, y, z, nx * 6 + rnd(-6, 6), ny * 6 + rnd(-1, 6), nz * 6 + rnd(-6, 6), rnd(0.2, 0.45), rnd(0.03, 0.05), 0.01, 1, 0.8, 0.45, 1);
      if (strong) { smoke(x, y, z, 3, 0.4, SOOT, 0.35, 0.7, 0.9, 0.8); flash(x, y, z, 0.4, 2.6, 0.3, FIRE, 0.6, 1); }
      lightCand(x, y, z, FIRE, 18 * s, 4);
    } else if (el === 'water') {
      flash(x, y, z, 0.3, 1.5 * s, 0.18, WATER, 0.7, 1);
      P.water.style(14, 0.5, 0.04, 0, 0, 0);
      for (let i = 0; i < 26 * s; i++) { const c = rnd(0.6, 1); P.water.emit(x, y, z, nx * 5 + rnd(-4, 4), ny * 4 + rnd(0, 5), nz * 5 + rnd(-4, 4), rnd(0.35, 0.6), rnd(0.05, 0.1) * s, 0.03, 0.5 * c + 0.2, 0.8 * c + 0.15, 1, 0.9); }
      smoke(x, y, z, Math.round(2 * s), 0.3, MIST, 0.4, 0.7, 0.6, 0.4);
    } else if (el === 'earth') {
      flash(x, y, z, 0.3, 1.2 * s, 0.16, DUSTC, 0.8, 0);
      for (let i = 0; i < 5 * s; i++) debris(false, x, y, z, nx * 4 + rnd(-3, 3), rnd(2, 6), nz * 4 + rnd(-3, 3), rnd(0.05, 0.11) * s, ground(x, y, z));
      burst('earth', x, y, z, Math.round(18 * s), 6, nx, ny, nz, 1, 1.1);
      smoke(x, y, z, Math.round(3 * s), 0.4, DUSTC, 0.5, 0.8 * s, 0.9, 0.4);
    } else if (el === 'storm') {     // the vajra as a mace: a crack of sparks and short arcs
      flash(x, y, z, 0.2, 1 * s, 0.1, BOLTW, 0.9, 0); flash(x, y, z, 0.3, 1.8 * s, 0.18, STORM, 0.8, 1);
      burst('storm', x, y, z, Math.round(18 * s), 7 * s, nx, ny, nz, 1.2, 1);
      for (let i = 0; i < (strong ? 4 : 2); i++) arcAdd(A_BOLT, x, y, z, x + nx * 0.6 + rnd(-0.6, 0.6), y + rnd(-0.6, 0.5), z + nz * 0.6 + rnd(-0.6, 0.6), 0.15, 0.04, STORM, STORM, 1);
      if (strong) decal(D_SCAR, x, ground(x, y, z), z, 0, 1, 0, 1.2, 3, STORM);
      lightCand(x, y, z, STORM, 16 * s, 4);
    } else if (el === 'shade') {     // the danda lands heavily: a dark burst with a crimson ring
      flash(x, y, z, 0.3, 1.6 * s, 0.2, CRIMSON, 0.8, 1); flash(x, y, z, 0.15, 0.8 * s, 0.1, BONE, 0.5, 3);
      burst('shade', x, y, z, Math.round(20 * s), 6 * s, nx, ny, nz, 1.1, 1.1 * s);
      if (strong) { decal(D_SHADOW, x, ground(x, y, z), z, 0, 1, 0, 1.3, 3, SHADE); wisps(x, y, z, 4, 0.4, DARKV, 0.55, 0.7, 0.8, 0.5); }
      lightCand(x, y, z, SHADEL, 12 * s, 3);
    } else {
      flash(x, y, z, 0.2, 2.2 * s, 0.2, C, 0.8, 1); flash(x, y, z, 0.2, 1.4 * s, 0.14, C, 0.6, 1);
      burst(el || 'wind', x, y, z, Math.round(20 * s), 8 * s, nx, ny, nz, 1.2, 1);
      if (strong) txAdd(X_GUSTRING, x, y - 0.4, z, 2, 1, 0.4);
    }
    shakeAt(x, y, z, strong ? 0.22 : 0.08);
  }
  function grabFx(el, x, y, z) {
    const C = elc(el);
    flash(x, y, z, 1.6, 0.4, 0.22, C, 0.9, 1); flash(x, y, z, 0.2, 1.2, 0.14, WHITE, 0.6, 3);
    burst(el || 'wind', x, y, z, 18, 4, 0, 0, 0, 0, 1);
    if (el === 'storm') for (let i = 0; i < 3; i++) arcAdd(A_BOLT, x, y, z, x + rnd(-0.7, 0.7), y + rnd(-0.8, 0.6), z + rnd(-0.7, 0.7), 0.3, 0.04, STORM, STORM, 1);
    else if (el === 'shade') { wisps(x, y - 0.4, z, 6, 0.4, DARKV, 0.6, 0.6, 0.8, 0.4); decal(D_ROOT, x, ground(x, y, z), z, 0, 1, 0, 0.9, 1.2, ROPE); }
    shakeAt(x, y, z, 0.1);
  }
  function throwFx(w, x, y, z, nx, nz) {
    if (w === 'fire') {
      flash(x, y, z, 0.5, 2.6, 0.22, FIRE, 0.9, 0);
      burst('fire', x, y, z, 80, 11, 0, 0.3, 0, 0.3, 1.6); smoke(x, y, z, 8, 1.2, SOOT, 0.5, 1.4, 1.4, 1);
      decal(D_SCORCH, x, ground(x, y, z), z, 0, 1, 0, 2.2, 5, FIRE); lightCand(x, y, z, FIRE, 45, 8); shakeAt(x, y, z, 0.3);
    } else if (w === 'water') {
      flash(x, y, z, 0.5, 3, 0.3, ICE, 0.8, 1); flash(x, y, z, 0.2, 1, 0.14, WHITE, 0.6, 3);
      for (let i = 0; i < 16; i++) debris(true, x, y, z, rnd(-5, 5) + nx * 3, rnd(1, 6), rnd(-5, 5) + nz * 3, rnd(0.08, 0.18), ground(x, y, z));
      burst('water', x, y, z, 40, 7, 0, 0, 0, 0, 1.2); smoke(x, y, z, 10, 1.2, FMIST, 0.55, 1.5, 1.4, 0.4); shakeAt(x, y, z, 0.2);
    } else if (w === 'earth') {
      smoke(x, y, z, 6, 0.8, DUSTC, 0.5, 1, 1, 0.5); burst('earth', x, y, z, 24, 6, 0, 0.5, 0, 0.6, 1.2);
    } else if (w === 'storm') {     // Thunder Grip: he flings the stunned foe off on a crack of lightning
      flash(x, y, z, 0.4, 2.4, 0.14, BOLTW, 1, 0); flash(x, y, z, 0.8, 3.5, 0.3, STORM, 0.8, 1);
      sparks(x, y, z, 40, 9, STORM, 0.4);
      for (let i = 0; i < 4; i++) arcAdd(A_BOLT, x, y, z, x + rnd(-1.6, 1.6), y + rnd(-1, 1), z + rnd(-1.6, 1.6), 0.25, 0.05, STORM, STORM, 1);
      lightCand(x, y, z, STORM, 35, 6); shakeAt(x, y, z, 0.25);
    } else if (w === 'shade') {     // Grip of Judgment: the judged soul is cast off, marked
      flash(x, y, z, 0.5, 2.6, 0.3, CRIMSON, 0.8, 1); glow.push(x, y + 0.8, z, 0, 0, 0, 0.6, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.9, 8.99);
      burst('shade', x, y, z, 40, 7, 0, 0.3, 0, 0.4, 1.4); wisps(x, y, z, 8, 0.8, DARKV, 0.6, 1, 1, 0.5); lightCand(x, y, z, SHADEL, 25, 5); shakeAt(x, y, z, 0.25);
    } else {
      txAdd(X_GUSTRING, x, y - 0.6, z, 3.5, 1, 0.45);
      P.wind.style(0, 1.5, 0.06, 0, 1, 0);
      for (let i = 0; i < 40; i++) P.wind.emit(x + rnd(-0.5, 0.5), y + rnd(-0.6, 0.6), z + rnd(-0.5, 0.5), rnd(-2, 2), rnd(8, 16), rnd(-2, 2), rnd(0.25, 0.45), 0.05, 0.01, 0.85, 1, 0.95, 0.85);
      leaves(x, y, z, 10, 1, 6, 4); shakeAt(x, y, z, 0.15);
    }
  }
  function slamFx(el, x, y, z, kind) {
    if (el === 'fire') { txAdd(X_FIRERING, x, y, z, 4.5, 1, 0.5); return; }
    if (el === 'storm' || kind === 'drop') { txAdd(X_DROP, x, y, z, 4, 1, 0.45); return; }
    decal(D_CRACK, x, y, z, 0, 1, 0, 3.5, 5, EARTH); decal(D_RING, x, y, z, 0, 1, 0, 4, 0.5, DUSTC);
    flash(x, y + 0.4, z, 0.8, 3, 0.3, DUSTC, 0.7, 0);
    for (let i = 0; i < 16; i++) debris(false, x + rnd(-0.8, 0.8), y + 0.3, z + rnd(-0.8, 0.8), rnd(-7, 7), rnd(4, 10), rnd(-7, 7), rnd(0.12, 0.3), y);
    P.smoke.style(-0.2, 1.6, 0, 2, 0, 0);
    for (let i = 0; i < 18; i++) { const t = i / 18 * TAU; P.smoke.emit(x + Math.cos(t) * 0.8, y + 0.3, z + Math.sin(t) * 0.8, Math.cos(t) * 6, rnd(0.3, 1), Math.sin(t) * 6, rnd(0.9, 1.4), 1, 2, DUSTC[0], DUSTC[1], DUSTC[2], 0.6); }
    burst('earth', x, y + 0.2, z, 50, 9, 0, 1, 0, 1.2, 1.4);
    shakeAt(x, y, z, 0.6);
  }
  function healFx(x, y, z, el) {   // at the chest (spells.js)
    if (el === 'shade') {     // Soul Drain, Death's Shroud, Grip of Judgment restore Yama: pale wisps drawn into him
      flash(x, y, z, 0.3, 1.3, 0.35, WISP, 0.4, 1); P.wind.style(0, 0, 0.03, 0, 1, 0);
      for (let i = 0; i < 10; i++) { const t = Math.random() * TAU, ox = Math.cos(t) * 0.8, oz = Math.sin(t) * 0.8, oy = rnd(-0.6, 0.5); P.wind.emit(x + ox, y + oy, z + oz, -ox / 0.4, -oy / 0.4, -oz / 0.4, 0.4, rnd(0.04, 0.07), 0.02, WISP[0], WISP[1], WISP[2], 0.85); }
      return;
    }
    flash(x, y, z, 0.3, 1.5, 0.45, TEAL, 0.5, 1); y -= 1.1;
    P.water.style(-2.5, 1.2, 0, 0, 1, 0);
    for (let i = 0; i < 12; i++) { const t = Math.random() * TAU; P.water.emit(x + Math.cos(t) * 0.45, y + rnd(0.1, 1.4), z + Math.sin(t) * 0.45, 0, rnd(0.6, 1.4), 0, rnd(0.6, 0.9), rnd(0.05, 0.08), 0.02, TEAL[0], TEAL[1], TEAL[2], 0.9); }
  }

  // ---- fighters: hand-to-hand trails, flight, and the statuses of the new moves
  function limbPos(f, w, out) {
    if (w === 4) return propTip(f, out);      // the danda's (or vajra's) tip
    const b = f.b, yaw = num(f.yaw, 0), sd = (w & 1) ? -1 : 1, lx = Math.cos(yaw) * sd, lz = -Math.sin(yaw) * sd;
    if (w < 2 && typeof f.handPos === 'function') { f.handPos(w, out); if (Number.isFinite(out.x + out.y + out.z)) return out; }
    if (w >= 2 && typeof f.footPos === 'function') { f.footPos(w - 2, out); if (Number.isFinite(out.x + out.y + out.z)) return out; }
    if (w < 2) out.set(b.x + Math.sin(yaw) * 0.4 + lx * 0.2, b.y + 1.25, b.z + Math.cos(yaw) * 0.4 + lz * 0.2);
    else out.set(b.x + lx * 0.13, b.y + 0.08, b.z + lz * 0.13);
    return out;
  }
  // the weight of the weapon the attacker (a fighter id) wields: 0.9 / 1 / 1.3, 1 without a weapon (docs/ROUND8-WEAPONS.md section 4)
  function weightOf(id) {
    const F = ctx.fighters; if (!F || typeof id !== 'string') return 1;
    for (let i = 0; i < F.length; i++) if (F[i] && F[i].id === id) { const w = WEAPONS[F[i].weapon]; return w ? (w.w8 === 3 ? 1.3 : w.w8 === 1 ? 0.9 : 1) : 1; }
    return 1;
  }
  const weaponOfFighter = (id) => { const F = ctx.fighters; if (!F || typeof id !== 'string') return null; for (let i = 0; i < F.length; i++) if (F[i] && F[i].id === id) return WEAPONS[F[i].weapon] || null; return null; };
  // the weapon's own flourish on a finishing blow (the 4th chain blow, the Signature, the Axe Kick): each type leaves its mark where the foe is hit.
  // The numbers (stun, down, root, the full circle) are weapons.js's; this is only what the eye sees.
  function weaponEnder(w, el, x, y, z, nx, nz) {
    const C = elc(el), gy = ground(x, y, z);
    switch (w.type) {
      case 'discus': decal(D_RING, x, gy, z, 0, 1, 0, 3.2, 0.7, C); txAdd(X_GUSTRING, x, y - 0.5, z, 2.6, 1, 0.5); sparks(x, y, z, 22, 9, C, 0.4); break;      // the finisher cuts all round
      case 'mace': case 'axe': {                                                     // a heavy blow lands on the ground: cracks, dust and rubble
        decal(D_CRACK, x, gy, z, 0, 1, 0, 1.8, 3, C); smoke(x, gy + 0.2, z, 4, 0.5, DUSTC, 0.5, 0.9, 0.9, 0.5); flash(x, y, z, 0.3, 2.2, 0.2, WHITE, 0.6, 1);
        for (let i = 0; i < 6; i++) debris(false, x, y, z, nx * 3 + rnd(-3, 3), rnd(2, 6), nz * 3 + rnd(-3, 3), rnd(0.05, 0.12), gy);
        shakeAt(x, y, z, 0.18); break;
      }
      case 'trident': case 'spear':                                                  // the point drives through: a lance of light behind the foe
        arcAdd(A_STRIKE, x - nx * 0.4, y, z - nz * 0.4, x + nx * 1.6, y, z + nz * 1.6, 0.22, 0.06, C, WHITE, 1); flash(x, y, z, 0.2, 1.6, 0.14, WHITE, 0.8, 3); sparks(x, y, z, 12, 7, C, 0.3); break;
      case 'noose': decal(D_ROOT, x, gy, z, 0, 1, 0, 1.4, 1.2, ROPE); wisps(x, y - 0.3, z, 4, 0.4, MIST, 0.5, 0.6, 0.7, 0.4); break;      // the rope snares him
      case 'sword': case 'sabre': {                                                  // a cross cut
        const px = -nz, pz = nx; arcAdd(A_STRIKE, x + px * 0.8 + nx * 0.2, y + 0.7, z + pz * 0.8 + nz * 0.2, x - px * 0.8 - nx * 0.2, y - 0.7, z - pz * 0.8 - nz * 0.2, 0.18, 0.05, C, WHITE, 1);
        arcAdd(A_STRIKE, x - px * 0.8 + nx * 0.2, y + 0.7, z - pz * 0.8 + nz * 0.2, x + px * 0.8 - nx * 0.2, y - 0.7, z + pz * 0.8 - nz * 0.2, 0.18, 0.05, C, WHITE, 1); break;
      }
      case 'bow': sparks(x, y, z, 14, 8, C, 0.35); flash(x, y, z, 0.2, 1.4, 0.12, WHITE, 0.7, 3); break;      // the bow-bash cracks
      default: break;
    }
  }
  const weaponHeld = (f) => !!(f.weapon && f.model && typeof f.model.weaponMesh === 'function' && f.model.weaponMesh());
  // which hand (0, 1) or foot (2, 3) strikes in a melee act, -1 when the act is not a blow
  function meleeLimb(a) {
    if (a === 'jabL' || a === 'ppalm') return 0;
    if (a === 'jabR' || a === 'upper' || a === 'lunge') return 1;
    if (a === 'mkick' || a === 'airkick' || a === 'kfront' || a === 'ksweep' || a === 'kaxe' || a === 'kside') return 3;
    if (a === 'staffL' || a === 'staffR' || a === 'staffSpin' || a.startsWith('w_')) return 4;      // the weapon's swings (fighter.js w_*): the trail follows its tip      // Yama's staff blows: the trail follows the tip
    return -1;
  }
  function drawMelee(f, S, C, dt) {
    const a = typeof f.act === 'string' ? f.act : '', el = f.el, L0 = meleeLimb(a), at = num(f.at, 0), two = a === 'ppalm' || comboTwo(a, el);
    let L = L0 >= 0 ? L0 : comboLimb(a, el);
    if (L >= 0 && L < 2 && weaponHeld(f)) L = 4;      // a hand blow with a weapon in it: the trail follows the weapon's tip
    if (L !== S.mLimb || at < S.mAt) { S.mt.tn = 0; S.mt2.tn = 0; }
    S.mLimb = L; S.mAt = at;
    const on = L >= 0 && (a === 'w_flurry' || at < (L0 >= 0 ? (L === 4 ? 0.5 : 0.42) : comboWin(a))), kick = L >= 2, staff = L === 4;
    const add = el === 'earth' ? 0 : el === 'water' ? 0.35 : el === 'shade' ? 0.45 : 1, ta = el === 'earth' ? 0.5 : el === 'water' ? 0.6 : 0.75, TC = el === 'water' ? WTRAIL : el === 'earth' ? DTRAIL : el === 'shade' ? SHADEL : C;
    if (on) {
      limbPos(f, L, _a); trailAdd(S.mt, _a.x, _a.y, _a.z, 0.04);
      if (two) { limbPos(f, L === 1 ? 0 : 1, _b); trailAdd(S.mt2, _b.x, _b.y, _b.z, 0.04); }
      const n = frate(S, 4, 70, dt), ps = el === 'fire' ? P.fire : el === 'water' ? P.water : el === 'earth' ? P.earth : P.wind;
      if (el === 'fire') ps.style(-3, 2, 0.03, 0, 1, 1); else if (el === 'water') ps.style(12, 0.6, 0.03, 0, 0, 0); else if (el === 'earth') ps.style(16, 0.5, 0.01, 0, 0, 0); else ps.style(0, 3, 0.05, 0, 1, 0);
      for (let i = 0; i < n; i++) ps.emit(_a.x + rnd(-0.08, 0.08), _a.y + rnd(-0.08, 0.08), _a.z + rnd(-0.08, 0.08), rnd(-0.8, 0.8), rnd(-0.3, 1), rnd(-0.8, 0.8), rnd(0.15, 0.3), rnd(0.03, 0.06), 0.01,
        el === 'earth' ? 0.5 : TC[0] * 0.8 + 0.2, el === 'earth' ? 0.42 : TC[1] * 0.8 + 0.2, el === 'earth' ? 0.3 : TC[2] * 0.8 + 0.2, 0.9);
      if (el === 'fire') lightCand(_a.x, _a.y, _a.z, FIRE, 6, 1);
      else if (el === 'storm') { if (brnd(0, 1, S.seed + 4) < 0.5) zap(_a.x, _a.y, _a.z, _a.x + brnd(-0.5, 0.5, S.seed + 1), _a.y + brnd(-0.5, 0.3, S.seed + 2), _a.z + brnd(-0.5, 0.5, S.seed + 3), S.seed + bph, 0.03, STORM, 0.8, 0, 9); lightCand(_a.x, _a.y, _a.z, STORM, 5, 1); }
      else if (el === 'shade') { if (Math.random() < 0.4) wisps(_a.x, _a.y, _a.z, 1, 0.1, DARKV, 0.45, 0.3, 0.4, 0); lightCand(_a.x, _a.y, _a.z, SHADEL, 4, 1); }
    }
    const wt = L === 4 && f.weapon && WEAPONS[f.weapon] ? WEAPONS[f.weapon].trail : null, tlife = wt ? 0.1 + wt.len * 0.09 : staff ? 0.26 : 0.2, twid = wt ? 0.1 + wt.w * 2.2 : staff ? 0.55 : kick ? 0.42 : 0.3;      // a weapon's own trail: its width and length (weapons.js)
    if (S.mt.tn > 0 && tm - S.mt.tr[S.mt.th * 4 + 3] < tlife) {
      rib.strip(S.mt.tr, S.mt.tn, S.mt.th, on, _a.x, _a.y, _a.z, tm, tlife, twid, TC[0], TC[1], TC[2], ta, add, camx, camy, camz);
      if (staff) rib.strip(S.mt.tr, S.mt.tn, S.mt.th, on, _a.x, _a.y, _a.z, tm, 0.18, 0.16, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.7, 1, camx, camy, camz);
    }
    if (S.mt2.tn > 0 && tm - S.mt2.tr[S.mt2.th * 4 + 3] < 0.2) rib.strip(S.mt2.tr, S.mt2.tn, S.mt2.th, on, _b.x, _b.y, _b.z, tm, 0.2, 0.3, TC[0], TC[1], TC[2], ta, add, camx, camy, camz);
  }
  function holderOf(f, x, z) {
    const fs = ctx.fighters; let best = null, bd = 9;
    if (!fs || typeof fs.length !== 'number') return null;
    for (let i = 0; i < fs.length; i++) {
      const o = fs[i]; if (!o || o === f || !o.status || !o.b || !(num(o.status.hold, 0) > 0)) continue;
      const dx = num(o.b.x, 1e9) - x, dz = num(o.b.z, 1e9) - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  function drawMoves(f, S, st, C, x, y, z, cx, cy, cz, yaw, dt) {
    const el = f.el, act = f.act;
    const diving = el === 'fire' && (act === 'dive' || act === 'leap');
    if (num(st.fly, 0) > 0) drawFly(f, S, C, x, y, z, cx, cy, cz, dt);
    else if (!diving) { S.ft.tn = 0; S.ft2.tn = 0; }
    // Phoenix Dive: Agni comes down as a comet
    if (diving) {
      const d = act === 'dive';
      setDirQ(0, 1, 0);
      fireG.add(mat(cx, cy - 0.2, cz, d ? 0.75 : 0.45, d ? 0.75 : 0.45, d ? 0.75 : 0.45), S.seed, d ? 3 : 1.5, 0.55, 1, 1, 1, 1, 0.85);
      trailAdd(S.ft, cx, cy, cz, 0.2);
      rib.strip(S.ft.tr, S.ft.tn, S.ft.th, true, cx, cy, cz, tm, 0.45, d ? 1.3 : 0.7, FIRE[0], FIRE[1], FIRE[2], 0.7, 1, camx, camy, camz);
      const n = frate(S, 5, d ? 120 : 40, dt); P.fire.style(-2, 1.5, 0.03, 0, 1, 1);
      for (let i = 0; i < n; i++) P.fire.emit(cx + rnd(-0.4, 0.4), cy + rnd(-0.6, 0.6), cz + rnd(-0.4, 0.4), rnd(-1, 1), rnd(1, 4), rnd(-1, 1), rnd(0.3, 0.5), rnd(0.05, 0.1), 0.02, 1, 0.7, 0.35, 1);
      lightCand(cx, cy, cz, FIRE, 30, 5);
    }
    // Stone Skin: plates of rock over the body, an ochre sheen
    const armor = num(st.armor, 0);
    if (armor > 0) {
      const sy = Math.sin(yaw), cyw = Math.cos(yaw), wob = Math.sin(tm * 2 + S.seed) * 0.015;
      if (S.prevArmor <= 0) { burst('earth', cx, cy, cz, 30, 4, 0, 0, 0, 0, 1.2); smoke(x, y + 0.2, z, 6, 0.8, DUSTC, 0.5, 0.9, 0.9, 0.5); flash(cx, cy, cz, 2, 0.6, 0.3, EARTH, 0.8, 1); }
      for (let i = 0; i < PLATES.length; i += 6) {
        const lat = PLATES[i] * 1.15, h = PLATES[i + 1], fw = PLATES[i + 2] * 1.15, px = x + cyw * lat + sy * fw, pz = z - sy * lat + cyw * fw;
        _q.setFromAxisAngle(AY, yaw + lat * 2.5 + (fw < 0 ? Math.PI : 0)); _q2.setFromAxisAngle(AX, (i % 12 ? 0.25 : -0.2)); _q.multiply(_q2);
        rocks.add(mat(px, y + h + wob, pz, PLATES[i + 3] * 1.3, PLATES[i + 4] * 1.3, PLATES[i + 5] * 1.3), 0.25, S.seed + i, 0.18, 0, 1, 1, 1, 1);
      }
      glow.push(cx, cy - 0.2, cz, 0, 0, 0, 1.7, 0, 0, EARTH[0], EARTH[1] * 0.8, EARTH[2] * 0.5, 0.1 + 0.04 * Math.sin(tm * 3 + S.seed), 0.99);
      if (Math.random() < dt * 5) { P.earth.style(14, 0.4, 0, 0, 0, 0); P.earth.emit(x + rnd(-0.3, 0.3), y + rnd(0.4, 1.5), z + rnd(-0.3, 0.3), 0, 0, 0, 0.5, rnd(0.03, 0.05), 0.02, 0.5, 0.42, 0.3, 1); }
    } else if (S.prevArmor > 0) {
      for (let i = 0; i < 10; i++) debris(false, x + rnd(-0.3, 0.3), y + rnd(0.4, 1.6), z + rnd(-0.3, 0.3), rnd(-2.5, 2.5), rnd(0.5, 3), rnd(-2.5, 2.5), rnd(0.07, 0.14), y);
      smoke(x, y + 0.8, z, 5, 0.5, DUSTC, 0.45, 0.8, 1, 0.3);
    }
    S.prevArmor = armor;
    // Blaze Aura: flames licking the body, burning fists, embers spiralling up
    if (num(st.blaze, 0) > 0) {
      _q.identity();
      flames.add(mat(x, y, z, 0.6, 2.3, 0.6), S.seed, 1, 12, 1, 1, 1, 1, 0.6);
      flames.add(mat(x, y + 0.05, z, 0.45, 1.8, 0.45), S.seed + 5, 1, 16, 1, 1, 1, 1, 0.45);
      setDirQ(0, 1, 0);
      for (let w = 0; w < 2; w++) {
        limbPos(f, w, _a);
        fireG.add(mat(_a.x, _a.y, _a.z, 0.15, 0.15, 0.15), S.seed + w, 1.8, 0.5, 1.15, 1, 1, 1, 0.95);
        if (Math.random() < dt * 30) { P.fire.style(-3, 2, 0.03, 0, 1, 1); P.fire.emit(_a.x, _a.y, _a.z, rnd(-0.5, 0.5), rnd(1, 2.5), rnd(-0.5, 0.5), rnd(0.2, 0.35), rnd(0.04, 0.07), 0.02, 1, 0.75, 0.4, 1); }
      }
      _q.setFromAxisAngle(AY, S.seed); decals.add(mat(x, y + 0.04, z, 0.9, 1, 0.9), D_BURN, 0, 0.7, S.seed, FIRE[0], FIRE[1], FIRE[2], 0);
      const n = frate(S, 6, 45, dt); P.fire.style(-3.5, 0.8, 0.03, 0, 1, 1);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); P.fire.emit(x + c * 0.5, y + rnd(0.1, 1.6), z + s * 0.5, -s * 2.5, rnd(1.5, 3), c * 2.5, rnd(0.35, 0.6), rnd(0.04, 0.08), 0.02, 1, 0.72, 0.35, 1); }
      lightCand(cx, cy, cz, FIRE, 16, 3);
    }
    // Zephyr Veil (and the Whirlwind Kick): thin fast ribbons of air around the body
    if (num(st.veil, 0) > 0) {
      for (let j = 0; j < 3; j++) { const ta = tm * (1.3 + j * 0.4) + j * 2.1 + S.seed; ringAt(cx, cy - 0.15 + (j - 1) * 0.35, cz, 0.72 + j * 0.06, 0.09, WIND, 0.5, tm * (13 + j * 4) * (j === 1 ? -1 : 1), Math.cos(ta) * 0.55, Math.sin(ta) * 0.55); }
      const n = frate(S, 7, 30, dt); P.wind.style(0, 2, 0.05, 0, 1, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); P.wind.emit(cx + c * 0.75, cy + rnd(-0.8, 0.6), cz + s * 0.75, -s * 9, rnd(-0.5, 0.5), c * 9, rnd(0.12, 0.22), 0.025, 0.01, 0.85, 1, 0.95, 0.7); }
    }
    // held: a ring of the holder's element around the victim, and a brief tether when the grab lands
    const held = num(st.held, 0);
    if (held > 0) {
      const H = holderOf(f, x, z), HC = H ? elc(H.el) : WHITE;
      if (S.prevHeld <= 0) S.heldT = tm;
      ringAt(cx, cy - 0.25, cz, 0.62, 0.3, HC, 0.85, tm * 6, 0.1 * Math.sin(tm * 4), 0.1 * Math.cos(tm * 4));
      ringAt(cx, cy + 0.25, cz, 0.55, 0.2, HC, 0.55, -tm * 8, 0, 0);
      const ft = tm - S.heldT;
      if (H && ft < 0.4) {
        limbPos(H, 0, _a); limbPos(H, 1, _b);
        const hx = (_a.x + _b.x) * 0.5, hy = (_a.y + _b.y) * 0.5, hz = (_a.z + _b.z) * 0.5, ta = 1 - ft / 0.4;
        glow.push((hx + cx) * 0.5, (hy + cy) * 0.5, (hz + cz) * 0.5, cx - hx, cy - hy, cz - hz, 0.22, 1, 0, HC[0], HC[1], HC[2], 0.7 * ta, 0.99);
        glow.push((hx + cx) * 0.5, (hy + cy) * 0.5, (hz + cz) * 0.5, cx - hx, cy - hy, cz - hz, 0.08, 1, 0, 1, 1, 1, 0.6 * ta, 0.99);
      }
      if (Math.random() < dt * 25) burst(H ? H.el : 'wind', cx + rnd(-0.5, 0.5), cy + rnd(-0.4, 0.4), cz + rnd(-0.5, 0.5), 1, 1.5, 0, 1, 0, 0.5, 0.8);
    }
    S.prevHeld = held;
  }
  // flight, per element; hovering is calmer than moving
  function drawFly(f, S, C, x, y, z, cx, cy, cz, dt) {
    const b = f.b, vx = num(b.vx, 0), vy = num(b.vy, 0), vz = num(b.vz, 0), spd = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const moving = f.act === 'fly' || (f.act !== 'hover' && spd > 1.5), m = moving ? 1 : 0.45, el = f.el;
    if (el === 'fire') {
      // Jet Flight: thrust from both hands and both feet, a heat trail behind
      for (let w = 0; w < 4; w++) {
        limbPos(f, w, _a);
        // hand jets stay small and dim: they sit right in front of the camera and over the body
        const jx = -vx * 0.05, jz = -vz * 0.05, foot = w >= 2, sz = (foot ? 0.18 : 0.09) * (0.75 + 0.35 * m);
        setDirQ(jx, -1, jz);
        fireG.add(mat(_a.x, _a.y, _a.z, sz, sz, sz), S.seed + w, (foot ? 4.5 : 3.5) * (0.55 + 0.6 * m), 0.75, foot ? 0.72 : 0.6, 1, 1, 1, foot ? 0.6 : 0.4);
        const n = frate(S, 8 + w, (foot ? 55 : 30) * (0.5 + m), dt); P.fire.style(-1, 1, 0.022, 0, 1, 1);
        for (let i = 0; i < n; i++) { const s = rnd(5, 9) * (0.6 + 0.5 * m); P.fire.emit(_a.x, _a.y, _a.z, jx * s + vx * 0.4 + rnd(-0.6, 0.6), -s + vy * 0.4, jz * s + vz * 0.4 + rnd(-0.6, 0.6), rnd(0.15, 0.3), rnd(0.05, 0.1), 0.02, 1, rnd(0.6, 0.85), rnd(0.25, 0.45), 1); }
      }
      trailAdd(S.ft, x, y + 0.35, z, 0.25);
      rib.strip(S.ft.tr, S.ft.tn, S.ft.th, true, x, y + 0.35, z, tm, 0.5, 0.55 + 0.4 * m, FIRE[0], FIRE[1], FIRE[2], 0.35 * m + 0.1, 1, camx, camy, camz);
      if (moving && Math.random() < dt * 8) smoke(x, y, z, 1, 0.3, SOOT, 0.3, 0.6, 1, 0.3);
      lightCand(x, y - 0.3, z, FIRE, 6 + 6 * m, 3);
    } else if (el === 'water') {
      // Waterspout: a column of water from the feet to the ground, a splash ring where it lands
      const g = groundBelow(x, y, z), hgt = y - g;
      _q.identity();
      if (Number.isFinite(g) && hgt > 0.08) {
        const cr = 0.3 + 0.08 * m;
        if (hgt < 14) columnsW.add(mat(x, g, z, cr, hgt + 0.1, cr), S.seed, 1, 0, 1, 1, 1, 1, 0.85);
        _q.setFromAxisAngle(AY, S.seed); decals.add(mat(x, g + 0.035, z, 1.3, 1, 1.3), D_SPLASH, (tm * 1.4 + S.seed) % 1, 0.85, S.seed, WATER[0], WATER[1], WATER[2], 0);
        const n = frate(S, 8, 50 * (0.5 + m), dt); P.water.style(14, 0.4, 0.03, 0, 0, 0);
        for (let i = 0; i < n; i++) { const t = Math.random() * TAU, s = rnd(2, 4); P.water.emit(x + Math.cos(t) * cr, g + 0.1, z + Math.sin(t) * cr, Math.cos(t) * s, rnd(1.5, 4), Math.sin(t) * s, rnd(0.3, 0.5), rnd(0.05, 0.1), 0.03, 0.7, 0.9, 1, 0.9); }
        if (Math.random() < dt * 6) smoke(x, g + 0.2, z, 1, 0.6, MIST, 0.3, 0.9, 0.8, 0.5);
      }
      _q.setFromAxisAngle(AY, tm * 3);
      waterG.add(mat(x, y + 0.02, z, 0.5, 0.14, 0.5), S.seed + 2, 1.5, 0, 0, 1, 1, 1, 1);
      const d = frate(S, 9, 20, dt); P.water.style(10, 0.5, 0.03, 0, 0, 0);
      for (let i = 0; i < d; i++) { const t = Math.random() * TAU; P.water.emit(x + Math.cos(t) * 0.45, y + 0.05, z + Math.sin(t) * 0.45, Math.cos(t) * 1.5, rnd(0.5, 1.5), Math.sin(t) * 1.5, rnd(0.3, 0.5), rnd(0.04, 0.07), 0.02, 0.6, 0.85, 1, 0.9); }
      lightCand(x, y, z, WATER, 6, 1);
    } else if (el === 'earth') {
      // Stone Disc: a floating slab under her feet, shedding dust and grit
      _q.setFromAxisAngle(AY, tm * 0.5 + S.seed); _q2.setFromAxisAngle(AX, Math.sin(tm * 1.7 + S.seed) * 0.05 * (1 + m)); _q.multiply(_q2);
      rocks.add(mat(x, y - 0.13, z, 0.8, 0.22, 0.8), 0.15, S.seed, 0, 0, 1, 1, 1, 1);
      rocks.add(mat(x, y - 0.3, z, 0.5, 0.2, 0.5), 0.2, S.seed + 1, 0, 0, 1, 1, 1, 1);
      glow.push(x, y - 0.35, z, 0, 0, 0, 1.6, 0, 0, EARTH[0], EARTH[1], EARTH[2], 0.12, 0.99);
      const n = frate(S, 8, 18 + 30 * m, dt); P.earth.style(10, 0.3, 0.02, 0, 0, 0);
      for (let i = 0; i < n; i++) { const c = rnd(0.3, 0.55), t = Math.random() * TAU, rr = rnd(0.2, 0.7); P.earth.emit(x + Math.cos(t) * rr, y - 0.3, z + Math.sin(t) * rr, -vx * 0.2, rnd(-1, 0), -vz * 0.2, rnd(0.5, 0.9), rnd(0.03, 0.06), 0.02, c * 1.1, c * 0.95, c * 0.75, 1); }
      const s = frate(S, 9, 3 + 4 * m, dt); if (s) smoke(x, y - 0.4, z, s, 0.5, DUSTC, 0.35, 0.7, 1.1, -0.4);
      if (Math.random() < dt * (1 + 2 * m)) { const g = groundBelow(x, y, z); if (Number.isFinite(g)) debris(false, x + rnd(-0.5, 0.5), y - 0.35, z + rnd(-0.5, 0.5), rnd(-0.5, 0.5), 0, rnd(-0.5, 0.5), rnd(0.06, 0.12), g); }
    } else if (el === 'storm') {
      // Cloud Ride: a small storm cloud under him, flickering, drizzling, throwing sparks
      const fl = Math.random() < dt * 3 ? 1 : 0;
      for (let i = 0; i < 4; i++) {
        const a = S.seed + i * 1.57 + tm * 0.4, rr = i === 0 ? 0 : 0.42, s2 = i === 0 ? 0.62 : 0.45;
        _q.setFromAxisAngle(AY, a);
        clouds.add(mat(x + Math.cos(a) * rr - vx * 0.03 * i, y - 0.28 - (i === 0 ? 0.05 : 0), z + Math.sin(a) * rr - vz * 0.03 * i, s2 * (1 + 0.2 * m), s2 * 0.5, s2 * (1 + 0.2 * m)), S.seed + i, 0, fl * 0.8 + 0.08, 4, STORM[0], STORM[1], STORM[2], 1);
      }
      if (fl) zap(x, y - 0.35, z, x + brnd(-0.8, 0.8, S.seed + 1), y - brnd(1, 2, S.seed + 2), z + brnd(-0.8, 0.8, S.seed + 3), S.seed + bph, 0.03, STORM, 0.9, 0, 9);
      trailAdd(S.ft, x, y - 0.3, z, 0.2);
      rib.strip(S.ft.tr, S.ft.tn, S.ft.th, true, x, y - 0.3, z, tm, 0.45, 0.7 * m + 0.2, CLOUDG[0], CLOUDG[1], CLOUDG[2], 0.45 * m, 0, camx, camy, camz);
      const n = frate(S, 8, 14 * (0.5 + m), dt); P.water.style(6, 0, 0.04, 0, 0.6, 0);
      for (let i = 0; i < n; i++) P.water.emit(x + rnd(-0.5, 0.5), y - 0.45, z + rnd(-0.5, 0.5), vx * 0.3, -6, vz * 0.3, 0.3, 0.025, 0.02, 0.62, 0.7, 0.85, 0.5);
      if (frate(S, 9, 4, dt)) sparks(x + rnd(-0.4, 0.4), y - 0.3, z + rnd(-0.4, 0.4), 2, 2, STORM, 0.3);
      lightCand(x, y - 0.3, z, STORM, 4 + 20 * fl, 2);
    } else if (el === 'shade') {
      // Shade Drift: he moves as a shadow, trailing dark smoke and crimson motes
      trailAdd(S.ft, x, y + 0.6, z, 0.2);
      rib.strip(S.ft.tr, S.ft.tn, S.ft.th, true, x, y + 0.6, z, tm, 0.55, 0.9 * m + 0.3, DARKV[0], DARKV[1], DARKV[2], 0.55 * m + 0.15, 0, camx, camy, camz);
      const n = frate(S, 8, 28 * (0.4 + m), dt); if (n) wisps(x, y + 0.3, z, n, 0.4, DARKV, 0.75, 0.75, 0.9, -0.3);
      const c = frate(S, 9, 10, dt); if (c) motes(x, y + 0.1, z, c, 0.4, CRIMSON, -0.6, 0.6);
      glow.push(x, y - 0.1, z, 0, 0, 0, 1.2, 0, 0, SHADEL[0], SHADEL[1], SHADEL[2], 0.08, 0.99);
      lightCand(x, y, z, SHADEL, 4, 1);
    } else {
      // Soar: two swirling ribbons of wind, a spinning ring under the feet, drifting feathers and leaves
      const a = tm * (6 + 3 * m) + S.seed;
      trailAdd(S.ft, cx + Math.cos(a) * 0.65, cy - 0.3 + Math.sin(tm * 3) * 0.45, cz + Math.sin(a) * 0.65, 0.05);
      trailAdd(S.ft2, cx - Math.cos(a) * 0.65, cy - 0.3 - Math.sin(tm * 3) * 0.45, cz - Math.sin(a) * 0.65, 0.05);
      rib.strip(S.ft.tr, S.ft.tn, S.ft.th, false, 0, 0, 0, tm, 0.45, 0.2, WIND[0], WIND[1], WIND[2], 0.75, 1, camx, camy, camz);
      rib.strip(S.ft2.tr, S.ft2.tn, S.ft2.th, false, 0, 0, 0, tm, 0.45, 0.2, WIND[0], WIND[1], WIND[2], 0.75, 1, camx, camy, camz);
      ringAt(x, y + 0.1, z, 0.65, 0.22, WIND, 0.6, tm * 11, 0, 0);
      const n = frate(S, 8, 25 + 25 * m, dt); P.wind.style(0, 2, 0.06, 0, 1, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); P.wind.emit(x + c * 0.6, y + rnd(-0.2, 0.6), z + s * 0.6, -s * 6 - vx * 0.3, rnd(-1.5, -0.3), c * 6 - vz * 0.3, rnd(0.2, 0.35), 0.035, 0.01, 0.85, 1, 0.95, 0.75); }
      const fe = frate(S, 9, 2 + 3 * m, dt); P.earth.style(0.6, 2.2, 0, 0, 0, 0);
      for (let i = 0; i < fe; i++) P.earth.emit(x + rnd(-0.5, 0.5), y + rnd(0, 1.6), z + rnd(-0.5, 0.5), rnd(-0.8, 0.8) - vx * 0.15, rnd(-0.3, 0.3), rnd(-0.8, 0.8) - vz * 0.15, rnd(1.2, 2), rnd(0.06, 0.09), 0.05, FEATH[0], FEATH[1], FEATH[2], 1);
      if (moving && Math.random() < dt * 3) leaves(x, y + 0.5, z, 1, 0.6, -0.5, 3);
    }
  }

  // ------------------------------------------------------------ Indra (storm) and Yama (shade), docs/ROUND3.md section 3
  // Lightning is drawn as jagged polylines (lightning.js, seeded and re-rolled 20 times a second so it crackles) in one
  // additive strip buffer (bolts): a thin violet-white core inside a wider gold halo, forks off the long ones, a light
  // and a floor pool at the brightest point. Yama's effects are dark: premultiplied violet-black that covers, with
  // crimson rims and bone-white accents, lit by cold violet lights.
  function fById(id) {
    const fs = ctx.fighters; if (!id || !fs || typeof fs.length !== 'number') return null;
    for (let i = 0; i < fs.length; i++) { const o = fs[i]; if (o && o.id === id && o.b && Number.isFinite(o.b.x)) return o; }
    return null;
  }
  // the tip of the prop in the right hand (fighter.js propPos: the vajra, the danda), else the right hand
  function propTip(f, out) {
    const m = f.model;
    if (typeof f.propPos === 'function') { f.propPos(out); if (Number.isFinite(out.x + out.y + out.z)) return out; }
    if (m && typeof m.propPos === 'function') { m.propPos(out); if (Number.isFinite(out.x + out.y + out.z)) return out; }
    return limbPos(f, 1, out);
  }
  function sparks(x, y, z, n, speed, C, life) {
    P.wind.style(7, 2.2, 0.028, 5, 1, 0);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, t = Math.random() * TAU, s = Math.sqrt(1 - u * u), v = speed * rnd(0.3, 1);
      P.wind.emit(x, y, z, s * Math.cos(t) * v, u * v + 1, s * Math.sin(t) * v, life * rnd(0.5, 1), rnd(0.025, 0.05), 0.01, C[0] * 0.6 + 0.4, C[1] * 0.6 + 0.4, C[2] * 0.6 + 0.35, 1);
    }
  }
  function wisps(x, y, z, n, rad, C, a, size, life, vy) {   // dark shade smoke (premultiplied, covers)
    a *= camK(x, y, z);
    P.smoke.style(-0.35, 1.2, 0, 2, 0, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; P.smoke.emit(x + Math.cos(t) * rr, y + rnd(-0.1, 0.3), z + Math.sin(t) * rr, Math.cos(t) * rnd(0.1, 0.5), vy * rnd(0.5, 1.2), Math.sin(t) * rnd(0.1, 0.5), life * rnd(0.7, 1.2), size * rnd(0.6, 1), size * rnd(1.3, 1.9), C[0], C[1], C[2], a); }
  }
  function motes(x, y, z, n, rad, C, vy, life) {   // crimson / bone-white motes rising
    P.wind.style(-0.5, 1, 0.02, 0, 1, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; P.wind.emit(x + Math.cos(t) * rr, y + rnd(0, 0.4), z + Math.sin(t) * rr, rnd(-0.3, 0.3), vy * rnd(0.5, 1.3), rnd(-0.3, 0.3), life * rnd(0.6, 1.2), rnd(0.025, 0.05), 0.012, C[0], C[1], C[2], 0.9); }
  }
  // one lightning bolt from a to b, drawn now: halo + core (+ forks); returns the point count in BP
  // a random value that holds for one crackle (re-rolled 20 times a second with the bolts, the same every frame in between)
  function brnd(a, b, k) { return a + (b - a) * hash3(k, bph * 20, 3.7, 11); }
  function zap(ax, ay, az, bx, by, bz, seed, w, C, a, forks, maxPts) {
    const n = bolt(ax, ay, az, bx, by, bz, seed, BP, maxPts, 0.2, bph);
    if (n < 2) return 0;
    const ck = camK((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5) * a;
    bolts.poly(BP, n, w * 5, w * 3.5, C[0], C[1], C[2], 0.3 * ck, 0, camx, camy, camz);
    bolts.poly(BP, n, w, w * 0.6, C[0], C[1], C[2], ck, 0, camx, camy, camz);
    for (let f = 0; f < forks; f++) {
      const m = branch(BP, n, seed + f * 3.7 + bph, FP, 17, 0.32, 0.28);
      if (m > 1) bolts.poly(FP, m, w * 0.6, w * 0.15, C[0], C[1], C[2], 0.75 * ck, 0, camx, camy, camz);
    }
    return n;
  }
  function arcAdd(kind, ax, ay, az, bx, by, bz, dur, w, C, H, pow) {
    const o = arcs[ari]; ari = (ari + 1) % NA;
    o.t = 0; o.dur = dur; o.kind = kind; o.ax = ax; o.ay = ay; o.az = az; o.bx = bx; o.by = by; o.bz = bz; o.w = w; o.pow = pow;
    o.r = C[0]; o.g = C[1]; o.b = C[2]; o.hr = H[0]; o.hg = H[1]; o.hb = H[2]; o.seed = Math.random() * 100; o.lk = 1;      // lk: scales its point light
    return o;
  }
  function stepArcs(dt) {
    for (let i = 0; i < NA; i++) {
      const o = arcs[i]; if (o.t >= o.dur) continue;
      const first = o.t === 0; o.t += dt;
      const u = clamp(o.t / o.dur, 0, 1);
      if (o.kind === A_RAINBOW) { drawRainbow(o, u); continue; }
      // a hard flash frame, then it flickers out (lightning strokes restrike a few times)
      const a = first ? 1.5 : (1 - u) * (0.55 + 0.45 * (Math.random() < 0.7 ? 1 : 0.2));
      const dx = o.bx - o.ax, dy = o.by - o.ay, dz = o.bz - o.az, L = Math.sqrt(dx * dx + dy * dy + dz * dz), strike = o.kind === A_STRIKE;
      const n = bolt(o.ax, o.ay, o.az, o.bx, o.by, o.bz, o.seed, BP, L > 6 ? 33 : L > 2 ? 17 : 9, strike ? 0.16 : 0.2, bph);
      if (n < 2) continue;
      // a strike is 30 m tall: its midpoint is always far, but its foot can be right in front of the lens (Thunder Drop lands on the caster)
      const tn = strike && L > 1e-3 ? clamp(((camx - o.ax) * dx + (camy - o.ay) * dy + (camz - o.az) * dz) / (L * L), 0, 1) : 0.5;
      const ck0 = camK(o.ax + dx * tn, o.ay + dy * tn, o.az + dz * tn), ck = (strike ? ck0 * ck0 : ck0) * a;
      bolts.poly(BP, n, o.w * 5, o.w * 4, o.hr, o.hg, o.hb, 0.32 * ck, 0, camx, camy, camz);
      bolts.poly(BP, n, o.w, o.w * 0.7, o.r, o.g, o.b, ck, 0, camx, camy, camz);
      const nf = strike ? 3 : L > 4 ? 2 : 1;
      for (let f = 0; f < nf; f++) {
        const m = branch(BP, n, o.seed + f * 3.3 + bph, FP, 17, strike ? 0.22 : 0.35, 0.3);
        if (m > 1) bolts.poly(FP, m, o.w * 0.55, o.w * 0.12, o.r, o.g, o.b, 0.7 * ck, 0, camx, camy, camz);
      }
      glow.push(o.bx, o.by, o.bz, 0, 0, 0, o.w * 9 + 0.3, 0, 0, o.hr, o.hg, o.hb, 0.45 * ck, 0.99);
      const j = (n >> 1) * 3;
      lightCand(BP[j], BP[j + 1], BP[j + 2], o.kind === A_MIRROR ? SHADEL : BOLTW, (strike ? 70 : 12 + 8 * o.pow) * (1 - u) * o.lk, strike ? 12 : 3 + o.pow);
    }
  }
  // the Rainbow Bow's brief arc of colour over the shot (o.a*: centre, o.b*: unit right vector, w: radius)
  function drawRainbow(o, u) {
    const a = Math.min(1, u * 5) * (1 - u) * camK(o.ax, o.ay, o.az);
    for (let b = 0; b < 6; b++) {
      const R = o.w - b * 0.07, C = RAINBOW[b];
      for (let i = 0; i <= 16; i++) { const th = i / 16 * Math.PI, c = Math.cos(th); BP[i * 3] = o.ax + o.bx * c * R; BP[i * 3 + 1] = o.ay + Math.sin(th) * R; BP[i * 3 + 2] = o.az + o.bz * c * R; }
      bolts.poly(BP, 17, 0.09, 0.09, C[0], C[1], C[2], 0.5 * a, 1, camx, camy, camz);
    }
  }
  // a loop of rope-light: centre, two unit axes of its plane, radius
  function loopAt(x, y, z, ux, uy, uz, vx, vy, vz, rad, w, C, a, wob) {
    for (let i = 0; i <= 16; i++) {
      const th = i / 16 * TAU, rr = rad * (1 + wob * Math.sin(th * 3 + tm * 6)), c = Math.cos(th) * rr, s = Math.sin(th) * rr;
      BP[i * 3] = x + ux * c + vx * s; BP[i * 3 + 1] = y + uy * c + vy * s; BP[i * 3 + 2] = z + uz * c + vz * s;
    }
    bolts.poly(BP, 17, w, w, C[0], C[1], C[2], a, 1, camx, camy, camz);
  }

  // ---- Indra's shots
  // Spark Bolts: a crackling dart of lightning; the third one (jd) is thicker
  function drawSparkBolt(R, k, dt) {
    const p = R.pow, big = R.jd > 0 ? 1.35 : 1, rad = clamp(R.r, 0.08, 1) * POWK[p] * big, alive = R.fade === 0;
    _q.identity();
    orbs.add(mat(R.x, R.y, R.z, rad * 1.15 * k, rad * 1.15 * k, rad * 1.15 * k), R.seed, 0.4, 0, 0, STORM[0], STORM[1], STORM[2], k);
    const L = (0.8 + 0.35 * p) * big;
    zap(R.x, R.y, R.z, R.x - R.dx * L, R.y - R.dy * L, R.z - R.dz * L, R.seed, rad * 0.32, STORM, 0.9 * k, 0, 9);
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 4.5, 0, 0, STORM[0], STORM[1], STORM[2], 0.3 * k, 0.99);
    shotTrail(R, 0.08, rad * 0.8, STORM, 0.55, 1);
    if (!alive) return;
    const n = rate(R, 0, 30 * big, dt); if (n) sparks(R.x, R.y, R.z, n, 2.5, STORM, 0.25);
    lightCand(R.x, R.y, R.z, STORM, (6 + 4 * p) * big, p);
  }
  // Danda Strikes: a heavy bolt of force, dark at the heart with a crimson rim, trailing shadow
  function drawForceBolt(R, k, dt) {
    const p = R.pow, rad = clamp(R.r, 0.08, 1.2) * POWK[p] * 1.6, alive = R.fade === 0;
    setDirQ(R.dx, R.dy, R.dz);
    orbs.add(mat(R.x, R.y, R.z, rad * k, rad * k, rad * 1.35 * k), R.seed, 0, 0, 1, SHADE[0], SHADE[1], SHADE[2], k);
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 3.4, 0, 0, SHADEL[0], SHADEL[1], SHADEL[2], 0.3 * k, 0.99);
    glow.push(R.x, R.y, R.z, 0, 0, 0, rad * 1.6, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.25 * k, 0.99);
    shotTrail(R, 0.16, rad * 1.5, DARKV, 0.7, 0);
    rib.strip(R.tr, R.tn, R.th, alive, R.x, R.y, R.z, tm, 0.1, rad * 0.45, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.6, 1, camx, camy, camz);
    if (!alive) return;
    const n = rate(R, 0, 14 + 6 * p, dt); if (n) wisps(R.x, R.y, R.z, n, rad * 0.5, DARKV, 0.55, rad * 1.1, 0.5, 0.3);
    const m = rate(R, 1, 16, dt); if (m) motes(R.x, R.y, R.z, m, rad * 0.6, Math.random() < 0.5 ? CRIMSON : BONE, 0.5, 0.35);
    lightCand(R.x, R.y, R.z, SHADEL, 5 + 4 * p, p);
  }
  // Vajra Throw: the spinning thunderbolt itself, wreathed in arcs, with a crackling gold trail
  function drawVajra(R, k, dt) {
    const p = R.pow, s = (p >= 3 ? 1.45 : 1.2) * k, alive = R.fade === 0;
    setDirQ(R.dx, R.dy, R.dz); _q2.setFromAxisAngle(AX, R.age * 26); _q.multiply(_q2);
    vajras.add(mat(R.x, R.y, R.z, s, s, s), 0, 0, 0, 0, 1, 1, 1, 1);
    orbs.add(mat(R.x, R.y, R.z, 0.22 * s, 0.22 * s, 0.22 * s), R.seed, 0.6, 0, 0, STORM[0], STORM[1], STORM[2], 0.8 * k);
    const hx = R.dx * 0.47 * s, hy = R.dy * 0.47 * s, hz = R.dz * 0.47 * s;
    // arcs leap from prong to prong around the spinning bolt, and one reaches back into the trail
    zap(R.x + hx, R.y + hy, R.z + hz, R.x - hx, R.y - hy + 0.15, R.z - hz, R.seed, 0.05, STORM, 0.9 * k, 0, 9);
    zap(R.x - hx, R.y - hy, R.z - hz, R.x - R.dx * 2.2 + brnd(-0.4, 0.4, R.seed + 1), R.y - R.dy * 2.2 + brnd(-0.4, 0.4, R.seed + 2), R.z - R.dz * 2.2 + brnd(-0.4, 0.4, R.seed + 3), R.seed + 5, 0.045, STORM, 0.7 * k, 1, 17);
    glow.push(R.x, R.y, R.z, 0, 0, 0, 1.6 * s, 0, 0, STORM[0], STORM[1], STORM[2], 0.35 * k, 0.99);
    shotTrail(R, 0.22, 0.28 * s, STORM, 0.45, 1);
    if (!alive) return;
    const n = rate(R, 0, 50 + 20 * p, dt); if (n) sparks(R.x, R.y, R.z, n, 3, STORM, 0.3);
    lightCand(R.x, R.y, R.z, STORM, 22 + 10 * p, 3 + p);
  }
  // Kaladanda: the staff of judgment hurled end over end, a dark wake and, charged, a crimson glow
  function drawDanda(R, k, dt) {
    const p = R.pow, alive = R.fade === 0, s = 1.1 * k;
    setDirQ(R.dx, R.dy, R.dz); _ax.set(1, 0, 0); _q2.setFromAxisAngle(_ax, R.age * 15); _q.multiply(_q2);
    staffs.add(mat(R.x, R.y, R.z, s, s, s), 0, 0, 0, 0, 1, 1, 1, 1);
    glow.push(R.x, R.y, R.z, 0, 0, 0, 1.4 + 0.4 * p, 0, 0, p >= 3 ? CRIMSON[0] : SHADEL[0], p >= 3 ? CRIMSON[1] : SHADEL[1], p >= 3 ? CRIMSON[2] : SHADEL[2], (0.18 + 0.08 * p) * k, 0.99);
    shotTrail(R, 0.3, 1.2, DARKV, 0.65, 0);
    rib.strip(R.tr, R.tn, R.th, alive, R.x, R.y, R.z, tm, 0.18, 0.35, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.55, 1, camx, camy, camz);
    if (!alive) return;
    const n = rate(R, 0, 24, dt); if (n) wisps(R.x, R.y, R.z, n, 0.4, DARKV, 0.5, 0.5, 0.6, 0.2);
    const m = rate(R, 1, 20 + 10 * p, dt); if (m) motes(R.x, R.y, R.z, m, 0.5, Math.random() < 0.6 ? CRIMSON : BONE, 0.3, 0.4);
    lightCand(R.x, R.y, R.z, p >= 3 ? CRIMSON : SHADEL, 5 + 3 * p, 2 + p);
  }
  // radial arcs from near the centre out to radius rr (Thunderclap, Thunder Drop)
  function radialArcs(x, y, z, rr, n, seed, a, w) {
    for (let i = 0; i < n; i++) {
      const t = seed + i * (TAU / n) + Math.sin(bph * 3.1 + i) * 0.25, c = Math.cos(t), s = Math.sin(t);
      zap(x + c * 0.5, y + 1, z + s * 0.5, x + c * rr, y + 0.15, z + s * rr, seed + i * 1.9, w, STORM, a * camK(x + c * rr, y + 0.6, z + s * rr), 0, 17);      // the arc whose tip runs under the lens fades by its tip too
    }
  }
  // Thunderclap: an expanding shock ring at his feet with radial arcs
  function drawClap(R, k, dt) {
    const rr = clamp(R.r, 0.3, 9), x = R.x, z = R.z, gy = R.gy, u = clamp(R.age / Math.max(0.05, R.life), 0, 1), a = k * (1 - u * 0.6);
    if (R.isNew) { flash(x, gy + 1, z, 0.4, 3, 0.14, BOLTW, 1, 0); flash(x, gy + 1, z, 1, 9, 0.35, STORM, 0.8, 1); sparks(x, gy + 1, z, 40, 9, STORM, 0.4); shakeAt(x, gy, z, 0.35); decal(D_SCAR, x, gy, z, 0, 1, 0, 2.2, 4, STORM); }
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, gy + 0.04, z, rr * 1.05, 1, rr * 1.05), D_RING, clamp(rr / 7, 0, 1), a, R.seed, STORM[0], STORM[1], STORM[2], 0);
    ringAt(x, gy + 0.55, z, rr, 0.55, STORM, 0.85 * a, tm * 3 + R.seed, 0, 0);
    radialArcs(x, gy, z, rr, 7, R.seed, a, 0.07);
    heatCand(x, gy + 1, z, rr, 0.9 * a, 1);
    lightCand(x, gy + 1.2, z, STORM, 45 * a, 7);
  }
  // Airavata's Charge: the white elephant of light and cloud, wreathed in lightning, shaking the ground
  function drawElephant(R, k, dt) {
    const alive = R.fade === 0;
    if (alive && Math.random() < dt * 5) R.gy = ground(R.x, R.gy + 1, R.z);
    const gy = R.gy, x = R.x, z = R.z, yaw = Math.atan2(R.dx, R.dz), s = 0.6 + 0.4 * k, bob = Math.abs(Math.sin(tm * 4.5)) * 0.12, fx = Math.sin(yaw), fz = Math.cos(yaw);
    _q.setFromAxisAngle(AY, yaw);
    // the beast is 4 m tall and is cast from right beside the caster's camera: it fades out the closer the lens is to its body
    // (it spawns ~5 m from the caster's lens and fills the middle of his screen: it comes up to full only ~14 m out, 0.45 s later)
    const cdx = camx - x, cdy = camy - gy - 2, cdz = camz - z, ek = clamp((Math.sqrt(cdx * cdx + cdy * cdy + cdz * cdz) - 5) / 9, 0.03, 1), lk = 0.3 + 0.7 * ek;
    elephants.add(mat(x, gy + bob, z, s, s, s), R.seed, 9, 0.42, 0, STORM[0], STORM[1], STORM[2], 0.9 * k * ek * ek);
    if (R.isNew) { flash(x + fx * 3, gy + 2, z + fz * 3, 1, 5, 0.35, BOLTW, 0.5 * ek * ek, 1); shakeAt(x, gy, z, 0.4); }
    const rx = fz, rz = -fx;
    // lightning crawling over the beast and leaping to the ground at its feet
    for (let i = 0; i < 3; i++) {
      const h = hash3(i, bph * 20, R.seed, 4), h2 = hash3(i, bph * 20, R.seed, 5), side = i - 1;
      zap(x + rx * side * 1.1 + fx * (h - 0.5) * 2.5, gy + 2.2 + h2 * 1.4, z + rz * side * 1.1 + fz * (h - 0.5) * 2.5,
        x + rx * side * 2.2 + fx * (h2 - 0.3) * 3, gy + 0.05, z + rz * side * 2.2 + fz * (h2 - 0.3) * 3, R.seed + i * 7, 0.06, STORM, 0.85 * k * lk, 1, 17);
    }
    glow.push(x + fx * 1.5, gy + 2.4, z + fz * 1.5, 0, 0, 0, 4.5, 0, 0, BOLTW[0], BOLTW[1], BOLTW[2], 0.12 * k * ek * ek, 0.99);
    lightCand(x + fx * 1.5, gy + 2.5, z + fz * 1.5, BOLTW, 55 * k * lk, 12);      // lights the floor round the caster too: dim it while it is on top of him
    lightCand(x - fx * 1.5, gy + 1, z - fz * 1.5, STORM, 25 * k * lk, 6);
    heatCand(x, gy + 2, z, 3.5, 0.8 * k, 1);
    if (!alive) return;
    shakeAt(x, gy, z, dt * 1.2);
    const n = rate(R, 0, 26, dt); if (n) smoke(x - fx * 1.5, gy + 0.4, z - fz * 1.5, n, 1.6, FMIST, 0.42, 1.5, 1, 0.5);
    const g = rate(R, 1, 30, dt); if (g) burst('earth', x + rnd(-1.2, 1.2), gy + 0.05, z + rnd(-1.2, 1.2), g, 5, 0, 1, 0, 1.5, 1);
    const sp = rate(R, 2, 50 * lk, dt); if (sp) sparks(x + rnd(-1, 1), gy + rnd(0.5, 3.2), z + rnd(-1.5, 1.5), sp, 4, STORM, 0.3);
    if (Math.random() < dt * 6) decal(D_SCAR, x + rnd(-1.5, 1.5), gy, z + rnd(-1.5, 1.5), 0, 1, 0, rnd(0.8, 1.4), 2.5, STORM);
  }
  // Rainbow Bow: prismatic arrows, each a band of the rainbow; the middle one opens a brief rainbow over the shot
  function drawArrow(R, k, dt) {
    const bi = R.i === 1 ? 3 : R.i === 2 ? 5 : 0, C = RAINBOW[bi], alive = R.fade === 0;
    glow.push(R.x, R.y, R.z, R.vx, R.vy, R.vz, 0.16, 0.022, 0, C[0], C[1], C[2], 0.9 * k, 0.99);
    glow.push(R.x, R.y, R.z, R.vx, R.vy, R.vz, 0.06, 0.018, 0, 1, 1, 1, 0.9 * k, 0.99);
    shotTrail(R, 0.24, 0.16, C, 0.8, 1);
    rib.strip(R.tr, R.tn, R.th, alive, R.x, R.y, R.z, tm, 0.16, 0.32, RAINBOW[(bi + 1) % 6][0], RAINBOW[(bi + 1) % 6][1], RAINBOW[(bi + 1) % 6][2], 0.3, 1, camx, camy, camz);
    if (R.isNew && R.i <= 1) {
      const fl = Math.sqrt(R.dx * R.dx + R.dz * R.dz) || 1;
      arcAdd(A_RAINBOW, R.x + R.dx * 2.2, R.y - 0.6, R.z + R.dz * 2.2, R.dz / fl, 0, -R.dx / fl, 0.9, 1.5, WHITE, WHITE, 1);
    }
    if (!alive) return;
    const n = rate(R, 0, 30, dt); P.wind.style(0, 2, 0.02, 0, 1, 0);
    for (let i = 0; i < n; i++) { const c2 = RAINBOW[(Math.random() * 6) | 0]; P.wind.emit(R.x, R.y, R.z, rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(0.2, 0.4), 0.035, 0.01, c2[0], c2[1], c2[2], 0.9); }
    lightCand(R.x, R.y, R.z, C, 5, 1);
  }
  // a bow-wielder's arrow (weapons.js): a bright shaft with a head glow in the deva's colour and a short fletching streak behind it
  function drawBowArrow(R, k, dt) {
    const C = R.el === 'storm' ? RAINBOW[((R.seed * 0.6) | 0) % 6] : elc(R.el), alive = R.fade === 0;
    glow.push(R.x, R.y, R.z, R.vx, R.vy, R.vz, 0.04, 0.03, 0, 1, 0.93, 0.72, 0.95 * k, 0.99);
    glow.push(R.x, R.y, R.z, R.vx, R.vy, R.vz, 0.11, 0.012, 0, C[0], C[1], C[2], 0.75 * k, 0.99);
    glow.push(R.x, R.y, R.z, 0, 0, 0, 0.16, 0, 0, C[0], C[1], C[2], 0.55 * k, 0.99);
    shotTrail(R, 0.2, 0.06, C, 0.55, 1);
    rib.strip(R.tr, R.tn, R.th, alive, R.x, R.y, R.z, tm, 0.2, 0.08, C[0], C[1], C[2], 0.55, 1, camx, camy, camz);
    if (alive) lightCand(R.x, R.y, R.z, C, 3, 1);
  }
  // Pasha: a rope of light from Yama's hand to the flying noose
  function drawNoose(R, k, dt) {
    const o = fById(R.owner);
    let hx = R.ox, hy = R.oy, hz = R.oz;
    if (o) { limbPos(o, 1, _a); hx = _a.x; hy = _a.y; hz = _a.z; }
    const dx = R.x - hx, dy = R.y - hy, dz = R.z - hz, L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L > 0.3) {
      const N = 20, sag = Math.min(0.6, L * 0.03);
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1), w = Math.sin(u * 14 - tm * 30) * 0.06 * Math.sin(u * Math.PI);
        BP[i * 3] = hx + dx * u + w * dz / L; BP[i * 3 + 1] = hy + dy * u - Math.sin(u * Math.PI) * sag + w; BP[i * 3 + 2] = hz + dz * u - w * dx / L;
      }
      const ck = camK(hx + dx * 0.5, hy + dy * 0.5, hz + dz * 0.5);
      bolts.poly(BP, N, 0.4, 0.4, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.45 * k * ck, 1, camx, camy, camz);
      bolts.poly(BP, N, 0.11, 0.11, ROPE[0], ROPE[1], ROPE[2], 1.2 * k * ck, 1, camx, camy, camz);
    }
    // the loop at its head, open across the flight
    const fl = Math.sqrt(R.dx * R.dx + R.dz * R.dz) || 1, ux = R.dz / fl, uz = -R.dx / fl;
    loopAt(R.x, R.y, R.z, ux, 0, uz, 0, 1, 0, 0.42, 0.08, ROPE, 0.95 * k, 0.1);
    loopAt(R.x, R.y, R.z, ux, 0, uz, 0, 1, 0, 0.42, 0.3, CRIMSON, 0.3 * k, 0.1);
    glow.push(R.x, R.y, R.z, 0, 0, 0, 1.2, 0, 0, ROPE[0], ROPE[1], ROPE[2], 0.25 * k, 0.99);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 30, dt); if (n) motes(R.x, R.y, R.z, n, 0.4, Math.random() < 0.5 ? ROPE : CRIMSON, 0.2, 0.35);
    lightCand(R.x, R.y, R.z, ROPE, 10, 2);
  }

  // ---- Indra's zones
  // where puff i of a storm cloud sits (into _a)
  function puffAt(R, i, rad, top) {
    const a = R.seed * 3 + i * 2.399, rr = rad * 0.66 * Math.sqrt((i + 0.5) / 9);
    _a.set(R.x + Math.cos(a) * rr, top + Math.sin(i * 1.7 + R.seed) * 0.3 + (i < 2 ? 0.35 : 0), R.z + Math.sin(a) * rr);
    return _a;
  }
  // Storm Cloud: a dark roiling cloud flickering with lightning inside, rain beneath it, a wet circle on the floor
  // (its strikes come as 'arc' events kind 'strike')
  function drawStormCloud(R, k, dt) {
    const rad = clamp(R.r, 1, 10), x = R.x, y = R.y, z = R.z, top = y + (R.h > 1 ? Math.min(R.h, 12) : 6), alive = R.fade === 0;
    R.fl = Math.max(0, R.fl - dt * 5);
    if (alive && Math.random() < dt * 2.4) { R.fl = 1; R.fli = (Math.random() * 9) | 0; }
    for (let i = 0; i < 9; i++) {
      puffAt(R, i, rad, top);
      const s = rad * (0.52 - 0.02 * i) * (0.5 + 0.5 * k), f = R.fl * (i === R.fli ? 1 : 0.3);
      _q.setFromAxisAngle(AY, tm * 0.12 * (i % 2 ? 1 : -1) + i);
      clouds.add(mat(_a.x, _a.y, _a.z, s, s * 0.68, s), R.seed + i, 0, f, 4, STORM[0], STORM[1], STORM[2], k);
    }
    if (R.fl > 0.55) {
      puffAt(R, R.fli, rad, top); const ax = _a.x, ay = _a.y - 0.3, az = _a.z;
      puffAt(R, (R.fli + 4) % 9, rad, top);
      zap(ax, ay, az, _a.x, _a.y - 0.4, _a.z, R.seed + R.fli, 0.05, STORM, R.fl * k, 1, 17);
      lightCand(ax, ay - 0.5, az, BOLTW, 35 * R.fl * k, 5);
    }
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, y + 0.035, z, rad, 1, rad), D_SLICK, 0, k * 0.45, R.seed, CLOUDG[0], CLOUDG[1], CLOUDG[2], 0);
    lightCand(x, top - 1.5, z, CLOUDG, 5 * k, 1);
    if (R.isNew) { smoke(x, top, z, 12, rad * 0.8, CLOUDG, 0.5, rad * 0.6, 1.6, 0.1); flash(x, top, z, 1, rad * 2, 0.4, STORM, 0.6, 1); }
    if (!alive) return;
    const n = rate(R, 0, 34 * rad, dt), fall = top - y - 0.5; P.water.style(4, 0, 0.05, 0, 0.6, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad * 0.9; P.water.emit(x + Math.cos(t) * rr, top - rnd(0.3, 0.8), z + Math.sin(t) * rr, 0.6, -18, 0, fall / 18, 0.03, 0.02, 0.62, 0.7, 0.85, 0.5); }
    if (Math.random() < dt * (4 + rad * 2)) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad * 0.9; decal(D_RING, x + Math.cos(t) * rr, y, z + Math.sin(t) * rr, 0, 1, 0, rnd(0.2, 0.4), 0.5, RIPC); }
    const m = rate(R, 1, 3, dt); if (m) smoke(x, top + 0.3, z, m, rad * 0.9, CLOUDG, 0.3, rad * 0.45, 2.2, 0.15);
  }
  // electrified water: a crawling web of sparks on the wet floor, short arcs between points of it
  function drawShock(R, k, dt) {
    const rad = clamp(R.r, 0.5, 8), x = R.x, y = R.y, z = R.z;
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, y + 0.045, z, rad, 1, rad), D_SHOCK, 0, k, R.seed, STORM[0], STORM[1], STORM[2], 0);
    for (let i = 0; i < 2; i++) {
      const a1 = hash3(i, bph * 20, R.seed, 1) * TAU, r1 = Math.sqrt(hash3(i, bph * 20, R.seed, 2)) * rad * 0.9, a2 = a1 + 0.6 + hash3(i, bph * 20, R.seed, 3), r2 = rad * (0.2 + 0.7 * hash3(i, bph * 20, R.seed, 4));      // re-rolled 20 times a second with the bolts, not every frame
      zap(x + Math.cos(a1) * r1, y + 0.12, z + Math.sin(a1) * r1, x + Math.cos(a2) * r2, y + 0.12, z + Math.sin(a2) * r2, R.seed + i, 0.035, STORM, 0.8 * k, 0, 17);
    }
    if (R.fade !== 0) return;
    const n = rate(R, 0, 16 + rad * 4, dt); if (n) { const t = Math.random() * TAU, rr = Math.sqrt(Math.random()) * rad; sparks(x + Math.cos(t) * rr, y + 0.1, z + Math.sin(t) * rr, n, 3, STORM, 0.25); }
    lightCand(x, y + 0.5, z, STORM, 10 * (0.75 + 0.25 * hash3(0, bph * 20, R.seed, 5)) * k, 2);
  }

  // ---- Yama's constructs and zones
  // Gate of Naraka: black basalt blocks rising from a pool of shadow, their cracks lit crimson-violet, a capstone band
  function drawGate(R, k, dt, dmg, rise, shrink, alive) {
    if (R.isNew) {
      decal(D_SHADOW, R.x, R.y, R.z, 0, 1, 0, Math.max(R.w, R.d) * 1.2, 4, SHADE);
      flash(R.x, R.y + 0.3, R.z, 0.5, 3, 0.4, CRIMSON, 0.6, 1); shakeAt(R.x, R.y, R.z, 0.06);
    }
    const base = R.y - R.h * (1 - rise);
    columns.add(mat(R.x, base, R.z, R.w * 1.02 * shrink, R.h * shrink, R.d * 1.02 * shrink), dmg, R.seed, 0, 1, 1, 1, 1, 1);
    columns.add(mat(R.x, base + R.h * shrink * 0.93, R.z, R.w * 1.12 * shrink, 0.3 * shrink, R.d * 1.3 * shrink), dmg * 0.5, R.seed + 3, 0, 1, 1, 1, 1, 1);
    const moving = alive ? R.rise < 0.98 : !R.broke;
    if (moving) {
      const n = rate(R, 0, 26 * Math.max(R.w, R.d), dt); if (n) wisps(R.x, R.y + 0.1, R.z, n, Math.max(R.w, R.d) * 0.6, DARKV, 0.6, 0.8, 0.8, 0.5);
      if (alive && Math.random() < dt * 5) debris(false, R.x + rnd(-0.5, 0.5) * R.w, R.y + 0.1, R.z + rnd(-0.5, 0.5) * R.d, rnd(-1.5, 1.5), rnd(2, 4), rnd(-1.5, 1.5), rnd(0.06, 0.12), R.y);
    }
  }
  // the grasping shadows along the gate: dark tongues licking up both faces, tendrils reaching, a crimson-veined pool
  function drawGrasp(R, k, dt) {
    let x0 = R.x, z0 = R.z, x1 = R.x1, z1 = R.z1;
    if (!R.seg) { x0 = R.x - 3; x1 = R.x + 3; z1 = R.z; }
    const dx = x1 - x0, dz = z1 - z0, L = Math.max(0.5, Math.sqrt(dx * dx + dz * dz)), ux = dx / L, uz = dz / L, mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5, y = R.y, rad = clamp(R.r, 0.5, 5);
    _q.setFromAxisAngle(AY, Math.atan2(-uz, ux));
    decals.add(mat(mx, y + 0.03, mz, L * 0.5 + rad * 0.6, 1, rad * 0.9), D_SHADOW, 0, k, R.seed, SHADE[0], SHADE[1], SHADE[2], 0);
    for (let s = -1; s <= 1; s += 2) sheets.add(mat(mx - uz * 0.75 * s, y, mz + ux * 0.75 * s, L + 0.6, 1.25 * k, 1), R.seed + s, 1, L * 1.5, 2, 1, 1, 1, 0.85 * k);
    _q.identity();
    for (let i = 0; i < 8; i++) {
      const u = (i + 0.5) / 8 - 0.5, side = i % 2 ? 1 : -1, off = 1.1 + 0.6 * Math.sin(R.seed + i * 2.7), px = mx + ux * u * L - uz * off * side, pz = mz + uz * u * L + ux * off * side;
      flames.add(mat(px, y, pz, 0.22, (0.9 + 0.35 * Math.sin(tm * 2.5 + i * 1.3)) * k, 0.22), R.seed + i * 1.3, 1, 3, 2, 1, 1, 1, 0.9 * k);
    }
    if (R.fade !== 0) return;
    const n = rate(R, 0, 4 * L, dt); for (let i = 0; i < n; i++) { const u = Math.random() - 0.5, sd = Math.random() < 0.5 ? -1 : 1; wisps(mx + ux * u * L - uz * sd * rnd(0.6, 2), y + 0.1, mz + uz * u * L + ux * sd * rnd(0.6, 2), 1, 0.3, DARKV, 0.5, 0.6, 1.2, 0.5); }
    const m = rate(R, 1, 2 * L, dt); if (m) motes(mx, y + 0.1, mz, m, L * 0.5, CRIMSON, 0.8, 0.9);
    lightCand(mx, y + 0.6, mz, CRIMSON, 6 * k, 1.5);
  }
  // Death's Shroud: a dome of darkness with a crimson rim (ORB_FS mode 3: dark inside, but never black)
  function drawShroud(R, k, dt) {
    const rad = clamp(R.r, 1, 12), H = R.h > 0.5 ? Math.min(R.h, 10) : 4, x = R.x, y = R.y, z = R.z, g = 0.4 + 0.6 * clamp(R.age / 0.35, 0, 1);
    _q.setFromAxisAngle(AY, tm * 0.08);
    orbs.add(mat(x, y, z, rad * g, H * g, rad * g), R.seed, 0, 0, 3, CRIMSON[0], CRIMSON[1], CRIMSON[2], k);
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, y + 0.03, z, rad * 1.05, 1, rad * 1.05), D_SHADOW, 0, k, R.seed, SHADE[0], SHADE[1], SHADE[2], 0);
    if (R.isNew) { decal(D_RING, x, y, z, 0, 1, 0, rad * 1.1, 0.6, CRIMSON); wisps(x, y + 0.3, z, 14, rad * 0.8, DARKV, 0.6, 1.4, 1.2, 0.6); shakeAt(x, y, z, 0.15); }
    lightCand(x, y + 0.4, z, CRIMSON, 5 * k, 1);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 6 + rad, dt); if (n) wisps(x, y + rnd(0.1, H * 0.6), z, n, rad * 0.85, DARKV, 0.4, 1.4, 2, 0.1);
    const m = rate(R, 1, 4 * rad, dt); for (let i = 0; i < m; i++) { const t = Math.random() * TAU; motes(x + Math.cos(t) * rad * 0.95, y + 0.05, z + Math.sin(t) * rad * 0.95, 1, 0.1, CRIMSON, 1.2, 0.9); }
  }
  // Soul Drain: a stream of pale wisps from the victim to him
  function drawDrain(R, k, dt) {
    const o = R.af || fById(R.owner); if (!o) return;
    propTip(o, _a); const hx = _a.x, hy = _a.y, hz = _a.z;
    const v = R.tgt ? fById(R.tgt) : null;
    if (!v) { glow.push(hx, hy, hz, 0, 0, 0, 0.5, 0, 0, WISP[0], WISP[1], WISP[2], 0.3 * k, 0.99); return; }
    if (typeof v.chestPos === 'function') v.chestPos(_b); else _b.set(v.b.x, v.b.y + 1.15, v.b.z);
    if (!Number.isFinite(_b.x + _b.y + _b.z)) _b.set(v.b.x, v.b.y + 1.15, v.b.z);
    const dx = hx - _b.x, dy = hy - _b.y, dz = hz - _b.z, L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, px = -dz / L, pz = dx / L, N = 18;
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1), env = Math.sin(u * Math.PI), w = Math.sin(u * 9 - tm * 7 + j * 2.1) * 0.22 * env, wy = Math.cos(u * 7 - tm * 5 + j) * 0.16 * env;
        BP[i * 3] = _b.x + dx * u + px * w; BP[i * 3 + 1] = _b.y + dy * u + wy; BP[i * 3 + 2] = _b.z + dz * u + pz * w;
      }
      const ck = camK(_b.x + dx * 0.5, _b.y + dy * 0.5, _b.z + dz * 0.5) * k;
      bolts.poly(BP, N, 0.4, 0.18, SHADEL[0], SHADEL[1], SHADEL[2], 0.3 * ck, 1, camx, camy, camz);
      bolts.poly(BP, N, 0.1, 0.05, WISP[0], WISP[1], WISP[2], 0.8 * ck, 1, camx, camy, camz);
    }
    glow.push(_b.x, _b.y, _b.z, 0, 0, 0, 0.9, 0, 0, WISP[0], WISP[1], WISP[2], 0.35 * k, 0.99);
    glow.push(hx, hy, hz, 0, 0, 0, 0.6, 0, 0, BONE[0], BONE[1], BONE[2], 0.5 * k, 0.99);
    lightCand(hx, hy, hz, SHADEL, 8 * k, 2);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 45, dt), life = 0.45; P.wind.style(0, 0, 0.04, 0, 1, 0);
    for (let i = 0; i < n; i++) { const ox = rnd(-0.3, 0.3), oy = rnd(-0.4, 0.4), oz = rnd(-0.3, 0.3); P.wind.emit(_b.x + ox, _b.y + oy, _b.z + oz, (dx - ox) / life, (dy - oy) / life, (dz - oz) / life, life, rnd(0.05, 0.09), 0.02, WISP[0], WISP[1], WISP[2], 0.85); }
  }
  // Buffalo Charge: Yama's spectral buffalo under him, hooves throwing shadow and crimson embers
  function drawBuffalo(R, k, dt) {
    const o = R.af || fById(R.owner), x = o ? o.b.x : R.x, y = o ? o.b.y : R.y, z = o ? o.b.z : R.z, yaw = o ? num(o.yaw, 0) : Math.atan2(R.dx, R.dz);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), bob = Math.abs(Math.sin(tm * 6)) * 0.07, s = 0.75 + 0.25 * k;
    _q.setFromAxisAngle(AY, yaw);
    buffalos.add(mat(x, y + bob, z, s, s, s), R.seed, 12, 0.5, 1, SHADE[0], SHADE[1], SHADE[2], k);      // opaque dark: no lens fade (it would turn it to a pale ghost)
    if (R.isNew) { flash(x, y + 1, z, 0.6, 3.5, 0.35, CRIMSON, 0.7, 1); wisps(x, y + 0.3, z, 10, 1, DARKV, 0.6, 1, 0.8, 0.6); shakeAt(x, y, z, 0.25); }
    lightCand(x + fx, y + 1, z + fz, CRIMSON, 12 * k, 3);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 30, dt); if (n) wisps(x - fx * 0.9, y + 0.15, z - fz * 0.9, n, 0.6, DARKV, 0.55, 0.8, 0.7, 0.4);
    const m = rate(R, 1, 30, dt); if (m) motes(x + fx * 0.8, y + 0.1, z + fz * 0.8, m, 0.6, CRIMSON, 1.5, 0.5);
    const du = rate(R, 2, 14, dt); if (du) smoke(x + fx * 0.3, y + 0.1, z + fz * 0.3, du, 0.7, DUSTC, 0.45, 0.6, 0.7, 0.4);      // dust kicked up at the hooves
    if (Math.random() < dt * 8) decal(D_SHADOW, x + rnd(-0.4, 0.4), y, z + rnd(-0.4, 0.4), 0, 1, 0, rnd(0.5, 0.8), 1.4, SHADE);
  }
  // Shadow Walk: he sinks into a pool of shadow that slides over the ground, leaving a dark wake
  function drawShadowWalk(R, k, dt) {
    const o = R.af || fById(R.owner), x = o ? o.b.x : R.x, z = o ? o.b.z : R.z, y = o ? o.b.y : R.y, gy = ground(x, y, z);
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, gy + 0.045, z, 1.5, 1, 1.5), D_SHADOW, 0, k, R.seed, SHADE[0], SHADE[1], SHADE[2], 0);
    if (R.fade === 0) trailAdd(R, x, gy + 0.06, z, 0.12);
    rib.strip(R.tr, R.tn, R.th, R.fade === 0, x, gy + 0.06, z, tm, 0.6, 1.4, DARKV[0], DARKV[1], DARKV[2], 0.8, 0, camx, camy, camz);
    if (R.isNew) { wisps(x, gy + 0.2, z, 12, 0.6, DARKV, 0.7, 0.9, 0.7, 1); motes(x, gy, z, 10, 0.6, CRIMSON, 1.5, 0.5); }
    if (R.fade !== 0) return;
    const n = rate(R, 0, 70, dt); for (let i = 0; i < n; i++) wisps(x, gy + rnd(0.05, 1.7), z, 1, 0.4, DARKV, 0.7, 0.7, 0.45, 0.3);
    const m = rate(R, 1, 20, dt); if (m) motes(x, gy, z, m, 0.7, CRIMSON, 1, 0.5);
    lightCand(x, gy + 0.4, z, SHADEL, 4, 1);
  }
  // Final Judgment: the wheel of dharma turning on the ground, its seal closing as the moment comes
  function drawJudgment(R, k, dt) {
    const life = R.life > 0 ? R.life : 1, prog = clamp(R.age / life, 0, 1), rad = clamp(R.r, 1, 14), x = R.x, y = R.y, z = R.z;
    _q.setFromAxisAngle(AY, R.seed + R.age * (1.2 - prog * 0.8));
    decals.add(mat(x, y + 0.05, z, rad, 1, rad), D_WHEEL, prog, k, R.seed, SHADEL[0], SHADEL[1], SHADEL[2], 0);
    _q.setFromAxisAngle(AY, -R.age * 0.9);
    decals.add(mat(x, y + 0.045, z, rad * 1.06, 1, rad * 1.06), D_RING, 0.6, 0.6 * k, R.seed, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0);
    if (R.isNew) { flash(x, y + 0.3, z, 1, rad * 2, 0.5, SHADEL, 0.6, 1); shakeAt(x, y, z, 0.15); }
    lightCand(x, y + 1, z, SHADEL, (10 + 30 * prog) * k, 8);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 40 + 90 * prog, dt); P.wind.style(-1.5, 0.5, 0.03, 0, 1, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = i % 3 === 0 ? BONE : SHADEL; P.wind.emit(x + Math.cos(t) * rad * 0.92, y + 0.05, z + Math.sin(t) * rad * 0.92, 0, rnd(2, 5), 0, rnd(0.5, 0.9), rnd(0.03, 0.06), 0.03, c[0], c[1], c[2], 0.9); }
  }
  // the verdict: a column of violet-white light, a shock ring and a lasting shadow
  function txVerdict(o, u, fresh, dt) {
    const x = o.x, y = o.y, z = o.z, a = 1 - u;
    if (fresh) {
      flash(x, y + 2, z, 1, o.r * 2.4, 0.55, SHADEL, 1, 1); flash(x, y + 1.5, z, 3, 0.8, 0.3, BONE, 1, 0);
      decal(D_RING, x, y, z, 0, 1, 0, o.r * 1.15, 0.7, SHADEL); decal(D_SHADOW, x, y, z, 0, 1, 0, o.r, 5, SHADE);
      burst('shade', x, y + 0.5, z, 70, 10, 0, 1, 0, 0.8, 1.6); sparks(x, y + 1, z, 40, 10, BONE, 0.5); shakeAt(x, y, z, 0.7);
    }
    _q.identity();
    funnels.add(mat(x, y, z, o.r * 0.32 * (1 - u * 0.4), o.h, o.r * 0.32 * (1 - u * 0.4)), o.seed, 6, 0.9, 0, SHADEL[0], SHADEL[1], SHADEL[2], 0.85 * a);
    funnels.add(mat(x, y, z, o.r * 0.14, o.h * 1.05, o.r * 0.14), o.seed + 2, -9, 1, 0, BONE[0], BONE[1], BONE[2], 0.6 * a);
    lightCand(x, y + 2, z, SHADEL, 70 * a, 14);
    heatCand(x, y + 3, z, o.r * 0.6, a, 1);
    const n = txRate(o, 160 * a, dt); P.wind.style(-3, 0.5, 0.04, 0, 1, 0);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, rr = Math.random() * o.r * 0.35; P.wind.emit(x + Math.cos(t) * rr, y + rnd(0, 2), z + Math.sin(t) * rr, 0, rnd(6, 14), 0, rnd(0.4, 0.8), rnd(0.04, 0.07), 0.03, BONE[0], BONE[1], BONE[2], 0.9); }
  }
  // Thunder Drop landing: the strike's shock ring racing out with radial arcs over a scorched star
  function txDrop(o, u, fresh, dt) {
    const x = o.x, y = o.y, z = o.z, rr = 0.5 + o.r * Math.sqrt(u), a = 1 - u;
    if (fresh) {
      flash(x, y + 1, z, 0.6, 4, 0.16, BOLTW, 0.8, 0); flash(x, y + 0.5, z, 1, o.r * 2.5, 0.45, STORM, 0.5, 1);      // the ring sweeps through the lander's own lens: bright on Swarga's white floor
      decal(D_SCAR, x, y, z, 0, 1, 0, o.r * 1.1, 7, STORM); decal(D_CRACK, x, y, z, 0, 1, 0, o.r * 0.8, 5, EARTH);
      sparks(x, y + 0.5, z, 60, 12, STORM, 0.5); smoke(x, y + 0.3, z, 10, 2, DUSTC, 0.5, 1.5, 1.2, 1); shakeAt(x, y, z, 0.65);
      for (let i = 0; i < 10; i++) debris(false, x, y + 0.3, z, rnd(-6, 6), rnd(4, 9), rnd(-6, 6), rnd(0.08, 0.2), y);
    }
    ringAt(x, y + 0.45, z, rr, 0.5 * a + 0.1, STORM, 0.9 * a, tm * 4 + o.seed, 0, 0);
    radialArcs(x, y, z, rr, 6, o.seed, a * 0.65, 0.06);
    lightCand(x, y + 1, z, STORM, 55 * a, 9);
  }

  // ---- fighters
  // Storm Mantle: arcs crawling over the body (hands, chest, head, feet), re-rolled 15 times a second
  function drawMantle(f, S, x, y, z, cx, cy, cz) {
    const ph = Math.floor(tm * 15);
    for (let j = 0; j < 2; j++) {
      const h = hash3(ph, j, S.seed, 3), w0 = (h * 4) | 0, w1 = (w0 + 1 + j) % 4;
      limbPos(f, w0, _a); CP[0] = _a.x; CP[1] = _a.y; CP[2] = _a.z;
      CP[3] = cx + (h - 0.5) * 0.35; CP[4] = cy + (hash3(ph, j, S.seed, 4) - 0.5) * 0.7; CP[5] = cz + (0.5 - h) * 0.35;
      limbPos(f, w1, _a); CP[6] = _a.x; CP[7] = _a.y; CP[8] = _a.z;
      const n = chain(CP, 3, S.seed + ph * 1.7 + j, BP, 25, 0.28);
      if (n > 1) {
        const ck = camK(cx, cy, cz);
        bolts.poly(BP, n, 0.2, 0.2, STORM[0], STORM[1], STORM[2], 0.3 * ck, 0, camx, camy, camz);
        bolts.poly(BP, n, 0.045, 0.035, STORM[0], STORM[1], STORM[2], 0.95 * ck, 0, camx, camy, camz);
      }
    }
    glow.push(cx, cy, cz, 0, 0, 0, 1.4, 0, 0, STORM[0], STORM[1], STORM[2], 0.1 + 0.03 * Math.sin(tm * 11 + cx), 0.99);
    if (Math.random() < 0.25) sparks(cx + rnd(-0.3, 0.3), cy + rnd(-0.6, 0.5), cz + rnd(-0.3, 0.3), 2, 2.5, STORM, 0.25);
    lightCand(cx, cy, cz, STORM, 7, 2);
  }
  function inHaz(L, x, y, z, depth) {
    if (!L || typeof L.length !== 'number') return false;
    for (let i = 0; i < L.length; i++) {
      const h = L[i]; if (!h || !(x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1)) continue;
      const hy = num(h.y, 0); if (y < hy + 0.35 && y > hy - depth) return true;
    }
    return false;
  }
  // arena hazards (ROUND3.md section 4): burning feet in lava, frost puffs from boots sliding on ice
  function drawHazard(f, S, st, x, y, z, dt) {
    const a = ctx.arena; if (!a || num(st.fly, 0) > 0) return;
    if (inHaz(a.lava, x, y, z, 3)) {
      setDirQ(0, 1, 0);
      for (let w = 2; w < 4; w++) {
        limbPos(f, w, _a);
        fireG.add(mat(_a.x, _a.y + 0.05, _a.z, 0.17, 0.17, 0.17), S.seed + w, 2.6, 0.6, 0.95, 1, 1, 1, 0.85);
      }
      const n = frate(S, 10, 45, dt); P.fire.style(-3, 1.2, 0.03, 0, 1, 1);
      for (let i = 0; i < n; i++) P.fire.emit(x + rnd(-0.35, 0.35), y + 0.05, z + rnd(-0.35, 0.35), rnd(-0.5, 0.5), rnd(1.5, 3.5), rnd(-0.5, 0.5), rnd(0.4, 0.8), rnd(0.03, 0.06), 0.02, 1, rnd(0.55, 0.8), 0.25, 1);
      if (frate(S, 11, 3, dt)) smoke(x, y + 0.4, z, 1, 0.3, SOOT, 0.3, 0.6, 1, 0.8);
      lightCand(x, y + 0.3, z, FIRE, 10, 2);
    } else if (f.b.onGround !== false && inHaz(a.ice, x, y, z, 0.6)) {
      const sp = Math.sqrt(num(f.b.vx, 0) * num(f.b.vx, 0) + num(f.b.vz, 0) * num(f.b.vz, 0));
      if (sp < 1.2) return;
      const n = frate(S, 10, 6 * sp, dt); P.water.style(-0.3, 2.5, 0, 0, 1, 0);
      for (let i = 0; i < n; i++) { limbPos(f, 2 + (i & 1), _a); P.water.emit(_a.x, _a.y + 0.03, _a.z, -num(f.b.vx, 0) * 0.15 + rnd(-0.4, 0.4), rnd(0.3, 0.9), -num(f.b.vz, 0) * 0.15 + rnd(-0.4, 0.4), rnd(0.25, 0.45), rnd(0.05, 0.09), 0.03, 0.8, 0.95, 1, 0.7); }
      if (frate(S, 11, 0.8 * sp, dt)) smoke(x, y + 0.1, z, 1, 0.3, FMIST, 0.3, 0.5, 0.7, 0.2);
      if (frate(S, 12, 0.6 * sp, dt)) decal(D_FROST, x, y, z, 0, 1, 0, 0.5, 1.2, ICE);
    }
  }
  // Thunder Grip / Grip of Judgment and the conducts spark, Lightning Step's flash and afterimage
  function conductFx(x, y, z) {
    flash(x, y, z, 0.3, 1.6, 0.12, BOLTW, 1, 0); flash(x, y, z, 0.5, 2.4, 0.25, STORM, 0.8, 1);
    sparks(x, y, z, 30, 7, STORM, 0.35);
    for (let i = 0; i < 4; i++) arcAdd(A_BOLT, x, y, z, x + rnd(-0.9, 0.9), y + rnd(-1, 0.6), z + rnd(-0.9, 0.9), 0.16, 0.04, STORM, STORM, 1);
    lightCand(x, y, z, STORM, 18, 3);
  }
  function blinkFx(x, y, z) {
    flash(x, y + 1, z, 0.3, 2.2, 0.12, BOLTW, 1, 0); flash(x, y + 1, z, 0.8, 3, 0.3, STORM, 0.8, 1);
    // the afterimage: a standing glow of his height that fades where he was (and where he arrives)
    P.wind.style(0, 0, 0, 0, 1, 0);
    for (let i = 0; i < 4; i++) P.wind.emit(x, y + 0.35 + i * 0.45, z, 0, 0, 0, 0.45, 0.5 - Math.abs(i - 1.5) * 0.08, 0.3, STORM[0], STORM[1] * 0.95, STORM[2] * 0.8, 0.45);
    sparks(x, y + 1, z, 24, 6, STORM, 0.35);
    decal(D_SCAR, x, ground(x, y + 0.5, z), z, 0, 1, 0, 1.4, 3, STORM);
    for (let i = 0; i < 3; i++) arcAdd(A_BOLT, x, y + 1, z, x + rnd(-1.5, 1.5), y + 0.05, z + rnd(-1.5, 1.5), 0.2, 0.05, STORM, STORM, 1);
  }
  // Yama's mirror shell flashes when it hands damage back
  function mirrorFlash(x, z) {
    const fs = ctx.fighters; if (!fs || typeof fs.length !== 'number') return;
    for (let i = 0; i < fs.length; i++) {
      const o = fs[i]; if (!o || !o.b || o.el !== 'shade' || !o.status || !(num(o.status.mirror, 0) > 0)) continue;
      const dx = num(o.b.x, 1e9) - x, dz = num(o.b.z, 1e9) - z; if (dx * dx + dz * dz < 9) getF(o).mfl = tm;
    }
  }
  function drainPulse(x, y, z, x1, y1, z1) {
    const life = 0.4; P.wind.style(0, 0, 0.05, 0, 1, 0);
    for (let i = 0; i < 10; i++) { const ox = rnd(-0.3, 0.3), oy = rnd(-0.4, 0.4), oz = rnd(-0.3, 0.3); P.wind.emit(x + ox, y + oy, z + oz, (x1 - x - ox) / life, (y1 - y - oy) / life, (z1 - z - oz) / life, life, rnd(0.06, 0.1), 0.03, BONE[0], BONE[1], BONE[2], 0.9); }
    flash(x, y, z, 0.2, 0.9, 0.2, WISP, 0.6, 1);
  }

  // ------------------------------------------------------------ round 4 (docs/ROUND4.md sections 2-6, 9)
  // Per-fighter rate slots 16..23 (frate) are this section's. Story moments come from fighter.js's choreography (CH.finA,
  // CH.em_sign, the beat comments there); their lengths from elements.js (finisher.dur, finisher.hit).
  const _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
  const MO = { speed: 0, yaw: 0, t: 1e9 };      // mounts.js update options, reused
  const agx = new Float32Array(6), agy = new Float32Array(6), agz = new Float32Array(6);
  let flOn = false, rainK = 0, rainAcc = 0, skyK = 0, skyX = 0, skyY = 0, skyZ = 0, hookedD = null;
  function sm01(u) { u = u < 0 ? 0 : u > 1 ? 1 : u; return u * u * (3 - 2 * u); }
  function bell(t, a, b, e) { return sm01((t - a) / e) * (1 - sm01((t - b) / e)); }
  function crossed(S, t) { return S.fp < t && S.fc >= t; }
  function chestOf(f, out) { if (typeof f.chestPos === 'function') { f.chestPos(out); if (Number.isFinite(out.x + out.y + out.z)) return out; } return out.set(f.b.x, f.b.y + 1.2, f.b.z); }
  function headOf(f, out) { if (typeof f.headPos === 'function') { f.headPos(out); if (Number.isFinite(out.x + out.y + out.z)) return out; } return out.set(f.b.x, f.b.y + 1.7, f.b.z); }
  // the neck bone itself (fighter.js neckPos), so a noose sits on the real neck every frame; else just under the head
  const _nk = new THREE.Vector3();
  function neckOf(f, out) { const m = f && f.model; if (m && typeof m.neckPos === 'function') { m.neckPos(out); if (Number.isFinite(out.x + out.y + out.z)) return out; } headOf(f, out); out.y -= 0.15; return out; }
  // the arena's loose debris (destruct.js): blasts, twisters and the realm's answer shove it (cosmetic, never synced)
  function push(x, y, z, r, power, up) { const D = ctx.arena && ctx.arena.destruct; if (D && typeof D.impulse === 'function' && Number.isFinite(x + y + z)) D.impulse(x, y, z, r, power, up); }
  // a rope (or stream) from a to b sagging by sag in the middle, n points into BP
  function ropePts(ax, ay, az, bx, by, bz, n, sag, wav) {
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), w = Math.sin(u * 9 - tm * 10) * wav * Math.sin(u * Math.PI), j = i * 3;
      BP[j] = ax + (bx - ax) * u + w; BP[j + 1] = ay + (by - ay) * u - sag * 4 * u * (1 - u) + w * 0.6; BP[j + 2] = az + (bz - az) * u - w;
    }
  }

  // ---- per fighter: beats, the dissolve of a finished deva, wrath, finishers, emotes, the Flurry
  function r4Fighter(f, S, st, C, x, y, z, cx, cy, cz, yaw, alive, dt) {
    const a = typeof f.act === 'string' ? f.act : '', t = num(f.at, 0);
    if (a !== S.ract || t < S.fc) { S.ract = a; S.fp = -1; } else S.fp = S.fc;
    S.fc = t;
    if (st && (a === 'finV' || num(st.finv, 0) > 0)) {      // from the knock-out on, the finished deva dissolves in the finisher's element
      const ae = FKS[f.fk | 0] || 'fire';
      if (t >= finHit(ae) - 0.05 && S.dissT < tm - 3) { S.dissT = tm; S.dissE = ae; }
    }
    if (tm - S.dissT < 1.8) dissolve(f, S, x, y, z, dt);
    if (!alive || !st) { S.rk = 0; return; }
    const rg = num(st.rage, 0) > 0 ? 1 : 0;
    S.rk += (rg - S.rk) * Math.min(1, dt * (rg ? 3 : 1.5));
    if (S.rk > 0.01) drawRage(f, S, C, x, y, z, cx, cy, cz, yaw, dt);
    if (a === 'finA' || num(st.fin, 0) > 0) drawFin(f, S, x, y, z, yaw, t, dt);
    else if (a.startsWith('em_')) drawEmote(f, S, C, a, x, y, z, yaw, t, dt);
    if (a === 'flurry' || tm - S.ai[((S.aiH + 7) % 8) * 4 + 3] < 0.25) afterImages(f, S, C, yaw, dt);
  }
  // the Flurry: each blow leaves an after-image of the fist that hangs a moment (a fan of fists, not one blur)
  function afterImages(f, S, C, yaw, dt) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    if (f.act === 'flurry') {
      S.aiT += dt;
      if (S.aiT >= 0.045) { S.aiT = 0; limbPos(f, S.aiH & 1, _c); const j = (S.aiH % 8) * 4; S.ai[j] = _c.x; S.ai[j + 1] = _c.y; S.ai[j + 2] = _c.z; S.ai[j + 3] = tm; S.aiH++; }
    }
    for (let i = 0; i < 8; i++) {
      const j = i * 4, age = tm - S.ai[j + 3]; if (age < 0 || age > 0.22) continue;
      const u = age / 0.22, ax = S.ai[j] + fx * 0.3 * u, ay = S.ai[j + 1], az = S.ai[j + 2] + fz * 0.3 * u;
      glow.push(ax, ay, az, fx * 6, 0, fz * 6, 0.2 + 0.12 * u, 0.04, 0, C[0] * 0.6 + 0.4, C[1] * 0.6 + 0.4, C[2] * 0.6 + 0.4, 0.6 * (1 - u), 0.99);
      glow.push(ax, ay, az, 0, 0, 0, 0.45, 0, 0, C[0], C[1], C[2], 0.22 * (1 - u), 0.99);
    }
  }
  // a finished deva falls as light, embers, water, dust or shadow: the finisher's own element (no blood)
  function dissolve(f, S, x, y, z, dt) {
    const u = (tm - S.dissT) / 1.8, el = S.dissE, n = frate(S, 16, 110 * (1 - u * 0.7), dt);
    chestOf(f, _c);
    const gy = ground(x, y + 0.5, z), lo = Math.max(gy, Math.min(y, _c.y - 0.9)), hi = Math.max(lo + 0.3, _c.y + 0.55 - u * 0.5);
    for (let i = 0; i < n; i++) {
      const px = _c.x + rnd(-0.38, 0.38), py = rnd(lo, hi), pz = _c.z + rnd(-0.38, 0.38);
      if (el === 'fire') { P.fire.style(-2.5, 1.2, 0.03, 5, 1, 1); P.fire.emit(px, py, pz, rnd(-1, 1), rnd(1.5, 3.5), rnd(-1, 1), rnd(0.6, 1.3), rnd(0.03, 0.06), 0.01, 1, rnd(0.55, 0.85), 0.3, 1); }
      else if (el === 'water') { P.water.style(9, 0.5, 0.03, 7, 0, 0); P.water.emit(px, py, pz, rnd(-0.6, 0.6), rnd(-1, 0.6), rnd(-0.6, 0.6), rnd(0.5, 0.9), rnd(0.04, 0.08), 0.02, 0.5, 0.8, 1, 0.9); }
      else if (el === 'earth') { const c = rnd(0.3, 0.5); P.earth.style(5, 0.6, 0.01, 0, 0, 0); P.earth.emit(px, py, pz, rnd(-0.4, 0.4), rnd(-0.6, 0.3), rnd(-0.4, 0.4), rnd(0.6, 1.1), rnd(0.04, 0.09), 0.03, c * 1.1, c * 0.95, c * 0.75, 1); }
      else if (el === 'wind') { P.wind.style(-0.5, 0.8, 0.03, 0, 1, 0); P.wind.emit(px, py, pz, rnd(0.8, 3), rnd(0.5, 2), rnd(-1, 1), rnd(0.6, 1.1), rnd(0.03, 0.06), 0.01, FEATH[0], FEATH[1], FEATH[2], 0.85); }
      else if (el === 'storm') { P.wind.style(2, 2, 0.03, 5, 1, 0); P.wind.emit(px, py, pz, rnd(-2, 2), rnd(0, 2.5), rnd(-2, 2), rnd(0.2, 0.45), rnd(0.03, 0.05), 0.01, 1, 0.9, 0.55, 1); }
      else { const B = i % 2 ? BONE : SOUL; P.wind.style(-0.6, 1, 0.02, 0, 1, 0); P.wind.emit(px, py, pz, rnd(-0.3, 0.3), rnd(0.8, 1.6), rnd(-0.3, 0.3), rnd(0.7, 1.2), rnd(0.03, 0.05), 0.012, B[0], B[1], B[2], 0.9); }
    }
    const m = frate(S, 17, 10 * (1 - u), dt);
    if (m) {
      if (el === 'fire') smoke(_c.x, hi, _c.z, m, 0.4, SOOT, 0.35, 0.7, 1.4, 1);
      else if (el === 'water') smoke(_c.x, lo + 0.3, _c.z, m, 0.5, MIST, 0.35, 0.8, 1, 0.4);
      else if (el === 'earth') smoke(_c.x, lo + 0.2, _c.z, m, 0.6, DUSTC, 0.5, 0.9, 1.2, 0.2);
      else if (el === 'shade') wisps(_c.x, lo + 0.2, _c.z, m, 0.5, DARKV, 0.6, 0.7, 1, 0.6);
      else if (el === 'storm') zap(_c.x, _c.y, _c.z, _c.x + rnd(-0.8, 0.8), gy + 0.05, _c.z + rnd(-0.8, 0.8), S.seed + bph, 0.03, STORM, 0.7 * (1 - u), 0, 9);
    }
    const L = elc(el); lightCand(_c.x, _c.y, _c.z, L, 9 * (1 - u), 2);
  }

  // ---- wrath: the standing aura (large, alive, readable across the realm, the fighter still clear inside it)
  // behind(): 1 behind the raging deva as the eye sees him .. -1 between him and the eye (an orb or stone in front of his body is
  // lowered or faded); rgBx/rgBz: the unit direction from the camera to him, set in drawRage
  let rgBx = 0, rgBz = 0;
  function behind(ox, oz, r) { return (ox * rgBx + oz * rgBz) / r; }
  function drawRage(f, S, C, x, y, z, cx, cy, cz, yaw, dt) {
    // the caster's own view stays clear: his own sheath and body glow are a third as strong (the camera sits just behind him)
    const own = f === ctx.me ? 0.35 : 1;
    headOf(f, _c); const hx = _c.x, hy = _c.y, hz = _c.z;
    // r6 final: what lies over his body fades for every viewer near him, not only within 5 m of the chest: from full at 8 m from his
    // face to 35% at 2 m (the play camera sits 3.5 m behind, a foe at blade range 2-4 m), so face, cloth and armour read through it
    const vk = hasCam ? clamp((Math.hypot(hx - camx, hy - camy, hz - camz) - 2) / 6, 0.35, 1) : 1;
    const k = S.rk, el = f.el, gy = ground(x, y + 0.2, z), ck = Math.min(camK(cx, cy, cz), vk) * own, pulse = 0.85 + 0.15 * Math.sin(tm * 5 + S.seed), fx = Math.sin(yaw), fz = Math.cos(yaw);
    // the great mandala turning under the deva, and a column of the element's light rising far over him
    _q.setFromAxisAngle(AY, tm * 0.6 + S.seed);
    decals.add(mat(x, gy + 0.05, z, 2.6, 1, 2.6), D_MANDALA, 0, 0.75 * k, S.seed, C[0], C[1], C[2], 0);
    // far away the column grows and brightens so a raging deva is a beacon across the realm (near, it stays a soft light)
    const far = hasCam ? clamp((Math.hypot(x - camx, y - camy, z - camz) - 12) / 26, 0, 1) : 0, fs = 1 + 0.9 * far, fa = 1 + 2.2 * far;
    // the soft discs sit a metre behind him as the eye sees him, so the depth test puts his body in front of them (not a pale shape in a bright disc)
    let bx = 0, bz = 0; if (hasCam) { const dx = x - camx, dz = z - camz, dl = Math.hypot(dx, dz); if (dl > 1e-3) { bx = dx / dl; bz = dz / dl; } }
    // the column's lowest glow (1.3 m wide) reached down over his face: it starts behind him too (r6 final)
    for (let i = 0; i < 5; i++) glow.push(x + bx * 0.8, y + 2.6 + i * 3.2 * fs, z + bz * 0.8, 0, 0, 0, (1.3 + i * 0.25) * fs, 0, 0, C[0], C[1], C[2], Math.min(0.45, (0.16 - i * 0.022) * fa) * k * pulse * own, 0.99);
    rgBx = bx; rgBz = bz;
    if (far > 0.01) glow.push(x + bx * 1.2, y + 1.1, z + bz * 1.2, 0, 0, 0, 2.6 * fs, 0, 0, C[0], C[1], C[2], 0.3 * far * k * pulse, 0.99);
    glow.push(cx + bx, cy, cz + bz, 0, 0, 0, 3.4, 0, 0, C[0], C[1], C[2], 0.1 * k * ck * pulse, 0.99);
    lightCand(x, y + 3.5, z, C, 4 * k, 3);      // well over his head (a light at his chest burnt the skin white); r6 final: 7 -> 4, it still lit his face flat
    const n = frate(S, 18, 45 * k, dt);
    _q.identity();
    if (el === 'fire') {        // a sheath of flame, a crown of flame, embers streaming up
      flames.add(mat(x, y, z, 0.78, 2.5 * k, 0.78), S.seed + 2, 1, 7, 1, 1, 1, 1, 0.2 * k * ck);
      flames.add(mat(hx, hy + 0.26, hz, 0.19, 0.55 * k, 0.19), S.seed + 9, 1, 4, 1, 1, 1, 1, 0.3 * k * ck / own);      // the crown rises from the brow, not from the mouth
      heatCand(x, y + 1.6, z, 1.4, 0.7 * k, 0);
      P.fire.style(-3.5, 1.2, 0.03, 5, 1, 1);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.fire.emit(x + Math.cos(t) * 0.7, y + rnd(0.1, 2.2), z + Math.sin(t) * 0.7, Math.cos(t) * 0.4, rnd(2, 4), Math.sin(t) * 0.4, rnd(0.5, 1), rnd(0.03, 0.06), 0.01, 1, 0.75, 0.4, 1); }
    } else if (el === 'water') {      // two streams of water circling him like makaras, at two heights, mist at the feet
      for (let j = 0; j < 2; j++) for (let i = 0; i < 6; i++) {
        // r6 final: the upper stream ran at face height (1.6 m) and both crossed his body: now at waist and chest, wider, and the
        // orbs passing between him and the eye fade, so the streams read round him and not over him
        const a = tm * (2.2 + j * 0.6) * (j ? -1 : 1) - i * 0.28 * (j ? -1 : 1) + j * 2, rr = 1.15 + 0.12 * j, s = (0.17 - i * 0.022) * k, ox = Math.cos(a) * rr, oz = Math.sin(a) * rr, w = behind(ox, oz, rr);
        waterG.add(mat(x + ox, y + 0.6 + j * 0.62 + Math.sin(a * 2 + j) * 0.1, z + oz, s, s, s), S.seed + i, 1, 0, 0, 1, 1, 1, 0.85 * k * clamp(0.6 + 0.6 * w, 0.2, 1) * (w < 0 ? Math.max(vk, 0.5) : 1));
      }
      P.water.style(-0.8, 1, 0, 7, 0, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU; P.water.emit(x + Math.cos(t) * 0.8, y + rnd(0, 0.4), z + Math.sin(t) * 0.8, 0, rnd(0.8, 1.8), 0, rnd(0.6, 1.1), rnd(0.03, 0.06), 0.02, 0.55, 0.85, 1, 0.8); }
      if (frate(S, 19, 4 * k, dt)) smoke(x, gy + 0.15, z, 1, 0.8, MIST, 0.3, 0.9, 1, 0.3);
    } else if (el === 'earth') {      // stones orbiting her, dust at her feet, leaves and blossoms of the flowering vines
      for (let i = 0; i < 6; i++) {
        // r6 final: stones passing in front of her dip to knee height and shrink (they hid her torso); behind and beside her they ride high
        const a = tm * 1.4 + i * 1.047, rr = 1.3 + 0.1 * Math.sin(tm + i), ox = Math.cos(a) * rr, oz = Math.sin(a) * rr, fr = sm01(-behind(ox, oz, rr) / 0.6), s = (0.13 + 0.04 * (i % 3)) * k * (1 - 0.35 * fr);
        _ax.set(0.3, 1, 0.2).normalize(); _q.setFromAxisAngle(_ax, tm * 2 + i);
        rocks.add(mat(x + ox, y + 1.05 + Math.sin(tm * 1.7 + i * 2) * 0.45 * (1 - fr) - 0.65 * fr, z + oz, s, s, s), 0.1, S.seed + i, 0, 0, 1, 1, 1, 1);
      }
      if (n) { smoke(x, gy + 0.1, z, 1, 0.8, DUSTC, 0.3, 0.7, 0.9, 0.5); leaves(x, y + 0.4, z, Math.min(n, 2), 0.9, 1.6, 2.5); }
      if (frate(S, 19, 3 * k, dt)) { P.earth.style(-0.3, 0.6, 0, 0, 0, 0); P.earth.emit(x + rnd(-0.8, 0.8), y + rnd(0.8, 1.8), z + rnd(-0.8, 0.8), 0, 0.3, 0, 1.4, 0.06, 0.04, PETAL[0], PETAL[1], PETAL[2], 1); }
    } else if (el === 'wind') {       // a sheath of turning air, ribbons of wind, feathers
      // r6 final: the veil's near half lay over him (body brightness 68 -> 158): a wider, fainter veil, the chest ring lower and the
      // feather ring above his crown, not across his eyes; the heat shimmer that smeared his cloth is halved
      funnels.add(mat(x, y, z, 1.15, 2.8, 1.15), S.seed, 9, 0.7, 0, WIND[0], WIND[1], WIND[2], 0.07 * k * ck);
      ringAt(x, y + 0.55, z, 1.15, 0.25, WIND, 0.3 * k * ck, tm * 7 + S.seed, 0.15, 0); ringAt(x, y + 2.3, z, 0.8, 0.2, FEATH, 0.28 * k * Math.max(ck, 0.6 * own), -tm * 9, 0, 0.15);
      heatCand(x, y + 1.2, z, 1.4, 0.25 * k, 1);
      P.wind.style(-0.3, 1.2, 0.02, 0, 0.6, 0);
      for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); P.wind.emit(x + c * 1.25, y + rnd(0.1, 2.4), z + s * 1.25, -s * 4, rnd(0.2, 1), c * 4, rnd(0.5, 0.9), rnd(0.035, 0.06), 0.03, FEATH[0], FEATH[1], FEATH[2], 0.5); }      // r6 final: fainter feathers (0.8): a stream of them crossed his face
    } else if (el === 'storm') {      // arcs crawling over him, small clouds about the head lit from inside
      // r6 final: the arcs crawled across his face; now they start at his back and arc out to the sides and the ground below the chest
      for (let i = 0; i < 2; i++) { const sd = i ? 1 : -1, sx = -bz * sd, sz = bx * sd;
        zap(cx + bx * 0.3 + sx * brnd(0.15, 0.4, S.seed + i), cy + brnd(-0.7, 0.2, S.seed + 2 + i), cz + bz * 0.3 + sz * brnd(0.15, 0.4, S.seed + 4 + i), cx + sx * brnd(0.6, 1.0, S.seed + 6 + i) + bx * 0.2, y + brnd(0.05, 1.0, S.seed + 8 + i), cz + sz * brnd(0.6, 1.0, S.seed + 9 + i) + bz * 0.2, S.seed + i * 3 + bph, 0.03, STORM, 0.7 * k * ck, 0, 9); }
      for (let i = 0; i < 3; i++) { const a = tm * 0.8 + i * 2.1; clouds.add(mat(hx + Math.cos(a) * 0.6, hy + 0.58 + 0.08 * Math.sin(tm * 2 + i), hz + Math.sin(a) * 0.6, 0.32 * k, 0.2 * k, 0.32 * k), S.seed + i, 0, brnd(0, 1, S.seed + i) > 0.8 ? 0.8 : 0.1, 4, STORM[0], STORM[1], STORM[2], 0.9 * k * Math.max(ck, 0.5)); }      // r6 final: a hand higher; seen from the play camera they lay over his head
      if (n) sparks(x + rnd(-0.5, 0.5), y + rnd(0.3, 1.8), z + rnd(-0.5, 0.5), Math.min(n, 3), 2.5, STORM, 0.3);
    } else if (el === 'shade') {      // dark flame about him, crimson eyes, shadow rising
      flames.add(mat(x, y, z, 0.85, 2.4 * k, 0.85), S.seed + 2, 1, 6, 2, 1, 1, 1, 0.3 * k * ck);      // was 0.75, then 0.42: the sheath hid his face and armour (r6); ck now fades it for every viewer within 8 m
      for (let s = -1; s <= 1; s += 2) glow.push(hx + fx * 0.12 + fz * 0.035 * s, hy + 0.03, hz + fz * 0.12 - fx * 0.035 * s, 0, 0, 0, 0.07, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.95 * k, 0.99);
      if (n) { wisps(x, y + 0.2, z, Math.min(n, 2), 0.7, DARKV, 0.55, 0.7, 0.9, 0.8); motes(x, y, z, Math.min(n, 2), 0.8, CRIMSON, 1.2, 0.8); }
    }
  }
  // the awakening (rage): a shock ring racing out, and once a column of the element, a mandala and a blast
  function drawAwaken(R, k, dt) {
    const el = R.el, C = elc(el), x = R.x, z = R.z, gy = R.gy, rr = clamp(R.r, 0.3, 12), u = clamp(R.age / Math.max(0.05, R.life), 0, 1), a = k * (1 - u * 0.5);
    if (R.isNew) {
      const me = !!(ctx.me && R.owner === ctx.me.id), o = txAdd(X_AWAKE, x, gy, z, 1.4, 16, 1.3); o.e = el; o.me = me;
      decal(D_MANDALA, x, gy, z, 0, 1, 0, 4.2, 2.2, C);
      decal(el === 'fire' ? D_SCORCH : el === 'water' ? D_SPLASH : el === 'earth' ? D_CRACK : el === 'storm' ? D_SCAR : el === 'shade' ? D_SHADOW : D_SWIRL, x, gy, z, 0, 1, 0, 3.5, 4, C);
      if (el === 'storm') dl[(dli + ND - 1) % ND].t = 1.6;      // the scar starts part-cooled: its white-hot heart lies under his feet and bloomed over his legs
      flash(x, gy + 1.2, z, 0.6, 6, 0.3, WHITE, me ? 0.15 : 0.5, 0); flash(x, gy + 1, z, 1.5, 14, 0.6, C, me ? 0.4 : 0.9, 1);      // the white burst soft enough that his face reads through it
      burst(el, x, gy + 1, z, 70, 12, 0, 0.3, 0, 0.3, 1.6); shakeAt(x, gy, z, 0.7); push(x, gy + 0.5, z, 9, 16, 7);
    }
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(x, gy + 0.05, z, rr * 1.05, 1, rr * 1.05), D_RING, clamp(rr / 7, 0, 1), a, R.seed, C[0], C[1], C[2], 0);
    ringAt(x, gy + 0.5, z, rr, 0.6, C, 0.5 * a, tm * 3 + R.seed, 0, 0);      // while the ring is small it wraps his legs: kept below white
    ringAt(x, gy + 1.2, z, rr * 0.92, 0.4, WHITE, 0.18 * a, -tm * 2 + R.seed, 0, 0);
    heatCand(x, gy + 1, z, rr, 0.8 * a, el === 'fire' ? 0 : 1);
    lightCand(x, gy + 3.4, z, C, 18 * a, 8);      // above the head, not in his chest: a light inside the body burns him white
    if (el === 'storm') radialArcs(x, gy, z, rr, 6, R.seed, a * 0.6, 0.06);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 120, dt);
    for (let i = 0; i < n; i++) { const t = Math.random() * TAU, c = Math.cos(t), s = Math.sin(t); burst(el, x + c * rr, gy + 0.3, z + s * rr, 1, 5, c, 0.4, s, 1.2, 1.2); }
  }
  // the column of the awakening (tx pool, e = element), up for a second
  function txAwake(o, u, fresh, dt) {
    const el = o.e, C = elc(el), x = o.x, y = o.y, z = o.z, up = sm01(u / 0.15), dn = 1 - sm01((u - 0.65) / 0.35), H = o.h * up, a = up * dn, rad = o.r * (0.7 + 0.3 * dn);
    const ck = camKSeg(x, z, x, z, y, H, rad) * (o.me ? 0.35 : 1), ka = a * ck;      // the caster's own column: a third, so he still sees
    // the column's soft glow sits behind him as the eye sees him (the depth test keeps his body in front of it, not veiled by it)
    let bx = 0, bz = 0; if (hasCam) { const dx = x - camx, dz = z - camz, dl = Math.hypot(dx, dz); if (dl > 1e-3) { bx = dx / dl * 1.2; bz = dz / dl * 1.2; } }
    for (let i = 0; i < 6; i++) glow.push(x + bx, y + H * (i + 0.5) / 6, z + bz, 0, 0, 0, rad * 2.2, 0, 0, C[0], C[1], C[2], 0.2 * ka, 0.99);
    _q.identity();
    if (el === 'fire') { flames.add(mat(x, y, z, rad, H, rad), o.seed, 1, 6, 1, 1, 1, 1, 0.55 * ka); flames.add(mat(x, y, z, rad * 0.6, H * 1.05, rad * 0.6), o.seed + 3, 1, 4, 1, 1, 1, 1, 0.35 * ka); /* the inner column wraps his body: thinner, so he shows through */ funnels.add(mat(x, y, z, rad * 1.2, H * 0.6, rad * 1.2), o.seed, 6, 0.5, 1, 1, 1, 1, 0.5 * ka); }
    else if (el === 'water') { columnsW.add(mat(x, y, z, rad * 0.75, H, rad * 0.75), o.seed, 1, 0, 1, 1, 1, 1, a); funnels.add(mat(x, y, z, rad * 1.3, H * 0.7, rad * 1.3), o.seed, 8, 0.6, 3, WATER[0], WATER[1], WATER[2], 0.5 * ka); }
    else if (el === 'earth') {
      for (let i = 0; i < 10; i++) { const t = i * 0.628 + u * 6, h = (i / 10) * H; _ax.set(0.3, 1, 0.2).normalize(); _q.setFromAxisAngle(_ax, t * 2); rocks.add(mat(x + Math.cos(t) * rad, y + h, z + Math.sin(t) * rad, 0.35 * a, 0.35 * a, 0.35 * a), 0.2, o.seed + i, 0, 0, 1, 1, 1, 1); }
      _q.identity(); funnels.add(mat(x, y, z, rad * 1.2, H * 0.6, rad * 1.2), o.seed, 5, 0.6, 2, DUSTC[0], DUSTC[1], DUSTC[2], 0.6 * ka);
    }
    else if (el === 'wind') { funnels.add(mat(x, y, z, rad * 1.3, H, rad * 1.3), o.seed, 14, 0.4, 0, WIND[0], WIND[1], WIND[2], 0.4 * ka); funnels.add(mat(x, y, z, rad * 0.8, H * 0.9, rad * 0.8), o.seed + 2, -10, 0.6, 0, 1, 1, 1, 0.18 * ka); }
    else if (el === 'storm') { if (u < 0.6) zap(x, y + H + 6, z, x + brnd(-0.3, 0.3, o.seed), y + 1, z + brnd(-0.3, 0.3, o.seed + 1), o.seed + bph, 0.16, STORM, ka, 2, 33); orbs.add(mat(x, y + 1.2, z, rad * 0.8, rad * 1.1, rad * 0.8), o.seed, 0.4, 0.5 * dn, 0, STORM[0], STORM[1], STORM[2], 0.35 * ka); }      // the orb wraps his body: kept thin
    else if (el === 'shade') { flames.add(mat(x, y, z, rad, H * 0.7, rad), o.seed, 1, 6, 2, 1, 1, 1, 0.9 * a * (o.me ? 0.4 : 1)); for (let i = 0; i < 4; i++) glow.push(x, y + H * (i + 0.5) / 4, z, 0, 0, 0, rad * 1.4, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.12 * ka, 0.99); }
    lightCand(x, y + Math.min(H, 5), z, C, 34 * a, 10);      // high and moderate: the realm lights up, the deva's face is not burnt white
    if (fresh) heatCand(x, y + 3, z, rad * 2, 1, el === 'fire' ? 0 : 1);
  }

  // ---- the realm answers (docs/ROUND4.md section 3): fire leans to Agni, rain falls for Varuna, the sky darkens for Indra,
  // rubble stirs for Bhumi, the air throws debris for Vayu, the ground darkens for Yama
  function wrathWorld(dt) {
    const fs = ctx.fighters, A = ctx.arena; let na = 0, rain = 0, sky = 0;
    if (fs && typeof fs.length === 'number') for (let i = 0; i < fs.length; i++) {
      const f = fs[i]; if (!f || !f.b || !f.status || f.alive === false || !(num(f.status.rage, 0) > 0) || !Number.isFinite(f.b.x + f.b.y + f.b.z)) continue;
      const el = f.el, x = f.b.x, y = f.b.y, z = f.b.z;
      if (el === 'fire') { if (na < 6) { agx[na] = x; agy[na] = y; agz[na] = z; na++; } }
      else if (el === 'water') { rain = 1; churn(A, x, z, dt); }
      else if (el === 'storm') { sky = 1; skyX = x; skyY = y; skyZ = z; }
      else if (el === 'earth') stirRubble(A, x, y, z, dt);
      else if (el === 'wind') { if (Math.random() < dt * 3) push(x + rnd(-6, 6), y + 0.5, z + rnd(-6, 6), 4, 6, 7); if (Math.random() < dt * 5) { const px = x + rnd(-5, 5), pz = z + rnd(-5, 5); leaves(px, ground(px, y + 1, pz) + 0.2, pz, 2, 1, 2, 6); } }
      else if (el === 'shade') shadeGround(x, y, z, dt);
    }
    leanFlames(A, na, dt);
    rainK += (rain - rainK) * Math.min(1, dt * 1.5); skyK += (sky - skyK) * Math.min(1, dt * 1.2);
    if (rainK > 0.02) realmRain(dt);
    if (skyK > 0.02) skyDeck(dt);
  }
  // every arena flame within 40 m of a raging Agni burns taller and leans toward him (arena.flames k and lean, which the
  // arena draws: flames.js F.set through arena.flameSet or arena.flamesF when given, and the records themselves); a flame a
  // serpent leapt from dims for wrath.dim seconds. Back to the arena's own strength when the wrath ends.
  function leanFlames(A, na, dt) {
    const L = A && A.flames; if (!L || typeof L.length !== 'number') return;
    let dim = false; for (let i = 0; i < L.length; i++) { const s = L[i]; if (s && s._dim > tm) { dim = true; break; } }
    if (!na && !dim && !flOn) return;
    flOn = na > 0 || dim;
    const set = typeof A.flameSet === 'function' ? A.flameSet : null, F = !set && A.flamesF && typeof A.flamesF.set === 'function' ? A.flamesF : null;
    for (let i = 0; i < L.length; i++) {
      const s = L[i]; if (!s || !Number.isFinite(s.x + s.y + s.z)) continue;
      if (s._k0 === undefined) s._k0 = Number.isFinite(s.k) ? s.k : 1;
      let k = s._k0, lx = 0, lz = 0, bd = 1e9, bj = -1;
      for (let j = 0; j < na; j++) { const dx = agx[j] - s.x, dz = agz[j] - s.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; bj = j; } }
      if (bj >= 0 && bd < 1600) { const d = Math.sqrt(bd) || 1, w = Math.sqrt(1 - d / 40); k = Math.min(1.5, k * (1 + 0.55 * w) + 0.15 * w); lx = (agx[bj] - s.x) / d * 0.85 * w; lz = (agz[bj] - s.z) / d * 0.85 * w; }
      if (s._dim > tm) k *= 0.15;
      if (Math.abs(k - num(s.k, 0)) + Math.abs(lx - num(s.lx, 0)) + Math.abs(lz - num(s.lz, 0)) < 1e-3) continue;
      s.k = k; s.lx = lx; s.lz = lz;
      const idx = Number.isInteger(s.i) ? s.i : i;
      if (set) set(idx, k, lx, lz); else if (F) F.set(idx, k, lx, lz);
    }
    if (!na) return;
    // embers drawn out of the nearest fires toward him: the realm's fire answering its lord
    let m = 0; P.fire.style(-0.5, 0.2, 0.03, 5, 1, 1);
    for (let i = 0; i < L.length && m < 5; i++) {
      const s = L[i]; if (!s || !Number.isFinite(s.x + s.y + s.z)) continue;
      const dx = agx[0] - s.x, dy = agy[0] + 1.3 - s.y, dz = agz[0] - s.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d > 22 || d < 1.5) continue;
      m++; if (Math.random() > dt * 14) continue;
      const life = d / 9; P.fire.emit(s.x, s.y + 0.2, s.z, dx / life, dy / life + 1, dz / life, life, rnd(0.04, 0.07), 0.02, 1, 0.7, 0.35, 1);
    }
  }
  function dimFlame(x, y, z) {
    const L = ctx.arena && ctx.arena.flames; if (!L || typeof L.length !== 'number') return;
    let best = null, bd = 9;
    for (let i = 0; i < L.length; i++) { const s = L[i]; if (!s) continue; const dx = s.x - x, dy = s.y - y, dz = s.z - z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = s; } }
    const W = GAME_EL.fire && GAME_EL.fire.wrath;
    if (best) best._dim = tm + (W && W.dim > 0 ? W.dim : 2);
  }
  // the realm's pools churn while Varuna rages (arena.water rects within his wrath's reach)
  function churn(A, x, z, dt) {
    const W = A && A.water, src = (GAME_EL.water && GAME_EL.water.wrath && GAME_EL.water.wrath.src) || 45; if (!W || typeof W.length !== 'number') return;
    for (let i = 0; i < W.length; i++) {
      const w = W[i]; if (!w || !Number.isFinite(w.x0 + w.x1 + w.z0 + w.z1)) continue;
      const qx = clamp(x, w.x0, w.x1), qz = clamp(z, w.z0, w.z1); if ((qx - x) * (qx - x) + (qz - z) * (qz - z) > src * src) continue;
      const area = Math.min(400, (w.x1 - w.x0) * (w.z1 - w.z0)), y = num(w.y, 0);
      if (Math.random() < dt * (3 + area * 0.25)) {
        const px = rnd(w.x0, w.x1), pz = rnd(w.z0, w.z1);
        decal(D_RING, px, y, pz, 0, 1, 0, rnd(0.4, 1.1), 0.8, RIPC);
        P.water.style(12, 0.5, 0.03, 7, 0, 0);
        for (let j = 0; j < 6; j++) P.water.emit(px, y + 0.05, pz, rnd(-1.5, 1.5), rnd(1.5, 3.5), rnd(-1.5, 1.5), rnd(0.4, 0.7), rnd(0.05, 0.1), 0.02, 0.6, 0.85, 1, 0.85);
      }
      if (Math.random() < dt * (1 + area * 0.05)) smoke(rnd(w.x0, w.x1), y + 0.2, rnd(w.z0, w.z1), 1, 0.6, MIST, 0.25, 1, 1.2, 0.3);
    }
  }
  // the rubble of broken things stirs and jumps for Bhumi (destruct.rubble piles near her)
  function stirRubble(A, x, y, z, dt) {
    const D = A && A.destruct, Rb = D && D.rubble, src = (GAME_EL.earth && GAME_EL.earth.wrath && GAME_EL.earth.wrath.src) || 25;
    if (Rb && typeof Rb.length === 'number') for (let i = 0; i < Rb.length; i++) {
      const p = Rb[i]; if (!p || !Number.isFinite(p.x + p.y + p.z)) continue;
      const dx = p.x - x, dz = p.z - z; if (dx * dx + dz * dz > src * src) continue;
      if (Math.random() < dt * 2) { push(p.x, p.y + 0.2, p.z, 2, 3, 4); smoke(p.x, p.y + 0.2, p.z, 2, 0.8, DUSTC, 0.35, 0.8, 1, 0.5); }
      if (Math.random() < dt * 8) { const c = rnd(0.3, 0.5); P.earth.style(14, 0.4, 0.01, 0, 0, 0); P.earth.emit(p.x + rnd(-0.8, 0.8), p.y + 0.1, p.z + rnd(-0.8, 0.8), rnd(-0.5, 0.5), rnd(2, 4), rnd(-0.5, 0.5), 0.6, rnd(0.05, 0.1), 0.04, c * 1.1, c * 0.95, c * 0.75, 1); }
    }
    if (Math.random() < dt * 4) { const t = Math.random() * TAU, px = x + Math.cos(t) * rnd(2, 6), pz = z + Math.sin(t) * rnd(2, 6), g = ground(px, y + 1, pz); P.earth.style(16, 0.4, 0.01, 0, 0, 0); for (let j = 0; j < 4; j++) { const c = rnd(0.3, 0.5); P.earth.emit(px, g + 0.05, pz, rnd(-0.6, 0.6), rnd(2, 4), rnd(-0.6, 0.6), 0.5, rnd(0.05, 0.09), 0.03, c * 1.1, c * 0.95, c * 0.75, 1); } }
  }
  // the ground darkens round Yama in wrath, and the dead stir under it (crimson motes rising)
  function shadeGround(x, y, z, dt) {
    const g = ground(x, y + 0.2, z);
    _q.setFromAxisAngle(AY, tm * 0.2); decals.add(mat(x, g + 0.042, z, 3.4, 1, 3.4), D_SHADOW, 0, 0.7, 3.3, SHADE[0], SHADE[1], SHADE[2], 0);
    if (Math.random() < dt * 6) { const t = Math.random() * TAU, rr = rnd(1, 6); wisps(x + Math.cos(t) * rr, g + 0.1, z + Math.sin(t) * rr, 1, 0.4, DARKV, 0.5, 0.7, 1.1, 0.8); }
    if (Math.random() < dt * 8) { const t = Math.random() * TAU, rr = rnd(1, 6); motes(x + Math.cos(t) * rr, g, z + Math.sin(t) * rr, 2, 0.3, CRIMSON, 1, 0.8); }
  }
  // Varuna's rain over the whole realm: streaks round the lens, rings where it lands
  function realmRain(dt) {
    rainAcc += 320 * rainK * dt; let n = Math.floor(rainAcc); rainAcc -= n; if (n > 40) n = 40;
    P.water.style(0, 0, 0.035, 0, 0.5, 0);
    for (let i = 0; i < n; i++) P.water.emit(camx + rnd(-16, 16), camy + rnd(5, 12), camz + rnd(-16, 16), 1.5, -26, 0.5, 0.6, 0.025, 0.02, 0.62, 0.78, 0.95, 0.5 * rainK);
    if (Math.random() < dt * 14 * rainK) { const px = camx + rnd(-8, 8), pz = camz + rnd(-8, 8), g = groundBelow(px, camy, pz); if (Number.isFinite(g)) decal(D_RING, px, g, pz, 0, 1, 0, rnd(0.15, 0.3), 0.4, RIPC); }
  }
  // Indra in wrath: a deck of dark cloud over him, lit from inside, and bolts falling far off
  function skyDeck(dt) {
    const k = skyK, cy = Math.max(skyY + 22, camy + 8);
    _q.identity();
    for (let i = 0; i < 24; i++) {
      const an = i * 2.4 + tm * 0.02, rr = 6 + (i % 4) * 8, s = (7 + (i % 3) * 2.5) * k;
      skyC.add(mat(skyX + Math.cos(an) * rr, cy + (i % 3) * 1.6, skyZ + Math.sin(an) * rr, s, s * 0.34, s), i * 1.7, 0, brnd(0, 1, i + 3) > 0.93 ? 1 : 0.08, 4, STORM[0], STORM[1], STORM[2], 0.85 * k);
    }
    if (Math.random() < dt * 1.2 * k) {
      const an = Math.random() * TAU, rr = rnd(14, 32), px = skyX + Math.cos(an) * rr, pz = skyZ + Math.sin(an) * rr, g = ground(px, skyY + 3, pz);
      arcAdd(A_STRIKE, px + rnd(-2, 2), cy, pz + rnd(-2, 2), px, g, pz, 0.35, 0.12, BOLTW, STORM, 1); decal(D_SCAR, px, g, pz, 0, 1, 0, 1.5, 3, STORM);
    }
  }

  // ---- the wrath strikes (spells.js: shots 'serpent', 'rubble'; zones 'spout', 'skybolt', 'preta', 'twister')
  // Tongues of Agni: a fire serpent leaping out of a flame of the realm, hunting its foe; its body is the wake it leaves
  function drawSerpent(R, k, dt) {
    const alive = R.fade === 0, x = R.x, y = R.y, z = R.z;
    if (R.isNew) {
      const sx = Number.isFinite(R.sx) ? R.sx : x, sy = Number.isFinite(R.sy) ? R.sy : y, sz = Number.isFinite(R.sz) ? R.sz : z;
      flash(sx, sy + 0.5, sz, 0.4, 2.6, 0.3, FIRE, 0.9, 1); burst('fire', sx, sy + 0.4, sz, 30, 5, 0, 1, 0, 1, 1.2); dimFlame(sx, sy, sz);
    }
    if (alive) trailAdd(R, x, y, z, 0.2);
    const tr = R.tr; let px = x, py = y, pz = z, n = 0;
    for (let i = 0; i < R.tn && n < 9; i++) {
      const j = ((R.th - i + TK) % TK) * 4; if (tm - tr[j + 3] > 0.5) break;
      const qx = tr[j], qy = tr[j + 1], qz = tr[j + 2], s = (0.34 - n * 0.03) * k;
      if ((qx - px) * (qx - px) + (qy - py) * (qy - py) + (qz - pz) * (qz - pz) < 0.01) continue;
      setDirQ(qx - px, qy - py, qz - pz);
      fireG.add(mat(qx, qy + Math.sin(tm * 9 + n) * 0.06, qz, s, s, s), R.seed + n, 1.4, 0.5, 0.95, 1, 1, 1, 0.85 * k);
      px = qx; py = qy; pz = qz; n++;
    }
    setDirQ(-R.dx, -R.dy + 0.25, -R.dz);
    fireG.add(mat(x, y, z, 0.42 * k, 0.42 * k, 0.42 * k), R.seed + 20, 1.2, 0.4, 1.15, 1, 1, 1, k);      // the head, its mane of flame streaming back
    glow.push(x + R.dx * 0.25, y + 0.1, z + R.dz * 0.25, 0, 0, 0, 0.16, 0, 0, 1, 0.95, 0.7, 0.9 * k, 0.99);
    rib.strip(R.tr, R.tn, R.th, alive, x, y, z, tm, 0.45, 0.5, FIRE[0], FIRE[1], FIRE[2], 0.5, 1, camx, camy, camz);
    lightCand(x, y, z, FIRE, 22 * k, 4); heatCand(x, y, z, 1, 0.6 * k, 0);
    if (!alive) return;
    const m = rate(R, 0, 60, dt); P.fire.style(-2, 1.5, 0.03, 5, 1, 1);
    for (let i = 0; i < m; i++) P.fire.emit(x + rnd(-0.2, 0.2), y + rnd(-0.2, 0.2), z + rnd(-0.2, 0.2), rnd(-1, 1) - R.dx * 3, rnd(0, 2), rnd(-1, 1) - R.dz * 3, rnd(0.3, 0.6), rnd(0.04, 0.07), 0.01, 1, 0.7, 0.35, 1);
  }
  // Avalanche: a rock tears loose from the pile and rises to hang over it; once hurled it is an ordinary rock (true = drawn)
  function drawRubble(R, k, dt) {
    if (R.isNew) {
      R.w0 = Math.max(0.05, R.wait);
      if (Number.isFinite(R.sx + R.sy + R.sz)) { push(R.sx, R.sy, R.sz, 3, 9, 7); smoke(R.sx, R.sy + 0.3, R.sz, 5, 1.2, DUSTC, 0.5, 1.2, 1.2, 0.8); decal(D_CRACK, R.sx, ground(R.sx, R.sy + 0.5, R.sz), R.sz, 0, 1, 0, 1.6, 3, EARTH); }
    }
    if (!(R.wait > 0) || R.fade !== 0) return false;
    const u = sm01(1 - R.wait / R.w0), ok = Number.isFinite(R.sx + R.sy + R.sz), sx = ok ? R.sx : R.x, sy = ok ? R.sy : R.y - 1.2, sz = ok ? R.sz : R.z;
    const x = sx + (R.x - sx) * u, y = sy + (R.y - sy) * u + Math.sin(tm * 3 + R.seed) * 0.05, z = sz + (R.z - sz) * u, s = clamp(R.r, 0.2, 1.5) * 1.4 * k;
    _ax.set(R.axx, R.axy, R.axz); _q.setFromAxisAngle(_ax, R.age * 1.5);
    rocks.add(mat(x, y, z, s, s * 0.85, s), 0.25, R.seed, 0, 0, 1, 1, 1, 1);
    glow.push(x, y, z, 0, 0, 0, s * 2.5, 0, 0, EARTH[0], EARTH[1], EARTH[2], 0.15, 0.99);
    const n = rate(R, 0, 30, dt); P.earth.style(16, 0.4, 0.01, 0, 0, 0);
    for (let i = 0; i < n; i++) { const c = rnd(0.25, 0.5); P.earth.emit(x + rnd(-s, s) * 0.6, y - s * 0.5, z + rnd(-s, s) * 0.6, rnd(-0.5, 0.5), rnd(-1, 0.5), rnd(-0.5, 0.5), 0.5, rnd(0.04, 0.09), 0.02, c * 1.1, c * 0.95, c * 0.75, 1); }
    if (n && Math.random() < 0.4) smoke(x, y - s, z, 1, s, DUSTC, 0.35, 0.8, 0.8, -0.3);
    return true;
  }
  // Tide: the stream arcs out of the realm's water to the foe while the ground churns under him; then the spout bursts
  function drawSpout(R, k, dt) {
    const x = R.x, y = R.y, z = R.z, dl = R.dl > 0 ? R.dl : 0.5, t = R.age, rad = clamp(R.r, 0.5, 4), H = R.h > 1 ? R.h : 6;
    if (t < dl) {
      const p = t / dl; _q.setFromAxisAngle(AY, tm * 2 + R.seed);
      decals.add(mat(x, y + 0.04, z, rad * (0.6 + 0.5 * p), 1, rad * (0.6 + 0.5 * p)), D_SPLASH, p, k, R.seed, WATER[0], WATER[1], WATER[2], 0);
      decals.add(mat(x, y + 0.045, z, rad * 1.1, 1, rad * 1.1), D_SWIRL, 0, 0.6 * k, R.seed, WATER[0], WATER[1], WATER[2], 0);
      const n = rate(R, 0, 50, dt); P.water.style(12, 0.4, 0.03, 7, 0, 0);
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, rr = rad * rnd(0.2, 0.9); P.water.emit(x + Math.cos(a) * rr, y + 0.05, z + Math.sin(a) * rr, -Math.sin(a) * 2, rnd(1, 3), Math.cos(a) * 2, rnd(0.3, 0.5), rnd(0.04, 0.08), 0.02, 0.6, 0.85, 1, 0.85); }
      const ok = Number.isFinite(R.sx + R.sy + R.sz);
      if (ok) {      // the stream, its head racing out from the source and reaching him at dl
        const sx = R.sx, sy = R.sy, sz = R.sz, hu = sm01(p * 1.15), N = 20, dx = x - sx, dz = z - sz, L = Math.sqrt(dx * dx + dz * dz), peak = 1.5 + L * 0.16;
        for (let i = 0; i < N; i++) { const u = (i / (N - 1)) * hu, j = i * 3; BP[j] = sx + dx * u; BP[j + 1] = sy + (y + 0.3 - sy) * u + 4 * peak * u * (1 - u); BP[j + 2] = sz + dz * u; }
        const hj = (N - 1) * 3, ck = camK(BP[30], BP[31], BP[32]) * k;
        bolts.poly(BP, N, 0.6, 0.45, WATER[0], WATER[1], WATER[2], 0.55 * ck, 1, camx, camy, camz);
        bolts.poly(BP, N, 0.2, 0.14, 0.85, 0.95, 1, 0.65 * ck, 1, camx, camy, camz);
        const m = rate(R, 1, 70, dt); P.water.style(12, 0.4, 0.03, 7, 0, 0);
        for (let i = 0; i < m; i++) P.water.emit(BP[hj] + rnd(-0.2, 0.2), BP[hj + 1] + rnd(-0.2, 0.2), BP[hj + 2] + rnd(-0.2, 0.2), rnd(-1.5, 1.5), rnd(-1, 2), rnd(-1.5, 1.5), rnd(0.3, 0.6), rnd(0.05, 0.1), 0.02, 0.7, 0.9, 1, 0.9);
        if (R.isNew) { burst('water', sx, sy + 0.2, sz, 24, 5, 0, 1, 0, 1.2, 1.2); decal(D_RING, sx, sy, sz, 0, 1, 0, 1.5, 0.7, RIPC); }
      }
      lightCand(x, y + 0.5, z, WATER, 5 * p, 1);
      return;
    }
    if (!R.burst) {
      R.burst = true; decal(D_SPLASH, x, y, z, 0, 1, 0, rad * 1.6, 3, WATER); burst('water', x, y + 0.3, z, 70, 11, 0, 1, 0, 1.4, 1.4);
      flash(x, y + 0.3, z, 1, rad * 3, 0.4, MIST, 0.7, 1); smoke(x, y + 0.5, z, 6, rad, MIST, 0.4, 1.2, 1, 1); shakeAt(x, y, z, 0.3); push(x, y, z, rad * 2, 9, 9);
    }
    const life = R.life > dl ? R.life - dl : 1, u2 = (t - dl) / life, hgt = H * sm01(u2 / 0.12) * (1 - sm01((u2 - 0.55) / 0.45)) * k;
    _q.identity();
    if (hgt > 0.05) {
      columnsW.add(mat(x, y, z, rad * 0.45, hgt, rad * 0.45), R.seed, 1, 0, 1, 1, 1, 1, 1);
      funnels.add(mat(x, y, z, rad * 0.8, hgt * 0.8, rad * 0.8), R.seed, 9, 0.5, 3, WATER[0], WATER[1], WATER[2], 0.5 * k);
      const n = rate(R, 2, 100, dt); P.water.style(14, 0.4, 0.04, 7, 0, 0);
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU; P.water.emit(x + Math.cos(a) * rad * 0.35, y + hgt * rnd(0.85, 1), z + Math.sin(a) * rad * 0.35, Math.cos(a) * rnd(1, 4), rnd(2, 5), Math.sin(a) * rnd(1, 4), rnd(0.5, 0.9), rnd(0.07, 0.14), 0.04, 0.75, 0.9, 1, 0.9); }
    }
  }
  // Sky Father: a mark on the ground and a cloud gathering over it; after the delay the bolt falls from the cloud deck
  function drawSkybolt(R, k, dt) {
    const x = R.x, y = R.y, z = R.z, dl = R.dl > 0 ? R.dl : 0.45, t = R.age, rad = clamp(R.r, 0.5, 4);
    if (t < dl) {
      const p = t / dl; _q.setFromAxisAngle(AY, R.seed);
      decals.add(mat(x, y + 0.04, z, rad, 1, rad), D_TELE, p, k, R.seed, STORM[0], STORM[1], STORM[2], 0);
      _q.identity();
      for (let i = 0; i < 3; i++) clouds.add(mat(x + Math.cos(i * 2.1 + R.seed) * 1.3, y + 16, z + Math.sin(i * 2.1 + R.seed) * 1.3, 2.4, 1.1, 2.4), R.seed + i, 0, 0.35 * p, 4, STORM[0], STORM[1], STORM[2], 0.85 * k);
      if (brnd(0, 1, R.seed) < 0.5) zap(x + brnd(-rad, rad, R.seed + 1), y + 0.06, z + brnd(-rad, rad, R.seed + 2), x + brnd(-rad, rad, R.seed + 3), y + 0.06, z + brnd(-rad, rad, R.seed + 4), R.seed + bph, 0.025, STORM, 0.6 * k, 0, 9);
      lightCand(x, y + 0.5, z, STORM, 6 * p, 2);
      return;
    }
    if (R.burst) return;
    R.burst = true;
    arcAdd(A_STRIKE, x + rnd(-1, 1), y + 16, z + rnd(-1, 1), x, y + 0.05, z, 0.45, 0.2, BOLTW, STORM, 3);
    flash(x, y + 0.5, z, 0.5, 4, 0.2, BOLTW, 1, 0); flash(x, y + 0.5, z, 1, rad * 5, 0.4, STORM, 0.8, 1);
    decal(D_SCAR, x, y, z, 0, 1, 0, rad * 1.6, 5, STORM); sparks(x, y + 0.3, z, 40, 9, STORM, 0.4); txAdd(X_DROP, x, y, z, rad * 1.6, 1, 0.4); push(x, y, z, rad * 2, 8, 5);
  }
  // Host of the Dead: a Yamaduta (a robed messenger of shadow) rises out of the ground beside the foe, casts the noose at the
  // moment of the strike and holds him, then sinks back into the dark
  function drawPreta(R, k, dt) {
    const dl = R.dl > 0 ? R.dl : 0.6, t = R.age, life = R.life > 0 ? R.life : dl + 1.6, v = R.tgt ? fById(R.tgt) : null;
    const tx = v ? v.b.x : R.x, tz = v ? v.b.z : R.z, an = R.seed * 0.628, ox = R.x + Math.sin(an) * 1.15, oz = R.z + Math.cos(an) * 1.15, gy = ground(ox, R.y + 1, oz);
    const yaw = Math.atan2(tx - ox, tz - oz), up = sm01(t / 0.55) * (1 - sm01((t - (life - 0.45)) / 0.45)), base = gy - 2.3 * (1 - up), cy = Math.cos(yaw), sy = Math.sin(yaw);
    _q.setFromAxisAngle(AY, R.seed);
    decals.add(mat(ox, gy + 0.045, oz, 1.3, 1, 1.3), D_SHADOW, 0, k * (0.4 + 0.6 * up), R.seed, SHADE[0], SHADE[1], SHADE[2], 0);
    _q.setFromAxisAngle(AY, yaw);
    dutas.add(mat(ox, base, oz, 1, 1, 1), R.seed, 0, 0, 1, SHADE[0], SHADE[1], SHADE[2], k);
    if (R.isNew) { wisps(ox, gy + 0.2, oz, 8, 0.6, DARKV, 0.6, 0.9, 0.8, 0.8); motes(ox, gy, oz, 8, 0.6, CRIMSON, 1.2, 0.6); }
    const hx = ox - 0.33 * cy + 0.66 * sy, hy = base + 1.54, hz = oz + 0.33 * sy + 0.66 * cy;      // his right hand (dutaGeo)
    lightCand(ox, gy + 1.6, oz, SHADEL, 5 * up, 1);
    if (R.fade === 0 && up > 0.3) { const n = rate(R, 0, 14, dt); if (n) wisps(ox, base + 0.3, oz, n, 0.45, DARKV, 0.5, 0.6, 0.8, 0.6); }
    if (!v || t < dl - 0.25) return;
    headOf(v, _c); const nx = _c.x, ny = _c.y - 0.2, nz = _c.z, p = sm01((t - (dl - 0.25)) / 0.25), ra = k * (1 - sm01((t - (life - 0.5)) / 0.3));
    if (ra < 0.01) return;
    const ex = hx + (nx - hx) * p, ey = hy + (ny - hy) * p, ez = hz + (nz - hz) * p;
    ropePts(hx, hy, hz, ex, ey, ez, 12, 0.18 * p, 0);
    const ck = camK(ex, ey, ez) * ra;
    bolts.poly(BP, 12, 0.07, 0.05, ROPE[0], ROPE[1], ROPE[2], 0.9 * ck, 1, camx, camy, camz);
    if (p >= 1) loopAt(nx, ny, nz, 1, 0, 0, 0, 0, 1, 0.17, 0.06, ROPE, 0.85 * ck, 0.06);
    if (!R.burst && t >= dl) { R.burst = true; flash(nx, ny, nz, 0.3, 1.8, 0.25, CRIMSON, 0.9, 1); motes(nx, ny, nz, 10, 0.3, CRIMSON, 1, 0.5); }
  }
  // Twister: a tornado chasing its foe, carrying stones and splinters up its funnel and throwing the arena's debris
  function drawTwister(R, k, dt) {
    const x = R.x, z = R.z, gy = ground(x, R.y + 1, z), rad = clamp(R.r, 0.8, 4), H = R.h > 1 ? R.h : 7, t = R.age, life = R.life > 0 ? R.life : 4, a = k * sm01(t / 0.3) * (1 - sm01((t - life + 0.4) / 0.4));
    _q.identity();
    const ck = camKSeg(x, z, x, z, gy, H, rad), ka = a * ck;
    funnels.add(mat(x, gy, z, rad, H, rad), R.seed, 13, 0.18, 0, WIND[0], WIND[1], WIND[2], 0.55 * ka);
    funnels.add(mat(x, gy, z, rad * 0.75, H * 0.92, rad * 0.75), R.seed + 3, -9, 0.25, 2, DUSTC[0], DUSTC[1], DUSTC[2], 0.5 * ka);
    _q.setFromAxisAngle(AY, -tm * 5); decals.add(mat(x, gy + 0.04, z, rad * 1.6, 1, rad * 1.6), D_SWIRL, 0, a, R.seed, DUSTC[0], DUSTC[1], DUSTC[2], 0);
    for (let i = 0; i < 7; i++) {
      const u = (i + 0.5) / 7, an = tm * (5 - u * 2) + i * 2.3 + R.seed, rr = rad * (0.25 + 0.75 * u), s = (0.16 - 0.08 * u) * a;
      _ax.set(0.4, 1, 0.3).normalize(); _q.setFromAxisAngle(_ax, tm * 6 + i);
      rocks.add(mat(x + Math.cos(an) * rr, gy + u * H * 0.85, z + Math.sin(an) * rr, s, s, s), 0.3, R.seed + i, 0, 0, 1, 1, 1, 1);
    }
    heatCand(x, gy + H * 0.4, z, rad * 1.3, 0.8 * a, 1);
    if (R.fade !== 0) return;
    const n = rate(R, 0, 60, dt); P.wind.style(0, 2, 0.06, 0, 1, 0);
    for (let i = 0; i < n; i++) { const an = Math.random() * TAU, h = Math.random(), rr = rad * (0.3 + 0.7 * h); P.wind.emit(x + Math.cos(an) * rr, gy + h * H, z + Math.sin(an) * rr, -Math.sin(an) * 12, rnd(1, 3), Math.cos(an) * 12, rnd(0.2, 0.4), 0.04, 0.01, 0.85, 1, 0.95, 0.75); }
    const m = rate(R, 1, 10, dt); if (m) smoke(x, gy + 0.3, z, m, rad, DUSTC, 0.45, 1.2, 1, 1.5);
    if (Math.random() < dt * 5) leaves(x, gy + 0.3, z, 2, rad, 4, 9);
    if (rate(R, 2, 4, dt)) push(x, gy + 0.6, z, rad * 1.6, 9, 10);
  }

  // ---- combos (docs/ROUND4.md section 2): the leading limb of each new blow, two-handed ones, how long the trail runs
  function isSig(a) { return a === 'sig' || a === 'signature' || a.startsWith('sig_'); }
  function comboLimb(a, el) {
    if (a === 'breaker' || a === 'airjab2' || a === 'ramH' || a === 'ram') return 0;
    if (a === 'launcher' || a === 'airjab' || a === 'airstrike' || a === 'smash1' || a === 'smash2' || a === 'flurry' || a === 'meteor') return 1;
    if (isSig(a)) return el === 'storm' || el === 'shade' ? 4 : 1;
    return -1;
  }
  function comboTwo(a, el) { return a === 'smash1' || a === 'smash2' || a === 'flurry' || a === 'meteor' || (isSig(a) && (el === 'water' || el === 'earth' || el === 'wind')); }
  function comboWin(a) { return a === 'flurry' ? 99 : a === 'smash2' ? 0.6 : a === 'launcher' || a === 'breaker' || a === 'meteor' ? 0.5 : isSig(a) ? 1.0 : a === 'ramH' || a === 'ram' ? 0.55 : 0.42; }
  // the extra on a combo blow's hit (k = MELEE index): the guard breaking, the launch, the smash, the spike, the ram
  function comboHit(el, n, x, y, z, nx, nz) {
    const C = elc(el), g = ground(x, y, z);
    if (n === 7) { flash(x, y, z, 0.3, 2.6, 0.25, WHITE, 0.9, 1); sparks(x, y, z, 26, 7, WHITE, 0.3); }
    else if (n === 8) { burst(el, x, y, z, 26, 9, 0, 1, 0, 2.2, 1.2); glow.push(x, y + 0.6, z, 0, 9, 0, 0.5, 0.06, 0, C[0], C[1], C[2], 0.7, 0.99); }
    else if (n === 9) { flash(x, y, z, 0.6, 4.5, 0.35, C, 0.9, 1); flash(x, y, z, 0.3, 2.2, 0.15, WHITE, 0.9, 0); shakeAt(x, y, z, 0.35); }
    else if (n === 11) { decal(D_CRACK, x, g, z, 0, 1, 0, 1.8, 4, EARTH); smoke(x, g + 0.2, z, 6, 1, DUSTC, 0.45, 1, 0.9, 0.5); push(x, g, z, 3, 8, 3); }
    else if (n === 14) { burst(el, x, y, z, 30, 10, 0, -1, 0, 2, 1.2); glow.push(x, y - 0.6, z, 0, -9, 0, 0.5, 0.06, 0, C[0], C[1], C[2], 0.7, 0.99); }
    else if (n === 15) { burst(el, x, y, z, 36, 10, -nx, 0.2, -nz, 1.5, 1.3); smoke(x, g + 0.2, z, 6, 0.8, DUSTC, 0.45, 1, 0.9, 0.5); shakeAt(x, y, z, 0.3); push(x, y, z, 3, 10, 3); }
  }
  // the Meteor's ground shock where the spiked foe lands
  function mshockFx(el, x, y, z, r) {
    const C = elc(el);
    decal(D_CRACK, x, y, z, 0, 1, 0, r * 0.9, 5, EARTH); decal(D_RING, x, y, z, 0, 1, 0, r * 1.2, 0.5, C);
    flash(x, y + 0.4, z, 0.8, r * 2, 0.3, C, 0.8, 1);
    for (let i = 0; i < 10; i++) debris(false, x + rnd(-0.6, 0.6), y + 0.3, z + rnd(-0.6, 0.6), rnd(-6, 6), rnd(4, 9), rnd(-6, 6), rnd(0.1, 0.24), y);
    P.smoke.style(-0.2, 1.6, 0, 2, 0, 0);
    for (let i = 0; i < 14; i++) { const t = i / 14 * TAU; P.smoke.emit(x + Math.cos(t) * 0.6, y + 0.3, z + Math.sin(t) * 0.6, Math.cos(t) * 5, rnd(0.3, 1), Math.sin(t) * 5, rnd(0.8, 1.2), 0.8, 1.6, DUSTC[0], DUSTC[1], DUSTC[2], 0.55); }
    burst(el, x, y + 0.2, z, 40, 8, 0, 1, 0, 1.2, 1.3); shakeAt(x, y, z, 0.5); push(x, y, z, r * 1.5, 14, 6);
  }
  // the Signature enders (spells.js zone 'sig', what = element, x1/z1 = the blow's direction, life 0.9)
  function drawSig(R, k, dt) {
    const el = R.what || R.el, x = R.x, y = R.y, z = R.z, t = R.age, gy = R.gy, rad = clamp(R.r, 0.8, 6), fresh = R.isNew, a = k * (1 - clamp(t / 0.9, 0, 1));
    let dx = R.seg ? R.x1 : R.dx, dz = R.seg ? R.z1 : R.dz; const dl = Math.sqrt(dx * dx + dz * dz) || 1; dx /= dl; dz /= dl;
    if (el === 'fire') {      // Agneya Burst: a pillar of fire under the foe
      const H = 5.5 * sm01(t / 0.08) * (1 - sm01((t - 0.45) / 0.4)), ck = camKSeg(x, z, x, z, gy, H, 0.8);
      _q.identity();
      if (H > 0.05) { flames.add(mat(x, gy, z, 0.85, H, 0.85), R.seed, 1, 6, 1, 1, 1, 1, 0.85 * ck * k); funnels.add(mat(x, gy, z, 0.7, H * 0.9, 0.7), R.seed, 8, 0.5, 1, 1, 1, 1, 0.6 * ck * k); }
      if (fresh) { decal(D_SCORCH, x, gy, z, 0, 1, 0, 1.8, 5, FIRE); flash(x, gy + 1, z, 0.6, 4, 0.3, FIRE, 0.9, 1); burst('fire', x, gy + 0.5, z, 60, 10, 0, 1, 0, 1.6, 1.4); shakeAt(x, gy, z, 0.3); }
      lightCand(x, gy + 1.5, z, FIRE, 45 * a, 6); heatCand(x, gy + 2, z, 1.5, a, 0);
    } else if (el === 'water') {      // Tidal Crash: a wave rolls out through everyone in front
      const d = 0.3 + 4 * sm01(t / 0.45), hgt = 2.3 * (1 - sm01((t - 0.35) / 0.5)), ox = x - dx * 1.4, oz = z - dz * 1.4;
      _q.setFromAxisAngle(AY, Math.atan2(dx, dz));
      if (hgt > 0.05) waves.add(mat(ox + dx * d, gy, oz + dz * d, rad * 1.4, hgt, 1.4), R.seed, 1, 0, 2, 1, 1, 1, k);
      if (fresh) { flash(x, gy + 1, z, 0.6, 4, 0.35, WATER, 0.7, 1); decal(D_SPLASH, x, gy, z, 0, 1, 0, 3, 3, WATER); }
      if (R.fade === 0) { const n = rate(R, 0, 120, dt), rx = dz, rz = -dx; P.water.style(12, 0.7, 0.04, 7, 0, 0); for (let i = 0; i < n; i++) { const u = rnd(-0.6, 0.6) * rad; P.water.emit(ox + dx * d + rx * u, gy + hgt * rnd(0.7, 1.05), oz + dz * d + rz * u, dx * 6 + rnd(-1, 1), rnd(1, 4), dz * 6 + rnd(-1, 1), rnd(0.4, 0.7), rnd(0.07, 0.14), 0.04, 0.8, 0.92, 1, 0.9); } }
    } else if (el === 'earth') {      // Mountain Fall: a boulder brought down overhead
      const fall = sm01(t / 0.12), s = 1.1 * (1 - sm01((t - 0.55) / 0.3)) * k;
      _ax.set(R.axx, R.axy, R.axz); _q.setFromAxisAngle(_ax, t * 3);
      if (s > 0.02) rocks.add(mat(x, gy + 0.55 + 3.4 * (1 - fall), z, s, s * 0.9, s), 0.35 + 0.4 * fall, R.seed, 0, 0, 1, 1, 1, 1);
      if (!R.burst && t >= 0.12) { R.burst = true; decal(D_CRACK, x, gy, z, 0, 1, 0, 2.6, 5, EARTH); for (let i = 0; i < 18; i++) debris(false, x + rnd(-0.6, 0.6), gy + 0.4, z + rnd(-0.6, 0.6), rnd(-6, 6), rnd(3, 8), rnd(-6, 6), rnd(0.1, 0.28), gy); smoke(x, gy + 0.3, z, 14, 1.4, DUSTC, 0.55, 1.4, 1.2, 0.8); shakeAt(x, gy, z, 0.5); push(x, gy, z, 4, 12, 4); }
    } else if (el === 'wind') {       // Hundred Palms: a cyclone that carries the foe up
      const up = sm01(t / 0.15), ck = camKSeg(x, z, x, z, gy, 4.5, 1);
      _q.identity(); funnels.add(mat(x, gy + 0.3 * t, z, 1.0, 4.5 * up, 1.0), R.seed, 18, 0.35, 0, WIND[0], WIND[1], WIND[2], 0.6 * a * ck); funnels.add(mat(x, gy, z, 0.7, 4 * up, 0.7), R.seed + 2, -14, 0.5, 0, 1, 1, 1, 0.3 * a * ck);
      for (let j = 0; j < 3; j++) ringAt(x, gy + 0.6 + j * 1.2 + t * 2, z, 1.0 - j * 0.12, 0.2, WIND, 0.6 * a, tm * 14 + j, 0, 0);
      if (fresh) { txAdd(X_GUSTRING, x, gy + 0.3, z, 2.5, 1, 0.4); leaves(x, gy + 0.3, z, 8, 1, 6, 8); }
      heatCand(x, gy + 2, z, 1.4, 0.7 * a, 1);
    } else if (el === 'storm') {      // Vajra Verdict: a bolt from the sky onto the foe
      if (fresh) { arcAdd(A_STRIKE, x + rnd(-0.6, 0.6), gy + 18, z + rnd(-0.6, 0.6), x, gy + 0.05, z, 0.45, 0.22, BOLTW, STORM, 3); flash(x, gy + 1, z, 0.6, 5, 0.25, BOLTW, 1, 0); flash(x, gy + 0.5, z, 1, 7, 0.45, STORM, 0.8, 1); decal(D_SCAR, x, gy, z, 0, 1, 0, 2.6, 5, STORM); sparks(x, gy + 0.4, z, 40, 9, STORM, 0.4); shakeAt(x, gy, z, 0.45); push(x, gy, z, 3, 8, 5); }
      if (t < 0.45) radialArcs(x, gy, z, 2.5, 5, R.seed, a, 0.05);
    } else if (el === 'shade') {      // Sentence: the danda's sweep and the overhead blow that marks
      if (fresh) { flash(x, gy + 1.2, z, 0.5, 3.6, 0.35, CRIMSON, 0.85, 1); decal(D_SHADOW, x, gy, z, 0, 1, 0, 2.2, 3, SHADE); decal(D_RING, x, gy, z, 0, 1, 0, 3, 0.5, CRIMSON); wisps(x, gy + 0.3, z, 10, 1, DARKV, 0.6, 1, 0.9, 0.8); shakeAt(x, gy, z, 0.35); }
      if (t < 0.5) { _q.setFromAxisAngle(AY, Math.atan2(dx, dz) + t * 6); _q2.setFromAxisAngle(AX, 1.4); _q.multiply(_q2); crescs.add(mat(x - dx * 0.6, gy + 1.1, z - dz * 0.6, 1.6, 1.6, 1.6), R.seed, 1, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], a); }
      glow.push(x, gy + 2.3, z, 0, 0, 0, 0.5, 0, 0, CRIMSON[0], CRIMSON[1], CRIMSON[2], 0.9 * a, 8.99);
      lightCand(x, gy + 1, z, SHADEL, 14 * a, 3);
    }
  }
  function finStartFx(el, x, y, z) {
    const C = elc(el); flash(x, y, z, 0.5, 3.2, 0.35, C, 0.85, 1); flash(x, y, z, 0.2, 1.6, 0.2, WHITE, 0.8, 0); burst(el || 'wind', x, y, z, 24, 5, 0, 0.3, 0, 0.3, 1);
  }

  // ---- finishers (docs/ROUND4.md section 4): six stories timed to the attacker's act (fighter.js CH.finA beats)
  function finFoe(f) {
    const fs = ctx.fighters; let best = null, bd = 16;
    if (!fs || typeof fs.length !== 'number') return null;
    for (let i = 0; i < fs.length; i++) { const o = fs[i]; if (!o || o === f || !o.b || !o.status || !(num(o.status.finv, 0) > 0)) continue; const dx = num(o.b.x, 1e9) - f.b.x, dz = num(o.b.z, 1e9) - f.b.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = o; } }
    return best;
  }
  function drawFin(f, S, x, y, z, yaw, t, dt) {
    const el = f.el, fx = Math.sin(yaw), fz = Math.cos(yaw), v = finFoe(f);
    if (t > finDur(el) + 0.3) return;
    const fp = S.fp, fc = S.fc; t = finKeyT(t, el); S.fp = finKeyT(fp, el); S.fc = finKeyT(fc, el);      // key time, as the bodies
    let vx = x + fx * 1.25, vy = y + 1.15, vz = z + fz * 1.25, hx = vx, hy = y + 1.65, hz = vz;
    _nk.set(hx, hy - 0.2, hz);
    if (v) { chestOf(v, _c); vx = _c.x; vy = _c.y; vz = _c.z; headOf(v, _d); hx = _d.x; hy = _d.y; hz = _d.z; neckOf(v, _nk);
      if (el === 'wind') { const vy0 = num(v.yaw, 0); hx += Math.sin(vy0) * 0.11; hy += 0.03; hz += Math.cos(vy0) * 0.11; } }      // Vayu draws the breath from the mouth
    const gy = ground(x + fx * 1.25, y + 0.5, z + fz * 1.25);
    if (el === 'fire') finFire(f, S, t, vx, vy, vz, gy, dt);
    else if (el === 'water') finWater(f, S, t, vx, vy, vz, hx, hy, hz, gy, dt);
    else if (el === 'earth') finEarth(S, t, x + fx * 1.25, z + fz * 1.25, gy, fx, fz, dt);
    else if (el === 'wind') finWind(f, S, t, vx, vy, vz, hx, hy, hz, gy, dt);
    else if (el === 'storm') finStorm(f, S, t, vx, vy, vz, gy, dt);
    else if (el === 'shade') finShade(f, S, t, x, y, z, vx, vy, vz, hx, hy, hz, gy, dt);
    S.fp = fp; S.fc = fc;
  }
  // Agni Pariksha: the throat seized (.33), lifted (.7), the pillar of sacrificial flame (1.0-1.9), let go (2.0), the knock-out
  function finFire(f, S, t, vx, vy, vz, gy, dt) {
    limbPos(f, 1, _e);
    // r6 final: the grip's glow and light sat on the victim's throat and tinted his face; small and low now, so the hand reads on the throat
    if (crossed(S, 0.33)) { flash(_e.x, _e.y, _e.z, 0.3, 1.0, 0.2, FIRE, 0.5, 0); burst('fire', _e.x, _e.y, _e.z, 16, 4, 0, 0.5, 0, 0.5, 1); }
    const grip = bell(t, 0.33, 2.0, 0.08);
    if (grip > 0.01) { glow.push(_e.x, _e.y, _e.z, 0, 0, 0, 0.3, 0, 0, FIRE[0], FIRE[1], FIRE[2], 0.22 * grip, 0.99); lightCand(_e.x, _e.y - 0.4, _e.z, FIRE, 4 * grip, 3); }
    const p = bell(t, 0.95, 2.1, 0.18), H = 6.5 * p;
    if (p > 0.01) {
      // r6 final: the column stands BEHIND the pair as the camera sees it, so the hand on the throat and the lifted foe read against the fire, not inside it.
      // Measured from the middle of the pair (1.7 m): from the victim alone it landed on the attacker whenever the camera looked past the victim's back
      const mx = (vx + f.b.x) / 2, mz = (vz + f.b.z) / 2; let px = mx, pz = mz;
      if (hasCam) { const dx = camx - mx, dz = camz - mz, d = Math.sqrt(dx * dx + dz * dz); if (d > 0.5) { px = mx - dx / d * 1.7; pz = mz - dz / d * 1.7; } }
      const ck = camKSeg(px, pz, px, pz, gy, H, 0.9);
      _q.identity();
      flames.add(mat(px, gy, pz, 0.8, H, 0.8), S.seed, 1, 6, 1, 1, 1, 1, 0.4 * p * ck);      // r6: was 0.8/0.6/0.45/0.5 and a 70 light: the pair inside read as a white column (38% of their box clipped)
      flames.add(mat(px, gy, pz, 0.5, H * 1.1, 0.5), S.seed + 3, 1, 4, 1, 1, 1, 1, 0.3 * p * ck);
      funnels.add(mat(px, gy, pz, 0.95, H * 0.7, 0.95), S.seed, 7, 0.6, 1, 1, 1, 1, 0.25 * p * ck);
      _q.setFromAxisAngle(AY, S.seed); decals.add(mat(vx, gy + 0.04, vz, 1.6, 1, 1.6), D_BURN, 0, p, S.seed, FIRE[0], FIRE[1], FIRE[2], 0);
      for (let i = 0; i < 5; i++) { const u = (i + 0.5) / 5, an = tm * 6 + i * 1.3, rr = 0.6 * (1 - u * 0.4), s = 0.4 * p; setDirQ(Math.sin(an), 0.7, -Math.cos(an)); fireG.add(mat(px + Math.cos(an) * rr, gy + u * H, pz + Math.sin(an) * rr, s, s, s), S.seed + i, 3, 0.7, 0.7, 1, 1, 1, 0.5 * p); }
      lightCand(px, gy + 2, pz, FIRE, 24 * p, 12); heatCand(px, gy + 2.5, pz, 1.8, p, 0);
      const n = frate(S, 20, 120 * p, dt); P.fire.style(-4, 1, 0.025, 5, 1, 1);
      for (let i = 0; i < n; i++) { const an = Math.random() * TAU, rr = rnd(0.2, 0.9); P.fire.emit(px + Math.cos(an) * rr, gy + rnd(0, H), pz + Math.sin(an) * rr, -Math.sin(an) * 3, rnd(3, 7), Math.cos(an) * 3, rnd(0.4, 0.8), rnd(0.04, 0.08), 0.01, 1, 0.75, 0.4, 1); }
      if (frate(S, 21, 6 * p, dt)) smoke(px, gy + H, pz, 1, 0.6, SOOT, 0.4, 1.4, 1.6, 1.5);
    }
    if (crossed(S, 1.0)) { flash(vx, gy + 1.5, vz, 1, 7, 0.45, FIRE, 0.9, 1); decal(D_SCORCH, vx, gy, vz, 0, 1, 0, 2, 6, FIRE); shakeAt(vx, gy, vz, 0.35); }
    if (crossed(S, FIN_BEAT.fire[0])) { flash(vx, vy, vz, 0.5, 4, 0.3, WHITE, 0.9, 0); burst('fire', vx, vy, vz, 80, 9, 0, 0.5, 0, 0.3, 1.5); }
  }
  // Varuna Pasha: the noose of water (.45) coils neck and limbs, the sphere lifts him (.5-1.4), it freezes (1.4-1.9), the fist
  // closes (2.05), the shell of ice shatters (2.1) and the foe drops
  function finWater(f, S, t, vx, vy, vz, hx, hy, hz, gy, dt) {
    limbPos(f, 1, _e);
    const rope = bell(t, 0.3, 2.05, 0.1), nx = _nk.x, ny = _nk.y, nz = _nk.z;
    if (rope > 0.01) {
      const reach = sm01((t - 0.3) / 0.18), ex = _e.x + (nx - _e.x) * reach, ey = _e.y + (ny - _e.y) * reach, ez = _e.z + (nz - _e.z) * reach, ck = camK(ex, ey, ez) * rope;
      ropePts(_e.x, _e.y, _e.z, ex, ey, ez, 14, 0.1, 0.05);
      bolts.poly(BP, 14, 0.17, 0.11, WATER[0], WATER[1], WATER[2], 0.7 * ck, 1, camx, camy, camz);
      bolts.poly(BP, 14, 0.05, 0.03, 0.85, 0.95, 1, 0.8 * ck, 1, camx, camy, camz);
      if (reach >= 1) {
        loopAt(nx, ny, nz, 1, 0, 0, 0, 0, 1, 0.11, 0.05, WATER, 0.85 * ck, 0.08);
        loopAt(vx, vy - 0.15, vz, 1, 0, 0, 0, 0, 1, 0.3, 0.05, WATER, 0.6 * ck, 0.12);
        loopAt(vx, vy - 0.8, vz, 1, 0, 0, 0, 0, 1, 0.24, 0.05, WATER, 0.6 * ck, 0.12);
      }
    }
    const sph = bell(t, 0.5, 2.1, 0.1) * sm01((t - 0.5) / 0.5), fr = sm01((t - 1.4) / 0.35);
    if (sph > 0.01) {
      const r = 1.15 * sph; _q.identity();
      if (fr < 0.99) waterG.add(mat(vx, vy, vz, r, r, r), S.seed, 1.2, 0, 0, 1, 1, 1, 0.6 * (1 - fr) * camK(vx, vy, vz));
      if (fr > 0.01) iceBalls.add(mat(vx, vy, vz, r * 1.02, r * 1.02, r * 1.02), 0.25 + 0.5 * sm01((t - 1.9) / 0.15), S.seed, 0, 0, 1, 1, 1, 0.95 * fr);
      const n = frate(S, 20, 40 * sph, dt);
      if (fr < 0.5) { P.water.style(-2, 1, 0, 7, 0, 0); for (let i = 0; i < n; i++) P.water.emit(vx + rnd(-0.6, 0.6), vy + rnd(-0.8, 0.4), vz + rnd(-0.6, 0.6), 0, rnd(0.5, 1.2), 0, 0.5, rnd(0.03, 0.06), 0.02, 0.7, 0.9, 1, 0.8); }
      else if (n && Math.random() < 0.3) smoke(vx, vy - 0.6, vz, 1, 0.8, FMIST, 0.25, 0.8, 1, 0.2);
      lightCand(vx, vy, vz, fr > 0.5 ? ICE : WATER, 14 * sph, 3);
    }
    if (crossed(S, 1.45)) { flash(vx, vy, vz, 0.6, 3.2, 0.35, ICE, 0.9, 1); smoke(vx, vy, vz, 8, 1, FMIST, 0.45, 1.2, 1, 0.3); }
    if (crossed(S, 2.1)) {
      for (let i = 0; i < 36; i++) { const u = Math.random() * 2 - 1, an = Math.random() * TAU, q = Math.sqrt(1 - u * u); debris(true, vx + q * Math.cos(an) * 1.1, vy + u * 1.1, vz + q * Math.sin(an) * 1.1, q * Math.cos(an) * rnd(3, 8), u * 5 + rnd(1, 4), q * Math.sin(an) * rnd(3, 8), rnd(0.1, 0.24), gy); }
      flash(vx, vy, vz, 0.6, 4.5, 0.3, WHITE, 0.9, 0); flash(vx, vy, vz, 1, 6, 0.45, ICE, 0.8, 1); burst('water', vx, vy, vz, 60, 8, 0, 0, 0, 0, 1.3);
      smoke(vx, vy, vz, 12, 1.2, FMIST, 0.5, 1.4, 1.2, 0.2); decal(D_FROST, vx, gy, vz, 0, 1, 0, 2.4, 4, ICE); shakeAt(vx, vy, vz, 0.4);
    }
  }
  // Bhu Samadhi: the ground opens (.35), stone hands rise and draw the foe down (.35-1.6), the palms meet (2.0) and two slabs
  // slam shut over him (2.05); dust. (px, pz): where the foe stands
  function finEarth(S, t, px, pz, gy, fx, fz, dt) {
    if (crossed(S, 0.35)) { decal(D_CRACK, px, gy, pz, 0, 1, 0, 2.6, 5, EARTH); smoke(px, gy + 0.2, pz, 8, 1.2, DUSTC, 0.5, 1.2, 1.2, 0.6); for (let i = 0; i < 12; i++) debris(false, px + rnd(-0.8, 0.8), gy + 0.2, pz + rnd(-0.8, 0.8), rnd(-3, 3), rnd(2, 6), rnd(-3, 3), rnd(0.08, 0.2), gy); shakeAt(px, gy, pz, 0.3); push(px, gy, pz, 3, 6, 3); }
    const op = bell(t, 0.35, 3.0, 0.2);
    if (op > 0.01) { _q.setFromAxisAngle(AY, S.seed); decals.add(mat(px, gy + 0.045, pz, 1.25 * op, 1, 1.25 * op), D_SCORCH, 0.05, op, S.seed, 0.3, 0.2, 0.1, 0); }
    const rise = sm01((t - 0.4) / 0.45), close = sm01((t - 1.2) / 0.6), sink = sm01((t - 2.05) / 0.5), base = Math.atan2(fx, fz);
    if (rise > 0.01 && sink < 0.99) for (let i = 0; i < 4; i++) {
      const an = i * 1.5708 + 0.785 + base, rr = 0.78 - 0.3 * close, hx = px + Math.sin(an) * rr, hz = pz + Math.cos(an) * rr;
      _q.setFromAxisAngle(AY, an + Math.PI); _ax.set(1, 0, 0); _q2.setFromAxisAngle(_ax, 0.3 * close); _q.multiply(_q2);      // palm toward him, leaning in over him
      hands.add(mat(hx, gy - 1.7 * (1 - rise) - 1.5 * sink - 0.3 * close, hz, 0.85, 0.85 + 0.2 * close, 0.85), 0.15 + 0.3 * close, S.seed + i, 0, 0, 1, 1, 1, 1);
    }
    if (bell(t, 0.4, 2.05, 0.1) > 0.5 && frate(S, 20, 14, dt)) { smoke(px, gy + 0.15, pz, 1, 0.8, DUSTC, 0.45, 0.8, 1, 0.5); P.earth.style(16, 0.4, 0.01, 0, 0, 0); for (let i = 0; i < 4; i++) { const c = rnd(0.25, 0.5); P.earth.emit(px + rnd(-0.6, 0.6), gy + 0.05, pz + rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(1, 3), rnd(-0.6, 0.6), 0.5, rnd(0.04, 0.08), 0.02, c * 1.1, c * 0.95, c * 0.75, 1); } }
    // the slabs: hinged 1.5 m out on either side across the line to her, swung up out of the ground and slammed shut
    const sw = sm01((t - 1.8) / 0.25), slab = bell(t, 1.55, 3.0, 0.2), rx = fz, rz = -fx;
    if (slab > 0.01) for (let s = -1; s <= 1; s += 2) {
      const ang = (1 - sw) * 1.35, cxs = px + rx * s * (1.5 - 0.75 * Math.cos(ang)), czs = pz + rz * s * (1.5 - 0.75 * Math.cos(ang)), cys = gy + 0.14 + 0.75 * Math.sin(ang) - 1.3 * (1 - slab);
      _ax.set(fx, 0, fz); _q.setFromAxisAngle(_ax, -s * ang); _q2.setFromAxisAngle(AY, Math.atan2(-rz, rx)); _q.multiply(_q2);
      rocks.add(mat(cxs, cys, czs, 0.78, 0.2, 1.1), 0.1 + 0.3 * sw, S.seed + s, 0, 0, 1, 1, 1, 1);
    }
    if (crossed(S, 2.05)) { flash(px, gy + 0.5, pz, 1, 5, 0.4, DUSTC, 0.8, 1); smoke(px, gy + 0.3, pz, 22, 1.8, DUSTC, 0.6, 1.6, 1.5, 0.9); for (let i = 0; i < 22; i++) debris(false, px + rnd(-1, 1), gy + 0.4, pz + rnd(-1, 1), rnd(-6, 6), rnd(3, 8), rnd(-6, 6), rnd(0.1, 0.25), gy); burst('earth', px, gy + 0.3, pz, 50, 8, 0, 1, 0, 1.2, 1.4); decal(D_CRACK, px, gy, pz, 0, 1, 0, 3.4, 6, EARTH); shakeAt(px, gy, pz, 0.6); push(px, gy, pz, 4, 12, 4); }
  }
  // Prana Hara: the breath drawn out of the foe as a white stream into his palm (.4-1.6), the cyclone gathered round the
  // kneeling foe (1.6-2.0), lifted (2.2) and driven down (2.4)
  function finWind(f, S, t, vx, vy, vz, hx, hy, hz, gy, dt) {
    limbPos(f, 1, _e);
    const br = bell(t, 0.4, 1.65, 0.12);
    if (br > 0.01) {
      const dx = _e.x - hx, dy = _e.y - hy, dz = _e.z - hz, L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, qx = -dz / L, qz = dx / L, N = 16;
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < N; i++) { const u = i / (N - 1), env = Math.sin(u * Math.PI), w = Math.sin(u * 8 - tm * 7 + j * 2.1) * 0.14 * env, wy = Math.cos(u * 6 - tm * 5 + j) * 0.1 * env; BP[i * 3] = hx + dx * u + qx * w; BP[i * 3 + 1] = hy + dy * u + wy; BP[i * 3 + 2] = hz + dz * u + qz * w; }
        const ck = camK(hx + dx * 0.5, hy + dy * 0.5, hz + dz * 0.5) * br;
        bolts.poly(BP, N, 0.34, 0.14, FEATH[0], FEATH[1], FEATH[2], 0.3 * ck, 1, camx, camy, camz);      // r6 final: was 0.45 / 0.75 white: up to 5% of the pair clipped
        bolts.poly(BP, N, 0.05, 0.03, 0.85, 0.95, 1, 0.3 * ck, 1, camx, camy, camz);
      }
      const n = frate(S, 20, 40 * br, dt), life = 0.5; P.wind.style(0, 0, 0.04, 0, 1, 0);
      for (let i = 0; i < n; i++) { const ox = rnd(-0.1, 0.1), oy = rnd(-0.1, 0.1), oz = rnd(-0.1, 0.1); P.wind.emit(hx + ox, hy + oy, hz + oz, (dx - ox) / life, (dy - oy) / life, (dz - oz) / life, life, rnd(0.035, 0.06), 0.02, 0.85, 0.95, 1, 0.38); }
      glow.push(_e.x, _e.y, _e.z, 0, 0, 0, 0.16 + 0.18 * sm01((t - 0.4) / 1.2), 0, 0, FEATH[0], FEATH[1], FEATH[2], 0.2 * br, 0.99);      // the gathered breath: small, so the stream reads
      lightCand(_e.x, _e.y, _e.z, WIND, 4 * br, 2);
    }
    const cy = bell(t, 1.55, 2.6, 0.15);
    if (cy > 0.01) {
      const ck = camKSeg(vx, vz, vx, vz, gy, 3.6, 1.1);
      _q.identity(); funnels.add(mat(vx, gy, vz, 1.1, 3.6, 1.1), S.seed, 16, 0.4, 0, WIND[0], WIND[1], WIND[2], 0.42 * cy * ck); funnels.add(mat(vx, gy, vz, 0.75, 3.2, 0.75), S.seed + 2, -12, 0.5, 0, WIND[0], WIND[1], WIND[2], 0.16 * cy * ck);      // r6 final: was 0.6 / 0.3 white
      for (let j = 0; j < 3; j++) ringAt(vx, gy + 0.5 + j * 1.0, vz, 1.15 - j * 0.15, 0.22, WIND, 0.4 * cy * ck, tm * 12 + j, 0, 0);
      heatCand(vx, gy + 1.5, vz, 1.4, 0.8 * cy, 1);
      if (frate(S, 21, 8 * cy, dt)) leaves(vx, gy + 0.3, vz, 1, 1, 4, 9);
    }
    if (crossed(S, 2.2)) { burst('wind', vx, gy + 0.5, vz, 40, 9, 0, 1, 0, 2, 1.3); flash(vx, vy, vz, 0.4, 3, 0.25, WIND, 0.8, 1); }
    if (crossed(S, 2.4)) { txAdd(X_GUSTRING, vx, gy + 0.3, vz, 4, 1, 0.5); smoke(vx, gy + 0.2, vz, 14, 1.5, DUSTC, 0.5, 1.2, 1.1, 0.4); decal(D_RING, vx, gy, vz, 0, 1, 0, 4, 0.6, WIND); decal(D_CRACK, vx, gy, vz, 0, 1, 0, 1.8, 4, EARTH); shakeAt(vx, gy, vz, 0.45); push(vx, gy, vz, 5, 14, 3); }
  }
  // Vajra Prahara: the vajra's butt drops the foe to his knees (.3); raised, it fills with the sky (1.2-1.6); driven down
  // through the chest (1.9), the bolt runs out into the ground
  function finStorm(f, S, t, vx, vy, vz, gy, dt) {
    propTip(f, _e);
    if (crossed(S, 0.3)) { sparks(vx, vy, vz, 24, 5, STORM, 0.3); flash(vx, vy, vz, 0.3, 1.5, 0.15, BOLTW, 0.9, 0); arcAdd(A_BOLT, vx, vy, vz, vx + rnd(-0.6, 0.6), vy + rnd(-0.6, 0.4), vz + rnd(-0.6, 0.6), 0.2, 0.04, STORM, STORM, 1); }
    const ch = bell(t, 1.05, 1.95, 0.12);
    if (ch > 0.01) {
      _q.identity();
      for (let i = 0; i < 4; i++) clouds.add(mat(_e.x + Math.cos(i * 1.57 + S.seed) * 2.2, _e.y + 14, _e.z + Math.sin(i * 1.57 + S.seed) * 2.2, 3, 1.4, 3), S.seed + i, 0, brnd(0, 1, S.seed + i) > 0.6 ? 0.9 : 0.2, 4, STORM[0], STORM[1], STORM[2], 0.9 * ch);
      zap(_e.x + brnd(-1.5, 1.5, S.seed), _e.y + 13, _e.z + brnd(-1.5, 1.5, S.seed + 1), _e.x, _e.y, _e.z, S.seed + bph, 0.09, STORM, ch, 2, 33);
      orbs.add(mat(_e.x, _e.y, _e.z, 0.3 * ch, 0.3 * ch, 0.3 * ch), S.seed, 0.6, 0.6, 0, STORM[0], STORM[1], STORM[2], 0.8 * ch);
      glow.push(_e.x, _e.y, _e.z, 0, 0, 0, 1.1 * ch, 0, 0, STORM[0], STORM[1], STORM[2], 0.25 * ch, 0.99);
      lightCand(_e.x, _e.y, _e.z, STORM, 24 * ch, 8);      // r6 final: was 40
    }
    if (crossed(S, 1.9)) {
      // r6 final: thinner, weaker bolts (were 0.24 / 0.2 wide at power 3) and softer flashes: the last beat washed the pair (3% clipped)
      // and their lights: a strike's 70 sat at the middle of the short bolt through the victim, half a metre from both bodies (mean 200 round the pair)
      arcAdd(A_STRIKE, _e.x, _e.y + 14, _e.z, _e.x, _e.y, _e.z, 0.4, 0.14, BOLTW, STORM, 2).lk = 0.4; arcAdd(A_STRIKE, vx, vy, vz, vx, gy + 0.05, vz, 0.5, 0.12, BOLTW, STORM, 2).lk = 0.2;
      flash(vx, vy, vz, 0.4, 1.6, 0.2, BOLTW, 0.28, 0); flash(vx, gy + 0.5, vz, 1.5, 4.5, 0.5, STORM, 0.35, 1); decal(D_SCAR, vx, gy, vz, 0, 1, 0, 3.5, 6, STORM);
      sparks(vx, vy, vz, 30, 10, STORM, 0.45); shakeAt(vx, gy, vz, 0.6); push(vx, gy, vz, 5, 12, 6);
    }
    const gr = bell(t, 1.9, 2.5, 0.08);
    if (gr > 0.01) { radialArcs(vx, gy, vz, 3, 6, S.seed, gr, 0.05); zap(_e.x, _e.y, _e.z, vx, gy + 0.05, vz, S.seed + 5 + bph, 0.045, STORM, 0.5 * gr, 1, 17); lightCand(vx, gy + 0.6, vz, STORM, 14 * gr, 8); }
  }
  // Yama Pasha: the noose whirled and cast (.4), the loop on the neck (.6), one sharp pull (1.05), the shining soul drawn out
  // along the rope into his palm (1.3-2.3), the palm closes (2.6), the body sinks, the danda strikes the ground (3.1)
  function finShade(f, S, t, x, y, z, vx, vy, vz, hx, hy, hz, gy, dt) {
    limbPos(f, 0, _e);
    const nx = _nk.x, ny = _nk.y, nz = _nk.z, rope = bell(t, 0.2, 2.75, 0.1);
    if (rope > 0.01) {
      const reach = sm01((t - 0.3) / 0.3), pull = bell(t, 1.02, 1.25, 0.05), ex = _e.x + (nx - _e.x) * reach, ey = _e.y + (ny - _e.y) * reach + Math.sin(reach * Math.PI) * 0.4, ez = _e.z + (nz - _e.z) * reach, ck = camK(ex, ey, ez) * rope;
      ropePts(_e.x, _e.y, _e.z, ex, ey, ez, 14, 0.22 * (1 - pull) * reach, 0);
      bolts.poly(BP, 14, 0.07, 0.05, ROPE[0], ROPE[1], ROPE[2], (0.85 + 0.6 * pull) * ck, 1, camx, camy, camz);
      if (reach < 1) loopAt(ex, ey, ez, Math.cos(tm * 14), 0, Math.sin(tm * 14), 0, 1, 0, 0.3, 0.06, ROPE, ck, 0.1);
      else loopAt(nx, ny, nz, 1, 0, 0, 0, 0, 1, 0.1, 0.05, ROPE, ck, 0.05);      // the loop round the neck itself
      lightCand(ex, ey, ez, ROPE, 5 * rope, 1);
    }
    if (crossed(S, 0.6)) flash(nx, ny, nz, 0.2, 1.2, 0.2, ROPE, 0.9, 0);
    if (crossed(S, 1.05)) { flash(nx, ny, nz, 0.3, 2, 0.25, ROPE, 1, 1); motes(nx, ny, nz, 10, 0.2, CRIMSON, 0.8, 0.5); shakeAt(nx, ny, nz, 0.15); }
    const so = bell(t, 1.3, 2.62, 0.1);
    if (so > 0.01) {      // the soul: a small figure of light, as the texts tell it, drawn along the rope to his palm
      const u = 0.14 + 0.86 * sm01((t - 1.35) / 1.0), sx = vx + (_e.x - vx) * u, sy = vy + (_e.y - vy) * u + Math.sin(u * Math.PI) * 0.25, sz = vz + (_e.z - vz) * u;
      glow.push(sx, sy, sz, 0, 0, 0, 0.3, 0, 0, 1, 1, 1, 0.95 * so, 0.99);
      glow.push(sx, sy + 0.05, sz, 0, 0, 0, 0.85, 0, 0, SOUL[0], SOUL[1], SOUL[2], 0.45 * so, 0.99);
      glow.push(sx, sy, sz, 0, 0, 0, 1.8, 0, 0, WISP[0], WISP[1], WISP[2], 0.14 * so, 0.99);
      trailAdd(S.ft2, sx, sy, sz, 0.05);
      if (S.ft2.tn > 1) rib.strip(S.ft2.tr, S.ft2.tn, S.ft2.th, true, sx, sy, sz, tm, 0.35, 0.22, SOUL[0], SOUL[1], SOUL[2], 0.6 * so, 1, camx, camy, camz);
      const n = frate(S, 20, 25 * so, dt); if (n) motes(sx, sy, sz, n, 0.15, SOUL, 0.2, 0.5);
      lightCand(sx, sy, sz, SOUL, 16 * so, 4);
    } else S.ft2.tn = 0;
    if (crossed(S, 2.6)) { flash(_e.x, _e.y, _e.z, 0.3, 1.8, 0.3, SOUL, 0.9, 1); motes(_e.x, _e.y, _e.z, 12, 0.2, BONE, 0.6, 0.6); }
    const sk = sm01((t - 2.5) / 0.4);
    if (sk > 0.01) { _q.setFromAxisAngle(AY, S.seed); decals.add(mat(vx, gy + 0.045, vz, 1.6 * sk, 1, 1.6 * sk), D_SHADOW, 0, sk, S.seed, SHADE[0], SHADE[1], SHADE[2], 0); if (frate(S, 21, 10 * sk, dt)) wisps(vx, gy + 0.2, vz, 1, 0.6, DARKV, 0.55, 0.8, 1, 0.6); }
    if (crossed(S, 3.1)) { propTip(f, _c); const g = ground(_c.x, _c.y, _c.z); decal(D_RING, _c.x, g, _c.z, 0, 1, 0, 4, 0.7, CRIMSON); decal(D_SHADOW, _c.x, g, _c.z, 0, 1, 0, 1.6, 2.5, SHADE); flash(_c.x, g + 0.3, _c.z, 0.6, 4, 0.4, CRIMSON, 0.8, 1); wisps(_c.x, g + 0.2, _c.z, 8, 0.8, DARKV, 0.6, 0.9, 0.9, 0.6); shakeAt(_c.x, g, _c.z, 0.35); push(_c.x, g, _c.z, 4, 8, 3); }
  }

  // ---- emotes (docs/ROUND4.md section 5): the act's name is all that travels; the visuals follow its time
  function drawEmote(f, S, C, a, x, y, z, yaw, t, dt) {
    const el = f.el, fx = Math.sin(yaw), fz = Math.cos(yaw), gy = ground(x, y + 0.3, z);
    if (a === 'em_pranam') {      // folded hands and a bow; the halo flares
      const fl = bell(t, 0.6, 1.9, 0.25); headOf(f, _c);
      if (fl > 0.01) { glow.push(_c.x - fx * 0.18, _c.y + 0.05, _c.z - fz * 0.18, 0, 0, 0, 1.6, 0, 0, C[0], C[1], C[2], 0.28 * fl, 0.99); glow.push(_c.x - fx * 0.2, _c.y + 0.05, _c.z - fz * 0.2, 0, 0, 0, 1.1, 0, 0, GOLD[0], GOLD[1], GOLD[2], 0.5 * fl, 1.99); lightCand(_c.x, _c.y, _c.z, C, 8 * fl, 2); }
      if (crossed(S, 1.1)) flash(_c.x - fx * 0.2, _c.y, _c.z - fz * 0.2, 0.4, 2.4, 0.5, GOLD, 0.7, 1);
      if (fl > 0.3 && frate(S, 22, 10, dt)) motes(x, y + 0.2, z, 1, 0.6, GOLD, 0.8, 1.2);
    } else if (a === 'em_dhyana') {      // seated in the air in meditation; the mandala turns under him
      const k = sm01(t / 0.8); _q.setFromAxisAngle(AY, tm * 0.4 + S.seed);
      decals.add(mat(x, gy + 0.05, z, 1.9, 1, 1.9), D_MANDALA, 0, 0.8 * k, S.seed, C[0], C[1], C[2], 0);
      chestOf(f, _c);
      for (let i = 0; i < 6; i++) { const an = tm * 0.9 + i * 1.047; glow.push(_c.x + Math.cos(an) * 0.9, _c.y + 0.1 * Math.sin(tm * 2 + i), _c.z + Math.sin(an) * 0.9, 0, 0, 0, 0.12, 0, 0, C[0] * 0.5 + 0.5, C[1] * 0.5 + 0.5, C[2] * 0.5 + 0.5, 0.8 * k, 0.99); }
      glow.push(_c.x - fx * 0.2, _c.y + 0.6, _c.z - fz * 0.2, 0, 0, 0, 1.3, 0, 0, C[0], C[1], C[2], 0.15 * k, 0.99);
      lightCand(_c.x, _c.y, _c.z, C, 6 * k, 1);
    } else if (a === 'em_shankha') {     // he blows the conch: rings of sound in his element's colour
      limbPos(f, 1, _c);
      const on = bell(t, 0.45, 2.45, 0.1);
      if (on > 0.01) glow.push(_c.x, _c.y, _c.z, 0, 0, 0, 0.35, 0, 0, 1, 0.97, 0.9, 0.6 * on, 0.99);
      if (t > 0.5 && t < 2.4 && frate(S, 22, 2.4, dt)) { const o = txAdd(X_SOUND, _c.x, _c.y, _c.z, 7, 1, 1.0); o.e = el; }
    } else if (a === 'em_sign') emSign(f, S, C, el, x, y, z, gy, fx, fz, yaw, t, dt);
  }
  // a ring of the conch's sound spreading out from the conch (tx pool, e = element)
  function txSound(o, u, fresh, dt) {
    const C = elc(o.e), rr = 0.3 + o.r * Math.sqrt(u), a = 1 - u;
    ringAt(o.x, o.y, o.z, rr, 0.25 * a + 0.05, C, 0.8 * a, o.seed + u * 2, 0, 0);
    if (fresh) { const g = ground(o.x, o.y, o.z); decal(D_RING, o.x, g, o.z, 0, 1, 0, o.r, 1, C); }
  }
  // the signature emote of each deva
  function emSign(f, S, C, el, x, y, z, gy, fx, fz, yaw, t, dt) {
    if (el === 'fire') {      // Yajna: the havan kund before him, the fire kindled (.7), the offering (1.9), seven tongues leap
      const kx = x + fx * 0.95, kz = z + fz * 0.95, kg = ground(kx, y + 0.3, kz), app = sm01(t / 0.3) * (1 - sm01((t - 3.0) / 0.25));
      _q.setFromAxisAngle(AY, yaw); kunds.add(mat(kx, kg - 0.3 * (1 - app), kz, 1, 1, 1), 0.05, S.seed, 0, 0, 1, 1, 1, 1);
      const fire = sm01((t - 0.6) / 0.5) * app, leap = bell(t, 1.9, 2.7, 0.12);
      _q.identity();
      if (fire > 0.01) {
        flames.add(mat(kx, kg + 0.12, kz, 0.26, (0.55 + 0.5 * leap) * fire, 0.26), S.seed, 1, 4, 1, 1, 1, 1, 0.9 * fire);
        setDirQ(0, 1, 0); fireG.add(mat(kx, kg + 0.3, kz, 0.2 * fire, 0.2 * fire, 0.2 * fire), S.seed, 2, 0.6, 1, 1, 1, 1, 0.8 * fire);
        lightCand(kx, kg + 0.6, kz, FIRE, 14 * fire + 30 * leap, 4);
        if (frate(S, 22, 14 * fire, dt)) { P.fire.style(-3, 1.2, 0.03, 5, 1, 1); P.fire.emit(kx + rnd(-0.15, 0.15), kg + 0.4, kz + rnd(-0.15, 0.15), rnd(-0.3, 0.3), rnd(1.5, 3), rnd(-0.3, 0.3), rnd(0.5, 1), 0.04, 0.01, 1, 0.75, 0.4, 1); }
      }
      if (leap > 0.01) for (let i = 0; i < 7; i++) { const an = i * 0.8976 + S.seed, h = (1.3 + 0.5 * Math.sin(i * 2.3 + tm * 3)) * leap; flames.add(mat(kx + Math.cos(an) * 0.2, kg + 0.15, kz + Math.sin(an) * 0.2, 0.07, h, 0.07), S.seed + i, 1, 2, 1, 1, 1, 1, 0.9 * leap); }
      if (crossed(S, 1.9)) { flash(kx, kg + 0.8, kz, 0.4, 3, 0.35, FIRE, 0.9, 1); burst('fire', kx, kg + 0.4, kz, 40, 6, 0, 1, 0, 1.5, 1.2); }
    } else if (el === 'water') {      // Makara: his makara of water circles him and leaps
      const k = bell(t, 0.25, 3.0, 0.2); if (k < 0.01) return;
      const an = (t - 0.25) * 2.6 + yaw, rr = 2.1, lu = clamp((t - 2.05) / 0.8, 0, 1), h = 0.7 + 0.2 * Math.sin(t * 3) + 2.4 * 4 * lu * (1 - lu), dh = 2.4 * 4 * (1 - 2 * lu) / 0.8 * (lu > 0 && lu < 1 ? 1 : 0);
      const px = x + Math.cos(an) * rr, pz = z + Math.sin(an) * rr, py = gy + h;
      setDirQ(-Math.sin(an) * rr * 2.6, dh, Math.cos(an) * rr * 2.6);
      makaras.add(mat(px, py, pz, 0.9, 0.9, 0.9), S.seed, 0, 0, 2, WATER[0], WATER[1], WATER[2], 0.9 * k);
      trailAdd(S.ft, px, py, pz, 0.12);
      if (S.ft.tn > 1) rib.strip(S.ft.tr, S.ft.tn, S.ft.th, true, px, py, pz, tm, 0.5, 0.55, WTRAIL[0], WTRAIL[1], WTRAIL[2], 0.5 * k, 0.35, camx, camy, camz);
      const n = frate(S, 22, 40 * k, dt); P.water.style(12, 0.5, 0.03, 7, 0, 0);
      for (let i = 0; i < n; i++) P.water.emit(px + rnd(-0.3, 0.3), py + rnd(-0.2, 0.2), pz + rnd(-0.3, 0.3), rnd(-1, 1), rnd(0, 2), rnd(-1, 1), rnd(0.4, 0.7), rnd(0.04, 0.09), 0.02, 0.65, 0.88, 1, 0.9);
      if (crossed(S, 2.85)) { decal(D_SPLASH, px, gy, pz, 0, 1, 0, 1.6, 2.5, WATER); burst('water', px, gy + 0.3, pz, 40, 7, 0, 1, 0, 1.4, 1.2); }
      lightCand(px, py, pz, WATER, 6 * k, 1);
    } else if (el === 'earth') {      // Vasundhara: the palm on the earth (1.3): grass and flowers spring up round her, a sapling rises
      const px = x + fx * 0.55, pz = z + fz * 0.55, end = 1 - sm01((t - 3.0) / 0.25);
      if (crossed(S, 1.3)) { decal(D_RING, px, gy, pz, 0, 1, 0, 3, 1.2, LEAF); flash(px, gy + 0.2, pz, 0.4, 2.5, 0.5, LEAF, 0.6, 1); leaves(px, gy + 0.2, pz, 10, 1, 1.5, 1); }
      for (let i = 0; i < 14; i++) {
        const an = i * 2.4 + S.seed, rr = 0.5 + (i % 4) * 0.4, g = sm01((t - 1.3 - i * 0.05) / 0.45) * end; if (g < 0.01) continue;
        const tx2 = px + Math.cos(an) * rr, tz2 = pz + Math.sin(an) * rr;
        _q.setFromAxisAngle(AY, an * 3); tufts.add(mat(tx2, ground(tx2, y + 0.3, tz2), tz2, g, g * (0.8 + 0.25 * (i % 3)), g), 0, 0, 0, 0, 1, 1, 1, 1);
      }
      const sg = sm01((t - 1.5) / 1.2) * end;
      if (sg > 0.01) { const sx = x + fx * 1.2, sz = z + fz * 1.2; _q.setFromAxisAngle(AY, yaw + S.seed); saplings.add(mat(sx, ground(sx, y + 0.3, sz), sz, sg, sg, sg), 0, 0, 0, 0, 1, 1, 1, 1); }
      lightCand(px, gy + 0.5, pz, LEAF, 6 * end * sm01((t - 1.3) / 0.3), 1);
    } else if (el === 'wind') {       // Pavana: lifted in a seated spin; his antelope of wind runs a ring round him
      const k = bell(t, 0.4, 3.0, 0.2); if (k < 0.01) return;
      const an = (t - 0.4) * 2.8 + yaw, rr = 2.4, px = x + Math.cos(an) * rr, pz = z + Math.sin(an) * rr, pg = ground(px, y + 0.5, pz) + 0.15 * Math.abs(Math.sin(t * 7));
      setDirQ(-Math.sin(an), 0, Math.cos(an));
      antelopes.add(mat(px, pg, pz, 1, 1, 1), S.seed, 15, 0.55, 2, WIND[0], WIND[1], WIND[2], 0.85 * k);
      trailAdd(S.ft, px, pg + 0.9, pz, 0.12);
      if (S.ft.tn > 1) rib.strip(S.ft.tr, S.ft.tn, S.ft.th, true, px, pg + 0.9, pz, tm, 0.45, 0.5, WIND[0], WIND[1], WIND[2], 0.5 * k, 1, camx, camy, camz);
      ringAt(x, y + 0.8, z, 1.1, 0.22, WIND, 0.45 * k, tm * 8, 0, 0);
      if (frate(S, 22, 14 * k, dt)) { P.wind.style(0, 2, 0.05, 0, 1, 0); P.wind.emit(px, pg + 0.1, pz, rnd(-1, 1), rnd(0.5, 1.5), rnd(-1, 1), 0.4, 0.05, 0.02, 0.85, 1, 0.95, 0.8); }
    } else if (el === 'storm') {      // Indradhanush: the vajra raised (.7): thunder, the rainbow overhead, Airavata trumpets behind
      propTip(f, _e);
      if (crossed(S, 0.75)) {
        flash(_e.x, _e.y, _e.z, 0.5, 3, 0.2, BOLTW, 1, 0); arcAdd(A_STRIKE, _e.x + rnd(-2, 2), _e.y + 16, _e.z + rnd(-2, 2), _e.x, _e.y, _e.z, 0.4, 0.14, BOLTW, STORM, 2); shakeAt(x, y, z, 0.35);
        arcAdd(A_RAINBOW, x - fx * 1.2, gy + 0.6, z - fz * 1.2, fz, 0, -fx, 2.4, 3.8, WHITE, WHITE, 1);
      }
      const th = bell(t, 0.7, 1.5, 0.1);
      if (th > 0.01) { zap(_e.x, _e.y, _e.z, _e.x + brnd(-1, 1, S.seed), _e.y + brnd(0.8, 2, S.seed + 1), _e.z + brnd(-1, 1, S.seed + 2), S.seed + bph, 0.05, STORM, th, 1, 17); glow.push(_e.x, _e.y, _e.z, 0, 0, 0, 1.2, 0, 0, STORM[0], STORM[1], STORM[2], 0.4 * th, 0.99); lightCand(_e.x, _e.y, _e.z, STORM, 20 * th, 4); }
      const gk = bell(t, 0.4, 3.0, 0.3); if (gk > 0.01) ghostMount('airavata', S, x - fx * 3.4, gy, z - fz * 3.4, yaw, t - 0.7, gk, dt);
    } else if (el === 'shade') {      // Dharma Tula: the scales of judgment, weighed; the buffalo behind; the danda strikes (2.7)
      const sk = bell(t, 0.6, 3.0, 0.2);
      if (sk > 0.01) {
        limbPos(f, 0, _e); _q.setFromAxisAngle(AY, yaw); _ax.set(fx, 0, fz); _q2.setFromAxisAngle(_ax, 0.2 * Math.sin(t * 4.4) * bell(t, 0.9, 2.4, 0.2)); _q.premultiply(_q2);
        const ss = 1.45 * sk; scalesG.add(mat(_e.x, _e.y - 0.17, _e.z, ss, ss, ss), 0, 0, 0, 0, 1, 1, 1, 1);      // held high and large enough to read across the court
        glow.push(_e.x, _e.y - 0.3, _e.z, 0, 0, 0, 1.1, 0, 0, GOLD[0], GOLD[1], GOLD[2], 0.15 * sk, 0.99); lightCand(_e.x, _e.y, _e.z, GOLD, 8 * sk, 2);
      }
      const bk = bell(t, 0.3, 3.1, 0.3); if (bk > 0.01) ghostMount('buffalo', S, x - fx * 2.4, gy, z - fz * 2.4, yaw, 1e9, bk, dt);
      if (crossed(S, 2.7)) { propTip(f, _c); const g = ground(_c.x, _c.y, _c.z); decal(D_RING, _c.x, g, _c.z, 0, 1, 0, 4, 0.7, CRIMSON); decal(D_SHADOW, _c.x, g, _c.z, 0, 1, 0, 1.6, 2.5, SHADE); flash(_c.x, g + 0.3, _c.z, 0.6, 4, 0.4, CRIMSON, 0.8, 1); wisps(_c.x, g + 0.2, _c.z, 8, 0.8, DARKV, 0.6, 0.9, 0.9, 0.6); shakeAt(_c.x, g, _c.z, 0.3); }
    }
  }

  // ---- mounts (docs/ROUND4.md section 9): mounts.js models from a pool of four; the rider's own mount fades so he sees past it
  function useMount(kind, who) {
    let free = null;
    for (let i = 0; i < MNT.length; i++) {
      const M = MNT[i]; if (M.kind !== kind) continue;
      if (M.who === who && M.seen >= frame - 1) { M.seen = frame; return M; }
      if (!free && M.seen < frame - 1) free = M;
    }
    if (free) { free.who = who; free.seen = frame; free.t0 = tm; free.m.group.visible = true; }
    return free;
  }
  function mountOpacity(M, a) {
    a = a > 0.995 ? 1 : a < 0 ? 0 : a;
    if (Math.abs(a - M.op) < 0.01 && (a === 1) === (M.op === 1)) return;
    const was = M.op < 1, now = a < 1; M.op = a;
    for (let i = 0; i < M.mats.length; i++) { const m = M.mats[i]; m.opacity = a; if (was !== now) { m.transparent = now; m.depthWrite = !now; m.needsUpdate = true; } }
  }
  function mountsEnd() { for (let i = 0; i < MNT.length; i++) { const M = MNT[i]; if (M.seen !== frame && M.m.group.visible) { M.m.group.visible = false; M.who = null; mountOpacity(M, 1); } } }
  // Indra on Airavata (zone 'airavata'), Yama on his buffalo (zone 'buffalo'): the model under the rider, his seat height for
  // the ride act (f.seat, cosmetic), dust at the feet, lightning on Airavata, dark flame on the buffalo. false = no model free
  function drawMountZone(R, k, dt, kind) {
    const o = R.af || fById(R.owner); if (!o || !o.b || !Number.isFinite(o.b.x + o.b.y + o.b.z)) return false;
    const M = useMount(kind, o); if (!M) return false;
    const x = o.b.x, y = o.b.y, z = o.b.z, yaw = num(o.yaw, 0), fx = Math.sin(yaw), fz = Math.cos(yaw), vx = num(o.b.vx, 0), vz = num(o.b.vz, 0), sp = Math.sqrt(vx * vx + vz * vz);
    M.m.group.position.set(x, y, z); MO.speed = sp; MO.yaw = yaw; MO.t = num(R.age, 1e9); M.m.update(dt, MO);      // the rear plays at the start of the ride
    const ap = sm01(R.age / 0.2), vis = ap < k ? ap : k;
    M.m.setGhost((1 - vis) * 0.9 + (kind === 'airavata' ? 0.18 : 0.1));
    mountOpacity(M, o === ctx.me ? 0.85 * vis : vis);      // the camera rides above the seat (main.js), so the rider's own mount stays readable
    M.m.seat(_c); o.seat = Math.max(0, _c.y - y);
    if (R.isNew) { flash(x, y + 1.5, z, 0.8, 4, 0.35, kind === 'airavata' ? BOLTW : CRIMSON, 0.7, 1); if (kind === 'buffalo') wisps(x, y + 0.3, z, 10, 1, DARKV, 0.6, 1, 0.8, 0.6); shakeAt(x, y, z, 0.3); }
    const L = kind === 'airavata' ? 1.4 : 0.85, W = kind === 'airavata' ? 0.7 : 0.38, rx = fz, rz = -fx;
    if (R.fade === 0) {
      const n = rate(R, 0, 10 + sp * 2.5, dt);
      for (let i = 0; i < n; i++) { const s = (i & 1) ? 1 : -1, b = (i & 2) ? 1 : -1; smoke(x + fx * L * b + rx * W * s, y + 0.1, z + fz * L * b + rz * W * s, 1, 0.3, DUSTC, 0.42, 0.7, 0.8, 0.4); }
      if (sp > 4 && Math.random() < dt * 6) decal(kind === 'airavata' ? D_CRACK : D_SCUFF, x + rnd(-0.5, 0.5), ground(x, y + 0.5, z), z + rnd(-0.5, 0.5), 0, 1, 0, rnd(0.6, 1), 2, kind === 'airavata' ? EARTH : SHADE);
    }
    if (kind === 'airavata') {
      for (let i = 0; i < 3; i++) {
        const h = hash3(i, bph * 20, R.seed, 4), h2 = hash3(i, bph * 20, R.seed, 5), side = i - 1;
        zap(x + rx * side * 0.9 + fx * (h - 0.5) * 3, y + 2 + h2 * 1.5, z + rz * side * 0.9 + fz * (h - 0.5) * 3, x + rx * side * 1.9 + fx * (h2 - 0.3) * 3, y + 0.05, z + rz * side * 1.9 + fz * (h2 - 0.3) * 3, R.seed + i * 7, 0.05, STORM, 0.8 * k * (o === ctx.me ? 0.5 : 1), 1, 17);
      }
      lightCand(x + fx, y + 2.6, z + fz, BOLTW, 30 * k, 8);
      if (R.fade === 0) { const sp2 = rate(R, 1, 30, dt); if (sp2) sparks(x + rnd(-1, 1), y + rnd(0.5, 3.2), z + rnd(-1.5, 1.5), sp2, 4, STORM, 0.3); shakeAt(x, y, z, dt * 0.8); }
    } else {
      _q.identity();
      for (let i = 0; i < 4; i++) { const s = (i & 1) ? 1 : -1, b = (i & 2) ? 1 : -1; flames.add(mat(x + fx * L * b * 0.85 + rx * W * s, y, z + fz * L * b * 0.85 + rz * W * s, 0.2, 0.6 * k, 0.2), R.seed + i, 1, 3, 2, 1, 1, 1, 0.9 * k); }
      flames.add(mat(x - fx * 0.3, y + 1.0, z - fz * 0.3, 0.55, 0.8 * k, 0.55), R.seed + 7, 1, 5, 2, 1, 1, 1, 0.45 * k);
      lightCand(x + fx, y + 1, z + fz, CRIMSON, 12 * k, 3);
      if (R.fade === 0) { const m = rate(R, 1, 24, dt); if (m) motes(x + fx * 0.8, y + 0.1, z + fz * 0.8, m, 0.6, CRIMSON, 1.5, 0.5); }
    }
    return true;
  }
  // a mount that appears in an emote (Airavata trumpeting behind Indra, the buffalo standing behind Yama); tt: its rear time
  function ghostMount(kind, S, x, gy, z, yaw, tt, a, dt) {
    const M = useMount(kind, S); if (!M) return;
    M.m.group.position.set(x, gy, z); MO.speed = 0; MO.yaw = yaw; MO.t = tt; M.m.update(dt, MO);
    M.m.setGhost(kind === 'airavata' ? 1 : 0.5); mountOpacity(M, (kind === 'airavata' ? 0.55 : 1) * a);
    if (kind === 'airavata') { glow.push(x, gy + 2.2, z, 0, 0, 0, 4.5, 0, 0, BOLTW[0], BOLTW[1], BOLTW[2], 0.1 * a, 0.99); lightCand(x, gy + 2.5, z, BOLTW, 14 * a, 3); }
    else if (Math.random() < dt * 8 * a) wisps(x + rnd(-0.5, 0.5), gy + 0.1, z + rnd(-0.8, 0.8), 1, 0.4, DARKV, 0.5, 0.6, 0.8, 0.4);
  }

  // ---- props (destruct.js): burning props smoke and throw embers; stage changes get their dust, chips, sparks and sound
  function propFire(dt) {
    const D = ctx.arena && ctx.arena.destruct, L = D && D.list; if (!L || typeof L.length !== 'number') return;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p || !(p.burning > 0) || p.broken || !Number.isFinite(p.x + p.y + p.z)) continue;
      const dx = p.x - camx, dz = p.z - camz; if (dx * dx + dz * dz > 3600) continue;
      const h = clamp(num(p.h, 3), 0.5, 12), r = clamp(num(p.r, 0.6), 0.2, 4);
      if (Math.random() < dt * 14) { P.fire.style(-2.5, 1.2, 0.03, 5, 1, 1); P.fire.emit(p.x + rnd(-r, r), p.y + h * rnd(0.3, 1), p.z + rnd(-r, r), rnd(-0.6, 0.6), rnd(1.5, 3), rnd(-0.6, 0.6), rnd(0.8, 1.5), rnd(0.03, 0.06), 0.01, 1, 0.7, 0.35, 1); }
      if (Math.random() < dt * 3) smoke(p.x, p.y + h, p.z, 1, r, SOOT, 0.4, 1.2, 2, 1.4);
      lightCand(p.x, p.y + h * 0.6, p.z, FIRE, 22, 2); heatCand(p.x, p.y + h * 0.7, p.z, r * 1.5, 0.6, 0);
    }
  }
  function hookProps() { const D = ctx.arena && ctx.arena.destruct; if (!D || D === hookedD) return; hookedD = D; if (D.onStage === null || D.onStage === undefined) D.onStage = onStage; }
  function cue(name, x, y, z, v) {
    const s = ctx.sfx; if (!s || typeof s.play !== 'function' || !hasCam) return;
    const d = Math.sqrt((x - camx) * (x - camx) + (y - camy) * (y - camy) + (z - camz) * (z - camz)), k = clamp(1 - d / 50, 0, 1);
    if (k > 0.03) s.play(name, v * k);
  }
  // destruct.js calls this as a prop reaches a stage (1 cracks, 2 pieces lost, 3 collapse, 4 a toppled trunk lands); the
  // manager itself draws its pieces, its own dust and its fire
  function onStage(p, stage, info) {
    if (!p || !Number.isFinite(p.x + p.y + p.z)) return;
    const kind = str(p.kind), wood = kind === 'tree' || kind === 'stall' || kind === 'cart' || kind === 'crate', metal = kind === 'lamp', h = clamp(num(p.h, 2), 0.3, 12), r = clamp(num(p.r, 0.6), 0.2, 5);
    const ix = info && Number.isFinite(info.x) ? info.x : p.x, iy = info && Number.isFinite(info.y) ? info.y : p.y + h * 0.5, iz = info && Number.isFinite(info.z) ? info.z : p.z, el = info ? str(info.el) : '', C = wood ? DTRAIL : DUSTC;
    if (info && info.burn) { burst('fire', p.x, p.y + h * 0.6, p.z, 30, 4, 0, 1, 0, 1, 1.2); smoke(p.x, p.y + h * 0.8, p.z, 6, r, SOOT, 0.5, 1.2, 1.6, 1); cue('heavy', p.x, p.y, p.z, 0.4); return; }
    if (stage === 1) {
      for (let i = 0; i < 6; i++) debris(false, ix, iy, iz, rnd(-3, 3), rnd(1, 4), rnd(-3, 3), rnd(0.04, 0.09), ground(p.x, p.y + 0.5, p.z));
      smoke(ix, iy, iz, 3, r * 0.5, C, 0.4, 0.6, 0.9, 0.3);
      if (el === 'storm' || el === 'fire' || metal) sparks(ix, iy, iz, 14, 5, el === 'storm' ? STORM : LAMP, 0.3);
      cue('thud', ix, iy, iz, 0.6);
    } else if (stage === 2) {
      for (let i = 0; i < 12; i++) debris(false, ix + rnd(-r, r), iy + rnd(0, h * 0.3), iz + rnd(-r, r), rnd(-4, 4), rnd(2, 5), rnd(-4, 4), rnd(0.07, 0.16), ground(p.x, p.y + 0.5, p.z));
      smoke(ix, iy, iz, 7, r, C, 0.5, 1, 1.1, 0.4);
      if (kind === 'tree') leaves(p.x, p.y + h * 0.8, p.z, 14, r * 2, -0.5, 1.5);
      if (metal) sparks(ix, iy, iz, 20, 6, LAMP, 0.4);
      cue('heavy', ix, iy, iz, 0.6);
    } else if (stage === 3) {
      smoke(p.x, p.y + h * 0.3, p.z, 18, r * 1.8, C, 0.6, 2, 1.8, 0.8);
      for (let i = 0; i < 22; i++) debris(false, p.x + rnd(-r, r), p.y + rnd(0.2, h * 0.6), p.z + rnd(-r, r), rnd(-6, 6), rnd(2, 7), rnd(-6, 6), rnd(0.08, 0.22), ground(p.x, p.y + 0.5, p.z));
      flash(p.x, p.y + h * 0.4, p.z, 0.8, 3 + r * 2, 0.35, C, 0.6, 1);
      if (kind === 'tree') leaves(p.x, p.y + h * 0.7, p.z, 20, r * 2.5, 1, 3);
      decal(D_CRACK, p.x, ground(p.x, p.y + 0.5, p.z), p.z, 0, 1, 0, r * 2.2, 5, EARTH);
      shakeAt(p.x, p.y, p.z, 0.4); cue('heavy', p.x, p.y, p.z, 1); push(p.x, p.y + 1, p.z, r * 3, 10, 4);
    } else if (stage === 4) {      // the toppled upper part lands: a long line of dust where it struck
      const g = ground(ix, iy + 1, iz);
      for (let i = 0; i < 8; i++) { const u = i / 7; smoke(p.x + (ix - p.x) * u, g + 0.2, p.z + (iz - p.z) * u, 2, 0.8, C, 0.55, 1.4, 1.4, 0.6); }
      decalLine(D_CRACK, p.x, p.z, ix, iz, g, 1.2, 5, EARTH);
      if (kind === 'tree') leaves(ix, g + 0.5, iz, 24, 2.5, 2, 3);
      shakeAt(ix, g, iz, 0.55); cue('heavy', ix, g, iz, 1.1); push(ix, g + 0.5, iz, 4, 10, 4);
    }
  }

  // ------------------------------------------------------------ per record
  function drawRec(R, dt) {
    let k = 1;
    if (R.fade !== 0) {
      R.fade -= dt;
      if (R.fade <= 0) R.fade = -1;
      k = R.fade > 0 ? R.fade / R.fadeDur : 0;
      if (R.cat === 0) { R.x += R.vx * dt * 0.25; R.y += R.vy * dt * 0.25; R.z += R.vz * dt * 0.25; R.age += dt; }
      else R.age += dt;
    }
    if (k <= 0 && R.cat !== 0) return;
    if (R.cat === 0) {
      if (k > 0) drawShot(R, k, dt);
      else if (trailAlive(R, R.tl)) rib.strip(R.tr, R.tn, R.th, false, 0, 0, 0, tm, R.tl, R.tw * 0.6, R.tc[0], R.tc[1], R.tc[2], R.ta, R.tadd, camx, camy, camz);
    }
    else if (R.cat === 1) drawConstruct(R, k, dt);
    else drawZone(R, k, dt);
    R.isNew = false;
  }

  function update(dt) {
    dt = clamp(num(dt, 0.016), 0, 0.1);
    tm += dt; U.value = tm; frame++;
    const cam = ctx.cam;
    if (cam && cam.matrixWorld) { const e = cam.matrixWorld.elements; camx = e[12]; camy = e[13]; camz = e[14]; hasCam = true; } else hasCam = false;
    for (let i = 0; i < IGS.length; i++) IGS[i].begin();
    glow.begin(); rib.begin(); bolts.begin(); lcn = 0; hcn = 0; fistN = 0; bph = Math.floor(tm * 20) / 20;

    const sp = ctx.spells;
    if (sp) { syncList(0, sp.shots); syncList(1, sp.constructs); syncList(2, sp.zones); }
    if (sp && sp.events && typeof sp.events.length === 'number') for (let i = 0; i < sp.events.length; i++) handleEvent(sp.events[i]);

    for (let i = 0; i < liveN; i++) {
      const R = live[i];
      if (R.fade === 0 && R.seen !== frame) {   // gone from the simulation: fade, never pop
        R.fade = R.fadeDur;
        // a telegraph that ran its course: the thing it announced erupts here (pillar, spike, fissure, vacuum)
        if (R.cat === 2 && R.kind === 'telegraph' && !R.burst && R.life > 0 && R.age >= R.life - 0.15) teleEnd(R);
        if (maps[R.cat].get(R.key) === R) maps[R.cat].delete(R.key);
      }
      drawRec(R, dt);
      if (R.wp || R.wg) astra(R);
      if (R.fade < 0 && !(R.cat === 0 && trailAlive(R, R.tl))) {
        if (R.wg) astra(R, true);
        R.key = null; R.af = null; R.wp = ''; pool.push(R);
        live[i] = live[liveN - 1]; live[liveN - 1] = null; liveN--; i--;
      }
    }
    const fs = ctx.fighters;
    if (fs && typeof fs.length === 'number') for (let i = 0; i < fs.length; i++) { const f = fs[i]; if (f && typeof f === 'object') drawFighter(f, dt); }
    for (let i = 0; i < fliveN; i++) {
      const S = flive[i];
      if (S.seen !== frame) { fmap.delete(S.f); S.f = null; fpool.push(S); flive[i] = flive[fliveN - 1]; flive[fliveN - 1] = null; fliveN--; i--; }
    }
    for (let i = fistN; i < fists.length; i++) fists[i].visible = false;
    wrathWorld(dt); propFire(dt); hookProps(); mountsEnd();

    stepTx(dt); stepArcs(dt); stepFlashes(dt); stepDecals(dt); stepDebris(dt);
    for (let i = 0; i < PS.length; i++) PS[i].step(dt);
    flameCands(); pickLights(dt); pickHeat();
    for (let i = 0; i < IGS.length; i++) IGS[i].end();
    glow.end(); rib.end(); bolts.end();
  }

  // live counts for tests and the demo overlay
  function stats() {
    let parts = 0; for (let i = 0; i < PS.length; i++) parts += PS[i].n;
    let meshes = 0; root.traverse((o) => { if ((o.isMesh || o.isPoints) && o.visible) meshes++; });
    let mounts = 0; for (let i = 0; i < MNT.length; i++) if (MNT[i].m.group.visible) mounts++;
    return { records: liveN, fighters: fliveN, particles: parts, meshes, mounts, lights: lights.filter((l) => l.intensity > 0).length };
  }
  root.updateMatrixWorld(true);
  // groups: for tests (entity visuals vs. transient debris/decals/particles)
  const groups = { tx, arcs, orbs, clouds, vajras, staffs, elephants, buffalos, dutas, makaras, antelopes, hands, scalesG, kunds, saplings, tufts, iceBalls, skyC, mounts: MNT, bolts, decals, columns, rocks, chunks, ices, iceChunks, waterG, columnsW, waves, fireG, flames, sheets, funnels, crescs, discs, shields, glow, rib, fists, particles: P, lights };
  return { update, stats, root, groups, onStage };
}
