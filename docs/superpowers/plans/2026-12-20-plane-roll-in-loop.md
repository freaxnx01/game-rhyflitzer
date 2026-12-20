# Left/right roll the plane during a loop (#2339) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-plane-roll-in-loop-design.md`. Buildless vanilla JS. TDD with node for the pure flight model. Do **not** run the full Playwright suite.

**Process rules for the implementer**
- Commit, push the branch and open the draft PR BEFORE any Playwright run.
- Playwright, in the foreground, one test only: `-k inside_a_loop` in `tests/test_plane.py`. Node tests: `node --test tests/plane.test.mjs tests/jet.test.mjs`.
- Do not touch `drawPlane`, the cameras or `planemesh.js`; the spec explains why they already cope.
- #2340 (steep dive) touches `nextPitch`, `fallOut`, `stepAir` too. Dispatch order: this issue first.

### Task 1: Free roll in a loop (TDD)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] Replace the test `in a loop the wings level themselves, whatever the bank key` (~line 144) with failing tests: (a) from `air({ v: 40, pitch: 1 })` a held `ROLL_R` for 1 s gives `roll` clearly non-zero and `rollRate > 0`; `ROLL_L` mirrors it; (b) held 3 s, `Math.abs(roll)` passes `PLANE.rollMax` and wraps (|roll| stays <= π); (c) the loop continues: pitch after 1 s with ROLL_R equals the pitch after 1 s with IDLE (same `loopRate` step), `s.th` unchanged, `s.x`/`s.y` identical to the IDLE run; (d) released mid-roll past `rollMax` (roll 2, in a loop) levels towards 0 by the shortest way; a roll of 0.3 released stays; (e) `bankTo: 1` in a loop does not roll the plane (roll stays 0); (f) the same with `JET` from `../jet.js` (`air({ v: 80, pitch: 1 })`, cfg `JET`).
- [ ] Keep green: `in a loop the plane moves back over the top and ignores the bank` (path and heading), `a pull while rolling is ignored`, `no turn while rolling`.
- [ ] Implement in `plane.js`: `nextRollState` — drop the early `looping` return; in a loop use `bankInput = input.bank` (ignore `bankTo`) and call `rollRateTarget(roll, aileron, rate0, hold, s.v, cfg, true)`. `rollRateTarget` gets a last param `free = false`: when `free`, `soft = 1` and the result is `aileron * cfg.rollSpin` (no `spin` blend, no `vRoll` gate); the no-aileron branch stays as is. Update the function comment (the "A loop levels the wings" line) and the header comment at `nextHold`.
- [ ] `node --test tests/plane.test.mjs tests/jet.test.mjs`, all green.
- [ ] Commit `feat(plane): left/right roll the plane during a loop (#2339)`.

### Task 2: Stall in a rolled loop, close the TODO gap (TDD)

**Files:** `tests/plane.test.mjs`, `TODO.md`

- [ ] Add tests: a stall (heavy cfg as in the existing two) from `pitch: 5.5` (past 1.5π, so the `pitch - TAU` branch) falls out with pitch in `[-π/2, pitchMax]`, `th` unchanged, roll 0; and a stall on its back (`pitch: 2.0`) with `roll: 2` set and ROLL_R held falls out with `th` flipped by π and `roll === 0`. These pass on the current `fallOut`; if one fails, fix `fallOut` minimally and say so in the PR.
- [ ] `TODO.md` (~line 130, section `#1939 follow-ups`): tick or delete the "Test the inverted stall mid-loop" item, and add a one-line note that the heading flip was already tested at pitch 2.0.
- [ ] Commit `test(plane): stall in a rolled loop and past 1.5π (#2339)`.

### Task 3: One targeted browser assertion

**Files:** `tests/test_plane.py`

- [ ] Add `test_a_bank_key_rolls_the_cub_inside_a_loop(server)` next to `test_a_held_pull_loops_and_a_held_bank_key_rolls_the_cub`, same helpers (`board`, `strip`, `plane_pose`, `plane_sim`): pose at 250 m AGL, v 40, throttle 0.6; hold `ArrowDown` 1 s (in the loop); then hold `ArrowRight` 1 s with `plane_sim`; assert the loop went on (`pitch` after the roll phase is larger than before it, or the loop has wrapped back under `pitchMax`), `abs(roll) > 0.7`, `errors == []`. A headless `planeSim` step is enough, no GPU needed.
- [ ] Commit and push, then run only `-k inside_a_loop` in the foreground (generous timeout).

### Task 4: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Added`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, German first with an indented `- en:` line, 1-3 **bold** keywords, keys in `<kbd>`:
  `- \`<ts>\` Im **Looping** lässt sich das Flugzeug jetzt mit <kbd>A</kbd>/<kbd>D</kbd> oder <kbd>←</kbd>/<kbd>→</kbd> **rollen**. Der Looping läuft dabei weiter.`
  `  - en: During a **loop** the plane can now **roll** with <kbd>A</kbd>/<kbd>D</kbd> or <kbd>←</kbd>/<kbd>→</kbd>. The loop keeps running.`
- [ ] Commit `docs(changelog): roll in a loop (#2339)`; open the draft PR (body: summary, tests, `Closes #2339`).

## Acceptance check

`node --test tests/plane.test.mjs tests/jet.test.mjs` green; the one Playwright test green; no other files changed.
