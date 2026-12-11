# Zürich PoC junctions and traffic lights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Signal masts with switching lamps, stop lines, yellow zebra crossings and clean junction discs in the Zürich PoC, from OSM (#1578 stages 1 and 2).

**Architecture:** A new pipeline sidecar `pipeline/traffic_osm.py` turns the OSM frame cut into one `poc/webgpu-zuerich/data/traffic.json` (junction discs, signal sets, heads, stop lines, zebras). The page loads it once, buckets it per tile, and a new `signals` tile stage draws it; a pure phase module drives the lamp colours (CPU instance colours, every 0.25 s) and the map dots.

**Tech Stack:** Python 3 + pyosmium + shapely (pipeline, pytest); vanilla ES modules + three.js WebGPU/WebGL2 (page, `node --test`); Playwright page tests in `tests/test_poc_webgpu_zuerich.py`.

**Spec:** [`docs/superpowers/specs/2026-12-11-zuerich-junctions-signals-design.md`](../specs/2026-12-11-zuerich-junctions-signals-design.md)

## Global Constraints

- Scope: stages 1 (Visible) and 2 (Switching) only. No red-light detection, no AI traffic, no stop/give_way markings, no tram phases.
- Do not touch the game's world export (`pipeline/osm.py world`, `region.PIPELINE_VERSION`) or anything outside `poc/webgpu-zuerich/`, `pipeline/traffic_osm.py`, `pipeline/tests/`, `tests/`, `CHANGELOG.md`.
- World coordinates: `x = E - origin.E`, `z = -(N - origin.N)`; frame cut bbox `8.470532,47.327428,8.611103,47.405198`.
- Rule numbers (verbatim from the spec): junction reach 30 m; head offset `w/2 + 0.6 m`; junction head at `r + 1 m`; ped heads join a set within 40 m; stop line 1.5 m before the head; axis tolerance 45°; zebra stripes 0.5 m / gap 0.5 m, 4 m deep, colour `#f2c200`; stop lines white; markings lifted 0.09 m (roads 0.06 m); car mast 3.4 m, ped mast 2.6 m; off-lamp colour `#14181e`; lamp refresh 0.25 s.
- Phase table (seconds, cycle 70): 0–1 axis0 redAmber; 1–27 axis0 green; 27–30 axis0 amber; 30–32 all red; 32–33 axis1 redAmber; 33–51 axis1 green; 51–54 axis1 amber; 54–56 all red; 56–66 ped green; 66–70 all red. Everything not named is red.
- The phases are invented: the README must say so.
- Memory: any OSM step runs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` where available; use `osmium extract -s simple`.
- No new npm/pip dependencies (`pyosmium`, `shapely`, `pyproj` are already in `pipeline/requirements.txt`).
- CHANGELOG entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- A `traffic.json` that is missing, empty or has malformed entries → page starts, draws no signals, one console warning (Task 3 test `parseTraffic_badDocument_isEmpty`, Task 6 page test with the file routed to 404).
- A signal on a bridge deck or a junction where a bridge meets the ground → no disc on the terrain under the deck; heads/lines on the deck height (Task 1 `test_junction_discs_skip_bridge_junctions`, Task 4 `signalParts_onBridgeDeck_usesDeckHeight`).
- A signal node with no junction within 30 m (mid-block ped light) → its own crossing set with heads for both directions (Task 1 `test_lone_signal_becomes_crossing_set`).
- Tile unload/reload → the signal meshes are released like other tile meshes and lamp updates skip unloaded tiles (Task 5 `signals_unloadedTile_isDroppedFromUpdates`).
- Clock wrap and negative offsets → `phaseAt` is periodic and never returns undefined (Task 2 `phaseAt_isPeriodic_andAlwaysDefined`).

---

### Task 1: OSM sidecar `traffic_osm.py`
**Files:** `pipeline/traffic_osm.py`, `pipeline/tests/test_traffic_osm.py`

**Interfaces:**
- Consumes: `osm_read` (`Way`, the `read` pass giving ways, shared nodes, way_nodes), `world_roads.build(ways, nodes, way_nodes, clip) -> (roads, junctions)`, `world_roads.keep(tags)`, `world_roads.width(tags)`, `geo.Frame`.
- Produces: `build(ways, nodes, way_nodes, signal_nodes, crossing_nodes, clip) -> (doc: dict, stats: dict)` where `doc` has keys `source, junctions, sets, heads, stopLines, zebras` exactly as in the spec's JSON; `signal_nodes`/`crossing_nodes` are lists of `(node_id, x, z, tags)`. CLI: `python pipeline/traffic_osm.py --pbf CUT --meta data/meta.json --out data/traffic.json`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_traffic_osm.py` with synthetic `Way` records (shapely lines in game coordinates), following `test_parks_osm.py`'s style:
  - `test_junction_discs_skip_bridge_junctions`: two ground roads crossing → one disc `[x, z, r]` with `r == widest/2 + 0.3`; the same with one way `bridge=yes` → no disc.
  - `test_signal_near_junction_joins_its_set`: a cross junction at (0,0), a signal node 20 m along the east arm → one set `kind == "junction"`, id = the junction node id, position (0,0); one head at x≈20 on the right-hand edge for traffic heading west (`|z| ≈ w/2 + 0.6`), `th` facing east.
  - `test_signal_at_junction_node_gives_one_head_per_inbound_approach`: signal on the junction node of a 4-arm two-way cross → 4 heads, each at distance `r + 1` from the centre; a oneway arm leaving the junction gets none (3 heads).
  - `test_axes_follow_the_widest_road`: primary road east–west, residential north–south → east/west heads `axis == 0`, north/south `axis == 1`.
  - `test_lone_signal_becomes_crossing_set`: a signal node 100 m from any junction on a two-way road → `kind == "crossing"`, 2 heads (both directions), `axis == 0`; with `traffic_signals:direction=forward` → 1 head.
  - `test_stop_line_sits_before_each_head`: per car head one stop line 1.5 m before it along the approach, `w == road w / 2` (two-way) and `== road w` (oneway).
  - `test_zebras_by_crossing_tags`: `crossing=marked|zebra|uncontrolled|traffic_signals` → zebra with `w == road w`, `th` along the road, `signal` true only for `traffic_signals`; `crossing=unmarked` and `crossing:markings=no` → none.
  - `test_signal_crossing_gets_two_ped_heads`: `crossing=traffic_signals` 25 m from a signalled junction → 2 heads `ped: true` in that junction's set; 60 m away → their own crossing set.
  - `test_outside_clip_is_dropped`.
- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_traffic_osm.py -q` → FAIL (module missing).
- [ ] **Step 3: Implement** `pipeline/traffic_osm.py`: module docstring with the CLI (as `parks_osm.py`); `classify_zebra(tags) -> bool | None`, `build(...)`, `read(pbf, frame)` (one `osmium.FileProcessor` pass collecting `highway=traffic_signals` and `highway=crossing` nodes plus what `osm_read` needs), `main(argv)` writing compact JSON (`separators=(",", ":")`, coordinates rounded to 0.1 m, `th` to 0.01 rad) and printing the counts to stderr: `signals N, sets J junction / C crossing, heads H (+P ped), stopLines S, zebras Z, discs D`. Distances "along the road" use shapely `project`; headings from the way's segment at the node.
- [ ] **Step 4: Run** the tests → PASS; run `python -m pytest pipeline/tests -q` → all PASS.
- [ ] **Step 5: Commit** `feat(pipeline): traffic sidecar for the Zürich PoC — signals, crossings, junction discs (#1578)`.

### Task 2: Phase module
**Files:** `poc/webgpu-zuerich/js/zuerich-signal-phase.js`, `tests/poc-zuerich-signal-phase.test.mjs`

**Interfaces:**
- Produces: `PHASES` (frozen array of `{ from, to, axis0, axis1, ped }`), `CYCLE = 70`, `setOffset(id: number) -> number` in `[0, CYCLE)`, `phaseAt(setId: number, t: number) -> { axis0, axis1, ped }` (values `'red'|'redAmber'|'green'|'amber'`, ped `'red'|'green'`), `lampStates(head: { axis, ped }, phase) -> { red, amber, green }` booleans (`redAmber` lights red and amber; ped heads use red/green only).

- [ ] **Step 1: Write the failing tests**: `phaseTable_matchesTheSpec` (each row of the Global Constraints table at its midpoint with offset 0, via an exported `phaseAtCycle(tc)`), `phaseAt_isPeriodic_andAlwaysDefined` (t = −1000, 0, 69.999, 70, 1e7: same as `t mod 70` and every field defined), `setOffset_isStable_andSpreads` (same id → same value; 100 ids → ≥ 20 distinct whole seconds), `lampStates_redAmber_lightsTwo`, `lampStates_pedHead_neverAmber`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-signal-phase.test.mjs` → FAIL.
- [ ] **Step 3: Implement** — no three.js, no DOM; `setOffset` a 32-bit integer hash of the id mod 70.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich signal phase table (#1578)`.

### Task 3: Traffic document parsing and tile buckets
**Files:** `poc/webgpu-zuerich/js/zuerich-traffic.js`, `tests/poc-zuerich-traffic.test.mjs`

**Interfaces:**
- Consumes: `tileOf(x, z, grid)`, `tileId(i, j)` from `zuerich-tile-grid.js`.
- Produces: `parseTraffic(doc) -> { junctions, sets, heads, stopLines, zebras }` (drops entries with non-finite numbers, unknown set ids, bad `axis`; missing doc → all empty); `bucketTraffic(parsed, grid) -> Map<tileId, { discs, heads, stopLines, zebras }>` (by each entry's own point; heads keep `set`); `setsById(parsed) -> Map<id, set>`.

- [ ] **Step 1: Write the failing tests**: `parseTraffic_badDocument_isEmpty` (undefined, `{}`, wrong types), `parseTraffic_dropsBrokenEntries`, `bucketTraffic_putsEachEntryInItsTile` (with `FIXTURE_GRID`), `bucketTraffic_outsideGrid_isDropped`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-traffic.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(poc): parse and bucket the Zürich traffic data per tile (#1578)`.

### Task 4: Signal meshes per tile and junction discs in the road surface
**Files:** `poc/webgpu-zuerich/js/zuerich-signal-mesh.js`, `poc/webgpu-zuerich/js/zuerich-roads.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `tests/poc-zuerich-signal-mesh.test.mjs`

**Interfaces:**
- Consumes: Task 3's bucket `{ discs, heads, stopLines, zebras }`; `bridges.surfaceAt(x, z)` (deck height or null) as in `roadTileSteps`; `spend`/`startStep` from `zuerich-step-work.js`; `addTileCell`; materials cache `materials.get(key, layer, make)`.
- Produces:
  - `discSurface(discs, groundAt) -> surface` (16-gon per disc, lifted 0.06 m, `zuerich-surface.js` shape) — appended by `roadTileSteps(roads, groundAt, bridges, materials, cell, lib, discs = [])` before the road mesh is built.
  - `signalParts(bucket, groundAt, bridges) -> { markings: surface, masts: [{x,y,z,h}], carHeads: [...], pedHeads: [...] }` (pure; `y` from `bridges.surfaceAt ?? groundAt`).
  - `function* signalTileSteps(bucket, groundAt, bridges, materials, cell, lib) -> THREE.Group` named `signals`, children `signal-markings`, `signal-masts`, `signal-housings`, `signal-lamp-red`, `signal-lamp-amber`, `signal-lamp-green`, `signal-ped-red`, `signal-ped-green`; `group.userData.heads` = the bucket's heads in instance order (with `set`, `axis`, `ped`).
  - `createTiledWorld({ ..., traffic })`: each tile record gets `data.traffic` = its bucket or an empty one; `DETAIL_STAGES` becomes `['terrain', 'roads', 'signals', 'rail', 'bridges', 'trees']`; `buildTile`'s `group.userData.signals` = the signals group's `userData` (or null).
  - `createSignalMarkingMaterial()` and `createSignalLampMaterial()` in `zuerich-materials.js` (marking: vertex colours, `polygonOffset`; lamp: unlit, `vertexColors`/instance colours).

- [ ] **Step 1: Write the failing tests** (fake `lib` as the other mesh tests do, e.g. `tests/poc-zuerich-bridge-steps.test.mjs`): `discSurface_isOneSixteenGonPerDisc` (16+1 vertices, radius r), `signalParts_zebraHasStripesAcrossTheRoad` (w 7 m → 7 stripes of 0.5 m with 0.5 m gaps, 4 m deep, yellow), `signalParts_stopLineIsWhite`, `signalParts_onBridgeDeck_usesDeckHeight`, `signalTileSteps_buildsNamedInstancedMeshes` (counts match heads), `signalTileSteps_emptyBucket_returnsEmptyGroup`, and in `tests/poc-zuerich-ground-steps.test.mjs`-style `buildTile_runsTheSignalsStage` (stage names include `signals`).
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-signal-mesh.test.mjs` → FAIL.
- [ ] **Step 3: Implement**; masts and heads instanced (one mesh per part per tile); every geometry `addTileCell`; yield via `spend('sample', n)` per 50 heads.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` → all PASS (build-budget and step tests included).
- [ ] **Step 5: Commit** `feat(poc): Zürich signal masts, stop lines, zebras and junction discs per tile (#1578)`.

### Task 5: Switching runtime, map dots, hooks, loading
**Files:** `poc/webgpu-zuerich/js/zuerich-signals.js`, `poc/webgpu-zuerich/js/zuerich-map.js`, `poc/webgpu-zuerich/js/zuerich-debug.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-signals.test.mjs`

**Interfaces:**
- Consumes: Task 2 `phaseAt`, `lampStates`; Task 3 `parseTraffic`, `bucketTraffic`; Task 4 `group.userData.signals`.
- Produces: `createSignals({ clock = () => performance.now() / 1000 }) -> { addTile(id, userData), removeTile(id), update(now), freeze(t|null), phase(setId), count(), lampAt(tileId, index), headsIn(box) -> [{x, z, colour}], nearest(x, z, reach = 60) -> { id, phase } | null }`. `update` recomputes at most every 0.25 s and writes instance colours (on = lamp colour, off = `#14181e`), setting `needsUpdate` on `instanceColor`. `window.__poc.signals = { count, phase, freeze, lampAt }`.

- [ ] **Step 1: Write the failing tests** (fake meshes with an `instanceColor` array): `signals_update_switchesLampsWithThePhase` (frozen at t with offset → green lamp on, red off; after +30 s the reverse), `signals_update_throttlesToQuarterSecond`, `signals_unloadedTile_isDroppedFromUpdates`, `signals_headsIn_givesMapColours` (amber for amber and redAmber), `signals_nearest_withinReach`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-signals.test.mjs` → FAIL.
- [ ] **Step 3: Implement** `zuerich-signals.js`; wire in `main.js`: `loadOptionalJson(`${DATA_URL}traffic.json`)` alongside the other frame files, `console.warn` once when it is missing, pass `bucketTraffic(parseTraffic(doc), index.tile)` to `createTiledWorld`, hook tile add/remove to `signals.addTile/removeTile`, call `signals.update()` per frame; `zuerich-map.js` draws `headsIn(shownBox)` as 3 px dots after the static layer on the minimap and the big map; the debug window adds a line `Ampel <id>: <axis0>/<axis1>/<ped>` for `nearest`; `__poc.reset()` releases a frozen clock.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` → all PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich traffic lights switch on an invented phase table (#1578)`.

### Task 6: Build the frame data, page tests, docs
**Files:** `poc/webgpu-zuerich/data/traffic.json`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1 CLI, Task 5 hooks.

- [ ] **Step 1: Build the data.** Commit and push the branch first. Then download `https://download.geofabrik.de/europe/switzerland-latest.osm.pbf` to a temp dir, `osmium extract -b 8.470532,47.327428,8.611103,47.405198 -s simple -o $TMP/cut.osm.pbf`, run `python pipeline/traffic_osm.py --pbf $TMP/cut.osm.pbf --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/traffic.json`. Expected: counts printed, file under 1.5 MB raw. If the download or extract is impossible in this environment, do **not** commit invented data: stop, leave the PR without `traffic.json`, and say so in the PR body (the page then draws no signals, by design).
- [ ] **Step 2: Write the failing page tests** in `tests/test_poc_webgpu_zuerich.py` (shared page, as the existing ones): `test_signals_drawn_at_limmatquai` (after `waitTiles()` at spot 1, `__poc.signals.count()` has `heads > 0`, `zebras > 0`, `discs > 0`), `test_signals_switch_when_clock_moves` (`freeze(t)` then `freeze(t + 30)` on one set → `lampAt` changes), and a `@fresh_page` `test_page_starts_without_traffic_json` (route `traffic.json` to 404 → page ready, `count().heads == 0`).
- [ ] **Step 3: Run** `python -m pytest tests/test_poc_webgpu_zuerich.py -k signals -q` (and the 404 test) → PASS, then the whole file including the fps check → PASS.
- [ ] **Step 4: Docs.** README: a section "Junctions and traffic lights (#1578)" — data source and the sidecar command, the counts from Step 1, the rules in short, **"the phase table is invented; Stadt Zürich publishes no signal plans"**, the table, the hooks; add `traffic.json` to the Tiles file table. CHANGELOG `[Unreleased]`: one player-facing entry, e.g. "**Zürich PoC**: junctions get **traffic lights** that switch, **yellow zebra crossings** and **stop lines**; the map shows the lights' colours."
- [ ] **Step 5: Commit** `feat(poc): Zürich traffic data for the whole frame, page tests and docs (#1578)` and push.
