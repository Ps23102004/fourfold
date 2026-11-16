// FOURFOLD — destructible scenery (docs/ROUND4.md section 6). One manager per arena: carved props drawn as instances of
// seven shared primitives (one material, per-instance tint, crack and char values), damage stages, toppling, fire, and
// collapse into rigid bodies that tumble and settle on the arena's collider boxes. Everything a client sees follows from
// (prop id, stage, blow direction), so clients agree on a collapse without sending bodies.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fractureBox, fractureCyl, rand } from './fracture.js';

const G = 30, CAP = 600, TAU = Math.PI * 2, PI = Math.PI;
export const HP = { jar: 15, crate: 40, urn: 40, lamp: 60, stall: 80, cart: 80, tree: 90, rock: 100, wall: 110, pillar: 130, shrine: 150, statue: 160, idol: 160, arch: 200, custom: 100 };
export const KINDS = Object.keys(HP);
const TOPPLE = { pillar: 1, tree: 1, lamp: 1, statue: 1 }, BURNS = { tree: 1, stall: 1, cart: 1, crate: 1 };
// realm palettes; an arena passes its own `style` (or one of these names)
export const STYLES = {
  mandir: { stone: '#c8a982', stone2: '#9c8366', wood: '#7b5236', bark: '#5b4130', leaf: '#4d7a34', metal: '#c99a45', clay: '#b0603d', cloth: '#c0392b' },
  swarga: { stone: '#ece6da', stone2: '#cfc4b0', wood: '#9a6a3e', bark: '#7a5a44', leaf: '#5e9a4a', metal: '#e3b850', clay: '#d08a5e', cloth: '#e6a52e' },
  naraka: { stone: '#4a4040', stone2: '#2f2828', wood: '#3a2a22', bark: '#2a201c', leaf: '#4a3a2a', metal: '#8a6a40', clay: '#6a3424', cloth: '#5a1a18' },
  kailash: { stone: '#9ea3a8', stone2: '#7a7f86', wood: '#6a4a34', bark: '#4a3a30', leaf: '#2f5a3e', metal: '#b8a070', clay: '#8a5a44', cloth: '#a03030', snow: '#eef2f6' },
  samudra: { stone: '#d8c4a0', stone2: '#b49c7c', wood: '#8a6440', bark: '#6a5038', leaf: '#4f8a3a', metal: '#c4a050', clay: '#c07050', cloth: '#2a7ab0' },
};
const MATI = { stone: 0, stone2: 0, snow: 0, wood: 1, bark: 1, leaf: 2, metal: 3, clay: 4, cloth: 5 };
const PRIMS = ['box', 'flute', 'cyl', 'taper', 'cone', 'blob', 'vessel'], ROUND = { flute: 1, cyl: 1, taper: 1, vessel: 1 };

// ---------- prop shapes: [prim, x, y, z, sx, sy, sz, mat, flags, rx, ry, rz]; flags: u upper (topples), l lost at stage 2, b bitten at stage 2, f fuel (burns away), s shell
const P = (prim, x, y, z, sx, sy, sz, mat, fl = '', rx = 0, ry = 0, rz = 0) => [prim, x, y, z, sx, sy, sz, mat, fl, rx, ry, rz];
function shape(kind, v, R) {
  const o = [];
  if (kind === 'pillar') {
    o.push(P('box', 0, 0.175, 0, 0.95, 0.35, 0.95, 'stone2'), P('cyl', 0, 0.42, 0, 0.84, 0.14, 0.84, 'stone'), P('cyl', 0, 0.53, 0, 0.74, 0.08, 0.74, 'stone2', 'u'),
      P('flute', 0, 2.03, 0, 0.66, 2.92, 0.66, 'stone', 'ub'), P('cyl', 0, 3.55, 0, 0.74, 0.12, 0.74, 'stone2', 'u'), P('cyl', 0, 3.7, 0, 0.86, 0.18, 0.86, 'stone', 'ul'),
      P('box', 0, 3.89, 0, 0.98, 0.2, 0.98, 'stone2', 'ul'), P('box', 0, 4.06, 0, 1.5, 0.14, 0.32, 'stone', 'ul'), P('box', 0, 4.06, 0, 0.32, 0.14, 1.5, 'stone', 'ul'));
    return { parts: o, w: 0.95, d: 0.95, h: 4.13, hinge: 0.6 };
  }
  if (kind === 'lamp') {    // a deepastambha: stone post with tiers of lamp rings and a brass bowl
    o.push(P('box', 0, 0.15, 0, 0.62, 0.3, 0.62, 'stone2'), P('cyl', 0, 0.36, 0, 0.42, 0.12, 0.42, 'stone'), P('taper', 0, 1.62, 0, 0.3, 2.4, 0.3, 'stone', 'ub'));
    [1.2, 1.75, 2.3].forEach((y, i) => o.push(P('cyl', 0, y, 0, 0.78 - i * 0.14, 0.07, 0.78 - i * 0.14, 'stone2', i === 2 ? 'ul' : 'u')));
    o.push(P('vessel', 0, 2.95, 0, 0.36, 0.22, 0.36, 'metal', 'ul'), P('cone', 0, 3.15, 0, 0.12, 0.22, 0.12, 'metal', 'ul'));
    return { parts: o, w: 0.62, d: 0.62, h: 3.26, hinge: 0.42 };
  }
  if (kind === 'statue') {  // a seated deva in padmasana on a lotus, hands in the lap, crowned, with a prabha behind
    o.push(P('box', 0, 0.45, 0, 1.2, 0.9, 1.0, 'stone2'), P('box', 0, 0.95, 0, 1.32, 0.12, 1.12, 'stone'), P('cyl', 0, 1.09, 0, 1.06, 0.16, 0.9, 'stone', 'u'),
      P('blob', 0, 1.3, 0.06, 1.0, 0.3, 0.62, 'stone', 'u'), P('taper', 0, 1.74, 0, 0.5, 0.62, 0.34, 'stone', 'u', 0, 0, PI),
      P('blob', 0, 2.03, 0, 0.74, 0.28, 0.4, 'stone', 'u'), P('cyl', -0.34, 1.78, 0.04, 0.15, 0.56, 0.15, 'stone', 'u', 0.2, 0, -0.3), P('cyl', 0.34, 1.78, 0.04, 0.15, 0.56, 0.15, 'stone', 'ul', 0.2, 0, 0.3),
      P('blob', 0, 1.46, 0.24, 0.34, 0.12, 0.22, 'stone', 'u'), P('cyl', 0, 2.22, 0, 0.16, 0.14, 0.16, 'stone', 'u'), P('blob', 0, 2.42, 0.02, 0.3, 0.36, 0.32, 'stone', 'ul'),
      P('cone', 0, 2.72, 0.0, 0.24, 0.32, 0.24, 'metal', 'ul'), P('cyl', 0, 2.3, -0.3, 1.0, 0.06, 1.0, 'stone2', 'u', PI / 2));
    return { parts: o, w: 1.32, d: 1.12, h: 2.9, hinge: 1.0 };
  }
  if (kind === 'idol') {    // a standing bronze murti on a lotus pedestal, framed by its arch
    o.push(P('box', 0, 0.14, 0, 0.66, 0.28, 0.56, 'stone2'), P('cyl', 0, 0.36, 0, 0.56, 0.16, 0.5, 'stone'), P('cyl', -0.07, 0.68, 0, 0.11, 0.5, 0.11, 'metal'), P('cyl', 0.07, 0.68, 0, 0.11, 0.5, 0.11, 'metal'),
      P('taper', 0, 1.0, 0, 0.3, 0.3, 0.2, 'metal', '', 0, 0, PI), P('blob', 0, 1.15, 0, 0.36, 0.14, 0.2, 'metal'), P('cyl', -0.2, 1.0, 0.02, 0.07, 0.34, 0.07, 'metal', 'l', 0, 0, 0.15),
      P('cyl', 0.2, 1.0, 0.02, 0.07, 0.34, 0.07, 'metal', '', 0, 0, -0.15), P('blob', 0, 1.3, 0, 0.17, 0.2, 0.18, 'metal', 'l'), P('cone', 0, 1.46, 0, 0.13, 0.17, 0.13, 'metal', 'l'),
      P('cyl', 0, 1.1, -0.16, 0.66, 0.04, 0.9, 'metal', '', PI / 2));
    return { parts: o, w: 0.66, d: 0.56, h: 1.56, hinge: 0.5 };
  }
  if (kind === 'tree') {
    const t = v || ['broad', 'conifer', 'broad', 'palm', 'bare'][Math.floor(R() * 5)];
    if (t === 'conifer') {  // a deodar: tall trunk, tiers of drooping boughs
      o.push(P('taper', 0, 2.6, 0, 0.46, 5.2, 0.46, 'bark', 'u'));
      [[1.7, 3.0], [2.8, 2.5], [3.9, 2.0], [4.9, 1.45], [5.8, 0.9]].forEach(([y, d], i) => o.push(P('cone', 0, y, 0, d, 1.5 - i * 0.12, d, 'leaf', i === 4 ? 'ufl' : 'uf')));
      return { parts: o, w: 0.5, d: 0.5, h: 6.5, hinge: 0.3, canopy: 3.0 };
    }
    if (t === 'palm') {     // a curved trunk in five segments and a crown of drooping fronds
      let x = 0, y = 0;
      for (let i = 0; i < 5; i++) { const a = 0.06 + i * 0.05; o.push(P('taper', x + Math.sin(a) * 0.6, y + 0.6, 0, 0.34 - i * 0.03, 1.25, 0.34 - i * 0.03, 'bark', i ? 'u' : '', 0, 0, -a)); x += Math.sin(a) * 1.2; y += Math.cos(a) * 1.2; }
      for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; o.push(P('blob', x + Math.cos(a) * 1.0, y - 0.15, Math.sin(a) * 1.0, 2.2, 0.12, 0.55, 'leaf', i % 3 ? 'uf' : 'ufl', 0, -a, -0.35)); }
      o.push(P('blob', x, y - 0.2, 0.15, 0.24, 0.24, 0.24, 'wood', 'ul'), P('blob', x + 0.15, y - 0.25, -0.12, 0.24, 0.24, 0.24, 'wood', 'ul'));
      return { parts: o, w: 0.5, d: 0.5, h: y + 0.3, hinge: 0.25, canopy: y - 0.3 };
    }
    // broad (ashoka, champa, parijata) or bare: trunk, four boughs, canopy masses
    o.push(P('taper', 0, 1.55, 0, 0.56, 3.1, 0.56, 'bark', 'u'));
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.4; o.push(P('taper', Math.cos(a) * 0.45, 3.1, Math.sin(a) * 0.45, 0.2, 1.6, 0.2, 'bark', i & 1 ? 'ul' : 'u', Math.sin(a) * 0.75, 0, -Math.cos(a) * 0.75)); }
    if (t === 'bare') { for (let i = 0; i < 3; i++) { const a = i * 2.1; o.push(P('taper', Math.cos(a) * 0.9, 3.9, Math.sin(a) * 0.9, 0.1, 1.1, 0.1, 'bark', 'ul', Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1)); } return { parts: o, w: 0.56, d: 0.56, h: 4.4, hinge: 0.3, canopy: 3.2 }; }
    o.push(P('blob', 0, 4.3, 0, 2.7, 1.9, 2.7, 'leaf', 'uf'), P('blob', 1.15, 3.85, 0.4, 1.7, 1.3, 1.6, 'leaf', 'ufl'), P('blob', -1.05, 3.95, -0.5, 1.8, 1.3, 1.7, 'leaf', 'uf'),
      P('blob', 0.2, 5.05, -0.3, 1.6, 1.2, 1.5, 'leaf', 'uf'), P('blob', -0.3, 3.7, 1.0, 1.4, 1.1, 1.3, 'leaf', 'ufl'));
    return { parts: o, w: 0.56, d: 0.56, h: 5.7, hinge: 0.3, canopy: 3.2 };
  }
  if (kind === 'shrine') {  // a small domed samadhi: stepped plinth, four pillars round a cella, eave, drum, dome, kalasha
    o.push(P('box', 0, 0.075, 0, 2.6, 0.15, 2.6, 'stone2'), P('box', 0, 0.35, 0, 2.2, 0.4, 2.2, 'stone'), P('box', 0, 1.15, 0, 1.0, 1.2, 1.0, 'stone2'));
    for (const [x, z] of [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.78], [0.78, 0.78]]) o.push(P('flute', x, 1.35, z, 0.22, 1.6, 0.22, 'stone', x > 0 && z > 0 ? 'l' : ''));
    o.push(P('box', 0, 2.22, 0, 2.4, 0.14, 2.4, 'stone2'), P('cyl', 0, 2.4, 0, 1.6, 0.22, 1.6, 'stone'), P('blob', 0, 2.62, 0, 1.6, 1.1, 1.6, 'stone', 'b'),
      P('cyl', 0, 3.22, 0, 0.12, 0.28, 0.12, 'metal', 'l'), P('vessel', 0, 3.42, 0, 0.24, 0.26, 0.24, 'metal', 'l'));
    return { parts: o, w: 2.6, d: 2.6, h: 3.55, hinge: 0 };
  }
  if (kind === 'wall') {    // a section of coursed ashlar with a coping; the top course and coping fall at stage 2
    o.push(P('box', 0, 0.15, 0, 4.2, 0.3, 0.8, 'stone2'));
    for (let c = 0; c < 3; c++) for (let i = 0; i < 4; i++) {
      const off = c & 1 ? 0.5 : 0, x0 = -2 + i + off, x1 = Math.min(2, x0 + 1), xa = Math.max(-2, x0);
      if (x1 - xa < 0.2) continue;
      o.push(P('box', (xa + x1) / 2, 0.6 + c * 0.6, 0, x1 - xa - 0.03, 0.57, 0.6, R() < 0.5 ? 'stone' : 'stone2', c === 2 ? 'l' : ''));
    }
    if (o.length < 14) o.push(P('box', -1.75, 1.2, 0, 0.47, 0.57, 0.6, 'stone', ''), P('box', 1.75, 1.2, 0, 0.47, 0.57, 0.6, 'stone', ''));
    o.push(P('box', 0, 1.98, 0, 4.2, 0.16, 0.72, 'stone2', 'l'));
    return { parts: o, w: 4.2, d: 0.8, h: 2.06, hinge: 0 };
  }
  if (kind === 'arch') {    // a torana: two fluted posts, double lintel with rolled ends, a kalasha crest
    for (const x of [-1.7, 1.7]) o.push(P('box', x, 0.2, 0, 0.9, 0.4, 0.9, 'stone2'), P('flute', x, 2.1, 0, 0.52, 3.4, 0.52, 'stone', x > 0 ? 'b' : ''), P('box', x, 3.88, 0, 0.7, 0.16, 0.7, 'stone2'));
    o.push(P('box', 0, 4.12, 0, 4.7, 0.34, 0.62, 'stone'), P('box', 0, 4.66, 0, 4.0, 0.3, 0.5, 'stone2', 'l'), P('cyl', -2.35, 4.12, 0, 0.48, 0.64, 0.48, 'stone', '', PI / 2), P('cyl', 2.35, 4.12, 0, 0.48, 0.64, 0.48, 'stone', 'l', PI / 2),
      P('vessel', 0, 5.0, 0, 0.36, 0.4, 0.36, 'metal', 'l'), P('box', 0, 4.4, 0, 0.5, 0.24, 0.3, 'stone', ''));
    return { parts: o, w: 4.9, d: 0.9, h: 5.2, hinge: 0 };
  }
  if (kind === 'stall') {   // posts, counter, a sloping cloth awning, goods
    for (const [x, z] of [[-1.1, -0.7], [1.1, -0.7], [-1.1, 0.7], [1.1, 0.7]]) o.push(P('cyl', x, 1.2 + (z > 0 ? -0.1 : 0), z, 0.1, z > 0 ? 2.2 : 2.4, 0.1, 'wood', z > 0 && x > 0 ? 'l' : ''));
    o.push(P('box', 0, 0.86, 0, 2.3, 0.08, 1.3, 'wood'), P('box', 0, 0.42, 0.62, 2.3, 0.8, 0.05, 'wood'), P('box', 0, 2.36, 0, 2.7, 0.04, 1.9, 'cloth', 'fl', 0.12),
      P('vessel', -0.7, 1.08, 0.1, 0.3, 0.36, 0.3, 'clay'), P('vessel', -0.35, 1.04, -0.2, 0.24, 0.28, 0.24, 'metal'), P('blob', 0.2, 0.98, 0.1, 0.5, 0.18, 0.4, 'leaf', 'f'),
      P('blob', 0.7, 0.99, -0.15, 0.4, 0.2, 0.36, 'clay', 'f'), P('box', 0.75, 1.02, 0.3, 0.36, 0.24, 0.3, 'cloth', 'f'));
    return { parts: o, w: 2.4, d: 1.6, h: 2.45, hinge: 0, colH: 1.0 };
  }
  if (kind === 'cart') {    // a bullock cart: bed, rails, two spoked-looking wheels, shafts and a load
    o.push(P('box', 0, 0.78, 0, 2.0, 0.12, 1.1, 'wood'), P('box', 0, 0.98, -0.53, 2.0, 0.3, 0.05, 'wood'), P('box', 0, 0.98, 0.53, 2.0, 0.3, 0.05, 'wood', 'l'),
      P('cyl', 0.1, 0.56, -0.64, 1.1, 0.1, 1.1, 'wood', '', PI / 2), P('cyl', 0.1, 0.56, 0.64, 1.1, 0.1, 1.1, 'wood', 'l', PI / 2), P('cyl', 0.1, 0.56, 0, 0.12, 1.45, 0.12, 'metal', '', PI / 2),
      P('box', 1.75, 0.72, -0.3, 1.6, 0.07, 0.07, 'wood'), P('box', 1.75, 0.72, 0.3, 1.6, 0.07, 0.07, 'wood'), P('box', 2.45, 0.76, 0, 0.08, 0.08, 1.0, 'wood'),
      P('blob', -0.4, 1.06, 0, 0.8, 0.42, 0.7, 'cloth', 'f'), P('box', 0.45, 1.06, 0.1, 0.6, 0.5, 0.6, 'wood', 'f'));
    return { parts: o, w: 2.2, d: 1.3, h: 1.4, hinge: 0 };
  }
  if (kind === 'urn') { o.push(P('cyl', 0, 0.06, 0, 0.42, 0.12, 0.42, 'stone2'), P('vessel', 0, 0.58, 0, 0.82, 0.95, 0.82, 'clay', 's'), P('cyl', 0, 1.08, 0, 0.42, 0.08, 0.42, 'clay', 'l')); return { parts: o, w: 0.82, d: 0.82, h: 1.12, hinge: 0 }; }
  if (kind === 'jar') { o.push(P('vessel', 0, 0.42, 0, 0.62, 0.8, 0.62, 'clay', 's'), P('cyl', 0, 0.86, 0, 0.28, 0.12, 0.28, 'clay', 'l')); return { parts: o, w: 0.62, d: 0.62, h: 0.92, hinge: 0 }; }
  if (kind === 'crate') {
    o.push(P('box', 0, 0.45, 0, 0.86, 0.86, 0.86, 'wood'));
    for (const [x, z] of [[-0.44, -0.44], [0.44, -0.44], [-0.44, 0.44], [0.44, 0.44]]) o.push(P('box', x, 0.45, z, 0.1, 0.92, 0.1, 'bark', x > 0 && z > 0 ? 'l' : ''));
    o.push(P('box', 0, 0.45, 0, 0.92, 0.12, 0.92, 'bark'), P('box', 0, 0.91, 0, 0.94, 0.04, 0.12, 'bark', 'l'));
    return { parts: o, w: 0.92, d: 0.92, h: 0.93, hinge: 0 };
  }
  if (kind === 'rock') { o.push(P('blob', 0, 0.5, 0, 1.6, 1.1, 1.4, 'stone2', '', 0, R() * 3), P('blob', 0.62, 0.32, 0.42, 0.9, 0.7, 0.8, 'stone2', 'l'), P('blob', -0.5, 0.25, -0.4, 0.7, 0.5, 0.7, 'stone')); return { parts: o, w: 1.7, d: 1.5, h: 1.05, hinge: 0 }; }
  return null;
}

// ---------- shared geometry and the one material ----------
function geos() {
  const flute = new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 1), p = flute.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z); if (r < 1e-4) continue; const a = Math.atan2(z, x), k = 0.92 + 0.08 * Math.pow(Math.abs(Math.cos(a * 8)), 0.6); p.setX(i, x * k); p.setZ(i, z * k); }
  flute.computeVertexNormals();
  const blob = mergeVertices(new THREE.IcosahedronGeometry(0.5, 3).deleteAttribute('normal').deleteAttribute('uv')), b = blob.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < b.count; i++) { v.fromBufferAttribute(b, i); const n = 1 + 0.1 * Math.sin(v.x * 9.1 + v.y * 4.3) * Math.cos(v.z * 7.7 - v.x * 3.1); v.multiplyScalar(n); b.setXYZ(i, v.x, v.y, v.z); }
  blob.computeVertexNormals();
  const prof = [[0.001, -0.5], [0.24, -0.5], [0.3, -0.44], [0.44, -0.26], [0.5, -0.06], [0.47, 0.14], [0.35, 0.3], [0.21, 0.38], [0.22, 0.45], [0.27, 0.5]].map(([r, y]) => new THREE.Vector2(r, y));
  return { box: new THREE.BoxGeometry(1, 1, 1), flute, cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 16), taper: new THREE.CylinderGeometry(0.34, 0.5, 1, 10), cone: new THREE.ConeGeometry(0.5, 1, 14), blob, vessel: new THREE.LatheGeometry(prof, 16) };
}
const NOISE = `float dh3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float dn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dh3(i), dh3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(dh3(i + vec3(0.0, 1.0, 0.0)), dh3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(dh3(i + vec3(0.0, 0.0, 1.0)), dh3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(dh3(i + vec3(0.0, 1.0, 1.0)), dh3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }
`;
function propMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute vec4 aFx;\nvarying vec4 vFx;\nvarying vec3 vLoc;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  vFx = aFx; vLoc = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)) + fract(aFx.w) * 37.0;`);
    s.fragmentShader = 'varying vec4 vFx;\nvarying vec3 vLoc;\n' + NOISE + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float mi = floor(vFx.w + 0.001); vec3 q = vLoc;
  float gr = mi == 1.0 ? dn3(vec3(q.x * 11.0, q.y * 0.9, q.z * 11.0)) * 0.65 + dn3(q * 3.0) * 0.35 : mi == 2.0 ? dn3(q * 3.5) * 0.7 + dn3(q * 9.0) * 0.3 : dn3(q * 2.3) * 0.55 + dn3(q * 7.5) * 0.45;
  diffuseColor.rgb *= 0.74 + 0.5 * gr;
  if (vFx.x > 0.01 && mi != 2.0 && mi != 5.0) {          // fissures along a noise level set, spreading over more of the surface as damage grows
    float n = dn3(q * 1.6) + 0.5 * dn3(q * 3.7 + 11.0), n2 = dn3(q * 4.1 + 5.0) + 0.4 * dn3(q * 9.0), w = 0.03 + 0.07 * vFx.x;
    float mask = smoothstep(0.0, 0.1, vFx.x * 1.7 - dn3(q * 0.55 + 3.1));
    float ln = 1.0 - smoothstep(0.0, w, abs(n - 0.75)), ln2 = (1.0 - smoothstep(0.0, w * 0.6, abs(n2 - 0.7))) * step(0.45, vFx.x);
    float halo = 1.0 - smoothstep(0.0, w * 4.0, abs(n - 0.75));
    diffuseColor.rgb *= 1.0 - mask * clamp(0.92 * max(ln, ln2) + 0.35 * halo * vFx.x, 0.0, 0.95);
  }
  float ch = clamp(vFx.y * (0.7 + 0.6 * dn3(q * 4.0)), 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.032, 0.028, 0.026), ch);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mi == 3.0 ? 0.34 : mi == 2.0 ? 0.72 : mi == 4.0 ? 0.7 : 0.9;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor = mi == 3.0 ? 0.85 : 0.0;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * vFx.z * 1.1 * smoothstep(0.66, 0.86, dn3(q * 6.0)) * ch;`);
  };
  m.customProgramCacheKey = () => 'ffdestruct1';
  return m;
}
// soft billboards: dust (alpha) and fire (additive: flame tongues kind 0, embers kind 1)
const BILL_V = `attribute vec4 aC; varying vec4 vC; varying vec2 vUv; uniform float uUp;
void main(){ vC = aC; vUv = uv; float s = length(instanceMatrix[0].xyz);
  vec4 c = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0); c.xy += (position.xy + vec2(0.0, uUp)) * s; gl_Position = projectionMatrix * c; }`;
const DUST_F = `varying vec4 vC; varying vec2 vUv;
void main(){ float r = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.25, r) * vC.a; if (a < 0.004) discard; gl_FragColor = vec4(vC.rgb, a); }`;
const FIRE_F = `varying vec4 vC; varying vec2 vUv; uniform float uTime;
float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), f.x), f.y); }
void main(){
  if (vC.x > 0.5) { float r = length(vUv - 0.5) * 2.0; float e = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(vec3(1.0, 0.55, 0.18) * e * e * vC.y, 1.0); return; }
  float t = uTime * 2.1 + vC.z * 17.0, n = fn(vec2(vUv.x * 4.0 + vC.z * 9.0, vUv.y * 3.0 - t)) * 0.65 + fn(vec2(vUv.x * 9.0, vUv.y * 6.0 - t * 1.6)) * 0.35;
  float y = vUv.y, w = (1.0 - y) * 0.42 * (0.55 + 0.6 * n) + 0.02;
  float body = smoothstep(w, w * 0.35, abs(vUv.x - 0.5 + (n - 0.5) * 0.22 * y)) * smoothstep(0.0, 0.1, y) * smoothstep(1.0, 0.35 + 0.35 * n, y);
  vec3 col = mix(vec3(0.9, 0.18, 0.03), vec3(1.0, 0.82, 0.42), body * body);
  gl_FragColor = vec4(col * body * vC.y, 1.0); }`;

export function createDestruct(scene, arena = {}, opts = {}) {
  const st = typeof opts.style === 'string' ? STYLES[opts.style] : opts.style;
  const pal = { ...STYLES.mandir, ...(st || {}) };
  const colliders = arena.colliders || (arena.colliders = []);
  const group = new THREE.Group(); group.name = 'destruct'; scene && scene.add(group);
  const GEO = geos(), MAT = propMaterial();
  const col = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _b = new THREE.Box3();

  // ---------- instance pools (one InstancedMesh per primitive; grows by doubling) ----------
  function pool(prim, cap) {
    const P = { prim, cap: 0, n: 0, free: [], mesh: null, fx: null, dirty: false, tris: (GEO[prim].index ? GEO[prim].index.count : GEO[prim].attributes.position.count) / 3 };
    P.grow = (c) => {
      const old = P.mesh, m = new THREE.InstancedMesh(GEO[prim], MAT, c);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c * 3), 3);
      const fx = new THREE.InstancedBufferAttribute(new Float32Array(c * 4), 4); fx.setUsage(THREE.DynamicDrawUsage); m.geometry = GEO[prim].clone(); m.geometry.setAttribute('aFx', fx);
      if (old) { m.instanceMatrix.array.set(old.instanceMatrix.array); m.instanceColor.array.set(old.instanceColor.array); fx.array.set(P.fx.array); group.remove(old); old.geometry.dispose(); old.dispose(); }
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = P.n; m.name = 'destruct-' + prim;
      P.mesh = m; P.fx = fx; P.cap = c; group.add(m);
    };
    P.alloc = () => { if (P.free.length) return P.free.pop(); if (P.n >= P.cap) P.grow(P.cap * 2); return P.n++; };
    P.release = (i) => { const a = P.mesh.instanceMatrix.array; for (let k = 0; k < 16; k++) a[i * 16 + k] = 0; P.free.push(i); P.dirty = true; };
    P.grow(cap);
    return P;
  }
  const pools = {}; for (const k of PRIMS) pools[k] = pool(k, 64);
  function setTRS(P, i, x, y, z, qx, qy, qz, qw, sx, sy, sz) {     // three's Matrix4.compose, written straight into the instance buffer
    const a = P.mesh.instanceMatrix.array, o = i * 16, x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
    a[o] = (1 - (yy + zz)) * sx; a[o + 1] = (xy + wz) * sx; a[o + 2] = (xz - wy) * sx; a[o + 3] = 0;
    a[o + 4] = (xy - wz) * sy; a[o + 5] = (1 - (xx + zz)) * sy; a[o + 6] = (yz + wx) * sy; a[o + 7] = 0;
    a[o + 8] = (xz + wy) * sz; a[o + 9] = (yz - wx) * sz; a[o + 10] = (1 - (xx + yy)) * sz; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1; P.dirty = true;
  }
  const setFx = (P, i, d, c, g, w) => { const a = P.fx.array, o = i * 4; a[o] = d; a[o + 1] = c; a[o + 2] = g; a[o + 3] = w; P.dirty = true; };
  const setCol = (P, i, hex, k) => { col.set(hex).multiplyScalar(k); P.mesh.instanceColor.setXYZ(i, col.r, col.g, col.b); P.dirty = true; };

  // ---------- collider grid (2 m cells) for ground and side contacts ----------
  let grid = new Map(), gridN = -1;
  const cell = (ix, iz) => (ix + 1024) * 4096 + (iz + 1024);
  function buildGrid() {
    grid = new Map(); gridN = colliders.length;
    for (const c of colliders) {
      const ix0 = Math.floor(c.x0 / 2), ix1 = Math.floor(c.x1 / 2), iz0 = Math.floor(c.z0 / 2), iz1 = Math.floor(c.z1 / 2);
      for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) { const k = cell(ix, iz); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(c); }
    }
  }
  const NONE = [];
  const near = (x, z) => grid.get(cell(Math.floor(x / 2), Math.floor(z / 2))) || NONE;
  function ground(x, z, fromY) {
    if (!colliders.length) { const g = arena.groundAt ? arena.groundAt(x, z, fromY) : 0; return Number.isFinite(g) ? g : -Infinity; }
    const l = near(x, z); let best = -Infinity;
    for (let i = 0; i < l.length; i++) { const c = l[i]; if (c.off || x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue; if (c.y1 <= fromY + 1e-6 && c.y1 > best) best = c.y1; }
    return best;
  }

  // ---------- particles: dust (alpha) and fire (additive) ----------
  function bill(n, frag, blend, up) {
    const g = new THREE.PlaneGeometry(1, 1);
    const aC = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); aC.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aC', aC);
    const mat = new THREE.ShaderMaterial({ vertexShader: BILL_V, fragmentShader: frag, uniforms: { uTime: { value: 0 }, uUp: { value: up } }, transparent: true, depthWrite: false, blending: blend });
    const m = new THREE.InstancedMesh(g, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.renderOrder = 3; group.add(m);
    return { m, aC, n, list: [] };
  }
  const dust = bill(320, DUST_F, THREE.NormalBlending, 0), fire = bill(420, FIRE_F, THREE.AdditiveBlending, 0.5);
  function puff(x, y, z, vx, vy, vz, size, life, hex, a) {
    if (dust.list.length >= dust.n) dust.list.shift();
    col.set(hex); dust.list.push({ x, y, z, vx, vy, vz, size, life, age: 0, r: col.r, g: col.g, b: col.b, a });
  }
  const embers = [];
  function ember(x, y, z, vx, vy, vz, life) { if (embers.length >= 160) embers.shift(); embers.push({ x, y, z, vx, vy, vz, life, age: 0 }); }
  // flame sources behind the flames.js call shape (add / set); an arena's shared flames manager may be passed as opts.flames
  const own = { sources: [], add(s) { this.sources.push({ ...s, k: 0, lx: 0, lz: 0 }); return this.sources.length - 1; }, set(i, k, lx = 0, lz = 0) { const s = this.sources[i]; if (s) { s.k = k; s.lx = lx; s.lz = lz; } } };
  const flames = opts.flames || own;

  // ---------- props ----------
  const list = [], bodies = [], topples = [], rubble = [];
  let now = 0, bodySeq = 0;
  const seedOf = (id, stage, dq) => id * 131 + stage * 17 + dq * 3 + 1;
  const dirQ = (dx, dz) => (Math.round(Math.atan2(dz, dx) / (TAU / 16)) + 16) & 15;
  const elName = (e) => typeof e === 'number' ? ['fire', 'water', 'earth', 'wind', 'storm', 'shade'][e] : e;

  function add(spec = {}) {
    const kind = HP[spec.kind] ? spec.kind : 'crate', id = list.length, R = rand(id * 7.13 + 0.5);
    const x = +spec.x || 0, z = +spec.z || 0, yaw = +spec.yaw || 0, s = spec.s > 0 ? spec.s : 1;
    let y = Number.isFinite(spec.y) ? spec.y : NaN;
    if (!Number.isFinite(y)) { const g = arena.groundAt ? arena.groundAt(x, z, 60) : 0; y = Number.isFinite(g) ? g : 0; }
    let sh = kind === 'custom' ? null : shape(kind, spec.variant, R), mesh = null;
    if (!sh) {          // 'custom': the arena's own mesh, broken up from its bounding box and colour
      mesh = spec.mesh; _b.setFromObject(mesh || new THREE.Object3D()); if (_b.isEmpty()) _b.set(new THREE.Vector3(x - 0.5, y, z - 0.5), new THREE.Vector3(x + 0.5, y + 1, z + 0.5));
      let hex = pal.stone; mesh && mesh.traverse((o) => { if (o.material && o.material.color && hex === pal.stone) hex = '#' + o.material.color.getHexString(); });
      const w = _b.max.x - _b.min.x, d = _b.max.z - _b.min.z, h = _b.max.y - _b.min.y;
      sh = { parts: [P('box', (_b.min.x + _b.max.x) / 2 - x, h / 2, (_b.min.z + _b.max.z) / 2 - z, w, h, d, hex, 'h')], w, d, h, hinge: 0 }; y = _b.min.y;
    }
    const qy = new THREE.Quaternion().setFromAxisAngle(_v.set(0, 1, 0), yaw), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const p = {
      id, kind, x, y, z, yaw, s, r: Math.max(sh.w, sh.d) * 0.5 * s, h: sh.h * s, hp: spec.hp > 0 ? spec.hp : HP[kind], maxHp: spec.hp > 0 ? spec.hp : HP[kind], stage: 0, burning: 0, broken: false,
      burns: spec.burns ?? !!BURNS[kind], topple: spec.topple ?? (!!TOPPLE[kind] && (kind !== 'statue' || sh.h * s > 2.4)), cols: [], fall: null, mesh,
      hinge: sh.hinge * s, canopy: (sh.canopy || sh.h * 0.6) * s, parts: [], burnAge: 0, charred: false, flameIdx: [], dq: 0,
      hit: (dmg, info) => hit(id, dmg, info), reset: () => resetProp(p),
    };
    for (const d of sh.parts) {
      const [prim, lx, ly, lz, sx, sy2, sz, m, fl, rx, ry, rz] = d, Pp = pools[prim], i = Pp.alloc();
      _q.setFromEuler(_e.set(rx, ry, rz)); _q2.copy(qy).multiply(_q);
      const hex = pal[m] || m, k = 0.9 + 0.2 * R();
      const part = { P: Pp, i, prim, wx: x + (lx * cy + lz * sy) * s, wy: y + ly * s, wz: z + (-lx * sy + lz * cy) * s, qx: _q2.x, qy: _q2.y, qz: _q2.z, qw: _q2.w, sx: sx * s, sy: sy2 * s, sz: sz * s,
        hex, k, mat: MATI[m] ?? 0, seed: R(), fl, hidden: !!(mesh && fl.includes('h')), up: fl.includes('u'), char: 0 };
      part.sy0 = part.sy; part.wy0 = part.wy;
      p.parts.push(part); setCol(Pp, i, hex, k); drawPart(p, part);
    }
    if (spec.cols) p.cols = spec.cols;
    else {              // footprint boxes: split along a long side so a turned wall is not one fat box
      const W = sh.w * s, D = sh.d * s, H = (sh.colH || sh.h) * s, n = Math.max(1, Math.round(Math.max(W, D) / Math.max(1.2, Math.min(W, D) * 1.5)));
      if (kind === 'arch') for (const sx of [-1.7, 1.7]) p.cols.push(boxAt(x, y, z, cy, sy, sx * s, 0, 0.9 * s, 0.9 * s, 0, 3.95 * s));
      if (kind === 'arch') p.cols.push(boxAt(x, y, z, cy, sy, 0, 0, 4.7 * s, 0.62 * s, 3.95 * s, 4.8 * s));
      else if (kind === 'tree') p.cols.push(boxAt(x, y, z, cy, sy, 0, 0, W, D, 0, Math.min(H, 3) ));
      else for (let j = 0; j < n; j++) { const f = (j + 0.5) / n - 0.5; p.cols.push(W >= D ? boxAt(x, y, z, cy, sy, f * W, 0, W / n, D, 0, H) : boxAt(x, y, z, cy, sy, 0, f * D, W, D / n, 0, H)); }
      for (const c of p.cols) colliders.push(c);
    }
    list.push(p);
    return p;
  }
  function boxAt(x, y, z, c, s, ox, oz, w, d, y0, y1) {   // axis-aligned box around a turned rectangle
    const cx = x + ox * c + oz * s, cz = z - ox * s + oz * c, hw = (Math.abs(c) * w + Math.abs(s) * d) / 2, hd = (Math.abs(s) * w + Math.abs(c) * d) / 2;
    return { x0: cx - hw, x1: cx + hw, y0: y + y0, y1: y + y1, z0: cz - hd, z1: cz + hd };
  }
  function drawPart(p, t) {
    if (t.hidden) { t.P.release(t.i); t.P.free.pop(); return; }   // keep the slot, draw nothing
    setTRS(t.P, t.i, t.wx, t.wy, t.wz, t.qx, t.qy, t.qz, t.qw, t.sx, t.sy, t.sz);
    setFx(t.P, t.i, Math.min(1, 1 - p.hp / p.maxHp), t.char, p.burning > 0 ? 1 : 0, t.mat + t.seed * 0.9);
  }
  function hidePart(p, t) { t.hidden = true; drawPart(p, t); }

  // ---------- rigid bodies ----------
  function spawn(prim, x, y, z, qx, qy, qz, qw, hx, hy, hz, vx, vy, vz, wx, wy, wz, hex, k, mat, char, owner) {
    if (!(hx > 0.01 && hy > 0.01 && hz > 0.01)) return null;
    let live = 0; for (const b of bodies) if (!b.sink) live++;
    if (live >= CAP) {      // over the cap: the oldest resting piece sinks into the floor
      let o = null; for (const b of bodies) if (!b.sink && b.sleep && (!o || b.seq < o.seq)) o = b;
      if (!o) for (const b of bodies) if (!b.sink && (!o || b.seq < o.seq)) o = b;
      o.sink = 1.5; for (const b of bodies) if (b.sleep && Math.abs(b.x - o.x) < 1 && Math.abs(b.z - o.z) < 1 && b.y > o.y) { b.sleep = false; b.rest = 0; }
    }
    if (bodies.length >= CAP + 80) { let j = bodies.findIndex((b) => b.sink); if (j < 0) j = 0; kill(j); }
    if (gridN !== colliders.length) buildGrid();
    const hm = Math.min(hx, hy, hz), g0 = ground(x, z, y + 2); if (g0 > -Infinity && y < g0 + hm) y = g0 + hm;    // never born under the floor
    const P = pools[prim], i = P.alloc();
    const b = { P, i, x, y, z, qx, qy, qz, qw, hx, hy, hz, vx, vy, vz, wx, wy, wz, py: y, rb: Math.cbrt(hx * hy * hz) * 0.95, ext: Math.max(hx, hy, hz), rest: 0, sleep: false, sink: 0, seq: bodySeq++, owner, contact: false, leaf: mat === 2, wither: 0,
      invI: 4.5 / (hx * hx + hy * hy + hz * hz) };
    setCol(P, i, hex, k * 0.92); setFx(P, i, 0.75, char, 0, mat + ((b.seq * 0.618) % 1) * 0.9); setTRS(P, i, x, y, z, qx, qy, qz, qw, hx * 2, hy * 2, hz * 2);
    bodies.push(b); return b;
  }
  function kill(j) { const b = bodies[j]; b.P.release(b.i); bodies[j] = bodies[bodies.length - 1]; bodies.pop(); }
  // a part (at its current transform) cut into pieces; vel(px, py, pz, R) -> [vx, vy, vz] for each piece
  function shatter(p, t, n, R, vel, hiddenToo) {
    if (t.hidden && !hiddenToo) return;
    const leaf = t.mat === 2, round = ROUND[t.prim], cx = t.prim === 'blob' || t.prim === 'cone' ? 0.8 : 1;
    const vol = t.sx * t.sy * t.sz;
    const pcs = vol < 0.012 || n <= 1 ? [{ x: 0, y: t.sy / 2, z: 0, w: t.sx * cx, h: t.sy * cx, d: t.sz * cx, ry: 0 }]
      : round ? fractureCyl(Math.max(t.sx, t.sz) / 2, t.sy, n, R() * 1000) : fractureBox(t.sx * cx, t.sy * cx, t.sz * cx, n, R() * 1000);
    const shell = t.fl.includes('s'), r0 = Math.max(t.sx, t.sz) / 2 || 1;
    _q.set(t.qx, t.qy, t.qz, t.qw);
    for (const c of pcs) {
      let lx = c.x, lz = c.z, w = c.w;
      if (round) { lx *= t.sx / (2 * r0); lz *= t.sz / (2 * r0); if (shell && pcs.length > 1) { const L = Math.hypot(c.x, c.z) || 1; lx = c.x / L * r0 * 0.88; lz = c.z / L * r0 * 0.88; w = r0 * 0.16; } }
      _v.set(lx, c.y - (pcs.length > 1 || round ? (round ? t.sy / 2 : t.sy * cx / 2) : t.sy / 2), lz).applyQuaternion(_q);
      _q2.setFromAxisAngle(_s.set(0, 1, 0), c.ry || 0); _q2.premultiply(_q);
      const px = t.wx + _v.x, py = t.wy + _v.y, pz = t.wz + _v.z, V = vel(px, py, pz, R);
      spawn(pcs.length === 1 ? t.prim : leaf ? 'blob' : 'box', px, py, pz, _q2.x, _q2.y, _q2.z, _q2.w, w / 2 * 0.97, c.h / 2 * 0.97, c.d / 2 * 0.97, V[0], V[1], V[2], (R() - 0.5) * 7, (R() - 0.5) * 7, (R() - 0.5) * 7, t.hex, t.k, t.mat, t.char, p.id);
    }
    hidePart(p, t);
  }
  const pieceCount = (t, dens) => Math.max(1, Math.min(14, Math.round(t.sx * t.sy * t.sz * dens)));

  // ---------- damage ----------
  const stageOf = (p) => p.hp <= 0 ? 3 : p.hp <= p.maxHp * 0.33 ? 2 : p.hp <= p.maxHp * 0.66 ? 1 : 0;
  function hit(id, dmg, info = {}) {
    const p = list[id]; if (!p) return -1;
    const el = elName(info.el);
    if (el === 'water' && p.burning > 0) douse(p);
    if (p.broken || !(dmg > 0)) return p.stage;
    if (el === 'fire' && p.burns) ignite(id, 7);
    p.hp = Math.max(0, p.hp - dmg);
    let dx = +info.dx || 0, dz = +info.dz || 0;
    if (!(dx * dx + dz * dz > 1e-6)) { dx = p.x - (Number.isFinite(info.x) ? info.x : p.x - Math.cos(id)); dz = p.z - (Number.isFinite(info.z) ? info.z : p.z - Math.sin(id)); }
    p.dq = dirQ(dx, dz);
    const ns = stageOf(p);
    while (p.stage < ns) { p.stage++; stageFx(p, p.stage, info, dmg); }
    if (!p.broken) for (const t of p.parts) if (!t.hidden) drawPart(p, t);
    return p.stage;
  }
  function stageFx(p, stage, info, dmg) {
    const R = rand(seedOf(p.id, stage, p.dq)), a = p.dq * TAU / 16, ux = Math.cos(a), uz = Math.sin(a), push = Math.min(7, 2 + dmg * 0.06);
    const iy = Math.min(p.y + p.h * 0.9, Math.max(p.y + 0.3, Number.isFinite(info.y) ? info.y : p.y + p.h * 0.5));
    const hx = p.x - ux * p.r * 0.9, hz = p.z - uz * p.r * 0.9, stone = p.parts[0] ? p.parts[0].hex : pal.stone;
    if (stage === 1 || stage === 2) {     // chips fly back toward the blow, dust drifts
      for (let i = 0; i < (stage === 1 ? 5 : 7); i++) { const sz = (0.05 + R() * 0.09) * Math.min(1.6, p.s); spawn('box', hx - ux * 0.1, iy + (R() - 0.5) * 0.4, hz - uz * 0.1, 0, 0, 0, 1, sz, sz * 0.7, sz * 0.8, -ux * (1.5 + R() * 2.5) + (R() - 0.5) * 2.5, 1.5 + R() * 2.5, -uz * (1.5 + R() * 2.5) + (R() - 0.5) * 2.5, (R() - 0.5) * 12, (R() - 0.5) * 12, (R() - 0.5) * 12, stone, 1, p.parts[0] ? p.parts[0].mat : 0, 0, p.id); }
      for (let i = 0; i < 6 * stage; i++) puff(hx + (R() - 0.5) * p.r, iy + (R() - 0.5) * 0.6, hz + (R() - 0.5) * p.r, -ux * R() * 1.5, 0.4 + R(), -uz * R() * 1.5, 0.35 + R() * 0.4 * stage, 1.2 + R(), '#b8a890', 0.5);
    }
    if (stage === 2) {      // real pieces go: capital, head, an arm, boughs, the top course
      for (const t of p.parts) {
        if (t.hidden) continue;
        if (t.fl.includes('l')) shatter(p, t, 1, R, (x, y, z, R) => [ux * push * 0.25 + (x - p.x) * 0.8 + (R() - 0.5), 0.3 + R() * 0.8, uz * push * 0.25 + (z - p.z) * 0.8 + (R() - 0.5)]);
        else if (t.fl.includes('b')) {    // a bite off the top of the shaft: the part shortens and the bite falls as chunks
          const cut = t.sy * 0.16; t.sy -= cut; t.wy -= cut / 2;
          const bite = { ...t, sy: cut, wy: t.wy + t.sy / 2 + cut / 2, hidden: false };
          shatter(p, bite, 4, R, () => [ux * push * 0.25 + (R() - 0.5) * 1.5, 0.5 + R(), uz * push * 0.25 + (R() - 0.5) * 1.5], true);
          drawPart(p, t);
        }
      }
    }
    if (stage === 3) collapse(p, ux, uz, push, R);
    if (p.mesh && stage === 3) p.mesh.visible = false;
    D.onStage && D.onStage(p, stage, info);
  }
  function collapse(p, ux, uz, push, R) {
    p.broken = true; p.hp = 0; for (const c of p.cols) c.off = true;
    extinguish(p);
    const gy = p.y;
    for (const b of bodies) if (b.sleep && Math.abs(b.x - p.x) < p.r + 1 && Math.abs(b.z - p.z) < p.r + 1) { b.sleep = false; b.rest = 0; }   // what lay on it falls
    if (p.topple && p.hinge > 0) return topple(p, ux, uz, R);
    const dens = p.kind === 'wall' || p.kind === 'arch' || p.kind === 'shrine' ? 3.5 : p.kind === 'jar' || p.kind === 'urn' ? 30 : 9;
    for (const t of p.parts) shatter(p, t, pieceCount(t, dens) + (p.kind === 'jar' || p.kind === 'urn' ? 4 : 0), R, (x, y, z, R) => {
      const ox = x - p.x, oz = z - p.z, k = (y - gy) / Math.max(0.5, p.h);
      return [ux * push * (0.4 + R() * 0.6) + ox * 1.6 + (R() - 0.5) * 2, 0.5 + R() * 2.5 + k * 1.5, uz * push * (0.4 + R() * 0.6) + oz * 1.6 + (R() - 0.5) * 2];
    }, !!p.mesh);
    for (let i = 0; i < 18; i++) puff(p.x + (R() - 0.5) * p.r * 2.5, gy + R() * p.h * 0.6, p.z + (R() - 0.5) * p.r * 2.5, (R() - 0.5) * 2, 0.3 + R(), (R() - 0.5) * 2, 0.6 + R() * 0.8, 1.8 + R() * 1.2, '#a89880', 0.55);
    rubble.push({ x: p.x, y: gy, z: p.z, n: bodies.filter((b) => b.owner === p.id).length });
  }
  // the upper part falls as one long body about a hinge at the break, away from the blow; it lands in about 0.9 s
  function topple(p, ux, uz, R) {
    const hy = p.y + p.hinge, L = Math.max(0.5, p.h - p.hinge), up = p.parts.filter((t) => t.up && !t.hidden);
    const k = 1.5 * G / L, thEnd = PI / 2 + Math.asin(Math.min(0.6, Math.max(0, (p.hinge - 0.25 * p.s) / L)));
    const fallT = (w0) => { let th = 0.02, w = w0, t = 0; while (th < thEnd && t < 4) { w += k * Math.sin(th) * 0.004; th += w * 0.004; t += 0.004; } return t; };
    let lo = 0, hi = 6; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fallT(m) > 0.9) lo = m; else hi = m; }
    for (const t of up) { t.ox = t.wx; t.oy = t.wy; t.oz = t.wz; t.oq = [t.qx, t.qy, t.qz, t.qw]; }
    const T = { p, up, hx: p.x, hy, hz: p.z, ux, uz, th: 0.02, w: (lo + hi) / 2, k, thEnd, L, R };
    p.fall = { x0: p.x, z0: p.z, x1: p.x + ux * L, z1: p.z + uz * L, t: now + 0.9 };
    topples.push(T);
  }
  function stepTopple(T, dt) {
    T.w += T.k * Math.sin(T.th) * dt; T.th = Math.min(T.thEnd, T.th + T.w * dt);
    _q.setFromAxisAngle(_v.set(T.uz, 0, -T.ux), T.th);
    for (const t of T.up) {
      _v.set(t.ox - T.hx, t.oy - T.hy, t.oz - T.hz).applyQuaternion(_q); t.wx = T.hx + _v.x; t.wy = T.hy + _v.y; t.wz = T.hz + _v.z;
      _q2.set(t.oq[0], t.oq[1], t.oq[2], t.oq[3]).premultiply(_q); t.qx = _q2.x; t.qy = _q2.y; t.qz = _q2.z; t.qw = _q2.w;
      drawPart(T.p, t);
    }
    if (T.th < T.thEnd) return false;
    const p = T.p, R = T.R, w = T.w;   // landed: the long body breaks up along its length
    for (const t of T.up) shatter(p, t, pieceCount(t, t.mat === 2 ? 2 : 8), R, (x, y, z, R) => {
      const d = Math.hypot(x - T.hx, z - T.hz);
      return [T.ux * w * d * 0.18 + (R() - 0.5) * 2.5, 1 + R() * 2.5, T.uz * w * d * 0.18 + (R() - 0.5) * 2.5];
    });
    for (let i = 0; i < 26; i++) { const f = R(); puff(T.hx + T.ux * T.L * f + (R() - 0.5) * 1.2, p.y + 0.2 + R() * 0.5, T.hz + T.uz * T.L * f + (R() - 0.5) * 1.2, (R() - 0.5) * 3, 0.5 + R() * 1.2, (R() - 0.5) * 3, 0.7 + R() * 0.9, 2 + R(), '#a89880', 0.6); }
    rubble.push({ x: T.hx + T.ux * T.L * 0.6, y: p.y, z: T.hz + T.uz * T.L * 0.6, n: bodies.filter((b) => b.owner === p.id).length });
    D.onStage && D.onStage(p, 4, { land: true, x: p.fall.x1, y: p.y, z: p.fall.z1, ...p.fall });
    return true;
  }

  // ---------- fire ----------
  function ignite(id, seconds = 7) {
    const p = list[id]; if (!p || !p.burns || p.broken) return false;
    if (!(p.burning > 0)) p.burnAge = 0;
    p.burning = Math.max(p.burning, seconds > 0 ? seconds : 7);
    if (!p.flameIdx.length) {        // flame seats on the fuel and the wood, lowest first so the fire climbs
      const seats = p.parts.filter((t) => t.mat === 1 || t.mat === 2 || t.mat === 5).sort((a, b) => a.wy - b.wy);
      const step = Math.max(1, Math.floor(seats.length / 6));
      for (let i = 0; i < seats.length && p.flameIdx.length < 7; i += step) { const t = seats[i]; p.flameIdx.push({ t, i: flames.add({ x: t.wx, y: t.wy + t.sy * (t.mat === 2 ? 0.25 : 0.1), z: t.wz, size: Math.min(2.8, Math.max(0.9, Math.max(t.sx, t.sz) * 1.0)), kind: t.mat === 2 ? 'pyre' : 'brazier' }) }); }
    }
    return true;
  }
  function extinguish(p) { p.burning = 0; for (const f of p.flameIdx) flames.set(f.i, 0); }
  function douse(p) { extinguish(p); for (let i = 0; i < 10; i++) puff(p.x + (Math.random() - 0.5) * p.r * 2, p.y + p.h * (0.3 + Math.random() * 0.6), p.z + (Math.random() - 0.5) * p.r * 2, 0, 1 + Math.random(), 0, 0.6 + Math.random() * 0.5, 2, '#e8eef2', 0.45); for (const t of p.parts) if (!t.hidden) drawPart(p, t); }
  function stepFire(p, dt) {
    p.burnAge += dt; p.burning -= dt;
    const climb = Math.min(1, p.burnAge / 4), top = p.y + p.h * (0.15 + 0.95 * climb);
    for (const f of p.flameIdx) {
      const t = f.t, on = !t.hidden && t.wy <= top && p.burning > 0;
      const k = on ? Math.min(1.3, 0.5 + (top - t.wy) / Math.max(1, p.h) * 2.5) * (p.burning < 1 ? p.burning : 1) * (p.charred && t.mat !== 1 ? 0 : p.charred ? 0.6 : 1) : 0;
      flames.set(f.i, k, 0, 0);
      if (on) { t.char = Math.min(1, t.char + dt * (t.mat === 2 ? 0.3 : 0.2)); if (Math.random() < dt * 6) ember(t.wx + (Math.random() - 0.5) * t.sx, t.wy + t.sy * 0.4, t.wz + (Math.random() - 0.5) * t.sz, (Math.random() - 0.5), 2 + Math.random() * 2, (Math.random() - 0.5), 1.2 + Math.random()); }
    }
    if (!p.charred && p.burnAge > 4.5) {   // the leaves and cloth go up as embers; the charred skeleton stands (stage 2)
      p.charred = true;
      for (const t of p.parts) {
        if (t.fl.includes('f') && !t.hidden) { for (let i = 0; i < 14; i++) ember(t.wx + (Math.random() - 0.5) * t.sx, t.wy + (Math.random() - 0.5) * t.sy, t.wz + (Math.random() - 0.5) * t.sz, (Math.random() - 0.5) * 1.5, -0.5 - Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 1.6 + Math.random() * 1.4); hidePart(p, t); }
        else t.char = Math.max(t.char, t.mat === 0 || t.mat === 3 ? 0.35 : 0.92);
      }
      p.hp = Math.min(p.hp, p.maxHp * 0.33); if (p.stage < 2) { p.stage = 2; D.onStage && D.onStage(p, 2, { el: 'fire', burn: true }); }
    }
    if (p.burning <= 0) extinguish(p);
    for (const t of p.parts) if (!t.hidden) drawPart(p, t);
  }

  // ---------- physics step ----------
  const HASH = 4096, head = new Int32Array(HASH), next = new Int32Array(CAP + 128);
  const hkey = (x, z) => ((Math.floor(x / 0.8) * 73856093) ^ (Math.floor(z / 0.8) * 19349663)) & (HASH - 1);
  function stepBodies(dt, fighters) {
    if (gridN !== colliders.length) buildGrid();
    head.fill(-1);
    for (let j = 0; j < bodies.length; j++) { const h = hkey(bodies[j].x, bodies[j].z); next[j] = head[h]; head[h] = j; }
    if (fighters) for (const f of fighters) {      // fighters shove the pieces they walk through
      const fb = f && (f.b || f); if (!fb || !Number.isFinite(fb.x) || f.alive === false) continue;
      const fr = (fb.r || 0.4), sp = Math.hypot(fb.vx || 0, fb.vz || 0);
      for (let ix = -2; ix <= 2; ix++) for (let iz = -2; iz <= 2; iz++) for (let j = head[hkey(fb.x + ix * 0.8, fb.z + iz * 0.8)]; j >= 0; j = next[j]) {
        const b = bodies[j]; if (b.sink || b.y > fb.y + (fb.h || 1.8) || b.y + b.ext < fb.y - 0.1) continue;
        const dx = b.x - fb.x, dz = b.z - fb.z, d = Math.hypot(dx, dz), R = fr + b.rb; if (d >= R || d < 1e-5) continue;
        const nx = dx / d, nz = dz / d, o = R - d, heavy = b.hx * b.hy * b.hz > 0.4 ? 0.3 : 1;
        b.x += nx * o * heavy; b.z += nz * o * heavy;
        if (sp > 0.5 || o > 0.05) { b.vx += (nx * 1.5 + (fb.vx || 0) * 0.6) * heavy; b.vz += (nz * 1.5 + (fb.vz || 0) * 0.6) * heavy; b.vy += 0.6 * heavy; b.wx += nz * 3 * heavy; b.wz -= nx * 3 * heavy; b.sleep = false; b.rest = 0; }
      }
    }
    for (let j = bodies.length - 1; j >= 0; j--) {
      const b = bodies[j];
      if (b.sink) { b.sink -= dt; b.y -= dt * 0.5; const k = b.leaf ? Math.max(0, b.sink / 1.5) * 2 : 2; setTRS(b.P, b.i, b.x, b.y, b.z, b.qx, b.qy, b.qz, b.qw, b.hx * k, b.hy * k, b.hz * k); if (b.sink <= 0) kill(j); continue; }
      if (b.sleep) { if (b.leaf && (b.wither += dt) > 2.5) b.sink = 1.5; continue; }      // fallen leaf clumps wither into the ground
      b.py = b.y; b.vy -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      { const qx = b.qx, qy = b.qy, qz = b.qz, qw = b.qw, h = dt * 0.5;     // integrate the spin
        b.qx += h * (b.wx * qw + b.wy * qz - b.wz * qy); b.qy += h * (b.wy * qw + b.wz * qx - b.wx * qz); b.qz += h * (b.wz * qw + b.wx * qy - b.wy * qx); b.qw += h * (-b.wx * qx - b.wy * qy - b.wz * qz);
        const n = 1 / Math.hypot(b.qx, b.qy, b.qz, b.qw); b.qx *= n; b.qy *= n; b.qz *= n; b.qw *= n; }
      const qx = b.qx, qy = b.qy, qz = b.qz, qw = b.qw;   // rotation matrix rows
      const m00 = 1 - 2 * (qy * qy + qz * qz), m01 = 2 * (qx * qy - qz * qw), m02 = 2 * (qx * qz + qy * qw), m10 = 2 * (qx * qy + qz * qw), m11 = 1 - 2 * (qx * qx + qz * qz), m12 = 2 * (qy * qz - qx * qw), m20 = 2 * (qx * qz - qy * qw), m21 = 2 * (qy * qz + qx * qw), m22 = 1 - 2 * (qx * qx + qy * qy);
      const sup = Math.abs(m10) * b.hx + Math.abs(m11) * b.hy + Math.abs(m12) * b.hz;
      const g = ground(b.x, b.z, Math.max(b.py, b.y) + b.ext + 0.05);     // a top within the piece's own size counts as ground: it steps up, never through
      b.contact = false;
      let cm = 0;
      if (g === -Infinity) { if (b.y < (arena.killY ?? -12) - 6) { kill(j); continue; } }
      else if (b.y - sup < g) {     // corner contacts: impulses at every corner under the ground give tumbling and settling
        let pen = 0; b.contact = true;
        const slow = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz < 1 && b.wx * b.wx + b.wy * b.wy + b.wz * b.wz < 4;
        for (let it = 0; it < (slow ? 8 : 24); it++) {        // three passes over the corners: sequential impulses settle a resting face
          const c = it & 7; if (it >= 8 && !(cm >> c & 1)) continue;
          const ax = c & 1 ? b.hx : -b.hx, ay = c & 2 ? b.hy : -b.hy, az = c & 4 ? b.hz : -b.hz;
          const rx = m00 * ax + m01 * ay + m02 * az, ry = m10 * ax + m11 * ay + m12 * az, rz = m20 * ax + m21 * ay + m22 * az;
          const d = g - (b.y + ry); if (d <= 0) continue; if (d > pen) pen = d; cm |= 1 << c;
          let vcx = b.vx + b.wy * rz - b.wz * ry, vcy = b.vy + b.wz * rx - b.wx * rz, vcz = b.vz + b.wx * ry - b.wy * rx;
          if (vcy < 0 && !slow) {
            const e = vcy < -3 ? 0.28 : 0, jn = -(1 + e) * vcy / (1 + b.invI * (rx * rx + rz * rz));
            b.vy += jn; b.wx += b.invI * (-rz * jn); b.wz += b.invI * (rx * jn);
            vcx = b.vx + b.wy * rz - b.wz * ry; vcz = b.vz + b.wx * ry - b.wy * rx;
            const vt = Math.hypot(vcx, vcz);
            if (vt > 1e-5) {
              const tx = vcx / vt, tz = vcz / vt, cx = ry * tz, cy = rz * tx - rx * tz, cz = -ry * tx;
              const jt = Math.min(0.6 * jn, vt / (1 + b.invI * (cx * cx + cy * cy + cz * cz)));
              b.vx -= jt * tx; b.vz -= jt * tz; b.wx -= b.invI * cx * jt; b.wy -= b.invI * cy * jt; b.wz -= b.invI * cz * jt;
            }
          }
        }
        b.y += pen; const damp = Math.max(0, 1 - dt * (slow ? 24 : 3)); b.wx *= damp; b.wy *= damp; b.wz *= damp;
        if (slow) {     // resting contact: no bounce, friction slows the slide
          if (b.vy < 0) b.vy = 0; const fr = Math.max(0, 1 - dt * 10); b.vx *= fr; b.vz *= fr;     // a slow piece on the ground eases onto its nearest face instead of rocking on an edge for ever
          let ax = m01, ay = m11, az = m21; if (Math.abs(m10) > Math.abs(ay)) { ax = m00; ay = m10; az = m20; } if (Math.abs(m12) > Math.abs(ay)) { ax = m02; ay = m12; az = m22; }
          if (ay < 0) { ax = -ax; ay = -ay; az = -az; }
          const cx = az, cz = -ax, sn = Math.hypot(cx, cz);    // axis x up, normalised; the angle is asin(sn)
          if (sn > 1e-4) { const f = Math.min(1, dt * 7), ang = Math.asin(Math.min(1, sn)) * f, h = Math.sin(ang / 2) / sn, rw = Math.cos(ang / 2), rx = -cx * h, rz = -cz * h;
            const qx = b.qx, qy = b.qy, qz = b.qz, qw = b.qw;
            b.qw = rw * qw - rx * qx - rz * qz; b.qx = rw * qx + rx * qw - rz * qy; b.qy = rw * qy + rz * qx - rx * qz; b.qz = rw * qz + rx * qy + rz * qw; }
        }
      }
      const l = colliders.length ? near(b.x, b.z) : NONE, rs = Math.min(b.rb, 0.5);
      for (let i = 0; i < l.length; i++) {       // side contact with walls, steps and standing props
        const c = l[i]; if (c.off || c.y1 <= b.y + b.ext + 0.05 || c.y0 >= b.y + rs) continue;
        const px = b.x < c.x0 ? c.x0 : b.x > c.x1 ? c.x1 : b.x, pz = b.z < c.z0 ? c.z0 : b.z > c.z1 ? c.z1 : b.z;
        let dx = b.x - px, dz = b.z - pz, d = Math.hypot(dx, dz);
        if (d >= rs) continue;
        if (d < 1e-6) {     // centre inside the box: leave by the nearest face, the top included
          const e0 = b.x - c.x0, e1 = c.x1 - b.x, e2 = b.z - c.z0, e3 = c.z1 - b.z, e4 = c.y1 - b.y, m = Math.min(e0, e1, e2, e3, e4);
          if (m === e4) { b.y = c.y1 + Math.min(b.hx, b.hy, b.hz); if (b.vy < 0) b.vy = 0; continue; }
          dx = m === e0 ? -1 : m === e1 ? 1 : 0; dz = dx ? 0 : m === e2 ? -1 : 1; d = 0; b.x += dx * (m + rs); b.z += dz * (m + rs);
        }
        else { dx /= d; dz /= d; b.x += dx * (rs - d); b.z += dz * (rs - d); }
        const vn = b.vx * dx + b.vz * dz; if (vn < 0) { b.vx -= 1.3 * vn * dx; b.vz -= 1.3 * vn * dz; }
      }
      for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) for (let k = head[hkey(b.x + ix * 0.8, b.z + iz * 0.8)]; k >= 0; k = next[k]) {   // pieces rest on pieces
        const o = bodies[k]; if (o === b || !o || o.sink) continue;
        const dx = b.x - o.x, dy = b.y - o.y, dz = b.z - o.z, R = b.rb + o.rb, d2 = dx * dx + dy * dy + dz * dz; if (d2 >= R * R || d2 < 1e-10) continue;
        const d = Math.sqrt(d2), ov = (R - d) * (o.sleep ? 1 : 0.5), nx = dx / d, ny = dy / d, nz = dz / d;
        b.x += nx * ov; b.y += ny * ov; b.z += nz * ov;
        const vn = b.vx * nx + b.vy * ny + b.vz * nz; if (vn < 0) { b.vx -= vn * nx; b.vy -= vn * ny; b.vz -= vn * nz; }
        if (ny > 0.5) {     // lying on another piece: rests there like on the ground
          b.contact = true; const fr = Math.max(0, 1 - dt * (o.sleep ? 14 : 5)); b.vx *= fr; b.vz *= fr; b.wx *= fr; b.wy *= fr; b.wz *= fr;
          if (o.sleep && b.vy < 0 && b.vy > -2) b.vy = 0;
        }
      }
      const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz, w2 = b.wx * b.wx + b.wy * b.wy + b.wz * b.wz;
      if (b.contact && v2 < 0.06 && w2 < 0.12) { b.rest += dt; if (b.rest > 0.35) { b.sleep = true; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0; } } else b.rest = 0;
      setTRS(b.P, b.i, b.x, b.y, b.z, qx, qy, qz, qw, b.hx * 2, b.hy * 2, b.hz * 2);
    }
  }
  function impulse(x, y, z, r, power, up = 0) {
    if (!(r > 0)) return 0; let n = 0;
    for (const b of bodies) {
      if (b.sink) continue; const dx = b.x - x, dy = b.y - y, dz = b.z - z, d = Math.hypot(dx, dy, dz); if (d > r) continue;
      const f = power * (1 - d / r) / Math.max(1, b.hx * b.hy * b.hz * 8) ** 0.33, k = 1 / (d || 1);
      b.vx += dx * k * f; b.vy += Math.max(0, dy * k) * f + up * (1 - d / r); b.vz += dz * k * f;
      b.wx += (dz * k) * f * 1.5; b.wz -= (dx * k) * f * 1.5; b.sleep = false; b.rest = 0; n++;
    }
    return n;
  }

  // ---------- particles drawing ----------
  function stepParticles(dt, time) {
    const dm = dust.m.instanceMatrix.array, da = dust.aC.array; let n = 0;
    for (let i = dust.list.length - 1; i >= 0; i--) { const q = dust.list[i]; q.age += dt; if (q.age >= q.life) { dust.list.splice(i, 1); continue; } }
    for (const q of dust.list) {
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vx *= 1 - dt * 1.5; q.vz *= 1 - dt * 1.5; q.vy *= 1 - dt;
      const f = q.age / q.life, s = q.size * (1 + f * 1.6), o = n * 16;
      dm.fill(0, o, o + 16); dm[o] = s; dm[o + 5] = s; dm[o + 10] = s; dm[o + 12] = q.x; dm[o + 13] = q.y; dm[o + 14] = q.z; dm[o + 15] = 1;
      da[n * 4] = q.r; da[n * 4 + 1] = q.g; da[n * 4 + 2] = q.b; da[n * 4 + 3] = q.a * Math.min(1, f * 6) * (1 - f); n++;
    }
    dust.m.count = n; dust.m.instanceMatrix.needsUpdate = true; dust.aC.needsUpdate = true;
    const fm = fire.m.instanceMatrix.array, fa = fire.aC.array; n = 0;
    if (flames === own) for (let i = 0; i < own.sources.length && n < fire.n - 4; i++) {
      const s = own.sources[i]; if (!(s.k > 0.01)) continue;
      for (let t = 0; t < 4; t++) {     // four tongues per seat, offset so the fire has body
        const a = i * 2.4 + t * 2.1, r = t ? s.size * 0.32 : 0, sz = s.size * s.k * (t ? 0.8 : 1.15), o = n * 16;
        fm.fill(0, o, o + 16); fm[o] = sz; fm[o + 5] = sz; fm[o + 10] = sz; fm[o + 12] = s.x + Math.cos(a) * r; fm[o + 13] = s.y - sz * 0.25; fm[o + 14] = s.z + Math.sin(a) * r; fm[o + 15] = 1;
        fa[n * 4] = 0; fa[n * 4 + 1] = 1.1; fa[n * 4 + 2] = (i * 0.37 + t * 0.21) % 1; fa[n * 4 + 3] = 1; n++;
      }
    }
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i]; e.age += dt; if (e.age >= e.life || n >= fire.n) { embers.splice(i, 1); continue; }
      e.vy += (e.vy > 0 ? -1.5 : -2.5) * dt; e.x += (e.vx + Math.sin(time * 3 + i) * 0.4) * dt; e.y += e.vy * dt; e.z += e.vz * dt;
      const o = n * 16, s = 0.08; fm.fill(0, o, o + 16); fm[o] = s; fm[o + 5] = s; fm[o + 10] = s; fm[o + 12] = e.x; fm[o + 13] = e.y; fm[o + 14] = e.z; fm[o + 15] = 1;
      fa[n * 4] = 1; fa[n * 4 + 1] = 2.2 * (1 - e.age / e.life); fa[n * 4 + 2] = 0; fa[n * 4 + 3] = 1; n++;
    }
    fire.m.count = n; fire.m.instanceMatrix.needsUpdate = true; fire.aC.needsUpdate = true; fire.m.material.uniforms.uTime.value = time;
  }

  // ---------- reset, state ----------
  function resetProp(p) {
    for (let j = bodies.length - 1; j >= 0; j--) if (bodies[j].owner === p.id) kill(j);
    for (let j = topples.length - 1; j >= 0; j--) if (topples[j].p === p) topples.splice(j, 1);
    extinguish(p);
    p.hp = p.maxHp; p.stage = 0; p.broken = false; p.burning = 0; p.burnAge = 0; p.charred = false; p.fall = null; p.dq = 0;
    for (const c of p.cols) c.off = false;
    if (p.mesh) p.mesh.visible = true;
    for (const t of p.parts) {
      if (t.ox !== undefined) { t.wx = t.ox; t.wy = t.oy; t.wz = t.oz; [t.qx, t.qy, t.qz, t.qw] = t.oq; t.ox = undefined; }
      if (t.hidden && !(p.mesh && t.fl.includes('h'))) t.hidden = false;
      t.sy = t.sy0; t.wy = t.wy0; t.char = 0; drawPart(p, t);
    }
  }
  const D = {
    list, rubble, group, onStage: null, add, hit, ignite, impulse,
    get bodies() { return bodies; },
    update(dt, time, fighters) {
      if (!(dt > 0)) return; dt = Math.min(dt, 0.1); now = Number.isFinite(time) ? time : now + dt;
      for (const p of list) if (p.burning > 0) stepFire(p, dt);
      const n = Math.ceil(dt / (1 / 60));
      for (let s = 0; s < n; s++) {
        for (let j = topples.length - 1; j >= 0; j--) if (stepTopple(topples[j], dt / n)) topples.splice(j, 1);
        stepBodies(dt / n, s === 0 ? fighters : null);
      }
      stepParticles(dt, now);
      for (const k of PRIMS) { const P = pools[k]; P.mesh.count = P.n; if (P.dirty) { P.mesh.instanceMatrix.needsUpdate = true; P.fx.needsUpdate = true; P.mesh.instanceColor.needsUpdate = true; P.dirty = false; } }
    },
    reset() { for (const p of list) resetProp(p); while (bodies.length) kill(bodies.length - 1); topples.length = 0; rubble.length = 0; dust.list.length = 0; embers.length = 0; },
    state() { return list.map((p) => [Math.round(p.hp * 10) / 10, Math.round(Math.max(0, p.burning) * 10) / 10, p.dq, p.charred ? 1 : 0]); },
    apply(arr) {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < list.length && i < arr.length; i++) {
        const p = list[i], s = arr[i]; if (!Array.isArray(s)) continue;
        const hp = Math.max(0, Math.min(p.maxHp, +s[0])), dq = (s[2] | 0) & 15; if (!Number.isFinite(hp)) continue;
        if (hp === p.hp && !!s[3] === p.charred && (+s[1] > 0) === (p.burning > 0)) continue;
        resetProp(p);
        if (s[3]) { p.burns && ignite(i, 0.01); p.burnAge = 5; p.burning = Math.max(0.01, +s[1] || 0); stepFire(p, 0); }
        if (hp < p.hp) hit(i, p.hp - hp, { dx: Math.cos(dq * TAU / 16), dz: Math.sin(dq * TAU / 16) });
        p.hp = hp; if (+s[1] > 0 && !p.broken) ignite(i, +s[1]);
      }
    },
    stats() {
      let calls = 0, tris = 0, live = 0;
      for (const k of PRIMS) { const P = pools[k]; if (P.n - P.free.length > 0) { calls++; tris += (P.n - P.free.length) * P.tris; } }
      if (dust.m.count) calls++; if (fire.m.count) calls++;
      for (const b of bodies) if (!b.sink) live++;
      return { props: list.length, bodies: live, awake: bodies.filter((b) => !b.sleep && !b.sink).length, calls, tris: Math.round(tris), broken: list.filter((p) => p.broken).length };
    },
    dispose() { scene && scene.remove(group); for (const k of PRIMS) { pools[k].mesh.geometry.dispose(); pools[k].mesh.dispose(); } MAT.dispose(); },
  };
  return D;
}
