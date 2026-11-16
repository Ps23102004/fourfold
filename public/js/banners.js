// Cloth banners around the court: each shows a player's uploaded emblem and waves in the wind.
import * as THREE from 'three';

export function createBanners(scene, spots) {
  const group = new THREE.Group(); group.name = 'banners'; scene.add(group);
  const list = [];
  for (const s of spots) {
    const w = s.w || 1.6, h = s.h || 2.6, geo = new THREE.PlaneGeometry(w, h, 8, 12);
    const cloth = new THREE.MeshStandardMaterial({ color: 0x8a1c1c, roughness: .85, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, cloth); mesh.position.set(s.x, s.y, s.z); mesh.rotation.y = s.yaw || 0; mesh.castShadow = true; mesh.visible = false;
    const emblem = new THREE.Mesh(new THREE.PlaneGeometry(w * .72, w * .72, 6, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
    emblem.position.set(0, h * .12, .012); mesh.add(emblem);
    const trim = new THREE.Mesh(new THREE.PlaneGeometry(w, h * .06), new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: .9, roughness: .3, side: THREE.DoubleSide })); trim.position.set(0, -h * .47, .006); mesh.add(trim);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, w * 1.12, 8), new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: .9, roughness: .3 })); rod.rotation.z = Math.PI / 2; rod.position.set(0, h / 2, 0); mesh.add(rod);
    group.add(mesh);
    list.push({ mesh, emblem, cloth, base: Float32Array.from(geo.attributes.position.array), ebase: Float32Array.from(emblem.geometry.attributes.position.array), h, phase: s.x * .7 + s.z * .3 });
  }
  const wave = (b, pos, base, h, t, off) => {
    for (let i = 0; i < pos.count; i++) { const x = base[i * 3], y = base[i * 3 + 1], k = Math.max(0, (h / 2 - (y + off)) / h); pos.setZ(i, base[i * 3 + 2] + Math.sin(t * 1.7 + b.phase + y * 2.2 + x * 1.3) * .09 * k + Math.sin(t * 2.9 + x * 3) * .03 * k); }
    pos.needsUpdate = true;
  };
  return {
    set(i, texture, color) { const b = list[((i % list.length) + list.length) % list.length]; if (!b) return; b.emblem.material.map = texture || null; b.emblem.material.needsUpdate = true; b.emblem.visible = !!texture; if (color) b.cloth.color.set(color).multiplyScalar(.55); b.mesh.visible = true; },
    update(dt, time) { for (const b of list) { if (!b.mesh.visible) continue; wave(b, b.mesh.geometry.attributes.position, b.base, b.h, time, 0); wave(b, b.emblem.geometry.attributes.position, b.ebase, b.h, time, b.h * .12); } },
  };
}
