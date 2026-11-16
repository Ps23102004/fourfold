// tools/test-exposure.mjs — the metered auto exposure (public/js/exposure.js) that quality.js drives every frame.
// Steady scenes converge, a flash does not pump the scene, nothing turns NaN, the clamps hold. Numbers come from DEFAULTS.
import { DEFAULTS as D, lumaOf, meterTiles, targetEV, makeState, stepExposure, median, highlightPull, HIGHLIGHT as HL } from '../public/js/exposure.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const W = 64, H = 36;
const fill = (y) => { const a = new Float32Array(W * H * 4); for (let i = 0; i < W * H; i++) a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = y; return a; };

// luminance
ok(near(lumaOf(1, 1, 1), 1), 'lumaOf(white) = 1');
ok(near(lumaOf(0, 1, 0), .7152), 'lumaOf uses Rec.709 weights');

// meter
ok(near(meterTiles(fill(D.key), W, H).key, D.key, 1e-6), 'uniform mid grey meters as mid grey');
{ const a = fill(.1); a[0] = NaN; a[4] = Infinity; a[8] = -5; const m = meterTiles(a, W, H); ok(m.valid && near(m.key, .1, 1e-6), 'NaN, Inf and negative pixels are skipped'); }
{ const a = fill(.1); for (let i = 0; i < 4; i++) a[i] = 1e6; const m = meterTiles(a, W, H);
  ok(m.key > .1 && m.key < .1 * 1.02, 'four blazing pixels (1e6) barely move the key: each counts at most 2^hi'); }
ok(!meterTiles(fill(.1), W, H, new Float32Array(W * H)).valid, 'an all-zero mask is not a valid reading');
ok(!meterTiles(new Float32Array(0), 0, 0).valid && Number.isNaN(meterTiles(null, W, H).key), 'empty input is not valid');
{ const a = fill(.02); let n = 0; for (let j = 12; j < 24; j++) for (let i = 22; i < 42; i++) { const k = j * W + i; a[k * 4] = a[k * 4 + 1] = a[k * 4 + 2] = .5; n++; }
  const flat = 2 ** ((n * Math.log2(.5) + (W * H - n) * Math.log2(.02)) / (W * H));      // the plain log-average
  ok(meterTiles(a, W, H).key > flat * 1.1, 'centre-weighted: a bright middle counts more than in a plain average'); }

// target
ok(near(targetEV(D.key), 0), 'a scene at the key needs EV 0');
ok(near(targetEV(D.key * 2), Math.max(-1, D.minEV)) && near(targetEV(D.key / 2), Math.min(1, D.maxEV)), 'one stop brighter / darker scene: -1 / +1 EV, within the clamp');
ok(targetEV(1e6) === D.minEV && targetEV(1e-9) === D.maxEV, 'target clamps to [minEV, maxEV]');
ok(Number.isNaN(targetEV(0)) && Number.isNaN(targetEV(NaN)) && Number.isNaN(targetEV(-1)), 'an unusable key gives NaN (the caller holds)');
ok(near(targetEV(D.key * 2, { strength: .5 }), -.5), 'strength scales the correction');
ok(near(targetEV(D.key, { bias: -.25 }), -.25), 'bias adds stops');

// adaptation
{ const s = makeState(0); for (let i = 0; i < 60 * 10; i++) stepExposure(s, -1.5, 1 / 60);
  ok(near(s.ev, -1.5, .02), 'a steady brighter scene converges to its target within 10 s'); }
{ const s = makeState(0); for (let i = 0; i < 60; i++) stepExposure(s, -2, 1 / 60); const down = -s.ev;
  ok(down > 0 && down <= D.maxRate * 1 + 1e-9, 'adaptation is rate limited (' + down.toFixed(3) + ' EV in 1 s)');
  const s2 = makeState(-1), u2 = makeState(-1); for (let i = 0; i < 30; i++) { stepExposure(s2, -1.4, 1 / 60); stepExposure(u2, -.6, 1 / 60); }
  ok(-1 - s2.ev > u2.ev + 1, 'getting darker (scene got brighter) is faster than getting brighter'); }
{ // a 0.2 s full-screen flash (lightning, an awakening burst) in an otherwise steady scene: meter every 0.1 s, median of 5
  const s = makeState(-1), hist = []; let maxDev = 0;
  for (let f = 0; f < 600; f++) { const t = f / 60;
    if (f % 6 === 0) { const flash = t >= 3 && t < 3.2; const key = meterTiles(fill(flash ? 40 : D.key * 2), W, H).key; hist.push(targetEV(key)); if (hist.length > 5) hist.shift(); }
    stepExposure(s, median(hist), 1 / 60); if (t > 2) maxDev = Math.max(maxDev, Math.abs(s.ev - -1)); }
  ok(maxDev < .01, 'a 0.2 s flash does not pump the exposure (max deviation ' + maxDev.toFixed(4) + ' EV)'); }
{ const s = makeState(NaN); ok(s.ev === 0, 'makeState(NaN) starts at 0');
  stepExposure(s, NaN, 1 / 60); stepExposure(s, -1, NaN); stepExposure(s, -1, -1); stepExposure(s, Infinity, 1 / 60); stepExposure(s, -1, 1e9);
  ok(Number.isFinite(s.ev) && Number.isFinite(s.target), 'no NaN from NaN / Inf / negative / huge inputs');
  for (let i = 0; i < 2000; i++) stepExposure(s, -99, 1 / 30); ok(s.ev >= D.minEV - 1e-9 && near(s.ev, D.minEV, 1e-3), 'the EV clamp holds at minEV');
  for (let i = 0; i < 2000; i++) stepExposure(s, 99, 1 / 30); ok(s.ev <= D.maxEV + 1e-9 && near(s.ev, D.maxEV, 1e-3), 'the EV clamp holds at maxEV'); }
{ const s = makeState(0); stepExposure(s, -1, 1 / 60); const held = s.target; stepExposure(s, NaN, 1 / 60); ok(s.target === held, 'an invalid reading holds the last target'); }
// highlight guard (2026-11-15): big bright regions pull the exposure down, small ones do not, never NaN
{ const hotN = (share) => { const a = fill(.1), n = Math.round(W * H * share); for (let i = 0; i < n; i++) a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = 4; return a; };
  ok(highlightPull(fill(.1), W, H, 1) === 0, 'guard: a frame with no hot texels is not pulled down');
  ok(highlightPull(hotN(.02), W, H, 1) === 0, 'guard: 2% hot (a lamp flame, the moon) is left alone');
  ok(near(highlightPull(hotN(.5), W, H, 1), HL.maxEV), 'guard: half the frame hot pulls the full maxEV');
  const mid = highlightPull(hotN((HL.share0 + HL.share1) / 2), W, H, 1);
  ok(mid > .4 * HL.maxEV && mid < .6 * HL.maxEV, 'guard: in between, about half the pull');
  ok(highlightPull(hotN(.5), W, H, .4) === 0, 'guard: hot only once exposed (4 x 0.4 = 1.6 is under the shoulder)');
  ok(highlightPull(null, W, H, 1) === 0 && highlightPull(fill(NaN), W, H, 1) === 0 && highlightPull(hotN(.5), W, H, NaN) === 0, 'guard: bad input pulls nothing');
  ok(targetEV(.008, { key: .108, strength: .55, maxEV: .6 }) === .6, 'a dark realm may now be lifted, up to maxEV');
}

ok(near(median([3, NaN, 1, 2]), 2) && near(median([4, 1, 3, 2]), 2.5) && Number.isNaN(median([])), 'median ignores NaN');

// the pipeline module loads (three's addons resolve) and still exports its tiers
const Q = await import('../public/js/quality.js');
ok(Array.isArray(Q.TIERS) && Q.TIERS.length === 4, 'quality.js loads with the exposure meter');

console.log(fails ? `\n${fails} FAILED` : '\nall exposure checks passed');
process.exit(fails ? 1 : 0);
