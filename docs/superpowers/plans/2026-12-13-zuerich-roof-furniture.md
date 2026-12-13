# Zürich roof furniture (dormers and chimneys) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw dormers and chimneys on the Zürich roofs, taken from the swissBUILDINGS3D 3.0 roof geometry in the same pipeline pass as #1661, as small procedural boxes sitting on the drawn roof.

**Architecture:** A pure pipeline module `pipeline/roof_furniture.py` finds the polygons that stick up out of a building's main roof planes and turns each group into one item `[kind, x, z, w, d, up, a]`. `pipeline/roof_shapes.py` (from #1661) calls it while reading CityGML, carries the items through `join` into the sidecar and writes them as building key `rf` in `apply`. On the client a pure module `zuerich-roof-furniture.js` turns `rf` into boxes placed on the drawn roof surface (`roofSurfaceY` in `zuerich-roof.js`), and `zuerich-buildings.js` merges them into the roof batch.

**Tech Stack:** Python 3 (shapely, numpy, lxml — already used by `roof_shapes.py`), pytest; vanilla ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-zuerich-roof-furniture-design.md`

**Prerequisite:** #1661 must be merged first (plan `docs/superpowers/plans/2026-12-12-zuerich-roof-shapes.md`). This plan consumes its `RoofFace`, `classify`, `to_game_angle`, `Sb3dRoof`, `join`, `apply_roofs`, `read_citygml` and, on the client, `isPitchedDrawn`, `drawnRise`, `ridgeAngle` and the hip builder. If `pipeline/roof_shapes.py` does not exist when you start, stop and report that #1661 is not merged yet.

## Global Constraints

- Building key `rf`: list of at most **8** items `[kind, x, z, w, d, up, a]`; `kind` `0` chimney / `1` dormer; `x`, `z`, `w`, `d`, `up` rounded to 2 decimals; `a` radians, 4 decimals, game convention `atan2(dz, dx)` (as `rect[4]`); sorted by kind, then x, then z.
- Game coordinates: `x = E − e0`, `z = n0 − N`; angles via #1661's `to_game_angle`.
- Only buildings with `rs === 'sb3d'` carry `rf`. `apply` writes `rf` for listed ids with items, removes `rf` from every other listed id, leaves unlisted buildings byte-identical, and is idempotent.
- Detection constants: `INSET = 0.4` m, `MIN_UP = 0.4` m, group touch `0.15` m; chimney: area ≤ 4 m², long side ≤ 2.5 m, `up` ∈ [0.4, 4]; dormer: pitched main roof only, long side ∈ [0.8, 8] m, area ≤ 40 m², `up` ∈ [0.6, 4], long side within 30° of the ridge; keep top 8 by `up × area`.
- Client: chimney/dormer `bottom` = lowest roof surface y under its corners − 0.1 m; dormer dropped when its depth after pulling the back edge forward is < 0.3 m; `FURNITURE_WALL` = sRGB `[0.78, 0.76, 0.72]`, weather `0.3`.
- `Sb3dRoof`'s new 5th field `furniture` has default `()` so every #1661 constructor and test stays valid. Do not modify existing tests.
- Houses without `rf` must produce byte-identical geometry to today. `roofBase` in `houses` stays computed from the main roof only.
- No new npm/pip packages. Nothing may need more than 2 GB on agent-dev; the real tile parse is the #1661 operator step on agent-jobs.

## Review Focus

- A building whose export has every triangle twice (ch-landmarks SKILL.md "Doppelte Dreiecke"): one item, not two. Test in Task 1.
- A cross-gable or tower part rising from a roof (large group, long side across the ridge): not furniture. Test in Task 1.
- A dormer whose `up` is larger than the drawn roof's rise allows near the front edge (the procedural roof is lower than the real one): back edge pulled forward, or the dormer dropped when < 0.3 m deep — never a box floating above the ridge. Test in Task 3.
- A house with `rf` that #1661 draws flat (`hipped` without `rect`): chimneys drawn at the eaves, dormers dropped. Test in Task 3.
- `apply` re-run after a `build` that found fewer items: stale `rf` removed. Test in Task 2.

---

### Task 1: Detect roof furniture from a building's polygons (pipeline, pure)

**Files:** `pipeline/roof_furniture.py`, `pipeline/tests/test_roof_furniture.py`

**Interfaces:**
- Consumes: `RoofFace` from `roof_shapes.py` (#1661).
- Produces: `Item = namedtuple("Item", "kind e n w d up azimuth")` (LV95; `azimuth` = facing as `atan2(dN, dE)`); `detect(polygons: list[np.ndarray], footprint: shapely.Polygon, main_faces: list[tuple[RoofFace, np.ndarray]], shape: str, ridge_azimuth: float | None) -> list[Item]` — `main_faces` pairs each main roof face with its ring `(n, 3)`.

- [ ] **Step 1: Write the failing tests.** Synthetic fixtures built in the test file: a 10 × 8 m gable house (ridge east–west, eaves z = 10, ridge z = 14) as polygons, plus helpers `box_polys(e, n, w, d, z0, z1)` and `dormer_polys(...)`.

```python
def test_detect_chimney_on_gable_roof():
    items = RF.detect(house + box_polys(3, 2, 0.6, 0.6, 12.0, 14.5), footprint, main_faces, "gable", 0.0)
    assert [(i.kind, round(i.w, 1), round(i.d, 1)) for i in items] == [(0, 0.6, 0.6)]
    assert 1.4 < items[0].up < 1.6          # top 14.5 above the main plane (~13.0) at its centre

def test_detect_dormer_faces_downslope_and_runs_along_ridge():
    items = RF.detect(house + dormer_polys(e=5, n=1.5, w=2.0, d=1.5, front_top=12.8), footprint, main_faces, "gable", 0.0)
    assert [i.kind for i in items] == [1]
    assert abs(items[0].w - 2.0) < 0.05 and abs(math.sin(items[0].azimuth) + 1) < 1e-3   # south slope looks south (dN < 0)

def test_detect_ignores_duplicated_triangles():
    polys = box_polys(3, 2, 0.6, 0.6, 12.0, 14.5)
    assert len(RF.detect(house + polys + polys, footprint, main_faces, "gable", 0.0)) == 1

def test_detect_drops_cross_gable_and_tower():
    cross = box_polys(5, 4, 3.0, 9.0, 11.0, 15.0)            # long side across the ridge, area 27
    tower = box_polys(8, 4, 3.0, 3.0, 10.0, 20.0)            # up far above 4 m
    assert RF.detect(house + cross + tower, footprint, main_faces, "gable", 0.0) == []

def test_detect_no_dormers_on_flat_roof_but_chimneys_stay():
    items = RF.detect(flat_house + box_polys(3, 2, 0.6, 0.6, 10.0, 11.2) + dormer_polys(e=5, n=1.5, w=2.0, d=1.5, front_top=11.0),
                      flat_footprint, flat_main_faces, "flat", None)
    assert [i.kind for i in items] == [0]

def test_detect_ignores_outer_walls_and_eaves():
    assert RF.detect(house, footprint, main_faces, "gable", 0.0) == []

def test_detect_keeps_at_most_eight_items():
    many = [p for k in range(12) for p in box_polys(1 + 0.8 * k, 2, 0.5, 0.5, 12.0, 14.0)]
    assert len(RF.detect(house + many, footprint, main_faces, "gable", 0.0)) == 8
```

(Space the twelve chimneys ≥ 0.3 m apart so they do not merge into one group.)

- [ ] **Step 2: Run to verify failure** — `cd pipeline && python -m pytest tests/test_roof_furniture.py -q` → FAIL, `ModuleNotFoundError: roof_furniture`.

- [ ] **Step 3: Implement `Item` and `detect` in `pipeline/roof_furniture.py`.** Module docstring cites #1904 and the spec. Steps: dedupe polygons by sorted rounded vertex tuple; `main_z(e, n)` from the plane of the largest main face whose 2D ring contains the point, else the nearest; candidates = polygons with 2D centroid inside `footprint.buffer(-INSET)` and `max z − main_z(centroid) > MIN_UP`; group by bounding boxes within 0.15 m (union-find); per group `minimum_rotated_rectangle` → long/short side and long-side azimuth, `up = zmax − main_z(centre)`; classify by the constants in Global Constraints; dormer facing = downslope azimuth of the main face under the centre, `w` = side along the ridge; keep 8 by `up × area`.

- [ ] **Step 4: Run to verify pass** — 7 passed.

- [ ] **Step 5: Commit** — `feat(pipeline): detect dormers and chimneys in swissBUILDINGS3D roofs (#1904)`

### Task 2: Carry furniture through `read_citygml`, `join`, sidecar and `apply`

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: `detect`, `Item` (Task 1); #1661's `Sb3dRoof`, `join`, `apply_roofs`, `read_citygml`, `to_game_angle`.
- Produces: `Sb3dRoof(footprint, shape, ridge, rise, furniture=())`; `join(...)` value `[shape, ra, rr]` or `[shape, ra, rr, rf]` where `rf` is the game-coordinate list from Global Constraints (only items whose centre lies inside the OSM ring; omitted when empty); `apply_roofs` also writes/removes `rf` and its Counter gains `chimney` and `dormer`.

- [ ] **Step 1: Write the failing tests** (new tests appended, `import roof_furniture as RF` added; existing ones untouched):

```python
def test_sb3d_roof_furniture_defaults_to_empty():
    assert RS.Sb3dRoof(sq(1000, 2000), "gable", 0.0, 4.0).furniture == ()

def test_join_adds_furniture_in_game_coordinates():
    item = RF.Item(1, 1001.0, 2001.0, 2.0, 1.5, 1.2, -math.pi / 2)
    out = RS.join([osm(1, 0, 0)], [RS.Sb3dRoof(sq(1000, 2000), "gable", 0.0, 4.0, (item,))], 1000, 2000)
    assert out["1"][3] == [[1, 1.0, -1.0, 2.0, 1.5, 1.2, round(math.pi / 2, 4)]]

def test_join_drops_furniture_outside_the_osm_ring():
    # osm_small: a new test helper, a 4 m square OSM ring centred on (0, 0) game coordinates
    item = RF.Item(0, 1009.0, 2000.0, 0.5, 0.5, 1.0, 0.0)     # inside the sb3d footprint, outside the smaller OSM ring
    out = RS.join([osm_small(1, 0, 0)], [RS.Sb3dRoof(sq(1000, 2000, w=20), "gable", 0.0, 4.0, (item,))], 1000, 2000)
    assert len(out["1"]) == 3

def test_apply_writes_rf_and_removes_stale_rf():
    world = {"buildings": [{"id": 1, "roof": "flat", "rf": [[0, 0, 0, 1, 1, 1, 0]]}, {"id": 2, "roof": "flat"}]}
    RS.apply_roofs(world, {"1": ["gable", 0.0, 4.0], "2": ["gable", 0.0, 4.0, [[0, 1.0, 1.0, 0.6, 0.6, 1.5, 0.0]]]})
    assert "rf" not in world["buildings"][0] and world["buildings"][1]["rf"] == [[0, 1.0, 1.0, 0.6, 0.6, 1.5, 0.0]]

def test_apply_with_furniture_is_idempotent():
    # apply twice to a copy, json.dumps equal

def test_read_citygml_yields_furniture_for_a_chimney():
    # extend the module-level GML fixture with a third Building: gable roof + a chimney box (untyped polygons)
    roofs = list(RS.read_citygml(p))
    assert [len(r.furniture) for r in roofs] == [0, 0, 1]
```

- [ ] **Step 2: Run to verify failure** — `cd pipeline && python -m pytest tests/test_roof_shapes.py -q` → the new tests FAIL.

- [ ] **Step 3: Implement.** `Sb3dRoof` gets `defaults=((),)`; `read_citygml` keeps each building's polygons and its main faces with rings long enough to call `roof_furniture.detect(...)`, then discards them (memory stays per building); `join` converts items (`x = e − e0`, `z = n0 − n`, `a = to_game_angle(azimuth)`, rounding per Global Constraints, sorted), filters by the OSM ring, appends `rf` only when non-empty; `apply_roofs` sets/removes `rf` per Global Constraints; the `build`/`apply` CLI prints chimney and dormer counts.

- [ ] **Step 4: Run to verify pass** — `cd pipeline && python -m pytest -q` (full suite) green.

- [ ] **Step 5: README.** In the "Roof shapes (#1661)" section of `poc/webgpu-zuerich/README.md`, add one paragraph: the same `build` also writes dormers and chimneys (`rf`, #1904); if the roof-shape data run was done before this change, run `build` → `apply` → `tile-world.mjs` once more.

- [ ] **Step 6: Commit** — `feat(pipeline): write dormers and chimneys into the roof sidecar (#1904)`

### Task 3: Furniture boxes on the drawn roof (client, pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-roof.js`, `poc/webgpu-zuerich/js/zuerich-roof-furniture.js`, `tests/poc-zuerich-roof-furniture.test.mjs`

**Interfaces:**
- Consumes: #1661's `isPitchedDrawn`, `drawnRise`, `ridgeAngle` (`zuerich-building-facts.js`) and the gable/hip height functions in `zuerich-roof.js`.
- Produces: `roofSurfaceY(building, ring, eaves) -> (x, z) => number` in `zuerich-roof.js`; in `zuerich-roof-furniture.js`: `FURNITURE_WALL = { base: [0.78, 0.76, 0.72], weather: 0.3 }`, `furnitureBoxes(building, ring, surfaceY) -> Array<{ kind: 0|1, corners: [[x, z], [x, z], [x, z], [x, z]], bottom: number, top: number }>` (corners counter-clockwise seen from above, the dormer's front edge first), `furnitureGeometry(boxes, roofStyle, lib) -> BufferGeometry | null` (null for no boxes).

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-roof-furniture.test.mjs` (fixture: a 10 × 8 m `gable` house, `rs: 'sb3d'`, `rr: 4`, ridge along x; eaves 10):

```js
test('roofSurfaceY_FlatHouse_IsEaves', ...)                    // every point → 10
test('roofSurfaceY_Gable_MatchesWallTopAtRidgeAndEaves', ...)  // centre → 10 + rise, ring edge across the ridge → 10
test('furnitureBoxes_Chimney_StandsOnSlopeWithoutGap', ...)    // bottom = min surfaceY at corners − 0.1; top = surfaceY(centre) + up
test('furnitureBoxes_Dormer_RoofRunsIntoMainRoof', ...)        // surfaceY(back edge centre) ≥ top − 1e-6; front edge is corners[0..1]
test('furnitureBoxes_DormerTallerThanDrawnRoof_DroppedWhenTooShallow', ...)  // up 3.9 on rise 4 near the ridge → no box
test('furnitureBoxes_HouseDrawnFlat_KeepsChimneysDropsDormers', ...)          // roof 'hipped', no rect → kinds [0]
test('furnitureBoxes_ItemOutsideRing_Dropped', ...)
test('furnitureBoxes_NoRf_EmptyList', ...)
test('furnitureGeometry_DormerTopTakesRoofTintWallsTakePlaster', ...)       // fake lib as in the existing roof tests; 5 faces/box, no bottom
```

- [ ] **Step 2: Run to verify failure** — `node --test tests/poc-zuerich-roof-furniture.test.mjs` → FAIL (module not found).

- [ ] **Step 3: Implement** `roofSurfaceY` (reuses the same axis, half-width, rise and height functions `roofOf` uses for gable/hip; `eaves` for drawn-flat), then `furnitureBoxes` and `furnitureGeometry` per the spec's Client section (chimney footprint `w × d` rotated by `a`; dormer front edge at centre + `d/2`·facing, back edge pulled forward until `surfaceY(back) ≥ top`, drop under 0.3 m; outward normals; `roofTint` per vertex: dormer top = `roofStyle.base`/`weather`, everything else `FURNITURE_WALL`).

- [ ] **Step 4: Run to verify pass** — `node --test tests/` green (existing roof tests unchanged).

- [ ] **Step 5: Commit** — `feat(poc): procedural dormers and chimneys on the Zürich roofs (#1904)`

### Task 4: Draw them in the tile layer, debug panel, changelog

**Files:** `poc/webgpu-zuerich/js/zuerich-buildings.js`, `poc/webgpu-zuerich/js/zuerich-building-facts.js`, `tests/poc-zuerich-roof-furniture.test.mjs`, `tests/poc-zuerich-building-facts.test.mjs`, `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:**
- Consumes: `roofSurfaceY`, `furnitureBoxes`, `furnitureGeometry` (Task 3); `roofStyle`, `setRoofTint`, `addTileCell`, `spendHouse` already in `zuerich-buildings.js`.
- Produces: `furnitureLine(building) -> string | null` in `zuerich-building-facts.js`; `buildingLines` appends it when non-null.

- [ ] **Step 1: Write the failing tests.**

```js
test('furnitureLine_TwoDormersOneChimney_GermanCounts', () => {
  assert.equal(furnitureLine({ rs: 'sb3d', rf: [[1,0,0,2,1,1,0],[1,3,0,2,1,1,0],[0,1,1,.6,.6,1,0]] }),
    'Dachaufbauten: 2 Lukarnen, 1 Kamin (swissBUILDINGS3D)');
});
test('furnitureLine_OneDormer_Singular', ...)       // 'Dachaufbauten: 1 Lukarne (swissBUILDINGS3D)'
test('furnitureLine_NoRf_Null', ...)
test('buildingLines_WithRf_EndsWithFurnitureLine', ...)
```

and in `tests/poc-zuerich-roof-furniture.test.mjs` a layer test with the fake lib: a tile with one `rf` house and one plain house → the roof batch has one extra geometry's worth of vertices for the `rf` house, the plain house's roof vertex count equals today's, and `houses[i].roofBase` is the same with and without `rf`.

- [ ] **Step 2: Run to verify failure.**

- [ ] **Step 3: Implement.** In `layerSteps`, after `roofOf`: when `Array.isArray(building.rf) && building.rf.length`, build `furnitureGeometry(furnitureBoxes(building, ring, roofSurfaceY(building, ring, eaves)), style, lib)` and, if non-null, merge it into the house's roof geometry before `setRoofTint`/push — keep the main roof's `roofTint` from `setRoofTint` and the furniture's own `roofTint` (tint the main roof first, then merge the two); compute `roofBase` from the main roof geometry; add the furniture vertices to `spendHouse`. `furnitureLine` + `buildingLines` per the test.

- [ ] **Step 4: Run** — `node --test tests/` and `cd pipeline && python -m pytest -q` green.

- [ ] **Step 5: CHANGELOG.** Under `## [Unreleased]` → `### Added` in `poc/webgpu-zuerich/CHANGELOG.md`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, German with an `- en:` line, e.g. "Die Dächer der Altstadt tragen **Lukarnen** und **Kamine** aus swissBUILDINGS3D, sobald die Dachdaten neu gerechnet sind." / "en: Old-town roofs carry **dormers** and **chimneys** from swissBUILDINGS3D once the roof data is rebuilt."

- [ ] **Step 6: Commit** — `feat(poc): draw dormers and chimneys in the Zürich tiles (#1904)`

### Task 5: Verification

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/` and `cd pipeline && python -m pytest -q` — both green.
- [ ] **Step 2:** Serve the repo (`python3 -m http.server 8000`), open `poc/webgpu-zuerich/` with Playwright in the foreground (never `run_in_background`): the page loads with an empty console, and with an `rf` building injected into the fixture world (or real data if the run happened) the roof mesh contains the boxes and the debug panel shows the `Dachaufbauten` line. Without the data run, confirm the page looks exactly as before (no `rf` in tiles → no change).
