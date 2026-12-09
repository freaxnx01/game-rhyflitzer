# field_depth: measure after the heli camera arrives (#925)

## Problem

`tests/test_field_depth.py::test_no_meadow_through_the_cereal_field_from_the_helicopter` flips between red and green in the nightly. On 2026-12-09 it failed with `{'n': 0, 'meadow': 0, 'projected': 0}`.

`__mm.flySim` (`game.js:5851`) advances only the flight physics (`stepFly`). The chase camera moves only in the render loop (`flyCamera`, `game.js:6261`; `heliChaseStep`, `heli.js:97`) and eases toward its target. The test (`tests/test_field_depth.py:113-139`) projects its sample points straight after the `flySim` calls, so it measures from wherever the camera happens to be mid-glide. Camera positions measured right after `flySim` were (980, 21, -578), (683, 109, -672) and (188, 169, -827). From these, no sample point projects.

Once the camera has arrived (about 3 s later), it sits at (121, 407.7, -848), 16 m behind and 6 m above the heli. From there 128-130 of 140 points project, and the test's own measurement gives `{'n': 127, 'meadow': 0, 'projected': 130}` (twice). The field data and the game are fine. The 2026-11-16 triage note that the field is "not in the frame at all" was a mid-glide reading.

This test does not block the `.mmh` (it waits for `#mmhstatus.real`, `test_field_depth.py:80`), so #1579 / PR#1628 is not involved.

## Decision

Fix only the test. After the `flySim` loop, it waits for the camera to **arrive**: horizontal camera-to-heli distance between 15 and 17 m, and camera height within 1 m of heli y + 6. It polls `__mm.fly()` with `timeout=120000`. This follows the repo rule "Animated cameras: wait for arrival, not stillness" (CLAUDE.md), the same way `tests/test_heli.py:232-234` does it. The `< 1 %` meadow threshold and `n >= 40` stay unchanged.

## Approaches

1. **Wait for arrival in the test.** *Chosen.* It is deterministic and touches only the test.
2. A debug hook that snaps `FLY.cam` to its target. Rejected: it adds a test-only path to the game.
3. A fixed `wait_for_timeout`. Rejected: it is timing-based and breaks the house rule.

## Non-goals

No change to game.js, heli.js, the camera easing or the field rendering.
