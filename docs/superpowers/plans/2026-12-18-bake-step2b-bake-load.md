# Bake step 2b: bake and load the terrain patches, both profiles (#2215) Implementation Plan

**Goal:** A Node script bakes the final terrain cut/fit patches per graphics profile (`fitN` 4 full / 2 light); the browser's `terrain` stage loads them instead of filling them, with a live-build fallback, a bake key and a drift check.

**Design:** `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md` (Step 2, Staleness, G1/G4/G5/G6, C1/C3/C5/C6/C7, "Step 2 builder decisions"). **Needs step 2a (#2211) merged:** `hochrhein-patchprep.js` (`prepareTerrainInputs`, `runTerrainPatches`), `pipeline/hochrhein-node.mjs` (`loadHochrheinNode({ fitN })`), `pipeline/patch_stats.mjs`.

## Global constraints

- No `three` in any new module; nothing installed; no build step.
- Do **not** touch `tests/world_fingerprint/`. PR body states **"fingerprint re-record pending — done in an interactive session before merge"** (C5). Never run the full browser suite or the fingerprint test; run `node --test tests/*.test.mjs` and only `tests/test_bake_terrain.py` (foreground, timeout >= 1500 s, never `run_in_background`).
- Commit and push before every Playwright run.
- Node bake runs: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node ...` where available.
- Quantise only the output (C3): the bake runs the live code at full precision.

### Task 1: Measure first (C7)

**Files:** none (measurement only)

Run `node pipeline/patch_stats.mjs`. Record per profile: cell counts, projected raw MB, Node wall time. Gates:
- projected raw > 5 MB for a profile: the file is gzipped (`zlib.gzipSync`, name `.bin.gz`) and decoded with `DecompressionStream('gzip')`; where that is missing, fall back (G5). Otherwise ship raw `.bin` (no decompression on old iPads).
- light-profile Node run <= 40 s: Task 5 uses the **full drift test**; else the **key-only** variant.

### Task 2: Split the fill from the network

**Files:** `terrainpatch.js`, `hochrhein-patchprep.js`

The browser still needs everything the cut network leaves behind (`ARMS` for the walls, `game.js:2893`; `cutFloorMin`, `uncutH`, `profileWeight`, `yieldBaseH` in the `ground`/`roads` stages), so the baked path skips **only** the cell filling.
1. In `terrainpatch.js` split `buildCuts` at the line `const G = TGRID, W = CUT_N + 1;` into `buildCutNetwork()` (everything above it plus the `if (HIDE) … c.bounds` line; `PADS` moves to factory scope) and `fillCutCells()` (the rest). Split `buildFit` into `yieldCells()` (the two `YIELD_CELLS.add` lines) and the cell loop; `FIT_STATS` stays after the loop. `buildCuts()` = network + fill and `buildFit()` = yield + loop, so the live path is unchanged.
2. Add `applyBaked(b)` to the factory: for each cut record `CUT_CELLS.set(key, p)`, `CUT_BASE` and `CUT_FLIPS` set or deleted exactly as `keep` does; each fit record `FIT_CELLS.set(key, p)`; then `FIT_STATS` with `ms` = the apply time.
3. `runTerrainPatches(P, baked = null)`: with `baked`, run `fitRoads` (same condition), `buildCutNetwork`, `applyBaked`, `yieldCells` and **no** fill / fit loop / `sealFitEdges` (the bake stores cells after the seal). Without it: unchanged.

### Task 3: Bake key and codec

**Files:** `terrainbake.js`, `hochrhein-load.js`, `tests/terrainbake.test.mjs`, `tests/hochrhein-load.test.mjs`

1. `terrainbake.js` (pure): `BAKE_VERSION = 1` (bump by hand on any change to the patch code's output), `fnv1a(u8)` (32-bit FNV-1a, hex), `bakeKey({ worldHash, terrainHash, fitN })` = `` `${worldHash}-${terrainHash}-n${fitN}-v${BAKE_VERSION}` ``, `encodeTerrainBake({ key, profile, fitN, CUT_N, grid, cut, fit })` -> `Uint8Array`, `decodeTerrainBake(u8)` -> `{ header, cut, fit }` (throws on a bad magic/version/length).
2. Format **TPB1**: `'TPB1'`, `uint32` header length, JSON header `{ format, version, key, profile, fitN, CUT_N, tile: 500, tiles: [{ tx, tz, offset, count }], counts }`, then records grouped by 500 m tile (from the cell's south-west corner, `grid.x0/z0`), inside a tile in Map order, cuts before fits. Record: `int32 i, int32 j, uint8 kind (0 cut, 1 fit), uint8 flags (1 base, 2 flips), uint16 0, float32 ref` then `int16` cm offsets from `ref` (`ref` = the cell's minimum); a base adds its own `float32 ref` + `int16[]`, flips add `uint8[CUT_N^2]`. Read with `DataView` (no alignment needs). The encoder throws on a non-finite value or an offset > 32767 cm.
3. `hochrhein-load.js`: where the bundled region world file and the bundled terrain are fetched, read the world as `arrayBuffer` (then `JSON.parse(new TextDecoder().decode(buf))`), and return `worldHash` / `terrainHash` = `fnv1a` of those bytes; `null` for a generated world, an IndexedDB terrain or a missing file. Extend the test fakes with `arrayBuffer()` where needed; existing assertions stay.
4. Tests (`tests/terrainbake.test.mjs`): `fnv1a(new TextEncoder().encode('a')) === 'e40c292c'`; round trip of two synthetic cut cells (one with base and flips) and one fit cell: same keys and flags, every value within 0.005 m; a flipped magic byte and a truncated buffer throw; an encoder input with `NaN` throws.

### Task 4: Bake script and the baked files

**Files:** `pipeline/bake_terrain.mjs`, `data/bake_hochrhein_full_terrain.bin`, `data/bake_hochrhein_light_terrain.bin`, `data/README.md`

1. `pipeline/bake_terrain.mjs [--check]`: per profile (`profileSettings` of `gfxprofile.js`, so `fitN` comes from one place): `loadHochrheinNode({ fitN })`, the key from `fnv1a` of `data/world_hochrhein.json` / `data/terrain_hochrhein.mmh`, encode `CUT_CELLS`/`CUT_BASE`/`CUT_FLIPS`/`FIT_CELLS`, write the file, print counts and sizes. `--check` re-bakes in memory and compares with the committed file (same key, same cell keys, every value within 0.01 m); exit 1 with "re-run node pipeline/bake_terrain.mjs" on a difference.
2. Run it, commit both files (or `.bin.gz`, Task 1), add one line per file to `data/README.md` (what, how to regenerate, when: after any change to the two inputs or the patch code, with a `BAKE_VERSION` bump for code).

### Task 5: Drift test (C6)

**Files:** `tests/terrainbake-drift.test.mjs`

- Full variant (Task 1 gate passed): `loadHochrheinNode({ fitN: 2 })` live, decode the committed light file, assert the key matches the input files, the cut/fit key sets are equal and every value is within 0.01 m. Then decode the full file and assert only its key.
- Key-only variant: decode both files and assert their keys equal `bakeKey` of the current input files; the value check lives in `bake_terrain.mjs --check`.
Failure message: "terrain bake is stale: run node pipeline/bake_terrain.mjs".

### Task 6: Load in the browser

**Files:** `game.js`

1. At the start of the `terrain` stage (`game.js:565`), start `fetch('./data/bake_hochrhein_' + <active profile> + '_terrain.bin')` without awaiting it (`?nobake=1` skips it).
2. After `prepareTerrainInputs`, use the bake only if: the region is `hochrhein`, no generated world, `L && REAL && !NO_PROFILE`, both hashes non-null, the fetch is ok, decoding succeeds and `header.key === bakeKey({ worldHash, terrainHash, fitN: GFX.fitN })`. Then `runTerrainPatches(PREP, decoded)`, else `runTerrainPatches(PREP)`. Log once: `console.info('terrain patches: baked (…)')` or `console.warn('terrain patches: built live: <reason>')`; the game always starts (G5).
3. `window.__mm.terrainPatches = () => ({ source, key, cut, fit, keysHash, sample })`: `source` `'baked'|'live'`, `keysHash` = `fnv1a` of the sorted cut keys + `'|'` + sorted fit keys, `sample` = the values of every 50th key of each sorted list.

### Task 7: Browser check (G6)

**Files:** `tests/test_bake_terrain.py`

Page fixture as `tests/test_world_fingerprint.py` (`start_ready`, `?season=green&advent=0`). For `gfx=light` and `gfx=full`: load once normally and once with `&nobake=1`; assert `source` is `'baked'` / `'live'`, the same `keysHash`, and the samples within 0.01 m. Run only this file, in the foreground.

### Task 8: CHANGELOG and PR

**Files:** `CHANGELOG.md`

Under `[Unreleased]` / `### Changed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Die Welt lädt schneller: das **Gelände** an Strassen und Unterführungen kommt fertig berechnet mit, statt beim Start im Browser gebaut zu werden.
  - en: The world loads faster: the **terrain** along roads and underpasses ships precomputed instead of being built in the browser at start.
```

PR body: `patch_stats` output, file sizes (raw and gzip) vs 5 MB, which drift variant, the Node bake time, and **"fingerprint re-record pending — done in an interactive session before merge"** (plus the GPU-browser `terrain` timings, full/light, normal/4x throttled, in that session).
