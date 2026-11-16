// FOURFOLD — metered auto exposure: pure maths on scene-linear (pre-bloom, pre-tone-map) luminance. EV = stops, multiplier = 2 ** ev.
// key: target log-average luminance (mid grey); lo/hi: per-sample log2 clamp, so one lamp or bolt counts at most 2^hi;
// strength: share of the metered difference corrected (1 = every scene lands on the key; < 1 keeps bright realms brighter);
// centre: how much the edge counts less than the middle; tauDark/tauBright: adaptation time constants (s); maxRate: EV per second.
export const DEFAULTS = { key: 0.18, minEV: -2.5, maxEV: 0, lo: -10, hi: 3, centre: 0.6, tauDark: 1.1, tauBright: 2.2, maxRate: 1.5, strength: 1 };

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function lumaOf(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }

// px: flat RGBA of w*h pixels; mask (optional): w*h weights 0..1. Returns the centre-weighted log-average luminance.
export function meterTiles(px, w, h, mask) {
  let sw = 0, sl = 0;
  const n = w * h;
  if (!px || !(n > 0) || px.length < n * 4) return { key: NaN, weight: 0, valid: false };
  for (let j = 0; j < h; j++) {
    const v = (j + 0.5) / h - 0.5;
    for (let i = 0; i < w; i++) {
      const k = j * w + i, y = lumaOf(px[k * 4], px[k * 4 + 1], px[k * 4 + 2]);
      if (!Number.isFinite(y) || y < 0) continue;
      const u = (i + 0.5) / w - 0.5;
      let wgt = 1 - DEFAULTS.centre * Math.min(1, (u * u + v * v) * 4);
      if (mask) wgt *= Number.isFinite(mask[k]) ? clamp(mask[k], 0, 1) : 0;
      if (!(wgt > 0)) continue;
      sw += wgt; sl += wgt * clamp(Math.log2(Math.max(y, 2 ** DEFAULTS.lo)), DEFAULTS.lo, DEFAULTS.hi);
    }
  }
  const valid = sw > 1e-6;
  return { key: valid ? 2 ** (sl / sw) : NaN, weight: sw, valid };
}

// the EV that brings keyLum to the key, plus opts.bias stops, clamped; NaN for an unusable meter (the caller holds)
export function targetEV(keyLum, opts) {
  const o = { ...DEFAULTS, ...opts }, bias = (opts && Number.isFinite(opts.bias)) ? opts.bias : 0;
  if (!Number.isFinite(keyLum) || !(keyLum > 0)) return NaN;
  return clamp(o.strength * Math.log2(o.key / keyLum) + bias, o.minEV, o.maxEV);
}

// Highlight guard: the share of the metered texels that would sit past the tone map's shoulder once exposed by `mult`
// (scene-linear luminance times the exposure multiplier above `hot`), as stops to take off: none while under `share0` of
// the frame, rising to `maxEV` at `share1`. A big lamp-lit fighter, a sunlit marble wall or a bright sea filling the view
// pulls the picture down; a spark, a lamp flame or the moon (a few texels) does not. lum: flat RGBA as meterTiles reads.
export const HIGHLIGHT = { hot: 2.2, share0: 0.03, share1: 0.12, maxEV: 0.6 };
export function highlightPull(lum, w, h, mult, opts) {
  const o = { ...HIGHLIGHT, ...opts }, n = w * h;
  if (!lum || !(n > 0) || lum.length < n * 4 || !(mult > 0)) return 0;
  let seen = 0, hot = 0;
  for (let i = 0; i < n; i++) { const y = lum[i * 4]; if (!Number.isFinite(y) || y < 0) continue; seen++; if (y * mult > o.hot) hot++; }
  if (!seen) return 0;
  return o.maxEV * clamp((hot / seen - o.share0) / (o.share1 - o.share0), 0, 1);
}

// median of the finite values (NaN when none): a flash shorter than half the window never reaches the target
export function median(list) {
  const a = (list || []).filter(Number.isFinite).sort((p, q) => p - q), n = a.length;
  return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : NaN;
}

export function makeState(ev) { const e = Number.isFinite(ev) ? ev : 0; return { ev: e, target: e }; }

// one frame of eye adaptation toward the last valid target; exponential, rate-limited, never NaN
export function stepExposure(state, target, dt, opts) {
  const o = { ...DEFAULTS, ...opts };
  if (Number.isFinite(target)) state.target = clamp(target, o.minEV, o.maxEV);
  if (!Number.isFinite(dt) || dt <= 0) return state.ev;
  dt = Math.min(dt, 0.25);
  const tau = state.target < state.ev ? o.tauDark : o.tauBright;
  let step = (state.target - state.ev) * (1 - Math.exp(-dt / tau));
  step = clamp(step, -o.maxRate * dt, o.maxRate * dt);
  state.ev = clamp(state.ev + step, o.minEV, o.maxEV);
  return state.ev;
}
