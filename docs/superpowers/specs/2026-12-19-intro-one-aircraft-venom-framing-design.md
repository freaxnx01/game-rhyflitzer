# Intro: one aircraft per scene, the Venom larger, slower wing rocking (#2305)

Status: draft 2026-12-19. Follow-up to #2254 (PR#2294), Intro/attract tour (#2071).

## Problem

Tester feedback: (1) a scene shows the Super Cub and the Venom together, (2) the Venom reads too small, (3) the wing
rocking is nervous and hectic; the loop stays.

## Findings (evidence on current main)

- **(1) is already true on main.** `data/attract-hochrhein.json`: `planes-rhine` has `vehicle` (the Cub) and a `follow`
  camera, no `vehicle2`; no scene has one. `game.js:10598` builds one `buildCub()` for `planes`, `game.js:10599` one
  `buildTourVenom()` for `venom`. `tests/test_attract.py::test_cub_flies_the_rhine_scene_alone` asserts one vehicle.
  The mounted display Venom at Schupfart (`VENOM_S`, `game.js:1755`) is about 5 km from the tour path, never in frame.
  The tester most likely saw a build from before PR#2294. `ATTRACT.track2` / `entry.vehicle2` (`game.js:10646`) is now
  dead code; left alone (mention only).
- **(2) Camera is far.** `venom-action.camera` is a path at z -380, y 107, x 960 to 800 with `aim: "vehicle"`. The jet
  flies along z -490, x 1170 to 674: the eye is 110 m off the line, 243 m from the jet at t=0, about 150 m at the loop.
  The camera is `PerspectiveCamera(62)` (`game.js:3006`): a 10 m jet is 4 to 9 % of the frame height.
- **(3) Rocking is hectic.** `roll` is `[4.7,0] [5.15,40] [5.75,-40] [6.35,30] [6.8,-20] [7.2,0]`: an 80 degree swing in
  0.6 s, peak angular speed about 200 degrees/s (smoothstep peak = 1.5 x delta / dt).

## Decisions

1. **One aircraft: no scene change.** Keep `planes-rhine` (Cub only) and `venom-action` (Venom only) as they are. Add a
   data guard test so a second vehicle can never come back. No `attract.js` or `game.js` change; scene seconds stay
   (7/8/8), inside `ATTRACT_TIMING` sceneMin 6 / sceneMax 8.
2. **Venom framing: a closer, tracking camera.** Replace the `venom-action.camera` points (still `aim: "vehicle"`, same
   duration 8.0 s). The eye stays 40 m south of the flight line (z -450 instead of -380) and follows the jet: x within
   about 30 m of it, y at 8 m + 0.75 x the jet's height over 62. Eye-to-jet distance is then 41 to 53 m for the whole
   scene (was 110 to 243 m), so the jet is about 2.5 to 5 times larger: roughly 20 to 25 % of the frame height.
3. **Slower rocking: smaller and 4 times gentler.** `roll`: `[4.8,0] [5.5,20] [6.75,-20] [7.4,0]`. Amplitude 20 degrees
   (was 40), 1.25 s per side-to-side swing, full period 2.5 s (was 1.2 s), peak about 45 degrees/s (was 200). Starts at
   the end of the loop (4.8 s), level at 7.4 s = `seconds - fadeOut`. A full 2 s per swing does not fit the 2.6 s
   between loop end and fade; sceneMax stays 8, so 1.25 s per swing is the slowest that still crosses both sides.
4. **Tests move with the data.** The page test samples roll at 5.5 s / 6.75 s / 7.4 s; the "at least 30 degrees" unit
   test becomes a 15 to 25 degree band plus a rate limit.

## Acceptance criteria

[ ] No scene has `vehicle2`; `planes-rhine` shows the Cub only, `venom-action` the Venom only (data test + existing page test).
[ ] In `venom-action` the eye is 25 to 62 m from the jet at every 0.05 s (node test).
[ ] Venom roll never exceeds 25 degrees, has at least one sign change, peak rate at most 60 degrees/s, level at 7.4 s.
[ ] Loop, vehicle track, scene seconds and `ATTRACT_TIMING` unchanged; camera and jet ground clearance still at least 10 m.
[ ] GPU-browser screenshot at t = 3.3 s shows the Venom large and fully in frame.
[ ] `CHANGELOG.md` entry under `[Unreleased]` (German, `- en:` line).
