# Road-cut arm tails: no crest where a ramp surfaces on a side slope (#1881)

Split out of #1614 (Hebelweg crest). Cause measured headless on 2026-12-13 (main `0b5f8aa6`).

## The defect, measured

The issue names the site "Hebelweg"; in today's world file the way is **w319322076, Fricktalstraße** (primary, 9 m,
profiled), the arm of the road cut under deck **w25976777** (not a TLM deck). The arm is anchored at the way's start
(-2311.5, -82.4), `f0` 2.19, grade 0.08, `reach` [0, 39], `stop` ['end', 'ground'], `tail` null.

Along the centre line (s from the way's start, `__mm.ground` = drawn road surface):

| s | 34.8 | 38.7 | 42.2 | 45.8 | 49.4 |
|---|---|---|---|---|---|
| drawn road (ribbon vertex, left / right) | 5.02 / 5.02 | 5.80 / 5.94 | 6.17 / 6.64 | 6.36 / 6.36 | 6.49 / 6.07 |
| ground the ribbon is laid on (`yieldBaseH`, centre) | 4.95 | 5.27 | 5.05 | 5.21 | 5.43 |

The ribbon climbs at up to 0.24 m/m over s 35-42 (the floor ramp is 0.08) and stands 1.3 m over the centre-line ground
at s 42. The issue's numbers (7.07 / 0.37 m/m) are from an older world; the defect is the same.

**Cause.** Past s 39 the road lies in a V-shaped hollow of the terrain mesh: the centre line is ~5.1 m, the ground at the
road edges (±4.5 m) 6.0-6.6 m, at ±6.5 m 6.4-7.1 m. `armReach` (`world.js:341`) ends the ramp where the floor meets the
**centre line's** ground (`stop: 'ground'` at s 39). `ribbonLift` (#290, `world.js:1470`, applied in `ribbonGeo`,
`game.js:1191`) then lifts the ribbon past the cut over the higher edges (correctly: it keeps the strip on top of the
ground), while the ribbon in the cut lies on the level floor. The step between the two is the crest.

This is exactly the defect `roadwayGround` / `armTail` (#1196, `world.js:362-384`) already fixes: the ramp runs on until
the floor clears the highest ground over the band it lowers. But the tail is computed only for TLM decks:
`if (b.tlm) c.tail = …` (`game.js:879`) and `cutNetwork(…, !!b.tlm)` (`game.js:880`, `world.js:446`). Deck w25976777
is not TLM, so the arm gets no tail.

## Goals

1. Every **road cut** (a cut under a `ROAD_DECKS` deck) computes the #1196 tail for itself and its arms, whether or not
   its deck is a TLM deck. Rail cuts are unchanged.
2. The tails of non-TLM road cuts are **uncapped**: no `a.cap` and no `CUT_FIT_ROADS` entry. Today both are set for every
   profiled road-cut arm (`game.js:983`) but only take effect where a tail exists, i.e. only at TLM decks; restricting
   them to TLM decks keeps those sites byte-for-byte as they are.
3. Along w319322076 the drawn road rises at most 0.15 m per metre over s 25-75 (the south arm) and s 100-140 (the north
   arm under w25976788, the same defect: reach 41, tail 15).

## Non-goals

- `ribbonLift`: the lift is right, the ground under the strip is the problem.
- The road's own profile (`zp` ~4.9 m here, ~1.3 m under the drawn road mid-way): the yielding ribbon follows the drawn
  ground, as everywhere else. Sinking the road to its profile is a separate change.
- Wall-foot wedges and deck boxes (other #1614 leftovers).

## Anti-goals

- Any change in the kept-cut set, `f0`, reach, caps or deck seats: the tail is computed after `armReach` and adds no
  network nodes, and `tests/test_road_underpass.py`, `tests/test_kaistenberg_decks.py`, `tests/test_deck_end_discs.py`
  stay unedited and green.
- Any change at the TLM sites (Zürcherstrasse, Ankengasse, Vordermattweg, w1238831069).

## Blast radius (measured)

`armTail` evaluated on today's non-TLM road-cut arms gives a non-zero tail to 10 arms at 6 sites:
Kaistenbergstrasse ([9,0], [5,4]), Jurastraße [4,13], Fricktalstraße w25976777 (w319322076 [0,22], w967940910 [4,0]),
Fricktalstraße w25976788 (w319322076 [15,0], w967940892 [0,11]), Basler Straße [17,19], Fabrikstraße ([0,3], [2,0]),
w31970308 [0,1]. Each of those has the same latent step; each gets up to `TLM_TAIL_MAX` (40 m) more lowered ramp and
retaining wall.

## Approaches

- **Tail for every road cut, uncapped (chosen).** One condition in `makeCut`, cap/fit gated on TLM decks. Reuses the
  #1196 machinery as designed, fixes all six sites, leaves TLM sites identical.
- **Tail for every road cut with the TLM cap and fit.** The same path the TLM sites take. Rejected: `CUT_FIT_ROADS` refits
  the whole road to its profile, which here sinks 160 m of Fricktalstraße ~1.3 m into the hollow, a far larger visible
  change than the bug.
- **Measure `armReach` on `roadwayGround`.** Rejected: a longer reach adds network nodes and can cap and drop cuts (the
  kept-cut set is an anti-goal); the tail deliberately adds none.
- **Site fix for w319322076 only.** Rejected: five other sites carry the same step.

## Builder notes

- Road cut = `ROAD_DECKS.includes(b)` inside `makeCut` (rail calls pass `RAIL_DECKS[c.bridge]`).
- Test first: a Playwright test that walks w319322076 and asserts goal 3, red on main. Debug hooks `__mm.ground`,
  `__mm.roadArms` exist (`game.js:6116`, `6410`).
- `tests/test_world_fingerprint.py` changes by design (geometry near six sites): re-record per its docstring (two passes)
  and check the changed keys lie near those sites only.
