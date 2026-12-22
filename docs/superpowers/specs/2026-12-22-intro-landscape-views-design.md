# Intro: a landscape scene with wide views from hilltops and a valley (#2440)

## Goal

A new Intro scene `landscape-views`: no vehicle, 15 s, three hard-cut drone shots that show the landscape (forest, fields,
hills, brook) from three points, two of them up on a hill with a wide view and one in a valley. The tour so far shows
vehicles; this scene shows the country they drive through.

## Design

- **Scene.** `{ id: 'landscape-views', vehicle: 'none', layer: 'modern', seconds: 15 }`, appended at the end of
  `ATTRACT_SCENES` (`attract.js:9-24`), so it plays last in the modern block, before the cable car. `sceneMax` is already 15
  (`attract.js:31`); no change to the scheduler.
- **Shots.** The entry in `data/attract-hochrhein.json` carries `shots: [{ seconds, camera }]`, no `vehicle`, no entry-level
  camera, exactly the form of the `coupe-drift` entry (#2393) minus the car. `attractEntryOk` already accepts a shots entry
  without vehicle when the scene's vehicle is `'none'` (`game.js:11282-11284`), `tourVehiclesFor` returns no vehicles for
  it (`game.js:11336`) and `drawAttractScene` switches the camera per shot (`game.js:11431-11441`). **No game.js change.**
- **Camera.** Each shot is a two-point campath (`speed` 8, `ease` 0, second point `dt` 5), a slow drone drift of about
  50 m, 40-80 m above the ground, pitched 10-17 degrees down so that more land than haze is in the frame. `y` is absolute
  world height = ground at the point (read in the browser with `__mm.ground`) + the clearance below. The camera does not
  follow the ground by itself, so the clearance is guarded by tests (node against `terrain_hochrhein.mmh`, browser against
  `__mm.ground`).
- **Seconds.** 3 shots x 5 s = 15 s.
- **Light.** The sun stands in the north-west (`game.js:3433`). Slopes facing it are lit; looking into it makes the slope in
  front dark. The picked directions look away from or across the sun.

### The three viewpoints (scouted 2026-12-22, GPU browser, full profile; Hotzenwald dropped by the maintainer)

Contact sheet: `docs/ai-notes/2026-12-22-landscape-scout.webp` (3 frames per shot: start, middle, end; it still shows the dropped Hotzenwald hill as viewpoint 2, the sheet numbers are not the scene's shot order; the frames show the first 3.75 s of each move, the shipped drift runs 5 s along the same line). Game coordinates
(x east, z south, y up), yaw in degrees (0 = east, 90 = south), ground = `__mm.ground`.

| # | Place | Start (x, z) | Ground y | Clearance | Yaw / pitch | End (x, z, yaw) | Reason |
|---|---|---|---|---|---|---|---|
| 1 | Jura ridge in the south, looking NW over the Fricktal | 280, 5500 | 394.4 | 75 m (y 469.4) | 262 / -16 | 328, 5486.7, 272.7 (y 466.6) | the highest point of the area (ground y 413 at the summit), fields, a winding road and wooded ridges below |
| 2 | Knoll south of the Sisslerfeld, looking SSE | 200, 2740 | 213.1 | 70 m (y 283.1) | 112 / -15 | 184, 2782.7, 112 (y 286.5) | fields, a country road, a wooded slope; the lit side of the hill |
| 3 | Meadow valley south of Sisseln, looking NE along the brook | 320, 1840 | 81.2 | 40 m (y 121.2) | 315 / -10 | 357.3, 1802.7, 315 (y 112.1) | the valley example: meadows, a forested slope on the right, a brook, the Sisslerfeld in the distance |

Picked from a terrain search over `data/terrain_hochrhein.mmh` and the land cover of `data/world_hochrhein.json` (local
heights with 400 m clear drop and the most nature within 400 m, viewshed with at most 2 % buildings; valleys with walls on
both sides and open along the axis). The drift end points are the scouted ones scaled by 5/3.75 so the drift speed stays about 10 m/s; the end heights come from the terrain file plus the scouted browser offset and clearance (minimum clearance 73.3 / 70.0 / 39.8 m). Dropped: the Hotzenwald hill (520, -2140), mostly haze. Reserves, not scouted by picture: valley (1360, -1680, ground y 84, looking ESE, 73 %
forest), hill (-760, 1780, ground y 166, looking NE), hill (-3920, 2340, ground y 298, the highest inside the area, west).

## Assumptions

- **A1** [confirmed] Who picks the viewpoints: "Enrich schlägt vor": the enrich run finds 3-4 viewpoints in the terrain itself (hilltops with a wide view over the Rhine valley / Fricktal and at least one valley), prefers a lot of nature (forest, fields, hills) over built-up areas and presents them in scout screenshots; the maintainer picks from them.
- **A2** [confirmed] Camera scout before dispatch: "Ja, Scout und Abnahme": scout screenshots on the GPU browser (3 frames per candidate shot), one contact sheet labelled per viewpoint, saved as `docs/ai-notes/2026-12-22-landscape-scout.webp` in the docs PR; the viewpoint and framing choice (A10) was then approved by the maintainer (see A10).
- **A3** [confirmed] Maintainer's wish: "die Landschaft zeigen, vor allem viel Natur oben auf den Hügeln oder in einem Tal, wo man auch schöne Weitsicht hat, … von mehreren Punkten aus."
- **A4** [high] The scene is camera-only: `vehicle: 'none'` and an entry of `shots`, no new scene kind. Rejected: a drone or dummy vehicle to follow. `attractEntryOk` (`game.js:11282-11284`) and `tourVehiclesFor` (`game.js:11336`) already handle exactly this, `plattform-orbit` is the vehicle-less precedent (`attract.js:20`) and `coupe-drift` the shots precedent.
- **A5** [high] Only data, scene entry, tests and the CHANGELOG change; `game.js` stays as it is. Rejected: a per-scene option for fog or camera height. The shot switch, the hard cut and the reduced-motion hold (shot 1 at its first frame, `game.js:11433`, `game.js:11479`) already exist.
- **A6** [confirmed] Three shots of 5 s each. Maintainer, after the scout (2026-12-22): "Ohne Hotzenwald, 3 Punkte". Rejected: 4 shots of 3.75 s (the first plan) and raising `sceneMax` above 15 (every scene's bound moves, `tests/attract.test.mjs:291`).
- **A7** [med] Each shot is a slow drone drift (about 50 m in 5 s, 40-80 m above the ground, 10-17 degrees down). Rejected: static cameras, because the scouting frames of a still view show no depth, and an orbit around one landmark, which is #2429's scene.
- **A8** [med] The game's fog stays as it is: the "original" style fades the view out between 320 m and 1400 m (`game.js:4364`), so the far views end in the haze with the backdrop band above it, as the contact sheet shows. Rejected: a tour-only fog override, which would be new game.js state to set and restore per scene and would draw far more terrain on weak devices. If the maintainer finds the haze too strong, the override is the follow-up.
- **A9** [med] The scene is appended at the end of `ATTRACT_SCENES`, so it is the last modern scene, between the harvester and the cable car. Rejected: a place near the start (the coupé opens the tour on purpose, #2393) and reordering other scenes. The order inside a layer group is the list order (`attract.js:48-52`).
- **A10** [confirmed] The three viewpoints of the table above, in this order (high Jura view, mid-height knoll, valley). Maintainer, after the scout (2026-12-22): "Ohne Hotzenwald, 3 Punkte" - the Hotzenwald hill is dropped, the other three stand as scouted. The implementer takes the coordinates as given and does not re-tune them.
- **A11** [high] A camera 40-80 m above the ground cannot end under the terrain: the node test checks it against the terrain height file and the browser test against `__mm.ground`, both with a floor of 25 m (the lowest shot is at 40 m). The path `y` is absolute (`placeAttractCamera`, `game.js:11493`).
- **A12** [med] The scout used the full graphics profile (`?gfx=full`). The light profile (weak devices, iOS) pulls the fog in to 0.6 of the distance (`gfxprofile.js:9`), so the same scene looks hazier and less wide there. Accepted, the scene is not tuned per profile.

## Consequences

- The tour loop gets 15 s longer, and the hilltop shots draw a wide piece of terrain and forest at once; on a weak device this may be the heaviest scene (watch it next to #2200's load work).
- Landing order with #2399 (Venom valley scene) and #2429 (landmark orbits): all three append a scene to `ATTRACT_SCENES`, to `data/attract-hochrhein.json` and to `SCENE_IDS` in `tests/attract.test.mjs:7` (an ordered comparison with the scene list, `tests/attract.test.mjs:23`). The plan appends its id **at the end of whatever list it finds**, never reorders others; whoever lands second rebases and appends. No plan depends on another.
- `attractTracks_EveryTrack_LastsTheScenesOwnSeconds` (`tests/attract.test.mjs:364-374`) reads `shot.vehicle` for every shots entry; the first vehicle-less shots entry makes it throw. The plan changes it to read the shot's camera when there is no vehicle. If #2399 or #2429 add the same kind of entry first, this edit is already there.
- The foreground trees on shaded slopes render dark in the scout frames (shots 1 and 3); this is the existing tree look, not touched here.
- Discoveries, not acted on: looking east from the Jura summit (280, 5500) shows a hard-edged flat cream polygon in the backdrop band (scout frame, not part of the scene); the GPU browser lost its page 4 of 8 times on a full-profile load during the scout, also before any camera moved, so it is not caused by this scene's views.
- No dependency on another issue's plan.
