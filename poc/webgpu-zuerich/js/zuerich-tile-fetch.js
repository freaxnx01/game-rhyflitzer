// #1551: fetching one streamed tile. A request that never settles would keep its tile in `fetching` forever (no failure, the
// streamer never idle, a teleport frozen on "Lädt …"), so every tile request has a deadline and a timeout becomes a normal failure.
export const TILE_FETCH_TIMEOUT_MS = 20000;

/** fetch() that throws on a non-2xx status. */
export async function fetchOk(url, init, fetchImpl = fetch) {
  const response = await fetchImpl(url, init);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

/** One tile's files for the streamer: the JSON and the raw ZTH1 heights; rejects after `timeoutMs`. */
export async function fetchTile(dataUrl, id, { fetchImpl = fetch, timeoutMs = TILE_FETCH_TIMEOUT_MS } = {}) {
  const init = { signal: AbortSignal.timeout(timeoutMs) };
  const [json, zth] = await Promise.all([
    fetchOk(`${dataUrl}tiles/${id}.json`, init, fetchImpl).then((response) => response.json()),
    fetchOk(`${dataUrl}tiles/${id}.zth`, init, fetchImpl).then((response) => response.arrayBuffer())
  ]);
  return { json, zth };
}
