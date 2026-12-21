# Latched bank Implementation Plan (#2164)

**Goal:** In the air ←/→ ramps a latched bank that stays on release; the opposite key tilts it back; the #1939 roll stays.
**Spec:** `docs/superpowers/specs/2026-12-16-latched-bank-design.md`
**Global constraints:** buildless vanilla JS; pure rules in `plane.js` only; never edit a passing test to green; run `node --test tests/plane.test.mjs` (no browser needed).

### Task 1: Latched bank in `stepAir` (TDD)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: failing tests** — append to `tests/plane.test.mjs` (helpers `run`, `air`, `IDLE`, `ROLL_R` exist):

```js
test('stepPlane: a tap on → tilts a little and the bank stays after release', () => {
  const tapped = run(air({ v: 35 }), { ...IDLE, bank: 1 }, 0.1);
  const s = run(tapped, IDLE, 3);
  assert.ok(s.roll > 0.1 && s.roll < PLANE.rollMax * 0.6, `slight tilt: ${s.roll}`);
  assert.ok(s.bankSet > 0.2 && s.bankSet < 0.5, `latched: ${s.bankSet}`);
});

test('stepPlane: the opposite key tilts back through level to the other side', () => {
  const right = run(air({ v: 35 }), { ...IDLE, bank: 1 }, 0.3);
  const back = run(right, { ...IDLE, bank: -1 }, 0.3);
  assert.ok(Math.abs(back.bankSet) < 1e-6 || back.bankSet < right.bankSet, `moved back: ${back.bankSet}`);
  assert.ok(run(right, { ...IDLE, bank: -1 }, 2).roll < -0.3, 'ends banked left');
});

test('stepPlane: the latched bank is capped at full bank and holding it still rolls (#1939)', () => {
  const s = run(air({ v: 40 }), ROLL_R, FULL_BANK_S + 0.3);
  assert.ok(rolling(s) || s.hold >= PLANE.rollHoldS, 'rolls');
  assert.equal(run(air({ v: 35 }), ROLL_R, 0.5).bankSet, 1);
});

test('stepPlane: released mid-roll the wings level and the latch resets', () => {
  const s = run(run(air({ v: 40 }), ROLL_R, FULL_BANK_S + 0.3), IDLE, 5);
  assert.ok(Math.abs(s.roll) < 0.05 && !s.bankSet, `level, no latch: ${s.roll} ${s.bankSet}`);
});

test('stepPlane: bankTo (edge turn) replaces the ramp, 0 levels the wings', () => {
  const tilted = run(air({ v: 35 }), { ...IDLE, bank: 1 }, 0.5);
  const s = run(tilted, { ...IDLE, bankTo: 0 }, 3);
  assert.ok(Math.abs(s.roll) < 0.05 && !s.bankSet, `level: ${s.roll}`);
});

test('stepPlane: pitch still springs back to trim, throttle stays latched', () => {
  const s = run(air({ pitch: 0.3, roll: 0.5, bankSet: 0.8 }), IDLE, 3);
  assert.ok(Math.abs(s.pitch - PLANE.trim) < 0.05);
});

test('stepPlane: the ground never carries a latched bank', () => {
  const g = stepPlane(planeStart(STAND, 0), { ...IDLE, bank: 1 }, DT, 0);
  assert.equal(g.bankSet, undefined);
});
```

Run `node --test tests/plane.test.mjs`: the new tests fail, the old spring test ("with no input, roll and pitch ease back") still passes.

- [ ] **Step 2: implement** in `plane.js`: add `bankRate: 3` to `PLANE` (and to the `deepEqual` PLANE test at tests line ~16 — the one allowed edit of an existing assertion, it pins the config shape); add

```js
// #2164: the bank key ramps a latched target (bankRate/s) that stays on release; a roll or a loop resets it; bankTo (the edge turn) sets it outright
function nextBankSet(s, input, stalled, dt, cfg) {
  if (input.bankTo !== undefined) return clamp(input.bankTo, -1, 1);
  if (looping(s, cfg)) return 0;
  const rollOver = input.bank === 0 && (rolling(s, cfg) || (s.hold ?? 0) >= cfg.rollHoldS);
  return rollOver ? 0 : clamp((s.bankSet ?? 0) + input.bank * cfg.bankRate * dt, -1, 1);
}
```

call it in `stepAir` before `nextRoll`, pass `bankSet` to `nextRoll` and settle to `bankSet * cfg.rollMax` in its last line, and return `bankSet` in the air result. `stepGround` stays untouched.

- [ ] **Step 3: replace the old spring test** ("with no input, roll and pitch ease back towards level and trim") with the pitch-only assertion already covered above: delete it, the pitch part lives in the "pitch still springs back" test. Run the whole file: all #1939 roll tests must pass unchanged.

- [ ] **Step 4: commit** `feat(plane): latched bank in the air (#2164)`.

### Task 2: Wire the edge turn

**Files:** `game.js`

- [ ] In `stepPlaneMode` (game.js ~9223) change `{ ...input, bank: turn }` to `{ ...input, bank: turn, bankTo: turn }` so the autopilot sets the latched target and a 0 levels the wings. No other `game.js` change.
- [ ] Run `node --test tests/plane.test.mjs`.

### Task 3: Help text and changelog

**Files:** `strings.js`, `CHANGELOG.md`

- [ ] `strings.js` `keyPlane` en (line ~386): `← → · A D tilt and the bank stays (opposite key tilts back, held at full bank rolls)` instead of `← → · A D turn`; de (line ~1527): `← → · A D kippen und Neigung bleibt (Gegenrichtung kippt zurück, voll gehalten rollt)` instead of `← → · A D kurven`. Keep the `// #1955` comments and add `#2164`. Index.html line 707 is only the English default text, change it identically.
- [ ] `CHANGELOG.md` under `[Unreleased]`, newest first: `- \`2026-12-16 14:15\` In the plane a tap on <kbd>←</kbd> / <kbd>→</kbd> now **tilts** a little and the plane **stays** banked; the opposite key tilts it back. Holding at full bank still rolls.` (use the real `TZ=Europe/Zurich date '+%F %H:%M'`).
- [ ] Run `node --test tests/plane.test.mjs`; commit.

### Task 4: Verification

**Files:** none (verification only)

- [ ] Run `node --test tests/plane.test.mjs` and the repo's other node unit tests touching `plane.js` (`grep -l plane.js tests/*.mjs`). No Playwright run (targeted-test rule).
