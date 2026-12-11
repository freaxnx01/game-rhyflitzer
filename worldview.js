// #1802: the WorldView contract -- the member list every world implementation answers, and the checks a view
// is held to before anyone may ask it a question. The Zürich PoC's WorldView (poc/webgpu-zuerich/js/zuerich-worldview.js)
// is the base of this list; phase 3 of Rhyflitzer 2 makes the Zürich view satisfy all of it. Pure: no three.js,
// no DOM, so node --test imports this.

/**
 * What the game asks of the world it drives in. The queries must stay synchronous; heights are metres, y up.
 * @typedef {object} GameWorldView
 * @property {string} id  the region's id (e.g. 'hochrhein'), for the hub and save keys
 * @property {{x0: number, x1: number, z0: number, z1: number}} box  the car and the flight stay inside it
 * @property {{x0: number, z0: number, dx: number, dz: number, nx: number, nz: number, GW: number, GD: number}} grid  the terrain grid, read-only
 * @property {(x: number, z: number) => number} heightAt  the drawn terrain (the PoC's name for terrainH)
 * @property {(x: number, z: number, y?: number) => number} groundAt  what something at height y stands on
 * @property {(x: number, z: number, y?: number) => (number|null)} waterLevelAt  the water level over (x, z) for something at height y, null if dry
 * @property {(x: number, z: number) => (number|null)} openWaterAt  the open water level at (x, z), null if none
 * @property {(x: number, z: number) => number} roadTopAt  the road's drivable top, terrain where there is no road
 * @property {(x: number, z: number) => number} roadSurfaceAt  the drawn ribbon, -Infinity off it
 * @property {(x: number, z: number) => number} waterDist  metres to the water edge, negative inside it (today's riverDist)
 * @property {(x: number, z: number) => number} coarseHeightAt  the coarse terrain without cut troughs and road fits (today's meshH, which the map shade reads)
 * @property {(x: number, z: number, y?: number) => ({b: object, t: number, osm?: boolean, fill?: boolean, pontoon?: boolean, future?: boolean}|null)} bridgeAt  the deck a thing at height y stands on, opaque except b.kind and t
 * @property {(x: number, z: number) => number} skyGroundAt  what a downward ray from the sky hits at (x, z)
 * @property {(x: number, z: number) => number} heliGroundAt  where the helicopter lands
 * @property {(x: number, z: number) => boolean} roofedAt  whether (x, z) lies under a roof (the hill over the hideout)
 * @property {(x: number, z: number, y: number) => boolean} underHill  whether a thing at (x, z, y) is inside the hill (cave mode)
 * @property {(x: number, z: number) => (number|null)} ceilingAt  the roof over (x, z), null if the sky
 * @property {(x: number, z: number, name?: string, reach?: number, oldOnly?: boolean) => ([number, number]|null)} nearestRoadPoint  the nearest road point within reach, preferring name, skipping modern roads when oldOnly
 * @property {(x: number, z: number, r: number) => Iterable<{r: object, i: number}>} roadSegmentsNear  road segments {r, i} with a point within r of (x, z)
 * @property {(x: number, z: number, r: number) => Iterable<object>} collidersNear  the colliders of the active level with a point within r of (x, z)
 * @property {object} levels  a createLevels() instance: the surface, the rooms and the ring
 */

/** The members every WorldView answers. Everything but id, box, grid and levels answers a call. */
export const WORLD_VIEW_MEMBERS = ['id', 'box', 'grid', 'heightAt', 'groundAt', 'waterLevelAt', 'openWaterAt', 'roadTopAt', 'roadSurfaceAt', 'waterDist', 'coarseHeightAt', 'bridgeAt', 'skyGroundAt', 'heliGroundAt', 'roofedAt', 'underHill', 'ceilingAt', 'nearestRoadPoint', 'roadSegmentsNear', 'collidersNear', 'levels'];

const VALUE_MEMBERS = ['id', 'box', 'grid', 'levels'];
const FUNCTION_MEMBERS = new Set(WORLD_VIEW_MEMBERS.filter((name) => !VALUE_MEMBERS.includes(name)));

// A value member may sit behind a getter whose thunk is not safe to call while the view is being assembled
// (game.js builds WV before the terrain grid exists), so the property being there is what counts for it; a plain
// value counts, as ever, when it is not undefined. A query member must be a function.
function memberMissing(view, name) {
  if (!view) return true;
  if (FUNCTION_MEMBERS.has(name)) return typeof view[name] !== 'function';
  const own = Object.getOwnPropertyDescriptor(view, name);
  return !own || (own.get === undefined && own.value === undefined);
}

/** The members of `names` (by default all of them) that `view` does not answer, in list order. */
export function missingMembers(view, names = WORLD_VIEW_MEMBERS) {
  return names.filter((name) => memberMissing(view, name));
}

/** Returns `view` when it answers every member of `names`, else throws naming what it lacks. */
export function assertWorldView(view, names = WORLD_VIEW_MEMBERS) {
  const missing = missingMembers(view, names);
  if (missing.length) throw new Error(`WorldView lacks: ${missing.join(', ')}`);
  return view;
}
