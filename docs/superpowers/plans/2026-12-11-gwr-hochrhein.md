# GWR sidecar for the Hochrhein world — Implementation Plan (#1489)

**Goal:** Commit `data/gwr_hochrhein.json` — `{"source": "GWR © BFS", "buildings": {id: {year, gkat, gklas, period}}}`
for every Swiss footprint of `data/world_hochrhein.json` that holds a register point — in the shape
`facadeLookup` (`poc/webgpu-zuerich/js/zuerich-facade-rules.js:72`) already reads.

**Architecture:** No new module. `pipeline/gwr_ch.py join` gains `period` per row, an earliest-period tie-break
for footprints without any dated point, and compact JSON output. The sidecar is produced by the existing
`fetch` (canton AG, default Hochrhein bbox) + `join`, committed under `data/`, and guarded by a data test in the
root `tests/` (which CI runs). No consumer is wired in this issue.

**Spec:** `docs/superpowers/specs/2026-12-11-gwr-hochrhein-design.md`

## Global Constraints

- Do not change the MMW1 world format or `data/world_hochrhein.json`.
- `facadeLookup` and every other file under `poc/` stay untouched.
- Do not regenerate `tests/fixtures/poc-zuerich/gwr.json`.
- The canton zip is streamed by `fetch`, never committed; `cache/` stays gitignored.
- Run anything heavy under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` when on the shared
  agent box (the AG zip is ~76 MB and is held in memory by `fetch`).

---

### Task 1: `join` keeps `period` and prefers the earliest period when no point is dated

**Files:** `pipeline/gwr_ch.py`, `pipeline/tests/test_gwr_ch.py`

- [ ] **Step 1: Write the failing tests**

In `pipeline/tests/test_gwr_ch.py`, give the `_gwr` helper a `period` argument:

```python
def _gwr(e, n, year=None, gkat=None, gklas=None, period=None):
    return {"egid": 1, "E": e, "N": n, "year": year, "period": period, "gkat": gkat, "gklas": gklas}
```

The output shape gains a `period` key by design (spec decision 4), so the two existing exact-dict assertions get it
added — this is the spec change, not a test bent to fit:

```python
def test_join_point_inside_footprint():
    world = _world_with_square(7, (2683500.0, 1247500.0))
    out = G.join_buildings(world, [_gwr(2683501.0, 1247501.0, 1890, 1030, 1122)])
    assert out == {"7": {"year": 1890, "gkat": 1030, "gklas": 1122, "period": None}}


def test_join_several_points_takes_the_oldest_year():
    world = _world_with_square(7, (2683500.0, 1247500.0))
    rows = [_gwr(2683501.0, 1247501.0, 1965, 1060, 1220), _gwr(2683499.0, 1247499.0, 1890, 1030, 1122),
            _gwr(2683500.0, 1247500.0, None, 1080, None)]
    assert G.join_buildings(world, rows)["7"] == {"year": 1890, "gkat": 1030, "gklas": 1122, "period": None}
```

Add:

```python
def test_join_keeps_the_period():
    world = _world_with_square(7, (2683500.0, 1247500.0))
    out = G.join_buildings(world, [_gwr(2683501.0, 1247501.0, None, 1020, 1110, period=8011)])
    assert out == {"7": {"year": None, "gkat": 1020, "gklas": 1110, "period": 8011}}


def test_join_without_years_takes_the_earliest_period():
    world = _world_with_square(7, (2683500.0, 1247500.0))
    rows = [_gwr(2683501.0, 1247501.0, None, 1080, None, period=8016),
            _gwr(2683499.0, 1247499.0, None, 1030, 1122, period=8011),
            _gwr(2683500.0, 1247500.0, None, 1060, 1220)]
    assert G.join_buildings(world, rows)["7"] == {"year": None, "gkat": 1030, "gklas": 1122, "period": 8011}


def test_join_a_dated_point_beats_an_earlier_period():
    world = _world_with_square(7, (2683500.0, 1247500.0))
    rows = [_gwr(2683501.0, 1247501.0, None, 1020, 1110, period=8011),
            _gwr(2683499.0, 1247499.0, 1931, 1030, 1122, period=8012)]
    assert G.join_buildings(world, rows)["7"] == {"year": 1931, "gkat": 1030, "gklas": 1122, "period": 8012}


def test_join_writes_compact_json(tmp_path):
    world = _world_with_square(7, (2683500.0, 1247500.0))
    wp, gp, out = tmp_path / "w.json", tmp_path / "g.json", tmp_path / "o.json"
    wp.write_text(json.dumps(world), encoding="utf-8")
    gp.write_text(json.dumps({"rows": [_gwr(2683501.0, 1247501.0, 1890, 1030, 1122)]}), encoding="utf-8")
    assert G.join(wp, gp, out) == 1
    text = out.read_text(encoding="utf-8")
    assert ", " not in text and ": " not in text
    assert json.loads(text) == {"source": "GWR © BFS",
                                "buildings": {"7": {"year": 1890, "gkat": 1030, "gklas": 1122, "period": None}}}
```

- [ ] **Step 2: Run them, expect failures**

`cd pipeline && python -m pytest tests/test_gwr_ch.py -q` — the new and the two amended tests fail (no `period`,
`rows[0]` instead of the earliest period, spaced JSON).

- [ ] **Step 3: Implement**

In `pipeline/gwr_ch.py` replace `_oldest`:

```python
def _oldest(rows):
    """Of several register points in one footprint (merged Altstadt houses), the one with the oldest known year;
    #1489: with no year at all, the one with the earliest known period (GBAUP codes rise with time)."""
    dated = [r for r in rows if r.get("year") is not None]
    periods = [r for r in rows if r.get("period") is not None]
    if dated:
        pick = min(dated, key=lambda r: r["year"])
    elif periods:
        pick = min(periods, key=lambda r: r["period"])
    else:
        pick = rows[0]
    return {"year": pick.get("year"), "gkat": pick.get("gkat"), "gklas": pick.get("gklas"), "period": pick.get("period")}
```

In `join`, write compact JSON:

```python
    Path(out).write_text(json.dumps({"source": SOURCE, "buildings": matched}, ensure_ascii=False,
                                    separators=(",", ":")), encoding="utf-8")
```

Update the docstring line for `join` to `{building id: {year, gkat, gklas, period}}` and the `join_buildings`
docstring likewise.

- [ ] **Step 4: Run the whole file, expect green**

`cd pipeline && python -m pytest tests/test_gwr_ch.py -q`

- [ ] **Step 5: Commit** — `feat(pipeline): keep the GWR period in the footprint join (#1489)`

---

### Task 2: Generate and commit `data/gwr_hochrhein.json`

**Files:** `data/gwr_hochrhein.json`

- [ ] **Step 1: Fetch the Aargau extract for the Hochrhein bbox** (default `--bbox` is the Hochrhein one,
  `geo.DEFAULT_BBOX`)

```bash
cd pipeline
python gwr_ch.py fetch --canton ag --out ../cache/gwr/hochrhein.json
```

- [ ] **Step 2: Join it to the world**

```bash
python gwr_ch.py join --world ../data/world_hochrhein.json --gwr ../cache/gwr/hochrhein.json --out ../data/gwr_hochrhein.json
```

Note the logged `N of 7439 footprints matched` line — Task 3's floor and Task 4's docs use it.

- [ ] **Step 3: Sanity-check** — the file is compact, a few hundred KB, and its `buildings` keys are strings.

- [ ] **Step 4: Commit** — `feat(data): GWR year and category per Hochrhein building (#1489)`

If the BFS download is unreachable from the run, stop and report that in the PR; do not hand-write or
synthesise the file.

---

### Task 3: Data test for the sidecar

**Files:** `tests/test_gwr_hochrhein.py`

- [ ] **Step 1: Write the test**

```python
"""#1489: data/gwr_hochrhein.json -- the GWR year and category per Hochrhein footprint, for era facades."""
import json
import sys
from pathlib import Path

from shapely.geometry import Polygon, shape

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
from era_1952 import _outline_to_game  # noqa: E402
from geo import Frame  # noqa: E402

GWR = ROOT / "data" / "gwr_hochrhein.json"
WORLD = ROOT / "data" / "world_hochrhein.json"
OUTLINE = ROOT / "pipeline" / "ch_outline.geojson"
MIN_MATCH = 0.60   # a floor, not a target: rural OSM sheds and garages often have no register entry


def _load():
    gwr = json.loads(GWR.read_text(encoding="utf-8"))
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    frame = Frame(world["origin"]["lat"], world["origin"]["lon"])
    swiss = _outline_to_game(shape(json.loads(OUTLINE.read_text(encoding="utf-8"))["geometry"]), frame)
    return gwr, world, swiss


def _swiss_ids(world, swiss):
    return {str(b["id"]) for b in world["buildings"] if swiss.contains(Polygon(b["ring"]).centroid)}


def test_gwr_hochrhein_has_the_source_and_row_shape():
    gwr, _, _ = _load()
    assert gwr["source"] == "GWR © BFS"
    assert gwr["buildings"]
    for row in gwr["buildings"].values():
        assert set(row) == {"year", "gkat", "gklas", "period"}


def test_gwr_hochrhein_keys_are_swiss_world_buildings():
    gwr, world, swiss = _load()
    assert set(gwr["buildings"]) <= _swiss_ids(world, swiss)


def test_gwr_hochrhein_matches_most_swiss_buildings():
    gwr, world, swiss = _load()
    swiss_ids = _swiss_ids(world, swiss)
    assert len(gwr["buildings"]) / len(swiss_ids) >= MIN_MATCH
```

- [ ] **Step 2: Run it** — `python -m pytest tests/test_gwr_hochrhein.py -q`, expect green on the file from
  Task 2. If the match test fails, report the measured rate in the PR instead of lowering `MIN_MATCH`.

- [ ] **Step 3: Commit** — `test(data): guard the Hochrhein GWR sidecar (#1489)`

---

### Task 4: Docs and changelog

**Files:** `data/README.md`, `docs/11-pipeline-osm.md`, `CHANGELOG.md`

- [ ] **Step 1: `data/README.md`** — add a table row after `world_hochrhein.json`:

```markdown
| `gwr_hochrhein.json` | Construction year, period, building category and class (`year`, `period`, `gkat`, `gklas`) per Swiss building id of `world_hochrhein.json`, for era facades (#1489). German buildings and Swiss ones without a register point are absent (neutral look). Not loaded by the game. Built by `pipeline/gwr_ch.py join`. | Gebäude- und Wohnungsregister (GWR) © BFS, Open Data (free use, attribution required). |
```

- [ ] **Step 2: `docs/11-pipeline-osm.md`** — after the "Building ages (#530)" paragraph add a paragraph
  "**GWR sidecar (#1489).**" with the two commands from Task 2, the output shape, the oldest-year /
  earliest-period rule, that German buildings are absent, and the measured match count from Task 2
  (`N of 7439`).

- [ ] **Step 3: `CHANGELOG.md`** — under `## [Unreleased]`, in `### Added` (create the subsection if missing),
  newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` **Hochrhein buildings** now know their **construction year** and **building type** from the federal register, the groundwork for old-town and post-war facades.
```

- [ ] **Step 4: Commit** — `docs(data): document the Hochrhein GWR sidecar (#1489)`

---

### Task 5: Full check

**Files:** none (verification only)

- [ ] `cd pipeline && python -m pytest tests/test_gwr_ch.py -q` — green.
- [ ] `python -m pytest tests/test_gwr_hochrhein.py -q` — green.
- [ ] `git status` clean, `cache/` not staged.
