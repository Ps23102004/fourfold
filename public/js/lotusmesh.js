// FOURFOLD: the health lotus flower (lotus.js): 8 petals round a golden core, about half a metre wide, origin at its base.
// Basic materials only: no lights (the game's light count is tuned per quality tier), no shadows, no textures.
export function createLotusMesh(THREE) {
  const group = new THREE.Group();
  const cone = new THREE.ConeGeometry(0.11, 0.42, 6), ball = new THREE.SphereGeometry(0.1, 16, 12);
  const petalMat = new THREE.MeshBasicMaterial({ color: 0xffc8e0, side: THREE.DoubleSide }), coreMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
  for (let i = 0; i < 8; i += 1) {
    const a = i * Math.PI * 2 / 8, hinge = new THREE.Group(), petal = new THREE.Mesh(cone, petalMat);
    petal.scale.set(0.7, 1, 0.7); petal.position.y = 0.21; petal.castShadow = petal.receiveShadow = false;
    hinge.add(petal); hinge.rotation.set(0, a, 0); hinge.position.set(Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12);
    petal.rotation.x = 0.55;      // lean outward from the ring (the hinge turns the lean to face away from the core)
    group.add(hinge);
  }
  const core = new THREE.Mesh(ball, coreMat); core.position.y = 0.22; core.castShadow = core.receiveShadow = false; group.add(core);
  group.userData.spin = 0.8;      // radians a second, read by lotus.js
  return { group, dispose() { cone.dispose(); ball.dispose(); petalMat.dispose(); coreMat.dispose(); } };
}
