# Yield-ramp test red on main: ground over the road beside a profiled patch (#1290)

## Why

`tests/test_road_profiles.py::test_road_stays_over_the_ground_in_yield_ramps` (the #1247 guard: no terrain over a
profiled road where the profile yields, 0 < profileW < 1) fails on the nightly: 458 of 4910 samples covered, worst
0.75 m at x −123.2 z 1067.3 (Rohrmatt).

## Measured cause (2026-12-10, agent-jobs, SwiftShader, the test itself)

| Tree | covered / sampled | worst |
|---|---|---|
| 74e3ab8 (#1247 fix + changelog) | 0 / 4619 | 0 |
| origin/main b338afd | 427 / 4910 | 0.750 m at x −123.2 z 1067.3 |
| main, `game.js:840` guarded by `fitCutRoads` (the #1274 fix) | **0 / 4910** | 0 |

Same cause as #1274 (spec `2026-12-10-road-scan-yield-fit-read-design.md`, whose first regressed scan spot is this same
x −123.2 z 1067.3): #1277 made `yieldBaseH` (`game.js:835-843`) return the drawn 4 m fit wherever a fit cell exists. A
yielding road then blends towards the *fitted* ground instead of the ground before the fit (`unfittedH`, #1247), so
`road − ground` is no longer `w·sag ≥ 0` and the fit stands over the road edge.

## Approaches

1. **The same `fitCutRoads` guard as #1274 (chosen).** Read the drawn fit only where `fitCutRoads(x, z, meshH(x, z))`
   moves the ground (#1277's cut case, Hintere Dorfstrasse). Measured: covered 0.
2. Drop line 840. Also fixes the ramp, but #1274 measured that it brings the Hintere Dorfstrasse spot back (0.069 m).
3. Loosen the test (tolerance or exclusions). Rejected: the 0.75 m is real grass over a road.

## Design

- `game.js` `yieldBaseH`: the line exactly as #1274's plan writes it. If #1274 has already landed on `main`, the line is
  there; nothing in `game.js` changes and this issue is closed by verification alone.
- `CHANGELOG.md`: one entry under `[Unreleased]` → `### Fixed`, only if this PR changes `game.js`.
- No test edits.

## Goals / non-goals

- Goal: the ramp test green on main (covered 0, sampled > 300).
- Non-goal: the road-scan known list (that is #1274's).
- Anti-goal: changing `test_road_profiles.py` thresholds or exclusions.
