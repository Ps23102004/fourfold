// FOURFOLD — Swarga Lok, Indra's heaven: the court of Amaravati on a floating island above towering cloud, a bright
// golden morning. Same contract as arena.js (docs/CONTRACT.md "arena.js", docs/ROUND3.md section 4); its own place.
// Layout (north = -z, east = +x): the main court y 0 inside x [-20, 20], z [-21, 18], open to the clouds east, south
// and west; the statue of Airavata on a plinth in the middle; two lotus pools (NW, SE); the Kalpavriksha on a stepped
// round platform (y 1.0) in the north-east; a domed apsara pavilion in each southern corner; a grand stair and two side
// stairs up to the terrace (y 2.5) before Indra's hall, the Sudharma, with its golden dome; a rainbow bridge west to
// a small floating island with a fire altar (open edges all round). Floor stays mid-tone rose-grey marble with
// lapis, carnelian and malachite inlay so the gold, saturated fighters stand out against it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createDestruct } from './destruct.js';
import { createFlames } from './flames.js';
import { SEALS } from './seals.js';

const PI = Math.PI, TAU = PI * 2;
const SUN_DIR = new THREE.Vector3(0.52, 0.78, 0.69).normalize();   // morning sun in the south-east, 42 degrees up (lower and every view toward it glared off the floor)
const SHADOW_HALF = 25, SHADOW_MAP = 2048;
const LX = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize(), LY = SUN_DIR.clone().cross(LX);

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
// one pass over the pixels fills up to three maps: colour (sRGB, alpha o[5]), height (bump o[3]), roughness (o[4])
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
const mixc = (c, k, t) => { c[0] = c[0] * (1 - t) + k[0] * t; c[1] = c[1] * (1 - t) + k[1] * t; c[2] = c[2] * (1 - t) + k[2] * t; };
const LAPIS = [34, 62, 150], CARN = [176, 46, 40], MALA = [34, 120, 84], GOLDC = [222, 176, 82], PEARL = [240, 234, 222];

function makeTextures(aniso) {
  const R = rng(4321);
  const T = {};
  // court flags: 4 m per repeat, large polished slabs of two marbles (rose-grey and dove-grey), thin gold joints
  {
    const W = 1024, lay = stoneLayout(R, W, W, 230, 290, 240, 520), n1 = makeFbm(R, 6, 4), n2 = makeFbm(R, 24, 3), nv = makeFbm(R, 5, 5);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d] = lay(x, y), big = n1(u, v), fine = n2(u, v);
      const rose = idTone(id, 4) < 0.55, tone = 0.9 + idTone(id) * 0.14;
      const c = rose ? [172 * tone, 146 * tone, 138 * tone] : [148 * tone, 142 * tone, 150 * tone];
      const w = nv((u + big * 0.35) % 1, (v + fine * 0.08 + idTone(id, 7)) % 1);
      const vein = 1 - sstep(0, 0.028, Math.abs(w - 0.5)), cloud = (big - 0.5) * 34;
      c[0] += cloud; c[1] += cloud * 0.92; c[2] += cloud * 0.9;
      mixc(c, rose ? [228, 206, 196] : [212, 206, 214], vein * 0.55);
      let h = 150 + (fine - 0.5) * 16, ro = 0.46 + (fine - 0.5) * 0.14 + vein * 0.05;      // honed, not mirror: facing the morning sun a polished floor whites out
      if (d < 3.2) { mixc(c, GOLDC, sstep(3.2, 1.6, d)); h = 140; ro = 0.36; }                        // gold strip in every joint
      else if (d < 7) { const t = sstep(7, 3.2, d) * 0.12; c[0] *= 1 - t; c[1] *= 1 - t; c[2] *= 1 - t; }
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = h; o[4] = ro;
    }, aniso);
    T.flags = { map, bump, rough };
  }
  // white marble blocks: 3 m per repeat, 0.75 m courses, faint grey-gold veins
  {
    const W = 512, lay = stoneLayout(R, W, W, 128, 128, 170, 300), n1 = makeFbm(R, 4, 4), nv = makeFbm(R, 4, 5);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d] = lay(x, y), big = n1(u, v), tone = 0.94 + idTone(id) * 0.06;
      const w = nv((u + big * 0.4) % 1, v), vein = 1 - sstep(0, 0.02, Math.abs(w - 0.5));
      const c = [236 * tone, 230 * tone, 220 * tone]; mixc(c, [176, 168, 160], vein * 0.45);
      const e = sstep(1, 5, d);
      o[0] = c[0] * (0.9 + 0.1 * e); o[1] = c[1] * (0.9 + 0.1 * e); o[2] = c[2] * (0.9 + 0.1 * e); o[3] = 90 + 130 * e; o[4] = 0.32 + (1 - e) * 0.3;
    }, aniso);
    T.marble = { map, bump, rough };
  }
  // carved white marble frieze, 2 m per repeat: fillets, beads, lotus petals, lattice, niches, rosettes; gold leaf in the recesses
  {
    const W = 512, n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 32, 3);
    const petalW = (lv) => 0.9 * Math.pow(Math.max(0, 1 - lv), 0.55) * Math.min(1, 0.55 + lv * 2);
    const fil = [[0, 14], [110, 122], [190, 200], [420, 436], [500, 512]];
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const big = n1(u, v), fine = n2(u, v);
      let h = 150, dark = 0;
      const f = fil.find(([a, b]) => y >= a && y < b);
      if (f) h = 150 + 80 * Math.sin((y - f[0] + 0.5) / (f[1] - f[0]) * PI);
      else if (y < 30) { const dd = Math.hypot((x % 16) - 7.5, y - 22); h = dd < 6 ? 140 + 100 * Math.sqrt(1 - (dd / 6) ** 2) : 50; dark = dd < 6 ? 0 : 0.6; }
      else if (y < 110) {
        const lv = (110 - y) / 80, lx = ((x % 48) + 0.5) / 48 * 2 - 1, w = petalW(lv), q = Math.abs(lx) / Math.max(w, 1e-3);
        if (q < 1) { h = q > 0.84 ? 70 : 130 + 110 * (1 - q * q); }
        else { h = 25; dark = 1; }
      } else if (y < 190) {
        const cx = (x % 34) / 34 - 0.5, cy = ((y - 122) % 34) / 34 - 0.5, m = Math.abs(cx) + Math.abs(cy);
        h = m < 0.34 ? 210 - m * 260 : m < 0.41 ? 40 : 105; if (m >= 0.34 && m < 0.41) dark = 0.8;
      } else if (y < 420) {
        const nx = (x % 256) - 127.5, ny = y - 270;
        const inN = Math.abs(nx) < 34 && y > 236 && y < 400 && (y > 270 || nx * nx + ny * ny < 34 * 34);
        const fr = Math.abs(nx) < 46 && y > 224 && y < 410 && (y > 270 || nx * nx + ny * ny < 46 * 46);
        if (inN) { h = 30; dark = 1; } else if (fr) h = 205;
        else { const row = y < 310 ? 0 : 1, jx = (x + (row ? 85 : 0)) % 170, jy = y - (row ? 310 : 200), d = Math.min(jx, 170 - jx, jy, 110 - jy); h = d < 2 ? 60 : 130 + Math.min(1, d / 8) * 50; }
      } else {
        const dx = (x % 64) - 31.5, dy = y - 468, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), rr = 27 * (0.62 + 0.38 * Math.abs(Math.cos(4 * a)));
        h = r < 7 ? 235 : r < rr ? 140 + 80 * (1 - r / rr) : r < rr + 2.5 ? 40 : 75; if (r >= rr) dark = 0.7;
      }
      h += (fine - 0.5) * 20;
      const tone = 0.95 + (big - 0.5) * 0.12, sh = 0.72 + 0.28 * Math.min(1, h / 230);
      const c = [238 * tone * sh, 232 * tone * sh, 222 * tone * sh];
      if (dark) mixc(c, [204, 156, 64], Math.min(1, dark));                                           // gilded recess
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = Math.max(0, Math.min(255, h)); o[4] = dark ? 0.34 : 0.45;
    }, aniso);
    T.carve = { map, bump, rough };
  }
  // polished gold with a little tarnish and hammer marks
  {
    const n1 = makeFbm(R, 8, 4), n2 = makeFbm(R, 32, 2);
    const [map, , rough] = paint(128, 128, (u, v, o) => {
      const k = n1(u, v), w = sstep(0.62, 0.8, k), m = n2(u, v);
      o[0] = 236 - w * 70 + (m - 0.5) * 20; o[1] = 184 - w * 64 + (m - 0.5) * 16; o[2] = 86 - w * 30; o[4] = 0.22 + w * 0.3 + (m - 0.5) * 0.1;
    }, aniso);
    T.gold = { map, rough };
  }
  // lapis lazuli: deep blue, white calcite streaks, gold pyrite flecks
  {
    const n1 = makeFbm(R, 6, 5), n2 = makeFbm(R, 64, 2);
    const [map, , rough] = paint(256, 256, (u, v, o) => {
      const k = n1(u, v), p = n2(u, v), c = [26 + k * 30, 46 + k * 40, 120 + k * 60];
      mixc(c, [190, 196, 214], sstep(0.68, 0.8, k) * 0.6);
      const fleck = p > 0.82; if (fleck) mixc(c, GOLDC, 0.9);
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[4] = fleck ? 0.25 : 0.3;
    }, aniso);
    T.lapis = { map, rough };
  }
  // rose sandstone of the floating rocks: strata, gold-ochre veins (8 m per repeat)
  {
    const W = 512, n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 8, 4);
    const [map, bump] = paint(W, W, (u, v, o) => {
      const s = n1(u, v * 3 % 1), c = n2(u * 2 % 1, v), strata = Math.sin((v * 20 + s * 6) * PI) * 0.5 + 0.5;
      const t = s * 0.6 + strata * 0.25 + c * 0.15;
      o[0] = 140 + t * 92; o[1] = 112 + t * 80; o[2] = 108 + t * 66;
      if (c > 0.68) { const m = sstep(0.68, 0.8, c); o[0] = o[0] * (1 - m) + 214 * m; o[1] = o[1] * (1 - m) + 168 * m; o[2] = o[2] * (1 - m) + 82 * m; }
      if (Math.abs(n2(u, v) - 0.5) < 0.012) { o[0] *= 0.6; o[1] *= 0.55; o[2] *= 0.55; }
      o[3] = 40 + t * 200;
    }, aniso, 2);
    T.rock = { map, bump };
  }
  // the wish tree's bark: golden-brown, fluted, gilded on the ridges
  {
    const n1 = makeFbm(R, 4, 4);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const k = n1(u * 6 % 1, v), f = Math.abs(Math.sin(u * 6 * TAU + k * 4)), g = sstep(0.82, 0.95, f);
      o[0] = 104 + f * 50 + g * 70; o[1] = 74 + f * 36 + g * 60; o[2] = 46 + f * 20 + g * 10; o[3] = 40 + f * 200;
    }, aniso, 2);
    T.bark = { map, bump };
  }
  // silk for pennants and streamers: 5 designs across u (royal blue + gold, white + gold, saffron, crimson + gold, pale gold)
  {
    const n1 = makeFbm(R, 8, 3);
    const [map] = paint(256, 64, (u, v, o) => {
      const i = Math.min(4, Math.floor(u * 5)), lu = (u * 5) % 1, k = 0.9 + n1(u, v) * 0.2;
      let c = [[36, 64, 168], [244, 240, 230], [246, 140, 30], [182, 30, 44], [240, 200, 96]][i];
      if ((i === 0 || i === 1 || i === 3) && (lu < 0.1 || lu > 0.9)) c = GOLDC;
      if (i === 1 && Math.abs(lu - 0.5) < 0.06) c = [60, 96, 200];
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.cloth = { map };
  }
  // rainbow deck: seven bands across v (the bridge's width), a pearl edge on each side
  {
    const bands = [[230, 52, 60], [246, 132, 44], [250, 212, 70], [90, 190, 96], [60, 150, 230], [70, 80, 200], [150, 80, 200]];
    const n1 = makeFbm(R, 16, 3);
    const [map] = paint(128, 128, (u, v, o) => {
      let c;
      if (v < 0.06 || v > 0.94) c = PEARL;
      else { const t = (v - 0.06) / 0.88 * 7, i = Math.min(6, Math.floor(t)), f = t - i, j = Math.min(6, i + 1); c = bands[i].slice(); mixc(c, bands[j], sstep(0.75, 1, f) * 0.5); }
      const k = 0.92 + n1(u, v) * 0.14; o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    map.wrapT = THREE.ClampToEdgeWrapping;
    T.rainbow = { map };
  }
  // the court mandala: a 26 m square decal (alpha cut out) of coloured stone inlay round the statue
  {
    const W = 1024, n1 = makeFbm(R, 16, 3), n2 = makeFbm(R, 64, 2), S = 26;
    const [map] = paint(W, W, (u, v, o) => {
      const X = (u - 0.5) * S, Z = (v - 0.5) * S, r = Math.hypot(X, Z), a = Math.atan2(Z, X);
      let c = null;
      if (r > 5.6 && r < 13) {
        if (r < 6.0) c = r < 5.7 || r > 5.9 ? GOLDC : LAPIS;
        else if (r < 9.6) {                                     // sixteen carnelian lotus petals outlined in gold, pearl hearts
          const s = (r - 6.0) / 3.6, seg = ((a / TAU * 16) % 1 + 1) % 1, lx = (seg - 0.5) * 2, w = 0.95 * Math.sqrt(Math.max(0, 1 - s)) * (0.55 + 0.6 * Math.sin(Math.min(1, s * 1.4) * PI * 0.75));
          const q = Math.abs(lx) / Math.max(w, 1e-3);
          if (q < 1) c = q > 0.84 ? GOLDC : (q < 0.4 && s > 0.15 && s < 0.6) ? PEARL : CARN;
          else {
            const seg2 = (seg + 0.5) % 1, lx2 = (seg2 - 0.5) * 2, s2 = s / 0.7, w2 = 0.7 * Math.sqrt(Math.max(0, 1 - s2)), q2 = Math.abs(lx2) / Math.max(w2, 1e-3);
            if (s2 < 1 && q2 < 1) c = q2 > 0.8 ? GOLDC : MALA;
          }
        } else if (r < 10.5) c = r < 9.75 || r > 10.35 ? GOLDC : (((a / TAU * 72) % 1 + 1) % 1 < 0.4 ? GOLDC : MALA);
        else if (r < 12.2) {                                   // thirty-two small lapis petals
          const s = (r - 10.5) / 1.7, seg = ((a / TAU * 32) % 1 + 1) % 1, lx = (seg - 0.5) * 2, w = 0.9 * Math.sqrt(Math.max(0, 1 - s)), q = Math.abs(lx) / Math.max(w, 1e-3);
          if (q < 1) c = q > 0.78 ? GOLDC : LAPIS;
        } else if (r > 12.45) c = r > 12.8 ? GOLDC : r > 12.6 ? CARN : GOLDC;
      }
      const inPool = (x, z) => x > 6.4 && x < 15.6 && z > 4.4 && z < 10.6;
      if (inPool(X, Z) || inPool(-X, -Z)) c = null;
      if (!c) { o[5] = 0; o[0] = 160; o[1] = 140; o[2] = 136; return; }
      const k = 0.9 + n2(u, v) * 0.14 + (n1(u, v) - 0.5) * 0.12;
      c = c.slice(); mixc(c, [150, 134, 130], 0.3);           // stone inlay, not paint: muted so the fighters stay the brightest colour on the floor
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    T.mandala = { map };
  }
  // inlay border band (along u, 1.6 m per repeat): lapis ground, gold scroll, carnelian and pearl dots
  {
    const n1 = makeFbm(R, 8, 3);
    const [map] = paint(256, 64, (u, v, o) => {
      let c = LAPIS;
      if (v < 0.12 || v > 0.88) c = GOLDC;
      else if (v < 0.18 || v > 0.82) c = PEARL;
      else { const w = 0.5 + 0.22 * Math.sin(u * TAU * 4); if (Math.abs(v - w) < 0.05) c = GOLDC; else if (Math.hypot(((u * 8 + 0.25) % 1 - 0.5) * 4, (v - 0.5) * 1.1) < 0.12) c = CARN; }
      const k = 0.88 + n1(u, v) * 0.22; o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.border = { map };
  }
  // brass offering pots: gold with a crimson band of pearl dots
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o, x, y) => {
      const k = n1(u, v), band = v > 0.18 && v < 0.4;
      if (band) { const dot = ((x % 16) - 7.5) ** 2 + ((y % 16) - 7.5) ** 2 < 10; const c = dot ? PEARL : [160, 30, 40]; o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[4] = 0.5; }
      else { o[0] = 226 + (k - 0.5) * 50; o[1] = 172 + (k - 0.5) * 40; o[2] = 76 + (k - 0.5) * 20; o[4] = 0.3; }
    }, aniso);
    T.jar = { map, rough };
  }
  // offering chests: red lacquer planks, gold straps and studs
  {
    const n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(128, 128, (u, v, o, x, y) => {
      const plank = Math.floor(v * 4), pv = (v * 4) % 1, g = n2(u * 4 % 1, v), t = 0.8 + idTone(plank) * 0.2 + (g - 0.5) * 0.2;
      let r = 168 * t, gg = 34 * t, b = 36 * t, h = 150 + (g - 0.5) * 40;
      if (pv < 0.05 || pv > 0.95) { r *= 0.5; gg *= 0.5; b *= 0.5; h = 40; }
      if (u < 0.1 || u > 0.9 || Math.abs(u - 0.5) < 0.04) { const k = n1(u, v); r = 220 + k * 30; gg = 170 + k * 30; b = 70; h = 210; }
      if (((x % 32) - 16) ** 2 + ((y % 32) - 16) ** 2 < 6) { r = 240; gg = 200; b = 110; h = 240; }
      o[0] = r; o[1] = gg; o[2] = b; o[3] = h;
    }, aniso, 2);
    T.chest = { map, bump };
  }
  // Nandana's lawn (3 m per repeat): soft green turf in drifts of tone, clover, and a scatter of tiny white and pink flowers
  {
    const n1 = makeFbm(R, 6, 4), n2 = makeFbm(R, 48, 2), n3 = makeFbm(R, 96, 1);
    const [map, , rough] = paint(512, 512, (u, v, o) => {
      const k = n1(u, v), f = n2(u, v), b = n3(u, v), t = 0.82 + (k - 0.5) * 0.5 + (f - 0.5) * 0.22 + (b - 0.5) * 0.18;
      const c = [78 * t, 132 * t, 58 * t]; mixc(c, [118, 150, 60], sstep(0.62, 0.8, k) * 0.45);
      const fl = hash3(Math.floor(u * 170), Math.floor(v * 170), 3);
      if (fl > 0.985) mixc(c, fl > 0.993 ? [250, 214, 226] : [250, 248, 238], 0.85);
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[4] = 0.88 + (f - 0.5) * 0.1;
    }, aniso);
    T.lawn = { map, rough };
  }
  return T;
}

// ---------- shaders ----------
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
  vec3 c = mix(hor, uMid, smoothstep(0.02, 0.4, e));
  c = mix(c, uZen, smoothstep(0.35, 0.95, e));
  c = mix(c, hor * 0.92, smoothstep(0.0, -0.3, e));
  float s = max(dot(d, uSunDir), 0.);
  return c + uGlow * (pow(s, 6.) * 0.3 + pow(s, 48.) * 0.55);
}
`;
const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n';

export function createArena(scene, renderer) {
  const R = rng(20261114);
  const U = { uTime: { value: 0 } };
  const root = new THREE.Group(); root.name = 'arena-swarga'; scene.add(root);
  const aniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const T = makeTextures(aniso);
  const colliders = [];

  // ---------- palette, sky, fog ----------
  const C = (hex) => new THREE.Color(hex);
  const SKY = {
    uSunDir: { value: SUN_DIR.clone() }, uZen: { value: C('#2f6fd0') }, uMid: { value: C('#7fb0ea') },
    uHorA: { value: C('#e6e4dc') }, uHorB: { value: C('#ffd896') }, uGlow: { value: C('#ffdc96') },
  };
  const FOG_COLOR = C('#dfe2dc');
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0021);
  scene.background = FOG_COLOR.clone();

  // ---------- materials ----------
  const std = (o, m) => { const mat = new THREE.MeshStandardMaterial(o); mat.userData.m = m; return mat; };
  const M = {
    floor: std({ map: T.flags.map, bumpMap: T.flags.bump, bumpScale: 0.8, roughnessMap: T.flags.rough, envMapIntensity: 0.45 }, 4),
    floorT: std({ map: T.flags.map, bumpMap: T.flags.bump, bumpScale: 0.8, roughnessMap: T.flags.rough, color: C('#f2e6dc'), envMapIntensity: 0.45 }, 3),
    marble: std({ map: T.marble.map, bumpMap: T.marble.bump, bumpScale: 1.2, roughnessMap: T.marble.rough }, 3),
    base: std({ map: T.marble.map, bumpMap: T.marble.bump, bumpScale: 1.2, roughnessMap: T.marble.rough, color: C('#d8cdc6') }, 3),
    carve: std({ map: T.carve.map, bumpMap: T.carve.bump, bumpScale: 2.6, roughnessMap: T.carve.rough }, 2),
    pale: std({ map: T.marble.map, bumpMap: T.marble.bump, bumpScale: 0.8, roughnessMap: T.marble.rough, color: C('#fffaf2') }, 1.5),
    gold: std({ map: T.gold.map, roughnessMap: T.gold.rough, metalness: 0.95, emissive: C('#4a3008'), emissiveIntensity: 0.35 }, 1),
    lapis: std({ map: T.lapis.map, roughnessMap: T.lapis.rough, metalness: 0.1 }, 1.5),
    rock: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 3, roughness: 0.92 }, 8),
    bark: std({ map: T.bark.map, bumpMap: T.bark.bump, bumpScale: 2, roughness: 0.7, metalness: 0.25 }, 1.5),
    statue: std({ map: T.marble.map, bumpMap: T.marble.bump, bumpScale: 0.5, roughness: 0.42, color: C('#fbf8f2') }, 2.5),
    ivory: std({ color: C('#f4ead2'), roughness: 0.35 }, 1),
    silk: std({ color: C('#2a4fb0'), roughness: 0.55 }, 1),
    crimson: std({ color: C('#a8202c'), roughness: 0.6 }, 1),
    shadow: std({ color: C('#3a2a24'), roughness: 1 }, 1),
    glow: std({ color: C('#ffcf80'), emissive: C('#ffb44a'), emissiveIntensity: 1.6, roughness: 1 }, 1),       // the hall's lamp-lit interior
    ember: std({ color: C('#3a1408'), emissive: C('#ff6a18'), emissiveIntensity: 2.4, roughness: 1 }, 1),
    rainbow: std({ map: T.rainbow.map, emissiveMap: T.rainbow.map, emissive: C('#ffffff'), emissiveIntensity: 0.45, roughness: 0.3, metalness: 0.1 }, 1),
    mandala: std({ map: T.mandala.map, alphaTest: 0.5, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 1),
    border: std({ map: T.border.map, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 1),
    leafy: std({ color: C('#4f8a3c'), roughness: 0.85 }, 1),
    lawn: std({ map: T.lawn.map, roughnessMap: T.lawn.rough, envMapIntensity: 0.3 }, 3),
  };
  const noShadow = new Set([M.mandala, M.border, M.ember, M.glow]);
  const flagMat = new THREE.MeshStandardMaterial({ map: T.cloth.map, side: THREE.DoubleSide, roughness: 0.6 });
  const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  function sway(mat, kind) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      const head = kind === 'cloth' ? 'attribute float aSway;\nattribute float aPhase;\nuniform float uTime;\n' : 'uniform float uTime;\n';
      const body = kind === 'cloth'
        ? `float ph = aPhase + uTime * 2.4;
           transformed.x += aSway * (sin(ph + transformed.y * 1.7) * 0.14 + 0.08);
           transformed.z += aSway * (sin(ph * 1.31 + transformed.x * 0.9) * 0.2 + 0.05);
           transformed.y += aSway * sin(ph * 0.83) * 0.05;`
        : `
#ifdef USE_INSTANCING
           vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
#else
           vec2 ip = vec2(0.);
#endif
           float k = max(position.y + 1., 0.) * 0.03;
           transformed.x += sin(uTime * 1.1 + ip.x * 0.31 + ip.y * 0.17) * k;
           transformed.z += cos(uTime * 0.9 + ip.y * 0.29) * k * 0.6;`;
      s.vertexShader = head + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + body + '\n');
    };
    mat.customProgramCacheKey = () => 'ffs-' + kind;
  }
  sway(flagMat, 'cloth'); sway(foliageMat, 'leaf');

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
  // height of the highest collider top at or below fromY (also the destruct manager's ground before the arena exists)
  function groundTop(x, z, fromY = 50) {
    let best = -Infinity;
    for (let i = 0; i < colliders.length; i++) { const c = colliders[i]; if (c.off || x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue; if (c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1; }
    return best;
  }
  function cdisc(x, z, y0, y1, r, tol) { const out = []; for (const [a, b] of discRects(r, tol)) out.push(cbox(x - a, x + a, y0, y1, z - b, z + b)); return out; }
  function vcyl(mat, x, z, y0, y1, r, seg = 14, rTop = r) { const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, seg, 1); g.translate(x, (y0 + y1) / 2, z); return add(mat, g); }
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
  // a tapering tube along a smooth curve (trunk, tusks, tail)
  function tube(pts, r0, r1, rs = 10, ts = 20) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const g = new THREE.TubeGeometry(curve, ts, 1, rs, false), p = g.attributes.position, c = new THREE.Vector3();
    for (let j = 0; j <= ts; j++) {
      curve.getPointAt(j / ts, c); const r = r0 + (r1 - r0) * (j / ts);
      for (let i = 0; i <= rs; i++) { const k = j * (rs + 1) + i; p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r); }
    }
    g.computeVertexNormals(); return g;
  }

  // ---------- small things placed everywhere: gold lamps, garlands, pennants ----------
  const diyas = [];
  const diya = (x, y, z, s = 1) => { diyas.push(x, y, z, s); };
  function diyaRow(x0, z0, x1, z1, y, step = 0.8) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step));
    for (let i = 0; i <= n; i++) diya(x0 + (x1 - x0) * i / n, y, z0 + (z1 - z0) * i / n);
  }
  const beads = [];                  // x, y, z, size, colour (0 jasmine, 1 marigold, 2 rose, 3 gold, 4 pearl)
  let beadRun = 0;
  const bead = (x, y, z, k = -1) => { const m = Math.floor(beadRun++ / 6) % 6; beads.push(x, y, z, 0.05 + R() * 0.016, k >= 0 ? k : [0, 0, 1, 0, 0, 2][m]); };
  function swag(ax, ay, az, bx, by, bz, sag = 0.4, k = -1) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(2, Math.round(L / 0.085));
    for (let i = 0; i <= n; i++) { const t = i / n; bead(ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t, k); }
  }
  function strand(x, y, z, len, k = -1) { const n = Math.round(len / 0.085); for (let i = 0; i <= n; i++) bead(x, y - i * 0.085, z, k); }
  function ring(x, y, z, r, k = -1) { const n = Math.round(TAU * r / 0.085); for (let i = 0; i < n; i++) bead(x + Math.cos(i / n * TAU) * r, y, z + Math.sin(i / n * TAU) * r, k); }
  const flagGeos = [];
  function clothGeo(pos, uv, sw, ph, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
  }
  const WIND = [-0.6, 0.8];          // the morning breeze blows from the north-east
  function pennant(px, py, pz, L, H, design = 0, segs = 6) {
    const pos = [], uv = [], sw = [], ph = [], idx = [], cu = design / 5, phase = R() * 6;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, x = px + WIND[0] * L * t, z = pz + WIND[1] * L * t;
      pos.push(x, py - H * 0.4 * t, z, x, py - H + H * 0.4 * t, z); uv.push(cu, t, cu + 0.2, t); sw.push(t * 1.1, t * 1.1); ph.push(phase + t * 1.2, phase + t * 1.2);
      if (j) { const a = (j - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    flagGeos.push(clothGeo(pos, uv, sw, ph, idx));
  }
  function flagpole(x, y, z, h = 2.4, design = 0, L = 2.2) {
    rod(M.gold, x, y, z, x, y + h, z, 0.035, 5);
    const g = new THREE.SphereGeometry(0.07, 8, 6); xf(g, x, y + h + 0.04, z); add(M.gold, g);
    pennant(x, y + h - 0.05, z, L, 0.6, design);
  }
  // hanging silk streamer from a beam: free end below
  function streamer(x, y, z, len, design) {
    const pos = [], uv = [], sw = [], ph = [], idx = [], cu = design / 5, phase = R() * 6, segs = 6, w = 0.32;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs; pos.push(x - w / 2, y - len * t, z, x + w / 2, y - len * t, z); uv.push(cu, t, cu + 0.2, t); sw.push(t * 0.7, t * 0.7); ph.push(phase + t, phase + t);
      if (j) { const a = (j - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    flagGeos.push(clothGeo(pos, uv, sw, ph, idx));
  }

  // ---------- reusable builds ----------
  // white marble column: gilded base, fluted round shaft, gold lotus capital, square abacus. Colliders: base, shaft, capital.
  function pillar(x, z, y0, h, r = 0.3) {
    const s = r / 0.3;
    vbox(M.base, x - 0.46 * s, x + 0.46 * s, y0, y0 + 0.25, z - 0.46 * s, z + 0.46 * s, 0.04);
    lathe(M.gold, [[0.001, 0], [0.4 * s, 0], [0.42 * s, 0.06], [0.34 * s, 0.14], [0.001, 0.15]], x, y0 + 0.25, z, 16);
    cbox(x - 0.46 * s, x + 0.46 * s, y0, y0 + 0.46, z - 0.46 * s, z + 0.46 * s);      // just over a step: a body that climbed the plinth wedged against the shaft
    const yA = y0 + 0.4, yC = y0 + h - 0.6 * s;      // (the shaft collider starts at yA, inside the plinth's)
    const g = new THREE.CylinderGeometry(r * 0.92, r, yC - yA, 16, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 - 0.05 * Math.pow(Math.abs(Math.cos(a * 8)), 0.5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals(); g.translate(x, (yA + yC) / 2, z); add(M.marble, g);
    for (const yb of [yA + 0.9 * s, (yA + yC) / 2 + 0.4]) vcyl(M.gold, x, z, yb - 0.05, yb + 0.05, r * 1.02, 16);
    lathe(M.gold, [[r * 0.9, 0], [r * 1.05, 0.08 * s], [r * 1.5, 0.3 * s], [r * 1.7, 0.42 * s], [r * 1.2, 0.46 * s], [0.001, 0.46 * s]], x, yC, z, 16);
    vbox(M.pale, x - 0.55 * s, x + 0.55 * s, yC + 0.46 * s, y0 + h, z - 0.55 * s, z + 0.55 * s, 0.03);
    cbox(x - r, x + r, yA, yC, z - r, z + r);
    cbox(x - 0.55 * s, x + 0.55 * s, yC, y0 + h, z - 0.55 * s, z + 0.55 * s);
    return yC;
  }
  function kalasha(x, y, z, s = 1, mat = M.gold) {
    lathe(mat, [[0.001, 0], [0.16, 0], [0.3, 0.12], [0.34, 0.26], [0.26, 0.4], [0.12, 0.46], [0.16, 0.52], [0.12, 0.56], [0.06, 0.62], [0.02, 0.78], [0.001, 0.8]], x, y, z, 12, s);
    return y + 0.8 * s;
  }
  // an onion dome on a drum with gold ribs, a lotus crown and a kalasha; returns the top
  function dome(x, y, z, r, mat = M.gold) {
    vcyl(M.carve, x, z, y, y + r * 0.35, r * 0.98, 32);
    vcyl(M.gold, x, z, y + r * 0.33, y + r * 0.4, r * 1.03, 32);
    const prof = []; for (let i = 0; i <= 14; i++) { const t = i / 14, a = t * PI * 0.62; prof.push([Math.max(0.001, r * (Math.sin(a + 0.35) * 1.02) * (1 - Math.pow(t, 3) * 0.95)), r * 0.4 + r * 1.25 * (1 - Math.cos(t * PI * 0.5))]); }
    prof.push([0.001, prof[prof.length - 1][1]]);
    const g = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 40), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + 0.025 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 16); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals(); g.translate(x, y, z); add(mat, g, true);
    const top = y + r * 1.65;
    lathe(M.gold, [[0.001, 0], [r * 0.22, 0], [r * 0.28, r * 0.06], [r * 0.12, r * 0.12], [0.001, r * 0.13]], x, top - r * 0.02, z, 16);
    cbox(x - 0.46 * r, x + 0.46 * r, y + 1.3 * r, y + 1.5 * r, z - 0.46 * r, z + 0.46 * r);                       // the apex above the callers' boxes (a flier reaches it), narrowing with the dome
    cbox(x - 0.28 * r, x + 0.28 * r, y + 1.5 * r, top + 0.2 * r, z - 0.28 * r, z + 0.28 * r);
    const yk = kalasha(x, top + r * 0.1, z, Math.max(0.3, r * 0.3));
    cbox(x - 0.12 * r, x + 0.12 * r, top + 0.2 * r, yk, z - 0.12 * r, z + 0.12 * r);                              // and its finial
    return yk;
  }
  // a carved low railing (vedika) with lamps along its rail
  function rail(x0, x1, z0, z1, y = 0, h = 0.95) {
    vbox(M.carve, x0, x1, y, y + h - 0.12, z0, z1, 0.04);
    vbox(M.gold, x0 - 0.05, x1 + 0.05, y + h - 0.12, y + h - 0.08, z0 - 0.05, z1 + 0.05);
    vbox(M.pale, x0 - 0.05, x1 + 0.05, y + h - 0.08, y + h, z0 - 0.05, z1 + 0.05, 0.03);
    cbox(x0, x1, y, y + h, z0, z1);
    const ax = x1 - x0 > z1 - z0;
    diyaRow(ax ? x0 + 0.2 : (x0 + x1) / 2, ax ? (z0 + z1) / 2 : z0 + 0.2, ax ? x1 - 0.2 : (x0 + x1) / 2, ax ? (z0 + z1) / 2 : z1 - 0.2, y + h, 1.2);
  }
  // gold fire urn on a marble pedestal (an open flame shots can pass through)
  const braziers = [], flames = [];         // flames: [x, y, z, scale]
  function fireUrn(x, z, y0 = 0, s = 1) {
    vbox(M.base, x - 0.55 * s, x + 0.55 * s, y0, y0 + 0.3 * s, z - 0.55 * s, z + 0.55 * s, 0.05);
    vbox(M.carve, x - 0.42 * s, x + 0.42 * s, y0 + 0.3 * s, y0 + 0.95 * s, z - 0.42 * s, z + 0.42 * s, 0.04);
    lathe(M.gold, [[0.001, 0], [0.22, 0], [0.18, 0.12], [0.2, 0.22], [0.5, 0.38], [0.62, 0.55], [0.6, 0.62], [0.5, 0.6], [0.001, 0.5]], x, y0 + 0.95 * s, z, 20, s);
    const g = new THREE.CircleGeometry(0.5 * s, 18); g.rotateX(-PI / 2); g.translate(x, y0 + 1.5 * s, z); add(M.ember, g);
    cbox(x - 0.55 * s, x + 0.55 * s, y0, y0 + 1.55 * s, z - 0.55 * s, z + 0.55 * s);
    braziers.push({ x, y: y0 + 2.2 * s, z, r: 0.9 * s });
    flames.push([x, y0 + 1.45 * s, z, s]);
  }
  // incense burner (dhoop): a gold stand with a pierced bowl; its smoke is drawn later
  const incense = [];
  function dhoop(x, z, y0 = 0) {
    lathe(M.gold, [[0.001, 0], [0.2, 0], [0.22, 0.04], [0.06, 0.12], [0.04, 0.7], [0.08, 0.74], [0.2, 0.82], [0.22, 0.92], [0.14, 0.98], [0.04, 1.04], [0.001, 1.06]], x, y0, z, 12);
    cbox(x - 0.18, x + 0.18, y0, y0 + 1.06, z - 0.18, z + 0.18);
    incense.push([x, y0 + 1.04, z]);
  }

  // ---------- the court: a floating marble platform ----------
  const SLAB = -8;
  // floor boxes around the two pool holes (A: x -15..-7, z -10..-5; B: x 7..15, z 5..10)
  const floors = [[-20, 20, -21, -10], [-20, -15, -10, -5], [-7, 20, -10, -5], [-20, 20, -5, 5], [-20, 7, 5, 10], [15, 20, 5, 10], [-20, 20, 10, 18]];
  const FLOORS = [];                   // every walkable deck [x0, x1, z0, z1, y] (petals, tests by eye); pools are not in it
  for (const [x0, x1, z0, z1] of floors) { cbox(x0, x1, SLAB, 0, z0, z1); vbox(M.base, x0, x1, -1.5, -0.02, z0, z1); vplane(M.floor, x0, x1, z0, z1, 0); FLOORS.push([x0, x1, z0, z1, 0]); }
  // decal layers at least 6 mm apart (2 mm z-fought from above): floor 0, mandala 0.006, border 0.012, petals 0.018
  { const g = new THREE.PlaneGeometry(26, 26); g.rotateX(-PI / 2); g.translate(0, 0.006, 0); add(M.mandala, g, false); }
  // inlaid border band 1 m inside the open edges
  const band = (ax, az, bx, bz, y = 0) => {
    const len = Math.hypot(bx - ax, bz - az), g = new THREE.PlaneGeometry(len, 0.6); g.rotateX(-PI / 2);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * len / 1.6, uv.getY(k));
    xf(g, (ax + bx) / 2, y + 0.012, (az + bz) / 2, -Math.atan2(bz - az, bx - ax)); add(M.border, g, false);
  };
  band(-18.7, 16.7, 18.7, 16.7); band(18.7, -19.3, 18.7, 16.7); band(-18.7, -19.3, -18.7, -2.6); band(-18.7, 2.6, -18.7, 16.7);
  band(-18.7, -19.3, -15.6, -19.3); band(-3.6, -19.3, 3.6, -19.3); band(15.6, -19.3, 18.7, -19.3);
  // coping along the open edges, gold lip
  const coping = (x0, x1, z0, z1) => { vbox(M.pale, x0, x1, -0.5, 0.02, z0, z1, 0.05); };
  coping(19.6, 20.25, -21, 18.25); coping(-20.25, -19.6, -21, -1.6); coping(-20.25, -19.6, 1.6, 18.25); coping(-20, 20, 17.6, 18.25);
  vbox(M.gold, 20.2, 20.32, -0.4, -0.25, -21, 18.3); vbox(M.gold, -20.32, -20.2, -0.4, -0.25, -21, 18.3); vbox(M.gold, -20.3, 20.3, -0.4, -0.25, 18.2, 18.32);
  // the floating rock under it all, rose sandstone shot with gold, tapering into the cloud
  function spire(cx, cz, hx, hz, yTop, yBot, seed, exp = 2) {
    const N = 44, L = 16, pos = [], idx = [];
    for (let j = 0; j <= L; j++) {
      const t = j / L, y = yTop + (yBot - yTop) * t, neck = Math.pow(1 - t, 0.85) * (1 + 0.12 * Math.sin(t * 9 + seed)) + 0.02;
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const se = Math.pow(Math.pow(Math.abs(ca), exp) + Math.pow(Math.abs(sa), exp), -1 / exp);
        const nz = vnoise3(ca * 2 + seed, y * 0.12, sa * 2) * 0.55 + vnoise3(ca * 6, y * 0.4 + seed, sa * 6) * 0.25;
        const k = j === 0 ? 1 : Math.min(0.97, neck * (0.8 + nz * 0.3));      // never wider than its top: a falling fighter must not pass through rock
        pos.push(cx + ca * se * hx * k, y + (j === 0 ? 0 : (nz - 0.4) * 1.5), cz + sa * se * hz * k);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N, c = a + N, d = b + N; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  // one rock mass under each part, its top ring a squircle inside that part's footprint, just under the marble band (no ledge without a collider)
  add(M.rock, spire(0, -1.35, 20.1, 19.55, -0.9, -60, 3, 6)); add(M.rock, spire(0, -26, 15.9, 4.95, -0.9, -40, 5, 6)); add(M.rock, spire(0, -35, 11.9, 3.95, -0.9, -34, 9, 6));

  // ---------- lotus pools ----------
  const pools = [[-15, -7, -10, -5], [7, 15, 5, 10], [28, 35, -4, 2], [35, 42, 10, 16]];      // the court's two, then Nandana's two
  for (const [x0, x1, z0, z1] of pools) {
    cbox(x0, x1, SLAB, -0.25, z0, z1); vplane(M.lapis, x0, x1, z0, z1, -0.25);
    vbox(M.lapis, x0, x1, -0.25, 0, z0, z0 + 0.02); vbox(M.lapis, x0, x1, -0.25, 0, z1 - 0.02, z1);
    vbox(M.lapis, x0, x0 + 0.02, -0.25, 0, z0, z1); vbox(M.lapis, x1 - 0.02, x1, -0.25, 0, z0, z1);
    // marble kerb (0.12: stepped over), a gold lip and a kalasha on each corner
    sbox(M.pale, x0 - 0.4, x1 + 0.4, 0, 0.12, z0 - 0.4, z0, 0.03); sbox(M.pale, x0 - 0.4, x1 + 0.4, 0, 0.12, z1, z1 + 0.4, 0.03);
    sbox(M.pale, x0 - 0.4, x0, 0, 0.12, z0, z1, 0.03); sbox(M.pale, x1, x1 + 0.4, 0, 0.12, z0, z1, 0.03);
    for (const [cx, cz] of [[x0 - 0.2, z0 - 0.2], [x1 + 0.2, z0 - 0.2], [x0 - 0.2, z1 + 0.2], [x1 + 0.2, z1 + 0.2]]) {
      sbox(M.carve, cx - 0.3, cx + 0.3, 0.12, 0.62, cz - 0.3, cz + 0.3, 0.04); kalasha(cx, 0.62, cz, 0.55); cbox(cx - 0.2, cx + 0.2, 0.62, 1.06, cz - 0.2, cz + 0.2);
      diya(cx, 1.06, cz, 1.1);
    }
  }

  // ---------- the statue of Airavata: Indra's white elephant with four tusks, a gold caparison and an empty throne ----------
  // Built along +x (local) and turned to face south (+z).
  {
    sbox(M.base, -2.8, 2.8, 0, 0.3, -3.6, 4.9, 0.06);
    sbox(M.carve, -2.3, 2.3, 0.3, 0.95, -3.1, 4.45, 0.05);      // deep enough that the head never overhangs it (no corner to wedge in)
    vbox(M.gold, -2.36, 2.36, 0.86, 0.935, -3.16, 4.51);         // the band stops 1.5 cm under the top it wraps (a shared top z-fights)
    for (const [x, z] of [[-2.55, -3.35], [2.55, -3.35], [-2.55, 4.65], [2.55, 4.65]]) diya(x, 0.3, z, 1.2);
    const y0 = 0.95, RY = -PI / 2;
    const P = (g, mat = M.statue) => { xf(g, 0, y0, 0.5, RY); add(mat, g); };
    const ell = (sx, sy, sz, x, y, z, seg = 20, mat) => { const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)); g.scale(sx, sy, sz); g.translate(x, y, z); P(g, mat); };
    ell(1.75, 1.2, 1.08, 0, 2.3, 0, 28); ell(1.0, 1.15, 1.04, -1.0, 2.2, 0); ell(0.95, 1.2, 1.05, 0.95, 2.45, 0);
    for (const [lx, lz] of [[-1.05, -0.58], [-1.05, 0.58], [0.95, -0.58], [0.95, 0.58]]) {
      const g = new THREE.CylinderGeometry(0.4, 0.38, 1.9, 14); g.translate(lx, 0.95, lz); P(g);
      const f = new THREE.CylinderGeometry(0.44, 0.46, 0.22, 14); f.translate(lx, 0.11, lz); P(f);
      const t = new THREE.TorusGeometry(0.41, 0.05, 6, 18); t.rotateX(PI / 2); t.translate(lx, 0.5, lz); P(t, M.gold);
    }
    ell(0.85, 0.95, 0.8, 1.95, 2.95, 0);                                                          // head
    for (const s of [-1, 1]) {
      ell(0.42, 0.42, 0.38, 2.05, 3.55, s * 0.26, 16);                                            // the twin domes of the brow
      const ear = new THREE.SphereGeometry(1, 16, 12); ear.scale(0.1, 0.95, 0.78); ear.rotateY(s * 0.4); ear.translate(1.55, 2.85, s * 0.82); P(ear);
      ell(0.07, 0.07, 0.07, 2.42, 3.05, s * 0.5, 8, M.lapis);                                    // eyes
      P(tube([[2.45, 2.45, s * 0.3], [2.95, 2.2, s * 0.42], [3.35, 2.5, s * 0.5]], 0.11, 0.035, 8, 10), M.ivory);
      P(tube([[2.4, 2.62, s * 0.48], [2.85, 2.55, s * 0.74], [3.12, 2.92, s * 0.88]], 0.09, 0.03, 8, 10), M.ivory);
      for (const [tx, ty, tz] of [[3.35, 2.5, 0.5], [3.12, 2.92, 0.88]]) ell(0.05, 0.05, 0.05, tx, ty, s * tz, 6, M.gold);
    }
    P(tube([[2.6, 2.8, 0], [2.9, 2.05, 0], [3.05, 1.35, 0], [3.3, 0.95, 0], [3.62, 1.12, 0], [3.7, 1.42, 0]], 0.36, 0.11, 12, 28));
    P(tube([[-1.75, 2.9, 0], [-1.98, 2.2, 0], [-1.94, 1.35, 0]], 0.07, 0.04, 6, 8));
    // caparison: a royal-blue drape with a crimson border over the back, gold bells along its edge, a gold brow plate
    { const g = new THREE.CylinderGeometry(1, 1, 1.9, 28, 1, true, PI / 2 - 1.3, 2.6); g.rotateZ(PI / 2); g.scale(1, 1.32, 1.18); g.translate(0.05, 2.3, 0); P(g, M.silk); }
    { const g = new THREE.CylinderGeometry(1, 1, 2.0, 28, 1, true, PI / 2 - 1.36, 0.12); g.rotateZ(PI / 2); g.scale(1, 1.33, 1.19); g.translate(0.05, 2.3, 0); P(g, M.gold); }
    { const g = new THREE.CylinderGeometry(1, 1, 2.0, 28, 1, true, PI / 2 + 1.24, 0.12); g.rotateZ(PI / 2); g.scale(1, 1.33, 1.19); g.translate(0.05, 2.3, 0); P(g, M.gold); }
    { const g = new THREE.SphereGeometry(1, 16, 12, 0, PI * 2, 0, PI * 0.5); g.rotateZ(-PI / 2); g.scale(0.12, 0.62, 0.5); g.translate(2.62, 3.2, 0); P(g, M.gold); }
    { const g = new THREE.TorusGeometry(0.85, 0.06, 6, 24, PI); g.rotateY(PI / 2); g.scale(1, 1, 0.9); g.translate(2.2, 3.2, 0); P(g, M.gold); }
    // howdah throne and the white parasol (chhatra) of kingship
    { const g = new RoundedBoxGeometry(1.2, 0.3, 1.3, 2, 0.06); g.translate(0, 3.62, 0); P(g, M.gold); }
    { const g = new RoundedBoxGeometry(0.18, 0.7, 1.2, 2, 0.05); g.translate(-0.55, 4.05, 0); P(g, M.gold); }
    { const g = new RoundedBoxGeometry(0.9, 0.12, 1.1, 2, 0.04); g.translate(0.05, 3.83, 0); P(g, M.crimson); }
    for (const s of [-1, 1]) { const g = new RoundedBoxGeometry(0.9, 0.36, 0.12, 2, 0.04); g.translate(0.05, 3.95, s * 0.58); P(g, M.gold); }
    { const g = new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6); g.translate(-0.55, 4.6, 0); P(g, M.gold); }
    { const g = new THREE.ConeGeometry(1.0, 0.45, 24, 1, false); g.translate(-0.55, 5.95, 0); P(g, M.pale); }      // closed: an open cone vanishes from below
    { const g = new THREE.TorusGeometry(1.0, 0.035, 5, 32); g.rotateX(PI / 2); g.translate(-0.55, 5.73, 0); P(g, M.gold); }
    // gold bells and pearl strands on the caparison edge (world positions: local (lx, ly, lz) -> (-lz, y0 + ly, 0.5 + lx))
    for (const s of [-1, 1]) for (let k = 0; k < 9; k++) { const lx = -0.85 + k * 0.21; bead(-s * 1.12, y0 + 1.55, 0.5 + lx, 3); strand(-s * 1.1, y0 + 1.5, 0.5 + lx, 0.2, 4); }
    ring(0, y0 + 2.62, 0.5 + 1.62, 0.62, 2);
    for (let k = 0; k < 16; k++) { const t = k / 16 * TAU; strand(-Math.sin(t) * 0.98, y0 + 5.7, 0.5 - 0.55 + Math.cos(t) * 0.98, 0.25 + (k % 2) * 0.15, 4); }      // pearl fringe on the parasol                                                     // a rose garland round the neck
    // colliders (local x [a, b], z [c, d] -> world x [-d, -c], z [0.5 + a, 0.5 + b])
    const lb = (a, b, y1, y2, c, d) => cbox(-d, -c, y0 + y1, y0 + y2, 0.5 + a, 0.5 + b);
    lb(-2.0, 2.2, 0, 3.55, -1.2, 1.2); lb(2.2, 3.85, 0.75, 3.95, -0.95, 0.95); lb(-0.6, 0.6, 3.55, 4.45, -0.68, 0.68); lb(-1.55, 0.45, 5.6, 6.15, -1.0, 1.0); lb(-0.6, -0.5, 4.45, 5.6, -0.05, 0.05);
  }

  // ---------- low jali screens across the court (cover that does not close the sight lines) ----------
  function screen(x0, x1, z0, z1) {
    const ax = x1 - x0 > z1 - z0;
    vbox(M.base, x0, x1, 0, 0.3, z0, z1, 0.03);
    vbox(M.carve, x0 + (ax ? 0 : 0.04), x1 - (ax ? 0 : 0.04), 0.3, 1.1, z0 + (ax ? 0.04 : 0), z1 - (ax ? 0.04 : 0), 0.03);
    vbox(M.gold, x0 - 0.04, x1 + 0.04, 1.1, 1.16, z0 - 0.04, z1 + 0.04);
    vbox(M.pale, x0 - 0.06, x1 + 0.06, 1.16, 1.26, z0 - 0.06, z1 + 0.06, 0.03);
    for (const e of [0, 1]) { const ex = ax ? (e ? x1 - 0.2 : x0 + 0.2) : (x0 + x1) / 2, ez = ax ? (z0 + z1) / 2 : (e ? z1 - 0.2 : z0 + 0.2); kalasha(ex, 1.26, ez, 0.32); }
    cbox(x0, x1, 0, 1.26, z0, z1);
  }
  screen(-1.6, 1.6, -9.3, -8.7); screen(-1.6, 1.6, 8.7, 9.3);
  screen(-12.3, -11.7, 1.4, 4.6); screen(11.7, 12.3, -4.6, -1.4);

  // ---------- garland posts on the open edges (slender gold-capped marble posts, swags between them) ----------
  function post(x, z, h = 3.0) {
    vbox(M.base, x - 0.3, x + 0.3, 0, 0.25, z - 0.3, z + 0.3, 0.04);
    vcyl(M.marble, x, z, 0.25, h - 0.3, 0.16, 12, 0.13);
    vcyl(M.gold, x, z, h - 0.32, h - 0.26, 0.2, 12);
    const yk = kalasha(x, h - 0.26, z, 0.4);
    cbox(x - 0.3, x + 0.3, 0, 0.25, z - 0.3, z + 0.3); cbox(x - 0.17, x + 0.17, 0.25, yk, z - 0.17, z + 0.17);
    return h - 0.35;
  }
  {
    // east: a pair of posts at the mouth of each bridge to Nandana, a festoon hung across it
    for (const [za, zb] of [[-10.2, -3.8], [0.8, 7.2], [10.8, 17.1]]) { const y = post(19.2, za); post(19.2, zb); swag(19.2, y, za, 19.2, y, zb, 0.5); diya(19.2, 0.25, za - 0.45); diya(19.2, 0.25, zb + (zb > 17 ? -0.45 : 0.45)); }
    const south = [-12.5, -9, 9, 12.5];      // pairs beside the pavilions
    for (let i = 0; i < 4; i += 2) { const y = post(south[i], 17.1, 2.8); post(south[i + 1], 17.1, 2.8); swag(south[i], y, 17.1, south[i + 1], y, 17.1, 0.5); }
  }
  // low railings on parts of the south edge (gaps between them stay open to the clouds)
  rail(-19.45, -19.15, -18.5, -13.5);

  // ---------- domed apsara pavilions in the southern corners ----------
  const lamps = [];                    // hanging lamp light positions
  function pavilion(cx, cz) {
    sbox(M.pale, cx - 2.8, cx + 2.8, 0, 0.25, cz - 2.8, cz + 2.8, 0.05);
    vbox(M.gold, cx - 2.84, cx + 2.84, 0.17, 0.235, cz - 2.84, cz + 2.84);
    const necks = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) necks.push(pillar(cx + sx * 2.15, cz + sz * 2.15, 0.25, 4.1, 0.26));
    sbox(M.carve, cx - 2.7, cx + 2.7, 4.35, 4.85, cz - 2.7, cz + 2.7, 0.04);
    frustum(M.gold, 4.2, 4.38, sq(cx, cz, 3.2), sq(cx, cz, 2.7)); cbox(cx - 3.2, cx + 3.2, 4.2, 4.38, cz - 3.2, cz + 3.2);
    vbox(M.pale, cx - 2.9, cx + 2.9, 4.85, 5.0, cz - 2.9, cz + 2.9, 0.03);
    const yk = dome(cx, 5.0, cz, 2.0);
    cbox(cx - 1.9, cx + 1.9, 5.0, 7.6, cz - 1.9, cz + 1.9);
    flagpole(cx, yk, cz, 2.0, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const y = kalasha(cx + sx * 2.55, 5.0, cz + sz * 2.55, 0.35); diya(cx + sx * 2.55, y, cz + sz * 2.55, 0.9); }
    // garlands between the capitals, silk streamers in the bays, a hanging lamp, incense in the middle
    const P4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) { const [ax, az] = P4[i], [bx, bz] = P4[(i + 1) % 4]; swag(cx + ax * 2.15, 4.25, cz + az * 2.15, cx + bx * 2.15, 4.25, cz + bz * 2.15, 0.45); }
    necks.forEach((y, i) => ring(cx + P4[i][0] * 2.15, y - 0.05, cz + P4[i][1] * 2.15, 0.3));
    for (const s of [-1, 1]) { streamer(cx + s * 1.1, 4.3, cz - 2.72, 1.5, 1); streamer(cx - 2.72, 4.3, cz + s * 1.1, 1.5, 0); }
    rod(M.gold, cx, 4.35, cz, cx, 3.5, cz, 0.012, 4);
    lathe(M.gold, [[0.001, -0.12], [0.08, -0.11], [0.24, -0.02], [0.28, 0.06], [0.24, 0.08], [0.001, 0.02]], cx, 3.4, cz, 14);
    for (let k = 0; k < 5; k++) diya(cx + Math.cos(k / 5 * TAU) * 0.22, 3.46, cz + Math.sin(k / 5 * TAU) * 0.22, 0.7);
    lamps.push([cx, 3.3, cz]);
    dhoop(cx + 1.0, cz + 1.0, 0.25);
  }
  pavilion(-14, 13); pavilion(14, 13.5);

  // ---------- the Kalpavriksha: the wish-fulfilling tree on a stepped round platform ----------
  const KX = 14, KZ = -9.5;
  const fruit = [], canopy = [];       // fruit [x, y, z, s, colour], canopy blobs [x, y, z, sx, sy, sz, colour]
  {
    [[4.5, 0.25], [4.0, 0.5], [3.5, 0.75], [3.0, 1.0]].forEach(([r, y]) => {
      vcyl(M.marble, KX, KZ, y - 0.25, y - 0.03, r, 40); vcyl(M.gold, KX, KZ, y - 0.065, y - 0.015, r + 0.03, 40);
      cdisc(KX, KZ, 0, y, r, 0.12);
    });
    { const g = new THREE.CircleGeometry(2.98, 40); g.rotateX(-PI / 2); g.translate(KX, 1.0, KZ); add(M.floorT, g); }      // 1.5 cm over the gold band's top
    // trunk: several strands twisting round each other, flaring into roots
    const H = 5.4, N = 30, L = 12, pos = [], idx = [];
    for (let j = 0; j <= L; j++) {
      const t = j / L, y = 1.0 + H * t, Rb = 0.72 + 0.6 * Math.pow(1 - t, 4);
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, k = (1 + 0.28 * Math.pow(Math.max(0, Math.cos(a * 5 + t * 4.5)), 2)) * (0.92 + vnoise3(Math.cos(a) * 2, y * 0.5, Math.sin(a) * 2) * 0.14);
        pos.push(KX + Math.cos(a) * Rb * k, y, KZ + Math.sin(a) * Rb * k);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); add(M.bark, g);
    cdisc(KX, KZ, 1.0, 2.0, 1.25, 0.15); cdisc(KX, KZ, 2.0, 1.0 + H, 0.85, 0.15);
    ring(KX, 2.3, KZ, 1.02, 3); ring(KX, 2.45, KZ, 1.0, 2);                                      // a sacred thread of gold and roses
    const emerald = [C('#2f8a4a'), C('#3c9a52'), C('#257a44'), C('#58a84c')], goldLeaf = C('#d8b04a');
    const jewels = [C('#ff2a4a'), C('#2a6cff'), C('#22e07a'), C('#fff4e0'), C('#ffb020'), C('#c040ff')];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * TAU + 0.4, len = 3.0 + R() * 1.2, ex = KX + Math.cos(a) * len, ez = KZ + Math.sin(a) * len, ey = 7.2 + R() * 1.0;
      const sx = KX + Math.cos(a) * 0.5, sz = KZ + Math.sin(a) * 0.5;
      rod(M.bark, sx, 1.0 + H - 0.5, sz, ex, ey, ez, 0.34, 7, 0.12);
      for (let k = 0; k < 3; k++) {
        const t = 0.55 + R() * 0.45, bx = sx + (ex - sx) * t + (R() - 0.5) * 1.4, bz = sz + (ez - sz) * t + (R() - 0.5) * 1.4, by = ey + 0.4 + R() * 0.9, s = 1.5 + R() * 0.7;
        canopy.push([bx, by, bz, s * 1.15, s * 0.8, s * 1.15, R() < 0.22 ? goldLeaf.clone() : emerald[Math.floor(R() * 4)].clone()]);
        for (let m = 0; m < 4; m++) { const fa = R() * TAU, fr = s * (0.6 + R() * 0.45); fruit.push([bx + Math.cos(fa) * fr, by - s * 0.45 - R() * 0.35, bz + Math.sin(fa) * fr, 0.13 + R() * 0.07, jewels[Math.floor(R() * 6)]]); }
        // hanging strands of pearls
        if (k === 0) strand(bx, by - s * 0.55, bz, 0.9 + R() * 0.6, 4);
      }
    }
    for (let k = 0; k < 4; k++) canopy.push([KX + (R() - 0.5) * 2.2, 8.9 + R() * 0.6, KZ + (R() - 0.5) * 2.2, 2.3, 1.5, 2.3, emerald[k].clone()]);
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; diya(KX + Math.cos(a) * 4.25, 0.25, KZ + Math.sin(a) * 4.25, 1.0); }
  }

  // ---------- terrace, stairs, Indra's hall (the Sudharma) ----------
  function terraceTop(x0, x1, z0, z1, y) { cbox(x0, x1, SLAB, y, z0, z1); vbox(M.base, x0, x1, -1.5, y - 0.02, z0, z1); vplane(M.floorT, x0, x1, z0, z1, y); FLOORS.push([x0, x1, z0, z1, y]); }
  terraceTop(-16, 16, -31, -21, 2.5);
  vbox(M.carve, -16.02, 16.02, 0.2, 2.3, -21.04, -20.98);                                         // carved frieze on the terrace front
  vbox(M.gold, -16.1, 16.1, 2.3, 2.36, -21.12, -20.9); vbox(M.pale, -16.1, 16.1, 2.36, 2.52, -21.12, -20.9, 0.03);
  band(-15, -22.2, -4.6, -22.2, 2.5); band(4.6, -22.2, 15, -22.2, 2.5);
  // stairs: 10 steps of 0.25 x 0.5, each a box that runs back under the landing; a lapis runner up the grand stair
  function stair(x0, x1, zFoot, dir, runner) {
    for (let i = 0; i < 10; i++) {
      const za = zFoot + dir * 0.5 * i, zb = za + dir * 0.5, top = 0.25 * (i + 1);
      sbox(M.pale, x0, x1, 0, top, Math.min(za, zb), Math.max(za, zb));
      vbox(M.gold, x0, x1, top - 0.04, top - 0.01, Math.min(za, zb) - 0.012, Math.min(za, zb) + 0.002);
      if (runner) vbox(M.lapis, (x0 + x1) / 2 - 1.1, (x0 + x1) / 2 + 1.1, top, top + 0.012, Math.min(za, zb), Math.max(za, zb));
      if (i % 2 === 0) { diya(x0 + 0.2, top, (za + zb) / 2, 0.9); diya(x1 - 0.2, top, (za + zb) / 2, 0.9); }
    }
    // stair cheeks: low gold-capped marble walls along each side (cover on the way up)
    for (const sx of [x0 - 0.35, x1]) {
      for (let i = 0; i < 10; i++) { const za = zFoot + dir * 0.5 * i, zb = za + dir * 0.5; sbox(M.carve, sx, sx + 0.35, 0, 0.25 * (i + 1) + 0.6, Math.min(za, zb), Math.max(za, zb)); }
      kalasha(sx + 0.175, 0.85, zFoot + dir * 0.25, 0.4);
    }
    cbox(x0 - 0.35, x0, 0.85, 1.17, zFoot - 0.25, zFoot + 0.25); cbox(x1, x1 + 0.35, 0.85, 1.17, zFoot - 0.25, zFoot + 0.25);
  }
  stair(-4, 4, -16, -1, true); stair(-15, -12, -16, -1, false); stair(12, 15, -16, -1, false);
  // terrace railings: along the front between the stairs, and the back of the open terrace sides
  rail(-11.65, -7.5, -21.6, -21.3, 2.5); rail(7.5, 11.65, -21.6, -21.3, 2.5);
  // (the terrace sides open onto the forecourt wings: no railing there)
  // hall: podium, a solid hall behind a colonnade, a broad roof with a gold eave, the great dome and four chhatris
  cbox(-12, 12, SLAB, 2.5, -39, -31); vbox(M.base, -12, 12, -1.5, 2.48, -39, -31);
  cbox(-11, 11, 2.5, 8.4, -38.5, -30.5);
  vbox(M.marble, -11, 11, 2.5, 8.4, -38.5, -30.5);
  vbox(M.carve, -11.05, 11.05, 6.9, 8.385, -30.56, -30.48);                                       // carved frieze high on the front wall (1.5 cm under the wall top)
  const colX = [-10.5, -6.5, -2.4, 2.4, 6.5, 10.5];
  const necks = colX.map((x) => pillar(x, -29.2, 2.5, 5.9, 0.36));
  sbox(M.carve, -11.6, 11.6, 8.4, 9.0, -39.1, -28.5, 0.04);
  frustum(M.gold, 8.25, 8.42, [-12.4, 12.4, -39.8, -27.8], [-11.6, 11.6, -39.1, -28.5]); cbox(-12.4, 12.4, 8.25, 8.42, -39.8, -27.8);
  vbox(M.pale, -12.4, 12.4, 8.12, 8.25, -39.8, -27.8);
  // doorway into the lamp-lit hall: a gold frame, a pearl-hung lintel, lamps on the threshold
  vbox(M.glow, -1.8, 1.8, 2.5, 6.3, -30.53, -30.49);
  vbox(M.gold, -2.15, -1.8, 2.5, 6.6, -30.58, -30.42, 0.03); vbox(M.gold, 1.8, 2.15, 2.5, 6.6, -30.58, -30.42, 0.03); vbox(M.gold, -2.15, 2.15, 6.3, 6.7, -30.6, -30.4, 0.03);
  for (let k = 0; k < 9; k++) strand(-1.6 + k * 0.4, 6.25, -30.4, 0.5 + (k % 2) * 0.3, 4);
  diyaRow(-1.5, -30.2, 1.5, -30.2, 2.5, 0.5);
  // windows: gilded lattice over the glow
  for (const x0 of [-9, -5.2, 3.2, 7]) {
    vbox(M.glow, x0, x0 + 2, 3.6, 6.0, -30.53, -30.49);
    for (let x = x0 + 0.25; x < x0 + 1.9; x += 0.3) vbox(M.gold, x - 0.03, x + 0.03, 3.6, 6.0, -30.5, -30.45);
    for (let y = 3.85; y < 5.95; y += 0.3) vbox(M.gold, x0, x0 + 2, y - 0.03, y + 0.03, -30.5, -30.45);
    vbox(M.pale, x0 - 0.15, x0 + 2.15, 3.45, 3.6, -30.6, -30.4, 0.02); vbox(M.pale, x0 - 0.15, x0 + 2.15, 6.0, 6.2, -30.6, -30.4, 0.02);
  }
  for (let i = 0; i + 1 < colX.length; i++) swag(colX[i], 8.2, -28.75, colX[i + 1], 8.2, -28.75, colX[i + 1] - colX[i] > 4.5 ? 0.85 : 0.6);
  colX.forEach((x, i) => { ring(x, necks[i] - 0.05, -29.2, 0.38); strand(x, necks[i] - 0.1, -28.8, 1.0); });
  for (const x of [-8.5, -4.45, 4.45, 8.5]) { streamer(x - 0.5, 8.3, -28.6, 2.2, 0); streamer(x + 0.5, 8.3, -28.6, 2.2, 1); }
  diyaRow(-11.4, -28.4, 11.4, -28.4, 9.0, 0.7);
  {
    const yk = dome(0, 9.0, -34.5, 5.0);
    cdisc(0, -34.5, 9.0, 13.0, 4.9, 0.4); cdisc(0, -34.5, 13.0, 15.5, 3.6, 0.4);
    flagpole(0, yk, -34.5, 3.2, 0, 3.4);
    for (const [x, z] of [[-9.3, -30.6], [9.3, -30.6], [-9.3, -37.6], [9.3, -37.6]]) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) vbox(M.marble, x + sx * 0.9 - 0.14, x + sx * 0.9 + 0.14, 9.0, 10.6, z + sz * 0.9 - 0.14, z + sz * 0.9 + 0.14, 0.03);
      vbox(M.carve, x - 1.15, x + 1.15, 10.6, 10.95, z - 1.15, z + 1.15, 0.03);
      const y2 = dome(x, 10.95, z, 0.95); cbox(x - 1.15, x + 1.15, 9.0, 12.4, z - 1.15, z + 1.15);
      flagpole(x, y2, z, 1.6, x < 0 ? 3 : 4, 1.6);
    }
  }
  // flanking the head of the grand stair: two fire urns, incense behind them
  // (on the terrace, not on the court below: a free-standing urn by the stair foot was where bots walking the terrace wall wedged)
  fireUrn(-5.6, -22.6, 2.5); fireUrn(5.6, -22.6, 2.5);
  dhoop(-5.0, -24.6, 2.5); dhoop(5.0, -24.6, 2.5);

  // ---------- the bridge gate and the rainbow bridge ----------
  {
    for (const sz of [-2.3, 2.3]) { const yn = pillar(-19.0, sz, 0, 4.6, 0.3); ring(-19.0, yn - 0.05, sz, 0.32); strand(-19.0, yn - 0.1, sz + (sz > 0 ? -0.32 : 0.32), 1.6); }
    sbox(M.carve, -19.6, -18.4, 4.6, 5.1, -2.9, 2.9, 0.04);
    vbox(M.gold, -19.7, -18.3, 5.1, 5.2, -3.0, 3.0);
    frustum(M.carve, 5.2, 5.75, [-19.4, -18.6, -1.6, 1.6], [-19.3, -18.7, -0.7, 0.7]); cbox(-19.4, -18.6, 5.2, 5.75, -1.6, 1.6);
    const yk = kalasha(-19.0, 5.75, 0, 0.5); flagpole(-19.0, yk, 0, 1.6, 4);
    for (const sz of [-2.6, 2.6]) { const y = kalasha(-19.0, 5.2, sz, 0.4); diya(-19.0, y, sz, 0.9); }
    swag(-18.85, 4.55, -2.0, -18.85, 4.55, 2.0, 0.55);
    // deck: eight boxes rising to 0.6 in the middle (each rise a small step); rainbow-banded, with gold edges
    const xa = -20, xb = -25.8, n = 8, w = (xa - xb) / n;
    for (let i = 0; i < n; i++) {
      const x1 = xa - i * w, x0 = x1 - w, top = 0.02 + 0.58 * Math.sin(PI * (i + 0.5) / n);
      cbox(x0, x1, top - 0.35, top, -1.5, 1.5);
      const g = new THREE.BoxGeometry(w + 0.01, 0.35, 3.0); g.translate((x0 + x1) / 2, top - 0.175, 0); add(M.rainbow, g, false);
      for (const s of [-1, 1]) vbox(M.gold, x0, x1 + 0.01, top - 0.38, top + 0.02, s * 1.5 - 0.04, s * 1.5 + 0.04);
    }
  }
  // the island: a disc of marble at y 0, a fire altar in the middle, four garland posts, open edges all round
  const IX = -29.5, IZ = 0, IR = 4.2;
  {
    cdisc(IX, IZ, SLAB, 0, IR, 0.12);
    { const g = new THREE.CircleGeometry(IR, 48); g.rotateX(-PI / 2); g.translate(IX, 0, IZ); add(M.floor, g); }
    { const g = new THREE.CircleGeometry(IR - 0.15, 48); g.rotateX(-PI / 2); g.translate(IX, 0.006, IZ); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.5 + (uv.getX(k) - 0.5) * 0.34, 0.5 + (uv.getY(k) - 0.5) * 0.34); add(M.mandala, g, false); }
    { const g = new THREE.CylinderGeometry(IR + 0.12, IR, 0.5, 48, 1, true); g.translate(IX, -0.24, IZ); add(M.pale, g); }
    { const g = new THREE.TorusGeometry(IR + 0.1, 0.05, 5, 48); g.rotateX(PI / 2); g.translate(IX, -0.3, IZ); add(M.gold, g); }
    add(M.rock, spire(IX, IZ, IR, IR, -0.5, -22, 77, 2));
    fireUrn(IX, IZ, 0, 1.1);
    const pp = [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]].map(([dx, dz]) => [IX + dx, IZ + dz]);
    const ys = pp.map(([x, z]) => post(x, z, 3.1));
    for (let i = 0; i < 4; i++) swag(pp[i][0], ys[i], pp[i][1], pp[(i + 1) % 4][0], ys[i], pp[(i + 1) % 4][1], 0.6);
  }

  // ==================================================================================================================
  // ---------- round 4: the realm grows to about 2.3 times its floor (docs/ROUND4.md sections 1, 6, 7) ----------
  // Round the old court, which stays the heart: the forecourt wings of the Sudharma (y 2.5) west and east of the
  // terrace, each with a roofed cloister along its back and a grove of free columns; Nandana, the garden of the devas,
  // east across three bridges (a lawn, two lotus pools, groves of parijata and wish-trees); the Rangashala, the
  // apsaras' dancing terrace, floating south (y 1.5) up two stair-bridges; the Gandharva terrace south-west (y 2.5);
  // the Pearl terrace south-east (y 1.5) with its ring of columns; the cloud quay west (y 1.5) beyond the island.
  // Open edges everywhere fall to the clouds. What breaks is a destruct.js prop and is in no merged mesh; every fire
  // is a flames.js flame (one instanced draw for all of them, steady at any distance).
  // ==================================================================================================================
  const F = createFlames(scene, { max: 1024 });
  const D = createDestruct(scene, { colliders, killY: -12, groundAt: (x, z, y) => groundTop(x, z, y) }, {
    style: { stone: '#f3eee4', stone2: '#d9cdb9', wood: '#9a6a3e', bark: '#86603f', leaf: '#5e9a4a', metal: '#e3b850', clay: '#d9a94e', cloth: '#e6a52e' }, flames: F });
  const FL = [];                       // arena.flames: every real fire { x, y, z, r, kind, k, lx, lz } (k drawn each frame)
  const fire = (x, y, z, kind, size, prop = null) => {
    const i = F.add({ x, y, z, size, kind }); if (i < 0) return null;
    const rec = { x, y, z, r: F.sources[i].r, kind, k: 1, lx: 0, lz: 0, m: [i], prop, _k: 1, _lx: 0, _lz: 0 }; FL.push(rec); return rec;
  };
  // a deck: collider slab, marble base, a floor plane on top; listed in FLOORS
  function deck(x0, x1, z0, z1, y, mat = M.floorT, b0 = y - 1.5) { cbox(x0, x1, b0, y, z0, z1); vbox(M.base, x0, x1, b0, y - 0.02, z0, z1); vplane(mat, x0, x1, z0, z1, y); FLOORS.push([x0, x1, z0, z1, y]); }
  // pale coping and a gold lip along open edges, just inside the collider (no ledge to stand on that is not solid);
  // sides { n, s, w, e } each a list of gaps [a, b] left open where a bridge or stair joins
  function rim(x0, x1, z0, z1, y, sides) {
    const run = (a, b, gaps, fn) => { let s = a; for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > s) fn(s, Math.min(g0, b)); s = Math.max(s, g1); } if (b > s + 0.05) fn(s, b); };
    const t = 0.3, cp = (a0, a1, b0, b1) => { vbox(M.pale, a0, a1, y - 0.5, y + 0.02, b0, b1, 0.03); };
    // a lamp every 2.4 m along each run of coping: the open edge reads at night-blue distance as a line of light
    const lit = (ax, az, bx, bz) => { if (Math.hypot(bx - ax, bz - az) > 1.2) diyaRow(ax, az, bx, bz, y + 0.02, 2.4); };
    if (sides.n) run(x0, x1, sides.n, (a, b) => { lit(a + 0.4, z0 + 0.15, b - 0.4, z0 + 0.15); cp(a, b, z0, z0 + t); vbox(M.gold, a, b, y - 0.42, y - 0.28, z0 - 0.05, z0 + 0.05); });
    if (sides.s) run(x0, x1, sides.s, (a, b) => { lit(a + 0.4, z1 - 0.15, b - 0.4, z1 - 0.15); cp(a, b, z1 - t, z1); vbox(M.gold, a, b, y - 0.42, y - 0.28, z1 - 0.05, z1 + 0.05); });
    if (sides.w) run(z0, z1, sides.w, (a, b) => { lit(x0 + 0.15, a + 0.4, x0 + 0.15, b - 0.4); cp(x0, x0 + t, a, b); vbox(M.gold, x0 - 0.05, x0 + 0.05, y - 0.42, y - 0.28, a, b); });
    if (sides.e) run(z0, z1, sides.e, (a, b) => { lit(x1 - 0.15, a + 0.4, x1 - 0.15, b - 0.4); cp(x1 - t, x1, a, b); vbox(M.gold, x1 - 0.05, x1 + 0.05, y - 0.42, y - 0.28, a, b); });
  }
  // the rose rock each floating part stands on, tapering into the cloud
  let rockSeed = 20;
  const rockUnder = (x0, x1, z0, z1, top, depth) => add(M.rock, spire((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2 - 0.08, (z1 - z0) / 2 - 0.08, top, top - depth, rockSeed++, 6));
  const bridgeClouds = [];             // soft cloud puffs drifting under the bridges (added to the cloud billboards)
  // a flight of steps rising from a (at yLo) toward b, 0.25 up per 0.5 along; open sides fall to the clouds.
  // solid: blocks down to the floor (a stair standing on a floor: nothing to walk under)
  function steps(axis, a, b, c0, c1, yLo, yHi, solid = false) {
    const dir = Math.sign(b - a), n = Math.round((yHi - yLo) / 0.25);
    for (let i = 1; i <= n; i++) {
      const p0 = a + dir * 0.5 * (i - 1), p1 = a + dir * 0.5 * i, top = yLo + 0.25 * i, lo = Math.min(p0, p1), hi = Math.max(p0, p1), y0 = solid ? yLo - 0.35 : top - 0.6;
      if (axis === 'x') { sbox(M.pale, lo, hi, y0, top, c0, c1); vbox(M.gold, p0 - 0.012, p0 + 0.012, top - 0.05, top - 0.015, c0, c1); }
      else { sbox(M.pale, c0, c1, y0, top, lo, hi); vbox(M.gold, c0, c1, top - 0.05, top - 0.015, p0 - 0.012, p0 + 0.012); }
      if (i % 2 === 0) { const m = (p0 + p1) / 2; if (axis === 'x') { diya(m, top, c0 + 0.18, 0.9); diya(m, top, c1 - 0.18, 0.9); } else { diya(c0 + 0.18, top, m, 0.9); diya(c1 - 0.18, top, m, 0.9); } }
    }
    const m = (a + b) / 2, mc = (c0 + c1) / 2; if (!solid) bridgeClouds.push([axis === 'x' ? m : mc, yLo - 4.5, axis === 'x' ? mc : m, 9]);
  }
  // a flat bridge deck between two parts
  function span(axis, a, b, c0, c1, y, mat = M.pale) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (axis === 'x') { sbox(mat, lo, hi, y - 0.35, y, c0, c1); for (const c of [c0, c1]) vbox(M.gold, lo, hi, y - 0.38, y - 0.1, c - 0.04, c + 0.04); }
    else { sbox(mat, c0, c1, y - 0.35, y, lo, hi); for (const c of [c0, c1]) vbox(M.gold, c - 0.04, c + 0.04, y - 0.38, y - 0.1, lo, hi); }
    const m = (lo + hi) / 2, mc = (c0 + c1) / 2; bridgeClouds.push([axis === 'x' ? m : mc, y - 5, axis === 'x' ? mc : m, 10]);
  }
  const props = [], trees = [];
  const prop = (kind, x, y, z, yaw = 0, s = 1, o = {}) => { const p = D.add({ kind, x, y, z, yaw, s, ...o }); props.push(p); return p; };
  const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);      // yaw that turns a prop's front (+z) toward a point
  const tree = (x, y, z, s, jewels, yaw = R() * TAU) => { const p = prop('tree', x, y, z, yaw, s, { variant: 'broad' }); trees.push({ p, jewels }); return p; };
  const lampStand = (x, y, z, s = 1) => { const p = prop('lamp', x, y, z, R() * TAU, s); fire(x, y + 3.02 * s, z, 'torch', 0.85 * s, p); return p; };
  const urn = (x, y, z, s = 1) => prop('urn', x, y, z, R() * TAU, s);
  // garden bench of white marble on carved feet: a 'custom' prop (its own mesh, broken up from its box)
  const benchGeo = (() => {
    const parts = [];
    const bx = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); parts.push(clean(g)); };
    bx(1.9, 0.1, 0.52, 0, 0.44, 0); bx(1.96, 0.04, 0.56, 0, 0.51, 0);
    for (const sx of [-0.72, 0.72]) { bx(0.2, 0.38, 0.46, sx, 0.2, 0); bx(0.3, 0.06, 0.52, sx, 0.03, 0); }
    const g = mergeGeometries(parts); worldUV(g, 1 / 1.5); return g;
  })();
  const bench = (x, y, z, yaw) => { const m = new THREE.Mesh(benchGeo, M.pale); m.position.set(x, y, z); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; root.add(m); m.updateMatrixWorld(true); return prop('custom', x, y, z, yaw, 1, { mesh: m, hp: 70 }); };

  // ---------- the forecourt wings of the Sudharma (y 2.5), joined to the terrace at x +-16 ----------
  for (const S of [-1, 1]) {
    const X = (x) => S * x, xr = (a, b) => S > 0 ? [a, b] : [-b, -a];
    { const [a, b] = xr(16, 42); deck(a, b, -31, -21, 2.5, M.floorT, -1.5); }
    { const [a, b] = xr(12, 42); deck(a, b, -42, -31, 2.5, M.floorT, -1.5); }
    { const [a, b] = xr(12, 42); rockUnder(a, b, -42, -21, -1.1, 30); }
    // the wing's front over the court, the garden or the void: the terrace's frieze, gold band and coping carried on
    { const [a, b] = xr(16, 42); vbox(M.carve, a, b, 0.2, 2.3, -21.04, -20.98); vbox(M.gold, a, b, 2.3, 2.36, -21.12, -20.9); vbox(M.pale, a, b, 2.36, 2.52, -21.12, -20.9, 0.03); }
    { const [a, b] = xr(16, 42); rim(a, b, -42, -21, 2.5, S > 0 ? { e: [] } : { w: [] }); }
    // the cloister: a back wall with lamp-lit bays, a colonnade and a carved roof with lamps along its edge
    { const [a, b] = xr(12, 42); sbox(M.marble, a, b, 2.5, 7.1, -42, -41.5); sbox(M.carve, a, b, 7.1, 7.6, -42.2, -38.7, 0.04); vbox(M.pale, a - 0.05, b + 0.05, 7.6, 7.72, -42.25, -38.62, 0.03); vbox(M.gold, a, b, 7.25, 7.33, -38.74, -38.64); diyaRow(a + 0.4, -38.8, b - 0.4, -38.8, 7.72, 1.1); }
    const cx = [15, 19.5, 24, 28.5, 33, 37.5, 41.5];
    const nk = cx.map((x) => pillar(X(x), -39.4, 2.5, 4.6, 0.26));
    for (let i = 0; i + 1 < cx.length; i++) {
      const m = X((cx[i] + cx[i + 1]) / 2); vbox(M.glow, m - 1.0, m + 1.0, 3.4, 5.8, -41.52, -41.48);
      for (let x = -0.85; x < 0.9; x += 0.34) vbox(M.gold, m + x - 0.025, m + x + 0.025, 3.4, 5.8, -41.48, -41.44);
      swag(X(cx[i]), 6.95, -38.95, X(cx[i + 1]), 6.95, -38.95, 0.5);
      streamer(m, 7.05, -38.9, 1.6, (i + (S > 0 ? 0 : 1)) % 2 ? 1 : 3);
    }
    nk.forEach((y, i) => ring(X(cx[i]), y - 0.05, -39.4, 0.3));
    for (const x of [14, 23, 32, 41]) { const yk = kalasha(X(x), 7.72, -40.4, 0.5); diya(X(x), yk, -40.4, 0.9); }
    flagpole(X(42.2), 2.5, -21.6, 2.6, S > 0 ? 3 : 0);
    // a grove of free marble columns (they topple), a kiosk, lamps, golden urns and a seated deva looking south
    for (const x of [19, 26, 33]) for (const z of [-26, -35]) prop('pillar', X(x), 2.5, z, 0, 1);
    prop('shrine', X(39.5), 2.5, -30.5, S > 0 ? -PI / 2 : PI / 2, 1);
    lampStand(X(22.5), 2.5, -22.4); lampStand(X(40.8), 2.5, -22.4);
    urn(X(35.5), 2.5, -22.8); urn(X(14), 2.5, -36.5);
    prop('statue', X(29.5), 2.5, -22.8, 0, 1);
    fireUrn(X(30), -37.2, 2.5);
  }

  // ---------- Nandana, the garden of the devas (y 0): lawn, two lotus pools, groves; three bridges from the court ----------
  // (its pools are in the pool list above: [28, 35, -4, 2] and [35, 42, 10, 16])
  for (const [x0, x1, z0, z1] of [[24, 45, -21, -4], [24, 28, -4, 2], [35, 45, -4, 2], [24, 45, 2, 10], [24, 35, 10, 16], [42, 45, 10, 16], [24, 45, 16, 27]]) deck(x0, x1, z0, z1, 0, M.lawn, -1.5);
  rockUnder(24, 45, -21, 27, -1.1, 46);
  rim(24, 45, -21, 27, 0, { w: [[-9.5, -4.5], [1.5, 6.5], [11.5, 16.5]], e: [], s: [[30, 35]], n: [[24, 42]] });
  for (const [z0, z1] of [[-9.5, -4.5], [1.5, 6.5], [11.5, 16.5]]) span('x', 20, 24, z0, z1, 0);
  steps('z', -16, -21, 36, 41, 0, 2.5, true);                 // up to the east wing
  steps('z', 27, 30, 30, 35, 0, 1.5);                         // up to the Pearl terrace
  // marble paths through the lawn (1.2 cm over the grass)
  for (const [x0, x1, z0, z1] of [[24, 45, 3, 5], [37, 39, -16, 3], [31.5, 33.5, 5, 27], [24, 37, -8, -6], [24, 31.5, 13, 15]]) vplane(M.floor, x0, x1, z0, z1, 0.012);
  tree(27, 0, -15, 1.0, false); tree(43.5, 0, -18, 0.95, false); tree(43, 0, 2, 1.0, false); tree(27, 0, 10, 0.95, false); tree(30, 0, 24, 1.0, false); tree(43, 0, 24, 0.9, false);
  tree(38, 0, -10, 1.25, true); tree(39, 0, 22, 1.3, true);    // wish-trees hung with jewelled fruit
  bench(31.5, 0, -6.2, 0); bench(38.5, 0, 8.6, 0); bench(25.4, 0, 23.5, PI / 2);
  prop('arch', 26, 0, 4, PI / 2, 1);                          // the torana at the head of the garden walk
  lampStand(25.2, 0, -10.6); lampStand(25.2, 0, -3.4);
  urn(44, 0, -14); urn(44, 0, 8); urn(26.5, 0, 26);
  prop('statue', 44, 0, 13, -PI / 2, 1);                      // a seated apsara by the lower pool
  fireUrn(42.5, -5, 0);
  // a lotus fountain of white marble in the upper pool: a fluted stem, a wide lotus bowl, a gold kalasha
  {
    const fx = 33, fz = -1;
    vcyl(M.carve, fx, fz, -0.25, 0.25, 0.75, 20, 0.62); lathe(M.pale, [[0.001, 0], [0.2, 0], [0.18, 0.5], [0.22, 0.75], [0.62, 0.95], [0.75, 1.08], [0.66, 1.12], [0.001, 1.04]], fx, 0.25, fz, 24);
    kalasha(fx, 1.28, fz, 0.5, M.gold); cdisc(fx, fz, -0.25, 0.25, 0.75, 0.12); cbox(fx - 0.24, fx + 0.24, 0.25, 1.0, fz - 0.24, fz + 0.24); cdisc(fx, fz, 1.0, 1.37, 0.7, 0.15);
    for (let k = 0; k < 8; k++) { const t = k / 8 * TAU; diya(fx + Math.cos(t) * 0.68, 1.33, fz + Math.sin(t) * 0.68, 0.8); }
  }
  for (const [x, z] of [[24.4, -20.6], [44.6, -20.6], [44.6, 26.6], [24.4, 26.6]]) flagpole(x, 0, z, 2.6, 2);

  // ---------- the Rangashala: the apsaras' dancing terrace (y 1.5), up two stair-bridges from the court ----------
  deck(-15, 15, 23, 39, 1.5); rockUnder(-15, 15, 23, 39, 0.1, 30);
  rim(-15, 15, 23, 39, 1.5, { n: [[-8.5, -3.5], [3.5, 8.5]], s: [], w: [[26, 30]], e: [[32, 36]] });
  for (const [x0, x1] of [[-8.5, -3.5], [3.5, 8.5]]) { steps('z', 18, 21, x0, x1, 0, 1.5); span('z', 21, 23, x0, x1, 1.5); }
  band(-11, 26, 11, 26, 1.5); band(-11, 36, 11, 36, 1.5); band(-11, 26.3, -11, 35.7, 1.5); band(11, 26.3, 11, 35.7, 1.5);
  // the dancers' dais: a low round step of white marble ringed in lapis and gold, a lotus of gold at its heart
  {
    const dx = 0, dz = 31, y = 1.5;
    vcyl(M.base, dx, dz, y, y + 0.235, 3.2, 48); vcyl(M.gold, dx, dz, y + 0.17, y + 0.22, 3.23, 48); cdisc(dx, dz, y, y + 0.25, 3.2, 0.12);
    const disc = (mat, r0, r1, h) => { const g = new THREE.RingGeometry(r0, r1, 48); g.rotateX(-PI / 2); g.translate(dx, h, dz); add(mat, g); };
    disc(M.pale, 0.001, 3.12, y + 0.25); disc(M.lapis, 2.3, 2.9, y + 0.262); disc(M.gold, 2.9, 2.98, y + 0.262); disc(M.gold, 2.22, 2.3, y + 0.262);
    for (let k = 0; k < 8; k++) { const t = k / 8 * TAU, g = new THREE.CircleGeometry(0.5, 12); g.scale(1.9, 0.75, 1); g.translate(1.15, 0, 0); g.rotateX(-PI / 2); g.rotateY(t); g.translate(dx, y + 0.262, dz); add(M.gold, g); }
    for (let k = 0; k < 12; k++) { const t = k / 12 * TAU; diya(dx + Math.cos(t) * 3.05, y + 0.25, dz + Math.sin(t) * 3.05, 0.9); }
  }
  for (const [x, z] of [[-12.5, 25.5], [12.5, 25.5], [-12.5, 36.5], [12.5, 36.5]]) fireUrn(x, z, 1.5);
  for (const [x, z] of [[-4.5, 28.6], [4.5, 28.6], [-4.5, 33.4], [4.5, 33.4]]) prop('idol', x, 1.5, z, face(x, z, 0, 31), 1.5);      // gandharvas, the musicians, round the dancers
  lampStand(0, 1.5, 24.4); lampStand(0, 1.5, 37.6); lampStand(-14, 1.5, 33.4); lampStand(14, 1.5, 28.6);
  for (const [x, z] of [[-14.6, 38.6], [14.6, 38.6]]) flagpole(x, 1.5, z, 2.6, 1);

  // ---------- the Gandharva terrace (y 2.5), south-west: stairs down to the court, a bridge to the Rangashala ----------
  deck(-44, -25, 10, 34, 2.5); rockUnder(-44, -25, 10, 34, 1.1, 34);
  rim(-44, -25, 10, 34, 2.5, { n: [[-44, -39]], s: [], w: [], e: [[10, 15], [26, 30]] });
  steps('x', -20, -25, 10, 15, 0, 2.5);
  span('x', -25, -21, 26, 30, 2.5); steps('x', -19, -21, 26, 30, 1.5, 2.5); span('x', -19, -15, 26, 30, 1.5);
  prop('shrine', -38, 2.5, 28, PI / 2, 1); prop('shrine', -29.5, 2.5, 30.6, PI, 1);
  prop('wall', -43.2, 2.5, 16, PI / 2, 0.55); prop('wall', -43.2, 2.5, 22.5, PI / 2, 0.55); prop('wall', -35, 2.5, 33.2, 0, 0.55);
  tree(-27, 2.5, 23.5, 1.0, false); tree(-41.5, 2.5, 32, 0.95, true);
  urn(-26, 2.5, 17.5); urn(-33, 2.5, 11);
  lampStand(-26, 2.5, 33); lampStand(-37.5, 2.5, 11);
  fireUrn(-34.5, 22, 2.5);
  prop('statue', -36.5, 2.5, 14.6, PI * 0.15, 1);              // a seated deva facing the court below
  prop('pillar', -40, 2.5, 19, 0, 1); prop('pillar', -40, 2.5, 25, 0, 1); prop('pillar', -29, 2.5, 26.5, 0, 1);
  prop('wall', -33, 2.5, 27.6, 0, 0.55);
  for (const [x, z] of [[-43.6, 33.6], [-25.4, 33.6]]) flagpole(x, 2.5, z, 2.6, 4);

  // ---------- the Pearl terrace (y 1.5), south-east: a ring of columns round a fire, a gateway from the Rangashala ----------
  deck(19, 44, 30, 45, 1.5); rockUnder(19, 44, 30, 45, 0.1, 28);
  rim(19, 44, 30, 45, 1.5, { w: [[32, 36]], n: [[30, 35]], e: [], s: [] });
  span('x', 15, 19, 32, 36, 1.5);
  for (let k = 0; k < 6; k++) { const t = (k * 60 + 30) * PI / 180; prop('pillar', 32 + Math.cos(t) * 4.5, 1.5, 38.5 + Math.sin(t) * 4.5, 0, 1); }
  fireUrn(32, 38.5, 1.5);
  prop('arch', 23.5, 1.5, 34, PI / 2, 1);
  bench(40.5, 1.5, 33, 0);
  urn(42.5, 1.5, 43.5); urn(20.5, 1.5, 43.5);
  for (const [x, z] of [[43.6, 30.4], [43.6, 44.6], [19.4, 44.6]]) flagpole(x, 1.5, z, 2.6, 0);

  // ---------- the cloud quay (y 1.5), west beyond the island: up from the island, up again to the west wing ----------
  deck(-45, -36, -18, 8, 1.5); rockUnder(-45, -36, -18, 8, 0.1, 30);
  rim(-45, -36, -18, 8, 1.5, { e: [[-2, 2]], n: [[-42, -38]], w: [], s: [[-44, -39]] });
  steps('x', -33, -36, -2, 2, 0, 1.5);
  steps('z', -18, -20, -42, -38, 1.5, 2.5); span('z', -21, -20, -42, -38, 2.5);
  steps('z', 8, 10, -44, -39, 1.5, 2.5);                      // and up to the Gandharva terrace
  prop('wall', -44.3, 1.5, -12, PI / 2, 0.55); prop('wall', -44.3, 1.5, 4, PI / 2, 0.55);
  lampStand(-37, 1.5, -15); lampStand(-37, 1.5, 5.8);
  urn(-44, 1.5, -17);
  tree(-38.6, 1.5, -6.5, 0.95, false);
  fireUrn(-40.5, -10, 1.5);
  for (const [x, z] of [[-44.6, -17.6], [-44.6, 7.6]]) flagpole(x, 1.5, z, 2.6, 3);

  // ---------- props in the old court and on the terrace: lamp stands, golden urns, parijatas on carved planters ----------
  lampStand(-5, 0, -6.5); lampStand(5, 0, 7.5);
  urn(-10.6, 0, -3.6); urn(10.6, 0, 3.6); urn(-17.6, 0, -17.6); urn(17.5, 0, -17.5);
  for (const [x, y, z, s] of [[-14.3, 2.5, -23.4, 1.0], [14.3, 2.5, -23.4, 1.0], [-17.6, 0, -6.8, 0.9], [17.8, 0, 8.9, 0.9]]) {
    vcyl(M.carve, x, z, y, y + 0.5, 0.75 * s, 16, 0.65 * s); cdisc(x, z, y, y + 0.5, 0.75 * s, 0.12);
    tree(x, y + 0.5, z, s * 0.85, false);
  }

  // ---------- water ----------
  const waterU = (alpha) => ({ ...SKY, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: U.uTime, uAlpha: { value: alpha },
    uDeep: { value: C('#14607e') }, uShallow: { value: C('#3ab0b4') }, uSunCol: { value: C('#fff2d0') },
    tRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uRefl: { value: 0 } });
  const poolMat = new THREE.ShaderMaterial({
    uniforms: waterU(0.6), transparent: true, depthWrite: false, fog: true,
    vertexShader: `varying vec3 vW;
${FOG_V}
void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime, uAlpha, uRefl;
uniform sampler2D tRefl;
uniform mat4 uReflMat;
uniform vec3 uDeep, uShallow, uSunCol;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}${FOG_F}
float hgt(vec2 p){ return vnoise(p * 1.7 + uTime * vec2(.31, .22)) + .55 * vnoise(p * 3.3 - uTime * vec2(.27, .41)) + .3 * vnoise(p * 7.1 + uTime * vec2(.6, -.35)); }
void main(){
  vec2 p = vW.xz;
  float e = .05, h0 = hgt(p), hx = hgt(p + vec2(e, 0.)), hz = hgt(p + vec2(0., e));
  vec3 n = normalize(vec3((h0 - hx) / e * .06, 1., (h0 - hz) / e * .06));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .04 + .96 * pow(1. - max(dot(n, V), 0.), 5.);
  vec3 base = mix(uDeep, uShallow, .4 + .25 * h0);
  vec3 rc = skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z)));
  if (uRefl > .001) { vec4 q = uReflMat * vec4(vW, 1.); rc = mix(rc, texture2D(tRefl, q.xy / q.w + n.xz * .2).rgb, uRefl); }      // uRefl blends 0..1 over 0.25 s (quality.js)
  vec3 c = mix(base, rc, clamp(fr * 1.1 + .1 + uRefl * .4, 0., 1.));
  c += uSunCol * pow(max(dot(Rf, uSunDir), 0.), 180.) * 4.;
  c += vec3(.95, .98, 1.) * smoothstep(.72, .95, h0 / 1.85) * .1;
  gl_FragColor = vec4(c, mix(uAlpha, 1., fr));
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`,
  });
  let poolMesh = null;
  {
    const parts = pools.map(([x0, x1, z0, z1]) => { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, -0.05, (z0 + z1) / 2); return g; });
    poolMesh = new THREE.Mesh(mergeGeometries(parts), poolMat); poolMesh.renderOrder = 1; root.add(poolMesh);
  }
  // lotus pads and flowers (pink and white) on the pools
  {
    const spots = [];
    for (const [x0, x1, z0, z1] of pools) for (let tries = 0, n = 0; tries < 400 && n < 22; tries++) {
      const x = x0 + 0.5 + R() * (x1 - x0 - 1), z = z0 + 0.5 + R() * (z1 - z0 - 1), s = 0.26 + R() * 0.22;
      if (spots.some(([px, pz, ps]) => Math.hypot(x - px, z - pz) < s + ps + 0.1)) continue;
      spots.push([x, z, s]); n++;
    }
    const padGeo = new THREE.CircleGeometry(1, 14, 0.25, TAU - 0.5); padGeo.rotateX(-PI / 2);
    const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide }), spots.length);
    spots.forEach(([x, z, s], i) => { _o.position.set(x, -0.04, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(s, 1, s); _o.updateMatrix(); pads.setMatrixAt(i, _o.matrix); pads.setColorAt(i, C('#3d8a3a').lerp(C('#7aaa40'), R() * 0.7)); });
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
      for (let i = 0; i < 8; i++) petal(0.2, 0.09, 0.35, i * TAU / 8, 0.0, [1, 0.9, 0.92], [0.95, 0.5, 0.68]);
      for (let i = 0; i < 6; i++) petal(0.14, 0.07, 0.95, i * TAU / 6 + 0.3, 0.01, [1, 0.95, 0.95], [0.98, 0.6, 0.74]);
      const c = new THREE.CylinderGeometry(0.035, 0.04, 0.045, 8); c.deleteAttribute('uv'); c.translate(0, 0.03, 0);
      const cc = new Float32Array(c.attributes.position.count * 3); for (let i = 0; i < cc.length; i += 3) { cc[i] = 1; cc[i + 1] = 0.8; cc[i + 2] = 0.22; }
      c.setAttribute('color', new THREE.BufferAttribute(cc, 3)); parts.push(c.toNonIndexed());
      return mergeGeometries(parts);
    })();
    const fl = spots.filter((_, i) => i % 3 === 0);
    const flowers = new THREE.InstancedMesh(lotusGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), fl.length);
    fl.forEach(([x, z, s], i) => { _o.position.set(x + s * 0.3, -0.035, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(1.4 + R() * 0.6); _o.updateMatrix(); flowers.setMatrixAt(i, _o.matrix); flowers.setColorAt(i, i % 2 ? C('#ffffff') : C('#ffd0dc')); });
    flowers.castShadow = true; root.add(flowers);
  }

  // ---------- scattered petals on the floor ----------
  {
    const N = 760, g = new THREE.CircleGeometry(1, 6); g.rotateX(-PI / 2);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), N);
    const cols = [C('#fff6f0'), C('#ffd0dc'), C('#f6a03a'), C('#ffe8a0'), C('#ff9ab0')];
    const inPool = (x, z) => pools.some(([x0, x1, z0, z1]) => x > x0 - 0.5 && x < x1 + 0.5 && z > z0 - 0.5 && z < z1 + 0.5);
    const area = FLOORS.map(([x0, x1, z0, z1]) => (x1 - x0) * (z1 - z0)), tot = area.reduce((p, q) => p + q, 0);
    for (let i = 0; i < N; i++) {
      let x, z, y, tries = 0;
      do { let w = R() * tot, k = 0; while (k < area.length - 1 && w > area[k]) w -= area[k++]; const [x0, x1, z0, z1, fy] = FLOORS[k]; x = x0 + 0.3 + R() * (x1 - x0 - 0.6); z = z0 + 0.3 + R() * (z1 - z0 - 0.6); y = fy; tries++; }
      while (tries < 20 && (inPool(x, z) || (Math.abs(x) < 2.9 && z > -3.7 && z < 5.0) || Math.hypot(x - KX, z - KZ) < 4.6 || Math.abs(groundTop(x, z, y + 0.3) - y) > 0.01));
      _o.position.set(x, y + 0.018, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(0.05, 1, 0.032); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); im.setColorAt(i, cols[Math.floor(R() * 5)]);
    }
    root.add(im);
  }

  // ---------- merge the static buckets ----------
  for (const [x0, x1, z0, z1, y] of SEALS.swarga) { vbox(M.pale, x0, x1, y - 0.3, y, z0, z1, 0.02); cbox(x0, x1, y - 6, y, z0, z1); }      // seams in the floor found by the crowd test: a visible tile with its collision (public/js/seals.js)
  for (const [mat, list] of buckets) {
    const g = mergeGeometries(list);
    if (!g) throw new Error('arena-swarga: merge failed for a material bucket');
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = !noShadow.has(mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    root.add(mesh);
  }
  buckets.clear();
  { const g = mergeGeometries(flagGeos); const m = new THREE.Mesh(g, flagMat); m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; root.add(m); }

  // ---------- canopies (wish tree and parijatas): instanced blobs with a painterly vertex gradient ----------
  {
    const ico = new THREE.IcosahedronGeometry(1, 2); ico.deleteAttribute('normal'); ico.deleteAttribute('uv'); const g = mergeVertices(ico), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.82 + vnoise3(x * 2.2, y * 2.2, z * 2.2) * 0.4; p.setXYZ(i, x * k, y * k * 0.8, z * k); }
    g.computeVertexNormals();
    const col = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const v = 0.55 + 0.45 * clamp01((p.getY(i) + 0.8) / 1.6); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const im = new THREE.InstancedMesh(g, foliageMat, canopy.length);
    canopy.forEach(([x, y, z, sx, sy, sz, c], i) => { _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.set(sx, sy, sz); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); im.setColorAt(i, c); });
    im.castShadow = true; im.receiveShadow = true; root.add(im);
  }
  // jewelled fruit: faceted gems that glow softly in their own colour
  {
    const gem = new THREE.OctahedronGeometry(1, 0); gem.scale(0.8, 1.2, 0.8);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.2 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      s.fragmentShader = 'uniform float uTime;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_COLOR
  totalEmissiveRadiance += vColor.rgb * (.55 + .35 * sin(uTime * 2.1 + (vColor.r * 7. + vColor.g * 13. + vColor.b * 5.) * 3.));
#endif
`);
    };
    mat.customProgramCacheKey = () => 'ffs-gem';
    const im = new THREE.InstancedMesh(gem, mat, fruit.length);
    fruit.forEach(([x, y, z, s, c], i) => { _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); im.setColorAt(i, c); });
    im.castShadow = true; root.add(im);
  }

  // ---------- gold lamps (diyas): instanced bowls; their flames are flames.js diyas, one arena.flames entry per 6 m cluster ----------
  {
    const n = diyas.length / 4;
    const bowlGeo = new THREE.LatheGeometry([[0.001, 0], [0.05, 0], [0.078, 0.04], [0.05, 0.03], [0.001, 0.028]].map(([r, h]) => new THREE.Vector2(r, h)), 6);
    const bowls = new THREE.InstancedMesh(bowlGeo, new THREE.MeshStandardMaterial({ map: T.gold.map, metalness: 0.9, roughness: 0.3, emissive: C('#6a3a08'), emissiveIntensity: 0.5 }), n);
    const cl = new Map();
    for (let i = 0; i < n; i++) {
      const x = diyas[i * 4], y = diyas[i * 4 + 1], z = diyas[i * 4 + 2], s = diyas[i * 4 + 3];
      _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); bowls.setMatrixAt(i, _o.matrix);
      const fi = F.add({ x, y: y + 0.03 * s, z, size: s, kind: 'diya' }); if (fi < 0) continue;
      const key = Math.floor(x / 6) + ',' + Math.floor(y / 4) + ',' + Math.floor(z / 6);
      let c = cl.get(key); if (!c) cl.set(key, c = { xs: [], m: [] }); c.xs.push(x, y + 0.03 * s, z); c.m.push(fi);
    }
    for (const { xs, m } of cl.values()) {
      let x = 0, y = 0, z = 0, r = 0.1; const k = m.length;
      for (let j = 0; j < k; j++) { x += xs[j * 3] / k; y += xs[j * 3 + 1] / k; z += xs[j * 3 + 2] / k; }
      for (let j = 0; j < k; j++) r = Math.max(r, Math.hypot(xs[j * 3] - x, xs[j * 3 + 2] - z));
      FL.push({ x, y, z, r, kind: 'diya', k: 1, lx: 0, lz: 0, m, prop: null, _k: 1, _lx: 0, _lz: 0 });
    }
    bowls.receiveShadow = true; bowls.frustumCulled = false;
    root.add(bowls);
  }
  // ---------- garlands: jasmine, marigold, rose, gold bells, pearls ----------
  // (no shadows: beads of 5 cm sit near the size of a shadow texel and made the shadows crawl as the box followed)
  {
    const n = beads.length / 5, im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), n);
    const cols = [C('#fff8ee'), C('#f6a01c'), C('#d8304a'), C('#f2c050'), C('#fffaf4')];
    for (let i = 0; i < n; i++) { _o.position.set(beads[i * 5], beads[i * 5 + 1], beads[i * 5 + 2]); _o.rotation.set(R() * 3, R() * 3, 0); _o.scale.setScalar(beads[i * 5 + 3]); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); im.setColorAt(i, cols[beads[i * 5 + 4]]); }
    im.castShadow = false; im.frustumCulled = false; root.add(im);
  }
  // ---------- urn fires: flames.js braziers (the island altar a little larger) ----------
  for (const [x, y, z, s] of flames) fire(x, y + 0.02 * s, z, 'brazier', 1.55 * s);
  // ---------- parijata blossoms and the wish-trees' jewelled fruit on the destructible trees (hidden once the tree is hurt) ----------
  const treeDeco = [];
  let blossomIM = null, gemIM = null, decoM = null;
  {
    const bl = [], gm = [], bcol = [C('#fffaf4'), C('#fff0f2'), C('#ffd9a0'), C('#ffe6ee')], gcol = [C('#ff2a4a'), C('#2a6cff'), C('#22e07a'), C('#fff4e0'), C('#ffb020'), C('#c040ff')];
    const v = new THREE.Vector3();
    for (const { p, jewels } of trees) {
      const d = { p, b0: bl.length, b1: 0, g0: gm.length, g1: 0, hidden: false };
      for (const t of p.parts) {
        if (t.mat !== 2) continue;      // leaf masses only
        const nb = Math.round(10 + t.sx * 5);
        for (let k = 0; k < nb; k++) {
          const a = R() * TAU, yy = -0.15 + R() * 1.1, c = Math.sqrt(Math.max(0, 1 - Math.min(1, yy) ** 2));
          v.set(Math.cos(a) * c, Math.min(1, yy), Math.sin(a) * c);
          bl.push([t.wx + v.x * t.sx * 0.49, t.wy + v.y * t.sy * 0.49, t.wz + v.z * t.sz * 0.49, 0.055 + R() * 0.035, bcol[Math.floor(R() * 4)]]);
        }
        if (jewels) for (let k = 0; k < 5; k++) {
          const a = R() * TAU, c = 0.75 + R() * 0.2;
          gm.push([t.wx + Math.cos(a) * t.sx * 0.5 * c, t.wy - t.sy * (0.28 + R() * 0.2), t.wz + Math.sin(a) * t.sz * 0.5 * c, 0.1 + R() * 0.06, gcol[Math.floor(R() * 6)]]);
        }
      }
      d.b1 = bl.length; d.g1 = gm.length; treeDeco.push(d);
    }
    const flower = new THREE.IcosahedronGeometry(1, 0); flower.scale(1, 0.55, 1);
    blossomIM = new THREE.InstancedMesh(flower, new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: C('#3a3026'), emissiveIntensity: 0.25 }), Math.max(1, bl.length));
    bl.forEach(([x, y, z, s, c], i) => { _o.position.set(x, y, z); _o.rotation.set(R() * 3, R() * 3, 0); _o.scale.setScalar(s); _o.updateMatrix(); blossomIM.setMatrixAt(i, _o.matrix); blossomIM.setColorAt(i, c); });
    const gem = new THREE.OctahedronGeometry(1, 0); gem.scale(0.8, 1.2, 0.8);
    const gmat = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.2 });
    gmat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance += vColor.rgb * .6;\n#endif\n'); };
    gmat.customProgramCacheKey = () => 'ffs-gem2';
    gemIM = new THREE.InstancedMesh(gem, gmat, Math.max(1, gm.length));
    gm.forEach(([x, y, z, s, c], i) => { _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); gemIM.setMatrixAt(i, _o.matrix); gemIM.setColorAt(i, c); });
    decoM = [blossomIM.instanceMatrix.array.slice(), gemIM.instanceMatrix.array.slice()];
    blossomIM.frustumCulled = gemIM.frustumCulled = false; blossomIM.castShadow = false; gemIM.castShadow = false;
    root.add(blossomIM, gemIM);
  }
  // a tree's blossoms and jewels go when it is cracked open, burning or broken; they come back with it
  function stepTreeDeco() {
    let bd = false, gd = false;
    for (const d of treeDeco) {
      const p = d.p, hide = p.broken || p.stage >= 2 || p.burning > 0 || p.charred || !!p.fall;
      if (hide === d.hidden) continue;
      d.hidden = hide; const A = blossomIM.instanceMatrix.array, G = gemIM.instanceMatrix.array;
      if (hide) { A.fill(0, d.b0 * 16, d.b1 * 16); G.fill(0, d.g0 * 16, d.g1 * 16); } else { A.set(decoM[0].subarray(d.b0 * 16, d.b1 * 16), d.b0 * 16); G.set(decoM[1].subarray(d.g0 * 16, d.g1 * 16), d.g0 * 16); }
      bd = bd || d.b1 > d.b0; gd = gd || d.g1 > d.g0;
    }
    if (bd) blossomIM.instanceMatrix.needsUpdate = true; if (gd) gemIM.instanceMatrix.needsUpdate = true;
  }
  // ---------- incense smoke: soft ribbons that curl up and fade ----------
  {
    const pos = [], uvs = [], base = [], seeds = [], idx = [];
    let v = 0;
    for (const [x, y, z] of incense) for (let k = 0; k < 3; k++) {
      const sd = R() * 10, segs = 10;
      for (let j = 0; j <= segs; j++) for (let s = 0; s < 2; s++) { pos.push(0, 0, 0); uvs.push(s, j / segs); base.push(x, y, z); seeds.push(sd); }
      for (let j = 0; j < segs; j++) { const a = v + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      v += (segs + 1) * 2;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aBase;
attribute float aSeed;
uniform float uTime;
varying vec2 vUv;
varying float vS;
void main(){ vUv = uv; vS = aSeed;
  float h = uv.y * 2.6, t = uTime * .7 + aSeed;
  vec3 c = aBase + vec3(sin(h * 1.6 + t) * .22 * uv.y + sin(t * .3) * .1 * uv.y, h, cos(h * 1.3 + t * 1.1) * .22 * uv.y);
  vec3 toC = normalize(cameraPosition - c); vec3 side = normalize(vec3(toC.z, 0., -toC.x));
  c += side * (uv.x - .5) * (.08 + uv.y * .5);
  gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.); }`,
      fragmentShader: `uniform float uTime;
varying vec2 vUv;
varying float vS;
${NOISE_GLSL}
void main(){ float n = fbm(vec2(vUv.x * 2. + vS, vUv.y * 3. - uTime * .5));
  float edge = smoothstep(0., .4, vUv.x) * smoothstep(1., .6, vUv.x);
  float a = edge * smoothstep(.0, .08, vUv.y) * (1. - vUv.y) * smoothstep(.35, .7, n) * .5;
  gl_FragColor = vec4(vec3(.96, .94, .92), a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }));
    m.frustumCulled = false; m.renderOrder = 3; root.add(m);
  }
  // ---------- the rainbow (Indradhanush) arching over the bridge: light, not a solid ----------
  {
    const g = new THREE.TorusGeometry(5.4, 0.45, 2, 48, PI); g.scale(1, 1, 0.08);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec3 vL;\nvoid main(){ vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float uTime;
varying vec3 vL;
vec3 hue(float h){ return clamp(abs(mod(h * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.); }
void main(){ float r = length(vL.xy), t = clamp((r - 4.95) / .9, 0., 1.);
  float a = smoothstep(0., .15, t) * smoothstep(1., .85, t) * smoothstep(.6, 2.6, vL.y) * (.75 + .25 * sin(uTime * .8 + vL.x * .4));
  gl_FragColor = vec4(hue(t * .8) * a * .55, 1.); }`,
    }));
    m.position.set(-22.9, 0.2, 0); m.rotation.y = PI / 2 * 0 ; m.renderOrder = 4; root.add(m);
  }

  // ---------- sky dome: blue morning sky, the sun, high cirrus, a great faint rainbow opposite the sun ----------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uSunCol: { value: C('#fff6e0') } }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uSunCol;
varying vec3 vDir;
${NOISE_GLSL}${SKY_GLSL}
vec3 hue(float h){ return clamp(abs(mod(h * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.); }
void main(){
  vec3 d = normalize(vDir); vec3 c = skyCol(d);
  float s = dot(d, uSunDir);
  c += uSunCol * smoothstep(.9993, .9997, s) * 8.;
  float e = d.y;
  // wisps of high cirrus streaming with the breeze
  vec2 cp = d.xz / max(e + .25, .05);
  float ci = fbm(cp * vec2(1.2, 3.5) + vec2(uTime * .006, 0.)) * fbm(cp * 4. - vec2(0., uTime * .004));
  c = mix(c, vec3(1., .99, .96) + uGlow * .15 * pow(max(s, 0.), 4.), smoothstep(.16, .36, ci) * smoothstep(.04, .3, e) * .6);
  // the bow: 42 degrees round the point opposite the sun, red outside
  float ang = acos(clamp(dot(d, -uSunDir), -1., 1.)) * 57.2958;
  float bt = (ang - 40.4) / 2.2;
  float bow = smoothstep(0., .2, bt) * smoothstep(1., .8, bt) * smoothstep(-.02, .1, e);
  c += hue((1. - clamp(bt, 0., 1.)) * .78) * bow * .22;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(470, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  root.add(sky);
  // the cloud sea far below: sunlit white tops, blue shadows in the troughs
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uShadow: { value: C('#9fb2d4') }, uLight: { value: C('#fffaf0') } }, fog: false,
    vertexShader: 'varying vec3 vW;\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uShadow, uLight;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec2 p = vW.xz * .016 + vec2(uTime * .007, uTime * .004);
  float n = fbm(p), n2 = fbm(p * 2.7 - vec2(uTime * .005, 0.));
  float dens = n * .62 + n2 * .38;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(normalize(V.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 3.);
  vec3 c = mix(uShadow, uLight, smoothstep(.3, .7, dens));
  c += uGlow * lit * .25 * smoothstep(.35, .8, dens);
  float dist = length(vW.xz - cameraPosition.xz);
  c = mix(c, horizonCol(V), smoothstep(80., 440., dist));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  { const g = new THREE.CircleGeometry(470, 64); g.rotateX(-PI / 2); const m = new THREE.Mesh(g, seaMat); m.position.y = -26; root.add(m); }
  // distant banks of towering cumulus round the horizon (two rings, billowed tops, gold where the sun touches)
  const bankMat = (fade, seed) => new THREE.ShaderMaterial({
    uniforms: { ...SKY, uFade: { value: fade }, uSeed: { value: seed } }, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying vec3 vW;\nvarying float vH;\nvoid main(){ vH = uv.y; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uFade, uSeed;
varying vec3 vW;
varying float vH;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vW - cameraPosition);
  float az = atan(vW.z, vW.x);
  float lit = pow(max(dot(normalize(d.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 2.);
  float puff = fbm(vec2(az * 30. + uSeed, vW.y * .05)), puff2 = vnoise(vec2(az * 120., vW.y * .2 + uSeed));
  vec3 shade = mix(vec3(.66, .73, .86), vec3(1., .99, .96), clamp(vH * 1.1 + (puff - .5) * .9 + puff2 * .15, 0., 1.));
  shade += uGlow * lit * vH * .2;
  vec3 c = mix(shade, horizonCol(d), clamp(uFade + (1. - vH) * .45, 0., 1.));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  [[230, 70, 0.22, 1.3], [360, 110, 0.45, 4.1]].forEach(([rad, hmax, fade, seed]) => {
    const towers = [];      // [centre angle, half width (rad), height]: a great dome with three smaller ones heaped on its flanks
    for (let k = 0; k < 16; k++) { const c = R() * TAU, w = 0.07 + R() * 0.12, ht = Math.min(1.1, w * rad * (0.55 + R() * 0.5) / hmax); /* domes about as tall as they are wide */ towers.push([c, w, ht]); for (let m = 0; m < 3; m++) towers.push([(c + (R() - 0.5) * w * 2.4 + TAU) % TAU, w * (0.5 + R() * 0.4), ht * (0.7 + R() * 0.25)]); }
    const N = 720, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = i / N * TAU, ca = Math.cos(a), sn = Math.sin(a);
      // billowing tops: a low rolling bank with rounded cumulus domes (round tops, never peaks: they read as mountains)
      let h = 0.16 + vnoise3(ca * 3 + seed, sn * 3, seed) * 0.22 + Math.pow(Math.abs(Math.sin(a * 37 + seed)), 0.5) * 0.035 + Math.pow(Math.abs(Math.sin(a * 97 + seed * 2)), 0.5) * 0.02;
      for (const [c, w, ht] of towers) { let da = Math.abs(a - c); da = Math.min(da, TAU - da); if (da < w) h = Math.max(h, h * 0.6 + ht * Math.sqrt(1 - (da / w) ** 2) + Math.pow(Math.abs(Math.sin(a * 140 + c)), 0.5) * 0.03 * ht); }
      const y = -26 + h * hmax, r = rad * (0.95 + vnoise3(ca * 3, sn * 3, seed + 5) * 0.1);
      pos.push(ca * r, -40, sn * r, ca * r, y, sn * r); uv.push(i / N, 0, i / N, 1);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, bankMat(fade, seed)); m.frustumCulled = false; root.add(m);
  });
  // cloud puffs: soft billboards hugging the islands below the edges, and stacked into towers further out
  {
    const P = [];
    for (const [x, y, z, sz] of bridgeClouds) P.push([x, y, z, sz]);
    for (let i = 0; i < 40; i++) { const a = R() * TAU, d = 50 + R() * 40; P.push([Math.cos(a) * d, -12 - R() * 10, Math.sin(a) * d, 14 + R() * 22]); }
    for (let t = 0; t < 9; t++) {
      const a = t / 9 * TAU + R() * 0.5, d = 90 + R() * 80, x = Math.cos(a) * d, z = Math.sin(a) * d, H = 30 + R() * 50;
      // a cumulus tower: puffs heaped up a column whose width holds and then rounds off (stacked shrinking puffs read as a cone)
      for (let k = 0; k < 11; k++) { const f = k / 10, w = 0.5 + 0.5 * Math.sqrt(Math.max(0, 1 - f * f * f)); P.push([x + (R() - 0.5) * 22 * w, -20 + f * H + (R() - 0.5) * 6, z + (R() - 0.5) * 22 * w, 30 * w * (0.75 + R() * 0.5)]); }
    }
    const g = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { ...SKY, uTime: U.uTime }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
void main(){ vUv = uv; vec3 c = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float s = length(instanceMatrix[0].xyz);
  vSeed = fract(c.x * .137 + c.z * .071);
  c.x += sin(uTime * .03 + vSeed * 20.) * 5.; c.z += cos(uTime * .025 + vSeed * 13.) * 3.;
  vW = c; vec4 mv = viewMatrix * vec4(c, 1.); mv.xy += position.xy * vec2(s, s * .62); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){ vec2 p = vUv - .5; float r = length(p * vec2(1., 1.15)) * 2.;
  float n = fbm(vUv * 3. + vSeed * 17.);
  float a = smoothstep(1., .3, r + (n - .5) * .7) * .85;
  if (a < .01) discard;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(normalize(V.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.), 2.);
  vec3 c = mix(vec3(.68, .76, .9), vec3(1., .99, .97), clamp(vUv.y * .85 + n * .3 + lit * .2, 0., 1.)) + uGlow * lit * vUv.y * .2;
  float dist = length(vW.xz - cameraPosition.xz);
  c = mix(c, horizonCol(V), smoothstep(120., 360., dist) * .6);
  gl_FragColor = vec4(c, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }), P.length);
    P.forEach(([x, y, z, s], i) => { _o.position.set(x, y, z); _o.rotation.set(0, 0, 0); _o.scale.setScalar(s); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); });
    im.frustumCulled = false; im.renderOrder = 3; root.add(im);
  }
  // distant floating islands: lawn tops, rose rock tapering below, a little gold-domed temple on each; they bob slowly
  const isl = [];
  let islIM = null, templeIM = null;
  {
    const N = 40, L = 11, pos = [], col = [], idx = [];
    const top = [0.42, 0.62, 0.34], rock = [0.78, 0.6, 0.56];
    for (let j = 0; j <= L; j++) {
      // a ragged rock bottom: wide under the lawn, then pinching in lumps to a dripping point (not a smooth cone)
      const t = j / L, y = j === 0 ? 0 : -0.12 - t * 2.2, k = j === 0 ? 1 : Math.pow(1 - t, 0.6) * (0.97 - 0.12 * Math.sin(t * 9)) * (1 - t * 0.35) + 0.02;
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU, n = vnoise3(Math.cos(a) * 2, j * 0.6, Math.sin(a) * 2), m = vnoise3(Math.cos(a) * 5 + 3, j * 1.3, Math.sin(a) * 5);
        const kk = k * (0.82 + n * 0.3 + (j ? (m - 0.5) * 0.35 : 0));
        pos.push(Math.cos(a) * kk, y + (j ? (n - 0.5) * 0.45 - (j === L ? m * 0.8 : 0) : 0), Math.sin(a) * kk);
        const c = j === 0 ? top : j === 1 ? [0.6, 0.62, 0.42] : rock.map((v) => v * (0.75 + n * 0.35)); col.push(...c);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N; idx.push(a, b, a + N, b, b + N, a + N); }
    const ctr = pos.length / 3; pos.push(0, 0.02, 0); col.push(...top);
    for (let i = 0; i < N; i++) idx.push(ctr, (i + 1) % N, i);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    // the temple: a white drum and a gold dome (vertex coloured)
    const tParts = [];
    const paintG = (geo, c) => { geo.deleteAttribute('uv'); const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo.index ? geo.toNonIndexed() : geo; };
    { const c = new THREE.CylinderGeometry(0.22, 0.24, 0.22, 16); c.translate(0, 0.11, 0); tParts.push(paintG(c, [0.96, 0.94, 0.9])); }
    { const c = new THREE.SphereGeometry(0.2, 16, 8, 0, TAU, 0, PI / 2); c.scale(1, 1.3, 1); c.translate(0, 0.22, 0); tParts.push(paintG(c, [0.95, 0.72, 0.28])); }
    { const c = new THREE.ConeGeometry(0.03, 0.14, 6); c.translate(0, 0.53, 0); tParts.push(paintG(c, [0.95, 0.72, 0.28])); }
    const tg = mergeGeometries(tParts); tg.computeVertexNormals();
    const spots = [[52, -6, -40, 7], [-48, 4, -58, 9], [70, 14, 30, 11], [-62, -10, 38, 8], [24, 22, 90, 14], [-30, 30, -110, 16], [118, 8, -80, 15], [-120, 18, -20, 18], [60, -14, 64, 6], [-14, -16, 62, 6], [150, 34, 60, 20], [-90, 40, 120, 22]];
    for (const [x, y, z, s] of spots) { const f = Math.max(1, 110 / Math.hypot(x, z)); isl.push([x * f, y, z * f, s * 0.6, R() * TAU, R() * TAU, 0.25 + R() * 0.25]); }      // none nearer than 95 m: closer ones loomed over the court
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    islIM = new THREE.InstancedMesh(g, mat, isl.length); templeIM = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3 }), isl.length);
    islIM.frustumCulled = templeIM.frustumCulled = false; root.add(islIM, templeIM);
  }
  // ---------- drifting parijata and lotus petals (all motion in the shader) ----------
  {
    const N = 640, pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * 4), corner = new Float32Array(N * 4 * 2), idx = [];
    for (let i = 0; i < N; i++) {
      const s = [R(), R(), R(), R()];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([cx, cy], k) => { const v = i * 4 + k; corner[v * 2] = cx; corner[v * 2 + 1] = cy; seed.set(s, v * 4); });
      const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uMin: { value: new THREE.Vector3(-48, -3, -46) }, uSize: { value: new THREE.Vector3(96, 16, 94) }, uSun: { value: SUN_DIR } },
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
  vec3 p = aSeed.xyz * uSize + vec3(-t * 1.1 + sin(t * .7 + ph) * 1.4, -t * (.28 + aSeed.w * .22) + sin(t * 1.3 + ph * 2.) * .35, t * 1.4 + cos(t * .5 + ph) * 1.2);
  p = uMin + mod(p, uSize);
  float a = t * (1.2 + aSeed.w * 2.) + ph, b = t * (.9 + aSeed.x) + ph * 1.7;
  vec3 ax = vec3(cos(a), sin(a) * .6, sin(a) * .8), ay = normalize(cross(ax, vec3(sin(b), cos(b), .3)));
  vec3 wpos = p + (ax * aCorner.x * .075 + ay * aCorner.y * .05);
  vC = aCorner; vL = .6 + .4 * abs(dot(normalize(cross(ax, ay)), uSun));
  vCol = aSeed.w < .5 ? vec3(1., .97, .94) : aSeed.w < .78 ? vec3(1., .66, .76) : vec3(1., .74, .25);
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
  // ---------- motes of light rising through the court, thickest round the wish tree ----------
  {
    const N = 700, seed = new Float32Array(N * 4), pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { seed[i * 4] = R(); seed[i * 4 + 1] = R(); seed[i * 4 + 2] = R(); seed[i * 4 + 3] = i < 140 ? R() * 0.5 : 0.5 + R() * 0.5; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uTree: { value: new THREE.Vector3(KX, 1, KZ) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: `attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uTree;
varying float vA;
void main(){
  float t = uTime, ph = aSeed.x * 40.;
  vec3 mn, sz;
  if (aSeed.w < .5) { mn = uTree + vec3(-6., 0., -6.); sz = vec3(12., 10., 12.); } else { mn = vec3(-46., 0., -44.); sz = vec3(92., 12., 90.); }
  vec3 p = aSeed.xyz * sz + vec3(sin(t * .21 + ph) * 1.2, t * (.18 + fract(ph) * .25), cos(t * .17 + ph) * 1.2);
  p = mn + mod(p, sz);
  vA = (.45 + .55 * sin(t * 2.6 + ph * 3.)) * smoothstep(0., 1.5, p.y - mn.y) * smoothstep(0., 2.5, mn.y + sz.y - p.y);
  vec4 mv = viewMatrix * vec4(p, 1.);
  gl_PointSize = clamp((2.2 + fract(ph * 7.) * 2.5) * 60. / -mv.z, 1., 14.);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `varying float vA;
void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d); a *= a;
  gl_FragColor = vec4(vec3(1., .86, .5) * a * vA * 1.3, 1.); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 5; root.add(m);
  }
  // ---------- white birds (hamsa) circling far off ----------
  const birdN = 11;
  const birdMat = new THREE.MeshBasicMaterial({ color: C('#fbf8f4'), side: THREE.DoubleSide, fog: false });
  birdMat.onBeforeCompile = (s) => { s.uniforms.uTime = U.uTime; s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>',
    `#include <begin_vertex>
#ifdef USE_INSTANCING
     float ph = instanceMatrix[3][0] * .37 + instanceMatrix[3][2] * .21;
#else
     float ph = 0.;
#endif
     transformed.y += abs(position.x) * sin(uTime * 4. + ph) * .5;
`); };
  birdMat.customProgramCacheKey = () => 'ffs-bird';
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1.2, 0, -0.1, 0, 0, 0.45, 0, 0, -0.2, 1.2, 0, -0.1, 0, 0, -0.2, 0, 0, 0.45], 3));
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, birdN); birds.frustumCulled = false; root.add(birds);
  const birdData = []; for (let i = 0; i < birdN; i++) birdData.push([45 + R() * 70, 12 + R() * 28, R() * TAU, (0.06 + R() * 0.05) * (R() < 0.3 ? -1 : 1), 1.2 + R() * 0.7, (R() - 0.5) * 50, (R() - 0.5) * 50]);

  // ---------- lights (8 point lights at most: another module adds its own) ----------
  const sun = new THREE.DirectionalLight(C('#fff0d8'), 3.1);
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 170 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.035;
  root.add(sun); root.add(sun.target);
  const hemi = new THREE.HemisphereLight(C('#a6c8ff'), C('#c8a888'), 0.95); root.add(hemi);
  const flick = [];
  const addLight = (x, y, z, col, I, dist, fl = true) => { const l = new THREE.PointLight(C(col), I, dist, 2); l.position.set(x, y, z); root.add(l); if (fl) flick.push([l, I, R() * 10]); else flick.push([l, I, -1]); };
  // (the urn fires have no lights of their own: flames.js publishes them and vfx.js lends them its pooled lights)
  addLight(KX, 6.5, KZ, '#ffd8f0', 16, 13, false);                                                // the jewels' glow under the wish tree
  addLight(0, 4.4, -29.4, '#ffbe6a', 18, 12);                                                     // the hall's lamp-lit door
  for (const [x, y, z] of lamps) addLight(x, y, z, '#ffd090', 8, 8);
  if (renderer && renderer.isWebGLRenderer) {
    const envScene = new THREE.Scene(), envSky = new THREE.Mesh(sky.geometry, skyMat), envSea = new THREE.Mesh(new THREE.CircleGeometry(470, 32).rotateX(-PI / 2), seaMat);
    envSea.position.y = -26; envScene.add(envSky, envSea);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, 0.04, 1, 1000).texture; pm.dispose();
    scene.environmentIntensity = 0.5;
  }

  // ---------- API ----------
  const bannerSpots = [
    { x: -9.8, y: 1.35, z: -20.9, yaw: 0, w: 1.6, h: 2.6 }, { x: -6.0, y: 1.35, z: -20.9, yaw: 0, w: 1.6, h: 2.6 },
    { x: 6.0, y: 1.35, z: -20.9, yaw: 0, w: 1.6, h: 2.6 }, { x: 9.8, y: 1.35, z: -20.9, yaw: 0, w: 1.6, h: 2.6 },
    { x: -8.5, y: 5.0, z: -30.4, yaw: 0, w: 1.6, h: 2.6 }, { x: -4.45, y: 5.0, z: -30.4, yaw: 0, w: 1.6, h: 2.6 },
    { x: 4.45, y: 5.0, z: -30.4, yaw: 0, w: 1.6, h: 2.6 }, { x: 8.5, y: 5.0, z: -30.4, yaw: 0, w: 1.6, h: 2.6 },
  ];
  // twelve spawns round the ring (index order goes round it; even ones first, so six fighters start 60 degrees apart),
  // one or two in every district, each facing the centre with clear floor round it and 9 m or more from the next
  // [x, y, z, yaw?]: yaw defaults to facing the centre; 1, 2, 4, 10, 11 are nudged or turned off a wall (tools/spawn-check.mjs)
  const spawnXYZ = [[0, 2.5, -25], [11.1, 2.5, -27.6, -0.38], [24, 2.5, -32, -0.56], [31, 0, -10], [32.1, 0, 5.4, -1.74], [28, 0, 20],
    [10, 1.5, 31], [-10, 1.5, 31], [-32, 2.5, 18], [-41, 1.5, 0], [-24, 2.5, -32, 0.56], [-11.1, 2.5, -27.6, 0.38]];
  const spawns = spawnXYZ.map(([x, y, z, yaw]) => ({ x, y, z, yaw: yaw ?? Math.atan2(-x, -z) }));
  const IBOB = new THREE.Matrix4();
  root.add(D.group, ...F.meshes);      // both managers live under the arena's group (created on the scene for its userData)
  let lastCam = null;
  sky.onBeforeRender = (r, s, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); if (!r.getRenderTarget()) lastCam = cam; };
  const breakables = D.list;

  const a = {
    id: 'swarga', group: root, colliders, spawns,
    bounds: { x0: -46, x1: 46, z0: -46, z1: 46 },
    killY: -12,
    water: pools.map(([x0, x1, z0, z1]) => ({ x0, x1, z0, z1, y: -0.05 })),
    lava: [], ice: [],
    braziers, breakables, bannerSpots, sun, hemi, lastFollow: [0, 0],
    destruct: D, flames: FL, now: null,
    mirror: { meshes: [poolMesh], y: -0.05, box: new THREE.Box3(new THREE.Vector3(-15, -0.1, -10), new THREE.Vector3(42, 0, 16)), uniforms: [poolMat.uniforms] },
    onBreak: null,
    groundAt: groundTop,
    inWater(x, z, y) { if (y > 0.4) return false; for (const w of a.water) if (x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1) return true; return false; },
    resetBreakables() { D.reset(); },
    follow(x, z) {
      a.lastFollow[0] = x; a.lastFollow[1] = z;
      // whole texels of the box and map the sun has now (quality.js sizes both per tier)
      const cam = sun.shadow.camera, t = (cam.right - cam.left) / sun.shadow.mapSize.x, u0 = x * LX.x + z * LX.z, v0 = x * LY.x + z * LY.z;
      const du = Math.round(u0 / t) * t - u0, dv = Math.round(v0 / t) * t - v0;
      const sx = x + LX.x * du + LY.x * dv, sy = LY.y * dv, sz = z + LX.z * du + LY.z * dv;
      sun.target.position.set(sx, sy, sz); sun.position.set(sx + SUN_DIR.x * 100, sy + SUN_DIR.y * 100, sz + SUN_DIR.z * 100);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    },
    update(dt, time, fighters) {
      U.uTime.value = time;
      // the few lamp lights breathe slowly (a fast flicker on big lights read as the whole court fluctuating)
      for (let i = 0; i < flick.length; i++) {
        const q = flick[i], t = time + q[2];
        q[0].intensity = q[2] < 0 ? q[1] * (0.9 + 0.1 * Math.sin(time * 1.7)) : q[1] * (0.92 + 0.05 * Math.sin(t * 2.3) + 0.03 * Math.sin(t * 3.7 + 1.3));
      }
      M.ember.emissiveIntensity = 2.4 * (0.92 + 0.05 * Math.sin(time * 2.1) + 0.03 * Math.sin(time * 3.3));
      // every fire draws the strength (and lean) the game gives its record; a lamp stand's flame goes out with it
      for (let i = 0; i < FL.length; i++) {
        const r = FL[i], p = r.prop, k = p && (p.broken || p.stage >= 2 || p.fall) ? 0 : Number.isFinite(r.k) ? r.k : 1, lx = +r.lx || 0, lz = +r.lz || 0;
        if (k === r._k && lx === r._lx && lz === r._lz) continue;
        r._k = k; r._lx = lx; r._lz = lz; for (let j = 0; j < r.m.length; j++) F.set(r.m[j], k, lx, lz);
      }
      D.update(dt, time, fighters);
      F.update(dt, time, lastCam);
      stepTreeDeco();
      for (let i = 0; i < isl.length; i++) {
        const d = isl[i];
        _o.position.set(d[0], d[1] + Math.sin(time * d[6] + d[4]) * d[3] * 0.08, d[2]); _o.rotation.set(0, d[5] + time * 0.004, 0); _o.scale.setScalar(d[3]); _o.updateMatrix();
        islIM.setMatrixAt(i, _o.matrix); IBOB.copy(_o.matrix); templeIM.setMatrixAt(i, IBOB);
      }
      islIM.instanceMatrix.needsUpdate = true; templeIM.instanceMatrix.needsUpdate = true;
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
