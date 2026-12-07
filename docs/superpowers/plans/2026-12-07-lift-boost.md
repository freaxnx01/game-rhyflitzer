# Hold N to speed up the freight lift ride Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While <kbd>N</kbd> is held during a freight-lift ride, the ride runs 3x faster; releasing N returns to normal speed mid-ride.

**Architecture:** `lift.js`'s pure state machine gets a `boost` input on `step()` that scales the busy-phase clock by `LIFT_BOOST`. `game.js`'s `stepLift` feeds it `keys.KeyN` and scales the shaft-wall scroll by the same rate; the lift hum gets a `humStop()` called when the ride is done.

**Tech Stack:** Vanilla ES modules, three.js, Web Audio, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-lift-boost-design.md`

## Global Constraints

- `LIFT_BOOST = 3`, exported from `lift.js`; `liftRate(boost)` returns `3` for truthy `boost`, else `1`.
- Only the busy phases (closing, descending, opening) are scaled. The idle branch (door, dwell, arming) ignores `boost`.
- Default ride (N not held) stays exactly as today: `LIFT_TIMES` unchanged.
- Freight lift only; `towerlift.js` is not touched. No touch button.
- Buildless: no new files outside `lift.js`, `game.js`, `tests/lift.test.mjs`, `CHANGELOG.md`.
- Changelog entry timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, keys in `<kbd>`, 1–3 bold keywords.

## Review Focus

- N held while standing in the cabin *before* the ride starts must not shorten the 1 s dwell (test in Task 1).
- N released mid-ride: the ride continues at normal speed from where it was, no jump (test in Task 1).
- Exactly one `'switch'` event and one `'done'` even when boosted steps overshoot phase boundaries (test in Task 1).
- `floor()` stays within the ride's range while boosted (test in Task 1).
- Hum after a boosted ride must not keep droning for the unboosted length (manual check in Task 2).

---

### Task 1: `boost` input in the lift state machine

**Files:**
- Modify: `lift.js` (constants near `LIFT_TIMES`, line 9; `step()` busy branch, `t += dt; advance(out);`, ~line 88)
- Test: `tests/lift.test.mjs`

**Interfaces:**
- Produces: `export const LIFT_BOOST = 3;` `export const liftRate = (boost) => number;` `lift.step(dt, { ..., boost?: boolean })`.

- [ ] **Step 1: Write the failing tests** (append to `tests/lift.test.mjs`; extend the import to `{ createLift, LIFT_TIMES, LIFT_BOOST, liftRate }`)

```js
const BOOST = { ...STOP, boost: true };
const RIDE = LIFT_TIMES.close + LIFT_TIMES.ride + LIFT_TIMES.open;

test('liftRate_BoostHeld_IsLiftBoost', () => {
  assert.equal(LIFT_BOOST, 3); assert.equal(liftRate(true), 3); assert.equal(liftRate(false), 1); assert.equal(liftRate(undefined), 1);
});

test('step_BoostHeldThroughTheRide_FinishesInAThirdOfTheTime', () => {
  const l = createLift(); run(l, LIFT_TIMES.dwell + 0.05); assert.equal(l.phase, 'closing');
  const ev = run(l, RIDE / LIFT_BOOST + 0.1, BOOST);
  assert.equal(l.phase, 'idle');
  assert.deepEqual(ev.map(e => e.type), ['switch', 'done'], 'exactly one switch and one done');
});

test('step_BoostHeldWhileIdle_DoesNotShortenTheDwell', () => {
  const l = createLift(); run(l, LIFT_TIMES.dwell * 0.6, BOOST); assert.equal(l.phase, 'idle');
});

test('step_BoostReleasedMidRide_ContinuesAtNormalSpeed', () => {
  const l = createLift(); run(l, LIFT_TIMES.dwell + 0.05);
  run(l, LIFT_TIMES.close / LIFT_BOOST + 0.05, BOOST); assert.equal(l.phase, 'descending');
  const f = l.floor(); run(l, 0.05); assert.ok(Math.abs(l.floor() - f) <= 1, 'no jump on release');
  run(l, LIFT_TIMES.ride - 0.3); assert.equal(l.phase, 'descending', 'unboosted rest still takes its time');
});

test('step_Boosted_FloorStaysWithinTheRide', () => {
  const l = createLift(); run(l, LIFT_TIMES.dwell + 0.05);
  for (let t = 0; t < RIDE / LIFT_BOOST; t += 0.05) { l.step(0.05, BOOST); const f = l.floor(); if (f !== null) assert.ok(f <= -1 && f >= -LIFT_TIMES.floors, `floor ${f}`); }
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/lift.test.mjs`
Expected: FAIL (`LIFT_BOOST` / `liftRate` not exported).

- [ ] **Step 3: Implement** in `lift.js`: add `LIFT_BOOST` and `liftRate` next to `LIFT_TIMES` (with a `// #602:` comment); destructure `boost` in `step(dt, { ..., to, boost })`; in the busy branch replace `t += dt` with `t += dt * liftRate(boost)`. Add `boost` to the header comment's step-input list.

- [ ] **Step 4: Run the whole suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (the existing lift tests pass no `boost`, so they are unchanged).

- [ ] **Step 5: Commit**

```bash
git add lift.js tests/lift.test.mjs
git commit -m "feat(lift): boost input speeds up the freight lift ride (#602)"
```

### Task 2: Wire N, the shaft scroll and the hum in `game.js`; changelog

**Files:**
- Modify: `game.js:35` (import), `game.js` `stepLift` (~4428–4441), `liftEvent` (~4452), SFX `hum` (~4565)
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`, newest first)

**Interfaces:**
- Consumes: `liftRate(boost)`, `step(dt, { ..., boost })` from Task 1.
- Produces: `SFX.humStop()` — fades the current lift hum out over ~0.2 s and stops it; no-op if none is playing.

- [ ] **Step 1: Import** `liftRate` in the `./lift.js` import on `game.js:35`.

- [ ] **Step 2: `stepLift`**: compute `const boost = !!keys.KeyN;` (same key on foot and in the car), pass `boost` into `LIFT_RIDE.step(dt, { ..., to: FREIGHT_DEFAULT[level], boost })`, and change the scroll to `shaftScrollDelta(LIFT_RIDE.dir, LIFT_RIDE.phase, dt * liftRate(boost))`. `keys` is declared later in the file (`const keys = {}`, ~4486) but `stepLift` only runs from the loop, after module init, so the reference is safe.

- [ ] **Step 3: `SFX.hum` / `humStop`**: in `hum(dur)` keep the oscillator and gain in a closure variable (e.g. `let humVoice = null` beside the SFX state; set `humVoice = { o, g }`). Add `humStop()` that, if `humVoice` exists, does `g.gain.cancelScheduledValues(t)`, `setValueAtTime(g.gain.value, t)`, `linearRampToValueAtTime(0, t + 0.2)`, `o.stop(t + 0.25)` (wrap `o.stop` in try/catch — it throws if already stopped), and clears `humVoice`. The tower lift keeps calling only `hum`.

- [ ] **Step 4: `liftEvent`**: on `e.type === 'done'` call `SFX.humStop()` (before the existing `foundHideout` branch; keep that branch's condition).

- [ ] **Step 5: Changelog** — add under `[Unreleased]` → `### Added`, top:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` Im **Frachtlift** im **Reservoir Hübel** beschleunigt <kbd>N</kbd> (gedrückt halten) die **Fahrt**: dreimal so schnell, loslassen und es geht normal weiter.
```

- [ ] **Step 6: Run the suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 7: Commit and push** (push before the manual check)

```bash
git add game.js CHANGELOG.md
git commit -m "feat(lift): hold N to speed up the freight lift ride (#602)"
git push -u origin HEAD
```

- [ ] **Step 8: Manual playtest** (foreground, `python3 -m http.server 8000`): drive into the Hübel freight lift, stop; once the gate closes hold N — the floor counter and shaft walls run ~3x faster, the ride ends ~3 s instead of ~8 s, the hum stops with the doors opening. Release N mid-ride — speed returns to normal without a jump. Holding N while standing before the ride does not start it sooner. Console stays empty.
