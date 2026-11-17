// FOURFOLD: the weapons' bodies, built in code (no assets), docs/ROUND8-WEAPONS.md. Each is a THREE.Group in metres with the GRIP at the origin
// and the shaft along +Y (fighter.js turns that onto the fist's grip axis). Geometries are built once and shared by every fighter; materials are
// shared per element colour, so a hundred weapons cost a handful of draw states. The weapon is drawn lit (not part of the skinned body).
const cache = new Map();      // `${id}` -> { geo: [{g, m, pos, rot}], len }
const matCache = new Map();

function mats(THREE, glow) {
  const key = glow >>> 0;
  let M = matCache.get(key); if (M) return M;
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  M = {
    // the scene is graded orange and the skin is saturated: a weapon must be brighter and cooler than that, so its steel, wood and gold carry their own light (emissive) and a low metalness
    // (a metal with no environment map to reflect renders dark). Only `glow` takes the deva's colour.
    steel: std(0xe4eaf4, .2, .32, { emissive: 0x7b8798, emissiveIntensity: .6 }), gold: std(0xffd45c, .3, .35, { emissive: 0x80591a, emissiveIntensity: .6 }), wood: std(0xc4955a, 0, .6, { emissive: 0x44301a, emissiveIntensity: .5 }),
    iron: std(0x98a2b2, .3, .4, { emissive: 0x383d48, emissiveIntensity: .55 }), rope: std(0xe8cc90, 0, .85, { emissive: 0x4f3f20, emissiveIntensity: .5 }),
    glow: new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.6, metalness: 0, roughness: .5 }),
  };
  matCache.set(key, M);
  return M;
}

// a flat blade outline extruded to thickness t, centred on the shaft: pts are [x, y] pairs going up the right side and back down the left
function flat(THREE, pts, t) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false }); g.translate(0, 0, -t / 2); return g;
}
const cyl = (THREE, r0, r1, y0, y1, seg = 10) => new THREE.CylinderGeometry(r1, r0, y1 - y0, seg).translate(0, (y0 + y1) / 2, 0);
const cone = (THREE, r, y0, y1, seg = 10) => new THREE.ConeGeometry(r, y1 - y0, seg).translate(0, (y0 + y1) / 2, 0);
const tube = (THREE, pts, r, seg = 24, rs = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))), seg, r, rs, false);

// ---- the eleven bodies. Each returns { parts: [[geometry, 'materialName', matrix?]], len } ----
const BUILD = {
  gada(THREE) {
    const p = [[cyl(THREE, .03, .032, -.2, .78), 'wood'], [cyl(THREE, .04, .04, -.22, -.16), 'gold'], [cyl(THREE, .04, .04, .1, .15), 'gold']];
    const head = new THREE.SphereGeometry(.17, 18, 14).scale(1, 1.15, 1).translate(0, .97, 0); p.push([head, 'iron']);
    for (const y of [.88, 1.02]) p.push([new THREE.TorusGeometry(.17, .022, 6, 20).rotateX(Math.PI / 2).translate(0, y + .02, 0), 'gold']);
    p.push([cone(THREE, .065, 1.1, 1.36), 'gold'], [new THREE.SphereGeometry(.035, 8, 6).translate(0, .78, 0), 'glow']);
    const Y = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)); p.push([cone(THREE, .036, 0, .12, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d)).translate(d.x * .18, .97, d.z * .18), 'steel']); }
    return { parts: p, len: 1.36 };
  },
  khanda(THREE) {
    // the straight double-edged sword: a broad blade with a fuller, a basket-hilt cross guard and a pommel
    const blade = flat(THREE, [[-.075, .17], [.075, .17], [.075, .8], [.105, .9], [.105, 1.04], [0, 1.14], [-.105, 1.04], [-.105, .9], [-.075, .8]], .03);
    return { parts: [[cyl(THREE, .024, .024, -.14, .13), 'wood'], [new THREE.SphereGeometry(.04, 10, 8).translate(0, -.17, 0), 'gold'], [new THREE.BoxGeometry(.3, .045, .06).translate(0, .15, 0), 'gold'],
      [new THREE.SphereGeometry(.035, 8, 6).translate(.15, .15, 0), 'gold'], [new THREE.SphereGeometry(.035, 8, 6).translate(-.15, .15, 0), 'gold'], [blade, 'steel'], [new THREE.BoxGeometry(.02, .7, .04).translate(0, .56, 0), 'glow']], len: 1.14 };
  },
  shamsher(THREE) {
    // a curved blade: the spine bends toward -Z (the cutting edge faces +Z), about 9 cm of sagitta over 0.85 m
    const n = 10, left = [], right = [];
    for (let i = 0; i <= n; i++) { const u = i / n, y = .16 + u * .84, bend = -.09 * u * u, w = .062 * (1 - .5 * u * u); left.push([-w + bend, y]); right.push([w + bend, y]); }
    right[n] = [-.09, 1.04];      // the point
    const pts = [...right, ...left.reverse()];
    const blade = flat(THREE, pts, .028);
    const guard = new THREE.TorusGeometry(.07, .012, 6, 14, Math.PI).rotateZ(Math.PI).translate(0, .15, .0);
    return { parts: [[cyl(THREE, .022, .022, -.12, .12), 'wood'], [new THREE.SphereGeometry(.036, 8, 6).translate(0, -.14, 0), 'gold'], [new THREE.BoxGeometry(.26, .034, .05).translate(0, .14, 0), 'gold'], [guard, 'gold'], [blade, 'steel'],
      [new THREE.BoxGeometry(.014, .6, .026).translate(-.02, .55, 0), 'glow']], len: 1.04 };
  },
  shakti(THREE) {
    // a broad leaf-shaped spearhead on a long shaft, a gold collar and a tassel of glow. The head is two blades crossed at right angles, so it reads as a
    // spearhead from behind and from the side alike (one flat blade seen edge-on, from the play camera, was a line on a stick)
    const leaf = [[0, 1.92], [.13, 1.62], [.115, 1.42], [.04, 1.31], [-.04, 1.31], [-.115, 1.42], [-.13, 1.62]];
    const head = flat(THREE, leaf, .024), head2 = flat(THREE, leaf.map(([x, y]) => [x * .7, y]), .024).rotateY(Math.PI / 2);
    return { parts: [[cyl(THREE, .03, .032, -.45, 1.3), 'wood'], [cyl(THREE, .046, .046, 1.24, 1.33), 'gold'], [head, 'steel'], [head2, 'steel'], [cone(THREE, .05, 1.14, 1.27), 'gold'], [new THREE.SphereGeometry(.045, 8, 6).translate(0, -.47, 0), 'gold'],
      [cone(THREE, .08, .98, 1.2, 6), 'glow'], [new THREE.BoxGeometry(.018, .42, .034).translate(0, 1.56, 0), 'glow'], [new THREE.BoxGeometry(.034, .3, .018).translate(0, 1.52, 0), 'glow']], len: 1.92 };
  },
  trishul(THREE) {
    const prong = (s) => tube(THREE, [[s * .03, 1.1, 0], [s * .14, 1.16, 0], [s * .18, 1.3, 0], [s * .13, 1.5, 0]], .02);
    return { parts: [[cyl(THREE, .026, .028, -.4, 1.1), 'wood'], [cyl(THREE, .042, .042, 1.04, 1.12), 'gold'], [prong(1), 'steel'], [prong(-1), 'steel'], [cone(THREE, .04, 1.1, 1.74), 'steel'], [cone(THREE, .03, 1.46, 1.62), 'gold'],
      [new THREE.TorusGeometry(.065, .014, 6, 14).translate(0, 1.0, 0), 'gold'], [new THREE.SphereGeometry(.04, 8, 6).translate(0, -.42, 0), 'gold']], len: 1.74 };
  },
  parashu(THREE) {
    const head = flat(THREE, [[.02, .6], [.16, .62], [.28, .7], [.36, .82], [.4, .96], [.37, 1.1], [.28, 1.2], [.16, 1.25], [.02, 1.22], [.02, 1.0], [.1, .96], [.02, .9]], .02);      // a bearded axe: a crescent edge, the beard hooked back to the shaft
    return { parts: [[cyl(THREE, .03, .032, -.22, 1.06), 'wood'], [cyl(THREE, .04, .04, -.24, -.18), 'gold'], [head, 'steel'], [cone(THREE, .04, 1.2, 1.3, 6), 'iron'], [cyl(THREE, .046, .046, .72, .79), 'gold'], [cyl(THREE, .046, .046, .96, 1.03), 'gold'],
      [cone(THREE, .03, 0, .22, 6).rotateZ(Math.PI / 2).translate(-.1, 1.0, 0), 'iron'],
      [new THREE.BoxGeometry(.012, .42, .03).translate(.385, .96, 0), 'glow']], len: 1.25 };
  },
  chakra(THREE) {
    // the disc stands in the plane of the shaft; the fist holds its lower rim
    const parts = [[new THREE.TorusGeometry(.3, .034, 8, 32).translate(0, .3, 0), 'steel'], [new THREE.TorusGeometry(.22, .014, 6, 28).translate(0, .3, 0), 'gold'], [new THREE.TorusGeometry(.14, .016, 6, 22).translate(0, .3, 0), 'glow']];
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; parts.push([cone(THREE, .026, 0, .1, 4).rotateZ(a - Math.PI / 2).translate(Math.cos(a) * .335, .3 + Math.sin(a) * .335, 0), 'steel']); }
    parts.push([cyl(THREE, .02, .02, -.04, .04), 'gold']);
    return { parts, len: .74 };
  },
  dhanush(THREE) {
    // a recurve bow standing along the shaft: a wrapped grip, limbs that bow toward +Z (the target) and flick back at the gold tips. The string is not a
    // part: buildWeapon adds it as two live segments from the tips to the nock, so fighter.js can pull it back to the drawing hand
    // each limb is one tube with a morph target: the same tube fully drawn (tips pulled back toward him and in), so fighter.js bends it with the draw
    const limb = (s) => {
      const g = tube(THREE, [[0, s * .05, .01], [0, s * .24, .07], [0, s * .44, .08], [0, s * .58, .03], [0, s * .66, -.03]], .03, 28, 7);
      const d = tube(THREE, [[0, s * .05, .01], [0, s * .23, .05], [0, s * .41, .01], [0, s * .53, -.08], [0, s * .58, -.17]], .03, 28, 7);
      g.morphAttributes.position = [d.attributes.position]; g.morphAttributes.normal = [d.attributes.normal]; return g;
    };
    const arrow = new THREE.CylinderGeometry(.009, .009, .8, 6).rotateX(Math.PI / 2).translate(0, .02, .34);      // its nock end at the string (z -.06), sliding back with it
    return { parts: [[cyl(THREE, .036, .036, -.1, .1), 'rope'], [limb(1), 'wood', 'limb'], [limb(-1), 'wood', 'limb'], [cyl(THREE, .04, .04, .08, .12), 'gold'], [cyl(THREE, .04, .04, -.12, -.08), 'gold'], [arrow, 'wood', 'arrow'],
      [cone(THREE, .024, 0, .08, 6).rotateX(Math.PI / 2).translate(0, .02, .74), 'steel', 'arrow'], [new THREE.SphereGeometry(.028, 8, 6).translate(0, 0, .03), 'glow']], len: .66, str: [[0, .66, -.03], [0, -.66, -.03], [0, 0, -.06], [0, .58, -.17], [0, -.58, -.17]] };
  },
  // a thrown arrow (the bow's shots and volleys, vfx.js): a shaft along +Y, the head at the top, three fletches at the bottom
  arrow(THREE) {
    const parts = [[cyl(THREE, .012, .012, -.5, .45, 6), 'wood'], [cone(THREE, .035, .45, .6, 6), 'steel'], [cyl(THREE, .016, .016, -.3, -.26, 6), 'gold']];
    for (let i = 0; i < 3; i++) parts.push([new THREE.BoxGeometry(.004, .16, .05).translate(0, -.42, .03).rotateY(i * Math.PI * 2 / 3), 'glow']);
    return { parts, len: .6 };
  },
  vajra(THREE) {
    // Indra's thunderbolt: a ribbed gold grip, and at each end four prongs that curve in to meet at a point; the glow runs up the middle spike
    const parts = [[cyl(THREE, .04, .04, -.14, .14), 'gold'], [new THREE.SphereGeometry(.065, 12, 8), 'gold'], [new THREE.TorusGeometry(.05, .012, 6, 14).rotateX(Math.PI / 2).translate(0, .1, 0), 'steel'], [new THREE.TorusGeometry(.05, .012, 6, 14).rotateX(Math.PI / 2).translate(0, -.1, 0), 'steel']];
    const ends = [[1, .56, .15], [-1, .34, .15]];
    for (const [sg, L, y0] of ends) {
      parts.push([cone(THREE, .05, y0 * sg, (y0 + .06) * sg, 8), 'gold']);
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2, c = Math.cos(a), s2 = Math.sin(a); parts.push([tube(THREE, [[c * .09, sg * (y0 + .02), s2 * .09], [c * .12, sg * (y0 + L * .35), s2 * .12], [c * .08, sg * (y0 + L * .72), s2 * .08], [0, sg * (y0 + L), 0]], .016, 14, 6), 'steel']); }
      parts.push([cone(THREE, .028, y0 * sg + sg * .02, sg * (y0 + L), 8).scale(1, 1, 1), 'glow']);
    }
    return { parts, len: .73 };
  },
  danda(THREE) {
    // Yama's staff of judgment: a long iron shaft with gold bands, a skull-like head with two horns and a spike, a crimson ring of glow, a spiked heel
    const horn = (s) => tube(THREE, [[s * .06, 1.4, 0], [s * .14, 1.46, 0], [s * .15, 1.56, 0], [s * .1, 1.64, 0]], .018, 12, 6);
    return { parts: [[cyl(THREE, .03, .032, -.5, 1.3), 'iron'], [cyl(THREE, .045, .045, .7, .77), 'gold'], [cyl(THREE, .045, .045, 1.2, 1.27), 'gold'], [cyl(THREE, .045, .045, -.12, -.05), 'gold'],
      [new THREE.SphereGeometry(.1, 14, 10).scale(1, 1.1, 1).translate(0, 1.4, 0), 'steel'], [horn(1), 'steel'], [horn(-1), 'steel'], [cone(THREE, .035, 1.5, 1.82, 8), 'steel'],
      [new THREE.TorusGeometry(.075, .014, 6, 18).rotateX(Math.PI / 2).translate(0, 1.29, 0), 'glow'], [new THREE.SphereGeometry(.022, 6, 6).translate(.04, 1.42, .085), 'glow'], [new THREE.SphereGeometry(.022, 6, 6).translate(-.04, 1.42, .085), 'glow'],
      [cone(THREE, .03, -.7, -.5, 6).rotateX(Math.PI), 'iron']], len: 1.82 };
  },
  pasha(THREE) {
    // a short handle with the rope coiled round it, the free rope running out to a noose loop with a knot
    const coil = []; for (let i = 0; i <= 30; i++) { const a = i / 30 * Math.PI * 6, r = .1 - i * .0007; coil.push([Math.cos(a) * r, -.06 + i * .0105, Math.sin(a) * r]); }
    const run = [[.03, .26, 0], [.12, .42, 0], [.26, .52, 0], [.38, .5, 0]];
    const loop = new THREE.TorusGeometry(.17, .025, 8, 24).translate(.55, .46, 0);
    return { parts: [[cyl(THREE, .03, .03, -.16, .14), 'wood'], [tube(THREE, coil, .022, 44, 5), 'rope'], [tube(THREE, run, .022, 16, 5), 'rope'], [loop, 'rope'], [new THREE.SphereGeometry(.03, 8, 6).translate(0, -.18, 0), 'gold'],
      [new THREE.SphereGeometry(.036, 8, 6).translate(.38, .5, 0), 'gold'], [new THREE.SphereGeometry(.028, 8, 6).translate(.72, .46, 0), 'glow']], len: .68 };
  },
};

// build the weapon `id` for a fighter whose element glows `glow` (hex); null for an unknown id. Returns { group, tip (Vector3, metres), len }
export function buildWeapon(THREE, id, glow = 0xffffff) {
  const make = BUILD[id]; if (!make) return null;
  let C = cache.get(id);
  if (!C) { C = make(THREE); cache.set(id, C); }
  const M = mats(THREE, glow), group = new THREE.Group(); group.name = 'weapon:' + id;
  const limbs = [], arrows = [];
  for (const [g, mn, tag] of C.parts) { const m = new THREE.Mesh(g, M[mn]); m.castShadow = false; m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); if (tag === 'limb') limbs.push(m); if (tag === 'arrow') arrows.push(m); }
  let str = null;      // a bowstring: two segments (unit length along +Y, scaled each frame) from the tips to the nock
  if (C.str) {
    strGeo = strGeo || new THREE.CylinderGeometry(.008, .008, 1, 4).translate(0, .5, 0);
    const seg = () => { const m = new THREE.Mesh(strGeo, M.rope); m.castShadow = false; group.add(m); return m; };
    const V = (i) => new THREE.Vector3().fromArray(C.str[i]);
    str = { a: V(0), b: V(1), rest: V(2), a0: V(0), b0: V(1), a1: V(3), b1: V(4), m: [seg(), seg()], limbs, arrows };
    setString(THREE, str, str.rest);
  }
  return { group, tip: new THREE.Vector3(0, C.len, 0), len: C.len, str };
}
let strGeo = null;
const _sq = { v: null };
// lays the bowstring of a buildWeapon result from its two tips to the nock (the group's local frame)
// draw 0..1 (optional): bends the limbs and moves the tips the string hangs from
export function setString(THREE, str, nock, draw = -1, arrow = true) {
  if (str && str.arrows) for (const m of str.arrows) m.visible = arrow;
  if (!str) return;
  if (draw >= 0) { str.a.lerpVectors(str.a0, str.a1, draw); str.b.lerpVectors(str.b0, str.b1, draw); for (const m of str.limbs) if (m.morphTargetInfluences) m.morphTargetInfluences[0] = draw; }
  for (const m of str.arrows) { m.position.set(0, nock.y - str.rest.y, nock.z - str.rest.z); m.updateMatrix(); }      // the nocked arrow rides the string (it stays on the bow's line, only back and forth)
  const v = _sq.v || (_sq.v = new THREE.Vector3()), up = _sq.u || (_sq.u = new THREE.Vector3(0, 1, 0));
  for (let i = 0; i < 2; i++) { const m = str.m[i], t = i ? str.b : str.a; v.copy(nock).sub(t); const l = v.length() || 1e-3; m.position.copy(t); m.quaternion.setFromUnitVectors(up, v.multiplyScalar(1 / l)); m.scale.set(1, l, 1); }
}
export const WEAPON_BODIES = Object.keys(BUILD).filter((k) => k !== 'arrow');
