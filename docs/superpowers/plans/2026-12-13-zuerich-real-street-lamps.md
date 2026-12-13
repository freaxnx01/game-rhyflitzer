# Zürich Real Street Lamps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the procedural lamp posts of the Zürich PoC with the Stadt Zürich street-light points (CC0) wherever the city data covers a tile — posts beside the carriageway, luminaires on a span wire over it — and let the 16 night lights use the real positions.

**Architecture:** A pure module (`zuerich-street-lamps.js`) turns the city's WFS points into frame coordinates and classifies each one against the committed tile roads and buildings (hanging / post, pushed off the ribbon, dropped inside buildings). A node tool fetches the WFS into a committed list and applies it as a `lamps` key onto the committed `data/tiles/*.json`. `roadTileSteps` uses that key when present (instanced posts, heads, and a new instanced `lamp-wires` mesh) and falls back to the procedural `lampSpots` when it is absent.

**Tech Stack:** vanilla ES modules, three.js WebGPU (vendored), `node --test`, pytest + Playwright page tests.

**Spec:** `docs/superpowers/specs/2026-12-13-zuerich-real-street-lamps-design.md`

## Global Constraints

- PoC only: nothing outside `poc/webgpu-zuerich/`, `tests/`, `CREDITS.md`. The game and `CHANGELOG.md` stay untouched.
- Source: WFS `https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentliche_Beleuchtung_der_Stadt_Zuerich?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=ewz_brennstelle_p&outputFormat=GeoJSON&srsName=EPSG:2056`, licence CC0. Node tests never hit the network.
- Frame transform: `x = E − origin.E`, `z = −(N − origin.N)`, origin and frame from `data/index.json` / `data/meta.json`; x/z rounded to 0.1 m.
- Carriageway roads: `cls` not in `footway, path, cycleway, steps, track, bridleway, corridor, platform`; `(road.layer ?? 0) >= 0` (bridges count, tunnels do not); search radius **25 m**; `hw = max(road.w || 4, 2.5) / 2`; `a = atan2(dz, dx)` of the nearest segment, 4 decimals.
- Dropped: outside the frame; inside any building `ring` (`pointInRing`).
- Hanging (`kind 1`): `d < hw − 0.5`; stays at its point; `half = round1(hw + 1.0 + d)`.
- Post (`kind 0`): otherwise; `d < hw + 0.4` → moved perpendicular away from the centreline to exactly `hw + 0.4`; `half = 0`; no carriageway within 25 m → `a = 0`.
- Tile record: `lamps: [[x, z, kind, a, half], …]` sorted by x then z; no key for a tile without lamps. No key → procedural lamps as today.
- Heights: post `spot.y = ground + 7.2` (`LAMP_HEIGHT`), hanging `spot.y = ground + 6.5` (`HANG_HEIGHT`); wire at `spot.y + 0.25`, box 0.03 × 0.03 × 1 m scaled along its length to `2 * half`.
- Instance rotation about y: head by `−a`, wire by `−(a + π/2)`; procedural spots have `a = 0`.
- Meshes per tile: `lamp-posts` (post spots), `lamp-heads` (all spots), `lamp-wires` (hanging spots, material `lamp/wire`, layer `detail`); a mesh with no spots is not built.
- No step may need more than 2 GB (`systemd-run --user --scope -p MemoryMax=2G` on agent-dev).

## Review Focus

1. A point exactly on a centreline (`d = 0`) must classify as hanging with no NaN in `a` or `half` — test in Task 1.
2. A post pushed across a tile edge must land in exactly one tile, placed against the neighbour tile's road — test in Task 2.
3. A tunnel road (`layer −1`) under a street must not drive classification; a bridge deck must — test in Task 1.
4. A tile whose `lamps` is `[]` (all dropped) must build no lamp meshes and must not fall back to procedural lamps — test in Task 4.
5. The procedural fallback must keep today's post and head positions (heads still at ground + 7.2, unrotated) — test in Task 4.

---

### Task 1: Frame list and lamp placement (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-street-lamps.js`, `tests/poc-zuerich-street-lamps.test.mjs`

**Interfaces:**
- Consumes: `pointInRing(x, z, ring)` from `js/zuerich-geom.js`.
- Produces: `lampsInFrame(geojson, origin, frame) → { lamps: [[x, z], …], dropped: { outside } }`; `placeLamps(points, roads, buildings) → { placed: [[x, z, kind, a, half], …], dropped: { inBuilding } }` (placed sorted by x then z); constants `HANG_INSET = 0.5`, `POST_CLEARANCE = 0.4`, `WIRE_REACH = 1.0`, `LAMP_SEARCH = 25`.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lampsInFrame, placeLamps } from '../poc/webgpu-zuerich/js/zuerich-street-lamps.js';

const origin = { E: 2683000, N: 1247000 };
const frame = { x0: -1000, x1: 1000, z0: -1000, z1: 1000 };
const point = (E, N) => ({ geometry: { type: 'Point', coordinates: [E, N] }, properties: { art: 0, nisnr: 'LEU1' } });
const street = { cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[0, 0], [0, 400]] };   // hw 3, runs +z
const A = 1.5708;

test('lampsInFrame_transformsRoundsDropsAndSorts', () => {
  const { lamps, dropped } = lampsInFrame({ features: [point(2683100.04, 1246990), point(2682990, 1247020), point(2690000, 1247000)] }, origin, frame);
  assert.deepEqual(lamps, [[-10, -20], [100, 10]]);
  assert.deepEqual(dropped, { outside: 1 });
});

test('placeLamps_overTheCarriagewayHangs', () => {
  const { placed } = placeLamps([[0.5, 50], [0, 80]], [street], []);
  assert.deepEqual(placed, [[0, 80, 1, A, 4], [0.5, 50, 1, A, 4.5]]);
});

test('placeLamps_nearTheEdgeIsAPostPushedOut', () => {
  const { placed } = placeLamps([[2.7, 60], [-3, 70], [10, 100]], [street], []);
  assert.deepEqual(placed, [[-3.4, 70, 0, A, 0], [3.4, 60, 0, A, 0], [10, 100, 0, A, 0]]);
});

test('placeLamps_farOrFootwayOnlyIsAnUnalignedPost', () => {
  const footway = { ...street, cls: 'footway', pts: [[200, 0], [200, 400]] };
  const { placed } = placeLamps([[100, 100], [200, 50]], [street, footway], []);
  assert.deepEqual(placed, [[100, 100, 0, 0, 0], [200, 50, 0, 0, 0]]);
});

test('placeLamps_tunnelsIgnoredBridgesAndPedestrianZonesCount', () => {
  const tunnel = { ...street, layer: -1 };
  const deck = { ...street, bridge: true, layer: 1, pts: [[300, 0], [300, 400]] };
  const zone = { ...street, cls: 'pedestrian', pts: [[600, 0], [600, 400]] };
  const { placed } = placeLamps([[0.5, 50], [300, 50], [600, 50]], [tunnel, deck, zone], []);
  assert.deepEqual(placed, [[0.5, 50, 0, 0, 0], [300, 50, 1, A, 4], [600, 50, 1, A, 4]]);
});

test('placeLamps_dropsInsideBuildings', () => {
  const house = { ring: [[20, 20], [30, 20], [30, 30], [20, 30]] };
  const { placed, dropped } = placeLamps([[25, 25], [10, 100]], [street], [house]);
  assert.equal(placed.length, 1);
  assert.deepEqual(dropped, { inBuilding: 1 });
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-street-lamps.test.mjs` — FAIL (module missing).
- [ ] **Step 3: Implement** both exports in `zuerich-street-lamps.js` (no three.js import). Nearest segment by point-to-segment distance over every eligible road; push direction is the perpendicular from the foot point to the lamp (a post at `d = 0` cannot occur: `d < hw − 0.5` always hangs since `hw ≥ 1.25`).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): classify Zürich street lamps as posts or span-wire lamps (#1903)`

### Task 2: Per-tile cut and the `street-lamps.mjs` tool

**Files:** `poc/webgpu-zuerich/js/zuerich-street-lamps.js`, `poc/webgpu-zuerich/tools/street-lamps.mjs`, `tests/poc-zuerich-street-lamps.test.mjs`

**Interfaces:**
- Consumes: Task 1; `tileId`/`tileBox` from `js/zuerich-tile-grid.js` (use whichever the fountains/parking tools use; otherwise index `floor((x − x0) / size)`, `floor((z − z0) / size)`).
- Produces: `lampsForTiles(points, tilesById, grid) → { byTile: Map<id, rows>, dropped: { inBuilding } }` — places each point against the roads and buildings of the 3 × 3 neighbourhood of the tile it falls in, assigns it to the tile of its placed point, rows sorted by x then z; missing tiles contribute nothing. CLI: `node poc/webgpu-zuerich/tools/street-lamps.mjs fetch --meta <meta.json> --out <street-lamps.json>` and `… apply --lamps <street-lamps.json> --data <data dir>`.

- [ ] **Step 1: Write the failing tests** (append)

```js
import { lampsForTiles } from '../poc/webgpu-zuerich/js/zuerich-street-lamps.js';

const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 1 };

test('lampsForTiles_postPushedOverTheEdgeUsesTheNeighboursRoadAndLandsOnce', () => {
  const tiles = new Map([
    ['0_0', { roads: [], buildings: [] }],
    ['1_0', { roads: [{ ...street, pts: [[503, 0], [503, 400]] }], buildings: [] }]
  ]);
  const { byTile } = lampsForTiles([[500.1, 100]], tiles, grid);
  assert.deepEqual(byTile.get('0_0'), [[499.6, 100, 0, A, 0]]);
  assert.equal(byTile.has('1_0'), false);
});

test('lampsForTiles_isDeterministic', () => {
  const tiles = new Map([['0_0', { roads: [street], buildings: [] }]]);
  const rows = [[20, 4], [0.5, 9], [40, 9]];
  const a = JSON.stringify([...lampsForTiles(rows, tiles, grid).byTile]);
  const b = JSON.stringify([...lampsForTiles([...rows].reverse(), tiles, grid).byTile]);
  assert.equal(a, b);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `lampsForTiles` and the tool. `fetch` uses Node 22 `fetch`, writes `{ source, licence: 'CC0', fetched, counts: { total, inFrame }, lamps }` (JSON, no spaces), prints counts. `apply` reads `index.json` (`tile` grid) and every `tiles/*.json`, writes back each tile with `lamps` set (key deleted when empty) using the same serialisation as `tools/tile-world.mjs`, prints kept / dropped / posts / hanging / tiles. A second `apply` changes nothing.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(poc): street-lamps tool fetches and applies Zürich lamps to tiles (#1903)`

### Task 3: Data run — fetch and apply

**Files:** `poc/webgpu-zuerich/data/street-lamps.json`, `poc/webgpu-zuerich/data/tiles/*.json`

**Interfaces:**
- Consumes: the Task 2 CLI.

- [ ] **Step 1:** `node poc/webgpu-zuerich/tools/street-lamps.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/street-lamps.json`. Expected: total ≈ 42,522, in frame ≈ 26,833 (as of 2026-12-13; ± a few hundred is fine). If the WFS is unreachable from the runner, stop this task, keep the others, and say in the PR body that the data run is an operator step.
- [ ] **Step 2:** `node poc/webgpu-zuerich/tools/street-lamps.mjs apply --lamps poc/webgpu-zuerich/data/street-lamps.json --data poc/webgpu-zuerich/data`. Expected: ≈ 2 % dropped `inBuilding`, roughly 30–45 % hanging, ≈ 170 tiles with a `lamps` key, at most ≈ 760 rows in one tile.
- [ ] **Step 3:** Run `apply` again; `git diff --stat` must be unchanged from Step 2.
- [ ] **Step 4: Commit** — `feat(poc): Zürich street lamps in the tiles (#1903)`

### Task 4: Draw real lamps — posts, heads, span wires

**Files:** `poc/webgpu-zuerich/js/zuerich-roads.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: tile record `lamps` (Task 3 shape).
- Produces: `roadTileSteps(roads, groundAt, bridges, materials, cell, lib = threeLib, realLamps = null)` → `{ surface, lamps, spots, info }` where spots carry `{ x, z, kind, a, half, ground, y }` and `info = { real: boolean, posts, hanging }`; `realLampSpots(rows) → spots` (exported); `group.userData.lamps = info` set by `buildTile`; material key `lamp/wire` (layer `detail`).

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tile-mesh.test.mjs`:

```js
const instancedNamed = (group, name) => meshesOf(group).filter((mesh) => mesh.name === name);

test('buildTile_realLampsBuildPostsHeadsAndWires', () => {
  const tile = view.tile('2_2');
  const box = tileBox(FIXTURE_GRID, 2, 2);          // or tile.box if the record carries it
  const [x, z] = [box.x0 + 100, box.z0 + 100];
  tile.data.lamps = [[x, z, 0, 0, 0], [x + 10, z, 1, 1.5708, 4.5]];
  try {
    const group = build('2_2');
    assert.equal(instancedNamed(group, 'lamp-posts')[0].count, 1);
    assert.equal(instancedNamed(group, 'lamp-heads')[0].count, 2);
    assert.equal(instancedNamed(group, 'lamp-wires')[0].count, 1);
    assert.deepEqual(group.userData.lamps, { real: true, posts: 1, hanging: 1 });
    const [post, hang] = group.userData.lampSpots;
    assert.ok(Math.abs(post.y - (view.heightAt(x, z) + 7.2)) < 0.05);
    assert.ok(Math.abs(hang.y - (view.heightAt(x + 10, z) + 6.5)) < 0.05);
    const wire = instancedNamed(group, 'lamp-wires')[0].instanceMatrix.array;
    assert.ok(Math.abs(wire[13] - (hang.y + 0.25)) < 1e-4);                       // translation y
    assert.ok(Math.abs(Math.hypot(wire[0], wire[2]) - 9) < 1e-3);                 // local x scaled to 2 * half
  } finally {
    delete tile.data.lamps;
  }
});

test('buildTile_emptyRealLampsMeansNoLampMeshes', () => {
  const tile = view.tile('2_2');
  tile.data.lamps = [];
  try {
    const group = build('2_2');
    assert.equal(meshesOf(group).filter((mesh) => mesh.name.startsWith('lamp-')).length, 0);
    assert.deepEqual(group.userData.lamps, { real: true, posts: 0, hanging: 0 });
  } finally {
    delete tile.data.lamps;
  }
});

test('buildTile_noLampsKeyKeepsProceduralLamps', () => {
  const group = build('2_2');
  const { lampSpots, lamps } = group.userData;
  assert.equal(lamps.real, false);
  assert.equal(lamps.posts, lampSpots.length);
  assert.equal(instancedNamed(group, 'lamp-wires').length, 0);
  const heads = instancedNamed(group, 'lamp-heads')[0].instanceMatrix.array;
  assert.ok(lampSpots.every((spot, k) => Math.abs(heads[k * 16 + 13] - (spot.ground + 7.2)) < 1e-4 && heads[k * 16] === 1));
});
```

(Pick a fixture tile that has lit roads for the last test if `2_2` has none; use the file's existing `build`, `meshesOf`, `view` helpers.)

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — FAIL.
- [ ] **Step 3: Implement** in `zuerich-roads.js`: `HANG_HEIGHT = 6.5`, `WIRE_LIFT = 0.25`; `realLampSpots`; head geometry built at y = 0 and every instance matrix written by hand (column-major, rotation about y by θ: `[c·sx, 0, −s·sx, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]` with `c = cos θ`, `s = sin θ`, `sx` the length scale, 1 for heads/posts); posts over `kind 0` spots at `spot.ground`; heads over all spots at `spot.y`, θ = `−a`; wires over `kind 1` spots at `spot.y + 0.25`, θ = `−(a + π/2)`, `sx = 2 * half`, geometry `BoxGeometry(1, 0.03, 0.03)`, material `materials.get('lamp/wire', 'detail', () => city.createStructureMaterial(0x2b2d30, 0.6))`. Procedural spots get `kind 0`, `a 0`, `half 0`. In `zuerich-tile-mesh.js`: `STAGES.roads` passes `tile.data.lamps ?? null`, stores `info` as `context.lampInfo`; `buildTile` sets `userData.lamps`; `disposeTile` already frees instanced meshes — check `lamp-wires` is covered.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — all PASS (including the existing `lamp-posts`/`lamp-heads` name test and step-budget tests).
- [ ] **Step 5: Commit** — `feat(poc): draw real Zürich street lamps with span wires (#1903)`

### Task 5: Page hook, page test, docs, look check

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `CREDITS.md`

**Interfaces:**
- Consumes: `group.userData.lamps` (Task 4).
- Produces: `window.__poc.tiles.lamps(id) → { real, posts, hanging } | null`.

- [ ] **Step 1: Write the failing page test** in `tests/test_poc_webgpu_zuerich.py`:

```python
@BOTH_BACKENDS
def test_real_street_lamps_per_tile(poc_page):
    open_rendered_page(poc_page)
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    real = [t for t in loaded if "lamps" in tile_file(t)]
    assert real, loaded
    for t in loaded:
        info = poc_page.evaluate(f"(id) => {TILES}.lamps(id)", t)
        rows = tile_file(t).get("lamps")
        if rows is None:
            assert info["real"] is False, (t, info)
            continue
        assert info["real"] is True, (t, info)
        assert info["posts"] + info["hanging"] == len(rows), (t, info)
        assert info["hanging"] == sum(1 for r in rows if r[2] == 1), (t, info)
```

- [ ] **Step 2: Run** `python -m pytest tests/test_poc_webgpu_zuerich.py -k real_street_lamps -q` — FAIL.
- [ ] **Step 3: Implement** the hook next to `rail` in `main.js` (`layers.detail.get(id)?.userData.lamps ?? null`).
- [ ] **Step 4: Run** — PASS; then the whole file `python -m pytest tests/test_poc_webgpu_zuerich.py -q` in the foreground with a generous timeout.
- [ ] **Step 5: Docs.** README "Street lamps (#1903)" section: source URL and CC0, the measured counts (42,522 total, 26,833 in frame, 43.6 % on the ribbon), the post/hanging rule with its numbers, the two tool commands, that `apply` must follow every `tile-world.mjs` run, that tiles without the key keep procedural lamps; the `apply` line in the build-commands block after `tile-world.mjs`; `lamps(id)` in the `__poc.tiles` list. `CREDITS.md`, the Zürich PoC line: add "street lamps: Öffentliche Beleuchtung © Stadt Zürich, Open Government Data, CC0".
- [ ] **Step 6: Look check.** Playwright screenshots (`?webgl=1`, Nacht) at spots Niederdorfstrasse and Bahnhofstrasse, chase view: lamps hang over the street on wires, posts stand beside it, no post in a lane. Attach both to the PR.
- [ ] **Step 7: Commit** — `feat(poc): __poc.tiles.lamps hook, docs and credits for Zürich street lamps (#1903)`
