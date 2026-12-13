# Loops and rolls in the Super Cub (#1939) Implementation Plan

> **For agentic workers:** implement task by task, TDD: write the failing test, watch it fail, implement, watch it pass, commit.

**Goal:** At ≥ 38 m/s a held nose-up carries the Super Cub through a full loop; <kbd>Q</kbd> at ≥ 24 m/s flies a full aileron roll. Below those speeds the plane behaves exactly as today.

**Architecture:** Pure flight-model change in `plane.js` (`stepAir` split into `nextPitch` / `nextRoll` helpers, Euler angles allowed to run past their clamps and wrapped by 2π when a manoeuvre ends), a `roll` field in `planeInput`, two jet overrides in `jet.js`, and thin wiring in `controls.js`, `strings.js` and `game.js` (Q help entry, a "Looping!" toast). Rendering needs no change: the plane groups already use `rotation.order = 'YZX'` (`planemesh.js:221`, `venommesh.js:300`).

**Tech Stack:** vanilla ES modules, `node --test` for pure modules, pytest + Playwright for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-13-plane-loops-rolls-design.md`

## Global Constraints

- `plane.js` stays pure: no three.js, no DOM.
- Below `vLoop` and without Q, every existing number in `tests/plane.test.mjs` must stay green unchanged — the only existing assertions that change are the two that pin the shapes this issue deliberately extends: the `PLANE` constants `deepEqual` and the `planeInput` `deepEqual`s (they gain `roll`).
- Run the full node suite after each task: `node --test tests/`.
- CHANGELOG: German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, keys in `<kbd>`, 1–3 bold keywords.

---

### Task 1: Constants and the Q roll input

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: Write the failing tests**

In `tests/plane.test.mjs`, change `IDLE` and `FULL` (line 9–10) to carry `roll: 0`:

```js
const IDLE = { throttle: 0, bank: 0, pitch: 0, roll: 0 };
const FULL = { throttle: 1, bank: 0, pitch: 0, roll: 0 };
```

In the `PLANE: the agreed flight constants` test, append the four new keys to the expected object (after `hitCooldown: 0.5`):

```js
    vLoop: 38, loopRate: 1.0, vRoll: 24, rollSpin: 4
```

In the `planeInput` test, give every expected object `roll: 0` and add the Q cases:

```js
  assert.deepEqual(planeInput({ KeyW: true, KeyD: true, Space: true }, {}), { throttle: 1, bank: 1, pitch: 1, roll: 0 });
  assert.deepEqual(planeInput({ ArrowDown: true, ArrowLeft: true, ShiftLeft: true }, {}), { throttle: -1, bank: -1, pitch: -1, roll: 0 });
  assert.deepEqual(planeInput({}, { g: 1, x: -0.5, y: 0.25 }), { throttle: 1, bank: -0.5, pitch: 0.25, roll: 0 });
  assert.deepEqual(planeInput({}, { b: 1, x: 0, y: -1 }), { throttle: -1, bank: 0, pitch: -1, roll: 0 });
```

New test:

```js
// #1939: Q rolls towards the held bank key, to the right with none
test('planeInput: Q asks for a roll, left with A, right with D or no bank key', () => {
  assert.equal(planeInput({ KeyQ: true }, {}).roll, 1);
  assert.equal(planeInput({ KeyQ: true, KeyD: true }, {}).roll, 1);
  assert.equal(planeInput({ KeyQ: true, KeyA: true }, {}).roll, -1);
  assert.equal(planeInput({ KeyQ: true }, { x: -0.4 }).roll, -1);
  assert.equal(planeInput({ KeyA: true }, {}).roll, 0);
});
```

In `planeKeyAction: E leaves, R resets…` add:

```js
  assert.equal(planeKeyAction('KeyQ'), 'pass');   // #1939: Q is the plane's roll
  assert.ok(!PLANE_BLOCKED.includes('KeyQ'));
```

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` — expect the constants, planeInput and planeKeyAction tests to fail.

- [ ] **Step 3: Implement** in `plane.js`:

Append to `PLANE` (after `hitCooldown: 0.5`), with a trailing comment:

```js
  vLoop: 38, loopRate: 1.0, vRoll: 24, rollSpin: 4 };   // #1939: a pull past pitchMax from vLoop is a loop (rad/s), Q from vRoll a 360° roll (rad/s)
```

Replace `planeInput`:

```js
// keys: KeyboardEvent.code → bool; touch: { g, b (▲ ▼ buttons), x, y (stick, y up = nose up) }
// #1939: roll is Q -- towards the bank input, to the right without one; touch has no roll
export function planeInput(keys, touch) {
  const bank = unit(axis(held(keys, ['KeyD', 'ArrowRight']), held(keys, ['KeyA', 'ArrowLeft'])) + (touch.x || 0));
  return {
    throttle: unit(axis(held(keys, ['KeyW', 'ArrowUp']) || touch.g, held(keys, ['KeyS', 'ArrowDown']) || touch.b)),
    bank,
    pitch: unit(axis(held(keys, ['Space']), held(keys, ['ShiftLeft', 'ShiftRight'])) + (touch.y || 0)),
    roll: held(keys, ['KeyQ']) ? (bank < 0 ? -1 : 1) : 0,
  };
}
```

Remove `'KeyQ'` from `PLANE_BLOCKED` and update its comment (`… Q is the plane's roll (#1939)`).

- [ ] **Step 4: Run** `node --test tests/` — all green.
- [ ] **Step 5: Commit** `feat(plane): add loop and roll constants and the Q roll input`

---

### Task 2: The loop

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: Write the failing tests** (import `looping` from `../plane.js`):

```js
// #1939: a pull past pitchMax at or above vLoop is a committed loop that comes out level on the entry heading
test('stepPlane: from vLoop a held pull flies a full loop and comes out level, heading unchanged', () => {
  let s = run(air({ v: 40, throttle: 0.6 }), { ...IDLE, pitch: 1 }, 0.6);
  assert.ok(looping(s), `loop started: pitch ${s.pitch}`);
  let top = 0, minV = Infinity;
  for (let i = 0; i < 7 * 60; i++) { s = stepPlane(s, IDLE, DT, 0); top = Math.max(top, s.pitch); minV = Math.min(minV, s.v); }
  assert.ok(top > 1.5 * Math.PI, `went over the top: ${top}`);
  assert.ok(minV > PLANE.vStall, `never stalled: ${minV}`);
  assert.ok(!looping(s) && Math.abs(s.pitch) <= PLANE.pitchMax, `out of the loop: ${s.pitch}`);
  close(s.th, 0, 1e-9, 'heading');
  assert.equal(s.stalled, false);
});

test('stepPlane: the loop is committed -- letting go mid-loop does not stop it', () => {
  let s = run(air({ v: 40, throttle: 0.6 }), { ...IDLE, pitch: 1 }, 1.5);
  s = run(s, IDLE, 1.5);
  assert.ok(s.pitch > Math.PI / 2, `on its back: ${s.pitch}`);
});

test('stepPlane: below vLoop the pull stays clamped at pitchMax, as before', () => {
  const s = run(air({ v: 30, throttle: 0.6 }), { ...IDLE, pitch: 1 }, 3);
  assert.ok(s.pitch <= PLANE.pitchMax + 1e-12, `clamped: ${s.pitch}`);
});

test('stepPlane: in a loop the plane moves back over the top and ignores the bank', () => {
  const s0 = air({ v: 38, pitch: Math.PI * 0.9 });
  const s = stepPlane(s0, { ...IDLE, bank: 1 }, DT, 0);
  assert.ok(s.x < s0.x, `backwards over the top: ${s.x}`);
  assert.equal(s.th, s0.th);
});

test('stepPlane: a cfg without vLoop never loops', () => {
  const { vLoop, ...noLoop } = PLANE;
  const s = run(air({ v: 45, throttle: 1 }), { ...IDLE, pitch: 1 }, 3, 0);
  const t = (() => { let q = air({ v: 45, throttle: 1 }); for (let i = 0; i < 180; i++) q = stepPlane(q, { ...IDLE, pitch: 1 }, DT, 0, noLoop); return q; })();
  assert.ok(looping(s), 'the Cub loops');
  assert.ok(t.pitch <= PLANE.pitchMax + 1e-12, `no loop without vLoop: ${t.pitch}`);
});

test('stepPlane: a stall mid-loop falls out -- pitch back under pitchMax, wings level, stalled', () => {
  const heavy = { ...PLANE, gravPath: 3 };
  let s = air({ v: 38, throttle: 0, pitch: 1.2 });
  for (let i = 0; i < 600 && !s.stalled; i++) s = stepPlane(s, IDLE, DT, 0, heavy);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch <= PLANE.pitchMax && s.pitch >= -Math.PI / 2, `fell out: ${s.pitch}`);
  assert.equal(s.roll, 0);
});
```

In the `touchdown` test add:

```js
  assert.equal(touchdown(down({ vy: -1, pitch: 2 }), true), 'crash');   // #1939: touching down inside a loop
```

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` — the new tests fail (`looping` is not exported).

- [ ] **Step 3: Implement** in `plane.js`. Add after the helpers (`approach`):

```js
const TAU = 2 * Math.PI;
// #1939: a loop runs the pitch from pitchMax round to 2π, a roll the bank from rollMax round to ±2π -- both committed
export const looping = (s, cfg = PLANE) => s.pitch > cfg.pitchMax;
export const rolling = (s, cfg = PLANE) => Math.abs(s.roll) > cfg.rollMax;
// a stall inside a loop: the attitude folded back into the normal band (on its back → turned round), wings level
function fallOut(s, cfg) {
  const back = s.pitch > Math.PI / 2 && s.pitch < 1.5 * Math.PI;
  const pitch = back ? Math.PI - s.pitch : s.pitch >= 1.5 * Math.PI ? s.pitch - TAU : s.pitch;
  return { ...s, th: back ? s.th + Math.PI : s.th, pitch: Math.min(pitch, cfg.pitchMax), roll: 0 };
}
// the stall's nose-down, a loop's next step, the pull (into a loop from vLoop), or the settle to trim
function nextPitch(s, input, stalled, dt, cfg) {
  if (stalled) return settle(s.pitch, cfg.stallNose, cfg.levelRate, dt);
  if (looping(s, cfg)) { const p = s.pitch + cfg.loopRate * dt; return p >= TAU ? p - TAU : p; }
  if (input.pitch === 0 || rolling(s, cfg)) return settle(s.pitch, cfg.trim, cfg.levelRate, dt);
  const p = s.pitch + input.pitch * cfg.pitchRate * dt;
  if (p > cfg.pitchMax && input.pitch > 0 && s.v >= (cfg.vLoop ?? Infinity)) return p;
  return clamp(p, -cfg.pitchMax, cfg.pitchMax);
}
```

Replace `stepAir` (Task 3 adds `nextRoll`; for now roll keeps its current line, with the loop guard):

```js
function stepAir(s0, input, throttle, dt, ground, cfg) {
  const stalled = s0.v < cfg.vStall;
  const s = stalled && looping(s0, cfg) ? fallOut(s0, cfg) : s0;
  const pitch = nextPitch(s, input, stalled, dt, cfg);
  const roll = settle(s.roll, looping(s, cfg) ? 0 : input.bank * cfg.rollMax, cfg.rollRate, dt);
  // #1946: a cfg with yawV turns as tightly as it would at that speed -- without it (the Cub) the clamp is the stall speed alone
  // #1939: no turn inside a loop
  const yaw = looping(s, cfg) ? 0 : clamp(G * Math.tan(s.roll) / clamp(s.v, cfg.vStall, cfg.yawV ?? Infinity), -cfg.yawMax, cfg.yawMax);
  const th = s.th + yaw * dt;
  const v = Math.max(0, s.v + (throttle * cfg.accel - cfg.drag * s.v - cfg.gravPath * G * Math.sin(pitch)) * dt);
  const lift = clamp((v - cfg.vStall) / (cfg.vFull - cfg.vStall), 0, 1);
  const loop = looping({ pitch }, cfg);
  // in a loop the path follows the nose (full lift: a loop starts well above vFull); below vFull the missing lift sinks
  // the plane, up to the stall's sink rate at vStall, so a throttle-0 glide settles onto the ground
  let vy = loop ? v * Math.sin(pitch) : stalled ? settle(s.vy, -cfg.stallSink, STALL_EASE, dt) : v * Math.sin(pitch) * lift - (1 - lift) * cfg.stallSink;
  let y = s.y + vy * dt;
  if (y > ground + cfg.maxAgl) { y = ground + cfg.maxAgl; vy = Math.min(vy, 0); }
  const touched = y <= ground;   // the step that reaches the ground keeps vy, roll and pitch for touchdown()
  return { ...moved(s, th, loop ? v * Math.cos(pitch) : v, dt), y: touched ? ground : y, th, v, vy, pitch, roll, throttle, ground: touched, stalled: stalled && !touched };
}
```

`touchdown`: add `|| s.pitch > cfg.pitchMax` to the crash condition and extend its comment (`…, nose down or inside a loop (#1939)`).

- [ ] **Step 4: Run** `node --test tests/` — all green (the ceiling test now loops at the ceiling and still holds `y ≤ maxAgl`).
- [ ] **Step 5: Commit** `feat(plane): fly a loop from 38 m/s with the nose held up`

---

### Task 3: The roll

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: Write the failing tests** (import `rolling`):

```js
// #1939: Q from vRoll flies a committed 360° roll that ends with the wings level and the heading (almost) unchanged
test('stepPlane: Q flies a full roll to the right and comes out level', () => {
  let s = run(air({ v: 30 }), { ...IDLE, roll: 1 }, 0.2), most = 0;
  assert.ok(rolling(s) && s.roll > 0, `rolling right: ${s.roll}`);
  for (let i = 0; i < 1.6 * 60; i++) { s = stepPlane(s, IDLE, DT, 0); most = Math.max(most, Math.abs(s.roll)); }
  assert.ok(most > 1.5 * Math.PI, `all the way round: ${most}`);
  assert.ok(Math.abs(s.roll) < 0.2, `level again: ${s.roll}`);
  assert.ok(Math.abs(s.th) < 0.05, `heading kept: ${s.th}`);
});

test('stepPlane: Q with A rolls to the left', () => {
  const s = run(air({ v: 30 }), { ...IDLE, bank: -1, roll: -1 }, 0.2);
  assert.ok(rolling(s) && s.roll < 0, `rolling left: ${s.roll}`);
});

test('stepPlane: below vRoll Q does nothing', () => {
  const s = run(air({ v: 20 }), { ...IDLE, roll: 1 }, 1);
  assert.ok(!rolling(s), `no roll: ${s.roll}`);
});

test('stepPlane: no turn while rolling', () => {
  const s0 = air({ v: 30, roll: 1.4 });
  assert.equal(stepPlane(s0, IDLE, DT, 0).th, s0.th);
});
```

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` — the new tests fail.

- [ ] **Step 3: Implement** in `plane.js`, next to `nextPitch`:

```js
// a roll's next step, the start of one (Q from vRoll), the loop's wings-level, or the usual settle to the bank target
function nextRoll(s, input, stalled, dt, cfg) {
  if (rolling(s, cfg)) { const r = s.roll + Math.sign(s.roll) * cfg.rollSpin * dt; return Math.abs(r) >= TAU ? r - Math.sign(r) * TAU : r; }
  if (looping(s, cfg)) return settle(s.roll, 0, cfg.rollRate, dt);
  if (!stalled && input.roll && s.v >= (cfg.vRoll ?? Infinity)) return s.roll + input.roll * cfg.rollSpin * dt;
  return settle(s.roll, input.bank * cfg.rollMax, cfg.rollRate, dt);
}
```

In `stepAir` replace the `roll` line with `const roll = nextRoll(s, input, stalled, dt, cfg);` and the yaw guard with `looping(s, cfg) || rolling(s, cfg) ? 0 : …` (comment: `no turn inside a loop or a roll`). `nextPitch` already settles to trim while rolling.

- [ ] **Step 4: Run** `node --test tests/` — all green.
- [ ] **Step 5: Commit** `feat(plane): fly a full roll on Q from 24 m/s`

---

### Task 4: The jet's own numbers

**Files:** `jet.js`, `tests/jet.test.mjs`

- [ ] **Step 1: Write the failing test** in `tests/jet.test.mjs`:

```js
// #1939: the jet loops and rolls too, from its own speeds, with a slower, bigger loop
test('JET: loops from 80 m/s at 0.8 rad/s, rolls from its vFull', () => {
  assert.equal(JET.vLoop, 80);
  assert.equal(JET.loopRate, 0.8);
  assert.equal(JET.vRoll, JET.vFull);
  assert.ok(JET.vLoop > JET.vStall && JET.vRoll >= JET.vFull);
});
```

- [ ] **Step 2: Run** `node --test tests/jet.test.mjs` — fails (inherits 38 / 1.0 / 24).
- [ ] **Step 3: Implement**: in `JET` add `vLoop: 80, loopRate: 0.8, vRoll: 45` and a comment line above it: `// #1939: a 7 s, ~160 m loop from 80 m/s (probe: slowest 51 m/s at throttle 0); a roll from its vFull`.
- [ ] **Step 4: Run** `node --test tests/` — all green.
- [ ] **Step 5: Commit** `feat(plane): give the Venom its own loop and roll speeds`

---

### Task 5: Q in the help, the "Looping!" toast

**Files:** `controls.js`, `strings.js`, `game.js`, `tests/controls.test.mjs`

- [ ] **Step 1: Write the failing test** in `tests/controls.test.mjs`, inside or after the plane context test:

```js
test('plane roll (#1939): Q rolls, held, not on the key bar', () => {
  const by = (a) => entriesFor('plane').find(e => e.action === a);
  assert.deepEqual(by('planeRoll').keys, ['KeyQ']);
  assert.equal(by('planeRoll').core, false);
  assert.equal(by('planeRoll').label, 'keyPlaneRoll');
  assert.equal(actionFor('plane', 'KeyQ'), 'planeRoll');
  assert.deepEqual(barEntries('plane').map(e => e.cap), ['W S', 'A D', 'Space', 'Shift', 'E', 'C', 'F1']);
});
```

If a strings test checks that every `label` exists in both languages, it covers the new keys; otherwise none to add.

- [ ] **Step 2: Run** `node --test tests/controls.test.mjs` — fails.
- [ ] **Step 3: Implement**
  - `controls.js` plane context, after the `planeNitro` entry:
    `entry('planeRoll', ['KeyQ'], { hold: true, label: 'keyPlaneRoll' }),   // #1939: Q flies a full roll from 24 m/s, not core`
  - `strings.js` `en` (near `planeStall` / `keyNitro`): `planeLoop: 'Looping!'`, `keyPlaneRoll: 'roll (fast enough)'`;
    `de`: `planeLoop: 'Looping!'`, `keyPlaneRoll: 'Rolle (mit genug Tempo)'`.
  - `game.js`: add `looping` to the `./plane.js` import (line 17, keep the trailing comment, append `#1939: looping`), and in `stepPlaneMode` next to the stall toast:
    `if (looping(PLANE.st, cfg) && !looping(prev, cfg)) toast(tr('planeLoop'));   // #1939`
- [ ] **Step 4: Run** `node --test tests/` — all green.
- [ ] **Step 5: Commit** `feat(plane): Q in the help and a Looping! toast`

---

### Task 6: Browser test and changelog

**Files:** `tests/test_plane.py`, `CHANGELOG.md`

- [ ] **Step 1: Write the browser test** in `tests/test_plane.py` (same decorator as its neighbours, e.g. `@needs_world` if they use it):

```python
def test_space_at_speed_loops_and_q_rolls(server):
    """#1939: at 40 m/s a held Space carries the Cub over the top and it comes out level; Q flies a full roll."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        page.wait_for_function("() => window.__mm.plane().on", timeout=120000)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=250, th=HEADING_07, v=40, throttle=0.6)
        pulled = plane_sim(page, 1.5, ["Space"])
        over = plane_sim(page, 1.5)                  # let go: the loop is committed
        out = plane_sim(page, 4)
        plane_pose(page, x=x, z=z, agl=250, th=HEADING_07, v=30, throttle=0.6)
        rolling = plane_sim(page, 0.2, ["KeyQ"])
        level = plane_sim(page, 1.6)
        b.close()
    assert pulled["pitch"] > 0.35, pulled                     # past pitchMax: in the loop
    assert over["pitch"] > math.pi / 2, over                  # on its back over the top
    assert abs(out["pitch"]) <= 0.35 and out["crashes"] == 0, out
    assert abs(math.atan2(math.sin(out["th"] - HEADING_07), math.cos(out["th"] - HEADING_07))) < 1e-6, out
    assert rolling["roll"] > 0.6, rolling
    assert abs(level["roll"]) < 0.2 and level["crashes"] == 0, level
    assert errors == []
```

- [ ] **Step 2: Run** `python3 -m pytest tests/test_plane.py -k loops -x` (foreground, generous timeout) — passes with Tasks 1–5 in place. If the GPU-less box is too slow, rely on CI's `browser` job.
- [ ] **Step 3: CHANGELOG** under `## [Unreleased]` → `### Added` (newest first), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Die **Super Cub** fliegt jetzt **Loopings** und **Rollen**: mit genug Tempo (ab 137 km/h) die <kbd>Leertaste</kbd> halten, und sie zieht über Kopf durch; <kbd>Q</kbd> dreht eine ganze Rolle. Die Venom kann es auch, nur schneller.
  - en: The **Super Cub** now flies **loops** and **rolls**: hold <kbd>Space</kbd> with enough speed (from 137 km/h) and she pulls over the top; <kbd>Q</kbd> flies a full roll. The Venom does it too, just faster.
```

- [ ] **Step 4: Run** `node --test tests/` — all green.
- [ ] **Step 5: Commit** `test(plane): loop and roll in the browser; changelog`
