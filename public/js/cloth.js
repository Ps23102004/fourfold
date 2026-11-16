// Cloth: small verlet sheets (dhoti panels, drapes, scarves) hung from bones, for the devas' regalia (regalia.js).
// Each sheet is a grid of particles; its top row is pinned to points that ride on bones, the rest falls with gravity,
// keeps its lengths, and is pushed out of capsules around the legs and torso. Simulated in world space, drawn as one
// mesh per material under the character root. Stable on purpose: dt is clamped, substeps are capped, every particle is
// kept within its rest distance of its pin (so it can never stretch or explode), and a jump in position (respawn,
// teleport, a late network update) resets the sheet to its rest shape on the pose.
import * as THREE from 'three';

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _inv = new THREE.Matrix4(), _rp = new THREE.Vector3();
const G = -9.8, UPDRAFT = 40;                         // UPDRAFT: m/s^2 the hem is lifted by at full wrath (gravity is 9.8: the hem rises hard, the middle floats)

// spec = { root, mat, sim (false = the sheets just follow the pose rigidly), bodies: [{a: Bone, b: Bone, r, torso?}],
//          panels: [{ pins: [{bone, p: Vector3 rest world}], rows, len, dir: Vector3 rest hang direction, frame: Bone,
//                     pleat: metres (alternate columns pushed in and out), flutter: 0..1, inertia: 0..1, legsOnly: skip torso bodies,
//                     hang: true = the sheet's rest shape hangs from its pins and its `half` plane stands upright through
//                           them (its d unused), both turning only with the heading of the pin row (first to last pin,
//                           laid flat). A cape riding the chest bone otherwise swings out with every tip of that bone (the
//                           idle tips it 30 degrees) and the pull toward the rest shape holds it there; the body capsules
//                           still lay it over the back and hips when he bends
//                     stiff: 1/s, how hard each particle is pulled back to its rest place on the pose (0 = free cloth;
//                           a few per second keeps a cape on the back in a deep bow and leaves the sway),
//                     half: {bone, n: Vector3 rest world, d} keeps the sheet on one side of a plane riding on a bone
//                           (a cape stays behind the back, a dhoti panel in front of the legs, however the body bends;
//                           with hang the plane turns with the fighter's yaw only, so a chest bone that tips does not lift the cape) }] }
// setLift(k), k 0..1 (wrath): an updraft under the sheets. The hem (the lower rows) is lifted most, the lift gusts a
// little, the pull back to the rest shape weakens and the flutter grows; at 0 nothing changes at all.
export function makeCloth(spec) {
  const { root, mat } = spec, sim = spec.sim !== false;
  root.updateMatrixWorld(true);
  const scale0 = new THREE.Vector3().setFromMatrixColumn(root.matrixWorld, 1).length();
  let nAll = 0;
  const panels = spec.panels.map((P) => {
    const cols = P.pins.length, rows = P.rows, n = cols * rows, dir = P.dir.clone().normalize();
    const rest = new Float32Array(n * 3), pos = new Float32Array(n * 3), prev = new Float32Array(n * 3), restL = new Float32Array(n * 3);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = (r * cols + c) * 3; _v.copy(P.pins[c].p).addScaledVector(dir, P.len * r / (rows - 1));
      rest[i] = _v.x; rest[i + 1] = _v.y; rest[i + 2] = _v.z;
      P.frame.worldToLocal(_v); restL[i] = _v.x; restL[i + 1] = _v.y; restL[i + 2] = _v.z;
    }
    const pinL = P.pins.map((q) => q.bone.worldToLocal(q.p.clone()));
    let restO = null;                                 // hang: each particle's rest offset from its column's pin (world, at rest)
    if (P.hang) { restO = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const c = i % cols; restO[i * 3] = rest[i * 3] - P.pins[c].p.x; restO[i * 3 + 1] = rest[i * 3 + 1] - P.pins[c].p.y; restO[i * 3 + 2] = rest[i * 3 + 2] - P.pins[c].p.z; } }
    // constraints: along each column, across each row, and every second particle down a column (resists folding)
    const cA = [], cB = [], cL = [];
    const link = (i, j) => { cA.push(i); cB.push(j); cL.push(Math.hypot(rest[i * 3] - rest[j * 3], rest[i * 3 + 1] - rest[j * 3 + 1], rest[i * 3 + 2] - rest[j * 3 + 2])); };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (r + 1 < rows) link(i, i + cols); if (c + 1 < cols) link(i, i + 1); if (r + 2 < rows) link(i, i + 2 * cols); }
    const lra = new Float32Array(n); for (let i = 0; i < n; i++) { const c = i % cols; lra[i] = Math.hypot(rest[i * 3] - P.pins[c].p.x, rest[i * 3 + 1] - P.pins[c].p.y, rest[i * 3 + 2] - P.pins[c].p.z); }
    const off = nAll; nAll += n;
    const half = P.half ? { bone: P.half.bone, d: P.half.d, nL: P.half.n.clone().normalize().applyQuaternion(P.half.bone.getWorldQuaternion(new THREE.Quaternion()).invert()), nR: P.half.n.clone().normalize(), nW: new THREE.Vector3(), o: new THREE.Vector3() } : null;
    return { ...P, half, restO, a0: [P.pins[cols - 1].p.x - P.pins[0].p.x, P.pins[cols - 1].p.z - P.pins[0].p.z], yq: new THREE.Quaternion(), tgt: new Float32Array(n * 3), stiff: P.stiff || 0, cols, rows, n, rest, pos, prev, restL, pinL, cA: Int32Array.from(cA), cB: Int32Array.from(cB), cL: Float32Array.from(cL), lra, off,
      pinNow: P.pins.map(() => new THREE.Vector3()), pinOld: P.pins.map(() => new THREE.Vector3()), flutter: P.flutter || 0, inertia: P.inertia ?? .6, pleat: P.pleat || 0 };
  });
  // one mesh for all sheets of this material
  const geo = new THREE.BufferGeometry(), vpos = new Float32Array(nAll * 3), uv = new Float32Array(nAll * 2), idx = [];
  for (const p of panels) for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) {
    const i = p.off + r * p.cols + c; uv[i * 2] = c / (p.cols - 1); uv[i * 2 + 1] = 1 - r / (p.rows - 1);
    if (r + 1 < p.rows && c + 1 < p.cols) idx.push(i, i + p.cols, i + 1, i + 1, i + p.cols, i + p.cols + 1);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(vpos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; root.add(mesh);

  const caps = (spec.bodies || []).map((b) => ({ ...b, A: new THREE.Vector3(), B: new THREE.Vector3() }));
  let ready = false, t = 0, lift = 0;
  const last = new THREE.Vector3();
  // the pin row's turn about the vertical since rest (the bones' own frames are no guide: a clip can turn the chest
  // bone far from its rest frame while the body only leans a little)
  function yawOf(p) {
    const [x0, z0] = p.a0, x = p.pinNow[p.cols - 1].x - p.pinNow[0].x, z = p.pinNow[p.cols - 1].z - p.pinNow[0].z;
    p.yq.setFromAxisAngle(_v.set(0, 1, 0), Math.atan2(z0 * x - x0 * z, x0 * x + z0 * z));
  }
  // where particle i of p rests on the current pose (pinNow must be current; k: the root's scale against adorn time)
  function restAt(p, i, k, out) {
    if (p.restO) return out.set(p.restO[i * 3], p.restO[i * 3 + 1], p.restO[i * 3 + 2]).applyQuaternion(p.yq).multiplyScalar(k).add(p.pinNow[i % p.cols]);
    return p.frame.localToWorld(out.set(p.restL[i * 3], p.restL[i * 3 + 1], p.restL[i * 3 + 2]));
  }
  function restPose() {                               // every particle back on its rest shape, carried by the pose
    const k = new THREE.Vector3().setFromMatrixColumn(root.matrixWorld, 1).length() / scale0;
    for (const p of panels) { p.pins.forEach((q, c) => { p.pinNow[c].copy(p.pinL[c]); q.bone.localToWorld(p.pinNow[c]); p.pinOld[c].copy(p.pinNow[c]); }); if (p.hang) yawOf(p); }
    for (const p of panels) for (let i = 0; i < p.n; i++) {
      restAt(p, i, k, _v);
      p.pos[i * 3] = p.prev[i * 3] = _v.x; p.pos[i * 3 + 1] = p.prev[i * 3 + 1] = _v.y; p.pos[i * 3 + 2] = p.prev[i * 3 + 2] = _v.z;
    }
  }
  function draw() {                                   // world -> root space, plus the pleats
    _inv.copy(root.matrixWorld).invert();
    for (const p of panels) {
      const { cols, rows, pos } = p;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c; _v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        if (p.pleat && c > 0 && c < cols - 1) {
          const l = i - 1, rr = i + 1, u = r > 0 ? i - cols : i, d = r < rows - 1 ? i + cols : i;
          _a.set(pos[rr * 3] - pos[l * 3], pos[rr * 3 + 1] - pos[l * 3 + 1], pos[rr * 3 + 2] - pos[l * 3 + 2]);
          _b.set(pos[d * 3] - pos[u * 3], pos[d * 3 + 1] - pos[u * 3 + 1], pos[d * 3 + 2] - pos[u * 3 + 2]);
          _a.cross(_b).normalize(); _v.addScaledVector(_a, p.pleat * (c % 2 ? 1 : -1) * (.3 + .7 * r / (rows - 1)));
        }
        _v.applyMatrix4(_inv); const k = (p.off + i) * 3; vpos[k] = _v.x; vpos[k + 1] = _v.y; vpos[k + 2] = _v.z;
      }
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
  }
  function step(p, h, al, k, damp) {
    const { pos, prev, n, cols } = p;
    const fl = p.flutter + lift * .45, wx = Math.sin(t * .9) * .6 + .4, wz = Math.cos(t * .7), rr = p.rows - 1;
    for (let i = cols; i < n; i++) {
      const j = i * 3, f = fl * (1 + Math.sin(t * 7.3 + i * .9)) * 2.2;
      const up = lift ? G + lift * UPDRAFT * ((i / cols | 0) / rr) * (.7 + .3 * Math.sin(t * 4.1 + i * .8)) : G;   // the updraft: more at the hem, gusting
      for (let a = 0; a < 3; a++) {
        const v = (pos[j + a] - prev[j + a]) * damp; prev[j + a] = pos[j + a];
        pos[j + a] += v + ((a === 1 ? up : a === 0 ? f * wx : f * wz)) * h * h;
      }
    }
    for (let c = 0; c < cols; c++) { _v.lerpVectors(p.pinOld[c], p.pinNow[c], al); const j = c * 3; pos[j] = prev[j] = _v.x; pos[j + 1] = prev[j + 1] = _v.y; pos[j + 2] = prev[j + 2] = _v.z; }
    if (p.stiff) { const f = 1 - Math.exp(-p.stiff * (1 - .8 * lift) * h), tg = p.tgt; for (let j = cols * 3; j < n * 3; j++) pos[j] += (tg[j] - pos[j]) * f; }
    const { cA, cB, cL } = p;
    for (let it = 0; it < 3; it++) for (let q = 0; q < cA.length; q++) {
      const i = cA[q], j = cB[q], wi = i < cols ? 0 : 1, wj = j < cols ? 0 : 1; if (!(wi + wj)) continue;
      const dx = pos[j * 3] - pos[i * 3], dy = pos[j * 3 + 1] - pos[i * 3 + 1], dz = pos[j * 3 + 2] - pos[i * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-6;
      const e = (d - cL[q] * k) / d / (wi + wj);
      pos[i * 3] += dx * e * wi; pos[i * 3 + 1] += dy * e * wi; pos[i * 3 + 2] += dz * e * wi;
      pos[j * 3] -= dx * e * wj; pos[j * 3 + 1] -= dy * e * wj; pos[j * 3 + 2] -= dz * e * wj;
    }
    for (let i = cols; i < n; i++) {
      const j = i * 3;
      for (const cp of caps) {                        // out of the legs and body
        if (cp.torso && p.legsOnly) continue;
        _a.subVectors(cp.B, cp.A); const L2 = _a.lengthSq() || 1e-6;
        let s = ((pos[j] - cp.A.x) * _a.x + (pos[j + 1] - cp.A.y) * _a.y + (pos[j + 2] - cp.A.z) * _a.z) / L2; s = Math.max(0, Math.min(1, s));
        const cx = cp.A.x + _a.x * s, cy = cp.A.y + _a.y * s, cz = cp.A.z + _a.z * s, dx = pos[j] - cx, dy = pos[j + 1] - cy, dz = pos[j + 2] - cz, d = Math.hypot(dx, dy, dz), R = cp.r * k;
        if (d < R && d > 1e-6) { const e = R / d; pos[j] = cx + dx * e; pos[j + 1] = cy + dy * e; pos[j + 2] = cz + dz * e; }
      }
      const hf = p.half;
      if (hf) { const e = (pos[j] - hf.o.x) * hf.nW.x + (pos[j + 1] - hf.o.y) * hf.nW.y + (pos[j + 2] - hf.o.z) * hf.nW.z - (p.hang ? 0 : hf.d * k); if (e < 0) { pos[j] -= hf.nW.x * e; pos[j + 1] -= hf.nW.y * e; pos[j + 2] -= hf.nW.z * e; } }
      const pc = p.pinNow[i % cols], dx = pos[j] - pc.x, dy = pos[j + 1] - pc.y, dz = pos[j + 2] - pc.z, d = Math.hypot(dx, dy, dz), m = p.lra[i] * k * 1.04;
      if (d > m) { const e = m / d; pos[j] = pc.x + dx * e; pos[j + 1] = pc.y + dy * e; pos[j + 2] = pc.z + dz * e; }   // never longer than it is
    }
  }
  return {
    mesh,
    update(dt, s) {
      root.getWorldPosition(_rp);
      if (!sim) { restPose(); draw(); return; }
      if (!ready || _rp.distanceTo(last) > 1.2 || dt > .25) { restPose(); ready = true; last.copy(_rp); draw(); return; }
      if (s && s.frozen) { last.copy(_rp); return; }
      dt = Math.min(dt, 1 / 20); if (dt <= 0) return; t += dt;
      const k = new THREE.Vector3().setFromMatrixColumn(root.matrixWorld, 1).length() / scale0;
      // part of the body's travel is carried rigidly (so a sprint does not leave the cloth metres behind)
      _a.subVectors(_rp, last); last.copy(_rp);
      for (const p of panels) {
        const keep = 1 - p.inertia;
        for (let i = p.cols; i < p.n; i++) for (let a = 0; a < 3; a++) { const d = a === 0 ? _a.x : a === 1 ? _a.y : _a.z; p.pos[i * 3 + a] += d * keep; p.prev[i * 3 + a] += d * keep; }
        p.pins.forEach((q, c) => { p.pinOld[c].copy(p.pinNow[c]); p.pinNow[c].copy(p.pinL[c]); q.bone.localToWorld(p.pinNow[c]); });
        if (p.hang) yawOf(p);
        if (p.stiff) for (let i = 0; i < p.n; i++) { restAt(p, i, k, _v); p.tgt[i * 3] = _v.x; p.tgt[i * 3 + 1] = _v.y; p.tgt[i * 3 + 2] = _v.z; }
        if (p.half) { const h = p.half; if (p.hang) { h.o.set(0, 0, 0); for (const q of p.pinNow) h.o.add(q); h.o.divideScalar(p.cols); h.nW.copy(h.nR).applyQuaternion(p.yq); } else { h.bone.getWorldPosition(h.o); h.nW.copy(h.nL).applyQuaternion(h.bone.getWorldQuaternion(_q)); } }
      }
      for (const cp of caps) { cp.a.getWorldPosition(cp.A); cp.b.getWorldPosition(cp.B); }
      const sub = Math.min(4, Math.max(1, Math.ceil(dt * 120))), h = dt / sub, damp = Math.pow(.2, h);   // loses 80% of its speed per second
      for (let q = 1; q <= sub; q++) for (const p of panels) step(p, h, q / sub, k, damp);
      draw();
    },
    setLift(k) { lift = k < 0 ? 0 : k > 1 ? 1 : k || 0; },
    reset() { ready = false; },
    dispose() { mesh.removeFromParent(); geo.dispose(); },
  };
}
