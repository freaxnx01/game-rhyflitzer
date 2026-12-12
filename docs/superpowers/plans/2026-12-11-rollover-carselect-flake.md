# Rollover car-select test flake (#1643) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_choose_car_after_a_rollover_shows_an_upright_car_with_all_its_wheels` builds and tips the Wobbler every run.

**Architecture:** The test races `assets/hatchback.glb`: when it arrives after the test built the Wobbler through `__mm.setVehicle`, `vehicleLoaded` (`game.js:7326`) swaps the chosen hatchback back in, which has no `tip` table, so it never tips. Wait for the start car first with the file's existing `wait_for_the_start_car`, and assert the built vehicle is the Wobbler so a future swap fails with a clear message.

**Tech Stack:** Python pytest + Playwright (sync API), headless Chromium/swiftshader.

**Spec:** `docs/superpowers/specs/2026-12-11-rollover-carselect-flake-design.md`

## Global Constraints

- Change only `tests/test_carselect.py`. No game code (`game.js` behaviour is correct for players).
- No CHANGELOG entry, because players see no change.
- Leave `tests/test_wobbler_model.py` alone (out of scope; noted in the issue's Consequences).

## Review Focus

- The hatchback model arriving after the Wobbler is built: covered by construction, since the test now waits for it to be `ready`/`failed` before building the Wobbler.
- The hatchback model failing to load: `wait_for_the_start_car` also accepts `'failed'`; the compact stays chosen, no later swap, the Wobbler stays built.
- A future change that swaps the car at Start: the new `built == 'wobbler'` assertion reports it first.

---

### Task 1: Wait for the start car and assert the Wobbler is built

**Files:** `tests/test_carselect.py`

**Interfaces:**
- Consumes: `wait_for_the_start_car(page)` (`tests/test_carselect.py:54`), `window.__mm.vehicle()` (returns a clone of the built `VEH`; `.gltf.id` is the glTF model id, absent for non-glTF cars).
- Produces: nothing used elsewhere.

- [ ] **Step 1: Add the vehicle assertion (the check that names the failure)**

In `test_choose_car_after_a_rollover_shows_an_upright_car_with_all_its_wheels`, read the built vehicle directly before the `tipSim` call and assert it first:

```python
        built = page.evaluate("() => window.__mm.vehicle().gltf?.id")   # #1643: a late hatchback.glb swaps the chosen car back in
        tip = page.evaluate("() => window.__mm.tipSim(40, 1.3, ['KeyD'])")      # held fast corner: it falls onto its side
        ...
    assert built == "wobbler", f"#1643: the start car's model swapped in over the wobbler: {built}"
    assert tip["phase"] in ("falling", "down") and abs(before["roll"]) > 0.5 and before["off"] > 0, (tip, before)
```

The new assert goes above the existing first assertion; the other assertions stay unchanged.

- [ ] **Step 2: Wait for the start car before building the Wobbler**

Directly after `b, page, errors = open_page(p, server)` add:

```python
        wait_for_the_start_car(page)      # #1643: a hatchback.glb arriving after setVehicle swaps the wobbler out
```

- [ ] **Step 3: Run the test five times**

Run: `for i in 1 2 3 4 5; do python3 -m pytest "tests/test_carselect.py::test_choose_car_after_a_rollover_shows_an_upright_car_with_all_its_wheels" -q -p no:cacheprovider || break; done`
Expected: five `1 passed`. (Before the fix it failed about one run in three locally.)

- [ ] **Step 4: Run the whole file**

Run: `python3 -m pytest tests/test_carselect.py -q -p no:cacheprovider`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add tests/test_carselect.py
git commit -m "test(carselect): wait for the start car before tipping the wobbler (#1643)"
```
