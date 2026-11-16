// FOURFOLD — Naraka, the realm of Yama Dharmaraja. A hall of black basalt under a red ember sky, open to the fire below.
// Same contract as arena.js (docs/CONTRACT.md "arena.js", docs/ROUND3.md section 4); helpers are copied, not imported.
// Layout (north = -z, east = +x): main floor y = 0 in x [-25, 25], z [-22, 22], cut north to south by two channels:
// the lava river (x 9.5..13, the hazard: `lava`) fed by a fall from the dais, and the dark Vaitarani (x -13..-9.5,
// shallow `water`, the mirror). Three islands: the centre court with the wheel of dharma, the west and east colonnades
// of iron pillars with swaying chains, open edges into the abyss east and west (ring-outs). North: the dais (y 2.5)
// with Yama's throne and the great scales of judgment above the wall behind it. South: the terrace (y 1.26) before
// the iron gate of Yamapuri with its two watch-fire towers. Grim and dignified: stone, iron, gold, fire, no bodies.
// Round 4 (docs/ROUND4.md sections 1, 6, 7, 8): the hall is the heart of a realm 2.3 times larger. West, over the wide
// Vaitarani (wadeable), the far bank (y 0.84) with the ferry landing, its torana and Yamaduta guardians. East, over the
// abyss by three causeways, the field of iron pillars and chains round a fire platform. South, through two posterns in
// the gate wall and down five steps, the lower court of Chitragupta (y -0.8) with its record stacks and scribes' desks;
// it joins the far bank and the field at its ends, so a fighter can run the whole ring. Scenery that breaks lives in
// destruct.js (arena.destruct), every fire is drawn by flames.js (arena.flames).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createDestruct } from './destruct.js';
import { createFlames } from './flames.js';

const PI = Math.PI, TAU = PI * 2;
const SUN_DIR = new THREE.Vector3(0.38, 0.62, -0.69).normalize();   // the key: the fire-glow in the north-north-east, high enough to light footing
const SUN_DISC = new THREE.Vector3(SUN_DIR.x, 0.1, SUN_DIR.z).normalize();   // where the sky draws the smouldering disc
const SHADOW_HALF = 25, SHADOW_MAP = 2048;
const LX = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize(), LY = SUN_DIR.clone().cross(LX);

// ---------- small deterministic helpers (copied from arena.js) ----------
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
// One pass over the pixels fills up to three maps: colour (sRGB, alpha from o[5]), o[3] (bump, or another grey map), o[4] (roughness, or glow).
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
  const R = rng(4242);
  const T = {};
  // columnar basalt: the tops of hexagonal columns (7 across, 8 rows: a periodic hex lattice within 1%), 5 m per
  // repeat. Each top a little domed and chipped, worn smooth where feet go; ember grit and ash in the joints.
  {
    const W = 1024, NC = 7, NR = 8, cx = new Float32Array(NC * NR), cy = new Float32Array(NC * NR), tone = new Float32Array(NC * NR);
    for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) { const k = j * NC + i; cx[k] = (i + (j & 1) * 0.5 + (R() - 0.5) * 0.28) / NC; cy[k] = (j + 0.5 + (R() - 0.5) * 0.24) / NR; tone[k] = R(); }
    const n1 = makeFbm(R, 6, 5), n2 = makeFbm(R, 32, 3), n3 = makeFbm(R, 4, 4);
    const [map, bump, rough] = paint(W, W, (u, v, o) => {
      let d1 = 9, d2 = 9, id = 0, ex = 0, ey = 0;
      const j0 = Math.floor(v * NR);
      for (let dj = -1; dj <= 1; dj++) {
        const j = j0 + dj, jw = ((j % NR) + NR) % NR, sy = Math.floor(j / NR) - Math.floor(jw / NR) + (j - jw - (Math.floor(j / NR) - Math.floor(jw / NR)) * NR) / NR;
        const i0 = Math.floor(u * NC - (jw & 1) * 0.5);
        for (let di = -1; di <= 1; di++) {
          const i = i0 + di, iw = ((i % NC) + NC) % NC, k = jw * NC + iw;
          const px = cx[k] + (i - iw) / NC, py = cy[k] + (j - jw) / NR;
          const dx = (u - px) * 1.0, dy = (v - py) * 1.0, d = dx * dx + dy * dy;
          if (d < d1) { d2 = d1; d1 = d; id = k; ex = dx; ey = dy; } else if (d < d2) d2 = d;
        }
        void sy;
      }
      const edge = (Math.sqrt(d2) - Math.sqrt(d1)) * W * 0.5, rr = Math.sqrt(d1) * NC;      // px to the joint, centre distance in cells
      const big = n1(u, v), fine = n2(u, v), ash = n3(u, v), t = tone[id];
      const e = edge - (fine - 0.5) * 3.5;
      let r = 64 + t * 18, g = 58 + t * 14, b = 60 + t * 12;
      const wear = sstep(0.45, 0.75, big);                                 // polished where feet go: a little lighter, glossier
      r += wear * 12 + (fine - 0.5) * 16; g += wear * 11 + (fine - 0.5) * 14; b += wear * 12 + (fine - 0.5) * 14;
      if (ash > 0.6) { const k = sstep(0.6, 0.78, ash) * 0.45; r += (128 - r) * k; g += (118 - g) * k; b += (112 - b) * k; }   // ash drifts
      let h = 150 + 70 * (1 - Math.min(1, rr * 1.6)) + (fine - 0.5) * 40, ro = 0.72 - wear * 0.22 + (fine - 0.5) * 0.12;
      if (Math.abs(n2((u * 3 + ex) % 1, (v * 3 + ey) % 1) - 0.5) < 0.01 && e > 6) { r *= 0.6; g *= 0.6; b *= 0.6; h -= 50; }  // hairline cracks
      const lip = sstep(2.2, 9, e);
      r *= 0.72 + 0.28 * lip; g *= 0.72 + 0.28 * lip; b *= 0.72 + 0.28 * lip; h *= 0.5 + 0.5 * lip;
      if (e < 2.4) { const k = sstep(0.4, 0.7, big); r = 70 + 60 * k; g = 30 + 18 * k; b = 20 + 6 * k; h = 12; ro = 1; }      // the joint: ember grit
      o[0] = r; o[1] = g; o[2] = b; o[3] = Math.max(0, Math.min(255, h)); o[4] = Math.min(1, Math.max(0.3, ro));
    }, aniso);
    T.hex = { map, bump, rough };
  }
  // basalt ashlar: 3 m per repeat, 0.5 m courses of near-black stone with a faint warm cast, chisel-dressed faces
  {
    const W = 512, lay = stoneLayout(R, W, W, 85, 85, 110, 230), n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 32, 3);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d0] = lay(x, y), big = n1(u, v), fine = n2(u, v), d = d0 - (fine - 0.5) * 3;
      const tone = 0.82 + idTone(id) * 0.3, warm = idTone(id, 4);
      let r = (68 + warm * 10) * tone + (big - 0.5) * 26, g = 62 * tone + (big - 0.5) * 22, b = 64 * tone + (big - 0.5) * 20;
      const chisel = Math.sin((x + y * 0.6) * 0.9 + fine * 6) * 0.5 + 0.5;
      const e = sstep(1.5, 7, d);
      let h = 70 + 140 * e + (fine - 0.5) * 50 + chisel * 18;
      if (d < 2.2) { r = 34; g = 26; b = 24; h = 15; }
      else if (big > 0.66 && d < 10) { const t = 0.4 * (1 - d / 10); r += (120 - r) * t * 0.3; g += (52 - g) * t * 0.3; }     // heat-stained near the joints
      o[0] = r * (0.84 + 0.16 * e); o[1] = g * (0.84 + 0.16 * e); o[2] = b * (0.84 + 0.16 * e); o[3] = h; o[4] = 0.78 + (fine - 0.5) * 0.25;
    }, aniso);
    T.blocks = { map, bump, rough };
  }
  // carved basalt frieze, 2 m per repeat: fillets, a bead row, flame petals rising, a row of eight-spoked wheels
  // (the dharma chakra of the just judge), ashlar with lamp niches, a row of rosettes. Gold leaf in the deepest lines.
  {
    const W = 512, n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 32, 3);
    const petalW = (lv) => 0.9 * Math.pow(Math.max(0, 1 - lv), 0.6) * Math.min(1, 0.5 + lv * 2.2);
    const fil = [[0, 14], [110, 122], [190, 200], [420, 436], [500, 512]];
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const big = n1(u, v), fine = n2(u, v);
      let h = 150, dark = 0, gilt = 0;
      const f = fil.find(([a, b]) => y >= a && y < b);
      if (f) { h = 150 + 80 * Math.sin((y - f[0] + 0.5) / (f[1] - f[0]) * PI); if (f[0] === 110 || f[0] === 420) gilt = 0.8; }
      else if (y < 30) { const d = Math.hypot((x % 16) - 7.5, y - 22); h = d < 6 ? 140 + 100 * Math.sqrt(1 - (d / 6) ** 2) : 50; dark = d < 6 ? 0 : 0.3; }
      else if (y < 110) {                                     // flame-shaped petals, a twist at the tip
        const lv = (110 - y) / 80, lx = ((x % 48) + 0.5) / 48 * 2 - 1 + Math.sin(lv * 3.2) * 0.12 * lv, w = petalW(lv), q = Math.abs(lx) / Math.max(w, 1e-3);
        if (q < 1) { h = q > 0.82 ? 70 : 130 + 110 * (1 - q * q); if (Math.abs(lx) < 0.05 && lv > 0.15) { h -= 45; gilt = 1; } }
        else { h = 25; dark = 0.45; }
      } else if (y < 190) {                                   // the wheel: rim, eight spokes, hub
        const cx = (x % 68) - 33.5, cy = y - 156, r = Math.hypot(cx, cy), a = Math.atan2(cy, cx);
        const spoke = Math.abs(Math.sin(a * 4)) < 0.16 && r < 25 && r > 6;
        if (r > 25 && r < 31) { h = 215; gilt = r > 27 && r < 29 ? 1 : 0; } else if (spoke) h = 190; else if (r < 6) { h = 230; gilt = 1; } else if (r < 25) { h = 30; dark = 0.45; } else h = 100;
      } else if (y < 420) {                                   // ashlar with a lamp niche every metre
        const nx = (x % 256) - 127.5, ny = y - 270;
        const inN = Math.abs(nx) < 34 && y > 236 && y < 400 && (y > 270 || nx * nx + ny * ny < 34 * 34);
        const fr = Math.abs(nx) < 46 && y > 224 && y < 410 && (y > 270 || nx * nx + ny * ny < 46 * 46);
        if (inN) { h = 20; dark = 0.6; } else if (fr) h = 205;
        else {
          const row = y < 310 ? 0 : 1, jx = (x + (row ? 85 : 0)) % 170, jy = y - (row ? 310 : 200), d = Math.min(jx, 170 - jx, jy, 110 - jy);
          h = d < 2.5 ? 30 : 120 + Math.min(1, d / 8) * 60 + (fine - 0.5) * 60; if (d < 2.5) dark = 0.4;
        }
      } else {
        const dx = (x % 64) - 31.5, dy = y - 468, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), rr = 27 * (0.62 + 0.38 * Math.abs(Math.cos(4 * a)));
        h = r < 7 ? 235 : r < rr ? 140 + 80 * (1 - r / rr) : r < rr + 2.5 ? 40 : 75; if (r >= rr) dark = 0.25; if (r < 7) gilt = 1;
      }
      h += (fine - 0.5) * 30;
      const tone = 0.9 + (big - 0.5) * 0.35, sh = 0.62 + 0.38 * Math.min(1, h / 230);
      let r = 74 * tone * sh, g = 66 * tone * sh, b = 66 * tone * sh;
      if (dark) { r *= 1 - dark; g *= 1 - dark; b *= 1 - dark * 0.9; }
      let ro = 0.78 + (1 - Math.min(1, h / 255)) * 0.17;
      if (gilt && fine > 0.35) { const k = gilt * sstep(0.35, 0.5, fine); r += (196 - r) * k; g += (142 - g) * k; b += (62 - b) * k; ro -= 0.4 * k; }   // worn gold leaf
      o[0] = r; o[1] = g; o[2] = b; o[3] = Math.max(0, Math.min(255, h)); o[4] = ro;
    }, aniso);
    T.carve = { map, bump, rough };
  }
  // volcanic rock: layered dark strata, the cracks glowing (o[4] carries the glow map), 8 m per repeat
  {
    const W = 512, n1 = makeFbm(R, 4, 6), n2 = makeFbm(R, 8, 4), n3 = makeFbm(R, 16, 3);
    const [map, bump, glow] = paint(W, W, (u, v, o) => {
      const s = n1(u, v * 3 % 1), c = n2(u * 2 % 1, v), strata = Math.sin((v * 22 + s * 6) * PI) * 0.5 + 0.5;
      const t = s * 0.6 + strata * 0.25 + c * 0.15;
      o[0] = 38 + t * 58; o[1] = 32 + t * 46; o[2] = 32 + t * 42;
      const k = Math.abs(n3(u, v) - 0.5), crack = 1 - sstep(0.004, 0.02, k);
      o[3] = 40 + t * 200 - crack * 60;
      o[4] = crack * sstep(0.35, 0.6, c);                     // glowing seams only where the rock is fissured deep
      if (crack > 0.1) { o[0] = o[0] * (1 - crack) + 60 * crack; o[1] = o[1] * (1 - crack) + 18 * crack; o[2] = o[2] * (1 - crack) + 8 * crack; }
    }, aniso);
    T.rock = { map, bump, glow };
  }
  // wrought iron: hammered, rust blooms, 1.5 m per repeat
  {
    const n1 = makeFbm(R, 6, 5), n2 = makeFbm(R, 48, 2);
    const [map, bump, rough] = paint(256, 256, (u, v, o) => {
      const k = n1(u, v), d = n2(u, v), rust = sstep(0.58, 0.78, k);
      o[0] = 46 + d * 14 + rust * 70; o[1] = 44 + d * 12 + rust * 26; o[2] = 48 + d * 12 + rust * 8;
      o[3] = 128 + (d - 0.5) * 120; o[4] = 0.42 + rust * 0.45 + (d - 0.5) * 0.12;
    }, aniso);
    T.iron = { map, bump, rough };
  }
  // gold with tarnish
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o) => {
      const k = n1(u, v), w = sstep(0.6, 0.78, k);
      o[0] = 228 - w * 92; o[1] = 168 - w * 84; o[2] = 74 - w * 30; o[4] = 0.26 + w * 0.45;
    }, aniso);
    T.gold = { map, rough };
  }
  // dark bronze (offering urns)
  {
    const n1 = makeFbm(R, 6, 5);
    const [map, , rough] = paint(256, 256, (u, v, o, x, y) => {
      const k = n1(u, v), p = sstep(0.5, 0.72, k), band = Math.abs(v - 0.3) < 0.03 || Math.abs(v - 0.62) < 0.02;
      o[0] = 128 * (1 - p) + 52 * p; o[1] = 84 * (1 - p) + 64 * p; o[2] = 44 * (1 - p) + 52 * p; o[4] = 0.38 + p * 0.4;
      if (band) { o[0] = 214; o[1] = 162; o[2] = 76; o[4] = 0.3; }
      void x; void y;
    }, aniso);
    T.bronze = { map, rough };
  }
  // Chitragupta's ledger chests: black wood, iron straps, a gold seal
  {
    const n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const plank = Math.floor(v * 4), pv = (v * 4) % 1, g = n2(u * 4 % 1, v), t = 0.75 + idTone(plank) * 0.3 + (g - 0.5) * 0.3;
      let r = 74 * t, gg = 44 * t, b = 30 * t, h = 150 + (g - 0.5) * 60;
      if (pv < 0.05 || pv > 0.95) { r *= 0.45; gg *= 0.45; b *= 0.45; h = 30; }
      if (u < 0.09 || u > 0.91 || Math.abs(v - 0.5) < 0.05) { r = 52 + g * 20; gg = 50 + g * 16; b = 52 + g * 14; h = 210; }
      if (Math.hypot(u - 0.5, v - 0.5) < 0.09) { r = 210; gg = 150; b = 60; h = 230; }
      o[0] = r; o[1] = gg; o[2] = b; o[3] = h;
    }, aniso, 2);
    T.crate = { map, bump };
  }
  // banner silk: two designs across u. Yama's crimson with a gold border and the gold wheel; black with a crimson border and the danda.
  {
    const n1 = makeFbm(R, 8, 3);
    const [map] = paint(256, 128, (u, v, o) => {
      const i = u < 0.5 ? 0 : 1, lu = (u * 2) % 1, k = 0.84 + n1(u, v) * 0.3;
      let c = i ? [26, 20, 24] : [128, 16, 22];
      const border = lu < 0.1 || lu > 0.9 || v < 0.05;
      if (border) c = i ? [150, 22, 28] : [210, 156, 60];
      else if (lu < 0.14 || lu > 0.86) c = i ? [200, 146, 56] : [70, 10, 14];
      else if (!i) { const dx = (lu - 0.5) * 1.0, dy = (v - 0.36) * 2.0, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx); if ((r > 0.2 && r < 0.25) || (r < 0.2 && Math.abs(Math.sin(a * 4)) < 0.14) || r < 0.04) c = [222, 168, 64]; }
      else { if (Math.abs(lu - 0.5) < 0.03 && v > 0.2 && v < 0.85) c = [200, 146, 56]; if (Math.hypot((lu - 0.5) * 1.6, v - 0.2) < 0.07) c = [222, 168, 64]; }
      if (v > 0.93) c = [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6];
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.cloth = { map };
  }
  // crimson runner: black borders with gold, small gold wheels down the middle (u across, v along, 1.4 m per repeat)
  {
    const n1 = makeFbm(R, 16, 3);
    const [map] = paint(128, 128, (u, v, o) => {
      let c = [112, 14, 20];
      if (u < 0.12 || u > 0.88) c = [24, 16, 18]; else if (u < 0.16 || u > 0.84) c = [196, 140, 52];
      else { const cy = ((v * 2) % 1) - 0.5, d = Math.hypot((u - 0.5) * 1.4, cy); if (Math.abs(d - 0.2) < 0.03 || d < 0.05) c = [206, 150, 54]; }
      const k = 0.85 + n1(u, v) * 0.25; o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.carpet = { map };
  }
  // the wheel of dharma inlaid in the court: 14 m square decal (alpha cut out). Gold and bronze inlay, ember-filled
  // grooves (o[3] carries the glow map for the grooves)
  {
    const W = 1024, n1 = makeFbm(R, 16, 4), n2 = makeFbm(R, 64, 2);
    const GOLD = [206, 152, 64], BRZ = [140, 84, 46], BONE = [196, 184, 160];
    const [map, glow] = paint(W, W, (u, v, o) => {
      const X = -7 + 14 * u, Z = -7 + 14 * v, r = Math.hypot(X, Z), a = Math.atan2(Z, X);
      let c = null, gl = 0;
      const sp = Math.abs(Math.sin(a * 4)) * r;                 // distance (m) to the nearest of 8 spokes
      if (r > 6.25 && r < 6.6) c = GOLD;
      else if (r > 6.0 && r < 6.25) { gl = 1; c = [60, 20, 10]; }
      else if (r > 5.55 && r < 6.0) { c = ((a * 24 / PI) % 1 + 1) % 1 < 0.5 ? BRZ : BONE; }            // the rim: 24 alternating plaques
      else if (r > 5.3 && r < 5.55) c = GOLD;
      else if (r < 5.3 && r > 1.5 && sp < 0.16) c = GOLD;
      else if (r < 5.3 && r > 1.5 && sp < 0.26) { gl = 0.8; c = [60, 20, 10]; }
      else if (r < 1.5 && r > 1.25) c = GOLD;
      if (!c || (n1(u, v) > 0.77 && !gl)) { o[5] = 0; o[0] = 60; o[1] = 56; o[2] = 56; o[3] = 0; return; }
      const k = 0.82 + n2(u, v) * 0.3;
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = gl * 255 * (0.7 + 0.3 * n2(u, v));
    }, aniso, 2);
    map.wrapS = map.wrapT = glow.wrapS = glow.wrapT = THREE.ClampToEdgeWrapping;
    T.wheel = { map, glow };
  }
  return T;
}

// ---------- shaders ----------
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
// the ember sky: near-black zenith, smoke-red middle, a fire-lit horizon brightest under the smouldering disc
const SKY_GLSL = `
uniform vec3 uSunDir, uZen, uMid, uHorA, uHorB, uGlow;
vec3 horizonCol(vec3 d){ vec2 h = normalize(d.xz + vec2(1e-5)); float az = dot(h, normalize(uSunDir.xz)) * .5 + .5; return mix(uHorA, uHorB, az * az); }
vec3 skyCol(vec3 d){
  vec3 hor = horizonCol(d); float e = d.y;
  vec3 c = mix(hor, uMid, smoothstep(0.0, 0.3, e));
  c = mix(c, uZen, smoothstep(0.25, 0.85, e));
  c = mix(c, hor * 1.1, smoothstep(0.0, -0.25, e));
  float s = max(dot(d, uSunDir), 0.);
  return c + uGlow * (pow(s, 4.) * 0.35 + pow(s, 30.) * 0.5);
}
`;
const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n';
// Moving lava: plates of dark crust drifting with the flow, bright seams between them (worley F2 - F1), a hot
// streaming glow under it all. Values stay under ~3 so bloom is a glow, not a white-out.
const LAVA_GLSL = `
float crack(vec2 p, float t){ vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), o = hash22(i + g); o = .5 + .38 * sin(t * .35 + 6.2831 * o); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return sqrt(d2) - sqrt(d1); }
vec3 lavaCol(vec2 p, float t, float hot){
  float w = fbm(p * .35 + vec2(0., t * .05));
  vec2 q = p + vec2(w * 1.4, w * .9);
  float e = crack(q, t), e2 = crack(q * 2.3 + 7.1, t * 1.3);
  float crust = smoothstep(.04, .22, e + (w - .5) * .2) * smoothstep(.02, .12, e2 + .05);
  crust *= 1. - hot;
  float flow = fbm(vec2(p.x * .6, p.y * .25 - t * .6)) ;
  vec3 seam = mix(vec3(1.25, .26, .03), vec3(2.4, 1.15, .32), smoothstep(.45, .8, flow) * (1. - crust));
  vec3 rock = mix(vec3(.05, .025, .02), vec3(.16, .04, .015), smoothstep(.2, .02, e) + w * .4);
  return mix(seam * (.75 + .5 * flow), rock, crust);
}
`;

export function createArena(scene, renderer) {
  const R = rng(20261119);
  const U = { uTime: { value: 0 } };
  const root = new THREE.Group(); root.name = 'arena-naraka'; scene.add(root);
  const aniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const T = makeTextures(aniso);
  const colliders = [];

  // ---------- palette and the sky uniforms ----------
  const C = (hex) => new THREE.Color(hex);
  const SKY = {
    // a deep red ember sky (not orange-brown) and a cool, unsaturated haze: dark basalt and the fighters cut out against both
    uSunDir: { value: SUN_DISC.clone() }, uZen: { value: C('#060104') }, uMid: { value: C('#240405') },
    uHorA: { value: C('#3a0706') }, uHorB: { value: C('#b0220c') }, uGlow: { value: C('#e8441a') },
  };
  const FOG_COLOR = C('#120909');
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0085);
  scene.background = FOG_COLOR.clone();

  // ---------- materials ----------
  const std = (o, m) => { const mat = new THREE.MeshStandardMaterial(o); mat.userData.m = m; return mat; };
  const M = {
    floor: std({ map: T.hex.map, bumpMap: T.hex.bump, bumpScale: 2.4, roughnessMap: T.hex.rough }, 5),
    floorHi: std({ map: T.hex.map, bumpMap: T.hex.bump, bumpScale: 2.4, roughnessMap: T.hex.rough, color: C('#d8c6c0') }, 4),
    blocks: std({ map: T.blocks.map, bumpMap: T.blocks.bump, bumpScale: 2.5, roughnessMap: T.blocks.rough }, 3),
    base: std({ map: T.blocks.map, bumpMap: T.blocks.bump, bumpScale: 2.5, roughnessMap: T.blocks.rough, color: C('#9a8a86') }, 3),
    carve: std({ map: T.carve.map, bumpMap: T.carve.bump, bumpScale: 3.2, roughnessMap: T.carve.rough, metalness: 0.15 }, 2),
    column: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 2.4, roughness: 0.85, color: C('#b0a4a0') }, 2.5),
    cliff: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 3, roughness: 0.95, emissive: C('#ff4a10'), emissiveMap: T.rock.glow, emissiveIntensity: 2.2 }, 8),
    iron: std({ map: T.iron.map, bumpMap: T.iron.bump, bumpScale: 1.2, roughnessMap: T.iron.rough, metalness: 0.45 }, 1.5),      // r6: was 0.75: a metal lit only by a red sky reflection read as solid black pillars
    gold: std({ map: T.gold.map, roughnessMap: T.gold.rough, metalness: 0.9, emissive: C('#3a1806'), emissiveIntensity: 0.5 }, 1),
    bone: std({ color: C('#bcab88'), roughness: 0.5 }, 1),      // r6: was #d6c6a4: with the stronger fill, bone-white read as flat white by the fires
    crimson: std({ map: T.cloth.map, roughness: 0.9 }, 1),
    carpet: std({ map: T.carpet.map, roughness: 1 }, 1.4),
    dark: std({ color: C('#100808'), roughness: 1 }, 1),
    ember: std({ color: C('#2a0c06'), emissive: C('#ff5a14'), emissiveIntensity: 2.2, roughness: 1 }, 1),
    wheel: std({ map: T.wheel.map, alphaTest: 0.5, roughness: 0.5, metalness: 0.5, emissive: C('#ff5a1a'), emissiveMap: T.wheel.glow, emissiveIntensity: 2.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 1),
    violet: std({ color: C('#1a0c2a'), emissive: C('#9a5cff'), emissiveIntensity: 2.4, roughness: 0.3 }, 1),
    bank: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 2.2, roughness: 0.95, color: C('#b0a49c') }, 6),    // the far bank: ash and volcanic grit
    wood: std({ map: T.iron.map, roughness: 0.85, color: C('#8a6248') }, 2.5),   // old black wood: the ferry, Chitragupta's desk
  };
  const noShadow = new Set([M.carpet, M.ember, M.wheel, M.violet]);
  const flagMat = new THREE.MeshStandardMaterial({ map: T.cloth.map, side: THREE.DoubleSide, roughness: 0.9 });
  flagMat.onBeforeCompile = (s) => {        // hanging banners: aSway 0 at the rod, 1 at the hem; a slow hot updraft
    s.uniforms.uTime = U.uTime;
    s.vertexShader = 'attribute float aSway;\nattribute float aPhase;\nuniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = aPhase + uTime * 1.6;
      transformed.x += aSway * (sin(ph + transformed.y * 1.1) * 0.09);
      transformed.z += aSway * (sin(ph * 1.27 + transformed.x * 0.7) * 0.16 + 0.04);
      transformed.y += aSway * sin(ph * 0.71) * 0.03;
`);
  };
  flagMat.customProgramCacheKey = () => 'ffn-banner';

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
  function groundAt(x, z, fromY = 50) {      // the highest collider top at or below fromY (props switched off by a break are skipped)
    let best = -Infinity;
    for (let i = 0; i < colliders.length; i++) { const c = colliders[i]; if (c.off || x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue; if (c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1; }
    return best;
  }
  function sbox(mat, x0, x1, y0, y1, z0, z1, rad = 0) { vbox(mat, x0, x1, y0, y1, z0, z1, rad); return cbox(x0, x1, y0, y1, z0, z1); }
  function cdisc(x, z, y0, y1, r, tol) { const out = []; for (const [a, b] of discRects(r, tol)) out.push(cbox(x - a, x + a, y0, y1, z - b, z + b)); return out; }
  function vcyl(mat, x, z, y0, y1, r, seg = 14, rTop = r) {
    const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, seg, 1); g.translate(x, (y0 + y1) / 2, z); return add(mat, g);
  }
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

  // ---------- things gathered while building, drawn instanced later ----------
  const diyas = [];                  // x, y, z, s: small oil lamps (flat)
  const diya = (x, y, z, s = 1) => { diyas.push(x, y, z, s); };
  function diyaRow(x0, z0, x1, z1, y, step = 0.8) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step));
    for (let i = 0; i <= n; i++) diya(x0 + (x1 - x0) * i / n, y, z0 + (z1 - z0) * i / n);
  }
  const fires = [];                  // { x, y, z, size, kind }: every real fire (braziers, baskets, towers), drawn by flames.js
  const fire = (x, y, z, size, kind = 'brazier') => fires.push({ x, y, z, size, kind });
  const glows = [];                  // [x, y, z, radius, r, g, b, flicker]: light pools on the floor (additive decals)
  const links = [];                  // [x, y, z, ry, depth below the anchor, phase]: chain links
  function chain(x, yTop, z, len, phase = R() * TAU) {
    const n = Math.round(len / 0.13);
    for (let i = 0; i < n; i++) links.push([x, yTop - 0.065 - i * 0.13, z, (i & 1) * PI / 2, 0.065 + i * 0.13, phase]);
  }
  function swagChain(ax, ay, az, bx, by, bz, sag, phase = R() * TAU) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.13), yaw = -Math.atan2(bz - az, bx - ax);
    for (let i = 0; i <= n; i++) { const t = i / n, s = sag * 4 * t * (1 - t); links.push([ax + (bx - ax) * t, ay + (by - ay) * t - s, az + (bz - az) * t, yaw + (i & 1) * PI / 2, s, phase]); }
  }
  const flagGeos = [];
  function banner(x, yTop, z, ry, w, h, design) {        // a hanging silk banner on a gold rod, facing ry
    const pos = [], uv = [], sw = [], ph = [], idx = [], segs = 8, cu = design * 0.5, phase = R() * 6;
    const cx = Math.cos(ry), cz = -Math.sin(ry);
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, y = yTop - h * t, tip = j === segs ? 0.12 : 0;
      for (let k = 0; k <= 2; k++) { const s = k / 2 - 0.5, ww = w * (1 - (j === segs ? Math.abs(s) * 0 : 0)); pos.push(x + cx * s * ww, y - (k === 1 ? tip : 0), z + cz * s * ww); uv.push(cu + (k / 2) * 0.5, t); sw.push(t * t); ph.push(phase + t * 0.9); }
      if (j) { const a = (j - 1) * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    g.setIndex(idx); g.computeVertexNormals(); flagGeos.push(g.toNonIndexed());
    rod(M.gold, x - cx * (w / 2 + 0.1), yTop + 0.03, z - cz * (w / 2 + 0.1), x + cx * (w / 2 + 0.1), yTop + 0.03, z + cz * (w / 2 + 0.1), 0.03, 6);
  }

  // ---------- reusable builds ----------
  // a hexagonal basalt column (circumradius 0.46, flat tops): colliders hug the hexagon
  function hexCol(x, z, y0, h, rot = 0) {
    // 0.455 across the corners: neighbours 0.8 apart keep 12 mm between their faces, and the worn top floats 12 mm over
    // the shaft (3 mm let the two depth values fight at grazing angles)
    const g = new THREE.CylinderGeometry(0.455, 0.465, h, 6, 1); g.rotateY(rot); g.translate(x, y0 + h / 2, z); add(M.column, g);
    const t = new THREE.CircleGeometry(0.425, 6); t.rotateX(-PI / 2); t.rotateY(rot); t.translate(x, y0 + h + 0.012, z); add(M.floorHi, t);     // the worn top
    cdisc(x, z, y0, y0 + h, 0.41, 0.07);
  }
  // a honeycomb cluster of columns stepping up by 0.4 m (a body steps 0.42, so the cluster is a stair)
  const HONEY = [[0, 0], [0.8, 0], [0.4, 0.69], [-0.4, 0.69], [-0.8, 0], [-0.4, -0.69], [0.4, -0.69], [1.2, 0.69], [1.2, -0.69], [-1.2, 0.69]];
  function cluster(cx, cz, heights, ry = 0, y0 = 0) {
    const c = Math.cos(ry), s = Math.sin(ry);
    heights.forEach((h, i) => { if (!h) return; const [dx, dz] = HONEY[i]; hexCol(cx + dx * c - dz * s, cz + dx * s + dz * c, y0, h, PI / 6); });
  }
  // iron pillar on a basalt plinth: banded square shaft, a flared capital; returns the capital top
  function ironPillar(x, z, y0, h, w = 0.5) {
    sbox(M.base, x - w - 0.25, x + w + 0.25, y0, y0 + 0.4, z - w - 0.25, z + w + 0.25, 0.05);         // 0.4: a kerb a body steps onto (a 0.5 plinth pinned bots in corners)
    sbox(M.carve, x - w - 0.12, x + w + 0.12, y0 + 0.4, y0 + 0.75, z - w - 0.12, z + w + 0.12, 0.03);
    vbox(M.iron, x - w, x + w, y0 + 0.75, y0 + h - 0.7, z - w, z + w, 0.04);
    for (let yb = y0 + 1.6; yb < y0 + h - 1; yb += 1.8) vbox(M.iron, x - w - 0.06, x + w + 0.06, yb, yb + 0.16, z - w - 0.06, z + w + 0.06, 0.02);
    for (let k = 0; k < 4; k++) { const sx = k & 1 ? 1 : -1, sz = k & 2 ? 1 : -1; vbox(M.gold, x + sx * w - 0.05, x + sx * w + 0.05, y0 + h - 1.35, y0 + h - 1.2, z + sz * w - 0.05, z + sz * w + 0.05); }
    frustum(M.iron, y0 + h - 0.7, y0 + h - 0.15, sq(x, z, w), sq(x, z, w + 0.3));
    vbox(M.carve, x - w - 0.36, x + w + 0.36, y0 + h - 0.15, y0 + h, z - w - 0.36, z + w + 0.36, 0.03);
    cbox(x - w, x + w, y0 + 0.75, y0 + h - 0.7, z - w, z + w);
    cbox(x - w - 0.36, x + w + 0.36, y0 + h - 0.7, y0 + h, z - w - 0.36, z + w + 0.36);
    return y0 + h;
  }
  // iron fire bowl on three legs. A real brazier: shots pass through its flame.
  const braziers = [];
  function brazier(x, z, y0, s = 1, kind = 'brazier') {
    const hb = 1.25 * s, rb = 0.85 * s;
    for (let k = 0; k < 3; k++) { const a = k / 3 * TAU + 0.3; rod(M.iron, x + Math.cos(a) * rb * 0.9, y0, z + Math.sin(a) * rb * 0.9, x + Math.cos(a) * rb * 0.35, y0 + hb, z + Math.sin(a) * rb * 0.35, 0.05 * s, 6); }
    vcyl(M.iron, x, z, y0, y0 + 0.08, rb * 0.95, 10);
    lathe(M.iron, [[0.001, 0], [rb * 0.4, 0], [rb * 0.85, 0.22 * s], [rb, 0.48 * s], [rb * 1.06, 0.52 * s], [rb * 0.96, 0.54 * s], [rb * 0.86, 0.3 * s], [0.001, 0.24 * s]], x, y0 + hb, z, 16);
    for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; const g = new THREE.ConeGeometry(0.05 * s, 0.22 * s, 4); xf(g, x + Math.cos(a) * rb * 1.02, y0 + hb + 0.62 * s, z + Math.sin(a) * rb * 1.02); add(M.gold, g); }
    { const g = new THREE.CircleGeometry(rb * 0.86, 14); g.rotateX(-PI / 2); g.translate(x, y0 + hb + 0.42 * s, z); add(M.ember, g); }
    cbox(x - rb * 0.72, x + rb * 0.72, y0 + hb, y0 + hb + 0.54 * s, z - rb * 0.72, z + rb * 0.72);
    cbox(x - rb * 0.5, x + rb * 0.5, y0, y0 + hb, z - rb * 0.5, z + rb * 0.5);
    fire(x, y0 + hb + 0.36 * s, z, kind === 'pyre' ? 0.9 * s : 1.8 * s, kind);
    glows.push([x, y0 + 0.02, z, 4.2 * s, 1, 0.42, 0.12, 1]);
    braziers.push({ x, y: y0 + hb + 1.0 * s, z, r: 0.95 * s });
  }

  // ======================================================================
  // ---------- the hall floor: three islands, two channels ----------
  const SLAB = -8, BED = -0.4;
  const islands = [[-25, -13, -22, 22], [-9.5, 9.5, -22, 22], [13, 25, -22, 22]];
  for (const [x0, x1, z0, z1] of islands) { cbox(x0, x1, SLAB, 0, z0, z1); vbox(M.blocks, x0, x1, SLAB, -0.02, z0, z1); vplane(M.floor, x0, x1, z0, z1, 0); }
  const LAVA = [9.5, 13, -22, 22], RIVER = [-13, -9.5, -22, 22];
  cbox(LAVA[0], LAVA[1], SLAB, BED, LAVA[2], LAVA[3]);
  cbox(RIVER[0], RIVER[1], SLAB, BED, RIVER[2], RIVER[3]); vplane(M.base, RIVER[0], RIVER[1], RIVER[2], RIVER[3], BED);
  // the edge kerbs of the channels: a dressed coping lip, gold-leafed where the lava licks it
  for (const x of [LAVA[0], LAVA[1]]) { vbox(M.carve, x - 0.12, x + 0.12, -0.5, 0.03, LAVA[2], LAVA[3]); }
  for (const x of [RIVER[0], RIVER[1]]) { vbox(M.base, x - 0.1, x + 0.1, -0.45, 0.025, RIVER[2], RIVER[3], 0.03); }
  // the court centre: the wheel of dharma, its ember grooves glowing, a round drum with the danda pillar
  { const g = new THREE.PlaneGeometry(14, 14); g.rotateX(-PI / 2); g.translate(0, 0.012, 0); add(M.wheel, g, false); }      // 12 mm over the floor: 6 mm fought at grazing angles
  {
    lathe(M.carve, [[0.001, 0], [1.75, 0], [1.75, 0.3], [1.62, 0.4], [0.001, 0.4]], 0, 0, 0, 24);
    cdisc(0, 0, 0, 0.4, 1.7, 0.1);
    lathe(M.base, [[0.001, 0], [0.95, 0], [0.95, 0.4], [0.8, 0.5], [0.6, 0.55], [0.001, 0.55]], 0, 0.4, 0, 20);
    cdisc(0, 0, 0.4, 0.95, 0.92, 0.1);
    vcyl(M.iron, 0, 0, 0.95, 4.6, 0.42, 12, 0.34);
    for (const y of [1.6, 2.6, 3.6]) vcyl(M.gold, 0, 0, y, y + 0.12, 0.45, 12, 0.43);
    lathe(M.gold, [[0.36, 0], [0.55, 0.15], [0.62, 0.35], [0.45, 0.55], [0.2, 0.62], [0.001, 0.64]], 0, 4.6, 0, 16);
    const g = new THREE.IcosahedronGeometry(0.34, 2); g.translate(0, 5.42, 0); add(M.violet, g);              // Yama's cold light in the danda's head
    cdisc(0, 0, 0.95, 5.3, 0.44, 0.08);
    glows.push([0, 0.02, 0, 3.2, 0.55, 0.3, 1, 0]);
  }
  // ledger walls (Chitragupta's records in carved stone): cover north and south of the wheel
  for (const sz of [-1, 1]) {
    const z = sz * 15;
    sbox(M.carve, -3.2, 3.2, 0, 1.1, z - 0.35, z + 0.35, 0.05);
    vbox(M.base, -3.32, 3.32, 1.1, 1.22, z - 0.45, z + 0.45, 0.04); cbox(-3.32, 3.32, 1.1, 1.22, z - 0.45, z + 0.45);
    diyaRow(-3, z, 3, z, 1.22, 0.75);
  }
  // four iron pillars round the wheel, each with an arm and a hanging fire basket over the court
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * 6.6, z = sz * 6.2, top = ironPillar(x, z, 0, 6.2, 0.42);
    const ax = x - sx * 1.5, az = z;
    rod(M.iron, x - sx * 0.5, top - 0.9, z, ax, top - 0.9, az, 0.05, 6);
    rod(M.iron, x - sx * 0.5, top - 1.7, z, x - sx * 1.0, top - 0.9, z, 0.04, 5);
    chain(ax, top - 0.9, az, 0.55);
    const by = top - 1.75;
    lathe(M.iron, [[0.001, 0], [0.18, 0], [0.42, 0.22], [0.46, 0.34], [0.4, 0.36], [0.001, 0.2]], ax, by, az, 10);
    fire(ax, by + 0.26, az, 1.0);
    glows.push([ax, 0.02, az, 3.4, 1, 0.45, 0.14, 1]);
    cbox(ax - 0.46, ax + 0.46, by, by + 0.4, az - 0.46, az + 0.46);
  }
  // basalt column clusters: cover that is also a stair
  cluster(-5.4, 2.6, [1.2, 0.8, 1.6, 2.0, 0.4, 0, 0.8]);
  cluster(5.4, -2.6, [1.2, 0.8, 1.6, 2.0, 0.4, 0, 0.8], PI);
  cluster(-6.6, -16.2, [1.6, 1.2, 2.0, 0, 0.8, 0.4, 0]);
  cluster(6.6, 16.2, [1.6, 1.2, 2.0, 0, 0.8, 0.4, 0], PI);
  cluster(-18.2, -15.6, [2.0, 1.6, 2.4, 1.2, 0.8, 0.4, 0, 0, 0, 0]);
  cluster(18.2, 15.6, [2.0, 1.6, 2.4, 1.2, 0.8, 0.4, 0], PI);
  cluster(-17.6, 2.4, [0.8, 1.2, 0, 0.4, 1.6, 0, 0], 0.6);
  cluster(17.6, -2.4, [0.8, 1.2, 0, 0.4, 1.6, 0, 0], PI + 0.6);
  // watch fires on the side islands
  brazier(-19, -2.2, 0); brazier(19, 2.2, 0);
  // a toppled basalt column on each side island: waist-high cover that breaks the long diagonal over the river
  for (const s of [-1, 1]) {
    const x = s * -16, z = s * 12;
    const g = new THREE.CylinderGeometry(0.5, 0.5, 2.6, 6, 1); g.rotateZ(PI / 2); g.rotateX(0.08); g.translate(x, 0.46, z); add(M.column, g);
    for (const e of [-1, 1]) { const t = new THREE.CircleGeometry(0.47, 6); t.rotateY(e * PI / 2); t.translate(x + e * 1.312, 0.46, z); add(M.floorHi, t); }
    cbox(x - 1.3, x + 1.3, 0, 0.93, z - 0.45, z + 0.45);
    const r = new RoundedBoxGeometry(0.5, 0.3, 0.5, 2, 0.08); xf(r, x + s * 1.8, 0.12, z + 0.5, 0.6, 0.2, 0.1); add(M.column, r);      // a chip off it
  }

  // ---------- bridges ----------
  // over the lava: two dressed bridges with broken railings, one bare stone arch without rails (risky, quick)
  for (const [zc, rails] of [[-11, 1], [11, 1], [0, 0]]) {
    const hw = rails ? 2 : 1.25;
    sbox(rails ? M.blocks : M.column, LAVA[0], LAVA[1], -0.75, 0, zc - hw, zc + hw);
    vplane(rails ? M.floorHi : M.floor, LAVA[0], LAVA[1], zc - hw, zc + hw, 0.01);
    { const g = new THREE.CylinderGeometry(1.75, 1.75, hw * 2 - 0.1, 14, 1, true, PI / 2 + 0.5, PI - 1); g.rotateX(PI / 2); g.translate(11.25, -1.65, zc); add(rails ? M.blocks : M.column, g); }   // the arch under it, dipping into the lava
    if (rails) {
      for (const s of [-1, 1]) {
        const z0 = s < 0 ? zc - hw : zc + hw - 0.3, z1 = z0 + 0.3;
        const parts = s * zc > 0 ? [[LAVA[0], 10.5], [12.1, LAVA[1]]] : [[LAVA[0], LAVA[1]]];           // the outer rail has crumbled in the middle
        for (const [x0, x1] of parts) { sbox(M.carve, x0, x1, 0, 0.92, z0, z1, 0.03); vbox(M.base, x0 - 0.04, x1 + 0.04, 0.92, 1.0, z0 - 0.04, z1 + 0.04, 0.02); cbox(x0, x1, 0.92, 1.0, z0, z1); }
        if (parts.length > 1) { const g = new RoundedBoxGeometry(0.7, 0.35, 0.3, 2, 0.06); xf(g, 11.3, -0.25, zc + s * (hw + 0.5), 0.4, 0.3, 0.2); add(M.carve, g); }      // a fallen rail block, half sunk
      }
      diya(LAVA[0] + 0.15, 1.0, zc - hw + 0.15); diya(LAVA[1] - 0.15, 1.0, zc + hw - 0.15);
    }
  }
  // over the Vaitarani: flat slab bridges with low rails (the river can also be waded)
  for (const zc of [-7, 7]) {
    sbox(M.blocks, RIVER[0], RIVER[1], -0.7, 0, zc - 2, zc + 2);
    vplane(M.floorHi, RIVER[0], RIVER[1], zc - 2, zc + 2, 0.01);
    for (const s of [-1, 1]) { const z0 = s < 0 ? zc - 2 : zc + 1.7; sbox(M.carve, RIVER[0] + 0.5, RIVER[1] - 0.5, 0, 0.92, z0, z0 + 0.3, 0.03); vbox(M.base, RIVER[0] + 0.46, RIVER[1] - 0.46, 0.92, 1.0, z0 - 0.04, z0 + 0.34, 0.02); cbox(RIVER[0] + 0.46, RIVER[1] - 0.46, 0.92, 1.0, z0 - 0.04, z0 + 0.34); }
    for (const x of [RIVER[0] + 0.3, RIVER[1] - 0.3]) for (const s of [-1, 1]) diya(x, 0.03, zc + s * 1.82);
  }

  // ---------- the dais (north, y 2.5): Yama's throne ----------
  const DY = 2.5;
  cbox(-25, 25, SLAB, DY, -30, -22); vbox(M.blocks, -25, 25, SLAB, DY - 0.02, -30, -22); vplane(M.floorHi, -25, 25, -30, -22, DY);
  vbox(M.carve, -25, 25, 0, DY - 0.15, -22.06, -21.98);                                     // carved face
  vbox(M.base, -25.05, 25.05, DY - 0.15, DY + 0.03, -22.15, -21.95, 0.03);                 // lip moulding
  // stairs: six steps of 0.417 x 0.45, each a box that runs back under the dais
  function stair(x0, x1, carpet) {
    const n = 6, rise = DY / n;
    for (let i = 0; i < n; i++) {
      const top = rise * (i + 1), zf = -22 + (n - i) * 0.45;
      sbox(M.base, x0, x1, 0, top, -22, zf, 0.02);
      vplane(M.floorHi, x0 + 0.02, x1 - 0.02, zf - 0.45, zf, top + 0.012);
      if (carpet) { const g = new THREE.PlaneGeometry(2.2, 0.45); g.rotateX(-PI / 2); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), (uv.getY(k) * 0.45 + i * 0.45) / 1.4); g.translate((x0 + x1) / 2, top + 0.022, zf - 0.225); add(M.carpet, g, false);
        const r = new THREE.PlaneGeometry(2.2, rise); const uvr = r.attributes.uv; for (let k = 0; k < uvr.count; k++) uvr.setXY(k, uvr.getX(k), 0.2); r.translate((x0 + x1) / 2, top - rise / 2, zf + 0.012); add(M.carpet, r, false); }
    }
    for (const x of [x0 - 0.3, x1 + 0.3]) { sbox(M.carve, x - 0.3, x + 0.3, 0, DY + 0.9, -22.2, -21.6, 0.04); vbox(M.gold, x - 0.2, x + 0.2, DY + 0.9, DY + 1.0, -22.1, -21.7); diya(x, DY + 1.0, -21.9, 1.2); }
  }
  stair(-4.5, 4.5, true); stair(16.4, 20.6, false); stair(-20.6, -16.4, false);
  { const g = new THREE.PlaneGeometry(2.2, 7.6); g.rotateX(-PI / 2); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k) * 7.6 / 1.4); g.translate(0, DY + 0.012, -26); add(M.carpet, g, false); }   // the runner to the throne
  // dais railing between the stairs (open gaps by the stairs to jump down)
  for (const [x0, x1] of [[-15.2, -6.8], [6.8, 15.2]]) {
    sbox(M.carve, x0, x1, DY, DY + 0.95, -22.65, -22.3, 0.03); vbox(M.base, x0 - 0.04, x1 + 0.04, DY + 0.95, DY + 1.04, -22.69, -22.26, 0.02); cbox(x0, x1, DY + 0.95, DY + 1.04, -22.69, -22.26);
    diyaRow(x0 + 0.2, -22.47, x1 - 0.2, -22.47, DY + 1.04, 0.9);
  }
  // the throne: two steps, a seat of black stone, a high back with the gold wheel, buffalo horns, the danda leaning
  sbox(M.base, -3.4, 3.4, DY, DY + 0.42, -30, -25.2, 0.04);
  sbox(M.carve, -2.6, 2.6, DY + 0.42, DY + 0.84, -30, -26.1, 0.04);
  const TY = DY + 0.84;
  sbox(M.blocks, -1.15, 1.15, TY, TY + 0.52, -29.15, -27.45, 0.06);
  vbox(M.crimson, -1.0, 1.0, TY + 0.52, TY + 0.64, -29.05, -27.55, 0.05);
  for (const s of [-1, 1]) { sbox(M.carve, s > 0 ? 1.0 : -1.35, s > 0 ? 1.35 : -1.0, TY, TY + 1.05, -29.15, -27.35, 0.04); vbox(M.gold, s > 0 ? 0.98 : -1.37, s > 0 ? 1.37 : -0.98, TY + 1.05, TY + 1.13, -29.17, -27.33, 0.02); }
  sbox(M.carve, -1.4, 1.4, TY, TY + 3.4, -30, -29.15, 0.05);
  frustum(M.carve, TY + 3.4, TY + 4.0, [-1.4, 1.4, -30, -29.15], [-0.7, 0.7, -29.9, -29.3]); cbox(-1.2, 1.2, TY + 3.4, TY + 4.0, -30, -29.15);
  {
    const cz = -29.1, cy = TY + 2.45;
    const ring = new THREE.TorusGeometry(0.78, 0.07, 8, 32); ring.translate(0, cy, cz + 0.04); add(M.gold, ring);
    const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.1, 16); hub.rotateX(PI / 2); hub.translate(0, cy, cz + 0.05); add(M.gold, hub);
    for (let k = 0; k < 8; k++) { const g = new THREE.BoxGeometry(0.06, 0.66, 0.05); g.translate(0, 0.42, 0); g.rotateZ(k / 8 * TAU); g.translate(0, cy, cz + 0.04); add(M.gold, g); }
    const gem = new THREE.IcosahedronGeometry(0.11, 1); gem.translate(0, cy, cz + 0.12); add(M.violet, gem);
    for (const s of [-1, 1]) {                           // the buffalo horns crowning the back: sweeping out and up, bone-pale with gold tips
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.5, TY + 3.9, -29.55), new THREE.Vector3(s * 1.25, TY + 4.05, -29.5), new THREE.Vector3(s * 1.85, TY + 4.5, -29.4), new THREE.Vector3(s * 1.95, TY + 5.15, -29.3)]);
      const g = new THREE.TubeGeometry(curve, 14, 0.16, 8, false), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = Math.min(1, Math.max(0, (Math.abs(p.getX(i)) - 0.5) / 1.5)); const k = 1 - 0.8 * t; const c = curve.getPointAt(Math.min(1, t)); p.setXYZ(i, c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k); }
      g.computeVertexNormals(); add(M.bone, g);
      const tip = new THREE.ConeGeometry(0.045, 0.22, 8); tip.translate(s * 1.96, TY + 5.25, -29.3); add(M.gold, tip);
    }
    rod(M.iron, 1.75, TY, -27.9, 1.62, TY + 3.4, -29.0, 0.06, 8);                    // the danda resting against the throne
    lathe(M.gold, [[0.06, 0], [0.16, 0.1], [0.2, 0.28], [0.12, 0.44], [0.001, 0.5]], 1.62, TY + 3.38, -29.02, 12);
    cbox(1.55, 1.85, TY, TY + 3.4, -29.15, -27.75);
  }
  // Chitragupta's desk beside the throne: a low lectern with a stack of palm-leaf ledgers
  sbox(M.blocks, -7.2, -5.4, DY, DY + 0.8, -28.4, -27.4, 0.05);
  frustum(M.carve, DY + 0.8, DY + 1.05, [-7.25, -5.35, -28.45, -27.35], [-7.1, -5.5, -28.3, -27.5]); cbox(-7.25, -5.35, DY + 0.8, DY + 1.05, -28.45, -27.35);
  for (let k = 0; k < 5; k++) { const g = new THREE.BoxGeometry(0.62, 0.07, 0.2); xf(g, -6.3 + (R() - 0.5) * 0.04, DY + 1.09 + k * 0.075, -27.9, (R() - 0.5) * 0.2); add(M.bone, g); }
  diya(-5.6, DY + 1.05, -27.6, 1.2);
  // fire bowls on the dais, flanking the runner
  brazier(-8.2, -25.6, DY); brazier(8.2, -25.6, DY);
  // the north wall behind the dais: basalt, iron pilasters, iron spikes along the top
  vbox(M.base, -25, 25, DY, DY + 0.8, -32, -30); vbox(M.blocks, -24.97, 24.97, DY + 0.8, 6.4, -31.97, -30.03); vbox(M.carve, -25.1, 25.1, 6.4, 7.0, -32.1, -29.9, 0.03);
  cbox(-25, 25, SLAB, 7, -32, -30);
  for (let x = -24.6; x <= 24.6; x += 1.2) { const g = new THREE.ConeGeometry(0.09, 0.55, 4); xf(g, x, 7.27, -31); add(M.iron, g); }
  for (const x of [-24, -18, -12, -6, 6, 12, 18, 24]) {
    sbox(M.iron, x - 0.42, x + 0.42, DY, 7.4, -30.5, -30, 0.03);
    vbox(M.gold, x - 0.48, x + 0.48, 6.0, 6.16, -30.56, -29.96); vbox(M.carve, x - 0.55, x + 0.55, 7.4, 7.7, -30.6, -29.9, 0.03); cbox(x - 0.55, x + 0.55, 7.4, 7.7, -30.6, -30);
    if (x !== -6 && x !== 24) swagChain(x, 6.9, -30.6, x + 6, 6.9, -30.6, 0.9);       // no swag across the throne bay
  }
  for (const x of [-21, -15, 15, 21]) banner(x, 6.1, -29.88, 0, 1.3, 3.0, x < 0 ? 0 : 1);
  // the scales of judgment, above the wall behind the throne: a great iron post, a gold beam that never quite settles
  const SZ = -34.5;
  sbox(M.blocks, -3, 3, SLAB, 7.5, -37, -32, 0.06); vbox(M.carve, -3.15, 3.15, 7.5, 8.1, -37.15, -31.85, 0.04); cbox(-3.15, 3.15, 7.5, 8.1, -37.15, -31.85);
  lathe(M.iron, [[0.001, 0], [1.2, 0], [1.2, 0.3], [0.8, 0.6], [0.6, 1.0], [0.5, 8.8], [0.7, 9.0], [0.62, 9.3], [0.001, 9.3]], 0, 8.1, SZ, 16);
  cdisc(0, SZ, 8.1, 17.4, 0.62, 0.1);
  const scales = new THREE.Group(); scales.position.set(0, 17.6, SZ); root.add(scales);
  {
    const gold = [], iron = [];
    const P = (arr, g) => arr.push(clean(g));
    { const g = new THREE.CylinderGeometry(0.16, 0.16, 14, 10); g.rotateZ(PI / 2); P(gold, g); }
    for (const s of [-1, 1]) { const g = new THREE.SphereGeometry(0.3, 12, 8); g.translate(s * 7, 0, 0); P(gold, g); }
    { const g = new THREE.TorusGeometry(0.75, 0.1, 8, 28); P(gold, g); const h = new THREE.SphereGeometry(0.36, 14, 10); P(gold, h); }
    for (let k = 0; k < 8; k++) { const g = new THREE.BoxGeometry(0.06, 0.5, 0.06); g.translate(0, 0.48, 0); g.rotateZ(k / 8 * TAU); P(gold, g); }
    for (const s of [-1, 1]) {                         // three chains to each pan, the pan a wide shallow dish
      for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; const g = new THREE.CylinderGeometry(0.03, 0.03, 4.7, 4, 1, true); _a.set(s * 7, -0.1, 0); _b.set(s * 7 + Math.cos(a) * 1.55, -4.85, Math.sin(a) * 1.55); const L = _a.distanceTo(_b); g.scale(1, L / 4.7, 1); _q.setFromUnitVectors(_up, _b.clone().sub(_a).normalize()); g.applyQuaternion(_q); g.translate((_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2); P(iron, g); }
      const pan = new THREE.LatheGeometry([[0.001, -0.35], [0.8, -0.3], [1.45, -0.08], [1.7, 0.08], [1.62, 0.12], [1.3, 0], [0.001, -0.2]].map(([r, h]) => new THREE.Vector2(r, h)), 24); pan.translate(s * 7, -4.9, 0); P(gold, pan);
    }
    const gm = new THREE.Mesh(mergeGeometries(gold), M.gold), im = new THREE.Mesh(mergeGeometries(iron), M.iron);
    for (const m of [gm, im]) { m.castShadow = true; m.receiveShadow = true; scales.add(m); }
    cbox(-7.4, 7.4, 17.3, 17.9, SZ - 0.4, SZ + 0.4);
    for (const s of [-1, 1]) cbox(s * 7 - 1.8, s * 7 + 1.8, 17.6 - 5.4, 17.6 - 4.6, SZ - 1.8, SZ + 1.8);
  }
  // corner towers of the dais at the open ends
  for (const s of [-1, 1]) {
    const x = s * 23.6;
    sbox(M.blocks, x - 1.1, x + 1.1, DY, 9.5, -31.9, -29.7, 0.05); vbox(M.carve, x - 1.25, x + 1.25, 9.5, 10.1, -32.05, -29.55, 0.04); cbox(x - 1.25, x + 1.25, 9.5, 10.1, -32.05, -29.55);
    for (let k = 0; k < 5; k++) { const g = new THREE.ConeGeometry(0.12, 0.7, 4); xf(g, x - 1 + k * 0.5, 10.45, -30.8); add(M.iron, g); }
  }

  // ---------- the south terrace (y 1.26) and the gate of Yamapuri ----------
  const SY = 1.26;
  cbox(-25, 25, SLAB, SY, 22, 27.5); vbox(M.blocks, -25, 25, SLAB, SY - 0.02, 22, 27.5); vplane(M.floorHi, -25, 25, 22, 27.5, SY);
  vbox(M.carve, -25, 25, 0, SY - 0.1, 21.98, 22.06); vbox(M.base, -25.05, 25.05, SY - 0.1, SY + 0.03, 21.95, 22.12, 0.03);
  function terraceStair(x0, x1) {
    for (let i = 0; i < 3; i++) { const top = 0.42 * (i + 1), zf = 22 - (3 - i) * 0.5; sbox(M.base, x0, x1, 0, top, zf, 22, 0.02); vplane(M.floorHi, x0 + 0.02, x1 - 0.02, zf, zf + 0.5, top + 0.012); }
    for (const x of [x0 - 0.25, x1 + 0.25]) { sbox(M.carve, x - 0.25, x + 0.25, 0, SY + 0.7, 21.5, 22.1, 0.04); diya(x, SY + 0.7, 21.8, 1.1); }
  }
  terraceStair(-5, 5); terraceStair(15.5, 21.5); terraceStair(-21.5, -15.5);
  // south wall with the gate: iron doors studded with gold, a pointed arch of carved stone, watch-fire towers. Two
  // posterns (x +-13) go through it and down five steps to the lower court of Chitragupta (y -0.8) behind it.
  const PX = 13, PW = 1.3, CY = -0.8;          // court rises: 0.412 down the posterns, 0.41 from the bank, 0.4 from the field (under the 0.42 step)
  for (const [x0, x1] of [[-25, -PX - PW], [-PX + PW, -3.6], [3.6, PX - PW], [PX + PW, 25]]) {
    vbox(M.base, x0, x1, SY, SY + 0.8, 27.1, 29); cbox(x0, x1, SY, SY + 0.8, 27.1, 27.5);          // a plinth ledge on the terrace side (the lamps stand on it)
    vbox(M.blocks, Math.max(x0, -24.97), Math.min(x1, 24.97), SY + 0.8, 7.4, 27.53, 28.97);
    vbox(M.base, x0, x1, CY - 0.02, SY + 0.8, 28.97, 29.3, 0.03);                                     // its foot on the court side
    cbox(x0, x1, SLAB, 8.0, 27.5, 29); cbox(x0, x1, CY, SY + 0.8, 29, 29.3);
  }
  vbox(M.carve, -25.1, 25.1, 7.4, 8.0, 27.4, 29.1, 0.03);
  cbox(-3.6, 3.6, SLAB, SY, 27.5, 29);
  for (const s of [-1, 1]) {
    const x0 = s * PX - PW, x1 = s * PX + PW, PH = SY + 3.3;
    cbox(x0, x1, SLAB, SY, 27.5, 29); vbox(M.blocks, x0, x1, SLAB, SY - 0.02, 27.5, 29); vplane(M.floorHi, x0, x1, 27.5, 29, SY);
    vbox(M.blocks, x0, x1, PH, 7.4, 27.53, 28.97); cbox(x0, x1, PH, 8.0, 27.5, 29);
    for (const x of [x0, x1]) vbox(M.carve, x - 0.14, x + 0.14, SY, PH + 0.2, 27.42, 29.08, 0.03);       // carved jambs, both faces
    for (const zf of [27.47, 29.03]) { const g = new THREE.RingGeometry(PW - 0.02, PW + 0.32, 18, 1, 0, PI); g.scale(1, 0.7, 1); g.translate(s * PX, PH, zf); add(M.carve, g); }
    vbox(M.gold, x0 - 0.05, x1 + 0.05, PH + 0.2, PH + 0.3, 27.38, 27.46);
    // the steps down to the court (rise 0.42, 0.5 deep), with stepped cheek walls
    for (let i = 0; i < 4; i++) { const top = Math.round((SY - 0.412 * (i + 1)) * 1000) / 1000, z0 = 29 + i * 0.5; sbox(M.base, x0, x1, SLAB, top, z0, z0 + 0.5, 0.02); vplane(M.floorHi, x0 + 0.02, x1 - 0.02, z0, z0 + 0.5, top + 0.012); }
    for (const [cx0, cx1] of [[x0 - 0.36, x0], [x1, x1 + 0.36]]) { sbox(M.carve, cx0, cx1, CY, SY + 0.35, 29.3, 30.3, 0.03); sbox(M.carve, cx0, cx1, CY, 0.45, 30.3, 31.2, 0.03); }
    diya(x0 - 0.18, 0.45, 31.0); diya(x1 + 0.18, 0.45, 31.0);
  }
  for (let x = -24.6; x <= 24.6; x += 1.2) { const g = new THREE.ConeGeometry(0.09, 0.55, 4); xf(g, x, 8.27, 28.25); add(M.iron, g); }
  vbox(M.blocks, -3.6, 3.6, 6.6, 7.4, 27.53, 28.97); cbox(-3.6, 3.6, 6.6, 8.0, 27.5, 29);
  sbox(M.iron, -3.2, 3.2, SY, 6.6, 28.25, 28.6);                         // the doors (recessed: their own collider is their face)
  vbox(M.iron, -3.6, 3.6, SY, 6.6, 28.6, 28.97); cbox(-3.6, 3.6, SY, 6.6, 28.25, 29);          // the back of the doors, seen from the court
  vbox(M.base, -3.6, 3.6, CY - 0.02, SY, 28.97, 29.3, 0.03); cbox(-3.6, 3.6, CY, SY, 29, 29.3);
  for (let j = 0; j < 4; j++) vbox(M.gold, -3.3, 3.3, SY + 0.6 + j * 1.5, SY + 0.7 + j * 1.5, 28.97, 29.0);
  for (const s of [-1, 1]) { sbox(M.carve, s > 0 ? 3.2 : -3.6, s > 0 ? 3.6 : -3.2, SY, 6.6, 27.5, 28.25, 0.03); }
  vbox(M.gold, -0.05, 0.05, SY + 0.2, 6.4, 28.18, 28.25);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) for (const s of [-1, 1]) { const g = new THREE.SphereGeometry(0.07, 6, 4); g.translate(s * (0.45 + i * 0.5), SY + 0.6 + j * 0.6, 28.22); add(M.gold, g); }
  for (const s of [-1, 1]) { const g = new THREE.TorusGeometry(0.28, 0.05, 6, 16); g.translate(s * 0.5, SY + 2.6, 28.16); add(M.gold, g); }
  { const g = new THREE.RingGeometry(3.2, 3.6, 24, 1, 0, PI); g.scale(1, 0.55, 1); g.translate(0, 6.6, 27.49); add(M.carve, g); }
  for (const s of [-1, 1]) {                                           // the towers, a fire basket on each
    const x = s * 5.6;
    sbox(M.blocks, x - 0.95, x + 0.95, SY, 6.8, 25.7, 27.5, 0.05); vbox(M.carve, x - 1.1, x + 1.1, 6.8, 7.3, 25.55, 27.6, 0.04); cbox(x - 1.1, x + 1.1, 6.8, 7.3, 25.55, 27.5);
    vbox(M.carve, x - 1.0, x + 1.0, SY, SY + 0.6, 25.6, 27.5, 0.03);
    lathe(M.iron, [[0.001, 0], [0.4, 0], [0.75, 0.3], [0.82, 0.55], [0.72, 0.56], [0.001, 0.36]], x, 7.3, 26.55, 14);
    cbox(x - 0.8, x + 0.8, 7.3, 7.85, 25.75, 27.35);
    fire(x, 7.68, 26.55, 1.6);
    braziers.push({ x, y: 8.4, z: 26.55, r: 0.9 });
    glows.push([x, SY + 0.02, 24.6, 3.4, 1, 0.42, 0.12, 1]);
  }
  for (const x of [-20.5, 20.5]) banner(x, 7.2, 27.38, PI, 1.3, 3.2, 0);
  for (const x of [-9, 9, -16, 16]) diyaRow(x - 0.6, 27.3, x + 0.6, 27.3, SY + 0.8, 0.6);
  // terrace railing at the open ends, broken
  for (const s of [-1, 1]) { const x = s * 24.75; sbox(M.carve, x - 0.25, x + 0.25, SY, SY + 0.9, 23.2, 25.2, 0.03); sbox(M.carve, x - 0.25, x + 0.25, SY, SY + 0.5, 25.2, 25.9, 0.03); }

  // ---------- the colonnades: iron pillars along the open edges, lintels, chains and banners hanging ----------
  const COLZ = [-18, -9, 0, 9, 18];
  for (const s of [-1, 1]) {
    const x = s * 22.6;
    for (const z of COLZ) ironPillar(x, z, 0, 8.6, 0.5);
    sbox(M.iron, x - 0.45, x + 0.45, 8.6, 9.3, -18.9, 18.9, 0.03);
    vbox(M.carve, x - 0.55, x + 0.55, 9.3, 9.6, -19.0, 19.0, 0.03); cbox(x - 0.55, x + 0.55, 9.3, 9.6, -19.0, 19.0);
    for (let z = -18.6; z <= 18.6; z += 1.0) { const g = new THREE.ConeGeometry(0.07, 0.45, 4); xf(g, x, 9.82, z); add(M.iron, g); }
    for (let i = 0; i + 1 < COLZ.length; i++) {
      const zm = (COLZ[i] + COLZ[i + 1]) / 2;
      chain(x - s * 0.1, 8.6, zm - 2.4, 3.2 + R() * 1.4); chain(x - s * 0.1, 8.6, zm + 2.4, 3.2 + R() * 1.4);
      swagChain(x - s * 0.3, 8.55, COLZ[i] + 0.6, x - s * 0.3, 8.55, COLZ[i + 1] - 0.6, 1.2);
      banner(x - s * 0.5, 8.5, zm, s > 0 ? -PI / 2 : PI / 2, 1.1, 3.4, (i + (s > 0 ? 1 : 0)) & 1);
    }
  }
  // broken parapets at the very edge, between the pillars (gaps left open for ring-outs)
  for (const s of [-1, 1]) {
    const x = s * 24.75;
    for (const [z0, z1] of [[-16.2, -12.6], [1.8, 5.2], [10.8, 14.4]]) {
      const zz0 = s > 0 ? z0 : -z1, zz1 = s > 0 ? z1 : -z0;
      sbox(M.carve, x - 0.25, x + 0.25, 0, 0.92, zz0, zz1 - 0.7, 0.03); sbox(M.carve, x - 0.25, x + 0.25, 0, 0.45, zz1 - 0.7, zz1, 0.03);
      const g = new RoundedBoxGeometry(0.6, 0.4, 0.8, 2, 0.08); xf(g, x + s * 0.9, -0.9, zz1 + 0.6, R(), 0.4, 0.3); add(M.carve, g);
    }
  }

  // ---------- cliffs under the islands and the abyss ----------
  for (const s of [-1, 1]) {
    for (let k = 0; k < 9; k++) {                                     // jagged basalt under the open edges, tapering inward as it falls away
      const z = -27 + k * 6.5 + (R() - 0.5) * 2, y0 = -8 - R() * 4;
      const g = new THREE.CylinderGeometry(2.6 + R(), 0.4, 18 + R() * 10, 6, 3); const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + hash3(i, k, s) * 0.5), p.getY(i), p.getZ(i) * (0.8 + hash3(k, i, s) * 0.5));
      g.translate(s * (22.5 - R() * 3), y0 - 9, z); add(M.cliff, g);
    }
    vbox(M.cliff, s > 0 ? 23.5 : -25, s > 0 ? 25 : -23.5, SLAB - 6, SLAB, -30, 27.5);
  }
  vbox(M.cliff, -25, 25, SLAB - 5, SLAB, 27.5, 29.5); vbox(M.cliff, -25, 25, SLAB - 5, SLAB, -37, -22);

  // ======================================================================
  // ---------- round 4: the districts round the hall ----------
  // a floor block from the abyss slab to its top, dressed with a floor plane (the block stops 2 cm under the plane)
  function slab(x0, x1, z0, z1, top, mat = M.floor) { cbox(x0, x1, SLAB, top, z0, z1); vbox(M.blocks, x0, x1, SLAB, top - 0.02, z0, z1); vplane(mat, x0, x1, z0, z1, top); }
  // jagged basalt hanging under an open edge, along x (ax 'x') or along z
  function crags(along, a0, a1, at, n, seed) {
    for (let k = 0; k < n; k++) {
      const u = a0 + (a1 - a0) * (k + 0.5) / n + (hash3(k, seed, 1) - 0.5) * 2, y0 = -8 - hash3(seed, k, 2) * 4;
      const g = new THREE.CylinderGeometry(2.4 + hash3(k, seed, 3), 0.4, 16 + hash3(k, seed, 4) * 10, 6, 3), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + hash3(i, k, seed) * 0.5), p.getY(i), p.getZ(i) * (0.8 + hash3(k, i, seed) * 0.5));
      if (along === 'x') g.translate(u, y0 - 9, at); else g.translate(at, y0 - 9, u);
      add(M.cliff, g);
    }
  }
  const BY = 0.84, RIV2 = [-31, -25, -22, 22];

  // ---- west: the wide Vaitarani (wadeable, 0.4 deep, open to the abyss at both ends) and its far bank with the ferry
  cbox(RIV2[0], RIV2[1], SLAB, BED, RIV2[2], RIV2[3]); vbox(M.blocks, RIV2[0], RIV2[1], SLAB, BED - 0.02, RIV2[2], RIV2[3]); vplane(M.base, RIV2[0], RIV2[1], RIV2[2], RIV2[3], BED);
  vbox(M.base, -25.1, -24.9, -0.45, 0.025, RIV2[2], RIV2[3], 0.03);                                // the hall's kerb on this side
  for (const z of [RIV2[2], RIV2[3]]) vbox(M.carve, RIV2[0], RIV2[1], -0.9, BED - 0.03, z - 0.12, z + 0.12);   // the worn sill where it pours away
  // the ghat: two broad steps down from the bank into the water
  sbox(M.base, -31.6, -31, SLAB, 0, RIV2[2], RIV2[3], 0.02); vplane(M.floorHi, -31.58, -31.02, RIV2[2], RIV2[3], 0.012);
  sbox(M.base, -32.2, -31.6, SLAB, 0.42, RIV2[2], RIV2[3], 0.02); vplane(M.floorHi, -32.18, -31.62, RIV2[2], RIV2[3], 0.432);
  slab(-46, -32.2, -30, 29, BY, M.bank);
  for (const [z0, z1] of [[-24, -19], [-9, -4.5], [8, 13], [20, 24]]) { sbox(M.carve, -46, -45.5, BY, BY + 0.55, z0, z1, 0.03); }   // the last kerbs before the drop
  vbox(M.cliff, -46, -44.5, SLAB - 6, SLAB, -30, 29); vbox(M.cliff, -46, -32.2, SLAB - 6, SLAB, -30, -28.5); crags('z', -29, 28, -44.5, 9, 11); crags('x', -45, -33, -29.5, 3, 12);
  // the ferry landing: a stone pier, the black ferry moored beside it, its stern lantern
  sbox(M.blocks, -31, -27.4, -1.2, 0, -1.7, 1.7, 0.04); vplane(M.floorHi, -30.98, -27.42, -1.68, 1.68, 0.012);
  for (const z of [-1.4, 1.4]) vcyl(M.carve, -27.75, z, -1.0, -0.05, 0.28, 8);
  {
    const fx = -28.75, fz = 5.7, hw = 1.05, hl = 3.4;
    const hull = new THREE.SphereGeometry(1, 20, 8, 0, TAU, PI / 2, PI / 2); hull.scale(hw, 0.62, hl); hull.translate(fx, 0.12, fz); add(M.wood, hull, false);
    vplane(M.wood, fx - hw * 0.86, fx + hw * 0.86, fz - hl * 0.8, fz + hl * 0.8, 0.0);                       // the deck boards
    for (let i = 0; i < 24; i++) { const a0 = i / 24 * TAU, a1 = (i + 1) / 24 * TAU; rod(M.wood, fx + Math.cos(a0) * hw, 0.14, fz + Math.sin(a0) * hl, fx + Math.cos(a1) * hw, 0.14, fz + Math.sin(a1) * hl, 0.06, 5); }
    for (const z of [fz - 1.8, fz, fz + 1.8]) vbox(M.wood, fx - hw * 0.92, fx + hw * 0.92, 0.18, 0.28, z - 0.16, z + 0.16);   // thwarts
    for (const e of [-1, 1]) {                                     // the prow and stern posts curling up and in
      const pts = [[0, 0.1, 0], [0, 0.6, 0.18], [0, 1.15, 0.26], [0, 1.55, 0.12], [0, 1.7, -0.12]];
      for (let i = 0; i + 1 < pts.length; i++) rod(M.wood, fx, pts[i][1], fz + e * (hl - 0.05 + pts[i][2]), fx, pts[i + 1][1], fz + e * (hl - 0.05 + pts[i + 1][2]), 0.09 - i * 0.012, 6);
      vcyl(M.gold, fx, fz + e * (hl - 0.17), 1.66, 1.78, 0.07, 8);
    }
    rod(M.wood, fx + 0.5, 0.3, fz - 1.2, fx - 0.2, 0.3, fz + 2.6, 0.04, 5); vbox(M.wood, fx - 0.36, fx - 0.04, 0.26, 0.32, fz + 2.4, fz + 3.0);     // the oar shipped
    rod(M.iron, fx, 0.2, fz + hl - 0.6, fx, 1.6, fz + hl - 0.6, 0.03, 5); rod(M.iron, fx, 1.6, fz + hl - 0.6, fx, 1.6, fz + hl - 0.25, 0.025, 4);
    chain(fx, 1.6, fz + hl - 0.25, 0.2, 0.4); lathe(M.iron, [[0.001, 0], [0.07, 0], [0.09, 0.08], [0.06, 0.12], [0.001, 0.1]], fx, 1.28, fz + hl - 0.25, 8);
    fire(fx, 1.36, fz + hl - 0.25, 0.7, 'torch');
    cbox(fx - hw * 0.9, fx + hw * 0.9, BED, 0, fz - hl * 0.85, fz + hl * 0.85);
    swagChain(-27.75, 0.35, 1.4, fx + 0.4, 0.2, fz - hl + 0.4, 0.25);                                        // moored to the pier
    glows.push([fx, 0.02, fz + hl - 0.25, 2.0, 1, 0.5, 0.18, 0]);
  }
  cluster(-40.6, -9.2, [1.2, 0.8, 1.6, 0.4, 0, 0.8, 0.4], 0.4, BY);
  cluster(-39.8, 16.4, [0.8, 1.6, 1.2, 0.4, 0.8, 0, 0], 2.2, BY);

  // ---- east: three causeways over the fire sea, the field of iron pillars and chains, the fire platform
  for (const [zc, hw, rails] of [[-20.6, 1.3, 0], [-4.5, 2, 1], [20.5, 1.3, 0]]) {
    sbox(rails ? M.blocks : M.column, 25, 30, -0.9, 0, zc - hw, zc + hw); vplane(rails ? M.floorHi : M.floor, 25, 30, zc - hw, zc + hw, 0.01);
    { const g = new THREE.CylinderGeometry(3.2, 3.2, hw * 2 - 0.1, 16, 1, true, PI / 2 + 0.66, PI - 1.32); g.rotateX(PI / 2); g.translate(27.5, -3.6, zc); add(rails ? M.blocks : M.column, g); }   // the arch under it
    if (rails) for (const s of [-1, 1]) {
      const z0 = s < 0 ? zc - hw : zc + hw - 0.3;
      for (const [x0, x1] of s < 0 ? [[25.2, 26.6], [28.4, 29.8]] : [[25.2, 29.8]]) { sbox(M.carve, x0, x1, 0, 0.92, z0, z0 + 0.3, 0.03); vbox(M.base, x0 - 0.04, x1 + 0.04, 0.92, 1.0, z0 - 0.04, z0 + 0.34, 0.02); cbox(x0, x1, 0.92, 1.0, z0, z0 + 0.3); }
    }
    diya(25.25, 0.01, zc - hw + 0.2); diya(25.25, 0.01, zc + hw - 0.2);
  }
  slab(30, 46, -28, 29, 0);
  vbox(M.cliff, 44.5, 46, SLAB - 6, SLAB, -28, 29); vbox(M.cliff, 30, 46, SLAB - 6, SLAB, -28, -26.5); crags('z', -27, 28, 44.6, 9, 21); crags('x', 31, 45, -27.6, 3, 22);
  vbox(M.cliff, 30, 31.5, SLAB - 6, SLAB, -28, 29);
  for (const [z0, z1] of [[-26, -21], [-12, -7], [9, 12.5], [24, 27.5]]) { sbox(M.carve, 45.5, 46, 0, 0.55, z0, z1, 0.03); }
  const FPX = [33.5, 42.5], FPZ = [-22, -13, -4, 5, 14, 23];
  for (const x of FPX) for (const z of FPZ) ironPillar(x, z, 0, 7.4, 0.42);
  for (const x of FPX) for (let i = 0; i + 1 < FPZ.length; i++) {
    swagChain(x, 6.95, FPZ[i] + 0.8, x, 6.95, FPZ[i + 1] - 0.8, 1.7);
    chain(x + (x < 38 ? 0.62 : -0.62), 6.3, (FPZ[i] + FPZ[i + 1]) / 2 + (R() - 0.5) * 3, 2.4 + R() * 2.2);
  }
  for (const z of [-13, 14]) swagChain(FPX[0] + 0.8, 6.95, z, FPX[1] - 0.8, 6.95, z, 2.6);
  const FX = 38, FZ = 0.5;                                            // the fire platform: three steps up to a great iron bowl
  for (const [h, e] of [[0.4, 3.2], [0.8, 2.45], [1.2, 1.7]]) { sbox(M.base, FX - e, FX + e, 0, h, FZ - e, FZ + e, 0.03); vplane(M.floorHi, FX - e + 0.03, FX + e - 0.03, FZ - e + 0.03, FZ + e - 0.03, h + 0.012); }
  brazier(FX, FZ, 1.2, 1.35, 'pyre');
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) diya(FX + dx * 2.85, 0.41, FZ + dz * 2.85, 1.3);

  // ---- south: the lower court of Chitragupta (y -0.8), joined to the far bank and the field at its ends
  slab(-44, 44, 29.8, 45, CY, M.floorHi); slab(-32, 32, 29, 29.8, CY, M.floorHi);
  for (const [z0, z1, top] of [[29, 29.4, 0.43], [29.4, 29.8, 0.02], [29.8, 30.3, -0.39]]) { sbox(M.base, -44, -32, SLAB, top, z0, z1, 0.02); vplane(M.floorHi, -43.98, -32.02, z0, z1, top + 0.012); }
  sbox(M.base, 32, 44, SLAB, -0.4, 29, 29.8, 0.02); vplane(M.floorHi, 32.02, 43.98, 29, 29.8, -0.388);
  vbox(M.cliff, -44, 44, SLAB - 6, SLAB, 43.5, 45); vbox(M.cliff, -44, -42.5, SLAB - 6, SLAB, 29.8, 45); vbox(M.cliff, 42.5, 44, SLAB - 6, SLAB, 29.8, 45);
  crags('x', -43, 43, 44.6, 12, 31);
  for (const [x0, x1] of [[-40, -33], [-22, -15], [-6, 6], [15, 22], [33, 40]]) sbox(M.carve, x0, x1, CY, CY + 0.55, 44.5, 45, 0.03);
  // Chitragupta's seat facing the posterns: a two-step dais, his long desk of ledgers, the seat, a canopy on iron posts
  {
    const cz = 41.6, t1 = CY + 0.41, t2 = CY + 0.82;
    sbox(M.base, -5.5, 5.5, CY, t1, cz - 3, 45, 0.03); vplane(M.floorHi, -5.47, 5.47, cz - 2.97, 44.97, t1 + 0.012);
    sbox(M.carve, -4.6, 4.6, t1, t2, cz - 2.2, 45, 0.03); vplane(M.carpet, -1.1, 1.1, cz - 2.18, 44.9, t2 + 0.012);
    sbox(M.wood, -2.2, 2.2, t2, t2 + 0.82, cz - 1.55, cz - 0.85, 0.04); vbox(M.gold, -2.26, 2.26, t2 + 0.82, t2 + 0.88, cz - 1.6, cz - 0.8);
    for (let k = 0; k < 9; k++) { const g = new THREE.BoxGeometry(0.62, 0.07, 0.22); xf(g, -1.6 + (k % 3) * 0.12 + Math.floor(k / 3) * 1.25, t2 + 0.92 + (k % 3) * 0.075, cz - 1.2, (hash3(k, 1, 2) - 0.5) * 0.3); add(M.bone, g); }
    lathe(M.gold, [[0.001, 0], [0.09, 0], [0.11, 0.08], [0.06, 0.13], [0.07, 0.16], [0.001, 0.16]], 1.6, t2 + 0.88, cz - 1.2, 10);
    rod(M.gold, 1.62, t2 + 1.0, cz - 1.2, 1.9, t2 + 1.4, cz - 1.0, 0.012, 4);                      // the stylus in the inkpot
    sbox(M.blocks, -1.1, 1.1, t2, t2 + 0.5, cz + 0.2, cz + 1.4, 0.06); vbox(M.crimson, -0.95, 0.95, t2 + 0.5, t2 + 0.6, cz + 0.3, cz + 1.3, 0.04);
    sbox(M.carve, -1.15, 1.15, t2, t2 + 2.1, cz + 1.4, cz + 1.75, 0.04); { const ring = new THREE.TorusGeometry(0.5, 0.05, 8, 28); ring.translate(0, t2 + 1.45, cz + 1.38); add(M.gold, ring); }
    const roof = t2 + 4.1;
    for (const [px, pz] of [[-3.7, cz - 2.0], [3.7, cz - 2.0], [-3.7, cz + 2.6], [3.7, cz + 2.6]]) { vcyl(M.iron, px, pz, t2, roof, 0.13, 8); cdisc(px, pz, t2, roof, 0.14, 0.05); vcyl(M.gold, px, pz, roof - 0.5, roof - 0.38, 0.17, 8); }
    sbox(M.carve, -4.2, 4.2, roof, roof + 0.3, cz - 2.5, cz + 3.1, 0.04);
    frustum(M.iron, roof + 0.3, roof + 1.1, [-4.2, 4.2, cz - 2.5, cz + 3.1], [-1.2, 1.2, cz - 0.4, cz + 1.0]); cbox(-3.2, 3.2, roof + 0.3, roof + 0.7, cz - 1.6, cz + 2.2);
    lathe(M.gold, [[0.001, 0], [0.3, 0], [0.36, 0.18], [0.22, 0.36], [0.12, 0.6], [0.001, 0.72]], 0, roof + 1.1, cz + 0.3, 12);
    for (const s of [-1, 1]) banner(s * 3.7, roof - 0.15, cz + 2.6 - 0.18, PI, 1.0, 2.2, 1);
    diya(-2.0, t2 + 0.88, cz - 1.5, 1.2); diya(2.0, t2 + 0.88, cz - 1.5, 1.2);
  }
  for (const s of [-1, 1]) brazier(s * 9.4, 43.2, CY, 0.9);

  // r6: the basalt read as black under any fill (albedo ~0.04 linear); a third lighter it is still dark stone, now with relief
  for (const k of ['floor', 'floorHi', 'blocks', 'base', 'carve', 'bank']) M[k].color.multiplyScalar(1.35);
  // ---------- destructible props (destruct.js, ROUND4 section 6) and every fire (flames.js, section 7) ----------
  const F = createFlames(scene, { max: 640 });
  const STY = { stone: '#6a5a58', stone2: '#4a3e3c', wood: '#5a3e30', bark: '#3e2e26', leaf: '#64503a', metal: '#86683e', clay: '#6e3a28', cloth: '#6a1618' };
  const D = createDestruct(root, { colliders, groundAt, killY: -12 }, { style: STY });      // its own fire: flames.js seats a burning prop's flames inside the trunk, where the bark hides them
  // a prop of a built-in kind recoloured part by part (bone-white trunks, iron pillars, record stacks of palm-leaf
  // bundles): destruct.js keeps one palette per realm, so the colour is rewritten in its instance buffer here
  const _tc = new THREE.Color();
  function recolor(p, map) {
    for (const t of p.parts) {
      const to = map[t.hex]; if (!to || !t.P || !t.P.mesh) continue;
      t.hex = to; _tc.set(to).multiplyScalar(t.k); t.P.mesh.instanceColor.setXYZ(t.i, _tc.r, _tc.g, _tc.b); t.P.dirty = true; t.P.mesh.instanceColor.needsUpdate = true;
    }
    return p;
  }
  const BONE = { [STY.bark]: '#cfc4ae' }, DUTA = { [STY.metal]: '#6e5c62' }, IRON = { [STY.stone]: '#545058', [STY.stone2]: '#5a4630' }, LEDGER = { [STY.stone]: '#bfae88', [STY.stone2]: '#3c2a22' };
  const lampFires = [];                 // [prop, record]: a lamp's fire goes out when the lamp falls
  const prop = (kind, x, z, y, yaw = 0, s = 1, extra) => D.add({ kind, x, y, z, yaw, s, ...extra });
  const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);          // yaw that turns a prop's front (+z) toward a point
  // the hall: offering urns and ledger chests where the jars and crates stood, burnt trees on the side islands
  for (const [k, x, z, y] of [[0, -7.7, -4.0, 0], [1, -7.9, -2.6, 0], [0, 7.7, 4.0, 0], [1, 7.9, 2.6, 0], [1, -15.6, -20.6, 0], [0, -14.6, -21.0, 0], [1, 14.1, 20.0, 0], [0, 14.4, 21.3, 0],
    [0, 23.6, 6.4, 0], [1, -23.6, -6.4, 0], [1, -11.0, -28.6, DY], [0, -12.1, -29.0, DY], [1, 11.0, -28.6, DY], [0, 12.1, -29.0, DY], [2, -19.5, 26.0, SY], [0, -18.3, 26.4, SY], [2, 19.5, 26.0, SY], [0, 18.3, 26.4, SY]])
    prop(k === 0 ? 'urn' : 'crate', x, z, y, (x * 7.3 + z) % TAU, k === 0 ? 0.85 : k === 2 ? 1.25 : 0.95);
  prop('tree', -19.6, -7.4, 0, 0.6, 1, { variant: 'bare' }); prop('tree', 19.6, 7.4, 0, 2.4, 1, { variant: 'bare' });
  // the far bank
  prop('arch', -34.4, 0, BY, PI / 2, 1);
  for (const z of [-4.5, 4.5]) recolor(prop('idol', -34.4, z, BY, PI / 2, 1.9, { topple: true, hp: 160 }), DUTA);        // Yamadutas, dark messengers of Yama, guard the landing
  for (const z of [-1.25, 1.25]) prop('pillar', -28.0, z, 0, 0, 0.36, { hp: 60 });                   // the ferry's mooring posts
  for (const [x, z, yaw] of [[-37.5, -18.2, 0.4], [-43.2, 11.6, 1.9], [-36.6, 22.6, 3.1], [-44, -26.4, 5.2]]) prop('tree', x, z, BY, yaw, 1.05, { variant: 'bare' });
  for (const [x, z, yaw] of [[-43.6, -15.2, 2.2], [-37.2, 8.6, 0.9]]) recolor(prop('tree', x, z, BY, yaw, 1.15, { variant: 'bare' }), BONE);
  for (const [x, z] of [[-44, -2.2], [-35.6, -25.2], [-41.6, 24.4]]) prop('rock', x, z, BY, x + z, 0.95);
  for (const [x, z] of [[-33.3, -6.8], [-33.3, 7.0], [-38.8, -3.2]]) prop('urn', x, z, BY, x * z, 0.9);
  for (const [x, z] of [[-33.6, -11.6], [-33.6, 12.2], [-44.6, 5.6]]) lampFires.push([prop('lamp', x, z, BY, 0, 1.05), 1.05]);
  prop('shrine', -42.2, 3.2, BY, PI / 2, 1);
  // the field
  for (const [x, z] of [[31.8, -16.5], [37.8, -18.2], [31.8, 10.2], [37.8, 11.8], [44.4, -9], [44.4, 18.4]]) recolor(prop('pillar', x, z, 0, 0.3, 1.0), IRON);
  prop('wall', 38, -25.6, 0, 0, 1); prop('wall', 38, 26.4, 0, 0, 1); prop('wall', 32.4, -10.8, 0, PI / 2, 1);
  recolor(prop('idol', 35.6, -7.4, 0, face(35.6, -7.4, FX, FZ), 1.9, { topple: true, hp: 160 }), DUTA); recolor(prop('idol', 40.4, 8.2, 0, face(40.4, 8.2, FX, FZ), 1.9, { topple: true, hp: 160 }), DUTA);
  prop('tree', 44.6, -24.4, 0, 1.2, 1.05, { variant: 'bare' }); recolor(prop('tree', 31.4, 25.2, 0, 4.1, 1.15, { variant: 'bare' }), BONE);
  for (const [x, z] of [[44.6, 0.5], [31.4, 3.4]]) lampFires.push([prop('lamp', x, z, 0, 0, 1.05), 1.05]);
  prop('rock', 43.2, -16, 0, 1.7, 1.0); prop('rock', 33, 18.8, 0, 0.4, 0.9);
  prop('urn', 41, -21.4, 0, 0.2, 0.9); prop('urn', 35, 20.6, 0, 1.4, 0.9);
  // the lower court
  for (const [x, z, yaw] of [[-38, 34.2, 0], [-27, 35.6, 0], [27, 35.6, 0], [38, 34.2, 0], [-33, 41.4, PI / 2], [33, 41.4, PI / 2], [-19.6, 40.4, PI / 2], [19.6, 40.4, PI / 2]]) recolor(prop('wall', x, z, CY, yaw, 1), LEDGER);
  for (const [x, z] of [[-9.5, 35.2], [9.5, 35.2], [-26.6, 42.4], [26.6, 42.4]]) prop('stall', x, z, CY, PI, 1);
  for (const [x, z, s] of [[-23.3, 37.8, 0.95], [-22.1, 38.7, 0.8], [23.1, 37.7, 0.95], [34.8, 31.4, 0.9], [-35.2, 31.6, 0.9], [6.2, 32.6, 0.85], [-6.4, 33.2, 0.85], [40.6, 43.2, 1.1]]) prop('crate', x, z, CY, x + z, s);
  for (const [x, z] of [[-14.4, 43.2], [14.4, 43.2], [-41.8, 37.6], [41.8, 37.6]]) prop(x < 0 ? 'urn' : 'jar', x, z, CY, z, 0.9);
  for (const [x, z] of [[-7.2, 37.6], [7.2, 37.6], [-30.5, 44.0], [30.5, 44.0]]) lampFires.push([prop('lamp', x, z, CY, 0, 1.05), 1.05]);
  recolor(prop('tree', -42.6, 43.6, CY, 0.3, 1.1, { variant: 'bare' }), BONE); prop('tree', 42.6, 43.6, CY, 2.0, 1.05, { variant: 'bare' });
  prop('tree', -17.2, 32.8, CY, 1.1, 1.0, { variant: 'bare' }); recolor(prop('tree', 17.2, 33.0, CY, 5.0, 1.1, { variant: 'bare' }), BONE);
  for (const x of [-14, 14]) prop('statue', x, 39.4, CY, PI, 1.05);
  const breakables = D.list;

  // light pools along the lava banks (the river lights its own stone)
  for (let z = -21; z <= 21; z += 2.6) for (const x of [LAVA[0] - 0.4, LAVA[1] + 0.4]) glows.push([x, 0.02, z, 2.6, 1, 0.36, 0.08, 0.5]);
  glows.push([11.25, DY + 0.02, -23.4, 3.6, 1, 0.38, 0.1, 0.5]);


  // ---------- lava: the river, the fall from the dais, the bank glow and the heat shimmer over it ----------
  const lavaMat = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: U.uTime, uFlow: { value: new THREE.Vector2(0, 1.1) }, uScale: { value: 0.9 } }, fog: true,
    vertexShader: `varying vec3 vW;
${FOG_V}
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime, uScale;
uniform vec2 uFlow;
varying vec3 vW;
${NOISE_GLSL}${LAVA_GLSL}${FOG_F}
void main(){
  vec2 p = vW.xz * uScale - uFlow * uTime * uScale;
  float bank = smoothstep(1.75, .9, abs(vW.x - 11.25));            // hotter, faster down the middle of the channel
  vec3 c = lavaCol(p, uTime, bank * .25);
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`,
  });
  { const g = new THREE.PlaneGeometry(LAVA[1] - LAVA[0], LAVA[3] - LAVA[2], 1, 1); g.rotateX(-PI / 2); g.translate((LAVA[0] + LAVA[1]) / 2, BED + 0.02, (LAVA[2] + LAVA[3]) / 2); root.add(new THREE.Mesh(g, lavaMat)); }
  // the fall out of the dais face (a carved spout: the mouth of the river of fire) and the far falls off the abyss rim
  const fallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime }, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uTime;
varying vec2 vUv;
${NOISE_GLSL}
void main(){
  float s = vnoise(vec2(vUv.x * 7., vUv.y * 3. + uTime * 1.6)) * .6 + vnoise(vec2(vUv.x * 19., vUv.y * 8. + uTime * 2.6)) * .4;
  float crust = smoothstep(.55, .75, s) * smoothstep(.2, .8, vUv.y) * .8;
  vec3 c = mix(vec3(2.2, .95, .26), vec3(1.1, .22, .03), smoothstep(.3, .7, s));
  c = mix(c, vec3(.12, .03, .02), crust);
  c *= .7 + .3 * smoothstep(0., .25, min(vUv.x, 1. - vUv.x));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  {
    const parts = [];
    // the spout: falls from y 2.0 out of the dais face, curving out and down into the channel
    const fall = new THREE.PlaneGeometry(2.4, 1, 1, 12), p = fall.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = 0.5 - p.getY(i); p.setXYZ(i, 11.25 + p.getX(i) * (1 + t * 0.2), 2.05 - t * (2.05 - BED), -21.85 + Math.sin(t * PI * 0.5) * 0.7 * (1 - t) + t * 0.25); }
    fall.computeVertexNormals(); parts.push(fall);
    root.add(new THREE.Mesh(mergeGeometries(parts.map((g) => clean(g))), fallMat));
    // the spout itself: a stone mouth under a carved arch, gold-lined
    sbox(M.carve, 9.7, 12.8, 2.0, DY - 0.03, -22.8, -21.6, 0.06);
    vbox(M.gold, 9.9, 12.6, 1.95, 2.05, -21.75, -21.55);
    for (const x of [9.7, 12.8]) sbox(M.carve, x - 0.2, x + 0.2, 0, 2.0, -22.2, -21.7, 0.03);
    vbox(M.dark, 10.0, 12.5, 0.4, 2.0, -22.15, -22.0);
  }
  // heat: glowing curtains rising off both banks and the middle of the river (additive, faint, always moving)
  const heatMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `uniform float uTime;
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;
void main(){ vUv = uv; vSeed = aSeed; vec3 p = position; p.x += sin(uTime * 1.3 + p.z * .7 + aSeed * 4.) * .12 * uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float uTime;
varying vec2 vUv;
varying float vSeed;
${NOISE_GLSL}
void main(){
  float n = fbm(vec2(vUv.x * 9. + vSeed * 13., vUv.y * 2.2 - uTime * .9));
  float a = pow(1. - vUv.y, 2.2) * smoothstep(.3, .75, n) * smoothstep(0., .04, vUv.x) * smoothstep(1., .96, vUv.x);
  gl_FragColor = vec4(vec3(1., .38, .1) * a * .5, 1.);
}`,
  });
  {
    const parts = [];
    for (const [x, h, seed] of [[LAVA[0] + 0.15, 1.6, 0], [11.25, 2.6, 1], [LAVA[1] - 0.15, 1.6, 2]]) {
      const g = new THREE.PlaneGeometry(LAVA[3] - LAVA[2], h, 1, 1); g.rotateY(PI / 2); g.translate(x, BED + h / 2, 0);
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute([seed, seed, seed, seed], 1)); parts.push(g);
    }
    const m = new THREE.Mesh(mergeGeometries(parts), heatMat); m.renderOrder = 2; root.add(m);
  }

  // ---------- the Vaitarani: dark, still water that mirrors the fire ----------
  const waterU = { ...SKY, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: U.uTime, uDeep: { value: C('#040607') }, uShallow: { value: C('#1a1214') },
    tRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uRefl: { value: 0 } };
  const riverMat = new THREE.ShaderMaterial({
    uniforms: waterU, transparent: true, depthWrite: false, fog: true,
    vertexShader: `varying vec3 vW;
${FOG_V}
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime, uRefl;
uniform sampler2D tRefl;
uniform mat4 uReflMat;
uniform vec3 uDeep, uShallow;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}${FOG_F}
float hgt(vec2 p){ return vnoise(p * 1.4 + uTime * vec2(.05, .32)) + .55 * vnoise(p * 3.1 - uTime * vec2(.07, .41)) + .3 * vnoise(p * 7.3 + uTime * vec2(.2, .6)); }
void main(){
  vec2 p = vW.xz;
  float e = .05, h0 = hgt(p), hx = hgt(p + vec2(e, 0.)), hz = hgt(p + vec2(0., e));
  vec3 n = normalize(vec3((h0 - hx) / e * .05, 1., (h0 - hz) / e * .05));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .03 + .97 * pow(1. - max(dot(n, V), 0.), 5.);
  vec3 base = mix(uDeep, uShallow, .3 + .2 * h0);
  vec3 rc = skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z)));
  if (uRefl > .001) { vec4 q = uReflMat * vec4(vW, 1.); rc = mix(rc, texture2D(tRefl, q.xy / q.w + n.xz * .12).rgb, uRefl); }   // quality.js blends uRefl 0..1 over 0.25 s
  vec3 c = mix(base, rc, clamp(fr * 1.1 + .18 + uRefl * .45, 0., 1.));
  c += vec3(.5, .22, .3) * smoothstep(.8, .98, h0 / 1.85) * .05;
  gl_FragColor = vec4(c, mix(.86, 1., fr));
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`,
  });
  const riverMesh = (() => {        // the channel in the hall and the wide river beyond the colonnade: one surface, one mirror plane
    const gs = [RIVER, RIV2].map(([x0, x1, z0, z1]) => { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, -0.1, (z0 + z1) / 2); return g; });
    const m = new THREE.Mesh(mergeGeometries(gs), riverMat); m.renderOrder = 1; root.add(m); return m;
  })();
  // where the Vaitarani rises: a dark arch in the dais face; floating lamps on the water
  sbox(M.carve, -12.8, -9.7, 1.9, DY - 0.03, -22.6, -21.7, 0.06); for (const x of [-12.8, -9.7]) sbox(M.carve, x - 0.2, x + 0.2, 0, 1.9, -22.2, -21.7, 0.03);
  vbox(M.dark, -12.6, -9.9, BED, 1.9, -22.15, -22.0);
  for (let k = 0; k < 16; k++) diya(-12.4 + R() * 2.2, -0.08, -20 + k * 2.6 + R() * 1.2, 1.4);

  // ---------- diyas: bronze bowls (instanced); every flame, the diyas' and the fires', is drawn by flames.js ----------
  {
    const n = diyas.length / 4;
    const bowlGeo = new THREE.LatheGeometry([[0.001, 0], [0.05, 0], [0.078, 0.04], [0.05, 0.03], [0.001, 0.028]].map(([r, h]) => new THREE.Vector2(r, h)), 6);
    const bowls = new THREE.InstancedMesh(bowlGeo, new THREE.MeshStandardMaterial({ map: T.bronze.map, color: C('#c08050'), roughness: 0.6, metalness: 0.5, emissive: C('#4a1806'), emissiveIntensity: 0.6 }), n);
    for (let i = 0; i < n; i++) {
      const x = diyas[i * 4], y = diyas[i * 4 + 1], z = diyas[i * 4 + 2], s = diyas[i * 4 + 3];
      _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); bowls.setMatrixAt(i, _o.matrix);
    }
    bowls.receiveShadow = true; bowls.frustumCulled = false;
    root.add(bowls);
  }

  // ---------- chains: one instanced mesh of links; the sway (bigger the further below the anchor) is in the vertex shader ----------
  {
    const linkGeo = new THREE.TorusGeometry(0.05, 0.016, 4, 8); linkGeo.scale(1, 1.45, 1);
    const n = links.length, swA = new Float32Array(n * 2);
    const mat = new THREE.MeshStandardMaterial({ map: T.iron.map, roughness: 0.5, metalness: 0.8, color: C('#9a9090') });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      s.vertexShader = 'attribute vec2 aSw;\nuniform float uTime;\n' + s.vertexShader.replace('#include <project_vertex>', `
        float k = aSw.x, ph = aSw.y, t = uTime;
        vec3 sw = vec3(sin(t * 1.15 + ph) * .1 + sin(t * 2.3 + ph * 1.7) * .03, 0., cos(t * .9 + ph * 1.3) * .08) * k * (.35 + .25 * k);
        transformed = (instanceMatrix * vec4(transformed, 1.)).xyz + sw;
        vec4 mvPosition = viewMatrix * modelMatrix * vec4(transformed, 1.);
        gl_Position = projectionMatrix * mvPosition;`);
    };
    mat.customProgramCacheKey = () => 'ffn-chain';
    const im = new THREE.InstancedMesh(linkGeo, mat, n);
    for (let i = 0; i < n; i++) { const [x, y, z, ry, k, ph] = links[i]; _o.position.set(x, y, z); _o.rotation.set(0, ry, 0); _o.scale.setScalar(1); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); swA[i * 2] = k; swA[i * 2 + 1] = ph; }
    im.geometry.setAttribute('aSw', new THREE.InstancedBufferAttribute(swA, 2));
    im.frustumCulled = false; im.castShadow = false; root.add(im);
  }

  // ---------- fire (flames.js): arena.flames lists every real fire, and one record per cluster of diyas ----------
  // A record's k (0..1.5) is its strength: wrath may change it, update() draws it. A fallen lamp's fire goes out.
  const flameRecs = [];
  for (const f of fires) { const i = F.add(f); if (i >= 0) flameRecs.push({ x: f.x, y: f.y, z: f.z, r: F.sources[i].r, kind: f.kind, k: 1, ids: [i], kd: -1 }); }
  for (const [p, s] of lampFires) {
    const y = p.y + 3.06 * p.s, i = F.add({ x: p.x, y, z: p.z, size: 1.25 * s, kind: 'torch' });
    if (i >= 0) flameRecs.push({ x: p.x, y, z: p.z, r: F.sources[i].r, kind: 'torch', k: 1, ids: [i], kd: -1, prop: p });
  }
  {
    const cells = new Map();                                        // diyas gathered by 6 m cell: one record per cluster
    for (let j = 0; j < diyas.length; j += 4) {
      const x = diyas[j], y = diyas[j + 1], z = diyas[j + 2], s = diyas[j + 3], i = F.add({ x, y: y + 0.03 * s, z, size: s, kind: 'diya' });
      if (i < 0) continue;
      const key = Math.floor(x / 6) + ',' + Math.floor(z / 6) + ',' + Math.floor(y / 3);
      let c = cells.get(key); if (!c) cells.set(key, c = { x: 0, y: 0, z: 0, r: 0.1, kind: 'diya', k: 1, ids: [], kd: -1 });
      const m = c.ids.length; c.x = (c.x * m + x) / (m + 1); c.y = (c.y * m + y) / (m + 1); c.z = (c.z * m + z) / (m + 1); c.ids.push(i);
    }
    for (const c of cells.values()) { for (const i of c.ids) c.r = Math.max(c.r, Math.hypot(F.sources[i].x - c.x, F.sources[i].z - c.z) + 0.1); flameRecs.push(c); }
  }

  // ---------- light pools: additive radial decals that flicker with their fire ----------
  {
    const n = glows.length, g = new THREE.PlaneGeometry(2, 2); g.rotateX(-PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: `attribute vec4 aGlow;
uniform float uTime;
varying vec2 vP;
varying vec3 vCol;
void main(){ vP = position.xz; vec3 ip = vec3(instanceMatrix[3][0], 0., instanceMatrix[3][2]);
  float ph = ip.x * 1.7 + ip.z * 2.3, fl = 1. - aGlow.w * (.07 + .04 * sin(uTime * 2.3 + ph) + .03 * sin(uTime * 3.7 + ph * 1.3));    // slow, like flames.js light: no strobing pools
  vCol = aGlow.rgb * fl; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 vP;
varying vec3 vCol;
void main(){ float r = length(vP); float a = pow(max(1. - r, 0.), 2.2); gl_FragColor = vec4(vCol * a * .42, 1.); }`,
    });
    const im = new THREE.InstancedMesh(g, mat, n), ga = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const [x, y, z, r, cr, cg, cb, fl] = glows[i]; _o.position.set(x, y + 0.026, z); _o.rotation.set(0, 0, 0); _o.scale.set(r, 1, r); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); ga.set([cr, cg, cb, fl], i * 4); }
    im.geometry.setAttribute('aGlow', new THREE.InstancedBufferAttribute(ga, 4));
    im.frustumCulled = false; im.renderOrder = 1; root.add(im);
  }

  // ---------- sky dome: ember sky, smoke rolling over it lit red from below, sparks drifting high up ----------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform float uTime;
varying vec3 vDir;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vDir); vec3 c = skyCol(d);
  float s = dot(d, uSunDir);
  c += vec3(1.4, .55, .2) * smoothstep(.9965, .9985, s) * 1.6;          // the smouldering disc, dim through the smoke
  vec2 hd = d.xz / max(d.y + .25, .05);
  float e = d.y;
  float n = fbm(hd * .9 + vec2(uTime * .006, uTime * .004)), n2 = fbm(hd * 2.4 - vec2(uTime * .01, 0.));
  float smoke = smoothstep(.35, .8, n * .7 + n2 * .45) * smoothstep(-.05, .12, e);
  float under = pow(max(dot(normalize(d.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 2.) * .5 + .3;
  vec3 sc = mix(vec3(.05, .015, .015), vec3(.5, .12, .04) * (1. + under), smoothstep(.45, .9, n2) * (1. - smoothstep(.0, .7, e) * .6));
  c = mix(c, sc, smoke * .8);
  vec3 p = d * 140.; vec3 ip = floor(p); float h = hash13(ip);
  float st = step(.997, h) * smoothstep(.0, .5, e) * (1. - smoke);
  c += vec3(1., .5, .2) * st * smoothstep(.3, 0., length(fract(p) - .5)) * (.5 + .5 * sin(uTime * 3. + h * 60.)) * 1.2;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(470, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  root.add(sky);
  // the sea of fire far below the islands
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime }, fog: false,
    vertexShader: 'varying vec3 vW;\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}${LAVA_GLSL}
void main(){
  vec3 c = lavaCol(vW.xz * .3, uTime * .5, 0.) * .1;
  float dist = length(vW.xz - cameraPosition.xz);
  vec3 V = normalize(vW - cameraPosition);
  c = mix(c, horizonCol(V) * .9, smoothstep(60., 380., dist));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  { const g = new THREE.CircleGeometry(470, 64); g.rotateX(-PI / 2); const m = new THREE.Mesh(g, seaMat); m.position.y = -48; root.add(m); }
  // three rings of fire-lit cliffs: black basalt towers, lit from below by the sea of fire, veined with running lava
  const cliffMat = (rock, fade) => new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uRock: { value: C(rock) }, uFade: { value: fade } }, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying vec3 vW;\nvarying float vH;\nvoid main(){ vH = uv.y; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uRock;
uniform float uFade, uTime;
varying vec3 vW;
varying float vH;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vW - cameraPosition);
  float az = atan(vW.z, vW.x);
  vec2 rp = vec2(az * length(vW.xz), vW.y);                       // metres along the wall and up it: rock, not curtain folds
  float col = fbm(rp * vec2(.05, .07)) * .7 + vnoise(rp * vec2(.3, .5)) * .3;
  vec3 rk = uRock * (.6 + .7 * smoothstep(.35, .75, col));
  float lowLit = exp(-max(vW.y + 48., 0.) * .05) * .6;
  rk += vec3(.9, .22, .05) * lowLit * (.5 + .5 * col);
  float vein = 1. - smoothstep(.0, .03, abs(fbm(rp * vec2(.02, .012)) - .5));
  vein *= smoothstep(.4, .7, vnoise(rp * vec2(.012, .004))) * (.6 + .4 * vnoise(rp * vec2(.4, .25) + vec2(0., uTime * 1.5)));
  vec3 c = rk + vec3(1.5, .4, .08) * vein * smoothstep(.7, .15, vH);          // veins run low on the cliffs, never along the skyline
  c = mix(c, horizonCol(d), clamp(uFade * (1. - vein * .6) + (vH - .6) * .2, 0., 1.));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  [[95, 70, '#1c0e0c', 0.12, 1.3], [165, 110, '#2a120e', 0.38, 2.1], [270, 160, '#3c1810', 0.62, 3.7]].forEach(([rad, hmax, rock, fade, seed]) => {
    const N = 300, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * TAU, ca = Math.cos(a), sn = Math.sin(a);
      let h = Math.pow(vnoise3(ca * 2.2 + seed, sn * 2.2, seed), 1.5) * 0.9 + Math.abs(vnoise3(ca * 7 + seed, sn * 7, 1) - 0.5) * 0.8;
      h += Math.pow(1 - Math.abs(vnoise3(ca * 13 + seed, sn * 13, 2) * 2 - 1), 4) * 0.5;      // spires and needles
      const y = -48 + (0.25 + h) * hmax, r = rad * (0.95 + vnoise3(ca * 3, sn * 3, seed + 5) * 0.1);
      pos.push(ca * r, -60, sn * r, ca * r, y, sn * r); uv.push(i / N, 0, i / N, 1);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, cliffMat(rock, fade)); m.frustumCulled = false; root.add(m);
  });
  // smoke rising out of the abyss (billboards, lit red from below, each rising and fading on its own clock)
  {
    const n = 40, g = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uTime;
varying vec2 vUv;
varying float vSeed, vLife;
void main(){ vUv = uv; vec3 c = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float s = length(instanceMatrix[0].xyz);
  vSeed = fract(c.x * .137 + c.z * .071);
  float life = fract(uTime * .018 + vSeed); vLife = life;
  c.y += life * 70.; c.x += sin(uTime * .05 + vSeed * 20.) * 6.;
  float sz = s * (.6 + life);
  vec4 mv = viewMatrix * vec4(c, 1.); mv.xy += position.xy * sz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv;
varying float vSeed, vLife;
${NOISE_GLSL}
void main(){ vec2 p = vUv - .5; float r = length(p) * 2.;
  float n = fbm(vUv * 3. + vSeed * 17.);
  float a = smoothstep(1., .2, r + (n - .5) * .8) * .3 * smoothstep(0., .15, vLife) * smoothstep(1., .55, vLife);
  if (a < .01) discard;
  vec3 c = mix(vec3(.28, .07, .03), vec3(.04, .02, .02), clamp(vLife * 1.6 + (1. - vUv.y) * .0, 0., 1.));
  gl_FragColor = vec4(c, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }), n);
    for (let i = 0; i < n; i++) {
      const ang = R() * TAU, d = 62 + R() * 80, s = 14 + R() * 18;
      _o.position.set(Math.cos(ang) * d, -46 + R() * 4, Math.sin(ang) * d); _o.rotation.set(0, 0, 0); _o.scale.setScalar(s); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix);
    }
    im.frustumCulled = false; im.renderOrder = 3; root.add(im);
  }

  // ---------- ember rain: sparks falling and drifting, a few rising off the lava (all motion in the shader) ----------
  {
    const N = 1300, pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * 4), corner = new Float32Array(N * 4 * 2), idx = [];
    for (let i = 0; i < N; i++) {
      const s = [R(), R(), R(), R()];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([cx, cy], k) => { const v = i * 4 + k; corner[v * 2] = cx; corner[v * 2 + 1] = cy; seed.set(s, v * 4); });
      const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uMin: { value: new THREE.Vector3(-50, -6, -40) }, uSize: { value: new THREE.Vector3(100, 26, 90) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: `attribute vec4 aSeed;
attribute vec2 aCorner;
uniform float uTime;
uniform vec3 uMin, uSize;
varying vec2 vC;
varying float vB;
void main(){
  float t = uTime, ph = aSeed.w * 6.2831, rise = step(.72, aSeed.w);
  vec3 p;
  if (rise > .5) {                       // off the lava river: up and fading
    float life = fract(t * (.16 + aSeed.x * .1) + aSeed.y);
    p = vec3(11.25 + (aSeed.x - .5) * 3.2 + sin(t * 1.7 + ph) * .5 * life, -.3 + life * (5. + aSeed.z * 5.), -22. + aSeed.z * 44. + sin(t + ph) * .6);
    vB = (1. - life) * (1. - life) * 1.6;
  } else {
    p = aSeed.xyz * uSize + vec3(sin(t * .6 + ph) * 1.6 + t * .5, -t * (.55 + aSeed.w * .6), cos(t * .45 + ph) * 1.4 + t * .3);
    p = uMin + mod(p, uSize);
    vB = .55 + .45 * sin(t * (3. + aSeed.x * 4.) + ph);
  }
  vec4 mv = viewMatrix * vec4(p, 1.);
  float sz = .035 + aSeed.y * .045;
  mv.xy += aCorner * sz * vec2(1., 1.6);
  vB *= smoothstep(1.5, 5., -mv.z) * (1. - smoothstep(16., 34., -mv.z));          // no blurry blobs across the lens, no sub-pixel sparks far off (they twinkle)
  vC = aCorner; gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `varying vec2 vC;
varying float vB;
void main(){ float r = dot(vC, vC); if (r > 1.) discard; float k = (1. - r); gl_FragColor = vec4(vec3(1., .5, .16) * k * vB * 2.2, 1.); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 4; root.add(m);
  }

  // ---------- merge the static buckets (last: everything built above, the river arch and the spout included) ----------
  for (const [mat, list] of buckets) {
    const g = mergeGeometries(list);
    if (!g) throw new Error('arena-naraka: merge failed for a material bucket');
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = !noShadow.has(mat) && mat !== M.cliff; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    root.add(mesh);
  }
  buckets.clear();
  { const g = mergeGeometries(flagGeos); const m = new THREE.Mesh(g, flagMat); m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; root.add(m); }

  // ---------- lights (8 point lights at most: another module adds its own) ----------
  const sun = new THREE.DirectionalLight(C('#ff8a62'), 2.4);      // r6: was #ff6e4e 2.0: pure red light left no green to read stone by
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 160 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.035;
  root.add(sun); root.add(sun.target);
  // r6: the fill was 0.5 of near-black colours (~10x weaker than the mandir's), so every face turned from a fire went to pure
  // black (7-66% of each spawn view under luma 8). Still muted and warm: firelight, not the ambient, makes things orange.
  const hemi = new THREE.HemisphereLight(C('#b08a80'), C('#5a2c20'), 2.6); root.add(hemi);
  const flick = [];
  const addLight = (x, y, z, col, I, dist, fl = 1) => { const l = new THREE.PointLight(C(col), I, dist, 2); l.position.set(x, y, z); root.add(l); flick.push([l, I, R() * 10, fl]); };
  addLight(-8.2, DY + 3.0, -25.6, '#ff7a32', 40, 14); addLight(8.2, DY + 3.0, -25.6, '#ff7a32', 40, 14);   // dais fire bowls
  addLight(-19, 2.6, -2.2, '#ff7a32', 40, 15); addLight(19, 2.6, 2.2, '#ff7a32', 40, 15);                  // island watch fires
  addLight(11.25, 1.4, -6, '#ff6a20', 52, 22, 0.5);                                                       // the lava river
  addLight(0, 4.2, 37.5, '#ff8a48', 60, 26);                                    // the lower court lies in the gate wall's shadow: Chitragupta's lamps
  addLight(0, 7.6, 25.4, '#ff8040', 34, 16);                                                                // gate towers
  addLight(0, 6.2, -26.2, '#9a5cff', 22, 13, 0.2);                                                         // Yama's cold light on the throne
  if (renderer && renderer.isWebGLRenderer) {
    const envScene = new THREE.Scene(), envSky = new THREE.Mesh(sky.geometry, skyMat), envSea = new THREE.Mesh(new THREE.CircleGeometry(470, 32).rotateX(-PI / 2), seaMat);
    envSea.position.y = -48; envScene.add(envSky, envSea);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, 0.04, 1, 1000).texture; pm.dispose();
    scene.environmentIntensity = 0.3;
  }

  // ---------- API ----------
  const bannerSpots = [
    { x: -9, y: 4.8, z: -29.75, yaw: 0, w: 1.6, h: 2.6 }, { x: 9, y: 4.8, z: -29.75, yaw: 0, w: 1.6, h: 2.6 },
    { x: -3, y: 4.8, z: -29.75, yaw: 0, w: 1.6, h: 2.6 }, { x: 3, y: 4.8, z: -29.75, yaw: 0, w: 1.6, h: 2.6 },
    { x: -9, y: 4.0, z: 27.25, yaw: PI, w: 1.6, h: 2.6 }, { x: 9, y: 4.0, z: 27.25, yaw: PI, w: 1.6, h: 2.6 },
    { x: -16, y: 4.0, z: 27.25, yaw: PI, w: 1.6, h: 2.6 }, { x: 16, y: 4.0, z: 27.25, yaw: PI, w: 1.6, h: 2.6 },
  ];
  // 12 spawns round a ring (ROUND4 section 1): index order goes round, even indices first, so six start 60 degrees apart;
  // each on clear floor, facing the centre, at least 9 m from every other
  // north the dais, then clockwise: the field, the lower court, the far bank (even: dais N, field NE and SE, court S, bank SW and NW)
  // [x, z, yaw?]: yaw defaults to facing the centre; the ones with a yaw (or nudged) were off a wall or a dais edge (tools/spawn-check.mjs)
  const spawnXZ = [[0, -24.5], [18.8, -23.6, -0.67], [36.2, -15.6, -1.08], [37.1, 7.1, -1.76], [37.5, 18.5], [25.5, 38.5, -2.38], [0, 37.5], [-25.5, 38.5, 2.38], [-38, 19], [-40, -0.5], [-38, -15], [-18.8, -23.6, 0.67]];
  const spawns = spawnXZ.map(([x, z, yaw]) => ({ x, y: groundAt(x, z, 3), z, yaw: yaw ?? Math.atan2(-x, -z) }));
  let cam = null;                       // the last camera that drew the sky: flames.js ranks its light candidates by it
  sky.onBeforeRender = (r, s, c) => { cam = c; sky.position.copy(c.position); sky.updateMatrixWorld(); };

  const a = {
    group: root, colliders, spawns,
    bounds: { x0: -46, x1: 46, z0: -38, z1: 46 },
    killY: -12,
    water: [{ x0: RIVER[0], x1: RIVER[1], z0: RIVER[2], z1: RIVER[3], y: -0.1 }, { x0: RIV2[0], x1: RIV2[1], z0: RIV2[2], z1: RIV2[3], y: -0.1 }],
    lava: [{ x0: LAVA[0], x1: LAVA[1], z0: LAVA[2], z1: LAVA[3], y: BED }],
    ice: [],
    braziers, breakables, destruct: D, flames: flameRecs, bannerSpots, sun, hemi, lastFollow: [0, 0],
    exposure: 1.2,      // r6: +0.26 EV bias for quality.js's meter (which never lifts a dark realm by itself): the darkest realm, still dark
    mirror: { meshes: [riverMesh], y: -0.1, box: new THREE.Box3(new THREE.Vector3(RIV2[0], -0.2, RIVER[2]), new THREE.Vector3(RIVER[1], 0, RIVER[3])), uniforms: [riverMat.uniforms] },
    onBreak: null,
    now: undefined,                     // when a number, update() runs on it instead of the time it is given (replays, tests)
    groundAt,
    inWater(x, z, y) { if (y > 0.4) return false; for (const w of a.water) if (x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1) return true; return false; },
    inLava(x, z, y) { for (const l of a.lava) if (y < l.y + 0.3 && x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) return true; return false; },
    resetBreakables() { D.reset(); },
    follow(x, z) {
      a.lastFollow[0] = x; a.lastFollow[1] = z;
      // whole texels of the box and map the sun has now (quality.js sizes both per tier)
      const sc = sun.shadow.camera, t = (sc.right - sc.left) / sun.shadow.mapSize.x, u0 = x * LX.x + z * LX.z, v0 = x * LY.x + z * LY.z;
      const du = Math.round(u0 / t) * t - u0, dv = Math.round(v0 / t) * t - v0;
      const sx = x + LX.x * du + LY.x * dv, sy = LY.y * dv, sz = z + LX.z * du + LY.z * dv;
      sun.target.position.set(sx, sy, sz); sun.position.set(sx + SUN_DIR.x * 100, sy + SUN_DIR.y * 100, sz + SUN_DIR.z * 100);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    },
    update(dt, time, fighters) {
      if (Number.isFinite(a.now)) time = a.now;
      U.uTime.value = time;
      for (let i = 0; i < flick.length; i++) {      // slow breathing, not a strobe: the light of a big fire, seen from across the hall
        const q = flick[i], t = time + q[2], k = q[3];
        q[0].intensity = q[1] * (1 - k * (0.08 - 0.05 * Math.sin(t * 2.3) - 0.03 * Math.sin(t * 3.7 + 1.3)));
      }
      // the fires: each record's k (wrath may change it) goes to its flames; a broken lamp's fire is out
      for (const f of flameRecs) {
        const k = f.prop && f.prop.broken ? 0 : Math.max(0, Math.min(1.5, Number.isFinite(f.k) ? f.k : 1)), lx = f.lx || 0, lz = f.lz || 0;
        if (k !== f.kd || lx !== f.lxd || lz !== f.lzd) { for (const i of f.ids) F.set(i, k, lx, lz); f.kd = k; f.lxd = lx; f.lzd = lz; }
      }
      F.update(dt, time, cam);
      D.update(dt, time, fighters);
      M.ember.emissiveIntensity = 2.2 * (0.88 + 0.06 * Math.sin(time * 2.1) + 0.04 * Math.sin(time * 3.3));
      M.cliff.emissiveIntensity = 2.2 * (0.8 + 0.2 * Math.sin(time * 0.9));
      M.wheel.emissiveIntensity = 1.0 + 0.25 * Math.sin(time * 1.3);
      scales.rotation.z = Math.sin(time * 0.31) * 0.035 + Math.sin(time * 0.73 + 1) * 0.012;        // the balance never quite settles
    },
  };
  a.follow(0, 0);
  a.update(0, 0);
  return a;
}
