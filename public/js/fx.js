import * as THREE from 'three';

const N = 700, RN = 10;
const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
const vel = new Float32Array(N * 3), life = new Float32Array(N), maxLife = new Float32Array(N);
const grav = new Float32Array(N), base = new Float32Array(N * 3);
const rings = [];
let ri = 0, pi = 0, fx = null, geo = null;

export function createFx(scene) {
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setDrawRange(0, N);
  // a soft round dot: without a sprite, points draw as hard squares
  const dot = document.createElement('canvas'); dot.width = dot.height = 32;
  const dg = dot.getContext('2d'), grad = dg.createRadialGradient(16, 16, 0, 16, 16, 16);
  if (grad) { grad.addColorStop(0, '#fff'); grad.addColorStop(.35, 'rgba(255,255,255,.85)'); grad.addColorStop(1, 'rgba(255,255,255,0)'); }
  dg.fillStyle = grad; dg.fillRect(0, 0, 32, 32);
  const mat = new THREE.PointsMaterial({ size: 0.2, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  fx = { shake: 0, update, sparks, dust, ring, addShake };
  for (let i = 0; i < RN; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    scene.add(m);
    rings.push(m);
  }
  return fx;
}

function spawn(x, y, z, n, color, speed, lifeMin, lifeMax, g, offX, offZ, vyMin, vyMax) {
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const idx = pi++; if (pi >= N) pi = 0;
    const ox = offX ? (Math.random() * 2 - 1) * offX : 0;
    const oz = offZ ? (Math.random() * 2 - 1) * offZ : 0;
    const dir = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
    const mag = speed * (0.4 + Math.random() * 0.6);
    vel[idx * 3] = dir.x * mag; vel[idx * 3 + 1] = dir.y * mag + speed * 0.5; vel[idx * 3 + 2] = dir.z * mag;
    pos[idx * 3] = x + ox; pos[idx * 3 + 1] = y; pos[idx * 3 + 2] = z + oz;
    life[idx] = maxLife[idx] = lifeMin + Math.random() * (lifeMax - lifeMin);
    grav[idx] = g;
    base[idx * 3] = c.r; base[idx * 3 + 1] = c.g; base[idx * 3 + 2] = c.b;
    col[idx * 3] = c.r; col[idx * 3 + 1] = c.g; col[idx * 3 + 2] = c.b;
  }
}

function sparks(x, y, z, n = 12, color = 0xffc860, speed = 5) {
  spawn(x, y, z, n, color, speed, 0.25, 0.5, 14, 0, 0, 0, 0);
}

function dust(x, y, z, n = 6) {
  spawn(x, y, z, n, 0xbfa98a, 1.2, 0.4, 0.7, 0, 0.3, 0.3, 0.5, 1.2);
}

function ring(x, y, z, color = 0xffffff, maxR = 1.6, dur = 0.3) {
  const m = rings[ri]; ri = (ri + 1) % RN;
  m.material.color.set(color);
  m.position.set(x, y + 0.03, z);
  m.userData = { t: 0, dur, maxR };
  m.visible = true;
}

function addShake(a) { fx.shake = Math.min(1, fx.shake + a); }

function update(dt) {
  fx.shake = Math.max(0, fx.shake - dt * 3);
  for (let i = 0; i < N; i++) {
    if (life[i] <= 0) { pos[i * 3 + 1] = -9999; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; continue; }
    life[i] -= dt;
    vel[i * 3 + 1] -= grav[i] * dt;
    pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    const f = Math.max(0, life[i] / maxLife[i]);
    col[i * 3] = base[i * 3] * f; col[i * 3 + 1] = base[i * 3 + 1] * f; col[i * 3 + 2] = base[i * 3 + 2] * f;
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
  for (let i = 0; i < RN; i++) {
    const m = rings[i];
    if (!m.visible) continue;
    const u = m.userData; u.t += dt;
    const p = Math.min(1, u.t / u.dur);
    m.scale.set(0.2 + (u.maxR - 0.2) * p, 0.2 + (u.maxR - 0.2) * p, 1);
    m.material.opacity = 1 - p;
    if (p >= 1) m.visible = false;
  }
}
