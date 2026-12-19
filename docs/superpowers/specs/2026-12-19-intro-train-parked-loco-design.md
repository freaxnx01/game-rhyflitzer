# Intro train scene: hide the parked loco (#2250)

Lands after #2253: both edit `hideAttractVehicles` / `placeAttractScene` in `game.js`; whichever lands second rebases onto the other's lines (a few lines each, no logic overlap).

## Problem

The Intro (attract tour, #2071) `train` scene builds its own loco (`buildTourVehicles` -> `buildLoco()`, `game.js:10395`) and drives it along the track in `data/attract-hochrhein.json`. The game's parked steam loco (`TRAIN.mesh`, built once at `game.js:4887`) stands on the same rails, so the tour loco drives through it.

## Decision (confirmed)

Hide the parked loco while the train scene is placed or playing; show it again as soon as that scene ends or the tour stops. Same idea as the player car (`startAttract` sets `car.visible = false`). No re-routing, no track change.

## Design

- New field `ATTRACT.parkedLoco` (null by default), the mesh we hid.
- `placeAttractScene(scene)`: after its `hideAttractVehicles()` call, if `scene.vehicle === 'train'` and `TRAIN.mesh` exists, set `TRAIN.mesh.visible = false` and remember it in `ATTRACT.parkedLoco`.
- `hideAttractVehicles()`: restore it first (`ATTRACT.parkedLoco.visible = true; ATTRACT.parkedLoco = null`). That function already runs at every exit: next scene placed, scene error, `freeAttractVehicles()` from `stopAttract()` (also mid-scene). So the loco is back after the scene, after the tour stops, and before a run starts (`startRace` and the shift both call `stopAttract()` first), so boarding the loco later finds it visible.
- `window.__mm.attract()` gains `locoShown: TRAIN.mesh ? TRAIN.mesh.visible : null` for the browser test.
- Nothing else sets `TRAIN.mesh.visible` (grep), so no other code fights the flag. The turntable stays visible (the tour loco does not cross it by assumption A3).

## Acceptance criteria

- While the `train` scene plays, the parked loco is not visible; the tour loco is.
- After the scene changes, the parked loco is visible again.
- After the tour stops mid-train-scene (menu left, a run started, Ctrl+Y), the parked loco is visible.
- A scene that is not `train` never hides the parked loco.
- A world without a loco (`TRAIN.mesh` null) runs the train scene without error.

## Assumptions

- **A1** [confirmed] Hide the parked loco during the train scene. Answer: "Hide the parked loco: during the train scene the parked loco is hidden and comes back afterwards, the same way the player car is taken out of the shots. Smallest change."
- **A2** [high] The restore lives in `hideAttractVehicles`, not in a new hook. Rejected: restoring in `stopAttract` and `placeAttractScene` separately. `game.js:10417-10421`, `10434`, `10529-10535` show every scene end and the tour end already pass through it.
- **A3** [high] The turntable at the loco's home stays visible; the tour track only needs the loco gone. Rejected: hiding `TRAIN.table` too. It is a flat ground fixture (`game.js:4888`), not a solid the tour loco visually clips.
- **A4** [high] Exposing `locoShown` on `__mm.attract()` is acceptable test surface. Rejected: reading `TRAIN.mesh` through `__mm.train()`, which does not report visibility (`game.js:6062-6064`).
- **A5** [high] No change to `attract.js` or the JSON: this is pure side-effect code in `game.js`, which `attract.js`'s header says owns the side effects (`game.js:10270-10272`).

## Consequences

- If a future scene also uses `vehicle: 'train'` it hides the loco the same way, by design.
- A hidden loco still has its collision box (`locoBox`), irrelevant: the tour runs only while the menu is up.
