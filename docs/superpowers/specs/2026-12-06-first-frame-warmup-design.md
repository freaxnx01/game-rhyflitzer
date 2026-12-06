# First frame behind the loading screen (#238) — design

## Intent

On a slow or busy machine the game freezes for 30 s+ after the loading screen disappears: the first `renderer.render`
still compiles shader programs, uploads every visible buffer and texture to the GPU, and draws the first shadow map, all in
one blocking task. Browser tests pay for it with 180 s start-click timeouts; players see a frozen start menu that
does not take clicks.

The goal is not a faster GPU but a **non-surprising start**: the expensive first-frame work happens while the loading
screen is still up and says so, the first frame of the real loop is cheap, and a test can prove that and measure it.

## Current state (recon, 2026-12-06)

- The issue predates #734/#906. `game.js:8944-8963` already pre-compiles the outside and the cave look with a
  **synchronous** `renderer.compile(scene, camera)` in the `paint` stage, plus a warm lambert mesh for the landmarks.
- After that, `endLoading()` (`game.js:200`, called at `game.js:9048`) drops the loading overlay and
  `requestAnimationFrame(loop)` (`game.js:9054`) runs the first frame. That first `renderer.render` is where the
  geometry/texture uploads and the shadow pass (`renderer.shadowMap.enabled = St.shadows`, `game.js:3674`) happen, plus
  any program `compile()` missed (shadow depth programs, materials hidden at compile time).
- Load stages and their weights live in the pure module `loading.js` (`LOAD_STAGES`, `LOAD_WEIGHTS`), tested in
  `tests/loading.test.mjs`; every stage needs a `load_<stage>` line in `strings.js` in `en` and `de`
  (`strings.js:810`, `strings.js:1764`).
- `loadStage` already logs per-stage durations to the console (`game.js:186-198`), but nothing is exposed to tests.
- three.js is r187 from the import map (`index.html:1106`); `WebGLRenderer.compileAsync` exists there.
- `renderer.info.programs.length` is already exposed (`__mm.cave().programs`, `game.js:5732`) and `test_hideout.py`
  uses it to assert "no new programs".
- `tests/conftest.py` can drive a real GPU browser through `PW_CDP_ENDPOINT` (#304, `tests/gpu_browser.py`).

## Goals

1. The shader programs, buffer/texture uploads and the first shadow pass of the start view happen **before**
   `endLoading()`, in a new loading stage with its own line.
2. The pre-compile uses `renderer.compileAsync`, so with `KHR_parallel_shader_compile` (desktop GPUs) the programs
   link in parallel and the loading screen stays responsive.
3. `window.__mm.boot()` reports the boot timings: per-stage ms, the pre-compile ms, the warm-up render ms, the first
   loop frame ms, and the program count after the warm-up and after the first loop frame.
4. A browser test proves the first loop frame compiles **no new program** (count after warm-up == count after the
   first frame).
5. A measurement script records first-frame numbers for the real world and for the blocked-terrain path, and the
   results (before/after this change, SwiftShader) are written to `docs/ai-notes/`.

## Non-goals

- Lowering the 180 s start timeouts in existing tests. They can be tightened in a follow-up once the numbers are known.
- Fixing *why* the blocked-terrain path is slower. This change measures and documents it; a fix is a follow-up issue.
- Reducing the number of distinct materials/programs. The report counts them; deduplication is a follow-up.
- A real desktop-GPU number is not required for the PR (the agent box has no GPU); the script supports
  `PW_CDP_ENDPOINT` so a human can add it.

## Anti-goals

- The total load time grows noticeably (> ~1 s on SwiftShader) — moving work must not add work.
- The loading bar stalls at 100 % with no line explaining it.
- Late models (`compileLooks`, `game.js:8968`) change behaviour.

## Approaches

1. **Warm-up render + `compileAsync` in a new `gpu` stage (chosen).** After the existing pre-compile, render one frame
   from the start camera behind the overlay, then drop it. Moves all first-frame costs onto the loading screen; minimal
   code; testable via program counts.
2. **`compileAsync` only.** Helps desktop GPUs (parallel linking) but leaves uploads and the shadow pass on the first
   frame; on SwiftShader nothing changes. Not enough on its own.
3. **Progressive reveal** (draw the world in chunks across frames, hide what is not uploaded yet). Real reduction of
   the freeze, but a large change to the scene graph with visible pop-in; out of proportion until measurements show
   uploads, not compiles, dominate.

## Design

- `loading.js`: new stage `gpu` **after** `paint` (the last stage), since the pre-compile it builds on runs inside
  `paint` after `applyStyle`. Weight 8 as a first guess, adjusted from the
  measurement (Task 5). New pure helper `bootTimings(marks)` turns ordered `[name, t]` marks into
  `{ name: ms-since-previous }`.
- `strings.js`: `load_gpu` in `en` and `de` (tongue-in-cheek like the others).
- `game.js` paint block: `await renderer.compileAsync(scene, camera)` instead of `renderer.compile(scene, camera)` for
  both looks (cave first, as today). Marks `precompile` around it.
- `game.js` after the paint block: `await loadStage('gpu')`, then one `renderer.render(scene, camera)` (try/catch:
  a failure logs a warning and the game starts as before), mark `warm`, record `renderer.info.programs.length`.
- `loop`/`frame`: on the first real frame, mark `first` after `renderer.render` and record the program count once.
- `window.__mm.boot()` returns `{ stages, precompileMs, warmMs, firstFrameMs, programsWarm, programsFirst }`.
- Logging follows the base rule: "about to warm up the GPU" / "warm-up render took N ms".

### Left to the builder

- Exact `load_gpu` wording (both languages).
- Whether the warm-up render also needs `drawMirror` (only if the mirror is visible at start and the program test
  shows new programs).

## Acceptance (summary)

See the issue body; in short: new `gpu` stage with lines in both languages; `compileAsync` in the paint pre-compile;
`__mm.boot()`; a Playwright test asserting no new programs on the first loop frame and an empty console; measurement
note in `docs/ai-notes/`; CHANGELOG entry.
