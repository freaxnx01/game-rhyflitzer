# Intro: an orange coupé with camera cuts and a handbrake turn opens the tour (#2393)

## Goal

A new first scene `coupe-drift` in the attract tour: the Rhy Coupé in orange, driven hard, 15 s in 4 hard-cut shots
(approach, chase, handbrake turn, exit). The tour then reads as a driving game before the planes and the Venom.

## Design

- **Shots.** A scene entry in `data/attract-hochrhein.json` may carry `shots: [{ seconds, vehicle, camera, roll?, slip? }]`
  instead of the entry-level `vehicle` / `camera`. `vehicle` and `camera` are the existing campath / follow forms. The shot
  seconds add up to the scene's seconds; each shot has its own vehicle track, so the car may change place at a cut. A pure
  `shotAt(shots, t)` in `attract.js` returns `{ index, local }`; `game.js` switches ATTRACT.track / camTrack / follow / roll /
  aim / slip on the index and draws with the local time. Cuts are hard: no dip, no fade (the scene's own fade-out stays).
- **Slip (drift).** A shot may carry `slip` keyframes `[[seconds, degrees], ...]`, added to the body yaw only. The authored
  path yaw stays the direction of travel (the ground snap samples the slope along it, `attract.js:36-41`). Keys are read like
  `roll` (`rollAt`, smoothstep, no wrapping), so a 180 deg spin is a key at 180.
- **Smoke.** While |slip| is above 10 deg the rear wheels emit white-grey puffs from a small sprite pool modelled on
  `TRAIN_SMOKE` (`game.js:5329-5333`). A pure `slipSmokeRate(slipRad)` in `attract.js` gives puffs per second.
- **Car and paint.** `ATTRACT_CARS.coupe = 'coupe'`; `ATTRACT_PAINTS.coupe` = the coupé's `defaultPaint` (`signal`, #ff7a1a).
  `'coupe'` joins `ATTRACT_ON_ROAD`. The scene is `{ id: 'coupe-drift', vehicle: 'coupe', layer: 'modern', seconds: 15 }`,
  first in `ATTRACT_SCENES`. `ATTRACT_TIMING.sceneMax` goes from 8 to 15.
- **Places.** Shots 1-2 on the Eikerstrasse descent Schupfart to Eiken: road id 374737894 (w 8 m), bend apex (1174, 3382),
  ground y about 147, R about 136 m. Shots 3-4 at the Lampet hairpin: road id 30804169 (w 5.5 m), apex (-927, 5157), ground
  y about 243, R about 24 m, approach heading about 49 deg, exit about 135 deg (game yaw). The author takes the points from the
  roads' `pts` in `data/world_hochrhein.json`, right-hand lane (width / 4 right of the centreline) except in the spin.
- **Shot plan (seconds).** 1 approach 3.5: low roadside camera aimed at the car, the car shoots past. 2 chase 3.5: follow rule
  behind the car through the bend. 3 handbrake 5: drone camera path above the hairpin aimed at the car, slip 0 to about 70
  to 180, smoke. 4 exit 3: side follow, the car accelerates away along the exit straight.

## Assumptions

- **A1** [confirmed] Car: "Rhy Coupé (vehicle id `coupe`, the 1 Series M Coupé look-alike) in orange."
- **A2** [confirmed] Position: "The first moving scene: first entry in ATTRACT_SCENES (opens the modern block)."
- **A3** [confirmed] Cameras: "Hard cuts within one scene (new feature: several camera paths with start times in one scene entry, cut hard, no dip to black), not several separate scenes. About 15 s, 4 shots: approach (low roadside camera, car shoots past), chase (camera behind the car through a bend), handbrake turn (drone view, ~180° spin with the tail out, tyre smoke if the game already has a smoke effect), exit (side view, accelerating away)."
- **A4** [confirmed] Location: "F + C: shots 1–2 on the Eikerstrasse descent Schupfart → Eiken (reference bend apex (1174, 3382), ground y ≈ 147, −27°, R ≈ 136 m, marked 8 m road in a wooded cut); shots 3–4 at the Lampet hairpin (apex (−927, 5157), ground y ≈ 243, 151°, R ≈ 24 m, approach heading ≈ 49°, exit ≈ 135° in game yaw where forward = (cos yaw, sin yaw), x east, z south; 5.5 m road, open view south over the Fricktal toward Hellikon; approach straight only ~50 m). The car may change place between shots because of the hard cuts."
- **A5** [confirmed] Handbrake turn: "The car's heading may differ from its direction of travel along the track (drift); the track format needs a way to author that."
- **A6** [high] Each shot carries its own vehicle track and camera (`shots` array); other scenes keep the entry-level form.
  Rejected: one vehicle path with several camera paths, because the car changes place at a cut (A4). `attract.js` has no
  shots today and `attractEntryOk` (`game.js:11025`) reads one `entry.vehicle` / `entry.camera`.
- **A7** [high] Drift is authored as `slip` keyframes on top of the travel yaw. Rejected: authoring the body yaw directly in
  the campath: `unwrapYaws` turns by the shortest way (`campath.js:124-128`), so a 180 deg spin cannot be keyed, and the
  ground snap would sample the slope across the road (`attract.js:36-41`).
- **A8** [confirmed] `ATTRACT_TIMING.sceneMax` is raised to 15 for all scenes (`attract.js:28`). Rejected: a per-scene exemption in
  the three tests that use it (`tests/attract.test.mjs:25,299,415`); one bound is simpler and the other scenes stay at 7-8 s by their own entries.
- **A9** [confirmed] The 15 s split is 3.5 / 3.5 / 5 / 3. The maintainer gave "about 15 s, 4 shots" and no per-shot times; the handbrake turn gets the most time.
- **A10** [confirmed] Tyre smoke gets its own white-grey pool. Rejected: reusing `emitPuffAt` (dark wreck smoke, 24 sprites, `game.js:5304`), which reads as a fire, not tyre smoke.
- **A11** [confirmed] The lane test (`tests/attract-lane.test.mjs:14`) is not extended to the coupé: its 25 deg heading rule fails in the spin. Shots 1, 2 and 4 are authored in the right lane by hand; the plan's node test checks shot 1 and 2 against the road with the same helpers.
- **A12** [confirmed, changed 2026-12-21] Camera positions and the car's scale against the 5.5 m Lampet lane are **scouted before dispatch**: GPU-browser screenshots of all four shots with the orange coupé placed, approved by the maintainer. The approved camera and car points go into the plan; the implementer takes them as given. The car overhanging the road in the spin is accepted.
- **A13** [confirmed] With reduced motion the scene holds the first frame of shot 1, as every other scene holds its first pose (`aimAttractCamera`, `game.js:11186`).
- **A14** [confirmed] The new scene goes through the existing skip rule: until the coupé model is loaded it is skipped for that loop (`attractRunnable`, `game.js:11007`); `wantTourModels` asks for it with the other cars.

## Consequences

- The tour opens on a 15 s scene, so the loop is about 8 s longer and the first-loading handover to the first scene lasts a little longer.
- Tests that name the first scene `sisseln-car` (`tests/test_attract.py:577,593`) now see `coupe-drift`.
- Open scene issues (#2399, #2317) edit the same files (`attract.js`, `data/attract-hochrhein.json`, `game.js`); no plan dependency, but merge conflicts are possible.
- No dependency on another issue's plan.
