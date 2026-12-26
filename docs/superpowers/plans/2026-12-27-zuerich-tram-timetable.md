# Zürich trams follow the real VBZ timetable (#2723) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Blocked by: #2685

**Goal:** Every tram in the Zürich PoC leaves its stops in the minute the published timetable says.

**Architecture:** An offline script cuts the tram trips out of the Swiss GTFS into patterns plus start minutes (`data/tram-timetable.json`). A pure module turns a pattern into the same `{ legs, duration }` timeline the first cut uses and answers "which trams run at this day and second". Without the file the page keeps the fixed headway.

**Tech Stack:** Vanilla ES modules, Python standard library, `node --test`, pytest.

**Spec:** `docs/superpowers/specs/2026-12-27-zuerich-tram-timetable-design.md`

## Global Constraints

- **Prerequisite:** `poc/webgpu-zuerich/js/zuerich-tram-run.js` and `poc/webgpu-zuerich/data/tram-lines.json` are on `main` (PR#2717). If they are missing, stop and say so.
- No new packages. `const`/`let` only. Pure modules import neither three.js nor the DOM.
- Day types in this order: `[1,2,3,4]`, `[5]`, `[6]`, `[7]` (ISO weekday, 1 = Monday).
- Stop time 20 s, at least 8 s; drive time stretched at most 1.5 times; departures stay inside their published minute.
- Feed: `gtfs_fp2027_20261219.zip`, reference week Monday `2027-01-11`. Source text `opentransportdata.swiss`, terms `https://opentransportdata.swiss/en/terms-of-use/`.
- Never invent or hand-edit `data/tram-timetable.json`, and never change `tests/fixtures/zuerich-tram-gtfs.json`: it was read straight from the GTFS file.
- The pipeline runner has no GPU browser: write the page tests, do not run them.
- Player text in `de` and `en`.

## Review Focus

- Saturday 00:10: Friday's late trips are still running, and Saturday's 24:10 trips are not (Task 2).
- `?t=23:59` running past midnight: the weekday moves on with the clock (Task 3).
- Two departures in the same published minute: both stay in that minute, no zero-length or backward leg (Task 2).
- `tram-lines.json` re-baked without a new timetable: headway trams, no request, no console error (Task 4).
- A pattern whose stop index does not exist in the line: that pattern is skipped, the page does not break (Task 2).

---

### Task 1: Cut the tram timetable out of the GTFS

**Files:** `pipeline/tram_timetable.py`, `pipeline/tests/test_tram_timetable.py`

**Interfaces:**
- Consumes from `pipeline/timetable.py`: `_table`, `_agency_ids`, `_stop_uics`, `_trips`, `_calls`, `active_services`, `_feed`, `log`, `SOURCE`, `TERMS`. Do not change that file and do not use its `cut`.
- Produces:
  - `tram_routes(gtfs, refs: set) -> dict` (route_id -> line number)
  - `longest_block(calls: list, stops: list) -> tuple[int, int, int]` = (number of calls, index of the first call, position in the collapsed stop list); `calls` are `(sequence, uic, arrival, departure)` sorted, `stops` are TRL1 stops
  - `cut(gtfs_path, tram_lines: dict, monday: dt.date) -> dict` (the `TTT1` object)
  - `main(argv=None) -> int` with `--gtfs`, `--lines`, `--monday YYYY-MM-DD`, `--out`; it writes `--out` compactly (`separators=(",", ":")`) and rewrites `--lines` with the key `"timetable": "<name of --out>"` between `format` and `lines`, using `json.dumps(..., indent=1) + "\n"` as `tram_lines_osm.py` does, so the diff is one line

- [ ] **Step 1: Write the failing tests** on a synthetic zip, built like `pipeline/tests/test_timetable.py` does. The feed: agencies `849` "Verkehrsbetriebe Zürich" and `41` "Aargau Verkehr AG"; TRL1 lines with stops (UIC suffix) `1, 2, 2, 3, 4` for line `2` id 10 and `4, 3, 2, 1` for line `2` id 11.

```python
def test_longest_block_collapses_double_stops():
    calls = [(1, "8500001", 0, 0), (2, "8500002", 60, 60), (3, "8500003", 120, 120)]
    stops = [{"uic": u} for u in ("8500001", "8500002", "8500002", "8500003", "8500004")]
    assert T.longest_block(calls, stops) == (3, 0, 0)

def test_longest_block_breaks_at_a_sequence_gap():
    # call 3 is outside the map, so 1-2 and 4 are two blocks
    calls = [(1, "8500001", 0, 0), (2, "8500002", 60, 60), (4, "8500003", 180, 180)]
    stops = [{"uic": u} for u in ("8500001", "8500002", "8500003")]
    assert T.longest_block(calls, stops)[0] == 2
```

Also, each as its own test on `cut`:
  - `test_tram_routes_takes_only_type_900_of_the_two_agencies`: a bus (`700`) of line `2`, another agency's tram `2`, and an Aargau Verkehr tram `2` are left out; an Aargau Verkehr tram `20` is kept.
  - `test_cut_picks_the_direction_and_the_first_of_a_double_stop`: calls 1, 2, 3, 4 give line id 10, `stops == [0, 1, 3, 4]`; the way back gives id 11.
  - `test_cut_marks_trips_from_and_to_beyond_the_line`: a trip `9, 1, 2, 3, 4, 9` has `in == 1` and `out == 1`; a trip `1, 2` has `in == 0` and `out == 0`; a trip `9, 2, 3` has `in == 0` (its block does not start at the first stop).
  - `test_cut_groups_equal_trips_and_delta_encodes_starts`: weekday trips at 08:00, 08:07 and 24:10 with equal gaps are one pattern with `starts[0] == [480, 7, 963]`; the other day types are `[]`.
  - `test_cut_keeps_four_day_types`: `[d["iso"] for d in out["days"]] == [[1, 2, 3, 4], [5], [6], [7]]`, with the dates 2027-01-12, 2027-01-15, 2027-01-16 and 2027-01-17 for Monday 2027-01-11.
  - `test_cut_drops_trips_with_one_matching_call`.
  - `test_main_announces_the_timetable_in_the_lines_file`: afterwards the lines file has the key, and its `lines` are unchanged.
  - `test_main_rejects_a_date_that_is_not_a_monday`: returns 2 and writes nothing.

- [ ] **Step 2: Run them.** `cd pipeline && python -m pytest tests/test_tram_timetable.py -q`. Expected: `ModuleNotFoundError: No module named 'tram_timetable'`.

- [ ] **Step 3: Implement `pipeline/tram_timetable.py`.** Module docstring with the command from Task 5, the source and the terms, as `timetable.py` has it.
  - `AGENCIES = {"Verkehrsbetriebe Zürich": None, "Aargau Verkehr AG": {"20"}}` (`None` = every line number in the file), `TRAM_TYPE = "900"`.
  - Read `stop_times.txt` once, for the union of the trips running on any of the four dates; the dates are Monday + 1, 4, 5 and 6 days.
  - Per trip: the TRL1 run with the same `ref` and the longest block; fewer than 2 calls is dropped and counted. `in` = block starts at the run's first stop and the trip has earlier calls (`span`), `out` likewise at the last stop.
  - Times: `departure // 60`. Group by (line id, stops, in, out, gaps). Lines and patterns in a fixed order, so the same feed gives the same bytes.
  - Log the trips shown and dropped per day type.

- [ ] **Step 4: Run the tests again** plus `python -m pytest tests/test_timetable.py -q`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(pipeline): cut the Zürich tram timetable from GTFS (#2723)`.

### Task 2: Trams at a day and second

**Files:** `poc/webgpu-zuerich/js/zuerich-tram-timetable.js`, `poc/webgpu-zuerich/js/zuerich-tram-run.js`, `tests/poc-zuerich-tram-timetable.test.mjs`

**Interfaces:**
- Changes in `zuerich-tram-run.js`: export `legProfile(distance, cfg)`; `sOfRun` reads a drive leg at `(clamped - leg.start) * (leg.rate ?? 1)`. Nothing else changes there.
- Produces in `zuerich-tram-timetable.js`:
  - `TIMETABLE_CFG = Object.freeze({ ...TRAM_CFG, minDwell: 8, stretch: 1.5 })`
  - `departureSeconds(stopS, gaps, cfg) -> number[]`, seconds after the start minute, first value 0
  - `patternTimeline(line, pattern, cfg) -> { legs, duration, lead }`; `line` is a `createLine` result; `lead` = seconds from the timeline's start to the first departure minute
  - `createTimetable(file, lines, cfg = TIMETABLE_CFG) -> { tramsAt(lineId, seconds, day) } | null`; `tramsAt` returns `[{ key, s }]` like the first cut's

- [ ] **Step 1: Write the failing tests.**

```js
const line = createLine({ id: 7, ref: '2', to: 'B', pts: [[0, 0], [2000, 0]], spans: [],
  stops: [{ s: 100 }, { s: 500 }, { s: 900 }, { s: 1900 }] });
const file = (pattern, days = DAYS) => ({ format: 'TTT1', days, lines: [{ id: 7, uics: [], patterns: [pattern] }] });

test('departureSeconds_enoughTime_leavesOnTheFullMinute', () => {
  assert.deepEqual(departureSeconds([100, 500, 900], [2, 2], TIMETABLE_CFG), [0, 120, 240]);
});
test('departureSeconds_sameMinute_slidesInsideTheMinute', () => {
  const [a, b, c] = departureSeconds([100, 300, 900], [0, 1], TIMETABLE_CFG);
  assert.equal(a, 0);
  assert.ok(b > 0 && b < 60 && c >= 60 && c < 120);
});
```

  Also:
  - `patternTimeline_standsAtTheStopUntilItsDeparture`: for stops 0, 1, 2 and gaps `[2, 2]`, `sOfRun` at `lead + 119` is 500 and at `lead + 125` is above 500.
  - `patternTimeline_legsNeverRunBackwardOrTakeZeroSeconds`: for gaps `[0, 1, 1]`, all drive legs last longer than 0 s, `sOfRun` never falls in 1 s steps, and legs join without holes.
  - `patternTimeline_inAndOut_runFromTheLineStartToItsEnd`: with `in: 1, out: 1` the first `s` is 0 and the last is 2000; with `0, 0` they are 100 and the last stop's `s`.
  - `patternTimeline_inAtAStopAtZero_hasNoEmptyLeg`: first stop at `s = 0`, `in: 1`.
  - `tramsAt_pickTheDayType`: a trip only in `starts[2]` runs on day 6, not on days 1, 5 or 7.
  - `tramsAt_afterMidnight_isThePreviousDaysService`: start 1450 (24:10) in `starts[1]` only: found at second 600 on day 6, not at second 600 on day 5. The same start in `starts[3]` is found on day 1.
  - `tramsAt_keysAreUnique` for two patterns with the same start minute.
  - `createTimetable_unusableFile_isNull` for `null`, `{}`, `{ format: 'X' }` and a file without a usable pattern.
  - `createTimetable_stopIndexOutsideTheLine_skipsThatPattern`.

- [ ] **Step 2: Run them.** `node --test tests/poc-zuerich-tram-timetable.test.mjs`. Expected: `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implement.** The rules the tests do not fix:
  - `departureSeconds`: `d[k] = max(60 * m[k], min(d[k-1] + drive + cfg.dwell, 60 * m[k] + 59))`, with `m` the minutes since the start and `drive` = `legProfile(distance, cfg).duration`.
  - Drive leg between two departures `free = d[k] - d[k-1]`: seconds = `min(max(drive, min(cfg.stretch * drive, free - cfg.dwell)), free - cfg.minDwell)`, at least 1; `rate = drive / seconds`; the rest of `free` is a dwell leg at the stop.
  - `lead`: `cfg.dwell` at the first stop, plus an unstretched drive from 0 when `in` is 1 and the first stop is more than 1 m along the line. After the last departure: with `out` 1 (and more than 1 m left) an unstretched drive to `line.length`, else `cfg.dwell` more at the stop.
  - Look up each pattern with (day, seconds) and with (previous day, seconds + 86400); a trip runs when `t - start * 60 + lead` is within `[0, duration]`. `cfg.serviceFrom` and `cfg.serviceTo` are not used here.
  - Key: `${lineId}:${pattern index}:${service day}:${start}`. Decode the starts and build the timelines once, in `createTimetable`.

- [ ] **Step 4: Run** the new test and `tests/poc-zuerich-tram-run.test.mjs`. Expected: all pass, the old file unchanged.

- [ ] **Step 5: Commit** `feat(poc): Zürich tram positions from the timetable (#2723)`.

### Task 3: The tram clock knows the weekday

**Files:** `poc/webgpu-zuerich/js/zuerich-tram-clock.js`, `tests/poc-zuerich-tram-clock.test.mjs`

**Interfaces:**
- Produces: `createTramClock(search, wallMs)` keeps `seconds(now)` and gains `day(now) -> 1..7` (ISO weekday in Europe/Zurich); `freeze(seconds, day = null)`: a number holds that day too, `null` keeps the running day.

- [ ] **Step 1: Write the failing tests.** The existing six stay unchanged.

```js
const SAT = Date.UTC(2027, 0, 16, 10, 0, 0);
test('day_noOverride_isTheZurichWeekday', () => {
  assert.equal(createTramClock('', SAT).day(SAT), 6);
  const lateUtc = Date.UTC(2027, 0, 16, 23, 30, 0);   // Sunday 00:30 in Zürich
  assert.equal(createTramClock('', lateUtc).day(lateUtc), 7);
});
test('day_tOverMidnight_movesOn', () => {
  const clock = createTramClock('?t=23:59&day=7', 0);
  assert.equal(clock.day(0), 7);
  assert.equal(clock.day(70000), 1);
});
test('day_override_withoutT_followsTheWallClock', () => {
  const clock = createTramClock('?day=2', SAT);
  assert.equal(clock.day(SAT), 2);
  assert.equal(clock.day(SAT + 86400000), 3);
});
test('day_badOverride_isIgnored', () => {
  for (const bad of ['0', '8', 'x', '']) assert.equal(createTramClock(`?day=${bad}`, SAT).day(SAT), 6);
});
test('freeze_withDay_holdsBoth', () => {
  const clock = createTramClock('?t=08:00&day=1', 0);
  clock.freeze(600, 6);
  assert.deepEqual([clock.seconds(5000), clock.day(5000)], [600, 6]);
  clock.freeze(null);
  assert.equal(clock.day(5000), 1);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tram-clock.test.mjs`. Expected: `clock.day is not a function`.
- [ ] **Step 3: Implement** with an `Intl.DateTimeFormat` for `Europe/Zurich`; do not change `postauto.js`.
- [ ] **Step 4: Run it again.** Expected: 11 tests pass.
- [ ] **Step 5: Commit** `feat(poc): Zürich tram clock knows the weekday (#2723)`.

### Task 4: The page runs the timetable, or the headway without it

**Files:** `poc/webgpu-zuerich/js/zuerich-trams.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-trams.test.mjs`, `tests/test_poc_webgpu_zuerich.py`

**Interfaces:**
- Consumes: `createTimetable` (Task 2), `clock.day` and `freeze(seconds, day)` (Task 3).
- Produces: `createTrams({ lines, timetable = null, view, materials, scene, lib })`, `timetable` being the raw `TTT1` object; `update(focus, seconds, day)`; `__poc.trams.freeze(seconds, day)`; `__poc.trams.timetable` (`true` when the timetable drives the trams).

- [ ] **Step 1: Write the failing node tests** in `tests/poc-zuerich-trams.test.mjs`:
  - `update_withTimetable_drawsOnlyItsTrips`: one line, one trip on day 2 at 08:00; `visible` is 1 at 28800 on day 2, and 0 on day 6 and at 36000 on day 2.
  - `update_unusableTimetable_runsTheHeadway`: with `timetable: {}` the module poses equal those without a timetable over one headway in 30 s steps.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-trams.test.mjs`. Expected: the first new test fails.
- [ ] **Step 3: Implement.**
  - `createTrams`: call `createTimetable(timetable, runs.map((run) => run.line))` once. When it is not null it answers for every line; else `tramsAt` as today.
  - `loadFrame` in `main.js`: replace the `tram-lines.json` entry by a small `loadTramData()`: `{ lines: [], timetable: null }` without any request when `tramsWanted(location.search)` is false; else load the lines, and only if the file has a `timetable` key also `${DATA_URL}tram-timetable.json` through `loadOptionalJson`.
  - The frame loop reads `Date.now()` once and passes both `tramClock.seconds(now)` and `tramClock.day(now)`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-*.test.mjs`. Expected: all pass.
- [ ] **Step 5: Write the page tests** (do not run them on the runner):
  - Extend `test_trams_drive_and_stop_the_car`: collect the request URLs; none ends in `tram-timetable.json` (its line file has no key), and `errors == []` stays.
  - `test_trams_follow_the_timetable` (`@BOTH_BACKENDS`, `@fresh_page`): route `**/data/tram-lines.json` with `tram_lines_near_start()` plus `"timetable": "tram-timetable.json"` and, on line `test-1`, two stops at 1 m and `length - 1` m; route `**/data/tram-timetable.json` with one trip of line `test-1` on day type 0 at minute 485, gap 2. Open `&trams=1&t=08:00&day=2`. `freeze(29100, 2)` draws modules, `freeze(29100, 6)` and `freeze(32400, 2)` draw none, `__poc.trams.timetable` is true, `errors == []`.
- [ ] **Step 6: Check the file parses:** `python -m py_compile tests/test_poc_webgpu_zuerich.py`.
- [ ] **Step 7: Commit** `feat(poc): Zürich trams run to the timetable (#2723)`.

### Task 5: Bake the real timetable, check it against GTFS, credits and docs

**Files:** `poc/webgpu-zuerich/data/tram-timetable.json`, `poc/webgpu-zuerich/data/tram-lines.json`, `tests/fixtures/zuerich-tram-gtfs.json`, `tests/poc-zuerich-tram-timetable-data.test.mjs`, `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`, `docs/13-data-sources-by-country.md`

**Interfaces:**
- Consumes: `tram_timetable.py` (Task 1), `createTimetable` (Task 2), `createLine`.

- [ ] **Step 1: Write the fixture** `tests/fixtures/zuerich-tram-gtfs.json`, exactly as below. It was read from the GTFS file on 2026-12-27. `day` is the ISO service day, `line` the TRL1 line id; hours of 24 and more are after midnight.

```json
{
  "feed": "20261219",
  "samples": [
    {"day": 2, "line": 2807050, "uic": "8591381", "at": "07:55"},
    {"day": 2, "line": 48677, "uic": "8588078", "at": "12:22"},
    {"day": 2, "line": 2807066, "uic": "8591257", "at": "20:02"},
    {"day": 2, "line": 7295535, "uic": "8530811", "at": "15:55"},
    {"day": 2, "line": 5548679, "uic": "8591444", "at": "18:05"},
    {"day": 2, "line": 48679, "uic": "8591327", "at": "16:03"},
    {"day": 2, "line": 48681, "uic": "8591218", "at": "05:12"},
    {"day": 2, "line": 2807065, "uic": "8591071", "at": "20:09"},
    {"day": 5, "line": 2807066, "uic": "8591299", "at": "19:59"},
    {"day": 5, "line": 53006, "uic": "8591193", "at": "13:19"},
    {"day": 5, "line": 2807115, "uic": "8576182", "at": "22:51"},
    {"day": 5, "line": 4560898, "uic": "8591074", "at": "24:25"},
    {"day": 5, "line": 14987051, "uic": "8591361", "at": "07:03"},
    {"day": 5, "line": 2807094, "uic": "8591381", "at": "10:05"},
    {"day": 5, "line": 49167, "uic": "8591246", "at": "20:43"},
    {"day": 5, "line": 2807069, "uic": "8503083", "at": "05:41"},
    {"day": 6, "line": 48677, "uic": "8591327", "at": "17:38"},
    {"day": 6, "line": 53911, "uic": "8590803", "at": "10:48"},
    {"day": 6, "line": 49167, "uic": "8591071", "at": "18:11"},
    {"day": 6, "line": 4561055, "uic": "8591067", "at": "13:19"},
    {"day": 6, "line": 48681, "uic": "8591218", "at": "17:16"},
    {"day": 6, "line": 2807066, "uic": "8591368", "at": "21:16"},
    {"day": 6, "line": 48679, "uic": "8588078", "at": "11:25"},
    {"day": 6, "line": 49150, "uic": "8591283", "at": "17:32"},
    {"day": 7, "line": 2807066, "uic": "8591446", "at": "04:58"},
    {"day": 7, "line": 49733, "uic": "8591341", "at": "18:29"},
    {"day": 7, "line": 53911, "uic": "8590318", "at": "24:21"},
    {"day": 7, "line": 2807088, "uic": "8591183", "at": "17:36"},
    {"day": 7, "line": 14987051, "uic": "8590318", "at": "10:31"},
    {"day": 7, "line": 49150, "uic": "8588078", "at": "13:31"},
    {"day": 7, "line": 2807032, "uic": "8591276", "at": "05:08"},
    {"day": 7, "line": 5548667, "uic": "8591303", "at": "09:25"}
  ],
  "boards": [
    {"line": 53911, "uic": "8591381", "from": "08:00", "to": "09:00", "departures": ["08:01", "08:09", "08:16", "08:24", "08:31", "08:39", "08:46", "08:54"], "day": 2},
    {"line": 2807032, "uic": "8591276", "from": "17:00", "to": "18:00", "departures": ["17:00", "17:08", "17:15", "17:23", "17:30", "17:38", "17:45", "17:53"], "day": 2},
    {"line": 2807014, "uic": "8591105", "from": "10:00", "to": "11:00", "departures": ["10:08", "10:18", "10:24", "10:30", "10:40", "10:47", "10:54"], "day": 6},
    {"line": 14987052, "uic": "8591361", "from": "21:00", "to": "22:00", "departures": ["21:09", "21:24", "21:39", "21:54"], "day": 6},
    {"line": 2807066, "uic": "8591368", "from": "04:50", "to": "07:00", "departures": ["05:13", "05:28", "05:43", "05:58", "06:13", "06:28", "06:43", "06:58"], "day": 7},
    {"line": 48677, "uic": "8588078", "from": "23:50", "to": "25:20", "departures": ["24:02", "24:17", "24:32"], "day": 7}
  ]
}
```

- [ ] **Step 2: Write the failing test** `tests/poc-zuerich-tram-timetable-data.test.mjs` on the two real data files:
  - `file_matchesTheLinesFile`: `TTT1`, feed version `20261219`; `tram-lines.json` has `timetable === 'tram-timetable.json'`; every `uics` equals that line's stop UICs; every line id exists.
  - `file_hasTheTripsOfAllFourDayTypes`: starts per day type are 4228, 4300, 3943 and 2922.
  - `file_isSmall`: under 200,000 bytes.
  - `samples_leaveInTheirMinute`: for each sample some tram of that line leaves that stop in that minute.
  - `boards_haveExactlyThePublishedDepartures`: for each board the sorted departure minutes in `[from, to)` equal `departures`, so an extra tram fails too.

  Helper for the last two: `departures(line, uic, day, fromMinute, toMinute)` steps `createTimetable(...).tramsAt` second by second, starting 1 s early. A key leaves at second `t` when its `s` is within 0.01 m of a stop with that UIC at `t` and further on at `t + 1`; the minute is `floor(t / 60)`. A second of 86400 or more is asked as (next day, second - 86400).

- [ ] **Step 3: Run it.** `node --test tests/poc-zuerich-tram-timetable-data.test.mjs`. Expected: `ENOENT` for `tram-timetable.json`.

- [ ] **Step 4: Bake.** 140 MB download, streamed from the zip, never unpacked. Run it in the foreground with a 10 min timeout.

```bash
curl -fL -o "${RUNNER_TEMP:-/tmp}/gtfs_fp2027_20261219.zip" https://data.opentransportdata.swiss/dataset/10155d9d-5625-43a4-988c-88a69b3874ac/resource/2804b0d3-76d4-4533-bee9-5d8259c5cafd/download/gtfs_fp2027_20261219.zip
python pipeline/tram_timetable.py --gtfs "${RUNNER_TEMP:-/tmp}/gtfs_fp2027_20261219.zip" --monday 2027-01-11 \
  --lines poc/webgpu-zuerich/data/tram-lines.json --out poc/webgpu-zuerich/data/tram-timetable.json
```

  `git diff --stat` must show one added line in `tram-lines.json`. If the download fails, do not commit a data file: push Tasks 1-4, and say in the PR that the bake is left to the operator.

- [ ] **Step 5: Run the data test again**, then `node --test tests/*.test.mjs`. Expected: all pass. If the trip counts differ because `tram-lines.json` was re-baked since 2026-12-27, say so in the PR and correct only the four counts; the samples and boards must still pass.

- [ ] **Step 6: Credits and docs.**
  - `index.html` `#credit`: add `Fahrplan: <a href="https://opentransportdata.swiss" rel="noopener" target="_blank">opentransportdata.swiss</a>`.
  - PoC `README.md`: a source line with the terms link and the feed version; in the Trams section replace the headway text (timetable, four day types, `?day=1..7`, fallback, what is not shown, the bake command, that re-baking the lines needs a new timetable bake) and take the timetable out of "Not in yet"; update the test hook line.
  - `docs/13-data-sources-by-country.md`: add the Zürich tram timetable to the "Timetable GTFS" row.
  - PoC `CHANGELOG.md` under `[Unreleased]`, `Added`, newest first, with `TZ=Europe/Zurich date '+%F %H:%M'`:
    - de: `Die **Trams** fahren jetzt nach dem echten **VBZ-Fahrplan**: jede Abfahrt stimmt auf die Minute, mit eigenen Zeiten für Montag bis Donnerstag, Freitag, Samstag und Sonntag (`?t=08:00&day=6` zeigt Samstag, 8 Uhr).`
    - en: `The **trams** now follow the real **VBZ timetable**: every departure is right to the minute, with separate times for Monday to Thursday, Friday, Saturday and Sunday (`?t=08:00&day=6` shows Saturday, 8 am).`

- [ ] **Step 7: Commit** `feat(poc): Zürich trams on the real VBZ timetable (#2723)`.
