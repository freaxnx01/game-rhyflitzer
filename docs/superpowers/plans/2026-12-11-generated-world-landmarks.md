# Landmarks in generated worlds Implementation Plan (#1308)

**Goal:** castles, churches, towers and monuments in generated worlds are kept, tagged `lm`, coloured by kind and listed in the J list.
**Spec:** `docs/superpowers/specs/2026-12-11-generated-world-landmarks-design.md`
**Global constraints:** buildless client; pure modules tested with node (`tests/*.test.mjs`) and pytest (`pipeline/tests`); TDD, failing test first; do not bump `PIPELINE_VERSION`; no new rnd() draws in the building loop; add a hand-written `CHANGELOG.md` entry under `[Unreleased]` (timestamp via `TZ=Europe/Zurich date '+%F %H:%M'`).

### Task 1: Landmark kind from OSM tags

**Files:** `pipeline/landmarks_osm.py`, `pipeline/tests/test_landmarks_osm.py`

- [ ] **Step 1: Write the failing test** `pipeline/tests/test_landmarks_osm.py`:

```python
from landmarks_osm import kind_of

def test_kind_of_castle_by_historic():
    assert kind_of({"historic": "castle", "building": "yes"}) == "castle"

def test_kind_of_castle_by_building():
    assert kind_of({"building": "castle"}) == "castle"

def test_kind_of_church_and_chapel():
    assert kind_of({"building": "church"}) == "church"
    assert kind_of({"building": "chapel"}) == "church"
    assert kind_of({"building": "yes", "amenity": "place_of_worship"}) == "church"

def test_kind_of_tower():
    assert kind_of({"building": "yes", "man_made": "tower"}) == "tower"
    assert kind_of({"building": "yes", "tower:type": "bell_tower"}) == "tower"

def test_kind_of_monument_and_named_wikidata():
    assert kind_of({"building": "yes", "historic": "monument"}) == "monument"
    assert kind_of({"building": "yes", "name": "X", "wikidata": "Q1"}) == "monument"

def test_kind_of_plain_house_is_none():
    assert kind_of({"building": "house", "name": "Haus Mueller"}) is None
    assert kind_of({}) is None
```

- [ ] **Step 2:** run `cd pipeline && python -m pytest tests/test_landmarks_osm.py -q`; expect ImportError/fail.
- [ ] **Step 3: Implement** `pipeline/landmarks_osm.py`: `kind_of(tags)` checking in this order: castle (`historic=castle` or `building=castle`), church (`building` in church/chapel/cathedral or `amenity=place_of_worship`), tower (`man_made=tower` or `tower:type` present), monument (`historic=monument`, or `name` and `wikidata` both present on a building). Returns `None` otherwise. Module docstring cites #1308.
- [ ] **Step 4:** rerun the test; expect pass. Commit `feat(region): landmark kind from OSM tags (#1308)`.

### Task 2: Keep and mark landmark buildings

**Files:** `pipeline/world_buildings.py`, `pipeline/tests/test_buildings.py`

- [ ] **Step 1: Write failing tests** in `pipeline/tests/test_buildings.py`, following that file's existing fixture style (look at how `PUBLIC` is tested for #761): (a) a `historic=castle` + `building=yes` area 300 m from any road is kept, its record has `lm == {"k": "castle", "n": "Schloss Spiez"}` and `stats["kept_landmark_osm"] == 1`; (b) a `building=house` 300 m from a road is still dropped; (c) a `historic=castle` area with no `building` tag and 20000 m^2 is dropped, one with 8000 m^2 is kept; (d) with 70 landmark buildings far from roads only 60 (largest footprint) are kept; (e) a landmark near a road gets `lm` too, and its `fc`/`rc` from OSM colour tags are unchanged; (f) an unnamed church has `lm == {"k": "church"}` without `n`.
- [ ] **Step 2:** run `cd pipeline && python -m pytest tests/test_buildings.py -q`; expect the new tests to fail.
- [ ] **Step 3: Implement** in `world_buildings.build`: import `kind_of`; add constants `LANDMARK_KEEP_MAX = 60`, `CASTLE_SITE_MAX_AREA = 15000.0`; treat an area as a building also when `historic=castle` and area <= `CASTLE_SITE_MAX_AREA`; compute `lm_kind` per area; a far-from-street landmark is kept like `public` (new stat `kept_landmark_osm`), limited to the `LANDMARK_KEEP_MAX` largest by footprint (collect candidates first, then apply the cap, keeping the existing loop's ordering/stats for everything else); add `rec["lm"]`. Keep existing stats keys unchanged.
- [ ] **Step 4:** run the whole pipeline suite `cd pipeline && python -m pytest -q`; golden tests (`test_golden*.py`) must still pass unchanged (no `lm` on their buildings unless they are real landmarks; if a golden changes only by added `lm`, say so in the PR instead of editing the test silently).
- [ ] **Step 5:** commit `feat(region): keep and mark landmark buildings (#1308)`.

### Task 3: Landmarks in the J list

**Files:** `pipeline/places.py`, `pipeline/region.py`, `pipeline/tests/test_places.py`, `pipeline/tests/test_region.py`

- [ ] **Step 1: Write failing tests**: in `test_places.py` a function `landmark_entries(buildings)` returns `[{"n","kind","x","z"}]` for buildings with `lm` and `n`, ordered castle, church, tower, monument then by name, at most `LANDMARK_J_MAX = 10`; unnamed ones are skipped; centre is the footprint centroid (`ring` mean, rounded to 0.1). In `test_region.py` (follow its fixture style) a generated world whose buildings include a named castle has a `region.jlist` entry for it, deduped against an existing same-name entry within `SAME_PLACE`.
- [ ] **Step 2:** run both files with pytest; expect failures.
- [ ] **Step 3: Implement** `landmark_entries` in `places.py` and call it from `region.generated` after the buildings exist (buildings are built before `generated` fills the region block: check the call order in `region._world` / `region.build` and pass `world["buildings"]`; if `generated` runs before buildings, add the entries in the caller right after `world["buildings"]` is set, before `region` is written to meta).
- [ ] **Step 4:** run `cd pipeline && python -m pytest -q`; commit `feat(region): list landmarks in the J list of generated worlds (#1308)`.

### Task 4: Colour by kind in the client

**Files:** `lmarks.js`, `tests/lmarks.test.mjs`, `game.js`

- [ ] **Step 1: Write failing test** `tests/lmarks.test.mjs` (copy the import/assert style of `tests/chlandmarks.test.mjs`): `landmarkLook('castle')` returns `{fc: '#c9b892', rc: '#7a3b2a'}`, `'church'` -> `{fc:'#ece6d8', rc:'#4a4f55'}`, `'tower'` -> `{fc:'#bdb5a6', rc:'#4a4f55'}`, `'monument'` -> `{fc:'#bdb5a6', rc:'#6c6f72'}`, an unknown kind or `undefined` -> `null`; `withLandmarkLook(b)` returns `b` unchanged when `b.lm` is absent, returns `{...b, fc, rc}` with `b.fc`/`b.rc` winning when already set.
- [ ] **Step 2:** run `node --test tests/lmarks.test.mjs`; expect failure (module missing).
- [ ] **Step 3: Implement** `lmarks.js` (pure, ES module, no DOM) and in `game.js` at the pitched-roof colour line (`game.js:1603`, `const wc = b.fc ? ... , rc = b.rc ? ...`) and the two flat/tile lines below it, read colours from `withLandmarkLook(b)` instead of `b`. Import it next to the `chlandmarks.js` import (`game.js:26`). Do not add or move any `rr()`/`rnd()` call.
- [ ] **Step 4:** run `node --test tests/` (full node suite); all pass.
- [ ] **Step 5:** commit `feat(region): castles and churches get their own colours (#1308)`.

### Task 5: Verify in the browser and write the changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** serve the repo (`python3 -m http.server 8000`), rebuild the Spiez fixture world if one exists under `data/` or `tests/fixtures` (look for a `?world=` fixture the existing Playwright tests use; if none exists, skip the rebuild and say so in the PR). With Playwright (foreground, generous timeout, never `run_in_background`): load a generated world, assert no console errors, press J and assert a landmark name appears in the list.
- [ ] **Step 2:** add a hand-written `[Unreleased]` entry under `### Added`: ``- `<timestamp>` **Castles** and **churches** in your own region worlds now stand out in their own colours, and show up in the <kbd>J</kbd> list.`` (German repos' entries are English here, match neighbours).
- [ ] **Step 3:** commit `docs(changelog): landmarks in generated worlds (#1308)`.
