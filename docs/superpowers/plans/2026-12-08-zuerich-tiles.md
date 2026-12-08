# Tiled Zürich PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich WebGPU PoC covers LV95 E 2679000–2687500 / N 1243500–1250000 (Altstetten to the Zoo) in 221 streamed 500 m tiles with a far city, no seams and today's fps.

**Architecture:** One pipeline build of the frame; a node tiler cuts it into per-tile JSON + `ZTH1` heights plus global files, reusing the PoC's pure modules. A `WorldView` hides slice (fixture tests) vs. loaded tiles; a streamer loads/unloads/fades tiles with hysteresis and builds meshes in ≤ 4 ms slices per frame.

**Tech Stack:** Buildless three.js 0.187 (`three/webgpu`), ES modules, node `--test`, Python pipeline (pytest), Playwright (GPU browser, `PW_CDP_ENDPOINT`).

**Spec:** `docs/superpowers/specs/2026-12-08-zuerich-tiles-design.md`

## Global Constraints

- **Frame:** LV95 E 2679000–2687500, N 1243500–1250000. **Origin unchanged:** lat 47.371939, lon 8.542539.
- **Tiles:** 500 m in world metres. X0 = −4376, Z0 = −2628, 17 cols × 13 rows. Id `"i_j"`, i west→east, j north→south. Frame box x −4376…4124, z −2628…3872.
- **Terrain:** 4 m, stored as `ZTH1` (uint16 cm, `h = off + v/100`; coordinator's call). Tile `.zth` is 126 × 126 and shares its edge lines with its neighbours. `coarse.zth` is 20 m (426 × 326). Water beds are carved before cutting.
- **View distance (maintainer):** desktop load ≤ 1500 / unload > 1800 m, touch (`pointer: coarse`) 1000/1300; `?r=` sets load (unload = r + 300). Buildings layer: own distance, default = tile distance, fps fallback 1000/1300 on desktop, `?rb=`. Distance = focus (2 s ahead) to nearest point of the tile box.
- **Far city (maintainer):** beyond the buildings layer, every building is a grey box at true height from `far.json`, one `InstancedMesh` per tile.
- **Fade (maintainer):** layers fade in and out over 0.5 s via a dithered discard against a 17 × 13 fade texture read at the `tileCell` vertex attribute. No hard pop-in.
- **Moving data:** #1555 (no `houseDist`, ~31,800 buildings), #1553 (`rail`), swissBUILDINGS3D landmarks (`models`). The tiler passes `rail` and `models` through.
- **Frame budget:** ≤ 4 ms of build per frame, ≤ 2 tile removals per frame, ≤ 4 parallel fetches. The start waits for tiles within 750 m. Teleports wait for tiles within 500 m.
- Trees ≤ 600 per tile (seed: tile id + forest index); buildings in batches of 150.
- Buildings, bridge pieces, `models` whole (homed by centroid / midpoint); ground roads, rail, forests, fields cut at the tile box; water, streams, forest/field rings, facade params global.
- No new npm packages, no bundler, no worker in v1. Materials come from one shared cache, and tiles never create materials.
- Landmark ids from OSM data, resolved by the tiler (fails on a missing id). No hard-coded coordinates.
- Pipeline build only on agent-jobs (`ssh -i ~/.ssh/agent_jobs agent@192.168.1.126`, no GitHub token). Tiler under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Playwright in the foreground only; push before long verifications. "All node tests" = `node --test tests/poc-zuerich-*.test.mjs`.

## Review Focus

1. **Car on a tile edge while a neighbour unloads:** ground and collision unchanged. Tasks 4/7 `heightAt_onEdge_sameFromBothTiles`, `removeTile_neighbourKeepsEdgeQueries`.
2. **Driving back and forth along the load boundary:** no churn. Task 2 `planLoads_oscillatingFocus_noThrash`.
3. **Teleport into an unloaded area:** no fall to coarse ground, no landing in a building. Task 7 `ensureLoaded_resolvesAfterTilesAdded`, Task 15 `teleport_zoo_then_altstetten`.
4. **A large building (Sihlcity) sticking over an edge:** collision still finds it. Task 7 `buildingsNear_findsNeighbourHomedBuilding`.
5. **Flying with the 2 s look-ahead:** the tile under the camera never unloads. Task 2 `planLoads_focusInsideTile_alwaysLoaded`.

---

## Waves

- **Wave 1 (parallel):** Tasks 1, 2, 3, 4.
- **Wave 2:** Task 5 (needs 2, 3, 4).
- **Wave 3 (parallel):** Task 6 (needs 1, 5), Task 7 (needs 2–5).
- **Wave 4 (parallel):** Tasks 8, 9, 10 (need 7).
- **Wave 4b:** Task 16 (needs 8).
- **Wave 5:** Task 11 (needs 6, 8–10, 16).
- **Wave 6 (parallel):** Tasks 12, 13, 14.
- **Wave 7:** Task 15.

---

### Task 1: Pipeline: origin override and bigger frames

**Files:**
- Modify: `pipeline/frame.py` (`snap`, `check`), `pipeline/region.py` (`build_world`, `_world`), `pipeline/osm.py` (`world` subparser, `cmd_world`)
- Test: `pipeline/tests/test_frame.py`, `pipeline/tests/test_world_cli.py`

**Interfaces:**
- Produces: `snap(e0, n0, e1, n1, max_side=MAX_SIDE)`, `check(rect, max_side=MAX_SIDE)`, `build_world(rect, out_dir, *, …, origin=None, max_side=MAX_SIDE)`. The CLI flags are `--origin LAT LON` and `--max-side M`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `test_snap_maxSide_allowsZuerichFrame`: `snap(2679000, 1243500, 2687500, 1250000, max_side=9000)` returns the rect unchanged. Without `max_side` it raises `FrameError` with code `too-big`.
  - `test_world_cli_origin_flag_passedThrough`: monkeypatch `region.build_world` and assert it receives `origin=(47.371939, 8.542539)` and `max_side=9000.0`.
- [ ] **Step 2:** Implement. When `origin` is given, `_world` uses it instead of `frame_mod.origin(rect)`. Nothing changes without the flags.
- [ ] **Step 3:** `cd pipeline && pytest -q tests/test_frame.py tests/test_world_cli.py tests/test_region.py` → PASS; commit `feat(pipeline): origin override and max side for a world frame (#1551)`.

### Task 2: Tile grid maths and the load plan

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-grid.js`
- Test: `tests/poc-zuerich-tile-grid.test.mjs`

**Interfaces:**
- Produces: `TILE = { size: 500, x0: -4376, z0: -2628, cols: 17, rows: 13 }`, `tileId(i, j) -> "i_j"`, `tileOf(x, z, grid = TILE) -> {i, j} | null`, `tileBox(i, j, grid) -> {x0, x1, z0, z1}`, `boxDistance(box, x, z)`, and:
  - `viewDistances(search, isCoarsePointer, fallback = false) -> {load, unload, buildingsLoad, buildingsUnload}`
  - `focusAhead(pos, vel, seconds = 2) -> {x, z}`
  - `planLoads({focus, loaded: Set<id>, pending: Set<id>, load, unload, grid}) -> {add: id[] (nearest first), remove: id[] (farthest first)}`

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `tileOf_frameCorners`: `tileOf(-4376, -2628)` → `{i:0, j:0}`, `tileOf(4123.9, 3871.9)` → `{i:16, j:12}`, `tileOf(4200, 0)` → `null`.
  - `planLoads_limmatquai_42tiles`: focus (225, −75), load 1500 → `add.length === 42`.
  - `planLoads_oscillatingFocus_noThrash`: a tile at distance 1600 is loaded; the focus moves ±250 m and back 20 times; `remove` never contains it while its distance stays ≤ 1800.
  - `planLoads_focusInsideTile_alwaysLoaded`: the tile containing the focus is in `add` (or loaded) for load = 0.
  - `viewDistances`: `''`/false → load 1500/1800, buildings 1500/1800; touch → 1000/1300 for both; fallback → tiles 1500/1800, buildings 1000/1300; `'?r=700'` → 700/1000; `'?rb=900'` → buildings 900/1200.
- [ ] **Step 2:** Implement the pure module (no three, no DOM).
- [ ] **Step 3:** `node --test tests/poc-zuerich-tile-grid.test.mjs` → PASS; commit `feat(poc): Zürich tile grid and load plan (#1551)`.

### Task 3: WorldView interface; car, flight and beam ask it

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-worldview.js`
- Modify: `js/zuerich-carsim.js`, `js/zuerich-driveworld.js`, `js/zuerich-fly.js`, `js/zuerich-flight.js`, `js/zuerich-beam.js`, `js/zuerich-car.js`, `js/main.js` (call sites only)
- Move (`git mv`): `poc/webgpu-zuerich/data/{world.json,terrain.mmh,gwr.json}` → `tests/fixtures/poc-zuerich/`; fix test paths; `main.js` loads from there until Task 11.
- Test: `tests/poc-zuerich-worldview.test.mjs` plus the existing carsim, bridge-drive, fly and beam tests

**Interfaces:**
- Produces: `viewFromSlice(slice, terrain, bridges) -> WorldView` = `{ box, heightAt(x, z), buildingsNear(x, z, r), roadsNear(x, z, r), nearestRoad(x, z) -> {gap, bridge}, waterRingsNear(x, z, r), water, bridges: {surfaceAt, wallsNear, groundAt, pieceFor} }`.
- Changed: `createCarSim(view)` (keeps the car in `view.box`), `flyStep(…, groundAt, box)` (`box` required), `createFlight({car, view})`, `beamTarget(point, view)`, `createCar(scene, view)`.

- [ ] **Step 1: Failing test** (run → FAIL)
  - `viewFromSlice_matchesGlobalGrids`: 500 seeded fixture points; `nearestRoad` and `buildingsNear(x, z, 10)` equal the old global grids.
- [ ] **Step 2:** Implement and port the modules. Behaviour must not change. `SLICE` stays exported for the fixture.
- [ ] **Step 3:** All node tests → PASS, including `poc-zuerich-bridge-drive`; commit `refactor(poc): Zürich car, flight and beam ask a WorldView (#1551)`.

### Task 4: Terrain field, coarse grid and skirts

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-terrain-field.js`, `js/zuerich-zth.js`
- Modify: `js/zuerich-terrain.js` (add `withSkirts`)
- Test: `tests/poc-zuerich-terrain-field.test.mjs`

**Interfaces:**
- Produces:
  - `encodeZth({w, h, step, x0, z0}, Float32Array) -> ArrayBuffer` and `parseZth(buf) -> {hdr, data: Float32Array}`
  - `createTerrainField(coarse, grid)` with `addTile(id, zth)`, `removeTile(id)`, `heightAt(x, z)` (detail if loaded, else coarse), `detailAt(x, z) -> number | null`, `hasDetail(x, z)`.
  - `coarseSurface(coarse, box) -> {positions, indices}` (the 20 m vertices inside `box`).
  - `withSkirts(surface, columns, rows, depth) -> {positions, indices}`.
  - `skirtDepth(tileZth, coarse, box) -> number`: max |4 m − 20 m| along the edges, + 0.5.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `heightAt_onEdge_sameFromBothTiles`: two 126-sample tiles cut from the fixture share an edge line; on 100 edge points both give the same height as the fixture.
  - `heightAt_unloaded_fallsBackToCoarse`.
  - `zth_roundTrip_within5mm` on the fixture terrain, and `zth_refusesBadMagicOrLength`.
  - `withSkirts_addsDownwardRing`: vertex count = n + 2·(cols + rows), every new vertex at y − depth.
- [ ] **Step 2:** Implement (tile lookup via Task 2's `tileOf`).
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich terrain field over tiles with a coarse fallback (#1551)`.

### Task 5: The tiler

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-cut.js` (pure), `poc/webgpu-zuerich/tools/tile-world.mjs` (CLI)
- Modify: `js/zuerich-bridges.js` (add `bakePieces`, `bridgesFromPieces`)
- Test: `tests/poc-zuerich-tile-cut.test.mjs`

**Interfaces:**
- Consumes: Tasks 2 and 4, plus the existing water, bridge, clip and jump functions.
- Produces:
  - `cutWorld(world, terrain, gwr, grid) -> { index, coarse, global, far, tiles: Map<id, {json, zth}>, jump, map }`
  - `bakePieces(pieces, roadsById) -> plain JSON`
  - `bridgesFromPieces(baked, terrainAt) -> same API as createBridges`
  - CLI `node tools/tile-world.mjs --world W --terrain T --gwr G --out data/` writes the files of the spec's data format.
  - Tile JSON keys: `id, box, content, buildings, roads, rail, models, bridges, forests, fields, gwr, skirt`.
  - `far.json`: `{ "i_j": [[cx, cz, w, d, angle, y0, y1], …] }` (0.1 m; `y0` = ground at centroid − 2, `y1` = ground + `drawnHeight` + `ridgeRise`).
- `LANDMARKS` gains buildings Prime Tower 47122541, Mobimo Tower 55001867, Sihlcity 28566567, Masoala 23463043, and places `{name, osm}` Zoo Zürich r9344765, Hardbrücke w377214522, Zürich Altstetten n3080372105, Stadion Letzigrund w28733849, Zürichhorn n7780852122 (positions from the world's named features, else `--places places.json` that Task 6 extracts with osmium).

- [ ] **Step 1: Failing tests** (run → FAIL) on the fixture, 500 m grid aligned to its terrain:
  - `cut_everyBuildingOnce`: the sum of tile building counts = the fixture's count, ids unique.
  - `cut_roadLengthPreserved`: total ground road length within 0.5 m of the original.
  - `cut_edgeSamplesShared`: neighbour tiles have identical edge columns and rows.
  - `bakedBridges_sameSurface`: `bridgesFromPieces(bakePieces(p)).surfaceAt` equals `createBridges` on 2000 points along every piece.
  - `cut_waterCarvedBeforeCut`: a tile sample inside the Limmat is ≤ level − 0.4.
  - `cut_refusesMisalignedGrid`: throws when `(grid.x0 − hdr.x0) % hdr.step !== 0`.
  - `cut_missingLandmarkFails`.
  - `far_oneBoxPerBuilding`: box count per tile = building count, `y1 > y0 + 2`.
  - `cut_railAndModelsPassThrough`: synthetic `rail` and `models` kept, rail cut at the edge.
- [ ] **Step 2:** Implement: water and bridges resolved globally, then cut; fail on a bridge piece > 700 m outside its home tile.
- [ ] **Step 3:** Run → PASS, plus the CLI on the fixture into a `mktemp -d`; commit `feat(poc): Zürich tiler cuts a world into 500 m tiles (#1551)`.

### Task 6: Build and commit the Zürich data

**Files:**
- Create: `poc/webgpu-zuerich/data/{index.json, coarse.zth, global.json, far.json, jump.json, map.json, tiles/*}`
- Modify: `poc/webgpu-zuerich/data/meta.json`

- [ ] **Step 1:** After #1555 (and #1553 if merged) land, on agent-jobs in a fresh `mktemp -d` (https clone of this branch): `python pipeline/osm.py world --lv95 2679000 1243500 2687500 1250000 --origin 47.371939 8.542539 --max-side 9000 --extract <switzerland-latest.osm.pbf> --out build/`, then `python pipeline/gwr_ch.py join …`.
- [ ] **Step 2:** `scp` `build/` to an own `mktemp -d` on agent-dev; run the tiler under the 2 GB cap.
- [ ] **Step 3: Verify.**
  - The buildings total is 30,000–33,500 (31,759 OSM buildings in the frame, all kept after #1555).
  - There are 221 tile `.zth` files of about 31.8 KB each (7.0 MB total).
  - Every landmark resolved.
  - Record the real sizes (raw/gzip) in the commit body.
- [ ] **Step 4:** Remove the build dirs on agent-jobs and agent-dev; commit `feat(poc): Zürich data from Altstetten to the Zoo in 221 tiles (#1551)`.

### Task 7: The tiled world

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tiled-world.js`
- Test: `tests/poc-zuerich-tiled-world.test.mjs` (tiles cut from the fixture with Task 5's `cutWorld`)

**Interfaces:**
- Consumes: Tasks 2, 3, 4, 5.
- Produces: `createTiledWorld({index, coarse, global})`, a WorldView plus `addTile(id, {json, zth})`, `removeTile(id)`, `loadedIds()`, `tile(id)`, `detailAt(x, z)`, `ensureLoaded(x, z, r) -> Promise` (resolves when every tile within r is added), `wanted(x, z, r) -> id[]`, `onChange(fn)`.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `buildingsNear_findsNeighbourHomedBuilding`: a building whose centroid is in tile A and whose ring reaches 30 m into tile B is found from a point in B when A is loaded.
  - `removeTile_neighbourKeepsEdgeQueries`.
  - `ensureLoaded_resolvesAfterTilesAdded`.
  - `nearestRoad_acrossEdge_matchesSliceView`: 500 seeded points near the tile edges equal `viewFromSlice` on the same data.
  - `bridges_groundAt_matchesSliceView`.
- [ ] **Step 2:** Implement. Keep per-tile grids. A query takes the union over tiles whose `content` meets the query box.
- [ ] **Step 3:** Run it plus `poc-zuerich-bridge-drive` driven through `createCarSim(tiledWorld)` (add one case). → PASS; commit `feat(poc): Zürich tiled world behind the WorldView (#1551)`.

### Task 8: Tile meshes: ground, roads, bridges, coarse

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `js/zuerich-material-cache.js`
- Modify: `js/zuerich-ground.js`, `js/zuerich-roads.js`, `js/zuerich-bridge-mesh.js` (build from one tile's data; take materials from the cache)
- Test: `tests/poc-zuerich-tile-mesh.test.mjs` (node; three's core classes import fine without a renderer)

**Interfaces:**
- Produces:
  - `createMaterialCache()` with `get(key, make)` and `all()`.
  - `buildTile(data, view, materials) -> Generator<void, THREE.Group>`. It yields after each stage; Task 9 adds the trees stage.
  - `buildCoarseTile(i, j, coarse, forests, buildingCount, materials) -> THREE.Mesh`
  - `disposeTile(group)`: geometries only.
  - `group.userData = { id, lampSpots, stats: {verts, draws} }`. Every geometry gets a constant `tileCell` attribute (`j * 17 + i`). Rail uses #1553's builder when that module exists.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `buildTile_terrainVertsEqualTileSamplesPlusSkirt`: (126·126 + skirt).
  - `buildTile_materialsReusedAcrossTiles`: two tiles → `cache.all().length` unchanged after the second.
  - `buildTile_roadRibbonEndsMeetAtEdge`: the last vertex pair of a road cut at the edge equals the neighbour's first pair.
  - `disposeTile_keepsMaterials`.
- [ ] **Step 2:** Implement. The water mesh and the streams move to a `buildGlobalWater(global, materials)` in `zuerich-ground.js`.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich tile meshes for ground, roads and bridges (#1551)`.

### Task 9: Tile meshes: buildings and trees

**Files:**
- Modify: `js/zuerich-buildings.js`, `js/zuerich-trees.js`, `js/zuerich-tile-mesh.js` (the buildings and trees stages)
- Test: `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Produces:
  - `buildTileBuildings(data, view, {gwr, photos, facadeParams}, materials) -> Generator<void, THREE.Group>`: the tile's **buildings layer**, its own group (Task 10 adds and removes it by the buildings distance), in batches of 150, with `models` through the landmark loader when present.
  - `buildTreesForTile(forests, box, seed, view, materials) -> THREE.Group`, at most 600 trees
  - `setFacadeMode(mode)` becomes a cache-level switch, `materials.setFacadeMode(mode)`, applied to every tile, including tiles built later.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `trees_onlyInsideTileBox_atMost600`.
  - `trees_sameSeedSameTrees`.
  - `buildings_batchOf150_yields`: a tile with 400 buildings yields at least 3 times.
  - `facadeMode_appliesToLaterTiles`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich tile meshes for buildings and trees (#1551)`.

### Task 10: Streamer and frame-budget scheduler

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-streamer.js`
- Test: `tests/poc-zuerich-streamer.test.mjs` (fake fetch, fake clock, fake build generators)

**Interfaces:**
- Consumes: Task 2 `planLoads`, Task 7 world.
- Produces: `createStreamer({world, fetchTile, buildTile, buildTileBuildings, disposeTile, scene, coarseMeshes, farCity, fade, now, budgetMs = 4, parallel = 4, removePerFrame = 2})` with `update(focus)`, `tick()` (runs build generators until `now() - start ≥ budgetMs`), `whenIdle()`, `stats() -> {loaded, queued, building, lastBuildMs, maxBuildMs}`.

  Two layers per tile (detail, buildings), each with its own distances. A layer fades in 0.5 s after building and out 0.5 s before removal (Task 16 `fade.set`). Coarse hidden once detail fade = 1, shown before fade-out. A tile's far city shows while its buildings fade < 1.

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `tick_respectsBudget`: generators that each take 1 ms per step stop after 4 steps.
  - `fetch_atMost4InFlight`.
  - `remove_atMost2PerTick`.
  - `coarse_hiddenOnlyWhileDetailShown`.
  - `staleFetch_dropped`: a tile that left the plan before its fetch returned is not built.
  - `fade_rampsOver500ms`: the fade values after 0.25 s and 0.5 s of ticks are 0.5 ± 0.05 and 1.
  - `remove_onlyAfterFadeOut`.
  - `buildingsLayer_followsOwnDistance`: with fallback distances, a tile at 1200 m has detail but no buildings layer.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich tile streamer with a 4 ms frame budget (#1551)`.

### Task 11: Page integration

**Files:**
- Modify: `js/main.js`, `js/zuerich-debug.js`, `js/zuerich-roads.js` (lamp lights over loaded tiles), `js/zuerich-start.js`, `index.html` (the "Lädt …" label reuses `#spot-label`)
- Test: `tests/test_poc_webgpu_zuerich.py` (SwiftShader, existing). New GPU tests go in Task 15.

**Interfaces:**
- Consumes: Tasks 6–10.
- Produces: `__poc.tiles = { loaded, queued, building, fade(id), stats() }` (`stats().farInstances`), `__poc.waitTiles() -> Promise`, `__poc.setPose(pose) -> Promise` (teleports through `ensureLoaded(x, z, 500)`), `state().buildings` = loaded count, `state().tile` = focus tile id. Focus = `flight.on ? flight.eye : car`; the start waits for 750 m.

- [ ] **Step 1:** Existing Python tests: `buildings` > 0 instead of a fixed count, `__poc.waitTiles()` before spot checks; add `test_tiles_hook_reports_loaded_tiles` (≥ 14 at ready).
- [ ] **Step 2:** Implement: load index/coarse/global/far; build the far city; `renderer.compileAsync` warm-up; `streamer.update` + `tick` before render; all teleports (spots, beam, J, patrol *Hin*) through one `teleport(pose)`; debug shows tile id, loaded/queued, build ms, vertices.
- [ ] **Step 3:** `pytest -q tests/test_poc_webgpu_zuerich.py -k "tiles or spot"` (foreground), then all node tests → PASS; commit `feat(poc): Zürich page streams tiles around the car (#1551)`.

### Task 12: Maps over the whole frame

**Files:**
- Modify: `js/zuerich-map.js`, `js/zuerich-map-math.js`
- Test: `tests/poc-zuerich-map-math.test.mjs`

**Interfaces:**
- `worldToMap(x, z, box, w, h)` and `mapToWorld(px, py, box, w, h)` (non-square).
- `rollingLayer({span: 1200, recentre: 300})` with `needsRecentre(car)`.
- The big map is drawn from lazily fetched `map.json` at 0.25 px/m.

- [ ] **Step 1:** Failing tests (run → FAIL): `worldToMap_nonSquareFrame` (frame corners → (0, 0) and (2125, 1625)), `rollingLayer_recentresAfter300m`, and round-trip `mapToWorld(worldToMap(p)) ≈ p`.
- [ ] **Step 2:** Implement. Double-click beams through `teleport`.
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich maps over the whole frame (#1551)`.

### Task 13: Jump directory from `jump.json`

**Files:**
- Modify: `js/zuerich-jump.js`, `js/zuerich-jump-ui.js`, `js/main.js` (lazy fetch on the first J)
- Test: `tests/poc-zuerich-jump.test.mjs`

- [ ] **Step 1:** Failing tests (run → FAIL) against the committed `data/jump.json`:
  - `jump_hasNewLandmarks`: Prime Tower, Sihlcity, Zoo Zürich, Hardbrücke, Zürich Altstetten, Zürichhorn, each with a pose inside the frame;
  - `jump_primeTowerPose_within80mOfBuilding`: building 47122541;
  - `search_altstetten_findsStation`.
- [ ] **Step 2:** Implement. `buildIndex` stays for the fixture tests, and the page reads precomputed entries.
- [ ] **Step 3:** Run → PASS; commit `feat(poc): Zürich jump directory reaches Altstetten, Prime Tower and the Zoo (#1551)`.

### Task 14: Patrol over tiles

**Files:**
- Modify: `js/zuerich-patrol.js`, `js/zuerich-patrol-route.js` (cap r at 1200), `js/zuerich-patrol-checks.js` (`waterSamples(water, keep, box)` takes the tile box)
- Test: `tests/poc-zuerich-patrol-route.test.mjs`, `tests/poc-zuerich-patrol-checks.test.mjs`

**Interfaces:**
- `scanEntriesForTile(tile, view) -> entries`, added and removed on world `onChange`.
- `patrolParams` clamps `r` to ≤ 1200.
- Checks measure with `view.detailAt`, and skip when it is null.

- [ ] **Step 1:** Failing tests (run → FAIL): `patrolParams_capsRadius` (`?r=3000` → 1200) and `scanEntries_removedWithTile`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich patrol over loaded tiles (#1551)`.

### Task 15: GPU browser checks, README, CHANGELOG

**Files:**
- Create: `tests/test_poc_zuerich_tiles_gpu.py` (connects over `PW_CDP_ENDPOINT`; skipped when it is unset)
- Modify: `poc/webgpu-zuerich/README.md` (frame, tiles, far city, `__poc.tiles`, `?r=`, `?rb=`), `CHANGELOG.md` (`[Unreleased]`, timestamped player entry)

- [ ] **Step 1: Write the tests** (1920 × 1080, `?warp=` where the autopilot is used):
  - `drive_across_tile_edge_no_step`: from 30 m west of the edge x = −376 on a road, the autopilot drives 60 m east; `state().position.y` never jumps > 0.3 m, no stuck finding.
  - `seam_no_gap`: in the Vogelschau over edges on Limmatquai, in Altstetten and on the Zürichberg, no sky-coloured pixels below the horizon.
  - `fps_limmatquai_holds`: median fps over 10 s after `waitTiles()` ≥ 0.9 × the `main` baseline after #1555 (measured once and recorded as a constant).
  - `teleport_zoo_then_altstetten`: J → Zoo, then J → Zürich Altstetten: car on a road (`gap < 0`), `y` within 1 m of the ground, `stats().maxBuildMs` ≤ 25.
  - `no_pop_in`: after a teleport, sample `__poc.tiles.fade(id)` for a new tile every frame; it takes ≥ 0.4 s from 0 to 1.
  - `far_city_from_air`: flying 300 m over Limmatquai, `stats().farInstances` > 20,000 and every tile shows buildings or far city.
  - `fallback_buildings_1km`: `?rb=1000`; print its median fps next to the default run's.
  - `drive_zoo_to_altstetten_streams`: the autopilot drives a straight-line patrol leg for 60 s at warp 6, and `stats().queued` never exceeds 40.
- [ ] **Step 2:** Push, then `PW_CDP_ENDPOINT=… pytest -q tests/test_poc_zuerich_tiles_gpu.py` in the foreground (timeout 900000) → PASS. If fps fails: set the decided fallback (`viewDistances(…, fallback = true)`), rerun, report both numbers.
- [ ] **Step 3:** Update the README and the CHANGELOG.
- [ ] **Step 4:** Commit `docs(poc): tiled Zürich PoC in README and changelog (#1551)`.

### Task 16: Far city and fade-in

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-far-city.js`, `js/zuerich-tile-fade.js`
- Modify: `js/zuerich-material-cache.js` (every tile material gets the fade node), `js/zuerich-materials.js`
- Test: `tests/poc-zuerich-far-city.test.mjs`, `tests/poc-zuerich-tile-fade.test.mjs`

**Interfaces:**
- Consumes: Task 5 `far.json`, Task 8 `createMaterialCache`, `tileCell`.
- Produces:
  - `buildFarCity(far, grid, material) -> Map<id, THREE.InstancedMesh>`: a unit box with top and four sides (20 vertices), one instance per box, `tileCell` as an instanced attribute, `castShadow = false`.
  - `createTileFade(grid)`: `set(id, 'detail' | 'buildings', v)`, `get`, `texture` (17 × 13, R detail, G buildings), `node(layer)` (TSL: discard when the value at `tileCell` < the fragment's 4 × 4 Bayer threshold), `farNode()` (with `1 − buildings`).

- [ ] **Step 1: Failing tests** (run → FAIL)
  - `farCity_instancePerBox`: on the Task 5 fixture output, the instances of a tile equal its box count; instance 0's matrix puts the box top at `y1` and its footprint at `w × d`, rotated by `angle`.
  - `tileFade_setGet_texture`: `set('3_4', 'buildings', 0.5)` writes 0.5 into texel (3, 4) G.
  - `bayer4_thresholds`: the 16 thresholds are distinct, in (0, 1), and their mean is 0.5.
- [ ] **Step 2:** Implement. The far material is one grey `MeshStandardNodeMaterial` with the scene's aerial fog. The fade and the far city never create per-tile materials.
- [ ] **Step 3:** All node tests → PASS; commit `feat(poc): Zürich far city and tile fade-in (#1551)`.
