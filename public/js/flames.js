// FOURFOLD - flames.js: the one flame of every realm (diyas, torches, braziers, pyres). docs/ROUND4.md section 7.
//   const F = createFlames(scene, { max });  const i = F.add({ x, y, z, size, kind });  F.set(i, k, leanX, leanZ);
//   F.update(dt, time, camera) every frame;  F.sources: one record per flame { i, x, y, z, r, kind, size, k, lx, lz }.
// Two draw calls for all of them: the flames (camera-facing quads drawn by one shader: a soft glow, a body with rising
// tongues, a white-hot core, smoke over the big ones) and the embers that rise off the larger kinds (moved entirely in
// the vertex shader, so the CPU writes nothing per frame unless a strength or lean changes).
// Steady at any distance: the quad never shrinks under a few pixels; as a flame gets small on screen its noise detail
// fades and its light gathers into a soft round glow whose brightness per pixel is capped (no sub-pixel point that
// flickers through the bloom). Nothing here is random per frame: every motion is a smooth function of time and seed.
// Light: no PointLight per flame. Each frame the strongest few fires near the camera (diyas grouped by 4 m cell) are
// published as candidates in scene.userData.fxFlames; vfx.js gives them its pooled lights (eased, never popping) and
// its heat shimmer. F.level[i] is each flame's eased strength (k times its slow flicker) for an arena's own lights.
import * as THREE from 'three';
import { FX_GLSL, noiseTex } from './vfx.js';

// per kind, at size 1: flame height H and half width W (m), glow radius G, ember count, light, heat radius, tongue
// licking and turbulence (in half widths), rise speed. Kind index goes to the shader.
const KINDS = {
  diya: { id: 0, H: 0.075, W: 0.019, G: 0.12, em: 0, L: 1.1, heat: 0 },
  torch: { id: 1, H: 0.42, W: 0.1, G: 0.6, em: 4, L: 9, heat: 0.5 },
  brazier: { id: 2, H: 0.95, W: 0.3, G: 1.4, em: 10, L: 22, heat: 1.3 },
  pyre: { id: 3, H: 2.3, W: 0.85, G: 3.0, em: 22, L: 46, heat: 2.6 },
};
const LAMP = [1, 0.58, 0.26];
const NC = 16;      // light candidates published per frame

const VS = /* glsl */`
attribute vec4 iA;   // x, y, z, seed
attribute vec4 iS;   // H, W, kind, G
attribute vec4 iK;   // k, lean x, lean z
uniform float uRes;
varying vec2 vM; varying vec4 vP; varying vec4 vK; varying vec4 vE; varying vec3 vG;
#include <fog_pars_vertex>
void main() {
  float k = iK.x;
  if (k < 0.003) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }      // out: behind the far plane, no fragments
  float kc = min(k, 1.5), kind = iS.z;
  float H = iS.x * (0.45 + 0.55 * kc), W = iS.y * (0.8 + 0.2 * kc), G = iS.w * (0.7 + 0.3 * kc);
  vec3 up = normalize(vec3(iK.y, 1.0, iK.z));
  // the quad spans the flame's own height range: a little below the base (glow) up to the tip, or the smoke over it
  float hi = max((kind > 1.5 ? 1.8 : 1.2) * H, 0.35 * H + G), lo = min(-0.15 * H, 0.35 * H - G), cy = 0.5 * (hi + lo), hy = 0.5 * (hi - lo);
  vec3 C = iA.xyz + up * cy;
  vec3 V = cameraPosition - C; float dist = length(V); V /= max(dist, 0.0001);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 R = cross(up, V); float sinA = length(R);
  R = normalize(R + camR * 0.03);      // straight overhead the flame is drawn round, so the spin of R there never shows
  vec3 U = cross(V, R);
  float cosA = abs(dot(up, V));
  vec4 mvC = viewMatrix * vec4(C, 1.0);
  float ppm = projectionMatrix[1][1] * 0.5 * uRes / max(-mvC.z, 0.05);      // pixels per metre at the flame
  // far: the body's light gathers in a round core at least 1.6 px wide and the glow at least 2.5 px, both capped
  float rc = max(W * 1.3, 1.6 / ppm), rg = max(G, 2.5 / ppm);
  float ex = max(max(W * 2.2, G), 1.8 * max(rc, rg));
  float gy = (0.35 * H - cy) * sinA;      // the glow's centre in the quad
  float ey = max(hy * sinA + W * 2.2 * cosA, abs(gy) + 1.8 * max(rc, rg));
  vec3 wp = C + R * position.x * 2.0 * ex + U * position.y * 2.0 * ey;
  vM = vec2(position.x * 2.0 * ex, position.y * 2.0 * ey);
  float bodyPx = W * 2.0 * ppm;
  float det = smoothstep(2.5, 10.0, bodyPx), far = 1.0 - smoothstep(1.0, 3.0, bodyPx);
  // brightness gathered into the far core (energy of the body spread over the core), capped per pixel; diyas lower,
  // a whole row of them still reads as a line of light, not a white bar
  float corePk = min(1.24 * W * H / (rc * rc), kind < 0.5 ? 0.85 : 1.2);
  vP = vec4(H, W, sinA, cy);
  vK = vec4(k, kind, iA.w, det);
  vE = vec4(far, corePk, rc, rg);
  vG = vec3(G, gy, clamp((dist - 0.4) / 1.6, 0.15, 1.0));
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FS = /* glsl */`
varying vec2 vM; varying vec4 vP; varying vec4 vK; varying vec4 vE; varying vec3 vG;
#include <fog_pars_fragment>
void main() {
  float H = vP.x, W = vP.y, sinA = vP.z, cy = vP.w;
  float k = vK.x, kind = vK.y, seed = vK.z, det = vK.w;
  float far = vE.x, G = vG.x;
  // per kind: profile (base, tip), licking, turbulence, rise speed
  vec4 pr = kind < 0.5 ? vec4(0.5, 0.9, 2.4, 0.4) : kind < 1.5 ? vec4(0.35, 0.8, 2.0, 0.9) : kind < 2.5 ? vec4(0.25, 0.7, 1.7, 1.2) : vec4(0.2, 0.6, 1.6, 1.35);
  float turb = kind < 0.5 ? 0.35 : kind < 1.5 ? 0.95 : kind < 2.5 ? 1.25 : 1.45;
  float spd = kind < 0.5 ? 1.3 : kind < 1.5 ? 1.05 : kind < 2.5 ? 0.85 : 0.65;
  float t = uTime * spd + seed * 13.0;
  float fx = vM.x / W, fy = (cy + vM.y / max(sinA, 0.25)) / H;
  // two noise layers rising at different speeds (the coarse one warps the fine one), so tongues form, stretch and
  // break as they climb instead of a texture sliding up; a slow sway bends the whole flame from its base
  float tw = kind < 0.5 ? 0.5 : kind < 1.5 ? 0.9 : kind < 2.5 ? 1.5 : 2.1;      // tongues across the width
  vec2 q = vec2(fx * 0.1 * tw + seed * 0.71, fy * 0.3 - t * 0.5);
  float n1 = tnoise(q).r;
  float n2 = tnoise(q * vec2(2.4, 1.6) + vec2(0.31 + seed + (n1 - 0.5) * 0.45, -t * 0.7)).a;      // ridges: licking strands
  float sway = (tnoise(vec2(seed * 0.53 + 0.2, t * 0.045)).r - 0.5) * 2.0;
  float n = mix(0.5, n1 * 0.5 + n2 * 0.5, det);
  float yy = clamp(fy, 0.0, 1.0);
  float bend = sway * yy * yy * 0.45 + (n1 - 0.5) * pr.w * yy * det;
  float prof = pr.z * pow(clamp(fy + 0.05, 0.0, 1.0), pr.x) * pow(clamp(1.0 - fy, 0.0, 1.0), pr.y);
  float heatS = (1.0 - abs(fx - bend) / max(prof, 0.01)) * 1.05 * smoothstep(0.0, 0.12, prof) - yy * 0.42 + (n - 0.5) * turb * (0.35 + yy) * det;
  heatS *= smoothstep(-0.08, 0.04, fy);
  // seen from above: a round bed of fire, its tongues the same noise seen end on
  float rt = length(vM) / (W * 1.15);
  float heatT = (1.0 - rt) * 1.1 + (tnoise(vM / H * 0.3 + vec2(seed, -t * 0.3)).r - 0.5) * turb * 0.6 * det;
  float topK = 1.0 - smoothstep(0.3, 0.75, sinA);
  float heat = mix(heatS, heatT, topK), fyc = mix(fy, 0.3, topK);
  float a = smoothstep(0.02, 0.28, heat);
  float emit = smoothstep(0.2, 1.0, heat);
  // most of the body orange, yellow where it is hottest, a white-hot heart only low in the middle; the cool edges of
  // each tongue are dark red and cover a little, which is what separates one tongue from the next
  vec3 col = fireRamp(clamp(heat * 0.92, 0.0, 1.0)) * (0.22 + 0.8 * emit) * a;
  float core = smoothstep(0.72, 1.0, heat) * (1.0 - smoothstep(0.08, 0.5, fyc));
  col += vec3(1.0, 0.86, 0.6) * core * 0.4;
  if (kind < 0.5) col = mix(col, vec3(0.2, 0.32, 1.0) * a * 0.8, smoothstep(0.24, 0.0, fyc) * (1.0 - topK) * 0.55);      // the blue foot of a ghee flame
  float cover = a * 0.35 * (1.0 - emit);
  // smoke over braziers and pyres, lit from below by the fire
  if (kind > 1.5) {
    float sy = fy - 0.75, pw = 0.5 + max(sy, 0.0) * 0.8;
    float sn = tnoise(vec2(fx * (W / H) * 0.16 + seed * 1.3, fy * 0.14 - t * 0.2)).r * 0.65 + tnoise(vec2(fx * (W / H) * 0.4 - seed, fy * 0.3 - t * 0.33)).g * 0.35;
    float plume = 1.0 - smoothstep(0.3, 1.0, abs(fx - bend * 1.5 - sway * sy * 0.6) / (pw * 2.0));
    float dens = plume * smoothstep(0.3, 0.75, sn) * smoothstep(0.0, 0.4, sy) * (1.0 - smoothstep(0.35, 1.0, sy));
    dens *= 0.2 * det * (1.0 - topK) * min(k, 1.0);
    col += (vec3(0.03, 0.025, 0.022) + vec3(1.0, 0.33, 0.07) * 0.18 * (1.0 - smoothstep(0.0, 0.45, sy))) * dens;
    cover += dens;
  }
  col = min(col, vec3(1.6));
  // far: the round core and the glow carry the light (a calm, bounded spot)
  vec2 gc = vM - vec2(0.0, vG.y);
  vec3 farC = mix(vec3(1.0, 0.62, 0.25), vec3(1.0, 0.85, 0.6), 0.5) * vE.y * pow(max(1.0 - dot(gc, gc) / (vE.z * vE.z * 2.9), 0.0), 4.0);      // compact bells: exactly zero before the quad's edge
  col = mix(col, farC, far); cover *= 1.0 - far;
  float flick = 1.0 + (tnoise(vec2(seed * 0.9, t * 0.11)).g - 0.5) * 0.22 * det;
  float gl = (kind > 1.5 ? 0.09 : 0.15) * pow(G / vE.w, 2.0) * pow(max(1.0 - dot(gc, gc) / (vE.w * vE.w * 2.9), 0.0), 4.0);
  col = (col * flick + vec3(1.0, 0.45, 0.13) * gl) * min(k, 1.5) * vG.z;
  cover *= min(k, 1.0) * vG.z;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogF = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    col *= 1.0 - fogF * 0.92; cover *= 1.0 - fogF;
  #endif
  gl_FragColor = vec4(col, cover);
}`;

// embers: a streak rising from the fire, drifting, cooling; each lives a cycle and starts again at a new place
const EVS = /* glsl */`
attribute vec4 eA;   // x, y, z, seed of the flame
attribute vec4 eS;   // H, W, kind, ember index
attribute vec4 eK;   // k, lean x, lean z
uniform float uRes;
varying vec2 vQ; varying vec4 vC;
#include <fog_pars_vertex>
float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }      // no sin(): GPU sin of large arguments repeats
vec3 emberAt(float ph, float cyc, float j, float H, float W, vec2 lean) {
  float a = h1(cyc * 1.37 + j * 7.1), b = h1(cyc * 2.11 + j * 3.3), c = h1(cyc * 0.73 + j * 5.9);
  float hgt = H * (0.25 + ph * (1.1 + 1.6 * a));
  vec3 o = vec3((a - 0.5) * W * 1.4, hgt, (b - 0.5) * W * 1.4);
  o.x += sin(ph * 5.0 + c * 6.28) * W * 0.7 * ph + lean.x * hgt;
  o.z += cos(ph * 4.0 + a * 6.28) * W * 0.7 * ph + lean.y * hgt;
  return o;
}
void main() {
  float k = eK.x;
  if (k < 0.05) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float kc = min(k, 1.5), H = eS.x * (0.45 + 0.55 * kc), W = eS.y, j = eS.w * 1.618 + eA.w * 9.7;
  float life = (0.8 + h1(j) * 0.9) * (0.75 + 0.45 * sqrt(H));
  float u = uTime / life + h1(j + 0.5), ph = fract(u), cyc = floor(u);
  vec2 lean = eK.yz;
  vec3 p = eA.xyz + emberAt(ph, cyc, j, H, W, lean);
  vec3 p0 = eA.xyz + emberAt(max(ph - 0.04, 0.0), cyc, j, H, W, lean);
  vec4 mv = viewMatrix * vec4(p, 1.0), mv0 = viewMatrix * vec4(p0, 1.0);
  float ppm = projectionMatrix[1][1] * 0.5 * uRes / max(-mv.z, 0.05);
  float s = W * 0.022 + 0.005 + 0.004 * sqrt(H), a = kc * smoothstep(0.0, 0.08, ph) * pow(1.0 - ph, 1.4);
  float spx = s * ppm;
  if (spx < 1.5) { a *= spx * spx / 2.25; s = 1.5 / ppm; }      // too small to draw steadily: hold 1.5 px and fade instead
  vec2 d = mv.xy - mv0.xy; float dl = length(d);
  vec2 ax = dl > 0.00001 ? d / dl : vec2(0.0, 1.0), px = vec2(ax.y, -ax.x);
  mv.xy += px * position.x * 2.0 * s + ax * (position.y * 2.0 * (s + dl * 0.45) - dl * 0.22);
  vQ = position.xy * 2.0;
  vC = vec4(mix(vec3(1.0, 0.75, 0.38), vec3(0.9, 0.22, 0.04), ph) * 1.3, a);
  vec4 mvPosition = mv;
  gl_Position = projectionMatrix * mv;
  #include <fog_vertex>
}`;
const EFS = /* glsl */`
varying vec2 vQ; varying vec4 vC;
#include <fog_pars_fragment>
void main() {
  float x = abs(vQ.x), y = abs(vQ.y);
  float a = (1.0 - smoothstep(0.0, 1.0, x)) * (1.0 - y * y) * vC.a;
  vec3 c = vC.rgb * a;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      c *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      c *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
  gl_FragColor = vec4(c, 0.0);
}`;

const _v2 = new THREE.Vector2();
function hash(i, s) { const h = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return h - Math.floor(h); }

export function createFlames(scene, opts = {}) {
  const max = Math.max(1, Math.min(8192, opts.max | 0 || 1024)), maxE = Math.max(16, Math.min(16384, opts.embers | 0 || max * 4));
  const uTime = { value: 0 }, uRes = { value: 720 }, uNoise = { value: opts.noise || noiseTex() };
  const mkMat = (vs, fs) => new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime, uNoise, uRes },
    vertexShader: FX_GLSL + vs, fragmentShader: FX_GLSL + fs, fog: true,
    transparent: true, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const quad = new THREE.PlaneGeometry(1, 1);
  const mkGeo = (cap, names) => {
    const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    const at = names.map((nm) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); g.setAttribute(nm, a); return a; });
    g.instanceCount = 0;
    return { g, at };
  };
  const B = mkGeo(max, ['iA', 'iS', 'iK']), E = mkGeo(maxE, ['eA', 'eS', 'eK']);
  B.at[2].setUsage(THREE.DynamicDrawUsage); E.at[2].setUsage(THREE.DynamicDrawUsage);
  const body = new THREE.Mesh(B.g, mkMat(VS, FS)), embers = new THREE.Mesh(E.g, mkMat(EVS, EFS));
  body.name = 'flames'; embers.name = 'embers';
  for (const m of [body, embers]) { m.frustumCulled = false; m.renderOrder = 3; m.matrixAutoUpdate = false; }
  // the shaders size things in pixels: read the target's height as it is drawn (main view, mirror, any resolution)
  body.onBeforeRender = embers.onBeforeRender = (r) => { r.getDrawingBufferSize(_v2); uRes.value = _v2.y || 720; };
  if (scene) scene.add(body, embers);

  const sources = [], kTo = new Float32Array(max), kNow = new Float32Array(max), lxTo = new Float32Array(max), lzTo = new Float32Array(max),
    lxNow = new Float32Array(max), lzNow = new Float32Array(max), level = new Float32Array(max), e0 = new Int32Array(max), en = new Int32Array(max), kid = new Uint8Array(max);
  let n = 0, ne = 0, dirty = false;
  // light candidates: every torch / brazier / pyre is one; diyas are grouped by 4 m cell
  const groups = [], gmap = new Map();
  const cand = { n: 0, data: new Float32Array(NC * 6) }, cs = new Float32Array(NC);
  const reg = scene && scene.userData ? (scene.userData.fxFlames = Array.isArray(scene.userData.fxFlames) ? scene.userData.fxFlames : []) : null;
  if (reg) reg.push(cand);

  function writeK(i) {
    const a = B.at[2].array, j = i * 4; a[j] = kNow[i]; a[j + 1] = lxNow[i]; a[j + 2] = lzNow[i];
    const ea = E.at[2].array; for (let e = e0[i], m = e0[i] + en[i]; e < m; e++) { ea[e * 4] = kNow[i]; ea[e * 4 + 1] = lxNow[i]; ea[e * 4 + 2] = lzNow[i]; }
    dirty = true;
  }
  function add(o = {}) {
    const x = +o.x, y = +o.y, z = +o.z;
    if (n >= max || !Number.isFinite(x + y + z)) return -1;
    const K = KINDS[o.kind] || KINDS.torch, kind = KINDS[o.kind] ? o.kind : 'torch', s = Number.isFinite(+o.size) && +o.size > 0 ? Math.min(+o.size, 20) : 1;
    const i = n++, seed = hash(i, 1) * 10, k = Number.isFinite(+o.k) ? Math.max(0, Math.min(1.5, +o.k)) : 1;
    B.at[0].array.set([x, y, z, seed], i * 4); B.at[1].array.set([K.H * s, K.W * s, K.id, K.G * s], i * 4);
    kTo[i] = kNow[i] = k; lxTo[i] = lxNow[i] = lzTo[i] = lzNow[i] = 0; kid[i] = K.id;
    const m = Math.min(K.em, maxE - ne); e0[i] = ne; en[i] = m;
    for (let e = 0; e < m; e++, ne++) { E.at[0].array.set([x, y, z, seed], ne * 4); E.at[1].array.set([K.H * s, K.W * s, K.id, e], ne * 4); }
    sources.push({ i, x, y, z, r: Math.max(0.05, K.W * s * 1.4), kind, size: s, k, lx: 0, lz: 0 });
    // light: one candidate for a real fire, one per 4 m cell of diyas
    const L = K.L * s * (K.id === 0 ? 1 : s);
    const key = K.id === 0 ? Math.floor(x / 4) + ',' + Math.floor(y / 4) + ',' + Math.floor(z / 4) : 'f' + i;
    let g = gmap.get(key);
    if (!g) { g = { x: 0, y: 0, z: 0, L: 0, heat: 0, m: [], seed: hash(i, 7) * 6.28 }; gmap.set(key, g); groups.push(g); }
    const c = g.m.length; g.x = (g.x * c + x) / (c + 1); g.y = (g.y * c + y + K.H * s * 0.5) / (c + 1); g.z = (g.z * c + z) / (c + 1);
    g.L = Math.min(K.id === 0 ? 30 : 1e4, g.L + L); g.heat = Math.max(g.heat, K.heat * s); g.m.push(i);
    B.g.instanceCount = n; E.g.instanceCount = ne;
    for (const a of B.at) a.needsUpdate = true; for (const a of E.at) a.needsUpdate = true;
    writeK(i);
    return i;
  }
  function set(i, k, leanX = 0, leanZ = 0) {
    if (!(i >= 0 && i < n)) return;
    kTo[i] = Number.isFinite(k) ? Math.max(0, Math.min(1.5, k)) : kTo[i];
    lxTo[i] = Number.isFinite(leanX) ? Math.max(-1.5, Math.min(1.5, leanX)) : 0; lzTo[i] = Number.isFinite(leanZ) ? Math.max(-1.5, Math.min(1.5, leanZ)) : 0;
    const S = sources[i]; S.k = kTo[i]; S.lx = lxTo[i]; S.lz = lzTo[i];
  }
  let tAcc = 0;
  function update(dt, time, camera) {
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0;
    tAcc = Number.isFinite(time) ? time : tAcc + dt; uTime.value = tAcc;
    // strength and lean ease toward what was set (wrath pulls them over a few tenths of a second, never in one frame)
    const e = Math.min(1, dt * 4);
    for (let i = 0; i < n; i++) {
      const dk = kTo[i] - kNow[i], dx = lxTo[i] - lxNow[i], dz = lzTo[i] - lzNow[i];
      if (dk * dk + dx * dx + dz * dz > 1e-8) {
        kNow[i] = Math.abs(dk) < 4e-3 ? kTo[i] : kNow[i] + dk * e; lxNow[i] += Math.abs(dx) < 1e-3 ? dx : dx * e; lzNow[i] += Math.abs(dz) < 1e-3 ? dz : dz * e;
        writeK(i);
      }
    }
    if (dirty) { B.at[2].needsUpdate = true; E.at[2].needsUpdate = true; dirty = false; }
    // the candidates: the NC most important fires (strength over distance), each with a slow, smooth flicker
    let cx = 0, cy = 0, cz = 0;
    if (camera && camera.matrixWorld) { const m = camera.matrixWorld.elements; cx = m[12]; cy = m[13]; cz = m[14]; }
    cand.n = 0;
    const D = cand.data;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]; let kk = 0;
      for (let j = 0; j < g.m.length; j++) kk += kNow[g.m[j]];
      kk /= g.m.length;
      const fl = 1 + 0.06 * Math.sin(tAcc * 2.3 + g.seed) + 0.04 * Math.sin(tAcc * 3.7 + g.seed * 2.1);
      for (let j = 0; j < g.m.length; j++) level[g.m[j]] = kNow[g.m[j]] * fl;
      const I = g.L * kk * fl; if (I < 0.3) continue;
      const dx = g.x - cx, dy = g.y - cy, dz = g.z - cz, p = I / (1 + (dx * dx + dy * dy + dz * dz) / 400);
      let slot = cand.n;
      if (slot >= NC) { slot = 0; for (let s = 1; s < NC; s++) if (cs[s] < cs[slot]) slot = s; if (cs[slot] >= p) continue; } else cand.n++;
      cs[slot] = p; const o = slot * 6;
      D[o] = g.x; D[o + 1] = g.y; D[o + 2] = g.z; D[o + 3] = I; // shimmer only near the camera: a far fire's heat would be a crawl of pixels seen from across the realm or from above
      const d2 = dx * dx + dy * dy + dz * dz, hk = Math.max(0, Math.min(1, (900 - d2) / 500));
      D[o + 4] = g.heat * Math.min(kk, 1.5) * (hk > 0 ? 1 : 0); D[o + 5] = Math.min(1, I / 40) * hk;
    }
  }
  function dispose() {
    if (reg) { const j = reg.indexOf(cand); if (j >= 0) reg.splice(j, 1); }
    for (const m of [body, embers]) { if (m.parent) m.parent.remove(m); m.geometry.dispose(); m.material.dispose(); }
    quad.dispose();
  }
  return { add, set, update, dispose, sources, level, cand, meshes: [body, embers], get count() { return n; }, get embers() { return ne; } };
}
