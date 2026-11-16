// public/js/nameplates.js — a name, a health bar and status pips over every other fighter's head.
// One sprite per fighter with its own 256 x 64 canvas, redrawn only when what it shows changes.
// Spec: .worker/specs/nameplates.md (first draft by a local model; reviewed and fixed by the HUD builder:
// pips packed left to right, junk records tolerated, no per-frame Set, team colours, size tuned by eye).
import * as THREE from 'three';
import { EL } from './elements.js';

const W = 256, H = 64;
const HEAD_UP = 0.42;
const MAX_VIEW = 70;                      // metres: farther plates are hidden
// on-screen size: world height = K * d^P, so a plate shrinks a little with distance instead of staying
// exactly the same size (a far crowd would cover a near fighter) and never balloons up close
const K = 0.12, P = 0.8, D_MIN = 2.5, D_MAX = 40;
const NAME_MAX = 14;
const BAR_X = 28, BAR_Y = 32, BAR_W = 200, BAR_H = 12;
const PIP_X = 34, PIP_Y = 54, PIP_DX = 14, PIP_R = 5;
const LAG_SPEED = 35;                     // health per second the white "just lost" bar drains
const TEAM_COL = ['#f0b64e', '#7fb0ff'];  // Sun and Moon, as in the HUD
const STATUS = ['burn', 'wet', 'chill', 'frozen', 'stun', 'armor', 'blaze', 'veil', 'held', 'fly', 'mark', 'root', 'mantle', 'mirror'];
const PIP_COL = { burn: '#ff6a1c', wet: '#2a9df4', chill: '#7fd4ff', frozen: '#dff6ff', stun: '#ffe45c', armor: '#c9a15a', blaze: '#ff3b1c', veil: '#b8f2d8', held: '#ff5ca8', fly: '#ffffff',
  mark: '#ff4a64', root: '#a07bff', mantle: '#ffd84a', mirror: '#dfe8ff' };
// fallback colours when elements.js has no entry (yet) for a deva; EL[el].color always wins
const EL_COL = { fire: '#ff6a1c', water: '#2a9df4', earth: '#c9a15a', wind: '#b8f2d8', storm: '#ffd84a', shade: '#7a3cff' };

const head = new THREE.Vector3();
const hp100 = v => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);
const nameOf = f => { const n = typeof f.name === 'string' ? f.name : ''; return n.length > NAME_MAX ? n.slice(0, NAME_MAX) + '…' : n; };

function bitsOf(st) {
  let bits = 0;
  if (st) for (let i = 0; i < STATUS.length; i++) if (st[STATUS[i]] > 0) bits |= 1 << i;
  return bits;
}

function bar(g, x, w) {
  if (w <= 0) return;
  g.beginPath();
  if (g.roundRect) g.roundRect(x, BAR_Y, w, BAR_H, 3); else g.rect(x, BAR_Y, w, BAR_H);
  g.fill();
}

function draw(p, name, hp, lag, col, bits, fin) {
  const g = p.g;
  g.clearRect(0, 0, W, H);
  if (fin) {                              // finishable: a red frame and the word, so a low foe reads from across the court
    g.fillStyle = 'rgba(120,10,10,0.55)'; g.strokeStyle = '#ff6a4a'; g.lineWidth = 2;
    g.beginPath(); if (g.roundRect) g.roundRect(BAR_X - 6, BAR_Y - 5, BAR_W + 12, BAR_H + 10, 4); else g.rect(BAR_X - 6, BAR_Y - 5, BAR_W + 12, BAR_H + 10);
    g.fill(); g.stroke();
  }
  g.font = 'bold 20px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.lineWidth = 3;
  g.strokeText(name, 128, 24);
  g.fillStyle = '#ffffff';
  g.fillText(name, 128, 24);

  g.fillStyle = 'rgba(0,0,0,0.6)'; bar(g, BAR_X, BAR_W);
  g.fillStyle = 'rgba(255,255,255,0.85)'; bar(g, BAR_X, BAR_W * lag / 100);
  g.fillStyle = col; bar(g, BAR_X, BAR_W * hp / 100);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 1.5;
  g.beginPath();
  if (g.roundRect) g.roundRect(BAR_X, BAR_Y, BAR_W, BAR_H, 3); else g.rect(BAR_X, BAR_Y, BAR_W, BAR_H);
  g.stroke();

  // pips packed left to right, in the fixed order of STATUS
  for (let i = 0, n = 0; i < STATUS.length; i++) {
    if (!(bits & (1 << i))) continue;
    g.fillStyle = PIP_COL[STATUS[i]];
    g.beginPath();
    g.arc(PIP_X + n * PIP_DX, PIP_Y, PIP_R, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1; g.stroke();
    n++;
  }
  if (fin) { g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'right'; g.fillStyle = '#ffb49a'; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 3; g.strokeText('FINISH', BAR_X + BAR_W, 60); g.fillText('FINISH', BAR_X + BAR_W, 60); }
  p.tex.needsUpdate = true;
}

function makePlate(f) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 20;
  sprite.visible = false;
  return { sprite, tex, mat, g: canvas.getContext('2d'), lag: hp100(f.hp), key: '', seen: 0 };
}

// opts.finishable(f) -> bool (the HUD's rule for a foe that can be finished now): such a plate gets a red frame and FINISH
export function createNameplates(scene, ctx, opts = {}) {
  const group = new THREE.Group();
  group.name = 'nameplates';
  scene.add(group);
  const plates = new Map();
  let frame = 0;

  function drop(id, p) { group.remove(p.sprite); p.tex.dispose(); p.mat.dispose(); plates.delete(id); }

  function colorOf(f) {
    const m = ctx.match, st = m && m.state;
    if (st && st.mode === 'teams') {
      let t = f.team;
      if (m && typeof m.teamOf === 'function') { try { t = m.teamOf(f); } catch { /* keep f.team */ } }
      if (Number.isFinite(t)) return TEAM_COL[((t % 2) + 2) % 2];
    }
    const e = EL && EL[f.el];
    return e && typeof e.color === 'string' ? e.color : EL_COL[f.el] || '#ffffff';
  }

  function update(dt) {
    dt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const fs = Array.isArray(ctx.fighters) ? ctx.fighters : null, me = ctx.me, cam = ctx.cam;
    frame++;
    if (fs && cam) for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (!f || f.id == null || f === me) continue;
      let p = plates.get(f.id);
      if (!p) { p = makePlate(f); plates.set(f.id, p); group.add(p.sprite); }
      p.seen = frame;
      const hp = hp100(f.hp);
      if (p.lag > hp) p.lag = Math.max(hp, p.lag - LAG_SPEED * dt); else p.lag = hp;

      if (typeof f.headPos === 'function') f.headPos(head);
      else if (f.b) head.set(f.b.x, f.b.y + 1.7, f.b.z);
      else { p.sprite.visible = false; continue; }
      const x = head.x, y = head.y + HEAD_UP, z = head.z;
      const dx = x - cam.position.x, dy = y - cam.position.y, dz = z - cam.position.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const vis = f.alive !== false && d < MAX_VIEW && Number.isFinite(d);
      p.sprite.visible = vis;
      if (!vis) continue;
      p.sprite.position.set(x, y, z);
      const s = K * Math.pow(Math.max(D_MIN, Math.min(D_MAX, d)), P);
      p.sprite.scale.set(s * 4, s, 1);
      let fin = false; if (typeof opts.finishable === 'function') { try { fin = !!opts.finishable(f); } catch { /* the rule's data is late */ } }
      const name = nameOf(f), col = colorOf(f), bits = bitsOf(f.status), lag = Math.round(p.lag), h = Math.round(hp);
      const key = name + '|' + h + '|' + lag + '|' + bits + '|' + col + (fin ? '|F' : '');
      if (key !== p.key) { p.key = key; draw(p, name, h, lag, col, bits, fin); }
    }
    // fighters that left (and our own record, if it was ever drawn) lose their plate
    plates.forEach((p, id) => { if (p.seen !== frame) drop(id, p); });
  }

  return {
    group,
    update,
    setVisible(on) { group.visible = !!on; },
    dispose() { plates.forEach((p, id) => drop(id, p)); scene.remove(group); },
  };
}
