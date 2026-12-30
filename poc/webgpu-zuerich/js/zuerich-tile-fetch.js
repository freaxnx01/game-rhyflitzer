// #1551: fetching one streamed tile. A request that never settles would keep its tile in `fetching` forever (no failure, the
// streamer never idle, a teleport frozen on "Lädt …"), so every tile request has a deadline and a timeout becomes a normal failure.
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
 * `ground: null`, the tile then looks as it does today); rejects after `timeoutMs`. `onBytes(id, bytes)` (#2845) gets the JSON file
 * as it came, for the terrain worker: both sides read the very same file, and it is fetched once.
 */
export async function fetchTile(dataUrl, id, { fetchImpl = fetch, timeoutMs = TILE_FETCH_TIMEOUT_MS, entry = null, decodeImage = null, onBytes = null } = {}) {
  const init = { signal: AbortSignal.timeout(timeoutMs) };
  const parsed = (bytes) => {
    const tile = JSON.parse(new TextDecoder().decode(bytes));
    onBytes(id, bytes);
    return tile;
  };
  const [json, zth, sidecar] = await Promise.all([
    fetchOk(`${dataUrl}tiles/${id}.json`, init, fetchImpl).then((response) => (onBytes ? response.arrayBuffer().then(parsed) : response.json())),
    fetchOk(`${dataUrl}tiles/${id}.zth`, init, fetchImpl).then((response) => response.arrayBuffer()),
    fetchOptional(`${dataUrl}trees/${id}.json`, init, fetchImpl)
      .then((response) => (response === null ? { trees: [] } : response.json()))
  ]);
  // #2445: the map has its own catch, outside the Promise.all above -- there a failure would fail the whole tile.
  const ground = entry?.gnd ? await fetchGroundMap(dataUrl, id, init, fetchImpl, decodeImage) : null;
  return { json, zth, trees: Array.isArray(sidecar.trees) ? sidecar.trees : [], ground };
}

/**
 * #2445: the tile's ground colour map, decoded off the main thread (`createImageBitmap`, no premultiplied alpha and
 * no colour space conversion: the bake's WebP is read as it was written). A failure is logged and gives null -- the
 * tile keeps today's procedural ground -- and never fails the tile. `decodeImage` is the node tests' stand-in for the
 * browser's createImageBitmap, which does not exist under node.
 */
async function fetchGroundMap(dataUrl, id, init, fetchImpl, decodeImage) {
  const decode = decodeImage ?? (typeof createImageBitmap === 'function' ? createImageBitmap : null);
  try {
    const response = await fetchOk(`${dataUrl}tiles/${id}.gc.webp`, init, fetchImpl);
    const blob = await response.blob();
    return await decode(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (error) {
    console.warn(`Zürich: the ground colour map of tile ${id} failed to load; the tile keeps its procedural colour.`, error);
    return null;
  }
}
