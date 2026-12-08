# Tiled Zürich PoC: Altstetten to the Zoo (#1551)

## Why

The maintainer wants Hardbrücke, Prime Tower, Altstetten, Sihlcity, both lake shores and the Zoo in the Zürich WebGPU PoC
(`poc/webgpu-zuerich/`). Today it is one 2.25 × 2.25 km slice (LV95 E 2682250–2684500, N 1246250–1248500), built and drawn
whole. The new frame is about 10× that area. Built the same way, it would mean about 25k buildings and a 3.5 M vertex terrain
mesh, and that would not hold today's 37–60 fps.

## Decided by the maintainer (2026-12-08)

- **Tiles with a view distance.** One continuous area in ~500 m tiles. Only tiles within ~1.5 km of the car (or of the
  flying camera) are built and drawn. Beyond that, a coarse terrain.
- **Seamless.** You can drive from the Zoo to Altstetten without a loading screen or a visible edge.
- **fps must hold** (today ~37–60 fps).

## Goals

- The frame is **LV95 E 2679000–2687500, N 1243500–1250000** (8.5 × 6.5 km, 55.25 km²). That is the issue's frame, with the
  east edge moved 300 m out to a whole tile.
- 221 tiles of 500 m, all from one pipeline build. Tiles load and unload around the focus with hysteresis and a per-frame
  time budget.
- Driving across tile edges has no gaps, no steps and no hitches.
- Patrol, jump directory (J), maps (minimap, M, Tab), beam, debug window and flight all work over the whole frame.
- The fps at today's comparison spots (Limmatquai chase view) stays within 10 % of today's on the GPU browser.

## Non-goals

- No change to the main game (`game.js`, `world.js`): it does not stream. It builds one world (frame ≤ 4 km) and draws a
  coarse horizon backdrop (`backdrop.js`, Copernicus 250 m), so there is nothing to reuse except that idea.
- No rail tracks, no traffic, no new facade photos (the Limmatquai photos stay).
- No far-field buildings past the view distance in v1 (see open questions).
- No Web Worker build in v1. The build is time-sliced on the main thread (see risks).

## Measured numbers (2026-12-08)

Counted from the 2026-12-07 `switzerland-latest.osm.pbf` on agent-jobs (`osmium extract -s simple` of the frame plus 1 km,
building centroids in LV95):

| Quantity | Today's slice | New frame |
|---|---|---|
| OSM buildings (centroid inside) | 4,964 | 31,759 |
| World buildings (pipeline keeps 80 %: 3990/4964) | 3,990 | **~25,500** |
| OSM highway ways (complete_ways) | 9,940 | 44,513 → **~10,500** world roads |
| Terrain samples at 4 m | 581 × 581 = 338k | 2126 × 1626 = **3.46 M** (13.8 MB float32) |
| `world.json` keys the PoC uses (roads, buildings, water, streams, forests, fields) | 2.2 MB raw | ~12.5 MB raw (~3.3 MB gzip) |

Buildings per tile: median 159, p90 335, max 509. The view distance R decides the load:

| R around the focus | Tiles at Limmatquai | OSM buildings there | Worst case in the frame |
|---|---|---|---|
| 750 m | 14 | 3,564 | 3,950 |
| 1,000 m | 23 | 5,664 | 6,166 |
| **1,500 m** | **42** | **9,937 (~8,000 drawn, 2.0× today)** | 11,979 (45 tiles) |

Altstetten: 17 tiles, ~2,757 buildings at 1.5 km. The Zoo: 35 tiles, ~2,091 buildings.

Landmarks, from OSM (name and address; LV95 from the WGS84 centroid; world x = E − 2683375.01, z = 1247375.00 − N):

| Landmark | OSM | Address | LV95 E / N | World x / z |
|---|---|---|---|---|
| Prime Tower | way 47122541 (building=commercial, height 126) | Hardstrasse 201 | 2681444 / 1248921 | −1931 / −1546 |
| Mobimo Tower | way 55001867 (height 81) | Turbinenstrasse 18 | 2681221 / 1249147 | −2154 / −1772 |
| Hardbrücke (bridge outline) | way 377214522 (man_made=bridge) | – | 2681598 / 1249085 | −1777 / −1710 |
| Bahnhof Hardbrücke (stop) | node 386587567 | – | 2681410 / 1248789 | −1965 / −1414 |
| Sihlcity | way 28566567 (building=retail) | Kalanderplatz 1 | 2681930 / 1245749 | −1445 / 1626 |
| Zürich Altstetten (station) | node 3080372105 | – | 2679328 / 1249474 | −4047 / −2099 |
| Stadion Letzigrund | way 28733849 (leisure=stadium) | – | 2680418 / 1248536 | −2957 / −1161 |
| Zoo Zürich | relation 9344765 (tourism=zoo) | – | 2685892 / 1248943 | 2517 / −1568 |
| Masoala Regenwald | way 23463043 (greenhouse) | Rolf-Balsiger-Strasse 18 | 2686072 / 1248827 | 2697 / −1452 |
| Zürichhorn | node 7780852122 (swimming_area) | – | 2683986 / 1245361 | 611 / 2014 |
| Strandbad Mythenquai | way 27841237 | Mythenquai 95 | 2682871 / 1245363 | −504 / 2012 |
| Rote Fabrik | way 604908903 (arts_centre) | Seestrasse 395 | 2682959 / 1244197 | −416 / 3178 |

They agree with the swisstopo reference points in the issue comment (Zoo 2685869/1249005, Altstetten 2679256/1249450,
Sihlcity 2681865/1245801, Zürichhorn 2684082/1245294). The tiler resolves them again by id at build time and fails if one is
missing. It never uses these numbers as constants.

## Coordinates

- **The origin stays today's:** lat 47.371939, lon 8.542539 (LV95 2683375.0097 / 1247374.9992). Spots, the patrol's default
  centre, the debug output and every old test case keep their coordinates. The pipeline gets an origin override for this.
- **Tiles are laid in world metres, on the 4 m terrain grid:** tile (i, j) covers x ∈ [X0 + 500 i, X0 + 500 (i + 1)] and
  z ∈ [Z0 + 500 j, Z0 + 500 (j + 1)], with X0 = −4376 and Z0 = −2628 (multiples of 4, so every tile edge is a grid line).
  i runs 0–16 west to east, j runs 0–12 north to south (z grows south). The edges sit about 1 m off the LV95 500 m lines,
  which does not matter. The id is `"i_j"`.
- **The frame box** in world metres is x −4376…4124, z −2628…3872. The car and the flight are kept inside it, like
  `keepInBox(P, SLICE)` today.
- `base` (the height datum) comes out of the new build and is written to `index.json`.

## Data format (`poc/webgpu-zuerich/data/`)

Global, loaded at start (small):

- `index.json`: `{ version, origin, base, frame: {x0,x1,z0,z1}, tile: {size: 500, x0: -4376, z0: -2628, cols: 17, rows: 13},
  step: 4, tiles: { "i_j": { bytes, buildings, roads, content: {x0,x1,z0,z1} } }, sources, license }`. `content` is the union
  of the tile's own box and the bounding boxes of everything homed in it (a building can stick out of its tile).
- `coarse.mmh`: MMH1 terrain at **20 m** over the frame (426 × 326 = 139k samples, 555 KB), every fifth 4 m sample, with the
  water beds already carved.
- `global.json`: the water bodies (outlines with one level per named water, already through `levelWaterBodies`), the
  streams, the forest and field rings, and the Limmatquai facade params. These are few and they cross many tiles, so they
  stay whole. The water surface is one global mesh and the water collision uses whole outlines, so the lake and the Limmat
  have no tile seams at all.

Per tile, loaded on demand (`tiles/i_j.json`, `tiles/i_j.mmh`):

- `i_j.mmh`: MMH1, 126 × 126 samples (63.5 KB) from the carved 4 m grid, including both edge lines. Neighbours share their
  edge samples exactly.
- `i_j.json`:
  - **buildings**: whole, homed by ring centroid, with their GWR entry inlined (`gwr` subset keyed by id, so
    `facadeLookup(gwr, id)` stays unchanged).
  - **roads**: ground roads cut at the tile box with `clipPolyline`. They keep `origId`, so the patrol can still count a
    road once.
  - **bridges**: bridge pieces resolved globally (see the pipeline), whole, homed by midpoint, with their final profile
    `prof`, `runs`, parapet `walls`, pier stations and `foot`. A piece more than 700 m outside its home tile fails the
    tiler.
  - **forests** and **fields**: cut to the tile box. They are used for vertex colours and the tree scatter.

Lazy, on first use:

- `jump.json` (first J): every directory entry with its pose precomputed.
- `map.json` (first M or Tab): roads as rounded polylines and buildings as their `rect` (cx, cz, w, d, angle) for the big map.

Sizes: about 12.5 MB raw JSON over all tiles (dense tiles ~110 KB raw, ~28 KB gzip), plus 14 MB of terrain tiles. The host
probably serves `.mmh` uncompressed. Start (750 m ring, 14 tiles): ~0.9 MB terrain plus ~1.5 MB JSON. Full 1.5 km ring:
~2.7 MB terrain plus ~4 MB JSON. Quantising the terrain to uint16 cm would halve it. That is noted as a later step, not part
of v1.

`data/world.json`, `data/terrain.mmh` and `data/gwr.json` leave the page. They move to `tests/fixtures/poc-zuerich/`, so the
node tests that pin real cases (bridge drive, patrol checks, water, terrain) keep working unchanged on today's slice.

## Pipeline change

1. **`pipeline/frame.py` / `region.py` / `osm.py world`:**
   - `snap()` and `check()` take `max_side` (default stays 4000).
   - `region.build_world()` takes `origin` (lat, lon) and `max_side`.
   - The CLI gets `--origin LAT LON --max-side M`. Today's behaviour is unchanged without the flags.
   - The build runs **on agent-jobs** (16 GB). Cutting the country extract peaks at about 1.9 GB. swissSURFACE3D for the
     frame is about 72 km tiles × ~12.5 MB ≈ 900 MB, under the 2 GB tile-cache cap. Then `gwr_ch.py join` runs over the new
     world.
   - The outputs (`world.json` ~15 MB, `terrain.mmh` ~14 MB, `meta.json`, `gwr.json`) are build inputs. They are not
     committed.
2. **`poc/webgpu-zuerich/tools/tile-world.mjs` (new, node).** It cuts the build into the format above. It imports the PoC's
   own pure modules, so the build-time results are byte-for-byte what the page would compute:
   - `levelWaterBodies` + `carveWaterBeds` on the global 4 m grid, then cut the grid into tile `.mmh` files and the 20 m
     `coarse.mmh`;
   - `bridgePieces` + `parapetWalls` + `markCrossings` over **all** roads with the global terrain;
   - `clipPolyline` / `clipRing` for roads, forests and fields;
   - `buildIndex` + `poseFor` for `jump.json`.

   It runs in under 2 GB, capped: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node …`. It checks that
   the terrain grid is aligned with X0/Z0 and refuses otherwise.

## Runtime

### WorldView: one interface over a slice or tiles

Today every module gets `slice` (global arrays) and `terrain` and builds its own global grid. They will all ask a
**WorldView** instead (`js/zuerich-worldview.js`):

- `box`
- `heightAt(x, z)`
- `buildingsNear(x, z, r)`
- `roadsNear(x, z, r)`
- `nearestRoad(x, z)` → `{gap, bridge}`
- `waterRingsNear(x, z, r)`
- `water`
- `bridges` (`surfaceAt`, `wallsNear`, `groundAt`, `pieceFor`)

Two implementations:

- `viewFromSlice(slice, terrain)`: today's behaviour, for the fixture tests.
- `createTiledWorld(index, coarse, global)` (`js/zuerich-tiled-world.js`), with `addTile(data)` and `removeTile(id)`. Each
  tile keeps its own grids (footprints, road segments, deck segments, walls). A query takes the union over the loaded tiles
  whose `content` box meets the query box, at most a handful.
  - `heightAt` uses the tile's `.mmh` when it is loaded and `coarse.mmh` otherwise.
  - `detailAt(x, z)` returns null outside loaded tiles; the patrol uses it.

### Tile meshes

`buildTile(data, view, materials)` (`js/zuerich-tile-mesh.js`) is a generator that yields between stages and returns a
`THREE.Group`. The stages:

1. terrain (the `terrainSurface` of the tile box, vertex colours from forests, fields and pavement, skirts);
2. roads and lamp posts;
3. bridge structures;
4. buildings, in batches of 150;
5. trees (scatter seeded by tile id and forest index, 600 per tile at most).

Materials come from one **shared cache** keyed like today's batches (`era/category`, `derived`, the roofs, the road, the
terrain), so a new tile never compiles a shader. At start, `renderer.compileAsync` warms all 19 era/category materials plus
the others. `disposeTile(group)` frees the geometries only.

### Coarse far terrain

Every tile also has a **coarse mesh**: 26 × 26 vertices from `coarse.mmh` with skirts. All 221 are built at start (149k
vertices in total). A tile's coarse mesh is hidden while its detail group is in the scene, and shown again before the
detail is removed. Coarse vertex colours: forest from the global forest rings, grass elsewhere, and a grey tint scaled by
the tile's building count, so the far city reads as built-up. Water is the global water mesh, which is always drawn.

### Seams

| What | Across a tile edge |
|---|---|
| Terrain, detail and detail | Watertight. Both tiles hold the same edge samples, and `heightAt` gives the same value from either side. |
| Terrain, detail and coarse | T-junctions on the 20 m edge. The tiler writes the skirt depth per tile (max difference along its edges between the 4 m and the 20 m surface, + 0.5 m), and every tile has skirts that deep. |
| Ground roads | Cut exactly on the edge. Both ribbon ends share the edge point and its `heightAt`. A ribbon vertex every 2 m stays. |
| Bridges | Not cut. A piece is whole in its home tile, with its profile resolved globally, so seating and parapet openings do not depend on what is loaded. |
| Water | Global (surface, levels, collision, `waterLevelAt`). The beds are carved before the cut. |
| Buildings | Whole in their home tile. The tile's `content` box makes the collision query find one that sticks out. |
| Forests, fields | Cut per tile. A tree is scattered only inside its tile box, so no tree appears twice. |

### Load and unload around the focus

- **Focus:** the car, or the flight eye while flying. It is projected 2 s ahead along the velocity, so tiles ahead come
  first.
- **Distance:** a tile's distance is from the focus to the nearest point of its box. **Load at ≤ 1500 m, unload at > 1800 m**
  (300 m hysteresis), so a car that drives back and forth along a boundary does not thrash.
- **Queue:** sorted by distance. Fetch up to 4 tiles in parallel and parse them off the hot path (`response.json()`,
  `arrayBuffer`).
- **Frame budget:** a scheduler runs the build generators for at most **4 ms per frame**, one tile's stage at a time, and
  removes at most 2 tiles per frame. The fps HUD stays honest because the budget is measured with `performance.now()`.
- **Start:** the loading overlay waits for every tile within 750 m of the start pose (14 tiles at Limmatquai). The rest of
  the 1.5 km ring streams in after the first frame.
- **Teleports** (spots 1–4, beam, J, patrol *Hin*, `__poc.setPose`) call `world.ensureLoaded(x, z, 500)`. Until the tiles
  are built, the car is frozen at the target, the camera is there, and the label says "Lädt …". `setPose` then reads the
  real ground. `__poc.setPose` returns a promise.
- **Speed check:** the car at 200 km/h needs 5.4 s for 300 m. A 500 m tile costs, at the frame budget, about 0.2–0.5 s of
  frames, so the ring stays ahead. The Playwright run measures the real figure.

### What stays global

Water (surface, levels, collision), streams, forest and field rings, the facade params and photos, the coarse terrain, the
index, the jump directory and the big map. Everything else (buildings, ground roads, bridges, lamps, trees, detail terrain)
is per tile.

### Modules that change

| Module | Today | Tiled |
|---|---|---|
| `main.js` | loads world.json, builds everything once | loads index/coarse/global, creates the tiled world and the streamer, runs the scheduler in the loop |
| `zuerich-slice.js` (`SLICE`) | the slice box | stays for the fixture tests; the page uses `index.frame` |
| `zuerich-ground.js`, `-roads.js`, `-bridge-mesh.js`, `-buildings.js`, `-trees.js` | build over the whole slice | build one tile's data with shared materials |
| `zuerich-water.js` | levels and carves at runtime | the same functions, run by the tiler. The page uses `waterLevelAt` on global water. |
| `zuerich-bridges.js` | `createBridges(roads, terrain)` | plus `bridgesFromPieces(pieces, terrainAt)` for baked pieces |
| `zuerich-carsim.js`, `-driveworld.js` | global grids, `keepInBox(P, SLICE)` | ask the WorldView, keep in `view.box` |
| `zuerich-fly.js` / `-flight.js` | `SLICE` and `heightAt(terrain)` | `view.box` and `view.heightAt` (coarse when unloaded) |
| `zuerich-map.js`, `-map-math.js` | one 1 px/m square layer of the slice | rolling 1200 × 1200 px minimap layer from loaded tiles, re-centred when the car is 300 m off its centre; big map at 0.25 px/m (2125 × 1625) from `map.json`; the maths takes a non-square box |
| `zuerich-beam.js`, `-jump.js`, `-start.js` | snap and pose on the slice's roads | beam snaps on `map.json` roads, then on loaded roads after `ensureLoaded`; J reads `jump.json` poses |
| `zuerich-patrol*.js` | scan entries for the whole slice, built once | entries added and removed per tile; route from the loaded roads; r capped at 1200 m |
| `zuerich-debug.js` | nearest building in the slice | nearest building among loaded tiles; adds tile id, loaded/queued counts, build ms per frame, vertices |
| `zuerich-roads.js` lamp lights | 16 nearest of all lamp spots | 16 nearest among loaded tiles |

### Patrol, jump, maps, debug across tiles

- **Patrol.** The route needs the roads within r + 200 m of the centre. At start the car is at the centre, so the 1.5 km ring
  covers it while r ≤ 1200 m. During the run the checks only look within 60 m of the car, which is always loaded.
  `patrol_shots.py` is unchanged.
- **Jump.** `LANDMARKS` grows with the new ones above. Buildings are found by OSM id. Places that are not buildings (the Zoo,
  Hardbrücke, Altstetten station, Zürichhorn) use their OSM point and snap to the nearest drivable road in the tiler. The
  tiler fails on a missing id.
- **Maps.** The minimap only shows 400 m, which is inside the loaded ring. The big map shows the whole frame from `map.json`,
  painted once on first open, and double-click beams through `ensureLoaded`.
- **Debug, `__poc`.**
  - `__poc.tiles` gives `{ loaded: [ids], queued, building, stats(): { tiles, buildings, terrainVerts, drawCalls,
    lastBuildMs } }`.
  - `state().buildings` becomes the count of loaded buildings.
  - `__poc.waitTiles()` resolves when the queue is empty.

## Budgets

| Item | Today | Tiled at Limmatquai (R 1.5 km, 42 tiles) |
|---|---|---|
| Buildings drawn | 3,990 | ~8,000 (2.0×), about half culled by the per-tile frustum |
| Terrain vertices | ~340k | 42 × 15,876 = 667k detail + ~120k coarse (outside the ring) |
| Draw calls (main pass) | ~30 merged meshes | per tile ~22 (median 11 wall groups, max 17, + derived + 2 roofs + terrain + road + 2 lamps + 3 bridge + 2 trees) → ~920, ~450 after culling |
| GPU memory (estimate) | ~40 MB | ~100 MB |
| Main-thread build | all at load | ≤ 4 ms per frame |
| fps target | 37–60 | the same spots within 10 % (GPU browser, 1920 × 1080) |

Tiling also helps the shadow pass. Today a building group is one mesh over the whole slice, so a cascade that touches it
draws all of it. Per tile, the cascades only draw the tiles inside them.

**Mobile.** `?r=` overrides the view distance. Touch devices (`pointer: coarse`) default to **1000 m** (23 tiles, ~4,500
buildings, about today's load) with unload at 1300 m. Everything else is the same.

## Risks

- **Draw calls.** ~450 draws after culling, against ~30 today. If the fps target fails, the first lever is R for buildings
  only (terrain and roads stay at 1.5 km, buildings at 1.0 km). The second is merging each tile's wall groups into one mesh
  with era/category as a vertex attribute. The third is 2 × 2 tile blocks.
- **Build hitches.** A dense tile (509 buildings) may take more than one 4 ms slice per stage. The generator yields inside
  the stages (batches of 150 buildings). If frames still spike above 25 ms, the geometry builds move into a module worker.
  three's import map does not reach workers in every browser, so the worker would have to import three by URL.
- **Pop-in from the air.** Tiles appear at 1.5 km, where the aerial fog (density 0.00054–0.00108) is ~45–70 %. It shows when
  flying. A dither fade-in is the fix if the maintainer minds.
- **Bridge pieces longer than the ring lead.** The tiler fails on one, and the fix would be to cut decks at a joint.
- **Coarse/detail skirts** can show as dark vertical slivers at grazing angles. Skirts use the terrain material and the
  terrain colour.
- **Big build.** No frame over 4 km a side has been built (`frame.py` refuses it today), so the 55 km² build may need memory
  tuning (`world_water.sdf`, swissSURFACE3D). It runs on agent-jobs only.
- **Tests on new data.** Patrol numbers change with the bigger world. The old real-case tests stay on the fixture, and the
  new data gets its own assertions (tile invariants, seam checks).

## Approaches considered

- **Tiles with a view distance.** Chosen by the maintainer.
- **One big slice, coarser terrain outside the core.** Simple, but 25k buildings in merged meshes, a 3.5 M sample download
  up front, and no culling benefit.
- **Separate slices chosen from J.** Cheapest, but not seamless, which the maintainer asked for.
- **Clip everything at tile edges at runtime.** Rejected. Bridges' seating and parapet openings depend on neighbours, so
  they are resolved once in the tiler.

## Open questions for the maintainer

1. **View distance on phones:** is 1.0 km on touch devices fine, or should it be 1.5 km everywhere?
2. **Fallback order if fps drops:** is buildings at 1.0 km (terrain and roads at 1.5 km) acceptable as the first lever,
   before the facade-material merge?
3. **Far buildings:** should the city beyond 1.5 km show as low boxes (from `rect`, one mesh) for the view from the air, or
   is coarse terrain enough?
4. **Pop-in:** is a dither fade-in of new tiles wanted, or is the hard pop at ~70 % fog fine?
5. **Repo size:** is ~14 MB of float32 terrain tiles (rebuilt whole on each data refresh) acceptable, or should v1 quantise
   to uint16 cm (~7 MB)?
