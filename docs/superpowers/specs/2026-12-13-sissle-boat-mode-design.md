# Boat mode: ride the Sissle from Eiken down to the Rhine (#1926)

## Intent

A new start-screen mode. The player sits in a small motorboat on the Sissle next to Eiken. The current carries the boat downstream through the Sisslerfeld and Sisseln, under the bridges, until the Sissle flows into the Rhine. Reaching the Rhine ends the ride with a result. The mode is a calm way to see the valley from the water. It joins the other "ride something" experiences (the Super Cub #1430, the cable car #581).

## What the world already has (measured 2026-12-13)

- **The map reaches Eiken.** `world.js` `VILLAGES` has `EIKEN` at (1696.8, 2139.8), inside the map since the south extension (#47).
- **The Sissle** is in `data/world_hochrhein.json` `streams`, `name: 'Sissle'`, `w: 12`. It comes as 5 segments in downstream order: 15, 30, 3, 14 and 158 points. They start near Frick (4777.1, 4962.9) and end at the Rhine (1139.1, -364.1), about 7.9 km in total. Each gap between two segments is 5-13 m. The pipeline cuts a stream where its ribbon would touch a non-bridge road (`pipeline/world_water.py` `_cut_from_roads`), so the gaps are culverts under road embankments.
- **Eiken's nearest Sissle point** is (2076.5, 1896.1), 451 m from the village label. From there to the Rhine the course is about 3.4 km.
- **Streams are drawn as ribbons on the terrain:** `ribbonGeo(st.pts, st.w / 2, 0.02, 6, true)` in `game.js` (around line 2535), at `terrainH + 0.02`. That is `WV.heightAt` + 0.02. Under a bridge the terrain is the creek bed (the DEM shows the bed), so water on `heightAt` runs under the deck.
- **The pattern to copy:** the Super Cub has pure rules in `plane.js` (no three.js, no DOM, `node --test`), a mesh in `planemesh.js`, the state object `PLANE` in `game.js`, a fixed step `stepPlaneMode(dt)`, `syncPlaneP()` to mirror its pose into `P`, and the debug hooks `__mm.plane()` / `__mm.planeSim(secs, hold)`.
- **Modes:** `startscreen.js` `MODES`, `game.js` `MODE_BTN`, the buttons in `index.html` (`#futurebtn` at line 813), `startRace(mode)`, `modeKey()`, `renderOverlay()`. The future tour is gated on `FUTURE_ON` (`game.js:7097`).

## Goals

- A **Boat** button on the start screen (Hochrhein only) starts the ride. `?mode=boat` preselects it.
- The boat starts on the Sissle at Eiken, facing downstream, and the current moves it without input.
- W/↑ = motor ahead, S/↓ = brake and slow reverse, A/D/←/→ = steer. R puts the boat back at the start and restarts the clock.
- The boat cannot leave the water. Bumping a bank slows it and counts a bump.
- The boat passes under every bridge and through every culvert on the course.
- Reaching the Rhine ends the ride. The result shows the time and the bank bumps, plus the best time (localStorage).
- English and German strings.

## Non-goals

- Riding on in the Rhine. The ride ends at the mouth.
- Other streams, other regions, generated worlds.
- Multiplayer and touch controls (on touch the existing keys mapping applies, nothing new).
- Modelled culvert tunnels, rapids or splash particles.
- Changing the stream data, the pipeline or the world fingerprint.

## Anti-goals

- The boat ends up on dry land, on a road, or on a bridge deck.
- The world build changes in any way. `tests/test_world_fingerprint.py` must stay green without re-recording.
- The world internals (`terrainH`, `streamH`, `STREAM_GRID`) are used outside the `#1802 world build` region. The boat uses `WV` only, and `L.streams` (loaded data, as the map drawing already does).

## Approaches

1. **Course frame (chosen).** Join the Sissle segments into one centre-line course. The boat lives in course coordinates: `s` = arc length along the course, `d` = lateral offset from the centre line (clamped to the channel), `psi` = heading relative to the local course direction, `v` = speed through the water. World x/z/heading come from the course. Staying in the water and passing under bridges then hold by construction. Culvert gaps are straight course pieces. Pure and easy to test in node.
2. **Free x/z with channel collision.** The boat moves freely and is pushed back when it leaves a 12 m corridor around the stream. Rejected: bends and the culvert gaps need collision against a polyline corridor. A boat can snag on a mitred corner, and staying in the water becomes a tuning problem instead of a guarantee.
3. **On rails (no steering).** The boat follows the centre line, and the player only sets the speed. Rejected: no play at all. The issue asks for boat physics and controls.

## Design

### `boat.js` (new, pure, `node --test`)

- `BOAT` constants: `current: 1.5` m/s (the flow), `accel: 3` m/s², `vMax: 9` m/s ahead through the water, `vBack: -2` m/s, `drag: 0.4` 1/s, `brake: 4` m/s², `turnRate: 1.2` rad/s at full steer (scaled by `min(1, (|v| + current) / 3)` so a still boat turns slowly), `psiMax: 1.3` rad, `halfBeam: 1.0` m, `bankLoss: 0.5` (speed kept after a bank bump), `bumpCooldown: 0.6` s, `draft: 0.15` m (hull floats this far above the water surface's drawn height), `finishBand: 8` m, `gapLift: 0.02` m.
- `sissleCourse(streams, mouthHint)`: filter `name === 'Sissle'`, chain the segments by nearest endpoints (reverse a segment if its end is the nearer one), and orient the chain so it ends at the endpoint nearer `mouthHint`. Returns `{ pts, cum, hw, gaps }`. `cum` is the cumulative arc length per point. `hw` = `w / 2`. `gaps` lists the `[s0, s1]` arc-length intervals of the straight joins between segments. Returns `null` when there is no Sissle.
- `courseHeights(course, heightAt)`: returns a new course with `ys`, the water height per course point = `heightAt(x, z) + gapLift`. Only the original stream points are sampled. A gap join adds no points of its own, and `courseAt` interpolates linearly between neighbouring points. So inside a culvert gap the height runs straight from one stream end to the next and never climbs the road embankment above it.
- `courseAt(course, s)` → `{ x, z, tx, tz, y }`: position, unit tangent, height (linear in the segment). `s` is clamped to `[0, length]`.
- `startS(course, point)`: arc length of the course point nearest `point` (Eiken).
- `boatInput(keys)` → `{ throttle: -1..1, steer: -1..1 }` from KeyW/ArrowUp, KeyS/ArrowDown, KeyA/ArrowLeft, KeyD/ArrowRight.
- `stepBoat(state, input, course, dt)` → new state (pure, no mutation): `v` toward the throttle target (accel / brake / drag), `psi += steer * turnRate * scale * dt` clamped to `±psiMax`, ground speed along the course `ds = (current + v * cos psi) * dt`, across `dd = v * sin psi * dt`. `d` is clamped to `±(hw - halfBeam)`. Hitting the clamp sets `v *= bankLoss`, `psi *= 0.5`, and counts `bumps + 1` (with the cooldown). `s` is clamped at 0 (no going upstream past the start of the course). `t += dt`. `finished = s >= length - finishBand`.
- `boatPose(state, course)` → `{ x, z, y, th }`: course point + normal × `d`, `y` + `draft`, `th = atan2(tz, tx) + psi`. Same frame as the car (x east, z south, `th` 0 = +x).
- `boatResult(state, best)` → `{ t, bumps, best: min(best ?? Infinity, t), record: t < (best ?? Infinity) }`.

### `boatmesh.js` (new)

`buildBoat()` builds a three.js group: a 4.2 m × 1.7 m aluminium jon-boat hull (flat bottom, low sides, square transom), a small outboard motor on the transom, and a bench with a seated figure built from the same simple primitives as the other low-poly props. It uses `MeshStandardMaterial` like `planemesh.js`. The group's origin is at the waterline mid-hull, with the bow along +x.

### `game.js`

- `BOAT_ON = REGION.id === 'hochrhein' && !REGION.generated && !!BOAT_COURSE`. `BOAT_COURSE` = `sissleCourse(L.streams, [SISSELN.x, SISSELN.z])` with heights from `courseHeights(course, WV.heightAt)`, built once after the world (where `L` and `WV` exist). The Sisseln `VILLAGES` entry is the mouth hint.
- State `BOAT = { on: false, st: null, car: null, group: null, cam: null }`. The parked car's pose is kept like `PLANE.car`.
- `startRace('boat')` → `startBoat()`: park the car, show the boat group, `st = { s: startS(course, EIKEN), d: 0, psi: 0, v: 0, t: 0, bumps: 0, bumpT: 0, finished: false }`, `R.state = 'racing'` (no countdown), and set the HUD mode line via `modeKey()` → `'modeBoat'`.
- The fixed-step loop: when `BOAT.on`, run `stepBoatMode(dt)` instead of the car step (same switch point as `stepPlaneMode`). Then `syncBoatP()` mirrors the pose into `P` like `syncPlaneP()`. The car mesh is hidden the same way the plane mode hides it.
- When `finished`: `endBoat()` → `R.state = 'finished'`, `SFX.finish()`, `trackModeEnd('finished')`, `R.last = { mode: 'boat', t, bumps }`, store the best time under `mm.best.boat`, then show the overlay with the boat result text.
- R (`resetCar` path) in boat mode → `boatToStart()`. Leaving to the start screen (`resetMode`) → `endBoat(false)` puts the car back, like `endPlane()`.
- Chase camera: behind and above the boat (8 m back, 3 m up), looking at the bow, smoothed like the plane's `PLANE_CAM`.
- Debug hooks: `__mm.boat()` → `{ on, s, d, v, t, bumps, finished, length, x, z, y, water }` (`water` = course height at `s`), and `__mm.boatSim(secs, hold)` like `planeSim`.

### UI and strings

- `startscreen.js`: `MODES` gets `'boat'` at the end. `modeTextKey('boat')` → `'boatIntro'`. `'boat'` is never restored as the last mode (like `future`), and it needs the viewpoints gate (Hochrhein only, the same gate `future` rides).
- `index.html`: `<button id="boatbtn" class="btn" type="button" disabled data-i18n="boat">Boat ride</button>` after `#futurebtn`. Hidden when `!BOAT_ON`. `MODE_BTN.boatbtn = 'boat'`. `body.boat #tr` keeps the clock (the timer shows).
- `strings.js` en/de: `boat` "Boat ride" / "Bootsfahrt", `modeBoat` "Sissle boat ride · ${r}" / "Bootsfahrt auf der Sissle · ${r}", `boatIntro` (start at Eiken, ride the current down to the Rhine, W motor, S brake, A/D steer, R back to the start), `boatFinishedText(t, bumps, best, record)`, `boatStart` toast.
- CHANGELOG `[Unreleased]` entry for the player.

### Tests

- `tests/boat.test.mjs` (node): course chaining and orientation (reversed segment input), gap interpolation, `courseAt` clamping, `startS`, `stepBoat` current-only drift, throttle, bank clamp and bump counting with cooldown, finish, `boatPose` heading, `boatResult` record.
- `tests/startscreen.test.mjs`: the `MODES` order assertion gets `'boat'` at the end. This is a deliberate spec change, not a test bent to green. Plus `startModeFrom('?mode=boat', …)` with and without viewpoints, and `lastModeFrom` never restoring `boat`.
- `tests/test_boat_mode.py` (Playwright, foreground): `?mode=boat`, start, assert `__mm.boat()` is on near Eiken's course point. `boatSim` with no keys → `s` grows and `y` stays within 0.5 m of `water + draft`. `boatSim` holding KeyD for 10 s → `|d| <= hw - halfBeam` and `bumps >= 1`. `boatSim` holding KeyW until finished → the result overlay is visible and `R.last.mode === 'boat'`. No page errors.

## Left to the builder

- The exact hull shape and colours, within the size above.
- Wake or bobbing cosmetics (optional, small).
- The engine voice: reuse the car engine sound fed by the boat's speed (`P.vx`/`P.vz` via `syncBoatP`) unless that sounds wrong. Then mute the engine and keep only the horn.
