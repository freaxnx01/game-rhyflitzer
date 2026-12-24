# Zürich PoC: Weinbergstrasse wall, dead-end wedge and cutting artefacts (#2621)

**Status: planned (2026-12-24).** Plan: `docs/superpowers/plans/2026-12-24-zuerich-weinberg-cutting.md`. Code read on `main` at 362bb515
(`poc/webgpu-zuerich/js/zuerich-cuttings.js`, `zuerich-patrol-checks.js`, `tools/cuttings.mjs`, `zuerich-terrain.js`). The numbers
below are the issue's measurements; nothing was re-measured in a browser for this spec.

## Intent

At `?at=124.5,-583.2,-1.05` the real street has a tall masonry wall along its east side. The game shows a raw 45 degree slope near the
car, a dark wedge rising out of the road 12 m ahead and a V notch in the wall at z -607. All three come from the baked street
cuttings (`data/cuttings.json`) and how they are drawn. Fix the generator, re-bake, and add five patrol kinds that would have found
these artefacts, so the next one is caught by the patrol.

Non-goals: tunnel portals (#1940 owns that ground), the look of the wall (stone texture, coping), the 12 pairs and 50 dead ends
elsewhere beyond what the generic fix does, Hochrhein.

## Causes and fixes

### A. A deep tunnel removes the wall

`inTunnel` (`zuerich-cuttings.js:111`) drops a sample over any tube (`tunnels.at(x, z)`), whatever its depth. The Hirschengrabentunnel
(rail) lies 12-13 m under Weinbergstrasse at z -575 ... -593. Those samples fall out of side 1 of road 4687956, the southern piece is
shorter than `minLength` (12 m) and vanishes.

**Fix.** A sample is dropped only where the tube is near the surface: the tube's ceiling `floor + CEILING[kind]` (`CEILING` in
`zuerich-tunnels.js:12`: road 5.5, rail 7) reaches up to within `CUTTING.rise` (3 m) of the road floor `floors[k]`, i.e.
`floor + CEILING[kind] >= floors[k] - CUTTING.rise`. The test `at()` returns `{ tunnel, floor }`; `tunnel.kind` selects the ceiling. A
tube record without `tunnel.kind` (the hand-made stub of `poc-zuerich-patrol-checks.test.mjs`, `{ floor: 0 }`) counts as shallow.
Hill portal rings still drop as now. Weinbergstrasse: ceiling 13.7 against floor 19.1 minus 3 = 16.1, so the samples stay.

The rule is exported as `tubeOwnsGround(tunnels, x, z, floor)`, so the patrol check "Stützmauer fehlt" skips the same samples.

### B. Dead end lifts terrain into the carriageway

`liftAt` lifts grid vertices from `INNER_LIFT` = 4 m inside the wall line (`:35`, `insideWall` at `:435`). With half width 3.5 m
and kerb 1.5 m that is lat >= 1 m, inside the carriageway. The corridor clip ends square at a dead end (`hitOn` returns null for
`u < 0`, `:317`), and the kept corner pieces carry interpolated lifted heights because `sidesAt` reports `beside` only at
`lat <= -hw` or `lat >= hw + kerb` (`:455`).

**Fix, in this order, stopping when the new check "Gelände über Fahrbahn" is quiet on the real case.**
1. `insideWall` becomes `hw` (a vertex inside the carriageway is never lifted). The straddling triangles at the wall line keep
   their lift because the wall line is `hw + kerb` and the vertices between `hw` and `hw + kerb` are still lifted.
2. If a shard remains: in `sidesAt`, a point whose hit lies on the first or last step of a cutting at `u` within 1e-6 of the end
   and `|lat| < hw` counts as `beside` with no `behind` cuttings, so `cornerAs` seats it on its own ground.

Part 1 changes the terrain mesh of every cutting. The mesh tests of `poc-zuerich-cutting-mesh.test.mjs` and the Milchbuck test must
stay green; if part 1 breaks one, take only part 2.

### B2. Way changes leave a notch

`4687956:1:0` ends and `560707572:1:0` starts 0.36 m apart at (123.1, -607). Both are free ends, so both fade and both end tops fall
to the ground (`edge` in `cuttingsOnSide`, `:198`).

**Fix.** A new pass `joinCuttings(out)` in `buildCuttings`, after the sort and before naming and `fadeIn`. Two cuttings merge when the
wall foot at one end of the first lies within 1.5 m (plan) of the wall foot at one end of the second, on the same physical side.
Physical side: the second is reversed (points reversed, `side` negated, `free` reversed, `grounds` reversed) when it meets the first
end to end. `|hw1 - hw2| <= 0.5` is required. The merged cutting takes the first's `road` and `hw`, concatenates the points, and
replaces the two joint samples (each an `edge` sample with top = ground) by one sample: mean of the two floors and the mean of
the tops of the two inner neighbours; `grounds` likewise. `free` is `[first.free[0], second.free[1]]`. Merging repeats until nothing
joins, so a chain of three ways becomes one. Naming and `fadeIn` then see one long cutting, so the middle has no fade at all.

### C. A short cutting with two free ends is a spike

`fadeIn` (`:223`) fades over `D = min(runIn, length / 2)` per end when both ends are free. A 22 m run never reaches a plateau (the
Seilergraben triangle, 0.47 - 9.81 - 0.47 m).

**Fix.** With both ends fading, `D = min(runIn, length / 4)`, so half of the length stays at full height. One free end keeps
`min(runIn, length)`. This changes `buildCuttings_shortTwoFreeEndedCutting_fadesOverHalfItsLength` (half becomes a quarter); the test
is rewritten with the new number on purpose, as the rule it pins is the rule that changes.

## Patrol checks (`js/zuerich-patrol-checks.js`)

Five new kinds, appended after `cuttingEnd` in `KIND_LABELS` (German labels from the issue) and `THRESHOLDS`. Wall height is
`pts[k][3] - pts[k][2]` (top over floor). Each is a pure function, node-tested against the case of the issue and a clean one.

| kind | function | measured | threshold |
|---|---|---|---|
| `wallMissing` Stützmauer fehlt | `checkWallMissing(road, { ground, cuttings, tunnels })` | per ground road, side by side, every 2 m (`RIBBON_STEP`): `ground(kerb point at hw + kerb) - ground(centre)`, where `cuttings.wallsNear(x, z, 2)` is empty and `tubeOwnsGround` is false; a run of samples | 3 m over a run of at least `CUTTING.minLength` (12 m) |
| `terrainOverRoad` Gelände über Fahrbahn | `checkTerrainOverRoad(road, { drawnAt, ribbonAt })` | `drawnAt(x, z)` minus `ribbonAt(x, z)` at samples across the carriageway (lat -hw, -hw/2, 0, hw/2, hw) every 2 m; `drawnAt` is the cut and seated terrain surface | 0.5 m |
| `wallFree` Mauer steht frei | `checkWallFree(cutting)` | peak wall height; length of the part at 90 % of the peak or more | peak 6 m and that length under 4 m |
| `wallGap` Mauer hat Lücke | `checkWallGap(a, endA, b, endB)` | wall foot distance of two ends; wall height one sample in from each end | gap under 1.5 m and both at least 3 m |
| `wallEndJump` Mauerende springt | `checkWallEndJump(cutting, end, ground)` | dead end only (`free[end] === false`): bench top over the ground at the wall foot, rise per metre over the first 12 m, as `checkCuttingEnd` measures a free end | 2 m per m |

Deviation from the issue: `wallMissing` needs 12 m, not 6 m. A run shorter than `minLength` is dropped by the generator on purpose,
so a 6 m bank is not a defect; at 12 m the check reports exactly what the generator would have drawn as a wall.

`checkCuttingEnd` and `checkWallEndJump` share the measuring loop; it is extracted as `endRise(cutting, end, ground)` and
`checkCuttingEnd` keeps its behaviour.

`drawnAt` needs the cut tile surface (`terrainSurface(heights, box, cutOf(...))`, `zuerich-tile-mesh.js:34-47`). The tile build keeps a
reference to it for the patrol (no copy); `surfaceHeightAt(surface, x, z)` finds the triangle (grid cell, then the appended cut
triangles) and interpolates. A point with no triangle (a tunnel cut) is skipped.

## Verification

- Before the re-bake, the old data is saved as a fixture (`tests/fixtures/poc-zuerich/weinberg-cuttings-before.json`: the cuttings
  4687956:1:0, 560707572:1:0, 576802235:1:0). Every patrol kind fires on it and is quiet on the new bake: that is the real case, the
  new bake is the clean one.
- Pin test on the baked data: a wall stands on side +x of Weinbergstrasse for every sample from z -575 to -593 (a cutting step
  whose centre falls in that range, wall height at least 3 m); one cutting runs from z -575 to -709 with no gap near -607 and no dead
  end at -594.8; the Hirschengrabentunnel samples are not dropped.
- `tests/poc-zuerich-cuttings-data.test.mjs` (rebuild equals the committed file), the Milchbuck and cutting tests, and
  `node --test tests/` for `poc-zuerich-*` stay green. `world_fingerprint` files belong to Hochrhein; `grep -rn cuttings
  tests/world_fingerprint tests/test_world_fingerprint*.py` must find nothing, otherwise re-record them in the same PR.
- Frame-wide, recorded in the PR: dead-end jumps (50 before), notches (12), spikes (6), missing walls (121 samples) after the bake.
- GPU browser (`PW_CDP_ENDPOINT`), not run by the pipeline: `?webgl=1&at=124.5,-583.2,-1.047&time=golden` and
  `__poc.lookFrom({x:112,y:30,z:-625},{x:128,y:20,z:-590})`. A vertical wall along the east side, no wedge, no V.

## Open points

None. Everything the issue left as "either/or" is decided above (join by merging, `D = length / 4`, lift from `hw`).
