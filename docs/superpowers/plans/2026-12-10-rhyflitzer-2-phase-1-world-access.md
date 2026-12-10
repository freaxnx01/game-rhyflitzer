# Rhyflitzer 2 — Phase 1: World Access Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every world query game.js and the root modules make goes through one injected `WorldView` (`WV`), implemented by a Hochrhein world module outside game.js, with Rhyflitzer 1 behaving and looking exactly as before.

**Architecture:** A CPU-only **world fingerprint** (query values at fixed points plus a digest of all built geometry) is recorded on main first and is the identity gate of every later PR. Then a contract (`worldview.js`) and a facade (`WV`) wrap today's functions, callers outside the world-build region switch to `WV`, and only then are the implementations moved, leaf first, into `hochrhein-*.js` factories. The game.js world-build code stays in game.js (it draws meshes, which is Phase 2) and writes into the module's registries through short aliases. The world is created **once at load** (`const WV`, never reassigned); game state the world must read (era, future, pontoons, hideout, ramp) comes in as live getter hooks.

**Tech Stack:** Vanilla ES modules, three.js r187 (importmap), `node --test` for pure modules, Playwright/pytest browser tests (GPU browser via `PW_CDP_ENDPOINT`, see AGENT-NOTES).

**Spec:** `docs/superpowers/specs/2026-12-10-rhyflitzer-2-design.md` (phase 1, "World access"). Epic: #1802.

Line numbers below are game.js **as of origin/main df04f5af**; feature PRs move them, so every task also names the code by a unique text anchor. Find by the anchor, not the number.

## Global Constraints

- **Rhyflitzer 1 must stay graphically unchanged.** A red visual test in R1 blocks the step (spec, anti-goals).
- Every PR leaves `index.html` playable; behaviour identical. No CHANGELOG entry (nothing changes for the player).
- Buildless: no new framework, bundler or `package.json` content; three.js r187 via importmap, unchanged.
- Tests are never loosened. The fingerprint baseline (Task 1) is **never re-recorded** inside this phase; a diff in it is a bug in the PR.
- `game.js` gets many feature PRs: each task is one small PR that lands the same day. Branch `refactor/1802-<slug>` from main, title `refactor(world): …`, body says `Part of #1802`.
- New modules live at the **repo root** (`select_tests.py` treats only root `.js` as game files), named `worldview.js` and `hochrhein-*.js`, each pure (no three.js, no DOM) unless stated, each with `tests/<name>.test.mjs`.
- **Import name collision kills the module** (AGENT-NOTES memory: every browser test then times out at 240 s): an import must not reuse a top-level game.js name; when a function moves, delete its game.js declaration in the same commit.
- **TDZ hangs loading**: a top-level `const` used above its declaration stops the page at the loading screen. Aliases to moved code are declared right after the world object is created (Task 5 on: directly after `const L = WORLD && WORLD.format === 'MMW1'`), never at the old function's spot.
- Moves are **verbatim**: the body is copied byte for byte; only free references to game.js globals are replaced by the deps named in the task's Interfaces block.
- Run browser tests in the foreground with a generous timeout; push the branch before starting them.
- `gh` and `git push` run as `direnv exec ~/repos/github/freaxnx01/public <cmd>` (plain `gh` would pick the wrong login).
- Each task adds its new files to `tests/test-map.json` with that task's targeted tests, so `select_tests.py` picks them in CI.

## Review Focus

1. **Load order (TDZ).** A world query that runs during the top-level world build before an alias exists hangs the page. Expected: page reaches `#startbtn` in all fingerprint variants. Pinned by the fingerprint (Task 1) and by the order check in `tests/worldaccess.test.mjs` (Task 11).
2. **Live toggles.** Era (Ctrl+Y), future mode and pontoons change what `onBridge`/`roadSurfH` answer *after* the world is created; a hook that snapshots the value instead of reading it live keeps 1952 bridges in 2026. Expected: queries follow the toggle immediately. Pinned by node tests in Tasks 7 and 8 (flip the hook after creation) and the fingerprint's era/future variants.
3. **Below ground.** In the ring and rooms `groundAt`, `heliGroundAt` and `collidersNear` must answer for the active level (today the `LEVELS.onChange` swap of `OBB_GRID`). Expected: the car stands on the room floor and hits room walls. Pinned by node tests in Tasks 9 and 10; `test_hideout.py` gate.
4. **Worlds without layout or measured terrain** (hand-traced fallback, `?region=ehrendingen`, generated `?world=<hex>`): `L` or `REAL` is null and every query must still answer. Pinned by `hasLayout: false` / `real: null` node cases in Tasks 5, 7, 8 and the fingerprint's `hand` and `ehrendingen` variants; `test_world.py` gate in Task 11.
5. **New code written during the phase** by parallel feature PRs that calls `terrainH`/`groundH`/`LEVELS` directly outside the build region. Expected: CI says so. Pinned by the guard in `tests/worldaccess.test.mjs` (Task 4).

## Game state the world reads (passed in, not imported)

| game.js global | read by | how it reaches the world |
|---|---|---|
| `ERA.on` | `onBridge`, `surfH`, `discSurfH` | hook `eraOn()` |
| `FUTURE.on`, `FUTURE.decks` | `onBridge` | hooks `futureOn()`, `futureDecks()` |
| `PONTOON.decks` | `onBridge` | hook `pontoonDecks()` → iterable of decks |
| `HIDE` (built in the world build, includes `found` from localStorage) | `roofedAt`, `lidH`, `ceilingH`, `underHill`, `surfaceGroundH` | hook `hideout()` |
| `RAMP` (`let`, reassigned from anchors) | `surfaceGroundH` | hook `ramp()` |
| `P` (the player) | `caveInside()` | stays in game.js: `caveInside = () => WV.underHill(P.x, P.z, P.y)` |
| `PLATE.reach` (default of `nearestRoadPoint`) | `nearestRoadPoint` | no default in the module; callers pass `reach` |
| `levelY(LEVELS.id)` (rooms.js) | `heliGround` | imported by `hochrhein-ground.js` from `rooms.js` |
| `L`, `REAL`, `REGION`, `GEN`, `WORLD` | everything | the loaded data object (Task 11), given once to `createHochrheinWorld` |

Hooks are **getter functions called at query time**, so the world can be created before `ERA`/`FUTURE`/`HIDE` exist, exactly as today's function declarations already read them lazily.

## Hold on other game.js PRs (maintainer decision 2026-12-10)

While Tasks 3 and 4 land (they touch scattered lines across game.js), no other game.js PRs are dispatched or merged. The hold is short (both tasks land the same day) and is noted in the Task 3 and Task 4 issues. It lifts when Task 4 is merged.

## Not in this phase

World *data* reads (`ROADS`, `L.anchors`, `CPS`, `REGION.*`, `L.buildings`) stay as they are; the mesh-building world code (game.js lines ~440–3576) stays in game.js and is split in Phase 2; no `2/index.html` (R2 will pick its world with `?map=`, e.g. `/2/?map=zuerich`; `?world=` stays R1's generated worlds), no Zürich adapter (Phase 3 makes the PoC's view satisfy `WORLD_VIEW_MEMBERS`).

## File structure

| File | Responsibility | Task |
|---|---|---|
| `tests/test_world_fingerprint.py`, `tests/world_fingerprint/*.json` | identity gate: query values + geometry digest per variant | 1 |
| `worldview.js` | the contract: member list, `missingMembers`, `assertWorldView` | 2 |
| `hochrhein-view.js` | `hochrheinView(q)`: maps Hochrhein's query functions to the `WorldView` names | 2 |
| `hochrhein-terrain.js` | height model, 16 m mesh, cut/fit patch lookup | 5 |
| `hochrhein-surfaces.js` | road/stream/disc ribbon registries and their heights, roundabouts | 6 |
| `hochrhein-water.js` | `riverDist`, `openWaterAt` | 7 |
| `hochrhein-bridges.js` | hand + OSM bridge registry, `onBridge` | 8 |
| `hochrhein-ground.js` | `groundH` and its relatives, levels, cave, heli ground | 9 |
| `hochrhein-roads.js` | road segment grid, surface collider grid, `nearestRoadPoint` | 10 |
| `hochrhein-load.js`, `hochrhein-world.js` | load chain (region/generated/fallback, terrain); `createHochrheinWorld` assembles all | 11 |
| `tests/worldaccess.test.mjs` | source guards on game.js (no direct queries outside the build region, no import collisions, load order) | 2, 4, 11 |

---

### Task 1: World fingerprint — the identity gate

**Files:**
- Modify: `game.js` (debug hooks, next to `window.__mm.roadTop = (x, z) => roadTopH(x, z)`, ~6379)
- Create: `tests/test_world_fingerprint.py`, `tests/world_fingerprint/{hochrhein,hochrhein-era,hochrhein-future,hand,ehrendingen}.json`, `tests/test_r1_look.py`, `tests/r1_look/*.png` (8-10 fixed-view screenshot baselines)
- Modify: `tests/test-map.json`

**Interfaces:**
- Produces: `window.__mm.worldProbe() -> { points: Array<[x, z]>, rows: object[] }` and `window.__mm.geometryDigest() -> { [key: string]: [count, sx, sy, sz] }`. Task 2 rewrites `worldProbe` to call `WV` members only; its output must not change.

- [ ] **Step 1: Add `worldProbe()`** in game.js. Points: a 32 × 32 grid over `TGRID` (`x0 … x0 + GW`, `z0 … z0 + GD`, cell centres), plus every `L.anchors.landmarks` entry, the midpoint of every `OSM_BRIDGES` piece (or hand `BRIDGES`), every `KREISEL` centre, the `RAMP` centre and the `HIDE` portal when present. For each point and each `y` of `[undefined, terrainH + 0.5, terrainH − 3, 1e4]` one row with: `terrainH`, `groundH(x, z, y)`, `waterLevelAt(x, z, y)`, `openWaterAt`, `roadTopH`, `skyGroundH`, `heliGround`, `bridge` (`onBridge` hit → `[kind, index in its list, t]` or `null`), `nearestRoadPoint(x, z, undefined, 30)`, `roofedAt`, `ceilingH`. Numbers rounded to 1e-6, `-Infinity`/`null` kept as strings `"-inf"`/`null`.
- [ ] **Step 2: Add `geometryDigest()`**: `scene.traverse` (visible or not) over every object with `geometry.attributes.position`; key `"<traverse index>:<object.type>:<object.name || material.name>"`; value `[position.count, Σx, Σy, Σz]` rounded to 1e-3; an `InstancedMesh` adds the sum of its `instanceMatrix.array` as a fifth value.
- [ ] **Step 3: Write `tests/test_world_fingerprint.py`.** One page load per world: `hochrhein` (default page, measured terrain **not** blocked — unlike `test_smoke.py`), `hand` (`world_hochrhein.json` routed to 404, as `test_smoke.py::test_hand_traced_fallback`), `ehrendingen` (`?region=ehrendingen`). On the hochrhein page also record `hochrhein-era` (toggle as `test_era_toggle.py` does, via `window.__mm.era`) and `hochrhein-future` (as `test_future_mode.py` does). Probe right after `#startbtn` appears, before starting. With `RECORD_WORLD_FINGERPRINT=1` write the JSON files; without, compare: `assert got == baseline` per key, reporting the first 20 differing keys. Keys listed in the baseline's `"unstable"` array are skipped.
- [ ] **Step 4: Record twice on origin/main** (`RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q`, then once more into a scratch copy). Every key whose value differs between the two recordings goes into `"unstable"` (random props); list them in the PR body. Expected: only a handful, none of them a query row.
- [ ] **Step 5: Run the comparison** `python -m pytest tests/test_world_fingerprint.py -q` → PASS (3 page loads, allow 20 min).
- [ ] **Step 5b: Record the R1 look baselines (maintainer decision 2026-12-10).** `tests/test_r1_look.py` loads the default Hochrhein page on the GPU browser (`PW_CDP_ENDPOINT`, SwiftShader only as fallback), puts the camera at 8-10 fixed views via the debug hooks (e.g. start area, a Rhine bridge, Holzbrücke, a roundabout, village street, water edge, hillside terrain, era toggle on, future mode on), waits for arrival as in the animated-camera rule, and takes a PNG per view. With `RECORD_R1_LOOK=1` it writes `tests/r1_look/<view>.png` (committed); without, it compares per pixel with a small tolerance and fails with the view name. This is the R1 look gate from day 1, next to the geometry digest; Phase 2 reuses the same baselines. Never re-recorded inside Phases 1 and 2.
- [ ] **Step 6: Map and commit.** `tests/test-map.json`: `"game.js"` gains `test_world_fingerprint.py` and `test_r1_look.py` (check how game.js is mapped today and add, never replace). Commit `test(world): fingerprint of world queries and built geometry (#1802)`. Targeted gate: the fingerprint itself + `test_smoke.py::test_bundled_terrain_loads_without_upload`.

### Task 2: The WorldView contract and the `WV` facade

**Files:**
- Create: `worldview.js`, `hochrhein-view.js`, `tests/worldview.test.mjs`, `tests/hochrhein-view.test.mjs`, `tests/worldaccess.test.mjs`
- Modify: `game.js` (imports; `const WV` right after `const L = …` ~566; build-region markers; `__mm.ground/terrainAt/roadTop/worldProbe` through `WV`), `tests/test-map.json`

**Interfaces:**
- Produces (`worldview.js`):
  - `export const WORLD_VIEW_MEMBERS = ['id', 'box', 'grid', 'heightAt', 'groundAt', 'waterLevelAt', 'openWaterAt', 'roadTopAt', 'roadSurfaceAt', 'waterDist', 'coarseHeightAt', 'bridgeAt', 'skyGroundAt', 'heliGroundAt', 'roofedAt', 'underHill', 'ceilingAt', 'nearestRoadPoint', 'roadSegmentsNear', 'collidersNear', 'levels']`
  - `export function missingMembers(view, names = WORLD_VIEW_MEMBERS) -> string[]` (a function member must be `typeof 'function'`, others `!== undefined`)
  - `export function assertWorldView(view, names = WORLD_VIEW_MEMBERS) -> view` — throws `Error('WorldView lacks: a, b')`
  - JSDoc `@typedef GameWorldView`: `id: string`; `box: {x0, x1, z0, z1}`; `grid: {x0, z0, dx, dz, nx, nz, GW, GD}` (read-only); `heightAt(x, z) -> number` (the drawn terrain; PoC name); `groundAt(x, z, y?) -> number`; `waterLevelAt(x, z, y?) -> number|null`; `openWaterAt(x, z) -> number|null`; `roadTopAt(x, z) -> number`; `roadSurfaceAt(x, z) -> number` (the drawn ribbon, `-Infinity` off it); `waterDist(x, z) -> number` (m to the water edge, negative inside: today's `riverDist`); `coarseHeightAt(x, z) -> number` (the coarse terrain without cut troughs and road fits: today's `meshH`, which the map shade reads); `bridgeAt(x, z, y?) -> {b, t, osm?, fill?, pontoon?, future?}|null` (opaque to callers except `b.kind`, `t`); `skyGroundAt(x, z) -> number`; `heliGroundAt(x, z) -> number`; `roofedAt(x, z) -> boolean`; `underHill(x, z, y) -> boolean`; `ceilingAt(x, z) -> number|null`; `nearestRoadPoint(x, z, name, reach, oldOnly?) -> [x, z]|null`; `roadSegmentsNear(x, z, r) -> Iterable<{r, i}>`; `collidersNear(x, z, r) -> Iterable<collider>` (the **active level's** grid); `levels` (a `createLevels()` instance). The comment states that the PoC's `WorldView` (`poc/webgpu-zuerich/js/zuerich-worldview.js`) is the base and Phase 3 makes the Zürich view satisfy this list.
- Produces (`hochrhein-view.js`): `export function hochrheinView(q) -> GameWorldView`, where `q` = `{ id, box, grid, terrainH, groundH, waterLevelAt, openWaterAt, roadTopH, roadSurfH, riverDist, meshH, onBridge, skyGroundH, heliGround, roofedAt, underHill, ceilingH, nearestRoadPoint, roadSegmentsNear, collidersNear, levels }` (functions). Returns a frozen object of **delegating arrows** (`heightAt: (x, z) => q.terrainH(x, z)`, …) so q's functions may be declared later (TDZ-safe). The value members `id`, `box`, `grid`, `levels` are passed as thunks (`grid: () => TGRID`) and exposed as getters, because `TGRID` and `LEVELS` are declared after the place `WV` is created. Calls `assertWorldView` before returning.
- Produces (game.js): `const WV` — created exactly once, directly after `const L = WORLD && WORLD.format === 'MMW1' ? layoutFromWorld(WORLD) : null;` (~566: the first line where `REGION` is final and before any world query runs); the markers `// #1802 world build: begin` (above the hand-traced layout: the line `const S = 2.54; const W = …`) and `// #1802 world build: end` (directly above `await loadStage('cars');`).

- [ ] **Step 1: Write failing tests.** `tests/worldview.test.mjs`: `missingMembers({}, ['heightAt'])` deep-equals `['heightAt']`; a member that is a number where a function is listed counts as missing; `assertWorldView` throws `/WorldView lacks: heightAt/`; a full stub passes and is returned as-is. `tests/hochrhein-view.test.mjs`: with a `q` whose functions record their arguments, `view.heightAt(1, 2)` calls `q.terrainH(1, 2)`, `view.groundAt(1, 2, 3)` calls `q.groundH(1, 2, 3)`, `view.bridgeAt` → `q.onBridge`, `view.ceilingAt` → `q.ceilingH`, `view.waterDist` → `q.riverDist`, `view.coarseHeightAt` → `q.meshH`; `view.grid` returns what `q.grid()` returns at read time; replacing `q.terrainH` after creation changes the answer (delegation, not capture); a `q` missing `levels` throws. `tests/worldaccess.test.mjs` (reads game.js like `tests/source.mjs` does): **no import collision** — every name bound by a game.js `import { … }` (after `as`) is not also declared at column 0 as `function X(`, `const X =`, `let X =` or in a top-level `const a = …, X = …` list; and both build markers exist exactly once, begin before end.
- [ ] **Step 2: Run** `node --test tests/worldview.test.mjs tests/hochrhein-view.test.mjs tests/worldaccess.test.mjs` → FAIL (modules missing; markers missing).
- [ ] **Step 3: Implement** both modules; in game.js import them, add the markers, and create `const WV = hochrheinView({ … })` at the place named above. Wiring: `id: () => REGION.id`; `grid: () => TGRID`; `levels: () => LEVELS`; `box: () => …` from `TGRID` (`x0, x0 + GW, z0, z0 + GD`); `grid: TGRID`; `underHill: (x, z, y) => !!HIDE && LEVELS.isSurface() && roofedAt(x, z) && y < meshH(x, z) - 1` (the body of `caveInside`, with `P` as arguments); `roadSegmentsNear: (x, z, r) => gridQuery(ROAD_GRID, x, z, r)`; `collidersNear: (x, z, r) => gridQuery(OBB_GRID, x, z, r)`; `heliGround: (x, z) => heliGround(x, z)` (a lazy arrow: `heliGround` is a `const` declared later; the same for `roadTopH`); the rest by name. Change `caveInside` to `function caveInside() { return WV.underHill(P.x, P.z, P.y); }`. Point `__mm.ground`, `__mm.terrainAt`, `__mm.roadTop` and the whole of `worldProbe` at `WV` members.
- [ ] **Step 4: Run** the node tests → PASS; `node --test tests/*.test.mjs` → all PASS.
- [ ] **Step 5: Gate.** `python -m pytest tests/test_world_fingerprint.py tests/test_debug.py tests/test_hideout.py -q` → PASS (the probe now reads through `WV`: an identical fingerprint proves the facade maps every name correctly).
- [ ] **Step 6: Commit** `refactor(world): WorldView contract and the WV facade (#1802)`; test-map: `worldview.js`, `hochrhein-view.js` → `test_world_fingerprint.py`.

### Task 3: Game systems use `WV` — part A (vehicles, physics, jumps, water)

**Files:**
- Modify: `game.js` from the `// #1802 world build: end` marker down to, not including, the line starting `const CURRENT_SEL =` (~7216)

**Interfaces:**
- Consumes: `WV` (Task 2).
- Produces: no direct world query in that range. Mapping (mechanical, one name at a time): `terrainH(` → `WV.heightAt(`; `groundH(` → `WV.groundAt(`; `waterLevelAt(` → `WV.waterLevelAt(`; `openWaterAt(` → `WV.openWaterAt(`; `onBridge(` → `WV.bridgeAt(`; `skyGroundH(` → `WV.skyGroundAt(`; `heliGround(` → `WV.heliGroundAt(` (delete the `const heliGround` line ~5579 only after Step 3 shows no caller left, and change the facade wiring to the moved body: `heliGround: (x, z) => LEVELS.isSurface() ? skyGroundH(x, z) : levelY(LEVELS.id)`); `roofedAt(` → `WV.roofedAt(`; `ceilingH(` → `WV.ceilingAt(`; `roadTopH(` → `WV.roadTopAt(`; `roadSurfH` → `WV.roadSurfaceAt`; `riverDist` → `WV.waterDist`; `meshH` → `WV.coarseHeightAt`; `gridQuery(ROAD_GRID, ` → `WV.roadSegmentsNear(`; `gridQuery(OBB_GRID, ` → `WV.collidersNear(`; `LEVELS.` → `WV.levels.`; `TGRID.` → `WV.grid.`. The mapping applies to bare references too, not only calls (`{ terrainAt: terrainH, waterAt: openWaterAt, roadAt: roadSurfH }` in the patrol, `dist: riverDist` in `pontoonEnv`). A line containing `window.__mm.` is a debug hook that inspects Hochrhein internals for the tests and is left as is (except `worldProbe`, `ground`, `terrainAt`, `roadTop`, which Task 2 already routes through `WV`).

- [ ] **Step 1: Replace** with a scripted, range-limited substitution (e.g. `awk` between the two anchors), then read the diff: every changed line is one of the mappings above, nothing else.
- [ ] **Step 2: Check** with the guard regex of Task 4, restricted to the range and skipping `window.__mm.` lines → no hit.
- [ ] **Step 3: Run** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 4: Gate (push first).** `python -m pytest tests/test_world_fingerprint.py tests/test_vehicles.py tests/test_heli.py tests/test_on_foot.py tests/test_underwater.py tests/test_hideout.py tests/test_pontoon.py tests/test_jump.py -q` → PASS.
- [ ] **Step 5: Commit** `refactor(world): vehicles, jumps and water ask WV (#1802)`. Land the same day (this diff touches many scattered lines).

### Task 4: Game systems use `WV` — part B, root modules, and the guard

**Files:**
- Modify: `game.js` from `const CURRENT_SEL =` to the end of file; the root-module call sites: `createKnock({ … terrainH, … })` (~2413, build region: leave it) — the ones **outside** the build region: `buildRunwayMarks((x, z) => terrainH(x, z), (x, z) => [(x - TGRID.x0) / 20, …])` (~8893) and the delivery glue `for (const { r, i } of gridQuery(ROAD_GRID, x, z, DELIV.nameRadius))` (~7098)
- Modify: `tests/worldaccess.test.mjs`

**Interfaces:**
- Consumes: the mapping of Task 3.
- Produces: the guard — outside the two build markers, on every line that does not contain `window.__mm.`, game.js has **no** reference (call or bare, not a member `.x` and not an object key `x:`) matching `/(?<![.\w])(terrainH|groundH|surfaceGroundH|meshH|waterLevelAt|openWaterAt|onBridge|skyGroundH|lidGround|heliGround|roofedAt|ceilingH|roadTopH|roadSurfH|riverDist|nearestRoadPoint)\b(?!\s*:)/`, nor `/gridQuery\(\s*(ROAD_GRID|OBB_GRID)/`, `/(?<![.\w])LEVELS\./` or `/(?<![.\w])TGRID\./`; definitions (`function X(` / `const X =`) are not exempt. Root modules are unchanged: they already take the query as a dependency (`knock.js` `deps.terrainH`, `planemesh.js` `buildRunwayMarks(terrainH, groundUV, material)`, `delivery.js` `nearestNamedRoad` glue); only the values passed in change to `WV.heightAt`, `WV.grid`, `WV.roadSegmentsNear`.

- [ ] **Step 1: Write the guard test** `game systems outside the world build ask WV only` in `tests/worldaccess.test.mjs`, printing every offending line number and text.
- [ ] **Step 2: Run** `node --test tests/worldaccess.test.mjs` → FAIL, listing exactly the part-B lines (if a part-A line shows up, a feature PR added it since Task 3: fix it here too).
- [ ] **Step 3: Replace** part B with the Task 3 mapping; pass `WV.heightAt`/`WV.grid` to `buildRunwayMarks`, `WV.roadSegmentsNear` in the delivery glue.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5: Gate.** `python -m pytest tests/test_world_fingerprint.py tests/test_plane.py tests/test_delivery.py tests/test_navi.py tests/test_autopilot.py tests/test_debug.py tests/test_minimap.py tests/test_multiplayer_below.py -q` → PASS.
- [ ] **Step 6: Commit** `refactor(world): every game system asks WV, guarded (#1802)`. Add one paragraph to `AGENT-NOTES.md`, section `## World access goes through WV (#1802)`: game systems call `WV.*`; only the code between the build markers may use the Hochrhein internals; the fingerprint test is the identity gate and is never re-recorded to make a refactor green.

### Task 5: Move the terrain into `hochrhein-terrain.js`

**Files:**
- Create: `hochrhein-terrain.js`, `tests/hochrhein-terrain.test.mjs`
- Modify: `game.js`: remove `vnoise`, `fbm` (~539–540), `realH` (~732), `meshH` (~735), `terrainH` (~826), `unfittedH`, `baseH` (~855) and the declarations `TGRID`, `CUT_N`, `CUT_CELLS`, `CUT_BASE`, `CUT_FLIPS`, `FIT_N`, `FIT_CELLS`; `sm` moves too (exported, the game.js `const sm` deleted).

**Interfaces:**
- Produces: `export function createTerrain({ sdf, real, hasLayout, handFallback, riverDist, scale }) -> Terrain`, with `Terrain = { grid, CUT_N: 16, FIT_N: 4, cutCells: Map, cutBase: Map, cutFlips: Map, fitCells: Map, realH(x, z), baseH(x, z), meshH(x, z), terrainH(x, z), unfittedH(x, z) }`. `grid` is `terrainGrid(sdf)` from world.js (lazy `grid.h` cache kept as today). `riverDist` is a dependency function (game.js's until Task 7); `scale` is today's `S` (2.54) for the made-up hills; `hasSdf` is `!!sdf`. Also `export const sm`.
- game.js, directly after `const L = WORLD && …`: `const HT = createTerrain({ … })` and the aliases `const TGRID = HT.grid, CUT_N = HT.CUT_N, CUT_CELLS = HT.cutCells, …, terrainH = HT.terrainH, meshH = HT.meshH, baseH = HT.baseH, unfittedH = HT.unfittedH`. Build code is untouched; `yieldBaseH`, `patchGround`, `gradedH`, `buildFit`, `sealFitEdges` stay in game.js (they build).

- [ ] **Step 1: Write failing tests** (pure, small fixtures: `sdf` `{x0: 0, z0: 0, step: 8, w: 4, h: 4, data}` so `grid` is 2 × 2 cells; check `terrainGrid` for the field names it produces): `meshH interpolates a linear base exactly` (base via `real` = null, `hasLayout` true, `handFallback` false → `baseH` 0; use a stub by passing `real` with `data` laid out as `x + 2z` and assert `meshH(8, 8) === 24` within 1e-9); `terrainH reads a 1 m cut patch where one is set` (`cutCells.set('0,0', new Float32Array(17 * 17).fill(5))` → `terrainH(3, 3) === 5`, and the neighbouring cell answers `meshH`); `terrainH reads the 4 m fit only where no cut patch is`; `terrainH outside the grid is baseH`; `baseH is flat 0 in a laid-out region without measured terrain unless it is hand-traced` (`real: null, hasLayout: true, handFallback: false` → 0); `the hand-traced hills are flat at the river` (`hasLayout: false`, `riverDist` → −10 → 0).
- [ ] **Step 2: Run** `node --test tests/hochrhein-terrain.test.mjs` → FAIL.
- [ ] **Step 3: Move** the functions verbatim; free names map to: `REAL` → `real`, `L` → `hasLayout`, `REGION.handFallback` → `handFallback`, `SDF` (truthiness only) → `!!sdf`, `S` → `scale`, `riverDist` → `riverDist`. Add the aliases in game.js; delete the moved declarations; import `createTerrain, sm` (check the collision test).
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5: Gate incl. R1 look** (the terrain mesh, the cut troughs and the 4 m fit are drawn from these heights): `python -m pytest tests/test_world_fingerprint.py tests/test_road_profiles.py tests/test_tlm_heights.py tests/test_underpass.py tests/test_road_underpass.py tests/test_bridge_ends.py tests/test_era_toggle.py tests/test_baked_ao.py -q` → PASS. The fingerprint's geometry digest is the look gate: any changed vertex fails it.
- [ ] **Step 6: Commit** `refactor(world): terrain heights live in hochrhein-terrain.js (#1802)`; test-map: `hochrhein-terrain.js` → the Step 5 files.

### Task 6: Move the drawn surfaces into `hochrhein-surfaces.js`

**Files:**
- Create: `hochrhein-surfaces.js`, `tests/hochrhein-surfaces.test.mjs`
- Modify: `game.js`: remove `KREISEL`, `SURF_GRID`, `STREAM_GRID`, `DISC_GRID`, `registerSurface`, `roadSurfH`, `roadTopH`, `discSurfH`, `streamH`, `streamNameAt`, `segS`, `surfH` (~1134–1155)

**Interfaces:**
- Consumes: `Terrain.terrainH` (Task 5).
- Produces: `export function createSurfaces({ terrainH, eraOn }) -> Surfaces`, `Surfaces = { kreisel: [], surfGrid, streamGrid, discGrid, registerSurface(sf, grid = surfGrid) -> sf, surfH(grid, x, z, hits?) -> number, roadSurfH(x, z), roadTopH(x, z), discSurfH(x, z), streamH(x, z), streamNameAt(x, z) -> string, segS(pts, i, x, z) }`. `eraOn` is a getter, read on every call. game.js aliases the same names right after `HT` (aliases `HT`, `HS`, `HWA`, `HB`, `HG`, `HR` are free top-level names as of df04f5af): `const HS = createSurfaces({ terrainH: HT.terrainH, eraOn: () => ERA.on })`, `KREISEL = HS.kreisel`, …

- [ ] **Step 1: Write failing tests:** `a registered strip answers its height between its edges` (one 2-point strip with left/right heights per the format `registerSurface` expects — read `surfH` for the fields, e.g. `{ pts, hw, l, r }` — assert the mid height within 1e-9 and `-Infinity` 5 m off it); `a modern strip vanishes while the era is on, live` (create with `let era = false; eraOn: () => era`, height present, set `era = true`, now `-Infinity`); `roadTopH is the higher of terrain and ribbon`; `a disc answers inside its radius only`; `streamNameAt names the stream within its half width`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Move** verbatim (`ERA.on` → `eraOn()`), add aliases, delete the declarations. **Step 4:** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5: Gate incl. R1 look:** `python -m pytest tests/test_world_fingerprint.py tests/test_kreisel.py tests/test_deck_end_discs.py tests/test_dual_carriageway.py tests/test_junction_taper.py tests/test_zuercherstrasse_junction.py tests/test_era_toggle.py "tests/test_smoke.py::test_wheels_do_not_sink_into_the_road" -q` → PASS.
- [ ] **Step 6: Commit** `refactor(world): road, stream and disc surfaces live in hochrhein-surfaces.js (#1802)`.

### Task 7: Move the water into `hochrhein-water.js`

**Files:**
- Create: `hochrhein-water.js`, `tests/hochrhein-water.test.mjs`
- Modify: `game.js`: remove `riverDist` (~534), `openWaterAt` (~1132); `SDF`, `WATER` become aliases

**Interfaces:**
- Consumes: `Surfaces.streamH`, `Surfaces.roadSurfH` (Task 6).
- Produces: `export function createWater({ layout, real, river, isSurface, streamH, roadSurfH }) -> Water`, `Water = { sdf: sampler|null, index: waterIndex|null, riverDist(x, z), openWaterAt(x, z) -> number|null }`. `river` is the hand layout's `RIVER` (`{hw, pts}`), used only without `layout`; `isSurface` is a getter (until Task 9: `() => LEVELS.isSurface()`). game.js: `const HWA = createWater({ … })` next to `HT`; `createTerrain` now receives `riverDist: (x, z) => HWA.riverDist(x, z)` (a lazy arrow: `HT` is created before `HWA`, whose `streamH`/`roadSurfH` come from `HS`).

- [ ] **Step 1: Write failing tests:** `riverDist uses the SDF when there is a layout` (1-cell SDF with value −10 → −10); `riverDist falls back to the hand river polyline minus its half width` (`layout: null`, river `{hw: 5, pts: [[0,0],[100,0]]}` → `riverDist(50, 8) === 3`); `open water is the polygon level inside the river` (layout + real, water ring level 2.5); `open water is null below the surface level, live` (`isSurface` flips to false → null); `a stream counts as water only off the roads` (`streamH` 1, `roadSurfH` 2 → null; `roadSurfH` −Infinity → 1).
- [ ] **Step 2–4:** run FAIL, move verbatim (`SDF` → `sdf`, `WATER` → `index`, `L` → `layout`, `REAL` → `real`, `RIVER` → `river`, `LEVELS.isSurface()` → `isSurface()`), aliases, `node --test tests/*.test.mjs` PASS.
- [ ] **Step 5: Gate incl. R1 look** (water polygons and the carved river bed read these): `python -m pytest tests/test_world_fingerprint.py tests/test_underwater.py tests/test_water_seams.py tests/test_fridolinsinsel.py "tests/test_smoke.py::test_osm_rhine_splash_and_overpass" "tests/test_smoke.py::test_sissle_visible_along_its_course" "tests/test_world.py::test_stream_with_a_repeated_point_has_no_nan_water" -q` → PASS.
- [ ] **Step 6: Commit** `refactor(world): river and open water live in hochrhein-water.js (#1802)`.

### Task 8: Move the bridge registry into `hochrhein-bridges.js`

**Files:**
- Create: `hochrhein-bridges.js`, `tests/hochrhein-bridges.test.mjs`
- Modify: `game.js`: remove `BRIDGES`' per-bridge setup loop, `bridgeLocal`, `bridgeProfile`, `ownsEnd`, `inHeroDeck`, `onBridge` (~494–531) and the declarations `OSM_BRIDGES`, `BRIDGE_GRID`, `RAIL_DECKS`. The bridge **building** (the `for (const r of L.bridges)` loop, `buildStoneChain`, `seatGenericEnds`, `fillTlmDecks`, `fillBridgeHeights` …) stays in game.js and pushes into the registry.

**Interfaces:**
- Produces: `export function createBridges({ hasLayout, hand, eraOn, futureOn, futureDecks, pontoonDecks }) -> Bridges`, `Bridges = { hand, osm: [], railDecks: [], grid, bridgeLocal(b, x, z) -> [t, s], bridgeProfile(b, t), onBridge(x, z, y?) -> hit|null }`. `hand` is the hand-traced `BRIDGES` array (the module fills `len, ux, uz, rot` as the loop did; in game.js `BRIDGES` is a `let` set to `[]` when `L` exists — keep that assignment working by passing `hand: L ? [] : BRIDGES`). Hooks are getters; `pontoonDecks()` returns `[...PONTOON.decks.values()].map((e) => e.deck)`. Imports `pontoonHit` from `pontoon.js` and `nearestOnPolyline, endFrame, pastEnd, bridgeAccepts, bridgeSurfaceAt` from `world.js`.

- [ ] **Step 1: Write failing tests:** `a hand bridge holds a point on its deck and 2 m past its ends` (`hasLayout: false`, one bridge `a: [0,0], b: [100,0], hw: 4, deck: 7, ramp: 40` → hit at `(50, 1)` with `t ≈ 50`, null at `(50, 5)`); `an OSM deck only counts from 1.5 m below its surface` (one generic piece with `h0 = h1 = 10` in `osm` + `grid` → hit for `y` 9, null for `y` 8, hit for `y` undefined); `a modern deck vanishes while the era is on, live`; `a pontoon deck wins over everything` (stub `pontoonDecks` returning a deck `pontoonHit` accepts — build it with `pontoon.js`'s own helpers as `tests/pontoon.test.mjs` does); `future decks count only while the future is on` (hit carries `future: true`).
- [ ] **Step 2–4:** run FAIL, move verbatim (`L` → `hasLayout`, `ERA.on` → `eraOn()`, `FUTURE.on`/`FUTURE.decks` → hooks, `PONTOON.decks.values()` loop → `pontoonDecks()`), aliases `OSM_BRIDGES = HB.osm`, `BRIDGE_GRID = HB.grid`, `RAIL_DECKS = HB.railDecks`, `onBridge = HB.onBridge`, `bridgeLocal`, `bridgeProfile`; PASS.
- [ ] **Step 5: Gate incl. R1 look** (decks, rails, abutments and the Holzbrücke are drawn from these objects): `python -m pytest tests/test_world_fingerprint.py tests/test_holzbruecke.py tests/test_fridolinsbruecke.py tests/test_a3_bridge_stein.py tests/test_bridge_ends.py tests/test_future_rhine_crossings.py tests/test_switches.py tests/test_suedspange.py -q` → PASS, then `tests/test_pontoon.py tests/test_kaistenberg_decks.py` → PASS.
- [ ] **Step 6: Commit** `refactor(world): the bridge registry lives in hochrhein-bridges.js (#1802)`.

### Task 9: Move ground, levels, cave and heli ground into `hochrhein-ground.js`

**Files:**
- Create: `hochrhein-ground.js`, `tests/hochrhein-ground.test.mjs`
- Modify: `game.js`: remove `roofedAt`, `underLid`, `lidH`, `ceilingH`, `skyGroundH`, `lidGround`, `waterLevelAt` (~1120–1130), `LEVELS`/`groundH`/`surfaceGroundH` and `LEVELS.register('surface', …)` (~1156–1172); the facade's `heliGround` and `underHill` arrows

**Interfaces:**
- Consumes: Terrain, Surfaces, Water, Bridges (Tasks 5–8).
- Produces: `export function createGround({ terrain, surfaces, water, bridges, hasRealLayout, surfaceColliders, hideout, ramp }) -> Ground`, `Ground = { levels, groundH(x, z, y?), surfaceGroundH(x, z, y?), skyGroundH(x, z), lidGround(x, z), waterLevelAt(x, z, y?), heliGround(x, z), roofedAt(x, z), underLid(x, z), lidH(x, z), ceilingH(x, z), underHill(x, z, y) }`. `levels = createLevels()` is created **inside** and the surface level registered there (`{ groundAt: surfaceGroundH, colliders: surfaceColliders }`); `hideout()` and `ramp()` are getters; `heliGround` imports `levelY` from `rooms.js`; `pontoonSurfaceAt` from `pontoon.js`, `bedDepth` from `underwater.js`, `waterSurface` and `caveRoofed`/`ceilingAt` from their current modules. Water's `isSurface` hook becomes `() => HG.levels.isSurface()` (lazy). game.js aliases `LEVELS = HG.levels`, `groundH`, `surfaceGroundH`, … for the build region only; `SURFACE_GRID` stays the initial `OBB_GRID` until Task 10.

- [ ] **Step 1: Write failing tests** (fakes for terrain/surfaces/water/bridges as plain objects): `on a deck the ground is the deck surface`; `on an abutment the ground is the higher of fill and road`; `in the river the ground is the level minus the bed depth` (`water.riverDist` −20, level 2 → `2 - bedDepth(-20)`); `on the roundabout apron the ground is its base plus 0.375`; `on the ramp the ground climbs linearly, live` (`ramp` getter changed after creation is honoured); `below the surface groundH asks the active level` (register a level `'ring'` with `groundAt: () => -50`, `levels.set('ring')` → −50; `waterLevelAt` → null); `heli ground below the surface is the level's floor` (`levelY` of that id); `without a hideout nothing is roofed and nothing is under the hill`.
- [ ] **Step 2–4:** run FAIL, move verbatim (`HIDE` → `hideout()`, `RAMP` → `ramp()`, `L && REAL` → `hasRealLayout`, `WATER.levelAt` → `water.index.levelAt`), aliases, facade wiring now `groundH: HG.groundH`, `heliGround: HG.heliGround`, `underHill: HG.underHill`, `levels: HG.levels`; PASS.
- [ ] **Step 5: Gate:** `python -m pytest tests/test_world_fingerprint.py tests/test_hideout.py tests/test_heli.py tests/test_jump.py tests/test_enter_6c_ground.py tests/test_multiplayer_below.py tests/test_room_geometry_leak.py tests/test_underwater.py -q` → PASS.
- [ ] **Step 6: Commit** `refactor(world): ground, levels and the cave live in hochrhein-ground.js (#1802)`.

### Task 10: Move roads and colliders into `hochrhein-roads.js`

**Files:**
- Create: `hochrhein-roads.js`, `tests/hochrhein-roads.test.mjs`
- Modify: `game.js`: the declarations `let OBB_GRID = makeGrid(32); const ROAD_GRID = makeGrid(32);` (~180), the road-grid fill loop `for (const r of ROADS) for (let i = 0; i < r.pts.length - 1; i++) gridAddSegment(ROAD_GRID, …)` (~569), `nearestRoadPoint` (~3112), the `OBB_GRID = LEVELS.colliders;` line in `LEVELS.onChange` (~4129)

**Interfaces:**
- Produces: `export function createRoads() -> Roads`, `Roads = { roadGrid, surfaceColliders, addRoads(roads), roadSegmentsNear(x, z, r) -> Iterable<{r, i}>, nearestRoadPoint(x, z, name, reach, oldOnly = false) -> [x, z]|null }` (`addRoads` pads each segment by `r.w / 2 + 2` as today; `reach` has **no default** — every caller passes it; where a call relied on `PLATE.reach`, pass `PLATE.reach`). World assembly: `collidersNear: (x, z, r) => gridQuery(HG.levels.colliders, x, z, r)`, so the `OBB_GRID` swap in `LEVELS.onChange` is deleted and build-region uses of `OBB_GRID` (pushing colliders) alias `HR.surfaceColliders`. `createGround` receives `surfaceColliders: HR.surfaceColliders`.

- [ ] **Step 1: Write failing tests:** `nearestRoadPoint projects onto the nearest segment within reach` (road `[[0,0],[100,0]]`, `w` 6 → `(40, 5)` gives `[40, 0]`; `(40, 50)` with reach 30 gives null); `a wanted name wins, else any road`; `oldOnly skips modern roads`; `roadSegmentsNear returns {r, i} for each segment near the point`; and in `tests/hochrhein-ground.test.mjs`: `collidersNear follows the active level` (surface grid has `a`, a `'ring'` level grid has `b`; after `levels.set('ring')` only `b`).
- [ ] **Step 2–4:** run FAIL, move verbatim, aliases (`ROAD_GRID = HR.roadGrid` for the build region), PASS.
- [ ] **Step 5: Gate:** `python -m pytest tests/test_world_fingerprint.py tests/test_building_collision.py tests/test_tree_collision.py tests/test_plattform_car.py tests/test_delivery.py tests/test_navi.py tests/test_street_labels.py tests/test_hideout.py -q` → PASS.
- [ ] **Step 6: Commit** `refactor(world): road grid and colliders live in hochrhein-roads.js (#1802)`.

### Task 11: Load once, assemble once — `createHochrheinWorld`

**Files:**
- Create: `hochrhein-load.js`, `hochrhein-world.js`, `tests/hochrhein-load.test.mjs`, `tests/hochrhein-world.test.mjs`
- Modify: `game.js`: the load chain from `let WORLD = null;` to `const L = WORLD && WORLD.format === 'MMW1' ? layoutFromWorld(WORLD) : null;` (~552–566); the separate `create*` calls and the facade call (Tasks 2–10) become one `createHochrheinWorld` call; `tests/worldaccess.test.mjs`; `AGENT-NOTES.md`

**Interfaces:**
- Produces (`hochrhein-load.js`): `export async function loadHochrheinData({ search, href, fetch, idbGet, parseMmh, regions }) -> { region, regionFallback, gen, world, worldGone, real, realSrc, layout }` — the current chain verbatim: generated world (`worldIdFromQuery`, `loadGenerated`, gone → Hochrhein), else the region's world file, else fallback to Hochrhein unless `handFallback`; terrain from IndexedDB (`region.idbKey`, `realSrc 'uploaded'`) else `gen.terrain` or the region's `.mmh` (`'bundled'`); `layout = layoutFromWorld(world)` when `world.format === 'MMW1'`. `parseMmh` and `idbGet` stay in game.js (the upload buttons use them) and are passed in. `loadStage('terrain')` stays in game.js between two awaited halves only if needed for the loading screen: split into `loadHochrheinWorldFile(...)` and `loadHochrheinTerrain(...)` if `loadStage` must run between them (it must: keep the stage order).
- Produces (`hochrhein-world.js`): `export function createHochrheinWorld(data, hooks) -> HochrheinWorld`, `hooks = { eraOn, futureOn, futureDecks, pontoonDecks, hideout, ramp, handRiver, handBridges }`, `HochrheinWorld = { terrain, surfaces, water, bridges, ground, roads, view }`; `view = hochrheinView({...})` built from the parts (`id: data.region.id`). It is the only place that wires parts to each other.
- game.js: `const HW = createHochrheinWorld(HDATA, { … }); const WV = HW.view;` directly after the loaded data, followed by the build-region aliases of Tasks 5–10 in one block. `WV` is the world for this page load: it is never reassigned, there is no switch at runtime (spec: world chosen per page load).

- [ ] **Step 1: Write failing tests:** `hochrhein-load.test.mjs` with a fake `fetch` (map of URL → body) and `idbGet`: `a generated world that is gone falls back to Hochrhein and reports it`; `a region without a world file falls back to Hochrhein with regionFallback set`; `a hand-traced region keeps a missing world and has no layout`; `an uploaded terrain wins over the bundled one` (`realSrc === 'uploaded'`); `a broken terrain file means no measured terrain` (`parseMmh` throws → `real === null`). `hochrhein-world.test.mjs`: `the assembled view satisfies the contract` (`missingMembers(world.view)` is `[]` for a tiny hand-traced data object `{ layout: null, real: null, region: { id: 'hochrhein', handFallback: true } }`); `the view's ground is the ground module's`. `worldaccess.test.mjs`: `the world is created once, before the first query` — `createHochrheinWorld(` occurs once, `WV =` is assigned once, and its index is before the first `terrainH(`/`groundH(` call in game.js.
- [ ] **Step 2–4:** run FAIL; move the load chain verbatim; replace the separate creations with `createHochrheinWorld`; delete leftovers the guard or the collision test flag; `node --test tests/*.test.mjs` PASS.
- [ ] **Step 5: Gate incl. R1 look:** `python -m pytest tests/test_world_fingerprint.py tests/test_world.py tests/test_region.py tests/test_start_screen.py "tests/test_smoke.py::test_bundled_terrain_loads_without_upload" "tests/test_smoke.py::test_hand_traced_fallback" tests/test_era_toggle.py tests/test_mono_toggle.py -q` → PASS.
- [ ] **Step 6: Phase exit.** Push, then run the full suite once on the branch: `direnv exec ~/repos/github/freaxnx01/public gh workflow run tests.yml --ref <branch> -f pool=any` and wait for green (a red test only on one runner/OS is a #1566 runner finding: re-run it on `pool=linux` before touching game code). Extend the AGENT-NOTES section from Task 4 with the module map (which `hochrhein-*.js` owns what) and the hooks table above.
- [ ] **Step 7: Commit** `refactor(world): the Hochrhein world is loaded and created once (#1802)`.
