# Video studio: flight and train steps — design

Issue: #2080 · Date: 2026-12-14 · Depends on: #2074 (`studio.js`, the script player; spec `2026-12-14-video-studio-script-player-design.md`, PR #2091)

## Intent

A scene can show every aircraft and the train. Script steps fly the Super Cub, the Venom J-1648 and the helicopter,
and ride the steam loco, by themselves. The user only describes the scene. Claude writes the JSON.

## Approach

Each craft already has one input seam and a pure physics step. A step does **not** move the craft. It injects
the same inputs a player would press, so the real flight model, the camera and the sound all run unchanged:

| craft | seam in `game.js` today | the studio injects |
|---|---|---|
| Cub / Venom | `stepPlaneMode`: `planeInput(keys, touch)` → `stepPlane` | `{throttle, bank, pitch}` |
| helicopter | `stepFly`: `heliInput(keys, touch)` → `stepHeli` | `{fwd, yaw, lift, side, nitro}` |
| train | `stepTrainMode`: `trainInput(keys)` → `stepTrain` | `{throttle, brake, nitro}` |

The controllers are pure and live in a new `studiofly.js` (no DOM, no three.js, imports only `plane.js`, `heli.js`,
`train.js`, `jet.js`). They are tested **closed-loop in node** against the real `stepPlane`, `stepHeli` and
`stepTrain`, so the flight quality is measured without a browser. `studio.js` (from #2074) gains step types and the
contexts `plane`, `heli`, `train`. It keeps the `STEPS` table shape that #2074 left as the hook for this.

## New step types

All new fields follow #2074's rule: any unknown field is an error. `to` is a place name, looked up exactly in the
jump list like #2074's `driveTo`. `x`,`z` (±20000) may replace `to`. `via` is optional.

| type | fields | context in → out | done when | default timeout |
|---|---|---|---|---|
| `board` | `craft`: `cub` `venom` `heli` `train` | `cub`/`venom`/`train`: on foot → `plane`/`plane`/`train`. `heli`: car → `heli` | the craft mode is on | 40 s |
| `flyTo` | `to` or `x`,`z`; `agl` 30–600 (default 150); optional `r` 20–300 (default 60); optional `via`: up to 8 `{x,z,agl?}` waypoints flown first | `plane` → `plane` | horizontal distance ≤ `r` to the last point | 300 s |
| `land` | – | `plane` → `plane` on ground; `heli` → `heli` on ground | plane: touchdown on the strip, speed < 0.5 m/s (`PLANE.last` is `'soft'`). Heli: on the ground at the spot (no `land()` here, see below) | 120 s |
| `heliTo` | `to` or `x`,`z`; `agl` 3–400 (default 60); optional `r` 3–100 (default 8); optional `via` | `heli` → `heli` | within `r` horizontally, height within 2 m, speed < 1 m/s (it ends in a hover) | 180 s |
| `rideTo` | `to` (station name) or `x`,`z`; optional `choices`: up to 16 values −1/0/1 for the switches in order | `train` → `train` | the loco has stopped within 15 m of the target along the rails | 400 s |

Existing #2074 steps gain contexts:

- `wait`: also in `plane` (throttle held, plane keeps flying straight and level), `heli` (hover) and `train` (brake held).
- `lookAround`: also in `heli` (turn on the spot with `yaw`, same sine-eased profile).
- `camera`: also in `plane` (views from `PLANE_VIEWS`: chase near cockpit drone side), `train` (`TRAIN_VIEWS`: chase cab
  near high drone). The heli has no view table, so `camera` is rejected in `heli`. The parser takes the lists from its
  `ctx` like it does for the car views.
- `exit`: also in `train` (→ on foot, `leaveTrain`, brake held first) and in `plane` after `land` (→ car, `leavePlane`).
  `heli` after `land` → car (the existing `land()` ends in `resetCar`).
- `record`: any context, as before.

`start` stays step 0 only. A scene that flies starts on foot or in the car at the airfield, then boards.

## Controllers (`studiofly.js`)

Pure functions of the craft state, the target and a small memory object. They return the input and the new memory.

- **`planeSteer(st, wp, cfg, mem)`** → `{input, mem}`. On the ground: throttle full, bank holds the runway heading,
  pitch up from `vRotate + 2`. In the air:
  - Heading: bank = clamp(1.5 × heading error, ±0.5). Only half of the full bank, so turns are gentle (roll ≤ 0.3 rad
    on the Cub). Turn direction is always the shorter way.
  - Height: wanted climb rate = clamp(0.15 × (agl target − agl), −4, +6 m/s). Pitch input follows the error in climb
    rate. A steady climb after take-off, no porpoising.
  - Speed: cruise = 1.25 × `cfg.vFull` (Cub 30 m/s, Venom 56 m/s). Throttle +1 below cruise, −1 above cruise + 4, else 0 (holds).
  - Stall guard: below `vStall + 3` it stops climbing (pitch ≤ 0) and adds throttle.
  - `land` mode: lines up on the strip (`RUNWAY`, `runwayFrame`) from 600 m out at 60 m height, descends on a 4° path,
    throttle to 0 at 15 m height, flare (pitch up) at 3 m, brakes (`throttle −1`) on the ground.
- **`heliSteer(st, wp, cfg, mem)`**: yaw towards the target (rate-limited to 0.6 of full), `fwd` proportional to the
  distance (full beyond 80 m, easing to 0 at `r`), `lift` proportional to the height error (dead band 0.3 m). It
  slows down early enough that the drag brake (`HELI.drag`) stops it on the target. Hover = all inputs 0.
- **`trainDrive(st, g, target, cfg)`**: `throttle` while the braking distance (`v² / (2 · brake)` + 10 m margin) is
  less than the rail distance to the target, `brake` after that, `nitro` never. Rail distance comes from the graph.
  `trainPlan(g, st, target, choices)` is a **dry run** with `stepTrain` that checks before the scene starts that the
  target is reached (see Preflight).

## Preflight

`rideTo` can only be checked against the track graph, so the checks that need the world run in game.js before
playback starts, next to `resolvePlaces`, and refuse the scene with a message that names the step:

- the target is within 60 m of the rails (`nearestOnGraph`),
- `trainPlan` reaches it with the given `choices` within the timeout (it also answers "going backwards"),
- `board train` needs the loco: it is a single loco (`TRAIN.mesh`), so only one `train` context per scene is allowed.
  A second `board train` while it is not at its start is fine, the loco stays where it stopped.

## Player behaviour

- **Seams** (`game.js`): `stepPlaneMode` uses `studioPlaneInput() || planeInput(keys, touch)`. `stepFly` uses
  `studioHeliInput() || heliInput(keys, touch)`. `stepTrainMode` uses `studioTrainInput() || trainInput(keys)`. Each
  returns null unless a scene plays and the step wants that craft. The `bank` override of `boundsTurn` stays on top,
  so a plane at the world edge still turns home.
- **Boarding** (`board` action): on foot the walker first walks to the craft (the stand `PLANE_STAND`, the Venom
  `FLYERS.venom.board`, the loco pose), like `enter` walks to the parked car. Then `boardPlane('cub'|'venom')` or
  `boardTrain()` is called once within reach. For `heli`, `takeOff()` is called in the car, and the existing take-off
  assist (`heliStart` `assist`) lifts it to 120 m. The step is done when `PLANE.on`, `FLY.on` or `TRAIN.on` is true.
- **Cameras**: nothing changes. C and B stay `'pass'` in `studioKeyAction`, so they cycle the craft's views and look
  back as for a player. The `camera` step goes through `studioCamera(view)`, which learns the plane and train tables.
- **Smoothness**: no teleport after `start`. `flyTo` and `heliTo` are always continuous flights. A `via` list is
  flown as a chain, and a waypoint counts as reached at `r`, then the next is the target at once (no stop).
- **Failure**: the plane crashes → `planeCrash()` returns it to its stand and sets `PLANE.last = 'crash'`; the step
  ends the scene with `error: flyTo crashed`. A stall for more than 3 s: `error: flyTo stalled`. A heli that does not
  get closer by 5 m in 20 s: `error: heliTo stuck`. A train that is `blocked` or at `atEnd` away from its target:
  `error: rideTo blocked`. Timeouts as in #2074. Every end path is #2074's: stop the recording the studio started,
  restore the HUD, hide the stop button. The craft is left flying with the keyboard in charge again (nothing
  tries to park it), so an abort mid-flight is safe for the player.
- **Refused to start** (#2074's refusals stay): the existing refusal "in the plane, the heli or the train" applies to
  the *current* mode at start, so a scene that boards from foot or car is fine. Venom steps are refused in the
  1952 layer (`ERA.on`), like the display jet is not there.

## Hooks left for #2081 (not built)

Camera cuts, cranes and dolly moves. `studioCamera(view)` stays the single entry point.

## Testing

- **Unit, closed loop** (`node --test tests/studiofly.test.mjs`), using the real physics:
  - Cub from `planeStart(STAND)`: take off, fly 2 km to a point at agl 150: arrives within `r`, never stalls, |roll| ≤ 0.35,
    |vy| ≤ 8 m/s, speed within `[vStall + 3, cfg.vFull × 1.5]`. Same for the Venom (`JET`, `JET_STAND`).
  - A `via` chain of 3 points with a 160° turn: the heading never changes by more than 0.6 rad/s.
  - `land`: from 600 m out the Cub ends on the strip with `touchdown()` = `'soft'`.
  - Heli: to a point 500 m away at agl 60: arrives within `r`, speed < 1 m/s at the end, no overshoot of more than 15 m. Turn on the spot: `lookAround`.
  - Train: `trainDrive` stops within 15 m of a target 1.5 km down a straight edge, braking at `cfg.brake`, never above `top`.
- **Unit** (`tests/studio.test.mjs` additions): parse and context rules for each new step, every error class,
  `resolvePlaces` for `flyTo.to` / `heliTo.to` / `rideTo.to`, the fake-world step machine for board, flyTo, land, heliTo, rideTo.
- **Playwright** (`tests/test_studio_flight.py`, GPU browser via `PW_CDP_ENDPOINT`, foreground, stepped mode): the
  shipped example scene in Preview. Checks: the Cub leaves the runway, flies, C changes `PLANE.view` and the scene
  continues, the scene ends `done`. Run under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [high] Controllers inject inputs at the existing seams instead of moving the craft. Rejected: setting the
  state directly (it would skip stalls, crashes, sound and cameras). `game.js:9154` (`planeInput`), `game.js:6229`
  (`heliInput`), `game.js:5882` (`trainInput`) are exactly these seams.
- **A2** [high] The controllers go in a new pure `studiofly.js`, not in `studio.js`. Rejected: one big file. `plane.js`,
  `heli.js` and `train.js` set the pattern: pure, no DOM, `node --test`.
- **A3** [med] One `board` step with a `craft` field, one `exit`, one `land` for both aircraft. Rejected: `boardPlane`,
  `boardHeli`, … as separate types. Fewer types for Claude to get wrong; the context decides what happens.
- **A4** [med] The helicopter boards from the car (`F`, `takeOff`, `game.js:5641`) and not from foot. `takeOff` uses
  the car pose; `endFoot()` then `takeOff` is a path nobody tested.
- **A5** [med] Landing is only on the airstrip (plane) and any `landingSpot` road spot (heli). The Cub can land on
  roads (#1868), but that needs a road-line controller; left out.
- **A6** [med] `rideTo` follows switches by an explicit `choices` list, checked at preflight. Rejected: automatic
  route search over the graph (the graph has no router; `train.js` only picks a branch by `choice`).
- **A7** [low] Controller gains (bank gain 1.5, climb gain 0.15, cruise 1.25 × `vFull`) come from reading
  `plane.js:stepAir`, not from a flight. They are starting values: the closed-loop tests set the pass/fail bar and
  the implementer tunes the gains until they pass. No gain is final until then.
- **A8** [low] `heliTo` ends in a hover (speed < 1 m/s). The drag brake `HELI.drag 1.8` may overshoot at 40 m/s from
  far away; the controller therefore starts easing 80 m out. If the real overshoot is more, shorten the top speed
  inside the controller (cap `fwd` at 0.7 until 150 m out).
- **A9** [low] The existing Super Cub landing view and the HUD plate stay hidden (`hud-off`). Not measured.

## Consequences

- Scene files can now fly into the 1952 layer by accident: `board venom` is refused there, `board cub` is not.
- A recording of a flight is long: 2 km at 30 m/s plus take-off is about 90 s of footage. The recorder's size was not measured for this.
- Aircraft sounds (`SFX`) follow the injected inputs, so a scripted take-off sounds like a player's.
