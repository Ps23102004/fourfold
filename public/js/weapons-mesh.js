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
    steel: std(0xeef2f8, .5, .3, { emissive: 0x1c2026 }), gold: std(0xf2c45a, .55, .35, { emissive: 0x2a1c04 }), wood: std(0x7a4e2c, 0, .7), iron: std(0x6a717e, .45, .42, { emissive: 0x14161a }), rope: std(0xc9a064, 0, .85),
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
    const blade = flat(THREE, [[-.05, .17], [.05, .17], [.05, .78], [.075, .86], [.075, .99], [0, 1.06], [-.075, .99], [-.075, .86], [-.05, .78]], .022);
    return { parts: [[cyl(THREE, .024, .024, -.14, .13), 'wood'], [new THREE.SphereGeometry(.04, 10, 8).translate(0, -.17, 0), 'gold'], [new THREE.BoxGeometry(.3, .045, .06).translate(0, .15, 0), 'gold'],
      [new THREE.SphereGeometry(.035, 8, 6).translate(.15, .15, 0), 'gold'], [new THREE.SphereGeometry(.035, 8, 6).translate(-.15, .15, 0), 'gold'], [blade, 'steel'], [new THREE.BoxGeometry(.016, .62, .03).translate(0, .53, 0), 'glow']], len: 1.06 };
  },
  shamsher(THREE) {
    // a curved blade: the spine bends toward -Z (the cutting edge faces +Z), about 9 cm of sagitta over 0.85 m
    const n = 10, left = [], right = [];
    for (let i = 0; i <= n; i++) { const u = i / n, y = .16 + u * .84, bend = -.09 * u * u, w = .046 * (1 - .5 * u * u); left.push([-w + bend, y]); right.push([w + bend, y]); }
    right[n] = [-.09, 1.04];      // the point
    const pts = [...right, ...left.reverse()];
    const blade = flat(THREE, pts, .02);
    const guard = new THREE.TorusGeometry(.07, .012, 6, 14, Math.PI).rotateZ(Math.PI).translate(0, .15, .0);
    return { parts: [[cyl(THREE, .022, .022, -.12, .12), 'wood'], [new THREE.SphereGeometry(.036, 8, 6).translate(0, -.14, 0), 'gold'], [new THREE.BoxGeometry(.26, .034, .05).translate(0, .14, 0), 'gold'], [guard, 'gold'], [blade, 'steel'],
      [new THREE.BoxGeometry(.014, .6, .026).translate(-.02, .55, 0), 'glow']], len: 1.04 };
  },
  shakti(THREE) {
    // a leaf-shaped spearhead on a long shaft, a gold collar and a tassel of glow
    const head = flat(THREE, [[0, 1.8], [.1, 1.56], [.085, 1.38], [.03, 1.3], [-.03, 1.3], [-.085, 1.38], [-.1, 1.56]], .02);
    return { parts: [[cyl(THREE, .026, .028, -.45, 1.3), 'wood'], [cyl(THREE, .042, .042, 1.24, 1.32), 'gold'], [head, 'steel'], [cone(THREE, .045, 1.16, 1.27), 'gold'], [new THREE.SphereGeometry(.04, 8, 6).translate(0, -.47, 0), 'gold'],
      [cone(THREE, .07, .98, 1.2, 6), 'glow'], [new THREE.BoxGeometry(.016, .36, .03).translate(0, 1.5, 0), 'glow']], len: 1.8 };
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
    const parts = [[new THREE.TorusGeometry(.26, .026, 8, 32).translate(0, .26, 0), 'steel'], [new THREE.TorusGeometry(.19, .01, 6, 28).translate(0, .26, 0), 'gold'], [new THREE.TorusGeometry(.12, .012, 6, 22).translate(0, .26, 0), 'glow']];
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; parts.push([cone(THREE, .02, 0, .08, 4).rotateZ(a - Math.PI / 2).translate(Math.cos(a) * .285, .26 + Math.sin(a) * .285, 0), 'steel']); }
    parts.push([cyl(THREE, .02, .02, -.04, .04), 'gold']);
    return { parts, len: .6 };
  },
  dhanush(THREE) {
    // the bow stands along the shaft, limbs curving toward +Z, the string a straight line behind the grip; a nocked arrow lies along the grip
    const limb = (s) => tube(THREE, [[0, s * .04, 0], [0, s * .22, .05], [0, s * .42, .06], [0, s * .56, .02]], .024);
    const string = cyl(THREE, .004, .004, -.56, .56, 4);
    const arrow = new THREE.CylinderGeometry(.008, .008, .72, 6).rotateX(Math.PI / 2).translate(0, .02, .1);
    return { parts: [[cyl(THREE, .03, .03, -.08, .08), 'wood'], [limb(1), 'wood'], [limb(-1), 'wood'], [string, 'rope'], [arrow, 'wood'],
      [cone(THREE, .02, 0, .06, 6).rotateX(Math.PI / 2).translate(0, .02, .5), 'steel'], [new THREE.SphereGeometry(.02, 6, 6).translate(0, .57, .02), 'gold'], [new THREE.SphereGeometry(.02, 6, 6).translate(0, -.57, .02), 'gold'],
      [new THREE.SphereGeometry(.024, 8, 6).translate(0, 0, .02), 'glow']], len: .6 };
  },
  pasha(THREE) {
    // a short handle with the rope coiled round it, the free rope running out to a noose loop with a knot
    const coil = []; for (let i = 0; i <= 30; i++) { const a = i / 30 * Math.PI * 6, r = .085 - i * .0006; coil.push([Math.cos(a) * r, -.06 + i * .0105, Math.sin(a) * r]); }
    const run = [[.03, .26, 0], [.12, .42, 0], [.26, .52, 0], [.38, .5, 0]];
    const loop = new THREE.TorusGeometry(.15, .017, 8, 24).translate(.52, .46, 0);
    return { parts: [[cyl(THREE, .03, .03, -.16, .14), 'wood'], [tube(THREE, coil, .015, 44, 5), 'rope'], [tube(THREE, run, .015, 16, 5), 'rope'], [loop, 'rope'], [new THREE.SphereGeometry(.03, 8, 6).translate(0, -.18, 0), 'gold'],
      [new THREE.SphereGeometry(.036, 8, 6).translate(.38, .5, 0), 'gold'], [new THREE.SphereGeometry(.028, 8, 6).translate(.66, .46, 0), 'glow']], len: .64 };
  },
};

// build the weapon `id` for a fighter whose element glows `glow` (hex); null for 'own' (the baked relic) or an unknown id. Returns { group, tip (Vector3, metres), len }
export function buildWeapon(THREE, id, glow = 0xffffff) {
  const make = BUILD[id]; if (!make) return null;
  let C = cache.get(id);
  if (!C) { C = make(THREE); cache.set(id, C); }
  const M = mats(THREE, glow), group = new THREE.Group(); group.name = 'weapon:' + id;
  for (const [g, mn] of C.parts) { const m = new THREE.Mesh(g, M[mn]); m.castShadow = false; m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); }
  return { group, tip: new THREE.Vector3(0, C.len, 0), len: C.len };
}
export const WEAPON_BODIES = Object.keys(BUILD);
