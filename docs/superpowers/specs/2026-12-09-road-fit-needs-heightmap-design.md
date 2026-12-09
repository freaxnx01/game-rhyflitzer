# Road profiles only on the real heightmap (#1579)

## Problem

Two tests in `tests/test_row_houses.py` have been red on `main` since #1152 (PR#1167, commit `2f7b3fbf`, found by `git bisect`):

- `test_row_houses_carry_the_facade_role_and_the_neighbour_does_not`
- `test_pitched_row_houses_have_rowhouse_gable_ends_and_other_gables_do_not`

Like most browser tests, they block `data/terrain_hochrhein.mmh`. Without the heightmap, `REAL` is null (`game.js:544`) and the game uses the fallback ground (`baseH`, `game.js:830ff.`), which lies 5–15 m below the real ground near the Bodenackerstrasse. The road height profiles (`r.zp` in the world JSON) carry heights measured on the **real** terrain. `buildFit()` (`game.js:1057`, gated at `game.js:1076`) still fits the fallback ground toward those profiles, and that pushes it up by 3–5 m beside the roads, into the row houses. The tests' horizontal ray (`__mm.wallRoleAt`) then hits `grass` or a `roof` instead of the `rowHouse` wall.

Measured on 2026-12-09 for buildings 171822664, 171822908 and 171822933, with the ray 2.5 m above the centre ground:

| Case | Ground outside the wall − centre ground | Ray hit |
|---|---|---|
| Before #1152, no mmh | ≤ 0.8 m | `rowHouse` |
| `main`, no mmh | +3.3 … +4.9 m | `grass` / `roof` / none |
| `main`, real mmh | ≤ 1.1 m | `rowHouse` (all 23 hits) |

The game with the real heightmap is correct. The fault exists only when the heightmap is missing, but it also reaches players for whom the `.mmh` fails to load.

## Decision (user, 2026-12-09)

Fix it in the game: **without the real heightmap, run none of the road-profile work.** Treat a missing heightmap exactly like the existing A/B switch `?noprofile=1` (`game.js:727`).

## Approaches

1. **Game: `NO_PROFILE` is also true when `!REAL`.** *Chosen.* It is one line, it reuses a code path that already exists, and it removes the wrong ground for every heightmap-less start.
2. Test: load the real `.mmh` in `test_row_houses.py`. Rejected: slower and heavier, and the game stays wrong.
3. Test: cast the ray from the ground at the wall (`up1`). Rejected: it hides the terrain fault.

## Scope

- `game.js:727`: `const NO_PROFILE = !REAL || new URLSearchParams(location.search).get('noprofile') === '1';`. The comment says that profiles are measured on the real heightmap.
- New regression test: with the mmh blocked, `__mm.roadFit().noProfile` is `true`, and the ground at the long face of 171822664 (12 m out) is within 1.0 m of its footprint centre.
- The two existing row-house tests turn green **unchanged**.
- CHANGELOG entry (player view: without the height data, the ground no longer rises into the houses).

## Non-goals

- Do not change the fallback terrain or the road profiles.
- Do not change the case where the heightmap comes from an IndexedDB upload (`REAL_SRC = 'uploaded'`).

## Risk

Other browser tests that block the mmh now run without profiles (roads drape on the fallback ground, as with `?noprofile=1`). The CI browser job shows whether any of them asserted profile-specific heights. A failing test of that kind must be investigated, not edited to green.
