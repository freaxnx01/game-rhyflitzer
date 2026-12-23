# Underpass and deck geometry tests red on main (#2242)

Enriched unattended (`/enrich --quick --headless`): the choices below are the agent's, not the maintainer's.

## Problem

Geometry tests around the underpasses are red on `main` and hide new regressions. The issue names five; its comments add more.
State on 2026-12-23 (CI runs [51213093554](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/51213093554) and
[51252945957](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/51252945957)): some have turned green, others are new.

## Causes (measured)

The world build runs in Node (`pipeline/hochrhein-node.mjs`, `fitN: 4, roads: true`, about 15 s) and gives the browser's
numbers to a millimetre, so each red was measured there on `main` and on older commits.

| Red test | Cause | Since |
|---|---|---|
| `test_road_underpass.py::test_every_road_underpass_has_headroom`, `::test_no_ground_spikes_under_road_decks` | Only the count is off: 14 kept road cuts, `EXPECTED = 15`. #2476 lifts the bank roads of single measured decks, so the Vordermattweg deck w40388838 (-3996, 498) clears its road by 6.16 m without a cut. The Kaistenbergstrasse has headroom again (4.75 / 4.77 m) | `67d64f41` (#2476) |
| `test_road_underpass.py::test_deck_seats_stay` | #1328 levels every unmeasured twin deck pair, also the A3 pair over the Rütistrasse, which already met within 0.22 m. Known as #1363; PR#2096 has the fix, but for code that has since moved out of `game.js` | #1328 |
| `test_tlm_heights.py::test_rail_deck_ends_meet_the_ground`, `test_underpass.py::test_every_underpass_has_headroom` | Rail deck [2406.8, 2674.3] → [2373.7, 2632.4] over the Hauptstrasse: its first swissTLM3D sample lies 10 m inside the deck. The end takes that sample (47.18 m), the ground there is 47.48 m: gap 0.3009 m, limit 0.3 m | not traced (before `643d071f`) |
| `test_underpass.py::test_side_roads_descend_with_the_cut` | Two steps in new cuts under the German main line, below | `8f224b05` (#2274) |
| `test_underpass.py::test_no_open_cut_faces` | 43 points in two wedges between roads that meet at about 32°, below | `8f224b05` (#2274), inferred: both lie in its new cuts |
| `test_tlm_heights.py::test_untouched_crossings_unchanged` | Eight generic decks moved: seated on banks that #2292 and #2447 corrected | #2292, #2447 |
| `test_future_rhine_crossings.py::test_the_approaches_lie_on_top_of_the_fields` | The main line that #2274 restored crosses the future Sisseln approach (x 1352, z about -735): the topmost surface there is `rail` | #2274 |

**Steps in the side arms:**

- **Fricktalstrasse** (-2314, -116), 0.39 m in 1 m. A road cut's floor runs on past its road's end as a level disc
  (`roundEnds`, #1044). The street goes on as the next OSM way, whose arm already climbs. The disc wins until its edge at 5.5 m.
- **In der Au** (3493, -442), 0.38 m in 1 m. The street's arm climbs from the junction at once while the crossing Am Bahndamm
  stays level across its corridor (5 m). `continuedFloor` (#575) checks this only against the road the arm leaves, not
  against side roads at the same junction.

## Goal

Every test in the table is green for a stated reason: a fix in the world where the world is wrong, a new expectation only
where another change moved the world on purpose.

Non-goals:

- `test_junctions_in_a_road_underpass_follow_the_floor` (drive at 1792.7 / 1023.5): #1232, PR#2082.
- `test_bake_roads.py::test_baked_roads_match_live[light]` hanging over CDP: an infrastructure problem, green in CI.
- Other reds in the same CI runs: shadow, jump, road profiles, road scan (#1274, #1290), light road ground (#2488).

## Design

1. **Twin decks.** Port PR#2096's gate to `hochrhein-patchprep.js`: a pair whose two end gaps on the bare terrain are both at
   most `TWIN_SEAT_GAP = 0.3` m is not levelled. Measured gaps: Kaistenbergstrasse 1.42 / 0.55, w49207824/6 0.10 / 0.39,
   Rütistrasse 0.09 / 0.22. Seats become (21.507, 21.234) and (21.105, 21.491), within 0.03 m of the baseline.
2. **Level disc.** In `cutFloorMin`, a road cut's floor past its road's end applies only where no other road-cut arm of the
   same deck covers the point inside its own corridor.
3. **Crossed corridor.** An arm that continues the street also checks the side roads open at its node, with the same rule
   and thresholds as `continuedFloor`.
4. **Rail end.** A rail deck end whose nearest sample is more than 8 m away takes the higher of that sample and the smoothed
   ground. Only the two Hauptstrasse track ends qualify (10.0 m and 17.3 m); the next one is 6.4 m.
5. **Expectations.** `EXPECTED` 14; the eight moved crossings; `rail` allowed on the future approach at the track only.
6. **Wedges (open decision).** `sharedTrough` exempts points between corridors less than 4 m apart that face each other
   within 30° of opposite. The two wedges are 2.3 m wide and sit at 32°. With 35°, exactly these 43 points are exempted (trough points 41 → 84).

Measured with 1 to 4 together: no arm step over 0.3 m, both rail gaps under 0.02 m, clearance at least 4.52 m under every
kept road cut, no ground spikes, junction points at most 0.10 m over the floor, Rütistrasse at most 16.61 m. The light
profile (`fitN: 2`) agrees.

## Approaches

- **Raise the tolerances** (0.3 → 0.4 m, new `SEATS`): rejected. The steps and the wrong seats are real, and drivers feel them.
- **Drop the level disc completely:** rejected. #1044 needs it where a road ends at a junction.
- **Apply the disc rule to rail cuts too:** rejected. It changed the Hauptstrasse crossing by 0.3 m and fixed nothing.
- **Wait for PR#2096:** rejected. It patches code that is no longer in `game.js`.

## Consequences for the build

- The terrain moves at the Fricktalstrasse, In der Au, Rütistrasse and Hauptstrasse sites, so the bakes in `data/` must be rebuilt.
- The world fingerprint must be re-recorded on a GPU browser. A pipeline agent cannot do that, so it is a hand-off.
