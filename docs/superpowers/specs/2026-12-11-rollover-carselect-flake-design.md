# Rollover car-select test flake (#1643) — design

## Intent

`tests/test_carselect.py::test_choose_car_after_a_rollover_shows_an_upright_car_with_all_its_wheels`
fails now and then (PR#1642, PR#1713, locally) with `phases: ['up']`, roll 0.0403, `off: 4`.
Make it deterministic without changing the game.

## Cause (reproduced 2026-12-11, headless swiftshader)

The test never waits for the start car's own model. It loads the Wobbler and builds it via the
debug hook `__mm.setVehicle` (`tests/test_carselect.py:531`), but `CHOICE.id` stays `hatchback`.
When `assets/hatchback.glb` arrives **after** that `setVehicle`, `vehicleLoaded('hatchback')`
(`game.js:7326`) sees the chosen car is not the built one and swaps the hatchback in
(`swapInVehicle`, or `PENDING_SWAP` applied by `resetCar` at Start). The hatchback has no `tip`
table, so `stepTip` never leaves `'up'` (`game.js:3860`).

Measured: holding the `hatchback.glb` request until after `setVehicle(wobbler)` and releasing it
before Start gives `vehicle()` = `{tip: false, gltf: 'hatchback'}` at tip time and exactly the CI
numbers — `phases ['up']`, roll `0.0403`. Waiting for the start car first gives
`{tip: true, gltf: 'wobbler'}` and `['up', 'falling', 'down']`. The plain test also failed once in
three local runs.

The issue comment's hypothesis (the live loop interleaving with `tipSim`) does not hold:
`tipSim` (`game.js:6512`) steps the car synchronously inside one `evaluate`, so no frame can run
between its steps.

## Goals / non-goals

- Goal: the test builds and tips the Wobbler every run.
- Goal: if the wrong vehicle is built again, the failure says so directly.
- Non-goal: any change to `game.js` — the swap is correct game behaviour for a real player whose
  chosen car's model arrives late.
- Non-goal: the same pattern in `tests/test_wobbler_model.py::load_wobbler` (see Consequences).

## Approaches

1. **Chosen — wait for the start car before building the Wobbler.** Call the existing
   `wait_for_the_start_car(page)` (`tests/test_carselect.py:54`, written for exactly this #830
   race) right after `open_page`. One line, the file's own idiom (used at lines 75, 136, 161, 271, 363).
2. Store `wobbler` as the choice (`open_page(..., stored='"wobbler"')`) so `CHOICE.id` matches.
   Truer to a player, but changes which path the test exercises (start screen, paint) — more surface.
3. Wait frames after Start and assert `tip.phase` left `'up'` (the issue comment's idea). Rejected:
   it does not address the swap and `tipSim` cannot be interleaved.

## Design

- `wait_for_the_start_car(page)` directly after `open_page(...)`, before the `loadVehicle('wobbler')` evaluate.
- Read `window.__mm.vehicle().gltf?.id` right before `tipSim` and assert it is `'wobbler'` as the
  first assertion, so a future swap fails with "built X, not the wobbler" instead of a tip-phase message.
- No CHANGELOG entry (players see no change), matching earlier flake fixes (#1745).
