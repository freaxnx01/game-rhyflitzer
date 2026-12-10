# Tree approach probe skips cliffs (#1223)

## Intent

`test_sim_driveAtAForestTree_stopsInFrontOfTheTrunk` was red in the nightly runs from 2026-11-25 to 2026-12-07
(identical numbers every night). It is green on `main` since `e44b84e` (#1579, PR #1628, 2026-12-09). The bug was in the
terrain, not in tree collision. This change makes the test measure trunk collision only, so an unrelated terrain fault
can't turn it red again.

## Root cause (measured 2026-12-10, SwiftShader, `.mmh` routed to 404 as the test does)

- `git bisect` over `cb3bb187` (last red nightly) .. `main`: first green commit is `e44b84e` "road profiles only on the
  real heightmap". Before it, road profiles ran on the fallback ground too (`game.js` `NO_PROFILE`).
- The probe (`APPROACH_FOREST_JS`) picks forest tree #0 at (-4686.97, -1461.91), h = 7.35 m, in both versions.
- Terrain along the approach line (x offset from the trunk → ground height):

  | offset | -25 | -5 | 0 (trunk) | +5 | +25 | +60 |
  |---|---|---|---|---|---|---|
  | `cb3bb187` | 103.55 | 104.87 | **84.53** | 64.49 | 10.76 | 19.63 |
  | `main` | 103.55 | 104.87 | 105.18 | 105.46 | 106.56 | 108.09 |

- On `cb3bb187` the tree stands on the lip of a ~95 m pit that the road profile dug into the fallback ground. Its
  collider top is 84.53 + 7.35 = 91.9 m, but the car arrives at ~105 m, above the crown. The height gate (#119) then
  correctly lets it pass over, and it falls into the pit (final y = 19.4, x = -4627.2).
- The approach probe only checks that `pushAt` is clear along the line. It never checks the ground, so it accepted a tree
  the car could not drive into.

## Goals

- `APPROACH_JS` (and `APPROACH_FOREST_JS`, which is derived from it) only returns a tree whose approach, from 25 m west up
  to and including the trunk centre, has no ground step of 0.5 m or more between consecutive 1 m samples.
- A fast unit-style test proves the probe rejects a tree behind a cliff, with no world load.

## Non-goals

- No game code change. The terrain bug is fixed by #1579. Tree collision and the #119 height gate are correct.
- No change to the assertions of the two sim tests.

## Approaches

1. **Close as fixed by #1628, no code change.** Cheapest. Rejected: the test still accepts any tree, so the next
   fallback-terrain fault fails it again with a misleading "car passes through a tree" message.
2. **Per-step ground check in the approach probe (chosen).** Each 1 m step, and the step onto the trunk centre, may
   change the ground by less than 0.5 m. This rejects the cliff (≈ 20 m in one step) and accepts the normal slope on
   `main` (≈ 0.065 m/m), so the same tree #0 stays picked on `main`.
3. **Absolute flatness like `FLAT_LINE_JS` (all points within 0.6 m of the start).** Rejected: tree #0's approach on
   `main` rises 1.6 m over 25 m, so this would skip trees for a harmless slope.
4. **Hard-code a tree coordinate.** Rejected: breaks on every world-data rebuild.

## Design

In `tests/test_tree_collision.py`, `APPROACH_JS` also reads `window.__mm.probe(px, z).terrain` at each approach sample.
It rejects the tree when `|terrain(px) - terrain(previous sample)| >= 0.5`, including a final step from the last sample
to the trunk centre `x`. `APPROACH_FOREST_JS` keeps deriving from it with `.replace`.

New test `test_approachProbe_treeBehindACliff_isSkipped` loads a blank page (no server, no world). It stubs
`window.__TREES`, `window.__mm.{treeTrunkR, pushAt, probe}` and checks that the probe skips a tree whose ground drops
20 m at the trunk and returns the next tree on flat ground.

## Left to the builder

Nothing material. No CHANGELOG entry: this changes a test only, nothing a player sees.
