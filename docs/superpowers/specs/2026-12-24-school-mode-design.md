# School mode for showing how 3D works (#2618) - design

Context: class visit at Schule Sisseln (#1178, milestone `schule-ready`). The teacher shows at the beamer what a 3D world is made of.

## Decisions

- **Where it lives:** a "School mode" block in the debug panel (`#debug` in `index.html`, next to the ground grid button). The phone hamburger menu already has the wireframe and black-and-white rows (`controls.js:28-29`); it gets no new rows, the lesson runs on the laptop at the beamer. The debug panel is already toggled by its own key and works on touch.
- **Reuse, not duplicate:** the block's Wireframe and Black-and-white buttons call the existing handlers (`WIRE_VIEW` from `wireframe.js`, `toggleMono` at `game.js:11357`) and show their state like `MENU_TOGGLES` (`game.js:5345`). No new key for them.
- **New toggles:**
  1. **Textures off/on:** off replaces every material's `map` by its average colour (flat colours), on restores the maps. Materials created later (streamed tiles) are caught by a re-sweep every 2 s while off. Pure bookkeeping lives in a new `schoolmode.js` (no three.js import, runs under `node --test` on fakes, like `wireframe.js`).
  2. **Big coordinates:** a large overlay (`#schoolcoords`) with the car's game x/z and LV95 E/N (reuse `debugPosition`, `debug.js:26`), refreshed with the debug tick.
  3. **Light direction:** two range inputs, azimuth 0-360 deg and elevation 5-90 deg, plus a Reset button. They replace the fixed offset `(-300, 400, -200)` that `camTail` (`game.js:7499`) puts into `sun.position`; default values reproduce it exactly (`SUN_OFFSET`, `sunlight.js:6`).
- **i18n:** all labels via `data-i18n` and `strings.js` en + de (`dbg*` keys, see `dbgGroundGrid`, `strings.js:478`/`1736`). German with real umlauts.
- **State:** not persisted; a reload returns to the normal game (a class demo must never start in flat colours by accident).

## Assumptions

- **A1** [high] Debug panel, not hamburger menu. Rejected: new menu rows; wireframe and mono rows already exist there and the demo is on a laptop.
- **A2** [high] Flat colour = average colour of the texture image, sampled once per texture on a 1x1 canvas, cached. Rejected: shader override (would lose per-material colour).
- **A3** [med] Sun controls move the direction only, not intensity or the sky sprite.

## Consequences

- Toggling textures recompiles materials once; a short hitch on toggle is expected.
- Shadows follow the new light direction automatically (same `sun`).

## Acceptance criteria

- Debug panel has a "School mode" / "Schulmodus" block with buttons Wireframe, Black and white, Textures, Coordinates and the two light sliders with Reset.
- Wireframe and Black and white buttons act exactly like Ctrl+G / Ctrl+B and show their state.
- Textures off shows flat colours; on restores the original look; streamed tiles follow.
- Big coordinates show the car's x/z and LV95 E/N and update while driving.
- Light sliders move the sun and its shadows; Reset restores the default `(-300, 400, -200)`.
- en and de labels; reload resets everything.
