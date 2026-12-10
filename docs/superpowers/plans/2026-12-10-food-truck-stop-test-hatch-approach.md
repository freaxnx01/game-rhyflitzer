# Food truck stop test: road-side approach Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_truck_stops_the_car` drives at the food truck from its clear road (hatch) side and proves the truck itself stops the car (#1238).

**Architecture:** Test-only change in `tests/test_food_truck.py`. The start point and heading come from the anchor's `rot`. The test checks that the line to the truck is clear before it drives, and it measures the stop along the approach axis.

**Tech Stack:** Python pytest + Playwright (Chromium, swiftshader), `window.__mm.sim` / `window.__mm.wallRoleAt`.

**Spec:** `docs/superpowers/specs/2026-12-10-food-truck-stop-test-hatch-approach-design.md`

## Global Constraints

- No game code change: `game.js`, `world.js` and the data files stay as they are. The red on `main` was fixed by `e44b84e` (#1579/#1628).
- Start 25 m out along the hatch-side normal `n = (sin rot, −cos rot)`, `rot = TRUCK.get("rot") or 0`. Drive at the centre at 12 m/s for 3 s.
- Pass: `wallRoleAt(start, centre) == "hall"`, `−5 < along < 0`, `speed < 1`. Measured on `main`: `along = −2.5`, `speed = 0.05`.
- No CHANGELOG entry (test-only, nothing a player sees).
- Run Playwright tests in the foreground, never in the background. Commit and push before the slow verification.

## Review Focus

- **A truck without a collider must turn the test red.** The old test missed this because a farmhouse stopped the car. Task 1 Step 3 proves it by mutation: remove the truck's `addOBB` temporarily.
- **A new building between the start and the truck** must fail on the precondition with a clear message, not pass on the wrong obstacle. This is the `wallRoleAt == "hall"` assert in Step 1.
- **A changed anchor heading:** the start point is derived from `rot`, so it follows the anchor. No extra test needed.

---

### Task 1: Hatch-side approach in `test_truck_stops_the_car`

**Files:**
- Modify: `tests/test_food_truck.py` (`test_truck_stops_the_car`, lines 46-54; add `import math`)

**Interfaces:**
- Consumes: `TRUCK = {"x", "z", "rot", ...}` from `_anchor()`; `open_page(p, server)`; `window.__mm.wallRoleAt(x, z, tx, tz)` → role string or `null`; `window.__mm.sim(x, z, th, v, secs)` → `{x, z, y, th, speed, bridge}`.
- Produces: nothing used elsewhere.

- [ ] **Step 1: Rewrite the test**

```python
@needs_truck
def test_truck_stops_the_car(server):
    """#1238: driving at the truck from 25 m out on its hatch (road) side at 12 m/s for 3 s, the truck itself must stop
    the car in front of its centre. The old due-east approach hit a farmhouse 3 m after the start (fac_farm_1), so it
    passed with or without the truck. Measured on main 2026-12-10: along -2.5 m, speed 0.05."""
    x, z, rot = TRUCK["x"], TRUCK["z"], TRUCK.get("rot") or 0
    nx, nz = math.sin(rot), -math.cos(rot)            # hatch-side normal (local -z)
    sx, sz, th = x + 25 * nx, z + 25 * nz, math.atan2(-nz, -nx)
    with sync_playwright() as p:
        br, page = open_page(p, server)
        role = page.evaluate(f"() => window.__mm.wallRoleAt({sx}, {sz}, {x}, {z})")
        r = page.evaluate(f"() => window.__mm.sim({sx}, {sz}, {th}, 12, 3)")
        br.close()
    assert role == "hall", f"something stands between the start and the truck: {role}"
    along = (r["x"] - x) * -nx + (r["z"] - z) * -nz   # > 0 = past the centre
    assert -5 < along < 0, (along, r)
    assert r["speed"] < 1, r
```

- [ ] **Step 2: Run it on the branch**

Run: `python -m pytest "tests/test_food_truck.py" -v` (foreground, about 2–3 min)
Expected: both tests PASS.

- [ ] **Step 3: Mutation check: without the collider the test is red**

Temporarily delete the line `addOBB(x, z, 7.1, 2.4, rot, b + 3);` in `foodTruck()` (`game.js`, `grep -n "addOBB(x, z, 7.1" game.js`). Then run `python -m pytest "tests/test_food_truck.py::test_truck_stops_the_car" -v`.
Expected: FAIL on the `along` assert (the car drives through the truck). Then restore it with `git checkout game.js` and check that `git status` shows only `tests/test_food_truck.py` changed.

- [ ] **Step 4: Commit**

```bash
git add tests/test_food_truck.py
git commit -m "test(world): drive at the food truck from its road side (#1238)"
```

The PR body says `Closes #1238`.
