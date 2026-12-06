# Tumbler start test: release the held glb only once the request is held (#1427)

Status: self-approved (headless enrich, no human in the loop).

## Why

`tests/test_tumbler_model.py::test_start_waits_for_the_tumbler_from_the_url_and_then_drives_the_real_model` (#561) times out at line 96 (`state === 'ready' && !startbtn.disabled`, 180 s). Reproduced headless on the first run: 234 s total, failed at the same wait (60 s boot + 180 s timeout).

## Measured cause (test race, not a game bug)

The test holds `**/assets/tumbler.glb` with a route handler that only appends the request to `held`. It waits for `gltfVehicle('tumbler').state === 'loading'`, then does `for r in held: r.continue_()`.

`loadVehicleModel` sets `state = 'loading'` synchronously (`game.js:3575`), then awaits two dynamic imports (`game.js:3580`) before it issues the glb request (`game.js:3582`). So `'loading'` is visible long before the request exists. Diagnostic run (own script, `?vehicle=tumbler`, same hold handler, polling after "release"):

- at the moment `state === 'loading'`: `len(held) == 0`, so the release loop continues nothing;
- 5 s later: `len(held) == 1`, state still `loading`, `#startbtn.disabled == true`; unchanged for 60 s (the request is held for good, nobody continues it).

The hatchback is not involved: its state stayed `idle` throughout (the start car is the tumbler, `carsel().id === 'tumbler'`; `renderModeButtons` blocks on the chosen car only, `game.js:6423`, `gltfvehicle.js:40`). The lead about the default hatchback (#1424) does not apply here. The nightly's slow GPU runner and the 12-shard load only widen the window between `loading` and the request; locally it fails every time under swiftshader. The r170 -> r187 bump is not involved. `tests/test_hatchback.py:70` already has the right pattern (`release` waits until a request is held).

## Goals

- The test releases the glb only after the request has been held, then passes.

## Non-goals

- No game change, no assertion change, no timeout change.
- No sweep of other tests that hold a glb (other held-route tests use `release` or wait differently; a sweep is a separate pass).

## Design

Before the `for r in held: r.continue_()` loop add a wait until `held` is non-empty (poll with `page.wait_for_timeout(50)`, bounded). The wait is a readiness condition the test never had. All assertions stay as they are.
