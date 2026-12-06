# Design: test_hunt waits for the start car before pressing the start bar (#1424)

## Problem

`tests/test_hunt.py::test_a_time_trial_started_right_after_a_pickup_shows_no_confetti` failed in the nightly run
47639497630 (head fea35a4c): `assert 'hunt' == 'trial'` after `document.querySelector('#startbtn').click()`.

## Cause (measured)

The start bar is disabled while the default glTF car loads (#830/#840): `renderModeButtons` sets
`$(id).disabled = blocked` with `blocked = WORLD_GONE || raceBlocked(VEHICLES[CHOICE.id], gltfState(CHOICE.id))`
(`game.js:6423`); `raceBlocked` is `Boolean(def.gltf) && (state === 'idle' || state === 'loading')`
(`gltfvehicle.js:40`). The default car is `hatchback` (`assets/hatchback.glb`).

`tests/test_hunt.py:7` defines `READY` as "`window.__mm.hunt` exists and `#worldstatus` has text", which does not
wait for the car. The helper `start_ready(hook)` (`tests/conftest.py:24-30`, #978) exists for exactly this and
`test_hunt.py` never adopted it. A DOM `.click()` on a disabled button fires no event, so the click is a silent no-op
(`tests/test_hunt.py:202`) and the mode stays `hunt`.

Numbers, local box, swiftshader, same setup as the test:
- Natural run: at READY `hatchback` state is `loading` and `#startbtn.disabled === true`; the glb arrives about 1 s
  later and the button is enabled by the click. Test passes (1/1, 128 s). The window is a coin flip on speed.
- Same run with `assets/*.glb` delayed 100 s via `page.route`: at the click `#startbtn.disabled === true`, mode
  after click `hunt`. Exactly the nightly failure.

So it is a timing race in the test, not a game defect: disabling the bar while the car loads is intended (#840).
A loaded nightly runner loses the race. The r170 to r187 three.js bump (30366d3b, #1375) is not shown to be involved;
the failure reproduces with a plain delay on the glb alone.

Same latent race at `tests/test_hunt.py:224` and `:258` (also `evaluate(... .click())` on `#startbtn`); they share
`open_page`, so one fix covers all three.

## Test is proven wrong

It presses a control it never waited to be enabled; the repo already has the helper that encodes "start car ready".
Fixing the wait is not weakening an assertion.

## Fix

`READY = start_ready("hunt")` in `tests/test_hunt.py`, importing `start_ready` from `conftest` as `test_cruise.py` does.
No game code, no assertion change.

## Out of scope

Other test files still using a bare `#worldstatus` READY and DOM `.click()` on the start bar: sweep, not this issue.

## Assumptions

- **A1** [high] Fix lives in the test's readiness predicate. Rejected: making the game enable the bar earlier or
  letting the click queue; `game.js:6423` disabling is deliberate (#840).
- **A2** [high] Use `start_ready("hunt")`. Rejected: `page.click("#startbtn")` (auto-waits, but changes the DOM-click
  semantics the test chose) and a per-test `wait_for_function`. `tests/test_cruise.py:4-7` is the precedent.
- **A3** [med] The three.js bump is not part of the cause. Evidence: reproduced with a glb delay only; I did not bisect
  the nightly history for the last green run.
- **A4** [med] The two other `.click()` sites (`:224`, `:258`) are fixed by the same change and need no separate edit.
