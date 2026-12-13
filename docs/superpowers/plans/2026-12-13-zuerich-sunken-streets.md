# Zürich sunken streets between retaining walls (#1989) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A street that lies well below the houses beside it runs between vertical retaining walls with level ground on top, not in a trench of earth mounds, and the car cannot climb the bank.

**Architecture:** A node tool bakes the cuttings (road side runs whose bank is at least 3 m) from the committed tiles into `data/cuttings.json`. A cutting index answers the corridor shapes, the floor, the lift behind the wall, the car's ground and the collision rings. The terrain uses #1940's exact cut plus a vertex lift; a new tile stage draws the floor and the concrete walls.

**Tech Stack:** Vanilla ES modules, three.js (WebGPU/WebGL) in the page, `node --test` for pure modules, pytest + Playwright on the GPU browser.

**Spec (read first, it holds every rule and number):** `docs/superpowers/specs/2026-12-13-zuerich-sunken-streets-design.md`

## Global Constraints

- **Prerequisite: #1940 is merged.** This plan uses its `js/zuerich-clip.js` (`splitTriangle`), the `cut = { shapesAt }` form of `terrainSurfaceSteps`, `tunnels.shapesAt`, `tunnels.cuttingFloorAt`, `data/portals.json`, `zuerich-portal-heights.js` (`tileHeightAt`) and `createPortalConcreteMaterial`. Task 0 checks this. If any is missing, stop and report "blocked by #1940"; do not build a stand-in.
- Scope: `poc/webgpu-zuerich/` and `tests/`. The game, the tiler and `data/tiles/` stay as they are. No tiles are regenerated, nothing runs on agent-jobs.
- The only new data is `poc/webgpu-zuerich/data/cuttings.json`, written by `node poc/webgpu-zuerich/tools/cuttings.mjs` (seconds, reads committed files).
- Pure modules: no three.js, no DOM (fakes through `lib`, as the existing tests do).
- `CUTTING` constants exactly as the spec's table: `sample 2`, `probe 8`, `far 16`, `rise 3`, `keep 1.5`, `minLength 12`, `kerb 1.5`, `smooth 2`, `houseGap 0.5`, `minWall 0.3`, `coping 0.35`, `copingDepth 0.4`, `ring 0.4`, `cell 32`. Baked numbers 2 decimals.
- Drivable classes: `motorway, trunk, primary, secondary, tertiary, unclassified, residential, service, living_street` and the `*_link` of the first five. Skip roads with `bridge` or `area`.
- TDD, failing test first. `node --test tests/<file>` per task, `node --test tests/*.test.mjs` at the end.
- Browser: one test in `tests/test_poc_webgpu_zuerich.py` on the GPU browser (`PW_CDP_ENDPOINT`), in the foreground, never `run_in_background`, never SwiftShader. Push the branch before running it.
- Changelog: `poc/webgpu-zuerich/CHANGELOG.md`, not the root one. German line, then an indented `- en:` line. Time: `TZ=Europe/Zurich date '+%F %H:%M'`.
- Out of scope: embankments, rail cuttings, footpaths, #1983's wet patches, the portal itself, #1984. Do not touch `zuerich-rail*.js`, `zuerich-water.js`, `zuerich-portals.js`.

## Review Focus

- A dual carriageway (Tunnelstrasse is two OSM ways side by side): no wall may stand in the other carriageway. Test in Task 1 (`twin carriageways get no inner wall`).
- A side street climbing out of the cutting: the wall has a gap and the side street keeps its own ground. Test in Task 1 (`side street splits the wall`) and Task 2 (`groundAt` null on the side street).
- A road bridge over a cutting: a car on the deck stays on the deck. Test in Task 4 (`deck over a cutting wins`).
- A cutting that crosses a tile edge: both tiles lift the same grid points and draw the wall steps once. Test in Task 5 (`steps split by midpoint`) and Task 3 (`neighbour tiles lift the shared edge alike`).
- No `cuttings.json` (whole-slice page, old data): everything behaves as before. Test in Task 4 (`no cuttings, same ground`).

---

### Task 0: Check the prerequisite

**Files:** none (verification only)

- [ ] **Step 1:** `test -f poc/webgpu-zuerich/js/zuerich-clip.js && test -f poc/webgpu-zuerich/data/portals.json && grep -q shapesAt poc/webgpu-zuerich/js/zuerich-tunnels.js && grep -q cuttingFloorAt poc/webgpu-zuerich/js/zuerich-tunnels.js && grep -q createPortalConcreteMaterial poc/webgpu-zuerich/js/zuerich-materials.js && echo ok`
  Expected: `ok`. Anything else: stop, report "blocked by #1940", change nothing.

### Task 1: Cuttings from roads and terrain

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`

**Interfaces:**
- Consumes: `heightAt(x, z)` (any function), `tunnels.at(x, z)` and `tunnels.portals` (rings of `cls: 'hill'`) from #1940, `pointInRing` from `zuerich-geom.js`, `offsetPolyline` as the tunnel side walls use it.
- Produces: `export const CUTTING`; `export const DRIVABLE` (Set); `export function buildCuttings({ roads, buildings, heightAt, tunnels = null })` → `[{ id, road, hw, side, pts: [[x, z, floor, top], ...] }]`, sorted by `road`, then `side`, then first `x`; `id` = `${road}:${side}:${k}`; `export function wallPoint(cutting, k)` → `[x, z]`.

- [ ] **Step 1: Write the failing tests** (synthetic terrain functions, roads as `{ id, cls: 'residential', w: 8, pts }`):
  - `buildCuttings_roadInSevenMetreTrench_cuttingOnBothSides`: road along x from 0 to 100 at z 0; `h = |z| <= 6 ? 0 : 7`. Two cuttings, sides +1 and −1, each spanning x 0..100; every inner sample `floor ≈ 0`, `top ≈ 7` (±0.05).
  - `buildCuttings_plainHillside_none`: `h = z / 4`. Empty.
  - `buildCuttings_bankBelowRise_none`: trench 2.5 m deep. Empty.
  - `buildCuttings_bankDipsToTwo_continues`: 7 m trench except a 2 m deep stretch x 40..50: one cutting per side over the whole road.
  - `buildCuttings_shortRun_dropped`: trench only for x 40..50 (10 m): empty.
  - `buildCuttings_sideStreet_splitsTheWall`: a second road from (50, 0) to (50, −60): the side facing it (−1, towards −z) has no wall point within `4 + kerb` of x = 50, and two cuttings remain on that side.
  - `buildCuttings_twinCarriageways_noInnerWall`: two parallel roads at z 0 and z 6, trench `h = (z >= -6 && z <= 12) ? 0 : 7`: each road has exactly one cutting, on its outer side.
  - `buildCuttings_buildingAtKerb_dropsItsSamples`: a building ring touching the wall line at x 30..60: no wall point of that side within that range closer than `houseGap` to the ring.
  - `buildCuttings_ends_fallToTheGround`: the first and last sample's `top` equals `max(floor, heightAt(wallPoint))`.
  - `buildCuttings_tunnelSamples_skipped`: with a fake `tunnels.at` non-null for x 40..60, no sample lies there.
  - `buildCuttings_bridgeRoad_skipped`.
- [ ] **Step 2:** `node --test tests/poc-zuerich-cuttings.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement** by the spec section "Cutting data". Samples every `sample` m (`lineSamples` of `zuerich-tunnels.js`), floor/top from the raw samples, then smoothed (mean over ±`smooth` samples, clipped at the run ends), `bank` per the spec, hysteresis, drops, split, end samples, `minLength`. A side street test uses the other drivable roads' centre lines from the same `roads` list.
- [ ] **Step 4:** run the file → PASS.
- [ ] **Step 5:** commit `feat(poc): bake Zürich street cuttings from roads and terrain (#1989)`.

### Task 2: The cutting index

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`

**Interfaces:**
- Consumes: Task 1's cutting shape and `wallPoint`.
- Produces: `export function createCuttingIndex(cuttings = [])` → `{ cuttings, shapesAt(x, z), floorAt(x, z), liftAt(x, z, y), groundAt(x, z, heightAt), wallsNear(x, z, r), inBox(box) }`. `shapesAt` → `[{ ring, drops: () => true }]` (triangles, the same shape type as `tunnels.shapesAt`); `inBox(box)` → `[{ cutting, k }]`, the sample steps `k → k + 1` whose midpoint lies in the box.

- [ ] **Step 1: Write the failing tests** on the 7 m trench of Task 1 (built with `buildCuttings`):
  - `floorAt` at (50, 3) ≈ 0; at (50, 9) null (`hw 4 + kerb 1.5 = 5.5`).
  - `liftAt(50, 2, 0)` = 7 (inside `hw + kerb − 4 = 1.5`); `liftAt(50, 1, 0)` = 0; `liftAt(50, 10, 3)` = 7; `liftAt(50, 13, 3)` = 3 (beyond `hw + probe = 12`); `liftAt(50, 10, 9)` = 9.
  - `groundAt(50, 3, h)` = 0; `groundAt(50, 8, h)` = 7; `groundAt(50, 30, h)` null; on the side street of Task 1's test, `groundAt` null within its carriageway.
  - `wallsNear(50, 5, 2)` holds a ring lying between `lat 5.5` and `5.9` on the +z side; none where the wall is under `minWall`.
  - `shapesAt(50, 3)` non-empty and every ring contains (50, 3) or a neighbour step; `shapesAt(50, 30)` empty; `createCuttingIndex([])` answers empty/null everywhere and `liftAt` returns `y`.
  - `inBox` splits a cutting at a box edge by step midpoint, each step in exactly one of two adjacent boxes.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** with a `cell` grid of step quads (padded by `probe + 4`); `lat` from the nearest centre-line step, positive towards `side`; floor and top interpolated linearly along the step.
- [ ] **Step 4:** run → PASS. **Step 5:** commit `feat(poc): Zürich cutting index (#1989)`.

### Task 3: The data file and its tool

**Files:** `poc/webgpu-zuerich/tools/cuttings.mjs`, `poc/webgpu-zuerich/data/cuttings.json`, `tests/poc-zuerich-cuttings-data.test.mjs`

**Interfaces:**
- Consumes: `buildCuttings`; `tileHeightAt(index, readTile)` (#1940); `createTunnelIndex(tunnels, portals)`; the tiles' `roads` and `buildings` (rings).
- Produces: `data/cuttings.json` = `{ format: 'CUT1', cuttings }`; `export function rebuildCuttings(readFile)` in the tool module for the test.

- [ ] **Step 1: Write the failing data test:** `rebuildCuttings` deep-equals `data/cuttings.json`; 300 to 450 cuttings; total wall length (sum of step lengths) 8 to 13 km; a cutting of road 28675037 at least 30 m long whose highest `top − floor` is 6 to 8.5; no wall point lies inside a building ring of its tile; `neighbour tiles lift the shared edge alike`: for 20 grid points on the edge between tiles `7_6` and its east neighbour, `createCuttingIndex(cuttings).liftAt` gives the same value with either tile's heights.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** write the tool: roads deduplicated by `id` across tiles (a road crossing a tile edge appears in both; join by `origId` pieces in drawing order), buildings from every tile, tunnels and portals from `data/`. Run `node poc/webgpu-zuerich/tools/cuttings.mjs`, commit the JSON. If the counts land outside the ranges, report the measured numbers in the PR instead of tuning `CUTTING`.
- [ ] **Step 4:** run → PASS. **Step 5:** commit `feat(poc): data/cuttings.json for the Zürich streets (#1989)`.

### Task 4: World ground, walls and roads read the cuttings

**Files:** `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/js/zuerich-worldview.js`, `tests/poc-zuerich-tiled-world.test.mjs`

**Interfaces:**
- Consumes: `createCuttingIndex`.
- Produces: `createTiledWorld({ ..., cuttings })`; the view exposes `cuttings` (the index, like `tunnels`); `bridges.groundAt` = `tunnels.floorAt ?? tunnels.cuttingFloorAt ?? surfaceAt ?? cuttings.groundAt(x, z, field.heightAt) ?? field.heightAt`; `bridges.wallsNear` adds `cuttings.wallsNear(x, z, r)`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tiled-world.test.mjs`: `groundAt` in a cutting corridor is the floor; on the bench is the top; `deck over a cutting wins` (a fake bridge `surfaceAt` over the corridor is returned); `wallsNear` contains the cutting ring; `no cuttings, same ground` (without `cuttings`, `groundAt` equals today's chain at 50 random points).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement; `main.js` loads `data/cuttings.json` with `loadOptionalJson` next to `portals.json` and passes `cuttings?.cuttings ?? []`. If `zuerich-worldview.js` has a members list, add `cuttings`.
- [ ] **Step 4:** run → PASS. **Step 5:** commit `feat(poc): car ground and walls in Zürich street cuttings (#1989)`.

### Task 5: Terrain lift and the cutting meshes

**Files:** `poc/webgpu-zuerich/js/zuerich-terrain.js`, `poc/webgpu-zuerich/js/zuerich-cutting-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-terrain.test.mjs`, `tests/poc-zuerich-cutting-mesh.test.mjs`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: `createCuttingIndex` (`shapesAt`, `liftAt`, `floorAt`, `inBox`), `view.tunnels.shapesAt`, `createPortalConcreteMaterial`.
- Produces: `terrainSurfaceSteps(terrain, box, cut)` accepts `cut.liftAt(x, z, y)` (optional); `export function* cuttingTileSteps(index, box, materials, cell, lib)` → a Group with meshes `cutting-floor` (`roadSurface` material) and `cutting-walls` (`tunnel/concrete`, `castShadow` and `receiveShadow` true), or null when `inBox` is empty; `DETAIL_STAGES` = `['terrain', 'roads', 'rail', 'bridges', 'tunnels', 'cuttings', 'trees']`.

- [ ] **Step 1: Write the failing tests:**
  - terrain: with `liftAt` from the trench index, every grid vertex with `1.5 <= lat <= 12` has `y >= 7`; no triangle centroid lies in a corridor; without `liftAt` the positions equal today's.
  - cutting mesh: `steps split by midpoint` (two adjacent boxes draw every wall step exactly once between them); one wall quad per step with a wall of at least `minWall`, from `floor − 0.3` to `top + 0.35`, its normal pointing to the road; a coping face `0.4` deep behind; floor vertices at the step's floor.
  - tile mesh: update the stage-order assertion (`tests/poc-zuerich-tile-mesh.test.mjs:226`) to the new list; the roads stage lays a ribbon vertex in a corridor at `floor + 0.06`.
- [ ] **Step 2:** run the three files → FAIL.
- [ ] **Step 3: Implement.** `zuerich-tile-mesh.js`: the terrain stage passes `{ shapesAt: (x, z) => [...view.tunnels.shapesAt(x, z), ...view.cuttings.shapesAt(x, z)], liftAt: view.cuttings.liftAt }`; the roads stage's ground becomes `(x, z) => view.tunnels.cuttingFloorAt(x, z) ?? view.cuttings.groundAt(x, z, view.heightAt) ?? view.heightAt(x, z)`; new `cuttings` stage calls `cuttingTileSteps(view.cuttings, tile.box, materials, tile.cell, lib)` and adds the group if not null. Count wall and floor vertices against the step budget (`spend('vertex', n)`).
- [ ] **Step 4:** run the three files → PASS. **Step 5:** commit `feat(poc): Zürich retaining walls and level ground over street cuttings (#1989)`.

### Task 6: Browser check, docs, changelog

**Files:** `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** add `test_tunnelstrasse_runs_between_retaining_walls(poc_page)`: read the longest cutting of road 28675037 from `data/cuttings.json`; take its middle sample; `setPose` there along the road, `waitTiles`; through the page's world view (add a `__poc.groundAt(x, z)` hook beside `setPose` in `main.js` if none exists) assert: ground 1 m inside the wall line = sample floor ±0.15; ground 3 m behind the wall line ≥ floor + 4; the loaded tile group contains a mesh named `cutting-walls` (add a `__poc.meshNames()` hook if none exists).
- [ ] **Step 2:** push the branch, then run this test and `test_car_drives_through_ulmbergtunnel_both_ways` in the foreground with a generous timeout. Expected: both PASS.
- [ ] **Step 3:** README: a short "Street cuttings" paragraph (rule, `cuttings.json`, the tool after `portals.mjs` in the build commands). Changelog under `[Unreleased]`, `### Fixed`: e.g. „`<time>` Tiefliegende Strassen wie die **Tunnelstrasse** laufen jetzt zwischen **Stützmauern**, oben ist das Gelände eben; das Auto fährt nicht mehr die Böschung hinauf.“ with an indented `- en:` line.
- [ ] **Step 4:** `node --test tests/*.test.mjs` → all PASS. Commit `docs(poc): street cuttings in README and changelog (#1989)`, push.
