# Tiled Zürich PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich WebGPU PoC covers LV95 E 2679000–2687500 / N 1243500–1250000 (Altstetten to the Zoo) in 221 streamed 500 m tiles with a far city, no seams and today's fps.

**Architecture:** One pipeline build of the frame; a node tiler cuts it into per-tile JSON + `ZTH1` heights plus global files, reusing the PoC's pure modules. A `WorldView` hides slice (fixture tests) vs. loaded tiles; a streamer loads/unloads/fades tiles with hysteresis and builds meshes in ≤ 4 ms slices per frame.

**Tech Stack:** Buildless three.js 0.187 (`three/webgpu`), ES modules, node `--test`, Python pipeline (pytest), Playwright (GPU browser, `PW_CDP_ENDPOINT`).

**Spec:** `docs/superpowers/specs/2026-12-08-zuerich-tiles-design.md` (numbers revised 2026-12-08, see its last section).
**Pre-flight:** `.superpowers/sdd/2026-12-08-zuerich-tiles/preflight.md` (each row's resolution is listed there).

## Global Constraints

- **Execution:** sequential, one worktree, tasks in the order below. No parallel implementers.
- **Frame:** LV95 E 2679000–2687500, N 1243500–1250000. **Origin unchanged:** lat 47.371939, lon 8.542539.
- **Tiles:** 500 m in world metres. `TILE = {size: 500, x0: -4376, z0: -2628, cols: 17, rows: 13}`. Id `"i_j"`, i west→east, j north→south, cell `j * 17 + i`. Frame box x −4376…4124, z −2628…3872. A point on a shared edge belongs to **every** tile whose closed box contains it (`tilesAt`); `tileOf` alone picks the east/south one.
- **Fixture grid** (node tests on today's slice): `FIXTURE_GRID = {size: 580, x0: -1160, z0: -1160, cols: 4, rows: 4}` = exactly the fixture terrain (MMH1 581 × 581, x0/z0 −1160, step 4); every fixture building centroid (x −1128…1126, z −1126…1124) lies inside it. 580 m tiles have 146 × 146 samples.
- **Reference focus "Limmatquai"** = the start pose `startPose(roads, 'Limmatquai')` = (16.0, −125.5), tile `8_5`, 2.5 m south of the edge z = −128. Tile counts by box distance there: 500 m → 7, 750 m → 14, 1000 m → 19, 1300 m → 32, 1500 m → 41, 1800 m → 56. Worst case in the frame: 16 / 24 / 45 at 750 / 1000 / 1500 m. Altstetten (−4047, −2099): 17 at 1500 m; Zoo (2517, −1568): 36.
- **Terrain:** 4 m, stored as `ZTH1` (uint16 cm, `h = off + v/100`; coordinator's call). Header JSON padded with spaces to a multiple of 4 bytes so the samples start 2-byte aligned. Tile `.zth` is 126 × 126 and shares its edge lines with its neighbours. `coarse.zth` is 20 m (426 × 326). Water beds are carved before cutting. A tile record holds the **parsed** heights; files and `fetchTile` carry the raw `ArrayBuffer`.
- **View distance (maintainer):** desktop load ≤ 1500 / unload > 1800 m, touch (`pointer: coarse`) 1000/1300. Buildings layer: own distance, default = tile distance, fps fallback 1000/1300 on desktop. Distance = focus (`focusAhead`, 2 s ahead) to nearest point of the tile box. **URL:** `?rt=` sets the tile load distance (unload = rt + 300), `?rb=` the buildings distance. The spec's `?r=` is already the patrol radius (#1535, `patrol_shots.py` sends `&r=`), so tiles use `?rt=`.
- **Far city (maintainer):** beyond the buildings layer, every building is a grey box at true height from `far.json`, one `InstancedMesh` per tile.
- **Fade (maintainer):** layers fade in and out over 0.5 s via a dithered discard against a 17 × 13 fade texture read at the `tileCell` vertex attribute. No hard pop-in. The shadow pass is not dithered (accepted, README notes it).
- **Data that landed since the first plan:** #1555 (`--all-buildings` is an **opt-in** flag; the fixture is built with it: 4,653 buildings, `params.houseDist: null`), parks #1555/#1559 (`parks.json`), rail #1560 (`prepareRail` tracks, 2 `railBridges` in the fixture), stations #1568, districts #1569, jump number step #1571, patrol report #1547, fullscreen #1552, interleaved `WALL_BUFFERS` #1561. swissBUILDINGS3D `models` has **not** landed: pass-through only, optional, untested in the browser.
- **Expected frame totals:** ~29,800 buildings (31,759 OSM centroids × 4,653 / 4,964 = the fixture's kept ratio 0.937); check range 28,000–31,800.
- **Per tile vs. global:** buildings, bridge pieces, rail bridge tracks, `models` whole (homed by centroid / midpoint); ground roads, rail ground tracks, forests, fields, parks cut at the tile box; park trees homed by point. Global: water, streams, forest/field rings (coarse colours), facade params and photos, `stations`/`districts` (only through `jump.json`).
- **Edits in #1572's files:** a separate PR reworks facade shaders in `zuerich-facades*.js` and `zuerich-building-plan.js`. This plan does **not** edit `zuerich-facades*.js` (the fade is attached by the material cache from outside, Task 14) and changes **one constant** in `zuerich-building-plan.js` (`WALL_BUFFERS`, Task 17). Rebase onto #1572 if it lands first.
- No new npm packages, no bundler, no worker in v1. Materials come from one shared cache; tiles never create materials (photo materials are cache entries keyed by building id).
- Landmark ids from OSM data, resolved by the tiler (fails on a missing id). No hard-coded coordinates.
- Pipeline build only on agent-jobs (`ssh -i ~/.ssh/agent_jobs agent@192.168.1.126`, no GitHub token). Tiler under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Playwright in the foreground only; push before long verifications. "All node tests" = `node --test tests/poc-zuerich-*.test.mjs`. SwiftShader page tests load `?rt=1000&rb=1000`; GPU tests live in `tests/test_poc_webgpu_zuerich_shots.py` (picked by `tests/select_tests.py`).
- Temp files in an own `mktemp -d`, removed at the end of the task.

## Review Focus

1. **Car on a tile edge while a neighbour unloads:** ground and collision unchanged. Task 5 `heightAt_onEdge_onlyWestLoaded_usesDetail`, Task 13 `removeTile_neighbourKeepsEdgeQueries`, Task 25 `drive_across_tile_edge_no_step`.
2. **Driving back and forth along the load boundary:** no churn. Task 4 `planLoads_oscillatingFocus_noThrash`.
3. **Teleport into an unloaded area:** no fall to coarse ground, no landing in a building. Task 19 `teleport_reordersQueue`, Task 20 `teleport_waitsForTiles`, Task 25 `teleport_zoo_then_altstetten`.
4. **A large building (Sihlcity) sticking over an edge:** collision still finds it. Task 13 `buildingsNear_findsNeighbourHomedBuilding`.
5. **Flying with the 2 s look-ahead:** the tile under the camera never unloads. Task 4 `planLoads_focusInsideTile_alwaysLoaded`.
6. **Edge ownership:** a loaded tile answers heights on its own edge lines when the neighbour that `tileOf` would pick is unloaded. Task 5.
7. **Vertex buffers:** wall meshes stay ≤ 8 buffers / 16 attributes with `tileCell`. Task 17 `wallBuffers_withTileCell_fitLimits`.

---

## Order

Sequential. Each line: task, the files it edits, and what it needs. Where two neighbouring tasks edit the same file, the shared interface is named.

1. **fps baseline** (`tests/test_poc_webgpu_zuerich_shots.py`), on main as it is. Must run before any runtime change.
2. **Fixture move** (`git mv` data → `tests/fixtures/poc-zuerich/`, test paths, `main.js` URL constants, `index.html` preloads).
3. **Pipeline: origin, max side, places sidecar** (`pipeline/*`).
4. **Tile grid and load plan** (`js/zuerich-tile-grid.js`).
5. **ZTH and terrain field** (`js/zuerich-zth.js`, `js/zuerich-terrain-field.js`, `js/zuerich-terrain.js`); needs 4.
6. **WorldView** (`js/zuerich-worldview.js`, car/flight/beam modules, `main.js` call sites); needs 2. (2 and 6 both touch `main.js`; not neighbours.)
7. **Bridges as reusable steps, baked pieces** (`js/zuerich-bridges.js`).
8. **Rail cut per tile** (`js/zuerich-rail.js`); needs 4.
9. **Jump data for the frame** (`js/zuerich-jump.js`); needs 3 (places format).
10. **Tile cut** (`js/zuerich-tile-cut.js`); needs 4, 5, 7, 8, 9.
11. **Tiler CLI** (`tools/tile-world.mjs`); needs 10.
12. **Build and commit the data** (`data/*`); needs 3, 11.
13. **Tiled world** (`js/zuerich-tiled-world.js`); needs 5, 6, 7, 10.
14. **Tile fade, `tileCell`, material cache, far city** (`js/zuerich-tile-fade.js`, `js/zuerich-material-cache.js`, `js/zuerich-far-city.js`); needs 4, 10.
15. **Rail tile mesh** (`js/zuerich-rail-mesh.js`); needs 8, 14.
16. **Tile meshes: ground, roads, bridges, coarse** (`js/zuerich-tile-mesh.js`, `-ground.js`, `-roads.js`, `-bridge-mesh.js`); needs 13, 14, 15.
17. **Buildings layer** (`js/zuerich-buildings.js`, `js/zuerich-facade-switch.js`, one constant in `js/zuerich-building-plan.js`); needs 14.
18. **Trees and park trees per tile** (`js/zuerich-trees.js`, `js/zuerich-tile-mesh.js` trees stage); needs 16. (16 and 18 both touch `tile-mesh.js`; interface: the stage list of `buildTile`.)
19. **Streamer** (`js/zuerich-streamer.js`); needs 4, 13, 14.
20. **Page streams tiles** (`main.js`, `zuerich-start.js`, `index.html`, `zuerich-roads.js` lamp lights); needs 12–19. Establishes `view`, `world`, `streamer`, `teleport(pose)` in `main.js`.
21. **Maps** (`zuerich-map-math.js`, `zuerich-map.js`, the `createMaps` call in `main.js`).
22. **Patrol** (`zuerich-patrol-route.js`, `-patrol-checks.js`, `-patrol.js`, the `createPatrol` call in `main.js`).
23. **Jump dialog** (`zuerich-jump-ui.js`, the jump wiring in `main.js`).
24. **Debug window, page hooks, Python page tests** (`zuerich-debug.js`, `zuerich-autopilot.js`, the `__poc` block in `main.js`, `tests/test_poc_webgpu_zuerich.py`).
    Tasks 21–24 each change only their own `create*(…)` call or the `__poc` block in `main.js`, through the interface of Task 20 (`view`, `world`, `teleport`).
25. **GPU browser checks** (`tests/test_poc_webgpu_zuerich_shots.py`).
26. **fps fallback (only if Task 25's fps check fails)** (`js/zuerich-tile-grid.js` default).
27. **README and CHANGELOG.**

---

### Task 1: fps baseline on main

**Files:**
- Create: `tests/test_poc_webgpu_zuerich_shots.py` (connects over `PW_CDP_ENDPOINT`; skipped when unset)

**Interfaces:**
- Produces: `measure_fps(page, seconds=10) -> float` (median of per-second frame counts via `requestAnimationFrame` inside `page.evaluate`), `open_gpu_page(browser, query='') -> page` (1920 × 1080, waits for `__poc.ready`, then 5 s settle), constant `FPS_BASELINE_LIMMATQUAI` (with a comment: date, commit sha, GPU browser host).

- [ ] **Step 1:** Write `measure_fps`, `open_gpu_page` and `test_fps_limmatquai_holds`: spot 1 (Limmatquai), chase camera, after settle `measure_fps(page, 10) >= 0.9 * FPS_BASELINE_LIMMATQUAI`.
- [ ] **Step 2:** On the unchanged branch (= main after #1555/#1561/#1571), run the measurement 3 times in the foreground (`PW_CDP_ENDPOINT=… pytest -q tests/test_poc_webgpu_zuerich_shots.py -k fps -s`, timeout 600000), set `FPS_BASELINE_LIMMATQUAI` to the median of the three medians, rerun → PASS.
- [ ] **Step 3:** Commit `test(poc): Zürich fps baseline on the GPU browser before tiling (#1551)` with the three medians in the body.

### Task 2: Fixture move

**Files:**
- Move (`git mv`): `poc/webgpu-zuerich/data/{world.json, terrain.mmh, gwr.json, parks.json, stations.json, districts.json}` → `tests/fixtures/poc-zuerich/`. Copy `data/meta.json` there too (Task 12 rewrites the page's copy). `facade-params.json` stays in `data/` (global).
- Modify: every `tests/poc-zuerich-*.test.mjs` that reads those files (bridge-drive, patrol-checks, autopilot, rail, districts, jump, water, patrol-route, terrain, parks, facade-params if it reads world.json); `tests/test_poc_webgpu_zuerich.py` (the two `data/world.json` reads in the bridge helpers); `js/main.js` (the URL constants point to `../../tests/fixtures/poc-zuerich/…` until Task 20); `index.html` (the two `<link rel=preload>` lines point to the same).

- [ ] **Step 1:** Move, fix paths (one shared `FIXTURE_DIR` constant per test file).
- [ ] **Step 2:** All node tests → PASS; `pytest -q tests/test_poc_webgpu_zuerich.py -k "world_is_built or quaibruecke"` (foreground) → PASS.
- [ ] **Step 3:** Commit `refactor(poc): Zürich slice data becomes a test fixture (#1551)`.

### Task 3: Pipeline: origin override, bigger frames, places sidecar

**Files:**
- Modify: `pipeline/frame.py` (`snap`), `pipeline/region.py` (`build_world`, `_world`), `pipeline/osm.py` (`world` subparser, `cmd_world`)
- Create: `pipeline/places_osm.py`
- Test: `pipeline/tests/test_frame.py`, `pipeline/tests/test_world_cli.py`, `pipeline/tests/test_places_osm.py`

**Interfaces:**
- Produces: `snap(e0, n0, e1, n1, max_side=MAX_SIDE)`, `build_world(rect, out_dir, *, …, origin=None, max_side=MAX_SIDE)`. CLI flags `--origin LAT LON` and `--max-side M`. `check` is unchanged (it has no size limit).
- Produces: `places_osm.py --pbf CUT --meta META --ids r9344765 w377214522 w28733849 n7780852122 --out places.json` → `{ "places": [{ "osm": "r9344765", "name": "Zoo Zürich", "x", "z" }] }` (world x/z, centroid of the geometry, same `to_world` as `stations_osm.py`); exits non-zero naming every id it did not find.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `test_snap_maxSide_allowsZuerichFrame`: `snap(2679000, 1243500, 2687500, 1250000, max_side=9000)` returns the rect unchanged; without `max_side` it raises `FrameError` with code `too-big`.
  - `test_world_cli_origin_flag_passedThrough`: monkeypatch `region.build_world`; it receives `origin=(47.371939, 8.542539)` and `max_side=9000.0`; without the flags `origin is None` and `max_side == 4000.0`.
  - `test_places_resolvesNodeWayRelation`: a small synthetic `.osm` (one node, one closed way, one multipolygon relation) → three places at the expected world x/z (±0.5 m).
  - `test_places_missingIdFails`: an absent id → exit code 1 and the id in stderr.
- [ ] **Step 2:** Implement. When `origin` is given, `_world` uses it instead of `frame_mod.origin(rect)`.
- [ ] **Step 3:** `cd pipeline && pytest -q tests/test_frame.py tests/test_world_cli.py tests/test_region.py tests/test_places_osm.py` → PASS; commit `feat(pipeline): origin override, max side and OSM places for a world frame (#1551)`.

### Task 4: Tile grid maths and the load plan

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-grid.js`
- Test: `tests/poc-zuerich-tile-grid.test.mjs`

**Interfaces:**
- Produces: `TILE`, `FIXTURE_GRID`, `tileId(i, j)`, `parseTileId(id) -> {i, j}`, `tileCell(i, j, grid = TILE) -> j * grid.cols + i`, `tileOf(x, z, grid = TILE) -> {i, j} | null`, `tilesAt(x, z, grid = TILE) -> {i, j}[]` (1, 2 or 4 tiles whose closed box contains the point), `tileBox(i, j, grid)`, `boxDistance(box, x, z)`, and:
  - `viewDistances(search, isCoarsePointer, fallback = false) -> {load, unload, buildingsLoad, buildingsUnload}` (`?rt=`, `?rb=`)
  - `focusAhead(pos, vel, seconds = 2) -> {x, z}`
  - `planLoads({focus, loaded: Set<id>, pending: Set<id>, load, unload, grid}) -> {add: id[] (nearest first), remove: id[] (farthest first)}`

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `tileOf_frameCorners`: `tileOf(-4376, -2628)` → `{i:0, j:0}`, `tileOf(4123.9, 3871.9)` → `{i:16, j:12}`, `tileOf(4200, 0)` → `null`.
  - `tilesAt_edgeAndCorner`: `tilesAt(-376, 0)` → tiles 7_5 and 8_5; `tilesAt(-376, -128)` → 7_4, 8_4, 7_5, 8_5; an inner point → one tile.
  - `tileCell_8_5_is93`.
  - `boxDistance_insideZero_outsideEuclid`: inside → 0; (16, −126) to the box of 12_4 → 1608 (±0.01).
  - `planLoads_limmatquai_counts`: focus (16, −126), empty `loaded`: load 1500 → `add.length === 41`, 1000 → 19, 750 → 14, and `add[0] === '8_5'`.
  - `planLoads_oscillatingFocus_noThrash`: loaded = the 41 ids at load 1500 plus `12_4` (1608 m); the focus moves x ± 150 m about 16, 20 times; `remove` never contains `12_4`. Then focus x = −244 (1868 m): `remove` contains it.
  - `planLoads_focusInsideTile_alwaysLoaded`: load = 0 → `add` is exactly the tile(s) containing the focus.
  - `planLoads_pendingNotReadded`: an id in `pending` is not in `add`.
  - `focusAhead_2s`: pos (0, 0), vel (10, −5) → (20, −10).
  - `viewDistances`: `''`/false → 1500/1800 and buildings 1500/1800; touch → 1000/1300 for both; fallback → tiles 1500/1800, buildings 1000/1300; `'?rt=700'` → 700/1000 (buildings follow: 700/1000); `'?rb=900'` → buildings 900/1200; `'?r=700'` changes nothing.
- [ ] **Step 2:** Implement the pure module (no three, no DOM).
- [ ] **Step 3:** `node --test tests/poc-zuerich-tile-grid.test.mjs` → PASS; commit `feat(poc): Zürich tile grid and load plan (#1551)`.

### Task 5: ZTH, terrain field, coarse grid and skirts

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-zth.js`, `js/zuerich-terrain-field.js`
- Modify: `js/zuerich-terrain.js` (add `withSkirts`)
- Test: `tests/poc-zuerich-terrain-field.test.mjs`

**Interfaces:**
- Consumes: Task 4 `tilesAt`, `tileBox`, `FIXTURE_GRID`.
- Produces:
  - `encodeZth({w, h, step, x0, z0}, Float32Array) -> ArrayBuffer` (quantises to cm, picks `off`, pads the header) and `parseZth(buf) -> {hdr, data: Float32Array}` (`hdr` has the MMH1 field names, so `heightAt(terrain, x, z)` and `terrainSurface` take it unchanged).
  - `cutTerrain(terrain, box) -> {hdr, data}` (the samples of a closed box, both edge lines).
  - `createTerrainField(coarse, grid)` with `addTile(id, heights)` (parsed), `removeTile(id)`, `heightAt(x, z)`, `detailAt(x, z) -> number | null`, `hasDetail(x, z)`. Lookup: the first **loaded** tile of `tilesAt(x, z)`; none → coarse.
  - `coarseSurface(coarse, box) -> {positions, indices}` (the 20 m vertices inside `box`, 26 × 26 for a 500 m tile).
  - `withSkirts(surface, columns, rows, depth) -> {positions, indices}`: the perimeter vertices are duplicated **with the corners twice** (one per side), so it adds `2·(columns + rows)` vertices.
  - `skirtDepth(tileHeights, coarse, box) -> number`: max |4 m − 20 m| along the edges, + 0.5.

- [ ] **Step 1: Failing tests** (run → FAIL), on the fixture terrain and `FIXTURE_GRID`:
  - `heightAt_onEdge_sameFromBothTiles`: tiles 1_1 and 2_1 cut with `cutTerrain` share the edge line x = 0; on 100 edge points both give the fixture's `heightAt` (±0.005 after the cm round trip).
  - `heightAt_onEdge_onlyWestLoaded_usesDetail`: only 1_1 loaded; on its east edge `detailAt` is not null and equals the fixture (±0.005); 1 m east of it `detailAt` is null and `heightAt` equals the coarse value.
  - `heightAt_unloaded_fallsBackToCoarse`: no tiles → `heightAt` = bilinear coarse (20 m every-fifth-sample grid of the fixture).
  - `zth_roundTrip_within5mm` (whole fixture), `zth_samplesTwoByteAligned` (`(8 + headerLength) % 2 === 0` for header lengths 1–8), `zth_refusesBadMagicOrLength`.
  - `withSkirts_addsDownwardRing`: vertex count = n + 2·(cols + rows); every new vertex at its source y − depth; the index count grows by exactly 12·(cols + rows − 2) (one quad strip per side).
  - `skirtDepth_coversCoarseDifference`: on fixture tile 1_1, ≥ the max edge difference + 0.5 and < 20.
  - `coarseSurface_500mTile_26x26`: on a coarse grid aligned like `coarse.zth`, a 500 m box → 676 vertices.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run → PASS plus `poc-zuerich-terrain`; commit `feat(poc): Zürich terrain field over tiles with a coarse fallback (#1551)`.

### Task 6: WorldView; car, flight and beam ask it

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-worldview.js`
- Modify: `js/zuerich-carsim.js`, `js/zuerich-driveworld.js`, `js/zuerich-flight.js`, `js/zuerich-beam.js`, `js/zuerich-car.js`, `js/main.js` (call sites only)
- Test: `tests/poc-zuerich-worldview.test.mjs`; update `poc-zuerich-autopilot`, `-beam`, `-bridge-drive`, `-driveworld`, `-drive` (call sites of `createCarSim`, `beamTarget`)

**Interfaces:**
- Produces: `viewFromSlice(slice, terrain = null, bridges = null) -> WorldView` = `{ box, heightAt(x, z), buildingsNear(x, z, r), roadsNear(x, z, r), nearestRoad(x, z) -> {gap, bridge}, waterRingsNear(x, z, r), water, bridges: {surfaceAt, wallsNear, groundAt, pieceFor} }`. Without terrain `heightAt` is 0; without bridges `bridges.groundAt` = `heightAt`.
- Changed: `createCarSim(view)` (keeps the car in `view.box`), `createFlight({car, view})` (passes `view.box` and `view.heightAt` to `flyStep`; `flyStep`'s `box = SLICE` default stays, `poc-zuerich-fly` is unchanged), `beamTarget(point, view)`, `resetPose(pose, roads)` unchanged (callers pass `view.roadsNear(x, z, 200)`), `createCar(scene, view, startPose)` (the first pose is passed in; `main.js` passes `startPose(slice.roads, 'Limmatquai')` until Task 20).

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `viewFromSlice_buildingsNear_equalsBruteForce`: 500 seeded fixture points; the id set of `buildingsNear(x, z, 10)` equals a brute-force scan of every ring (point in ring or ring within 10 m).
  - `viewFromSlice_nearestRoad_equalsBruteForce`: same points; `gap` equals the brute-force minimum over all road segments minus half width (±1e-6), and `bridge` matches.
  - `viewFromSlice_noTerrain_heightZero`.
- [ ] **Step 2:** Implement and port the modules. Behaviour must not change. `SLICE` stays exported for the fixture.
- [ ] **Step 3:** All node tests → PASS, including `poc-zuerich-bridge-drive` and `poc-zuerich-autopilot`; `pytest -q tests/test_poc_webgpu_zuerich.py -k "drive_keys or r_puts or beams"` (foreground) → PASS; commit `refactor(poc): Zürich car, flight and beam ask a WorldView (#1551)`.

### Task 7: Bridges as reusable steps, baked pieces

**Files:**
- Modify: `js/zuerich-bridges.js`
- Test: `tests/poc-zuerich-bridges.test.mjs`

**Interfaces:**
- Produces: `resolveBridges(roads, terrainAt) -> {pieces, walls}` (today's `bridgePieces` + `createGroundRoadIndex` openings + `parapetWalls` + `markCrossings`, unchanged logic), `assembleBridges({pieces, walls}, terrainAt) -> createBridges API`, `createBridges(roads, terrain) = assembleBridges(resolveBridges(…))`, `bakePieces(resolved) -> plain JSON` (pieces with `prof`, `runs`, `walls`, `piers`, `foot`, `road` id, crossings), `bridgesFromPieces(baked, terrainAt) = assembleBridges(unbake(baked))`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `bakedBridges_sameSurface`: on the fixture, `bridgesFromPieces(JSON.parse(JSON.stringify(bakePieces(resolveBridges(…)))))` gives the same `surfaceAt` (±1e-9) and `wallsNear` id set as `createBridges` on 2000 points along every piece.
  - `bakedBridges_subset_sameSurfaceOnItsPieces`: baking only the pieces homed in one fixture tile gives the same `surfaceAt` on those pieces (openings do not depend on what else is loaded).
- [ ] **Step 2:** Refactor (no second copy of the chain); existing bridge tests stay green.
- [ ] **Step 3:** All node tests → PASS; commit `refactor(poc): Zürich bridges resolve once and bake to JSON (#1551)`.

### Task 8: Rail cut per tile

**Files:**
- Modify: `js/zuerich-rail.js`
- Test: `tests/poc-zuerich-rail.test.mjs`

**Interfaces:**
- Consumes: `prepareRail(world, slice, terrain)` output (`tracks` `{kind, index, pts, ys, raised, hidden}`, `lines`, `stats`).
- Produces: `cutRail(prepared, grid, reach = TRACK bed half-width + 1 m) -> Map<id, {tracks, lines, stats}>`. Ground tracks are clipped to the tile box grown by `reach` with their parallel `ys`/`raised`/`hidden` arrays interpolated at the cut, and carry `s0` (arc length of the cut start on the original track) and `own: [t0, t1]` (the part inside the tile box). Bridge tracks are homed whole by midpoint. `sleeperSpots(track, spacing)` honours `s0` (phase continues across tiles) and only emits spots inside `own`. Per-tile `stats` = `{drawn, bridges, drawnMetres}` of that tile.

- [ ] **Step 1: Failing tests** (run → FAIL) on the fixture and `FIXTURE_GRID`:
  - `cutRail_sleepersSameAsWhole`: the union of per-tile `sleeperSpots` equals the whole-slice spots (same count, positions ±1e-6).
  - `cutRail_bridgeTracksWhole`: each of the 2 bridge tracks appears in exactly one tile, unclipped.
  - `cutRail_metresPreserved`: the sum of per-tile `drawnMetres` equals `stats.drawnMetres` (±1 m).
  - `cutRail_ysInterpolatedAtCut`: at every cut point `ys` equals the seat height of the whole track there (±1e-6).
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich rail tracks cut per tile with a continuous sleeper phase (#1551)`.

### Task 9: Jump data for the frame

**Files:**
- Modify: `js/zuerich-jump.js`
- Test: `tests/poc-zuerich-jump.test.mjs`

**Interfaces:**
- Produces:
  - `FRAME_LANDMARKS` = `LANDMARKS` + buildings `{name, id, address}`: Prime Tower 47122541 (Hardstrasse 201), Mobimo Tower 55001867 (Turbinenstrasse 18), Sihlcity 28566567 (Kalanderplatz 1), Masoala Regenwald 23463043 (Rolf-Balsiger-Strasse 18); and `FRAME_PLACES` = `{name, osm}`: Zoo Zürich r9344765, Hardbrücke w377214522, Stadion Letzigrund w28733849, Zürichhorn n7780852122. **Zürich Altstetten is not a place**: it comes from `stations.json` (group Bahnhöfe), so it is not listed twice.
  - `buildIndex(world, stations = [], districts = null, {landmarks = LANDMARKS, places = []} = {})`: the fixture tests keep calling it with three arguments and see today's 9 landmarks.
  - `jumpData(index, world, view) -> {entries, numbers, districts}`: `entries` = every entry with its pose (`poseFor`), `numbers` = `{street: [[number, buildingId, cx, cz], …]}` (no pose: a number's pose is computed at pick time from loaded roads, `frontPose(ring, view.roadsNear(cx, cz, 120))`), `districts` = the prepared Kreis/Quartier labels the chips need.
  - `indexFromJumpData(data) -> index` with the same `search`, `searchWithNumber`, `searchNumbers`, `findNumber`, `numbersFor` behaviour as `buildIndex`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - All existing jump tests unchanged → still PASS (they do not pass `landmarks`).
  - `buildIndex_frameLandmarks_missingListed`: on the fixture with `{landmarks: FRAME_LANDMARKS}`, `index.missing` lists exactly Prime Tower, Mobimo Tower, Sihlcity, Masoala Regenwald (not in the slice).
  - `buildIndex_places_inOrte`: a synthetic place `{osm, name, x, z}` appears in group Orte with a pose snapped to the nearest drivable road (`gap < 0`).
  - `jumpData_roundTrip_sameSearch`: `indexFromJumpData(JSON.parse(JSON.stringify(jumpData(…))))` gives the same results as the fixture index for `'limmatquai 76'`, `'stadelhofen'`, `'k1 bahnhof'`, and the same `numbersFor('Limmatquai')`.
  - `jumpData_numbersHaveNoPose`: number rows carry id and centroid only.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich jump directory data for the whole frame (#1551)`.

### Task 10: Tile cut

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-cut.js` (pure)
- Test: `tests/poc-zuerich-tile-cut.test.mjs`

**Interfaces:**
- Consumes: Tasks 4, 5, 7, 8, 9, plus `levelWaterBodies`, `createKeepIndex`, `carveWaterBeds`, `prepareRail`, `parksInBox`, `clipPolyline`, `clipRing`, `isGableDrawn`, `startPose`, `SPOTS`.
- Produces: `cutWorld({world, terrain, gwr, parks, stations, districts, places, facadeParams, meta}, grid, {landmarks, frame}) -> { index, coarse, global, far, tiles: Map<id, {json, zth: ArrayBuffer}>, jump, map }`.
  - **Order** (asserted by tests): `levelWaterBodies` → `carveWaterBeds` (mutates the global grid) → `resolveBridges` → `prepareRail` → `cutRail` → far boxes → quantise → cut.
  - Tile JSON keys: `id, box, content, buildings, roads, rail {tracks, lines}, bridges (baked), forests, fields, parks, parkTrees, gwr, models, skirt`. Forest/field/park rings are clipped with `clipRing` (park holes kept); park trees homed by point; `gwr` is the subset keyed by the tile's building ids.
  - `index.json`: `{version, origin, base, built, frame, tile, step, sources, license, spots: {street: {x, z, th}}, start: {x, z, th}, totals: {buildings, roads, parks, parkTrees, railDrawn, railBridges, derived, photos}, tiles: {id: {bytes, buildings, roads, parks, parkTrees, railDrawn, railBridges, derived, photos, content}}}`. `spots` holds `startPose(world.roads, street)` for every `SPOTS` street (unclipped roads).
  - `global.json`: `{water (levelled), streams, forests, fields, facadeParams}`.
  - `far.json`: `{ "i_j": [[cx, cz, w, d, angle, y0, y1], …] }` (0.1 m; `y0` = 4 m ground at the centroid − 2, `y1` = ground + drawn height + `ridgeRise` only when `isGableDrawn`).
  - `map.json`: `{version, frame, roads: [{c: cls, n: name | null, w, p: [x0, z0, x1, z1, …]}]}`, coordinates rounded to 1 m after Douglas–Peucker at 1 m; drivable flag = the patrol's `MIN_WIDTH`/class rule. The big map draws water from `global.json` and buildings from `far.json`.
  - `jump.json` = `jumpData(…)` with `FRAME_LANDMARKS` and `places`.
  - Throws on: misaligned grid (`(grid.x0 − hdr.x0) % hdr.step !== 0`), terrain not covering every tile box, a bridge piece > 700 m outside its home tile, a landmark id or place missing.

- [ ] **Step 1: Failing tests** (run → FAIL) on the fixture with `FIXTURE_GRID` (16 tiles):
  - `cut_everyBuildingOnce`: the sum of tile building counts = 4653, ids unique, and = `index.totals.buildings`.
  - `cut_roadLengthPreserved`: total ground road length within 0.5 m of the original; every piece keeps `origId`.
  - `cut_edgeSamplesShared`: neighbour tiles have identical edge columns and rows (after `parseZth`).
  - `cut_waterCarvedBeforeCut`: a tile sample inside the Limmat is ≤ level − 0.4.
  - `cut_bridgeSeatedOnCarvedGrid`: each baked piece's end height equals `resolveBridges` on the carved grid (±1e-6).
  - `cut_refusesMisalignedGrid`, `cut_refusesTerrainNotCoveringTiles` (a 5 × 5 grid of 580 m), `cut_refusesFarBridgePiece` (a synthetic 800 m piece), `cut_missingLandmarkFails`.
  - `far_oneBoxPerBuilding`: box count per tile = building count; `y1 > y0 + 2`; a flat-roofed building has `y1 = ground + drawnHeight` (±0.1).
  - `cut_railPerTileSumsToWhole`: per-tile `railDrawn` and `railBridges` sum to `prepareRail(…).stats` (`bridges == 2`).
  - `cut_parksClippedAndTreesHomed`: the sum of per-tile park tree counts = 880; every clipped park ring lies inside its tile box (±1e-6).
  - `cut_contentCoversHomedBuildings`: every homed building ring lies inside its tile's `content`.
  - `cut_spotsMatchStartPose`: `index.spots.Limmatquai` = (16.0, −125.5) ±0.1.
  - `cut_mapRoadsDrivableFlag`: every `map.json` road with a name in the fixture has `c`, `p.length ≥ 4`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich tile cut of a world into tiles and global files (#1551)`.

### Task 11: Tiler CLI

**Files:**
- Create: `poc/webgpu-zuerich/tools/tile-world.mjs`
- Test: `tests/poc-zuerich-tile-cut.test.mjs` (one CLI case)

**Interfaces:**
- Produces: `node tools/tile-world.mjs --world W --terrain T --gwr G --parks P --stations S --districts D --places PL --facade-params F --meta M --out DIR [--fixture-grid]` writes `index.json, coarse.zth, global.json, far.json, jump.json, map.json, meta.json, tiles/i_j.{json,zth}` and prints totals (tiles, buildings, raw bytes, gzip bytes).

- [ ] **Step 1: Failing test** (run → FAIL): `cli_fixture_writesEveryFile`: run on the fixture with `--fixture-grid` into a `mktemp -d`; 16 tile pairs, every global file parses, `index.totals.buildings === 4653`; remove the dir.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich tiler CLI (#1551)`.

### Task 12: Build and commit the Zürich data

**Files:**
- Create: `poc/webgpu-zuerich/data/{index.json, coarse.zth, global.json, far.json, jump.json, map.json, tiles/*}`
- Modify: `poc/webgpu-zuerich/data/meta.json`

- [ ] **Step 1:** On agent-jobs, in a fresh `mktemp -d` (https clone of this branch, `pipeline/.venv` per `requirements.txt`):
  - `python pipeline/osm.py world --lv95 2679000 1243500 2687500 1250000 --origin 47.371939 8.542539 --max-side 9000 --extract cache/osm/switzerland-latest.osm.pbf --out build/ --all-buildings`
  - `osmium extract -b 8.49,47.33,8.62,47.41 -s simple -o build/cut.osm.pbf cache/osm/switzerland-latest.osm.pbf` (the frame plus about 1 km, for the sidecars)
  - `python pipeline/gwr_ch.py fetch --canton zh --bbox 8.49 47.33 8.62 47.41 --out build/gwr_rows.json`, then `python pipeline/gwr_ch.py join --world build/world.json --gwr build/gwr_rows.json --out build/gwr.json`
  - `python pipeline/parks_osm.py --pbf build/cut.osm.pbf --world build/world.json --out build/parks.json`
  - `python pipeline/stations_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out build/stations.json`
  - `osmium tags-filter cache/osm/switzerland-latest.osm.pbf r/boundary=administrative -o build/boundaries.osm.pbf`, then `python pipeline/districts_osm.py --pbf build/boundaries.osm.pbf --meta build/meta.json --out build/districts.json`
  - `python pipeline/places_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --ids r9344765 w377214522 w28733849 n7780852122 --out build/places.json`
- [ ] **Step 2:** `scp` `build/` (without `cut.osm.pbf`) to an own `mktemp -d` on agent-dev; run the tiler under the 2 GB cap with `--facade-params poc/webgpu-zuerich/data/facade-params.json --out poc/webgpu-zuerich/data/`.
- [ ] **Step 3: Verify** (a small node check script in the temp dir, output pasted into the commit body):
  - `world.params.houseDist === null`; buildings total in 28,000–31,800.
  - 221 tile `.zth` files of 31.8 KB (±0.1) each (~7.0 MB).
  - Every landmark and place resolved; Zürich Altstetten in `stations.json`.
  - Tile counts at Limmatquai (`index.start`): 14 / 19 / 41 at 750 / 1000 / 1500 m. Record the **building** counts at 750 / 1000 / 1500 m there, at Altstetten and the Zoo, and the frame worst case (these replace the spec's estimates in the README, Task 27).
  - The bridge test ids of `test_poc_webgpu_zuerich.py` (`test_car_drives_from_the_bank_onto_the_bridge` params) exist as baked pieces; list them.
  - Real sizes (raw/gzip) per file kind.
- [ ] **Step 4:** Remove the build dirs on agent-jobs and agent-dev; commit `feat(poc): Zürich data from Altstetten to the Zoo in 221 tiles (#1551)`.

### Task 13: The tiled world

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tiled-world.js`
- Test: `tests/poc-zuerich-tiled-world.test.mjs` (tiles from `cutWorld` on the fixture with `FIXTURE_GRID`)

**Interfaces:**
- Consumes: Tasks 4, 5, 6, 7, 10.
- Produces: `createTiledWorld({index, coarse, global, grid})`, a WorldView plus:
  - `addTile(id, {json, zth: ArrayBuffer})` (parses the heights, builds the tile's grids and `bridgesFromPieces`), `removeTile(id)`, `loadedIds() -> id[]`, `tile(id) -> TileRecord | null` with `TileRecord = {id, i, j, cell, box, data (tile JSON), heights: {hdr, data}}`, `detailAt(x, z)`, `wanted(x, z, r) -> id[]`, `ensureLoaded(x, z, r) -> Promise` (resolves once every id of `wanted` is added; resolves at once if they are), `onChange(fn({added, removed}))`.
  - `heightAt` = Task 5's field; `buildingsNear`, `roadsNear`, `nearestRoad`, bridge lookups take the union over loaded tiles whose `content` meets the query box.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `buildingsNear_findsNeighbourHomedBuilding`: a fixture building homed in one tile whose ring reaches into the next is found from a point in the next tile with only its home tile and that tile loaded.
  - `removeTile_neighbourKeepsEdgeQueries`: tiles 1_1 and 2_1 loaded, then 2_1 removed: on 100 points of the shared edge `heightAt`, `nearestRoad` and `bridges.groundAt` equal the values before the removal.
  - `ensureLoaded_resolvesAfterTilesAdded`: the promise is pending until the last wanted id is added (checked with a flag after `await Promise.resolve()`), then resolves.
  - `nearestRoad_acrossEdge_matchesSliceView`: all 16 tiles loaded; 500 seeded points within 20 m of tile edges equal `viewFromSlice` on the fixture.
  - `bridges_groundAt_matchesSliceView`: all tiles loaded; 2000 points along every piece.
  - `tile_recordHasParsedHeights`: `tile('1_1').heights.hdr.w === 146`.
- [ ] **Step 2:** Implement. Per-tile grids.
- [ ] **Step 3:** Run it plus one new case in `poc-zuerich-bridge-drive` driven through `createCarSim(tiledWorld)` → PASS; commit `feat(poc): Zürich tiled world behind the WorldView (#1551)`.

### Task 14: Tile fade, `tileCell`, material cache, far city

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-fade.js`, `js/zuerich-material-cache.js`, `js/zuerich-far-city.js`
- Test: `tests/poc-zuerich-tile-fade.test.mjs`, `tests/poc-zuerich-far-city.test.mjs`

**Interfaces:**
- Consumes: Task 4 `tileCell`, Task 10 `far.json`.
- Produces:
  - `addTileCell(geometry, cell)`: the one helper that writes a constant `tileCell` float attribute (`Float32Array(count).fill(cell)`). Used by Tasks 15–18; walls write it into their interleaved buffer (Task 17).
  - `createTileFade(grid)`: `set(id, 'detail' | 'buildings', v)`, `get(id, layer)`, `texture` (17 × 13 `DataTexture`, R detail, G buildings), `maskNode(layer)` (TSL: true when the value at `tileCell` ≥ the fragment's 4 × 4 Bayer threshold `(k + 0.5) / 16`), `farMaskNode()` (with `1 − buildings`).
  - `createMaterialCache(fade)` with `get(key, layer, make)` (calls `make()` once per key, then sets `material.maskNode = fade.maskNode(layer)`, combined with `and` when the material already has a mask; **no edit in `zuerich-facades*.js`**), `photo(buildingId, url)` (one cached photo material per id, the texture assigned when loaded), `all()`, `keys()`.
  - `buildFarCity(far, grid, material) -> Map<id, THREE.InstancedMesh>`: a unit box with top and four sides (20 vertices), one instance per box, `tileCell` as an `InstancedBufferAttribute`, `castShadow = false`. `farMaterial(fade)`: one grey `MeshStandardNodeMaterial` with the scene's aerial fog and `farMaskNode()`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `tileFade_setGet_texture`: `set('3_4', 'buildings', 0.5)` writes 0.5 into texel (3, 4) G and leaves R.
  - `bayer4_thresholds`: the 16 thresholds are distinct, equal `{(k + 0.5)/16}`, mean 0.5.
  - `addTileCell_constant`: every value = cell, count = position count.
  - `materialCache_makeOncePerKey`: two `get('road', 'detail', make)` → `make` called once, same material.
  - `materialCache_setsMask_combinesExisting`: a material with a `maskNode` keeps it in an `and` node with the fade mask.
  - `materialCache_photoOncePerBuilding`.
  - `farCity_instancePerBox`: on Task 10's fixture output, the instances of a tile equal its box count; instance 0's matrix puts the box top at `y1`, bottom at `y0`, footprint `w × d`, rotated by `angle`.
  - `farCity_tileCellPerInstance`, `farCity_noShadow`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich tile fade, material cache and far city (#1551)`.

### Task 15: Rail tile mesh

**Files:**
- Modify: `js/zuerich-rail-mesh.js`
- Test: `tests/poc-zuerich-rail.test.mjs` (mesh cases, node; three core classes import without a renderer)

**Interfaces:**
- Consumes: Task 8 tile rail, Task 14 cache and `addTileCell`.
- Produces: `buildRailTile(tileRail, view, materials, cell) -> THREE.Group` with `userData = {stats: {drawn, bridges, drawnMetres, sleepers, draws}, update(eye), sleepersNear(x, z, r), sleepersShown()}`; the bed is computed on the 2 m grid from the tile's (grown) tracks and emitted only for cells inside the tile box. `buildRail(scene, rail, terrain)` stays as a wrapper for the fixture. Its materials (`plainMaterial`, `createBallastMaterial`) move into cache keys `rail/plain`, `rail/ballast`, `rail/rails`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `railTile_bedInsideBox`: every bed vertex of a fixture tile lies inside its box (±1e-6).
  - `railTile_bedUnionCoversWhole`: the summed bed area of all 16 tiles equals the whole-slice bed area (±1 %).
  - `railTile_materialsFromCache`: building two tiles adds no cache entries after the first.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich rail meshes per tile (#1551)`.

### Task 16: Tile meshes: ground, roads, bridges, coarse

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`
- Modify: `js/zuerich-ground.js`, `js/zuerich-roads.js`, `js/zuerich-bridge-mesh.js` (build from one tile's data; take materials from the cache)
- Test: `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: Task 13 `TileRecord`, Task 14 cache/`addTileCell`, Task 15 `buildRailTile`.
- Produces:
  - `buildTile(tile, view, materials, stages = DETAIL_STAGES) -> Generator<void, THREE.Group>`: yields after each stage. `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges']`; Task 18 appends `'trees'`. The terrain stage uses `terrainSurface(tile.heights, tile.box)` + `withSkirts(…, tile.data.skirt)` and colours from `tile.data.forests`, `fields`, `parks` (`parkGroundAt` on the tile's parks) and pavement.
  - `buildCoarseTiles(coarse, global, index, materials) -> Map<id, THREE.Mesh>` (all 221; 26 × 26 + skirts; grey tint by `index.tiles[id].buildings`).
  - `buildGlobalWater(global, materials) -> THREE.Group` in `zuerich-ground.js` (water surface + streams).
  - `disposeTile(group)`: geometries only.
  - `group.userData = {id, lampSpots, rail, stats: {verts, draws}}`.
  - Cache keys (each made once): `terrain`, `road`, `roadSurface`, `lamp/globe`, `lamp/post`, `bridge/structure`, `water`, `stream`.

- [ ] **Step 1: Failing tests** (run → FAIL) on fixture tiles:
  - `buildTile_terrainVertsEqualTileSamplesPlusSkirt`: 146·146 + 2·(146 + 146).
  - `buildTile_materialsReusedAcrossTiles`: after two tiles `cache.all().length` is unchanged by the second.
  - `buildTile_roadRibbonEndsMeetAtEdge`: the end vertex pair of a road cut at x = 0 equals the neighbour's first pair within 1e-6 m.
  - `buildTile_everyGeometryHasTileCell`: every mesh geometry in the group has `tileCell` = the tile's cell.
  - `buildTile_yieldsPerStage`: the generator yields once per stage.
  - `buildCoarseTiles_count`: on the fixture coarse grid, 16 meshes, each with `tileCell`.
  - `disposeTile_keepsMaterials`.
- [ ] **Step 2:** Implement. The water mesh and the streams move to `buildGlobalWater`.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich tile meshes for ground, roads and bridges (#1551)`.

### Task 17: Buildings layer

**Files:**
- Modify: `js/zuerich-buildings.js`, `js/zuerich-building-plan.js` (**only** `WALL_BUFFERS`: `['wallTop', 'rowStart']` becomes `['wallTop', 'rowStart', 'tileCell']`)
- Create: `js/zuerich-facade-switch.js`
- Test: `tests/poc-zuerich-tile-mesh.test.mjs`, `tests/poc-zuerich-building-plan.test.mjs`

**Interfaces:**
- Produces:
  - `buildTileBuildings(tile, view, {photos, facadeParams}, materials) -> Generator<void, THREE.Group>`: the tile's buildings layer (Task 19 adds and removes it by the buildings distance), batches of 150, GWR from `tile.data.gwr`, photo walls through `materials.photo(id, url)`, `models` through the landmark loader when present (optional). `group.userData = {id, houses, wallSets, derivedDrawn, photoCount, derivedCount, count, facadeSets: {derived, proceduralOfDerived, photo}}`.
  - `createFacadeSwitch()`: `register(group)`, `unregister(id)`, `set(mode)` (toggles the three sets' `visible` on every registered group, like today's `setFacadeMode`), `mode`; a group registered later gets the current mode at once.
  - `buildingTotals(groups) -> {count, photoCount, derivedCount, wallSets, derivedDrawn, houses}` (aggregate over loaded layers).
  - `buildBuildings(scene, slice, terrain, opts)` stays as a wrapper for the fixture.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `wallBuffers_withTileCell_fitLimits`: procedural = 5 buffers / 7 attributes, derived = 6 / 11; both `fitsLimits`.
  - `buildings_batchOf150_yields`: a tile with 400 buildings yields at least 3 times.
  - `buildings_wallsCarryTileCell`: the interleaved buffer of every wall mesh has a `tileCell` attribute = the tile's cell.
  - `facadeSwitch_appliesToLaterTiles`: `set('derived')`, then register a new group → its derived set is visible, procedural-of-derived hidden.
  - `buildingTotals_sumOverTiles`: two fixture tiles → counts = sum of both.
  - `buildings_photoMaterialsFromCache`: two tiles with the same photo id → one cache entry.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich buildings as a per-tile layer (#1551)`.

### Task 18: Trees and park trees per tile

**Files:**
- Modify: `js/zuerich-trees.js`, `js/zuerich-tile-mesh.js` (append the `'trees'` stage)
- Test: `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Produces: `buildTreesForTile(tile, view, materials) -> THREE.Group`: forest scatter seeded by `tile.id` + forest index, at most 600, only inside the tile box; park trees from `tile.data.parkTrees` (3 instanced meshes, blob shadows) with `setRealShadows(on)` per group; cache keys `tree/foliage`, `tree/trunk`, `parkTree/blob`, `parkTree/crown`, `parkTree/trunk`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `trees_onlyInsideTileBox_atMost600`.
  - `trees_sameSeedSameTrees`.
  - `parkTrees_perTile_sumIs880`: over the 16 fixture tiles.
  - `buildTile_treesStageAppended`: `DETAIL_STAGES` ends with `'trees'`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich trees and park trees per tile (#1551)`.

### Task 19: Streamer and frame-budget scheduler

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-streamer.js`
- Test: `tests/poc-zuerich-streamer.test.mjs` (fake fetch, fake clock, fake build generators)

**Interfaces:**
- Consumes: Task 4 `planLoads`, Task 13 world, Task 14 fade, Task 16/17 builders.
- Produces: `createStreamer({world, grid, distances, fetchTile, buildTile, buildTileBuildings, disposeTile, scene, coarseMeshes, farCity, fade, now, budgetMs = 4, parallel = 4, removePerFrame = 2})` with:
  - `update(focus)` (replans both layers; queue re-sorted by distance to the new focus, so a teleport target comes first),
  - `tick(budgetMs = this.budgetMs)` (runs build generators until `now() - start ≥ budgetMs`; `Infinity` builds to completion),
  - `whenIdle() -> Promise`, `stats() -> {loaded: id[], queued, building: id | null, lastBuildMs, maxBuildMs, layers: {detail, buildings}}`,
  - `setDistances(distances)`.
  `fetchTile(id) -> Promise<{json, zth: ArrayBuffer}>`. A layer fades in 0.5 s after building and out 0.5 s before removal (`fade.set`). Coarse hidden once detail fade = 1, shown before fade-out. A tile's far city shows while its buildings fade < 1.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `tick_respectsBudget`: generators that take 1 ms per step stop after 4 steps.
  - `tick_infinityBuildsAll`.
  - `fetch_atMost4InFlight`.
  - `remove_atMost2PerTick`.
  - `coarse_hiddenOnlyWhileDetailShown`.
  - `staleFetch_dropped`: a tile that left the plan before its fetch returned is not built.
  - `teleport_reordersQueue`: 10 queued tiles; `update` with a far focus → the next built id is the nearest to the new focus.
  - `fade_rampsOver500ms`: after 0.25 s and 0.5 s of ticks the fade is 0.5 ± 0.05 and 1.
  - `remove_onlyAfterFadeOut`.
  - `buildingsLayer_followsOwnDistance`: with fallback distances (1500/1800, 1000/1300), a tile at 1200 m has detail but no buildings layer; the far city of that tile is visible.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich tile streamer with a 4 ms frame budget (#1551)`.

### Task 20: Page streams tiles

**Files:**
- Modify: `js/main.js`, `js/zuerich-start.js` (spot poses from `index.spots`), `index.html` (preloads `data/index.json`, `data/far.json`; the "Lädt …" label reuses `#spot-label`), `js/zuerich-roads.js` (lamp lights: 16 nearest over `lampSpots` of loaded tiles)
- Test: `tests/test_poc_webgpu_zuerich.py` (SwiftShader; only the cases named below)

**Interfaces:**
- Consumes: Tasks 12–19.
- Produces in `main.js`: `view` (= the tiled world), `world`, `streamer`, `facadeSwitch`, `teleport(pose) -> Promise` (freezes the car at the target, shows "Lädt …", `streamer.update(target)`, `await world.ensureLoaded(x, z, 500)`, then `setPose` reads the real ground; spots, R, beam, J and patrol *Hin* go through it). Loop: `streamer.update(focusAhead(focus, vel))` + `streamer.tick()` before render, focus = `flight.on ? flight.eye : car`. Start: `streamer.update(start)`, `tick(Infinity)` until every tile within 750 m (with `?rt=`: the whole load ring) is built, `renderer.compileAsync` warm-up, then `ready`.
- `__poc.tiles = { get loaded(): id[], get queued(): number, get building(): id | null, fade(id) -> {detail, buildings}, stats() -> {tiles, buildingsLayers, buildings, terrainVerts, drawCalls, lastBuildMs, maxBuildMs, farInstances (instances of visible far meshes), farVisible} }`, `__poc.waitTiles() -> Promise` (= `streamer.whenIdle()`), `__poc.setPose(pose) -> Promise` (= `teleport`), `state().buildings` = loaded count, `state().tile` = focus tile id.

- [ ] **Step 1:** Failing Python tests (run → FAIL), page URL `?rt=1000&rb=1000`:
  - `test_tiles_hook_reports_loaded_tiles`: after ready, `__poc.tiles.loaded` equals the ids with box distance ≤ 1000 m from `index.json`'s `start` (computed in Python from `index.json`'s `tile`), 19 of them, and `state().tile` is the tile of `index.start` (`8_5` if the start pose is (16.0, −125.5)).
  - `test_world_is_built` asserts `state().buildings == sum(index.tiles[id].buildings for id in loaded)` and ≥ 1000; roads likewise.
  - `test_teleport_waitsForTiles`: `await __poc.setPose(Zoo pose from index.json)` resolves with every tile within 500 m loaded and `|y − heightAt| < 1`.
- [ ] **Step 2:** Implement: load index/coarse/global/far; build coarse meshes, the far city, global water; wire the streamer and `teleport`; debug fields stay for Task 24.
- [ ] **Step 3:** `pytest -q tests/test_poc_webgpu_zuerich.py -k "tiles or world_is_built or teleport or spot"` (foreground), then all node tests → PASS; commit `feat(poc): Zürich page streams tiles around the car (#1551)`.

### Task 21: Maps over the whole frame

**Files:**
- Modify: `js/zuerich-map-math.js`, `js/zuerich-map.js`, `js/main.js` (the `createMaps` call only)
- Test: `tests/poc-zuerich-map-math.test.mjs` (existing cases ported to the new form)

**Interfaces:**
- `layout = {box, w, h}` everywhere: `worldToMap(x, z, layout)`, `mapToWorld(px, py, layout)`, `blitRect(view, layout)`, `canvasToWorld(px, py, mapLayout, layout)`, `mapLayout(mode, vw, vh, aspect)` (fits a non-square frame). `miniView`, `arrowPoints`, `bearingDeg` unchanged.
- `rollingLayer({span: 1200, recentre: 300})` with `needsRecentre(car)`, painted from `view.roadsNear` / loaded tiles.
- `createMaps({onBeam: teleport-based beam, view, world, frame: index.frame, spots: index.spots, mini, big, fetchMap})`; the big map is painted once from `map.json` (lazy) + `global.water` + `far.json` at 0.25 px/m (2125 × 1625).

- [ ] **Step 1:** Failing tests (run → FAIL): `worldToMap_nonSquareFrame` (frame corners → (0, 0) and (2125, 1625) at 0.25 px/m), `mapToWorld_roundTrip` (±0.5 m), `canvasToWorld_nonSquare_letterboxed`, `rollingLayer_recentresAfter300m`, and every existing map-math case ported to `layout` with the same expected numbers for a square box.
- [ ] **Step 2:** Implement. Double-click beams through `teleport`.
- [ ] **Step 3:** Run → PASS, plus `pytest -q tests/test_poc_webgpu_zuerich.py -k "map"` (foreground); commit `feat(poc): Zürich maps over the whole frame (#1551)`.

### Task 22: Patrol over tiles

**Files:**
- Modify: `js/zuerich-patrol-route.js` (cap), `js/zuerich-patrol-checks.js` (export `scanEntriesForTile`), `js/zuerich-patrol.js`, `js/main.js` (the `createPatrol` call only)
- Test: `tests/poc-zuerich-patrol-route.test.mjs`, `tests/poc-zuerich-patrol-checks.test.mjs`

**Interfaces:**
- `patrolParams(search, load = 1500)`: `r` clamped to `min(1200, load − 200)` (the route needs roads within r + 200 m of the centre, inside the load ring).
- `scanEntriesForTile(tile, view, houses) -> entries` (buildings, roads, water samples via `waterSamples(water, keep, tile.box)`, bridge ends of the tile's pieces); `createPatrol({view, world, houses: () => buildingTotals(…).houses, …the rest unchanged})` adds/removes entries on `world.onChange`, builds the route from `view.roadsNear(cx, cz, r + 200)`, checks measure with `view.detailAt` and skip when it is null. `lastRun` restore is clamped like the URL.

- [ ] **Step 1:** Failing tests (run → FAIL): `patrolParams_capsRadius` (`?r=3000` → 1200; with `load = 1000` → 800), `scanEntries_removedWithTile` (entries of a removed fixture tile leave the scanner), `checks_skipWithoutDetail` (a check on a point with `detailAt` null records nothing).
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich patrol over loaded tiles (#1551)`.

### Task 23: Jump dialog from `jump.json`

**Files:**
- Modify: `js/zuerich-jump-ui.js`, `js/main.js` (jump wiring only: lazy fetch on the first J)
- Test: `tests/poc-zuerich-jump.test.mjs` (against the committed `data/jump.json`)

**Interfaces:**
- `createJumpDialog({loadIndex: () => Promise<index>, onPick, …})`: the first J shows "Lädt …" in the list until `jump.json` is parsed (`indexFromJumpData`), then behaves as today (number step, chips, Bahnhöfe). A number pick calls `teleport` with the pose computed after `ensureLoaded(cx, cz, 500)`.
- `__poc.jump = {load() -> Promise, get index(), numbersFor, poseFor, open}`.

- [ ] **Step 1:** Failing tests (run → FAIL):
  - `jump_hasNewLandmarks`: Prime Tower, Mobimo Tower, Sihlcity, Masoala Regenwald, Zoo Zürich, Hardbrücke, Stadion Letzigrund, Zürichhorn, each with a pose inside `index.frame`.
  - `jump_primeTowerPose_within80mOfBuilding`: building 47122541's centroid from `far.json`.
  - `search_altstetten_findsStation`: group Bahnhöfe, label "Zürich Altstetten", exactly one row.
  - `jump_numbersForLimmatquai_include76`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run → PASS plus `pytest -q tests/test_poc_webgpu_zuerich.py -k "j_"` (foreground; the tests call `await __poc.jump.load()` first); commit `feat(poc): Zürich jump directory reaches Altstetten, Prime Tower and the Zoo (#1551)`.

### Task 24: Debug window, page hooks, Python page tests

**Files:**
- Modify: `js/zuerich-debug.js` (nearest building via `view.buildingsNear`, facts from the tile's `gwr`; shows tile id, loaded/queued, build ms, vertices), `js/zuerich-autopilot.js` (`streetPath`), `js/main.js` (`__poc` block only), `tests/test_poc_webgpu_zuerich.py`
- Test: `tests/poc-zuerich-autopilot.test.mjs`

**Interfaces:**
- `streetPath(roads, name) -> [[x, z], …]`: the longest chain of the named pieces joined end to end (gaps ≤ 1 m).
- `__poc.drive(points, warp = 1)` (autopilot on a path; `state().driving`, `__poc.driveDone() -> Promise`), `__poc.streetPath(name) -> Promise<points>` (from `map.json`).
- `__poc` keeps: `jump`, `photoCount`, `derivedCount`, `gwrMatchRate`, `wallSets`, `derivedDrawn` (all as totals over loaded buildings layers), `tilt`, `roadGap` (via `view.roadsNear`), `parkTreeShadows` (all loaded tiles), `setPose`, `record`, `patrol`, `waterAt` (global water + `view.heightAt`), `railNear`/`railShown` (sums over loaded tiles), `goToSpot`. `state()` keeps every field; `roads`, `parks`, `parkTrees`, `rail` become sums over loaded tiles.

- [ ] **Step 1:** Failing tests (run → FAIL):
  - Node: `streetPath_chainsPieces`: on the fixture, `streetPath(roads, 'Badenerstrasse')` is continuous (consecutive gap ≤ 1 m) and at least as long as its longest piece.
  - Python, page URL `?rt=1000&rb=1000` for every page test, then:
    - totals: `parks`, `parkTrees`, `rail.drawn`, `rail.bridges`, `derivedCount` equal the sums of `index.tiles[id]` over `__poc.tiles.loaded`, each > 0 (replaces `parks >= 50`, `parkTrees >= 500`, `drawn >= 250 and bridges == 2`, `derivedCount == 21`); `rail.drawn + underground + duplicates == polylines` is dropped (underground tracks are not in tiles) and replaced by the same sum check;
    - `railNear(-600, -810, 60) >= 1000` stays, after asserting `'7_3' in loaded`; `railNear(-150, -570, 40) == 0` stays;
    - `sleepers >= 20000` becomes `sleepers > 0` and equal to the sum of the loaded rail groups' `stats.sleepers`; `drawCalls 60–130` becomes: equal to the sum of the loaded rail groups' `stats.draws` (the density check stays in `railNear`);
    - `test_every_house_in_facade_params_is_drawn_derived`: the ids of `facade-params.json` whose home tile is loaded are all in `derivedDrawn`, and their count equals the sum of `index.tiles[id].derived`;
    - the bridge helpers read the baked pieces from `data/tiles/*.json` (by name and `tlm`), not the fixture; the parametrised road ids are the ones Task 12 listed;
    - patrol tests read the route's first node from `__poc.patrol` instead of the literal (−815.9, 33.4); `rings == 2 and total > 500` stays;
    - jump tests call `await __poc.jump.load()` first.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Full `pytest -q tests/test_poc_webgpu_zuerich.py` (foreground, timeout 900000) and all node tests → PASS; commit `test(poc): Zürich page tests count what the loaded tiles hold (#1551)`.

### Task 25: GPU browser checks

**Files:**
- Modify: `tests/test_poc_webgpu_zuerich_shots.py` (Task 1's file)

- [ ] **Step 1: Write the tests** (1920 × 1080, default distances unless named):
  - `test_fps_limmatquai_holds` (from Task 1, unchanged threshold: ≥ 0.9 × `FPS_BASELINE_LIMMATQUAI`, after `waitTiles()`).
  - `drive_across_tile_edge_no_step`, two cases: (a) Limmatquai from the start pose, autopilot 60 m north across z = −128; (b) Sihlstrasse from x = −406 east across x = −376 (path from `streetPath('Sihlstrasse')`, 60 m). `state().position.y` never changes by > 0.3 m between frames, no stuck finding, `state().tile` changes exactly once.
  - `seam_no_gap`: Vogelschau over the edge points (16, −128), (−3876, −1628) (Altstetten) and (624, −628) (Fluntern, the Zürichberg slope): no sky-coloured pixels below the horizon line in a 400 × 200 px window around the edge's screen projection.
  - `teleport_zoo_then_altstetten`: J → Zoo Zürich, then J → Zürich Altstetten: car on a road (`roadGap() < 2`), `|y − ground| < 1`, `stats().maxBuildMs ≤ 25`.
  - `no_pop_in`: after a teleport, sample `__poc.tiles.fade(id)` of a newly added tile every frame; it takes ≥ 0.4 s from > 0 to 1.
  - `far_city_from_air`: flying 300 m over Limmatquai after `waitTiles()`: `stats().farInstances + state().buildings == index.totals.buildings`, and every tile has either its buildings fade = 1 or its far mesh visible.
  - `fallback_buildings_1km`: `?rb=1000`; median fps ≥ 0.95 × the default run's median (measured in the same test) and ≥ 0.9 × baseline; both numbers printed.
  - `drive_badenerstrasse_streams`: `streetPath('Badenerstrasse')` from Stauffacher west to its end in Altstetten (≥ 2.5 km), `__poc.drive(points, 6)`: during the drive `stats().queued ≤ 40`, `state().tile` is always in `__poc.tiles.loaded`, at least 6 distinct focus tiles are entered, no stuck finding, `stats().maxBuildMs ≤ 25`.
- [ ] **Step 2:** Push, then `PW_CDP_ENDPOINT=… pytest -q tests/test_poc_webgpu_zuerich_shots.py` in the foreground (timeout 900000) → PASS. If only the fps check fails, go to Task 26; otherwise skip it.
- [ ] **Step 3:** Commit `test(poc): Zürich tiles on the GPU browser (#1551)` with the fps numbers in the body.

### Task 26: fps fallback (only if Task 25's fps check fails)

**Files:**
- Modify: `js/zuerich-tile-grid.js` (`DEFAULT_FALLBACK = true`: `viewDistances` defaults to the fallback on desktop), `tests/poc-zuerich-tile-grid.test.mjs` (`viewDistances('')` → buildings 1000/1300)

- [ ] **Step 1:** Change the test, then the default → node PASS.
- [ ] **Step 2:** Rerun Task 25 in the foreground. If fps still fails, stop and report both numbers (the next levers are the spec's: merge wall groups per tile, then 2 × 2 tile blocks; maintainer decides).
- [ ] **Step 3:** Commit `perf(poc): Zürich buildings drawn to 1 km by default (#1551)` with both numbers.

### Task 27: README and CHANGELOG

**Files:**
- Modify: `poc/webgpu-zuerich/README.md` (frame, tiles, data files and the Task 12 build commands and measured counts, far city, fade and its undithered shadows, `__poc.tiles`, `?rt=`, `?rb=`, the fixture under `tests/fixtures/poc-zuerich/`), `CHANGELOG.md` (`[Unreleased]`, timestamped player entry, `TZ=Europe/Zurich date '+%F %H:%M'`)

- [ ] **Step 1:** Update both.
- [ ] **Step 2:** Commit `docs(poc): tiled Zürich PoC in README and changelog (#1551)`.
