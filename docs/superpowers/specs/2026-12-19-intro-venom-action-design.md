# Intro: the Venom in action (#2254)

Status: draft 2026-12-19. Issue #2254, Intro/attract tour (#2071).

## Problem

In the Intro scene `planes-rhine` the Super Cub and the Venom fly straight along a path, side by side, the camera follows
(`data/attract-hochrhein.json`, `planes-rhine` has `vehicle` and `vehicle2` plus a `follow` camera; `game.js:10394` builds
both planes for it). The Venom does nothing a jet is good for. The wish: see the Venom in action, camera from the side,
a bit of action.

## Decisions (confirmed)

- Manoeuvre: a loop seen from the side, then the Venom rocks its wings as it flies off. Both scripted along the path,
  no flight physics.
- Its own scene: a new Venom scene with a side camera; the Cub keeps `planes-rhine` to itself. The tour gets one scene
  longer.

## Design

### New scene and the Cub scene

- `attract.js`: new entry `{ id: 'venom-action', vehicle: 'venom', layer: 'modern', seconds: 8 }`, placed right after
  `planes-rhine` in `ATTRACT_SCENES` (list order is kept inside the modern group, `attract.js:22`). Nine scenes, about
  8 s more per loop.
- `game.js` `buildTourVehicles` (`game.js:10394`): `planes` builds only `buildCub()`; new `venom` builds one
  `buildVenomJet()` with the gear retracted (`userData.gear.visible = false`) and the afterburner on
  (`userData.flame.visible = true`), as the player's Venom looks in the air (`game.js:8928`, `showPlaneFlame` `game.js:8958`).
  The flame flickers in `drawAttractScene` like `showPlaneFlame` (`scale.y = 0.7 + 0.5 * |sin(simNow * 0.04)|`).
- `data/attract-hochrhein.json`: `planes-rhine` loses `vehicle2` (the Venom's track). The Cub's `vehicle` track and the
  `follow` camera stay as they are.
- `attractRunnable` (`game.js:10361`) needs nothing: `ATTRACT_CARS` has no `venom` entry, so it counts as a procedural
  vehicle, like the planes.

### Roll: a new per-scene channel, not a campath change

`drawAttractScene` sets `rotation.set(0, -yaw, pitch)` on a `YZX` node (`game.js:10466`). The campath format has no roll,
and `parseCamPath` drops unknown point fields (`campath.js:47`), so a `roll` field would also have to change the shared
format (`#900`, video studio). Instead the scene entry gets an optional `roll` key: a list of `[seconds, degrees]`
keyframes.

- `attract.js` (pure): `export function rollAt(keys, t)` returns radians. Before the first key and after the last it
  holds that key's value; between two keys it eases with smoothstep. Empty or missing keys give 0.
- `game.js`: `placeAttractScene` stores `ATTRACT.roll = entry.roll ?? null`; `drawAttractScene` passes
  `rollAt(ATTRACT.roll, t)` as the first Euler angle of the lead vehicle: `rotation.set(roll, -yaw, pitch)`. With order
  `YZX` that is heading, then pitch, then roll about the jet's own long axis (`venommesh.js:333`). `hideAttractVehicles`
  clears it.

### Loop: pitch through 360 degrees in the campath

`buildTrack` unwraps only the yaws (`campath.js:124`, `:163`); the pitches are interpolated as given (`:164`), and
`parsePoint` only demands a finite number. So pitch values 0, 45, ..., 360 and on (364, 365, 366) are valid and run
smoothly; no wrap happens. Yaw stays constant at 180 degrees (flying west, like the other planes), so the yaw wrap at
plus or minus 180 never comes into play. The loop is a vertical circle of radius 45 m in the plane of flight with 25 m of
forward advance, sampled every 45 degrees (a point every 0.375 s, about 94 m/s). Pitch 90 is straight up, 180 is over
the top and inverted, 270 straight down, 360 level again; the mesh follows because the pitch is a rotation about Z
(`rotation.set(roll, -yaw, pitch)`).

Vehicle track (`venom-action.vehicle`, speed 8 and ease 0 like the others, `dt` per point sums to 8.0 s):

| Phase | Time | Content |
|---|---|---|
| Approach | 0.0-1.8 s | level at y 62, x 1170 to 1000, z -490 |
| Loop | 1.8-4.8 s | 8 points, pitch 45 to 360, top at y 152 |
| Fly-off | 4.8-8.0 s | pitch 364 to 366, a slow climb to y 76, x down to 674 |

The exact points are in the plan (Task 3).

### Wing rocking

`roll` keyframes (degrees, symmetric, zero outside the rocking): `[0,0] [4.7,0] [5.15,40] [5.75,-40] [6.35,30]
[6.8,-20] [7.2,0]`. Rocking starts when the loop is done and is back to zero at 7.2 s.

### Camera: its own path that aims at the vehicle

A `follow` camera cannot show a loop: it keeps a fixed offset in the heading frame including the height
(`game.js:10488`), so the Venom would stay at one height in the picture. The scene gets a camera **path** and a new
flag `aim: "vehicle"` on the camera entry. With the flag, `aimAttractCamera` takes the eye from the camera track (position
only; its yaw and pitch are placeholders) and looks at the lead vehicle's current position, instead of the track's own
`look`. The side view: the camera sits 110 m south of the flight line (z -380), at the loop's middle height (y 107),
and drifts 160 m west over the 8 s (x 960 to 800) so the jet flies off into the picture. Without the flag every other scene
behaves as before. With prefers-reduced-motion the eye stays at the first point (existing rule, `game.js:10481`) and the
aim target is the jet's first pose, so the shot is a fixed view of the start of the approach.

### Timing against the soft dips (#2249)

#2249 adds an `out` phase, the last 0.6 s of each scene's `seconds`, while the scene keeps drawing. The scene is 8 s, so
the `out` phase starts at 7.4 s. The manoeuvre is over at 7.2 s (roll back to 0, loop done at 4.8 s). The last
0.8 s only show the Venom flying off, partly under the fade. The pure test checks `last roll key <= seconds - fadeOut`
(using `ATTRACT_TIMING.fadeOut` when #2249 has landed, else 0.6).

## Assumptions

- **A1** [confirmed] Manoeuvre. Answer: "Loop, then wing rocking: the most action — a loop seen from the side, then the Venom rocks its wings as it flies off. Both are scripted poses along the path, no flight physics."
- **A2** [confirmed] Scene layout. Answer: "Its own Venom scene: a new scene just for the Venom with a side camera; the Cub keeps planes-rhine to itself. The tour gets one scene longer (~8 s)."
- **A3** [high] Roll is a per-scene keyframe list in the tracks file read by a pure `rollAt`, not a new campath point field.
  Rejected: adding `roll` to the campath format. `parsePoint` (`campath.js:47`) keeps only x, y, z, yaw, pitch, dt; a roll
  field would change the format the video studio and the camera-path recorder share (`campath.js:1`, #900) for one scene.
- **A4** [high] The loop is done with pitch values above 180 in the campath, no code change in `campath.js`.
  Rejected: a loop built from a separate rotation. `buildTrack` unwraps yaws only (`campath.js:124,163`) and uses the
  pitches raw (`campath.js:164`); `parsePoint` has no pitch range.
- **A5** [high] `rotation.set(roll, -yaw, pitch)` on the existing `YZX` node gives the right pose for loop and rocking.
  Rejected: a second wrapper node for the roll. The jet group already sets `rotation.order = 'YZX'` "heading, then pitch,
  then roll in the jet's own frame" (`venommesh.js:333`) and `addTourVehicle` sets it too (`game.js:10390`).
- **A6** [high] The scene is 8 s, the top of `ATTRACT_TIMING.sceneMin/sceneMax` (6 to 8, `attract.js:20`), and the
  `EveryTrack_LastsTheScenesOwnSeconds` test needs each track to last exactly the scene's seconds
  (`tests/attract.test.mjs:176`). 8 s fits loop, rocking and fly-off.
- **A7** [med] Camera clearance: the camera at y 107, 110 m south of the flight line, is above the terrain. Not measured
  here: the existing planes fly at y 60 to 67 along z -450 to -497 (`data/attract-hochrhein.json`), and no terrain height
  for z -380 was checked. A page test samples `__mm.terrainAt` under the camera and the jet along the scene and fails if the
  camera is less than 10 m above the ground, so a bad spot shows up before dispatch is merged. If it fails, move the
  camera line, not the manoeuvre.
- **A8** [med] The numbers (loop radius 45 m, about 94 m/s, rocking plus or minus 40 degrees, camera 110 m away) are
  chosen by reasoning on the jet's size and speed (the Venom tops out at 175 m/s, `jet.js:9`), not tuned by watching the
  scene. Expect a follow-up tweak after the first look; they are plain numbers in the JSON file.
- **A9** [med] Gear up and afterburner on for the whole scene. The Venom is airborne at 62 m or more the whole time;
  in flight the game retracts the gear (`game.js:8928`) and shows the flame when boosting (`game.js:8958`). Rejected: the
  gear down (looks like landing), no flame (the loop reads as a glider).
- **A10** [high] The still `assets/attract/plane-rhine.webp` (load-box slideshow) is not retaken. It was a screenshot of
  the old scene (`attractstills.js:15`), and "re-take by hand after big graphics changes" is already the rule there.
- **A11** [high] The speed test needs a cap for the new vehicle kind: `topSpeed` in `tests/attract.test.mjs:187` gets
  `venom: 120` (the track averages about 95 m/s; the `planes` cap is 60).
  Rejected: reusing `planes: 60`, which the new track exceeds.
- **A12** [high] Overlap with #2080 (script steps that fly the plane, Venom and helicopter in the video studio) is only
  conceptual: #2080 drives the real flight model from a script, this scene poses a model along a path. Nothing is shared
  in code; the roll helper stays inside `attract.js`. Rejected: building on #2080, which is still open.

## Consequences

- The tour is one scene longer: about 8 s per loop, all of it in the modern layer, so the number of layer changes per loop
  stays three (`attractOrder`, `attract.js:22`).
- `planes-rhine` shows the Cub alone; the Venom is no longer in the shot together with it.
- `__mm.attract().vehicles` is 1 for `planes-rhine` (was 2) and 1 for `venom-action`; the page test
  `test_both_planes_fly_the_rhine_scene` expects 2 and must change.
- A new test hook `__mm.attractDraw(t)` poses the scene at second t (read-only apart from placing the node) so tests do
  not depend on frame timing.
- The Venom's decal atlas is built once more per tour: the Cub scene no longer builds a Venom, the new scene does, so the
  cost only moves.
- In `prefers-reduced-motion` the Venom scene is a fixed view of the approach: the jet leaves the frame; the same trade-off
  as the other scenes' fixed shots.

## Order against sibling issues

- Lands after #2249: it adds `ATTRACT_TIMING.fadeOut` and the `out` phase in `attract.js` and `stepAttractScene`; this
  issue adds a scene and `rollAt` in the same file and a timing test that reads `fadeOut` (falls back to 0.6 if #2249 is
  not in yet, so the order is not strict).
- Lands after #2251: same data file `data/attract-hochrhein.json` (other scene entries) and the same test file; a
  textual rebase only.
- #2250, #2252, #2253 change `buildTourVehicles` / `buildTourCar` lines and scene tests in `game.js` and
  `tests/attract.test.mjs` (`SCENE_IDS` changes here, so rebase the list); no logical dependency.
