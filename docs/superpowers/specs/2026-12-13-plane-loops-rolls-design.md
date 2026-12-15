# Loops and rolls in the Super Cub and the Venom (#1939): design

> Revised 2026-12-15 after #1955 and the Q/E rudder decision (second revision the same day: a hold time separates turns from rolls). Changes against the 2026-12-13 draft: the keys are the
> flight-sim keys of #1955 (↓/S nose up, Space/Alt throttle), the roll is **no longer a Q key** (Q/E become the rudder,
> #2134, a separate issue) but a **←/→ (A/D) held at full bank for 0.6 s above a minimum speed**, and the Venom is a first-class target.

## Intent

Today neither aircraft can loop: the nose is clamped to ±20° (`PLANE.pitchMax` 0.35 rad, `plane.js:9`, clamp in
`stepAir`) and the bank to ±34° (`rollMax` 0.6, `plane.js:78`). The user wants **a loop and a roll as a fun arcade
feature**, not bound to certification, and at least the Venom must be able to do both. Like a real plane: with enough
speed a held nose-up carries the plane over the top, and a bank key held on at full bank rolls it right through; letting go
levels the wings again. Ordinary turns stay possible at every speed. Without the speed nothing new happens.

Playful, not a simulator: the same rule as the #1430 flight model.

## Goals

- **Loop:** at or above `vLoop`, holding nose-up (↓ / S, or the touch stick up; `input.pitch > 0`) until the nose
  reaches `pitchMax` starts a loop. From then on the loop is **committed**: the nose keeps coming round at `loopRate`
  whatever the keys do, and the plane comes out level, heading the way it went in.
- **Turn:** ←/→ (A/D, touch stick sideways) bank up to `rollMax` and turn exactly as today, at every speed.
- **Roll:** a bank key held at full bank (the bank at `rollMax`) for longer than `rollHoldS` (0.6 s), at or above
  `vRoll`, stops being clamped: the wings turn at `rollSpin` all the way round while the key stays held. Letting go (or
  dropping below `vRoll`) levels the wings by the **shortest way** with the usual `rollRate` settle: a roll is *not*
  committed. A turn that lets go earlier, or any bank below `vRoll`, never rolls.
- Below `vLoop` the pitch clamp stays as today; below `vRoll`, or when the key is held less than `rollHoldS` at full bank, the bank clamp stays as today.
- Hitting the ground mid-loop or mid-roll is a crash (back to the stand), like any other bad touchdown.
- The Venom (`jet.js`, `JET = { ...PLANE, … }`) gets both with its own speeds and a slower, bigger loop.

## Non-goals

- No Q (or any new) roll key; Q/E are the rudder in #2134. No change to `PLANE_BLOCKED`, `controls.js` or the help.
- No outside loop (bunt), no Immelmann/split-S, no inverted flight held at will.
- No new HUD element; one toast on loop entry is the only new feedback.
- No change to the chase camera's logic, nor to rendering.

## Anti-goals

- Normal flying must not change: below `vLoop` / `vRoll` every existing `plane.test.mjs` number stays the same.
- A loop must never leave the plane stuck vertical or inverted (that is why it is committed), and a released roll
  must never leave it inverted (shortest-way levelling).
- An ordinary turn at any speed must **not** turn into a roll (that is what the 0.6 s hold at full bank is for, see A1/A3).

## Approaches considered

1. **Unwrapped pitch, wrapped roll, Euler angles past their clamps (chosen).** Keep the state `{ th, pitch, roll }`.
   `pitch` runs from `pitchMax` up to `2π` during a loop and wraps to 0; `roll` is kept in `(-π, π]` every step; one optional
   state field `hold` (seconds the bank key has been held at full bank, `undefined` = 0) is written by `stepAir` only.
   The model group already uses `rotation.order = 'YZX'` (`planemesh.js:221`, `venommesh.js:300`), so a pitch past π/2
   draws the plane on its back and a roll past π/2 draws it banked past vertical without any render change. `planeStart`,
   `beamState`, `__mm.planePose` and `planeInput` keep their shape (`hold` appears only on air steps).
2. **Full 3-D attitude (quaternion).** Real aerobatics, but a rewrite of `stepAir`, the cameras and every test, and it
   breaks the "playful, self-levelling" rule. Rejected.
3. **Canned animation.** Speed, gravity and the stall would not apply, so "enough speed" would be a fake gate. Rejected.
4. **A separate roll key** (the first draft's Q). Rejected by the user 2026-12-15: Q/E are the rudder.

## Design

### Constants (`plane.js` `PLANE`)

| key | Cub | meaning |
|---|---|---|
| `vLoop` | 38 | m/s: the least speed at which a pull past `pitchMax` becomes a loop |
| `loopRate` | 1.0 | rad/s: how fast the nose comes round in a loop |
| `vRoll` | 24 | m/s: the least speed for a roll = `vFull`, full lift (the Cub cruises at 30, so rolls are reachable without a dive) |
| `rollHoldS` | 0.6 | s: how long a bank key must be held at full bank before the plane rolls through |
| `rollSpin` | 4 | rad/s: how fast the wings turn in a roll |

`JET` (`jet.js`) overrides `vLoop: 80, loopRate: 0.8` (a ~7 s, ~160 m loop) and `vRoll: 45` (its `vFull`).

Measured with the step formula (probe 2026-12-13, 60 Hz, `gravPath` 0.6): a Cub loop entered at 38 m/s takes 5.6 s,
tops out 54–66 m above the entry and the slowest point is 17.9 m/s at throttle 0, 26.2 at 0.6, 31.1 at 1 -- never
below `vStall` 16. Level at full throttle the Cub reaches 38 m/s about 4.6 s after leaving the 30 m/s cruise (top
speed `accel/drag` = 50 m/s), so a short dive or a straight run at full throttle both work. Jet at 80 m/s, throttle 0:
7.0 s, 160 m, slowest 51 m/s.

### Input (`planeInput`)

Unchanged: `{ throttle, bank, pitch }` with the #1955 mapping (Space / Alt throttle, ↓ S pitch +1, ↑ W pitch -1,
A D ← → bank). `input.bank` and `input.pitch` already carry everything both manoeuvres need.

### Step (`stepAir`)

Helpers (exported where the game or tests need them): `looping(s, cfg) = s.pitch > cfg.pitchMax`,
`rolling(s, cfg) = Math.abs(s.roll) > cfg.rollMax`, `wrap(a)` (exists at `plane.js:98`; move it above `stepAir`).

- **Loop entry:** not stalled, not rolling, `input.pitch > 0`, `s.v >= cfg.vLoop` and the pitch step reaches
  `pitchMax` → the pitch passes the clamp (`pitch = s.pitch + pitchRate·input.pitch·dt`, then `loopRate` takes over).
  Configs without `vLoop` never loop.
- **In a loop:** `pitch += loopRate·dt` whatever the input; the wings settle to level (bank input ignored); yaw 0;
  when `pitch >= 2π` subtract `2π` (plane level again, the usual settle to `trim` takes over).
- **Motion in a loop:** horizontal speed `v·cos(pitch)` along `th` (backwards over the top), `vy = v·sin(pitch)`
  (full lift: a loop is only entered well above `vFull`). Outside a loop `moved()` and `vy` stay as today.
- **Stall mid-loop** (`v < vStall`, which the default numbers never reach): the plane falls out -- pitch folded back
  into the normal band (`π/2 < pitch < 3π/2` → `th += π`, `pitch = π − pitch`; `pitch ≥ 3π/2` → `pitch − 2π`), capped at
  `pitchMax`, `roll` 0, then the normal stall handling.
- **Hold timer:** `hold = hold + dt` while the bank input is full (`|input.bank| >= 0.9`) and either the roll has reached
  the key's side of `rollMax` (`input.bank·roll >= 0.9·rollMax`) or the plane is already rolling; otherwise `hold = 0`
  (also on stall, in a loop, on the ground). The bank settles to `rollMax` with `rollRate` 2/s, so 0.9·`rollMax` is
  reached after ~1.15 s and the roll starts ~1.75 s after the key goes down; a shorter hold is a turn.
- **Roll:** not stalled, not looping, `hold >= rollHoldS`, `s.v >= cfg.vRoll`, `input.bank !== 0` →
  `roll = wrap(s.roll + sign(input.bank)·rollSpin·dt)` (no clamp, replaces the settle). Otherwise
  `roll = settle(wrap(s.roll), input.bank·rollMax, rollRate, dt)`: because the roll is wrapped first, a release at any
  angle levels by the shortest way, and a key held below `vRoll` pulls an over-banked plane back to ±`rollMax`.
- **While rolling** (`|roll| > rollMax`): yaw 0 (the `tan(roll)` turn would otherwise spin or reverse the heading);
  pitch input ignored, pitch settles to trim (no loop entry out of a roll).
- The speed formula (`gravPath·G·sin(pitch)`) is unchanged and applies through the loop. Lift is not reduced by the
  roll (arcade).

### Touchdown

`touchdown()` also returns `'crash'` when `s.pitch > cfg.pitchMax` (touching down inside a loop). A roll is already
covered by `|roll| > landRoll` (roll is wrapped, so inverted counts).

### Game wiring (`game.js`, `strings.js`)

- `stepPlaneMode` (`game.js:9186` next to the stall toast): toast `planeLoop` ("Looping!") on the step a loop starts
  (`looping(s, cfg) && !looping(prev, cfg)`). `looping` is exported from `plane.js` and added to the import (line 17).
- `strings.js`: `planeLoop` in `en` and `de`. No new key entry in `controls.js`, no help change.
- Render and cameras unchanged: `drawPlane` already sets YZX Euler angles; the cockpit view rolls with the group's matrix.

## Assumptions

- **A1** [high] A bank key held at full bank for more than `rollHoldS` 0.6 s, at or above `vRoll`, rolls through; a release levels the wings; the roll is not committed; normal turns work at every speed. Rejected: committed 360° roll (first draft), a speed gate alone (every fast turn would roll). User decisions 2026-12-15. Evidence `plane.js:78` (today's clamp = `rollMax`, the settle `rollRate`).
- **A2** [high] Loops stay committed with `S`/`↓` as the pull key (`input.pitch > 0`), as planned. Rejected: uncommitted loop (the plane would hang vertical or stall on the top). Evidence `plane.js:38` (#1955 mapping).
- **A3** [med] Cub `vRoll` = 24 m/s = `vFull`: below it the wings do not carry full lift, so a roll there would just fall (the plane sinks, `plane.js:88`); the hold time, not the speed, now separates turns from rolls. Rejected: 38 (an unneeded dive before a roll). Evidence `PLANE.vFull` `plane.js:9`, cruise 28–30 m/s (`BEAM.v`).
- **A4** [med] Jet `vRoll` = 45 m/s = its `vFull`, same reasoning as A3. Rejected: `vLoop` 80 (the jet should roll at the speeds it lands at, too). Evidence `jet.js:12`.
- **A5** [med] The hold timer is one optional state field `hold` (seconds), counted only while the bank key is at full bank (`|bank| >= 0.9`, roll at ≥ 0.9·`rollMax`), so the roll starts ~1.75 s after the key goes down. Rejected: a timer in `game.js` (breaks the pure-module tests), waiting for the settle to hit exactly `rollMax` (it only approaches it). Evidence `plane.js:78` (asymptotic `settle`).
- **A6** [med] Yaw is 0 while `|roll| > rollMax`, so the heading is unchanged through a roll. Rejected: the `tan(roll)` yaw (sign flips past π/2). Evidence `plane.js:79`.
- **A7** [high] No new key, no `controls.js` change, no help line; Q stays in `PLANE_BLOCKED` until #2134 repurposes it. Rejected: a Q roll (user decision). Evidence `plane.js:182` (`PLANE_BLOCKED`).
- **A8** [med] Touch: the stick's x input rolls like the bank keys (proportionally), the stick up loops like ↓. No touch UI change. Evidence `plane.js:42` (`touch.x`, `touch.y`).
- **A9** [med] Loop and `vLoop`/`loopRate` numbers are kept from the 2026-12-13 probe; the jet's `loopRate` 0.8. Rejected: re-measuring (not a bug).

## Consequences

- No surprise rolls: a normal turn, however long and at any speed, stays a turn only up to 0.6 s at full bank; a *very* long held turn (more than ~1.75 s on one key) does roll if the speed is at least `vRoll` (24 / 45 m/s). To fly a long circle the player taps or releases the key, or flies below `vRoll`. Accepted by the user decision.
- The Venom's speed range (up to 175 m/s) makes it the natural roller; both aircraft roll at their full-lift speed and above.
- `plane.test.mjs` 'the ceiling is ground + maxAgl' (v 45, pull held, 30 s) now flies loops at the ceiling; the `y <= maxAgl` assertion must still hold (the `maxAgl` clamp is applied after the loop's `vy`).
- `planeInput` and its tests are untouched; the `PLANE` constants test gains the four keys (a deliberate spec change).
- A roll released at ~180° sets the plane level via whichever side is shorter, which can look like a half snap-back; acceptable arcade behaviour.

## Acceptance criteria

- [ ] At ≥ 38 m/s a held ↓/S carries the Cub through a full loop (never stalls at the default numbers), out level on the entry heading; below 38 m/s the pull stays clamped at `pitchMax`.
- [ ] A bank key held at full bank for more than 0.6 s at ≥ 24 m/s rolls the Cub all the way round (→/D right, ←/A left); a shorter hold stays a turn (bank ≤ `rollMax`) at any speed; below 24 m/s it never rolls.
- [ ] Releasing the bank key mid-roll levels the wings again by the shortest way, with the heading unchanged within 0.3 rad.
- [ ] The Venom loops from 80 m/s (0.8 rad/s) and rolls from 45 m/s with the same keys and hold.
- [ ] Touching down inside a loop or inverted/banked past `landRoll` is a crash.
- [ ] "Looping!" toast on loop entry in en and de; no other UI change, no Q handling.
- [ ] All existing node tests stay green; the browser test flies a loop and a roll without console errors.

## Constraints

- `plane.js` stays pure (no three.js, no DOM).
- Existing behaviour below `vLoop` / `vRoll` is bit-identical.
- CHANGELOG entry in German with an `en:` line, timestamped Europe/Zurich.

## Left to the builder

- Exact wording of the toast (en/de) within the strings conventions.
- Whether the stall-fall-out fold lives in a small helper or inline in `stepAir`.
