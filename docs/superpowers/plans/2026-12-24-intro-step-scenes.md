# Step through the Intro scenes (#2604) - Implementation Plan

Spec: `docs/superpowers/specs/2026-12-24-intro-step-scenes-design.md`. Buildless vanilla JS; node tests with `node --test`, browser tests with Playwright in the foreground on the GPU browser (`PW_CDP_ENDPOINT`), only the affected files.

## Global Constraints

- TDD: failing test first, never edit a test to turn it green.
- No new dependency, no build step. Do not touch the take-over rules (`tapStep`, `TAKEOVER`).
- Run `node --test tests/attract.test.mjs tests/attract-takeover.test.mjs` and `tests/test_attract_takeover.py` before the PR.
- CHANGELOG entry by hand, local time `TZ=Europe/Zurich date '+%F %H:%M'`.

### Task 1: Pure jump and swipe logic

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] Write failing node tests: `attractJump_Next_MovesToTheNextRunnableSceneInADip`, `attractJump_Previous_WrapsFromIndexZeroToTheLast`, `attractJump_Next_WrapsFromTheLastToIndexZeroAndClearsSkipped`, `attractJump_UnrunnableNeighbour_IsPassedOverInTheDirection`, `attractJump_NoOtherRunnableScene_ReturnsTheSameState`, `attractJump_ResumePending_IsDropped`, `attractJump_Target_LeavesSkipped`, `swipeDir_LeftSwipe_IsNext`, `swipeDir_RightSwipe_IsPrevious`, `swipeDir_TooShortTooSteepTooSlow_IsZero`.
- [ ] Implement in `attract.js`, next to `attractStep`:

```js
export const SWIPE = { minPx: 60, ratio: 2, maxSeconds: 0.8 };
export function attractJump(state, dir, runnable) {
  const n = state.order.length;
  for (let step = 1; step < n; step++) {
    const index = (((state.index + dir * step) % n) + n) % n;
    if (!runnable(state.order[index])) continue;
    const skipped = new Set(state.skipped);
    skipped.delete(state.order[index].id);
    const wrapped = dir > 0 ? index < state.index : index > state.index;
    return { ...state, index, resume: undefined, phase: 'dip', t: 0, placed: false, skipped: wrapped && index === 0 ? new Set() : skipped };
  }
  return state;
}
export function swipeDir(start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  if (end.t - start.t > SWIPE.maxSeconds || Math.abs(dx) < SWIPE.minPx || Math.abs(dx) < SWIPE.ratio * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}
```

- [ ] Run `node --test tests/attract.test.mjs`; all green. Commit.

### Task 2: Wire keys, swipe and the game hook

**Files:** `game.js`, `index.html`

- [ ] In the `attract.js` import line add `attractJump, swipeDir`.
- [ ] Add `jumpAttract(dir)` near `setAttractDip` (guard `ATTRACT.on && !stillsCover()`, apply `attractJump(ATTRACT.state, dir, attractRunnable)`, set `ATTRACT.ready = false; ATTRACT.scene = null`, log a sentence before and after) and `window.__mm.attractJump = jumpAttract` next to `attractGo`.
- [ ] Add `attractKey(e)` and call `if (attractKey(e)) return;` right after `if (startMenuKey(e)) return;` in the keydown handler (game.js:5319). Guards per spec; `preventDefault` always when handled, jump only when `!e.repeat`.
- [ ] After the take-over's click listener add the `pointerdown/pointerup/pointercancel` swipe listeners on `$('overlay')` (touch only, free start via `TAKEOVER_CONTROLS`, second pointer cancels, on a fired swipe set `tapPrev = null`).
- [ ] `index.html:219`: `touch-action:manipulation` -> `touch-action:pan-y pinch-zoom`, keep the comment, add #2604.
- [ ] Run Task 1 tests and `node --test tests/attract-takeover.test.mjs`. Commit.

### Task 3: Browser tests

**Files:** `tests/test_attract_jump.py`

- [ ] New file reusing `boot`, `go`, `loaded` from `tests/test_attract.py` and `band_point` from `tests/test_attract_takeover.py`. Tests: arrow keys change `__mm.attract().scene` (next/previous, wrap) through a dip; ← ignored with a focused `select` or with Ctrl held; a CDP `Input.dispatchTouchEvent` swipe on the band steps the scene and does not take over (overlay stays visible); a swipe starting on a tile does nothing; a double tap still takes over; `scale` stays 1.
- [ ] Run only this file plus `tests/test_attract_takeover.py` in the foreground on the GPU browser. Commit.

### Task 4: Changelog

**Files:** `CHANGELOG.md`

- [ ] Add a de entry and its `  - en:` line under `[Unreleased]`, newest first, bold 1-3 keywords, keys in `<kbd>`: with <kbd>←</kbd>/<kbd>→</kbd> (touch: **wischen**) one steps to the previous/next **Intro** scene.
- [ ] Commit; open the PR.
