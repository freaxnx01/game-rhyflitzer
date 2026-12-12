# Drop the blank garage tiles Implementation Plan (#1971)

**Goal:** remove `#csgarage` tiles; tests pick cars through the gallery.
**Spec:** `docs/superpowers/specs/2026-12-12-drop-garage-tiles-design.md`

## Global Constraints
- No new packages. Browser tests run with `PW_CDP_ENDPOINT` set by the runner; run only the touched test files, not the full suite.
- CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, for the player: the blank squares under Garage are gone, **All vehicles** shows every car.

## Review Focus
- The multiplayer guest still sees only cars of the lobby class (the gallery uses `pickableIds`).
- Picking a car from the gallery closes it and leaves the selection screen open (`$('csgallery').onclick` → `hideGallery(); selectVehicle(id)`).
- The XSS test still proves a poisoned vehicle name is escaped (now in `.cs-tname` of the gallery).

### Task 1: test helper and test migration (RED)
**Files:** Modify `tests/conftest.py` (or the shared helper module the browser tests already import from — check with `grep -n "^def " tests/conftest.py`); `tests/test_carselect.py`, `tests/test_multiplayer_lobby.py`, `tests/test_xss.py`, `tests/test_mini_model.py`, `tests/test_mixer_model.py`, `tests/test_hatchback.py`, `tests/test_bulldog_model.py`, `tests/test_depot.py`, `tests/test_fizz_model.py`
**Produces:** `pick_vehicle(page, vid: str, timeout=120000) -> None` — clicks `#csgallerybtn` unless `#csgallery` is already shown, clicks the `all` chip (`#csgallery button[data-type=all]`), then `#csgallery button[data-id="<vid>"]`, and waits until `window.__mm.carsel().open` is still true and `#csgallery` is hidden.
- [ ] Replace each `page.click('#csgarage button[data-id=X]')` with `pick_vehicle(page, 'X')`.
- [ ] `test_carselect.py` reads of `#csgarage button` `aria-pressed` (lines ~87, ~180): read the selected id from `window.__mm.carsel()` / `window.__mm.vehicle()` instead, or assert on `#csgallery [aria-pressed=true]` after opening the gallery; keep the `#csgaragelabel` count assertions. Line ~185 ("a tile selects too, and keeps the focus"): replace with a gallery pick; drop the focus clause (the gallery moves focus to `#csrace`).
- [ ] Add `test_garage_has_no_blank_tiles`: open the selection screen, assert `document.querySelector('#csgarage') === null`, `#csgaragelabel` text matches `/Garage · \d+/`, `#csgallerybtn` visible.
- [ ] `test_multiplayer_lobby.py:116`: `offered` = ids from `#csgallery .cs-thumb` after clicking `#csgallerybtn` (it already opens the gallery two lines later; move the click up and drop the duplicate).
- [ ] `test_xss.py:199-200`: open the gallery, `clean(page, "#csgallery")`, labels from `#csgallery .cs-tname` text.
- [ ] Run `test_carselect.py::test_garage_has_no_blank_tiles` → FAIL (`#csgarage` still exists). Commit and push.

### Task 2: remove the tiles (GREEN)
**Files:** Modify `index.html`, `game.js`, `CHANGELOG.md`
- [ ] Remove markup, CSS and handler as listed in the spec. `grep -n "csgarage\|cs-tiles" index.html game.js` prints nothing.
- [ ] Run `node --test tests/*.mjs` and the ten touched Python test files with `python3 -m pytest -q -p no:cacheprovider <files>` → all pass.
- [ ] CHANGELOG entry; commit `refactor(carsel): drop the blank garage tiles (#1971)`; push.
