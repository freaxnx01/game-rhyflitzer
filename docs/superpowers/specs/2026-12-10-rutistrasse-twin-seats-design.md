# Rütistrasse A3 decks keep their seats: level only twin pairs that stand apart (#1363)

## Why

`tests/test_road_underpass.py::test_deck_seats_stay` has been red on main since 2026-12-04. The two A3
carriageway decks over the Rütistrasse in Stein (w51687867, w51688069) no longer sit on their measured seats
(the swissTLM3D bank roads, #1151): both now stand on one nearly flat line at 21.80–21.88 m instead of
21.50/21.21 and 21.10/21.49. The decks are 0.3–0.8 m too high, and the west end is now *higher* than the east end,
the opposite of the old seats and of both bank roads.

## Cause (measured on agent-jobs, 2026-12-10)

- Bisect: `c512aa6^` passes with seats (21.507, 21.233) / (21.105, 21.491). `c512aa6` (#1328, "level the A3
  decks over the Kaistenbergstrasse") fails with exactly the reported values. Current main fails the same way.
- #1328 made every *unmeasured* one-way deck pair (no `r.tlm`) a twin pair in `DECK_TWINS`. Then
  `matchTwinDecks` (`game.js:873`) ramps the lower bank road at each end up to the higher one, and
  `shareTwinEnds` (`game.js:634`) fits one line through the four end tops. Neither Rütistrasse deck has
  swissTLM3D samples, so the pair falls under #1328 too (`__mm.deckTwins()`: `tlm [false,false]`, overlap 2.32 m).
- `matchTwinDecks` raised the east bank road w137276560 from 21.39 to 21.70 m and the west bank road w51688044 from
  21.13 to 21.44 m. In the second seat pass (`seatGenericEnds(roadTopH)`, `game.js:2527`), the four end tops fed
  to the fit are 22.04 / 21.78 (w51687867, unseated) and 22.58 / 22.16 (w51688069, seated with reach 4 m and 2 m).
  The 22.58 m west seat of w51688069 is 1.18 m above its old seat. It pulls the line up and tilts it the wrong way.
- In the **first** seat pass (`terrainH`, which does not depend on the ramps), these are the pre-fit end tops and the gap
  between the two decks at each end of the pair (the same nearest-end pairing `matchTwinDecks` uses):

  | pair | where | end gaps (m) | max |
  |---|---|---|---|
  | w4985554 / w4985555 | A3 over the Kaistenbergstrasse (#1328's target) | 1.42, 0.55 | **1.42** |
  | w49207824 / w49207826 | A3 near Stein, x ≈ −160…−244 | 0.11, 0.39 | **0.39** |
  | w51687867 / w51688069 | A3 over the Rütistrasse | 0.09, 0.21 | **0.21** |

  Before #1328 the Rütistrasse pair already met within 0.13 m. It never had #1328's raised slab, so leveling it
  only moves it off its measured ground.

## Goal

- The Rütistrasse pair keeps the seats it had before #1328, within the test's 0.1 m.
- #1328's fix stays as it is: the Kaistenberg pair and the w49207824 pair are leveled exactly as on main.

Non-goals:

- Retuning `shareTwinEnds`' fit, or why the 22.58 m seat appears after the ramp. That only matters for pairs that are
  leveled, and none of those is red.
- The other open red tests in `test_road_underpass.py` (#1216, #1291), which were filed before #1328.

Anti-goal: updating `SEATS` in the test to the new values. That would accept decks that are 0.3–0.8 m above the
measured seats and tilted the wrong way.

## Approaches

1. **Gate #1328 on how far apart a pair stands (chosen).** In `matchTwinDecks`, read each deck end's first-pass top
   (the same `seatEnd` over `terrainH` that `seatGenericEnds` does) and compare the two decks at each end of the
   pair. A pair whose largest end gap is at most `TWIN_SEAT_GAP = 0.3` m already stands level. It gets no ramp and no
   shared fit, so it is seated exactly as before #1328. Pairs above the threshold go through #1328 unchanged.
   The threshold falls between Rütistrasse (0.21 m) and the next pair (0.39 m).
2. **Update the test baseline.** This is rejected as the anti-goal above.
3. **Fix the fit itself**, e.g. fit the pre-ramp seats and only ramp the banks up to the shared line. This is more
   principled, but it changes the Kaistenberg and w49207824 results too. It needs its own visual review, and nothing
   red asks for it.
4. **Compare the two decks' linear profiles at the same station** instead of at their nearest ends. This would be
   a cleaner metric, but it measures w49207824 at 0.24 m, which is too close to Rütistrasse's 0.21 m for any
   threshold. It would also silently un-level a pair that is leveled on main.

## Design

- `game.js`: extract the per-end seat read from `seatGenericEnds` into `endSeat(b, k, surf)`, which returns
  `{ seat, h }`. `seatGenericEnds` uses it with unchanged behaviour. `endTop(b, k, surf) = endSeat(...).h + DECK_OFFSET`
  is the same "interior surface" quantity that `shareTwinEnds` fits.
- `matchTwinDecks`: for each unmeasured pair, `gap[ka] = |endTop(A, ka) − endTop(O, kb)|` on `terrainH`. If
  `max(gap) ≤ TWIN_SEAT_GAP`, record the pair as level (`TWIN_GAPS`) and skip the ramp. Otherwise add `a` to
  `LEVELLED_TWINS` and ramp as now.
- `shareTwinEnds`: fit only pairs in `LEVELLED_TWINS`.
- Debug hook `__mm.deckTwins()`: each entry gains `levelled` (bool) and `gap` (two numbers).
- New test `test_only_twin_pairs_apart_are_levelled` in `tests/test_road_underpass.py` (an addition, not an edit):
  Kaistenberg and w49207824 are levelled, Rütistrasse is not and its gap is ≤ 0.3.

## Left to the builder

- The exact helper names and where `TWIN_SEAT_GAP` sits, as long as it is beside `TWIN_MATCH_MAX`.
- If the first-pass gaps measured live differ from the table by more than 0.05 m, stop and report. Don't move the
  threshold to make the test pass.
