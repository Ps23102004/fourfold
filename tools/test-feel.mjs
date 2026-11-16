// tools/test-feel.mjs: the pure feel helpers (public/js/feel.js).
import assert from 'node:assert/strict';
import { hitStop, shakeFor, swingRate } from '../public/js/feel.js';
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
const near = (a, b) => Math.abs(a - b) < 1e-9;
ok(near(hitStop(1, false, 1), .03) && near(hitStop(2, false, 1), .045) && near(hitStop(3, false, 1), .06), 'hit-stop by weight');
ok(near(hitStop(3, true, 1), .09) && near(hitStop(1, true, 1), .06), 'a finisher adds 0.03');
ok(hitStop(3, true, 12) === .1 && hitStop(3, true, 99) === .1, 'never over 0.1 s');
ok(near(hitStop(1, false, 10), .05) && near(hitStop(1, false, 9), .03), 'the tenth hit adds 0.02');
ok(near(hitStop(9, false, 1), .03) && near(hitStop(undefined, false, undefined), .03) && near(hitStop(null, true, NaN), .06), 'odd weights count as light; odd counts as none');
ok(near(shakeFor(1, false), .05) && near(shakeFor(2, false), .09) && near(shakeFor(3, false), .13) && near(shakeFor(3, true), .234) && shakeFor(3, true) <= .3, 'shake by weight, x1.8 on a finisher');
ok(swingRate(0) === 1 && swingRate(-3) === 1 && swingRate(NaN) === 1 && swingRate(undefined) === 1 && swingRate('x') === 1, 'no count: normal rate');
ok(near(swingRate(1), .95) && near(swingRate(5), .92) && near(swingRate(9), 1.04), 'a different pitch every blow of a string');
for (let c = 1; c < 200; c++) assert.ok(swingRate(c) >= .92 && swingRate(c) <= 1.04);
ok(true, 'the rate stays within 0.92..1.04 for 200 counts');
console.log(`\nall feel checks passed (${n})`);
