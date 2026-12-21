# Plane rudder Q / E Implementation Plan (#2134)

**Goal:** Q / E yaw the nose left / right in the air.
**Spec:** `docs/superpowers/specs/2026-12-16-plane-rudder-design.md`
**Global constraints:** buildless vanilla JS; pure rules in `plane.js`; never edit a passing test to green; verify with `node --test tests/plane.test.mjs` (no browser). Builds on #2164 (latched `bankSet`, `bankTo`) — if it is not merged yet, rebase on main first.

### Task 1: Rudder rule (TDD)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: failing tests** (helpers `run`, `air`, `IDLE`, `DT` exist; add `planeKeyAction` to the import if missing):

```js
test('planeInput: E is rudder right, Q rudder left', () => {
  assert.equal(planeInput({ KeyE: true }, {}).rudder, 1);
  assert.equal(planeInput({ KeyQ: true }, {}).rudder, -1);
  assert.equal(planeInput({}, {}).rudder, 0);
});

test('stepPlane: the rudder turns the nose with the wings level, and springs back (no latch)', () => {
  const r = run(air({ v: 35 }), { ...IDLE, rudder: 1 }, 1);
  close(r.th, PLANE.rudderYaw, 0.02, 'yawed right');
  assert.equal(r.roll, 0);
  const after = run(r, IDLE, 1);
  close(after.th, r.th, 1e-9, 'no yaw after release');
});

test('stepPlane: no rudder below stall speed, in a loop or in a roll, nor on the ground', () => {
  assert.equal(run(air({ v: 10 }), { ...IDLE, rudder: 1 }, 0.5).th, 0);
  assert.equal(run(air({ v: 45, roll: 2, hold: 2 }), { ...IDLE, rudder: 1 }, 0.2).th, 0);
  assert.equal(stepPlane(planeStart(STAND, 0), { ...IDLE, rudder: 1 }, DT, 0).th, STAND.th);
});

test('planeKeyAction: E gets out on the ground and is silent in the air, Q stays blocked', () => {
  assert.equal(planeKeyAction('KeyE', true), 'leave');
  assert.equal(planeKeyAction('KeyE', false), 'block');
  assert.equal(planeKeyAction('KeyQ', false), 'block');
});
```

Run `node --test tests/plane.test.mjs`: the new tests fail. The old `planeKeyAction` tests that call it with one argument (`'KeyE'` → `'leave'`) keep passing because `grounded` defaults to `true`.

- [ ] **Step 2: implement** in `plane.js`: add `rudderYaw: 0.35` to `PLANE` (and to the `deepEqual` PLANE test); `rudder: unit(axis(held(keys, ['KeyE']), held(keys, ['KeyQ'])))` in `planeInput`; in `stepAir` `const rudder = stalled || looping(s, cfg) || rolling(s, cfg) ? 0 : (input.rudder ?? 0) * cfg.rudderYaw;` and `const th = s.th + (yaw + rudder) * dt;`; `planeKeyAction(code, grounded = true)`: `if (code === 'KeyE') return grounded ? 'leave' : 'block';`. Update the comment above `planeInput` (rudder).
- [ ] **Step 3:** run `node --test tests/plane.test.mjs`, all green; commit `feat(plane): rudder on Q / E (#2134)`.

### Task 2: Wire the key action

**Files:** `game.js`

- [ ] In the keydown handler change `planeKeyAction(e.code)` to `planeKeyAction(e.code, PLANE.st.ground)` (game.js, the `if (PLANE.on)` branch). `leavePlane()` keeps its own guard unchanged.
- [ ] Run `node --test tests/plane.test.mjs`.

### Task 3: Help text and changelog

**Files:** `strings.js`, `CHANGELOG.md`, `index.html`

- [ ] `strings.js` `keyPlane`: en add `Q · E rudder` after the bank part; de add `Q · E Seitenruder`; mirror the English text in `index.html` line ~707; add `#2134` to the `// #1955` comments.
- [ ] `CHANGELOG.md` `[Unreleased]`, newest first, local time from `TZ=Europe/Zurich date '+%F %H:%M'`: `- \`<time>\` The planes get a **rudder**: <kbd>Q</kbd> / <kbd>E</kbd> yaw the nose left / right in the air.`
- [ ] Run `node --test tests/plane.test.mjs`; commit.

### Task 4: Verification

**Files:** none (verification only)

- [ ] `node --test tests/plane.test.mjs` plus other node tests importing `plane.js`. No Playwright run.
