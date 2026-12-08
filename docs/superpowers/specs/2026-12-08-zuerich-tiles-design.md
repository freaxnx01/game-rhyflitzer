# Tiled Zürich PoC: Altstetten to the Zoo (#1551)

## Why

The maintainer wants Hardbrücke, Prime Tower, Altstetten, Sihlcity, both lake shores and the Zoo in the Zürich WebGPU PoC
(`poc/webgpu-zuerich/`). Today it is one 2.25 × 2.25 km slice (LV95 E 2682250–2684500, N 1246250–1248500), built and drawn
whole. The new frame is about 10× that area. Built the same way, it would mean about 30k buildings and a 3.5 M vertex terrain
mesh, and that would not hold today's 37–60 fps.

## Decided by the maintainer (2026-12-08)

- **Tiles with a view distance.** One continuous area in ~500 m tiles. Only tiles near the car (or the flying camera) are
  built in full. Beyond them, coarse terrain and the far city.
- **View distance:** **1.5 km on desktop, 1.0 km on touch devices.**
- **Seamless.** You can drive from the Zoo to Altstetten without a loading screen or a visible edge.
- **fps must hold** (today ~37–60 fps).
- **First fps fallback:** buildings only to 1.0 km, while terrain and roads stay at 1.5 km. The far city fills the gap.
- **Far city:** beyond the detail ring, every building is a low grey box at its true height, one draw call per tile, so the
  city is continuous from the air.
- **Fade-in:** a new tile fades in over ~0.5 s. No hard pop-in.

Decided by the coordinator, not the maintainer:

- **Terrain tiles are stored as 16-bit centimetres** (~7 MB instead of 14 MB float32).

## Data changing under this design

Other issues change the slice while this is being built. The tiler takes their output as it is, and this design must not
undo them:

- **#1555** rebuilds the slice **without `houseDist`** (opt-in flag `--all-buildings`). The pipeline then keeps every
  building it can draw: 4,653 of the slice's 4,964 OSM centroids (0.937; types such as `roof`/`construction` and footprints
  under 20 m² stay out), so the building numbers below are OSM counts × 0.937.
- **#1553** draws `rail`. The tiler cuts `rail` at tile edges like ground roads, and the tile builder calls #1553's rail
  builder per tile. If #1553 lands with rail bridges, those are handled like road bridges: resolved globally, homed whole.
- **swissBUILDINGS3D landmarks** (Urania, ETH and others) replace their OSM extrusions. A replaced building keeps its OSM
  id for the jump directory, the map and the far city (as a box). The tile carries the model reference that issue defines
  in a `models` key, homed like a building. The tiler passes `models` through and does not interpret it.
- The fps baseline is **`main` after #1555**, not today's 3,990-building slice.

## Goals

- The frame is **LV95 E 2679000–2687500, N 1243500–1250000** (8.5 × 6.5 km, 55.25 km²). That is the issue's frame, with the
  east edge moved 300 m out to a whole tile.
- 221 tiles of 500 m, all from one pipeline build. Tiles load and unload around the focus with hysteresis and a per-frame
  time budget.
- Driving across tile edges has no gaps, no steps and no hitches.
- Patrol, jump directory (J), maps (minimap, M, Tab), beam, debug window and flight all work over the whole frame.
- The fps at the comparison spots (Limmatquai chase view) stays within 10 % of `main` after #1555 on the GPU browser.
- From the air, the city is continuous up to the frame edge (far city), and no tile pops in.

## Non-goals

- No change to the main game (`game.js`, `world.js`): it does not stream. It builds one world (frame ≤ 4 km) and draws a
  coarse horizon backdrop (`backdrop.js`, Copernicus 250 m), so there is nothing to reuse except that idea.
- No traffic and no new facade photos (the Limmatquai photos stay). Rail comes from #1553.
- No detail (facades, roofs, lamps) on far-city boxes, and nothing beyond the frame edge.
- No Web Worker build in v1. The build is time-sliced on the main thread (see risks).

## Measured numbers (2026-12-08)

Counted from the 2026-12-07 `switzerland-latest.osm.pbf` on agent-jobs (`osmium extract -s simple` of the frame plus 1 km,
building centroids in LV95):

| Quantity | Today's slice | New frame |
|---|---|---|
| OSM buildings (centroid inside) | 4,964 | 31,759 |
| World buildings (after #1555, `--all-buildings`; 3,990 before it) | 4,653 (measured) | **~29,800** (× 0.937) |
| OSM highway ways (complete_ways) | 9,940 | 44,513 → **~10,500** world roads |
| Terrain samples at 4 m | 581 × 581 = 338k | 2126 × 1626 = **3.46 M** (6.9 MB as uint16 cm) |
| `world.json` keys the PoC uses (roads, buildings, water, streams, forests, fields) | 2.2 MB raw | ~15 MB raw (~4 MB gzip), before rail |

Buildings per tile (OSM): median 159, p90 335, max 509. The view distance R decides the load (all buildings drawn). Tile
counts are exact (box distance from the start pose (16.0, −125.5) on Limmatquai); building counts are estimates (OSM count
× 0.937, scaled to the tile count) that Task 12 replaces with measured ones:

| R around the focus | Tiles at Limmatquai | Buildings there | Worst case in the frame |
|---|---|---|---|
| 750 m | 14 | ~3,340 | ~3,700 (16 tiles) |
| **1,000 m** (touch; fps fallback for buildings) | **19** | **~4,400** | ~5,780 (24 tiles) |
| **1,500 m** (desktop) | **41** | **~9,050 (1.9× the 4,653 of the slice after #1555)** | ~11,220 (45 tiles) |

Altstetten: 17 tiles, ~2,580 buildings at 1.5 km. The Zoo: 36 tiles, ~2,000 buildings. The far city at Limmatquai is the
other ~20,700 buildings in ~180 tiles.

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
- `coarse.zth`: terrain at **20 m** over the frame (426 × 326 = 139k samples, 278 KB), every fifth 4 m sample, with the
  water beds already carved.
- `far.json`: the **far city**, per tile an array of boxes `[cx, cz, w, d, angle, y0, y1]` (0.1 m), one per building (OSM
  `rect`; `y0` = 4 m ground at the centroid − 2 m, `y1` = ground + drawn height including the roof). About 29,800 boxes,
  ~1.2 MB raw (~0.4 MB gzip). The big map draws its buildings from it as well.
- `global.json`: the water bodies (outlines with one level per named water, already through `levelWaterBodies`), the
  streams, the forest and field rings, and the Limmatquai facade params. These are few and they cross many tiles, so they
  stay whole. The water surface is one global mesh and the water collision uses whole outlines, so the lake and the Limmat
  have no tile seams at all.

**Terrain height format `ZTH1`** (decided by the coordinator, not the maintainer): `"ZTH1"` | uint32 LE header length |
header JSON `{w, h, step, x0, z0, off}` | uint16 LE samples. A height is `off + v / 100` (1 cm steps, 655 m range: the
frame spans about 310 m). The tiler quantises once on the global grid, so neighbours still share identical edge samples.
The game's MMH1 (`parseMmh`, float32) is untouched; the PoC gets its own `parseZth`.

Per tile, loaded on demand (`tiles/i_j.json`, `tiles/i_j.zth`):

- `i_j.zth`: 126 × 126 samples (31.8 KB) from the carved 4 m grid, including both edge lines. Neighbours share their edge
  samples exactly.
- `i_j.json`:
  - **buildings**: whole, homed by ring centroid, with their GWR entry inlined (`gwr` subset keyed by id, so
    `facadeLookup(gwr, id)` stays unchanged).
  - **roads**: ground roads cut at the tile box with `clipPolyline`. They keep `origId`, so the patrol can still count a
    road once.
  - **bridges**: bridge pieces resolved globally (see the pipeline), whole, homed by midpoint, with their final profile
    `prof`, `runs`, parapet `walls`, pier stations and `foot`. A piece more than 700 m outside its home tile fails the
    tiler.
  - **forests** and **fields**: cut to the tile box. They are used for vertex colours and the tree scatter.
  - **rail** (#1553): cut at the tile box like ground roads, if the world has it.
  - **models** (swissBUILDINGS3D landmarks): passed through as that issue defines them, homed by centroid.

Lazy, on first use:

- `jump.json` (first J): every directory entry with its pose precomputed.
- `map.json` (first M or Tab): roads as rounded polylines for the big map. Its buildings come from `far.json`.

Sizes: about 15 MB raw JSON over all tiles before rail (dense tiles ~130 KB raw, ~35 KB gzip), plus 7.0 MB of terrain tiles.
The host probably serves `.zth` uncompressed. Start: `far.json` ~1.3 MB, then the 750 m ring (14 tiles) ~0.45 MB terrain
plus ~1.8 MB JSON. Full 1.5 km ring: ~1.3 MB terrain plus ~5 MB JSON.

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
   - `levelWaterBodies` + `carveWaterBeds` on the global 4 m grid, then quantise it to cm and cut it into tile `.zth` files
     and the 20 m `coarse.zth`;
   - the far-city boxes (`far.json`) from every building's `rect` and drawn height;
   - `bridgePieces` + `parapetWalls` + `markCrossings` over **all** roads with the global terrain;
   - `clipPolyline` / `clipRing` for roads, rail, forests and fields;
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
  - `heightAt` uses the tile's `.zth` when it is loaded and `coarse.zth` otherwise.
  - `detailAt(x, z)` returns null outside loaded tiles; the patrol uses it.

### Tile meshes

`buildTile(data, view, materials)` (`js/zuerich-tile-mesh.js`) is a generator that yields between stages and returns a
`THREE.Group`. The stages:

1. terrain (the `terrainSurface` of the tile box, vertex colours from forests, fields and pavement, skirts);
2. roads, lamp posts and rail (#1553's builder);
3. bridge structures;
4. buildings, in batches of 150 (and `models`, through the landmark loader);
5. trees (scatter seeded by tile id and forest index, 600 per tile at most).

Buildings are a **separate layer** of the tile with their own distance (below), so the fps fallback can drop them to 1.0 km
without touching terrain and roads. Every tile geometry carries a constant `tileCell` attribute (the tile's index), which the
fade reads.

Materials come from one **shared cache** keyed like today's batches (`era/category`, `derived`, the roofs, the road, the
terrain), so a new tile never compiles a shader. At start, `renderer.compileAsync` warms all 19 era/category materials plus
the others. `disposeTile(group)` frees the geometries only.

### Far city

One `InstancedMesh` per tile: a unit box (top and four sides, 20 vertices, no bottom) with one instance per `far.json` box,
in one shared grey material with the aerial fog. All 221 are built at start from `far.json` (29,800 instances, ~1.9 MB of
instance matrices). No shadows cast. A tile's far city shows while its buildings layer is not shown, so the far city starts
right where the drawn buildings end, at 1.5 km (or 1.0 km in the fallback, or on touch devices). From the air the city is
continuous up to the frame edge. Draw calls: one per far tile, ~180 at Limmatquai, about half culled.

### Fade-in

A new layer fades in over **0.5 s**, and an unloaded one fades out over 0.5 s before it is removed. Materials stay shared, so
the fade cannot be a per-material opacity. Instead, a 17 × 13 `DataTexture` holds two values per tile, detail fade and
buildings fade. Every tile material dithers with a 4 × 4 Bayer threshold against the value at `tileCell` and discards below
it, a TSL node shared by all of them. The far city uses `1 − buildings fade`, so boxes dissolve as the real buildings appear.
The coarse mesh stays under a fading detail tile and is hidden once the fade reaches 1, and shown again before a fade-out
starts. Dithered discard keeps the opaque pipeline, the depth buffer and the shadows as they are.

### Coarse far terrain

Every tile also has a **coarse mesh**: 26 × 26 vertices from `coarse.zth` with skirts. All 221 are built at start (149k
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
- **Distance:** a tile's distance is from the focus to the nearest point of its box. **Desktop: load at ≤ 1500 m, unload at
  > 1800 m** (300 m hysteresis), so a car that drives back and forth along a boundary does not thrash. **Touch devices
  (`pointer: coarse`): 1000 / 1300 m.** `?r=` overrides the load distance (unload = r + 300).
- **Buildings distance:** the buildings layer has its own load distance, equal to the tile distance by default. The fps
  fallback sets it to 1000 m (unload 1300 m) on desktop; terrain and roads stay at 1500 m. `?rb=` overrides it.
- **Queue:** sorted by distance. Fetch up to 4 tiles in parallel and parse them off the hot path (`response.json()`,
  `arrayBuffer`).
- **Frame budget:** a scheduler runs the build generators for at most **4 ms per frame**, one tile's stage at a time, and
  removes at most 2 tiles per frame (after their 0.5 s fade-out). The fps HUD stays honest because the budget is measured with `performance.now()`.
- **Start:** the loading overlay waits for every tile within 750 m of the start pose (14 tiles at Limmatquai). The rest of
  the 1.5 km ring streams in after the first frame.
- **Teleports** (spots 1–4, beam, J, patrol *Hin*, `__poc.setPose`) call `world.ensureLoaded(x, z, 500)`. Until the tiles
  are built, the car is frozen at the target, the camera is there, and the label says "Lädt …". `setPose` then reads the
  real ground. `__poc.setPose` returns a promise.
- **Speed check:** the car at 200 km/h needs 5.4 s for 300 m. A 500 m tile costs, at the frame budget, about 0.2–0.5 s of
  frames, so the ring stays ahead. The Playwright run measures the real figure.

### What stays global

Water (surface, levels, collision), streams, forest and field rings, the facade params and photos, the coarse terrain, the
far city, the fade texture, the index, the jump directory and the big map. Everything else (buildings, ground roads, rail,
bridges, lamps, trees, detail terrain) is per tile.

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
| `zuerich-materials.js`, `-facades.js` | materials per build | one cache, plus the shared `tileFade` dither node in every tile material |
| new `zuerich-far-city.js`, `zuerich-tile-fade.js`, `zuerich-zth.js` | – | far-city instanced boxes, the fade texture and its node, the `ZTH1` parser |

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

| Item | Today | Tiled at Limmatquai (R 1.5 km, 41 tiles) |
|---|---|---|
| Buildings drawn | 3,990 (4,653 after #1555) | ~9,050 (1.9× the slice after #1555), about half culled by the per-tile frustum; fallback 1.0 km: ~4,400 |
| Far-city boxes | – | ~20,700 instances in ~180 tiles (20 vertices each) |
| Terrain vertices | ~340k | 41 × 15,876 = 651k detail + ~122k coarse (180 × 676, outside the ring) |
| Draw calls (main pass) | ~30 merged meshes | per tile ~22 (median 11 wall groups, max 17, + derived + 2 roofs + terrain + road + 2 lamps + 3 bridge + 2 trees, + rail) → ~900, plus ~180 far city; ~550 after culling |
| GPU memory (estimate) | ~40 MB | ~110 MB |
| Main-thread build | all at load | ≤ 4 ms per frame |
| fps target | 37–60 | the same spots within 10 % (GPU browser, 1920 × 1080) |

Tiling also helps the shadow pass. Today a building group is one mesh over the whole slice, so a cascade that touches it
draws all of it. Per tile, the cascades only draw the tiles inside them.

**Touch devices** use 1000 m (decided): 19 tiles and ~4,400 buildings at Limmatquai, about the slice after #1555 (4,653). The far
city covers the rest. Everything else is the same.

## Risks

- **Draw calls.** ~550 draws after culling, against ~30 today. If the fps target fails, the decided first lever is the
  buildings distance at 1.0 km (terrain and roads stay at 1.5 km, the far city fills the gap). The second is merging each
  tile's wall groups into one mesh with era/category as a vertex attribute. The third is 2 × 2 tile blocks.
- **Build hitches.** A dense tile (509 buildings) may take more than one 4 ms slice per stage. The generator yields inside
  the stages (batches of 150 buildings). If frames still spike above 25 ms, the geometry builds move into a module worker.
  three's import map does not reach workers in every browser, so the worker would have to import three by URL.
- **Fade artefacts.** The dither shows as a 4 × 4 screen pattern for 0.5 s. A building that sticks into the neighbour tile
  fades with its own tile, which is the point of `tileCell`. During a fade the coarse and the detail terrain overlap and may
  z-fight for 0.5 s.
- **Far-city height mismatch.** A box stands on the 4 m ground but is drawn over the 20 m coarse terrain. The 2 m sink hides
  most floating; a steep slope can still show a gap under a far box.
- **Bridge pieces longer than the ring lead.** The tiler fails on one, and the fix would be to cut decks at a joint.
- **Coarse/detail skirts** can show as dark vertical slivers at grazing angles. Skirts use the terrain material and the
  terrain colour.
- **Big build.** No frame over 4 km a side has been built (`frame.py` refuses it today), so the 55 km² build may need memory
  tuning (`world_water.sdf`, swissSURFACE3D). It runs on agent-jobs only.
- **Data moving under the design.** #1555, #1553 and the swissBUILDINGS3D landmarks change `world.json` while this is built.
  The tiler passes `rail` and `models` through and counts whatever buildings arrive. Task 6 must run after those merge, or
  be rerun.
- **Tests on new data.** Patrol numbers change with the bigger world. The old real-case tests stay on the fixture, and the
  new data gets its own assertions (tile invariants, seam checks).

## Approaches considered

- **Tiles with a view distance.** Chosen by the maintainer.
- **One big slice, coarser terrain outside the core.** Simple, but 32k buildings in merged meshes, a 3.5 M sample download
  up front, and no culling benefit.
- **Separate slices chosen from J.** Cheapest, but not seamless, which the maintainer asked for.
- **Clip everything at tile edges at runtime.** Rejected. Bridges' seating and parapet openings depend on neighbours, so
  they are resolved once in the tiler.

## Decisions on the former open questions (2026-12-08)

1. **View distance:** 1.0 km on touch devices, 1.5 km on desktop. (Maintainer)
2. **First fps fallback:** buildings only to 1.0 km, terrain and roads to 1.5 km. (Maintainer)
3. **Beyond 1.5 km:** low grey boxes at true height, one draw call per tile (far city). (Maintainer)
4. **Fade-in:** new tiles fade in over ~0.5 s, no hard pop-in. (Maintainer)
5. **Terrain storage:** 16-bit centimetres (~7 MB). (Coordinator's call, not the maintainer's)

No open questions remain.

## Revisions 2026-12-08

Numbers only, recomputed after the pre-flight scan (`.superpowers/sdd/2026-12-08-zuerich-tiles/preflight.md`) from this
spec's own grid (X0 −4376, Z0 −2628, 500 m, distance to the nearest box point) and the fixture slice. The maintainer
decisions are unchanged.

- **Tiles at Limmatquai** (start pose (16.0, −125.5)): 1,000 m → **19** (was 23), 1,500 m → **41** (was 42); 750 m stays 14.
  No focus within ±500 m of the origin gives 14 / 23 / 42 together. The frame worst case (45 at 1,500 m) is confirmed; at
  750 / 1,000 m it is 16 / 24. The Zoo has **36** tiles at 1,500 m (was 35); Altstetten's 17 is confirmed.
- **Buildings kept:** the slice after #1555 has **4,653** buildings (measured, `world.json` with `houseDist: null`), not
  4,964 (that is the OSM centroid count; the pipeline still drops `roof`/`construction` types and footprints under 20 m²).
  Frame total **~29,800** (31,759 × 0.937), not ~31,800.
- **Ring building counts** rescaled accordingly (estimates until Task 12 measures them): ~3,340 / ~4,400 / ~9,050 at
  750 / 1,000 / 1,500 m; worst case ~3,700 / ~5,780 / ~11,220; Altstetten ~2,580, the Zoo ~2,000; far city at Limmatquai
  ~20,700 in ~180 tiles; 1.9× the slice (was 2.0×).
- **Derived budgets:** far-city boxes ~29,800 (far.json ~1.2 MB raw, ~1.9 MB of instance matrices); detail terrain
  41 × 15,876 = 651k vertices, coarse 180 × 676 = 122k; draw calls ~900 before culling.

