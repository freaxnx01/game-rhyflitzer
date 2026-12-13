# Loops and rolls in the Super Cub (#1939): design

## Intent

Today the Super Cub cannot loop: the nose is clamped to ±20° (`PLANE.pitchMax` 0.35 rad, `plane.js:9`, clamp at
`plane.js:73`) and the bank to ±34° (`rollMax` 0.6, `plane.js:75`). The user wants **a loop and a roll as a fun arcade
feature**, not bound to certification (a real PA-18 is not approved for aerobatics). With enough speed, holding the
nose up carries the plane over the top; without enough speed nothing new happens and a long pull still ends in the
stall it ends in today.

Playful, not a simulator — the same rule as the #1430 flight model.

## Goals

- **Loop:** at or above `vLoop` (38 m/s, 137 km/h), holding nose-up (Space / touch stick up) until the nose reaches
  `pitchMax` starts a loop. From then on the loop is **committed**: the nose keeps coming round at `loopRate`
  (1.0 rad/s, ~6 s for the whole loop) whatever the keys do, and the plane comes out level, heading the way it went in.
- **Roll:** <kbd>Q</kbd> at or above `vRoll` (`vFull`, 24 m/s) starts a full 360° aileron roll in the direction of the
  held bank key (A left, D right), to the right with no bank key. Also committed: it spins at `rollSpin` (4 rad/s,
  ~1.6 s) until the wings are level again (a full 2π), then the existing self-levelling takes over. A held Q rolls again.
- Below `vLoop` the pitch clamp stays exactly as today; below `vRoll` Q does nothing.
- Hitting the ground mid-loop or mid-roll is a crash (back to the stand), like any other bad touchdown.
- The Venom jet (`jet.js`, `JET = { ...PLANE, … }`) inherits both, with its own entry speed and a slower loop.

## Non-goals

- No outside loop (bunt), no Immelmann/split-S as separate manoeuvres, no inverted flight held at will.
- No touch control for the roll in this issue (the loop works on touch through the existing stick).
- No new HUD element; one toast on loop entry is the only new feedback.
- No change to the chase camera's logic.

## Anti-goals

- Normal flying must not change: below `vLoop` and without Q, every existing `plane.test.mjs` number stays the same.
- A loop must never leave the plane stuck vertical or inverted (that is why both manoeuvres are committed).

## Approaches considered

1. **Unwrapped Euler angles, committed manoeuvres (chosen).** Keep the state `{ th, pitch, roll }` and let `pitch`
   run from `pitchMax` up to `2π` during a loop, `roll` from `±rollMax` to `±2π` during a roll; subtract `2π` when
   they get there, which leaves the plane level again. The model group already uses `rotation.order = 'YZX'`
   (`planemesh.js:221`, `venommesh.js:300`), so a pitch past π/2 draws the plane on its back and a roll past π draws
   it inverted without any render change. No new state field, so `planeStart`, `beamState` and `__mm.planePose` keep
   their shape.
2. **Full 3-D attitude (quaternion) with free pitch/roll.** Real aerobatics, inverted flight at will — but a rewrite of
   `stepAir`, the chase camera and every test, and it breaks the "playful, self-levelling" rule. Rejected.
3. **Canned animation** (a scripted path that ignores the flight model). Cheapest, but speed, gravity and the stall
   would not apply, so "enough speed" would be a fake gate. Rejected.

## Design

### Constants (`plane.js` `PLANE`)

| key | value | meaning |
|---|---|---|
| `vLoop` | 38 | m/s: the least speed at which a pull past `pitchMax` becomes a loop |
| `loopRate` | 1.0 | rad/s: how fast the nose comes round in a loop |
| `vRoll` | 24 | m/s: the least speed for a roll (= `vFull`, full lift) |
| `rollSpin` | 4 | rad/s: how fast a roll turns |

`JET` (`jet.js`) overrides `vLoop: 80, loopRate: 0.8` (a ~7 s, ~160 m loop) and `vRoll: 45` (its `vFull`).

Measured with the step formula (probe 2026-12-13, 60 Hz, `gravPath` 0.6): a Cub loop entered at 38 m/s takes 5.6 s,
tops out 54–66 m above the entry and the slowest point is 17.9 m/s at throttle 0, 26.2 at 0.6, 31.1 at 1 — never
below `vStall` 16. Level at full throttle the Cub reaches 38 m/s about 4.6 s after leaving the 30 m/s cruise, so a
short dive or a straight run at full throttle both work. Jet at 80 m/s, throttle 0: 7.0 s, 160 m, slowest 51 m/s.

### Input (`planeInput`)

A fourth field `roll`: `0`, or with <kbd>Q</kbd> held `-1` when the bank input is negative (A), else `+1`.
`KeyQ` leaves `PLANE_BLOCKED`. Touch passes no roll (`touch.r` is not read).

### Step (`stepAir`)

Helpers: `looping(s, cfg) = s.pitch > cfg.pitchMax`, `rolling(s, cfg) = Math.abs(s.roll) > cfg.rollMax`.

- **Loop entry:** not stalled, not rolling, `input.pitch > 0`, `s.v >= cfg.vLoop` and the clamped pitch reaches
  `pitchMax` → the pitch passes the clamp (`pitch = s.pitch + loopRate·dt`). Configs without `vLoop` never loop.
- **In a loop:** `pitch += loopRate·dt` whatever the input; `roll` settles to 0 (bank input ignored); yaw 0; when
  `pitch >= 2π` subtract `2π` — the plane is back in normal flight with the nose level, and the usual settle to
  `trim` takes over. (Between `2π − pitchMax` and `2π` the nose is a little down but the loop still counts.)
- **Motion in a loop:** horizontal speed `v·cos(pitch)` along `th` (backwards over the top), `vy = v·sin(pitch)`
  (full lift: a loop is only entered well above `vFull`). Outside a loop `moved()` and `vy` stay as they are today.
- **Stall mid-loop** (`v < vStall`, which the default numbers never reach): the plane falls out — `pitch` folded back
  into the normal band (`π/2 < pitch < 3π/2` → `th += π`, `pitch = π − pitch`; `pitch ≥ 3π/2` → `pitch − 2π`), then
  capped at `pitchMax` so it cannot resume the loop, `roll` 0, then the normal stall handling.
- **Roll entry:** not stalled, not looping, not already rolling, `input.roll !== 0`, `s.v >= cfg.vRoll`: the wings
  turn at `rollSpin` towards `input.roll` (`roll = s.roll + input.roll·rollSpin·dt`) instead of settling to the bank
  target. Letting go of Q before `|roll|` passes `rollMax` hands back to the normal settle; once past it, it is
  committed.
- **In a roll** (`|roll| > rollMax`): `roll += sign(roll)·rollSpin·dt`; yaw 0 (the `tan(roll)` turn would otherwise
  spin the heading); pitch input ignored, pitch settles to trim; when `|roll| >= 2π` subtract `sign(roll)·2π`.
- The speed formula (`gravPath·G·sin(pitch)`) is unchanged and applies through the loop, so the plane slows going up
  and gains coming down.

### Touchdown

`touchdown()` also returns `'crash'` when `s.pitch > cfg.pitchMax` (touching down inside a loop). A roll is already
covered by `|roll| > landRoll`.

### Game wiring (`game.js`)

- `stepPlaneMode`: toast `planeLoop` ("Looping!") on the step a loop starts (`!looping(prev) && looping(s)`).
  `looping` is exported from `plane.js`.
- `controls.js` plane context: `entry('planeRoll', ['KeyQ'], { label: 'keyPlaneRoll' })` — not core, so the key bar
  caps stay `W S, A D, Space, Shift, E, C, F1`.
- `strings.js`: `planeLoop` and `keyPlaneRoll` in `en` and `de`.
- Render and cameras unchanged: `drawPlane` already sets YZX Euler angles; the cockpit view rolls with the group's
  matrix; the chase views keep following `th`.

## Constraints

- `plane.js` stays pure (no three.js, no DOM).
- Existing behaviour below `vLoop` / without Q is bit-identical; the `PLANE` constants test (`tests/plane.test.mjs:15`)
  gains the four new keys — a deliberate spec change, not a test bent to pass.
- CHANGELOG entry in German with an `en:` line, timestamped Europe/Zurich.

## Left to the builder

- Exact wording of the toast and help label (en/de) within the strings conventions.
- Whether the stall-fall-out fold lives in a small helper or inline in `stepAir`.
