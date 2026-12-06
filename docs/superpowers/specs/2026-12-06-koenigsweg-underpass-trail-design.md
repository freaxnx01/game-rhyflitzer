# Königsweg underpass: keep the track it runs into (#388)

## Intent

The Königsweg passes under the two rail decks at (4609, 5561) and (4609, 5565) in the #47 south strip. In the
world it is three pieces, and the last one (w545663868) ends 20 m past the deck with nothing joining it. Under the
#120 rule a dead end keeps its ground (`cutNetwork`, `world.js:405`, the `kind: 'dead'` cap), so the cut cannot
descend: the floor is capped at `{x: 4609.8, z: 5582, kind: "dead"}`. The maintainer decided on 2026-11-15 for
**option a**: the pipeline keeps the track that continues the road, so it is no longer a dead end.

## What was measured (2026-12-06)

- **Nightly on main, run 47639497630.** `test_side_roads_descend_with_the_cut` and
  `test_walls_follow_skewed_decks_and_leave_side_roads_open` **pass**. The Hauptstrasse step (the third test of the
  original issue) is gone, so it needs no work here.
- `test_every_underpass_has_headroom` is still red, but no longer because of the Königsweg alone. Since the
  swissTLM3D heights (#1151, #1201) a TLM cut follows the measured road, not the 4.5 m headroom. 12 crossings fail
  the 4.45 m rule: Ankengasse, two unnamed ones, Laufenburgerstrasse ×2, Landstrasse ×3, Schützenweg and
  Königsweg ×2. Only the two Königsweg entries are **capped** (`kind: 'dead'`, depth 1.32 / 1.23 m, clearance
  2.94 / 2.56 m). The others are not capped: they follow TLM. #996 tracks that test.
- **TLM wants** road 94.08 / 94.28 under decks 99.28 / 98.97 (`tests/fixtures/tlm_hochrhein_crossings.json`),
  about 4.0 m of clearance, which matches the OSM sign `maxheight=3.7` on w545663867.
  `test_matched_crossings_follow_tlm` exempts the Königsweg (`KOENIGSWEG` in `tests/test_tlm_heights.py:20`)
  because of the cap.
- **OSM API.** The end node n707519101 of w545663868 is shared by two tracks: **w56451841** (`highway=track`,
  `surface=paved`, `tracktype=grade1`, 187 m, south-west) and w738662261 (`surface=gravel`, 353 m, south-east). The
  pipeline drops both (`world_roads.DRIVE`, `pipeline/world_roads.py:11`).
- **The world's south edge is 10 m further on.** The clip box (bbox south 47.5°) lies at z ≈ 5592; the furthest road
  point in the world file is z = 5592.2. So a kept track is clipped to a stub of about 17 m, and its clipped end is a
  piece end with nothing joining: a second `dead` cap. Along that stub the terrain rises from 95.9 to 97.5 m
  (`terrain_hochrhein.mmh`). An estimate with the cut's grades (0.08 on the Königsweg, level over the corridor,
  then 0.12 on the side arm) puts the arm floor at the edge about 0.5–1 m below the ground. That cap would still
  hold the floor 0.5–1 m above the TLM target. This is an estimate, not a run of the game.

## Goals

- The two Königsweg crossings are not capped and follow TLM like every other matched crossing: deck and road within
  0.5 m, clearance ≥ 3 m.
- The `KOENIGSWEG` exemption in `test_matched_crossings_follow_tlm` is removed.
- A full rebuild of the Hochrhein world keeps the track (anchors `trails`).
- No other crossing changes.

## Non-goals

- Turning `test_every_underpass_has_headroom` green. Its 4.45 m rule contradicts the TLM heights at 12 crossings;
  the Königsweg will join the 10 uncapped ones at about 4.0 m. That test's fate belongs to #996.
- The gravel track w738662261.
- `zp` (road height profile) for the new trail. It needs the swissALTI3D 2 m tiles, which CI does not have. A road
  without `zp` is draped, as before #1152.
- The Hauptstrasse step: measured green.

## Anti-goals

- A changed #120 rule for real dead ends (option b, not chosen).
- A hand edit of `data/world_hochrhein.json`.

## Approaches

1. **Chosen: track as a trail, plus "a piece end on the world's edge is not a dead end."** List w56451841 in
   `pipeline/anchors.json` `trails` (the #127 mechanism). Add it to the committed world with a small idempotent
   pipeline step that reads a committed OSM excerpt, because CI has no Hochrhein extract. In the game, a `dead` cap
   at a piece end on the world's edge is dropped: the road goes on outside the world, so it is no dead end either.
   This is option a, carried to the point where it can work at the world edge.
2. **Track only.** Option a literally. By the estimate above it is not enough: the cap moves 17 m on, and the
   floor stays about 0.5–1 m too high. Rejected. The edge rule ships with it even if the estimate turns out
   pessimistic, because it only drops `dead` caps that lie on the world's edge, and no other crossing reaches one
   (checked by diffing `__mm.crossings()`).
3. **Widen the world's bbox to the south.** That needs a full world and terrain rebuild from the country extracts
   and changes every system near the edge. Rejected: far too large for one crossing.

## Design

**Pipeline.**
- `pipeline/anchors.json` gets `"trails": ["w56451841"]`.
- `pipeline/koenigsweg_trail.osm` is a committed excerpt: w545663868 and w56451841 with their nodes, fetched from
  the OSM API on 2026-12-06 (ODbL; the content is in the plan).
- `pipeline/world_trails.py` (CLI `--world`, `--osm`, `--anchors`, `--origin`) runs `osm_read.read` plus
  `world_roads.build(..., trail_ids=anchors.trail_ids(spec))` on the excerpt, clipped to the road extent of the world
  file. It appends every `trail` road that the world lacks, matched by id and points. It also appends every junction
  of that build that is not already in the world within 0.5 m. Running it twice changes nothing.
- `docs/11-pipeline-osm.md` gets the Hochrhein trail and the new step. `data/README.md` gets a line on
  `world_trails.py`.

**Game.**
- `world.js` gets `roadBounds(roads)` → `[x0, z0, x1, z1]` over every road point and
  `dropEdgeCaps(caps, bounds, tol = 1)`, which removes `kind: 'dead'` caps within `tol` of the bounds.
- `game.js` `makeCut` filters the network's caps through it.

**Tests.**
- Pipeline: `pipeline/tests/test_world_trails.py` for the merge and idempotence.
- Node: `dropEdgeCaps` and `roadBounds` in `tests/world.test.mjs`.
- Browser: in `tests/test_tlm_heights.py`, the `KOENIGSWEG` exemption goes, and `test_koenigsweg_and_ankengasse`
  asserts that the two Königsweg crossings are not capped.

## Left to the builder

- Where exactly the trail's arm ends at the edge. It is a stub; a short trough face at the world's edge is
  acceptable.
- The order of appended roads in the world file (appending at the end is fine).
