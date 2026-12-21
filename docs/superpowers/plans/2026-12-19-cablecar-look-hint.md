# Cable car look-around hint Implementation Plan (#2302)

**Goal:** show how to look around in the cabin via `#tuthint` from boarding. **Spec:** `docs/superpowers/specs/2026-12-19-cablecar-look-hint-design.md`.
**Constraint:** buildless; verify only `tests/test_cablecar.py` (targeted), no full suite.

### Task 1: Strings (de + en)

**Files:** `strings.js`

- [ ] Add next to `tourHintDrueben` in the en table (~line 278):
  `tourHintCabin: 'Click once, then move the mouse to look around. Esc pauses.',   // #2302`
  `tourHintCabinTouch: 'Swipe to look around.',   // #2302`
- [ ] Add in the de table (~line 1419):
  `tourHintCabin: 'Klick einmal, dann schau mit der Maus umher. Esc pausiert.',   // #2302`
  `tourHintCabinTouch: 'Wisch, um Dich umzuschauen.',   // #2302`

### Task 2: Failing test first

**Files:** `tests/test_cablecar.py`

- [ ] At line ~200 replace `assert riding_hud["hint"] == "", riding_hud` with an assertion that the hint equals the en `tourHintCabin` text (desktop, non-coarse browser). Do the same for the German block near line ~288 with the de text.
- [ ] Run `python3 tests/test_cablecar.py` (or its pytest form); expect these assertions to fail.

### Task 3: Render the cabin hint

**Files:** `game.js`

- [ ] In `stepTourRide` (game.js ~7227) change the riding branch to
  `if (cableRiding()) { renderTourHint(tr(TUT_COARSE ? 'tourHintCabinTouch' : 'tourHintCabin')); R.target = null; tutMark.visible = false; return; }`
  and update its comment (aboard: how to look around, #2302). `TUT_COARSE` is defined at game.js:7013, before use.
- [ ] Run the cablecar test; it passes. Confirm the arrival path still shows `tourHintDrueben`.

### Task 4: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]`, newest first, with a Zurich-time timestamp (`TZ=Europe/Zurich date '+%F %H:%M'`):
  "In the cable car's cabin the tour now tells you right away how to **look around** (mouse, or swipe on touch)."
