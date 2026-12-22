# Zürich street trees from the city tree register (#1900) Implementation Plan

**Goal:** the register's trees (Bauminventar + Baumkataster) as instanced trees per tile, from per-tile sidecars. **Spec:** `docs/superpowers/specs/2026-12-22-zuerich-street-trees-design.md` (data findings, drop rules, dedupe radii, budgets: read it first).
**Rules:** TDD, node tests via `node --test tests/<file>`, pytest via `pytest pipeline/tests/<file>` (pipeline venv: `pipeline/.venv`). Do not touch `js/main.js` (#2419) or the stage list in `js/zuerich-tile-mesh.js` (#2412); do not touch `data/tiles/`; no download or bake of the real data in this run (Task 7 is a hand step). Pure modules take `lib` for three.js like `js/zuerich-trees.js`. Every constant named in the spec (`TILE_STREET_TREE_BUDGET`, `STREET_TREE_TIER`, `PARK_DUP_MAPPED`, `PARK_DUP_SCATTER`) lives once, exported.

### Task 1: Pure join, class and crown rules (bake)

**Files:** `pipeline/trees_zuerich.py`, `pipeline/tests/test_trees_zuerich.py`

- [ ] Test first (plain dicts shaped like the WFS features, as `test_crossings_osm.py`): `tree_class(genus)` gives 1 for Picea/Pinus/Abies/Larix/Cedrus/Taxus/Thuja/Chamaecyparis/Cupressus/Pseudotsuga/Sequoia/Sequoiadendron/Tsuga/Metasequoia/Juniperus, else 0 (also for `unbekannt`/empty); `to_world(e, n, origin)` = `(E - origin.E, -(N - origin.N))`.
- [ ] Test first: `join_trees(inventar, kataster)`: a Baumkataster point within 1 m of an inventory point gives that point its `kronendurchmesser` (and its genus when the inventory's is `unbekannt`); without a match the crown is `clamp(0.62 * hoehe, 1.5, 18)`; a Baumkataster point with no inventory point within 2 m becomes its own tree with `height = clamp(1.6 * crown, 4, 30)`. Use `scipy.spatial.cKDTree`.
- [ ] Record `[x, z, height, crown, kind, surveyed]` with x/z/height/crown rounded to 0.1; surveyed = `genauigkeit` not starting with `TLM3D`.

### Task 2: Drop rules, tiling, priority order, output

**Files:** `pipeline/trees_zuerich.py`, `pipeline/tests/test_trees_zuerich.py`

- [ ] Test first (`shapely`, tiny synthetic tiles): `drop_blocked(records, roads, buildings, forests)` removes a tree on a ground road ribbon (layer 0, no `bridge`/`tunnel`, buffer `w/2`), within 1 m of a building ring and inside a forest ring; keeps one on a bridge road, one 2 m from a wall.
- [ ] Test first: `tile_rows(records, tile)` buckets by half-open tiles `floor((x - x0) / size)`, `floor((z - z0) / size)` (`data/index.json` `tile`: x0 -4376, z0 -2628, size 500, 17 x 13), named `<i>_<j>`; rows are `[x, z, height, crown, kind]`, surveyed first, then TLM-derived, each group in FNV-1a hash order of `x,z` (so any prefix thins evenly and the same input gives the same file).
- [ ] `main()`: `--fetch` downloads both WFS layers with `requests` (`SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=...&outputFormat=GeoJSON&srsName=EPSG:2056&BBOX=2679000,1243500,2687500,1250000,urn:ogc:def:crs:EPSG::2056`) into `build/`; `--build DIR --data poc/webgpu-zuerich/data` reads the two files and the tile JSONs (roads, buildings, forests), writes `data/trees/<i>_<j>.json` `{"format":"TRE1","trees":[...]}` and `data/trees/meta.json` (sources, fetch date, counts). Docstring with the `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` call (about 1 GB peak).

### Task 3: Load the sidecar with the tile

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-fetch.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `tests/poc-zuerich-tile-fetch.test.mjs`, `tests/poc-zuerich-tiled-world.test.mjs`

- [ ] Test first (`tests/poc-zuerich-tile-fetch.test.mjs`): `fetchTile` also returns `trees`: the parsed `trees/<id>.json` rows; a 404 on the trees file gives `trees: []` and the tile still loads; a 500 or a timeout on it rejects like the other files.
- [ ] Test first (tiled-world test): `addTileSteps(id, { json, zth, trees })` puts the rows on `tile.record.data.streetTrees`; without `trees` it is `[]` (all existing tests stay green).
- [ ] Implement in `fetchTile` (third parallel request, `fetchOk` for non-404) and `buildTileSteps` (`zuerich-tiled-world.js:62`).

### Task 4: Pure shape, selection and park dedupe

**Files:** `poc/webgpu-zuerich/js/zuerich-street-trees.js`, `tests/poc-zuerich-street-trees.test.mjs`

- [ ] Test first: `streetTreeShape({height, crown, kind})` gives broadleaf `crownBase = 0.30 * height`, conifer `0.22 * height`, `crownHeight = height - crownBase`, `crownRadius = crown / 2`, `trunkScale = crownBase + 0.3 * crownHeight`, `blobRadius = 1.25 * crownRadius`.
- [ ] Test first: `streetTreeRows(tile)` returns the first `TILE_STREET_TREE_BUDGET` (500) rows of `tile.data.streetTrees`, all of them when fewer, `[]` for missing data; it never mutates its input.
- [ ] Test first: `dedupeParkTrees(parkTrees, rows)` drops a mapped (`osm: true`) park tree with a row within `PARK_DUP_MAPPED` (5 m) and a scattered one with a row within `PARK_DUP_SCATTER` (12 m), keeps the others, keeps all for no rows; uses a cell grid (`makeGrid`/`gridAdd` from `world.js`), not an O(n*m) loop.
- [ ] Implement, pure: no three.js, no DOM.

### Task 5: Instanced street trees in the tree stage

**Files:** `poc/webgpu-zuerich/js/zuerich-trees.js`, `tests/poc-zuerich-street-trees-mesh.test.mjs`

- [ ] Test first (fake `lib` as `tests/poc-zuerich-tile-mesh.test.mjs` does for park trees): a tile with `streetTrees` of 3 broadleaf and 2 conifer rows gives a group `street-trees` with four instanced meshes (blobs, trunks, broadleaf crowns count 3, conifer crowns count 2), every geometry stamped with the tile cell, materials fetched as `parkTree/blob|trunk|crown` (layer `detail`) plus `streetTree/cone` for the conifer crown; no rows give no group; the generator yields in steps of at most `TREE_BATCH` units (3 units a tree) and still works with the step tally.
- [ ] Test first: `treeTileSteps` drops the park trees that `dedupeParkTrees` removes (`userData.parkCount` smaller by that many) and reports `userData.streetCount`; `setRealShadows(on)` switches the street trees' blobs and shadows like the park trees'.
- [ ] Implement `streetTreeSteps(rows, heightOf, materials, cell, lib)` after `parkTreeSteps` (`zuerich-trees.js:301`): crowns `crownFor('deciduous', STREET_TREE_TIER)` and `crownFor('spruce', STREET_TREE_TIER)` (`treegeo.js`), trunk and blob as the park trees, trunk and crown turned by `(height * 7.31) % 2pi`; wire it into `treeTileSteps` (`zuerich-trees.js:405`) before the park trees are built. No real-time shadow by default.

### Task 6: Credits, README and changelog

**Files:** `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Add "Stadt Zürich Open Data (Baumkataster, Bauminventar), CC0" to the `#credit` line (`index.html:153`) and to the README "Sources and licences" list; a README paragraph on the tree sidecars and the bake command.
- [ ] CHANGELOG entry under `[Unreleased]` in German with the `- en:` line, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, written for the player (the real **Bäume** of the city stand where they stand in Zürich).
- [ ] Run `node --test tests/poc-zuerich-*.test.mjs` (not the Playwright suite) and `pytest pipeline/tests/test_trees_zuerich.py`.

### Task 7: Bake, measure, commit the data (hand step, not for the pipeline run)

**Files:** none (verification only; the data PR with `poc/webgpu-zuerich/data/trees/` follows by hand)

- [ ] After merge, in a session: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 pipeline/.venv/bin/python pipeline/trees_zuerich.py --fetch --build build/trees --data poc/webgpu-zuerich/data`; expect about 80k rows in 175+ files, the counts in `meta.json` near the spec's.
- [ ] On the GPU browser (`PW_CDP_ENDPOINT`): the spec's performance budget (busiest tile steps, median frame time at the start spot within +10% of `main`); on failure `STREET_TREE_TIER = 'coarse'`, then lower the budget; screenshots of the Bahnhofstrasse and the Lindenhof for review.
