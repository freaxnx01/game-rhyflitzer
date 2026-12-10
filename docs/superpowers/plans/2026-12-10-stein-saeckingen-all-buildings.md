# Stein and Säckingen All Buildings Implementation Plan

> Implemented locally (needs the git-ignored OSM/DSM caches under `pipeline/cache/`), like #507; not dispatched to the pipeline.

**Goal:** Keep every building inside the Gemeinde Stein and the Bad Säckingen Kernstadt ("Säckingen", admin_level 10), measured before and after.

**Architecture:** Data only. `pipeline/anchors.py` already supports `lonlat_polygon` areas with `keep_all_buildings` (#507), so the change is two areas in `pipeline/anchors.json` plus a rebuild of `data/world_hochrhein.json`. A frame-time/load-time measurement gates the Kernstadt.

**Tech Stack:** Python pipeline (shapely, pytest), buildless JS game, Playwright on the GPU browser.

**Spec:** [docs/superpowers/specs/2026-12-10-stein-saeckingen-all-buildings-design.md](../specs/2026-12-10-stein-saeckingen-all-buildings-design.md)

## Global Constraints

- Heavy steps under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`.
- No hand edits to `data/world_hochrhein.json`; only `osm.py build`.
- Rings copied verbatim from the spec (Stein 23 points, Säckingen 63 points); no re-simplification.
- Gate: Kernstadt stays only if Altstadt mean frame time rises ≤ 25 % and load time ≤ 20 % (same spot, camera, browser).
- Browser checks in the foreground; one targeted Playwright file, not the full suite.
- CHANGELOG entry, player-facing, timestamped (`TZ=Europe/Zurich date '+%F %H:%M'`).

## Review Focus

- A ring typo puts a village's buildings outside: the test pins the Stein and Bad Säckingen place nodes inside, Sisseln, Münchwilen and Wallbach (DE) outside.
- The rebuild pulls in other pipeline changes since 2026-11-10: the diff check must name any non-building difference.
- New buildings standing on roads, rail or water: the existing world checks (`treesOnRoad`-style tests, `test_world*.py`) must stay green.
- The J-list address directory grows with many new houses: `tests/test_jump.py` must stay green.
- Frame time measured mid camera tween reads as a regression: wait for arrival before `__mm.frameMs`.

---

### Task 1: Baseline measurement on main's world

**Files:** none (verification only)

- [ ] On main's world, in the homelab GPU browser (#304), load the game, wait until driving is possible, record load time (navigation start → first driven frame).
- [ ] `__mm.place(x, z, th)` at three spots, wait 3 s for the view to settle, record `await __mm.frameMs(120)` three times each and take the median:
  - Bad Säckingen Altstadt (lon 7.9466, lat 47.5536)
  - Stein Hauptstrasse (lon 7.9540, lat 47.5451)
  - Sisseln (lon 7.9894, lat 47.5535), as control
  Convert lon/lat with `geo.Frame(*geo.DEFAULT_ORIGIN).to_game(lon, lat)`; use the same `th` before and after.
- [ ] Keep the numbers for the PR description.

### Task 2: Areas in `anchors.json`, with a test

**Files:** `pipeline/anchors.json`, `pipeline/tests/test_anchors.py`

**Interfaces:**
- Consumes: `anchors.load(path)`, `anchors.resolve(spec, data, frame)`, `anchors.keep_all_boxes(spec, resolved)`.

- [ ] **Step 1: Write the failing test** in `pipeline/tests/test_anchors.py`:

```python
def test_repo_anchors_keep_every_building_in_stein_and_saeckingen():
    spec = anchors.load(Path(__file__).parents[1] / "anchors.json")
    areas = spec["areas"]
    assert areas["stein"]["keep_all_buildings"] and len(areas["stein"]["lonlat_polygon"]) == 23
    assert areas["badSaeckingen"]["keep_all_buildings"] and len(areas["badSaeckingen"]["lonlat_polygon"]) == 63
    shapes = dict(zip([n for n, a in spec["areas"].items() if isinstance(a, dict) and a.get("keep_all_buildings")],
                      anchors.keep_all_boxes(spec, anchors.resolve(spec, OsmData(), F))))
    def inside(name, lon, lat):
        return shapes[name].contains(shapely.Point(*F.to_game(lon, lat)))
    assert inside("stein", 7.9540042, 47.5451212)            # Stein place node
    assert inside("badSaeckingen", 7.948885, 47.5530482)     # Bad Säckingen place node
    for lon, lat in [(7.989416, 47.5534624), (7.9629997, 47.5379513), (7.9143, 47.5665)]:   # Sisseln, Münchwilen, Wallbach (DE)
        assert not inside("stein", lon, lat) and not inside("badSaeckingen", lon, lat)
```

- [ ] **Step 2:** `cd pipeline && .venv/bin/python -m pytest tests/test_anchors.py -q -k stein` → FAIL (`KeyError: 'stein'`).
- [ ] **Step 3:** In `pipeline/anchors.json` `areas`, after `sisseln`, add
  `"stein": { "lonlat_polygon": <Stein ring from the spec>, "keep_all_buildings": true, "src": "#1721: every building in Stein; the Gemeinde boundary (OSM admin_level 8), simplified to 23 points without moving any building centroid across it" }` and
  `"badSaeckingen": { "lonlat_polygon": <Säckingen ring from the spec>, "keep_all_buildings": true, "src": "#1721: every building in the Bad Säckingen Kernstadt; OSM boundary Säckingen (admin_level 10), simplified to 63 points without moving any building centroid across it" }`.
- [ ] **Step 4:** Same pytest → PASS; then the whole `tests/test_anchors.py`. `test_world_anchors_are_baked_from_the_spec` is expected to fail until Task 3.
- [ ] **Step 5:** Commit `feat(world): keep every building in Stein and the Bad Säckingen Kernstadt (#1721)`.

### Task 3: Rebuild the world and check the diff

**Files:** `data/world_hochrhein.json`

- [ ] From `pipeline/`: `.venv/bin/python osm.py build --pbf cache/osm/hochrhein.osm.pbf --mmh ../data/terrain_hochrhein.mmh --dsm-heights cache --out ../data/world_hochrhein.json`, capped as above.
- [ ] Compare with `git show origin/main:data/world_hochrhein.json`: building count about 3165 → 7440 (spec: +704 Stein, +3574 Säckingen, ±50); every added building's ring centroid inside one of the two rings (game frame); no building removed except ones whose OSM data changed; `roads`, `water`, `rail`, `props` equal or each difference named.
- [ ] `cd pipeline && .venv/bin/python -m pytest tests -q` green (incl. `test_world_anchors_are_baked_from_the_spec`).
- [ ] Commit `chore(world): rebuild with every building in Stein and Säckingen (#1721)`; push the branch before Task 4.

### Task 4: After-measurement, gate, ship

**Files:** `CHANGELOG.md` (on a failed gate also `pipeline/anchors.json`, `data/world_hochrhein.json`)

- [ ] Repeat Task 1's measurements on the rebuilt world, same browser, spots and `th`.
- [ ] Gate (spec): Altstadt frame time ≤ +25 % and load time ≤ +20 % → keep both. Otherwise remove `badSaeckingen` from `anchors.json`, drop the count assertion for it from the test (keep Stein's), rebuild (Task 3), and open a follow-up issue for the Kernstadt with the before/after numbers.
- [ ] `tests/test_jump.py` on the GPU browser (foreground), green.
- [ ] Look at Stein and the Altstadt from the road: houses stand on the ground, none on a road.
- [ ] CHANGELOG under `[Unreleased]`, e.g. `` - `<timestamp>` **Stein** and the **Bad Säckingen** old town now show every house, not only the ones along the main road. ``
- [ ] Commit, push, PR with the measurement table (before/after, three spots, load time) and the diff summary.
