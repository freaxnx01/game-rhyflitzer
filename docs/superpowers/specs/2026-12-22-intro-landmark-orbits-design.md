# Intro: three landmark scenes, a camera glide around each of seven buildings (#2429)

## Goal

Three new attract-tour scenes show off the buildings we modelled ourselves (seven landmarks; the maintainer replaced the Kath. Kirche Bruder Klaus by the Holzbrücke after the scout): **Sisseln** (Fridolinskapelle, Holzhaus
Winkelackerstrasse 10), **Industrie** (LANDI-Turm, DSM-Kamin, DSM-Wasserturm) and **Stein** (Reformierte Kirche, Holzbrücke Stein-Bad Säckingen). In each, the camera glides around one building for 4.5 s, then cuts hard to the next one.

## Design

- **Scenes.** Appended to `ATTRACT_SCENES` after `harvester-field`, in this order, all `vehicle: 'none'`, `layer: 'modern'`:
  `landmarks-sisseln` (9 s), `landmarks-industrie` (13.5 s), `landmarks-stein` (9 s). All seven landmarks are in the modern
  layer; the Reformierte Kirche, the LANDI-Turm and the Wasserturm are gone in 1952 (issue inventory).
- **Data.** Each entry in `data/attract-hochrhein.json` is `shots: [{ seconds: 4.5, camera }]`, one camera-only shot per
  building (#2393 hard cuts). `attractEntryOk` already accepts a `none` scene whose shots have only a camera
  (`game.js:11282-11284`); `placeAttractScene` turns the missing `vehicle` into a null track (`game.js:11394`); the
  camera-only draw path is the `plattform-orbit` one (`aimAttractCamera`, `game.js:11478-11485`). **No `game.js` change.**
- **Orbit.** Like `plattform-orbit` (`data/attract-hochrhein.json:734`): a campath whose points sit on a circle of radius R
  around the building, 30 deg or less apart, each yawed at the building centre and pitched at a look point, `aim` unset.
  Eye height is over the terrain at that waypoint (measured in the browser with `window.__mm.ground`).
- **Framing (scouted).** World coordinates throughout (the GLB `bounds` in `assets/landmarks/index.json` are in another
  frame, offset about +231, -204). R, eye height, look height, start angle and sweep per building are in the plan. The
  start angle and the sweep were chosen from an 8-angle survey of every building on the GPU browser, because several arcs
  put the camera inside a neighbouring roof (chapel at 45 and 90 deg, Reformierte Kirche at 90, 270 and 315 deg). The
  Holzbrücke is a 190 m bridge over a river that is wider than the bridge is long, so its orbit is the arc over the water
  south of it (45 to 135 deg), 22 m high (19 m over the deck at y 3.27, the river bed is at -7.49): the ends of the bridge
  put the camera on the banks, and the north side looks away from the Säckingen Münster, which the south arc shows
  behind the bridge. Towers get a long radius (LANDI 80 m, DSM-Kamin 135 m) so the whole shaft is in frame.
  Reference frames: `docs/ai-notes/2026-12-22-landmark-orbits-scout.webp` (3 frames per orbit: start, middle, end).
- **Seconds.** 4.5 s per orbit, three scenes of 2, 3 and 2 landmarks. Every scene is within `sceneMin` 6 .. `sceneMax` 15
  (`attract.js:31`). The scene's last 0.6 s fade out inside the last shot, as everywhere.
- **Tests.** Node: the scene list, a new test that every orbit sits on its circle and looks at its building, the shot
  seconds, and the existing `EveryTrack` test adapted to camera-only shots (it reads `shot.vehicle`,
  `tests/attract.test.mjs:370`). Browser: each scene plays with no vehicle and the camera stays near the right
  building in every shot.

## Landing order (other Intro issues)

#2399 (Venom valley scene) and #2440 (landscape) also append scenes to `ATTRACT_SCENES`, `data/attract-hochrhein.json`,
`SCENE_IDS` (`tests/attract.test.mjs:7`, compared in exact order) and the tests. Whoever lands second rebases and
**appends after the other's entries**; nobody reorders existing scenes. The list in `attract.js` and `SCENE_IDS` must keep
the same order.

## Assumptions

- **A1** [confirmed] Camera: "glide around each building the way the existing `plattform-orbit` scene circles the Plattform (`vehicle: 'none'`, floating orbit, no car)."
- **A2** [confirmed] Split (the Stein part was changed afterwards, see A14): "3 Szenen nach Ort": three new tour scenes, Sisseln (Fridolinskapelle, Holzhaus Winkelackerstrasse 10), Industrie (LANDI-Turm, DSM-Kamin, DSM-Wasserturm), Stein (Kath. Kirche Bruder Klaus, Reformierte Kirche); each orbit about 4-5 s, hard cuts between buildings within a scene (`sceneMax` 15 s).
- **A3** [confirmed] Scout: "Ja, Scout und Abnahme": scout screenshots of every planned orbit on the GPU browser (3 frames per orbit), one contact sheet, saved as `docs/ai-notes/2026-12-22-landmark-orbits-scout.webp`. The maintainer reviewed it on 2026-12-22 (A13, A14); only the new Holzbrücke orbit (A8) still awaits approval, and the issue is not dispatched before it.
- **A4** [high] No `game.js` change; each scene is `shots` with a camera only. Rejected: one long camera path per scene, because a hard cut needs a new shot (`shotAt`, `attract.js:73`) and the gap between two buildings is hundreds of metres. Evidence: `game.js:11282-11284`, `game.js:11394`.
- **A5** [high] Scene ids `landmarks-sisseln`, `landmarks-industrie`, `landmarks-stein`; `layer: 'modern'`, `vehicle: 'none'`, seconds 9, 13.5, 9. Rejected: a `1952` variant, since the Stein churches, LANDI-Turm and Wasserturm do not exist there (issue inventory).
- **A6** [med] Order: appended after `harvester-field`, Sisseln, Industrie, Stein. Rejected: spreading them between the driving scenes, which needs reordering the list that #2399 and #2440 also edit. Moving them later is a one-line change in `attract.js` and `SCENE_IDS`.
- **A7** [med] Each orbit is a partial arc of 60-90 deg in 4.5 s, not a full circle. Rejected: 360 deg, which would spin at 80 deg/s; the arcs are the ones that kept the camera out of neighbouring buildings in the survey (see Design).
- **A8** [low] The Holzbrücke orbit (centre -1182.4, -83.4, radius 100 m, camera y 22, look y 6, 45 to 135 deg, plan Task 2) is my scouted choice and looks right on the GPU browser, but framing is the point of the issue and only the maintainer can judge it. Awaiting approval of the last row of `docs/ai-notes/2026-12-22-landmark-orbits-scout.webp`; do not dispatch before. Rejected: the ends of the bridge (0 and 180 deg: the camera stands on the deck or the bank), and the north arc (the Münster is behind the camera).
- **A9** [med] The Fridolinskapelle and the Reformierte Kirche are glTF models that load after the world (`game.js:3360`); the Holzbrücke is procedural (`holzbruecke.js`, built with the world). The scenes get no extra skip rule: a scene that plays before a model has landed shows the OSM box for a moment. Rejected: a `runnable` gate on the model, which needs `game.js` changes for a case that rarely shows (the tour starts after the world is up).
- **A10** [high] Reduced motion holds the first frame of the first shot of each scene, as every scene does (`game.js:11432-11433`).
- **A11** [high] The node test `attractTracks_EveryTrack_LastsTheScenesOwnSeconds` throws on a shot without `vehicle` (`parseCamPath(shot.vehicle)`, `tests/attract.test.mjs:370`), so it is adapted to read the shot's camera when there is no vehicle. The existing assertion (track seconds equal shot seconds) stays.
- **A12** [med] The geometry test carries a small table of the seven buildings (world x, z and the ground measured once with `window.__mm.ground`) like `PLATTFORM` (`tests/attract.test.mjs:503`). Rejected: reading the positions from the world file, which the node tests do not load.

- **A13** [confirmed] Approval of the six scouted orbits (chapel, Winkelacker 10, LANDI-Turm, DSM-Kamin, DSM-Wasserturm, Reformierte Kirche), maintainer review 2026-12-22: "Alle 7 so abnehmen", except the Bruder Klaus orbit (A14).
- **A14** [confirmed] Replacement, maintainer 2026-12-22: the Kath. Kirche Bruder Klaus orbit "sieht nicht spektakulär aus"; replace it with an orbit around the Holzbrücke (covered wooden bridge Stein-Bad Säckingen, procedural `holzbruecke.js`, anchor -1182.4, -83.4). The Stein scene is now Reformierte Kirche + Holzbrücke, hard cut.

## Consequences

- The tour grows by 31.5 s per loop (9 + 13.5 + 9) and three scenes with no vehicle follow each other at the end of the modern block, before the cable-car scene.
- The lowest orbit eye is about 3.5 m over the ground; a house or tree that is added later near a building can put the camera inside it again.
- Merge conflicts with #2399 and #2440 are likely in the three shared files (see Landing order); they are resolved by keeping both sets of entries.
- No dependency on another issue's plan.
