# Cable-car tour hint names the keys (#1682) Implementation Plan

**Goal:** Station 3's hint names the get-out and board keys (touch: button names).

**Spec:** `docs/superpowers/specs/2026-12-10-cable-car-tour-hint-keys-design.md`

**Tech:** Vanilla JS, buildless. Run only `node --test tests/strings.test.mjs tests/future.test.mjs`. No Playwright.

**Files:** `strings.js`, `game.js`, `tests/strings.test.mjs`, `CHANGELOG.md`.

## Task 1 - strings (test first)

- [ ] Read `tests/strings.test.mjs` for how templates are checked. Add a test: in EN and DE, `STRINGS[lang].tourHintSeilbahn('Z', 'E')` is a string containing `Z` and `E`, and `tourBoardTouch` exists in both languages.
- [ ] Run it: fails.
- [ ] `strings.js` EN (line ~246): replace
  `tourHintSeilbahn: 'Get out and take the cable car across the Rhine.',` with
  `tourHintSeilbahn: (getOut, board) => \`Get out with ${getOut}, walk to the cabin and press ${board} to ride across the Rhine.\`,   // #581, #1682`
  and add `tourBoardTouch: 'the button at the cabin',`.
- [ ] `strings.js` DE (line ~1269): replace with
  `tourHintSeilbahn: (getOut, board) => \`Steig aus mit ${getOut}, geh zur Kabine und drück ${board}, um über den Rhein zu fahren.\`,` and `tourBoardTouch: 'die Taste an der Kabine',`. Real umlauts. (On touch `board` reads "die Taste an der Kabine", so DE "drück die Taste an der Kabine" works; EN "press the button at the cabin" works.)
- [ ] Run the test: passes.

## Task 2 - game.js

- [ ] Import `howTo` in the `tutorial.js` import (`game.js:93`).
- [ ] Next to `howHtml` (`game.js:~6606`) add:
  ```js
  const howText = (how) => !how ? '' : how.via === 'key' ? how.cap : tr(how.via === 'button' ? 'tutButton' : 'tutMenu', tr(how.label));
  // #1682: the cable-car station names the keys, the touch layout its buttons
  const seilbahnHint = () => tr('tourHintSeilbahn', howText(howTo({ context: 'car', action: 'getOut' }, TUT_COARSE)), TUT_COARSE ? tr('tourBoardTouch') : 'E');
  const stationHint = (st) => st.hint === 'tourHintSeilbahn' ? seilbahnHint() : tr(st.hint);
  ```
- [ ] Replace `tr(TOUR_DEF.stations[TOUR_RUN.i - 1].hint)` (`game.js:6629`), `tr(st.hint)` (`6634`, in `arriveAtStation`) and `tr(TOUR_DEF.stations[n - 1].hint)` (`6640`) with `stationHint(...)` of the same station.
- [ ] Check `tr()` passes extra arguments through to function templates (as `tutStepGetOut` does); `TUT_COARSE` is a `const` at `game.js:6439`, defined before these calls run at runtime (watch for a TDZ only if called at top level; they are inside functions).
- [ ] `node --check game.js`, then `node --test tests/strings.test.mjs tests/future.test.mjs`.

## Task 3 - changelog and commit

- [ ] `CHANGELOG.md` under `[Unreleased]`, newest first, local time (`TZ=Europe/Zurich date '+%F %H:%M'`), 1-3 bold keywords, keys in `<kbd>`:
  `- \`<ts>\` The cable-car station of the future tour now says how to go on: get out with <kbd>Z</kbd>, walk to the **cabin**, press <kbd>E</kbd>; on touch it names the **buttons**.`
- [ ] Commit `fix(future): cable car tour hint names the keys`, body `Closes #1682`. Open a PR to main.

## Acceptance

Matches the issue's acceptance criteria; no Playwright run is part of this plan.
