# Patrol: road-edge check from the ground grid, clickable findings (#2504)

Game: hochrhein. A test tool, not a player feature: fits the freeze until the school visit (visible defects).

## Why

The patrol (#1698) drives the whole map but only checks 7 kinds. The debug ground grid (#2422, `groundgap.js`) shows
floating road edges, but only within 40 m of the car. And a patrol finding is plain text: to look at it, the tester
has to read off x/z and get there by hand. Together: the patrol finds edge defects everywhere, and one click puts the
car at any finding with the debug panel and the ground grid on, ready for a screenshot.

## Goals

1. New patrol kind `edge`: the road edges around the car, measured with `groundgap.js`'s own `edgeGaps` and the
   ground grid's own height functions (`GGRID_H`, incl. the deck handling of #2486). A road edge floating more than
   `GAP_WARN` (0.3 m) over the ground, or the ground standing more than 0.3 m over the edge, is a finding. One finding
   per `PATROL_CELL` (24 m) cell, valued by the worst edge in it.
2. Clickable findings: a click on a row of the patrol panel ends the patrol, puts the car on the nearest road to the
   finding (the J-jump path `nearestJumpable` + `placeOnRoad`), and switches the debug panel and the ground grid on.

## Non-goals

- Porting more Zürich PoC kinds (bridge step, lamp on road, pier tilt, landmarks, roofs, water slivers): later issue.
- A pause/resume for the patrol: a click ends it; findings stay, a new run is `?patrol=1` again.
- Changing the ground grid itself or its thresholds.

## Approaches

- **A (chosen): measure a small square around the car every 8 m driven.** `edgeGaps(P.x, P.z, 12, 0.5, GGRID_H)`
  inside the patrol's `scanAround`. Same function and heights as the ground grid, so what the patrol reports is what
  the grid then shows red/blue. ~2,300 samples per scan, about every second of driving.
- B: precompute edge samples along every road ribbon at start. Covers roads the car does not drive on, but costs
  seconds at start (like `patrolSurfaces`) and duplicates `edgeGaps`' walk. Rejected.
- C: reuse the ground grid's 40 m scan (`GGRID.edges`). Ties the check to the debug panel being on. Rejected.

## Decisions (my calls)

- Threshold symmetric at `GAP_WARN` (0.3 m), not `GAP_OK` (0.1 m) for blue: a road on a slope has the uphill ground
  a little over its edge by design; 0.1 m would flood the list. [med]
- Ends the patrol on click (`stopPatrol('off')`) instead of pausing. [high]
- Rows become `<button>`s (keyboard reachable), blurred after the click (the i18n Enter re-trigger lesson). [high]
- `edge` goes into `PATROL_KINDS` before `fall`: the world checks first, then the car's own events. [high]
- No scan below ground (`WV.levels.isSurface()` false), as the ground grid. [high]

## Done when

- `node --test tests/patrolchecks.test.mjs` covers the edge findings (float, buried, within limits, one per cell).
- `tests/test_patrol_mode.py`: clicking a seeded finding ends the patrol, moves the car near it, debug and ground
  grid on; a driven patrol's counts carry `edge`.
