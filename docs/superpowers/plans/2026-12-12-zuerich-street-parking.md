# Zürich Street Parking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw the Stadt Zürich public street parking bays (blue zone, white, yellow, disabled) as coloured outline markings on the roads of the Zürich PoC, one mesh per tile.

**Architecture:** A pure module (`zuerich-parking.js`) turns the city's WFS bay points into frame coordinates, snaps each bay to a drawn road (orientation, side, layout, kerb placement) and cuts the result per tile. A node tool fetches the WFS into a committed bay list and applies it as a `parking` key onto the committed `data/tiles/*.json`. A new tile stage `parking` builds one merged, vertex-coloured outline mesh per tile.

**Tech Stack:** vanilla ES modules, three.js WebGPU (vendored, node materials), `node --test`, pytest + Playwright page tests.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-street-parking-design.md`

## Global Constraints

- PoC only: nothing outside `poc/webgpu-zuerich/`, `tests/`, `CREDITS.md`. The game and `CHANGELOG.md` stay untouched.
- Source: WFS `https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentlich_zugaengliche_Strassenparkplaetze_OGD?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=view_pp_ogd&outputFormat=GeoJSON&srsName=EPSG:2056`, licence CC0. Node tests never hit the network.
- Frame transform: `x = E − origin.E`, `z = −(N − origin.N)`, origin and frame from `data/index.json` / `data/meta.json`.
- Type codes: `0` blue (`Blaue Zone`), `1` white (`Weiss markiert`, `Für Elektrofahrzeuge`), `2` yellow (`Nur für Taxi`, `Zeitweise Taxi, zeitweise Güterumschlag`, `Für Reisecars`), `3` disabled (`Nur mit Geh-Behindertenausweis`, drawn yellow). Unknown `art` dropped and counted.
- Colours: blue `0x2a62c9`, white `0xe6e6e2`, yellow `0xf0c419` (disabled uses yellow).
- Snap: nearest centreline segment within **12 m** of a road whose `cls` is not one of `footway, path, cycleway, steps, track, bridleway, corridor, platform, motorway, motorway_link, trunk, trunk_link`; drop the bay if that road has `bridge: true` or `layer !== 0`.
- Layout: perpendicular (`l = 1`) when another bay snapped to the same road on the same side lies within **3.6 m**, else parallel (`l = 0`).
- Bay sizes: parallel 2.0 m across × 5.5 m along; perpendicular 2.5 m along × 5.0 m across. Line width **0.12 m**.
- Placement, with `hw = max(road.w || 4, 2.5) / 2`: parallel centre at `hw − 1.0` from the centreline (at `hw / 2` if `hw < 2.0`); perpendicular centre at `hw + 2.5`; along-road position unchanged. Stored x/z rounded to 0.1 m, angle `a = atan2(dz, dx)` of the segment, 4 decimals.
- Tile record: `parking: [[x, z, a, t, l], …]` (bay centre in the tile box); no key when a tile has no bays.
- Marking height: `heightAt(x, z) + ROAD_LIFT (0.06) + 0.02` at each corner; material `polygonOffset` factor −2, units −2, roughness 0.75, `vertexColors`.
- Exactly one `parking` mesh per tile that has bays, none otherwise. No step may need more than 2 GB.
- `DETAIL_STAGES` becomes `['terrain', 'roads', 'parking', 'rail', 'bridges', 'trees']`.

## Review Focus

- A bay near a tile edge whose road lies in the neighbour tile: expected to snap to that road (3 × 3 neighbourhood) — test in Task 3.
- A bay next to a bridge or under a tunnel road (Limmat bridges, Hardbrücke): expected dropped, never drawn over water — test in Task 2.
- Re-running `apply` on already-applied tiles: expected byte-identical files — test in Task 3.
- A tile with no `parking` key (the fixture tiles, 71 of 221 real tiles): expected no mesh, no error — test in Task 5.
- Markings z-fighting or sinking under the asphalt on slopes: expected the 0.02 m lift + polygon offset to keep them visible — checked in Task 6 by a screenshot at Niederdorfstrasse / Kreis 4.

---

### Task 1: Bay list from the WFS GeoJSON (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-parking.js`, `tests/poc-zuerich-parking.test.mjs`

**Interfaces:**
- Produces: `PARKING_TYPES` (frozen object `art → code`), `PARKING_COLOURS` (frozen array indexed by code: `[0x2a62c9, 0xe6e6e2, 0xf0c419, 0xf0c419]`), `baysInFrame(geojson, origin, frame) → { bays: [[x, z, t], …], dropped: { outside, unknownType } }`.

- [ ] **Step 1: Write the failing test**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baysInFrame, PARKING_TYPES, PARKING_COLOURS } from '../poc/webgpu-zuerich/js/zuerich-parking.js';

const origin = { E: 2683375, N: 1247375 };
const frame = { x0: -100, x1: 100, z0: -100, z1: 100 };
const point = (E, N, art) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [E, N] }, properties: { art } });

test('baysInFrame_mapsLv95ToFrameAndTypes', () => {
  const geojson = { features: [
    point(2683385.04, 1247365, 'Blaue Zone'),            // x 10.0, z 10.0
    point(2683365, 1247385, 'Weiss markiert'),           // x -10, z -10
    point(2683375, 1247375, 'Nur für Taxi'),
    point(2683376, 1247375, 'Nur mit Geh-Behindertenausweis'),
    point(2683377, 1247375, 'Für Elektrofahrzeuge'),
    point(2683900, 1247375, 'Blaue Zone'),               // outside the frame
    point(2683378, 1247375, 'Privat')                    // unknown art
  ] };
  const { bays, dropped } = baysInFrame(geojson, origin, frame);
  assert.deepEqual(bays, [[-10, -10, 1], [0, 0, 2], [1, 0, 3], [2, 0, 1], [10, 10, 0]]);
  assert.deepEqual(dropped, { outside: 1, unknownType: 1 });
});

test('parkingTypes_coverTheSevenArts', () => {
  assert.equal(Object.keys(PARKING_TYPES).length, 7);
  assert.equal(PARKING_TYPES['Zeitweise Taxi, zeitweise Güterumschlag'], 2);
  assert.equal(PARKING_TYPES['Für Reisecars'], 2);
  assert.deepEqual(PARKING_COLOURS, [0x2a62c9, 0xe6e6e2, 0xf0c419, 0xf0c419]);
});
```

- [ ] **Step 2: Run to verify it fails** — `node --test tests/poc-zuerich-parking.test.mjs` → FAIL (module not found).
- [ ] **Step 3: Implement** `baysInFrame` in `zuerich-parking.js` (header comment in the PoC style: issue number, what, "Pure: no three.js, no DOM"). Round x/z to 0.1 m, sort by x then z.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): Zürich parking bay list from the city's WFS (#1718)`

### Task 2: Snap, layout and placement (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-parking.js`, `tests/poc-zuerich-parking.test.mjs`

**Interfaces:**
- Consumes: bays `[[x, z, t], …]` from Task 1.
- Produces: `snapBays(bays, roads) → { placed: [[x, z, a, t, l], …], dropped: { noRoad, bridge } }` (roads in tile format `{ id, cls, w, bridge, layer, pts }`); `bayOutlineQuads([x, z, a, t, l]) → [[[x, z] ×4] ×4]` (four line quads, corners in x/z); constants `SNAP_RADIUS = 12`, `PERPENDICULAR_GAP = 3.6`, `LINE_WIDTH = 0.12`.

- [ ] **Step 1: Write the failing tests** (append)

```js
import { snapBays, bayOutlineQuads } from '../poc/webgpu-zuerich/js/zuerich-parking.js';

const street = { id: 1, cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[0, 0], [100, 0]] };   // hw = 3

test('snapBays_parallelBayMovesToTheRibbonEdge', () => {
  const { placed } = snapBays([[20, 4.2, 0], [26, 4.0, 0]], [street]);
  assert.deepEqual(placed, [[20, 2, 0, 0, 0], [26, 2, 0, 0, 0]]);           // hw − 1.0 = 2, side +z kept
  const { placed: other } = snapBays([[20, -3.5, 1]], [street]);
  assert.deepEqual(other, [[20, -2, 0, 1, 0]]);
});

test('snapBays_closeNeighboursArePerpendicularOutsideTheRibbon', () => {
  const { placed } = snapBays([[20, 4, 0], [22.5, 4, 0], [25, 4, 0]], [street]);
  assert.deepEqual(placed.map((b) => [b[1], b[4]]), [[5.5, 1], [5.5, 1], [5.5, 1]]);   // hw + 2.5
});

test('snapBays_narrowRoadCentresAtHalfTheHalfWidth', () => {
  const lane = { ...street, w: 3 };                                          // hw = 1.5 < 2
  assert.deepEqual(snapBays([[50, 2, 0]], [lane]).placed, [[50, 0.8, 0, 0, 0]]);   // 0.75 rounded to 0.1
});

test('snapBays_dropsBridgesTunnelsFootwaysAndFarBays', () => {
  const bridge = { ...street, id: 2, bridge: true, layer: 1, pts: [[0, 50], [100, 50]] };
  const tunnel = { ...street, id: 3, layer: -1, pts: [[0, -50], [100, -50]] };
  const footway = { ...street, id: 4, cls: 'footway', pts: [[0, 30], [100, 30]] };
  const { placed, dropped } = snapBays([[10, 51, 0], [10, -49, 0], [10, 29, 0], [10, 80, 0]], [street, bridge, tunnel, footway]);
  assert.deepEqual(placed, []);
  assert.deepEqual(dropped, { noRoad: 2, bridge: 2 });                      // the footway bay finds no drivable road within 12 m
});

test('snapBays_angleFollowsTheSegment', () => {
  const diagonal = { ...street, pts: [[0, 0], [100, 100]] };
  const [[, , a]] = snapBays([[50, 47, 0]], [diagonal]).placed;
  assert.equal(a, 0.7854);
});

test('bayOutlineQuads_parallelBayIsA5_5by2Rectangle', () => {
  const quads = bayOutlineQuads([0, 0, 0, 0, 0]);
  assert.equal(quads.length, 4);
  const xs = quads.flat().map((p) => p[0]), zs = quads.flat().map((p) => p[1]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - (5.5 + 0.12)) < 1e-6);
  assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - (2.0 + 0.12)) < 1e-6);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `snapBays` and `bayOutlineQuads`. Snap against all segments with a 20 m grid bucket (30k bays × ~11k roads must stay under a few seconds). Side = sign of the cross product of the segment direction and (bay − foot point). Layout needs a second pass after snapping: group by road id and side, perpendicular when a group neighbour lies within 3.6 m (measured between the original points). Quads: each side of the rectangle as a strip `LINE_WIDTH` wide, centred on the bay edge.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): snap Zürich parking bays to the drawn roads (#1718)`

### Task 3: Per-tile cut and the `parking-bays.mjs` tool

**Files:** `poc/webgpu-zuerich/js/zuerich-parking.js`, `poc/webgpu-zuerich/tools/parking-bays.mjs`, `tests/poc-zuerich-parking.test.mjs`

**Interfaces:**
- Consumes: `snapBays` (Task 2); `tileBox`, `tileId` from `js/zuerich-tile-grid.js`.
- Produces: `parkingForTiles(bays, tilesById, grid) → { byTile: Map<id, [[x, z, a, t, l], …]>, dropped }` — snaps each bay against the roads of the 3 × 3 tile neighbourhood of the tile it falls in, assigns it to the tile of its moved centre. Tiles missing from `tilesById` (no data) contribute no roads and are not an error. CLI: `node poc/webgpu-zuerich/tools/parking-bays.mjs fetch --meta <meta.json> --out <parking-bays.json>` and `… apply --bays <parking-bays.json> --data <data dir>`.

- [ ] **Step 1: Write the failing tests** (append)

```js
import { parkingForTiles } from '../poc/webgpu-zuerich/js/zuerich-parking.js';

const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 1 };
test('parkingForTiles_bayNearTheEdgeSnapsToTheNeighboursRoad', () => {
  const tiles = new Map([
    ['0_0', { roads: [] }],
    ['1_0', { roads: [{ ...street, pts: [[502, 0], [502, 400]] }] }]      // a road 2 m into tile 1_0
  ]);
  const { byTile } = parkingForTiles([[498.5, 100, 0]], tiles, grid);
  assert.equal(byTile.get('0_0'), undefined);
  assert.equal(byTile.get('1_0').length, 1);                               // moved to x 500.0 (hw − 1 west of x 502): tile 1_0
});

test('parkingForTiles_isDeterministic', () => {
  const tiles = new Map([['0_0', { roads: [street] }]]);
  const a = JSON.stringify([...parkingForTiles([[20, 4, 0], [40, -4, 1]], tiles, grid).byTile]);
  const b = JSON.stringify([...parkingForTiles([[40, -4, 1], [20, 4, 0]], tiles, grid).byTile]);
  assert.equal(a, b);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `parkingForTiles` (sort each tile's list by x then z) and the tool. `fetch` uses Node 22 `fetch`, writes `{ source, licence: 'CC0', fetched (ISO date), counts (per art), bays }` with `JSON.stringify` and no spaces; prints counts. `apply` reads `index.json` for the grid, every `tiles/*.json`, writes back each tile with `parking` set (or the key deleted when empty), `JSON.stringify` without spaces as `tools/tile-world.mjs` does, prints kept / dropped by reason. A second `apply` must leave `git status` clean.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): parking-bays tool fetches and applies Zürich bays to tiles (#1718)`

### Task 4: Data run — fetch and apply

**Files:** `poc/webgpu-zuerich/data/parking-bays.json`, `poc/webgpu-zuerich/data/tiles/*.json`

**Interfaces:**
- Consumes: the Task 3 CLI.

- [ ] **Step 1:** `node poc/webgpu-zuerich/tools/parking-bays.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/parking-bays.json` (under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` when run on agent-dev). Expected: about 30,078 bays in the frame (19,712 blue, 9,623 white; the city updates the set, so ± a few hundred is fine). If the WFS is unreachable from the runner, stop this task, keep Tasks 1–3 and 5–6, and say in the PR body that the data run is an operator step.
- [ ] **Step 2:** `node poc/webgpu-zuerich/tools/parking-bays.mjs apply --bays poc/webgpu-zuerich/data/parking-bays.json --data poc/webgpu-zuerich/data`. Expected: ≥ 27,000 kept; dropped `noRoad` around 1,000; around 150 tiles with a `parking` key.
- [ ] **Step 3:** Run `apply` again; `git status --short poc/webgpu-zuerich/data/tiles | wc -l` must not change between the two runs (byte-identical).
- [ ] **Step 4: Commit** — `feat(poc): Zürich street parking bays in the tiles (#1718)`

### Task 5: The `parking` tile stage and mesh

**Files:** `poc/webgpu-zuerich/js/zuerich-parking-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: `bayOutlineQuads`, `PARKING_COLOURS` (Tasks 1–2); `threeLib`, `addTileCell` (`zuerich-tile-fade.js`), `spend`, `startStep` (`zuerich-step-work.js`).
- Produces: `parkingTileSteps(bays, groundAt, materials, cell, lib) → { mesh (THREE.Mesh named 'parking' or null), info: { bays, byType: [blue, white, yellow, disabled] } }` (generator); `createParkingMarkMaterial()` exported from `zuerich-materials.js`; `group.userData.parking` = that `info` (null when the tile has no bays).

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tile-mesh.test.mjs`: change the expected stage list in `buildTile_yieldsPerStage` to `['terrain', 'roads', 'parking', 'rail', 'bridges', 'trees']` (the spec adds the stage) and add:

```js
test('buildTile_parkingStageBuildsOneMeshPerTileWithBays', () => {
  const tile = view.tile('2_2');
  const base = tile.data.roads.find((road) => !road.bridge && road.layer === 0 && road.pts.length >= 2);
  const [x, z] = base.pts[0];
  tile.data.parking = [[x, z, 0, 0, 0], [x + 6, z, 0, 1, 0], [x + 12, z, 0, 3, 1]];
  try {
    const group = finish(buildTile(tile, view, stubCache(), DETAIL_STAGES, fakeLib));
    const marks = meshesOf(group).filter((mesh) => mesh.name === 'parking');
    assert.equal(marks.length, 1);
    assert.equal(marks[0].geometry.getAttribute('position').count, 3 * 4 * 4);   // 3 bays × 4 quads × 4 corners
    assert.ok(marks[0].geometry.getAttribute('color'));
    assert.deepEqual(group.userData.parking, { bays: 3, byType: [1, 1, 0, 1] });
    const y = marks[0].geometry.getAttribute('position').array[1];
    assert.ok(Math.abs(y - (view.heightAt(x, z) + 0.08)) < 0.5);
  } finally {
    delete tile.data.parking;
  }
});

test('buildTile_noParkingKeyMeansNoMesh', () => {
  const group = finish(buildTile(view.tile('2_2'), view, stubCache(), DETAIL_STAGES, fakeLib));
  assert.equal(meshesOf(group).filter((mesh) => mesh.name === 'parking').length, 0);
  assert.equal(group.userData.parking, null);
});
```

(`meshesOf`, `stubCache`, `fakeLib` are helpers the file already has; `finish` is imported from `../poc/webgpu-zuerich/js/zuerich-surface.js` if the file does not import it yet. The fake geometry stores any attribute, so `color` needs no new fake.)

- [ ] **Step 2: Run** — `node --test tests/poc-zuerich-tile-mesh.test.mjs` → FAIL.
- [ ] **Step 3: Implement** `zuerich-parking-mesh.js` (indexed quads, `position` + `color` Float32 attributes, linear colour from the hex, cell stamped, `spend('sample', vertices)` per batch of 64 bays, mesh `receiveShadow = true`, `castShadow = false`), the `parking` stage in `STAGES` and `DETAIL_STAGES` after `roads`, `userData.parking`, and `createParkingMarkMaterial()` (`MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })`), fetched as `materials.get('parking', 'detail', () => city.createParkingMarkMaterial())`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — all PASS (step-budget tests included).
- [ ] **Step 5: Commit** — `feat(poc): draw Zürich parking bays as one mesh per tile (#1718)`

### Task 6: Page hook, page test, docs, verification

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `CREDITS.md`

**Interfaces:**
- Consumes: `group.userData.parking` (Task 5).
- Produces: `window.__poc.tiles.parking(id) → { bays, byType } | null`.

- [ ] **Step 1: Write the failing page test** in `tests/test_poc_webgpu_zuerich.py` (shared page, `@BOTH_BACKENDS`):

```python
@BOTH_BACKENDS
def test_parking_bays_drawn_per_tile(poc_page):
    open_rendered_page(poc_page)
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    with_bays = [t for t in loaded if tile_file(t).get("parking")]
    assert with_bays, loaded
    for t in with_bays:
        info = poc_page.evaluate(f"(id) => {TILES}.parking(id)", t)
        assert info["bays"] == len(tile_file(t)["parking"]), (t, info)
        assert sum(info["byType"]) == info["bays"], info
    for t in loaded:
        if not tile_file(t).get("parking"):
            assert poc_page.evaluate(f"(id) => {TILES}.parking(id)", t) is None, t
```

- [ ] **Step 2: Run** — `python -m pytest tests/test_poc_webgpu_zuerich.py -k parking -q` → FAIL (`parking` is not a function).
- [ ] **Step 3: Implement** the hook next to `rail` in `main.js` (`layers.detail.get(id)?.userData.parking ?? null`).
- [ ] **Step 4: Run** — PASS; then the whole file `python -m pytest tests/test_poc_webgpu_zuerich.py -q` (foreground, generous timeout).
- [ ] **Step 5: Docs.** README: "Street parking (#1718)" section after "Map" — source URL and CC0, the measured counts, the type → colour table, placement and layout rules (Global Constraints), the two tool commands, and that `apply` must follow every `tile-world.mjs` run; add the `apply` line to the build-commands block after `tile-world.mjs`; add `__poc.tiles.parking(id)` to the `__poc.tiles` list. `CREDITS.md`, the Zürich PoC line: add "street parking bays: Öffentlich zugängliche Strassenparkplätze © Stadt Zürich, Open Government Data, CC0".
- [ ] **Step 6: Look check.** Screenshot (Playwright, `?webgl=1`) at spot 2 (Niederdorfstrasse) and at a Kreis 4 residential street, chase view, Mittag: blue and white outlines visible along the kerb, not flickering against the asphalt. Attach both to the PR.
- [ ] **Step 7: Commit** — `feat(poc): __poc.tiles.parking hook, docs and credits for Zürich parking (#1718)`
