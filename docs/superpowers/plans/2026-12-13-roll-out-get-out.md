# Get out while the car still rolls (#1959) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Z gets the player out below 10 km/h; the empty car rolls on, brakes to a stop by itself and stays parked there.

**Architecture:** Pure roll-out helpers in `foot.js` (exit limit, constant-deceleration step, path, exit spots clear of the path). `game.js` starts a roll in `getOut()`, advances it in `stepOnFoot()` through a read-only collider check, and keeps `FOOT.car` equal to the car's live (and finally resting) pose.

**Tech Stack:** Vanilla JS ES modules, `node --test` for pure tests, Playwright (pytest) for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-13-roll-out-get-out-design.md`

## Global Constraints

- Exit limit `ROLL_OUT.maxExit = 2.8` m/s (10 km/h); at or above it, `footStopFirst` as today.
- Deceleration `ROLL_OUT.decel = 6` m/s²; path sample `ROLL_OUT.sample = 0.1` m; a speed below `0.05` m/s does not roll.
- The heading `th` never changes during a roll; no gravity term; nothing moves the car once the roll ends.
- `R.walked`, `stopAuto('reset')`, the train exit (`game.js:5713`) and the plane stay unchanged.
- No new strings. Changelog entry in German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.
- Edit game code in `game.js`, never `index.html` (AGENT-NOTES).

## Review Focus

- Reversing at ~2 m/s: the car rolls backwards; the behind spot must drop out, not the front one (Task 1 test `rollExitSpots_Reversing_DropsTheBehindSpot`).
- A wall just ahead: the rolling car stops at the wall instead of passing through it or bouncing (Task 2, `rollBlocked` stop; browser test is out of scope for a wall — the pure path stop is covered by `rollStep` + game check).
- The walker steps into the car's path during the ~0.5 s roll: the car stops short, the walker is not pushed (Task 2 walker check).
- Z pressed again during the roll: gets in at the current pose, nothing keeps rolling (Task 2 `getIn`).
- R / J / time-up during the roll: `endFoot()` clears `FOOT.roll`, the reset car does not drift (Task 2).

---

### Task 1: Pure roll-out helpers

**Files:** `foot.js`, `tests/foot.test.mjs`

**Interfaces:**
- Consumes: `exitSpots(car, size, cfg)`, `parkedBox(car, size)`, `carReach(x, z, box)`, `WALKER` (all in `foot.js`).
- Produces:
  - `export const ROLL_OUT = { maxExit: 2.8, decel: 6, sample: 0.1 }`
  - `canExitAt(speed: number, cfg = ROLL_OUT): boolean` — `speed < cfg.maxExit`
  - `rollStart(car: {x,z,y,th}, vx: number, vz: number): {x,z,y,th,vx,vz} | null` — `null` when `hypot(vx,vz) < 0.05`
  - `rollStep(roll, dt: number, cfg = ROLL_OUT): {x,z,y,th,vx,vz,done?: true}` — speed `max(0, v - decel·dt)`, position advanced by `(v0+v1)/2·dt` along the unit velocity; at speed 0 `vx = vz = 0` and `done: true`
  - `rollPath(car, vx, vz, cfg = ROLL_OUT): Array<{x,z,y,th}>` — start pose, then every `cfg.sample` m along the velocity, last pose exactly at `v²/(2·decel)`; `[car]` when the speed is < 0.05
  - `rollExitSpots(car, size, vx, vz, cfg = WALKER, roll = ROLL_OUT): Array<{x,z}>` — `exitSpots(car, size, cfg)` in today's order, kept only if `carReach(s.x, s.z, parkedBox(p, size)) >= cfg.radius` for every `p` of `rollPath`

- [ ] **Step 1: Write the failing tests** (append to `tests/foot.test.mjs`, add the five names to the import)

```js
const SIZE = { l: 4, w: 2, h: 1.5 };
const CAR = { x: 0, z: 0, y: 0, th: 0 };
const rollAll = (r, dt = 1 / 60) => { let n = 0; while (!r.done && n++ < 600) r = rollStep(r, dt); return r; };

test('canExitAt_BelowTenKmh_Only', () => {
  assert.equal(canExitAt(2.7), true);
  assert.equal(canExitAt(2.8), false);
  assert.equal(canExitAt(3), false);
  assert.equal(ROLL_OUT.maxExit, 2.8);
  assert.equal(ROLL_OUT.decel, 6);
});

test('rollStart_StandingCar_DoesNotRoll', () => {
  assert.equal(rollStart(CAR, 0.01, 0.02), null);
  assert.deepEqual(rollStart(CAR, 1, 0), { ...CAR, vx: 1, vz: 0 });
});

test('rollStep_AtTheLimit_StopsAtTheBrakingDistance', () => {
  const end = rollAll(rollStart(CAR, 2.8, 0));
  close(end.x, 2.8 * 2.8 / (2 * 6), 0.01, 'v²/2a');
  close(end.z, 0, 1e-9); assert.equal(end.th, 0); assert.equal(end.vx, 0); assert.equal(end.vz, 0);
});

test('rollStep_NeverMovesBackwards_AndKeepsTheHeading', () => {
  let r = rollStart({ ...CAR, th: 1 }, 2, 1), last = r.x;
  while (!r.done) { r = rollStep(r, 1 / 30); assert.ok(r.x >= last - 1e-12); last = r.x; assert.equal(r.th, 1); }
});

test('rollStep_Reversing_RollsBackAlongTheVelocity', () => {
  const end = rollAll(rollStart(CAR, -2, 0));
  close(end.x, -4 / 12, 0.01);
});

test('rollPath_EndsAtTheRestPose', () => {
  const path = rollPath(CAR, 2.8, 0);
  assert.deepEqual(path[0], CAR);
  close(path.at(-1).x, 2.8 * 2.8 / 12, 1e-9);
  for (let i = 1; i < path.length; i++) assert.ok(path[i].x - path[i - 1].x <= ROLL_OUT.sample + 1e-9);
  assert.deepEqual(rollPath(CAR, 0, 0), [CAR]);
});

test('rollExitSpots_RollingForward_DropsTheFrontSpot', () => {
  const [left, right, behind] = exitSpots(CAR, SIZE), spots = rollExitSpots(CAR, SIZE, 2.8, 0);
  assert.deepEqual(spots, [left, right, behind]);
});

test('rollExitSpots_Reversing_DropsTheBehindSpot', () => {
  const [left, right, , front] = exitSpots(CAR, SIZE);
  assert.deepEqual(rollExitSpots(CAR, SIZE, -2.8, 0), [left, right, front]);
});

test('rollExitSpots_Standing_KeepsAllFour', () => {
  assert.deepEqual(rollExitSpots(CAR, SIZE, 0, 0), exitSpots(CAR, SIZE));
});

test('rollExitSpots_EveryKeptSpot_IsClearOfThePath', () => {
  for (const [vx, vz] of [[2.7, 0], [0, 2.7], [-1.9, 1.9], [1, -2]]) {
    for (const s of rollExitSpots({ ...CAR, th: 0.7 }, SIZE, vx, vz))
      for (const p of rollPath({ ...CAR, th: 0.7 }, vx, vz)) assert.ok(carReach(s.x, s.z, parkedBox(p, SIZE)) >= WALKER.radius);
  }
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/foot.test.mjs`
Expected: FAIL — `canExitAt` (etc.) is not exported by `../foot.js`.

- [ ] **Step 3: Implement the six exports in `foot.js`** (below `carReach`, with a `// #1959` comment line). Constant-deceleration step as in the Interfaces block; `rollPath` samples `0, sample, 2·sample, …` then appends the exact rest pose if the last sample is short of it.

- [ ] **Step 4: Run the pure suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass (no other test changes).

- [ ] **Step 5: Commit**

```bash
git add foot.js tests/foot.test.mjs
git commit -m "feat(foot): pure roll-out helpers for getting out of a rolling car (#1959)"
```

### Task 2: Wire the roll-out into getting out, walking and getting in

**Files:** `game.js`, `tests/test_on_foot.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1's `ROLL_OUT`, `canExitAt`, `rollStart`, `rollStep`, `rollExitSpots`; existing `parkedBox`, `carReach`, `capsuleCircles`, `VEH_OFFSETS`, `carRadius()`, `colliderPush`, `buriedSolid`, `caveInside`, `LIFT_RIDE`, `POSTAUTO.colliders`, `WV`.
- Produces: `FOOT.roll` (`null` or a roll object), `stepRollOut(dt)`, `rollBlocked(pose): boolean`; `window.__mm.foot()` gains `roll: !!FOOT.roll`.

- [ ] **Step 1: Write the failing browser test** (new test in `tests/test_on_foot.py`, reusing its `open_hand`, `press_z`, `foot`, `foot_sim`, `ROAD` helpers; the existing `test_z_gets_out_and_back_in_next_to_the_car` stays unchanged and still refuses at ~10 m/s)

```python
def test_z_at_walking_pace_gets_out_and_the_car_rolls_to_a_stop(server):   # #1959
    with sync_playwright() as p:
        b, page, errors = open_hand(p, server)
        x, z = ROAD
        page.evaluate(f"() => window.__mm.sim({x}, {z}, 0, 2.2, 0.02, [])")   # rolling at ~8 km/h
        press_z(page)
        out = foot(page)
        settled = foot_sim(page, 2, [])          # the empty car brakes to a stop
        still = foot_sim(page, 2, [])            # ... and stays put
        press_z(page)                            # the walker stands right where it got out
        back = foot(page)
        b.close()
    assert errors == []
    assert out["on"] is True, out
    assert settled["roll"] is False, settled
    moved = settled["car"]["x"] - x
    assert 0.05 < moved < 1.0, settled                                          # rolled on a little, forwards
    assert abs(still["car"]["x"] - settled["car"]["x"]) < 1e-6 and abs(still["car"]["z"] - settled["car"]["z"]) < 1e-6, still
    assert abs(settled["carMesh"]["x"] - settled["car"]["x"]) < 0.01, settled   # FOOT.car is the mesh's pose
    assert abs(settled["x"] - out["x"]) < 0.01 and abs(settled["z"] - out["z"]) < 0.01, (out, settled)   # the walker was not pushed
    assert back["on"] is False and abs(back["x"] - settled["car"]["x"]) < 0.01, back   # in again at the final pose
```

`__mm.sim` sets the speed to 2.2 m/s and coasts 0.02 s, so the car is below the 2.8 m/s limit and clearly rolling; `moved > 0.05` is the proof it was still rolling at Z.

- [ ] **Step 2: Run and see it fail**

Run: `python3 -m pytest tests/test_on_foot.py -k rolls_to_a_stop -x`
Expected: FAIL — `out["on"]` is False (Z refused with `footStopFirst`).

- [ ] **Step 3: Implement in `game.js`**
  - Import `ROLL_OUT, canExitAt, rollStart, rollStep, rollExitSpots` from `./foot.js` (line 107).
  - `FOOT` (line ~5510) gains `roll: null`; `getOut()`'s `Object.assign` sets `roll` and `endFoot()` sets `FOOT.roll = null`.
  - `getOut()`: `if (!canExitAt(Math.hypot(P.vx, P.vz))) { toast(tr('footStopFirst')); return; }`; spots from `rollExitSpots(car0, CAR_SIZE, P.vx, P.vz)` with the same `footFree` filter; `roll: rollStart(car0, P.vx, P.vz)` captured **before** `P.vx = P.vz = 0`.
  - `rollBlocked(pose)`: read-only — the collider filter of `collide()` (`game.js:6597`: `off`, `bridge`/`y0`, `low`, `buriedSolid`, open lift door, `caveInside`/`secret`, forest corridors) over `WV.collidersNear(pose.x, pose.z, reach + 2)` and `POSTAUTO.colliders`, true if any `colliderPush(o, c.x, c.z, carRadius())` hits for a circle `c` of `capsuleCircles(pose.x, pose.z, pose.th, VEH_OFFSETS)`. It must not touch `P`, sound or damage.
  - `stepRollOut(dt)`: no-op without `FOOT.roll`; `next = rollStep(FOOT.roll, dt)`; `next.y = WV.groundAt(next.x, next.z, FOOT.car.y + 1)`; stop (`FOOT.roll = null`, car stays) if `rollBlocked(next)` or `carReach(P.x, P.z, parkedBox(next, CAR_SIZE)) < WALKER.radius`; else shift `car.position` by `(next.x - FOOT.car.x, next.y - FOOT.car.y, next.z - FOOT.car.z)` (rotation untouched), `FOOT.car = { ...FOOT.car, x: next.x, y: next.y, z: next.z }`, `FOOT.roll = next.done ? null : next`.
  - `stepOnFoot(dt)`: call `stepRollOut(dt)` right after the `LIFT_RIDE.busy` early return.
  - `getIn()`: `FOOT.roll = null` before reading `FOOT.car` (gets in at the current pose).
  - `window.__mm.foot` (line ~6195): add `roll: !!FOOT.roll`.

- [ ] **Step 4: Run the browser tests for the walker**

Run: `python3 -m pytest tests/test_on_foot.py -x`
Expected: all pass, including the unchanged `test_z_gets_out_and_back_in_next_to_the_car` (~10 m/s still refused).

- [ ] **Step 5: Run the pure suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass.

- [ ] **Step 6: Changelog** — under `## [Unreleased]` → `### Changed` (create the heading if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` <kbd>Z</kbd> lässt Dich jetzt schon bei **langsamer Fahrt** bis etwa 10 km/h aussteigen: das leere Auto **rollt aus** und bleibt stehen.
  - en: <kbd>Z</kbd> now lets you get out while **driving slowly**, up to about 10 km/h: the empty car **rolls to a stop** and stays there.
```

- [ ] **Step 7: Commit**

```bash
git add game.js tests/test_on_foot.py CHANGELOG.md
git commit -m "feat(foot): get out with Z below 10 km/h, the car rolls to a stop (#1959)"
```

### Task 3: In-browser playtest

**Files:** none (verification only)

- [ ] **Step 1:** Serve (`python3 -m http.server 8000`), drive at ~5 km/h on a flat road, press Z: you stand beside the car, it rolls < 1 m and stops; console empty.
- [ ] **Step 2:** Same on a slope (e.g. a ramp road): after stopping the car stays put for 10 s.
- [ ] **Step 3:** Reverse at ~5 km/h, press Z: you are not placed behind the car; it rolls backwards and stops.
- [ ] **Step 4:** At ~20 km/h Z shows "Zuerst anhalten" / "Stop the car first".
- [ ] **Step 5:** Walk to the stopped car, Z: back in at its final position.
