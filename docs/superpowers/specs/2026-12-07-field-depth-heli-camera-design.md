# Cereal-field depth test from the helicopter: a deterministic camera (#925)

## Intent

`tests/test_field_depth.py::test_no_meadow_through_the_cereal_field_from_the_helicopter` (the #688 guard: no meadow flickers
through a farm field seen from far above) flips red/green on the nightly run (red 2026-11-12 onward, alternating since). The
2026-11-16 triage on the issue showed it is the **test**, not the game:

- `flySim` steps the simulation without rendering, and the measurement runs straight after it. The chase camera only follows
  the helicopter in rendered frames, so the test projects from wherever the camera happens to be mid-flight
  (`{'n': 0, ...}`, `{'n': 1, ...}`, `{'n': 13, ...}` depending on frame timing).
- Once the camera has arrived, the view from about 400 m up does not contain the field: `project()` returns `null` for every
  sample.

The goal is a test that measures the same thing every run: a camera that has arrived, framing the cereal field, with the
unchanged < 1 % meadow threshold. Only then is a red a real #688 regression.

## How it works today

- `place(x, z, th)` (`game.js:5692`) teleports the player; `KeyF` takes off (`heliStart`, assisted climb to
  `HELI.takeoffAgl` = 120 m above ground, `heli.js:6`); `flySim(secs, hold)` (`game.js:5766`) runs `stepFly(1/60)` without
  touching the camera.
- The camera follows in `flyCamera` (`game.js:6174`), called from `stepCamera` (`game.js:6183`) only when the render loop runs.
  It eases (`camRate` 8.5) toward the chase goal `heliChaseStep` (`heli.js:86-102`): 16 m behind, 6 m up, looking 8 m ahead and
  2 m up, i.e. about 9.5° below the horizon. FOV is 62° vertical (`game.js:2925`), so the frame covers 0° to about 40° below
  the horizon at the 640x360 test viewport.
- `camStep(dt)` (`game.js:6094`) runs one `stepCamera(dt)` on demand. `test_chase_pull_in.py:22,58` already uses it to bring the
  chase camera to rest deterministically, without waiting for frames.
- `cam()` (`game.js:6096`) returns `d`, the camera offset from the player.
- The field samples sit 350 to 850 m east of the start spot x = 137. At ~400 m above them they lie 25° to 49° below the
  horizon: mostly below the frame, which matches the triage.

## Goals

- The camera has arrived at its chase position before anything is projected or photographed.
- From that arrived camera, the cereal field is in frame: at least 40 samples project on screen.
- The meadow threshold stays `< 1 %` and `n >= 40` stays.
- A framing failure reads differently from a meadow failure in the assertion message.

## Non-goals

- No game code change. No new debug hook.
- No change to the sample grid (`_field_samples`), the field lookup, or the colour test.
- No change to `test_ground_layers_have_their_depth_offsets`.

## Anti-goals

- Loosening the threshold, or skipping the test when the frame is empty: either hides #688 instead of guarding it.
- Waiting on wall-clock time or "camera stopped moving": the overlay's "wait for arrival, not stillness" rule.

## Approaches

1. **Climb to a fixed height above the field, then step the camera to arrival (chosen).** Hold `Space` in 1 s `flySim`
   chunks until the helicopter is 200 m above the field's own height (`rayHits(737, -848).field`), coast 2 s, then call
   `camStep(1/60)` until `cam().d` is at the hover chase offset (-16, 6, 0) within 0.5 m. At 200 m the samples lie 13° to 30°
   below the horizon, inside the 0° to 40° band, with 10° margin at each end. Horizontally ±250 m at 350 m is ±35.5°, inside
   the ±46.5° half-width. Uses only hooks the test already uses plus `camStep`/`cam`, which other tests use.
2. **Stay at ~400 m and start further back** (x ≈ 737 - 1100). The field sits ~1.1 km away: fog and sub-pixel samples make
   the colour test weaker, and a longer flight path crosses more terrain.
3. **Wait for arrival in rendered frames** (`wait_for_function` on the camera distance). Correct but slow under SwiftShader
   (about 4 s on the GPU browser, far more headless) and still needs approach 1's framing fix.

## Design

- `_load` additionally waits for `start_ready("project")` from `conftest.py` (the #840/#978 helper the triage flagged), so the
  start car's glTF is not still loading when the test presses `#startbtn`.
- The test climbs by height, not by time: `KeyF`, then up to 40 one-second `flySim(1, ['Space'])` chunks until
  `fly.y - fieldY >= 200`, then `flySim(2, [])` to let the climb coast out (`climb / climbDrag` ≈ 4.6 m).
- Arrival: up to 1200 calls of `camStep(1/60)` until `cam().d` is within 0.5 m of (-16, 6, 0) on every axis; assert arrival
  (message names the last `d`).
- Framing guard: assert `projected >= 40` with a message saying the field is out of frame, before the existing `n >= 40` and
  `meadow / n < 0.01` asserts.
- The docstring and the inline comments describe the new height (~200 m above the field) and why the camera is stepped.

## Left to the builder

- If the measured `projected` at 200 m is below 40 on the real world, adjust the target height within 150 to 250 m and record
  the measured counts in the docstring; do not change the threshold.
- Run the test three times in a row (foreground) to show it is deterministic.

## Consequences

- The test views the field from about half the old height, so the slant distance to the samples drops from ~600-950 m to
  ~400-870 m. That is still the far-depth regime where #688 flickered, but a shorter one.
- `_load` now also waits for the glTF start car, which adds load time to both tests in the file.
- If the meadow then shows reproducibly, it is the #688 flicker again (a game bug), and the test will say so every night instead
  of every other night.
