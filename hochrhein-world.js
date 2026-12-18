/* #1813: the Hochrhein, assembled once (#1802). The six parts (terrain, surfaces, water, bridges, roads, ground) are
   pure factories that know nothing of each other; this is the only place that wires them together and puts the one
   WorldView (hochrhein-view.js) over them. game.js creates exactly one of these per page load from the loaded data
   (hochrhein-load.js) and asks every world question through its `view`.
   Pure: no three.js, no DOM. The game state the world has to read -- the era, the future mode, the pontoon decks, the
   hideout, the Sprungschanze -- comes in as getter hooks, called at query time, so the world can be created before
   any of it exists. */
import { gridQuery } from './world.js';
import { createTerrain } from './hochrhein-terrain.js';
import { createSurfaces } from './hochrhein-surfaces.js';
import { createWater } from './hochrhein-water.js';
import { createBridges } from './hochrhein-bridges.js';
import { createRoads } from './hochrhein-roads.js';
import { createGround } from './hochrhein-ground.js';
import { hochrheinView } from './hochrhein-view.js';

/**
 * The Hochrhein world for one page load.
 * @param {object} data  the loaded data (hochrhein-load.js): `region`, `layout` (null without an OSM world file),
 *   `real` (the parsed .mmh, null without a measured terrain)
 * @param {object} hooks
 * @param {function(): boolean} hooks.eraOn          1952 is on -- read on every query
 * @param {function(): boolean} hooks.futureOn       the future mode is on -- same
 * @param {function(): Array<object>} hooks.futureDecks   the planned Rhine crossings -- same
 * @param {function(): Array<object>} hooks.pontoonDecks  the decks laid at runtime, one per player -- same
 * @param {function(): object|null} hooks.hideout    the hideout, null where there is none -- same
 * @param {function(): object|null} hooks.ramp       the Sprungschanze, null where there is none -- same
 * @param {function(): object} hooks.handRiver       the hand-traced river (`{ hw, pts }`), the water without a layout
 * @param {function(): Array<object>} hooks.handBridges  the hand-traced hero bridges, the decks without a layout
 * @param {number} hooks.scale  m per pixel of the hand-traced plan, for the made-up hills
 * @param {object} [options]
 * @param {number} [options.fitN]  #2146: the terrain's fit lattice density, passed straight to createTerrain
 * @returns {object} the six parts and the `view` every game system asks
 */
export function createHochrheinWorld({ region, layout, real }, hooks, { fitN } = {}) {
  const { eraOn, futureOn, futureDecks, pontoonDecks, hideout, ramp, handRiver, handBridges, scale } = hooks;
  // the creation order is the dependency order; what a part needs from a later one comes in as an arrow, called long
  // after this function returns -- the terrain's river distance, the water's active level
  const terrain = createTerrain({ sdf: layout ? layout.sdf : null, real, hasLayout: !!layout, handFallback: !!region.handFallback, riverDist: (x, z) => water.riverDist(x, z), scale, fitN });
  const surfaces = createSurfaces({ terrainH: terrain.terrainH, eraOn });
  const water = createWater({ layout, real, river: handRiver(), isSurface: () => ground.levels.isSurface(), streamH: surfaces.streamH, roadSurfH: surfaces.roadSurfH });
  // the hand-traced bridges are the world's own only without a layout; with one, the OSM decks the world build pushes decide
  const bridges = createBridges({ hasLayout: !!layout, hand: layout ? [] : handBridges(), eraOn, futureOn, futureDecks, pontoonDecks });
  const roads = createRoads();
  const ground = createGround({ terrain, surfaces, water, bridges, hasRealLayout: !!(layout && real), surfaceColliders: roads.surfaceColliders, hideout, ramp });
  const view = hochrheinView({
    id: () => region.id,
    box: () => ({ x0: terrain.grid.x0, x1: terrain.grid.x0 + terrain.grid.GW, z0: terrain.grid.z0, z1: terrain.grid.z0 + terrain.grid.GD }),
    grid: () => terrain.grid,
    levels: () => ground.levels,
    terrainH: terrain.terrainH, meshH: terrain.meshH,
    roadSurfH: surfaces.roadSurfH, roadTopH: surfaces.roadTopH,
    riverDist: water.riverDist, openWaterAt: water.openWaterAt,
    onBridge: bridges.onBridge,
    groundH: ground.groundH, waterLevelAt: ground.waterLevelAt, skyGroundH: ground.skyGroundH, roofedAt: ground.roofedAt,
    ceilingH: ground.ceilingH, heliGround: ground.heliGround, underHill: ground.underHill,
    nearestRoadPoint: roads.nearestRoadPoint, roadSegmentsNear: roads.roadSegmentsNear,
    collidersNear: (x, z, r) => gridQuery(ground.levels.colliders, x, z, r),   // #277: the active level's -- the surface's grid, or the room's
  });
  return { terrain, surfaces, water, bridges, roads, ground, view };
}
