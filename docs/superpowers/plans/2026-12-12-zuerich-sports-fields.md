# Zürich stadiums and sports fields Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw Zürich's pitches and running tracks in the WebGPU PoC as coloured surfaces with line markings, one merged mesh per tile, and show them on the minimap and the big map.

**Architecture:** A Python step fetches `leisure=pitch|track` from Overpass, builds non-overlapping polygons in world metres (minus water and buildings), fits each pitch's oriented rectangle and writes `build/sports.json`. A node tool clips them into the committed tile JSONs (`sports`) and writes `map.json` `green.pitch`. A new tile stage `sports` draws surface and lines flush over the terrain (under the road ribbons); the maps get a fourth green tone `pitch`. Stadium stands are the existing tile buildings (Letzigrund `1274254437`–`1274254440`); nothing new is built for them.

**Tech Stack:** Python 3 (`requests`, `shapely`, `pipeline/geo.py`, pytest), vanilla ES modules + three.js WebGPU node materials, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-sports-fields-design.md`

## Global Constraints

- PoC only: touch nothing outside `poc/webgpu-zuerich/`, `pipeline/sports_osm.py`, `pipeline/tests/test_sports_osm.py`, `tests/poc-zuerich-*.test.mjs`. No `CHANGELOG.md` entry.
- No new npm or pip packages.
- World coordinates: `x = E − origin.E`, `z = origin.N − N`, via `geo.Frame(origin.lat, origin.lon).to_game(lon, lat)`; rounded to 0.01 m.
- Kinds `pitch`, `track`; surfaces `SPORT_SURFACES = ['turf', 'clay', 'tartan', 'hard', 'sand']`.
- Colours (sRGB): `turf 0x4f8a3c`, `clay 0xb5653e`, `tartan 0xa8432f`, `hard 0x6f7b86`, `sand 0xd2bf8e`, `LINE_COLOUR 0xf2f2ee`; map `COLORS.green.pitch = '#5c9a4e'`.
- `SPORT_LIFT = 0.05` m, lines at `SPORT_LIFT + 0.005`; roads stay at `ROAD_LIFT = 0.06`. `LINE_WIDTH = 0.12` m. Lattice cell 4 m, world-aligned. Line quads subdivided to ≤ 2 m.
- `MIN_AREA = 20` m²; `court_frame` only when polygon area ≥ `0.85` × its minimum rotated rectangle's area.
- Default track widths: athletics/running `7.32` m (`lanes = round(width / 1.22)`), cycling `7.0` m (`lanes = 0`).
- Overlap priority: pitches over tracks; between pitches the lower OSM id wins.
- Tile JSON written with `JSON.stringify(obj)` (no spaces); `sports` key absent when empty.
- Overpass: POST `https://overpass-api.de/api/interpreter`, timeout 180 s, three tries 30 s apart, User-Agent `rhyflitzer-poc-sports` (no personal data).
- Headless verification runs in the foreground; commit and push before starting it.

## Review Focus

- A pitch cut by a tile edge: each tile draws its half, and the lines line up because both use the unclipped `frame` → Task 2 `cutSports` keeps-frame test and Task 4 line-clipping test.
- An athletics track mapped as a full oval area with the football pitch inside: the pitch survives whole, the track becomes a ring → Task 1 priority test.
- A pitch on a roof or indoors (`location=roof`, `indoor=yes`, `building=*`): nothing drawn → Task 1 classify test.
- An L-shaped or irregular pitch: surface drawn, no lines → Task 1 `court_frame` returns `None` test, Task 3 no-frame test.
- A tile with no sports ground: byte-identical after `tile-sports.mjs` → Task 2 idempotence test.

---

### Task 1: Fetch and assemble the sports grounds (`pipeline/sports_osm.py`)

**Files:** `pipeline/sports_osm.py`, `pipeline/tests/test_sports_osm.py`

**Interfaces:**
- Produces: `build/sports.json` = `{ "version": 1, "source": "OpenStreetMap (Overpass)", "fetched": "YYYY-MM-DD", "counts": {...}, "sports": [{ "id": str, "kind": "pitch"|"track", "sport": str, "surface": str, "ring": [[x, z], ...], "holes": [[[x, z], ...], ...], "frame": [cx, cz, length, width, angle] | null, "lanes": int }] }`.
- Python API: `classify(tags) -> tuple[str, str, str] | None` (kind, sport, surface), `polygons(element) -> tuple[shapely.Geometry, int] | None` (geometry in lon/lat, lanes), `court_frame(polygon) -> list[float] | None`, `records(elements, frame, water_rings, building_rings) -> list[dict]`, `fetch(query, cache, post) -> dict`, `main_with(post, argv, sleep) -> int`, `main(argv=None) -> int`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_sports_osm.py` (elements as Overpass `out geom` dicts, geometry in lon/lat near origin 47.371939, 8.542539; `FRAME = geo.Frame(47.371939, 8.542539)`; helper builders are the implementer's):

```python
def test_classify_kinds_sports_surfaces():
    assert S.classify({"leisure": "pitch", "sport": "soccer"}) == ("pitch", "soccer", "turf")
    assert S.classify({"leisure": "pitch", "sport": "tennis", "surface": "sand"}) == ("pitch", "tennis", "clay")
    assert S.classify({"leisure": "pitch", "sport": "tennis"}) == ("pitch", "tennis", "clay")
    assert S.classify({"leisure": "pitch", "sport": "beachvolleyball", "surface": "sand"}) == ("pitch", "beachvolleyball", "sand")
    assert S.classify({"leisure": "pitch", "sport": "basketball;soccer"}) == ("pitch", "basketball", "hard")
    assert S.classify({"leisure": "pitch", "sport": "soccer", "surface": "artificial_turf"}) == ("pitch", "soccer", "turf")
    assert S.classify({"leisure": "pitch", "sport": "multi"}) == ("pitch", "multi", "hard")
    assert S.classify({"leisure": "track", "sport": "athletics"}) == ("track", "athletics", "tartan")
    assert S.classify({"leisure": "track", "sport": "cycling"}) == ("track", "cycling", "hard")
    assert S.classify({"leisure": "pitch"}) == ("pitch", "", "hard")

def test_classify_skips_indoor_roof_building_layer_private():
    for extra in ({"indoor": "yes"}, {"covered": "yes"}, {"building": "yes"}, {"location": "roof"},
                  {"layer": "1"}, {"access": "private"}):
        tags = {"leisure": "pitch", **extra}
        assert S.classify(tags) is None, extra
    assert S.classify({"leisure": "pitch", "sport": "tennis", "access": "private"}) is not None   # a club court
    assert S.classify({"leisure": "pitch", "layer": "0"}) is not None
    assert S.classify({"leisure": "stadium"}) is None and S.classify({"leisure": "sports_centre"}) is None

def test_track_centreline_is_buffered_with_lanes():
    geom, lanes = S.polygons(closed_track_way(sport="athletics", area=None))   # a 100 x 60 m loop line
    assert lanes == 6
    rec = S.records([closed_track_way(sport="athletics", area=None)], FRAME, [], [])[0]
    assert rec["lanes"] == 6 and rec["frame"] is None and rec["holes"]          # a ring band, not a disk

def test_pitch_beats_track_area_and_lower_id_wins():
    recs = S.records([full_oval_track_area(id=5), soccer_pitch_inside(id=9), overlapping_pitch(id=12)], FRAME, [], [])
    pitch = next(r for r in recs if r["id"] == "w9")
    assert shapely.Polygon(pitch["ring"]).area == pytest.approx(soccer_area(), rel=0.01)   # whole
    polys = [shapely.Polygon(r["ring"], r["holes"]) for r in recs]
    assert sum(p.area for p in polys) == pytest.approx(shapely.union_all(polys).area, rel=1e-3)

def test_court_frame_rectangle_and_irregular():
    f = S.court_frame(shapely.affinity.rotate(shapely.box(0, 0, 100, 64), 30, origin=(0, 0)))
    assert f[2] == pytest.approx(100, abs=0.05) and f[3] == pytest.approx(64, abs=0.05)
    assert abs(f[4] - math.radians(30)) < 0.01
    assert S.court_frame(shapely.Polygon([(0, 0), (60, 0), (60, 20), (20, 20), (20, 60), (0, 60)])) is None   # L shape

def test_water_and_buildings_are_cut_and_slivers_dropped():
    assert S.records([soccer_pitch_inside(id=9)], FRAME, [ring_covering_pitch_but_3m2()], []) == []
    rec = S.records([soccer_pitch_inside(id=9)], FRAME, [], [building_ring_in_pitch_corner()])[0]
    assert shapely.Polygon(rec["ring"], rec["holes"]).area < soccer_area()

def test_world_coordinates_and_ids():
    rec = S.records([pitch_with_corner_at_origin(id=123)], FRAME, [], [])[0]
    assert rec["id"] == "w123" and min(abs(x) + abs(z) for x, z in rec["ring"]) < 0.5

def test_fetch_failure_raises_and_writes_nothing(tmp_path):
    out = tmp_path / "sports.json"
    def post(*a, **k): raise requests.ConnectionError("down")
    with pytest.raises(RuntimeError, match="Overpass"):
        S.main_with(post, ["--meta", META, "--global", GLOBAL, "--tiles", TILES, "--out", str(out)], sleep=lambda s: None)
    assert not out.exists()
```

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_sports_osm.py -q` — expected: FAIL (`ModuleNotFoundError: sports_osm`).

- [ ] **Step 3: Implement `pipeline/sports_osm.py`** per spec section A and the interfaces above. Query: `[out:json][timeout:180];(way["leisure"~"^(pitch|track)$"](bbox);relation["leisure"~"^(pitch|track)$"](bbox););out geom;` with bbox `s,w,n,e` from `meta.bbox.lonlat`. Track centreline buffering happens in world metres (convert the line first, then `buffer(width/2, cap_style="flat", join_style="round")` of the closed line → a band with a hole). `records` sorts by (priority pitch < track, OSM id), subtracts the running union, then water and building unions, splits multipolygons (`#k` from the second part), drops parts under `MIN_AREA`, rounds to 0.01 m, computes `court_frame` for pitches only. `main_with` reads building rings from every `--tiles` `*.json` `buildings[].ring`, writes the output only after all records are built; cache read when the file exists, written after a successful fetch. Log counts per kind, sport and surface.

- [ ] **Step 4: Run** `cd pipeline && python -m pytest tests/test_sports_osm.py -q` — PASS; then `python -m pytest -q` — PASS.

- [ ] **Step 5: Commit** `feat(poc): fetch Zürich pitches and tracks from OSM (#1777)`.

### Task 2: Tile data and maps — parse, clip, `tile-sports.mjs`, the `pitch` tone

**Files:** `poc/webgpu-zuerich/js/zuerich-sports.js`, `poc/webgpu-zuerich/tools/tile-sports.mjs`, `poc/webgpu-zuerich/js/zuerich-map-green.js`, `poc/webgpu-zuerich/js/zuerich-tile-cut.js`, `poc/webgpu-zuerich/js/zuerich-map.js`, `tests/poc-zuerich-sports.test.mjs`, `tests/poc-zuerich-map-green.test.mjs`

**Interfaces:**
- Consumes: Task 1's `build/sports.json` shape.
- Produces: `SPORT_SURFACES`, `parseSports(doc) -> Item[]` (throws on a bad doc), `cutSports(items, box) -> Item[]` (Item = `{ id, kind, sport, surface, ring, holes, frame, lanes }`), `patchTiles({ items, tilesDir, mapPath }) -> { tiles, items }` (exported from the tool for tests; the CLI wraps it); `GREEN_TONES = ['meadow', 'forest', 'park', 'pitch']`; `greenAreas({ parks, forests, fields, sports })`; `mapGreen({ parks, forests, fields, sports = [] })`.

- [ ] **Step 1: Write the failing tests:**

```js
test('parseSports_dropsBadRecords_throwsOnBadDoc', () => {
  const ok = { id: 'w1', kind: 'pitch', sport: 'soccer', surface: 'turf', ring, holes: [], frame: [5, 5, 10, 6, 0], lanes: 0 };
  const items = parseSports({ version: 1, sports: [ok, { ...ok, surface: 'lava' }, { ...ok, ring: [[0, 0]] }, { ...ok, id: 'w2', frame: [1, 2] }] });
  assert.equal(items.length, 2);
  assert.equal(items[1].frame, null);
  assert.throws(() => parseSports({ version: 2, sports: [] }));
});

test('cutSports_clipsRingKeepsUnclippedFrame', () => {
  const item = { ...ok, ring: [[-10, 0], [10, 0], [10, 6], [-10, 6]], frame: [0, 3, 20, 6, 0] };
  const [part] = cutSports([item], { x0: 0, x1: 500, z0: -100, z1: 400 });
  assert.ok(part.ring.every(([x]) => x >= 0));
  assert.deepEqual(part.frame, [0, 3, 20, 6, 0]);
});

test('patchTiles_isIdempotent_andLeavesEmptyTilesByteIdentical', () => { /* tmp dir with two tiles + map.json; run twice; the empty tile's bytes never change; no `sports` key in it; map.json green.pitch has one area */ });

test('greenAreas_pitchToneFromSports', () => {
  const green = greenAreas({ parks: [], forests: [], fields: [], sports: [{ kind: 'pitch', surface: 'clay', ring, holes: [hole] }] });
  assert.deepEqual(green.pitch, [{ rings: [ring, hole] }]);
  assert.deepEqual(GREEN_TONES, ['meadow', 'forest', 'park', 'pitch']);
});
```

Also extend `mergeGreen` / `unpackGreen` expectations in `tests/poc-zuerich-map-green.test.mjs` for the `pitch` tone (an old `map.json` without `pitch` unpacks to `pitch: []`).

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-sports.test.mjs tests/poc-zuerich-map-green.test.mjs` — FAIL.

- [ ] **Step 3: Implement.** `zuerich-sports.js` (pure, no three.js): `parseSports`, `cutSports` (pattern of `cutParks`, `js/zuerich-tile-cut.js:204`). `tile-sports.mjs`: CLI `--sports --tiles --map`, reads/writes every `<i>_<j>.json` (skip `.zth`), sets or deletes `sports`, sets `map.green.pitch = mapGreen({ parks: [], forests: [], fields: [], sports: items }).pitch`; logs tiles touched and items written. `zuerich-map-green.js`: the fourth tone; `greenAreas` reads `sports`. `zuerich-tile-cut.js` `mapGreen` passes `sports`. `zuerich-map.js`: `COLORS.green.pitch = '#5c9a4e'` (painted last of the greens, as `GREEN_TONES` order gives).

- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — PASS.

- [ ] **Step 5: Commit** `feat(poc): Zürich tiles and maps learn sports grounds (#1777)`.

### Task 3: Court markings (`zuerich-sport-marks.js`)

**Files:** `poc/webgpu-zuerich/js/zuerich-sport-marks.js`, `tests/poc-zuerich-sport-marks.test.mjs`

**Interfaces:**
- Consumes: Item from Task 2.
- Produces: `courtLines(sport: string, frame: number[] | null) -> Array<Array<[x, z]>>`, `laneLines(item) -> Array<Array<[x, z]>>`, `LINE_WIDTH = 0.12`, `LINE_COLOUR = 0xf2f2ee`, `CIRCLE_SEGMENTS = 32`.

- [ ] **Step 1: Write the failing tests:**

```js
const soccerFrame = [100, 200, 105, 68, 0];
test('courtLines_soccer_outlineInsetHalfwayCircleBoxes', () => {
  const lines = courtLines('soccer', soccerFrame);
  const xs = lines.flat().map(([x]) => x), zs = lines.flat().map(([, z]) => z);
  assert.ok(Math.abs(Math.min(...xs) - (100 - 52.5 + 1)) < 1e-6 && Math.abs(Math.max(...zs) - (200 + 34 - 1)) < 1e-6);
  const circle = lines.find((l) => l.length === CIRCLE_SEGMENTS + 1);
  assert.ok(circle.every(([x, z]) => Math.abs(Math.hypot(x - 100, z - 200) - 8.84) < 0.01));   // min(9.15, 0.13 * 68)
  assert.equal(lines.length, 1 + 1 + 1 + 2 + 2);   // outline, halfway, circle, 2 penalty areas, 2 goal areas
});
test('courtLines_tennis_standardCourtCentred_rotated', () => {
  const lines = courtLines('tennis', [0, 0, 36, 18, Math.PI / 2]);
  const zs = lines.flat().map(([, z]) => z);
  assert.ok(Math.abs(Math.max(...zs) - 11.885) < 1e-6);   // 23.77 / 2 along the long axis, now z
});
test('courtLines_scalesDownWhenStandardDoesNotFit', () => {
  const lines = courtLines('basketball', [0, 0, 20, 10, 0]);   // 28 x 15 does not fit 0.95 * frame
  assert.ok(lines.flat().every(([x, z]) => Math.abs(x) <= 9.5 + 1e-6 && Math.abs(z) <= 4.75 + 1e-6));
});
test('courtLines_noLinesForUnknownSportOrNoFrame', () => {
  assert.deepEqual(courtLines('multi', soccerFrame), []);
  assert.deepEqual(courtLines('soccer', null), []);
});
test('laneLines_innerOffsetsPerLane', () => {
  assert.equal(laneLines(trackBand({ lanes: 6 })).length, 5);
  assert.deepEqual(laneLines(trackBand({ lanes: 0 })), []);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-sport-marks.test.mjs` — FAIL.

- [ ] **Step 3: Implement** per spec section C "Markings" (sizes and formulas verbatim from the spec): lay out in `(u, v)` about the centre, rotate by `angle`, translate by `(cx, cz)`. `laneLines`: the band's outer ring offset inward by `k × width / lanes` (width = the band's mean width, area / perimeter-of-centreline is fine), k = 1 … lanes − 1 — or carry precomputed `laneRings` from Task 1 if that is simpler (then update Task 1's record and Task 2's parser in the same commit).

- [ ] **Step 4: Run** the test file — PASS.

- [ ] **Step 5: Commit** `feat(poc): court and lane markings for Zürich sports grounds (#1777)`.

### Task 4: Sports mesh — lattice surface, line quads, colours

**Files:** `poc/webgpu-zuerich/js/zuerich-sport-mesh.js`, `poc/webgpu-zuerich/js/zuerich-roads.js`, `tests/poc-zuerich-sport-mesh.test.mjs`

**Interfaces:**
- Consumes: Task 2 Item, Task 3 `courtLines`, `laneLines`, `LINE_WIDTH`, `LINE_COLOUR`; `clipRing`, `clipPolyline` (`zuerich-slice.js`); `appendSurface`, `emptySurface`, `surfaceGeometrySteps` (`zuerich-surface.js`); `spend` (`zuerich-step-work.js`).
- Produces: `SPORT_LIFT = 0.05`, `SPORT_COLOURS`, `latticeCells(item, triangulate, cell = 4) -> Array<{ positions2d, indices }>`, `lineQuads(polyline, width, groundAt, box, lift) -> surface`, `sportsSurface(items, groundAt, box, triangulate) -> { surface, colours, count, lines }`, `function* sportsTileSteps(items, groundAt, materials, cell, box, lib) -> Mesh | null`.

- [ ] **Step 1: Write the failing tests** (fake `triangulate` = fan triangulation, `groundAt = (x, z) => 0.1 * x`):

```js
test('sportsSurface_verticesOnTheGroundPlusLift', () => {
  const { surface } = sportsSurface([soccerItem], (x) => 0.1 * x, box, fanTriangulate);
  for (let i = 0; i < surface.positions.length; i += 3) {
    const y = surface.positions[i + 1] - 0.1 * surface.positions[i];
    assert.ok(Math.abs(y - SPORT_LIFT) < 1e-6 || Math.abs(y - (SPORT_LIFT + 0.005)) < 1e-6);
  }
});
test('latticeCells_cellsAreWorldAligned_andHolesSkipped', () => { /* every piece lies inside one 4 m cell [4k, 4k+4]; a cell fully inside a hole yields nothing */ });
test('lineQuads_clippedToTileBox_segmentsAtMost2m', () => { /* a 10 m line crossing x = 0 with box x0 = 0 keeps only x >= 0, ≥ 5 quads */ });
test('sportsSurface_coloursBySurfaceAndLines', () => { /* clay item: every non-line vertex 0xb5653e (as linear 0..1 after sRGB → linear); line vertices LINE_COLOUR */ });
test('sportsTileSteps_oneMeshPerTile_nullWhenEmpty', () => { /* fake lib and material cache as tests/poc-zuerich-tile-mesh.test.mjs; two items → one mesh named "sports"; [] → null */ });
test('sportsLift_underRoads', () => assert.ok(SPORT_LIFT < ROAD_LIFT));   // export ROAD_LIFT from zuerich-roads.js if #1719 has not
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-sport-mesh.test.mjs` — FAIL.

- [ ] **Step 3: Implement** per spec section C "Mesh". Soccer turf mowing stripes: vertex colour × (1 ± 0.06) alternating per 5 m band along the frame's long axis (band index from the vertex's `u`). Colours converted sRGB → linear the way the other vertex-coloured PoC meshes do (follow `zuerich-ground.js`). If `zuerich-roads.js` does not yet export `ROAD_LIFT`, export it (one-word change).

- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — PASS.

- [ ] **Step 5: Commit** `feat(poc): one sports-ground mesh per Zürich tile (#1777)`.

### Task 5: The `sports` tile stage, material and debug hook

**Files:** `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: Task 4 `sportsTileSteps`.
- Produces: `STAGES.sports`, `DETAIL_STAGES` containing `'sports'` right after `'terrain'` (after `'squares'` if that stage exists), `group.userData.sports = { count, lines }`, `window.__poc.tiles.sports(id) -> { count, lines } | null`, `createSportSurfaceMaterial()`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tile-mesh.test.mjs`:

```js
test('DETAIL_STAGES_sportsAfterTerrain', () => {
  assert.ok(DETAIL_STAGES.indexOf('sports') > DETAIL_STAGES.indexOf('terrain'));
  assert.ok(DETAIL_STAGES.indexOf('sports') < DETAIL_STAGES.indexOf('roads'));
});
test('buildTile_tileWithSports_addsOneSportsMesh_andUserData', () => { /* tile data with one soccer item → exactly one child named 'sports', userData.sports.count === 1, lines > 0 */ });
test('buildTile_tileWithoutSports_noSportsMesh', () => { /* no `sports` key → no child named 'sports', userData.sports = { count: 0, lines: 0 } */ });
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tile-mesh.test.mjs` — FAIL.

- [ ] **Step 3: Implement.** `createSportSurfaceMaterial()` per spec C (vertex colours, roughness 0.9, wet darkening `mix(1, 0.8, smoothstep(0.2, 0.8, uRoadWetness))`, `polygonOffset` −1/−1, no shadow casting), exported and registered under cache key `sportSurface` (layer `detail`). `STAGES.sports` calls `sportsTileSteps(tile.data.sports ?? [], view.heightAt, materials, tile.cell, tile.box, lib)`, passing three's `ShapeUtils.triangulateShape` via `lib`. `buildTile` puts `context.sports` into `group.userData`. `main.js`: `tiles.sports: (id) => layers.detail.get(id)?.userData.sports ?? null` with a `/** #1777 … */` doc line.

- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — PASS.

- [ ] **Step 5: Commit** `feat(poc): draw Zürich sports grounds in the tile stages (#1777)`.

### Task 6: Build the data, patch tiles and map, document

**Files:** `poc/webgpu-zuerich/data/tiles/*.json`, `poc/webgpu-zuerich/data/map.json`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: Task 1 CLI, Task 2 tool.

- [ ] **Step 1: Build** (repo root):

```bash
python pipeline/sports_osm.py --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json \
  --tiles poc/webgpu-zuerich/data/tiles --out build/sports.json --cache build/sports-overpass.json
node poc/webgpu-zuerich/tools/tile-sports.mjs --sports build/sports.json --tiles poc/webgpu-zuerich/data/tiles \
  --map poc/webgpu-zuerich/data/map.json
```

Expected: ≥ 250 pitches (probe: 388 ways before filtering), ≥ 30 tracks, ≥ 40 pitches with lines; the Letzigrund track (`sport=athletics`) present with lanes. If Overpass refuses three times, stop and report the error text — do not commit partial tiles.

- [ ] **Step 2: Check** a second `tile-sports.mjs` run leaves `git status` unchanged after the tiles are committed; `git diff --stat` touches only tiles that gained `sports` plus `map.json`.

- [ ] **Step 3: README** — a "Sports grounds (#1777)" bullet under what the PoC draws (OSM `leisure=pitch|track`, counts from Step 1, surface colours, which sports get lines, lanes on tracks, the 0.05 m lift under the roads, the Letzigrund stands being the existing buildings `1274254437`–`1274254440`, no stadium at Hardturm in OSM yet), and both commands in the build-commands block with "after every `tile-world.mjs` run".

- [ ] **Step 4: Run** `node --test tests/*.test.mjs` and `cd pipeline && python -m pytest -q` — PASS.

- [ ] **Step 5: Commit** `feat(poc): Zürich tiles carry their sports grounds (#1777)` and push the branch.

### Task 7: Browser check

**Files:** none (verification only)

- [ ] **Step 1:** Serve the repo (`python3 -m http.server 8000`) and, in the foreground, load `poc/webgpu-zuerich/` with the repo's Playwright setup (as `tests/test_poc_webgpu_zuerich.py` does); move to the Letzigrund (world ≈ `x −2890, z −1170`, tiles `2_2` / `2_3`); `await __poc.waitTiles()`; assert `__poc.tiles.sports('2_2').count > 0` or `__poc.tiles.sports('2_3').count > 0`, the console has no errors; take one screenshot from above for the PR.

- [ ] **Step 2:** Attach the screenshot and the Task 6 counts to the PR description.
