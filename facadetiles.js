// #1368: photo facade tiles by building type. facadeType() classifies every OSM building into one of six
// types from the data the world file already has (use, palette, roof, h, modern); facadeVariant() picks a
// stable variant from a hash of the OSM id (never rr()/rnd(), which would shift the seeded world colours).
// FACADE_TILES lists which types have tiles; a type missing here keeps drawing with the canvas textures.
// The helpers it needs from index.html (PITCHED, isRowHouse, isBodenacker6) are passed in, so this module
// stays testable under node.

// farm: Hauptstrasse 20 Sisseln from Mapillary (CC BY-SA 4.0, textures/facades/LICENSE.md); the rest waits for photos (#1396)
export const FACADE_TILES = {
  farm: { variants: 1, door: false },
};

// the types, in classifier order (first match wins)
export const FACADE_TYPES = ['public', 'industrial', 'farm', 'house', 'block', 'low'];

// b.use set (school, kindergarten, gym, station, werkhof) beats every palette rule
// b.palette 'industrial' beats the roof rules; pitched splits on b.modern, flat on b.h > 8.
// Not typed (null, always the canvas path): colour-tagged (b.fc), row houses, Bodenackerstrasse 6.
export function facadeType(b, { pitched, isRowHouse, isBodenacker6 }) {
  if (b.fc || isRowHouse(b) || isBodenacker6(b)) return null;
  if (b.use) return 'public';
  if (b.palette === 'industrial') return 'industrial';
  if (pitched.has(b.roof)) return b.modern ? 'house' : 'farm';
  return b.h > 8 ? 'block' : 'low';
}

// a stable integer hash of any OSM id (numbers, negatives, 'w'-prefixed strings) in [0, count)
export function facadeVariant(id, count) {
  let h = 0x811c9dc5;
  for (let i = 0; i < String(id).length; i++) {
    h ^= String(id).charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % count;
}

// the tile a building draws with, or null when it is untyped or its type has no tile (canvas path).
// n is 1-based: the file textures/facades/<type>_<n>.png.
export function tileFor(b, helpers, tiles = FACADE_TILES) {
  const type = facadeType(b, helpers);
  const entry = type && tiles[type];
  if (!entry) return null;
  return { type, n: facadeVariant(b.id, entry.variants) + 1, door: entry.door };
}
