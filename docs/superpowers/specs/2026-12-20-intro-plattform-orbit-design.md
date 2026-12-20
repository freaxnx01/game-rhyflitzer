# Intro scene: half orbit around the Plattform Sisslerfeld (#2316)

## Goal

A new attract-tour scene `plattform-orbit`: the camera floats in a half orbit around the Plattform Sisslerfeld in 8 s, so the stair and the deck are seen from two sides. No vehicle; the platform is the subject.

## Design

- **Scene entry** (`attract.js`, `ATTRACT_SCENES`): `{ id: 'plattform-orbit', vehicle: 'none', layer: 'modern', seconds: 8 }`, appended after `sportscar-country` (list order holds inside the modern group).
- **Tracks** (`data/attract-hochrhein.json`): an entry with only a `camera` campath, no `vehicle`. The orbit is 7 waypoints, 30 degrees apart, over 180 degrees, radius 16 m around the tower (304.8, 427.1), `dt` 8/6 s each, `ease` 0. Each waypoint's yaw looks at the tower, pitch about -7 degrees. The sweep starts on the stair side (south-east, as gallery shot `plattform-treppe`) and runs through the road side and north to the north-west.
- **Vehicle kind `none`** (`game.js`, ATTRACT block): `buildTourVehicles` returns `[]` for it; `attractEntryOk` does not demand a vehicle track for it; the rest already copes with no vehicle (`drawAttractScene` has `lead = null`, `aimAttractCamera` uses the camera path alone).
- Reduced motion already pins the camera to the first pose of its path (`aimAttractCamera`, `at = 0`); no change.

## Assumptions

Accept-low policy is not set; there is no [low] item.

- **A1** [confirmed] How much of an orbit and how long? Answer: "Halbe Runde, 8 s" (half an orbit in 8 s; shows stair and deck from two sides).
- **A2** [confirmed] The scene needs no vehicle; the platform is the subject.
- **A3** [high] The orbit is a campath of 7 waypoints, not a new parametric camera mode. Rejected: a new orbit mechanism in `game.js`. `game.js:10654` already builds a camera from any campath, and Catmull-Rom through points 30 degrees apart is round enough at 16 m.
- **A4** [med] The scene is marked `vehicle: 'none'` (a string, so the existing "vehicle is a non-empty string" test holds), not `null`. Rejected: `vehicle: null` / omitting it, because `tests/attract.test.mjs:26` asserts a non-empty string. `attractRunnable` returns true for it because `ATTRACT_CARS['none']` is undefined (`game.js:10551-10552`).
- **A5** [med] Layer `modern`, appended at the end of the scene list. Rejected: inserting mid-list. The four sibling scenes (#2316 to #2319) all edit this list; appending in landing order avoids conflicts. The tower stands in the modern world (`game.js:2902`, gallery shots use style `original`); implementation verifies it is in the frame.
- **A6** [med] Radius 16 m, eye 6 m above the ground, look point 4 m above the ground (deck about 5.7 m, `plattform.js` stair exit y 5.675). Rejected: a close 8 m orbit, where the roof leaves the frame. Ground height comes from `window.__mm.ground` (`game.js:6088`) at the tower; a one-time measurement, written into the JSON.
- **A7** [high] The camera path needs no per-scene test of its own beyond the generic track tests (`tests/attract.test.mjs:251-310`): duration equals the scene seconds, path parses; the speed test skips scenes without a vehicle track (`tests/attract.test.mjs:298`).

## Consequences

- One loop of the tour gets 8 s longer.
- `vehicle: 'none'` becomes a valid kind; `ATTRACT_ON_ROAD` and the other kind tables ignore it.
- The two lists `SCENE_IDS` in `tests/attract.test.mjs` and the track-file ids must be extended together.

## Landing order

Lands after the intro fixes #2305 to #2308, and sequentially with #2317, #2318, #2319 (order 2316, 2317, 2318, 2319): all four edit `ATTRACT_SCENES` in `attract.js` and the ATTRACT block in `game.js`. Whoever lands later rebases onto the scene list and `attractEntryOk` as they stand then. #2316 introduces `vehicle: 'none'`; if a sibling needs no vehicle too, it reuses the kind.
