# Super Cub: hold B to look back (#1675)

Enriched headless (`/enrich --quick --headless`), no human review before dispatch.

## Intent

Holding **B** looks back in the car, on foot, in the train and (#762) in the helicopter. In the Super Cub it
does nothing. Holding B in the plane looks back through the plane's own chase camera (`PLANE_CAM`, #1629).

## Today

- `game.js:4636` the keydown handler sets `keys[e.code] = true` (position ~1816 of the line) **before** the
  plane block (`planeKeyAction`, ~3468), so `keys.KeyB` is already true while B is held in the plane.
- `game.js:6303` `stepCamera` already computes `back` / `snap` / `s` from `keys.KeyB` and sets `CAM.back`.
  It calls `planeCamera(dt)` without them (`game.js:6311`), so the plane ignores B.
- `game.js:6291` `planeCamera` seeds and steps `PLANE.cam` with `heliChaseFrom` / `heliChaseStep` and `PLANE_CAM`
  (`plane.js:142`), heading `P.th`.
- `plane.js:128` `PLANE_BLOCKED` lists `KeyB`, so `planeKeyAction('KeyB')` is `'block'` and the handler
  `preventDefault()`s it and returns. That is the "swallow" the issue means.
- `controls.js:69-72` the `plane` context has no `lookBack` entry (car and foot have one at `controls.js:34,54`).
- PR#1667 (#762, open) adds to `heli.js`: `chaseHeading(th, back)` (`th + PI` when back) and
  `heliChaseSnap(p, th, v, cfg = HELI)` (the chase state sitting on its goal at once), and changes
  `flyCamera(dt, s, snap)` to use them. The heli look-back is therefore **not on main yet**.

## Goals

- B held in the plane: the chase cam sits in front of the plane, looking back at and past it. Released: it
  snaps back behind. Snap on the frame B changes, so the camera never swings through the plane.
- Same mechanism as the heli (#762): the chase heading is turned by PI, no second camera rig.
- B is no longer in `PLANE_BLOCKED`; the plane context lists B in the key help.

## Non-goals

- C camera views in the plane (#1676, sibling), touch look-back, the car mirror, any flight or camera tuning.

## Design

- `planeCamera(dt, s, snap)`: `th = chaseHeading(P.th, s < 0)`; seed with `heliChaseFrom(camPos, P, th, PLANE_CAM)`;
  on `snap` set `PLANE.cam = heliChaseSnap(P, th, PLANE.st.v, PLANE_CAM)`; step with `th` and `PLANE_CAM`.
  The existing `Math.max(c.pos.y, groundH(...) + 3)` floor stays.
- `stepCamera` passes `s, snap`: `else if (PLANE.on) planeCamera(dt, s, snap)`.
- `plane.js`: drop `'KeyB'` from `PLANE_BLOCKED`; update the comment and the `planeKeyAction` test.
- `controls.js`: add `entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' })` to `plane`.
- Ordering: lands **after PR#1667** (reuses its helpers) and **before #1676** (C views in the plane touch
  the same `planeCamera` and `stepCamera` lines). If PR#1667 is still open at dispatch, add the two helpers
  verbatim as in that PR (code in the plan) and expect a trivial merge on the second to land.

## Assumptions

- **A1** [high] Reuse `chaseHeading` / `heliChaseSnap` from PR#1667 instead of a plane-only camera.
  Rejected: a plane-specific look-back rig. `game.js:6288-6291` shows both cams are the same
  `heliChase*` pair with a different cfg.
- **A2** [med] Look-back is a pure heading flip (camera in front, looking back past the nose), like the heli;
  not a cockpit view. Rejected: an eye-level rear view. The plane has only the chase cam (`game.js:6290`).
- **A3** [med] Remove `KeyB` from `PLANE_BLOCKED` rather than leave it. It already works while blocked
  (`keys.KeyB` is set first, `game.js:4636`), but the list says "do nothing" and `planeKeyAction` is tested.
  Rejected: leaving it blocked, which would keep a misleading entry. After removal B falls through to the
  later handlers exactly as in the heli, where no list exists.
- **A4** [med] Key help gets a plane `lookBack` entry, not a core bar entry, so the key bar is unchanged
  (as #1667 does for the heli).
- **A5** [high] While B is held the ground floor (`groundH + 3`) still applies to the front camera;
  no extra clipping logic for a camera in front of the plane.

## Consequences

- `CAM.back` is true in the plane while B is held, as in the heli. `mirrorVisible` already hides the mirror
  when `PLANE.on` (`game.js:6342`), so nothing else changes.
- The first look-back frame after boarding snaps, since `PLANE.cam` is null then (`game.js:8485`).
