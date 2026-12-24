// #2610: the Pausenplatz of the Sisseln school, an asphalted yard between the Schulhaus, the Turnhalle and the Neues Schulhaus.
// OpenStreetMap has no area for it, so it is one hand-set ring in the Hochrhein world frame, drawn like an OSM car park
// (parkingMeshes in game.js: asphalt draped over the terrain, trees kept off it). Pure: no three.js, no DOM.

// the Hochrhein world's origin (LV95 E, N); a world with another origin has no Sisseln school
const HOCHRHEIN_ORIGIN = { E: 2639781.3458206826, N: 1266787.080520644 };

// clockwise round the open ground: the Neues Schulhaus' north wall, the Turnhalle's stepped west wall, the Schulhaus' east wall
const PAUSENPLATZ_RING = [[1646, -379], [1665.5, -377.5], [1675.8, -376.2], [1677.8, -405.2], [1685, -406], [1685.6, -417], [1648.7, -422], [1645.7, -392]];

export function schoolYards(origin) {
  if (!origin || Math.abs(origin.E - HOCHRHEIN_ORIGIN.E) > 1 || Math.abs(origin.N - HOCHRHEIN_ORIGIN.N) > 1) return [];
  return [{ id: 'pausenplatz-sisseln', ring: PAUSENPLATZ_RING, lines: [], modern: true, tint: '#b0b0b4', step: 2.5, lift: 0.06 }];
}
