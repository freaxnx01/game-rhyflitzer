# Dive with the nose down to about 70° (#2340) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-plane-steep-dive-design.md`. Buildless vanilla JS. TDD with node for the pure flight model. Do **not** run the full Playwright suite.

**Process rules for the implementer**
- Commit, push the branch and open the draft PR BEFORE any Playwright run.
- Playwright, foreground, one test only: `-k steep_dive` in `tests/test_plane.py`. Node: `node --test tests/plane.test.mjs tests/jet.test.mjs tests/planenitro.test.mjs`.
- #2339 (roll in a loop) is dispatched first and also touches `fallOut`'s neighbours and `tests/plane.test.mjs`; rebase on `main` before starting and keep its tests.

### Task 1: Config and the nose-down clamp (TDD)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] Failing tests first: update the `PLANE: the agreed flight constants` deepEqual (~line 15) with `pitchDownMax: 1.22`; a held `W`/`ArrowUp` (`{ ...IDLE, pitch: -1 }`) for 3 s from `air({ v: 30, y: 600, throttle: 0.5 })` reaches `pitch` within 1e-9 of `-1.22`, never below; the same held pull-up still clamps at `pitchMax` below `vLoop` (existing test stays green); released, the pitch springs back towards `trim`; speed in that dive exceeds the level speed (`v` after 4 s > 30) and `vy < -20`; `JET` (import from `../jet.js`) floors at `-1.22` too.
- [ ] Implement: add `pitchDownMax: 1.22` to `PLANE` (comment: #2340, 70°); in `nextPitch` clamp to `[-cfg.pitchDownMax, cfg.pitchMax]`.
- [ ] Commit `feat(plane): dive with the nose down to about 70° (#2340)`.

### Task 2: Path follows the nose in a dive (TDD)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] Failing test: at `pitch: -1.2`, `v: 50` one step moves horizontally by about `v*cos(pitch)*dt` (within 1e-6) and the 3-D path speed `hypot(dx, dz, dy)/dt` is within 2 % of `v`; at `pitch: 0.2` the horizontal move is still exactly `v*dt` (nose-up unchanged).
- [ ] Implement in `stepAir` (`moved(s, th, loop ? ... : v, dt)`): horizontal speed `v * Math.cos(Math.min(0, pitch))` outside a loop, `loop` branch untouched. Run all node tests; if a distance test in a slight descent breaks, restrict the factor to `pitch < -cfg.pitchMax` and record this in the PR.
- [ ] Commit.

### Task 3: fallOut floor and the ground (TDD)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] Failing tests: a stall in a loop from `pitch: 5.6` (past 1.5π) falls out with `pitch >= -1.22`; a dive from `y: 100`, v 30, held down, reaches the ground (`ground: true`) and `touchdown(s, true)` is `'crash'`; `touchdown` with `pitch: -1.2, vy: -1` on a strip is `'crash'`; a dive recovered in time (down 1 s, then `pitch: +1` held) lands level at a safe pitch above `noseMin`, or stays airborne at the same start height 300 m.
- [ ] Implement: in `fallOut` use `Math.max(-cfg.pitchDownMax, Math.min(pitch, cfg.pitchMax))`.
- [ ] Commit.

### Task 4: Camera keeps the diving plane in frame (TDD, pure part)

**Files:** `plane.js`, `tests/plane.test.mjs`, `game.js`

- [ ] Failing tests: `lagClamp(10, 0, 4) === 4`, `lagClamp(-10, 0, 4) === -4`, `lagClamp(2, 0, 4) === 2`; `CAM_LAG === 4`. `PLANE_CAM` stays deep-equal as is.
- [ ] Implement `export const CAM_LAG = 4` and `export const lagClamp = (v, target, max) => clamp(v, target - max, target + max)` in `plane.js`. In `game.js` import both (line 17); in the chase branch (~6710) set `camPos.set(c.pos.x, lagClamp(Math.max(c.pos.y, ground + 3), P.y + cfg.camH, CAM_LAG), c.pos.z)` and clamp `c.look.y` against `P.y + cfg.camUp` the same way; in `planeSideCamera` (~6727) clamp `camPos.y` against `goal.y` after the lerp.
- [ ] Commit, push, open the draft PR.

### Task 5: One targeted browser assertion

**Files:** `tests/test_plane.py`

- [ ] Add `test_a_steep_dive_reaches_about_70_degrees_and_gains_speed(server)` beside the loop test, with the same helpers: pose at 500 m AGL, v 30, throttle 0.6; `plane_sim(page, 2.5, ["ArrowUp"])`; assert `-1.23 <= pitch <= -1.1`, `v > 40`, no page errors.
- [ ] Commit and push; run only `-k steep_dive` in the foreground.

### Task 6: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Added`, newest first, Zurich timestamp (`TZ=Europe/Zurich date '+%F %H:%M'`), German then indented `- en:`, bold keywords, keys in `<kbd>`:
  `- \`<ts>\` Das Flugzeug lässt sich jetzt mit <kbd>W</kbd> oder <kbd>↑</kbd> bis etwa **70°** in den **Sturzflug** drücken, dabei wird es **schneller**.`
  `  - en: The plane can now be pushed into a **dive** of about **70°** nose-down with <kbd>W</kbd> or <kbd>↑</kbd>, and it picks up **speed**.`
- [ ] Commit `docs(changelog): steep dive (#2340)`; PR body ends with `Closes #2340`.

## Acceptance check

All three node test files green; the one Playwright test green; no change to `PLANE_CAM`, `drawPlane` or `touchdown`.
