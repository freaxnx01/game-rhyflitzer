# Steam Loco Collision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The steam loco (#462) stops dead with a crash when its nose meets the parked car or a Postauto, and knocks street furniture over like the car does (#502).

**Architecture:** A pure lookahead `gapAhead` in `train.js` measures the free track ahead of the nose against a list of OBB boxes; `stepTrain` takes those boxes as an optional argument, caps the move to the gap and emits a `hit` event — the same pattern as the buffer-stop cap. `game.js` assembles the boxes (parked car + Postautos, height-filtered), reacts to `hit` (sound, smoke, toast) and runs `KNOCK.step()` with the loco as the knocking body.

**Tech Stack:** Vanilla ES modules, three.js, `node --test` for pure modules, pytest + Playwright for in-browser checks.

**Spec:** `docs/superpowers/specs/2026-12-07-steam-loco-collision-design.md`

## Global Constraints

- `train.js` stays pure: no imports, no three.js, no DOM.
- New constants go in a new `TRAIN_HIT = { step: 0.25, margin: 1 }` — do **not** edit `TRAIN_CFG` (#499 nitro edits that line).
- `stepTrain`'s existing call shape keeps working: the new `boxes` argument defaults to `[]`, existing tests stay green unchanged.
- No damage to the loco, no wreck of the parked car, no pushing; no collision with `OBB_GRID` statics or the walker; no auto-brake before obstacles.
- Strings in both languages: `trainHit` en `'Collision!'`, de `'Zusammenstoss!'` (Swiss `ss`).
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, player-facing, 1–3 bold keywords.
- Unit tests: `node --test tests/*.test.mjs`. Playwright tests run in the **foreground**; commit and push before running them.

## Review Focus

- Reversing into an obstacle: the nose is the rear end (`motion(st)`), so `gapAhead` must look backwards — tested in Task 1 (`gapAhead_Reversing_LooksBehind`) and Task 2 (Playwright reverses into the car).
- Standing nose-on and pressing on: no new `hit` event every frame (sound spam) — Task 1 `stepTrain_PressingIntoObstacle_OneHitOnly`.
- Driving away from a touching obstacle must work — Task 1 `stepTrain_TouchingObstacle_CanReverseAway`.
- A box beside the track (a car parked on the road next to the rail) must not stop the loco — Task 1 `gapAhead_BoxBesideTrack_Infinity`.
- A box at another height (car on a road bridge over the line) must not stop it — Task 2's `trainObstacles` height filter; covered by the last assertion of Task 2's Playwright test (`trainParkCar(..., 20)` → no `parked` box).

---

### Task 1: `gapAhead` and the `hit` event in `train.js`

**Files:**
- Modify: `train.js` (new `TRAIN_HIT` after `TRAIN_CFG` at line 7; new `gapAhead` after `advance`, ~line 148; `stepTrain` at lines 150-160)
- Test: `tests/train.test.mjs` (append)

**Interfaces:**
- Produces: `TRAIN_HIT = { step: 0.25, margin: 1 }`; `gapAhead(g, st, boxes, look, cfg = TRAIN_CFG, hit = TRAIN_HIT) → number` (metres ≥ 0, or `Infinity`); `stepTrain(st, input, g, dt, cfg = TRAIN_CFG, boxes = []) → { state, events }`, events may now contain `{ type: 'hit', speed }` (speed = |v| in m/s before the stop); state carries `blocked: boolean`.
- A box is `{ x, z, hw, hd, c, s }` (half length along heading `(c, s)`, half width across) — the shape `parkedBox` (`foot.js:104`) and `busCollider` (`postauto.js:363`) return.

- [ ] **Step 1: Write the failing tests** (append to `tests/train.test.mjs`, add `gapAhead, TRAIN_HIT` to the import)

```js
// #502: a box on the long straight. STRAIGHT runs (100,0) -> (200,0); the loco (length 18.6) stands with its centre at x=130.
const box = (x, z, hw = 2.2, hd = 0.9, th = 0) => ({ x, z, hw, hd, c: Math.cos(th), s: Math.sin(th) });
const onStraight = (g, x, v, dir = 1) => { const n = nearestOnGraph(g, x, 0); return { edge: n.edge, s: n.s, dir, v, choice: 0, atEnd: false }; };

test('gapAhead_BoxAhead_DistanceToNose', () => {
  const g = yGraph(), st = onStraight(g, 130, 5);
  const dir = poseAt(g, st).th === 0 ? 1 : -1;   // nose towards +x when th = 0
  const gap = gapAhead(g, st, [box(130 + dir * 30, 0)], 40);
  close(gap, 30 - 9.3 - 2.2, TRAIN_HIT.step + 1e-9, 'centre gap - half loco - half box');
});

test('gapAhead_NothingWithinLook_Infinity', () => {
  const g = yGraph(), st = onStraight(g, 130, 5);
  assert.equal(gapAhead(g, st, [box(190, 0)], 5), Infinity);
  assert.equal(gapAhead(g, st, [], 40), Infinity);
});

test('gapAhead_BoxBesideTrack_Infinity', () => {
  const g = yGraph(), st = onStraight(g, 130, 5);
  assert.equal(gapAhead(g, st, [box(150, 4), box(150, -4), box(110, 4)], 40), Infinity, '3 m wide loco, box edge 3.1 m off the centreline');
});

test('gapAhead_Reversing_LooksBehind', () => {
  const g = yGraph(), fwd = onStraight(g, 130, 5), back = { ...fwd, v: -2 };
  const th = poseAt(g, fwd).th, behindX = 130 - Math.cos(th) * 25;
  assert.equal(gapAhead(g, fwd, [box(behindX, 0)], 40), Infinity, 'forward: the box is behind');
  close(gapAhead(g, back, [box(behindX, 0)], 40), 25 - 9.3 - 2.2, TRAIN_HIT.step + 1e-9, 'reversing: the rear is the nose');
});

test('gapAhead_AlreadyTouching_Zero', () => {
  const g = yGraph(), st = onStraight(g, 130, 5), th = poseAt(g, st).th;
  assert.equal(gapAhead(g, st, [box(130 + Math.cos(th) * 10, 0)], 40), 0);
});

test('stepTrain_HitsObstacle_StopsWithOneHitEvent', () => {
  const g = yGraph(), th = poseAt(g, onStraight(g, 130, 10)).th, b = [box(130 + Math.cos(th) * 12, 0)];
  let st = onStraight(g, 130, 10), hits = [];
  for (let i = 0; i < 60; i++) { const r = stepTrain(st, { throttle: 1, brake: 0 }, g, 1 / 60, TRAIN_CFG, b); hits.push(...r.events.filter(e => e.type === 'hit')); st = r.state; }
  assert.equal(hits.length, 1);
  assert.ok(hits[0].speed > 9.9, `closing speed carried: ${hits[0].speed}`);
  assert.equal(st.v, 0);
  assert.equal(st.blocked, true);
  close(gapAhead(g, { ...st, v: 1 }, b, 5), 0, TRAIN_HIT.step + 1e-9, 'nose at the box');
});

test('stepTrain_PressingIntoObstacle_OneHitOnly', () => {
  const g = yGraph(), th = poseAt(g, onStraight(g, 130, 0)).th, b = [box(130 + Math.cos(th) * 10, 0)];
  let st = { ...onStraight(g, 130, 0), blocked: true }, n = 0;
  for (let i = 0; i < 120; i++) { const r = stepTrain(st, { throttle: 1, brake: 0 }, g, 1 / 60, TRAIN_CFG, b); n += r.events.filter(e => e.type === 'hit').length; st = r.state; }
  assert.equal(n, 0);
  assert.equal(st.v, 0);
});

test('stepTrain_TouchingObstacle_CanReverseAway', () => {
  const g = yGraph(), th = poseAt(g, onStraight(g, 130, 0)).th, b = [box(130 + Math.cos(th) * 10, 0)];
  let st = { ...onStraight(g, 130, 0), blocked: true };
  for (let i = 0; i < 240; i++) st = stepTrain(st, { throttle: 0, brake: 1 }, g, 1 / 60, TRAIN_CFG, b).state;
  assert.ok(st.v < 0, 'reversing');
  assert.equal(st.blocked, false);
});

test('stepTrain_NoBoxes_UnchangedBehaviour', () => {
  const g = yGraph(), st = onStraight(g, 130, 10);
  assert.deepEqual(stepTrain(st, { throttle: 1, brake: 0 }, g, 1 / 60), stepTrain(st, { throttle: 1, brake: 0 }, g, 1 / 60, TRAIN_CFG, []));
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/train.test.mjs`
Expected: FAIL — `gapAhead` / `TRAIN_HIT` not exported.

- [ ] **Step 3: Implement**

`TRAIN_HIT` and `gapAhead` in `train.js`. `gapAhead` walks `d = 0, hit.step, 2·hit.step … ≤ look`, `advance(g, st, d, cfg)` for each, `poseAt` of the result, nose = centre + `motion(st) · cfg.length/2 · (cos th, sin th)`, three points at offsets `-cfg.width/2, 0, +cfg.width/2` across (`(-sin th, cos th)`). A point is inside a box when its local `|lx| ≤ hw && |lz| ≤ hd` (`lx = dx·c + dz·s`, `lz = -dx·s + dz·c`). Return the previous sample's `d` on the first inside sample (0 if `d = 0` is inside); `Infinity` if none. If `advance` stops at a dead end before `look`, stop sampling there.

`stepTrain`: after the existing buffer-stop block computes `v` and before the `advance` call, when `v !== 0 && boxes.length`:

```js
const gap = gapAhead(g, { ...st, v }, boxes, Math.abs(v) * dt + hit.margin, cfg);
if (Math.abs(v) * dt >= gap) {
  if (!st.blocked) events.push({ type: 'hit', speed: Math.abs(v) });
  return { state: { ...advance(g, { ...st, v }, gap, cfg), v: 0, blocked: true, atEnd: st.atEnd }, events };
}
```

Every other return sets `blocked: false` when the loco moved (`v !== 0`), else keeps `st.blocked`.

- [ ] **Step 4: Run the full unit suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (existing train tests unchanged).

- [ ] **Step 5: Commit**

```bash
git add train.js tests/train.test.mjs
git commit -m "feat(train): stop the loco at obstacles on the track (#502)"
```

---

### Task 2: Wire collisions, knocks, sound and smoke into `game.js`

**Files:**
- Modify: `game.js` — `emitPuff` (`line 4771`), train block (`~line 4784`), knock hook (`line 2161`), `stepTrainMode` (`line 5277-5294`), test hooks (`line 5683-5689`)
- Modify: `strings.js` (en near line 287, de near line 1251)
- Modify: `CHANGELOG.md`
- Test: `tests/test_train.py` (append)

**Interfaces:**
- Consumes: `stepTrain(st, input, g, dt, cfg, boxes)` and the `{ type: 'hit', speed }` event from Task 1; `parkedBox` (`foot.js`), `POSTAUTO.colliders`, `BUS` (`bus.js`, imported at `game.js:147`), `impactStrength`, `SFX.crash(s)`, `LOCO`.
- Produces: `trainObstacles() → box[]`; `emitPuffAt(x, y, z)`; `TRAIN.hits` counter; test hooks `__mm.train().hits`, `__mm.trainObstacles()`, `__mm.trainParkCar(x, z, th, y?)`.

- [ ] **Step 1: Write the failing Playwright test** (append to `tests/test_train.py`)

```python
@needs_world
def test_the_loco_reversing_into_the_parked_car_stops_with_a_crash(server):
    """#502: drive off, park the car on the track where the loco stood, reverse into it."""
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        board(page)
        t0 = page.evaluate("() => window.__mm.train()")
        page.evaluate("() => window.__mm.trainSim(12, ['KeyW'])")
        page.evaluate("() => window.__mm.trainSim(25, ['KeyS'])")   # brake to rest
        page.evaluate("([x, z, th]) => window.__mm.trainParkCar(x, z, th)", [t0["x"], t0["z"], t0["th"]])
        assert len(page.evaluate("() => window.__mm.trainObstacles()")) >= 1
        t = page.evaluate("() => window.__mm.trainSim(60, ['KeyS'])")   # reverse into it
        assert t["hits"] == 1
        assert t["kmh"] == 0
        d = math.hypot(t["x"] - t0["x"], t["z"] - t0["z"])
        assert d > 9, f"stopped at the car, not through it: {d}"
        page.evaluate("([x, z, th]) => window.__mm.trainParkCar(x, z, th, 20)", [t0["x"], t0["z"], t0["th"]])
        assert not any(o.get("parked") for o in page.evaluate("() => window.__mm.trainObstacles()")), "a car 20 m up (a bridge) is not on the track"
        assert errors == []
        b.close()
```

- [ ] **Step 2: Run it to verify it fails**

Run: `python3 -m pytest tests/test_train.py -k parked_car -x` (foreground, timeout ≥ 600 s)
Expected: FAIL — `trainParkCar` is not a function.

- [ ] **Step 3: Implement in `game.js`**

- `emitPuffAt(x, y, z)`: the pool pick + `Object.assign` of `emitPuff`, with the position given; `emitPuff` calls it with its engine point.
- `trainObstacles()` next to `locoBox` (`~line 4784`): `parkedBox(TRAIN.car, CAR_SIZE)` when `TRAIN.car` and `Math.abs(TRAIN.car.y - TRAIN.y) < 2`, plus each `POSTAUTO.colliders` entry with `Math.abs(o.h - BUS.height - TRAIN.y) < 2`.
- `TRAIN` gets `hits: 0`.
- `stepTrainMode`: call `stepTrain(TRAIN.st, trainInput(keys), TRAIN.graph, dt, TRAIN_CFG, trainObstacles())`; in the events loop on `hit`: `TRAIN.hits++`, `const s = impactStrength(ev.speed); SFX.crash(s);` and when `s > 0`: `toast(tr('trainHit'), TOAST_S.event)` and `Math.ceil(6 * s)` × `emitPuffAt` at the nose (`P.x/P.z + sign(v before) · LOCO.length/2 · (cos P.th, sin P.th)`, `TRAIN.y + 2`). After `syncTrainP()`: `if (KNOCK) KNOCK.step();` (return value ignored — the loco does not slow down).
- Knock hook (`line 2161`): when `TRAIN.on`, fill `kcar` with `x/z = P.x/P.z, y = TRAIN.y, vx/vz = P.vx/P.vz, r = LOCO.width / 2, mass = 8, circles = 5 points at -0.4, -0.2, 0, 0.2, 0.4 × LOCO.length along (cos P.th, sin P.th)`; otherwise unchanged.
- Hooks: `__mm.train()` adds `hits: TRAIN.hits`; `__mm.trainObstacles = () => trainObstacles()`; `__mm.trainParkCar = (x, z, th, dy = 0) => { TRAIN.car = { ...TRAIN.car, x, z, th, y: TRAIN.y + dy }; }` (pose only, for tests).
- `strings.js`: `trainHit: 'Collision!'` (en, next to `trackEnd`), `trainHit: 'Zusammenstoss!'` (de, next to `trackEnd`).
- `CHANGELOG.md` under `[Unreleased]` → `### Added`, newest first, e.g. ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **steam loco** now **crashes** into the parked car and Postautos on its track and stops dead, and knocks **Robidogs** and benches flying.``

- [ ] **Step 4: Commit and push, then run the tests in the foreground**

```bash
git add game.js strings.js CHANGELOG.md tests/test_train.py
git commit -m "feat(train): crash, smoke and knocked props for the loco (#502)"
git push
node --test tests/*.test.mjs
python3 -m pytest tests/test_train.py -x
```

Expected: all PASS, page console empty (`errors == []`).

- [ ] **Step 5: Manual playtest** (stack gate: empty console, real browser)

Board at Bahnhof Sisseln, drive a few hundred metres, stop, put the car on the track behind with `__mm.trainParkCar(x, z, th)` in the console (pose from `__mm.train()` before driving off), reverse into it: crash sound, dark smoke, toast "Collision!" / "Zusammenstoss!", loco stands; W drives it away again. Drive over a Robidog or bench beside a level crossing: it flies, the loco keeps its speed.
