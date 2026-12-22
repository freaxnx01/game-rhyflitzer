# Intro soft dips Implementation Plan (#2249)

**Goal:** Between two Intro scenes the screen fades to black over 0.6 s and back in, instead of cutting to black.

**Design:** `docs/superpowers/specs/2026-12-19-intro-soft-dips-design.md`. **Re-check every line reference with `grep -n` first.**

## Global constraints

- `attract.js` stays pure (no DOM, no three.js).
- Scene lengths (`seconds`) and `minDip` do not change.
- Run only `node --test tests/attract.test.mjs` (foreground). No browser suite, no Playwright.
- CHANGELOG entry: German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, under `[Unreleased]` / `### Changed` (create the heading if absent), bold 1-3 keywords.

### Task 1: scheduler phase `out`

**Files:** `attract.js`, `tests/attract.test.mjs`

1. Failing tests in `tests/attract.test.mjs` (names `attractStep_...`):
   - `attractStep_SceneTail_EntersOutPhaseForTheFadeOut`: from a playing state (as in the existing "SceneRunning" test), stepping to `seconds - ATTRACT_TIMING.fadeOut + 0.05` gives `phase 'out'`, `action null`, same `index`, `t` equal to the stepped time (not reset).
   - `attractStep_OutPhase_DipAfterTheSceneSeconds`: from phase `'out'`, stepping past `seconds` gives phase `'dip'`, `t 0`, `placed false`, `index + 1` (wrap to 0 at the end of the order).
   - `attractStep_SceneRunning_StaysInPlayUntilTheFadeOutStarts`: at `seconds - fadeOut - 0.1` the phase is still `'play'`.
   - `ATTRACT_TIMING_FadeOut_MatchesTheDipCss`: read `../index.html`, find the `#attractdip.on{...}` rule, parse its `transition:opacity <n>s`, assert `n === ATTRACT_TIMING.fadeOut`.
   Run `node --test tests/attract.test.mjs`: new tests fail.
2. In `attract.js`: add `fadeOut: 0.6` to `ATTRACT_TIMING` (update the comment above it). Replace the `if (state.phase === 'play')` branch of `attractStep` by one for `'play'` and `'out'`: `t >= scene.seconds` -> advance to the next scene, phase `'dip'`, `t 0`, `placed false` (as today); otherwise return `{ ...state, t, phase: t >= scene.seconds - ATTRACT_TIMING.fadeOut ? 'out' : 'play' }`, action `null`. Update the file's header comment/`attractStep` doc for the new phase.
3. Run `node --test tests/attract.test.mjs`: all green, including the existing "SceneOver", "SceneRunning" and "WrapsToTheFirstScene" tests unchanged.

### Task 2: dip CSS and wiring

**Files:** `index.html`, `game.js`

1. `index.html` (`#attractdip`, around line 270): base rule `transition:opacity .6s ease-out`; `#attractdip.on{opacity:1;transition:opacity .6s ease-in}`; delete the `#attractdip.on.soft` rule. Keep the 0.6 s equal to `ATTRACT_TIMING.fadeOut` (the Task 1 test guards it).
2. `game.js` `stepAttractScene` (around line 10523): draw the scene in `'play'` and `'out'`: replace `if (state.phase !== 'play' || !ATTRACT.scene) return;` by `if ((state.phase !== 'play' && state.phase !== 'out') || !ATTRACT.scene) return;`. `setAttractDip(state.phase !== 'play')` stays (it already turns the dip on for `'out'`).
3. `game.js`: delete `$('attractdip').classList.add('soft');` in `startAttract` and the `.soft` removal in `setAttractDip` (becomes `dip.classList.toggle('on', on)`).
4. `grep -rn "soft\|attractdip" game.js index.html tests scripts` : nothing left referring to the `soft` class. Read `tests/test_attract.py` and `scripts/attract_stills.py` for any sampling near a scene's end (last 0.6 s) or a wait on the dip; report, do not run them.

### Task 3: changelog

**Files:** `CHANGELOG.md`

1. Add the German entry plus `- en:` line under `[Unreleased]`: the **Intro** changes between scenes now fade **weich** to black and back in, instead of cutting to black.
2. Run `node --test tests/attract.test.mjs` once more.
