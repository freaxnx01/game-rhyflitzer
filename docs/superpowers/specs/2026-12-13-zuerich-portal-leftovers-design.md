# Zürich tunnel portal leftovers after PR#2035 — design (#2043)

Four leftovers of #1940. All four are in `poc/webgpu-zuerich/`; portal ids are those of `data/portals.json` (48 portals: 41 open, 5 hill, 2 buried).

## Measured causes (data probes over the committed tiles, 2026-12-13)

| # | Defect | Measured cause |
|---|---|---|
| 1 | Bank with road texture at the front of Ulmberg West's left wing | `frontAt` (`js/zuerich-portals.js`) tests the terrain only across the openings (lat ±6.33 on portal 42), but the cutting flares by `0.5 m/m` to about ±11.8 at the front. At the left front corner of portal 42 the ground is 21.19 m, the apron 19.62 m: **1.57 m of ground above the apron** (right corner: 0.13 m). The sill riser and the wing end stand there. |
| 2 | Sky in the ceiling where the twin tubes separate | Each tube gets its own ceiling ribbon of ±`hw` (3.5 m) around its axis. Portal 42's twins are 5.66 m apart at the mouth (they overlap) and diverge deeper in. Once the axes are more than 2·`hw` = 7 m apart a strip between the ribbons has no ceiling; the terrain above is single-sided and seen from below it is culled, so the sky shows. Hypothesis, to be confirmed by measuring the axis distance along `s` (Task 2). |
| 3 | Open tube next to the east portal as a black box | Portal 33 (tunnel 55, a `2m Weg` footpath tube, 335 m long) is classed `open`: the ground over its crown never reaches +1.5 m within `faceReach` = 16 m (at d = 16: −0.3 .. −2.0 m, at d = 20: +0.1 .. −5 m, first covered around d ≈ 40). The terrain cut still drops the ground over the tube footprint, so the lining stands free as a dark box. |
| 4 | Ground open behind Milchbuck's head wall (portal 38) | The face is at 15.5 m. Behind it the cover is only +1.1 .. +2.4 m over the crown (threshold +1.5), so `drops` in `tubeShapes` (`js/zuerich-tunnels.js:279-289`) still cuts the 4 m terrain triangles beyond the wall wherever interpolation dips under the threshold. The face rule closes the wall, but the cut is not tied to it. (The 5.4 m tube floor under the road is #1984, not this issue.) |

## Design

1. **Front.** `frontAt` looks at the flared width: at every depth `d` it samples `[left − flare(d), right + flare(d)]` with `flare(d) = PORTAL.flare · (face − d)`. It needs `face`, `left`, `right` as arguments. The front still falls back to `−toeReach`. Re-bake `data/portals.json`.
2. **Twin ceiling.** Between two tubes of the same name whose axes are further apart than 2·`hw`, the lining closes the gap with a ceiling quad (downward-facing, lining material, same depth attribute). Use the existing `insideTwin` partner lookup (`zuerich-tunnels.js`) to find the neighbour; do not widen the ribbons of single tubes. The floor strip gets the same treatment if the probe shows it open too.
3. **Open tube box.** `faceReach` rises from 16 to 40 m (still capped by `faceLimit`, the shortest tube of the group −1). Portals whose cover starts within 40 m become `hill` portals with a longer cutting. Re-bake and compare the class counts; portals that are genuinely level (37, 39, 7, 32, 46) must stay `open`.
4. **Cut ends at the face.** For a tube end with a `hill` portal, `drops` returns false for points at or beyond the face plane (`toLocal(portal, x, z).d >= portal.face`). The ground behind the wall is then never cut.

## Out of scope

#1984 (tube floor 5.4 m under the street), the portals that are `open` on purpose, rail portals.

## Verification

Unit tests per task (`tests/poc-zuerich-portals.test.mjs`, `tests/poc-zuerich-tunnel-mesh.test.mjs`, `tests/poc-zuerich-tunnels.test.mjs`, `tests/poc-zuerich-portals-data.test.mjs`), then the existing portal look check for the four spots (Ulmberg West from 20 m and 40 m, Ostportal, chase camera at the entry, Milchbuck portal 38). Run the look check in the foreground.
