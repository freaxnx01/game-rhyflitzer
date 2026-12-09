# Hiding the place names (#803): design

## Intent

The maintainer asked (2026-11-09): „Man muss nebst HUD-Elementen auch Ortsnamen ausblenden können.“ The big 3D village
names (STEIN, OBERMUMPF, MÜNCHWILEN …, `VILLAGES` in `world.js:1217-1236`, drawn as sprites by `updateVillageNames`
in `game.js:2933-2937`) ignore depth and fog and stay on screen when Ctrl+H hides the HUD (`toggleHudShown`,
`game.js:8874`; the CSS in `index.html:21` only hides DOM elements). In a screenshot or video (#536, #749, #766) from a
hill they dominate the frame. Players who prefer a clean view need a way to turn them off for good.

Goals: Ctrl+H hides the place names along with the HUD and brings them back with it; a persistent switch
„Ortsnamen / Place names“ in the Settings dialog (reachable from pause); a Playwright test.
Non-goals: distance fading or landmark-occlusion logic (the names already fade with distance, `villageFade`,
`world.js:1250-1255`); street names, address labels and facade labels; the minimap's names (already hidden with the HUD).
Anti-goals: a second source of truth for "HUD off" that can drift from `body.hud-off`; a camera path or `shots.py`
clean frame that still shows the names.

## Approaches

1. **Chosen: both.** A name is drawn only when the setting is on **and** `body.hud-off` is not set. Ctrl+H stays the
   one-key "clean frame", the setting is the permanent opt-out. Satisfies both readings of the issue's first AC.
2. Rejected: Ctrl+H only. No persistent opt-out, but the AC asks for a switch that survives a reload.
3. Rejected: own switch only, Ctrl+H unchanged. Then a "HUD off" screenshot still carries the names, which is the
   exact complaint.

## Design

- **Store and rule** (pure, in `settings.js`, unit-tested in `tests/settings.test.mjs`):
  `SETTINGS_STORE.placeLabels = 'mm.placeLabels'`; `placeLabelsOnFrom(stored)` is `stored !== '0'` (default on, like
  `keybarOnFrom`, `controls.js:114`); `placeLabelsShown(settingOn, hudOff)` is `settingOn && !hudOff`.
- **State** in `game.js`: `const PLACE_LABELS = { on: placeLabelsOnFrom(<localStorage read>) }` and
  `setPlaceLabelsOn(on)` writing `'1'`/`'0'`, both in try/catch like `toggleKeybar` (`game.js:5242`).
- **Render**: `updateVillageNames` computes `VILLAGE_SIGNS.shown` as today but returns `[]` when
  `!placeLabelsShown(PLACE_LABELS.on, document.body.classList.contains('hud-off'))`. The class is read every frame,
  so the camera-path flight (`game.js:9233`) and `scripts/shots.py` `clean_frame` (which add the class directly, not via
  `toggleHudShown`) hide the names too, and the names come back the frame the class goes.
- **UI**: a new `st-row` in the Settings › Display section of `index.html` (after the hints row), a `sw` switch
  `#setplacelabels` labelled `setPlaceLabels` with caption `setPlaceLabelsCap`. `renderSettings` sets its
  `aria-checked`; its `onclick` flips `PLACE_LABELS` and re-renders. Shown on touch too (unlike the key bar).
- **Strings** (`strings.js`, en/de): `setPlaceLabels`: "Place names" / "Ortsnamen";
  `setPlaceLabelsCap`: "the big village names over the landscape; Ctrl+H hides them too" /
  "die grossen Dorfnamen über der Landschaft; Ctrl+H blendet sie auch aus". Help text `keyHud`
  (`index.html:677` + strings) gains "place names" / "Ortsnamen".
- **Debug hook**: `window.__mm.placeLabels = () => ({ on: PLACE_LABELS.on })`; the existing `__mm.villageSprites()`
  (`game.js:5763`) already lists only visible sprites and is what the test asserts on.
- **Test** `tests/test_place_labels.py` (Playwright, needs `data/world_hochrhein.json`, which is tracked): place the car
  1.5 km east of Sisseln (as `test_village_names.py` does), assert SISSELN visible; Ctrl+H → no visible sprite;
  Ctrl+H → visible again; Settings switch off → none, reload → still none and `mm.placeLabels === '0'`; on → visible.

## Left to the builder

Exact placement of the new code lines, CSS (none expected, the row reuses `st-row`), and the CHANGELOG wording.
