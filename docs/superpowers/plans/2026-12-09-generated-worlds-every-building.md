# Generated worlds keep every building: Implementation Plan (#1620)

**Goal:** generated worlds pass `house_dist=None` (every building), `PIPELINE_VERSION` becomes `"2"`.
**Spec:** `docs/superpowers/specs/2026-12-09-generated-worlds-every-building-design.md`
**Architecture:** change two defaults in `pipeline/region.py`, one CLI default in `pipeline/osm.py`, bump the version, update tests and docs. `world_buildings.build` already supports `None` (#1555).

## Global Constraints

- Buildless client: no change in `game.js`, `world.js`, `index.html`.
- Do **not** touch `world_buildings.build`, `service/rhyflitzer_api/*` or `service/requirements.lock`.
- Landing order: this issue owns the `PIPELINE_VERSION` bump. #1624 and #1619 do not bump it. If `PIPELINE_VERSION` is already `"2"` on `main` when you start, skip the bump step and say so in the PR.
- Run only pipeline and service tests: `pipeline/.venv/bin/python -m pytest pipeline/tests/test_region.py pipeline/tests/test_buildings.py pipeline/tests/test_frame.py -q`, then `pipeline/tests/` fully, then `service/tests/` fully. No Playwright (no client change).
- Add a `CHANGELOG.md` entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, written for players.

## Task 1: defaults and version (TDD)

**Files:** `pipeline/region.py`, `pipeline/osm.py`, `pipeline/tests/test_region.py`, `pipeline/tests/test_frame.py` (only if it reads the constant)

- [ ] **Step 1: write the failing tests** in `pipeline/tests/test_region.py`. Replace the parameter list of `test_region_build_world_house_dist` and the CLI test:

```python
@pytest.mark.parametrize("kwargs,expected", [({}, None), ({"house_dist": 30.0}, 30.0)])
def test_region_build_world_house_dist(tmp_path, monkeypatch, kwargs, expected):
    """#1620: generated worlds keep every building by default (house_dist None); an explicit house_dist still applies the street rule."""
    ... # body unchanged


@pytest.mark.parametrize("flag", [[], ["--all-buildings"]])
def test_osm_world_cli_keeps_every_building(monkeypatch, flag):
    """#1620: `osm.py world` keeps every building with or without the legacy --all-buildings flag."""
    ... # body unchanged, assert captured["house_dist"] is None


def test_pipeline_version_is_2():
    """#1620: the 30 m rule was dropped, so every frame gets a new world id."""
    assert region.PIPELINE_VERSION == "2"
```

Keep the existing bodies; only the parametrization, docstrings, the assertion `captured["house_dist"] is None` and the new test change.

- [ ] **Step 2: run, expect failure**: `pipeline/.venv/bin/python -m pytest pipeline/tests/test_region.py -q -k "house_dist or every_building or version_is_2"` (3 failures).

- [ ] **Step 3: implement.**
  - `pipeline/region.py:27`: `PIPELINE_VERSION = "2"`.
  - `pipeline/region.py:123` and `:140`: `house_dist: float | None = None`.
  - `pipeline/region.py` docstring of `build_world`: "house_dist: None (default) keeps every building (#1620); a number keeps buildings within that many metres of a street (plus big and public ones)".
  - `pipeline/osm.py:224`: `house_dist=None`.
  - `pipeline/osm.py:268`: `--all-buildings` keeps `action="store_true"`; set its help to "no-op since #1620 (generated worlds keep every building); kept so older commands work".

- [ ] **Step 4: run** the three commands from Global Constraints; all green. If a golden or count test in `pipeline/tests/` changed because `region.build_world` now keeps more buildings, fix its expected number to the new value and say which test in the PR (the cause is the intended default, not a bug). `test_region_real.py` skips without the cached Ehrendingen extract.

- [ ] **Step 5: commit** `fix(region): generated worlds keep every building, no 30 m street rule (#1620)`.

## Task 2: docs and changelog

**Files:** `docs/11-pipeline-osm.md`, `docs/12-project-glossary.md`, `poc/webgpu-zuerich/README.md`, `service/README.md`, `CHANGELOG.md`

- [ ] **Step 1:** `docs/12-project-glossary.md:95` "Building selection": add that generated worlds (`region.build_world`) keep every building (#1620); the 30 m rule stays for hand-made regions (`osm.py build --house-dist`).
- [ ] **Step 2:** `docs/11-pipeline-osm.md` (generated-world section near the `region.py` description, ~line 326): one sentence, `house_dist=None` by default, `PIPELINE_VERSION` 2 since #1620; < 20 m² and SKIP types still dropped.
- [ ] **Step 3:** `poc/webgpu-zuerich/README.md:222-228`: the PoC command still works; change the sentence "A generated world keeps only buildings within 30 m ... (the PoC only, the game's worlds keep the rule)" to say that since #1620 every generated world keeps every building and `--all-buildings` is a no-op.
- [ ] **Step 4:** `service/README.md` "Rebuild gallery worlds after a pipeline fix": add a short note that #1620 bumped `PIPELINE_VERSION` to 2, so pinned gallery worlds keep their old ids and content; re-add them with `gallery.py add <new-id> ...` after the new id has been built (POST `/api/jobs` with the same bbox).
- [ ] **Step 5:** `CHANGELOG.md` under `[Unreleased]`, newest first, e.g. `- \`<timestamp>\` Newly generated maps now show **every building**, also houses on footpaths and in the second row, so residential quarters have no more **gaps**.`
- [ ] **Step 6: commit** `docs(region): generated worlds keep every building (#1620)`.

## Task 3: verify and rollout notes (no code)

- [ ] **Step 1:** full `pipeline/tests/` and `service/tests/` green (commands above).
- [ ] **Step 2:** optional, on `agent-jobs` only (never on the shared box): build world `2601500,1194750,2605500,1198750` with `python pipeline/osm.py world --lv95 2601500 1194750 2605500 1198750 --extract <switzerland.osm.pbf> --out out/belp` and confirm `world.json` buildings is about 5560 and `params.houseDist` is `null`.
- [ ] **Step 3:** PR body states: the measured +466 buildings (+9.2 %), the id change, and the rollout: rebuild and restart `rhyflitzer-api` and `rhyflitzer-worker` images; new requests then build under the new id; gallery worlds are re-added by the operator; after the rebuild the maintainer checks Belp (Kehrsatz) on a phone for fps.

## Self-review

- Spec acceptance criteria 1-5 map to Task 1 steps 1-4 and Task 2.
- No placeholder steps; no client files touched.
