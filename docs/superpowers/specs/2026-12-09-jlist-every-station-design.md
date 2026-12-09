# Every railway station and halt is always in the J list (#1624)

## Problem

In the generated world `fe94e085be67` ("Belp · Muri bei Bern") the J list has Gümligen but not Kehrsatz and not Kehrsatz Nord. Maintainer, 2026-12-09: "Bahnhöfe sollen immer in Jump Liste erscheinen."

Two causes in `pipeline/places.py`:

- `kind_of` (`places.py:19-21`) counts only `railway=station`. Most Swiss S-Bahn stops are `railway=halt`, so they are no J place at all.
- `jlist` cuts the list with `picked[:limit]` at `J_MAX = 15` (`places.py:13`, `:81`). Stations rank first after the village centres, but a world with many centres can still lose one.

## Design

1. **New kind `halt`.** `kind_of` returns `"station"` for `railway=station` and `"halt"` for `railway=halt`. Both only when the object has a `name` (the callers already require one) and its `station=` tag is not in `EXCLUDED_STATION_TYPES` (`subway`, `tram`, `bus`, imported from `stations_osm.py:18`) and not `funicular`. `J_KINDS` becomes `("station", "halt", "townhall", ...)`, so a station and a halt of the same name merge to the station.
2. **Stops are never cut.** `jlist` keeps every `station` and `halt` entry. The other entries (village centres, then the other kinds, in today's order) fill `max(0, limit - number_of_stops)` slots. Order of the output does not change, only the tail of the non-stop entries is dropped.
3. **Same place stays one entry.** The `SAME_PLACE` rule (same name under 150 m) is untouched, so node + building + platforms of one station collapse to one entry.
4. **Race unchanged.** `race.CP_KINDS` (`race.py:26`) lists `station`, not `halt`, so halts do not become checkpoint candidates and generated races keep their checkpoints.
5. **Client limit.** `worlds.js:51` rejects a world whose `jlist` has more than 50 entries (`bad-world`). With uncapped stops that limit could trip, so it becomes 200 (the same as `villages`).
6. **Docs and changelog.** `docs/11-pipeline-osm.md:289` describes the J list ("at most 15 entries ... station, town hall ..."); it gets the new rule. One hand-written `CHANGELOG.md` entry under `[Unreleased]` / `Fixed`.
7. **Hochrhein.** The J list is hand-maintained (`landmarks.js`, #782). Checked against `pipeline/cache/osm/hochrhein.osm.pbf` (`osmium tags-filter nw/railway=station,halt`): inside the world bbox 7.905-8.03 E / 47.5-47.572 N there are six stops: Mumpf, Stein-Säckingen, Bad Säckingen, Eiken, Frick, Murg (Baden). All six are in `LANDMARK_INFO` (`landmarks.js:15, 27, 34, 40, 63, 66`). **None is missing, no data change.** The list also has "Bahnhof Sisseln" (`landmarks.js:39`), which is not an OSM station or halt in that extract (a hand entry, left alone). "Wehr-Brennet" (halt, 47.5816 N) lies north of the bbox, not in the world.

## Not in scope

- No `PIPELINE_VERSION` bump (see Landing order). Existing worlds change only when rebuilt (`service/README.md:153`: the id stays).
- No change to the Hochrhein landmark data, race checkpoints, or the J dialog UI.

## Assumptions

- **A1** [confirmed] Which stations: maintainer 2026-12-09: "Bahnhöfe sollen immer in Jump Liste erscheinen." So every named `railway=station` and `railway=halt`, never cut by `J_MAX`; tram, bus and subway excluded.
- **A2** [high] Halts get their own kind `halt` and not `station`. Rejected: mapping halts to `station`: `race.CP_KINDS` and `race.cp_places` (`race.py:26`, `:146`) would then pick halts as checkpoints and change generated races, which nobody asked for.
- **A3** [med] When stops alone exceed the cap, the list is longer than `J_MAX` (stops win, village centres and other kinds get `max(0, limit - stops)` slots, tail first). Rejected: also protecting centres (an unbounded centre list defeats the cap) and a hard total cap (breaks "always"). Evidence: the issue text "the `J_MAX` cap never drops a station" and `places.py:81`.
- **A4** [med] Funicular-only stops are excluded too (`station=funicular`), applying to both `station` and `halt`. The issue says "not tram, bus, subway or funicular-only stops (see `EXCLUDED_STATION_TYPES`)", but that constant has no `funicular` (`stations_osm.py:18`; the PoC keeps them as "Standseilbahn", `:32`). Rejected: reusing the constant unchanged (would list funiculars against the issue text).
- **A5** [med] `worlds.js` `jlist` limit goes from 50 to 200. Rejected: leaving 50 (an all-stops world could fail `checkWorld` with `bad-world`, `worlds.js:51`) and removing the limit (the file is untrusted input).
- **A6** [high] No `PIPELINE_VERSION` bump in this issue. Evidence: `region.py:27` is "1"; #1620 bumps it, and `service/README.md:153` documents rebuilds that keep the id.
- **A7** [high] The J dialog copes with more than 15 entries: the hand-kept Hochrhein list has about 55 (`landmarks.js:8-75`) and uses the same dialog.
- **A8** [high] Unnamed stops stay out (callers require `name`, `places.py:61-67`), as do stops outside the clip (`_inside`).
- **A9** [high] Hochrhein needs no change: six of six OSM stops in the bbox are listed (see Design 7).

## Consequences

- Generated worlds list more places: every S-Bahn halt appears after the village centres and station nodes.
- With many stops, fewer village centres (the tail of the west-to-east list) fit in the dialog: the cap now only limits non-stop entries.
- Rebuilt worlds in the gallery gain entries without a new world id.
- Shared code: #1619 (stations recognisable) may also touch station reading. `kind_of` (`places.py`) and `stations_osm.classify` / `EXCLUDED_STATION_TYPES` (`stations_osm.py:18-33`) are the shared spots; whoever lands second rebases and keeps the single exclusion rule.

## Landing order

Lands before #1620 (every building, bumps `PIPELINE_VERSION`) or rebases onto it. This issue does not bump the version.
