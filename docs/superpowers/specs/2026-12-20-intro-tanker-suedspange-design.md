# Intro scene: the Rhy Tanker on the Südspange (#2318)

## Goal
A new Intro (attract tour) scene `tanker-suedspange`: the Rhy Tanker (truck with drawbar trailer, `tanker.js`, `assets/tanker.glb`) drives along the Südspange. 7 s, soft dips as for every scene (#2249).

## Design
- `attract.js`: new `ATTRACT_SCENES` entry `{ id: 'tanker-suedspange', vehicle: 'tanker', layer: 'modern', seconds: 7 }`, appended to the modern group. `ATTRACT_ON_ROAD` gets `'tanker'` so the pose is snapped to the road (#2251).
- `game.js` ATTRACT block: `ATTRACT_CARS.tanker = 'tanker'`. `buildTourVehicles` already falls through to `buildTourCar(ATTRACT_CARS[vehicle], ATTRACT_PAINTS[vehicle])`; no paint entry (the livery is fixed, `paint: false`, `paintTourClone` returns for an unknown paint). `wantTourModels` loads the model by `ATTRACT_CARS` values, `attractRunnable` skips the scene until it is ready. No other game.js change.
- `data/attract-hochrhein.json`: entry `tanker-suedspange`, a straight eastbound run on the Südspange road `-42001` (the segment 736.1/502.3 to 547.9/506.3, tertiary, 8 m wide), right-hand lane (2 m south of the centreline = 0.25 of the width), about 18 m/s (65 km/h) over 7 s. Points: x 556, 598, 640, 682 with z 508.1, 507.2, 506.3, 505.4, y 20.3 (road profile 20.28), yaw -1.2 degrees, dt 2.3 each. This stretch is not driven by `sportscar-country` (x 905 to 736), so the two scenes show different asphalt.
- Camera: follow rule `{ "back": 2, "up": 4.5, "side": 17, "look": 1.8 }` (side positive = right of the heading = south, outside the lane, the verge). Truck 9.8 m plus trailer reach to about 13.7 m behind the origin; at 17 m distance the 16:9 view is about 34 m wide, so the whole combination fits. These are starting values: the implementer checks one still and adjusts `back`/`side` only.
- The path is straight, so the trailer node stays at phi 0 (no swing code needed; the trailer is part of the cloned scene).

## Acceptance criteria
- The scene plays in the Intro in the modern layer, 7 s, with dips as the other scenes.
- The truck and its drawbar trailer are fully in view for the whole scene, seen from the side, slightly high.
- The tanker stands on the road (snapped to the ground) in the right-hand lane of the Südspange.
- Until the model is loaded the scene is skipped, never a thrown frame.
- Tests: scene list, lane and height-hint tests include the new scene; `node --test` green.

## Assumptions
- **A1** [confirmed] Camera: "Side tracking, slightly high": the camera moves alongside, a bit above, so the whole truck and its drawbar trailer are in view. Implemented as the follow rule above.
- **A2** [high] Scene data follows the existing pattern (list entry plus tracks JSON entry plus `ATTRACT_CARS`). Rejected: a bespoke vehicle builder. `game.js:10609` already builds any glTF car by id, `game.js:10463` maps vehicle to id.
- **A3** [high] Landing order: lands after the intro fixes #2305 to #2308, and sequentially with its siblings, order #2316, #2317, #2318, #2319, because all four touch `attract.js` (`ATTRACT_SCENES`) and the ATTRACT block in `game.js` (and `tests/attract.test.mjs` SCENE_IDS). The new entry is appended to the end of the modern group as it stands at landing; rebase on `main` first.
- **A4** [confirmed] Layer `modern` (maintainer, 2026-12-20: "Modern, building site visible"): the Südspange road is in the modern layer (`modern: true` in `data/world_hochrhein.json`, and `sportscar-country` already drives it at `data/attract-hochrhein.json`). Rejected: layer `future` (finished road, needs the Sisslerfeld tour state and would add a fourth layer switch per loop; `game.js:10526`). Cost: the road is still the building-site state beside it today.
- **A5** [med] Stretch x 556 to 682 and direction eastbound. Rejected: the westbound stretch used by `sportscar-country`. Evidence: `tests/attract-lane.test.mjs` needs the lane share 0.18 to 0.35 and height hint within 1.5 m of the profile; the points were measured at 0.25 and profile 20.28 to 20.29.
- **A6** [med] Speed 18 m/s (65 km/h) and 7 s. Rejected: the truck's 30 m/s top speed (`tanker.js` drive.top), which runs out of road in 7 s and blurs the combination.
- **A7** [med] Camera numbers (`back 2, up 4.5, side 17, look 1.8`) are an estimate from the vehicle size, not measured in a render. The implementer adjusts them from one still.

## Consequences
- The loop grows from 9 to 10 scenes (more with the siblings): about 7 s longer per loop.
- `wantTourModels` now also fetches `assets/tanker.glb` (573 kB) at tour start.
- **A8** [confirmed] Trailer wheels: "Include trailer wheels" (maintainer, 2026-12-20). The tour clone gets the player's trailer rig (`rigTrailer`, `swingTrailer`, `game.js:3852-3853`) so the `trailer_wheel_*` nodes roll too; the camera is side-on, standing trailer wheels would show.
- The scene shares a road with `sportscar-country`; a viewer may see two scenes on the Südspange.
