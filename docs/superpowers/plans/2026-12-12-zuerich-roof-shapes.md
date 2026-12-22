# Zürich roof shapes from swissBUILDINGS3D Implementation Plan

> **Superseded 2026-12-22** by `docs/superpowers/specs/2026-12-22-zuerich-roof-shapes-design.md` (level eaves, straight-skeleton roofs baked into the tiles, mansard). Kept for history; do not implement from this file.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw Zürich houses with their real roof shape (gable / hipped / flat, ridge direction, ridge rise) from swissBUILDINGS3D 3.0, joined to the OSM buildings in the pipeline, with a hip-roof builder next to the gable one.

**Architecture:** A new pipeline module `pipeline/roof_shapes.py` streams the swissBUILDINGS3D CityGML tiles, classifies each building's roof from its LoD2 roof faces, joins to OSM footprints by overlap and writes a committed sidecar `pipeline/roof_shapes_zuerich.json`; its `apply` subcommand patches `world.json` (`roof`, `ra`, `rr`, `rs`). The client reads those keys through `zuerich-building-facts.js`, builds gable or hip roofs in `zuerich-roof.js` and picks the colour family from the drawn shape.

**Tech Stack:** Python 3 (shapely, lxml, numpy, requests — all already in `pipeline/requirements.txt` or the ch-landmarks deps), pytest; vanilla ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-roof-shapes-design.md`

## Global Constraints

- New building keys: `ra` (ridge angle, game coords, `atan2(dz, dx)` like `rect[4]`, radians, 4 decimals), `rr` (ridge rise, m, 1 decimal), `rs` (`"sb3d"`); `roof` overwritten with `gable` | `hipped` | `flat`. `rect`, `h`, `rh` never touched.
- Game coordinates: `x = E − frame.e0`, `z = frame.n0 − N` (`pipeline/building_heights.py:102`).
- Flat: ≥ 70 % of roof area tilts < 10°. Pitched face: tilt ≥ 10°. Gable: two opposite azimuth bins ≥ 80 % of pitched area. Hipped: all four bins ≥ 8 %. Else gable on the dominant pair.
- `rr` clamped to [1.0, 8.0] m. Join accepted at overlap ≥ 50 % of the OSM footprint.
- A building without a match keeps every key exactly as today; `apply` is idempotent and leaves the rest of `world.json` byte-identical.
- Nothing in this plan may need more than 2 GB on agent-dev; the real tile parse is an operator step on agent-jobs, not CI.
- Do not modify existing tests; existing exports of `zuerich-roof.js` (`ridgeAxis`, `acrossRidge`, `ringHalfWidth`, `roofHeight`, `wallTopProfile`, `splitTriangle`, `gableRoof`) keep their current signatures and behaviour.
- No new npm/pip packages.

## Review Focus

- A ring whose long side along the ridge is shorter than its width (`hl ≤ hw`, e.g. ridge across a square-ish house): the hip must degenerate to a pyramid, never go negative or leave the ring. Test in Task 4.
- A concave (L-shaped) Altstadt ring under a hip: every roof vertex stays inside the ring and on the walls' top profile. Test in Task 4.
- An OSM building that two swissBUILDINGS3D objects cover half each (overlap 49 % / 49 %): no match, keeps today's roof. Test in Task 2.
- Running `apply` twice gives the same file; a building that becomes `flat` loses `ra`/`rr`. Test in Task 2.
- A `hipped` building without a valid `rect` (old data): drawn flat and coloured FLAT, never clay. Test in Task 5.

---

### Task 1: Roof classification from LoD2 faces (pipeline, pure)

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`

**Interfaces:**
- Produces: `RoofFace = namedtuple("RoofFace", "area nx ny nz zmin zmax")` (LV95, unit normal pointing up, `ny` = north); `classify(faces: list[RoofFace]) -> tuple[str, float | None, float | None]` returning `(shape, ridge_azimuth_lv95, rise)`; `ridge_azimuth_lv95` is the ridge direction as `atan2(dN, dE)` in radians, `None` for flat; `to_game_angle(azimuth_lv95: float) -> float` = `round(-azimuth_lv95, 4)` normalised to (−π, π] (z = −N flips the sign).

- [ ] **Step 1: Write the failing tests**

```python
import math
import roof_shapes as RS

def face(area, tilt_deg, downslope_deg, zmin, zmax):
    """downslope_deg: compass-free angle atan2(dN, dE) of the downhill direction."""
    t, a = math.radians(tilt_deg), math.radians(downslope_deg)
    return RS.RoofFace(area, math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t), zmin, zmax)

def test_classify_flat_roof_when_most_area_is_level():
    shape, ridge, rise = RS.classify([face(80, 2, 0, 10, 10.2), face(20, 30, 90, 10, 12)])
    assert (shape, ridge, rise) == ("flat", None, None)

def test_classify_gable_ridge_runs_perpendicular_to_the_slopes():
    shape, ridge, rise = RS.classify([face(50, 40, 90, 10, 14), face(50, 40, -90, 10, 14)])
    assert shape == "gable" and abs(math.sin(ridge)) < 1e-6 and rise == 4.0   # slopes north/south -> ridge east-west

def test_classify_hipped_when_all_four_sides_slope():
    faces = [face(40, 35, 0, 10, 13), face(40, 35, 180, 10, 13), face(10, 35, 90, 10, 13), face(10, 35, -90, 10, 13)]
    shape, ridge, rise = RS.classify(faces)
    assert shape == "hipped" and abs(math.cos(ridge)) < 1e-6   # larger pair slopes east/west -> ridge north-south

def test_classify_irregular_pitched_roof_falls_back_to_gable_on_the_dominant_pair():
    faces = [face(60, 35, 0, 10, 13), face(25, 35, 180, 10, 13), face(15, 35, 90, 10, 13)]
    assert RS.classify(faces)[0] == "gable"

def test_classify_rise_is_clamped():
    assert RS.classify([face(50, 60, 0, 10, 30), face(50, 60, 180, 10, 30)])[2] == 8.0
    assert RS.classify([face(50, 12, 0, 10, 10.3), face(50, 12, 180, 10, 10.3)])[2] == 1.0

def test_to_game_angle_flips_north():
    assert RS.to_game_angle(math.pi / 2) == round(-math.pi / 2, 4)
```

- [ ] **Step 2: Run to verify failure**

Run: `cd pipeline && python -m pytest tests/test_roof_shapes.py -q`
Expected: FAIL, `ModuleNotFoundError: roof_shapes`.

- [ ] **Step 3: Implement `RoofFace`, `classify`, `to_game_angle` in `pipeline/roof_shapes.py`**

Module docstring cites #1661 and the spec. Constants: `FLAT_TILT = 10`, `FLAT_SHARE = 0.7`, `GABLE_SHARE = 0.8`, `HIP_MIN = 0.08`, `RISE = (1.0, 8.0)`. Dominant axis: area-weighted mean of the doubled downslope angle (axial mean), then each pitched face goes to one of four 90° bins centred on axis, axis+90°, axis+180°, axis+270°. Ridge azimuth = dominant pair's axis + 90° (gable) or larger opposite pair's axis + 90° (hipped). Rise = `max(zmax)` − area-weighted median of pitched `zmin`, clamped, rounded to 1 decimal.

- [ ] **Step 4: Run to verify pass**

Run: `cd pipeline && python -m pytest tests/test_roof_shapes.py -q` — Expected: 6 passed.

- [ ] **Step 5: Commit** — `feat(pipeline): classify roof shape from swissBUILDINGS3D faces (#1661)`

### Task 2: Join to OSM footprints, sidecar and `apply`

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`

**Interfaces:**
- Consumes: `classify`, `to_game_angle` (Task 1).
- Produces: `Sb3dRoof = namedtuple("Sb3dRoof", "footprint shape ridge rise")` (footprint: shapely Polygon in LV95); `join(buildings: list[dict], roofs: list[Sb3dRoof], e0: float, n0: float) -> dict[str, list]` mapping OSM id (str) → `[shape, ra | None, rr | None]`; `apply_roofs(world: dict, roofs: dict[str, list]) -> Counter` (mutates, returns counts `gable`/`hipped`/`flat`/`flat_to_pitched`); CLI `python roof_shapes.py apply --world W --roofs R`.

- [ ] **Step 1: Write the failing tests**

```python
import json, shapely
from collections import Counter

def sq(e, n, w=10, d=10):
    return shapely.box(e, n, e + w, n + d)

def osm(i, x0, z0, w=10, d=10, roof="flat"):
    ring = [[x0, z0], [x0 + w, z0], [x0 + w, z0 - d], [x0, z0 - d]]   # z = n0 - N
    return {"id": i, "h": 9.0, "roof": roof, "rect": [x0 + w / 2, z0 - d / 2, w, d, 0.0], "ring": ring}

def test_join_matches_by_largest_overlap_and_converts_angle():
    b = osm(1, 0, 0)                        # E 1000..1010, N 2000..2010 with e0=1000, n0=2000
    roofs = [RS.Sb3dRoof(sq(1000, 2000), "gable", 0.0, 4.2)]
    assert RS.join([b], roofs, 1000, 2000) == {"1": ["gable", 0.0, 4.2]}

def test_join_rejects_overlap_under_half_of_the_osm_footprint():
    b = osm(1, 0, 0)
    roofs = [RS.Sb3dRoof(sq(1000, 2000, w=4.9), "gable", 0.0, 4.0), RS.Sb3dRoof(sq(1005.1, 2000, w=4.9), "hipped", 0.0, 4.0)]
    assert RS.join([b], roofs, 1000, 2000) == {}

def test_join_flat_has_no_angle_or_rise():
    assert RS.join([osm(2, 0, 0)], [RS.Sb3dRoof(sq(1000, 2000), "flat", None, None)], 1000, 2000) == {"2": ["flat", None, None]}

def test_apply_roofs_sets_keys_and_is_idempotent():
    world = {"buildings": [osm(1, 0, 0), {**osm(2, 20, 0, roof="gable"), "ra": 1.0, "rr": 3.0, "rs": "sb3d"}, osm(3, 40, 0)], "x": [1]}
    roofs = {"1": ["hipped", 0.5, 3.5], "2": ["flat", None, None]}
    counts = RS.apply_roofs(world, roofs)
    once = json.dumps(world)
    RS.apply_roofs(world, roofs)
    assert json.dumps(world) == once
    b1, b2, b3 = world["buildings"]
    assert (b1["roof"], b1["ra"], b1["rr"], b1["rs"]) == ("hipped", 0.5, 3.5, "sb3d")
    assert b2["roof"] == "flat" and "ra" not in b2 and "rr" not in b2 and b2["rs"] == "sb3d"
    assert b3 == osm(3, 40, 0) and world["x"] == [1]
    assert counts["flat_to_pitched"] == 1 and counts["hipped"] == 1 and counts["flat"] == 1
```

- [ ] **Step 2: Run to verify failure** — `cd pipeline && python -m pytest tests/test_roof_shapes.py -q`, Expected: FAIL on `join`/`apply_roofs` missing.

- [ ] **Step 3: Implement `Sb3dRoof`, `join`, `apply_roofs` and the `apply` CLI**

`join`: OSM ring → LV95 polygon (`(x + e0, n0 - z)`), `STRtree` over sb3d footprints, largest intersection area, accept at ≥ 0.5 × OSM area; `ra = to_game_angle(ridge)` when not `None`. `apply` CLI reads the sidecar's `roofs`, writes the world back with the same `json.dumps` settings the world file uses today (read `cap_ridges.py` `main` and copy its write call) and prints the counter.

- [ ] **Step 4: Run to verify pass** — 10 passed.

- [ ] **Step 5: Commit** — `feat(pipeline): join swissBUILDINGS3D roofs to OSM buildings and apply them (#1661)`

### Task 3: Streaming CityGML read, STAC tiles and the `build` command

**Files:** `pipeline/roof_shapes.py`, `pipeline/tests/test_roof_shapes.py`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: `RoofFace`, `classify`, `Sb3dRoof`, `join` (Tasks 1–2).
- Produces: `read_citygml(path) -> Iterator[Sb3dRoof]`; `stac_items(bbox_lv95) -> list[dict]` (tiled CityGML items, newest per tile, with `href`, `sha256`, `id`, `datetime`); CLI `python roof_shapes.py build --world W --cache DIR --out pipeline/roof_shapes_zuerich.json` (frame bbox from the world's building rings + `meta.json` origin the same way `building_heights.apply` gets `frame.e0/n0` — read `osm.py:141-146` and reuse that path).

- [ ] **Step 1: Write the failing test** with a minimal inline CityGML string (two `bldg:Building`, one with `bldg:boundedBy/bldg:RoofSurface` gable faces + `bldg:GroundSurface`, one with only untyped `gml:Polygon`s forming a flat box) written to `tmp_path`:

```python
def test_read_citygml_yields_one_roof_per_building(tmp_path):
    p = tmp_path / "t.gml"; p.write_text(GML)          # GML: module-level fixture string in the test file
    roofs = list(RS.read_citygml(p))
    assert [r.shape for r in roofs] == ["gable", "flat"]
    assert roofs[0].footprint.area == pytest.approx(100, rel=0.01)
```

- [ ] **Step 2: Run to verify failure.**

- [ ] **Step 3: Implement `read_citygml` and `stac_items`.** `lxml.etree.iterparse(..., events=("end",), huge_tree=True)` on `cityObjectMember`, `el.clear()` + delete previous siblings (as `fetch_landmarks.py:252-266`); expand anonymous collection objects into parts (as `_units`, `fetch_landmarks.py:225-234`). Roof faces from `RoofSurface` polygons; without any semantic surface, polygons with `nz > cos 80°` whose centroid z is in the upper half of the object's z range. Normal and area via Newell's method. Footprint: union of `GroundSurface` polygons, else 2D union of the roof faces. Zip members read straight from the downloaded zip. `stac_items`: copy the STAC query and SHA-256 check of `fetch_landmarks.py:101-197` (bbox to WGS84 with pyproj, `geoadmin:variant: tiled`, `application/x.gml+zip`, newest per tile). The sidecar's `source` block lists `collection` and per item `id`, `datetime`, `sha256`. No network in tests.

- [ ] **Step 4: Run to verify pass** — 11 passed; also `cd pipeline && python -m pytest -q` (full suite) green.

- [ ] **Step 5: Document the data run in `poc/webgpu-zuerich/README.md`** (new "Roof shapes (#1661)" section): the `build` command run on agent-jobs as a transient user service (`systemd-run --user --collect --unit=roofshapes -p MemoryMax=8G -p MemorySwapMax=0 …`, ssh session kept open, see `.claude/skills/ch-landmarks/SKILL.md` "Hintergrundlauf"), commit the sidecar, then `apply` on `world.json`, then `tools/tile-world.mjs`, commit `data/tiles/` and `data/far.json`; plus the swisstopo credit line already in `CREDITS.md` covers it.

- [ ] **Step 6: Commit** — `feat(pipeline): read swissBUILDINGS3D tiles into a roof-shape sidecar (#1661)`

### Task 4: Hip roof builder and generic cut lines

**Files:** `poc/webgpu-zuerich/js/zuerich-roof.js`, `tests/poc-zuerich-roof-hip.test.mjs`

**Interfaces:**
- Produces (all pure, in `zuerich-roof.js`):
  - `ridgeAxis(rect, angle = rect[4])` (existing callers unchanged).
  - `splitByLine(triangle, line)` with `line = { px, pz, nx, nz }` (points with `(x-px)*nx + (z-pz)*nz` ≥ 0 on one side); `splitTriangle(triangle, axis)` keeps its behaviour by delegating.
  - `hipShape(ring, rect, eaves, rise, angle) -> { axis, lines, heightAt(x, z) }` — `hl`/`hw` = max |u| / |v| of the ring; `heightAt = eaves + rise * max(0, min(hw - |v|, hl - |u|)) / hw`; `lines` = `v = 0`, `u = 0` and the four `s_u·u − s_v·v = hl − hw`.
  - `gableShape(ring, rect, eaves, rise, angle)` → same shape object (one line, `roofHeight`).
  - `shapedRoof(ring, faces, shape) -> triangles` (split every face by every line, lift with `heightAt`, upward winding like `gableRoof`).
  - `shapedWallTop(from, to, shape) -> [{x, z, y}]` (both ends plus a vertex at every line crossing, sorted along the edge).

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-roof-hip.test.mjs`:

```js
const RECT = [0, 0, 20, 10, 0];                      // long along x
const RING = [[-10, -5], [10, -5], [10, 5], [-10, 5]];
const FACES = [[0, 1, 2], [0, 2, 3]];

test('hipShape_rectangle_ridgeAtCentreAndEavesAllRound', () => {
  const s = hipShape(RING, RECT, 6, 3, 0);
  near(s.heightAt(0, 0), 9); near(s.heightAt(5, 0), 9); near(s.heightAt(10, 0), 6); near(s.heightAt(0, 5), 6);
  near(s.heightAt(7.5, 0), 7.5);                     // on the hip slope, same pitch as the sides
});
test('hipShape_squareRidgeAcross_degeneratesToPyramid', () => {
  const s = hipShape(RING, RECT, 6, 3, Math.PI / 2);  // ridge across the long side: hl = 5 < hw = 10
  near(s.heightAt(0, 0), 6 + 3 * 5 / 10); for (const [x, z] of RING) near(s.heightAt(x, z), 6);
});
test('shapedRoof_hip_everyVertexInsideRingAndOnHeightField', () => { /* RING and an L ring
  [[0,0],[12,0],[12,6],[6,6],[6,12],[0,12]] with its rect; every lifted vertex: insideOrOn(ring) and y === heightAt(x,z) */ });
test('shapedRoof_hip_trianglesArePlanarCells', () => { /* each triangle's centroid height equals heightAt(centroid) within 1e-6 */ });
test('shapedWallTop_hip_addsVertexAtEveryLineCrossing', () => {
  const s = hipShape(RING, RECT, 6, 3, 0);
  const top = shapedWallTop([-10, 5], [10, 5], s);   // long wall: only u = 0 crosses inside (hip lines meet it at u = 0 and the ends); crossings deduplicated
  assert.equal(top.length, 3); top.forEach((p) => near(p.y, 6));
  const lRing = [[0, 0], [12, 0], [12, 6], [6, 6], [6, 12], [0, 12]];
  const l = hipShape(lRing, [6, 6, 12, 12, 0], 6, 3, 0);
  const inner = shapedWallTop([12, 6], [6, 6], l);   // inner wall of the L under the roof: follows the height field
  inner.forEach((p) => near(p.y, l.heightAt(p.x, p.z)));
});
test('gableShape_matchesGableRoof', () => { /* shapedRoof(RING, FACES, gableShape(RING, RECT, 6, ridgeRise(10), 0)) equals gableRoof(RING, RECT, 6, FACES).triangles */ });
```

Fill the three commented bodies with the assertions their names and comments state (reuse the `near`/`insideOrOn` helpers pattern from `tests/poc-zuerich-roof.test.mjs`).

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-hip.test.mjs` — Expected: FAIL, missing exports.

- [ ] **Step 3: Implement the interfaces above in `zuerich-roof.js`.** Keep the header comment, add `#1661` notes. Existing functions unchanged in behaviour.

- [ ] **Step 4: Run** `node --test tests/poc-zuerich-roof-hip.test.mjs tests/poc-zuerich-roof.test.mjs` — all pass.

- [ ] **Step 5: Commit** — `feat(poc): hip roof builder for Zürich houses (#1661)`

### Task 5: Draw sb3d roofs — facts, buildings, tiles, colours, panel

**Files:** `poc/webgpu-zuerich/js/zuerich-building-facts.js`, `poc/webgpu-zuerich/js/zuerich-buildings.js`, `poc/webgpu-zuerich/js/zuerich-tile-cut.js`, `poc/webgpu-zuerich/js/zuerich-roof-colours.js`, `tests/poc-zuerich-roof-shapes.test.mjs`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `hipShape`, `gableShape`, `shapedRoof`, `shapedWallTop` (Task 4); building keys `roof`, `ra`, `rr`, `rs` (Task 2).
- Produces (in `zuerich-building-facts.js`): `isHipDrawn(b)`, `isPitchedDrawn(b)`, `drawnRise(b)` (`rr` when `rs === 'sb3d'` and finite, else `ridgeRise(rect[3])`), `ridgeAngle(b)` (`ra` when finite, else `rect[4]`). `isGableDrawn` unchanged.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-roof-shapes.test.mjs`:

```js
const rect = [0, 0, 20, 10, 0.3];
test('drawnRise_sb3d_usesMeasuredRise', () => { assert.equal(drawnRise({ roof: 'gable', rect, rr: 5.5, rs: 'sb3d' }), 5.5); });
test('drawnRise_osm_keepsPitchRule', () => { assert.equal(drawnRise({ roof: 'gable', rect, rr: 5.5 }), ridgeRise(10)); });
test('ridgeAngle_prefersRa', () => { assert.equal(ridgeAngle({ rect, ra: 1.2 }), 1.2); assert.equal(ridgeAngle({ rect }), 0.3); });
test('isPitchedDrawn_hipWithoutRect_isFlat', () => {
  assert.equal(isPitchedDrawn({ roof: 'hipped' }), false); assert.equal(isPitchedDrawn({ roof: 'hipped', rect }), true);
});
test('roofStyle_hipWithoutRect_neverClay', () => {
  for (let id = 1; id < 400; id++) assert.notEqual(roofStyle({ id, roof: 'hipped' }, { year: 1850 }).kind, 'clay');
});
test('roofStyle_drawnHip_takesPitchedPalette', () => {
  const kinds = new Set(); for (let id = 1; id < 400; id++) kinds.add(roofStyle({ id, roof: 'hipped', rect }, { year: 1850 }).kind);
  assert.ok(kinds.has('clay'));
});
```

Plus a `zuerich-tile-cut.js` case: the far box top of a sb3d gable with `rr: 6` is `ground + drawnHeight + 6` (read how `tests/poc-zuerich-tile-cut.test.mjs` builds a world and call `cutWorld` the same way).

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-shapes.test.mjs` — FAIL.

- [ ] **Step 3: Implement.**
  - `zuerich-building-facts.js`: the four functions; the panel's roof line says "Walmdach" for a drawn hip and appends ` (swissBUILDINGS3D)` when `rs === 'sb3d'`; the rise it prints uses `drawnRise`.
  - `zuerich-buildings.js` `roofOf` (`:153-162`): drawn hip → `hipShape(ring, rect, eaves, drawnRise(b), ridgeAngle(b))`, drawn gable → `gableShape(...)`; geometry from `shapedRoof`, `topOf` from `shapedWallTop`; flat path unchanged.
  - `zuerich-tile-cut.js:172`: `const rise = isPitchedDrawn(building) ? drawnRise(building) : 0;`.
  - `zuerich-roof-colours.js:94`: `isPitched` = `isPitchedDrawn` (import from facts); update the comment.
- [ ] **Step 4: Run** the new test file and the whole node suite: `node --test tests/` — all pass (the existing roof-colour, building-facts and tile-cut tests unchanged and green).

- [ ] **Step 5: CHANGELOG** under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: "Zürich PoC: Altstadt houses get their **real roof shape** from swissBUILDINGS3D — **gable** or **hipped** roofs with the ridge where it really runs, and no clay colour on a roof drawn flat."

- [ ] **Step 6: Commit** — `feat(poc): draw Zürich roofs from swissBUILDINGS3D shapes (#1661)`

### Task 6: Verification

**Files:** none (verification only)

- [ ] **Step 1:** `cd pipeline && python -m pytest -q` — green.
- [ ] **Step 2:** `node --test tests/` — green.
- [ ] **Step 3:** Push the branch first, then a foreground Playwright load of `http://localhost:8000/poc/webgpu-zuerich/` (`python3 -m http.server 8000` from the repo root): empty console, `__poc.state()` reports buildings built. The committed tiles carry no `rs` yet (the data run is the operator step in the README), so the page must look exactly as before — that is the check that unmatched houses are unchanged.
- [ ] **Step 4:** State in the PR body that the data run (`roof_shapes.py build` on agent-jobs, then `apply` + `tile-world.mjs`) is still to do.
