# Kapfstrasse underpass: no step where the back ramp ends (#147) — design

## Problem, measured

Headless on `main` (4ae1fb9), world `data/world_hochrhein.json`, 2026-12-06:

- The Kapfstrasse rail crossing (OSM road w165734589, crossing at about (-4031, 548), arc length t ≈ 659 of 680) is a TLM deck
  (`tlm: true`), deck top 25.78 m, cut **1.32 m** deep, clearance 4.6 m, not capped, no arms. The issue's 3–4 m estimate came
  from the pre-#1196 uncut mesh. Real swissTLM3D heights made the cut much shallower.
- Behind the deck (towards Kapfweg) the road climbs about 8.5 %. The cut's back ramp climbs at `UNDERPASS.grade` (8 %), so it
  never catches the ground and stops on its **budget** (`flat + maxDepth / grade`, `world.js:329`) at t ≈ 576, (-4004.4, 611.2),
  83 m from the crossing. It is still **1.25 m** below the uncut ground there.
- Terrain along the centre line, t 575 → 576: 28.09 → 26.62, a **1.47 m drop in 1 m**. The road ribbon bridges it as a
  ~0.7 m/m kink (roadSurf 28.55 → 27.93 → 27.20). Nowhere else along the last 200 m does the terrain change more than 0.43 m/m.

## Cause

Side-road **arms** that end on their budget already get a run-out (review of #156): `cutNetwork` gives them
`out = { d, len: d / UNDERPASS.runout }` (`world.js:425-431`), and `cutFloorAt` raises the floor from the ramp end to the
ground over `len` (`world.js:450-452`). `armSpan`/`cutBounds` include it. The **main cut** never gets `out`: `makeCut`
(`game.js:899`) sets `reach`, `stop` and (TLM) `tail` only, and `tail` applies to `'ground'` stops only. So a main cut
side that runs out of budget ends on a vertical face.

## Design

Give the main cut the same run-out as the arms.

1. `world.js`: extract the run-out computation into an exported pure helper
   `budgetRunOut(c, reach, groundAt, u = UNDERPASS)`. `reach` is `armReach`'s result, `groundAt(s)` the ground at signed arc
   length `s` from the anchor. Per side: `null` unless `why === 'budget'` and the ground lies above the floor there, else
   `{ d, len: d / u.runout }`.
2. `cutNetwork` uses the helper for `arm.out` (behaviour unchanged).
3. `makeCut` sets `c.out = budgetRunOut(c, r, groundAt)` next to `reach`/`stop`, with its own `groundAt` (uncut mesh along
   the cut road).

Nothing else changes: `cutFloorAt`, `armSpan`, `cutBounds` and the trough walls already handle `out` for any entry of `ARMS`,
and the main cut is in `ARMS` (`game.js:1006`).

### Rejected

- **Deck heights** (issue candidate 1): the deck is TLM-measured since #1196/#1202 and clears the floor by 4.6 m. There is no
  wrong deck height to fix.
- **Steeper back ramp** (issue candidate 2): solve for the grade that meets the ground within the budget. It smooths the drive
  more (one ~10 % ramp over 80 m), but changes the floor and the wall heights along the whole back ramp, and adds a second
  mechanism next to the run-out that arms already use. Kept as a follow-up if the run-out still drives badly.
- **Order relative to #120:** #120 is closed (`ai:done`). The Kapfstrasse cut has no arms and is not capped. Nothing to order.

## Expected result

At Kapfstrasse the floor rises from 26.62 m at t 576 to the ground at about t 571 (`len` = 1.25 / 0.25 = 5 m). The steepest
metre becomes about 0.47 m (the ground itself climbs about 0.2 m/m there, plus 0.25 m/m run-out) instead of 1.47 m.

## Acceptance criteria

- `budgetRunOut` unit tests pass. The existing `cutNetwork` run-out test still passes unchanged.
- Along Kapfstrasse (w165734589), t 560–620, no 1 m step in `terrainAt` exceeds 0.6 m (today 1.47 m at t 576).
- The cut still reaches the old ramp end (cut depth > 1 m somewhere in t 576–620) and ends on the ground before t 560.
- The full `node --test tests/*.test.mjs` suite and `tests/test_underpass.py` pass. `KAPF_KEEP` walls still stand.
