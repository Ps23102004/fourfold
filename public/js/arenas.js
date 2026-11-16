// The arenas. Each is its own module with the same contract as arena.js (docs/CONTRACT.md, docs/ROUND3.md):
// export function createArena(scene, renderer) -> the arena object. `file` is relative to public/js/.
export const ARENAS = [
  { id: 'mandir', name: 'Mountain Mandir', file: './arena.js', blurb: 'A temple court above the clouds at dusk.' },
  { id: 'swarga', name: 'Swarga Lok', file: './arena-swarga.js', blurb: "Indra's heaven: marble and gold among the clouds, the wish tree, rainbow bridges." },
  { id: 'naraka', name: 'Naraka', file: './arena-naraka.js', blurb: "Yama's realm: black stone, rivers of fire, the hall of judgment." },
  { id: 'kailash', name: 'Mount Kailash', file: './arena-kailash.js', blurb: 'A frozen lake and a shrine in the high Himalaya.' },
  { id: 'samudra', name: 'Kshira Sagara', file: './arena-samudra.js', blurb: 'A shore temple on the ocean of milk, with the tide coming and going.' },
];
export const arenaById = (id) => ARENAS.find((a) => a.id === id) || ARENAS[0];
