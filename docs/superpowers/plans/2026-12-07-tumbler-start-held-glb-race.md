# Tumbler start test: wait for the held glb request (#1427) Implementation Plan

**Goal:** `test_start_waits_for_the_tumbler_from_the_url_and_then_drives_the_real_model` passes: the held `tumbler.glb` request is released only once it has actually been intercepted.

**Cause:** `state === 'loading'` is set at `game.js:3575`, the glb request goes out only after two dynamic imports (`game.js:3580-3582`); the test's `for r in held: r.continue_()` runs on an empty list, and the late request stays held forever, so `#startbtn` stays disabled. Spec: `docs/superpowers/specs/2026-12-07-tumbler-start-held-glb-race-design.md`.

**Files:** modify `tests/test_tumbler_model.py` only (test file; no game code, no CHANGELOG entry: nothing player-visible).

## Global Constraints

- Never change an assertion, a selector or a timeout. A readiness wait the test never had is a legitimate fix.
- Run one Playwright test at a time, in the foreground (about 4 min when red, shorter when green). Run the Playwright test with a generous foreground `timeout`.

## Task 1: wait until the request is held

**Files:** `tests/test_tumbler_model.py`, lines 91-96 (the `with sync_playwright()` body of the test).

- [ ] **Step 1: Confirm red.** Run `python3 -m pytest "tests/test_tumbler_model.py::test_start_waits_for_the_tumbler_from_the_url_and_then_drives_the_real_model" -x -q`. Expected: fails at the `ready` wait (about 234 s).

- [ ] **Step 2: Add the wait.** Between the `blocked = page.evaluate(...)` line and `for r in held:` insert (the request goes out only after the dynamic imports, so `loading` can precede it):

The wait must be Python-side, because `held` is a Python list:

```python
        for _ in range(1200):   # up to 60 s: the glb request goes out only after the loader modules are imported, later than state 'loading'
            if held:
                break
            page.wait_for_timeout(50)
        assert held, "the tumbler.glb request was never intercepted"
```

Keep the existing `for r in held: r.continue_()` loop right after it, unchanged.

- [ ] **Step 3: Confirm green.** Re-run the Step 1 command. Expected: 1 passed, no `pageerror`s (`assert not errors` still holds).

- [ ] **Step 4: Neighbours.** Run `python3 -m pytest tests/test_tumbler_model.py -x -q` once (the file's other tests share `open_page`; the file runs several minutes).

- [ ] **Step 5: Commit.** `git commit -am "test(tumbler): release the held glb only once its request is held (#1427)"`; PR title `test(tumbler): wait for the held glb request before releasing it`, body `Closes #1427`.

## Verify

The test is green on two consecutive runs; the diff touches only `tests/test_tumbler_model.py` and adds no assertion change.
