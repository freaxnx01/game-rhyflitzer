# Zürich Public Fountains Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw the Stadt Zürich public fountains (Brunnen open data) at their real positions in the Zürich PoC as three simple shapes (trough, column, figure), coloured by material, with water unless switched off — two meshes per tile at most.

**Architecture:** A pure module (`zuerich-fountains.js`) turns the city's WFS points into frame coordinates, classifies kind and material, places each fountain against the tile roads and buildings (street-aligned, pushed off road ribbons, dropped inside buildings) and produces its triangles. A node tool fetches the WFS into a committed list and applies it as a `fountains` key onto the committed `data/tiles/*.json`. A new tile stage `fountains` merges the stone triangles into one vertex-coloured mesh and the water into a second one.

**Tech Stack:** vanilla ES modules, three.js WebGPU (vendored, node materials), `node --test`, pytest + Playwright page tests.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-fountains-design.md`

## Global Constraints

- PoC only: nothing outside `poc/webgpu-zuerich/`, `tests/`, `CREDITS.md`. The game and `CHANGELOG.md` stay untouched.
- Source: WFS `https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Brunnen?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=wvz_brunnen&outputFormat=GeoJSON&srsName=EPSG:2056`, licence CC0. Node tests never hit the network.
- Frame transform: `x = E − origin.E`, `z = −(N − origin.N)`, origin and frame from `data/index.json` / `data/meta.json`.
- Dropped: `art === 'Notwasserbrunnen'`, outside the frame, centre inside a building `ring`.
- Kind: `2` figure (`material_figur` set) › `1` column (`material_saeule` set) › `0` trough.
- Material code from `material_trog` lower-cased, first match: `3` (`bronze`, `guss`, `eisen`, `stahl`, `kupfer`), `4` (`holz`), `2` (`beton`, `kunststein`, `zement`), `1` (`sandstein`, `kalk`, `marmor`, `tuff`), else `0`.
- `FOUNTAIN_COLOURS = [0x8d8f91, 0xbfae90, 0xa3a29c, 0x5d4a30, 0x7b5a3c]`, water `0x3d6f86`.
- `water` = `abgestellt === 'ja' ? 0 : 1`.
- Road alignment: nearest segment within **15 m** of a road whose `cls` is not one of `footway, path, cycleway, steps, track, bridleway, corridor, platform, pedestrian`, ignoring roads with `bridge: true` or `layer !== 0`; `a = atan2(dz, dx)` (4 decimals); none → `a = 0`.
- Clearance: `hw = max(road.w || 4, 2.5) / 2`; `c = 1.2` (kinds 0, 1) or `2.3` (kind 2); distance `< hw + c` → moved perpendicular, away from the centreline (on the centreline: to the left of the segment direction, i.e. `(-dz, dx)` normalised), to exactly `hw + c`.
- Shapes (metres): trough box 2.4 along × 1.0 across × 0.8 + spout post 0.2 × 0.2 × 1.2 at the `+along` end, water quad 2.2 × 0.8 at y 0.82; column box 3.0 × 1.4 × 0.8 + octagonal column r 0.25 h 1.8 at the `+along` end, water quad 2.8 × 1.2 at y 0.82; figure octagonal basin r 2.0 h 0.75 + octagonal column r 0.3 h 2.4 + octagonal figure block r 0.4 h 1.2 on top of the column, water octagon r 1.9 at y 0.77. Boxes have 5 faces (no bottom), octagonal prisms 8 side quads + top fan. Figure block colour is metal (`FOUNTAIN_COLOURS[3]`) unless `mat` is 3 already (then also 3).
- Tile record: `fountains: [[x, z, a, kind, mat, water], …]`, x/z rounded to 0.1, sorted by x then z; no key for a tile without.
- `DETAIL_STAGES` becomes `['terrain', 'roads', 'rail', 'bridges', 'trees', 'fountains']` (if #1718's `parking` stage has landed, keep it after `roads` and append `fountains` at the end).
- At most two meshes per tile: `fountains` (stone) and `fountain-water`. No step may need more than 2 GB.

## Review Focus

1. A fountain within 0.1 m of a tile edge must land in exactly one tile, placed against the neighbour tile's roads too — test in Task 3.
2. A fountain exactly on a road centreline must still be pushed out (left side), never left at distance 0 — test in Task 2.
3. A bridge road over a fountain (e.g. under a ramp) must not pull it onto the deck alignment or push it — test in Task 2.
4. `material_trog` null / empty / mixed case (`"Granit, Bronze"`) must give a code, never throw — test in Task 1.
5. A switched-off fountain (`water 0`) adds no water triangles and a tile where all are off builds no `fountain-water` mesh — tests in Tasks 2 and 5.

---

### Task 1: Frame list, kind and material (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-fountains.js`, `tests/poc-zuerich-fountains.test.mjs`

**Interfaces:**
- Produces: `fountainKind(props) → 0|1|2`, `fountainMaterial(props) → 0..4`, `FOUNTAIN_COLOURS`, `FOUNTAIN_WATER_COLOUR = 0x3d6f86`, `fountainsInFrame(geojson, origin, frame) → { fountains: [[x, z, kind, mat, water, number], …], dropped: { emergency, outside } }`.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fountainKind, fountainMaterial, fountainsInFrame } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const origin = { E: 2683000, N: 1247000 };
const frame = { x0: -1000, x1: 1000, z0: -1000, z1: 1000 };
const feature = (E, N, props) => ({ geometry: { type: 'Point', coordinates: [E, N] }, properties: { art: 'öffentlich', abgestellt: 'nein', brunnennummer: '1.1', ...props } });

test('fountainKind_figureBeatsColumnBeatsTrough', () => {
  assert.equal(fountainKind({ material_figur: 'Bronze', material_saeule: 'Granit' }), 2);
  assert.equal(fountainKind({ material_saeule: 'Granit' }), 1);
  assert.equal(fountainKind({ material_figur: null, material_saeule: '' }), 0);
});

test('fountainMaterial_mapsFirstMatchAndDefaultsToGrey', () => {
  assert.equal(fountainMaterial({ material_trog: 'Bronzeguss' }), 3);
  assert.equal(fountainMaterial({ material_trog: 'Holz' }), 4);
  assert.equal(fountainMaterial({ material_trog: 'Kunststein' }), 2);
  assert.equal(fountainMaterial({ material_trog: 'Muschelkalkstein' }), 1);
  assert.equal(fountainMaterial({ material_trog: 'GRANIT, Bronze' }), 3);   // first match in the code order 3, 4, 2, 1
  assert.equal(fountainMaterial({ material_trog: null }), 0);
  assert.equal(fountainMaterial({}), 0);
});

test('fountainsInFrame_transformsDropsAndSorts', () => {
  const geojson = { features: [
    feature(2683100.04, 1246990, { abgestellt: 'ja', brunnennummer: '7' }),
    feature(2682990, 1247020, {}),
    feature(2683010, 1247000, { art: 'Notwasserbrunnen' }),
    feature(2690000, 1247000, {})
  ] };
  const { fountains, dropped } = fountainsInFrame(geojson, origin, frame);
  assert.deepEqual(fountains, [[-10, -20, 0, 0, 1, '1.1'], [100, 10, 0, 0, 0, '7']]);
  assert.deepEqual(dropped, { emergency: 1, outside: 1 });
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-fountains.test.mjs` — FAIL (module missing).
- [ ] **Step 3: Implement** the four exports in `zuerich-fountains.js` (no three.js import; x/z rounded to 0.1; sort by x then z).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): Zürich fountain list from the city WFS (#1720)`

### Task 2: Placement and shapes (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-fountains.js`, `tests/poc-zuerich-fountains.test.mjs`

**Interfaces:**
- Consumes: `pointInRing` from `js/zuerich-geom.js`.
- Produces: `placeFountains(list, roads, buildings) → { placed: [[x, z, a, kind, mat, water], …], dropped: { inBuilding } }` (input rows as from Task 1, `number` ignored; `placed` sorted by x then z, x/z rounded to 0.1); `fountainShape([x, z, a, kind, mat, water]) → { stone: { positions: Float32Array, colours: Float32Array }, water: { positions: Float32Array } }` — non-indexed triangles, positions in world x/z with y relative to the fountain's ground (0 = ground), colours linear 0..1 RGB per vertex.

- [ ] **Step 1: Write the failing tests** (append)

```js
import { placeFountains, fountainShape } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const street = { cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[0, 0], [0, 400]] };   // hw 3, runs +z

test('placeFountains_alignsWithStreetAndKeepsAFarOne', () => {
  const { placed } = placeFountains([[10, 100, 0, 0, 1, 'a']], [street], []);
  assert.deepEqual(placed, [[10, 100, 1.5708, 0, 0, 1]]);
});

test('placeFountains_pushesOffTheRibbon', () => {
  const { placed } = placeFountains([[1, 50, 0, 0, 1, 'a'], [-2, 60, 2, 0, 1, 'b']], [street], []);
  assert.deepEqual(placed.map(([x]) => x), [-5.3, 4.2]);        // figure: -(3 + 2.3); trough: 3 + 1.2
});

test('placeFountains_onTheCentrelineGoesLeft', () => {
  const { placed } = placeFountains([[0, 50, 0, 0, 1, 'a']], [street], []);
  assert.equal(placed[0][0], -4.2);                              // left of +z travel is -x
});

test('placeFountains_ignoresBridgesFootwaysAndDropsInsideBuildings', () => {
  const bridge = { ...street, bridge: true };
  const footway = { ...street, cls: 'footway' };
  const house = { ring: [[20, 20], [30, 20], [30, 30], [20, 30]] };
  const { placed, dropped } = placeFountains([[1, 50, 0, 0, 1, 'a'], [25, 25, 0, 0, 1, 'b']], [bridge, footway], [house]);
  assert.deepEqual(placed, [[1, 50, 0, 0, 0, 1]]);
  assert.deepEqual(dropped, { inBuilding: 1 });
});

test('fountainShape_vertexCountsPerKindAndNoWaterWhenOff', () => {
  const count = (f) => { const s = fountainShape(f); return [s.stone.positions.length / 3, s.water.positions.length / 3]; };
  assert.deepEqual(count([0, 0, 0, 0, 0, 1]), [60, 6]);          // 2 boxes × 5 faces × 6; one quad
  assert.deepEqual(count([0, 0, 0, 1, 0, 1]), [102, 6]);         // box 30 + octagonal prism 72 (8 side quads × 6 + top fan 8 × 3)
  assert.deepEqual(count([0, 0, 0, 2, 0, 1]), [216, 24]);        // 3 octagonal prisms; octagon fan 8 × 3
  assert.deepEqual(count([0, 0, 0, 2, 0, 0]), [216, 0]);
  const { water } = fountainShape([5, 7, 0, 0, 0, 1]);
  assert.ok(Math.abs(water.positions[1] - 0.82) < 1e-6);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `placeFountains` (point-in-ring first, then nearest eligible segment, angle, clearance push) and `fountainShape` (box and octagonal-prism helpers rotated by `a` about the centre; colour from `FOUNTAIN_COLOURS[mat]` converted sRGB→linear; figure block metal).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): place Zürich fountains along streets and build their shapes (#1720)`

### Task 3: Per-tile cut and the `fountains.mjs` tool

**Files:** `poc/webgpu-zuerich/js/zuerich-fountains.js`, `poc/webgpu-zuerich/tools/fountains.mjs`, `tests/poc-zuerich-fountains.test.mjs`

**Interfaces:**
- Consumes: Tasks 1–2; `tileBox`, `tileId` from `js/zuerich-tile-grid.js`.
- Produces: `fountainsForTiles(list, tilesById, grid) → { byTile: Map<id, rows>, dropped }` — places each fountain against the roads and buildings of the 3 × 3 neighbourhood of the tile it falls in, assigns it to the tile of its placed point; missing tiles contribute nothing. CLI: `node poc/webgpu-zuerich/tools/fountains.mjs fetch --meta <meta.json> --out <fountains.json>` and `… apply --fountains <fountains.json> --data <data dir>`.

- [ ] **Step 1: Write the failing tests** (append)

```js
import { fountainsForTiles } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 1 };
test('fountainsForTiles_edgeFountainUsesTheNeighboursRoadAndLandsOnce', () => {
  const tiles = new Map([
    ['0_0', { roads: [], buildings: [] }],
    ['1_0', { roads: [{ ...street, pts: [[501, 0], [501, 400]] }], buildings: [] }]
  ]);
  const { byTile } = fountainsForTiles([[499.95, 100, 0, 0, 1, 'a']], tiles, grid);
  const all = [...byTile.values()].flat();
  assert.equal(all.length, 1);
  assert.equal(all[0][0], 496.8);                                // pushed to 501 − (3 + 1.2): tile 0_0
  assert.ok(byTile.get('0_0'));
});

test('fountainsForTiles_isDeterministic', () => {
  const tiles = new Map([['0_0', { roads: [street], buildings: [] }]]);
  const rows = [[20, 4, 0, 0, 1, 'a'], [40, 9, 1, 3, 0, 'b']];
  const a = JSON.stringify([...fountainsForTiles(rows, tiles, grid).byTile]);
  const b = JSON.stringify([...fountainsForTiles([...rows].reverse(), tiles, grid).byTile]);
  assert.equal(a, b);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `fountainsForTiles` and the tool. `fetch` uses Node 22 `fetch`, writes `{ source, licence: 'CC0', fetched, counts: { inFrame, byArt, dropped }, fountains }` (JSON, no spaces), prints counts. `apply` reads `index.json` for the grid and every `tiles/*.json`, writes back each tile with `fountains` set (key deleted when empty), `JSON.stringify` without spaces as `tools/tile-world.mjs` does; prints kept / dropped. A second `apply` leaves `git status` unchanged.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): fountains tool fetches and applies Zürich fountains to tiles (#1720)`

### Task 4: Data run — fetch and apply

**Files:** `poc/webgpu-zuerich/data/fountains.json`, `poc/webgpu-zuerich/data/tiles/*.json`

**Interfaces:**
- Consumes: the Task 3 CLI.

- [ ] **Step 1:** `node poc/webgpu-zuerich/tools/fountains.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/fountains.json`. Expected: about 838 in frame after dropping 9 emergency fountains (565 trough, 136 column, 137 figure as of 2026-12-12; ± a few is fine). If the WFS is unreachable from the runner, stop this task, keep the others, and say in the PR body that the data run is an operator step.
- [ ] **Step 2:** `node poc/webgpu-zuerich/tools/fountains.mjs apply --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data`. Expected: ≈ 798 kept, ≈ 40 dropped `inBuilding`, ≈ 159 tiles with a `fountains` key.
- [ ] **Step 3:** Run `apply` again; `git status --short poc/webgpu-zuerich/data/tiles` must be the same list as after Step 2 and `git diff --stat` unchanged.
- [ ] **Step 4: Commit** — `feat(poc): Zürich fountains in the tiles (#1720)`

### Task 5: The `fountains` tile stage and meshes

**Files:** `poc/webgpu-zuerich/js/zuerich-fountain-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: `fountainShape`, `FOUNTAIN_WATER_COLOUR` (Task 2); `threeLib`, `addTileCell` (`zuerich-tile-fade.js`); `spend`, `startStep` (`zuerich-step-work.js`).
- Produces: `fountainTileSteps(rows, groundAt, materials, cell, lib) → { stone: Mesh|null, water: Mesh|null, info: { count, byKind: [trough, column, figure], water } | null }` (generator); `createFountainStoneMaterial()` and `createFountainWaterMaterial()` exported from `zuerich-materials.js`; `group.userData.fountains` = `info`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tile-mesh.test.mjs`: change the expected list in `buildTile_yieldsPerStage` to end with `'fountains'` (the spec adds the stage) and add:

```js
test('buildTile_fountainsStageBuildsStoneAndWaterMeshes', () => {
  const tile = view.tile('2_2');
  const [x, z] = [tile.box.x0 + 100, tile.box.z0 + 100];
  tile.data.fountains = [[x, z, 0, 0, 0, 1], [x + 10, z, 0, 1, 1, 0], [x + 20, z, 0, 2, 3, 1]];
  try {
    const group = build('2_2');
    const named = (name) => meshesOf(group).filter((mesh) => mesh.name === name);
    assert.equal(named('fountains').length, 1);
    assert.equal(named('fountain-water').length, 1);
    assert.equal(named('fountains')[0].geometry.getAttribute('position').count, 60 + 102 + 216);
    assert.equal(named('fountain-water')[0].geometry.getAttribute('position').count, 6 + 24);
    assert.deepEqual(group.userData.fountains, { count: 3, byKind: [1, 1, 1], water: 2 });
    const y = named('fountains')[0].geometry.getAttribute('position').array[1];
    assert.ok(y >= view.heightAt(x, z) - 0.01 && y <= view.heightAt(x, z) + 1.3);
  } finally {
    delete tile.data.fountains;
  }
});

test('buildTile_allFountainsOffMeansNoWaterMesh', () => {
  const tile = view.tile('2_2');
  tile.data.fountains = [[tile.box.x0 + 50, tile.box.z0 + 50, 0, 0, 0, 0]];
  try {
    const group = build('2_2');
    assert.equal(meshesOf(group).filter((mesh) => mesh.name === 'fountain-water').length, 0);
  } finally {
    delete tile.data.fountains;
  }
});

test('buildTile_noFountainsKeyMeansNothing', () => {
  const group = build('2_2');
  assert.equal(meshesOf(group).filter((mesh) => mesh.name.startsWith('fountain')).length, 0);
  assert.equal(group.userData.fountains, null);
});
```

(Use the file's existing `build`, `meshesOf`, `view` helpers; if `tile.box` is not on the record, use `tileBox` from `zuerich-tile-grid.js` with `FIXTURE_GRID`.)

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — FAIL.
- [ ] **Step 3: Implement** `zuerich-fountain-mesh.js` (shape positions offset by `groundAt(x, z)` once per fountain; `position` + `color` attributes on stone, `position` on water; `computeVertexNormals`; cell stamped via `addTileCell`; `spend('vertex', n)` per fountain; stone `castShadow`/`receiveShadow` true, water `receiveShadow` true), the `fountains` stage in `STAGES` and `DETAIL_STAGES`, `userData.fountains` in `buildTile`, and the two materials (`fountain/stone`: `MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 })`; `fountain/water`: `MeshStandardNodeMaterial({ color: 0x3d6f86, roughness: 0.08, metalness: 0 })`, both layer `detail`).
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — all PASS (step-budget tests included).
- [ ] **Step 5: Commit** — `feat(poc): draw Zürich fountains as two meshes per tile (#1720)`

### Task 6: Page hook, page test, docs, verification

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `CREDITS.md`

**Interfaces:**
- Consumes: `group.userData.fountains` (Task 5).
- Produces: `window.__poc.tiles.fountains(id) → { count, byKind, water } | null`.

- [ ] **Step 1: Write the failing page test** in `tests/test_poc_webgpu_zuerich.py`:

```python
@BOTH_BACKENDS
def test_fountains_drawn_per_tile(poc_page):
    open_rendered_page(poc_page)
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    with_fountains = [t for t in loaded if tile_file(t).get("fountains")]
    assert with_fountains, loaded
    for t in with_fountains:
        info = poc_page.evaluate(f"(id) => {TILES}.fountains(id)", t)
        rows = tile_file(t)["fountains"]
        assert info["count"] == len(rows), (t, info)
        assert sum(info["byKind"]) == info["count"], info
        assert info["water"] == sum(1 for r in rows if r[5] == 1), info
    for t in loaded:
        if not tile_file(t).get("fountains"):
            assert poc_page.evaluate(f"(id) => {TILES}.fountains(id)", t) is None, t
```

- [ ] **Step 2: Run** — `python -m pytest tests/test_poc_webgpu_zuerich.py -k fountains -q` → FAIL.
- [ ] **Step 3: Implement** the hook next to `rail` in `main.js` (`layers.detail.get(id)?.userData.fountains ?? null`).
- [ ] **Step 4: Run** — PASS; then the whole file `python -m pytest tests/test_poc_webgpu_zuerich.py -q` (foreground, generous timeout).
- [ ] **Step 5: Docs.** README "Fountains (#1720)" section: source URL and CC0, the measured counts, kind/material rules, placement rule, the two tool commands, that `apply` must follow every `tile-world.mjs` run; the `apply` line in the build-commands block after `tile-world.mjs`; `__poc.tiles.fountains(id)` in the `__poc.tiles` list. `CREDITS.md`, the Zürich PoC line: add "fountains: Brunnen © Stadt Zürich, Open Government Data, CC0".
- [ ] **Step 6: Look check.** Screenshot (Playwright, `?webgl=1`) at spot Niederdorfstrasse and at the Jupiterbrunnen (Neumarkt/Spiegelgasse), chase view, Mittag: fountains stand beside the street, level, not in the road or a wall. Attach both to the PR.
- [ ] **Step 7: Commit** — `feat(poc): __poc.tiles.fountains hook, docs and credits for Zürich fountains (#1720)`
