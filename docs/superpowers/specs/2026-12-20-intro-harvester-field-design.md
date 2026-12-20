# Intro scene: the combine harvester drives across a field (#2317)

## Goal
A new attract-tour scene `harvester-field`: the Rhy Harvester, in its factory meadow green, drives in a straight line across a Sisslerfeld cereal field, its reel turning, filmed from ahead and the side. Plain driving: no harvest trail, no new field geometry.

## Assumptions
Accept-low policy not used; no `[low]` items.

- **A1** [high] [confirmed] Colour: the harvester stays meadow green, its factory default. Maintainer's answer: "the harvester stays meadow green, its factory default (harvester.js `defaultPaint: 'meadow'`); no new paint needed." The tour clone therefore gets `ATTRACT_PAINTS.harvester = VEHICLES.harvester.defaultPaint` (the way `sportscar` does, `game.js:10464`), so it never wears the player's paint choice (#2252).
- **A2** [high] [confirmed] On the field: maintainer's answer: "Drive in a straight line, reel turning": plain driving across a Sisslerfeld field with the always-turning reel; no harvest trail, no new field geometry.
- **A3** [high] [confirmed] Landing order, from the maintainer: lands after the intro fixes #2305-#2308 and sequentially with the siblings #2316, #2318, #2319 (order 2316 -> 2317 -> 2318 -> 2319), because all four edit `ATTRACT_SCENES` (`attract.js:9-19`) and the ATTRACT block of `game.js` (`game.js:10460` ff.). This plan appends its scene id and test edits to the lists as they stand when it lands; it does not assume nine scenes.
- **A4** [high] New scene `{ id: 'harvester-field', vehicle: 'harvester', layer: 'modern', seconds: 7 }`, appended at the end of the list (the modern group keeps list order, `attract.js:attractOrder`). 7 s like most scenes (`attract.js:9-17`), inside `sceneMin 6 .. sceneMax 8`.
- **A5** [med] Place: the cereal field centred at about (853, 551), 30,000 m2, furrow `dir` 0.0 (`data/world_hochrhein.json`, `fields[]`). Measured: a 60 m run from (880, 577) towards -x stays 50 m inside the field edge and 74 m from any road. Rejected: the field beside the Sisseln bridge (1105, -273), since the east end is farther from the sportscar road shot than this one is needed to be; a field closer to the road, since the 10 m wide header must not sweep over a kerb in frame. The driver is "a Sisslerfeld field" as the issue asks; the field is cereal so the machine looks at home.
- **A6** [med] The harvester is added to `ATTRACT_ON_ROAD` (`attract.js:27`), the set of kinds whose pose is snapped to the ground. Despite its name it snaps to `WV.groundAt`, which is the field ground here, so the machine stands on the field and tilts with it (`snapToGround`, `attract.js:30`). Rejected: a second set for off-road ground vehicles, as one more name for the same snap. The set test `tests/attract.test.mjs:221` and the lane test (`tests/attract-lane.test.mjs:14`, car scenes only, untouched) are the evidence.
- **A7** [med] Speed about 5 m/s (36 m in 7 s): a slow, heavy machine; well under `VEHICLES.harvester.drive.top` 11.1 m/s (`harvester.js:12`). The path is three legs with `dt` 2.0, 2.5, 2.5.
- **A8** [med] Camera: a follow rule from ahead and the side, `{ back: -17, up: 4.5, side: 9, look: 2 }`, so the 9.9 m header and the turning reel are in frame (`harvester.js:3`); same style as the sportscar shot (`data/attract-hochrhein.json`, `sportscar-country`). The numbers are first guesses a render check may adjust.
- **A9** [high] The reel turns with the real vehicle's own spin table: `VEHICLES.harvester.spin = [{ node: 'reel', rate: -1.6 }]` (`harvester.js:14`), applied to the tour clone by `spinPlan` (`gltfvehicle.js:96`), as `buildGltfVehicle` does for the player's car (`game.js:3794`). Stored under `userData.reels`, not `userData.spin`, which the tour already uses as the wheel roll number (`game.js:10698`).
- **A10** [high] The model loads the way the other tour cars do: `ATTRACT_CARS.harvester = 'harvester'` makes `wantTourModels` ask for `assets/harvester.glb` and `attractRunnable` skip the scene until it is ready (`game.js:10551-10555`). The model carries wheel nodes, so `buildTourCar` rolls them with `VEHICLES.harvester.wheelR` 0.9.
- **A11** [high] Reduced motion: unchanged. The shared follow code places the camera once for the first pose (`game.js:10718`); the reel then simply turns in place.

## Consequences
- The tour loop grows by 7 s, and by one more model download (`harvester.glb`) during the first tour round, requested when the tour starts like the other tour cars.
- A `reels` field is added to the read-only `window.__mm.attract()` poses for the browser test; it changes nothing in the game.

## Acceptance Criteria
- [ ] `ATTRACT_SCENES` has `harvester-field` (vehicle `harvester`, layer `modern`, 7 s), and `data/attract-hochrhein.json` has its entry; the tracks last exactly 7 s.
- [ ] The harvester wears the meadow paint, whatever paint the player chose.
- [ ] The harvester drives in a straight line across the field, stands on the ground the whole way (|y - ground| < 0.05) and never leaves the field.
- [ ] The reel turns during the scene.
- [ ] Node tests and `tests/test_attract.py` (targeted) pass; no console error.
