# Tree approach probe skips cliffs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The tree-collision sim tests only pick a tree the car can actually drive into, so a terrain fault elsewhere can't turn them red (#1223).

**Architecture:** Test-only change. `APPROACH_JS` in `tests/test_tree_collision.py` gets a per-step ground check next to its existing `pushAt` check. `APPROACH_FOREST_JS` derives from it unchanged. A new fast test runs the probe against stubbed `window.__TREES` / `window.__mm` on a blank page.

**Tech Stack:** Python pytest + Playwright (Chromium), in-page JS strings.

**Spec:** `docs/superpowers/specs/2026-12-10-tree-approach-probe-no-cliff-design.md`

## Global Constraints

- No game code change (`game.js`, `world.js` untouched). The terrain bug was fixed by `e44b84e` (#1579).
- Step threshold: reject when `|terrain(sample) - terrain(previous sample)| >= 0.5` (metres), samples every 1 m from `x - 25` up to `x - rc - rt - 0.3`, plus one final step from the last sample to the trunk centre `x`.
- Assertions of `test_sim_driveAtATree_stopsInFrontOfTheTrunk` and `test_sim_driveAtAForestTree_stopsInFrontOfTheTrunk` stay as they are.
- No CHANGELOG entry (test-only, nothing a player sees).
- Run Playwright tests in the foreground, never in the background.

## Review Focus

- The trunk-centre step: a tree on a cliff lip has a flat approach and a drop only at `x` itself. Leaving out the final step to `x` would accept exactly the #1223 tree. The new test covers this (its drop is at the trunk).
- A normal slope (≈ 0.065 m per metre on the #1223 tree on `main`) must still pass, or the sim tests lose their tree. Covered by running both sim tests on `main` in Task 1 Step 4.

---

### Task 1: Ground-step check in the approach probe

**Files:**
- Modify: `tests/test_tree_collision.py` (`APPROACH_JS`, lines 26-34; new test after `car_radius`)

**Interfaces:**
- Consumes: `window.__mm.probe(x, z).terrain` (number), `window.__mm.pushAt(x, z)` → `{dx, dz}`, `window.__mm.treeTrunkR(h)`, `window.__TREES` / `window.__FOREST` as `[x, z, h, ...]`.
- Produces: `APPROACH_JS(rc)` → `[x, z, h, rt]` or `null`, same shape as today.

- [ ] **Step 1: Write the failing test** (no `server` fixture, no world load)

```python
# #1223: a tree on a cliff lip (ground drops 20 m at the trunk) is skipped; the next tree on flat ground is picked
CLIFF_STUB_JS = """() => {
  window.__TREES = [[0, 0, 7], [100, 0, 7]];
  window.__mm = {
    treeTrunkR: (h) => 0.06 * h,
    pushAt: () => ({ dx: 0, dz: 0 }),
    probe: (x) => ({ terrain: x >= 0 && x < 50 ? 80 : 100 }),
  };
}"""


def test_approachProbe_treeBehindACliff_isSkipped():
    """#1223: the approach probe never picks a tree the car would fly over: the ground may not step 0.5 m or more."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        page.evaluate(CLIFF_STUB_JS)
        tree = page.evaluate(APPROACH_JS, 1.3)
        b.close()
    assert tree is not None and tree[0] == 100, tree
```

- [ ] **Step 2: Run it to verify it fails**

Run: `python -m pytest "tests/test_tree_collision.py::test_approachProbe_treeBehindACliff_isSkipped" -v`
Expected: FAIL, `AssertionError: [0, 0, 7, 0.42...]` (today's probe picks the cliff tree).

- [ ] **Step 3: Add the ground-step check to `APPROACH_JS`**

Keep the loop and the `pushAt` check. Track the previous sample's terrain, starting at `x - 25`. Each sample is clear only if `pushAt` is clear **and** the step from the previous terrain is `< 0.5`. After the loop, also require `Math.abs(probe(x, z).terrain - previous) < 0.5`. Update the comment above it: "first tree with 25 m of open, step-free ground to its west: pushAt finds nothing on the approach line and the ground never steps 0.5 m (#1223: a cliff lip lets the car fly over the crown)".

- [ ] **Step 4: Run the new test and both sim tests**

Run: `python -m pytest "tests/test_tree_collision.py::test_approachProbe_treeBehindACliff_isSkipped" "tests/test_tree_collision.py::test_sim_driveAtATree_stopsInFrontOfTheTrunk" "tests/test_tree_collision.py::test_sim_driveAtAForestTree_stopsInFrontOfTheTrunk" -v`
Expected: 3 passed (the sim tests take about 2 min with SwiftShader).

- [ ] **Step 5: Run the whole file**

Run: `python -m pytest tests/test_tree_collision.py -v`
Expected: all passed.

- [ ] **Step 6: Commit**

```bash
git add tests/test_tree_collision.py
git commit -m "test(trees): approach probe skips trees behind a cliff (#1223)"
```
