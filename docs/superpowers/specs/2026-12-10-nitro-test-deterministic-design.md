# Deterministic nitro check in `test_nitro_and_jump_menu` (#1705) — design

## Intent

`tests/test_smoke.py::test_nitro_and_jump_menu` failed once in CI (PR1646): the nitro run ended at 3.4
against 34 for gas, so `nitro > gas * 1.3` failed. A re-run went green. The test must stop failing at
random: fixed nitro state at the start of the measurement, and no live game state leaking into it.

Non-goals: no change to the nitro tank rules (`nitro.js`), the drive physics, or the jump-menu half of the
test. Anti-goal: loosening the `1.3` factor or retrying the test until it passes.

## What the code does today (measured 2026-12-10, hand layout, SwiftShader)

- The test reads the pose, then calls `window.__mm.sim(...)` twice in **two separate** `page.evaluate`
  calls (`tests/test_smoke.py:195-197`). Between them the live `requestAnimationFrame` loop runs with the
  car left at the gas run's end pose **and speed** (34 m/s), so on a fast runner the live game can drive it
  on: into a collider, a tip-over, a wreck (`WRECK_S`, `TIP_S`) or `P.dmg`. `sim` resets only
  `P.x/z/th/vx/vz/vy/y/splash` (`game.js:10134`), none of that other state. A wrecked or tipped car reads
  `NO_INPUT` in `stepCar` (`game.js:6600`), which would give exactly a crawl like 3.4.
- `sim` drives the **live** nitro tank (`nitroBoost` → `NITRO_S.tank`, `game.js:6605`, `6733`). The tank
  is full after `startRace` (`game.js:6815`), but a second nitro run on the same page started at 0.36 and
  reached 40.7 instead of 59.7 (probe). So the measurement depends on the tank state at call time.
- The Postauto fleet runs on the Europe/Zurich wall clock (`postautoClock`, `game.js:5169`); its bus
  colliders are frozen into `collide` during a `sim`. Probe at 07:30, 12:10 and 17:45: no bus near the
  160 m nitro path, gas 34.2, nitro 59.7 every time. Not the cause there, but a wall-clock input the test
  does not need.
- Root cause of the CI failure is **not reproduced** (SwiftShader here renders ~1 frame per several
  seconds, so the live loop barely runs between evaluates). The fix removes every nondeterministic input
  the measurement has, rather than one proven culprit.

## Approaches

1. **Test-only pinning (chosen).** One `page.evaluate` does pose read, tank reset, gas sim, tank reset,
   nitro sim — synchronous JS, so no live frame runs in between. Both runs start from the
   pose read in that same call. Pin `?patime=02:30` (no bus runs 00:37–04:59 per
   `data/timetable_hochrhein.json`). Assert preconditions (tank full, not wrecked) so a future failure says
   why. Cheap, no game code touched.
2. **A new `__mm.sim` option that snapshots/restores all car state.** More general, but a game-code change
   for a test problem, and it has to know every piece of car state (wreck, tip, levels, trailer...).
3. **Wait for a live condition** (drive with real keys until a speed is reached). Depends on frame rate,
   which is exactly what is unstable on the GPU/SwiftShader runners.

## Design

- `page.goto(f"{server}/index.html?patime=02:30")` in this test only.
- Replace lines 195-197 with one evaluate returning `{ gas, nitro, before }`:
  `setNitroLevel(1)` before each `sim` call (existing hook, `game.js:6581`), capture
  `nitroTank()` and `damage()` right before the nitro run, return both speeds plus the nitro run's end pose.
- Assertions: tank level 1 and not locked before the nitro run, not wrecked, then `nitro > gas * 1.3`
  with all values in the message.
- Fix the stale docstring ("unlimited" — the tank is limited since #657).

## Left to the builder

- Exact JS formatting inside the evaluate string; keep the file's one-line style.
