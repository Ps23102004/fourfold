// FOURFOLD: what a blow feels like, by weapon weight (docs/ROUND8-WEAPONS.md section 4). Pure helpers; main.js and vfx.js read them.
// w8 is the weapon's weight class 1 (light) .. 3 (heavy); anything else counts as light. cn is the combo hit count.
const cls = (w8) => (w8 === 2 || w8 === 3 ? w8 : 1);

// seconds the models' animation freezes on a landed blow: 0.03 / 0.045 / 0.06 by weight, +0.03 on a finisher, +0.02 from the tenth hit, never over 0.1
export const hitStop = (w8, finisher, cn) => {
  const w = cls(w8);
  let t = w === 1 ? 0.03 : w === 2 ? 0.045 : 0.06;
  if (finisher) t += 0.03;
  if (cn >= 10) t += 0.02;
  return Math.min(t, 0.1);
};
// camera shake of a landed blow (added to the shake the swing already made): 0.05 / 0.09 / 0.13, x1.8 on a finisher, at most 0.3
export const shakeFor = (w8, finisher) => Math.min(0.3, (0.05 + 0.04 * (cls(w8) - 1)) * (finisher ? 1.8 : 1));
// a playback rate for the swing and hit sounds so a long mash does not repeat one pitch: 1 for no count, else 0.92 .. 1.04 in steps of 0.03
export const swingRate = (cn) => (Number.isFinite(cn) && cn > 0 ? 0.92 + 0.03 * (cn % 5) : 1);
