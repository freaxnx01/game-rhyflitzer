# First-frame warm-up behind the loading screen (#238) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the first frame's shader compilation, GPU uploads and first shadow pass onto the loading screen, expose
the boot timings as `window.__mm.boot()`, and prove the first loop frame compiles no new program.

**Architecture:** A pure helper in `loading.js` turns ordered boot marks into durations and a new last load stage
`gpu` names the warm-up. `game.js` switches the paint-stage pre-compile to `renderer.compileAsync`, then renders one
warm-up frame behind the overlay before `endLoading()`, and records the first real loop frame. A Playwright test
asserts program counts; a script plus an ai-note record the numbers.

**Tech Stack:** Vanilla ES modules, three.js r187 (import map, `index.html:1106`), `node --test`, pytest + Playwright
(SwiftShader args as in `tests/test_hideout.py:17`).

**Spec:** `docs/superpowers/specs/2026-12-06-first-frame-warmup-design.md`

## Global Constraints

- Buildless: no `package.json` changes, no new dependency, no bundler (stack overlay guardrails).
- User-facing text in `en` and `de` (`strings.js`), German with real umlauts.
- Logging: one line before ("about to …") and one after ("… took N ms") each new operation, `console.info`;
  failure `console.warn` with the error.
- Do not lower existing test timeouts (spec non-goal).
- `compileLooks` (`game.js:8966-8975`, late models) stays synchronous and unchanged.
- Browser checks run in the **foreground**, never `run_in_background`; commit and push before running them.
- CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, written for
  the player.

## Review Focus

1. **Warm-up render throws** (context lost, a material error): the game must still start — try/catch, `console.warn`,
   `endLoading()` still runs. Pinned by Task 2's review of the code path (no browser can force it cheaply); keep the
   try/catch around the render only.
2. **First frame takes the frozen branch** of `loop()` (`lm !== 'run'`, e.g. car-select open at start): the first-frame
   mark must be recorded on whichever branch renders first. Task 3's test reads `__mm.boot()` without assuming a branch.
3. **Background tab during load** (no rAF): `compileAsync` resolves via its own polling, `nextPaint` falls back to
   `setTimeout(100)` — the boot must not hang. Task 2 uses `await` only on `compileAsync` and `loadStage`.
4. **Generated world / no terrain** (`?world=`, blocked `.mmh`): the warm-up must not depend on `REAL`/`L`. Task 4's
   script runs the blocked-terrain path and must finish.
5. **`__mm.boot()` called before the first frame**: returns `null` for the missing fields, never throws — `bootTimings`
   returns `{}` for short input (Task 1 test) and `__mm.boot` maps absent keys to `null` (Task 2 interface).

---

### Task 1: `bootTimings` helper and the `gpu` load stage

**Files:**
- Modify: `loading.js` (`LOAD_STAGES`, `LOAD_WEIGHTS`, new export)
- Modify: `strings.js:810` (en) and `strings.js:1764` (de): add `load_gpu` after `load_paint`
- Test: `tests/loading.test.mjs`

**Interfaces:**
- Produces: `LOAD_STAGES` ends with `'paint', 'gpu'`; `LOAD_WEIGHTS.gpu = 8`.
- Produces: `bootTimings(marks: Array<[string, number]>) -> Record<string, number>` — for each mark after the first,
  `name -> round(t - previous t)`; empty or one-mark input → `{}`. Throws `Error('boot marks out of order')` if a `t`
  decreases.

- [ ] **Step 1: Write the failing tests** (append to `tests/loading.test.mjs`, import `bootTimings`)

```js
test('loadStages_GpuIsTheLastStage_AfterPaint', () => {
  assert.deepEqual(LOAD_STAGES.slice(-2), ['paint', 'gpu']);
});

test('bootTimings_OrderedMarks_DurationsSincePreviousMark', () => {
  assert.deepEqual(bootTimings([['start', 100], ['precompile', 350.4], ['warm', 900], ['first', 950]]),
    { precompile: 250, warm: 550, first: 50 });
});

test('bootTimings_NoOrOneMark_Empty', () => {
  assert.deepEqual(bootTimings([]), {});
  assert.deepEqual(bootTimings([['start', 5]]), {});
});

test('bootTimings_TimeGoesBack_Throws', () => {
  assert.throws(() => bootTimings([['a', 10], ['b', 5]]), /out of order/);
});
```

The existing `loadStrings_EveryStageHasAMessage_InBothLanguages` test covers `load_gpu` in both languages.

- [ ] **Step 2: Run, expect FAIL**

Run: `node --test tests/loading.test.mjs`
Expected: FAIL — `bootTimings` not exported, last stage is `paint`, `load_gpu` missing.

- [ ] **Step 3: Implement** — add `'gpu'` to `LOAD_STAGES` after `'paint'`, `gpu: 8` to `LOAD_WEIGHTS` (comment: first
  guess, re-weighed from Task 4's measurement), `bootTimings` as specified. Strings, same tone as the neighbours:
  - en `load_gpu: 'Teaching the graphics card the scenery …'`
  - de `load_gpu: 'Der Grafikkarte die Landschaft beibringen …'`

- [ ] **Step 4: Run, expect PASS**

Run: `node --test tests/loading.test.mjs tests/about.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add loading.js strings.js tests/loading.test.mjs
git commit -m "feat(loading): gpu load stage and boot timing helper (#238)"
```

### Task 2: `compileAsync` pre-compile, warm-up render, boot marks in `game.js`

**Files:**
- Modify: `game.js:8944-8963` (paint block), `game.js:8977-8986` (`loop`, `frame`), `game.js:9048` (`endLoading()` call
  site), import of `bootTimings` from `./loading.js`
- Test: Task 3's browser test (this task's deliverable is only observable in a browser)

**Interfaces:**
- Consumes: `bootTimings`, stage `'gpu'` (Task 1).
- Produces: module-level `const BOOT = { marks: [['start', 0]], programsWarm: null, programsFirst: null }`.
- Produces: `function markBoot(name: string): void` — pushes `[name, performance.now()]`.
- Produces: `function noteFirstFrame(): void` — guard clause: returns if `BOOT.programsFirst !== null`; else
  `markBoot('first')`, `BOOT.programsFirst = renderer.info.programs.length`, `console.info` the first-frame ms.
- Produces: `window.__mm.boot = () => ({ stages, precompileMs, warmMs, firstFrameMs, programsWarm, programsFirst })` —
  `stages` = a copy of the per-stage ms `loadStage` already measures (record them into an object in `logStageDone`),
  the three `*Ms` from `bootTimings(BOOT.marks)` (`precompile`, `warm`, `first`; `null` when absent).

- [ ] **Step 1: Pre-compile with `compileAsync`.** In the paint block, mark `precompile-start` before and
  `precompile` after; replace both `renderer.compile(scene, camera)` calls with `await renderer.compileAsync(scene,
  camera)`, keeping the order (cave look first via `setCave(true, 1)` / `setCave(false)`, then the day look) and the
  warm landmark mesh. `precompileMs` is then the gap `precompile-start → precompile` (name the marks so
  `bootTimings` yields exactly that under the key `precompile`).

- [ ] **Step 2: Warm-up render.** After the paint block and before `endLoading()`: `await loadStage('gpu')`,
  `markBoot('warm-start')`, log "Building the world: about to render a warm-up frame behind the loading screen.",
  `renderer.render(scene, camera)` in a try/catch (`console.warn('warm-up render failed, the first frame pays instead',
  err)`), `markBoot('warm')`, `BOOT.programsWarm = renderer.info.programs.length`, log the ms.

- [ ] **Step 3: First frame.** Call `noteFirstFrame()` directly after `renderer.render(scene, camera)` in **both**
  branches of `loop` (the frozen branch at `game.js:8979` and the end of `frame()`), and `markBoot('first-start')` at
  the top of the first `loop` call only (guard on `BOOT.programsFirst === null` and no `first-start` mark yet).
  `frame()` is also run by `__mm.tick`; the guard makes later calls no-ops.

- [ ] **Step 4: Expose `window.__mm.boot`** next to the other `__mm` hooks in that region.

- [ ] **Step 5: Smoke-check the console** — `python3 -m http.server 8000` and load `http://localhost:8000/` headless
  once (the Task 3 test does this); the loading screen shows the new line, and the console logs the warm-up lines.

- [ ] **Step 6: Commit and push**

```bash
git add game.js
git commit -m "perf(start): pre-compile async and render a warm-up frame behind the loading screen (#238)"
git push
```

### Task 3: Browser test — no new program on the first frame

**Files:**
- Create: `tests/test_boot.py`

**Interfaces:**
- Consumes: `window.__mm.boot()` (Task 2), `start_ready` from `tests/conftest.py:27`, `server` fixture.

- [ ] **Step 1: Write the test** (module docstring: "#238 … Slow (Playwright): run in the foreground.")

```python
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

def test_boot_FirstLoopFrame_CompilesNoNewProgram(server):
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_function(start_ready(), timeout=240000)
        page.wait_for_function("() => window.__mm.boot().programsFirst !== null", timeout=180000)
        boot = page.evaluate("() => window.__mm.boot()")
        br.close()
    assert errors == []
    assert boot["programsWarm"] is not None and boot["programsWarm"] > 0, boot
    assert boot["programsFirst"] == boot["programsWarm"], f"the first frame compiled new programs: {boot}"
    assert boot["precompileMs"] is not None and boot["warmMs"] is not None and boot["firstFrameMs"] is not None, boot
    assert "gpu" in boot["stages"] and "paint" in boot["stages"], boot
```

- [ ] **Step 2: Run against Task 2, expect PASS**

Run: `pytest tests/test_boot.py -v` (foreground, generous timeout)
Expected: PASS. If `programsFirst > programsWarm`, the warm-up missed a material that the first frame shows (e.g. the
mirror's pass): add the missing render (`drawMirror`) to the warm-up, not a looser assert.

- [ ] **Step 3: Regression sanity** — `pytest tests/test_hideout.py::test_cave_mode_toggles_and_restores -v`
  (shares the program-count invariant with #201/#906). Expected: PASS.

- [ ] **Step 4: Commit and push**

```bash
git add tests/test_boot.py
git commit -m "test(start): the first loop frame compiles no new program (#238)"
git push
```

### Task 4: Measurement script, ai-note, weights, CHANGELOG

**Files:**
- Create: `scripts/first_frame.py`
- Create: `docs/ai-notes/2026-12-06-first-frame-measurements.md`
- Modify: `loading.js` (`LOAD_WEIGHTS.gpu`, and `paint` if the pre-compile moved its share), `CHANGELOG.md`

**Interfaces:**
- Consumes: `window.__mm.boot()`.
- Produces: `python3 scripts/first_frame.py [--runs N] [--block-terrain] [--url URL]` — prints one JSON line per run
  (`__mm.boot()` plus `loadTotalMs` = sum of stages) and a median line. Serves the repo itself with
  `http.server` on a free port when `--url` is omitted. Uses SwiftShader args by default; if `PW_CDP_ENDPOINT` is set,
  connects over CDP instead (`tests/gpu_browser.py`'s `resolve_endpoint`), so a human can add a real-GPU number.
  `--block-terrain` routes `**/data/terrain_hochrhein.mmh` to 404, as `tests/test_jump.py:47` does.

- [ ] **Step 1: Write the script** (no test — a measurement tool; it must exit 0 and print valid JSON).

- [ ] **Step 2: Measure** (foreground; record the box load from `uptime` with each set): 3 runs each of
  real terrain and `--block-terrain`, on this branch and on `main` (on `main`, `__mm.boot` does not exist — record the
  per-stage console lines and the time from `endLoading` to the first frame via `__mm.frameMs(1)` instead).

- [ ] **Step 3: Write the ai-note** — table of the medians (stage times, precompileMs, warmMs, firstFrameMs, programs),
  the box load, before/after, and the blocked-terrain gap with a one-paragraph hypothesis. If the blocked-terrain
  path is more than 2× slower than the real one, say so and leave it as a follow-up (do not fix here).

- [ ] **Step 4: Re-weigh** `LOAD_WEIGHTS.gpu` (and `paint`) to the measured share, rounded like the others; update
  the comment above `LOAD_WEIGHTS` with the date and total. Run `node --test tests/loading.test.mjs` → PASS.

- [ ] **Step 5: CHANGELOG** under `[Unreleased]` → `### Changed`, e.g.
  ``- `<timestamp>` The **first frame** no longer freezes the start menu: the graphics card is **warmed up** behind the loading screen, which now says so.``

- [ ] **Step 6: Commit and push**

```bash
git add scripts/first_frame.py docs/ai-notes/2026-12-06-first-frame-measurements.md loading.js CHANGELOG.md
git commit -m "docs(perf): first-frame measurements and re-weighed gpu stage (#238)"
git push
```

### Task 5: Full verification

- [ ] **Step 1:** `node --test tests/` → all pass.
- [ ] **Step 2:** `pytest tests/test_boot.py tests/test_jump.py -v` (foreground) → pass, console empty.
- [ ] **Step 3:** Manual checklist from the stack overlay: page loads with an empty console, the loading screen shows
  the `gpu` line in EN and DE (toggle via `#gg-lang-toggle` on a reload), the start menu takes a click right after
  the overlay drops.
