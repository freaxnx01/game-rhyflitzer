# Lidar vegetation in generated worlds (#1339) — design

## Intent

When the maintainer generates a friend's home Gemeinde with the region editor, the friend drives to their own
house first. The house shape is roughly right (OSM footprint plus swissSURFACE3D heights, #17), but the garden
is not: generated worlds scatter about a thousand random trees over the frame
(`game.js` scatter loop, `REGION.treeBox`, 12 % acceptance outside woods) and have no bushes or hedges at all.
Goal: the trees, bushes and hedges around a house stand where they really stand, at their real height, so the
surroundings are recognisable.

## Goals

- Trees outside OSM woods at their measured position, height and crown size.
- Hedges as low, long, narrow vegetation along their measured line; bushes as low round blobs.
- Generated worlds only (`region.build_world`, the editor/service path). Same swisstopo tiles the building
  heights already download — no new data source, no new download.
- The game uses the data whenever a world file carries it; worlds without it behave exactly as today.

## Non-goals

- Tree species from the data (#359 covers species; species stay the existing position hash, kind `single`).
- Rebuilding the hand-made worlds (Hochrhein, Ehrendingen). `osm.py build` gets the option but it stays off.
- The lidar point cloud (LAZ with classes). The raster DSM is what is cached; the point cloud is ~10x the data.
- OSM `barrier=hedge` lines (sparsely tagged; a possible later complement).
- Collision with hedges and bushes.

## Anti-goals

- A tree on a road, a rail line, a stream or a car park (`__mm.treesOnRoad()` must stay 0).
- Roofs of buildings missing from OSM turning into giant "trees".
- A generated world that gets markedly slower or bigger: the tree count is capped, trees go through the existing
  512 m forest tiles with LOD.
- Changing world ids (`PIPELINE_VERSION` stays `"1"`; ids are shared links).

## Approaches

1. **Raster nDSM in the pipeline, new `vegetation` block in world.json (chosen).** swissSURFACE3D (0.5 m) minus
   swissALTI3D (2 m, bilinear) per 1 km tile, man-made surfaces masked out, local maxima = trees, low connected
   regions = hedges/bushes. Reuses the tile access of `pipeline/building_heights.py` and the tile cache of
   `region.py`. Deterministic, testable on synthetic rasters like `test_building_heights.py`.
2. **swissSURFACE3D point cloud with its vegetation class.** Cleaner separation of vegetation from walls and cars,
   but a new download of several GB per frame, a LAZ reader (new dependency, `laspy`/`lazrs`) and far more
   memory on the shared box. Rejected for v1.
3. **Client-side: ship the nDSM as a raster and place vegetation in the browser.** A 4 x 4 km frame at 1 m is
   16 M cells — too big for the 16 MB world limit (`worlds.js` `LIMITS`) and slow on phones. Rejected.

## Design

### Pipeline: `pipeline/world_vegetation.py`

`build(frame, clip, dsm_paths, dtm_paths, masks) -> (vegetation, stats)`; pure apart from reading rasters.

1. **Grid.** For every DSM tile touching the clip: read the DSM window over (tile ∩ clip) padded by `PAD = 8` m,
   read the DTM over the same bounds and resample it bilinearly onto the DSM grid; `ndsm = dsm - dtm`. Reduce to a
   **1 m grid by 2x2 max**. NaN/no-data → 0.
2. **Masks** (cells set to 0 before detection), rasterised from game-coordinate shapes in `masks`:
   - every OSM building area (`data.areas` with a `building` tag — all of them, not only the kept buildings),
     buffered `BUILDING_BUFFER = 1.0` m;
   - road surfaces (`w/2 + 1` m), rail (`3` m each side), water polygons, streams (`2` m), car parks;
   - the OSM woods (`forests` rings) — they are already filled by the game's forest trees.
3. **Roughness guard against unmapped roofs.** A cell counts as vegetation only where the local standard
   deviation of `ndsm` over a 3 x 3 m window is at least `ROUGH = 0.25` m *or* the cell is under 3 m (hedges are
   smooth-topped). Large smooth blobs ≥ 3 m (an unmapped shed roof) are dropped.
4. **Trees.** Smooth the 1 m grid (Gaussian sigma 1 cell), find local maxima with a 5 x 5 window where
   `ndsm ≥ TREE_MIN = 3.0` m. A maximum within 3 m of a higher one is dropped. Height = raw (unsmoothed) max in the
   3 x 3 cells around it, clamped to `[3, 40]`. Crown radius `r = sqrt(n / π)` where `n` = cells within 6 m whose
   value is ≥ 0.5 h and whose nearest maximum is this one, clamped to `[1, 8]`. A maximum is kept only if its cell
   lies inside the tile's own core (not the pad), so trees on a tile border are found once.
5. **Low vegetation.** Cells with `LOW_MIN = 0.5 ≤ ndsm < TREE_MIN` that are not within any tree's crown radius;
   connected components (8-neighbourhood, `scipy.ndimage.label`); drop components under `MIN_LOW_AREA = 2` m².
   Each component is turned into pieces:
   - its cells' minimum rotated rectangle (shapely `MultiPoint(...).minimum_rotated_rectangle`);
   - if `area / rect_area < FILL = 0.55` and the long side ≥ 6 m (an L or U around a garden), split the cells in two
     across the long axis at the middle and recurse, at most `MAX_SPLIT = 4` levels;
   - a leaf with long side ≥ 4 m and `long / short ≥ 3` is a **hedge**: centre line along the long axis
     (2 points), width = short side clamped `[0.6, 2.5]`, height = 90th percentile of its cells;
   - any other leaf is a **bush**: centre, `r = sqrt(area / π)` clamped `[0.5, 4]`, height = 90th percentile.
6. **Caps.** At most `MAX_TREES = 40000`, `MAX_HEDGES = 8000`, `MAX_BUSHES = 20000` per world; over a cap the
   tallest are kept (`stats["capped_*"]`).
7. **Output** (all numbers rounded to 0.1 m, game coordinates):

   ```json
   "vegetation": {
     "trees":  [[x, z, h, r], ...],
     "hedges": [[x0, z0, x1, z1, w, h], ...],
     "bushes": [[x, z, r, h], ...]
   }
   ```

   Flat arrays keep the file small (~20 bytes per tree).

### Wiring

- `osm.build_world(..., vegetation=False)`: when `vegetation` and `dsm_cache` are set, builds the masks from what it
  already has (`data.areas`, `roads`, `rail`, `polys`, `streams`, `parking`, `forests`) and calls
  `world_vegetation.build` with the same two tile lists the building heights use; puts the result under
  `world["vegetation"]` and logs the stats.
- `region._world` passes `vegetation=dsm` and appends the source line
  `"Vegetation: swissSURFACE3D, swissALTI3D © swisstopo"` when it ran.
- `osm.py build` / `world` CLI: no change in behaviour (default off).

### Validation (`worlds.js`)

`checkWorld` accepts a world without `vegetation`; when present it must be an object whose `trees`, `hedges`,
`bushes` are arrays (each at most the caps above, else `bad-world`). Entries are not checked one by one there.

### Game

- `world.js`: new pure `vegetationFromWorld(w)` → `{ trees, hedges, bushes }` that keeps only entries of the right
  length with finite numbers and clamps them to the pipeline's ranges; absent block → `null`.
  `layoutFromWorld` adds `vegetation: vegetationFromWorld(w)`.
- `game.js`, trees stage: when `L.vegetation` is set,
  - the random scatter loop is skipped (`TREES` stays empty);
  - every lidar tree `[x, z, h]` goes through the same filters as forest trees (`free(x, z, 2)`, `railDist > 7`,
    no stream, not in a hideout, `PARKING.clear`) and a road-edge check `roadDist(x, z) > LIDAR_ROAD_GAP = 3` m
    (`roadDist` measures from the road edge; 3 m clears `carRadius() + treeTrunkR(h)`, which `__mm.treesOnRoad()`
    checks), and is pushed to `FOREST_TREES` with kind `'single'` — so it
    gets the 512 m tiles, the LOD tiers, the billboards and the trunk collider (`forestCollider`) unchanged;
  - `window.__mm.counts.vegetation = { trees, hedges, bushes, dropped }`.
  The forest block today only runs when `WOODS.length`; the lidar trees are added after it, and the tile build
  already works for any kind.
- New module `vegetation.js` (pure, no three.js): `hedgeBox(h)` → the four ground corners, height and a
  deterministic per-hedge colour from `treeHash`; `bushPart(b)` → centre, scale `(r, h, r)` and colour. Colours
  are dark evergreen (hedges: Thuja/laurel) and stay green in every season; bushes use the deciduous palette and
  follow `treeColour(...)`'s season.
- `game.js` scene: hedges as one merged `BoxGeometry` mesh per 512 m tile (vertex colours, `MeshLambertMaterial`,
  no shadows cast), bushes as one `InstancedMesh` per tile using `TREE_GEO.forest.crowns.deciduous`
  (`TREE_MAT.crown`), seated on `terrainH`. Hedges and bushes are not solid.
- Original style shows hedges and bushes too (they are plain geometry an MM2-era game could have had).

## What is left to the builder

Exact smoothing/maximum-filter calls, the rasterisation helper (`rasterio.features.rasterize` on the 1 m grid
transform is the obvious one), the tile ordering, and the debug hooks' exact names beyond
`counts.vegetation`.
