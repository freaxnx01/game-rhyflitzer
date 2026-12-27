// PoC Zürich (#2685): the drawn tram modules as car obstacles. Pure: no three.js, no DOM. Each module is a box
// `length` x TRAM_WIDTH turned by its heading; the car's wall response (zuerich-drive.js pushOutOfRings) pushes the car
// out of it, the tram itself is kinematic and never touched.

export const TRAM_WIDTH = 2.4;          // m, the drawn tram's width
const SAME_LEVEL = 2.5;                 // m: a module this far above or below the car is a deck over it or a street under it

// A module's four corners, a ring in the order pushOutOfRings expects (any consistent winding, as the fountains').
function moduleRing({ x, z, th, length }) {
  const c = Math.cos(th);
  const s = Math.sin(th);
  const a = length / 2;
  const b = TRAM_WIDTH / 2;
  return [[a, b], [a, -b], [-a, -b], [-a, b]].map(([along, across]) => [x + c * along - s * across, z + s * along + c * across]);
}

/**
 * The boxes of the modules within `r` of (x, z) (the box's own reach counted) that are on the car's level `y`:
 * `[ring]`, a ring being `[[x, z] x 4]`. `modules` are `trams.modules` (zuerich-trams.js).
 */
export function tramRingsNear(modules, x, z, r, y) {
  const rings = [];
  for (const module of modules) {
    if (Math.abs(module.y - y) >= SAME_LEVEL) continue;
    const reach = r + Math.hypot(module.length / 2, TRAM_WIDTH / 2);
    if (Math.hypot(module.x - x, module.z - z) > reach) continue;
    rings.push(moduleRing(module));
  }
  return rings;
}

/** The toast after a hit: `Kollision mit Tram (3)` / `Collision with tram (3)`. */
export function tramHitText(lang, count) {
  return lang === 'de' ? `Kollision mit Tram (${count})` : `Collision with tram (${count})`;
}
