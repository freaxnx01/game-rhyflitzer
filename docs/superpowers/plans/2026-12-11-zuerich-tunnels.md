# Zürich PoC Tunnels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tunnels in the Zürich PoC come from swissTLM3D data, show portals, hide nothing-underground on the surface, and the car drives through Ulmbergtunnel both ways.

**Architecture:** A pipeline script turns the committed `pipeline/tlm_structures.json.gz` into `tunnels.json` (game coordinates, floor heights). A pure JS index (`zuerich-tunnels.js`) answers floor, walls, terrain cut and underground share; the world view, terrain mesh, a new tunnel mesh stage, the rail rule, the map and the patrol consume it.

**Tech Stack:** Python 3 stdlib (+ pytest), vanilla ES modules, three.js (vendored), `node --test`, Playwright (Python).

**Spec:** `docs/superpowers/specs/2026-12-11-zuerich-tunnels-design.md`

## Global Constraints

- Game coordinates: `x = E − E0`, `z = N0 − N`, `y = H − base` (`meta.json` `origin.E`, `origin.N`, `base`); points rounded to 0.1 m, y to 0.01 m.
- Constants in `zuerich-tunnels.js`: `CEILING = { road: 5.5, rail: 7 }`, `COVER = 1.5`, `BELOW = 1.5`, `WALL_THICK = 0.6`, `MOUTH = 3`.
- Widths by TLM OBJEKTART: Autobahn 11, Autostrasse 10, Einfahrt/Ausfahrt 7, 6m Strasse 8, 4m Strasse 7, 3m Strasse 6, 2m Weg 3, 1m Weg 3, rail 5, else 7.
- No change to the game's worlds, `pipeline/osm.py`, or anything outside `poc/webgpu-zuerich/`, `pipeline/tunnels_tlm.py`, their tests and fixtures, CHANGELOG.
- No new dependencies. Pure modules stay free of three.js and DOM.
- Patrol label copy exactly: `Strasse im Tunnel sichtbar`.
- Run the Playwright check in the foreground; commit and push before it.

## Review Focus

- A car placed with `setPose` on the hill above a tunnel must land on the terrain, not drop into the tube (`floorAt` window) — test in Task 2.
- A car driving on a road that passes *over* a tunnel at grade (e.g. above Milchbuck) keeps the terrain as ground — test in Task 2 (y above window → null).
- Rail tubes are never ground and never walls for the car — test in Task 2.
- A tunnel clipped at the frame edge (Uetliberg) gets a closed end wall, not an open hole — tests in Task 1 (`"edge"`) and Task 2 (end wall ring).
- Patrol inside a tube must not report "Auto im Gelände"/"Auto versinkt" — test in Task 7.

---

### Task 1: `tunnels_tlm.py` — tunnels.json from swissTLM3D
**Files:** `pipeline/tunnels_tlm.py`, `pipeline/tests/test_tunnels_tlm.py`, `poc/webgpu-zuerich/data/tunnels.json`, `tests/fixtures/poc-zuerich/tunnels.json`

**Interfaces:**
- Produces: `build(doc: dict, meta: dict) -> dict` returning `{"format": "TUN1", "source": "swissTLM3D © swisstopo", "tunnels": [...]}`; each tunnel `{"id": int, "kind": "road"|"rail", "name": str, "cls": str, "gallery": bool, "w": float, "pts": [[x, z, y], ...], "portals": [a, b]}` with `a`, `b` in `True | False | "edge"`. CLI: `python pipeline/tunnels_tlm.py --meta META --out OUT [--structures PATH] [--list]`.

- [ ] **Step 1: Write the failing tests** (synthetic doc in the TLMS1 shape `{"structures": [{"l","k","s","o","n","p": [[[E,N,H],...]]}]}`; meta `{"origin": {"E": 1000, "N": 2000}, "base": 400, "bbox": {"lv95": [900, 1900, 1100, 2100]}}`)

```python
def test_build_converts_to_game_coordinates():
    t = build(doc([rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2000, 410], [1050, 2000, 412]])]), META)["tunnels"][0]
    assert t["pts"] == [[0.0, 0.0, 10.0], [50.0, 0.0, 12.0]]
    assert t["w"] == 7 and t["kind"] == "road" and t["portals"] == [True, True]

def test_build_chains_pieces_of_one_tunnel():   # two records meeting within 0.5 m, same name/kind -> one tunnel, inner ends not portals
    out = build(doc([rec(..., [[1000,2000,410],[1020,2000,410]]), rec(..., [[1020.3,2000,410],[1040,2000,410]])]), META)["tunnels"]
    assert len(out) == 1 and out[0]["portals"] == [True, True] and len(out[0]["pts"]) == 3

def test_build_clips_at_box_and_marks_edge():
    t = build(doc([rec("road", "Tunnel", "Autobahn", "U", [[1050, 2000, 410], [1150, 2000, 420]])]), META)["tunnels"][0]
    assert t["pts"][-1] == [100.0, 0.0, 15.0] and t["portals"] == [True, "edge"] and t["w"] == 11

def test_build_keeps_galleries_and_drops_other_kinds():  # "Galerie" kept with gallery True; "Bruecke", "Unterfuehrung" dropped

def test_build_end_meeting_other_tunnel_is_no_portal():  # Milchbuck Einfahrt end on the main tube -> that end False

def test_real_extract_has_ulmbergtunnel_with_two_portals():   # uses pipeline/tlm_structures.json.gz + poc/webgpu-zuerich/data/meta.json
    ulm = [t for t in build(load_structures(), FRAME_META)["tunnels"] if t["name"] == "Ulmbergtunnel"]
    assert ulm and any(t["portals"] == [True, True] for t in ulm)
```

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_tunnels_tlm.py -v` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `pipeline/tunnels_tlm.py` per the spec "Data" section (stdlib only; reuse `tlm_structures` loader if it exposes one, else `gzip`+`json`). Clip by segment-box intersection with linear y. Chain before clipping.
- [ ] **Step 4: Run** the tests — Expected: PASS.
- [ ] **Step 5: Generate data**: `python pipeline/tunnels_tlm.py --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/tunnels.json --list` and `--meta tests/fixtures/poc-zuerich/meta.json --out tests/fixtures/poc-zuerich/tunnels.json`. Expected: the list names Ulmbergtunnel, Uetlibergtunnel, Milchbucktunnel, Weinbergtunnel; file < 300 KB.
- [ ] **Step 6: Commit** `feat(poc): Zürich tunnels from swissTLM3D (#1590)`.

### Task 2: Pure tunnel index `zuerich-tunnels.js`
**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `tests/poc-zuerich-tunnels.test.mjs`

**Interfaces:**
- Consumes: the `tunnels` array of Task 1.
- Produces: `export const CEILING, COVER, BELOW, WALL_THICK, MOUTH`; `createTunnelIndex(tunnels) -> { at(x,z) -> {tunnel, floor, s, edge}|null, floorAt(x,z,y) -> number|null, wallsNear(x,z,r,y) -> Array<Array<[x,z]>>, cutsTerrain(x,z,terrainY) -> boolean, undergroundShare(pts, kind) -> number, inTube(x,z,y) -> boolean }`. `inTube` is `floorAt(...) !== null`. `edge` is the offset from the axis (signed m).

- [ ] **Step 1: Write the failing tests** (straight road tube `{kind:'road', name:'A', w:7, pts:[[0,0,10],[100,0,12]], portals:[true,true]}`):

```js
test('floorAt_inTubeWindow_interpolatesFloor', () => assert.equal(idx.floorAt(50, 2, 11), 11));
test('floorAt_carOnHillAbove_returnsNull', () => assert.equal(idx.floorAt(50, 0, 11 + CEILING.road + 0.1), null));
test('floorAt_setPoseInfinity_returnsNull', () => assert.equal(idx.floorAt(50, 0, Infinity), null));
test('floorAt_outsideFootprint_returnsNull', () => assert.equal(idx.floorAt(50, 3.6, 11), null));
test('floorAt_railTube_neverGround', () => assert.equal(railIdx.floorAt(50, 0, 11), null));
test('wallsNear_bothSides_onlyInWindow', () => { assert.equal(idx.wallsNear(50, 0, 10, 11).length >= 2, true); assert.deepEqual(idx.wallsNear(50, 0, 10, 30), []); });
test('wallsNear_sameNameOverlap_dropsInnerWalls', () => { /* two 'A' tubes 4 m apart: no wall ring centre lies between the axes */ });
test('wallsNear_edgeEnd_hasEndWall', () => { /* portals [true,'edge']: a ring crosses the axis within 1 m of x=100 */ });
test('cutsTerrain_lowCover_true_highCover_false', () => { assert.equal(idx.cutsTerrain(5, 0, 10 + 5.5 + 1), true); assert.equal(idx.cutsTerrain(50, 0, 11 + 5.5 + 2), false); });
test('undergroundShare_parallelTrack_one_crossingRoad_zero', () => { assert.equal(railIdx.undergroundShare([[10,1],[90,1]], 'rail'), 1); assert.equal(railIdx.undergroundShare([[50,-20],[50,20]], 'rail') < 0.5, true); });
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tunnels.test.mjs` — FAIL.
- [ ] **Step 3: Implement** with a 32 m segment grid (pattern: `zuerich-driveworld.js` `buildRoadGrid`). Wall rings: per axis segment and side, a quad `WALL_THICK` thick just outside `w/2`; drop a quad whose midpoint lies within the footprint of another tube with the same `name`. `"edge"` end: a quad across the axis. `undergroundShare`: sample every 2 m, count samples within `w/2 + 2` of an axis segment of `kind` with |cos| ≥ 0.9.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat(poc): tunnel index for the Zürich PoC (#1590)`.

### Task 3: Ground and walls through the world view, drive test
**Files:** `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tunnel-drive.test.mjs`, `tests/poc-zuerich-tiled-world.test.mjs`

**Interfaces:**
- Consumes: `createTunnelIndex` (Task 2).
- Produces: `createTiledWorld({ index, coarse, global, grid, tunnels = [] })`; its view exposes `view.tunnels` (the index); `view.bridges.groundAt(x,z,y)` returns `tunnels.floorAt(x,z,y) ?? <previous>`; `view.bridges.wallsNear(x,z,r,y)` appends `tunnels.wallsNear(x,z,r,y)`. `main.js` fetches `data/tunnels.json` alongside `global.json` and passes `.tunnels`; exposes `__poc.state().inTunnel` (boolean, `view.tunnels.inTube(car)`).

- [ ] **Step 1: Write the failing tests.** In `poc-zuerich-tiled-world.test.mjs`: `groundAt_insideTunnel_returnsFloor` with a synthetic tube. New `poc-zuerich-tunnel-drive.test.mjs` (build the fixture world like `poc-zuerich-bridge-drive.test.mjs:1-60`, plus `tests/fixtures/poc-zuerich/tunnels.json`):

```js
for (const [from, to] of [[NORTH_PORTAL, SOUTH_PORTAL], [SOUTH_PORTAL, NORTH_PORTAL]]) {
  test(`drive_ulmbergtunnel_${from.name}_to_${to.name}_comesOut`, () => {
    // NORTH_PORTAL / SOUTH_PORTAL: 15 m outside the Ulmbergtunnel portal ends read from tunnels.json, th along the axis
    const sim = createCarSim(view); sim.setPose(from);
    let maxDrop = 0, minY = Infinity;
    for (let i = 0; i < 60 * 40 && Math.hypot(sim.P.x - to.x, sim.P.z - to.z) > 15; i++) { /* steer toward the next axis point, throttle */ sim.step(input); }
    assert.ok(Math.hypot(sim.P.x - to.x, sim.P.z - to.z) <= 15, 'reached the far portal');
    assert.ok(minY >= floorMin - 0.5, 'never fell below the tube floor');
  });
}
```
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tunnel-drive.test.mjs tests/poc-zuerich-tiled-world.test.mjs` — FAIL.
- [ ] **Step 3: Implement** the wrapping in `zuerich-tiled-world.js` and the fetch in `main.js`. If the approach road's end and the portal differ in height, the floor ribbon's `MOUTH` reach covers it (no extra ramp code unless the test shows a step > 0.4 m).
- [ ] **Step 4: Run** both tests and the full `node --test tests/poc-zuerich-*.test.mjs` — PASS.
- [ ] **Step 5: Commit** `feat(poc): the car drives through Zürich road tunnels (#1590)`.

### Task 4: Terrain hole at the tubes
**Files:** `poc/webgpu-zuerich/js/zuerich-terrain.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-terrain.test.mjs`

**Interfaces:**
- Consumes: `cutsTerrain(x, z, terrainY)` (Task 2), `view.tunnels` (Task 3).
- Produces: `terrainSurfaceSteps(terrain, box, cut = null)` — when `cut` is given, triangles whose centroid satisfies `cut(x, z, y)` are left out of the index buffer.

- [ ] **Step 1: Failing test** `terrainSurface_withCut_dropsTrianglesOverTube`: a flat 4 m grid at y = 12, a cut true for |z| < 3.5 → no triangle centroid with |z| < 3.5 in the output; without `cut` the index count is unchanged from today.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-terrain.test.mjs` — FAIL.
- [ ] **Step 3: Implement**; in `zuerich-tile-mesh.js` the terrain stage passes `(x, z, y) => view.tunnels.cutsTerrain(x, z, y)`.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat(poc): terrain opens over Zürich tunnel portals (#1590)`.

### Task 5: Tunnel meshes — tubes and portals
**Files:** `poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-tunnel-mesh.test.mjs`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: tunnels array, `CEILING`, `MOUTH` (Task 2), `view.heightAt`, the tile box.
- Produces: pure `tunnelGeometry(tunnels, box, heightAt) -> { floor: {positions, indices}, walls: {...}, lights: {...}, portals: {...}, voids: {...} }` and `buildTunnelTile(context)` used by stage `'tunnels'`; `DETAIL_STAGES` becomes `['terrain', 'roads', 'rail', 'bridges', 'tunnels', 'trees']`.

- [ ] **Step 1: Failing tests** in `poc-zuerich-tunnel-mesh.test.mjs`: (a) road tube → floor top at floor + 0.02 and the floor reaches `MOUTH` m past each portal; (b) each `true` portal yields a head wall whose top ≥ `max(heightAt(mouth), floor + CEILING.road) + 0.5` and whose opening spans the tube width; (c) rail tube → portals and `voids` only, no floor/walls/lights; (d) `"edge"` end → a closed end wall; (e) only pieces meeting the box + 2 m. In `poc-zuerich-tile-mesh.test.mjs`: `DETAIL_STAGES` includes `'tunnels'` after `'bridges'`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tunnel-mesh.test.mjs tests/poc-zuerich-tile-mesh.test.mjs` — FAIL.
- [ ] **Step 3: Implement**: concrete = the bridge slab material, double-sided; floor = road material; light strips emissive, every 12 m; void = unlit black plane 4 m inside a rail portal. Release geometries in `disposeTile` like the other stages.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat(poc): Zürich tunnel tubes and portals (#1590)`.

### Task 6: Rail by data instead of the #1553 heuristic
**Files:** `poc/webgpu-zuerich/js/zuerich-rail.js`, `poc/webgpu-zuerich/js/zuerich-rail-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-cut.js`, `poc/webgpu-zuerich/tools/tile-world.mjs`, `tests/poc-zuerich-rail.test.mjs`, `tests/poc-zuerich-tile-cut.test.mjs`

**Interfaces:**
- Consumes: `createTunnelIndex(...).undergroundShare` (Task 2).
- Produces: `tunnelRail(rail: Array<pts>, tunnelIndex) -> Map<index, 'tunnel'>` (share ≥ 0.5); `prepareRail(world, slice, terrain, tunnels = [])` uses it; `undergroundRail`, `COVERED_SHARE`, `LINK_MAX` deleted; `cutWorld(inputs, ...)` reads `inputs.tunnels`; tiler gets required `--tunnels`; `zuerich-rail-mesh.js` drops a loaded tile track with share ≥ 0.5 before building (runtime rule for the committed tiles).

- [ ] **Step 1: Failing tests**: `tunnelRail_fixture_hidesTracksInTlmTunnels` — on the fixture world + fixture tunnels, every hidden track has share ≥ 0.5 and no drawn track has share ≥ 0.5; `prepareRail_reportsTunnelReason` — `stats.reasons` has key `tunnel` only. The old heuristic tests (`cover`/`crossing`/`link` reasons, the 77 count) are **removed with the heuristic**: the spec replaces that behaviour, these tests do not get edited to pass. Record the new hidden count in the test and the README.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-rail.test.mjs tests/poc-zuerich-tile-cut.test.mjs` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full `node --test tests/poc-zuerich-*.test.mjs` — PASS. **Step 5: Commit** `feat(poc): Zürich rail tunnels from data, not the heuristic (#1590)`.

### Task 7: Map dashes and patrol finding
**Files:** `poc/webgpu-zuerich/js/zuerich-map.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-patrol.js`, `tests/poc-zuerich-patrol-checks.test.mjs`, `tests/poc-zuerich-map-math.test.mjs`

**Interfaces:**
- Consumes: tunnels array, `view.tunnels` (Tasks 2-3).
- Produces: `createMaps({ ..., tunnels = [] })` paints tunnels after roads with `setLineDash([6, 4])` (road grey, rail dark); pure `tunnelDash(kind) -> { dash: [6, 4], colour }` in `zuerich-map.js`; `KIND_LABELS.tunnelRoad = 'Strasse im Tunnel sichtbar'`, `THRESHOLDS.tunnelRoad = 10` (m from a portal); `checkTunnelRoad(samplePts, tunnelIndex, portals) -> finding|null`; `checkCarInGround` / `checkCarBody` callers skip when `view.tunnels.inTube(car)`.

- [ ] **Step 1: Failing tests**: `checkTunnelRoad_groundRoadInsideTube_reports` (road sample 50 m into a synthetic tube → kind `tunnelRoad`, label `Strasse im Tunnel sichtbar`); `checkTunnelRoad_atPortalMouth_silent` (5 m from portal → null); `carInTube_skipsSunkCheck` (car on tube floor under higher terrain → no `sunk`/`sinking`); `tunnelDash_road_isDashed`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-patrol-checks.test.mjs tests/poc-zuerich-map-math.test.mjs` — FAIL.
- [ ] **Step 3: Implement**; wire `checkTunnelRoad` into the tile scanner entries for tile roads (non-bridge) and rail tracks.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat(poc): tunnels on the Zürich map and in the patrol (#1590)`.

### Task 8: Docs, changelog, push
**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1:** README: new section "Tunnels" (source, the `--list` table of all tunnels in the frame with length and portals, the rules: floor window, terrain cut, rail rule, patrol kind, the `tunnels.json` build command, the maintainer re-tile note); update the "Build commands" block with `tunnels_tlm.py` and the tiler's `--tunnels`; update the #1553 rail paragraph.
- [ ] **Step 2:** CHANGELOG `[Unreleased]` entry, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, e.g. "Zürich PoC: drive through the **Ulmbergtunnel**; tunnels have **portals** and show dashed on the map."
- [ ] **Step 3:** Commit `docs(poc): Zürich tunnels (#1590)` and **push the branch** before Task 9.

### Task 9: Playwright — drive Ulmbergtunnel both ways
**Files:** `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Write the test** `test_car_drives_through_ulmbergtunnel_both_ways` (`?webgl=1`, the existing `poc_page` fixture): for each direction `setPose` 15 m before a portal heading along the axis, `__poc.waitTiles()`, hold `ArrowUp` and steer with `__poc.state()` until within 15 m of the other portal (timeout 120 s, foreground); assert `state().inTunnel` was true at some sample, the final position is past the far portal, and the patrol findings list has no `fall`/`sunk`.
- [ ] **Step 2: Run** `python -m pytest tests/test_poc_webgpu_zuerich.py -k ulmbergtunnel -v` in the foreground — PASS.
- [ ] **Step 3: Commit and push** `test(poc): drive the Ulmbergtunnel in the browser (#1590)`.

### Task 10: Maintainer re-tile (after merge, outside the pipeline)
**Files:** none (maintainer step on agent-jobs after merge; the pipeline cannot run it)

- [ ] On `agent-jobs`, with `build/world.json` of the frame: run `tools/tile-world.mjs ... --tunnels poc/webgpu-zuerich/data/tunnels.json` under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0`, so tracks the old heuristic hid but TLM shows above ground come back; commit the tiles in a follow-up PR.
