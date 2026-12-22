# Key caps in the on-foot line and tour hints Implementation Plan (#2311)

Spec: `docs/superpowers/specs/2026-12-20-keycaps-foot-tour-hints-design.md`. TDD: node tests first (`node --test tests/keycaps.test.mjs tests/strings.test.mjs tests/foot.test.mjs`). Playwright only for the touched files, on the GPU browser (`PW_CDP_ENDPOINT`), run in the foreground. No new dependency; `capsInline` and `stripCaps` already exist in `keycaps.js`.

### Task 1: footOut token and toast
**Files:** `strings.js`, `game.js`, `index.html`, `tests/foot.test.mjs`
- Tests first in `tests/foot.test.mjs`: `translate('en','footOut')` contains `{Z}`, de likewise; `capsInline(translate('en','footOut'))` has one `<kbd>Z</kbd>`; `stripCaps(...)` still matches `/Z/` (import from `../keycaps.js`).
- `strings.js`: `footOut` en `On foot · {Z} gets back in · ...`, de `Zu Fuss · {Z} steigt wieder ein · ...` (~lines 332, 1491).
- `game.js` `getOut()` (~5740): `toastHtml(capsInline(tr('footOut')))`. In the HUD step (~5640) compare `$('toast').textContent === stripCaps(tr('footOut'))`. Add `stripCaps` to the keycaps import (line 133).
- `index.html`: rule `#toast kbd` (inline-block, `font:inherit`, 2px ink border, padding 0 5px, min-width 1.1em, text-align center) next to the `#tuthint kbd` rule (line 41).

### Task 2: Tour hint rendering
**Files:** `game.js`
- `renderTourHint` (~7074): `const html = capsInline(text); if (el.dataset.html === html && el.textContent !== '') return; el.dataset.html = html; el.innerHTML = html;` Keep the aria-live comment.
- `finishTutorial` and `showTourResult` set `textContent` directly: leave them, the guard above rewrites after a clear.
- `arriveAtStation` (~7061): `tourHintSeconds(stripCaps(text))`.

### Task 3: Keys as tokens in howText
**Files:** `game.js`, `tests/test_future_mode.py`, `tests/test_cablecar.py`
- `howText` (~7002): key case returns `` `{${how.cap}}` ``; button/menu cases unchanged (touch plain text). Update its comment (no longer plain text).
- `seilbahnHint` (~7003): board key `'{E}'` when not coarse; `tourBoardTouch` stays plain.
- Keep every `.textContent` assertion in `tests/test_cablecar.py` (~98, 154, 178) and `tests/test_future_mode.py` (101, 129-142, 175, 182, 224): they still hold, since a cap's text is the key. Do not rewrite them.
- In `tests/test_future_mode.py` after the `across["hint"]` check (~182): `#tuthint kbd` texts equal `['Z']` for the `tourToCar` hint; for the Seilbahn hint (~175) `['Z', 'E']` on keyboard. In `tests/test_cablecar.py`: the cabin hint (`tourHintCabin`, PR#2309) has no `kbd` (Esc stays plain text, out of scope).

### Task 4: Touch stays text
**Files:** `tests/test_future_mode.py`
- On touch (`TUT_COARSE`) the hints name buttons: extend an existing touch test in that file (search `Touch`/`tourBoardTouch`) to assert `#tuthint kbd` count is 0. If no touch test reaches the hint, do not add scaffolding; cover it with the pure check in Task 6 and say so in the PR.

### Task 5: On-foot toast browser check and CHANGELOG
**Files:** `tests/test_on_foot.py`, `CHANGELOG.md`
- `tests/test_on_foot.py`: after `press_z` (get out) read `#toast kbd` texts: `['Z']`; the existing `toast().text` assertions stay unchanged.
- `CHANGELOG.md` entry under `[Unreleased]` -> `### Added`, newest first. Timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`. German line, then indented `- en:` line:
  - de: ``Auch beim **Zu-Fuss-Hinweis** und in den **Tour-Hinweisen** (Seilbahn, Weg zum Auto) werden die Tasten <kbd>Z</kbd> und <kbd>E</kbd> jetzt als **Taste** dargestellt.``
  - en: ``The **on-foot hint** and the **tour hints** (cable car, way back to the car) now draw the <kbd>Z</kbd> and <kbd>E</kbd> keys as **key caps**.``

### Task 6: Verify
**Files:** `tests/keycaps.test.mjs`
- Add to `tests/keycaps.test.mjs`: `capsInline(STRINGS.en.tourToCar('{Z}'))` yields exactly one `<kbd>Z</kbd>` and escapes surrounding text (import `STRINGS` from `../strings.js`).
- Run `node --test tests/` (full node suite), then only `tests/test_future_mode.py`, `tests/test_cablecar.py`, `tests/test_on_foot.py`, in the foreground. Not the full Playwright suite.
