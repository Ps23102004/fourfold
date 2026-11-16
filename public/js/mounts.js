// Mounts (docs/ROUND4.md section 9): Airavata, Indra's white elephant, and Yama's black water buffalo, built in code.
// createMount(kind, opts) -> { group, seat(out), update(dt, { speed, yaw, t }), setGhost(a), dispose }, kind 'airavata' | 'buffalo'.
// How it is made:
//   - every surface is LOFTED: a run of cross-sections (superellipses with their own top, bottom and width) along a path,
//     resampled with Catmull-Rom so the silhouette is smooth; the body, neck and head are one loft, so they bend as one hide
//   - one skeleton (flat bones, each posed in the mount's own space every frame) skins five meshes, one per material:
//     hide, ivory/horn, cloth, gold, glow (eyes, gems); a sixth draw is the ink outline of the hide (inverted hull)
//   - legs are four-segment chains (upper, lower, cannon, foot) solved by two-bone IK in their own plane each frame from
//     footfall targets: planted feet stay put on the ground while the body passes over them, swinging feet lift and fold
//   - the group sits on the ground under the rider: the caller sets group.position, update() sets the facing from yaw
// No allocation in update() (tools/test-mounts.mjs scans it).
import * as THREE from 'three';

const V = THREE.Vector3, TAU = Math.PI * 2, AX = new V(1, 0, 0);
const HIDE = 0, IVORY = 1, CLOTH = 2, GOLD = 3, GLOW = 4;

// ---------------------------------------------------------------- 1. the builder: lofts, ellipsoids, boxes, all skinned
// a skin weight: a bone index, or [b0, b1, t] (t of the way from b0 to b1), or the full 8 (4 indices, 4 weights)
function W8(s) { if (typeof s === 'number') return [s, 0, 0, 0, 1, 0, 0, 0]; if (s.length === 8) return s; return [s[0], s[1], 0, 0, 1 - s[2], s[2], 0, 0]; }
function mixW(a, b, f) {
  const d = new Map();
  for (let k = 0; k < 4; k++) { if (a[4 + k] > 0) d.set(a[k], (d.get(a[k]) || 0) + a[4 + k] * (1 - f)); if (b[4 + k] > 0) d.set(b[k], (d.get(b[k]) || 0) + b[4 + k] * f); }
  const e = [...d].filter((x) => x[1] > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4), s = e.reduce((t, x) => t + x[1], 0), o = [0, 0, 0, 0, 0, 0, 0, 0];
  e.forEach((x, k) => { o[k] = x[0]; o[4 + k] = x[1] / s; }); return o;
}
// cross-section at angle a (0 = the X side, PI/2 = the top): a superellipse with its own top height h, bottom hb, half-width w;
// tw / bw narrow the top / bottom (a ridge, a keel), drape hangs the lower half straight down (cloth)
function secXY(s, a, out) {
  const c = Math.cos(a), sn = Math.sin(a), e = 2 / s.n;
  let x = Math.sign(c) * Math.abs(c) ** e; const y = Math.sign(sn) * Math.abs(sn) ** e;
  if (s.drape && sn < 0) x = c >= 0 ? 1 : -1;
  const k = Math.abs(sn); x *= 1 + ((sn > 0 ? s.tw : s.bw) - 1) * k;
  out[0] = x * s.w; out[1] = y * (sn > 0 ? s.h : s.hb);
}
const crs = (a, b, c, d, f) => .5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
const FIELDS = ['w', 'h', 'hb', 'n', 'tw', 'bw'];
const normKey = (k) => ({ p: k.p, w: k.w, h: k.h ?? k.w, hb: k.hb ?? k.h ?? k.w, n: k.n ?? 2, tw: k.tw ?? 1, bw: k.bw ?? 1, b: W8(k.b ?? 0), drape: !!k.drape });
function sampleKey(K, t) {
  const n = K.length, i = Math.min(n - 2, Math.floor(t)), f = t - i, k0 = K[Math.max(0, i - 1)], k1 = K[i], k2 = K[i + 1], k3 = K[Math.min(n - 1, i + 2)];
  const s = { p: new V(crs(k0.p[0], k1.p[0], k2.p[0], k3.p[0], f), crs(k0.p[1], k1.p[1], k2.p[1], k3.p[1], f), crs(k0.p[2], k1.p[2], k2.p[2], k3.p[2], f)), drape: k1.drape, w8: mixW(k1.b, k2.b, f) };
  for (const F of FIELDS) s[F] = Math.max(F === 'n' ? 1 : .001, crs(k0[F], k1[F], k2[F], k3[F], f));
  return s;
}
// linear blend of key sections at a given z (for bands, straps and cloth that follow the body)
function keyAtZ(K, z) {
  let i = 0; while (i < K.length - 2 && K[i + 1].p[2] < z) i++;
  const a = K[i], b = K[i + 1], f = Math.min(1, Math.max(0, (z - a.p[2]) / (b.p[2] - a.p[2]))), L = (x, y) => x + (y - x) * f;
  return { p: [L(a.p[0], b.p[0]), L(a.p[1], b.p[1]), z], w: L(a.w, b.w), h: L(a.h, b.h), hb: L(a.hb ?? a.h, b.hb ?? b.h), n: L(a.n ?? 2, b.n ?? 2), b: a.b };
}
// a weight from a table [[z, bone], ...] (the body: rump on the hips bone, chest on the chest bone, then neck and head)
function wz(T, z) {
  if (z <= T[0][0]) return T[0][1];
  for (let i = 0; i < T.length - 1; i++) if (z <= T[i + 1][0]) { const t = (z - T[i][0]) / (T[i + 1][0] - T[i][0]); return T[i][1] === T[i + 1][1] ? T[i][1] : [T[i][1], T[i + 1][1], t]; }
  return T[T.length - 1][1];
}
// cheap deterministic noise for vertex colours
const hn = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

function makeBuilder() {
  const G = [0, 1, 2, 3, 4].map(() => ({ P: [], U: [], C: [], S: [], W: [], I: [], seams: [] }));
  const rest = [], names = {}, col = new THREE.Color();
  const bone = (n, x, y, z) => { names[n] = rest.length; rest.push(new V(x, y, z)); return rest.length - 1; };
  const vert = (m, x, y, z, u, v, c, w) => {
    const g = G[m]; g.P.push(x, y, z); g.U.push(u, v); col.setHex(c); g.C.push(col.r, col.g, col.b);
    g.S.push(w[0], w[1], w[2], w[3]); g.W.push(w[4], w[5], w[6], w[7]); return g.P.length / 3 - 1;
  };
  // rows of vertex indices (a ring, or a single point) stitched one after the next; winding is outward when the rows run
  // along +T and the angle runs from X to Y
  const stitch = (m, rows, wrap) => {
    const I = G[m].I;
    for (let r = 0; r < rows.length - 1; r++) {
      const A = rows[r], B2 = rows[r + 1];
      if (typeof A === 'number') { for (let j = 0; j < B2.length - (wrap ? 0 : 1); j++) I.push(A, B2[(j + 1) % B2.length], B2[j]); continue; }
      if (typeof B2 === 'number') { for (let j = 0; j < A.length - (wrap ? 0 : 1); j++) I.push(A[j], A[(j + 1) % A.length], B2); continue; }
      for (let j = 0; j < A.length - (wrap ? 0 : 1); j++) { const j2 = (j + 1) % A.length; I.push(A[j], A[j2], B2[j], A[j2], B2[j2], B2[j]); }
    }
  };
  // keys: [{ p:[x,y,z], w, h, hb, n, tw, bw, b, drape }]; o: { nA, sub, up, a0, a1 (open strip), cap0, cap1, capB, col, vs, us, vn, uv }
  const loft = (m, keys, o = {}) => {
    const K = keys.map(normKey), sub = o.sub ?? 3, nA = o.nA ?? 16, open = o.a0 !== undefined, a0 = open ? o.a0 : -Math.PI / 2, a1 = open ? o.a1 : a0 + TAU;
    const up = new V(...(o.up || [0, 1, 0])), R = (K.length - 1) * sub + 1, rings = [], xy = [0, 0];
    for (let r = 0; r < R; r++) rings.push(sampleKey(K, r / sub));
    let px = new V(1, 0, 0), len = 0;
    for (let r = 0; r < R; r++) {
      const s = rings[r], T = new V().subVectors(rings[Math.min(R - 1, r + 1)].p, rings[Math.max(0, r - 1)].p).normalize();
      const X = new V().crossVectors(up, T); if (X.lengthSq() < 1e-8) X.copy(px); X.normalize(); px = X;
      s.T = T; s.X = X; s.Y = new V().crossVectors(T, X); if (r) len += s.p.distanceTo(rings[r - 1].p); s.len = len;
    }
    const ring = (s, sc, off, vv) => {     // one ring of vertices: scaled about the axis and pushed along T (for the caps)
      const idx = []; let arc = 0, lx = 0, ly = 0;
      for (let j = 0; j <= nA; j++) {
        const a = a0 + (a1 - a0) * j / nA; secXY(s, a, xy); const ex = xy[0] * sc, ey = xy[1] * sc;
        if (j) arc += Math.hypot(ex - lx, ey - ly); lx = ex; ly = ey;
        if (!open && j === nA && !o.uvSeam) break;
        const x = s.p.x + s.X.x * ex + s.Y.x * ey + s.T.x * off, y = s.p.y + s.X.y * ex + s.Y.y * ey + s.T.y * off, z = s.p.z + s.X.z * ex + s.Y.z * ey + s.T.z * off;
        const u = o.uv ? o.uv[0] : o.vn ? j / nA : arc * (o.us ?? 1), v = o.uv ? o.uv[1] : vv;
        idx.push(vert(m, x, y, z, u, v, typeof o.col === 'function' ? o.col(x, y, z, a, s) : o.col ?? 0xffffff, s.w8));
      }
      if (!open && o.uvSeam) G[m].seams.push([idx[0], idx[nA]]);
      return idx;
    };
    const wrap = !open && !o.uvSeam, rows = [], vOf = (r) => o.vn ? r / (R - 1) : rings[r].len * (o.vs ?? 1);
    const capRows = (s, sign, vv) => {
      const B = o.capB ?? .5 * Math.min(s.w, s.h, s.hb), out = [ring(s, .72, sign * B * .55, vv), ring(s, .38, sign * B * .88, vv)];
      out.push(vert(m, s.p.x + s.T.x * sign * B, s.p.y + s.T.y * sign * B, s.p.z + s.T.z * sign * B, .5, vv, typeof o.col === 'function' ? o.col(s.p.x, s.p.y, s.p.z, 0, s) : o.col ?? 0xffffff, s.w8));
      return out;
    };
    if (!open && o.cap0 !== false) rows.push(...capRows(rings[0], -1, vOf(0)).reverse());
    for (let r = 0; r < R; r++) rows.push(ring(rings[r], 1, 0, vOf(r)));
    if (!open && o.cap1 !== false) rows.push(...capRows(rings[R - 1], 1, vOf(R - 1)));
    stitch(m, rows, wrap);
    return rings;
  };
  // a point on a loft ring (for tassels, eyes and anything set on a surface)
  const onRing = (s, a, scale = 1) => { secXY(s, a, xy0); return new V().copy(s.p).addScaledVector(s.X, xy0[0] * scale).addScaledVector(s.Y, xy0[1] * scale); };
  const xy0 = [0, 0];
  // an ellipsoid with radii r along the axes of quaternion q
  const ellip = (m, c, r, b, colr, q = null, nu = 10, nv = 6) => {
    const w = W8(b), rows = [], p = new V();
    const pt = (x, y, z, u, v) => { p.set(x * r[0], y * r[1], z * r[2]); if (q) p.applyQuaternion(q); return vert(m, c[0] + p.x, c[1] + p.y, c[2] + p.z, u, v, typeof colr === 'function' ? colr(x, y, z) : colr, w); };
    rows.push(pt(0, 0, -1, .5, 0));
    for (let i = 1; i < nv; i++) { const th = Math.PI * i / nv, ring = []; for (let j = 0; j < nu; j++) { const ph = TAU * j / nu; ring.push(pt(Math.cos(ph) * Math.sin(th), Math.sin(ph) * Math.sin(th), -Math.cos(th), j / nu, i / nv)); } rows.push(ring); }
    rows.push(pt(0, 0, 1, .5, 1)); stitch(m, rows, true);
  };
  // a box (flat faces) centred at c with full size s, turned by q
  const box = (m, c, s, b, colr, uv = null, q = null) => {
    const w = W8(b), p = new V(), I = G[m].I;
    for (let i0 = 0; i0 < 3; i0++) for (const sg of [1, -1]) {
      const i1 = (i0 + 1) % 3, i2 = (i0 + 2) % 3, ids = [];      // e(i1) x e(i2) = e(i0): this corner order faces +i0
      for (const [a, bq] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const v3 = [0, 0, 0]; v3[i0] = sg * .5 * s[i0]; v3[i1] = a * .5 * s[i1]; v3[i2] = bq * .5 * s[i2];
        p.set(v3[0], v3[1], v3[2]); if (q) p.applyQuaternion(q);
        ids.push(vert(m, c[0] + p.x, c[1] + p.y, c[2] + p.z, uv ? uv[0] : (a + 1) / 2, uv ? uv[1] : (bq + 1) / 2, colr, w));
      }
      if (sg > 0) I.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]); else I.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
    }
  };
  const geo = (m) => {
    const g = G[m], gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(g.P, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(g.U, 2));
    gg.setAttribute('color', new THREE.Float32BufferAttribute(g.C, 3)); gg.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(g.S, 4));
    gg.setAttribute('skinWeight', new THREE.Float32BufferAttribute(g.W, 4)); gg.setIndex(g.I); gg.computeVertexNormals();
    const N = gg.attributes.normal;                   // the duplicated seam vertices (for the texture) share one normal
    for (const [a, b] of g.seams) { const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
    return gg;
  };
  return { G, rest, names, bone, loft, onRing, ellip, box, geo };
}

// ---------------------------------------------------------------- 2. generated textures (canvas; skipped headless)
function canvas(w, h) { if (typeof document === 'undefined') return null; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext && c.getContext('2d'); return g ? { c, g } : null; }
function tex(c, srgb) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
// tileable value noise on an N grid
function vnoise(N, seed) {
  const g = new Float32Array(N * N); let s = seed * 9301 + 49297; for (let i = 0; i < g.length; i++) { s = (s * 9301 + 49297) % 233280; g[i] = s / 233280; }
  return (x, y) => { const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), a = (i, j) => g[((j % N) + N) % N * N + ((i % N) + N) % N];
    return (a(x0, y0) * (1 - ux) + a(x0 + 1, y0) * ux) * (1 - uy) + (a(x0, y0 + 1) * (1 - ux) + a(x0 + 1, y0 + 1) * ux) * uy; };
}
// hide: albedo multiplier, roughness (green) and bump in one greyscale map. Elephant: a net of deep creases and fine
// folds; buffalo: smoother hide with a coarse grain of hair running along the body
function hideTex(kind) {
  const C = canvas(256, 256); if (!C) return null;
  const N = 256, im = C.g.getImageData(0, 0, N, N); if (!im || !im.data || im.data.length < N * N * 4) return null;
  const n1 = vnoise(8, 3), n2 = vnoise(16, 7), n3 = vnoise(32, 11), n4 = vnoise(64, 17), d = im.data;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N; let val;
    if (kind === 'airavata') {
      const wx = u * 32 + n2(u * 16, v * 16) * 2.4, wy = v * 32 + n2(v * 16 + 5, u * 16) * 2.4;
      const r1 = 1 - Math.abs(2 * n3(wx, wy) - 1), r2 = 1 - Math.abs(2 * n4(wx * 2, wy * 2) - 1), fold = Math.max(0, Math.sin((v * 24 + n1(u * 8, v * 8) * 3) * TAU));
      val = .93 + .05 * n1(u * 8, v * 8) - .2 * r1 ** 12 - .07 * r2 ** 10 - .06 * fold ** 24 + .04 * n4(u * 64, v * 64);
    } else {
      const hair = n4(u * 64, v * 8 + n2(u * 16, v * 16) * 2);
      val = .74 + .14 * n1(u * 8, v * 8) + .08 * n2(u * 16, v * 16) - .16 * (hair > .62 ? (hair - .62) * 2.6 : 0) + .05 * n3(u * 32, v * 32);
    }
    const q = Math.max(0, Math.min(255, val * 255)), i = (y * N + x) * 4; d[i] = d[i + 1] = d[i + 2] = q; d[i + 3] = 255;
  }
  C.g.putImageData(im, 0, 0); return tex(C.c, true);
}
// the saddle cloths: Airavata's caparison royal blue with a gold lattice and lotus medallions; the buffalo's deep red
// with a black-and-gold temple border and the wheel of dharma on each side. Borders: gold 0..6 %, crimson 6..11 %
function clothTex(kind) {
  const C = canvas(512, 256); if (!C) return null;
  const g = C.g, W = 512, H = 256, gold = '#e2b04a', crim = '#a3142a', field = kind === 'airavata' ? '#1c3684' : '#6a0a10';
  g.fillStyle = field; g.fillRect(0, 0, W, H);
  if (kind === 'airavata') {                         // a diamond lattice of gold with a dot at every crossing
    g.strokeStyle = gold; g.lineWidth = 2; g.globalAlpha = .75;
    for (let i = -16; i < 32; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + H, H); g.stroke(); g.beginPath(); g.moveTo(i * 32, H); g.lineTo(i * 32 + H, 0); g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = gold; for (let i = 0; i < 17; i++) for (let j = 0; j < 9; j++) { g.beginPath(); g.arc(i * 32, j * 32, 3, 0, TAU); g.fill(); }
  } else {                                           // fine gold dots on the red
    g.fillStyle = gold; for (let i = 0; i < 32; i++) for (let j = 0; j < 16; j++) { g.beginPath(); g.arc(i * 16 + (j & 1) * 8, j * 16 + 8, 1.6, 0, TAU); g.fill(); }
  }
  const medal = (cx, cy, r) => {                     // lotus (elephant) or eight-spoked wheel (buffalo)
    g.save(); g.translate(cx, cy);
    if (kind === 'airavata') {
      g.fillStyle = gold; for (let k = 0; k < 8; k++) { g.rotate(TAU / 8); g.beginPath(); g.ellipse(0, -r * .55, r * .2, r * .48, 0, 0, TAU); g.fill(); }
      g.fillStyle = crim; g.beginPath(); g.arc(0, 0, r * .3, 0, TAU); g.fill(); g.fillStyle = gold; g.beginPath(); g.arc(0, 0, r * .14, 0, TAU); g.fill();
      g.strokeStyle = gold; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r * 1.08, 0, TAU); g.stroke();
    } else {
      g.strokeStyle = gold; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r * .28, 0, TAU); g.stroke();
      for (let k = 0; k < 8; k++) { const a = k * TAU / 8; g.beginPath(); g.moveTo(Math.cos(a) * r * .28, Math.sin(a) * r * .28); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke(); }
      g.fillStyle = gold; g.beginPath(); g.arc(0, 0, r * .12, 0, TAU); g.fill();
    }
    g.restore();
  };
  medal(W * .2, H * .5, H * .26); medal(W * .8, H * .5, H * .26);
  // borders on all four edges: gold, crimson, and on the buffalo a row of black-and-gold teeth inside
  const band = (t0, t1, c) => { g.fillStyle = c; g.fillRect(0, H * t0, W, H * (t1 - t0)); g.fillRect(0, H * (1 - t1), W, H * (t1 - t0)); g.fillRect(W * t0, 0, W * (t1 - t0), H); g.fillRect(W * (1 - t1), 0, W * (t1 - t0), H); };
  band(0, .06, gold); band(.06, .11, crim);
  if (kind === 'buffalo') { g.fillStyle = '#120808'; for (let i = 0; i < W; i += 12) { g.beginPath(); g.moveTo(i, W * .0 + H * .11); g.lineTo(i + 6, H * .16); g.lineTo(i + 12, H * .11); g.fill(); g.beginPath(); g.moveTo(i, H * .89); g.lineTo(i + 6, H * .84); g.lineTo(i + 12, H * .89); g.fill(); } }
  return tex(C.c, true);
}

// ---------------------------------------------------------------- 3. the two animals
// Every leg: keys [y, z, w (side), h (front), hb (back), weight] at x, with joints J = [hip, knee, ankle, fetlock, sole].
function leg(B, id, x, par, keys, J, o) {
  const pts = keys.map((k) => new V(x, k[0], k[1]));
  const bn = ['up', 'lo', 'can', 'ft'].map((n, i) => B.bone(n + id, pts[J[i]].x, pts[J[i]].y, pts[J[i]].z));
  const map = { body: par, up: bn[0], lo: bn[1], can: bn[2], ft: bn[3] }, ws = (s) => typeof s === 'string' ? map[s] : [map[s[0]], map[s[1]], s[2]];
  B.loft(HIDE, keys.map((k, i) => ({ p: [x, k[0], k[1]], w: k[2], h: k[3], hb: k[4], b: ws(k[5]), n: o.n ?? 2 })), { up: [0, 0, 1], nA: o.nA ?? 14, sub: 2, cap0: false, capB: o.flat ? 0 : undefined, cap1: !o.open, col: o.col, us: o.us, vs: o.vs, uvSeam: true });
  const sole = new V(x, keys[J[4]][0], keys[J[4]][1]);
  return { bn, par, id, H0: pts[J[0]], K0: pts[J[1]], A0: pts[J[2]], P0: pts[J[3]], S0: sole, footR: o.footR, front: o.front, map };
}

function airavata(B) {
  const bone = B.bone;
  const hips = bone('hips', 0, 2.36, -1.0), chest = bone('chest', 0, 2.42, .8), neck = bone('neck', 0, 2.62, 1.38), head = bone('head', 0, 2.76, 1.8), jaw = bone('jaw', 0, 2.18, 1.98);
  const TB = [[-.45, hips], [.45, chest], [1.18, chest], [1.48, neck], [1.62, neck], [1.86, head]];
  const WHITE = 0xf1ede4, cHide = (x, y, z) => {          // white hide, a faint warm grey in the folds and the pink freckles of an old tusker
    const n = hn(x * 3.1, y * 3.1, z * 3.1), pinkZone = z > 2.05 || (Math.abs(x) > .6 && z > 1.0 && z < 1.95 && y < 3.1);
    return pinkZone && n > .8 ? 0xf2cfc4 : n > .9 ? 0xe2ddd3 : WHITE;
  };
  // body, neck and head in one loft: [z, y, w, h, hb, n]
  const BK = [[-1.95, 2.44, .2, .2, .22, 2.2], [-1.84, 2.42, .56, .58, .62, 2.3], [-1.6, 2.4, .77, .8, .87, 2.3], [-1.2, 2.37, .87, .92, .96, 2.3], [-.6, 2.36, .9, 1.0, 1.0, 2.3], [.05, 2.36, .92, 1.0, 1.02, 2.3],
    [.65, 2.42, .88, .9, .98, 2.3], [1.05, 2.5, .78, .76, .86, 2.3], [1.38, 2.62, .62, .6, .66, 2.2], [1.62, 2.75, .65, .63, .72, 2.3], [1.92, 2.77, .67, .62, .73, 2.3], [2.15, 2.77, .57, .58, .58, 2.4], [2.33, 2.67, .41, .44, .38, 2.4], [2.45, 2.5, .27, .27, .25, 2.2]]
    .map(([z, y, w, h, hb, n]) => ({ p: [0, y, z], w, h, hb, n, b: wz(TB, z) }));
  B.loft(HIDE, BK, { nA: 26, sub: 2, cap1: false, col: cHide, us: 1 / 2, vs: 1 / 2, uvSeam: true });
  // the lower lip, pointed, under the trunk
  B.loft(HIDE, [{ p: [0, 2.13, 1.9], w: .26, h: .1, hb: .12, b: jaw }, { p: [0, 2.1, 2.16], w: .2, h: .09, hb: .12, b: jaw }, { p: [0, 2.12, 2.34], w: .09, h: .05, hb: .07, b: jaw }], { nA: 12, sub: 2, col: 0xe8d2c8, uvSeam: true });
  // the trunk: eight bones down a gentle S, tapering, the tip with its one finger
  const TP = [[2.5, 2.42], [2.25, 2.6], [2.0, 2.7], [1.74, 2.74], [1.48, 2.74], [1.22, 2.72], [.97, 2.7], [.74, 2.71], [.54, 2.76], [.42, 2.87]], TR = [.29, .24, .2, .16, .14, .125, .11, .096, .086, .076];
  const trunk = []; for (let i = 0; i < 8; i++) trunk.push(bone('trunk' + i, 0, TP[i][0], TP[i][1]));
  B.loft(HIDE, TP.map(([y, z], i) => ({ p: [0, y, z], w: TR[i], b: i === 0 ? [head, trunk[0], .4] : trunk[Math.min(7, i)] })), { up: [0, 0, 1], nA: 12, sub: 3, cap0: false, col: cHide, us: 1 / .6, vs: 1 / .5, uvSeam: true });
  B.ellip(HIDE, [0, .43, 2.95], [.035, .05, .03], trunk[7], 0xe8cfc4);
  // ears: wide fans hung from the side of the head behind the eye, front edge at the root, pink-freckled at the rim
  const earK = [[3.24, 1.67, .66, .13, .04], [3.13, 1.55, .68, .34, .045], [2.88, 1.44, .7, .48, .05], [2.58, 1.42, .71, .48, .05], [2.3, 1.48, .7, .38, .045], [2.07, 1.57, .68, .23, .04], [1.94, 1.66, .67, .08, .03]];
  const ears = [1, -1].map((sx) => {
    const e = bone(sx > 0 ? 'earL' : 'earR', sx * .64, 3.0, 1.8);
    B.loft(HIDE, earK.map(([y, z, x, w, t], i) => ({ p: [sx * x, y, z - (i ? w * .18 : 0)], w: w * 1.18, h: t, hb: t, n: 2.2, b: i === 0 ? [head, e, .6] : e })), { up: [1, 0, 0], nA: 12, sub: 2, col: (x, y, z, a) => Math.cos(a) > .55 && hn(x * 5, y * 5, z * 5) > .45 ? 0xf0c6bc : WHITE, us: 1 / .8, vs: 1 / .8 });
    return e;
  });
  // eyes: small, dark, with a gold glint
  for (const sx of [1, -1]) { B.ellip(GLOW, [sx * .6, 2.88, 2.06], [.035, .04, .05], head, 0x2a140a, null, 8, 5); B.ellip(GLOW, [sx * .625, 2.9, 2.08], [.012, .012, .012], head, 0x8a6a30, null, 6, 4); B.ellip(HIDE, [sx * .6, 2.94, 2.05], [.06, .03, .08], head, WHITE, null, 8, 5); }
  // four tusks: a long upper pair curving forward and up, a shorter outer pair spreading; gold bands at the lip
  const tusk = (pts, r0, r1) => {
    B.loft(IVORY, pts.map((p, i) => ({ p, w: r0 + (r1 - r0) * (i / (pts.length - 1)) ** .8, b: head })), { nA: 8, sub: 3, cap0: false, capB: .03, col: (x, y, z) => 0xf6eedc - (hn(x * 9, y * 9, z * 9) > .7 ? 0x060a10 : 0) });
    const a = pts[1], c = pts[2]; B.loft(GOLD, [.32, .4].map((t) => ({ p: [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t], w: r0 * .92 + .012, b: head })), { nA: 10, sub: 1, cap0: false, cap1: false, col: 0xffd070 });
  };
  for (const sx of [1, -1]) {
    tusk([[sx * .22, 2.3, 2.3], [sx * .25, 2.1, 2.6], [sx * .29, 1.96, 2.95], [sx * .31, 2.03, 3.28], [sx * .29, 2.18, 3.5]], .09, .018);
    tusk([[sx * .33, 2.25, 2.2], [sx * .42, 2.03, 2.44], [sx * .52, 1.9, 2.72], [sx * .56, 1.97, 2.96]], .07, .015);
  }
  // the jewelled forehead plate (mukhapatta): gold from the crown down the trunk, a ruby at the brow, pearls below
  const PL = [[3.41, 2.06, .14], [3.33, 2.27, .26], [3.2, 2.53, .31], [3.0, 2.67, .3], [2.75, 2.72, .25], [2.5, 2.79, .2], [2.24, 2.91, .15], [1.98, 2.93, .1], [1.76, 2.94, .03]];   // [y, z, half-width], just proud of the face
  const plw = [head, head, head, head, [head, trunk[0], .5], trunk[0], trunk[1], trunk[2], trunk[3]];
  B.loft(GOLD, PL.map(([y, z, w], i) => ({ p: [0, y, z], w, h: .018, hb: .018, n: 4, b: plw[i] })), { up: [0, 0, 1], nA: 10, sub: 2, col: 0xffd27a });
  B.ellip(GLOW, [0, 3.1, 2.68], [.07, .07, .03], head, 0xff2040, new THREE.Quaternion().setFromAxisAngle(AX, -.6), 10, 6);
  B.ellip(GOLD, [0, 3.1, 2.665], [.1, .1, .025], head, 0xffd27a, new THREE.Quaternion().setFromAxisAngle(AX, -.6), 12, 4);
  for (const sx of [1, -1]) B.ellip(GLOW, [sx * .16, 3.27, 2.48], [.04, .04, .02], head, 0x20e070, new THREE.Quaternion().setFromAxisAngle(AX, -.9), 8, 5);
  [[2.5, 2.81, trunk[0]], [2.24, 2.93, trunk[1]], [1.98, 2.95, trunk[2]]].forEach(([y, z, b]) => B.ellip(GLOW, [0, y, z], [.035, .035, .03], b, 0xfff0d8, null, 8, 5));
  // tail with a dark tuft
  const tail = []; const TL = [[2.78, -1.9], [2.45, -2.03], [2.1, -2.08], [1.75, -2.08], [1.45, -2.06]];
  for (let i = 0; i < 4; i++) tail.push(bone('tail' + i, 0, TL[i][0], TL[i][1]));
  B.loft(HIDE, TL.map(([y, z], i) => ({ p: [0, y, z], w: [.09, .065, .05, .04, .035][i], b: i === 0 ? [hips, tail[0], .5] : tail[Math.min(3, i)] })), { up: [0, 0, 1], nA: 8, sub: 2, cap0: false, col: WHITE });
  B.ellip(HIDE, [0, 1.36, -2.06], [.07, .17, .05], tail[3], 0x6a625a, null, 8, 5);
  // legs: pillars with a slight elbow behind and a knee in front; a wide round pad, toenails, a gold anklet
  const legCol = (x, y, z) => y < .025 ? 0x8a8278 : y < .3 && hn(x * 7, y * 7, z * 7) > .7 ? 0xd8d2c6 : WHITE;
  const FK = [[2.5, .84, .4, .42, .42, 'body'], [2.12, .86, .42, .4, .44, 'up'], [1.78, .78, .38, .34, .38, 'up'], [1.44, .7, .33, .3, .33, ['up', 'lo', .5]], [1.02, .78, .3, .28, .29, 'lo'],
    [.62, .84, .28, .27, .27, ['lo', 'can', .5]], [.36, .86, .29, .28, .28, 'can'], [.18, .87, .32, .31, .31, ['can', 'ft', .5]], [.05, .88, .345, .335, .33, 'ft'], [0, .88, .335, .325, .32, 'ft']];
  const HK = [[2.55, -1.15, .38, .5, .5, 'body'], [2.22, -1.15, .4, .5, .48, 'up'], [1.78, -1.04, .36, .42, .4, 'up'], [1.32, -.96, .3, .3, .3, ['up', 'lo', .5]], [.96, -1.04, .27, .26, .28, 'lo'],
    [.6, -1.13, .25, .24, .26, ['lo', 'can', .5]], [.34, -1.12, .26, .25, .26, 'can'], [.17, -1.11, .28, .29, .28, ['can', 'ft', .5]], [.05, -1.1, .305, .315, .3, 'ft'], [0, -1.1, .295, .305, .29, 'ft']];
  const legs = [], LO = { flat: true, n: 2.1, nA: 12, col: legCol, us: 1 / .9, vs: 1 / .9 };
  legs.push(leg(B, 0, .52, chest, FK, [1, 3, 5, 7, 9], { ...LO, footR: .34, front: true }));
  legs.push(leg(B, 1, -.52, chest, FK, [1, 3, 5, 7, 9], { ...LO, footR: .34, front: true }));
  legs.push(leg(B, 2, .5, hips, HK, [1, 3, 5, 7, 9], { ...LO, footR: .31, front: false }));
  legs.push(leg(B, 3, -.5, hips, HK, [1, 3, 5, 7, 9], { ...LO, footR: .31, front: false }));
  for (const L of legs) {
    const S = L.S0, n = L.front ? 5 : 4, r = L.footR, ft = L.bn[3];
    for (let k = 0; k < n; k++) { const a = (k - (n - 1) / 2) * (L.front ? .42 : .48); B.ellip(IVORY, [S.x + Math.sin(a) * r * .97, .075, S.z + Math.cos(a) * r * .97], [.065, .055, .035], ft, 0xece2cc, new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), a), 6, 4); }
    B.loft(GOLD, [{ p: [S.x, .32, S.z - .01], w: .3, h: .29, hb: .29, b: L.bn[2] }, { p: [S.x, .25, S.z - .01], w: .305, h: .295, hb: .295, b: L.bn[2] }], { up: [0, 0, 1], nA: 16, sub: 1, cap0: false, cap1: false, col: 0xffcc66 });
  }
  // the caparison: blue and gold cloth over the back, hanging straight down the flanks, gold fringe and tassels
  const CK = [-1.25, -.85, -.35, .15, .6, .95].map((z) => { const k = keyAtZ(BK, z); return { p: k.p, w: k.w * 1.03 + .025, h: k.h * 1.02 + .03, hb: k.hb, n: k.n, b: wz(TB, z), drape: true }; });
  const A0 = -.62, A1 = Math.PI + .62, cr = B.loft(CLOTH, CK, { a0: A0, a1: A1, nA: 18, sub: 3, vn: true });
  for (const [a0, a1] of [[A0 - .04, A0 + .07], [A1 - .07, A1 + .04]]) B.loft(GOLD, CK.map((k) => ({ ...k, w: k.w + .012, h: k.h + .012 })), { a0, a1, nA: 2, sub: 3, col: 0xffcc60 });
  for (let r = 1; r < cr.length - 1; r += 3) for (const a of [A0, A1]) {
    const p = B.onRing(cr[r], a, 1.0); p.y -= .02; const w = cr[r].w8;
    B.loft(GOLD, [{ p: [p.x, p.y, p.z], w: .025, b: w }, { p: [p.x, p.y - .07, p.z], w: .04, b: w }, { p: [p.x, p.y - .2, p.z], w: .012, b: w }], { up: [0, 0, 1], nA: 6, sub: 1, cap0: false, col: (r >> 1) & 1 ? 0xc81830 : 0xffcc60 });
  }
  // the howdah: a gilded seat with a crimson cushion and low rails fore and aft, rigid on the chest bone
  const hz = .25, hy = 3.44;
  B.box(GOLD, [0, hy, hz], [1.04, .1, 1.08], chest, 0xffc860);
  B.box(CLOTH, [0, hy + .12, hz], [.9, .15, .94], chest, 0xffffff, [.5, .085]);
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { B.box(GOLD, [sx * .48, hy + .24, hz + sz * .5], [.06, .4, .06], chest, 0xffc860); B.ellip(GOLD, [sx * .48, hy + .47, hz + sz * .5], [.05, .07, .05], chest, 0xffd880, null, 6, 4); }
  for (const sz of [1, -1]) { B.box(GOLD, [0, hy + .36, hz + sz * .5], [1.0, .05, .05], chest, 0xffc860); B.box(GOLD, [0, hy + .2, hz + sz * .5], [.96, .03, .03], chest, 0xffc860); }
  B.box(GOLD, [0, hy - .08, hz], [1.0, .06, 1.0], chest, 0xb02030);
  return { kind: 'airavata', hips, chest, neck, head, jaw, ears, trunk, tail, legs, bell: -1, TB, seatZ: hz, seatY: hy + .2, height: 3.3,
    pivotC: new V(0, 2.36, -.1), pivotR: new V(0, 0, -1.1) };
}

function buffalo(B) {
  const bone = B.bone;
  const hips = bone('hips', 0, 1.12, -.75), chest = bone('chest', 0, 1.18, .55), neck = bone('neck', 0, 1.12, 1.02), head = bone('head', 0, 1.02, 1.42), jaw = bone('jaw', 0, .84, 1.56);
  const TB = [[-.4, hips], [.35, chest], [.92, chest], [1.12, neck], [1.3, neck], [1.46, head]];
  const BLACK = 0x2a2724, cHide = (x, y, z) => { const n = hn(x * 4, y * 4, z * 4); return y < .78 && z > -1.0 && z < 1.0 && Math.abs(x) < .3 ? 0x1c1a18 : n > .85 ? 0x34302c : BLACK; };
  // [z, y, w, h, hb, n]: a long deep barrel, the heavy hump over the shoulders, a short thick neck, the head carried low
  const BK = [[-1.25, 1.14, .16, .16, .2, 2.2], [-1.15, 1.15, .36, .3, .36, 2.2], [-.95, 1.14, .45, .34, .42, 2.2], [-.55, 1.12, .48, .36, .42, 2.2], [-.1, 1.12, .5, .38, .44, 2.2], [.3, 1.15, .5, .46, .48, 2.2],
    [.6, 1.2, .46, .55, .52, 2.2], [.85, 1.18, .41, .5, .5, 2.2], [1.05, 1.1, .32, .34, .44, 2.2], [1.25, 1.04, .27, .28, .34, 2.2], [1.42, 1.0, .235, .23, .26, 2.3], [1.58, .91, .24, .18, .22, 2.5],
    [1.74, .78, .19, .14, .16, 2.4], [1.88, .67, .175, .12, .13, 2.3], [1.97, .62, .14, .085, .085, 2.2]]
    .map(([z, y, w, h, hb, n]) => ({ p: [0, y, z], w, h, hb, n, b: wz(TB, z) }));
  BK[1].tw = .8; BK[2].tw = .85;                       // hip bones and the spine ridge show at the rump
  B.loft(HIDE, BK, { nA: 28, sub: 3, col: cHide, capB: .05, us: 1 / .8, vs: 1 / .8, uvSeam: true });
  // brow ridges, the jaw and the muzzle; ember-red eyes; dark nostrils
  B.loft(HIDE, [{ p: [0, .82, 1.55], w: .15, h: .06, hb: .08, b: jaw }, { p: [0, .7, 1.75], w: .12, h: .05, hb: .07, b: jaw }, { p: [0, .6, 1.9], w: .09, h: .04, hb: .05, b: jaw }], { nA: 10, sub: 2, col: BLACK });
  for (const sx of [1, -1]) {
    B.ellip(HIDE, [sx * .17, 1.0, 1.58], [.07, .035, .07], head, BLACK, null, 8, 5);
    B.ellip(GLOW, [sx * .2, .955, 1.6], [.03, .03, .036], head, 0xff3a10, null, 8, 5);
    B.ellip(GLOW, [sx * .055, .625, 1.985], [.025, .018, .015], head, 0x050303, null, 6, 4);
  }
  // crescent horns: from the poll, out, back and up; flattened, ridged, dark; gold caps at the tips
  const horn = (sx) => {
    const P = [[.12, 1.15, 1.44], [.3, 1.2, 1.46], [.5, 1.22, 1.35], [.63, 1.27, 1.13], [.62, 1.37, .93], [.52, 1.46, .82]].map(([x, y, z]) => [sx * x * (x > .2 ? 1.12 : 1), y, z]);
    const R = [.11, .1, .088, .068, .044, .016];
    const rs = B.loft(IVORY, P.map((p, i) => ({ p, w: R[i], h: R[i] * .72, hb: R[i] * .9, n: 2.3, b: head })), { nA: 10, sub: 5, cap0: false, capB: .02, vn: true, col: (x, y, z, a, s) => { const band = Math.sin(s.len * 70) > .3; return s.len > .95 ? 0x15120f : band ? 0x24201c : 0x332d27; } });
    const tip = P[5], pre = P[4]; B.loft(GOLD, [.82, .92].map((t) => ({ p: [pre[0] + (tip[0] - pre[0]) * t, pre[1] + (tip[1] - pre[1]) * t, pre[2] + (tip[2] - pre[2]) * t], w: .03 - .012 * t, b: head })), { nA: 8, sub: 1, cap0: false, cap1: false, col: 0xffc860 });
    void rs;
  };
  horn(1); horn(-1);
  // a gold boss with a red stone on the forehead (Yama's mark of the just judge)
  const bq = new THREE.Quaternion().setFromAxisAngle(AX, -.95);
  B.ellip(GOLD, [0, 1.075, 1.6], [.07, .07, .02], head, 0xffc860, bq, 12, 4); B.ellip(GLOW, [0, 1.085, 1.61], [.03, .03, .015], head, 0xff2020, bq, 8, 4);
  // ears: short horizontal leaves under the horns
  const ears = [1, -1].map((sx) => {
    const e = bone(sx > 0 ? 'earL' : 'earR', sx * .17, .99, 1.47);
    B.loft(HIDE, [[.16, .99, 1.47, .035, .02], [.26, .965, 1.48, .07, .025], [.35, .94, 1.49, .065, .02], [.42, .92, 1.5, .022, .015]].map(([x, y, z, w, t], i) => ({ p: [sx * x, y, z], w, h: t, hb: t, b: i ? e : [head, e, .5] })), { up: [0, 1, 0], nA: 10, sub: 2, col: BLACK });
    return e;
  });
  // tail to the hocks with a tuft
  const tail = []; const TL = [[1.38, -1.2], [1.12, -1.3], [.86, -1.33], [.62, -1.33], [.44, -1.32]];
  for (let i = 0; i < 4; i++) tail.push(bone('tail' + i, 0, TL[i][0], TL[i][1]));
  B.loft(HIDE, TL.map(([y, z], i) => ({ p: [0, y, z], w: [.05, .035, .028, .024, .02][i], b: i === 0 ? [hips, tail[0], .5] : tail[Math.min(3, i)] })), { up: [0, 0, 1], nA: 8, sub: 2, cap0: false, col: BLACK });
  B.ellip(HIDE, [0, .36, -1.32], [.045, .12, .04], tail[3], 0x100e0c, null, 8, 5);
  // legs: strong forearms and gaskins, knees forward at the carpus, the hock behind, cloven hooves
  const FK = [[1.2, .62, .2, .22, .22, 'body'], [.98, .62, .19, .2, .22, 'up'], [.84, .56, .17, .17, .2, 'up'], [.7, .5, .13, .12, .14, ['up', 'lo', .5]], [.55, .54, .1, .11, .1, 'lo'],
    [.38, .57, .075, .078, .075, ['lo', 'can', .5]], [.23, .58, .055, .057, .055, 'can'], [.11, .59, .066, .068, .066, ['can', 'ft', .5]], [.07, .6, .056, .058, .056, 'ft']];
  const HK = [[1.25, -.82, .2, .26, .24, 'body'], [1.05, -.82, .21, .27, .26, 'up'], [.86, -.72, .17, .2, .18, 'up'], [.68, -.66, .12, .12, .13, ['up', 'lo', .5]], [.55, -.78, .09, .1, .1, 'lo'],
    [.45, -.9, .065, .06, .1, ['lo', 'can', .5]], [.25, -.87, .055, .055, .055, 'can'], [.11, -.85, .066, .066, .066, ['can', 'ft', .5]], [.07, -.84, .056, .056, .056, 'ft']];
  const LEGK = 1.4, legCol = (x, y) => y < .14 ? 0x1a1816 : BLACK, legs = [];
  const LO = { nA: 12, n: 2.1, col: legCol, us: 1 / .6, vs: 1 / .6 };
  const mk = (id, x, par, K, front) => {
    const KS = K.map((k, i) => i ? [k[0], k[1], k[2] * LEGK, k[3] * LEGK, k[4] * LEGK, k[5]] : k);   // stout: a working animal's legs
    const L = leg(B, id, x, par, KS.concat([[.03, K[K.length - 1][1] + .02, .05 * LEGK, .05 * LEGK, .05 * LEGK, 'ft']]), [1, 3, 5, 7, 9], { ...LO, footR: .09, front, open: true });
    for (const tx of [.042, -.042]) {               // two toes of the cloven hoof, dark horn, the cleft between them
      const sx = L.S0.x + tx, z0 = L.P0.z, f = L.bn[3];
      B.loft(IVORY, [{ p: [sx, .1, z0], w: .044, h: .055, hb: .05, b: f }, { p: [sx, .045, z0 + .025], w: .049, h: .08, hb: .056, b: f }, { p: [sx, .008, z0 + .035], w: .047, h: .088, hb: .055, b: f }], { up: [0, 0, 1], nA: 10, sub: 2, capB: 0, cap0: false, col: 0x161310, n: 2.4 });
    }
    return L;
  };
  legs.push(mk(0, .27, chest, FK, true), mk(1, -.27, chest, FK, true), mk(2, .26, hips, HK, false), mk(3, -.26, hips, HK, false));
  for (const L of legs) L.S0.set(L.S0.x, 0, L.P0.z + .03);
  // the saddle cloth: deep red with a gold border, a gold fringe and tassels; a girth strap; a neck strap with a bell
  const CK = [-.5, -.2, .1, .45].map((z) => { const k = keyAtZ(BK, z); return { p: k.p, w: k.w * 1.03 + .02, h: k.h * 1.02 + .025, hb: k.hb, n: k.n, b: wz(TB, z), drape: true }; });
  const A0 = -.5, A1 = Math.PI + .5, cr = B.loft(CLOTH, CK, { a0: A0, a1: A1, nA: 22, sub: 3, vn: true });
  for (const [a0, a1] of [[A0 - .04, A0 + .07], [A1 - .07, A1 + .04]]) B.loft(GOLD, CK.map((k) => ({ ...k, w: k.w + .01, h: k.h + .01 })), { a0, a1, nA: 2, sub: 3, col: 0xffc860 });
  for (let r = 1; r < cr.length - 1; r += 2) for (const a of [A0, A1]) {
    const p = B.onRing(cr[r], a, 1.0); p.y -= .015; const w = cr[r].w8;
    B.loft(GOLD, [{ p: [p.x, p.y, p.z], w: .014, b: w }, { p: [p.x, p.y - .04, p.z], w: .022, b: w }, { p: [p.x, p.y - .11, p.z], w: .007, b: w }], { up: [0, 0, 1], nA: 6, sub: 1, cap0: false, col: (r >> 1) & 1 ? 0xffc860 : 0xb01020 });
  }
  const strap = (z, s, m, uv, col) => { const k = keyAtZ(BK, z), k2 = keyAtZ(BK, z + .07); B.loft(m, [k, k2].map((q, i) => ({ p: q.p, w: q.w * s + .012, h: q.h * s + .012, hb: q.hb * s + .012, n: q.n, b: wz(TB, z + i * .07) })), { nA: 20, sub: 1, cap0: false, cap1: false, uv, col }); };
  strap(.32, 1.02, CLOTH, [.5, .085], 0xffffff); strap(1.08, 1.03, CLOTH, [.5, .085], 0xffffff);
  const bell = bone('bell', 0, .68, 1.13);
  B.loft(GOLD, [[.69, .016], [.66, .03], [.62, .045], [.57, .06], [.53, .07]].map(([y, r]) => ({ p: [0, y, 1.13], w: r, b: bell })), { up: [0, 0, 1], nA: 12, sub: 2, cap0: false, capB: .015, col: 0xffc860 });
  B.ellip(IVORY, [0, .52, 1.13], [.02, .02, .02], bell, 0x302820, null, 6, 4);
  return { kind: 'buffalo', hips, chest, neck, head, jaw, ears, trunk: null, tail, legs, bell, TB, seatZ: .05, seatY: 1.56, height: 1.5,
    pivotC: new V(0, 1.12, -.1), pivotR: new V(0, 0, -.83) };
}

// ---------------------------------------------------------------- 4. motion constants
// footfall offsets in the cycle for legs [LF, RF, LH, RH]: walks are lateral sequence (LH, LF, RH, RF); the buffalo's
// gallop is transverse (LH, RH, LF, RF) with a moment of suspension, Airavata's charge a fast amble with no suspension
const MOTION = {
  airavata: { walk: { off: [.25, .75, 0, .5], duty: .68, f0: .42, fk: .14, bob: .035, nod: .05, roll: .025, lift: .3, flex: .55 },
    run: { off: [.22, .72, 0, .5], duty: .45, f0: .7, fk: .06, bob: .06, nod: .05, pitch: .03, flexS: 0, lift: .5, flex: .7 },
    fMax: 1.9, vRun: [2.4, 6], reach: 1.5, foot: .35, lean: .02, rearT: .78, rearPitch: .3, rearHead: -.35, chargeHead: -.08, tuck: [.55, .25], tuckFlex: 1.3, hindFlexK: .25, tailLift: .5, earBase: .12, jawOpen: .22 },
  buffalo: { walk: { off: [.25, .75, 0, .5], duty: .64, f0: .85, fk: .3, bob: .025, nod: .07, roll: .03, lift: .12, flex: .8 },
    run: { off: [.5, .62, 0, .12], duty: .3, f0: 1.9, fk: .06, bob: .07, nod: .09, pitch: .09, flexS: .07, lift: .3, flex: 1.6 },
    fMax: 3.1, vRun: [2.6, 6], reach: 1.0, foot: .5, lean: .025, rearT: .72, rearPitch: .5, rearHead: -.55, chargeHead: .32, tuck: [.25, .12], tuckFlex: 1.9, hindFlexK: .45, tailLift: .9, earBase: 0, jawOpen: .18 },
};

// the trunk's curl per segment (turn about X, negative = the tip forward and up): hanging, curled under to charge, raised
const TRK_REST = new Float32Array([0, -.02, -.03, -.05, -.07, -.1, -.16, -.26]);
const TRK_CHG = new Float32Array([.12, .16, .2, .26, .32, .38, .42, .42]);
const TRK_UP = new Float32Array([-.25, -.38, -.45, -.48, -.48, -.44, -.36, -.3]);

// ---------------------------------------------------------------- 5. createMount
export function createMount(kind = 'buffalo', opts = {}) {
  kind = kind === 'airavata' ? 'airavata' : 'buffalo';
  const B = makeBuilder(), S = kind === 'airavata' ? airavata(B) : buffalo(B), M = MOTION[kind], NB = B.rest.length;
  const group = new THREE.Group(); group.name = 'mount-' + kind;
  const bones = []; for (let i = 0; i < NB; i++) { const b = new THREE.Bone(); b.name = Object.keys(B.names).find((k) => B.names[k] === i); b.position.copy(B.rest[i]); group.add(b); bones.push(b); }
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  // materials: lit by the scene like the fighters; a rim of the element's light and a faint glow blend in with setGhost
  const rimCol = new THREE.Color(opts.rim ?? (kind === 'airavata' ? 0xd0c0ff : 0x7a3cff));
  const U = { uGhost: { value: 0 }, uRimCol: { value: rimCol } };
  const ghostFx = (m) => {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = 'uniform float uGhost; uniform vec3 uRimCol;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float mRim = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 3.);
        diffuseColor.rgb *= 1. - .5 * uGhost;
        totalEmissiveRadiance += uRimCol * (mRim * (.1 + 2.3 * uGhost) + .22 * uGhost);`);
    };
    m.customProgramCacheKey = () => 'mount-ghost'; return m;
  };
  const hideMap = hideTex(kind), clothMap = clothTex(kind);
  const mats = [
    ghostFx(new THREE.MeshStandardMaterial({ vertexColors: true, map: hideMap, bumpMap: hideMap, bumpScale: kind === "airavata" ? .4 : .6, roughnessMap: hideMap, roughness: kind === 'airavata' ? .95 : .8, metalness: 0, color: 0xffffff })),
    ghostFx(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 'airavata' ? .38 : .45, metalness: 0 })),
    ghostFx(new THREE.MeshStandardMaterial({ vertexColors: true, map: clothMap, roughness: .82, metalness: 0, side: THREE.DoubleSide })),
    ghostFx(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .3, metalness: 1, emissive: 0x5a3a08, emissiveIntensity: .45, side: THREE.DoubleSide })),
    new THREE.MeshBasicMaterial({ vertexColors: true }),
  ];
  mats[4].color.setScalar(1.8);
  const geos = [], meshes = [];
  for (let m = 0; m < 5; m++) {
    if (!B.G[m].I.length) continue;
    const g = B.geo(m), mesh = new THREE.SkinnedMesh(g, mats[m]); geos.push(g);
    mesh.bind(skeleton, new THREE.Matrix4()); mesh.castShadow = opts.shadows !== false && (m === HIDE || m === CLOTH); mesh.receiveShadow = m !== GLOW;
    g.computeBoundingSphere(); mesh.boundingSphere = g.boundingSphere.clone(); mesh.boundingSphere.radius *= 1.35;   // room for the rear and the stride
    mesh.name = ['hide', 'ivory', 'cloth', 'gold', 'glow'][m]; group.add(mesh); meshes.push(mesh);
  }
  // the ink outline: the hide again, back faces only, pushed out along the normals (as the fighters have)
  let outline = null, outMat = null; const inkBase = new THREE.Color(kind === 'airavata' ? 0x2a2438 : 0x050307);
  if (opts.quality !== 'low') {
    outMat = new THREE.MeshBasicMaterial({ color: inkBase.clone(), side: THREE.BackSide });
    const OW = { value: kind === "airavata" ? .02 : .016 };
    outMat.onBeforeCompile = (sh) => { sh.uniforms.uOW = OW; sh.vertexShader = 'uniform float uOW;\n' + sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normal * uOW;'); };
    outMat.customProgramCacheKey = () => 'mount-ink';
    outline = new THREE.SkinnedMesh(meshes[0].geometry, outMat); outline.bind(skeleton, new THREE.Matrix4()); outline.boundingSphere = meshes[0].boundingSphere; outline.name = 'ink'; group.add(outline);
  }
  // markers that ride the bones: the soles (for tests), the seat on the hips and on the chest (blended by the body table)
  const marker = (bi, p, name) => { const o = new THREE.Object3D(); o.name = name; o.position.copy(p).sub(B.rest[bi]); bones[bi].add(o); return o; };
  S.legs.forEach((L, i) => marker(L.bn[3], L.S0, 'sole' + i));
  const seatP = new V(0, S.seatY, S.seatZ), sw = W8(wz(S.TB, S.seatZ)), seatA = marker(sw[0], seatP, 'seatA'), seatB = marker(sw[4] < 1 ? sw[1] : sw[0], seatP, 'seatB'), seatT = sw[4] < 1 ? sw[5] : 0;

  // ---- pose state (preallocated)
  const pos = B.rest.map((r) => r.clone()), rot = B.rest.map(() => new THREE.Quaternion());
  const qG = new THREE.Quaternion(), qR = new THREE.Quaternion(), qB = new THREE.Quaternion(), qT = new THREE.Quaternion(), eu = new THREE.Euler();
  const tA = new V(), tB = new V(), tC = new V(), H = new V(), Kp = new V(), A = new V(), P = new V(), Sx = new V(), tS = new V();
  const legL = S.legs.map((L) => ({ l1: L.K0.distanceTo(L.H0), l2: L.A0.distanceTo(L.K0),
    side: Math.sign(wrapA(ang(L.K0.z - L.H0.z, L.K0.y - L.H0.y) - ang(L.A0.z - L.H0.z, L.A0.y - L.H0.y))) || 1,
    a1: ang(L.K0.z - L.H0.z, L.K0.y - L.H0.y), a2: ang(L.A0.z - L.K0.z, L.A0.y - L.K0.y), a3: ang(L.P0.z - L.A0.z, L.P0.y - L.A0.y), a4: ang(L.S0.z - L.P0.z, L.S0.y - L.P0.y),
    l3: L.P0.distanceTo(L.A0), l4: L.S0.distanceTo(L.P0) }));
  const NS = 32, sx = new Float32Array(NS), sv = new Float32Array(NS);   // springs: trunk curl 0..7, trunk side 8..15, tail side 16..19, tail lift 20..23, ears 24..25, bell 26..27, ear tilt 28..29
  let pitchNow = 0, phase = 0, vS = 0, yawRate = 0, lastYaw = NaN, time = 0, ghost = 0, prevBob = 0;
  if (S.trunk) for (let i = 0; i < 8; i++) sx[i] = TRK_REST[i];

  function ang(z, y) { return Math.atan2(z, y); }
  function wrapA(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function damp(a, b, k, dt) { return a + (b - a) * (1 - Math.exp(-k * dt)); }
  function spring(i, target, k, dt) { const c = 2 * Math.sqrt(k) * .62; sv[i] += (k * (target - sx[i]) - c * sv[i]) * dt; sx[i] += sv[i] * dt; return sx[i]; }
  // a rest point carried by the body: gait pitch about the barrel, then the rear about the hind feet, then the bob
  function bodyPt(r, out, bob) { out.copy(r).sub(S.pivotC).applyQuaternion(qG).add(S.pivotC).sub(S.pivotR).applyQuaternion(qR).add(S.pivotR); out.y += bob; return out; }
  // child bone pose from its parent's pose and its own local turn
  function fk(i, p, q) { pos[i].copy(B.rest[i]).sub(B.rest[p]).applyQuaternion(rot[p]).add(pos[p]); rot[i].copy(rot[p]).multiply(q); }
  function local(x, y, z) { return qT.setFromEuler(eu.set(x, y, z, 'YXZ')); }
  // one leg: target sole S (in the mount's space), cannon and foot angles f1, f2 (absolute turns about X from rest)
  function solveLeg(li, f1, f2) {
    const L = S.legs[li], D = legL[li], par = L.par;
    H.copy(L.H0).sub(B.rest[par]).applyQuaternion(rot[par]).add(pos[par]);
    // foot up from the sole, cannon up from the fetlock: P = S - R(f2)(S0 - P0), A = P - R(f1)(P0 - A0)
    let a = D.a4 + f2; P.set(H.x, Sx.y - Math.cos(a) * D.l4, Sx.z - Math.sin(a) * D.l4);
    a = D.a3 + f1; A.set(H.x, P.y - Math.cos(a) * D.l3, P.z - Math.sin(a) * D.l3);
    let dy = A.y - H.y, dz = A.z - H.z, d = Math.hypot(dy, dz);
    const dMax = (D.l1 + D.l2) * .9995, dMin = Math.abs(D.l1 - D.l2) + 1e-3;
    if (d > dMax || d < dMin) {                     // out of reach: the chain ends short, the foot comes up off the ground (never into it)
      const nd = clamp(d, dMin, dMax), k = nd / (d || 1); dy *= k; dz *= k; d = nd;
      A.set(H.x, H.y + dy, H.z + dz); a = D.a3 + f1; P.set(H.x, A.y + Math.cos(a) * D.l3, A.z + Math.sin(a) * D.l3);
      a = D.a4 + f2; Sx.set(H.x, P.y + Math.cos(a) * D.l4, P.z + Math.sin(a) * D.l4);
    }
    const ca = clamp((D.l1 * D.l1 + d * d - D.l2 * D.l2) / (2 * D.l1 * d), -1, 1), ka = ang(dz, dy) + D.side * Math.acos(ca);
    Kp.set(H.x, H.y + Math.cos(ka) * D.l1, H.z + Math.sin(ka) * D.l1);
    const b = L.bn;
    pos[b[0]].copy(H); rot[b[0]].setFromAxisAngle(AX, ka - D.a1);
    pos[b[1]].copy(Kp); rot[b[1]].setFromAxisAngle(AX, ang(A.z - Kp.z, A.y - Kp.y) - D.a2);
    pos[b[2]].copy(A); rot[b[2]].setFromAxisAngle(AX, f1);
    pos[b[3]].copy(P); rot[b[3]].setFromAxisAngle(AX, f2);
  }
  function rearOf(t) {
    if (!(t >= 0) || t > M.rearT) return 0;
    const up = M.rearT * .32, hold = M.rearT * .5;
    if (t < up) { const u = t / up; return u * u * (3 - 2 * u); }
    if (t < hold) return 1;
    const u = (t - hold) / (M.rearT - hold); return 1 - u * u * (3 - 2 * u);
  }
  function update(dt, o) {
    dt = dt > 0 ? (dt < .1 ? dt : .1) : 0; time += dt;
    const sp = o && o.speed > 0 ? o.speed : 0, tt = o && o.t !== undefined ? o.t : 1e9;
    if (o && typeof o.yaw === 'number') {
      if (lastYaw === lastYaw && dt > 0) yawRate = damp(yawRate, clamp(wrapA(o.yaw - lastYaw) / dt, -3, 3), 8, dt);
      lastYaw = o.yaw; group.rotation.y = o.yaw;
    }
    vS = damp(vS, sp, 4, dt);
    const W = M.walk, R = M.run, g = smooth(M.vRun[0], M.vRun[1], vS), mv = smooth(.04, .5, vS), rr = rearOf(tt), gr = 1 - rr * .9;
    const f = Math.min(M.fMax, lerp(W.f0 + W.fk * vS, R.f0 + R.fk * vS, g)), duty = lerp(W.duty, R.duty, g);
    phase = (phase + f * mv * dt) % 1;
    const Dst = Math.min(M.reach, vS * duty / f) * gr, lk = Math.min(1, Dst / (.35 * M.reach + 1e-3)) * mv * gr;
    // body: the bob, the gait's pitch and roll, the lean into a turn, the breath; then the rear about the hind feet
    const c2 = Math.cos(TAU * 2 * phase), s1 = Math.sin(TAU * phase);
    const bob = mv * gr * lerp(-W.bob * (.5 - .5 * c2), R.bob * (Math.sin(TAU * (phase + .1)) - .6), g) + .006 * Math.sin(time * 1.4) * (1 - mv);
    const pg = mv * g * gr * R.pitch * Math.sin(TAU * (phase + .3)), roll = clamp(-yawRate * vS * M.lean, -.12, .12) + mv * (1 - g) * W.roll * s1;
    const pitchUp = rr * M.rearPitch; pitchNow = pitchUp + pg; const bobV = dt > 0 ? (bob - prevBob) / dt : 0; prevBob = bob;
    qG.setFromEuler(eu.set(-pg, 0, roll, 'YXZ')); qR.setFromAxisAngle(AX, -pitchUp); qB.copy(qR).multiply(qG);
    bodyPt(B.rest[S.hips], pos[S.hips], bob); rot[S.hips].copy(qB);
    bodyPt(B.rest[S.chest], pos[S.chest], bob); rot[S.chest].copy(qB).multiply(local(-mv * g * R.flexS * Math.sin(TAU * (phase + .55)), 0, 0));
    // neck and head: counter the body's pitch, nod with the stride, look into the turn, lift for the rear
    const nod = mv * gr * lerp(W.nod * Math.cos(TAU * 2 * phase + 1), R.nod * Math.cos(TAU * phase + 1.3), g);
    const hp = .5 * pg + nod + M.chargeHead * g * mv * .5 + rr * M.rearHead * .5, hy = clamp(yawRate * .12, -.2, .2) + .1 * Math.sin(time * .37) * (1 - mv);
    fk(S.neck, S.chest, local(hp * .8, hy, -roll * .5)); fk(S.head, S.neck, local(hp + .35 * rr * Math.sin(Math.min(1, tt / M.rearT) * TAU) * (kind === 'buffalo' ? 1 : 0), hy, 0));
    fk(S.jaw, S.head, local(M.jawOpen * rr + .02 * Math.sin(time * .9), 0, 0));
    // ears: Airavata fans slowly and spreads wide to charge or rear; the buffalo flicks now and then
    for (let e = 0; e < 2; e++) {
      const sg = e ? 1 : -1; let fan, tilt;
      if (S.trunk) { fan = M.earBase + .2 * (.5 + .5 * Math.sin(time * 1.5 + e * .4)) * (1 - mv * .6) + (g * mv * .55 + rr * .8); tilt = .05 * Math.sin(time * 1.5 + e) + bobV * .03; }
      else { const fl = Math.sin(time * .83 + e * 2.1) > .93 ? Math.sin(time * 26) * .35 : 0; fan = .1 + fl + mv * g * .35; tilt = -.15 + bobV * .05 + rr * .3; }
      if (S.trunk) fk(S.ears[e], S.head, local(spring(28 + e, tilt, 90, dt), sg * spring(24 + e, fan, 40, dt), 0));
      else fk(S.ears[e], S.head, local(0, sg * spring(24 + e, fan, 60, dt), -sg * spring(28 + e, tilt, 90, dt)));   // swivel about Y, droop about Z
    }
    // trunk: hangs with a curl at the tip, swings with the stride, curls under to charge, rises to trumpet in the rear
    if (S.trunk) {
      for (let i = 0; i < 8; i++) {
        const cu = lerp(lerp(TRK_REST[i], TRK_CHG[i], g * mv), TRK_UP[i], rr) + mv * (1 - g) * .04 * Math.sin(TAU * phase - i * .4) - bobV * .04 * (i / 7);
        const sd = mv * (1 - g) * .07 * Math.sin(TAU * phase - i * .45) + (1 - mv) * .045 * Math.sin(time * .8 - i * .35) - yawRate * .05;
        fk(S.trunk[i], i ? S.trunk[i - 1] : S.head, local(spring(i, cu, 70 - i * 4, dt), 0, spring(8 + i, sd, 60 - i * 4, dt)));
      }
    }
    // tail: swish, lifted at the gallop, trailing the turns
    for (let i = 0; i < 4; i++) {
      const sd = (1 - mv * .7) * .2 * Math.sin(time * 1.25 - i * .7) + mv * (1 - g) * .08 * Math.sin(TAU * phase - i * .5) + yawRate * .08;
      const lf = g * mv * M.tailLift * .25 + bobV * .05;
      fk(S.tail[i], i ? S.tail[i - 1] : S.hips, local(spring(20 + i, lf, 80, dt) + rr * .38, 0, spring(16 + i, sd, 45, dt)));
    }
    // the bell hangs plumb and swings on the stride
    if (S.bell >= 0) { const nwp = -pg - pitchUp + hp * .8; fk(S.bell, S.neck, local(spring(26, -nwp, 30, dt) + bobV * .02, 0, spring(27, -roll, 30, dt))); }
    // legs: planted feet move back under the body at its speed; swinging feet lift, fold and reach forward
    for (let li = 0; li < 4; li++) {
      const L = S.legs[li], s = (phase - lerp(W.off[li], R.off[li], g) + 2) % 1;
      let z = 0, y = 0, f1 = 0, f2 = 0, stance = true;
      if (s < duty) z = Dst * (.5 - s / duty);
      else {
        const u = (s - duty) / (1 - duty), e = u * u * (3 - 2 * u), si = Math.sin(Math.PI * u); stance = false;
        z = Dst * (e - .5); y = lerp(W.lift, R.lift, g) * lk * si;
        f1 = (L.front ? 1 : -M.hindFlexK) * lerp(W.flex, R.flex, g) * lk * si; f2 = .5 * lerp(W.flex, R.flex, g) * lk * Math.sin(Math.PI * Math.min(1, u * 1.25));
      }
      Sx.set(L.S0.x, y, L.S0.z + z);
      if (L.front && rr > 0) {                      // the rear: forefeet carried up with the body, folded, pawing
        tS.set(L.S0.x, L.S0.y + M.tuck[0], L.S0.z + M.tuck[1]); bodyPt(tS, tC, bob);
        tC.y += .08 * Math.sin(tt * 14 + li * 1.7) * rr; Sx.lerp(tC, rr); f1 = lerp(f1, M.tuckFlex, rr); f2 = lerp(f2, .6, rr); stance = false;
      }
      if (stance) {                                 // the cannon leans along the leg so the far ends of the stride stay in reach
        tA.copy(L.H0).sub(B.rest[L.par]).applyQuaternion(rot[L.par]).add(pos[L.par]);
        f1 = -.75 * Math.atan2(Sx.z - tA.z, tA.y - Sx.y);
      }
      Sx.y += L.footR * Math.abs(Math.sin(f2)) * .5;  // a folding foot is lifted by its toe: it never dips into the floor
      solveLeg(li, f1, f2);
    }
    for (let i = 0; i < NB; i++) { bones[i].position.copy(pos[i]); bones[i].quaternion.copy(rot[i]); }
  }
  function seat(out) {
    seatA.updateWorldMatrix(true, false); out.setFromMatrixPosition(seatA.matrixWorld);
    if (seatT > 0) { seatB.updateWorldMatrix(true, false); tB.setFromMatrixPosition(seatB.matrixWorld); out.lerp(tB, seatT); }
    return out;
  }
  function setGhost(a) {
    ghost = a > 0 ? (a < 1 ? a : 1) : 0; U.uGhost.value = ghost;
    if (outMat) outMat.color.copy(inkBase).lerp(rimCol, ghost * .6);
  }
  update(0, { speed: 0 });
  return {
    group, kind, seat, update, setGhost, skeleton, meshes: outline ? meshes.concat(outline) : meshes,
    get ghost() { return ghost; },
    get pitch() { return pitchNow; },            // the body's nose-up pitch (rad) now: a rider can lean with the rear and the gallop
    dispose() { group.removeFromParent(); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); if (outMat) outMat.dispose(); if (hideMap) hideMap.dispose(); if (clothMap) clothMap.dispose(); skeleton.dispose(); },
  };
}
