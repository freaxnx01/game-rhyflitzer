# Smooth roll-rate model Implementation Plan (#2174)

**Goal:** One continuous roll-rate model replaces the bank-angle / spin switch. No step in the roll rate between tap, hold, roll and release.
**Spec:** `docs/superpowers/specs/2026-12-16-smooth-roll-design.md`
**Global constraints:** buildless vanilla JS; pure rules in `plane.js`; verify with `node --test tests/plane.test.mjs` only (no browser); never hard-code results; the behaviour tests listed in the spec keep their meaning (adjust time constants only where the new ramp changes them, and say so in the commit).

### Task 1: Continuity tests first

**Files:** `tests/plane.test.mjs`

- [ ] Add these tests (helpers `run`, `air`, `IDLE`, `ROLL_R`, `DT`, `close` exist). They fail on the current model:

```js
// a trace of one step each: every roll-rate step is tiny, whatever the key does
function trace(s, schedule) {   // schedule: [[seconds, input], ...]
  const rolls = [s.roll];
  for (const [secs, input] of schedule) for (let i = 0; i < Math.round(secs * 60); i++) { s = stepPlane(s, input, DT, 0); rolls.push(s.roll); }
  return { s, rolls };
}
const dAng = (a, b) => { let d = b - a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
const maxJerk = (rolls) => { let m = 0; for (let i = 2; i < rolls.length; i++) m = Math.max(m, Math.abs(dAng(rolls[i - 1], rolls[i]) - dAng(rolls[i - 2], rolls[i - 1])) / DT); return m; };   // change of rad/s per step

test('stepPlane: tap → hold → roll → release has no step in the roll rate (#2174)', () => {
  const { rolls } = trace(air({ v: 40, throttle: 0.7 }),
    [[0.1, ROLL_R], [0.5, IDLE], [2.5, ROLL_R], [0.4, IDLE], [3, IDLE]]);
  assert.ok(maxJerk(rolls) < 0.25 * 60, `max rate change per step: ${maxJerk(rolls)}`);   // < 0.25 rad/s per step
});

test('stepPlane: a 0.1 s tap on → tilts 4–12° and the bank stays (#2174)', () => {
  const s = run(run(air({ v: 35 }), ROLL_R, 0.1), IDLE, 3);
  assert.ok(s.roll > 0.07 && s.roll < 0.21, `tilt: ${s.roll}`);
  assert.ok(Math.abs(s.rollRate) < 1e-3, `rate ran out: ${s.rollRate}`);
});

test('stepPlane: three taps add up and stay under the soft limit (#2174)', () => {
  let s = air({ v: 35 });
  for (let i = 0; i < 3; i++) s = run(run(s, ROLL_R, 0.1), IDLE, 0.4);
  assert.ok(s.roll > 0.2 && s.roll < PLANE.rollMax, `three taps: ${s.roll}`);
});

test('stepPlane: the opposite key tilts back through level (#2174)', () => {
  const right = run(run(air({ v: 35 }), ROLL_R, 0.3), IDLE, 1);
  const left = run(right, { ...IDLE, bank: -1 }, 1.5);
  assert.ok(right.roll > 0.15 && left.roll < -0.1, `right ${right.roll} → left ${left.roll}`);
});

test('stepPlane: the soft limit holds the bank at ~rollMax until the hold breaks through (#2174)', () => {
  const s = run(air({ v: 40 }), ROLL_R, 1.0);
  assert.ok(s.roll > 0.45 && s.roll <= PLANE.rollMax + 0.05 && !rolling(s), `limit: ${s.roll}`);
});

test('stepPlane: a held key rolls through from vRoll and wraps (#1939)', () => {
  let s = air({ v: 40 }), turned = 0;
  for (let i = 0; i < 5 * 60; i++) { const n = stepPlane(s, ROLL_R, DT, 0); turned += dAng(s.roll, n.roll); s = n; }
  assert.ok(turned > 2 * Math.PI, `a full turn: ${turned}`);
});

test('stepPlane: below vRoll a held key never rolls (#1939)', () => {
  assert.ok(!rolling(run(air({ v: PLANE.vRoll - 3 }), ROLL_R, 5)));
});

test('stepPlane: released mid-roll the wings level by the shortest way, no latch left (#2174)', () => {
  for (const hold of [2.0, 2.4, 3.0, 3.5])   // all past the break-through (~1.3 s); a release inside the free zone latches {
    const s = run(run(air({ v: 40 }), ROLL_R, hold), IDLE, 6);
    assert.ok(Math.abs(s.roll) < 0.05, `level after ${hold}s: ${s.roll}`);
  }
});

test('stepPlane: bankTo (edge turn) steers the roll to the target, 0 levels the wings (#2174)', () => {
  const tilted = run(air({ v: 35 }), ROLL_R, 0.5);
  assert.ok(Math.abs(run(tilted, { ...IDLE, bankTo: 0 }, 3).roll) < 0.05);
  const toward = run(air({ v: 35 }), { ...IDLE, bankTo: 1 }, 3).roll;
  assert.ok(toward > 0.45 && toward < PLANE.rollMax + 0.05, `towards the limit: ${toward}`);
});

test('stepPlane: ground states carry no aileron or roll rate (#2174)', () => {
  const g = stepPlane(planeStart(STAND, 0), { ...IDLE, bank: 1 }, DT, 0);
  assert.equal(g.aileron, undefined); assert.equal(g.rollRate, undefined);
});
```

- [ ] Delete the tests that pin the old mechanism and are superseded above: "a tap on → tilts a little and the bank stays after release (#2164)", "the opposite key tilts back through level…", "the latched bank is capped at full bank and holding it still rolls", "released mid-roll the wings level and the latch resets", "bankTo (edge turn) replaces the ramp". Keep every other #1939 test (no turn while rolling, pull ignored in a roll, loop levels the wings, hold reset) unchanged.
- [ ] Run `node --test tests/plane.test.mjs`: the new tests fail (no `rollRate` state yet), the kept ones still pass.

### Task 2: The roll-rate model

**Files:** `plane.js`

- [ ] In `PLANE` replace `bankRate: 3` with `aileronSlew: 4, rollRateMax: 1.4, rollInertia: 6, recoverRate: 2, bankKp: 3` (keep `rollSpin`, `rollHoldS`, `rollMax`, `vRoll`; drop `rollRate` if nothing else reads it — `grep -n "cfg.rollRate\|rollRate" plane.js game.js`; the loop branch of `nextRoll` still settles with it, so keep it).
- [ ] Replace `nextBankSet` and `nextRoll` by one function `nextRollState(s, input, hold, stalled, dt, cfg)` returning `{ roll, rollRate, aileron }`, following the spec's Design bullets: slewed aileron (`bankTo` → proportional command), target rate (free zone with soft limit, break-through at `hold >= rollHoldS` from `vRoll`, recovery outside ±`rollMax` with no key), inertia, integrate and `wrap`. In a loop return `{ roll: settle(wrap(s.roll), 0, cfg.rollRate, dt), rollRate: 0, aileron: 0 }`. Keep `nextHold` as is (it reads `input.bank`; for `bankTo` the edge turn does not count as a held key: `input.bankTo === undefined &&`).
- [ ] In `stepAir` call it and return `aileron, rollRate` instead of `bankSet`; `stepGround` stays unchanged.
- [ ] Update the `PLANE` pin test (config shape) in `tests/plane.test.mjs`. Run `node --test tests/plane.test.mjs`: everything green, including the unchanged #1939 tests.
- [ ] If a kept #1939 timing test fails only because of the ramp (`FULL_BANK_S`), adapt the constant with a comment `// #2174`; never loosen an assertion's meaning.
- [ ] Commit `feat(plane): smooth roll-rate model (#2174)`.

### Task 3: Game wiring, help text, changelog

**Files:** `game.js`, `CHANGELOG.md`

- [ ] `game.js` `stepPlaneMode` passes `{ ...input, bank: turn, bankTo: turn }` already (#2164); check nothing else reads `bankSet` (`grep -rn bankSet *.js`), remove leftovers.
- [ ] `CHANGELOG.md` `[Unreleased]`, newest first, local time from `TZ=Europe/Zurich date '+%F %H:%M'`: `- \`<time>\` Banking and rolling in the planes are now one **smooth** motion: a tap tilts a little and stays, holding rolls without a jerk.`
- [ ] Commit; run `node --test tests/plane.test.mjs` and the other node tests importing `plane.js`.

### Task 4: Verification

**Files:** none (verification only)

- [ ] `node --test tests/plane.test.mjs`. No Playwright run; the user checks the feel in the game.
