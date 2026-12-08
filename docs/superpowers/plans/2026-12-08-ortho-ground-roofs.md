# Orthophoto ground and roof colour in generated worlds — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In editor-generated worlds, show the SWISSIMAGE orthophoto on the ground near buildings and give roofs their real colour.

**Architecture:** Roofs: a new pipeline step `pipeline/roof_ortho.py`, called from `region._world`, samples the 2 m SWISSIMAGE GeoTIFF (STAC, via the existing `terrain.swiss_tiles`) and writes `rc` on buildings that have none; the client already draws `b.rc`. Ground: a pure client module `ortho.js` picks the swisstopo WMTS LV95 tiles (zoom 27, 0.25 m/px, 64 m) near buildings; `game.js` streams them around the camera and drapes each as a faded, terrain-following mesh.

**Tech Stack:** Python 3 (numpy, rasterio, shapely, requests — all already in `pipeline/requirements.txt`), vanilla ES modules + three.js 0.187, `node --test`, pytest + Playwright.

**Spec:** [`docs/superpowers/specs/2026-12-08-ortho-ground-roofs-design.md`](../specs/2026-12-08-ortho-ground-roofs-design.md)

## Global Constraints

- Generated worlds only (`GEN` set, `?world=<id>`); the bundled worlds must render bit-identically.
- No orthophoto ground when `SEASON === 'winter'`.
- WMTS URL: `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/27/{col}/{row}.jpeg`; tile matrix top-left `(2420000, 1350000)`, 64 m per tile at zoom 27.
- Game ↔ LV95: `E = origin.E + x`, `N = origin.N - z` (`world.origin`, written by `pipeline/osm.py:168`).
- Fade: weight 1 up to 12 m from the nearest building, 0 from 25 m, smoothstep between.
- Stream: load radius 300 m, drop radius 450 m, at most 160 live tiles, 6 fetches in flight, 16 × 16 cells per tile mesh.
- Roof colour: only for buildings without `rc`; footprint shrunk by 1 m; at least 4 pixels; per-channel median; source line `Roof colours: SWISSIMAGE © swisstopo`.
- New depth slot `SURFACE_DEPTH_OFFSET.ortho = -0.5` (over the grass, under fields -1 and roads -2).
- No new dependency, no `package.json` change, no new member in the world zip.
- No `eval`; WMTS responses are images only (texture load), never parsed as code.
- `CHANGELOG.md` entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- **swisstopo unreachable** (offline, uploaded zip): world loads, grass as today, no console error, no retry storm — pinned by `test_ortho_offline_falls_back_to_grass` (Task 5).
- **Building outside Switzerland / no-data pixels** (black mosaic): no `rc` written — pinned by `test_roof_colour_no_data_is_none` (Task 1).
- **World without `origin` or with non-numeric origin** (older or hand-edited zip): ortho off, nothing thrown — pinned by `orthoOrigin_missingOrNonFinite_null` (Task 3).
- **Fast heli flight across the map**: tiles beyond 450 m are disposed, live count never above 160 — pinned by `streamPlan_farReadyTile_dropped` and `streamPlan_liveCap_respected` (Task 3).
- **Existing OSM roof colour/material**: kept, never overwritten by the photo — pinned by `test_apply_keeps_existing_rc` (Task 1).

---

### Task 1: Roof colour from SWISSIMAGE (`pipeline/roof_ortho.py`)

**Files:**
- Create: `pipeline/roof_ortho.py`
- Test: `pipeline/tests/test_roof_ortho.py`

**Interfaces:**
- Consumes: `terrain.swiss_tiles(bbox, cache, gsd, collection) -> list[Path]` (`pipeline/terrain.py:66`); `geo.Frame` (`.e0`, `.n0`).
- Produces:
  - `COLLECTION = "ch.swisstopo.swissimage-dop10"`, `GSD = 2.0`, `MIN_PIXELS = 4`, `SHRINK = 1.0`, `SOURCE = "Roof colours: SWISSIMAGE © swisstopo"`
  - `class Mosaic` (dataclass: `img: np.ndarray` shape `(rows, cols, 3)` uint8, `e0: float` west edge, `n1: float` north edge, `res: float`)
  - `mosaic(paths: list[Path], rect: tuple[float, float, float, float]) -> Mosaic` — rect is LV95 `(e0, n0, e1, n1)`; zeros where no tile.
  - `roof_colour(ring_lv95: list[tuple[float, float]], mos: Mosaic) -> str | None` — `"#rrggbb"` or `None`.
  - `apply(world: dict, frame, rect, cache: Path) -> int` — number of roofs coloured; mutates `world["buildings"]` and `world["sources"]`.
  - `fetch_tiles(lonlat_bbox, cache: Path) -> list[Path]` — calls `terrain.swiss_tiles(lonlat_bbox, cache / "swissimage", gsd=GSD, collection=COLLECTION)` looked up at call time (so tests stubbing `region.terrain.swiss_tiles` cover it).

- [ ] **Step 1: Write the failing tests**

Helper in the test file: `write_tif(path, e0, n1, rgb_array)` writes a 3-band uint8 GeoTIFF, EPSG:2056, 2 m pixels, via `rasterio.open(..., transform=rasterio.transform.from_origin(e0, n1, 2.0, 2.0))`.

```python
def test_mosaic_places_tile_by_its_bounds(tmp_path):
    img = np.zeros((3, 10, 10), np.uint8); img[0] = 200          # red tile, 20 m square
    p = write_tif(tmp_path / "a.tif", 2600020, 1200040, img)
    m = R.mosaic([p], (2600000, 1200000, 2600040, 1200040))
    assert m.img.shape == (20, 20, 3)
    assert tuple(m.img[0, 10]) == (200, 0, 0) and tuple(m.img[0, 9]) == (0, 0, 0)

def test_roof_colour_is_the_median_inside_the_shrunk_footprint(tmp_path):
    img = np.zeros((3, 20, 20), np.uint8); img[:] = 50; img[0, 5:15, 5:15] = 180; img[1, 5:15, 5:15] = 60; img[2, 5:15, 5:15] = 40
    m = R.mosaic([write_tif(tmp_path / "a.tif", 2600000, 1200040, img)], (2600000, 1200000, 2600040, 1200040))
    ring = [(2600010, 1200030), (2600030, 1200030), (2600030, 1200010), (2600010, 1200010)]   # exactly the red block
    assert R.roof_colour(ring, m) == "#b43c28"

def test_roof_colour_tiny_footprint_is_none(tmp_path):   # 3 x 3 m shrinks to 1 x 1 m: < MIN_PIXELS
    ...
    assert R.roof_colour([(2600010, 1200013), (2600013, 1200013), (2600013, 1200010), (2600010, 1200010)], m) is None

def test_roof_colour_no_data_is_none(tmp_path):        # an all-zero mosaic (outside Switzerland)
    m = R.Mosaic(np.zeros((20, 20, 3), np.uint8), 2600000, 1200040, 2.0)
    assert R.roof_colour([(2600010, 1200030), (2600030, 1200030), (2600030, 1200010), (2600010, 1200010)], m) is None

def test_apply_colours_roofs_and_adds_source(tmp_path, monkeypatch):
    # frame with e0/n0 such that game ring [[10,10],[30,10],[30,30],[10,30]] lands on the red block; one building
    # without rc, one with rc "#123456"; monkeypatch R.fetch_tiles to return the tif
    assert R.apply(world, frame, rect, tmp_path) == 1
    assert world["buildings"][0]["rc"] == "#b43c28"

def test_apply_keeps_existing_rc(...):
    assert world["buildings"][1]["rc"] == "#123456"

def test_apply_download_failure_leaves_world_unchanged(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "fetch_tiles", lambda *a: (_ for _ in ()).throw(requests.RequestException("down")))
    before = copy.deepcopy(world)
    assert R.apply(world, frame, rect, tmp_path) == 0 and world == before

def test_apply_no_tiles_leaves_world_unchanged(...):   # fetch_tiles -> []: 0, no source line
```

Use a tiny stand-in for the frame (`types.SimpleNamespace(e0=..., n0=...)`) so no pyproj call is needed.

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_roof_ortho.py -q`
Expected: FAIL, `ModuleNotFoundError: roof_ortho`

- [ ] **Step 3: Implement `pipeline/roof_ortho.py`**

- `mosaic`: allocate `((n1-n0)/res, (e1-e0)/res, 3)` zeros; per path `rasterio.open`, `read([1, 2, 3])`, paste at `col = round((left - e0)/res)`, `row = round((n1 - top)/res)`, clipped to the array.
- `roof_colour`: `shapely.Polygon(ring).buffer(-SHRINK)`; empty → `None`; pixel window from its bounds; pixel centres `E = e0 + (c + .5)·res`, `N = n1 - (r + .5)·res`; mask with `shapely.contains_xy`; drop pixels whose three channels are all 0; fewer than `MIN_PIXELS` → `None`; `np.median` per channel, rounded → hex.
- `apply`: `try` around `fetch_tiles` + `mosaic` catching `(requests.RequestException, rasterio.errors.RasterioError, OSError)` → log, return 0. For each building with a `ring` and no `rc`: ring to LV95 (`E = x + frame.e0`, `N = frame.n0 - z`), `roof_colour`, set `rc`. Append `SOURCE` to `world["sources"]` only when count > 0. Log the attempt and the result (count of N buildings).

- [ ] **Step 4: Run to verify they pass**

Run: `cd pipeline && python -m pytest tests/test_roof_ortho.py -q` → all pass.

- [ ] **Step 5: Commit**

```bash
git add pipeline/roof_ortho.py pipeline/tests/test_roof_ortho.py
git commit -m "feat(region): sample roof colours from SWISSIMAGE (#1338)"
```

### Task 2: Wire roof colours into the generated-world build

**Files:**
- Modify: `pipeline/region.py` (`TILE_CACHES`, `_world`)
- Test: `pipeline/tests/test_region.py`

**Interfaces:**
- Consumes: `roof_ortho.apply(world, frame, rect, cache) -> int` (Task 1).
- Produces: `region.TILE_CACHES == ("swissalti3d", "swisssurface3d", "swissimage")`.

- [ ] **Step 1: Write the failing tests**

```python
def test_build_world_calls_roof_ortho_with_the_frame(tmp_path, monkeypatch):
    monkeypatch.setattr(region.terrain, "sample", lambda b, o, s, c, d: flat_terrain(b, o, s, 0.0, c, d))
    no_race(monkeypatch)
    calls = []
    monkeypatch.setattr(region.roof_ortho, "apply", lambda w, fr, rect, cache: calls.append((fr.e0, rect, cache)) or 0)
    region.build_world(synth_osm.RECT, tmp_path / "out", pbf=synth_osm.write(tmp_path / "synth.osm"), cache=tmp_path / "cache", dsm=False)
    assert len(calls) == 1 and calls[0][1] == region.frame_mod.snap(*synth_osm.RECT) and calls[0][2] == tmp_path / "cache"

def test_swissimage_cache_is_pruned():
    assert "swissimage" in region.TILE_CACHES
```

Also add an autouse fixture in `test_region.py` that stubs `region.terrain.swiss_tiles` to `lambda *a, **k: []` so no test in the file reaches the network (two existing tests, `test_terrain_reaching_outside_switzerland_keeps_the_base` and `test_region_build_world_uses_near_generated_for_buildings`, do not stub it today). Leave their assertions untouched.

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_region.py -q` → the two new tests fail.

- [ ] **Step 3: Implement**

In `_world`, after the `world["sources"] += [...]` line: `roof_ortho.apply(world, fr, rect, cache)`. Add `import roof_ortho` and `"swissimage"` to `TILE_CACHES`.

- [ ] **Step 4: Run the pipeline suite**

Run: `cd pipeline && python -m pytest -q` → all pass (`test_region_real.py` may skip without its extract).

- [ ] **Step 5: Commit**

```bash
git add pipeline/region.py pipeline/tests/test_region.py
git commit -m "feat(region): generated worlds get SWISSIMAGE roof colours (#1338)"
```

### Task 3: Pure tile logic (`ortho.js`) and the depth slot

**Files:**
- Create: `ortho.js`
- Modify: `world.js:1541` (`SURFACE_DEPTH_OFFSET` gains `ortho: -0.5`)
- Test: `tests/ortho.test.mjs`

**Interfaces:**
- Produces (all exported from `ortho.js`):
  - `ORTHO` frozen: `{ zoom: 27, tile: 64, left: 2420000, top: 1350000, near: 12, far: 25, loadR: 300, dropR: 450, maxLive: 160, maxInflight: 6, cells: 16 }`
  - `orthoKey(col, row) -> string` (`"col,row"`; not `tileKey`, which `world.js` already exports)
  - `tileUrl(col, row) -> string`
  - `orthoOrigin(world) -> {E, N} | null` — null unless `world.origin.E` and `.N` are finite numbers
  - `tileOf(origin, x, z) -> {col, row}`
  - `tileBounds(origin, col, row) -> {x0, z0, x1, z1}` (game, `z0` = north edge)
  - `yardTiles(origin, buildings) -> Map<key, {col, row, rings: Array<ring>}>` — buildings without a `ring` are skipped; a building's ring is listed in every tile its bbox padded by `far` touches
  - `wantedTiles(yard, origin, x, z, radius = ORTHO.loadR) -> string[]` — tile centre within radius, nearest first
  - `streamPlan(states: Map<key, 'loading'|'ready'|'failed'>, yard, origin, x, z) -> {load: string[], drop: string[]}`
  - `yardWeight(d) -> number`
  - `nearestBuildingDist(x, z, rings) -> number` (0 inside a ring)
  - `tileGrid(origin, col, row, rings, n = ORTHO.cells) -> {pts: [x,z][], uv: number[], tris: [a,b,c][], w: Float32Array}` — `(n+1)²` vertices row-major from the north-west corner, `uv = [i/n, 1 - j/n]`, two triangles per cell `[a, a+n+1, a+1]` and `[a+1, a+n+1, a+n+2]`, `w[k] = yardWeight(nearestBuildingDist(pts[k], rings))`

- [ ] **Step 1: Write the failing tests** (`tests/ortho.test.mjs`, style of `tests/ao.test.mjs`)

```js
const O = { E: 2638500, N: 1266500 };
test('tileUrl_colRow_lv95Zoom27', () => assert.equal(tileUrl(3414, 1304),
  'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/27/3414/1304.jpeg'));
test('tileOf_origin_matchesProbedTile', () => assert.deepEqual(tileOf(O, 0, 0), { col: 3414, row: 1304 }));
test('tileBounds_roundTrip_containsPoint', () => { const t = tileOf(O, 37, -90), b = tileBounds(O, t.col, t.row);
  assert.ok(b.x0 <= 37 && 37 < b.x1 && b.z0 <= -90 && -90 < b.z1); assert.equal(b.x1 - b.x0, 64); });
test('orthoOrigin_missingOrNonFinite_null', () => { assert.equal(orthoOrigin({}), null);
  assert.equal(orthoOrigin({ origin: { E: 'x', N: 1 } }), null); assert.deepEqual(orthoOrigin({ origin: { E: 1, N: 2, lat: 0 } }), { E: 1, N: 2 }); });
test('yardWeight_nearFar_smoothstep', () => { assert.equal(yardWeight(0), 1); assert.equal(yardWeight(12), 1);
  assert.equal(yardWeight(25), 0); assert.equal(yardWeight(40), 0); assert.ok(Math.abs(yardWeight(18.5) - 0.5) < 1e-9); });
test('nearestBuildingDist_insideZero_outsideEdge', () => { const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(nearestBuildingDist(5, 5, [sq]), 0); assert.equal(nearestBuildingDist(13, 5, [sq]), 3); assert.equal(nearestBuildingDist(0, 0, []), Infinity); });
test('yardTiles_oneHouse_paddedByFar', () => { // a 10 m house at the centre of tile (3414,1304): 1 tile; moved to 5 m from the tile's east edge: 2 tiles
  ... });
test('yardTiles_buildingWithoutRing_skipped', () => assert.equal(yardTiles(O, [{ rect: [0, 0, 1, 1] }]).size, 0));
test('wantedTiles_radius_nearestFirst', () => { ... first key is the camera's own tile; a tile 400 m away is absent at radius 300 });
test('streamPlan_inflightCap_sixAtOnce', () => { // 20 wanted, none known -> load.length 6; with 4 'loading' -> 2 });
test('streamPlan_failedNotRetried', () => { // a wanted key in states as 'failed' is not in load });
test('streamPlan_farReadyTile_dropped', () => { // a 'ready' tile 500 m away is in drop; a 'loading' one is not });
test('streamPlan_liveCap_respected', () => { // 159 'ready' in range + 20 new wanted -> load.length 1 });
test('tileGrid_counts_uv_winding', () => { const g = tileGrid(O, 3414, 1304, [], 16);
  assert.equal(g.pts.length, 289); assert.equal(g.tris.length, 512); assert.deepEqual(g.uv.slice(0, 2), [0, 1]);
  assert.ok(g.w.every(v => v === 0)); });
test('depthOffsetFor_ortho_betweenTerrainAndFields', () => assert.equal(depthOffsetFor('ortho'), -0.5));   // import from ../world.js
```

Fill the `...` with concrete coordinates from `tileBounds(O, 3414, 1304)`.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/ortho.test.mjs` → FAIL, cannot find `../ortho.js`.

- [ ] **Step 3: Implement `ortho.js`** (header comment names #1338, pure: no DOM, no THREE) **and add `ortho: -0.5` to `SURFACE_DEPTH_OFFSET`** with a `#1338` comment.

`streamPlan`: `wanted = wantedTiles(...)`; `inflight` = count of `'loading'`; `live` = count of `'loading'` + `'ready'`; `load` = wanted keys not in `states`, first `min(maxInflight - inflight, maxLive - live)` (never negative); `drop` = `'ready'` keys whose tile centre is farther than `dropR`.

- [ ] **Step 4: Run the JS suite**

Run: `node --test tests/` → all pass (the new depth slot must not change any other test).

- [ ] **Step 5: Commit**

```bash
git add ortho.js world.js tests/ortho.test.mjs
git commit -m "feat(world): orthophoto tile selection for generated worlds (#1338)"
```

### Task 4: Stream and drape the tiles in `game.js`

**Files:**
- Modify: `game.js` (import from `./ortho.js`; a block after the ground meshes are built; one call in `loop`; the debug hook)

**Interfaces:**
- Consumes: everything Task 3 produces; `meshLift(pts, tris, h, hAt)` and `depthOffsetFor(role)` from `world.js`; `terrainH(x, z)` (`game.js:795`); `GEN`, `WORLD`, `SEASON`, `scene`, `camera`.
- Produces: `window.__mm.ortho() -> { on: boolean, yard: number, live: number, loading: number, failed: number }`.

- [ ] **Step 1: Add the state** (after `scene` exists, `game.js:2875` or later)

```js
// #1338: the SWISSIMAGE yards of a generated world (ortho.js) -- streamed around the camera; never in winter or the bundled worlds
const ORTHO_ORIGIN = GEN && SEASON !== 'winter' ? orthoOrigin(WORLD) : null;
const ORTHO_YARD = ORTHO_ORIGIN ? yardTiles(ORTHO_ORIGIN, WORLD.buildings) : new Map();
const ORTHO_STATE = new Map(), ORTHO_MESH = new Map(), ORTHO_GROUP = new THREE.Group(); scene.add(ORTHO_GROUP);
```

- [ ] **Step 2: `orthoMesh(key, tex) -> THREE.Mesh | null`**

`tileGrid` for the tile; `null` if every `w` is 0. Heights `terrainH(x, z) + 0.01`, `up = meshLift(pts, tris, h, ([x, z]) => terrainH(x, z))`; non-indexed `position`/`uv` and a 4-component `color` attribute `(1, 1, 1, w)` as at `game.js:1660`. Material `MeshLambertMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: depthOffsetFor('ortho'), polygonOffsetUnits: depthOffsetFor('ortho') })`; `tex.colorSpace = THREE.SRGBColorSpace`. Mesh: `receiveShadow = true`, `raycast = () => {}`, `userData.noRay = true` (never ground for the car or the camera rays).

- [ ] **Step 3: `stepOrtho(dt)`** — returns at once when `!ORTHO_ORIGIN`; runs its body every 0.5 s. `streamPlan(ORTHO_STATE, ORTHO_YARD, ORTHO_ORIGIN, camera.position.x, camera.position.z)`; each `load` key: state `'loading'`, `TextureLoader` (crossOrigin `'anonymous'`) on `tileUrl`; on load: if the key was dropped meanwhile dispose the texture, else build the mesh (at most one mesh build per frame: queue loaded textures and build one per `stepOrtho` call), add to `ORTHO_GROUP`, state `'ready'`; on error: state `'failed'` (no console error, no retry). Each `drop` key: remove mesh, dispose geometry, material and texture, delete state. Call `stepOrtho(dt)` from `loop` next to the other per-frame steps in the running branch.

- [ ] **Step 4: Debug hook** — `window.__mm.ortho = () => ({ on: !!ORTHO_ORIGIN, yard: ORTHO_YARD.size, live: ..., loading: ..., failed: ... })` counted from `ORTHO_STATE`.

- [ ] **Step 5: Run the JS suite** — `node --test tests/` → all pass.

- [ ] **Step 6: Commit and push the branch** (before the Playwright check, per the stack rules)

```bash
git add game.js
git commit -m "feat(world): orthophoto ground near buildings in generated worlds (#1338)"
git push -u origin HEAD
```

### Task 5: Browser check (Playwright)

**Files:**
- Test: `tests/test_ortho.py` (reuse `make_world`, `boot`, `needs_ehr` from `tests/test_world.py` by import)

- [ ] **Step 1: Write the tests** — route `**/wmts.geo.admin.ch/**` per test; never hit the real host.

```python
@needs_ehr
def test_ortho_streams_tiles_in_a_generated_world(server, world_host):
    # route: fulfil with a 256x256 JPEG fixture (generate once with Pillow-free bytes: a tiny valid JPEG committed under tests/fixtures/ortho_tile.jpg) and record URLs
    # boot(p, server, url, ID); start; wait_for_function("() => window.__mm.ortho().live > 0", timeout=T)
    assert page.evaluate("() => window.__mm.ortho().on") is True
    assert all("/2056/27/" in u for u in urls) and urls

@needs_ehr
def test_ortho_offline_falls_back_to_grass(server, world_host):
    # route: abort every WMTS request; collect console errors
    # wait_for_function("() => window.__mm.ortho().failed > 0", timeout=T)
    assert page.evaluate("() => window.__mm.ortho().live") == 0 and not errors

def test_ortho_off_in_bundled_world_and_winter(server, world_host):
    # bundled: index.html (no ?world) -> ortho().on False, no WMTS request
    # generated + "&season=winter" -> on False, no WMTS request
```

`make_world` copies `data/world_ehrendingen.json`, which carries `origin` with `E`/`N`; assert `yard > 0` there.

- [ ] **Step 2: Run in the foreground** (never in the background; generous timeout)

Run: `python -m pytest tests/test_ortho.py -q` → 3 pass.

- [ ] **Step 3: Commit**

```bash
git add tests/test_ortho.py tests/fixtures/ortho_tile.jpg
git commit -m "test(world): orthophoto streaming, offline and off cases (#1338)"
```

### Task 6: Attribution, docs, changelog

**Files:**
- Modify: `about.js` (`ABOUT_LINKS.swissimage: 'https://www.swisstopo.admin.ch/de/orthobilder-swissimage-10-cm'`), `strings.js` (en + de `aboutSwissimage`), `index.html:894` (a `<br><a data-link="swissimage" data-i18n="aboutSwissimage"></a>` after the `aboutHist` link), `CREDITS.md`, `docs/02-data-sources.md:54`, `CHANGELOG.md`
- Test: `tests/about.test.mjs` (or the existing strings test that checks en/de key parity)

- [ ] **Step 1: Failing test** — `ABOUT_LINKS.swissimage` starts with `https://www.swisstopo.admin.ch/`; `aboutSwissimage` exists in both languages.

- [ ] **Step 2: Implement** — copy:
  - en: `Aerial imagery and roof colours in generated worlds: SWISSIMAGE © swisstopo`
  - de: `Luftbild und Dachfarben in generierten Welten: SWISSIMAGE © swisstopo`
  - `CREDITS.md`: `- SWISSIMAGE © swisstopo (https://www.swisstopo.admin.ch): ground near buildings in generated worlds (streamed from wmts.geo.admin.ch, not shipped) and their roof colours (sampled at build time)`
  - `docs/02-data-sources.md:54`: append "Exception (#1338): in editor-generated worlds SWISSIMAGE is the ground texture near buildings (streamed at runtime) and the source of roof colours."
  - `CHANGELOG.md` `[Unreleased]` → `### Added`: `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` In a **generated world** the ground around houses shows the real **aerial photo** (driveway, lawn, pool), and roofs take their **real colour**. ``

- [ ] **Step 3: Run** `node --test tests/` → all pass.

- [ ] **Step 4: Commit**

```bash
git add about.js strings.js index.html CREDITS.md docs/02-data-sources.md CHANGELOG.md tests/about.test.mjs
git commit -m "docs(about): credit SWISSIMAGE for generated worlds (#1338)"
```
