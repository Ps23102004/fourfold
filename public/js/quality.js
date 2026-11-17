// FOURFOLD — render quality: post chain, shadows, ambient occlusion, pool reflection, arena-lit environment, quality tiers.
// One pipeline for the game (main.js) and the arena demo. WebGL2 has no real-time ray tracing: these are the
// screen-space and baked stand-ins (GTAO from the scene's own depth, a planar mirror for the pool, a captured cube map).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { DEFAULTS as EXP, meterTiles, targetEV, makeState, stepExposure, median, highlightPull } from './exposure.js';

export const TIERS = ['low', 'medium', 'high', 'ultra'];
export const TIER_NAMES = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
// pr: pixel ratio cap; msaa: samples of the scene target; shadow: sun map size; box: the sun's shadow box edge in metres (it follows
// the local fighter and fades out over its outer 12%); soft: PCF radius in texels;
// ao: 0 off, else the AO buffer's share of the screen; refl: pool mirror's share of the screen (0 = sky only); grade: filmic grade + vignette
// bloom: the bloom chain's share of the frame (it is a wide blur, so half is not seen; saves 0.15-0.25 ms); aoN: GTAO samples per pixel; meter: metered auto exposure (see the exposure block below); lights: how many of vfx.js's point lights are on (scene.userData.fxLights; low: 4, measured 0.45 ms under 6 with six fighters); heat: screen-space shimmer behind fire and wind
export const CFG = {      // exported for tools and live tuning (dev: import it and edit, then setTier)
  low:    { pr: .8,   msaa: 0, shadow: 2048, box: 50, soft: 1,   ao: 0,  aoN: 0,  refl: 0,   grade: false, lights: 4,  heat: false, meter: true, bloom: .5 },
  medium: { pr: 1,    msaa: 2, shadow: 2048, box: 50, soft: 1.5, ao: 0,  aoN: 0,  refl: 0,   grade: true,  lights: 8,  heat: false, meter: true, bloom: 1 },
  high:   { pr: 1.15, msaa: 2, shadow: 2048, box: 70, soft: 2,   ao: .5, aoN: 8,  refl: 0,   grade: true,  lights: 10, heat: true,  meter: true, bloom: .5 },
  ultra:  { pr: 1.3,  msaa: 2, shadow: 4096, box: 70, soft: 2,   ao: .5, aoN: 12, refl: .4,  grade: true,  lights: 12, heat: true,  meter: true, bloom: .5 },
};
// 2026-11-15 (Chrome, M3 Pro, 1512x900 Retina, six fighters fighting, 25 s after settling): high ran 33-47 fps and ultra
// 38-51 with p95 frames of 33-67 ms, medium 54-59. A frame drew 2.4-3.6 M triangles: each fighter is 70-80k skinned
// triangles and is drawn in the scene, the sun's shadow map and the pool mirror. Taking one feature away at a time on
// Swarga high: mirror off +6-8 fps and p95 16.8 ms, AO off +5, a 2048 shadow map +5, heat off +2, pixel ratio 1.0 none
// (not fill bound). So: high's sun map is 2048 over the same 70 m box (3.4 cm texels, under PCF 2; the box is the shadows'
// reach round the player, kept for picture stability, test-arena.mjs), AO samples 12 -> 8 (high)
// and 16 -> 12 (ultra), and the mirror is drawn every other frame (MIRROR_EVERY). Then, on the new build: the mirror was
// still the cost that decides a frame where the pool is big on screen (Samudra high: 46.5 fps with it, 59.8 and p95 16.7 ms
// without), so high reflects the sky and the environment like medium, and the planar mirror is ultra's alone.
const MIRROR_EVERY = 2;
export const SHADOW_BOX = Object.fromEntries(TIERS.map((t) => [t, CFG[t].box]));

// the sun's shadow fades to lit over the outer 12% of its box instead of stopping at a hard line: the box follows the
// fighter, so a hard edge sweeps over roofs and walls as they fly. Patched into the shared chunk before anything compiles;
// only the 2D getShadow (directional and spot) is touched, point-light cube shadows keep their own.
{
  const src = THREE.ShaderChunk.shadowmap_pars_fragment, cut = src.indexOf('float getPointShadow'), head = cut > 0 ? src.slice(0, cut) : src;
  const FADE = 'return mix( 1.0, shadow, shadowIntensity * clamp( min( min( shadowCoord.x, 1.0 - shadowCoord.x ), min( shadowCoord.y, 1.0 - shadowCoord.y ) ) / 0.12, 0.0, 1.0 ) );';
  if (!head.includes('/ 0.12, 0.0, 1.0 )')) THREE.ShaderChunk.shadowmap_pars_fragment = head.split('return mix( 1.0, shadow, shadowIntensity );').join(FADE) + (cut > 0 ? src.slice(cut) : '');
}
const KEY = 'fourfold.quality';

// a first guess from the GPU's name: integrated / software GPUs and phones start low, Apple silicon and discrete cards high
export function guessTier(renderer) {
  let name = '';
  try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch { /* no info: stay in the middle */ }
  if (/swiftshader|llvmpipe|software|mali|adreno|powervr/i.test(name) || /Android|iPhone|iPad/.test(navigator.userAgent)) return 'low';
  if (/apple m\d|apple gpu|nvidia|geforce|rtx|radeon rx|radeon pro/i.test(name)) return 'high';
  return 'medium';     // Intel / AMD integrated and anything unknown
}

// warm highlights, cool shadows, a touch of saturation and a soft vignette; runs in linear light before tone mapping.
// r6: highlight gamut compression: where the brightest channel passes ~0.5 (exposed linear, uExp = the pipeline's
// exposure) the colour eases toward its own luminance (up to 60% at 1.5): a red-lit skin highlight no longer clips its red
// channel flat (Naraka: 1.8% -> 0.9% of a body), while the scene's overall saturation measures unchanged (0.99 -> 0.99)
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: .22 }, uExp: { value: 1 } },
  vertexShader: 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse;
uniform float uVig; uniform float uExp;
varying vec2 vUv;
void main(){
  vec4 t = texture2D(tDiffuse, vUv); vec3 c = t.rgb;
  { vec3 x = c * uExp; float m = max(x.r, max(x.g, x.b)), lx = dot(x, vec3(.2126, .7152, .0722)); c = mix(x, vec3(lx), smoothstep(.5, 1.5, m) * .6) / uExp; }
  float l = dot(c, vec3(.2126, .7152, .0722)), hi = smoothstep(.05, .9, l);
  c *= mix(vec3(.96, .985, 1.05), vec3(1.035, 1., .955), hi);      // split tone
  c = max(mix(vec3(l), c, 1.06), 0.);                                 // a little saturation
  vec2 q = vUv - .5; c *= 1. - uVig * smoothstep(.25, .85, dot(q, q) * 2.2);
  gl_FragColor = vec4(c, t.a);
}`,
};

// heat shimmer / wind warp: offsets the lookup of the lit scene around up to 8 sources that vfx.js publishes in
// scene.userData.fxHeat (world x, y, z, radius, strength, kind). Only pixels at or behind a source's near side move,
// so a fighter standing in front of a fire stays sharp; the HUD is DOM and never passes through here.
const NHEAT = 8;
const HeatShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uS: { value: Array.from({ length: NHEAT }, () => new THREE.Vector4()) },
    uK: { value: Array.from({ length: NHEAT }, () => new THREE.Vector4()) }, uN: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, cameraNear: { value: .1 }, cameraFar: { value: 1000 } },
  vertexShader: 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `#include <packing>
uniform sampler2D tDiffuse; uniform sampler2D tDepth;
uniform vec4 uS[${NHEAT}]; uniform vec4 uK[${NHEAT}]; uniform int uN; uniform float uTime; uniform float uAspect; uniform float cameraNear; uniform float cameraFar;
varying vec2 vUv;
void main(){
  float vz = -perspectiveDepthToViewZ(texture2D(tDepth, vUv).x, cameraNear, cameraFar);
  vec2 off = vec2(0.);
  for (int i = 0; i < ${NHEAT}; i++) {
    if (i >= uN) break;
    vec4 s = uS[i]; vec4 k = uK[i];
    vec2 q = (vUv - s.xy) * vec2(uAspect, 1.) / s.z;
    float behind = smoothstep(s.w - k.z * 1.3, s.w - k.z * .3, vz);
    if (k.y < .5) {
      q.y = (q.y - .55) / 1.8;      // hot air rises: the shimmer stands mostly above the flames
      float f = (1. - smoothstep(.25, 1., length(q))) * behind;
      vec2 w = vec2(sin(vUv.y * 140. - uTime * 8. + sin(vUv.x * 47. + uTime * 2.3) * 2.6) + .5 * sin(vUv.y * 311. + vUv.x * 97. - uTime * 13.),
                    cos(vUv.x * 113. + vUv.y * 71. - uTime * 6.1) + .5 * cos(vUv.x * 257. - uTime * 11.));
      off += w * f * k.x * .0013;
    } else {
      float r = length(q), f = (1. - smoothstep(.3, 1., r)) * behind;
      off += vec2(-q.y, q.x) / max(r, .05) * f * k.x * .005 * (.6 + .4 * sin(r * 11. - uTime * 9.));
    }
  }
  gl_FragColor = texture2D(tDiffuse, vUv + off);
}`,
};

// ---- exposure (one owner: this file). The frame is scene-linear HDR until OutputPass, which applies the ONE exposure
// multiply (renderer.toneMappingExposure), the ONE tone map and the ONE sRGB conversion. Nothing else may set them.
// Meter: right after the scene pass (before heat, AO and bloom, so bloom never feeds back), a 64x36 target holds the
// log luminance of a stratified 4x4 grid of taps per texel, each tap clamped to [2^lo, 2^hi] (one lamp or bolt counts at
// most 8x white). Every METER_EVERY frames it is read back ASYNCHRONOUSLY (no pipeline stall) and exposure.js turns it into
// a centre-weighted log-average key. Target: STRENGTH (0.55) of the way from the metered key to the reference key EXP.key * KEY_GAIN
// (0.108: the mandir court at dusk meters about 0.09, so it stays near EV 0 / slightly lifted; Swarga meters ~0.42 and
// gets about -1.1 EV (0.7 gave -1.4 and an independent look called Swarga grey); Naraka ~0.008 would want +3 EV but the ceiling was EV 0 (now LIFT, with the highlight guard, below): measured, every lift of a dark realm
// clipped the lit fighters in front of its black rock (+0.5 EV: wrath 8-12% of the body clipped), so dark stays as authored), plus arena.exposure
// as a bias (an optional number on the arena object, default 1: 2 = one stop brighter), clamped to EV [EXP.minEV, EXP.maxEV]
// around BASE_EXPOSURE. The target is the median of the last 5 readings (~0.5 s), so a lightning flash or an awakening
// burst cannot pump the whole scene darker; then the eye adapts (exposure.js: faster when the scene got brighter, slower
// when it got darker, at most EXP.maxRate EV per second). The first reading after a (re)build snaps (no fade-in at load).
// Per tier (CFG meter): with the meter off the exposure is fixed at BASE_EXPOSURE * arena.exposure. It is on for every
// tier, low too: it costs one 64x36 pass and an async 9 KB read every 6 frames, and without it Swarga stays glaring on low. Live values: P.exposure ({ ev, target, key, on }).
// METER_EVERY: frames between readings. Each reading's getBufferSubData held the main thread ~3.5 ms (CPU profile, Chrome on
// an M3 Pro, 2026-11-15): every 6 frames that was a steady 5% of the frame budget and a beat in the frame times. Every 20
// frames (three readings a second) the five-reading median still spans under 2 s, well inside the eye's adaptation.
// 2026-11-15: LIFT and the highlight guard (exposure.js highlightPull). Measured in a six-fighter brawl on high (16 frames
// each): Naraka was 27% near-black (mean luma 31 of 255) with the other fighters at luma 15-27, hard to see against the
// rock, while a fighter beside a Mandir lamp had 16% of its body clipped and Samudra's sea and moon reached 4% near-white.
// The ceiling of EV 0 had been there because lifting a dark realm clipped its lit fighters; the guard now pulls the
// exposure down (up to 0.6 EV) whenever more than 3% of the frame would sit past the tone map's shoulder, so the meter
// may lift a dark realm by up to LIFT stops and still take it back where a lamp or a fire would clip.
// LIFT_KEY: only a scene metering darker than this is lifted (Naraka ~0.008, Samudra's shore ~0.035); the dusk mandir
// (~0.09) is not: a first version lifted it +0.3 EV and its near-white share went from 0.02% to 0.45%.
const LIFT = .6, LIFT_KEY = .05, EXP_OPTS = { maxEV: LIFT };
const BASE_EXPOSURE = 1.05, KEY_GAIN = .6, STRENGTH = .55, METER_W = 64, METER_H = 36, METER_EVERY = 20, LOG_LO = EXP.lo, LOG_HI = EXP.hi;
// Bloom: only true emitters. The threshold is in EXPOSED scene-linear (what the tone map sees), so lit stone and skin
// (under ~1.4 after exposure) never bloom whatever the arena's light level; the pass gets BLOOM_T / exposure each frame.
const BLOOM_T = 1.45, BLOOM_STRENGTH = .3, BLOOM_RADIUS = .45;
// Effects readability guard: scene.userData.fxCap is the most an effect layer stack may ADD at a pixel, in scene-linear
// units (vfx.js: clamp an additive layer's colour * opacity so the sum stays under it). It is FX_CAP exposed-linear,
// i.e. a bit above where the tone map rolls to near white, divided by the current exposure, so it follows the meter.
const FX_CAP = 3;
const MeterShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse;
varying vec2 vUv;
void main(){
  vec2 px = vec2(${METER_W}., ${METER_H}.), c = floor(vUv * px); float acc = 0.;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec3 t = texture2D(tDiffuse, (c + (vec2(float(i), float(j)) + .5) / 4.) / px).rgb;
    float y = dot(t, vec3(.2126, .7152, .0722));
    y = (y == y && y < 1e4) ? y : 0.;      // NaN / Inf: count as black, never poison the mean
    acc += clamp(log2(max(y, exp2(${LOG_LO}.))), ${LOG_LO}., ${LOG_HI}.);
  }
  gl_FragColor = vec4(vec3((acc / 16. - ${LOG_LO}.) / ${LOG_HI - LOG_LO}.), 1.);
}`,
};
class MeterPass extends Pass {
  constructor() { super(); this.needsSwap = false; this.rt = new THREE.WebGLRenderTarget(METER_W, METER_H, { depthBuffer: false }); this.q = new FullScreenQuad(new THREE.ShaderMaterial(MeterShader)); }
  render(r, w, rd) { this.q.material.uniforms.tDiffuse.value = rd.texture; const t0 = r.getRenderTarget(); r.setRenderTarget(this.rt); this.q.render(r); r.setRenderTarget(t0); }
  dispose() { this.rt.dispose(); this.q.dispose(); this.q.material.dispose(); }
}

// createPipeline: the one place that decides how a frame is drawn. opts: { arena, hash, auto (adaptive step-down), persist (localStorage) }
export function createPipeline(renderer, scene, camera, opts = {}) {
  const { arena = null, hash = '', auto = true, persist = true } = opts;
  const urlQ = (/[#&]q=(low|medium|high|ultra)/.exec(hash) || [])[1];
  let saved = null; try { saved = persist ? localStorage.getItem(KEY) : null; } catch { /* private mode */ }
  if (!TIERS.includes(saved)) saved = null;
  const P = { tier: urlQ || saved || guessTier(renderer), manual: !!(urlQ || saved), post: true, onTier: null, pixelRatio: 1 };
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;      // PCFSoft is PCF in r187; softness = shadow.radius
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.05;

  const size = new THREE.Vector2();
  const makeTarget = (samples) => { renderer.getDrawingBufferSize(size);
    return new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(size.x, size.y) }); };
  // r6 perf: the composer's ping-pong buffers are never multisampled. Only the scene pass draws into a multisampled target
  // (ScenePass below) and is copied out once: with MSAA on the composer's own buffers, every full-screen pass after the scene
  // (AO blend, bloom composite, grade, output) also wrote 4 samples and resolved them: measured at 2268x1350, high 27.3 ms
  // with MSAA 4 on every buffer vs 15.3 ms with none.
  const composer = new EffectComposer(renderer, makeTarget(0));
  let bloom = null, gtao = null, grade = null, heat = null, meter = null, msaa = -1, sceneDepth = null, scenePass = null;
  const copyMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform sampler2D tDiffuse;\nvarying vec2 vUv;\nvoid main(){ gl_FragColor = texture2D(tDiffuse, vUv); }' });
  const copyQ = new FullScreenQuad(copyMat);
  // msaa > 0: the scene into its own multisampled target (resolved colour + depth), then one copy into the chain's read buffer
  class ScenePass extends Pass {
    constructor(samples) { super(); this.needsSwap = false; renderer.getDrawingBufferSize(size);
      this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(size.x, size.y) }); }
    setSize(w, h) { this.rt.setSize(w, h); }
    render(r, w, rd) {
      r.setRenderTarget(this.rt); if (!r.autoClear) r.clear(); r.render(scene, camera); sceneDepth = this.rt.depthTexture;
      copyMat.uniforms.tDiffuse.value = this.rt.texture; r.setRenderTarget(rd); copyQ.render(r);
    }
    dispose() { this.rt.dispose(); }
  }
  // exposure state (see the block above createPipeline)
  const X = { s: makeState(0), hist: [], fresh: true, busy: false, n: 0, t: 0, key: NaN, buf: new Uint8Array(METER_W * METER_H * 4), lum: new Float32Array(METER_W * METER_H * 4) };
  P.exposure = { get ev() { return X.s.ev; }, get target() { return X.s.target; }, get key() { return X.key; }, get on() { return !!meter; }, get value() { return renderer.toneMappingExposure; } };
  P.settleExposure = () => { const t = median(X.hist); if (Number.isFinite(t)) X.s.ev = X.s.target = t; };      // dev / staged shots: skip the adaptation
  // the player's brightness setting (Options, saved): -1..+1 stops on top of the meter, for a bright room or a dim screen
  const BKEY = 'fourfold.brightness';
  P.userEV = 0; try { const v = persist ? +localStorage.getItem(BKEY) : 0; if (Number.isFinite(v)) P.userEV = Math.max(-1, Math.min(1, v)); } catch { /* private mode */ }
  P.setBrightness = (v) => { v = +v; if (!Number.isFinite(v)) return; P.userEV = Math.max(-1, Math.min(1, v)); try { if (persist) localStorage.setItem(BKEY, String(P.userEV)); } catch { /* private mode */ } };
  const evBias = () => { const b = arena && +arena.exposure; return (Number.isFinite(b) && b > 0 ? Math.log2(b) : 0) + P.userEV; };
  function readMeter() {
    if (!meter || X.busy || (++X.n < METER_EVERY && !X.fresh) || !renderer.readRenderTargetPixelsAsync) return;      // fresh (load, tier switch): read at once, so the first snap is not 20 frames late
    X.n = 0; X.busy = true; const m = meter;
    renderer.readRenderTargetPixelsAsync(m.rt, 0, 0, METER_W, METER_H, X.buf).then(() => {
      if (m !== meter) return;      // rebuilt meanwhile: a new epoch
      for (let i = 0; i < METER_W * METER_H; i++) { const y = 2 ** (LOG_LO + X.buf[i * 4] / 255 * (LOG_HI - LOG_LO)); X.lum[i * 4] = X.lum[i * 4 + 1] = X.lum[i * 4 + 2] = y; }
      const k = meterTiles(X.lum, METER_W, METER_H); if (!k.valid) return;
      X.key = k.key; let t = targetEV(k.key, { key: EXP.key * KEY_GAIN, strength: STRENGTH });      // arena.exposure is added after the median, in expose()
      if (t >= 0) t = Math.max(0, targetEV(k.key, { key: LIFT_KEY, strength: STRENGTH, maxEV: LIFT }));      // only a dark scene (under LIFT_KEY) is lifted
      if (Number.isFinite(t)) t -= highlightPull(X.lum, METER_W, METER_H, BASE_EXPOSURE * 2 ** (t + evBias()));      // the guard: see LIFT
      if (!Number.isFinite(t)) return;
      X.hist.push(t); if (X.hist.length > 5) X.hist.shift();
      if (X.fresh) { X.fresh = false; X.s.ev = X.s.target = t; }
    }).catch(() => { /* lost context or unsupported: hold the last exposure */ }).finally(() => { X.busy = false; });
  }
  function expose() {
    const now = performance.now(), dt = X.t ? Math.min(.25, (now - X.t) / 1000) : 0; X.t = now;
    if (meter) stepExposure(X.s, median(X.hist), dt, EXP_OPTS);
    const e = BASE_EXPOSURE * 2 ** ((meter ? X.s.ev : 0) + evBias());
    renderer.toneMappingExposure = e;
    if (bloom) bloom.threshold = BLOOM_T / e;
    if (grade) grade.uniforms.uExp.value = e;
    scene.userData.fxCap = FX_CAP / e;
  }

  // AO from the main pass's own depth: no second geometry pass, and things that do not write depth (sky, water, spell effects) are not occluders
  function makeAO(share, samples) {
    renderer.getDrawingBufferSize(size);
    const p = new GTAOPass(scene, camera, size.x, size.y, { depthTexture: composer.readBuffer.depthTexture });
    p.updateGtaoMaterial({ radius: .9, distanceExponent: 1.6, thickness: 1.2, scale: 1.6, samples });
    // fade AO out past ~25 m: normals rebuilt from far depth band into stripes, and distant contact shading is lost in the haze anyway
    p.gtaoMaterial.fragmentShader = p.gtaoMaterial.fragmentShader.replace('ao = pow(ao, scale);', 'ao = mix(pow(ao, scale), 1., smoothstep(18., 32., -viewPos.z));'); p.gtaoMaterial.needsUpdate = true;
    p.updatePdMaterial({ lumaPhi: 10, depthPhi: 3, normalPhi: 3, radius: 6, samples: 12 });
    p.blendIntensity = .85;
    p.share = share; const setSize = p.setSize.bind(p); p.setSize = (w, h) => setSize(Math.max(1, Math.round(w * p.share)), Math.max(1, Math.round(h * p.share)));
    const render = p.render.bind(p);
    p.render = (r, w, rd, dt, mask) => {      // the composer ping-pongs: read depth from whichever target the scene went into
      const d = sceneDepth || rd.depthTexture; if (d && p.gtaoMaterial.uniforms.tDepth.value !== d) { p.depthTexture = d; p.gtaoMaterial.uniforms.tDepth.value = d; p.pdMaterial.uniforms.tDepth.value = d; p.depthRenderMaterial.uniforms.tDepth.value = d; }
      render(r, w, rd, dt, mask);
    };
    p.setSize(size.x, size.y);
    return p;
  }

  // r6 perf: every pass is made once and kept; a tier switch only re-lists them. Disposing and re-creating them on each
  // switch released their programs (three frees a program when its last material goes) and recompiled bloom, GTAO, grade
  // and output in the first frame of every switch: 44 ms frames switching between already-visited tiers, 100+ ms on a first visit.
  const keep = {};
  // the passes a tier needs that are made on first use (kept from then on)
  function ensurePasses(c) {
    if (!c.msaa && !keep.rp) { const rp = keep.rp = new RenderPass(scene, camera), rpr = rp.render.bind(rp);
      rp.render = (r, w, rd, dt, mask) => { sceneDepth = rd.depthTexture; rpr(r, w, rd, dt, mask); }; }      // the target the scene drew into: AO and heat read its depth
    if (c.meter && !keep.meter) keep.meter = new MeterPass();
    if (c.heat && !keep.heat) { const h = keep.heat = new ShaderPass(HeatShader), hr = h.render.bind(h); h.render = (r, w, rd, dt, mask) => { h.uniforms.tDepth.value = sceneDepth || rd.depthTexture; hr(r, w, rd, dt, mask); }; }
    if (c.ao && !keep.gtao) keep.gtao = makeAO(c.ao, c.aoN || 12);
    if (!keep.bloom) {
      renderer.getDrawingBufferSize(size);
      const bl = keep.bloom = new UnrealBloomPass(size.clone(), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_T);
      // firefly guard: one pixel thousands of times over white (a tiny specular hit, a stray emissive) must not bloom into a sun.
      // Past 1e4 (or Inf / NaN: an MSAA resolve of such hot samples overflows half float) it is dropped, since one NaN blurred by bloom blacks out the whole screen.
      bl.share = 1; const bset = bl.setSize.bind(bl); bl.setSize = (w, h) => bset(Math.max(2, Math.round(w * bl.share)), Math.max(2, Math.round(h * bl.share)));
      const hp = bl.materialHighPassFilter; hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = (texel.r < 1e4 && texel.g < 1e4 && texel.b < 1e4) ? texel.rgb * min(1., 12. / max(max(texel.r, max(texel.g, texel.b)), 1e-4)) : vec3(0.);'); hp.needsUpdate = true;
    }
    if (c.grade && !keep.grade) keep.grade = new ShaderPass(GradeShader);
    if (!keep.out) keep.out = new OutputPass();
  }
  function build() {
    const c = CFG[P.tier];
    composer.passes.length = 0; ensurePasses(c);
    // the multisampled scene target is kept while the sample count stays (a tier switch does not reallocate it)
    if (c.msaa !== msaa) { msaa = c.msaa; if (scenePass) scenePass.dispose(); scenePass = msaa > 0 ? new ScenePass(msaa) : null; }
    composer.addPass(scenePass || keep.rp);
    meter = c.meter ? keep.meter : null; if (meter) composer.addPass(meter);
    X.fresh = true; X.hist.length = 0;
    heat = c.heat ? keep.heat : null; if (heat) { composer.addPass(heat); heat.enabled = false; }
    if (c.ao) { keep.gtao.share = c.ao; keep.gtao.updateGtaoMaterial({ samples: c.aoN || 12 }); }
    gtao = c.ao ? keep.gtao : null; if (gtao) composer.addPass(gtao);
    bloom = keep.bloom; bloom.share = c.bloom || 1; composer.addPass(bloom);      // addPass sizes it with the share
    grade = c.grade ? keep.grade : null; if (grade) composer.addPass(grade);
    composer.addPass(keep.out);
  }

  // sun shadow: map size, box and softness per tier (bias in texels so it scales with the map)
  function shadows() {
    const sun = arena && arena.sun; if (!sun) return;
    const c = CFG[P.tier], s = sun.shadow, h = c.box / 2;
    if (s.mapSize.x !== c.shadow) { s.mapSize.set(c.shadow, c.shadow); if (s.map) { s.map.dispose(); s.map = null; } }
    Object.assign(s.camera, { left: -h, right: h, top: h, bottom: -h }); s.camera.updateProjectionMatrix();
    const texel = c.box / c.shadow;
    s.radius = c.soft; s.normalBias = texel * 1.6; s.bias = -0.00008;
    arena.follow && arena.lastFollow && arena.follow(arena.lastFollow[0], arena.lastFollow[1]);
  }
  // every frame, after the arena's follow(): put the box centre on whole shadow texels of the CURRENT box and map, in the
  // light's own axes, so shadow edges never crawl. The arenas snap with their build-time size; this holds for any tier.
  const sd = new THREE.Vector3(), sx = new THREE.Vector3(), sy = new THREE.Vector3();
  function snapSun() {
    const sun = arena && arena.sun, lf = arena && arena.lastFollow; if (!sun || !lf || !sun.castShadow) return;
    const cam = sun.shadow.camera, t = (cam.right - cam.left) / sun.shadow.mapSize.x;
    sd.subVectors(sun.position, sun.target.position); const dist = sd.length(); if (!(dist > 0) || !(t > 0)) return; sd.divideScalar(dist);
    sx.set(0, 1, 0).cross(sd).normalize(); sy.crossVectors(sd, sx);
    const x = lf[0], z = lf[1], u0 = x * sx.x + z * sx.z, v0 = x * sy.x + z * sy.z, du = Math.round(u0 / t) * t - u0, dv = Math.round(v0 / t) * t - v0;
    sun.target.position.set(x + sx.x * du + sy.x * dv, sy.y * dv, z + sx.z * du + sy.z * dv);
    sun.position.copy(sun.target.position).addScaledVector(sd, dist);
    sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  }

  // ---- planar mirror for the temple pool (arena.mirror = { mesh(es), y, material uniforms })
  const mir = arena && arena.mirror, mcam = new THREE.PerspectiveCamera(), mrt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), fr = new THREE.Frustum(), m4 = new THREE.Matrix4();
  const bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  if (mir) for (const u of mir.uniforms) u.tRefl.value = mrt.texture;
  // uRefl blends 0..1 over a quarter second while the pool is on screen (effects or tier switched, camera crossing the
  // water plane), so the pool never flips between sky and mirror in one frame; off screen it simply follows.
  let reflK = 0, reflT = 0, mirN = 0;
  const bc = Array.from({ length: 4 }, () => new THREE.Vector4()), bq = [], bt = new THREE.Vector4();
  // the water's surface (the top of its box) seen by the mirror camera, as [x0, x1, y0, y1] in its clip space, or null
  // (it fills the view). The quad is clipped at the camera's near side first, so a pool running under the camera still crops.
  function poolRect() {
    const b = mir.box, y = b.max.y; m4.multiplyMatrices(mcam.projectionMatrix, mcam.matrixWorldInverse);
    for (let i = 0; i < 4; i++) bc[i].set(i === 1 || i === 2 ? b.max.x : b.min.x, y, i >= 2 ? b.max.z : b.min.z, 1).applyMatrix4(m4);
    bq.length = 0; const E = .05;
    for (let i = 0; i < 4; i++) {
      const p = bc[i], n = bc[(i + 1) & 3];
      if (p.w > E) bq.push(p.x / p.w, p.y / p.w);
      if ((p.w > E) !== (n.w > E)) { const t = (E - p.w) / (n.w - p.w); bt.copy(p).lerp(n, t); bq.push(bt.x / bt.w, bt.y / bt.w); }
    }
    if (!bq.length) return null;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < bq.length; i += 2) { x0 = Math.min(x0, bq[i]); x1 = Math.max(x1, bq[i]); y0 = Math.min(y0, bq[i + 1]); y1 = Math.max(y1, bq[i + 1]); }
    const mx = (Math.min(x1, 1) - Math.max(x0, -1)) * .12 + .04, my = (Math.min(y1, 1) - Math.max(y0, -1)) * .12 + .04;
    x0 = Math.max(-1, x0 - mx); x1 = Math.min(1, x1 + mx); y0 = Math.max(-1, y0 - my); y1 = Math.min(1, y1 + my);
    if (!(x1 > x0 && y1 > y0) || (x1 - x0) * (y1 - y0) > 3.6) return null;
    return [x0, x1, y0, y1];
  }
  function reflect(post = true) {
    if (!mir) return;
    const c = CFG[P.tier], now = performance.now(), dt = Math.min(.1, (now - reflT) / 1000); reflT = now;
    fr.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); const vis = fr.intersectsBox(mir.box);
    const want = post && c.refl > 0 && vis && camera.position.y > mir.y + .02 ? 1 : 0;
    reflK = vis ? (want > reflK ? Math.min(want, reflK + dt * 4) : Math.max(want, reflK - dt * 4)) : want;
    for (const u of mir.uniforms) u.uRefl.value = reflK;
    if (!(reflK > 0)) { mirN = 0; return; }
    // every other frame: the target keeps the last reflection (a frame old, under the ripples nobody sees it). The first
    // frame the pool comes on screen always draws, so it never shows an old viewpoint.
    if (mirN++ % MIRROR_EVERY !== 0) return;
    renderer.getDrawingBufferSize(size); const share = c.refl || .3, w = Math.max(64, Math.round(size.x * share)), h = Math.max(32, Math.round(size.y * share));
    if (mrt.width !== w || mrt.height !== h) mrt.setSize(w, h);
    // mirror the camera in the plane y = mir.y (Reflector.js maths, flat plane only)
    mcam.copy(camera); mcam.position.y = 2 * mir.y - camera.position.y;
    camera.getWorldDirection(v1); v2.copy(camera.position).add(v1); v2.y = 2 * mir.y - v2.y;
    mcam.up.set(0, 1, 0).applyQuaternion(camera.quaternion); mcam.up.y = -mcam.up.y;
    mcam.lookAt(v2); mcam.far = Math.min(camera.far, 260); mcam.updateProjectionMatrix(); mcam.updateMatrixWorld();
    // round 6 final: the mirror camera is cropped to the water's own rectangle in its view (plus a margin for the ripples)
    // and drawn into the matching corner of the target at the same texel density: what is not reflected in the water is
    // culled. Measured on the mandir court with six fighters at the pool: the mirror pass was ~2.7 ms of a 14 ms frame.
    let fx = 1, fy = 1; const cr = P.mirrorRect = P.noCrop ? null : poolRect();      // dev: inspect or switch off the crop
    if (cr) {
      const vw = Math.max(16, Math.round(w * (cr[1] - cr[0]) / 2)), vh = Math.max(16, Math.round(h * (cr[3] - cr[2]) / 2));
      cr[1] = cr[0] + vw / w * 2; cr[3] = cr[2] + vh / h * 2; fx = vw / w; fy = vh / h;      // whole texels
      m4.set(2 / (cr[1] - cr[0]), 0, 0, -(cr[1] + cr[0]) / (cr[1] - cr[0]), 0, 2 / (cr[3] - cr[2]), 0, -(cr[3] + cr[2]) / (cr[3] - cr[2]), 0, 0, 1, 0, 0, 0, 0, 1);
      mcam.projectionMatrix.premultiply(m4);
    }
    mrt.viewport.set(0, 0, Math.round(w * fx), Math.round(h * fy)); mrt.scissor.copy(mrt.viewport); mrt.scissorTest = fx < 1 || fy < 1;
    m4.makeScale(fx, fy, 1);
    const tm = mir.uniforms[0].uReflMat.value.copy(m4).multiply(bias).multiply(mcam.projectionMatrix).multiply(mcam.matrixWorldInverse);
    for (const u of mir.uniforms) u.uReflMat.value.copy(tm);
    plane.set(v1.set(0, 1, 0), -mir.y).applyMatrix4(mcam.matrixWorldInverse);      // oblique near plane: nothing under the water
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = mcam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    mcam.projectionMatrixInverse.copy(mcam.projectionMatrix).invert();
    const auto0 = renderer.shadowMap.autoUpdate, rt0 = renderer.getRenderTarget();
    for (const m of mir.meshes) m.visible = false;
    renderer.shadowMap.autoUpdate = shadowStale && auto0;      // the sun's map from the last frame is still good (unless a warm-up step drew part of the scene into it)
    renderer.setRenderTarget(mrt); renderer.clear(); renderer.render(scene, mcam);
    renderer.setRenderTarget(rt0); renderer.shadowMap.autoUpdate = auto0;
    for (const m of mir.meshes) m.visible = true;
  }

  // ---- environment: a cube map shot from the court itself (sky, peaks, lit stone, lamps), so gold reflects dusk and not a studio
  let envTex = null, envDue = 1;
  function captureEnv() {
    const crt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), cc = new THREE.CubeCamera(.5, 900, crt);
    cc.position.set(0, 3.2, 3); cc.updateMatrixWorld();
    const auto0 = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    if (mir) for (const m of mir.meshes) m.visible = false;
    cc.update(renderer, scene);
    if (mir) for (const m of mir.meshes) m.visible = true;
    renderer.shadowMap.autoUpdate = auto0;
    // clamp the hot spots (lamp flames, the havan fire) before blurring: a 20x-over-white texel turns every glossy gold edge into a firework
    const crt2 = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), s2 = new THREE.Scene();
    const sph = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: { t: { value: crt.texture } },
      vertexShader: 'varying vec3 vD;\nvoid main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform samplerCube t;\nvarying vec3 vD;\nvoid main(){ vec3 c = textureCube(t, normalize(vD)).rgb; float m = max(max(c.r, c.g), c.b); gl_FragColor = vec4(c.r < 1e4 && c.g < 1e4 && c.b < 1e4 ? c * min(1., 2.5 / max(m, 1e-4)) : vec3(0.), 1.); }' }));      // a NaN / Inf texel would smear over the whole map in the PMREM blur
    s2.add(sph); new THREE.CubeCamera(.1, 10, crt2).update(renderer, s2);
    sph.geometry.dispose(); sph.material.dispose(); crt.dispose();
    const pm = new THREE.PMREMGenerator(renderer), t = pm.fromCubemap(crt2.texture).texture; pm.dispose(); crt2.dispose();
    if (envTex) envTex.dispose(); envTex = t; scene.environment = t; scene.environmentIntensity = .6;
  }

  // heat sources (vfx.js) to screen space; with none on screen the pass is skipped and costs nothing
  const hv = new THREE.Vector3(), clock = { t0: performance.now() / 1000, last: performance.now() / 1000, getDelta() { const n = performance.now() / 1000, d = n - this.last; this.last = n; return d; }, getElapsedTime() { return performance.now() / 1000 - this.t0; } }, hc = [];
  function heatSetup() {
    if (!heat) return;
    const src = scene.userData.fxHeat, U = heat.uniforms; let n = 0;
    if (src && src.n > 0) {
      camera.updateMatrixWorld(); const e = camera.projectionMatrix.elements; hc.length = 0;
      for (let i = 0; i < src.n; i++) {
        const d = src.data, j = i * 6, r = d[j + 3];
        hv.set(d[j], d[j + 1], d[j + 2]).applyMatrix4(camera.matrixWorldInverse);
        const z = -hv.z; if (z < .3 || !(r > 0)) continue;
        hv.applyMatrix4(camera.projectionMatrix);
        const ru = r * e[5] / z * .5;
        if (Math.abs(hv.x) > 1 + ru * 4 || Math.abs(hv.y) > 1 + ru * 4) continue;
        hc.push([ru * Math.abs(d[j + 4]), hv.x * .5 + .5, hv.y * .5 + .5, Math.max(ru, .01), z, d[j + 4], d[j + 5], r]);
      }
      // more sources than slots: the biggest on screen win, and the last two slots are faded so a source dropping out of
      // the eight (or coming in) never switches its shimmer on or off in one frame
      if (hc.length > NHEAT) hc.sort((a, b) => b[0] - a[0]);
      for (const c of hc) { if (n >= NHEAT) break; const w = hc.length <= NHEAT ? 1 : n < NHEAT - 2 ? 1 : n === NHEAT - 2 ? .5 : .2;
        U.uS.value[n].set(c[1], c[2], c[3], c[4]); U.uK.value[n].set(c[5] * w, c[6], c[7], 0); n++; }
    }
    U.uN.value = n; heat.enabled = n > 0;
    if (n) { U.uTime.value = clock.getElapsedTime(); U.uAspect.value = camera.aspect || 1; U.cameraNear.value = camera.near; U.cameraFar.value = camera.far; }
  }

  // ---- shader warm-up. Lit materials compile one program per point-light count, and the tiers switch on different
  // numbers of vfx.js's lights (CFG lights), so the first switch to a tier recompiled every lit material in one frame:
  // measured 230-330 ms frozen frames (medium -> high, high -> ultra, medium -> low). The sun's shadow-map (depth)
  // programs carry the light count too (round 6 final: the 5 programs still compiled on a first visit were these). And a
  // compiled program still builds its GPU pipeline on its first real draw into a given kind of target (sample count, depth
  // attachment). So every 2 s, when the scene holds objects it did not hold at the last warm-up (load, fighters joining,
  // a first spell), each other tier gets, in the background: its light count compiled (KHR_parallel_shader_compile) in
  // ~10 ms slices, then everything drawn once into a 16x16 target of that tier's kind (and the pool mirror's) and into the
  // sun's shadow map in ~8 ms slices, then (once per session) its post passes compiled and drawn once inside a real frame.
  // Measured: every step 8-28 ms (one 118 ms outlier in 8 loads), first switch to any tier 27-49 ms with no new programs. The lights are switched only inside each step and restored
  // before the frame draws; three keeps every program per material. P.warm: the numbers of the runs so far.
  // 2026-11-15: the warm-up of the other three tiers ran whenever the scene's object count changed, so it ran as the match
  // began (six fighters joining): ~140 steps of 8-28 ms over the first seconds of every match, the stutter players saw.
  // Now all other tiers are warmed only while P.warmOthers is on (main.js: in the lobby and while the pause menu is open,
  // the only places a tier can be picked). In the court the current tier's new objects are compiled in the background
  // with no extra draws, plus, in automatic mode, the one tier below (where the step-down would go: a cold light count
  // there froze the game for 0.3-3.7 s, measured by switching the light count live).
  P.warmOthers = false;
  let warmSig = -1, warmBusy = false, warmT = 0, shadowStale = false, postDue = null;
  const warmedAt = {};      // tier -> the scene signature it was last warmed for
  let menuRun = false, runTiers = [];      // the running warm-up was started for a menu, for these tiers
  // the lobby or the pause menu closed while other tiers were warming: drop the rest; they warm again the next time a menu
  // is open. Run from the frame (P.render), so a step waiting on its post frame can never hold it. Measured before this:
  // a quick join carried 136 warm-up steps of up to 258 ms into the court.
  function cancelWarm() {
    for (const t of runTiers) delete warmedAt[t];
    steps.length = 0; menuRun = false;
    if (postDue) { const d = postDue; postDue = null; d.res(); }
  }
  const steps = [];
  const wrt = {}, wcam = new THREE.PerspectiveCamera(), WL = 31, postDone = new Set();
  const warmRT = (s, d) => wrt[s + d] || (wrt[s + d] = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: s, depthTexture: d ? new THREE.DepthTexture(16, 16) : null }));
  P.warm = { runs: 0, steps: 0, maxMs: 0, log: [] };
  const fxLights = () => (Array.isArray(scene.userData.fxLightObjs) ? scene.userData.fxLightObjs : []);
  const lightsOf = (t) => { const ls = fxLights(); return Math.min(ls.length, Math.max(2, CFG[t].lights)); };
  function lit(n, fn) {
    const ls = fxLights(), vis = ls.map((l) => l.visible), rt0 = renderer.getRenderTarget();
    try { ls.forEach((l, j) => { l.visible = j < n; }); fn(); }
    catch { /* hold: the switch compiles on demand as before */ }
    finally { ls.forEach((l, j) => { l.visible = vis[j]; }); renderer.setRenderTarget(rt0); }
  }
  // compile a list of objects as part of the scene: a stand-in "scene" that lists just them and holds no lights, so the
  // scene's own lights are counted once (compiling a real sub-tree with the scene as target counts its lights twice)
  function compileList(n, objs) {
    let p = null;
    lit(n, () => { renderer.setRenderTarget(composer.readBuffer); p = renderer.compileAsync({ traverse: (fn) => { for (const o of objs) fn(o); }, traverseVisible() {} }, camera, scene); });
    return p;
  }
  // dev / main.js: compile a new object (a fighter model) for the current tier before it is added, so it never stalls a frame
  P.precompile = (obj) => { if (!renderer.compileAsync) return Promise.resolve(); const objs = []; obj.traverse((o) => { if (o.material) objs.push(o); }); return compileList(lightsOf(P.tier), objs) || Promise.resolve(); };
  // draw a list of objects (and their shadows) once into a 16x16 target of the task's kind
  function warmDraw(task, part) {
    const lights = []; scene.traverseVisible((o) => { if (o.isLight) lights.push(o); });
    for (const l of fxLights()) if (!lights.includes(l)) lights.push(l);      // the effect lights lit() turns on must be on the camera's layer too (else ultra drew with high's 10)
    const fc = part.map((o) => o.frustumCulled);
    // a camera on its own layer draws just this part (children of a skipped object still draw: layers do not cull them), unculled.
    // The shadow map is drawn too (its depth programs carry the light count): it then holds only this part until the next
    // frame redraws it, so the pool mirror (drawn before the frame, with the map as it is) redraws it first (shadowStale)
    wcam.copy(camera); wcam.layers.set(WL);
    for (const o of part) { o.layers.enable(WL); o.frustumCulled = false; }
    for (const l of lights) l.layers.enable(WL);
    const au = renderer.shadowMap.autoUpdate;
    try {
      lit(task.n, () => {
        renderer.setRenderTarget(warmRT(task.s, 1)); renderer.render(scene, wcam); shadowStale = true;
        renderer.shadowMap.autoUpdate = false;
        if (task.m) { renderer.setRenderTarget(warmRT(0, 0)); renderer.render(scene, wcam); }
      });
    } finally {
      renderer.shadowMap.autoUpdate = au;
      part.forEach((o, i) => { o.layers.disable(WL); o.frustumCulled = fc[i]; });
      for (const l of lights) l.layers.disable(WL);
    }
  }
  // the first draw of a material also uploads its textures (things never yet on screen) and builds its GPU pipeline:
  // drawn in slices of 1/128 of the objects until ~8 ms went by, the rest in a following step (1/32 slices: 60-95 ms steps)
  const drawStep = (task, list) => Object.assign(() => {
    if (!list) { list = []; scene.traverseVisible((o) => { if (!o.isLight && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) list.push(o); }); list.k = Math.max(2, Math.ceil(list.length / 128)); }
    const t0 = performance.now();
    while (list.length && performance.now() - t0 < 8) { const part = list.splice(0, list.k).filter(inScene); if (part.length) warmDraw(task, part); }
    if (list.length) steps.unshift(drawStep(task, list));
  }, { what: 'draw' });
  // compile a list in slices until ~10 ms went by, then the rest in a following step: the first run after load compiles
  // every material for three other light counts (hundreds of programs), and one slice per step kept steps near 100-300 ms
  const compileStep = (n, list) => Object.assign(() => {
    const t0 = performance.now(), ps = [];
    while (list.length && performance.now() - t0 < 10) { const part = list.splice(0, 12).filter(inScene); if (part.length) ps.push(compileList(n, part)); }
    if (list.length) steps.unshift(compileStep(n, list));
    return Promise.all(ps);
  }, { what: 'compile' });
  // a tier's post materials, compiled the way their full-screen quads draw them (no lights, into a linear target)
  const pq = new FullScreenQuad(), pcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  function compilePost(t) {
    const c = CFG[t]; ensurePasses(c);
    const g = keep.gtao, mats = [keep.meter && keep.meter.q.material, keep.heat && c.heat && keep.heat.material, keep.grade && c.grade && keep.grade.material, c.msaa ? copyMat : null];
    if (c.ao) mats.push(g.gtaoMaterial, g.pdMaterial, g.blendMaterial, g.copyMaterial);
    const s0 = g && g.gtaoMaterial.defines.SAMPLES, rt0 = renderer.getRenderTarget(), ps = [];
    try {
      if (c.ao) g.updateGtaoMaterial({ samples: c.aoN || 12 });
      renderer.setRenderTarget(composer.readBuffer);
      for (const m of mats) if (m) { pq.material = m; ps.push(renderer.compileAsync(pq._mesh, pcam, pq._mesh)); }
    } finally { if (g && s0 !== undefined) g.updateGtaoMaterial({ samples: s0 }); renderer.setRenderTarget(rt0); }
    return Promise.all(ps);
  }
  const inScene = (o) => { while (o.parent) o = o.parent; return o === scene; };      // removed (and maybe disposed) since the run began: skip, never recompile it
  function warmLights() {
    const now = performance.now();
    if (warmBusy || !renderer.compileAsync || now < warmT) return;
    warmT = now + 2000;
    let sig = 0; scene.traverse((o) => { if (o.material) sig++; });
    // which other tiers to warm: all of them where one can be picked (P.warmOthers), else in automatic mode the one below
    // (the step-down's only move), else none; each is warmed again only after the scene changed since its last warm-up
    const i = TIERS.indexOf(P.tier), pick = P.warmOthers ? TIERS.filter((t) => t !== P.tier) : auto && !P.manual && i > 0 ? [TIERS[i - 1]] : [];
    const cold = pick.filter((t) => warmedAt[t] !== sig), fresh = sig !== warmSig;
    if (!fresh && !cold.length) return;
    warmSig = sig; warmBusy = true; P.warm.runs++;
    steps.length = 0; const all = []; scene.traverse((o) => { if (o.material && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) all.push(o); });
    if (fresh) steps.push(compileStep(lightsOf(P.tier), all.slice()));      // the current tier: programs only (a hidden effect's first cast then draws at once)
    for (const t of cold) {
      warmedAt[t] = sig;
      const c = CFG[t], task = { n: lightsOf(t), s: c.msaa, m: !!(mir && c.refl > 0) };
      // the frame's variant: a linear half-float target, so no tone map in the material
      steps.push(compileStep(task.n, all.slice()));
      steps.push(drawStep(task, null));
      // the post passes (GTAO and its sample count, heat, grade, the MSAA copy or the plain scene pass), once per session:
      // their programs compiled in the background, then the chain drawn once at this tier's size in a real frame (P.render
      // below; the frame then draws over it, so nothing on screen is ever drawn at the other tier)
      if (!postDone.has(t)) { steps.push(Object.assign(() => compilePost(t), { what: 'post compile' })); steps.push(() => new Promise((res) => { postDue = { t, res }; })); }
    }
    menuRun = P.warmOthers; runTiers = cold.slice();
    const next = () => {
      const f = steps.shift(); if (!f) { warmBusy = false; menuRun = false; return; }
      const t0 = performance.now(); let p = null;
      try { p = f(); } catch { /* skip the step */ }
      const ms = performance.now() - t0; P.warm.steps++; if (ms > P.warm.maxMs) { P.warm.maxMs = +ms.toFixed(1); P.warm.maxStep = f.what || '?'; } P.warm.log.push(+ms.toFixed(1)); if (P.warm.log.length > 200) P.warm.log.shift();
      Promise.resolve(p).catch(() => {}).then(() => setTimeout(next, 16));
    };
    next();
  }
  // one tier's post chain (its AO with its sample count, heat, grade), drawn once at the start of a frame at the CURRENT
  // size, after the steps before compiled its programs: the frame then draws over it, so nothing on screen is ever drawn
  // at the other tier. No resize, no shadow-map change and no rebuild: a first version switched tiers for this and back
  // (two resizes of every target and of the 4096 shadow map), 60-70 ms frames. The exposure and step-down are untouched.
  function warmPost(t) {
    const c = CFG[t], t1 = performance.now(), list = composer.passes.slice(), g = keep.gtao, s0 = g && g.gtaoMaterial.defines.SAMPLES;
    try {
      ensurePasses(c); composer.passes.length = 0;
      composer.addPass(scenePass || keep.rp); if (keep.meter) composer.addPass(keep.meter);
      if (c.heat) { composer.addPass(keep.heat); keep.heat.enabled = true; }
      if (c.ao) { keep.gtao.updateGtaoMaterial({ samples: c.aoN || 12 }); composer.addPass(keep.gtao); }
      composer.addPass(keep.bloom); if (c.grade) composer.addPass(keep.grade); composer.addPass(keep.out);
      composer.render();
    } catch { /* a failed warm-up only means the first switch compiles on demand */ }
    finally {
      composer.passes.length = 0; for (const p of list) composer.passes.push(p);
      if (keep.gtao && s0 !== undefined) keep.gtao.updateGtaoMaterial({ samples: s0 }); if (keep.heat && keep.heat !== heat) keep.heat.enabled = false;
      postDone.add(t);
    }
    const ms = performance.now() - t1; P.warm.log.push(+ms.toFixed(1)); if (ms > P.warm.maxMs) { P.warm.maxMs = +ms.toFixed(1); P.warm.maxStep = 'post frame ' + t; }
  }

  // ---- draw one frame
  P.render = () => {
    if (envDue && --envDue === 0) captureEnv();     // after the first frame: shadows and lights are live
    else if (!envDue) warmLights();
    postDone.add(P.tier);
    if (menuRun && !P.warmOthers) cancelWarm();
    if (postDue && P.post) { const d = postDue; postDue = null; if (d.t !== P.tier) warmPost(d.t); d.res(); }
    snapSun();
    // effects off: the mirror blends out to the sky (else it would show the last mirror frame from an old viewpoint)
    reflect(P.post); shadowStale = false;
    expose();
    if (!P.post) { renderer.render(scene, camera); return; }
    heatSetup();
    composer.render();
    readMeter();
  };
  P.setSize = (w, h) => { renderer.setSize(w, h, false); composer.setSize(w, h); };
  function applyPR(pr) { P.pixelRatio = pr; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); }

  let fpsT = 0, fpsN = 0, slowN = 0, crawlN = 0, coolT = 0;      // the step-down's counters (P.tick below)
  P.setTier = (t, manual = false) => {
    if (!TIERS.includes(t)) return;
    P.tier = t; scene.userData.fxLights = CFG[t].lights; if (manual) { P.manual = true; try { if (persist) localStorage.setItem(KEY, t); } catch { /* private mode */ } }
    applyPR(Math.min(devicePixelRatio || 1, CFG[t].pr));
    build(); shadows();
    fpsT = fpsN = slowN = crawlN = 0; coolT = Math.max(coolT, 3);      // a switch's own first frames never count toward a step-down
    P.onTier && P.onTier(t);
  };
  P.clearManual = () => { P.manual = false; try { localStorage.removeItem(KEY); } catch { /* private mode */ } };

  // ---- frame pacing. On a 120 Hz screen (every recent MacBook Pro) a frame of 9-17 ms (High and Ultra) lands on 120, 80 or
  // 60 fps from one moment to the next, and that swing reads as stutter even when the average is high. Capped, every frame
  // starts on the same beat: a steady 60. P.fpsCap: 0 = the screen's own rate (the pause menu's "Unlimited"); saved.
  const CAP_KEY = 'fourfold.fpscap';
  P.fpsCap = 60; try { const v = persist ? localStorage.getItem(CAP_KEY) : null; if (v !== null && Number.isFinite(+v) && +v >= 0) P.fpsCap = +v; } catch { /* private mode */ }
  P.setFpsCap = (n) => { P.fpsCap = n > 0 ? n : 0; try { if (persist) localStorage.setItem(CAP_KEY, String(P.fpsCap)); } catch { /* private mode */ } };
  // wraps the frame callback. The screen's own tick is measured (median of the last 30); only a screen at least ~2x the cap
  // is paced (120 and 144 Hz: every other tick), so a 60 or 90 Hz screen runs every tick as before. A tick sooner than
  // the cap allows (less half a tick of slack for jitter) is skipped; after a hitch the next tick runs at once.
  P.tickMs = 0;      // the screen's tick in ms (0 until measured)
  P.pace = (fn) => { let last = 0, prev = 0, n = 0; const ticks = [];
    return (t, xr) => {
      if (typeof t === 'number') {
        if (prev) { ticks.push(t - prev); if (ticks.length > 30) ticks.shift(); if (ticks.length >= 10 && n++ % 60 === 0) P.tickMs = [...ticks].sort((a, b) => a - b)[ticks.length >> 1]; }
        prev = t;
        const iv = P.fpsCap > 0 ? 1000 / P.fpsCap : 0, d = P.tickMs;
        if (iv && d > 0 && d < iv / 1.9 && t - last < iv - d / 2) return;
        last = t;
      }
      fn(t, xr);
    };
  };

  // slow frames: render a few fewer pixels, gently. Each step is 0.1 of pixel ratio, needs 6 s of slow frames (three 2 s
  // windows under 40 fps in a row) and waits 10 s after the last one; it stops at 80% of the tier's ratio (never under 0.8).
  // A whole tier is dropped only when that floor still runs under 30 fps for 10 s. Only ever downwards, so it cannot
  // thrash, and the picture does not keep changing under the player. A manual or URL choice is left alone. Every tier
  // switch restarts the counters and holds 3 s, so the frames right after a switch (target resizes) never count.
  P.tick = (raw) => {
    if (!auto || P.manual) return;
    coolT -= raw; if (coolT > 0) { fpsT = fpsN = 0; return; }      // frames inside a hold (after a switch or a step) never count
    fpsT += raw; fpsN++; if (fpsT < 2) return;
    const fps = fpsN / fpsT; fpsT = fpsN = 0;
    slowN = fps < 40 ? slowN + 1 : 0; crawlN = fps < 30 ? crawlN + 1 : 0;
    const i = TIERS.indexOf(P.tier), cap = Math.min(devicePixelRatio || 1, CFG[P.tier].pr), floor = Math.max(.8, +(cap * .8).toFixed(2));
    if (slowN >= 3 && P.pixelRatio - .1 >= floor - 1e-3) { applyPR(+(P.pixelRatio - .1).toFixed(2)); slowN = 0; coolT = 10; }
    else if (crawlN >= 5 && i > 0 && P.pixelRatio - .1 < floor - 1e-3) { P.setTier(TIERS[i - 1]); slowN = crawlN = 0; coolT = 10; }
  };
  P.stats = () => { const i = renderer.info.render; return { tier: P.tier, pixelRatio: P.pixelRatio, calls: i.calls, triangles: i.triangles }; };
  Object.defineProperty(P, 'composer', { get: () => composer });
  P.mirrorTarget = mrt;      // dev: inspect the pool mirror
  P.setTier(P.tier);
  return P;
}
