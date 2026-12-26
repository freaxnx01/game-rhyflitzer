# Zürich trams run on their lines: first cut (#2685), spec delta

Delta to Stage 2 of [`2026-12-08-zuerich-tram-design.md`](2026-12-08-zuerich-tram-design.md) (#1585). Where the two differ,
this file wins for #2685. Scope: `poc/webgpu-zuerich/`, one pipeline script. The Hochrhein game is untouched.

## Intent

Trams are what makes Zürich look like Zürich. This cut puts moving trams on the real lines soon; the real timetable, the
reaction to the car and the signals follow later.

## Decided by the owner (issue text and comment, 2026-12-26)

- Fixed headway of 7.5 min per line and direction. This replaces the 2026-12-08 rule "invented headways are not built" for
  this cut only; the VBZ GTFS timetable is the follow-up.
- Longest variant per direction. Service 05:30-00:30. 20 s at each stop.
- No braking for the car, no bell, no gap to the tram ahead: trams may overlap on shared track.
- Rails stay as they are (none on bridge decks yet); bridge ways are only in `tram-lines.json`, a global file.
- Kinematic trams: the car bounces off, the tram is never pushed. Toast plus counter.
- fps within 10 % of main at the comparison spots.
- Dispatch waits for the tram model (`feat/2685-tram-model`) to be merged with the owner's look approval.

## Measured (Overpass, 2026-12-26, today's 11.5 x 7.5 km frame)

- 42 `route=tram` relations, no gap in member order in any of them. 386 `tram_stop` nodes, 172 names, all with `uic_ref`.
- Line 12 has 402 m and 145 m in the frame, everything else over 3.6 km.
- The variant rule below keeps **30 runs: 15 lines (2-11, 13, 14, 15, 17, 20) in both directions**. The dropped variants
  overlap a kept one by 91-100 %, the kept ones overlap each other by 0 %.
- Lines 7 and 9 run about 1.6 km per direction in tunnel ways inside the frame (Milchbuck to Schwamendingen).
- Line 4 to Altstetten Nord has only 16 stop members, but 30 stop nodes lie on its ways. For the other runs the nodes on
  the ways are the stop members or up to two more.

## Data: `data/tram-lines.json` (`TRL1`)

`{ format: "TRL1", lines: [{ id, ref, colour, from, to, pts: [[x, z]], stops: [{ node, uic, name, s }], spans: [{ kind, s0, s1 }] }] }`

- World metres of the frame, rounded to 0.1. `pts` runs in driving direction. `s` is the arc length along the rounded `pts`.
- Only track members (way members with an empty role) form the line. The chain is cut to the frame; the longest run of
  points inside it is kept, a line with under 500 m left is skipped.
- **Variants:** per `ref`, longest first (length in the frame, then whole length, then lower id). A run is dropped when at
  least half of its length are directed node pairs of a run already kept.
- **Stops** are the `railway=tram_stop` nodes that are vertices of the chain, not the relation's stop members (line 4).
- **Spans** are the arc ranges of ways with `bridge` or `tunnel` set (`kind` is `bridge` or `tunnel`).
- No platforms: nothing in this cut reads them (stop islands are #1901).

## Behaviour

- A run starts at rest at `s = 0`, stops with its front at each stop, and vanishes at the end of the line.
- The tram's 8 joints (front, 6 articulations, rear) lie on the line, each at the **straight-line** distance of its module's
  length behind the one before. Module middle and heading follow from its two joints. Behind `s = 0` the line continues
  straight.
- **Seat:** rail height on the ground = road ground (tunnel floor / cutting floor / terrain, as the rails use) +
  `ROAD_LIFT` + `TRAM.lift`. In a bridge span = the deck surface + `TRAM.lift`. Overhead decks elsewhere are ignored.
- **Tunnel spans:** a module whose middle is in one is neither drawn nor an obstacle.
- **Clock:** Zürich wall time, `?t=HH:MM` starts there and runs on. Deterministic: the same time gives the same trams.
- **Off:** `?trams=0`, and always while a patrol or a scripted drive steers the car (their findings must not depend on the
  time of day).
- Without `tram-lines.json` nothing changes.

## Approaches

- **Position as a pure function of (line, time)**, chosen: no state to sync, a jump or a clock change costs nothing. It cannot
  react to the car, which this cut does not want.
- Stateful trams like `postauto.js` `stepBus`: needed once trams brake for the car. Rejected for this cut.

## Non-goals

GTFS, signals (#1578), overhead line, stop islands (#1901), rails on decks, displays with line number and destination, map
dots, tram sound, driving a tram.
