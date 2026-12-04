# Fridolinsbrücke fork is no twin deck pair (#1353, umbrella for #1354–#1361)

## Problem

The nightly full run 47258770319 at `c512aa6f` (2026-12-04) turned nine tests in `tests/test_fridolinsbruecke.py` red
(#1353–#1361). A tenth, `test_no_dip_where_the_ramp_meets_the_junction`, is red too but has no nightly issue.

## Reproduction (headless, 2026-12-04, only `tests/test_fridolinsbruecke.py`, 2 GB cap)

| Commit | Result |
|---|---|
| `2ad0e6f3` (#1327, parent of #1328) | 18 passed |
| `c512aa6f` (#1328 / PR#1347) | 10 failed, 8 passed |
| `9177220e` (origin/main today) | 10 failed, 8 passed: still red |
| `9177220e` + the one-line fix below | 18 passed; `tests/test_kaistenberg_decks.py` (#1328's own test) still passes |

**First bad commit: `c512aa6f`** (fix(world): level the A3 decks over the Kaistenbergstrasse, #1328).
The other suspects (`9bab9c0a` #1288, `2ad0e6f3` #1327, `e571b9cc` #1283) are cleared: everything is green at `2ad0e6f3`, which contains them.

## Cause

#1328 changed `index.html:1835` from `deckTwins(L.roads.filter((r) => !r.bridge || r.tlm))` to `deckTwins(L.roads)` and let
`levelTwins` (`index.html:1840`) pair any two unmeasured bridge decks. At the Swiss end the Fridolinsbrücke splits into two
one-way OSM ways, **w175815130** (westbound, 40.0 m) and **w175815131** (eastbound, 39.2 m), which meet at the fork (-1272.3, 524.1).
Both are pieces of the hero stone chain (`index.html:1638`), whose deck line comes from `STONE_AXIS` (`buildStoneChain`).
`deckTwins()` pairs them as a dual carriageway (overlap 4.72 m), so:

- `matchTwinDecks` (`index.html:1928`, called at `index.html:1945`) ramps the bank road **w1382560045** (from 2.89 to 3.18) and registers it in `RAMPED`;
- `shareTwinEnds` (`index.html:1698`, called at `index.html:1693`) refits h0/h1 of both stone pieces (now [14.66, 13.43] and [13.43, 14.63]).

The bridge deck itself barely moves (13.729 vs 13.728 at the fork), but the Stein junction ground east of the abutment is re-seated
(`__mm.ground`, main vs fixed):

| Point | main | fixed |
|---|---|---|
| (-1210.1, 534.9) | 14.006 | 14.832 |
| (-1202.5, 530.88) | 13.383 | 14.755 |
| (-1198.9, 528.61) | 14.655 | 15.033 |
| (-1196.2, 526.9) ramp tip | 16.243 | 15.320 |

This explains all ten reds: the 0.658 m deck-profile step at index 284 (between (-1197.1, 527.47) and (-1196.2, 526.9)), the J spot
at 14.08 m against a 14.65 m bank, buried abutment parapets pushing 0.38–0.76 m at the junction, damage 0.079–0.115 on all four
junction runs, the 0.585 m ramp step and the 0.101 m junction ridge.

## Tests or code?

The code is wrong; the test expectations stand. #1328 was about the motorway pairs without swissTLM3D heights
(the A3 over the Kaistenbergstrasse and three more motorway pairs: w4985554/5, w49207824/6, w51687867/51688069). Pulling a hero
stone chain into it was a side effect, and no test change in PR#1347 touched `tests/test_fridolinsbruecke.py`.

## Design

Only generic road decks (`ROAD_DECKS`, `index.html:1640`, already "generic only, the hero chains never do") take part in the
unmeasured twin pass. Measured (`r.tlm`) decks and non-bridge ways stay as before:

```js
levelTwins(deckTwins(L.roads.filter((r) => !r.bridge || r.tlm || ROAD_DECKS.some((b) => b.r === r))))
```

`matchTwinDecks` and `shareTwinEnds` iterate `DECK_TWINS`, so both skip the fork once it is no longer in there. Every other
pair in `__mm.deckTwins()` is a generic motorway deck and stays.

A regression guard in `tests/test_fridolinsbruecke.py` asserts that no stone chain piece (`CHAIN`) appears in `__mm.deckTwins()`.

## Acceptance criteria

- `tests/test_fridolinsbruecke.py` passes in full, in particular the nine tests of #1353–#1361 and `test_no_dip_where_the_ramp_meets_the_junction`.
- The new guard test fails on today's main and passes with the fix.
- `tests/test_kaistenberg_decks.py` still passes (#1328 not undone).
- `CHANGELOG.md` has a Fixed entry.

## Assumptions

- **A1** [confirmed] One enrichment for all nine: #1353 is the umbrella; its AC lists all nine tests green. #1354–#1361 get a comment pointing at #1353 but are not edited otherwise. (maintainer chose this group as one wave, 2026-12-04)
- **A2** [high] Fix the code, not the tests. Rejected: loosening the bounds. The tests were green at `2ad0e6f3`, and the one-line exclusion makes them green on today's main without touching #1328's own test.
- **A3** [high] The criterion is "generic road deck" (`ROAD_DECKS`, `index.html:1640`). Rejected: excluding the way ids or the name. Hero chains (stone and wood) have their own deck line, and `ROAD_DECKS` already encodes the same rule for underpasses (#1044).
- **A4** [high] Not determined whether `matchTwinDecks` or `shareTwinEnds` alone causes the re-seat. Rejected: guarding each separately. Both read `DECK_TWINS`, and removing the pair from it fixes all ten (measured).
- **A5** [high] The tenth red, `test_no_dip_where_the_ramp_meets_the_junction`, is in the AC although no nightly issue exists for it: same file, same commit, same cause.
- **A6** [med] The PR closes #1353 and also lists `Closes #1354` … `Closes #1361`. Rejected: leaving them for the nightly run to close. Nine open duplicates of one fixed cause are noise in `/issues`.

## Consequences

- The Fridolinsbrücke fork's decks are drawn as before #1328: no strip clipping at a "share of the gap" between w175815130 and w175815131.
- w1382560045 is no longer ramped by `matchTwinDecks`; `__mm.deckTwins()` lists 7 pairs instead of 8.
