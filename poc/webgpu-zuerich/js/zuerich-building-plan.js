// #1547: what zuerich-buildings.js draws for one building, worked out before any geometry: the outward ring, the ground and
// heights, the facade group and whether the house gets derived walls (#1504), and which wall set shows in which facade mode.
// The patrol's checks (zuerich-patrol-checks.js) read the same plan. Pure: no three.js, no DOM.
import { facadeLookup, storeys } from './zuerich-facade-rules.js';
import { drawnHeight, groundRange, plinthBase, ringCentre } from './zuerich-building-facts.js';

const PHOTO_STREET = 'Limmatquai';
const PHOTO_MIN_WALL = 3;    // m: a photo or a derived street wall needs a wall to hang on

/**
 * The limits a WebGPU device has when nothing more is asked for, and three.js asks for nothing more: a pipeline whose vertex
 * state needs more buffers is invalid and its mesh is not drawn at all (#1547: the derived walls needed 9). The WebGL2 test path
 * (`?webgl=1`) allows more, so the walls are held to these limits whichever backend draws them.
 */
export const WEBGPU_LIMITS = { buffers: 8, attributes: 16 };

/**
 * The vertex buffers of the two wall meshes, one inner list per buffer: a list of several names is one interleaved buffer.
 * `facade` = (bay width, storey height, seed); `wallTop` = eaves over the facade's ground; the four derived look vectors
 * (zuerich-facades.js) ride in one buffer.
 */
export const WALL_BUFFERS = {
  procedural: [['position'], ['normal'], ['uv'], ['facade'], ['wallTop']],
  derived: [['position'], ['normal'], ['uv'], ['facade'], ['wallTop'], ['dPlaster', 'dFrame', 'dShutter', 'dShape']]
};

/** How many vertex buffers and attributes a buffer layout (as WALL_BUFFERS) binds. */
export const layoutSize = (layout) => ({ buffers: layout.length, attributes: layout.flat().length });

/** A mesh with `size` ({ buffers, attributes }) can be drawn within `limits`. */
export const fitsLimits = (size, limits = WEBGPU_LIMITS) => size.buffers <= limits.buffers && size.attributes <= limits.attributes;

/** The wall set of a planned house that shows in facade `mode`: the derived walls replace the procedural ones in 'derived'. */
export const shownWallSet = (plan, mode) => (mode === 'derived' && plan.derived ? 'derived' : 'procedural');

function pointToSegment(px, pz, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

function distanceToStreet(px, pz, streetPieces) {
  let best = Infinity;
  for (const pts of streetPieces) {
    for (let i = 1; i < pts.length; i++) best = Math.min(best, pointToSegment(px, pz, pts[i - 1], pts[i]));
  }
  return best;
}

/** The polylines of the street the photos were taken on. */
export function streetPiecesOf(slice) {
  return slice.roads.filter((road) => road.n === PHOTO_STREET).map((road) => road.pts);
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

/** Twice the signed area of a ring in the xz plane; its sign is the winding. */
export function signedArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return sum / 2;
}

/** The ring wound so that walls raised along it face outwards and a cap over it faces up (the ring itself if it already is). */
export function outwardRing(ring) {
  return signedArea(ring) > 0 ? [...ring].reverse() : ring;
}

/**
 * The plan of one building, or null when its ring has under three points. `ground(x, z)` is the terrain height, `gwr` gwr.json,
 * `facadeParams` the parsed facade-params.json (a Map by id), `streetPieces` streetPiecesOf(slice). `derived` is true when the
 * house has photo-derived values and a street wall to fit them to; otherwise it stays procedural in every mode.
 */
export function buildingPlan(building, { ground, gwr = {}, facadeParams = new Map(), streetPieces = [] }) {
  const ring = outwardRing(building.ring);
  if (ring.length < 3) return null;
  const [x, z] = ringCentre(ring);
  const base = ground(x, z);
  const height = drawnHeight(building);
  const { era, category } = facadeLookup(gwr, building.id);
  const look = facadeParams.get(String(building.id)) ?? null;
  const derivedEdge = look ? streetEdge(ring, streetPieces) : -1;
  return {
    id: building.id, ring, x, z, base, height, eaves: base + height,
    // #1531: the walls reach down to the lowest ground under the footprint, so none floats where the terrain falls away
    foot: plinthBase({ base, ground: groundRange(ring, ground) }),
    era, category, storeyHeight: height / storeys(height, era), seed: building.id % 997,
    look, derivedEdge, derived: derivedEdge >= 0
  };
}
