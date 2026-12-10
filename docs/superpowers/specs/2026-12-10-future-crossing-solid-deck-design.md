# The new Rhine crossings read as solid bridges from every side (#1754)

## Intent

Future mode builds two planned Rhine crossings (#1686): the road bridge at Sisseln and the bus and bike
crossing Stein–Bad Säckingen. From the bank below or from the side, only their round piers show. Seen
from the tour (the bank sits lower than the deck, which is 6–8 m above the water), the bridges look like
a row of posts in the river. The tester said: "von der seite ist die brücke nicht sichtbar".

## Cause

`futureCrossings()` (`game.js:1998`) builds everything above the piers from `strip()` calls
(`game.js:1312`). Each one is a flat quad facing up, with normal (0, 1, 0) and one winding:

- the "box girder" is a strip 1.2 m below the carriageway. From below you see only its back face,
  which is culled.
- from the side every strip is edge-on, so it has zero height.
- the two parapets are 0.5 m horizontal strips at +1.0 m, not walls.

## Goal

From every side, above and below, each deck reads as a solid bridge: a box girder with real side faces,
an underside and end faces, plus parapets that are upright walls.

**Non-goals:** colliders (`crossingParapets`), the drivable surface (`pontoonSurfaceAt`), the piers, the
approaches, the alignment and the deck height all stay as they are. The hero bridges (`heroBridge`,
`game.js:2694`) use the same strip pattern, but they are not part of this issue.

**Anti-goals:** a visible step or gap between the carriageway and the girder top. A girder that floats
above the pier tops or cuts through them. Z-fighting with the road strip.

## Approaches

1. **Closed prisms swept along the deck profile, pure geometry in `rheinquerung.js`** *(chosen)*.
   `deckShell(d, hAt, cfg)` samples stations along the deck at the same points the surface bends: every
   `shellStep` m, plus both ramp ends. For each rectangular cross-section (one girder, two parapets) it
   emits the closed quads between consecutive stations and an end cap at each end. Each face has an
   outward normal computed from its own edges, so it stays correct on the ramps. `game.js` wraps the
   arrays with `rawGeo` and drops the two strip calls it replaces. Pure maths, so it can be unit-tested
   with `node --test` like the rest of `rheinquerung.js`.
2. **`box()` pieces per segment.** These are axis-aligned boxes turned only about Y. On the 6 % ramps
   they would need a pitch, and the joins between pieces would show steps. Rejected.
3. **Double-sided strips plus vertical strips.** This fixes the culling but still gives no closed volume.
   It needs one call per face and gets the sloped normals wrong. Rejected.

## Design

- **Stations:** `0`, every `cfg.shellStep` (5 m), `d.rampNear` and `d.len - d.rampFar`, then `d.len`. They
  are sorted and deduplicated, so the sampled profile matches `pontoonSurfaceAt` exactly at the bends.
- **Girder:** lateral `±(hw + cfg.girderOver)` with `girderOver = 0.7` (the old girder strip was
  `hw*2 + 1.4` wide). Vertical from `hAt(t) + 0` (top) down to `hAt(t) - cfg.girderDepth`, with
  `girderDepth = 1.3`. That equals the pier top, `pontoonSurfaceAt - 1.3` (`game.js:2011`). It has four
  faces: top, two sides, underside. The top sits 6 cm under the road strip (`y = 0.06`), so it does not
  fight it and it closes the edges beside the road.
- **Parapets:** centred at lateral `s*(hw + 0.4)`, the same line as the colliders
  (`crossingParapets`, `out = s*(hw+0.4)`, `hd 0.2`). They are `cfg.parapetT = 0.4` thick and run from
  `hAt(t)` to `hAt(t) + cfg.parapetH`, with `parapetH = 1.0` (the old strips sat at +1.0). Four faces each.
- **End caps** at `t = 0` and `t = len` for all three prisms. The deck ends meet the terrain, where a cap
  is mostly buried. It costs nothing and covers any bank that sits lower than modelled.
- **Lateral sign:** the same as `futureCrossings`' `off(s)`, so a point at lateral `l` is
  `(x - uz*l, z + ux*l)`.
- **Output:** `{ girder: { pos, nrm }, parapets: { pos, nrm } }`, flat number arrays, non-indexed
  triangles, CCW seen from outside, normals pointing out.
- **game.js:** this replaces `strip(line, d.hw*2+1.4, -1.2, …)` and the two parapet `strip(off(…), 0.5, 1.0, …)`
  calls with two `rawGeo(...)` calls. One is the girder (`concrete`, `'stone'`), the other the parapets
  (`kerb`, `'stone'`). UVs are planar: `u` along the deck / `tileLen`, `v` from the corner. The carriageway
  strip stays.
- **Config:** `CROSSING_CFG` gains `shellStep: 5, girderOver: 0.7, girderDepth: 1.3, parapetH: 1.0, parapetT: 0.4`.

## Testing

The pure geometry is the specification. Unit tests in `tests/rheinquerung.test.mjs`, on a synthetic deck:

- every triangle's edge cross-product agrees with its stored normal, which proves the winding is outward
  and front-facing from outside;
- the stored normals point away from the prism's centre line;
- the girder underside sits at `hAt(t) - 1.3` at every station, and its normal is straight down on the flat
  part;
- the side faces have horizontal normals perpendicular to the deck (`|n·u| < 1e-6`, `|ny| < 1e-6` on the flat part);
- the parapet top sits at `hAt(t) + 1.0`, and its inner face at lateral `hw + 0.2`;
- the stations include both ramp ends.

Then the full `node --test tests/*.test.mjs` run, plus the existing Playwright
`tests/test_future_rhine_crossings.py` (drive across, colliders), which must stay green unchanged. The last
step is one visual check: a screenshot from the Sisseln bank near x 1350 / z −300 looking north.

## Left to the builder

The exact UV scale, the per-face code layout inside `deckShell`, and a small shared quad helper.
