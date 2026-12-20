# Intro: the Rhy Boxer at top speed with nitro flames (#2319)

Status: draft 2026-12-20. Issue #2319, Intro/attract tour (#2071). One of four new Intro scenes (#2316-#2319).

## Problem

The Intro has no scene that shows speed. Wanted: the **Rhy Boxer** (`boxer.js`) at top speed on a long straight, the
**nitro flames visible** the whole scene.

## Design

- **New scene** `{ id: 'boxer-nitro', vehicle: 'boxer', layer: 'modern', seconds: 7 }`, last of the modern group (after
  `sportscar-country`, `attract.js:17`). `'boxer'` joins `ATTRACT_ON_ROAD` (`attract.js:28`) so the pose is snapped to
  the road like the other cars (#2251).
- **Model:** `ATTRACT_CARS.boxer = 'boxer'` (`game.js:10463`). `wantTourModels` (`game.js:10490`) then fetches
  `assets/boxer.glb`, and `attractRunnable` (`game.js:10546`) skips the scene until it is ready, as for every car.
  No paint entry in `ATTRACT_PAINTS`: the Boxer's livery is fixed (`boxer.js:13`, `paint: false`).
- **Flames:** the tour car is a clone (`buildTourCar`, `game.js:10586`) and does not touch the player's global `flames`.
  A new `buildTourBoxer` adds its own cones with the player's recipe: `addFlames(exhaustSpots(box, ...))`
  (`game.js:3789`, `exhaust.js:12`), with `addFlames` getting a target group (default `flames`, so the player is
  unchanged). The group is stored in `userData.nitro`, visible for the whole scene. `drawAttractScene`
  (`game.js:10683`) flickers each cone's `scale.y` like the player's (`game.js:6642`); the existing `userData.flame`
  line would scale the group vertically, so it is not reused.
- **Track:** the eastbound A3 carriageway, road id `4310256` in `data/world_hochrhein.json`: one 850 m dead-straight
  segment (heading 55.1 deg, from (2180.1, 2096.0) to (2666.5, 2793.5)). The scene drives 700 m of it, from 60 m to
  760 m along the segment, 3.5 m right of the centreline (w 14 m / 4, the right lane, as #2251). Speed 95 m/s
  (`boxer.js:15`, `drive.topNitro`): 700 m / 95 = 7.37 s, so the car never stops before the 7 s scene ends.
  The profile heights (y hints) are 33.0, 35.5, 38.8 m (`zp`, 4 m spacing: indices 171, 258, 346).
- **Camera:** a follow rule (`aimAttractCamera`, `game.js:10708`), low behind the car and slightly right of it:
  `back 6.5, up 1.0, side 0.8, look 0.7`. The camera keeps the car's heading, so the exhaust cones (tail, about 2.3 m
  behind the car origin) stay near the middle of the picture. Reduced motion keeps its fixed first-pose shot.
- **Debug hooks:** `__mm.attract().nitro` (cones visible) and `__mm.attractDraw(t).flame` (the first cone in
  normalized device coordinates `[x, y, z]`), read-only, for the tests.

## Assumptions

Accept-low policy: off. No `[low]` item.

- **A1** [confirmed] Which straight: "A3 near Sisseln": the motorway straight near Sisseln.
- **A2** [confirmed] Camera: "Low chase from behind": low behind the car, slightly offset, so the exhaust nitro flames
  stay in the middle of the picture the whole time.
- **A3** [confirmed] Speed: top speed with nitro (`boxer.js` `drive.topNitro` 95), nitro flames visible the whole scene.
- **A4** [high] The Boxer is a new vehicle kind `boxer`, not a reuse of `car`/`sportscar`. Rejected: a flag on
  `sportscar`. `ATTRACT_CARS` (`game.js:10463`) is a plain kind -> model map and `buildTourVehicles` branches per kind.
- **A5** [high] Flames are cones as on the player's car, not a new effect. Rejected: a glow sprite or particles.
  `game.js:3789` already builds them from the model's body box, and the issue says "visible nitro flames".
- **A6** [med] "Near Sisseln" is road `4310256`, the dead-straight 850 m stretch about 2 km south-east of the Sisseln
  station (1940.5, 539.0, `world_hochrhein.json` anchors). Rejected: the carriageway `827816284` about 1 km from the
  station: it curves 18 to 43 deg over the first 300 m, and a `motorway_link` merges from x 1627 on, which breaks the
  right-lane check of `tests/attract-lane.test.mjs` (measured: 7 of 81 samples off lane). A straight that is exact
  beats a closer one that bends.
- **A7** [med] The right lane (+3.5 m), not the left overtaking lane. Rejected: left lane at -3.5 m. The lane test
  (`tests/attract-lane.test.mjs:15`, share 0.18 to 0.35) accepts the right lane only and the other four car scenes use it.
- **A8** [med] Scene id `boxer-nitro`, 7 s, last in the modern group, so it plays after `sportscar-country`. The scene
  list order inside a layer is the playing order (`attract.js:44`); siblings #2316-#2318 append theirs before it.
- **A9** [med] Camera numbers `back 6.5, up 1.0, side 0.8, look 0.7` are a starting point from the geometry (cone
  centre about 4.2 m ahead of the lens, 0.7 m below the aim point), checked by the NDC test: `|x| < 0.3`, `|y| < 0.45`
  at 0 to 7 s. If the test fails, tune these four numbers, nothing else.

## Consequences

- The Intro loop is 7 s longer, and `assets/boxer.glb` is fetched at the menu even if the player never picks the Boxer.
- `GLTF_CARS.boxer` is shared with the player's Boxer: a repaint would hit both, but the Boxer's livery is fixed, so
  the tour needs no `paintTourClone`.
- The scene sits in the motorway's `modern` layer only (`modern: true` roads), as the other car scenes.

## Landing order

#2316-#2319 all touch `attract.js` (`ATTRACT_SCENES`), `tests/attract.test.mjs` (`SCENE_IDS`) and the `ATTRACT` block of
`game.js`. This one **lands after the intro fixes #2305-#2308 and sequentially with its siblings, in the order
2316 -> 2317 -> 2318 -> 2319**. Rebase on `main` first; append `boxer-nitro` and its test id after whatever scenes
are already there (the `SCENE_IDS` list and the test name `NineScenes` may then hold more entries).
