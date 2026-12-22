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
 * failure fails the tile as the other files do); rejects after `timeoutMs`.
 */
export async function fetchTile(dataUrl, id, { fetchImpl = fetch, timeoutMs = TILE_FETCH_TIMEOUT_MS } = {}) {
  const init = { signal: AbortSignal.timeout(timeoutMs) };
  const [json, zth, sidecar] = await Promise.all([
    fetchOk(`${dataUrl}tiles/${id}.json`, init, fetchImpl).then((response) => response.json()),
    fetchOk(`${dataUrl}tiles/${id}.zth`, init, fetchImpl).then((response) => response.arrayBuffer()),
    fetchOptional(`${dataUrl}trees/${id}.json`, init, fetchImpl)
      .then((response) => (response === null ? { trees: [] } : response.json()))
  ]);
  return { json, zth, trees: Array.isArray(sidecar.trees) ? sidecar.trees : [] };
}
