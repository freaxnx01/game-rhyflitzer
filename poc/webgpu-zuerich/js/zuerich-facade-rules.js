// #1485: facade rules by GWR era (era, category, window bays, storeys) -- pure, no three.js, no DOM. Unit-tested with `node --test tests/*.test.mjs`.
// Units m. A building without a GWR row is era 'unknown': a neutral look, never a guessed era.
export const ERAS = ['pre1850', 'gruenderzeit', 'interwar', 'postwar', 'modern', 'unknown'];
export const BAY_WIDTH = { pre1850: 2.6, gruenderzeit: 3.0, interwar: 3.2, postwar: 3.6, modern: 4.0, unknown: 3.2 };
export const MIN_BAY = 2.2;

const OLD_FLOOR = 3.4;
const NEW_FLOOR = 3.0;
const PUBLIC_GKLAS = new Set([1261, 1262, 1263, 1264, 1265, 1272, 1274]);
const ERA_LIMITS = [[1849, 'pre1850'], [1918, 'gruenderzeit'], [1960, 'interwar'], [1990, 'postwar']];

export function eraOf(year) {
  if (!Number.isFinite(year)) return 'unknown';
  const hit = ERA_LIMITS.find(([last]) => year <= last);
  return hit ? hit[1] : 'modern';
}

export function categoryOf(gkat, gklas) {
  if (gkat === 1020) return 'residential';
  if (gkat === 1030 || gkat === 1040) return 'mixed';
  if (gkat === 1060) return PUBLIC_GKLAS.has(gklas) ? 'public' : 'mixed';
  if (gkat === 1010 || gkat === 1080) return 'other';
  return 'unknown';
}

export function fitBays(wallLength, era) {
  if (!Number.isFinite(wallLength) || wallLength <= 0) return { bays: 0, bayWidth: 0 };
  let bays = Math.max(0, Math.round(wallLength / (BAY_WIDTH[era] ?? BAY_WIDTH.unknown)));
  while (bays > 0 && wallLength / bays < MIN_BAY) bays--;
  return { bays, bayWidth: bays ? wallLength / bays : 0 };
}

export function storeys(height, era) {
  const floor = era === 'pre1850' || era === 'gruenderzeit' ? OLD_FLOOR : NEW_FLOOR;
  return Math.max(1, Math.round(height / floor));
}

// gwr is the `buildings` map of data/gwr.json (building id -> {year, gkat, gklas}); the whole file is accepted too
export function facadeLookup(gwr, buildingId) {
  const rows = gwr?.buildings ?? gwr;
  const row = rows?.[buildingId];
  if (!row) return { era: 'unknown', category: 'unknown' };
  return { era: eraOf(row.year), category: categoryOf(row.gkat, row.gklas) };
}

// 'photo' only when the mode asks for it and an accepted crop exists for this building; everything else stays procedural
export function facadeSource(buildingId, photos, mode) {
  return mode === 'photo' && photos && Object.hasOwn(photos, String(buildingId)) ? 'photo' : 'procedural';
}

// #1494: a Mapillary crop shows parked cars, people and signs at street level, so the photo covers only the storeys above
// the ground storey. `offset` is how far up the wall it starts (one storey, as the facade material computes it), `v0`
// the share of the texture's height that showed the ground floor and is cut off. null: one storey, nothing above it.
export function photoBand(height, era) {
  const count = storeys(height, era);
  if (count < 2) return null;
  return { offset: height / count, v0: 1 / count };
}

/**
 * #1543: the photo band of a wall whose window rows start `rowStart` metres up: when that is over the band's own start, the
 * band starts there too and the texture below is cut off with it (the crop runs from v0 at offset to 1 at the eaves). null when
 * nothing of the wall is left for it.
 */
export function photoBandAbove(band, rowStart, height) {
  if (!band || rowStart <= band.offset) return band;
  if (rowStart >= height) return null;
  return { offset: rowStart, v0: band.v0 + ((rowStart - band.offset) / (height - band.offset)) * (1 - band.v0) };
}
