// #2072: a building whose wall would reach into a cut-away road tube (the terrain over it is cut away, zuerich-tunnels.js
// tubeShapes) is clipped instead of dropped: its wall foot is lifted to the tube's drawn top. Pure: no three.js, no DOM.
import { footprintSamples } from './zuerich-building-facts.js';
import { ceilingAt, prepareTube } from './zuerich-tunnels.js';

/**
 * The highest drawn top of a road tube under `ring`'s footprint (`floor + ceilingAt(tube, floor, ground(x, z))`, the roof
 * slab included), or null where no footprint sample lies over a road tube at all. `ground(x, z)` is the terrain, `tunnels`
 * the tunnel index (zuerich-tunnels.js createTunnelIndex), or a falsy value for a view without one.
 * The tube's hollow interior (floor to its drawn ceiling) is there whether or not the terrain above happens to be cut away:
 * a wall foot that dips into it is visible to a car driving through the tube even where the hill outside still stands over
 * it (measured in the browser, #2072: a `ground < floor + keep` gate here left the Milchbuck buildings' walls unclipped,
 * since their footprint only grazes the tube's edge where the terrain is a metre or two short of actually dropping). A
 * genuinely deep tube does not need a separate gate: a building's own foot there sits close to its own (high) ground, well
 * above this tube top, so `clipFoot`'s `Math.max` already leaves it unchanged.
 */
export function tubeTopUnder(ring, ground, tunnels) {
  if (!tunnels) return null;
  const tubes = new Map();
  let top = null;
  for (const [x, z] of footprintSamples(ring)) {
    const hit = tunnels.at(x, z);
    if (!hit || hit.tunnel.kind !== 'road') continue;
    let tube = tubes.get(hit.tunnel.id);
    if (!tube) {
      tube = prepareTube(hit.tunnel);
      tubes.set(hit.tunnel.id, tube);
    }
    const roofTop = hit.floor + ceilingAt(tube, hit.floor, ground(x, z));
    if (top === null || roofTop > top) top = roofTop;
  }
  return top;
}

/** A wall foot lifted to the tube's top where that is higher, else unchanged. `top === null` (no tube underneath) leaves it be. */
export const clipFoot = (foot, top) => (top === null ? foot : Math.max(foot, top));
