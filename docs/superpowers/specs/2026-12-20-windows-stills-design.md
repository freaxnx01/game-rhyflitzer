# Loading-stills test on the Windows GPU runners (#2346)

## Problem

`tests/test_attract.py::test_stills_show_while_hochrhein_loads` fails on every run on the Windows GPU runners
(`gpu-desktop-*`) at `page.wait_for_selector("#attractstills.on img.shown", state="attached", timeout=120000)`
(test_attract.py:47). It passes on the Linux GPU browsers.

## Cause (with evidence)

The stills **do** run on Windows. The test misses them because it polls for a state that lasts only as long as the
build, and on the Windows desktop the test-layout build is too short for the poll to land inside it.

Evidence from run 50608252137 (`failed-0/pytest.log`, `junit-0/junit.xml`):

- The page fetched `GET /assets/attract/plane-rhine.webp` and `GET /assets/attract/heli-holzbruecke.webp` at 13:35:58.
  Only `startAttractStills()` (game.js:583-593) sets those sources (grep: no other code references the stills), and it
  sets `.on` on the box and `.shown` on the front image in the same synchronous call (game.js:589, 601, 613).
  So the selector was true in the DOM from 13:35:58 on. The light profile is ruled out: it returns early at
  game.js:584 and would fetch no stills.
- `GET /data/attract-hochrhein.json` followed at 13:35:59. The same `stillsShown(REGION.id, GFX.profile)` gate guards
  it (game.js:10549), a second proof that the profile was not `light`. On the GPU browser this fetch comes in the
  `cars` stage, about 0.2 s before `endLoading()`.
- Only `stopAttractStills()` (game.js:619-626, called from `endLoading()` at game.js:259) removes `.shown`.
  So the selector is true from stills start to end of build. On Windows that is under about 2 s.
- The test layout loads fast on Windows: `test_no_stills_for_other_worlds` takes 2.1 s and `test_start_right_after_load`
  takes 4.0 s in total, browser start included (junit). The other 19 attract tests passed, so the build itself completes.
- Playwright polls `wait_for_selector` from the driver at 0, 20, 50, 100, 100 and then every 500 ms. Each poll is
  several CDP round trips, and each round trip needs a free main thread. The build blocks it between stages
  (`loadStage` → `nextPaint`, game.js:242-256). Measured on the cirrus GPU browser (2026-12-20, scratch probe):
  `goto` returned at 2.32 s with the stills already on (`on: true, shown: true, loading: true`), but
  `wait_for_selector` reported the match only at 3.92 s, 1.6 s later. The build ended at 5.32 s. So on Linux the
  window (about 3 s after `goto`) is just long enough. On the faster Windows build it is not. Once the build ends, the
  state never comes back, so the 120 s timeout cannot help.

Hypothesis (c) is ruled out for the selector. `--use-angle=d3d11` and the webp decode cannot keep a class off an
element: `.on` and `.shown` are set in plain DOM code, not after a decode or a paint.

## Players

Not affected. The stills start as designed on Windows. A real Hochrhein load builds the full OSM world, which takes many
seconds even on a fast PC, so the stills show the whole time. Only the test layout (world file and terrain 404ed) is
so short.

## Fix

Make the test observe the state by recording it, not by polling it. Before navigation, an init script installs a
`MutationObserver` on `document` (`subtree`, `childList`, `attributes` with `attributeFilter: ['class']`). The first
time `#attractstills.on img.shown` exists, it stores `{ loading, src, w, h }` in `window.__stillsSeen`. That is the
same data the test reads today. After `loaded(page)` the test reads the record and keeps its assertions: the overlay
still loading, a `.webp` from `assets/attract/`, and a still that fills the screen. It also keeps its check that the box
loses `.on` after the load. A missing record fails with a message that carries `__mm.gfx()` (profile, reason, loading
marker), `navigator.deviceMemory` and the page's stills console lines. If the fix is wrong, the next Windows run then
shows why.

The probe was tried on the cirrus GPU browser. It recorded
`{loading: True, src: 'assets/attract/plane-rhine.webp', w: 1382, h: 778}` (the width includes the Ken Burns scale).

`boot()` gets an optional `init_script` argument that is added with `page.add_init_script` before `page.goto`. The
other tests are unchanged.

## Not done

- No timeout change. The load is not slow; it is faster than the poll.
- No game code change, and no CHANGELOG entry (CI only).
