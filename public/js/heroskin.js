// Hero skin: the body and face of a deva. Runs on a freshly built character in rest pose, BEFORE regalia.js measures it:
//   1. sculpt: heavier heroic build (each bone's flesh pushed out from the bone) and a face of its own (brow, cheeks, jaw,
//      nose, lips) as one smooth displacement field, applied to every skinned mesh so eyes, brows, beard and hair follow.
//   2. paint: the face is painted into a copy of the base-colour map (kohl, brows, lips, contour, beard shadow, tilak),
//      placed by fitting the face's UV island to the face's real geometry, so it never swims or seams.
//   3. shading: wrap-lit skin with a warm terminator, an elemental rim, a soft light on the face and glowing body markings
//      drawn in rest space (flame veins, wave bands, wind spirals, earth veins); silk with a gold woven border; hair with a
//      strand highlight; real eyes; and an ink outline (inverted hull, width steady with distance).
import * as THREE from 'three';

// Per deva: face sculpt (metres at the bump's peak), bulk (radial scale of the flesh around each bone), paint and light.
// Shape of the head and face: hw head width, jw extra jaw width, fl face length below the eyes (scales); lid: upper-lid
// ridge; mus: muscle definition (0..1.2); hair: how the stock long hair is reshaped (see hairShape); beardCut: keep only
// the moustache; beardLen: stretch the beard below the chin.
const DEVA = {
  fire: { brow: .0062, socket: .0026, cheek: .0042, hollow: .0028, jaw: .0062, chin: .0042, nose: .0022, lips: .0012, browArch: .38, browTilt: .34, browW: .2, lip: '#4a1410', beard: true, age: .25, kohl: .11,
    hw: 1, jw: .05, fl: 1, lid: .0018, mus: 1, hair: 'flame', beardLen: 1.35,
    bulk: { upperarm: 1.2, lowerarm: 1.12, clavicle: 1.1, neck_01: 1.2, spine_03: 1.09, spine_02: 1.06 },
    iris: ['#ffd25a', '#ff8a10', '#5a1800'], eye: 0xff9a20, mark: 0xff5a10, rim: 0xff7a30, faceGlow: 0xffa060, ink: 0xff5020, hairSpec: 0x9a5a40, tilak: 'fire' },
  water: { brow: .0052, socket: .0024, cheek: .0032, hollow: .002, jaw: .0055, chin: .003, nose: .0026, lips: .001, browArch: .22, browTilt: .1, browW: .2, lip: '#241a3a', beard: true, age: .75, kohl: .1,
    hw: 1.03, jw: .06, fl: 1.06, lid: .0022, mus: .9, hair: 'wet', beardLen: 1.7,
    bulk: { upperarm: 1.2, lowerarm: 1.13, clavicle: 1.1, neck_01: 1.22, spine_03: 1.1, spine_02: 1.08 },
    iris: ['#cdf2ff', '#3aa8f0', '#0a2460'], eye: 0x7ad0ff, mark: 0x30c8ff, rim: 0x58c0ff, faceGlow: 0x8ad0ff, ink: 0x2050c0, hairSpec: 0x6a7aa0, tilak: 'water' },
  wind: { brow: .0036, socket: .0022, cheek: .0042, hollow: .0038, jaw: .003, chin: .0042, nose: .0016, lips: .0008, browArch: .34, browTilt: .22, browW: .15, lip: '#6a3a40', beard: false, age: 0, kohl: .08,
    hw: .95, jw: -.05, fl: .97, lid: .0014, mus: .75, hair: 'swept',
    bulk: { upperarm: 1.14, lowerarm: 1.08, clavicle: 1.07, neck_01: 1.12, spine_03: 1.05, spine_02: 1.04 },
    iris: ['#f2fff8', '#8ad8c8', '#1c5a58'], eye: 0xc8fff0, mark: 0xb8fff0, rim: 0xd8fff4, faceGlow: 0xd0fff0, ink: 0x1a8a7a, hairSpec: 0xffffff, tilak: 'wind' },
  earth: { brow: .0016, socket: .0018, cheek: .0034, hollow: .0016, jaw: -.0015, chin: .001, nose: .0006, lips: .0018, browArch: .42, browTilt: .12, browW: .13, lip: '#7a2228', beard: false, age: 0, kohl: .12, female: true,
    hw: .97, jw: -.07, fl: .96, lid: .0016, mus: .35, hair: 'braid',
    bulk: { upperarm: 1.1, lowerarm: 1.06, clavicle: 1.04, neck_01: 1.05, spine_03: 1.02, spine_02: 1.03 },
    iris: ['#ffe08a', '#c07a20', '#3a1a04'], eye: 0xffc860, mark: 0xd8f050, rim: 0xffc860, faceGlow: 0xffc890, ink: 0x6a4a10, hairSpec: 0x8a6a50, tilak: 'earth' },
  // Indra: regal, square-jawed, straight long nose, level confident brows, clean-shaven; mature
  storm: { brow: .0056, socket: .0024, cheek: .0046, hollow: .0024, jaw: .0075, chin: .0055, nose: .0028, lips: .0011, browArch: .26, browTilt: .16, browW: .19, lip: '#5a2224', beard: false, age: .35, kohl: .11,
    hw: 1.02, jw: .1, fl: 1.03, lid: .002, mus: 1, hair: 'curls',
    bulk: { upperarm: 1.2, lowerarm: 1.12, clavicle: 1.1, neck_01: 1.2, spine_03: 1.1, spine_02: 1.07 },
    iris: ['#fff2b0', '#e0a820', '#4a2a06'], eye: 0xffd84a, mark: 0xffd060, rim: 0xd0c0ff, faceGlow: 0xffe0a0, ink: 0x3a2a80, hairSpec: 0xa08850, tilak: 'storm' },
  // Yama: broad heavy head, deep-set eyes under a heavy level brow, a full moustache; stern, older, the just judge
  shade: { brow: .0078, socket: .0032, cheek: .0044, hollow: .0022, jaw: .0085, chin: .0045, nose: .0026, lips: .0012, browArch: .12, browTilt: -.04, browW: .24, lip: '#2a1a1c', beard: true, beardCut: true, age: .55, kohl: .13,
    hw: 1.07, jw: .14, fl: 1.04, lid: .0024, mus: 1.15, hair: 'mane',
    bulk: { upperarm: 1.24, lowerarm: 1.15, clavicle: 1.12, neck_01: 1.26, spine_03: 1.12, spine_02: 1.1 },
    iris: ['#ffd0d0', '#c02838', '#2a0408'], eye: 0xff4a5a, mark: 0x8a4aff, rim: 0x7a3cff, faceGlow: 0xb090ff, ink: 0x3a1060, hairSpec: 0x4a4a60, tilak: 'shade' },
};
const CHILD = { upperarm: 'lowerarm', lowerarm: 'hand', clavicle: 'upperarm', neck_01: 'Head', spine_03: 'neck_01', spine_02: 'spine_03' };
// acts that are plain fighting or reactions; anything else (spells, the later special moves) lights the markings
const CALM = /^(idle|jabL|jabR|kick|hurt|hurtHead|down|getup|dead|guard|emote|win|dash|finV|em_pranam|em_shankha)?$/;

const _v = new THREE.Vector3();
const skinnedOf = (root) => { const a = []; root.traverse((o) => { if (o.isSkinnedMesh) a.push(o); }); return a; };
// smooth normals with the UV seams welded (vertices at the same place share one normal): no light breaks, no outline cracks
function weldedNormals(g) {
  const p = g.attributes.position, idx = g.index.array, key = new Array(p.count), acc = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) key[i] = Math.round(p.getX(i) * 2e4) + ',' + Math.round(p.getY(i) * 2e4) + ',' + Math.round(p.getZ(i) * 2e4);
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]); c.fromBufferAttribute(p, idx[i + 2]);
    const n = c.sub(b).cross(a.sub(b));             // area weighted
    for (let k = 0; k < 3; k++) { const kk = key[idx[i + k]]; let s = acc.get(kk); if (!s) acc.set(kk, s = [0, 0, 0]); s[0] += n.x; s[1] += n.y; s[2] += n.z; }
  }
  const out = new Float32Array(p.count * 3), on = g.attributes.normal;
  // where two skins sit back to back at the same place (inner and outer lip, nostril rims, eyelids) the welded sum
  // cancels or points the wrong way: a near-zero normal there shades as white flecks thousands of times too bright.
  // Keep the vertex's own normal wherever the welded one disagrees with it.
  for (let i = 0; i < p.count; i++) {
    const s = acc.get(key[i]); c.fromBufferAttribute(on, i);
    if (s && Math.hypot(s[0], s[1], s[2]) > 1e-9) { _v.set(s[0], s[1], s[2]).normalize(); if (_v.dot(c) < .35) _v.copy(c); } else _v.copy(c);
    if (!(_v.lengthSq() > .5)) _v.set(0, 1, 0);
    out.set([_v.x, _v.y, _v.z], i * 3);
  }
  return new THREE.BufferAttribute(out, 3);
}
// weight of each vertex on the bones whose names pass `test`
function boneWeights(mesh, test) {
  const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, hit = mesh.skeleton.bones.map((b) => test(b.name)), w = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) if (hit[si.getComponent(i, k)]) w[i] += sw.getComponent(i, k);
  return w;
}

// Splits every edge whose two ends are both `inside` at its middle (1, 2 or 3 split edges per triangle, so no
// T-junction cracks), new vertices placed on a cubic through the end normals (so the face rounds instead of staying
// faceted); skin weights merged. Gives the face sculpt below enough vertices to draw lids, nostrils and the lip line.
function subdivide(g, inside) {
  const idx = g.index.array, n0 = g.attributes.position.count, mids = new Map(), pairs = [], out = [];
  const mid = (a, b) => { if (!inside[a] || !inside[b]) return -1; const k = a < b ? a * n0 + b : b * n0 + a; let m = mids.get(k); if (m === undefined) { m = n0 + pairs.length / 2; mids.set(k, m); pairs.push(a, b); } return m; };
  for (let i = 0; i < idx.length; i += 3) {
    const v = [idx[i], idx[i + 1], idx[i + 2]], m = [mid(v[0], v[1]), mid(v[1], v[2]), mid(v[2], v[0])], n = (m[0] >= 0) + (m[1] >= 0) + (m[2] >= 0);
    if (n === 0) out.push(v[0], v[1], v[2]);
    else if (n === 3) out.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
    else if (n === 1) { const j = m.findIndex((x) => x >= 0), A = v[j], B = v[(j + 1) % 3], C = v[(j + 2) % 3], M = m[j]; out.push(A, M, C, M, B, C); }
    else { const j = m.findIndex((x) => x < 0), A = v[j], B = v[(j + 1) % 3], C = v[(j + 2) % 3], mBC = m[(j + 1) % 3], mCA = m[(j + 2) % 3]; out.push(mCA, mBC, C, A, B, mBC, A, mBC, mCA); }
  }
  const ne = pairs.length / 2; if (!ne) return g;
  const ng = new THREE.BufferGeometry(), pa = g.attributes.position, na = g.attributes.normal, e = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), A = new THREE.Vector3(), Bn = new THREE.Vector3();
  for (const [name, att] of Object.entries(g.attributes)) {
    const S = att.itemSize, arr = new att.array.constructor((n0 + ne) * S); arr.set(att.array.subarray(0, n0 * S));
    const nat = new THREE.BufferAttribute(arr, S, att.normalized);
    if (name === 'skinIndex' || name === 'skinWeight') { ng.setAttribute(name, nat); continue; }
    for (let k = 0; k < ne; k++) for (let c = 0; c < S; c++) nat.setComponent(n0 + k, c, (att.getComponent(pairs[2 * k], c) + att.getComponent(pairs[2 * k + 1], c)) / 2);
    ng.setAttribute(name, nat);
  }
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, nsi = ng.attributes.skinIndex, nsw = ng.attributes.skinWeight, acc = new Map();
  for (let k = 0; k < ne; k++) {
    acc.clear(); for (const v of [pairs[2 * k], pairs[2 * k + 1]]) for (let c = 0; c < 4; c++) { const w = sw.getComponent(v, c); if (w > 0) { const bi = si.getComponent(v, c); acc.set(bi, (acc.get(bi) || 0) + w / 2); } }
    const top = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = top.reduce((q, x) => q + x[1], 0) || 1;
    for (let c = 0; c < 4; c++) { nsi.setComponent(n0 + k, c, top[c] ? top[c][0] : 0); nsw.setComponent(n0 + k, c, top[c] ? top[c][1] / tot : 0); }
    // Hermite midpoint: (a + b) / 2 + (t_a - t_b) / 8 with the end tangents taken from the end normals
    a.fromBufferAttribute(pa, pairs[2 * k]); b.fromBufferAttribute(pa, pairs[2 * k + 1]); A.fromBufferAttribute(na, pairs[2 * k]); Bn.fromBufferAttribute(na, pairs[2 * k + 1]); e.subVectors(b, a);
    const p = a.clone().add(b).multiplyScalar(.5).addScaledVector(Bn, e.dot(Bn) / 8).addScaledVector(A, -e.dot(A) / 8);
    ng.attributes.position.setXYZ(n0 + k, p.x, p.y, p.z);
  }
  ng.setIndex(out); return ng;
}
// Muscles: ellipsoids in rest space (left side; the body is mirrored), each [centre, axis, along, across, height (m)].
// The same table drives a small real displacement of the skin and the per-pixel bump in the skin shader.
function muscles(local) {
  const N = local('neck_01'), Pl = local('pelvis'), S = local('upperarm_l'), E = local('lowerarm_l'), W = local('hand_l'), u = (N.y - Pl.y) / .571;
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), V = (x, y, z) => new THREE.Vector3(x, y, z), at = (a, b, t) => a.clone().lerp(b, t);
  return [
    [V(.088 * u, N.y - .165 * u, .088 * u), X, .075 * u, .05 * u, .011],               // pectoral
    [S.clone().add(V(.02, .028, .005)), X, .065 * u, .05 * u, .01],                       // deltoid
    [at(S, E, .5).add(V(0, .004, .03)), X, .075 * u, .032 * u, .008],                     // biceps
    [at(S, E, .45).add(V(0, -.004, -.03)), X, .085 * u, .032 * u, .006],                  // triceps
    [at(E, W, .22).add(V(0, .018, .012)), X, .07 * u, .032 * u, .006],                    // forearm (brachioradialis)
    [V(.085 * u, N.y - .005 * u, -.05 * u), V(1, -.25, 0).normalize(), .075 * u, .035 * u, .008],   // trapezius
    [V(.1 * u, N.y - .25 * u, -.065 * u), Y, .1 * u, .045 * u, .007],                    // latissimus
    [V(.072 * u, N.y - .1 * u, -.095 * u), Y, .05 * u, .04 * u, .004],                   // scapula
    [V(.112 * u, Pl.y + .13 * u, .03 * u), Y, .06 * u, .035 * u, .004],                  // external oblique
    [at(S, E, .5).add(V(0, .004, .03)), X, .03 * u, .018 * u, .003, 1],                    // biceps peak (detail only)
    [at(E, W, .5).add(V(0, -.012, .006)), X, .06 * u, .018 * u, .003, 1],                 // forearm flexors
    [V(.06 * u, N.y - .2 * u, .1 * u), V(1, .5, 0).normalize(), .045 * u, .012 * u, .0025, 1],   // lower edge of the pectoral
    // serratus: three fingers on the ribs under the arm, slanting forward and down
    ...[0, 1, 2].map((k) => [V(.118 * u, N.y - (.2 + k * .045) * u, .045 * u), V(.2, -.6, .8).normalize(), .03 * u, .011 * u, .0022, 1]),
  ].map(([c, a, l, r, h, det]) => ({ c, a, l, r, h, det })).concat([{ abs: true, y0: N.y - .3 * u, dy: .066 * u, x: .036 * u, z: .07 * u, lo: Pl.y + .06 * u, hi: N.y - .21 * u, u }]);
}
// the same table as GLSL (rest space, metres): drives a per-pixel bump on the skin so the muscle edges read at
// fighting distance without more triangles; the abdominal blocks, the linea alba and the fine detail live only here
function musGLSL(M) {
  const f = (x) => (+x).toFixed(5), v3 = (v) => `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`;
  let s = 'float hsMus(vec3 p){ vec3 q = vec3(abs(p.x), p.y, p.z), d; float h = 0., a;\n';
  for (const m of M) {
    if (m.abs) {
      s += `  if (p.z > ${f(m.z * .8)}) { float yb = smoothstep(${f(m.lo)}, ${f(m.lo + .03)}, p.y) * (1. - smoothstep(${f(m.hi)}, ${f(m.hi + .03)}, p.y));\n`;
      for (let r = 0; r < 3; r++) s += `    { float dx = (q.x - ${f(m.x)}) / ${f(.026 * m.u)}, dy = (p.y - ${f(m.y0 - r * m.dy)}) / ${f(.025 * m.u)}; h += .003 * exp(-(dx * dx + dy * dy)); }\n`;
      s += `    h -= .0018 * exp(-q.x * q.x / ${f((.007 * m.u) ** 2)}) * yb; }\n`;
      continue;
    }
    s += `  d = q - ${v3(m.c)}; a = dot(d, ${v3(m.a)}); h += ${f(m.h)} * exp(-(a * a / ${f(m.l * m.l)} + (dot(d, d) - a * a) / ${f(m.r * m.r)}));\n`;
  }
  return s + '  return h; }\n';
}
function musHeight(M, x, y, z, detail) {
  const qx = Math.abs(x); let h = 0;
  for (const m of M) {
    if (m.det && !detail) continue;
    if (m.abs) { if (!detail || z < m.z) continue; for (let r = 0; r < 3; r++) { const dx = (qx - m.x) / (.026 * m.u), dy = (y - (m.y0 - r * m.dy)) / (.025 * m.u); h += .003 * Math.exp(-(dx * dx + dy * dy)); } continue; }
    const dx = qx - m.c.x, dy = y - m.c.y, dz = z - m.c.z, a = dx * m.a.x + dy * m.a.y + dz * m.a.z, rr = dx * dx + dy * dy + dz * dz - a * a;
    h += m.h * Math.exp(-(a * a / (m.l * m.l) + rr / (m.r * m.r)));
  }
  return h;
}
// The stock long hair is a bob that stops at the jaw. Per deva it is lengthened (the lengthened part follows the neck
// and upper back, not the skull), parted into locks, swept, flared or curled. Returns extra triangles to append (braid).
function hairShape(m, style, Hy, female) {
  const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = m.skeleton.bones.map((b) => b.name);
  const bi = (n) => Math.max(0, names.indexOf(n)), iH = bi('Head'), iN = bi('neck_01'), iS = bi('spine_03');
  const cut = Hy + .015, L = { flame: 1.4, wet: 2.5, swept: 1.5, braid: 1.5, curls: 1.45, mane: 2.1 }[style] || 1, p = new THREE.Vector3();
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i); const th = Math.atan2(p.x, p.z), e = Math.max(0, cut - p.y), back = sm(.02, -.06, p.z);
    let { x, y, z } = p;
    {
      // flame: locks of uneven length (seven tongues round the head) that flare out a little; the hair shader burns their ends
      const tongue = style === 'flame' ? .5 + .5 * Math.sin(th * 7 + 1.3) : 0, LL = style === 'flame' ? 1.15 + .9 * tongue : L;
      const ny = e > 0 ? cut - e * LL : p.y, s = sm(cut, cut - .25, ny);   // how far down the back this point now hangs (the cap above the cut stays where it is)
      y = ny; x *= 1 - .4 * s * back; z -= (.035 + .02 * L) * s * back;
      if (style === 'flame') { const r = Math.hypot(x, z + .02) || 1, out = Math.min(.05, (cut - ny) * .3) * (.6 + .4 * tongue) * (1 - .5 * back); x += x / r * out; z += (z + .02) / r * out; }
      if (style === 'swept') { const tr = sm(Hy + .17, Hy - .05, p.y); z -= .07 * tr; y += .02 * tr; x *= 1 + .08 * tr; }
      if (style === 'wet' || style === 'mane') { const k = style === 'mane' ? 1.16 : .97, cl = 1 + (style === 'mane' ? .07 : .05) * Math.sin(th * 13 + p.y * 30) * sm(cut + .05, cut - .1, ny); x *= k * cl; z = (z + .02) * k * cl - .02; if (style === 'mane') y += .012 * sm(Hy + .1, Hy + .18, p.y); }
      if (style === 'curls') { const cu = .009 * Math.sin(th * 15) * Math.sin(p.y * 90) + .006; const r = Math.hypot(x, z + .02) || 1; x += x / r * cu; z += (z + .02) / r * cu; }
      if (style === 'braid') { x *= 1 - .25 * s; }
      if (s > 0) {                                     // the hanging part follows the neck and the upper back
        const wN = sm(cut, cut - .12, ny) * .6, wS = sm(cut - .1, cut - .3, ny); let wH = Math.max(0, 1 - wN - wS);
        const tot = wH + wN + wS; si.setXYZW(i, iH, iN, iS, 0); sw.setXYZW(i, wH / tot, wN / tot, wS / tot, 0);
      }
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true; si.needsUpdate = true; sw.needsUpdate = true;
  if (style !== 'braid') return;
  // Bhumi's braid: a chain of plaited lobes from the nape down the back, jasmine flowers along it (attribute hsFl)
  const P0 = [], I0 = [], U0 = [], S0 = [], W0 = [], FL = [], lobe = (cx, cy, cz, rx, ry, rz, tilt, fl, bw) => {
    const b0 = P0.length / 3, nU = 8, nV = 6;
    for (let a = 0; a <= nV; a++) for (let o = 0; o <= nU; o++) {
      const ph = a / nV * Math.PI, la = o / nU * Math.PI * 2, sx = Math.sin(ph) * Math.cos(la), sy = Math.cos(ph), sz = Math.sin(ph) * Math.sin(la);
      const yy = sy * ry, xx = sx * rx * Math.cos(tilt) - yy * Math.sin(tilt) * .3;
      P0.push(cx + xx, cy + yy, cz + sz * rz); U0.push(o / nU * .3 + .35, a / nV * .5 + .25); S0.push(...bw[0]); W0.push(...bw[1]); FL.push(fl);
    }
    for (let a = 0; a < nV; a++) for (let o = 0; o < nU; o++) { const q = b0 + a * (nU + 1) + o; I0.push(q, q + nU + 1, q + 1, q + 1, q + nU + 1, q + nU + 2); }
  };
  const top = Hy - .07, n = 11, step = female ? .036 : .04, zB = -.115;
  for (let k = 0; k < n; k++) {
    const y = top - k * step, s = k / n, bw = [[iH, iN, iS, 0], [Math.max(0, 1 - s * 3), Math.min(1, s * 3) * (1 - s), s, 0]]; const t = bw[1][0] + bw[1][1] + bw[1][2]; bw[1] = bw[1].map((v) => v / t);
    const r = .03 * (1 - s * .45), side = k % 2 ? 1 : -1;
    lobe(side * r * .35, y, zB - .012 * s - .02, r, step * .75, r * .8, side * .5, 0, bw);
    if (k % 3 === 1) for (let f = 0; f < 3; f++) { const a = f / 3 * Math.PI * 2 + k; lobe(Math.cos(a) * r * .9, y + .008, zB - .02 - .012 * s + Math.sin(a) * r * .6 - .006, .009, .009, .006, 0, 1, bw); }
  }
  lobe(0, top - n * step - .02, zB - .03, .016, .03, .014, 0, 0, [[iS, 0, 0, 0], [1, 0, 0, 0]]);                // the tassel
  const n0 = pos.count, nn = P0.length / 3, ng = new THREE.BufferGeometry();
  const cat = (name, add, S) => { const old = g.attributes[name], arr = new old.array.constructor((n0 + nn) * S); arr.set(old.array.subarray(0, n0 * S)); arr.set(add, n0 * S); ng.setAttribute(name, new THREE.BufferAttribute(arr, S, old.normalized)); };
  cat('position', P0, 3); cat('uv', U0, 2); cat('skinIndex', S0, 4); cat('skinWeight', W0, 4);
  const nrm = new Float32Array((n0 + nn) * 3); nrm.set(g.attributes.normal.array.subarray(0, n0 * 3)); ng.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const fl = new Float32Array(n0 + nn); fl.set(FL, n0); ng.setAttribute('hsFl', new THREE.BufferAttribute(fl, 1));
  ng.setIndex([...g.index.array, ...I0.map((q) => q + n0)]);
  { const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P0), 3)); t.setIndex(I0); t.computeVertexNormals(); nrm.set(t.attributes.normal.array, n0 * 3); }
  m.geometry = ng;
}

// ---- 1. sculpt -----------------------------------------------------------------------------------------------
function sculpt(ch, P) {
  const root = ch.root; root.updateMatrixWorld(true);
  const meshes = skinnedOf(root);
  for (const m of meshes) m.geometry = m.geometry.clone();      // the loader's geometry is shared between fighters
  const local = (n) => { const b = ch.bones.get(n); return b ? root.worldToLocal(b.getWorldPosition(new THREE.Vector3())) : null; };
  // the face frame: eye centres at (+-1, 0) in face units, s = half the distance between the eyes
  const eyes = meshes.find((m) => /Eye/i.test(m.material.name)), ep = eyes.geometry.attributes.position;
  let ex = 0, ey = 0, n = 0, ez = -1; for (let i = 0; i < ep.count; i++) { if (ep.getX(i) > 0) { ex += ep.getX(i); ey += ep.getY(i); n++; } ez = Math.max(ez, ep.getZ(i)); }
  const F = { s: ex / n, y: ey / n, z: ez };
  // more vertices on the front of the face (eyes to chin), before anything moves
  const hero = meshes.find((m) => /hero/i.test(m.name));
  if (hero) {
    const hp = hero.geometry.attributes.position, hw0 = boneWeights(hero, (nm) => nm === 'Head'), inside = new Uint8Array(hp.count);
    for (let i = 0; i < hp.count; i++) { const u = hp.getX(i) / F.s, v = (hp.getY(i) - F.y) / F.s; inside[i] = hw0[i] > .5 && hp.getZ(i) > F.z - .09 && Math.abs(u) < 2.5 && v > -4.4 && v < 2.2 ? 1 : 0; }
    hero.geometry = subdivide(hero.geometry, inside);
  }
  const MUS = muscles(local), Hy = local('Head').y;
  // bones whose flesh gets thicker: segment from the bone to its child
  const segs = [];
  for (const [base, k] of Object.entries(P.bulk)) for (const sfx of /^(upperarm|lowerarm|clavicle)$/.test(base) ? ['_l', '_r'] : ['']) {
    const a = local(base + sfx), b = local(CHILD[base] + (/^(upperarm|lowerarm|clavicle)$/.test(base) ? sfx : ''));
    if (a && b) segs.push({ name: base + sfx, a, ab: b.clone().sub(a), k: k - 1 });
  }
  const AMP = 1.6, G = (x, y, cx, cy, rx, ry) => AMP * Math.exp(-((x - cx) ** 2 / (rx * rx) + (y - cy) ** 2 / (ry * ry)));
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const d = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const segOf = m.skeleton.bones.map((b) => segs.find((s) => s.name === b.name) || null), headW = boneWeights(m, (nm) => nm === 'Head');
    const isHero = /hero/i.test(m.name), isBeard = /beard/i.test(m.name);
    const old = isHero ? g.attributes.normal.clone() : null, musK = isHero ? new Float32Array(pos.count) : null, nrm = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i); d.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {                   // bulk: push the flesh away from the bone it hangs on
        const w = sw.getComponent(i, k), s = w > 0 && segOf[si.getComponent(i, k)]; if (!s) continue;
        const t = Math.min(1, Math.max(0, c.copy(p).sub(s.a).dot(s.ab) / s.ab.lengthSq()));
        c.copy(s.a).addScaledVector(s.ab, t); d.addScaledVector(c.subVectors(p, c), w * s.k);
      }
      const hw = headW[i];
      if (hw > 0) {                                   // the face: smooth bumps in face units, only on the front of the head
        const u = p.x / F.s, v = (p.y - F.y) / F.s, au = Math.abs(u), sg = Math.sign(u) || 1;
        const front = sm(F.z - .1, F.z - .045, p.z) * sm(-5.2, -3.6, v) * hw, side = sm(F.z - .14, F.z - .07, p.z) * sm(-5, -3.4, v) * hw;
        let dz = P.brow * G(u, v, 0, .78, 1.9, .42) + P.brow * .4 * G(u, v, 0, .55, .45, .35) - P.socket * G(au, v, 1, .05, .62, .5)
          + P.cheek * .55 * G(au, v, 1.4, -.95, .7, .5) + P.nose * .5 * G(u, v, 0, -.5, .3, .7) + P.nose * G(u, v, 0, -1.35, .38, .35)
          + P.lips * (.8 * G(u, v, 0, -1.95, .7, .17) + G(u, v, 0, -2.32, .62, .19)) + P.chin * G(u, v, 0, -3.2, .75, .55) - P.hollow * .5 * G(au, v, 1.3, -2.0, .55, .55)
          // the finer features the subdivided face can now hold: upper and lower lid, the lip parting, nostril wings,
          // philtrum, and the fold from the nose to the mouth corner (deeper with age)
          + P.lid * (G(au, v, 1.0, .36, .6, .12) + .4 * G(au, v, 1.0, -.36, .5, .1)) - .0012 * G(u, v, 0, -2.14, .74, .05)
          + P.nose * .45 * G(au, v, .4, -1.42, .2, .16) + .0005 * G(au, v, .13, -1.72, .06, .17)
          - (.0006 + .0012 * P.age) * (G(au, v, .66, -1.62, .14, .22) + .8 * G(au, v, .84, -2.02, .13, .2));
        let dx = sg * (P.cheek * .6 * G(au, v, 1.5, -.9, .65, .5) - P.hollow * G(au, v, 1.45, -2.0, .55, .6) + P.jaw * G(au, v, 1.95, -2.75, .75, .8));
        const dy = -P.chin * .5 * G(u, v, 0, -3.4, .8, .5) + P.brow * .2 * G(u, v, 0, .8, 1.9, .4);
        d.x += dx * side; d.y += dy * front; d.z += dz * front;
        // the head's own shape: wider or narrower, a heavier jaw, a longer face (eyes, brows, hair and beard follow)
        d.x += p.x * ((P.hw - 1) + P.jw * sm(-1.4, -3.4, v)) * hw; if (v < 0) d.y += v * F.s * (P.fl - 1) * hw;
        if (isBeard && P.beardLen && v < -2.9) d.y -= (-2.9 - v) * F.s * (P.beardLen - 1);
      }
      if (isHero && hw < .5) {                         // muscle: the big masses really stand out a little
        const h = musHeight(MUS, p.x, p.y, p.z, false) * P.mus * .8 * (1 - hw * 2); musK[i] = Math.min(1, h / .002);
        d.addScaledVector(c.fromBufferAttribute(nrm, i), h);
      }
      pos.setXYZ(i, p.x + d.x, p.y + d.y, p.z + d.z);
    }
    pos.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
    g.setAttribute('hsN', weldedNormals(g));          // outline normals (and the face's new shading normals)
    if (isHero) { const nn = g.attributes.hsN, no = g.attributes.normal; for (let i = 0; i < no.count; i++) { const k = Math.min(1, headW[i] * 1.2 + musK[i] * .7); _v.fromBufferAttribute(old, i).lerp(c.fromBufferAttribute(nn, i), k).normalize(); no.setXYZ(i, _v.x, _v.y, _v.z); } no.needsUpdate = true; }
  }
  // hair and beard shapes come last (they are not skin: no outline normals needed beyond the new ones)
  for (const m of meshes) {
    if (/Hair_Long/i.test(m.name) && P.hair) { hairShape(m, P.hair, Hy, P.female); m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere(); m.geometry.setAttribute('hsN', weldedNormals(m.geometry)); }
    if (/beard/i.test(m.name) && P.beardCut) {         // only the moustache: drop what lies below the mouth
      const g = m.geometry, pa = g.attributes.position, idx = g.index.array, keep = [], vv = (i) => (pa.getY(i) - F.y) / F.s;
      for (let i = 0; i < idx.length; i += 3) if (Math.max(vv(idx[i]), vv(idx[i + 1]), vv(idx[i + 2])) > -2.25) keep.push(idx[i], idx[i + 1], idx[i + 2]);
      g.setIndex(keep);
    }
  }
  F.s *= P.hw;                                        // the eyes moved with the head's width
  return Object.assign(F, { MUS, hy: Hy + .015 });
}

// ---- 2. paint --------------------------------------------------------------------------------------------------
// Fits face units (u, v) -> canvas pixels from the head's front vertices, so we can draw the face in face units.
function faceToCanvas(hero, F, W, H) {
  const g = hero.geometry, p = g.attributes.position, uv = g.attributes.uv, hw = boneWeights(hero, (n) => n === 'Head');
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bx = [0, 0, 0], by = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    if (hw[i] < .6 || p.getZ(i) < F.z - .03) continue;
    const u = p.getX(i) / F.s, v = (p.getY(i) - F.y) / F.s; if (Math.abs(u) > 2.4 || v < -3.4 || v > 2.4) continue;
    const r = [u, v, 1], X = uv.getX(i) * W, Y = uv.getY(i) * H;
    for (let a = 0; a < 3; a++) { bx[a] += r[a] * X; by[a] += r[a] * Y; for (let b = 0; b < 3; b++) A[a][b] += r[a] * r[b]; }
  }
  const M = new THREE.Matrix3().set(...A[0], ...A[1], ...A[2]).invert().elements;          // symmetric: layout does not matter
  const sol = (b) => [0, 1, 2].map((r) => M[r] * b[0] + M[r + 3] * b[1] + M[r + 6] * b[2]);
  const [a, c, e] = sol(bx), [b, d, f] = sol(by);
  return [a, b, c, d, e, f];
}
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
function paintFace(map, hero, F, P, look, el) {
  const img = map.image, W = img.width, H = img.height, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
  const T = faceToCanvas(hero, F, W, H), face = () => g.setTransform(...T), flat = () => g.setTransform(1, 0, 0, 1, 0, 0);
  const tint = look.skin, mx = Math.max(...tint, 1);
  // colours in the canvas are multiplied by the material colour (= mx) later: divide so a painted colour shows as itself
  const col = (hex, a = 1) => { const c = new THREE.Color(hex).convertLinearToSRGB(); const k = 1 / Math.pow(mx, 1 / 2.2); return `rgba(${c.r * 255 * k | 0},${c.g * 255 * k | 0},${c.b * 255 * k | 0},${a})`; };
  const blob = (x, y, rx, ry, color, a, op = 'source-over') => { g.globalCompositeOperation = op; g.save(); g.translate(x, y); g.scale(rx, ry); const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, color.replace(/[\d.]+\)$/, a + ')')); gr.addColorStop(1, color.replace(/[\d.]+\)$/, '0)')); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore(); };
  face();
  // clean-shaven: cover the base map's stubble with skin taken from the cheek
  if (!P.beard && !P.female) { const s = g.getImageData(...(() => { const [a, b, c, d, e, f] = T; return [a * 1.3 + c * -.4 + e | 0, b * 1.3 + d * -.4 + f | 0, 1, 1]; })()).data; const sk = `rgba(${s[0]},${s[1]},${s[2]},1)`; for (const [x, y, rx, ry] of [[0, -2.6, 1.6, 1.1], [-1.5, -2.2, .8, 1.2], [1.5, -2.2, .8, 1.2], [0, -3.4, 1.2, .6], [0, -1.75, .9, .28]]) blob(x, y, rx, ry, sk, .85); }
  // the skin tint, baked in (the material colour carries the overall brightness)
  flat(); g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${tint.map((t) => Math.pow(t / mx, 1 / 2.2) * 255 | 0).join(',')})`; g.fillRect(0, 0, W, H); face();
  // contour: shadows under the cheekbones, beside the nose, in the eye crease and under the lip; light on the high planes
  const sh = 'rgba(70,30,20,1)', hi = 'rgba(255,236,210,1)', k = .55 + P.age * .25;
  for (const sg of [-1, 1]) {
    blob(sg * 1.55, -1.85, .55, .8, sh, .38 * k, 'multiply'); blob(sg * .38, -.75, .18, .55, sh, .32, 'multiply'); blob(sg * 1.0, .32, .62, .22, sh, .4, 'multiply');
    blob(sg * 2.05, .3, .45, 1.1, sh, .3, 'multiply'); blob(sg * 1.35, -.82, .5, .3, hi, .2, 'screen'); blob(sg * 1.05, .78, .55, .2, hi, .14, 'screen');
  }
  blob(0, -2.62, .5, .16, sh, .35, 'multiply'); blob(0, -.6, .14, .7, hi, .2, 'screen'); blob(0, -1.3, .16, .16, hi, .22, 'screen'); blob(0, -3.15, .4, .25, hi, .14, 'screen'); blob(0, 1.4, .9, .5, hi, .1, 'screen');
  if (P.age) { g.globalCompositeOperation = 'multiply'; g.strokeStyle = `rgba(90,50,40,${.35 * P.age})`; g.lineWidth = .05; for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(sg * .45, -1.4); g.quadraticCurveTo(sg * .95, -1.8, sg * .95, -2.4); g.stroke(); } for (const y of [1.2, 1.38]) { g.beginPath(); g.moveTo(-.7, y); g.quadraticCurveTo(0, y + .06, .7, y); g.stroke(); } }
  // beard shadow under the beard mesh, so skin never shows through it
  if (P.beard) { blob(0, -2.95, 2.1, 1.3, 'rgba(20,12,8,1)', .95, 'multiply'); blob(0, -1.85, 1.0, .3, 'rgba(20,12,8,1)', .8, 'multiply'); blob(0, -3.3, 1.3, .8, 'rgba(20,12,8,1)', .8, 'multiply'); }
  // lips: shaped fill, darker parting line, a soft highlight on the lower lip
  g.globalCompositeOperation = 'multiply'; g.fillStyle = col(P.lip, .55);
  g.beginPath(); g.moveTo(-.72, -2.15); g.bezierCurveTo(-.4, -1.92, -.15, -1.9, 0, -1.98); g.bezierCurveTo(.15, -1.9, .4, -1.92, .72, -2.15); g.bezierCurveTo(.4, -2.52, -.4, -2.52, -.72, -2.15); g.fill();
  g.globalCompositeOperation = 'source-over'; g.strokeStyle = col(P.lip, .9); g.lineWidth = .085; g.beginPath(); g.moveTo(-.7, -2.15); g.quadraticCurveTo(0, -2.2, .7, -2.15); g.stroke();
  blob(0, -2.3, .3, .07, hi, .1, 'screen');
  // kohl: almond liner with a wing at the outer corner, thinner on the lower lid
  g.globalCompositeOperation = 'source-over'; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const sg of [-1, 1]) {
    g.strokeStyle = 'rgba(12,8,8,.92)'; g.lineWidth = P.kohl;
    g.beginPath(); g.moveTo(sg * .5, -.02); g.bezierCurveTo(sg * .7, .22, sg * 1.2, .26, sg * 1.5, .06); g.lineTo(sg * 1.75, .18); g.stroke();
    g.lineWidth = P.kohl * .45; g.beginPath(); g.moveTo(sg * .6, -.08); g.bezierCurveTo(sg * .85, -.22, sg * 1.25, -.2, sg * 1.5, .04); g.stroke();
  }
  // brows: tapered, thick at the inner end; tilt sets the mood (fierce, level, sharp, arched)
  g.fillStyle = 'rgba(14,9,8,.95)';
  for (const sg of [-1, 1]) {
    const y0 = .6, t = P.browTilt, a = P.browArch, w = P.browW;
    g.beginPath(); g.moveTo(sg * .32, y0 - .02); g.bezierCurveTo(sg * .8, y0 + w + t * .3, sg * 1.3, y0 + a + t * .45, sg * 1.78, y0 + t * .55);
    g.bezierCurveTo(sg * 1.3, y0 + a * .7 + t * .3, sg * .8, y0 + t * .05, sg * .32, y0 - .2); g.fill();
  }
  // tilak on the forehead
  const tl = P.tilak;
  // (the crown band comes down to about v = 1.4, so the marks stay between the brows and the band)
  if (tl === 'fire') { g.fillStyle = col('#ffc23a', .95); for (const y of [1.0, 1.12, 1.24]) { g.beginPath(); g.ellipse(0, y, .62, .035, 0, 0, 7); g.fill(); } g.fillStyle = col('#d01018', 1); g.beginPath(); g.moveTo(0, 1.36); g.quadraticCurveTo(.13, 1.0, 0, .74); g.quadraticCurveTo(-.13, 1.0, 0, 1.36); g.fill(); }
  else if (tl === 'water') { g.strokeStyle = col('#f4f8ff', .95); g.lineWidth = .08; g.beginPath(); g.moveTo(-.24, 1.38); g.lineTo(-.18, .9); g.quadraticCurveTo(0, .74, .18, .9); g.lineTo(.24, 1.38); g.stroke(); g.fillStyle = col('#d01018', 1); g.fillRect(-.04, .88, .08, .48); }
  else if (tl === 'wind') { g.fillStyle = col('#f6fbff', .95); for (const y of [1.0, 1.12, 1.24]) { g.beginPath(); g.ellipse(0, y, .62, .03, 0, 0, 7); g.fill(); } g.fillStyle = col('#16a890', 1); g.beginPath(); g.arc(0, .84, .09, 0, 7); g.fill(); }
  else if (tl === 'storm') {                          // a vertical eye of gold (Indra's thousand eyes) over a red dot
    g.strokeStyle = col('#ffc83a', .95); g.lineWidth = .06; g.beginPath(); g.moveTo(0, 1.36); g.quadraticCurveTo(.2, 1.08, 0, .8); g.quadraticCurveTo(-.2, 1.08, 0, 1.36); g.stroke();
    g.fillStyle = col('#2a2a8a', 1); g.beginPath(); g.arc(0, 1.08, .06, 0, 7); g.fill(); g.fillStyle = col('#d01018', 1); g.beginPath(); g.arc(0, .7, .055, 0, 7); g.fill();
  } else if (tl === 'shade') {                        // three bands of ash with a crimson dot: severe, not ornate
    g.fillStyle = col('#d8d2c4', .9); for (const y of [.98, 1.1, 1.22]) { g.beginPath(); g.ellipse(0, y, .58, .028, 0, 0, 7); g.fill(); } g.fillStyle = col('#b0101a', 1); g.beginPath(); g.arc(0, 1.1, .075, 0, 7); g.fill();
  }
  else { g.fillStyle = col('#c8101a', 1); g.beginPath(); g.arc(0, .8, .09, 0, 7); g.fill(); g.strokeStyle = col('#c8101a', 1); g.lineWidth = .06; g.beginPath(); g.moveTo(0, .95); g.lineTo(0, 1.38); g.moveTo(-.2, 1.34); g.quadraticCurveTo(-.18, 1.04, 0, 1.0); g.quadraticCurveTo(.18, 1.04, .2, 1.34); g.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.wrapS = map.wrapS; tex.wrapT = map.wrapT;
  return { tex, mx };
}
const faceCache = new Map();
// Eyes: sclera, an iris with radial fibres and a dark limbal ring, pupil, catch-light; the glow map lights the iris only.
const eyeCache = new Map();
function eyeTextures(el, P) {
  if (eyeCache.has(el)) return eyeCache.get(el);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = 256; return [c, c.getContext('2d')]; };
  const [c1, g] = mk(), [c2, e] = mk(), cx = 128, cy = 128, R = 30;
  const sc = g.createRadialGradient(cx, cy, 20, cx, cy, 128); sc.addColorStop(0, '#f4ece4'); sc.addColorStop(.5, '#e2d2c8'); sc.addColorStop(1, '#9a6a60'); g.fillStyle = sc; g.fillRect(0, 0, 256, 256);
  const ir = g.createRadialGradient(cx, cy, 6, cx, cy, R); ir.addColorStop(0, P.iris[0]); ir.addColorStop(.55, P.iris[1]); ir.addColorStop(1, P.iris[2]);
  g.fillStyle = ir; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2 + Math.sin(i * 7.3) * .03, r0 = 11 + (i % 3) * 2, r1 = R - 3 - (i % 5); g.strokeStyle = i % 2 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.28)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke(); }
  g.strokeStyle = 'rgba(10,6,4,.85)'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, R - 1.5, 0, 7); g.stroke();
  g.fillStyle = '#060404'; g.beginPath(); g.arc(cx, cy, 10, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.arc(cx - 9, cy - 10, 5, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(cx + 8, cy + 9, 2.2, 0, 7); g.fill();
  e.fillStyle = '#000'; e.fillRect(0, 0, 256, 256); const eg = e.createRadialGradient(cx, cy, 9, cx, cy, R + 4); eg.addColorStop(0, '#000'); eg.addColorStop(.35, '#fff'); eg.addColorStop(.85, '#888'); eg.addColorStop(1, '#000'); e.fillStyle = eg; e.beginPath(); e.arc(cx, cy, R + 4, 0, 7); e.fill();
  const t = [new THREE.CanvasTexture(c1), new THREE.CanvasTexture(c2)]; t[0].colorSpace = THREE.SRGBColorSpace; for (const x of t) x.flipY = false;
  eyeCache.set(el, t); return t;
}

// ---- 3. shading ------------------------------------------------------------------------------------------------
const NOISE = `
float hsH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float hsNz(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hsH(i), hsH(i + vec3(1,0,0)), f.x), mix(hsH(i + vec3(0,1,0)), hsH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hsH(i + vec3(0,0,1)), hsH(i + vec3(1,0,1)), f.x), mix(hsH(i + vec3(0,1,1)), hsH(i + vec3(1,1,1)), f.x), f.y), f.z); }
float hsF(vec3 p){ return hsNz(p) * .55 + hsNz(p * 2.03 + 7.1) * .3 + hsNz(p * 4.1 + 3.3) * .15; }
float hsRidge(float n, float w){ float fw = fwidth(n) * 1.2; return 1. - smoothstep(0., w + fw, abs(n - .5)); }`;
// wrap lighting with a warm terminator: red light wraps further round the form than blue (cheap subsurface look)
const WRAP = THREE.ShaderChunk.lights_physical_pars_fragment.replace('vec3 irradiance = dotNL * directLight.color;',
  `vec3 irradiance = dotNL * directLight.color;
  #ifdef HS_SKIN
  float hsNL = dot( geometryNormal, directLight.direction );
  vec3 hsIrr = directLight.color * mix( vec3( dotNL ), clamp( ( vec3( hsNL ) + vec3( .5, .26, .16 ) ) / vec3( 1.5, 1.26, 1.16 ), 0., 1. ), .85 );
  #else
  vec3 hsIrr = irradiance;
  #endif`)
  // only the DIFFUSE light wraps. The specular term divides by (N.L + N.V): fed with wrapped light where N.L is 0 it
  // returned thousands of times white along silhouettes (white flecks at lips and chin, and a bloom blow-out)
  .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF', 'reflectedLight.directDiffuse += hsIrr * diffuseBRDF');
if (!WRAP.includes('hsIrr * diffuseBRDF')) console.warn('heroskin: the wrap-light patch did not find its place in this three.js version');
const MARKS = {                                       // per element: the pattern (0..1) at rest position p
  fire: `float hsMark(vec3 p){ float body = smoothstep(.95, 1.02, p.y) * (1. - smoothstep(1.47, 1.53, p.y)) * (1. - smoothstep(.72, .78, abs(p.x)));
    return body * hsRidge(hsF(p * vec3(11., 7., 11.)), .028) * (.55 + .45 * hsNz(p * 3.)); }`,
  water: `float hsMark(vec3 p){ float arm = smoothstep(.3, .36, abs(p.x)) * (1. - smoothstep(.7, .74, abs(p.x))) + smoothstep(1.3, 1.36, p.y) * (1. - smoothstep(1.44, 1.5, p.y)) * smoothstep(.12, .2, abs(p.x)) * (1. - smoothstep(.3, .36, abs(p.x)));
    float b = sin(abs(p.x) * 70. + sin(p.y * 90. + p.z * 60.) * 1.6); float fw = fwidth(b) * 1.2; return min(arm, 1.) * (1. - smoothstep(0., .22 + fw, abs(b - .8))); }`,
  wind: `float hsMark(vec3 p){ float arm = smoothstep(.2, .26, abs(p.x)) * (1. - smoothstep(.72, .76, abs(p.x)));
    float a = atan(p.z, p.y - 1.42); float b = sin(a * 2. - abs(p.x) * 48.); float fw = fwidth(b) * 1.2; return arm * (1. - smoothstep(0., .14 + fw, abs(b - .85))); }`,
  // Indra's "thousand eyes": rows of small eye shapes (lens + iris) round the arms and across the chest
  storm: `float hsEye(vec2 c){ vec2 q = fract(c) * 2. - 1.; float lens = abs(q.y) - .5 * (1. - q.x * q.x); float fw = fwidth(lens) * 1.5;
      return (1. - smoothstep(0., .06 + fw, abs(lens))) * step(abs(q.x), .95) + (1. - smoothstep(.16, .2 + fw, length(q))); }
    float hsMark(vec3 p){ float arm = smoothstep(.24, .3, abs(p.x)) * (1. - smoothstep(.7, .74, abs(p.x)));
      float chest = smoothstep(1.27, 1.31, p.y) * (1. - smoothstep(1.42, 1.46, p.y)) * (1. - smoothstep(.17, .21, abs(p.x))) * step(0., p.z);
      vec2 ca = vec2(abs(p.x) * 16., atan(p.z, p.y - 1.42) * 1.8 + floor(abs(p.x) * 16.) * .5), cc = vec2(p.x * 22. + .5, p.y * 22.);
      return clamp(arm * hsEye(ca) + chest * hsEye(cc), 0., 1.) * .8; }`,
  // Yama: the wheel of dharma on the chest and fine bands of the noose wound round the forearms
  shade: `float hsMark(vec3 p){ vec2 c = vec2(p.x, p.y - 1.33); float r = length(c), a = atan(c.x, c.y); float fw = fwidth(r) * 1.5;
      float wheel = (1. - smoothstep(0., .005 + fw, abs(r - .075))) + (1. - smoothstep(0., .004 + fw, abs(r - .03)))
        + step(r, .075) * step(.03, r) * (1. - smoothstep(.04, .1 + fwidth(a) * 3., abs(fract(a / 6.2832 * 8.) - .5) * 6.2832 / 8. * r * 20.));
      float arm = smoothstep(.42, .46, abs(p.x)) * (1. - smoothstep(.66, .7, abs(p.x)));
      float b = sin(abs(p.x) * 160. + atan(p.z, p.y - 1.42) * 2.); float fb = fwidth(b) * 1.2;
      return clamp(wheel * step(0., p.z) + arm * (1. - smoothstep(0., .25 + fb, abs(b - .9))), 0., 1.) * .85; }`,
  earth: `float hsMark(vec3 p){ float arm = smoothstep(.24, .3, abs(p.x)) * (1. - smoothstep(.72, .76, abs(p.x))) + smoothstep(1.32, 1.38, p.y) * (1. - smoothstep(1.43, 1.48, p.y)) * (1. - smoothstep(.2, .26, abs(p.x)));
    return min(arm, 1.) * hsRidge(hsF(p * vec3(6., 9., 6.)), .03); }`,
};
function skinShader(m, U, el, low, mus) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U); sh.defines = { ...sh.defines, HS_SKIN: '' };
    sh.vertexShader = 'varying vec3 vRest;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = 'varying vec3 vRest;\nuniform vec3 uMarkCol, uRimCol, uFaceCol, uFace, uFlashCol; uniform float uMark, uRim, uFaceGlow, uFlash, uMus;\n' + NOISE + (low ? 'float hsMark(vec3 p){ return 0.; }' : MARKS[el]) + '\n' + (low ? '' : mus) + sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', WRAP)
      // muscle definition: the rest-space height field as a bump (screen-space derivatives, so it works in any pose)
      .replace('#include <normal_fragment_maps>', low ? '#include <normal_fragment_maps>' : `#include <normal_fragment_maps>
      { float hsHm = hsMus(vRest) * uMus; vec3 hsSx = dFdx(-vViewPosition), hsSy = dFdy(-vViewPosition), hsR1 = cross(hsSy, normal), hsR2 = cross(normal, hsSx);
        float hsDet = dot(hsSx, hsR1) * faceDirection; vec3 hsG = sign(hsDet) * (dFdx(hsHm) * hsR1 + dFdy(hsHm) * hsR2);
        vec3 hsNb = normalize(abs(hsDet) * normal - hsG); if (dot(hsNb, hsNb) > .5 && abs(hsDet) > 1e-12) normal = hsNb; }`)
      // the base roughness map has near-mirror texels (lips, nails): under the sun they flash to thousands of times white, which shows as white flecks and feeds bloom
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n      roughnessFactor = max(roughnessFactor, .38);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float hsM = hsMark(vRest); diffuseColor.rgb *= 1. - hsM * .3;
      if (!gl_FrontFacing) diffuseColor.rgb *= .2;   // inside of the mouth: dark, not a lit seam between the lips
      float hsNV = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
      float hsFace = 1. - smoothstep(.03, .12, length((vRest - uFace) * vec3(1., .75, 1.6)));
      totalEmissiveRadiance += uMarkCol * hsM * uMark + uRimCol * pow(1. - hsNV, 3.) * uRim * (.15 + .85 * smoothstep(.08, .2, length((vRest - uFace) * vec3(1., .75, 1.6))))   // softer rim on the face: full, it drew a pale mask edge round the jaw
        + diffuseColor.rgb * uFaceCol * hsFace * uFaceGlow * (.4 + .6 * hsNV) + uFlashCol * uFlash * (diffuseColor.rgb * 1.6 + .12);   // the hit flash keeps the form readable`);
  };
  m.customProgramCacheKey = () => 'hs-skin4-' + el + (low ? '-low' : '');
}
// fire: Agni's hair burns toward its tips (the flared tongues hairShape makes below the cut at hy)
function hairShader(m, U, key, fire = 0, hy = 0) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vRest;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = 'varying vec3 vRest;\nuniform vec3 uHairSpec, uRimCol; uniform float uRim, uMark;\n' + (fire ? NOISE + '\n' : '') + sh.fragmentShader.replace('#include <opaque_fragment>', `
      { vec3 V = normalize(vViewPosition), T = (viewMatrix * vec4(0., -1., 0., 0.)).xyz; T = normalize(T - normal * dot(normal, T) + 1e-4);
        vec3 L = normalize((viewMatrix * vec4(.35, 1., .45, 0.)).xyz), Hh = normalize(L + V);
        float sh = (diffuseColor.r + diffuseColor.g - .2) * .6, th = dot(T, Hh) + sh, th2 = dot(T, Hh) + sh - .25;   // two lobes: white and tinted
        float lit = clamp(dot(normal, L) * .5 + .55, 0., 1.);
        outgoingLight += uHairSpec * (pow(sqrt(max(0., 1. - th * th)), 120.) * .5 + pow(sqrt(max(0., 1. - th2 * th2)), 24.) * .18 * diffuseColor.rgb * 3.) * lit;
        outgoingLight += uRimCol * pow(1. - clamp(dot(normal, V), 0., 1.), 4.) * uRim * .6; }
      ${fire ? `{ float hsT = smoothstep(${(hy - .1).toFixed(3)}, ${(hy - .26).toFixed(3)}, vRest.y), hsN = hsF(vRest * vec3(46., 14., 46.) + vec3(0., uMark * .3, 0.));
        float hsK = smoothstep(.62, .82, hsN + hsT * .55 - .25);                 // licks of flame climbing into the dark locks
        outgoingLight = mix(outgoingLight, mix(vec3(1., .22, .02), vec3(1.5, 1., .35), smoothstep(.75, 1.05, hsN + hsT * .3)) * (1.6 + uMark * .4), hsK); }` : ''}
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hs-hair-' + key + (fire ? '-fire' : '');
}
function clothShader(m, U, key, hem, top) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uHem: { value: hem }, uTop: { value: top } });
    sh.vertexShader = 'varying vec3 vRest;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = 'varying vec3 vRest;\nuniform float uHem, uTop;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      // r6: no real silk reflects 90% of light; pale cloth (Varuna's white) under a strong sun clipped flat white. Cap the albedo, hue kept
      diffuseColor.rgb *= min(1., .72 / max(max(diffuseColor.r, diffuseColor.g), max(diffuseColor.b, 1e-4)));
      // woven silk: a fine cross weave that fades out before it can shimmer at a distance
      float hsW = sin(vRest.y * 1400.) * sin((vRest.x + vRest.z) * 1400.); float hsWf = 1. - smoothstep(.5, 2.5, fwidth(vRest.y * 1400.));
      diffuseColor.rgb *= 1. + hsW * .06 * hsWf;
      // embroidered gold border: a band at the hem (and the top edge) with edge lines and a repeating lozenge
      float hsY = vRest.y - uHem, hsB = 1. - smoothstep(.068, .072, hsY), hsT = smoothstep(uTop - .045, uTop - .041, vRest.y); float hsBand = max(hsB, hsT);
      float hsE = (1. - smoothstep(.004, .007, abs(hsY - .066))) + (1. - smoothstep(.004, .007, abs(hsY - .012)));
      vec2 hsQ = vec2((vRest.x * 1.3 + vRest.z) * 34., hsY * 26.); float hsL = 1. - smoothstep(.28, .34, abs(fract(hsQ.x) - .5) + abs(fract(hsQ.y + .5) - .5));
      vec3 hsGold = vec3(1., .66, .2) * (.55 + .45 * hsL) * (1. - hsE * .55);
      diffuseColor.rgb = mix(diffuseColor.rgb, hsGold, hsBand);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .85, hsBand);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .32, hsBand);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.5) * .3 * (1. - hsBand) * (1. - metalnessFactor);   // silk sheen`);
  };
  m.customProgramCacheKey = () => 'hs-cloth2-' + key;
}
// Ink outline: the mesh again, back faces only, pushed out along welded normals by a width that grows with distance
// (so it stays about the same on screen), capped so thin parts do not balloon far away.
// All the outlined meshes become ONE ink draw: their geometries are joined and their skeletons laid end to end (each
// source keeps its own bone inverses, so the mixed bind poses of body, garments, hair and beard all hold).
function mergedInk(meshes, color, F) {
  const ref = meshes[0], refInv = ref.bindMatrix.clone().invert(), bones = [], inv = [], pos = [], hn = [], si = [], sw = [], idx = [], M = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const o of meshes) {
    const g = o.geometry, p = g.attributes.position, n = g.attributes.hsN, a = g.attributes.skinIndex, w = g.attributes.skinWeight, base = pos.length / 3, b0 = bones.length;
    M.multiplyMatrices(refInv, o.bindMatrix); const same = M.equals(new THREE.Matrix4());
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); if (!same) v.applyMatrix4(M); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i); if (!same) v.transformDirection(M); hn.push(v.x, v.y, v.z);
      si.push(a.getX(i) + b0, a.getY(i) + b0, a.getZ(i) + b0, a.getW(i) + b0); sw.push(w.getX(i), w.getY(i), w.getZ(i), w.getW(i));
    }
    const ix = g.index ? g.index.array : null, cnt = ix ? g.index.count : p.count;
    for (let i = 0; i < cnt; i++) idx.push((ix ? ix[i] : i) + base);
    bones.push(...o.skeleton.bones); inv.push(...o.skeleton.boneInverses);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('hsN', new THREE.Float32BufferAttribute(hn, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(idx);
  const o = outlineOf({ geometry: g, skeleton: new THREE.Skeleton(bones, inv), bindMatrix: ref.bindMatrix }, color, F);
  return o;
}
function outlineOf(mesh, color, F) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFaceZ = { value: new THREE.Vector3(F.s, F.y, F.z) };
    sh.vertexShader = 'attribute vec3 hsN;\nuniform vec3 uFaceZ;\n' + sh.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>
      vec3 hsn = hsN;
      #ifdef USE_SKINNING
        hsn = (skinMatrix * vec4(hsn, 0.)).xyz;
      #endif
      float hsd = length(cameraPosition - (modelMatrix * vec4(transformed, 1.)).xyz);
      // no ink inside the face (nostrils, lips, eye sockets would catch it): there the hull sinks under the skin
      vec2 hsf = vec2(position.x / uFaceZ.x, (position.y - uFaceZ.y) / uFaceZ.x);
      float hsIn = (1. - smoothstep(1.5, 2.1, abs(hsf.x))) * (1. - smoothstep(1.6, 2.4, hsf.y)) * smoothstep(-4.6, -3.8, hsf.y) * smoothstep(uFaceZ.z - .06, uFaceZ.z - .03, position.z);
      transformed += normalize(hsn) * mix(clamp(hsd * .0013, .0007, .016), -.003, hsIn);`);
  };
  m.customProgramCacheKey = () => 'hs-ink';
  const o = new THREE.SkinnedMesh(mesh.geometry, m); o.name = 'ink';          // no 'hero' in the name: regalia looks the body up by name
  o.bind(mesh.skeleton, mesh.bindMatrix); o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false;
  return o;
}

// The whole hero skin. Call on a fresh character, before adorn(). Returns the materials (all of them, for dispose),
// the silk materials setColor() tints, and per frame update(dt, s, flash 0..1).
export function heroSkin(ch, look, el, quality = 'high') {
  const P = DEVA[el] || DEVA.fire, low = quality === 'low';
  const F = sculpt(ch, P);
  const U = { uMarkCol: { value: new THREE.Color(P.mark) }, uMark: { value: .24 }, uRimCol: { value: new THREE.Color(P.rim) }, uRim: { value: .4 },
    uFaceCol: { value: new THREE.Color(P.faceGlow) }, uFaceGlow: { value: .2 }, uFace: { value: new THREE.Vector3(0, F.y - F.s * .9, F.z + .01) },
    uFlashCol: { value: new THREE.Color(look.glow) }, uFlash: { value: 0 }, uMus: { value: 6 * P.mus }, uHairSpec: { value: new THREE.Color(P.hairSpec) } };
  const mats = [], clothMats = [], eyeMats = [], inks = [], ink = new THREE.Color(P.ink).multiplyScalar(.16);
  for (const o of skinnedOf(ch.root)) {
    const m = o.material = o.material.clone(); mats.push(m); m.envMapIntensity = .6;
    if (/Eye/i.test(m.name)) { const [t, gl] = eyeTextures(el, P); m.map = t; m.emissiveMap = gl; m.emissive.set(P.eye); m.emissiveIntensity = .9; m.roughness = .12; m.normalScale.set(.4, .4); eyeMats.push(m); continue; }
    if (/Peasant|Ranger/i.test(m.name)) {
      if (look.top && /Body/.test(o.name)) { m.color.set(look.top); m.userData.fixed = true; if (look.topMetal) { m.metalness = .9; m.roughness = .38; m.userData.keepMetal = true; } } else clothMats.push(m);
      m.map = null; if (!m.userData.keepMetal) { m.roughness = .5; m.metalness = 0; } m.roughnessMap = null; m.metalnessMap = null; m.aoMap = null;   // plain bright silk: keep only the folds (normal map)
      const bb = o.geometry.boundingBox; clothShader(m, U, el + o.name, bb.min.y, /Body/.test(o.name) ? bb.max.y : 9);
    } else if (/Hair/i.test(m.name)) {
      m.color.set(look.hairC); if (look.hairGlow) { m.emissive.set(look.hairGlow); m.emissiveIntensity = (look.hairGlowK ?? .9) * .6; }
      if (/^Eyebrows/.test(o.name)) { o.visible = false; continue; }           // the brows are painted (sharper, shaped per deva)
      m.roughness = .55; hairShader(m, U, el, P.hair === 'flame' && /Hair_Long/.test(o.name) ? 1 : 0, F.hy);
    } else if (/Hero|Regular|Superhero/i.test(m.name)) {
      if (!faceCache.has(el)) faceCache.set(el, paintFace(m.map, o, F, P, look, el));   // same deva, same face: paint once
      const { tex, mx } = faceCache.get(el); m.map = tex; m.color.setScalar(mx);
      m.emissive.set(0); m.emissiveMap = null; m.normalScale.set(1.35, 1.35); m.roughnessMap = null; m.roughness = .6; skinShader(m, U, el, low, musGLSL(F.MUS));
      m.side = THREE.FrontSide;                       // two-sided, the inside of the mouth showed as a white line between the lips
    }
    if (!low) inks.push(o);
  }
  if (inks.length) { const h = mergedInk(inks, ink, F); inks[0].parent.add(h); mats.push(h.material); }
  let power = 0, rage = 0;
  return {
    mats, clothMats, face: F,
    // wrath 0..1 (ROUND4.md section 3): glowing eyes, the markings at full, a stronger rim and inner light of the face
    setRage(k) { rage = Math.max(0, Math.min(1, +k || 0)); },
    update(dt, s, flash = 0) {
      const want = Math.max(CALM.test(s.act || '') ? 0 : 1, Math.min(1, +s.charge || 0));   // casting, or a held charge (0..1)
      power += (want - power) * (1 - Math.exp(-dt * (want > power ? 10 : 3)));
      const pulse = rage > .01 ? .85 + .15 * Math.sin(performance.now() * .006) : 1;
      // r6: lowered (was mark .32 + max(power * 2.4, rage * 1.6), rim .55 + power * .5 + rage * .3, face .28 + rage * .35, eyes + rage * 3.2):
      // the added light washed the skin texture out, and in wrath it clipped a quarter of the body to white
      // r6 (devas pass): wrath markings .95 -> .65, face .18 -> .1, eyes 1.8 -> 1.2: measured, wrath still lifted Vayu's head mean 101 -> 171
      // (the skin's share about 13 of it); the markings still glow and pulse, the eyes still burn, the face keeps its shading
      U.uMark.value = .24 + Math.max(power * 1.5, rage * .65 * pulse); U.uRim.value = .4 + power * .35 + rage * .2; U.uFlash.value = flash * 1.6;
      U.uFaceGlow.value = .2 + rage * .1;
      for (const m of eyeMats) m.emissiveIntensity = .9 + rage * 1.2 * pulse;
    },
  };
}
