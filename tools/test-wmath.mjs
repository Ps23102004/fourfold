// tools/test-wmath.mjs: the helpers Qwen wrote (public/js/wmath.js), checked against the spec given to it.
import assert from 'node:assert/strict';
import { clamp01, comboWindowLeft, bufferFull } from '../public/js/wmath.js';
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
ok(clamp01(.5) === .5 && clamp01(-3) === 0 && clamp01(7) === 1 && clamp01(0) === 0 && clamp01(1) === 1, 'clamp01 inside, below, above, the ends');
ok(clamp01(NaN) === 0 && clamp01(undefined) === 0 && clamp01(Infinity) === 1 && clamp01(-Infinity) === 0, 'clamp01: NaN and undefined are 0, infinities clamp');
ok(comboWindowLeft(10, 9.8, .55) > .34 && comboWindowLeft(10, 9.8, .55) < .36, 'comboWindowLeft: time left of the window');
ok(comboWindowLeft(10, 9, .55) === 0 && comboWindowLeft(10, 10, 0) === 0, 'comboWindowLeft: never below 0');
ok(comboWindowLeft(10, NaN, .55) === 0 && comboWindowLeft(10, undefined, .55) === 0 && comboWindowLeft(10, Infinity, .55) === 0 && comboWindowLeft(NaN, 1, .55) === 0, 'comboWindowLeft: a last time that is not finite (or a NaN now) is 0');
ok(bufferFull(6, 6) && bufferFull(7, 6) && !bufferFull(5, 6) && !bufferFull(0, 1), 'bufferFull');
console.log(`\nall wmath checks passed (${n})`);
