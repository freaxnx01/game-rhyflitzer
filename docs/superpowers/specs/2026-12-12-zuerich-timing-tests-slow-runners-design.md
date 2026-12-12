# Zürich timing tests on the slower GPU runners (#1853)

## Why

Two page tests in `tests/test_poc_webgpu_zuerich_shots.py` fail on the slower Linux GPU runners (gpu-odroid, gpu-futro) and pass
on gpu-cirrus and on the local GPU browser. A pull request runs only on the Linux pool, so two of its three runners are slow and
almost every Zürich PR needs reruns. The maintainer's rule: **the tests are not loosened just to pass.** So each failure was
reproduced and sorted into "real defect" or "measurement artefact" first.

**Done when:** both tests pass on the slow runners for the right reason, a real pop-in or streaming stall still fails them, and no
limit is raised.

## Evidence (measured 2026-12-12)

CI logs: run 48969547497 (gpu-odroid, job 150617461770) and run 48969827199 (gpu-futro, job 150618306371).

Reproduction: the same teleport on the local GPU browser with CDP `Emulation.setCPUThrottlingRate` 6, the sampler extended to
keep every row.

### `test_no_pop_in_after_a_teleport` -- measurement artefact

- futro: `popped` 14 of 28 detail layers, values 0.30–0.38, `skipped {}`. odroid: one at 0.309, two stalls.
- The page's fade is **wall-clock**: `layerValue` = `(t - t0) / FADE_MS` with `FADE_MS = 500` (`zuerich-streamer.js:8`, `:28-32`).
  The fade clock starts on the first tick after the build (`advanceFades`, `:221-224`), so a layer is drawn at 0 and then
  advances by `frame gap / 500` per frame.
- The test calls a layer "popped" when its first value above 0 is over `FIRST_FRAME_FADE = 0.3` and the frame gap was under
  `STALL_MS = 250`. 0.3 of 500 ms is 150 ms. So **every frame gap between 150 and 250 ms reads as a pop**, which is exactly the
  window 0.30–0.48 seen on CI.
- Reproduction at 6x: 13 detail and 17 buildings layers "popped" with the old rule. Every one of them had a sample **at 0 in the
  frame before**, and its first value matched `gap / 500` within 39 ms (max of all layers; 34 ms unthrottled). No layer jumped
  more than the elapsed time explains. Unthrottled: no pops.
- The remaining excess (up to 39 ms on the first step, 86 ms on any step at 6x) is in-frame time the rAF gap does not see: a
  teleport frame ticks the streamer for `TELEPORT_BUDGET_MS = 60` (`main.js:67`, `:405-410`) plus one overshooting build step.

So the page fades correctly on slow frames; the test's fixed fraction is a frame-time threshold in disguise.

### `test_drive_badenerstrasse_streams` -- hardware-bound budget, real cost tracked in #1748

- odroid: `AssertionError: 92.5` = `maxBuildMs`. Everything functional held: `queued<= 1`, `notLoaded 0`, 6 tiles, no
  `stuck`/`lost` findings. Values 25–92 across PRs are the same assertion.
- `maxBuildMs` is the longest wall-clock build slice of one frame: the budget (4–12 ms, `zuerich-build-budget.js`) plus the last
  step that overshoots it. The 25 ms limit (`MAX_BUILD_MS`) is calibrated on the GPU browser's CPU. On a CPU several times slower
  one build step alone takes several times longer, so the limit cannot hold there whatever the page does.
- Reproduction at 6x CPU throttle on the GPU browser: `maxBuildMs` 154.7, longest single step 147 ms, and still `queued<= 1`,
  `notLoaded 0`, 1054 frames. The overshoot scales with the CPU; the streaming does not break.
- The part that is a real defect on any CPU -- GC pauses inside build steps -- is #1748 (spec
  `2026-12-12-zuerich-tile-gc-pauses-design.md`), which keeps `MAX_BUILD_MS = 25`.
- The streaming itself (the test's name and purpose: the car always stands on a loaded tile, the queue stays short) passes on
  the slow runners.

This is the same class as the fps checks, which are already `@local_gpu_checks_only` ("hardware-bound check", `tests/
test_poc_webgpu_zuerich.py:43-45`).

## Approaches

1. **Frame-relative pop rule + split the build budget into a local-only test (chosen).** The fade test judges each layer against
   the time that actually passed; the drive test keeps every functional streaming check on all runners and moves the one
   CPU-wall-clock limit, unchanged, to the GPU browser where it is calibrated.
2. **Pin both tests to a fast runner class.** Rejected: it needs a new runner label (homelab runner registration, outside the
   repo) and a `.github/workflows/tests.yml` change the pipeline's App token cannot push; and it would hide that the fade rule is
   wrong rather than fix it.
3. **Measure the fade in sim time / frames on the page.** Rejected: the fade is meant to last 0.5 s of real time; changing the page
   to frame-based fades changes what players see on slow machines to make a test pass.
4. **Raise `FIRST_FRAME_FADE` / `MAX_BUILD_MS`.** Rejected: loosening.

## Design

### Fade rule (`tests/zuerich_fades.py`, new, no browser)

`fade_outcome(rows, layer)` moves out of the shots file into a small module so it can be unit-tested without a browser. Rows stay
`[rAF time, detail, buildings, gap]`. Constants:

- `FADE_MS = 500` -- mirror of the page's `FADE_MS` (`zuerich-streamer.js:8`).
- `FRAME_SLACK_MS = 100` -- in-frame time outside the rAF gap (60 ms teleport tick loop plus one step; measured max 39 ms first
  step, 86 ms any step at 6x throttle).
- `MIN_FADE_SECONDS = 0.4` stays.

Rule, in order:

1. never > 0 → `skipped "never shown"`; never 1 → `skipped "never full"` (unchanged).
2. first value > 0 is `v` after gap `g`: if `v * FADE_MS > g + FRAME_SLACK_MS` → `popped (v, g)` -- the layer moved further than
   the elapsed time allows.
3. `v >= 1` → `skipped "stall g ms"` -- the whole fade fit into one frame gap, its duration cannot be measured.
4. otherwise `measured` = `(full time - first time) / (1 - v)` (unchanged extrapolation).

This is stricter than today on fast frames (at 16 ms the limit is 0.23, today 0.3) and correct on slow ones. A layer that appears at
full, or a fade whose clock starts before its first draw (the #1551 bug, 0.44 at the first visible frame), still fails.
`FIRST_FRAME_FADE` and `STALL_MS` go away. `MIN_MEASURED_SHARE = 0.8` and the `>= 0.4 s` check stay. Simulated on the 6x data:
28/28 and 26/28 measured, min 0.455 s, no pops; unthrottled 28/28, min 0.491 s.

### Drive (`tests/test_poc_webgpu_zuerich_shots.py`)

- A helper `drive_badenerstrasse(page)` does the route and the sampled drive (today's body).
- `test_drive_badenerstrasse_streams` keeps `queued <= 40`, `notLoaded == 0`, `>= 6` tiles, no findings, and prints `maxBuildMs`.
- New `@local_gpu_checks_only test_drive_badenerstrasse_build_budget` drives the same route and asserts
  `maxBuildMs <= MAX_BUILD_MS` (25, unchanged). On CI it shows as skipped with the hardware-bound reason.
- The module docstring names the new local-only check.

## Non-goals

- No page change (`poc/webgpu-zuerich/`), no workflow change, no runner labels.
- No limit raised: `MAX_BUILD_MS`, `MIN_FADE_SECONDS`, `MIN_MEASURED_SHARE`, the drive's queue/tile checks stay.
- GC pauses in build steps stay with #1748.
- No CHANGELOG entry (PoC tests only).

## Testing

- `tests/test_zuerich_fades.py` (pure Python): smooth 60 fps fade → measured ~0.5 s; 6 fps fade (gap 167, first 0.334) →
  measured; 0 then 1.0 after 16 ms → popped; first 0.44 after 16 ms → popped; 0 then 1.0 after 600 ms → skipped stall; the CI
  values (0.3086 after a 160 ms gap) → measured; never full → skipped.
- On the GPU browser: `test_no_pop_in_after_a_teleport`, `test_drive_badenerstrasse_streams` and
  `test_drive_badenerstrasse_build_budget` (with `PW_GPU_LOCAL_CHECKS=1`).
