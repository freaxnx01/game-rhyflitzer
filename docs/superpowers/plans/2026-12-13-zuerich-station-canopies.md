# Zürich Station Platforms and Canopies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw the surface train platforms of the Zürich PoC as raised slabs and the OSM roofs over them as flat canopies on columns (HB, Stadelhofen, Enge, Wiedikon, Hardbrücke, Altstetten, …), leaving tram stops and underground platforms out.

**Architecture:** A pure module (`zuerich-stations.js`) filters Overpass elements (joining multipolygon outers), keeps canopies that overlap a platform, places columns along each covered platform's long axis and cuts everything per tile. A node tool fetches Overpass into a committed `data/stations.json` and applies it as a `stations` key onto the committed `data/tiles/*.json`. A new `stations` tile stage builds three meshes (platforms, canopies, instanced columns) with heights from `view.heightAt` at build time.

**Tech Stack:** vanilla ES modules, three.js WebGPU (vendored), `node --test`, pytest + Playwright page tests.

**Spec:** `docs/superpowers/specs/2026-12-13-zuerich-station-canopies-design.md`

## Global Constraints

- PoC only: nothing outside `poc/webgpu-zuerich/` and `tests/`. The game, `CHANGELOG.md` and `CREDITS.md` stay untouched (CREDITS already credits OSM, ODbL).
- Source: Overpass `https://overpass-api.de/api/interpreter`, bbox `(47.348,8.484,47.405,8.597)`, `way|relation["railway"="platform"]`, `way|relation["building"="roof"]`, `out geom;`. Licence ODbL. Node tests never hit the network.
- Frame transform: `[E, N] = wgsToLv95(lat, lon)` (`editor/geo.js`), `x = E − origin.E`, `z = −(N − origin.N)`, origin from `data/meta.json`; x/z rounded to 0.1 m.
- Surface platform: `railway=platform`, a ring (closed way or joined relation outers), not `tram=yes`, not `bus=yes`, not `location=underground`, not `tunnel=yes`, not `indoor=yes`, `layer > -2`, not (`layer < 0` and `covered=yes`). `layer` = first number of the tag, 0 when missing/unparsable.
- Canopy: `building=roof`, `0 <= layer <= 1`, ring overlaps a kept platform ring (a vertex of either inside the other).
- Columns: principal axis of the platform vertices, spacing **12 m**, first station half a spacing in from the projection minimum, kept inside platform ∩ canopy and ≥ **1.0 m** from every platform edge; de-duplicated within 0.5 m per canopy.
- Tile record: `stations: { platforms: [{ id, ring }], canopies: [{ id, h, ring }], columns: [[x, z, k], …] }`, `k` = canopy index in that tile; assigned by vertex centroid; key appended last; no key when all three lists are empty.
- Heights: platform top `heightAt + 0.55`, platform wall bottom `heightAt − 0.3`; canopy top `max(heightAt over ring) + (h ?? 6)`, thickness **0.35**; columns 0.4 × 0.4 from platform top to canopy underside.
- Meshes per tile: `station-platforms`, `station-canopies` (merged), `station-columns` (instanced), group `stations`, layer `detail`, materials `station/platform` (`0xb9b5ac`, r 0.9), `station/canopy` (`0x5d6166`, r 0.6, m 0.3), `station/column` (`0x3d4045`); empty list → no mesh.
- `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges', 'tunnels', 'stations', 'trees']`.
- No step may need more than 2 GB (`systemd-run --user --scope -p MemoryMax=2G` on agent-dev).

## Review Focus

1. A relation whose outer ring is split over several member ways, one reversed, must join into one ring; an unclosable remainder is dropped, not drawn open — test in Task 1.
2. A roof that only touches a tram stop (no train platform) must not become a canopy — test in Task 1.
3. A canopy whose outline crosses a tile edge (HB track-field roof) must land in exactly one tile, with all its columns — test in Task 2.
4. A tile without the `stations` key (fixture tiles, lake) must build no station meshes and must still yield inside the stage (the step-budget test counts inner yields) — test in Task 4.
5. A column must never be placed outside the platform ring (would stand on a track) even when the platform is L-shaped or curved — test in Task 1.

---

### Task 1: Filters, rings, canopy match and columns (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-stations.js`, `tests/poc-zuerich-stations.test.mjs`

**Interfaces:**
- Consumes: `pointInRing(x, z, ring)` from `js/zuerich-geom.js`.
- Produces: `ringsOf(element) → [[[lat, lon], …], …]`; `isSurfacePlatform(tags) → boolean`; `isCanopy(tags) → boolean`; `stationsFromOverpass(elements, project) → { platforms: [{ id, ring }], canopies: [{ id, h, ring }], dropped: { lines, tramBus, underground, roofsAway, roofsLayer } }` (`project(lat, lon) → [x, z]`, rings without closing point, sorted by id); `columnsUnder(platformRing, canopyRing, spacing = 12) → [[x, z], …]` (ascending projection on the axis oriented x ≥ 0, z ≥ 0 when x is 0); constants `COLUMN_SPACING = 12`, `COLUMN_EDGE = 1.0`.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringsOf, isSurfacePlatform, isCanopy, stationsFromOverpass, columnsUnder } from '../poc/webgpu-zuerich/js/zuerich-stations.js';

const g = (pts) => pts.map(([lat, lon]) => ({ lat, lon }));
const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: g(pts) });
const identity = (lat, lon) => [lon, lat];             // tests use lon = x, lat = z
const box = (x0, z0, x1, z1) => [[z0, x0], [z0, x1], [z1, x1], [z1, x0], [z0, x0]];

test('ringsOf_joinsRelationOutersEitherWayAndDropsOpenRest', () => {
  const rel = { type: 'relation', id: 7, tags: {}, members: [
    { role: 'outer', geometry: g([[0, 0], [0, 10]]) },
    { role: 'outer', geometry: g([[10, 10], [0, 10]]) },          // reversed
    { role: 'outer', geometry: g([[10, 10], [0, 0]]) },
    { role: 'outer', geometry: g([[50, 50], [60, 60]]) },         // cannot close
    { role: 'inner', geometry: g([[2, 2], [3, 3], [2, 3], [2, 2]]) }
  ] };
  const rings = ringsOf(rel);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 4);                                // closed, closing point kept here
  assert.deepEqual(ringsOf(way(1, {}, [[0, 0], [0, 5]])), []);
});

test('isSurfacePlatform_keepsTrainDropsTramBusUnderground', () => {
  assert.equal(isSurfacePlatform({ railway: 'platform', train: 'yes' }), true);
  assert.equal(isSurfacePlatform({ railway: 'platform', layer: '-1' }), true);            // Wiedikon, in a cut
  for (const tags of [{ tram: 'yes' }, { bus: 'yes' }, { location: 'underground' }, { tunnel: 'yes' }, { indoor: 'yes' },
    { layer: '-2' }, { layer: '-1', covered: 'yes' }]) assert.equal(isSurfacePlatform({ railway: 'platform', ...tags }), false, JSON.stringify(tags));
  assert.equal(isCanopy({ building: 'roof', layer: '1' }), true);
  assert.equal(isCanopy({ building: 'roof', layer: '4' }), false);                       // Hardbrücke bridge level
  assert.equal(isCanopy({ building: 'roof', layer: '-1' }), false);
});

test('stationsFromOverpass_keepsOnlyRoofsOverTrainPlatforms', () => {
  const elements = [
    way(1, { railway: 'platform', train: 'yes' }, box(0, 0, 100, 8)),
    way(2, { railway: 'platform', tram: 'yes' }, box(500, 0, 540, 3)),
    way(3, { railway: 'platform' }, [[0, 200], [0, 300]]),                               // a line
    way(10, { building: 'roof', layer: '1', height: '6' }, box(10, -2, 90, 10)),
    way(11, { building: 'roof', layer: '1' }, box(505, -1, 530, 4)),                      // tram shelter
    way(12, { building: 'roof', layer: '1' }, box(300, 300, 310, 310))                    // car port
  ];
  const out = stationsFromOverpass(elements, identity);
  assert.deepEqual(out.platforms.map((p) => p.id), ['w1']);
  assert.deepEqual(out.canopies.map((c) => [c.id, c.h]), [['w10', 6]]);
  assert.deepEqual(out.dropped, { lines: 1, tramBus: 1, underground: 0, roofsAway: 2, roofsLayer: 0 });
  assert.equal(out.platforms[0].ring.length, 4);                                         // closing point removed
});

test('columnsUnder_runAlongTheLongAxisInsideBothRings', () => {
  const platform = [[0, 0], [100, 0], [100, 8], [0, 8]];
  const canopy = [[10, -2], [88, -2], [88, 10], [10, 10]];
  const cols = columnsUnder(platform, canopy);
  assert.deepEqual(cols, [[18, 4], [30, 4], [42, 4], [54, 4], [66, 4], [78, 4]]);
});

test('columnsUnder_neverOutsideAnLShapedPlatform', () => {
  const platform = [[0, 0], [60, 0], [60, 4], [4, 4], [4, 60], [0, 60]];
  const canopy = [[-5, -5], [70, -5], [70, 70], [-5, 70]];
  for (const [x, z] of columnsUnder(platform, canopy)) {
    assert.ok(x >= 1 && z >= 1 && (x <= 3 || z <= 3), `${x},${z}`);
  }
});
```

(Stations run from the centroid's projection −50 to +50: x 6, 18, … 90; 6 and 90 lie outside the canopy x 10…88, so 18…78 are kept. Orient the axis so its x component is ≥ 0 (z ≥ 0 when x is 0) and return the columns in ascending projection — that makes the order fixed.)

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-stations.test.mjs` — FAIL (module missing).
- [ ] **Step 3: Implement** `zuerich-stations.js` (no three.js, no DOM). Ring join: take an outer way, append any remaining way whose first or last point equals the ring's last point (reversing as needed) until closed or nothing fits; repeat. Overlap = any vertex of either ring inside the other (`pointInRing`). Principal axis: covariance of the vertices about their centroid, axis = eigenvector of the larger eigenvalue (`θ = ½·atan2(2·sxz, sxx − szz)`); edge distance by point–segment distance to every platform edge.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): pure station platform and canopy selection for Zürich (#1905)`

### Task 2: Per-tile cut and the `station-canopies.mjs` tool

**Files:** `poc/webgpu-zuerich/js/zuerich-stations.js`, `poc/webgpu-zuerich/tools/station-canopies.mjs`, `tests/poc-zuerich-stations.test.mjs`

**Interfaces:**
- Consumes: Task 1; `tileId` from `js/zuerich-tile-grid.js` (or `floor((x − x0) / size)`, `floor((z − z0) / size)` as the fountains/lamps tools do); `wgsToLv95` from `editor/geo.js`.
- Produces: `stationsForTiles({ platforms, canopies }, grid) → Map<tileId, { platforms, canopies, columns: [[x, z, k], …] }>`. CLI: `node poc/webgpu-zuerich/tools/station-canopies.mjs fetch --meta <meta.json> --out <stations.json>` and `… apply --stations <stations.json> --data <data dir>`.

- [ ] **Step 1: Write the failing tests** (append)

```js
import { stationsForTiles } from '../poc/webgpu-zuerich/js/zuerich-stations.js';

const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 1 };

test('stationsForTiles_canopyOverTheEdgeLandsOnceWithAllItsColumns', () => {
  const stations = {
    platforms: [{ id: 'w1', ring: [[440, 0], [560, 0], [560, 8], [440, 8]] }],    // centroid x 500 -> tile 1_0
    canopies: [{ id: 'w10', h: 6, ring: [[400, -2], [580, -2], [580, 10], [400, 10]] }]   // centroid x 490 -> tile 0_0
  };
  const tiles = stationsForTiles(stations, grid);
  assert.deepEqual(tiles.get('0_0').canopies.map((c) => c.id), ['w10']);
  assert.equal(tiles.get('0_0').platforms.length, 0);
  assert.deepEqual(tiles.get('1_0').platforms.map((p) => p.id), ['w1']);
  assert.equal(tiles.get('1_0').columns.length, 0);
  const cols = tiles.get('0_0').columns;
  assert.ok(cols.length >= 9 && cols.every(([, , k]) => k === 0));
  assert.ok(cols.some(([x]) => x > 500) && cols.some(([x]) => x < 500));
});

test('stationsForTiles_isDeterministic', () => {
  const stations = { platforms: [{ id: 'w1', ring: [[0, 0], [100, 0], [100, 8], [0, 8]] }], canopies: [{ id: 'w10', h: null, ring: [[10, -2], [90, -2], [90, 10], [10, 10]] }] };
  const a = JSON.stringify([...stationsForTiles(stations, grid)]);
  assert.equal(a, JSON.stringify([...stationsForTiles(structuredClone(stations), grid)]));
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `stationsForTiles` and the tool. `fetch`: POST the query (`out geom;`), up to 4 tries with 15/30/60 s back-off when the answer is not JSON; project; write `{ source, licence: 'ODbL', fetched, counts: { platforms, canopies, dropped }, platforms, canopies }` compact; print counts. `apply`: read `index.json` (`tile` grid) and every `tiles/*.json`, delete any `stations` key, set the new one last where a tile has any rows, write with the same serialisation the tiles use now (compact `JSON.stringify`), print platforms / canopies / columns / tiles. A second `apply` changes nothing.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): station-canopies tool fetches and applies Zürich stations to tiles (#1905)`

### Task 3: Data run — fetch and apply

**Files:** `poc/webgpu-zuerich/data/stations.json`, `poc/webgpu-zuerich/data/tiles/*.json`

**Interfaces:**
- Consumes: the Task 2 CLI.

- [ ] **Step 1:** `node poc/webgpu-zuerich/tools/station-canopies.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/stations.json`. Expected (OSM as of 2026-12-13, ± a few): 41 platforms, 27 canopies; HB's roof (≈ 44,100 m², `h` 6) present. If Overpass stays unreachable from the runner, stop this task, keep the others, and say in the PR body that the data run is an operator step.
- [ ] **Step 2:** `node poc/webgpu-zuerich/tools/station-canopies.mjs apply --stations poc/webgpu-zuerich/data/stations.json --data poc/webgpu-zuerich/data`. Expected: ≈ 20–25 tiles with a `stations` key, `7_3` with HB platforms 3–18, `8_3` with the HB roof and its columns, `9_6` with Stadelhofen.
- [ ] **Step 3:** Run `apply` again; `git diff --stat` must be unchanged from Step 2.
- [ ] **Step 4: Commit** — `feat(poc): Zürich station platforms and canopies in the tiles (#1905)`

### Task 4: Draw platforms, canopies and columns — the `stations` stage

**Files:** `poc/webgpu-zuerich/js/zuerich-station-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: tile record `stations` (Task 2 shape); `capGeometry`, `mergeGeometries` from `js/zuerich-mesh.js`; `plainMaterial` from `js/zuerich-rail-mesh.js`; the tile-cell attribute pattern of `js/zuerich-roads.js`.
- Produces: `stationTileSteps(stations, heightAt, materials, cell, lib = threeLib)` → Group `stations`, `userData = { platforms, canopies, columns }` (counts); constants `PLATFORM_HEIGHT = 0.55`, `PLATFORM_FOOT = 0.3`, `CANOPY_DEFAULT_H = 6`, `CANOPY_THICKNESS = 0.35`, `COLUMN_SIZE = 0.4`; `STAGES.stations`; `DETAIL_STAGES` with `'stations'` between `'tunnels'` and `'trees'`; `group.userData.stations` set by `buildTile`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tile-mesh.test.mjs` (use the file's `view`, `build`, `meshesOf`, `stubCache`, `fakeLib`):

```js
const named = (group, name) => meshesOf(group).filter((mesh) => mesh.name === name);

test('buildTile_stationsBuildPlatformCanopyAndColumns', () => {
  const tile = view.tile('2_2');
  const { x0, z0 } = tile.box;
  const [x, z] = [x0 + 100, z0 + 100];
  tile.data.stations = {
    platforms: [{ id: 'w1', ring: [[x, z], [x + 100, z], [x + 100, z + 8], [x, z + 8]] }],
    canopies: [{ id: 'w10', h: null, ring: [[x + 10, z - 2], [x + 90, z - 2], [x + 90, z + 10], [x + 10, z + 10]] }],
    columns: [[x + 18, z + 4, 0], [x + 30, z + 4, 0]]
  };
  try {
    const group = build('2_2');
    assert.equal(named(group, 'station-platforms').length, 1);
    assert.equal(named(group, 'station-canopies').length, 1);
    assert.equal(named(group, 'station-columns')[0].count, 2);
    assert.deepEqual(group.userData.stations, { platforms: 1, canopies: 1, columns: 2 });
    const top = Math.max(...tile.data.stations.canopies[0].ring.map(([a, b]) => view.heightAt(a, b))) + 6;
    const ys = named(group, 'station-canopies')[0].geometry.getAttribute('position').array.filter((_, i) => i % 3 === 1);
    assert.ok(Math.abs(Math.max(...ys) - top) < 1e-3 && Math.abs(Math.min(...ys) - (top - 0.35)) < 1e-3);
    const py = named(group, 'station-platforms')[0].geometry.getAttribute('position').array;
    assert.ok(Math.abs(Math.max(...py.filter((_, i) => i % 3 === 1)) - (Math.max(...[[x, z], [x + 100, z], [x + 100, z + 8], [x, z + 8]].map(([a, b]) => view.heightAt(a, b))) + 0.55)) < 0.2);
  } finally {
    delete tile.data.stations;
  }
});

test('buildTile_noStationsKeyBuildsNoStationMeshes', () => {
  const group = build('2_2');
  assert.equal(meshesOf(group).filter((mesh) => mesh.name.startsWith('station-')).length, 0);
  assert.deepEqual(group.userData.stations, { platforms: 0, canopies: 0, columns: 0 });
});
```

Also update the two pinning assertions: `:226` becomes `['terrain', 'roads', 'rail', 'bridges', 'tunnels', 'stations', 'trees']` (comment `// #1905: 'stations' before 'trees'`); `:634` (`'trees'` last) stays as is. This is a spec change, not a test bent to green.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — FAIL.
- [ ] **Step 3: Implement** `zuerich-station-mesh.js`: platform top = `capGeometry(ring, 0, lib)` with each vertex y set to `heightAt(x, z) + 0.55`, plus one wall quad per edge from `heightAt − 0.3` to the top; canopy = top cap at `top`, a flipped cap at `top − 0.35`, edge walls; columns = `InstancedMesh(BoxGeometry(0.4, 1, 0.4) translated so its base is y 0)`, matrix per column translate to `(x, heightAt + 0.55, z)`, scale y to `(canopy top − 0.35) − (heightAt + 0.55)` (skip a column whose height ≤ 0.5). Materials via `materials.get('station/…', 'detail', () => plainMaterial(lib, hex, r, m))`. Yield after each of the three parts. `STAGES.stations`: `yield;` first (so a tile without the key still steps), then add the group, set `context.stations`; `buildTile` initialises `context.stations = { platforms: 0, canopies: 0, columns: 0 }` and copies it to `userData.stations`. `disposeTile` already frees instanced meshes — check `station-columns` is covered.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — all PASS (step-budget and stage-order tests included).
- [ ] **Step 5: Commit** — `feat(poc): draw Zürich station platforms, canopies and columns (#1905)`

### Task 5: Page hook, page test, docs, look check

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: `group.userData.stations` (Task 4).
- Produces: `window.__poc.tiles.stations(id) → { platforms, canopies, columns } | null`.

- [ ] **Step 1: Write the failing page test** in `tests/test_poc_webgpu_zuerich.py` (helpers as the existing tile tests use them):

```python
@BOTH_BACKENDS
def test_station_platforms_and_canopies_per_tile(poc_page):
    open_rendered_page(poc_page)
    for t in poc_page.evaluate(f"{TILES}.loaded"):
        info = poc_page.evaluate(f"(id) => {TILES}.stations(id)", t)
        rows = tile_file(t).get("stations", {"platforms": [], "canopies": [], "columns": []})
        assert info["platforms"] == len(rows["platforms"]), (t, info)
        assert info["canopies"] == len(rows["canopies"]), (t, info)
        assert info["columns"] <= len(rows["columns"]), (t, info)
```

- [ ] **Step 2: Run** `python -m pytest tests/test_poc_webgpu_zuerich.py -k station_platforms -q` — FAIL.
- [ ] **Step 3: Implement** the hook next to `rail` in `main.js` (`layers.detail.get(id)?.userData.stations ?? null`).
- [ ] **Step 4: Run** — PASS; then the whole file `python -m pytest tests/test_poc_webgpu_zuerich.py -q` in the foreground with a generous timeout.
- [ ] **Step 5: Docs.** README "Station platforms and canopies (#1905)" section: source (Overpass, ODbL), the filters, the measured counts (41 platforms / 71,178 m², 27 canopies / 61,865 m², HB roof 44,121 m²), the heights, the two tool commands, that `apply` must follow every `tile-world.mjs` run; the `apply` line in the build-commands block after `tile-world.mjs`; `stations(id)` in the `__poc.tiles` list.
- [ ] **Step 6: Look check.** Playwright screenshots (`?webgl=1`, day) flying over HB's track field from the west and at Stadelhofen: platforms beside the tracks, roof slabs on columns, no column on a track, no roof over a tram stop. Attach both to the PR.
- [ ] **Step 7: Commit** — `feat(poc): __poc.tiles.stations hook and docs for Zürich stations (#1905)`
