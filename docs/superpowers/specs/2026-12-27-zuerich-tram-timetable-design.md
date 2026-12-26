# Zürich trams follow the real VBZ timetable (#2723)

Follow-up to [`2026-12-26-zuerich-trams-run-design.md`](2026-12-26-zuerich-trams-run-design.md) (#2685, PR#2717). Scope:
`poc/webgpu-zuerich/` and one pipeline script. **Blocked by #2685**: the tram code is on `main` only once PR#2717 is merged.

## Intent

At a given Zürich time a tram of line X leaves stop Y when the published timetable says so. Planned times only.

"To the minute" means: the tram's departure instant falls inside the published minute (`HH:MM:00` to `HH:MM:59`).

## Measured (GTFS `gtfs_fp2027_20261219.zip`, feed 20261219, against the TRL1 file of PR#2717)

- Trams are `route_type` 900. Lines 2-11, 13-15, 17: agency `Verkehrsbetriebe Zürich`. Line 20: `Aargau Verkehr AG`. No run of
  line 12 is in TRL1. `E` (2 trips a day) has no OSM line.
- All times are whole minutes. Stop ids give the UIC number the way `timetable.uic_of` reads it; sequences have no holes.
- Trips per day: Mon-Thu 4264, Fri 4336 (late trips), Sat 3977, Sun 2940. Monday to Thursday are the same in normal weeks.
- TRL1 has 20 consecutive pairs of stop nodes with the same UIC (Milchbuck, Stauffacher, Escher-Wyss-Platz ...); GTFS has one call there.
- Placed by the rule below: 4228 / 4300 / 3943 / 2922 trips (Mon-Thu / Fri / Sat / Sun), **98.7 %** of all calls at a stop inside
  the frame. No trip fits two directions equally well.
- 547 patterns; 133 kB of JSON, 11 kB gzipped (`tram-lines.json` is 845 kB).
- 2995 of about 300,000 legs have both departures in the same minute. With departures allowed to slide inside their minute, every
  leg can be driven with the first cut's kinematics (13.9 m/s) and at least 8 s at the stop.
- Rush hour: about 120 trams in the frame, at most 21 within 600 m of any one, so `maxTrams` 32 stays.

## Approaches

1. **Patterns with start times, cut offline (chosen).** A pattern is a stop list plus the minutes between departures; trips are start
   minutes. Small, pure function of the time, same shape as today's timeline.
2. One record per trip, as `MMT1` for PostAuto: simple, but over 1 MB for 15,000 trips.
3. Keep the headway and only tune it per line and hour: tiny, but misses the acceptance criterion.

## Which trips, on which geometry

- For each trip, look at the runs with the same line number. Consecutive TRL1 stops with the same UIC count as one (the first).
- Keep the **longest block** of consecutive calls that are consecutive stops of a run. Fewer than 2 calls: the trip is not shown.
- A trip that has calls before a block starting at the run's first stop **enters** at `s = 0`; one with calls after a block ending at
  the run's last stop **leaves** at the line's end. Every other trip appears at its first and vanishes at its last stop of the block.
- So short runs work, depot runs show the part on their own line, and a part on another line's track is not shown.

## Data: `data/tram-timetable.json` (`TTT1`)

```
{ format: "TTT1", source, terms, feed: { file, version, from, to },
  days: [{ iso: [1,2,3,4], date: "2027-01-12" }, { iso: [5], ... }, { iso: [6], ... }, { iso: [7], ... }],
  lines: [{ id, uics: [...], patterns: [{ stops: [i...], in: 0|1, out: 0|1, gaps: [min...], starts: [[...], [...], [...], [...]] }] }] }
```

- `id` is the TRL1 line id, `uics` that line's stop UICs (so a test notices a re-baked line file), `stops` indexes TRL1 `stops`.
- `gaps[k]` = minutes from departure `k` to departure `k+1`. `starts[d]` = first departures on day type `d`, in minutes after
  midnight of the service day, ascending, delta-encoded (first value absolute). Values above 1440 are after midnight.
- The cutter also writes `"timetable": "tram-timetable.json"` into `tram-lines.json`. The page asks for the timetable only when that
  key is there: a missing file would log a 404 in the console. Re-baking the lines drops the key, so stale indexes are never used.

## Behaviour

- **Day:** Zürich weekday, Mon-Thu / Fri / Sat / Sun. After midnight the previous service day's late trips still run.
  `?day=1..7` (1 = Monday) sets the weekday, mainly for checks. `?t=HH:MM` alone uses today's weekday. The day moves on at midnight.
- **Departures:** `max(minute * 60, previous departure + drive time + 20 s)`, but never later than second 59 of the minute.
- **Between stops:** the first cut's speed profile, stretched up to 1.5 times where there is time, then waiting at the stop. The
  stop time is 20 s and may shrink to 8 s.
- **Fallback:** no key, or an unusable file: the fixed 7.5 min headway of the first cut, unchanged. `?trams=0` loads nothing.
- Trams may still overlap on shared track (owner's call in the #2685 spec).

## Refresh

By hand, one command, once per timetable year, as decided for PostAuto (#682). The scheduled refresh stays in #684.

## Non-goals

Live delays, holidays, stitching a trip over two lines' tracks, keeping a distance, displays, signals.
