# Nitro for the steam loco (#499) — design

## Intent

Test feedback: holding <kbd>N</kbd> gives nitro in the car, on foot and in the heli, but does nothing in the steam loco (#462).
The player expects the same key to work everywhere. Success: hold N in the loco and it pulls harder and runs faster than
on plain steam; let go and it settles back to its normal top speed without a jolt.

## Goals

- N held in the loco = stronger acceleration up to a higher top speed, like `topNitro`/`accelNitro` for the cars.
- N alone also drives (as in the car, where nitro implies gas — `game.js:6032`).
- Releasing N above the plain top speed coasts down to it; it never snaps down.
- The buffer-stop braking stays smooth at nitro speed.
- The key bar and the help row list N for the loco (en + de).

## Non-goals

- No nitro while reversing (S held at rest); `reverseMax` stays.
- No new visuals or sound (no flames, no hiss). More smoke and chuffs come for free: `chuffEmit` already scales with speed.
- No touch route — the loco has none for any key today (`hints.js:12`).

## Anti-goals

- A sudden speed drop when N is released, or when a buffer stop comes into the lookahead window.
- Touching the car's drive code.

## How it works today

- `train.js:96` `trainInput(keys)` → `{ throttle, brake }` from W/↑ and S/↓.
- `train.js:98` `speedStep(v, input, dt, cfg)`: brake/reverse, throttle up to `cfg.top` (22.2 m/s = 80 km/h, `accel` 1.0),
  otherwise coast. Throttle does `Math.min(cfg.top, …)`, so anything above `top` would be cut instantly.
- `train.js:119` `distToEnd` only looks `endBrakeDist + endGap` = 212 m ahead; `stepTrain` (`train.js:150`) caps v at
  `sqrt(2·brake·room)`. At 212 m that cap is ≈ 22.5 m/s, just above `top` — the window was sized for the current top speed.
- `game.js:5279` calls `stepTrain(TRAIN.st, trainInput(keys), …)`; `game.js:5256` `syncTrainP` forces `P.nitro = 0`.
- `controls.js:66` lists the train context's keys; `tests/controls.test.mjs:33` checks N is nitro in every other context.
- `strings.js:316` / `:1280` `keyTrain` is the help row text (`index.html:624`).

## Approaches

1. **Nitro in the pure physics (chosen).** `trainInput` reports `nitro` from KeyN; `speedStep` picks `topNitro`/`accelNitro`
   when it is set; `TRAIN_CFG` gets the two numbers. Testable with `node --test`, same shape as the heli (`heli.js:49`).
2. Scale `dt` or `cfg` in `game.js` while N is held. Rejected: hides physics in the glue, untestable, and the snap-down on
   release would still happen.
3. A separate "boost" state with a fuel bar. Rejected: the cars have no fuel for nitro either; out of scope.

## Design

- `TRAIN_CFG`: `topNitro: 30` (108 km/h, ×1.35 like the slower cars), `accelNitro: 2.0` (×2).
- `trainInput`: adds `nitro: keys.KeyN ? 1 : 0`; `throttle` is also 1 when N is held.
- `speedStep`, throttle branch with `v >= 0`:
  - target top = `nitro ? topNitro : top`, rate = `nitro ? accelNitro : accel`;
  - `v < top` → `min(top, v + rate·dt)`; `v > top` (N let go) → `max(top, v − coast·dt)`.
  Brake and coast branches unchanged; throttle while reversing still brakes first.
- `distToEnd`: the lookahead is `max(endBrakeDist, v²/(2·brake)) + endGap`, so a buffer stop is seen early enough to brake
  smoothly from any speed (30 m/s → 375 m). At current speeds nothing changes.
- `controls.js` train context: `entry('trainNitro', ['KeyN'], { hold: true, core: true, label: 'barNitro', cap: 'N' })`.
- `keyTrain` en/de: add "N nitro" / "N Nitro" after the steam key; the `<kbd>` in `index.html:624` gets `N`.
- CHANGELOG `[Unreleased]` entry.

## Left to the builder

- Exact placement of the new controls entry within the train array (after `trainBrake`).
- Wording polish of the changelog line.
