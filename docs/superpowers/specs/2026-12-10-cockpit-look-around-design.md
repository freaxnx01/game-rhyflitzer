# Look around in the cockpit views, car and Super Cub (#1700)

## Goal

In the car's cockpit and bumper views and in the Super Cub's cockpit view the player can hold the mouse button and drag (phone: swipe) to turn the view left, right, up and down. On release the view glides back to the front.

**Lands after #1676** (Cub cockpit view, `docs/superpowers/specs/2026-12-10-plane-camera-views-design.md`, `docs/superpowers/plans/2026-12-10-plane-camera-views.md`): the Cub half hooks into the cockpit branch that #1676 adds to `planeCamera`. Merge origin/main into the branch once #1676 has landed (never rebase or force-push). The car half has no dependency, but ships in the same PR.

## Assumptions

- **A1** [confirmed] Input: "Ziehen, federt zurück": hold the mouse button and drag (phone: swipe) to turn the view; on release it glides back to the front. No pointer lock, the mouse stays free for menus.
- **A2** [confirmed] Scope: "car and Super Cub together, as one issue; it lands after #1676".
- **A3** [high] Which views: every eye view, i.e. the car's `CAM_VIEWS` entries with `eye: true` (cockpit and bumper, `game.js:6276`) and the Cub's cockpit view from #1676 (`PLANE_VIEWS[..].eye`). Chase, near, drone and side views ignore the drag. Rejected: orbiting the chase camera (the issue says cockpit views).
- **A4** [high] No collision with touch steering: steering is the on-screen stick `#tStick` (`touch.js:22-27`, bound at `game.js:4644`) and the round buttons, all separate elements above the canvas, so a swipe on the bare `#gl` canvas reaches no control. `#gl` already has `touch-action:none` (`index.html:15`), and on foot a one-finger swipe on `#gl` already turns the walker (`TLOOK`, `game.js:9184-9187`); the new code is the same pattern for the vehicle. The double-tap handler (`game.js:9183`) needs two taps within 300 ms and 30 px, which a swipe never is.
- **A5** [high] Pure state lives in a new `look.js` (no DOM, no three.js, node-tested), like `foot.js` `footLook`/`easeLook`: `{ yaw, pitch }` in rad, `yaw > 0` = looking right, `pitch > 0` = looking up.
- **A6** [high] Applied after the view's own `camera.lookAt(...)` as `camera.rotateY(-yaw); camera.rotateX(pitch)` (`stepCamera` eye branch `game.js:6301-6306`; the Cub cockpit branch of `planeCamera`, `game.js:6291`). Because it is a rotation of the finished camera, the chair sway roll (#463) and the Cub's pitch and roll (#1676 A8) stay intact and the horizon tilts with them. Rejected: rewriting each view's look-at target (three places, easy to get wrong).
- **A7** [high] B (look back, `keys.KeyB`, `game.js:6301`) keeps working in the car and adds to the drag: the look-back flips the eye to the rear, the drag turns relative to that.
- **A8** [med] Limits: yaw up to +-170 deg (nearly all the way round, "nach allen Seiten"), pitch +-70 deg. Rejected: +-180 deg yaw (the wrap would jump across the back).
- **A9** [med] Feel: mouse drag turns the view 0.25 deg per px horizontally and vertically (a 400 px drag is 100 deg); touch swipe uses the same numbers times `TOUCH_LOOK` (2, `touch.js:5`) as on foot. Drag right turns the view right, drag up looks up. Tuned by the implementer by feel; numbers live in `LOOK` in `look.js`.
- **A10** [med] Return glide: exponential, `tau` 0.18 s, so it settles in about half a second; no overshoot. "Federt" is read as a soft return, not a bouncing spring. Rejected: a damped spring with overshoot (can swing the view past the front into the A-pillar).
- **A11** [med] The return also happens, instantly (no glide), when the view is left: C pressed, vehicle left or boarded, an overlay or the pause menu opens, the window blurs, or the pointer is cancelled. Pausing releases a held drag.
- **A12** [confirmed] Buttons: "Nur linke Taste": only the left mouse button (`pointerType === 'mouse'` and `button === 0`) turns the view; right and middle keep doing nothing. Rejected: any button.
- **A13** [confirmed] Hint: "In der Hilfe": one line in the key help (F1) for the cockpit views, de "Ziehen: umsehen" / en "Drag: look around", via the repo's i18n strings. No on-screen hint; the key bar and touch menu stay unchanged (the row is plain HTML in `index.html`, not an entry in `controls.js`, which feeds the key bar). The help rows are plain `<kbd>`/`<span data-i18n>` pairs (`index.html:651-653`, next to `keyLookBack`).

## Design

- `look.js` (pure): `LOOK` constants (`pxPerRad`, `maxYaw`, `maxPitch`, `tau`), `lookDrag(state, dx, dy, scale)` clamped, `lookStep(state, held, dt)` (returns state unchanged while held, glides to zero otherwise), `lookZero()`.
- `game.js`: `LOOKAT = { yaw, pitch, id }`; `#gl` pointer handlers: `pointerdown` (mouse button 0 or touch, `!FOOT.on`, the active view is an eye view, overlay hidden, not paused) captures the pointer and sets `id`; `pointermove` calls `lookDrag`; `pointerup`/`pointercancel`/`lostpointercapture` clear `id`. `stepCamera`/`planeCamera` call `lookStep` once per frame and apply it. `eyeViewActive()` is one small helper: car `CAM_VIEWS[camView].eye`, or `PLANE.on && PLANE_VIEWS[PLANE.view].eye`.
- `index.html` + `strings.js`: help row `<kbd data-cmd="hold" data-i18n="keyLookAroundKbd">Drag</kbd><span data-i18n="keyLookAround">` after the `keyLookBack` row; `keyLookAroundKbd` and `keyLookAround` in the en block (`strings.js:487`) and the de block (`strings.js:1508`).
- `window.__mm.look()` returns `{ yaw, pitch }` for the test.

## Consequences

- A drag in an eye view ends in a `click` on `#gl`; in a vehicle that handler does nothing (`footClickAction` needs `foot: true`, `game.js:9173`), so no side effect.
- The shadow, mirror (#92) and the Cub's hidden exterior are unaffected: only the camera is rotated.
- The rear-view mirror in the car cockpit keeps showing straight back, not where the player looks.
- The camera path recorder (#900) records the final camera, including the look offset.

## Acceptance Criteria

- [ ] In the car's cockpit and bumper views, holding the left mouse button and dragging turns the view left/right/up/down; releasing glides it back to the front within about a second.
- [ ] The same in the Super Cub's cockpit view (after #1676).
- [ ] A one-finger swipe on the canvas does the same on a phone and does not move the stick or any button.
- [ ] In the chase, near, drone and side views, and on foot, the drag does nothing new (on foot the pointer-lock look is unchanged).
- [ ] Yaw and pitch are clamped; B look-back in the car still works.
- [ ] Switching view (C), leaving the vehicle, opening a menu or pausing resets the look to the front at once.
- [ ] The F1 help has a row "Drag: look around" (en) / "Ziehen: umsehen" (de); the key bar is unchanged.
- [ ] Node tests for `look.js`, one targeted Playwright test (drag in the car cockpit, release, back near zero), CHANGELOG entry for players.
