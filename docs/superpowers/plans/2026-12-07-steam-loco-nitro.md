# Steam Loco Nitro Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Holding <kbd>N</kbd> in the steam loco gives stronger acceleration up to a higher top speed, and letting go settles back without a jolt (#499).

**Architecture:** The nitro lives in the pure physics of `train.js` (`trainInput` → `speedStep`), testable with `node --test`. `distToEnd`'s lookahead grows with the braking distance so the buffer-stop cap stays smooth at nitro speed. `game.js` needs no change: it already passes `trainInput(keys)` to `stepTrain` (`game.js:5279`). The key bar entry and help text close the loop.

**Tech Stack:** Vanilla JS ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-steam-loco-nitro-design.md`

## Global Constraints

- `TRAIN_CFG.topNitro = 30` (m/s, 108 km/h), `TRAIN_CFG.accelNitro = 2.0` (m/s²). `top`, `accel`, `coast`, `brake`, `reverseMax`, `endBrakeDist` keep their values.
- No nitro while reversing; no flames, hiss or touch button.
- Never modify existing tests to make them green. The one deliberate exception: `tests/train.test.mjs:74-78` (`trainInput_WAndS_ThrottleAndBrake`) uses `deepEqual` on `trainInput`'s result, and the spec adds a `nitro` field — Task 1 Step 1 adds `nitro: 0` to its three expectations as an interface change. Say so in the PR body.
- Help text in both `en` and `de` (`strings.js`), real umlauts.
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, keys in `<kbd>`.

## Review Focus

1. N released above `top` → the loco coasts down at `coast` rate, never snaps to `top` (Task 1 test `speedStep_NitroReleasedAboveTop_CoastsDownNotSnaps`).
2. A buffer stop ahead at nitro speed → stops before it without an abrupt cut when it enters the lookahead (Task 1 test `stepTrain_NitroTowardsABufferStop_StopsSmoothly`).
3. N held with S at rest → reverses at the normal cap, no nitro backwards (Task 1 test `speedStep_NitroWithBrake_ReverseUnchanged`).
4. N alone (without W) drives (Task 1 test `trainInput_N_NitroAndThrottle`).
5. N held while rolling backwards → brakes first like W (covered by existing throttle-while-reversing branch; Task 1 test `speedStep_NitroWhileReversing_BrakesFirst`).

---

### Task 1: Nitro in the loco physics

**Files:**
- Modify: `train.js:6-7` (`TRAIN_CFG`), `train.js:96` (`trainInput`), `train.js:98-102` (`speedStep`), `train.js:119-125` (`distToEnd`)
- Test: `tests/train.test.mjs` (append)

**Interfaces:**
- Produces: `trainInput(keys) → { throttle: 0|1, brake: 0|1, nitro: 0|1 }`; `speedStep(v, { throttle, brake, nitro }, dt, cfg)` (missing `nitro` = off); `TRAIN_CFG.topNitro`, `TRAIN_CFG.accelNitro`.

- [ ] **Step 1: Write the failing tests**

In `trainInput_WAndS_ThrottleAndBrake` (`tests/train.test.mjs:74-78`) add `nitro: 0` to all three expected objects (see Global Constraints). Then append (reuse the file's `close`, `ST`, `GAS`):

```js
// #499: nitro (N) in the loco
const NITRO = { throttle: 1, brake: 0, nitro: 1 };

test('trainInput_N_NitroAndThrottle', () => {
  assert.deepEqual(trainInput({ KeyN: true }), { throttle: 1, brake: 0, nitro: 1 });
  assert.deepEqual(trainInput({ KeyW: true }), { throttle: 1, brake: 0, nitro: 0 });
});

test('speedStep_Nitro_AcceleratesFasterToTopNitro', () => {
  close(speedStep(0, NITRO, 5), 5 * TRAIN_CFG.accelNitro, 1e-9);
  let v = 0; for (let i = 0; i < 60 * 60; i++) v = speedStep(v, NITRO, 1 / 60);
  close(v, TRAIN_CFG.topNitro, 1e-9);
  assert.ok(TRAIN_CFG.topNitro > TRAIN_CFG.top && TRAIN_CFG.accelNitro > TRAIN_CFG.accel);
});

test('speedStep_NitroReleasedAboveTop_CoastsDownNotSnaps', () => {
  close(speedStep(28, GAS, 1), 28 - TRAIN_CFG.coast, 1e-9);
  close(speedStep(TRAIN_CFG.top + 0.01, GAS, 1), TRAIN_CFG.top, 1e-9, 'floored at top');
});

test('speedStep_NitroWithBrake_ReverseUnchanged', () => {
  let v = 0; for (let i = 0; i < 60 * 30; i++) v = speedStep(v, { throttle: 1, brake: 1, nitro: 1 }, 1 / 60);
  close(v, -TRAIN_CFG.reverseMax, 1e-9);
});

test('speedStep_NitroWhileReversing_BrakesFirst', () => {
  close(speedStep(-5, NITRO, 1), -5 + TRAIN_CFG.brake, 1e-9);
});

test('distToEnd_AtNitroSpeed_LooksFarEnoughToBrake', () => {
  const g = buildTrackGraph([[[0, 0], [600, 0]]]);
  assert.equal(distToEnd(g, ST({ s: 300, v: 1 })), Infinity, 'slow: still the 212 m window');
  assert.equal(distToEnd(g, ST({ s: 300, v: TRAIN_CFG.topNitro })), 300, 'fast: 375 m braking distance seen');
});

test('stepTrain_NitroTowardsABufferStop_StopsSmoothly', () => {
  const g = buildTrackGraph([[[0, 0], [1500, 0]]]);
  let st = ST({ s: 10 }), maxDrop = 0;
  for (let i = 0; i < 60 * 200; i++) { const r = stepTrain(st, NITRO, g, 1 / 60); maxDrop = Math.max(maxDrop, st.v - r.state.v); st = r.state; }
  assert.equal(st.v, 0); assert.ok(st.atEnd);
  assert.ok(st.s <= 1500 - TRAIN_CFG.endGap + 0.05);
  assert.ok(maxDrop < 1, `no abrupt cut (a 212 m window would cut ~7.5 m/s at once): ${maxDrop}`);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/train.test.mjs`
Expected: the seven new tests and `trainInput_WAndS_ThrottleAndBrake` FAIL (no `nitro` field, `topNitro` undefined); every other existing test PASSES.

- [ ] **Step 3: Implement in `train.js`**

- `TRAIN_CFG`: add `topNitro: 30, accelNitro: 2.0`.
- `trainInput`: `nitro = keys.KeyN ? 1 : 0`; `throttle` is 1 for W/↑ **or** N.
- `speedStep` throttle branch, `v >= 0`: `top = input.nitro ? cfg.topNitro : cfg.top`, `rate = input.nitro ? cfg.accelNitro : cfg.accel`; `v <= top` → `Math.min(top, v + rate * dt)`, `v > top` → `Math.max(top, v - cfg.coast * dt)`. Brake, reverse and coast branches unchanged. Update the comment above `speedStep` to mention N.
- `distToEnd`: window = `Math.max(cfg.endBrakeDist, st.v * st.v / (2 * cfg.brake)) + cfg.endGap` instead of `cfg.endBrakeDist + cfg.endGap`.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add train.js tests/train.test.mjs
git commit -m "feat(train): nitro for the steam loco (#499)"
```

### Task 2: Key bar, help text and changelog

**Files:**
- Modify: `controls.js:66` (train context), `strings.js:316` and `strings.js:1280` (`keyTrain`), `index.html:624` (`<kbd>`), `CHANGELOG.md` (`[Unreleased]` → `### Added`)
- Test: `tests/controls.test.mjs` (append)

**Interfaces:**
- Consumes: KeyN → `nitro` from Task 1 (game.js already reads `keys` via `trainInput`).
- Produces: train-context action `trainNitro`.

- [ ] **Step 1: Write the failing test** (append to `tests/controls.test.mjs`)

```js
test('actionFor_Train_NIsNitro', () => {   // #499
  assert.equal(actionFor('train', 'KeyN'), 'trainNitro');
  for (const k of ['ShiftLeft', 'ShiftRight']) assert.notEqual(actionFor('train', k), 'trainNitro', k);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/controls.test.mjs`
Expected: `actionFor_Train_NIsNitro` FAILS (null).

- [ ] **Step 3: Implement**

- `controls.js` train array, right after `trainBrake`: `entry('trainNitro', ['KeyN'], { hold: true, core: true, label: 'barNitro', cap: 'N' })`.
- `strings.js` en `keyTrain`: `… W steam, N nitro, S brake / reverse, …`; de: `… W Dampf, N Nitro, S bremsen / rückwärts, …`.
- `index.html:624`: `<kbd data-cmd="none">W · N · S · Q · E · H · A · D</kbd>` and the same English text in the span as `strings.js`.
- `CHANGELOG.md` under `[Unreleased]` → `### Added`, newest first: `` `<timestamp>` Hold <kbd>N</kbd> in the **steam loco** for **nitro**: it pulls harder and runs up to 108 km/h, then settles back to 80 when you let go. ``

- [ ] **Step 4: Run all tests**

Run: `node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add controls.js strings.js index.html CHANGELOG.md tests/controls.test.mjs
git commit -m "feat(train): show nitro on N in the loco key bar and help (#499)"
```

- [ ] **Step 6: Browser check (foreground, after pushing the branch)**

With `python3 -m http.server 8000` and Playwright: board the loco, `window.__mm.trainSim(60, ['KeyN'])` then read `window.__mm.train()` — speed ≈ 30 m/s, empty console. Then `window.__mm.trainSim(10, ['KeyW'])` — speed decreasing by ~0.05 m/s per second, not 22.2 immediately.
