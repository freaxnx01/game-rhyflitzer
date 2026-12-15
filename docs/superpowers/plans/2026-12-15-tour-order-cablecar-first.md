# Tour order: cable car third, bridge last Implementation Plan (#2112)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The „Sisslerfeld morgen" tour runs Südspange, Bachem, cable car (the ride no longer ends the tour), then from the German bank over the Rhine bridge back to Sisseln as the last stop.

**Architecture:** Station data and two pure rules (`tourAwaitsRide`, `tourDone`) in `future.js`; `game.js` gets a `rideDone` flag, releases the walker at the top station on arrival and parks the car on the Murger Weg with the existing `parkCarAt`; the last station is the existing Sisseln checkpoint.

**Tech Stack:** Vanilla JS ES modules, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-15-tour-order-cablecar-first-design.md`

## Global Constraints

- **#2109 has already landed** (dispatched before this issue): `FUTURE_TOUR.hintS` no longer exists; `tourHintSeconds(text)` is in `future.js`; `arriveAtStation` already sets `TOUR_RUN.hintIn = tourHintSeconds(text)`; `__mm.tour()` already returns `hintIn`. Build on that code; if `hintS` is still there, stop and report.
- No change to `rheinquerung.js`, `cablecar.js`, the world data or the tour start. Stop 4 is (1356.0, -226.0) with `tourHintSisseln`, unchanged.
- `endsOnArrival` is replaced by `awaitsRide` (grep must find no `endsOnArrival` afterwards, also in comments).
- Strings go into both languages; the German text capitalises `Du`/`Dein`.
- Only affected Playwright tests, foreground: `tests/test_future_mode.py`, `tests/test_cablecar.py`, and the new driving check in `tests/test_future_rhine_crossings.py` (no new Playwright file, no `shard_durations.json` change).
- Buildless game: no package.json, no framework. `game.js` edits are surgical.

## Review Focus

- Every reader of `TOUR_RUN.i >= TOUR_DEF.stations.length` (`cableNear`, `stepTour`, `stepCableRide`) is moved to `tourAwaitsRide`; the old test for "all stations reached" is gone.
- The walker is never stuck in the arrived cabin: `CABLE.ride` goes idle in the same frame (`cableAboard()` false).
- The cabin cannot be boarded twice: `rideDone` blocks `cableNear`.
- A new tour (`startTourRun`) and every way out (`toMainMenu`) reset `rideDone`.
- The end pause covers the long bridge text.

---

### Task 1: Station data and pure rules (TDD)

**Files:** `future.js`, `tests/future.test.mjs`

- [ ] **Step 1: Write the failing tests** in `tests/future.test.mjs`: import `tourAwaitsRide`; change the order test to `['suedspange','bachem','seilbahn','sisseln']` with hints `['tourHintSuedspange','tourHintBachem','tourHintSeilbahn','tourHintSisseln']`; the Sisseln-station test finds the station by id (unchanged geometry); replace the two `tourDone` tests; add:

```js
test('tourDone (#2112): only the last station ends the tour, the cable-car station never does', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(tourDone(def, 2), false);
  assert.equal(tourDone(def, 3), true);
  assert.equal(tourDone(def, 0), false);
});

test('tourAwaitsRide (#2112): from reaching the cable-car station until its ride has arrived', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(tourAwaitsRide(def, 2, false), false);   // two stations reached: Bachem was the last
  assert.equal(tourAwaitsRide(def, 3, false), true);    // the cable-car station is reached
  assert.equal(tourAwaitsRide(def, 3, true), false);    // ride done
  assert.equal(tourAwaitsRide(def, 4, false), false);   // later stations never wait
});

test('the cable-car station says where the car is parked after the ride: on the Murger Weg, clear of the top station (#2112)', () => {
  const st = TOUR_DEFS.hochrhein.stations.find(s => s.id === 'seilbahn');
  assert.equal(st.awaitsRide, true);
  const after = st.afterRide;
  assert.ok(Math.hypot(after.x - CABLECAR.top.x, after.z - CABLECAR.top.z) > 20);                 // not inside the station
  assert.ok(Math.hypot(after.x - CABLECAR.top.x, after.z - CABLECAR.top.z) < 40);                 // close enough to walk
});
```

- [ ] **Step 2: Run** `node --test tests/future.test.mjs`, expect FAIL.
- [ ] **Step 3: Implement** in `future.js`: reorder `stations` (suedspange, bachem, seilbahn, sisseln); the seilbahn entry becomes `{ id: 'seilbahn', x: 1046.3, z: -141.2, hint: 'tourHintSeilbahn', awaitsRide: true, afterRide: { x: 1046.0, z: -696.0, th: -0.0895 } }` with a comment: the ride's arrival continues the tour; the car is parked on the Murger Weg (OSM way 108784140), 30 m south of the top station. The sisseln entry keeps its coordinates; its comment now says: last stop, reached by driving the bridge north to south. Replace `tourDone`:

```js
// #2112: only the last station ends the tour (on its checkpoint).
export function tourDone(def, reached) { return reached === def.stations.length - 1; }

// #2112: the station just reached (`reached` = its index + 1 is the count of stations reached) is a ride whose arrival has not come yet
export function tourAwaitsRide(def, reached, rideDone) {
  return reached > 0 && !!def.stations[reached - 1]?.awaitsRide && !rideDone;
}
```

  Note the callers pass the **count** in `tourAwaitsRide` and the **index** in `tourDone`, as the old `tourDone(def, TOUR_RUN.i - 1, ...)`. Make the test's calls above match (`tourDone(def, 3)` = index 3, `tourAwaitsRide(def, 3, ...)` = three reached).
- [ ] **Step 4: Run** `node --test tests/future.test.mjs`, expect PASS.

### Task 2: The leg-after-the-ride string (TDD)

**Files:** `strings.js`, `tests/strings.test.mjs`

- [ ] **Step 1: Failing test.** In `tests/strings.test.mjs` next to the `tourHintSeilbahn` test add: both languages have a string `tourHintDrueben`; EN contains `Murger Weg` and `Sisseln`; DE contains `Murger Weg`, `Dein` capitalised, and `ü` (no `ue`). Run, expect FAIL.
- [ ] **Step 2: Implement** in both blocks of `strings.js`, after `tourHintSeilbahn`:
  - en: `tourHintDrueben: 'You are across the Rhine. Walk to your car on the Murger Weg, drive east and then south over the new bridge back to Sisseln.',   // #2112`
  - de: `tourHintDrueben: 'Geschafft, Du bist über dem Rhein. Geh zu Deinem Auto auf dem Murger Weg, fahr ostwärts und dann südwärts über die neue Brücke zurück nach Sisseln.',   // #2112`
- [ ] **Step 3: Run** `node --test tests/strings.test.mjs`, expect PASS.

### Task 3: The tour flow in `game.js`

**Files:** `game.js`

- [ ] **Step 1: Imports and state.** Add `tourAwaitsRide` to the `future.js` import (line 10). `TOUR_RUN` (line ≈ 6960 and `startTourRun`, ≈ 7142) gets `rideDone: false`.
- [ ] **Step 2: `cableNear`** (≈ 1993): replace `!!TOUR_DEF && TOUR_RUN.i >= TOUR_DEF.stations.length` by `!!TOUR_DEF && tourAwaitsRide(TOUR_DEF, TOUR_RUN.i, TOUR_RUN.rideDone)`.
- [ ] **Step 3: `stepCableRide`** (≈ 2006): replace the `finishTour` line by a call `if (was === 'riding' && CABLE.ride.phase === 'arrived' && R.mode === 'future' && R.state === 'armed' && tourAwaitsRide(TOUR_DEF, TOUR_RUN.i, TOUR_RUN.rideDone)) arriveFromRide();` and add

```js
// #2112: the ride's arrival continues the tour: the cabin goes back to the valley (the walker stays at the top station),
// the car waits on the Murger Weg, and the leg hint says how to get over the bridge
function arriveFromRide() {
  const a = TOUR_DEF.stations[TOUR_RUN.i - 1].afterRide;
  TOUR_RUN.rideDone = true; CABLE.ride = cableRideIdle();
  parkCarAt([a.x, a.z, a.th], WV.groundAt(a.x, a.z));
  const text = tr('tourHintDrueben');
  TOUR_RUN.hintIn = tourHintSeconds(text); renderTourHint(text);
}
```

  (`tourHintSeconds` exists since #2109.)
- [ ] **Step 4: `stepTour`** (≈ 7143-7154): replace the line `if (TOUR_RUN.i >= n) { stepTourRide(n); return; }` by `if (tourAwaitsRide(TOUR_DEF, TOUR_RUN.i, TOUR_RUN.rideDone)) { stepTourRide(TOUR_RUN.i); return; }`. Station selection `st = stations[TOUR_RUN.i]` stays. The arrival test `(!FOOT.on || st.endsOnArrival)` becomes `!FOOT.on` (no station counts on foot any more). Leg hint: `const hint = tourLegHint(...)`: when `hint >= 0 && TOUR_DEF.stations[hint].awaitsRide` (the cable car's own text must not return after the ride) render `tr('tourHintDrueben')` instead of `stationHint(...)`; after the time `tourDriveTo`. While `FOOT.on` and `FOOT.car` (on foot after the ride) set `R.target = { x: FOOT.car.x, z: FOOT.car.z, i: -2, tutLabel: tr('tutCarTarget') }` and put the marker on the car; otherwise the station as before.
- [ ] **Step 5: `stepTourRide(k)`** (≈ 7163): takes the count of reached stations; uses `TOUR_DEF.stations[k - 1]` for the hint and `tr('tourTarget', k, TOUR_DEF.stations.length)`.
- [ ] **Step 6: `arriveAtStation`**: end with `if (tourDone(TOUR_DEF, TOUR_RUN.i - 1)) finishTour();`.
- [ ] **Step 7: `finishTour`**: `TOUR_RUN.endIn = Math.max(TUT.endS, TOUR_RUN.hintIn);` and update the comment (the last hint stays readable).
- [ ] **Step 8:** `grep -n "endsOnArrival\|stations.length" game.js future.js` shows nothing stale.

### Task 4: Playwright, tests follow the new order

**Files:** `tests/test_future_mode.py`, `tests/test_cablecar.py`, `tests/test_future_rhine_crossings.py`

- [ ] **Step 1: `tests/test_future_mode.py`.** The main test order becomes: `arrive` stations 0, 1, then station 2 (cable car, hint is the get-out text, tour not done), `ride(page)`, then assert `tour().station == 3`, `done` false, the hint contains `Murger Weg`, `foot().on` true, `foot().car` within 3 m of `afterRide`, `target` label `Your car`; then get in (place the walker 3 m from the car, key `KeyZ`/the `getIn` prompt as the existing tests do), `arrive(page, stations[3], 4)` (hint is the Sisseln text: `road bridge over the Rhine`, `approximate`; `hintIn` > 17), `tour().done` true, then `tourSetEndIn(0.01)` and the existing result checks. `ride` no longer needs to assert the end of the tour.
- [ ] **Step 2: `tests/test_cablecar.py`.** `board()` goes through stations 0-2 only; the `at4` block becomes `at3` (`station == 3`, `done` false, hint `HINT_EN`); the end block after `cableRideSim` asserts `end["phase"]` back to `waiting` for the cabin and `tour().done is False`, the walker released (`foot().on` and not aboard), instead of the result overlay text; keep the seat-view checks. Move the "result overlay" assertions into the main test of Step 1.
- [ ] **Step 3: Driving check, German bank to Sisseln.** In `tests/test_future_rhine_crossings.py` add a test next to `test_crossings_exist_only_in_the_future_and_carry_the_car` that reuses its `boot`, `drive` helpers: switch the future on, place the car at the Murger Weg point `(1046.0, -696.0)` heading `-0.0895`, drive east to x ≥ 1340 and turn south (use the same `drive(page, x, z, th, past, secs)` helper from a point on the north approach `(1356, -780)` with `th = π/2` if driving the whole Murger Weg is not reliable headless), and assert the car passes z ≥ -230 within 60 s, so the Murger Weg joins the approach and the deck carries a southbound car. If the Murger Weg does not join the approach (the car cannot get from the afterRide point to the approach), stop and report: spec A3/A4 need a new afterRide point.
- [ ] **Step 4: Run** `python3 -m pytest tests/test_future_mode.py tests/test_cablecar.py tests/test_future_rhine_crossings.py -x`, foreground, expect PASS and no console errors.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Changed` add, with the timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Neue Reihenfolge in **„Sisslerfeld morgen"**: Südspange, Bachem, dann die **Seilbahn** über den Rhein, und zuletzt fährst Du vom deutschen Ufer über die **Rheinbrücke** zurück nach Sisseln. Nach der Seilbahnfahrt wartet Dein Auto auf dem Murger Weg, geh zu ihm und steig mit <kbd>Z</kbd> ein.
  - en: New order in **„Sisslerfeld morgen"**: Südspange, Bachem, then the **cable car** over the Rhine, and finally you drive from the German bank over the **Rhine bridge** back to Sisseln. After the ride your car waits on the Murger Weg, walk to it and get in with <kbd>Z</kbd>.
```

### Task 6: Verification

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/*.test.mjs` green.
- [ ] **Step 2:** The three Playwright files from Task 4, foreground, green.
- [ ] **Step 3:** `grep -rn "endsOnArrival" --include=*.js --include=*.py --include=*.mjs .` finds nothing; `git diff --stat` shows only the files named in the tasks.
