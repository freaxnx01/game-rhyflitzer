# Design: the tanker tests wait for the start car (#1426)

## Problem

`tests/test_tanker.py::test_reversing_folds_the_trailer_up_to_the_clamp_and_never_past_it` failed in the nightly run
47639497630 (`window.__mm.trailer()` is `null`, so `.phi` throws). It is a test race, not a game bug.

## Cause (reproduced headless)

- `pick_tanker` (`tests/test_tanker.py:12-14`) runs `loadVehicle('tanker')` then `setVehicle(vehicles().tanker)`. `setVehicle`
  (`game.js:3650`) builds the tanker car but leaves `CHOICE.id` on the stored/default car, the glTF hatchback (#830).
- `open_page` only waits for `#worldstatus` text (`tests/test_carselect.py:14,36`), so the hatchback file can still be loading.
- When it arrives, `wantVehicleModel` (`game.js:6708`) calls `vehicleLoaded` (`game.js:6710`): `CHOICE.id === 'hatchback'`,
  `car.userData.gltfId` is `'tanker'`, `R.state === 'ready'`, so `swapInVehicle('hatchback')` (`game.js:6709`) replaces the
  tanker. A hatchback has no `trailer` node: `rigTrailer` (`game.js:3672`) returns null, `userData.trailer` is null,
  `__mm.trailer()` (`game.js:5983`) returns `null`.
- Start-bar timing (`game.js:6423`, `raceBlocked`) is not the trigger: `page.click("#startbtn")` merely waits for the hatchback,
  which is the very event that swaps the car.
- Measured: holding `**/assets/hatchback.glb` with `page.route` after `open_page`, then `pick_tanker`: before release
  `trailer()` = `{phi:0, wheelTurn:0, rotY:0}`; after release (hatchback `ready`) `trailer()` = `null`. Without the hold,
  plain runs of the test on this checkout went red once and green once, so it is timing dependent. The nightly runner is
  slower, so the hatchback lands after the tanker more often.
- Ruled out: the three.js r170 -> r187 bump (#1375). The mechanism is a swap in game logic that does not involve three.js;
  the bump at most shifts load timing.

## Fix

Test only. `pick_tanker` first waits until the start car has settled with `conftest.start_ready()` (the helper from #978/#840:
world loaded, selected car's glTF `ready` or `failed`), then loads and sets the tanker. No game code, no assertion change.
All four `pick_tanker` calls in the file (two tests) are covered. No CHANGELOG entry (player-facing log only).

## Acceptance

- The test passes unchanged in its assertions, plain and with `**/assets/hatchback.glb` held back 100 s.
- `git diff tests/` is one import and one line in `pick_tanker`.
