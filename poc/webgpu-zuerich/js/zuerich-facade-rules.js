// #1485: facade rules by GWR era (era, category, window bays, storeys) -- pure, no three.js, no DOM. Unit-tested with `node --test tests/*.test.mjs`.
// Units m. A building without a GWR row is era 'unknown': a neutral look, never a guessed era.
export const ERAS = ['pre1850', 'gruenderzeit', 'interwar', 'postwar', 'modern', 'unknown'];
export const BAY_WIDTH = { pre1850: 2.6, gruenderzeit: 3.0, interwar: 3.2, postwar: 3.6, modern: 4.0, unknown: 3.2 };
export const MIN_BAY = 2.2;

// #1572: storey heights in metres by era. `shop` is the ground storey of a house with shops in it (category 'mixed'), `flat` the
// ground storey of any other house, `upper` what a storey above it aims for. An old-town house has low storeys over a shop.
export const STOREY_HEIGHTS = {
  pre1850: { shop: 3.4, flat: 3.0, upper: 2.8 },
  gruenderzeit: { shop: 4.0, flat: 3.5, upper: 3.3 },
  interwar: { shop: 3.8, flat: 3.3, upper: 3.1 },
  postwar: { shop: 3.6, flat: 3.0, upper: 2.9 },
  modern: { shop: 4.0, flat: 3.4, upper: 3.3 },
  unknown: { shop: 3.4, flat: 3.1, upper: 3.0 }
};
export const MIN_UPPER_STOREY = 2.3;   // m: under this a storey is no storey
const UPPER_STRETCH = 1.2;             // an upper storey grows to this times its era's height before a frieze takes the rest
const SINGLE_STOREY_MAX = 4.2;         // m: the ground storey of a house with nothing above it
const GROUND_STRETCH = 0.5;            // m a ground storey grows by before a frieze is left under the eaves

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

/**
 * #1572: the storeys of a wall `height` metres to the eaves: { ground, upper, upperCount, rowsTop } -- the ground storey's height,
 * the height of each of the `upperCount` storeys over it, and where the top one ends (`rowsTop`, at the eaves or a frieze under
 * them). The ground storey keeps its era's height (up to half a metre more where the storeys above are already tall) and the
 * upper storeys share the rest.
 */
export function storeyLayout(height, era, category) {
  const heights = STOREY_HEIGHTS[era] ?? STOREY_HEIGHTS.unknown;
  const ground = category === 'mixed' ? heights.shop : heights.flat;
  const rest = height - ground;
  if (rest < MIN_UPPER_STOREY) {
    const single = Math.min(height, SINGLE_STOREY_MAX);
    return { ground: single, upper: heights.upper, upperCount: 0, rowsTop: single };
  }
  let upperCount = Math.max(1, Math.round(rest / heights.upper));
  if (rest / upperCount < MIN_UPPER_STOREY) upperCount--;
  const upper = Math.min(rest / upperCount, heights.upper * UPPER_STRETCH);
  const tallGround = ground + Math.min(rest - upperCount * upper, GROUND_STRETCH);
  return { ground: tallGround, upper, upperCount, rowsTop: tallGround + upperCount * upper };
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
// the ground storey. `offset` is how far up the wall it starts (the ground storey of `layout`, a storeyLayout), `v0` the share
// of the texture's height that showed the ground floor and is cut off. null: one storey, nothing above it.
export function photoBand(height, layout) {
  if (layout.upperCount < 1) return null;
  return { offset: layout.ground, v0: layout.ground / height };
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
