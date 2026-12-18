# Bake step 3: bake and load the field ground, light profile (#2212) Implementation Plan

**Goal:** For the light profile, the pipeline bakes the final height of every field point (today's fields and the 1952 `eraFields`); the browser recomputes the cheap 2D topology and skips `meshLift`, with a live fallback.

**Design:** `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md` (Step 3, G2/G4, C3/C4/C7, "Step 3 builder decisions"). Builds on step 2 (#2215): `terrainbake.js` (`bakeKey`, `fnv1a`, TPB1), `pipeline/bake_terrain.mjs`, `pipeline/hochrhein-node.mjs`, the `BAKED` / `BAKE_KEY` block in `game.js` (~:612-624).

## Global constraints

- Light only. Full keeps its live field path (`GFX.fieldRefine` true) unchanged.
- No `three` in any new module; nothing installed; no build step.
- Do **not** touch `tests/world_fingerprint/`. PR body: **"fingerprint re-record pending — done in an interactive session before merge"** (C5).
- Run `node --test tests/*.test.mjs` and only `tests/test_bake_fields.py` (foreground, timeout >= 1500 s, never `run_in_background`); never the full suite.
- Commit and push before every Playwright run.
- Node bake runs: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node ...` where available.
- C3: the bake runs the live code at full precision; only stored values are quantised.

### Task 1: Vendored triangulator

**Files:** `vendor/earcut/earcut.js`, `vendor/earcut/LICENSE`, `vendor/README.md`, `triangulate.js`, `tests/triangulate.test.mjs`

1. Copy `https://cdn.jsdelivr.net/npm/three@0.187.0/src/extras/lib/earcut.js` (three's copy of mapbox earcut 3.0.2, matches the importmap's three) byte for byte to `vendor/earcut/earcut.js`; add earcut's ISC licence as `LICENSE` and a `vendor/README.md` row (version, licence, used by `triangulate.js`, sha256, "must match the three version in index.html's importmap").
2. `triangulate.js`: `export function triangulateRing(ring, holes = [])` with `ring`/`holes` as `[x, z]` arrays, mirroring `ShapeUtils.triangulateShape`: per ring, drop the last point once if it exactly equals the first (and length > 2); flatten, hole start indices, `earcut(vertices, holeIndices)`, return index triples. Never mutate the inputs.
3. Test: a square -> 2 triangles; a closed square (last == first) gives the same result as the open one; a square with a square hole -> 8 triangles, all indices < 8.

### Task 2: Split `drapeField`, move the depot rect

**Files:** `fielddrape.js`, `depot.js`, `game.js`, `tests/fielddrape.test.mjs`

1. `fielddrape.js`, behaviour-neutral (C2), split `drapeField` into:
   - `fieldTopology(f, { triangulate, depotRect })` -> `{ pts, tris }` or `null` (triangulate, `subdivideTris`, `cutRect`, empty check);
   - `liftField(pts, tris, terrainH)` -> `y[]` (= `h[i] + up[i]`, exactly as today);
   - `drapedFrom(f, pts, tris, y)` -> `{ draped, cx, cz }` (centroid, face-up flip, `ids`);
   - `drapeField(f, opts)` = topology, optional `refineDraped`, `liftField`, `drapedFrom`.
   - `drapeFieldBaked(f, y, opts)` -> `{ d, live }`: topology; `null` topology -> `{ d: null, live: false }`; if `!y` or `y.length !== pts.length` -> `{ d: drapeField(f, opts), live: true }`; else `{ d: drapedFrom(f, pts, tris, y), live: false }`.
2. Move `depotSlabRect`, `DEPOT_FIELD_GAP`, `growRect` from `game.js` (~:849-853) to `depot.js`; export `depotSlabRect` and `depotFieldRect()` (= slab grown by the gap). `game.js` imports both; `depotGround` keeps `depotSlabRect()`, `fieldMeshes` uses `depotFieldRect()`.
3. `game.js` `fieldMeshes`: `triangulate: triangulateRing` (import from `./triangulate.js`) instead of `THREE.ShapeUtils.triangulateShape`.
4. Test: a synthetic parcel on a flat `terrainH`: `drapeField` equals `drapedFrom(fieldTopology, liftField)`; `drapeFieldBaked` with the same `y` gives the same `draped`, with a short `y` gives `live: true`.

### Task 3: FPB1 codec

**Files:** `fieldbake.js`, `tests/fieldbake.test.mjs`

1. `fieldbake.js` (pure): `FIELD_BAKE_VERSION = 1` (bump by hand on any change to the light field output: `fielddrape.js`, `subdivideTris`/`cutRect`/`meshLift` in `world.js`, `triangulate.js`, the depot rect), `encodeFieldBake({ terrainKey, profile, records })` -> `Uint8Array`, `decodeFieldBake(u8)` -> `{ header, lists: [Map<index, Float32Array>, Map<index, Float32Array>] }` (throws on bad magic/version/length).
2. Format: `'FPB1'`, `uint32` header length, JSON header `{ format, version, terrainKey, profile, tile: 500, tiles: [{ tx, tz, offset, count }], counts: [n0, n1] }`, records grouped by the 500 m tile of `(cx, cz)`. Record: `uint8 list` (0 today, 1 1952), `uint8 0`, `uint16 0`, `uint32 index`, `uint32 n`, `float32 ref` (min of y), `int16[n]` cm offsets. `n = 0` for a parcel with no triangles. Encoder throws on a non-finite value or an offset outside int16.
3. Tests: round trip of 3 records over 2 tiles within 0.005 m; `n = 0` survives; flipped magic, truncated buffer and `NaN` input throw.

### Task 4: Measure, bake, commit

**Files:** `pipeline/bake_fields.mjs`, `data/bake_hochrhein_light_fields.bin`, `data/README.md`

1. `pipeline/bake_fields.mjs [--check]`: `profileSettings('light')`; exit 1 if its `fieldRefine` is true. `loadHochrheinNode({ fitN })`; `terrainKey = bakeKey({ worldHash, terrainHash, fitN })` (the light terrain bake's key, C4). For list 0 `L.fields`, list 1 `L.eraFields`, every index whose `FIELD_KINDS[f.kind]` exists: `fieldTopology` with `triangulateRing` and `depotFieldRect()`, then `liftField` with `HW.terrain.terrainH`; record `{ list, index, cx, cz, y }`. Print parcels, points, triangles, bytes raw and gzip (`zlib.gzipSync`), Node ms. `--check` re-bakes in memory: same `terrainKey`, same records and `n`, every value within 0.01 m, else exit 1 with "re-run node pipeline/bake_fields.mjs".
2. Expected (enrichment probe): ~305 k points, ~0.70 MB raw. **Gate:** light terrain (3.05 MB) + fields must stay <= 5 MB raw; otherwise stop and report.
3. Run it, commit the file, add a `data/README.md` row and paragraph (what, regenerate when the inputs, the terrain bake or the field code change, `FIELD_BAKE_VERSION`).

### Task 5: Drift test

**Files:** `tests/fieldbake-drift.test.mjs`

`loadHochrheinNode` light, re-bake in memory as Task 4 (import the script's bake function), decode the committed file: `terrainKey` equals the current light `bakeKey`, same record set and `n`, every value within 0.01 m. Message: "field bake is stale: run node pipeline/bake_fields.mjs".

### Task 6: Load in the browser

**Files:** `game.js`

1. Next to `BAKE_FETCH`: `FIELD_FETCH` for `./data/bake_hochrhein_light_fields.bin`, only if `BAKE_FETCH` is started and `!GFX.fieldRefine`.
2. Before the two `fieldMeshes` calls (~:2277): `FIELD_BAKED` = decoded file only if `BAKED` (terrain from the bake), `DEPOT_ON`, `!GFX.fieldRefine`, fetch ok, decode ok, `header.terrainKey === BAKED.header.key`. Else a reason (`'terrain built live'`, `'profile refines fields'`, `'fetch failed'`, `'decode failed (…)'`, `'terrain key mismatch'`). Log once `console.info('fields: baked (…)')` / `console.warn('fields: built live: <reason>')`.
3. `fieldMeshes(list, countsKey, bands = [], baked = null)`: with `baked`, `drapeFieldBaked(f, baked.get(idx), opts)`; count `live` results; warn once if any. Calls pass `FIELD_BAKED?.lists[0]` / `[1]`.
4. `window.__mm.fieldBake = () => ({ source, reason, live, sample })`: `source` `'baked'|'live'`, `live` = parcels draped live on the baked path, `sample` = `{ fields, eraFields }`, each the flattened first draped triangle of every 100th parcel index, collected in `fieldMeshes`. Do not add keys to `window.__mm.counts`.

### Task 7: Browser check

**Files:** `tests/test_bake_fields.py`

Page fixture as `tests/test_bake_terrain.py`. `gfx=light`: normal load -> `source == 'baked'`, `live == 0`; `&nobake=1` -> `source == 'live'`; same `counts.fields.tris` / `counts.eraFields.tris`; samples within 0.01 m. `gfx=full`: `source == 'live'`, reason `'profile refines fields'`. Triangulator identity: in one page, `import('three')` and `import('./triangulate.js')`, fetch `./data/world_hochrhein.json`, compare `ShapeUtils.triangulateShape` and `triangulateRing` for every ring of `fields` and `era.fields`: 0 differences. Run only this file, foreground.

### Task 8: CHANGELOG and PR

**Files:** `CHANGELOG.md`

Under `[Unreleased]` / `### Changed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Im **leichten Grafikprofil** lädt die Welt schneller: die **Felder** liegen fertig berechnet bei, statt beim Start dem Gelände angepasst zu werden.
  - en: In the **light graphics profile** the world loads faster: the **fields** ship already fitted to the ground instead of being fitted at start.
```

PR body: bake output (parcels, points, raw/gzip size, light total vs 5 MB), Node bake ms, the triangulator check result, and **"fingerprint re-record pending — done in an interactive session before merge"** (plus the GPU-browser light `ground` timings, normal and 4x throttled, in that session).
