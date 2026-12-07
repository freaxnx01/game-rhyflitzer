# Helicopter strafe (Q / E) and look-back (B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Q / E slide the helicopter sideways without turning the nose, and holding B looks back in flight.

**Architecture:** The flight model in `heli.js` (pure, node-tested) gains a lateral speed `u` and a strafe input; two pure camera helpers mirror and snap the chase camera. `game.js` wires both into `stepFly` / `flyCamera`, and blocks E's context action while flying. `controls.js`, `strings.js` and the help list in `index.html` document the keys.

**Tech Stack:** Vanilla ES modules, three.js, `node --test tests/*.test.mjs`, Playwright (`pytest tests/test_heli.py`, run in the foreground).

**Spec:** `docs/superpowers/specs/2026-12-07-heli-strafe-lookback-design.md`

## Global Constraints

- Keys: **Q = strafe left, E = strafe right** (held); **B held = look back**. A/D and ←/→ keep yawing.
- New constants: `HELI.side = 15` (strafe top speed, m/s), `HELI.sideAccel = 20` (m/s²). Strafe brakes with the existing `drag` (1.8) and snaps to 0 below `rest` (0.05).
- Right-hand vector for heading `th` is `(-sin th, cos th)`; `u > 0` = moving right.
- Heli key bar stays `['WASD', 'Space', 'Shift', 'F', 'F1']` — the new entries are not `core` and not touch entries.
- String `keyHeliStrafe`: en `helicopter: fly sideways, the nose stays (hold)`, de `Helikopter: seitwärts fliegen, die Nase bleibt (halten)`.
- No touch controls for the heli in this issue (spec A4).
- Buildless stack: no new dependencies, no `package.json` changes.
- Playwright runs in the foreground; commit and push before running it.

## Review Focus

- E pressed while hovering over a PostAuto stop / depot vehicle: nothing happens (no timetable, no boarding) — Task 3 test.
- Q and E held together: no slide (`side = 0`), the slide brakes like a released key — Task 1 test.
- Strafe while flying forward at top speed: forward speed is unaffected, the path is diagonal — Task 1 test.
- B pressed and released during flight: camera jumps to the front, then back behind, no swing through the machine — Task 3 Playwright test.
- Landing (F) or R while sliding: the next take-off starts with `u = 0` — Task 3 (`FLY.u` reset at take-off).

---

### Task 1: Strafe in the flight model (`heli.js`)

**Files:**
- Modify: `heli.js:6-8` (HELI), `heli.js:21-29` (heliInput), `heli.js:42-44` (heliStart), `heli.js:62-74` (stepHeli), `heli.js:80-84` (heliLoad)
- Test: `tests/heli.test.mjs`

**Interfaces:**
- Produces: `HELI.side`, `HELI.sideAccel`; `heliInput(keys, touch) → { fwd, yaw, lift, nitro, side }`; state field `u`; `heliStart(...)` returns `u: 0`; `stepHeli` returns `u`; `heliLoad(v, vy, input, cfg)` reads `input.side`.

- [ ] **Step 1: Update the contract tests and write the failing tests**

In `tests/heli.test.mjs`: set `IDLE = { fwd: 0, yaw: 0, lift: 0, nitro: 0, side: 0 }` and add `side: 0` to every expected object in the existing `heliInput` test; add `side: 15, sideAccel: 20` to the `HELI` constants test (after `rest`, order irrelevant for `deepEqual`); add `u: 0` to the `heliStart` expectation. Then add:

```js
test('heliInput: Q slides left, E slides right, both cancel', () => {
  assert.equal(heliInput({ KeyQ: true }, NO_TOUCH).side, -1);
  assert.equal(heliInput({ KeyE: true }, NO_TOUCH).side, 1);
  assert.equal(heliInput({ KeyQ: true, KeyE: true }, NO_TOUCH).side, 0);
  assert.equal(heliInput({ KeyE: true }, NO_TOUCH).yaw, 0);
});

test('stepHeli: E slides right at up to HELI.side without turning the nose', () => {
  const s = run(at(50), { ...IDLE, side: 1 }, 2);
  close(s.u, HELI.side, 1e-9, 'top side speed');
  assert.equal(s.th, 0); assert.equal(s.v, 0);
  assert.ok(s.z > 10 && Math.abs(s.x) < 1e-9, `th = 0 faces +x, right is +z: ${s.x} ${s.z}`);
});

test('stepHeli: Q slides left, facing +z (th = PI/2) that is +x', () => {
  const s = run(at(50, Math.PI / 2), { ...IDLE, side: -1 }, 2);
  assert.ok(s.x > 10, String(s.x)); close(s.th, Math.PI / 2, 1e-12);
});

test('stepHeli: released, the slide brakes to a stop', () => {
  const s = run(run(at(50), { ...IDLE, side: 1 }, 2), IDLE, 6);
  assert.equal(s.u, 0);
});

test('stepHeli: strafing keeps the forward speed, the path is diagonal', () => {
  const s = run({ ...MOVING(HELI.top), u: 0 }, { ...IDLE, fwd: 1, side: 1 }, 1);
  close(s.v, HELI.top, 1e-9); assert.ok(s.u > 10 && s.x > 30 && s.z > 5, JSON.stringify(s));
});

test('stepHeli: a state without u (old callers) flies as before', () => {
  assert.equal(stepHeli(at(50), IDLE, 1 / 60, 0, 3).u, 0);
});

test('stepHeli: the machine rolls into the slide', () => {
  assert.ok(run(at(50), { ...IDLE, side: 1 }, 1).roll > 0.1);
  assert.ok(run(at(50), { ...IDLE, side: -1 }, 1).roll < -0.1);
});

test('heliLoad: sliding works the engine harder than hovering', () => {
  assert.ok(heliLoad(0, 0, { ...IDLE, side: 1 }) > heliLoad(0, 0, IDLE));
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/heli.test.mjs`
Expected: FAIL — `side` missing from `heliInput`, `u` undefined, constants mismatch.

- [ ] **Step 3: Implement in `heli.js`**

- `HELI`: add `side: 15, sideAccel: 20`.
- `heliInput`: add `side: axis(held(keys, ['KeyE']), held(keys, ['KeyQ']))`; update the comment on line 20 to mention Q / E.
- `heliStart`: add `u: 0`.
- New `function stepSide(u, input, dt, cfg)`: no input → `u * Math.max(0, 1 - cfg.drag * dt)`, 0 when `Math.abs(...) < cfg.rest`; else `approach(u, input.side * cfg.side, cfg.sideAccel * dt)`.
- `stepHeli`: `const u = stepSide(s.u ?? 0, input, dt, cfg)`; `x: s.x + (Math.cos(th) * v - Math.sin(th) * u) * dt`, `z: s.z + (Math.sin(th) * v + Math.cos(th) * u) * dt`; roll target `clamp(input.yaw + u / cfg.side, -1, 1) * cfg.rollMax`; return `u`.
- `heliLoad`: add `+ 0.1 * Math.abs(input.side ?? 0)`.

- [ ] **Step 4: Run all node tests**

Run: `node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add heli.js tests/heli.test.mjs
git commit -m "feat(heli): strafe with Q and E in the flight model (#762)"
```

---

### Task 2: Look-back camera helpers (`heli.js`)

**Files:**
- Modify: `heli.js` (after `heliChaseStep`, ~line 101)
- Test: `tests/heli.test.mjs`

**Interfaces:**
- Consumes: `chaseGoal` (private, `heli.js:89`), `heliChaseStep` state shape `{ ox, oy, oz, lx, ly, lz, base, speed, pos, look }`.
- Produces: `export const chaseHeading = (th, back) => number`; `export function heliChaseSnap(p, th, v, cfg = HELI) → { ox, oy, oz, lx, ly, lz, base, speed, pos, look }`.

- [ ] **Step 1: Write the failing tests**

```js
test('chaseHeading: B turns the chase heading by PI, otherwise unchanged', () => {
  assert.equal(chaseHeading(0.3, false), 0.3);
  close(chaseHeading(0.3, true), 0.3 + Math.PI, 1e-12);
});

test('heliChaseSnap: sits on the goal at once -- behind for th, in front for th + PI', () => {
  const p = { x: 100, y: 50, z: -20 };
  const behind = heliChaseSnap(p, 0, 0), ahead = heliChaseSnap(p, chaseHeading(0, true), 0);
  close(behind.pos.x, p.x - HELI.camDist, 1e-9); close(behind.pos.y, p.y + HELI.camH, 1e-9); close(behind.pos.z, p.z, 1e-9);
  close(ahead.pos.x, p.x + HELI.camDist, 1e-9); assert.ok(ahead.look.x < p.x, 'looks back past the machine');
  assert.equal(behind.base, p.y); assert.equal(behind.speed, 0);
});

test('heliChaseSnap: a stepped state continues from it without a jump', () => {
  const p = { x: 0, y: 50, z: 0 }, c = heliChaseSnap(p, 1, 0), n = heliChaseStep(c, p, 1, 0, 1 / 60);
  close(n.pos.x, c.pos.x, 1e-9); close(n.pos.z, c.pos.z, 1e-9);
});
```

Add `chaseHeading, heliChaseSnap` to the test file's import.

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/heli.test.mjs`
Expected: FAIL — `chaseHeading` / `heliChaseSnap` not exported.

- [ ] **Step 3: Implement** — `heliChaseSnap` builds `g = chaseGoal(th, Math.abs(v), cfg)`, sets the offsets to `g`, `base: p.y`, `speed: Math.abs(v)`, and fills `pos` / `look` exactly like `heliChaseStep` does. Comment: `// #762: B in flight -- the chase cam in front, looking back; snapped on the frame B changes`.

- [ ] **Step 4: Run all node tests**

Run: `node --test tests/*.test.mjs` — Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add heli.js tests/heli.test.mjs
git commit -m "feat(heli): chase camera helpers for looking back (#762)"
```

---

### Task 3: Wire strafe, look-back and the E guard into the game (`game.js`)

**Files:**
- Modify: `game.js:91` (import), `game.js:3772` (FLY), `game.js:5139` (take-off), `game.js:5190-5193` (contextAction), `game.js:5672-5677` (stepFly), `game.js:5765` (fly hook), `game.js:6174-6175` (flyCamera), `game.js:6194` (stepCamera call)
- Test: `tests/test_heli.py`

**Interfaces:**
- Consumes: Task 1 `u`, `side`; Task 2 `chaseHeading`, `heliChaseSnap`.
- Produces: `window.__mm.fly()` gains `u`.

- [ ] **Step 1: Write the failing Playwright tests** (helpers `open_hand`, `take_off`, `fly`, `fly_sim` already exist in the file)

```python
def test_q_and_e_slide_sideways_without_turning(server):
    """#762: E slides right, Q left; the nose (th) stays."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        s0 = take_off(page)
        right = fly_sim(page, 2, ["KeyE"])
        left = fly_sim(page, 4, ["KeyQ"])
        b.close()
    side = lambda s: -(s["x"] - s0["x"]) * math.sin(s0["th"]) + (s["z"] - s0["z"]) * math.cos(s0["th"])
    assert right["th"] == s0["th"] and left["th"] == s0["th"], (s0, right, left)
    assert side(right) > 10 and right["u"] > 10, right
    assert side(left) < side(right) - 10 and left["u"] < -10, left


def test_e_in_flight_does_not_open_a_context_action(server):
    """#762: E is strafe right in the air -- no timetable, no boarding, even over a stop."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        page.keyboard.press("KeyE")
        is_null = page.evaluate("() => window.__mm.contextAction() === null")
        b.close()
    assert is_null


def test_b_looks_back_in_flight(server):
    """#762: hold B -- the chase cam swings in front of the helicopter; release -- back behind."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        ahead = ("() => { const f = window.__mm.fly(); return (f.cam.x - f.x) * Math.cos(f.th) + (f.cam.z - f.z) * Math.sin(f.th); }")
        page.keyboard.down("KeyB")
        page.wait_for_function(f"() => ({ahead})() > 10", timeout=120000)
        page.keyboard.up("KeyB")
        page.wait_for_function(f"() => ({ahead})() < -10", timeout=120000)
        b.close()
```

The second test needs a new hook: add `window.__mm.contextAction = () => contextAction();` next to `window.__mm.fly` (`game.js:5765`) in Step 3.

- [ ] **Step 2: Commit and push, then run them and see them fail**

Run: `pytest tests/test_heli.py -k "slide or context_action or looks_back" -v` (foreground, generous timeout)
Expected: FAIL — `u` missing from the hook, camera stays behind.

- [ ] **Step 3: Implement in `game.js`**

- Import `chaseHeading, heliChaseSnap` from `./heli.js`.
- `FLY`: add `u: 0`. Take-off: `FLY.u = s.u`.
- `contextAction`: first line `if (FLY.on) return null;   // #762: E is strafe right in the air`.
- `stepFly`: pass `u: FLY.u`; after the step `FLY.u = s.u`; `P.vx = Math.cos(s.th) * s.v - Math.sin(s.th) * s.u; P.vz = Math.sin(s.th) * s.v + Math.cos(s.th) * s.u`.
- `window.__mm.fly`: add `u: FLY.u`; add the `window.__mm.contextAction` hook.
- `flyCamera(dt, s, snap)`: `const th = chaseHeading(P.th, s < 0)`; if `!FLY.cam` seed with `heliChaseFrom(camPos, P, th)`; else if `snap` use `heliChaseSnap(P, th, FLY.v)`; then `heliChaseStep(FLY.cam, P, th, FLY.v, dt)` as today.
- `stepCamera`: `else if (FLY.on) flyCamera(dt, s, snap);`.

- [ ] **Step 4: Run the heli browser tests and the node tests**

Run: `pytest tests/test_heli.py -v` and `node --test tests/*.test.mjs`
Expected: all PASS (existing heli tests included).

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_heli.py
git commit -m "feat(heli): fly sideways with Q / E and look back with B (#762)"
```

---

### Task 4: Key table, strings, help and changelog

**Files:**
- Modify: `controls.js:59-60` (heli entries), `strings.js` (en after line 488, de after line 1465), `index.html:630` (help row after `keyHeli`), `CHANGELOG.md` (`[Unreleased]` → `### Added`)
- Test: `tests/controls.test.mjs`

**Interfaces:**
- Produces: heli actions `strafe` (`KeyQ`, `KeyE`) and `lookBack` (`KeyB`); string key `keyHeliStrafe`.

- [ ] **Step 1: Write the failing test**

```js
test('actionFor_Heli_QEStrafe_BLooksBack (#762)', () => {
  assert.equal(actionFor('heli', 'KeyQ'), 'strafe');
  assert.equal(actionFor('heli', 'KeyE'), 'strafe');
  assert.equal(actionFor('heli', 'KeyB'), 'lookBack');
  for (const l of ['en', 'de']) assert.notEqual(translate(l, 'keyHeliStrafe'), 'keyHeliStrafe', l);
  assert.ok(!menuEntries('heli').some(e => ['strafe', 'lookBack'].includes(e.action)));
  assert.deepEqual(conflicts().filter(c => c.context === 'heli'), []);
});
```

The existing `barEntries_Heli_FlyClimbSinkLandAndAllKeys` test must stay green unchanged.

- [ ] **Step 2: Run and see it fail**

Run: `node --test tests/controls.test.mjs` — Expected: FAIL, `actionFor('heli', 'KeyQ')` is `null`.

- [ ] **Step 3: Implement**

- `controls.js` heli: add `entry('strafe', ['KeyQ', 'KeyE'], { hold: true, label: 'keyHeliStrafe' })` and `entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' })` before `...radio()`.
- `strings.js`: `keyHeliStrafe` with the exact en / de copy from Global Constraints.
- `index.html`, directly after the `keyHeli` row: `<kbd data-cmd="KeyQ">Q · E</kbd><span data-i18n="keyHeliStrafe">helicopter: fly sideways, the nose stays (hold)</span>`.
- `CHANGELOG.md` under `[Unreleased]` / `### Added`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<timestamp>` In the **helicopter**, <kbd>Q</kbd> and <kbd>E</kbd> slide **sideways** without turning the nose, and holding <kbd>B</kbd> **looks back**.``

- [ ] **Step 4: Run all tests**

Run: `node --test tests/*.test.mjs` and `pytest tests/test_controls.py tests/test_heli.py -v` (foreground)
Expected: all PASS; the help list shows the new row (helpfilter tests still green).

- [ ] **Step 5: Commit**

```bash
git add controls.js strings.js index.html CHANGELOG.md tests/controls.test.mjs
git commit -m "feat(heli): list Q · E and B in the heli keys and help (#762)"
```
