# Wreck GPU-flat test: measure after the scene settles (#1074)

## Problem

`tests/test_wreck.py::test_wreck_and_respawn_leave_gpu_memory_flat` is intermittently red on `main`
(nightly [44285162957](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/44285162957) red,
[44506630854](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/44506630854) green,
[47813923487](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/47813923487) red again):
`before` = 270 geometries, `after` = 271.

## Evidence (reproduced 2026-12-09, local headless swiftshader, `48654c1`)

Geometry count sampled every 5 frames, same `open_hand` as the test:

| Moment | geometries |
|---|---|
| world loaded | 277 |
| 1st wreck + `wreckSim(3.2)` (respawn), +5 frames | 273 |
| +10 frames and on (30 samples) | 274, flat |
| wrecks 2-5, 6 samples each | 274, flat |

So the wreck/respawn cycle does **not** leak. The test reads `before` after only 5 frames
(`tests/test_wreck.py:185`), while the scene is still uploading: the respawn (`resetCar`,
`game.js` `stepWreck`) puts the car back on its safe spot and the follow camera eases into the chase
pose over ~30 frames, so a world mesh enters the frustum and is uploaded for the first time
*after* `before` was read. That one late upload is the +1. Whether it lands before or after frame 5
depends on the renderer's speed, hence red/green alternating on the GPU runners.

`tests/test_vehicles.py:179` `wait_settled` exists for exactly this (#64): two consecutive 5-frame
samples with equal GPU counts and a camera offset that moved < 0.01. `test_rebuilds_free_gpu_memory`
(`tests/test_vehicles.py:202`) and `tests/test_shadow.py:124` already use it.

## Goal

The test is deterministic: green when wrecks don't leak, red when they do.

## Non-goals / anti-goals

- No change to `game.js`, `wreck.js` or the smoke pool: there is no leak to fix.
- Do not weaken the assertion (`<=`, a tolerance of 1, `xfail`): that would hide a real one-geometry-per-wreck leak.

## Approaches

1. **Settle before each measurement with `wait_settled`** (chosen). Reuses the repo's own fix for
   this race; arrival-based, so independent of renderer speed.
2. More fixed frames (`wait_frames(page, 30)`). Rejected: still a race on a slower runner, and the
   frame count is a magic number.
3. Tolerate +1. Rejected: anti-goal above.

## Design

In `tests/test_wreck.py`:

- import `wait_settled` from `test_vehicles` (same pattern as `tests/test_shadow.py:9`);
- after the first wreck, replace `wait_frames(page)` with `wait_settled(page)` before reading `before`;
- after the two further wrecks, replace `wait_frames(page)` with `wait_settled(page)` before reading `after`;
- update the comment to say why (late uploads while the camera eases in after the respawn, #1074).

A real leak still shows: it settles at a higher count, and `after == before` fails.

## Left to the builder

Nothing. Changelog: none (test-only, nothing changes in the game).
