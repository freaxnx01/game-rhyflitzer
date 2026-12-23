# Zürich PoC: no ground over the rail tracks (#2503)

Scope: `poc/webgpu-zuerich/` and its tests. Hochrhein is not touched.

## Intent

A track is visible where it is drawn. The patrol reports every stretch the ground covers, and the ground is cut back until only a
stated residue is left.

## What is wrong, measured

Measured 2026-12-23 in node over the whole committed frame, tiles built as the page builds them (97,365 drawn, unraised rail samples).

| | Raw ground | `main` (with the portals' batter) |
|---|---|---|
| Samples with ground over 0.5 m at the centre line | 109 | 177 |
| Samples with ground over 0.2 m at a sleeper end | 2804 | 2890 |
| Findings of the new check, one per track piece | 66 | 79 |
| Worst drawn sample in front of portal 4, within 40 m: centre line / sleeper end | 0.18 / 0.84 m | 0.18 / 0.84 m |
| Same at portal 19 | 0.30 / 1.85 m | 3.76 / 4.71 m |

The 2.85 m and 2.79 m the issue names are the samples just behind the mouth line, where the track still runs into the tube for 4 m.

The jump from raw to `main` is the regression #2502 (PR#2506) handles. This issue is about the raw part; the fix covers both.

## Part 1: the patrol check

`checkTerrainOverRail(track, ground)`, kind `terrainOverRail`, label "Gelände über Gleis". Two or more samples in a row with the drawn
ground more than 0.3 m over the seat at the centre line, or more than 0.5 m at a sleeper end (1.3 m aside). Raised and hidden samples
end a run, and so do samples with no fine ground loaded. One finding per track piece, at its worst sample.

## Part 2: approaches

| Approach | Result | Verdict |
|---|---|---|
| Raise the track, at most 4 % grade | 2907 samples lifted over 0.3 m, 1414 over 1 m, up to 6.6 m at tunnel mouths | tracks climb away from the tunnel floor, and the seats are baked into the tiles |
| Exact trench along the track (as street cuttings) | not built | walls or cliffs along 79 pieces, and the clip is the dear part of a tile build |
| **Lower the 4 m grid points beside the track** | 79 findings to 9, ground slopes get gentler | picked |

Variants of the picked one (strip half-width / bank slope, findings as runs left, before the street rule): 1.5 m / 1:1 63, 2.5 m / 1:1 2,
3 m / 1:1 0. Lowering along every track moves 41,000 points; lowering only near affected samples moves about 4,000 with the same result.

## Design

1. **Rule** (`js/zuerich-rail-bed.js`, pure). Around each sample the ground stands over (0.1 m at the centre, 0.2 m at a sleeper end),
   and 8 m along the track either way, grid points within 11 m are lowered to a strip 3 m either side at 5 cm under the seat, with a
   1:1 bank beyond. Points are only ever lowered.
2. **What stays.** A grid point of any cell a street ribbon touches keeps its height. No point within 3 m of a track is lowered more
   than 2 m under that track's seat, so a higher track beside a lower one keeps its ground.
   The hill over a rail tube is not lowered below the height at which the page cuts it away (8.5 m over the tube's floor).
3. **Baked** into `data/rail-bed.json` (format `RBD1`, 3916 points, 73 KB) by `tools/rail-bed.mjs`, like the portals: a point on a tile
   edge answers to tracks of both tiles, and the neighbour may not be loaded. `gradeTile` writes it after the batter. The drawn ground,
   the ballast, the car and the patrol then all read the same heights. A page without the file behaves as before.

## Result, measured with a prototype

- Findings 79 to **9**. In front of portal 4: 0.06 m at the centre line, 0.19 m at a sleeper end. Portal 19: 0.03 m and 0.41 m.
- No street vertex and no street cutting moves. Terrain triangles steeper than 1:1 around the lowered points: 1182 to 869.
- The `poc-zuerich*` node suites pass: 1242 tests, the 21 new ones included.

**Side effects, measured**

- Unraised rail samples more than 1 m over the ground: 2 to 271 (2 m is the limit). They get no slab, because `raised` is baked into
  the tiles, only a steep bank of ballast.
- Seven buildings have ground at their footprint lowered by more than 0.5 m, 4.20 m at most.
- The hole in the drawn terrain behind the 28 rail mouths grows from 5046 to 5136 m², at portals 4, 9, 19, 22 and 23 for the most part.
  Without the hill rule it was 5295 m².

**The residue** (track, position, ground over the seat):

| Track | x, z | m |
|---|---|---|
| 663 | -1818, -404 | 2.47 |
| 23 | -1813, -401 | 1.52 |
| 22 | -1462, 581 | 1.24 |
| 644 | -1785, -323 | 0.99 |
| 647 | -1688, -185 | 0.74 |
| 13 | 1984, 3247 | 0.68 |
| 1772 | -1169, -1889 | 0.63 |
| 1262, 12 | -1532, 1600 | 0.44, 0.41 |

Without the street rule seven of the nine disappear. At 23 and 1772 the 2 m limit beside a higher track is what is left to hold the ground.

## Non-goals

- The mouth batter itself (#2502 / PR#2506), re-tiling, the seats, `portals.json`, `cuttings.json`.
- The nine residue places.

## Not verified

Nothing was rendered. The look at portals 4 and 19 needs a person on the GPU browser.
