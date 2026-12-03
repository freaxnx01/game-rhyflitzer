# Future mode „Sisslerfeld morgen“ (phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A start-screen mode `future` that turns on the future state (finished Südspange with an opening scene, imagined Bachem halls with a board), guides the player through two stations and ends with a closing text and a return to the main menu.

**Architecture:** A pure module `future.js` holds the tour data and the show/hide rule (node-tested). `index.html` gets a `FUTURE` state that mirrors `ERA` (#530): a group for future-only meshes, future-only solids that start off, and present-only objects (the four Südspange signs) that hide while it is on. The tour reuses the tutorial's run pattern (`stepTutorial`, result screen, pause "End tutorial").

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test tests/*.test.mjs`, Playwright (pytest) in `tests/`.

**Spec:** `docs/superpowers/specs/2026-12-01-future-mode-design.md` (read it; the decided list, facts and "My calls" are binding).

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- Hochrhein only; generated worlds and other regions never show the mode.
- Outside the tour nothing changes: tutorial, races, 1952 layer as before.
- Every new string in DE and EN (`strings.js`), German with real umlauts. Closing text exactly as in spec decision 7.
- The future state is never persisted (no localStorage), and future and 1952 are never on together.
- Bachem: plain light-grey flat-roofed halls, no logo; the board text exactly as in spec decision 9.
- Browser tests: run only the affected files, in the foreground. Commit and push after every task.
- CHANGELOG `[Unreleased]` entry for players, with `TZ=Europe/Zurich date '+%F %H:%M'` timestamp.

## Review Focus

- `?mode=future` on a first visit must preselect the tour, not the tutorial (Task 2 test).
- Pressing <kbd>Ctrl</kbd>+<kbd>Y</kbd> during the tour must not turn on 1952 (Task 4 test).
- "End tour" from the pause menu must leave the world in today's state: signs back, halls and their solids gone (Task 4 test).
- A player who drives into a Bachem hall must collide during the tour and pass freely after it (Task 3 test).
- A returning player whose last mode was `future` gets `cruise` preselected (Task 2 test).

---

### Task 1: `future.js`, the tour data and the show rule

**Files:**
- Create: `future.js`
- Test: `tests/future.test.mjs`

**Interfaces:**
- Produces: `FUTURE_TOUR = { cpRadius: 8 }`; `TOUR_DEFS.hochrhein = { start: {x,z,th}, stations: [{ id: 'suedspange', x, z, hint: 'tourHintSuedspange' }, { id: 'bachem', x, z, hint: 'tourHintBachem' }] }`; `tourFor(region) -> def | null` (null for `region.generated` or unknown id, like `tutorialFor`); `futureShown(entry, on) -> boolean` (an entry with `future: true` shows only when on, with `present: true` only when off, any other always); `BACHEM = { halls: [{ x, z, w, d, h, rot }], board: { x, z, rot } }`.

- [ ] **Step 1: Write the failing tests** — `tourFor({id:'hochrhein'})` has 2 stations with ids `suedspange`, `bachem` in that order; `tourFor({generated:true,id:'x'}) === null`; `futureShown({future:true}, false) === false`, `futureShown({future:true}, true) === true`, `futureShown({present:true}, true) === false`, `futureShown({}, true) === true`; every `BACHEM.halls` entry has `w, d, h > 0`; the start lies within 400 m of station 1.
- [ ] **Step 2: Run** `node --test tests/future.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement.** Positions in world metres: start near the K295 end of the Südspange (`suedspangeBaustelleOst` is at 1513.2, 430.2 in `pipeline/anchors.json`), station 1 on the Südspange between the K295 junction and section 3 (`suedspangeFahrverbotOst` 518, 480), station 2 on the road by the Bachem plot. Derive the plot from OSM (farmland south of the DSM works, A3 to the west, railway to the south, the small wood inside), convert with the pipeline's usual transform, place 3–5 halls (h 12–18 m) clear of the A3, the Südspange, the railway and the wood, and the board by the road. Note the OSM ids used in a comment.
- [ ] **Step 4: Run** `node --test tests/future.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(future): tour data and show rule for Sisslerfeld morgen (#582)`.

### Task 2: the `future` mode on the start screen

**Files:**
- Modify: `startscreen.js` (`MODES`, gating, `lastModeFrom`, `modeTextKey`), `index.html` (mode button next to `tutorialbtn`, `modeKey`), `strings.js`
- Test: `tests/startscreen.test.mjs`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: mode id `'future'`; strings `modeFuture` („Sisslerfeld morgen“ / "Sisslerfeld tomorrow"), `futureIntro`.

- [ ] **Step 1: Write the failing tests** — `MODES` includes `'future'`; `startModeFrom('?mode=future', false, true, false) === 'future'`; `startModeFrom('?mode=future', false, false, true) === 'cruise'` (no Hochrhein); `startModeFrom('?mode=future', true, false) === 'cruise'` (raceless); `lastModeFrom('future', false, true) === 'cruise'`; `modeTextKey('future', {}) === 'futureIntro'`.
- [ ] **Step 2: Run** `node --test tests/startscreen.test.mjs` → FAIL.
- [ ] **Step 3: Implement.** Gate `future` with the same Hochrhein condition as `NEEDS_VIEWPOINTS`; `lastModeFrom` never restores `future` (like `tutorial`). Add the button and `modeKey` entry `modeFuture`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(future): Sisslerfeld morgen on the start screen (#582)`.

### Task 3: the future world content

**Files:**
- Modify: `index.html` (sign builder at the `baustelle`/`fahrverbot` loop near line 3502, a new `FUTURE` state next to `ERA`, `pushOBB`), `pipeline/anchors.json` only if a `present` flag is needed there, `strings.js`
- Test: `tests/test_future_mode.py` (new)

**Interfaces:**
- Consumes: `BACHEM`, `futureShown` from Task 1.
- Produces: `FUTURE = { on, group, solids, present }` and `setFuture(on: boolean)` in `index.html`; debug hook `window.__mm.future()` returning `{ on, signsVisible, halls, solidsOn }`.

- [ ] **Step 1: Write the failing test** — Playwright: load Hochrhein; `future()` reports `on:false`, 4 signs visible, halls hidden, `solidsOn:0`; after `setFuture(true)` signs hidden, ribbon and halls visible, `solidsOn === BACHEM.halls.length`, and a car placed driving into the first hall stops at its wall; after `setFuture(false)` back to the first state.
- [ ] **Step 2: Run** `pytest tests/test_future_mode.py -x` → FAIL.
- [ ] **Step 3: Implement.** The four Südspange signs become present-only. Future-only meshes go into `FUTURE.group`: the opening scene at station 1 (ribbon across the road with flags, banner text `ribbonText` „Südspange eröffnet“ / "Südspange open", fresh white road markings along the Südspange), the Bachem halls (solids registered like `ERA_PAST` solids: start off, switched by `setFuture`) and the board (`boardText` from spec decision 9).
- [ ] **Step 4: Run** `pytest tests/test_future_mode.py tests/test_era_toggle.py` → PASS.
- [ ] **Step 5: Commit** `feat(future): finished Südspange and Bachem halls behind the future switch (#582)`.

### Task 4: the tour run and its end

**Files:**
- Modify: `index.html` (`startRace`, `stepRace`, `resultHtml`, result text, `renderModeLine`, `updatePips`, Ctrl+Y branch), `pause.js`, `strings.js`, `about.js` (credits), `CHANGELOG.md`
- Test: `tests/test_future_mode.py`

**Interfaces:**
- Consumes: `tourFor`, `FUTURE_TOUR` (Task 1), `setFuture` (Task 3), mode `'future'` (Task 2).
- Produces: strings `tourHintSuedspange`, `tourHintBachem` (spec "My calls" wording), `tourEndTitle`, `tourEndText`, `tourBackToMenu`, `pauseEndTour`, `creditFuture`.

- [ ] **Step 1: Write the failing tests** — start mode `future`: `future().on` is true and the car is at the tour start; reaching station 1 shows `tourHintSuedspange`, station 2 `tourHintBachem`; after station 2 the result shows `tourEndTitle` and `tourEndText` with the plattform-sisslerfeld.com link, and its button returns to the start screen with `future().on === false`; Ctrl+Y during the tour leaves 1952 off; the pause menu shows "End tour" and leaving through it restores today's world; no localStorage key contains `future`.
- [ ] **Step 2: Run** `pytest tests/test_future_mode.py -x` → FAIL.
- [ ] **Step 3: Implement.** Mirror `startTutorialRun`/`stepTutorial`: one checkpoint at a time (radius `FUTURE_TOUR.cpRadius`), driving only, no clock, no score; pips count the stations. `setFuture(true)` on start, `setFuture(false)` on end, abort, mode switch. Closing text exactly from spec decision 7. Credits: NFZ article 2026-06-18, Bachem site page, Kanton Aargau Südspange.
- [ ] **Step 4: Run** `pytest tests/test_future_mode.py tests/test_tutorial.py tests/test_era_toggle.py` and `node --test tests/*.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(future): guided tour with closing text (#582)`.
