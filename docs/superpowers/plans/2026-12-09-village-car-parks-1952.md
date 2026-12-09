# Village car parks gone in 1952 - Implementation Plan (#1148)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** In the 1952 layer (Ctrl+Y) the Swiss village car parks are hidden; today's layer is unchanged.

**Architecture:** Data retrofit only. `game.js:2200-2216` already sends every `parking` lot with `modern: true` into the time layer (mesh, bay lines, sign). Add a pipeline rule in `pipeline/era_fields.py` that flags Swiss lots `modern` unless they overlap an old building, re-run the retrofit on `data/world_hochrhein.json`, update one browser test. No `game.js` change.

**Spec:** `docs/superpowers/specs/2026-12-09-village-car-parks-1952-design.md`

## Global Constraints

- Buildless game, no new dependencies in the shipped game. The pipeline needs numpy, shapely, pyproj (`pipeline/requirements.txt`); install them into a scratch venv (`python3 -m venv $(mktemp -d)/v`), never into the repo.
- German-side lots (centroid outside `pipeline/ch_outline.geojson`) are never flagged by the village rule.
- `data/world_hochrhein.json` round-trips byte-exact through `json.dumps(ensure_ascii=False, separators=(",", ":"))` (checked 2026-12-09), so the data diff must consist only of `"modern":true` additions on `parking` items. Verify with the count check in Task 2.
- Memory: run pytest and the retrofit under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Run Playwright in the foreground, only the one test named below (not the full suite).

---

### Task 1: `flag_village_parking` in the pipeline (TDD)

**Files:**
- Modify: `pipeline/era_fields.py` (`apply`, `main`, new function, module docstring sentence on `flag_site`)
- Modify: `docs/11-pipeline-osm.md` ("Fields of 1952 (#530)" paragraph: one sentence)
- Test: `pipeline/tests/test_era_fields.py` (append)

**Interfaces:**
- `flag_village_parking(world, swiss, min_overlap=1.0) -> int`: for every lot in `world["parking"]` that is not `modern`: if `swiss.contains(Polygon(lot["ring"]).centroid)` and the ring overlaps no old building footprint by more than `min_overlap` m2, set `lot["modern"] = True`. Returns the number newly flagged. Old building = `world["buildings"]` item without `modern` whose ring centroid is inside `swiss`. Use `shapely.strtree.STRtree` over the old footprints (no O(lots x buildings) loop). Never removes a flag (`flag_site` owns clearing, which is why this runs after it).
- `apply(world, industrial_lonlat, outline_lv95=None)`: after `flag_site`, `if outline_lv95 is not None:` convert with `era_1952._outline_to_game(outline_lv95, frame)`, call `flag_village_parking`, set `counts["village_parking"]`. `counts["parking"]` stays the site count.
- `main`: `--outline` option (default `HERE / "ch_outline.geojson"`), loaded with `era_1952._load_outline`, passed to `apply`.

- [ ] **Step 1: Write the failing tests** (append to `pipeline/tests/test_era_fields.py`; reuse its `_ring((x0, z0, x1, z1))` helper; add `SWISS = box(0, 0, 1000, 1000)`)

```python
def _village_world():
    b = lambda box_, **kw: {"ring": _ring(box_), **kw}
    return {
        "buildings": [b((100, 100, 110, 110)),                   # old, Swiss
                      b((300, 100, 310, 110), modern=True),      # modern, Swiss
                      b((1500, 100, 1510, 110))],                # old, German side
        "parking": [
            {"ring": _ring((105, 105, 125, 115))},    # 0: overlaps the old house by 25 m2 -> stays
            {"ring": _ring((200, 200, 220, 215))},    # 1: Swiss, no old house -> hidden
            {"ring": _ring((300, 100, 320, 110))},    # 2: overlaps only a modern house -> hidden
            {"ring": _ring((1500, 200, 1520, 215))},  # 3: German side -> stays
            {"ring": _ring((500, 500, 510, 510)), "modern": True},  # 4: already flagged (site) -> stays flagged
        ],
    }

def test_flag_village_parking_hides_swiss_lots_without_an_old_house():
    w = _village_world()
    assert F.flag_village_parking(w, SWISS) == 2
    assert [bool(l.get("modern")) for l in w["parking"]] == [False, True, True, False, True]

def test_flag_village_parking_ignores_a_sliver_overlap():
    w = _village_world()
    w["parking"][0]["ring"] = _ring((109.95, 100, 130, 110))   # 0.5 m2 over the old house: not more than 1 m2
    F.flag_village_parking(w, SWISS)
    assert w["parking"][0]["modern"] is True

def test_flag_village_parking_is_idempotent():
    w = _village_world()
    F.flag_village_parking(w, SWISS)
    first = json.dumps(w, sort_keys=True)
    assert F.flag_village_parking(w, SWISS) == 0 and json.dumps(w, sort_keys=True) == first

def test_apply_without_an_outline_skips_the_village_rule():
    from geo import Frame
    frame = Frame(47.55, 7.95)
    w = _world_for_keep_out(); w["origin"] = {"lat": 47.55, "lon": 7.95}
    w["parking"] = [{"ring": _ring((2000, 2000, 2010, 2010))}]
    corners = [(0, 0), (400, 0), (400, 150), (0, 150)]
    lonlat = {"type": "Polygon", "coordinates": [[list(map(float, frame.game_to_lonlat(x, z))) for x, z in corners + [corners[0]]]]}
    counts = F.apply(w, lonlat)
    assert "village_parking" not in counts and "modern" not in w["parking"][0]
```

(If `_world_for_keep_out` lacks a `parking` or `buildings` key, `setdefault` it. The existing `test_apply_is_idempotent_and_writes_era_fields` must keep passing unchanged.)

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 <venv>/bin/python -m pytest tests/test_era_fields.py -q`
Expected: new tests FAIL with `AttributeError: ... no attribute 'flag_village_parking'`.

- [ ] **Step 3: Implement** the signatures above (import `_outline_to_game`, `_load_outline` from `era_1952`, same directory as the existing `era_roads` import). Add to the module docstring: "`flag_village_parking` then flags the other Swiss car parks unless they overlap an old building". Add one sentence to `docs/11-pipeline-osm.md`: Swiss lots outside the site are `modern` unless the ring overlaps an old (non-`modern`) building by more than 1 m2 (`--outline`, default `ch_outline.geojson`; German side untouched; #1148).

- [ ] **Step 4: Run the pipeline era tests**

Run: `cd pipeline && ... python -m pytest tests/test_era_fields.py tests/test_era_roads.py tests/test_era_1952.py -q`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add pipeline/era_fields.py pipeline/tests/test_era_fields.py docs/11-pipeline-osm.md
git commit -m "feat(era): flag Swiss village car parks modern unless an old house owns them (#1148)"
```

---

### Task 2: Re-run the retrofit, browser test, CHANGELOG

**Files:**
- Modify: `data/world_hochrhein.json` (generated)
- Modify: `tests/test_era_toggle.py:341-352` (`test_1952_hides_site_parking_and_dsm_landmarks`)
- Modify: `CHANGELOG.md` (`[Unreleased]`)

**Interfaces:** consumes `era_fields.py` from Task 1; the game reads `lot.modern` unchanged.

- [ ] **Step 1: Update the browser test first.** Rename to `test_1952_hides_village_and_site_parking_and_dsm_landmarks`; read the expected count from the world file instead of hard-coding it:

```python
HIDDEN_LOTS = sum(1 for l in json.loads(WORLD_PATH.read_text(encoding="utf-8"))["parking"] if l.get("modern"))
...
    assert e1["parkingHidden"] == HIDDEN_LOTS and HIDDEN_LOTS > 200, e1   # #1148: 3 site lots + the Swiss village lots
```

(`WORLD_PATH` = the world file path the test module already uses for `needs_world`; add the `json` import if missing. Keep `landmarkSolidsOff == 2` and the `e0["parkingHidden"] == 0` asserts.) Compute `HIDDEN_LOTS` inside the test, not at import, so a missing world file still skips cleanly.

- [ ] **Step 2: Run it to see it fail**

Run: `pytest tests/test_era_toggle.py -k hides_village_and_site_parking -q`
Expected: FAIL (`HIDDEN_LOTS > 200` false, data still has 3).

- [ ] **Step 3: Re-run the retrofit**

Run (scratch venv with numpy shapely pyproj): `cd pipeline && ... python era_fields.py --world ../data/world_hochrhein.json`
Expected: output has `'village_parking': 225`. Then
`python3 -c "import json;w=json.load(open('data/world_hochrhein.json'));print(sum(1 for l in w['parking'] if l.get('modern')))"` prints `228`, and `git diff --stat` lists only `data/world_hochrhein.json` for the data. If anything but `"modern":true` additions on parking items changed (other keys, other flags), stop and report instead of committing.

- [ ] **Step 4: Run the test and neighbours**

Run: `pytest tests/test_era_toggle.py -k "parking or toggle" -q` (foreground)
Expected: PASS, no console errors. Then `node --test tests/*.test.mjs` PASS (no JS changed).

- [ ] **Step 5: CHANGELOG** under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) the **car parks** of Sisseln and the other Swiss villages are gone, so no paved lots stand next to the old houses.
```

- [ ] **Step 6: Commit**

```bash
git add data/world_hochrhein.json tests/test_era_toggle.py CHANGELOG.md
git commit -m "feat(era): village car parks not drawn in 1952 (#1148)"
```
