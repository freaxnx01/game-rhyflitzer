# Tour station hint shows for a while, not until the next station (#1751)

## Intent

In the future-mode tour („Sisslerfeld morgen"), a station's text (`#tuthint`) currently stays on screen the whole way
to the next station. The player asked for it to show on arrival and then go. A text that lingers for a kilometre
reads as stale and hides the "where next" cue.

## Today

`game.js` `stepTour` writes `renderTourHint(stationHint(previous station))` every frame while the next station is the
target (≈ `game.js:6939`), so station N's hint stays until station N+1 is reached. `arriveAtStation` (≈ `game.js:6942`)
writes it once on arrival. Before the first station the line reads `tourDriveTo(1, n)`. After the last station
(`seilbahn`, `endsOnArrival`) `stepTourRide` keeps the cable-car hint until the player boards (≈ `game.js:6948`).

## Goals

- On arrival at a station the station's hint shows for `FUTURE_TOUR.hintS` = 10 s of play, then the line switches to
  the neutral `tourDriveTo(N+1, n)` ("Follow the yellow arrow to station N+1 of n").
- The language switch keeps working (the line is still rendered every frame, written only on a change).

## Non-goals

- No change to the cable-car (last) station: its hint is an instruction (get out, walk, press E) and stays until the
  player boards, exactly as today via `stepTourRide`.
- No change to a last station without a ride (`finishTour` keeps the hint through the `TUT.endS` end pause).
- No new strings, no fade animation, no change to the toast.

## Approaches

1. **Countdown in `TOUR_RUN`, rule in pure `future.js` (chosen).** `arriveAtStation` sets `TOUR_RUN.hintIn = FUTURE_TOUR.hintS`;
   `stepTour` counts it down by `dt` and asks a pure `tourLegHint(reached, hintLeft)` which line to show. Testable
   with `node --test`, sits next to `tourDone`.
2. Clear the hint area to empty after the timeout. Rejected: the first leg already shows `tourDriveTo`, so an empty
   line between stations would be inconsistent, and the issue names the neutral line as acceptable.
3. Wall-clock timer (`setTimeout`). Rejected: ignores pause and the fixed-step clock.

## Design

- `future.js`: `FUTURE_TOUR = { cpRadius: 8, hintS: 10 }`; `export function tourLegHint(reached, hintLeft)` returns the
  index of the station whose hint to show (`reached - 1`) while `reached > 0 && hintLeft > 0`, else `-1` (show the
  drive-to line).
- `game.js`: `startTourRun` adds `hintIn: 0`; `stepTour` decrements `TOUR_RUN.hintIn` by `dt` (floored at 0) before the
  arrival check and renders `idx >= 0 ? stationHint(stations[idx]) : tr('tourDriveTo', TOUR_RUN.i + 1, n)`;
  `arriveAtStation` sets `TOUR_RUN.hintIn = FUTURE_TOUR.hintS`. A debug hook `window.__mm.tourSetHintIn(s)` beside
  `tourSetEndIn` lets the browser test skip the wait.
- Pausing stops `stepTour`, so the countdown pauses with the game.

## Left to the builder

Exact comment wording; the Playwright assertion lives in the existing `tests/test_future_mode.py`.
