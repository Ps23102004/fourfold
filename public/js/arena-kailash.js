// FOURFOLD — Mount Kailash, the high Himalaya at blue dawn. Same contract as arena.js (docs/CONTRACT.md, ROUND3.md 4).
// Layout (north = -z, east = +x): a snow field y = 0 inside x in [-24, 24], z in [-22, 22], open cliffs into cloud east
// and west; a frozen lake in the middle (ice, an open lead of water at its north edge) ringed by rock; to the north
// the shrine platform (y 2.5) with the stone shrine, the great trishul, the bell and the dhuni fire, Kailash rising
// beyond it across a gulf of cloud; to the south a rock shelf (y 1.6) under a tall cliff with a cave mouth and a fire.
// Snowy deodars, cairns, standing stones and ice walls for cover; prayer flags strung over everything.
// Round 4 (docs/ROUND4.md 1, 6, 7): the court stays the heart; across a crevasse (x +-24..26.2, two rock bridges a side)
// lie the districts: west the pilgrim camp (tents, prayer-wheel galleries, hearths) under a ridge shelf (y 3) in the
// north-west; east the kora field (chortens, standing stones, mani walls, a chorten terrace y 1) and in the south-east
// an ice cave mouth beside a frozen fall over a frozen pool. Props break through destruct.js; every fire is flames.js.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createDestruct } from './destruct.js';
import { createFlames } from './flames.js';

const PI = Math.PI, TAU = PI * 2;
const SUN_DIR = new THREE.Vector3(0.8, 0.3, 0.5).normalize();          // the light: dawn sun low in the east-south-east
const SUN_DISC = new THREE.Vector3(SUN_DIR.x, 0.07, SUN_DIR.z).normalize();   // where the sky draws it: just clear of the ranges
const SHADOW_HALF = 25, SHADOW_MAP = 2048;      // build-time box; quality.js resizes it per tier (follow() reads the live size)
const LX = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize(), LY = SUN_DIR.clone().cross(LX);
const WIND = [0.86, 0.51];          // the way the wind blows (flags, spindrift, the plume off the summit)

// ---------- small deterministic helpers (copied from arena.js: this module stays independent) ----------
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
function discRects(r, tol = 0.13) {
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

function makeTextures(aniso) {
  const R = rng(4127);
  const T = {};
  // wind-packed snow, 4 m per repeat: sastrugi ripples across the wind, blue in the troughs, glints of crust.
  // Mid-bright on purpose (about 0.6 linear): fighters and effects must read against it.
  {
    const n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 16, 3), n3 = makeFbm(R, 64, 2);
    const [map, bump, rough] = paint(512, 512, (u, v, o) => {
      const big = n1(u, v), fine = n2(u, v), grain = n3(u, v);
      const rip = Math.sin((u * 0.86 + v * 0.51) * TAU * 9 + big * 9 + fine * 2.5) * 0.5 + 0.5, r2 = Math.pow(rip, 3);
      // r6: the ripples are in the albedo too (troughs a shade darker and bluer), so the relief still reads in the walls'
      // long dusk shadows, where only the flat sky fill lights the snow (floor detail in shade 1.3-3.7 vs the mandir's 5.8+)
      const t = 0.86 + (big - 0.5) * 0.2 + r2 * 0.13 + (grain - 0.5) * 0.08;
      o[0] = 192 * t; o[1] = 202 * t; o[2] = 222 * t + (1 - r2) * 12;
      o[3] = 100 + r2 * 90 + (fine - 0.5) * 60 + (grain - 0.5) * 30;
      o[4] = grain > 0.8 ? 0.3 : 0.78 - r2 * 0.1;
    }, aniso);
    T.snow = { map, bump, rough };
  }
  // granite: blue-grey with darker strata, quartz veins, ochre lichen (6 m per repeat)
  {
    const n1 = makeFbm(R, 4, 6), n2 = makeFbm(R, 8, 4), n3 = makeFbm(R, 32, 3);
    const [map, bump] = paint(512, 512, (u, v, o) => {
      const s = n1(u, v * 3 % 1), c = n2(u * 2 % 1, v), g = n3(u, v), strata = Math.sin((v * 18 + s * 7) * PI) * 0.5 + 0.5;
      const t = s * 0.55 + strata * 0.25 + c * 0.2;
      o[0] = 72 + t * 92 + (g - 0.5) * 26; o[1] = 76 + t * 94 + (g - 0.5) * 26; o[2] = 88 + t * 96 + (g - 0.5) * 26;
      if (c > 0.68) { const m = sstep(0.68, 0.8, c) * 0.7; o[0] = o[0] * (1 - m) + 150 * m; o[1] = o[1] * (1 - m) + 118 * m; o[2] = o[2] * (1 - m) + 62 * m; }
      if (Math.abs(n2(u, v) - 0.5) < 0.006) { o[0] += 26; o[1] += 28; o[2] += 30; }          // quartz veins
      if (Math.abs(n3(u, v * 2 % 1) - 0.5) < 0.01) { o[0] *= 0.5; o[1] *= 0.5; o[2] *= 0.55; } // cracks
      o[3] = 40 + t * 180 + (g - 0.5) * 50;
    }, aniso, 2);
    T.rock = { map, bump };
  }
  // dry-stone masonry: slabs of slate and granite laid in rough courses, dark joints (3 m per repeat)
  {
    const W = 512, lay = stoneLayout(R, W, W, 30, 70, 50, 150), n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 32, 3);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d0] = lay(x, y), big = n1(u, v), fine = n2(u, v), d = d0 - (fine - 0.5) * 4;
      const tone = 0.72 + idTone(id) * 0.36, warm = idTone(id, 2);
      let r = (112 + warm * 30) * tone, g = (114 + warm * 18) * tone, b = (124 - warm * 6) * tone;
      r += (big - 0.5) * 30; g += (big - 0.5) * 30; b += (big - 0.5) * 32;
      const e = sstep(1, 6, d);
      let h = 60 + 170 * e + (fine - 0.5) * 40;
      if (d < 2.2) { r = 30; g = 32; b = 40; h = 0; }
      o[0] = r * (0.7 + 0.3 * e); o[1] = g * (0.7 + 0.3 * e); o[2] = b * (0.7 + 0.3 * e); o[3] = h; o[4] = 0.85 + (fine - 0.5) * 0.2;
    }, aniso);
    T.wall = { map, bump, rough };
  }
  // dressed pale granite for the shrine: large ashlar blocks with fine tooling
  {
    const W = 256, lay = stoneLayout(R, W, W, 64, 64, 90, 170), n2 = makeFbm(R, 32, 3);
    const [map, bump] = paint(W, W, (u, v, o, x, y) => {
      const [id, d] = lay(x, y), fine = n2(u, v), tone = 0.9 + idTone(id) * 0.14;
      let c = (178 + (fine - 0.5) * 30) * tone;
      if (d < 1.6) c = 92;
      o[0] = c * 0.98; o[1] = c; o[2] = c * 1.04; o[3] = d < 1.6 ? 20 : 150 + (fine - 0.5) * 80;
    }, aniso, 2);
    T.ashlar = { map, bump };
  }
  // slate roof tiles: overlapping rows of grey-blue slates
  {
    const n1 = makeFbm(R, 8, 3);
    const [map, bump] = paint(256, 256, (u, v, o, x, y) => {
      const row = Math.floor(y / 32), lx = (x + (row & 1) * 24) % 48, ly = y % 32, k = n1(u, v), t = 0.8 + idTone(row * 31 + Math.floor((x + (row & 1) * 24) / 48)) * 0.3;
      let c = 82 * t + (k - 0.5) * 30, h = 80 + ly * 5;
      if (lx < 2 || ly > 29) { c = 30; h = 10; }
      o[0] = c * 0.92; o[1] = c * 0.98; o[2] = c * 1.12; o[3] = h;
    }, aniso, 2);
    T.slate = { map, bump };
  }
  // ice: deep blue with white fracture planes, trapped bubbles and frost (2 m per repeat)
  {
    const n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 8, 4), n3 = makeFbm(R, 64, 2);
    const [map, bump, rough] = paint(256, 256, (u, v, o) => {
      const k = n1(u, v), c = n2(u, v * 0.5 + 0.25), b = n3(u, v);
      let r = 70 + k * 70, g = 128 + k * 70, bl = 170 + k * 60;
      const cr = Math.abs(c - 0.5) < 0.012 || Math.abs(n2(v, u) - 0.5) < 0.008;
      if (cr) { r = 214; g = 232; bl = 246; }
      if (b > 0.83) { r += 50; g += 40; bl += 30; }
      const frost = sstep(0.6, 0.8, k) * 0.5; r = r * (1 - frost) + 210 * frost; g = g * (1 - frost) + 226 * frost; bl = bl * (1 - frost) + 240 * frost;
      o[0] = Math.min(255, r); o[1] = Math.min(255, g); o[2] = Math.min(255, bl); o[3] = cr ? 40 : 140 + k * 60; o[4] = 0.12 + frost * 0.6;
    }, aniso);
    T.ice = { map, bump, rough };
  }
  // weathered deodar wood, grey with age
  {
    const n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(256, 256, (u, v, o) => {
      const g = n2(u * 6 % 1, v), k = n1(u, v); const t = 0.7 + g * 0.3 + (k - 0.5) * 0.3;
      o[0] = 104 * t; o[1] = 86 * t; o[2] = 72 * t; o[3] = 60 + g * 160;
    }, aniso, 2);
    T.wood = { map, bump };
  }
  // deodar bark: deep furrows, red-brown
  {
    const n1 = makeFbm(R, 4, 4);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const k = n1(u * 6 % 1, v), f = Math.abs(Math.sin(u * 8 * TAU + k * 5));
      o[0] = 62 + f * 50; o[1] = 46 + f * 36; o[2] = 40 + f * 30; o[3] = 30 + f * 210;
    }, aniso, 2);
    T.bark = { map, bump };
  }
  // brass and bell bronze
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o) => { const k = n1(u, v), w = sstep(0.6, 0.78, k); o[0] = 228 - w * 92; o[1] = 176 - w * 84; o[2] = 82 - w * 34; o[4] = 0.28 + w * 0.45; }, aniso);
    T.gold = { map, rough };
    const [bmap, , brough] = paint(128, 128, (u, v, o) => { const k = n1(u, v), p = sstep(0.5, 0.72, k); o[0] = 168 * (1 - p) + 70 * p; o[1] = 116 * (1 - p) + 92 * p; o[2] = 56 * (1 - p) + 80 * p; o[4] = 0.35 + p * 0.4; }, aniso);
    T.bronze = { map: bmap, rough: brough };
  }
  // forged iron for the trishul: dark, hammered, vermilion smears where it is worshipped
  {
    const n1 = makeFbm(R, 8, 4), n2 = makeFbm(R, 32, 2);
    const [map, , rough] = paint(128, 128, (u, v, o) => { const k = n1(u, v), g = n2(u, v); const t = 0.7 + k * 0.5; o[0] = 54 * t; o[1] = 56 * t; o[2] = 62 * t; o[4] = 0.35 + g * 0.35; }, aniso);
    T.iron = { map, rough };
  }
  // crates (planks, iron straps) and the clay butter pots
  {
    const n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const plank = Math.floor(v * 4), pv = (v * 4) % 1, g = n2(u * 4 % 1, v), t = 0.75 + idTone(plank) * 0.3 + (g - 0.5) * 0.3;
      let r = 132 * t, gg = 96 * t, b = 66 * t, h = 150 + (g - 0.5) * 60;
      if (pv < 0.05 || pv > 0.95) { r *= 0.45; gg *= 0.45; b *= 0.45; h = 30; }
      if (u < 0.09 || u > 0.91) { const k = n1(u, v); r = 70 + k * 30; gg = 70 + k * 30; b = 76 + k * 30; h = 210; }
      o[0] = r; o[1] = gg; o[2] = b; o[3] = h;
    }, aniso, 2);
    T.crate = { map, bump };
    const [cmap, , crough] = paint(128, 128, (u, v, o, x, y) => {
      const k = n1(u, v), band = v > 0.18 && v < 0.42;
      if (band) { const dot = ((x % 16) - 7.5) ** 2 + ((y % 16) - 7.5) ** 2 < 10; o[0] = dot ? 140 : 214 + (k - 0.5) * 30; o[1] = dot ? 36 : 120 + (k - 0.5) * 30; o[2] = dot ? 30 : 40 + (k - 0.5) * 20; o[4] = 0.7; }
      else { o[0] = 150 + (k - 0.5) * 60; o[1] = 86 + (k - 0.5) * 40; o[2] = 60 + (k - 0.5) * 30; o[4] = 0.85; }
    }, aniso);
    T.clay = { map: cmap, rough: crough };
  }
  // prayer-flag cloth: six designs across u (blue, white, red, green, yellow: the five; saffron for the shrine),
  // each with a bordered panel, a printed wheel and rows of block-printed marks
  {
    const n1 = makeFbm(R, 8, 3);
    const COLS = [[44, 86, 178], [232, 228, 214], [196, 44, 38], [34, 128, 74], [238, 192, 44], [240, 124, 26]];
    const [map] = paint(384, 64, (u, v, o, x, y) => {
      const i = Math.min(5, Math.floor(u * 6)), lu = (u * 6) % 1, k = 0.84 + n1(u, v) * 0.3;
      let c = COLS[i];
      const ink = i === 1 || i === 4 ? [70, 60, 50] : [250, 240, 220];
      const d = Math.hypot((lu - 0.5) * 1.2, v - 0.34);
      if (i < 5) {
        if (Math.abs(d - 0.16) < 0.025 || d < 0.04 || (d < 0.16 && Math.abs(Math.sin(Math.atan2(v - 0.34, lu - 0.5) * 4)) < 0.15)) c = ink;   // an eight-spoked wheel
        else if (v > 0.6 && v < 0.88 && lu > 0.12 && lu < 0.88 && ((y % 5) < 2) && ((x * 7 + y * 3) % 9) > 2) c = ink;                     // printed lines
        if (lu < 0.04 || lu > 0.96) c = [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7];
      } else if (lu > 0.42 && lu < 0.58) c = [196, 44, 30];
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.cloth = { map };
  }
  // a prayer wheel's drum (u round, v up): maroon lacquer, gilt rims, and between them three rows of raised gilt
  // letters (the six syllables, drawn as blocky marks), worn bright where hands turn it
  {
    const n1 = makeFbm(R, 8, 3);
    const [map, , rough] = paint(256, 128, (u, v, o, x, y) => {
      const k = n1(u, v), rim = v < 0.12 || v > 0.88, band = Math.abs(v - 0.5) < 0.3;
      let c = [124 + (k - 0.5) * 30, 26, 22], r = 0.45;
      if (rim || Math.abs(v - 0.2) < 0.015 || Math.abs(v - 0.8) < 0.015) { c = [214, 164, 64]; r = 0.3; }
      else if (band) {
        const cx = x % 42, row = Math.floor((v - 0.2) / 0.2), cy = ((v - 0.2) / 0.2) % 1;
        const glyph = cx > 6 && cx < 34 && cy > 0.2 && cy < 0.8 && (((cx >> 2) * 7 + row * 3 + (Math.floor(x / 42) * 5)) % 5 > 1 || cy < 0.32);
        if (glyph) { c = [226, 178, 74]; r = 0.28; }
      }
      const wear = sstep(0.62, 0.8, k) * 0.35; o[0] = c[0] * (1 - wear) + 230 * wear; o[1] = c[1] * (1 - wear) + 190 * wear; o[2] = c[2] * (1 - wear) + 120 * wear; o[4] = r;
    }, aniso);
    T.wheel = { map, rough };
  }
  return T;
}

// ---------- shader snippets ----------
const NOISE_GLSL = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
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
vec3 horizonCol(vec3 d){ vec2 h = normalize(d.xz + vec2(1e-5)); float az = dot(h, normalize(uSunDir.xz)) * .5 + .5; return mix(uHorA, uHorB, az * az * az); }
vec3 skyCol(vec3 d){
  vec3 hor = horizonCol(d); float e = d.y;
  vec3 c = mix(hor, uMid, smoothstep(0.01, 0.3, e));
  c = mix(c, uZen, smoothstep(0.25, 0.85, e));
  c = mix(c, hor * 0.8, smoothstep(0.0, -0.3, e));
  float s = max(dot(d, uSunDir), 0.);
  return c + uGlow * (pow(s, 6.) * 0.3 + pow(s, 50.) * 0.55);
}
`;
const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n';

export function createArena(scene, renderer) {
  const R = rng(20261114);
  const U = { uTime: { value: 0 } };
  const root = new THREE.Group(); root.name = 'arena-kailash'; scene.add(root);
  const aniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const T = makeTextures(aniso);
  const colliders = [];
  // every flame of the realm (diyas, lamp stands, hearths, the dhuni, burning props) and the breakable scenery
  const F = createFlames(scene, { max: 700 }); root.add(...F.meshes);
  const groundAt = (x, z, fromY = 50) => {
    let best = -Infinity;
    for (let i = 0; i < colliders.length; i++) { const c = colliders[i]; if (c.off || x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue; if (c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1; }
    return best;
  };
  const D = createDestruct(root, { colliders, groundAt }, {
    flames: F,
    style: { stone: '#a3a8b0', stone2: '#7c818a', wood: '#6a4a34', bark: '#4a3a30', leaf: '#3c5e4c', metal: '#c8a060', clay: '#8a5a44', cloth: '#9a2a24', snow: '#eef2f6' },
  });
  // arena.flames (ROUND4 7): one record per real fire and one per cluster of diyas; k (0..1.5) and the lean lx, lz are
  // read back every frame, so wrath (spells) may change them; idx are the flames.js instances the record drives
  const FL = [];
  function fire(x, y, z, size, kind) { const i = F.add({ x, y, z, size, kind }); FL.push({ x, y, z, r: F.sources[i].r, kind, k: 1, lx: 0, lz: 0, idx: [i] }); return i; }

  // ---------- palette: blue dawn, the sun just up behind the eastern ranges ----------
  const C = (hex) => new THREE.Color(hex);
  const SKY = {
    uSunDir: { value: SUN_DISC.clone() }, uZen: { value: C('#16264e') }, uMid: { value: C('#3d5a96') },
    uHorA: { value: C('#8496c4') }, uHorB: { value: C('#f6a88a') }, uGlow: { value: C('#ffbe8c') },
  };
  const FOG_COLOR = C('#8e9cc6');
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0034);
  scene.background = FOG_COLOR.clone();

  // ---------- materials ----------
  const std = (o, m) => { const mat = new THREE.MeshStandardMaterial(o); mat.userData.m = m; return mat; };
  // snow settles on every upward face of rock and masonry (world normal, broken up by noise), not painted per mesh
  function snowCap(mat, amt = 1) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uSnowAmt = { value: amt };
      s.vertexShader = 'varying vec3 vSWP;\nvarying vec3 vSWN;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  vec4 swp = vec4(transformed, 1.); vec3 swn = objectNormal;
#ifdef USE_INSTANCING
  swp = instanceMatrix * swp; swn = mat3(instanceMatrix) * swn;
#endif
  vSWP = (modelMatrix * swp).xyz; vSWN = normalize(mat3(modelMatrix) * swn);`);
      s.fragmentShader = 'uniform float uSnowAmt;\nvarying vec3 vSWP;\nvarying vec3 vSWN;\n' + NOISE_GLSL + s.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
  float snN = vnoise(vSWP.xz * 1.1 + vSWP.y * .3) * .6 + vnoise(vSWP.xz * 4.3) * .4;
  float snw = smoothstep(.42, .72, vSWN.y + (snN - .5) * .7) * uSnowAmt;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.52, .57, .68) * (.92 + snN * .16), snw);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, .72, snw);');
    };
    mat.customProgramCacheKey = () => 'ffk-snowcap';
    return mat;
  }
  const M = {
    snow: std({ map: T.snow.map, bumpMap: T.snow.bump, bumpScale: 1.6, roughnessMap: T.snow.rough }, 4),
    rock: snowCap(std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 3, roughness: 0.92 }, 6)),
    cliff: snowCap(std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 6, roughness: 0.95, color: C('#e2e8f4') }, 23)),
    cave: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 3, roughness: 1, color: C('#5a5450') }, 6),
    wall: snowCap(std({ map: T.wall.map, bumpMap: T.wall.bump, bumpScale: 3, roughnessMap: T.wall.rough }, 3)),
    ashlar: snowCap(std({ map: T.ashlar.map, bumpMap: T.ashlar.bump, bumpScale: 1.5, roughness: 0.8, color: C('#e8e2dc') }, 2), 0.8),
    slate: snowCap(std({ map: T.slate.map, bumpMap: T.slate.bump, bumpScale: 2, roughness: 0.75 }, 1.6)),
    wood: snowCap(std({ map: T.wood.map, bumpMap: T.wood.bump, bumpScale: 1.2, roughness: 0.85 }, 2), 0.8),
    gold: std({ map: T.gold.map, roughnessMap: T.gold.rough, metalness: 0.9, emissive: C('#2a1a06'), emissiveIntensity: 0.4 }, 1),
    iron: std({ map: T.iron.map, roughnessMap: T.iron.rough, metalness: 0.85 }, 1),
    ice: snowCap(std({ map: T.ice.map, bumpMap: T.ice.bump, bumpScale: 1.2, roughnessMap: T.ice.rough, emissive: C('#0e2a44'), emissiveIntensity: 0.5 }, 2), 0.7),
    shadow: std({ color: C('#141418'), roughness: 1 }, 1),
    ember: std({ color: C('#3a1408'), emissive: C('#ff5a14'), emissiveIntensity: 2.2, roughness: 1 }, 1),
    vermilion: std({ color: C('#b8281c'), roughness: 0.7 }, 1),
    rope: std({ color: C('#8c7a66'), roughness: 1 }, 1),
  };
  const noShadow = new Set([M.ember]);
  const flagMat = new THREE.MeshStandardMaterial({ map: T.cloth.map, side: THREE.DoubleSide, roughness: 0.9 });
  const pineMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  function sway(mat, kind) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      const cloth = kind === 'cloth' || kind === 'icloth';
      const head = cloth ? 'attribute float aSway;\nattribute float aPhase;\nuniform float uTime;\n' : 'uniform float uTime;\n';
      const body = cloth
        ? `float ph = aPhase + uTime * 3.4;
#ifdef USE_INSTANCING
           ph += instanceMatrix[3][0] * .71 + instanceMatrix[3][2] * .43;      // each pole's flags wave on their own
#endif
           transformed.x += aSway * (sin(ph + transformed.y * 1.7) * 0.12 + 0.16);
           transformed.z += aSway * (sin(ph * 1.31 + transformed.x * 0.9) * 0.18 + 0.09);
           transformed.y += aSway * sin(ph * 0.83) * 0.06;`
        : `
#ifdef USE_INSTANCING
           vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
#else
           vec2 ip = vec2(0.);
#endif
           float k = max(position.y - .2, 0.) * 0.03;
           transformed.x += sin(uTime * 1.1 + ip.x * 0.31 + ip.y * 0.17) * k;
           transformed.z += cos(uTime * .9 + ip.y * 0.29) * k * 0.6;`;
      s.vertexShader = head + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + body + '\n');
    };
    mat.customProgramCacheKey = () => 'ffk-' + kind;
  }
  sway(flagMat, 'cloth'); sway(pineMat, 'leaf');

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
  function vbox(mat, x0, x1, y0, y1, z0, z1, rad = 0) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const r = Math.min(rad, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002);
    const g = r > 0.005 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return add(mat, g);
  }
  function cbox(x0, x1, y0, y1, z0, z1) { const c = { x0, x1, y0, y1, z0, z1 }; colliders.push(c); return c; }
  function sbox(mat, x0, x1, y0, y1, z0, z1, rad = 0) { vbox(mat, x0, x1, y0, y1, z0, z1, rad); return cbox(x0, x1, y0, y1, z0, z1); }
  function cdisc(x, z, y0, y1, r, tol) { const out = []; for (const [a, b] of discRects(r, tol)) out.push(cbox(x - a, x + a, y0, y1, z - b, z + b)); return out; }
  function vplane(mat, x0, x1, z0, z1, y) { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2); return add(mat, g); }
  function lathe(mat, pts, x, y, z, seg = 16, s = 1, proj = true) {
    const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    g.scale(s, s, s); g.translate(x, y, z); return add(mat, g, proj);
  }
  function frustum(mat, y0, y1, b, t) {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0, r = top ? t : b; p.setXYZ(i, p.getX(i) < 0 ? r[0] : r[1], top ? y1 : y0, p.getZ(i) < 0 ? r[2] : r[3]); }
    g.computeVertexNormals(); return add(mat, g);
  }
  const sq = (x, z, h) => [x - h, x + h, z - h, z + h];
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
  function rod(mat, x0, y0, z0, x1, y1, z1, r, seg = 5, r1 = r) {
    _a.set(x0, y0, z0); _b.set(x1, y1, z1); const len = _a.distanceTo(_b);
    const g = new THREE.CylinderGeometry(r1, r, len, seg, 1, true);
    _b.sub(_a).normalize(); _q.setFromUnitVectors(_up, _b); g.applyQuaternion(_q);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return add(mat, g);
  }
  // A weathered block of rock (or ice) over the box [x0,x1]x[y0,y1]x[z0,z1]: rounded, then pushed OUT by noise only,
  // so the visual always covers its collider (out = how far it may bulge). Faces listed in `flat` stay flat
  // (a face a fighter walks on or next to).
  function crag(mat, x0, x1, y0, y1, z0, z1, out = 0.3, seed = 0, seg = 1.2, round = 0.25) { return add(mat, cragGeo(x0, x1, y0, y1, z0, z1, out, seed, seg, round)); }
  function cragGeo(x0, x1, y0, y1, z0, z1, out = 0.3, seed = 0, seg = 1.2, round = 0.25) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const r = Math.min(round, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    let g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.01, r));
    g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
    // subdivide large faces by re-tessellating through a box of the same extents when big
    if (Math.max(w, h, d) > seg * 3) {
      const sx = Math.max(1, Math.round(w / seg)), sy = Math.max(1, Math.round(h / seg)), sz = Math.max(1, Math.round(d / seg));
      g = new THREE.BoxGeometry(w, h, d, sx, sy, sz); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
    }
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const ex = Math.abs(x) / (w / 2), ey = Math.abs(y) / (h / 2), ez = Math.abs(z) / (d / 2);
      const nx = ex > 0.98 ? Math.sign(x) : 0, ny = ey > 0.98 ? Math.sign(y) : 0, nz = ez > 0.98 ? Math.sign(z) : 0;
      const wx = cx + x, wy = cy + y, wz = cz + z;
      const n = vnoise3(wx * 0.35 + seed, wy * 0.35, wz * 0.35) * 0.65 + vnoise3(wx * 1.3, wy * 1.3 + seed, wz * 1.3) * 0.35;
      const k = out * n, L = Math.hypot(nx, ny, nz) || 1;
      p.setXYZ(i, x + nx / L * k, y + (ny < 0 ? 0 : ny / L * k), z + nz / L * k);
    }
    g.computeVertexNormals(); g.translate(cx, cy, cz);
    return g;
  }
  // a column of rock (spire) for distant crags and the summits beyond the cliffs
  function spire(cx, cz, hx, hz, yTop, yBot, seed, exp = 2) {
    const N = 32, L = 14, pos = [], idx = [];
    for (let j = 0; j <= L; j++) {
      const t = j / L, y = yTop + (yBot - yTop) * t, neck = 0.25 + 0.75 * Math.pow(t, 0.55);
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const se = Math.pow(Math.pow(Math.abs(ca), exp) + Math.pow(Math.abs(sa), exp), -1 / exp);
        const nz = vnoise3(ca * 2 + seed, y * 0.1, sa * 2) * 0.55 + vnoise3(ca * 6, y * 0.35 + seed, sa * 6) * 0.3;
        const k = neck * (0.75 + nz * 0.4);
        pos.push(cx + ca * se * hx * k, y + (j === 0 ? 0 : (nz - 0.4) * 2), cz + sa * se * hz * k);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N, c = a + N, d = b + N; idx.push(a, b, c, b, d, c); }
    const top = pos.length / 3; pos.push(cx, yTop + 1.5, cz); for (let i = 0; i < N; i++) idx.push(top, (i + 1) % N, i);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  // ---------- small things: butter lamps (diyas), bells, prayer flags ----------
  const diyas = [];
  const diya = (x, y, z, s = 1) => { diyas.push(x, y, z, s); };
  const bells = [];
  const bell = (x, y, z, s, amp = 0.07) => { bells.push([x, y, z, s, amp, R() * TAU]); };
  const flagGeos = [];
  function clothGeo(pos, uv, sw, ph, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
  }
  function pennant(px, py, pz, L, H, design = 5, segs = 5) {
    const pos = [], uv = [], sw = [], ph = [], idx = [], cu = design / 6, phase = R() * 6;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, x = px + WIND[0] * L * t, z = pz + WIND[1] * L * t;
      pos.push(x, py - H * 0.5 * t, z, x, py - H + H * 0.5 * t, z); uv.push(cu + 0.01, 0.1 + t * 0.6, cu + 1 / 6 - 0.01, 0.1 + t * 0.6); sw.push(t * 1.1, t * 1.1); ph.push(phase + t * 1.2, phase + t * 1.2);
      if (j) { const a = (j - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    flagGeos.push(clothGeo(pos, uv, sw, ph, idx));
  }
  function flagpole(x, y, z, h = 2.4, design = 5) {
    rod(M.wood, x, y, z, x, y + h, z, 0.04, 6);
    const g = new THREE.SphereGeometry(0.07, 8, 6); xf(g, x, y + h + 0.03, z); add(M.gold, g);
    pennant(x, y + h - 0.05, z, 1.5, 0.7, design);
  }
  // a line of square prayer flags (blue, white, red, green, yellow in turn) on a sagging rope
  function flagLine(ax, ay, az, bx, by, bz, sag = 0.8) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(2, Math.floor(L / 0.5));
    const at = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
    for (let i = 0; i < 8; i++) { const p = at(i / 8), q = at((i + 1) / 8); rod(M.rope, p[0], p[1], p[2], q[0], q[1], q[2], 0.012, 3); }
    for (let i = 0; i < n; i++) {
      const p0 = at((i + 0.1) / n), p1 = at((i + 0.9) / n), cu = (i % 5) / 6, phase = R() * 6, H = 0.34;
      const pos = [], uv = [], sw = [], ph = [], idx = [];
      for (let j = 0; j <= 2; j++) for (let k = 0; k <= 1; k++) {
        const t = j / 2, x = k ? p1[0] : p0[0], y = k ? p1[1] : p0[1], z = k ? p1[2] : p0[2];
        pos.push(x, y - H * t, z); uv.push(cu + k / 6, t); sw.push(t * 0.8); ph.push(phase + t * 0.8 + k * 0.4);
      }
      for (let j = 0; j < 2; j++) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      flagGeos.push(clothGeo(pos, uv, sw, ph, idx));
    }
  }

  // ---------- custom props: the realm's own shapes (chortens, tents, flag poles, ice, standing stones) ----------
  // destruct.js takes each as a 'custom' prop: a box (the hidden proxy below) that it breaks into pieces of the proxy's
  // colour. This file draws them, one InstancedMesh per type and material, and follows each prop every frame: greyer and
  // leaning away from the blows as it is damaged, charred (and burning, for cloth and wood) when fire takes it, gone
  // when it collapses. None of them is in the merged static geometry or has a collider of its own.
  const CT = {}, CUST = [], propG = new THREE.Group(); propG.name = 'kailash-props'; root.add(propG);
  const unit = (mat, list) => { const g = mergeGeometries(list.map((q) => clean(q))); worldUV(g, 1 / (mat.userData.m || 1)); return [g, mat]; };
  const rodGeo = (x0, y0, z0, x1, y1, z1, r, seg = 5, r1 = r) => {
    _a.set(x0, y0, z0); _b.set(x1, y1, z1); const g = new THREE.CylinderGeometry(r1, r, _a.distanceTo(_b), seg, 1, true);
    _b.sub(_a).normalize(); _q.setFromUnitVectors(_up, _b); g.applyQuaternion(_q); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g;
  };
  function ctype(name, parts, w, h, d, hex, o = {}) { CT[name] = { parts, w, h, d, hex, burns: !!o.burns, fy: o.fy || 0, fs: o.fs || 1, items: [], ims: [] }; }
  function custom(name, x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx, hp) {
    const t = CT[name], W = t.w * sx, H = t.h * sy, Dp = t.d * sz;
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(W, H, Dp).translate(x, y + H / 2, z), new THREE.MeshBasicMaterial({ color: t.hex }));
    const p = D.add({ kind: 'custom', x, y, z, yaw, mesh: proxy, hp, burns: t.burns });
    const c = { p, t, i: t.items.length, x, y, z, yaw, sx, sy, sz, key: -9, f: t.burns ? F.add({ x, y: y + t.fy * sy, z, size: t.fs * Math.max(sx, sz), kind: 'brazier', k: 0 }) : -1 };
    t.items.push(c); CUST.push(c); return p;
  }
  // a chorten: three stepped plinths, the dome on its lotus ring, the harmika, the thirteen gilt rings of the spire,
  // the parasol, the moon and sun and the finial; lime-washed white
  const whiteMat = snowCap(std({ color: C('#f1eee7'), bumpMap: T.ashlar.bump, bumpScale: 0.5, roughness: 0.9 }, 2), 0.55);
  {
    const W = [], G = [];
    const bx = (arr, w, y0, y1, r = 0.03) => { const g = new RoundedBoxGeometry(w, y1 - y0, w, 2, r); g.translate(0, (y0 + y1) / 2, 0); arr.push(g); };
    const lat = (arr, pts, y, seg = 20) => { const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg); g.translate(0, y, 0); arr.push(g); };
    bx(W, 2.4, 0, 0.32); bx(W, 2.06, 0.32, 0.62); bx(W, 1.76, 0.62, 0.9);
    lat(W, [[0.001, 0], [0.88, 0], [0.9, 0.07], [0.8, 0.12], [0.86, 0.38], [0.82, 0.7], [0.64, 0.96], [0.38, 1.1], [0.001, 1.13]], 0.9);
    bx(W, 0.66, 2.0, 2.32, 0.02); bx(G, 0.78, 2.32, 2.4, 0.015);
    const sp = [[0.001, 0]];
    for (let i = 0; i < 13; i++) { const r = 0.3 - i * 0.016, y = i * 0.082; sp.push([r, y + 0.005], [r - 0.035, y + 0.06], [r - 0.02, y + 0.082]); }
    sp.push([0.08, 1.07], [0.36, 1.1], [0.33, 1.15], [0.06, 1.17], [0.05, 1.27], [0.11, 1.3], [0.05, 1.35], [0.015, 1.5], [0.001, 1.52]);
    lat(G, sp, 2.4, 14);
    ctype('chorten', [unit(whiteMat, W), unit(M.gold, G)], 2.4, 3.92, 2.4, '#ece8de');
  }
  // a pilgrims' tent: cream canvas walls with a blue band, a ridge roof, a maroon door flap under a blue knot, poles
  // at the gables and guy ropes; it burns
  const tentMat = snowCap(std({ vertexColors: true, roughness: 0.95 }, 1), 0.9);
  {
    const parts = [], W = [];
    const col = (g, hex) => {
      g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); g.computeVertexNormals();
      const c = C(hex), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(g);
    };
    const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    col(box(3.4, 0.46, 2.6, 0, 0.39, 0), '#e6dcc6'); col(box(3.42, 0.16, 2.62, 0, 0.08, 0), '#2a4a8a');
    const sh = new THREE.Shape(); sh.moveTo(-1.4, 0); sh.lineTo(1.4, 0); sh.lineTo(0, 1.72); sh.lineTo(-1.4, 0);
    const roof = new THREE.ExtrudeGeometry(sh, { depth: 3.56, bevelEnabled: false, curveSegments: 1 }); roof.translate(0, 0, -1.78); roof.rotateY(PI / 2); roof.translate(0, 0.6, 0);
    col(roof, '#ece4d0'); col(box(3.62, 0.09, 0.2, 0, 2.31, 0), '#2a4a8a');
    for (const s of [-1, 1]) col(box(3.5, 0.07, 0.05, 0, 0.66, s * 1.39), '#2a4a8a');                     // blue edging along the eaves
    col(box(0.02, 1.15, 0.86, 1.8, 0.66, 0), '#6a1a18');
    { const g = box(0.02, 0.3, 0.3, 0, 0, 0); g.rotateX(PI / 4); g.translate(1.8, 1.55, 0); col(g, '#2a4a8a'); }
    const tg = mergeGeometries(parts);
    for (const s of [-1, 1]) {
      W.push(rodGeo(s * 1.86, 0, 0, s * 1.86, 2.75, 0, 0.045, 6));
      for (const z of [-0.95, 0.95]) W.push(rodGeo(s * 1.86, 2.6, 0, s * 2.75, 0.02, z, 0.012, 3));
    }
    W.push(rodGeo(-1.86, 2.36, 0, 1.86, 2.36, 0, 0.035, 6));
    ctype('tent', [[tg, tentMat], unit(M.wood, W)], 3.75, 2.75, 2.62, '#e6dcc6', { burns: true, fy: 1.2, fs: 1.5 });
  }
  // a darchog: a tall pole with the five colours stacked down it, each flag waving free; it burns
  const iflagMat = new THREE.MeshStandardMaterial({ map: T.cloth.map, side: THREE.DoubleSide, roughness: 0.9 }); sway(iflagMat, 'icloth');
  {
    const W = [rodGeo(0, 0, 0, 0, 5.4, 0, 0.075, 7, 0.05), new THREE.SphereGeometry(0.1, 8, 6).translate(0, 5.46, 0)];
    const pos = [], uv = [], sw = [], ph = [], idx = []; let v0 = 0;
    for (let f = 0; f < 5; f++) {
      const top = 5.15 - f * 0.62, cu = f / 6, seg = 4;
      for (let j = 0; j <= seg; j++) for (let k = 0; k <= 1; k++) { const t = j / seg; pos.push(0.06 + t * 0.62, top - k * 0.56, 0); uv.push(cu + 0.01 + t * (1 / 6 - 0.02), k); sw.push(t * 0.9); ph.push(f * 0.7 + t * 1.3); }
      for (let j = 0; j < seg; j++) { const a = v0 + j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      v0 += (seg + 1) * 2;
    }
    ctype('pole', [unit(M.wood, W), [clothGeo(pos, uv, sw, ph, idx), iflagMat]], 0.8, 5.56, 0.3, '#6a4a34', { burns: true, fy: 3.6, fs: 0.8 });
  }
  // a pillar of ice (the cave mouth and the frozen fall), a row of seracs (the court), a standing stone (the kora)
  {
    // a pillar of ice: three shards grown from one root, each leaning its own way, with a spike of clear ice at its tip
    const G = [];
    for (const [x, z, h, w, tx, tz, sd] of [[-0.1, 0, 2.7, 0.52, 0.04, 0.07, 3.3], [0.24, 0.08, 1.9, 0.4, -0.18, -0.05, 5.1], [-0.08, -0.2, 1.4, 0.36, 0.06, 0.22, 7.9]]) {
      const g = cragGeo(-w / 2, w / 2, 0, h, -w * 0.45, w * 0.45, 0.09, sd, 0.4, 0.06), c = new THREE.ConeGeometry(w * 0.42, h * 0.38, 6).translate(0, h + h * 0.17, 0);
      for (const q of [g, c]) { q.rotateZ(tx); q.rotateX(tz); q.translate(x, 0, z); G.push(q); }
    }
    ctype('ice', [unit(M.ice, G)], 1.0, 3.4, 0.8, '#a6cce8');
  }
  {
    const G = [], Rr = rng(77);
    for (let k = 0; k < 5; k++) {
      const a0 = -0.5 + k / 5, a1 = a0 + 0.2, hh = 0.72 + Rr() * 0.28, ins = Rr() * 0.12;
      G.push(cragGeo(a0, a1, 0, hh, -0.5 + ins, 0.5 - ins * 0.5, 0.05, k * 1.7, 0.3, 0.04));
      if (Rr() < 0.5) G.push(new THREE.ConeGeometry(0.06, 0.25, 5).translate((a0 + a1) / 2, hh + 0.1, 0));
    }
    ctype('serac', [unit(M.ice, G)], 1, 1.1, 1, '#a6cce8');
  }
  ctype('stone', [unit(M.rock, [cragGeo(-0.4, 0.4, 0, 2.5, -0.24, 0.24, 0.1, 2.2, 9, 0.16)])], 0.85, 2.55, 0.5, '#8a8f98');
  const _cq = new THREE.Quaternion(), _cq2 = new THREE.Quaternion(), _cv = new THREE.Vector3(), _cs = new THREE.Vector3(), _cm = new THREE.Matrix4(), _cc = new THREE.Color(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  function syncCustom(force) {
    for (const c of CUST) {
      const p = c.p, key = p.broken ? -2 : p.stage * 64 + p.dq * 4 + (p.burning > 0 ? 2 : 0) + (p.charred ? 1 : 0);
      if (key === c.key && !force) continue;
      c.key = key;
      if (p.broken) _cm.copy(ZERO);
      else {
        const a = p.dq * TAU / 16;
        _cq.setFromAxisAngle(_cv.set(Math.sin(a), 0, -Math.cos(a)), [0, 0.03, 0.075, 0][p.stage]); _cq2.setFromAxisAngle(_cv.set(0, 1, 0), c.yaw); _cq.multiply(_cq2);
        _cm.compose(_cv.set(c.x, c.y, c.z), _cq, _cs.set(c.sx, c.sy, c.sz));
      }
      const k = (p.charred ? 0.22 : 1) * [1, 0.84, 0.68, 0.6][p.stage];
      for (const im of c.t.ims) { im.setMatrixAt(c.i, _cm); im.setColorAt(c.i, _cc.setRGB(k, k, k)); im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
      if (c.f >= 0) F.set(c.f, p.burning > 0 && !p.broken ? 1.1 : 0);
    }
  }
  function buildCustom() {
    for (const t of Object.values(CT)) {
      if (!t.items.length) continue;
      t.ims = t.parts.map(([g, mat]) => { const im = new THREE.InstancedMesh(g, mat, t.items.length); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); propG.add(im); return im; });
    }
    syncCustom(true);
  }
  // prayer-wheel galleries: a dry-stone back wall, posts and a slate roof, a row of drums that turn (clockwise from
  // above, the way pilgrims turn them as they walk past)
  const wheels = [];
  function gallery(a0, a1, c, face, alongX, y = 0) {
    const L = a1 - a0, n = Math.floor((L - 0.3) / 0.62), P = (a, d) => alongX ? [a, c + face * d] : [c + face * d, a];
    const box = (aa, ab, da, db) => { const [x0, z0] = P(aa, da), [x1, z1] = P(ab, db); return [Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1)]; };
    { const [x0, x1, z0, z1] = box(a0, a1, -0.2, 0.08); vbox(M.wall, x0, x1, y, y + 1.6, z0, z1, 0.04); }
    { const [x0, x1, z0, z1] = box(a0 - 0.18, a1 + 0.18, -0.38, 1.0), [u0, u1, w0, w1] = box(a0 - 0.1, a1 + 0.1, 0.2, 0.42); frustum(M.slate, y + 2.05, y + 2.36, [x0, x1, z0, z1], [u0, u1, w0, w1]); }
    const m = Math.max(2, Math.round(L / 1.6));
    for (let k = 0; k <= m; k++) { const [px, pz] = P(a0 + 0.08 + k * (L - 0.16) / m, 0.82); rod(M.wood, px, y, pz, px, y + 2.06, pz, 0.06, 6); }
    for (const [hy, d] of [[0.46, 0.45], [1.1, 0.45], [2.0, 0.82]]) { const [x0, z0] = P(a0, d), [x1, z1] = P(a1, d); rod(M.wood, x0, y + hy, z0, x1, y + hy, z1, 0.035, 5); }
    for (let k = 0; k < n; k++) { const [wx, wz] = P(a0 + (L - (n - 1) * 0.62) / 2 + k * 0.62, 0.45); wheels.push([wx, y + 0.78, wz, R() * TAU]); }
    const [x0, x1, z0, z1] = box(a0, a1, -0.2, 0.92); cbox(x0, x1, y, y + 2.36, z0, z1);
  }
  // a hearth: a ring of stones round embers, a few logs, a real fire (a brazier a shot can pass through)
  function hearth(x, z, y = 0, size = 1.25) {
    cbox(x - 0.8, x + 0.8, y, y + 0.28, z - 0.8, z + 0.8);
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU, g = new THREE.DodecahedronGeometry(0.22, 0); xf(g, x + Math.cos(a) * 0.62, y + 0.1, z + Math.sin(a) * 0.62, R() * 3, R(), R(), 1.2, 0.72, 1); add(M.rock, g); }
    vplane(M.ember, x - 0.5, x + 0.5, z - 0.5, z + 0.5, y + 0.12);
    for (let k = 0; k < 4; k++) rod(M.wood, x + Math.cos(k * 1.6) * 0.48, y + 0.15, z + Math.sin(k * 1.6) * 0.48, x - Math.cos(k * 1.6) * 0.08, y + 0.4, z - Math.sin(k * 1.6) * 0.08, 0.055, 5);
    braziers.push({ x, y: y + 0.9, z, r: 0.8 });
    return fire(x, y + 0.12, z, size, 'brazier');
  }

  // ---------- the ground: snow field, frozen lake, rock rim ----------
  const SLAB = -8;
  const ICE_Y = -0.2, LEAD_Y = -0.4;
  const floors = [
    [-24, 24, -22, -6], [-24, 24, 6, 22], [-24, -7, -6, 6], [7, 24, -6, 6],              // the snow field round the lake
    [-24, -14, -32, -22], [14, 24, -32, -22], [-24, -10, 22, 32], [10, 24, 22, 32],        // the corners beside the shrine platform and the shelf
  ];
  // round 4: the districts beyond the crevasse (x +-24..26.2) and the four rock bridges over it
  const EX0 = 26.2, EX1 = 46.5, NZ = -42, RY = 3.0;            // district inner / outer edge, their north edge, the ridge shelf
  const POOL = [39, 45, 26, 30.8];                              // the frozen pool under the fall (ice at ICE_Y, a kerb round it)
  floors.push([EX0, EX1, NZ, 25.5], [EX0, POOL[0] - 0.5, 25.5, 32], [POOL[1] + 0.5, EX1, 25.5, 32],       // east: kora field, ice cave forecourt
    [-EX1, -EX0, -20, 32]);                                                                               // west: the pilgrim camp
  const BRIDGES = [[-12, -8], [10, 14]];
  for (const s of [-1, 1]) for (const [z0, z1] of BRIDGES) floors.push(s > 0 ? [23.9, 26.3, z0, z1] : [-26.3, -23.9, z0, z1]);
  for (const [x0, x1, z0, z1] of floors) { cbox(x0, x1, SLAB, 0, z0, z1); vplane(M.snow, x0, x1, z0, z1, 0); }
  cbox(-EX1, -EX0, SLAB, RY, NZ, -20); vplane(M.snow, -EX1, -EX0, NZ, -20, RY);                          // the ridge shelf (north-west)
  // under the districts: the mesa falling away into the cloud (as under the court), the ridge its own block above it
  crag(M.cliff, EX0 + 0.02, EX1 - 0.02, -70, -0.35, NZ + 0.02, 31.98, -1.4, 6.1, 2.5, 1);
  crag(M.cliff, -EX1 + 0.02, -EX0 - 0.02, -70, -0.35, -19.98, 31.98, -1.4, 4.7, 2.5, 1);
  crag(M.cliff, -EX1 + 0.02, -EX0 - 0.02, -70, RY - 0.35, NZ + 0.02, -20.02, -1.1, 8.3, 2.5, 1);
  // the ridge's face toward the camp: weathered rock bulging out to (never past) the shelf's edge, under the snow cornice
  for (let x = -EX1 + 0.3; x < -EX0 - 0.5;) { const x1 = Math.min(-EX0 - 0.3, x + 2.4 + R() * 2.2); crag(M.rock, x, x1, -0.4, RY - 0.36, -21.6 - R() * 0.8, -20.36, 0.34, x * 1.3, 1.1, 0.5); x = x1 - 0.2; }
  // the bridges: slabs of rock left standing over the crevasse, thin underneath
  for (const s of [-1, 1]) for (const [z0, z1] of BRIDGES) crag(M.cliff, s > 0 ? 23.92 : -26.28, s > 0 ? 26.28 : -23.92, -5.5, -0.35, z0 + 0.02, z1 - 0.02, -0.5, z0 * s, 1.2, 0.6);
  // the lake: ice everywhere but an open lead of black water where the spring comes in under the shrine
  cbox(-7, 7, SLAB, ICE_Y, -4.6, 6); cbox(-7, -2.5, SLAB, ICE_Y, -6, -4.6); cbox(2.5, 7, SLAB, ICE_Y, -6, -4.6);
  cbox(-2.5, 2.5, SLAB, LEAD_Y, -6, -4.6);
  vbox(M.cave, -7, 7, SLAB, LEAD_Y - 0.02, -6, 6);
  // rim: flat stones laid round the shore (a 0.16 kerb), boulders heaped on it here and there; open toward the lead's spring
  const kerbY = 0.16;
  for (const [x0, x1, z0, z1] of [[-7.6, 7.6, 6, 6.6], [-7.6, -2.5, -6.6, -6], [2.5, 7.6, -6.6, -6], [-7.6, -7, -6, 6], [7, 7.6, -6, 6]]) {
    cbox(x0, x1, 0, kerbY, z0, z1);
    const along = x1 - x0 > z1 - z0, L = along ? x1 - x0 : z1 - z0, n = Math.round(L / 0.62);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n - 0.012, a0 = (along ? x0 : z0) + L * t0, a1 = (along ? x0 : z0) + L * t1;
      if (along) crag(M.rock, a0, a1, ICE_Y - 0.05, kerbY - 0.03, z0, z1, 0.03, i * 3.1, 9, 0.06); else crag(M.rock, x0, x1, ICE_Y - 0.05, kerbY - 0.03, a0, a1, 0.03, i * 2.3, 9, 0.06);
    }
  }
  // the lead's north bank: a face of rock under the snow where the spring comes in
  vbox(M.rock, -2.5, 2.5, LEAD_Y - 0.05, -0.01, -6.15, -6);
  // the mesa under it all: rock falling away into the cloud on the open sides
  crag(M.cliff, -23.98, 23.98, -70, -0.35, -31.98, 31.98, -1.4, 5.5, 2.5, 1);

  // ---------- the shrine platform (north, y 2.5) ----------
  const PY = 2.5;
  cbox(-14, 14, SLAB, PY, -32, -22); vbox(M.wall, -14, 14, SLAB, PY - 0.02, -32, -22); vplane(M.snow, -14, 14, -32, -22, PY);
  vbox(M.ashlar, -14.1, 14.1, PY - 0.22, PY + 0.02, -22.12, -21.92, 0.03);                      // a lip of dressed stone
  // stairs: 10 steps of 0.25 x 0.5 (each a box running back under the landing)
  function stair(x0, x1, zFoot, dir, n, rise, run = 0.5, mat = M.wall) {
    for (let i = 0; i < n; i++) {
      const za = zFoot + dir * run * i, zb = za + dir * run, top = rise * (i + 1);
      vbox(mat, x0, x1, 0, top, Math.min(za, zb), Math.max(za, zb), 0.03); cbox(x0, x1, 0, top, Math.min(za, zb), Math.max(za, zb));
    }
  }
  stair(-2.2, 2.2, -17, -1, 10, 0.25); stair(-13.2, -10.6, -17, -1, 10, 0.25); stair(10.6, 13.2, -17, -1, 10, 0.25);
  // the front parapet, a low dry-stone wall with capstones and lamps, open at the three stairs
  function lowWall(x0, x1, z0, z1, y = 0, h = 0.95, lamps = true) {
    vbox(M.wall, x0, x1, y, y + h - 0.12, z0, z1, 0.05);
    vbox(M.ashlar, x0 - 0.05, x1 + 0.05, y + h - 0.12, y + h, z0 - 0.05, z1 + 0.05, 0.04);
    cbox(x0, x1, y, y + h, z0, z1);
    if (lamps) { const ax = x1 - x0 > z1 - z0, L = ax ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(L / 1.6)); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; diya(ax ? x0 + L * t : (x0 + x1) / 2, y + h, ax ? (z0 + z1) / 2 : z0 + L * t, 1.1); } }
  }
  lowWall(-10.6, -2.6, -22.4, -22.05, PY); lowWall(2.6, 10.6, -22.4, -22.05, PY); lowWall(-14, -13.2, -22.4, -22.05, PY, 0.95, false); lowWall(13.2, 14, -22.4, -22.05, PY, 0.95, false);
  lowWall(-14, 14, -32, -31.6, PY, 1.0);                                                         // the back parapet over the gulf
  // butter-lamp stands (destructible, they topple): a stone post with lamp rings and a brass bowl burning on top.
  // The flame goes out when the bowl is knocked off (stage 2) and comes back with the round.
  const lamps = [];
  function lampStand(x, y, z, s = 0.8, yaw = 0) {
    const p = D.add({ kind: 'lamp', x, y, z, s, yaw });
    lamps.push({ p, f: fire(x, y + 3.08 * s, z, 0.85 * s, 'torch'), e: FL[FL.length - 1] });
    return p;
  }
  for (const sx of [-1, 1]) lampStand(sx * 3.3, 0, -16.4, 0.75);          // at the foot of the main stair

  // the shrine: a stepped plinth, a stone cella with a dark doorway facing the court, a pyramidal slate roof, finial
  const SZ = -28.4;
  {
    sbox(M.ashlar, -2.8, 2.8, PY, PY + 0.35, SZ - 2.8, SZ + 2.8, 0.05);
    sbox(M.ashlar, -2.35, 2.35, PY + 0.35, PY + 0.7, SZ - 2.35, SZ + 2.35, 0.05);
    const y0 = PY + 0.7, y1 = y0 + 2.5;
    vbox(M.ashlar, -1.85, 1.85, y0, y1, SZ - 1.85, SZ + 1.85, 0.04); cbox(-1.85, 1.85, y0, y1, SZ - 1.85, SZ + 1.85);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) vbox(M.ashlar, sx * 1.85 - 0.2, sx * 1.85 + 0.2, y0, y1, SZ + sz * 1.85 - 0.2, SZ + sz * 1.85 + 0.2, 0.05);   // corner pilasters
    vbox(M.ashlar, -2.1, 2.1, y1, y1 + 0.28, SZ - 2.1, SZ + 2.1, 0.05); cbox(-2.1, 2.1, y1, y1 + 0.28, SZ - 2.1, SZ + 2.1);
    // doorway with a carved frame, a vermilion-washed lintel and a garland of lamps on the threshold
    vbox(M.shadow, -0.62, 0.62, y0, y0 + 1.75, SZ + 1.86, SZ + 1.88);
    vbox(M.ashlar, -0.9, -0.62, y0, y0 + 1.95, SZ + 1.84, SZ + 1.98, 0.03); vbox(M.ashlar, 0.62, 0.9, y0, y0 + 1.95, SZ + 1.84, SZ + 1.98, 0.03);
    vbox(M.vermilion, -0.95, 0.95, y0 + 1.75, y0 + 2.05, SZ + 1.84, SZ + 2.0, 0.03);
    vbox(M.gold, -0.16, 0.16, y0 + 2.08, y0 + 2.36, SZ + 1.86, SZ + 1.92);
    for (let k = 0; k < 7; k++) diya(-0.75 + k * 0.25, PY + 0.7, SZ + 2.15, 0.9);
    // the roof: four stepped tiers of slate, a ribbed stone crown, a gilt kalasha and the saffron flag
    let y = y1 + 0.28;
    [[2.25, 0.5], [1.75, 0.45], [1.25, 0.42], [0.8, 0.38]].forEach(([h, t]) => {
      frustum(M.slate, y, y + t, sq(0, SZ, h), sq(0, SZ, h * 0.8)); cbox(-h, h, y, y + t, SZ - h, SZ + h); y += t;
    });
    lathe(M.ashlar, [[0.001, 0], [0.7, 0], [0.78, 0.15], [0.6, 0.3], [0.2, 0.36], [0.001, 0.36]], 0, y, SZ, 18); cbox(-0.7, 0.7, y, y + 0.36, SZ - 0.7, SZ + 0.7);
    y += 0.36;
    lathe(M.gold, [[0.001, 0], [0.2, 0], [0.3, 0.14], [0.22, 0.3], [0.1, 0.36], [0.14, 0.42], [0.04, 0.5], [0.02, 0.7], [0.001, 0.72]], 0, y, SZ, 12);
    flagpole(0.28, y, SZ, 2.2, 5);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bell(sx * 2.15, y1 + 0.25, SZ + sz * 2.15, 0.2, 0.12);
    // brass standing lamps either side of the door
    for (const sx of [-1, 1]) {
      const x = sx * 1.35, z = SZ + 2.15, h = 1.25, yb = PY + 0.7;
      lathe(M.gold, [[0.001, 0], [0.2, 0], [0.22, 0.05], [0.15, 0.12], [0.05, 0.2], [0.04, h - 0.2], [0.24, h - 0.1], [0.26, h - 0.06], [0.05, h - 0.04], [0.02, h + 0.2], [0.001, h + 0.22]], x, yb, z, 12);
      for (let k = 0; k < 5; k++) diya(x + Math.cos(k / 5 * TAU) * 0.2, yb + h - 0.06, z + Math.sin(k / 5 * TAU) * 0.2, 0.75);
      cbox(x - 0.22, x + 0.22, yb, yb + h + 0.2, z - 0.22, z + 0.22);
    }
  }
  // the great trishul in a stone socket, a damaru tied below the prongs, red cloth fluttering from it
  {
    const x = -5.2, z = -25.2, yb = PY;
    sbox(M.ashlar, x - 0.6, x + 0.6, yb, yb + 0.4, z - 0.6, z + 0.6, 0.06);
    sbox(M.ashlar, x - 0.35, x + 0.35, yb + 0.4, yb + 0.85, z - 0.35, z + 0.35, 0.05);
    const top = yb + 6.4;
    rod(M.iron, x, yb + 0.85, z, x, top, z, 0.075, 8); cbox(x - 0.11, x + 0.11, yb + 0.85, top, z - 0.11, z + 0.11);
    lathe(M.iron, [[0.001, 0], [0.1, 0], [0.14, 0.08], [0.1, 0.16], [0.001, 0.16]], x, top - 0.1, z, 10);
    // prongs: the middle one straight, the outer ones sweeping out and up, each a leaf-shaped blade
    const blade = (bx, by, len, w) => { const g = new THREE.SphereGeometry(1, 8, 6); g.scale(w, len, 0.05); xf(g, x + bx, by + len * 0.8, z); add(M.iron, g); };
    rod(M.iron, x, top, z, x, top + 0.9, z, 0.055, 6); blade(0, top + 0.6, 0.55, 0.13);
    for (const s of [-1, 1]) {
      const pts = [[0, top], [0.35, top + 0.08], [0.62, top + 0.32], [0.7, top + 0.75]];
      for (let i = 0; i + 1 < pts.length; i++) rod(M.iron, x + s * pts[i][0], pts[i][1], z, x + s * pts[i + 1][0], pts[i + 1][1], z, 0.05, 6);
      blade(s * 0.7, top + 0.5, 0.45, 0.11);
    }
    rod(M.iron, x - 0.42, top + 0.02, z, x + 0.42, top + 0.02, z, 0.06, 6);
    cbox(x - 0.85, x + 0.85, top - 0.1, top + 1.75, z - 0.14, z + 0.14);
    // vermilion bands on the shaft, the damaru and the cloth
    for (const yy of [yb + 1.3, yb + 1.45, top - 0.6]) { const g = new THREE.CylinderGeometry(0.085, 0.085, 0.06, 10); g.translate(x, yy, z); add(M.vermilion, g); }
    for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(s > 0 ? 0.13 : 0.04, s > 0 ? 0.04 : 0.13, 0.16, 10); g.translate(x + 0.24, top - 0.42 + s * 0.08, z + 0.04); add(M.wood, g); }
    rod(M.rope, x + 0.08, top - 0.3, z, x + 0.24, top - 0.42, z + 0.04, 0.01, 3);
    pennant(x + 0.09, top - 0.55, z, 1.1, 0.42, 2);
  }
  // the bell under a deodar-wood frame
  {
    const x = 5.4, z = -25.0;
    for (const sx of [-1, 1]) { sbox(M.ashlar, x + sx * 1.05 - 0.28, x + sx * 1.05 + 0.28, PY, PY + 0.3, z - 0.28, z + 0.28, 0.04); sbox(M.wood, x + sx * 1.05 - 0.13, x + sx * 1.05 + 0.13, PY + 0.3, PY + 3.4, z - 0.13, z + 0.13, 0.03); }
    sbox(M.wood, x - 1.45, x + 1.45, PY + 3.4, PY + 3.7, z - 0.18, z + 0.18, 0.04);
    frustum(M.slate, PY + 3.7, PY + 4.1, [x - 1.75, x + 1.75, z - 0.6, z + 0.6], [x - 1.4, x + 1.4, z - 0.12, z + 0.12]); cbox(x - 1.75, x + 1.75, PY + 3.7, PY + 4.1, z - 0.6, z + 0.6);
    bell(x, PY + 3.4, z, 1.05, 0.03); cdisc(x, z, PY + 2.35, PY + 3.4, 0.5);
    rod(M.rope, x, PY + 2.45, z, x + 0.05, PY + 1.3, z, 0.02, 4);
  }
  // the dhuni: the ascetics' fire, a ring of blackened stones round a bed of embers (the brazier a shot can pass through)
  const braziers = [];
  let dhuniF = -1, shelfF = -1;
  const DH = [0, -24.6];
  {
    const [x, z] = DH;
    cbox(x - 0.95, x + 0.95, PY, PY + 0.3, z - 0.95, z + 0.95);
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU, g = new THREE.DodecahedronGeometry(0.24, 0); xf(g, x + Math.cos(a) * 0.72, PY + 0.12, z + Math.sin(a) * 0.72, R() * 3, R(), R(), 1.2, 0.75, 1); add(M.rock, g); }
    vplane(M.ember, x - 0.62, x + 0.62, z - 0.62, z + 0.62, PY + 0.15);
    for (let k = 0; k < 4; k++) rod(M.wood, x + Math.cos(k * 1.6) * 0.55, PY + 0.17, z + Math.sin(k * 1.6) * 0.55, x - Math.cos(k * 1.6) * 0.1, PY + 0.45, z - Math.sin(k * 1.6) * 0.1, 0.06, 5);
    braziers.push({ x, y: PY + 1.1, z, r: 1.0 });
    dhuniF = fire(x, PY + 0.14, z, 1.6, 'brazier');      // sized to its 1.4 m ring of stones
  }
  // flag poles at the platform corners, the prayer flags fanned from the shrine's finial to them
  const poleTop = [];
  for (const [x, z] of [[-13.5, -22.7], [13.5, -22.7], [-13.5, -31.2], [13.5, -31.2]]) {
    sbox(M.wood, x - 0.12, x + 0.12, PY, PY + 6.0, z - 0.12, z + 0.12); vbox(M.ashlar, x - 0.3, x + 0.3, PY, PY + 0.35, z - 0.3, z + 0.3, 0.05);
    const g = new THREE.SphereGeometry(0.1, 8, 6); xf(g, x, PY + 6.05, z); add(M.gold, g);
    poleTop.push([x, PY + 5.9, z]);
  }
  for (const [x, y, z] of poleTop) flagLine(0, PY + 6.9, SZ, x, y, z, 0.9);
  flagLine(-13.5, PY + 5.6, -22.7, 13.5, PY + 5.6, -22.7, 1.6);
  flagLine(-13.5, PY + 5.6, -31.2, -13.5, PY + 5.6, -22.7, 0.5); flagLine(13.5, PY + 5.6, -31.2, 13.5, PY + 5.6, -22.7, 0.5);

  // crags at the north corners framing the gulf (solid)
  crag(M.rock, 18.2, 24, 0, 6.5, -32, -28.4, 0.4, 1.1, 1.2, 0.5); crag(M.rock, 15.2, 18.2, 0, 3.4, -32, -30.2, 0.3, 2.3, 1.2, 0.4);
  crag(M.rock, -24, -18.6, 0, 7.4, -32, -28.8, 0.4, 3.7, 1.2, 0.5); crag(M.rock, -18.6, -15.6, 0, 2.6, -32, -30.6, 0.3, 4.1, 1.2, 0.4);
  // the crags bulge up to 0.45 m past their faces: the court-facing (south) faces are grown 0.25 so a body stops at the stone, not inside it (the 1.2 m gulf by the platform is left as it is)
  for (const [x0, x1, y1, z0, z1] of [[18.2, 24, 6.5, -32, -28.4], [15.2, 18.2, 3.4, -32, -30.2], [-24, -18.6, 7.4, -32, -28.8], [-18.6, -15.6, 2.6, -32, -30.6]]) cbox(x0, x1, 0, y1, z0, z1 + 0.25);

  // ---------- the south shelf (y 1.6) and the cliff with its cave ----------
  const SY = 1.6;
  cbox(-10, 10, SLAB, SY, 22, 32); vbox(M.wall, -10, 10, SLAB, SY - 0.02, 22, 32); vplane(M.snow, -10, 10, 22, 32, SY);
  stair(-10, -7.2, 18, 1, 8, 0.2); stair(7.2, 10, 18, 1, 8, 0.2);
  lowWall(-7.2, 7.2, 22.05, 22.4, SY, 0.9);
  // the cliff: three blocks round the cave mouth (x -2.2..2.2, y 1.6..4.6, 3.5 m deep), solid to 30 m
  const CL = 30;
  crag(M.cliff, -26, -2.6, -40, CL, 32.45, 43, 0.95, 7.3, 1.6, 0.6);      // set back so the bulges land on the collider face cbox(-26, -2.2, -40, CL, 32, 43);
  crag(M.cliff, 2.6, 26, -40, CL, 32.45, 43, 0.95, 8.9, 1.6, 0.6); cbox(2.2, 26, -40, CL, 32, 43);
  crag(M.cliff, -2.6, 2.6, SY + 3.0, CL, 32.2, 43, 0.4, 9.7, 1.2, 0.3); cbox(-2.2, 2.2, SY + 3.0, CL, 32, 43);
  crag(M.cave, -2.2, 2.2, SY, SY + 3.0, 35.5, 43, 0.2, 3.3, 0.8, 0.2); cbox(-2.2, 2.2, SY, SY + 3.0, 35.5, 43);
  cbox(-2.2, 2.2, SLAB, SY, 32, 35.5); vplane(M.cave, -2.2, 2.2, 32, 35.5, SY);
  // buttresses breaking up the cliff foot (solid)
  for (const [x, w, d, h] of [[-21, 2.6, 2.2, 9], [-14.6, 2.2, 1.6, 5.5], [-6.4, 2.4, 1.4, 7], [6.8, 2.0, 1.4, 6], [14.2, 2.6, 2.0, 8], [21.4, 2.4, 2.4, 10]]) {
    const y0 = Math.abs(x) < 10 ? SY : 0;
    crag(M.rock, x - w / 2, x + w / 2, y0, y0 + h, 32 - d, 32, 0.35, x * 0.7, 1.1, 0.5); cbox(x - w / 2, x + w / 2, y0, y0 + h, 32 - d, 32);
  }
  // the cliff foot stepped in and out by blocks of rock of every depth and height (each solid), so the 30 m wall reads
  // as a broken mountain face and not a slab; shallow behind the shelf, clear of the cave mouth
  for (let x = -26; x < 26;) {
    const w = 2.4 + R() * 2.6, x1 = Math.min(26, x + w);
    if (x1 > -3.4 && x < 3.4) { x = 3.4; continue; }
    const mid = Math.abs((x + x1) / 2) < 10.5, d = mid ? 0.5 + R() * 0.9 : 0.8 + R() * 1.6, y0 = mid ? SY : 0, top = 10 + R() * 18;
    crag(M.cliff, x, x1, y0, top, 32 - d, 33, 0.4, x * 1.7 + 2, 1.3, 0.7); cbox(x, x1, y0, top, 32 - d, 33);
    if (x1 >= 26) break;
    x = x1 - 0.3;
  }
  // ribs of rock standing out of the cliff face, so it reads as a mountain wall and not a slab
  for (const [x, r, h] of [[-23, 2.4, 24], [-17.5, 2.0, 30], [-11.5, 2.3, 22], [-6.2, 1.8, 27], [5.8, 1.9, 25], [11, 2.4, 31], [16.8, 2.0, 21], [22.6, 2.5, 28]]) { add(M.cliff, spire(x, 33.3, r, 2.1, h, -12, x * 0.9 + 4, 2.4)); cbox(x - r * 0.55, x + r * 0.55, 0, h - 4, 31.7, 32); }
  // crags and summits along the top of the cliff (out of reach)
  for (let i = 0; i < 9; i++) { const x = -24 + i * 6 + (R() - 0.5) * 3, r = 4 + R() * 3; add(M.cliff, spire(x, 47 + R() * 4, r, r * 0.8, CL + 8 + R() * 18, CL - 2, i * 3.3, 2.2)); }
  // the cave fire: a few stones and embers just inside the mouth (the second brazier)
  {
    const x = 0, z = 33.7;
    cbox(x - 0.7, x + 0.7, SY, SY + 0.25, z - 0.7, z + 0.7);
    for (let k = 0; k < 7; k++) { const a = k / 7 * TAU, g = new THREE.DodecahedronGeometry(0.2, 0); xf(g, x + Math.cos(a) * 0.5, SY + 0.1, z + Math.sin(a) * 0.5, R() * 3, R(), R(), 1.2, 0.7, 1); add(M.rock, g); }
    vplane(M.ember, x - 0.42, x + 0.42, z - 0.42, z + 0.42, SY + 0.12);
    braziers.push({ x, y: SY + 0.9, z, r: 0.75 }); shelfF = fire(x, SY + 0.1, z, 1.0, 'brazier');
    for (const [lx, lz] of [[-1.6, 32.4], [1.6, 32.4], [-1.7, 34.8], [1.7, 34.8]]) diya(lx, SY, lz, 1.2);
  }
  // shelf poles and flags from the cliff to the shelf front
  for (const sx of [-1, 1]) {
    const x = sx * 7.6, z = 22.8;
    sbox(M.wood, x - 0.11, x + 0.11, SY, SY + 5.2, z - 0.11, z + 0.11); vbox(M.ashlar, x - 0.28, x + 0.28, SY, SY + 0.3, z - 0.28, z + 0.28, 0.05);
    const g = new THREE.SphereGeometry(0.09, 8, 6); xf(g, x, SY + 5.25, z); add(M.gold, g);
    flagLine(sx * 3.2, 8.4, 31.7, x, SY + 5.1, z, 0.8);
    flagLine(x, SY + 5.0, z, sx * 23.4, 6.8, 4.5, 2.2);                     // long lines out over the snow field to the edge poles
  }
  flagLine(-3.2, 8.4, 31.7, 3.2, 8.4, 31.7, 0.7);
  flagLine(-7.6, SY + 5.0, 22.8, 7.6, SY + 5.0, 22.8, 1.4);
  for (const sx of [-1, 1]) flagLine(sx * 13.5, PY + 5.5, -22.7, sx * 23.4, 6.8, -4.5, 2.2);

  // ---------- cover on the snow field ----------
  // tall poles at the cliff edges carrying the long flag lines, each with a cairn round its foot
  for (const sx of [-1, 1]) for (const z of [-4.5, 4.5]) {
    const x = sx * 23.4;
    sbox(M.wood, x - 0.1, x + 0.1, 0, 6.9, z - 0.1, z + 0.1);
    const g = new THREE.SphereGeometry(0.09, 8, 6); xf(g, x, 6.95, z); add(M.gold, g);
  }
  // cairns: stacked flat stones, a butter lamp on top of some
  function cairn(x, z, h, r) {
    let y = 0, k = 0;
    while (y < h - 0.05) {
      const t = y / h, rr = r * (1 - t * 0.62) * (0.9 + R() * 0.2), th = 0.14 + R() * 0.1;
      const g = new THREE.DodecahedronGeometry(1, 1); xf(g, x + (R() - 0.5) * 0.06, y + th / 2, z + (R() - 0.5) * 0.06, R() * 3, 0, 0, rr, th / 2 * 1.15, rr * (0.85 + R() * 0.2)); add(M.rock, g);
      y += th * 0.92; k++;
    }
    for (const [a, b] of discRects(r * 0.9, 0.15)) cbox(x - a, x + a, 0, y * 0.55, z - b, z + b);
    for (const [a, b] of discRects(r * 0.55, 0.15)) cbox(x - a, x + a, y * 0.55, y, z - b, z + b);
    return y;
  }
  for (const [x, z, h, r] of [[16.5, 6.5, 1.35, 0.7], [-16.5, -6.5, 1.35, 0.7], [16.5, -6.8, 1.15, 0.65], [-16.5, 6.8, 1.2, 0.65],
    [11.2, 19.2, 1.3, 0.7], [-11.2, -19.4, 1.1, 0.6], [-11.2, 19.2, 1.3, 0.7], [0, 19.0, 1.2, 0.7],
    [23.2, -4.5, 1.0, 0.7], [23.2, 4.5, 1.0, 0.7], [-23.2, -4.5, 1.0, 0.7], [-23.2, 4.5, 1.0, 0.7]]) {
    const top = cairn(x, z, h, r);
    if (Math.abs(x) < 20) diya(x, top, z, 1.3);
  }
  // standing stones: tall weathered slabs, a ring of four on each side of the lake's long axis
  for (const [x, z, w, d, h] of [[21.0, -12.8, 0.9, 0.7, 2.6], [20.6, 13.6, 0.8, 0.8, 2.3], [-21.0, 12.8, 0.9, 0.7, 2.6], [-20.6, -13.6, 0.8, 0.8, 2.3],
    [13.4, -18.4, 1.0, 0.6, 2.0], [-13.4, 18.4, 1.0, 0.6, 2.0], [13.6, 8.4, 0.7, 0.9, 2.2], [-13.6, -8.4, 0.7, 0.9, 2.2], [13.6, -8.2, 0.8, 0.7, 1.9], [-13.6, 8.2, 0.8, 0.7, 1.9]]) {
    crag(M.rock, x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2, 0.12, x + z, 9, 0.18); cbox(x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2);
  }
  // boulders heaped on the lake's shore
  for (const [x0, x1, z0, z1, h] of [[7.7, 9.6, -1.3, 1.3, 1.35], [-9.6, -7.7, -1.3, 1.3, 1.35], [-1.6, 1.6, 6.7, 8.2, 1.2], [5.6, 7.6, -8.3, -6.7, 1.0], [-7.6, -5.6, 6.7, 8.3, 1.0]]) {
    crag(M.rock, x0, x1, 0, h, z0, z1, 0.2, x0 * 1.3 + z0, 9, 0.4); cbox(x0, x1, 0, h, z0, z1);
  }
  // ice walls: rows of blue seracs pushed up by the frost (destructible: they shatter as ice, see the custom props)
  for (const [x0, x1, z0, z1, h] of [[13.6, 14.4, -2.0, 2.0, 1.9], [-14.4, -13.6, -2.0, 2.0, 1.9], [3.4, 6.6, 13.7, 14.4, 1.7], [-6.6, -3.4, 13.7, 14.4, 1.7],
    [3.4, 6.6, -14.4, -13.7, 1.6], [-6.6, -3.4, -14.4, -13.7, 1.6], [17.8, 18.5, 15.0, 18.0, 1.8], [-18.5, -17.8, -18.0, -15.0, 1.8]]) {
    const along = x1 - x0 > z1 - z0;
    custom('serac', (x0 + x1) / 2, 0, (z0 + z1) / 2, along ? 0 : PI / 2, along ? x1 - x0 : z1 - z0, h, along ? z1 - z0 : x1 - x0);
  }

  // mani walls of carved prayer stones across the open quarters (destructible), and two cairns on the north-south way
  // from the shelf stairs to the shrine stairs
  for (const [x, z] of [[11.5, 13], [-11.5, 13], [11.5, -13], [-11.5, -13]]) D.add({ kind: 'wall', x, y: 0, z, s: 0.75 });
  for (const [x, z] of [[0, -11.2], [0, 11.4]]) diya(x, cairn(x, z, 1.25, 0.7), z, 1.3);

  // ---------- the districts (round 4) ----------
  // west: the pilgrim camp (y 0) under the ridge shelf (y 3, north-west); two stairs up the ridge, prayer-wheel galleries
  for (const x0 of [-43.5, -31]) stair(x0, x0 + 2.5, -14, -1, 12, 0.25);
  gallery(-39.4, -33.6, -20.0, 1, true);                       // along the foot of the ridge, between the stairs
  gallery(1.5, 9.5, -45.9, 1, false);                          // along the west edge of the camp
  gallery(-40.5, -34.5, 31.8, -1, true);                       // under the cliff at the back of the camp
  const campFire = hearth(-37, 9);
  // static flag poles (they carry the long lines over the camp and the ridge, so they do not break)
  const tallPole = (x, y, z, h) => { sbox(M.wood, x - 0.1, x + 0.1, y, y + h, z - 0.1, z + 0.1); const g = new THREE.SphereGeometry(0.1, 8, 6); xf(g, x, y + h + 0.06, z); add(M.gold, g); return [x, y + h - 0.1, z]; };
  {
    const r0 = tallPole(-45.6, RY, -21, 6.2), r1 = tallPole(-27.0, RY, -21, 6.2), c0 = tallPole(-37, 0, 13.6, 7.5), r2 = tallPole(-37, RY, -41.2, 5.5);
    flagLine(...r0, ...r1, 1.6); flagLine(...r0, ...c0, 2.6); flagLine(...r1, ...c0, 2.6); flagLine(...c0, -37, 8.6, 31.6, 1.8); flagLine(...r2, ...r0, 1.2); flagLine(...r2, ...r1, 1.2);
    flagLine(...c0, -45.6, 4.2, 5.5, 1.4);
  }
  // east: the chorten terrace (y 1) on the kora field, steps north and south; tall poles at its corners carry flags over it
  const TY = 1.0;
  cbox(31, 41, SLAB, TY, -24, -12); vplane(M.snow, 31, 41, -24, -12, TY); vbox(M.wall, 31, 41, -0.4, TY - 0.02, -24, -12, 0.04);
  vbox(M.ashlar, 30.95, 41.05, TY - 0.14, TY - 0.015, -24.05, -11.95, 0.03);
  stair(33.5, 38.5, -10, -1, 4, 0.25); stair(33.5, 38.5, -26, 1, 4, 0.25);
  {
    const p = [tallPole(31.3, TY, -23.7, 6), tallPole(40.7, TY, -23.7, 6), tallPole(40.7, TY, -12.3, 6), tallPole(31.3, TY, -12.3, 6)];
    flagLine(...p[0], ...p[2], 2.2); flagLine(...p[1], ...p[3], 2.2); flagLine(...p[2], ...p[3], 1.2); flagLine(...p[0], ...p[1], 1.2);
    const e = tallPole(45.6, 0, -2, 6.5); flagLine(...p[2], ...e, 1.8); flagLine(...e, 45.6, 6.0, 18.5, 2.0);
    tallPole(45.6, 0, 18.5, 6.1);
  }
  gallery(30, 35.5, 21.4, -1, true);                           // the kora's prayer wheels, on the way to the ice cave
  // the kora path: flat stones laid round the field, clockwise past everything on it
  {
    const loop = [[28.6, -32], [44.2, -32], [44.2, 18.6], [28.6, 18.6]];
    for (let s = 0; s < 4; s++) {
      const [ax, az] = loop[s], [bx, bz] = loop[(s + 1) % 4], L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / 0.92);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (x > 30.8 && x < 41.2 && z > -26.2 && z < -9.8) continue;
        const w = 0.3 + R() * 0.12, d = 0.26 + R() * 0.12, j = (R() - 0.5) * 0.3, along = Math.abs(bx - ax) > 1;
        crag(M.wall, x - (along ? w : d) + (along ? 0 : j), x + (along ? w : d) + (along ? 0 : j), -0.08, 0.012, z - (along ? d : w) + (along ? j : 0), z + (along ? d : w) + (along ? j : 0), 0.02, i * 0.7 + s, 9, 0.06);
      }
    }
  }
  // the ice cave mouth and the frozen fall, south-east: the cliff opens on a cave (x 32..37.5, 9 m deep, roof 4.6) lined
  // with ice, an ascetic's fire inside; beside it the fall hangs frozen down the cliff onto a frozen pool
  const CX0 = 32, CX1 = 37.5, CZ1 = 41, CH = 4.6;
  cbox(CX0, CX1, SLAB, 0, 32, CZ1); vplane(M.cave, CX0, CX1, 32, CZ1, 0.004);
  for (const [x0, x1] of [[CX0, CX0 + 0.7], [CX1 - 0.7, CX1]]) { crag(M.ice, x0, x1, -0.1, CH, 32.3, CZ1, 0.12, x0, 0.8, 0.1); cbox(x0, x1, 0, CH, 32.3, CZ1); }
  crag(M.ice, CX0 + 0.5, CX1 - 0.5, -0.1, CH, CZ1 - 0.9, CZ1 + 0.4, 0.15, 7.7, 0.8, 0.1);
  for (let i = 0; i < 16; i++) { const x = CX0 + 0.5 + i * (CX1 - CX0 - 1) / 15, h = 0.4 + R() * 0.9, g = new THREE.ConeGeometry(0.07 + R() * 0.08, h, 5); g.rotateX(PI); xf(g, x, CH - h / 2 + 0.05, 32.25 + R() * 0.4); add(M.ice, g); }   // icicles at the lip
  const caveFire = hearth(34.75, 37.8, 0, 1.1);
  // the frozen fall: a sheet of blue ice from the cliff top down to the pool, bulging in frozen cascades, icicle curtains
  {
    const fx0 = 40.4, fx1 = 44.6;
    // lumps of ice poured over each other, narrowing as the fall climbs, deepest in the mound at its foot
    for (let y = 0, k = 0; y < 26; y += 1.5 + R() * 0.6, k++) {
      const hw = 2.3 - y * 0.045, cx = 42.5 + Math.sin(y * 0.4) * 0.35, n = y < 4 ? 3 : 2;
      for (let j = 0; j < n; j++) {
        const w = hw * (0.7 + R() * 0.5), x0 = cx - hw + R() * (hw * 2 - w), z0 = y < 2.5 ? 31.2 : y < 5 ? 31.45 : 31.72;
        crag(M.ice, x0, x0 + w, y - 0.3, y + 2.2 + R() * 1.2, z0, 33.4, 0.3, k * 2.9 + j, 0.7, 0.45);
      }
    }
    cbox(fx0, fx1, 0, 5, 30.9, 32); cbox(fx0, fx1, 5, 26, 31.4, 32);
    // organ pipes: long fluted columns of ice where the water froze as it fell, over the lumps
    for (let i = 0; i < 34; i++) {
      const y = R() * 22, hw = 2.2 - y * 0.045, x = 42.5 + (R() * 2 - 1) * hw, L = 2.5 + R() * 6, r = 0.1 + R() * 0.2;
      const g = new THREE.CylinderGeometry(r, r * 0.5, L, 6, 1); xf(g, x, y + L / 2, (y < 2.5 ? 31.25 : y < 5 ? 31.5 : 31.78) + r, 0, (R() - 0.5) * 0.06, (R() - 0.5) * 0.08); add(M.ice, g);
    }
    for (let i = 0; i < 22; i++) { const x = fx0 + 0.2 + R() * (fx1 - fx0 - 0.4), y = 1.5 + R() * 20, h = 0.6 + R() * 1.6, g = new THREE.ConeGeometry(0.08 + R() * 0.1, h, 5); g.rotateX(PI); xf(g, x, y, 31.55 + R() * 0.2); add(M.ice, g); }
  }
  // the pool's kerb and bed (the ice itself is drawn with the lake)
  {
    const [x0, x1, z0, z1] = POOL;
    cbox(x0, x1, SLAB, ICE_Y, z0, z1); vbox(M.cave, x0, x1, SLAB, ICE_Y - 0.03, z0, z1);
    for (const [a0, a1, b0, b1] of [[x0 - 0.5, x1 + 0.5, z0 - 0.5, z0], [x0 - 0.5, x0, z0, z1], [x1, x1 + 0.5, z0, z1], [x0 - 0.5, x1 + 0.5, z1, 32]]) {
      cbox(a0, a1, 0, kerbY, b0, b1);
      const along = a1 - a0 > b1 - b0, L = along ? a1 - a0 : b1 - b0, n = Math.max(1, Math.round(L / 0.62));
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n - 0.012, c0 = (along ? a0 : b0) + L * t0, c1 = (along ? a0 : b0) + L * t1;
        if (along) crag(M.rock, c0, c1, ICE_Y - 0.05, kerbY - 0.03, b0, b1, 0.03, i * 2.7 + a0, 9, 0.06); else crag(M.rock, a0, a1, ICE_Y - 0.05, kerbY - 0.03, c0, c1, 0.03, i * 1.9 + b0, 9, 0.06);
      }
    }
  }
  // the cliff behind the districts (south), with the cave left open in it, its foot broken up by blocks of rock
  crag(M.cliff, -52, -26, -40, CL, 32.45, 46, 0.95, 3.1, 1.6, 0.6); cbox(-52, -26, -40, CL, 32, 46);
  crag(M.cliff, 26, CX0 - 0.4, -40, CL, 32.45, 46, 0.95, 5.9, 1.6, 0.6); cbox(26, CX0, -40, CL, 32, 46);
  crag(M.cliff, CX1 + 0.4, 52, -40, CL, 32.45, 46, 0.95, 6.6, 1.6, 0.6); cbox(CX1, 52, -40, CL, 32, 46);
  crag(M.cliff, CX0 - 0.4, CX1 + 0.4, CH, CL, 32.2, 46, 0.4, 2.2, 1.2, 0.3); cbox(CX0, CX1, CH, CL, CZ1, 46); cbox(CX0, CX1, CH, CL, 32, CZ1);
  for (const s of [-1, 1]) for (let x = 27; x < 50;) {
    const w = 2.2 + R() * 2.6, x1 = Math.min(50, x + w), top = 9 + R() * 16, d = 0.7 + R() * 1.4;
    const lo = s > 0 ? x : -x1, hi = s > 0 ? x1 : -x;
    if (s > 0 && hi > CX0 - 1.2 && lo < POOL[1] + 0.6) { x = POOL[1] + 0.6; continue; }   // keep the cave mouth and the fall clear
    if (s < 0 && hi > -40.8 && lo < -34.2) { x = 40.8; continue; }                         // and the camp's prayer wheels
    crag(M.cliff, lo, hi, 0, top, 32 - d, 33, 0.4, x * 1.3 + s, 1.3, 0.7); cbox(lo, hi, 0, top, 32 - d, 33);
    if (x1 >= 50) break;
    x = x1 - 0.3;
  }
  for (const [x, r, h] of [[-48.5, 2.4, 24], [-44, 2.6, 26], [-36.5, 2.0, 31], [-29.5, 2.4, 22], [29, 2.2, 28], [31.1, 1.4, 22], [39.0, 1.3, 30], [46.4, 2.2, 29], [50, 2.6, 24]]) { add(M.cliff, spire(x, 33.4, r, 2.1, h, -12, x * 0.9 + 4, 2.4)); cbox(x - r * 0.55, x + r * 0.55, 0, h - 4, 31.7, 32); }
  for (let i = 0; i < 8; i++) { const x = (i < 4 ? -50 : 28) + (i % 4) * 6 + (R() - 0.5) * 3, r = 4 + R() * 3; add(M.cliff, spire(x, 48 + R() * 4, r, r * 0.8, CL + 8 + R() * 18, CL - 2, i * 4.1 + 2, 2.2)); }
  // an offering ledge before the great chorten on the ridge, a row of butter lamps on it
  sbox(M.ashlar, -38.6, -35.4, RY, RY + 0.55, -29.6, -29.0, 0.04);
  for (let k = 0; k < 9; k++) diya(-38.3 + k * 0.33, RY + 0.55, -29.3, 1.0);

  // ---------- the breakable scenery (destruct.js): where the fights are, and cover ----------
  // the court: supply crates and clay butter pots by the stairs and the shelf
  for (const [type, x, y, z] of [
    [1, -7.4, PY, -24.0], [0, -6.4, PY, -23.4], [1, 7.6, PY, -24.0], [0, 8.6, PY, -23.3], [0, 2.55, PY + 0.35, -30.6],
    [1, -4.4, SY, 24.6], [0, -3.5, SY, 23.6], [0, 4.0, SY, 24.0], [1, 5.0, SY, 30.0],
    [1, 15.6, 0, -3.4], [0, 16.4, 0, -2.4], [1, -15.6, 0, 3.4], [0, -16.4, 0, 2.4],
    [2, 19.5, 0, -25.5], [2, -16.8, 0, 23.6], [0, 2.4, 0, 15.6], [0, -2.4, 0, 15.6],
  ]) D.add({ kind: type ? 'crate' : 'jar', x, y, z, yaw: R() * TAU, s: type === 2 ? 1.3 : 1 });
  // deodars (they topple, and burn): the court's, the shelf's and the platform's, then the districts'
  for (const [x, y, z, s] of [[20.5, 0, -18.6, 1.1], [-20.5, 0, 18.6, 1.1], [20.8, 0, 18.4, 1.0], [-20.8, 0, -18.4, 1.0],
    [16.6, 0, -26.0, 1.0], [21.6, 0, -24.4, 0.85], [-16.8, 0, -25.6, 1.05], [-21.8, 0, -24.0, 0.9],
    [14.4, 0, 27.6, 1.0], [19.6, 0, 26.0, 1.15], [-14.6, 0, 27.4, 1.05], [-19.8, 0, 26.2, 1.1],
    [-8.9, SY, 29.6, 0.85], [8.9, SY, 29.6, 0.8], [-11.8, PY, -30.0, 0.8], [11.8, PY, -30.0, 0.75],
    [-44.8, 0, 29.0, 1.05], [-28.0, 0, 29.4, 0.9], [-45.2, 0, -15.6, 0.95], [-27.0, 0, -16.6, 0.8],
    [28.4, 0, 29.2, 0.95], [45.0, 0, -39.0, 1.0], [28.0, 0, -39.6, 0.9], [45.4, 0, 10.0, 0.85]]) D.add({ kind: 'tree', variant: 'conifer', x, y, z, s, yaw: R() * TAU });
  // wind-bent junipers: low, dark, on the ridge and at the field's edges
  for (const [x, y, z, s] of [[-44.6, RY, -38.4, 0.55], [-28.6, RY, -39.4, 0.5], [-45.2, RY, -26.2, 0.48], [-28.6, 0, 21.2, 0.5],
    [44.6, 0, -8.6, 0.55], [29.2, 0, 9.6, 0.5], [28.2, 0, 22.6, 0.5], [27.6, 0, -29.0, 0.46]]) D.add({ kind: 'tree', variant: 'broad', x, y, z, s, yaw: R() * TAU });
  // the camp: tents, lean-to stalls, supplies, lamp stands at the bridges, darchogs
  for (const [x, z, yaw] of [[-43, -6.5, 0.1], [-41.5, 7.5, -0.15], [-36, 24.6, 0.25], [-43.6, 22, -0.3], [-29.6, -5.4, PI / 2 + 0.1], [-30.4, 25.8, 0.1]]) custom('tent', x, 0, z, yaw);
  for (const [x, z, yaw] of [[-36.5, -16.2, 0], [-28.6, 5.4, PI / 2], [-44.6, 15.2, PI / 2]]) D.add({ kind: 'stall', x, y: 0, z, yaw });
  for (const [k, x, z] of [['crate', -40.0, -5.0], ['jar', -40.2, -3.6], ['crate', -38.8, 5.6], ['jar', -38.0, 27.4], ['urn', -32.8, 28.2], ['jar', -33.8, 28.9],
    ['crate', -28.0, -9.0], ['urn', -44.0, 25.6], ['crate', -33.4, 12.6], ['jar', -45.0, -9.4]]) D.add({ kind: k, x, y: 0, z, yaw: R() * TAU });
  for (const z of [-13.2, 15.2]) lampStand(-28.2, 0, z, 0.75);
  for (const [x, z] of [[-34.4, 11.6], [-39.8, 11.2], [-32.2, -3.0], [-45.0, -1.8]]) custom('pole', x, 0, z, R() * TAU);
  // the ridge: the great chorten, cairns, darchogs, a mani wall along its front
  custom('chorten', -37, RY, -33, 0, 1.55, 1.55, 1.55, 260);
  for (const [x, z] of [[-41.6, -24.4], [-29.2, -34.4]]) D.add({ kind: 'rock', x, y: RY, z, s: 0.7 });
  for (const [x, z] of [[-34.0, -38.6], [-40.4, -29.2]]) custom('pole', x, RY, z, R() * TAU);
  D.add({ kind: 'wall', x: -36.8, y: RY, z: -22.0, s: 0.7 });
  // the ridge top was a bare plateau: standing stones and a lamp stand on the kora round the great chorten, a mani wall at the back
  for (const [x, z, s] of [[-29.6, -23.4, 0.9], [-43.2, -33.5, 1.0]]) custom('stone', x, RY, z, R() * 0.6 - 0.3, 1, s, 1);
  lampStand(-31.8, RY, -38.0, 0.75);
  D.add({ kind: 'wall', x: -39.0, y: RY, z: -40.2, s: 0.7 });
  // the kora field: chortens on the terrace and in a row at its north, standing stones along the path, mani walls down
  // its middle, lamp stands at the terrace steps, cairns
  for (const [x, z] of [[33, -21.6], [39, -21.6], [33, -14.4], [39, -14.4]]) custom('chorten', x, TY, z, 0, 0.8);
  for (const [x, z] of [[31.0, -36.6], [36.4, -38.4], [41.8, -36.6]]) custom('chorten', x, 0, z, PI / 4 * 0, 0.72);
  for (const [x, z, s] of [[45.4, -28, 1.0], [45.4, -19, 0.9], [45.6, -10, 1.1], [45.4, 2, 0.85], [27.4, -26, 0.95], [27.4, 2.5, 1.05], [36.0, 16.6, 0.9]]) custom('stone', x, 0, z, R() * 0.6 - 0.3, 1, s, 1);
  for (const z of [7.2, 10.8, 14.4]) D.add({ kind: 'wall', x: 37.2, y: 0, z, yaw: PI / 2, s: 0.7 });
  for (const sx of [32.6, 39.4]) lampStand(sx, 0, -10.6, 0.75);
  for (const [x, z] of [[43.0, 20.4], [29.6, -2.2]]) D.add({ kind: 'rock', x, y: 0, z, s: 0.75 });
  for (const [x, z] of [[31.0, 5.2], [42.2, -2.2]]) custom('pole', x, 0, z, R() * TAU);
  // ice pillars round the frozen pool and the cave mouth (they shatter as ice)
  for (const [x, z, s] of [[30.6, 28.8, 1.0], [35.6, 26.4, 0.85], [37.6, 30.4, 1.1], [44.9, 23.6, 0.9], [40.2, 23.4, 1.05], [32.4, 23.8, 0.8]]) custom('ice', x, 0, z, R() * TAU, s, s * (0.9 + R() * 0.3), s);
  buildCustom();


  // ---------- merge the static buckets ----------
  for (const [mat, list] of buckets) {
    const g = mergeGeometries(list);
    if (!g) throw new Error('arena-kailash: merge failed for a material bucket');
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = !noShadow.has(mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    root.add(mesh);
  }
  buckets.clear();
  { const g = mergeGeometries(flagGeos); const m = new THREE.Mesh(g, flagMat); m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; root.add(m); }

  // ---------- butter lamps: brass bowls (instanced) and their flames (flames.js), one arena.flames record per cluster ----------
  {
    const n = diyas.length / 4;
    const bowlGeo = new THREE.LatheGeometry([[0.001, 0], [0.05, 0], [0.078, 0.04], [0.05, 0.03], [0.001, 0.028]].map(([r, h]) => new THREE.Vector2(r, h)), 6);
    const bowls = new THREE.InstancedMesh(bowlGeo, new THREE.MeshStandardMaterial({ map: T.gold.map, color: C('#d8a868'), metalness: 0.7, roughness: 0.4, emissive: C('#5a2008'), emissiveIntensity: 0.6 }), n);
    const cl = new Map();      // a cluster: the lamps of one 3 m cell at one height (a parapet's lamps, the threshold row, a lamp's dish)
    for (let i = 0; i < n; i++) {
      const x = diyas[i * 4], y = diyas[i * 4 + 1], z = diyas[i * 4 + 2], s = diyas[i * 4 + 3];
      _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); bowls.setMatrixAt(i, _o.matrix);
      const f = F.add({ x, y: y + 0.03 * s, z, size: s, kind: 'diya' }), key = Math.floor(x / 3) + ',' + Math.round(y * 2) + ',' + Math.floor(z / 3);
      let c = cl.get(key); if (!c) cl.set(key, c = { x: 0, y: 0, z: 0, r: 0.1, kind: 'diya', k: 1, lx: 0, lz: 0, idx: [] });
      const m = c.idx.length; c.x = (c.x * m + x) / (m + 1); c.y = (c.y * m + y) / (m + 1); c.z = (c.z * m + z) / (m + 1); c.idx.push(f);
    }
    for (const c of cl.values()) { for (const f of c.idx) { const s = F.sources[f]; c.r = Math.max(c.r, Math.hypot(s.x - c.x, s.z - c.z) + 0.05); } FL.push(c); }
    bowls.receiveShadow = true; bowls.frustumCulled = false;
    root.add(bowls);
  }
  // ---------- bells (sway in update): unit bell from y 0 down to -1, mouth radius 0.47 ----------
  const bellGeo = new THREE.LatheGeometry([[0.001, 0], [0.07, 0], [0.07, -0.05], [0.18, -0.08], [0.26, -0.15], [0.3, -0.35], [0.33, -0.6], [0.4, -0.85], [0.46, -0.97], [0.47, -1.0], [0.42, -1.0], [0.38, -0.9], [0.001, -0.9]].map(([r, h]) => new THREE.Vector2(r, h)), 16);
  const bellIM = new THREE.InstancedMesh(bellGeo, new THREE.MeshStandardMaterial({ map: T.bronze.map, roughnessMap: T.bronze.rough, metalness: 0.85, color: C('#e8b870') }), bells.length);
  bellIM.castShadow = true; bellIM.frustumCulled = false; root.add(bellIM);

  // ---------- the frozen lake and the open lead (both mirror the world on the higher tiers) ----------
  const mirrorU = () => ({ tRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uRefl: { value: 0 } });
  const lakeV = `varying vec3 vW;
${FOG_V}
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
  const iceMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...mirrorU(), uTime: U.uTime, uDeep: { value: C('#0d3550') }, uLight: { value: C('#3f86a8') }, uSnow: { value: C('#8a96ae') }, uSunCol: { value: C('#ffd2a8') }, uBox: { value: new THREE.Vector4(-7, 7, -6, 6) } },
    vertexShader: lakeV, fog: true,
    fragmentShader: `uniform float uTime, uRefl;
uniform sampler2D tRefl;
uniform mat4 uReflMat;
uniform vec3 uDeep, uLight, uSnow, uSunCol;
uniform vec4 uBox;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}${FOG_F}
vec2 cells(vec2 p){ vec2 g = floor(p), f = fract(p); float d1 = 8., d2 = 8.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(float(i), float(j)), r = o + hash22(g + o) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(sqrt(d1), sqrt(d2) - sqrt(d1)); }
void main(){
  vec2 p = vW.xz;
  vec2 c1 = cells(p * .42), c2 = cells(p * 1.3 + 7.);
  float crack = 1. - smoothstep(0., .045, c1.y), fine = (1. - smoothstep(0., .03, c2.y)) * .6;
  float depth = fbm(p * .25) , bub = step(.985, hash12(floor(p * 9.))) * smoothstep(.3, .7, depth);
  vec3 n = normalize(vec3((vnoise(p * 2.) - .5) * .06 + crack * .02, 1., (vnoise(p * 2. + 5.) - .5) * .06));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .03 + .97 * pow(1. - max(dot(n, V), 0.), 5.);
  vec3 base = mix(uDeep, uLight, .25 + .35 * depth + .25 * c1.x);
  base += vec3(.6, .7, .8) * bub * .25;
  vec3 rc = skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z)));
  if (uRefl > .001) { vec4 q = uReflMat * vec4(vW, 1.); rc = mix(rc, texture2D(tRefl, q.xy / q.w + n.xz * .04).rgb, uRefl); }      // blends in (quality.js eases uRefl)
  vec3 c = mix(base, rc, clamp(fr * .85 + .1 + uRefl * .22, 0., 1.));
  c = mix(c, vec3(.62, .72, .84), clamp(crack * .75 + fine * .45, 0., 1.));
  float edge = min(min(vW.x - uBox.x, uBox.y - vW.x), min(vW.z - uBox.z, uBox.w - vW.z));
  float sn = smoothstep(.56, .7, fbm(p * .16 + vec2(3.1, 1.7)) + (1. - smoothstep(0., 1.3, edge)) * .35);
  c = mix(c, uSnow * (.9 + .2 * vnoise(p * 3.)), sn);
  c += uSunCol * pow(max(dot(Rf, uSunDir), 0.), 220.) * 2.5 * (1. - sn);
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`,
  });
  const leadMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...mirrorU(), uTime: U.uTime, uDeep: { value: C('#061a24') }, uShallow: { value: C('#1a4a58') }, uSunCol: { value: C('#ffd2a8') } },
    vertexShader: lakeV, fog: true, transparent: true, depthWrite: false,
    fragmentShader: `uniform float uTime, uRefl;
uniform sampler2D tRefl;
uniform mat4 uReflMat;
uniform vec3 uDeep, uShallow, uSunCol;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}${FOG_F}
float hgt(vec2 p){ return vnoise(p * 1.7 + uTime * vec2(.31, .22)) + .55 * vnoise(p * 3.3 - uTime * vec2(.27, .41)) + .3 * vnoise(p * 7.1 + uTime * vec2(.6, -.35)); }
void main(){
  vec2 p = vW.xz + vec2(0., uTime * .25);
  float e = .05, h0 = hgt(p), hx = hgt(p + vec2(e, 0.)), hz = hgt(p + vec2(0., e));
  vec3 n = normalize(vec3((h0 - hx) / e * .06, 1., (h0 - hz) / e * .06));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .04 + .96 * pow(1. - max(dot(n, V), 0.), 5.);
  vec3 rc = skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z)));
  if (uRefl > .001) { vec4 q = uReflMat * vec4(vW, 1.); rc = mix(rc, texture2D(tRefl, q.xy / q.w + n.xz * .2).rgb, uRefl); }
  vec3 c = mix(mix(uDeep, uShallow, .3 * h0), rc, clamp(fr + .12 + uRefl * .3, 0., 1.));
  c += uSunCol * pow(max(dot(Rf, uSunDir), 0.), 160.) * 3.;
  float rim = 1. - smoothstep(0., .35, min(min(vW.x + 2.5, 2.5 - vW.x), min(vW.z + 6., -4.6 - vW.z)));
  c = mix(c, vec3(.66, .76, .88), rim * .7 * smoothstep(.3, .7, vnoise(vW.xz * 6.)));       // a rind of slush at the ice edge
  gl_FragColor = vec4(c, .9);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`,
  });
  let iceMesh, leadMesh;
  {
    const sh = new THREE.Shape();
    [[-7, -6], [-2.5, -6], [-2.5, -4.6], [2.5, -4.6], [2.5, -6], [7, -6], [7, 6], [-7, 6]].forEach(([x, z], i) => i ? sh.lineTo(x, -z) : sh.moveTo(x, -z));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-PI / 2); g.translate(0, ICE_Y, 0);
    iceMesh = new THREE.Mesh(g, iceMat); root.add(iceMesh);
    // the frozen pool under the fall: the same ice, its own snow-drifted edges, not mirrored
    const poolMat = iceMat.clone(); poolMat.uniforms.uTime = U.uTime; poolMat.uniforms.uBox.value.set(POOL[0], POOL[1], POOL[2], POOL[3]);
    const pg = new THREE.PlaneGeometry(POOL[1] - POOL[0], POOL[3] - POOL[2]); pg.rotateX(-PI / 2); pg.translate((POOL[0] + POOL[1]) / 2, ICE_Y, (POOL[2] + POOL[3]) / 2);
    root.add(new THREE.Mesh(pg, poolMat));
    const lg = new THREE.PlaneGeometry(5, 1.4); lg.rotateX(-PI / 2); lg.translate(0, ICE_Y + 0.01, -5.3);      // 1 cm over the ice sheet it overlaps (no z-fighting)
    leadMesh = new THREE.Mesh(lg, leadMat); leadMesh.renderOrder = 1; root.add(leadMesh);
    // the spring's spout: a carved stone lip under the slabs pouring a thin stream
    vbox(M.ashlar, -0.3, 0.3, -0.34, -0.06, -6.08, -5.84);
  }

  // ---------- sky dome, cloud sea, ranges, Kailash ----------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uSunCol: { value: C('#fff0d8') } }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uSunCol;
varying vec3 vDir;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vDir); vec3 c = skyCol(d);
  float s = dot(d, uSunDir);
  c += uSunCol * smoothstep(.9992, .9996, s) * 5.;
  vec2 hd = normalize(d.xz + vec2(1e-5)); float e = d.y;
  float band = smoothstep(.02, .1, e) * smoothstep(.5, .14, e);
  float n = fbm3(vec3(hd * 2.6, e * 20.) + vec3(uTime * .003, 0., 0.)), n2 = fbm3(vec3(hd * 8., e * 50. + 3.) - vec3(0., 0., uTime * .005));
  float cl = smoothstep(.52, .76, n * .7 + n2 * .42) * band;
  float lit = pow(max(dot(hd, normalize(uSunDir.xz)), 0.), 2.);
  vec3 cc = mix(uMid * .9 + vec3(.04, .03, .06), uHorB * 1.1 + uGlow * .25, lit * .8 + .15 * (1. - e * 2.5));
  c = mix(c, cc, cl * .8);
  vec3 p = d * 170.; vec3 ip = floor(p); float h = hash13(ip);
  float st = step(.9978, h) * smoothstep(.3, .8, e) * (1. - cl) * (1. - lit) * (1. - smoothstep(-.2, .5, dot(hd, normalize(uSunDir.xz))));
  c += vec3(.9, .94, 1.) * st * smoothstep(.3, 0., length(fract(p) - .5)) * (.6 + .4 * sin(uTime * 2. + h * 60.)) * 1.4;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(470, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  sky.onBeforeRender = (r, s, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); };
  root.add(sky);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uShadow: { value: C('#4c5a8a') }, uLight: { value: C('#d4c6dc') } }, fog: false,
    vertexShader: 'varying vec3 vW;\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uShadow, uLight;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec2 p = vW.xz * .014 + vec2(uTime * .007, uTime * .004);
  float n = fbm(p), n2 = fbm(p * 2.6 - vec2(uTime * .005, 0.));
  float dens = n * .65 + n2 * .35;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(normalize(V.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 3.);
  vec3 c = mix(uShadow, uLight, smoothstep(.32, .72, dens));
  c += uGlow * lit * .3 * smoothstep(.35, .8, dens);
  c = mix(c, horizonCol(V) * .95, smoothstep(70., 440., length(vW.xz - cameraPosition.xz)));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  { const g = new THREE.CircleGeometry(470, 64); g.rotateX(-PI / 2); const m = new THREE.Mesh(g, seaMat); m.position.y = -26; root.add(m); }
  // ranges in three rings, each fainter; low in the north so Kailash stands alone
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
  vec3 snow = mix(vec3(.42, .5, .72), vec3(1., .8, .72), clamp(face * .6 * (.4 + lit) + lit * .5, 0., 1.));
  vec3 c = mix(rk, snow, sn);
  c = mix(c, horizonCol(d), clamp(uFade * (1. - sn * .4) + (1. - vH) * .4, 0., 1.));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  [[230, 64, '#2a3456', 0.3, 1.3], [320, 100, '#3a4670', 0.5, 2.1], [420, 140, '#56628c', 0.68, 3.7]].forEach(([rad, hmax, rock, fade, seed]) => {
    const N = 260, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * TAU, ca = Math.cos(a), sn = Math.sin(a);
      let h = Math.pow(vnoise3(ca * 2.2 + seed, sn * 2.2, seed), 1.7) * 1.1 + Math.abs(vnoise3(ca * 6 + seed, sn * 6, 1) - 0.5) * 0.7 + vnoise3(ca * 15, sn * 15, seed) * 0.12;
      h += Math.pow(1 - Math.abs(vnoise3(ca * 9 + seed, sn * 9, 2) * 2 - 1), 3) * 0.32;
      h *= 1 - 0.75 * Math.pow(Math.max(0, -sn), 5);                       // the north is kept low behind Kailash
      const y = -24 + h * hmax, r = rad * (0.96 + vnoise3(ca * 3, sn * 3, seed + 5) * 0.08);
      pos.push(ca * r, -40, sn * r, ca * r, y, sn * r); uv.push(i / N, 0, i / N, 1);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mtnMat(rock, fade, -24 + 0.72 * hmax, -24 + 1.45 * hmax)); m.frustumCulled = false; root.add(m);
  });
  // Kailash: the four-faced peak with its domed summit, the banded south face and the vertical gash down it,
  // snow lit pink-gold by the first sun on the east face, blue in the shadow on the west
  const KZ = -190, KH = 118, KB = 62;
  {
    const N = 120, L = 70, pos = [], idx = [];
    for (let j = 0; j <= L; j++) {
      const t = j / L, y = -26 + (KH + 26) * t;
      const prof = Math.pow(Math.max(0, 1 - Math.pow(t, 2.6)), 0.8) * (1 - 0.5 * t) * (1 + 0.5 * Math.pow(1 - t, 6)) + 0.02;      // straight steep flanks (a pyramid, not a beehive), a small rounded dome, a wide skirt
      const terr = 1 + 0.008 * Math.sin(t * 46);                                         // horizontal strata
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, ca = Math.cos(a + PI / 4), sa = Math.sin(a + PI / 4);
        const se = Math.pow(Math.pow(Math.abs(ca), 0.92) + Math.pow(Math.abs(sa), 0.92), -1 / 0.92);   // four flat faces toward the compass points, sharp ridges between
        const nz = vnoise3(Math.cos(a) * 3, y * 0.05, Math.sin(a) * 3) * 0.5 + vnoise3(Math.cos(a) * 9, y * 0.15, Math.sin(a) * 9) * 0.2;
        const face = Math.cos(a - PI / 2), gash = Math.exp(-Math.pow((a - PI / 2) * 9, 2)) * (t > 0.25 && t < 0.85 ? 1 : 0) * 0.06;   // a = PI/2 faces +z: the south face
        const r = KB * prof * se * terr * (0.92 + nz * 0.16) * (1 - gash);
        const rr = r * (1 + 0.012 * Math.max(0, face) * Math.sin(t * 120));
        pos.push(Math.cos(a) * rr, y, KZ + Math.sin(a) * rr);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
    const top = pos.length / 3; pos.push(0, KH + 0.6, KZ); for (let i = 0; i < N; i++) idx.push(L * N + i, top, L * N + (i + 1) % N);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const km = new THREE.ShaderMaterial({
      uniforms: { ...SKY, uLightDir: { value: SUN_DIR } }, fog: false,
      vertexShader: 'varying vec3 vW;\nvarying vec3 vN;\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform vec3 uLightDir;
varying vec3 vW;
varying vec3 vN;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 n = normalize(vN), d = normalize(vW - cameraPosition);
  float h = (vW.y + 26.) / ${(KH + 26).toFixed(1)};
  float band = smoothstep(.3, .7, sin(vW.y * .9 + vnoise(vW.xz * .09) * 6.) * .5 + .5) * smoothstep(.2, .6, vnoise(vW.xz * .03 + vW.y * .02));
  float slope = n.y + (vnoise(vW.xy * .08 + vW.zy * .05) - .5) * .5 + band * .08;
  // dark rock faces carrying horizontal ledges of snow, a snow-filled gash down the south face, a snow dome on top
  // ledges: uneven spacing (the height is warped by noise) and broken along their length, so they never read as rings
  float ledge = smoothstep(.82, .95, sin(vW.y * .42 + vnoise(vW.xz * .05 + vW.y * .03) * 9.) * .5 + .5 + (vnoise(vW.xy * .2 + vW.zy * .13) - .5) * .6)
    * smoothstep(.35, .65, vnoise(vec2((vW.x + vW.z) * .09, vW.y * .25)));
  float gash = exp(-pow((vW.x + (vnoise(vec2(vW.y * .06, 3.)) - .5) * 9.) * .4, 2.)) * step(.2, n.z) * smoothstep(.22, .3, h) * smoothstep(.86, .7, h) * smoothstep(.25, .6, vnoise(vec2(vW.y * .12, 7.))) * .8;
  float sn = max(max(smoothstep(.62, .82, slope), ledge * smoothstep(.12, .3, h)), max(gash, smoothstep(.8, .9, h)));
  float dif = max(dot(n, uLightDir), 0.), rim = pow(1. - max(dot(n, -d), 0.), 3.);
  vec3 snowLit = vec3(1.1, .8, .66), snowSh = vec3(.42, .5, .74);
  vec3 rockLit = vec3(.3, .22, .21), rockSh = vec3(.07, .08, .15);      // dark rock, so the snow ledges and the gash read
  vec3 c = mix(mix(rockSh, rockLit, dif), mix(snowSh, snowLit, pow(dif, .8)), sn);
  c = mix(c, c * vec3(1.35, 1.05, .95) + vec3(.12, .05, .03) * sn, smoothstep(.55, .95, h));      // first light on the summit
  c += vec3(.25, .18, .2) * rim * dif;
  c = mix(c, horizonCol(d) * .95, clamp(.12 + (1. - h) * .45, 0., .8));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    });
    const m = new THREE.Mesh(g, km); m.frustumCulled = false; root.add(m);
  }
  // the plume of snow streaming off the summit (an animated billboard)
  {
    const g = new THREE.PlaneGeometry(1, 1), plumeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `varying vec2 vUv;
void main(){ vUv = uv; vec4 mv = viewMatrix * vec4(${(4).toFixed(1)}, ${(KH - 3).toFixed(1)}, ${(KZ + 4).toFixed(1)}, 1.); mv.xy += (position.xy + vec2(.46, 0.)) * vec2(60., 16.); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime;
varying vec2 vUv;
${NOISE_GLSL}
void main(){ float x = vUv.x, y = (vUv.y - .5) * 2.;
  float n = fbm(vec2(x * 4. - uTime * .35, y * 2. + x * 1.5)) ;
  float a = smoothstep(.05, .2, x) * (1. - smoothstep(.4, 1., x)) * (1. - smoothstep(.2 + x * .7, .3 + x * .8, abs(y + x * .25))) * smoothstep(.35, .7, n);
  gl_FragColor = vec4(vec3(1., .86, .8) * (.75 + .25 * n), a * .55);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    });
    const m = new THREE.Mesh(g, plumeMat); m.frustumCulled = false; m.renderOrder = -5; root.add(m);
  }
  // cloud puffs hugging the cliffs and filling the gulf before Kailash (drifting billboards)
  {
    const n = 52, g = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { ...SKY, uTime: U.uTime }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
void main(){ vUv = uv; vec3 c = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float s = length(instanceMatrix[0].xyz);
  vSeed = fract(c.x * .137 + c.z * .071);
  c.x += sin(uTime * .03 + vSeed * 20.) * 6.; c.z += cos(uTime * .025 + vSeed * 13.) * 4.;
  vW = c; vec4 mv = viewMatrix * vec4(c, 1.); mv.xy += position.xy * vec2(s, s * .5); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){ vec2 p = vUv - .5; float r = length(p * vec2(1., 1.2)) * 2.;
  float n = fbm(vUv * 3. + vSeed * 17.);
  float a = smoothstep(1., .25, r + (n - .5) * .7) * .72;
  if (a < .01) discard;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(normalize(V.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 2.);
  vec3 c = mix(vec3(.36, .42, .62), vec3(.96, .8, .8), clamp(vUv.y * .8 + lit * .35, 0., 1.));
  gl_FragColor = vec4(c, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }), n);
    for (let i = 0; i < n; i++) {
      let x, z; const k = i % 3;
      if (k === 0) { x = (R() < 0.5 ? -1 : 1) * (30 + R() * 30); z = (R() - 0.5) * 80; }          // off the open sides
      else if (k === 1) { x = (R() - 0.5) * 120; z = -45 - R() * 110; }                          // in the gulf toward Kailash
      else { const a = R() * TAU, d = 70 + R() * 60; x = Math.cos(a) * d; z = Math.sin(a) * d; }
      _o.position.set(x, -14 - R() * 9, z); _o.rotation.set(0, 0, 0); _o.scale.setScalar(18 + R() * 30); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix);
    }
    im.frustumCulled = false; im.renderOrder = 3; root.add(im);
  }

  // ---------- falling snow round the camera, spindrift on the ground, breath-mist on the lake (all in shaders) ----------
  const snowRes = { value: 720 };
  const quads = (N, k = 4) => {
    const pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * k), corner = new Float32Array(N * 4 * 2), idx = [];
    for (let i = 0; i < N; i++) {
      const s = []; for (let q = 0; q < k; q++) s.push(R());
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([cx, cy], q) => { const v = i * 4 + q; corner[v * 2] = cx; corner[v * 2 + 1] = cy; seed.set(s, v * k); });
      const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, k)); g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2)); g.setIndex(idx);
    return g;
  };
  {
    const m = new THREE.Mesh(quads(2400), new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uSize: { value: new THREE.Vector3(44, 22, 44) }, uWind: { value: new THREE.Vector2(WIND[0], WIND[1]) }, uRes: snowRes },
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aSeed;
attribute vec2 aCorner;
uniform float uTime;
uniform vec3 uSize;
uniform vec2 uWind;
uniform float uRes;
varying vec2 vC;
varying float vA;
void main(){
  float t = uTime, ph = aSeed.w * 6.2831;
  vec3 p = aSeed.xyz * uSize + vec3(uWind.x * t * 1.6 + sin(t * .8 + ph) * .6, -t * (.8 + aSeed.w * .7), uWind.y * t * 1.6 + cos(t * .6 + ph) * .5);
  vec3 lo = cameraPosition - uSize * .5;
  p = lo + mod(p - lo, uSize);
  vec4 mv = viewMatrix * vec4(p, 1.);
  float s = .022 + aSeed.w * .03;
  vC = aCorner; vA = (1. - smoothstep(12., 21., length(mv.xyz))) * smoothstep(.4, 1.6, -mv.z);
  // a flake smaller than a pixel and a half is drawn that size and fainter: no sub-pixel sparkle crawling over the picture
  float ppm = projectionMatrix[1][1] * .5 * uRes / max(-mv.z, .05), spx = s * ppm;
  if (spx < 1.5) { vA *= spx * spx / 2.25; s = 1.5 / ppm; }
  mv.xy += aCorner * s;
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `varying vec2 vC;
varying float vA;
void main(){ float r = dot(vC, vC); if (r > 1.) discard; gl_FragColor = vec4(vec3(.82, .87, .98), (1. - r) * vA * .8);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }));
    m.frustumCulled = false; m.renderOrder = 4; root.add(m);
    const _rs = new THREE.Vector2(); m.onBeforeRender = (r) => { r.getDrawingBufferSize(_rs); const rt = r.getRenderTarget(); snowRes.value = rt ? rt.height : _rs.y || 720; };
  }
  {
    // spindrift: long thin sheets of blown snow skimming the field, each a vertical ribbon along the wind that
    // fades in, races downwind and fades out; they never rise above knee height
    const m = new THREE.Mesh(quads(90), new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uWind: { value: new THREE.Vector2(WIND[0], WIND[1]) } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 aSeed;
attribute vec2 aCorner;
uniform float uTime;
uniform vec2 uWind;
varying vec2 vC;
varying float vA;
varying float vS;
void main(){
  float life = 5. + aSeed.w * 4., t = uTime + aSeed.z * 40., k = fract(t / life), cyc = floor(t / life);
  vec2 o = vec2(fract(aSeed.x + cyc * .618), fract(aSeed.y + cyc * .382)) * vec2(46., 42.) - vec2(23., 21.);
  vec2 c = o + uWind * (k - .5) * 14.;
  float len = 2.5 + aSeed.w * 3., hgt = .25 + aSeed.z * .55;
  vec2 side = vec2(-uWind.y, uWind.x);
  vec3 p = vec3(c.x + uWind.x * aCorner.x * len + side.x * aCorner.y * .2, (aCorner.y * .5 + .5) * hgt + .02, c.y + uWind.y * aCorner.x * len + side.y * aCorner.y * .2);
  float lake = step(abs(c.x), 7.) * step(abs(c.y), 6.);
  p.y -= lake * .2;
  vC = aCorner; vS = aSeed.x * 31.; vA = sin(k * 3.1416);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
      fragmentShader: `uniform float uTime;
varying vec2 vC;
varying float vA;
varying float vS;
${NOISE_GLSL}
void main(){
  float u = vC.x * .5 + .5, v = vC.y * .5 + .5;
  float n = vnoise(vec2(u * 9. - uTime * 2.2 + vS, v * 3.)) * .6 + vnoise(vec2(u * 23. - uTime * 3.1, v * 7. + vS)) * .4;
  float a = smoothstep(0., .25, u) * smoothstep(1., .55, u) * (1. - v) * smoothstep(.0, .25, v) * smoothstep(.35, .75, n) * vA;
  gl_FragColor = vec4(vec3(.8, .85, .96), a * .45);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }));
    m.frustumCulled = false; m.renderOrder = 4; root.add(m);
  }
  {
    // breath-like mist: soft cold vapour lying over the lake and the lead, slowly breathing in and out
    const n = 22, g = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false,
      vertexShader: `uniform float uTime;
varying vec2 vUv;
varying float vA;
void main(){ vUv = uv; vec3 c = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float s = length(instanceMatrix[0].xyz);
  float ph = fract(c.x * .37 + c.z * .19) * 6.28;
  c.x += sin(uTime * .11 + ph) * 1.6; c.z += cos(uTime * .08 + ph) * 1.2; c.y += sin(uTime * .2 + ph) * .12;
  vA = .55 + .45 * sin(uTime * .35 + ph);
  vec4 mv = viewMatrix * vec4(c, 1.); mv.xy += position.xy * vec2(s, s * .32);
  vA *= smoothstep(2., 6., -mv.z);
  gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime;
varying vec2 vUv;
varying float vA;
${NOISE_GLSL}
void main(){ vec2 p = vUv - .5; float r = length(p * vec2(1., 1.6)) * 2.;
  float n = fbm(vUv * 2.5 + vec2(uTime * .03, 0.));
  float a = smoothstep(1., .2, r + (n - .5) * .8) * .22 * vA;
  gl_FragColor = vec4(vec3(.72, .8, .94), a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }), n);
    for (let i = 0; i < n; i++) { _o.position.set((R() - 0.5) * 15, 0.25 + R() * 0.5, (R() - 0.5) * 12); _o.rotation.set(0, 0, 0); _o.scale.setScalar(3 + R() * 4); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); }
    im.frustumCulled = false; im.renderOrder = 4; root.add(im);
  }

  // ---------- choughs wheeling over the gulf ----------
  const birdN = 9;
  const birdMat = new THREE.MeshBasicMaterial({ color: C('#1a1c26'), side: THREE.DoubleSide, fog: false });
  birdMat.onBeforeCompile = (s) => { s.uniforms.uTime = U.uTime; s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>',
    `#include <begin_vertex>
#ifdef USE_INSTANCING
     float ph = instanceMatrix[3][0] * .37 + instanceMatrix[3][2] * .21;
#else
     float ph = 0.;
#endif
     transformed.y += abs(position.x) * sin(uTime * 6. + ph) * .5;
`); };
  birdMat.customProgramCacheKey = () => 'ffk-bird';
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -0.1, 0, 0, 0.35, 0, 0, -0.2, 1, 0, -0.1, 0, 0, -0.2, 0, 0, 0.35], 3));
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, birdN); birds.frustumCulled = false; root.add(birds);
  const birdData = []; for (let i = 0; i < birdN; i++) birdData.push([30 + R() * 50, 16 + R() * 22, R() * TAU, (0.08 + R() * 0.06) * (R() < 0.3 ? -1 : 1), 0.8 + R() * 0.5, (R() - 0.5) * 30, -60 - R() * 40]);

  // ---------- lights (8 point lights at most: another module adds its own) ----------
  const sun = new THREE.DirectionalLight(C('#ffcfaa'), 2.5);
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 180 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.035;
  root.add(sun); root.add(sun.target);
  const hemi = new THREE.HemisphereLight(C('#8eaaf0'), C('#4a5670'), 1.0); root.add(hemi);
  // each light follows its flame's eased strength and slow flicker (flames.js level): no fast flicker, and a lamp
  // knocked over or a fire dimmed by wrath takes its light with it; the door lamps (diya dishes) only breathe
  const flick = [];
  const addLight = (x, y, z, col, I, dist, f = -1) => { const l = new THREE.PointLight(C(col), I, dist, 2); l.position.set(x, y, z); root.add(l); flick.push([l, I, f, R() * 10]); };
  addLight(DH[0], PY + 1.2, DH[1], '#ff8a3a', 38, 16, dhuniF);      // vfx.js lends the strongest fires a light of its own as well                                  // the dhuni
  addLight(0, SY + 1.0, 33.4, '#ff7a3a', 28, 13, shelfF);                                      // the cave fire under the shelf
  for (const sx of [-1, 1]) addLight(sx * 1.35, PY + 2.3, SZ + 2.5, '#ffb062', 9, 7);           // the shrine's door lamps
  for (let i = 0; i < 2; i++) addLight(lamps[i].p.x, 2.7, lamps[i].p.z, '#ffb468', 10, 9, lamps[i].f);   // the stair lamp stands
  addLight(-37, 1.3, 9, '#ff8a3a', 24, 14, campFire);                                          // the camp's hearth
  addLight(34.75, 1.4, 37.4, '#ff9a52', 22, 12, caveFire);                                     // the fire in the ice cave
  if (renderer && renderer.isWebGLRenderer) {
    const envScene = new THREE.Scene(), envSky = new THREE.Mesh(sky.geometry, skyMat), envSea = new THREE.Mesh(new THREE.CircleGeometry(470, 32).rotateX(-PI / 2), seaMat);
    envSea.position.y = -26; envScene.add(envSky, envSea);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, 0.04, 1, 1000).texture; pm.dispose();
    scene.environmentIntensity = 0.5;
  }

  // ---------- API ----------
  const bannerSpots = [
    { x: -4.6, y: 1.9, z: -21.74, yaw: 0, w: 1.6, h: 2.6 }, { x: 4.6, y: 1.9, z: -21.74, yaw: 0, w: 1.6, h: 2.6 },
    { x: -8.0, y: 1.9, z: -21.74, yaw: 0, w: 1.6, h: 2.6 }, { x: 8.0, y: 1.9, z: -21.74, yaw: 0, w: 1.6, h: 2.6 },
    { x: -2.2, y: 1.45, z: 21.74, yaw: PI, w: 1.6, h: 2.6 }, { x: 2.2, y: 1.45, z: 21.74, yaw: PI, w: 1.6, h: 2.6 },
    { x: -5.2, y: 1.45, z: 21.74, yaw: PI, w: 1.6, h: 2.6 }, { x: 5.2, y: 1.45, z: 21.74, yaw: PI, w: 1.6, h: 2.6 },
  ];
  // 12 spawns round a ring (ROUND4 1), every 30 degrees from the east, counter-clockwise seen from above (east, the ice
  // cave, the south-east corner, the shelf, the south-west corner, the camp ...); even ones are used first, so six
  // fighters start in six different quarters: the kora field, the court's south corners, the camp, the platform
  // [x, y, z, yaw?]: yaw defaults to facing the centre; the ones with a yaw (or nudged) were facing stone (tools/spawn-check.mjs)
  const spawnXYZ = [[34, 0, 0], [30.5, 0, 17.5], [15.1, 0, 22.4, -2.55], [0, SY, 29], [-14.1, 0, 25.4, 2.72], [-31.6, 0, 15.9, 2.04], [-34, 0, 0], [-30.5, RY, -28.5, 0.82], [-10.6, PY, -28.5, 0.36], [-1.2, 0, -13.4, 0.09], [11.8, PY, -28.6, -0.39], [36.4, TY, -18.2, -1.02]];
  const spawns = spawnXYZ.map(([x, y, z, yaw]) => ({ x, y, z, yaw: yaw ?? Math.atan2(-x, -z) }));

  let lastCam = null;
  const prevSky = sky.onBeforeRender; sky.onBeforeRender = (r, s, cam, ...rest) => { lastCam = cam; prevSky(r, s, cam, ...rest); };      // the camera flames.js picks its lit fires by
  function stepFlames() {
    for (const L of lamps) L.e.out = L.p.broken || L.p.stage >= 2;
    for (const e of FL) {
      const k = e.out ? 0 : Math.max(0, Math.min(1.5, +e.k || 0)), lx = +e.lx || 0, lz = +e.lz || 0;
      if (k === e._k && lx === e._lx && lz === e._lz) continue;
      e._k = k; e._lx = lx; e._lz = lz; for (const i of e.idx) F.set(i, k, lx, lz);
    }
  }
  const wheelIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 16, 1), new THREE.MeshStandardMaterial({ map: T.wheel.map, roughnessMap: T.wheel.rough, metalness: 0.35 }), Math.max(1, wheels.length));
  wheelIM.count = wheels.length; wheelIM.castShadow = wheelIM.receiveShadow = true; wheelIM.frustumCulled = false; root.add(wheelIM);

  const a = {
    group: root, colliders, spawns,
    bounds: { x0: -EX1, x1: EX1, z0: NZ, z1: CZ1 },
    killY: -12,
    water: [{ x0: -2.5, x1: 2.5, z0: -6, z1: -4.6, y: ICE_Y }],
    ice: [{ x0: -7, x1: 7, z0: -4.6, z1: 6, y: ICE_Y }, { x0: -7, x1: -2.5, z0: -6, z1: -4.6, y: ICE_Y }, { x0: 2.5, x1: 7, z0: -6, z1: -4.6, y: ICE_Y },
      { x0: POOL[0], x1: POOL[1], z0: POOL[2], z1: POOL[3], y: ICE_Y }],
    lava: [],
    braziers, bannerSpots, sun, hemi, lastFollow: [0, 0],
    destruct: D, breakables: D.list, flames: FL, flameFx: F,      // flameFx: the flames.js manager drawing them (props on fire add their own)
    now: null,                 // optional shared clock; nothing here depends on it (the props change only on the host's word)
    mirror: { meshes: [iceMesh, leadMesh], y: ICE_Y, box: new THREE.Box3(new THREE.Vector3(-7, ICE_Y - 0.1, -6), new THREE.Vector3(7, ICE_Y + 0.1, 6)), uniforms: [iceMat.uniforms, leadMat.uniforms] },
    groundAt,
    inWater(x, z, y) { for (const w of a.water) if (y <= w.y + 0.4 && x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1) return true; return false; },
    resetBreakables() { D.reset(); syncCustom(true); },
    follow(x, z) {
      a.lastFollow[0] = x; a.lastFollow[1] = z;
      const cam = sun.shadow.camera, t = (cam.right - cam.left) / sun.shadow.mapSize.x, u0 = x * LX.x + z * LX.z, v0 = x * LY.x + z * LY.z;      // texels of the box and map the sun has now
      const du = Math.round(u0 / t) * t - u0, dv = Math.round(v0 / t) * t - v0;
      const sx = x + LX.x * du + LY.x * dv, sy = LY.y * dv, sz = z + LX.z * du + LY.z * dv;
      sun.target.position.set(sx, sy, sz); sun.position.set(sx + SUN_DIR.x * 100, sy + SUN_DIR.y * 100, sz + SUN_DIR.z * 100);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    },
    update(dt, time, fighters) {
      U.uTime.value = time;
      D.update(dt, time, fighters); syncCustom(false);
      stepFlames(); F.update(dt, time, lastCam);
      for (let i = 0; i < flick.length; i++) {
        const q = flick[i];
        q[0].intensity = q[1] * (q[2] >= 0 ? F.level[q[2]] : 0.96 + 0.04 * Math.sin(time * 1.3 + q[3]));
      }
      M.ember.emissiveIntensity = 2.2 * (0.92 + 0.05 * Math.sin(time * 1.7) + 0.03 * Math.sin(time * 2.9));      // coals glow and breathe, slowly
      for (let i = 0; i < bells.length; i++) {
        const b = bells[i], w = time * 1.9 + b[5];
        _o.position.set(b[0], b[1], b[2]); _o.rotation.set(Math.sin(w) * b[4], 0, Math.cos(w * 0.77 + 1.3) * b[4] * 0.7); _o.scale.setScalar(b[3]); _o.updateMatrix(); bellIM.setMatrixAt(i, _o.matrix);
      }
      bellIM.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < wheels.length; i++) {
        const w = wheels[i]; _o.position.set(w[0], w[1], w[2]); _o.rotation.set(0, w[3] - time * 0.9, 0); _o.scale.setScalar(1); _o.updateMatrix(); wheelIM.setMatrixAt(i, _o.matrix);
      }
      wheelIM.instanceMatrix.needsUpdate = true;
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
