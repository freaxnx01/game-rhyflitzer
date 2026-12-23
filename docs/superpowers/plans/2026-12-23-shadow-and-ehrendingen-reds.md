# Shadow Tests and Ehrendingen Woods Implementation Plan (#2550)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The five red tests in `tests/test_shadow.py` and `test_ehrendingen_has_its_osm_woods` are green again, each fixed at its cause.

**Architecture:** The shared hand-layout test helpers keep the menu tour from starting, so the parked car and its shadow are on screen as the tests expect. In the game, the planned Rhine crossings exist only in the region that has them, so they no longer mark trees in Ehrendingen as cleared.

**Tech Stack:** Vanilla JS (`game.js`), Python 3.12, pytest, Playwright sync API.

**Spec:** `docs/superpowers/specs/2026-12-23-shadow-and-ehrendingen-reds-design.md`

## Global Constraints

- Pipeline agents never start a browser (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the RED/GREEN evidence for the browser tests; say so in the PR body.
- Do not weaken, skip or delete an assertion.
- Do not touch `attract.js`, `shadow.js`, `drawShadow`, or the other test files that define their own `open_hand`.
- Do not edit any file in `tests/world_fingerprint/` by hand and do not loosen `tests/test_world_fingerprint.py`. Only a recording on a GPU browser changes a baseline (Task 3).
- No `CHANGELOG.md` entry (nothing changes for the player). No new package. No change to `.github/workflows/`.
- PR body: `Closes #2550`.

## Review Focus

- Hochrhein keeps its crossings: its cleared trees, field bands and future mode are unchanged. Pinned by the unchanged Hochrhein baselines in `tests/test_world_fingerprint.py`, which the PR's CI runs.
- The hand-traced layout (`L` is null, region Hochrhein) still has no crossing corridors. Pinned by the unchanged `hand` baseline.
- A player-made world (`?world=`) has no crossings. `tourFor` returns null for generated regions, pinned in `tests/future.test.mjs`.
- A missing tracks file raises no page error. Pinned by `errors == []` in the tests that use `open_hand_query`.

---

### Task 1: The hand-layout helpers keep the menu tour out

**Files:** `tests/test_vehicles.py`

**Interfaces:**
- Consumes: nothing.
- Produces: `ATTRACT_ROUTE` in `tests/test_vehicles.py`. The signatures of `open_hand(p, server)` and `open_hand_query(p, server, query, block=())` do not change.

The failing tests already exist: `test_shadow_is_sized_from_the_car`, `test_shadow_lies_on_the_ramp`, `test_the_quad_rolls_with_the_ground`, `test_a_ground_step_beside_the_car_does_not_tilt_the_shadow` and `test_the_shadow_stays_under_the_car_far_from_the_origin` (RED: Tests run 51184968004 on main).

- [ ] **Step 1: Add the constant below `MMH_ROUTE`**

```python
ATTRACT_ROUTE = "**/data/attract-hochrhein.json"   # #2550: without its tracks the menu tour never starts; it hides the parked car and its shadow, which these tests measure
```

- [ ] **Step 2: Block it in `open_hand` and in `open_hand_query`**

In both functions, directly after the existing `page.route(MMH_ROUTE, ...)` line and so before `page.goto`:

```python
    page.route(ATTRACT_ROUTE, lambda r: r.fulfill(status=404, body=""))
```

- [ ] **Step 3: Check that the importing tests still collect**

Run: `python3 -m pytest --collect-only -q tests/test_vehicles.py tests/test_shadow.py tests/test_car_look.py tests/test_wheels.py tests/test_hatchback.py`
Expected: exit code 0, no collection errors. Do not run the tests themselves here.

- [ ] **Step 4: Commit**

```bash
git add tests/test_vehicles.py
git commit -m "fix(tests): keep the menu tour out of the hand-layout helpers (#2550)"
```

### Task 2: The Rhine crossings exist only in their own region

**Files:** `game.js`, `tests/test_region.py`

**Interfaces:**
- Consumes: `tourFor(region)` from `future.js` (null for Ehrendingen and for generated worlds), `RHINE_CROSSINGS` from `rheinquerung.js`. Both are already imported in `game.js`.
- Produces: `REGION_CROSSINGS` in `game.js`, an array of crossings, empty where the region has none.

- [ ] **Step 1: Extend the woods test**

In `test_ehrendingen_has_its_osm_woods`, insert this line between the `polys` assertion and the `trees` assertion. Leave the existing assertions as they are.

```python
    assert f["cleared"] == 0, f   # #2550: the planned Rhine crossings are Hochrhein's; none of Ehrendingen's trees gives way to one
```

RED evidence: run 51184968004 reports 24172 solid trunks and 24165 trees, so `cleared` is 7 on main.

- [ ] **Step 2: Add the constant and use it for the field bands**

Replace the `FIELD_BANDS` line (`game.js:982`, below the `// #2111` comment) with:

```js
const REGION_CROSSINGS = L && tourFor(REGION) ? RHINE_CROSSINGS : [];   // #2550: the crossings are Hochrhein coordinates -- in another region the same numbers lie in its woods
const FIELD_BANDS = REGION_CROSSINGS.flatMap((c) => crossingFieldBands(c));
```

`tourFor` already returns null for a generated region, so the old `!REGION.generated` check is covered.

- [ ] **Step 3: Use it in the two corridor checks**

`game.js:1932` and `game.js:1937` become (keep the comments around them):

```js
const crossingNear = (x, z, pad = CROSSING_CFG.treeClear) => REGION_CROSSINGS.some((c) => crossingCorridor(c, x, z, pad));
```

```js
const crossingClears = (b) => !!b.rect && REGION_CROSSINGS.some((c) => crossingClearsRect(c, b.rect));
```

Leave the `RHINE_CROSSINGS` loops in `futureCrossings` alone: `futureBuild` returns early without a tour.

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: 0 failures.

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_region.py
git commit -m "fix(world): the planned Rhine crossings clear trees only in the Hochrhein (#2550)"
```

### Task 3: Hand over the Ehrendingen fingerprint recording

**Files:** none (hand-off to the maintainer)

Task 2 puts 7 trees back into their tile meshes, so `tests/test_world_fingerprint.py::test_ehrendingen` is red in the PR until its baseline is recorded again. That needs a GPU browser, which the pipeline does not have.

- [ ] **Step 1: Say it in the PR body**

Add a section `## Before merge (needs a GPU browser)` that states:

- `test_world_fingerprint.py::test_ehrendingen` is expected to be red until the baseline is recorded again. Reason: the 7 trees moved from the "cleared" group to their tiles.
- The commands, on the PR branch with `PW_CDP_ENDPOINT` set:

```bash
RECORD_WORLD_FINGERPRINT=1 python3 -m pytest tests/test_world_fingerprint.py::test_ehrendingen -q
RECORD_WORLD_FINGERPRINT=2 python3 -m pytest tests/test_world_fingerprint.py::test_ehrendingen -q
git diff --stat tests/world_fingerprint/
```

- Check before committing: only `ehrendingen.json` changed, only `geo/` keys differ (no `point/` or `row/` key), and `"unstable"` is still empty.
- Every other baseline must stay green without recording. A diff in a Hochrhein or `hand` baseline is a bug in Task 2.

- [ ] **Step 2: Leave that one test red**

Do not try to make `test_ehrendingen` green in a self-fix run. Any other red test is fixed in the PR. If `test_ehrendingen_has_its_osm_woods` now fails at its last assertion (`on_road == 0`), which was never reached while it failed earlier, report the number in the PR instead of changing the assertion.
