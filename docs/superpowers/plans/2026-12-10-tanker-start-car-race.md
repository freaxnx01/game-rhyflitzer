# Tanker Start-Car Race Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_tanker.py` gives the same result whatever order the hatchback (start car) and tanker models finish loading in.

**Architecture:** This is a test-only change. `pick_tanker` builds the tanker through `window.__mm.setVehicle`, which leaves `CHOICE.id` at `hatchback`. When `hatchback.glb` arrives later, `vehicleLoaded` (`game.js:6941`) swaps the hatchback back in, so `window.__mm.trailer()` returns `None`. The fix: `pick_tanker` waits for the start car with the existing helper `wait_for_the_start_car` (`tests/test_carselect.py:54-57`, #830) before it loads the tanker. A new regression test holds `hatchback.glb` back so it lands after the pick, which makes the race deterministic.

**Tech Stack:** pytest + Playwright (sync API), Python 3.

**Spec:** `docs/superpowers/specs/2026-12-10-tanker-start-car-race-design.md`

## Global Constraints

- Do not edit `game.js`, `tests/test_carselect.py`, or any test file other than `tests/test_tanker.py`.
- Keep every existing assert in `tests/test_tanker.py` unchanged.
- No CHANGELOG entry: nothing changes in the game for the player.
- Run Playwright tests in the foreground and never in the background. Commit and push before you start the slow runs.

## Review Focus

- A late start car must not replace the tanker. The new regression test pins this with a 20 s route delay on `hatchback.glb`.
- A repeat `pick_tanker` (the "starts straight on every pick" assert) must not wait again or hang. The start car is already `ready` by then, so `wait_for_the_start_car` returns at once.
- If the start car fails to load, the test must not hang. `SETTLED` (`tests/test_carselect.py:50-51`) also accepts `failed`.

---

### Task 1: `pick_tanker` waits for the start car

**Files:**
- Modify: `tests/test_tanker.py:7` (import) and `tests/test_tanker.py:12-14` (`pick_tanker`)
- Test: `tests/test_tanker.py` (new test appended after the first test)

**Interfaces:**
- Consumes: `open_page(p, server, before=callable)`, `wait_frames(page)`, `wait_for_the_start_car(page)` from `tests/test_carselect.py`, all of which already exist; `window.__mm.trailer()` → `{phi, wheelTurn, rotY}` or `null`; `window.__mm.carsel().id`
- Produces: nothing

- [ ] **Step 1: Write the failing regression test**

Add `import time` at the top of the file. Then add this test after `test_trailer_swings_to_the_inside_straightens_and_starts_straight_on_every_pick`:

```python
def test_a_start_car_that_arrives_late_does_not_replace_the_picked_tanker(server):
    """#1492: the hatchback's model, held back until after the pick, must not swap itself in over the tanker."""
    def hold_back(route):
        time.sleep(20)
        route.continue_()

    with sync_playwright() as p:
        b, page, errors = open_page(p, server, before=lambda pg: pg.route("**/hatchback.glb*", hold_back))
        pick_tanker(page)
        page.click("#startbtn", timeout=180000)
        wait_frames(page)
        trailer = page.evaluate("() => window.__mm.trailer()")
        b.close()
    assert trailer == {"phi": 0, "wheelTurn": 0, "rotY": 0}, trailer
    assert not errors, errors
```

- [ ] **Step 2: Run it to verify it fails**

Run: `python -m pytest "tests/test_tanker.py::test_a_start_car_that_arrives_late_does_not_replace_the_picked_tanker" -q`
Expected: FAIL with `AssertionError: None`. This matches the repro in the spec.

- [ ] **Step 3: Make `pick_tanker` wait for the start car**

Import `wait_for_the_start_car` from `test_carselect` together with `open_page` and `wait_frames`. Call `wait_for_the_start_car(page)` as the first line of `pick_tanker(page)`, before the `loadVehicle('tanker')` evaluate. Add a comment: `# #1492: the start car's late model would swap itself in over the tanker (vehicleLoaded, CHOICE stays the hatchback)`.

- [ ] **Step 4: Run the new test and the original test**

Run: `python -m pytest "tests/test_tanker.py::test_a_start_car_that_arrives_late_does_not_replace_the_picked_tanker" "tests/test_tanker.py::test_trailer_swings_to_the_inside_straightens_and_starts_straight_on_every_pick" -q`
Expected: `2 passed`

- [ ] **Step 5: Commit and push**

```bash
git add tests/test_tanker.py
git commit -m "test(tanker): wait for the start car before picking the tanker

Closes #1492"
git push -u origin HEAD
```

- [ ] **Step 6: Run the whole tanker file**

Run: `python -m pytest tests/test_tanker.py -q`
Expected: all pass. If a test is red, run it against `main` first. If it is red there too, this change did not cause it.
