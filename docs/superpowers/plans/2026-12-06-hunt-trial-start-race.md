# Plan: test_hunt waits for the start car (#1424)

**Goal:** `tests/test_hunt.py` stops pressing `#startbtn` while it is still disabled by the glTF car load.
**Architecture:** test-only change; reuse `start_ready` from `tests/conftest.py:24-30`. No game code, no CHANGELOG entry
(player-facing log only), no assertion change.
Spec: `docs/superpowers/specs/2026-12-06-hunt-trial-start-race-design.md`.

## Global constraints

- Never edit assertions to make the test green; only the readiness wait changes.
- Run Playwright in the foreground, one test at a time, under
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Never the full suite (about 2 h).
- Use `python3`, not `python`, on the agent box.

## Task 1: adopt `start_ready` in test_hunt.py

**Files:** modify `tests/test_hunt.py` (lines 1-7 only).

**Interface:** `start_ready(hook="sim") -> str` from `conftest` returns a JS predicate: `window.__mm[hook]` exists,
`#worldstatus` has text, and the selected car's glTF state is `ready` or `failed`.

- [ ] **Step 1: Prove the failure first (the failing test is the spec).** Add a temporary local-only
  `page.route("**/*.glb", lambda r: (time.sleep(100), r.continue_()))` in `open_page` before `page.goto`, run
  `python3 -m pytest "tests/test_hunt.py::test_a_time_trial_started_right_after_a_pickup_shows_no_confetti"` and
  expect `assert ('hunt' == 'trial' ...)`. This is the reproduction recorded in the spec (button disabled, mode stays
  `hunt`). Keep the route for step 3, never commit it.

- [ ] **Step 2: Make the change.** Replace

  ```python
  READY = "() => window.__mm && window.__mm.hunt && document.querySelector('#worldstatus')?.textContent"
  ```

  with

  ```python
  READY = start_ready("hunt")
  ```

  and add `from conftest import start_ready` after the `playwright` import (same form as `tests/test_cruise.py:4`).
  `open_page` already does `page.wait_for_function(READY, timeout=240000)`; leave it.

- [ ] **Step 3: Verify under the delay.** With the temporary 100 s glb route still in place the same test must now
  pass: `wait_for_function` blocks until the car is `ready`, the button is enabled, the click starts the trial.
  Then remove the temporary route (`git diff tests/test_hunt.py` shows only the import and the READY line).

- [ ] **Step 4: Targeted regression.** Without the route, run one at a time:
  `test_a_time_trial_started_right_after_a_pickup_shows_no_confetti`, the test at `tests/test_hunt.py:224` (the one
  asserting `"0 / 5 checkpoints"`), and the test at `:258` (arrow returns). All pass, `errors == []`.

- [ ] **Step 5: Commit** `fix(test): wait for the start car before the hunt tests press the start bar (#1424)`
  with a `Closes #1424` footer. PR to `main`, rebase merge.

## Done when

- The test passes both without delay and with the 100 s glb delay.
- Diff is the import plus one changed line in `tests/test_hunt.py`.
