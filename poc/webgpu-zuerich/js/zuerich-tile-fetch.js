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
 * One tile's files for the streamer: the JSON, the raw ZTH1 heights and the TRE1 street-tree rows of the tile's
 * sidecar `trees/<id>.json` (#1900; a 404 there means the tile has no register trees, any other failure fails the
 * tile as the other files do); rejects after `timeoutMs`.
 *
 * #2445: `entry` is the tile's `index.json` row. With `gnd` set the ground colour map `tiles/<id>.gc.webp` loads
 * with them, decoded off the main thread (`decodeBitmap`, injectable for the tests). The map's request and decode
 * sit under their **own catch** -- a failure logs a warning and gives `ground: null`, the tile loads as it would
 * without one -- and a core file that fails closes a bitmap the map fetch already decoded, so nothing leaks.
 */
export async function fetchTile(dataUrl, id, { fetchImpl = fetch, timeoutMs = TILE_FETCH_TIMEOUT_MS, entry = null, decodeBitmap = null } = {}) {
  const init = { signal: AbortSignal.timeout(timeoutMs) };
  const ground = fetchGroundBitmap(dataUrl, id, entry, init, fetchImpl, decodeBitmap);
  try {
    const [json, zth, sidecar] = await Promise.all([
      fetchOk(`${dataUrl}tiles/${id}.json`, init, fetchImpl).then((response) => response.json()),
      fetchOk(`${dataUrl}tiles/${id}.zth`, init, fetchImpl).then((response) => response.arrayBuffer()),
      fetchOptional(`${dataUrl}trees/${id}.json`, init, fetchImpl)
        .then((response) => (response === null ? { trees: [] } : response.json()))
    ]);
    return { json, zth, trees: Array.isArray(sidecar.trees) ? sidecar.trees : [], ground: await ground };
  } catch (error) {
    (await ground)?.close?.();   // the tile failed; its map's bitmap must not outlive it
    throw error;
  }
}

// The decode options: no alpha premultiplied into the colour (the shader reads the alpha as its weight), no colour
// profile conversion (the map is sRGB by construction and the texture says so itself).
const BITMAP_OPTIONS = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

function fetchGroundBitmap(dataUrl, id, entry, init, fetchImpl, decodeBitmap) {
  if (!entry || !entry.gnd) return Promise.resolve(null);   // the bake left no map: no request at all
  const decode = decodeBitmap ?? (typeof createImageBitmap === 'function' ? createImageBitmap : null);
  return fetchOk(`${dataUrl}tiles/${id}.gc.webp`, init, fetchImpl)
    .then((response) => response.blob())
    .then((blob) => (decode ? decode(blob, BITMAP_OPTIONS)
      : Promise.reject(new Error('createImageBitmap is not available'))))
    .catch((error) => {
      console.warn(`Zürich tile ${id}: the ground colour map failed to load; the tile keeps its procedural colour.`,
        error);
      return null;
    });
}
