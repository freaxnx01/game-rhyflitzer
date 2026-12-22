# Zürich PoC: OSM surfaces for roads and paved areas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A sidecar that reads the OSM `surface` tag and gives every Zürich tile road a material id (`sf`) and the bake a list of surfaced areas.

**Architecture:** `pipeline/surface_osm.py` in the house sidecar pattern (`pipeline/crossings_osm.py`): a pure core tested on plain dicts, a thin pyosmium reader, a CLI that writes `surfaces.json` and patches the tile JSONs in place by `origId`. Nothing on the page changes yet.

**Tech Stack:** Python 3 (pyosmium, pyproj: both in `pipeline/requirements.txt`), pytest; one node data test.

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-aerial-ground-roofs-design.md` (section A)

## Global Constraints

- Material ids (verbatim): `0 asphalt` (asphalt, paved, chipseal); `1 sett` (sett, cobblestone, unhewn_cobblestone); `2 paving` (paving_stones, concrete, concrete:plates, concrete:lanes, stone); `3 gravel` (fine_gravel, gravel, compacted, pebblestone); `4 grass` (grass, grass_paver); `5 soil` (ground, dirt, earth, unpaved, mud, sand, woodchips). Any other value: no id.
- `sf` is written on a tile road **only when it is 1-5**; absent means asphalt. A road that already has `sf` and whose way has none now loses it (the run is idempotent).
- Tile roads are matched by `origId` (`poc/webgpu-zuerich/js/zuerich-tile-cut.js:154`), compared as strings.
- Areas: closed ways with `surface` and one of `highway=pedestrian`, `place=square`, `amenity=parking`, `leisure=pitch`, `leisure=playground`, or any `landuse`; ring in world metres rounded to 0.1, at least 20 m2. Multipolygon relations are skipped.
- World coordinates through `stations_osm.to_world`, as `crossings_osm.py:20` does.
- Tile JSONs are rewritten with `json.dumps(obj, ensure_ascii=False, separators=(",", ":"))`.
- No new dependency. The real run needs the regional cut and happens after the merge (below), not in the PR.

## Review Focus

- A way with `surface=wood` or no `surface`: no `sf`, an existing `sf` is removed. Test in Task 2.
- `origId` is a number in some tiles and a string in others: both match. Test in Task 2.
- An open way with `highway=pedestrian` and `surface=sett` is a road, not an area. Test in Task 1.

---

### Task 1: Pure core

**Files:** `pipeline/surface_osm.py`, `pipeline/tests/test_surface_osm.py`

**Interfaces:**
- Produces: `MATERIALS = ("asphalt", "sett", "paving", "gravel", "grass", "soil")`; `material_id(surface: str | None) -> int | None`; `surface_records(ways: list[dict]) -> dict` with `{"ways": {str(id): int}, "areas": [{"sf": int, "ring": [[x, z], ...]}]}`. A way dict is `{"id", "pts": [(x, z), ...], "closed": bool, "tags": {}}`.

- [ ] **Step 1: Write the failing tests**

```python
import pytest
import surface_osm as S

def way(osm_id, pts, closed=False, **tags):
    return {"id": osm_id, "pts": pts, "closed": closed, "tags": tags}

SQUARE = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]

@pytest.mark.parametrize("surface,expected", [("asphalt", 0), ("paved", 0), ("sett", 1), ("cobblestone", 1),
    ("paving_stones", 2), ("concrete:plates", 2), ("fine_gravel", 3), ("compacted", 3), ("grass", 4), ("ground", 5),
    ("wood", None), ("metal", None), (None, None), ("", None)])
def test_materialId_osmValue_mapsToTheSpecTable(surface, expected):
    assert S.material_id(surface) == expected

def test_surfaceRecords_highwayWay_goesToWays():
    out = S.surface_records([way(7, [(0, 0), (5, 0)], highway="residential", surface="sett")])
    assert out == {"ways": {"7": 1}, "areas": []}

def test_surfaceRecords_closedSquare_isAnArea_ringRounded():
    out = S.surface_records([way(8, [(0.04, 0), (10, 0), (10, 10), (0, 10), (0.04, 0)], closed=True, place="square", surface="sett")])
    assert out["areas"] == [{"sf": 1, "ring": [[0.0, 0], [10, 0], [10, 10], [0, 10]]}]

def test_surfaceRecords_closedPedestrianHighway_isBothWayAndArea():
    out = S.surface_records([way(9, SQUARE, closed=True, highway="pedestrian", surface="paving_stones")])
    assert out["ways"] == {"9": 2} and len(out["areas"]) == 1

def test_surfaceRecords_openPedestrianWay_isNoArea():
    assert S.surface_records([way(9, SQUARE[:4], highway="pedestrian", surface="sett")])["areas"] == []

def test_surfaceRecords_tinyOrUnmappedArea_dropped():
    small = [(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)]                      # 16 m2
    out = S.surface_records([way(1, small, closed=True, amenity="parking", surface="asphalt"),
                             way(2, SQUARE, closed=True, amenity="parking", surface="wood"),
                             way(3, SQUARE, closed=True, building="yes", surface="concrete")])
    assert out["areas"] == []
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_surface_osm.py -v` — expected FAIL (module missing).
- [ ] **Step 3: Implement** `material_id` from one dict built from the table; `surface_records`: a way with a `highway` tag and an id goes to `ways`; a `closed` way with an id whose tags match the area rule and whose shoelace area is at least 20 goes to `areas` (ring without the closing point, rounded to 0.1).
- [ ] **Step 4: Run** the same command — expected PASS.
- [ ] **Step 5: Commit** `feat(pipeline): OSM surface tags as material ids (#2442)`

### Task 2: Reader, tile patch and CLI

**Files:** `pipeline/surface_osm.py`, `pipeline/tests/test_surface_osm.py`

**Interfaces:**
- Consumes: Task 1.
- Produces: `read_ways(pbf: Path, meta: dict) -> list[dict]` (pyosmium, `KeyFilter("surface")`, `with_locations()`, a way with an invalid node location is skipped, `closed = way.is_closed()`); `patch_tiles(tiles_dir: Path, ways: dict[str, int]) -> dict` (counts `{"roads", "tagged", "non_asphalt"}`); `main(argv=None) -> int` with `--pbf --meta --out [--tiles DIR]`. `--out` gets `{"format": "SFC1", "materials": [...MATERIALS], "areas": [...]}` (the ways are not written: they live in the tiles).

- [ ] **Step 1: Write the failing tests**

```python
import json

def test_patchTiles_setsSfOnlyWhenNotAsphalt_andRemovesStale(tmp_path):
    tile = {"id": "0_0", "roads": [{"id": "a", "origId": 7, "cls": "residential"},      # sett
                                   {"id": "b", "origId": "8", "cls": "tertiary"},       # asphalt
                                   {"id": "c", "origId": 9, "cls": "footway", "sf": 3}], # untagged now
            "buildings": [{"id": "x"}]}
    (tmp_path / "0_0.json").write_text(json.dumps(tile))
    counts = S.patch_tiles(tmp_path, {"7": 1, "8": 0})
    tile_after = json.loads((tmp_path / "0_0.json").read_text()); roads = tile_after["roads"]
    assert roads[0]["sf"] == 1 and "sf" not in roads[1] and "sf" not in roads[2] and tile_after["buildings"] == [{"id": "x"}]
    assert counts == {"roads": 3, "tagged": 2, "non_asphalt": 1}

def test_main_writesSfc1AndPatchesTiles(tmp_path, monkeypatch):
    monkeypatch.setattr(S, "read_ways", lambda pbf, meta: [
        {"id": 7, "pts": [(0, 0), (5, 0)], "closed": False, "tags": {"highway": "residential", "surface": "sett"}}])
    meta = tmp_path / "meta.json"; meta.write_text(json.dumps({"origin": {"E": 0, "N": 0}}))
    tiles = tmp_path / "tiles"; tiles.mkdir()
    (tiles / "0_0.json").write_text(json.dumps({"roads": [{"origId": 7}]}))
    out = tmp_path / "surfaces.json"
    assert S.main(["--pbf", "x.pbf", "--meta", str(meta), "--out", str(out), "--tiles", str(tiles)]) == 0
    assert json.loads(out.read_text())["format"] == "SFC1"
    assert json.loads((tiles / "0_0.json").read_text())["roads"][0]["sf"] == 1
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_surface_osm.py -v` — expected FAIL on the new tests.
- [ ] **Step 3: Implement.** `patch_tiles` walks `sorted(tiles_dir.glob("*.json"))`; `main` logs the counts and the share of tagged roads to stderr.
- [ ] **Step 4: Run** `python -m pytest pipeline/tests -q` — expected PASS.
- [ ] **Step 5: Commit** `feat(pipeline): surface_osm reader, tile patch and CLI (#2442)`

### Task 3: Data guard and docs

**Files:** `tests/poc-zuerich-surfaces.test.mjs`, `poc/webgpu-zuerich/README.md`

- [ ] **Step 1: Write the data test** (it passes before the real run and guards the data after it):

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);

test('tileRoads_sf_isAMaterialId1to5OrAbsent', () => {
  const dir = new URL('tiles/', DATA);
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    for (const road of JSON.parse(fs.readFileSync(new URL(file, dir))).roads ?? []) {
      assert.ok(road.sf === undefined || (Number.isInteger(road.sf) && road.sf >= 1 && road.sf <= 5), `${file} ${road.id}`);
    }
  }
});

test('surfacesJson_whenPresent_isSfc1WithRingsOfThreeOrMore', () => {
  const url = new URL('surfaces.json', DATA);
  if (!fs.existsSync(url)) return;
  const data = JSON.parse(fs.readFileSync(url));
  assert.equal(data.format, 'SFC1');
  assert.ok(data.areas.every((a) => a.sf >= 0 && a.sf <= 5 && a.ring.length >= 3));
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-surfaces.test.mjs` — expected PASS (no `sf` yet).
- [ ] **Step 3: Docs.** `poc/webgpu-zuerich/README.md`, build-commands block after the `crossings_osm.py` line (`README.md:527`): `python pipeline/surface_osm.py --pbf build/cut.osm.pbf --meta build/meta.json --out poc/webgpu-zuerich/data/surfaces.json --tiles poc/webgpu-zuerich/data/tiles`, and one paragraph under the data notes: the `sf` field, the id table, "absent means asphalt". No CHANGELOG entry: nothing changes for the player yet.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` and `python -m pytest pipeline/tests -q` — expected PASS.
- [ ] **Step 5: Commit** `docs(poc): Zürich surface sidecar in the build commands (#2442)`

## After the merge (a session on `agent-jobs`, not the PR)

The run needs the regional cut (`README.md:507-512`), which a CI runner does not have:

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python pipeline/surface_osm.py \
  --pbf build/cut.osm.pbf --meta poc/webgpu-zuerich/data/meta.json \
  --out poc/webgpu-zuerich/data/surfaces.json --tiles poc/webgpu-zuerich/data/tiles
```

Expected: about three quarters of the roads tagged (Overpass probe 2026-12-22: 74 % of 45,369 highway ways). Commit the tiles and `surfaces.json` as `feat(poc): Zürich road surfaces from OSM`.
