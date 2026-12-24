# Modern Apartment Buildings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In generated worlds a flat-tagged apartment block keeps its flat roof and gets a residential facade, a modern one from 1990 on.

**Architecture:** The pipeline trusts `roof:shape=flat` over the measured ridge and writes three optional building keys (`gy`, `flats`, `farm`). The pure module `facadetiles.js` picks the wall role from them; `game.js` adds one canvas texture, `modernWall`, on the existing `flatFacadeWalls` grid.

**Tech Stack:** Python 3.12 (shapely, rasterio, pytest), vanilla JS ES modules, three.js, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-modern-apartment-buildings-design.md`

## Global Constraints

- Hochrhein and Ehrendingen as regions look exactly as before; never re-record the `tests/world_fingerprint` baselines.
- No new `rr()` / `rnd()` draw, none removed, none moved. `noise()` uses `rr` by default: always pass a local generator.
- Do not touch `data/world_*.json`. Do not write a `modern` key.
- Modern means `gy >= 1990`.
- No new packages. No `.github/workflows/` changes.
- Pipeline agents have no GPU browser: write the Playwright test, do not run it (AGENT-NOTES "No SwiftShader"). The PR's `Tests` workflow runs it.
- Name the test buildings only as the Werdwies estate (2007) or by OSM way id. Do not write that one is a tester's home.

## Review Focus

- A block without `start_date`: house windows (`wall`), no hall cladding, not the modern facade (Task 3).
- `start_date` that is no plain year (`C19`, `before 1900`, `1973..1974`): no crash, no wrong year (Task 2).
- A world built before this change (no new keys): pitched houses lose the farm photo, flat ones draw as before (Task 3).
- A tagged flat roof on a church or tower (`tall_ok_ids`): still flat (Task 1).
- The player's own house in a modern block: keeps its own painted facade (Task 4).

---

### Task 1: A tagged flat roof stays flat

**Files:** `pipeline/building_heights.py`, `pipeline/osm.py`, `pipeline/tests/test_building_heights.py`, `pipeline/tests/test_region.py`

- Modify: `pipeline/building_heights.py`, `pipeline/osm.py`
- Test: `pipeline/tests/test_building_heights.py`, `pipeline/tests/test_region.py`

**Interfaces:**
- Produces: `building_heights.tagged_flat(tags: dict) -> bool`; `building_heights.apply(..., tall_ok_ids=frozenset(), flat_ids=frozenset())`

- [ ] **Step 1: Write the failing tests**

In `test_building_heights.py` (the `tiles` fixture has a pitched surface at (40, 0): eaves 6 m, ridge 3.2 m):

```python
def test_tagged_flat_roof_is_never_promoted(tiles):
    """#2563: the lift housing on the 2007 Werdwies blocks measures 2.1 m; OSM says roof:shape=flat."""
    b = [bld(30, 40, 0, 10, 8, "flat"), bld(31, 40, 0, 10, 8, "flat"), bld(32, 40, 0, 10, 8, "flat")]
    BH.apply(b, FRAME, *tiles, flat_ids={30, 32}, tall_ok_ids={32})
    assert [x["roof"] for x in b] == ["flat", "gable", "flat"]      # 31 has no tag: the measurement decides, as before
    assert b[0]["hsrc"] == "dsm" and b[0]["h"] > b[1]["h"]           # no eaves slope correction on a flat roof


@pytest.mark.parametrize("shape,flat", [("flat", True), (" Flat ", True), ("skillion", False), ("gabled", False), (None, False)])
def test_tagged_flat(shape, flat):
    assert BH.tagged_flat({"roof:shape": shape} if shape else {}) is flat
```

In `test_region.py`:

```python
def test_build_world_passes_the_flat_tagged_roofs(tmp_path, monkeypatch):
    """#2563: the ids tagged exactly roof:shape=flat reach the height measurement. The synthetic extract has no buildings."""
    seen, read = {}, region.osm_read.read
    def with_blocks(*a):
        data = read(*a)
        data.areas += [region.osm_read.Area(900, True, {"building": "apartments", "roof:shape": "flat"}, shapely.box(0, 0, 20, 15)),
                       region.osm_read.Area(901, True, {"building": "apartments", "roof:shape": "skillion"}, shapely.box(60, 0, 80, 15))]
        return data
    monkeypatch.setattr(region.osm_read, "read", with_blocks)
    monkeypatch.setattr(region.terrain, "sample", lambda b, o, s, c, d: flat_terrain(b, o, s, 0.0, c, d))
    monkeypatch.setattr(region.terrain, "swiss_tiles", lambda *a, **k: [])
    no_race(monkeypatch)
    monkeypatch.setattr(region.osm.building_heights, "apply", lambda buildings, *a, **k: seen.update(k, ids={b["id"] for b in buildings}) or {})
    region.build_world(synth_osm.RECT, tmp_path / "out", pbf=synth_osm.write(tmp_path / "s.osm"), cache=tmp_path / "c", dsm=True)
    assert seen["ids"] == {900, 901} and seen["flat_ids"] == {900}
```

- [ ] **Step 2: Run them, expect FAIL** (`unexpected keyword argument 'flat_ids'`, no attribute `tagged_flat`)

Run: `cd pipeline && python -m pytest tests/test_building_heights.py tests/test_region.py -q`

- [ ] **Step 3: Implement**

- `tagged_flat(tags)`: `roof:shape`, stripped and lower-cased, equals `flat`.
- In `apply`, directly after the `hipped` line: when `b["id"] in flat_ids`, `shape = "flat"`. It must come before `b["roof"]` is written, so `lo_pitched` is not used.
- In `osm.build_world`, next to `tall`: build the id set from `data.areas` with `tagged_flat` and pass it as `flat_ids=`.
- Add one sentence on the rule and `#2563` to the module docstring.

- [ ] **Step 4: Run the same command, expect PASS**

- [ ] **Step 5: Commit** `fix(region): a roof tagged flat stays flat under a lift housing (#2563)`

### Task 2: Year, flats and farm keys, new pipeline version

**Files:** `pipeline/world_buildings.py`, `pipeline/region.py`, `pipeline/tests/test_buildings.py`, `pipeline/tests/test_region.py`, `service/README.md`, `docs/11-pipeline-osm.md`

- Modify: `pipeline/world_buildings.py`, `pipeline/region.py`, `service/README.md`, `docs/11-pipeline-osm.md`
- Test: `pipeline/tests/test_buildings.py`, `pipeline/tests/test_region.py`

**Interfaces:**
- Produces: `world_buildings.start_year(tags: dict) -> int | None`; `world_buildings.kind_keys(tags: dict) -> dict`; world file building keys `gy` (int), `flats` (true), `farm` (true), each left out when unknown; `region.PIPELINE_VERSION == "3"`

- [ ] **Step 1: Write the failing tests**

```python
@pytest.mark.parametrize("v,year", [("2007", 2007), ("2007-05-01", 2007), ("1973..1974", 1973), ("~1950", 1950),
                                    ("1960s", 1960), ("C19", None), ("before 1900", None), ("20071", None), ("", None), (None, None)])
def test_start_year(v, year):
    """#2563"""
    assert B.start_year({"start_date": v} if v is not None else {}) == year


def test_kind_keys_only_what_osm_says():
    assert B.kind_keys({"building": "apartments", "start_date": "2007"}) == {"gy": 2007, "flats": True}
    assert B.kind_keys({"building": "residential"}) == {"flats": True}
    assert B.kind_keys({"building": "barn"}) == {"farm": True}
    assert B.kind_keys({"building": "yes"}) == {}


def test_build_writes_the_kind_keys():
    out, _ = B.build([house(1, 0, 10, tags={"building": "apartments", "start_date": "2007"}), house(2, 40, 10)], MAIN, CLIP)
    a, b = sorted(out, key=lambda r: r["id"])
    assert a["gy"] == 2007 and a["flats"] is True and "farm" not in a and "modern" not in a
    assert not {"gy", "flats", "farm"} & set(b)
```

In `test_region.py`, rename `test_pipeline_version_is_2` to `test_pipeline_version_is_3`, expect `"3"`, docstring `#2563: flat-tagged roofs and the gy/flats/farm keys change every world, so every frame gets a new id.` (The version is the requirement that changes here; this is not a test bent to pass.)

- [ ] **Step 2: Run them, expect FAIL**

Run: `cd pipeline && python -m pytest tests/test_buildings.py tests/test_region.py -q`

- [ ] **Step 3: Implement**

- `start_year`: `re.match(r"\s*~?\s*(\d{4})(?!\d)", value)`.
- `FLATS = {"apartments", "residential", "dormitory"}`, `FARM = {"farm", "farmhouse", "barn", "farm_auxiliary", "cowshed", "stable"}`; `kind_keys` returns the keys in the order `gy`, `flats`, `farm`.
- `build()` merges `**kind_keys(t)` into `rec` after `**colours(t)`.
- `PIPELINE_VERSION = "3"`.
- `service/README.md`, "Rebuild gallery worlds after a `PIPELINE_VERSION` bump": most recent bump is now `2` -> `3`, #2563, flat-tagged roofs and residential facades; keep the #1620 mention as the bump before.
- `docs/11-pipeline-osm.md`: version `"3"` since #2563, and one line per new key in the `world.json` description.

- [ ] **Step 4: Run the pipeline and service tests, expect PASS**

Run: `cd pipeline && python -m pytest tests -q`, then from the repo root `cd service && python -m pytest tests -q` (if the service dependencies are not installed, say so in the PR and leave it to CI).

- [ ] **Step 5: Commit** `feat(region): building year, flats and farm keys in generated worlds (#2563)`

### Task 3: Choose the facade from the new keys

**Files:** `facadetiles.js`, `houseplate.js`, `tests/facadetiles.test.mjs`, `tests/houseplate.test.mjs`

- Modify: `facadetiles.js`, `houseplate.js`
- Test: `tests/facadetiles.test.mjs`, `tests/houseplate.test.mjs`

**Interfaces:**
- Consumes: building keys `gy`, `flats`, `farm` from Task 2
- Produces: `MODERN_FROM = 1990`; `markGenerated(buildings: object[]) -> number` (sets `b.generated = true`, returns the count); `flatWallRole(b)` may return `'modernWall'`; `WALL_WINDOWS.modernWall`

- [ ] **Step 1: Write the failing tests**

`tests/facadetiles.test.mjs`:

```js
// #2563: a generated world knows no register ages, so only what OSM calls a farm building is a farm there
test('facadeType_generatedWorld_farmOnlyWhenTagged', () => {
  const [house, farm, flat] = [B({}), B({ farm: true }), B({ roof: 'flat', h: 23 })];
  assert.equal(markGenerated([house, farm, flat]), 3);
  assert.equal(facadeType(house, H), 'house');
  assert.equal(tileFor(house, H), null);          // no photo tile: the canvas wall
  assert.equal(facadeType(farm, H), 'farm');
  assert.equal(facadeType(flat, H), 'block');
  assert.equal(facadeType(B({}), H), 'farm');     // a hand-made region: as before
});

test('flatWallRole_flats_neverAHall', () => {
  const block = (o) => flatWallRole(B({ roof: 'flat', h: 23, flats: true, ...o }));
  assert.equal(block({ gy: 2007 }), 'modernWall');
  assert.equal(block({ gy: 1990 }), 'modernWall');
  assert.equal(block({ gy: 1989 }), 'wall');
  assert.equal(block({}), 'wall');
  assert.equal(block({ gy: 2007, h: 6 }), 'modernWall');
  assert.equal(block({ gy: 2007, palette: 'industrial' }), 'hallBand');
  assert.equal(flatWallRole(B({ roof: 'flat', h: 23, gy: 2007 })), 'hall');   // not residential: as before
});
```

`tests/houseplate.test.mjs`:

```js
test('plateSpot_modernBlock_coversNoWindow (#2563)', () => {
  const b = house({ roof: 'flat', rh: 2.1, h: 23, flats: true, gy: 2007, rect: [0, 0, 27, 12, 0], ring: rect(27, 12) });
  const p = plateSpot(b, [0, 50], flat), wall = drawnWall(b, plateEdge(b.ring, 0, 0, [0, 50]), flat);
  assert.equal(wall.windows, WALL_WINDOWS.modernWall);
  assert.ok(wall.floors >= 7 && wall.sh < 3.5, JSON.stringify([wall.floors, wall.sh]));
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('drawnWall_ownFlatInAModernBlock_keepsTheOwnWall (#2563)', () => {
  const b = house({ roof: 'flat', rh: 0, h: 23, flats: true, gy: 2007, own: { garage: null }, rect: [0, 0, 27, 12, 0], ring: rect(27, 12) });
  assert.equal(drawnWall(b, plateEdge(b.ring, 0, 0, [0, 50]), flat).windows, WALL_WINDOWS.ownWall);
});
```

- [ ] **Step 2: Run them, expect FAIL** (`markGenerated` is not exported)

Run: `node --test tests/facadetiles.test.mjs tests/houseplate.test.mjs`

- [ ] **Step 3: Implement**

- `facadeType`, pitched branch: a `b.generated` building is `b.farm ? 'farm' : 'house'`; the old expression stays for all others.
- `flatWallRole`: after the `industrial` line, `if (b.flats) return b.gy >= MODERN_FROM ? 'modernWall' : 'wall';`.
- `WALL_WINDOWS.modernWall: [[24 / 256, 112 / 256, 14 / 192, 164 / 192], [144 / 256, 232 / 256, 14 / 192, 164 / 192]]` (y from the bottom; Task 4 paints exactly these).
- `houseplate.js` `flatWall`: the `role === 'wall'` branch also takes `'modernWall'`; its `windows` are `WALL_WINDOWS[b.own ? 'ownWall' : role]`.
- Update the comments above `facadeType` and `flatWallRole` with `#2563`.

- [ ] **Step 4: Run `node --test tests/*.test.mjs`, expect PASS**

- [ ] **Step 5: Commit** `feat(world): residential blocks get storeys of windows, not hall cladding (#2563)`

### Task 4: Draw the modern wall

**Files:** `game.js`, `tests/test_generated_facades.py`

- Modify: `game.js`
- Test: `tests/test_generated_facades.py`

**Interfaces:**
- Consumes: `markGenerated`, `flatWallRole` -> `'modernWall'`, `WALL_WINDOWS.modernWall` from Task 3; the existing `flatFacadeWalls(b, base, wallH, c, roofC, wallRole)`, `makeTex`, `noise(g, w, h, base, amt, n, r)`, `GEN`
- Produces: mesh role `modernWall`, texture `TEX.modernWall`

- [ ] **Step 1: Write the browser test** `tests/test_generated_facades.py`

```python
"""#2563: residential blocks and houses in a generated world. Slow (Playwright): run in the foreground, GPU browser only.
Reuses the generated-world fixture of test_world.py (the Ehrendingen data) with the keys the pipeline writes since #2563."""
import json

from playwright.sync_api import sync_playwright

from test_analytics import boot
from test_world import make_world, needs_ehr

WID = "ccddeeff2563"
READY = "() => window.__mm && window.__mm.sim"


def two_blocks(root):
    """The two largest flat village buildings become 23 m residential blocks: one from 2007, one of unknown age."""
    path = make_world(root, WID) / "world.json"
    world = json.loads(path.read_text("utf-8"))
    flat = [b for b in world["buildings"] if b["roof"] == "flat" and b["palette"] != "industrial" and not b.get("fc") and not b.get("use")]
    new, old = sorted(flat, key=lambda b: -b["rect"][2] * b["rect"][3])[:2]
    for b in (new, old):
        b.update(h=23.0, rh=2.1, hsrc="dsm", flats=True)
    new["gy"] = 2007
    path.write_text(json.dumps(world), "utf-8")
    return new["id"], old["id"]


@needs_ehr
def test_generated_blocks_have_storeys_and_no_farm_photo(server, world_host):
    url, root = world_host
    new, old = two_blocks(root)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}")
        page.wait_for_function(READY, timeout=240000)
        layouts = [page.evaluate("(id) => window.__mm.facadeLayout(id)", i) for i in (new, old)]
        roles = page.evaluate("() => window.__mm.roles()")
        maps = page.evaluate("() => window.__mm.roleMaps('modernWall')")
        facades = page.evaluate("() => window.__mm.facadeTypes()")
        b.close()
    assert not errors
    for layout in layouts:                          # hall cladding records no layout
        assert layout and max(e["floors"] for e in layout) >= 7
    assert "modernWall" in roles and maps == {"original": True, "smooth": True}
    assert facades["photo"] == 0 and "farm" not in facades["byType"] and facades["byType"]["house"] > 0
```

- [ ] **Step 2: Implement in `game.js`**

- Import `markGenerated`. Call `if (L && GEN) markGenerated(L.buildings);` in the world build block, next to the `hideOutsideVillage` line, before the building loop.
- `osmBuildingDraw`, flat branch: `role === 'wall' || role === 'modernWall'` goes to `flatFacadeWalls(..., b.own ? 'ownWall' : role)`.
- `TEX.modernWall = makeTex(256, 192, ...)` next to `TEX.plaster`, speckle from a local LCG with seed 2563 (copy the `ownTextures` one: `(a, b) => ...`) passed as `noise`'s last argument. Canvas y runs down, so `WALL_WINDOWS.modernWall` is y 28 to 178:
  - render: `noise(g, w, h, '#e6e4de', 6, 300, lr)`
  - for `wx` of 24 and 144: frame `#2f3338` at (wx, 28, 88, 150); glass `#5f7488` in two panes (wx + 5, 33, 37, 140) and (wx + 46, 33, 37, 140); a sky reflection `rgba(200,220,235,.28)` over the top 44 px of both panes
  - glass balustrade: `rgba(190,205,212,.55)` over (wx, 118, 88, 60), its rail `#2f3338` at (wx, 116, 88, 3)
  - storey joint: `rgba(0,0,0,.18)` at (0, 188, 256, 4)
- Original: add `modernWall: TEX.modernWall` to the role map. Smooth: before the `flat` table, return a `MeshStandardMaterial` with `map: TEX.modernWall, vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0`, as the `own` roles do, so the windows stay.
- Do not add the role to `AO_ROLES` in `ao.js`: Smooth multiplies vertex colours here and has real shadows, the reason `ownWall` is not in it either.

- [ ] **Step 3: Check what runs without a browser**

Run: `node --check game.js && node --test tests/*.test.mjs && python -m pytest --collect-only -q tests/test_generated_facades.py`
Expected: no syntax error, all node tests pass, 1 test collected.

- [ ] **Step 4: Commit** `feat(world): modern facade for apartment blocks from 1990 on (#2563)`

After the push, the PR's `Tests` run is the evidence for `test_generated_facades.py`, `test_my_house.py`, `test_house_facades.py`, `test_facade_tiles.py` and the world fingerprint. A red one is fixed in the code, never in a baseline.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- Modify: `CHANGELOG.md`

- [ ] **Step 1: Add the entry** on top of `[Unreleased]` -> `### Fixed` (create the heading if it is missing), time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` **Wohnblöcke** in selbst gebauten Welten sehen jetzt richtig aus: Ein **Flachdach** bleibt flach, auch mit Liftaufbau, Blöcke ab 1990 haben eine **moderne Fassade**, und normale Häuser tragen nicht mehr die alte Bauernhaus-Fassade aus Sisseln. Für die Dächer und Blöcke musst Du die Welt neu bauen.
  - en: **Apartment blocks** in worlds you build yourself now look right: a **flat roof** stays flat even with a lift housing on it, blocks from 1990 on have a **modern facade**, and ordinary houses no longer wear the old Sisseln farmhouse facade. For the roofs and blocks you need to build the world again.
```

- [ ] **Step 2: Run `node --test tests/*.test.mjs`** (a test may parse the changelog), expect PASS

- [ ] **Step 3: Commit** `docs(changelog): apartment blocks in generated worlds (#2563)`

## After the merge (maintainer, not the agent)

1. Redeploy the `rhyflitzer-api` and `rhyflitzer-worker` images.
2. Re-queue the pinned gallery worlds (`service/README.md`, version bump section).
3. Rebuild the 8064 world and look at the Werdwies blocks.
