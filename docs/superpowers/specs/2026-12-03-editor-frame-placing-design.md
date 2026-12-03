# Editor: easier frame placing (#1306)

## Problem

In the region editor (`editor/`) the 4 x 4 km frame is an overlay box (`#frame`, a sibling of `#map`) with a body and four
44 px corner buttons (`editor/editor.css:16`). Zoomed out the frame is a few px wide, the handles (centred on the corners)
cover the whole body, so a grab resizes instead of moving; tester: "the frame can only be moved once zoomed in far enough".
There is also no way to put the frame somewhere far away short of panning and dragging it in tiny steps.

## Design (two small changes, mouse and touch alike)

1. **Compact mode: handles hide when the frame is small on screen.** A pure helper `handlesFit(wPx, hPx)` in `editor/geo.js`
   is true when the shorter on-screen side is at least `HANDLE_MIN_PX` (132 = 3 x 44, so the 44 px targets never overlap
   and the body keeps a 44 px core). `frame.js#refresh` toggles a `compact` class on `#frame`; CSS hides `.h` there. In
   compact mode the whole frame is a move target. Resizing needs zoom-in (as today), the keyboard (Shift + arrows) or a tap
   placement followed by zoom.
2. **Tap/click the map to put the frame there.** Leaflet's `map.on('click')` (fires for a mouse click or a tap, never after a
   pan or drag, so panning is unaffected) centres the current frame on the point: a pure helper
   `centreRectAt(rect, [E, N])` in `editor/geo.js` keeps width/height and snaps to the 250 m grid. It goes through the
   normal commit path (outline check, preview, `?bbox=`). Taps on the frame itself never reach the map (the overlay is a
   sibling), so move-by-drag is unchanged. Active only while the editor state is `edit`.
3. The hint text (`hint` in `editor/strings.js`, de and en) gains one sentence: tap the map to put the frame there.

## Rejected

- **Drag out a new rectangle**: a plain drag on the map is panning; it needs a draw mode toggle, a second gesture on phones
  and clamp/snap rules for the drag. Tap-to-place plus the existing corner resize covers the need with far less.
- **Scaling the handles with the frame**: at a few px they would be untappable anyway; hiding is simpler and predictable.

## Assumptions

- **A1** [high] Handles are hidden, not shrunk, below the threshold. Rejected: proportional handle size. The frame at
  zoom 7 is tens of px; any handle under 44 px fails the touch-target size the page already uses (`editor/editor.css:16`).
- **A2** [high] Tap-to-place keeps the current size (default 2 x 2 km, `editor/geo.js:5`). Rejected: reset to 4 x 4 km.
  Users who resized keep their size.
- **A3** [med] Threshold 132 px on the shorter side. Rejected: 88 px (two handles' width, body core only 0). Value is one
  constant and easy to tune.
- **A4** [med] The click is handled inside `frame.js` (it already owns `commit`, `toLv95`), with one `canPlace` option from
  `editor.js`. Rejected: a listener in `editor.js` (more overlap with #1312 search box work).
- **A5** [high] No new strings keys: only the two existing `hint` values change, so de/en key parity
  (`tests/editor-strings.test.mjs`) holds. The German hint test (`tests/test_editor.py:376`, "Grösse") stays valid.
- **A6** [med] Placing outside Switzerland is allowed; the frame turns red and Build stays disabled, as after a drag.
- **A7** [med] A double-click on the map zooms (Leaflet) after two clicks. Placement is delayed 250 ms and cancelled by `dblclick`, so the frame does not hop under the cursor first (the second click would otherwise land on the frame, not the map, and the zoom would be lost).

## Consequences

- At low zoom the frame can no longer be resized by handle; the user zooms in, or uses Shift + arrows.
- Every map tap in `edit` state moves the frame (and fires a preview request after 400 ms); a tester who taps the map
  to focus it will move the frame. Panning and pinch-zoom are unaffected.
- File overlap with #1312 (place search): `editor/strings.js` (different keys, same `hint`-neighbouring lines) and
  possibly `editor/editor.js` (one added option in the `createFrame(...)` call here).

## Acceptance criteria

- Zoomed out until the frame is under 132 px, no handle is shown and dragging the frame moves it.
- Zoomed in, the four handles show and resizing works as before.
- Clicking or tapping the map outside the frame centres the frame there (250 m grid, size kept), the URL `?bbox=` follows.
- Panning the map by drag does not move the frame.
- Min 1 x 1 km, max 4 x 4 km and the 250 m grid still hold.
