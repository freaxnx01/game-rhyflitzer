// #1551: fetching one streamed tile. A request that never settles would keep its tile in `fetching` forever (no failure, the
// streamer never idle, a teleport frozen on "Lädt …"), so every tile request has a deadline and a timeout becomes a normal failure.
import { materialBytes } from './zuerich-ground-detail.js';

export const TILE_FETCH_TIMEOUT_MS = 20000;

/** fetch() that throws on a non-2xx status. */
export async function fetchOk(url, init, fetchImpl = fetch) {
  const response = await fetchImpl(url, init);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

/** fetchOk, but a 404 is null instead of a failure: the optional file is simply not there. */
export async function fetchOptional(url, init, fetchImpl = fetch) {
  const response = await fetchImpl(url, init);
  if (response.ok) return response;
  if (response.status === 404) return null;
  throw new Error(`${url}: ${response.status}`);
}

/**
 * One tile's files for the streamer: the JSON, the raw ZTH1 heights and the TRE1 street-tree rows of the
 * tile's sidecar `trees/<id>.json` (#1900; a 404 there means the tile has no register trees, any other
 * failure fails the tile as the other files do) and, when `entry` (the tile's index.json entry) says `gnd`, the
 * decoded ground colour map `tiles/<id>.gc.webp` (#2445; a map that fails to load only warns and gives
 * `ground: null`, the tile then looks as it does today) and its material map `tiles/<id>.gm.png` as bytes (#2446:
 * `material`, a byte a metre, or null -- the terrain then shows no detail up close); rejects after `timeoutMs`.
 * `decodeImage` and `bytesOf` are the node tests' stand-ins for createImageBitmap and the canvas read-back.
 */
export async function fetchTile(dataUrl, id, { fetchImpl = fetch, timeoutMs = TILE_FETCH_TIMEOUT_MS, entry = null, decodeImage = null, bytesOf = materialBytes } = {}) {
  const init = { signal: AbortSignal.timeout(timeoutMs) };
  const [json, zth, sidecar] = await Promise.all([
    fetchOk(`${dataUrl}tiles/${id}.json`, init, fetchImpl).then((response) => response.json()),
    fetchOk(`${dataUrl}tiles/${id}.zth`, init, fetchImpl).then((response) => response.arrayBuffer()),
    fetchOptional(`${dataUrl}trees/${id}.json`, init, fetchImpl)
      .then((response) => (response === null ? { trees: [] } : response.json()))
  ]);
  // #2445: the map has its own catch, outside the Promise.all above -- there a failure would fail the whole tile.
  const [ground, material] = entry?.gnd
    ? await Promise.all([fetchGroundMap(dataUrl, id, init, fetchImpl, decodeImage), fetchMaterialMap(dataUrl, id, init, fetchImpl, decodeImage, bytesOf)])
    : [null, null];
  return { json, zth, trees: Array.isArray(sidecar.trees) ? sidecar.trees : [], ground, material };
}

const imageDecoder = (decodeImage) => decodeImage ?? (typeof createImageBitmap === 'function' ? createImageBitmap : null);

/**
 * #2446: the tile's material map as bytes (one a metre: the bake's material id, 255 = building or water). The PNG is
 * decoded off the main thread, read back once and closed here, so nothing downstream owns a bitmap. A failure is
 * logged and gives null -- the terrain keeps its look without the detail -- and never fails the tile.
 */
async function fetchMaterialMap(dataUrl, id, init, fetchImpl, decodeImage, bytesOf) {
  try {
    const response = await fetchOk(`${dataUrl}tiles/${id}.gm.png`, init, fetchImpl);
    const bitmap = await imageDecoder(decodeImage)(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const bytes = bytesOf(bitmap);
    bitmap.close?.();
    return bytes;
  } catch (error) {
    console.warn(`Zürich: the material map of tile ${id} failed to load; its terrain shows no detail up close.`, error);
    return null;
  }
}

/**
 * #2445: the tile's ground colour map, decoded off the main thread (`createImageBitmap`, no premultiplied alpha and
 * no colour space conversion: the bake's WebP is read as it was written). A failure is logged and gives null -- the
 * tile keeps today's procedural ground -- and never fails the tile. `decodeImage` is the node tests' stand-in for the
 * browser's createImageBitmap, which does not exist under node.
 */
async function fetchGroundMap(dataUrl, id, init, fetchImpl, decodeImage) {
  const decode = imageDecoder(decodeImage);
  try {
    const response = await fetchOk(`${dataUrl}tiles/${id}.gc.webp`, init, fetchImpl);
    const blob = await response.blob();
    return await decode(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (error) {
    console.warn(`Zürich: the ground colour map of tile ${id} failed to load; the tile keeps its procedural colour.`, error);
    return null;
  }
}
