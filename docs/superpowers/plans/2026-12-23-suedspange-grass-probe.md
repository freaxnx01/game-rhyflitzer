# Südspange Grass Probe Implementation Plan (#1253)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `__mm.grassOverRoad` sees roads drawn in the time layer, so `test_real_route_names_ground_and_underpass` is green again.

**Architecture:** The Südspange is `modern`, so it is drawn in `ERA.mesh.roadOsm`, which the hook does not raycast. The hook gets the same mesh rule `rolesTopAt` has since #1269: `MESH[role]` plus `ERA.mesh[role]`, whatever layer is shown.

**Tech Stack:** Vanilla ES modules, three.js (vendored), pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-suedspange-grass-probe-design.md`

## Global Constraints

- Test hook only: no change to terrain, roads, world data or `tests/road_scan_known.json`.
- Do not change any existing assertion or limit in `tests/test_suedspange.py` or `tests/test_smoke.py`; the hook's 0.005 m limit stays.
- No CHANGELOG entry: nothing changes for the player (as in #1269).
- Pipeline agents do not run Playwright (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence. It selects `test_suedspange.py` because this plan edits that file; `game.js` alone would not select it.

## Review Focus

- The main menu's tour can switch to 1952 while a test probes (`attract.js:18`), so the result must not depend on the layer shown: do not add an `ERA.group.visible` check. Pinned by the new test in Task 1.
- The hand-traced world has no time-layer road or grass meshes: missing roles must be filtered out. `filter(Boolean)` does it. The existing `test_grass_and_fields_stay_below_the_road[hand]` covers it, but a `game.js` change does not select that test in the PR: only the full run does.
- The widening reaches every modern road over the full map, not only the Südspange, and the smoke test's `[osm]` case (hard-assert, no tolerance) is red on `main` as #1292 and not selected by a `game.js` diff either. Task 1's test therefore also runs that smoke test's unfiltered sample and fences it at the measured #1292 state (`bad <= 2`, `worst < 0.03`, measured 3,995 of 3,999 done in run 51197495369), so the PR's `Tests` run demonstrates the widened scan's full-map result itself.

---

### Task 1: grassOverRoad reads the time layer

**Files:** `game.js`, `tests/test_suedspange.py`

**Interfaces:**
- Consumes: `MESH`, `ERA.mesh` (`game.js`); `open_page(p, server)` and `needs_suedspange` (`tests/test_suedspange.py`).
- Produces: `__mm.grassOverRoad(pct = 10, only = null)` with the same signature and result fields `{ worst, bad, done, marksSeen, marksBelow, spots }`.

- [ ] **Step 1: Write the failing test** at the end of `tests/test_suedspange.py`

```python
@needs_suedspange
def test_grass_probe_reads_the_time_layer(server):
    """#1253: the Südspange is a modern road, drawn in the time layer. The probe finds it whatever layer is shown: the
    main menu's tour can switch to 1952 while a test probes. The unfiltered run takes the smoke test's own sample
    (test_grass_and_fields_stay_below_the_road, red on main as #1292), so the PR also shows what the widened mesh set
    does over the full map, not only over the Südspange."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        page.wait_for_function("() => window.__mm.sim && window.__mm.era && window.__mm.grassOverRoad", timeout=240000)
        page.click("#startbtn", timeout=180000)
        today = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        full = page.evaluate("() => window.__mm.grassOverRoad(10)")   # before the era toggle: today's world, like the smoke test
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        errors = page.errors
        br.close()
    print(full)
    assert errors == [], errors
    assert today["done"] >= 60 and today["bad"] == 0, today   # measured 66 of 66 on 2026-12-22, grass 3.5 cm or more below
    assert past["done"] == today["done"] and past["bad"] == 0, past
    # the smoke test's [osm] sample, measured with the widened set on 2026-12-22 (run 51197495369): 3,995 of 3,999 done,
    # 1,383 of the probes on modern roads the MESH-only set never reached, bad only at an unnamed non-modern road
    # (-2183, -537; 1.9 cm over) and Leimatt (-3747, 945; 1.0 cm over, the design doc's spot). That test is red on
    # main at 6 bad and 0.258 m worst (#1292), so the widened scan leaves it no redder -- whatever still fails it is
    # #1292's to clear. The fence fails only on a third spot or a worse one; clearing the two known ones keeps it green.
    assert full["done"] >= 2000 and full["bad"] <= 2 and full["worst"] < 0.03, full
```

- [ ] **Step 2: RED evidence**

The existing `test_real_route_names_ground_and_underpass` is already red on `main` with `done: 0` (run 51196094042), and the new test fails the same way on `today["done"] >= 60`. With a GPU browser (`PW_CDP_ENDPOINT` set) confirm it: `python -m pytest "tests/test_suedspange.py::test_grass_probe_reads_the_time_layer"`. In the pipeline, do not run it.

- [ ] **Step 3: Fix the hook** in `game.js`, `window.__mm.grassOverRoad` (line 7039). Replace its first line

```js
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), road = [MESH.road, MESH.roadOsm, MESH.motorway].filter(Boolean), green = [MESH.grass, MESH.field, MESH.meadow].filter(Boolean);
```

with

```js
  const drawn = (roles) => roles.flatMap((r) => [MESH[r], ERA.mesh[r]]).filter(Boolean);   // #1253: a modern road (the Südspange) is drawn in the time layer; read whatever layer is shown, as in rolesTopAt
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), road = drawn(['road', 'roadOsm', 'motorway']), green = drawn(['grass', 'field', 'meadow']);
```

Nothing else in the function changes.

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: 0 failures.

- [ ] **Step 5: Commit and push**

```bash
git add game.js tests/test_suedspange.py
git commit -m "fix(test-hooks): grassOverRoad also reads the time-layer meshes (#1253)"
git push
```

- [ ] **Step 6: GREEN evidence**

In the PR's `Tests` run all four tests of `tests/test_suedspange.py` pass. Name that run in the PR body. The time-layer test's unfiltered run is the smoke test's own sample, fenced at the measured #1292 state, so that run also demonstrates the widened scan over the full map. `test_smoke.py::test_grass_and_fields_stay_below_the_road[osm]` (#1292) and `test_road_scan.py` (#1274) are red on `main` already and are not part of this PR.
