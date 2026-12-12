# Zürich Car Parks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Multi-storey (GWR "Garagengebäude") and underground (Stadt Zürich public car parks) car parks in the Zürich PoC that the car drives into: entrance ramp, stacked levels joined by ramps, pillars, walls, painted bays, roof deck.

**Architecture:** A pure module (`zuerich-car-parks.js`) lays out a car park inside an oriented rectangle (decks, stacked ramps, walls, pillars, bays, underground lid and outside ramp) and indexes baked car parks for the car (`surfaceAt`, `wallsNear`, `ceilingAt`, `inside`). A node tool (`tools/car-parks.mjs`) fetches the city's WFS points once into a committed list and `apply`s candidates (GWR 1242 buildings + OGD points) onto the committed tiles as `carParks` / `carParkHoles`. The tiled world merges the index into its bridges API, the car sim and camera respect it, the terrain drops hole triangles, and a tile stage `carParks` draws one concrete and one paint mesh per tile.

**Tech Stack:** vanilla ES modules, three.js WebGPU (vendored, node materials), `node --test`, pytest + Playwright page tests.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-car-parks-design.md`

## Global Constraints

- PoC only: nothing outside `poc/webgpu-zuerich/`, `tests/`, `CREDITS.md`. The game, `pipeline/` and `CHANGELOG.md` stay untouched.
- Source: WFS `https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentlich_zugaengliche_Parkhaeuser?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=poi_parkhaus_view&outputFormat=GeoJSON&srsName=EPSG:2056`, licence CC0. Node tests never hit the network. No Overpass, no OSM extract.
- Frame transform: `x = E − origin.E`, `z = −(N − origin.N)`, origin from `data/meta.json`.
- Constants (exported from `zuerich-car-parks.js` as `CAR_PARK`): `LEVEL 3.0`, `SLAB 0.3`, `RAMP_W 3.6`, `RAMP_LEN 20`, `RAMP_START 2`, `PARAPET 1.1`, `BAY_W 2.5`, `BAY_D 5.0`, `AISLE 6.0`, `PILLAR 0.5`, `PILLAR_STEP 7.5`, `MIN_SHORT 16`, `MIN_LONG 30`, `MAX_LEVELS_UP 8`, `MAX_LEVELS_DOWN 4`, `SLOPE_MAX 2.0`, `BAY_AREA 25`, `ENTRANCE_W 6`, `CONNECTOR 6`, `LINE_W 0.12`.
- Multi-storey candidate: `gwr[id].gklas === 1242`, area ≥ 600 m², `h ≥ 6`, rect short side ≥ 16, long side ≥ 30, terrain range over rect ≤ 2.0. Decks `n = clamp(round(h / 3), 2, 8)`, deck k at `y0 + 3k`, `y0` = terrain at the entrance midpoint; top deck is the open roof.
- Underground candidate: every in-frame OGD point not assigned to a multi-storey car park. Footprint = matched building rect if area ≥ 300 m² (clamped to ≤ 80 × 60), else 40 × 30 centred on the point, long side parallel to the nearest drivable road. Levels `n = clamp(ceil(capacity · 25 / area), 1, 4)`, floor k (1…n) at `g − 3k`, `g` = min terrain over the rect corners.
- Drivable road = `cls` not in `footway, path, cycleway, steps, track, bridleway, corridor, platform`, and not `bridge`, `layer === 0`. Ribbon half width `max(road.w || 4, 2.5) / 2`.
- Outside ramp placement: parallel to the rect edge nearest a drivable road, inner side 0.5 m off it; centred, then shifted ±5 m steps; first strip that overlaps no building, overlaps no road ribbon except within 3 m of its top end, and has its top end within 8 m of a drivable road. Else drop with reason `no-ramp`.
- Tile keys: `carParks: [{ id, name, kind: 'up'|'down', rect, decks: [{ y, ring }], ramps: [{ ring, y0, y1, axis }], walls: [{ ring, y0, y1 }], pillars: [[x, z]], bays: [{ y, quads }], lid: { ring, y } | null, holes: [ring], buildingId, capacity }]` in the tile holding the rect centre; `carParkHoles: [ring]` in every tile a hole's box meets. Coordinates 0.01 m. No key when empty. `apply` is idempotent (byte-identical second run).
- Exactly one concrete and at most one paint mesh per tile with car parks; none otherwise. `DETAIL_STAGES` becomes `['terrain', 'roads', 'rail', 'bridges', 'carParks', 'trees']`.
- No step may use more than 2 GB (`systemd-run --user --scope -p MemoryMax=2G` for `apply` on agent-dev).

## Review Focus

- Driving the street over an underground car park (lid): expected the car stays on the street, never drops to level −1 — test in Task 2.
- Halfway up a ramp, the deck above is within reach of a naive "highest surface" rule: expected no snap upward — test in Task 2.
- A car below a house in an underground level: expected the house's footprint not to push it — test in Task 6.
- A car park whose rect straddles a tile edge, car queried from the neighbour tile: expected the same surface and walls — test in Task 5.
- Running `apply` twice: expected byte-identical tiles — test in Task 4.

---

### Task 1: Layout inside a rectangle (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-car-parks.js`, `tests/poc-zuerich-car-parks.test.mjs`

**Interfaces:**
- Produces: `CAR_PARK` (frozen constants above); `rectFrame(rect) → { toWorld(u, v) → [x, z], toLocal(x, z) → [u, v], long, short }` where `rect = [cx, cz, w, d, angle]` as tile buildings carry it (u along the longer side); `layoutLevels({ rect, floors: number[], kind, entranceSide: 1|-1 }) → { decks, ramps, walls, pillars, bays }` in the baked shape of the Global Constraints (no `lid`, `holes`).

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAR_PARK, rectFrame, layoutLevels } from '../poc/webgpu-zuerich/js/zuerich-car-parks.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

const rect = [100, 50, 40, 20, 0];               // 40 m along x, 20 m along z
test('rectFrame_roundTripsAndOrdersSides', () => {
  const f = rectFrame([0, 0, 10, 30, 0.3]);
  assert.equal(f.long, 30); assert.equal(f.short, 10);
  const [x, z] = f.toWorld(3, -2); const [u, v] = f.toLocal(x, z);
  assert.ok(Math.abs(u - 3) < 1e-9 && Math.abs(v + 2) < 1e-9);
});
test('layoutLevels_upStacksRampsOneLevelApart', () => {
  const L = layoutLevels({ rect, floors: [10, 13, 16], kind: 'up', entranceSide: 1 });
  assert.equal(L.decks.length, 3);
  assert.deepEqual(L.ramps.map((r) => [r.y0, r.y1]), [[10, 13], [13, 16]]);
  assert.ok(Math.abs(Math.hypot(L.ramps[0].axis[1][0] - L.ramps[0].axis[0][0], L.ramps[0].axis[1][1] - L.ramps[0].axis[0][1]) - CAR_PARK.RAMP_LEN) < 1e-6);
});
test('layoutLevels_deckLeavesRampStripOpen', () => {
  // a point in the middle of ramp 0's strip is not on deck 1 (the deck the ramp climbs to is open over the climb)
  const L = layoutLevels({ rect, floors: [10, 13], kind: 'up', entranceSide: 1 });
  const [a, b] = L.ramps[0].axis; const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  assert.equal(pointInRing(mid[0], mid[1], L.decks[1].ring), false);
});
test('layoutLevels_baysAvoidPillarsAndStrip', () => {
  const L = layoutLevels({ rect, floors: [10, 13], kind: 'up', entranceSide: 1 });
  assert.ok(L.bays.every((row) => row.quads.length > 0));
  assert.ok(L.pillars.length > 0);
});
test('layoutLevels_downWallsReachLevelAbove', () => {
  const L = layoutLevels({ rect, floors: [-3, -6], kind: 'down', entranceSide: 1 });
  assert.ok(L.walls.every((w) => w.y1 - w.y0 >= CAR_PARK.LEVEL - CAR_PARK.SLAB - 1e-6));
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-car-parks.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `rectFrame` and `layoutLevels`**

Ramp strip on the long side `v = entranceSide · (short/2 − RAMP_W/2)`, from `u = −long/2 + RAMP_START` to `+RAMP_LEN`; every ramp in the same strip. Deck k's ring = rect minus the strip segment of the ramp that climbs to it (L-shape); deck 0 is the full rect minus ramp 0's strip. Walls per deck: parapet chunks ≤ 4 m (`PARAPET` high, `y0 = y`, `y1 = y + PARAPET`) for `up`, full height (`y1 = y + LEVEL − SLAB`) for `down`; open over the ramp's arrival and, on deck 0 (`up`) / level −1 (`down`), over an `ENTRANCE_W` gap centred on the entrance long side. Pillars at `PILLAR_STEP` on `v = ±(short/2 − BAY_D)`, not in the strip or entrance. Bays: `BAY_W × BAY_D` outlines along both long sides as `LINE_W` quads, skipping strip, entrance and pillars.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-car-parks.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-car-parks.js tests/poc-zuerich-car-parks.test.mjs
git commit -m "feat(poc): lay out Zürich car park levels and ramps (#1776)"
```

### Task 2: Runtime index — surface, walls, ceiling, inside (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-car-parks.js`, `tests/poc-zuerich-car-parks.test.mjs`

**Interfaces:**
- Consumes: `layoutLevels` (Task 1).
- Produces: `createCarParkIndex(carParks) → { surfaceAt(x, z, y) → number|null, wallsNear(x, z, r, y) → ring[], ceilingAt(x, z, y) → number, inside(x, z, y) → boolean, buildingIds: Set, rects: rect[] }`; `EMPTY_CAR_PARKS` (an index over `[]`).

- [ ] **Step 1: Write the failing tests**

```js
import { createCarParkIndex } from '../poc/webgpu-zuerich/js/zuerich-car-parks.js';
const down = { id: 'd', kind: 'down', rect, ...layoutLevels({ rect, floors: [-3], kind: 'down', entranceSide: 1 }),
  lid: { ring: [[80, 40], [120, 40], [120, 60], [80, 60]], y: 0 }, holes: [], buildingId: null };
test('surfaceAt_streetOverUndergroundStaysOnLid', () => {
  const idx = createCarParkIndex([down]);
  assert.equal(idx.surfaceAt(110, 50, 0.2), 0);
  assert.equal(idx.surfaceAt(110, 50, -2.9), -3);
});
test('surfaceAt_midRampDoesNotSnapToDeckAbove', () => {
  const up = { id: 'u', kind: 'up', rect, ...layoutLevels({ rect, floors: [0, 3, 6], kind: 'up', entranceSide: 1 }), lid: null, holes: [] };
  const idx = createCarParkIndex([up]);
  const [a, b] = up.ramps[1].axis; const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  assert.ok(Math.abs(idx.surfaceAt(mid[0], mid[1], 4.5) - 4.5) < 0.05);
});
test('wallsNear_onlyAtTheirHeight', () => {
  const up = { id: 'u', kind: 'up', rect, ...layoutLevels({ rect, floors: [0, 3, 6], kind: 'up', entranceSide: 1 }), lid: null, holes: [] };
  const idx = createCarParkIndex([up]);
  assert.ok(idx.wallsNear(80.5, 41, 3, 6).length > 0);
  assert.equal(idx.wallsNear(80.5, 41, 3, 20).length, 0);
});
test('ceilingAt_belowSlabAbove', () => {
  const up = { id: 'u', kind: 'up', rect, ...layoutLevels({ rect, floors: [0, 3], kind: 'up', entranceSide: -1 }), lid: null, holes: [] };
  assert.ok(Math.abs(createCarParkIndex([up]).ceilingAt(110, 50, 0) - (3 - 0.3)) < 1e-6);
  assert.equal(createCarParkIndex([]).ceilingAt(110, 50, 0), Infinity);
});
test('inside_trueOnLevelFalseHighAbove', () => {
  const idx = createCarParkIndex([down]);
  assert.equal(idx.inside(110, 50, -3), true);
  assert.equal(idx.inside(110, 50, 10), false);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-car-parks.test.mjs`
Expected: FAIL, `createCarParkIndex` not exported.

- [ ] **Step 3: Implement `createCarParkIndex`**

Grid of 32 m cells (`makeGrid`, `gridAdd`, `gridQuery` from `../../../world.js`) over rect boxes, ramp boxes and wall boxes. `surfaceAt`: highest `bridgeAccepts(surface, y)` among decks (`pointInRing`), ramps (height linear along `axis`), and the lid (in lid ring, not in any `holes` ring). Walls and pillars (pillar = `PILLAR` square ring, `y0` lowest floor, `y1` top deck) kept when `y0 − 0.2 ≤ y ≤ y1`. `ceilingAt`: min of `deck.y − SLAB` and `lid.y − SLAB` above `y + 0.5` at the point. `inside`: in rect or a ramp ring and `lowest − 1.5 ≤ y ≤ top + 3`.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-car-parks.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-car-parks.js tests/poc-zuerich-car-parks.test.mjs
git commit -m "feat(poc): index Zürich car parks for ground, walls and ceiling (#1776)"
```

### Task 3: Candidates and outside-ramp placement (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-car-park-plan.js`, `tests/poc-zuerich-car-park-plan.test.mjs`

**Interfaces:**
- Consumes: `CAR_PARK`, `rectFrame`, `layoutLevels` (Task 1).
- Produces: `ogdInFrame(geojson, origin, frame) → [{ poiId, name, address, capacity, x, z }]`; `planCarParks({ buildings, gwr, roads, ogd, heightAt }) → { carParks: [baked car park], dropped: { [reason]: count } }` with reasons `small`, `slope`, `no-ramp`, `no-road`; `placeOutsideRamp(rect, { buildings, roads, lidY }) → { ring, axis, y0, y1, connector } | null`.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ogdInFrame, planCarParks, placeOutsideRamp } from '../poc/webgpu-zuerich/js/zuerich-car-park-plan.js';

const flat = () => 0;
const road = (pts, extra = {}) => ({ id: 1, cls: 'residential', w: 6, bridge: false, layer: 0, pts, ...extra });
const garage = { id: 7, h: 12, rect: [0, 0, 50, 24, 0], ring: [[-25, -12], [25, -12], [25, 12], [-25, 12]], st: 'Sihlquai', addr: '41' };

test('ogdInFrame_mapsLv95AndCapacity', () => {
  const f = { type: 'Feature', geometry: { type: 'Point', coordinates: [2683385, 1247365] },
    properties: { poi_id: 'ph006', name: 'Hauptbahnhof', adresse: 'Sihlquai 41', anzahl_oeffentliche_pp: 176 } };
  assert.deepEqual(ogdInFrame({ features: [f] }, { E: 2683375, N: 1247375 }, { x0: -50, x1: 50, z0: -50, z1: 50 }),
    [{ poiId: 'ph006', name: 'Hauptbahnhof', address: 'Sihlquai 41', capacity: 176, x: 10, z: 10 }]);
});
test('planCarParks_gwrGarageBecomesUpWithDecksFromHeight', () => {
  const { carParks } = planCarParks({ buildings: [garage], gwr: { 7: { gklas: 1242 } }, roads: [road([[-40, 20], [40, 20]])], ogd: [], heightAt: flat });
  assert.equal(carParks.length, 1);
  assert.equal(carParks[0].kind, 'up');
  assert.equal(carParks[0].decks.length, 4);           // round(12 / 3)
  assert.equal(carParks[0].buildingId, 7);
});
test('planCarParks_smallGarageDropped', () => {
  const small = { ...garage, rect: [0, 0, 20, 12, 0], ring: [[-10, -6], [10, -6], [10, 6], [-10, 6]] };
  const { carParks, dropped } = planCarParks({ buildings: [small], gwr: { 7: { gklas: 1242 } }, roads: [], ogd: [], heightAt: flat });
  assert.equal(carParks.length, 0); assert.equal(dropped.small, 1);
});
test('planCarParks_ogdPointOutsideGarageBecomesDownWithLevelsFromCapacity', () => {
  const house = { id: 9, h: 15, rect: [0, 0, 40, 30, 0], ring: [[-20, -15], [20, -15], [20, 15], [-20, 15]], st: 'X', addr: '1' };
  const { carParks } = planCarParks({ buildings: [house], gwr: {}, roads: [road([[-60, 30], [60, 30]])],
    ogd: [{ poiId: 'p', name: 'Test', address: 'X 1', capacity: 100, x: 0, z: 0 }], heightAt: flat });
  assert.equal(carParks[0].kind, 'down');
  assert.deepEqual(carParks[0].decks.map((d) => d.y), [-3, -6, -9]);   // ceil(100*25/1200) = 3
  assert.equal(carParks[0].lid.y, 0);
  assert.equal(carParks[0].holes.length, 1);
});
test('placeOutsideRamp_noRoomBetweenHousesGivesNull', () => {
  const rect = [0, 0, 40, 30, 0];
  const wall = (cx) => ({ id: cx, rect: [cx, 0, 40, 60, 0], ring: [[cx - 20, -30], [cx + 20, -30], [cx + 20, 30], [cx - 20, 30]] });
  const buildings = [{ id: 1, rect: [0, 25, 80, 20, 0], ring: [[-40, 15.2], [40, 15.2], [40, 35], [-40, 35]] }, wall(-41), wall(41)];
  assert.equal(placeOutsideRamp(rect, { buildings, roads: [road([[-60, 40], [60, 40]])], lidY: 0 }), null);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-car-park-plan.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the three functions**

Matching an OGD point to a building: same `st` and lower-cased `addr` first (OGD `adresse` = street + last token), else the building whose ring holds the point. A GWR 1242 building with an OGD point takes its name and capacity; that point is used. Entrance side = the rect long side nearest a drivable road (`no-road` when none within 40 m). For `down`, `holes = [ramp.ring]` and the ramp + connector go into `ramps`; for `up`, `holes = [rect ring]`. Ids: `up-<buildingId>` / `down-<poiId>`. Round every coordinate to 0.01 m. Sort output by id.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-car-park-plan.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-car-park-plan.js tests/poc-zuerich-car-park-plan.test.mjs
git commit -m "feat(poc): pick and place Zürich car parks from GWR and city data (#1776)"
```

### Task 4: The `car-parks.mjs` tool and the data run

**Files:** `poc/webgpu-zuerich/tools/car-parks.mjs`, `poc/webgpu-zuerich/data/car-parks-ogd.json`, `poc/webgpu-zuerich/data/tiles/*.json`, `tests/poc-zuerich-car-park-tool.test.mjs`

**Interfaces:**
- Consumes: `ogdInFrame`, `planCarParks` (Task 3); `parseZth` (`js/zuerich-zth.js`), `createTerrainField` (`js/zuerich-terrain-field.js`) for `heightAt`.
- Produces: CLI `node tools/car-parks.mjs fetch --meta data/meta.json --out data/car-parks-ogd.json` and `node tools/car-parks.mjs apply --ogd data/car-parks-ogd.json --data data`; exported `applyCarParks(tiles: Map<id, json>, ogd, heightAt) → { tiles: Map<id, json>, stats }` for tests.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCarParks } from '../poc/webgpu-zuerich/tools/car-parks.mjs';
// two fake tiles 0_0 (box x -500..0) and 1_0 (x 0..500); a GWR garage centred at x = -5 straddling both
test('applyCarParks_writesCarParkToCentreTileAndHolesToEveryTouchedTile', () => { /* assert tiles.get('0_0').carParks.length === 1, tiles.get('1_0').carParkHoles.length === 1, no carParks key on 1_0 */ });
test('applyCarParks_isIdempotent', () => { /* JSON.stringify of two consecutive runs are equal; a second run replaces, never appends */ });
test('applyCarParks_tileWithoutCarParksGetsNoKeys', () => { /* a third empty tile has neither key */ });
```

Write each body with the fake tiles described in its comment (buildings/roads/gwr as in Task 3, `heightAt = () => 0`).

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-car-park-tool.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the tool**

`fetch` GETs the WFS (Node 22 `fetch`), keeps in-frame points via `ogdInFrame`, writes `{ source, licence: "CC0", fetched, count, points }`. `apply` loads all tiles + `.zth`, builds one `heightAt` over all tiles, removes old `carParks`/`carParkHoles` keys, plans over all buildings/roads/gwr at once, assigns, writes each tile with `JSON.stringify` (no spaces) as the tiler does, and prints kept per kind and dropped per reason. Keep only the main guard (`import.meta.url === pathToFileURL(process.argv[1]).href`) around the CLI.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-car-park-tool.test.mjs`
Expected: PASS.

- [ ] **Step 5: Data run**

Run: `cd poc/webgpu-zuerich && node tools/car-parks.mjs fetch --meta data/meta.json --out data/car-parks-ogd.json && systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node tools/car-parks.mjs apply --ogd data/car-parks-ogd.json --data data`
Expected: `fetch` reports ≈ 90 points; `apply` prints kept `up` ≥ 10 (of the 18 GWR candidates), kept `down` > 0, and the dropped reasons. Run `apply` a second time: `git diff --stat` unchanged after it. If the runner has no network, the WFS fetch is the one step to report back; do not invent `car-parks-ogd.json`.

- [ ] **Step 6: Commit**

```bash
git add poc/webgpu-zuerich/tools/car-parks.mjs poc/webgpu-zuerich/data/car-parks-ogd.json poc/webgpu-zuerich/data/tiles tests/poc-zuerich-car-park-tool.test.mjs
git commit -m "feat(poc): bake Zürich car parks into the tiles (#1776)"
```

### Task 5: World wiring — tiled world, slice view, car sim

**Files:** `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/zuerich-worldview.js`, `poc/webgpu-zuerich/js/zuerich-carsim.js`, `tests/poc-zuerich-car-park-drive.test.mjs`

**Interfaces:**
- Consumes: `createCarParkIndex`, `EMPTY_CAR_PARKS` (Task 2); `layoutLevels` (Task 1) to build synthetic car parks in tests.
- Produces: `view.bridges.ceilingAt(x, z, y) → number` and `view.carParks` (`{ inside(x, z, y), list() → [{ id, name, kind, decks, x, z }] }`) on both views; `bridges.surfaceAt`/`groundAt`/`wallsNear` include car parks; `buildingsNear` omits car-park buildings.

- [ ] **Step 1: Write the failing tests**

```js
// tests/poc-zuerich-car-park-drive.test.mjs — createTiledWorld with one fake tile whose JSON has a synthetic 'up' car park
// (layoutLevels, floors [0, 3, 6]) on the GWR building it replaces, and a road to its entrance.
test('carSim_drivesUpTwoRampsToRoofDeck', () => { /* scripted throttle/steer along entrance → ramp 0 axis → loop → ramp 1 axis; assert P.y within 0.2 of 6 at the end */ });
test('carSim_buildingRingOfCarParkDoesNotPushCar', () => { /* setPose inside the footprint at deck 0: one step keeps x/z within 0.05 m */ });
test('carSim_underHouseInUndergroundLevelIsNotPushed', () => { /* 'down' car park under a house; setPose at level -1 y -3 under the house ring: one step keeps x/z */ });
test('tiledWorld_carParkStraddlingTileEdgeAnswersFromNeighbour', () => { /* rect centred in tile A reaching into B; surfaceAt at a point in B's box equals the deck height */ });
test('sliceView_hasEmptyCarParks', () => { /* viewFromSlice(...).bridges.ceilingAt(0,0,0) === Infinity and view.carParks.inside(0,0,0) === false */ });
```

Write each body as its comment says; the drive test uses `createCarSim(view)` and `STEP`.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-car-park-drive.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement the wiring**

`buildTileSteps`: one more `yield` step building `createCarParkIndex(data.carParks || [])`; `reachOf` grows by car-park rect corners and ramp rings. In `createTiledWorld`, `surfaceAt` takes the max with each meeting tile's car-park surface; `wallsNear` concatenates; `ceilingAt` takes the min; `buildingsNear` filters ids in any loaded tile's `buildingIds`. `viewFromSlice` gets `EMPTY_CAR_PARKS`. `createCarSim.collide`: skip the building rings when `P.y < view.heightAt(P.x, P.z) − 2`.

- [ ] **Step 4: Run to verify they pass, then the whole node suite**

Run: `node --test tests/poc-zuerich-car-park-drive.test.mjs && node --test tests/poc-zuerich-*.test.mjs`
Expected: PASS, and no other PoC test turned red (`tests/poc-zuerich-fingerprint.test.mjs` included: fixture tiles have no car parks).

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-tiled-world.js poc/webgpu-zuerich/js/zuerich-worldview.js poc/webgpu-zuerich/js/zuerich-carsim.js tests/poc-zuerich-car-park-drive.test.mjs
git commit -m "feat(poc): drive into Zürich car parks (#1776)"
```

### Task 6: Drawing — stage, terrain holes, hidden buildings, camera

**Files:** `poc/webgpu-zuerich/js/zuerich-car-park-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/zuerich-ground.js`, `poc/webgpu-zuerich/js/zuerich-buildings.js`, `poc/webgpu-zuerich/js/zuerich-car.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-car-park-mesh.test.mjs`

**Interfaces:**
- Consumes: baked `carParks` / `carParkHoles` (Task 4), `view.bridges.ceilingAt`, `view.carParks.inside` (Task 5).
- Produces: `carParkTileSteps(carParks, materials, cell, lib) → Group` (generator; group named `carParks` with children `carParkConcrete`, optional `carParkPaint`, `userData = { count, decks }`); `holeFilter(rings) → (x, z) → boolean` used by the terrain surface to drop triangles.

- [ ] **Step 1: Write the failing tests**

```js
test('carParkTileSteps_oneConcreteAndOnePaintMesh', () => { /* two synthetic car parks → group.children names deep-equal ['carParkConcrete', 'carParkPaint']; empty list → null */ });
test('terrainTile_dropsTrianglesInsideCarParkHoles', () => { /* fixture tile JSON + a hole ring covering one 4 m cell: triangle count drops by the cell's 2 triangles */ });
test('drawnBuildings_omitsCarParkBuildings', () => { /* tile with carParks[0].buildingId === building.id: drawnBuildings result lacks it */ });
test('patrolSunk_skipsCarInsideCarPark', () => { /* sunk check with view.carParks.inside → true returns null */ });
test('DETAIL_STAGES_hasCarParksAfterBridges', () => { assert.deepEqual(DETAIL_STAGES, ['terrain', 'roads', 'rail', 'bridges', 'carParks', 'trees']); });
```

Follow the fakes `tests/poc-zuerich-tile-mesh.test.mjs` already injects through `lib`.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-car-park-mesh.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement**

Mesh: slab tops and undersides (`THREE.ShapeUtils.triangulateShape`, as `zuerich-buildings.js:124`), slab edges, ramps, walls, pillars, lid underside (`down`), hole side walls from ramp floor to lid + 0.9; emissive light strips every 10 m on covered levels as a second material group; bay quads into the paint mesh (white `0xe6e6e2`, `polygonOffset` −2/−2). Materials from the cache (`carParkConcrete`, `carParkLight`, `carParkPaint`, layer `detail`), cell stamped, `spend('sample', vertices)`. Terrain: `terrainTileSteps` passes `holeFilter(tile.data.carParkHoles || [])` to drop triangles whose centroid is in a hole. Buildings: `drawnBuildings` also drops `carParks[].buildingId`. Camera (`followCamera`, `zuerich-car.js:130`): `wanted.y = Math.min(wanted.y, bridges.ceilingAt(wanted.x, wanted.z, P.y) - 0.3)`. Patrol: `sunk` and `sinking` return null when `view.carParks.inside(x, z, y)`.

- [ ] **Step 4: Run to verify they pass, then the whole node suite**

Run: `node --test tests/poc-zuerich-car-park-mesh.test.mjs && node --test tests/poc-zuerich-*.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js tests/poc-zuerich-car-park-mesh.test.mjs
git commit -m "feat(poc): draw Zürich car parks and open the ground for their ramps (#1776)"
```

### Task 7: Page hook, page test, docs

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `CREDITS.md`

**Interfaces:**
- Consumes: `view.carParks.list()` (Task 5), the `carParks` tile stage (Task 6).
- Produces: `__poc.carParks.list()` on the page.

- [ ] **Step 1: Write the failing page test**

```python
def test_car_park_sihlquai_drives_to_roof(zuerich_page):
    page = zuerich_page
    parks = page.evaluate("() => __poc.carParks.list()")  # after jumping to Sihlquai 41 (x ≈ -388, z ≈ -1065)
    park = next(p for p in parks if p["kind"] == "up")
    # drive in with __poc.drive along entrance → ramps; assert the car's y reaches park["decks"][-1] within 0.3 m
    # and the console has no errors
```

Use the jump/drive helpers the other tests in `tests/test_poc_webgpu_zuerich.py` use; foreground, generous timeout.

- [ ] **Step 2: Run to verify it fails**

Run: `pytest tests/test_poc_webgpu_zuerich.py -k car_park -v`
Expected: FAIL, `__poc.carParks` undefined.

- [ ] **Step 3: Implement the hook and docs**

`__poc.carParks = { list: () => view.carParks.list() }` beside the other `__poc` members. README: section "Car parks (#1776)" with sources and licences, the measured numbers from the spec, the layout rules, the `fetch`/`apply` commands, "`apply` must follow every `tile-world.mjs` run", and the OSM-tags follow-up. CREDITS.md: "Öffentlich zugängliche Parkhäuser © Stadt Zürich, Open Government Data, CC0".

- [ ] **Step 4: Run to verify it passes**

Run: `pytest tests/test_poc_webgpu_zuerich.py -k car_park -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/main.js tests/test_poc_webgpu_zuerich.py poc/webgpu-zuerich/README.md CREDITS.md
git commit -m "docs(poc): document Zürich car parks and test the drive to the roof (#1776)"
```
