/* #1813: what a page load of the Hochrhein reads before anything is built (#1802): the region it plays in, that
   region's world file (or a generated world, or the hand-traced fallback), the measured terrain that goes with it and
   the layout derived from the world file.
   Pure: no three.js, no DOM. `fetch`, `idbGet` and `parseMmh` come in, so the chain is the same in a test as in the
   browser; the result is the one object `createHochrheinWorld` (hochrhein-world.js) is given. */
import { layoutFromWorld } from './world.js';
import { regionFromQuery, generatedRegion } from './regions.js';
import { worldIdFromQuery, worldHost, loadGenerated } from './worlds.js';
import { fnv1a } from './terrainbake.js';

// a real ArrayBuffer/typed-array passes through; a plain string (a test fake's arrayBuffer()) round-trips through
// TextEncoder so hashing and decoding work the same whether `buf` came from a real fetch or a unit-test double
function toBytes(buf) {
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  if (ArrayBuffer.isView(buf)) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  if (typeof buf === 'string') return new TextEncoder().encode(buf);
  return null;
}

/* #2215: the world file's bytes, hashed for the bake key -- read as bytes (not .json()) so the hash covers exactly
   what's on disk. Null json/hash on a 404, a network error or a decode failure. */
async function readWorldFile(fetchFn, url) {
  try {
    const r = await fetchFn(url);
    if (!r.ok) return { json: null, hash: null };
    const bytes = toBytes(await r.arrayBuffer());
    if (!bytes) return { json: null, hash: null };
    return { json: JSON.parse(new TextDecoder().decode(bytes)), hash: fnv1a(bytes) };
  } catch (e) { return { json: null, hash: null }; }
}

/**
 * The region and the world file this page load plays in.
 * @param {object} deps
 * @param {string} deps.search  `location.search`: `?region=` picks a region, `?world=` a generated world (it wins)
 * @param {string} deps.href    `location.href`, for the world host (`?worldhost=` on a localhost page)
 * @param {function(string): Promise<object>} deps.fetch  a `fetch`
 * @param {function(string): Promise<*>} deps.idbGet      reads the saved-world store (game.js owns IndexedDB)
 * @param {object} deps.regions  the playable regions (`REGIONS`)
 * @returns {Promise<object>} `{ region, regionFallback, gen, world, worldGone, worldHash }`
 */
export async function loadHochrheinWorldFile({ search, href, fetch: fetchFn, idbGet, regions }) {
  /* #127: a region without a world file of its own falls back to the default region instead (only Hochrhein is
     hand-traced). #167: a generated world (?world=<id>) loads from the host or IndexedDB instead. */
  let region = regions[regionFromQuery(search)], regionFallback = null, gen = null, worldGone = null, world = null, worldHash = null;
  const worldId = worldIdFromQuery(search);
  if (worldId) {
    const got = await loadGenerated(worldId, { host: worldHost(href), fetch: (u) => fetchFn(u), idbGet });
    if (got.gone) { worldGone = { id: worldId, ...got.gone }; region = regions.hochrhein; }
    else { gen = got; world = got.world; region = generatedRegion(worldId, got.world); }
  }
  // #2215: worldHash stays null for a generated world (gen.world, not a bundled file) -- the bake is never used there (A5)
  if (!gen) { const r = await readWorldFile(fetchFn, region.world); world = r.json; worldHash = r.hash; }
  if (!world && !region.handFallback) { regionFallback = region.name; region = regions.hochrhein; const r = await readWorldFile(fetchFn, region.world); world = r.json; worldHash = r.hash; }
  return { region, regionFallback, gen, world, worldGone, worldHash };
}

/**
 * The measured terrain for that region, and the layout its world file describes.
 * @param {object} deps  the result of `loadHochrheinWorldFile` plus `fetch`, `idbGet` and game.js's `parseMmh`
 * @returns {Promise<object>} `{ real, realSrc, terrainHash, layout }`
 */
export async function loadHochrheinTerrain({ region, gen, world, fetch: fetchFn, idbGet, parseMmh }) {
  /* measured terrain: an .mmh the player loaded (IndexedDB) wins, else the one published next to the world file.
     #167: a generated world uses GEN.terrain directly, still subject to REGION.idbKey overrides. */
  let realSrc = 'uploaded';
  let buf = await idbGet(region.idbKey);
  let terrainHash = null;   // #2215: stays null for an uploaded terrain or a generated world's -- only the bundled .mmh is hashed
  if (!buf) {
    realSrc = 'bundled';
    if (gen) buf = gen.terrain;
    else { try { const r = await fetchFn(region.terrain); if (r.ok) { buf = await r.arrayBuffer(); const bytes = toBytes(buf); if (bytes) terrainHash = fnv1a(bytes); } } catch (e) { buf = null; } }
  }
  let real = null;
  if (buf) { try { real = parseMmh(buf); } catch (e) { real = null; } }
  return { real, realSrc, terrainHash, layout: world && world.format === 'MMW1' ? layoutFromWorld(world) : null };
}

/**
 * Both halves at once. game.js shows the terrain loading stage between them and calls the two itself.
 * @returns {Promise<object>} `{ region, regionFallback, gen, world, worldGone, real, realSrc, layout }`
 */
export async function loadHochrheinData({ search, href, fetch: fetchFn, idbGet, parseMmh, regions }) {
  const loaded = await loadHochrheinWorldFile({ search, href, fetch: fetchFn, idbGet, regions });
  return { ...loaded, ...await loadHochrheinTerrain({ ...loaded, fetch: fetchFn, idbGet, parseMmh }) };
}
