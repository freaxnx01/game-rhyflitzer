# Tiled Zürich PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich WebGPU PoC covers LV95 E 2679000–2687500 / N 1243500–1250000 (Altstetten to the Zoo) in 221 tiles of 500 m. Tiles stream in around the car or the flying camera, so you can drive the whole frame without a seam at today's fps.

**Architecture:** One pipeline build of the whole frame (on agent-jobs). A node tiler cuts it into per-tile JSON + MMH1 and a few global files, using the PoC's own pure modules. At runtime, a `WorldView` interface hides whether data comes from a slice (fixture tests) or from loaded tiles. A streamer loads and unloads tiles with hysteresis, and a scheduler builds their meshes in ≤ 4 ms slices per frame.

**Tech Stack:** Buildless three.js 0.187 (`three/webgpu`), vanilla ES modules, node `--test`, Python 3 pipeline (pytest), Playwright (GPU browser via `PW_CDP_ENDPOINT`).

**Spec:** `docs/superpowers/specs/2026-12-08-zuerich-tiles-design.md`

## Global Constraints

- **Frame:** LV95 E 2679000–2687500, N 1243500–1250000. **Origin unchanged:** lat 47.371939, lon 8.542539.
- **Tiles:** 500 m in world metres. X0 = −4376, Z0 = −2628, 17 cols × 13 rows. Id `"i_j"`, i west→east, j north→south. Frame box x −4376…4124, z −2628…3872.
- **Terrain:** 4 m. Tile `.mmh` is 126 × 126 and shares its edge lines with its neighbours. `coarse.mmh` is 20 m (426 × 326). Water beds are carved before cutting.
- **View distance:** load ≤ 1500 m, unload > 1800 m. Touch devices (`matchMedia('(pointer: coarse)')`): 1000/1300. `?r=` overrides the load distance (unload = r + 300). Distance is measured from the focus to the nearest point of the tile box; the focus is projected 2 s ahead.
- **Frame budget:** ≤ 4 ms of build per frame, ≤ 2 tile removals per frame, ≤ 4 parallel fetches. The start waits for tiles within 750 m. Teleports wait for tiles within 500 m.
- **Trees:** 600 per tile at most, seeded by tile id + forest index. Buildings are built in batches of 150.
- Buildings and bridge pieces are whole and homed by centroid / midpoint. Ground roads, forests and fields are cut at the tile box. Water, streams, forest/field rings and facade params are global.
- No new npm packages, no bundler, no worker in v1. Materials come from one shared cache, and tiles never create materials.
- Landmark ids come from OSM data and are resolved by the tiler, which fails on a missing id. Never hard-code coordinates.
- Heavy jobs: the pipeline build only on agent-jobs (`ssh -i ~/.ssh/agent_jobs agent@192.168.1.126`, no GitHub token there). The tiler runs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Playwright runs in the foreground only. Push the branch before long verifications.
- Node tests: `node --test tests/poc-zuerich-*.test.mjs`. Pipeline: `cd pipeline && pytest -q tests/test_frame.py tests/test_region.py`.

## Review Focus

1. **Car parked exactly on a tile edge (x = X0 + 500k) when one neighbour unloads:** ground and collision must not change. Task 7 test `heightAt_onEdge_sameFromBothTiles` and `removeTile_neighbourKeepsEdgeQueries`.
2. **Driving back and forth along the 1500 m boundary:** no load/unload churn. Task 2 test `planLoads_oscillatingFocus_noThrash`.
3. **Teleport (J, beam, spot) into an unloaded area:** the car must not fall to coarse ground or into a building. Task 7 `ensureLoaded_resolvesAfterTilesAdded`, Task 11 Playwright `teleport_zoo_then_altstetten`.
4. **A building bigger than its tile's overlap (Sihlcity) next to an edge:** collision must still find it. Task 7 `buildingsNear_findsNeighbourHomedBuilding`.
5. **Flying at 120 m and the 2 s look-ahead at heli speed:** tiles must not be unloaded under the camera. Task 2 `planLoads_focusInsideTile_alwaysLoaded`.

---

## Waves

- **Wave 1 (parallel):** Tasks 1, 2, 3, 4.
- **Wave 2:** Task 5 (needs 2, 3, 4).
- **Wave 3 (parallel):** Task 6 (needs 1, 5), Task 7 (needs 2–5).
- **Wave 4 (parallel):** Tasks 8, 9, 10 (need 7).
- **Wave 5:** Task 11 (needs 6, 8–10).
- **Wave 6 (parallel):** Tasks 12, 13, 14.
- **Wave 7:** Task 15.

---

### Task 1: Pipeline: origin override and bigger frames

**Files:**
- Modify: `pipeline/frame.py` (`snap`, `check`), `pipeline/region.py` (`build_world`, `_world`), `pipeline/osm.py` (`world` subparser, `cmd_world`)
- Test: `pipeline/tests/test_frame.py`, `pipeline/tests/test_world_cli.py`

**Interfaces:**
- Produces: `snap(e0, n0, e1, n1, max_side=MAX_SIDE)`, `check(rect, max_side=MAX_SIDE)`, `build_world(rect, out_dir, *, …, origin=None, max_side=MAX_SIDE)`. The CLI flags are `--origin LAT LON` and `--max-side M`.

- [ ] **Step 1: Write the failing tests**
  - `test_snap_maxSide_allowsZuerichFrame`: `snap(2679000, 1243500, 2687500, 1250000, max_side=9000)` returns the rect unchanged. Without `max_side` it raises `FrameError` with code `too-big`.
  - `test_world_cli_origin_flag_passedThrough`: monkeypatch `region.build_world` and assert it receives `origin=(47.371939, 8.542539)` and `max_side=9000.0`.
- [ ] **Step 2:** Run `cd pipeline && pytest -q tests/test_frame.py tests/test_world_cli.py`. Expected: FAIL.
- [ ] **Step 3:** Implement. When `origin` is given, `_world` uses it instead of `frame_mod.origin(rect)`. Nothing changes without the flags.
- [ ] **Step 4:** Run the same command plus `tests/test_region.py`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(pipeline): origin override and max side for a world frame (#1551)`.

### Task 2: Tile grid maths and the load plan

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-grid.js`
- Test: `tests/poc-zuerich-tile-grid.test.mjs`

**Interfaces:**
- Produces:
  - `TILE = { size: 500, x0: -4376, z0: -2628, cols: 17, rows: 13 }`
  - `tileId(i, j) -> "i_j"`
  - `tileOf(x, z, grid = TILE) -> {i, j} | null`
  - `tileBox(i, j, grid) -> {x0, x1, z0, z1}`
  - `boxDistance(box, x, z) -> number`
  - `viewDistances(search, isCoarsePointer) -> {load, unload}`
  - `focusAhead(pos, vel, seconds = 2) -> {x, z}`
  - `planLoads({focus, loaded: Set<id>, pending: Set<id>, load, unload, grid}) -> {add: id[] (nearest first), remove: id[] (farthest first)}`

- [ ] **Step 1: Write the failing tests**
  - `tileOf_frameCorners`: `tileOf(-4376, -2628)` → `{i:0, j:0}`, `tileOf(4123.9, 3871.9)` → `{i:16, j:12}`, `tileOf(4200, 0)` → `null`.
  - `planLoads_limmatquai_42tiles`: focus (225, −75), load 1500 → `add.length === 42`.
  - `planLoads_oscillatingFocus_noThrash`: a tile at distance 1600 is loaded; the focus moves ±250 m and back 20 times; `remove` never contains it while its distance stays ≤ 1800.
  - `planLoads_focusInsideTile_alwaysLoaded`: the tile containing the focus is in `add` (or loaded) for load = 0.
  - `viewDistances`: `''`/false → {1500, 1800}; true → {1000, 1300}; `'?r=700'` → {700, 1000}.
- [ ] **Step 2:** Run `node --test tests/poc-zuerich-tile-grid.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the pure module (no three, no DOM).
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich tile grid and load plan (#1551)`.

### Task 3: WorldView interface; car, flight and beam ask it

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-worldview.js`
- Modify: `js/zuerich-carsim.js`, `js/zuerich-driveworld.js`, `js/zuerich-fly.js`, `js/zuerich-flight.js`, `js/zuerich-beam.js`, `js/zuerich-car.js`, `js/main.js` (call sites only)
- Move: `poc/webgpu-zuerich/data/{world.json,terrain.mmh,gwr.json}` → `tests/fixtures/poc-zuerich/` (`git mv`). Update every `tests/poc-zuerich-*.test.mjs` and `tests/test_poc_webgpu_zuerich.py` path that reads them. Until Task 11 lands, `main.js` loads from the fixture path.
- Test: `tests/poc-zuerich-worldview.test.mjs` plus the existing carsim, bridge-drive, fly and beam tests

**Interfaces:**
- Produces: `viewFromSlice(slice, terrain, bridges) -> WorldView` with:
  - `box`
  - `heightAt(x, z)`
  - `buildingsNear(x, z, r) -> Iterable<building>`
  - `roadsNear(x, z, r) -> Iterable<road>`
  - `nearestRoad(x, z) -> {gap, bridge}`
  - `waterRingsNear(x, z, r) -> Iterable<ring>`
  - `water`
  - `bridges` (`surfaceAt`, `wallsNear`, `groundAt`, `pieceFor`)
- Changed signatures:
  - `createCarSim(view)`: it keeps the car in `view.box`.
  - `flyStep(state, down, dt, groundAt, box)`: `box` becomes required.
  - `createFlight({car, view})`
  - `beamTarget(point, view)`
  - `createCar(scene, view)`

- [ ] **Step 1: Write the failing test**
  - `viewFromSlice_matchesGlobalGrids`: on the fixture slice, for 500 seeded points, `nearestRoad` and `buildingsNear(x, z, 10)` equal what `buildRoadGrid` and the footprint grid gave before.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement and port the modules. Behaviour must not change. `SLICE` stays exported for the fixture.
- [ ] **Step 4:** Run `node --test tests/poc-zuerich-*.test.mjs`. Expected: all PASS, including `poc-zuerich-bridge-drive`.
- [ ] **Step 5:** Commit `refactor(poc): Zürich car, flight and beam ask a WorldView (#1551)`.

### Task 4: Terrain field, coarse grid and skirts

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-terrain-field.js`
- Modify: `js/zuerich-terrain.js` (add `withSkirts`)
- Test: `tests/poc-zuerich-terrain-field.test.mjs`

**Interfaces:**
- Produces:
  - `createTerrainField(coarse, grid)` with `addTile(id, mmh)`, `removeTile(id)`, `heightAt(x, z)` (detail if loaded, else coarse), `detailAt(x, z) -> number | null`, `hasDetail(x, z)`.
  - `coarseSurface(coarse, box) -> {positions, indices}` (the 20 m vertices inside `box`).
  - `withSkirts(surface, columns, rows, depth) -> {positions, indices}`.
  - `skirtDepth(tileMmh, coarse, box) -> number`: max |4 m − 20 m| along the edges, + 0.5.

- [ ] **Step 1: Write the failing tests**
  - `heightAt_onEdge_sameFromBothTiles`: cut the fixture terrain into two 126-sample tiles sharing the line x = −1124 + 500 (aligned to `hdr.x0`); on 100 edge points, both tiles' `heightAt` are equal and equal to `heightAt(fixture)`.
  - `heightAt_unloaded_fallsBackToCoarse`.
  - `withSkirts_addsDownwardRing`: vertex count = n + 2·(cols + rows), every new vertex at y − depth.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Tile lookup uses `tileOf` from Task 2 when it is available; otherwise inline the same formula and leave a `// Task 2` note for the reviewer to replace.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich terrain field over tiles with a coarse fallback (#1551)`.

### Task 5: The tiler

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-cut.js` (pure), `poc/webgpu-zuerich/tools/tile-world.mjs` (CLI)
- Modify: `js/zuerich-bridges.js` (add `bakePieces`, `bridgesFromPieces`)
- Test: `tests/poc-zuerich-tile-cut.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`TILE`, `tileOf`, `tileBox`), Task 4 (`skirtDepth`), and `levelWaterBodies`, `carveWaterBeds`, `createKeepIndex`, `bridgePieces`, `clipPolyline`, `clipRing`, `buildIndex`, `poseFor`.
- Produces:
  - `cutWorld(world, terrain, gwr, grid) -> { index, coarse: {hdr, data}, global, tiles: Map<id, {json, mmh}>, jump, map }`
  - `bakePieces(pieces, roadsById) -> plain JSON`
  - `bridgesFromPieces(baked, terrainAt) -> same API as createBridges`
  - CLI: `node tools/tile-world.mjs --world W --terrain T --gwr G --out data/`. It writes `index.json`, `coarse.mmh`, `global.json`, `jump.json`, `map.json` and `tiles/i_j.{json,mmh}`.
  - Tile JSON keys: `id, box, content, buildings, roads, bridges, forests, fields, gwr, skirt`.
- `LANDMARKS` in `zuerich-jump.js` gains:
  - buildings: Prime Tower 47122541, Mobimo Tower 55001867, Sihlcity 28566567, Masoala Regenwald 23463043;
  - places (`{name, osm, x, z}`, filled by the tiler from the world's named nodes or areas): Zoo Zürich relation 9344765, Hardbrücke way 377214522, Zürich Altstetten node 3080372105, Stadion Letzigrund way 28733849, Zürichhorn node 7780852122.

  If the world has no named-node lookup, the tiler takes them from a small `--places places.json` that the build step (Task 6) extracts with osmium by id.

- [ ] **Step 1: Write the failing tests.** Run them on the fixture with a test grid of 500 m aligned to the fixture terrain:
  - `cut_everyBuildingOnce`: the sum of tile building counts = 3990 and the ids are unique.
  - `cut_roadLengthPreserved`: total ground road length within 0.5 m of the original.
  - `cut_edgeSamplesShared`: neighbour tiles have identical edge columns and rows.
  - `bakedBridges_sameSurface`: `bridgesFromPieces(bakePieces(p)).surfaceAt` equals `createBridges` on 2000 points along every piece.
  - `cut_waterCarvedBeforeCut`: a tile sample inside the Limmat is ≤ level − 0.4.
  - `cut_refusesMisalignedGrid`: throws when `(grid.x0 − hdr.x0) % hdr.step !== 0`.
  - `cut_missingLandmarkFails`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Water and bridges are resolved on the global data first, then everything is cut. Fail when a bridge piece reaches more than 700 m outside its home tile.
- [ ] **Step 4:** Run the tests. Expected: PASS. Also run the CLI on the fixture into a `mktemp -d` and check that the files exist.
- [ ] **Step 5:** Commit `feat(poc): Zürich tiler cuts a world into 500 m tiles (#1551)`.

### Task 6: Build and commit the Zürich data

**Files:**
- Create: `poc/webgpu-zuerich/data/{index.json, coarse.mmh, global.json, jump.json, map.json, tiles/*}`
- Modify: `poc/webgpu-zuerich/data/meta.json`

- [ ] **Step 1:** On agent-jobs, in a fresh `mktemp -d`, clone over https and check out this branch's pushed state. Then run `python pipeline/osm.py world --lv95 2679000 1243500 2687500 1250000 --origin 47.371939 8.542539 --max-side 9000 --extract <switzerland-latest.osm.pbf> --out build/` and then `python pipeline/gwr_ch.py join …` (per its docstring).
- [ ] **Step 2:** `scp` `build/` back to agent-dev (an own `mktemp -d`). Run the tiler capped: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/tile-world.mjs …`.
- [ ] **Step 3: Verify.**
  - The buildings total is 24,000–27,000 (spec estimate ~25,500).
  - There are 221 tile `.mmh` files of 63,5xx bytes.
  - Every landmark resolved.
  - Record the real sizes (raw/gzip) in the commit body.
- [ ] **Step 4:** Remove the build dirs on agent-jobs and agent-dev.
- [ ] **Step 5:** Commit `feat(poc): Zürich data from Altstetten to the Zoo in 221 tiles (#1551)`.

### Task 7: The tiled world

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tiled-world.js`
- Test: `tests/poc-zuerich-tiled-world.test.mjs` (tiles cut from the fixture with Task 5's `cutWorld`)

**Interfaces:**
- Consumes: Tasks 2, 3, 4, 5.
- Produces: `createTiledWorld({index, coarse, global})`, a WorldView plus:
  - `addTile(id, {json, mmh})`, `removeTile(id)`, `loadedIds()`, `tile(id)`
  - `detailAt(x, z)`
  - `ensureLoaded(x, z, r) -> Promise`, resolved when every tile within r is added
  - `wanted(x, z, r) -> id[]`
  - `onChange(fn)`

- [ ] **Step 1: Write the failing tests**
  - `buildingsNear_findsNeighbourHomedBuilding`: a building whose centroid is in tile A and whose ring reaches 30 m into tile B is found from a point in B when A is loaded.
  - `removeTile_neighbourKeepsEdgeQueries`.
  - `ensureLoaded_resolvesAfterTilesAdded`.
  - `nearestRoad_acrossEdge_matchesSliceView`: 500 seeded points near the tile edges equal `viewFromSlice` on the same data.
  - `bridges_groundAt_matchesSliceView`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep per-tile grids. A query takes the union over tiles whose `content` meets the query box.
- [ ] **Step 4:** Run it plus `poc-zuerich-bridge-drive` driven through `createCarSim(tiledWorld)` (add one case). Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich tiled world behind the WorldView (#1551)`.

### Task 8: Tile meshes: ground, roads, bridges, coarse

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `js/zuerich-material-cache.js`
- Modify: `js/zuerich-ground.js`, `js/zuerich-roads.js`, `js/zuerich-bridge-mesh.js` (build from one tile's data; take materials from the cache)
- Test: `tests/poc-zuerich-tile-mesh.test.mjs` (node; three's core classes import fine without a renderer)

**Interfaces:**
- Produces:
  - `createMaterialCache()` with `get(key, make)` and `all()`.
  - `buildTile(data, view, materials) -> Generator<void, THREE.Group>`. It yields after each stage and after each buildings batch; Task 9 adds the buildings and trees stages.
  - `buildCoarseTile(i, j, coarse, forests, buildingCount, materials) -> THREE.Mesh`
  - `disposeTile(group)`: geometries only.
  - `group.userData = { id, lampSpots, stats: {verts, draws} }`

- [ ] **Step 1: Write the failing tests**
  - `buildTile_terrainVertsEqualTileSamplesPlusSkirt`: (126·126 + skirt).
  - `buildTile_materialsReusedAcrossTiles`: two tiles → `cache.all().length` unchanged after the second.
  - `buildTile_roadRibbonEndsMeetAtEdge`: the last vertex pair of a road cut at the edge equals the neighbour's first pair.
  - `disposeTile_keepsMaterials`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. The water mesh and the streams move to a `buildGlobalWater(global, materials)` in `zuerich-ground.js`.
- [ ] **Step 4:** Run `node --test tests/poc-zuerich-*.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich tile meshes for ground, roads and bridges (#1551)`.

### Task 9: Tile meshes: buildings and trees

**Files:**
- Modify: `js/zuerich-buildings.js`, `js/zuerich-trees.js`, `js/zuerich-tile-mesh.js` (the buildings and trees stages)
- Test: `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Produces:
  - `buildBuildingBatch(buildings, view, {gwr, photos, facadeParams}, materials) -> {meshes, photoWalls, derivedCount, matched}`
  - `buildTreesForTile(forests, box, seed, view, materials) -> THREE.Group`, at most 600 trees
  - `setFacadeMode(mode)` becomes a cache-level switch, `materials.setFacadeMode(mode)`, applied to every tile, including tiles built later.

- [ ] **Step 1: Write the failing tests**
  - `trees_onlyInsideTileBox_atMost600`.
  - `trees_sameSeedSameTrees`.
  - `buildings_batchOf150_yields`: a tile with 400 buildings yields at least 3 times in the buildings stage.
  - `facadeMode_appliesToLaterTiles`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run all node tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich tile meshes for buildings and trees (#1551)`.

### Task 10: Streamer and frame-budget scheduler

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-streamer.js`
- Test: `tests/poc-zuerich-streamer.test.mjs` (fake fetch, fake clock, fake build generators)

**Interfaces:**
- Consumes: Task 2 `planLoads`, Task 7 world.
- Produces: `createStreamer({world, fetchTile, buildTile, disposeTile, scene, coarseMeshes, now, budgetMs = 4, parallel = 4, removePerFrame = 2})` with:
  - `update(focus)`
  - `tick()`: runs build generators until `now() - start ≥ budgetMs`
  - `whenIdle()`
  - `stats()`: `{loaded, queued, building, lastBuildMs, maxBuildMs}`

  A coarse mesh is hidden after its detail group is added and shown before that group is removed.

- [ ] **Step 1: Write the failing tests**
  - `tick_respectsBudget`: generators that each take 1 ms per step stop after 4 steps.
  - `fetch_atMost4InFlight`.
  - `remove_atMost2PerTick`.
  - `coarse_hiddenOnlyWhileDetailShown`.
  - `staleFetch_dropped`: a tile that left the plan before its fetch returned is not built.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich tile streamer with a 4 ms frame budget (#1551)`.

### Task 11: Page integration

**Files:**
- Modify: `js/main.js`, `js/zuerich-debug.js`, `js/zuerich-roads.js` (lamp lights over loaded tiles), `js/zuerich-start.js`, `index.html` (the "Lädt …" label reuses `#spot-label`)
- Test: `tests/test_poc_webgpu_zuerich.py` (SwiftShader, existing). New GPU tests go in Task 15.

**Interfaces:**
- Consumes: Tasks 6–10.
- Produces:
  - `__poc.tiles = { loaded, queued, building, stats() }`
  - `__poc.waitTiles() -> Promise`
  - `__poc.setPose(pose) -> Promise`, which teleports through `ensureLoaded(x, z, 500)`
  - `state().buildings` = loaded count
  - `state().tile` = the focus tile id
  - Focus = `flight.on ? flight.eye : car`. The start waits for 750 m.

- [ ] **Step 1:** Update the existing Python test expectations: `buildings` > 0 instead of 3990, and `__poc.waitTiles()` before the spot checks. Add `test_tiles_hook_reports_loaded_tiles` (≥ 14 tiles at ready).
- [ ] **Step 2:** Run `pytest -q tests/test_poc_webgpu_zuerich.py -k "tiles or spot"` in the foreground. Expected: FAIL.
- [ ] **Step 3:** Implement:
  - load the index, coarse and global data;
  - warm the materials with `renderer.compileAsync`;
  - call `streamer.update` and `tick` in the loop before render;
  - send every teleport (spots 1–4, beam, J, patrol *Hin*) through one `teleport(pose)`;
  - the debug window shows the tile id, loaded/queued counts, build ms and vertices.
- [ ] **Step 4:** Run the same command, then `node --test tests/poc-zuerich-*.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich page streams tiles around the car (#1551)`.

### Task 12: Maps over the whole frame

**Files:**
- Modify: `js/zuerich-map.js`, `js/zuerich-map-math.js`
- Test: `tests/poc-zuerich-map-math.test.mjs`

**Interfaces:**
- `worldToMap(x, z, box, w, h)` and `mapToWorld(px, py, box, w, h)` (non-square).
- `rollingLayer({span: 1200, recentre: 300})` with `needsRecentre(car)`.
- The big map is drawn from lazily fetched `map.json` at 0.25 px/m.

- [ ] **Step 1:** Write the failing tests: `worldToMap_nonSquareFrame` (frame corners → (0, 0) and (2125, 1625)), `rollingLayer_recentresAfter300m`, and round-trip `mapToWorld(worldToMap(p)) ≈ p`.
- [ ] **Step 2:** Run the map-math test. Expected: FAIL.
- [ ] **Step 3:** Implement. Double-click beams through `teleport`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich maps over the whole frame (#1551)`.

### Task 13: Jump directory from `jump.json`

**Files:**
- Modify: `js/zuerich-jump.js`, `js/zuerich-jump-ui.js`, `js/main.js` (lazy fetch on the first J)
- Test: `tests/poc-zuerich-jump.test.mjs`

- [ ] **Step 1:** Write the failing tests against the committed `data/jump.json`:
  - `jump_hasNewLandmarks`: Prime Tower, Sihlcity, Zoo Zürich, Hardbrücke, Zürich Altstetten, Zürichhorn, each with a pose inside the frame;
  - `jump_primeTowerPose_within80mOfBuilding`: building 47122541;
  - `search_altstetten_findsStation`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. `buildIndex` stays for the fixture tests, and the page reads precomputed entries.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich jump directory reaches Altstetten, Prime Tower and the Zoo (#1551)`.

### Task 14: Patrol over tiles

**Files:**
- Modify: `js/zuerich-patrol.js`, `js/zuerich-patrol-route.js` (cap r at 1200), `js/zuerich-patrol-checks.js` (`waterSamples(water, keep, box)` takes the tile box)
- Test: `tests/poc-zuerich-patrol-route.test.mjs`, `tests/poc-zuerich-patrol-checks.test.mjs`

**Interfaces:**
- `scanEntriesForTile(tile, view) -> entries`, added and removed on world `onChange`.
- `patrolParams` clamps `r` to ≤ 1200.
- Checks measure with `view.detailAt`, and skip when it is null.

- [ ] **Step 1:** Write the failing tests: `patrolParams_capsRadius` (`?r=3000` → 1200) and `scanEntries_removedWithTile`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run all node tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(poc): Zürich patrol over loaded tiles (#1551)`.

### Task 15: GPU browser checks, README, CHANGELOG

**Files:**
- Create: `tests/test_poc_zuerich_tiles_gpu.py` (connects over `PW_CDP_ENDPOINT`; skipped when it is unset)
- Modify: `poc/webgpu-zuerich/README.md` (frame, tiles, keys unchanged, `__poc.tiles`, `?r=`), `CHANGELOG.md` (`[Unreleased]`, a timestamped entry for the player)

- [ ] **Step 1: Write the tests** (1920 × 1080, `?warp=` where the autopilot is used):
  - `drive_across_tile_edge_no_step`: set the pose 30 m west of x = −376 (an edge) on a road, drive east 60 m with the autopilot, sample `state().position.y` every frame, and assert no jump > 0.3 m and no stuck finding.
  - `seam_no_gap`: at three edge points (an edge on Limmatquai, one in Altstetten, one on the Zürichberg), read pixels in the Vogelschau with the sky colour as the key, and assert no sky pixels below the horizon line.
  - `fps_limmatquai_holds`: median fps over 10 s after `waitTiles()` ≥ 0.9 × the `main` baseline. Measure the baseline in the same run from a `main` checkout URL, or record it in the test as a constant measured once.
  - `teleport_zoo_then_altstetten`: J → Zoo, then J → Zürich Altstetten. Both end with the car on a road (`nearestRoad.gap < 0`), `y` within 1 m of the ground, and the build max ≤ 25 ms per frame (`stats().maxBuildMs`).
  - `drive_zoo_to_altstetten_streams`: the autopilot drives a straight-line patrol leg for 60 s at warp 6, and `stats().queued` never exceeds 40.
- [ ] **Step 2:** Push the branch. Then run `PW_CDP_ENDPOINT=… pytest -q tests/test_poc_zuerich_tiles_gpu.py` in the foreground (timeout 900000). Expected: PASS. If the fps test fails, report the numbers and apply the first lever from the spec (buildings at 1.0 km) only after the maintainer's answer.
- [ ] **Step 3:** Update the README and the CHANGELOG.
- [ ] **Step 4:** Commit `docs(poc): tiled Zürich PoC in README and changelog (#1551)`.
