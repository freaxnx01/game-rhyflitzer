# Hochrheinbahn under electrification: keep construction rail (#1421)

## Problem

`data/world_hochrhein.json` has 186 `rail` pieces, all Swiss (z >= 42). The German Hochrheinbahn (Basel-Waldshut, DB) is tagged in OpenStreetMap `railway=construction` + `usage=main` while it is electrified (e.g. w1360116867, w1360116869, w1360116878, w1360116879 at Bad Säckingen). `pipeline/world_rail.py` `build()` keeps only `railway=rail` (line 33), so the whole line drops out. A race checkpoint at Bahnhof Bad Säckingen has no tracks anywhere near it.

## Design

One predicate in `world_rail.py`, `is_track(tags)`, replaces the literal test in `build()`:

- `railway=rail` is a track, as today.
- `railway=construction` is a track when `construction=rail`, or `usage` is `main` or `branch`. This is a line that runs today or soon (the issue's rule).
- Everything else stays out (`disused`, `abandoned`, `proposed`, `construction` without the two hints, `light_rail`, ...).

A construction way then flows through the unchanged rest of `build()`: `_clipped` (clip, single piece), bridge test (`bridge` tag), `layer`, bridge merge per layer, `_pts` rounding. Bridge handling and the 3 m field gap need no code: `world_fields` reads the `rail` list that `build()` returns (`world_fields.py:123`, `RAIL_GAP`), so fields keep 3 m off the new tracks automatically.

No change to `osm_read.py`: it keeps every way that has a `railway` key with its full tag dict (`osm_read.py:121-125`), so `usage` and `construction` reach `build()`.

The Swiss side stays unchanged: the rebuild step verifies it by diffing the old and new Swiss `rail` pieces.

## World rebuild (manual, not agent work)

The regional `.osm.pbf` is not on the agent box. Per `docs/11-pipeline-osm.md` (lines 42-57) the extract is cut on odroid-plus-pve; then `osm.py build` for `hochrhein` runs under the 2 GB cap. Never the public Overpass API. The rebuilt `data/world_hochrhein.json` is committed in a follow-up PR by the human.

## Acceptance

- `world_rail.build()` returns a `railway=construction` way with `usage=main` (and with `usage=branch`, and with `construction=rail`) in `rail`.
- It still drops `railway=construction` with no hint, `proposed`, `disused`.
- A construction way with a `bridge` tag lands in `bridges` like a normal rail bridge.
- Rebuilt Hochrhein world: tracks along the German bank and past Bahnhof Bad Säckingen; Swiss-side rail pieces identical.

## Assumptions

- **A1** [high] The predicate is exactly the issue's: `construction=rail` or `usage=main|branch`. Rejected: keeping all `railway=construction` (would pull in construction sidings and unfinished new lines). Evidence: issue "Suggested fix"; `pipeline/world_rail.py:33` is the single filter.
- **A2** [high] No change to `osm_read.py`, `osm.py` or `world_fields.py`. Rejected: a separate pass for construction rail. `pipeline/osm_read.py:121-125` keeps all `railway` ways with full tags, `pipeline/osm.py:148` passes them to `world_rail.build`, `pipeline/world_fields.py:123` consumes the returned list.
- **A3** [med] Bridges on construction ways are treated like normal rail bridges (go to `railBridges`). Rejected: leaving them as ground track. Reason: the tag means the same physical thing, and a ground-level deck would clip roads. Not verifiable here without the pbf.
- **A4** [med] The PR an agent implements covers code and the pipeline test only and says `Refs #1421`, not `Closes`: the data acceptance (tracks in the world file) is met only after the human rebuild on odroid-plus-pve. Rejected: a PR that also ships a rebuilt world (the pbf is not on this box).
- **A5** [med] Only the Hochrhein world is rebuilt. Ehrendingen is left alone: its extract is cut near Lägern, away from the Hochrheinbahn, so a rebuild would be churn.

## Consequences

- Farm fields on the German bank lose a 3 m corridor beside the new tracks; a few parcels may drop or split on rebuild (`world_fields.RAIL_GAP`).
- Rail near road crossings triggers the existing #76 deck and underpass logic on the German bank for the first time; the rebuild diff may show new `railBridges` entries and road cuts.
- Anything that reads `rail` (props, trains) now has German-side tracks after the rebuild.
- `era_fields.py` also keeps fields off rail; rerun it after the rebuild if the world carries `era`.
