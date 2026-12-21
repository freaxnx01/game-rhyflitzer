# Pre-built ground data, phase 1: the field draping (#2191)

## Problem
The `ground` stage costs 11.7 s of the 44.6 s full load (49.5 s of 187 s throttled, #2163 measurement round 2). #2163's principles: a pipeline-built file may accelerate the load, built by the game's own JS, used only when it matches, the JSON path stays, and the world stays identical (`tests/test_world_fingerprint.py`).

## Measurement (2026-12-16, main `635eefa2`, GPU browser, full profile, one instrumented page load per row)
A temp copy of `game.js` timed each part of the ground block (`game.js:2676-2763`):

| part | full | light |
|---|---:|---:|
| lattice (`groundVertex` over 295 k vertices) | 0.9-2.0 s | 1.0-3.2 s |
| 922 cut patches / fit patches (57 k full, 70 k light) | 0.4-0.6 / 1.9-3.6 s | 0.6 / 1.7 s |
| cave, streams, water polygons | 0.3 s | 0.3 s |
| **fields** (`fieldMeshes`, 4289 parcels) | **10.1 s** | 3.6 s |
| of that: `refineDraped` | 6.1 s | off (`gfxprofile.js:8`) |
| of that: `meshLift` | 2.4 s | 2.1 s |
| 1952 strips, role seal | 1.1 s | 0.5 s |

Sizes of candidate payloads (gzip, full; positions must stay bit-exact, see A7):

| payload | gzip |
|---|---:|
| grass y of all 2.0 M vertices, lossless float32 (best of byte planes / bit deltas) | 4.4 MB |
| same, rounded to 1 cm (not identical) | 2.2 MB |
| refined field x, z, y (552 k vertices) + triangles (825 k) | 3.5 + 3.2 MB |
| **`drapeDev` outcomes of `refineDraped`** (971 k bits) | **0.10 MB** |
| **`meshLift` pick per triangle** (835 k, 44 % none, max ordinal 139) | **0.40 MB** |

Replaying the recorded outcomes in the same page gave byte-identical `pts`/`tris` and lift arrays for all 4289 parcels and cut `refineDraped` from 6.1 to 3.9 s and `meshLift` from 2.4 to 0.8 s. What stays in a replayed `refineDraped` is its own bookkeeping (string edge keys, `Set`s, `edgeLen`), not terrain sampling.

## Design

### What is pre-built
Decisions, not results. The two expensive draping functions in `world.js` get an optional tape:
- `refineDraped(pts, tris, hAt, tol, minEdge, step, tape)` (`world.js:1711`): `tape.record` (an array) receives one bit per `drapeDev` call (1 = within `tol`, accepted); `tape.replay` (a bit reader) supplies those bits instead of calling `drapeDev`. Everything else runs as today, so the vertices, their order, the heights `h` (still `hAt` per new vertex) and the triangles are the same numbers. Replay throws `TapeMismatch` when the tape runs out or has bits left.
- `meshLift(pts, tris, h, hAt, step, tape)` (`world.js:1661`, part 2): per triangle the ordinal of the lattice point of the last strict improvement (`v > e`), or -1; replay walks the same lattice and evaluates `trisHeightAt`/`hAt` only at that ordinal. Same `e`, so the same `up`.
- `drapeDev` is exported (it is pure) for the code key.

### File `MMG1`
```
"MMG1" | uint32 LE header length | header JSON (UTF-8, space padded so 8 + length is a multiple of 4)
       | refine bits (LSB first, parcels back to back) | lift picks (uint16 LE, pick + 1, 0 = none; part 2)
```
Header: `{ "format": "MMG1", "profile": "full", "region": "hochrhein", "code": "<8 hex>", "sections": ["refine"], "lists": { "fields": [[key, nBits], ...], "eraFields": [...] } }`; part 2 adds `"lift"` to `sections` and a third number `nPicks` to each record. A parcel `fieldMeshes` skips (unknown kind, no triangles) is `null`. The builder gzips the whole file (`node:zlib`, deterministic); the game reads it with `DecompressionStream('gzip')`, so the download does not depend on the host compressing an unknown extension. Expected size: ~0.1 MB (part 1), ~0.5 MB (part 2, full), ~0.2 MB (light).

`prebuilt.js` (new, pure, no DOM, `node --test`): `encodeMmg1({ header, bits, picks })` / `decodeMmg1(u8)` returning `{ header, parcel(list, idx) -> { key, bits: reader, picks } | null }`, a 32-bit FNV-1a hasher over numbers (float64 bit patterns), `parcelKey(...)`, `terrainCellKey(...)`, `codeKey(fns, consts)`.

### Validity (world version + build-code version + profile)
- **Code key** (whole file): FNV of the source text (`Function.prototype.toString`) of `refineDraped`, `drapeDev`, `patchH`, the terrain's `terrainH` and `meshH` (and `meshLift`, `trisHeightAt` in part 2) plus `FIELD_TOL`, `FIELD_MIN_EDGE`, `FIELD_STEP`, `FIELD_LIFT`, `CUT_N`, `FIT_N`. A different key: the file is ignored.
- **Parcel key**: FNV over the parcel's coarse `pts`/`tris` (after `triangulateShape`, `subdivideTris`, the depot `cutRect`: `game.js:1225-1228`), so the world file's ring, the depot and three.js's triangulation are covered, and over the terrain data under the parcel's bounding box: the `TGRID.h` corners and every cut/fit patch's heights and flips in those cells (per-cell hashes cached). That covers whatever `game.js`'s terrain stage (`game.js:590-1100`) put into `terrainH`, so a road-profile fix re-keys only the parcels beside it. A parcel whose key differs is computed as today.
- **Profile**: `ground_<region>_<profile>.mmg`; the loader reads the file of `GFX.profile` only. Part 1 builds `full` only (light has no refinement).
- Season, snow and field colours are not in the file (computed at runtime as today).

### Game
- `regions.js`: Hochrhein gets `ground: './data/ground_hochrhein_{profile}.mmg'`; Ehrendingen and generated/editor worlds have none (JSON path, #2168).
- `game.js`: the fetch starts right after the world file is known (`game.js:559`) and runs during the terrain stage; `fieldMeshes` (`game.js:1220`) awaits nothing (the promise is awaited once at the ground stage start). Any fetch, gunzip, format or code-key error: no file. `?prebuilt=0` forces the JSON path.
- Per parcel: key match -> replay; `TapeMismatch` -> recompute that parcel. `window.__mm.counts.fields` (and `eraFields`) gain `replayed` and `computed`; `counts.prebuilt` names the file state (`none`, `used`, `code-mismatch`, `error`).
- Record mode `?prebuild=ground`: every parcel records its tape and key; after the 1952 strips `window.__mm.prebuilt = { profile, b64 }` (raw MMG1, base64). Record mode never reads a file.

### Builder: Node with the game's own code
`pipeline/prebuild_ground.mjs` (Node 24, no npm packages): serves the repo root (`node:http`), launches headless Chromium (`$CHROME`, else the Playwright cache `~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome`) with `--headless=new --remote-debugging-port=0 --use-angle=swiftshader --enable-unsafe-swiftshader`, opens `index.html?prebuild=ground&gfx=full&season=green&advent=0` over CDP (Node's built-in `WebSocket`), polls `window.__mm.prebuilt`, gzips and writes `data/ground_hochrhein_full.mmg`. Run under the memory cap on agent-dev. The data is whatever the page computed, so it is the game's code by construction.

### Tests
- `tests/world.test.mjs`: tape record -> replay gives deep-equal `refineDraped` output on random draped meshes; short/long tapes throw `TapeMismatch`; no tape = today's output.
- `tests/prebuilt.test.mjs`: encode/decode round trip, bit packing across parcels, `null` records, key sensitivity (one height in one patch cell changes only the keys of parcels over that cell), code key changes with a function's text.
- `tests/test_prebuilt_ground.py` (browser, full profile): page 1 `?prebuild=ground` -> bytes; page 2 with the file routed in -> `counts.fields.replayed == n`, `computed == 0`; page 3 `?prebuilt=0`; field-role digests (`window.__mm.roleDigestKeys` + `geometryDigest`) equal on 2 and 3. A corrupt file falls back (page loads, `counts.prebuilt == 'error'`).
- `tests/test_world_fingerprint.py` unchanged; it now runs with the committed file.

### Measurement (interactive session after the pipeline run)
Per-stage time (the `__loadStageHook` method of #2163) and transferred bytes, `?prebuilt=0` vs default, full and light, normal and throttled, on the GPU browser.

## Split
- **Part 1 (#2191):** format, `prebuilt.js`, the refine tape, loader, record mode, Node builder, `ground_hochrhein_full.mmg`, tests.
- **Part 2 (#2201, lands after #2191):** the `meshLift` tape, the `lift` section, `ground_hochrhein_light.mmg`.

## Assumptions
- **A1** [confirmed] "Boden zuerst": ground first; terrain fit and markings are later phases.
- **A2** [confirmed] "Node im Pipeline-Build mit demselben JS-Code": the pipeline builds the data with Node using the game's own JS, never a Python re-implementation.
- **A3** [confirmed] The binary is an optional accelerator; the JSON build path stays; the editor stays on JSON for now (#2168).
- **A4** [confirmed] Ship compact data (quantised heights/colours/field vertices), not full meshes.
- **A5** [confirmed] Implementation through the pipeline with Sonnet after enrichment.
- **A6** [med] The Node builder runs the game page in headless Chromium and takes the data the page computed. Rejected: importing the ground stage into Node. It reads `CUT_CELLS`/`FIT_CELLS`/`CUT_FLIPS` (`hochrhein-terrain.js:52-54`), which `game.js`'s terrain stage fills (`game.js:820`, `:1041`, `:1086`) from ~500 lines of closures over `ROADS`, the decks and the hideout; `game.js` touches the DOM at top level (`game.js:222`) and imports three.js from a CDN import map (`index.html:1275`). Extracting that is the terrain phase's refactor, not a minimal one.
- **A7** [med] Phase 1 pre-builds the field draping, not the grass lattice and patch heights. The fingerprint sums drawn positions to 1e-3 (`worldprobe.js` `digestEntry`), so heights must stay bit-exact: lossless they are 4.4 MB gzip for at most ~3.5 s, and rounded (2.2 MB) they change the world. Rejected: lattice heights. The grass parts' remaining cost is geometry building (58 k `PlaneGeometry`, seam snapping, normals), which data cannot skip.
- **A8** [med] The file holds decisions (tapes), not refined vertices and triangles. Measured: 0.10 + 0.40 MB against 6.7 MB, both bit-exact. Rejected: results.
- **A9** [med] Validity is a code key plus a per-parcel key over the parcel's coarse mesh and the terrain data under it. Rejected: a world-file hash plus a hand-bumped build version: it misses `game.js`'s terrain stage, and keying on `game.js`'s text would invalidate the whole file on almost every PR.
- **A10** [med] One gzip-wrapped file per profile, decoded with `DecompressionStream`. Rejected: relying on the host to compress `.mmg`, and one file for both profiles (light would download the refine bits it never uses).
- **A11** [med] A stale parcel falls back silently and shows in `counts`; rebuilding is a documented pipeline step like the world file, not a CI gate. Rejected: a test that fails on any stale parcel (every terrain or `world.js` PR would have to run the builder).
- **A12** [med] Both paths are tested by one browser test that records the file in-page and routes it into a second page, compared against `?prebuilt=0`; the fingerprint test stays as it is. Rejected: running the 20 min fingerprint twice.
- **A13** [med] The lift pick is the ordinal of the last strict improvement, stored as uint16 + 1; the encoder throws at 65535 (max seen 139). Rejected: storing the lift values (1.4-2.4 MB gzip, measured).
- **A14** [high] Season, snow and field colours stay at runtime: the tapes do not depend on them.

## Consequences
- Expected saving, full: ~2.2 s (part 1) + ~1.5 s (part 2) normal, roughly 4x that throttled (~9 s + ~6 s); light: ~1.3 s (part 2). That is well below #2191's 9-10 s estimate: the estimate assumed lattice heights could be quantised; with bit-exact identity they cannot pay for their download (A7).
- Download: +~0.1 MB (part 1), +~0.4 MB (part 2) for full, ~0.2 MB light.
- Key hashing adds work at load (estimated well under 0.2 s; measured in the interactive session).
- Refinement decisions are recorded in Chromium's V8; Safari replays them, so an iPad draws the same fields as Chromium (on the JSON path its own `Math.hypot` could differ in the last bit).
- Each `world.js` change to the listed functions or a terrain-stage change stales the file (wholly or per parcel) until the builder runs again.

## Out of scope (noted, not acted on)
- `refineDraped`'s bookkeeping (3.9 s even when replayed): numeric edge keys instead of strings would speed both paths. A runtime change, its own issue.
- Grass patches (2-4 s) and the role seal (1 s): runtime geometry work, not data.
- Terrain fit (phase 2) and markings (phase 3), Web Workers, the editor (#2168).
