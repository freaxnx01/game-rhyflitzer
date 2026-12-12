# Zürich bridge piers (#1791) Implementation Plan

**Goal:** Under the Hardbrücke no tilted slab or V panel is drawn for a stair stub, and a bridge pier is a row of closed upright columns instead of an open wall slab.

**Architecture:** two pure helpers in `poc/webgpu-zuerich/js/zuerich-bridges.js` (`isStairLike`, `pierColumns`), used by `addPiece`/`addPiers` in `poc/webgpu-zuerich/js/zuerich-bridge-mesh.js`. Nothing is baked, so no re-tile. Spec: `docs/superpowers/specs/2026-12-11-zuerich-bridge-piers-design.md`.

**Global constraints:** buildless, no new dependency; TDD (failing test first, never edit a test to pass); `pierStations` and its tests stay as they are; run only the affected tests: `node --test tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-bridge-steps.test.mjs tests/poc-zuerich-tile-mesh.test.mjs` under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`. One GPU-browser render check at the end (Task 4: `PW_CDP_ENDPOINT` from direnv, foreground, never `run_in_background`, no silent SwiftShader fallback). Commit and push before the render. CHANGELOG `[Unreleased]` line for the player (`TZ=Europe/Zurich date '+%F %H:%M'`).

### Task 1: failing tests for the two helpers

**Files:** `tests/poc-zuerich-bridges.test.mjs`

- [ ] `isStairLike_shortFootwayDropping9m_isTrue`: build a piece with `bridgePieces` from a `cls:'footway'` road of 6 m whose ends lie at deck 22.9 m (a `road()` deck beside it with `tlm`, as in `bridgePieces_sidewalkBesideARoadDeck_...`) and bank 13.3 m (terrain `flat(13.3)`); assert `isStairLike(piece) === true`.
- [ ] `isStairLike_longFootbridgeAndFlatSteps_isFalse`: a 60 m footway with `tlm [[0,10],[60,10.4]]` is false; a `cls:'steps'` piece of 14 m dropping 2.5 m (slope 0.18) is false; a road deck (`foot` false) with any profile is false.
- [ ] `isStairLike_dataHardbruecke_flagsTheStubsOnly`: read `poc/webgpu-zuerich/data/tiles/4_2.json`, `bridgesFromPieces(tile.bridges, flat(0)).pieces`; assert `isStairLike` is true for road ids `292828485`, `292828491`, `292828678`, `715720639`, `1245020620`, and false for the road pieces `365613462`, `5880361`.
- [ ] `pierColumns_wideDeck_isARowOfUprightSquareColumns`: a 60 m road piece with `tlm` at 10 m over `flat(0)`; for `t = pierStations(piece)[0]`, `pierColumns(piece, t)` has 2 columns for `w: 9`, 2 for `w: 12`, 4 for `w: 20` (`round((w - 1.2) / 4.5)`, at least 2). Assert `side === 1.4`, the columns lie on the lateral line through the station, are evenly spaced, and all lie within `hw - 0.6` of the centre line.
- [ ] `pierColumns_narrowDeck_hasAtLeastTwoColumns`: `w: 6` gives 2.
- [ ] Run: all new tests fail (functions do not exist yet).

### Task 2: the helpers

**Files:** `poc/webgpu-zuerich/js/zuerich-bridges.js`

- [ ] Add and export `STAIR_MAX_SLOPE = 0.7` and `isStairLike(piece)`: `piece.foot` and the steepest slope of `piece.prof` over a window of at least 3 m (first sample at least 3 m on from each sample) is above `STAIR_MAX_SLOPE`. Guard clauses, under 20 lines, pure.
- [ ] Add and export `PIER_COLUMN = { side: 1.4, spacing: 4.5, inset: 0.6 }` and `pierColumns(piece, t)`: `width = 2 * (piece.hw - PIER_COLUMN.inset)`, `count = Math.max(2, Math.round(width / PIER_COLUMN.spacing))`, lateral offsets `-width / 2 + (k + 0.5) * width / count`, point and direction at arc length `t` along `piece.pts` (the same segment lookup `pointAt` does in the mesh: move that function here as `pointAlong(piece, t)` and import it in the mesh, so it exists once), return `{ x, z, ux, uz, side }` with `(ux, uz)` the unit deck direction.
- [ ] Task 1 tests green.

### Task 3: the mesh

**Files:** `poc/webgpu-zuerich/js/zuerich-bridge-mesh.js`, `tests/poc-zuerich-bridge-steps.test.mjs`

- [ ] Failing tests first in `tests/poc-zuerich-bridge-steps.test.mjs` (uses `bridgeBuffers`, `ground = () => 400` style): (a) `bridgeBuffers_stairStub_hasNoSlab`: with a stair-like piece the concrete buffer is empty; with the same piece made flat it is not. (b) `bridgeBuffers_pier_isClosedUprightColumns`: a long road piece over ground 8 m below: every concrete triangle that belongs to a pier (all vertices at least 0.5 m under the deck underside) is vertical (normal y = 0) or horizontal (|y| = 1), none else; the 2 end caps of every column exist (each column has 12 triangles); and no pier is wider than `PIER_COLUMN.side + 0.01` in either horizontal direction (read x and z extents per column from the buffer: cluster vertices by column centre from `pierColumns`).
- [ ] `addPiece`: `if (isStairLike(piece)) return;` before the slab (a stair stub has no slab, no railing, no pier; its ribbon is `zuerich-roads.js` and stays).
- [ ] `addPiers`: for each station and each `pierColumns` column call a new `addColumn(column, slabBottom, bed, concrete)` that writes a closed box: 8 vertices, 12 triangles (top, bottom, four sides), outward winding as `strip()` uses (check by the normal test of Task 3 (b)). Keep the `bedSink` and `minDepth` rules as they are. Remove the old `extrude`-based wall.
- [ ] Run `node --test` for the three files named in Global constraints (all green). The step-budget test (`bridgeBuffers_footbridges3_1_stepsAreBoundedByWork`) must still pass; if a pier step now exceeds the budget, `yield` after each station in `addPiers` (make it a generator as `addRailings` is).

### Task 4: look at it on the GPU browser

**Files:** none (verification only)

- [ ] Commit and push first. Serve and open the page as `poc/webgpu-zuerich/tools/patrol_shots.py` does (`gpu_browser`, `poc_backends`, `rt=1000&rb=1000`), `window.__poc.setPose({ x, z, th })` at (-1934, -1421) facing the stubs near (-1928, -1436), and at (-1988, -1430) facing the Hardbrücke piers; one screenshot each at 1920x1080 into a `mktemp -d`. Pass criteria, read in the screenshot: no huge leaning slab or V panel next to the pillars; pillars are separate square columns, not planks; the stair ribbon still shows. Delete the temp dir afterwards. If the browser is not reachable, stop and say so; do not use SwiftShader.
- [ ] Put the two screenshots (or their description) in the PR body.
