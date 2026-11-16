// Regalia: the mukut (crown), halo, armour, jewelry and cloth of a deva. Built in code, in the character's rest pose
// (arms out), fitted to the body by measuring it, then skinned rigidly to the bones it rides on.
//
// Contract with fighter.js (do not change without changing both):
//   adorn(ch, look, el, opts?) -> { made: Mesh[], gemMat, sash, cloth2, halo, update?(dt, s), dispose?() }
//     ch   = { root, skel, bones: Map<name, Bone>, hipY, clips } from buildCharacter(); the body is already sculpted and
//            proportioned when adorn runs, so MEASURE the body (rest-pose vertices) instead of hard-coding sizes.
//     look = LOOKS[el] from fighter.js (colours, female flag ...); el = 'fire' | 'water' | 'earth' | 'wind'
//     opts = { quality: 'low' } (or look.quality === 'low'): no cloth simulation and no living element parts.
//     sash / cloth2: the materials the player's colour choice tints (fighter.js calls sash.color.set()).
//     update(dt, s): optional, called once a frame after the skeleton is posed (s = the fighter state given to
//            model.update: {x, y, z, yaw, pitch, vx, vz, grounded, act, at, wind, frozen, ...}); for cloth, flames, spin.
//     dispose(): optional, frees what adorn created beyond the fields above.
//
// Draw calls: every static piece goes into one skinned mesh per material (each vertex carries the one or two bones it
// rides on), so a deva's whole regalia is about ten draws: gold, gems, the element metal, element extras, cord,
// halo, two cloth meshes and the living element particles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCloth } from './cloth.js';

const TAU = Math.PI * 2, TILE = .085;                  // TILE: metres of surface one repeat of the engraving covers
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), FWD = V(0, 0, 1);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Each deva's own armour. gem: jewel colour; second: second cloth; metal: what the straps / second armour are made of;
// enamel: the colour inlaid in the gold; tilak: [colour, x, y, w, h] marks (kept for other modules; heroskin.js paints its own); eye: iris glow.
export const KIT = {
  fire: { gem: 0xff1f2a, second: '#17100e', metal: 'leather', enamel: '#a3121c', halo: 0, tilak: [[0xd0101a, 0, .0, .013, .05], [0xffc23a, 0, -.012, .06, .008], [0xffc23a, 0, .012, .06, .008]], eye: 0xffa020 },
  water: { gem: 0x2350ff, second: '#0f6f7a', metal: 'pearl', enamel: '#0d6c78', halo: 1, tilak: [[0xffffff, -.014, 0, .008, .05], [0xffffff, .014, 0, .008, .05], [0xffffff, 0, -.026, .036, .008]], eye: 0x9fd8ff },
  wind: { gem: 0xcfe8ff, second: '#f4f6f8', metal: 'silver', enamel: '#16a090', halo: 2, tilak: [[0xffffff, 0, .016, .062, .007], [0xffffff, 0, 0, .062, .007], [0xffffff, 0, -.016, .062, .007], [0x18b89a, 0, 0, .014, .014]], eye: 0xd8fff0 },
  earth: { gem: 0x14b85a, second: '#6a4426', metal: 'bronze', enamel: '#1d7a3a', halo: 3, tilak: [[0xd0101a, 0, .012, .012, .04], [0xd0101a, 0, -.024, .02, .02]], eye: 0xffd070 },
  // Indra: gold, white silver and royal blue, sapphires; Yama: iron worked with gold, rubies, red and near-black silk
  storm: { gem: 0x3f86ff, second: '#efe8d6', metal: 'silver', enamel: '#1f4fc0', halo: 4, haloC: 0xffe08a, tilak: [[0xffd84a, 0, 0, .01, .05]], eye: 0xfff0a8 },
  shade: { gem: 0xc4102c, second: '#1a1014', metal: 'iron', enamel: '#7a0f24', halo: 5, haloC: 0x8a5cff, tilak: [[0xc4102c, 0, 0, .012, .05]], eye: 0xc8a0ff },
  plain: { gem: 0xd03030, second: '#3a2a1a', metal: 'bronze', enamel: '#a3121c', halo: 6, haloC: 0xffd76a, tilak: [], eye: 0xffd070 },   // any element this file does not know
};

// ---------------------------------------------------------------------------------------------
// Procedural surface textures (canvas): worked gold with filigree and enamel, hammered bronze, tooled leather, and
// silk with a zari (gold thread) border. Each is a colour map, a normal map from a drawn height field, and one
// roughness (green) / metalness (blue) map. Cached per kind, shared by every fighter.
const TEX = new Map();
const cached = (k, f) => { if (!TEX.has(k)) TEX.set(k, f()); return TEX.get(k); };
const cnv = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function ctex(c, color, wrap = true) { const t = new THREE.CanvasTexture(c); if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t; }
const red = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, h = new Float32Array(c.width * c.height); for (let i = 0; i < h.length; i++) h[i] = d[i * 4] / 255; return h; };
function blurred(c, px) { const o = cnv(c.width, c.height), g = o.getContext('2d'); g.filter = `blur(${px}px)`; for (const dx of [-c.width, 0, c.width]) for (const dy of [-c.height, 0, c.height]) g.drawImage(c, dx, dy); return o; }
function normalTex(h, w, ht, k) {                     // tangent-space normals from a height field (wraps at the edges)
  const c = cnv(w, ht), g = c.getContext('2d'), img = g.createImageData(w, ht), d = img.data;
  const H = (x, y) => h[((y + ht) % ht) * w + ((x + w) % w)];
  for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * k, dy = (H(x, y + 1) - H(x, y - 1)) * k, l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    d[i] = (-dx / l * .5 + .5) * 255; d[i + 1] = (dy / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return ctex(c, false);
}
function paint(w, ht, f) {                            // f(i) -> [r, g, b, rough, metal]: a colour canvas and a rough/metal canvas
  const a = cnv(w, ht), b = cnv(w, ht), ga = a.getContext('2d'), gb = b.getContext('2d'), ia = ga.createImageData(w, ht), ib = gb.createImageData(w, ht);
  for (let i = 0; i < w * ht; i++) { const [r, g, bl, ro, me] = f(i); ia.data.set([r, g, bl, 255], i * 4); ib.data.set([255, ro * 255, me * 255, 255], i * 4); }
  ga.putImageData(ia, 0, 0); gb.putImageData(ib, 0, 0); return [ctex(a, true), ctex(b, false)];
}
const hex = (s) => { const n = parseInt(s.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
function spiral(g, x, y, r0, a0, turns, dir) { g.beginPath(); for (let t = 0; t <= turns * TAU; t += .15) { const r = r0 * (1 - t / (turns * TAU) * .85); g.lineTo(x + Math.cos(a0 + dir * t) * r, y + Math.sin(a0 + dir * t) * r); } g.stroke(); }
// Worked metal: lotus medallions with bead rings and enamelled petals, scroll vines between them, a hatched ground.
function filigree(n) {
  const c = cnv(n), g = c.getContext('2d'), m = cnv(n), gm = m.getContext('2d'), h = n / 2;
  g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, n, n); gm.fillStyle = '#000'; gm.fillRect(0, 0, n, n); g.lineCap = gm.lineCap = 'round';
  g.strokeStyle = 'rgba(30,30,30,.4)'; g.lineWidth = 1; for (let i = -n; i < n; i += 5) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + n, n); g.stroke(); }
  g.strokeStyle = '#d8d8d8'; g.lineWidth = h * .035;
  for (const x of [0, h, n]) for (const y of [0, h, n]) for (let q = 0; q < 4; q++) spiral(g, x + Math.cos(q * TAU / 4 + .78) * h * .16, y + Math.sin(q * TAU / 4 + .78) * h * .16, h * .13, q * TAU / 4, 1.6, q % 2 ? 1 : -1);
  for (const [ox, oy] of [[0, 0], [h, 0], [0, h], [h, h]]) {
    const x = ox + h / 2, y = oy + h / 2;
    for (let i = 0; i < 8; i++) {                     // eight lotus petals, enamel inside a raised gold outline
      g.save(); g.translate(x, y); g.rotate(i * TAU / 8); gm.save(); gm.translate(x, y); gm.rotate(i * TAU / 8);
      const petal = (gg) => { gg.beginPath(); gg.moveTo(0, h * .06); gg.quadraticCurveTo(h * .13, h * .2, 0, h * .32); gg.quadraticCurveTo(-h * .13, h * .2, 0, h * .06); };
      petal(g); g.fillStyle = '#5a5a5a'; g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = h * .025; g.stroke();
      petal(gm); gm.fillStyle = '#fff'; gm.fill(); g.restore(); gm.restore();
    }
    g.strokeStyle = '#f0f0f0'; g.lineWidth = h * .045; g.beginPath(); g.arc(x, y, h * .37, 0, TAU); g.stroke();
    g.fillStyle = '#ffffff'; for (let i = 0; i < 20; i++) { g.beginPath(); g.arc(x + Math.cos(i * TAU / 20) * h * .44, y + Math.sin(i * TAU / 20) * h * .44, h * .024, 0, TAU); g.fill(); }
    const rg = g.createRadialGradient(x, y, 0, x, y, h * .07); rg.addColorStop(0, '#fff'); rg.addColorStop(1, '#888'); g.fillStyle = rg; g.beginPath(); g.arc(x, y, h * .07, 0, TAU); g.fill();
  }
  return [red(blurred(c, 1)), red(blurred(m, .6))];
}
function hammered(n) {                                // overlapping hammer dimples and a few engraved leaf lines
  const c = cnv(n), g = c.getContext('2d'); g.fillStyle = '#b0b0b0'; g.fillRect(0, 0, n, n);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) { const x = rnd() * n, y = rnd() * n, r = 6 + rnd() * 14; for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { const rg = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); rg.addColorStop(0, 'rgba(0,0,0,.28)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2); } }
  g.strokeStyle = 'rgba(20,20,20,.7)'; g.lineWidth = 2; for (let k = 0; k < 4; k++) { const y = (k + .5) * n / 4; g.beginPath(); for (let x = 0; x <= n; x += 4) g.lineTo(x, y + Math.sin(x / n * TAU * 2) * 10); g.stroke(); }
  return red(blurred(c, 1.2));
}
// kind: 'gold' (+ enamel colour) | 'silver' | 'leather' | 'bronze' -> { map, normalMap, rm }
function metalSet(kind, enamel = '#a3121c') {
  return cached('metal:' + kind + enamel, () => {
    const n = 256;
    if (kind === 'bronze') { const h = hammered(n); const [map, rm] = paint(n, n, (i) => { const v = .55 + .55 * h[i]; return [176 * v, 112 * v, 52 * v, .3 + (1 - h[i]) * .35, 1]; }); return { map, rm, normalMap: normalTex(h, n, n, 4) }; }
    const [h, m] = filigree(n), en = hex(enamel);
    const base = kind === 'silver' ? [252, 250, 246] : kind === 'leather' ? [104, 58, 30] : kind === 'iron' ? [58, 60, 70] : [255, 200, 104];
    const [map, rm] = paint(n, n, (i) => {
      const v = .78 + .3 * h[i], e = smooth(.55, .8, m[i]) * (kind === 'leather' || kind === 'iron' ? 0 : .55);
      // leather and iron: the raised lines of the pattern are gold inlay (damascened iron for Yama)
      if (kind === 'leather' || kind === 'iron') { const gld = smooth(.62, .8, h[i]), ir = kind === 'iron'; return [base[0] * v * (1 - gld) + 230 * gld, base[1] * v * (1 - gld) + 170 * gld, base[2] * v * (1 - gld) + 70 * gld, ir ? .42 - gld * .2 : .75 - gld * .5, ir ? 1 : gld]; }
      return [base[0] * v * (1 - e) + en[0] * e, base[1] * v * (1 - e) + en[1] * e, base[2] * v * (1 - e) + en[2] * e, e ? .3 : .12 + (1 - h[i]) * .32, 1 - e];
    });
    return { map, rm, normalMap: normalTex(h, n, n, 3.5) };
  });
}
// Border bands, so a crown, a belt and a bracer do not all wear the same tiled wallpaper. Four rows of 64 px, one per
// style (sweep() with `bv` maps a band's height onto one row): 1 bead rims and lotus arches (crowns), 2 rope rims and
// enamelled lozenges (belts), 3 a fluted arcade (bracers), 4 chevrons between dotted rims (armlets, chokers, anklets).
function borderSet(kind, enamel) {
  return cached('border:' + kind + enamel, () => {
    const n = 256, c = cnv(n), g = c.getContext('2d'), m = cnv(n), gm = m.getContext('2d');
    g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, n, n); gm.fillStyle = '#000'; gm.fillRect(0, 0, n, n); g.lineCap = gm.lineCap = 'round';
    const dots = (y, r, step) => { g.fillStyle = '#fff'; for (let x = step / 2; x < n; x += step) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); } };
    const rule = (y, w) => { g.fillStyle = '#e8e8e8'; g.fillRect(0, y - w / 2, n, w); };
    const rope = (y) => { g.strokeStyle = '#f4f4f4'; g.lineWidth = 3; for (let x = -6; x < n + 6; x += 6) { g.beginPath(); g.moveTo(x, y + 4); g.lineTo(x + 6, y - 4); g.stroke(); } };
    const both = (f) => { f(g, '#5a5a5a'); f(gm, '#fff'); };
    // row 1 (canvas top = the last row in v): crowns
    let o = 192; dots(o + 6, 3.4, 8); dots(o + 58, 3.4, 8); rule(o + 12, 2.5); rule(o + 52, 2.5);
    for (let x = 0; x < n; x += 32) both((gg, f) => { gg.beginPath(); gg.moveTo(x + 4, o + 48); gg.quadraticCurveTo(x + 4, o + 22, x + 16, o + 16); gg.quadraticCurveTo(x + 28, o + 22, x + 28, o + 48); gg.closePath(); gg.fillStyle = f; gg.fill(); if (gg === g) { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 16, o + 34, 3, 0, TAU); g.fill(); g.beginPath(); g.arc(x, o + 42, 2.5, 0, TAU); g.fill(); } });
    // row 2: belts
    o = 128; rope(o + 7); rope(o + 57); rule(o + 13, 2); rule(o + 51, 2);
    for (let x = 0; x < n; x += 32) both((gg, f) => { gg.beginPath(); gg.moveTo(x + 16, o + 17); gg.lineTo(x + 30, o + 32); gg.lineTo(x + 16, o + 47); gg.lineTo(x + 2, o + 32); gg.closePath(); gg.fillStyle = f; gg.fill(); if (gg === g) { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); const rg = g.createRadialGradient(x + 16, o + 32, 0, x + 16, o + 32, 5); rg.addColorStop(0, '#fff'); rg.addColorStop(1, '#999'); g.fillStyle = rg; g.beginPath(); g.arc(x + 16, o + 32, 5, 0, TAU); g.fill(); } });
    dots(o + 32, 2.2, 32);
    // row 3: bracers
    o = 64; rule(o + 6, 4); rule(o + 58, 4);
    for (let x = 0; x < n; x += 16) { g.strokeStyle = '#e0e0e0'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 8, o + 14); g.lineTo(x + 8, o + 40); g.stroke(); g.lineWidth = 2.5; g.beginPath(); g.arc(x + 8, o + 44, 7, Math.PI, 0, true); g.stroke(); }
    for (let x = 0; x < n; x += 32) both((gg, f) => { gg.beginPath(); gg.arc(x + 16, o + 25, 5, 0, TAU); gg.fillStyle = f; gg.fill(); });
    // row 4: armlets, chokers, anklets
    o = 0; dots(o + 7, 3, 9); dots(o + 57, 3, 9);
    both((gg, f) => { for (let x = 0; x < n; x += 32) { gg.beginPath(); gg.moveTo(x, o + 46); gg.lineTo(x + 16, o + 18); gg.lineTo(x + 32, o + 46); gg.closePath(); gg.fillStyle = f; gg.fill(); } });
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); for (let x = 0; x <= n; x += 16) g.lineTo(x, o + ((x / 16) % 2 ? 18 : 46)); g.stroke();
    const h = red(blurred(c, 1)), mk = red(blurred(m, .6)), en = hex(enamel), iron = kind === 'iron', silv = kind === 'silver';
    const base = silv ? [250, 248, 244] : iron ? [58, 60, 70] : kind === 'bronze' ? [176, 112, 52] : [255, 200, 104];
    const [map, rm] = paint(n, n, (i) => {
      const v = .76 + .32 * h[i], e = smooth(.55, .8, mk[i]) * .7, gl = iron ? smooth(.6, .8, h[i]) : 0;   // iron: raised work is gold
      const b = [base[0] * (1 - gl) + 240 * gl, base[1] * (1 - gl) + 178 * gl, base[2] * (1 - gl) + 76 * gl];
      return [b[0] * v * (1 - e) + en[0] * e, b[1] * v * (1 - e) + en[1] * e, b[2] * v * (1 - e) + en[2] * e, e ? .3 : .14 + (1 - h[i]) * .3, 1 - e];
    });
    map.wrapT = rm.wrapT = THREE.ClampToEdgeWrapping; const nm = normalTex(h, n, n, 4); nm.wrapT = THREE.ClampToEdgeWrapping;
    return { map, rm, normalMap: nm };
  });
}
function scaleSet() {                                 // fish scales for Varuna's shoulders: iridescent teal, gold edges
  return cached('scale', () => {
    const n = 128, c = cnv(n), g = c.getContext('2d'), col = cnv(n), gc = col.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
    for (let r = -1; r < 10; r++) for (let q = -1; q < 9; q++) {
      const x = q * 16 + (r % 2 ? 8 : 0) + 8, y = r * 13;
      const hg = g.createRadialGradient(x, y - 4, 1, x, y, 11); hg.addColorStop(0, '#fff'); hg.addColorStop(.85, '#999'); hg.addColorStop(1, '#222'); g.fillStyle = hg; g.beginPath(); g.arc(x, y, 10, 0, Math.PI); g.fill();
      const cg = gc.createRadialGradient(x, y + 2, 1, x, y, 11); cg.addColorStop(0, '#7ff2dc'); cg.addColorStop(.6, '#1a9a9a'); cg.addColorStop(.92, '#0b4c5c'); cg.addColorStop(1, '#e8b84a'); gc.fillStyle = cg; gc.beginPath(); gc.arc(x, y, 10, 0, Math.PI); gc.fill();
    }
    const h = red(blurred(c, .8)), map = ctex(col, true); return { map, normalMap: normalTex(h, n, n, 3) };
  });
}
// Silk with a zari border: the hem band and side borders are gold thread (untinted, metallic), the rest is silk the
// player's colour tints, with a faint woven motif. motif per deva: flames, waves, feathers, leaves.
function motif(g, el, x, y, s) {
  g.save(); g.translate(x, y); g.scale(s, s); g.beginPath();
  if (el === 'fire') { g.moveTo(-6, 10); g.bezierCurveTo(-12, 0, -2, -4, -4, -12); g.bezierCurveTo(4, -4, 10, -2, 6, 10); g.closePath(); g.moveTo(-2, 10); g.bezierCurveTo(-4, 4, 0, 2, 0, -3); g.bezierCurveTo(4, 3, 4, 6, 2, 10); }
  else if (el === 'water') { g.arc(0, 2, 8, Math.PI, 0); g.arc(4, 2, 4, 0, Math.PI, true); g.arc(2, 2, 2, Math.PI, 0); g.moveTo(-12, 10); g.lineTo(12, 10); }
  else if (el === 'wind') { g.moveTo(0, 11); g.bezierCurveTo(-11, 4, -8, -10, 2, -12); g.bezierCurveTo(9, -6, 3, 2, 0, 11); g.moveTo(0, 11); g.lineTo(1, -10); }
  else if (el === 'storm') { g.moveTo(-3, -12); g.lineTo(5, -2); g.lineTo(0, -1); g.lineTo(4, 12); g.lineTo(-5, 0); g.lineTo(0, -1); g.closePath(); }       // a lightning stroke
  else if (el === 'shade') { g.arc(0, 0, 9, 0, TAU); g.moveTo(4, 0); g.arc(0, 0, 4, 0, TAU, true); for (let i = 0; i < 8; i++) { g.moveTo(Math.cos(i * TAU / 8) * 4, Math.sin(i * TAU / 8) * 4); g.lineTo(Math.cos(i * TAU / 8) * 9, Math.sin(i * TAU / 8) * 9); } }   // the wheel of dharma
  else if (el === 'plain') { g.arc(0, 0, 7, 0, TAU); }
  else { g.moveTo(0, 11); g.quadraticCurveTo(-11, 0, 0, -12); g.quadraticCurveTo(11, 0, 0, 11); g.moveTo(0, 10); g.lineTo(0, -10); g.moveTo(-9, 11); g.quadraticCurveTo(-14, 2, -8, -2); g.moveTo(9, 11); g.quadraticCurveTo(14, 2, 8, -2); }
  g.restore();
}
function zariSet(el) {
  return cached('zari:' + el, () => {
    const W = 256, H = 512, mk = cnv(W, H), g = mk.getContext('2d'), dm = cnv(W, H), gd = dm.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 2.2;
    g.fillRect(0, H - 92, W, 5); g.fillRect(0, H - 14, W, 4); g.fillRect(0, H - 80, W, 2); g.fillRect(0, H - 24, W, 2);          // hem band rules
    for (let x = 16; x < W; x += 32) { motif(g, el, x, H - 52, 1.35); g.fill(); g.stroke(); }
    for (let x = 0; x < W; x += 8) { g.beginPath(); g.arc(x + 4, H - 86, 2, 0, TAU); g.fill(); g.beginPath(); g.arc(x + 4, H - 19, 2, 0, TAU); g.fill(); }
    for (const x of [3, W - 13]) { g.fillRect(x, 0, 10, H); }                                  // side borders
    for (let y = 8; y < H - 92; y += 16) for (const x of [8, W - 8]) { g.fillStyle = '#000'; g.beginPath(); g.arc(x, y, 2.4, 0, TAU); g.fill(); g.fillStyle = '#fff'; }
    for (let y = 30; y < H - 110; y += 56) for (let x = 40 + (y / 56 % 2) * 30; x < W - 30; x += 60) { g.save(); g.globalAlpha = .9; motif(g, el, x, y, .7); g.lineWidth = 1.6; g.stroke(); g.restore(); }   // small butis on the silk
    gd.fillStyle = '#000'; gd.fillRect(0, 0, W, H); gd.strokeStyle = '#fff'; gd.lineWidth = 1; for (let y = 0; y < H; y += 3) { gd.globalAlpha = .25 + (y % 6 ? 0 : .2); gd.beginPath(); gd.moveTo(0, y); gd.lineTo(W, y); gd.stroke(); }
    const m = red(mk), wv = red(dm), h = new Float32Array(W * H);
    for (let i = 0; i < h.length; i++) h[i] = m[i] * .8 + wv[i] * .12;
    const hb = red(blurred(mk, .7));
    // Yama's silk has dark borders (near-black worked with a dull gold line) instead of bright zari
    const dark = el === 'shade', [map, rm] = paint(W, H, (i) => { const z = m[i] > .5 ? 1 : 0, sh = .8 + .2 * hb[i]; return z ? (dark ? [40 + 120 * hb[i] * hb[i], 24 + 80 * hb[i] * hb[i], 26 + 30 * hb[i] * hb[i], .5, 1] : [255 * sh, 200 * sh, 96 * sh, .32, 1]) : [238, 236, 232, .55, 0]; });
    map.wrapS = map.wrapT = rm.wrapS = rm.wrapT = THREE.ClampToEdgeWrapping;
    const nm = normalTex(h, W, H, 2.5); nm.wrapS = nm.wrapT = THREE.ClampToEdgeWrapping; return { map, rm, normalMap: nm };
  });
}
// cloth material: zari areas (metalness map = 1) keep their gold; the silk takes the material colour
function silk(color, el) {
  const z = zariSet(el), m = new THREE.MeshStandardMaterial({ color, map: z.map, normalMap: z.normalMap, roughnessMap: z.rm, metalnessMap: z.rm, metalness: 1, roughness: 1, side: THREE.DoubleSide, envMapIntensity: .8 });
  m.normalScale.set(.6, .6);
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 sampledDiffuseColor = texture2D( map, vMapUv ); float zari = texture2D( metalnessMap, vMetalnessMapUv ).b; diffuseColor.rgb = mix( diffuseColor.rgb * sampledDiffuseColor.rgb, sampledDiffuseColor.rgb, zari );'); };
  return m;
}

// ---------------------------------------------------------------------------------------------
// Shapes: flat outlines extruded into bevelled plates, one unit tall (y = 0 at the root, 1 at the tip).
const SHAPES = {
  petal: (s) => { s.moveTo(-.22, 0); s.quadraticCurveTo(-.55, .45, 0, 1); s.quadraticCurveTo(.55, .45, .22, 0); },
  flame: (s) => { s.moveTo(-.3, 0); s.bezierCurveTo(-.62, .3, -.2, .5, -.28, .72); s.bezierCurveTo(-.3, .86, -.05, .92, .08, 1); s.bezierCurveTo(.02, .82, .22, .74, .26, .56); s.bezierCurveTo(.4, .62, .44, .4, .36, .3); s.quadraticCurveTo(.36, .1, .3, 0); },
  feather: (s) => { s.moveTo(-.1, 0); s.quadraticCurveTo(-.4, .45, -.1, .86); s.lineTo(-.06, .8); s.quadraticCurveTo(-.08, .95, .05, 1); s.quadraticCurveTo(.3, .6, .16, .3); s.lineTo(.2, .26); s.quadraticCurveTo(.2, .1, .1, 0); },
  leaf: (s) => { s.moveTo(-.06, 0); s.quadraticCurveTo(-.5, .38, -.04, .9); s.lineTo(0, 1); s.lineTo(.04, .9); s.quadraticCurveTo(.5, .38, .06, 0); },
  shell: (s) => { s.moveTo(-.12, 0); s.lineTo(-.5, .55); for (let i = 0; i < 5; i++) { const a = -.5 + i * .2; s.quadraticCurveTo(a + .1, .82 + (i === 2 ? .16 : i % 2 ? .1 : .04), a + .2, .55 + (i === 1 || i === 3 ? .1 : i === 2 ? .12 : 0)); } s.lineTo(.12, 0); },
  wave: (s) => { s.moveTo(-.5, 0); s.quadraticCurveTo(-.55, .75, .1, .95); s.quadraticCurveTo(.55, 1.0, .48, .62); s.quadraticCurveTo(.42, .38, .2, .5); s.quadraticCurveTo(.06, .58, .04, .42); s.quadraticCurveTo(.14, .12, .5, 0); },
  peak: (s) => { s.moveTo(-.5, 0); s.lineTo(-.3, .45); s.lineTo(-.18, .38); s.lineTo(0, 1); s.lineTo(.16, .55); s.lineTo(.28, .64); s.lineTo(.5, 0); },
  // Airavata's head from the front: dome, fanned ears, the trunk curling at the bottom (y = 0)
  elephant: (s) => { s.moveTo(-.06, .05); s.quadraticCurveTo(-.1, .3, -.12, .5); s.lineTo(-.2, .5); s.bezierCurveTo(-.58, .42, -.62, .95, -.3, .92); s.quadraticCurveTo(-.2, 1.02, 0, 1); s.quadraticCurveTo(.2, 1.02, .3, .92); s.bezierCurveTo(.62, .95, .58, .42, .2, .5); s.lineTo(.12, .5); s.quadraticCurveTo(.1, .3, .1, .1); s.quadraticCurveTo(.12, -.02, .02, 0); s.quadraticCurveTo(-.04, 0, -.06, .05); },
  // the makara, Varuna's sea creature, in profile facing +x: open jaws, the snout curling up, a crest streaming back
  makara: (s) => { s.moveTo(-.45, .1); s.lineTo(.2, .1); s.quadraticCurveTo(.45, .12, .5, .3); s.lineTo(.3, .32); s.lineTo(.45, .45); s.quadraticCurveTo(.56, .7, .4, .86); s.quadraticCurveTo(.3, .95, .27, .8); s.quadraticCurveTo(.32, .66, .15, .62); s.quadraticCurveTo(0, .76, -.15, 1); s.quadraticCurveTo(-.28, .76, -.5, .9); s.quadraticCurveTo(-.38, .5, -.45, .1); },
  // Vayu's antelope (krishnamriga) from the front: muzzle at the bottom, ears, two long horns
  deer: (s) => { s.moveTo(-.08, 0); s.quadraticCurveTo(-.16, .3, -.14, .45); s.lineTo(-.32, .5); s.lineTo(-.17, .56); s.lineTo(-.34, 1); s.lineTo(-.1, .6); s.quadraticCurveTo(0, .64, .1, .6); s.lineTo(.34, 1); s.lineTo(.17, .56); s.lineTo(.32, .5); s.lineTo(.14, .45); s.quadraticCurveTo(.16, .3, .08, 0); s.lineTo(-.08, 0); },
  bolt: (s) => { s.moveTo(-.12, 0); s.lineTo(.22, .46); s.lineTo(.04, .48); s.lineTo(.3, 1); s.lineTo(-.22, .4); s.lineTo(-.02, .38); s.lineTo(-.12, 0); },
};
const plateGeo = {};
function plateG(name, bevel) {                        // small plates go without the bevel: half the triangles, too small to see it
  const k = name + (bevel ? ':b' : '');
  if (!plateGeo[k]) { const s = new THREE.Shape(); SHAPES[name](s); plateGeo[k] = new THREE.ExtrudeGeometry(s, bevel ? { depth: .06, bevelEnabled: true, bevelSize: .025, bevelThickness: .03, bevelSegments: 1, curveSegments: 3 } : { depth: .1, bevelEnabled: false, curveSegments: 2 }).translate(0, 0, bevel ? -.03 : -.05); }
  return plateGeo[k];
}
let gemGeo = null, rockGeo = null;
const gemG = () => gemGeo ??= new THREE.LatheGeometry([V(0, -.6, 0), V(1, 0, 0), V(.82, .2, 0), V(.5, .32, 0), V(0, .32, 0)].map((p) => new THREE.Vector2(p.x, p.y)), 8);
function rockG() {
  if (rockGeo) return rockGeo;
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin((Math.round(p.getX(i) * 9) * 3 + Math.round(p.getY(i) * 9) * 7 + Math.round(p.getZ(i) * 9) * 11) * 12.9898) * 43758.5453 % 1) * .3; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
  g.computeVertexNormals(); return (rockGeo = g);
}
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
function orientQ(tip, face) {                         // y along `tip`, z along `face` (made perpendicular)
  _y.copy(tip).normalize(); _z.copy(face).addScaledVector(_y, -face.dot(_y)); if (_z.lengthSq() < 1e-8) _z.set(0, 0, 1).addScaledVector(_y, -_y.z); _z.normalize(); _x.crossVectors(_y, _z);
  return new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const qFrom = (a, b) => new THREE.Quaternion().setFromUnitVectors(a, b.clone().normalize());
const mat4 = (p, q, s) => new THREE.Matrix4().compose(p, q || new THREE.Quaternion(), typeof s === 'number' ? V(s, s, s) : s || V(1, 1, 1));

// ---------------------------------------------------------------------------------------------
// Swept rings: a cross-section profile [[dr, dy, sc?]...] carried around an axis at radius R(theta, dy)*sc + dr.
// Used for the crown band and tiers, choker, belt, armlets, bracers, bangles and anklets, so each follows the body
// it was measured on instead of being a perfect circle.
// bv (metres): map the band onto a border row instead (v = 0..1 across its height, one motif every bv along it).
function sweep({ c, A = UP, U = FWD, R, prof, th0 = 0, th1 = TAU, n = 40, closed = false, bv = 0 }) {
  const W = new THREE.Vector3().crossVectors(A, U), np = prof.length, pos = [], uv = [], idx = [];
  const vlen = [0]; for (let j = 1; j < np; j++) vlen.push(vlen[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
  if (bv) { const ys = prof.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys); for (let j = 0; j < np; j++) vlen[j] = (prof[j][1] - lo) / (hi - lo || 1) * TILE; }
  const uK = bv ? TILE / (4 * bv) : 1;
  let arc = 0, prevP = null;
  for (let i = 0; i <= n; i++) {
    const th = th0 + (th1 - th0) * i / n, cs = Math.cos(th), sn = Math.sin(th);
    for (let j = 0; j < np; j++) {
      const [dr, dy, sc = 1] = prof[j], r = R(th, dy) * sc + dr;
      const x = c.x + A.x * dy + (U.x * cs + W.x * sn) * r, y = c.y + A.y * dy + (U.y * cs + W.y * sn) * r, z = c.z + A.z * dy + (U.z * cs + W.z * sn) * r;
      if (j === 0) { if (prevP) arc += Math.hypot(x - prevP[0], y - prevP[1], z - prevP[2]); prevP = [x, y, z]; }
      pos.push(x, y, z); uv.push(arc / TILE * uK, vlen[j] / TILE);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < (closed ? np : np - 1); j++) {
    const j2 = (j + 1) % np, a = i * np + j, b = (i + 1) * np + j, cc = (i + 1) * np + j2, d = i * np + j2; idx.push(a, b, d, b, cc, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// A flat strap of width w and thickness t along points, lying on the surface whose outward normals are given.
function ribbon(pts, nrm, w, t) {
  const pos = [], uv = [], idx = [], k = pts.length; let L = 0;
  for (let i = 0; i < k; i++) {
    const p = pts[i], tg = pts[Math.min(k - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize(), n = nrm[i].clone().addScaledVector(tg, -nrm[i].dot(tg)).normalize(), b = new THREE.Vector3().crossVectors(tg, n);
    if (i) L += p.distanceTo(pts[i - 1]);
    for (const [u, v] of [[-.5, .5], [.5, .5], [.5, -.5], [-.5, -.5]]) { const q = p.clone().addScaledVector(b, u * w).addScaledVector(n, v * t); pos.push(q.x, q.y, q.z); uv.push(L / TILE, (u + .5) * w / TILE); }
  }
  for (let i = 0; i < k - 1; i++) for (let j = 0; j < 4; j++) { const a = i * 4 + j, b = (i + 1) * 4 + j, c = (i + 1) * 4 + (j + 1) % 4, d = i * 4 + (j + 1) % 4; idx.push(a, b, d, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------------------------------------
// The halo (prabhavali): one quad, everything drawn in its shader: a double ring, 24 spokes turning one way, a lotus
// mandala turning the other, a bead ring, and the element's own rim (flame tongues, waves, wind spirals, leaves).
// The centre is empty so the head shows through from the front and from behind.
const HALO_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const HALO_FS = `uniform float uT, uOp, uB, uR; uniform vec3 uC; uniform int uK; varying vec2 vUv;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
float ln(float x, float w){ return smoothstep(w, 0., abs(x)); }
void main(){
  vec2 p = (vUv - .5) * 2.; float r = length(p), a = atan(p.y, p.x); vec2 dir = p / max(r, 1e-4);
  float rings = ln(r - .74, .014) * 1.1 + ln(r - .52, .009) * .8 + ln(r - .555, .005) * .45;
  float spokes = pow(abs(cos(a * 12. + uT * .22)), 50.) * step(.555, r) * step(r, .74) * .5;
  float beads = ln(r - .645, .022) * pow(abs(cos(a * 18. - uT * .22)), 24.) * .9;
  float pa = a - uT * .15, pet = .74 + .13 * pow(abs(cos(pa * 8.)), .7);
  float lotus = ln(r - pet, .012) * .9 + smoothstep(pet, pet - .1, r) * step(.74, r) * .14 + ln(r - (.74 + .07 * pow(abs(cos(pa * 8. + 1.57)), .7)), .008) * .5;
  // gd * gd, not pow(gd, 2.): pow() of a negative is NaN
  float gd = (r - .66) / .2, glow = exp(-gd * gd) * .22, el = 0.; vec3 elc = uC, ex = vec3(0.);
  if (uK == 0) { float n = nz(dir * 3.5 + vec2(0., -uT * 1.6)) * .65 + nz(dir * 7. + vec2(uT * .7, -uT * 2.4)) * .35; float e = .84 + .16 * n * (1. + uB * .5);
    el = smoothstep(e, e - .1, r) * step(.8, r) * (.5 + .9 * n); elc = mix(vec3(1., .3, .05), vec3(1., .85, .4), n); }
  else if (uK == 1) { float w = .9 + .03 * sin(a * 9. + uT * 1.3) + .015 * sin(a * 23. - uT * 2.1);
    el = ln(r - w, .014) * .9 + ln(r - w - .045, .008) * .5 * (.5 + .5 * sin(a * 6. - uT)) + smoothstep(.03, 0., length(p - vec2(cos(uT * .4 + 1.), sin(uT * .4 + 1.)) * .95)) * .8; elc = vec3(.55, .95, 1.); }
  else if (uK == 2) { float s = fract(a / 6.2832 * 3. - log(max(r, .01)) * 2.2 - uT * .07);
    el = ln(s - .5, .06) * smoothstep(.76, .84, r) * smoothstep(1., .9, r) * .75; elc = vec3(.85, 1., .95); }
  else if (uK == 3) { float lr = .8 + .17 * pow(abs(cos(a * 6.)), 1.6); float inl = smoothstep(lr, lr - .02, r) * step(.78, r);
    el = inl * .35 + ln(r - lr, .01) * .9 + ln(abs(sin(a * 6.)) * r * 2. , .012) * inl * .5; elc = mix(vec3(.25, .85, .35), vec3(1., .85, .4), ln(r - lr, .02)); }
  else if (uK == 4) {                                 // Indra: the rainbow (Indradhanush) over the upper rim, a crackle of lightning inside it
    float h = clamp((r - .79) / .18, 0., 1.), hue = (1. - h) * .78;
    elc = clamp(abs(fract(hue + vec3(1., .6667, .3333)) * 6. - 3.) - 1., 0., 1.);
    el = smoothstep(-.35, .25, p.y) * smoothstep(.78, .8, r) * smoothstep(.98, .95, r) * .5;
    float fl = step(.86, hs(vec2(floor(uT * 7.), 3.))) + .12 + uB * .6, zz = nz(vec2(a * 7., uT * 4.)) - .5;
    ex = vec3(.85, .85, 1.) * ln(r - .765 - .035 * zz, .005) * fl; }
  else if (uK == 5) {                                 // Yama: a slow wheel of dharma, a crimson rim, cold violet mist
    float n = nz(dir * 3. + vec2(uT * .3, -uT * .45));
    float sp = pow(abs(cos(a * 4. - uT * .1)), 90.) * step(.56, r) * step(r, .735);
    el = ln(r - .87 - .04 * (n - .5), .035) * (.4 + .7 * n); elc = mix(vec3(.4, .15, 1.), vec3(.95, .12, .3), smoothstep(.3, .8, n));
    ex = vec3(1., .2, .35) * (sp * .8 + ln(r - .8, .007) * .7); }
  float body = (rings + spokes * (1. + uR * .6) + beads + lotus + glow * (1. + uR * .6)) * (1. + uR * .12);       // uR: wrath, the halo burns brighter
  vec3 col = mix(uC, vec3(1., .95, .86), clamp(rings * .5, 0., 1.)) * body + (elc * el + ex) * (1. + uR * .2);
  float fade = smoothstep(.38, .5, r) * smoothstep(1., .96, r);
  vec3 o = col * fade * uOp * (1. + uB * .5); float om = max(max(o.r, o.g), o.b);
  gl_FragColor = vec4(o * min(1., (.65 - .3 * uR) / max(om, 1e-4)), 1.);      // capped below white, hue kept: added to the lit scene it must not bloom to a white disc
}`;

// Living element particles: one Points object, each point drawn as a flame tongue, a droplet / glint, a wisp or a leaf.
const PTS_VS = `attribute float aSize, aKind, aRot; attribute vec4 aCol; attribute vec3 aDir; uniform float uH; varying vec4 vCol; varying float vKind, vRot;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * projectionMatrix[1][1] * uH * .5 / max(.05, -mv.z); vCol = aCol; vKind = aKind; vRot = aRot;
  if (aKind > 5.5 && aKind < 6.5) { vec3 d = mat3(modelViewMatrix) * aDir; vRot = atan(d.y, d.x); } }`;   // kind 6 (a makara's head) turns on the screen to face where it swims
// Premultiplied blending (one, one-minus-source-alpha): the colour is added as before, and `dk` (0 for every glowing kind) lets
// the dark kinds (Yama's shadow flame and horns, Indra's storm cloud) darken what is behind them in the same draw call.
const PTS_FS = `varying vec4 vCol; varying float vKind, vRot;
void main(){ vec2 q = gl_PointCoord * 2. - 1.; q.y = -q.y; float c = cos(vRot), s = sin(vRot); q = mat2(c, -s, s, c) * q; float m = 0., dk = 0.; vec3 col = vCol.rgb;
  if (vKind < .5) { float y = q.y, w = mix(.62, .1, smoothstep(-.6, .95, y)), d = abs(q.x) / w; m = smoothstep(1., .1, d) * smoothstep(.98, .3, y) * smoothstep(-.95, -.45, y) * .8; col = mix(col, vec3(1., .82, .45), smoothstep(.7, 0., d) * smoothstep(.2, -.6, y)); }
  else if (vKind < 1.5) { float d = dot(q, q); m = exp(-7. * d) + (exp(-80. * q.x * q.x) + exp(-80. * q.y * q.y)) * exp(-2.5 * d) * .4; }
  else if (vKind < 2.5) { m = exp(-(q.x * q.x * 1.6 + q.y * q.y * 30.)); }
  else if (vKind < 3.5) { float d = abs(q.x) / (.42 * (1. - q.y * q.y) + .001); m = smoothstep(1., .5, d) * step(abs(q.y), .95) * (.7 + .3 * step(abs(q.x), .04)); }
  else if (vKind < 4.5) { vec2 a = q - vec2(-.32, -.12), b = q - vec2(.28, -.16), e = q - vec2(0., .16);   // a cloud: three lobes, lit on top
    m = min(1., exp(-dot(a, a) * 9.) + exp(-dot(b, b) * 9.) + exp(-dot(e, e) * 6.)) * smoothstep(-.55, -.3, q.y) * .85; col *= .75 + .4 * smoothstep(-.3, .4, q.y); }
  else if (vKind < 5.5) { float x0 = (abs(fract(q.y * 1.6 + vRot) - .5) - .25) * .7;          // a lightning stroke: a zigzag with a white core
    float d = abs(q.x - x0); m = (exp(-d * d * 400.) + exp(-d * d * 40.) * .35) * smoothstep(1., .75, abs(q.y)); col = mix(col, vec3(1.), exp(-d * d * 1500.)); }
  else if (vKind < 6.5) {                                                       // a makara's head in profile, +x is the way it swims: skull, long snout, open jaws, a spined crest
    float sk = 1. - length((q - vec2(-.22, 0.)) / vec2(.52, .4));
    float uj = smoothstep(.0, .05, q.y - .02 + (q.x - .1) * .0) * smoothstep(.0, .06, .2 - (q.x - .05) * .12 + max(0., q.x - .62) * .55 - q.y) * smoothstep(.0, .06, q.x - .05) * smoothstep(.0, .06, .96 - q.x);
    float lj = smoothstep(.0, .05, -.04 - q.y - (q.x - .05) * .1) * smoothstep(.0, .06, .22 + (q.x - .05) * .12 + q.y) * smoothstep(.0, .06, q.x - .0) * smoothstep(.0, .06, .78 - q.x);
    float cr = step(.28, q.y) * step(q.y, .36 + .26 * pow(abs(sin((q.x + .75) * 8.)), 1.4)) * step(-.7, q.x) * step(q.x, -.02);
    m = clamp(smoothstep(.0, .1, sk) + uj + lj + cr * .8, 0., 1.);
    float eye = exp(-dot(q - vec2(-.05, .1), q - vec2(-.05, .1)) * 90.);
    col = mix(col, vec3(.8, 1., 1.), .35 * smoothstep(.1, .5, sk)); col = mix(col, vec3(1.), eye); m = max(m * .9, eye); }
  else if (vKind < 7.5) { float a = atan(q.y, q.x), r = length(q), pe = .38 + .5 * pow(abs(cos(a * 2.5)), .7);    // a five-petalled flower, a yellow heart
    m = smoothstep(pe, pe - .12, r); col = mix(col, vec3(1., .85, .3), smoothstep(.2, .05, r)); col *= .8 + .35 * smoothstep(.2, .8, r); }
  else if (vKind < 8.5) { float yy = q.y * .5 + .5, wd = .34 * pow(max(sin(3.1416 * clamp(yy, 0., 1.)), 0.), .6) * (1. - .3 * yy);   // a feather, quill up the middle, fine barbs
    m = smoothstep(wd, wd * .55, abs(q.x)) * step(0., yy) * step(yy, 1.) * (.7 + .3 * sin(yy * 70. + abs(q.x) * 45.)) + exp(-q.x * q.x * 500.) * .7; m *= smoothstep(1., .85, abs(q.y)); }
  else if (vKind < 9.5) { float y = q.y, w = mix(.66, .1, smoothstep(-.6, .95, y)), d = abs(q.x) / w;           // a flame of shadow: dark through the middle, a crimson edge
    m = smoothstep(1., .1, d) * smoothstep(.98, .3, y) * smoothstep(-.95, -.45, y); float rim = smoothstep(.35, 1., d) * .9 + smoothstep(.5, .96, y) * .35;
    dk = .92 * (1. - rim * .8); col = mix(vCol.rgb * .04, vCol.rgb * 1.5, clamp(rim, 0., 1.)); }
  else if (vKind < 10.5) { float u = abs(q.x), yc = -.45 + 2.6 * (u - .12) * (u - .12) + .3 * (u - .12), sl = 5.2 * (u - .12) + .3, th = .17 * (1. - (u - .12) / .7 * .85);   // the shadow of a pair of buffalo horns
    float d = abs(q.y - yc) / sqrt(1. + sl * sl); m = smoothstep(th, th * .55, d) * step(.12, u) * step(u, .72); dk = .9; col = vCol.rgb * smoothstep(th * .6, th, d); }
  else { vec2 a = q - vec2(-.32, -.12), b = q - vec2(.28, -.16), e = q - vec2(0., .16);       // a storm cloud: the body darkens, the colour is its lightning
    m = min(1., exp(-dot(a, a) * 9.) + exp(-dot(b, b) * 9.) + exp(-dot(e, e) * 6.)) * smoothstep(-.55, -.3, q.y) * .9; dk = .85; col = vCol.rgb * (.5 + .8 * smoothstep(-.3, .5, q.y)); }
  if (m < .01) discard; gl_FragColor = vec4(col * m * vCol.a, dk * m * vCol.a); }`;

// Wrath ribbons: one dynamic strip mesh per deva (makara bodies, vines, ribbons of wind, crawling arcs). Each vertex carries a
// colour with alpha; the edges fade; a bright band can run along it. uDk 0 glows, 1 is solid (vines).
const RIB_VS = 'attribute vec4 aCol; varying vec4 vCol; varying vec2 vUv; void main(){ vCol = aCol; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const RIB_FS = `uniform float uT, uDk, uShim, uFreq; varying vec4 vCol; varying vec2 vUv;
void main(){ float e = smoothstep(0., .32, vUv.y) * smoothstep(1., .68, vUv.y), sh = 1. + uShim * (pow(.5 + .5 * sin(vUv.x * uFreq - uT * 6.), 3.) - .35), a = vCol.a * e;
  if (a < .004) discard; gl_FragColor = vec4(vCol.rgb * a * sh, uDk * a); }`;

// The great mandala of wrath (the second prabhavali): one big quad behind the deva, empty in the middle, turning slowly,
// drawn in each deva's own motif: flames, seigaiha waves, wind spirals, lotus petals, a wheel of vajras, the wheel of dharma.
const MAND_FS = `uniform float uT, uOp, uV; uniform vec3 uC; uniform int uK; varying vec2 vUv;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
float ln(float x, float w){ return smoothstep(w, 0., abs(x)); }
void main(){
  vec2 p = (vUv - .5) * 2.; float r = length(p), a = atan(p.y, p.x), TA = 6.2832;
  float body = ln(r - .965, .012) * 1.2 + ln(r - .93, .006) * .7 + ln(r - .42, .01) * .8 + ln(r - .448, .004) * .5 + ln(r - .905, .004) * .35;
  body += ln(r - .39, .014) * pow(abs(cos(a * 40. - uT * .12)), 26.) * .7;
  float el = 0.; vec3 elc = uC;
  if (uK == 0) {                                       // Agni: two rings of tongues of flame turning against each other
    float g1 = a * 18. / TA + uT * .05, f1 = fract(g1) - .5, t1 = clamp((r - .55) / .36, 0., 1.), n1 = nz(vec2(g1 * 2., r * 6. - uT * 1.8));
    float w1 = (1. - t1) * .46 * (.65 + .7 * n1), tg = smoothstep(w1, w1 * .35, abs(f1 + .2 * sin(t1 * 6. + uT * 2. + floor(g1)) * t1)) * step(.55, r) * step(r, .92);
    float g2 = a * 18. / TA - uT * .07 + .5, f2 = fract(g2) - .5, t2 = clamp((r - .47) / .2, 0., 1.), w2 = (1. - t2) * .22, tg2 = smoothstep(w2, w2 * .4, abs(f2)) * step(.46, r) * step(r, .66);
    el = tg * (.5 + .7 * (1. - t1)) + tg2 * .9; elc = mix(vec3(1., .8, .3), vec3(1., .2, .03), clamp((r - .46) / .44 + n1 * .25, 0., 1.)); body *= .75;
  } else if (uK == 1) {                                // Varuna: seigaiha, the overlapping arcs of the sea, and rolling crests
    for (int i = 0; i < 3; i++) { float fi = float(i), R0 = .6 + fi * .13, cells = 20. - fi * 2.; float gx = a * cells / TA + fi * .5 + uT * .03 * (mod(fi, 2.) < .5 ? 1. : -1.), cu = (fract(gx) - .5) * TA * R0 / cells, d = length(vec2(cu, r - R0 + .05));
      float up = step(R0 - .05, r); el += (ln(d - .15, .007) + ln(d - .105, .007) * .8 + ln(d - .06, .007) * .7) * up * (.9 - fi * .15); }
    el += ln(r - (.945 + .018 * sin(a * 28. + uT * 1.2)), .008) * .7; elc = mix(vec3(.3, .85, 1.), vec3(.9, 1., 1.), smoothstep(.6, .95, r) * .6);
  } else if (uK == 2) {                                // Vayu: spirals of wind, two sets crossing, and small whirls
    float s1 = fract(a / TA * 5. - log(max(r, .01)) * 3.2 + uT * .05), s2 = fract(-a / TA * 7. - log(max(r, .01)) * 2.4 + uT * .04), band = smoothstep(.45, .52, r) * smoothstep(.93, .86, r);
    el = (ln(s1 - .5, .04) * .9 + ln(s2 - .5, .03) * .6) * band;
    float gx = a * 10. / TA + uT * .02, cu = (fract(gx) - .5) * TA * .78 / 10., d = length(vec2(cu, r - .78)); el += (ln(d - .065, .008) + ln(d - .032, .008)) * .6; elc = vec3(.78, 1., .93);
  } else if (uK == 3) {                                // Bhumi: three rings of lotus petals, outlined and filled
    float e1 = .5 + .15 * pow(abs(cos(a * 4. + uT * .07)), .7), e2 = .66 + .13 * pow(abs(cos(a * 6. - uT * .06 + .26)), .7), e3 = .8 + .12 * pow(abs(cos(a * 8. + uT * .05)), .7);
    el = ln(r - e1, .01) + ln(r - e2, .01) + ln(r - e3, .011) + (smoothstep(e1, e1 - .12, r) * step(.45, r) * .22 + smoothstep(e2, e2 - .1, r) * step(e1 - .02, r) * .2 + smoothstep(e3, e3 - .1, r) * step(e2 - .02, r) * .2);
    elc = mix(vec3(.3, .9, .35), vec3(1., .84, .38), smoothstep(.5, .95, r));
  } else if (uK == 4) {                                // Indra: a wheel of eight vajras, a crackle of lightning on the rim
    float g = a * 8. / TA + uT * .045, f = fract(g) - .5, lat = f * TA * r / 8., v = 0.;
    float prong = ln(lat, .006) * step(.5, r) * step(r, .93), bulb = 0.;
    for (int i = 0; i < 2; i++) { float rb = .6 + float(i) * .2, d = length(vec2(lat * 1.2, r - rb)); bulb += ln(d - .045, .008) + smoothstep(.04, 0., d) * .4; }
    float lens = ln(abs(lat) - .075 * sin(3.1416 * clamp((r - .5) / .43, 0., 1.)), .006) * step(.5, r) * step(r, .93);
    el = (prong * .9 + bulb + lens * .9) * 1.; elc = vec3(.8, .88, 1.);
    float fl = step(.8, hs(vec2(floor(uT * 8.), 5.))) + .15, zz = nz(vec2(a * 9., uT * 5.)) - .5; el += ln(r - .905 - .03 * zz, .006) * fl * 1.4;
  } else if (uK == 5) {                                // Yama: the wheel of dharma, eight spokes, a heavy rim, a hub
    float g = a * 8. / TA + uT * .035, f = fract(g) - .5, lat = f * TA * r / 8.;
    float spoke = ln(lat, .014) * step(.45, r) * step(r, .88), knob = smoothstep(.04, .01, length(vec2(lat, r - .88))) * 1.3;
    float rim = ln(r - .86, .028) * 1.3, trefoil = 0.; for (int i = 0; i < 2; i++) { float gx = a * 16. / TA + float(i) * .5 + uT * .02; float cu = (fract(gx) - .5) * TA * .78 / 16.; trefoil += ln(length(vec2(cu, r - .76)) - .045, .007) * .8; }
    el = spoke + knob + rim + trefoil + ln(r - .5, .02) * .8;  elc = mix(vec3(.45, .2, 1.), vec3(1., .16, .3), smoothstep(.45, .9, r));
    body += nz(vec2(a * 3. + uT * .2, r * 5.)) * smoothstep(.5, .95, r) * .12;
  } else { el = ln(r - .7, .02) + ln(r - .8, .015); elc = uC; }
  vec3 col = uC * body + elc * el * 1.1;
  float fade = smoothstep(.36, .44, r) * smoothstep(1., .97, r);
  vec3 o = col * fade * uOp * uV; float om = max(max(o.r, o.g), o.b);
  gl_FragColor = vec4(o * min(1., .55 / max(om, 1e-4)), 1.);      // capped below white, hue kept (see the halo)
}`;

// ---------------------------------------------------------------------------------------------
export function adorn(ch, look, el, opts = {}) {
  const root = ch.root; root.updateMatrixWorld(true);
  if (!KIT[el] || el === 'plain') el = 'plain';       // an element this file does not know wears a plain gold set
  const kit = KIT[el], F = !!look.female, low = look.quality === 'low' || opts.quality === 'low';
  const bone = (n) => ch.bones.get(n), P = (n) => bone(n).getWorldPosition(new THREE.Vector3());
  const rootInv = root.matrixWorld.clone().invert();

  // ---- measure the body: rest-pose vertices of the skin and garments (no hair, brows, eyes, beard), and the hair
  const bodyM = [], hairM = [], browM = [];
  root.traverse((o) => { if (!o.isSkinnedMesh || /^ink|regalia/i.test(o.name)) return; if (/brow/i.test(o.name)) browM.push(o); else if (/beard/i.test(o.name) || /eye/i.test(o.name)) return; else if (/hair/i.test(o.name)) hairM.push(o); else bodyM.push(o); });
  const bake = (ms) => { const out = [], v = new THREE.Vector3(); for (const m of ms) { const g = m.geometry, pa = g.attributes.position, used = new Uint8Array(pa.count); if (g.index) for (let i = 0; i < g.index.count; i++) used[g.index.getX(i)] = 1; else used.fill(1); for (let i = 0; i < pa.count; i++) if (used[i]) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); out.push(v.x, v.y, v.z); } } return new Float32Array(out); };
  const VB = bake(bodyM), VH = bake(hairM), VW = bake(browM), VBH = new Float32Array([...VB, ...VH]);
  // radii around an axis, per angle (theta 0 = along U): the outermost surface of this limb, ignoring stray neighbours
  function ring(Vs, c, A, U, half, n = 32, rmax = .3, fb = .05) {
    const W = new THREE.Vector3().crossVectors(A, U), all = [], r = new Float32Array(n);
    for (let i = 0; i < Vs.length; i += 3) {
      const dx = Vs[i] - c.x, dy = Vs[i + 1] - c.y, dz = Vs[i + 2] - c.z, t = dx * A.x + dy * A.y + dz * A.z; if (Math.abs(t) > half) continue;
      const u = dx * U.x + dy * U.y + dz * U.z, w = dx * W.x + dy * W.y + dz * W.z, d = Math.hypot(u, w); if (d < rmax) all.push(d, Math.atan2(w, u));
    }
    const ds = all.filter((_, j) => !(j & 1)).sort((a, b) => a - b), cut = (ds[ds.length >> 1] || fb) * 1.45;
    for (let j = 0; j < all.length; j += 2) if (all[j] < cut) { const b = ((Math.round(all[j + 1] / TAU * n) % n) + n) % n; if (all[j] > r[b]) r[b] = all[j]; }
    if (!r.some((x) => x)) r.fill(fb);
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) if (!r[i]) r[i] = Math.max(r[(i + n - 1) % n], r[(i + 1) % n]);
    for (let i = 0; i < n; i++) if (!r[i]) r[i] = fb;
    const sm = r.map((x, i) => (r[(i + n - 1) % n] + 2 * x + r[(i + 1) % n]) / 4); return sm;
  }
  const rAt = (r, th) => { const n = r.length, f = (((th / TAU) * n) % n + n) % n, i = Math.floor(f), t = f - i; return r[i] * (1 - t) + r[(i + 1) % n] * t; };
  const mean = (r) => r.reduce((a, b) => a + b, 0) / r.length;
  const nearV = (Vs, f) => { for (let i = 0; i < Vs.length; i += 3) f(Vs[i], Vs[i + 1], Vs[i + 2]); };
  const front = (x, y, cl = .008, Vs = VB, e = .018, back = false) => { let z = back ? 9 : -9; nearV(Vs, (vx, vy, vz) => { if (Math.abs(vx - x) < e && Math.abs(vy - y) < e) z = back ? Math.min(z, vz) : Math.max(z, vz); }); if (Math.abs(z) > 8) return e < .05 ? front(x, y, cl, Vs, e * 2, back) : V(x, y, 0); return V(x, y, z + (back ? -cl : cl)); };
  const backP = (x, y, cl = .008) => front(x, y, cl, VB, .018, true);
  const topY = (x, z, Vs = VB, e = .02) => { let y = -9; nearV(Vs, (vx, vy, vz) => { if (Math.abs(vx - x) < e && Math.abs(vz - z) < e && vy > y) y = vy; }); return y; };

  const H = P('Head'), neck = P('neck_01'), chest = P('spine_03'), sp1 = P('spine_01'), pel = P('pelvis');
  let skull = -9; nearV(VB, (x, y, z) => { if (Math.abs(x) < .03 && y > skull) skull = y; });
  const headH = skull - H.y, s = clamp(headH / .21, .7, 1.4);             // s: size of small details, from the head
  let browTop = -9; nearV(VW, (x, y) => { if (y > browTop) browTop = y; }); if (browTop < H.y) browTop = H.y + .5 * headH;
  const faceZ = front(0, H.y + .62 * headH, 0, VB, .012).z;
  let backZ = 9; nearV(VBH, (x, y, z) => { if (Math.abs(x) < .03 && Math.abs(y - (H.y + .62 * headH)) < .02 && z < backZ) backZ = z; });
  // crown band bottom: never on the brows, and above the tilak heroskin.js paints up the forehead (to 1.4 face units
  // above the eyes; a face unit is half the distance between the eye centres)
  let eyeY = -9, eyeS = 0; { const em = []; root.traverse((o) => { if (o.isSkinnedMesh && !/^ink/.test(o.name) && /Eye/i.test(o.material.name || '')) em.push(o); }); const VE = bake(em); let n = 0, sy = 0, sx = 0; for (let i = 0; i < VE.length; i += 3) if (VE[i] > 0) { sx += VE[i]; sy += VE[i + 1]; n++; } if (n) { eyeS = sx / n; eyeY = sy / n; } }
  const hcz = (faceZ + backZ) / 2, y0 = Math.max(browTop + .035 * s, eyeY + 2.0 * eyeS);
  const bh = .046 * s, crownR = ring(VBH, V(0, y0 + bh / 2, hcz), UP, FWD, bh / 2, 32, .2, .1).map((x) => x + .006);
  const shoulderY = (P('clavicle_l').y + P('upperarm_l').y) / 2 + .03;

  // ---- materials
  const TIME = { value: 0 }, HIDE = { value: 0 }, GRIP = { value: new THREE.Vector3() };
  // every batched piece carries: wob (flutter of feathers), bord (0, or the border row it wears) and prp (1 on the held
  // prop: prop.hide() folds those vertices into the grip point, so a thrown vajra leaves the hand with no extra draw)
  const VTX = 'attribute float wob, bord, prp;\nuniform float uTime, uHide; uniform vec3 uGrip;\n';
  const HIDE_GL = 'transformed = mix(transformed, uGrip, prp * uHide);';
  const metalFx = (m, b) => {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime: TIME, uHide: HIDE, uGrip: GRIP });
      sh.vertexShader = VTX + 'varying vec2 bUv; varying float vBord;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
transformed += normal * wob * sin(uTime * 11. + position.x * 70. + position.z * 50.) * .007; ${HIDE_GL}
vBord = step(.5, bord); bUv = vec2(uv.x, (max(bord, 1.) - 1. + .07 + clamp(uv.y, 0., 1.) * .86) * .25);`);
      if (!b) return;
      Object.assign(sh.uniforms, { bMap: { value: b.map }, bNrm: { value: b.normalMap }, bRm: { value: b.rm } });
      const C = THREE.ShaderChunk, sw = (chunk, smp, uvv, bs) => C[chunk].replaceAll(`texture2D( ${smp}, ${uvv} )`, `mix( texture2D( ${smp}, ${uvv} ), texture2D( ${bs}, bUv ), vBord )`);
      sh.fragmentShader = 'uniform sampler2D bMap, bNrm, bRm; varying vec2 bUv; varying float vBord;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', sw('map_fragment', 'map', 'vMapUv', 'bMap')).replace('#include <emissivemap_fragment>', sw('emissivemap_fragment', 'emissiveMap', 'vEmissiveMapUv', 'bMap'))
        .replace('#include <normal_fragment_maps>', sw('normal_fragment_maps', 'normalMap', 'vNormalMapUv', 'bNrm')).replace('#include <roughnessmap_fragment>', sw('roughnessmap_fragment', 'roughnessMap', 'vRoughnessMapUv', 'bRm'))
        .replace('#include <metalnessmap_fragment>', sw('metalnessmap_fragment', 'metalnessMap', 'vMetalnessMapUv', 'bRm'));
    };
    return m;
  };
  const hideFx = (m) => { m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, { uTime: TIME, uHide: HIDE, uGrip: GRIP }); sh.vertexShader = VTX + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + HIDE_GL); }; return m; };
  const g0 = metalSet('gold', kit.enamel);
  const gold = metalFx(new THREE.MeshStandardMaterial({ color: 0xffffff, map: g0.map, normalMap: g0.normalMap, roughnessMap: g0.rm, metalnessMap: g0.rm, metalness: 1, roughness: 1, emissive: 0x6a3c06, emissiveMap: g0.map, emissiveIntensity: .22, side: THREE.DoubleSide }), borderSet('gold', kit.enamel));
  gold.normalScale.set(.9, .9);
  let alt;
  if (kit.metal === 'pearl') alt = hideFx(new THREE.MeshPhysicalMaterial({ color: 0xe4e8ec, roughness: .3, metalness: .1, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [250, 650], sheen: .6, sheenColor: 0x9fd0ff, clearcoat: .8, clearcoatRoughness: .15, emissive: 0x18242c, emissiveIntensity: .5 }));
  else { const t = metalSet(kit.metal, kit.enamel); alt = metalFx(new THREE.MeshStandardMaterial({ color: 0xffffff, map: t.map, normalMap: t.normalMap, roughnessMap: t.rm, metalnessMap: t.rm, metalness: 1, roughness: 1, emissive: kit.metal === 'silver' ? 0x3a3a40 : kit.metal === 'iron' ? 0x1a1420 : 0x2a1606, emissiveMap: t.map, emissiveIntensity: .2, side: THREE.DoubleSide }), borderSet(kit.metal, kit.enamel)); }
  const gemMat = hideFx(new THREE.MeshStandardMaterial({ color: kit.gem, emissive: kit.gem, emissiveIntensity: .6, roughness: .06, metalness: .35, flatShading: true }));
  const scl = scaleSet();
  const extra = el === 'water' ? new THREE.MeshStandardMaterial({ map: scl.map, normalMap: scl.normalMap, roughness: .25, metalness: .55, emissive: 0x0a3a40, emissiveIntensity: .5 })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, metalness: 0, flatShading: true });
  if (el === 'water') extra.onBeforeCompile = (sh) => { sh.uniforms.uTime = TIME; sh.fragmentShader = 'uniform float uTime;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.25, .9, 1.) * pow(.5 + .5 * sin(vMapUv.y * 9. - uTime * 1.7 + sin(vMapUv.x * 4.) * 1.5), 8.) * .8;'); };
  const cord = new THREE.MeshStandardMaterial({ color: 0xf1e6c8, roughness: .8, metalness: 0 });
    const MATS = { gold, gem: gemMat, alt, extra, cord };
  const SHADOW = { gold: true, alt: true, extra: true };

  // ---- the batch: every piece is baked into rest-pose world space with the bones it rides on
  const parts = {}, emitters = [];
  const W1 = new THREE.Color(1, 1, 1);
  function add(key, geo, bones, m4, o = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    if (o.uv) { const u = g.attributes.uv; for (let i = 0; i < n; i++) u.setXY(i, u.getX(i) * o.uv[0], u.getY(i) * o.uv[1]); }
    const wob = new Float32Array(n);
    if (o.wob) { const pa = g.attributes.position; for (let i = 0; i < n; i++) wob[i] = o.wob * clamp(pa.getY(i), 0, 1); }
    if (m4) g.applyMatrix4(m4);
    if (pre) g.applyMatrix4(pre);
    const col = new Float32Array(n * 3), cc = o.color || W1;
    for (let i = 0; i < n; i++) { const k = o.colorFn ? o.colorFn(g.attributes.normal.getY(i), i, n) : cc; col[i * 3] = k.r; col[i * 3 + 1] = k.g; col[i * 3 + 2] = k.b; }
    g.setAttribute('bord', new THREE.BufferAttribute(new Float32Array(n).fill(o.border || 0), 1)); g.setAttribute('prp', new THREE.BufferAttribute(new Float32Array(n).fill(o.prop ? 1 : 0), 1));
    const bl = typeof bones === 'string' ? [[bones, 1]] : bones, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), pa = g.attributes.position;
    for (let i = 0; i < n; i++) (typeof bl === 'function' ? bl(pa.getX(i), pa.getY(i), pa.getZ(i)) : bl).forEach(([b, w], k) => { si[i * 4 + k] = boneIdx(b); sw[i * 4 + k] = w; });
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('wob', new THREE.BufferAttribute(wob, 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    (parts[key] ??= []).push(g); return g;
  }
  const skeleton = new THREE.Skeleton(ch.skel.bones);
  const boneIdx = (n) => { const i = skeleton.bones.indexOf(bone(n)); return i < 0 ? 0 : i; };
  let pre = null;                                     // an extra rest-pose transform for the pieces being built (shoulder guards)
  const emit = (kind, bn, p, k = 1, prop = false) => emitters.push({ kind, bone: bone(bn), local: bone(bn).worldToLocal(pre ? p.clone().applyMatrix4(pre) : p.clone()), k, prop, seed: emitters.length * 1.618 % 1 });
  // the torso bends: straps and the sacred thread follow spine_03 at the chest, spine_01 at the waist, the pelvis below
  const torsoW = (x, y) => { if (y >= chest.y) return [['spine_03', 1]]; if (y >= sp1.y) { const t = (y - sp1.y) / (chest.y - sp1.y); return [['spine_03', t], ['spine_01', 1 - t]]; } const t = clamp((y - pel.y) / (sp1.y - pel.y), 0, 1); return [['spine_01', t], ['pelvis', 1 - t]]; };
  // helpers that place pieces
  const plate = (key, shape, bones, pos, tip, face, w, h, t = h, o = {}) => add(key, plateG(shape, h >= .06), bones, mat4(pos, orientQ(tip, face), V(w, h, t)), { uv: [h / TILE, h / TILE], ...o });
  const gem = (bones, pos, face, r, depth = .7, o = {}) => { add('gem', gemG(), bones, mat4(pos, qFrom(UP, face), V(r, r * depth, r)), o); if (o.bezel !== false) add('gold', new THREE.TorusGeometry(r * 1.08, r * .2, 4, 10), bones, mat4(pos.clone().addScaledVector(face.clone().normalize(), r * .05), qFrom(FWD, face)), { uv: [r * 6 / TILE, r / TILE], ...o }); };
  const ball = (key, bones, pos, r, seg = 6, sy = 1, o = {}) => add(key, new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)), bones, mat4(pos, null, V(1, sy, 1)), { uv: [r * 6 / TILE, r * 3 / TILE], ...o });
  const tube = (key, bones, pts, r, segs = 48, closed = false, rs = 5) => { const cu = new THREE.CatmullRomCurve3(pts, closed); return add(key, new THREE.TubeGeometry(cu, segs, r, rs, closed), bones, null, { uv: [cu.getLength() / TILE, r * TAU / TILE] }); };
  const beads = (key, bones, pts, r, step, closed = false, seg = 5) => { const cu = new THREE.CatmullRomCurve3(pts, closed), L = cu.getLength(), n = Math.max(2, Math.round(L / step)); for (let i = 0; i <= n - (closed ? 1 : 0); i++) ball(key, bones, cu.getPointAt(i / n), r, seg); };
  function rosette(bones, c, face, up, R, petals = 12, o = { double: false }) {              // sun medallion: disk, two petal rings, a big jewel
    const f = face.clone().normalize(), u = up.clone().addScaledVector(f, -up.dot(f)).normalize(), sd = new THREE.Vector3().crossVectors(u, f);
    add('gold', new THREE.CylinderGeometry(R * .62, R * .7, R * .22, 20, 1), bones, mat4(c, qFrom(UP, f)), { uv: [R * 4 / TILE, R / TILE] });
    add('gold', new THREE.TorusGeometry(R * .66, R * .07, 5, 24), bones, mat4(c.clone().addScaledVector(f, R * .1), qFrom(FWD, f)), { uv: [R * 4 / TILE, R / TILE] });
    for (let i = 0; i < petals; i++) { const a = i / petals * TAU, d = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(sd, Math.sin(a)); plate('gold', 'petal', bones, c.clone().addScaledVector(d, R * .55).addScaledVector(f, -R * .02), d, f, R * .5, R * .5, R * .5); if (o.double !== false) plate('gold', 'petal', bones, c.clone().addScaledVector(d.clone().applyAxisAngle(f, Math.PI / petals), R * .5).addScaledVector(f, -R * .06), d.clone().applyAxisAngle(f, Math.PI / petals), f, R * .36, R * .66, R * .4); }
    gem(bones, c.clone().addScaledVector(f, R * .14), f, R * .42, .6, { bezel: false });
  }
  // a tube that tapers from r0 to r1 along pts (horns, prongs, curls); o.pow shapes the taper
  function horn(key, bones, pts, r0, r1, segs = 16, o = {}) {
    const cu = new THREE.CatmullRomCurve3(pts), rs = o.rs || 6, g = new THREE.TubeGeometry(cu, segs, 1, rs, false), p = g.attributes.position, c = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) { cu.getPointAt(i / segs, c); const r = r0 + (r1 - r0) * Math.pow(i / segs, o.pow || 1); for (let j = 0; j <= rs; j++) { const k = i * (rs + 1) + j; p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r); } }
    g.computeVertexNormals(); return add(key, g, bones, null, { uv: [cu.getLength() / TILE, r0 * TAU / TILE], ...o });
  }
  // Bhumi's vines: a stem spiralling round a limb from bone a toward b (t0..t1 of the way), leaves along it
  function vine(bones, a, b, t0, t1, turns, sg) {
    const pts = [], lv = [], STEM = new THREE.Color(.12, .32, .08), LEAF = new THREE.Color(.22, .52, .14);
    for (let k = 0; k <= 8; k++) {
      const t = t0 + (t1 - t0) * k / 8, lm = limb(a, b, t, .012, .004), th = sg * (k / 8 * turns * TAU + .6), Wd = new THREE.Vector3().crossVectors(lm.A, lm.U);
      const d = lm.U.clone().multiplyScalar(Math.cos(th)).addScaledVector(Wd, Math.sin(th)); pts.push(lm.c.clone().addScaledVector(d, lm.R(th) + .006)); lv.push([d, lm.A]);
    }
    add('extra', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, .0035 * s, 4), bones, null, { color: STEM });
    for (let k = 1; k < 8; k++) { const [d, A] = lv[k]; plate('extra', 'leaf', bones, pts[k], A.clone().multiplyScalar(k % 2 ? 1 : -1).addScaledVector(d, .5), d, .022 * s, .034 * s, .01 * s, { color: LEAF }); }
  }
  // a lotus opening along `up`: two rings of petals in `key` (vertex coloured pink when key is 'extra') round a gold seed pod
  const PINK = (ny, i, n) => new THREE.Color().setRGB(.95, .42 + .3 * (i / n), .58 + .25 * (i / n));
  function lotus(key, bones, c, up, R, o = {}) {
    const u = up.clone().normalize(), a = Math.abs(u.y) > .9 ? FWD : UP, s1 = new THREE.Vector3().crossVectors(u, a).normalize(), s2 = new THREE.Vector3().crossVectors(u, s1);
    for (const [ring, n, tilt, sz] of [[0, 8, 1.0, 1], [1, 8, .45, .8]]) for (let i = 0; i < n; i++) {
      const ang = (i + ring * .5) / n * TAU, d = s1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(s2, Math.sin(ang)), tip = u.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(d, Math.sin(tilt));
      plate(key, 'petal', bones, c.clone().addScaledVector(d, R * .12), tip, d.clone().multiplyScalar(-1).addScaledVector(u, .3), R * .62 * sz, R * sz, R * .4 * sz, key === 'extra' ? { colorFn: o.colorFn || PINK } : {});
    }
    ball('gold', bones, c.clone().addScaledVector(u, R * .22), R * .28, 8, .7);
  }
  // the pasha (noose): a coil of rope round `ax` (pointing out of the body), each strand wrapped by a thinner one, and a tail
  function pasha(bones, c, ax, R, key = 'cord') {
    const A = ax.clone().normalize(), s1 = new THREE.Vector3().crossVectors(A, UP).normalize(), s2 = new THREE.Vector3().crossVectors(A, s1), pts = [], tw = [];
    const turns = 3.5, N = 70;
    for (let i = 0; i <= N; i++) {
      const t = i / N, a = t * turns * TAU, r = R * (1 + .06 * Math.sin(a * 1.3)), p = c.clone().addScaledVector(A, (t - .5) * R * .5).addScaledVector(s1, Math.cos(a) * r).addScaledVector(s2, Math.sin(a) * r);
      pts.push(p); const rad = s1.clone().multiplyScalar(Math.cos(a)).addScaledVector(s2, Math.sin(a)), tg = s2.clone().multiplyScalar(Math.cos(a)).addScaledVector(s1, -Math.sin(a)), bn = new THREE.Vector3().crossVectors(tg, rad);
      const b = a * 9; tw.push(p.clone().addScaledVector(rad, Math.cos(b) * R * .1).addScaledVector(bn, Math.sin(b) * R * .1));
    }
    const end = pts[N], tail = [end, end.clone().add(V(0, -R * .7, 0)).addScaledVector(A, R * .2), end.clone().add(V(0, -R * 1.5, 0)).addScaledVector(A, R * .1), end.clone().add(V(0, -R * 2.1, R * .1))];
    tube(key, bones, pts, R * .1, 90, false, 5); tube(key, bones, tw, R * .045, 150, false, 3); tube(key, bones, tail, R * .1, 14, false, 5);
    ball('gold', bones, tail[3], R * .16, 6, 1.4);
  }
  // Airavata on a shield or a buckle: the head plate, two ivory tusks, a gem on the brow
  function elephant(bones, p, up, face, h) {
    const f = face.clone().normalize(), u = up.clone().addScaledVector(f, -up.dot(f)).normalize(), sd = new THREE.Vector3().crossVectors(u, f);
    plate('gold', 'elephant', bones, p, u, f, h, h, h * .35);
    for (const sg of [-1, 1]) add('cord', new THREE.ConeGeometry(h * .045, h * .32, 6).translate(0, h * .16, 0), bones, mat4(p.clone().addScaledVector(u, h * .42).addScaledVector(sd, sg * h * .1).addScaledVector(f, h * .05), qFrom(UP, u.clone().multiplyScalar(-.55).addScaledVector(sd, sg * .5).addScaledVector(f, .6))));
    gem(bones, p.clone().addScaledVector(u, h * .8).addScaledVector(f, h * .045), f, h * .07, .5, { bezel: false });
  }
  // ring around a limb axis at fraction t from bone a to bone b, following the measured section
  function limb(a, b, t, half, cl = .004) {
    const pa = P(a), pb = P(b), A = pb.clone().sub(pa).normalize(), c = pa.clone().lerp(pb, t), U = UP.clone().addScaledVector(A, -UP.dot(A));
    if (U.lengthSq() < 1e-4) U.copy(FWD).addScaledVector(A, -FWD.dot(A)); U.normalize();
    const r = ring(VB, c, A, U, half, 24, .2, .05).map((x) => x + cl); return { c, A, U, r, R: (th) => rAt(r, th), m: mean(r) };
  }
  const bandProf = (h, e = .006) => [[0, 0], [e * .8, 0], [e * 1.4, h * .12], [e, h * .24], [e * .9, h * .26], [e * .9, h * .74], [e, h * .76], [e * 1.4, h * .88], [e * .8, h], [0, h]];

  // ======== MUKUT: band, lotus tiers, finial, side fans, forehead jewel, ear ornaments
  const HB = 'Head', cc = V(0, y0, hcz), cR = (th) => rAt(crownR, th);
  const atCrown = (th, y, dr = 0, sc = 1) => V(Math.sin(th) * (cR(th) * sc + dr), y, hcz + Math.cos(th) * (cR(th) * sc + dr));
  const outC = (th) => V(Math.sin(th), 0, Math.cos(th));
  add('gold', sweep({ c: cc, R: (th) => cR(th) + .0, prof: [[0, 0], [.005, -.001], [.008, .005], [.005, .01], [.004, .011], [.004 + bh * .05, bh * .78], [.006 + bh * .06, bh * .8], [.009 + bh * .07, bh * .9], [.006 + bh * .08, bh], [-.002 + bh * .08, bh], [-.002, 0]], n: 32, closed: true, bv: bh }), HB, null, { border: 1 });
  for (let i = 0; i < 7; i++) { if (i === 3) continue; const th = (i - 3) * .42; gem(HB, atCrown(th, y0 + bh * .45, .007 + bh * .04), outC(th).setY(-.05), .007 * s, .5); }
  const yT = y0 + bh;                                // top of the band
  const tierTh = (n, span) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * span / Math.max(1, n - 1));
  if (el === 'fire') {
    // the seven tongues of Agni (saptajihva): seven flames round the band, the middle one tallest
    tierTh(7, 3.3).forEach((th, i) => { const c = Math.cos(th), h = (.06 + .09 * Math.pow(Math.max(0, c), 3)) * s; const p = atCrown(th, yT - .006, .004); const tip = outC(th).multiplyScalar(.28).add(UP); plate('gold', 'flame', HB, p, tip, outC(th), h * .62, h, h * .5); emit('flame', HB, p.clone().addScaledVector(tip.normalize(), h * .95), .6 + .7 * Math.max(0, c)); });
    tierTh(6, 2.2).forEach((th) => { const h = .09 * s; plate('gold', 'flame', HB, atCrown(th, yT, -.012, .8), outC(th).multiplyScalar(.1).add(UP), outC(th), h * .55, h, h * .5); });
    add('gold', sweep({ c: V(0, yT, hcz), R: (th) => cR(th) * .82, prof: [[0, 0, 1], [0, .02, .78], [.004, .03, .74], [0, .045, .58], [.003, .055, .52], [0, .075, .34], [0, .09, .14], [0, .095, 0]], n: 32 }), HB);
    gem(HB, atCrown(0, yT + .03 * s, .006), V(0, .15, 1), .016 * s, .6);
    ball('gold', HB, V(0, yT + .098 * s, hcz), .012 * s); emit('flame', HB, V(0, yT + .12 * s, hcz), 1.1);
  } else if (el === 'water') {
    tierTh(7, 3.0).forEach((th) => { const c = Math.cos(th), h = (.06 + .06 * Math.pow(Math.max(0, c), 2)) * s; plate('alt', 'shell', HB, atCrown(th, yT - .008, .003), outC(th).multiplyScalar(.3).add(UP), outC(th), h * 1.0, h, h * .45); ball('alt', HB, atCrown(th, yT + .002, .012), .007 * s); });
    for (const sg of [-1, 1]) plate('alt', 'wave', HB, V(sg * .026 * s, yT + .015, hcz - .01), V(sg * .2, 1, -.55), V(sg, .1, .2), .1 * s, .13 * s, .05 * s);
    plate('alt', 'shell', HB, atCrown(0, yT + .02, -.01, .7), V(0, 1, -.15), FWD, .13 * s, .12 * s, .05 * s);
    gem(HB, atCrown(0, yT + .055 * s, .0, .62), V(0, .1, 1), .017 * s, .6); ball('alt', HB, V(0, yT + .13 * s, hcz - .02), .016 * s, 10);
    for (let i = 0; i < 14; i++) { const th = Math.PI * .45 + i / 13 * Math.PI * 1.1; ball('alt', HB, atCrown(th, y0 - .006 - (i % 2) * .008, .006), .006 * s); }      // pearls along the back of the band
  } else if (el === 'wind') {
    tierTh(5, 1.4).forEach((th) => { const c = Math.cos(th), h = (.03 + .03 * c * c) * s; plate('alt', 'petal', HB, atCrown(th, yT - .004, .003), outC(th).multiplyScalar(.3).add(UP), outC(th), h * .7, h, h * .4); });
    for (const sg of [-1, 1]) for (let q = 0; q < 4; q++) {                    // swept-back wings at the temples
      const p = atCrown(sg * 1.3, y0 + bh * .6 + q * .008, .006), tip = V(sg * (.45 - q * .05), .55 + q * .22, -.75), h = (.15 - q * .022) * s;
      plate('alt', 'feather', HB, p, tip, V(sg, .2, .1), h * .32, h, h * .2, { wob: .8 }); emit('wisp', HB, p.clone().addScaledVector(tip.clone().normalize(), h), .5);
    }
    gem(HB, atCrown(0, y0 + bh * .9, .01), V(0, .2, 1), .02 * s, .55);
    add('gold', sweep({ c: V(0, yT, hcz - .02), R: (th) => cR(th) * .55, prof: [[0, 0, 1], [.004, .012, 1], [0, .025, .9], [.004, .035, .9], [0, .05, .7], [0, .055, 0]], n: 24 }), HB);
  } else if (el === 'storm') {                       // Indra's kirita: a tall crown tapering in jewelled tiers to a bud and a spike
    const kz = hcz - .004;
    add('gold', sweep({ c: V(0, yT - .002, kz), R: cR, prof: [[0, 0, 1], [0, .05, .9], [0, .06, .88], [0, .11, .76], [0, .12, .73], [0, .16, .6], [0, .17, .56], [0, .2, .4], [0, .205, 0]].map(([a, b, c]) => [a, b * s, c]), n: 32 }), HB);
    [[.049, .9], [.109, .76], [.159, .6]].forEach(([y, k], ti) => {
      const h = .014 * s, yy = yT - .002 + y * s, f = 1 - ti * .22;
      add('gold', sweep({ c: V(0, yy, kz), R: cR, prof: [[0, 0, k], [.004, .001, k], [.005, h * .5, k], [.004, h - .001, k], [0, h, k]], n: 32, bv: h }), HB, null, { border: 1 });
      for (let i = -2; i <= 2; i++) if (i) gem(HB, atCrown(i * .55, yy + h * .5, .009, k), outC(i * .55).setY(.1), .0055 * s * f, .5, { bezel: false });
      plate('gold', 'petal', HB, atCrown(0, yy + h * .7, .006, k), V(0, 1, .2), FWD, .05 * s * f, .056 * s * f, .02 * s);
      gem(HB, atCrown(0, yy + h * .7 + .022 * s * f, .014, k), V(0, .15, 1), .008 * s * f, .55, { bezel: false });
    });
    const yF = yT + .2 * s;
    ball('gold', HB, V(0, yF + .012 * s, kz), .02 * s, 10, .8);
    for (let i = 0; i < 6; i++) { const d = V(Math.cos(i * TAU / 6), 0, Math.sin(i * TAU / 6)); plate('gold', 'petal', HB, V(0, yF + .004 * s, kz).addScaledVector(d, .012 * s), d.clone().multiplyScalar(.5).add(UP), d, .02 * s, .03 * s, .01 * s); }
    gem(HB, V(0, yF + .03 * s, kz), UP, .011 * s, 1.3, { bezel: false });
    add('gold', new THREE.ConeGeometry(.006 * s, .05 * s, 6).translate(0, .025 * s, 0), HB, mat4(V(0, yF + .036 * s, kz)));
    emit('spark', HB, V(0, yF + .075 * s, kz), 1);
    rosette(HB, atCrown(0, y0 + bh * .5, .012), V(0, .1, 1), UP, .03 * s, 10, { double: false });
  } else if (el === 'shade') {                       // Yama's crown: tall dark iron damascened with gold, gold spires, a ruby
    const kz = hcz - .004;
    add('alt', sweep({ c: V(0, yT - .002, kz), R: cR, prof: [[0, 0, 1], [0, .07, .93], [0, .12, .8], [0, .15, .62], [0, .155, 0]].map(([a, b, c]) => [a, b * s, c]), n: 32 }), HB);
    for (const [y, k] of [[0, 1.0], [.068, .935]]) add('gold', sweep({ c: V(0, yT - .002 + y * s, kz), R: cR, prof: [[0, 0, k], [.005, .001, k], [.006, .008 * s, k], [.005, .015 * s, k], [0, .016 * s, k]], n: 32, bv: .016 * s }), HB, null, { border: 4 });
    tierTh(7, 3.2).forEach((th) => { const c = Math.cos(th), h = (.07 + .07 * Math.pow(Math.max(0, c), 2)) * s; plate('gold', 'peak', HB, atCrown(th, yT + .008 * s, .004, .99), outC(th).multiplyScalar(.12).add(UP), outC(th), h * .55, h, h * .35); });
    gem(HB, atCrown(0, yT + .04 * s, .016, .97), V(0, .1, 1), .016 * s, .6);
    ball('gold', HB, V(0, yT + .158 * s, kz), .015 * s, 8); add('gold', new THREE.ConeGeometry(.007 * s, .045 * s, 6).translate(0, .0225 * s, 0), HB, mat4(V(0, yT + .168 * s, kz)));
    emit('ash', HB, V(0, yT + .2 * s, kz), 1);
  } else if (el === 'plain') {
    tierTh(7, 2.4).forEach((th) => { const c = Math.cos(th), h = (.04 + .04 * c * c) * s; plate('gold', 'petal', HB, atCrown(th, yT - .004, .003), outC(th).multiplyScalar(.3).add(UP), outC(th), h * .7, h, h * .4); });
    gem(HB, atCrown(0, y0 + bh * .5, .012), V(0, .1, 1), .014 * s, .55);
  } else {
    tierTh(9, 3.4).forEach((th) => { const c = Math.cos(th), h = (.05 + .055 * Math.max(0, c)) * s; plate('gold', 'leaf', HB, atCrown(th, yT - .006, .003), outC(th).multiplyScalar(.35).add(UP), outC(th), h * .7, h, h * .4); });
    const moss = (ny) => ny > .45 ? new THREE.Color(.1, .26, .06) : new THREE.Color(.2, .15, .11);
    add('extra', rockG(), HB, mat4(V(0, yT + .045 * s, hcz - .005), null, V(.05 * s, .09 * s, .045 * s)), { colorFn: moss });
    for (const sg of [-1, 1]) add('extra', rockG(), HB, mat4(V(sg * .04 * s, yT + .026 * s, hcz - .012), null, V(.035 * s, .055 * s, .035 * s)), { colorFn: moss });
    lotus('extra', HB, atCrown(0, yT - .004, -.004, .82), V(0, 1, .45), .05 * s);     // the lotus she holds and stands on, at the front of her crown
    emit('glint', HB, atCrown(0, yT + .04 * s, .01, .82), 1);
    for (const th of [-.9, .9, -1.5, 1.5]) { const p = atCrown(th, y0 + bh * .5, .012), tg = new THREE.Vector3().crossVectors(UP, outC(th)); for (let i = 0; i < 6; i++) plate('gold', 'petal', HB, p, UP.clone().multiplyScalar(Math.cos(i * TAU / 6)).addScaledVector(tg, Math.sin(i * TAU / 6)), outC(th), .013 * s, .018 * s, .008 * s); gem(HB, p.clone().addScaledVector(outC(th), .004), outC(th), .006 * s, .5, { bezel: false }); }
    // maang tikka: a jewel hanging from the band's front edge to just above the brows
    // nath: a fine ring through the left nostril, found from the nose tip
    let nz = -9, ny = eyeY; nearV(VB, (x, y, z) => { if (Math.abs(x) < .01 && y < eyeY - .4 * eyeS && y > eyeY - 2.4 * eyeS && z > nz) { nz = z; ny = y; } });
    if (eyeS) add('gold', new THREE.TorusGeometry(.0075 * s, .0011 * s, 4, 16), HB, mat4(V(.45 * eyeS, ny - .006 * s, nz - .011 * s), qFrom(FWD, V(1, 0, .35))), { uv: [1, .2] });
    const ty = Math.max(browTop + .014 * s, y0 - .018 * s); ball('gold', HB, front(0, (ty + y0) / 2, .004, VB, .012), .004 * s); gem(HB, front(0, ty, .006, VB, .012), V(0, .1, 1), .009 * s, .5);
  }
  // side fans over the temples (not for Vayu, whose wings take the place)
  if (el !== 'wind') for (const sg of [-1, 1]) for (let i = 0; i < 4; i++) {
    const th = sg * 1.45, a = (i - 1.5) * .3, p = atCrown(th, yT - .005, -.002), d = V(sg * Math.sin(a + .5) * .7, Math.cos(a), -.35).normalize();
    plate(el === 'water' ? 'alt' : 'gold', el === 'fire' ? 'flame' : el === 'earth' ? 'leaf' : 'petal', HB, p, d, outC(th), .03 * s, .055 * s, .02 * s);
  }
  // ear ornaments (kundala): find each ear as the widest point of the head between the eyes and the jaw
  for (const sg of [-1, 1]) {
    let ex = 0, ez = hcz, ey = H.y;
    nearV(VB, (x, y, z) => { if (y > H.y - .015 && y < H.y + .07 && Math.abs(z - hcz) < .055 && x * sg > ex) { ex = x * sg; ez = z; ey = y; } });
    let lobe = ey; nearV(VB, (x, y, z) => { if (x * sg > ex - .014 && Math.abs(z - ez) < .02 && y > H.y - .03 && y < lobe) lobe = y; });
    const p = V(sg * (ex - .002), lobe - .004, ez), side = V(sg, 0, 0);
    add('gold', new THREE.TorusGeometry(.011 * s, .0022 * s, 5, 16), HB, mat4(p.clone().add(V(0, -.009 * s, 0)), qFrom(FWD, side)), { uv: [2, .3] });
    const q = p.clone().add(V(0, -.022 * s, 0));
    if (el === 'fire' || el === 'earth' || el === 'storm') {                    // jhumka: a bell with a bead fringe
      const R = (el === 'earth' ? .014 : .011) * s;
      add('gold', new THREE.SphereGeometry(R, 12, 5, 0, TAU, 0, Math.PI / 2), HB, mat4(q, null, V(1, 1.15, 1)), { uv: [R * 6 / TILE, R * 3 / TILE] });
      add('gold', new THREE.TorusGeometry(R, R * .14, 4, 16), HB, mat4(q, qFrom(FWD, UP)));
      for (let i = 0; i < 8; i++) ball('gold', HB, q.clone().add(V(Math.cos(i * TAU / 8) * R, -.004 * s, Math.sin(i * TAU / 8) * R)), R * .17, 5);
      gem(HB, q.clone().add(V(0, R * 1.2, 0)), side, R * .45, .5, { bezel: false });
    } else if (el === 'water') ball('alt', HB, q.clone().add(V(0, .004, 0)), .009 * s, 10, 1.35);
    else { add('gem', gemG(), HB, mat4(q, qFrom(UP, side), V(.008 * s, .01 * s, .008 * s))); add('gold', new THREE.TorusGeometry(.017 * s, .002 * s, 5, 18), HB, mat4(q.clone().add(V(0, .006, 0)), qFrom(FWD, side))); }
  }
  // (the tilak is painted into the face by heroskin.js)

  // ======== NECK, CHEST: choker, haar necklaces, harness with a centre jewel, sacred thread
  const nb = P('neck_01').lerp(H, .2), neckR = ring(VB, nb, UP, FWD, .012, 24, .12, .06).map((x) => x + .004);
  add('gold', sweep({ c: nb.clone().add(V(0, -.012, 0)), R: (th) => rAt(neckR, th), prof: bandProf(.022 * s, .004), n: 24, closed: true, bv: .022 * s }), 'neck_01', null, { border: 4 });
  for (let i = -3; i <= 3; i++) { const th = i * .28; ball(i ? 'gold' : 'gem', 'neck_01', nb.clone().add(V(Math.sin(th) * (rAt(neckR, th) + .006), -.018 * s, Math.cos(th) * (rAt(neckR, th) + .006))), (i ? .0045 : .007) * s, 6, i ? 1.6 : 1.2); }
  const clav = P('clavicle_l'), yN = Math.min(clav.y, nb.y - .05) - .01, wx = (rAt(neckR, Math.PI / 2) + .02);
  const haar = (depth, w, key, bead) => {
    const pts = []; for (let i = 0; i <= 12; i++) { const u = i / 6 - 1, x = u * w, y = yN - depth * (1 - u * u) - .004; pts.push(front(x, y, .011 + .004 * (1 - u * u))); }
    const back = [V(w * 1.05, yN + .02, nb.z - .03), V(0, yN + .04, nb.z - .07), V(-w * 1.05, yN + .02, nb.z - .03)];
    const all = [...pts, ...back];
    if (bead) beads(key, torsoW, pts, bead, bead * (key === 'alt' ? 3 : 2.3), false, key === 'alt' ? 4 : 5);   // pearls: four-sided beads, too small to tell, keep Varuna under budget else tube(key, torsoW, all, .003 * s, 44, true);
    if (bead) tube('gold', 'spine_03', [pts[12], ...back, pts[0]], .002, 16);
    return pts;
  };
  const males = !F;
  let pend;
  if (el === 'water') { haar(.06, wx + .01, 'alt', .005 * s); haar(.1, wx + .025, 'alt', .0055 * s); pend = haar(.15, wx + .045, 'alt', .006 * s)[6]; }   // ropes of pearls
  else if (el === 'earth') { haar(.035, wx + .005, 'gold'); const m = haar(.08, wx + .03, 'gold')[6]; pend = haar(.15, wx + .06, 'gold')[6]; gem('spine_03', m.clone().add(V(0, -.008, .004)), V(0, .1, 1), .008 * s, .5); }
  else if (el === 'storm') {                         // a broad jewelled collar: three close strands, gold leaves hanging between them, sapphires
    const rows = [haar(.045, wx + .012, 'gold'), haar(.075, wx + .03, 'gold'), haar(.105, wx + .048, 'gold')];
    for (let i = 1; i < 12; i++) {
      const a = rows[1][i], b = rows[2][i], dn = b.clone().sub(a), f = V(a.x * 2.5, .15, 1);
      plate('gold', 'petal', torsoW, a.clone().add(V(0, .004, .002)), dn, f, .02 * s, dn.length() * 1.15, .006 * s);
      if (i % 2) gem(torsoW, b.clone().addScaledVector(f.normalize(), .006), f, .0048 * s, .5, { bezel: false });
    }
    for (let i = 2; i < 11; i += 2) gem(torsoW, rows[0][i].clone().add(V(0, -.008, .004)), V(rows[0][i].x * 2.5, .1, 1), .004 * s, .5, { bezel: false });
    pend = haar(.16, wx + .066, 'gold')[6];
  } else if (el === 'shade') {                       // a heavy garland of red flowers, gold beads between, down to the belly
    haar(.07, wx + .02, 'gold');
    const w = wx + .075, pts = []; for (let i = 0; i <= 16; i++) { const u = i / 8 - 1; pts.push(front(u * w, yN - .3 * (1 - u * u) - .004, .022 + .012 * (1 - u * u))); }
    const cu = new THREE.CatmullRomCurve3(pts), n = Math.round(cu.getLength() / (.024 * s)), RED = new THREE.Color(.62, .03, .06), MARI = new THREE.Color(.95, .42, .04);
    for (let k = 0; k <= n; k++) { add('extra', new THREE.IcosahedronGeometry(.0125 * s, 0), torsoW, mat4(cu.getPointAt(k / n), new THREE.Quaternion().setFromEuler(new THREE.Euler(k, k * 2, 0)), V(1, .85, 1)), { color: k % 4 === 2 ? MARI : RED }); if (k < n) ball('gold', torsoW, cu.getPointAt((k + .5) / n), .0042 * s); }
    tube('cord', torsoW, [pts[16], V(w * 1.05, yN + .02, nb.z - .03), V(0, yN + .04, nb.z - .07), V(-w * 1.05, yN + .02, nb.z - .03), pts[0]], .003 * s, 20);
  } else { haar(.07, wx + .02, 'gold'); pend = haar(el === 'wind' ? .12 : .13, wx + .05, 'gold')[6]; }
  if (pend && el !== 'fire') { const p = pend.clone().add(V(0, -.012, .006)); gem('spine_03', p, V(0, .1, 1), .011 * s, .55); for (let i = 0; i < 3; i++) ball(el === 'water' ? 'alt' : 'gold', 'spine_03', p.clone().add(V((i - 1) * .012, -.02 - (i === 1) * .006, -.002)), .0045 * s, 6, 1.4); }
  // harness: two straps crossing at a sun medallion on the sternum, over the shoulders and across the back
  const medY = chest.y + .03 * s, med = front(0, medY, .014);
  const axisAt = (y) => V(0, Math.min(y, shoulderY - .1), chest.z);
  const surfN = (p) => p.clone().sub(axisAt(p.y)).normalize();
  const strap = (sg) => {
    const ctl = [V(sg * .16, 0, 0), front(sg * .14, chest.y + .15, .01), front(sg * .07, medY + .07, .012), med, front(-sg * .08, medY - .1, .018), front(-sg * .15, pel.y + .17, .02)];
    ctl[0] = V(sg * .16, topY(sg * .16, chest.z) + .008, chest.z);
    const sideY = pel.y + .14, sr = ring(VB, V(0, sideY, chest.z), UP, FWD, .015, 32, .3, .15), sideP = V(-sg * (rAt(sr, -sg * Math.PI / 2) + .012), sideY, chest.z);
    const bk = [backP(-sg * .15, pel.y + .19, .018), backP(-sg * .06, chest.y - .06, .015), backP(sg * .07, chest.y + .08, .012), backP(sg * .14, chest.y + .16, .01)];
    const loop = [...ctl, sideP, ...bk], cu = new THREE.CatmullRomCurve3(loop, true), N = 64, pts = cu.getSpacedPoints(N).slice(0, N);
    pts.push(pts[0].clone()); return { pts, nrm: pts.map(surfN), front: ctl };
  };
  if (males) for (const sg of [-1, 1]) {
    const { pts, nrm, front: fc } = strap(sg), w = .04 * s;
    if (el === 'water') { beads('alt', 'spine_03', fc.slice(0, 6), .008 * s, .02 * s, false, 4); tube('gold', 'spine_03', pts.slice(55), .003, 30); }
    else {
      add('alt', ribbon(pts, nrm, w, .005), torsoW);
      for (const e of [-.5, .5]) { const off = pts.map((p, i) => { const tg = pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize(); return p.clone().addScaledVector(new THREE.Vector3().crossVectors(tg, nrm[i]).normalize(), e * w).addScaledVector(nrm[i], .002); }); tube('gold', torsoW, off, .0028, 44, false, 3); }
    }
  }
  if (males) rosette('spine_03', med.clone().add(V(0, 0, .004)), surfN(med).lerp(FWD, .5), UP, .055 * s, 12, { double: true });
  else rosette('spine_03', front(0, chest.y + .1, .03), FWD, UP, .03 * s, 10, { double: false });
  // sacred thread (yajnopavita), left shoulder to right hip, three strands
  if (males) {
    const sp = [V(.13, topY(.13, chest.z) + .004, chest.z), front(.12, chest.y + .14, .006), front(.03, medY - .02, .01), front(-.07, medY - .14, .014), front(-.14, pel.y + .13, .016)];
    const sideY = pel.y + .13, sr = ring(VB, V(0, sideY, chest.z), UP, FWD, .015, 32, .3, .15);
    const loop = [...sp, V(-(rAt(sr, -Math.PI / 2) + .006), sideY, chest.z), backP(-.12, pel.y + .19, .006), backP(0, chest.y - .04, .006), backP(.11, chest.y + .13, .006)];
    for (let k = 0; k < 2; k++) tube('cord', torsoW, loop.map((p) => p.clone().addScaledVector(surfN(p), .002 * k).add(V(0, .004 * k, 0))), .002, 50, true, 3);
  }

  // ======== SHOULDER GUARDS, ARMLETS, BRACERS, BANGLES, ANKLETS
  for (const [sfx, sg] of [['_l', 1], ['_r', -1]]) {
    const ua = P('upperarm' + sfx), la = P('lowerarm' + sfx), cl = 'clavicle' + sfx, UA = 'upperarm' + sfx, LA = 'lowerarm' + sfx;
    const arm0 = limb(UA, LA, .12, .02), deltTop = topY(ua.x + sg * .02, ua.z);
    const rd = (Math.max(arm0.m * 1.3, deltTop - ua.y + .016) + .006) * 1.15, C = ua.clone().add(V(sg * .01, -.005, 0));
    // the guard rides half on the collarbone, half on the arm; built turned up by half an arm-drop so that with the
    // arms down (rest pose is arms out) it sits square on the shoulder
    const shB = [[cl, .5], [UA, .5]];
    pre = new THREE.Matrix4().makeTranslation(ua.x, ua.y, ua.z).multiply(new THREE.Matrix4().makeRotationZ(sg * .5)).multiply(new THREE.Matrix4().makeTranslation(-ua.x, -ua.y, -ua.z));
    const lames = el === 'wind' ? 2 : 3;
    for (let k = 0; k < lames; k++) {
      const ax = V(sg * (.45 + k * .45), 1, 0).normalize(), r = rd * (1 - k * .07), th = 1.05 + k * .08, c = C.clone().add(V(sg * k * .03 * s, -k * .022 * s, 0));
      const key = el === 'water' ? 'extra' : el === 'earth' || el === 'wind' || el === 'shade' ? 'alt' : 'gold';
      add(key, new THREE.SphereGeometry(r, 18, 5, 0, TAU, 0, th), shB, mat4(c, qFrom(UP, ax), V(1, .82, 1.06)), { uv: el === 'water' ? [3, 2] : [r * TAU / TILE, r * th / TILE] });
      const rr = r * Math.sin(th), hy = r * Math.cos(th) * .82;
      add('gold', new THREE.TorusGeometry(rr, .0045 * s, 4, 24), shB, mat4(c.clone().addScaledVector(ax, hy), qFrom(FWD, ax), V(1, 1.06, 1)), { uv: [rr * TAU / TILE, .3] });
    }
    const topP = C.clone().addScaledVector(V(sg * .45, 1, 0).normalize(), rd * .82);
    if (el === 'fire') {                              // a crest of flame plates around the top of the guard, each facing out
      const ax0 = V(sg * .45, 1, 0).normalize();
      for (let q = 0; q < 5; q++) {
        const az = (q - 2) * .55, dq = V(sg * Math.cos(az), 0, Math.sin(az)).normalize(), p = C.clone().addScaledVector(ax0, rd * .5).addScaledVector(dq, rd * .62), tip = dq.clone().multiplyScalar(.45).add(ax0), h = (.13 - Math.abs(q - 2) * .02) * s;
        plate('gold', 'flame', shB, p, tip, dq, h * .7, h, h * .4); emit('flame', cl, p.clone().addScaledVector(tip.clone().normalize(), h * .85), .7);
      }
      gem(shB, C.clone().add(V(sg * rd * .5, rd * .15, rd * .7)), V(sg * .5, .3, 1), .015 * s, .55);
      // the ram, Agni's mount: a horn curling back, down and forward round the outside of the guard
      const O = C.clone().add(V(sg * rd * .78, rd * .02, -rd * .05)), N = 30, A1 = 1.6 * TAU, hp = [];
      for (let i = 0; i <= N; i++) { const a = i / N * A1, rad = rd * .5 * (1 - a / A1 * .78); hp.push(O.clone().add(V(sg * rd * .32 * a / TAU, Math.cos(a) * rad, -Math.sin(a) * rad))); }
      horn('gold', shB, hp, .016 * s, .003 * s, 48, { pow: .8 });
    }
    else if (el === 'water') {
      const curl = new THREE.TorusGeometry(.03 * s, .006 * s, 5, 20, Math.PI * 1.5); add('gold', curl, shB, mat4(C.clone().add(V(sg * rd * .7, -rd * .05, rd * .55)), qFrom(FWD, V(sg * .6, 0, 1))), { uv: [3, .5] });
      for (let i = 0; i < 4; i++) { const a = -.6 + i * .4, p = C.clone().add(V(sg * rd * .95 * Math.cos(a * .5), -rd * .55, Math.sin(a) * rd * .8)); ball('gold', shB, p, .0035 * s); ball('alt', shB, p.clone().add(V(0, -.014 * s, 0)), .0065 * s, 8, 1.4); }
      emit('drop', cl, topP, 1);
      plate('gold', 'makara', shB, C.clone().add(V(sg * rd * .9, -rd * .4, -rd * .1)), V(0, 1, 0), V(sg, .15, .1), .1 * s, .08 * s, .025 * s);   // the makara rising from the guard
    } else if (el === 'storm') {                     // Airavata on the guard, a lightning stroke either side
      elephant(shB, C.clone().add(V(sg * rd * .78, -rd * .42, rd * .12)), V(sg * -.15, 1, 0), V(sg, .3, .25), .095 * s);
      for (const d of [-1, 1]) plate('gold', 'bolt', shB, C.clone().add(V(sg * rd * .55, rd * .25, d * rd * .62)), V(sg * .4, 1, d * .3), V(sg * .5, .2, d), .03 * s, .065 * s, .012 * s);
      emit('spark', cl, topP.clone().add(V(0, .03, 0)), .6);
    } else if (el === 'shade') {                     // buffalo horns: Yama's mount, sweeping out and up from each guard
      const ax0 = V(sg * .45, 1, 0).normalize(), b0 = C.clone().addScaledVector(ax0, rd * .62).add(V(sg * rd * .32, 0, 0));
      const hp = [b0, b0.clone().add(V(sg * .06, .005, .015).multiplyScalar(s)), b0.clone().add(V(sg * .115, .04, .025).multiplyScalar(s)), b0.clone().add(V(sg * .13, .095, .01).multiplyScalar(s)), b0.clone().add(V(sg * .105, .14, -.012).multiplyScalar(s))];
      horn('extra', shB, hp, .021 * s, .002 * s, 20, { pow: 1.3, colorFn: (ny, i, n) => new THREE.Color(.42, .38, .32).lerp(new THREE.Color(.05, .045, .05), Math.min(1, i / n * 1.4)) });
      add('gold', new THREE.TorusGeometry(.022 * s, .005 * s, 5, 16), shB, mat4(b0.clone().add(V(sg * .012 * s, 0, 0)), qFrom(FWD, V(sg, .1, .2))), { uv: [2, .3] });
      gem(shB, C.clone().add(V(sg * rd * .55, rd * .1, rd * .72)), V(sg * .5, .3, 1), .013 * s, .55);
      emit('ash', cl, hp[4], .6);
    } else if (el === 'wind') for (let row = 0; row < 2; row++) for (let q = 0; q < 6; q++) {   // a wing: feathers fanning up and out
      const a = .15 + q * .24, p = topP.clone().add(V(-sg * .03 + sg * row * .025, -.01 - row * .025, -.01)), tip = V(sg * Math.cos(a), Math.sin(a), -.3), h = (.2 - Math.abs(q - 2) * .018 - row * .05) * s;
      plate(row ? 'gold' : 'alt', 'feather', shB, p.addScaledVector(tip.clone().normalize(), .02), tip, V(0, -.1, 1), h * .36, h, h * .18, { wob: 1 - row * .5 });
    } else if (el === 'earth') {
      const moss = (ny) => ny > .45 ? new THREE.Color(.1, .26, .06) : new THREE.Color(.2, .15, .11);
      for (let q = 0; q < 5; q++) add('extra', rockG(), shB, mat4(topP.clone().add(V(sg * (q % 2 ? .035 : -.01), -.012 + (q === 2 ? .02 : 0), (q - 2) * .04 * s)), new THREE.Quaternion().setFromEuler(new THREE.Euler(q, q * 2, 0)), V(.05, .04, .045).multiplyScalar(s * (q === 2 ? 1.3 : 1))), { colorFn: moss });
      emit('glint', cl, topP.clone().add(V(0, .04, 0)), 1);
    }
    pre = null;
    // armlet (bajuband) with a crest on the outer arm
    const am = limb(UA, LA, .5, .02, .004);
    add('gold', sweep({ c: am.c.clone().addScaledVector(am.A, -.016 * s), A: am.A, U: am.U, R: am.R, prof: bandProf(.032 * s, .005), n: 20, closed: true, bv: .032 * s }), UA, null, { border: 4 });
    const crest = am.c.clone().addScaledVector(am.U, am.R(0) + .008);
    plate('gold', { fire: 'flame', wind: 'deer', earth: 'leaf', storm: 'bolt', shade: 'peak', water: 'makara' }[el] || 'petal', UA, crest.clone().addScaledVector(am.A, .008), am.A.clone().negate().addScaledVector(am.U, .55), am.U, (el === 'wind' || el === 'water' ? .05 : .03) * s, .055 * s, .02 * s);
    gem(UA, crest.clone().addScaledVector(am.U, .004), am.U, .009 * s, .55);
    // bracer: a cuff over the forearm, fitted at five stations, with rims and a jewel
    const st = [.12, .3, .48, .64, .78].map((t) => limb(LA, 'hand' + sfx, t, .015, .006));
    const L = st[4].c.distanceTo(st[0].c), bR = (th, dy) => { const f = clamp(dy / L, 0, 1) * 4, i = Math.min(3, Math.floor(f)), t = f - i; return st[i].R(th) * (1 - t) + st[i + 1].R(th) * t; };
    const bk = el === 'earth' || el === 'wind' || el === 'shade' ? 'alt' : 'gold';
    add(bk, sweep({ c: st[0].c, A: st[0].A, U: st[0].U, R: bR, prof: [[0, 0], [.004, 0], [.009, .006], [.006, .012], [.004, .016], [.004, L - .012], [.007, L - .008], [.006, L], [0, L], [-.002, L], [-.002, 0]].map(([a, b]) => [a + (b < L / 2 ? .006 * (1 - b / (L / 2)) : 0), b]), n: 18, closed: true, bv: .05 }), LA, null, { border: 3 });
    for (const t of [.012, L - .01]) add('gold', sweep({ c: st[0].c.clone().addScaledVector(st[0].A, t), A: st[0].A, U: st[0].U, R: (th) => bR(th, t) + .007, prof: [[0, -.003], [.003, 0], [0, .003]], n: 20, closed: true }), LA);
    gem(LA, st[2].c.clone().addScaledVector(st[2].U, st[2].R(0) + .01), st[2].U, .011 * s, .55);
    for (const d of [-1, 1]) plate('gold', el === 'water' ? 'wave' : 'petal', LA, st[2].c.clone().addScaledVector(st[2].U, st[2].R(0) + .007).addScaledVector(st[2].A, d * .024), st[2].A.clone().multiplyScalar(d), st[2].U, .022 * s, .03 * s, .012 * s);
    // bangles at the wrist
    const nBang = F ? 6 : 3;
    for (let i = 0; i < nBang; i++) { const w = limb(LA, 'hand' + sfx, .84 + i * .025, .01, .005); add(F && i % 2 ? 'gem' : 'gold', sweep({ c: w.c, A: w.A, U: w.U, R: w.R, prof: [[0, -.004], [.004, -.002], [.005, 0], [.004, .002], [0, .004], [-.001, 0]], n: 16, closed: true }), LA); }
    if (el === 'earth') { const ha = P('hand' + sfx); const moss = (ny) => ny > .4 ? new THREE.Color(.22, .17, .13) : new THREE.Color(.17, .13, .1); for (let q = 0; q < 3; q++) add('extra', rockG(), 'hand' + sfx, mat4(ha.clone().add(V(sg * (.05 + q * .022), .03, (q - 1) * .03)), new THREE.Quaternion().setFromEuler(new THREE.Euler(q, q, 0)), V(.03, .022, .028).multiplyScalar(s)), { colorFn: moss }); emit('glint', 'hand' + sfx, ha.clone().add(V(sg * .06, .05, 0)), .6); }
    // anklets with bells
    const cf = 'calf' + sfx, fy = P('foot' + sfx).y, cy = P(cf).y, ta = clamp((cy - (fy + .07 * s)) / (cy - fy), .7, .95);
    for (const [t, big] of [[ta, true], [ta - .035, false]]) {
      const an = limb(cf, 'foot' + sfx, t, .012, .004);
      add('gold', sweep({ c: an.c, A: an.A, U: an.U, R: an.R, prof: big ? bandProf(.016 * s, .004) : [[0, -.004], [.005, 0], [0, .004], [-.001, 0]], n: 20, closed: true, bv: big ? .016 * s : 0 }), cf, null, { border: big ? 4 : 0 });
      if (big) for (let i = 0; i < 12; i++) { const th = i / 12 * TAU, Wd = new THREE.Vector3().crossVectors(an.A, an.U), d = an.U.clone().multiplyScalar(Math.cos(th)).addScaledVector(Wd, Math.sin(th)); ball('gold', cf, an.c.clone().addScaledVector(d, an.R(th) + .006).addScaledVector(an.A, .004), .0055 * s, 6); }
      if (big && (el === 'water' || el === 'earth')) gem(cf, an.c.clone().addScaledVector(V(0, 0, 1), an.R(0) + .01).addScaledVector(an.A, .02), FWD, .007 * s, .5);
    }
    if (el === 'earth') { vine(cf, cf, 'foot' + sfx, .12, Math.min(.62, ta - .08), 1.4, sg); vine(UA, UA, LA, .2, .44, 1.1, sg); }
  }

  // ======== WAR BELT: a broad band, a sun buckle, hanging tassets and bead strings
  const by = pel.y + .06 * s, bH = .07 * s, waist = ring(VB, V(0, by + bH / 2, pel.z), UP, FWD, bH / 2, 40, .35, .17).map((x) => x + .008);
  const wR = (th) => rAt(waist, th), atW = (th, y, dr = 0) => V(Math.sin(th) * (wR(th) + dr), y, pel.z + Math.cos(th) * (wR(th) + dr));
  add('gold', sweep({ c: V(0, by, pel.z), R: wR, prof: bandProf(bH, .007), n: 32, closed: true, bv: bH }), 'pelvis', null, { border: 2 });
  // the buckle: each deva's own emblem
  const bk0 = atW(0, by + bH / 2, .016), hipL = [['pelvis', .6], ['thigh_l', .4]], hipR = [['pelvis', .6], ['thigh_r', .4]];
  if (el === 'earth') { rosette('pelvis', bk0, FWD, UP, .045 * s, 12, { double: false }); lotus('extra', 'pelvis', bk0.clone().add(V(0, -.004, .012)), V(0, .55, 1), .05 * s); }
  else if (el === 'storm' || el === 'wind') { rosette('pelvis', bk0, FWD, UP, .055 * s, 14, { double: false }); if (el === 'storm') elephant('pelvis', bk0.clone().add(V(0, -.045 * s, .018)), UP, FWD, .085 * s); else plate('gold', 'deer', 'pelvis', bk0.clone().add(V(0, -.04 * s, .02)), UP, FWD, .08 * s, .085 * s, .025 * s); }
  else rosette('pelvis', bk0, FWD, UP, .065 * s, 14);
  if (el === 'fire') for (let i = 0; i < 7; i++) { const th = (i - 3) * .075, h = (.045 + .03 * (1 - Math.abs(i - 3) / 3)) * s; plate('gold', 'flame', 'pelvis', atW(th, by + bH * .82, .012), V(Math.sin(th) * .5, 1, .1), outC(th), h * .6, h, h * .4); }   // the seven tongues again over the buckle
  if (el === 'water') for (const sg of [-1, 1]) plate('gold', 'makara', 'pelvis', atW(sg * .42, by + .006, .012), UP, outC(sg * .42).multiplyScalar(sg), .085 * s, .07 * s, .02 * s);
  if (el === 'shade') pasha(hipL, atW(1.25, by - .035 * s, .04), outC(1.25).add(V(0, -.15, .2)), .05 * s);
  if (el === 'water') {
    pasha(hipR, atW(-1.25, by - .035 * s, .04), outC(-1.25).add(V(0, -.15, .2)), .045 * s, 'cord');
    // the conch (shankha) at the left hip: a pearl spindle with a spiral ridge and a gold cap
    const cp = atW(1.2, by - .06 * s, .045), ca = V(.25, -1, .35).normalize(), cq = qFrom(UP, ca), L = .1 * s;
    add('alt', new THREE.LatheGeometry([[0, -.5], [.14, -.36], [.32, -.1], [.4, .1], [.32, .3], [.16, .42], [.06, .5], [0, .56]].map(([r, y]) => new THREE.Vector2(r, y)), 12), hipL, mat4(cp, cq, L));
    const sp = []; for (let i = 0; i <= 30; i++) { const t = i / 30, a = t * 3 * TAU, r = .36 - t * .3, y = -.05 + t * .55; sp.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(L).applyQuaternion(cq).add(cp)); }
    tube('alt', hipL, sp, .006 * s, 60, false, 4);
    add('gold', new THREE.TorusGeometry(.18 * L, .04 * L, 5, 14), hipL, mat4(cp.clone().addScaledVector(ca, -.4 * L), qFrom(FWD, ca)));
    for (const d of [.08, .12]) { const pts = []; for (let i = 0; i <= 16; i++) { const u = i / 8 - 1; pts.push(atW(u * 1.25, by - d * s * (1 - u * u) - .004, .01)); } beads('alt', 'pelvis', pts, .0042 * s, .014 * s, false, 4); }   // swags of pearls
  }
  for (const sg of [-1, 1]) {
    for (let i = 0; i < 2; i++) { const th = sg * (.55 + i * .5), p = atW(th, by - .004, .006); plate('gold', 'petal', [['pelvis', .55], ['thigh' + (sg > 0 ? '_l' : '_r'), .45]], p, V(0, -1, 0).addScaledVector(outC(th), .12), outC(th), .07 * s, .13 * s, .03 * s); gem([['pelvis', .55], ['thigh' + (sg > 0 ? '_l' : '_r'), .45]], p.clone().add(V(0, -.035 * s, 0)).addScaledVector(outC(th), .012), outC(th), .008 * s, .5); }
    for (let i = 0; i < 4; i++) gem('pelvis', atW(sg * (.35 + i * .45), by + bH / 2, .008), outC(sg * (.35 + i * .45)), .007 * s, .5);
  }
  for (let i = -2; i <= 2; i++) {
    const th = i * .16, top = atW(th, by - .003, .012), L = (.07 - Math.abs(i) * .012) * s, pts = [top, top.clone().add(V(0, -L, .004))];
    beads('gold', 'pelvis', pts, .0038 * s, .011 * s); if (el === 'water') ball('alt', 'pelvis', pts[1].clone().add(V(0, -.008, 0)), .006 * s, 8, 1.4); else gem('pelvis', pts[1].clone().add(V(0, -.008, 0)), V(0, -.3, 1), .006 * s, .6, { bezel: false });
  }
  if (F) for (const d of [.06, .1]) { const pts = []; for (let i = 0; i <= 16; i++) { const u = i / 8 - 1, th = u * 1.3; pts.push(atW(th, by - d * s * (1 - u * u) - .004, .008)); } beads('gold', 'pelvis', pts, .0035 * s, .012 * s); }   // waist chain

  // ======== THE HELD PROP: Indra's vajra, Yama's danda, in the right hand. The grip axis comes from the hand itself: it
  // runs along the knuckles (pinky to index, so the tip leaves the fist on the thumb side) through the hole the curled
  // fingers make, which lies a little toward the palm (the side the thumb is on) and back from the knuckles.
  let prop = null;
  if (el === 'storm' || el === 'shade') {
    const hb = bone('hand_r'), h0 = P('hand_r'), i1 = P('index_01_r'), p1 = P('pinky_01_r'), m1 = P('middle_01_r'), t2 = P('thumb_02_r');
    const Fd = m1.clone().sub(h0), hs = Fd.length(); Fd.normalize();
    // fighter.js turns the hand so ch.grip.axis points where a pose wants the prop: lie exactly along it when given
    const A = ch.grip && ch.grip.axis ? ch.grip.axis.clone().transformDirection(hb.matrixWorld) : i1.clone().sub(p1).addScaledVector(Fd, -i1.clone().sub(p1).dot(Fd)).normalize();
    const N = new THREE.Vector3().crossVectors(Fd, A).normalize(); if (N.dot(t2.clone().sub(m1)) < 0) N.negate();
    const G = i1.clone().lerp(p1, .5).addScaledVector(N, hs * .22).addScaledVector(Fd, -hs * .11);
    const M = mat4(G, orientQ(A, N)), qM = orientQ(A, N), Lp = (x, y, z) => V(x, y, z).applyMatrix4(M), Ld = (x, y, z) => V(x, y, z).applyQuaternion(qM), at = (m) => M.clone().multiply(m);
    const pr = { prop: 1 }, HR = 'hand_r', FLIP = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI);
    let L, tip;
    if (el === 'storm') {                            // the vajra: a grip, a lotus bulb each side, a central prong and four that curve out and meet it
      L = .55; tip = Lp(0, L / 2, 0);
      add('gold', new THREE.CylinderGeometry(.0125, .0125, .085, 10), HR, M, pr);
      for (const e of [-1, 1]) {
        add('gold', new THREE.TorusGeometry(.0155, .0035, 5, 14), HR, at(mat4(V(0, e * .045, 0), qFrom(FWD, UP))), pr);
        add('gold', new THREE.SphereGeometry(.024, 12, 8), HR, at(mat4(V(0, e * .067, 0), null, V(1, .72, 1))), pr);
        for (let k = 0; k < 8; k++) { const a = k / 8 * TAU, c = Math.cos(a), sn = Math.sin(a); plate('gold', 'petal', HR, Lp(c * .016, e * .06, sn * .016), Ld(c * .9, e * .45, sn * .9), Ld(c, -e * .6, sn), .016, .024, .008, pr); }
        add('gold', new THREE.TorusGeometry(.019, .004, 5, 14), HR, at(mat4(V(0, e * .088, 0), qFrom(FWD, UP))), pr);
        add('gold', new THREE.ConeGeometry(.0075, .19, 8).translate(0, .095, 0), HR, at(mat4(V(0, e * .088, 0), e > 0 ? null : FLIP)), pr);
        for (let k = 0; k < 4; k++) { const a = (k + .5) / 4 * TAU, c = Math.cos(a), sn = Math.sin(a); horn('gold', HR, [[.02, .09], [.045, .13], [.053, .18], [.036, .236], [.005, .272]].map(([r, y]) => Lp(c * r, e * y, sn * r)), .0062, .0024, 18, { ...pr, rs: 5 }); ball('gold', HR, Lp(c * .02, e * .092, sn * .02), .0072, 6, 1, pr); }
        gem(HR, Lp(0, e * .067, .021), Ld(0, 0, 1), .007, .5, { ...pr, bezel: false }); gem(HR, Lp(0, e * .067, -.021), Ld(0, 0, -1), .007, .5, { ...pr, bezel: false });
        emit('spark', HR, Lp(0, e * .29, 0), .5, true);
      }
    } else {                                         // the danda: an iron staff with gold bands, held a third of the way up; buffalo horns cradle a ruby, a spike above
      L = 1.7; const yb = -L / 3, yt = L * 2 / 3; tip = Lp(0, yt + .01, 0);
      add('alt', new THREE.CylinderGeometry(.016, .018, yt - .14 - yb - .05, 10).translate(0, (yt - .14 + yb + .05) / 2, 0), HR, M, { ...pr, uv: [3, 20] });
      for (const y of [yb + .07, -.075, .075, .38, .68, yt - .17]) add('gold', new THREE.CylinderGeometry(.0215, .0215, .018, 12), HR, at(mat4(V(0, y, 0))), pr);
      add('gold', new THREE.CylinderGeometry(.019, .006, .07, 10), HR, at(mat4(V(0, yb + .025, 0))), pr);
      add('gold', new THREE.CylinderGeometry(.027, .02, .04, 12), HR, at(mat4(V(0, yt - .14, 0))), pr);
      for (let k = 0; k < 8; k++) { const a = k / 8 * TAU, c = Math.cos(a), sn = Math.sin(a); plate('gold', 'petal', HR, Lp(c * .018, yt - .125, sn * .018), Ld(c * .7, 1, sn * .7), Ld(c, -.3, sn), .022, .035, .01, pr); }
      add('gem', new THREE.IcosahedronGeometry(.028, 1), HR, at(mat4(V(0, yt - .085, 0))), pr);
      for (const e of [-1, 1]) horn('gold', HR, [[.02, -.125], [.06, -.115], [.085, -.08], [.078, -.04], [.05, -.015]].map(([x, y]) => Lp(e * x, yt + y, 0)), .009, .0016, 16, { ...pr, pow: 1.2 });
      add('gold', new THREE.ConeGeometry(.011, .075, 8).translate(0, .0375, 0), HR, at(mat4(V(0, yt - .06, 0))), pr);
      emit('ash', HR, Lp(0, yt - .085, 0), .6, true);
    }
    GRIP.value.copy(G).applyMatrix4(rootInv);
    const gl = hb.worldToLocal(G.clone()), r3 = (v) => v.toArray().map((x) => +x.toFixed(4));
    prop = { bone: 'hand_r', length: L, axis: r3(hb.worldToLocal(G.clone().add(A)).sub(gl).normalize()), tipLocal: r3(hb.worldToLocal(tip.clone())), gripLocal: r3(gl), hidden: false,
      hide(on = true) { this.hidden = !!on; HIDE.value = on ? 1 : 0; } };
  }
  // Bhumi's pallu: the free end of her sari, from the right hip across the breast and over the left shoulder, where the
  // cloth hanging down her back (below) carries on. It rides the torso, so it is baked like the armour, in her silk.
  const sash = silk(look.cloth, el), cloth2 = silk(kit.second, el); MATS.sash = sash; SHADOW.sash = true;
  if (el === 'earth') {
    const N = 22, pts = [], wP = .15 * s;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      if (t < .8) { const u = t / .8, x = -.15 + .3 * u, y = pel.y + .1 + (shoulderY - .05 - pel.y - .1) * Math.pow(u, .9); pts.push(front(x + .02 * Math.sin(u * 3), y, .03 + .012 * Math.sin(u * Math.PI))); }
      else { const u = (t - .8) / .2; pts.push(V(.15, topY(.15, chest.z - .03 * u) + .025, chest.z + (.02 - .1 * u) * 1)); }
    }
    const nrm = pts.map((p, i) => i / N < .8 ? p.clone().sub(axisAt(p.y)).normalize() : V(0, 1, -.4).normalize());
    const g = ribbon(pts, nrm, wP, .006), uvA = g.attributes.uv; let Lt = 0; const Ls = [0]; for (let i = 1; i <= N; i++) Ls.push(Lt += pts[i].distanceTo(pts[i - 1]));
    for (let i = 0; i <= N; i++) [-.5, .5, .5, -.5].forEach((u, j) => uvA.setXY(i * 4 + j, .03 + .94 * (u + .5), .22 + .74 * Ls[i] / Lt));
    add('sash', g, (x, y) => y > shoulderY - .07 && x > .06 ? [['clavicle_l', .5], ['spine_03', .5]] : torsoW(x, y));
  }

  // ======== bake: one skinned mesh per material
  const made = [];
  for (const k in parts) {
    const g = mergeGeometries(parts[k], false); for (const p of parts[k]) p.dispose();
    g.applyMatrix4(rootInv);
    const mesh = new THREE.SkinnedMesh(g, MATS[k]); mesh.name = 'regalia:' + k; mesh.castShadow = !!SHADOW[k]; mesh.receiveShadow = true; mesh.frustumCulled = false;
    root.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(skeleton, mesh.matrixWorld); made.push(mesh);
  }
  // halo: behind the head, on the neck so it follows a bowed or raised head halfway
  const haloSize = .62 + headH * 1.2;
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(haloSize, haloSize), new THREE.ShaderMaterial({ vertexShader: HALO_VS, fragmentShader: HALO_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uT: { value: 0 }, uOp: { value: 1 }, uB: { value: 0 }, uR: { value: 0 }, uC: { value: new THREE.Color(look.halo) }, uK: { value: kit.halo } } }));
  halo.position.set(0, H.y + .52 * headH, Math.min(backZ - .05, hcz - .14)); halo.renderOrder = 2; root.add(halo); halo.updateMatrixWorld(true); bone('neck_01').attach(halo); made.push(halo);
  // r6: seen close from behind (the player's own camera, 3.5 m) the halo sat in the middle of the view; there it shows at 55 %
  { const _n = new THREE.Vector3(), _w = new THREE.Vector3(), _cp = new THREE.Vector3();
    halo.onBeforeRender = (r, sce, cam) => { halo.getWorldDirection(_n); halo.getWorldPosition(_w); cam.getWorldPosition(_cp); const near = _cp.sub(_w).length() < 7, d = _n.dot(_cp.normalize());
      halo.material.uniforms.uOp.value = halo.material.opacity * (1 + .15 * rk) * (near ? .55 + .45 * smooth(-.35, .35, d) : 1); }; }

  // ======== CLOTH: pleated dhoti panels front and back, side drapes, and each deva's shoulder drape or scarf
  const thighL = P('thigh_l'), calfL = P('calf_l'), legR = limb('thigh_l', 'calf_l', .35, .03, 0).m;
  const bodies = [];
  for (const sx of ['_l', '_r']) { bodies.push({ a: bone('thigh' + sx), b: bone('calf' + sx), r: legR + .02 }); bodies.push({ a: bone('calf' + sx), b: bone('foot' + sx), r: legR * .75 + .015 }); }
  const torsoR = Math.max(chest.z - backP(0, chest.y, 0).z, sp1.z - backP(0, sp1.y, 0).z) + .04;   // from the spine to the back surface, and a little more: a sheet drawn through the particles cuts in between them
  bodies.push({ a: bone('spine_01'), b: bone('neck_01'), r: torsoR, torso: true });
  // the seat: a capsule across the hips, so a cape laid over a leaning back drapes over them instead of through them
  bodies.push({ a: bone('thigh_l'), b: bone('thigh_r'), r: Math.max(.08, thighL.z - backP(0, thighL.y, 0).z + .02), torso: true });
  const yb = by - .006, kneeL = (pel.y - calfL.y) * (el === 'fire' ? 1.15 : .85);
  const span = (th0, th1, n, y, dr, bn = 'pelvis') => Array.from({ length: n }, (_, i) => ({ bone: bone(bn), p: atW(th0 + (th1 - th0) * i / (n - 1), y, dr) }));
  const wFront = Math.asin(clamp(.11 * s / wR(0), 0, 1)), pelB = bone('pelvis'), c3 = bone('spine_03');
  const sheets = { sash: [], cloth2: [] };
  sheets.sash.push({ pins: span(-wFront, wFront, 9, yb, .012), rows: 9, len: kneeL, dir: V(0, -1, .08), frame: pelB, half: { bone: pelB, n: FWD, d: .05 }, pleat: .011, flutter: el === 'wind' ? .5 : .15, legsOnly: true, stiff: 2 });
  sheets.sash.push({ pins: span(Math.PI + wFront, Math.PI - wFront, 9, yb, .012), rows: 9, len: kneeL * .95, dir: V(0, -1, -.1), frame: pelB, half: { bone: pelB, n: V(0, 0, -1), d: .06 }, pleat: .011, flutter: .15, legsOnly: true, stiff: 2 });
  for (const sg of [-1, 1]) sheets.cloth2.push({ pins: span(sg * 1.05, sg * 1.75, 4, yb, .01), rows: 7, len: kneeL * .8, dir: V(sg * .12, -1, 0), frame: pelB, pleat: .008, flutter: .2, legsOnly: true, stiff: 2 });
  // shoulder drapes: pinned along the back of the shoulders (and over one shoulder for Varuna and Bhumi)
  const shTop = (x) => V(x, topY(x, chest.z - .045) + .012, chest.z - .045);
  const backRow = (xs) => xs.map((x) => { const p = Math.abs(x) > .11 ? shTop(x) : backP(x, shoulderY - .015, .02); return { bone: Math.abs(x) > .11 ? bone(x > 0 ? 'clavicle_l' : 'clavicle_r') : c3, p }; });
  const capeHalf = { bone: c3, n: V(0, 0, -1), d: .05 };   // behind the spine, however it bends
  if (el === 'wind') sheets.sash.push({ pins: backRow([-.18, -.09, 0, .09, .18]), rows: 14, len: (chest.y - calfL.y) * 1.05, dir: V(0, -1, -.25), frame: c3, hang: true, flutter: 1, inertia: .75, half: capeHalf, stiff: 3 });
  else if (el === 'water') sheets.cloth2.push({ pins: backRow([.19, .12, .04, -.04, -.12]), rows: 12, len: (chest.y - calfL.y) * .95, dir: V(-.2, -1, -.2), frame: c3, hang: true, flutter: .3, inertia: .65, half: capeHalf, stiff: 5 });
  else if (el === 'earth') sheets.sash.push({ pins: backRow([.18, .12, .04, -.04]), rows: 11, len: (chest.y - pel.y) * 1.5, dir: V(-.25, -1, -.15), frame: c3, hang: true, flutter: .25, inertia: .6, half: capeHalf, stiff: 5 });
  else sheets.sash.push({ pins: backRow([-.19, -.1, 0, .1, .19]), rows: 12, len: (chest.y - pel.y) * (el === 'storm' || el === 'shade' ? 1.9 : 1.45), dir: V(0, -1, -.2), frame: c3, hang: true, flutter: .4, inertia: .7, half: capeHalf, stiff: 2.5 });   // the kings' capes reach the knees
  // Vayu's streamer: a long narrow white banner from the left shoulder, the first thing the wind takes
  if (el === 'wind') sheets.cloth2.push({ pins: [.15, .19, .23].map((x) => ({ bone: bone('clavicle_l'), p: shTop(x) })), rows: 16, len: (chest.y - calfL.y) * 1.25, dir: V(.15, -1, -.45), frame: c3, hang: true, flutter: 1, inertia: .85, half: capeHalf, stiff: 1.5 });
  const cloths = [makeCloth({ root, mat: sash, sim: !low, bodies, panels: sheets.sash }), makeCloth({ root, mat: cloth2, sim: !low, bodies, panels: sheets.cloth2 })];
  for (const c of cloths) made.push(c.mesh);

  // ======== LIVING ELEMENT PARTS: flames, droplets, wisps, leaves and glints (one Points object), Bhumi's stones.
  // The same Points object also carries the wrath parts (the deva's sign, below): it draws only the first `n` points, so at
  // rest it is exactly the everyday set and wrath adds no draw call for it.
  let pts = null, stones = null; const NP0 = 96, NP = NP0 + 128, NSTONE = 9;
  if (!low) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3).setUsage(THREE.DynamicDrawUsage));
    for (const [n, k] of [['aSize', 1], ['aKind', 1], ['aRot', 1], ['aCol', 4], ['aDir', 3]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(NP * k), k).setUsage(THREE.DynamicDrawUsage));
    const pm = new THREE.ShaderMaterial({ vertexShader: PTS_VS, fragmentShader: PTS_FS, uniforms: { uH: { value: 800 } }, transparent: true, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    pts = new THREE.Points(g, pm); pts.frustumCulled = false; pts.renderOrder = 3; root.add(pts); made.push(pts);
    const _s = new THREE.Vector2(); pts.onBeforeRender = (r) => { const t = r.getRenderTarget(); pm.uniforms.uH.value = t ? t.height : r.getDrawingBufferSize(_s).y; };
    if (el === 'earth') { stones = new THREE.InstancedMesh(rockG(), new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: .9, flatShading: true, emissive: 0x3a2008, emissiveIntensity: .3 }), NSTONE); stones.count = 5; stones.frustumCulled = false; stones.castShadow = false; root.add(stones); made.push(stones); }
  }
  const CAST = /charge|channel|throw|raise|slam|stomp|palm|spin|sweep|thrust|ram|surf|leap|ult|cast|shape|special/;
  let t = 0, boost = 0;
  const _p = new THREE.Vector3(), _c = new THREE.Vector3(), _inv = new THREE.Matrix4(), _o = new THREE.Object3D(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3(), _g = new THREE.Vector3(), _h = new THREE.Vector3();
  const hsh = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };

  // ======== WRATH: the look of the deva's rage. setRage(k) 0..1 (called every frame by fighter.js, eased inside).
  // Always (every tier): the halo grows by half and burns brighter. Not on the low tier (no cloth sim, no particles there):
  // gold and gems glow, cloth lifts in an updraft, a second great mandala turns behind the deva, and the deva's sign
  // appears: Agni a crown of living flame and flame along the shoulders; Varuna two makaras of water circling the waist and
  // shoulders; Bhumi stones orbiting and flowering vines climbing the arms; Vayu long ribbons of wind and drifting feathers;
  // Indra arcs crawling over the armour and small storm clouds at the feet; Yama dark flame at the shoulders, the shadow of
  // his horns grown and crimson light in the crown. Cost while raging: the mandala (one quad, one draw call), a strip mesh
  // of ribbons (one draw call; Varuna, Bhumi, Vayu and Indra only) and up to 128 more points in the Points object above
  // (no draw call). At k = 0 the mandala and the strip mesh are hidden, so nothing extra is drawn.
  const WC = { fire: [1, .45, .08], water: [.35, .85, 1], earth: [.5, .9, .3], wind: [.8, 1, .95], storm: [.75, .85, 1], shade: [.6, .2, 1] }[el] || [1, .85, .4];
  const AN = {};                                       // world positions of the body points the wrath parts hang on, refreshed by anchors()
  for (const k of ['pel', 'sp1', 'chest', 'neck', 'head', 'crown', 'uaL', 'uaR', 'laL', 'laR', 'haL', 'haR', 'thL', 'thR', 'cfL', 'cfR', 'ftL', 'ftR']) AN[k] = V(0, 0, 0);
  AN.fw = V(0, 0, 1);
  const crownLoc = bone('Head').worldToLocal(V(0, yT + (el === 'storm' ? .3 : el === 'shade' ? .2 : .11) * s, hcz));
  const BN = { pel: 'pelvis', sp1: 'spine_01', chest: 'spine_03', neck: 'neck_01', head: 'Head', uaL: 'upperarm_l', uaR: 'upperarm_r', laL: 'lowerarm_l', laR: 'lowerarm_r', haL: 'hand_l', haR: 'hand_r', thL: 'thigh_l', thR: 'thigh_r', cfL: 'calf_l', cfR: 'calf_r', ftL: 'foot_l', ftR: 'foot_r' };
  const BB = Object.entries(BN).map(([k, n]) => [AN[k], bone(n)]);
  let sc = 1;
  function anchors() {
    sc = _p.setFromMatrixColumn(root.matrixWorld, 1).length();
    for (const [v, b] of BB) b.getWorldPosition(v);
    bone('Head').localToWorld(AN.crown.copy(crownLoc)); AN.fw.set(0, 0, 1).transformDirection(root.matrixWorld);
  }
  const rbRad = el === 'earth' && !low ? [limb('upperarm_l', 'lowerarm_l', .5, .02).m, limb('lowerarm_l', 'hand_l', .5, .02).m] : [.045, .035];   // the arm's own radius, for the vines

  // the great mandala behind the deva (and fading when seen from behind, so the player's own view stays clear)
  let mand = null, rb = null, rbCamOn = false; const rbCam = new THREE.Vector3();
  if (!low) {
    const top = skull, R = Math.max(1.15, top * .78), cy = top * .52;
    mand = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), new THREE.ShaderMaterial({ vertexShader: HALO_VS, fragmentShader: MAND_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uT: TIME, uOp: { value: 0 }, uV: { value: 1 }, uC: { value: new THREE.Color(look.halo) }, uK: { value: kit.halo } } }));
    mand.position.set(0, cy, Math.min(backZ - .12, chest.z - .3)).applyMatrix4(rootInv); mand.renderOrder = 1; mand.frustumCulled = false; mand.visible = false; root.add(mand); made.push(mand);
    const _n = new THREE.Vector3(), _w = new THREE.Vector3(), _cp = new THREE.Vector3();
    mand.onBeforeRender = (r, sce, cam) => { mand.getWorldDirection(_n); mand.getWorldPosition(_w); cam.getWorldPosition(_cp); const dist = _cp.sub(_w).length(), d = _n.dot(_cp.normalize()), back = dist < 7 ? .06 : .34; mand.material.uniforms.uV.value = back + (1 - back) * smooth(-.35, .35, d); };      // close behind = the player's own play camera: keep the field visible
    // the ribbon strips: [strips, points per strip, solid?, shimmer, shimmer frequency]
    const RBS = { water: [2, 26, 0, .7, 26], earth: [2, 24, 1, 0, 1], wind: [5, 26, 0, .35, 18], storm: [9, 9, 0, 0, 1] }[el];
    if (RBS) {
      const [nS, nP, dk, shim, fr] = RBS, nv = nS * nP * 2, pos = new Float32Array(nv * 3), col = new Float32Array(nv * 4), uv = new Float32Array(nv * 2), idx = [];
      for (let i = 0; i < nS; i++) for (let j = 0; j < nP; j++) { const a = (i * nP + j) * 2; uv.set([j / (nP - 1), 0, j / (nP - 1), 1], a * 2); if (j < nP - 1) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
      const mat = new THREE.ShaderMaterial({ vertexShader: RIB_VS, fragmentShader: RIB_FS, uniforms: { uT: TIME, uDk: { value: dk }, uShim: { value: shim }, uFreq: { value: fr } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; root.add(mesh); made.push(mesh);
      mesh.onBeforeRender = (r, sce, cam) => { rbCam.setFromMatrixPosition(cam.matrixWorld); rbCamOn = true; };      // the viewer, for the near-half fade below (one frame late)
      rb = { mesh, mat, nS, nP, pos, col,
        // strip i, point j: centre p (world), unit width direction w (world), half width hw (metres), colour and alpha
        put(i, j, p, w, hw, r, g_, b, a) {
          const k = (i * nP + j) * 2;
          for (let e = 0; e < 2; e++) { _g.copy(p).addScaledVector(w, e ? -hw : hw).applyMatrix4(_inv); pos[(k + e) * 3] = _g.x; pos[(k + e) * 3 + 1] = _g.y; pos[(k + e) * 3 + 2] = _g.z; col[(k + e) * 4] = r; col[(k + e) * 4 + 1] = g_; col[(k + e) * 4 + 2] = b; col[(k + e) * 4 + 3] = a; }
        },
        off(i) { for (let j = 0; j < nP * 2; j++) col[(i * nP * 2 + j) * 4 + 3] = 0; },
        flush() { g.attributes.position.needsUpdate = true; g.attributes.aCol.needsUpdate = true; } };
    }
  }

  // ---- the ribbons of each deva (positions in world metres: offsets are written times `sc`, the root's scale)
  const MKS = [{ R: .46, L: 1.55, w: 1.2, ph: 0 }, { R: .4, L: 1.3, w: -.95, ph: 2.1 }];     // Varuna's two makaras: the waist and the shoulders
  const mkPos = (i, u, out, rad) => {                  // u 0 = head, 1 = tail; rad (optional) gets the outward direction
    const m = MKS[i], dir = m.w > 0 ? 1 : -1, span = m.L / m.R, ang = t * m.w + m.ph - dir * u * span, cx = i ? AN.chest.x : AN.pel.x, cz = i ? AN.chest.z : AN.pel.z, cy = i ? AN.chest.y + .1 * sc : AN.pel.y + .06 * sc;
    const Rr = (m.R + .05 * Math.sin(u * 5 + t * 3 + i)) * sc, c = Math.cos(ang), sn = Math.sin(ang);
    if (rad) rad.set(c, 0, sn);
    return out.set(cx + c * Rr, cy + (.08 * Math.sin(u * 7 - t * 5 + i) + .05 * Math.sin(t * 1.3 + i * 2)) * sc, cz + sn * Rr);
  };
  const VN = Array.from({ length: 12 }, () => ({ p: V(0, 0, 0), up: 0, ty: 0 })); let nVN = 0;      // Bhumi's vine nodes, for the flowers and leaves
  const AH = []; let nAH = 0;                                                                            // Indra's arc heads, for the small bolts
  const IPATH = [['chest', 'uaL', 'laL', 'haL'], ['chest', 'uaR', 'laR', 'haR'], ['pel', 'thL', 'cfL', 'ftL'], ['pel', 'thR', 'cfR', 'ftR'], ['pel', 'sp1', 'chest', 'neck']].map((a) => a.map((k) => AN[k]));
  // r6 final: a ribbon passing between the deva's body and the viewer lies over his face, cloth and armour (Varuna's makaras crossed
  // his chest as a white-blue band, Vayu's ribbons veiled him): 1 behind or beside him as the eye sees him, down to .3 in front
  let ncx = 0, ncz = 0;
  const nearFade = (p) => { if (!rbCamOn) return 1; const ox = p.x - AN.chest.x, oz = p.z - AN.chest.z, ol = Math.hypot(ox, oz) || 1; return 1 - .7 * smooth(-.15, .55, (ox * ncx + oz * ncz) / ol); };
  function ribbons(K) {
    if (!rb) return;
    const { nS, nP } = rb, up = _d.set(0, 1, 0);
    if (rbCamOn) { ncx = rbCam.x - AN.chest.x; ncz = rbCam.z - AN.chest.z; const l = Math.hypot(ncx, ncz) || 1; ncx /= l; ncz /= l; }
    if (el === 'water') {
      for (let i = 0; i < 2; i++) for (let j = 0; j < nP; j++) {
        const u = j / (nP - 1), rad = _e; mkPos(i, u, _p, rad);
        const ph = .4 + .35 * Math.sin(u * 4 + t * 1.5 + i), w = _f.copy(up).multiplyScalar(Math.cos(ph)).addScaledVector(rad, Math.sin(ph)).normalize();
        const hw = ((.09 * (1 - smooth(.15, 1, u) * .8)) + smooth(.86, 1, u) * .09 + .025 * smooth(0, .08, u)) * sc * K;      // a thick head, a slim body, a fan of a tail
        const a = K * (.95 - .3 * u) * smooth(0, .05, u), g = .8 + .25 * Math.pow(Math.sin(u * 14 - t * 5) * .5 + .5, 2);
        rb.put(i, j, _p, w, hw, .32 * g, .72 * g, 1.05 * g, a * nearFade(_p));      // water-blue, not white where it passes in front of him
      }
    } else if (el === 'earth') {
      nVN = 0; const g = smooth(.05, .95, K);
      for (let side = 0; side < 2; side++) {
        const ua = side ? AN.uaR : AN.uaL, la = side ? AN.laR : AN.laL, ha = side ? AN.haR : AN.haL, L2 = la.distanceTo(ha), L1 = ua.distanceTo(la), tot = L1 + L2, sg = side ? -1 : 1;
        for (let j = 0; j < nP; j++) {
          const f = j / (nP - 1), D = f * g * tot * 1.04, onL = D <= L2, T = _d.copy(onL ? la : ua).sub(onL ? ha : la).normalize();
          _p.copy(onL ? ha : la).addScaledVector(T, onL ? D : D - L2);
          if (D > tot) _p.copy(ua).addScaledVector(T, D - tot);
          const U = _e.copy(AN.fw).addScaledVector(T, -AN.fw.dot(T)).normalize(), Wd = _f.crossVectors(T, U), th = sg * (3.2 * TAU * D / tot) + .6, rr = (rbRad[onL ? 1 : 0] + .012) * sc;
          const rad = U.multiplyScalar(Math.cos(th)).addScaledVector(Wd, Math.sin(th));
          _p.addScaledVector(rad, rr); const w = _h.crossVectors(rad, T).normalize();
          const a = g > .001 ? .95 * Math.min(1, (nP - 1 - j) / 3 + .25) * smooth(0, .15, g) : 0, tip = j / (nP - 1);
          rb.put(side, j, _p, w, (.018 + .006 * Math.sin(j * 1.7)) * sc, .2 + .15 * tip, .55 + .25 * tip, .09 + .06 * tip, a);
          if (j % 4 === 3 && j && nVN < VN.length && g * (j / (nP - 1)) > .03) { const v = VN[nVN++]; v.p.copy(_p).addScaledVector(rad, .008 * sc); v.up = j % 8 === 3 ? 1 : 0; v.ty = j; }
        }
      }
    } else if (el === 'wind') {
      for (let i = 0; i < nS; i++) for (let j = 0; j < nP; j++) {
        const u = j / (nP - 1), ah = t * (1.0 + .15 * i) + i / nS * TAU, ang = ah - u * (2.2 + .35 * i), R = (.36 + .6 * u + .05 * Math.sin(u * 8 + i)) * sc * (.8 + .2 * K);
        const cy = AN.pel.y + ((i - 2) * .17 + .55 + .22 * Math.sin(t * 1.3 + i * 1.9) + u * (.55 + .25 * (i % 2 ? 1 : -1))) * sc, c = Math.cos(ang), sn = Math.sin(ang);
        _p.set(AN.chest.x + c * R, cy, AN.chest.z + sn * R); _e.set(c, 0, sn);
        const ph = 1.1 + .7 * Math.sin(u * 6 + t * 2 + i), w = _f.copy(up).multiplyScalar(Math.cos(ph)).addScaledVector(_e, Math.sin(ph)).normalize();
        const hw = .075 * sc * K * Math.pow(1 - u, .7) * smooth(0, .08, u), a = K * (.2 + .7 * Math.pow(1 - u, 1.3)) * smooth(0, .06, u);
        rb.put(i, j, _p, w, hw, .78, 1, .96, a * .8 * nearFade(_p));
      }
    } else if (el === 'storm') {
      nAH = 0; const per = [0, 1, 2, 3, 4];
      for (let a = 0; a < nS; a++) {
        const path = IPATH[per[a % 5]], len = .26 + .12 * hsh(a), u0 = ((a * .3819 + t * (.3 + .25 * hsh(a + 7))) % 1) * (1 - len), vis = hsh(Math.floor(t * 6) + a * 3.1) > .22 ? 1 : 0, seed = Math.floor(t * 16) * 1.7 + a * 13.1, flick = .55 + .45 * hsh(Math.floor(t * 30) + a);
        const torso = a % 5 === 4, nn = path.length - 1;
        for (let j = 0; j < nP; j++) {
          const u = u0 + len * j / (nP - 1), f = Math.min(nn - 1e-4, u * nn), i0 = Math.floor(f);
          _p.lerpVectors(path[i0], path[i0 + 1], f - i0); const T = _d.copy(path[i0 + 1]).sub(path[i0]).normalize();
          if (torso) _e.copy(AN.fw); else { _e.set(_p.x - AN.chest.x, 0, _p.z - AN.chest.z); if (_e.lengthSq() < 1e-4) _e.copy(AN.fw); _e.normalize(); }
          const w = _f.crossVectors(T, _e).normalize(), zig = (hsh(seed + j * 7.7) - .5) * .1 * sc * Math.sin(Math.PI * j / (nP - 1));
          _p.addScaledVector(_e, (torso ? .075 : .06) * sc).addScaledVector(w, zig);
          rb.put(a, j, _p, w, .012 * sc, .7, .82, 1, vis * K * flick * smooth(0, .15, j / (nP - 1)) * (j === nP - 1 ? .5 : 1));
          if (j === nP - 1 && vis) { (AH[nAH] ??= V(0, 0, 0)).copy(_p); nAH++; }
        }
      }
    }
    rb.flush();
  }

  // ---- the extra points of wrath, called from living() with its put(): (position, size, kind, rotation, r, g, b, alpha, direction)
  function rageParts(put, K) {
    const up = _d.set(0, 1, 0), S = s * K;
    if (el === 'fire') {
      // a crown of living flame above the mukut, its middle tongues tallest, and embers lifting off it
      for (let i = 0; i < 11; i++) {
        const a = i / 11 * TAU + t * .5, mid = i % 2 ? 1 : .5, fl = .82 + .2 * Math.sin(t * 17 + i * 2.3) + .1 * Math.sin(t * 29 + i);
        // r6: the tongues sat low enough to lie over the forehead and eyes (head mean 80 -> 102 from them alone): raised a hand, a little fainter
        put(_p.set(AN.crown.x + Math.cos(a) * .07 * s * sc * (1.2 - .35 * mid), AN.crown.y + (.13 + .16 * mid) * S * sc, AN.crown.z + Math.sin(a) * .07 * s * sc * (1.2 - .35 * mid)), (.22 + .14 * mid) * S * fl, 0, Math.sin(t * 5 + i) * .22, 1, .34 + .3 * mid, .05, .55);
      }
      put(_p.set(AN.crown.x, AN.crown.y + .32 * S * sc, AN.crown.z), .5 * S * (.85 + .15 * Math.sin(t * 13)), 0, Math.sin(t * 4) * .1, 1, .5, .08, .5);      // the stacked crown tongues stay flame-coloured, not a white blob
      for (let i = 0; i < 8; i++) { const u = (t * .7 + i * .13) % 1; put(_p.set(AN.crown.x + Math.sin(t * 2 + i * 2.2) * .06 * sc * (1 + u), AN.crown.y + (.08 + u * .55) * sc, AN.crown.z + Math.cos(t * 1.7 + i) * .06 * sc * (1 + u)), .03 * K * (1 - u) * s, 1, 0, 1, .55, .12, .95 * (1 - u)); }
      for (let sd = 0; sd < 2; sd++) for (let j = 0; j < 5; j++) {          // flame along each shoulder, from the neck out to the arm
        const u = (j + .4) / 5, fl = .8 + .2 * Math.sin(t * 15 + j * 3.1 + sd * 5) + .1 * Math.sin(t * 27 + j);
        _p.lerpVectors(AN.neck, sd ? AN.uaR : AN.uaL, u * 1.08); _p.y += (.13 + .035 * j) * sc;
        put(_p, (.3 + .07 * (1 - Math.abs(u - .5) * 2)) * S * fl, 0, Math.sin(t * 6 + j + sd) * .2, 1, .36, .06, .92);
        const e = (t * .8 + j * .21 + sd * .5) % 1; put(_p.set(_p.x + Math.sin(t * 3 + j) * .03 * sc, _p.y + (.1 + e * .5) * sc, _p.z + Math.cos(t * 2.3 + j) * .03 * sc), .022 * K * (1 - e) * s, 1, 0, 1, .5, .1, .9 * (1 - e));
      }
    } else if (el === 'water') {
      for (let i = 0; i < 2; i++) {
        mkPos(i, 0, _p, null); _c.copy(_p); mkPos(i, .06, _e, null); _f.copy(_c).sub(_e).normalize();
        put(_p.copy(_c).addScaledVector(_f, .05 * sc), .5 * K * s, 6, 0, .55, .95, 1, .95 * K * nearFade(_c), _f);      // r6 final: the makara's head fades in front of him too
        for (let j = 0; j < 5; j++) { const u = (t * .8 + j * .37 + i * .2) % 1; mkPos(i, (j + 1) / 6 * .92, _p, null); put(_p.set(_p.x, _p.y - u * .24 * sc, _p.z), .02 * K * s * (1 - u * .4), 1, 0, .5, .9, 1, .85 * (1 - u) * K); }
      }
      for (let i = 0; i < 8; i++) { const u = (t * .3 + i / 8) % 1, a = i * 1.9 + t * .5; put(_p.set(AN.chest.x + Math.cos(a) * .5 * sc, AN.pel.y + (.1 + u * 1.1) * sc, AN.chest.z + Math.sin(a) * .5 * sc), .016 * K * s, 1, 0, .8, 1, 1, .6 * Math.sin(u * Math.PI) * K); }
    } else if (el === 'earth') {
      for (let i = 0; i < nVN; i++) {
        const v = VN[i], r = hsh(i * 3.3);
        if (v.up) put(v.p, (.05 + .02 * r) * K * s, 7, t * .3 + i, 1, .5 + .4 * r, .66 + .2 * r, .95);
        else put(v.p, .045 * K * s, 3, i * 1.3 + Math.sin(t * 2 + i) * .3, .3, .8, .22, .9);
      }
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + t * .6; put(_p.set(AN.pel.x + Math.cos(a) * .55 * sc, Math.min(AN.ftL.y, AN.ftR.y) + .05 * sc, AN.pel.z + Math.sin(a) * .55 * sc), .17 * K * s, 2, 0, .62, .5, .32, .4 * K); }   // dust lifting round her feet
      for (let i = 0; i < 6; i++) { const u = (t * .35 + i / 6) % 1, a = i * 2.4 + t * .4; put(_p.set(AN.chest.x + Math.cos(a) * (.3 + .2 * u) * sc, AN.pel.y + (.05 + u * 1.5) * sc, AN.chest.z + Math.sin(a) * (.3 + .2 * u) * sc), .02 * K * s, 1, 0, 1, .85, .35, .8 * Math.sin(u * Math.PI)); }
    } else if (el === 'wind') {
      for (let i = 0; i < 12; i++) {                   // feathers drifting round him, turning as they go
        const a = i / 12 * TAU + t * (.7 + .5 * hsh(i)) + hsh(i + 3) * 3, R = (.5 + .45 * hsh(i + 9)) * sc * (1 + .2 * K), u = (t * .12 + i * .31) % 1;
        put(_p.set(AN.chest.x + Math.cos(a) * R, AN.pel.y + (1.5 - u * 1.7) * sc + Math.sin(t * 1.3 + i) * .08 * sc, AN.chest.z + Math.sin(a) * R), .13 * K * s, 8, t * (1 + hsh(i)) + i, .92, 1, .97, .85 * K * Math.sin(u * Math.PI));
      }
    } else if (el === 'storm') {
      for (let i = 0; i < nAH; i++) put(AH[i], .13 * K * s, 5, Math.floor(t * 9) * .37 + i, .8, .85, 1, .9);
      for (let sd = 0; sd < 2; sd++) for (let q = 0; q < 2; q++) {      // a small storm cloud under each foot, lit from inside now and then
        const ft = sd ? AN.ftR : AN.ftL, id = sd * 2 + q, on = hsh(Math.floor(t * 8) + id * 5.1) > .8 ? 1 : 0;
        put(_p.set(ft.x + (q ? .14 : -.1) * sc * Math.cos(t * .5 + id), ft.y + (.04 + .02 * q) * sc, ft.z + (q ? -.08 : .1) * sc * Math.sin(t * .5 + id)), (.3 + .06 * q) * K * s, 11, Math.sin(id) * .3, on * .5, on * .62, on * 1, .9 * K);
        if (on) put(_p.set(ft.x, ft.y + .02 * sc, ft.z), .22 * K * s, 5, id * 2.1, .8, .85, 1, .8);
      }
    } else if (el === 'shade') {
      // dark flame along the shoulders, a crimson edge on it; the shadow of the horns grown behind the head; crimson light in the crown
      for (let sd = 0; sd < 2; sd++) for (let j = 0; j < 5; j++) {
        const u = (j + .4) / 5, fl = .8 + .2 * Math.sin(t * 9 + j * 3.1 + sd * 5);
        _p.lerpVectors(AN.neck, sd ? AN.uaR : AN.uaL, u * 1.08); _p.y += (.14 + .04 * j) * sc;
        put(_p, (.3 + .07 * (1 - Math.abs(u - .5) * 2)) * S * fl, 9, Math.sin(t * 4 + j + sd) * .18, .95, .12, .3, .95);
      }
      put(_p.copy(AN.head).addScaledVector(AN.fw, -.07 * sc).addScaledVector(up, .12 * sc), .85 * S, 10, 0, .5, .1, .28, .8);
      const pul = .7 + .3 * Math.sin(t * 3);
      put(_p.copy(AN.crown).addScaledVector(up, -.02 * sc), .3 * S * pul, 1, 0, 1, .12, .22, .9);
      for (let i = 0; i < 6; i++) { const u = (t * .45 + i / 6) % 1; put(_p.set(AN.crown.x + Math.sin(i * 2.1 + t) * .07 * sc, AN.crown.y + u * .4 * sc, AN.crown.z + Math.cos(i * 1.7 + t) * .07 * sc), .024 * S * (1 - u), 1, 0, 1, .15, .3, .9 * Math.sin(u * Math.PI)); }
      for (let i = 0; i < 8; i++) { const u = (t * .22 + i / 8) % 1, a = i * 2.2 + u * 2; put(_p.set(AN.chest.x + Math.cos(a) * (.3 + .2 * u) * sc, AN.pel.y + (.2 + u * 1.2) * sc, AN.chest.z + Math.sin(a) * (.3 + .2 * u) * sc), .03 * K * s, 9, 0, .5, .12, 1, .9 * Math.sin(u * Math.PI)); }
    }
  }

  const GLINT = { fire: [1, .8, .5], water: [.8, .95, 1], earth: [.8, 1, .6], wind: [.9, 1, 1], storm: [.85, .9, 1], shade: [1, .6, .7] }[el] || [1, .9, .6];
  function living(dt) {
    const g = pts.geometry, A = g.attributes, pos = A.position.array, size = A.aSize.array, kind = A.aKind.array, rot = A.aRot.array, col = A.aCol.array, dir = A.aDir.array;
    let n = 0;
    const put = (p, sz, kd, r, cr, cg, cb, a, d) => {
      if (n >= NP) return; _p.copy(p).applyMatrix4(_inv); pos[n * 3] = _p.x; pos[n * 3 + 1] = _p.y; pos[n * 3 + 2] = _p.z; size[n] = sz * sc; kind[n] = kd; rot[n] = r; col[n * 4] = cr; col[n * 4 + 1] = cg; col[n * 4 + 2] = cb; col[n * 4 + 3] = a;
      if (d) { _p.copy(d).transformDirection(_inv); dir[n * 3] = _p.x; dir[n * 3 + 1] = _p.y; dir[n * 3 + 2] = _p.z; }
      n++;
    };
    const B = 1 + (boost + rk * .6) * .8;
    for (const e of emitters) {
      _c.copy(e.local); e.bone.localToWorld(_c); const ph = t + e.seed * 9;
      if (e.kind === 'flame') {
        const fl = .8 + .2 * Math.sin(ph * 17) + .1 * Math.sin(ph * 31);
        put(_c, .055 * e.k * fl * B * s, 0, Math.sin(ph * 5) * .15, 1, .42, .08, .9);
        const u = (t * (1.1 + e.seed) + e.seed) % 1; _p.copy(_c).add(_o.position.set(Math.sin(ph * 3) * .015, u * .14 * B * sc, Math.cos(ph * 2) * .015));
        put(_p, .014 * (1 - u) * B, 1, 0, 1, .55, .15, 1 - u);
      } else if (e.kind === 'glint') put(_c, .05 * e.k * Math.pow(Math.max(0, Math.sin(ph * 2.3)), 10) * B, 1, ph, .8, 1, .7, 1);
      else if (e.kind === 'wisp') { const u = (t * .8 + e.seed) % 1; _p.copy(_c).add(_o.position.set(0, u * .05 * sc, -u * .12 * sc)); put(_p, .07 * (1 - u) * B, 2, .5, .85, 1, .95, .35 * (1 - u)); }
      else if (e.kind === 'spark') {                 // Indra: a white-gold glint that now and then cracks into a small bolt
        if (e.prop && HIDE.value) continue;
        put(_c, .03 * e.k * (.6 + .4 * Math.sin(ph * 23)) * B, 1, ph, 1, .92, .6, .8);
        const fl = Math.sin(ph * 1.7) * Math.sin(ph * 4.3); if (fl > .55 - boost * .5 - rk * .3) put(_p.copy(_c).add(_o.position.set(0, .04 * e.k * sc, 0)), .11 * e.k * B, 5, Math.floor(ph * 9) * .37, .8, .8, 1, .9);
      } else if (e.kind === 'ash') {                 // Yama: cold violet and crimson motes rising slowly off him
        if (e.prop && HIDE.value) continue;
        for (let j = 0; j < 2; j++) { const u = (t * .35 + e.seed + j * .5) % 1; _p.copy(_c).add(_o.position.set(Math.sin(ph * 1.3 + j * 3) * .03 * (1 + u) * sc, u * .22 * sc, Math.cos(ph * .9 + j) * .03 * (1 + u) * sc)); put(_p, .022 * e.k * (1 - u * .5) * B, 1, 0, j ? .75 : .5, j ? .12 : .25, j ? .3 : 1, .7 * Math.sin(u * Math.PI)); }
      } else if (e.kind === 'drop') { const u = (t * .5 + e.seed) % 1; _p.copy(_c).add(_o.position.set(Math.sin(ph) * .03 * sc, -u * .25 * sc, Math.cos(ph) * .03 * sc)); put(_p, .018 * B, 1, 0, .5, .9, 1, .8 * (1 - u)); }
    }
    _c.copy(AN.chest); const yaw = t, cy = _c.y;
    if (el === 'water') for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + t * (.35 + boost * .6) * (i % 2 ? 1 : -1), r = (.42 - boost * .1) * sc, y = .15 + Math.sin(t * .8 + i * 1.7) * .22; put(_p.set(_c.x + Math.cos(a) * r, cy + y * sc, _c.z + Math.sin(a) * r), (.014 + .008 * Math.sin(i)) * B, 1, 0, .45, .85, 1, .75); }
    if (el === 'wind') for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + t * (1.1 + boost * 1.5), r = (.48 + .08 * Math.sin(i * 3.1)) * sc, y = -.7 + i * .13 + Math.sin(t + i) * .05; put(_p.set(_c.x + Math.cos(a) * r, cy + y * sc, _c.z + Math.sin(a) * r), .16 * B, 2, Math.sin(a) * .4, .82, 1, .96, .1 + boost * .2); }
    if (el === 'storm') {                             // small storm clouds drifting round his knees, a bolt now and then between them
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + t * (.25 + boost * .8), r = (.42 + .06 * Math.sin(i * 2.3 + t * .4)) * sc, y = -.62 + .08 * Math.sin(t * .7 + i * 1.9); put(_p.set(_c.x + Math.cos(a) * r, cy + y * sc, _c.z + Math.sin(a) * r), (.2 + .04 * Math.sin(i * 1.7)) * B, 4, Math.sin(i) * .3, .62, .66, .8, .22 + boost * .15); }
      const k = Math.floor(t * 3), on = Math.sin(k * 12.9898) * 43758.5453 % 1; if (Math.abs(on) > .72 - boost * .3) { const a = (k % 6) / 6 * TAU + t * (.25 + boost * .8); put(_p.set(_c.x + Math.cos(a) * .4 * sc, cy - .5 * sc, _c.z + Math.sin(a) * .4 * sc), .28 * B, 5, k * .7, .78, .74, 1, .85); }
    }
    if (el === 'shade') for (let i = 0; i < 12; i++) {   // ash and dark motes drifting up round him from the ground
      const u = (t * .09 + i / 12) % 1, a = i * 2.4 + u * 1.5, r = (.3 + .12 * Math.sin(i * 1.3)) * sc;
      put(_p.set(_c.x + Math.cos(a) * r, cy + (-1.0 + u * 1.5) * sc, _c.z + Math.sin(a) * r), (.016 + .01 * (i % 3)) * B, 1, 0, i % 3 ? .42 : .7, i % 3 ? .2 : .1, i % 3 ? .9 : .22, .55 * Math.sin(u * Math.PI));
    }
    if (el === 'earth') {
      for (let i = 0; i < 7; i++) { const u = (t * .12 + i / 7) % 1, a = i * 2.1 + u * 4, r = .35 * sc; put(_p.set(_c.x + Math.cos(a) * r, cy + (.25 - u * 1.0) * sc, _c.z + Math.sin(a) * r), .045 * B, 3, a + u * 6, .3, .85, .3, .8 * Math.sin(u * Math.PI)); }
      if (stones) {
        const cnt = 5 + Math.round((NSTONE - 5) * rk); stones.count = cnt;
        for (let i = 0; i < cnt; i++) { const a = i / cnt * TAU + t * (.3 + boost + rk * 1.1), r = (.4 + .05 * Math.sin(i * 2) + .2 * rk) * sc; _o.position.set(_c.x + Math.cos(a) * r, cy + (.05 + Math.sin(t * 1.3 + i * 2) * .06 + rk * (.08 * Math.sin(t * 2 + i * 1.3)) - boost * .2 * (i % 2)) * sc, _c.z + Math.sin(a) * r).applyMatrix4(_inv); _o.rotation.set(t * .5 + i, t * .7 + i * 2, 0); _o.scale.setScalar((.022 + .008 * (i % 3)) * (1 + boost * .3 + rk * .9)); _o.updateMatrix(); stones.setMatrixAt(i, _o.matrix); }
        stones.instanceMatrix.needsUpdate = true; stones.material.emissiveIntensity = .3 + .6 * rk;
      }
    }
    // every deva: a few slow glints on the gold (the chest medallion, the crown, the armlets, the hands), each on its own rhythm
    { const sp = [[AN.chest, .13, .04], [AN.crown, 0, 0], [AN.uaL, 0, .03], [AN.uaR, 0, .03], [AN.haL, 0, 0], [AN.haR, 0, 0]];
      for (let i = 0; i < sp.length; i++) { const [a, f, u] = sp[i], gl = Math.pow(Math.max(0, Math.sin(t * 1.7 + i * 2.3 + hsh(i) * 6)), 16); if (gl < .05) continue; _p.copy(a).addScaledVector(AN.fw, f * sc); _p.y += u * sc; put(_p, .06 * gl * B * s, 1, t + i, GLINT[0], GLINT[1], GLINT[2], gl); } }
    // and each deva's own little extra, still on the everyday tier
    if (el === 'fire') for (let i = 0; i < 6; i++) { const u = (t * .35 + i / 6) % 1; _p.lerpVectors(AN.uaL, AN.uaR, i / 5); put(_p.set(_p.x + Math.sin(t * 1.5 + i) * .05 * sc - AN.fw.x * .08 * sc, _p.y + (.05 + u * .55) * sc, _p.z - AN.fw.z * .08 * sc), .016 * (1 - u) * B, 1, 0, 1, .5, .12, .8 * Math.sin(u * Math.PI)); }
    else if (el === 'water') for (let i = 0; i < 5; i++) { const u = (t * .2 + i / 5) % 1, a = i * 2.5 + t * .3; put(_p.set(_c.x + Math.cos(a) * .3 * sc, AN.pel.y + (.05 + u * 1.2) * sc, _c.z + Math.sin(a) * .3 * sc), .014 * B, 1, 0, .8, .95, 1, .6 * Math.sin(u * Math.PI)); }
    else if (el === 'earth') for (let i = 0; i < 6; i++) { const u = (t * .15 + i / 6) % 1, a = i * 1.9 + t * .3; put(_p.set(_c.x + Math.cos(a) * .35 * sc, AN.pel.y + (.1 + u * 1.3) * sc, _c.z + Math.sin(a) * .35 * sc), .012 * B, 1, 0, 1, .85, .35, .7 * Math.sin(u * Math.PI)); }
    else if (el === 'wind') for (let i = 0; i < 3; i++) { const a = i * 2.09 + t * .5, u = (t * .1 + i / 3) % 1; put(_p.set(_c.x + Math.cos(a) * .6 * sc, AN.pel.y + (1.2 - u * 1.1) * sc, _c.z + Math.sin(a) * .6 * sc), .08 * B, 8, t * .8 + i, .9, 1, .97, .6 * Math.sin(u * Math.PI)); }
    else if (el === 'storm') for (let i = 0; i < 4; i++) { const on = hsh(Math.floor(t * 10) + i * 4.3) > .55; if (on) { const a = [AN.uaL, AN.uaR, AN.haL, AN.haR][i]; put(_p.set(a.x + (hsh(t * 3 + i) - .5) * .1 * sc, a.y + (hsh(t * 5 + i) - .5) * .1 * sc, a.z), .03 * B, 1, 0, .8, .86, 1, .9); } }      // the rotation was missing: alpha came out undefined (NaN), a black speck
    else if (el === 'shade') for (let i = 0; i < 4; i++) { const u = (t * .25 + i / 4) % 1; _p.lerpVectors(AN.uaL, AN.uaR, i / 3); put(_p.set(_p.x - AN.fw.x * .06 * sc, _p.y + (.05 + u * .5) * sc, _p.z - AN.fw.z * .06 * sc), .018 * (1 - u * .5) * B, 1, 0, 1, .15, .25, .7 * Math.sin(u * Math.PI)); }
    if (rk > .004) rageParts(put, rk);
    g.setDrawRange(0, n);
    for (const k of ['position', 'aSize', 'aKind', 'aRot', 'aCol', 'aDir']) A[k].needsUpdate = true;
    void yaw;
  }

  // ---- wrath: the eased value k, and what it drives
  const haloS0 = halo.scale.clone(), haloU = halo.material.uniforms;
  const GLOW = { gold: gold.emissiveIntensity, alt: alt.emissiveIntensity, gem: gemMat.emissiveIntensity }, goldEm = gold.emissive.clone(), gemEm = gemMat.emissive.clone(), HOT = new THREE.Color(WC[0], WC[1], WC[2]);
  let rk = 0, rkT = 0, rkLast = -1;
  const api = {
    made, gemMat, sash, cloth2, halo, prop,
    // wrath 0..1: the target; the look eases toward it. snap = true jumps (a tool or a respawn)
    setRage(k, snap) { rkT = clamp(+k || 0, 0, 1); if (snap) rk = rkT; },
    get rage() { return rk; },
    update(dt, st) {
      dt = Math.min(Math.max(dt || 0, 0), .1); t += dt; TIME.value = t;
      boost += ((st && CAST.test(st.act || '') ? 1 : 0) - boost) * (1 - Math.exp(-dt * 6));
      rk += (rkT - rk) * (1 - Math.exp(-dt * 4)); if (Math.abs(rk - rkT) < .003) rk = rkT;
      haloU.uT.value = t; haloU.uOp.value = halo.material.opacity * (1 + .15 * rk); haloU.uB.value = boost + rk * .5; haloU.uR.value = rk;
      halo.scale.copy(haloS0).multiplyScalar(1 + .35 * rk);
      if (rk !== rkLast) {                              // glow only when k moved: gold and gems burn brighter, tinted toward the deva's hot colour
        // r6: was + .5 / .4 / 1.2 (wrath clipped the armour to white), then + .3 / .25 / .6: measured, that still lifted the whole armour
        // (emissive follows the texture map) and flattened the engraving (Indra's head mean 94 -> 129); the gems carry the glow now
        gold.emissiveIntensity = GLOW.gold + .1 * rk; alt.emissiveIntensity = GLOW.alt + .08 * rk; gemMat.emissiveIntensity = GLOW.gem + .5 * rk;
        gold.emissive.copy(goldEm).lerp(HOT, .3 * rk); gemMat.emissive.copy(gemEm).lerp(HOT, .18 * rk);
        if (mand) mand.visible = rk > .004; if (rb) rb.mesh.visible = rk > .004;
        rkLast = rk;
      }
      // a far fighter's sheets ride the body as they last hung (they are drawn in its space); back near, cloth.js sees the
      // jump and settles them on the pose. Measured: the cloth was ~1.8 ms of every frame with six fighters (CPU profile)
      for (const c of cloths) { c.setLift(rk); if (!(st && st.far)) c.update(dt, st); }
      if (pts) {
        _inv.copy(root.matrixWorld).invert(); anchors();
        if (mand && rk > .004) { mand.material.uniforms.uOp.value = rk * .6; }
        if (rk > .004) ribbons(rk);
        living(dt);
      }
    },
    dispose() {
      for (const m of made) { if (m === halo) continue; if (m.geometry && m.geometry !== rockGeo) m.geometry.dispose(); }
      for (const c of cloths) c.dispose();
      for (const m of [gold, alt, extra, cord]) m.dispose(); halo.geometry.dispose(); if (pts) pts.material.dispose(); if (stones) stones.material.dispose(); if (mand) mand.material.dispose(); if (rb) rb.mat.dispose();
    },
  };
  root.userData.regalia = api;                          // tools and tests reach the adorn object through the character root
  return api;
}
