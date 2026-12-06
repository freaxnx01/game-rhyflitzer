# Hochrheinbahn construction rail (#1421): implementation plan

**Goal:** `pipeline/world_rail.py` `build()` keeps `railway=construction` ways that are a line in use or about to be (`construction=rail` or `usage=main|branch`), so the German Hochrheinbahn returns to the world after the rebuild.

**Spec:** `docs/superpowers/specs/2026-12-06-hochrheinbahn-construction-rail-design.md`.

## Global Constraints

- Only `pipeline/world_rail.py`, `pipeline/tests/test_rail.py` and one doc sentence change. No change to `osm_read.py`, `osm.py`, `world_fields.py`.
- Never the public Overpass API. Do not rebuild or edit `data/world_hochrhein.json`: the regional `.osm.pbf` is not on this box.
- Tests: `cd pipeline && ./.venv/bin/python -m pytest tests/test_rail.py -q`, then `./.venv/bin/python -m pytest -q` (pipeline only; the golden test skips without the pbf). Foreground. Never the browser suite.
- No CHANGELOG line in this PR: the player-visible change lands with the world rebuild (Task 4). Never `git cliff -o`.
- PR body says `Refs #1421`, not `Closes` (the data rebuild is still open).

### Task 1: failing tests

**Files:** modify `pipeline/tests/test_rail.py` (append).

- [ ] **Step 1: write the failing tests**

```python
def test_construction_with_usage_main_or_branch_is_a_track():
    rail, _ = RL.build([way(1, {"railway": "construction", "usage": "main"}, [(0, 0), (10, 0)]),
                        way(2, {"railway": "construction", "usage": "branch"}, [(0, 20), (10, 20)])], CLIP)
    assert rail == [[[0.0, 0.0], [10.0, 0.0]], [[0.0, 20.0], [10.0, 20.0]]]


def test_construction_rail_tag_is_a_track():
    rail, _ = RL.build([way(1, {"railway": "construction", "construction": "rail"}, [(0, 0), (10, 0)])], CLIP)
    assert len(rail) == 1


def test_construction_without_a_hint_and_proposed_stay_out():
    rail, bridges = RL.build([way(1, {"railway": "construction"}, [(0, 0), (10, 0)]),
                              way(2, {"railway": "construction", "usage": "industrial"}, [(0, 5), (10, 5)]),
                              way(3, {"railway": "proposed", "usage": "main"}, [(0, 9), (10, 9)])], CLIP)
    assert rail == [] and bridges == []


def test_construction_bridge_goes_to_rail_bridges():
    rail, bridges = RL.build([way(1, {"railway": "construction", "usage": "main", "bridge": "yes"}, [(0, 0), (30, 0)])], CLIP)
    assert rail == [] and bridges == [{"pts": [[0.0, 0.0], [30.0, 0.0]], "layer": 1}]
```

- [ ] **Step 2: run, expect failures.** `cd pipeline && ./.venv/bin/python -m pytest tests/test_rail.py -q`: the first, second and fourth new tests fail (way dropped); the third and all existing tests pass.

### Task 2: the predicate

**Files:** modify `pipeline/world_rail.py`.

- [ ] **Step 1: add `is_track` above `build`**

```python
def is_track(tags) -> bool:
    """A running line. `railway=construction` counts when it is a main/branch line or tagged `construction=rail`:
    OSM tags the Hochrheinbahn that way while DB electrifies it (#1421)."""
    kind = tags.get("railway")
    if kind == "rail":
        return True
    if kind != "construction":
        return False
    return tags.get("construction") == "rail" or tags.get("usage") in ("main", "branch")
```

In `build()` replace `if w.tags.get("railway") != "rail":` with `if not is_track(w.tags):`. Leave the rest unchanged. Adjust the module docstring to say track polylines include construction lines in use.

- [ ] **Step 2: run** `./.venv/bin/python -m pytest tests/test_rail.py -q`, then `./.venv/bin/python -m pytest -q`. All green. If a test still fails after 3 attempts, stop and explain.

### Task 3: docs and PR

**Files:** modify `docs/11-pipeline-osm.md` (the **Roads** paragraph, after the "Railway bridges (...)" sentence, near line 97).

- [ ] **Step 1:** Add one sentence: "`rail` also takes `railway=construction` ways tagged `construction=rail` or `usage=main|branch` (the Hochrheinbahn on the German bank while DB electrifies it, #1421); bridges among them behave like any rail bridge."
- [ ] **Step 2:** Commit `fix(world): keep railway=construction main lines as rail (#1421)` on a branch, push, open the PR with `Refs #1421`. Do not touch `data/`.

### Task 4: manual rebuild (human, on odroid-plus-pve; not part of the agent PR)

Per `docs/11-pipeline-osm.md` lines 42-57 and 107:

- [ ] Cut `hochrhein.osm.pbf` (`osm.py cut --pbf-dir ... --out cache/osm/hochrhein.osm.pbf`) in a throwaway LXC on odroid-plus-pve; copy it to `pipeline/cache/osm/`.
- [ ] Rebuild under the cap: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 ./.venv/bin/python osm.py build --pbf cache/osm/hochrhein.osm.pbf --mmh ../data/terrain_hochrhein.mmh --out ../data/world_hochrhein.json --fields cache/lwb/hochrhein.geojson --dsm-heights cache`, then `road_profiles.py` and, if the world carries `era`, `era_fields.py`, as the doc lists them. Exit 137: use the LXC, never raise the cap.
- [ ] Verify: every previous Swiss `rail` piece (z >= 42) is still present and unchanged; new pieces appear with z < 42 along the German bank, one near Bahnhof Bad Säckingen (w25049518); review the `railBridges` diff.
- [ ] Commit the rebuilt world in its own PR with a CHANGELOG line (local time, 1-3 bold keywords, e.g. the **Hochrheinbahn** past **Bahnhof Bad Säckingen** gets its **tracks**) and `Closes #1421`.
