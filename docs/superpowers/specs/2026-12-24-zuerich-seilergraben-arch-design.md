# Zürich PoC: the Seilergraben cutting stands as a free arch at Central (#2635)

**Status: planned (2026-12-24), one decision open for the maintainer (A1).** Plan:
`docs/superpowers/plans/2026-12-24-zuerich-seilergraben-arch.md`. Follows #2621 / PR#2627. Measured on `main` at 7c6cae92 from the
committed tiles and `terrainSurface` (the drawn terrain), plus swisstopo's height service and aerial photo. No browser render was
taken for this spec: the enrich host has no GPU browser.

## Intent

The cutting `576802235:1:0` (Seilergraben, 22 m long, 10.5 m tall, both ends free) reads from the air as a grey arch in a pit. It must
go, and the patrol must report the next one like it.

## What the issue asked

**Does a retaining wall stand there? Yes, but not where the game draws it.** swisstopo's 0.5 m heights across the road at
(135, -556.93) read 18.4 m on the road, 20.2 m at 7 m out and 28.8 m at 8 m out: a near-vertical step. The foot of that step is 6 to
12 m from the centre line and runs on past both ends of the cutting, from the Weinbergstrasse wall around the corner and along
Seilergraben. The aerial photo shows the same line, and OSM has `barrier=wall` 1136961728 around (136, -567) and
`barrier=retaining_wall` 1136961727 around (156, -539).

**Why does the generator draw only a piece?** It puts a wall at a fixed 5 m from the centre line (`hw + kerb`) and measures the bank
11.5 m out, less the slope that carries on to 19.5 m. The 4 m terrain grid smears the real step into a slope. Where the real wall is
further out, the 11.5 m probe lands on that slope and the slope term ends the run. Only the 22 m where the wall comes closest pass.

**Why does it look like a pit?** Nothing around it is lowered. Drawn with and without this cutting, the terrain outside the corridor
is never lower with it, and up to 9.0 m higher at (142.5, -556): `liftAt` raises a bench out to the probe. The corridor in front removes
up to 2.45 m of the foot of the slope. The "pit" is the untouched slope beside and behind that raised bench.

**Should it be dropped?** Yes, by a ratio of height to length. See the decision below.

## Approaches

1. **Drop a free-standing cutting by ratio (chosen).** A cutting with both ends free whose peak wall is more than 0.4 of its length is
   dropped. Over the frame that removes exactly this one (0.479); the next is 0.379 (`61428790:1:0`). No other cutting changes. The
   place becomes the plain bank its two neighbours already are, although a real wall stands there.
2. **Trace the real wall.** Closest to reality: a wall line from swisstopo or OSM, joined to Weinbergstrasse. It needs a wall that is not
   tied to a road's offset, so a new data source and new drawing rules. A feature of its own, not this fix.
3. **Let the run go on where the raw bank is tall enough.** Rejected: on this way the raw bank stays over 3 m for only about 28 m, so it
   is still an arch, and changing the slope term touches every cutting of the frame.

## Design

- `CUTTING.freeRatio = 0.4` and an exported `standsFree(cutting)` in `js/zuerich-cuttings.js`: true when both ends are free and the
  peak of `top - floor` is more than `freeRatio` times the plan length of the centre line.
- `buildCuttings` drops such cuttings **after `joinCuttings`** (a short piece of a longer chain is not free-standing) and **before
  naming and `fadeIn`**, so ids stay gapless.
- A cutting with a dead end is kept: it stops against a house, a street or a tunnel mouth, so it does not stand free.
- The patrol's `checkWallFree` (`wallFree`, "Mauer steht frei") also reports a cutting for which `standsFree` is true. Its 6 m peak
  threshold stays. The spike rule stays as it is.
- `data/cuttings.json` is re-baked: 666 cuttings (667 before), 29.0 km of wall.

## Tests

- Synthetic: a 12 m bank over a 28 m run (0.429) is dropped; 9 m over 28 m (0.321) and 12 m over 56 m (0.214) are kept; 12 m over 20 m
  with one dead end is kept.
- Real case: today's trapezoid is saved as a fixture before the re-bake, and `checkWallFree` fires on it.
- Bake: no cutting of road 576802235 is left. Two data pins change because their subject is gone: the short quarter fades (22 to 20)
  and the wall list of `weinberg_theFiveKinds_areQuietOnTheNewBake`.

## Consequences

- "Stützmauer fehlt" now reports this place: 9.0 m of bank over 14 m at (138.9, -560.1). That is true, a real wall is missing there, so
  it is not suppressed.
- The car can drive up the bank there, as it can on both sides of it today: the collision ring goes with the wall.

## Non-goals

- The real wall line around the corner (approach 2).
- The dark triangular spike further up the Weinbergstrasse wall. The terrain behind that wall is within 0.8 m of its top along the
  plateau, so the terrain data does not show it, and the wall mesh was not checked. Possible place: the free north end, where the top falls
  10 m over the last 12 m (z -697 to -709). Unconfirmed; it needs a look in the browser and its own issue.
