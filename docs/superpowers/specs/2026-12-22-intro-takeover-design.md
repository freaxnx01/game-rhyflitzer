# Intro take-over (#2499) - design

A double-click (PC) or double-tap (touch) on the Intro (attract tour, #2071) behind the main menu starts **Cruise** where the tour is: the player gets the scene's vehicle at the tour vehicle's pose, or stands on foot (hovers) at the camera.

## Scope

In scope: the gesture, the take-over of the 19 scenes, the layer carry-over, the return to the menu. Not in scope: a hint that tells players about the gesture, the four-tile menu (#2492), the video renders (#2460).

## What exists

- Tour: `attract.js` (`ATTRACT_SCENES`, `shotAt`, `attractStep`), `game.js` (`ATTRACT` at 11346, `startAttract`/`stopAttract`, `placeAttractScene`, `drawAttractScene`, `applyAttractBand`). The tour's vehicle nodes are `ATTRACT.vehicles[i].node`; the pose last drawn sits in `node.position` and `node.rotation` (`y = -yaw`, `z = pitch`, `x = roll`).
- Run start: `startRace('cruise')` calls `stopAttract()` first (game.js:7528), switches the future layer off, places the car at `P.safe = startPose(mode)` through `resetCar()`, hides `#overlay`. The Cruise button is `SFX.start(); startRace('cruise')` (game.js:7823).
- 1952: `startEra1952()` is `startRace('cruise'); toggleEra()` (game.js:7947). `toggleEra` swaps in the Ente through `switchEraCar` (game.js:10887) and `resetMode` undoes it on the way back to the menu (game.js:10179).
- Player vehicles: cars through `pickVehicle(id)` (no save, game.js:8113) plus `swapInVehicle(id)` when the glTF is ready; plane `seatInPlane(kind)` then `PLANE.st` (game.js:9808), the in-air state precedent is `beamState` (plane.js:62, game.js:5497); helicopter `takeOff` state `FLY` (game.js:6022); on foot `FOOT` + `P` (game.js:6029, `getOut` 6296), hover is `FOOT.hover`.

## Tour vehicle -> player vehicle

| Scene vehicle | Scenes | Player gets |
|---|---|---|
| `car` | sisseln-car | car `hatchback` |
| `sportscar` | sportscar-country | car `etype` |
| `coupe` | coupe-drift | car `coupe` |
| `boxer` | boxer-nitro | car `boxer` |
| `tanker` | tanker-suedspange | car `tanker` |
| `harvester` | harvester-field | car `harvester` |
| `postauto` | postauto-thanks | car `bus` (the Postauto's own glTF, `VEHICLES.bus`; the tour's rear display is not carried) |
| `duck` | duck-1952 | the Ente through the 1952 layer (`toggleEra`), not an extra swap |
| `planes` | planes-rhine | plane `cub` in flight |
| `venom` | venom-action, venom-valley | plane `venom` in flight |
| `heli` | heli-holzbruecke | helicopter in flight |
| `train`, `cablecar`, `none` | train, cablecar-future, plattform-orbit, landscape-views, landmarks-* | on foot at the camera, hover in the air |

All eight car ids are in `ATTRACT_CARS` (game.js:11350) and selectable (`STAND_IN_IDS` is only `compact`, carselect.js:31), so every drivable tour vehicle exists as a player vehicle. Their models are loaded: a scene runs only when `gltfState(id) === 'ready'` (`attractRunnable`).

## Behaviour

1. **Gesture.** Two `click` events on the free scene area within 350 ms and 40 px. Free area = the event target is `#overlay`, `.start` or `.mid` itself (the band between logo and button bar; `.logo`, `.tags`, `.bar`, `.foot`, buttons, links, `.slot` are not free). Ignored while `#cruisebtn` is disabled. `click` is used so the gesture is over before the overlay hides; the trailing `dblclick` that would reach `#gl` (beam, game.js:10728) is blocked by setting `BEAM.t`.
2. **When.** Phase `play` and `out`: take over from the scene as drawn. Phase `dip`: the scene that is about to play, if it is already placed (`ATTRACT.scene` and `state.placed`), from its first pose; otherwise the tap is ignored. Ignored while the loading still covers the tour (`stillsCover()`).
3. **Snapshot first, then start.** `startRace('cruise')` destroys the tour, so a snapshot is taken before it: scene, vehicle kind, pose (x, y, z, yaw without slip, pitch, roll), speed (distance of two track samples 0.1 s apart, 0 in reduced motion), camera position and direction, layer.
4. **Start like the button.** `SFX.start()`, `startRace('cruise')`; no extra toast, music as usual (`RADIO.tick()` is in `startRace`).
5. **Layer.** 1952: `toggleEra()` after `startRace` (as `startEra1952`). Future: `setFuture(true)` after `startRace`, mode stays `cruise`. Modern: nothing.
6. **Cars.** `pickVehicle` + paint (`ATTRACT_PAINTS` where the car is paintable) + `swapInVehicle`, remembered in `TAKE.carBefore` and not saved. Pose: `P.x, P.z, P.th`, `P.y = WV.groundAt(x, z, pose.y)` (the tour's y is the bridge-deck hint), speed along the heading clamped to `drive.top`, no slip, trailer straight (`resetCar` does that). `P.safe` stays the normal Cruise start.
7. **Plane.** `seatInPlane(kind)`, then `PLANE.st = { x, z, y, th, v, vy: 0, pitch, roll, throttle: 0.6, ground: false, stalled: false }` and `syncPlaneP()`; `v` from the tour but at least `cfg.vFull` and at most the model's own top speed, pitch and roll clamped to `cfg`. No stall in the first seconds with hands off.
8. **Helicopter.** `FLY.on = true`, `v = min(speed, HELI.top)`, `u = vy = pitch = roll = 0`, `assist = null` (no take-off climb). If `flyAllowed` says no, fall back to on foot.
9. **On foot.** `FOOT` as `getOut` sets it, `FOOT.car` = the car's Cruise start pose, `P.x/z` = camera, `P.y = camera.y - WALKER.eye`, `P.th` and `FOOT.pitch` from the camera direction; `FOOT.hover` when the feet are more than 3 m over `WV.groundAt`. `R.walked = true`; toast `footHover`/`footWalk`.
10. **Back to the menu.** `resetMode` gives the saved car back (`TAKE.carBefore`, only if the car is still the taken one), as the era does.
11. **Mobile.** `touch-action: manipulation` on `#overlay` stops the double-tap page zoom (pinch stays). Taps on buttons never count, and a first tap on the free area followed by one on a button is not a gesture.

## Assumptions

- **A1** [confirmed] Scenes without a drivable vehicle (train, cable car, Plattform orbit, landscape, landmark scenes) -> "Zu Fuss / Schweben dort": the player starts on foot at the camera position, in the air in hover mode. Maintainer answer 2026-12-22: "Zu Fuss / Schweben dort".
- **A2** [confirmed] Scenes with a drivable vehicle -> the player gets that vehicle at the tour vehicle's current pose (as far as it exists as a player vehicle; the table above maps tour vehicle to player vehicle from the code). Maintainer answer 2026-12-22.
- **A3** [confirmed] The scene's time layer carries over (Duck -> 1952, cable car -> future). Maintainer answer 2026-12-22.
- **A4** [confirmed] Implementation route "Issue + Enrich + Pipeline". Maintainer answer 2026-12-22.
- **A5** [high] Every drivable tour vehicle exists as a player vehicle (table). Rejected: dropping the Postauto scene from the feature. `game.js:11350`, `game.js:3982` (`bus`), `carselect.js:31`.
- **A6** [high] The Ente comes through the 1952 layer, not a second swap. Rejected: `pickVehicle('duck')` on its own (the layer would not follow). `game.js:7947`, `game.js:10887`.
- **A7** [high] `touch-action: manipulation` on `#overlay` is the zoom fix. Rejected: `user-scalable=no` (blocks pinch for everyone). `index.html:3`, `index.html:219` (no `touch-action` today).
- **A8** [med] The taken car is a session choice, not saved; it goes back at the menu. Rejected: saving it as the player's car (a double-click would rewrite the stored choice). `game.js:8113` (`pickVehicle` without `saveChoice`), `game.js:10179`.
- **A9** [med] Future carries over by `setFuture(true)` after `startRace('cruise')`; mode stays Cruise. Rejected: mode `future` (its own start pose and ribbon tour, `game.js:7482`). `FUTURE.on` is read next to `R.mode === 'future'` at `game.js:1986`, `1999`; `1881` (the ribbon) needs a look.
- **A10** [med] A car keeps the tour's momentary speed along its heading (clamped to `drive.top`), no slip. Rejected: a standing start (the picture would stop dead under the player's hands). Reduced motion: speed 0.
- **A11** [med] Plane and helicopter take over in flight, no stall: plane speed at least `vFull`, throttle 0.6 (`BEAM.throttle`), helicopter without the take-off climb. Rejected: landing or a stand start. `plane.js:61-64`, `game.js:5497`, `game.js:6022`.
- **A12** [med] On foot: eye height `WALKER.eye` under the camera, hover above 3 m over the ground, the car stays at the Cruise start (R or J ends the walk; getting in is `footTooFar` from afar). Rejected: moving the car to the camera. `foot.js:3`, `game.js:6027`, `game.js:6296`.
- **A13** [med] Dip: use the placed scene about to play, else ignore the tap; also ignored while the loading still covers the tour. Rejected: always ignore (a dip lasts 0.5 s and more, a dead double-click reads as broken). `attract.js:118-126`, `game.js:11384`.
- **A14** [confirmed] Gesture: two `click`s within 350 ms and 40 px on a free spot of the menu (see A17); own counter for mouse and touch, not `dblclick`. Rejected: `dblclick` alone (iOS) and `pointerdown` (the hidden overlay lets the second tap through to `#gl`, which beams). The map's 300 ms / 30 px (`game.js:10715`) is a bit tight for a thumb on a phone.
- **A15** [med] `P.safe` stays the normal Cruise start. Rejected: the take-over pose (J and R would then cheat a bridge deck: "safe spots are never on a bridge", `game.js:5590`).
- **A16** [med] Start like the button: `SFX.start()`, no extra toast, no new strings. `game.js:7823`, `game.js:7528`.
- **A17** [confirmed] Free area with the four-tile menu (#2492, on `main`): everything but the controls. Maintainer answer 2026-12-23: "Alles ausser Kacheln/Buttons" -- every spot of the Intro picture that is not an interactive control (tiles, buttons, links, inputs, the logo text, the open slot/panel content) takes the double-click/double-tap; on a phone that is mainly the area above and between the tiles. In code: a click is free unless its target or an ancestor matches `TAKEOVER_CONTROLS` (game.js: `button, a, input, select, textarea, summary, label, [role=button], [role=switch], .logo h1, .edition, .slot, .subrow, #loadbox`). A touch tap close to a control is snapped onto it by the browser's touch adjustment, so it counts as the control's.

## Consequences

- The menu overlay lies over the tour: every spot that is not a control takes the gesture (A17); taps on the logo text, the tiles, buttons, links and the text slot do nothing but their own action.
- `touch-action: manipulation` also removes the double-tap zoom everywhere on the menu.
- The tour does not resume where it was: back at the menu it starts again from scene 1.
- Landscape and Plattform cameras above 150 m over the ground are pulled down by `clampHover` (`game.js:6524`) on take-over.
- On foot the walker starts away from the car; `R`/`J` bring the car back.
- Plane and walk starts set `R.planed` / `R.walked` for Cruise statistics.
- Nothing tells players about the gesture. A hint (menu tip, FAQ line, key help) is a follow-up.

## Tests

- node `--test` (`tests/attract-takeover.test.mjs`): the table covers every scene vehicle, the tap counter, the phase rule, the speed from two samples.
- Browser (`tests/test_attract_takeover.py`, GPU browser only): car scene, Ente/1952, plane, foot hover, dip tap, tap on a button does nothing, no beam after the gesture, touch double-tap. Foreground, only this file.
