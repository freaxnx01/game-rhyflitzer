# Hold N to speed up the freight lift ride (#602) — design

## Intent

In the freight lift in the **Reservoir Hübel** a ride takes a fixed ~8 s (`LIFT_TIMES` in `lift.js`: close 1 + ride 6 per
ring step + open 1). Players already know <kbd>N</kbd> as "faster" (car nitro, `footNitro` on foot, `heliNitro`,
`controls.js:30,52,64`). Holding <kbd>N</kbd> during a ride should make the ride faster.

## Goals

- While <kbd>N</kbd> is held during a freight-lift ride, the ride's clock runs `LIFT_BOOST` (= 3) times faster.
- Releasing <kbd>N</kbd> returns to normal speed at once; the ride continues from where it is (no jump, no restart).
- Everything driven by the ride's clock follows: gate, floor indicator, midpoint level switch, the shaft walls' scroll.
- The hum stops when the ride ends instead of running on for its originally scheduled length.

## Non-goals

- The tower lift (`towerlift.js`, #411) — not asked for.
- A touch button: nitro has no touch route on phones (`hints.js:35`, `touch: false`).
- A help-text / hint entry; the changelog announces it.
- Pitch-shifting the hum while boosted.

## Anti-goals

- Changing the default ride time when N is not held.
- Making N start a ride or shorten the 1 s dwell before a ride (the ride must still start only by standing still / keypad).

## Approaches

1. **(chosen) A `boost` flag on `step()`'s input** — `lift.js`'s pure state machine scales `dt` by `LIFT_BOOST` while
   busy. Testable under `node --test`, one place, mid-ride changes work because the ride's clock (`t`) is what advances faster.
2. `setTimes()` to shrink `T.ride` while N is held — rejected: `rideT` is fixed at `begin()` (`lift.js:31`), so a
   mid-ride change would not take effect, and permanent times get mutated.
3. Pass a scaled `dt` from `game.js` only — rejected: puts ride logic in `game.js`, the idle dwell would also need guarding,
   and it is untestable in node.

## Design

- `lift.js`: `export const LIFT_BOOST = 3;` and `export const liftRate = (boost) => (boost ? LIFT_BOOST : 1);`.
  `step(dt, { ..., boost })`: in the busy branch `t += dt * liftRate(boost)`. The idle branch (door, dwell) ignores `boost`.
- `game.js` `stepLift`: reads `keys.KeyN` (same key on foot and in the car), passes `boost` to `LIFT_RIDE.step`, and scrolls
  the shaft with `shaftScrollDelta(dir, phase, dt * liftRate(boost))`.
- `game.js` SFX: `hum(dur)` remembers its oscillator/gain; new `humStop()` fades it over 0.2 s. `liftEvent` calls
  `SFX.humStop()` on `'done'`. The tower lift keeps calling `hum` only (its hum runs its length as before).
- `CHANGELOG.md`: one entry under `[Unreleased] / Added`.

## Left to the builder

- Exact fade time of `humStop` (≈0.2 s) and where the module-level hum handle sits in the SFX closure.
