// FOURFOLD — Kshira Sagara, the shore of the ocean of milk, at night under a huge moon.
// Same contract as arena.js (docs/CONTRACT.md "arena.js", docs/ROUND3.md section 4); helpers are copied, not imported.
// Layout (north = -z, east = +x, the sea lies south and east): a stepped shore temple on a terrace (y 2.5) to the
// north with a great vimana, two small ones, a pillared porch and two lamp towers; a paved forecourt (y 0) with the
// shrine of Adishesha in its middle and two fire bowls; wide tidal flats (sand, y 0) to the south that the tide
// covers and uncovers, with beached boats, a giant conch, standing scallop shells, coral and two rock tide pools;
// a long stone jetty running out south to a lighthouse lamp tower. Round 4 (docs/ROUND4.md sections 1, 6, 7) widened
// the realm to about 2.3 times its floor with districts round that heart: west, a fishing quarter on the beach (huts,
// boats drawn up, net racks, a drying deck, a fire pit) under a rock shelf that climbs to the terrace; south-west, tide
// flats that the sea uncovers at low tide as a second way round to the jetty (they close when the sea rises over them);
// east, across a channel of milk, a second shore temple on its own terrace (twin vimanas, a colonnade, nandis) over a
// coral shelf. Pillars, palms, lamps, boats, nets, nandis, coral, urns and chests are destructible (destruct.js); every
// fire is drawn by flames.js. Far to the south-east Mount Mandara stands in the sea, wrapped by the serpent Vasuki.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createDestruct } from './destruct.js';
import { createFlames } from './flames.js';

const PI = Math.PI, TAU = PI * 2;
const MOON_DIR = new THREE.Vector3(0.22, 0.46, 0.86).normalize();        // the light: a high-ish moon over the sea (south)
const MOON_DISC = new THREE.Vector3(0.3, 0.27, 0.92).normalize();        // where the sky draws it: lower, over the water
const SHADOW_HALF = 25, SHADOW_MAP = 2048;
const LX = new THREE.Vector3(0, 1, 0).cross(MOON_DIR).normalize(), LY = MOON_DIR.clone().cross(LX);
const SLAB = -8, SEA_Y = -1.6, TIDE_T = 96, KILL_Y = -6;                  // mean deep-water surface; one tide every 96 s
const POOLS = [[-21, -16.5, 4.5, 9], [16, 20, 13, 16.5]];                 // rock tide pools [x0, x1, z0, z1], bed -0.35
// the 12 spawns [x, y, z] on a ring about (0, RING_Z): even indices first, so six fighters start 60 degrees apart
const RING_Z = -2;
// [x, y, z, yaw?]: yaw defaults to facing the ring centre; 0, 3, 4, 11 were nudged or turned off a rock (tools/spawn-check.mjs)
const SPAWNS = [[-6.4, 2.5, -24.3, 0.02], [-16, 2.5, -18.5], [-22.2, 0, -8], [-23.5, 0, 3, 1.78], [-16.7, 0, 14.7, 2.36], [-5.3, 0, 17.8],
  [6.1, 0, 16.8], [21.2, 0, 17.8], [21.7, 0, 5.5], [22, 0, -7.9], [16, 2.5, -18.5], [6.4, 2.5, -24.3, -0.02]];     // radius about 23, nudged onto clear floor
const BAR_Y = -1.15;                                                      // the tide flats' sand, south-west: dry at low sea, awash at high
// the deep sea rises and falls 0.9 m with the same tide (in phase with tideLevel): it uncovers the tide flats and covers them
export const seaLevel = (t) => SEA_Y + 0.9 * Math.sin(t * TAU / TIDE_T);
// the tide flats close (their floor goes) once the sea stands 0.25 m over their sand; open again when it falls back
export const barOpen = (t) => seaLevel(t) < BAR_Y + 0.25;

// ---------- small deterministic helpers (from arena.js) ----------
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
// The sand of the flats: low bars and ripples, higher by the court and lower by the sea, dipping into the two tide
// pools. The flats water shader repeats this formula (SAND_GLSL) so the tide line and its foam land on the real sand.
const sm = (a, b, v) => sstep(a, b, v);
export function sandH(x, z) {
  let h = 0.06 * (1 - sm(0, 5, z)) - 0.08 * sm(8, 19, z)
    + 0.075 * Math.sin(0.31 * x + 1.2 * Math.sin(0.13 * z + 0.5)) * Math.sin(0.27 * z + 0.6 * Math.sin(0.09 * x))
    + 0.012 * Math.sin(2.3 * x + 1.1 * z + 1.7 * Math.sin(0.4 * z));
  for (const [x0, x1, z0, z1] of POOLS) {
    const d = Math.max(x0 - x, x - x1, z0 - z, z - z1);         // < 0 inside the pool
    h = h + (-0.4 - h) * sm(0.35, -0.1, d);
  }
  return h;
}
// the tide: -0.2 (every bar dry) .. +0.14 (ankle-deep over the whole flats) on a 96 s cycle, rising at time 0
export const tideLevel = (t) => -0.03 + 0.17 * Math.sin(t * TAU / TIDE_T);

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
const mixc = (c, k, t) => { c[0] = c[0] * (1 - t) + k[0] * t; c[1] = c[1] * (1 - t) + k[1] * t; c[2] = c[2] * (1 - t) + k[2] * t; };

function makeTextures(aniso) {
  const R = rng(1508);
  const T = {};
  // weathered granite ashlar, 3 m per repeat: grey with pink feldspar and black mica specks, salt bloom low down,
  // dark sea-algae stains, lichen in the joints
  {
    const W = 512, lay = stoneLayout(R, W, W, 85, 85, 120, 250), n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 32, 3), sp = makeFbm(R, 128, 1);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d0] = lay(x, y), big = n1(u, v), fine = n2(u, v), s = sp(u, v), d = d0 - (fine - 0.5) * 4;
      const tone = 0.84 + idTone(id) * 0.24, pink = idTone(id, 4);
      let r = (150 + pink * 22) * tone + (big - 0.5) * 44, g = (146 + pink * 4) * tone + (big - 0.5) * 40, b = (144 - pink * 6) * tone + (big - 0.5) * 36;
      if (s > 0.72) { r += 30; g += 18; b += 14; } else if (s < 0.22) { r *= 0.6; g *= 0.6; b *= 0.62; }      // feldspar / mica
      const salt = sstep(0.55, 0.95, v) * sstep(0.45, 0.7, big) * 0.35, algae = sstep(0.62, 0.8, big) * 0.3;
      r = r * (1 - algae) + 52 * algae + salt * 70; g = g * (1 - algae) + 64 * algae + salt * 72; b = b * (1 - algae) + 58 * algae + salt * 74;
      const e = sstep(1.5, 8, d);
      let h = 60 + 160 * e + (fine - 0.5) * 70;
      if (d < 2.4) { r = 58; g = 60; b = 62; h = 20; if (big > 0.55) { r = 70; g = 84; b = 62; } }
      o[0] = r * (0.84 + 0.16 * e); o[1] = g * (0.84 + 0.16 * e); o[2] = b * (0.84 + 0.16 * e); o[3] = h; o[4] = 0.82 + (fine - 0.5) * 0.25;
    }, aniso);
    T.granite = { map, bump, rough };
  }
  // court paving: big worn granite flags, 4 m per repeat, sand drifted into the joints
  {
    const W = 1024, lay = stoneLayout(R, W, W, 140, 260, 170, 360), n1 = makeFbm(R, 6, 5), n2 = makeFbm(R, 24, 3), n3 = makeFbm(R, 10, 4);
    const [map, bump, rough] = paint(W, W, (u, v, o, x, y) => {
      const [id, d0] = lay(x, y), big = n1(u, v), fine = n2(u, v), m = n3(u, v), d = d0 - (big - 0.5) * 8 - (fine - 0.5) * 3;
      const tone = 0.82 + idTone(id) * 0.24, warm = idTone(id, 2);
      let r = (146 + warm * 18) * tone, g = (142 + warm * 8) * tone, b = (140 - warm * 4) * tone;
      const stain = (big - 0.5) * 40 + (fine - 0.5) * 24; r += stain; g += stain; b += stain * 0.95;
      const edge = sstep(1.5, 10, d);
      r *= 0.8 + 0.2 * edge; g *= 0.8 + 0.2 * edge; b *= 0.8 + 0.2 * edge;
      let h = 70 + 150 * edge + (fine - 0.5) * 50, ro = 0.88 + (fine - 0.5) * 0.16;
      if (d < 3) { const sand = sstep(0.35, 0.6, m); r = 70 + 120 * sand; g = 66 + 106 * sand; b = 62 + 84 * sand; h = 24; ro = 1; }
      else if (d < 12 && m > 0.58) { const t = sstep(0.58, 0.72, m) * (1 - d / 12); mixc(o, [0, 0, 0], 0); r = r * (1 - t) + 196 * t; g = g * (1 - t) + 178 * t; b = b * (1 - t) + 146 * t; }
      o[0] = r; o[1] = g; o[2] = b; o[3] = h; o[4] = Math.min(1, Math.max(0.4, ro));
    }, aniso);
    T.flags = { map, bump, rough };
  }
  // carved granite frieze (2 m per repeat): bead row, lotus petals, lattice, pilasters with niches, rosettes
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
      else if (y < 110) {
        const lv = (110 - y) / 80, lx = ((x % 48) + 0.5) / 48 * 2 - 1, w = petalW(lv), q = Math.abs(lx) / Math.max(w, 1e-3);
        if (q < 1) { h = q > 0.84 ? 70 : 130 + 110 * (1 - q * q); if (Math.abs(lx) < 0.05 && lv > 0.15) h -= 45; }
        else { h = 25; dark = 0.35; }
      } else if (y < 190) {
        const cx = (x % 34) / 34 - 0.5, cy = ((y - 122) % 34) / 34 - 0.5, m = Math.abs(cx) + Math.abs(cy);
        h = m < 0.34 ? 210 - m * 260 : m < 0.41 ? 40 : 105; if (m >= 0.34 && m < 0.41) dark = 0.3;
      } else if (y < 420) {
        const nx = (x % 256) - 127.5, ny = y - 270;
        const inN = Math.abs(nx) < 34 && y > 236 && y < 400 && (y > 270 || nx * nx + ny * ny < 34 * 34);
        const fr = Math.abs(nx) < 46 && y > 224 && y < 410 && (y > 270 || nx * nx + ny * ny < 46 * 46);
        const pil = Math.abs(((x + 128) % 256) - 127.5) < 14;
        if (inN) { h = 20; dark = 0.5; } else if (fr || pil) h = 205;
        else { const d = Math.min((x + 64) % 128, 128 - (x + 64) % 128, Math.abs(y - 305)); h = d < 2.5 ? 30 : 125 + (fine - 0.5) * 60; if (d < 2.5) dark = 0.35; }
      } else {
        const dx = (x % 64) - 31.5, dy = y - 468, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), rr = 27 * (0.62 + 0.38 * Math.abs(Math.cos(4 * a)));
        h = r < 7 ? 235 : r < rr ? 140 + 80 * (1 - r / rr) : r < rr + 2.5 ? 40 : 75; if (r >= rr) dark = 0.2;
      }
      h += (fine - 0.5) * 30;
      const tone = 0.9 + (big - 0.5) * 0.35, sh = 0.62 + 0.38 * Math.min(1, h / 230);
      const c = [162 * tone * sh, 158 * tone * sh, 156 * tone * sh];
      if (dark) { c[0] *= 1 - dark; c[1] *= 1 - dark; c[2] *= 1 - dark * 0.9; }
      if (h < 60 && big > 0.55) mixc(c, [62, 80, 66], sstep(0.55, 0.75, big) * 0.6);         // sea moss in the recesses
      if (h > 180 && big < 0.4) mixc(c, [206, 208, 204], 0.25);                              // salt on the proud edges
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = Math.max(0, Math.min(255, h)); o[4] = 0.8 + (1 - Math.min(1, h / 255)) * 0.15;
    }, aniso);
    T.carve = { map, bump, rough };
  }
  // shore sand, 3 m per repeat: wave ripples, shell grit, dark mineral streaks
  {
    const W = 512, n1 = makeFbm(R, 4, 5), n2 = makeFbm(R, 64, 2), n3 = makeFbm(R, 8, 3);
    const [map, bump, rough] = paint(W, W, (u, v, o) => {
      const k = n1(u, v), g = n2(u, v), w = n3(u, v);
      const rip = Math.sin((v * 14 + u * 3 + k * 2.4) * TAU) * 0.5 + 0.5;
      let r = 196 + (k - 0.5) * 40, gg = 182 + (k - 0.5) * 36, b = 158 + (k - 0.5) * 30;
      r -= rip * 16; gg -= rip * 15; b -= rip * 12;
      if (g > 0.78) { r = 238; gg = 230; b = 216; }                       // shell grit
      else if (g < 0.2) { r *= 0.72; gg *= 0.72; b *= 0.74; }
      if (Math.abs(w - 0.5) < 0.03) { r *= 0.82; gg *= 0.82; b *= 0.85; }
      o[0] = r; o[1] = gg; o[2] = b; o[3] = 80 + rip * 110 + (g - 0.5) * 60; o[4] = 0.94;
    }, aniso);
    T.sand = { map, bump, rough };
  }
  // dark sea rock (8 m per repeat): basalt strata, barnacle crust and weed low down
  {
    const W = 512, n1 = makeFbm(R, 4, 6), n2 = makeFbm(R, 8, 4), n3 = makeFbm(R, 64, 2);
    const [map, bump] = paint(W, W, (u, v, o) => {
      const s = n1(u, v * 3 % 1), c = n2(u * 2 % 1, v), b = n3(u, v), strata = Math.sin((v * 18 + s * 6) * PI) * 0.5 + 0.5;
      const t = s * 0.6 + strata * 0.25 + c * 0.15;
      o[0] = 62 + t * 82; o[1] = 64 + t * 80; o[2] = 72 + t * 80;
      if (b > 0.72) { o[0] = 186; o[1] = 182; o[2] = 170; }                                     // barnacles
      if (c > 0.66) { const m = sstep(0.66, 0.8, c); o[0] = o[0] * (1 - m) + 50 * m; o[1] = o[1] * (1 - m) + 74 * m; o[2] = o[2] * (1 - m) + 58 * m; }
      if (Math.abs(n2(u, v) - 0.5) < 0.012) { o[0] *= 0.5; o[1] *= 0.5; o[2] *= 0.5; }
      o[3] = 40 + t * 180 + (b > 0.72 ? 50 : 0);
    }, aniso, 2);
    T.rock = { map, bump };
  }
  // boat planks: weathered teak, a painted band of indigo and red along the gunwale (v runs up the hull)
  {
    const n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(256, 256, (u, v, o) => {
      const plank = Math.floor(v * 8), pv = (v * 8) % 1, g = n2(u * 4 % 1, v), t = 0.72 + idTone(plank) * 0.25 + (g - 0.5) * 0.3;
      let c = [120 * t, 86 * t, 60 * t], h = 150 + (g - 0.5) * 70;
      if (v > 0.8) c = v > 0.9 ? [168 * t, 44 * t, 36 * t] : [44 * t, 62 * t, 128 * t];
      if (n1(u, v) > 0.66) mixc(c, [150, 140, 126], 0.45);                                      // paint worn off to grey wood
      if (pv < 0.06) { c[0] *= 0.45; c[1] *= 0.45; c[2] *= 0.45; h = 30; }
      o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = h;
    }, aniso, 2);
    T.wood = { map, bump };
  }
  // huts and decks: plain sun-greyed planks, no paint (0.5 m a plank, 2 m a repeat)
  {
    const n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const plank = Math.floor(v * 4), pv = (v * 4) % 1, g = n2(u * 4 % 1, v), t = 0.7 + idTone(plank, 3) * 0.28 + (g - 0.5) * 0.35;
      o[0] = 132 * t; o[1] = 112 * t; o[2] = 90 * t; o[3] = 150 + (g - 0.5) * 70;
      if (pv < 0.07) { o[0] *= 0.4; o[1] *= 0.4; o[2] *= 0.4; o[3] = 30; }
    }, aniso, 2);
    T.plank = { map, bump };
  }
  // polished brass with tarnish
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o) => { const k = n1(u, v), w = sstep(0.6, 0.78, k); o[0] = 228 - w * 92; o[1] = 176 - w * 84; o[2] = 82 - w * 34; o[4] = 0.28 + w * 0.45; }, aniso);
    T.gold = { map, rough };
  }
  // coral: pale peach and rose with pitted polyps
  {
    const n1 = makeFbm(R, 8, 3), n2 = makeFbm(R, 64, 1);
    const [map, bump] = paint(128, 128, (u, v, o) => { const k = n1(u, v), p = n2(u, v); o[0] = 236 - k * 30; o[1] = 168 - k * 50; o[2] = 150 - k * 40; if (p > 0.6) { o[0] *= 0.82; o[1] *= 0.78; o[2] *= 0.8; } o[3] = p > 0.6 ? 40 : 200; }, aniso, 2);
    T.coral = { map, bump };
  }
  // shell: cream with growth bands and a pink-gold nacre blush (u around, v along)
  {
    const n1 = makeFbm(R, 8, 3);
    const [map, , rough] = paint(256, 128, (u, v, o) => {
      const k = n1(u, v), band = Math.sin(v * 60 + k * 4) * 0.5 + 0.5;
      o[0] = 236 - band * 26; o[1] = 222 - band * 34; o[2] = 200 - band * 40;
      if (k > 0.6) { o[0] = o[0] * 0.8 + 250 * 0.2; o[1] = o[1] * 0.8 + 190 * 0.2; o[2] = o[2] * 0.8 + 180 * 0.2; }
      o[4] = 0.35 + band * 0.25;
    }, aniso);
    T.shell = { map, rough };
  }
  // terracotta pots with a cream band of dots (from arena.js)
  {
    const n1 = makeFbm(R, 8, 4);
    const [map, , rough] = paint(128, 128, (u, v, o, x, y) => {
      const k = n1(u, v), band = v > 0.18 && v < 0.42;
      if (band) { const dot = ((x % 16) - 7.5) ** 2 + ((y % 16) - 7.5) ** 2 < 10; o[0] = dot ? 40 : 220 + (k - 0.5) * 30; o[1] = dot ? 60 : 192 + (k - 0.5) * 30; o[2] = dot ? 120 : 146 + (k - 0.5) * 20; o[4] = 0.75; }
      else { o[0] = 178 + (k - 0.5) * 60; o[1] = 88 + (k - 0.5) * 40; o[2] = 54 + (k - 0.5) * 30; o[4] = 0.85; }
    }, aniso);
    T.clay = { map, rough };
  }
  // fishermen's chests: planks with brass straps
  {
    const n1 = makeFbm(R, 4, 4), n2 = makeFbm(R, 16, 3);
    const [map, bump] = paint(128, 128, (u, v, o) => {
      const plank = Math.floor(v * 4), pv = (v * 4) % 1, g = n2(u * 4 % 1, v), t = 0.75 + idTone(plank) * 0.3 + (g - 0.5) * 0.3;
      let r = 120 * t, gg = 92 * t, b = 66 * t, h = 150 + (g - 0.5) * 60;
      if (pv < 0.05 || pv > 0.95) { r *= 0.45; gg *= 0.45; b *= 0.45; h = 30; }
      if (u < 0.09 || u > 0.91) { const k = n1(u, v); r = 176 + k * 40; gg = 128 + k * 30; b = 56; h = 210; }
      o[0] = r; o[1] = gg; o[2] = b; o[3] = h;
    }, aniso, 2);
    T.crate = { map, bump };
  }
  // flag cloth: 5 designs across u (saffron, white with a blue edge, indigo, marigold, white with a saffron edge)
  {
    const n1 = makeFbm(R, 8, 3);
    const [map] = paint(256, 64, (u, v, o) => {
      const i = Math.min(4, Math.floor(u * 5)), lu = (u * 5) % 1, k = 0.86 + n1(u, v) * 0.28;
      let c = [[240, 122, 28], [236, 232, 220], [52, 70, 150], [244, 182, 42], [240, 228, 206]][i];
      if (i === 1 && (lu < 0.14 || lu > 0.86)) c = [60, 92, 176];
      if (i === 4 && (lu < 0.16 || lu > 0.84)) c = [236, 118, 30];
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
    }, aniso, 1);
    T.cloth = { map };
  }
  // palm frond: a feather of leaflets on a transparent ground (u across, v along the rib)
  {
    const [map] = paint(128, 256, (u, v, o) => {
      const x = (u - 0.5) * 2, w = Math.sin(v * PI) * 0.95 * (1 - v * 0.3), lf = Math.abs(((v * 34 + Math.abs(x) * 3) % 1) - 0.5);
      const on = Math.abs(x) < 0.05 || (Math.abs(x) < w && lf < 0.32);
      if (!on) { o[5] = 0; o[0] = 40; o[1] = 60; o[2] = 40; return; }
      const k = 0.75 + 0.25 * (1 - Math.abs(x));
      o[0] = 52 * k; o[1] = 86 * k; o[2] = 50 * k;
    }, aniso, 1);
    T.frond = { map };
  }
  // fishing net: knotted cord on a transparent ground, 8 meshes per tile (a solid sheet read as a dark wall)
  {
    const [map] = paint(64, 64, (u, v, o) => {
      const a = Math.abs(((u + v) * 4) % 1 - 0.5), b = Math.abs(((u - v + 1) * 4) % 1 - 0.5);
      if (Math.min(a, b) > 0.1) { o[5] = 0; o[0] = 120; o[1] = 100; o[2] = 76; return; }
      o[0] = 168; o[1] = 146; o[2] = 112;
    }, aniso, 1);
    T.net = { map };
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
// night sky: deep indigo zenith, a paler band toward the moon, the moon itself drawn by the sky shader only
const SKY_GLSL = `
uniform vec3 uSunDir, uZen, uMid, uHorA, uHorB, uGlow;
vec3 horizonCol(vec3 d){ vec2 h = normalize(d.xz + vec2(1e-5)); float az = dot(h, normalize(uSunDir.xz)) * .5 + .5; return mix(uHorA, uHorB, az * az); }
vec3 skyCol(vec3 d){
  vec3 hor = horizonCol(d); float e = d.y;
  vec3 c = mix(hor, uMid, smoothstep(0.02, 0.4, e));
  c = mix(c, uZen, smoothstep(0.35, 0.95, e));
  c = mix(c, hor * 0.85, smoothstep(0.0, -0.3, e));
  float s = max(dot(d, uSunDir), 0.);
  return c + uGlow * (pow(s, 6.) * 0.22 + pow(s, 60.) * 0.45);
}
`;
const SAND_GLSL = `
uniform vec4 uPools[2];
float sandH(vec2 p){
  float x = p.x, z = p.y;
  float h = .06 * (1. - smoothstep(0., 5., z)) - .08 * smoothstep(8., 19., z)
    + .075 * sin(.31 * x + 1.2 * sin(.13 * z + .5)) * sin(.27 * z + .6 * sin(.09 * x))
    + .012 * sin(2.3 * x + 1.1 * z + 1.7 * sin(.4 * z));
  for (int i = 0; i < 2; i++) { vec4 q = uPools[i]; float d = max(max(q.x - x, x - q.y), max(q.z - z, z - q.w)); h = mix(h, -.4, smoothstep(.35, -.1, d)); }
  return h;
}
`;
const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n';

export function createArena(scene, renderer) {
  const R = rng(20261114);
  const U = { uTime: { value: 0 }, uLevel: { value: tideLevel(0) } };
  const root = new THREE.Group(); root.name = 'arena'; scene.add(root);
  const aniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const T = makeTextures(aniso);
  const colliders = [];

  // ---------- palette and the sky uniforms ----------
  const C = (hex) => new THREE.Color(hex);
  const SKY = {
    uSunDir: { value: MOON_DISC.clone() }, uZen: { value: C('#040918') }, uMid: { value: C('#0c1a3e') },
    uHorA: { value: C('#16204a') }, uHorB: { value: C('#3e5288') }, uGlow: { value: C('#9fb6e8') },
  };
  const FOG_COLOR = C('#18234c');
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0034);
  scene.background = FOG_COLOR.clone();

  // ---------- materials ----------
  const std = (o, m) => { const mat = new THREE.MeshStandardMaterial(o); mat.userData.m = m; return mat; };
  const M = {
    granite: std({ map: T.granite.map, bumpMap: T.granite.bump, bumpScale: 2.5, roughnessMap: T.granite.rough }, 3),
    dark: std({ map: T.granite.map, bumpMap: T.granite.bump, bumpScale: 2.5, roughnessMap: T.granite.rough, color: C('#8a8c94') }, 3),
    pale: std({ map: T.granite.map, bumpMap: T.granite.bump, bumpScale: 1.5, roughnessMap: T.granite.rough, color: C('#e8e6e2') }, 2),
    carve: std({ map: T.carve.map, bumpMap: T.carve.bump, bumpScale: 3.2, roughnessMap: T.carve.rough }, 2),
    floor: std({ map: T.flags.map, bumpMap: T.flags.bump, bumpScale: 2.2, roughnessMap: T.flags.rough }, 4),
    rock: std({ map: T.rock.map, bumpMap: T.rock.bump, bumpScale: 3, roughness: 0.92 }, 8),
    wood: std({ map: T.wood.map, bumpMap: T.wood.bump, bumpScale: 1.2, roughness: 0.85 }, 1),
    plank: std({ map: T.plank.map, bumpMap: T.plank.bump, bumpScale: 1.2, roughness: 0.9 }, 2),
    gold: std({ map: T.gold.map, roughnessMap: T.gold.rough, metalness: 0.9, emissive: C('#3a2408'), emissiveIntensity: 0.4 }, 1),
    coral: std({ map: T.coral.map, bumpMap: T.coral.bump, bumpScale: 2, roughness: 0.9 }, 0.6),
    shell: std({ map: T.shell.map, roughnessMap: T.shell.rough, emissive: C('#2a2630'), emissiveIntensity: 0.5 }, 1),
    shadow: std({ color: C('#10121c'), roughness: 1 }, 1),
    lip: std({ map: T.shell.map, color: C('#ffd2c4'), roughness: 0.3, emissive: C('#2a1418'), emissiveIntensity: 0.5 }, 1),
    ember: std({ color: C('#3a1408'), emissive: C('#ff5a14'), emissiveIntensity: 2.2, roughness: 1 }, 1),
    rope: std({ color: C('#a89070'), roughness: 1 }, 0.5),
    sail: std({ color: C('#d8ccb4'), roughness: 0.95, side: THREE.DoubleSide }, 1),
    net: std({ map: T.net.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 }, 0.6),
  };
  const noShadow = new Set([M.ember]);
  const lipMat = M.lip;
  const flagMat = new THREE.MeshStandardMaterial({ map: T.cloth.map, side: THREE.DoubleSide, roughness: 0.9 });
  const frondMat = new THREE.MeshStandardMaterial({ map: T.frond.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  function sway(mat, kind) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      const head = kind === 'cloth' ? 'attribute float aSway;\nattribute float aPhase;\nuniform float uTime;\n' : 'uniform float uTime;\n';
      const body = kind === 'cloth'
        ? `float ph = aPhase + uTime * 2.4;
           transformed.x += aSway * (sin(ph + transformed.y * 1.7) * 0.14 + 0.05);
           transformed.z += aSway * (sin(ph * 1.31 + transformed.x * 0.9) * 0.2 - 0.06);
           transformed.y += aSway * sin(ph * 0.83) * 0.05;`
        : `
#ifdef USE_INSTANCING
           vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
#else
           vec2 ip = vec2(0.);
#endif
           float k = max(position.y - 0.5, 0.) * 0.06;
           transformed.x += sin(uTime * 1.1 + ip.x * 0.31 + ip.y * 0.17) * k;
           transformed.z += (cos(uTime * 0.9 + ip.y * 0.29) * 0.6 - 0.4) * k;`;
      s.vertexShader = head + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + body + '\n');
    };
    mat.customProgramCacheKey = () => 'ffs-' + kind;
  }
  sway(flagMat, 'cloth'); sway(frondMat, 'frond');

  // ---------- geometry buckets (merged by material) ----------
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
  let capture = null;       // while a destructible prop is being built its geometry goes here, not into the static merge
  function add(mat, g, projUV = true) {
    g = clean(g);
    if (projUV) worldUV(g, 1 / (mat.userData.m || 1));
    const bk = capture || buckets;
    let b = bk.get(mat); if (!b) bk.set(mat, b = []); b.push(g);
    return g;
  }
  // build a prop with the usual helpers: its own meshes (one per material) and the collider boxes it made, for D.add
  // ('custom'). A hidden first child carries the colour its fracture pieces take (destruct.js reads the first colour).
  const propRoot = new THREE.Group(); propRoot.name = 'props'; root.add(propRoot);
  function propMesh(hex, fn) {
    const prev = capture, c0 = colliders.length; capture = new Map(); fn();
    const g = new THREE.Group(), tint = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: hex, visible: false }));
    g.add(tint);
    for (const [mat, list] of capture) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = m.receiveShadow = true; g.add(m); }
    capture = prev; propRoot.add(g);
    return { mesh: g, cols: colliders.slice(c0) };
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
  function rodGeo(x0, y0, z0, x1, y1, z1, r, seg = 5, r1 = r) {
    _a.set(x0, y0, z0); _b.set(x1, y1, z1); const len = _a.distanceTo(_b);
    const g = new THREE.CylinderGeometry(r1, r, len, seg, 1, true);
    _b.sub(_a).normalize(); _q.setFromUnitVectors(_up, _b); g.applyQuaternion(_q);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g;
  }
  const rod = (mat, ...args) => add(mat, rodGeo(...args));
  // a mass of rock hugging a collider box: a subdivided box, corners rounded, sides pushed out by noise (up to
  // 0.45 m: the visual is never inside the box, so there is no invisible wall), the top kept nearly flat to stand on
  function rockMass(x0, x1, y0, y1, z0, z1, seed, solid = true) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const g = new THREE.BoxGeometry(w, h, d, Math.max(2, Math.round(w / 0.9)), Math.max(2, Math.round(h / 0.9)), Math.max(2, Math.round(d / 0.9)));
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    const m = mergeVertices(g), p = m.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const top = y > h / 2 - 1e-4, ux = Math.abs(x) / (w / 2), uz = Math.abs(z) / (d / 2);
      const n = vnoise3(x * 0.55 + seed, y * 0.55, z * 0.55) * 0.7 + vnoise3(x * 1.7, y * 1.7 + seed, z * 1.7) * 0.3;
      if (top) { y += (n - 0.5) * 0.08 - 0.02; const edge = Math.max(ux, uz); y -= sstep(0.85, 1, edge) * 0.25; }
      else {
        const out = 0.05 + n * 0.4 * sstep(-h / 2 - 0.1, h / 2, y) + (y < -h / 2 + 0.5 ? 0.2 : 0);
        if (ux >= uz) x += Math.sign(x) * out; else z += Math.sign(z) * out;
        if (ux > 0.99 && uz > 0.99) { x -= Math.sign(x) * 0.12; z -= Math.sign(z) * 0.12; }
      }
      p.setXYZ(i, x + (x0 + x1) / 2, y + (y0 + y1) / 2, z + (z0 + z1) / 2);
    }
    m.computeVertexNormals(); add(M.rock, m);
    if (solid) cbox(x0, x1, y0, y1, z0, z1);
  }
  // a rounded boulder (displaced icosahedron) over a collider box (half sizes hw, hd, height h)
  function boulder(bx, bz, y0, hw, h, hd, seed, mat = M.rock) {
    const g = new THREE.IcosahedronGeometry(1, 3); g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const m = mergeVertices(g), p = m.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const a = p.getX(k), b = p.getY(k), c = p.getZ(k), n = 1.0 + (vnoise3(a * 2.3 + seed, b * 2.3, c * 2.3) - 0.5) * 0.24;
      p.setXYZ(k, bx + a * hw * n * 1.08, y0 + Math.max(-0.1, h * 0.5 + b * h * 0.55 * n), bz + c * hd * n * 1.08);
    }
    m.computeVertexNormals(); add(mat, m);
    cbox(bx - hw, bx + hw, y0, y0 + h, bz - hd, bz + hd);
  }

  // ---------- small things: diyas, flags ----------
  const diyas = [];
  const diya = (x, y, z, s = 1) => { diyas.push(x, y, z, s); };
  function diyaRow(x0, z0, x1, z1, y, step = 0.6) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step));
    for (let i = 0; i <= n; i++) diya(x0 + (x1 - x0) * i / n, y, z0 + (z1 - z0) * i / n);
  }
  const flagGeos = [];
  function clothGeo(pos, uv, sw, ph, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
  }
  const WIND = [0.34, -0.94];                       // the night breeze comes off the sea, blowing north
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
    pennant(x, y + h - 0.05, z, 1.4, 0.7, design);
  }
  function kalasha(x, y, z, s = 1, mat = M.gold) {
    lathe(mat, [[0.001, 0], [0.16, 0], [0.3, 0.12], [0.34, 0.26], [0.26, 0.4], [0.12, 0.46], [0.16, 0.52], [0.12, 0.56], [0.06, 0.62], [0.02, 0.78], [0.001, 0.8]], x, y, z, 12, s);
    return y + 0.8 * s;
  }
  // every real fire: drawn by flames.js after the build ([x, y, z, size, kind]); braziers are the old fire records
  const fires = [], fire = (x, y, z, size, kind = 'brazier') => { fires.push([x, y, z, size, kind]); return fires.length - 1; };
  const braziers = [];
  const propSpecs = [], prop = (spec) => { propSpecs.push(spec); return spec; };     // destructible props, added to D after the build

  // ---------- floors ----------
  // Forecourt (paved) z -13..0, the flats (sand) z 0..20 with two holes for the tide pools, the terrace (y 2.5)
  // z -30..-13 from the headland to the east sea wall.
  cbox(-24, 24, SLAB, 0, -13, 0);
  vplane(M.floor, -24, 24, -13, 0, 0);
  const flatBoxes = [[-24, -21, 0, 20], [-21, -16.5, 0, 4.5], [-21, -16.5, 9, 20], [-16.5, 16, 0, 20], [16, 20, 0, 13], [16, 20, 16.5, 20], [20, 24, 0, 20]];
  for (const [x0, x1, z0, z1] of flatBoxes) cbox(x0, x1, SLAB, 0, z0, z1);
  for (const [x0, x1, z0, z1] of POOLS) cbox(x0, x1, SLAB, -0.35, z0, z1);
  // the masonry under the court and flats, seen from the sea: a battered sea wall of big blocks with weed and barnacles
  vbox(M.dark, -24, 24, SLAB, -0.3, -13, 20);
  frustum(M.granite, -4.5, -0.25, [-24.9, 24.9, -36, 20.9], [-24, 24, -36, 20]);
  for (let x = -23; x <= 23; x += 2.3) { const g = new RoundedBoxGeometry(1.6, 1.1, 1.3, 2, 0.25); xf(g, x + (R() - 0.5) * 0.5, -2.7 - R() * 0.8, 21.4 + R() * 0.5, R() * 3, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4); add(M.rock, g); }
  for (let z = -28; z <= 19; z += 2.3) { const g = new RoundedBoxGeometry(1.3, 1.1, 1.6, 2, 0.25); xf(g, 25.4 + R() * 0.5, -2.7 - R() * 0.8, z + (R() - 0.5) * 0.5, R() * 3, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4); add(M.rock, g); }
  // coping along the open sea edges and between the forecourt and the sand
  vbox(M.pale, -24, 24.6, -0.35, 0.02, 19.4, 20.6, 0.06);
  vbox(M.pale, 23.4, 24.6, -0.35, 0.02, -13, 20, 0.06);
  vbox(M.pale, -24, 23.4, -0.25, 0.015, -0.35, 0.35, 0.05);
  // the sand: its own heightfield mesh, darkened and glossy where the tide has wet it
  const sandMat = new THREE.MeshStandardMaterial({ map: T.sand.map, bumpMap: T.sand.bump, bumpScale: 1.4, roughnessMap: T.sand.rough });
  sandMat.onBeforeCompile = (s) => {
    s.uniforms.uLevel = U.uLevel;
    s.vertexShader = 'varying float vWy;\n' + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWy = (modelMatrix * vec4(transformed, 1.)).y;');
    s.fragmentShader = 'uniform float uLevel;\nvarying float vWy;\n' + s.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat wet = smoothstep(uLevel + .16, uLevel + .01, vWy);\ndiffuseColor.rgb *= mix(1., .58, wet);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= mix(1., .42, wet);');
  };
  sandMat.customProgramCacheKey = () => 'ffs-sand';
  // the sand meshes: [x0, x1, z0, z1, cells per m, height(x, z)]. The flats start 5 cm into the coping (not under the
  // court paving: that pair sat 4 mm apart and shimmered); the west beach and the tide flats slope away into the sea.
  const sandMesh = (x0, x1, z0, z1, k, H, mat = sandMat) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) * k), Math.round((z1 - z0) * k)); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, H(x, z)); uv.setXY(i, x / 3, z / 3); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; root.add(m); return m;
  };
  const barSandMat = new THREE.MeshStandardMaterial({ map: T.sand.map, bumpMap: T.sand.bump, bumpScale: 1.4, color: C('#ddd6c8'), roughness: 0.8 });     // the tide flats: damp sand, a shade darker (the tide shader would read them as soaked)
  sandMesh(-24, 24, 0.05, 20.2, 4, (x, z) => z < 0.25 ? Math.min(sandH(x, z), 0.01) : sandH(x, z));
  // pool basins: rock walls inside the holes
  for (const [x0, x1, z0, z1] of POOLS) {
    vbox(M.rock, x0, x1, -0.6, -0.36, z0, z1);
    for (const [a, b, c, d] of [[x0 - 0.1, x0 + 0.15, z0, z1], [x1 - 0.15, x1 + 0.1, z0, z1], [x0, x1, z0 - 0.1, z0 + 0.15], [x0, x1, z1 - 0.15, z1 + 0.1]]) vbox(M.rock, a, b, -0.4, -0.02, c, d, 0.05);
  }

  // terrace: the temple platform, a moulded granite front with a carved frieze
  cbox(-24, 24, SLAB, 2.5, -36, -13);
  vbox(M.dark, -24, 24, SLAB, 0.0, -36, -13);
  vbox(M.carve, -24, 24, 0, 2.3, -13.6, -13);
  vbox(M.granite, -24, 24, 0, 2.48, -36, -13.6);
  vbox(M.pale, -24.1, 24.1, 2.3, 2.5, -13.75, -12.9, 0.04);                     // lip moulding: 0.1 proud of the collider
  vbox(M.pale, -24, 24, 0, 0.25, -13.1, -12.85, 0.04);
  vplane(M.floor, -24, 24, -36, -13.75, 2.5);                                    // stops at the lip, whose top is the front strip (no coplanar pair)
  vbox(M.carve, 23.4, 24.6, -0.3, 2.4, -36, -13);                                // the east end: the temple's sea wall, under its cap
  vbox(M.pale, 23.3, 24.7, 2.35, 2.55, -36.1, -24.1, 0.04); vbox(M.pale, 23.3, 24.7, 2.35, 2.55, -20.4, -13.1, 0.04);   // open for the bridge east
  // stairs up to the terrace: 10 steps of 0.25 x 0.5 each side of the court, lamps on every step
  function stair(x0, x1, zFoot, y0 = 0, n = 10) {
    for (let i = 0; i < n; i++) {
      const za = zFoot - 0.5 * i, top = y0 + 0.25 * (i + 1);
      sbox(M.pale, x0, x1, y0, top, za - 0.5, za, 0.02);
      if (i % 2 === 0) { diya(x0 + 0.17, top, za - 0.25, 0.9); diya(x1 - 0.17, top, za - 0.25, 0.9); }
    }
    for (const x of [x0 - 0.3, x1]) { sbox(M.carve, x, x + 0.3, y0, y0 + 0.9, zFoot - 0.6, zFoot); vbox(M.pale, x - 0.03, x + 0.33, y0 + 0.9, y0 + 1.0, zFoot - 0.63, zFoot + 0.03, 0.03); cbox(x, x + 0.3, y0 + 0.9, y0 + 1.0, zFoot - 0.6, zFoot); }
  }
  stair(-10.5, -7.5, -8); stair(7.5, 10.5, -8);
  // parapet (vedika) along the terrace front, open over the stairs and in the middle
  function balustrade(x0, x1, z0, z1, y = 2.5, h = 0.9) {
    vbox(M.carve, x0, x1, y, y + h - 0.12, z0, z1, 0.04);
    vbox(M.pale, x0 - 0.05, x1 + 0.05, y + h - 0.12, y + h, z0 - 0.05, z1 + 0.05, 0.04);
    cbox(x0, x1, y, y + h, z0, z1);
    const ax = x1 - x0 > z1 - z0;
    diyaRow(ax ? x0 + 0.2 : (x0 + x1) / 2, ax ? (z0 + z1) / 2 : z0 + 0.2, ax ? x1 - 0.2 : (x0 + x1) / 2, ax ? (z0 + z1) / 2 : z1 - 0.2, y + h, 1.1);
  }
  balustrade(-23.7, -10.5, -13.6, -13.3); balustrade(-7.5, -3.2, -13.6, -13.3); balustrade(3.2, 7.5, -13.6, -13.3); balustrade(10.5, 14, -13.6, -13.3);
  balustrade(-23.7, -23.4, -35.7, -26.3); balustrade(-23.7, -23.4, -17.2, -13.6);      // open at the west end onto the rock shelf
  // the back of the terrace: a high enclosure wall with a carved cornice
  sbox(M.granite, -24, 24, 2.5, 6.2, -37, -36);
  vbox(M.carve, -24.15, 24.15, 5.7, 6.35, -37.15, -35.85, 0.04);

  // ---------- the shore temple ----------
  // Dravidian vimana: moulded plinth, pilastered walls with niches, a kapota cornice, stepped storeys each crowned
  // by a parapet of little shrines (kutas on the corners, barrel-roofed shalas between), an octagonal crown and finial.
  function kuta(x, y, z, s) {
    vbox(M.carve, x - s, x + s, y, y + s * 1.4, z - s, z + s);
    lathe(M.pale, [[s * 1.1, 0], [s * 1.05, s * 0.4], [s * 0.7, s * 0.9], [s * 0.2, s * 1.15], [0.001, s * 1.2]], x, y + s * 1.4, z, 8);
  }
  function shala(x, y, z, s, alongX) {
    vbox(M.carve, alongX ? x - s * 1.6 : x - s, alongX ? x + s * 1.6 : x + s, y, y + s * 1.3, alongX ? z - s : z - s * 1.6, alongX ? z + s : z + s * 1.6);
    const g = new THREE.CylinderGeometry(s * 1.05, s * 1.05, s * 3.2, 10, 1, false, 0, PI); g.rotateZ(PI / 2); if (!alongX) g.rotateY(PI / 2); g.rotateX(alongX ? -PI / 2 : 0);
    if (!alongX) { g.rotateZ(0); }
    g.translate(x, y + s * 1.3, z); add(M.pale, g);
  }
  function parapetRow(cx, cz, y, hs, s) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kuta(cx + sx * (hs - s), y, cz + sz * (hs - s), s);
    const n = Math.max(1, Math.round((hs * 2 - s * 4) / (s * 4.6)));
    for (let i = 0; i < n; i++) {
      const t = -hs + s * 2 + (i + 0.5) * (hs * 2 - s * 4) / n;
      shala(cx + t, y, cz - hs + s, s, true); shala(cx + t, y, cz + hs - s, s, true);
      shala(cx - hs + s, y, cz + t, s, false); shala(cx + hs - s, y, cz + t, s, false);
    }
  }
  function vimana(cx, cz, y0, B, tiers, wallH) {
    const s = B / 2;
    sbox(M.carve, cx - s - 0.5, cx + s + 0.5, y0, y0 + 0.3, cz - s - 0.5, cz + s + 0.5, 0.04);
    sbox(M.pale, cx - s - 0.25, cx + s + 0.25, y0 + 0.3, y0 + 0.6, cz - s - 0.25, cz + s + 0.25, 0.04);
    const yw = y0 + 0.6, yc = yw + wallH;
    vbox(M.granite, cx - s, cx + s, yw, yc, cz - s, cz + s);
    cbox(cx - s, cx + s, yw, yc + 0.4, cz - s, cz + s);
    // pilasters and a niche (deva-koshtha) on each face
    const np = Math.max(2, Math.round(B / 1.3));
    for (let i = 0; i <= np; i++) {
      const t = -s + i * B / np, w = 0.14;
      vbox(M.pale, cx + t - w, cx + t + w, yw, yc, cz + s - 0.02, cz + s + 0.1); vbox(M.pale, cx + t - w, cx + t + w, yw, yc, cz - s - 0.1, cz - s + 0.02);
      vbox(M.pale, cx + s - 0.02, cx + s + 0.1, yw, yc, cz + t - w, cz + t + w); vbox(M.pale, cx - s - 0.1, cx - s + 0.02, yw, yc, cz + t - w, cz + t + w);
    }
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const w = Math.min(0.8, B * 0.12), h0 = yw + wallH * 0.18, h1 = yw + wallH * 0.82;
      if (nz) vbox(M.shadow, cx - w, cx + w, h0, h1, cz + nz * s - 0.02, cz + nz * s + 0.13 * nz);
      else vbox(M.shadow, cx + nx * s - 0.02, cx + nx * s + 0.13 * nx, h0, h1, cz - w, cz + w);
    }
    frustum(M.carve, yc, yc + 0.4, sq(cx, cz, s + 0.05), sq(cx, cz, s + 0.45));
    let y = yc + 0.4, hs = s + 0.2;
    vbox(M.pale, cx - hs - 0.25, cx + hs + 0.25, y - 0.06, y + 0.015, cz - hs - 0.25, cz + hs + 0.25);    // 1.5 cm proud of the cornice top it sat on
    parapetRow(cx, cz, y, hs, Math.max(0.24, B * 0.06));
    for (let i = 0; i < tiers; i++) {
      const hs2 = hs * 0.74, th = hs * 0.75;
      sbox(M.granite, cx - hs2, cx + hs2, y, y + th, cz - hs2, cz + hs2);
      for (let k = -1; k <= 1; k += 2) for (const t of [-0.5, 0.5]) { vbox(M.pale, cx + t * hs2 - 0.1, cx + t * hs2 + 0.1, y, y + th, cz + k * hs2 - 0.04, cz + k * hs2 + 0.04); vbox(M.pale, cx + k * hs2 - 0.04, cx + k * hs2 + 0.04, y, y + th, cz + t * hs2 - 0.1, cz + t * hs2 + 0.1); }
      frustum(M.carve, y + th, y + th + 0.3, sq(cx, cz, hs2), sq(cx, cz, hs2 + 0.3));
      y += th + 0.3; hs = hs2 + 0.1;
      cbox(cx - hs2 - 0.3, cx + hs2 + 0.3, y - 0.3, y, cz - hs2 - 0.3, cz + hs2 + 0.3);
      parapetRow(cx, cz, y, hs, Math.max(0.2, hs * 0.16));
    }
    // griva (neck) and the octagonal crown, a finial on top
    const r = hs * 0.62;
    const ng = new THREE.CylinderGeometry(r * 0.8, r * 0.85, r * 0.9, 8); ng.rotateY(PI / 8); ng.translate(cx, y + r * 0.45, cz); add(M.carve, ng);
    lathe(M.pale, [[r * 1.15, 0], [r * 1.2, r * 0.25], [r * 1.05, r * 0.7], [r * 0.7, r * 1.05], [r * 0.3, r * 1.22], [0.001, r * 1.26]], cx, y + r * 0.9, cz, 8);
    cbox(cx - r * 0.85, cx + r * 0.85, y, y + r * 2.1, cz - r * 0.85, cz + r * 0.85);
    const yk = kalasha(cx, y + r * 2.1, cz, r * 0.7);
    return yk;
  }
  const mainTop = vimana(0, -24, 2.5, 7.4, 3, 4.0);
  flagpole(0, mainTop, -24, 1.6, 0);
  for (const sx of [-1, 1]) { const yk = vimana(sx * 13.5, -24.5, 2.5, 4.4, 2, 2.8); flagpole(sx * 13.5, yk, -24.5, 1.2, sx > 0 ? 1 : 3); }
  // the porch (mukha-mandapa) before the great vimana: lion pillars, a flat roof with a cornice
  {
    const z0 = -20.3, z1 = -16.6;
    for (const [px, pz] of [[-2.4, z0 + 0.5], [2.4, z0 + 0.5], [-2.4, z1], [2.4, z1]]) {
      sbox(M.carve, px - 0.42, px + 0.42, 2.5, 3.1, pz - 0.42, pz + 0.42, 0.06);                      // the seated lion's block
      const g = new THREE.CylinderGeometry(0.24, 0.28, 2.7, 8); g.rotateY(PI / 8); g.translate(px, 4.45, pz); add(M.carve, g);
      lathe(M.pale, [[0.2, 0], [0.42, 0.12], [0.46, 0.25], [0.3, 0.38]], px, 5.8, pz, 8);
      vbox(M.pale, px - 0.45, px + 0.45, 6.18, 6.4, pz - 0.45, pz + 0.45);
      cbox(px - 0.28, px + 0.28, 3.1, 6.4, pz - 0.28, pz + 0.28);
      // a stylised seated yali on the block: haunches, chest, maned head
      { const b = new RoundedBoxGeometry(0.62, 0.5, 0.62, 2, 0.18); b.translate(px, 3.35, pz); add(M.pale, b); }
      { const h = new THREE.SphereGeometry(0.26, 10, 8); h.scale(1, 1.1, 0.9); h.translate(px, 3.85, pz + 0.12 * (pz > z0 + 1 ? 1 : -1)); add(M.pale, h); }
    }
    sbox(M.carve, -2.9, 2.9, 6.4, 6.85, -20.3, -16.1, 0.04);
    frustum(M.pale, 6.3, 6.42, [-3.4, 3.4, -20.6, -15.6], [-2.9, 2.9, -20.3, -16.1]);
    cbox(-3.4, 3.4, 6.3, 6.42, -20.6, -15.6);
    parapetRow(0, -18.3, 6.85, 2.7, 0.24);
    // the sanctum door: dark, framed; a brass plaque of the wheel and the conch above it
    vbox(M.shadow, -1.0, 1.0, 3.1, 5.6, -20.32, -20.2);
    vbox(M.pale, -1.25, -1.0, 3.1, 5.85, -20.3, -20.1, 0.03); vbox(M.pale, 1.0, 1.25, 3.1, 5.85, -20.3, -20.1, 0.03); vbox(M.pale, -1.25, 1.25, 5.6, 5.9, -20.3, -20.1, 0.03);
    { const g = new THREE.TorusGeometry(0.28, 0.04, 6, 20); xf(g, -0.45, 6.05, -20.15); add(M.gold, g); }
    { const g = new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6); for (let k = 0; k < 4; k++) { const c = g.clone(); xf(c, -0.45, 6.05, -20.15, 0, 0, k * PI / 4); add(M.gold, c); } }
    lathe(M.gold, [[0.001, 0], [0.12, 0.05], [0.16, 0.18], [0.1, 0.36], [0.03, 0.46], [0.001, 0.5]], 0.45, 5.82, -20.15, 10);
    diyaRow(-0.9, -19.9, 0.9, -19.9, 2.5, 0.3);
    diyaRow(-2.4, -16.1, 2.4, -16.1, 2.5, 0.6);
  }
  // lamp towers (deepastambha): granite shafts ringed with lamp dishes, a great fire cup at the top
  function lampTower(x, z, y0, H, R0, flameW) {
    vbox(M.pale, x - R0 - 0.05, x + R0 + 0.05, y0, y0 + 0.35, z - R0 - 0.05, z + R0 + 0.05, 0.04);
    const n = 5, pts = [[0.001, 0.35], [R0 * 0.7, 0.35], [R0 * 0.6, 0.5], [0.24, 0.62]], tiers = [];
    for (let i = 0; i < n; i++) {
      const yi = 1.1 + i * (H - 2.0) / (n - 1), ri = R0 * (1 - i * 0.13);
      pts.push([0.2, yi - 0.42], [ri * 0.55, yi - 0.2], [ri, yi - 0.02], [ri, yi + 0.03], [ri * 0.88, yi + 0.05], [0.19, yi + 0.07]);
      tiers.push([yi + 0.05, ri]);
      const m = Math.max(6, Math.round(TAU * ri / 0.22));
      for (let k = 0; k < m; k++) { const a = (k + 0.5 * (i & 1)) / m * TAU; diya(x + Math.cos(a) * ri * 0.92, y0 + yi + 0.05, z + Math.sin(a) * ri * 0.92, 0.95); }
    }
    pts.push([0.18, H - 0.7], [0.5, H - 0.35], [0.62, H - 0.1], [0.6, H], [0.52, H + 0.02], [0.001, H - 0.08]);
    lathe(M.carve, pts, x, y0, z, 16);
    vplane(M.ember, x - 0.36, x + 0.36, z - 0.36, z + 0.36, y0 + H - 0.04);
    const mid = Math.floor(n / 2);
    cbox(x - R0, x + R0, y0, y0 + tiers[mid][0], z - R0, z + R0);
    const r2 = tiers[mid + 1][1] * 0.82; cbox(x - r2, x + r2, y0 + tiers[mid][0], y0 + tiers[n - 1][0], z - r2, z + r2);
    cbox(x - 0.6, x + 0.6, y0 + tiers[n - 1][0], y0 + H, z - 0.6, z + 0.6);
    const fi = fire(x, y0 + H - 0.06, z, flameW * 1.15);
    braziers.push({ x, y: y0 + H + flameW * 0.6, z, r: flameW * 0.6 });
    return fi;
  }
  const tTowers = [lampTower(-18.5, -16, 2.5, 6.5, 0.7, 1.0), lampTower(18.5, -16, 2.5, 6.5, 0.7, 1.0)];

  // ---------- the forecourt ----------
  // Adishesha: the thousand-headed serpent on whom Vishnu rests in the ocean of milk; here his coils on a stepped
  // plinth with seven hoods raised as a canopy, facing the sea. Diyas all round.
  {
    const x = 0, z = -5;
    sbox(M.pale, x - 2.6, x + 2.6, 0, 0.3, z - 2.6, z + 2.6, 0.05);
    sbox(M.carve, x - 2.0, x + 2.0, 0.3, 0.75, z - 2.0, z + 2.0, 0.05);
    vbox(M.pale, x - 2.06, x + 2.06, 0.7, 0.8, z - 2.06, z + 2.06, 0.03);
    // coils: stacked rings narrowing upward
    const coil = [[1.45, 0.98], [1.32, 1.34], [1.15, 1.66], [0.92, 1.94]];
    for (const [r, y] of coil) { const g = new THREE.TorusGeometry(r, 0.24, 10, 40); g.rotateX(PI / 2); g.translate(x, y, z); add(M.dark, g); }
    cdisc(x, z, 0.8, 2.2, 1.55, 0.25);
    // the body rising at the back and arching forward, then the seven hoods fanned over the coils
    const spine = [[0, 1.9, -1.0], [0, 2.7, -1.25], [0, 3.3, -1.05], [0, 3.6, -0.7]];
    for (let i = 0; i + 1 < spine.length; i++) rod(M.dark, x + spine[i][0], spine[i][1], z + spine[i][2], x + spine[i + 1][0], spine[i + 1][1], z + spine[i + 1][2], 0.3 - i * 0.03, 10, 0.3 - (i + 1) * 0.03);
    cbox(x - 0.35, x + 0.35, 2.2, 3.7, z - 1.45, z - 0.75);
    // seven hoods fanned wide like a raised open hand, each leaning forward over the coils, a pale spectacle mark
    // on its face, the head jutting out at the top and a jewel at the throat
    for (let k = 0; k < 7; k++) {
      const a = (k - 3) * 0.38, hx = x + Math.sin(a) * 1.05, hy = 3.75 + Math.cos(a) * 1.05, hz = z - 0.5;
      rod(M.dark, x, 3.55, z - 0.7, hx, hy - 0.3, hz, 0.13, 8, 0.11);
      const hood = new THREE.SphereGeometry(1, 14, 10); hood.scale(0.4, 0.55, 0.1); xf(hood, hx, hy, hz, 0, -0.25, -a); add(M.dark, hood);
      const mark = new THREE.SphereGeometry(1, 10, 8); mark.scale(0.15, 0.28, 0.03); xf(mark, hx, hy - 0.02, hz + 0.1, 0, -0.25, -a); add(M.pale, mark);
      const head = new THREE.SphereGeometry(1, 10, 8); head.scale(0.14, 0.11, 0.24); xf(head, hx + Math.sin(a) * 0.48, hy + Math.cos(a) * 0.48, hz + 0.16, 0, 0.35, -a); add(M.dark, head);
      const jewel = new THREE.SphereGeometry(0.05, 8, 6); jewel.translate(hx, hy - 0.2, hz + 0.12); add(M.gold, jewel);
    }
    cbox(x - 1.55, x + 1.55, 3.5, 5.45, z - 0.85, z + 0.25);
    for (let k = 0; k < 24; k++) { const t = k / 24 * TAU; diya(x + Math.cos(t) * 2.3, 0.3, z + Math.sin(t) * 2.3, 0.95); }
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) diya(x + sx * 1.85, 0.8, z + sz * 1.85, 1.2);
  }
  // the fire bowls flanking the shrine: open flames a shot can pass through
  function fireBowl(x, z, y0 = 0) {
    lathe(M.carve, [[0.001, 0], [0.7, 0], [0.72, 0.12], [0.5, 0.25], [0.32, 0.5], [0.26, 1.1], [0.34, 1.3], [0.62, 1.45], [0.86, 1.62], [0.88, 1.72], [0.78, 1.72], [0.001, 1.6]], x, y0, z, 16);
    vplane(M.ember, x - 0.55, x + 0.55, z - 0.55, z + 0.55, y0 + 1.66);
    cbox(x - 0.62, x + 0.62, y0, y0 + 1.3, z - 0.62, z + 0.62); cbox(x - 0.88, x + 0.88, y0 + 1.3, y0 + 1.72, z - 0.88, z + 0.88);
    const fi = fire(x, y0 + 1.62, z, 1.55);
    braziers.push({ x, y: y0 + 2.6, z, r: 1.0 });
    for (let k = 0; k < 8; k++) { const t = k / 8 * TAU; diya(x + Math.cos(t) * 0.82, y0 + 1.72, z + Math.sin(t) * 0.82, 0.8); }
    return fi;
  }
  const bowlFires = [fireBowl(-6.5, -2.2), fireBowl(6.5, -2.2)];
  // the colonnade: lone granite pillars before the terrace (destructible: they crack, lose their capitals and topple)
  // and a torana framing the way from the serpent's shrine to the temple stair
  for (const [x, z] of [[-15.5, -9.5], [-15.5, -4.5], [15.5, -9.5], [15.5, -4.5], [-4.5, -10.5], [4.5, -10.5]]) prop({ kind: 'pillar', x, y: 0, z, s: 1.05 });
  prop({ kind: 'arch', x: 0, y: 0, z: -10.6, s: 0.95 });
  // low ruined walls on the forecourt wings
  function lowWall(x0, x1, z0, z1, h = 1.15) {
    vbox(M.granite, x0, x1, 0, h - 0.15, z0, z1, 0.05);
    vbox(M.pale, x0 - 0.06, x1 + 0.06, h - 0.15, h, z0 - 0.06, z1 + 0.06, 0.03);
    cbox(x0, x1, 0, h, z0, z1);
  }
  lowWall(-21.5, -18, -3.4, -2.8); lowWall(18, 21.5, -3.4, -2.8);
  lowWall(-11.6, -11, -11.5, -8.5, 0.95); lowWall(11, 11.6, -11.5, -8.5, 0.95);

  // ---------- the flats: boats, the conch, standing shells, coral, tide pool rocks ----------
  // a beached fishing boat along x (dir 1) or along z (dir 0): planked hull, painted gunwale, a mast on one
  function boat(cx, cz, alongX, L, B, mast) {
    const N = 22, M2 = 9, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N * 2 - 1, half = B / 2 * Math.pow(1 - Math.abs(t) ** 2.2, 0.55), sheer = 0.95 + 0.35 * t * t;
      for (let j = 0; j <= M2; j++) {
        const a = j / M2 * PI, w = Math.cos(a) * half, dz = -Math.sin(a) * 0.95 * (0.35 + 0.65 * Math.pow(1 - Math.abs(t) ** 3, 0.5));
        const u = t * L / 2;
        pos.push(alongX ? cx + u : cx + w, sheer + dz, alongX ? cz + w : cz + u); uv.push(u / 2, (sheer + dz) / 1.4);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M2; j++) { const a = i * (M2 + 1) + j, b = a + M2 + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const g2 = g.clone(); { const p = g2.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); if (alongX) p.setZ(i, cz + (z - cz) * 0.94); else p.setX(i, cx + (x - cx) * 0.94); p.setY(i, p.getY(i) - 0.02); } g2.index.array.reverse(); g2.computeVertexNormals(); }
    add(M.wood, g, false); add(M.wood, g2, false);
    // thwarts, keel line and a little bow post
    for (const t of [-0.25, 0.1, 0.4]) { const u = t * L / 2; if (alongX) vbox(M.wood, cx + u - 0.12, cx + u + 0.12, 0.62, 0.7, cz - B * 0.42, cz + B * 0.42); else vbox(M.wood, cx - B * 0.42, cx + B * 0.42, 0.62, 0.7, cz + u - 0.12, cz + u + 0.12); }
    { const u = L / 2 - 0.05; rod(M.wood, alongX ? cx + u : cx, 1.2, alongX ? cz : cz + u, alongX ? cx + u + 0.25 : cx, 1.75, alongX ? cz : cz + u + 0.25, 0.06, 6); }
    // colliders: the beam amidships, narrower toward bow and stern
    const seg = [[-0.5, 0.5, 1], [0.5, 0.82, 0.7], [-0.82, -0.5, 0.7]];
    for (const [t0, t1, k] of seg) {
      const u0 = t0 * L / 2, u1 = t1 * L / 2, hb = B / 2 * k;
      if (alongX) cbox(cx + u0, cx + u1, 0, 1.05, cz - hb, cz + hb); else cbox(cx - hb, cx + hb, 0, 1.05, cz + u0, cz + u1);
    }
    if (mast) {          // drawn up for the night: the mast unstepped and laid along the thwarts, the sail furled on its yard
      const u0 = -L * 0.4, u1 = L * 0.42, o = B * 0.18, at = (u, w) => alongX ? [cx + u, cz + w] : [cx + w, cz + u];
      const [ax, az] = at(u0, -o), [bx, bz] = at(u1, -o), [sx, sz] = at(u0 + 0.3, o), [tx, tz] = at(u1 - 0.4, o);
      rod(M.wood, ax, 0.78, az, bx, 0.8, bz, 0.075, 6, 0.05);
      rod(M.sail, sx, 0.84, sz, tx, 0.86, tz, 0.17, 7, 0.12);
    }
    return null;
  }
  // boats and net racks are destructible: their own meshes, broken up from their bounding box
  const boatProp = (cx, cz, alongX, L, B, mast) => { const { mesh, cols } = propMesh('#7a5a3c', () => boat(cx, cz, alongX, L, B, mast)); return prop({ kind: 'custom', x: cx, z: cz, mesh, cols, hp: 80 }); };
  function netRack(x, z, alongX, len = 5.2) {
    const { mesh, cols } = propMesh('#9a8462', () => {
      const at = (u) => alongX ? [x + u, z] : [x, z + u], [ax, az] = at(-len / 2), [bx, bz] = at(len / 2);
      rod(M.wood, ax, 0, az, ax, 1.7, az, 0.05, 5); rod(M.wood, bx, 0, bz, bx, 1.7, bz, 0.05, 5); rod(M.wood, ax, 1.7, az, bx, 1.7, bz, 0.04, 5);
      cbox(ax - 0.12, ax + 0.12, 0, 1.7, az - 0.12, az + 0.12); cbox(bx - 0.12, bx + 0.12, 0, 1.7, bz - 0.12, bz + 0.12);
      const pos = [], idx = [], N = 14, H = 6;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= H; j++) {
        const u = -len / 2 + 0.05 + i / N * (len - 0.1), y = 1.7 - j / H * 1.5 - Math.sin(i / N * PI) * 0.18 * (j / H), w = Math.sin(j / H * PI) * 0.12 + 0.02;
        const [px, pz] = at(u); pos.push(alongX ? px : px + w, y, alongX ? pz + w : pz);
        if (i < N && j < H) { const a = i * (H + 1) + j, b = a + H + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); add(M.net, g);
    });
    return prop({ kind: 'custom', x, z, mesh, cols, hp: 45 });
  }
  boatProp(-9, 11.5, true, 6.6, 1.9, true);
  boatProp(15, 7, false, 6.0, 1.8, false);
  netRack(18.6, 10.4, false, 4.6);                 // south of spawn 8's look line toward the court
  // Panchajanya: a giant conch lying on the sand, its spire toward the court and its lip toward the sea
  function conch(cx, cz, ry, L) {
    const N = 40, S = 28, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, prof = Math.pow(Math.sin(Math.min(1, t * 1.15) * PI * 0.92), 0.8) * (1 - 0.3 * t) + (t > 0.85 ? (t - 0.85) * 1.2 : 0);
      for (let j = 0; j <= S; j++) {
        const a = j / S * TAU, rr = L * 0.22 * prof * (1 + 0.12 * Math.sin(t * 46 + a) * (t < 0.6 ? 1 : 0.3) + (Math.abs(Math.sin(a * 3)) > 0.92 ? 0.04 : 0));
        const knob = t > 0.3 && t < 0.7 ? 0.1 * Math.max(0, Math.cos(a * 7)) ** 6 * L * 0.22 : 0;
        pos.push((t - 0.5) * L, Math.sin(a) * (rr + knob) * 0.85, Math.cos(a) * (rr + knob)); uv.push(a / TAU, t);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    xf(g, cx, L * 0.17, cz, ry, 0, 0.08); add(M.shell, g, false);
    // its flaring lip: a thin glossy pink fan along the aperture side, leaning out
    const lip = new THREE.SphereGeometry(1, 20, 12); lip.scale(L * 0.3, L * 0.16, L * 0.04); lip.rotateX(0.95);
    lip.translate(L * 0.06, L * 0.12, L * 0.17); lip.rotateY(ry); lip.translate(cx, 0, cz); add(lipMat, lip, false);
    const ex = Math.abs(Math.cos(ry)) * L / 2 + Math.abs(Math.sin(ry)) * L * 0.22, ez = Math.abs(Math.sin(ry)) * L / 2 + Math.abs(Math.cos(ry)) * L * 0.22;
    cbox(cx - ex * 0.92, cx + ex * 0.92, 0, L * 0.34, cz - ez * 0.95, cz + ez * 0.95);
    if (ry === 0) cbox(cx - L * 0.22, cx + L * 0.34, 0, L * 0.28, cz + ez * 0.95, cz + L * 0.27);      // the lip (laid along x only)
  }
  conch(4.8, 8.8, 0, 4.4);
  // standing scallop shells: ribbed fans half buried in the sand
  function scallop(cx, cz, alongX, W) {
    const N = 15, S = 8, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= S; j++) {
      const a = (i / N - 0.5) * PI * 0.92, r = W * 0.5 * (j / S), rib = 0.06 * W * Math.abs(Math.cos(i / N * PI * 7.5)) * (j / S);
      const u = Math.sin(a) * r, v = Math.cos(a) * r * 1.05 - 0.1, d = rib + 0.14 * W * Math.sin(j / S * PI * 0.5) * Math.cos(a);
      pos.push(alongX ? cx + u : cx + d, v, alongX ? cz + d : cz + u); uv.push(i / N, j / S);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const g2 = g.clone(); g2.index.array.reverse(); g.computeVertexNormals(); g2.computeVertexNormals();
    { const p = g2.attributes.position; for (let i = 0; i < p.count; i++) if (alongX) p.setZ(i, p.getZ(i) - 0.08); else p.setX(i, p.getX(i) - 0.08); }
    add(M.shell, g, false); add(M.shell, g2, false);
    const h = W * 0.5 * 1.05 - 0.1, hw = W * 0.5 * Math.sin(PI * 0.46);
    if (alongX) { cbox(cx - hw * 0.7, cx + hw * 0.7, 0, h, cz - 0.15, cz + 0.12 * W + 0.1); cbox(cx - hw, cx + hw, 0, h * 0.55, cz - 0.15, cz + 0.12 * W); }
    else { cbox(cx - 0.15, cx + 0.12 * W + 0.1, 0, h, cz - hw * 0.7, cz + hw * 0.7); cbox(cx - 0.15, cx + 0.12 * W, 0, h * 0.55, cz - hw, cz + hw); }
  }
  scallop(-2.6, 15.2, true, 2.8); scallop(21.2, 1.6, false, 2.4); scallop(-12.5, 3.0, true, 2.2);
  // branching coral heads
  function coral(cx, cz, s, seed) {
    const Rr = rng(seed), base = new THREE.IcosahedronGeometry(1, 2); base.scale(0.7 * s, 0.35 * s, 0.7 * s); base.translate(cx, 0.15 * s, cz); add(M.coral, base);
    const branch = (x, y, z, dx, dy, dz, len, r, d) => {
      const ex = x + dx * len, ey = y + dy * len, ez = z + dz * len;
      rod(M.coral, x, y, z, ex, ey, ez, r, 6, r * 0.75);
      const tip = new THREE.SphereGeometry(r * 0.8, 6, 4); tip.translate(ex, ey, ez); add(M.coral, tip);
      if (d > 0) for (let k = 0; k < 2; k++) { const a = Rr() * TAU, nx = dx * 0.6 + Math.cos(a) * 0.5, nz = dz * 0.6 + Math.sin(a) * 0.5, ny = dy * 0.7 + 0.45, l = Math.hypot(nx, ny, nz); branch(ex, ey, ez, nx / l, ny / l, nz / l, len * 0.72, r * 0.72, d - 1); }
    };
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + Rr(); branch(cx + Math.cos(a) * 0.25 * s, 0.25 * s, cz + Math.sin(a) * 0.25 * s, Math.cos(a) * 0.35, 0.94, Math.sin(a) * 0.35, 0.55 * s, 0.09 * s, 2); }
    cbox(cx - 0.75 * s, cx + 0.75 * s, 0, 1.25 * s, cz - 0.75 * s, cz + 0.75 * s);
  }
  // coral heads are destructible: a blow snaps them into pale branches
  const coralProp = (cx, cz, s, seed) => { const { mesh, cols } = propMesh('#d89a88', () => coral(cx, cz, s, seed)); return prop({ kind: 'custom', x: cx, z: cz, mesh, cols, hp: 70 }); };
  coralProp(-16.2, 1.6, 1.05, 11); coralProp(11.5, 16.8, 1.15, 23); coralProp(-19.6, 16.4, 0.95, 37); coralProp(1.2, 2.6, 0.75, 51);
  // rocks round the tide pools (cover, and the pools' rims)
  boulder(-21.9, 6.5, 0, 0.9, 1.3, 1.2, 3); boulder(-16.0, 9.9, 0, 1.0, 0.95, 0.75, 5);
  boulder(20.9, 14.2, 0, 0.9, 1.15, 1.1, 7); boulder(17.6, 17.4, 0, 1.2, 0.8, 0.8, 9);

  // ---------- the west: a rock shelf climbing to the terrace, and the fishing quarter on the beach below it ----------
  // The cliff (7.5) closes the north-west; before it a rock shelf at the terrace's height (2.5) runs from the sea to the
  // terrace's open west end; a stair cut in the rock comes up from the beach. The beach (y 0) runs from the terrace
  // front to the ghat at its south end, x -45..-24.
  rockMass(-46, -24, SLAB, 5.0, -37, -26, 1.3);
  stair(-38, -35, -21, 2.5, 10);                                                       // up the headland from the shelf
  rockMass(-46, -28, SLAB, 2.5, -26, -17, 2.1);
  vbox(M.granite, -28, -24, 0, 2.48, -26, -17); cbox(-28, -24, SLAB, 2.5, -26, -17); vplane(M.floor, -28, -24, -26, -17, 2.5);
  stair(-33, -30, -12, 0, 10);
  cbox(-46, -24, SLAB, 0, -17, 26);                                                    // the beach floor
  vbox(M.pale, -24.3, -23.7, -0.25, 0.015, -13, 0.35, 0.05);                            // kerb where the court paving meets the sand
  const beachH = (x, z) => {
    let h = 0.02 + 0.035 * Math.sin(0.31 * x + 1.2 * Math.sin(0.13 * z + 0.5)) * Math.sin(0.27 * z + 0.6 * Math.sin(0.09 * x)) + 0.01 * Math.sin(2.3 * x + 1.1 * z + 1.7 * Math.sin(0.4 * z));
    h += (sandH(x, z) - h) * sstep(-1, 3, z);          // where the tide reaches it is the flats' own sand (the tide shader draws its line on sandH)
    const out = Math.max(-46 - x, z - 26, 0); h -= out * 1.1 + out * out * 0.5;       // shelving into the sea
    if (x > -38.7 && x < -32.3 && z > 25.8) h = Math.min(h, -0.45);                    // under the ghat steps
    return Math.max(h, -3);
  };
  sandMesh(-49, -24, -17, 29, 2, beachH);
  // fishermen's huts: plank walls on a stone footing, a steep thatch roof, a dark doorway toward the sea
  function hut(x0, x1, z0, z1, door) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    vbox(M.dark, x0 - 0.12, x1 + 0.12, -0.1, 0.3, z0 - 0.12, z1 + 0.12, 0.05);
    vbox(M.plank, x0, x1, 0.3, 2.25, z0, z1, 0.03);
    frustum(M.rope, 2.2, 3.5, [x0 - 0.45, x1 + 0.45, z0 - 0.45, z1 + 0.45], [cx - 0.12, cx + 0.12, cz - 0.12, cz + 0.12]);
    if (door === 'z') vbox(M.shadow, cx - 0.45, cx + 0.45, 0.3, 1.9, z1 - 0.02, z1 + 0.04); else vbox(M.shadow, x1 - 0.02, x1 + 0.04, 0.3, 1.9, cz - 0.45, cz + 0.45);
    cbox(x0 - 0.12, x1 + 0.12, 0, 3.0, z0 - 0.12, z1 + 0.12);
  }
  hut(-43, -38.5, -12, -7.5, 'x'); hut(-43, -39, -2, 2.5, 'x'); hut(-28.5, -25.2, -16.6, -13.8, 'z');
  // the drying deck: two plank levels (0.375, 0.75), baskets of fish on it
  sbox(M.plank, -34.5, -27.5, 0, 0.375, -6.5, 0.5, 0.03); sbox(M.plank, -34, -28, 0.375, 0.75, -6, 0, 0.03);
  for (const [x, z] of [[-34, -6], [-28, -6], [-34, 0], [-28, 0]]) rod(M.wood, x, 0.75, z, x, 2.1, z, 0.05, 5);
  rod(M.wood, -34, 2.05, -6, -28, 2.05, -6, 0.04, 5); rod(M.wood, -34, 2.05, 0, -28, 2.05, 0, 0.04, 5);
  // the fire pit the fishermen sit round: a ring of dark stones
  lathe(M.dark, [[0.001, 0.25], [0.6, 0.25], [0.75, 0.3], [0.95, 0.32], [1.05, 0.15], [1.0, -0.05]], -36.5, 0, 7, 14);
  vplane(M.ember, -36.95, -36.05, 6.55, 7.45, 0.27); cbox(-37.5, -35.5, 0, 0.32, 6, 8);
  const pitFire = fire(-36.5, 0.28, 7, 1.15);
  // the ghat: steps down from the beach to the tide flats
  sbox(M.granite, -38.5, -32.5, -3, -0.38, 26, 27.3, 0.03); sbox(M.granite, -38.5, -32.5, -3, -0.76, 27.3, 28.6, 0.03);
  for (const x of [-38.3, -32.7]) diya(x, -0.38, 26.4, 0.9);

  // ---------- the tide flats: a second way round, from the ghat to the jetty, open while the sea is low ----------
  // a sand bar at y BAR_Y with a rock islet halfway; when the sea stands over it the bar's floor goes (barCols, off)
  const barCols = [cbox(-40, -19, -3, BAR_Y, 28.6, 38.5), cbox(-12, 2, -3, BAR_Y, 29.5, 38.5), cbox(-19, -12, -3, BAR_Y, 36.5, 38.5)];
  rockMass(-19, -12, -3, -0.78, 30, 36.5, 7.7); rockMass(-18, -13, -0.78, -0.4, 30.8, 35.7, 8.3);
  const barD = (x, z) => { const a = Math.max(-40 - x, x - 2, 0), b = Math.max(28.6 - z, z - 38.5, x > -31 ? 29.5 - z : 0, 0); return Math.hypot(a, b); };
  sandMesh(-43, 5, 26, 42, 1.5, (x, z) => { const d = barD(x, z); return BAR_Y - 0.03 + 0.02 * Math.sin(1.7 * x + Math.sin(0.5 * z) * 1.3) * Math.sin(1.3 * z) - d * 0.9 - d * d * 0.3; }, barSandMat);
  // the landing stair up onto the jetty from the bar
  for (let i = 0; i < 4; i++) sbox(M.granite, 2 + i * 0.625, 2.625 + i * 0.625, -3, -0.7875 + i * 0.3625, 31, 35, 0.03);

  // ---------- the east: a channel of milk, then a second shore temple on its own terrace over a coral shelf ----------
  // upper terrace (2.5) x 27..46, z -35..-14 with twin vimanas facing the sea; lower forecourt (1.0) z -14..6 with a
  // colonnade and two nandis; the coral shelf (0) z 6..32. Bridges: terrace to terrace (2.5), court to forecourt (steps
  // up to 1.0), flats to shelf (0).
  cbox(27, 46, SLAB, 2.5, -36, -14);
  vbox(M.dark, 27, 46, SLAB, 0, -36, -14); vbox(M.granite, 27.6, 45.4, 0, 2.48, -36, -14.6);
  vbox(M.carve, 27, 46, 1.0, 2.3, -14.6, -14);
  vbox(M.pale, 26.9, 34.5, 2.3, 2.5, -14.75, -13.9, 0.04); vbox(M.pale, 37.5, 46.1, 2.3, 2.5, -14.75, -13.9, 0.04);
  vplane(M.floor, 27, 46, -36, -14.75, 2.5);
  for (const x of [27, 45.4]) vbox(M.carve, x, x + 0.6, -0.3, 2.4, -36, -14);
  vbox(M.pale, 26.9, 27.7, 2.35, 2.55, -36.1, -24.1, 0.04); vbox(M.pale, 26.9, 27.7, 2.35, 2.55, -20.4, -14, 0.04); vbox(M.pale, 45.3, 46.1, 2.35, 2.55, -36.1, -14, 0.04);
  sbox(M.granite, 27, 46, 2.5, 6.2, -37, -36); vbox(M.carve, 26.85, 46.15, 5.7, 6.35, -37.15, -35.85, 0.04);
  balustrade(27.4, 33.6, -14.6, -14.3); balustrade(38.4, 45.6, -14.6, -14.3);
  // the bridge between the terraces over the channel
  vbox(M.granite, 24, 27, 1.9, 2.48, -24, -20.5); cbox(24, 27, 1.9, 2.5, -24, -20.5); vplane(M.floor, 24.6, 27, -24, -20.5, 2.5);
  sbox(M.pale, 24, 27, 2.5, 2.8, -24, -23.72, 0.03); sbox(M.pale, 24, 27, 2.5, 2.8, -20.78, -20.5, 0.03);
  vbox(M.dark, 25, 26.2, SEA_Y - 3, 1.9, -23.6, -20.9, 0.1);
  // the shore temple: a tall vimana and a small one, both facing the sea (Mamallapuram's pair), lamp towers before them
  { const yk = vimana(39, -26.5, 2.5, 6.2, 2, 3.4); flagpole(39, yk, -26.5, 1.4, 4); }
  { const yk = vimana(31.5, -29.6, 2.5, 3.6, 1, 2.4); flagpole(31.5, yk, -29.6, 1.1, 1); }
  const eTowers = [lampTower(29.6, -16.6, 2.5, 6.0, 0.62, 0.95), lampTower(44.4, -16.6, 2.5, 6.0, 0.62, 0.95)];
  diyaRow(35.6, -23, 42.4, -23, 2.5, 0.7);
  // lower forecourt
  cbox(27, 46, SLAB, 1.0, -14, 6);
  vbox(M.dark, 27, 46, SLAB, 0, -14, 6); vbox(M.granite, 27.6, 45.4, 0, 0.98, -14, 5.4);
  vbox(M.carve, 27, 46, 0, 0.85, 5.4, 6); vbox(M.pale, 26.9, 46.1, 0.85, 1.0, 5.25, 6.1, 0.03);
  vplane(M.floor, 27, 46, -14, 5.25, 1.0);
  for (const x of [27, 45.4]) vbox(M.carve, x, x + 0.6, -0.3, 0.9, -14, 5.4);
  vbox(M.pale, 26.9, 27.7, 0.85, 1.05, -14, -7.6, 0.03); vbox(M.pale, 26.9, 27.7, 0.85, 1.05, -3.4, 5.4, 0.03); vbox(M.pale, 45.3, 46.1, 0.85, 1.05, -14, 5.4, 0.03);
  stair(34.5, 37.5, -11, 1.0, 6); vbox(M.pale, 34.5, 37.5, 2.3, 2.49, -14.75, -14);     // the stair's head under the terrace edge
  // the causeway from the court: four steps up over the channel
  for (let i = 0; i < 4; i++) sbox(M.granite, 24 + i * 0.75, 24.75 + i * 0.75, SEA_Y - 3, 0.25 * (i + 1), -7.5, -3.5, 0.03);
  for (let i = 0; i < 4; i++) diya(24.37 + i * 0.75, 0.25 * (i + 1), -7.2, 0.9), diya(24.37 + i * 0.75, 0.25 * (i + 1), -3.8, 0.9);
  // nandis on their plinths, facing the shrine; a fire bowl between them
  const nandi = (cx, cz) => {
    sbox(M.pale, cx - 0.85, cx + 0.85, 1.0, 1.45, cz - 1.45, cz + 1.45, 0.04); vbox(M.carve, cx - 0.75, cx + 0.75, 1.45, 1.52, cz - 1.35, cz + 1.35, 0.02);
    const { mesh, cols } = propMesh('#3a3c46', () => {
      const y = 1.52, el = (sx, sy, sz, x, yy, z, rx = 0) => { const g = new THREE.SphereGeometry(1, 16, 12); g.scale(sx, sy, sz); xf(g, x, yy, z, 0, rx); add(M.dark, g); };
      el(0.5, 0.42, 0.95, cx, y + 0.42, cz + 0.1);                       // the recumbent body
      el(0.36, 0.3, 0.32, cx, y + 0.82, cz - 0.45);                      // the hump
      el(0.24, 0.24, 0.34, cx, y + 0.95, cz - 0.95, -0.5);               // the head, raised and turned to the shrine
      el(0.17, 0.12, 0.16, cx, y + 0.86, cz - 1.22);                     // the muzzle
      for (const s of [-1, 1]) {
        rod(M.dark, cx + s * 0.12, y + 1.08, cz - 0.95, cx + s * 0.3, y + 1.32, cz - 0.86, 0.045, 6, 0.02);   // horns
        el(0.12, 0.05, 0.08, cx + s * 0.27, y + 1.0, cz - 0.9);           // ears
        el(0.16, 0.12, 0.42, cx + s * 0.38, y + 0.12, cz - 0.4);          // folded forelegs
        el(0.18, 0.16, 0.3, cx + s * 0.42, y + 0.2, cz + 0.65);           // haunches
      }
      rod(M.dark, cx, y + 0.45, cz + 1.0, cx + 0.32, y + 0.08, cz + 0.95, 0.04, 5);                          // tail
      { const g = new THREE.TorusGeometry(0.2, 0.035, 6, 16); xf(g, cx, y + 0.78, cz - 0.88, 0, 1.1); add(M.gold, g); }   // the bell collar
      cbox(cx - 0.55, cx + 0.55, y, y + 1.15, cz - 1.35, cz + 1.1);
    });
    return prop({ kind: 'custom', x: cx, z: cz, mesh, cols, hp: 160 });
  };
  nandi(33, -5.5); nandi(39, -5.5);
  const eBowl = fireBowl(36, 1.6, 1.0);
  // the coral shelf below the forecourt (0): sand and rock, open to the sea south and east
  cbox(27, 46, SLAB, 0, 6, 36);
  for (let i = 0; i < 3; i++) for (const [x0, x1] of [[39, 43], [28.5, 31.5]]) sbox(M.pale, x0, x1, -0.3, 0.75 - i * 0.25, 6 + i * 0.5, 6.5 + i * 0.5, 0.02);
  const shelfH = (x, z) => { const out = Math.max(27 - x, x - 46, z - 36, 0); return sandH(x, z) - out * 1.1 - out * out * 0.5; };
  sandMesh(25.4, 48, 6, 38, 2, (x, z) => Math.max(-3, shelfH(x, z)));
  vbox(M.dark, 27, 46, SLAB, -0.4, 6, 36);
  // the causeway from the flats to the shelf
  sbox(M.granite, 24, 27, SEA_Y - 3, 0, 11, 14, 0.02); sbox(M.pale, 24, 27, 0, 0.3, 11, 11.25, 0.03); sbox(M.pale, 24, 27, 0, 0.3, 13.75, 14, 0.03);
  scallop(43.2, 11.5, false, 2.4);

  // ---------- rocks in the sea (beyond reach, they break the horizon), and stepping stones in the channels ----------
  for (const [x, z, r, h] of [[54, -24, 2.2, 2.6], [56, 6, 1.6, 2.0], [51, 32, 1.4, 1.6], [60, -8, 3, 3.6], [-8, 52, 2, 2.2], [22, 51, 1.4, 1.6], [-55, 8, 2.6, 3.2], [-53, 30, 1.8, 2.2], [-52, -24, 2.4, 3.4]]) {
    const g = new THREE.IcosahedronGeometry(1, 2); g.deleteAttribute('normal'); g.deleteAttribute('uv'); const m = mergeVertices(g), p = m.attributes.position;
    for (let k = 0; k < p.count; k++) { const a = p.getX(k), b = p.getY(k), c = p.getZ(k), n = 0.8 + vnoise3(a * 2 + x, b * 2, c * 2) * 0.4; p.setXYZ(k, x + a * r * n, SEA_Y - 0.6 + Math.max(-0.2, b) * h * n, z + c * r * n); }
    m.computeVertexNormals(); add(M.rock, m);
  }
  boulder(-15, 24.2, SEA_Y - 1, 1.9, 2.3, 1.4, 13); boulder(-3, 25, SEA_Y - 1, 1.3, 2.0, 1.1, 17);

  // ---------- the jetty and its lighthouse ----------
  const PX0 = 4.5, PX1 = 7.5, PZ1 = 40, LH = [6, 42.6];
  sbox(M.granite, PX0, PX1, SLAB, 0.3, 19.6, PZ1 + 0.2);
  vbox(M.pale, PX0 - 0.08, PX1 + 0.08, 0.15, 0.32, 19.6, PZ1, 0.04);
  for (let z = 21.5; z < PZ1; z += 3.2) for (const x of [PX0 - 0.15, PX1 + 0.15]) vbox(M.dark, x - 0.35, x + 0.35, SEA_Y - 3, 0.1, z - 0.5, z + 0.5, 0.1);
  const jTorches = [];
  for (let z = 21.2, k = 0; z < PZ1 - 0.5; z += 2.4, k++) for (const x of [PX0 + 0.22, PX1 - 0.22]) {
    if (z > 31 && z < 35) continue;                                   // the pavilion stands here
    if (k % 2) { rod(M.wood, x, 0.32, z, x, 1.75, z, 0.05, 6, 0.04); lathe(M.gold, [[0.03, 0], [0.1, 0.05], [0.13, 0.16], [0.1, 0.18]], x, 1.72, z, 8); cbox(x - 0.1, x + 0.1, 0.3, 1.9, z - 0.1, z + 0.1); jTorches.push(fire(x, 1.9, z, 1.0, 'torch')); }
    else { sbox(M.dark, x - 0.16, x + 0.16, 0.3, 0.75, z - 0.16, z + 0.16, 0.06); diya(x, 0.75, z, 0.9); }
  }
  // the pavilion halfway out, where the tide flats come up onto the jetty: four pillars, a flat roof, a little parapet
  for (const [x, z] of [[4.85, 31.6], [7.15, 31.6], [4.85, 34.4], [7.15, 34.4]]) {
    const g = new THREE.CylinderGeometry(0.15, 0.18, 2.8, 8); g.rotateY(PI / 8); g.translate(x, 1.7, z); add(M.carve, g);
    lathe(M.pale, [[0.14, 0], [0.3, 0.1], [0.32, 0.2], [0.22, 0.28]], x, 2.82, z, 8); cbox(x - 0.18, x + 0.18, 0.3, 3.1, z - 0.18, z + 0.18);
  }
  sbox(M.carve, 4.2, 7.8, 3.1, 3.4, 31.1, 34.9, 0.04); vbox(M.pale, 4.1, 7.9, 3.38, 3.46, 31.0, 35.0, 0.03);
  parapetRow(6, 33, 3.46, 1.8, 0.2); kalasha(6, 3.46, 33, 0.5);
  diyaRow(4.9, 33, 7.1, 33, 0.32, 0.55);
  // the round lighthouse platform at its end
  cdisc(LH[0], LH[1], SLAB, 0.3, 2.9, 0.12);
  lathe(M.granite, [[2.9, SLAB], [3.0, -0.3], [2.95, 0.3], [0.001, 0.3]], LH[0], 0, LH[1], 40);
  lathe(M.pale, [[3.02, 0.12], [3.05, 0.32], [2.9, 0.33], [2.9, 0.12]], LH[0], 0, LH[1], 40);
  const lhFire = lampTower(LH[0], LH[1] + 0.4, 0.3, 8.4, 0.85, 1.25);
  flagpole(LH[0] + 0.7, 0.3 + 8.4, LH[1] + 0.4, 1.4, 1);

  // ---------- destructible props: where the fights happen and as cover ----------
  // palms (coconut and the slimmer areca), leaning away from walls; burn and topple
  const palm = (x, y, z, s, yaw) => prop({ kind: 'tree', variant: 'palm', x, y, z, s, yaw });
  for (const [x, z, s] of [[-22.5, -28.3, 1.0], [-17.5, -28.9, 1.12], [21.6, -28.6, 1.04], [17.0, -29.0, 0.94], [-6.8, -29.0, 0.88], [7.6, -28.8, 1.0]]) palm(x, 2.5, z, s, -PI / 2 + (R() - 0.5) * 1.0);
  for (const [x, z, s, yaw] of [[-14.5, 18.6, 0.95, 2.6], [12, 19, 1.05, 0.5],
    [-44, -15.6, 1.1, 0.3], [-36.5, -15.8, 0.9, -0.4], [-44, -4.5, 1.05, 0.2], [-34.5, 10.5, 0.92, 1.6], [-44, 13, 1.15, 0.1], [-25.6, 13.5, 0.98, 3.0], [-35, 23.8, 1.0, -1.2], [-29.6, -9.2, 0.86, 2.2],
    [-17, 32, 0.95, -1.6],
    [45, 8.6, 1.1, 3.1], [28.4, 27.6, 1.0, 0.3], [38.8, 28.6, 1.12, -1.4], [32, 16.2, 0.9, 1.1]]) palm(x, x > -19 && x < -12 && z > 30 ? -0.4 : 0, z, s, yaw);
  palm(44.6, 2.5, -33.2, 1.05, 2.2); palm(28.6, 2.5, -33.6, 0.95, -0.4);
  // the headland top (5.0): a small shrine to the sea, palms, a lamp, offerings; diyas along the terrace's back wall
  palm(-44.5, 5, -35, 1.1, 0.6); palm(-27.5, 5, -34.6, 0.95, 2.6); palm(-33, 5, -29, 1.0, -2.2);
  prop({ kind: 'shrine', x: -39.5, y: 5, z: -32, s: 1.0 });
  diyaRow(-22.5, -35.7, -2, -35.7, 2.5, 1.4); diyaRow(2, -35.7, 22.5, -35.7, 2.5, 1.4);
  // granite pillars of the second temple's colonnade
  for (const x of [29, 43]) for (const z of [-10, -4, 2]) prop({ kind: 'pillar', x, y: 1.0, z, s: 1.0 });
  // stone lamp posts, each with a torch flame (it goes out when the post breaks)
  const lampPosts = [];
  for (const [x, y, z] of [[-12.5, 0, -1.5], [12.5, 0, -1.5], [3.7, 0, 19.1], [9.4, 0, 18.2], [-30.5, 5, -27.6], [-34.2, 0, -11.2], [-28.8, 0, -11.2], [-39.4, 0, 25.2], [31.5, 1.0, 4.4], [40.5, 1.0, 4.4]]) {
    const p = prop({ kind: 'lamp', x, y, z, s: 1.1 }); lampPosts.push([p, fire(x, y + 3.08 * 1.1, z, 0.85, 'torch')]);
  }
  // seated devas flanking the great vimana, a torana at the head of the east stair, small samadhi shrines
  prop({ kind: 'statue', x: 36, y: 2.5, z: -20.4, s: 1.0 }); prop({ kind: 'statue', x: 42, y: 2.5, z: -20.4, s: 1.0 });
  prop({ kind: 'arch', x: 36, y: 2.5, z: -15.3, s: 1.0 });
  prop({ kind: 'shrine', x: -14.6, y: -0.4, z: 34.4, s: 0.62 }); prop({ kind: 'shrine', x: 40, y: 0, z: 23, s: 0.9 });
  // boats drawn up, net racks, fish stalls
  boatProp(-31, 13.5, false, 6.2, 1.8, true); boatProp(-39.5, 15.5, true, 5.8, 1.7, false); boatProp(-27, 21.6, true, 6.4, 1.9, true); boatProp(-42, 21.4, false, 5.4, 1.6, false);
  boatProp(34, 30.4, true, 6.0, 1.8, false);
  netRack(-35.5, 1.6, true, 5.2); netRack(-28.4, 6.2, false, 5.0); netRack(-40.5, 9.6, true, 4.6);
  prop({ kind: 'stall', x: -36, y: 0, z: -14.2, yaw: 0 }); prop({ kind: 'stall', x: -30.6, y: 0, z: 18.6, yaw: PI / 2 });
  // coral heads and sea rocks on the shelf
  coralProp(31, 12, 1.0, 61); coralProp(40.5, 15.8, 1.1, 67); coralProp(34.5, 22, 0.9, 71); coralProp(43.2, 27.2, 1.05, 73);
  for (const [x, z, s] of [[29.6, 19.2, 1.15], [38, 9.6, 1.0], [44, 20.4, 1.2], [-22, 33.4, 0.9]]) prop({ kind: 'rock', x, y: x < -19 ? BAR_Y : 0, z, s, yaw: x * 0.7 });
  // fishermen's pots and chests, offering urns at the shrines
  const POTS = [
    [0, -19.6, -11.2], [1, -18.9, -10.6], [2, -21.6, -11.0], [0, 19.6, -11.2], [2, 21.5, -10.9], [1, 18.9, -10.5],
    [1, -6.8, 13.2], [2, -11.7, 13.8], [0, -12.4, 9.6], [1, 13.3, 9.4], [2, 16.6, 11.6], [1, 3.2, 17.4], [2, 8.4, 19.0],
    [0, -9.0, -1.0], [0, 9.0, -1.2], [3, -2.3, -12.1], [3, 2.3, -12.1],
    [1, -33, -3.2, 0.75], [1, -29, -1.2, 0.75], [2, -30.5, -5, 0.75], [2, -37.5, 4.5], [1, -41.5, -5.5], [3, -26, 9.6], [1, -33.2, 18], [2, -25.6, -2],
    [0, 30.6, -22, 2.5], [0, 44.6, -22.2, 2.5], [0, 33.4, -17.6, 2.5], [0, 45, -31, 2.5], [1, 45, -12.6, 1.0], [0, 28.2, 4.6, 1.0], [2, 44.8, 4.6, 1.0],
    [2, 5.9, 27.2, 0.3, 0], [3, 4.3, 41.6, 0.3, 0.4], [1, 36.5, 13], [2, 30.4, 25],
    [0, -37, -29.6, 5], [0, -42, -29.6, 5], [1, -26.5, -31.5, 5], [0, -14, -33.5, 2.5], [0, 14, -33.5, 2.5], [3, -1.5, -33.2, 2.5],
  ];
  for (const [t, x, z, y = 0, yaw = x * 1.3] of POTS) prop(t === 0 ? { kind: 'urn', x, y, z } : t === 1 ? { kind: 'jar', x, y, z } : { kind: 'crate', x, y, z, s: t === 3 ? 1.2 : 0.95, yaw });

  // ---------- palms out of reach: curved instanced trunks and frond crowns on a far headland across the water ----------
  rockMass(-64, -52, SLAB, 6.5, -40, -30, 9.1, false); rockMass(-62, -51, SLAB, 4.2, -30, -21, 9.7, false); rockMass(-60, -52, SLAB, 2.2, -21, -14, 10.3, false);
  {
    const spots = [[-60, 6.5, -36, 1.2], [-56, 6.5, -33, 1.0], [-53.5, 6.5, -37.5, 1.25], [-58, 4.2, -26, 0.95], [-54, 4.2, -23.5, 1.1], [-61, 4.2, -28.5, 1.05], [-56, 2.2, -18, 0.9], [-53, 2.2, -16, 1.0]];
    const trunk = (() => {
      const N = 10, S = 7, pos = [], idx = [];
      for (let i = 0; i <= N; i++) { const t = i / N, r = 0.2 - t * 0.07 + (i % 2 ? 0.012 : 0), bx = 1.1 * t * t; for (let j = 0; j <= S; j++) { const a = j / S * TAU; pos.push(bx + Math.cos(a) * r, t * 7, Math.sin(a) * r); } }
      for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
    })();
    const crown = (() => {
      const parts = [];
      for (let k = 0; k < 11; k++) {
        const a = k / 11 * TAU + (k % 2) * 0.2, L = 2.6 + (k % 3) * 0.4, N = 6, pos = [], uv = [], idx = [];
        for (let i = 0; i <= N; i++) { const t = i / N, r = t * L, y = 0.5 * t - 1.4 * t * t; for (const s of [-1, 1]) { const w = 0.42 * s; pos.push(Math.cos(a) * r - Math.sin(a) * w * (0.3 + t), y + (s < 0 ? 0 : 0.05), Math.sin(a) * r + Math.cos(a) * w * (0.3 + t)); uv.push(s < 0 ? 0 : 1, t); } if (i) { const b = (i - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); parts.push(g.toNonIndexed());
      }
      return mergeGeometries(parts);
    })();
    const barkMat = new THREE.MeshStandardMaterial({ map: T.rock.map, color: C('#b8a088'), roughness: 1 });
    const tIM = new THREE.InstancedMesh(trunk, barkMat, spots.length), cIM = new THREE.InstancedMesh(crown, frondMat, spots.length);
    spots.forEach(([x, y, z, s], i) => {
      const ry = R() * TAU; _o.position.set(x, y, z); _o.rotation.set(0, ry, 0); _o.scale.setScalar(s); _o.updateMatrix(); tIM.setMatrixAt(i, _o.matrix);
      _o.position.set(x + Math.cos(-ry) * 1.1 * s, y + 7 * s, z + Math.sin(-ry) * 1.1 * s); _o.rotation.set(0, R() * TAU, 0); _o.updateMatrix(); cIM.setMatrixAt(i, _o.matrix);
    });
    for (const im of [tIM, cIM]) { im.castShadow = im.receiveShadow = true; root.add(im); }
  }

  // ---------- merge the static buckets ----------
  for (const [mat, list] of buckets) {
    const g = mergeGeometries(list);
    if (!g) throw new Error('arena-samudra: merge failed for a material bucket');
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = !noShadow.has(mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    root.add(mesh);
  }
  buckets.clear();
  { const g = mergeGeometries(flagGeos); const m = new THREE.Mesh(g, flagMat); m.receiveShadow = true; m.castShadow = true; m.frustumCulled = false; root.add(m); }

  // ---------- flames: every fire and every diya is one flames.js flame (two draw calls, steady at any distance) ----------
  // arena.flames lists the real fires and one record per 4 m cluster of diyas; a record's k (0..1.5, and an optional lean
  // lx, lz) is what is drawn, so wrath may write it. A lamp post's flame goes out (k 0) while its post is broken.
  const F = createFlames(scene, { max: 1600 });
  const flameRecs = [], recIdx = [], recLast = [];
  const rec = (x, y, z, r, kind, idx) => { flameRecs.push({ x, y, z, r, kind, k: 1, lx: 0, lz: 0 }); recIdx.push(idx); recLast.push(''); return flameRecs.length - 1; };
  const fireF = fires.map(([x, y, z, size, kind]) => F.add({ x, y, z, size, kind }));
  const fireRec = fires.map(([x, y, z, size, kind], j) => rec(x, y, z, F.sources[fireF[j]].r, kind, [fireF[j]]));
  {
    const n = diyas.length / 4, cells = new Map();
    const bowlGeo = new THREE.LatheGeometry([[0.001, 0], [0.05, 0], [0.078, 0.04], [0.05, 0.03], [0.001, 0.028]].map(([r, h]) => new THREE.Vector2(r, h)), 6);
    const bowls = new THREE.InstancedMesh(bowlGeo, new THREE.MeshStandardMaterial({ map: T.clay.map, color: C('#d08a60'), roughness: 0.8, emissive: C('#5a2008'), emissiveIntensity: 0.6 }), n);
    for (let i = 0; i < n; i++) {
      const x = diyas[i * 4], y = diyas[i * 4 + 1], z = diyas[i * 4 + 2], s = diyas[i * 4 + 3];
      _o.position.set(x, y, z); _o.rotation.set(0, R() * TAU, 0); _o.scale.setScalar(s); _o.updateMatrix(); bowls.setMatrixAt(i, _o.matrix);
      const fi = F.add({ x, y: y + 0.03 * s, z, size: s, kind: 'diya' }), key = Math.floor(x / 4) + ',' + Math.floor(y / 4) + ',' + Math.floor(z / 4);
      let c = cells.get(key); if (!c) cells.set(key, c = []); c.push([fi, x, y, z]);
    }
    for (const c of cells.values()) {
      const mx = c.reduce((t, q) => t + q[1], 0) / c.length, my = c.reduce((t, q) => t + q[2], 0) / c.length, mz = c.reduce((t, q) => t + q[3], 0) / c.length;
      rec(mx, my + 0.05, mz, 0.1 + Math.max(...c.map((q) => Math.hypot(q[1] - mx, q[3] - mz))), 'diya', c.map((q) => q[0]));
    }
    bowls.receiveShadow = true; bowls.frustumCulled = false;
    root.add(bowls);
  }
  // the props: built-in kinds drawn by destruct.js in this shore's palette (grey granite, teak, palm green, brass, clay)
  const STYLE = { stone: '#a9a7a4', stone2: '#8d8b90', wood: '#86603e', bark: '#7d6650', leaf: '#4c7a3c', metal: '#c4a050', clay: '#b86a4c', cloth: '#2c5c9e' };
  const D = createDestruct(root, { colliders, killY: KILL_Y }, { style: STYLE, flames: F });
  for (const sp of propSpecs) sp._p = D.add(sp);
  const lampRec = lampPosts.map(([sp, j]) => [sp._p, fireRec[j]]);

  // ---------- water: the flats (tide), the tide pools, the deep sea ----------
  // milk: pale, a little translucent, glowing faintly from within; mirror on the flats, sky reflection elsewhere
  const waterU = (alpha) => ({ ...SKY, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: U.uTime, uLevel: U.uLevel, uAlpha: { value: alpha },
    uMilk: { value: C('#cfd8e6') }, uDeep: { value: C('#7f8fae') }, uMoonCol: { value: C('#e8eeff') }, uPools: { value: POOLS.map(([x0, x1, z0, z1]) => new THREE.Vector4(x0, x1, z0, z1)) },
    tRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uRefl: { value: 0 } });
  const waterV = (tide) => `varying vec3 vW;
uniform float uLevel;
${FOG_V}
void main(){ vec4 w = modelMatrix * vec4(position, 1.); ${tide ? 'w.y += uLevel;' : ''} vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
  const waterF = (tide) => `uniform float uTime, uAlpha, uRefl, uLevel;
uniform sampler2D tRefl;
uniform mat4 uReflMat;
uniform vec3 uMilk, uDeep, uMoonCol;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}${SAND_GLSL}${FOG_F}
float hgt(vec2 p){ return vnoise(p * 1.3 + uTime * vec2(.21, .16)) + .55 * vnoise(p * 2.9 - uTime * vec2(.23, .31)) + .3 * vnoise(p * 6.7 + uTime * vec2(.45, -.3)); }
void main(){
  vec2 p = vW.xz;
  float e = .05, h0 = hgt(p), hx = hgt(p + vec2(e, 0.)), hz = hgt(p + vec2(0., e));
  vec3 n = normalize(vec3((h0 - hx) / e * .05, 1., (h0 - hz) / e * .05));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .03 + .97 * pow(1. - max(dot(n, V), 0.), 5.);
  float depth = 1.;
  ${tide ? 'depth = uLevel - sandH(p) + (h0 - .9) * .012;' : ''}
  if (depth <= 0.) discard;
  float lit = .55 + .45 * max(dot(n, normalize(uSunDir)), 0.);
  vec3 base = mix(uDeep, uMilk, smoothstep(0., .25, depth) * .25 + .75) * lit * .5;      // even milk: depth over the rippled sand barely shows
  base += uMilk * .08;                                                           // the ocean of milk glows a little of itself
  vec3 rc = skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z)));
  if (uRefl > .001) { vec4 q = uReflMat * vec4(vW, 1.); rc = mix(rc, texture2D(tRefl, q.xy / q.w + n.xz * .12).rgb, uRefl); }      // quality.js blends uRefl 0..1
  vec3 c = mix(base, rc, clamp(fr * .75 + .06 + uRefl * .22, 0., 1.));
  c += uMoonCol * pow(max(dot(Rf, uSunDir), 0.), 220.) * 1.8;
  float a = uAlpha;
  ${tide ? `a *= smoothstep(0., .025, depth);
  float lap = vnoise(p * 3. + vec2(uTime * .4, -uTime * .3)) * .6 + vnoise(p * 9. - uTime * .7) * .4;
  // a soft, wide tide line (a narrow hard one read as white blotches on dark sand around the fighters' feet)
  float foam = (1. - smoothstep(0., .07 + lap * .05, depth)) * smoothstep(.15, .75, lap) * .55;
  c = mix(c, vec3(.92, .95, 1.) * .75, foam); a = max(a, foam * .7);` : ''}
  gl_FragColor = vec4(c, mix(a, 1., fr * .6));
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`;
  const waterMat = (alpha, tide) => new THREE.ShaderMaterial({ uniforms: waterU(alpha), vertexShader: waterV(tide), fragmentShader: waterF(tide), transparent: true, depthWrite: false, fog: true });
  const flatsMat = waterMat(0.72, true), poolMat = waterMat(0.6, false);
  Object.assign(flatsMat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });     // where its plane meets the sand (alpha 0 there) the water wins the depth tie instead of fighting it
  // the tide's water over the sand: the flats, the west beach and the coral shelf (the shader draws it only where the
  // level stands over the sand, so one plane per area is enough)
  const TIDE_AREAS = [[-24, 24, 0, 20], [-46, -24, 0, 26], [27, 46, 6, 36]];
  const flatsMesh = (() => {
    const g = mergeGeometries(TIDE_AREAS.map(([x0, x1, z0, z1]) => { const q = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1); q.rotateX(-PI / 2); q.translate((x0 + x1) / 2, 0, (z0 + z1) / 2); return q; }));
    const m = new THREE.Mesh(g, flatsMat); m.renderOrder = 1; m.frustumCulled = false; root.add(m); return m;
  })();
  {
    const parts = POOLS.map(([x0, x1, z0, z1]) => { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, -0.08, (z0 + z1) / 2); return g; });
    const m = new THREE.Mesh(mergeGeometries(parts), poolMat); m.renderOrder = 1; root.add(m);
  }
  // the deep sea: a wide disc of milk under the moon; a glitter path, long swells, the far sea fading into the haze.
  // It rises and falls with the tide (seaLevel), covering the tide flats at high water.
  const LAND = [[-24, 24.6, -37, 20.6], [-46, -24, -17, 26], [-46, -24, -37, -17], [-38.5, -32.5, 26, 28.6], [27, 46, -37, 36], [24, 27, -24, -20.5], [24, 27, -7.5, -3.5], [24, 27, 11, 14], [4.5, 7.5, 19.6, 40.2], [-40, 2, 28.6, 38.5], [-19, -12, 30, 36.5], [-62, -50, -40, -16]];
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uMilk: { value: C('#d4dcec') }, uDeep: { value: C('#6a7aa0') }, uMoonCol: { value: C('#f0f4ff') }, uLand: { value: LAND.map(([x0, x1, z0, z1]) => new THREE.Vector4((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2)) } }, fog: false,
    defines: { LAND_N: LAND.length },
    vertexShader: 'varying vec3 vW;\nvoid main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uMilk, uDeep, uMoonCol;
uniform vec4 uLand[LAND_N];
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
float swell(vec2 p){ return sin(p.y * .35 + p.x * .08 - uTime * .9) * .5 + sin(p.y * .9 - p.x * .3 - uTime * 1.6) * .25 + vnoise(p * .8 + uTime * vec2(.1, .25)) * .5 + vnoise(p * 2.7 - uTime * .4) * .2; }
void main(){
  vec2 p = vW.xz; float dist = length(p - cameraPosition.xz);
  float e = .12, h0 = swell(p), hx = swell(p + vec2(e, 0.)), hz = swell(p + vec2(0., e));
  float k = .16 * (1. - smoothstep(30., 260., dist));
  vec3 n = normalize(vec3((h0 - hx) / e * k, 1., (h0 - hz) / e * k));
  vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, n);
  float fr = .03 + .97 * pow(1. - max(dot(n, V), 0.), 5.);
  float lit = .5 + .5 * max(dot(n, normalize(uSunDir)), 0.);
  vec3 c = mix(uDeep, uMilk, .55 + .3 * smoothstep(-.4, .8, h0)) * lit * .62 + uMilk * .16;      // milk: pale and glowing of itself, not a grey sea
  c = mix(c, skyCol(normalize(vec3(Rf.x, abs(Rf.y), Rf.z))), fr * .8);
  float g = pow(max(dot(Rf, uSunDir), 0.), 90.), sp = vnoise(p * 4. + uTime * vec2(.6, 1.1));
  c += uMoonCol * (g * 1.6 * smoothstep(.35, .8, sp) + pow(max(dot(Rf, uSunDir), 0.), 12.) * .08);
  // foam where the swell breaks on the sea walls, the jetty, the beach and over the tide flats when the sea covers them
  // (distance to the nearest land rect, and to the lighthouse platform)
  float sh = max(length(p - vec2(6., 42.6)) - 3.05, 0.);
  for (int i = 0; i < LAND_N; i++) { vec2 q = abs(p - uLand[i].xy) - uLand[i].zw; sh = min(sh, length(max(q, 0.))); }
  float wave = sin(sh * 2.4 - uTime * 1.8 + vnoise(p * .5) * 3.) * .5 + .5;
  float foam = (1. - smoothstep(0., 2.6, sh)) * smoothstep(.45, .9, wave * .7 + vnoise(p * 3. - uTime * .5) * .5) + (1. - smoothstep(0., .5, sh)) * .22;      // over the drowned tide flats: a light lace, not a white sheet
  c = mix(c, vec3(.88, .92, 1.) * .75, clamp(foam, 0., 1.) * (1. - step(400., dist)));
  c = mix(c, horizonCol(-V) * .95, smoothstep(90., 470., dist));
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const seaMesh = (() => { const g = new THREE.CircleGeometry(520, 64); g.rotateX(-PI / 2); const m = new THREE.Mesh(g, seaMat); m.position.y = SEA_Y; m.renderOrder = -1; root.add(m); return m; })();

  // ---------- sky: indigo night, the great moon with its seas, a halo, stars and moonlit cloud ----------
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uTime: U.uTime, uMoonCol: { value: C('#fff6e4') } }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform float uTime;
uniform vec3 uMoonCol;
varying vec3 vDir;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vDir); vec3 c = skyCol(d);
  float s = dot(d, uSunDir);
  // the moon: about 7 degrees across, maria from noise in its own disc coordinates, a soft limb
  vec3 mx = normalize(cross(vec3(0., 1., 0.), uSunDir)), my = cross(uSunDir, mx);
  vec2 q = vec2(dot(d, mx), dot(d, my)) / .062; float r = length(q);
  if (s > 0. && r < 1.) {
    float mar = fbm(q * 2.2 + 3.) * .7 + fbm(q * 7.) * .3;
    float lum = mix(1., .62, smoothstep(.45, .62, mar)) * (1. - .22 * pow(r, 3.));
    float crater = smoothstep(.04, 0., abs(length(q - vec2(-.35, -.45)) - .1)) * .25;
    c = mix(c, uMoonCol * (lum + crater) * 1.7, smoothstep(1., .97, r));
  }
  c += uGlow * .5 * exp(-max(r - 1., 0.) * 1.4) * step(0., s) * smoothstep(1., 1.06, r);
  vec2 hd = normalize(d.xz + vec2(1e-5)); float e = d.y;
  float band = smoothstep(-.01, .06, e) * smoothstep(.55, .1, e);
  float n = fbm3(vec3(hd * 2.6, e * 18.) + vec3(uTime * .003, 0., 0.)), n2 = fbm3(vec3(hd * 8., e * 50. + 3.) - vec3(0., 0., uTime * .005));
  float cl = smoothstep(.52, .76, n * .7 + n2 * .42) * band;
  float lit = pow(max(dot(d, uSunDir), 0.), 4.);
  vec3 cc = mix(vec3(.07, .1, .2), vec3(.62, .68, .82), lit * .9 + .08);
  float moonBehind = smoothstep(1.4, 1., r);
  c = mix(c, cc + uMoonCol * moonBehind * .25, cl * .8);
  vec3 p = d * 190.; vec3 ip = floor(p); float h = hash13(ip);
  float st = step(.9965, h) * smoothstep(.06, .4, e) * (1. - cl) * (1. - smoothstep(4., 1.2, r));
  float dd = length(fract(p) - .5);
  c += vec3(.92, .95, 1.) * st * smoothstep(.32, 0., dd) * (.55 + .45 * sin(uTime * 2.3 + h * 60.)) * 1.8;
  // the river of stars across the zenith
  float mw = smoothstep(.3, 0., abs(dot(d, normalize(vec3(.6, .2, -.77))))) * smoothstep(.1, .5, e);
  c += vec3(.1, .12, .2) * mw * fbm(hd * 14. + e * 9.) * .7;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  sky.onBeforeRender = (r, s, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); };
  root.add(sky);

  // ---------- far land to the north and west, and Mount Mandara with Vasuki in the sea to the south-east ----------
  const farMat = (rock, fade) => new THREE.ShaderMaterial({
    uniforms: { ...SKY, uRock: { value: C(rock) }, uFade: { value: fade } }, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying vec3 vW;\nvarying float vH;\nvoid main(){ vH = uv.y; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uRock;
uniform float uFade;
varying vec3 vW;
varying float vH;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vW - cameraPosition);
  float az = atan(vW.z, vW.x), streak = vnoise(vec2(az * 140., vW.y * .05)) * .6 + vnoise(vec2(az * 420., vW.y * .15)) * .4;
  vec3 c = uRock * (.75 + .5 * streak);
  c = mix(c, horizonCol(d), clamp(uFade + (1. - vH) * .45, 0., 1.));
  c += uGlow * .06 * vH;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  [[230, 46, '#0d1430', 0.25, 1.7], [330, 80, '#18234a', 0.5, 3.1]].forEach(([rad, hmax, rock, fade, seed]) => {
    const N = 220, pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const ang = i / N * TAU, ca = Math.cos(ang), sn = Math.sin(ang);
      let h = Math.pow(vnoise3(ca * 2.2 + seed, sn * 2.2, seed), 1.5) * 0.9 + vnoise3(ca * 7, sn * 7, seed) * 0.25 + Math.abs(vnoise3(ca * 13 + seed, sn * 13, 1) - 0.5) * 0.2;
      h *= sstep(0.15, -0.5, sn) + sstep(-0.3, -0.9, ca) * 0.6;                       // land lies north and west; open sea south and east
      const y = SEA_Y - 2 + h * hmax, r = rad * (0.96 + vnoise3(ca * 3, sn * 3, seed + 5) * 0.08);
      pos.push(ca * r, SEA_Y - 6, sn * r, ca * r, y, sn * r); uv.push(i / N, 0, i / N, 1);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, farMat(rock, fade)); m.frustumCulled = false; root.add(m);
  });
  // Mandara: a tall rounded mountain standing in the sea; Vasuki coiled round it four times, his two ends
  // trailing away across the water toward the devas on one side and the asuras on the other
  const mandaraMat = new THREE.ShaderMaterial({
    uniforms: { ...SKY, uRock: { value: C('#1a2038') }, uSnake: { value: C('#2c4038') } }, fog: false,
    vertexShader: 'attribute float aSnake;\nvarying vec3 vW;\nvarying vec3 vN;\nvarying float vS;\nvoid main(){ vS = aSnake; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uRock, uSnake;
varying vec3 vW;
varying vec3 vN;
varying float vS;
${NOISE_GLSL}${SKY_GLSL}
void main(){
  vec3 d = normalize(vW - cameraPosition), n = normalize(vN);
  float rim = pow(1. - max(dot(n, -d), 0.), 3.), ml = max(dot(n, normalize(uSunDir)), 0.);
  float scale = vS * smoothstep(.3, .7, vnoise(vec2(atan(vW.z - 250., vW.x - 170.) * 60., vW.y * 1.1)));
  vec3 c = mix(uRock * (.7 + .6 * vnoise(vW.xy * .08)), uSnake * (1. + scale * .5), vS);
  c += uGlow * (ml * .35 + rim * .25);
  c = mix(c, horizonCol(d), .42);
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  {
    const MX = 170, MZ = 250, MH = 150, MR = 34;
    const prof = (t) => MR * (1 - Math.pow(t, 1.6) * 0.82) * (t > 0.92 ? Math.sqrt(Math.max(0, (1 - t) / 0.08)) * 0.5 + 0.5 * (1 - t) / 0.08 : 1);
    const N = 30, S = 32, pos = [], idx = [], sn = [];
    for (let i = 0; i <= N; i++) { const t = i / N; for (let j = 0; j <= S; j++) { const a = j / S * TAU, r = prof(t) * (0.9 + vnoise3(Math.cos(a) * 2, t * 6, Math.sin(a) * 2) * 0.2); pos.push(MX + Math.cos(a) * r, SEA_Y - 4 + t * MH, MZ + Math.sin(a) * r); sn.push(0); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('aSnake', new THREE.Float32BufferAttribute(sn, 1)); mg.setIndex(idx); mg.computeVertexNormals();
    // Vasuki: a tube along a helix round the mountain, its ends running out over the sea
    const pts = [];
    for (let k = -14; k <= 0; k++) pts.push(new THREE.Vector3(MX - 160 + (k + 14) * 7.4, SEA_Y + 2.5 + Math.sin(k * 0.9) * 1.2, MZ - 30 - k * 1.6));
    const turns = 4, H0 = 18, H1 = 108;
    for (let k = 0; k <= 160; k++) { const t = k / 160, a = PI + t * turns * TAU, y = H0 + (H1 - H0) * t, r = prof((y - SEA_Y + 4) / MH) + 5.5; pts.push(new THREE.Vector3(MX + Math.cos(a) * r, SEA_Y + y, MZ + Math.sin(a) * r)); }
    const last = pts[pts.length - 1];
    for (let k = 1; k <= 16; k++) pts.push(new THREE.Vector3(last.x + k * 7.5, Math.max(SEA_Y + 2.5, last.y - k * 9), last.z - k * 4));
    const curve = new THREE.CatmullRomCurve3(pts);
    const tg = new THREE.TubeGeometry(curve, 420, 4.2, 8, false); tg.deleteAttribute('uv');
    tg.setAttribute('aSnake', new THREE.Float32BufferAttribute(new Float32Array(tg.attributes.position.count).fill(1), 1));
    // his raised hood at the far end (the devas hold the tail, the asuras the head: the head rises from the sea)
    const hood = new THREE.SphereGeometry(1, 14, 10); hood.scale(11, 14, 4); hood.translate(last.x + 128, SEA_Y + 12, last.z - 66); hood.deleteAttribute('uv');
    hood.setAttribute('aSnake', new THREE.Float32BufferAttribute(new Float32Array(hood.attributes.position.count).fill(1), 1));
    const neck = new THREE.CylinderGeometry(3.6, 4.2, 16, 8); neck.translate(last.x + 126, SEA_Y + 4, last.z - 64); neck.deleteAttribute('uv');
    neck.setAttribute('aSnake', new THREE.Float32BufferAttribute(new Float32Array(neck.attributes.position.count).fill(1), 1));
    const m = new THREE.Mesh(mergeGeometries([mg.toNonIndexed(), tg.toNonIndexed(), hood.toNonIndexed(), neck.toNonIndexed()]), mandaraMat); m.frustumCulled = false; root.add(m);
  }

  // ---------- low cloud over the sea (billboards, drifting, moonlit) ----------
  {
    const n = 34, g = new THREE.PlaneGeometry(1, 1), im = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { ...SKY, uTime: U.uTime }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
void main(){ vUv = uv; vec3 c = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float s = length(instanceMatrix[0].xyz);
  vSeed = fract(c.x * .137 + c.z * .071);
  c.x += sin(uTime * .02 + vSeed * 20.) * 8.; c.z += cos(uTime * .018 + vSeed * 13.) * 5.;
  vW = c; vec4 mv = viewMatrix * vec4(c, 1.); mv.xy += position.xy * vec2(s, s * .32); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv;
varying float vSeed;
varying vec3 vW;
${NOISE_GLSL}${SKY_GLSL}
void main(){ vec2 p = vUv - .5; float r = length(p * vec2(1., 1.3)) * 2.;
  float n = fbm(vUv * 3. + vSeed * 17.);
  float a = smoothstep(1., .2, r + (n - .5) * .8) * .5;
  if (a < .01) discard;
  vec3 V = normalize(vW - cameraPosition);
  float lit = pow(max(dot(V, uSunDir), 0.), 3.);
  vec3 c = mix(vec3(.08, .11, .22), vec3(.55, .62, .8), clamp(vUv.y * .5 + lit * .7, 0., 1.));
  gl_FragColor = vec4(c, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    }), n);
    for (let i = 0; i < n; i++) {
      const ang = -0.6 + R() * 3.6, d = 90 + R() * 160, s = 40 + R() * 60;
      _o.position.set(Math.cos(ang) * d, 8 + R() * 30, Math.sin(ang) * d); _o.rotation.set(0, 0, 0); _o.scale.setScalar(s); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix);
    }
    im.frustumCulled = false; im.renderOrder = 3; root.add(im);
  }

  // ---------- sea-foam motes drifting in off the water (all motion in the shader) ----------
  {
    const N = 520, pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * 4), corner = new Float32Array(N * 4 * 2), idx = [];
    for (let i = 0; i < N; i++) {
      const s = [R(), R(), R(), R()];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([cx, cy], k) => { const v = i * 4 + k; corner[v * 2] = cx; corner[v * 2 + 1] = cy; seed.set(s, v * 4); });
      const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uMin: { value: new THREE.Vector3(-30, -1, -32) }, uSize: { value: new THREE.Vector3(62, 9, 70) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 aSeed;
attribute vec2 aCorner;
uniform float uTime;
uniform vec3 uMin, uSize;
varying vec2 vC;
varying float vA;
void main(){
  float t = uTime, ph = aSeed.w * 6.2831;
  vec3 p = aSeed.xyz * uSize + vec3(t * .5 + sin(t * .4 + ph) * 1.2, t * (.12 + aSeed.w * .1) + sin(t * .9 + ph * 2.) * .25, -t * 1.1 + cos(t * .3 + ph) * 1.);
  p = uMin + mod(p, uSize);
  float life = fract(t * .07 + aSeed.w);
  vA = smoothstep(0., .15, life) * smoothstep(1., .7, life) * smoothstep(-1., .5, p.y);
  vC = aCorner;
  vec4 mv = viewMatrix * vec4(p, 1.); mv.xy += aCorner * (.035 + aSeed.x * .03);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `varying vec2 vC;
varying float vA;
void main(){ float r = dot(vC, vC); if (r > 1.) discard; gl_FragColor = vec4(vec3(.75, .85, 1.) * (1. - r) * vA * .9, 1.); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 4; root.add(m);
  }

  // ---------- lights (8 point lights at most: another module adds its own) ----------
  const sun = new THREE.DirectionalLight(C('#b4c6ff'), 1.9);           // moonlight
  sun.castShadow = true; sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 160 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.035;
  root.add(sun); root.add(sun.target);
  const hemi = new THREE.HemisphereLight(C('#5a74b8'), C('#3a3640'), 1.1); root.add(hemi);
  // point lights at the big fires, eased with their flame's strength (wrath, a broken post) and its slow flicker
  const flick = [];
  const addLight = (x, y, z, col, I, dist, fi = -1) => { const l = new THREE.PointLight(C(col), I, dist, 2); l.position.set(x, y, z); root.add(l); flick.push([l, I, fi < 0 ? -1 : fireF[fi], R() * 10]); return l; };
  addLight(-6.5, 2.8, -2.2, '#ff8a3a', 34, 15, bowlFires[0]); addLight(6.5, 2.8, -2.2, '#ff8a3a', 34, 15, bowlFires[1]);     // fire bowls
  addLight(-18.5, 9.6, -16, '#ff9a4a', 60, 24, tTowers[0]); addLight(18.5, 9.6, -16, '#ff9a4a', 60, 24, tTowers[1]);         // terrace lamp towers
  addLight(LH[0], 9.6, LH[1] + 0.4, '#ffa050', 70, 28, lhFire);                                                             // lighthouse
  addLight(0, 5.4, -18.2, '#ff9a54', 14, 10);                                                                                // porch
  addLight(36, 3.6, 1.6, '#ff8a3a', 36, 16, eBowl);                                                                          // the second temple's fire bowl
  addLight(-36.5, 1.5, 7, '#ff9048', 26, 13, pitFire);                                                                       // the fishermen's fire
  let lastCam = null;
  { const m = F.meshes[0], ob = m.onBeforeRender; m.onBeforeRender = (r, s, cam, ...rest) => { if (cam && cam.isPerspectiveCamera) lastCam = cam; return ob.call(m, r, s, cam, ...rest); }; }
  if (renderer && renderer.isWebGLRenderer) {
    const envScene = new THREE.Scene(), envSky = new THREE.Mesh(sky.geometry, skyMat), envSea = new THREE.Mesh(new THREE.CircleGeometry(470, 32).rotateX(-PI / 2), seaMat);
    envSea.position.y = SEA_Y; envScene.add(envSky, envSea);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, 0.04, 1, 1000).texture; pm.dispose();
    scene.environmentIntensity = 0.6;
  }

  // ---------- API ----------
  const bannerSpots = [
    { x: -20.5, y: 1.35, z: -12.7, yaw: 0, w: 1.6, h: 2.6 }, { x: -15.0, y: 1.35, z: -12.7, yaw: 0, w: 1.6, h: 2.6 },
    { x: -4.6, y: 1.35, z: -12.7, yaw: 0, w: 1.6, h: 2.6 }, { x: 4.6, y: 1.35, z: -12.7, yaw: 0, w: 1.6, h: 2.6 },
    { x: 15.0, y: 1.35, z: -12.7, yaw: 0, w: 1.6, h: 2.6 }, { x: 20.5, y: 1.35, z: -12.7, yaw: 0, w: 1.6, h: 2.6 },
    { x: -13.5, y: 4.6, z: -22.15, yaw: 0, w: 1.6, h: 2.6 }, { x: 13.5, y: 4.6, z: -22.15, yaw: 0, w: 1.6, h: 2.6 },
  ];
  // 12 spawns on a ring round the court (ROUND4 section 1): index order goes round it, 0..5 the west half (north to south),
  // 6..11 the east half (south to north); each on clear floor, facing the centre, at least 9 m from the next
  const spawnXZ = SPAWNS;
  const spawns = spawnXZ.map(([x, y, z, yaw]) => ({ x, y, z, yaw: yaw ?? Math.atan2(-x, -(z - RING_Z)) }));
  // the flats in three bands from the sea up: each is wet (y = the tide) once the tide covers most of its sand,
  // else off (y far below, so readers that only test y see dry sand too). The same objects every frame.
  const flats = [[13, 20, -0.07], [6.5, 13, -0.02], [0.2, 6.5, 0.03]].map(([z0, z1, on]) => ({ x0: -24, x1: 24, z0, z1, y: -9, off: true, on }));
  flats.push({ x0: -46, x1: -24, z0: 0.2, z1: 26, y: -9, off: true, on: 0 }, { x0: 27, x1: 46, z0: 6, z1: 36, y: -9, off: true, on: -0.02 });
  const barWater = { x0: -40, x1: 2, z0: 28.6, z1: 38.5, y: -9, off: true };
  const water = [...flats, ...POOLS.map(([x0, x1, z0, z1]) => ({ x0, x1, z0, z1, y: -0.08 })), barWater];
  const mirror = { meshes: [flatsMesh], y: U.uLevel.value, box: new THREE.Box3(new THREE.Vector3(-46, -0.3, 0), new THREE.Vector3(46, 0.2, 36)), uniforms: [flatsMat.uniforms] };
  const kLast = new Float32Array(flameRecs.length).fill(-1), xLast = new Float32Array(flameRecs.length), zLast = new Float32Array(flameRecs.length), lampDead = new Uint8Array(lampRec.length);

  const a = {
    group: root, colliders, spawns,
    bounds: { x0: -46, x1: 46, z0: -38, z1: 46 },
    killY: KILL_Y,
    water, lava: [], ice: [],
    braziers, breakables: D.list, destruct: D, flames: flameRecs, bannerSpots, sun, hemi, lastFollow: [0, 0], mirror,
    onBreak: null,
    now: null,                 // optional shared clock (seconds) for the tide, e.g. net.now, so every client sees the same tide
    tide: U.uLevel.value,      // current tide surface height on the flats (y)
    sea: SEA_Y,                // current deep-sea surface height (seaLevel)
    barOpen: true,             // the tide flats' floor is there (false while the sea stands over them)
    groundAt(x, z, fromY = 50) {
      let best = -Infinity;
      for (let i = 0; i < colliders.length; i++) { const c = colliders[i]; if (c.off || x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue; if (c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1; }
      return best;
    },
    inWater(x, z, y) { for (const w of water) if (!w.off && x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && y < w.y + 0.3 && y > w.y - 1.5) return true; return false; },
    resetBreakables() { D.reset(); },
    follow(x, z) {
      a.lastFollow[0] = x; a.lastFollow[1] = z;
      const cam = sun.shadow.camera, t = (cam.right - cam.left) / sun.shadow.mapSize.x, u0 = x * LX.x + z * LX.z, v0 = x * LY.x + z * LY.z;    // the box and map quality.js set now
      const du = Math.round(u0 / t) * t - u0, dv = Math.round(v0 / t) * t - v0;
      const sx = x + LX.x * du + LY.x * dv, sy = LY.y * dv, sz = z + LX.z * du + LY.z * dv;
      sun.target.position.set(sx, sy, sz); sun.position.set(sx + MOON_DIR.x * 100, sy + MOON_DIR.y * 100, sz + MOON_DIR.z * 100);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    },
    update(dt, time, fighters) {
      U.uTime.value = time;
      const tc = a.now ? a.now() : Date.now() / 1000;      // the shared clock (else the wall clock): every client sees the same tide
      const lv = tideLevel(tc);
      U.uLevel.value = lv; a.tide = lv; mirror.y = lv; mirror.box.min.y = lv - 0.3; mirror.box.max.y = lv + 0.1;
      for (let i = 0; i < flats.length; i++) { const w = flats[i]; w.off = lv < w.on; w.y = w.off ? -9 : lv; }
      const sea = seaLevel(tc), open = barOpen(tc);
      a.sea = sea; seaMesh.position.y = sea; a.barOpen = open;
      for (const c of barCols) c.off = !open;
      barWater.off = sea < BAR_Y; barWater.y = barWater.off ? -9 : sea;
      // flames: a broken lamp post's flame is out; then every record's k and lean go to its flames
      for (let j = 0; j < lampRec.length; j++) {
        const [p, r] = lampRec[j], dead = p.broken ? 1 : 0;
        if (dead !== lampDead[j]) { lampDead[j] = dead; flameRecs[r].k = dead ? 0 : 1; }
      }
      for (let j = 0; j < flameRecs.length; j++) {
        const r = flameRecs[j], k = Number.isFinite(r.k) ? r.k : 1, lx = +r.lx || 0, lz = +r.lz || 0;
        if (k !== kLast[j] || lx !== xLast[j] || lz !== zLast[j]) { kLast[j] = k; xLast[j] = lx; zLast[j] = lz; for (const i of recIdx[j]) F.set(i, k, lx, lz); }
      }
      F.update(dt, time, lastCam);
      D.update(dt, time, fighters);
      for (let i = 0; i < flick.length; i++) {
        const [l, I, fi, ph] = flick[i];
        l.intensity = I * (fi >= 0 ? F.level[fi] : 0.96 + 0.03 * Math.sin((time + ph) * 2.1) + 0.02 * Math.sin((time + ph) * 3.3));
      }
      M.ember.emissiveIntensity = 2.2 * (0.93 + 0.05 * Math.sin(time * 2.7) + 0.03 * Math.sin(time * 4.3));      // calm: fast flicker read as the picture fluctuating
    },
  };
  D.onStage = (p, stage) => { if (stage === 3 && a.onBreak) a.onBreak(p); };
  a.follow(0, 0);
  a.update(0, 0);
  return a;
}
