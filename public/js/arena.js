// FOURFOLD — the Court of Four. A Himalayan mountain-top mandir courtyard at dusk above a sea of cloud.
// Owns: sky, fog, every light, the static colliders, water, braziers, the destructible props (destruct.js), the
// fires (flames.js), banner spots, ambient life.
// Layout (north = -z, east = +x): the old court, main floor y = 0 inside x,z in [-23, 23]; the kund (a stepped
// tank) in the centre; terrace (y 2.5) and the mandapa with its shikhara to the north; balcony (y 2.5) under the
// torana to the south; cliffs east and west, the west one with a bay crossed by a rope bridge to an outlying rock
// with a chhatri. Shrines on the diagonals: Fire NE (havan kund), Water NW (gomukh), Earth SE (rock), Wind SW.
// Round the court (round 4, about 2.3 times the floor): east over a chasm (two bridges) the ghat quarter, a great
// stepped tank with lamps on every step; west over two causeways the garden of trees and small shrines; south
// through the torana the bazaar street (y 2.5) of havelis, stalls and carts; north, behind the temple and up broad
// stairs from the walled gardens, the upper terrace (y 5).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createDestruct, STYLES } from './destruct.js';
import { createFlames } from './flames.js';
import { SEALS } from './seals.js';

const PI = Math.PI, TAU = PI * 2;
const SUN_DIR = new THREE.Vector3(-0.36, 0.36, 0.86).normalize();   // the light: low sun in the south-south-west
const SUN_DISC = new THREE.Vector3(SUN_DIR.x, 0.12, SUN_DIR.z).normalize();   // where the sky draws it: just over the peaks
const SHADOW_HALF = 25, SHADOW_MAP = 2048;
// the shadow camera's right and up axes (it looks down -SUN_DIR with world up), for texel snapping
const LX = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize(), LY = SUN_DIR.clone().cross(LX);

// ---------- small deterministic helpers ----------
function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hash3(x, y, z) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), fx), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), fx), fy),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), fx), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), fx), fy), fz);
}
// periodic value-noise fbm on [0,1)^2 (u, v may be integer multiples for anisotropic grain)
function makeFbm(R, base, oct) {
  const gs = [];
  for (let o = 0; o < oct; o++) { const n = base << o, g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = R(); gs.push(g); }
  return (u, v) => {
    let s = 0, a = 0.5, tot = 0;
    for (let o = 0; o < oct; o++) {
      const n = base << o, g = gs[o], x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y);
      let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const x0 = ((xi % n) + n) % n, y0 = ((yi % n) + n) % n, x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
      const a00 = g[y0 * n + x0], a10 = g[y0 * n + x1], a01 = g[y1 * n + x0], a11 = g[y1 * n + x1];
      s += a * (a00 + (a10 - a00) * fx + (a01 - a00) * fy + (a00 - a10 - a01 + a11) * fx * fy); tot += a; a *= 0.5;
    }
    return s / tot;
  };
}
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const sstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Rectangles whose union approximates a disc of radius r within tol (round things get several boxes).
export function discRects(r, tol = 0.13) {
  for (let n = 1; n < 16; n += 1) {
    const th = []; for (let i = 0; i < n; i++) th.push((i + 0.5) * PI / 2 / n);
    let k = Math.cos(th[0]);
    for (let i = 0; i + 1 < n; i++) k = Math.min(k, Math.sqrt(Math.cos(th[i + 1]) ** 2 + Math.sin(th[i]) ** 2));
    const Rr = 2 * r / (1 + k);
    if (Rr - r <= tol || n === 15) return th.map((t) => [Rr * Math.cos(t), Rr * Math.sin(t)]);
  }
}

// ---------- canvas textures ----------
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
// One pass over the pixels fills up to three maps: colour (sRGB, alpha from o[5]), height (bump), roughness.
function paint(w, h, fn, aniso, maps = 3) {
  const cs = [], xs = [], ds = [];
  for (let i = 0; i < maps; i++) { const c = mkCanvas(w, h), x = c.getContext('2d'); cs.push(c); xs.push(x); ds.push(x.getImageData(0, 0, w, h)); }
  const o = [0, 0, 0, 0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    o[3] = 128; o[4] = 0.85; o[5] = 255; fn(x / w, y / h, o, x, y);
    const i = (y * w + x) * 4, d0 = ds[0].data;
    d0[i] = o[0]; d0[i + 1] = o[1]; d0[i + 2] = o[2]; d0[i + 3] = o[5];
    if (maps > 1) { const d = ds[1].data; d[i] = d[i + 1] = d[i + 2] = o[3]; d[i + 3] = 255; }
    if (maps > 2) { const d = ds[2].data; d[i] = d[i + 1] = d[i + 2] = o[4] * 255; d[i + 3] = 255; }
  }
  return cs.map((c, i) => {
    xs[i].putImageData(ds[i], 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}
// Rows of stones of random width: per-pixel stone id and distance to the nearest joint (px).
function stoneLayout(R, W, H, rmin, rmax, wmin, wmax) {
  const rowOf = new Int16Array(H), rows = [];
  let y = 0;
  while (y < H) { let h = Math.round(rmin + R() * (rmax - rmin)); if (H - (y + h) < rmin) h = H - y; rows.push([y, y + h]); for (let k = y; k < y + h; k++) rowOf[k] = rows.length - 1; y += h; }
  const fid = rows.map(() => new Int16Array(W)), dx = rows.map(() => new Float32Array(W));
  rows.forEach((_, r) => {
    const off = Math.floor(R() * W); let s = 0, k = 0;
    while (s < W) {
      let w = Math.round(wmin + R() * (wmax - wmin)); if (W - (s + w) < wmin) w = W - s;
      for (let i = 0; i < w; i++) { const x = (off + s + i) % W; fid[r][x] = k; dx[r][x] = Math.min(i, w - 1 - i) + 0.5; }
      s += w; k++;
    }
  });
  return (x, y) => { const r = rowOf[y], [a, b] = rows[r]; return [r * 97 + fid[r][x], Math.min(dx[r][x], Math.min(y - a, b - 1 - y) + 0.5)]; };
}
const idTone = (id, s = 1) => { const h = Math.sin(id * 12.9898 + s * 78.233) * 43758.5453; return h - Math.floor(h); };
const mixc = (c, k, t) => { c[0] = c[0] * (1 - t) + k[0] * t; c[1] = c[1] * (1 - t) + k[1] * t; c[2] = c[2] * (1 - t) + k[2] * t; };

function makeTextures(aniso) {
  const R = rng(77);
  const T = {};
  // court flagstones: 4 m per repeat, worn honey-and-rose sandstone flags, moss in the joints
  {
    const W = 1024, lay = stoneLayout(R, W, W, 120, 230, 150, 330), n1 = makeFbm(R, 6, 5), n2 = makeFbm(R, 24, 3), n3 = makeFbm(R, 10, 4);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d0] = lay(x, y), big = n1(u, v), fine = n2(u, v), m = n3(u, v);
      const d = d0 - (big - 0.5) * 7 - (fine - 0.5) * 3;
      const tone = 0.86 + idTone(id) * 0.2, warm = idTone(id, 2), rose = idTone(id, 3);
      let r = (196 + warm * 18) * tone, g = (150 + warm * 8 - rose * 12) * tone, b = (120 - warm * 6 + rose * 4) * tone;
      const stain = (big - 0.5) * 38 + (fine - 0.5) * 22; r += stain; g += stain * 0.9; b += stain * 0.8;
      const edge = sstep(1.5, 9, d);
      r *= 0.8 + 0.2 * edge; g *= 0.78 + 0.22 * edge; b *= 0.78 + 0.22 * edge;
      let h = 70 + 150 * edge + (fine - 0.5) * 50, ro = 0.86 + (fine - 0.5) * 0.18 - 0.14 * sstep(0.55, 0.75, big);
      if (d < 2.6) {                                         // joint: dark grit, often mossy
        const moss = sstep(0.42, 0.62, m);
        r = 72 + 18 * moss; g = 56 + 50 * moss; b = 48 + 10 * moss; h = 20; ro = 1;
      } else if (d < 9 && m > 0.6) {                          // moss creeping out of the joint
        const t = sstep(0.6, 0.72, m) * (1 - d / 9); r = r * (1 - t) + 92 * t; g = g * (1 - t) + 104 * t; b = b * (1 - t) + 58 * t; ro = ro + t * 0.12;
      }
      if (n2(u * 3 % 1, v * 3 % 1) > 0.8 && d > 6) { r = r * 0.7 + 214 * 0.3; g = g * 0.7 + 186 * 0.3; b = b * 0.7 + 136 * 0.3; }   // pale lichen
      o[0] = r; o[1] = g; o[2] = b; o[3] = h; o[4] = Math.min(1, Math.max(0.35, ro));
    }, aniso);
    T.flags = { map, bump, rough };
  }
  // ashlar blocks: 3 m per repeat, 0.5 m courses of rose-and-honey sandstone
  {
    const W = 512, lay = stoneLayout(R, W, W, 85, 85, 110, 230), n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 32, 3);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d0] = lay(x, y), big = n1(u, v), fine = n2(u, v), d = d0 - (fine - 0.5) * 3;
      const tone = 0.84 + idTone(id) * 0.22, rose = idTone(id, 5);
      let r = 194 * tone + (big - 0.5) * 50, g = (146 - rose * 10) * tone + (big - 0.5) * 42, b = 116 * tone + (big - 0.5) * 32;
      const dirt = sstep(0.55, 0.9, v) * 0.16 + sstep(0.5, 0.75, big) * 0.1;     // streaks of grime
      r *= 1 - dirt; g *= 1 - dirt * 0.95; b *= 1 - dirt * 0.85;
      const e = sstep(1.5, 7, d);
      let h = 60 + 160 * e + (fine - 0.5) * 60;
      if (d < 2.2) { r = 78; g = 60; b = 52; h = 20; }
      else if (d < 6 && big > 0.62) { const t = 0.55 * (1 - d / 6); r = r * (1 - t) + 86 * t; g = g * (1 - t) + 100 * t; b = b * (1 - t) + 56 * t; }
      o[0] = r * (0.85 + 0.15 * e); o[1] = g * (0.85 + 0.15 * e); o[2] = b * (0.85 + 0.15 * e); o[3] = h; o[4] = 0.8 + (fine - 0.5) * 0.25;
    }, aniso);
    T.blocks = { map, bump, rough };
  }
  // carved sandstone frieze, 2 m per repeat (canvas top = top of the repeat): fillets, a bead row, a band of lotus
  // petals, a diamond lattice, ashlar courses with a small niche every metre, a row of rosettes
  {
    const W = 512, n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 32, 3);
    const petalW = (lv) => 0.9 * Math.pow(Math.max(0, 1 - lv), 0.55) * Math.min(1, 0.55 + lv * 2);
    const fil = [[0, 14], [110, 122], [190, 200], [420, 436], [500, 512]];
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const big = n1(u, v), fine = n2(u, v);
      let h = 150, dark = 0;
      const f = fil.find(([a, b]) => y >= a && y < b);
      if (f) h = 150 + 80 * Math.sin((y - f[0] + 0.5) / (f[1] - f[0]) * PI);
      else if (y < 30) { const d = Math.hypot((x % 16) - 7.5, y - 22); h = d < 6 ? 140 + 100 * Math.sqrt(1 - (d / 6) ** 2) : 50; dark = d < 6 ? 0 : 0.25; }
      else if (y < 110) {                                     // lotus petals rising from the fillet below
        const lv = (110 - y) / 80, lx = ((x % 48) + 0.5) / 48 * 2 - 1, w = petalW(lv), q = Math.abs(lx) / Math.max(w, 1e-3);
        if (q < 1) { h = q > 0.84 ? 70 : 130 + 110 * (1 - q * q); if (Math.abs(lx) < 0.05 && lv > 0.15) h -= 45; }
        else {
          const lx2 = (((x + 24) % 48) + 0.5) / 48 * 2 - 1, lv2 = lv / 0.75, w2 = petalW(lv2), q2 = Math.abs(lx2) / Math.max(w2, 1e-3);
          if (lv2 < 1 && q2 < 1) h = q2 > 0.8 ? 50 : 90 + 60 * (1 - q2 * q2); else { h = 25; dark = 0.35; }
        }
      } else if (y < 190) {                                   // diamond lattice
        const cx = (x % 34) / 34 - 0.5, cy = ((y - 122) % 34) / 34 - 0.5, m = Math.abs(cx) + Math.abs(cy);
        h = m < 0.34 ? 210 - m * 260 : m < 0.41 ? 40 : 105; if (m >= 0.34 && m < 0.41) dark = 0.3;
      } else if (y < 420) {                                   // ashlar with a niche (deva-koshtha) every metre
        const nx = (x % 256) - 127.5, ny = y - 270;
        const inN = Math.abs(nx) < 34 && y > 236 && y < 400 && (y > 270 || nx * nx + ny * ny < 34 * 34);
        const fr = Math.abs(nx) < 46 && y > 224 && y < 410 && (y > 270 || nx * nx + ny * ny < 46 * 46);
        if (inN) { h = 20; dark = 0.5; }
        else if (fr) { h = 205; }
        else {
          const row = y < 310 ? 0 : 1, jx = (x + (row ? 85 : 0)) % 170, jy = y - (row ? 310 : 200), d = Math.min(jx, 170 - jx, jy, 110 - jy);
          h = d < 2.5 ? 30 : 120 + Math.min(1, d / 8) * 60 + (fine - 0.5) * 60; if (d < 2.5) dark = 0.35;
        }
      } else {                                                // rosettes
        const dx = (x % 64) - 31.5, dy = y - 468, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), rr = 27 * (0.62 + 0.38 * Math.abs(Math.cos(4 * a)));
        h = r < 7 ? 235 : r < rr ? 140 + 80 * (1 - r / rr) : r < rr + 2.5 ? 40 : 75; if (r >= rr) dark = 0.2;
      }
      h += (fine - 0.5) * 30;
      const tone = 0.9 + (big - 0.5) * 0.35, sh = 0.64 + 0.36 * Math.min(1, h / 230);
      const c = [204 * tone * sh, 152 * tone * sh, 120 * tone * sh];
      if (dark) { c[0] *= 1 - dark; c[1] *= 1 - dark; c[2] *= 1 - dark * 0.9; }
      if (h < 60 && big > 0.6) mixc(c, [80, 96, 56], sstep(0.6, 0.75, big) * 0.6);          // moss in the recesses
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = Math.max(0, Math.min(255, h)); o[4] = 0.78 + (1 - Math.min(1, h / 255)) * 0.17;
    }, aniso);
    T.carve = { map, bump, rough };
  }
  // rock: layered strata, warm rose-grey to violet shadows, ochre veins (8 m per repeat)
  {
    const W = 512, n1 = makeFbm(R, 4, 6), n2 = makeFbm(R, 8, 4);
    const [map, bump] = paint(W, W, (u, v, o) => {
      const s = n1(u, v * 3 % 1), c = n2(u * 2 % 1, v), strata = Math.sin((v * 22 + s * 6) * PI) * 0.5 + 0.5;
      const t = s * 0.6 + strata * 0.25 + c * 0.15;
      o[0] = 100 + t * 112; o[1] = 82 + t * 92; o[2] = 86 + t * 78;
      if (c > 0.66) { const m = sstep(0.66, 0.8, c); o[0] = o[0] * (1 - m) + 96 * m; o[1] = o[1] * (1 - m) + 106 * m; o[2] = o[2] * (1 - m) + 62 * m; }
      if (Math.abs(n2(u, v) - 0.5) < 0.012) { o[0] *= 0.55; o[1] *= 0.5; o[2] *= 0.5; }       // cracks
      o[3] = 40 + t * 200;
    }, aniso, 2);
    T.rock = { map, bump };
  }
  // dark weathered teak
  {
    const W = 256, n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(W, W, (u, v, o) => {
      const g = n2(u * 6 % 1, v), k = n1(u, v); const t = 0.7 + g * 0.3 + (k - 0.5) * 0.3;
      o[0] = 96 * t; o[1] = 66 * t; o[2] = 46 * t; o[3] = 60 + g * 160;
    }, aniso, 2);
    T.wood = { map, bump };
  }
  // polished brass with tarnish
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o) => {
      const k = n1(u, v), w = sstep(0.6, 0.78, k);
      o[0] = 228 - w * 92; o[1] = 176 - w * 84; o[2] = 82 - w * 34; o[4] = 0.28 + w * 0.45;
    }, aniso);
    T.gold = { map, rough };
  }
  // bell bronze, dark tarnish
  {
    const n1 = makeFbm(R, 6, 5);
    const [map, , rough] = paint(256, 256, (u, v, o) => {
      const k = n1(u, v), p = sstep(0.5, 0.72, k);
      o[0] = 168 * (1 - p) + 92 * p; o[1] = 116 * (1 - p) + 74 * p; o[2] = 56 * (1 - p) + 52 * p; o[4] = 0.35 + p * 0.4;
    }, aniso);
    T.bronze = { map, rough };
  }
  // warm gravel with moss: shrine precincts, gardens, rock tops (3 m per repeat)
  {
    const n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 64, 2);
    const [map, bump] = paint(512, 512, (u, v, o) => {
      const k = n1(u, v), p = n2(u, v), m = sstep(0.5, 0.66, k);
      const pebble = sstep(0.45, 0.7, p);
      let r = 116 + pebble * 62, g = 100 + pebble * 52, b = 94 + pebble * 46;
      r = r * (1 - m) + 82 * m; g = g * (1 - m) + 100 * m; b = b * (1 - m) + 54 * m;
      o[0] = r; o[1] = g; o[2] = b; o[3] = 60 + pebble * 160;
    }, aniso, 2);
    T.slate = { map, bump };
  }
  // the rangoli round the kund: 22 m square decal (alpha cut out), centred on the court, worn chalk colours
  {
    const W = 1024, n1 = makeFbm(R, 16, 4), n2 = makeFbm(R, 64, 2);
    const MAR = [138, 30, 44], SAF = [236, 120, 28], CRE = [238, 212, 168], TEA = [28, 118, 118], YEL = [240, 180, 44];
    const sideW = (s) => 3.35 * Math.sqrt(Math.max(0, 1 - s)) * (1 + 0.3 * Math.sin(s * PI));
    const [map] = paint(W, W, (u, v, o) => {
      const X = -11 + 22 * u, Z = -11 + 22 * v, ax = Math.abs(X), az = Math.abs(Z), r = Math.hypot(X, Z);
      let c = null;
      if (Math.max(ax, az) > 6.45 && r < 11.25) {
        // big lotus petal on each side of the tank
        const along = Math.max(ax, az), across = ax > az ? Z : X, s = (along - 6.5) / 4.4, w = sideW(s), q = Math.abs(across) / Math.max(w, 1e-3);
        if (s > 0 && s < 1 && q < 1) {
          const w2 = sideW(Math.min(1, s / 0.82)) * 0.62, q2 = Math.abs(across) / Math.max(w2, 1e-3);
          if (q > 0.9) c = CRE; else if (q > 0.8) c = SAF;
          else if (s < 0.82 && q2 < 1) c = q2 > 0.86 ? CRE : (q2 < 0.22 && s < 0.6) ? YEL : SAF;
          else c = MAR;
          if (Math.hypot(across, (s - 0.42) * 4.4) < 0.32) c = TEA;
          if (Math.hypot(across, (s - 0.42) * 4.4) < 0.14) c = CRE;
        } else {
          // smaller teal petal on each diagonal, beyond the tank's corner
          const d1 = (X + Z) * Math.SQRT1_2, d2 = (X - Z) * Math.SQRT1_2, al = Math.max(Math.abs(d1), Math.abs(d2)), ac = Math.abs(d1) > Math.abs(d2) ? d2 : d1;
          const sd = (al - 9.85) / 1.25, wd = 1.15 * Math.sqrt(Math.max(0, 1 - sd)) * (1 + 0.4 * Math.sin(sd * PI)), qd = Math.abs(ac) / Math.max(wd, 1e-3);
          if (sd > 0 && sd < 1 && qd < 1) c = qd > 0.78 ? CRE : qd < 0.3 ? YEL : TEA;
          // dotted cream ring and a maroon-saffron border circle
          else if (Math.abs(r - 10.6) < 0.06 && ((Math.atan2(Z, X) * 40 / PI) % 1 + 1) % 1 < 0.45) c = CRE;
        }
        if (!c && r > 10.86 && r < 11.2) c = r > 11.06 ? MAR : r > 10.96 ? SAF : CRE;
      }
      if (!c || n1(u, v) > 0.74) { o[5] = 0; o[0] = 180; o[1] = 140; o[2] = 110; return; }       // stone shows through, chalk worn off
      const k = 0.82 + n2(u, v) * 0.3;
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    T.rangoli = { map };
  }
  // carved border band for the octagon (along u, 1.4 m per repeat)
  {
    const n1 = makeFbm(R, 8, 3);
    const [map] = paint(256, 64, (u, v, o) => {
      let c = [224, 196, 150];
      if (v < 0.1 || v > 0.9) c = [120, 38, 40];
      else if (v < 0.18 || v > 0.82) c = [204, 138, 58];
      else { const w = 0.5 + 0.2 * Math.sin(u * TAU * 4); if (Math.abs(v - w) < 0.06) c = [124, 38, 42]; else if (Math.hypot(((u * 8 + 0.25) % 1 - 0.5) * 4, (v - 0.5) * 1.1) < 0.12) c = [214, 112, 30]; }
      const k = 0.8 + n1(u, v) * 0.32; o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.border = { map };
  }
  // terracotta pots (matka) with a painted cream band of maroon dots
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o, x, y) => {
      const k = n1(u, v), band = v > 0.18 && v < 0.42;
      if (band) { const dot = ((x % 16) - 7.5) ** 2 + ((y % 16) - 7.5) ** 2 < 10; o[0] = dot ? 130 : 220 + (k - 0.5) * 30; o[1] = dot ? 34 : 192 + (k - 0.5) * 30; o[2] = dot ? 40 : 146 + (k - 0.5) * 20; o[4] = 0.75; }
      else { o[0] = 178 + (k - 0.5) * 60; o[1] = 88 + (k - 0.5) * 40; o[2] = 54 + (k - 0.5) * 30; o[4] = 0.85; }
      if (Math.abs(v - 0.7) < 0.015) { o[0] *= 0.7; o[1] *= 0.7; o[2] *= 0.7; }
    }, aniso);
    T.clay = { map, rough };
  }
  // chest planks with brass straps
  {
    const n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const plank = Math.floor(v * 4), pv = (v * 4) % 1, g = n2(u * 4 % 1, v), t = 0.75 + idTone(plank) * 0.3 + (g - 0.5) * 0.3;
      let r = 140 * t, gg = 96 * t, b = 60 * t, h = 150 + (g - 0.5) * 60;
      if (pv < 0.05 || pv > 0.95) { r *= 0.45; gg *= 0.45; b *= 0.45; h = 30; }
      if (u < 0.09 || u > 0.91) { const k = n1(u, v); r = 176 + k * 40; gg = 128 + k * 30; b = 56; h = 210; }
      o[0] = r; o[1] = gg; o[2] = b; o[3] = h;
    }, aniso, 2);
    T.crate = { map, bump };
  }
  // banyan bark: pale grey-brown, fluted
  {
    const n1 = makeFbm(R, 4, 4);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const k = n1(u * 6 % 1, v), f = Math.abs(Math.sin(u * 6 * TAU + k * 4));
      o[0] = 92 + f * 48; o[1] = 80 + f * 40; o[2] = 70 + f * 34; o[3] = 40 + f * 200;
    }, aniso, 2);
    T.bark = { map, bump };
  }
  // flag cloth: 5 designs across u (saffron, deep orange, saffron with a white band, marigold yellow, white with saffron edge)
  {
    const n1 = makeFbm(R, 8, 3);
    const [map] = paint(256, 64, (u, v, o) => {
      const i = Math.min(4, Math.floor(u * 5)), lu = (u * 5) % 1, k = 0.86 + n1(u, v) * 0.28;
      let c = [[240, 122, 28], [222, 78, 26], [240, 128, 32], [244, 182, 42], [240, 228, 206]][i];
      if (i === 2 && lu > 0.4 && lu < 0.6) c = [240, 230, 210];
      if (i === 4 && (lu < 0.16 || lu > 0.84)) c = [236, 118, 30];
      if (i < 2 && (lu < 0.08 || lu > 0.92)) c = [176, 40, 30];
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.cloth = { map };
  }
  // red and gold carpet: u across the runner, v along it (1.4 m per repeat)
  {
    const n1 = makeFbm(R, 16, 3);
    const [map] = paint(128, 128, (u, v, o) => {
      let c = [150, 22, 30];
      if (u < 0.13 || u > 0.87) { c = [204, 148, 50]; const z = Math.abs(((v * 8 + (u < 0.5 ? u : 1 - u) * 6) % 1) - 0.5); if (z < 0.12 && (u > 0.04 && u < 0.96)) c = [120, 20, 26]; }
      else if (u < 0.16 || u > 0.84) c = [96, 14, 20];
      else {
        const cy = ((v * 2) % 1) - 0.5, d = Math.hypot((u - 0.5) * 1.4, cy);
        if (Math.abs(d - 0.22) < 0.03 || d < 0.06) c = [218, 160, 56];
        else if (Math.abs(Math.abs(u - 0.5) * 1.4 + Math.abs(cy) - 0.42) < 0.02) c = [200, 140, 48];
      }
      const k = 0.85 + n1(u, v) * 0.25; o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.carpet = { map };
  }
  return T;
}

// ---------- shaders shared by sky, mountains, cloud sea and water ----------
const NOISE_GLSL = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
float vnoise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .5; } return s; }
float fbm3(vec3 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vnoise3(p); p = p * 2.03 + vec3(1.7, 9.2, 4.1); a *= .5; } return s; }
`;
const SKY_GLSL = `
uniform vec3 uSunDir, uZen, uMid, uHorA, uHorB, uGlow;
vec3 horizonCol(vec3 d){ vec2 h = normalize(d.xz + vec2(1e-5)); float az = dot(h, normalize(uSunDir.xz)) * .5 + .5; return mix(uHorA, uHorB, az * az); }
vec3 skyCol(vec3 d){
  vec3 hor = horizonCol(d); float e = d.y;
  vec3 c = mix(hor, uMid, smoothstep(0.02, 0.36, e));
  c = mix(c, uZen, smoothstep(0.3, 0.9, e));
  c = mix(c, hor * 0.8, smoothstep(0.0, -0.3, e));
  float s = max(dot(d, uSunDir), 0.);
  return c + uGlow * (pow(s, 5.) * 0.32 + pow(s, 40.) * 0.6);
}
`;
// GLSL preprocessor lines must start their own line: these are always spliced in with newlines round them
const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n';

export function createArena(scene, renderer) {
  const R = rng(20261117);
  const U = { uTime: { value: 0 } };
  const root = new THREE.Group(); root.name = 'arena'; scene.add(root);
  const aniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const T = makeTextures(aniso);
  const colliders = [];
  const groundAt = (x, z, fromY = 50) => {
    let best = -Infinity;
    for (let i = 0; i < colliders.length; i++) { const c = colliders[i]; if (c.off || x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue; if (c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1; }
    return best;
  };
  // every fire of the realm is drawn by flames.js (two draw calls); props that burn put their flames in the same one
  const F = createFlames(scene, { max: 3000 });
  // the props that break: carved in the realm's own sandstone, brass and clay; their colliders join `colliders`
  const D = createDestruct(root, { colliders, groundAt }, { flames: F, style: { ...STYLES.mandir, stone: '#d6ab8a', stone2: '#ab8b78', wood: '#7a5034', bark: '#5e4433', leaf: '#3f6a34', metal: '#d0a048', clay: '#b4643e', cloth: '#b8302c' } });
  const prop = (kind, x, y, z, yaw = 0, s = 1, o = {}) => D.add({ kind, x, y, z, yaw, s, ...o });
  // recolour a prop's parts (ashoka, champa and banyan share the one tree shape): fn(part, index) -> hex or null
  const _tc = new THREE.Color();
  function tint(p, fn) {
    p.parts.forEach((t, i) => { const h = fn(t, i); if (!h) return; t.hex = h; _tc.set(h).multiplyScalar(t.k); t.P.mesh.instanceColor.setXYZ(t.i, _tc.r, _tc.g, _tc.b); t.P.mesh.instanceColor.needsUpdate = true; });
    return p;
  }
  // lamps that stand on a prop go dark (flames out, bowls hidden) when it is badly damaged: [{ p, bw: [bowl], fl: [flame] }]
  const links = [];
  let curLink = -1;

  // ---------- palette and the sky uniforms ----------
  const C = (hex) => new THREE.Color(hex);
  const SKY = {
    uSunDir: { value: SUN_DISC.clone() }, uZen: { value: C('#22154a') }, uMid: { value: C('#6a3f8c') },
    uHorA: { value: C('#d07ea2') }, uHorB: { value: C('#ff9a50') }, uGlow: { value: C('#ffae5c') },
  };
  const FOG_COLOR = C('#d48a9a');           // between the two horizon colours
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0029);
  scene.background = FOG_COLOR.clone();

  // ---------- materials ----------
  const std = (o, m) => { const mat = new THREE.MeshStandardMaterial(o); mat.userData.m = m; return mat; };
  const M = {
    floor: std({ map: T.flags.map, bumpMap: T.flags.bump, bumpScale: 2.2, roughnessMap: T.flags.rough }, 4),
    floorWarm: std({ map: T.flags.map, bumpMap: T.flags.bump, bumpScale: 2.2, roughnessMap: T.flags.rough, color: C('#f4e4d4') }, 3),
    blocks: std({ map: T.blocks.map, bumpMap: T.blocks.bump, bumpScale: 2.5, roughnessMap: T.blocks.rough }, 3),
    base: std({ map: T.blocks.map, bumpMap: T.blocks.bump, bumpScale: 2.5, roughnessMap: T.blocks.rough, color: C('#a08a82') }, 3),
    carve: std({ map: T.carve.map, bumpMap: T.carve.bump, bumpScale: 3.2, roughnessMap: T.carve.rough }, 2),
    pale: std({ map: T.blocks.map, bumpMap: T.blocks.bump, bumpScale: 1.5, roughnessMap: T.blocks.rough, color: C('#f6dcc0') }, 2),
    rock: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 3, roughness: 0.95 }, 8),
    stone: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 2, roughness: 0.9, color: C('#ead0bc') }, 2),
    wood: std({ map: T.wood.map, bumpMap: T.wood.bump, bumpScale: 1.2, roughness: 0.85 }, 2),
    gold: std({ map: T.gold.map, roughnessMap: T.gold.rough, metalness: 0.9, emissive: C('#3a2408'), emissiveIntensity: 0.4 }, 1),
    bronze: std({ map: T.bronze.map, roughnessMap: T.bronze.rough, metalness: 0.75 }, 1.5),
    slate: std({ map: T.slate.map, bumpMap: T.slate.bump, bumpScale: 2, roughness: 1 }, 3),
    kund: std({ map: T.blocks.map, bumpMap: T.blocks.bump, bumpScale: 1, color: C('#6c7a66'), roughness: 0.7 }, 2),
    bark: std({ map: T.bark.map, bumpMap: T.bark.bump, bumpScale: 2, roughness: 1 }, 1.5),
    rope: std({ color: C('#b89a6a'), map: T.wood.map, roughness: 1 }, 0.5),
    rangoli: std({ map: T.rangoli.map, alphaTest: 0.5, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 1),
    border: std({ map: T.border.map, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 1),
    carpet: std({ map: T.carpet.map, roughness: 1 }, 1.4),
    shadow: std({ color: C('#2c1c1e'), roughness: 1 }, 1),                 // doorway, jali and niche interiors
    ember: std({ color: C('#3a1408'), emissive: C('#ff5a14'), emissiveIntensity: 2.2, roughness: 1 }, 1),
    needles: std({ color: C('#36513f'), roughness: 0.95 }, 1),
  };
  const noShadow = new Set([M.rangoli, M.border, M.carpet, M.ember]);
  const flagMat = new THREE.MeshStandardMaterial({ map: T.cloth.map, side: THREE.DoubleSide, roughness: 0.9 });
  const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const pineMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  // vertex sway for cloth (aSway: 0 at the tied edge, 1 at the free edge) and foliage (instanced, by height)
  function sway(mat, kind) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      const head = kind === 'cloth' ? 'attribute float aSway;\nattribute float aPhase;\nuniform float uTime;\n' : 'uniform float uTime;\n';
      const body = kind === 'cloth'
        ? `float ph = aPhase + uTime * 2.7;
           transformed.x += aSway * (sin(ph + transformed.y * 1.7) * 0.16 + 0.10);
           transformed.z += aSway * (sin(ph * 1.31 + transformed.x * 0.9) * 0.22 + 0.06);
           transformed.y += aSway * sin(ph * 0.83) * 0.05;`
        : `
#ifdef USE_INSTANCING
           vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
#else
           vec2 ip = vec2(0.);
#endif
           float k = max(position.y + 1., 0.) * 0.035;
           transformed.x += sin(uTime * 1.3 + ip.x * 0.31 + ip.y * 0.17) * k;
           transformed.z += cos(uTime * 1.05 + ip.y * 0.29) * k * 0.6;`;
      s.vertexShader = head + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + body + '\n');
    };
    mat.customProgramCacheKey = () => 'ff-' + kind;
  }
  sway(flagMat, 'cloth'); sway(foliageMat, 'leaf'); sway(pineMat, 'leaf');
  const glyphMats = ['#ff6a1c', '#2a9df4', '#c9a15a', '#b8f2d8'].map((c) => std({ color: C('#3a2a20'), emissive: C(c), emissiveIntensity: 0.45, roughness: 0.5 }, 1));

  // ---------- geometry buckets: everything static is merged by material ----------
  const buckets = new Map();
  const _o = new THREE.Object3D();
  function xf(g, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz, 'YXZ'); _o.scale.set(sx, sy, sz); _o.updateMatrix(); g.applyMatrix4(_o.matrix); return g;
  }
  function clean(g) {
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  }
  // box-projected UVs in metres / material repeat, chosen per triangle by its dominant axis
  function worldUV(g, s) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, uv = g.attributes.uv.array;
    for (let t = 0; t < p.length; t += 9) {
      const nx = Math.abs(n[t] + n[t + 3] + n[t + 6]), ny = Math.abs(n[t + 1] + n[t + 4] + n[t + 7]), nz = Math.abs(n[t + 2] + n[t + 5] + n[t + 8]);
      for (let k = 0; k < 3; k++) {
        const i = t + k * 3, j = (t / 3 + k) * 2;
        if (ny >= nx && ny >= nz) { uv[j] = p[i] * s; uv[j + 1] = p[i + 2] * s; }
        else if (nx >= nz) { uv[j] = p[i + 2] * s; uv[j + 1] = p[i + 1] * s; }
        else { uv[j] = p[i] * s; uv[j + 1] = p[i + 1] * s; }
      }
    }
    g.attributes.uv.needsUpdate = true;
  }
  function add(mat, g, projUV = true) {
    g = clean(g);
    if (projUV) worldUV(g, 1 / (mat.userData.m || 1));
    let b = buckets.get(mat); if (!b) buckets.set(mat, b = []); b.push(g);
    return g;
  }
  // visual box by extents (optional rounded edges)
  function vbox(mat, x0, x1, y0, y1, z0, z1, rad = 0) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const r = Math.min(rad, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002);
    const g = r > 0.005 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return add(mat, g);
  }
  function cbox(x0, x1, y0, y1, z0, z1) { const c = { x0, x1, y0, y1, z0, z1 }; colliders.push(c); return c; }
  function sbox(mat, x0, x1, y0, y1, z0, z1, rad = 0) { vbox(mat, x0, x1, y0, y1, z0, z1, rad); return cbox(x0, x1, y0, y1, z0, z1); }
  // colliders for a round thing: several boxes whose union hugs the disc
  function cdisc(x, z, y0, y1, r, tol) { const out = []; for (const [a, b] of discRects(r, tol)) out.push(cbox(x - a, x + a, y0, y1, z - b, z + b)); return out; }
  function vcyl(mat, x, z, y0, y1, r, seg = 14, rTop = r) {
    const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, seg, 1); g.translate(x, (y0 + y1) / 2, z); return add(mat, g);
  }
  function vplane(mat, x0, x1, z0, z1, y) { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2); return add(mat, g); }
  // flat polygon (xz, counter-clockwise seen from above) at height y
  function vpoly(mat, pts, y) {
    const sh = new THREE.Shape(); pts.forEach(([x, z], i) => i ? sh.lineTo(x, -z) : sh.moveTo(x, -z));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-PI / 2); g.translate(0, y, 0); return add(mat, g);
  }
  function lathe(mat, pts, x, y, z, seg = 16, s = 1, proj = true) {
    const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    g.scale(s, s, s); g.translate(x, y, z); return add(mat, g, proj);
  }
  // a square frustum: bottom rect b = [x0, x1, z0, z1] at y0, top rect t at y1
  function frustum(mat, y0, y1, b, t) {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0, r = top ? t : b; p.setXYZ(i, p.getX(i) < 0 ? r[0] : r[1], top ? y1 : y0, p.getZ(i) < 0 ? r[2] : r[3]); }
    g.computeVertexNormals(); return add(mat, g);
  }
  const sq = (x, z, h) => [x - h, x + h, z - h, z + h];
  // a rod between two points (rope, chain, branch, root), optionally tapering from r0 to r1
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
  function rod(mat, x0, y0, z0, x1, y1, z1, r, seg = 5, r1 = r) {
    _a.set(x0, y0, z0); _b.set(x1, y1, z1); const len = _a.distanceTo(_b);
    const g = new THREE.CylinderGeometry(r1, r, len, seg, 1, true);
    _b.sub(_a).normalize(); _q.setFromUnitVectors(_up, _b); g.applyQuaternion(_q);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return add(mat, g);
  }

  // ---------- small things placed everywhere: diyas, garlands, bells, saffron flags ----------
  const diyas = [];                  // x, y, z, s, link (flat; link: index in `links` of the prop it stands on, or -1)
  const diya = (x, y, z, s = 1) => { diyas.push(x, y, z, s, curLink); };
  function diyaRow(x0, z0, x1, z1, y, step = 0.6, skip = null) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; if (!skip || !skip(x, z)) diya(x, y, z); }
  }
  const beads = [];                  // x, y, z, s, colour index (flat)
  let beadRun = 0;
  const bead = (x, y, z) => { const k = Math.floor(beadRun++ / 7) % 5; beads.push(x, y, z, 0.05 + R() * 0.018, k === 4 ? 2 : k & 1); };
  // a marigold swag hanging between two points
  function swag(ax, ay, az, bx, by, bz, sag = 0.4) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(2, Math.round(L / 0.085));
    for (let i = 0; i <= n; i++) { const t = i / n; bead(ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t); }
  }
  function strand(x, y, z, len) { const n = Math.round(len / 0.085); for (let i = 0; i <= n; i++) bead(x, y - i * 0.085, z); }
  function ring(x, y, z, r) { const n = Math.round(TAU * r / 0.085); for (let i = 0; i < n; i++) bead(x + Math.cos(i / n * TAU) * r, y, z + Math.sin(i / n * TAU) * r); }
  const bells = [];                  // [x, ytop, z, scale, amplitude, phase]
  const bell = (x, y, z, s, amp = 0.07) => { bells.push([x, y, z, s, amp, R() * TAU]); };
  const flagGeos = [];
  function clothGeo(pos, uv, sw, ph, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
  }
  // triangular pennant tied to a pole at (px, py, pz), flying downwind
  const WIND = [0.86, 0.51];
  function pennant(px, py, pz, L, H, design = 0, segs = 5) {
    const pos = [], uv = [], sw = [], ph = [], idx = [], cu = design / 5, phase = R() * 6;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, x = px + WIND[0] * L * t, z = pz + WIND[1] * L * t;
      pos.push(x, py - H * 0.5 * t, z, x, py - H + H * 0.5 * t, z); uv.push(cu, t, cu + 0.2, t); sw.push(t * 1.1, t * 1.1); ph.push(phase + t * 1.2, phase + t * 1.2);
      if (j) { const a = (j - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    flagGeos.push(clothGeo(pos, uv, sw, ph, idx));
  }
  function flagpole(x, y, z, h = 2.4, design = 0) {
    rod(M.wood, x, y, z, x, y + h, z, 0.035, 5);
    const g = new THREE.SphereGeometry(0.06, 8, 6); xf(g, x, y + h + 0.03, z); add(M.gold, g);
    pennant(x, y + h - 0.05, z, 1.4, 0.75, design);
  }
  // a string of small triangular flags along a sagging rope
  function bunting(ax, ay, az, bx, by, bz, n) {
    rod(M.rope, ax, ay, az, bx, by, bz, 0.012, 3);
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.12) / n, t1 = (i + 0.88) / n, sag = (t) => -Math.sin(t * PI) * 0.45;
      const x0 = ax + (bx - ax) * t0, y0 = ay + (by - ay) * t0 + sag(t0), z0 = az + (bz - az) * t0;
      const x1 = ax + (bx - ax) * t1, y1 = ay + (by - ay) * t1 + sag(t1), z1 = az + (bz - az) * t1;
      const pos = [], uv = [], sw = [], ph = [], idx = [], cu = [0, 2, 4, 3, 1][i % 5] / 5, phase = R() * 6;
      for (let j = 0; j <= 2; j++) for (let k = 0; k <= 1; k++) {
        const t = j / 2, f = k ? 1 - t / 2 : t / 2;
        pos.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f - 0.45 * t, z0 + (z1 - z0) * f); uv.push(cu + k * 0.2, t); sw.push(t * 0.9); ph.push(phase + t * 0.8);
      }
      for (let j = 0; j < 2; j++) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      flagGeos.push(clothGeo(pos, uv, sw, ph, idx));
    }
  }

  // ---------- reusable small builds ----------
  // carved sandstone column: square base, square lower block, octagonal shaft with a carved band, 16-sided neck,
  // pot (kumbha) capital and a bracket capital. Colliders: base, shaft, capital (capCol).
  function carvedPillar(x, z, y0, h, r = 0.36, base = true, capCol = true) {
    const s = r / 0.36, b = base ? 0.4 : 0;
    if (base) { vbox(M.base, x - 0.55, x + 0.55, y0, y0 + 0.3, z - 0.55, z + 0.55, 0.05); vbox(M.pale, x - 0.47, x + 0.47, y0 + 0.3, y0 + 0.4, z - 0.47, z + 0.47, 0.03); cbox(x - 0.55, x + 0.55, y0, y0 + 0.4, z - 0.55, z + 0.55); }
    const yA = y0 + b, yB = yA + 0.9 * s, yE = y0 + h - 0.35 * s, yD = yE - 0.3 * s, yC = yD - 0.3 * s;
    vbox(M.carve, x - r, x + r, yA, yB, z - r, z + r, 0.03);
    const sh = new THREE.CylinderGeometry(r * 0.9, r * 0.98, yC - yB, 8, 1); sh.rotateY(PI / 8); sh.translate(x, (yB + yC) / 2, z); add(M.carve, sh);
    const ym = (yB + yC) / 2; vbox(M.pale, x - r * 1.02, x + r * 1.02, ym - 0.12 * s, ym + 0.12 * s, z - r * 1.02, z + r * 1.02, 0.03);
    vcyl(M.carve, x, z, yC, yD, r * 0.82, 16);
    lathe(M.pale, [[0.001, 0], [r * 0.85, 0], [r * 1.15, (yE - yD) * 0.3], [r * 1.22, (yE - yD) * 0.6], [r * 1.0, yE - yD], [0.001, yE - yD]], x, yD, z, 16);
    frustum(M.carve, yE, y0 + h - 0.1 * s, sq(x, z, 0.42 * s), sq(x, z, 0.55 * s));
    vbox(M.carve, x - 0.64 * s, x + 0.64 * s, yE + 0.1 * s, y0 + h - 0.1 * s, z - 0.12 * s, z + 0.12 * s);
    vbox(M.carve, x - 0.12 * s, x + 0.12 * s, yE + 0.1 * s, y0 + h - 0.1 * s, z - 0.64 * s, z + 0.64 * s);
    vbox(M.pale, x - 0.56 * s, x + 0.56 * s, y0 + h - 0.1 * s, y0 + h, z - 0.56 * s, z + 0.56 * s, 0.02);
    cbox(x - 0.9 * r, x + 0.9 * r, yA, yE, z - 0.9 * r, z + 0.9 * r);
    if (capCol) cbox(x - 0.56 * s, x + 0.56 * s, yE, y0 + h, z - 0.56 * s, z + 0.56 * s);
    return yD;
  }
  // brass pot with a mouth and a finial (kalasha); returns its top
  function kalasha(x, y, z, s = 1, mat = M.gold) {
    lathe(mat, [[0.001, 0], [0.16, 0], [0.3, 0.12], [0.34, 0.26], [0.26, 0.4], [0.12, 0.46], [0.16, 0.52], [0.12, 0.56], [0.06, 0.62], [0.02, 0.78], [0.001, 0.8]], x, y, z, 12, s);
    return y + 0.8 * s;
  }
  // ribbed flattened disc crowning a shikhara
  function amalaka(x, y, z, r, h) {
    const g = new THREE.LatheGeometry([[0.001, -0.5], [0.6, -0.45], [0.9, -0.3], [1, 0], [0.9, 0.3], [0.6, 0.45], [0.001, 0.5]].map(([a, b]) => new THREE.Vector2(a, b)), 32);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + 0.08 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 16); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals(); g.scale(r, h, r); g.translate(x, y + h / 2, z); add(M.carve, g);
  }
  // curvilinear Nagara tower: stacked tiers on a cross plan (central projection on each face, a rib down its middle,
  // recessed corners), every tier a little ledge; amalaka, kalasha and a saffron flag on top. Colliders: two boxes
  // (the arms of the cross) per band, sized at the middle of the band.
  function shikhara(cx, cz, y0, H, hw, tiers, bands, w = 0.7) {
    const w2 = 0.26, P = [], q = [[1.06, -w2], [1.06, w2], [1, w2], [1, w], [w, w], [w, 1], [w2, 1]];     // one quadrant, counter-clockwise
    for (let k = 0; k < 4; k++) for (const [u, v] of q) P.push(k === 0 ? [u, v] : k === 1 ? [-v, u] : k === 2 ? [-u, -v] : [v, -u]);
    const prof = (t) => 1 - 0.5 * Math.pow(t, 1.5), rows = [];
    for (let k = 0; k < tiers; k++) { const t0 = k / tiers, t1 = (k + 1) / tiers; rows.push([t0, 1.025], [t0 + 0.15 / tiers, 1], [t1, 0.955]); }
    const N = P.length, pos = [], idx = [];
    rows.forEach(([t, m]) => { const k = hw * prof(t) * m; for (const [u, v] of P) pos.push(cx + u * k, y0 + H * t, cz + v * k); });
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
    const ctr = pos.length / 3, top = (rows.length - 1) * N; pos.push(cx, y0 + H, cz);
    for (let i = 0; i < N; i++) idx.push(top + i, ctr, top + (i + 1) % N);
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g = g.toNonIndexed(); g.computeVertexNormals(); add(M.carve, g);
    for (let b = 0; b < bands; b++) {
      const yb0 = y0 + H * b / bands, yb1 = y0 + H * (b + 1) / bands, k = hw * prof((b + 0.5) / bands);
      cbox(cx - k, cx + k, yb0, yb1, cz - k * w, cz + k * w); cbox(cx - k * w, cx + k * w, yb0, yb1, cz - k, cz + k);
    }
    const rt = hw * prof(1), ah = Math.max(0.3, rt * 0.42);
    vbox(M.carve, cx - rt * 0.55, cx + rt * 0.55, y0 + H, y0 + H + 0.12, cz - rt * 0.55, cz + rt * 0.55);
    amalaka(cx, y0 + H + 0.1, cz, rt * 0.95, ah);
    const yk = kalasha(cx, y0 + H + 0.1 + ah, cz, rt * 0.75);
    cbox(cx - rt * 0.8, cx + rt * 0.8, y0 + H, y0 + H + 0.1 + ah, cz - rt * 0.8, cz + rt * 0.8);       // the kalasha above is brass trim, no box
    flagpole(cx, yk, cz, 1.6 + rt * 0.6, 0);
  }
  // tiered lamp tower (deepastambha), a prop: a torch in the brass bowl on top and a diya on every rim; it topples,
  // and its lamps go out once it is badly cracked
  const lampFires = [];              // [x, y, z, size, link] torches, made into flames with the diyas
  function deepastambha(x, z, y0, s = 1.1, yaw = 0) {
    const p = prop('lamp', x, y0, z, yaw, s), L = links.length; links.push({ p, bw: [], fl: [], off: false }); curLink = L;
    [[1.2, 0.39], [1.75, 0.32], [2.3, 0.25]].forEach(([y, r], i) => {
      const m = Math.max(6, Math.round(TAU * r * s / 0.19));
      for (let k = 0; k < m; k++) { const a = (k + 0.5 * (i & 1)) / m * TAU + yaw; diya(x + Math.cos(a) * r * s * 0.93, y0 + (y + 0.035) * s, z + Math.sin(a) * r * s * 0.93, 0.85); }
    });
    curLink = -1;
    lampFires.push([x, y0 + 3.02 * s, z, 0.75 * s, L]);
    return p;
  }
  // brass standing lamp (samai): dish of five flames on a tall stem; two colliders
  function samai(x, z, y0, h = 2.0) {
    lathe(M.gold, [[0.001, 0], [0.26, 0], [0.28, 0.05], [0.2, 0.14], [0.08, 0.24], [0.05, 0.4], [0.04, h - 0.35], [0.07, h - 0.3], [0.05, h - 0.24], [0.06, h - 0.2], [0.3, h - 0.12], [0.32, h - 0.08], [0.06, h - 0.06], [0.05, h], [0.02, h + 0.25], [0.001, h + 0.3]], x, y0, z, 14);
    for (let k = 0; k < 5; k++) diya(x + Math.cos(k / 5 * TAU) * 0.27, y0 + h - 0.08, z + Math.sin(k / 5 * TAU) * 0.27, 0.8);
    cbox(x - 0.1, x + 0.1, y0, y0 + h - 0.14, z - 0.1, z + 0.1);
    cbox(x - 0.28, x + 0.28, y0 + h - 0.14, y0 + h + 0.3, z - 0.28, z + 0.28);
  }
  // hanging brass lamp: a bowl of five flames on a chain
  function hangingLamp(x, yTop, z, len) {
    const y = yTop - len;
    rod(M.gold, x, yTop, z, x, y + 0.08, z, 0.012, 4);
    lathe(M.gold, [[0.001, -0.12], [0.08, -0.11], [0.22, -0.02], [0.27, 0.06], [0.24, 0.08], [0.001, 0.02]], x, y, z, 14);
    for (let k = 0; k < 5; k++) diya(x + Math.cos(k / 5 * TAU) * 0.22, y + 0.06, z + Math.sin(k / 5 * TAU) * 0.22, 0.7);
  }
  // stylised carved elephant facing +x (dir 1) or -x (dir -1), standing at y0: a prop of its own mesh (one stone
  // material), broken up from its bounds when it falls
  function elephant(x, z, y0, dir) {
    const parts = [], P = (g) => { xf(g, x, y0, z, dir > 0 ? 0 : PI); g = clean(g); worldUV(g, 1 / M.stone.userData.m); parts.push(g); };
    { const g = new RoundedBoxGeometry(0.95, 0.55, 0.52, 2, 0.17); g.translate(-0.05, 0.62, 0); P(g); }
    for (const [lx, lz] of [[-0.35, -0.15], [-0.35, 0.15], [0.25, -0.15], [0.25, 0.15]]) { const g = new THREE.CylinderGeometry(0.09, 0.1, 0.4, 8); g.translate(lx, 0.2, lz); P(g); }
    { const g = new RoundedBoxGeometry(0.4, 0.46, 0.42, 2, 0.15); g.translate(0.52, 0.82, 0); P(g); }
    for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(0.06, 0.36, 0.28); g.rotateY(s * 0.45); g.translate(0.44, 0.84, s * 0.27); P(g); }
    { const g = new THREE.CylinderGeometry(0.08, 0.09, 0.32, 8); g.rotateZ(-0.25); g.translate(0.74, 0.64, 0); P(g); }
    { const g = new THREE.CylinderGeometry(0.055, 0.075, 0.3, 8); g.rotateZ(-0.6); g.translate(0.84, 0.38, 0); P(g); }
    for (const s of [-1, 1]) { const g = new THREE.ConeGeometry(0.03, 0.22, 6); g.rotateZ(-1.9); g.translate(0.78, 0.6, s * 0.1); P(g); }
    { const g = new THREE.CylinderGeometry(0.02, 0.025, 0.3, 5); g.rotateZ(0.3); g.translate(-0.56, 0.6, 0); P(g); }
    { const g = new THREE.BoxGeometry(0.5, 0.04, 0.56); g.translate(-0.02, 0.9, 0); P(g); }          // the carved saddle cloth
    for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(0.5, 0.28, 0.02); g.translate(-0.02, 0.76, s * 0.275); P(g); }
    const mesh = new THREE.Mesh(mergeGeometries(parts), M.stone); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'elephant'; root.add(mesh);
    const bb = new THREE.Box3().setFromObject(mesh), c = bb.getCenter(new THREE.Vector3());
    return prop('custom', c.x, y0, c.z, 0, 1, { mesh, hp: 160 });
  }

  // ---------- the summit ----------
  // Floor slabs (top y = 0, 8 m thick masonry). The kund is a 12 m square in the centre.
  const SLAB = -8;
  const floors = [
    [-23, 23, -23, -7], [-23, 23, 7, 23], [-17, -6, -7, 7], [6, 23, -7, 7], [-6, 6, -7, -6], [-6, 6, 6, 7],
    [11, 23, -30, -24], [-23, -11, -30, -24], [7, 23, 24, 30], [-23, -7, 24, 30],             // gardens behind the walls
    [13, 23, -38, -30], [-23, -13, -38, -30],                                                     // and on beside the temple to the upper terrace's foot
  ];
  for (const [x0, x1, z0, z1] of floors) { cbox(x0, x1, SLAB, 0, z0, z1); vbox(M.base, x0, x1, SLAB, -0.02, z0, z1); }
  // court paving: sandstone flags, an octagonal carved border (flats at +-21), gravel precincts in the corners outside it
  for (const [x0, x1, z0, z1] of floors.slice(0, 6)) vplane(M.floor, x0, x1, z0, z1, 0);
  for (const [x0, x1, z0, z1] of floors.slice(6)) vplane(M.slate, x0, x1, z0, z1, 0);
  const OCT = 21, OV = OCT * Math.tan(PI / 8);
  const oct = [[OV, -OCT], [OCT, -OV], [OCT, OV], [OV, OCT], [-OV, OCT], [-OCT, OV], [-OCT, -OV], [-OV, -OCT]];
  for (const [sx, sz] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
    const tri = [[sx * (OV + 0.4), sz * OCT], [sx * OCT, sz * (OV + 0.4)], [sx * OCT, sz * OCT]];
    vpoly(M.slate, tri, 0.006);
  }
  for (let i = 0; i < 8; i++) {                                   // carved border band
    const [ax, az] = oct[i], [bx, bz] = oct[(i + 1) % 8], len = Math.hypot(bx - ax, bz - az) + 0.6;
    const g = new THREE.PlaneGeometry(len, 0.66); g.rotateX(-PI / 2);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * len / 1.4, uv.getY(k));
    xf(g, (ax + bx) / 2, 0.02, (az + bz) / 2, -Math.atan2(bz - az, bx - ax)); add(M.border, g, false);
  }
  // the rangoli round the kund (a cut-out decal: the tank shows through its centre). Floor decals that overlap stand apart
  // by whole millimetres the depth buffer can still tell from 40 m up: paving 0, slate 0.006, rangoli 0.012, border 0.02,
  // runnel 0.024 between its lips at 0.026, drain 0.032, petals 0.036 (mm steps flickered from the air)
  { const g = new THREE.PlaneGeometry(22, 22); g.rotateX(-PI / 2); g.translate(0, 0.012, 0); add(M.rangoli, g, false); }
  // coping stones along every open edge
  const coping = (x0, x1, z0, z1) => vbox(M.pale, x0, x1, -0.45, 0.025, z0, z1, 0.05);
  coping(22.4, 23.1, -23, 23); coping(-23.1, -22.4, -23, -7); coping(-23.1, -22.4, 7, 23);
  coping(-23.1, -17, -7.6, -6.95); coping(-23.1, -17, 6.95, 7.6); coping(-17.6, -16.95, -7, 7);
  // corbels under the cantilevered east and west edges
  for (const sx of [-1, 1]) for (const z of sx < 0 ? [-19, -12, 12, 19] : [-19, -12, -4, 4, 12, 19]) {
    for (let k = 0; k < 3; k++) vbox(M.base, sx > 0 ? 22.2 - k * 1.6 : -22.2 + k * 1.6 - 1.6, sx > 0 ? 23.4 - k * 1.6 : -23.4 + k * 1.6, SLAB - 1.4 - k * 1.4, SLAB - k * 1.4, z - 0.8, z + 0.8, 0.1);
  }

  // ---------- the kund (stepped tank) ----------
  cbox(-6, 6, SLAB, -0.25, -6, 6);
  vplane(M.kund, -6, 6, -6, 6, -0.25);
  // every side: from the court up a step (0.12) to the rim (0.24), then down a dry step (0.0) and a wet one (-0.12)
  // to the bed (-0.25). All rises <= 0.24, under the 0.42 a body steps.
  for (const s of [-1, 1]) {
    const o = (a, b) => s > 0 ? [a, b] : [-b, -a];
    { const [a, b] = o(6.4, 6.9); sbox(M.pale, a, b, 0, 0.12, -6.9, 6.9, 0.03); sbox(M.pale, -6.4, 6.4, 0, 0.12, a, b, 0.03); }
    { const [a, b] = o(6, 6.4); sbox(M.carve, a, b, 0, 0.24, -6.4, 6.4, 0.03); sbox(M.carve, -6, 6, 0, 0.24, a, b, 0.03); }
    { const [a, b] = o(5.6, 6); sbox(M.pale, a, b, -0.25, 0, -4, 4, 0.03); sbox(M.pale, -4, 4, -0.25, 0, a, b, 0.03); }
    { const [a, b] = o(5.2, 5.6); sbox(M.pale, a, b, -0.25, -0.12, -4, 4, 0.03); sbox(M.pale, -4, 4, -0.25, -0.12, a, b, 0.03); }
    for (const t of [-1, 1]) { diyaRow(s * 6.2, -6.0 * t, s * 6.2, -0.4 * t, 0.24, 0.8); diyaRow(-6.0 * t, s * 6.2, -0.4 * t, s * 6.2, 0.24, 0.8); }
  }
  // corner plinths with carved elephants, a cluster of diyas on the outer corner
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x0 = sx > 0 ? 4 : -6, z0 = sz > 0 ? 4 : -6;
    sbox(M.carve, x0, x0 + 2, -0.25, 0.45, z0, z0 + 2, 0.08);
    vbox(M.pale, x0 - 0.04, x0 + 2.04, 0.38, 0.47, z0 - 0.04, z0 + 2.04, 0.03);
    elephant(sx * 4.95, sz * 5, 0.47, sx);
    diya(sx * 5.78, 0.47, sz * 5.78, 1.2); diya(sx * 5.5, 0.47, sz * 5.82); diya(sx * 5.82, 0.47, sz * 5.5); diya(sx * 4.2, 0.47, sz * 5.82); diya(sx * 5.82, 0.47, sz * 4.2);
  }
  // central island: a lamp pillar with the four element medallions (N water, E fire, S earth, W wind)
  sbox(M.carve, -1.3, 1.3, -0.25, 0.15, -1.3, 1.3, 0.12);
  sbox(M.pale, -0.75, 0.75, 0.15, 0.5, -0.75, 0.75, 0.06);
  vbox(M.carve, -0.4, 0.4, 0.5, 2.9, -0.4, 0.4, 0.06); cbox(-0.45, 0.45, 0.5, 2.9, -0.45, 0.45);
  for (const [y, r] of [[1.3, 0.56], [1.8, 0.5]]) {
    lathe(M.pale, [[0.3, y - 0.2], [r, y - 0.02], [r, y + 0.03], [r * 0.9, y + 0.05], [0.3, y + 0.05]], 0, 0, 0, 16);
    const m = Math.round(TAU * r / 0.2); for (let k = 0; k < m; k++) diya(Math.cos(k / m * TAU) * r * 0.9, y + 0.05, Math.sin(k / m * TAU) * r * 0.9, 0.85);
  }
  sbox(M.gold, -0.55, 0.55, 2.9, 3.12, -0.55, 0.55, 0.05);
  for (let k = 0; k < 8; k++) diya(Math.cos(k / 8 * TAU) * 0.46, 3.12, Math.sin(k / 8 * TAU) * 0.46, 0.85);
  kalasha(0, 3.12, 0, 0.9); cbox(-0.24, 0.24, 3.12, 3.85, -0.24, 0.24);
  [[0, -0.41, 1], [0.41, 0, 0], [0, 0.41, 2], [-0.41, 0, 3]].forEach(([gx, gz, e]) => {
    const g = new THREE.TorusGeometry(0.17, 0.03, 6, 20); xf(g, gx, 2.3, gz, gx !== 0 ? PI / 2 : 0); add(glyphMats[e], g);
    const d = new THREE.CircleGeometry(0.07, 12); xf(d, gx * 1.01, 2.3, gz * 1.01, gx > 0 ? PI / 2 : gx < 0 ? -PI / 2 : gz > 0 ? 0 : PI); add(glyphMats[e], d);
  });
  // stepping stones (tops at 0.1)
  const stones = [[0.25, -4.9], [-0.35, -3.55], [0.3, -2.25], [-0.2, 2.3], [0.35, 3.6], [-0.3, 4.9], [-4.9, 0.3], [-3.55, -0.3], [-2.25, 0.25], [2.3, -0.25], [3.6, 0.3], [4.9, -0.2]];
  for (const [x, z] of stones) { const s = 0.4 + R() * 0.06; sbox(M.pale, x - s, x + s, -0.25, 0.1, z - s, z + s, 0.12); }

  // ---------- terraces, stairs, balcony ----------
  function terraceTop(x0, x1, z0, z1, y) { cbox(x0, x1, SLAB, y, z0, z1); vbox(M.carve, x0, x1, SLAB, y - 0.02, z0, z1); vplane(M.floorWarm, x0, x1, z0, z1, y); }
  terraceTop(-11, 11, -30, -22, 2.5);
  cbox(-13, 13, SLAB, 2.5, -38.5, -30); vbox(M.carve, -13, 13, SLAB, 2.48, -38.5, -30);            // temple podium: its 1 m side ledges can be reached by a double jump from the gardens
  cbox(-12, 12, 2.5, 8.0, -38, -31);                                                                // the hall behind the front wall (solid, under the roof)
  terraceTop(-7, 7, 21, 28, 2.5);
  vbox(M.pale, -11.1, 11.1, 2.3, 2.55, -22.12, -21.9, 0.04);                                         // terrace lip moulding
  vbox(M.pale, -7.1, 7.1, 2.3, 2.55, 20.9, 21.12, 0.04);
  // stairs: n steps (10 to a terrace at 2.5) of 0.25 x 0.5, each a box that runs back under the landing; a red and gold runner up the middle
  function stair(x0, x1, zFoot, dir, n = 10) {
    const pos = [], uv = [], xm = (x0 + x1) / 2, hw = 0.72;
    let run = 0;
    const quad = (ya, za, yb, zb) => {             // a strip from (ya, za) to (yb, zb) across the runner
      const L = Math.hypot(yb - ya, zb - za), v0 = run / 1.4, v1 = (run + L) / 1.4; run += L;
      const p = [[xm - hw, ya, za, 0, v0], [xm + hw, ya, za, 1, v0], [xm + hw, yb, zb, 1, v1], [xm - hw, yb, zb, 0, v1]];
      const ord = dir > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      for (const k of ord) { pos.push(p[k][0], p[k][1], p[k][2]); uv.push(p[k][3], p[k][4]); }
    };
    for (let i = 0; i < n; i++) {
      const za = zFoot + dir * 0.5 * i, zb = za + dir * 0.5, top = 0.25 * (i + 1);
      sbox(M.pale, x0, x1, 0, top, Math.min(za, zb), Math.max(za, zb));
      quad(i ? top - 0.25 + 0.01 : 0.01, za - dir * 0.012, top + 0.01, za - dir * 0.012);
      quad(top + 0.01, za - dir * 0.012, top + 0.01, zb);
      diya(x0 + 0.17, top, (za + zb) / 2, 0.9); diya(x1 - 0.17, top, (za + zb) / 2, 0.9);
    }
    quad(0.25 * n + 0.01, zFoot + dir * 0.5 * n, 0.25 * n + 0.01, zFoot + dir * (0.5 * n + 1.4));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
    add(M.carpet, g, false);
  }
  stair(-10.5, -7.5, -17, -1); stair(7.5, 10.5, -17, -1); stair(-6.5, -3.5, 16, 1); stair(3.5, 6.5, 16, 1);
  // carved stone railings (vedika) with diyas along the rail
  const balustrade = (x0, x1, z0, z1, y = 2.5, h = 0.9) => {
    vbox(M.carve, x0, x1, y, y + h - 0.12, z0, z1, 0.04);
    vbox(M.pale, x0 - 0.05, x1 + 0.05, y + h - 0.12, y + h, z0 - 0.05, z1 + 0.05, 0.04);
    cbox(x0, x1, y, y + h, z0, z1);           // one box: the rail overhangs it by 0.05
    diyaRow(x1 - x0 > z1 - z0 ? x0 + 0.15 : (x0 + x1) / 2, x1 - x0 > z1 - z0 ? (z0 + z1) / 2 : z0 + 0.15, x1 - x0 > z1 - z0 ? x1 - 0.15 : (x0 + x1) / 2, x1 - x0 > z1 - z0 ? (z0 + z1) / 2 : z1 - 0.15, y + h, 0.7);
  };
  balustrade(-6.5, -2, -22, -21.72); balustrade(2, 6.5, -22, -21.72);
  balustrade(-11, -10.7, -30, -22); balustrade(10.7, 11, -30, -22);
  balustrade(-7, -6.72, 24, 30); balustrade(6.72, 7, 24, 30);          // the south side opens through the neck into the bazaar
  balustrade(-3.5, -1.5, 21, 21.28); balustrade(1.5, 3.5, 21, 21.28);
  // diyas along the open parts of the terrace lips
  diyaRow(-7.4, -21.96, -6.6, -21.96, 2.55, 0.4); diyaRow(-1.9, -21.96, 1.9, -21.96, 2.55, 0.5); diyaRow(6.6, -21.96, 7.4, -21.96, 2.55, 0.4);
  diyaRow(-1.4, 20.96, 1.4, 20.96, 2.55, 0.5);

  // ---------- enclosure walls (carved cornice and merlons), corner bastions ----------
  function wall(x0, x1, z0, z1, h = 4.2) {
    const ax = x1 - x0 > z1 - z0, ox = ax ? 0 : 0.12, oz = ax ? 0.12 : 0;
    vbox(M.base, x0, x1, 0, 1.1, z0, z1, 0.04);
    vbox(M.blocks, x0 + 0.03, x1 - 0.03, 1.1, h - 0.3, z0 + 0.03, z1 - 0.03);
    vbox(M.carve, x0 - ox, x1 + ox, h - 0.3, h, z0 - oz, z1 + oz, 0.03);
    const L = ax ? x1 - x0 : z1 - z0, n = Math.floor(L / 0.6);
    for (let i = 0; i < n; i++) {
      const c = (ax ? x0 : z0) + (i + 0.5) * L / n;
      if (ax) vbox(M.pale, c - 0.17, c + 0.17, h, h + 0.4, z0 + 0.1, z1 - 0.1); else vbox(M.pale, x0 + 0.1, x1 - 0.1, h, h + 0.4, c - 0.17, c + 0.17);
      if (i % 2 === 0) diya(ax ? c : (x0 + x1) / 2, h + 0.4, ax ? (z0 + z1) / 2 : c, 0.9);
    }
    cbox(x0, x1, 0, h + 0.4, z0, z1);
  }
  wall(11, 16.85, -24, -23); wall(21.15, 23, -24, -23); wall(-23, -21.65, -24, -23); wall(-17.35, -11, -24, -23); wall(7, 23, 23, 24); wall(-23, -7, 23, 24);
  for (const [x0, x1] of [[16.85, 21.15], [-21.65, -17.35]]) { cbox(x0, x1, SLAB, 0, -24, -23); vbox(M.base, x0, x1, SLAB, -0.02, -24, -23); vplane(M.floor, x0, x1, -24, -23, 0); }   // the gates' thresholds
  prop('arch', 19, 0, -23.5, 0, 1); prop('arch', -19.5, 0, -23.5, 0, 1);       // gateways into the north gardens and the stairs up
  for (const [x, z] of [[22.5, -23.5], [-22.5, -23.5], [22.5, 23.5], [-22.5, 23.5]]) {
    sbox(M.blocks, x - 0.65, x + 0.65, 0, 5.2, z - 0.65, z + 0.65, 0.06);
    vbox(M.base, x - 0.7, x + 0.7, 0, 1.1, z - 0.7, z + 0.7, 0.05);
    vbox(M.carve, x - 0.75, x + 0.75, 4.75, 5.19, z - 0.75, z + 0.75, 0.04);      // 1 cm under the shaft's top: no shared plane
    frustum(M.pale, 5.2, 5.75, sq(x, z, 0.75), sq(x, z, 0.5)); cbox(x - 0.65, x + 0.65, 5.2, 5.75, z - 0.65, z + 0.65);
    const yk = kalasha(x, 5.75, z, 0.5);
    flagpole(x, yk, z, 1.8, (x > 0) === (z > 0) ? 2 : 0);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) diya(x + a * 0.68, 5.2, z + b * 0.68);
  }

  // ---------- parapets on the cliffs (broken: a lower crumbled end beside each gap) ----------
  function parapet(x0, x1, z0, z1, brokenEnd) {      // brokenEnd: which end (along the long axis) is crumbled, -1 / 1 / 0
    const alongZ = z1 - z0 > x1 - x0, L = alongZ ? z1 - z0 : x1 - x0, cut = Math.min(0.9, L * 0.25);
    let a0 = alongZ ? z0 : x0, a1 = alongZ ? z1 : x1, b0 = a0, b1 = a1;
    if (brokenEnd < 0) { b0 = a0; b1 = a0 + cut; a0 += cut; } else if (brokenEnd > 0) { b0 = a1 - cut; b1 = a1; a1 -= cut; }
    const put = (s0, s1, h) => {
      const [X0, X1, Z0, Z1] = alongZ ? [x0, x1, s0, s1] : [s0, s1, z0, z1];
      vbox(M.blocks, X0, X1, 0, h - 0.1, Z0, Z1, 0.06);
      vbox(M.pale, X0 - 0.04, X1 + 0.04, h - 0.1, h, Z0 - 0.04, Z1 + 0.04, 0.03);
      cbox(X0, X1, 0, h, Z0, Z1);
      if (h > 0.6) diyaRow(alongZ ? (x0 + x1) / 2 : s0 + 0.25, alongZ ? s0 + 0.25 : (z0 + z1) / 2, alongZ ? (x0 + x1) / 2 : s1 - 0.25, alongZ ? s1 - 0.25 : (z0 + z1) / 2, h, 0.75);
    };
    put(a0, a1, 0.95);
    if (brokenEnd) put(b0, b1, 0.5);
  }
  parapet(22.5, 23, -22.6, -16, 1); parapet(22.5, 23, -11, -3.5, 1); parapet(22.5, 23, 3.5, 11, -1); parapet(22.5, 23, 16, 22.6, -1);
  parapet(-23, -22.5, -22.6, -16, 1); parapet(-23, -22.5, -11.5, -7.6, -1); parapet(-23, -22.5, 7.6, 11.5, 1); parapet(-23, -22.5, 16, 22.6, -1);
  parapet(-17.5, -17, -7, -2.6, 1); parapet(-17.5, -17, 2.6, 7, -1);
  // fallen parapet blocks lying beyond the edge on the corbels (below the floor: never in reach)
  for (const [x, z] of [[24.2, -13.5], [24.4, 13.6], [-24.3, 13.8], [-24.1, -13.7]]) { const g = new RoundedBoxGeometry(0.9, 0.5, 0.6, 2, 0.1); xf(g, x, -1.4, z, R() * 2, 0.3, 0.2); add(M.blocks, g); }

  // ---------- cover on the main floor ----------
  const pillarSpots = [];
  for (let k = 0; k < 8; k++) { const a = PI / 8 + k * PI / 4; pillarSpots.push([Math.cos(a) * 13.5, Math.sin(a) * 13.5]); }
  // the ring of carved pillars round the kund: props now (they crack, lose their capitals and topple)
  for (const [x, z] of pillarSpots) prop('pillar', x, 0, z, Math.atan2(x, z), 1.18);
  function lowWall(x0, x1, z0, z1) {
    vbox(M.carve, x0, x1, 0, 0.95, z0, z1, 0.05);
    vbox(M.pale, x0 - 0.06, x1 + 0.06, 0.95, 1.08, z0 - 0.06, z1 + 0.06, 0.03);
    vbox(M.pale, x0 + 0.04, x1 - 0.04, 1.08, 1.2, z0 + 0.04, z1 - 0.04, 0.05);
    cbox(x0, x1, 0, 1.2, z0, z1);
    const ax = x1 - x0 > z1 - z0;
    diyaRow(ax ? x0 + 0.25 : (x0 + x1) / 2, ax ? (z0 + z1) / 2 : z0 + 0.25, ax ? x1 - 0.25 : (x0 + x1) / 2, ax ? (z0 + z1) / 2 : z1 - 0.25, 1.2, 1.1);
  }
  lowWall(-2.5, 2.5, -14.8, -14.2); lowWall(-2.5, 2.5, 14.2, 14.8); lowWall(14.7, 15.3, -2.5, 2.5); lowWall(-14.1, -13.5, -2, 2);
  // short breakers where the walkable ring round the kund would otherwise open straight 40 m lanes
  for (const s of [-1, 1]) for (const t of [-1, 1]) { lowWall(s * 15 - 0.3, s * 15 + 0.3, t * 9 - 1.2, t * 9 + 1.2); lowWall(s * 9 - 1.2, s * 9 + 1.2, t * 12.8 - 0.3, t * 12.8 + 0.3); }

  // ---------- the mandapa (north): pillared hall, flat carved roof, stepped pyramid; shikharas behind ----------
  const colX = [-10, -6.8, -3.4, 3.4, 6.8, 10];
  const necks = colX.map((x) => carvedPillar(x, -28.6, 2.5, 4.6));
  sbox(M.carve, -11, 11, 7.1, 7.6, -28.95, -28.25, 0.03);                                     // architrave over the colonnade
  sbox(M.carve, -12, 12, 2.5, 7.6, -31, -30);                                                 // front wall
  vbox(M.carve, -12, 12, 2.5, 7.6, -38, -31);
  // doorway: dark sanctum behind a carved frame, a brass plaque, diyas on the threshold
  vbox(M.shadow, -1.5, 1.5, 2.5, 5.9, -30.04, -29.97);
  vbox(M.pale, -1.8, -1.5, 2.5, 6.15, -30.1, -29.94, 0.03); vbox(M.pale, 1.5, 1.8, 2.5, 6.15, -30.1, -29.94, 0.03);
  vbox(M.pale, -1.8, 1.8, 5.9, 6.25, -30.12, -29.92, 0.03); vbox(M.pale, -1.9, 1.9, 2.5, 2.62, -30.1, -29.85, 0.02);
  vbox(M.gold, -0.9, 0.9, 6.35, 6.85, -30.0, -29.94);
  diyaRow(-1.3, -29.75, 1.3, -29.75, 2.62, 0.43);
  swag(-1.8, 6.2, -29.88, 1.8, 6.2, -29.88, 0.35); strand(-1.65, 6.15, -29.86, 1.5); strand(1.65, 6.15, -29.86, 1.5);
  // jali windows: stone lattice over a dark ground
  for (const [x0, x1] of [[-7.6, -4.6], [4.6, 7.6]]) {
    vbox(M.shadow, x0, x1, 3.0, 5.9, -30.04, -29.97);
    for (let x = x0 + 0.25; x < x1 - 0.1; x += 0.3) vbox(M.pale, x - 0.035, x + 0.035, 3.0, 5.9, -29.98, -29.93);
    for (let y = 3.25; y < 5.85; y += 0.3) vbox(M.pale, x0, x1, y - 0.035, y + 0.035, -29.98, -29.93);
    vbox(M.pale, x0 - 0.15, x1 + 0.15, 2.85, 3.0, -30.08, -29.9, 0.02); vbox(M.pale, x0 - 0.15, x1 + 0.15, 5.9, 6.05, -30.08, -29.9, 0.02);
  }
  // roof slab with a sloping chhajja eave all round
  sbox(M.carve, -12.4, 12.4, 7.6, 8.1, -38.3, -27.9, 0.03);
  frustum(M.pale, 7.5, 7.62, [-13.2, 13.2, -38.9, -27.1], [-12.4, 12.4, -38.3, -27.9]);
  vbox(M.pale, -13.2, 13.2, 7.36, 7.5, -38.9, -27.1);
  cbox(-13.2, 13.2, 7.36, 7.62, -38.9, -27.1);
  diyaRow(-12.2, -27.98, 12.2, -27.98, 8.1, 0.6);
  // garlands between the colonnade capitals, strands down the pillars, bells and lamps in the bays
  for (let i = 0; i + 1 < colX.length; i++) if (colX[i + 1] - colX[i] < 4) swag(colX[i], 7.05, -28.2, colX[i + 1], 7.05, -28.2, 0.55);
  swag(-3.4, 7.05, -28.2, 3.4, 7.05, -28.2, 0.8);
  colX.forEach((x, i) => { ring(x, necks[i] + 0.1, -28.6, 0.36); strand(x, necks[i] + 0.05, -28.22, 1.1); });
  bell(-8.4, 7.1, -28.6, 0.42); bell(8.4, 7.1, -28.6, 0.42); bell(-1.2, 7.1, -28.6, 0.36); bell(1.2, 7.1, -28.6, 0.36);
  hangingLamp(-5.1, 7.1, -28.6, 0.9); hangingLamp(5.1, 7.1, -28.6, 0.9);
  // stepped pyramid (phamsana) over the hall, a bell-shaped crown and kalasha
  {
    const tiers = [[9.6, 2.3], [8.0, 1.95], [6.4, 1.6], [4.8, 1.25]];
    tiers.forEach(([hx, hz], i) => {
      const y = 8.1 + i * 0.55;
      sbox(M.carve, -hx, hx, y, y + 0.55, -30.2 - hz, -30.2 + hz, 0.04);
      vbox(M.pale, -hx - 0.06, hx + 0.06, y + 0.43, y + 0.535, -30.2 - hz - 0.06, -30.2 + hz + 0.06, 0.02);      // top 1.5 cm under the tier's: no shared plane
      diyaRow(-hx + 0.3, -30.2 + hz - 0.1, hx - 0.3, -30.2 + hz - 0.1, y + 0.55, 0.9);
    });
    lathe(M.pale, [[1.15, 0], [1.1, 0.25], [0.85, 0.6], [0.5, 0.82], [0.2, 0.9], [0.001, 0.92]], 0, 10.3, -30.2, 20);
    cbox(-0.95, 0.95, 10.3, 11.1, -31.15, -29.25);
    const yk = kalasha(0, 11.2, -30.2, 0.8); cbox(-0.25, 0.25, 11.1, yk, -30.45, -29.95);
  }
  shikhara(0, -35.0, 8.1, 15, 3.0, 10, 4);
  for (const sx of [-1, 1]) shikhara(sx * 7.6, -35.6, 8.1, 7.0, 1.6, 6, 2);
  for (const sx of [-1, 1]) flagpole(sx * 12.1, 8.1, -28.2, 2.6, sx > 0 ? 0 : 1);

  // ---------- bell shrine (behind the north-east wall): carved pillars, a great brass bell, its own shikhara ----------
  {
    const x = 14.5, z = -27;
    sbox(M.carve, x - 2, x + 2, 0, 3.2, z - 2, z + 2, 0.08);
    vbox(M.pale, x - 2.15, x + 2.15, 3.0, 3.25, z - 2.15, z + 2.15, 0.05);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) carvedPillar(x + sx * 1.6, z + sz * 1.6, 3.25, 4.0, 0.22, false, false);
    sbox(M.carve, x - 1.9, x + 1.9, 7.25, 7.6, z - 1.9, z + 1.9, 0.05);
    vbox(M.pale, x - 2.05, x + 2.05, 7.18, 7.32, z - 2.05, z + 2.05, 0.02);
    rod(M.carve, x - 1.6, 6.92, z, x + 1.6, 6.92, z, 0.09, 6);
    bell(x, 6.85, z, 1.6, 0.012); cdisc(x, z, 5.1, 6.1, 0.72); cbox(x - 0.45, x + 0.45, 6.1, 6.85, z - 0.45, z + 0.45);
    swag(x - 1.6, 7.15, z + 1.85, x + 1.6, 7.15, z + 1.85, 0.45);
    diyaRow(x - 2.0, z + 2.08, x + 2.0, z + 2.08, 3.25, 0.5);
    shikhara(x, z, 7.6, 5.0, 1.75, 5, 2);
  }

  // ---------- torana on the south balcony, lamp towers flanking it ----------
  {
    const z = 24.5;
    for (const x of [-1.8, 1.8]) { const yn = carvedPillar(x, z, 2.5, 4.2, 0.34); ring(x, yn + 0.1, z, 0.34); strand(x, yn + 0.05, z - 0.36, 2.2); }
    sbox(M.carve, -2.6, 2.6, 6.7, 7.1, z - 0.3, z + 0.3, 0.03);                                // lower lintel
    // multi-lobed arch between the pillars
    {
      const sh = new THREE.Shape(), xa = 1.46, yb = 5.0, rise = 1.35;
      sh.moveTo(-xa, 6.7); sh.lineTo(xa, 6.7); sh.lineTo(xa, yb);
      for (let i = 1; i < 70; i++) { const s = i / 70 * PI, k = 1 - 0.075 * Math.abs(Math.sin(s * 7)); sh.lineTo(Math.cos(s) * xa * k, yb + Math.sin(s) * rise * k); }
      sh.lineTo(-xa, yb); sh.lineTo(-xa, 6.7);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false, curveSegments: 1 }); g.translate(0, 0, z - 0.15); add(M.carve, g);
      cbox(-xa, xa, 6.22, 6.7, z - 0.15, z + 0.15);
      for (const s of [-1, 1]) cbox(s > 0 ? 0.82 : -xa, s > 0 ? xa : -0.82, yb, 6.22, z - 0.15, z + 0.15);
    }
    for (const x of [-1.8, 0, 1.8]) vbox(M.carve, x - 0.12, x + 0.12, 7.1, 7.4, z - 0.2, z + 0.2);
    sbox(M.carve, -3.0, 3.0, 7.4, 7.85, z - 0.35, z + 0.35, 0.04);                             // upper beam
    cbox(-2.6, 2.6, 7.1, 7.4, z - 0.2, z + 0.2);
    // crest: a stepped, lobed pediment with a kalasha, flags on the beam ends
    frustum(M.carve, 7.85, 8.55, [-1.3, 1.3, z - 0.2, z + 0.2], [-0.7, 0.7, z - 0.2, z + 0.2]);
    lathe(M.pale, [[0.001, 0], [0.45, 0], [0.42, 0.2], [0.25, 0.4], [0.001, 0.48]], 0, 8.55, z, 12);
    cbox(-1.3, 1.3, 7.85, 8.55, z - 0.2, z + 0.2); kalasha(0, 9.0, z, 0.55);
    for (const s of [-1, 1]) { const yk = kalasha(s * 2.75, 7.85, z, 0.4); flagpole(s * 2.75, yk, z, 1.6, s > 0 ? 0 : 2); }
    swag(-2.5, 6.95, z - 0.33, -0.85, 6.95, z - 0.33, 0.3); swag(-0.85, 6.95, z - 0.33, 0.85, 6.95, z - 0.33, 0.3); swag(0.85, 6.95, z - 0.33, 2.5, 6.95, z - 0.33, 0.3);
    swag(-2.9, 7.75, z - 0.38, 2.9, 7.75, z - 0.38, 0.25);
    hangingLamp(0, 6.35, z, 0.75);
    for (const x of [-0.85, 0.85]) bell(x, 6.13, z, 0.32);
    diyaRow(-2.85, z - 0.3, 2.85, z - 0.3, 7.85, 0.6);
    for (const x of [-5.3, 5.3]) deepastambha(x, z, 2.5, 1.1);
  }
  // deepastambhas flanking the mandapa door
  for (const sx of [-1, 1]) deepastambha(sx * 3.0, -27.2, 2.5, 1.05);
  // a carpet from the stairs' landing to the door
  {
    const g = new THREE.PlaneGeometry(1.6, 6.4); g.rotateX(-PI / 2); g.translate(0, 2.51, -26.8);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k) * 6.4 / 1.4);
    add(M.carpet, g, false);
  }

  // ---------- shrines ----------
  const braziers = [];
  // Fire, north-east: the havan kund (square stepped fire altar) with its open flame; brass standing lamps at the corners
  {
    const x = 17.5, z = -17.5;
    sbox(M.pale, x - 2.5, x + 2.5, 0, 0.3, z - 2.5, z + 2.5, 0.06);
    sbox(M.carve, x - 1.1, x + 1.1, 0.3, 1.3, z - 1.1, z + 1.1, 0.06);
    vbox(M.pale, x - 1.38, x + 1.38, 1.3, 1.55, z - 1.38, z + 1.38, 0.04);
    vbox(M.pale, x - 1.31, x + 1.31, 1.55, 1.8, z - 1.31, z + 1.31, 0.04);
    vbox(M.pale, x - 1.24, x + 1.24, 1.8, 2.04, z - 1.24, z + 1.24, 0.04);
    vplane(M.ember, x - 0.85, x + 0.85, z - 0.85, z + 0.85, 2.045);
    cbox(x - 1.38, x + 1.38, 1.3, 2.05, z - 1.38, z + 1.38);
    braziers.push({ x, y: 3.1, z, r: 1.2 });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      samai(x + sx * 2.15, z + sz * 2.15, 0.3);
      diya(x + sx * 1.32, 1.55, z + sz * 1.32, 1.1);
    }
    diyaRow(x - 2.4, z + 2.4, x + 2.4, z + 2.4, 0.3, 0.6); diyaRow(x - 2.4, z - 2.4, x - 2.4, z + 2.4, 0.3, 0.6);
  }
  // Water, north-west: a carved screen with a gomukh (cow-mouth spout) pouring into a round basin, kalash pots,
  // a runnel to the kund
  let fallGeo = null, spillGeo = null;
  {
    const x = -17.5, z = -17.5;
    sbox(M.pale, x - 2.5, x + 2.5, 0, 0.3, z - 2.5, z + 2.5, 0.06);
    sbox(M.carve, x - 2.5, x + 2.5, 0.3, 3.6, z - 2.6, z - 1.9, 0.08);
    sbox(M.carve, x - 2.6, x - 1.9, 0.3, 2.6, z - 1.9, z + 1.2, 0.08);
    vbox(M.pale, x - 2.7, x + 2.7, 3.6, 3.85, z - 2.75, z - 1.75, 0.06); cbox(x - 2.7, x + 2.7, 3.6, 3.85, z - 2.75, z - 1.75);
    // niche with a blue-glazed water medallion
    vbox(M.shadow, x - 0.55, x + 0.55, 2.3, 3.0, z - 1.905, z - 1.89);
    { const g = new THREE.CircleGeometry(0.55, 14, 0, PI); xf(g, x, 3.0, z - 1.895); add(M.shadow, g); }
    for (const s of [-1, 1]) vbox(M.pale, x + s * 0.55 - 0.08, x + s * 0.55 + 0.08, 2.25, 3.0, z - 1.93, z - 1.86);
    { const g = new THREE.TorusGeometry(0.63, 0.07, 4, 14, PI); xf(g, x, 3.0, z - 1.89); add(M.pale, g); }
    { const g = new THREE.CircleGeometry(0.2, 18); xf(g, x, 3.05, z - 1.885); add(glyphMats[1], g); }
    // the gomukh
    {
      const hy = 2.82, hz = z - 1.62, P = (g, mat = M.pale) => add(mat, g);
      { const g = new RoundedBoxGeometry(0.44, 0.4, 0.5, 2, 0.12); g.translate(x, hy + 0.02, hz - 0.05); P(g); }
      { const g = new RoundedBoxGeometry(0.3, 0.24, 0.24, 2, 0.08); g.translate(x, hy - 0.1, hz + 0.25); P(g); }
      for (const s of [-1, 1]) {
        const h = new THREE.ConeGeometry(0.045, 0.3, 6); xf(h, x + s * 0.17, hy + 0.3, hz - 0.12, 0, 0, -s * 0.6); P(h);
        const e = new THREE.BoxGeometry(0.2, 0.06, 0.12); xf(e, x + s * 0.28, hy + 0.1, hz - 0.1, 0, 0, s * 0.3); P(e);
      }
      const sp = new THREE.CylinderGeometry(0.07, 0.09, 0.14, 10); xf(sp, x, hy - 0.2, hz + 0.38, 0, PI / 2); P(sp, M.gold);
      cbox(x - 0.3, x + 0.3, 2.55, 3.15, z - 1.9, z - 1.18);
      swag(x - 0.75, 3.55, z - 1.85, x + 0.75, 3.55, z - 1.85, 0.3);
    }
    lathe(M.carve, [[1.2, 0.3], [1.55, 0.3], [1.62, 0.5], [1.58, 0.9], [1.45, 0.95], [1.35, 0.7]], x, 0, z + 0.1, 24);
    cdisc(x, z + 0.1, 0.3, 0.95, 1.6);
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; diya(x + Math.cos(a) * 1.52, 0.95, z + 0.1 + Math.sin(a) * 1.52, 0.9); }
    // kalash pots on the side screen
    for (const dz of [-1.0, -0.58, -0.16]) kalasha(x - 2.25, 2.6, z + dz, 0.48, M.bronze);
    cbox(x - 2.42, x - 2.08, 2.6, 3.0, z - 1.18, z + 0.01);
    // fall: a ribbon from the spout to the basin water
    const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([x, 2.58 - t * t * 1.73 - t * 0.1, z - 1.26 + t * 0.91]); }
    fallGeo = ribbon(pts, 0.28);
    spillGeo = ribbon([[-15.15, 0.31, -15.15], [-15.0, 0.22, -15.0], [-14.9, 0.02, -14.9]], 0.38, true);
  }
  // Earth, south-east: a natural rock outcrop of standing stones and boulders on gravel, a small carved stone, a tulsi planter
  const tulsi = [];
  {
    const x = 17.5, z = 17.5;
    vpoly(M.slate, [[x - 2.9, z - 2.9], [x + 2.9, z - 2.9], [x + 2.9, z + 2.9], [x - 2.9, z + 2.9]], 0.007);
    const stand = [[16.0, 19.7, 0.5, 0.4, 3.5], [18.9, 18.8, 0.45, 0.45, 2.9], [19.5, 15.8, 0.4, 0.35, 2.4]];
    for (const [sx, sz, hw, hd, h] of stand) {
      sbox(M.rock, sx - hw, sx + hw, 0, h, sz - hd, sz + hd, 0.18);
      vbox(glyphMats[2], sx - hw * 0.4, sx + hw * 0.4, h * 0.55, h * 0.7, sz - hd - 0.015, sz - hd + 0.01);
    }
    const boulders = [[15.3, 16.3, 0.8, 0.55, 0.7], [20.3, 20.6, 0.7, 0.5, 0.8], [14.9, 19.9, 0.5, 0.36, 0.5], [17.9, 16.4, 0.55, 0.4, 0.45]];
    boulders.forEach(([bx, bz, hw, h, hd], i) => {
      const g = new THREE.IcosahedronGeometry(1, 2); g.deleteAttribute('normal'); g.deleteAttribute('uv');
      const m = mergeVertices(g), p = m.attributes.position;
      for (let k = 0; k < p.count; k++) { const a = p.getX(k), b = p.getY(k), c = p.getZ(k), n = 0.86 + vnoise3(a * 2.3 + i * 5, b * 2.3, c * 2.3) * 0.14; p.setXYZ(k, bx + a * hw * n, Math.max(0.02, h * 0.75 + b * h * 1.25 * n), bz + c * hd * n); }
      m.computeVertexNormals(); add(M.rock, m);
      cbox(bx - hw, bx + hw, 0, h * 2, bz - hd, bz + hd);
    });
    // carved stone tablet
    vbox(M.pale, 20.0, 20.6, 0, 0.12, 17.4, 17.8, 0.03);
    vbox(M.carve, 20.08, 20.52, 0.12, 0.88, 17.5, 17.68, 0.04);
    { const g = new THREE.CylinderGeometry(0.22, 0.22, 0.18, 14, 1, false, 0, PI); xf(g, 20.3, 0.88, 17.59, PI / 2, PI / 2); add(M.carve, g); }
    cbox(20.0, 20.6, 0, 1.1, 17.4, 17.8);
    diya(20.15, 0.12, 17.82); diya(20.45, 0.12, 17.82);
    // tulsi vrindavan
    vbox(M.pale, 15.95, 16.85, 0, 0.15, 17.25, 18.15, 0.03);
    vbox(M.carve, 16.05, 16.75, 0.15, 0.95, 17.35, 18.05, 0.03);
    frustum(M.pale, 0.95, 1.1, sq(16.4, 17.7, 0.36), sq(16.4, 17.7, 0.44));
    vbox(M.shadow, 16.25, 16.55, 0.35, 0.65, 18.05, 18.06);
    cbox(15.95, 16.85, 0, 1.1, 17.25, 18.15);
    tulsi.push([16.4, 1.25, 17.7, 0.34], [16.3, 1.4, 17.62, 0.22], [16.5, 1.38, 17.8, 0.22]);
    diya(16.4, 0.15, 18.22, 1.1);
  }
  // Wind, south-west: tall poles flying long saffron and white pennants, bunting, wind chimes, a rack of bells
  {
    const x = -17.5, z = 17.5;
    sbox(M.pale, x - 2.5, x + 2.5, 0, 0.3, z - 2.5, z + 2.5, 0.06);
    const poles = [[x, z, 9.2], [x - 2.3, z - 2.3, 7.2], [x + 2.3, z - 2.3, 7.6], [x - 2.3, z + 2.3, 7.0], [x + 2.3, z + 2.3, 7.4]];
    poles.forEach(([px, pz, h], i) => {
      sbox(M.wood, px - 0.1, px + 0.1, 0.3, h, pz - 0.1, pz + 0.1);
      vbox(M.carve, px - 0.2, px + 0.2, 0.3, 0.7, pz - 0.2, pz + 0.2, 0.03);
      for (const y of [2.5, 4.5]) vcyl(M.gold, px, pz, y, y + 0.08, 0.12, 10);
      const g = new THREE.SphereGeometry(0.14, 8, 6); xf(g, px, h + 0.1, pz); add(M.gold, g);
      pennant(px, h - 0.15, pz, i ? 2.6 : 3.2, 0.62, i % 2 ? 4 : 0, 6);
      if (!i) pennant(px, h - 1.0, pz, 2.2, 0.5, 2, 5);
    });
    for (let i = 1; i < poles.length; i++) { const [ax, az, ah] = poles[0], [bx, bz, bh] = poles[i]; bunting(ax, ah - 0.4, az, bx, bh - 0.45, bz, 7); }
    bunting(x - 2.3, 6.6, z + 2.3, x - 2.3, 4.4, 23.05, 5);
    bunting(x + 2.3, 7.0, z + 2.3, x + 2.3, 4.4, 23.05, 5);
    // chimes and bells under a crossbar on the centre pole
    rod(M.wood, x - 0.8, 7.6, z, x + 0.8, 7.6, z, 0.05, 6);
    for (let i = 0; i < 6; i++) { const cx = x - 0.65 + i * 0.26; if (i % 2) bell(cx, 7.55, z, 0.24, 0.12); else rod(glyphMats[3], cx, 7.55, z, cx, 6.95 - (i % 3) * 0.15, z, 0.025, 6); }
    // bell rack: a low carved wall, two posts and a beam hung with bells
    const rx0 = -19.9, rx1 = -15.1, rz0 = 20.5, rz1 = 21.3;
    vbox(M.carve, rx0, rx1, 0.3, 0.95, rz0 + 0.1, rz1 - 0.1, 0.04);
    vbox(M.pale, rx0 - 0.05, rx1 + 0.05, 0.95, 1.05, rz0 + 0.05, rz1 - 0.05, 0.03);
    vbox(M.carve, rx0, rx0 + 0.22, 1.05, 1.68, rz0 + 0.2, rz1 - 0.2); vbox(M.carve, rx1 - 0.22, rx1, 1.05, 1.68, rz0 + 0.2, rz1 - 0.2);
    vbox(M.wood, rx0, rx1, 1.56, 1.68, rz0 + 0.28, rz1 - 0.28);
    cbox(rx0, rx1, 0.3, 1.68, rz0, rz1);
    for (let i = 0; i < 6; i++) bell(rx0 + 0.5 + i * 0.76, 1.56, (rz0 + rz1) / 2, 0.42, 0.1);
    diyaRow(rx0 + 0.2, (rz0 + rz1) / 2, rx1 - 0.2, (rz0 + rz1) / 2, 1.05, 0.95);
  }
  // ribbon through points facing the court (for falls and spills); uv.y runs along it
  function ribbon(pts, w, diag = false) {
    const pos = [], uv = [], idx = [];
    pts.forEach(([x, y, z], i) => {
      const t = i / (pts.length - 1), hx = diag ? w / 2 * 0.7071 : w / 2, hz = diag ? -w / 2 * 0.7071 : 0;
      pos.push(x - hx, y, z - hz, x + hx, y, z + hz); uv.push(0, t, 1, t);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  // diyas round the shrine plinths that face the court
  diyaRow(-19.9, -15.0, -15.0, -15.0, 0.3, 0.7); diyaRow(-15.0, -19.9, -15.0, -15.0, 0.3, 0.7);
  diyaRow(-19.9, 15.0, -15.0, 15.0, 0.3, 0.7); diyaRow(-15.0, 15.0, -15.0, 19.9, 0.3, 0.7);

  // ---------- the west bay: rope bridge and the outlying rock with a chhatri ----------
  {
    cbox(-22.4, -17, -0.25, 0, -1.25, 1.25);
    const n = 18;
    for (let i = 0; i < n; i++) {
      const x0 = -22.4 + i * (5.4 / n), x1 = x0 + 5.4 / n - 0.04, xc = (x0 + x1) / 2, sag = -Math.sin(((xc + 22.4) / 5.4) * PI) * 0.07;
      const g = new RoundedBoxGeometry(x1 - x0, 0.1, 2.5 - (i % 3) * 0.06, 1, 0.02); xf(g, xc, -0.05 + sag, (i % 2) * 0.04, 0, 0, 0); add(M.wood, g);
    }
    for (const sz of [-1.12, 1.12]) {
      rod(M.wood, -22.4, -0.18, sz, -17, -0.18, sz, 0.09, 6);
      rod(M.rope, -22.4, 0.02, sz * 1.13, -17, 0.02, sz * 1.13, 0.03, 4);
    }
    for (const px of [-16.75, -22.6]) for (const sz of [-1.5, 1.5]) {
      sbox(M.wood, px - 0.13, px + 0.13, -0.3, 1.1, sz - 0.13, sz + 0.13, 0.03);
      const g = new THREE.SphereGeometry(0.14, 8, 6); xf(g, px, 1.12, sz); add(M.gold, g);
      rod(M.rope, px, 0.95, sz, px + (px > -20 ? -0.5 : 0.5), 0.02, sz * 0.75, 0.025, 4);
      diya(px, 1.26, sz, 0.9);
    }
    // the outlying rock: flat mossy top r 4 at y 0
    const x = -26, z = 0;
    cdisc(x, z, -6, 0, 4, 0.14);
    const top = new THREE.CircleGeometry(4.05, 40); top.rotateX(-PI / 2); top.translate(x, 0, z); add(M.slate, top);
    add(M.rock, spire(x, z, 4.0, 4.0, -0.02, -70, 77, false));
    // a wind-bent pine
    vcyl(M.bark, -27.3, -1.4, 0, 2.6, 0.3, 9, 0.22);
    for (const [a, c] of discRects(0.3, 0.1)) cbox(-27.3 - a, -27.3 + a, 0, 2.6, -1.4 - c, -1.4 + c);
    rod(M.bark, -27.3, 2.5, -1.4, -26.2, 3.3, -0.6, 0.2, 7);
    rod(M.bark, -27.3, 2.4, -1.4, -28.4, 3.0, -2.2, 0.16, 7);
    // the chhatri: a platform, four pillars, a slab with a short eave, a dome and a kalasha
    const cx = -24.9, cz = 1.8;
    chhatri(cx, cz, 0, 4);
    swag(cx - 0.92, 2.1, cz - 1.08, cx + 0.92, 2.1, cz - 1.08, 0.3); swag(cx + 1.08, 2.1, cz - 0.92, cx + 1.08, 2.1, cz + 0.92, 0.3);
  }

  // ---------- clay pots, urns and chests about the court (props) ----------
  for (const [k, x, z] of [
    ['urn', -0.7, -21.4], ['jar', 0.45, -21.35], ['jar', -0.05, -20.45], ['jar', -0.5, 20.4], ['crate', 0.6, 20.45],
    ['crate', 20.4, -6.2], ['jar', 21.2, -5.0], ['jar', 20.3, -4.85], ['crate', -16.3, 8.3], ['jar', -13.9, 9.7],
    ['crate', 6.5, 13.6], ['crate', -6.5, -13.6], ['jar', 16.0, 3.1], ['crate', 15.9, -3.2], ['urn', -13.0, 2.65],
    ['crate', 12.0, -20.5], ['crate', -12.0, 20.0],
  ]) prop(k, x, 0, z, R() * TAU, k === 'crate' ? 0.95 + R() * 0.3 : 1);
  // seated guardian devas flanking the north stairs' feet
  prop('statue', -12.2, 0, -17.2, 0, 1.05); prop('statue', 12.2, 0, -17.2, 0, 1.05);

  // ---------- summit rock, satellite spires (with trees), far rocks ----------
  // a displaced, roughly round column: top half sizes (hx, hz) at yTop, narrowing then flaring below
  function spire(cx, cz, hx, hz, yTop, yBot, seed, flare = true, exp = 2) {
    const N = 40, L = 16, pos = [], idx = [];
    for (let j = 0; j <= L; j++) {
      const t = j / L, y = yTop + (yBot - yTop) * t;
      const neck = flare ? 1 - 0.32 * Math.sin(Math.min(1, t * 2.2) * PI * 0.5) + 1.6 * Math.pow(Math.max(0, t - 0.35), 1.6) : 1 - 0.1 * t + 0.5 * t * t;
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const se = Math.pow(Math.pow(Math.abs(ca), exp) + Math.pow(Math.abs(sa), exp), -1 / exp);
        const nz = vnoise3(ca * 2 + seed, y * 0.12, sa * 2) * 0.55 + vnoise3(ca * 6, y * 0.4 + seed, sa * 6) * 0.25;
        const k = j === 0 ? 1 : neck * (0.8 + nz * 0.26);
        pos.push(cx + ca * se * hx * k, y + (j === 0 ? 0 : (nz - 0.4) * 1.5), cz + sa * se * hz * k);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) {
      const a = j * N + i, b = j * N + (i + 1) % N, c = a + N, d = b + N; idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  add(M.rock, spire(0, -5, 16, 29, -7.5, -95, 3, true, 2.6));
  add(M.rock, spire(14.5, -27, 2.4, 2.4, -7.5, -60, 9, true, 4));
  // satellite spires: tops below the kill plane near the court, higher far away; deodars, rhododendrons on their tops
  const treeSpots = [];       // [x, groundY, z, kind (0 broadleaf / rhododendron tree, 1 deodar, 2 bush), scale, solid]
  {
    const sp = [[58, -38, 4.5, 30], [-60, -36, 5, 200], [56, 42, 3.5, 60], [-58, 42, 4, 140], [66, -6, 4, 340], [-66, 10, 6, 250],
      [70, 12, 7, 20], [-75, -18, 8, 180], [62, -60, 7, 320], [-58, 70, 8, 230], [15, -82, 9, 280], [-20, 86, 6, 110], [90, 50, 10, 40], [-95, 30, 9, 200]];
    sp.forEach(([x, z, r], i) => {
      const d = Math.hypot(x, z), topY = d < 72 ? -14 - R() * 4 : -12 + R() * 22;
      add(M.rock, spire(x, z, r, r * (0.8 + R() * 0.4), topY, -110, i * 7.1, true, 2));
      const cap = new THREE.CircleGeometry(r * 0.98, 24); cap.rotateX(-PI / 2); cap.translate(x, topY + 0.02, z); add(M.slate, cap);
      const n = 2 + Math.floor(r / 2.5);
      for (let k = 0; k < n; k++) {
        const a = R() * TAU, rr = R() * r * 0.6;
        treeSpots.push([x + Math.cos(a) * rr, topY, z + Math.sin(a) * rr, (i + k) % 4 === 0 ? 2 : (R() < 0.6 ? 1 : 0), 0.8 + R() * 0.7]);
      }
    });
  }
  // gardens behind the walls (these trunks are solid); the north-west garden holds the banyan
  const gardenTrees = [[22.2, -26.4, 1, 1.0], [22.0, -29.5, 0, 0.8], [15.0, -35.6, 0, 1.0], [22.0, -34.0, 1, 0.9], [-15.2, -35.2, 1, 1.0], [-15.0, -31.4, 0, 0.9],
    [8.8, 25.6, 0, 1.0], [15.6, 26.6, 0, 1.15], [20.6, 27.9, 1, 1.0], [-8.8, 25.6, 0, 1.05], [-15.6, 26.9, 1, 1.0], [-20.4, 27.4, 0, 1.1]];
  for (const [x, z, k, s] of gardenTrees) treeSpots.push([x, 0, z, k, s, true]);
  for (const [x, z, s] of [[9.4, 28.6, 0.9], [18.2, 25.1, 1.0], [22.2, 25.4, 0.8], [-9.4, 28.6, 0.9], [-18.0, 25.2, 1.1], [-22.0, 25.0, 0.8], [12.2, -25.0, 0.8], [21.8, -24.9, 1.0], [-12.0, -29.3, 0.9], [-22.2, -24.9, 0.9], [-28.4, 1.6, 0.8], [-23.6, -2.6, 0.7]]) treeSpots.push([x, 0, z, 2, s]);
  // ======================================================================================================
  // ---------- round 4: the districts round the court (about 2.3 times the floor) ----------
  // ======================================================================================================
  const fires = [];                  // [x, y, z, size, kind]: braziers and the havan, made into flames with the diyas
  fires.push([17.5, 2.05, -17.5, 1.0, 'pyre']);                 // the havan kund's sacred fire
  const tanks = [];                  // [x0, x1, z0, z1, y]: water surfaces drawn in the water section below
  const copingY = (x0, x1, z0, z1, y) => vbox(M.pale, x0, x1, y - 0.45, y + 0.025, z0, z1, 0.05);
  // a district's floor: masonry from the cloud-side footing up, a carved band under the paving when it stands high
  function slab(x0, x1, z0, z1, y, floorMat, face = M.blocks) {
    cbox(x0, x1, SLAB, y, z0, z1);
    if (y > 0.5) { vbox(M.base, x0, x1, SLAB, 0, z0, z1); vbox(face, x0, x1, 0, y - 0.4, z0, z1); vbox(M.carve, x0, x1, y - 0.4, y - 0.02, z0, z1); }
    else vbox(M.base, x0, x1, SLAB, y - 0.02, z0, z1);
    vplane(floorMat, x0, x1, z0, z1, y);
  }
  // a bronze fire bowl on a carved stand (fire spells passing through it are boosted, like the havan)
  function brazier(x, z, y0) {
    lathe(M.carve, [[0.001, 0], [0.3, 0], [0.28, 0.08], [0.13, 0.17], [0.1, 0.74], [0.17, 0.82], [0.001, 0.84]], x, y0, z, 12);
    lathe(M.bronze, [[0.001, 0.8], [0.2, 0.8], [0.42, 0.94], [0.5, 1.1], [0.46, 1.13], [0.3, 1.02], [0.001, 1.0]], x, y0, z, 16);
    cbox(x - 0.32, x + 0.32, y0, y0 + 1.13, z - 0.32, z + 0.32);
    fires.push([x, y0 + 1.04, z, 0.8, 'brazier']); braziers.push({ x, y: y0 + 1.6, z, r: 0.9 });
  }
  // a small domed pavilion: platform, four pillars, slab with an eave, dome, kalasha and a flag
  function chhatri(cx, cz, y0, design = 4) {
    sbox(M.pale, cx - 1.2, cx + 1.2, y0, y0 + 0.3, cz - 1.2, cz + 1.2, 0.05);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const px = cx + sx * 0.92, pz = cz + sz * 0.92;
      vbox(M.carve, px - 0.13, px + 0.13, y0 + 0.3, y0 + 2.2, pz - 0.13, pz + 0.13, 0.03); cbox(px - 0.13, px + 0.13, y0 + 0.3, y0 + 2.25, pz - 0.13, pz + 0.13);      // the shaft ends inside its capital
      vbox(M.pale, px - 0.18, px + 0.18, y0 + 2.05, y0 + 2.25, pz - 0.18, pz + 0.18, 0.02);
      diya(cx + sx * 1.12, y0 + 0.3, cz + sz * 1.12);
    }
    sbox(M.carve, cx - 1.15, cx + 1.15, y0 + 2.25, y0 + 2.5, cz - 1.15, cz + 1.15, 0.04);
    frustum(M.pale, y0 + 2.14, y0 + 2.26, sq(cx, cz, 1.3), sq(cx, cz, 1.15));
    lathe(M.pale, [[0.95, 0], [0.93, 0.2], [0.85, 0.42], [0.7, 0.62], [0.48, 0.8], [0.22, 0.92], [0.001, 0.95]], cx, y0 + 2.5, cz, 18);
    cbox(cx - 0.85, cx + 0.85, y0 + 2.5, y0 + 3.35, cz - 0.85, cz + 0.85);
    const yk = kalasha(cx, y0 + 3.42, cz, 0.42);
    flagpole(cx, yk, cz, 1.4, design);
  }
  // the realm's trees, all one destructible shape recoloured: ashoka (dark glossy leaves, orange-red blossom),
  // champa (light leaves, golden flowers) and the young banyan (broad, deep green, pale bark)
  const TREE = {
    ashoka: (t, i) => t.mat === 2 ? (i === 6 || i === 9 ? '#d65a28' : i & 1 ? '#284a26' : '#33582c') : t.mat === 1 ? '#4a362a' : null,
    champa: (t, i) => t.mat === 2 ? (i === 6 || i === 8 ? '#efc046' : i & 1 ? '#4f7a34' : '#5d8a3c') : t.mat === 1 ? '#6a5040' : null,
    banyan: (t, i) => t.mat === 2 ? (i & 1 ? '#2c5230' : '#3a6436') : t.mat === 1 ? '#8c7c6c' : null,
  };
  const tree = (kind, x, y, z, s = 1) => tint(prop('tree', x, y, z, R() * TAU, s, { variant: 'broad' }), TREE[kind]);

  // ---------- east: the ghat quarter, over the chasm by two bridges ----------
  // a great stepped tank (three steps of 0.4 m down to the bed, lamps along every step edge), a pillared edge on its
  // far side, lamp towers at its corners, shrines, statues and walls on the decks north and south
  const TX = 37.5, THX = 6.5, THZ = 9, EX0 = 27, EX1 = 47, EZ = 28;
  for (const [x0, x1, z0, z1] of [[EX0, EX1, -EZ, -THZ], [EX0, EX1, THZ, EZ], [EX0, TX - THX, -THZ, THZ], [TX + THX, EX1, -THZ, THZ]]) slab(x0, x1, z0, z1, 0, M.floor);
  add(M.rock, spire(37, 0, 9.5, 24, -7.5, -95, 11, true, 3));
  for (let k = 1; k <= 3; k++) {
    const o = THX - k + 1, i = THX - k, p = THZ - k + 1, q = THZ - k, y = -0.4 * k;
    for (const s of [-1, 1]) {
      sbox(M.pale, TX - o, TX + o, y - 0.6, y, s > 0 ? q : -p, s > 0 ? p : -q, 0.03);                 // north and south runs
      sbox(M.pale, s > 0 ? TX + i : TX - o, s > 0 ? TX + o : TX - i, y - 0.6, y, -q, q, 0.03);          // east and west, between them
    }
    const hx = THX - k + 0.22, hz = THZ - k + 0.22;           // a lamp on every step's edge, all the way round
    diyaRow(TX - hx, -hz, TX + hx, -hz, y, 0.72); diyaRow(TX - hx, hz, TX + hx, hz, y, 0.72);
    diyaRow(TX - hx, -hz + 0.7, TX - hx, hz - 0.7, y, 0.72); diyaRow(TX + hx, -hz + 0.7, TX + hx, hz - 0.7, y, 0.72);
  }
  cbox(TX - THX + 3, TX + THX - 3, -2.4, -1.6, -THZ + 3, THZ - 3); vplane(M.kund, TX - THX + 3, TX + THX - 3, -THZ + 3, THZ - 3, -1.6);
  tanks.push([TX - THX + 3, TX + THX - 3, -THZ + 3, THZ - 3, -1.35]);
  // an island pavilion in the middle of the water (it also breaks the long lines across the tank)
  sbox(M.carve, TX - 1.6, TX + 1.6, -2.4, 0.3, -1.6, 1.6, 0.06); vbox(M.pale, TX - 1.7, TX + 1.7, 0.12, 0.27, -1.7, 1.7, 0.03);
  chhatri(TX, 0, 0.3, 3);
  diyaRow(TX - THX - 0.25, -THZ - 0.25, TX + THX + 0.25, -THZ - 0.25, 0, 0.9); diyaRow(TX - THX - 0.25, THZ + 0.25, TX + THX + 0.25, THZ + 0.25, 0, 0.9);
  // the bridges over the chasm (the gaps in the court's east parapet); the middle gap stays a fall
  for (const s of [-1, 1]) {
    const z0 = s > 0 ? 11.5 : -15.5, z1 = z0 + 4;
    cbox(23, 27, -1.4, 0, z0, z1); vbox(M.base, 23, 27, -1.4, -0.02, z0, z1); vplane(M.floor, 23, 27, z0, z1, 0);
    vbox(M.carve, 23.05, 26.95, -2.0, -1.4, z0 + 0.3, z1 - 0.3, 0.06);
    balustrade(23, 27, z0, z0 + 0.28, 0); balustrade(23, 27, z1 - 0.28, z1, 0);
  }
  // edges: vedika rails with gaps to fall through, coping all round
  balustrade(46.72, 47, -28, -16, 0); balustrade(46.72, 47, -5.5, 5.5, 0); balustrade(46.72, 47, 16, 28, 0);
  balustrade(27, 33, -28, -27.72, 0); balustrade(41, 46.72, -28, -27.72, 0); balustrade(27, 33, 27.72, 28, 0); balustrade(41, 46.72, 27.72, 28, 0);
  balustrade(27, 27.28, -27.72, -15.5, 0); balustrade(27, 27.28, -11.5, 11.5, 0); balustrade(27, 27.28, 15.5, 27.72, 0);      // railed up to the bridges
  copingY(46.6, 47.1, -28.1, 28.1, 0); copingY(26.9, 47, -28.1, -27.6, 0); copingY(26.9, 47, 27.6, 28.1, 0);
  copingY(26.9, 27.4, -28.1, -15.5, 0); copingY(26.9, 27.4, -11.5, 11.5, 0); copingY(26.9, 27.4, 15.5, 28.1, 0);
  chhatri(45.2, -23.6, 0, 2); chhatri(45.2, 23.6, 0, 0);
  brazier(30, -3.4, 0); brazier(30, 3.4, 0);
  // props: the pillared edge (free-standing carved columns along the far deck), lamp towers on the tank's corners
  for (let i = 0; i < 6; i++) prop('pillar', 45.6, 0, -8.75 + i * 3.5, PI / 2, 1.1);
  for (const [x, z] of [[29.4, -10.6], [29.4, 10.6], [45.6, -11.4], [45.6, 11.4]]) deepastambha(x, z, 0, 1.1);
  prop('shrine', TX, 0, -20.2, 0, 1); prop('shrine', TX, 0, 20.2, PI, 1);
  prop('statue', 28.6, 0, -19.5, PI / 2, 1.1); prop('statue', 28.6, 0, 19.5, PI / 2, 1.1);
  prop('wall', 40.6, 0, -15.6, 0, 1); prop('wall', 40.6, 0, 15.6, 0, 1);
  tree('ashoka', 44.6, 0, -18.4, 1.0); tree('ashoka', 44.4, 0, 18.8, 1.08); tree('ashoka', 32.6, 0, -23.4, 0.95); tree('champa', 32.4, 0, 23.2, 1.0);
  for (const [k, x, z] of [['urn', 30.2, -5.6], ['urn', 30.2, 5.6], ['urn', 44.9, -13.7], ['urn', 44.9, 13.7], ['jar', 35.0, -21.8], ['jar', 35.6, -22.6], ['jar', 39.9, 22.0], ['crate', 30.6, -24.4], ['crate', 31.6, -24.6]]) prop(k, x, 0, z, R() * TAU, 1);
  for (const z of [-4.4, 4.4]) prop('idol', 31.5, -0.4, z, PI / 2, 1.0);            // bronze murtis on the first step, facing the water
  for (const [x, z, s] of [[46.0, -2.0, 0.8], [46.0, 2.2, 0.9], [27.9, -22.8, 0.8], [27.9, 22.8, 0.9], [41.2, -24.9, 0.8], [36.0, 24.9, 0.9]]) treeSpots.push([x, 0, z, 2, s]);

  // ---------- west: the garden of trees and small shrines, over two causeways ----------
  const WX0 = -47, WX1 = -31.5, WZ = 32, PX0 = -40.25, PX1 = -37.75, CZ0 = 12.25, CZ1 = 15.25;
  cbox(WX0, WX1, SLAB, 0, -WZ, WZ); vbox(M.base, WX0, WX1, SLAB, -0.02, -WZ, WZ);
  add(M.rock, spire(-39, 0, 7, 28, -7.5, -95, 13, true, 3));
  vplane(M.floorWarm, PX0, PX1, -WZ, WZ, 0);                                     // a flagged walk down the garden, two cross walks
  for (const s of [-1, 1]) { const z0 = s > 0 ? CZ0 : -CZ1; vplane(M.floorWarm, WX0, PX0, z0, z0 + 3, 0); vplane(M.floorWarm, PX1, WX1, z0, z0 + 3, 0); }
  for (const [x0, x1] of [[WX0, PX0], [PX1, WX1]]) for (const [z0, z1] of [[-WZ, -CZ1], [-CZ0, CZ0], [CZ1, WZ]]) vplane(M.slate, x0, x1, z0, z1, 0);
  for (const s of [-1, 1]) {
    const z0 = s > 0 ? CZ0 : -CZ1, z1 = z0 + 3;
    cbox(WX1, -23, -1.4, 0, z0, z1); vbox(M.base, WX1, -23, -1.4, -0.02, z0, z1); vplane(M.floorWarm, WX1, -23, z0, z1, 0);
    vbox(M.carve, WX1 + 0.05, -23.05, -2.0, -1.4, z0 + 0.3, z1 - 0.3, 0.06);
    balustrade(WX1, -23, z0, z0 + 0.28, 0); balustrade(WX1, -23, z1 - 0.28, z1, 0);
  }
  // the banyan's platform (a chabutra) and its tree
  sbox(M.pale, -45.6, -41.4, 0, 0.36, 1.0, 5.2, 0.04);
  diyaRow(-45.4, 5.08, -41.6, 5.08, 0.36, 0.55); diyaRow(-41.52, 1.2, -41.52, 5.0, 0.36, 0.55);
  balustrade(-47, -46.72, -32, -20, 0); balustrade(-47, -46.72, -7.5, 7.5, 0); balustrade(-47, -46.72, 20, 32, 0);
  balustrade(-46.72, -41, -32, -31.72, 0); balustrade(-36.6, WX1, -32, -31.72, 0); balustrade(-46.72, -41, 31.72, 32, 0); balustrade(-36.6, WX1, 31.72, 32, 0);
  balustrade(WX1 - 0.28, WX1, -31.72, -CZ1, 0); balustrade(WX1 - 0.28, WX1, -CZ0, CZ0, 0); balustrade(WX1 - 0.28, WX1, CZ1, 31.72, 0);      // railed up to the causeways
  copingY(-47.1, -46.6, -32.1, 32.1, 0); copingY(WX0, WX1 + 0.1, -32.1, -31.6, 0); copingY(WX0, WX1 + 0.1, 31.6, 32.1, 0);
  // lamps along the walk's edges (none on the cross walks)
  for (const x of [PX0 - 0.15, PX1 + 0.15]) diyaRow(x, -WZ + 0.6, x, WZ - 0.6, 0, 1.5, (x, z) => Math.abs(Math.abs(z) - 13.75) < 1.9 || Math.abs(z) < 0.6);
  chhatri(-44.4, -26.6, 0, 1); chhatri(-34.6, 26.6, 0, 3);
  brazier(-36.0, -10.4, 0); brazier(-36.0, 10.4, 0);
  deepastambha(-41.6, -1.6, 0, 1.05); deepastambha(-35.6, 1.8, 0, 1.05);           // lamp towers at the heart of the walk
  tree('banyan', -43.5, 0.36, 3.1, 1.65);
  tree('champa', -34.2, 0, -24.4, 1.0); tree('champa', -44.2, 0, -22.4, 1.1); tree('champa', -44.0, 0, 23.4, 1.0); tree('champa', -34.0, 0, 24.0, 0.95);
  tree('ashoka', -34.4, 0, -6.4, 1.0); tree('ashoka', -44.6, 0, -9.4, 1.05); tree('ashoka', -34.4, 0, 6.8, 0.95);
  prop('shrine', -43.8, 0, -18.5, PI / 2, 1); prop('shrine', -43.8, 0, 18.5, PI / 2, 0.95);
  prop('shrine', -34.4, 0, -19.6, -PI / 2, 0.9); prop('shrine', -34.4, 0, 19.6, -PI / 2, 0.9);
  prop('idol', -44.6, 0, -3.2, PI / 2, 1.15); prop('idol', -33.0, 0, 0.0, -PI / 2, 1.15);
  prop('rock', -35.2, 0, -9.4, 0.6, 1.1); prop('rock', -44.6, 0, 9.6, 2.1, 1.0);
  prop('urn', -41.6, 0, -20.6, 0, 1); prop('urn', -41.6, 0, 20.6, 0, 1); prop('jar', -42.4, 0, -21.2, 0, 1);
  for (const [x, z, s] of [[-46.0, -14.0, 0.9], [-46.2, 11.0, 1.0], [-32.4, -27.0, 0.8], [-46.0, 27.8, 0.9], [-41.2, -28.8, 0.9], [-36.6, 28.6, 0.8],
    [-32.6, -3.4, 0.8], [-32.6, 3.6, 0.9], [-42.6, 9.4, 0.8], [-36.8, -16.8, 0.8], [-36.8, 16.8, 0.9], [-46.0, -4.4, 0.8]]) treeSpots.push([x, 0, z, 2, s]);

  // ---------- south: the bazaar street beyond the torana (y 2.5) ----------
  // havelis with shopfronts, jharokha windows and roof lamps line it; stalls, carts, crates and pots fill it
  const BY = 2.5;
  slab(-23, 23, 30, 48, BY, M.floorWarm);
  cbox(-7, 7, SLAB, BY, 28, 30); vbox(M.base, -7, 7, SLAB, 0, 28, 30); vbox(M.blocks, -7, 7, 0, BY - 0.02, 28, 30); vplane(M.floorWarm, -7, 7, 28, 30, BY);
  add(M.rock, spire(0, 39, 22, 8.5, -7.5, -95, 17, true, 3));
  function haveli(x0, x1, z0, z1, d, H, nj, design) {      // d = -1: the street face is x0 (looks west); 1: x1 (looks east)
    const y0 = BY, X = (t) => d < 0 ? x0 - t : x1 + t, bx = (a, b) => [Math.min(X(a), X(b)), Math.max(X(a), X(b))];
    vbox(M.base, x0, x1, y0, y0 + 0.6, z0, z1, 0.04);
    vbox(M.blocks, x0 + 0.04, x1 - 0.04, y0 + 0.6, y0 + H - 0.5, z0 + 0.04, z1 - 0.04);
    vbox(M.carve, x0 - 0.08, x1 + 0.08, y0 + 2.95, y0 + 3.3, z0 - 0.08, z1 + 0.08, 0.03);           // the floor band
    vbox(M.pale, x0 - 0.22, x1 + 0.22, y0 + H - 0.5, y0 + H - 0.22, z0 - 0.22, z1 + 0.22, 0.04);    // cornice
    vbox(M.carve, x0, x1, y0 + H - 0.22, y0 + H + 0.18, z0, z1);                                   // roof parapet
    cbox(x0, x1, y0, y0 + H + 0.18, z0, z1);
    const L = z1 - z0, nb = Math.max(1, Math.round(L / 2.6));
    for (let b = 0; b < nb; b++) {                       // shop bays: a dark opening in a pale frame, a wooden lintel, a cloth awning
      const zc = z0 + (b + 0.5) * L / nb, hw = Math.min(0.9, L / nb * 0.34);
      vbox(M.shadow, ...bx(-0.06, -0.01), y0 + 0.6, y0 + 2.4, zc - hw, zc + hw);
      vbox(M.pale, ...bx(-0.05, 0.06), y0 + 0.6, y0 + 2.4, zc - hw - 0.16, zc - hw, 0.02); vbox(M.pale, ...bx(-0.05, 0.06), y0 + 0.6, y0 + 2.4, zc + hw, zc + hw + 0.16, 0.02);
      vbox(M.wood, ...bx(-0.05, 0.08), y0 + 2.4, y0 + 2.62, zc - hw - 0.2, zc + hw + 0.2);
      const g = new THREE.BoxGeometry(1.15, 0.035, hw * 2 + 0.7); g.rotateZ(-d * 0.38); g.translate(X(0.55), y0 + 2.62, zc); add(M.carpet, g);
    }
    for (let j = 0; j < nj; j++) {                       // jharokha: a projecting balcony window with a curved hood and a little dome
      const zc = z0 + (j + 0.5) * L / nj;
      vbox(M.carve, ...bx(-0.04, 0.72), y0 + 3.4, y0 + 3.62, zc - 1.05, zc + 1.05, 0.03);
      vbox(M.shadow, ...bx(-0.04, 0.5), y0 + 3.62, y0 + 4.9, zc - 0.82, zc + 0.82);
      for (const s of [-1, 1]) vbox(M.pale, ...bx(0.48, 0.62), y0 + 3.62, y0 + 4.9, zc + s * 0.88 - 0.07, zc + s * 0.88 + 0.07);
      vbox(M.pale, ...bx(0.48, 0.62), y0 + 3.62, y0 + 3.9, zc - 0.81, zc + 0.81);
      const [a, b] = bx(-0.04, 0.82), [c, e] = bx(-0.04, 0.5);
      frustum(M.pale, y0 + 4.9, y0 + 5.28, [a, b, zc - 1.15, zc + 1.15], [c, e, zc - 0.7, zc + 0.7]);
      lathe(M.carve, [[0.45, 0], [0.42, 0.16], [0.32, 0.32], [0.16, 0.42], [0.001, 0.45]], X(0.3), y0 + 5.28, zc, 12);
      cbox(...bx(0, 0.82), y0 + 3.4, y0 + 5.28, zc - 1.15, zc + 1.15);
      diya(X(0.6), y0 + 3.62, zc - 0.95, 0.9); diya(X(0.6), y0 + 3.62, zc + 0.95, 0.9);
    }
    const n = Math.floor(L / 0.6);                       // merlons along the street side of the roof, a lamp on every other
    for (let i = 0; i < n; i++) { const zc = z0 + (i + 0.5) * L / n; vbox(M.pale, ...bx(-0.34, -0.06), y0 + H + 0.18, y0 + H + 0.5, zc - 0.16, zc + 0.16); if (i % 2 === 0) diya(X(-0.2), y0 + H + 0.5, zc, 0.9); }
    flagpole(X(-0.5), y0 + H + 0.18, z0 + 0.5, 2.2, design);
  }
  haveli(17, 22, 30.4, 36.4, -1, 6.0, 1, 0); haveli(17, 22, 38.6, 45.4, -1, 7.0, 2, 3);
  haveli(-22, -17, 30.4, 36.4, 1, 6.6, 1, 2); haveli(-22, -17, 38.6, 45.4, 1, 6.2, 2, 1);
  for (const sx of [-1, 1]) chhatri(sx * 19.5, 42.0, BY + 7.18 - (sx < 0 ? 0.8 : 0), sx < 0 ? 4 : 2);       // a roof pavilion on each far haveli
  bunting(-17, BY + 5.7, 33.4, 17, BY + 5.7, 33.4, 22); bunting(-17, BY + 6.0, 42.0, 17, BY + 6.0, 42.0, 22);
  bunting(-17, BY + 5.4, 36.4, 17, BY + 5.4, 38.6, 22);
  balustrade(-23, -14, 47.72, 48, BY); balustrade(14, 23, 47.72, 48, BY); copingY(-23.1, 23.1, 47.6, 48.1, BY);
  for (const s of [-1, 1]) { balustrade(s > 0 ? 7 : -11, s > 0 ? 11 : -7, 30, 30.28, BY); balustrade(s > 0 ? 14.5 : -17, s > 0 ? 17 : -14.5, 30, 30.28, BY); }
  stair(11, 14.5, 25, 1); stair(-14.5, -11, 25, 1);              // up from the south gardens
  brazier(9.6, 30.9, BY); brazier(-9.6, 30.9, BY);
  for (const sx of [-1, 1]) deepastambha(sx * 5.6, 31.0, BY, 1.0);
  for (const sx of [-1, 1]) for (const z of [32.1, 35.0, 40.0, 43.3]) prop('stall', sx * 15.5, BY, z, sx > 0 ? -PI / 2 : PI / 2, 1);
  prop('cart', 5.0, BY, 33.6, 0.3, 1); prop('cart', -6.0, BY, 42.6, PI + 0.4, 1); prop('cart', 7.6, BY, 44.6, -0.2, 0.95);
  for (const [k, x, z] of [['crate', 13.4, 31.0], ['crate', 13.6, 37.6], ['crate', -13.4, 31.3], ['crate', -13.7, 37.5], ['crate', -13.2, 45.2], ['crate', 11.6, 45.8], ['crate', 12.6, 45.6], ['crate', -10.8, 45.6],
    ['jar', 14.1, 36.7], ['jar', 14.2, 41.7], ['jar', -14.1, 33.6], ['jar', -14.2, 36.8], ['jar', -14.0, 41.7], ['jar', 9.0, 46.1], ['jar', -8.6, 46.2], ['jar', 4.2, 30.6],
    ['urn', 2.6, 45.0], ['urn', -2.6, 45.0]]) prop(k, x, BY, z, R() * TAU, k === 'crate' ? 0.9 + R() * 0.3 : 1);
  prop('shrine', 0, BY, 44.8, PI, 0.95);

  // ---------- north: the upper terrace behind the temple (y 5), broad stairs up from the walled gardens ----------
  const NY = 5;
  slab(-31, 31, -48, -38, NY, M.floorWarm);
  add(M.rock, spire(0, -43, 29, 5.5, -7.5, -95, 19, true, 3));
  stair(17, 21, -28, -1, 20); stair(-23.2, -19.2, -28, -1, 20);
  balustrade(12.2, 17, -38.28, -38, NY); balustrade(21, 31, -38.28, -38, NY); balustrade(-31, -23.2, -38.28, -38, NY); balustrade(-19.2, -12.2, -38.28, -38, NY);
  balustrade(-31, -21, -48, -47.72, NY); balustrade(-8, 8, -48, -47.72, NY); balustrade(21, 31, -48, -47.72, NY);
  copingY(-31.1, 31.1, -48.1, -47.6, NY); copingY(-31.1, -30.6, -48, -38, NY); copingY(30.6, 31.1, -48, -38, NY);
  chhatri(-28.4, -44.4, NY, 0); chhatri(28.4, -44.4, NY, 2);
  brazier(-13.2, -40.6, NY); brazier(13.2, -40.6, NY);
  for (const [x, z] of [[-10.5, -44.2], [10.5, -44.2], [-27.5, -40.4], [27.5, -40.4]]) deepastambha(x, z, NY, 1.1);
  prop('statue', -5.2, NY, -44.6, 0, 1.05); prop('statue', 5.2, NY, -44.6, 0, 1.05); prop('shrine', 0, NY, -44.8, 0, 1);
  tree('champa', -15.6, NY, -44.6, 1.0); tree('champa', 15.6, NY, -44.6, 1.05);
  prop('urn', -2.9, NY, -39.3, 0, 1); prop('urn', 2.9, NY, -39.3, 0, 1);

  // ---------- trees: instanced trunks, canopies, deodars, flowering bushes; the banyan ----------
  {
    const canopy = (() => { const ico = new THREE.IcosahedronGeometry(1, 2); ico.deleteAttribute('normal'); ico.deleteAttribute('uv'); const g = mergeVertices(ico); const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.82 + vnoise3(x * 2.2, y * 2.2, z * 2.2) * 0.4; p.setXYZ(i, x * k, y * k * 0.78, z * k); }
      g.computeVertexNormals(); shade(g, -0.8, 0.8, 0.5); return g; })();
    const deodar = (() => { const parts = []; for (let i = 0; i < 6; i++) { const c = new THREE.ConeGeometry(1.4 - i * 0.21, 0.75 - i * 0.04, 10, 1); c.translate(0, 0.45 + i * 0.55, 0); parts.push(c); }
      const tip = new THREE.ConeGeometry(0.2, 0.9, 6); tip.translate(0.05, 3.85, 0); parts.push(tip);
      const g = mergeVertices(mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); p.deleteAttribute('normal'); return p; }))); g.computeVertexNormals(); shade(g, 0, 4.3, 0.55); return g; })();
    const trunk = new THREE.CylinderGeometry(0.12, 0.26, 1, 7, 1); trunk.translate(0, 0.5, 0);
    function shade(g, y0, y1, dark) {        // painterly vertex gradient: shadowed underside, sunlit top
      const p = g.attributes.position, c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const t = clamp01((p.getY(i) - y0) / (y1 - y0)), v = dark + (1 - dark) * t; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    const T1 = [], T2 = [], P = [];       // trunks, canopy blobs [x, y, z, sx, sy, sz, colour], deodars
    const greens = [C('#3c6638'), C('#4f7838'), C('#2f5636'), C('#5a7a3a')], blooms = [C('#c8385a'), C('#d85078'), C('#b02c48'), C('#e07090')];
    const leafCol = () => greens[Math.floor(R() * 4)].clone();
    for (const [x, y, z, kind, s, solid] of treeSpots) {
      if (kind === 0) {
        const h = 2.4 * s; T1.push([x, y, z, 1.2 * s, h, 1.2 * s]);
        if (solid) for (const [a, c] of discRects(0.24 * s, 0.1)) cbox(x - a, x + a, y, y + h, z - c, z + c);       // tapering trunk: one column within 0.1
        const flower = R() < 0.5;
        for (let k = 0; k < 4; k++) { const a = k * 1.7 + R(), rr = k ? 1.1 * s : 0, cs = (1.5 + R() * 0.5) * s; T2.push([x + Math.cos(a) * rr, y + h + (k ? -0.1 : 0.7) * s, z + Math.sin(a) * rr, cs, cs, cs, flower && R() < 0.5 ? blooms[Math.floor(R() * 4)].clone() : leafCol()]); }
      } else if (kind === 1) {
        T1.push([x, y, z, 0.8 * s, 1.6 * s, 0.8 * s]);
        if (solid) for (const [a, c] of discRects(0.21 * s, 0.1)) cbox(x - a, x + a, y, y + 1.2 * s, z - c, z + c);
        P.push([x, y + 1.0 * s, z, 1.5 * s, 1.7 * s]);
      } else {                                         // a rhododendron bush: dark leaves, a mass of pink-red flowers
        for (let k = 0; k < 3; k++) { const a = R() * TAU, rr = k ? 0.5 * s : 0, cs = (0.55 + R() * 0.3) * s; T2.push([x + Math.cos(a) * rr, y + 0.35 * s, z + Math.sin(a) * rr, cs * 1.2, cs * 0.9, cs * 1.2, k === 1 ? leafCol().multiplyScalar(0.8) : blooms[Math.floor(R() * 4)].clone()]); }
      }
    }
    for (const [x, y, z, s] of tulsi) T2.push([x, y, z, s, s * 1.2, s, C('#4a7a3a')]);
    // the banyan: a lobed, flaring multi-trunk, limbs spreading over the wall, aerial roots, a broad canopy
    {
      const bx = -17.6, bz = -27.1, H = 6.4, N = 28, L = 10, pos = [], idx = [];
      for (let j = 0; j <= L; j++) {
        const t = j / L, y = H * t, Rb = 1.0 + 0.5 * Math.pow(1 - t, 4);
        for (let i = 0; i < N; i++) {
          const a = i / N * TAU, k = (1 + 0.3 * Math.pow(Math.max(0, Math.cos(a * 5 + t * 1.5)), 2) * (1 - t * 0.6)) * (0.92 + vnoise3(Math.cos(a) * 2, y * 0.5, Math.sin(a) * 2) * 0.12);
          pos.push(bx + Math.cos(a) * Rb * k, y, bz + Math.sin(a) * Rb * k);
        }
      }
      for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); add(M.bark, g);
      cdisc(bx, bz, 0, 1.5, 1.4, 0.2); cdisc(bx, bz, 1.5, H, 1.05, 0.2);
      const limbs = 7;
      for (let i = 0; i < limbs; i++) {
        const a = i / limbs * TAU + 0.35, len = 4.6 + R() * 1.8, ex = bx + Math.cos(a) * len, ez = bz + Math.sin(a) * len, ey = 8.3 + R() * 1.2;
        const sx = bx + Math.cos(a) * 0.6, sz = bz + Math.sin(a) * 0.6;
        rod(M.bark, sx, H - 0.6, sz, ex, ey, ez, 0.42, 7, 0.14);
        for (let k = 0; k < 2; k++) { const b = a + (k ? 0.5 : -0.5), l2 = 1.6 + R() * 1.2; rod(M.bark, ex, ey, ez, ex + Math.cos(b) * l2, ey + 0.6 + R() * 0.6, ez + Math.sin(b) * l2, 0.13, 5, 0.05); }
        // aerial roots hanging from the limb: inside the court they stop well above head height
        for (let k = 0; k < 6; k++) {
          const t = 0.3 + k * 0.12, rx = sx + (ex - sx) * t + (R() - 0.5) * 0.3, rz = sz + (ez - sz) * t + (R() - 0.5) * 0.3, ry = H - 0.6 + (ey - H + 0.6) * t - 0.2;
          const low = rz > -23.4 ? 4.2 + R() * 1.5 : 0.6 + R() * 2.6;
          rod(M.bark, rx, ry, rz, rx + (R() - 0.5) * 0.15, low, rz + (R() - 0.5) * 0.15, 0.03 + R() * 0.02, 4, 0.012);
        }
        for (let k = 0; k < 3; k++) { const t = R(); T2.push([sx + (ex - sx) * (0.6 + t * 0.4) + (R() - 0.5) * 2, ey + 0.9 + R() * 0.9, sz + (ez - sz) * (0.6 + t * 0.4) + (R() - 0.5) * 2, 2.4 + R() * 0.9, 1.8 + R() * 0.6, 2.4 + R() * 0.9, greens[Math.floor(R() * 3)].clone().multiplyScalar(0.85)]); }
      }
      for (let k = 0; k < 4; k++) T2.push([bx + (R() - 0.5) * 2.5, 9.6 + R(), bz + (R() - 0.5) * 2.5, 2.8, 2.0, 2.8, greens[2].clone()]);
      // prop roots grown into columns (solid)
      for (const [px, pz] of [[-22.6, -26.9], [-14.0, -28.8], [-21.6, -25.4]]) {
        rod(M.bark, px, 0, pz, px + (bx - px) * 0.1, 7.6, pz + (bz - pz) * 0.1, 0.22, 7, 0.12);
        cbox(px - 0.2, px + 0.2, 0, 7.6, pz - 0.2, pz + 0.2);
      }
      ring(bx, 2.2, bz, 1.32);        // a sacred thread-garland round the trunk
    }
    const inst = (geo, mat, list, set) => {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((d, i) => { set(d); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); });
      im.castShadow = true; im.receiveShadow = true; root.add(im); return im;
    };
    const barkMat = new THREE.MeshStandardMaterial({ map: T.bark.map, roughness: 1 });
    inst(trunk, barkMat, T1, ([x, y, z, sx, h, sz]) => { _o.position.set(x, y, z); _o.rotation.set((R() - 0.5) * 0.1, R() * TAU, (R() - 0.5) * 0.1); _o.scale.set(sx, h, sz); });
    const cim = inst(canopy, foliageMat, T2, ([x, y, z, sx, sy, sz]) => { _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(sx, sy, sz); });
    T2.forEach((d, i) => cim.setColorAt(i, d[6]));
    const pim = inst(deodar, pineMat, P, ([x, y, z, w, h]) => { _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(w, h, w); });
    P.forEach((d, i) => pim.setColorAt(i, C('#3c6452').lerp(C('#56784e'), R() * 0.7)));     // light enough not to go black against the dusk sky
    // pine pads on the outlying rock (above head height)
    for (const [x, y, z, s] of [[-26.0, 3.4, -0.5, 1.2], [-28.5, 3.1, -2.3, 1.0], [-27.3, 3.9, -1.4, 0.9]]) { const g = canopy.clone(); g.deleteAttribute('color'); xf(g, x, y, z, R() * 3, 0, 0, s * 1.5, s * 0.55, s * 1.5); add(M.needles, g, true); }
  }

  // ---------- water: kund, basin, runnel ----------
  const waterU = (alpha, flow) => ({ ...SKY, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: U.uTime, uAlpha: { value: alpha }, uFlow: { value: new THREE.Vector2(flow, 0) },
    uDeep: { value: C('#123c3c') }, uShallow: { value: C('#2c7a6c') }, uSunCol: { value: C('#ffd9a0') },
    tRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uRefl: { value: 0 } });
  const waterV = `varying vec3 vW;
varying vec2 vUv;
${FOG_V}
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
  const waterF = `uniform float uTime, uAlpha, uRefl;
uniform vec2 uFlow;
uniform sampler2D tRefl;
uniform mat4 uReflMat;
uniform vec3 uDeep, uShallow, uSunCol;
varying vec3 vW;
varying vec2 vUv;
${NOISE_GLSL}${SKY_GLSL}${FOG_F}
float hgt(vec2 p){ return vnoise(p * 1.7 + uTime * vec2(.31, .22)) + .55 * vnoise(p * 3.3 - uTime * vec2(.27, .41)) + .3 * vnoise(p * 7.1 + uTime * vec2(.6, -.35)); }
void main(){
  vec2 p = vUv - uFlow * uTime;
  float e = .05, h0 = hgt(p), hx = hgt(p + vec2(e, 0.)), hz = hgt(p + vec2(0., e));
  float far = 1. - .7 * smoothstep(12., 45., length(cameraPosition - vW));      // ripples under a pixel would sparkle: flatten them far off
  vec3 n = normalize(vec3((h0 - hx) / e * .07 * far, 1., (h0 - hz) / e * .07 * far));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .04 + .96 * pow(1. - max(dot(n, V), 0.), 5.);
  vec3 base = mix(uDeep, uShallow, .35 + .25 * h0);
  vec3 rc = skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z)));
  if (uRefl > .001) { vec4 q = uReflMat * vec4(vW, 1.); rc = mix(rc, texture2D(tRefl, q.xy / q.w + n.xz * .2).rgb, uRefl); }      // planar mirror, rippled; blends in and out
  vec3 c = mix(base, rc, clamp(fr * 1.1 + .12 + uRefl * .4, 0., 1.));
  c += uSunCol * pow(max(dot(Rf, uSunDir), 0.), 160.) * 4.;
  c += vec3(.9, .95, 1.) * smoothstep(.72, .95, h0 / 1.85) * .12;
  gl_FragColor = vec4(c, mix(uAlpha, 1., fr));
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`;
  const waterMat = (alpha, flow) => new THREE.ShaderMaterial({ uniforms: waterU(alpha, flow), vertexShader: waterV, fragmentShader: waterF, transparent: true, depthWrite: false, fog: true });
  const poolMat = waterMat(0.62, 0), basinMat = waterMat(0.62, 0), runMat = waterMat(0.78, 0.55);
  let poolMesh = null;
  {
    const sh = new THREE.Shape(); [[-4, -6], [4, -6], [4, -4], [6, -4], [6, 4], [4, 4], [4, 6], [-4, 6], [-4, 4], [-6, 4], [-6, -4], [-4, -4]].forEach(([x, z], i) => i ? sh.lineTo(x, -z) : sh.moveTo(x, -z));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-PI / 2); g.translate(0, -0.05, 0);
    const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
    const m = new THREE.Mesh(g, poolMat); m.renderOrder = 1; root.add(m); poolMesh = m;
    const b = new THREE.CircleGeometry(1.36, 28); b.rotateX(-PI / 2); b.translate(-17.5, 0.85, -17.4);
    const bp = b.attributes.position, buv = b.attributes.uv; for (let i = 0; i < bp.count; i++) buv.setXY(i, bp.getX(i), bp.getZ(i));
    const bm = new THREE.Mesh(b, basinMat); bm.renderOrder = 1; root.add(bm);
    // runnel: on the plinth from the basin, then across the court to the kund's outer step (flush decal), a drain at its end
    const seg = (x0, z0, x1, z1, y) => { const len = Math.hypot(x1 - x0, z1 - z0), g2 = new THREE.PlaneGeometry(len, 0.42); g2.rotateX(-PI / 2);
      const uv2 = g2.attributes.uv; for (let i = 0; i < uv2.count; i++) uv2.setXY(i, uv2.getX(i) * len, uv2.getY(i) * 0.42);
      xf(g2, (x0 + x1) / 2, y, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0)); return g2; };
    const rg = mergeGeometries([seg(-16.3, -16.2, -15.1, -15.1, 0.312), seg(-14.95, -14.95, -7.15, -7.15, 0.024)]);
    const rm = new THREE.Mesh(rg, runMat); rm.renderOrder = 1; root.add(rm);
    for (const [x0, z0, x1, z1, y] of [[-16.3, -16.2, -15.1, -15.1, 0.305], [-14.95, -14.95, -7.15, -7.15, 0.023]]) {       // stone lips of the runnel
      for (const off of [-0.27, 0.27]) { const len = Math.hypot(x1 - x0, z1 - z0), g3 = new THREE.PlaneGeometry(len, 0.12); g3.rotateX(-PI / 2); xf(g3, (x0 + x1) / 2 + off * 0.7071, y + 0.003, (z0 + z1) / 2 - off * 0.7071, -Math.atan2(z1 - z0, x1 - x0)); add(M.pale, g3); }
    }
    { const g4 = new THREE.PlaneGeometry(0.5, 0.5); g4.rotateX(-PI / 2); xf(g4, -7.08, 0.032, -7.08, PI / 4); add(M.shadow, g4); }
    // the great tank of the ghat quarter (no mirror: the sky and the steps' lamps in its ripples)
    const tankMat = waterMat(0.7, 0), tg = [];
    for (const [x0, x1, z0, z1, y] of tanks) { const t = new THREE.PlaneGeometry(x1 - x0, z1 - z0); t.rotateX(-PI / 2); t.translate((x0 + x1) / 2, y, (z0 + z1) / 2); const tp = t.attributes.position, tu = t.attributes.uv; for (let i = 0; i < tp.count; i++) tu.setXY(i, tp.getX(i), tp.getZ(i)); tg.push(t); }
    if (tg.length) { const tm = new THREE.Mesh(mergeGeometries(tg), tankMat); tm.renderOrder = 1; root.add(tm); }
  }
  // ---------- lotus leaves and flowers, floating diyas on the kund ----------
  {
    const spots = [], blocked = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 1.5 || stones.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 0.62) || spots.some(([px, pz, s]) => Math.hypot(x - px, z - pz) < s + 0.32);
    for (let tries = 0; tries < 900 && spots.length < 46; tries++) {
      const x = (R() * 2 - 1) * 5.0, z = (R() * 2 - 1) * 5.0;
      if (Math.abs(x) > 3.8 && Math.abs(z) > 3.8) continue;
      if (blocked(x, z)) continue;
      spots.push([x, z, 0.24 + R() * 0.22]);
    }
    const padGeo = new THREE.CircleGeometry(1, 14, 0.25, TAU - 0.5); padGeo.rotateX(-PI / 2);
    const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide }), spots.length);
    spots.forEach(([x, z, s], i) => { _o.position.set(x, -0.04, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(s, 1, s); _o.updateMatrix(); pads.setMatrixAt(i, _o.matrix); pads.setColorAt(i, C('#3d7a3a').lerp(C('#6e9a40'), R() * 0.7)); });
    pads.receiveShadow = true; root.add(pads);
    const lotusGeo = (() => {
      const parts = [];
      const petal = (len, wid, tilt, ang, lift, c0, c1) => {
        const g = new THREE.SphereGeometry(1, 6, 4); g.deleteAttribute('uv');
        g.scale(len / 2, 0.022, wid / 2); g.translate(len / 2, 0, 0); g.rotateZ(tilt); g.rotateY(ang); g.translate(0, lift, 0);
        const p = g.attributes.position, col = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) { const t = clamp01(Math.hypot(p.getX(i), p.getZ(i), p.getY(i) - lift) / len); for (let k = 0; k < 3; k++) col[i * 3 + k] = c0[k] + (c1[k] - c0[k]) * t; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(g.toNonIndexed());
      };
      for (let i = 0; i < 8; i++) petal(0.17, 0.08, 0.35, i * TAU / 8, 0.0, [0.95, 0.78, 0.82], [0.9, 0.34, 0.56]);
      for (let i = 0; i < 6; i++) petal(0.12, 0.06, 0.95, i * TAU / 6 + 0.3, 0.01, [1, 0.88, 0.9], [0.95, 0.46, 0.66]);
      const c = new THREE.CylinderGeometry(0.03, 0.035, 0.04, 8); c.deleteAttribute('uv'); c.translate(0, 0.03, 0);
      const cc = new Float32Array(c.attributes.position.count * 3); for (let i = 0; i < cc.length; i += 3) { cc[i] = 0.98; cc[i + 1] = 0.78; cc[i + 2] = 0.2; }
      c.setAttribute('color', new THREE.BufferAttribute(cc, 3)); parts.push(c.toNonIndexed());
      return mergeGeometries(parts);
    })();
    const fl = spots.filter((_, i) => i % 3 === 0);
    const flowers = new THREE.InstancedMesh(lotusGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), fl.length);
    fl.forEach(([x, z, s], i) => { _o.position.set(x + s * 0.3, -0.035, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(1.3 + R() * 0.6); _o.updateMatrix(); flowers.setMatrixAt(i, _o.matrix); });
    flowers.castShadow = true; root.add(flowers);
    spots.filter((_, i) => i % 5 === 2).forEach(([x, z, s]) => diya(x - s * 0.35, -0.045, z + s * 0.2, 1.1));
  }

  // ---------- petals scattered on the court ----------
  {
    const N = 320, g = new THREE.CircleGeometry(1, 6); g.rotateX(-PI / 2);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), N);
    const cols = [C('#e86a8a'), C('#f08a2a'), C('#d83a3a'), C('#f2b83a'), C('#f4a0b4')];
    for (let i = 0; i < N; i++) {
      let x, z; do { x = (R() * 2 - 1) * 20.5; z = (R() * 2 - 1) * 20.5; } while ((Math.abs(x) < 7.2 && Math.abs(z) < 7.2) || Math.abs(x) + Math.abs(z) > 29 || (R() < 0.5 && Math.hypot(x, z) > 13));
      _o.position.set(x, 0.036, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(0.045, 1, 0.028); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); im.setColorAt(i, cols[Math.floor(R() * 5)]);
    }
    root.add(im);
  }

  // ---------- merge the static buckets ----------
  const staticMeshes = [];
  for (const [x0, x1, z0, z1, y] of SEALS.mandir) { vbox(M.pale, x0, x1, y - 0.3, y, z0, z1, 0.02); cbox(x0, x1, y - 6, y, z0, z1); }      // seams in the floor found by the crowd test: a visible tile with its collision (public/js/seals.js)
  for (const [mat, list] of buckets) {
    const g = mergeGeometries(list);
    if (!g) throw new Error('arena: merge failed for a material bucket');
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = !noShadow.has(mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    root.add(mesh); staticMeshes.push(mesh);
  }
  buckets.clear();
  { const g = mergeGeometries(flagGeos); const m = new THREE.Mesh(g, flagMat); m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; root.add(m); }

  // ---------- diyas: clay bowls (instanced) and every flame of the realm (flames.js) ----------
  // arena.flames: every real fire (the havan, braziers, the lamp towers' torches, each with its strength k that wrath
  // may change) and one entry per cluster of small diyas (6 m cells); the arena passes k and lean on to flames.js
  const flames = [];
  let bowls = null, bowlM = null;
  {
    const n = diyas.length / 5;
    const bowlGeo = new THREE.LatheGeometry([[0.001, 0], [0.05, 0], [0.078, 0.04], [0.05, 0.03], [0.001, 0.028]].map(([r, h]) => new THREE.Vector2(r, h)), 6);
    bowls = new THREE.InstancedMesh(bowlGeo, new THREE.MeshStandardMaterial({ map: T.clay.map, color: C('#d08a60'), roughness: 0.8, emissive: C('#5a2008'), emissiveIntensity: 0.6 }), n);
    const fireEntry = (x, y, z, size, kind, link = -1) => { const i = F.add({ x, y, z, size, kind }); const e = { x, y, z, r: F.sources[i] ? F.sources[i].r : 0.1, kind, k: 1, lx: 0, lz: 0, idx: [i], link }; flames.push(e); return e; };
    for (const [x, y, z, size, kind] of fires) fireEntry(x, y, z, size, kind);
    const lampE = lampFires.map(([x, y, z, size, L]) => fireEntry(x, y, z, size, 'torch', L));
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      const x = diyas[i * 5], y = diyas[i * 5 + 1], z = diyas[i * 5 + 2], s = diyas[i * 5 + 3], L = diyas[i * 5 + 4];
      _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); bowls.setMatrixAt(i, _o.matrix);
      const fi = F.add({ x, y: y + 0.03 * s, z, size: s, kind: 'diya' });
      if (L >= 0) { links[L].bw.push(i); const e = lampE.find((q) => q.link === L); if (e) e.idx.push(fi); continue; }
      const key = Math.floor(x / 6) + ',' + Math.floor(y / 3) + ',' + Math.floor(z / 6);
      let c = cells.get(key); if (!c) cells.set(key, c = { x: 0, y: 0, z: 0, r: 0, kind: 'diya', k: 1, lx: 0, lz: 0, idx: [], link: -1, pts: [] });
      c.idx.push(fi); c.pts.push(x, y, z);
    }
    for (const c of cells.values()) {
      const m = c.idx.length; for (let j = 0; j < m; j++) { c.x += c.pts[j * 3] / m; c.y += c.pts[j * 3 + 1] / m; c.z += c.pts[j * 3 + 2] / m; }
      for (let j = 0; j < m; j++) c.r = Math.max(c.r, Math.hypot(c.pts[j * 3] - c.x, c.pts[j * 3 + 2] - c.z) + 0.05);
      delete c.pts; flames.push(c);
    }
    bowlM = bowls.instanceMatrix.array.slice();
    bowls.receiveShadow = true; bowls.frustumCulled = false; root.add(bowls);
  }
  // ---------- marigold garlands ----------
  {
    const n = beads.length / 5, im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1 }), n);
    const cols = [C('#f07812'), C('#f6b41c'), C('#c8341c')];
    for (let i = 0; i < n; i++) { _o.position.set(beads[i * 5], beads[i * 5 + 1], beads[i * 5 + 2]); _o.rotation.set(R() * 3, R() * 3, 0); _o.scale.setScalar(beads[i * 5 + 3]); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); im.setColorAt(i, cols[beads[i * 5 + 4]]); }
    im.castShadow = true; im.frustumCulled = false; root.add(im);
  }
  // ---------- brass bells (sway in update): unit bell hangs from y 0 down to -1, mouth radius 0.47 ----------
  const bellGeo = new THREE.LatheGeometry([[0.001, 0], [0.07, 0], [0.07, -0.05], [0.18, -0.08], [0.26, -0.15], [0.3, -0.35], [0.33, -0.6], [0.4, -0.85], [0.46, -0.97], [0.47, -1.0], [0.42, -1.0], [0.38, -0.9], [0.001, -0.9]].map(([r, h]) => new THREE.Vector2(r, h)), 14);
  const bellIM = new THREE.InstancedMesh(bellGeo, new THREE.MeshStandardMaterial({ map: T.bronze.map, roughnessMap: T.bronze.rough, metalness: 0.85, color: C('#f0c070') }), bells.length);
  bellIM.castShadow = true; bellIM.frustumCulled = false; root.add(bellIM);

  // fall and spill: streaming foam
  const fallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uTime;
varying vec2 vUv;
${NOISE_GLSL}
void main(){ float s = vnoise(vec2(vUv.x * 9., vUv.y * 5. - uTime * 5.)) * .6 + vnoise(vec2(vUv.x * 23., vUv.y * 11. - uTime * 7.)) * .4;
  float edge = smoothstep(0., .2, vUv.x) * smoothstep(1., .8, vUv.x);
  float a = (.45 + .55 * smoothstep(.45, .8, s)) * edge;
  vec3 c = mix(vec3(.35, .62, .7), vec3(.95, .97, 1.), smoothstep(.45, .85, s));
  gl_FragColor = vec4(c * 1.1, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  root.add(new THREE.Mesh(mergeGeometries([fallGeo, spillGeo].map((g) => g.toNonIndexed())), fallMat));

  // ---------- sky dome (follows the camera), cloud sea, snow peaks, puffs ----------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uSunCol: { value: C('#fff0c8') } }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uSunCol;
varying vec3 vDir;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vDir); vec3 c = skyCol(d);
  float s = dot(d, uSunDir);
  c += uSunCol * smoothstep(.9991, .9996, s) * 6.;
  vec2 hd = normalize(d.xz + vec2(1e-5)); float e = d.y;
  float band = smoothstep(-.01, .05, e) * smoothstep(.36, .07, e);
  float n = fbm3(vec3(hd * 3.2, e * 26.) + vec3(uTime * .004, 0., 0.)), n2 = fbm3(vec3(hd * 9., e * 60. + 3.) - vec3(0., 0., uTime * .006));
  float cl = smoothstep(.5, .74, n * .7 + n2 * .42) * band;
  float lit = pow(max(dot(hd, normalize(uSunDir.xz)), 0.), 2.);
  vec3 cc = mix(uMid * 1.1 + vec3(.05, .02, .06), uHorB * 1.15 + uGlow * .3, lit * .85 + .12 * (1. - e * 3.));
  c = mix(c, cc, cl * .85);
  vec3 p = d * 170.; vec3 ip = floor(p); float h = hash13(ip);
  float st = step(.9975, h) * smoothstep(.34, .75, e) * (1. - cl);
  float dd = length(fract(p) - .5);
  c += vec3(1., .95, .88) * st * smoothstep(.3, 0., dd) * (.6 + .4 * sin(uTime * 2. + h * 60.)) * 1.6;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(470, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  let lastCam = null;          // the camera that drew last: flames.js ranks its light candidates by distance to it
  sky.onBeforeRender = (r, s, cam) => { lastCam = cam; sky.position.copy(cam.position); sky.updateMatrixWorld(); };
  root.add(sky);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uShadow: { value: C('#6a5288') }, uLight: { value: C('#f2b4aa') } }, fog: false,
    vertexShader: 'varying vec3 vW;\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uShadow, uLight;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec2 p = vW.xz * .014 + vec2(uTime * .006, uTime * .0035);
  float n = fbm(p), n2 = fbm(p * 2.6 - vec2(uTime * .004, 0.));
  float dens = n * .65 + n2 * .35;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(normalize(V.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 3.);
  vec3 c = mix(uShadow, uLight, smoothstep(.32, .72, dens));
  c += uGlow * lit * .3 * smoothstep(.35, .8, dens);
  float dist = length(vW.xz - cameraPosition.xz);
  c = mix(c, horizonCol(V) * .95, smoothstep(70., 440., dist));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  { const g = new THREE.CircleGeometry(470, 64); g.rotateX(-PI / 2); const m = new THREE.Mesh(g, seaMat); m.position.y = -20; root.add(m); }
  // three rings of mountains, each fading further into the horizon colour; snow caps with pink alpenglow on the
  // ridges that face the sun, violet in the gullies
  const mtnMat = (rock, fade, snowY, topY) => new THREE.ShaderMaterial({
    uniforms: { ...SKY, uRock: { value: C(rock) }, uFade: { value: fade }, uSnow: { value: snowY }, uTop: { value: topY } }, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying vec3 vW;\nvarying float vH;\nvoid main(){ vH = uv.y; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uRock;
uniform float uFade, uSnow, uTop;
varying vec3 vW;
varying float vH;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vW - cameraPosition);
  float az = atan(vW.z, vW.x);
  float lit = pow(max(dot(normalize(d.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 3.);
  float streak = vnoise(vec2(az * 140., vW.y * .05)) * .6 + vnoise(vec2(az * 420., vW.y * .15)) * .4;
  float sn = smoothstep(0., .16, (vW.y - uSnow) / (uTop - uSnow) + (streak - .5) * .5);
  float face = smoothstep(.3, .75, streak);
  vec3 rk = uRock * (.8 + .4 * face);
  vec3 snow = mix(vec3(.55, .48, .74), vec3(1., .76, .74), clamp(face * .75 + lit * .5, 0., 1.));
  vec3 c = mix(rk, snow, sn);
  c = mix(c, horizonCol(d), clamp(uFade * (1. - sn * .4) + (1. - vH) * .4, 0., 1.));
  c += uGlow * lit * vH * vH * .18;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  [[210, 70, '#3b2a56', 0.28, 1.3], [300, 105, '#4b3766', 0.5, 2.1], [410, 150, '#6a5282', 0.68, 3.7]].forEach(([rad, hmax, rock, fade, seed]) => {
    const N = 260, pos = [], uv = [], idx = [], sa = Math.atan2(SUN_DIR.z, SUN_DIR.x);
    for (let i = 0; i <= N; i++) {
      const a = i / N * TAU, ca = Math.cos(a), sn = Math.sin(a);
      let h = Math.pow(vnoise3(ca * 2.2 + seed, sn * 2.2, seed), 1.7) * 1.1 + Math.abs(vnoise3(ca * 6 + seed, sn * 6, 1) - 0.5) * 0.7 + vnoise3(ca * 15, sn * 15, seed) * 0.12;
      h += Math.pow(1 - Math.abs(vnoise3(ca * 9 + seed, sn * 9, 2) * 2 - 1), 3) * 0.32;        // sharp ridges and peaks
      const toSun = Math.cos(a - sa); h *= 1 - 0.4 * Math.max(0, toSun) ** 3;               // the sun sets into a lower notch
      const y = -18 + h * hmax, r = rad * (0.96 + vnoise3(ca * 3, sn * 3, seed + 5) * 0.08);
      pos.push(ca * r, -40, sn * r, ca * r, y, sn * r); uv.push(i / N, 0, i / N, 1);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mtnMat(rock, fade, -18 + 0.72 * hmax, -18 + 1.45 * hmax)); m.frustumCulled = false; root.add(m);
  });
  // soft cloud puffs hugging the cliffs (billboards, drifting)
  {
    const n = 46, g = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { ...SKY, uTime: U.uTime }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
void main(){ vUv = uv; vec3 c = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float s = length(instanceMatrix[0].xyz);
  vSeed = fract(c.x * .137 + c.z * .071);
  c.x += sin(uTime * .03 + vSeed * 20.) * 6.; c.z += cos(uTime * .025 + vSeed * 13.) * 4.;
  vW = c; vec4 mv = viewMatrix * vec4(c, 1.); mv.xy += position.xy * vec2(s, s * .55); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){ vec2 p = vUv - .5; float r = length(p * vec2(1., 1.2)) * 2.;
  float n = fbm(vUv * 3. + vSeed * 17.);
  float a = smoothstep(1., .25, r + (n - .5) * .7) * .75;
  if (a < .01) discard;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(normalize(V.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 2.);
  vec3 c = mix(vec3(.42, .3, .52), vec3(1., .72, .64), clamp(vUv.y * .9 + lit * .3, 0., 1.));
  gl_FragColor = vec4(c, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }), n);
    for (let i = 0; i < n; i++) {
      const a = R() * TAU, d = 44 + R() * 70, s = 18 + R() * 30;
      _o.position.set(Math.cos(a) * d, -16 - R() * 7, Math.sin(a) * d); _o.rotation.set(0, 0, 0); _o.scale.setScalar(s); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix);
    }
    im.frustumCulled = false; im.renderOrder = 3; root.add(im);
  }

  // ---------- drifting rose and marigold petals (all motion in the shader) ----------
  {
    const N = 760, pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * 4), corner = new Float32Array(N * 4 * 2), idx = [];
    for (let i = 0; i < N; i++) {
      const s = [R(), R(), R(), R()];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([cx, cy], k) => { const v = i * 4 + k; corner[v * 2] = cx; corner[v * 2 + 1] = cy; seed.set(s, v * 4); });
      const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uMin: { value: new THREE.Vector3(-48, -3, -48) }, uSize: { value: new THREE.Vector3(96, 17, 96) }, uSun: { value: SUN_DIR } },
      side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aSeed;
attribute vec2 aCorner;
uniform float uTime;
uniform vec3 uMin, uSize, uSun;
varying vec2 vC;
varying vec3 vCol;
varying float vL;
void main(){
  float t = uTime, ph = aSeed.w * 6.2831;
  vec3 p = aSeed.xyz * uSize + vec3(t * 1.6 + sin(t * .7 + ph) * 1.4, -t * (.32 + aSeed.w * .25) + sin(t * 1.3 + ph * 2.) * .35, t * .55 + cos(t * .5 + ph) * 1.2);
  p = uMin + mod(p, uSize);
  float a = t * (1.2 + aSeed.w * 2.) + ph, b = t * (.9 + aSeed.x) + ph * 1.7;
  vec3 ax = vec3(cos(a), sin(a) * .6, sin(a) * .8), ay = normalize(cross(ax, vec3(sin(b), cos(b), .3)));
  vec3 wpos = p + (ax * aCorner.x * .07 + ay * aCorner.y * .045);
  vC = aCorner; vL = .55 + .45 * abs(dot(normalize(cross(ax, ay)), uSun));
  vCol = aSeed.w < .45 ? vec3(1., .5, .62) : aSeed.w < .7 ? vec3(.98, .45, .1) : vec3(1., .72, .16);
  gl_Position = projectionMatrix * viewMatrix * vec4(wpos, 1.);
}`,
      fragmentShader: `varying vec2 vC;
varying vec3 vCol;
varying float vL;
void main(){ if (dot(vC, vC) > 1.) discard; gl_FragColor = vec4(vCol * vL, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }));
    m.frustumCulled = false; root.add(m);
  }

  // ---------- birds circling far off ----------
  const birdN = 9;
  const birdMat = new THREE.MeshBasicMaterial({ color: C('#2a1d33'), side: THREE.DoubleSide, fog: false });
  birdMat.onBeforeCompile = (s) => { s.uniforms.uTime = U.uTime; s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>',
    `#include <begin_vertex>
#ifdef USE_INSTANCING
     float ph = instanceMatrix[3][0] * .37 + instanceMatrix[3][2] * .21;
#else
     float ph = 0.;
#endif
     transformed.y += abs(position.x) * sin(uTime * 7. + ph) * .55;
`); };
  birdMat.customProgramCacheKey = () => 'ff-bird';
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -0.1, 0, 0, 0.35, 0, 0, -0.2, 1, 0, -0.1, 0, 0, -0.2, 0, 0, 0.35], 3));
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, birdN); birds.frustumCulled = false; root.add(birds);
  const birdData = []; for (let i = 0; i < birdN; i++) birdData.push([50 + R() * 70, 14 + R() * 26, R() * TAU, (0.08 + R() * 0.06) * (R() < 0.3 ? -1 : 1), 1.4 + R() * 0.8, (R() - 0.5) * 60, (R() - 0.5) * 60]);

  // ---------- lights (8 point lights at most: another module adds its own) ----------
  const sun = new THREE.DirectionalLight(C('#ffbc7c'), 3.0);
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 160 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.035;
  root.add(sun); root.add(sun.target);
  const hemi = new THREE.HemisphereLight(C('#9a88e6'), C('#6e4436'), 0.8); root.add(hemi);
  const flick = [];       // [light, base intensity, flame index]: each light follows the eased strength of its nearest flame
  const addLight = (x, y, z, col, I, dist) => {
    const l = new THREE.PointLight(C(col), I, dist, 2); l.position.set(x, y, z); root.add(l);
    let fi = 0, bd = Infinity; for (const q of F.sources) { const d = Math.hypot(q.x - x, q.y - y, q.z - z) - (q.kind === 'diya' ? 0 : 2); if (d < bd) { bd = d; fi = q.i; } }
    flick.push([l, I, fi]);
  };
  addLight(17.5, 3.4, -17.5, '#ff8a3a', 70, 18);                                                // havan kund
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) addLight(sx * 5.55, 1.15, sz * 5.55, '#ffb15e', 9, 9);   // diyas on the kund's corner plinths
  addLight(-5.1, 5.7, -28.0, '#ff8a48', 16, 12); addLight(5.1, 5.7, -28.0, '#ff8a48', 16, 12);  // mandapa hanging lamps
  addLight(0, 5.2, 24.0, '#ff8a4a', 16, 12);                                                     // torana lamp
  // image-based light from the sky itself (only with a real renderer)
  if (renderer && renderer.isWebGLRenderer) {
    const envScene = new THREE.Scene(), envSky = new THREE.Mesh(sky.geometry, skyMat), envSea = new THREE.Mesh(new THREE.CircleGeometry(470, 32).rotateX(-PI / 2), seaMat);
    envSea.position.y = -20; envScene.add(envSky, envSea);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, 0.04, 1, 1000).texture; pm.dispose();
    scene.environmentIntensity = 0.5;
  }

  // ---------- API ----------
  const bannerSpots = [
    { x: -13.2, y: 2.4, z: -22.75, yaw: 0, w: 1.6, h: 2.6 }, { x: 13.2, y: 2.4, z: -22.75, yaw: 0, w: 1.6, h: 2.6 },
    { x: -4.25, y: 2.0, z: -21.66, yaw: 0, w: 1.6, h: 2.6 }, { x: 4.25, y: 2.0, z: -21.66, yaw: 0, w: 1.6, h: 2.6 },
    { x: -10.5, y: 2.4, z: 22.75, yaw: PI, w: 1.6, h: 2.6 }, { x: 10.5, y: 2.4, z: 22.75, yaw: PI, w: 1.6, h: 2.6 },
    { x: -2.5, y: 2.0, z: 20.66, yaw: PI, w: 1.6, h: 2.6 }, { x: 2.5, y: 2.0, z: 20.66, yaw: PI, w: 1.6, h: 2.6 },   // mirror of the north ones: 0.24 m clear of the lip moulding
  ];
  // 12 spawns going round the realm (even ones first: six fighters start in six districts): the ghat quarter, the
  // bazaar, the garden, the upper terrace
  // [x, z, yaw, y]: yaw defaults to facing the centre, y to the floor under it; 0, 5-9 are turned or nudged so nobody starts facing
  // stone (the check in tools/spawn-check.mjs: 8 m clear ahead, 5 m at +-30 degrees, a 6 m walk to the centre); 0 moved in off the ghat
  // (every line from the ghat to the centre meets a railing) and 9 left the back terrace (a hall wall 3 m ahead) for the temple plinth
  const spawnXZ = [[12.5, 0, -1.57], [33.5, 16.5], [10.5, 37.5], [0, 40], [-10.5, 37.5], [-38.5, 18.3, 2.1], [-39.8, 0.7, 1.59], [-38.5, -18.3, 1.04], [-21.4, -40.8, 0.48], [0, -27.5, 0, 2.5], [20, -41.5], [33.5, -16.5]];
  const spawns = spawnXZ.map(([x, z, yaw, y]) => ({ x, y: y ?? groundAt(x, z, 20), z, yaw: yaw ?? Math.atan2(-x, -z) }));

  const a = {
    group: root, colliders, spawns,
    bounds: { x0: -48, x1: 48, z0: -48, z1: 48 },
    killY: -12,
    water: [{ x0: -6, x1: 6, z0: -4, z1: 4, y: -0.05 }, { x0: -4, x1: 4, z0: -6, z1: -4, y: -0.05 }, { x0: -4, x1: 4, z0: 4, z1: 6, y: -0.05 },
      ...tanks.map(([x0, x1, z0, z1, y]) => ({ x0, x1, z0, z1, y }))],
    lava: [], ice: [],
    braziers, destruct: D, breakables: D.list, flames, flamesFx: F, bannerSpots, sun, hemi, lastFollow: [0, 0],
    now: null,                 // optional shared clock (seconds); nothing here reads the wall clock, so update(dt, time) repeats
    mirror: poolMesh ? { meshes: [poolMesh], y: -0.05, box: new THREE.Box3(new THREE.Vector3(-6, -0.1, -6), new THREE.Vector3(6, 0, 6)), uniforms: [poolMat.uniforms] } : null,
    groundAt,
    inWater(x, z, y) { for (const w of a.water) if (y < w.y + 0.45 && x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1) return true; return false; },
    resetBreakables() { D.reset(); },
    follow(x, z) {      // keep the shadow box on the action; snap it to whole shadow texels in the light's own axes so edges do not crawl
      a.lastFollow[0] = x; a.lastFollow[1] = z;
      const t = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x, u0 = x * LX.x + z * LX.z, v0 = x * LY.x + z * LY.z;
      const du = Math.round(u0 / t) * t - u0, dv = Math.round(v0 / t) * t - v0;      // nudge along the light's axes only (LX is level)
      const sx = x + LX.x * du + LY.x * dv, sy = LY.y * dv, sz = z + LX.z * du + LY.z * dv;
      sun.target.position.set(sx, sy, sz); sun.position.set(sx + SUN_DIR.x * 100, sy + SUN_DIR.y * 100, sz + SUN_DIR.z * 100);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    },
    update(dt, time, fighters) {
      if (a.now) time = a.now();
      U.uTime.value = time;
      D.update(dt, time, fighters);
      // lamps on a badly damaged prop go dark: bowls hidden, flames out (and back at round start)
      for (let j = 0; j < links.length; j++) {
        const L = links[j], off = L.p.broken || L.p.stage >= 2; if (off === L.off) continue;
        L.off = off; const m = bowls.instanceMatrix.array;
        for (const i of L.bw) for (let k = 0; k < 16; k++) m[i * 16 + k] = off ? 0 : bowlM[i * 16 + k];
        bowls.instanceMatrix.needsUpdate = true;
      }
      for (let j = 0; j < flames.length; j++) {      // strength and lean, as wrath or a prop leaves them, passed on to flames.js
        const e = flames[j], k = e.link >= 0 && links[e.link].off ? 0 : Number.isFinite(e.k) ? Math.max(0, Math.min(1.5, e.k)) : 1, lx = +e.lx || 0, lz = +e.lz || 0;
        if (k === e._k && lx === e._lx && lz === e._lz) continue;
        e._k = k; e._lx = lx; e._lz = lz; for (const i of e.idx) F.set(i, k, lx, lz);
      }
      F.update(dt, time, lastCam);
      for (let i = 0; i < flick.length; i++) { const q = flick[i]; q[0].intensity = q[1] * F.level[q[2]]; }      // indexed: no iterator per frame
      M.ember.emissiveIntensity = 2.2 * (0.85 + 0.1 * Math.sin(time * 7.7) + 0.06 * Math.sin(time * 17.3));
      for (let i = 0; i < bells.length; i++) {
        const b = bells[i], w = time * 1.9 + b[5];
        _o.position.set(b[0], b[1], b[2]); _o.rotation.set(Math.sin(w) * b[4], 0, Math.cos(w * 0.77 + 1.3) * b[4] * 0.7); _o.scale.setScalar(b[3]); _o.updateMatrix(); bellIM.setMatrixAt(i, _o.matrix);
      }
      bellIM.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < birdN; i++) {
        const d = birdData[i], r = d[0], h = d[1], p = d[2], w = d[3], s = d[4], ox = d[5], oz = d[6], ang = p + time * w;
        _o.position.set(ox + Math.cos(ang) * r, h + Math.sin(time * 0.3 + p) * 2, oz + Math.sin(ang) * r);
        _o.rotation.set(0, -ang + (w > 0 ? 0 : PI), Math.sin(time * 0.5 + p) * 0.2); _o.scale.setScalar(s); _o.updateMatrix(); birds.setMatrixAt(i, _o.matrix);
      }
      birds.instanceMatrix.needsUpdate = true;
    },
  };
  a.follow(0, 0);
  a.update(0, 0);
  return a;
}
