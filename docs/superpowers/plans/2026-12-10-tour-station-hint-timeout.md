# Tour station hint timeout Implementation Plan (#1751)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the future-mode tour a station's hint shows for 10 s after arrival, then the line switches to "Follow the yellow arrow to station N+1 of n".

**Architecture:** A pure rule `tourLegHint(reached, hintLeft)` and the constant `FUTURE_TOUR.hintS` in `future.js` (unit-tested with `node --test`); `game.js` keeps a countdown `TOUR_RUN.hintIn`, set on arrival and decremented in `stepTour`. The cable-car (last) station is untouched: `stepTourRide` keeps its hint until boarding.

**Tech Stack:** Vanilla JS ES modules, `node --test`, Playwright (pytest) for the browser check.

**Spec:** `docs/superpowers/specs/2026-12-10-tour-station-hint-timeout-design.md`

## Global Constraints

- `FUTURE_TOUR.hintS` = `10` (seconds of play, counted with the sim `dt`, so it pauses with the game).
- After the timeout the line is the existing string `tr('tourDriveTo', TOUR_RUN.i + 1, n)`; no new strings.
- `stepTourRide`, `finishTour`, `arriveAtStation`'s toast and `renderTourHint` stay as they are.
- The line is still rendered every frame in `stepTour` (language switch follows; `renderTourHint` writes only on a change).

## Review Focus

- Language switch while a station hint is showing: the hint re-renders in the new language, the countdown is not reset.
- A new tour after a finished/abandoned one: `startTourRun` resets `hintIn` to 0, so no old hint carries over.
- Player on foot / flying between stations: the countdown still runs (`stepTour` reaches the render line).
- Arrival at the cable-car (last) station: its hint stays until boarding, regardless of `hintIn`.

---

### Task 1: Pure rule in `future.js`

**Files:** `future.js`, `tests/future.test.mjs`

**Interfaces:**
- Produces: `FUTURE_TOUR.hintS` (number, 10); `tourLegHint(reached: number, hintLeft: number) -> number` — index of the station whose hint to show (`reached - 1`), or `-1` for the drive-to line.

- [ ] **Step 1: Write the failing test** in `tests/future.test.mjs` (add `tourLegHint` to the import):

```js
test('tourLegHint (#1751): a station\'s hint shows while its time lasts, then the drive-to line', () => {
  assert.equal(FUTURE_TOUR.hintS, 10);
  assert.equal(tourLegHint(0, 0), -1);              // before the first station: drive to station 1
  assert.equal(tourLegHint(0, 5), -1);
  assert.equal(tourLegHint(1, FUTURE_TOUR.hintS), 0); // just arrived at station 1: its hint
  assert.equal(tourLegHint(2, 0.01), 1);
  assert.equal(tourLegHint(2, 0), -1);              // time up: drive to station 3
  assert.equal(tourLegHint(2, -0.5), -1);
});
```

- [ ] **Step 2: Run** `node --test tests/future.test.mjs` — expected FAIL (`tourLegHint` is not exported).
- [ ] **Step 3: Implement** in `future.js`: `FUTURE_TOUR = { cpRadius: 8, hintS: 10 }` (comment: `#1751: a station's hint shows this long, then the drive-to line`), and `export function tourLegHint(reached, hintLeft)` next to `tourDone`, returning `reached > 0 && hintLeft > 0 ? reached - 1 : -1`.
- [ ] **Step 4: Run** `node --test tests/future.test.mjs` — expected PASS.
- [ ] **Step 5: Commit** `feat(future): tourLegHint rule for a timed station hint (#1751)`.

### Task 2: Countdown in `game.js`, browser check, changelog

**Files:** `game.js`, `tests/test_future_mode.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `FUTURE_TOUR.hintS`, `tourLegHint` from Task 1 (add `tourLegHint` to `game.js`'s existing import from `./future.js`).
- Produces: `TOUR_RUN.hintIn` (seconds left); debug hook `window.__mm.tourSetHintIn(s)`.

- [ ] **Step 1: Write the failing browser test** in `tests/test_future_mode.py`, reusing `start_tour`, `arrive` and the `TOUR` evaluate already in the file:

```python
def test_a_station_hint_goes_after_its_time_and_the_drive_to_line_follows(server):
    # #1751: the station text shows on arrival, not all the way to the next station
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        tour = page.evaluate(TOUR)
        start_tour(page)
        hint = arrive(page, tour["stations"][0], 1)
        page.evaluate("() => window.__mm.tourSetHintIn(0.01)")
        page.wait_for_function("() => document.getElementById('tuthint').textContent.includes('station 2 of 3')", timeout=T)
        after = page.text_content("#tuthint")
        b.close()
    assert not errors, errors
    assert "Südspange" in hint, hint
    assert after == "Follow the yellow arrow to station 2 of 3", after
```

- [ ] **Step 2: Run** `pytest tests/test_future_mode.py -k station_hint_goes -v` (foreground) — expected FAIL (`tourSetHintIn` is not a function).
- [ ] **Step 3: Implement** in `game.js`:
  - `let TOUR_RUN = { i: 0, endIn: 0, hintIn: 0 }` (≈ line 6748) and `startTourRun` → `{ i: 0, endIn: 0, hintIn: 0 }`.
  - `stepTour`: after the `R.state`/`FUTURE_ON` guard, `TOUR_RUN.hintIn = Math.max(0, TOUR_RUN.hintIn - dt);` and replace the per-frame render (≈ line 6939) with `const h = tourLegHint(TOUR_RUN.i, TOUR_RUN.hintIn); renderTourHint(h >= 0 ? stationHint(TOUR_DEF.stations[h]) : tr('tourDriveTo', TOUR_RUN.i + 1, n));` — comment `#1751: the station's hint for FUTURE_TOUR.hintS, then where to next`.
  - `arriveAtStation`: `TOUR_RUN.hintIn = FUTURE_TOUR.hintS;` next to the `renderTourHint(stationHint(st))`.
  - Beside `tourSetEndIn` (≈ line 6961): `window.__mm.tourSetHintIn = (s) => { TOUR_RUN.hintIn = s; };   // #1751: tests skip the hint's time`.
  - Update the `#582` comment above `startTourRun` ("Arriving shows the station's hint") to say it shows for a while, then the drive-to line.
- [ ] **Step 4: Run** `pytest tests/test_future_mode.py -v` and `node --test tests/` (foreground) — expected all PASS, including the existing tour test (its hints are read right after arrival, well inside 10 s).
- [ ] **Step 5: Changelog** — under `## [Unreleased]` in `CHANGELOG.md`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: ``- `<timestamp>` In the **future tour** a station's text now shows for a few seconds after arrival, then the line points you to the **next station**.``
- [ ] **Step 6: Commit** `fix(future): station text shows briefly, not until the next station (#1751)`.
