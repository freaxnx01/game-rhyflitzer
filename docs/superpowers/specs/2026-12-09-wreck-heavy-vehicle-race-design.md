# Wreck tests: wait for the start car, then pin the compact (#997)

## Problem

`tests/test_wreck.py::test_heavier_vehicle_takes_less` failed on `main` in nightly run
[43700261130](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/43700261130) and has flipped
red/green on later nightlies since. It is a flake in the test, not a gameplay regression.

```
AssertionError: (0.11749480676337723, 0.10681346069397929)   # (light, heavy)
```

**Cause: the default glTF car finishes loading in the middle of the test and replaces the test's car.**

- The start car is the glTF hatchback (`carselect.js:26`, `DEFAULT_CHOICE = { id: 'hatchback' }`, #830).
  Until `assets/hatchback.glb` is ready, the compact (`game.js:3364`, mass 1.0, no glTF) stands in.
- `open_hand` in `tests/test_wreck.py:13-23` waits only for `#worldstatus` text. It does not wait for the
  start car. `tests/conftest.py:26` already has `start_ready()` for exactly this (#840): "'#worldstatus
  has text' alone lets a test press a disabled button".
- When the hatchback arrives, `vehicleLoaded` (`game.js:6844`) calls `swapInVehicle` while
  `R.state === 'ready'`, and that runs `setVehicle(VEHICLES.hatchback)` (`game.js:6843`). This
  overwrites whatever `window.__mm.setVehicle` put there.
- The numbers show this exactly: `0.11749480676 / 1.1 = 0.10681346069`. The heavy crash ran with
  mass **1.1**, the hatchback's mass (`hatchback.js:9`), not 8. The light crash ran on the compact
  (mass 1, 0.1175 ≈ the hand-traced 11.9 %). So the hatchback was swapped in between the two crashes.
  Damage is `strength * 0.3 / mass` (`wreck.js:21`), and the hit strength was identical in both runs.
- Whether the test is red or green depends on when the `.glb` finishes loading relative to the
  test's `page.evaluate` calls. That timing varies with runner load, so the nightly flips.

The same race touches every test in the file. `test_a_hit_costs_damage_by_strength_and_a_slow_bump_is_free`
asserts the compact's hand-traced 0.119 and would read ~0.108 if the hatchback was swapped in first.
It hasn't been seen red only because the swap usually lands later.

## Goal

Every test in `tests/test_wreck.py` runs on one known vehicle, whatever the `.glb` load time.
`test_heavier_vehicle_takes_less` gives the same result on every run.

## Non-goals

- No gameplay change. `vehicleLoaded` swapping the chosen car in when it is ready is correct for a player.
- Other test files with the same `#worldstatus`-only wait (e.g. `tests/test_crash.py:32`) are out of scope.
  They are noted as a discovery, not fixed here.
- No changes to `conftest.start_ready()`.

## Approaches

1. **Wait for `start_ready()` in `open_hand`, then pin the compact (chosen).** After the start car is
   ready (or failed) no later swap can happen. `setVehicle(compact)` then gives every test the vehicle
   the file's numbers were hand-traced on (island at x 1217.4, compact `collision.r` 1.3, mass 1: strength
   0.397 → 11.9 %). Deterministic, test-only, one place.
2. **Wait for `start_ready()` only, and re-trace the numbers for the hatchback.** Rejected: the file
   comment and `test_a_hit…` (0.119) are traced on the compact. Re-tracing means new probes for the
   hatchback's `collision.r` 1.25 and mass 1.1, and the tests would then depend on a glTF car that can
   also fail to load (`start_ready` accepts `failed`, in which case the compact stands in again).
   Two possible vehicles, two sets of numbers.
3. **Block `assets/hatchback.glb` with a 404 route, like the terrain files.** Rejected: on `failed`,
   `vehicleFailed` (`game.js:6845`) still calls `setVehicle` and shows a toast, at an unknown time,
   so the race just moves. It also hides a real load path from these tests.

## Design

- `open_hand` in `tests/test_wreck.py` waits for `start_ready()` (imported from `conftest`, as
  `tests/test_cruise.py:4` does) instead of its own `#worldstatus` predicate, same 240 s timeout.
- Right after that, still in `open_hand`, it pins the compact:
  `window.__mm.setVehicle(window.__mm.vehicles().compact)`. This runs before `#startbtn` is clicked
  for the `start=True` tests.
- `test_heavier_vehicle_takes_less` gets a guard: it reads `window.__mm.vehicle().mass` (`game.js:6103`)
  right after each crash and asserts 1 for the light run and 8 for the heavy run. A future swap then
  fails with a clear "wrong vehicle" message rather than a damage ratio.
- The module docstring gets one line: the tests run on the compact, pinned in `open_hand`.

## Acceptance

- `open_hand` waits on `start_ready()` and pins the compact.
- `test_heavier_vehicle_takes_less` asserts the mass of both runs, then `heavy ≈ light / 8` (rel 0.1),
  unchanged.
- The whole of `tests/test_wreck.py` passes, run in the foreground.
- No file outside `tests/test_wreck.py` changes. No CHANGELOG entry (nothing changes for the player).
