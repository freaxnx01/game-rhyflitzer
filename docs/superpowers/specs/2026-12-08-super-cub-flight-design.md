# Flying the Super Cub from Schupfart (#1430): design

## Intent

At Flugplatz Schupfart (LSZI) a small high-wing taildragger, a **Piper PA-18 Super Cub** look-alike built in code
(the user's choice: the classic glider tug of the Segelfluggruppe), stands on the apron. The player drives or walks up,
presses <kbd>E</kbd>, taxis onto the grass runway, opens the throttle, lifts off, flies over the Hochrhein and Tafeljura
and lands again. Playful, not a simulator: a stall drops the nose and recovers by itself, the wings level themselves
when the keys are let go, and a crash just puts the plane back on the apron.

## Design

### Runway and stand: measured from OSM, in game coordinates

Probe 2026-12-08: OSM `aeroway=runway` w18695445 (`ref 07/25`, `surface grass`, `length 530`), projected with the
world origin of `data/world_hochrhein.json` (the same LV95 frame as `pipeline/geo.py:42`; the check point
`flugplatzSchupfart` (7.9505, 47.5090) came out at (-1219.3, 4633.5), the world file says (-1219.4, 4633.6)).

| | value |
|---|---|
| west end `a` (threshold 07) | (-1523.8, 4700.6) |
| east end `b` (threshold 25) | (-1014.3, 4556.7) |
| length | 529.4 m |
| heading 07 (a → b), `th` (0 = +x, z south) | -0.2753 rad (compass 074°) |
| heading 25 (b → a) | 2.8663 rad (compass 254°) |
| width (assumed, not in OSM) | 30 m drawn; touchdown counts within 20 m of the centreline |
| ground along the strip (`terrain_hochrhein.mmh`, base 284) | y 258.0 … 261.8 (542–546 m a.s.l.), ±0.3 m across |

The strip is gentle enough that the plane simply follows the terrain (`skyGroundH`); no flattening. No field, forest
or building polygon of the world file covers the strip (checked).

**Stand** (apron w1214550093, in front of the hangar row w57688327 at (-1103.6, 4697.3), 99 × 21.6 m, rot -0.3):
`STAND = { x: -1112.0, z: 4676.0, th: -1.8464 }`, nose north towards the runway, 88 m south of the centreline at 403 m
from `a`, the tail 7.5 m clear of the hangar face. From there: taxi 88 m north onto the strip, turn left (west, heading
25) and 400 m of grass lie ahead; or turn right, roll 126 m to `b`, turn round and use the whole strip.

### J and boarding

- The existing J row **"Flugplatz Schupfart"** (`landmarks.js:36`) gets `jump: [-1102.4, 4673.3], look: [-1112.0,
  4676.0]`: J lands the car 10 m east of the plane, facing it. No new row, so the J-list counts do not change.
- `planeNear()` (game.js, beside `depotNear`): the plane is in reach in the car within `PLANE.reachCar = 12` m of the
  stand and below `DEPOT.reachSpeed`, on foot within `PLANE.reachFoot = 5` m. `null` when `!PLANE_ON`, `ERA.on`,
  `NET.session`, `deliveryActive()`, `WRECK_S.on`, `FLY.on`, `TRAIN.on` or the plane is flying.
- `contextAction()` returns `'board'` for it (after the depot), the foot `contextKeyAction` gets it via `boardPrompt`;
  `runContextKey` `'board'` → `boardPlane()` when `planeNear()`. `stepEnter` shows `planePrompt` ("E: ins Flugzeug
  steigen"). The `#tE` touch button and the key bar follow automatically (`barBoard`).
- `boardPlane()`: remembers the car pose (`FOOT.car` on foot, then `endFoot()`), `PLANE.on = true`, P = the plane's
  pose, throttle 0, `R.planed = true` in a run, toast `planeIn` ("W gibt Gas, ab 65 km/h hebt sie ab").
- `endPlane()` (E or Z when stopped on the ground, and from `resetCar`): `PLANE.on = false`, P back to the parked car,
  the plane back on its stand. While moving or airborne E/Z only toast `planeGround` ("Erst landen und anhalten").

### Flight model (`plane.js`, pure, units m, m/s, rad)

`PLANE = { accel: 5.5, drag: 0.11, throttleRate: 0.6, rollDrag: 0.4, brake: 5, vRotate: 18, vLiftAuto: 23,
vStall: 16, vFull: 24, groundPitch: 0.19, tailUpV: 10, pitchRate: 0.7, pitchMax: 0.35, trim: 0.03, levelRate: 0.4,
rollMax: 0.6, rollRate: 2, yawMax: 0.55, taxiTurn: 0.6, gravPath: 0.6, stallSink: 7, stallNose: -0.2, maxAgl: 600,
softSink: 2.5, crashSink: 5, landRoll: 0.3, noseMin: -0.12, landHalfWidth: 20, overrun: 40, hitMargin: 3,
reachCar: 12, reachFoot: 5 }`.

- **Throttle** 0..1, moved by `input.throttle` (-1/0/1) at `throttleRate`/s. Speed:
  `dv = throttle·accel − drag·v − gravPath·g·sin(pitch)` (top ≈ 50 m/s = 180 km/h level; climbing costs speed,
  diving gains it); on the ground the `gravPath` term is left out and `− rollDrag` added, and S/▼ at throttle 0 brakes at `brake`. `v ≥ 0` always.
- **Ground roll (tailwheel):** pitch = `groundPitch` (tail down) at rest, easing to `trim` above `tailUpV`; steering
  `yaw = bank · taxiTurn · clamp(v / 4, 0.4, 1)`; y = ground. **Lift-off** when `v ≥ vRotate` and the pull-up key is
  held, or by itself at `v ≥ vLiftAuto` (a kid holding only W still flies after about 100 m, well before the strip ends).
- **Lift from airspeed:** `lift = clamp((v − vStall) / (vFull − vStall), 0, 1)`; `vy = v · sin(pitch) · lift`.
- **Stall** (airborne, `v < vStall`): `stalled = true`, the pull-up input is ignored, pitch eases to `stallNose`, vy
  eases to `−stallSink`; diving gains speed, so it recovers on its own. HUD shows `planeStall`.
- **Pitch:** Space / Shift (stick y) change pitch at `pitchRate`, clamped ±`pitchMax`; no input → eases to `trim` at
  `levelRate`.
- **Roll and bank-to-turn:** A/D (stick x) set the roll target ±`rollMax`, eased at `rollRate`; no input → wings level.
  `yaw = g · tan(roll) / max(v, vStall)`, clamped to `yawMax`. No rudder key.
- **Ceiling:** y ≤ ground + `maxAgl`.
- **World bounds:** the terrain grid (`terrain_hochrhein.mmh`: x -4696..4784, z -2416..5656) minus 300 m:
  `BOUNDS = { x0: -4396, x1: 4484, z0: -2116, z1: 5356 }`. Outside, `boundsTurn` overrides the bank input to turn
  towards the stand until the nose points within 30° of it; toast `planeEdge` once per excursion. The whole world is
  flyable, not just the airfield.

### Touchdown, crash and reset

`touchdown(s, strip)` runs when an airborne plane reaches the ground: `'crash'` if off the strip, `vy < −crashSink`,
`|roll| > landRoll` or `pitch < noseMin`; `'hard'` if `vy < −softSink`; else `'landed'`. Landed and hard keep rolling
(touch-and-go works); hard toasts `planeHard`. `onStrip(x, z)` = `|cross| ≤ landHalfWidth` and
`along ∈ [−overrun, len + overrun]` in the runway frame.

`planeHits(boxes, x, z, y)`: inside any non-bridge OBB footprint + `hitMargin` and below its top. Airborne, or on the
ground above 8 m/s → crash; slower on the ground → stop (v = 0). **Crash** = `SFX.crash()`, toast `planeCrash`
("Bruchlandung! Zurück zum Hangar"), the plane back on the stand with the player still in it, throttle 0,
`PLANE.crashes++`. <kbd>R</kbd> in the plane does the same without the crash toast.

### Controls (context `'plane'` in `controls.js`)

| action | keys | touch |
|---|---|---|
| throttle up / down (S at 0 = brake) | W S, ↑ ↓ | ▲ `#tG` / ▼ `#tB` |
| bank (turn) / taxi steer | A D, ← → | stick x |
| pull up / push down | Space / Shift | stick y (up = nose up) |
| get out (stopped on the ground) | E, Z | `#tE`, ☰ |
| back to the stand | R | ☰ |

Radio (5-0), camera path (ü ö ä), F1, Esc/P, J, T, M, G, Y, X stay as in the car. `planeKeyAction(code)` → `'leave'`
(E), `'reset'` (R), `'block'` for `PLANE_BLOCKED = F, C, N, B, H, U, O, I, L, K, Q, V, Enter, NumpadEnter, Comma,
Period, Digit1, Digit2, Digit3, ControlLeft, ControlRight`, else `'pass'`. Checked against every `*.js` (incl.
`pause.js`, `foot.js`, `train.js`, `route.js`, `heli.js`): W A S D, arrows, Space, Shift, E, Z, R already mean move /
context / leave / reset elsewhere and nothing else reads them in this context; `pressZ()` gets a `PLANE.on` branch
(the Z check runs before the context clauses, `game.js:4572`). If #1091's `data-ctx` touch CSS has landed, `plane`
shows the same set as `heli`; else the buttons already write `touch.g/b/x/y` in every context.

### Camera, HUD, sound

- Camera: the heli chase cam unchanged (`heliChaseFrom`/`heliChaseStep`, `PLANE.cam`), C blocked.
- Speed: the speedometer already reads `P.vx/P.vz` → airspeed in km/h.
- New `#altplate` beside `#speedplate`: `planeAlt(agl, pct)` → "↑ 120 m · Gas 80 %", from `heliAltitude(y, ground,
  base)` (`heli.js:108`, unused so far); class `stall` (red) while stalled. Hidden outside the plane.
- Sound: `engineInput` in the plane passes `off: true` (car engine silent) and `fly: true` with `load = 0.3 + 0.6 ·
  throttle`, so the rotor voice serves as the propeller buzz. No new audio.

### Races, records, era, multiplayer

- **Runs:** boarding during `armed|racing` sets `R.planed` (reset in `startRace`, joins both `clean` tests,
  `penalties` gets `notCountedPlane`, `raceFlags` reports it). Checkpoints, hunt presents and tour stations are not
  collected while `PLANE.on` (the `!FLY.on` gates get `&& !PLANE.on`). Not offered during a delivery.
- **1952:** the plane and the runway marks are built under `ERA.group` (hidden by <kbd>Ctrl</kbd>+<kbd>Y</kbd>);
  toggling the era while in the plane calls `endPlane()` first. The PA-18 type flew from 1949, but an airfield at
  Schupfart in 1952 is unverified, so the modern layer is the safe side.
- **Multiplayer:** not offered while `NET.session` (`planeNear` null); the pose wire format is not touched.
- **Regions:** `PLANE_ON = REGION.id === 'hochrhein' && !REGION.generated`, beside `DEPOT_ON`; `free()` gets
  `inRunwayKeep(x, z, rad + 3)` so trees and props keep off the strip and the stand.

### The model (`planemesh.js`, built in code, no file, no credit needed)

Dimensions `CUB` (pure, in `plane.js`): span 10.7, length 6.9, wing chord 1.6 at y 1.9–2.0, main wheels Ø 0.8 at
x +0.0 (CG), tailwheel Ø 0.2 at x −4.8, prop Ø 1.9 at x +2.1; the fuselage datum sits 1.2 m over the main wheels'
ground point and 0.28 m over the tailwheel's, so the resting attitude `atan(0.92 / 4.8)` = 0.19 equals `groundPitch`.
Parts, one material each, **5 draw calls**: airframe (fuselage, wing, tailplane, fin, cowling; merged, vertex colours:
cream white with a red cheat line and red wingtips), glass (cabin windows), metal (wing struts, gear legs, tailwheel
spring), tyres (three tundra tyres), propeller (two blades + spinner, spins with throttle). No logo, no Piper name,
no registration letters. Runway marks (2 more calls, world): a slightly lighter mown strip ribbon 30 m wide
(polygon offset over the terrain) and an `InstancedMesh` of white edge boards every 50 m plus threshold bars.

### Test hooks

`window.__mm.plane()` → `{ on, near, x, y, z, th, v, vy, pitch, roll, throttle, ground, stalled, agl, last,
crashes, stand: { x, z }, shown, drawCalls }`; `window.__mm.planeSim(secs, hold)` steps `stepPlaneMode` headless
like `flySim`; `window.__mm.planePose({ x, z, agl, th, v, vy, pitch, roll })` puts the boarded plane in the air.

## Goals

- Board the plane at the Schupfart stand with E, taxi, take off from the grass, fly anywhere inside the world, land.
- A simple, forgiving fixed-wing model: throttle, lift from airspeed, self-recovering stall, bank-to-turn, tailwheel roll.
- Keyboard and touch, the heli chase camera, airspeed and altitude on the HUD.
- Clean landing / hard landing / crash rules; a crash costs nothing but the trip back to the apron.
- Fair runs, hidden in 1952, absent in multiplayer, de/en strings.

## Non-goals

- Glider towing (a possible later issue), other aircraft, a cockpit view, flaps, rudder, fuel, wind, instruments.
- Showing the plane to other players in a session; a plane in generated worlds or the Ehrendingen region.
- An altitude plate for the helicopter (a follow-up: `#altplate` is reusable).
- A discovery hint, an Umami event, a hub card or screenshot change.

## Acceptance Criteria

- [ ] `plane.js`: from `planeStart(STAND)` with W held, `stepPlane` leaves the ground within 12 s and 250 m, with
      `v ≥ vRotate`; with throttle 0 it never leaves the ground.
- [ ] Airborne below `vStall` → `stalled`, pull-up ignored, pitch → `stallNose`, and with throttle 1 it is unstalled
      again within 6 s; roll 0.5 at 30 m/s turns at `g·tan(0.5)/30` rad/s; no input → roll and pitch ease back.
- [ ] `touchdown`: on the strip with vy −1.5 → `'landed'`, −3.5 → `'hard'`, −6 → `'crash'`; roll 0.4 → `'crash'`;
      30 m off the centreline → `'crash'`; `onStrip` true at both thresholds, false 50 m past `b`.
- [ ] `boundsTurn` is null inside `BOUNDS` and turns towards the stand outside; y never exceeds ground + 600.
- [ ] `planeKeyAction`: E → `'leave'`, R → `'reset'`, F/C/O/I → `'block'`, KeyT → `'pass'`; `controls.js` has a
      `plane` context and `conflicts()` stays empty; strings exist in de and en (parity test).
- [ ] `inRunwayKeep` true on the centreline and at the stand, false 60 m off; `CUB` rests on both wheels at
      `groundPitch` (±0.01).
- [ ] J "Flugplatz Schupfart" lands the car within 12 m of the stand; `contextAction()` is `'board'`; E boards
      (`__mm.plane().on`), the car stays parked where it was.
- [ ] `planeSim(20, ['KeyW'])` from the stand after taxiing onto the strip → `ground` false and `agl > 5`; the
      speedometer shows km/h; `#altplate` is visible with the AGL.
- [ ] `planePose` 2 m over the strip with vy −1.5 → `last === 'landed'`; over a field 100 m off the strip →
      `last === 'crash'`, `crashes` +1 and the plane back within 2 m of the stand, still `on`.
- [ ] Stopped on the ground, E → `on` false and the car at its parked pose; in a run `raceFlags().planed` is true and
      the result says it does not count.
- [ ] <kbd>Ctrl</kbd>+<kbd>Y</kbd>: the plane is not shown and `near` is null; `drawCalls <= 5`; no page errors;
      `tests/test_heli.py` and `tests/test_jump.py` stay green (the airfield row's landing changes, by design).
- [ ] `CHANGELOG.md` `[Unreleased]` has a German player entry.

## Assumptions

- **A1** [high] The plane is a Super Cub look-alike built in code, unbranded, no registration. Rejected: a CC model
  (licence and branding checks), the real tug's HB-PLQ letters (non-commercial rule). Evidence: issue comment
  2026-12-08, memory "game stays non-commercial"
- **A2** [high] Runway ends and heading from OSM w18695445, projected into the world frame (check point within 0.1 m).
  Rejected: tracing the orthophoto (no measured gain). Evidence: `pipeline/anchors.json:20`, `pipeline/geo.py:42`
- **A3** [med] Strip width 30 m drawn, touchdown valid within 20 m of the centreline and 40 m past the ends; only the
  OSM runway, not the second parallel strip. Rejected: modelling both strips (OSM has one way). Evidence: OSM tags
  (no `width`), issue comment ("two parallel grass runways")
- **A4** [med] The stand is (-1112.0, 4676.0) facing north, in front of the hangar row. Rejected: on the runway itself
  (no taxi, blocks landings), the aerodrome centroid (-1219.4, 4633.6) (open grass, not the apron). Evidence: apron
  w1214550093, hangar w57688327 in `data/world_hochrhein.json`
- **A5** [med] The airfield J row gets `jump`/`look` beside the plane instead of a new row, so J-list counts stay;
  `tests/landmarks.test.mjs:308` and `tests/test_jump.py:541` are updated for the new landing point. Rejected: a new
  "Flugzeug" row (every count test and `?advent=0`-style caveats change). Evidence: `landmarks.js:36`,
  `tests/test_jump.py:50`
- **A6** [med] Arcade numbers: stall 16 m/s, rotate 18, auto lift-off 23, top ≈ 50 m/s, ceiling 600 m AGL. The real
  PA-18 stalls at ~17–19 m/s and cruises at ~47 m/s. Rejected: a lift/drag-coefficient model (not forgiving, hard to
  tune). Evidence: `heli.js:6` (same pure-module, constants-table pattern)
- **A7** [med] Controls mirror the heli: W/S throttle, A/D bank, Space/Shift pitch (Space = nose up), no rudder.
  Rejected: W/S as pitch (collides with the throttle every other vehicle has on W). Evidence: `controls.js:63`
- **A8** [low] Touch stick up = nose up (kids' expectation), not the yoke convention. Evidence: `touch.js:8`
- **A9** [med] Leaving puts the player back in the parked car and the plane back on its stand; a crash and R reset
  the plane to the stand with the player inside. Rejected: getting out on foot beside the plane anywhere (strands the
  car, more glue). Evidence: `game.js:7930` (`boardDepot` pattern)
- **A10** [med] Hidden in 1952 with `ERA.group`, though the PA-18 type existed in 1952. Rejected: showing it in 1952
  (an airfield at Schupfart then is unverified). Evidence: `game.js:1143`, `landmarks.js:47`
- **A11** [high] Not offered in a multiplayer session; the pose wire is untouched. Rejected: a plane flag in the pose
  record (a public wire-format change, remote model). Evidence: `game.js:7500`, `netcodec.js:36`
- **A12** [med] A new `R.planed` flag and `notCountedPlane` text instead of reusing `R.flown` (its text says
  "helicopter", asserted by `tests/test_heli.py:157`). Evidence: `game.js:6490`
- **A13** [low] The propeller sound is the rotor voice with a throttle load; the car engine is muted in the plane.
  Rejected: a new engine synth. Evidence: `sound.js:83`
- **A14** [low] Whole world flyable with a 300 m margin and an automatic turn back at the edge. Rejected: a radius
  around the airfield (the issue asks to fly over the region). Evidence: `terrain_hochrhein.mmh` header
- **A15** [low] Runway marks: one mown ribbon plus white edge boards (2 draw calls). Rejected: no marks (the grass
  strip is invisible on the terrain). Evidence: probe (no field polygon on the strip)

## Consequences

- New files `plane.js` (pure flight model and rules), `planemesh.js` (three.js builder), `tests/plane.test.mjs`,
  `tests/test_plane.py`; a `plane` context in `controls.js`; strings in `strings.js`; `#altplate` in `index.html`;
  `jump`/`look` on the airfield row in `landmarks.js`.
- `game.js`: `PLANE_ON`, `PLANE` state, `planeNear`/`boardPlane`/`endPlane`/`stepPlaneMode`/`planeCamera`, the
  `'board'` branch, a `pressZ` and keydown branch, `R.planed`, `!PLANE.on` at the race gates, `engineInput`, three
  hooks, the `free()` clause, the build under `ERA.group`.
- Two existing tests change on purpose (the airfield J landing).
- Follow-ups to file: glider towing behind the Cub, the plane in multiplayer, `#altplate` for the helicopter, a
  discovery hint at the airfield, the second parallel strip.
