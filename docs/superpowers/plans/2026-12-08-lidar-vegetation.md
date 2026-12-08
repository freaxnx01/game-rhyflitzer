# Lidar vegetation in generated worlds (#1339) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generated worlds carry the real trees, hedges and bushes measured by swisstopo lidar (swissSURFACE3D minus swissALTI3D), and the game draws them instead of the random tree scatter.

**Architecture:** A new pure-ish pipeline module `pipeline/world_vegetation.py` turns the already-cached DSM/DTM tiles into a `vegetation` block (`trees`, `hedges`, `bushes` as flat number arrays) in `world.json`; `region.build_world` turns it on. On the client, `worlds.js` checks the block's shape, `world.js` sanitises it, lidar trees join the existing forest-tile path as kind `'single'`, and a new pure `vegetation.js` gives hedge boxes and bush instances that `game.js` draws per 512 m tile.

**Tech Stack:** Python (numpy, scipy.ndimage, rasterio, shapely — all already in `pipeline/requirements.txt`), vanilla JS ES modules, three.js, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-lidar-vegetation-design.md`

## Global Constraints

- No new dependencies (Python or JS). numpy, scipy, rasterio, shapely only.
- `PIPELINE_VERSION` in `pipeline/region.py` stays `"1"` (world ids are shared links).
- The hand-made worlds are not rebuilt; `osm.build_world(..., vegetation=False)` is the default; `data/world_*.json` are not touched.
- Constants (exact): `PAD = 8.0`, `BUILDING_BUFFER = 1.0`, `ROUGH = 0.25`, `TREE_MIN = 3.0`, `TREE_MAX = 40.0`, `LOW_MIN = 0.5`, `MIN_LOW_AREA = 2.0`, `FILL = 0.55`, `MAX_SPLIT = 4`, `MAX_TREES = 40000`, `MAX_HEDGES = 8000`, `MAX_BUSHES = 20000`; tree crown `r` in `[1, 8]`; hedge width in `[0.6, 2.5]`, hedge min long side 4 m, elongation ≥ 3, split only when long side ≥ 6 m; bush `r` in `[0.5, 4]`. Game: `LIDAR_ROAD_GAP = 3`.
- World JSON layout (game coordinates, all numbers rounded to 0.1): `"vegetation": {"trees": [[x, z, h, r]], "hedges": [[x0, z0, x1, z1, w, h]], "bushes": [[x, z, r, h]]}`.
- Source line when it ran: `"Vegetation: swissSURFACE3D, swissALTI3D © swisstopo"`.
- A world without `vegetation` behaves exactly as today (scatter loop unchanged).
- `window.__mm.treesOnRoad()` must stay 0.
- Changelog entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.
- Run Python tests from `pipeline/` (`cd pipeline && python -m pytest tests/... -q`); JS tests `node --test tests/<file>.test.mjs`; Playwright tests from the repo root in the foreground under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` when run on agent-dev.

## Review Focus

- **Tile borders**: a tree whose crown straddles two 1 km DSM tiles must be found exactly once — test `test_tree_on_tile_border_found_once` (Task 1).
- **Unmapped roof**: a smooth 6 m block with no OSM building must not become a tree — test `test_smooth_unmapped_roof_is_not_a_tree` (Task 1).
- **DSM missing for part of the frame** (frame edge at the Swiss border, tile not downloadable): cells without data yield nothing, no crash — test `test_no_data_cells_yield_nothing` (Task 1).
- **Poisoned / malformed world file** (shared zip): wrong-shape `vegetation` → `bad-world`; malformed entries silently dropped and values clamped — tests in Task 3.
- **Lidar tree in a road or car park** on the client (pipeline mask and client road grid disagree slightly): filtered by `roadDist` / `PARKING.clear`, `treesOnRoad() === 0` — Playwright test in Task 5.

---

## File Structure

- Create `pipeline/world_vegetation.py` — nDSM grid per tile, masks, tree maxima, low-vegetation pieces, caps. Owns all detection constants.
- Create `pipeline/tests/test_vegetation.py` — synthetic-raster tests (pattern of `pipeline/tests/test_building_heights.py`: `tif()` helper, `FRAME = geo.Frame(*geo.DEFAULT_ORIGIN)`).
- Modify `pipeline/osm.py` (`build_world`, after the building heights block ~line 147) — `vegetation=False` parameter, build masks, call the module.
- Modify `pipeline/region.py` (`_world`, ~line 126–135) — pass `vegetation=dsm`, add the source line.
- Modify `pipeline/tests/test_region.py` — wiring test.
- Modify `worlds.js` (`checkWorld`) + `tests/worlds.test.mjs`.
- Modify `world.js` (`layoutFromWorld`, new export `vegetationFromWorld`) + `tests/world.test.mjs`.
- Create `vegetation.js` + `tests/vegetation.test.mjs` — pure hedge/bush geometry parameters and colours.
- Modify `game.js` trees stage (~lines 2837–2860) and the tree scene block (~lines 3281–3305).
- Create `tests/test_lidar_vegetation.py` — Playwright: injected `vegetation` block on the Hochrhein world.
- Modify `CHANGELOG.md`.

---

### Task 1: Pipeline detection module

**Files:**
- Create: `pipeline/world_vegetation.py`
- Test: `pipeline/tests/test_vegetation.py`

**Interfaces:**
- Consumes: `geo.Frame` (`frame.e0`, `frame.n0`; game x = E − e0, game z = n0 − N); tile paths as from `terrain.swiss_tiles(...)` (lists of GeoTIFF paths, EPSG:2056).
- Produces:
  - `Masks` dataclass: `buildings: list[shapely.Polygon]`, `roads: list[tuple[list[list[float]], float]]` (pts, width), `rail: list[list[list[float]]]`, `water: list[shapely.Polygon]`, `streams: list[dict]` (`{"w", "pts"}`), `parking: list[list[list[float]]]` (rings), `forests: list[list[list[float]]]` (rings). All in game coordinates. Method `Masks.shape() -> shapely.Geometry` returning the union of every mask buffered as the spec says (buildings `BUILDING_BUFFER`, roads `w/2 + 1`, rail 3, streams 2, water/parking/forests 0).
  - `build(frame, clip: shapely.Polygon, dsm_paths, dtm_paths, masks: Masks) -> tuple[dict, collections.Counter]` returning `{"trees": [...], "hedges": [...], "bushes": [...]}` in the Global Constraints layout; stats keys at least `trees`, `hedges`, `bushes`, `no_data_tiles`, `capped_trees`, `capped_hedges`, `capped_bushes`.
  - Helpers (module-level, testable): `ndsm_grid(dsm_ds, dtm_list, bounds) -> (np.ndarray, affine.Affine)` (1 m grid, 2x2 max, NaN → 0); `find_trees(grid, transform, core_bounds) -> list[list[float]]`; `low_pieces(cells_xy: np.ndarray, heights: np.ndarray) -> list[tuple[str, list[float]]]` (`("hedge", [x0,z0,x1,z1,w,h])` or `("bush", [x,z,r,h])`).

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_vegetation.py`. Build one 200 m DSM tile (0.5 m, flat 300 m) + DTM (2 m, flat 300 m) around the origin as in `test_building_heights.py`'s `tiles` fixture, with helpers to stamp shapes (game coordinates):
  - `cone(cx, cz, h, r)`: `300 + h * max(0, 1 - d/r)` plus a deterministic ±0.4 m ripple (`0.4 * sin(7x) * cos(5z)`) so it is rough.
  - `box(cx, cz, w, d, h)`: flat top at `300 + h` (smooth).

```python
def test_single_tree_found_with_height_and_crown(veg_tiles):
    # cone at (20, 10), h 12, r 5
    out, stats = V.build(FRAME, CLIP, *veg_tiles, V.Masks.empty())
    assert len(out["trees"]) == 1
    x, z, h, r = out["trees"][0]
    assert abs(x - 20) <= 1.0 and abs(z - 10) <= 1.0
    assert h == pytest.approx(12, abs=1.0)
    assert 1 <= r <= 8 and r == pytest.approx(5 * 0.7, abs=1.5)   # cells >= 0.5 h of a linear cone: radius r/2..r

def test_two_close_maxima_are_one_tree(...):      # cones h 10 and h 8, 2 m apart -> 1 tree (the taller)
def test_trees_far_apart_are_two_trees(...):       # cones 12 m apart -> 2 trees
def test_hedge_from_long_low_strip(...):           # box 20 x 1.2 m, h 1.8, rough top (+-0.1) at z=-30
    hedge = out["hedges"][0]                        # exactly one hedge, no bush
    # length within 1.5 m of 20, w in [0.6, 2.5] and within 0.6 of 1.2, h within 0.4 of 1.8
def test_l_shaped_hedge_splits_into_two(...):      # two strips 14 x 1 m meeting at a corner -> 2 hedges, 0 bushes
def test_round_low_blob_is_a_bush(...):            # 3 x 3 m, h 1.2 -> 1 bush, r in [0.5, 4]
def test_tiny_low_blob_is_dropped(...):            # 1 x 1 m, h 1.0 -> nothing (< MIN_LOW_AREA)
def test_masked_building_is_not_vegetation(...):   # rough cone inside a Masks.buildings polygon -> no tree
def test_smooth_unmapped_roof_is_not_a_tree(...):  # box 10 x 8 m, h 6, smooth, no mask -> no tree, no bush, no hedge
def test_road_and_forest_masks_remove_trees(...):  # cone on a road (w 6) and one inside a forest ring -> no trees
def test_tree_on_tile_border_found_once(...):      # two adjacent 100 m DSM tiles, cone centred on their seam -> 1 tree
def test_no_data_cells_yield_nothing(...):         # DSM tile filled with nodata (-9999 / NaN) -> empty lists, no exception
def test_outside_clip_is_ignored(...):             # cone outside CLIP -> no tree
def test_caps_keep_the_tallest(monkeypatch, ...):  # monkeypatch V.MAX_TREES = 1, two cones h 8 / h 14 -> the h 14 one, stats["capped_trees"] == 1
def test_output_is_rounded_and_json_safe(...):     # every number has <= 1 decimal, json.dumps works (no numpy types)
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_vegetation.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'world_vegetation'`.

- [ ] **Step 3: Implement `pipeline/world_vegetation.py`**

Module docstring in the house style (what, why, the #). Per DSM tile intersecting `clip`: bounds = (tile ∩ clip) padded by `PAD`; `ndsm_grid` reads the DSM window (`boundless=True`, nodata/NaN → NaN), samples the DTM tiles bilinearly on the 0.5 m cell centres (`scipy.ndimage.map_coordinates(order=1)` on the DTM array covering the bounds), subtracts, reduces 2x2 by `np.nanmax`, NaN → 0. Rasterise `masks.shape()` onto the 1 m grid with `rasterio.features.rasterize` (game → LV95 via the frame) and zero those cells; zero cells outside `clip`.
Roughness: `std = sqrt(uniform_filter(g²,3) - uniform_filter(g,3)²)`; zero cells with `g >= TREE_MIN and std < ROUGH`.
Trees (`find_trees`): `s = gaussian_filter(g, 1)`; maxima where `s == maximum_filter(s, 5)` and `g >= TREE_MIN`; sort by height desc and drop one within 3 m of an already kept one; h = max of `g` in 3x3, clipped `[TREE_MIN, TREE_MAX]`; crown cells = within 6 m, `g >= 0.5 h`, nearest kept maximum is this one; keep only maxima inside `core_bounds` (tile ∩ clip, unpadded; half-open on the east/south edge so a seam point belongs to one tile).
Low vegetation: cells `LOW_MIN <= g < TREE_MIN` minus every tree's crown disc; `scipy.ndimage.label` with a 3x3 structure; drop components with fewer than `MIN_LOW_AREA` cells; `low_pieces` per component:

```text
pieces(cells, depth):
  rect = MultiPoint(cell centres).minimum_rotated_rectangle  (cells as 1 m squares: use the union of the
         four corners of each cell so a 1-cell-wide strip has width 1)
  long, short = rect side lengths; fill = len(cells) / rect.area
  if fill < FILL and long >= 6 and depth < MAX_SPLIT:
      split cells by the sign of their projection on the long axis around the rect centre; recurse on both halves
  elif long >= 4 and long / short >= 3:
      hedge: the long-axis centre line endpoints, w = clip(short, 0.6, 2.5), h = 90th percentile
  else:
      bush: centroid, r = clip(sqrt(n / pi), 0.5, 4), h = 90th percentile
```

Apply the caps (sort by height desc, keep the first N, count the rest), round to 0.1 and convert to plain `float`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd pipeline && python -m pytest tests/test_vegetation.py -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add pipeline/world_vegetation.py pipeline/tests/test_vegetation.py
git commit -m "feat(pipeline): detect trees, hedges and bushes from swisstopo lidar (#1339)"
```

---

### Task 2: Wire it into generated worlds

**Files:**
- Modify: `pipeline/osm.py` (`build_world` signature and after the building-heights block, ~line 141–147)
- Modify: `pipeline/region.py` (`_world`, ~line 126–135)
- Test: `pipeline/tests/test_region.py`

**Interfaces:**
- Consumes: `world_vegetation.build`, `world_vegetation.Masks` (Task 1).
- Produces: `osm.build_world(..., vegetation: bool = False)`; generated `world.json` gets `"vegetation"` and the source line when `dsm` is on.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_region.py`, following how the file already stubs `osm.build_world` / tiles:

```python
def test_generated_world_asks_for_vegetation_when_dsm_is_on(...):
    # spy on osm.build_world: kwargs["vegetation"] is True when build_world(..., dsm=True),
    # False when dsm=False; with dsm=True the world's sources contain
    # "Vegetation: swissSURFACE3D, swissALTI3D © swisstopo", with dsm=False they do not

def test_build_world_masks_and_writes_vegetation(monkeypatch, ...):
    # monkeypatch world_vegetation.build to record its masks and return
    # ({"trees": [[1.0, 2.0, 9.0, 3.0]], "hedges": [], "bushes": []}, Counter(trees=1));
    # call osm.build_world on the synthetic OSM fixture used by test_region.py with dsm_cache set and vegetation=True:
    # world["vegetation"]["trees"] == [[1.0, 2.0, 9.0, 3.0]]; the recorded Masks has the fixture's buildings,
    # roads and forests non-empty. With vegetation=False: no "vegetation" key and build was not called.
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_region.py -q -k vegetation`
Expected: FAIL (`unexpected keyword argument 'vegetation'` / missing key).

- [ ] **Step 3: Implement**

`osm.build_world`: new keyword `vegetation=False` (document it in the docstring list). Inside the existing `if dsm_cache:` branch, after the heights, when `vegetation`: build `Masks(buildings=[a.geom for a in data.areas if a.tags.get("building")], roads=[(r["pts"], r["w"]) for r in roads], rail=rail_lines, water=polys, streams=streams, parking=[p["ring"] for p in parking], forests=[f["ring"] for f in forests])` — rail and streams are computed later in the function today, so move the vegetation call to just before the `world = {...}` dict (after `rail`, `streams` exist) and reuse the same two tile lists as the heights (hoist them into locals). Put `**({"vegetation": veg} if veg is not None else {})` into the world dict and log `f"vegetation from swissSURFACE3D: {dict(vstats)}"`.
`region._world`: pass `vegetation=dsm` and append the source line when `dsm`.

- [ ] **Step 4: Run to verify they pass, plus the region/golden suites**

Run: `cd pipeline && python -m pytest tests/test_region.py tests/test_golden.py tests/test_world_cli.py -q`
Expected: all pass (golden worlds unchanged: `vegetation` defaults off).

- [ ] **Step 5: Commit**

```bash
git add pipeline/osm.py pipeline/region.py pipeline/tests/test_region.py
git commit -m "feat(editor): generated worlds carry lidar vegetation (#1339)"
```

---

### Task 3: Untrusted-input checks on the client

**Files:**
- Modify: `worlds.js` (`checkWorld`)
- Modify: `world.js` (`layoutFromWorld` ~line 144; new export `vegetationFromWorld`)
- Test: `tests/worlds.test.mjs`, `tests/world.test.mjs`

**Interfaces:**
- Produces: `export const VEG_CAPS = { trees: 40000, hedges: 8000, bushes: 20000 }` in `world.js` (imported by `worlds.js`); `export function vegetationFromWorld(w) -> { trees: number[][], hedges: number[][], bushes: number[][] } | null`; `layoutFromWorld(w).vegetation`.

- [ ] **Step 1: Write the failing tests**

`tests/worlds.test.mjs` (use the file's existing valid-world builder):

```js
test('checkWorld accepts a world without vegetation and one with a well-formed block', ...)
  // no key -> ok; { trees: [], hedges: [], bushes: [] } -> ok
test('checkWorld rejects a vegetation block of the wrong shape', ...)
  // vegetation: 5, { trees: 'x', hedges: [], bushes: [] }, missing bushes, trees.length 40001 -> WorldError 'bad-world'
```

`tests/world.test.mjs`:

```js
test('vegetationFromWorld keeps well-formed entries and clamps them', () => {
  const v = vegetationFromWorld({ vegetation: {
    trees: [[1, 2, 12, 4], [1, 2, 99, 20], [1, 2, 'x', 3], [1, 2, 3]],
    hedges: [[0, 0, 10, 0, 9, 2], [0, 0, NaN, 0, 1, 1]],
    bushes: [[5, 5, 0.1, 1], [5, 5, 2, 1, 7]] } });
  assert.deepEqual(v.trees, [[1, 2, 12, 4], [1, 2, 40, 8]]);   // h -> [3, 40], r -> [1, 8]
  assert.deepEqual(v.hedges, [[0, 0, 10, 0, 2.5, 2]]);         // w -> [0.6, 2.5]; h -> [0.5, 3]
  assert.deepEqual(v.bushes, [[5, 5, 0.5, 1]]);               // r -> [0.5, 4]; wrong length dropped
});
test('vegetationFromWorld is null without a block', () => assert.equal(vegetationFromWorld({}), null));
test('layoutFromWorld passes the vegetation through', ...)   // layoutFromWorld(minimalWorld + block).vegetation.trees.length === 1
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/worlds.test.mjs tests/world.test.mjs`
Expected: FAIL (`vegetationFromWorld` is not exported; shape not rejected).

- [ ] **Step 3: Implement** `vegetationFromWorld` (filter by array length 4/6/4 and `Number.isFinite` on every element, clamp per the ranges above, hedge `h` to `[0.5, 3]`, bush `h` to `[0.5, 3]`) and the `checkWorld` clause `(w.vegetation === undefined || vegOk(w.vegetation))` where `vegOk` checks object + three arrays + `length <= VEG_CAPS[k]`.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/worlds.test.mjs tests/world.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add worlds.js world.js tests/worlds.test.mjs tests/world.test.mjs
git commit -m "feat(world): read and check the lidar vegetation block (#1339)"
```

---

### Task 4: Hedge and bush parameters (pure)

**Files:**
- Create: `vegetation.js`
- Test: `tests/vegetation.test.mjs`

**Interfaces:**
- Consumes: `treeHash`, `treeColour` from `trees.js`.
- Produces:
  - `export function hedgeBox([x0, z0, x1, z1, w, h]) -> { cx, cz, len, w, h, rot, hsl: [h, s, l] }` — `rot = Math.atan2(z1 - z0, x1 - x0)` (a box whose local x is the hedge's length, rotated by `-rot` about Y in three.js); colour deterministic from `treeHash(cx, cz)`, from the evergreen palette `HEDGE_HSL = [[0.30, 0.42, 0.20], [0.27, 0.38, 0.22], [0.33, 0.35, 0.18]]`, the same in every season.
  - `export function bushPart([x, z, r, h], season) -> { x, z, sx: r, sy: h, sz: r, hsl }` — colour `treeColour('deciduous', u1, u2, treeHash(z, x), season)` with `u1 = treeHash(x, z)`, `u2 = treeHash(x + 0.5, z)`.

- [ ] **Step 1: Write the failing tests**

```js
test('hedgeBox: centre, length, width, height and angle', () => {
  const b = hedgeBox([0, 0, 10, 0, 1.2, 1.8]);
  assert.deepEqual([b.cx, b.cz, b.len, b.w, b.h], [5, 0, 10, 1.2, 1.8]); assert.equal(b.rot, 0);
  assert.ok(Math.abs(hedgeBox([0, 0, 0, 10, 1, 1]).rot - Math.PI / 2) < 1e-9);
});
test('hedge colour is deterministic and evergreen in every season', ...)  // same input -> same hsl; hsl is one of HEDGE_HSL
test('bushPart scales by r and h and follows the season', ...)            // sx === sz === r, sy === h; autumn hsl !== green hsl for some bush
```

- [ ] **Step 2: Run to verify they fail** — `node --test tests/vegetation.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement `vegetation.js`** with the signatures above; header comment `// #1339: ...` in the house style.
- [ ] **Step 4: Run to verify they pass** — `node --test tests/vegetation.test.mjs` → PASS.
- [ ] **Step 5: Commit**

```bash
git add vegetation.js tests/vegetation.test.mjs
git commit -m "feat(world): hedge and bush shapes for lidar vegetation (#1339)"
```

---

### Task 5: Draw it in the game

**Files:**
- Modify: `game.js` — trees stage (~lines 2837–2860), forest tile block (~lines 3284–3305), imports (line 6 and the `trees.js` import), debug hooks near `window.__mm.treesOnRoad` (~line 5961)
- Modify: `CHANGELOG.md`
- Test: `tests/test_lidar_vegetation.py` (Playwright)

**Interfaces:**
- Consumes: `L.vegetation` (Task 3), `hedgeBox`, `bushPart` (Task 4), existing `free`, `railDist`, `streamH`, `inHideout`, `PARKING.clear`, `roadDist`, `forestCollider`, `lidGround`, `terrainH`, `tileKey`, `FOREST_BUDGET.tile`, `TREE_GEO.forest.crowns.deciduous`, `TREE_MAT.crown`.
- Produces: `window.__mm.counts.vegetation = { trees, hedges, bushes, dropped }`; `window.__mm.vegetationMeshes() -> { hedgeTiles, bushTiles, hedgeBoxes, bushes }`.

- [ ] **Step 1: Write the failing Playwright test** `tests/test_lidar_vegetation.py`, modelled on `tests/test_xss.py`'s `open_page` (route `**/data/world_hochrhein.json` to a modified copy, block the `.mmh` the same way; skip when `data/world_hochrhein.json` is missing):

```python
def lidar_world():
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    road = next(r for r in w["roads"] if not r.get("bridge") and len(r["pts"]) >= 2)
    (ax, az) = road["pts"][0]
    w["vegetation"] = {
        "trees": [[-200.0, -900.0, 14.0, 4.0], [-180.0, -900.0, 9.0, 3.0], [ax, az, 12.0, 3.0]],   # the last one stands on a road
        "hedges": [[-220.0, -880.0, -200.0, -880.0, 1.2, 1.8]],
        "bushes": [[-210.0, -870.0, 1.5, 1.2]],
    }
    return w

def test_lidar_vegetation_replaces_the_scatter(server):
    # after start_ready():
    #   window.__TREES.length === 0                       (scatter skipped)
    #   counts.vegetation == {trees: 2, hedges: 1, bushes: 1, dropped: 1}
    #   window.__FOREST contains [-200, -900, 14, *, 'single'] and [-180, -900, 9, *, 'single']
    #   window.__mm.treesOnRoad() === 0
    #   vegetationMeshes(): hedgeBoxes === 1, bushes === 1
    #   no page errors

def test_world_without_vegetation_keeps_the_scatter(server):
    # unmodified world: window.__TREES.length > 0 and counts.vegetation is undefined
```

The coordinates `(-200, -900)` must lie on free ground in the Hochrhein world; if `free()` rejects them, pick a point the test finds itself (e.g. scan a 20 m grid for `__mm` helpers `roadDist > 10`) — never weaken the asserted counts.

- [ ] **Step 2: Run to verify it fails**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest tests/test_lidar_vegetation.py -v` (foreground)
Expected: FAIL (`__TREES.length` > 0 / `counts.vegetation` undefined).

- [ ] **Step 3: Implement in `game.js`**

- Trees stage: `const VEG = L ? L.vegetation : null;` — wrap the 9000-iteration scatter loop in `if (!VEG)`.
- After the existing `if (L && WOODS.length) { ... }` forest block and before `window.__FOREST = FOREST_TREES;`: when `VEG`, for each `[x, z, h]` of `VEG.trees` apply `free(x, z, 2) && railDist(x, z) > 7 && streamH(x, z) === -Infinity && !(HIDE && inHideout(x, z)) && PARKING.clear(x, z, TREE_CROWN * h) && roadDist(x, z) > LIDAR_ROAD_GAP && !FOREST.inside(x, z)`; kept → `FOREST_TREES.push([x, z, h, 0, 'single'])` and `addSolid(forestCollider(x, z, h, lidGround(x, z)))`; count `dropped`. Set `window.__mm.counts.vegetation`. Note `window.__mm.counts.forest` is only created when `WOODS.length`; the tile block's `if (window.__mm.counts.forest)` guard stays.
- Scene, after the forest tile block: group hedges and bushes by `tileKey(x, z, FOREST_BUDGET.tile)`; per tile one merged mesh of `BoxGeometry(len, h, w)` pieces (rotated `-rot` about Y, translated to `(cx, terrainH(cx, cz) + h / 2, cz)`, vertex colour from `hsl`, `MeshLambertMaterial({ vertexColors: true })`, `castShadow = false`, `receiveShadow = true`), and one `InstancedMesh(TREE_GEO.forest.crowns.deciduous, TREE_MAT.crown, n)` for the bushes (matrix from `bushPart`, base at `terrainH(x, z)`, `setColorAt` from `hsl`). Shown in every style.
- Debug hook `window.__mm.vegetationMeshes`.

Then `CHANGELOG.md` under `[Unreleased]`, e.g.:
`` - `<TZ=Europe/Zurich date '+%F %H:%M'>` Worlds built in the **region editor** now have the real **trees, hedges and bushes** from the swisstopo laser scan around every house. ``

- [ ] **Step 4: Run the new test and the tree regressions**

Run (foreground, capped): `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest tests/test_lidar_vegetation.py tests/test_tree_collision.py tests/test_trees.py -v` and `node --test tests/*.test.mjs`
Expected: all pass, empty console in the new test.

- [ ] **Step 5: Commit**

```bash
git add game.js CHANGELOG.md tests/test_lidar_vegetation.py
git commit -m "feat(editor): draw lidar trees, hedges and bushes in generated worlds (#1339)"
```
