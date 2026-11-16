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
    steel: std(0xd8dee6, .95, .28), gold: std(0xe0b04a, .85, .3), wood: std(0x5a3a22, 0, .75), iron: std(0x3a3f48, .8, .4), rope: std(0xb08a52, 0, .85),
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
    const p = [[cyl(THREE, .022, .024, -.2, .78), 'wood'], [cyl(THREE, .03, .03, -.22, -.17), 'gold'], [cyl(THREE, .03, .03, .1, .14), 'gold']];
    const head = new THREE.SphereGeometry(.14, 16, 12).scale(1, 1.15, 1).translate(0, .95, 0); p.push([head, 'iron']);
    for (const y of [.88, 1.02]) p.push([new THREE.TorusGeometry(.14, .018, 6, 18).rotateX(Math.PI / 2).translate(0, y, 0), 'gold']);
    p.push([cone(THREE, .05, 1.08, 1.3), 'gold'], [new THREE.SphereGeometry(.035, 8, 6).translate(0, .78, 0), 'glow']);
    const Y = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)); p.push([cone(THREE, .028, 0, .09, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d)).translate(d.x * .15, .95, d.z * .15), 'steel']); }
    return { parts: p, len: 1.3 };
  },
  khanda(THREE) {
    const blade = flat(THREE, [[-.034, .16], [.034, .16], [.034, .78], [.05, .84], [.05, .98], [0, 1.02], [-.05, .98], [-.05, .84], [-.034, .78]], .016);
    return { parts: [[cyl(THREE, .016, .016, -.14, .12), 'wood'], [new THREE.SphereGeometry(.028, 8, 6).translate(0, -.16, 0), 'gold'], [new THREE.BoxGeometry(.24, .03, .04).translate(0, .14, 0), 'gold'],
      [blade, 'steel'], [new THREE.BoxGeometry(.012, .6, .022).translate(0, .52, 0), 'glow']], len: 1.02 };
  },
  shamsher(THREE) {
    // a curved blade: the spine bends toward -Z (the cutting edge faces +Z), about 9 cm of sagitta over 0.85 m
    const n = 10, left = [], right = [];
    for (let i = 0; i <= n; i++) { const u = i / n, y = .16 + u * .84, bend = -.09 * u * u, w = .034 * (1 - .55 * u * u); left.push([-w + bend, y]); right.push([w + bend, y]); }
    right[n] = [-.09, 1.04];      // the point
    const pts = [...right, ...left.reverse()];
    const blade = flat(THREE, pts, .014);
    const guard = new THREE.TorusGeometry(.07, .012, 6, 14, Math.PI).rotateZ(Math.PI).translate(0, .15, .0);
    return { parts: [[cyl(THREE, .016, .016, -.12, .12), 'wood'], [new THREE.SphereGeometry(.026, 8, 6).translate(0, -.14, 0), 'gold'], [new THREE.BoxGeometry(.2, .022, .03).translate(0, .14, 0), 'gold'], [guard, 'gold'], [blade, 'steel'],
      [new THREE.BoxGeometry(.01, .6, .018).translate(-.02, .55, 0), 'glow']], len: 1.04 };
  },
  shakti(THREE) {
    const head = flat(THREE, [[0, 1.74], [.07, 1.5], [.055, 1.34], [.02, 1.28], [-.02, 1.28], [-.055, 1.34], [-.07, 1.5]], .014);
    return { parts: [[cyl(THREE, .018, .02, -.45, 1.3), 'wood'], [cyl(THREE, .03, .03, 1.24, 1.3), 'gold'], [head, 'steel'], [cone(THREE, .032, 1.18, 1.26), 'gold'], [new THREE.SphereGeometry(.03, 8, 6).translate(0, -.46, 0), 'gold'],
      [cone(THREE, .05, 1.0, 1.22, 6), 'glow']], len: 1.74 };
  },
  trishul(THREE) {
    const prong = (s) => tube(THREE, [[s * .02, 1.08, 0], [s * .1, 1.14, 0], [s * .13, 1.26, 0], [s * .09, 1.4, 0]], .013);
    return { parts: [[cyl(THREE, .018, .02, -.4, 1.1), 'wood'], [cyl(THREE, .03, .03, 1.04, 1.1), 'gold'], [prong(1), 'steel'], [prong(-1), 'steel'], [cone(THREE, .024, 1.1, 1.62), 'steel'], [cone(THREE, .02, 1.38, 1.5), 'gold'],
      [new THREE.TorusGeometry(.045, .01, 6, 12).translate(0, 1.0, 0), 'gold'], [new THREE.SphereGeometry(.03, 8, 6).translate(0, -.42, 0), 'gold']], len: 1.62 };
  },
  parashu(THREE) {
    const head = flat(THREE, [[.02, .6], [.16, .62], [.28, .7], [.36, .82], [.4, .96], [.37, 1.1], [.28, 1.2], [.16, 1.25], [.02, 1.22], [.02, 1.0], [.1, .96], [.02, .9]], .02);      // a bearded axe: a crescent edge, the beard hooked back to the shaft
    return { parts: [[cyl(THREE, .022, .024, -.22, 1.06), 'wood'], [cyl(THREE, .03, .03, -.24, -.18), 'gold'], [head, 'steel'], [cone(THREE, .03, 1.2, 1.25, 6), 'iron'], [cyl(THREE, .034, .034, .72, .78), 'gold'], [cyl(THREE, .034, .034, .96, 1.02), 'gold'],
      [new THREE.BoxGeometry(.012, .42, .03).translate(.385, .96, 0), 'glow']], len: 1.25 };
  },
  chakra(THREE) {
    // the disc stands in the plane of the shaft; the fist holds its lower rim
    const parts = [[new THREE.TorusGeometry(.26, .018, 8, 32).translate(0, .26, 0), 'steel'], [new THREE.TorusGeometry(.19, .01, 6, 28).translate(0, .26, 0), 'gold'], [new THREE.TorusGeometry(.12, .012, 6, 22).translate(0, .26, 0), 'glow']];
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; parts.push([cone(THREE, .02, 0, .08, 4).rotateZ(a - Math.PI / 2).translate(Math.cos(a) * .285, .26 + Math.sin(a) * .285, 0), 'steel']); }
    parts.push([cyl(THREE, .02, .02, -.04, .04), 'gold']);
    return { parts, len: .6 };
  },
  dhanush(THREE) {
    // the bow stands along the shaft, limbs curving toward +Z, the string a straight line behind the grip; a nocked arrow lies along the grip
    const limb = (s) => tube(THREE, [[0, s * .04, 0], [0, s * .22, .05], [0, s * .42, .06], [0, s * .56, .02]], .016);
    const string = cyl(THREE, .004, .004, -.56, .56, 4);
    const arrow = new THREE.CylinderGeometry(.008, .008, .72, 6).rotateX(Math.PI / 2).translate(0, .02, .1);
    return { parts: [[cyl(THREE, .022, .022, -.07, .07), 'wood'], [limb(1), 'wood'], [limb(-1), 'wood'], [string, 'rope'], [arrow, 'wood'],
      [cone(THREE, .02, 0, .06, 6).rotateX(Math.PI / 2).translate(0, .02, .5), 'steel'], [new THREE.SphereGeometry(.02, 6, 6).translate(0, .57, .02), 'gold'], [new THREE.SphereGeometry(.02, 6, 6).translate(0, -.57, .02), 'gold'],
      [new THREE.SphereGeometry(.024, 8, 6).translate(0, 0, .02), 'glow']], len: .6 };
  },
  pasha(THREE) {
    // a short handle with a coiled rope and the noose loop hanging free
    const coil = []; for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 6, r = .09 - i * .0015; coil.push([Math.cos(a) * r, .12 + i * .016, Math.sin(a) * r]); }
    const loop = new THREE.TorusGeometry(.13, .013, 6, 20).rotateX(Math.PI / 2).translate(.1, .62, 0);
    return { parts: [[cyl(THREE, .02, .02, -.14, .12), 'wood'], [tube(THREE, coil, .011, 40, 5), 'rope'], [tube(THREE, [[0, .12, 0], [.06, .5, 0], [.1, .55, 0]], .011, 10, 5), 'rope'], [loop, 'rope'], [new THREE.SphereGeometry(.026, 8, 6).translate(.0, -.15, 0), 'gold'],
      [new THREE.SphereGeometry(.022, 8, 6).translate(.23, .62, 0), 'glow']], len: .75 };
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
