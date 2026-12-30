// #1493: the numbers the PoC draws each building from, and the lines the debug panel prints about one. zuerich-buildings.js
// builds its walls and roofs from these same functions, so the panel says what is on screen. Pure: no three.js, no DOM.
import { facadeLookup } from './zuerich-facade-rules.js';
import { heightText } from '../../../debug.js';
import { gwrLine } from './zuerich-gwr-names.js';
import { hasRoofMesh } from './zuerich-roof-mesh.js';

export const MIN_HEIGHT = 2.4;
export const GABLE_PITCH = Math.tan((38 * Math.PI) / 180);   // a Swiss gable is steep
export const MAX_RIDGE_RISE = 4.2;                          // capped so a long hall does not grow an absurd roof

/** The eaves height above the ground that the walls are extruded to. */
export const drawnHeight = (building) => Math.max(building.h || MIN_HEIGHT, MIN_HEIGHT);

/** How far the ridge stands above the eaves for a fitted rectangle of this short side. */
export const ridgeRise = (shortSide) => Math.min((shortSide / 2) * GABLE_PITCH, MAX_RIDGE_RISE);

/** A gable is drawn only where the data says gable and gives a fitted rectangle [cx, cz, long, short, angle]. */
export const isGableDrawn = (building) => building.roof === 'gable' && Array.isArray(building.rect) && building.rect.length >= 5;

/** How far the roof the page draws stands above the eaves: a baked mesh's `rr` (#1661), a drawn gable's ridge rise, else 0. */
export const drawnRise = (building) => (hasRoofMesh(building) ? building.rr : isGableDrawn(building) ? ridgeRise(building.rect[3]) : 0);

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

const FOOT_STEP = 4;          // m between ground samples along a footprint edge
export const PLINTH_MARGIN = 0.3;   // m the walls reach below the lowest ground under the footprint
const BURIED = 1.5;           // m the walls are always buried below the centre height

/** The ring's vertices plus a point about every `step` metres along each edge: where the terrain is read for the foot. */
export function footprintSamples(ring, step = FOOT_STEP) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < parts; k++) out.push([ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
  }
  return out;
}

/** Lowest and highest terrain under the footprint (vertices and points along the edges); `ground(x, z)` is the terrain height. */
export function groundRange(ring, ground) {
  const heights = footprintSamples(ring).map(([x, z]) => ground(x, z));
  return { lo: Math.min(...heights), hi: Math.max(...heights) };
}

/** Where the walls start: the centre height buried 1.5 m, or the lowest ground under the footprint minus a margin if that is lower. */
export const plinthBase = ({ base, ground }) => Math.min(base - BURIED, ground.lo - PLINTH_MARGIN);

export const PHOTO_MIN_WALL = 3;   // m: a photo or a derived street wall needs a wall to hang on (#1576: moved from zuerich-building-plan.js)

function pointToSegment(px, pz, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

// #2845: a segment whose box lies farther off than the nearest one so far is not measured (most of a tile's streets, for a wall)
const FARTHER = 1e-6;   // m
function distanceToStreet(px, pz, streetPieces) {
  let best = Infinity;
  for (const pts of streetPieces) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const reach = best + FARTHER;
      if ((a[0] > px + reach && b[0] > px + reach) || (a[0] < px - reach && b[0] < px - reach)
        || (a[1] > pz + reach && b[1] > pz + reach) || (a[1] < pz - reach && b[1] < pz - reach)) continue;
      best = Math.min(best, pointToSegment(px, pz, a, b));
    }
  }
  return best;
}

/** The footprint edge (index into the outward ring) whose middle is nearest the street, or -1 without a usable wall. */
export function streetEdge(ring, streetPieces) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const from = ring[i];
    const to = ring[(i + 1) % ring.length];
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < PHOTO_MIN_WALL) continue;
    const distance = distanceToStreet((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, streetPieces);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/**
 * #1576: the origin of the storey grid -- the lowest ground along the wall that faces the street, never above the centre
 * height (`base`) and never below the lowest ground under the footprint; `base` itself without a usable street edge.
 * `streetPieces` are the polylines of the streets around the house, `ground(x, z)` the terrain. `lo` (optional) is the
 * lowest ground under the footprint when the caller has it already (buildingPlan samples it for the plinth); without it
 * the range is sampled here.
 */
export function streetDatum({ ring, base, streetPieces, ground, lo = null }) {
  const edge = streetEdge(ring, streetPieces);
  if (edge < 0) return base;
  const wall = [ring[edge], ring[(edge + 1) % ring.length]];
  const lowest = Math.min(...footprintSamples(wall).map(([x, z]) => ground(x, z)));
  return Math.max(lo ?? groundRange(ring, ground).lo, Math.min(base, lowest));
}

const gwrRow = (gwr, id) => (gwr?.buildings ?? gwr)?.[id] ?? null;

/**
 * What is drawn for `building`, with `base` the terrain height at its centre (the walls reach down to `ground.lo`, see plinthBase).
 * `options.gwr` is gwr.json, `options.ground` the terrain function (for the footprint's ground range).
 */
export function buildingFacts(building, base, { gwr = {}, ground = () => base } = {}) {
  const height = drawnHeight(building);
  const eaves = base + height;
  const rise = drawnRise(building);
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

const SECTORS = ['vorne', 'rechts vorne', 'rechts', 'rechts hinten', 'hinten', 'links hinten', 'links', 'links vorne'];

/**
 * Where `to` ([x, z]) lies as seen from a car at `from` heading `heading` (the game's convention: forward = (cos th, sin th),
 * the right-hand side is (-sin th, cos th), z grows to the south): one of eight words, `rechts vorne` and so on.
 */
export function directionWord(from, heading, to) {
  const dx = to[0] - from.x;
  const dz = to[1] - from.z;
  const ahead = dx * Math.cos(heading) + dz * Math.sin(heading);
  const right = -dx * Math.sin(heading) + dz * Math.cos(heading);
  const sector = Math.round(Math.atan2(right, ahead) / (Math.PI / 4));
  return SECTORS[((sector % 8) + 8) % 8];
}

/** The panel lines for a nearestBuilding() hit (optionally with a `direction` word) and its buildingFacts(). */
export function buildingLines(found, facts) {
  if (!found || !facts) return ['bldg —'];
  const { building } = found;
  const distance = `${m1(found.distance)} m`;
  const where = found.inside ? 'innen' : found.direction ? `${found.direction}, ${distance}` : distance;
  const roof = facts.gable
    ? `First +${m1(facts.rise)} m → ${m1(facts.ridge)} m`
    : `Flachdach (${building.roof || 'ohne roof-Tag'})`;
  return [
    gwrLine(facts),
    `bldg ${building.id} · ${where}`,
    `h ${heightText(building)}`,
    `roof ${building.roof ?? '—'}`,
    `Boden ${m1(facts.base)} m (Mitte) · Fuss ${m1(facts.ground.lo)}…${m1(facts.ground.hi)}`,
    `Traufe ${m1(facts.eaves)} m (${m1(facts.height)} m hoch)`,
    roof
  ];
}
