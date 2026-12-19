# Intro: tour cars drive on the right and sit on the road (#2251)

Status: draft 2026-12-19. Issue #2251, Intro/attract tour (#2071).

## Problem

The four car scenes of the Intro (`sisseln-car`, `postauto-thanks`, `duck-1952`, `sportscar-country`) show two faults.

1. **Lane.** The authored path points lie on the road centreline. Measured against `data/world_hochrhein.json` (nearest road
   with the same heading, within 12 m): the lateral offset is between -0.05 and +0.5 m on every point, and 0.00-0.08 of the
   road width along the sampled spline. The car straddles the middle line instead of driving in the right-hand lane.
2. **Floating.** The points carry fixed `y` values (13, 10, 13, 22) that `poseAlong` returns unchanged (`game.js:10458`).
   The road profile `zp` of the same roads is 10.8-12.8 (Sisseln), 7.95-7.98 (Postauto), 20.4-22.4 (sportscar): the cars
   hang 1.5-2.2 m above the road, and they keep the authored pitch 0 on slopes.

## Design

- **Lane: baked into the data.** Each point of the four vehicle paths moves sideways by one quarter of the road width, to
  the right of the heading (right = `(-sin yaw, cos yaw)`, as the follow camera uses it, `game.js:10492`), measured from the
  centreline of the nearest road whose segment runs within 25 degrees of the heading. That is the middle of the right half:
  1.75 m on the 7 m roads, 1.9 m on 7.5 m, 2.0 m on 8 m. Yaw stays as authored (it matches the road within 1 degree). New
  points (computed read-only from the world file, to 0.1 m):
  - `sisseln-car`: (1277.5, -145.7), (1300.1, -146.9), (1330.1, -148.7), (1360.1, -150.1)
  - `postauto-thanks`: (1501.3, -194.5), (1525.6, -221.0), (1545.7, -244.4), (1558.6, -260.9)
  - `duck-1952`: (1369.9, -154.5), (1339.9, -153.0), (1309.9, -151.3), (1287.3, -150.2)
  - `sportscar-country`: (905.2, 496.8), (875.9, 499.1), (808.4, 501.5), (736.1, 500.3)

  Sampled along the Catmull-Rom path every 0.25 s the lateral offset then stays within 0.20-0.33 of the road width, all on
  the right (the two opposite directions on the Sisseln road, `sisseln-car` east and `duck-1952` west, now use different
  lanes).
- **Height: snapped at runtime.** A pure helper `snapToGround(pose, groundAt)` in `attract.js` sets `pose.y` to
  `groundAt(x, z, hint)` and `pose.pitch` to `atan(bodySlope(...)) * 0.8` from two samples 2 m ahead and behind
  (`BODY_PITCH` and `bodySlope` from `bodypitch.js`), exactly the player car's rule (`game.js:6534`). `game.js` applies it
  in `drawAttractScene` and in the reduced-motion branch of `aimAttractCamera` to the vehicle kinds in
  `ATTRACT_ON_ROAD = {car, sportscar, duck, postauto}`; planes, helicopter, train and cable car keep their authored poses.
  The camera follow rule reads the snapped pose, so the camera rides the real surface too.
- **Data `y` becomes a hint.** `groundAt` takes a height to choose between a bridge deck and what lies below (a deck counts
  when `y >= surface - 1.5`, `world.js:868`). The authored `y` is set to about the road surface (12.8 / 11.8 / 10.8 / 10.8 on
  the Sisseln road, 8.0 on the Postauto road, 22.4 / 20.5 / 20.5 / 20.4 on the sportscar road, duck mirrored), so the hint
  neither misses the Sisseln bridge deck nor picks one above the road.
- **Tests.**
  - Node, pure: `snapToGround` with a fake `groundAt` (flat, slope, kerb step of more than 1 m ignored, bridge hint passed).
  - Node, data: `tests/attract-lane.test.mjs` reads the world and tracks files, samples each of the four vehicle tracks via
    `campath.js`, and asserts lateral offset / road width within 0.18-0.35 on the right of the heading, and the authored `y`
    within 1.5 m of the road profile.
  - Browser, targeted: `tests/test_attract.py` forces each car scene and asserts `|y - groundAt(x, z, y)| < 0.05` for the
    vehicle node, via a new `vehicles` field on `__mm.attract()`.

## Assumptions

- **A1** [high] Right-hand traffic in the whole region, so all four scenes use the right lane. Rejected: a per-scene side;
  both Switzerland and Germany drive on the right, and the issue says so.
- **A2** [med] The lane offset is baked into `data/attract-hochrhein.json`, not computed at load. Rejected: computing it
  from `WV.roadSegmentsNear` after the world is built (`game.js:2162` does it for the info boards). The tracks are fetched
  once, independent of the world (`game.js:10282`), the 1952 layer hides roads, and a baked offset is testable in node
  against the world file; a runtime offset is not. Cost: if the roads in the world file change, the points need a re-run of
  the lane test, which names the failing scene.
- **A3** [med] Lane centre = road width / 4 from the centreline (1.75-2.0 m on these roads). Rejected: a fixed 1.75 m for all
  roads (the sportscar road is 8 m wide), or the kerb side minus half a car width (depends on the model).
- **A4** [med] Height is snapped at runtime with `groundAt`, the data `y` is kept only as a hint. Rejected: baking the road
  height into the data. `zp` is the road profile, not the drawn surface (ribbon draping, bridge deck profile at
  `hochrhein-ground.js:48-55`), and the Sisseln path crosses the bridge deck `52453787` which has no `zp`.
- **A5** [med] Pitch follows the slope like the player car (factor 0.8, 2 m reach); no roll. Rejected: roll from side samples
  (`game.js:6536` computes it for the shadow only; the road crossfall on these four roads is small) and smoothing of the
  pitch (the player car has none; `bodySlope` already drops kerb and deck-edge samples).
- **A6** [med] The follow-camera rules stay as authored. They are relative to the vehicle, so each camera moves 1.75-2.0 m
  with its car. Measured from the world file: the nearest building to the camera eye is at least 9.4 m away in every scene
  at the first and last point, so nothing moves into a wall; trees were not measured.

## Consequences

- `sisseln-car` (east) and `duck-1952` (west) now drive in opposite lanes of the same road: head-on passes are possible when
  both are on screen, but they are in different layers (modern vs 1952), so they never share a frame.
- The `y` of the four vehicle paths in the data file now means "hint near the road", not "the height of the car"; the
  authored `pitch` of these paths no longer has an effect.
- On the Sisseln bridge the car follows the deck height, so the shot shows the real deck profile.

## Order against the sibling issues

Lands after #2253: its cause for the Ente/Mazda overlap is still being investigated and may edit the `duck-1952` or
`sisseln-car` points; this plan changes the same x/z values, so whoever lands second re-runs `tests/attract-lane.test.mjs`
and re-applies the 0.25 x width offset to the then-current points.

Independent of #2249 (scheduler, `stepAttractScene`), #2250 (`placeAttractScene`, `hideAttractVehicles`), #2252
(`buildTourCar`) and #2254 (new scene entry in `data/attract-hochrhein.json`; a text merge in the same file only, since this
plan edits the four existing scene entries and #2254 appends one).
