// #1493: the numbers the PoC draws each building from, and the lines the debug panel prints about one. zuerich-buildings.js
// builds its walls and roofs from these same functions, so the panel says what is on screen. Pure: no three.js, no DOM.
import { facadeLookup } from './zuerich-facade-rules.js';
import { heightText } from '../../../debug.js';

export const MIN_HEIGHT = 2.4;
export const GABLE_PITCH = Math.tan((38 * Math.PI) / 180);   // a Swiss gable is steep
export const MAX_RIDGE_RISE = 4.2;                          // capped so a long hall does not grow an absurd roof

/** The eaves height above the ground that the walls are extruded to. */
export const drawnHeight = (building) => Math.max(building.h || MIN_HEIGHT, MIN_HEIGHT);

/** How far the ridge stands above the eaves for a fitted rectangle of this short side. */
export const ridgeRise = (shortSide) => Math.min((shortSide / 2) * GABLE_PITCH, MAX_RIDGE_RISE);

/** A gable is drawn only where the data says gable and gives a fitted rectangle [cx, cz, long, short, angle]. */
export const isGableDrawn = (building) => building.roof === 'gable' && Array.isArray(building.rect) && building.rect.length >= 5;

/** The mean of the ring's vertices: where the building takes its ground height. */
export function ringCentre(ring) {
  let x = 0;
  let z = 0;
  for (const point of ring) {
    x += point[0];
    z += point[1];
  }
  return [x / ring.length, z / ring.length];
}

/** Lowest and highest terrain under the ring's vertices; `ground(x, z)` is the terrain height. */
export function groundRange(ring, ground) {
  const heights = ring.map(([x, z]) => ground(x, z));
  return { lo: Math.min(...heights), hi: Math.max(...heights) };
}

const gwrRow = (gwr, id) => (gwr?.buildings ?? gwr)?.[id] ?? null;

/**
 * What is drawn for `building`, with `base` the terrain height at its centre (the walls stand on it, buried 1.5 m).
 * `options.gwr` is gwr.json, `options.ground` the terrain function (for the footprint's ground range).
 */
export function buildingFacts(building, base, { gwr = {}, ground = () => base } = {}) {
  const height = drawnHeight(building);
  const eaves = base + height;
  const rise = isGableDrawn(building) ? ridgeRise(building.rect[3]) : 0;
  const row = gwrRow(gwr, building.id);
  const { era, category } = facadeLookup(gwr, building.id);
  return {
    id: building.id, base, height, eaves, rise, ridge: eaves + rise, gable: rise > 0,
    year: row && Number.isFinite(row.year) ? row.year : null, era, category,
    ground: groundRange(building.ring, ground)
  };
}

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function wallDistance(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz));
  }
  return best;
}

/** The building the point is inside, else the one with the nearest wall: { building, inside, distance }, or null. */
export function nearestBuilding(buildings, x, z) {
  let best = null;
  for (const building of buildings) {
    if (insideRing(x, z, building.ring)) return { building, inside: true, distance: 0 };
    const distance = wallDistance(x, z, building.ring);
    if (!best || distance < best.distance) best = { building, inside: false, distance };
  }
  return best;
}

const m1 = (value) => value.toFixed(1);

/** The panel lines for a nearestBuilding() hit and its buildingFacts(). */
export function buildingLines(found, facts) {
  if (!found || !facts) return ['bldg —'];
  const { building } = found;
  const where = found.inside ? 'innen' : `${m1(found.distance)} m`;
  const roof = facts.gable
    ? `First +${m1(facts.rise)} m → ${m1(facts.ridge)} m`
    : `Flachdach (${building.roof || 'ohne roof-Tag'})`;
  const gwr = facts.year === null && facts.era === 'unknown'
    ? 'kein GWR'
    : `GWR ${facts.year ?? '—'} · ${facts.era} · ${facts.category}`;
  return [
    `bldg ${building.id} · ${where}`,
    `h ${heightText(building)}`,
    `roof ${building.roof ?? '—'}`,
    `Boden ${m1(facts.base)} m (Mitte) · Fuss ${m1(facts.ground.lo)}…${m1(facts.ground.hi)}`,
    `Traufe ${m1(facts.eaves)} m (${m1(facts.height)} m hoch)`,
    roof,
    gwr
  ];
}
