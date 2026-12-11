// #1778: the green the maps paint -- parks and gardens, woods and meadows -- from the data the world already has: the tiles' `parks`
// (OSM leisure=park / garden, ground 'grass'; squares of gravel or paving are not green), `forests` and the `meadow` fields. An area is
// { rings: [outline, ...holes] } with rings as [[x, z], ...]. Pure: no DOM, so node --test can load it.

/** Bottom to top: a park lies over the wood or meadow around it. */
export const GREEN_TONES = ['meadow', 'forest', 'park'];

const isRing = (ring) => Array.isArray(ring) && ring.length >= 3;
const areaOf = (item) => (isRing(item?.ring) ? { rings: [item.ring, ...(Array.isArray(item.holes) ? item.holes.filter(isRing) : [])] } : null);
const areasOf = (items) => (Array.isArray(items) ? items.map(areaOf).filter(Boolean) : []);

/** The green areas of a tile's (or the world's) `parks`, `forests` and `fields`, by tone. */
export function greenAreas({ parks, forests, fields }) {
  return {
    meadow: areasOf(Array.isArray(fields) ? fields.filter((field) => field?.kind === 'meadow') : []),
    forest: areasOf(forests),
    park: areasOf(Array.isArray(parks) ? parks.filter((park) => park?.ground === 'grass') : [])
  };
}

/** Several green groups as one. */
export function mergeGreen(groups) {
  return Object.fromEntries(GREEN_TONES.map((tone) => [tone, groups.flatMap((group) => group?.[tone] ?? [])]));
}

/** map.json's `green` ({ tone: [[flat ring, ...], ...] }, a ring as [x0, z0, x1, z1, ...]) back to green areas; a bad document is empty. */
export function unpackGreen(green) {
  const unpackRing = (flat) => (Array.isArray(flat) && flat.length >= 6 ? Array.from({ length: Math.floor(flat.length / 2) }, (_, i) => [flat[2 * i], flat[2 * i + 1]]) : null);
  return Object.fromEntries(GREEN_TONES.map((tone) => [tone, (Array.isArray(green?.[tone]) ? green[tone] : [])
    .map((rings) => ({ rings: (Array.isArray(rings) ? rings : []).map(unpackRing).filter(Boolean) }))
    .filter((area) => area.rings.length > 0)]));
}
