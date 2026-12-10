# C cycles camera views in the Super Cub, incl. cockpit (#1676)

## Goal

In the Super Cub (#1430, #1629) <kbd>C</kbd> cycles camera views like in the car, with a simple cockpit view from the pilot's seat.

Today `KeyC` is in `PLANE_BLOCKED` (`plane.js:128-129`), so the plane has only the one chase camera (`PLANE_CAM`, `plane.js:142`; `planeCamera`, `game.js:6291`).

**Lands after #1675 (hold B to look back in the plane): both edit `planeCamera` / `PLANE_BLOCKED`.** Merge origin/main into the branch once it lands (never rebase or force-push); B look-back must keep working in the chase, near, drone and side views (in the cockpit view a held B does nothing special, see A7).

## Assumptions

- **A1** [confirmed] Views: "Wie Auto": chase, near, cockpit, drone, side, the same names as the car's `CAM_VIEWS` (`game.js:6276`); the bumper view is dropped. Answer quoted: "Wie Auto": chase, near, cockpit, drone, side.
- **A2** [confirmed] Cockpit: "Einfach": view from the pilot's seat with a frame, an instrument panel and the propeller in front; a few code-built shapes, the same way the Cub itself is built (`planemesh.js` / `cubshape.js` from #1629). No moving gauge needles. Answer quoted: "Einfach".
- **A3** [high] The plane has its own view index (`PLANE.view`, default chase); the car's `camView` is untouched. Rejected: sharing `camView` (car index 3 is bumper, which the plane lacks; boarding would also change the car's view). Evidence: `camView` is a single `let` at `game.js:6279`, `PLANE` is its own object at `game.js:1353`.
- **A4** [high] Unblock by removing `'KeyC'` from `PLANE_BLOCKED`; the existing key line (`game.js:4636`, `e.code === 'KeyC' && ... !FLY.on`) then reaches `cycleCamera`, which branches on `PLANE.on` (`game.js:6282`). Shift+C cycles backwards, as in the car (`nextView`, `camera.js:74`). Rejected: a second key handler.
- **A5** [high] The key bar and touch menu get the camera entry in the plane context: add `camera()` to the `plane:` list in `controls.js:69-72` (helper at `controls.js:12`, used in the car list at `controls.js:32`).
- **A6** [confirmed] "Letzte behalten": the last chosen view survives re-boarding and crash resets for the session (not saved to localStorage); the first boarding starts in chase. Rejected: reset to chase on every boarding.
- **A7** [confirmed] "Panel+Propeller+Streben": the exterior model (airframe, glass, struts, tyres) stays hidden in the cockpit view, as the car is hidden in eye views (`car.visible = ... !v.eye`, `game.js:6303`), but the cockpit group also gets the wing struts and the wing's edge overhead, so you can tell you sit in the Cub and the view stays clear. Drawn: the propeller and the cockpit group (panel, coaming, frame bars, struts, wing edge). Rejected: the eye inside the solid fuselage (the loft is closed, deck at y 1.40-1.68 in `cubshape.js` `SECTIONS`, so cowling and wing would block the picture).
- **A8** [med] The cockpit eye follows the full plane attitude (pitch and roll), so the horizon tilts. Rejected: yaw only (a banked plane would look flat and wrong).
- **A9** [med] Near, drone and side numbers are first guesses, tuned by the implementer with a screenshot: near 6 m back / 1.8 m up, drone 28 m back / 14 m up with a slow ease, side 13 m to the plane's left / 2.4 m up. They reuse `heliChaseFrom`/`heliChaseStep` (`heli.js:92-102`) with a per-view config like `PLANE_CAM`; the side view is eased with `camPos.lerp` and snaps when entered.
- **A10** [med] The cockpit eye sits at model (x -0.35, y 1.62, z 0) looking along +x, the panel at x about 0.7-0.95. Tuned by screenshot; the numbers live in `cubshape.js` as `CUB_EYE` / `COCKPIT` and are node-tested for "eye above the deck, behind the panel, inside the fuselage width".

## Design

- `plane.js` (pure): `PLANE_VIEWS` (`k`, `nameKey`, `eye`), `PLANE_CAMS` (config per chase-like view), `PLANE_SIDE`; `'KeyC'` leaves `PLANE_BLOCKED`.
- `cubshape.js` (pure): `CUB_EYE`, `COCKPIT` shape tables (panel box, coaming, windshield and door frame bars, wing edge strip, wing struts derived from `CUB` / the metal strut endpoints in `planemesh.js`).
- `planemesh.js`: `buildCockpit()` (one group, two meshes: dark panel, yellow frame; no textures, no needles) added to the Cub group as `userData.cockpit`, hidden by default; `showCockpit(group, on)` toggles it and hides `userData.exterior` (the four exterior meshes).
- `game.js`: `PLANE.view`; a `cycleCamera` branch; `planeCamera` switches on the view; `endPlane` restores the exterior and `camera.up`; `__mm.plane()` reports `view` and `cockpit`.
- Reuse the toast `tr('camera', tr(nameKey))` and the existing strings `camChase`, `camNear`, `camCockpit`, `camDrone`, `camSide` (`strings.js:149-154`, `1172-1176`): no new strings.

## Consequences

- The plane's shadow disappears in the cockpit view (hidden meshes cast none); the car stays parked in sight as before.
- The rear-view mirror stays off in the plane (`flying: ... PLANE.on`, `game.js:6342`).
- `controls.js` gains a key-bar entry for C in the plane context; the touch menu shows it too.
- The camera path recorder (ü ö ä) records whatever view is active, unchanged.

## Acceptance Criteria

- [ ] In the plane C cycles chase, near, cockpit, drone, side and wraps; Shift+C goes backwards; the toast shows the view name.
- [ ] `KeyC` is no longer in `PLANE_BLOCKED`; every other blocked key still is.
- [ ] Cockpit view: eye at the pilot's seat following pitch and roll; frame, instrument panel and the spinning propeller are visible; the exterior is hidden; no console errors.
- [ ] Leaving the cockpit view or the plane restores the exterior and a level camera.
- [ ] The car's view is unchanged by boarding, flying and leaving.
- [ ] The key bar and touch menu list C in the plane context.
- [ ] Node tests and one Playwright test cover the above; the CHANGELOG has a player-facing entry.
