# Zürich squares as paved areas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw Zürich's squares and pedestrian areas in the WebGPU PoC as one paving surface per tile, with kerb bands toward streets, and stop drawing their outline ribbons.

**Architecture:** A Python step fetches `place=square`, `highway=pedestrian` areas and `area:highway=pedestrian|footway` from Overpass, assembles and dissolves the polygons in world metres and writes `build/squares.json`. A node tool clips them into the committed tile JSONs (`squares`, `squareRoads`). A new tile stage `squares` draws them flush over the terrain (under the road ribbons), and the roads stage skips the hidden ribbons.

**Tech Stack:** Python 3 (`requests`, `shapely`, `pyproj` via `pipeline/geo.py`, pytest), vanilla ES modules + three.js WebGPU node materials, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-squares-design.md`

## Global Constraints

- PoC only: touch nothing outside `poc/webgpu-zuerich/`, `pipeline/squares_osm.py`, `pipeline/tests/test_squares_osm.py`, `tests/poc-zuerich-*.test.mjs`. No `CHANGELOG.md` entry (PoC changes do not touch the game changelog).
- No new npm or pip packages (`requests`, `shapely` are already in `pipeline/requirements.txt`).
- World coordinates: `x = E − origin.E`, `z = origin.N − N`, via `geo.Frame(origin.lat, origin.lon).to_game(lon, lat)`; rounded to 0.01 m.
- `SQUARE_LIFT = 0.04` m (roads stay at `ROAD_LIFT = 0.06`); kerb band 0.15 m wide at `SQUARE_LIFT + 0.005`.
- Tones `SQUARE_TONES = ['slabs', 'sett', 'asphalt']`; colours `slabs 0xa7a39b`, `sett 0x8a857c`, `asphalt 0x5a5c60`, `KERB_STONE 0xcfcbc2`.
- `MIN_AREA = 4` m²; lattice cell 4 m, world-aligned (cell edges at multiples of 4).
- Tile JSON written with `JSON.stringify(obj)` (no spaces); `squares` / `squareRoads` keys absent when empty.
- Non-drivable classes: `pedestrian`, `footway`, `path`, `steps`, `cycleway`, `track`, `bridleway`, `corridor`, `platform`.
- Overpass: POST `https://overpass-api.de/api/interpreter`, timeout 180 s, three tries 30 s apart, generic User-Agent `rhyflitzer-poc-squares` (no personal data).
- Headless verification runs in the foreground; commit and push before starting it.

## Review Focus

- A square crossing a tile edge: both tiles draw their clipped half, no gap and no overlap at the seam → `cutSquares` test in Task 2.
- A street running across a square: its asphalt stays visible over the paving → lift test in Task 3 (`SQUARE_LIFT < ROAD_LIFT`) and the roads-kept test in Task 2.
- A building or fountain mapped as an inner ring: no paving over it → hole tests in Tasks 1 and 3.
- A tile with no square: byte-identical after `tile-squares.mjs` → idempotence test in Task 2.
- Overpass down or rate-limited: the step fails loudly and writes no file → fetch-failure test in Task 1.

---

### Task 1: Fetch and assemble the squares (`pipeline/squares_osm.py`)

**Files:** `pipeline/squares_osm.py`, `pipeline/tests/test_squares_osm.py`

**Interfaces:**
- Produces: `build/squares.json` = `{ "version": 1, "source": "OpenStreetMap (Overpass)", "fetched": "YYYY-MM-DD", "counts": {...}, "squares": [{ "id": str, "ways": [int], "tone": "slabs"|"sett"|"asphalt", "ring": [[x, z], ...], "holes": [[[x, z], ...], ...] }] }`.
- Python API: `classify(tags) -> tuple[str, str] | None`, `polygons(element) -> shapely.Geometry | None`, `dissolve(items) -> list[tuple[str, list[int], shapely.Geometry]]` (tone, way ids, polygon), `minus_water(geom, water_rings) -> shapely.Geometry`, `records(elements, frame, water_rings) -> list[dict]`, `fetch(query, cache: Path | None, post=requests.post) -> dict`, `main(argv=None) -> int`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_squares_osm.py` (geometries in lon/lat near the origin 47.371939, 8.542539; build elements as Overpass `out geom` dicts: `{"type": "way", "id", "tags", "geometry": [{"lat", "lon"}, ...]}`, relations with `"members": [{"type": "way", "ref", "role", "geometry": [...]}]`):

```python
def test_classify_sources_tones_and_skips():
    assert S.classify({"area:highway": "pedestrian"}) == ("area_highway", "slabs")
    assert S.classify({"area:highway": "footway", "surface": "sett"}) == ("area_highway", "sett")
    assert S.classify({"highway": "pedestrian", "area": "yes", "surface": "asphalt"}) == ("pedestrian", "asphalt")
    assert S.classify({"highway": "pedestrian", "type": "multipolygon"}) == ("pedestrian", "slabs")
    assert S.classify({"place": "square", "surface": "unhewn_cobblestone"}) == ("square", "sett")
    assert S.classify({"highway": "pedestrian"}) is None            # a loop path, not an area
    assert S.classify({"area:highway": "traffic_island"}) is None
    assert S.classify({"area:highway": "primary"}) is None
    assert S.classify({"place": "square", "surface": "fine_gravel"}) is None
    assert S.classify({"place": "square", "surface": "grass"}) is None
    assert S.classify({"highway": "pedestrian", "area": "yes", "bridge": "yes"}) is None
    assert S.classify({"highway": "pedestrian", "area": "yes", "layer": "1"}) is None
    assert S.classify({"place": "square", "covered": "yes"}) is None
    assert S.classify({"place": "square", "bridge": "no", "layer": "0"}) == ("square", "slabs")

def test_relation_keeps_its_inner_ring_as_a_hole():
    # 40 x 40 m outer, 10 x 10 m inner
    rec = S.records([relation_with_hole()], FRAME, [])[0]
    assert len(rec["holes"]) == 1
    assert abs(shapely.Polygon(rec["ring"], rec["holes"]).area - 1500) < 15

def test_dissolve_priority_leaves_no_overlap():
    # a place=square (slabs) half covered by an area:highway=pedestrian (sett)
    recs = S.records([square_way(), area_highway_way_overlapping()], FRAME, [])
    polys = [shapely.Polygon(r["ring"], r["holes"]) for r in recs]
    assert sum(p.area for p in polys) == pytest.approx(shapely.union_all(polys).area, rel=1e-3)
    assert {r["tone"] for r in recs} == {"slabs", "sett"}

def test_water_is_cut_out_and_slivers_dropped():
    recs = S.records([square_way()], FRAME, [water_ring_covering_all_but_a_1m_strip()])
    assert recs == []          # the 1 m² rest is under MIN_AREA

def test_ways_list_the_outline_way_ids_and_ids_are_stable():
    rec = S.records([pedestrian_area_way(id=123)], FRAME, [])[0]
    assert rec["ways"] == [123] and rec["id"] == "w123"

def test_world_coordinates_match_the_frame():
    rec = S.records([square_way_at_origin()], FRAME, [])[0]
    assert min(abs(x) + abs(z) for x, z in rec["ring"]) < 0.5   # a corner on the origin

def test_fetch_failure_raises_and_writes_nothing(tmp_path):
    out = tmp_path / "squares.json"
    def post(*a, **k): raise requests.ConnectionError("down")
    with pytest.raises(RuntimeError, match="Overpass"):
        S.main_with(post, ["--meta", META, "--global", GLOBAL, "--out", str(out)], sleep=lambda s: None)
    assert not out.exists()
```

(`FRAME = geo.Frame(47.371939, 8.542539)`; `META` / `GLOBAL` are small files the test writes into `tmp_path`; the helper builders are the implementer's.)

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_squares_osm.py -q` — expected: FAIL (`ModuleNotFoundError: squares_osm`).

- [ ] **Step 3: Implement `pipeline/squares_osm.py`** with the interfaces above. `polygons`: way → `Polygon` of its geometry (closed, ≥ 4 points, else `None`); relation → `polygonize` the `outer` members' lines minus `polygonize` of the `inner` members; `make_valid` and keep polygonal parts. `dissolve` processes sources in priority `area_highway`, `pedestrian`, `square`, subtracting the running union of higher ones, then unions per tone (`ways` merged). `records` splits multipolygons into parts (`id` gains `#k` from the second part on, ids taken from the first source element), drops parts under `MIN_AREA`, rounds to 0.01 m. `main` reads `meta.bbox.lonlat` and `origin`, the water rings `global.water[].rings`, builds the query from the spec section A, calls `fetch` (cache read when the file exists, written after a successful fetch), writes the output only after every record is built (`main_with(post, argv, sleep)` is the testable entry point; `main` calls it with `requests.post` and `time.sleep`). Log counts per source and tone.

- [ ] **Step 4: Run** `cd pipeline && python -m pytest tests/test_squares_osm.py -q` — expected: all pass; then `python -m pytest -q` (whole pipeline suite) passes.

- [ ] **Step 5: Commit** `feat(poc): fetch Zürich squares and pedestrian areas from OSM (#1719)`.

### Task 2: Tile data — parse, clip, hidden roads, `tile-squares.mjs`

**Files:** `poc/webgpu-zuerich/js/zuerich-squares.js`, `poc/webgpu-zuerich/tools/tile-squares.mjs`, `tests/poc-zuerich-squares.test.mjs`

**Interfaces:**
- Consumes: the `build/squares.json` shape from Task 1; `clipRing`, `ringTouches` (`js/zuerich-slice.js`), `pointInRing` (`js/zuerich-geom.js`).
- Produces (all exported from `js/zuerich-squares.js`): `SQUARE_TONES`, `NON_DRIVABLE` (Set of the classes in Global Constraints), `parseSquares(doc) -> { squares }`, `cutSquares(squares, box) -> square[]`, `hiddenRoads(roads, squares) -> number[]` (sorted `origId`s), `insideSquare(square, x, z) -> boolean`. Tile JSON keys `squares: [{ id, ways, tone, ring, holes }]`, `squareRoads: [origId, ...]`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-squares.test.mjs`:

```js
test('parseSquares_badDocThrows_badRecordsDropped', () => {
  assert.throws(() => parseSquares({ version: 2, squares: [] }), /version/);
  const { squares } = parseSquares({ version: 1, squares: [
    { id: 'w1', ways: [1], tone: 'slabs', ring: sq(0, 0, 10), holes: [] },
    { id: 'w2', ways: [], tone: 'lava', ring: sq(0, 0, 10), holes: [] },
    { id: 'w3', ways: [], tone: 'sett', ring: [[0, 0], [1, 1]], holes: [] },
    { id: 'w4', ways: [], tone: 'sett', ring: sq(0, 0, 10), holes: 'x' }] });
  assert.deepEqual(squares.map((s) => s.id), ['w1']);
});

test('cutSquares_squareAcrossTheTileEdge_bothHalvesMeetWithoutOverlap', () => {
  const s = { id: 'w1', ways: [], tone: 'slabs', ring: sq(-10, 0, 20), holes: [sq(-2, 5, 4)] };
  const left = cutSquares([s], { x0: -100, x1: 0, z0: -100, z1: 100 });
  const right = cutSquares([s], { x0: 0, x1: 100, z0: -100, z1: 100 });
  assert.equal(area(left[0].ring) + area(right[0].ring), 400);
  assert.equal(left[0].holes.length, 1); assert.equal(right[0].holes.length, 1);
});

test('hiddenRoads_outlineRibbonAndInnerFootways_hidden_streetsKept', () => {
  const s = { id: 'w9', ways: [9], tone: 'slabs', ring: sq(0, 0, 50), holes: [sq(20, 20, 10)] };
  const roads = [
    road(9, 'pedestrian', sq(0, 0, 50)),                      // its outline ribbon
    road(10, 'footway', [[5, 5], [15, 5]]),                    // wholly inside
    road(11, 'footway', [[5, 5], [80, 5]]),                    // leaves the square
    road(12, 'residential', [[5, 10], [45, 10]]),              // a street across it
    road(13, 'footway', [[22, 22], [28, 28]]),                 // inside the hole (a courtyard)
    { ...road(14, 'footway', [[5, 30], [15, 30]]), bridge: true }];
  assert.deepEqual(hiddenRoads(roads, [s]), [9, 10]);
});

test('tileSquares_isIdempotent_andLeavesSquarelessTilesByteIdentical', async () => {
  // write two tile JSONs and a squares.json into a temp dir, run the tool twice via its exported `run(argv)`
  // tile A (meets the square): gains `squares` and `squareRoads`; bytes after run 1 === bytes after run 2
  // tile B (no square): bytes unchanged from the input
});
```

(`sq(x0, z0, size)` and `road(origId, cls, pts)` are local helpers; `road` fills `id`, `n: ''`, `w: 4`, `bridge: false`, `layer: 0`.)

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-squares.test.mjs` — expected: FAIL (module not found).

- [ ] **Step 3: Implement** `js/zuerich-squares.js` (pure, no three.js, no DOM) and `tools/tile-squares.mjs` (`export async function run(argv)`, CLI `--squares FILE --tiles DIR`, runs `run(process.argv.slice(2))` when executed directly). `cutSquares` follows `cutParks` (`js/zuerich-tile-cut.js:204-214`). `hiddenRoads` per spec section B: `origId` in a square's `ways`, or a non-bridge road of class `pedestrian`/`footway`/`path` whose every point is `insideSquare` of one square. The tool hides against the unclipped squares whose box meets the tile's `box` grown by 50 m, and deletes the keys when empty. Log tiles touched, squares and hidden roads.

- [ ] **Step 4: Run** `node --test tests/poc-zuerich-squares.test.mjs` — expected: PASS.

- [ ] **Step 5: Commit** `feat(poc): cut Zürich squares into the tiles (#1719)`.

### Task 3: Square geometry — lattice pieces, paving surface, kerb band

**Files:** `poc/webgpu-zuerich/js/zuerich-squares.js`, `poc/webgpu-zuerich/js/zuerich-roads.js`, `tests/poc-zuerich-squares.test.mjs`

**Interfaces:**
- Consumes: `clipRing` (`js/zuerich-slice.js`); `ROAD_LIFT`, now exported from `js/zuerich-roads.js` (change `const ROAD_LIFT` at `:15` to `export const`).
- Produces: `SQUARE_LIFT = 0.04`, `KERB_WIDTH = 0.15`, `SQUARE_COLOURS = { slabs, sett, asphalt }`, `KERB_STONE`, `latticePieces(square, cell = 4) -> [{ ring, holes }]`, `squareSurface(square, groundAt, triangulate) -> { positions, indices, uvs, colors }`, `kerbBand(square, groundAt, nearDrivable) -> { positions, indices, uvs, colors }`, `drivableNear(roads) -> (x, z) => boolean`. `colors` is a flat linear-RGB float array, three per vertex.

- [ ] **Step 1: Write the failing tests** (append to `tests/poc-zuerich-squares.test.mjs`; a fake `triangulate` fan-triangulates a convex contour and ignores holes only where the test says so):

```js
test('squareLift_liesUnderTheRoads', () => {
  assert.equal(SQUARE_LIFT, 0.04); assert.ok(SQUARE_LIFT < ROAD_LIFT);
});

test('latticePieces_cutAtFourMetreWorldLines_andSkipCellsInsideAHole', () => {
  const pieces = latticePieces({ ring: sq(1, 1, 10), holes: [sq(4, 4, 4)] });
  for (const p of pieces) for (const [x, z] of p.ring) {
    // every vertex is on the outline or on a multiple of 4
    assert.ok(onRing(x, z, sq(1, 1, 10)) || x % 4 === 0 || z % 4 === 0);
  }
  assert.ok(Math.abs(pieces.reduce((s, p) => s + area(p.ring) - p.holes.reduce((h, r) => h + area(r), 0), 0) - 84) < 1e-6);
});

test('squareSurface_followsTheGround_facesUp_andTakesItsToneColour', () => {
  const ground = (x, z) => 400 + 0.1 * x;          // a 10 % slope
  const s = squareSurface({ ring: sq(0, 0, 8), holes: [], tone: 'sett' }, ground, fanTriangulate);
  for (let v = 0; v < s.positions.length / 3; v++) {
    const [x, y, z] = s.positions.slice(v * 3, v * 3 + 3);
    assert.ok(Math.abs(y - (ground(x, z) + SQUARE_LIFT)) < 1e-9);
  }
  assert.ok(allFaceUp(s)); assert.deepEqual(s.colors.slice(0, 3), linear(SQUARE_COLOURS.sett));
});

test('kerbBand_onlyAlongStretchesBesideADrivableRoad', () => {
  const s = { ring: sq(0, 0, 20), holes: [], tone: 'slabs' };
  const near = drivableNear([road(1, 'residential', [[-3, -10], [-3, 30]]), road(2, 'footway', [[23, -10], [23, 30]])]);
  const band = kerbBand(s, () => 0, near);
  const xs = band.positions.filter((_, i) => i % 3 === 0);
  assert.ok(xs.length > 0 && xs.every((x) => x <= KERB_WIDTH + 1e-9));   // the west edge only, inside the outline
  assert.equal(kerbBand(s, () => 0, () => false).positions.length, 0);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-squares.test.mjs` — expected: the new tests FAIL.

- [ ] **Step 3: Implement** the produced functions. `latticePieces`: for each 4 m cell meeting the ring's box, `clipRing(ring, cellBox)`; keep pieces of ≥ 3 points; holes clipped the same way; drop a piece whose area minus its holes' area is ≤ 0. `squareSurface`: triangulate each piece with `triangulate(contour, holes)` (contour and holes as `{x, y}` with `y = -z`, as `capSurface` does), flip triangles that face down. `kerbBand`: the inward side is the ring's interior side from its signed area; edges subdivided to ≤ 2 m; `drivableNear` tests distance to each drivable segment `≤ max(w, 2.5) / 2 + 1`.

- [ ] **Step 4: Run** `node --test tests/poc-zuerich-squares.test.mjs` and `node --test tests/poc-zuerich-*.test.mjs` — expected: PASS.

- [ ] **Step 5: Commit** `feat(poc): paving and kerb geometry for Zürich squares (#1719)`.

### Task 4: Hide the outline ribbons in the roads stage

**Files:** `poc/webgpu-zuerich/js/zuerich-roads.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: tile key `squareRoads` (Task 2).
- Produces: `roadSurfaceSteps(roads, groundAt, bridges, lib, hidden = new Set())` and `roadTileSteps(roads, groundAt, bridges, materials, cell, lib, hidden = new Set())` skip roads whose `origId` is in `hidden` (ribbon and lamp spots).

- [ ] **Step 1: Write the failing test** in `tests/poc-zuerich-tile-mesh.test.mjs`: build tile `2_2` of the existing fixture once as is and once with `squareRoads` set to the `origId` of one of its roads; assert the `roads` mesh of the second has fewer vertices, and that `lampSpots` contains no spot of that road.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — expected: the new test FAILS.

- [ ] **Step 3: Implement** the `hidden` parameter and pass `new Set(tile.data.squareRoads ?? [])` from `STAGES.roads`.

- [ ] **Step 4: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — expected: PASS.

- [ ] **Step 5: Commit** `feat(poc): no outline ribbons round Zürich squares (#1719)`.

### Task 5: The `squares` tile stage, material and debug hook

**Files:** `poc/webgpu-zuerich/js/zuerich-square-mesh.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: `squareSurface`, `kerbBand`, `drivableNear` (Task 3); `surfaceGeometrySteps`, `emptySurface`, `appendSurface` (`js/zuerich-surface.js`); `spend`, `startStep` (`js/zuerich-step-work.js`).
- Produces: `squareTileSteps(squares, groundAt, roads, materials, cell, lib) -> Mesh | null` (mesh name `squares`, `userData = { count, area }`); `createSquareSurfaceMaterial()` exported from `zuerich-materials.js`; `DETAIL_STAGES = ['terrain', 'squares', 'roads', 'rail', 'bridges', 'trees']`; `__poc.tiles.squares(id) -> { count, area } | null`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tile-mesh.test.mjs`: update the `DETAIL_STAGES` assertion at `:226` to the new list; a tile whose data has one `squares` record gets a child named `squares` with a `color` attribute and material key `squareSurface` from the stub cache, every vertex y within 1e-6 of `heightAt + 0.04` or `+ 0.045`; a tile without `squares` has no such child; the step-budget test (`:232` ff.) still holds with a 200 × 200 m square in the tile.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — expected: the new tests FAIL.

- [ ] **Step 3: Implement** `zuerich-square-mesh.js` (one merged surface of all squares and their bands, `color` attribute, `spend('sample', vertices)` per square, the page passes `THREE.ShapeUtils.triangulateShape` as `triangulate`; three.js injected through the trailing `lib` like `zuerich-roads.js`); `createSquareSurfaceMaterial()` per spec section C (vertex colour × faint 0.6 m joint pattern, roughness 0.85, `uRoadWetness` darkening, `polygonOffset` −1/−1, `vertexColors: true`); `STAGES.squares` storing `group.userData.squares`; the `squares` hook next to `rail` in `main.js:865`.

- [ ] **Step 4: Run** `node --test tests/poc-zuerich-*.test.mjs` — expected: PASS.

- [ ] **Step 5: Commit** `feat(poc): draw Zürich squares as paved areas (#1719)`.

### Task 6: Build the data, patch the tiles, document

**Files:** `poc/webgpu-zuerich/data/tiles/*.json`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: Task 1 CLI, Task 2 tool.

- [ ] **Step 1: Build** (repo root):

```bash
python pipeline/squares_osm.py --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json \
  --out build/squares.json --cache build/squares-overpass.json
node poc/webgpu-zuerich/tools/tile-squares.mjs --squares build/squares.json --tiles poc/webgpu-zuerich/data/tiles
```

Expected: ≥ 150 squares (the probe found ≈ 230 candidate areas before dissolving and water), ≥ 50 hidden roads. If Overpass refuses three times, stop and report the error text — do not commit partial tiles.

- [ ] **Step 2: Check** that a second `tile-squares.mjs` run leaves `git status` unchanged after the first commit of the tiles, and `git diff --stat` touches only tiles that gained the keys.

- [ ] **Step 3: README** — a "Squares (#1719)" bullet under what the PoC draws (sources, counts from Step 1, which of Kreuzplatz, Bellevue, Paradeplatz, Helvetiaplatz have an area and are drawn, the 0.04 m lift under the roads, the hidden ribbons, flush with the road: no kerb step yet), and both commands in the build-commands block with "after every `tile-world.mjs` run".

- [ ] **Step 4: Run** `node --test tests/*.test.mjs` and `cd pipeline && python -m pytest -q` — expected: PASS.

- [ ] **Step 5: Commit** `feat(poc): Zürich tiles carry their squares (#1719)` and push the branch.

### Task 7: Browser check

**Files:** none (verification only)

- [ ] **Step 1:** Serve the repo (`python3 -m http.server 8000`) and, in the foreground, load `poc/webgpu-zuerich/` with the repo's Playwright setup (as `tests/test_poc_webgpu_zuerich.py` does); jump to Helvetiaplatz; wait until the tile is built; assert `__poc.tiles.squares(<its tile id>).count > 0`, the console has no errors, and take one screenshot from above for the PR.

- [ ] **Step 2:** Attach the screenshot and the Step 1 counts to the PR description.
