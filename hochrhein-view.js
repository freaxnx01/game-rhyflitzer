/* #1804: the Hochrhein's own query functions under the WorldView names (#1802). game.js hands in `q` -- later
   hochrhein-world.js does, once the implementations have moved out of game.js. Pure: no three.js, no DOM. */
import { assertWorldView, WORLD_VIEW_VALUES } from './worldview.js';

/**
 * The Hochrhein world as a GameWorldView.
 * @param {object} q  Hochrhein's queries: `id`, `box`, `grid` and `levels` as thunks (called at every read), the rest
 *   as functions. Every member delegates at call time, so q's functions may be declared after the view is created.
 * @returns {import('./worldview.js').GameWorldView}
 */
export function hochrheinView(q) {
  const view = {
    heightAt: (x, z) => q.terrainH(x, z),
    groundAt: (x, z, y) => q.groundH(x, z, y),
    waterLevelAt: (x, z, y) => q.waterLevelAt(x, z, y),
    openWaterAt: (x, z) => q.openWaterAt(x, z),
    roadTopAt: (x, z) => q.roadTopH(x, z),
    roadSurfaceAt: (x, z) => q.roadSurfH(x, z),
    waterDist: (x, z) => q.riverDist(x, z),
    coarseHeightAt: (x, z) => q.meshH(x, z),
    bridgeAt: (x, z, y) => q.onBridge(x, z, y),
    skyGroundAt: (x, z) => q.skyGroundH(x, z),
    heliGroundAt: (x, z) => q.heliGround(x, z),
    roofedAt: (x, z) => q.roofedAt(x, z),
    underHill: (x, z, y) => q.underHill(x, z, y),
    ceilingAt: (x, z) => q.ceilingH(x, z),
    nearestRoadPoint: (x, z, name, reach, oldOnly) => q.nearestRoadPoint(x, z, name, reach, oldOnly),
    roadSegmentsNear: (x, z, r) => q.roadSegmentsNear(x, z, r),
    collidersNear: (x, z, r) => q.collidersNear(x, z, r),
  };
  /* The contract is checked on the thunks, not through the getters below: reading `grid` or `levels` here would
     evaluate game.js's TGRID / LEVELS, which are declared after the view is created, and that TDZ error would stop
     the page at the loading screen. */
  assertWorldView({ ...view, id: q.id, box: q.box, grid: q.grid, levels: q.levels });
  for (const name of WORLD_VIEW_VALUES) Object.defineProperty(view, name, { get: () => q[name](), enumerable: true });
  return Object.freeze(view);
}
