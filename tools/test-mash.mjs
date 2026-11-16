// tools/test-mash.mjs: mashing Strike at a standing foe gives strings from up to ~3.8 m (strike assist), bolts beyond (tools/mash.mjs).
import assert from 'node:assert/strict';
import { mash } from './mash.mjs';
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); console.log('ok  ', m); };
for (const el of ['fire', 'water', 'earth', 'wind', 'storm', 'shade']) {
  for (const dist of [1.6, 2.4, 3.2, 3.6]) {
    for (const hz of [4, 8]) {
      const r = mash({ el, dist, hz });
      ok(r.blows >= 6 && r.shots <= 2, `${el} ${dist} m ${hz} Hz: blows ${r.blows}, bolts ${r.shots} (a foe knocked out of reach may cost a bolt or two)`);
      ok(r.finishers >= 1 || hz === 4, `${el} ${dist} m ${hz} Hz: a finisher comes out (${r.finishers})`);
    }
  }
  const far = mash({ el, dist: 5.8 });
  ok(far.blows === 0 && far.shots >= 6, `${el} 5.8 m: still the ranged string (${far.shots} bolts)`);
  const off = mash({ el, dist: 3, yawOff: 1.4 });
  ok(off.blows === 0, `${el}: facing 80 degrees away from the foe: no blows`);
}
console.log(`\nall mash checks passed (${n})`);
