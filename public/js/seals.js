// Floor tiles for seams: 1.2 m squares where a fighter standing beside a wall had no ground at all and fell out of the court
// (found by the crowd test, tools/crowd/holes2.mjs: a fighter placed on the cell fell more than 3 m in 1.5 s). [x0, x1, z0, z1, top of the patch].
// Each patch is flush with the lowest floor around it. Kailash's crevasse, Samudra's tide channel and the slot in Naraka's north wall grow when patched cell by cell, so they look designed and are left as they are.
export const SEALS = {
  mandir: [[-30.1, -28.9, -4.1, -2.9, 0], [-30.1, -28.9, 2.9, 4.1, 0]],
  swarga: [[-39.1, -37.9, 7.9, 9.1, 1.5], [-39.1, -37.9, 8.9, 10.1, 1.5], [-38.1, -36.9, 7.9, 9.1, 1.5], [-38.1, -36.9, 8.9, 10.1, 1.5], [-35.1, -33.9, -3.1, -1.9, 0], [-35.1, -33.9, 1.9, 3.1, 0], [-37.1, -35.9, 7.9, 9.1, 1.5], [-37.1, -35.9, 8.9, 10.1, 1.5]],
};
// Each arena draws a tile (vbox) and adds the matching collision (cbox) for every entry, so nothing walkable is invisible.
