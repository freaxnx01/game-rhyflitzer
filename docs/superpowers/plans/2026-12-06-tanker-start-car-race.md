# Plan: tanker tests wait for the start car (#1426)

**Goal:** `pick_tanker` in `tests/test_tanker.py` stops racing the default hatchback's glTF load, which swaps the tanker out.
**Architecture:** test-only; reuse `start_ready` from `tests/conftest.py:24-30`. No game code, no CHANGELOG entry, no assertion change.
Spec: `docs/superpowers/specs/2026-12-06-tanker-start-car-race-design.md`.

## Global constraints

- Never edit an assertion to make a test green; only a readiness wait is added.
- Playwright in the foreground, one test at a time. Use `python3`. Never the full suite (about 2 h).
- Temporary files only in your own `mktemp -d`; delete them at the end. The temporary route below is never committed.

## Task 1: wait for the start car in pick_tanker

**Files:** modify `tests/test_tanker.py` (imports and `pick_tanker`, lines 1-14).

**Interface:** `start_ready(hook="sim") -> str` from `conftest`: JS predicate true when `window.__mm.sim` exists, `#worldstatus`
has text and the selected car's glTF state is `ready` or `failed`.

- [ ] **Step 1: Prove the failure first (the failing test is the spec).** Temporarily add to `open_page` in
  `tests/test_carselect.py`, before `page.goto`: `page.route("**/assets/hatchback.glb", lambda r: (time.sleep(20), r.continue_()))`
  (with `import time`). Run
  `python3 -m pytest "tests/test_tanker.py::test_reversing_folds_the_trailer_up_to_the_clamp_and_never_past_it"` in the foreground.
  Expected: `TypeError: Cannot read properties of null (reading 'phi')` (a `time.sleep` in a sync route handler delays
  delivery of the hatchback past `pick_tanker`; if the test still passes, raise the sleep, or hold the route and release it
  after `pick_tanker` as the spec's measurement did). Keep the route for step 3.

- [ ] **Step 2: Make the change.** In `tests/test_tanker.py` add after the playwright import
  `from conftest import start_ready` (same form as `tests/test_cruise.py:4`) and change

  ```python
  def pick_tanker(page):
      page.evaluate("async () => { await window.__mm.loadVehicle('tanker'); ...
  ```

  so its first statement is

  ```python
      page.wait_for_function(start_ready(), timeout=240000)   # #1426: the default car's glTF must not land after the tanker is set
  ```

  followed by the unchanged `evaluate` and `wait_frames(page)` lines. Update the docstring of nothing else.

- [ ] **Step 3: Verify under the delay.** With the temporary route still in place the same test now passes: the wait blocks
  until the hatchback is `ready` (its swap is a no-op for the already-selected car), then the tanker is set and stays.
  Remove the temporary route; `git diff` shows only the import and the one added line in `tests/test_tanker.py`.

- [ ] **Step 4: Targeted regression.** Without the route, one at a time:
  `test_reversing_folds_the_trailer_up_to_the_clamp_and_never_past_it`,
  `test_trailer_swings_to_the_inside_straightens_and_starts_straight_on_every_pick` (calls `pick_tanker` twice; the second
  call must pass instantly). Both pass with `errors == []`.

- [ ] **Step 5: Commit** `fix(test): wait for the start car before picking the tanker (#1426)` with a `Closes #1426` footer.
  PR to `main`, rebase merge.

## Done when

- Both tanker tests pass plain and with the hatchback delayed.
- Diff is one import and one line in `tests/test_tanker.py`.

## Out of scope (parked)

About 25 other test files call `loadVehicle` + `setVehicle` the same way (e.g. `tests/test_truck_speed.py:19`,
`tests/test_tumbler_model.py:67`). Some may carry the same latent race; a sweep is a separate session.
