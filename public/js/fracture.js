// fracture.js – seeded box/cylinder fracture for breaking scenery
export function rand(seed) {
  let a = (Math.floor((Number.isFinite(seed) ? seed : 1) * 9973) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function fractureBox(w, h, d, n, seed) {
  n = Math.min(64, Math.max(1, Math.round(n) || 1));
  if (![w, h, d].every(v => Number.isFinite(v) && v > 0)) return [];
  const r = rand(seed);
  let pieces = [{ x: 0, y: h / 2, z: 0, w, h, d }];
  while (pieces.length < n) {
    let bi = 0, bv = 0;
    for (let i = 0; i < pieces.length; i++) {
      const v = pieces[i].w * pieces[i].h * pieces[i].d;
      if (v > bv) { bv = v; bi = i; }
    }
    const p = pieces[bi];
    const f = 0.3 + 0.4 * r();
    let axis, len;
    if (p.w >= p.h && p.w >= p.d) { axis = 'w'; len = p.w; }
    else if (p.h >= p.d) { axis = 'h'; len = p.h; }
    else { axis = 'd'; len = p.d; }
    const h1 = { ...p }, h2 = { ...p };
    if (axis === 'w') {
      h1.w = len * f; h1.x = p.x - len / 2 + len * f / 2;
      h2.w = len * (1 - f); h2.x = p.x - len / 2 + len * f + len * (1 - f) / 2;
    } else if (axis === 'h') {
      h1.h = len * f; h1.y = p.y - len / 2 + len * f / 2;
      h2.h = len * (1 - f); h2.y = p.y - len / 2 + len * f + len * (1 - f) / 2;
    } else {
      h1.d = len * f; h1.z = p.z - len / 2 + len * f / 2;
      h2.d = len * (1 - f); h2.z = p.z - len / 2 + len * f + len * (1 - f) / 2;
    }
    pieces[bi] = h1;
    pieces.push(h2);
  }
  return pieces;
}
export function fractureCyl(r, h, n, seed) {
  n = Math.min(64, Math.max(1, Math.round(n) || 1));
  if (![r, h].every(v => Number.isFinite(v) && v > 0)) return [];
  const rng = rand(seed);
  const L = Math.min(8, Math.max(1, Math.round(n / 5)));
  const k = Math.max(1, Math.ceil(n / L));
  const cuts = [0];
  for (let j = 1; j < L; j++) cuts.push(h * (j + 0.5 * (rng() - 0.5)) / L);
  cuts.push(h);
  const out = [];
  for (let j = 0; j < L; j++) {
    const yMid = (cuts[j] + cuts[j + 1]) / 2;
    const lh = cuts[j + 1] - cuts[j];
    const a0 = rng() * 2 * Math.PI / k;
    for (let i = 0; i < k; i++) {
      const c = a0 + (i + 0.5) * 2 * Math.PI / k;
      if (k === 1) {
        out.push({ x: 0, y: yMid, z: 0, w: 2 * r, h: lh, d: 2 * r, ry: 0 });
      } else {
        out.push({
          x: Math.cos(c) * 0.55 * r, y: yMid, z: Math.sin(c) * 0.55 * r,
          w: 0.9 * r, h: lh,
          d: Math.max(0.1 * r, 2 * r * Math.sin(Math.PI / k) * 0.95),
          ry: -c
        });
      }
    }
  }
  return out;
}
