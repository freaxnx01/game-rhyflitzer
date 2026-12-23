/* #1811: the Hochrhein's ground (#1802): what an object at (x, z, y) stands on -- a bridge deck or its abutment fill,
   the river bed, a roundabout's apron, the hideout's solid lid, the Sprungschanze's deck, or the drawn terrain and road
   ribbons under all of them -- plus the levels (#277), so below the surface the ring and the rooms answer with their
   own ground, and the cave queries over the roofed system.
   Pure: no three.js, no DOM. The surface level is registered here on the collider grid it is given; every ground,
   water level, ceiling and helicopter ground a game system asks for comes out of here through WV. */
import { waterSurface, bridgeSurfaceAt } from './world.js';
import { caveRoofed, ceilingAt, TUNNEL } from './hideout.js';
import { createLevels } from './levels.js';
import { levelY } from './rooms.js';
import { pontoonSurfaceAt } from './pontoon.js';
import { bedDepth } from './underwater.js';

/**
 * The Hochrhein's ground and its levels.
 * @param {object} deps
 * @param {object} deps.terrain    the height model (hochrhein-terrain.js): `terrainH`, `meshH`
 * @param {object} deps.surfaces   the drawn surfaces (hochrhein-surfaces.js): `kreisel`, `roadDriveH`, `discSurfH`
 * @param {object} deps.water      the water (hochrhein-water.js): `riverDist`, `index`, `openWaterAt`
 * @param {object} deps.bridges    the bridge registry (hochrhein-bridges.js): `onBridge`, `bridgeProfile`
 * @param {boolean} deps.hasRealLayout  layout and measured terrain are both there, so the water polygons have a level
 * @param {object} deps.surfaceColliders  the surface level's collider grid
 * @param {function(): object|null} deps.hideout  the hideout, null where there is none -- read on every query
 * @param {function(): object|null} deps.ramp     the Sprungschanze, null where the region has none -- same
 * @returns {object} the levels and the ground queries over them
 */
export function createGround({ terrain, surfaces, water, bridges, hasRealLayout, surfaceColliders, hideout, ramp }) {
  // #102: under the lid? the ceiling height there (null elsewhere); the ground a helicopter sees (the hill, not the cavern floor)
  function roofedAt(x, z) { const hide = hideout(); return !!hide && caveRoofed(x, z, hide.portal); }
  // the lid reaches TUNNEL.wall further out than the corridor, over the trough walls and the cut's edge (drawn and solid)
  function underLid(x, z) { const hide = hideout(); return !!hide && caveRoofed(x, z, hide.portal, TUNNEL.wall); }
  function lidH(x, z) { return underLid(x, z) ? terrain.meshH(x, z) - 0.6 : null; }
  // #201: the ceiling of the cave at (x, z): tunnels capped at 12 m, the lobby 14 m, R0/N1/stubs the hill's underside
  function ceilingH(x, z) { const hide = hideout(); return hide ? ceilingAt(x, z, terrain.meshH, hide.portal) : null; }
  function skyGroundH(x, z) { const g = groundH(x, z, 1e4); return roofedAt(x, z) ? Math.max(g, terrain.meshH(x, z)) : g; }
  // #201: the ground things on the surface stand on: the hill over the roofed system, the terrain (cut floors included) elsewhere
  function lidGround(x, z) { return roofedAt(x, z) ? terrain.meshH(x, z) : terrain.terrainH(x, z); }
  // water surface at (x, z) for an object at height y, null on land or on a bridge; the river bed is bedDepth under it (groundH, #101)
  function waterLevelAt(x, z, y) { if (!LEVELS.isSurface() || bridges.onBridge(x, z, y)) return null; return water.openWaterAt(x, z); }
  // #277: the levels. The surface keeps today's ground and colliders; the ring and the eight rooms register theirs on the first ride (ringBuild).
  const LEVELS = createLevels();
  function groundH(x, z, y) { return LEVELS.isSurface() ? surfaceGroundH(x, z, y) : LEVELS.groundAt(x, z, y); }
  function surfaceGroundH(x, z, y) {
    const ob = bridges.onBridge(x, z, y); if (ob && !ob.b.approach && !ob.fill) return ob.pontoon ? pontoonSurfaceAt(ob.b, ob.t) : ob.osm ? bridgeSurfaceAt(ob.b, ob.t) : bridges.bridgeProfile(ob.b, ob.t);
    // #78: an abutment is fill, not a deck -- the ground is the higher of the fill and the bank or road already there, so it meets both
    // without a step. Pinning it to the fill alone leaves one wherever the road ribbon is draped above the bare terrain (0.4 m at Bad Säckingen).
    const fill = ob ? bridgeSurfaceAt(ob.b, ob.t) : -Infinity;
    // #101: the bed shelves from the shoreline (0) to 6 m (bedDepth); the car lies and drives on it
    const rd = water.riverDist(x, z), wl = waterSurface(rd, hasRealLayout ? water.index.levelAt(x, z) : 0); if (wl !== null) return Math.max(wl - bedDepth(rd), fill);
    for (const k of surfaces.kreisel) if (Math.hypot(x - k.x, z - k.z) <= k.apron) return Math.max(k.b + 0.375, fill);
    // #102: the lid is solid -- over the tunnel and the cavern, anything above the ceiling stands on the hill, not on the cut floor
    const lid = hideout() ? lidH(x, z) : null; if (lid !== null && y > lid - 1) return terrain.meshH(x, z);
    const t = Math.max(terrain.terrainH(x, z), surfaces.roadDriveH(x, z), surfaces.discSurfH(x, z), fill);
    const jump = ramp();   // #80: the Sprungschanze raises the ground along its deck, in both layouts
    if (jump && x >= jump.x0 && x <= jump.x1 && z >= jump.z0 && z <= jump.z1) return t + jump.h * (x - jump.x0) / (jump.x1 - jump.x0);
    return t;
  }
  LEVELS.register('surface', { groundAt: surfaceGroundH, colliders: surfaceColliders });
  // #277: the room's helicopter lands on the room floor, not the surface terrain
  const heliGround = (x, z) => LEVELS.isSurface() ? skyGroundH(x, z) : levelY(LEVELS.id);
  const underHill = (x, z, y) => !!hideout() && LEVELS.isSurface() && roofedAt(x, z) && y < terrain.meshH(x, z) - 1;
  return { levels: LEVELS, groundH, surfaceGroundH, skyGroundH, lidGround, waterLevelAt, heliGround, roofedAt, underLid, lidH, ceilingH, underHill };
}
