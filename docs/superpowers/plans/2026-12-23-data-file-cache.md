# Data File Cache Implementation Plan (#2163)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A returning player loads the world file, the terrain and the bakes from the device as long as they have not changed.

**Architecture:** A generated module `datahash.js` names each file's hash and size. `datacache.js` (pure) puts a store in front of `startEarly`'s fetch and fills it after the world is complete. `game.js` wires it to the existing IndexedDB `kv` store.

**Tech Stack:** Vanilla ES modules, IndexedDB, `node --test`, pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-data-file-cache-design.md`

## Global Constraints

- No service worker, no Cache Storage, no `crypto.subtle`, no new dependency, no IndexedDB version bump.
- Store: `mapmadness` / `kv` through `idbGet` / `idbSet`; key `data:<url>`; value `{ hash, buf }`. Read timeout 1500 ms.
- Never store bytes that do not match `DATA_HASHES`. Never fill before the world is complete.
- Any storage failure means a normal fetch, never an error on the page.
- `?world=`, other regions and uploaded terrain behave as today.
- Pipeline agents do not run Playwright (AGENT-NOTES.md, "No SwiftShader"); the PR's `Tests` run is the evidence for Task 3's browser test.

## Review Focus

- The IndexedDB open never answers (another tab, private mode): the load must go on after 1500 ms. Pinned in Task 2.
- New `datahash.js`, old data file from the HTTP cache just after a deploy: use the bytes, do not store them. Pinned in Task 2.
- An entry with the right hash label but truncated bytes: refetch. Pinned in Task 2.
- Storage full: the write fails, the next file is still tried, the game plays on. Pinned in Task 2.
- A data file changes without a new `datahash.js`: returning players would keep the old file. Pinned by the drift test in Task 1.

---

### Task 1: Committed hashes of the data files

**Files:** `pipeline/data_hashes.mjs`, `datahash.js`, `tests/datahash-drift.test.mjs`, `data/README.md`

**Interfaces:**
- Consumes: `earlyUrls({ search, profile })` (`earlyfetch.js`), `fnv1a(bytes)` (`terrainbake.js`).
- Produces: `DATA_HASHES` (frozen object, `'./data/<file>'` to `{ hash: string, size: number }`) from `datahash.js`; `dataUrls(): string[]` and `renderHashes(): string` from `pipeline/data_hashes.mjs`.

- [ ] **Step 1: Write the failing test** `tests/datahash-drift.test.mjs`

```js
test('dataUrls_coverBothProfiles_onceEach', () => {
  const want = new Set([...earlyUrls({ search: '', profile: 'full' }), ...earlyUrls({ search: '', profile: 'light' })]);
  assert.deepEqual([...dataUrls()].sort(), [...want].sort());
  assert.deepEqual(Object.keys(DATA_HASHES).sort(), [...want].sort());
});
test('datahashJs_matchesTheCommittedFiles', () => {
  const committed = readFileSync(new URL('../datahash.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(committed, renderHashes(), 'datahash.js is stale: run node pipeline/data_hashes.mjs');
});
```

- [ ] **Step 2:** Run `node --test tests/datahash-drift.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3:** Write `pipeline/data_hashes.mjs`. `renderHashes()` returns the whole module text: a first comment line saying it is generated and by which command, then `export const DATA_HASHES = Object.freeze({ ... });` with one sorted line per URL. Without arguments the script writes `datahash.js`; `--check` compares and exits 1 with the stale message. Follow the `main(check)` shape of `pipeline/bake_ground.mjs`.
- [ ] **Step 4:** Run `node pipeline/data_hashes.mjs`, then the test. Expected: PASS.
- [ ] **Step 5:** In `data/README.md`, after the bake paragraphs: run `node pipeline/data_hashes.mjs` **last**, after any change to the bundled Hochrhein world, terrain or bake files, or CI's drift test fails.
- [ ] **Step 6:** Commit: `feat(load): committed hashes of the world's data files (#2163)`.

### Task 2: The cache module

**Files:** `datacache.js`, `tests/datacache.test.mjs`

**Interfaces:**
- Consumes: nothing from the page; everything is passed in.
- Produces:
  - `DATA_CACHE_TIMEOUT_MS = 1500`, `storeKey(url): string` = `` `data:${url}` ``
  - `dataCacheOn({ search, blocked }): boolean`: `datacache=0` gives false, `datacache=1` gives true, otherwise `!blocked`
  - `cachedFetch({ hashes, get, fetchFn, log, timeoutMs = DATA_CACHE_TIMEOUT_MS }): (url, opts) => Promise<{ ok, arrayBuffer() }>`; `log` is `{ hits: string[], misses: string[] }` and gets each URL that has an entry in `hashes`
  - `fillCache({ urls, hashes, set, fetchFn, hashOf }): Promise<string[]>`, the URLs stored; `set(key, value)` resolves true or false, as `idbSet` does

- [ ] **Step 1: Write the failing tests** `tests/datacache.test.mjs`, with fakes for `get`, `set` and `fetchFn`

| Test | Assert |
|---|---|
| `cachedFetch_validEntry_noNetwork` | `ok === true`, `arrayBuffer()` gives the stored buffer, `fetchFn` not called, URL in `log.hits` |
| `cachedFetch_otherHash_fetches` | `fetchFn` called once with the same `url` and `opts`, URL in `log.misses` |
| `cachedFetch_truncatedEntry_fetches` | right hash, `byteLength !== size`: fetched |
| `cachedFetch_malformedEntry_fetches` | `null`, `{}`, `{ hash, buf: 'x' }`: fetched each time |
| `cachedFetch_storeThrows_fetches` | `get` rejects: fetched, no rejection |
| `cachedFetch_storeHangs_fetchesAfterTheTimeout` | `get` never settles, `timeoutMs: 20`: fetched |
| `cachedFetch_unknownUrl_plainFetch` | URL not in `hashes`: `get` not called, not in `log` |
| `fillCache_matchingBytes_storedUnderTheKey` | `set` got `'data:./a.bin'` and `{ hash, buf }`; `fetchFn` got `{ cache: 'force-cache' }`; returns `['./a.bin']` |
| `fillCache_bytesOfAnotherDeploy_notStored` | hash differs: `set` not called, returns `[]` |
| `fillCache_oneFails_theNextIsStillTried` | first `fetchFn` rejects, second URL `set` gives false, third stored: returns only the third |
| `fillCache_oneAtATime` | at most one `fetchFn`/`set` pair open at any moment |
| `dataCacheOn_queryWinsOverBlocked` | the three rules above |

- [ ] **Step 2:** Run `node --test tests/datacache.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `datacache.js`. A size mismatch is checked before hashing. Clear the timeout timer once `get` answers.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(load): a store in front of the data file fetches (#2163)`.

### Task 3: Wire it into the load

**Files:** `game.js`, `tests/earlyfetch.test.mjs`, `tests/hermetic_api.py`, `tests/test_datacache.py`, `docs/12-project-glossary.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1's `DATA_HASHES`; Task 2's exports; `startEarly(urls, fetchFn)`; `idbGet` / `idbSet` (`game.js:667`); `fnv1a`.
- Produces: `window.__mm.dataCache(): { on: boolean, hits: string[], misses: string[], stored: string[], filled: boolean }`; `window.__noDataCache` read once at start.

- [ ] **Step 1: Update the source test.** In `gameJs_startsEarlyBeforeTheMapStage_...` the searched call becomes `startEarly(earlyUrls({ search: location.search, profile: GFX.profile }), DATA_CACHE.fetch);`. Its other assertions stay. Run `node --test tests/earlyfetch.test.mjs`. Expected: FAIL.
- [ ] **Step 2: Write the browser test** `tests/test_datacache.py`, launch and wait as in `tests/test_bake_ground.py`, one context, `gfx=light&datacache=1&season=green&advent=0`:

```python
def test_second_visit_reads_the_data_files_from_the_device(server):
    # first load: wait for start_ready(), then for window.__mm.dataCache().filled
    assert first["hits"] == [] and len(first["misses"]) == 7
    assert sorted(first["stored"]) == sorted(first["misses"])
    # second load in the same context; `asked` collects the paths of its requests from page.on("request")
    assert second["misses"] == [] and sorted(second["hits"]) == sorted(first["stored"])
    covered = {u.removeprefix("./") for u in first["stored"]}
    assert not [a for a in asked if a.lstrip("/") in covered], asked
    assert second_ground["source"] == "baked"          # window.__mm.groundBake()
    assert second_counts == first_counts               # window.__mm.counts
    assert errors == []
```

- [ ] **Step 3: Wire `game.js`.**
  - Above the `startEarly` call (`game.js:293`): `const DATA_CACHE = { on, log: { hits: [], misses: [] }, stored: [], filled: false, started: false, fetch }`. `on` is `dataCacheOn({ search: location.search, blocked: !!window.__noDataCache })`. `fetch` is `cachedFetch(...)` over `idbGet` when on, else a plain `(u, o) => fetch(u, o)`.
  - Next to `warmLooksDue` (`game.js:12032`): `fillDataCacheDue()`, called from `loop` after `warmLooksDue()`. It returns while `!DATA_CACHE.on`, `DATA_CACHE.started`, `!LOAD_DONE.ms`, `STAGE2.pending` or `LOOKS_WARM.pending`. Then it sets `started` and runs `fillCache` over `log.misses` without being awaited; when that settles it sets `stored` and `filled`.
  - Console, in the style of `logStageDone`: before filling `Saving N data files on this device for the next visit.`, after it `Saved N of M data files.` No line when there were no misses.
  - Add the `window.__mm.dataCache` hook next to `window.__mm.stage2`.
- [ ] **Step 4: Keep the suite as it is.** In `tests/hermetic_api.py` add an init script that sets `window.__noDataCache = true`, called in both wrappers next to `seed_returning_player`. Add a docstring line with the reason: otherwise every test page downloads its data files twice.
- [ ] **Step 5:** Run `node --test tests/*.test.mjs`. Expected: PASS, including `tests/worldaccess.test.mjs` and `tests/pwa.test.mjs`.
- [ ] **Step 6: Docs.** Glossary, "Load time and bakes": one entry **Data cache** (what it holds, `?datacache=0`). CHANGELOG under `[Unreleased]` / `Changed`, German with the `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: from the second visit on, the game takes the **world data** from the device instead of downloading it again, as long as it has not changed.
- [ ] **Step 7:** Commit: `perf(load): the second visit reads the world's data files from the device (#2163)`. Say in the PR body that `tests/test_datacache.py` runs on the GPU runners only.
