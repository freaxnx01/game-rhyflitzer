# Habitat ground cover Implementation Plan (#2065)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** the Swiss side of the Hochrhein gets ground cover from the Habitat Map of Switzerland (reed, scree, scrub, ruderal, dry and plain meadow) wherever no cantonal parcel, forest, road, water or building is.

**Architecture:** `pipeline/habitat_ch.py` fetches the WMS (2 m/px tiles), maps colours to TypoCH classes and polygonizes. `world_fields.build` appends the clipped polygons as `fields` entries with `src: 'hab'`. The game draws them with the existing `fieldMeshes`; only the kind tables grow.

**Tech Stack:** Python 3, rasterio, shapely, requests, pytest; vanilla JS (`world.js`, node tests).

**Spec:** `docs/superpowers/specs/2026-12-14-habitat-ground-cover-design.md`

## Global Constraints

- New kinds, exact strings: `reed`, `scree`, `scrub`, `ruderal`. `meadow` and `meadowDry` are reused.
- No new dependency in `pipeline/requirements.txt`. No GDAL vector reading.
- The fetch is a separate step, never inside `build_world` (offline tests stay offline). `cache/` stays gitignored.
- Habitat polygons never overlap a cantonal or OSM parcel (`OSM_GAP` apart) and obey every keep-off rule of `world_fields._cuts`.
- Without `--habitat` the world file is byte-identical to today's. `tests/test_world_fingerprint.py` baselines are never re-recorded.
- Heavy runs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Run verification in the foreground, never `run_in_background`. Commit and push before starting a long check.

## Review Focus

- A habitat polygon must never lie under a road, rail line, car park, stream or cantonal parcel. Test: `test_habitat_keeps_off_parcels_and_roads`.
- Unmapped colours are dropped, not guessed. Test: `test_unmapped_colour_is_dropped`.
- Field triangle budget stays under the 1 M limit. Check: `window.__mm.counts.fields`.

### Task 1: Class table by probe

**Files:** `pipeline/habitat_classes.json`, `pipeline/habitat_ch.py`

- [ ] **Step 1:** In `pipeline/habitat_ch.py` write `probe(bbox, session)`: one WMS GetMap of the Swiss world bbox at 10 m/px, the distinct opaque colours, one `GetFeatureInfo` per colour (pixel of that colour), returning `{ "#rrggbb": {"code": "8.2", "name": "Feldkulturen (Äcker)"} }`.
- [ ] **Step 2:** Run it once (`python pipeline/habitat_ch.py probe --out pipeline/habitat_classes.json`), keep only colours covering >= 0.01 % of the bbox, commit the JSON. Check by eye that every colour got a name.

### Task 2: Fetch and polygonize

**Files:** `pipeline/habitat_ch.py`, `pipeline/tests/test_habitat.py`

- [ ] **Step 1:** Write failing tests with a synthetic PNG (two coloured blocks, one unmapped colour): `test_polygonize_groups_by_kind`, `test_unmapped_colour_is_dropped`, `test_small_parts_are_dropped` (< 300 m²).
- [ ] **Step 2:** Implement `kind_of(code)` (TypoCH level 1: 2 `reed`, 3 `scree`, 4 -> `meadowDry` for `4.2*` else `meadow`, 5 `scrub`, 7 `ruderal`, everything else None), `tiles(lv95_bbox, px=2048, mpp=2.0)`, `polygonize(png_path, origin, kind_table)` with `rasterio.features.shapes`, and `fetch(bbox, out, session)` writing `.part` then renaming, skipping an existing file, logging to stderr like `fields_ch.fetch`.
- [ ] **Step 3:** Run `pytest pipeline/tests/test_habitat.py -q`; all pass.

### Task 3: Merge into the field build

**Files:** `pipeline/world_fields.py`, `pipeline/osm.py`, `pipeline/tests/test_fields.py`, `pipeline/tests/test_habitat.py`

- [ ] **Step 1:** Failing test `test_habitat_keeps_off_parcels_and_roads`: a habitat block overlapping a cantonal parcel and crossing a road comes out cut back by `OSM_GAP` from the parcel and `FIELD_GAP` from the road.
- [ ] **Step 2:** `world_fields.build(..., habitat=None)`: after the OSM parcels, subtract `taken` (cantonal + OSM, buffered `OSM_GAP`) from each habitat polygon, add them with `src='hab'`; the existing simplify, cut and seam loop then applies unchanged. Extend `KINDS` and the stats (`hab` count).
- [ ] **Step 3:** `osm.py`: `--habitat FILE` option, read the file and pass it through `build_world(..., habitat_json=None)`; without it nothing changes.
- [ ] **Step 4:** Run `pytest pipeline -q` and `python -m pytest tests/test_world_fingerprint.py -q`; both green without `--habitat`.

### Task 4: Game colours

**Files:** `world.js`, `tests/world.test.mjs`

- [ ] **Step 1:** Failing test in `tests/world.test.mjs`: every kind in `FIELD_KINDS` has a `fieldColour(kind, 'winter')`, and `reed`, `scree`, `scrub`, `ruderal` exist.
- [ ] **Step 2:** Add to `FIELD_KINDS`: `reed {#8a9a58, meadow}`, `scree {#9a968a, meadow}`, `scrub {#587a42, meadow}`, `ruderal {#a39a6a, meadow}`; and the winter colours in `WINTER_FIELD` (duller, `scree` unchanged grey-beige).
- [ ] **Step 3:** `node --test tests/world.test.mjs`; green.

### Task 5: Rebuild the world and look

**Files:** `data/world_hochrhein.json`, `CREDITS.md`, `docs/13-data-sources-by-country.md`, `CHANGELOG.md`

- [ ] **Step 1:** Fetch (`python pipeline/habitat_ch.py fetch --out cache/habitat/hochrhein.json`) and rebuild with `osm.py build --habitat cache/habitat/hochrhein.json` under the memory cap, as the repo's world rebuild documents it.
- [ ] **Step 2:** Headless GPU-browser check, foreground: page loads with an empty console, `window.__mm.counts.fields` under the 1 M triangle budget, one screenshot over a reed/scrub area and one over a dry meadow showing a colour different from the plain grass.
- [ ] **Step 3:** Add "Lebensraumkarte der Schweiz © WSL/BAFU, Open Government Data" to `CREDITS.md` and the by-country table; add a German `CHANGELOG.md` entry under `[Unreleased]` with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.
