// datacache.js (#2163): a returning player's copy of the world's data files. Every deploy gives every file on GitHub Pages
// a new ETag, so the browser's HTTP cache downloads all of them again although the world, the terrain and the bakes
// change only a few times a day. Here the device keeps one copy per file (IndexedDB, game.js owns it), and it counts only
// while its hash and size match datahash.js -- a changed file is fetched, a stale copy is never used. Any storage trouble
// (blocked, full, hanging, malformed) is a normal fetch. Pure: storage, fetch and hashing come in (node --test imports it).

export const DATA_CACHE_TIMEOUT_MS = 1500;   // an IndexedDB open that never answers (another tab upgrading it) must not hold the load
// once the store has answered, reading a file's copy may take longer: a weak tablet still evaluating the game's modules
// delivers a multi-MB read late, and a 1.5 s cut there refetched 5 of 7 files at 4x CPU throttling
export const DATA_CACHE_READ_TIMEOUT_MS = 20000;
export const storeKey = (url) => `data:${url}`;

// ?datacache=0 / =1 win; otherwise on unless the page blocked it (the browser tests do, see tests/hermetic_api.py)
export function dataCacheOn({ search, blocked }) {
  const flag = new URLSearchParams(search).get('datacache');
  if (flag === '0') return false;
  if (flag === '1') return true;
  return !blocked;
}

function validEntry(entry, want) {
  if (!entry || typeof entry !== 'object' || entry.hash !== want.hash) return false;
  return entry.buf instanceof ArrayBuffer && entry.buf.byteLength === want.size;
}

const LATE = Symbol('late');
function within(promise, timeoutMs) {
  let timer;
  const late = new Promise((res) => { timer = setTimeout(() => res(LATE), timeoutMs); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const answer = (get, key) => Promise.resolve().then(() => get(key));

// the load reads every early response with .ok and .arrayBuffer() only (hochrhein-load.js, game.js's bake fetches)
const storedResponse = (buf) => ({ ok: true, arrayBuffer: async () => buf });

// a fetch for startEarly: a file datahash.js names is taken from the store when the copy matches, else fetched
export function cachedFetch({ hashes, get, fetchFn, log, timeoutMs = DATA_CACHE_TIMEOUT_MS, readTimeoutMs = DATA_CACHE_READ_TIMEOUT_MS }) {
  let answers = null;   // does the store answer at all? asked once, with a key that is never stored
  const storeAnswers = () => (answers ??= within(answer(get, storeKey('probe')).then(() => true, () => false), timeoutMs).then((v) => v === true));
  const readCopy = async (url) => {
    if (!(await storeAnswers())) return null;
    const entry = await within(answer(get, storeKey(url)).catch(() => null), readTimeoutMs);
    return entry === LATE ? null : entry;
  };
  return async (url, opts) => {
    const want = hashes[url];
    if (!want) return fetchFn(url, opts);
    const entry = await readCopy(url);
    if (validEntry(entry, want)) { log.hits.push(url); return storedResponse(entry.buf); }
    log.misses.push(url);
    return fetchFn(url, opts);
  };
}

async function storeOne(url, { hashes, set, fetchFn, hashOf }) {
  const want = hashes[url];
  if (!want) return false;
  const r = await fetchFn(url, { cache: 'force-cache' });
  if (!r.ok) return false;
  const buf = await r.arrayBuffer();
  if (buf.byteLength !== want.size || hashOf(buf) !== want.hash) return false;   // right after a deploy old and new files can mix
  return (await set(storeKey(url), { hash: want.hash, buf })) === true;
}

// after the world is complete: fetch each missed file once more (normally from the HTTP cache) and keep it, one at a time
// so at most one file's bytes are held extra; returns the urls stored
export async function fillCache({ urls, hashes, set, fetchFn, hashOf }) {
  const stored = [];
  for (const url of urls) {
    try { if (await storeOne(url, { hashes, set, fetchFn, hashOf })) stored.push(url); } catch (e) { /* this file stays uncached, the next is still tried */ }
  }
  return stored;
}
