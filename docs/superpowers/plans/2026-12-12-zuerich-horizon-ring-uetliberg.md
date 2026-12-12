# Zürich Horizon Ring and Drivable Uetliberg Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich WebGPU PoC shows the hills around the frame out to ~25 km and the Alps as a ridge silhouette, without gaps at the frame edge, and the car can drive up Uetlibergstrasse to Uto Kulm with the tower and Uto Kulm as landmarks where swissBUILDINGS3D allows.

**Architecture:** A pipeline script builds one `ZHR1` file (two height bands with land-use classes, plus three layers of Alps ridge points). The page loads it after the first frame and draws it as one static group, scaled towards the camera and written into the last 0.1 % of the depth range, so the world always covers it and it occludes itself correctly. Its haze is its own; the scene fog is untouched. The Uetliberg road comes from #1775's west frame extension, which this plan verifies.

**Tech Stack:** Buildless three.js 0.187 (`three/webgpu`, TSL node materials, WebGPU and the `?webgl=1` WebGL2 path), ES modules, `node --test`, Python pipeline (numpy, rasterio, pytest), Playwright on the GPU browser.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-horizon-ring-uetliberg-design.md`

## Global Constraints

- **Prerequisite:** #1775 (frame west to the Schlieren city boundary) is merged. Task 1 checks it and stops the run if the Uetliberg road is not inside the frame.
- Frame, origin, base: read from `poc/webgpu-zuerich/data/index.json` (`frame`, `origin`, `base`). Never hard-code the frame.
- `ZHR1`: `"ZHR1"` | uint32 LE header length (multiple of 4, header padded with spaces) | header JSON | per band: uint16 LE heights (`h = off + v · q`, `q = 0.1`, `0xFFFF` = no sample) then uint8 classes, padded to an even byte count | ridge block float32 LE `[layer][az] × (x, y, z)`. Classes: `0` open, `1` forest, `2` water, `3` built-up.
- Band 0: step 50 m, frame box + 6000 m on every side, hole = frame box. Band 1: step 200 m, square around the frame centre with half-side 25000 m, samples farther than 25000 m from the centre = no sample, hole = band 0 box shrunk by 200 m on every side.
- Ridges: `layers: 3`, `az: 2880` (0.125°, azimuth 0 = north = −z, clockwise), annulus `from: 25000` to `to: 120000` m, Copernicus at 250 m steps; a secondary layer is ≥ 1° lower in elevation angle and ≥ 5000 m nearer than the layer above it. Missing = `NaN`.
- `horizon.zhr` ≤ 1,000,000 bytes. The pipeline fails above it.
- Draw: per-vertex scale `min(0.2, 0.95 · 6000 / d)` towards the camera, `curveDrop(d)` from `backdrop.js`, depth `1 − 0.001 · (1 − min(d, 130000) / 130000)` in standard depth (flip for reversed depth), `fog = false`, no shadows, `renderOrder = −1`, `frustumCulled = false`.
- Haze: `min 0.5`, `max 0.97`, `len 12000` (ring) / `35000` (curtains), `d0` = distance where the preset's scene fog reaches 0.5; valley term `k 0.9`, `top 350` for the ring only. Rock from 1800 m a.s.l., snow from 2400 m a.s.l., blend 300 m.
- Scene fog (`TIME_PRESETS.*.fogDensity`, `fogColor` in `js/lighting.js`) does not change.
- The horizon loads after the first frame; `loadFrame`'s `Promise.all` does not include it. A failed fetch = one `console.warn`, page runs on.
- Frame-boundary skirts: 25 m on edges that lie on the frame boundary (coarse and detail tiles); other skirts unchanged.
- fps at Limmatquai (spot 1, chase, 1920 × 1080, GPU browser) within 5 % of `main`.
- Heavy data build only on agent-jobs (`ssh -i ~/.ssh/agent_jobs agent@192.168.1.126`, no GitHub token there); results come back with `scp`. Anything > 1 GB on agent-dev under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- No new npm or pip packages. No fingerprint, tile-count or fps baseline re-recorded to go green.
- Playwright in the foreground only; push the branch before long verifications. Temp files in an own `mktemp -d`, removed at the end of each task.
- "All node tests" = `node --test tests/poc-zuerich-*.test.mjs`; pipeline tests = `cd pipeline && python -m pytest -q`.

## Review Focus

1. **Camera on the Uetliberg, 300 m from the frame edge, looking along the Albis:** the nearer ridge must cover the farther one. Task 5 `ringDepth_monotonicInDistance` and Task 9 `test_horizon_albis_occludes_far_ridges`.
2. **A grazing view along the frame edge from low height:** no sky crack between tile terrain and ring. Task 7 `outerSkirt_frameEdge_is25m` and Task 9 `test_horizon_no_gap_from_air`.
3. **`horizon.zhr` missing or truncated (404, old deploy):** page starts and runs without it. Task 2 `parseZhr_truncated_failsWithLength` and Task 6 `horizon_fetchFails_pageRuns`.
4. **Night presets:** the ring must not glow brighter than the city. Task 5 `horizonColour_nightPreset_darkerThanGolden`.
5. **The lake running out of the frame:** the ring continues it flat, not as a meadow slope. Task 3 `test_water_component_is_flat` and Task 5 `ringGeometry_waterClass_tintIsWater`.

---

### Task 1: Uetliberg road inside the frame (prerequisite check)

**Files:** `tests/poc-zuerich-uetliberg-frame.test.mjs`

**Interfaces:**
- Consumes: `poc/webgpu-zuerich/data/index.json` (`frame`), `data/map.json` (roads as named polylines, built by the tiler).
- Produces: `UTO_KULM = { x: -3851, z: 2559 }` exported nowhere; the test is the gate.

- [ ] **Step 1: Write the test**

```js
test('uetlibergRoads_withinThreeKmOfUtoKulm_insideFrameBy50m', () => {
  const { frame } = JSON.parse(fs.readFileSync(INDEX));
  const map = JSON.parse(fs.readFileSync(MAP));
  const pts = pointsNamed(map, ['Uetlibergstrasse', 'Gratstrasse'])
    .filter(([x, z]) => Math.hypot(x - UTO.x, z - UTO.z) <= 3000);
  assert.ok(pts.length > 20, `only ${pts.length} points near Uto Kulm`);
  for (const [x, z] of pts) assert.ok(insideBy(frame, x, z, 50), `(${x}, ${z}) within 50 m of the frame edge`);
});
test('uetlibergRoads_reachSummit_within150m', () => {
  // the nearest Uetlibergstrasse/Gratstrasse point to Uto Kulm is ≤ 150 m away
});
```

`pointsNamed` reads `map.json`'s road format (see `js/zuerich-map.js` for its shape); `insideBy(frame, x, z, m)` is `x0 + m ≤ x ≤ x1 − m` and the same for z.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-uetliberg-frame.test.mjs`. Expected: PASS once #1775 is merged. **If it fails, stop the whole plan**: comment on the issue that #1775's frame does not reach Ringlikon (paste the failing points) and leave the PR as draft. Do not extend the frame in this plan.
- [ ] **Step 3: Commit** `test(poc): Uetliberg road lies inside the Zürich frame (#1657)`.

### Task 2: `ZHR1` format

**Files:** `poc/webgpu-zuerich/js/zuerich-horizon-data.js`, `tests/poc-zuerich-horizon-data.test.mjs`

**Interfaces:**
- Produces: `encodeZhr({ base, q, hole, bands: [{ x0, z0, w, h, step, off, hole, heights: Float32Array, classes: Uint8Array }], ridges: { layers, az, from, to, points: Float32Array } }) → ArrayBuffer`; `parseZhr(buf) → same shape` (heights with `NaN` for no sample); `ringHeightAt(zhr, x, z) → number` (band 0 bilinear if all four corners valid, else band 1, else `NaN`); `ringClassAt(zhr, x, z) → 0..3 | -1` (nearest sample).

- [ ] **Step 1: Write the failing tests**

```js
test('encodeParse_roundTrip_heightsWithin5cm_classesExact_ridgesExact', …);
test('parseZhr_badMagic_failsWithMagic', () => assert.throws(() => parseZhr(withMagic('ZTH1')), /magic/));
test('parseZhr_headerNotMultipleOf4_failsWithHeaderLength', …);
test('parseZhr_truncated_failsWithLength', () => assert.throws(() => parseZhr(buf.slice(0, buf.byteLength - 1)), /length/));
test('parseZhr_noSample_isNaN', …);                    // a 0xFFFF sample parses to NaN
test('ringHeightAt_insideBand0_usesBand0', …);         // band 0 = 100, band 1 = 50 at the same spot → 100
test('ringHeightAt_inBand0Hole_fallsToNaN', …);        // a point inside the frame hole → NaN (band 1's hole covers it too)
test('ringHeightAt_beyondBand0_usesBand1', …);
test('ringClassAt_outside_isMinusOne', …);
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-horizon-data.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the four functions in `js/zuerich-horizon-data.js`, mirroring `js/zuerich-zth.js`'s structure (`PREFIX = 8`, `fail(why)` throwing `ZHR1: <why>`, header padded with `padHeader` imported from `zuerich-zth.js`). Pure: no three.js, no DOM.
- [ ] **Step 4: Run** the test file. Expected: PASS. Then all node tests: PASS.
- [ ] **Step 5: Commit** `feat(poc): ZHR1 horizon ring format (#1657)`.

### Task 3: Pipeline `horizon_ring.py`

**Files:** `pipeline/horizon_ring.py`, `pipeline/tests/test_horizon_ring.py`, `tests/fixtures/poc-zuerich/horizon-small.zhr`

**Interfaces:**
- Consumes: `terrain.swiss_tiles(bbox, cache, gsd=2.0)`, `terrain.dgm_shift`, `backdrop.copernicus_dem(frame, g, cache)`, `backdrop.SOURCE`, the index JSON.
- Produces: `bands_for(frame) -> list[dict]` (the two band grids with `hole`), `block_mean(tile_array, tile_bbox, band, acc_sum, acc_n)` (accumulate one swissALTI3D tile into a band), `flatten_water(heights, classes) -> heights` (each 4-connected water component set to its minimum), `rasterise_classes(band, polygons_by_class) -> np.uint8 array` (later class in order open < forest < built-up < water wins), `ridge_layers(dem_at, centre, az=2880, start=25000, stop=120000, step=250) -> np.float32 [3, az, 3]`, `encode_zhr(header, bands, ridges) -> bytes` (byte-identical to the JS `encodeZhr` for the same input), and a CLI:
  `python pipeline/horizon_ring.py --index poc/webgpu-zuerich/data/index.json --coarse poc/webgpu-zuerich/data/coarse.zth --extract <pbf> --cache <dir> --out <file>`.

- [ ] **Step 1: Write the failing tests** (synthetic data only, no network):

```python
def test_bands_for_frame_extents():
    b0, b1 = bands_for({"x0": -4376, "x1": 4124, "z0": -2628, "z1": 3872})
    assert (b0["step"], b0["x0"], b0["z0"]) == (50, -10376, -8628)
    assert b0["hole"] == [-4376, -2628, 4124, 3872]
    assert b1["step"] == 200 and b1["hole"] == [-10176, -8428, 9924, 9672]
def test_band1_beyond_25km_is_no_sample(): ...
def test_band0_rim_equals_coarse_edge(): ...          # rim samples copied from a synthetic coarse grid
def test_water_component_is_flat(): ...               # two water components keep their own minimum each
def test_classes_water_beats_forest(): ...
def test_ridge_layers_single_peak(): ...              # synthetic cone at 60 km az 180°: layer 0 at it, layers 1-2 NaN
def test_ridge_layers_secondary_needs_1deg_and_5km(): ...
def test_encode_matches_js_fixture(): ...             # bytes equal tests/fixtures/poc-zuerich/horizon-small.zhr
def test_size_over_budget_fails(): ...                # > 1_000_000 bytes raises SystemExit
def test_missing_swiss_tile_falls_back_to_copernicus_shifted(): ...
```

Create `tests/fixtures/poc-zuerich/horizon-small.zhr` from the JS `encodeZhr` (a 3 × 3 band, one ridge) with a one-off node command in the temp dir; add it to this task's commit.

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_horizon_ring.py -q`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `pipeline/horizon_ring.py`. swissALTI3D tiles are processed one by one: download, `block_mean` into the band accumulators, delete the tile file. Classes from `osmium tags-filter` on the band-1 box extract (`landuse=forest,residential,industrial,commercial,retail,reservoir`, `natural=wood,water`, `water`), polygons rasterised at sample points with the existing pipeline geometry helpers (`pipeline/geo.py`). Sources: swissALTI3D, OSM, `backdrop.SOURCE`.
- [ ] **Step 4: Run** the test file, then all pipeline tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): horizon ring builder for the Zürich PoC (#1657)`.

### Task 4: Build `horizon.zhr`

**Files:** `poc/webgpu-zuerich/data/horizon.zhr`

- [ ] **Step 1:** On agent-jobs in a fresh `mktemp -d`: https clone of this branch, `pipeline/.venv` per `requirements.txt`, the Switzerland extract as the #1551 build used it (`cache/osm/switzerland-latest.osm.pbf`), then run the Task 3 CLI with `--cache` in the temp dir.
- [ ] **Step 2: Verify** with a small node script in a temp dir on agent-dev, output pasted into the commit body: file size ≤ 1,000,000 bytes; `parseZhr` succeeds; band sample counts and no-sample shares; max height a.s.l. on band 1 (expect ~1100 m, Bachtel/Hörnli); `ringHeightAt` at Felsenegg (world −2676, 6146) between 780 and 820 m a.s.l. minus base; layer-0 ridge height at azimuth 160° above 2500 m a.s.l. (Glärnisch/Tödi direction); class at the Zürichsee beyond the frame (world 6000, 8000) = water.
- [ ] **Step 3:** `scp` the file into `poc/webgpu-zuerich/data/`; remove the build dirs on both hosts; commit `feat(poc): Zürich horizon ring data (#1657)`.

### Task 5: Horizon geometry, haze and depth (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-horizon.js`, `tests/poc-zuerich-horizon.test.mjs`

**Interfaces:**
- Consumes: Task 2's `parseZhr` shape; `curveDrop`, `mottleAt` from `../../../backdrop.js`.
- Produces: `HORIZON` (frozen constants from the Global Constraints), `ringGeometry(zhr, rgbOf) → [{ position: Float32Array, tint: Float32Array, index: Uint32Array, tris }]` (one per band), `curtainGeometry(zhr, rgbOf) → { position, tint, index, tris }`, `horizonScale(d) → number`, `horizonDepth(d) → number`, `horizonHaze(d, y, { fogDensity, kind: 'ring' | 'curtain' }) → 0..1`, `hazeStart(fogDensity) → metres`, `horizonColour(tintRgb, lit, haze, fogRgb, skyRgb, ambient) → rgb`.

- [ ] **Step 1: Write the failing tests**

```js
test('ringGeometry_skipsQuadsWithNoSampleCorner', …);
test('ringGeometry_band0Rim_equalsCoarseEdge', …);     // on the real data/horizon.zhr + data/coarse.zth, 50 m rim points vs coarse heights, |Δ| ≤ 0.05 m
test('ringGeometry_waterClass_tintIsWater', …);
test('curtainGeometry_nanRidge_isSkipped', …);
test('curtainGeometry_tint_snowAbove2400_rockAbove1800', …);
test('horizonScale_far_keepsWithin5700m', () => { for (const d of [1e3, 6e3, 3e4, 1.2e5]) assert.ok(d * horizonScale(d) <= 5700 + 1e-6); });
test('ringDepth_monotonicInDistance', () => { /* 100 m … 130 km: strictly increasing, all in [0.999, 1] */ });
test('horizonHaze_ringAtFogHalfDistance_isMin', …);  // d = hazeStart(0.00072) → 0.5
test('horizonHaze_curtainAt70km_below0p92', …);
test('horizonColour_nightPreset_darkerThanGolden', …);
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-horizon.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** in `js/zuerich-horizon.js`. Quads in index order counter-clockwise from above (as `backdrop.js` `backdropMesh`); no painter's sort (depth does the occlusion). `hazeStart(density)` solves the aerial fog's `1 − exp(−(density · d)²) = 0.5` (`js/lighting.js:251`) for `d`. Curtain: for each layer, consecutive valid azimuths form quads from the ridge point (top) down to `y = 0` at the same x/z.
- [ ] **Step 4: Run** the file, then all node tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): horizon ring geometry and haze (#1657)`.

### Task 6: Draw the horizon in the page

**Files:** `poc/webgpu-zuerich/js/zuerich-horizon-mesh.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/js/lighting.js`, `tests/test_poc_webgpu_zuerich.py`

**Interfaces:**
- Consumes: Task 5's exports; `Lighting` instance (`applyPreset`, sun direction, `uFogDensity`, the preset's `fogColor`).
- Produces: `createHorizon(zhr, lighting) → { group: THREE.Group, applyPreset(id), stats() }`; `__poc.horizon() → { loaded, visible, bands: [n0, n1], ridges, tris, ms, bytes }`; `Lighting#onPreset(fn)` if no hook exists yet.

- [ ] **Step 1: Write the failing page tests** (SwiftShader, `?rt=1000&rb=1000`, as the existing tests):

```python
def test_horizon_loads_after_first_frame(page):
    # overlay gone before __poc.horizon().loaded; loaded and visible within 10 s; tris > 100_000
def test_horizon_fetchFails_pageRuns(page):
    # route **/horizon.zhr to 404: page starts, car drives 3 s, exactly one console warning mentioning horizon, no error
def test_scene_fog_unchanged(page):
    # for every preset, scene fog density and colour equal the values in TIME_PRESETS on main (literal list in the test)
```

- [ ] **Step 2: Run** `python -m pytest tests/test_poc_webgpu_zuerich.py -k horizon -q` (foreground). Expected: FAIL.
- [ ] **Step 3: Implement** `createHorizon` with one `MeshBasicNodeMaterial`: `positionNode` applies `horizonScale` towards `cameraPosition` and `curveDrop`; `depthNode` implements `horizonDepth`; `colorNode` implements `horizonColour` (flat normal from screen derivatives). Uniforms updated by `applyPreset(id)`. Check that `depthNode` works on both the WebGPU and the `?webgl=1` path. In `main.js`, after the first rendered frame, fetch `${DATA_URL}horizon.zhr`, parse, build, add to the scene, wire `applyPreset`, and expose `__poc.horizon`.
- [ ] **Step 4: Run** the three tests and all node tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): draw the Zürich horizon ring after the first frame (#1657)`.

### Task 7: Frame-boundary skirts

**Files:** `poc/webgpu-zuerich/js/zuerich-terrain.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: `withSkirts(surface, columns, rows, depth)` in `js/zuerich-terrain.js:96` (today one depth for all four edges), `index.frame`.
- Produces: `withSkirts(surface, columns, rows, depth, edgeDepth = null)` where `edgeDepth = { n, e, s, w }` overrides per edge; `frameEdgeSkirts(box, frame, depth) → { n, e, s, w }` (25 on edges lying on the frame boundary, else `depth`).

- [ ] **Step 1: Write the failing tests**

```js
test('outerSkirt_frameEdge_is25m', …);              // a coarse tile on the west frame edge: west skirt bottom 25 m below its edge, others COARSE_SKIRT
test('outerSkirt_innerTile_unchanged', …);          // a tile with no frame edge: geometry identical to before (positions byte-equal)
test('outerSkirt_detailTile_onFrameEdge_is25m', …); // max(tile.skirt, 25) on the frame edge
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the `edgeDepth` parameter in `zuerich-terrain.js` and the calls in `zuerich-tile-mesh.js` (`buildCoarseTiles` and the detail terrain stage of `buildTile`). No tile data rebuild.
- [ ] **Step 4: Run** the file, then all node tests, including `tests/poc-zuerich-fingerprint.test.mjs` unchanged. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): deep skirts on the Zürich frame boundary (#1657)`.

### Task 8: Uetliberg landmarks (inspect first)

**Files:** `poc/webgpu-zuerich/landmarks.yaml`, `poc/webgpu-zuerich/landmarks.lock.json`, `poc/webgpu-zuerich/assets/landmarks/uetliberg-tower.glb`, `poc/webgpu-zuerich/assets/landmarks/uto-kulm.glb`, `poc/webgpu-zuerich/README.md`

- [ ] **Step 1: Inspect.** Follow `.claude/skills/ch-landmarks/SKILL.md` for three candidates: `uetliberg-tower` (OSM way `334161815`), `uto-kulm` (OSM way `640830946`), and the Swisscom transmitter mast on the Uetliberg (find its OSM id in the extract; `man_made=mast`/`tower`). `select.point` = a representative point at least 8 m inside the OSM outline, converted to LV95 with pyproj (the file's own convention, see its header). Run the skill's inspection/render step and record each candidate's swissBUILDINGS3D `typ`, `roof_max` and a render.
- [ ] **Step 2: Decide per candidate** with the spec's rule: keep only if the model's height is within 10 % of the real object's (observation tower 72 m, mast 187 m, hotel from its OSM/GWR height) and the render shows the object; a solid envelope of the lattice tower is acceptable. Kept → entry with `expect` from the inspection, export the GLB, update the lock with the skill. Rejected → no entry; one README line per candidate with the reason.
- [ ] **Step 3: Verify** `node --test tests/poc-zuerich-landmarks.test.mjs` PASS and the page test `-k landmark` PASS.
- [ ] **Step 4: Commit** `feat(poc): Uetliberg tower and Uto Kulm as landmarks (#1657)` (or `docs(poc): …` if every candidate was rejected).

### Task 9: GPU checks

**Files:** `tests/test_poc_webgpu_zuerich_shots.py`, `poc/webgpu-zuerich/js/main.js`

**Interfaces:**
- Consumes: `__poc.setPose`, `__poc.horizon()`, the existing `best_fps`, `measure_fps` and `BASELINE` helpers in the file.

- [ ] **Step 1: Push the branch** (before the long run).
- [ ] **Step 2: Write the tests** (golden preset, GPU browser, foreground):

```python
def test_horizon_uetliberg_visible_from_quaibruecke(page):
    # pose on the Quaibrücke looking SW (az 225°), camera 2 m: in a fixed screen column band above the rooftops,
    # the median luminance differs from the same band with the horizon group hidden by ≥ 0.04
def test_horizon_alps_contrast_from_uto_kulm(page):
    # pose at Uto Kulm (-3851, 2559) + 40 m, az 160°, pitch 0: along the screen row 1 % above the horizon line,
    # the max luminance step between curtain and sky ≥ 0.03
def test_horizon_albis_occludes_far_ridges(page):
    # pose 300 m inside the west frame edge, az 190°: the depth-sorted render equals a render with the curtains hidden
    # in the lower half of the ring band (the near ridge covers the curtains there)
def test_horizon_no_gap_from_air(page):
    # fly at 1500 m over each frame corner looking outwards: no pixel in the ground half equals the sky clear colour
def test_horizon_fps_limmatquai_within_5pct(page):
    # best_fps with the horizon ≥ 0.95 × best_fps with ?nohorizon=1 in the same session (add the URL switch in main.js
    # only if it does not exist: it skips the horizon fetch)
def test_uetliberg_drive_ringlikon_to_uto_kulm(page):
    # autopilot/patrol along Uetlibergstrasse from its western end to Uto Kulm; the car never leaves loaded tiles,
    # ends within 150 m of Uto Kulm above 850 m a.s.l.
```

If `?nohorizon=1` is needed, it is one guard in `main.js` and belongs to this task (add `poc/webgpu-zuerich/js/main.js` to the commit).

- [ ] **Step 3: Run** `PW_GPU_LOCAL_CHECKS=1 python -m pytest tests/test_poc_webgpu_zuerich_shots.py -k "horizon or uetliberg" -q` in the foreground, `timeout` generous. Expected: PASS. A red fps check is re-run once against `main` before anything is changed.
- [ ] **Step 4: Commit** `test(poc): GPU checks for the horizon ring and the Uetliberg drive (#1657)`.

### Task 10: README and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1:** README: a "Horizon" section (what the ring covers, the data file and its size, the build command on agent-jobs, the `__poc.horizon()` hook, the Uto Kulm fps number measured in Task 9, the landmark decisions from Task 8). Sources line: Copernicus and swissALTI3D for the horizon.
- [ ] **Step 2:** `CHANGELOG.md` under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, e.g. ``- `<ts>` Zürich PoC: the **Uetliberg**, the hills around the city and the **Alps** on the horizon; drive up to **Uto Kulm**.``
- [ ] **Step 3:** Run all node tests and pipeline tests. Expected: PASS.
- [ ] **Step 4: Commit** `docs(poc): Zürich horizon ring and Uetliberg (#1657)`.
