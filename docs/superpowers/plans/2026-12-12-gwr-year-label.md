# GWR build year in the debug height labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each Swiss building's GWR build year (or build period) in the debug-mode height label.

**Architecture:** `pipeline/era_1952.py` matches GWR register points to footprints (it already does, for the 1952 verdict) and now also writes `gy` / `gyMax` / `gp` onto each matched Swiss building. `debug.js` `heightText` appends the year text. The committed `data/world_hochrhein.json` is updated with a new `--years-only` CLI mode that does not touch the `modern` flags.

**Tech Stack:** Python 3 + shapely (pipeline, pytest), vanilla JS ES modules (`node --test`).

**Spec:** [docs/superpowers/specs/2026-12-12-gwr-year-label-design.md](../specs/2026-12-12-gwr-year-label-design.md)

## Global Constraints

- Keys: `gy` (int, oldest known year), `gyMax` (int, newest known year, only when it differs from `gy`), `gp` (string, period text, only when no matched point has a year). At most one of `gy` / `gp`.
- Period table (`GBAUP`): 8011 `vor 1919`, 8012 `1919-1945`, 8013 `1946-1960`, 8014 `1961-1970`, 8015 `1971-1980`, 8016 `1981-1985`, 8017 `1986-1990`, 8018 `1991-1995`, 8019 `1996-2000`, 8020 `2001-2005`, 8021 `2006-2010`, 8022 `2011-2015`, 8023 `2016-2020`, 8024 `2021-2025`. Unknown codes write nothing.
- Only Swiss buildings (centroid inside `ch_outline.geojson`) with at least one register point within `MATCH_PAD` (2 m) get keys; German and unmatched buildings get none.
- Label separator is ` · ` (space, U+00B7, space): `12.3 m +4.1 dsm · 1967`, `9.0 m osm · vor 1919`, `6.0 m osm · 1905-1967`.
- Debug-only: nothing outside `debug.js` label text changes in the game. No change to any `modern` flag in the committed world.
- Idempotent: every run removes `gy`, `gyMax`, `gp` from all buildings before writing.

## Review Focus

- A building with several points where some have a year and others only a period: the years win (`gy`/`gyMax`), no `gp`.
- A building with points that all lack both year and a known period code (`period` None or 9999): no keys at all.
- A German building with a register point inside its footprint (border case): no keys.
- Re-running on a world that already has keys, with fewer matches: stale keys are removed.
- `heightText` on a building with `gp` and no ridge (`rh` absent) keeps the existing text and only appends.

---

### Task 1: Pipeline writes the build year

**Files:** `pipeline/era_1952.py`, `pipeline/tests/test_era_1952.py`, `docs/11-pipeline-osm.md`, `data/README.md`

**Interfaces:**
- Produces: `era_1952.PERIOD_TEXT: dict[int, str]`; `era_1952.years(buildings, gwr_xz, swiss) -> dict[id, dict]` (same argument shapes as `classify`: `gwr_xz` is a list of `(x, z, year, period)` in the game frame, `swiss` a shapely geometry in the game frame); `era_1952.annotate_years(world, gwr_rows, outline_lv95) -> int` (number of buildings that got keys; mutates `world`); CLI flag `--years-only`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_era_1952.py` (reuse the existing `house`, `pt`, `SWISS` helpers)

```python
def years(buildings, points):
    return E.years(buildings, points, SWISS)


def test_years_single_year():
    assert years([house(1, 0, 0)], [pt(5, 5, 1967)]) == {1: {"gy": 1967}}


def test_years_several_points_give_range_and_years_beat_periods():
    pts = [pt(3, 3, 1967), pt(6, 6, 1905), pt(7, 7, None, 8011)]
    assert years([house(1, 0, 0)], pts) == {1: {"gy": 1905, "gyMax": 1967}}
    assert years([house(1, 0, 0)], [pt(3, 3, 1950), pt(6, 6, 1950)]) == {1: {"gy": 1950}}


def test_years_period_only_takes_oldest_known_period():
    assert years([house(1, 0, 0)], [pt(3, 3, None, 8014), pt(6, 6, None, 8011)]) == {1: {"gp": "vor 1919"}}
    assert years([house(1, 0, 0)], [pt(3, 3, None, 8013)]) == {1: {"gp": "1946-1960"}}


def test_years_nothing_for_unknown_period_unmatched_or_german():
    assert years([house(1, 0, 0)], [pt(5, 5, None, None)]) == {}
    assert years([house(1, 0, 0)], [pt(5, 5, None, 9999)]) == {}
    assert years([house(1, 0, 0)], [pt(13, 5, 1900)]) == {}           # outside MATCH_PAD
    assert years([house(1, 1200, 0)], [pt(1205, 5, 1900)]) == {}      # centroid outside SWISS
    assert years([house(1, 0, 0)], [pt(11.5, 5, 1900)]) == {1: {"gy": 1900}}  # within MATCH_PAD


def test_annotate_years_writes_and_replaces_keys():
    # build a world in the game frame like the existing apply tests do (origin, sources, buildings);
    # give building 1 a stale {"gp": "vor 1919"} and building 2 a stale {"gy": 1800, "gyMax": 1900}
    # and register rows (LV95 E/N converted with Frame) so only building 1 matches a 1967 point:
    # after annotate_years -> building 1 has gy 1967 and no gp; building 2 has none of gy/gyMax/gp;
    # the "modern" flags, world["era"] and world["sources"] are unchanged; return value is 1.
    ...
```

Write `test_annotate_years_writes_and_replaces_keys` concretely following how the existing `apply` tests in this file build a world and LV95 rows (search the file for `E.apply(`); keep the asserts listed in the comment.

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_era_1952.py -q`
Expected: FAIL with `AttributeError: module 'era_1952' has no attribute 'years'`

- [ ] **Step 3: Implement in `pipeline/era_1952.py`**

- `PERIOD_TEXT` with the table from Global Constraints.
- `years(buildings, gwr_xz, swiss)`: Swiss footprints only (centroid in `swiss`, same test as `classify`); STRtree over the points, `fp.buffer(MATCH_PAD)`, `predicate="contains"` (same as `_decide_matched`). Known years → `{"gy": min}` plus `"gyMax": max` if different; else the lowest period code present in `PERIOD_TEXT` → `{"gp": text}`; else no entry.
- `annotate_years(world, gwr_rows, outline_lv95)`: convert rows to `gwr_xz` and the outline to the game frame exactly as `apply` does (extract that conversion into a small shared helper rather than copying it), pop `gy`/`gyMax`/`gp` from every building, then set the keys from `years(...)` (appended last). Returns the count.
- `apply` calls `annotate_years` after setting the `modern` flags (reuse the already converted points; don't convert twice).
- `main`: add `--years-only`; when set, call only `annotate_years` and print `era_1952: years on N buildings`; otherwise unchanged. Update the module docstring with one line about the keys and the flag.

- [ ] **Step 4: Run the whole pipeline era/gwr test files**

Run: `cd pipeline && python -m pytest tests/test_era_1952.py tests/test_gwr_ch.py tests/test_era_roads.py tests/test_era_fields.py tests/test_era_traced.py -q`
Expected: all PASS

- [ ] **Step 5: Docs**

In `docs/11-pipeline-osm.md`, extend the **Building ages (#530)** paragraph: the `gy` / `gyMax` / `gp` keys (rules from Global Constraints), and `--years-only` (writes only these keys, leaves `modern`, `era` and sources alone). In `data/README.md`, extend the GWR attribution line "(Swiss side, the `modern` flag and `era`)" to also name `gy` / `gyMax` / `gp`.

- [ ] **Step 6: Commit**

```bash
git add pipeline/era_1952.py pipeline/tests/test_era_1952.py docs/11-pipeline-osm.md data/README.md
git commit -m "feat(era): write the GWR build year onto Swiss buildings (#1970)"
```

### Task 2: Debug height label shows the year

**Files:** `debug.js`, `tests/debug.test.mjs`

**Interfaces:**
- Consumes: building keys `gy`, `gyMax`, `gp` from Task 1.
- Produces: exported `yearText(b) -> string` in `debug.js`; `heightText(b)` now ends with ` · <yearText>` when non-empty.

- [ ] **Step 1: Write the failing tests** in `tests/debug.test.mjs` (add `yearText` to the import list)

```js
test('yearText: GWR year, year range, period text, empty without data', () => {
  assert.equal(yearText({ gy: 1967 }), '1967');
  assert.equal(yearText({ gy: 1905, gyMax: 1967 }), '1905-1967');
  assert.equal(yearText({ gp: 'vor 1919' }), 'vor 1919');
  assert.equal(yearText({ h: 5 }), '');
});

test('heightText: GWR year appended after the source', () => {
  assert.equal(heightText({ h: 12.3, rh: 4.1, hsrc: 'dsm', gy: 1967 }), '12.3 m +4.1 dsm · 1967');
  assert.equal(heightText({ h: 9, gp: 'vor 1919' }), '9.0 m osm · vor 1919');
  assert.equal(heightText({ h: 6, gy: 1905, gyMax: 1967 }), '6.0 m osm · 1905-1967');
});
```

The existing `heightText` and `heightLabels` tests stay unchanged and must still pass (no year keys → no suffix).

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/debug.test.mjs`
Expected: FAIL (`yearText` is not exported)

- [ ] **Step 3: Implement `yearText(b)` and the suffix in `heightText` in `debug.js:29-32`**

`gy` with `gyMax` → `${gy}-${gyMax}`; `gy` alone → `${gy}`; else `gp` or `''`. Update the comment above `heightText` to mention the GWR year (#1970).

- [ ] **Step 4: Run the JS unit tests**

Run: `node --test tests/*.test.mjs`
Expected: all PASS

- [ ] **Step 5: Commit**

```bash
git add debug.js tests/debug.test.mjs
git commit -m "feat(debug): show the GWR build year in the height labels (#1970)"
```

### Task 3: Years in the committed Hochrhein world

**Files:** `data/world_hochrhein.json`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `python era_1952.py --world … --gwr … --years-only` from Task 1.

- [ ] **Step 1: Fetch the GWR cache (gitignored, ~76 MB download from BFS)**

Run: `cd pipeline && python gwr_ch.py fetch --out cache/gwr/hochrhein.json --canton ag`
Expected: `gwr: wrote N rows to cache/gwr/hochrhein.json` (N in the thousands). If the download is impossible from the runner, stop and report it in the PR; do not hand-edit the world file.

- [ ] **Step 2: Write the years (no verdict change)**

Run: `cd pipeline && python era_1952.py --world ../data/world_hochrhein.json --gwr cache/gwr/hochrhein.json --years-only`
Expected: `era_1952: years on N buildings` with N roughly 3,000-6,000.

- [ ] **Step 3: Verify only the new keys changed**

Run:
```bash
git show HEAD:data/world_hochrhein.json > /tmp/w_old.json
python3 - <<'EOF'
import json
a = json.load(open('/tmp/w_old.json')); b = json.load(open('data/world_hochrhein.json'))
strip = lambda w: [{k: v for k, v in x.items() if k not in ('gy', 'gyMax', 'gp')} for x in w['buildings']]
assert {k: v for k, v in a.items() if k != 'buildings'} == {k: v for k, v in b.items() if k != 'buildings'}
assert strip(a) == strip(b)
n = sum(1 for x in b['buildings'] if 'gy' in x or 'gp' in x)
print('ok', n, 'buildings with a year; size', len(open('data/world_hochrhein.json').read()) - len(open('/tmp/w_old.json').read()), 'bytes more')
EOF
rm /tmp/w_old.json
```
Expected: `ok N buildings with a year; size … bytes more` (size growth under ~150 KB). Note N and the growth in the PR description.

- [ ] **Step 4: CHANGELOG** — add under `## [Unreleased]` → `### Added` (create the subsection if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Im **Debug-Modus** (<kbd>Ctrl</kbd>+<kbd>D</kbd>) zeigt das Höhenlabel der Schweizer Gebäude jetzt das **Baujahr** aus dem Gebäuderegister, z.B. `12.3 m dsm · 1967` oder `· vor 1919`.
  - en: In **debug mode** (<kbd>Ctrl</kbd>+<kbd>D</kbd>) the height label of Swiss buildings now shows the **build year** from the federal building register, e.g. `12.3 m dsm · 1967` or `· vor 1919`.
```

- [ ] **Step 5: Commit**

```bash
git add data/world_hochrhein.json CHANGELOG.md
git commit -m "feat(era): GWR build years in the Hochrhein world (#1970)"
```

### Task 4: In-game check

**Files:** none (verification only)

- [ ] **Step 1:** Serve locally (`python3 -m http.server 8000`), open `http://localhost:8000/?debug` with Playwright in the foreground, drive near Sisseln, and assert at least one height label sprite text / the HUD `bldg …` line contains ` · ` followed by a year or period (e.g. read `buildingLines` output via the debug HUD). Expected: a label like `… dsm · 19xx`. Report the observed text in the PR.
