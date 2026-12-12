# Zürich frame west to Schlieren (all of Altstetten) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the Zürich PoC frame to LV95 E 2'676'000 … 2'687'500, N 1'243'500 … 1'251'000 so the whole Quartier Altstetten (Farbhof, Grünau, Werdhölzli) is streamed, with the origin and the 500 m grid alignment unchanged.

**Architecture:** `TILE` in `js/zuerich-tile-grid.js` moves 6 columns west and 2 rows north (all code is grid-driven, so no logic changes); the data set in `poc/webgpu-zuerich/data/` is rebuilt end to end on `agent-jobs` with the existing pipeline and tiler; tests that address real-frame tiles shift their ids by +6/+2.

**Tech Stack:** vanilla JS ES modules, node `node:test`, Python pytest + Playwright (GPU browser), `pipeline/*.py`, `tools/tile-world.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-frame-west-altstetten-design.md`

## Global Constraints

- New frame LV95 **E 2676000 … 2687500, N 1243500 … 1251000**; world x **−7376 … 4124**, z **−3628 … 3872**.
- `TILE = { x0: -7376, z0: -3628, size: 500, cols: 23, rows: 15 }`.
- Origin `47.371939 8.542539` (E 2683375.0097175282, N 1247374.9992174963), base 392: unchanged.
- Old tile id `i_j` → new `(i+6)_(j+2)`. `FIXTURE_GRID` and its ids unchanged.
- World build, sidecars and tiler run on `agent-jobs` only, each under `systemd-run --user --scope -q -p MemoryMax=<n>G -p MemorySwapMax=0`. Never on agent-dev.
- Never loosen a test: shift an id, never delete the assertion.
- No new landmark models; `landmarks.yaml`, `assets/landmarks/` untouched.

## Review Focus

- A west or north tile that holds no data (only Schlieren/Limmat area): the page must show coarse ground there, no load error loop — covered by `index.json` listing only tiles with data, asserted in Task 3.
- The fade texture is sized `cols × rows`: a 23 × 15 texture must address tile `22_14` — covered by Task 1's `tileCell(22, 14) === 344`.
- The big map layer at 0.25 px/m grows to 2875 × 1875 px — must stay under the 4096 texture limit; Task 5 asserts the map test still passes with the new frame aspect.
- `index.json`'s 4 m-snapped frame must equal `TILE`'s box exactly, or the streamer and the tiler disagree on ids — Task 3.
- The start pose (Limmatquai, x 16.0, z −125.5) must keep its world position; only its tile id changes (`14_7`) — Task 4.

---

### Task 1: Move the tile grid

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-grid.js`, `tests/poc-zuerich-tile-grid.test.mjs`, `poc/webgpu-zuerich/js/zuerich-tile-fade.js`, `poc/webgpu-zuerich/js/zuerich-map.js`

**Interfaces:**
- Produces: `TILE` = `{ x0: -7376, z0: -3628, size: 500, cols: 23, rows: 15 }` (same export name, frozen).

- [ ] **Step 1: Update the pinned grid tests in `tests/poc-zuerich-tile-grid.test.mjs`**

```js
test('tile_valuesPinned', () => {
  assert.deepEqual({ ...TILE }, { x0: -7376, z0: -3628, size: 500, cols: 23, rows: 15 });
});

test('tileOf_frameCorners', () => {
  assert.deepEqual(tileOf(-7376, -3628), { i: 0, j: 0 });
  assert.deepEqual(tileOf(4123.9, 3871.9), { i: 22, j: 14 });
  assert.equal(tileOf(4200, 0), null);
  assert.equal(tileOf(-7377, 0), null);
  assert.equal(tileOf(0, -3629), null);
});

// #1775: the west edge of Altstetten (E 2676224.8 → x ≈ -7150) and the Werdhölzli strip (N 1250196 → z ≈ -2821) are in
test('tileOf_altstettenWestAndWerdhoelzliAreInside', () => {
  assert.deepEqual(tileOf(-7150, 0), { i: 0, j: 7 });
  assert.notEqual(tileOf(-4608, -2821), null);
});

test('tilesAt_edgeAndCorner', () => {
  const ids = (x, z) => tilesAt(x, z).map(t => tileId(t.i, t.j)).sort();
  assert.deepEqual(ids(-376, 0), ['13_7', '14_7']);
  assert.deepEqual(ids(-376, -128), ['13_6', '13_7', '14_6', '14_7']);
  assert.deepEqual(ids(16, -126), ['14_7']);
});

test('tileCell_14_7_is175', () => assert.equal(tileCell(14, 7), 175));
test('tileCell_lastCell_is344', () => assert.equal(tileCell(22, 14), 344));

test('boxDistance_insideZero_outsideEuclid', () => {
  assert.equal(boxDistance(tileBox(14, 7, TILE), 16, -126), 0);
  assert.ok(Math.abs(boxDistance(tileBox(18, 6, TILE), 16, -126) - 1608) < 0.01);
});
```

Replace the old `tileOf_frameCorners`, `tilesAt_edgeAndCorner`, `tileCell_8_5_is93`, `boxDistance_insideZero_outsideEuclid` with the above (same assertions, shifted). Keep `tileId_roundTrip` (pure) and every `FIXTURE_GRID` test as is. Shift any other real-frame id in this file the same way (+6/+2).

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test tests/poc-zuerich-tile-grid.test.mjs`
Expected: FAIL in `tile_valuesPinned` / `tileOf_frameCorners` (TILE is still 17 × 13).

- [ ] **Step 3: Change `TILE` in `js/zuerich-tile-grid.js`** to the Global Constraints value; doc comment "The whole Zürich frame: 23 x 15 tiles of 500 m (#1775: west to the city boundary at Schlieren, north over Werdhölzli)". Fix the stale "17 x 13 texture" comment in `zuerich-tile-fade.js:1` to "a cols x rows texture" and `zuerich-map.js:13` to "2875 x 1875 px for the 11500 x 7500 m frame".

- [ ] **Step 4: Run, expect PASS**

Run: `node --test tests/poc-zuerich-tile-grid.test.mjs tests/poc-zuerich-tile-fade.test.mjs tests/poc-zuerich-streamer.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit** — `feat(poc): Zürich tile grid reaches west to Schlieren (#1775)`

### Task 2: Rebuild the frame data on agent-jobs

**Files:** `poc/webgpu-zuerich/data/index.json`, `poc/webgpu-zuerich/data/meta.json`, `poc/webgpu-zuerich/data/global.json`, `poc/webgpu-zuerich/data/far.json`, `poc/webgpu-zuerich/data/map.json`, `poc/webgpu-zuerich/data/jump.json`, `poc/webgpu-zuerich/data/coarse.zth`, `poc/webgpu-zuerich/data/tiles/`

**Interfaces:**
- Consumes: `TILE` from Task 1 (the tiler imports it).
- Produces: a data set whose `index.json` has `frame = { x0: -7376, x1: 4124, z0: -3628, z1: 3872 }` and `tile = { x0: -7376, z0: -3628, size: 500, cols: 23, rows: 15 }`.

- [ ] **Step 1: Re-confirm the edge** on agent-jobs from `build/boundaries.osm.pbf` (`osmium tags-filter … r/boundary=administrative`): relation 1701557 (Altstetten) min E ≈ 2676225, max N ≈ 1250860 (pyproj, EPSG:4326 → 2056). Expected: rounded out to 500 m = E 2676000, N 1251000. If it differs, stop and report — the grid in Task 1 must match.

- [ ] **Step 2: Build the world** (README build block, new frame):

```bash
systemd-run --user --scope -q -p MemoryMax=4G -p MemorySwapMax=0 \
  python pipeline/osm.py world --lv95 2676000 1243500 2687500 1251000 --origin 47.371939 8.542539 --max-side 12000 \
  --extract cache/osm/switzerland-latest.osm.pbf --out build/ --all-buildings
```

Expected: `build/meta.json` `bbox.lv95 == [2676000, 1243500, 2687500, 1251000]`, origin unchanged.

- [ ] **Step 3: Rebuild every sidecar** with the README commands (osmium cut, gwr fetch+join, parks, stations, districts, places with the same `--ids`), using the new frame + 1 km lon/lat box derived exactly as osm.py derives today's `8.470532,47.327428,8.611103,47.405198`. Each under `systemd-run … MemoryMax`.

- [ ] **Step 4: Run the tiler** (README command, out to `poc/webgpu-zuerich/data`, `MemoryMax=2G`; raise only if it exits 137). Delete stale `data/tiles/*` first so no old-id file survives. Record the printed tile count, building count, raw and gzip sizes.

- [ ] **Step 5: Verify** `python3 -c` on `data/index.json`: `frame`/`tile` equal the Interfaces values; `meta.json` bbox is the new one; every `tiles/<id>.json` listed in `index.json` exists and no file is unlisted.

- [ ] **Step 6: Commit** (scp/git from agent-dev, not from agent-jobs) — `feat(poc): re-cut Zürich tiles for the Altstetten frame (#1775)`

### Task 3: Pin the shipped data to the grid

**Files:** `tests/poc-zuerich-frame-data.test.mjs`

**Interfaces:**
- Consumes: `TILE` (Task 1), `data/index.json` and `data/jump.json` (Task 2).

- [ ] **Step 1: Write the test**

```js
// #1775: the shipped data and TILE agree, and the new west/north strips are in the J directory.
test('indexJson_frameAndTileEqualTILE', () => {
  assert.deepEqual(index.tile, { ...TILE });
  assert.deepEqual(index.frame, { x0: -7376, x1: 4124, z0: -3628, z1: 3872 });
  assert.deepEqual(meta.bbox.lv95, [2676000, 1243500, 2687500, 1251000]);
});
test('indexJson_everyTileIdIsOnTheGrid', () => {
  for (const id of Object.keys(index.tiles)) {
    const { i, j } = parseTileId(id);
    assert.ok(i >= 0 && i < TILE.cols && j >= 0 && j < TILE.rows, id);
  }
});
test('indexJson_newWestColumnHoldsData', () => {
  assert.ok(Object.keys(index.tiles).some(id => parseTileId(id).i < 6));
});
test('jumpJson_findsFarbhofWerdhoelzli', () => {
  const streets = new Set(jump.entries.filter(e => e.ref.kind === 'street').map(e => e.ref.street));
  for (const name of ['Farbhofstrasse', 'Werdhölzlistrasse', 'Werdhölzli']) assert.ok(streets.has(name), name);
});
```

(`index`, `meta`, `jump` read with `fs.readFileSync` from `poc/webgpu-zuerich/data/`.)

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-frame-data.test.mjs` — Expected: PASS (against the Task 2 data; FAIL against the old data, check with `git stash` if Task 2 is not yet in).

- [ ] **Step 3: Commit** — `test(poc): pin the Zürich data set to the Altstetten frame (#1775)`

### Task 4: Shift real-frame tile ids in tests

**Files:** `tests/test_poc_webgpu_zuerich.py`, `tests/test_poc_webgpu_zuerich_shots.py`, `tests/poc-zuerich-tile-mesh.test.mjs`

- [ ] **Step 1: Shift the literals** (spec id table): `test_poc_webgpu_zuerich.py` `"8_5"` → `"14_7"` (start tile), `"7_3"` → `"13_5"` (track field); comment "(8500 x 6500 m)" → "(11500 x 7500 m)". `test_poc_webgpu_zuerich_shots.py` `["8_5", "8_4"]` → `["14_7", "14_6"]`, `hideDetail(…, "8_5")` → `"14_7"`. `poc-zuerich-tile-mesh.test.mjs` `realTree('15_5')` and its messages / test name → `21_7`. Grep `tests/` for any other quoted id that reads a real `data/tiles/` file and shift it; leave `FIXTURE_GRID` and synthetic ids.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — Expected: PASS (bldg 58743743 is homed in `21_7`). Run `pytest tests/test_poc_shared_page.py -q` — PASS.

- [ ] **Step 3: Commit** — `test(poc): shift Zürich tile ids for the wider grid (#1775)`

### Task 5: J reaches the new west, page tests on the GPU browser

**Files:** `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Write the page test** (same helpers as `test_j_street_row_with_kreis_then_numbers_step_then_jump_to_the_house`):

```python
def test_j_farbhofstrasse_jumps_into_the_new_west_and_streams_it(poc_page):
    """#1775: Farbhof lies west of the old frame edge (x -4376); J finds it, jumps, and its tile is drawn."""
    # open J, type "farbhofstrasse", Enter; wait for __poc.waitTiles()
    state = ...  # window.__poc.state()
    assert state["tile"] in loaded_tiles(poc_page)
    assert parse_i(state["tile"]) < 6          # a new west column
    assert state["pose"]["x"] < -4376
```

- [ ] **Step 2: Run the Zürich page suite on the GPU browser**: `PW_CDP_ENDPOINT=<gpu browser> pytest tests/test_poc_webgpu_zuerich.py tests/test_poc_webgpu_zuerich_shots.py -q` (foreground, generous timeout). Expected: all PASS, including the map-aspect test (reads `index.json`) and the start-ring test (19 tiles around `14_7`).

- [ ] **Step 3: Run the full node suite** `node --test tests/` — Expected: PASS.

- [ ] **Step 4: Commit** — `test(poc): J jumps into the Altstetten west strip (#1775)`

### Task 6: README and CHANGELOG

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1: README numbers**: line 8 ("from Altstetten to the Zoo", 8.5 × 6.5 km, 29,848 buildings) → "from the city boundary at Schlieren to the Zoo", 11.5 × 7.5 km, new count; line 243 `Fläche 8.5 × 6.5 km = 55.25 km²` → `Fläche 11.5 × 7.5 km = 86.25 km²`; line 247 grid "17 x 13 … x -4376 … 4124, z -2628 … 3872, 221 hold data" → "23 x 15 … x -7376 … 4124, z -3628 … 3872, <n> hold data"; build block `--lv95 2676000 1243500 2687500 1251000 … --max-side 12000` and the new cut box; line 307 tiler memory/building count from Task 2's output; districts line "11 Kreise and 30 Quartiere reach the frame" from the new `jump.json`. Add a sentence on how the edge was derived (relation 1701557, rounded out to the 500 m grid).

- [ ] **Step 2: CHANGELOG** under `[Unreleased]` (time from `TZ=Europe/Zurich date '+%F %H:%M'`): "`<ts>` Zürich now reaches west to **Schlieren**: all of **Altstetten**, with Farbhof, Grünau and **Werdhölzli**."

- [ ] **Step 3: Commit** — `docs(poc): Zürich frame numbers for the Altstetten extension (#1775)`
