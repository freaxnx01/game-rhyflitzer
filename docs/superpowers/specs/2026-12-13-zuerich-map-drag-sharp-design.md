# Zürich PoC map: pan by left-drag, sharp at every zoom (#1987)

## Problem

The big map of the Zürich PoC (<kbd>M</kbd>, held <kbd>Tab</kbd>; `poc/webgpu-zuerich/js/zuerich-map.js`) zooms with the wheel
since #1797, but:

- it cannot be moved: once zoomed in, the only way to see another part is to zoom out and in again elsewhere;
- it goes soft when zoomed in. The whole frame (8500 × 6500 m) is painted once into a layer at `BIG_PX_PER_M = 0.25`
  (2125 × 1625 px, `zuerich-map.js:13`) and `drawBig` blits the zoomed part of it with `drawImage` (`zuerich-map.js:340-341`).
  At 8× on a ~1600 px wide map that is ~1.5 canvas px per metre drawn from 0.25 px per metre: a 6× upscale. Even at 1× a
  full-screen map on a 1920 px screen wants ~0.45 px/m, so it is already a little soft.

## Goal

- Holding the **left mouse button and dragging** on the big map moves the map with the pointer.
- The map is **repainted at the canvas's own resolution** for the part it shows, at every zoom level, so roads, water,
  green and tunnels stay crisp.

## Scope

In: the big map of the Zürich PoC (M map and Tab map), both modes of `createMaps`.
Out: the minimap; the Hochrhein game's map (already sharp since #1063, `CHANGELOG.md:181`; drag there is a separate wish);
raising `MAP_ZOOM_MAX`.

## Design

### Drag vs. click

A press of the primary button on `#map-big` starts a *press*. It becomes a **drag** once the pointer has moved
`DRAG_THRESHOLD_PX = 4` CSS px from where it went down; below that it stays a click. While dragging, the shown box is
the box at press start moved by the pointer's offset converted to metres (`panBox`), so the world point under the pointer
stays under it; the box keeps its size and never leaves the frame (at 1× it therefore does not move). Pointer capture keeps
the drag alive when the pointer leaves the canvas. The canvas shows `cursor: grab`, while dragging `grabbing`.

A double-click still beams the car (`onBeam`), but only when **neither of its two presses was a drag**
(`beamAllowed`), so a drag followed by a quick click does not beam by accident.

### Sharp layer

The existing whole-frame layer stays as an instant fallback: it is cheap to blit and always covers everything.
On top of it there is one **sharp layer**: a canvas painted with the same paint functions (water, far boxes, green, water
again, roads, tunnels — the coarse layer's order) for a world box `cover` at exactly the pixels per metre the map is drawn
at now (`mapW_px / shownWidth`).

- `cover = sharpCover(shown, frame, pxPerMetre)`: the shown box grown by `SHARP_OVERSCAN = 0.5` of its size on each side,
  capped at `SHARP_MAX_PX = 4096` px across (never smaller than `shown`), clamped to the frame. The overscan lets most
  drags blit from the sharp layer without a repaint.
- `drawBig` blits from the sharp layer when `needsSharpRepaint(sharp, shown, pxPerMetre)` is false (the scale matches
  within 0.5 % and `shown` lies inside `cover`); otherwise it blits the coarse layer as today and makes sure a repaint is
  scheduled.
- The repaint runs `SHARP_SETTLE_MS = 120` ms after the last wheel or drag move (each interaction restarts the timer), and
  once the overlay is open and map.json has arrived. It is synchronous and only paints roads whose points come near
  `cover` and far boxes whose centre is within 100 m of it; green is unpacked once when map.json arrives.
- Spots, labels, the car arrow, "N" and the hint are drawn per frame on the canvas as today, so they were never soft.

The hint line reads `Mausrad: zoomen · Ziehen: verschieben · Doppelklick: hinbeamen`.

For tests, `maps.sharp` returns `{ box, pxPerMetre }` of the sharp layer (or `null`) and the debug hook's `state()`
exposes it as `mapSharp` next to `mapShown`.

### Pure parts

New in `zuerich-map-math.js` (no DOM, node-testable): `DRAG_THRESHOLD_PX`, `isDrag`, `panBox`, `SHARP_OVERSCAN`,
`SHARP_MAX_PX`, `sharpCover`, `needsSharpRepaint`, `beamAllowed`. New export in `zuerich-map.js`: `paintSharpView`.
`paintMapRoads` takes the layer's pixels per metre (default `BIG_PX_PER_M`, so the coarse layer is unchanged).

## Acceptance criteria

- Zoomed in on the M or Tab map, a left-drag moves the map with the pointer; releasing keeps the new view.
- A press that moves less than 4 px does not move the map; a double-click whose presses did not drag still beams.
- A double-click right after a drag does not beam.
- The map never shows outside the frame; at 1× a drag does nothing.
- After zooming or dragging settles, the map is repainted at the canvas's resolution (`mapSharp.pxPerMetre` ≈ canvas px
  per metre and `mapSharp.box` contains `mapShown`).
- Closing and reopening still resets the zoom (#1797); no console errors.
- Unit tests for every new pure function and for `paintSharpView`; one Playwright test for drag + sharp repaint.
- An entry in `poc/webgpu-zuerich/CHANGELOG.md` under `[Unreleased]`, German with an `en:` line.

## Risks

- A sharp repaint of all of map.json (~9 900 roads, ~31 000 points) at 1× may take tens of ms on a weak machine; it
  happens only once per settled view, not per frame.
- Memory: the sharp canvas is at most `SHARP_MAX_PX` (or the canvas size, if larger) on its long side, i.e. a few tens of
  MB at worst.
