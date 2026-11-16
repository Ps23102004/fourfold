// Import this first in a node test: minimal DOM / canvas so modules that draw canvas textures can load headless.
const ctx2d = new Proxy({}, {
  get: (o, k) => k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} })
    : k === 'measureText' ? () => ({ width: 10 }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : (k in o ? o[k] : () => {}),
  set: (o, k, v) => { o[k] = v; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d, addEventListener() {} }), addEventListener() {}, body: { appendChild() {} } };
globalThis.window ??= globalThis;
globalThis.performance ??= { now: () => Date.now() };
// a net stub for tests: loopback off, records what was sent
export const fakeNet = (host = true) => { const sent = []; return { id: 'me', sent, isHost: () => host, count: () => 1, now: () => Date.now() / 1000, ev(t, d = {}) { sent.push({ ...d, t }); } }; };
export const noop = () => {};
export const fakeFx = { sparks: noop, dust: noop, ring: noop, addShake: noop, shake: 0 };
