# Venom flight HUD (#2133)

Tester ask 2026-12-19 (schupfart/fliegen): in the plane, flight values instead of car values. Today the plane plate `#planeplate` is one centred row with height above ground, throttle and the wind (`stepPlanePlate`, `game.js:9690`, string `planeAlt`, `strings.js:372`); the altitude in m ü. M. lives in `#altplate` / `#altline` (`showAltitude`, `game.js:10762`). Hiding Gear and Trip is done (#2278, `index.html:456`).

Decisions of 2026-12-19 and 2026-12-21 (maintainer, all confirmed):

- The Venom gets the flight values heading, height above ground, vertical speed, g-force, throttle. The Super Cub gets no new value.
- **Venom cockpit view: a green projected head-up display** (fighter style, F-16 / Ace Combat) with moving tapes. It replaces the plate in that view.
- **Everywhere else (Venom chase and outside views, and the Super Cub in all its views): the values are not one row and not one two-line block; they are distributed over the screen.**
- In the Venom cockpit view no value appears twice.

## 1. Distributed plates (everything except the Venom cockpit view)

`#planeplate` stops being a plate and becomes a transparent, click-through layer (`position: fixed; inset: 0; pointer-events: none`) that keeps its id, its `hidden`, its `.stall` class and `body.hud-off` rule. Its children are small `.plate` cells, each in its own screen region, label small over a Bungee number:

| cell | region | Venom | Cub |
|---|---|---|---|
| `#fl-nav` | top centre, `top: 16px` (phone: `top: 118px`, under the mission plate) | `#fl-hdg` heading `073°`, `#fl-wind` wind | `#fl-wind` only |
| `#fl-alt` | left edge, `top: 42%` | AGL, vertical speed | AGL |
| `#fl-eng` | right edge, `top: 42%` | g-force, throttle | throttle |

Free space (evidence): top-left `#tl` and top-right `#tr` / map and `#pausebtn` / `#radiobtn` are at the top corners (`index.html:23`, `:43`, `:516`, `:519`); the bottom-left `#bl` (speedo, damage, altitude, `:154`), the bottom-right map `#br` (`:184`) and on touch the thumb controls and `#speedplate` (`:460-470`) own the bottom edge. Top centre and the left and right middle are empty on desktop; the old plate used bottom centre (`:450`), which this removes. The Cub's cockpit-glareshield rule (`#planeplate.cockpit`, `:451`) and the Venom's `#planeplate.cockpit.jet` (`:452`) go: the cells sit at the edges, clear of the cabin panel in every view. `game.js:7128-7129` stops toggling those classes.

Phone width: the cells are about 96 px wide; at 390 px width the left and right cells (16 px gutter) leave the middle free; on touch landscape (844 x 390) the browser test checks the rectangles against `#tl`, `#tr`, `#br`, `#pausebtn`, `#speedplate`, `#touch button` and each other. Not assumed.

Numbers use the OS region's decimal mark (`numberLocale`, `loading.js:19`). Stall: `#planeplate.stall` turns every cell red as today.

## 2. Green HUD (Venom cockpit view only)

When `PLANE.on && PLANE.kind === 'venom' && v.eye` (the toggle at `game.js:7128`), body gets class `jethud`. Then:

- A full-screen `<canvas id="jethud">` (click-through, in `#hud`) draws, monochrome green (`#46ff8c`, `shadowBlur` glow), no pitch ladder and no horizon line:
  - **airspeed tape**, left, moving numbers in km/h (`st.v * 3.6`, the same value the cockpit airspeed dial reads, `game.js:9689`), a box with the exact number;
  - **altitude tape**, right, m ü. M. (`altitudeAsl`; AGL when there is no measured terrain, as `tickCockpit` does), exact number in a box, `R 120` radar height (AGL) under it;
  - **heading tape**, top, three-digit degrees, no letters, centre caret;
  - **flight-path symbol** (a small circle with wings) in the centre over the gunsight;
  - **`G 1.0`** (green number, one decimal) under the airspeed tape, **`VS +4`** (whole m/s, signed) under the altitude tape, **`THR 60`** (%) below the symbol.
- No value is drawn twice: `body.jethud` hides `#speedo`, `#speedplate` (so its `#altline`), `#altplate`, and the `#fl-alt`, `#fl-eng`, `#fl-hdg` cells. What stays: `#fl-wind` (the HUD has no wind), damage, map, clock.
- The layout (rectangles of the tapes and numbers for a screen size) is a pure function `hudLayout(w, h)`, node-tested: everything inside y 27 % .. 64 % of the height (below the canopy bow, which ends at NDC 0.5 = 25 %, and above the glareshield at NDC -0.32 = 66 %, `docs/superpowers/specs/2026-12-19-venom-cockpit-design.md:30`), no rectangle overlapping another.
- It is anachronistic: the real J-1648 had only a reflector gunsight. Accepted as an arcade feature.

## 3. Numbers

New pure `flighthud.js` (no DOM): `headingDeg(th)` (same math as `bearing()`, `game.js:10506`), `loadFactor(prev, cur, dt)` (|a + g| / g from the velocity change per fixed step, 1 on the ground, clamp -5 .. 12), `smoothG`, `verticalSpeed(vy)` (whole m/s, `-0` folded), `formatG`, `formatSigned`. New pure `hudtape.js`: `tapeTicks(value, { span, step, major })` returns the visible ticks as `{ value, pos, major }` with `pos` -1 .. 1; `headingTicks(deg, ...)` is the same with 0/360 wrap; `hudLayout(w, h)`. The g value is `PLANE.g`, set in `stepPlaneMode` (`game.js:9036`) after the obstacle nudge, reset in `planeToStand` (`game.js:8999`).

## 4. Strings

Labels in `strings.js`, en / de: `planeLblHdg` HDG / Kurs, `planeLblAgl` AGL / ü. Grund, `planeLblVs` VS / Steigen, `planeLblG` G / G, `planeLblThr` throttle / Gas. `planeAlt` is replaced by these (its one test is updated). The green HUD draws only numbers and the universal tags `G`, `VS`, `R`, `THR`; they are not translated (fighter HUD convention, and the same letters in de).

## Landing order

Lands after #2278 (done). #2132 (the cockpit, merged: `jetcockpit.js`) is the view this builds on; this issue removes its plate position rule and adjusts its test.

## Assumptions

- **A1** [confirmed] Scope: hiding the car gauges is #2278.
- **A2** [confirmed] Values: AGL, heading 0-359, g-force, vertical speed, throttle, next to today's altitude in m ü. M.
- **A3** [confirmed] 2026-12-21: the Venom cockpit view gets a green projected HUD with altitude, airspeed and heading tapes, g as a green number, vertical speed as a number; replaces the plate there.
- **A4** [confirmed] 2026-12-21: no pitch ladder or horizon lines (restless in loops, more work).
- **A5** [confirmed] 2026-12-21: outside the HUD (Venom non-cockpit views, Cub all views) the values are distributed over the screen, not in a row or one block; values that belong together may share a spot.
- **A6** [confirmed] 2026-12-21: in the Venom cockpit view no value appears twice; the HUD wins and the other HUD elements hide it.
- **A7** [high] The Cub gets no new value, only the distribution of AGL, throttle and the wind it shows today (`game.js:9691-9692`).
- **A8** [high] Gating by `PLANE.kind === 'venom'` (`game.js:7129`, `FLYERS` `jet.js:54`).
- **A9** [high] The HUD is a 2D canvas overlay in `#hud`, not geometry in the scene: the map is already a 2D canvas the HUD draws each frame (`index.html:187`); a canvas gives glow and moving tapes cheaply. Rejected: DOM/SVG with ~40 moving tick nodes per frame; three.js geometry (the cabin is in the near-clip cockpit pass, `game.js:7130`, and text needs textures).
- **A10** [med] The cells' regions (top centre, left and right at 42 %) are free on desktop and phone; the browser test checks rectangles at 1280x720, 390x844 and 844x390.
- **A11** [med] The HUD zone y 27 % .. 64 % clears the bow and the glareshield (numbers from the cockpit spec above); the node test checks the layout, the browser test the rectangle against `cockpitNdc()`.
- **A12** [med] The four drawn cockpit dials (`airspeed`, `altitude`, `rpm`, `compass`, `jetcockpit.js:25`) are cabin geometry, not HUD elements, and stay. Open question for the maintainer: hide their needles in `jethud` too?
- **A13** [med] G-force from the velocity change per step, smoothed (the flight model has no g, `stepAir`, `plane.js:150-166`).
- **A14** [med] Labels: cells carry translated labels (HDG / Kurs ...); the green HUD uses universal tags only.
- **A15** [high] `body.hud-off` (Ctrl+H) hides the canvas and the cells (`index.html:454` pattern).

## Consequences

- The Cub's plate looks different (three small cells), though it shows the same values.
- `tests/test_plane.py` (PLATE_NDC, `:109-113`) and `tests/test_venom_cockpit.py` (`:14-17`, `:114`, `:128`) assert the old plate rectangle and classes and are rewritten.
- g-force reads a short spike on touchdown and on an obstacle nudge; the clamp and the easing keep it readable.
- Discovery, not in scope: the Hochrhein world has no measured altitude outside REAL; the tape then shows AGL.
