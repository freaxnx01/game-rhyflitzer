# Zürich patrol: kinds for the defects fixed on 2026-12-12 (#1941)

## Goal

The patrol (`poc/webgpu-zuerich/js/zuerich-patrol-checks.js`) measures drawn heights only. Four defect families fixed by hand on 2026-12-12 would come back unnoticed. Add four kinds, each a pure function plus a scanner entry, so a patrol over the slice reports them.

## Kinds

| Kind | Label (`KIND_LABELS`) | Measured on | Finding when |
|---|---|---|---|
| `pierTilt` | Pfeiler schief | the 8 vertices `addColumn` writes per pier column (`zuerich-bridge-mesh.js:129-142`), collected in `buffers.piers` | top-ring centre is > `THRESHOLDS.pierTilt` (0.3 m) from the bottom-ring centre, or a plan side is > `pierSide` (2.5 m), or a side exceeds the column height (slab) |
| `waterOverRail` | Wasser über Gleis | tile ground tracks (`data.rail.tracks`, `kind === 'ground'`: `pts`, `ys` seat, `raised`, `hidden`, `zuerich-rail.js:403-413`) vs `waterLevelAt` | a sample that is not `raised` and not `hidden` lies in a water ring whose level is > `ys[i] + THRESHOLDS.waterOverRail` (0.05 m) |
| `waterSliver` | Wasser auf trockenem Boden | the drawn water caps (`capSurface(ring)`, `zuerich-surface.js:38`, used by `waterMesh` `zuerich-ground.js:175`) | a cap triangle whose centroid is outside its own ring (`pointInRing`) |
| `landmarkFloat` / `landmarkBuried` | Landmark schwebt / im Gelände | landmark `bounds` (`landmarks.state()`) vs `groundUnder(id)` (`main.js:809`) | float: model foot > ground.min + `landmarkFloat` (0.5 m). buried: model top < ground.max + `landmarkBuried` (15 m), or foot < ground.min - 20 m |

`lampInRoad` stays with #1870 (not duplicated).

## Water exception (landmarks)

A wall foot legitimately stands below the river surface on a quay (Rathaus: `tests/test_poc_webgpu_zuerich.py:480-502`, foot under the Limmat surface, the carved bed between foot and surface). So when any sampled point of the model's footprint is in water (`waterLevelAt` non-null), the `foot < ground.min - 20` depth rule is skipped: a foot under the surface is not buried. The float rule and the `top < ground.max + 15` rule still apply (Rathaus: foot <= `ground.min` < surface, so it passes both).

## Assumptions

- **A1** [high] New kinds are self-contained functions and `KIND_LABELS` lines; the counters in `createFindings` and the panel (`zuerich-patrol.js:27`) iterate `KIND_LABELS`, so no panel code changes. Rejected: a generic framework. `zuerich-patrol-checks.js:15-27,406-412`.
- **A2** [high] `pierTilt` reads real emitted vertices (a `buffers.piers` list written next to the quads), not `pierColumns` input, so a mesh regression is caught and the check is not a tautology. Rejected: checking `pierColumns` only (upright by construction, `zuerich-bridges.js:318-331`).
- **A3** [med] `waterSliver` is defined as the issue says (centroid outside every water outline). Water caps are flat triangulations of one ring (`zuerich-surface.js:38-48`), so on healthy data none exists; the check guards a bad triangulation. The root cause of #1940's blue slivers may be another path (e.g. stream ribbons, `zuerich-ground.js:188`); that is #1940's fix, not this issue.
- **A4** [med] Landmark checks run once per loaded model from a patrol hook on `__poc.landmarks.state()` bounds and `groundUnder`, not per tile (models are page-level, `main.js:241,347`). Entry point: the model's centre.
- **A5** [med] Thresholds start as listed, and the implementer must run each check over the repo fixtures (`tests/fixtures/poc-zuerich/`) and record the counts in the PR; a threshold that flags a legitimate case on current main is raised, not the case excluded.
- **A6** [high] `waterOverRail` skips `raised` samples (a span over water is meant) and `hidden` ones; bridges (`kind: 'bridge'`) are not ground tracks.

## Consequences

- The patrol's bridge stage builds `bridgeBuffers` for the tile's pieces once per tile (a few ms), only to read `piers`.
- The panel shows five more counters.
- #1870 edits the same files (`zuerich-patrol-checks.js`, test file): do not dispatch #1870 and #1941 at the same time.

## Out of scope

The blue carriageway (#1577, colour, not geometry), `lampInRoad` (#1870).
