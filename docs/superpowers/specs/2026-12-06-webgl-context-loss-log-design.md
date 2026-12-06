# Log a lost WebGL context in browser tests (#747) — design

## Problem

Browser tests failed intermittently on a page error `Cannot read properties of null (reading 'trim')`
(`test_cave_switches_happen_deep_in_the_tunnel_not_at_the_portal`, `test_lift_shaft_pattern_rises_riding_down_and_sinks_riding_up`).
The failure text points at game code but the game has no such bug.

## Cause (found 2026-11-10 in the issue comment, re-checked 2026-12-06)

three.js r170 called `gl.getProgramInfoLog(program).trim()` and `gl.getShaderInfoLog(shader).trim()`. Both return `null` once the
WebGL context is lost, which throws that TypeError from inside the render loop. The context was lost because the GPU browser
crashed in the same runs (`TargetClosedError`, CDP timeouts; see #641, #616, #746).

three.js r187, pinned since #1375 (`index.html:1107`), guards both: `gl.getShaderInfoLog( shader ) || ''` (`three.module.js` 0.187.0
line 6039) and `gl.getProgramInfoLog( program ) || ''` (lines 6804-6806), measured by fetching the pinned file. So this exact error
cannot come from three.js any more. A lost context can still break a test, with a different symptom.

## Design

The part of the issue that is still open is the diagnosis cost: a lost context looked like a game bug. Make it visible.

1. New `tests/context_loss.py`: an init script that listens for `webglcontextlost` on `document` in the capture phase (the event does
   not bubble, capture reaches it) and calls `console.error("[infra] WebGL context lost")`; a Python console handler on the context
   prints `INFRA: WebGL context lost` to stderr. pytest shows it under "Captured stderr" of the failing test.
2. `tests/conftest.py` wraps `Browser.new_context` and `Browser.new_page` with it, the way `hermetic_api` is wired
   (`conftest.py:44-55`, installed in `pytest_configure`, removed in `pytest_unconfigure`). One seam covers every test file; the ~30
   per-file `pageerror` hooks stay as they are.
3. Nothing is filtered or swallowed. A page error still fails the test. The log only names the likely cause.

## Out of scope

Runner stability (#641, #616, #746). Re-running tests on context loss. Any change to `game.js`.

## Acceptance criteria

- A page that loses its WebGL context prints `INFRA: WebGL context lost` on stderr in a Playwright test.
- A page that keeps its context prints nothing.
- Contexts made through `Browser.new_context` and `Browser.new_page` both get the hook; the hermetic gallery/SRF/tutorial routes still apply.
- No existing test is edited; no test is skipped or loosened.

## Assumptions

- **A1** [high] The reported error is already gone with the r187 bump. Rejected: patching or wrapping three.js `.trim()`.
  `three.module.js` 0.187.0 lines 6039 and 6804-6806 guard with `|| ''`; `index.html:1107` pins r187.
- **A2** [med] Add a log only, no error filtering. Rejected: ignoring page errors that contain `reading 'trim'` while the context is
  lost, which the issue comment offered. It would swallow errors (base rule 6), and the string no longer occurs.
- **A3** [med] One conftest seam, not per-file edits. Rejected: touching the ~30 `page.on("pageerror")` hooks
  (`tests/test_hideout.py:36` and others). `conftest.py:44-55` already wraps `Browser.new_page` for the gallery stub.
- **A4** [med] Output goes to stderr via pytest capture. Rejected: failing the test on context loss, and a report file. Failing would
  turn a flaky-infra signal into a new red test in runs that never looked at it.
- **A5** [med] No CHANGELOG entry and no version bump: test tooling, nothing a player sees.
- **A6** [med] The issue's "fix the runner's stability" option is not done here. It lives in #746 (`tests/gpu_browser.py:7-10`).

## Consequences

- A failing run that lost its context says so in its captured output; reviewers stop chasing the game code.
- Every browser context gets one more init script and one console listener; the cost is negligible next to loading the world.
