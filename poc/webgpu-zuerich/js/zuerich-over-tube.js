// #2072: a building whose wall would reach into a cut-away road tube (the terrain over it is cut away, zuerich-tunnels.js
// tubeShapes) is clipped instead of dropped: its wall foot is lifted to the tube's drawn top. Pure: no three.js, no DOM.
// #2108: the lift is per point -- only the vertices over the tube stand on its top, the rest keep the building's plinth.
import { footprintSamples } from './zuerich-building-facts.js';
import { ceilingAt, prepareTube } from './zuerich-tunnels.js';

/**
 * The drawn top of the road tube at one point (`floor + ceilingAt(tube, floor, ground(x, z))`, the roof slab included),
 * or null outside every road-tube corridor (no tunnel index: null everywhere). `tubes` caches the prepared tubes by id
 * across the samples of one caller. The tube's hollow interior (floor to its drawn ceiling) is there whether or not the
 * hill over it happens to be cut away: a wall foot that dips into it is visible to a car driving through the tube even
 * where the hill outside still stands over it (measured in the browser, #2072: a `ground < floor + keep` gate here left
 * the Milchbuck buildings' walls unclipped, since their footprint only grazes the tube's edge where the terrain is a
 * metre or two short of actually dropping). Only road tubes count: a rail tube is not drawn (#2072 A5).
 */
export function tubeTopAt(x, z, ground, tunnels, tubes = new Map()) {
  if (!tunnels) return null;
  const hit = tunnels.at(x, z);
  if (!hit || hit.tunnel.kind !== 'road') return null;
  let tube = tubes.get(hit.tunnel.id);
  if (!tube) {
    tube = prepareTube(hit.tunnel);
    tubes.set(hit.tunnel.id, tube);
  }
  return hit.floor + ceilingAt(tube, hit.floor, ground(x, z));
}

/**
 * The highest drawn top of a road tube under `ring`'s footprint, or null where no footprint sample lies over a road
 * tube at all. `ground(x, z)` is the terrain, `tunnels` the tunnel index (zuerich-tunnels.js createTunnelIndex), or a
 * falsy value for a view without one.
 */
export function tubeTopUnder(ring, ground, tunnels) {
  if (!tunnels) return null;
  const tubes = new Map();
  let top = null;
  for (const [x, z] of footprintSamples(ring)) {
    const roofTop = tubeTopAt(x, z, ground, tunnels, tubes);
    if (roofTop === null) continue;
    if (top === null || roofTop > top) top = roofTop;
  }
  return top;
}

/**
 * #2108: the wall foot at one point: the tube's drawn top where that is higher (`clipFoot`), the building's plinth
 * elsewhere -- or a constant plinth for a view without a tunnel index (the whole-slice page, tests).
 */
export function footAtOf(plinth, ground, tunnels) {
  if (!tunnels) return () => plinth;
  const tubes = new Map();
  return (x, z) => clipFoot(plinth, tubeTopAt(x, z, ground, tunnels, tubes));
}

/**
 * #2108: the top points of one wall edge (`topOf(from, to)`: { x, z, y }), refined to a point at most `step` m apart
 * (x, z and y linear between two neighbours) when the edge runs over a tube and its foot has to step with it, else
 * returned unchanged: no extra columns for the walls that never touch a corridor.
 */
export function wallColumns(top, overTube, step) {
  if (!overTube || top.length === 0) return top;
  const out = [];
  for (let i = 1; i < top.length; i++) {
    const a = top[i - 1];
    const b = top[i];
    const parts = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 0; k < parts; k++) {
      const u = k / parts;
      out.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, y: a.y + (b.y - a.y) * u });
    }
  }
  out.push(top[top.length - 1]);
  return out;
}

/** A wall foot lifted to the tube's top where that is higher, else unchanged. `top === null` (no tube underneath) leaves it be. */
export const clipFoot = (foot, top) => (top === null ? foot : Math.max(foot, top));
