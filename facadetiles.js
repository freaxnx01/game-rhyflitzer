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

// #2349: the openings painted in one tile of each wall role (TEX.* in game.js; fac_<type> = the photo tile), frame, sill and
// shutters included, as [x0, x1, y0, y1] shares of the tile, y from its bottom. houseplate.js keeps the house number off
// them: whoever changes the windows of a texture, or adds a photo tile, changes its row here too.
export const WALL_WINDOWS = {
  wall: [[32 / 256, 112 / 256, 38 / 192, 148 / 192], [142 / 256, 222 / 256, 38 / 192, 148 / 192]],
  ownWall: [[20 / 256, 124 / 256, 38 / 192, 148 / 192], [130 / 256, 234 / 256, 38 / 192, 148 / 192]],
  rowHouse: [[96 / 256, 214 / 256, 12 / 128, 106 / 128]],
  hall: [[20 / 256, 236 / 256, 190 / 256, 216 / 256]],
  hallBand: [12, 54, 96, 138, 180, 222].map((x) => [x / 256, (x + 26) / 256, 126 / 256, 196 / 256]),
  fac_farm: [[0.01, 0.495, 0.17, 0.86], [0.51, 0.995, 0.17, 0.86]],
};

// a photo tile without a row counts as window from side to side
export function tileWindows(tile) {
  return WALL_WINDOWS[`fac_${tile.type}`] || [[0, 1, 0.1, 0.9]];
}

// the types, in classifier order (first match wins)
export const FACADE_TYPES = ['public', 'industrial', 'farm', 'house', 'block', 'low'];

// b.use set (school, kindergarten, gym, station, werkhof) beats every palette rule
// b.palette 'industrial' beats the roof rules; pitched splits on the building's age, flat on b.h > 8.
// #1969: b.modern carries two meanings -- the GWR year and "hidden in 1952"; b.eraOut marks the second one
// (every building outside Sisseln), and that says nothing about the age, so a farmhouse out there stays a farm.
// Not typed (null, always the canvas path): colour-tagged (b.fc), row houses, Bodenackerstrasse 6.
// #1340: and the player's own house -- it is painted with its own canvas facade (shutters, window frames).
export function facadeType(b, { pitched, isRowHouse, isBodenacker6 }) {
  if (b.fc || b.own || isRowHouse(b) || isBodenacker6(b)) return null;
  if (b.use) return 'public';
  if (b.palette === 'industrial') return 'industrial';
  if (pitched.has(b.roof)) return b.modern && !b.eraOut ? 'house' : 'farm';
  return b.h > 8 ? 'block' : 'low';
}

// #1629: buildings that draw as a hall although they are under 8 m -- the Schupfart hangar row (OSM w57688327) is
// 5.1 m, so the flat branch's height rule gave it the plastered wall tile with two rows of house windows.
export const HALL_IDS = new Set([57688327]);

// the canvas wall role of a flat-roofed building: the DSM band look for industrial, grey hall cladding for the tall
// ones and the listed halls, plaster with house windows for the rest
export function flatWallRole(b) {
  if (b.palette === 'industrial') return 'hallBand';
  return Math.max(b.h, 3) > 8 || HALL_IDS.has(b.id) ? 'hall' : 'wall';
}

// a hall's cladding spans the whole wall, so its one window strip sits once; every other role keeps the 4 x 3 m tile
export function flatWallTile(role, wallH) {
  return role === 'hall' ? [8, wallH] : [4, 3];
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
