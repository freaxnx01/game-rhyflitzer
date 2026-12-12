# Prop sound follows climb and descent Implementation Plan (#1889)

**Goal:** The Super Cub's prop tone drops and gets louder in a climb, and rises with a soft wind rush in a sink, on top of the throttle and #1867's nitro boost.

**Architecture:** Two pure functions in `sound.js` (`smoothVy`, `climbVoice`) feed `propMix`; `applyProp` drives the wash noise; `engineInput` passes a smoothed `planeVy`.

**Spec:** `docs/superpowers/specs/2026-12-11-plane-prop-climb-sound-design.md`

## Global Constraints

- Lands after #1867: write against its `propMix` (`PROP.boostGain` 1.6, `PROP.boostF0` 12, `input.boost`). If #1867 is not on `main` yet, stop and report.
- Pure node tests only: `node --test tests/sound.test.mjs`. No Playwright. No new dependencies.
- `propMix` stays silent when not `plane` or `dead`, and without `planeVy` every value is as before.

### Task 1: Pure climb voice

**Files:** `sound.js`, `tests/sound.test.mjs`

- [ ] Failing tests in `tests/sound.test.mjs` beside the `propMix` tests (import `smoothVy`, `climbVoice`):
  - `climbVoice(0)` and `climbVoice(0.4)` equal `{ pitch: 1, gain: 1, wash: PROP.wash }`.
  - `climbVoice(8)`: `pitch` = `1 - PROP.climbPitch`, `gain` = `1 + PROP.climbGain`, `wash` = `PROP.wash`. Larger vy is clamped to the same.
  - `climbVoice(-8)`: `pitch` = `1 + PROP.sinkPitch`, `gain` = 1, `wash` = `PROP.wash + PROP.sinkWash`. Monotonic: `climbVoice(-4).pitch` lies between 1 and that.
  - `smoothVy(0, 10, 0.016)` is between 0 and 10, much closer to 0; after 2 s of steps it is within 1 % of 10; `dt` 0 returns `prev`; a huge `dt` does not overshoot.
- [ ] In `sound.js` add to `PROP`: `climbDead: 0.5, climbFull: 8, climbPitch: 0.12, climbGain: 0.25, sinkPitch: 0.18, sinkWash: 0.06, washCut: 500, sinkWashCut: 1400, vyTau: 0.4`.
- [ ] Add `smoothVy(prev, vy, dt)`: `prev + (vy - prev) * (1 - Math.exp(-dt / PROP.vyTau))`, `prev` for `dt <= 0`.
- [ ] Add `climbVoice(vy)`: `c = clamp((vy - climbDead) / (climbFull - climbDead), 0, 1)`, `s = clamp((-vy - climbDead) / (climbFull - climbDead), 0, 1)`; return `{ pitch: 1 - climbPitch * c + sinkPitch * s, gain: 1 + climbGain * c, wash: PROP.wash + sinkWash * s }`.
- [ ] `node --test tests/sound.test.mjs` passes.

### Task 2: Compose in propMix

**Files:** `sound.js`, `tests/sound.test.mjs`

- [ ] Failing tests: with `plane: true, throttle: 0.5, planeVy: 8` the `f0` is below the same input without `planeVy` and `gain` above it; with `planeVy: -8` `f0` is above and `wash` > `PROP.wash`; `washCut` is `PROP.washCut` at `planeVy: 0` and `PROP.sinkWashCut` at `-8`.
- [ ] Composition test against #1867's shape: `propMix({ plane: true, throttle: 1, boost: true, planeVy: 8 })` has `f0` = `(plain.f0 + PROP.boostF0) * (1 - PROP.climbPitch)` and `gain` = `plain.gain * PROP.boostGain * (1 + PROP.climbGain)`, where `plain` is the same input without `boost` and `planeVy`.
- [ ] `dead` or no `plane` still gives `gain` 0. Without `planeVy` (or `undefined`) every field except the new ones equals the old result: keep the existing `propMix` tests green unchanged.
- [ ] In `propMix` (`sound.js:92`) after the throttle and #1867 boost terms: `const v = climbVoice(input.planeVy ?? 0)`; `f0 = (f0 + boostF0 if boosting) * v.pitch`, `gain *= v.gain`, return `wash: v.wash`, `washCut` = `PROP.washCut + (PROP.sinkWashCut - PROP.washCut) * (v.wash - PROP.wash) / PROP.sinkWash`. The silent early return also carries `wash: PROP.wash, washCut: PROP.washCut`.
- [ ] `node --test tests/sound.test.mjs` passes.

### Task 3: Drive the wash noise

**Files:** `sound.js`

- [ ] `buildProp` (`sound.js:162`) returns `wash: wg` and `washFilter: wf` as well. Nothing else in the graph changes.
- [ ] `applyProp` (`sound.js:172`) adds `n.wash.gain.setTargetAtTime(mix.wash, t, 0.3)` and `n.washFilter.frequency.setTargetAtTime(mix.washCut, t, 0.3)`.
- [ ] `node --test tests/sound.test.mjs` passes (if a test builds the prop on an `OfflineAudioContext`, it still does).

### Task 4: Feed the vertical speed

**Files:** `game.js`

- [ ] Import `smoothVy` from `./sound.js` (`game.js:132`).
- [ ] Beside `ACCEL_S` (`game.js:4837`) add `const PLANE_VY_S = { v: 0 };`. In `engineInput` (`game.js:4844`): `PLANE_VY_S.v = PLANE.on ? smoothVy(PLANE_VY_S.v, PLANE.st.vy, dt) : 0;` and add `planeVy: PLANE_VY_S.v` to the returned object, next to #1867's `boost`.
- [ ] Run the full node suite once: `node --test tests/*.test.mjs`; no Playwright.
