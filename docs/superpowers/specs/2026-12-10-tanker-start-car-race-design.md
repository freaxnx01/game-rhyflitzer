# Tanker test: wait for the start car before picking the tanker (#1492)

## Problem

`tests/test_tanker.py::test_trailer_swings_to_the_inside_straightens_and_starts_straight_on_every_pick` failed once on
`main` in the nightly run (47813923487) with `window.__mm.trailer()` returning `None` at the first read. It was green
again in the next nightly (48070652081). The test is flaky. The game is fine.

## Cause (reproduced 2026-12-10)

- `open_page` from `tests/test_carselect.py:19-37` waits for `READY` (`tests/test_carselect.py:14`). `READY` does not
  wait for the start car's glTF. At that point the hatchback was still `loading` in every run of the repro.
- `pick_tanker` (`tests/test_tanker.py:12-14`) builds the tanker through the debug hook `window.__mm.setVehicle`
  (`game.js:6196` → `setVehicle`, `game.js:3783`). That hook does not change `CHOICE`, so `CHOICE.id` stays `hatchback`.
- When `hatchback.glb` finishes loading, `vehicleLoaded('hatchback')` (`game.js:6941`) sees `CHOICE.id === id` and
  `car.userData.gltfId !== id`. It swaps the hatchback in right away (`R.state === 'ready'`), or it parks a
  `PENDING_SWAP` that `resetCar` → `applyPendingSwap` (`game.js:4967`, `6943`) applies on Start. Either way the tanker
  is replaced, and the hatchback has no trailer, so `trailer()` returns `null` (`game.js:6180`).
- Repro: a scratch script runs the test's steps with `**/hatchback.glb*` held back 20 s by a Playwright route. The
  result is `after pick: None`, `after start: [None, 'hatchback']`. Without the delay the result is
  `{'phi': 0, 'wheelTurn': 0, 'rotY': 0}`. On a loaded CI runner the start car is sometimes simply slower than the tanker.

The helper for exactly this race already exists: `wait_for_the_start_car` (`tests/test_carselect.py:54-57`, #830). Other
tests call it before they touch the car (`tests/test_carselect.py:75,136,161,271,363`, `tests/test_car_gallery.py:26`).
`test_tanker.py` never does.

## Goal

The tanker test file gives the same result whatever order the hatchback and tanker models arrive in.

Non-goals: no change to `game.js`. A player can't reach the race: Choose car goes through `selectVehicle`, which sets
`CHOICE`. No sweep of other test files (see Consequences in the issue).

## Approaches

1. **Wait for the start car inside `pick_tanker` (chosen).** One line: `wait_for_the_start_car(page)` before
   `loadVehicle('tanker')`. It covers all three callers in this file (`tests/test_tanker.py:23,33,48,94`). On a
   repeat pick the start car is already settled, so the extra wait costs nothing.
2. Call `wait_for_the_start_car` after each `open_page` in the tests. Same effect, but it has to be repeated at every
   call site, and a future test that uses `pick_tanker` could forget it.
3. Make `__mm.setVehicle` also set `CHOICE` or clear `PENDING_SWAP`. That changes a debug hook many tests share
   (`setVehicle` is used in about 30 test files) to fix a test-side wait. Rejected.

## Verification

- With `hatchback.glb` held back about 20 s by a route, the first test passes. Before the fix it fails with `None`.
- `python -m pytest tests/test_tanker.py` is green.
