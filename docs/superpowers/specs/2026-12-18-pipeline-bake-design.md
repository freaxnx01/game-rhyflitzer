# Pipeline bake: terrain patches and field ground computed once (#2200)

Status: draft 2026-12-18. Epic #2200 (performance on weak devices). Replaces the parked record/replay approach of #2191 / #2201
(decision: https://github.com/freaxnx01/game-rhyflitzer/issues/2200#issuecomment-7835623402).

## Intent

Rhyflitzer builds the whole 9.5 × 8 km Hochrhein region in the browser before the player can drive. On the GPU browser the
full profile is driveable after 44.6 s, of which **`terrain` 9.9 s + `ground` 11.7 s + `markings` 5.6 s** (light: 9.0 + 5.3
+ 5.1 s; 4× throttled full: 42.5 + 49.5 + 23.1 s, measurement
https://github.com/freaxnx01/game-rhyflitzer/issues/2163#issuecomment-7781989510). School iPads hung in a loading loop
(#2146), the maintainer's Galaxy Tab A8 needs 80 s. All of this is pure CPU work whose result depends only on the committed
data and the code, so it is the same on every device, every load.

The Zürich PoC (`poc/webgpu-zuerich`) loads a bigger, richer world faster because the pipeline bakes per-tile data once and the
browser only decodes and uploads. This design brings that to Rhyflitzer for the two stages that dominate: the terrain
cut/fit patches and the field ground.

**Why the maintainer wants it:** every lever of #2200 is to be used; record/replay (#2191) kept the world bit-identical and
saved only ~3.7 s, baking results accepts a small, bounded change of the world and should save roughly 15 s (full).

## Goals

- G1. The `terrain` stage no longer runs `fitRoads` / `buildCuts` / `buildFit` in the browser: it decodes baked cut and fit
  patches. Target: `terrain` ≤ 1.5 s full on the GPU browser (today 9.9 s).
- G2. The field part of `ground` (4289 parcels: triangulate, subdivide, `refineDraped`, `meshLift`; 10.1 s full / 3.6 s light)
  decodes baked field vertices and triangles instead. Target: `ground` ≤ 3 s full (today 11.7 s), ≤ 2.5 s light (today 5.3 s). In scope are both lists `fieldMeshes` builds on the
  default load (`game.js:2761-2762`): today's fields and the 1952 `eraFields` (built at start, shown by Ctrl+Y). *(Designer's call.)*
- G3. Both graphics profiles are baked: they differ in geometry (`GFX.fitN` 4 / 2 changes the fit patch layout,
  `GFX.fieldRefine` on / off changes the fields; `gfxprofile.js:8-9`). One bake file set per profile; the browser loads only
  the one for its profile.
- G4. Download budget (maintainer 2026-12-18): all baked files together for one profile ≤ **5 MB** transferred (gzip). ~15 s CPU
  saved vs ~2 s extra at ~10 Mbit/s school Wi-Fi. If the full profile's fields push it over 5 MB: bake the fields **only for
  light**, the full profile keeps building its fields in the browser (terrain patches are baked for both). The builder measures
  and reports the real sizes in the PR.
- G5. A browser fallback: if a baked file is missing, fails to decode or its key does not match (see Staleness), the game builds
  that part in the browser exactly as today and logs why. The game never refuses to start because of the bake.
- G6. The baked world matches the browser-built world within the quantisation step (≤ 1 cm in height, ≤ 1 cm in x/z) everywhere,
  checked by a Node test against the live code path.
  The road bake missed this until #2246 (up to 49 cm): it was computed on the rounded terrain, against C3. Since then every road height is
  computed on the live terrain, and `tests/roadbake-drift.test.mjs` compares the committed files with a live build.

## Non-goals

- `markings` (5.6 s) and the grass lattice (0.9–2.0 s): not in this design. Markings depend on the road ribbons of the `roads`
  stage and the bridge decks; first measure what is left after G1/G2, then decide (separate issue).
- Streaming / lazy districts (#2163 lever 9) and the WebGPU rewrite (#1802). The file layout is chosen so that streaming can
  reuse it later (per-tile sections, below), but the browser still loads and builds the whole region at start.
- Ehrendingen and the era / future / hand-traced variants: they keep the browser path (fallback) unless the bake is cheap to
  extend; the builder may include them if the same script covers them without extra code paths.
- Transient memory spikes in `roads` / `trees` (#2200 lever 6).

## Anti-goals (a failure even if it loads faster)

- A **visible** change: seams, cracks or steps between baked fields and the lattice, roads floating or sinking, z-fighting that
  was not there. Within 1 cm is invisible at the game's scale; anything that a screenshot comparison shows is a failure.
- A second copy of the geometry code. The pipeline must run **the same JS** as the browser (imported modules), not a Python
  re-implementation that drifts.
- Headless Chromium as the bake tool (the #2191 design). The bake runs in plain Node.
- Silent staleness: a data or code change that makes the shipped bake wrong without anyone noticing.
- New npm packages or a build step for the game. The bake script may import the vendored `three` modules; nothing is installed.

## Constraints

- Buildless static game on GitHub Pages; data files are committed to `data/` by hand, as all pipeline output is today
  (`data/README.md`). No workflow runs the pipeline.
- The bake job may need ~1 GB: run it under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0` on agent-dev, or on
  `agent-jobs` (user rule). It must not need the GPU browser.
- The world fingerprint (`tests/test_world_fingerprint.py`, probe on a 32×32 grid + geometry digest to 1e-3) is an exact gate
  today. Quantising **changes** it. The fingerprint is **re-recorded once** in the PR that switches the browser to baked data
  (two passes, `RECORD_WORLD_FINGERPRINT=1` then `=2`, foreground, ~20 min), like the MMH2 precedent (#2166). That PR states
  the maximum probe difference it saw.
- `buildFit` / `buildCuts` / `fitRoads` live in `game.js` (~:1062–1089) tangled with its closures (`FIT_ROADS`, `DUAL_PAIRS`,
  `HIDE`, `underLiftedDeck`, `fitCutRoads`, `profileWeight`); the field mesh code (`fieldMeshes`, ~:1220–1247) uses
  `THREE.ShapeUtils.triangulateShape`. Node cannot import `game.js`.

## How (decided)

### Step 1 — extract, behaviour-neutral

Move the terrain-patch work (`fitRoads`, `buildCuts`, `buildFit` and the closures they need) and the field-mesh work
(everything up to the final `fieldGeo`, i.e. triangulate → `subdivideTris` → `cutRect` → `refineDraped` → `meshLift`) out of
`game.js` into pure modules that take their inputs as arguments and return plain arrays / typed arrays, no THREE objects, no
DOM. `triangulateShape` may be imported from the vendored three in both browser and Node. `game.js` calls the new modules.
**The world fingerprint must stay identical without re-recording** — that is the proof the extraction changed nothing.
This step alone ships and is useful (it also prepares a Web Worker, #2200).

### Step 2 — bake and load the terrain patches

- A Node script `pipeline/bake_ground.mjs` (name the builder's call) loads `data/world_hochrhein.json` + `data/terrain_hochrhein.mmh`
  with the same decoders as the browser (`mmh2.js`, `hochrhein-terrain.js`), runs the extracted modules per profile, and writes
  the patches.
- Format: a small binary with a JSON header (like ZTH1 / MMH2): per patch cell its `(i,j)`, kind (cut / fit / flip) and the
  `Float32Array(W*W)` heights as **int16 cm relative to the cell's base height** (`baseH`), so ±327 m range at 1 cm.
- The browser's `terrain` stage reads the file and fills `CUT_CELLS` / `FIT_CELLS` / `CUT_FLIPS` directly.

### Step 3 — bake and load the fields

- Same script, per profile: for every parcel its final vertices (x, z as uint16 cm relative to the containing 500 m tile's
  origin, y as int16 cm relative to the tile's minimum) and triangles (uint16 indices per parcel), plus whatever per-vertex data
  `fieldGeo` needs that is not derivable cheaply (UV is derivable from `fieldUV`, colour from `fieldColour` — the builder decides
  what is stored vs recomputed, by measured cost).
- The browser's field step builds the `BufferGeometry` straight from the decoded arrays.

### Layout: one file per profile and kind, sectioned by 500 m tile

`data/bake_hochrhein_<profile>_<kind>.bin` (or one file per profile with two sections — builder's call). Inside, data is grouped
by the Zürich PoC grid size (500 m tiles) with an offset table, so a future streamer (#2163) can fetch or decode per tile
without a new format. Today the browser decodes all sections at start.

### Staleness

- The header carries a **bake key**: a hash of the input files (`world_hochrhein.json`, `terrain_hochrhein.mmh`) plus a
  `BAKE_VERSION` constant in the extracted modules. The browser computes the input part from what it already downloaded
  (cheap: the bytes are in memory) and compares; on mismatch → fallback (G5) and a console warning.
- `BAKE_VERSION` is bumped by hand whenever the extracted geometry code changes. To catch a forgotten bump, a Node test
  (`node --test`, runs in CI) re-bakes a few fixed tiles with the live code and compares them to the committed bake within the
  quantisation step; a difference fails CI with "re-run the bake".

### Verification

- Node: baked vs live within 1 cm for sample tiles (G6), round-trip of the codec, fallback on a corrupted / mismatched header.
- Browser (GPU browser, interactive session before merge): per-stage times with the `__loadStageHook` timing tool, full and
  light, normal and 4× throttled, against `main`; a screenshot comparison at a few field / road-cut spots; the fingerprint
  re-record with its max difference reported.

## Designer's calls after the builder check (2026-12-18)

These were settled by the designer, not the maintainer; check them while reading.

- **C1 Inputs are explicit.** The extraction (step 1) turns every input of the patch and field code into an argument: the
  world JSON parts, the terrain, and the derived registries it reads today (`PADS`, `GRADE_CUTS`, `LIFTED_DECKS`, `UNDERPASS`,
  `DUAL_PAIRS`, `HIDE`, `FINE_KEYS`, `patchCuts()`, `FIT_ROADS`, `fitCutRoads`). If any of them comes from a file other than
  `world_hochrhein.json` / `terrain_hochrhein.mmh` or from runtime state (landmarks, era / future / `NO_PROFILE`), the bake key
  hashes that file too, or that variant is not baked (fallback). The extraction PR lists the inputs it found.
- **C2 Move verbatim, keep order.** Step 1 moves code as is and keeps the cell processing order and the in-place filling of
  `CUT_CELLS` / `FIT_CELLS` that later cells read (`FINE_KEYS`, `keep`). No clean-up in the same PR. The identical fingerprint
  is the acceptance test, so any reordering shows up there.
- **C3 Quantise only the output.** The bake runs the live code on full-precision values end to end (patches, then fields that
  read `terrainH` through those patches), exactly as the browser does today, so every discrete decision (fit / no fit, split /
  no split) is the browser's. Only the values written to the file are quantised. G6 compares stored output to live output
  (≤ 1 cm); the fields' stored heights are absolute, so they stay within 1 cm of the quantised terrain.
- **C4 Coupled fallback.** The field section carries the key of the terrain-patch section it was baked against. Fields are
  used only when the terrain patches came from the same bake; if the patches fall back to the browser, the fields do too.
  Issues 2 → 3 are therefore strictly ordered.
- **C5 Human steps.** The fingerprint re-record and the GPU-browser measurements are done in an interactive session before
  merge (the runner cannot reach the GPU browser; it is how #2186 / #2190 were merged). Pipeline PRs say "fingerprint
  re-record pending" and do not touch `tests/world_fingerprint/`.
- **C6 CI drift test is small.** CI already runs `node --test tests/*.test.mjs` (`tests.yml:106`). The drift test bakes a few
  fixed tiles only, with the inputs they need; target ≤ 60 s and well under 1 GB. If a correct tile bake needs the whole world
  loaded, the drift check moves into the bake script (run before committing a bake) and CI only checks the bake key against
  the input files.
- **C7 Measure early.** Issue 2 starts with counting patch cells (`CUT_N` = 16, `FIT_N` = 4 / 2) and issue 3 with counting
  field vertices per profile, and reports the projected size against G4 before writing the loader.

## Step 2 builder decisions (2026-12-18, #2211 enrichment)

- **Split into 2a / 2b.** 2a (#2211): `game.js` 596-1014 (the deck / twin / ramp / fine-centre prep and the patch run) moves verbatim
  into `hochrhein-patchprep.js`, plus a Node loader and a cell counter (C7); fingerprint unchanged. 2b (#2215): bake script, format, loader,
  fallback, key, drift test; fingerprint re-recorded. Each plan stays under the pipeline's 10k budget.
- **The baked path skips only the cell filling.** G1 says the stage no longer runs `fitRoads` / `buildCuts` / `buildFit`, but later
  stages read what they leave behind besides the cells: `ARMS` (walls, `game.js:2893`), `cutFloorMin`, `uncutH`, `profileWeight`,
  `yieldBaseH`, `fitCutRoads`. So `fitRoads` and the cut network still run; the fill loops, the fit loop and `sealFitEdges` do not.
  If the network part alone misses the ≤ 1.5 s target, the PR reports it rather than baking `ARMS` (objects with closures).
- **Not inputs:** `HIDE.found` (localStorage) — the patch code reads only `HIDE.cuts`. `hallTerrainPads` reads `L.buildings` (the
  world file, hashed) and `bodenacker6.js` (code: `BAKE_VERSION` / drift test).
- **Key:** 32-bit FNV-1a of the two input files' bytes (pure JS, same in Node and the browser, no secure-context need as with
  `crypto.subtle`), plus `fitN` and `BAKE_VERSION`. Only the default Hochrhein world with bundled terrain is baked.
- **Raw `.bin` unless a profile's raw size exceeds 5 MB**, then gzip + `DecompressionStream` (missing on Safari < 16.4: fallback).
  Projection from the browser's counts (922 cut, 57,278 fit cells full): ~3.5 MB raw full, ~1.6 MB light.
- **Drift test:** if the light profile's live build runs in ≤ 40 s in Node, CI rebuilds it and compares every cell; otherwise
  CI checks the keys and `bake_terrain.mjs --check` holds the value comparison (C6).

## Step 3 builder decisions (2026-12-18, #2212 enrichment)

- **Light only** (maintainer): terrain already takes 4.45 MB (full) / 3.05 MB (light) of the 5 MB raw budget. Full keeps
  building its fields live (`fieldRefine` on); light's path is triangulate -> `subdivideTris` -> `cutRect` -> `meshLift`.
- **Measured (C7, Node, light, `pipeline/hochrhein-node.mjs` + `drapeField`):** today's 4188 parcels: 305,124 points,
  261,322 used vertices, 361,024 triangles; 1952: 101 parcels, 4938 vertices, 6412 triangles. Drape time 2.0 s, of which
  `meshLift` 1.47 s, `subdivideTris` 0.26 s, triangulate 0.07 s, terrain reads 0.05 s, `cutRect` 0.02 s.
- **Store heights only, recompute the topology.** Full vertices + indices would be ~3.8 MB (light total ~6.9 MB, over
  budget). The 2D topology (triangulate, subdivide, cutRect) needs no terrain and costs ~0.35 s; the bake stores only the
  final height (`h + up`) of every point as int16 cm from the parcel's minimum: ~0.70 MB raw (0.45 MB gzip) for both lists,
  light total ~3.75 MB. Saves the `meshLift` share (~1.5 s Node); the light `ground` <= 2.5 s target (G2) is likely missed,
  the PR reports the measured time.
- **Triangulator:** three.js r187's `ShapeUtils.triangulateShape` is mapbox earcut 3.0.2 (`src/extras/lib/earcut.js`) plus
  one pop of a closing duplicate point per ring. That file is vendored (`vendor/earcut/`, ISC) and wrapped in
  `triangulate.js`; the browser switches to it too, so browser and Node run one code. Probe: identical triangles on all
  4289 parcels (today + 1952) against three r187.
- **Both lists** (today + 1952): the 1952 list adds ~12 KB.
- **Per-parcel guard:** each record stores its point count; a parcel whose live topology has a different count is draped
  live (counted, one warning). The whole section is used only with the terrain bake it names (C4) and in light.
- **Format FPB1**, `data/bake_hochrhein_light_fields.bin`, records grouped by the 500 m tile of the ring centroid.
  Own script `pipeline/bake_fields.mjs [--check]` and own drift test (a second light Node load in CI, ~16 s).

## Order and issues

Three issues under #2200, dispatched one after the other through the pipeline (Sonnet unless a step needs architecture work):

1. Extract terrain-patch and field-mesh code from `game.js` into pure modules (fingerprint unchanged).
2. Bake + load terrain patches, both profiles, fallback, bake key, CI drift test; fingerprint re-recorded once.
3. Bake + load fields, both profiles; fingerprint re-recorded again only if step 2's record does not already cover it.

Then measure, and decide on `markings` / the lattice in a follow-up.

## Expected effect (estimate, to be measured)

From the per-stage profile: `terrain` −8 to −9 s, `ground` −8 to −9 s full; ~15–17 s off 44.6 s (→ ~28–30 s) on the GPU
browser, roughly −60 s throttled. Light gains less in `ground` (no refine) but the same in `terrain`. Download +2–3 MB per
profile. These are estimates from the profiles, not promises.

## Left to the builder

- Exact module boundaries of the extraction, file and function names.
- Whether cut / fit / fields share one file or not; binary layout details; gzip vs raw (Pages gzips `.bin`? measure; if not,
  pick a format the browser can decompress natively with `DecompressionStream`).
- What per-vertex field data to store vs recompute, decided by measured decode cost.
- Whether Ehrendingen / era variants are covered (only if free).
