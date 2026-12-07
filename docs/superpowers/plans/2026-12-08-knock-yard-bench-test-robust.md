# Robust yard bench knock test (#1140) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_yard_has_a_concrete_ground_and_a_lying_prop_is_shoved_not_driven_through` stops failing occasionally on CI with `assert 0 == 1`.

**Architecture:** Test-only change. The flake is the live rAF loop: `hit()` leaves the car coasting, and the live loop's `KNOCK.step()` shoves (and so wakes, `knock.js:72`) the bench lying in its path between the test's `page.evaluate` calls. Park the car right after the knock and replace the fixed `knockSim(12)` / `knockSim(4)` with a bounded wait for the bench to be at rest.

**Tech Stack:** Python, pytest, Playwright (sync API), existing `window.__mm` debug hooks.

**Spec:** `docs/superpowers/specs/2026-12-08-knock-yard-bench-test-robust-design.md`

## Global Constraints

- Only `tests/test_knock.py` changes. No change to `game.js`, `knock.js` or any debug hook.
- Every existing assertion of the test stays with the same thresholds and messages; nothing is loosened, no pytest retry/rerun plugin.
- The settle bound is ≥ 12 simulated seconds (pure bench settle measured at max 2.1 s, so 20 s is ample).
- Playwright tests run **in the foreground**, never `run_in_background`. Commit and push the branch before starting the slow verification.
- On the shared agent box, cap the browser run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest …` (not needed on CI).

## Review Focus

- The bench lands in front of the parked car: parking must zero the car's velocity (`window.__mm.place`, `game.js:5692`), since `shove()` only acts at ≥ 0.5 m/s (`knock.js:68`) — the test asserts the bench is still resting after settling, which pins this.
- The settle helper must fail loudly, not silently pass, when the bound is hit — it raises `AssertionError` with the sim seconds tried and the last `knock()` debug dict.
- The second half (shove) still needs the car's real shove: the existing `sim(..., props=true)` + `place` at line 164 stays untouched; only the `knockSim(4)` after it becomes a bounded settle.
- Other tests in the file keep their fixed `knockSim(n)` calls (out of scope; not reported flaky).

---

### Task 1: Park the car and wait for the bench to settle

**Files:**
- Modify: `tests/test_knock.py:31-39` (helpers section — add `settle` after `hit`)
- Modify: `tests/test_knock.py:148-171` (the flaky test)

**Interfaces:**
- Consumes: `window.__mm.knockSim(secs) -> debug dict` (`game.js:2249`, steps `KNOCK.animate(1/60)` `secs*60` times and returns `KNOCK.debug()`), `window.__mm.knock() -> {count, resting, loose, ...}`, `window.__mm.car() -> {x, z, ...}` (`game.js:6018`), `window.__mm.place(x, z, th?)` (`game.js:5692`, zeroes `vx/vz/vy`).
- Produces: `settle(page, resting: int = 1, max_secs: int = 20) -> dict` in `tests/test_knock.py` — calls `knockSim(1)` until `knock()["resting"] >= resting`, returns the last debug dict; after `max_secs` chunks raises `AssertionError(f"props not at rest after {max_secs} sim s: {last}")`.

- [ ] **Step 1: Add the `settle` helper** after `hit()` in `tests/test_knock.py`, with the signature and failure message above, and a one-line docstring naming #1140 and why it exists (wait for the end state, not a fixed sim time).

- [ ] **Step 2: Rewrite the first half of the test** (lines 155-161) to:

```python
        # knock a bench over, park the car where it ended up (#1140: a coasting car lets the live loop shove the
        # lying bench awake between two evaluates), and wait until it lies still (#428)
        hit(page, "bench", 30)
        page.evaluate("() => { const c = window.__mm.car(); window.__mm.place(c.x, c.z); }")
        settle(page)
        lying = [q for q in page.evaluate("() => window.__mm.knockProps('bench')") if q["yard"] and q["hit"]][0]
        assert page.evaluate("() => window.__mm.knock().resting") == 1
        count = page.evaluate("() => window.__mm.knock().count")
        before = lying["at"]
```

- [ ] **Step 3: Replace `page.evaluate("() => window.__mm.knockSim(4)")` (line 165) with `settle(page)`.** Lines 164 and 166-171 stay byte-identical.

- [ ] **Step 4: Static check**

Run: `python -m pytest tests/test_knock.py --collect-only -q`
Expected: 4 tests collected, no errors.

- [ ] **Step 5: Commit and push the branch** (before the slow browser run)

```bash
git add tests/test_knock.py
git commit -m "test(knock): park the car and wait for the yard bench to settle (#1140)"
git push -u origin HEAD
```

- [ ] **Step 6: Run the test three times in the foreground**

Run: `for i in 1 2 3; do python -m pytest "tests/test_knock.py::test_yard_has_a_concrete_ground_and_a_lying_prop_is_shoved_not_driven_through" -q || break; done` (with the `systemd-run` cap from Global Constraints on the agent box; generous timeout, ≥ 15 min)
Expected: `1 passed` three times. If `data/world_hochrhein.json` is absent the test is skipped — then say so instead of claiming a pass; CI's shard runs it.

- [ ] **Step 7: Run the whole file once**

Run: `python -m pytest tests/test_knock.py -q`
Expected: all pass (or the same skip as above).

- [ ] **Step 8: CHANGELOG** — none: test-only change, nothing changes for the player (stack rule: entries describe the game).
