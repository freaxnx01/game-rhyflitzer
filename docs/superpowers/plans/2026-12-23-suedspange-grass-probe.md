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
    main menu's tour can switch to 1952 while a test probes."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        page.wait_for_function("() => window.__mm.sim && window.__mm.era && window.__mm.grassOverRoad", timeout=240000)
        page.click("#startbtn", timeout=180000)
        today = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate("() => window.__mm.grassOverRoad(100, 'Südspange')")
        errors = page.errors
        br.close()
    assert errors == [], errors
    assert today["done"] >= 60 and today["bad"] == 0, today   # measured 66 of 66 on 2026-12-22, grass 3.5 cm or more below
    assert past["done"] == today["done"] and past["bad"] == 0, past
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

In the PR's `Tests` run all four tests of `tests/test_suedspange.py` pass. Name that run in the PR body. `test_smoke.py::test_grass_and_fields_stay_below_the_road[osm]` (#1292) and `test_road_scan.py` (#1274) are red on `main` already and are not part of this PR.
