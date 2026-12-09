# Tutorial vs the 1952 layer — Implementation Plan (#1149)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** The tutorial always runs in today's layer: it switches 1952 off when it starts and refuses Ctrl+Y while it runs, so the Plattform photo step is always completable.

**Architecture:** One pure predicate `eraLockedBy(mode, state)` in `timelayer.js`; `toggleEra` refuses on it; `startRace` switches 1952 off for `mode === 'tutorial'` before the car is placed. One new toast string, en and de. Buildless, vanilla JS, no new files besides tests.

**Global constraints:** do not touch `data/`, `viewpoints.js` or `tutorial.js` (the step list stays as is). Run only the affected tests: `node --test tests/timelayer.test.mjs tests/strings*.test.mjs` and, in the foreground, `tests/test_era_toggle.py` and `tests/test_tutorial.py` (new tests only: `-k tutorial`). Changelog entry under `[Unreleased]` / `### Fixed`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, bold 1-3 keywords, keys in `<kbd>`.

---

## Task 1: Pure predicate and strings

**Files:** Modify `timelayer.js`, `strings.js`; Test `tests/timelayer.test.mjs`.

**Interfaces:**
```js
// timelayer.js
// #1149: the tutorial runs in today's layer only; 'armed' and 'racing' are the live states (not 'finished')
export function eraLockedBy(mode, state) // -> 'tutorial' | null
```
`strings.js`: add `eraNoTutorial` next to `eraNoDelivery` in both locales: en `'Not during the tutorial'`, de `'Nicht während des Tutorials'`.

- [ ] **Step 1: failing tests** in `tests/timelayer.test.mjs` (import `eraLockedBy`, `translate` is already imported):
  - `eraLockedBy: a running tutorial locks the layer` — `('tutorial','armed')` and `('tutorial','racing')` both equal `'tutorial'`.
  - `eraLockedBy: a finished tutorial and every other mode leave it free` — `('tutorial','finished')`, `('cruise','racing')`, `('trial','armed')`, `('view','racing')` all equal `null`.
  - `eraNoTutorial is translated in en and de` — `translate('en','eraNoTutorial')` is `'Not during the tutorial'`, `translate('de', ...)` is `'Nicht während des Tutorials'` (use the call shape the neighbouring `eraNoDelivery` test or other strings tests use; check `strings.js` exports).
- [ ] **Step 2:** run `node --test tests/timelayer.test.mjs`; expect red.
- [ ] **Step 3:** implement `eraLockedBy` (guard clause: `mode !== 'tutorial'` returns null; return `'tutorial'` for `armed`/`racing`, else null) and add the two strings.
- [ ] **Step 4:** run the same command; expect green. Run the strings tests too (key parity en/de).
- [ ] **Step 5:** commit `fix(era): pure lock predicate and string for the tutorial (#1149)`.

## Task 2: Wire it into toggleEra and startRace, browser test, changelog

**Files:** Modify `game.js`, `CHANGELOG.md`; Test `tests/test_era_toggle.py` (helpers `open_game`, `ERA` there).

- [ ] **Step 1: failing browser tests** in `tests/test_era_toggle.py`, in the style of `test_delivery_refuses_the_layer_and_a_shift_switches_back` (`:113`):
  - `test_tutorial_refuses_the_layer` — open game, start the tutorial the way `tests/test_tutorial.py::start` does (`page.click("#tutorialbtn")`, wait for `#overlay` hidden), press `Control+y`, assert `window.__mm.era().on` is false and `#toast` text is `Not during the tutorial`, `page.errors == []`.
  - `test_tutorial_start_switches_1952_off` — open game (cruise), press `Control+y`, wait `era().on`, return to the menu the way `test_esc_offers_end_tutorial...` in `tests/test_tutorial.py:163` reaches it (Esc flow), click `#tutorialbtn`, assert `era().on` is false and `era().visible` is true, and `window.__mm.tutorial().step` is `'drive'`.
- [ ] **Step 2:** run both with `-k tutorial` in the foreground; expect red (no refusal, layer stays on).
- [ ] **Step 3: implement** in `game.js`:
  - import `eraLockedBy` in the `timelayer.js` import line (`game.js:9`);
  - `toggleEra` (`:9032`): add `if (eraLockedBy(R.mode, R.state)) { toast(tr('eraNoTutorial')); return; }` right after the delivery guard, so a refused press changes nothing;
  - `startRace` (`:6407`): right after `endDelivery(); DEL.last = null;` and the `RACELESS` line (so `mode` is final) but before `R.mode = mode;`, add `if (mode === 'tutorial' && ERA.on) toggleEra();`. `R.mode`/`R.state` still hold the previous run there, and the layer cannot be on during a running tutorial, so the lock never blocks this call; a stale `delivery` state was already ended by `endDelivery()`. The car is placed later by `resetCar()`, so `toggleEra`'s road/map updates are done by then.
  - Keep every other line untouched; no change to `tutorialObserved`, `stepsFor` or the viewpoints.
- [ ] **Step 4:** run the two new browser tests and `tests/test_tutorial.py` fully once (it is short, one run through every step); expect green. Check `test_delivery_refuses_the_layer...` still passes.
- [ ] **Step 5:** CHANGELOG `### Fixed` entry: `**Tutorial** ... today's world only: **Ctrl+Y** is refused while it runs, and starting it switches **1952** off, so the Plattform photo can always be taken` (write it for the player, with `<kbd>Ctrl</kbd>+<kbd>Y</kbd>`).
- [ ] **Step 6:** commit `fix(era): tutorial runs in today's layer only (#1149)`; open the PR with `Closes #1149`.
