# Zürich zebra crossings (#1902) Implementation Plan

**Goal:** zebra stripes at OSM crossing nodes, as one mesh per tile. **Spec:** `docs/superpowers/specs/2026-12-20-zuerich-zebra-crossings-design.md`.
**Rules:** TDD, node tests via `node --test tests/<file>`; no dry-run of the real data (it is baked by hand after merge, Task 5). Pure modules take
`lib` for three.js like `js/zuerich-cutting-mesh.js`. Do not touch `data/tiles/`.

### Task 1: Bake script for crossing nodes

**Files:** `pipeline/crossings_osm.py`, `pipeline/tests/test_crossings_osm.py`

- [ ] Test first (plain dicts, no pbf): `crossing_records(nodes, ways)` keeps a node tagged `highway=crossing` + `crossing=zebra` or `marked`, or `crossing:markings=zebra|yes`, lying on a way where `world_roads.keep(tags)` is true and `bridge`/`tunnel` are absent. Drops `crossing=traffic_signals`/`uncontrolled` without a markings tag, nodes on footways, nodes on bridge ways.
- [ ] Record `[x, z, deg, width, kind]`: `deg` = axis of the way segment at the node, `round(degrees(atan2(dz, dx)) % 180)`; `width` = `world_roads.width(tags)`; `kind` 0 zebra, 1 marked; x/z rounded to 0.1. A node on two road ways gives one record (the wider way).
- [ ] `main()` like `pipeline/stations_osm.py`: `--pbf build/cut.osm.pbf --meta build/meta.json --out data/crossings.json`, writes `{ "format": "CRX1", "crossings": [...] }` sorted by x then z. Run `pytest pipeline/tests/test_crossings_osm.py`.

### Task 2: Pure stripe geometry and tile index

**Files:** `poc/webgpu-zuerich/js/zuerich-crossing-marks.js`, `tests/poc-zuerich-crossing-marks.test.mjs`

- [ ] Test first: `crossingStripes({x, z, deg, width})` for width 7 gives 6 stripes (floor((7-0.6)/1.0)), each 0.5 m across, 3.0 m long, rectangles whose long side is parallel to the road axis `deg`, centred on (x, z), none reaching past `width/2 - 0.3` from the centre line. Width 3 gives at least 2, width 20 gives at most 20. Rotation by 0 and 90 degrees checked on exact corners.
- [ ] Test first: `createCrossingIndex(list).inBox(box)` returns a crossing in exactly one of two touching boxes (half-open `[x0, x1) x [z0, z1)` like `tileOf`), and an empty list gives `[]`.
- [ ] Implement `STRIPE = { width: 0.5, gap: 0.5, length: 3.0, margin: 0.3 }`, `crossingStripes`, `createCrossingIndex`. Pure: no three.js, no DOM.

### Task 3: Mesh, material and stage

**Files:** `poc/webgpu-zuerich/js/zuerich-crossing-mesh.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-crossing-mesh.test.mjs`, `tests/poc-zuerich-tile-mesh.test.mjs`

- [ ] Test first (fake `lib`, as `tests/poc-zuerich-cutting-mesh.test.mjs`): `crossingTileSteps(index, box, groundAt, materials, cell, lib)` returns null for a box without crossings; for one crossing it returns a group `crossings` with one mesh `crossing-stripes` whose vertices lie `groundAt + 0.10` high (ribbon lift 0.06 plus 0.04) and carry the tile cell. It yields between bounded steps (`startStep`/`spend('vertex', ...)` as `cuttingTileSteps`).
- [ ] Implement it with `emptySurface`/`appendSurface`/`surfaceGeometrySteps` from `js/zuerich-surface.js`; one quad (two triangles) per stripe, heights sampled per corner from `groundAt`.
- [ ] `createRoadMarkingMaterial()` in `js/zuerich-materials.js`: `MeshStandardNodeMaterial`, colour `0xe9e7e0`, roughness 0.75, metalness 0, `polygonOffset` with factor -2; fetched through `materials.get('roadMarking', 'detail', ...)`.
- [ ] Add stage `markings` after `roads` in `STAGES` and `DETAIL_STAGES` (`js/zuerich-tile-mesh.js:21`), using the roads stage's `groundAt` (hoist it to a shared helper, behaviour unchanged). Update the assertion at `tests/poc-zuerich-tile-mesh.test.mjs:231` to the new stage list: this is the intended contract change, nothing else in that test moves.

### Task 4: Load and wire `data/crossings.json`

**Files:** `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `tests/poc-zuerich-tiled-world.test.mjs`

- [ ] Test first: `createTiledWorld({ ..., crossings: [[0, 0, 0, 7, 0]] }).crossings.inBox(box)` answers it; without the parameter `crossings.inBox(...)` is `[]` (all existing tiled-world tests stay green).
- [ ] `createTiledWorld`: parameter `crossings = []`, `view.crossings = createCrossingIndex(crossings)` next to `cuttings` (`zuerich-tiled-world.js:103-213`). `main.js:94-108`: `loadOptionalJson(`${DATA_URL}crossings.json`)` and pass `crossings.crossings ?? []`.
- [ ] Run the full node suite for the PoC: `node --test tests/poc-zuerich-*.test.mjs` (not the Playwright suite).

### Task 5: Docs and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] README: a "Zebra crossings (#1902)" section (source tags, the `CRX1` format, stripe dimensions, the missing-file rule, a re-bake needs no re-tile) and the Weltbau command in the build-commands block: `python pipeline/crossings_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/crossings.json`.
- [ ] CHANGELOG `[Unreleased]` entry, German with an indented `- en:` line, timestamp via `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords: **Zebrastreifen** at OSM crossings.

## After merge: Weltbau (by hand, not part of the dispatch)

On `agent-jobs`, under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0`: reuse `build/cut.osm.pbf` and `build/meta.json` from the README build commands, run `crossings_osm.py`, check the count and that `data/crossings.json` is under 150 kB, commit it, then verify on the GPU browser (`PW_CDP_ENDPOINT`) at the Bahnhofstrasse and the Limmatquai: stripes sit on the ribbon, no flicker, none on bridges. Add a data test `tests/poc-zuerich-crossings-data.test.mjs` with that commit (every crossing inside the frame; at least 90 percent within 3 m of a tile road of similar width).
