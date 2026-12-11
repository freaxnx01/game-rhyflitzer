/* #1804: the contract between the game and the world it drives in (#1802). Every world query the game makes goes
   through one object of this shape, so a second world (Zürich) can answer the same questions as the Hochrhein.

   The PoC's WorldView (poc/webgpu-zuerich/js/zuerich-worldview.js) is the base of these names -- `box`, `heightAt`
   and `grid` are its; phase 3 makes the Zürich view satisfy this list. Pure: no three.js, no DOM.

   @typedef {object} GameWorldView
   @property {string} id  the world's region id
   @property {{x0: number, x1: number, z0: number, z1: number}} box  the world's bounds in metres
   @property {{x0: number, z0: number, dx: number, dz: number, nx: number, nz: number, GW: number, GD: number}} grid
     the terrain grid, read-only
   @property {(x: number, z: number) => number} heightAt  the drawn terrain (the PoC's name)
   @property {(x: number, z: number, y?: number) => number} groundAt  what a thing at height y stands on
   @property {(x: number, z: number, y?: number) => (number|null)} waterLevelAt  the water surface for a thing at y, null on land or on a deck
   @property {(x: number, z: number) => (number|null)} openWaterAt  the water surface whether or not a deck spans it
   @property {(x: number, z: number) => number} roadTopAt  the higher of the terrain and the drawn road ribbon
   @property {(x: number, z: number) => number} roadSurfaceAt  the drawn ribbon alone, -Infinity off it
   @property {(x: number, z: number) => number} waterDist  metres to the water edge, negative inside
   @property {(x: number, z: number) => number} coarseHeightAt  the coarse terrain, without cut troughs and road fits (the map shade reads it)
   @property {(x: number, z: number, y?: number) => ({b: object, t: number, osm?: boolean, fill?: boolean, pontoon?: boolean, future?: boolean}|null)} bridgeAt
     the deck under a thing at y; opaque to callers except `b.kind` and `t`
   @property {(x: number, z: number) => number} skyGroundAt  what a downward ray from the sky lands on
   @property {(x: number, z: number) => number} heliGroundAt  what a helicopter lands on
   @property {(x: number, z: number) => boolean} roofedAt  whether something is drawn over (x, z)
   @property {(x: number, z: number, y: number) => boolean} underHill  whether a thing at y is inside the hill
   @property {(x: number, z: number) => (number|null)} ceilingAt  the ceiling over (x, z), null where there is none
   @property {(x: number, z: number, name: (string|undefined), reach: number, oldOnly?: boolean) => ([number, number]|null)} nearestRoadPoint
     the nearest point on a road within reach, the wanted name first
   @property {(x: number, z: number, r: number) => Iterable<{r: object, i: number}>} roadSegmentsNear  road segments near (x, z)
   @property {(x: number, z: number, r: number) => Iterable<object>} collidersNear  the active level's colliders near (x, z)
   @property {object} levels  a createLevels() instance: the surface and the levels below it
 */

export const WORLD_VIEW_MEMBERS = ['id', 'box', 'grid', 'heightAt', 'groundAt', 'waterLevelAt', 'openWaterAt',
  'roadTopAt', 'roadSurfaceAt', 'waterDist', 'coarseHeightAt', 'bridgeAt', 'skyGroundAt', 'heliGroundAt', 'roofedAt',
  'underHill', 'ceilingAt', 'nearestRoadPoint', 'roadSegmentsNear', 'collidersNear', 'levels'];

// the members that carry a value; every other member has to be callable
export const WORLD_VIEW_VALUES = ['id', 'box', 'grid', 'levels'];

/** The contract members `view` does not have. @returns {string[]} */
export function missingMembers(view, names = WORLD_VIEW_MEMBERS) {
  return names.filter((name) => WORLD_VIEW_VALUES.includes(name) ? view[name] === undefined : typeof view[name] !== 'function');
}

/** `view` itself once it satisfies the contract, else an Error naming every member it lacks. */
export function assertWorldView(view, names = WORLD_VIEW_MEMBERS) {
  const missing = missingMembers(view, names);
  if (missing.length) throw new Error(`WorldView lacks: ${missing.join(', ')}`);
  return view;
}
