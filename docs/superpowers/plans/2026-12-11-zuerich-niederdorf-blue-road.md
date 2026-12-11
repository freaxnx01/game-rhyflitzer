# Zuerich Niederdorfstrasse blue road (#1577) - implementation plan

Spec: `docs/superpowers/specs/2026-12-11-zuerich-niederdorf-blue-road-design.md`. Buildless PoC under
`poc/webgpu-zuerich/`; verification is the GPU browser via `PW_CDP_ENDPOINT` (never SwiftShader), run in the
foreground, one Playwright file only. No new dependencies.

### Task 1: failing colour test

**Files:** `tests/test_poc_webgpu_zuerich_shots.py`

Add a test in the existing file (it has `gpu_browser`, `screenshot_pixels`, `local_gpu_checks_only`). Per time
preset in `["golden", "midday"]`: `page.evaluate("() => window.__poc.goToSpot('Niederdorfstrasse')")`, wait
for `__poc.settle()`, `__poc.setTime(t)`, wait ~3 s, screenshot 1920x1080 and take the mean RGB of two patches:
shaded road `(600, 880, 780, 960)` and sunlit road `(1250, 560, 1500, 640)` (the measured positions at the
start pose; if the pose or camera changed, re-pick one patch on the carriageway in shade and one in sun and
note the boxes in a comment). Assert shaded b/r <= 1.6, sunlit b/r <= 1.25, and shaded luminance below sunlit.
Run it: it must FAIL with the baseline numbers (shaded b/r about 3.4, sunlit about 1.4). Commit the failing test.

### Task 2: neutral asphalt albedo

**Files:** `poc/webgpu-zuerich/js/zuerich-materials.js`

In `createRoadSurfaceMaterial` replace `cAsphaltDark`/`cAsphaltLight` (currently `0x3f4145`/`0x6b6d71`) by a
neutral to slightly warm pair of similar lightness (start with `0x444240`/`0x6d6a67`). Re-run Task 1's test and
tune the two colours until it passes; keep luminance close to the old pair so the road does not turn light.
Run `node --test` on the existing `tests/poc-zuerich-*.test.mjs` files that touch materials, if any.

### Task 3: pavement beside the road (only if still blue)

**Files:** `poc/webgpu-zuerich/js/zuerich-ground.js`

Take a third patch on the paved ground beside the carriageway (the shaded grey-teal ground right of the car in
the baseline shot). If its b/r is above 1.8 after Task 2, give the pavement vertex tone (around
`pavementNoise`, `PAVEMENT_VARIATION`, `zuerich-ground.js:41,127`) the same warm correction and assert it in the
Task 1 test. If it is already fine, skip and say so in the PR.

### Task 4: visual check and changelog

**Files:** `CHANGELOG.md`

Take chase-view screenshots at spots 1, 2 and 3 (golden and midday) and compare with the baseline: no road
turns white or too bright, Limmatquai not worse. Add one hand-written `[Unreleased]` entry
(`TZ=Europe/Zurich date '+%F %H:%M'` timestamp, 1-3 bold keywords, written for the player), e.g. that the
**road** in the shade of Niederdorfstrasse is **asphalt grey** instead of blue. Run the full node test files
under `tests/poc-zuerich-*.test.mjs` once. Do not run the whole ~2 h Playwright suite.
