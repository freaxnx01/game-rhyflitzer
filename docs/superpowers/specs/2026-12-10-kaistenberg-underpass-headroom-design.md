# Kaistenbergstrasse underpass headroom (#1216)

## Problem

`tests/test_road_underpass.py::test_every_road_underpass_has_headroom` is red on main. The failure described in
the issue body (Nov: `guardDepth` 0.25 m under w4988444 and 3.4 m under w374239097) **no longer reproduces**:
every crossing now has `guardDepth` ≤ 0.01. Since c512aa6 (#1328, 2026-12-03) the test fails one assertion
earlier, at `tests/test_road_underpass.py:98` (clearance ≥ 4.45 m for every cut). Every nightly and full run since
then (12-04 … 12-08) fails there with the same two offenders, and it reproduces locally:

| Crossing (road w1238921972) | deck | parent of #1328 | main |
|---|---|---|---|
| (4304, 4478) under w4985554 | deck / clearance / depth | 69.590 / 5.095 / 2.466 | 68.995 / **4.441** / 2.418 |
| (4297, 4487) under w4985555 | deck / clearance / depth | 69.530 / 4.894 / 1.601 | 69.055 / **4.431** / 1.627 |

The run at c512aa6^ passes, and the run at c512aa6 fails.

## Cause (measured)

- `makeCut` (`game.js:907`) sizes a non-TLM road cut's floor at `buildCuts` time (`game.js:1061`). It uses
  `cutFloorTarget(deckMin, ground)` = `deckMin − 1.2 − 4.5 − 0.04` (`world.js:304`), so the cut is designed for a
  clearance of 4.54 m. The test's floor is 4.45 m, which leaves 9 cm of slack.
- Later, once the road ribbons exist, `game.js:2516` re-seats the generic decks on `roadTopH`
  (`seatGenericEnds(roadTopH)`), and that pass runs `shareTwinEnds()` again (`game.js:629`, `:634`). For the
  unmeasured A3 twin pair over the Kaistenbergstrasse, this lowers the deck at the crossing **after** the floor
  has already been fixed. The probe gave a cut-time `deckMin` of 69.044 / 69.105 m (= `f0` + 5.74, with `f0`
  63.304 / 63.365) against a final deck of 68.995 / 69.055 m, so the deck drops by ≈ 5 cm.
- The road surface over the flat run lies about 5 cm above `f0` (63.354 vs 63.304, and 63.424 vs 63.365). This
  happens at every cut and is normally covered by the slack.
- The two effects add up to about 10 cm and use up the 9 cm slack. Before #1328, the re-seat *raised* this pair
  by about 0.5 m, so the shortfall never showed.

## Goal / non-goals

- Goal: both Kaistenbergstrasse cuts reach a clearance of ≥ 4.45 m, with a margin. The whole of
  `test_road_underpass.py` goes green, and `test_kaistenberg_decks.py` (#1328's no-raised-slab check) stays green.
- Non-goal: changing any other road cut. `test_tlm_heights.py::test_untouched_crossings_unchanged` pins every
  non-TLM crossing within 0.01 m.
- Non-goal: changing the test thresholds (4.45 m) or the design clearance (`UNDERPASS.clear`).
- Anti-goal: undoing #1328's levelling of the two decks.

## Approaches

1. **Floor slack for road cuts under an unmeasured twin deck.** *Chosen.* `makeCut` sizes the non-TLM target
   against a deck `TWIN_SEAT_SLACK` = 0.15 m lower whenever the deck is a generic, non-TLM deck with an
   unmeasured bridge twin. That is the exact set whose surface `shareTwinEnds` re-fits after the cuts exist.
   It is a small change, and only the Kaistenbergstrasse pair changes.
2. Size the cuts after the final re-seat. Rejected: the re-seat reads `roadTopH`, which depends on the ribbons,
   which depend on the cuts. It is a circular reorder of world build with a large blast radius.
3. Slack for every non-TLM road cut. Rejected: it moves every crossing that #1296's fixture pins within
   0.01 m, and those crossings pass today.
4. Lower the test threshold. Rejected: a 4.43 m clearance is a real shortfall below the stated tolerance, and
   changing a test to make it green is forbidden.

## Design

- In `game.js`, next to `shareTwinEnds`, add `const TWIN_SEAT_SLACK = 0.15` and a query
  `sharesTwinSeat(b)`. It is true for a `generic`, non-`tlm` deck whose road `b.r` is paired in `DECK_TWINS`
  (in either direction) with a road `o` where `o.bridge && !o.tlm`. These are the same conditions that
  `shareTwinEnds`/`matchTwinDecks` use.
- In `makeCut`, the non-TLM branch passes `deckMin - (sharesTwinSeat(b) ? TWIN_SEAT_SLACK : 0)` to
  `cutFloorTarget`. `cut.deckMin` keeps the real value, and `cut.u` is unchanged.
- Expected result: both cuts about 0.15 m deeper (≈ 2.57 / 1.78 m, well under `maxDepth` 6), with clearance
  ≈ 4.59 / 4.58 m.
- Because the cut deepens, the two Kaistenbergstrasse `before` blocks in `tests/fixtures/tlm_hochrhein_crossings.json`
  (non-TLM, pinned at 0.01 m) move. They are re-baselined to the measured post-fix values in the same PR, as
  #1231 and #1296 did. No other fixture entry changes.
- CHANGELOG `[Unreleased]` entry: the Kaistenbergstrasse under the A3 gets its full headroom back.

## Left to the builder

- If 0.15 m caps or unsettles either cut (the test asserts both), use the smallest slack ≥ 0.1 m that keeps
  both uncapped and settled.
