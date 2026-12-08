# Underpass junction drive flake (#1232) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_junctions_in_a_road_underpass_follow_the_floor` gives the same result on every run and judges only drives that pass over their junction disc.

**Architecture:** Test-only change. Two causes were measured: (1) the page's live rAF loop steps the car between the test's `__mm.step` calls, so the trajectory depends on frame timing; (2) at the service road's end cap (1792.7, 1023.5) the straight ±30 m chord misses the disc by 13.3 m and the car flies off a ~4 m drop, so whether an airborne step (pitch 0.22-0.41) falls inside the 30 m window is luck. Fix: freeze the live loop with `__mm.stepped(true)` before the drives, and skip (and pin) drives whose chord misses the disc.

**Tech Stack:** Python, pytest, Playwright (sync API), existing `window.__mm` debug hooks.

**Spec:** `docs/superpowers/specs/2026-12-08-underpass-junction-drive-flake-design.md`

## Global Constraints

- Only `tests/test_road_underpass.py` changes. No change to `game.js`, `world.js` or any debug hook.
- No threshold is loosened: speed drop `>= a - 2.5`, tilt `< 0.2`, `len(st) >= 6`, damage, floor `+ 0.3` all stay.
- No pytest rerun/retry plugin.
- The skipped set is pinned exactly: `CHORD_MISSES = {(1792.7, 1023.5): 1238831069}`.
- Playwright tests run **in the foreground**, never `run_in_background`. Commit and push the branch before the slow verification.
- On the shared agent box, cap the browser run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest …` (not needed on CI).
- No CHANGELOG entry: nothing changes in the game (the changelog is written for players).

## Review Focus

- `__mm.stepped(true)` must be switched on **before the first `__mm.sim`** of the drives, not only around `__mm.step`: the live loop also runs between `sim` and the first `step` (`game.js:9139` returns early only while `SIMCLOCK.stepped`).
- The miss check uses the same chord the drive uses: `along(through(a["pts"], x, z), (x, z), [-30, 30])` and `seg_dist(x, z, start, end)` against the disc's own `rad` (2.3 m here), not a fixed number.
- The floor-point checks still run for the skipped disc: the skip must sit after the `for px, pz in ps:` loop, not before it.
- A new chord miss (a future world change) must fail the test with the skipped list in the message, never pass silently.
- `out["skipped"]` must exist even when nothing is skipped (initialised with `[]`), so the assertion reports a mismatch instead of a `KeyError`.

---

### Task 1: Stepped clock and pinned chord misses in the junction drive test

**Files:**
- Modify: `tests/test_road_underpass.py:23-28` (constants: add `CHORD_MISSES` after `DROPPED`)
- Modify: `tests/test_road_underpass.py:318-372` (`test_junctions_in_a_road_underpass_follow_the_floor`)

**Interfaces:**
- Consumes: `window.__mm.stepped(on: bool) -> {stepped: bool}` (`game.js:9148`); existing helpers `through(pts, x, z)`, `along(pts, p, offsets)`, `seg_dist(x, z, a, b)` in the same file.
- Produces: module constant `CHORD_MISSES: dict[tuple[float, float], int]` (junction `(x, z)` rounded to 0.1 → road id); `script()` output key `out["skipped"]: list[[road_id, x, z, miss]]`.

- [ ] **Step 1: Write the failing assertion**

Add the constant with a comment (#1232: the service road's end cap; the straight ±30 m chord along `through()` misses it by 13.3 m, disc radius 2.3 m, and the car flies off the cut's side):

```python
CHORD_MISSES = {(1792.7, 1023.5): 1238831069}
```

After `r = run(server, script)` in the test, before the drive loop's assertions:

```python
    print("drives skipped (chord misses the disc):", r["skipped"])
    assert {(s[1], s[2]): s[0] for s in r["skipped"]} == CHORD_MISSES, r["skipped"]
```

and initialise `out = {"points": [], "drives": [], "skipped": []}` in `script()`.

- [ ] **Step 2: Run it to verify it fails**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest -q -s tests/test_road_underpass.py::test_junctions_in_a_road_underpass_follow_the_floor`
Expected: FAIL on the new assertion, `{} != {(1792.7, 1023.5): 1238831069}` (nothing is skipped yet).

- [ ] **Step 3: Implement the skip and the stepped clock in `script(page)`**

- First line of `script`, before `roadArms()`: `page.evaluate("() => window.__mm.stepped(true)")` with a comment: #1232, the live loop must not move the car between `__mm.sim` / `__mm.step` calls.
- In the per-disc loop, after the floor points and the `route`/`along` lines: compute `miss = seg_dist(x, z, (sx, sz), (ex, ez))`; if `miss > rad`, append `[a["road"], round(x, 1), round(z, 1), round(miss, 1)]` to `out["skipped"]` and `continue` (no drive).
- Update the test's docstring: drives are judged where the straight ±30 m chord passes over the disc; the misses are pinned in `CHORD_MISSES`.

- [ ] **Step 4: Run it to verify it passes**

Same command as Step 2.
Expected: PASS; prints `drives skipped (chord misses the disc): [[1238831069, 1792.7, 1023.5, 13.3]]` and 11 drive lines (no line for 1238831069), each `roll/pitch max` < 0.2 (measured stepped: 0.064-0.174).

- [ ] **Step 5: Commit and push**

```bash
git add tests/test_road_underpass.py
git commit -m "test(underpass): stepped clock and pinned chord misses for the junction drives (#1232)"
git push -u origin HEAD
```

- [ ] **Step 6: Verify determinism**

Run the Step 2 command 3 times (foreground), keeping the output. Expected: 3 passes, and the printed drive lines (speed lists, `roll/pitch max`, `dmg`) identical across the 3 runs, e.g. `diff <(grep speed run1.log) <(grep speed run2.log)` is empty.

- [ ] **Step 7: Full file**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest -q tests/test_road_underpass.py`
Expected: all tests pass (the other tests do not use the drive and are untouched).
