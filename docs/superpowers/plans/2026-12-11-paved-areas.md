# Paved areas from OSM for the Zürich PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pipeline/parks_osm.py` also emits OSM pedestrian areas, `area:highway=*` areas and marketplaces as rings with a `ground`. The Zürich PoC's existing park ground painter then colours them as pavement.

**Architecture:** This extends `classify()` and the area filter in `read()`. The output format (`{"parks": [{id, kind, ground, ring, holes?, name?}], "trees": [...]}`) is unchanged, and so is the JS (`zuerich-parks.js` accepts any `kind`).

**Tech Stack:** Python 3, shapely, pyosmium, pytest.

**Spec:** `docs/superpowers/specs/2026-12-11-paved-areas-design.md`

## Global Constraints

- New kinds, exact strings: `pedestrian`, `area_highway`, `marketplace`.
- Ground of squares and the new kinds: a `surface` in `GRAVEL` → `gravel`, in `GRASS` → `grass`, else `paved`.
- `highway=pedestrian` counts only with `area=yes`.
- `MIN_AREA` (150 m²) is unchanged. A `building` tag still excludes an area.
- No MMW1 / `osm.py` change, no `world.js` / `game.js` change, no JS change in `poc/`.
- No regeneration of `tests/fixtures/poc-zuerich/parks.json` or `poc/webgpu-zuerich/data/` in this PR (the runner has no OSM cut).

## Review Focus

- A closed `highway=pedestrian` way with no `area` tag, or with `area=no`, must stay `None`. Test: `test_classify_pedestrian_needs_area_yes`.
- An area with both `leisure=park` and `area:highway=*` stays a park (the park branch comes first). Test: same classify test.
- `area:highway` with `surface=grass` (a grass paver strip) is `grass`, not `paved`. Test: `test_classify_hard_areas_read_surface`.
- A new paved kind gets no scattered trees. Test: `test_paved_areas_get_no_scatter`.
- A `building=*` marketplace hall is not an area. Test: `test_classify_hard_areas_read_surface`.

---

### Task 1: Classify and read pedestrian areas, area:highway and marketplaces

**Files:** `pipeline/parks_osm.py`, `pipeline/tests/test_parks_osm.py`

**Interfaces:**
- Consumes: nothing new.
- Produces: `classify(tags: dict) -> tuple[str, str] | None` with the new kinds; `_hard_ground(surface: str) -> str` (module-private).

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_parks_osm.py`:

```python
def test_classify_pedestrian_needs_area_yes():
    assert P.classify({"highway": "pedestrian", "area": "yes"}) == ("pedestrian", "paved")
    assert P.classify({"highway": "pedestrian"}) is None              # a closed pedestrian loop street
    assert P.classify({"highway": "pedestrian", "area": "no"}) is None
    assert P.classify({"highway": "footway", "area": "yes"}) is None   # only area:highway names footway surfaces
    assert P.classify({"leisure": "park", "area:highway": "footway"}) == ("park", "grass")


def test_classify_hard_areas_read_surface():
    assert P.classify({"area:highway": "footway"}) == ("area_highway", "paved")
    assert P.classify({"area:highway": "primary", "surface": "asphalt"}) == ("area_highway", "paved")
    assert P.classify({"area:highway": "footway", "surface": "grass_paver"}) == ("area_highway", "grass")
    assert P.classify({"amenity": "marketplace"}) == ("marketplace", "paved")
    assert P.classify({"amenity": "marketplace", "surface": "gravel"}) == ("marketplace", "gravel")
    assert P.classify({"highway": "pedestrian", "area": "yes", "surface": "fine_gravel"}) == ("pedestrian", "gravel")
    assert P.classify({"amenity": "marketplace", "building": "yes"}) is None
    assert P.classify({"amenity": "parking"}) is None


def test_paved_areas_get_no_scatter():
    g = shapely.box(0, 0, 100, 100)
    parks, trees, stats = P.build([park(3, g, highway="pedestrian", area="yes")], [], [], [], [], CLIP)
    assert [(p["kind"], p["ground"]) for p in parks] == [("pedestrian", "paved")]
    assert trees == [] and stats.get("trees_scatter", 0) == 0
```

- [ ] **Step 2: Run them and check they fail**

Run: `cd pipeline && python -m pytest tests/test_parks_osm.py -q`
Expected: the 3 new tests FAIL (classify returns `None`), the old ones pass.

- [ ] **Step 3: Implement it in `pipeline/parks_osm.py`**
  - Add `_hard_ground(surface)`: `"gravel"` if `surface in GRAVEL`, `"grass"` if in `GRASS`, else `"paved"`. Use it in the `place=square` branch (same results as today).
  - After the square branch in `classify`, add the branches in this order: `highway == "pedestrian" and area == "yes"` → `("pedestrian", ...)`, `"area:highway" in tags` → `("area_highway", ...)`, `amenity == "marketplace"` → `("marketplace", ...)`.
  - In `read()`, widen the filter to `osmium.filter.KeyFilter("leisure", "place", "highway", "area:highway", "amenity")`.
  - Update the module docstring and the `classify` docstring to name the new kinds and #1488.

- [ ] **Step 4: Run the whole file and check it passes**

Run: `cd pipeline && python -m pytest tests/test_parks_osm.py -q`
Expected: all pass. That includes `test_classify_parks_squares_and_ground`, which pins the square results.

- [ ] **Step 5: Run the pipeline suite**

Run: `cd pipeline && python -m pytest -q`
Expected: no new failures.

- [ ] **Step 6: Commit**

```bash
git add pipeline/parks_osm.py pipeline/tests/test_parks_osm.py
git commit -m "feat(pipeline): paved pedestrian areas, area:highway and marketplaces for the Zürich ground (#1488)"
```

### Task 2: Document it and add a changelog entry

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: the kinds from Task 1.
- Produces: none.

- [ ] **Step 1: Update the README.** In `poc/webgpu-zuerich/README.md`, in the "Parks and squares" bullet (around line 419), add that `highway=pedestrian` + `area=yes`, `area:highway=*` and `amenity=marketplace` areas come in as well (default pavement, `surface` read the same way as for squares), and that they win over the 25 m rule like squares do. Also add a note that the fixture `parks.json` and the page tiles must be rebuilt from the cut (the existing `parks_osm.py` command, then `tile-world.mjs`) before the change shows. In the "Paved ground" bullet (#1494, around line 418), replace "until real OSM areas come (#1488)" with a phrase saying that the 25 m rule is the fallback where OSM maps no paved area.

- [ ] **Step 2: Add the changelog entry.** Add an entry under `[Unreleased]` in `CHANGELOG.md`, newest first, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'` and with 1-3 bold keywords. Example: "Zürich PoC: **pedestrian zones**, **marketplaces** and mapped footway areas are paved instead of meadow (once the data is rebuilt)." Follow the existing format of the file.

- [ ] **Step 3: Commit**

```bash
git add poc/webgpu-zuerich/README.md CHANGELOG.md
git commit -m "docs(poc): paved OSM areas in the Zürich ground (#1488)"
```
