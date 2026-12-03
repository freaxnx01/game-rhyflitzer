# Sliding switches for on/off settings (#1061): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The six on/off settings (`#musicbtn`, `#setsound`, `#setmusic`, `#setshuffle`, `#setkeybar`, `#sethints`, `#cschair`) become sliding switches whose only state is `aria-checked`.

**Architecture:** One CSS component (`.sw` / `.sw-track` / `.sw-knob`) in `index.html`; the render functions write `aria-checked` and no text; click handlers unchanged. Strings `setOn/setOff/chairOn/chairOff` are deleted.

**Tech Stack:** vanilla HTML/CSS/JS, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-toggle-switches-design.md`

## Global Constraints

- Use Test-Driven Development for every task.
- index.html is one module: before adding a top-level name, `grep -n "<name>" index.html` (re-grep at implementation time). New ids/classes: `cschairlabel`, `sw`, `sw-btn`, `sw-track`, `sw-knob` (none exist on 2026-12-03).
- `menuMusicOn` / `menuMusicOff` stay (the toast at `index.html:5392` uses them). Every remaining string keeps de and en.
- Colours only from `:root` (`index.html:13`): track off `#3a404b` + border `var(--steel)`, on `var(--go)`; knob cream off / ink on; focus ring `var(--sun)`.
- Tests: node unit tests plus the listed Playwright files, in the foreground, never the full browser suite. No `blur()` on any switch except `#musicbtn` after a pointer click.

## Review Focus

- Hover on `#musicbtn` (yellow gradient): the green track must still read; Task 2's test checks the computed track colour on hover.
- `prefers-reduced-motion`: no transition; Task 2 checks the computed `transition-duration` under `page.emulate_media(reduced_motion="reduce")`.
- A keyboard toggle of `#musicbtn` must keep focus (only pointer clicks blur); Task 2.
- Phone width (390 px): `.st-row` two-column grid keeps the 56 px switch in column 2; `test_hints_row_shows_on_touch` still passes (Task 3).
- German: the label span of `#musicbtn` re-renders on `gg-langchange` (Task 2 reads it after `ggSetLang('de')`).

---

### Task 1: strings

**Files:** `strings.js:573-574, 676-677, 1506-1507, 1607-1608`, `tests/strings.test.mjs:308-311`.

- [ ] In `tests/strings.test.mjs` replace the four `setOn`/`setOff` asserts (lines 308-311) with: `for (const k of ['setOn', 'setOff', 'chairOn', 'chairOff']) assert.equal(k in STRINGS.en, false);` and the same for `STRINGS.de`.
- [ ] Run `node --test tests/strings.test.mjs`: fails (keys still present).
- [ ] Delete `setOn`, `setOff`, `chairOn`, `chairOff` from both language blocks in `strings.js`.
- [ ] Run `node --test tests/strings.test.mjs`: passes (the parity test at line 8 still holds). Commit: `refactor(strings): drop the on/off button texts (#1061)`.

### Task 2: the switch component and `#musicbtn`

**Files:** `index.html` (CSS next to `.btn.small` at 182; markup 727; `renderMusicBtn` 7205-7206), new `tests/test_switches.py`, `tests/test_radio.py:88, 186-193`, `tests/test_settings.py:110-121`.

**Produces:** markup pattern `<button class="sw" role="switch" aria-checked><span class="sw-track" aria-hidden="true"><span class="sw-knob"></span></span></button>`; `#musicbtn` with `class="btn small sw-btn"`, `role="switch"`, `aria-checked`, `<span data-i18n="setMusic">Music</span>` + the track.

- [ ] Write `tests/test_switches.py` (boot helper copied from `tests/test_start_screen.py`, `locale="en-US"`), tests:
  - `test_no_switch_says_on_or_off`: for every `[role=switch]` on the start screen and in the Settings dialog (click `#settingsbtn`): `textContent.trim()` is not in `{on, off, ein, aus, On, Off}` and the accessible name (`aria-labelledby` target's text or own text) is non-empty.
  - `test_musicbtn_space_toggles_and_keeps_focus`: `page.focus('#musicbtn')`, `press('Space')` → `aria-checked` flips, `document.activeElement.id == 'musicbtn'`; `page.click('#musicbtn')` → flips back, `activeElement.id != 'musicbtn'`.
  - `test_musicbtn_label_follows_the_language`: `page.evaluate("() => ggSetLang('de')")` → `#musicbtn [data-i18n]` text is `Musik`, `aria-checked` unchanged.
  - `test_track_colour_on_hover_and_reduced_motion`: `page.hover('#musicbtn')`, computed `background-color` of `#musicbtn .sw-track` is `rgb(127, 224, 160)` when checked; with `page.emulate_media(reduced_motion="reduce")` the knob's `transition-duration` is `0s`.
- [ ] Run `pytest tests/test_switches.py -x`: fails (no `.sw-track`, `aria-checked` missing).
- [ ] CSS after `.btn.small` (line 182):

```css
.sw{display:inline-flex;align-items:center;justify-content:center;min-width:56px;min-height:44px;padding:0;background:none;border:0;cursor:pointer}
.sw-track{position:relative;display:inline-block;width:44px;height:24px;box-sizing:border-box;border:2px solid var(--steel);border-radius:12px;background:#3a404b;transition:background .15s,border-color .15s}
.sw-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--cream);transition:transform .15s,background .15s}
[role=switch][aria-checked=true] .sw-track{background:var(--go);border-color:var(--go)}
[role=switch][aria-checked=true] .sw-knob{background:var(--ink);transform:translateX(20px)}
.sw:focus-visible{outline:none}.sw:focus-visible .sw-track{outline:3px solid var(--sun);outline-offset:3px}
.sw-btn{gap:10px}
@media (prefers-reduced-motion:reduce){.sw-track,.sw-knob{transition:none}}
```

- [ ] Markup at 727 as in **Produces**. `renderMusicBtn` sets only `aria-checked`; `$('musicbtn').onclick = (e) => { RADIO.cmd('power'); if (e.detail > 0) e.currentTarget.blur(); };`.
- [ ] Update `tests/test_radio.py:88` (`get_attribute('#musicbtn','aria-checked') == 'false'`), `:186-193` (`btn()` returns `{checked}`), `tests/test_settings.py:110,114,122-123` (`#musicbtn` → `checked`; drop `text`/`btn`).
- [ ] Run `pytest tests/test_switches.py tests/test_radio.py -k "music_button or menu_music_starts" tests/test_settings.py -k music_row -x`: pass. Commit: `feat(ui): sliding switch component, Music on the start screen (#1061)`.

### Task 3: the five Settings switches

**Files:** `index.html:896, 900, 904, 913, 917` (markup), `7284` (`sw` helper), `tests/test_settings.py:55-66, 114`, `tests/test_keybar.py:86-101`.

**Consumes:** Task 2's `.sw` markup.

- [ ] Extend `test_no_switch_says_on_or_off` (Task 2) so the dialog part also asserts the five ids are present with `class` containing `sw` and height ≥ 44 at a 390 × 844 viewport (reuse the touch boot of `test_hints_row_shows_on_touch`, `tests/test_settings.py:189`).
- [ ] Run it: fails (buttons still `.btn.small` with text).
- [ ] Replace the five `<button … class="btn small" … role="switch" …>on</button>` with the `.sw` pattern (keep ids and `aria-labelledby`). `sw = (id, on) => $(id).setAttribute('aria-checked', String(on));`.
- [ ] `tests/test_settings.py:55` drop `text`, `:66` → `{"checked": "false"}`; `:114` drop `text`, `:123` → `{"checked": "true"}`. `tests/test_keybar.py:86` delete the `label` line, `:101` → `assert state == "false"`.
- [ ] Run `pytest tests/test_switches.py tests/test_settings.py tests/test_keybar.py -k "settings_toggle or sound_switch or music_row or shuffle or hints" -x`: pass. Commit: `feat(settings): the five switches slide (#1061)`.

### Task 4: the armchair switch in the car select

**Files:** `index.html:519-521` (CSS), `942` (markup), `7351` (render), `tests/test_carselect.py:386-389, 436-437`.

- [ ] `chair_state` (`tests/test_carselect.py:386`) returns `checked: getAttribute('aria-checked')` and `role`, no `pressed`/`text`; `:436-437` → `off["checked"] == "false"`, `on["checked"] == "true"`, `on["role"] == "switch"`.
- [ ] Run `pytest tests/test_carselect.py -k chair_persists -x`: fails.
- [ ] Markup: `<div id="cschairrow" hidden><div class="cs-label" id="cschairlabel"><span data-i18n="chairLabel">Armchair on the roof</span></div><button id="cschair" class="sw" type="button" role="switch" aria-checked="false" aria-labelledby="cschairlabel"><span class="sw-track" aria-hidden="true"><span class="sw-knob"></span></span></button></div>`. Line 7351: `$('cschair').setAttribute('aria-checked', String(CHOICE.chair === true));` and no `textContent`. Delete the `#cschair` rules at 520-521 and `#cschair:focus-visible` from the selector list at 519.
- [ ] Run `pytest tests/test_carselect.py -k "chair or phone_layout" -x`: pass (`minBtn` ≥ 44 still holds, the `.sw` is 44 px). Commit: `feat(carselect): the armchair toggle slides (#1061)`.

### Task 5: changelog and playtest

**Files:** `CHANGELOG.md` (`[Unreleased]` → `### Changed`, newest first; create the section if missing).

- [ ] `grep -n "setOn\|setOff\|chairOn\|chairOff\|aria-pressed=\"true\" style" index.html strings.js`: no hits for the removed keys; `#musicbtn` no longer carries `aria-pressed`.
- [ ] Run `node --test tests/*.test.mjs` and `pytest tests/test_switches.py tests/test_start_screen.py -x` (start-bar order, `SECONDARY` list unchanged): pass.
- [ ] Entry with `TZ=Europe/Zurich date '+%F %H:%M'`:
  `- \`<timestamp>\` Die Einstellungen **Ton, Musik, Zufallswiedergabe, Tastenleiste, Hinweise** und der **Sessel auf dem Dach** sind jetzt **Schiebeschalter**: der Knopf zeigt den Zustand, kein «ein/aus» mehr als Text. Auch per <kbd>Tab</kbd> und <kbd>Leertaste</kbd> bedienbar.`
- [ ] Commit: `docs(changelog): sliding switches (#1061)`. Push the branch, then playtest in a real browser (empty console, mouse + keyboard on all six switches, phone width).
