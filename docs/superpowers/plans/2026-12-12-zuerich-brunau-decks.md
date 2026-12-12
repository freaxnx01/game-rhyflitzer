# Zürich Brunau junction deck heights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Brunau junction decks (OSM ways 30166658, 137477226, 137477231) stop reading the neighbouring deck's swissTLM3D height, in the pipeline and in the committed Zürich tiles.

**Architecture:** `pipeline/world_tlm.py` picks a continuous chain of axis readings per piece (Viterbi over each 2 m sample's candidates) instead of the nearest axis per sample. A one-off Python step re-matches the frame's bridge roads from the committed tiles; a Node tool re-resolves and re-bakes only the decks whose `tlm` changed, as #1786 patched tiles in place.

**Tech Stack:** Python 3 + shapely (pipeline, pytest), Node ES modules (`node --test`), the PoC's `js/zuerich-bridges.js`.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-brunau-decks-design.md`

## Global Constraints

- `JUMP_WEIGHT = 2.0` (cost per metre of height jump between consecutive samples); `SAMPLE`, `MATCH_DIST`, `MATCH_COS`, `MATCH_SHARE`, `END_SLACK` unchanged.
- Output format of `tlm` / `tlmUnder` unchanged (`[[t 0.1, y 0.01]]`).
- Do not regenerate the game's `data/world_*.json` or the fixture `tests/fixtures/poc-zuerich/world.json`; `tests/test_world_fingerprint.py` baselines are never re-recorded.
- No full OSM rebuild; only tiles holding a changed deck (or its homed road copy) and `data/index.json` change.
- Tunnel/gallery portal ends are #1590's scope — do not touch them.
- Heavy jobs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` when run on agent-dev.
- CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.

## Review Focus

- A piece that genuinely changes level along one axis (a ramp, 6 % grade) must keep its slope: covered by `test_sloped_axis_keeps_slope` (Task 1).
- A piece whose samples lose all candidates in the middle (gap) must not bridge the gap with a forced chain: `test_gap_restarts_chain` (Task 1).
- Pieces not at Brunau must not change by accident: the repair tool's self-check (Task 3) and the list of changed roads in its output.
- The 65 % share rule still drops pieces with too few matches: existing tests in `pipeline/tests/test_world_tlm.py` stay green.
- A changed deck homed in a different tile than before: the tool re-homes by midpoint with the cut's own rule (Task 3).

---

### Task 1: Continuity-aware TLM matching

**Files:** `pipeline/world_tlm.py`, `pipeline/tests/test_world_tlm.py`

**Interfaces:**
- Produces: `_match_chain(piece: LineString, samples: list[float], axes, tree: STRtree, skip=frozenset()) -> list[tuple[int, float] | None]` — one `(axis index, TLM z)` or `None` per sample; `JUMP_WEIGHT = 2.0`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_world_tlm.py`, using the file's `feature`/`sloped`/`doc`/`world` helpers:

```python
def test_stacked_parallel_decks_keep_own_height():
    # lower axis on z=0 at 310 m, upper axis on z=4 at 318.5 m; the piece runs on z=1, but swerves to z=3 for x 30..40
    piece = [[0.0, 1.0], [30.0, 1.0], [32.0, 3.0], [40.0, 3.0], [42.0, 1.0], [80.0, 1.0]]
    w = world(roads=[("", piece)])
    world_tlm.apply(w, doc([feature("road", "Bruecke", [[(0, 0), (80, 0)]], z=310.0),
                            feature("road", "Bruecke", [[(0, 4), (80, 4)]], z=318.5)]), BASE)
    ys = [y for _, y in w["roads"][0]["tlm"]]
    assert max(ys) - min(ys) < 0.5 and abs(ys[0] - 10.0) < 0.01


def test_sloped_axis_keeps_slope():
    w = world(roads=[("", [[0.0, 0.0], [100.0, 0.0]])])
    world_tlm.apply(w, doc([sloped("road", "Bruecke", [(0, 0, 310.0), (100, 0, 316.0)])]), BASE)
    t = w["roads"][0]["tlm"]
    assert abs(t[0][1] - 10.0) < 0.05 and abs(t[-1][1] - 16.0) < 0.05


def test_gap_restarts_chain():
    # two collinear axes at different heights with a 6 m gap: each half reads its own axis, no forced blend
    w = world(roads=[("", [[0.0, 0.0], [80.0, 0.0]])])
    world_tlm.apply(w, doc([feature("road", "Bruecke", [[(0, 0), (37, 0)]], z=310.0),
                            feature("road", "Bruecke", [[(43, 0), (80, 0)]], z=315.0)]), BASE)
    t = dict(w["roads"][0]["tlm"])
    assert abs(t[20.0] - 10.0) < 0.01 and abs(t[60.0] - 15.0) < 0.01
```

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_world_tlm.py -q` — expected: `test_stacked_parallel_decks_keep_own_height` FAILS (the swerve reads 18.5), the other two pass already (they pin behaviour that must survive).

- [ ] **Step 3: Implement `_match_chain`** in `pipeline/world_tlm.py` and use it in `apply` in place of the per-sample `_match_sample` list comprehension; delete `_match_sample` if unused. Algorithm: split samples into runs of consecutive samples that have ≥ 1 candidate (`_candidates` minus `skip`); per run, Viterbi with state cost = lateral distance and transition cost = `JUMP_WEIGHT * abs(z_b - z_a)`; ties broken by lower axis index for determinism; backtrack to one `(k, z)` per sample. Samples with no candidate stay `None`. Update the module docstring constant list with `JUMP_WEIGHT`.

- [ ] **Step 4: Run** `cd pipeline && python -m pytest tests/test_world_tlm.py tests/test_tlm_structures.py tests/test_tlm_read.py -q` — expected: all pass.

- [ ] **Step 5: Commit** `fix(pipeline): keep a bridge's TLM profile on one deck at stacked junctions (#1789)`

### Task 2: Brunau regression on the real TLM extract

**Files:** `pipeline/tests/fixtures/brunau_decks.json`, `pipeline/tests/test_world_tlm_brunau.py`

**Interfaces:**
- Consumes: `world_tlm.apply(world, doc, base)`, `tlm_structures.load()` (committed `pipeline/tlm_structures.json.gz`).

- [ ] **Step 1: Create the fixture**: from `poc/webgpu-zuerich/data/tiles/*.json`, copy the bridge roads with id 30166658, 137477226, 137477231, 137477236, 179321707, 1296447018, 1296447019, 137881933, 38687027, 78508613 (fields `id, cls, w, layer, bridge, pts`) plus `origin` `{E: 2683375.0097175282, N: 1247374.9992174963}` and `base` 392 into `brunau_decks.json` (a short one-off script, not committed).

- [ ] **Step 2: Write the test**

```python
def test_brunau_decks_have_no_level_jumps():
    fx = json.load(open(FIXTURE))
    w = {"format": "MMW1", "origin": fx["origin"], "sources": [], "railBridges": [], "roads": fx["roads"],
         "anchors": {"landmarks": {}}}
    world_tlm.apply(w, tlm_structures.load(), fx["base"])
    for r in w["roads"]:
        t = r.get("tlm")
        assert t, r["id"]
        steps = [abs(b[1] - a[1]) for a, b in zip(t, t[1:])]
        assert max(steps) <= 1.0, (r["id"], max(steps))
```

- [ ] **Step 3: Run** `cd pipeline && python -m pytest tests/test_world_tlm_brunau.py -q` — expected: PASS (with Task 1). Sanity: `git stash` Task 1's `world_tlm.py` change would make it fail on 30166658/137477226/137477231 (8.2-8.7 m steps) — check once, then restore.

- [ ] **Step 4: Commit** `test(pipeline): Brunau junction decks on the real TLM extract (#1789)`

### Task 3: Repair the committed tiles

**Files:** `pipeline/tiles_tlm.py`, `poc/webgpu-zuerich/tools/rebridge-tiles.mjs`, `tests/poc-zuerich-brunau-decks.test.mjs`, `poc/webgpu-zuerich/data/index.json`, `poc/webgpu-zuerich/data/tiles/5_11.json`

(Other `data/tiles/*.json` the tool reports as changed are part of this task too; at enrichment time all three broken decks are homed in `5_11`.)

**Interfaces:**
- Consumes: `world_tlm.apply`; `resolveBridges(roads, terrainAt)` and `bakePieces({pieces, areas})` from `poc/webgpu-zuerich/js/zuerich-bridges.js`; the tile grid `TILE`, `tileOf`, `tileId` from `js/zuerich-tile-grid.js`; `parseZth` from `js/zuerich-zth.js`; `heightAt` from `js/zuerich-geom.js`.
- Produces: `python pipeline/tiles_tlm.py --tiles poc/webgpu-zuerich/data --out <file>` writing `{"<id>@<x0>,<z0>": {"tlm": [...], "tlmUnder": [...]}}` for roads whose `tlm` changed (key = road id and its first point, 1 decimal); `node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --tlm <file>` rewriting the affected tiles and `index.json`.

- [ ] **Step 1: Write the failing node test** `tests/poc-zuerich-brunau-decks.test.mjs`:

```js
test('Brunau motorway decks have no level jumps in the committed tiles', () => {
  // every baked piece of a motorway/motorway_link road with a point in x -2000..-1500, z 2780..3360
  // over all data/tiles/*.json: no step between consecutive prof samples steeper than 1.0 m per 2 m
  // (|dy| > 1.0 * max(dt, 2) / 2 fails), message names road id and t
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-brunau-decks.test.mjs` — expected: FAIL on 30166658, 137477226, 137477231.

- [ ] **Step 3: Implement `pipeline/tiles_tlm.py`**: load all tiles, collect `roads` with `bridge` (dedupe by key above), build a world dict as in Task 2, `world_tlm.apply` with `tlm_structures.load()` and the base from `data/index.json`, write the changed set, print `changed N of M bridge roads: <ids>` to stderr.

- [ ] **Step 4: Implement `rebridge-tiles.mjs`**: `groundAt(x, z)` reads the `.zth` of the tile containing (x, z) (cache parsed tiles; outside every tile → the coarse grid from `coarse.zth`); road list = all tile roads deduped by key, with the new `tlm`/`tlmUnder` on changed ones; run `resolveBridges(roads, groundAt)`. **Self-check first:** for 20 unchanged pieces (all of `5_11` plus a fixed sample elsewhere) the re-resolved baked piece must equal the committed one (`JSON.stringify` of `bakePieces` output); otherwise throw `reconstruction differs for road <id>` and write nothing. Then, per changed road: replace its baked piece(s) in the home tile (midpoint rule, as `homeBridges` in `js/zuerich-tile-cut.js`), replace `tlm`/`tlmUnder` on its homed road copy, write the tile with the same `JSON.stringify` form the tiler uses, update that tile's byte counts in `index.json`.

- [ ] **Step 5: Run the repair** (agent-dev: under the memory cap from Global Constraints):

```bash
python pipeline/tiles_tlm.py --tiles poc/webgpu-zuerich/data --out "$TMPDIR/brunau-tlm.json"
node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --tlm "$TMPDIR/brunau-tlm.json"
git diff --stat -- poc/webgpu-zuerich/data
```

Expected: the three Brunau ways among the changed ids; only tiles holding changed decks plus `index.json` in the diff. If ids outside the Brunau box change, list them in the README note (Task 4) — they are the same defect elsewhere.

- [ ] **Step 6: Run** `node --test tests/poc-zuerich-brunau-decks.test.mjs tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-bridge-drive.test.mjs tests/poc-zuerich-tile-cut.test.mjs` — expected: all pass.

- [ ] **Step 7: Commit** `fix(poc): Zürich Brunau junction decks at their own height (#1789)`

### Task 4: Docs and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1:** In the README's `## Bridges` section add a short paragraph: deck heights read one continuous chain of swissTLM3D axes per piece (#1789, `JUMP_WEIGHT`), why (stacked parallel decks at Brunau), that the tiles were patched with `pipeline/tiles_tlm.py` + `tools/rebridge-tiles.mjs` (commands as in Task 3 Step 5), the changed road ids, and that deck ends at the Galerie Brunau and the Uetlibergtunnel portal still end open until #1590.
- [ ] **Step 2:** CHANGELOG `[Unreleased]`, newest first, e.g. `` `<timestamp>` Zürich PoC: the **Brunau junction** ramps no longer dip into the deck below — each **deck keeps its own height**. ``
- [ ] **Step 3: Commit** `docs(poc): Brunau deck heights in README and changelog (#1789)`

### Task 5: Full suites

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/*.test.mjs` — expected: all pass.
- [ ] **Step 2:** `cd pipeline && python -m pytest -q` — expected: all pass.
- [ ] **Step 3:** `python -m pytest tests/test_world_fingerprint.py -q` — expected: pass, no baseline touched.
