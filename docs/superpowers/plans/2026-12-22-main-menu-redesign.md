# Main menu redesign: four tiles over the intro - Implementation Plan

**Goal:** Replace the 12 big + 7 small start buttons with four tiles (Drive, Challenges ▸, Time travel ▸, With friends), a text-link row and a mini attribution line.
**Architecture:** A new pure module `menugroups.js` owns the button-to-group map and the tile state; `game.js` renders and wires it. Sub-row buttons keep their ids and handlers.
**Tech Stack:** Vanilla JS, `node --test`, Playwright on the GPU browser (`PW_CDP_ENDPOINT`).
**Spec:** `docs/superpowers/specs/2026-12-22-main-menu-redesign-design.md` (approved, do not reopen).

## Global Constraints
- Start from `main` (584087f5; line numbers are from it), branch `fix/menu-drop-tags`, one PR.
- TDD: node test first for pure logic; browser tests only in affected files, foreground, never SwiftShader.
- Strings de + en in `strings.js`; delete keys left unused (grep first; `reloadBtn` stays, `#pausereload` uses it).
- Keep the ids of moved buttons (`startbtn`, `blitzbtn`, `huntbtn`, `viewbtn`, `deliverybtn`, `erabtn`, `futurebtn`, `tutorialbtn`, `cruisebtn`, `mpbtn`): ~150 tests click them.
- **Tests and closed sub-rows:** a test-only `window.__MENU_FLAT = true`, set by a conftest hook, makes `game.js` show all sub-rows open and never collapse them. `test_start_screen.py` sets it `false` for the real collapse tests. No patching of `page.click`.
- `#mmhstatus` and `#blurb` stay in the DOM with class `sr-only` (still visible to Playwright): ~40 tests wait on `#mmhstatus.real`.

## Review Focus
- Tile rules (Task 2) match `renderModeButtons` (game.js:7778).
- Focus rules: `startModeButton`, `refocusStart`; touch focuses nothing.
- No removed control is lost (car, style, reload, music, YouTube, sources, world).

### Task 1: Remove the subtitle tag and the car tag
**Files:** `game.js`, `index.html`, `strings.js`, `tests/test_i18n.py`, `tests/test_start_screen.py`

- `index.html`: delete `<div class="tags">` with `.sub` and `#cartag` (~925), the `.tags` and `.start .sub,.tag` rules (~245), the `.tags`/`.sub,.tag` line in the 600 px query (~431); keep `.tag i` only if still used.
- `game.js`: drop the `$('cartagname')` assignment in `renderStartScreen` (7794) and the `$('subversion')` line (~7989).
- `strings.js`: delete `carTag` (en, de).
- `tests/test_i18n.py`: drop the `sub` field and its `re.fullmatch` assert.
- `tests/test_start_screen.py` `test_phone_layout_and_screenshots`: read `car: !!#cartag, sub: !!#overlay .start .sub`, assert both `is False`.
- Verify `test_i18n.py -k stored_language`, `test_start_screen.py -k phone_layout`; commit.

### Task 2: Pure module `menugroups.js`
**Files:** `menugroups.js`, `tests/menugroups.test.mjs`

- `MENU_GROUPS = { challenges: [startbtn, blitzbtn, huntbtn, viewbtn, deliverybtn], time: [erabtn, futurebtn] }`; `groupOf(id)` gives the group or `null`.
- `tileState(children)` takes `[{id, hidden, disabled, isNew, title}]`, returns `{hidden, disabled, isNew, title}`: hidden when all children hidden; disabled when all visible ones are, with the first visible title; new when any visible child is.
- `groupToOpen(buttonId)` (group or null); `toggleGroup(open, name)` (null if already open).
- Tests first: `groupOf_unknownId_returnsNull`, `groupOf_deliverybtn_isChallenges`, `tileState_allChildrenHidden_hidesTile`, `tileState_someChildrenHidden_tileStaysVisible` (RACELESS), `tileState_allVisibleDisabled_disablesWithFirstTitle`, `tileState_oneEnabled_staysEnabled`, `tileState_hiddenNewChild_isNotNew`, `tileState_anyNewChild_isNew`, `toggleGroup_sameName_closes`, `groupToOpen_cruisebtn_returnsNull`.
- Run `node --test tests/menugroups.test.mjs`; commit.

### Task 3: Markup, CSS, strings
**Files:** `index.html`, `strings.js`

- `index.html` (~923-988): keep `.logo`, `.mid`. Replace the bar rows with `.tiles`: `#cruisebtn` (primary), `#challengesbtn`, `#timebtn` (`aria-expanded`, `aria-controls`), `#mpbtn`. Above it `.subrow[role=group][hidden]` `#sub-challenges` and `#sub-time` (children moved, `#timegroup` dropped). Below `.links`: `#tutorialbtn` (text-link style), `#aboutbtn`, `#settingsbtn`.
- Delete `#carbtn`, `#worldbtn`, `#ytbtn`, `#stylebtn2`, `#musicbtn`, `#reloadbtn`, `#sources`, the secondary-row and `#timegroup` CSS (~284), the 600 px rules for them (~433-436).
- Edition plate: `<button id="editionbtn">` wrapping `<span id="edition">` plus ` ▾`. `.foot`: `<a id="credit">` left, `#loadtime` right.
- CSS: one centred tile row on `.btn`/`.btn.primary`, selected = `[aria-expanded=true]`, `.subrow` in `rgba(20,23,29,.78)` right above; at 600 px tiles 2x2, sub-row wraps. Keep `.touring` and the `.loading:has(#attractstills.on)` hide (~291) working with `.tiles`.
- `strings.js` new: `tileDrive` (Losfahren/Drive), `tileChallenges` (Herausforderungen/Challenges), `tileTime` (Zeitreise/Time travel), `tileFriends` (Mit Freunden/With friends), `tileChallengesText`, `tileTimeText`, `tileFriendsText`, `firstSteps` (Erste Schritte/First steps), `creditLine` (de "© OpenStreetMap-Mitwirkende · swisstopo", en "© OpenStreetMap contributors · swisstopo"), `editionPick` (Welt wählen/Choose world). Remove `chooseCar`, `ytChannel`, `sourcesLink`, `worldBtn`, `mpBtn`.

### Task 4: Wire it in game.js
**Files:** `game.js`

- Import from `./menugroups.js`. `renderTiles()` computes `tileState` per tile, sets `hidden`/`disabled`/title/`data-new` (#2051 chip) on `#challengesbtn`, `#timebtn`; called at the end of `renderModeButtons` (7778) and in `renderStartScreen` (7794, after the NEW loop).
- `setOpenGroup(name)`: one sub-row open, `aria-expanded` follows; a disabled tile never opens; tile click toggles; Esc closes and refocuses the tile. `__MENU_FLAT` keeps all open.
- `startModeButton` (7796)/`focusStart` (7804): open `groupToOpen(START_MODE)` and focus the child; Cruise focuses `#cruisebtn`; `WORLD_GONE` focuses `#editionbtn`. First visit (7811): `#tutorialbtn` keeps `.first` and gets the focus (START_MODE `tutorial`).
- Hover/focus text for the tiles beside 7812; add the tiles to `reserveSlotHeight` texts (7766) and `SLOT_BUTTONS` (7819); `#ovtext:empty` takes no space.
- `#editionbtn.onclick = openWorlds` (replaces 8091), same disabled rules as old `#worldbtn`, `aria-label = tr('editionPick')`; `closeWorlds` (7975) and `closeCarSel` (8099) refocus `#editionbtn` / `#cruisebtn`.
- `#credit` click: `openAbout('start')` then `selectAboutTab(3, false)` (`#abouttab-sources`).
- Delete dead code: `musicbtn` handler and `renderMusicBtn` (7937-7938), `stylebtn2` in 4494 and 5260, `reloadbtn` onclick (8006), `carbtn` onclick (8148).
- Add `window.__mm.openCarSel = openCarSel` beside the other hooks (~860).

### Task 5: Start-screen and i18n browser tests
**Files:** `tests/conftest.py`, `tests/menu_flat.py`, `tests/test_start_screen.py`, `tests/test_i18n.py`, `tests/test_new_label.py`

- `menu_flat.py`: `flat_new_context`/`flat_new_page` add the init script; install next to the `hermetic_api` hooks (conftest.py:58-70).
- `test_start_screen.py` (`boot(..., flat=False)`): rewrite `BAR`/`SECONDARY` and `test_bar_order_focus_order_and_enter_starts`; new `test_tile_opens_one_subrow_and_closes_again`, `test_start_mode_in_subrow_opens_it_and_focuses_it` (`?mode=blitz`), `test_locked_tile_is_disabled_with_tooltip` (stage-2 wait: Cruise ok), `test_first_visit_glows_first_steps`, `test_attribution_link_opens_about_on_sources`, `test_edition_plate_opens_worlds`, `test_removed_controls_are_gone`; phone: 2x2 tiles, no horizontal scroll. Fix or delete the timegroup, youtube and bar-height tests.
- `test_i18n.py` (~103-107): drop `#stylebtn2`, `#sources`; add tile labels, `#credit`, `#editionbtn` aria-label in de. `test_new_label.py`: a NEW child gives its tile a chip.

### Task 6: Migrate tests off removed controls
**Files:** `tests/test_attract.py`, `tests/test_depot.py`, `tests/test_shadow.py`, `tests/test_analytics.py`, `tests/test_carselect.py`, `tests/test_hatchback.py`, `tests/test_mirror.py`, `tests/test_xss.py`, `tests/test_gallery.py`, `tests/test_world.py`, `tests/test_region.py`, `tests/test_radio.py`, `tests/test_switches.py`, `tests/test_settings.py`, `tests/test_pwa.py`, `tests/pwa.test.mjs`, `tests/test_keyboard_hint.py`

- `#carbtn` clicks: `page.evaluate("() => window.__mm.openCarSel()")`; carselect:86-87, 155, 282-285 follow the new order and focus.
- `#worldbtn` becomes `#editionbtn` (region:116 drops `#stylebtn2`). `#musicbtn` tests use `#settingsbtn` then `#setmusic` (attract:650 drops music). `#reloadbtn` checks use `#pausereload` (pwa.test.mjs 37-41). keyboard_hint:58 uses `#overlay .tiles button`.
- Grep `tests/` and `scripts/` once more for `#timegroup`, `.bar .row`, `.secondary`, `#sources`.

### Task 7: Verification
**Files:** none (verification only)

- `node --test tests/menugroups.test.mjs tests/startscreen.test.mjs tests/newlabel.test.mjs tests/pwa.test.mjs`
- GPU browser, foreground: `test_start_screen.py`, `test_i18n.py`, `test_new_label.py`, `test_carselect.py`, `test_switches.py`, `test_pwa.py`, `test_region.py`, `test_world.py`, plus `test_blitz.py`, `test_future_mode.py`, `test_era_toggle.py`, `test_delivery.py`. Not the full suite.

### Task 8: CHANGELOG
**Files:** `CHANGELOG.md`

Under `## [Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
- `<ts>` Das **Hauptmenü** besteht nur noch aus vier Kacheln, so bleibt die **Intro** dahinter sichtbar; Auto, Stil und Musik findest Du in der Pause und in den Einstellungen.
  - en: The **main menu** is now four tiles so the **Intro** behind it stays visible; car, style and music live in the pause menu and Settings.
