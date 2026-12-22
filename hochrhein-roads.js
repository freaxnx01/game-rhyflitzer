/* #1812: the Hochrhein's roads and colliders (#1802): the broad-phase grid over every road segment the layout (or the
   hand-traced fallback) has, and the surface level's collider grid -- plus the two queries the game asks over them,
   which road segments are near a point and where the nearest point on a road is.
   Pure: no three.js, no DOM. game.js's world build fills both grids (`addRoads` for the roads, the OBB pushes for the
   colliders); every "what road is here" and "what do I bump into" a game system asks comes out of here through WV --
   the colliders through the active level (hochrhein-ground.js), which registers the surface on this grid. */
import { makeGrid, gridAddSegment, gridQuery, gridItems } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * The Hochrhein's road grid and the surface collider grid.
 * @returns {object} the two grids the world build fills and the queries over them
 */
export function createRoads() {
  const ROAD_GRID = makeGrid(32), OBB_GRID = makeGrid(32);
  // every segment of every road, padded by half its width plus 2 m: so a query with threshold <= reach finds it
  function addRoads(roads) { for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) gridAddSegment(ROAD_GRID, ...r.pts[i], ...r.pts[i + 1], r.w / 2 + 2, { r, i }); }
  const roadSegmentsNear = (x, z, r) => gridQuery(ROAD_GRID, x, z, r);
  // #557: with a street name, the nearest point of a road so named; none in reach, or no name: the nearest road of any name
  function nearestRoadPoint(x, z, name, reach, oldOnly = false) { const near = gridItems(ROAD_GRID, x, z, reach); const scan = (want) => { let best = null, bd = Infinity; for (const { r, i } of near) { if (want && r.n !== want) continue; if (oldOnly && r.modern) continue; const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, u = L2 ? clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1) : 0, px = ax + dx * u, pz = az + dz * u, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = [px, pz]; } } return bd <= reach ? best : null; }; return (name && scan(name)) || scan(); }   // #901: reach is the caller's -- the building loop runs before PLATE exists; #2200: one grid read for both scans
  return { roadGrid: ROAD_GRID, surfaceColliders: OBB_GRID, addRoads, roadSegmentsNear, nearestRoadPoint };
}
