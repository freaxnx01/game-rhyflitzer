# Era toggle test: read the buses after the frame that clears them (#1662)

## Problem

`tests/test_era_toggle.py::test_era_road_logic_follows_layer` fails on CI runners (SwiftShader) with
`assert (0 == 0 and 2 == 0)`: right after Ctrl+Y switches to 1952, `window.__mm.era().buses` still reports 2 Postautos.
It was red twice on PR#1647 (run 48342909213, attempts 1 and 2) and green on PR#1655 with the same `main`. Locally it
fails under SwiftShader and passes with the GPU browser, on `origin/main` and on PR#1647 alike. The game is fine.

## Cause

- `toggleEra()` (`game.js:9284`) flips `ERA.on` synchronously in the Ctrl+Y key handler.
- The buses are only dropped in `stepPostauto` (`game.js:5109`, `if (ERA.on) POSTAUTO.buses = []`), which runs once per
  game frame from the main loop (`game.js:9763`), unconditionally (outside the `R.state` guard).
- `era().buses` (`game.js:5906`) counts `POSTAUTO.buses` directly.
- The test (`tests/test_era_toggle.py:308-310`) waits for `era().on` and reads `era()` at once. That read can land
  between the key handler and the next frame. A GPU browser draws the next frame quickly enough; SwiftShader can draw
  under 1 fps, so the read lands before the frame that clears the buses.

## Goal

`test_era_road_logic_follows_layer` reads the 1952 state only after at least one game frame has stepped with `ERA.on`,
so it gives the same result on a GPU browser and under SwiftShader.

Non-goals: no change to `game.js` (clearing the fleet in the frame step is the established #530 design and invisible
to a player). No sweep of other tests in the file.

## Approaches

1. **Wait for frames after `era().on` (chosen).** After `wait_for_function("() => window.__mm.era().on")`, call the
   existing `wait_frames(page)` helper (`tests/test_carselect.py:44-47`, already imported by other test files, e.g.
   `tests/test_beetle_model.py:4`). Two counted rAF ticks guarantee one full game frame after the toggle. The
   `e["buses"] == 0` assert stays a real check: if the game ever stopped clearing the fleet in 1952, the assert fails
   with the full `e` dict instead of a bare timeout.
2. Wait for `era().on && era().buses === 0`. Also fixes the race, but folds the asserted value into the wait, so a
   real regression shows up as a 60 s timeout without the `e` diagnostics.
3. Clear `POSTAUTO.buses` inside `toggleEra()`. Changes the game to suit a test; rejected (the issue says not to).

## Verification

- `python -m pytest tests/test_era_toggle.py::test_era_road_logic_follows_layer` passes under SwiftShader (no
  `PW_CDP_ENDPOINT`), where it failed before, and still passes with the GPU browser if one is available.
- `python -m pytest tests/test_era_toggle.py` stays green.
