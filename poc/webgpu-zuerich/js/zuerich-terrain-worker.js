// PoC Zürich (#2845): the terrain worker, a module worker that makes a tile's terrain arrays with the page's own code
// (terrainArraySteps in zuerich-ground.js) and hands them back without a copy. It is told once what the ground is cut along
// (tunnels, portals, cuttings), then one tile a message. No three.js: a worker has no import map, and nothing here needs it.
// The page's side is zuerich-terrain-client.js.
import { createTunnelIndex } from './zuerich-tunnels.js';
import { CUTTING, createCuttingIndex } from './zuerich-cuttings.js';
import { cutOf } from './zuerich-terrain.js';
import { terrainArraySteps } from './zuerich-ground.js';
import { finish } from './zuerich-surface.js';

/** What a tile's terrain is cut along, as createTiledWorld builds it from the same three lists. */
export const cutFrom = ({ tunnels, portals, cuttings }) => cutOf({
  tunnels: createTunnelIndex(tunnels, portals), cuttings: createCuttingIndex(cuttings, { endClear: CUTTING.endClear })
});

/**
 * One request ({ id, json: the tile file's bytes, heights, box, frame }) worked off: { id, surface, arrays, colors, paved }. The heights
 * are the page's own, with the beds and batters written in: the drawn ground is the ground the car stands on.
 */
export function terrainOf({ id, json, heights, box, frame }, cut) {
  const { ground, skirt, buildings } = JSON.parse(new TextDecoder().decode(json));
  return { id, ...finish(terrainArraySteps({ id, box, heights, data: { ground, skirt, buildings } }, cut, frame)) };
}

/** Every buffer of a result, each once, for postMessage's transfer list. */
export const buffersOf = ({ surface, arrays, colors, paved }) => [...new Set(
  [surface.positions, surface.indices, arrays.positions, arrays.indices, arrays.normals, colors, paved].map((array) => array.buffer))];

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  let cut = null;
  globalThis.onmessage = ({ data }) => {
    if (data.cut) {
      cut = cutFrom(data.cut);
      return;
    }
    const start = performance.now();
    try {
      const result = terrainOf(data, cut);
      globalThis.postMessage({ ...result, ms: performance.now() - start }, buffersOf(result));
    } catch (error) {
      globalThis.postMessage({ id: data.id, error: String(error?.stack ?? error) });
    }
  };
}
