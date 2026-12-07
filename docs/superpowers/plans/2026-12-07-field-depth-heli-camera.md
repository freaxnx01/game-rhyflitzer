# Field Depth Test: Deterministic Heli Camera Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `test_no_meadow_through_the_cereal_field_from_the_helicopter` measure from an arrived chase camera that frames the cereal field, so it is red only on a real #688 regression.

**Architecture:** Test-only change in `tests/test_field_depth.py`. Climb by height (200 m above the field) instead of by time, step the camera to its chase position with the existing `__mm.camStep` hook instead of waiting for rendered frames, and guard framing separately from the meadow threshold.

**Tech Stack:** Python pytest + Playwright, the game's `window.__mm` debug hooks (`game.js`).

**Spec:** `docs/superpowers/specs/2026-12-07-field-depth-heli-camera-design.md`

## Global Constraints

- No game code change, no new debug hook (`game.js`, `heli.js` untouched).
- Thresholds unchanged: `res["n"] >= 40` and `res["meadow"] / res["n"] < 0.01`.
- Arrival is judged on position (`cam().d` within 0.5 m of the hover chase offset (-16, 6, 0)), never on stillness or wall-clock waits.
- Playwright tests run in the foreground; commit and push before the slow verification run.
- No CHANGELOG entry: the change is invisible to players.

## Review Focus

- The helicopter hits `HELI.maxAgl` (400 m above the ground under it) before reaching 200 m above the field: the climb loop must stop at its cap and the height assert must report `fly` and `fieldY`.
- The camera never reaches the offset (e.g. the B look-back key or a camera path is active): the arrival assert must fail with the last `d`, not fall through to an empty measurement.
- The field is out of frame from the arrived camera: the `projected >= 40` assert must fire with an "out of frame" message before the meadow assert.
- The render loop moves the helicopter between `camStep` arrival and `photoUrl()`: hover is snapped to rest (`HELI.rest`), so the coast step must come before arrival, not after.
- `test_ground_layers_have_their_depth_offsets` shares `_load`: it must still pass with the stricter `start_ready` wait.

---

### Task 1: Deterministic camera in the cereal-field heli test

**Files:**
- Modify: `tests/test_field_depth.py:75-82` (`_load`)
- Modify: `tests/test_field_depth.py:104-143` (`test_no_meadow_through_the_cereal_field_from_the_helicopter`)

**Interfaces:**
- Consumes: `start_ready(hook="sim") -> str` from `tests/conftest.py:26` (import as `from conftest import start_ready`, like `tests/test_debug.py:9`); `window.__mm.place(x, z, th)`, `flySim(secs, hold) -> fly()`, `camStep(dt) -> cam()`, `cam() -> { d: [dx, dy, dz], ... }`, `rayHits(x, z) -> { field, ... }`, `project(x, y, z)`, `photoUrl()` (all in `game.js`).
- Produces: nothing used elsewhere.

- [ ] **Step 1: `_load` waits for the start car**

After the existing `wait_for_function(...)` in `_load`, add
`page.wait_for_function(start_ready("project"), timeout=240000)` before `page.click("#startbtn")`. Add the import.

- [ ] **Step 2: Rewrite the flight in the heli test**

Replace the `place` / `KeyF` / `for _ in range(3): flySim(8, ['Space'])` block and the `y > 300` assert with:

```python
        field_y = page.evaluate("() => window.__mm.rayHits(737, -848).field")
        assert field_y is not None, "no field mesh under (737, -848)"
        page.evaluate("() => window.__mm.place(137, -848, 0)")          # th 0: facing east (+x), the field 350-850 m ahead
        page.keyboard.press("KeyF")                                     # take off
        st = page.evaluate("() => window.__mm.fly()")
        for _ in range(40):                                             # climb by height, not by time: 200 m above the field
            if st["y"] - field_y >= 200:
                break
            st = page.evaluate("() => window.__mm.flySim(1, ['Space'])")
        st = page.evaluate("() => window.__mm.flySim(2, [])")           # the climb coasts ~4.6 m after the last push
        print("fly:", st, "fieldY:", field_y)
        assert st["on"] and st["y"] - field_y >= 190, (st, field_y)
        d = page.evaluate("""() => {                                    // flySim does not move the camera; step it to the chase spot
          let c = window.__mm.cam();
          for (let i = 0; i < 1200; i++) {
            if (Math.abs(c.d[0] + 16) < 0.5 && Math.abs(c.d[1] - 6) < 0.5 && Math.abs(c.d[2]) < 0.5) break;
            c = window.__mm.camStep(1 / 60);
          }
          return c.d;
        }""")
        assert abs(d[0] + 16) < 0.5 and abs(d[1] - 6) < 0.5 and abs(d[2]) < 0.5, f"chase camera never arrived: d={d}"
```

Keep the projection/photo `page.evaluate` block unchanged.

- [ ] **Step 3: Framing guard and docstring**

Before `assert res["n"] >= 40`, add
`assert res["projected"] >= 40, f"cereal field out of frame from the arrived camera: {res}"`. Keep the `n >= 40` and `meadow / n < 0.01` asserts as they are. Change the docstring to: `"""Helicopter ~200 m above the cereal field facing east, chase camera arrived: under 1 % of the samples inside it are meadow-coloured."""`

- [ ] **Step 4: Commit and push before the slow run**

```bash
git add tests/test_field_depth.py
git commit -m "test(fields): deterministic chase camera in the cereal-field heli test (#925)"
git push -u origin HEAD
```

- [ ] **Step 5: Run the file three times in the foreground**

Run: `for i in 1 2 3; do python -m pytest tests/test_field_depth.py -v -s || break; done` (needs the world built with `--fields`; give it a long timeout, never background it).
Expected: both tests PASS in all three runs; the printed `samples:` line shows `projected >= 40` and the same `n` each run.

If `projected < 40`: change the 200 m target (and the 190 m assert, keeping 10 m below it) within 150-250 m, rerun, and record the measured `samples:` numbers in the docstring. Never change the thresholds. If the meadow assert fails reproducibly with `projected >= 40`, stop: that is the #688 flicker (a game bug), report the numbers on the issue instead of changing the test.

- [ ] **Step 6: Commit any adjustment from Step 5 and push**

```bash
git commit -am "test(fields): measured target height for the heli field test (#925)" && git push
```
