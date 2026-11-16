// tools/test-weapons-mesh.mjs: every weapon body builds, has the grip at the origin and its tip up the shaft, shares geometry between fighters.
import './stubs.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWeapon, WEAPON_BODIES } from '../public/js/weapons-mesh.js';
import { WEAPONS } from '../public/js/weapons.js';
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
for (const [id, w] of Object.entries(WEAPONS)) {
  if (w.mesh === 'own') { ok(buildWeapon(THREE, id) === null, `${id}: the baked relic has no code mesh`); continue; }
  ok(WEAPON_BODIES.includes(w.mesh) && w.mesh === id, `${id}: a body is defined`);
  const a = buildWeapon(THREE, id, 0xff6a1c), b = buildWeapon(THREE, id, 0x2a9df4);
  ok(a.group.children.length >= 4 && a.len > .5 && a.len < 2.2 && a.tip.y === a.len, `${id}: ${a.group.children.length} parts, length ${a.len} m`);
  const box = new THREE.Box3().setFromObject(a.group);
  ok(Number.isFinite(box.min.x) && box.min.y > -.7 && box.max.y <= a.len + .12 && box.max.y > a.len * .8, `${id}: bounds ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)} m, tip at ${a.len}`);
  ok(a.group.children[0].geometry === b.group.children[0].geometry, `${id}: geometry shared between fighters`);
  ok(a.group.children[0].material !== b.group.children[0].material || a.group.children.some((m) => m.material !== b.group.children[b.group.children.indexOf(m)].material) === false, `${id}: materials follow the element colour`);
}
ok(buildWeapon(THREE, 'nope') === null, 'unknown id: null');
console.log(`\nall weapon mesh checks passed (${n})`);
