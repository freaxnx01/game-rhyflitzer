// #1802: the Hochrhein facade -- maps today's world query functions onto the WorldView names, so the game holds
// one injected view instead of the world's internals. q's members are the game's own functions (or lazy arrows
// over its consts) and the four value members come as thunks, because the view is created before the grid and
// the levels exist; nothing here may call one of them while the view is being assembled. Pure: no three.js, no DOM.
import { assertWorldView } from './worldview.js';

const VALUE_MEMBERS = ['id', 'box', 'grid', 'levels'];

/**
 * @param {object} q Hochrhein's query functions and value thunks:
 *   id, box, grid, levels as () => value; terrainH, groundH, waterLevelAt, openWaterAt, roadTopH, roadSurfH,
 *   riverDist, meshH, onBridge, skyGroundH, heliGround, roofedAt, underHill, ceilingH, nearestRoadPoint,
 *   roadSegmentsNear, collidersNear as (x, z, ...) => answer
 * @returns {import('./worldview.js').GameWorldView} a frozen view of delegating arrows and thunk getters
 */
export function hochrheinView(q) {
  const view = {
    get id() { return q.id(); },
    get box() { return q.box(); },
    get grid() { return q.grid(); },
    get levels() { return q.levels(); },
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
    collidersNear: (x, z, r) => q.collidersNear(x, z, r)
  };
  // a value member without a thunk is a wiring bug: drop it, so the assert below names it
  for (const name of VALUE_MEMBERS) if (typeof q[name] !== 'function') delete view[name];
  return assertWorldView(Object.freeze(view));
}
