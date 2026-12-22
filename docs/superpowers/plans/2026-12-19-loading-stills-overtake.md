# Loading stills no longer overtake each other, Implementation Plan (#2306)

Spec: `docs/superpowers/specs/2026-12-19-loading-stills-overtake-design.md`. TDD: node test for the pure rule, one Playwright test on the GPU browser (`PW_CDP_ENDPOINT`, foreground, only `-k stills`). No new dependency. Land before #2307.

### Task 1: Pure step rule
**Files:** `attractstills.js`, `tests/attractstills.test.mjs`
- In `tests/attractstills.test.mjs` replace the three `stillAt_*` tests with `stillAdvance` tests, written first and failing:
  - `stillAdvance_HeldShorterThanASlot_False`: `{ changedAt: 0, outgoingDone: true }` at 3.9 -> false.
  - `stillAdvance_SlotOverAndFadeDone_True` at 4.0.
  - `stillAdvance_SlotOverButFadeNotSeen_FalseUntilTheGrace`: `outgoingDone: false` at 4.5 and 6.9 -> false; at 7.0 (`STILL_SECONDS + STILL_FADE + STILL_GRACE`) -> true.
  - `stillAdvance_AfterA22SecondBlock_OneStepOnly`: simulate ticks every 0.1 s with a gap of 22 s after step 0 (`step++` and `changedAt = now` whenever it returns true, `outgoingDone` set true on the tick after the gap): the steps seen are exactly 0, 1, 2 in order, and `step % 6` is never skipped.
- In `attractstills.js` add `export const STILL_GRACE = 2;` and `export function stillAdvance({ changedAt, outgoingDone }, now, seconds = STILL_SECONDS)`: `held = now - changedAt; if (held < seconds) return false; return outgoingDone || held >= seconds + STILL_FADE + STILL_GRACE;`. Delete `stillAt` and `clamp01`; keep `STILL_FADE`, `STILL_SECONDS`, `ATTRACT_STILLS`, `stillsShown`, and update the header comment ("which of them is on screen" -> "when the next one is due").
- Run `node --test tests/attractstills.test.mjs`.

### Task 2: Failing browser test
**Files:** `tests/test_attract.py`
- Extend `boot(...)` with `init_script=None`: `if init_script: page.add_init_script(init_script)` before `page.goto`. Existing callers unchanged.
- Add `test_stills_stay_in_order_and_never_cut_after_a_blocked_main_thread(server)` using the hand-traced layout (`boot`), with an init script that (a) wraps `window.fetch` so a URL matching `world_hochrhein` waits 30 s before it goes on (the stills start before that fetch and the main thread is free meanwhile), and (b) installs a `MutationObserver` on `#attractstills` (subtree, `class` and `src` attributes, after `DOMContentLoaded`) that pushes `[img index, attribute, src basename, classList string, getComputedStyle(img).opacity]` into `window.__rec`.
- Test body: wait for the first `img.shown`; `page.evaluate` a busy loop of 9000 ms; `wait_for_timeout(1500)`; again 9000 ms; `wait_for_timeout(6000)`; read `window.__rec`.
- Assert from the record: (1) a `src` change on a layer never happens while its class list contains `shown`; (2) the layer that gains `shown` alternates 0, 1, 0, 1 (never the same layer twice in a row); (3) the picture names that gain `shown` follow the `ATTRACT_STILLS` order one by one, no skip (read the list through `page.evaluate` of the module import is not needed: compare against the fixed basenames `plane-rhine, heli-holzbruecke, train, postauto-sisseln, ente-1952, cablecar-future`); (4) `ken` is never removed from a layer that has `shown`; (5) at least three pictures were shown; (6) `errors == []`.
- Run it **before** Task 3 and keep the output: it must fail on (1) or (2) with the current code (the measured 17.0 s hard cut on layer 0).

### Task 3: State machine in `game.js`
**Files:** `game.js`
- Import `stillAdvance` instead of `stillAt` (line 121); `STILLS = { timer: null, step: -1, changedAt: 0, outgoingDone: true, layers: [], onEnd: [null, null] }`; `startAttractStills` stores `STILLS.layers = layers` and keeps the interval and the first call; drop `t0`.
- `drawAttractStills()`: `now = performance.now() / 1000`; `if (STILLS.step >= 0 && !stillAdvance(STILLS, now)) return;` then `advanceStill(now)`.
- `advanceStill(now)`: `STILLS.step++`; `STILLS.changedAt = now`; `front = layers[step % 2]`, `back = layers[(step + 1) % 2]`; `showStill(front, ATTRACT_STILLS[step % count])`; `retireStill(back, ATTRACT_STILLS[(step + 1) % count], step)`; `STILLS.outgoingDone = step === 0` (nothing leaves on the first step).
- `showStill`: first remove `shown` and `ken`, set `img.style.transition = 'none'`, `void img.offsetWidth`, `img.style.transition = ''`, then the existing custom properties, `src`, the `ken` restart and `classList.add('shown', 'ken')`. A stale computed opacity can no longer make the incoming picture pop in.
- `retireStill(img, next, step)`: remove a previous handler (`img.removeEventListener('transitionend', STILLS.onEnd[i])`); if `img` has no `shown` (first step) just set `src = next.src` and return; else `img.classList.remove('shown')` and register a `once` handler that returns unless `e.target === img && e.propertyName === 'opacity' && STILLS.timer && step === STILLS.step`, then removes `ken`, sets `src = next.src`, `STILLS.outgoingDone = true`. Keep `i` = the layer index for `STILLS.onEnd`.
- `stopAttractStills`: also remove both `onEnd` handlers; the rest stays as is (#2307 owns the handover). Update the comment above `STILLS` (the "absolute elapsed time" sentence is no longer true: the timer reads the step state and waits for the fade).
- Run `node --test tests/attractstills.test.mjs tests/attract_paint.test.mjs`.

### Task 4: Verify on the GPU browser
**Files:** none (verification only)
- `python3 scripts/gpu_browser_check.py` (must say `gpu`), then `python3 -m pytest tests/test_attract.py -k stills -x` in the foreground (generous `timeout`, never `run_in_background`). The new test must pass, and `test_stills_show_while_hochrhein_loads` and `test_no_stills_for_other_worlds` stay green.
- Optional, no repeat needed: one real load with the recorder from the spec (a `MutationObserver` plus `longtask` observer) and check the picture order is unbroken; attach the numbers to the PR.

### Task 5: Changelog
**Files:** `CHANGELOG.md`
- Under `## [Unreleased]` / `### Fixed`, newest first, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`, German first and an indented `- en:` line, 1-3 bold keywords:
  - `` - `<timestamp>` Die **Ladebilder** beim Aufbau der Welt **überholen** sich nicht mehr: jedes Bild blendet vollständig ins nächste über, der Reihe nach, auch wenn ein Ladeschritt lange dauert. ``
  - `` - en: The **loading stills** no longer **overtake** each other while the world is built: each picture crossfades fully into the next, in order, even when a build stage takes long. ``
- PR title `fix(intro): the loading stills no longer overtake each other (#2306)`; body notes that #2307 lands after this PR.
