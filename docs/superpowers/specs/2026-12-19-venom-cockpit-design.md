# A drawn cockpit for the Venom J-1648 (#2132, phase 2 of #1946)

## Goal

C cycles the Venom's views to the cockpit (seat view). Today it shows nothing around the eye: `buildVenomJet` leaves the `cockpit` group empty (`venommesh.js:351-353`) and `showCockpit` just hides the airframe (`venommesh.js:361`). Draw a jet cockpit with the **same mechanism** as the Super Cub's (#1866/#1927): a cabin mesh, a canopy glass mesh and four live needles in `userData.cockpit`, turned each plane step by `tickCockpit(group, gaugeAngles(...))`. The Venom brings only its own content: a gunsight, a dark panel with jet dials, the canopy frame, a nose deck and the wing tops.

Tester, 2026-12-19: "wo bleibt venom cockpit? dort möchte ich auch ein HUD haben mit Heading und so weiter".

## What is reused (no change in behaviour)

| Cub mechanism | Where | Venom use |
|---|---|---|
| `showCockpit(group, on)` toggles `userData.cockpit` and hides `userData.aroundEye` | `planemesh.js:234` | unchanged; the Venom's `aroundEye` is `[body, paint]` (`venommesh.js:361`) |
| `tickCockpit(group, angles)` turns `userData.needles[k].rotation.x` | `planemesh.js:241`, called at `game.js:8998` | unchanged; the Venom group gets `userData.needles` |
| `gaugeAngles({v, altitude, throttle, th})` with the scale table `GAUGE` | `cubshape.js:107-122` | gets an optional second argument, the scale; default `GAUGE` keeps the Cub identical |
| `gaugeFace(g)`, `needle(g)`, `painted`, `box`, `bar`, `merged`, `disc`, `slab` | private in `planemesh.js:95-180` | exported, no change in behaviour |
| near plane 0.2 and look-around in eye views | `game.js:6587`, `lookApply` | unchanged, already generic |
| `cockpitNdc()` debug hook | `game.js:9041` | takes its probe points from the flyer table instead of Cub constants |

## Design

Frame: the jet's group frame, x to the nose, y up, z to the right, metres; the eye is `JET_EYE` (x 2.1, y 2.438, `jet.js:44`), 0.2 m over the pod's top deck and 0.2 m under the exterior canopy's top. All cockpit numbers are given **relative to the eye** in a new pure `jetcockpit.js` (`JET_COCKPIT`, node-tested), so the cabin follows `JET_EYE` if it moves. The camera is 62° (`game.js:2905`): a point `dy` under the eye line at `dx` ahead sits at NDC y = -(dy/dx) / 0.601.

### Cabin content (opaque mesh, vertex colours)

| Part | Shape, eye-relative | Target in the picture |
|---|---|---|
| Panel | dark grey slab, face 0.80 ahead, top 0.26 under the eye line, 0.62 wide; four dials, r 0.06, at z -0.21, -0.07, 0.07, 0.21 | panel top NDC -0.7 .. -0.4 |
| Glareshield | black slab on the panel top, 0.55 .. 0.95 ahead, front edge rising in a hood | band just over the panel |
| Gunsight | housing on the glareshield at 0.62 ahead, a tilted reflector glass (green tint, 25% opaque) and a ring-and-dot reticle | glass centred 0 .. 0.2 NDC, i.e. at the horizon in level flight |
| Canopy frame | front arch (bow) 0.50 ahead and 0.20 over the eye line, two side rails at z ±0.34 running back to 1.0 behind the eye, a rear arch; tinted glass panes in the front quarter lights | bow NDC 0.5 .. 0.8 |
| Nose deck | the pod's top from the glareshield out to the nose in the body grey `#4b4f47` (`venom.js` colours), low and narrow like the Cub's licence | nose end NDC -0.35 .. -0.1 |
| Wing tops | two swept slabs low at the sides, from the pod's flank, in body grey, so a look sideways sees the wing | lower corners only |
| Seat and sill | headrest behind the eye, two side consoles, floor | seen when looking around |

The four dials keep the Cub's keys so `tickCockpit` and `__mm.plane().gauges` work unchanged:

| key | jet reading | scale (new `JET_GAUGE`) |
|---|---|---|
| `airspeed` | speed, km/h | 0 .. 1000 over the 270° sweep (top speed 630, afterburner 943) |
| `altitude` | altitude, one turn per 1000 m, as the Cub | `altitudeAsl` else AGL (`game.js:8998`) |
| `rpm` | engine, % throttle | 0 .. 100 % over the sweep, no idle offset |
| `compass` | heading needle | as the Cub: points north on a fixed card |

### Heading and the usual flight values (tester ask) and the split with #2133

- **#2133 owns the numbers.** The text plate `#planeplate` and `#kmhplate` in every plane view: AGL, g-force, heading/course as text (e.g. `HDG 073°`), vertical speed, throttle, hiding the car gauges, the strings. Files: `stepPlanePlate` (`game.js:9001`), `strings.js`, a new pure module for the values.
- **#2132 owns the drawn cockpit.** The compass dial's heading needle, the airspeed, altitude and engine dials, the sight and the frame, and **where the #2133 plate sits in the Venom cockpit view**, clear of the panel. It adds no HUD text and no string.
- The two meet in one line: `game.js:6586` toggles the plate class `cockpit` for the Cub only. #2132 widens it to `cockpit` plus `jet` for the Venom (CSS `#planeplate.cockpit.jet`, `index.html:444`), so the plate lands in the sky band under the bow. #2133 needs nothing from #2132 to land first; the plate works in either order, only its position in the Venom cockpit is the one #2132 sets.
- **#2183** (windsock) edits `wind.js`, the wind line of `stepPlanePlate` and the boarding code. This issue touches none of those lines.

## Assumptions

- **A1** [high] Same mechanism as the Cub, Venom content only: cabin mesh, glass mesh and needles inside `userData.cockpit`. Rejected: a second HUD or canvas overlay for the dials (`planemesh.js:134-141` already builds dials as geometry; the house style is procedural geometry, `docs/superpowers/specs/2026-12-11-super-cub-cockpit-design.md` A10).
- **A2** [high] Four dials with the Cub's keys (`airspeed`, `altitude`, `rpm`, `compass`) so `tickCockpit` and the `gauges` debug read-back need no change (`planemesh.js:241-246`, `game.js:9032`). Rejected: a fifth vertical-speed dial; #2133's plate shows vertical speed as text.
- **A3** [med] `gaugeAngles` gets an optional scale argument; the jet's airspeed scale is 0 .. 1000 km/h (`JET` top speed 175 m/s, 262 with afterburner, `jet.js:14`). Rejected: the Cub's 0 .. 200 (the needle would pin at the stop above 56 m/s).
- **A4** [med] Cabin numbers are eye-relative and the whole cabin is built in a new `venomcockpit.js` (graphics) with pure numbers in `jetcockpit.js`. Rejected: adding to `venommesh.js`, the airframe file (about 360 lines), to keep this change off the file other Venom work edits.
- **A5** [low] "True to the real J-1648": the repo has no cockpit data and no cockpit photo. `docs/superpowers/specs/2026-12-06-venom-jet-schupfart-design.md:15` forbids copying the restaurant's photos, and the only measured parts are the exterior canopy (`venom.js:15`, x 2.3, 1.7 long, 0.75 wide, 0.5 high). The cockpit is therefore a stylised single-seat Venom cockpit (reflector gunsight, one raked flat windscreen, dark panel, side-hinged bubble canopy frame) from the type's general layout, scaled to that canopy. If the user has a photo, the Fable task can match it.
- **A6** [med] The nose deck and the wing tops are drawn, low and simplified, as the Cub's nose deck and rear deck are (`cubshape.js:68-85`). Rejected: the bare seat view with only a panel (the airframe is hidden in this view, so there would be nothing ahead of the panel).
- **A7** [med] The #2133 plate in the Venom cockpit sits in the sky band under the bow (CSS top about 14%). Rejected: on the glareshield like the Cub (`index.html:444`), where the sight is.
- **A8** [high] The jet is built lazily (`jet.js`, `venommesh.js:330`), so the world fingerprint baselines are unchanged. The cockpit is built inside `buildVenomJet`.
- **A9** [high] No new strings, keys or help rows; the look-around (#1700) already applies to eye views (`game.js:6588`).
- **A10** [med] The cockpit view's draw calls in the Venom go from 0 to 7: cabin, canopy glass, sight glass, four needles. `tests/test_venom_flight.py:134,209` assert 0 today and are updated.

## Consequences

- Two existing assertions change (cockpit `drawCalls == 0` becomes the new count), at `tests/test_venom_flight.py:134` and `:209`.
- `FLYERS` (`jet.js:54`) gains `gauge` and `probe` fields; the Cub's entries keep today's values.
- `gaugeAngles` gains an argument; its existing node test stays green unchanged.
- Fable is suited to the geometry (the cabin, sight and frame); the wiring and tests are plain code.
- The cockpit view hides the gear and the flame already (`game.js:6581`, `showPlaneFlame` `game.js:8958`), unchanged.
- Discovery, not in scope: the village name sprites draw over the panel here as over the Cub's (`depthTest: false`), unchanged.

## Acceptance Criteria

- [ ] In the Venom's cockpit view (C, third view) a dark panel with four round dials, a reflector gunsight over the glareshield and a canopy frame with front bow are drawn; the nose deck and both wing tops show.
- [ ] `__mm.cockpitNdc()` in the Venom: `panelTop` in -0.7 .. -0.4, `topRail` (bow) in 0.5 .. 0.8, `sight` in 0 .. 0.2, `noseEnd` in -0.35 .. -0.1.
- [ ] The needles move: `__mm.plane().gauges` changes with speed, throttle and heading; at 175 m/s the airspeed needle reads 35° (630 of 1000 km/h on the -135° .. +135° sweep).
- [ ] `gaugeAngles` called without a scale returns exactly today's values (the Cub is unchanged); `node --test tests/cubshape.test.mjs tests/jetcockpit.test.mjs tests/jet.test.mjs` pass.
- [ ] The #2133 plate in the Venom cockpit does not overlap the panel or the sight (`getBoundingClientRect` against `cockpitNdc`).
- [ ] No HUD text, string or key added by this issue; heading as text stays with #2133.
- [ ] The Cub's cockpit, the Venom's other views and the world fingerprint baselines are unchanged; `tests/test_venom_flight.py` and `pytest tests/test_plane.py -k cockpit` pass.
- [ ] A GPU-browser screenshot of the Venom cockpit in level flight is checked by eye; `CHANGELOG.md` `[Unreleased]` has a timestamped entry.
