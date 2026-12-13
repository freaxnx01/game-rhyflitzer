# Get out with Z while the car still rolls (#1959) — design

## Intent

Getting out with **Z** is too strict today: `getOut()` (`game.js:5772`) refuses at
`Math.hypot(P.vx, P.vz) >= 0.5` m/s and shows `footStopFirst`. The maintainer decided
(2026-12-12): getting out works up to about **10 km/h (2.8 m/s)**; the empty car keeps its
velocity, **brakes to a stop by itself**, and then stays parked where it stopped.

## Goals

- Z below 2.8 m/s gets the player out; at or above, `footStopFirst` as today.
- The left car rolls on along its velocity, decelerates at a constant rate and stops within
  well under a metre; after that it is parked (no gravity, no roll-away on a slope).
- The walker is never hit, pushed or trapped by the rolling car.
- `FOOT.car` ends as the **final** resting pose, so get-in, the parked collider, the shadow
  and the car preview all use where the car actually stopped.

## Non-goals / anti-goals

- No full car physics for the empty car (no `stepCar`, no steering, no collision response,
  no crash sound). A rolling car that bounces off a wall would be a failure.
- The train exit (`game.js:5713`, `TRAIN.st.v >= 0.5`) and the plane are unchanged.
- Race (`R.walked`) and autopilot (`stopAuto('reset')`) handling stay exactly as today.

## Approaches considered

1. **Kinematic roll-out, stepped per frame (chosen).** A small pure state machine in `foot.js`
   advances the car along its velocity with constant deceleration; `stepOnFoot` calls it each
   frame and moves `FOOT.car` and the car mesh. The roll stops early if the next pose would
   touch a world collider or the walker. Cheap, deterministic, unit-testable.
2. **Precompute the rest pose at exit, only animate the mesh.** `FOOT.car` is the rest pose
   from frame 1. Simpler state, but the collider/shadow jump ahead of the mesh for ~0.5 s,
   and the walker could walk into the still-moving mesh.
3. **Keep running `stepCar` with no input and the handbrake held.** Most "physical", but
   `stepCar` writes `P` (which is the walker while on foot), owns the camera, crash, sound and
   race hooks — untangling it is far more code than the feature is worth.

## Design

### Pure helpers (`foot.js`)

- `ROLL_OUT = { maxExit: 2.8, decel: 6, sample: 0.1 }` — exit limit in m/s (10 km/h),
  deceleration in m/s² (stop distance at the limit `2.8² / 12 ≈ 0.65 m`, ≈ 0.47 s),
  path sample step in m.
- `canExitAt(speed, cfg = ROLL_OUT)` → `speed < cfg.maxExit`.
- `rollStart(car, vx, vz)` → `{ x, z, y, th, vx, vz }` (the car pose plus its velocity), or
  `null` if the speed is ~0 (< 0.05 m/s) — then nothing rolls and behaviour is today's.
- `rollStep(roll, dt, cfg = ROLL_OUT)` → the next roll: speed reduced by `decel·dt`, never
  below 0, position advanced by the mean speed of the step along the velocity direction; at
  speed 0 returns `{ ...roll, vx: 0, vz: 0, done: true }`. Heading `th` never changes.
- `rollPath(car, vx, vz, cfg = ROLL_OUT)` → poses every `cfg.sample` m from the start to the
  unobstructed rest pose (distance `v² / (2·decel)`), last one exactly at rest.
- `rollExitSpots(car, size, vx, vz, cfg = WALKER, roll = ROLL_OUT)` → `exitSpots(car, size)`
  filtered to the spots whose distance to the car's box at **every** pose of `rollPath` is at
  least `cfg.radius` (`carReach(spot.x, spot.z, parkedBox(pose, size)) >= cfg.radius`). The
  spot in the travel direction drops out by itself (front when rolling forward, behind when
  reversing); the order of the remaining spots is today's (left, right, behind, front).

### Wiring (`game.js`)

- `getOut()`: replace the `>= 0.5` test with `!canExitAt(Math.hypot(P.vx, P.vz))`. Use
  `rollExitSpots(car0, CAR_SIZE, P.vx, P.vz)` instead of `exitSpots(car0, CAR_SIZE)` (same
  `footFree` filter). Set `FOOT.roll = rollStart(car0, P.vx, P.vz)` before zeroing `P.vx/vz`.
  Everything else (stopAuto, `R.walked`, hint, toast) unchanged.
- `FOOT` gains `roll: null`; `endFoot()` and the `Object.assign` in `getOut()` reset it.
- `stepOnFoot(dt)` calls a new `stepRollOut(dt)` first (also during a lift ride it is skipped,
  like the walker). `stepRollOut`: if `FOOT.roll` is null return; `next = rollStep(...)`;
  `next.y = WV.groundAt(next.x, next.z, FOOT.car.y + 1)`; if the next pose's box would hit a
  car collider (`rollBlocked(next)`) or come within `WALKER.radius` of the walker
  (`carReach(P.x, P.z, parkedBox(next, CAR_SIZE)) < WALKER.radius`), stop here:
  `FOOT.roll = null`. Otherwise move: `FOOT.car = { ...FOOT.car, x, z, y }`, shift
  `car.position` by the same delta (keep `car.rotation` — the car keeps the pitch/roll it had
  at exit), and if `next.done`, `FOOT.roll = null`.
- `rollBlocked(pose)`: the same collider filter as `collide()` (`WV.collidersNear`,
  `POSTAUTO.colliders`, `off`, `bridge`, `low`, `buriedSolid`, open lift doors) tested with
  `colliderPush` against `capsuleCircles(pose.x, pose.z, pose.th, VEH_OFFSETS)` at
  `carRadius()` (`game.js:6629`), the shape the car already collides with. Read-only — it
  never moves `P` or pushes anything (unlike `spotBlocked`, `game.js:9672`, which borrows `P`).
- `getIn()` while `FOOT.roll` is set: ends the roll at the current pose (`FOOT.roll = null`)
  and gets in there; the car's velocity is zero as today.
- Slopes: the roll has no gravity term and once `FOOT.roll` is null nothing moves the car, so a
  car on a slope stays put — the "parking brake" is the absence of physics while on foot.

### i18n

No new strings. `footStopFirst` keeps its text (it now fires only above 10 km/h).

### Tests

- `tests/foot.test.mjs` (node, pure): `canExitAt` at 2.7 / 2.8 / 3; `rollStep` decelerates to
  exactly 0 and stops within `v²/(2a)` (± 1 cm) at 2.8 m/s and never moves backwards; heading
  constant; reverse roll moves backwards along velocity; `rollPath` ends at the rest pose;
  `rollExitSpots` drops the front spot rolling forward and the behind spot rolling backward,
  keeps all four at speed 0, and every kept spot is clear of every path pose.
- `tests/test_on_foot.py` (browser): at ~2 m/s Z gets out, the car moves forward a little
  (< 1 m) and then stands still for 2 s; `FOOT.car` equals the mesh position; walker is
  outside the car's box; Z next to it gets back in at the final pose. The existing test still
  refuses at ~10 m/s.

## Left to the builder

- Exact sampling of `rollBlocked` and whether to reuse `deepestHit` — any read-only check that
  uses the car's own collision shape is fine.
- Exposing `FOOT.roll` on `window.__mm.foot()` for the browser test (`roll: !!FOOT.roll`).
