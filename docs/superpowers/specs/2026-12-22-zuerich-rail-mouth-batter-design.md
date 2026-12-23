# Zürich rail tunnel mouths buried by the mouth batter (#2502) — spec

Regression of #2387 (PR#2387). `batterOfMouth` (`poc/webgpu-zuerich/js/zuerich-portal-batter.js`) keeps every batter point at d >= 0, i.e. behind the mouth line. But `gradedHeightAt` interpolates the 4 m cells that straddle the line, so the raised points behind it lift the ground 0-4 m in front of the mouth. Rail portals bury their own tracks (portal 23 ends ~5 m early).

## Measured (graded minus raw ground, corridor |lat| <= hw+1, 0-10 m in front, 0.5 m grid)
19: 5.33 m, 23: 4.76, 26: 3.10, 3: 2.68, 27: 2.59, 12: 2.22, 11: 2.20, 9: 1.93, 25: 1.63, 10: 1.49, 2: 0.90, 6: 0.78. The raise is ~2 m at 2 m in front and 0 from 4-6 m on.

## Decision
For **rail** portals only, drop mouth-batter points with `d < lattice.step` and `|lat| <= hw + 1 + lattice.step` (hw = half of the opening span, i.e. the openings' outer edges; the extra `1 + step` covers the cells that straddle the corridor edge). A node simulation gives a corridor raise of 0.00 m for all 20 rail portals with a batter (1-7 points dropped per portal). Road portals (44/45 Milchbuck) stay unchanged, so the Milchbuck tests stay green. Rebake `data/portals.json`.

## Implementation notes
- `openShape` (`zuerich-portals.js` ~line 243) does not know the tunnel kind; `portalOf` does. Pass `kind` into `openShape` and on to `batterOfMouth(portal, heightAt, lattice, { clearCorridor })`.
- The filter lives in `batterOfMouth`, after `batterOf` returns, so the batter's own maths is untouched.
- Scope: only the two portal files plus the test and the rebaked JSON. Do not touch `main.js`, `zuerich-geom.js`, `zuerich-roads.js`, `zuerich-tile-mesh.js`, `zuerich-patrol-checks.js` or pipeline Python (other issues run in parallel).

## Acceptance
- Node test samples `gradedHeightAt(raw, lattice, portal.batter)` on a 0.5 m grid over the corridor (|lat| <= hw+1, 0-10 m in front) of every rail portal in the committed `portals.json`; graded minus raw <= 0.5 m. Written red first on the committed (broken) data.
- Milchbuck tests (portals 37/44, region A/B) stay green; `portalsJson_isTheRebuildFromTheCommittedTiles` green.
- Manual (not part of the run): GPU look check of portals 23, 26, 19. The raw-DEM bank at 19's left track is a separate issue.

## Assumptions
- **A1** [high] Filter only rail portals. Rejected: all open portals. Road portals 44/45 have Milchbuck tests that pin their batter.
- **A2** [high] Drop points instead of lowering them, as the issue chose; the ground there is then the raw 4 m grid.
