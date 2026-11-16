// FOURFOLD: three tiny pure helpers (docs/ROUND8-WEAPONS.md). Written by the local Qwen3.8-27B (Splash) on the third attempt (the first two, longer briefs spent
// their whole token budget thinking and returned nothing); checked and wired in by Claude. Used by the controller's input queue and the weapon cards.
export const clamp01 = (v) => Math.min(1, Math.max(0, Number.isNaN(v) ? 0 : v)) || 0;
export const comboWindowLeft = (now, last, window) => Number.isFinite(last) ? (Math.max(0, window - (now - last)) || 0) : 0;
export const bufferFull = (n, max) => n >= max;
