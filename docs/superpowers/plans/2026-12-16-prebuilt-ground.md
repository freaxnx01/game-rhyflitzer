# Pre-built field refinement, part 1 (#2191) Implementation Plan

**Goal:** `refineDraped` replays recorded `drapeDev` outcomes from `data/ground_hochrhein_full.mmg` (format `MMG1`) where a parcel's key matches; everything else builds as today. The world stays identical.
**Spec:** `docs/superpowers/specs/2026-12-16-prebuilt-ground-design.md` (measurement, format, keys, assumptions).
**Landing order:** this is part 1; #2201 (the lift tape, light file) lands after it.
Buildless: no package.json deps. Node tests `node --test tests/<file>.mjs`; one browser test file, run in the foreground. No full Playwright suite.

### Task 1: Refine tape in world.js (TDD)

**Files:** `world.js`, `tests/world.test.mjs`

1. Tests first in `tests/world.test.mjs` (next to the `meshLift` tests, ~line 1729): a draped mesh on a bumpy `hAt` (e.g. `([x, z]) => 3 * Math.sin(x / 7) * Math.cos(z / 5)`, a 60 x 40 m rectangle split into 2 triangles then `subdivideTris(..., 48)`):
   - `refineDraped` with `{ record: [] }` returns deep-equal output to no tape, and the record holds only 0/1.
   - replay with `bitReader` over that record returns deep-equal `pts` and `tris`, and calls `hAt` fewer times (count with a wrapper).
   - a tape one bit short, or one bit long, throws `TapeMismatch`.
2. Red. Implement: `export class TapeMismatch extends Error {}`; `export function drapeDev` (only add `export`); `refineDraped(pts, tris, hAt, tol, minEdge, step, tape = null)`: the test at `world.js:1722` becomes `lens[i] <= minEdge` -> done; else `ok = tape?.replay ? tape.replay.next() === 1 : drapeDev(...) <= tol`; `tape?.record?.push(ok ? 1 : 0)`. After the pass loop: `if (tape?.replay && !tape.replay.done()) throw new TapeMismatch('refine tape has bits left')`. The bit reader lives in Task 2; for this task's tests import it from `prebuilt.js` once Task 2 exists, or write the test's reader inline (`{ next, done }`, `next` throws `TapeMismatch` past the end).
3. `node --test tests/world.test.mjs`: green.

### Task 2: prebuilt.js -- MMG1, keys (TDD)

**Files:** `prebuilt.js`, `tests/prebuilt.test.mjs`

1. Tests first (`tests/prebuilt.test.mjs`, style of `tests/mmh2.test.mjs`):
   - `encodeMmg1({ profile: 'full', region: 'hochrhein', code: 'abcd0123', lists: { fields: [{ key: 'k1', bits: [1,0,1] }, null, { key: 'k3', bits: [0,0,0,0,0,0,0,0,1] }], eraFields: [] } })` -> `decodeMmg1` gives the header (`format: 'MMG1'`, `sections: ['refine']`), `parcel('fields', 1) === null`, `parcel('fields', 2).key === 'k3'` and its reader yields 0 x8 then 1 then throws `TapeMismatch`; `(8 + headerLen) % 4 === 0`; bad magic / short buffer throw.
   - `createHash()`: same inputs same hex; `num(0.1)` vs `num(0.1 + 1e-17)` equal, `num(1)` vs `num(1 + 2 ** -52)` differ.
   - `terrainCellKey`: a fake grid `{ x0: 0, z0: 0, dx: 16, dz: 16, nx: 4, nz: 4, h: Float32Array(25) }` with `cutAt(n)`, `flipsAt(key)`, `fitAt(n)`; changing one fit height in cell (2,1) changes `parcelKey` for a parcel over that cell and not for one over cell (0,3).
   - `codeKey([f, g], { a: 1 })` changes when a function's text or a constant changes.
   - `loadMmg1(fakeFetch, url)`: a gzip (via `CompressionStream`) of an encoded file decodes; a 404, a non-gzip body or bad magic resolve to `{ error }`, never throw.
2. Red. Implement `prebuilt.js` (pure, header comment like `mmh2.js`): layout per spec (header JSON padded with spaces, then the refine bits LSB-first, parcels back to back; each record `[key, nBits]`, offsets cumulative); `bitReader(u8, start, count)`; `createHash()` = FNV-1a 32 over bytes, `num` writes the float64 little-endian bytes, `int`, `str`, `hex()`; `terrainCellKey(grid, at)` returning a cached `(i, j) => hex` over the four `grid.h` corners, the cut patch heights + flips and the fit patch heights of cell `i + j * (nx + 1)`; `parcelKey(pts, tris, grid, cellKey)` hashing `pts`, `tris` and `cellKey` for every cell under the bbox of `pts` (clamped to the grid); `codeKey(fns, consts)`; `loadMmg1(fetchFn, url)`. Import `TapeMismatch` from `world.js`.
3. Green.

### Task 3: game.js loader, replay, record mode

**Files:** `game.js`, `regions.js`, `tests/test-map.json`

1. `regions.js` hochrhein: `ground: './data/ground_hochrhein_{profile}.mmg'` (#2191 comment).
2. `game.js`: import from `prebuilt.js`; `drapeDev`, `patchH`, `TapeMismatch` from `world.js`. Query flags `PREBUILD = ?prebuild=ground`, `PREBUILT_OFF = ?prebuilt=0`.
3. After `HFILE` (`game.js:559`): start `GROUND_FILE` = `loadMmg1(fetch, REGION.ground.replace('{profile}', GFX.profile))` only when `REGION.ground && GFX.fieldRefine && !PREBUILD && !PREBUILT_OFF`, else `Promise.resolve(null)`.
4. At the ground stage start (`game.js:2676`): `await` it; compute `CODE = codeKey([refineDraped, drapeDev, patchH, terrainH, meshH], { FIELD_TOL, FIELD_MIN_EDGE, FIELD_STEP, FIELD_LIFT, CUT_N, FIT_N })`; keep the file only if `header.code === CODE` and `header.profile === GFX.profile`; `window.__mm.counts.prebuilt` = `none` / `used` / `code-mismatch` / `error`. Build `cellKey = terrainCellKey(TGRID, { cutAt: (n) => CUT_CELLS.at[n], flipsAt: (k) => CUT_FLIPS.get(k), fitAt: (n) => FIT_CELLS.at[n] })` (call `meshH(TGRID.x0, TGRID.z0)` first so `TGRID.h` exists).
5. `fieldMeshes` (`game.js:1220`) with refinement on: `key = parcelKey(pts, tris, TGRID, cellKey)` only when a file or record mode is active. Record mode: `tape = { record: [] }`, store `{ key, bits }` per `[countsKey][idx]` (`null` for skipped parcels). Matching file record: replay; on `TapeMismatch` recompute that parcel without a tape. Count `replayed` / `computed` in `counts[countsKey]`.
6. After the `eraFields` line: in record mode `window.__mm.prebuilt = { profile: GFX.profile, b64 }` (base64 of `encodeMmg1`, code = `CODE`, region = `REGION.id`).
7. `tests/test-map.json`: `"prebuilt.js": ["test_prebuilt_ground.py", "test_fields.py"]`.
8. `node --test tests/world.test.mjs tests/prebuilt.test.mjs tests/regions.test.mjs` green (fix a regions test that pins the object shape, if any).

### Task 4: Node builder, data file, docs

**Files:** `pipeline/prebuild_ground.mjs`, `data/ground_hochrhein_full.mmg`, `data/README.md`, `docs/11-pipeline-osm.md`

1. `pipeline/prebuild_ground.mjs` (Node 24, no packages; header comment per spec): `--region hochrhein --profile full --out data/ground_hochrhein_full.mmg`; `node:http` static server on the repo root (127.0.0.1, port 0); Chromium from `$CHROME` or the newest `~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome`, args `--headless=new --remote-debugging-port=0 --use-angle=swiftshader --enable-unsafe-swiftshader --user-data-dir=<mkdtemp>`; read `DevTools listening on ws://...` from stderr; `PUT /json/new?<page url>`; CDP `Runtime.evaluate` over the built-in `WebSocket` every 2 s (timeout 15 min) for `window.__mm?.prebuilt?.b64`; fail fast on a page error (`Runtime.exceptionThrown`); `zlib.gzipSync(level 9)`; write; print parcels and bytes; kill Chromium, remove the temp dir.
2. Run it: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 node pipeline/prebuild_ground.mjs` (CI: Chromium from `python -m playwright install chromium`). If no Chromium is available, say so in the PR and skip steps 2-3: the file comes in the measurement session.
3. Commit the file (expect ~0.1 MB).
4. Docs: `data/README.md` table row (format MMG1, derived from the world and terrain files, same sources); `docs/11-pipeline-osm.md` a short section: when to rerun (after a world, terrain, terrain-stage or `refineDraped` change; `counts.fields.computed > 0` shows stale parcels).

### Task 5: Browser test, fingerprint

**Files:** `tests/test_prebuilt_ground.py`

1. Write `tests/test_prebuilt_ground.py` (style of `tests/test_fields.py`, `ARGS`, `server`, `start_ready`, `?season=green&advent=0&gfx=full`, timeouts 300 s):
   - page A `?prebuild=ground`: wait for `window.__mm.prebuilt`, take `b64`, `gzip.compress(base64 bytes, mtime=0)`; close.
   - page B: route `**/data/ground_hochrhein_full.mmg` to those bytes; page C `?prebuilt=0`. On both wait for `start_ready()`, read `window.__mm.counts`, and the `geometryDigest()` entries of `roleDigestKeys(['field', 'meadow'])`.
   - assert B `counts.prebuilt == 'used'`, `fields.replayed == fields.n`, `fields.computed == 0`; C `counts.prebuilt == 'none'`; B and C digests equal and `fields.tris` equal.
   - page D: route the file to `b'not gzip'`: loads, `counts.prebuilt == 'error'`, digest equals C.
2. Run it in the foreground: green.
3. Run `tests/test_world_fingerprint.py` once as it is (foreground, timeout 20 min): green with the committed file (no baseline change). A diff is a bug, never a re-record.

### Task 6: Changelog

**Files:** `CHANGELOG.md`

1. `TZ=Europe/Zurich date '+%F %H:%M'`; under `## [Unreleased]` `### Changed`, newest first:
   - `<ts>` Die **Felder** werden schneller geladen: die Verfeinerung kommt **vorberechnet** aus der Pipeline (volle Grafik).
   - `  - en: **Fields** load faster: their refinement comes **pre-built** from the pipeline (full graphics).`
