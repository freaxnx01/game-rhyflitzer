# field_depth: Wait for the Heli Camera Implementation Plan (#925)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_no_meadow_through_the_cereal_field_from_the_helicopter` measures from the arrived chase camera, so it is deterministic.

**Architecture:** This is a test-only change. Between the `flySim` loop and the projection `page.evaluate`, wait until `__mm.fly().cam` sits at the chase offset (16 m behind, 6 m above).

**Tech Stack:** pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-field-depth-wait-for-camera-design.md`

## Global Constraints

- Change only `tests/test_field_depth.py`. Do not touch game.js or heli.js.
- Keep both assertions as they are (`n >= 40`, `meadow / n < 0.01`).
- Poll and don't sleep: `page.wait_for_function(..., timeout=120000)`.
- Run Playwright in the foreground. Commit and push before verifying.

## Review Focus

- **The heli drifts while it waits:** after `flySim` releases the keys the heli hovers, and the camera follows. The arrival predicate is relative to the heli, so drift does not break it.

---

### Task 1: Wait for the camera before measuring

**Files:**
- Modify: `tests/test_field_depth.py:117-119` (after the `assert st["on"] and st["y"] > 300, st` line)

**Interfaces:**
- Consumes: `window.__mm.fly()` → `{ x, y, z, cam: { x, y, z }, ... }` (`game.js:5850`).

- [ ] **Step 1: Add the arrival wait** straight after `assert st["on"] and st["y"] > 300, st`:

```python
        # #925: flySim moves only the physics; the chase camera eases in the render loop -- measure from where it arrives
        arrived = ("() => { const f = window.__mm.fly(), d = Math.hypot(f.x - f.cam.x, f.z - f.cam.z);"
                   " return d > 15 && d < 17 && Math.abs(f.cam.y - (f.y + 6)) < 1; }")
        page.wait_for_function(arrived, timeout=120000)
```

- [ ] **Step 2: Run the test three times**

Run: `python3 -m pytest -q tests/test_field_depth.py::test_no_meadow_through_the_cereal_field_from_the_helicopter --count 3` (or run it three times if pytest-repeat is missing)
Expected: PASS every time; the printed samples are near `{'n': ~127, 'meadow': 0, 'projected': ~130}`.

- [ ] **Step 3: Run the whole file:** `python3 -m pytest -q tests/test_field_depth.py`. Expected: all pass.

- [ ] **Step 4: Commit + push**

```bash
git add tests/test_field_depth.py
git commit -m "test(field-depth): measure after the heli camera arrives (#925)"
git push
```
