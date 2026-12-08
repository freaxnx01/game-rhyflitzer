# Fridolinsbrücke ramp pieces follow the junction road across their width (#1332)

## Intent

At the Swiss end of the Fridolinsbrücke the abutment ("approach") pieces 632437676, 175815145 and 1382560048
stand flat across their whole width at the deck line (h1 = 14.65 m, surface 14.95 m), while the
Schaffhauserstrasse ribbons beside them fall across that width to about 14.18 m. The car drives on
`max(terrain, road, fill)`, so where a ramp edge meets the road there is a step: **0.52 m** at game
(-1209, 540). The player reported the T-junction as "irgendwie uneben".

Goal: a ramp piece that sits beside a road meets that road flush at its edge.

## Goals

- Every approach piece gets a **cross-slope** derived from the road ribbons just outside each of its edges.
- The drawn deck (`heroStone` `hs`) and the drive surface (`surfaceGroundH` fill) read the same tilted
  surface, so what is drawn is what is driven.
- The edge step at (-1209, 540) drops from 0.52 m to ≤ 0.15 m; the edge at (-1203.5, 527.5) stays ≤ 0.15 m
  (it is 0 today, and the dropped #1288 tip-tilt attempt made it 0.083).
- The junction grid in `test_the_junction_has_no_ridges` passes its 0.06 m bound **without** the deck-edge skip.

## Non-goals

- No change to the stone chain's main deck line, the bank tops (H), or `seatApproachEnds`.
- No change to generic / TLM / rail decks.
- No re-shaping of the road ribbons (that was #1288).

## Anti-goals

- A ramp edge that drops toward a **buried** road (a neighbour approach's own ribbon) — that would open a step
  between two ramp pieces.
- A ramp edge that drops metres toward a road at another level (under the bridge, below the bank edge) —
  the bank-edge parapet at (-1218.1, 531.3) must keep its wall.

## Approaches

1. **Per-station cross-slope from the roads beside (chosen).** After the ribbons exist, sample `roadSurfH`
   0.5 m outside each edge every 1 m along the piece; each edge drops to that road where it is lower (within a
   cap), and the surface is a plane between the two edges. Generic, works for any piece on a road, matches the
   issue's own fix idea.
2. **Tilt only the open ramp tip (`approachTilt`).** Tried in #1288 and dropped: (-1209, 540) bit-identical,
   (-1203.5, 527.5) worse (0 → 0.083 m), because the step is on the jointed pieces, not the tip.
3. **Lower the road ribbons up to the ramp.** Moves the problem into the road network (#1288 territory), and
   the roads are measured; the ramp is the made-up shape.

## Design

### Data (`world.js`, pure, unit-tested)

- `APPROACH_TILT = { step: 1, beside: 0.5, maxDrop: 1.0 }`
- `edgeDrop(flat, road)` → `0` when `road` is `-Infinity`, higher than `flat`, or more than `maxDrop` below it;
  else `road - flat` (≤ 0).
- `crossOffsetAt(b, t, side)` → `0` without `b.cross`; else linear interpolation of `b.cross.l` / `b.cross.r`
  (one value per station, `step` apart) at `t`, then across: `l + (r - l) * (clamp(side, -hw, hw) / hw + 1) / 2`.
  The `l` side is `side = -hw`, matching `surfH`'s convention (`side = ((x-ax)*-dz + (z-az)*dx)/L`).
- `approachSurfaceAt(b, t, side)` = `bridgeSurfaceAt(b, t) + crossOffsetAt(b, t, side)`.

### Build (`game.js`)

- `sideOnPolyline(pts, i, x, z)`: signed lateral offset against segment `i` (from `nearestOnPolyline().i`).
- `tiltApproaches()` runs right after `seatApproachEnds(roadTopH)` (line ~2489, ribbons exist, hero deck not yet
  drawn). For each `b.approach`: for stations `t = 0, step, …, len`, take the point and unit normal, sample
  `roadSurfH` at `±(hw + beside)`; a sample point that `onBridge` places on another approach piece counts as
  "no road" (`-Infinity`) — a buried ribbon. Store `b.cross = { step, l, r }` only if any value is non-zero.
- `surfaceGroundH`: the fill for an approach becomes `approachSurfaceAt(ob.b, ob.t, side)`; `onBridge` adds
  `side` to its approach hit (`sideOnPolyline(b.r.pts, n.i, x, z)`).
- `heroStone`: `hs(x, z)` uses `approachSurfaceAt` for approach pieces; deck strip, underside, parapets and
  skirts follow automatically. `parapetBlocksRoad` then drops the wall where the lowered edge meets the road,
  and keeps it where there is no road (bank edge).

### Tests

- Unit (`tests/approachtilt.test.mjs`): `edgeDrop` cases, `crossOffsetAt` interpolation along and across,
  `approachSurfaceAt` without `cross` equals `bridgeSurfaceAt`.
- Playwright (`tests/test_fridolinsbruecke.py`): tighten the across-edge bound 0.57 → 0.15; drop the deck-edge
  skip in `_steps`; existing parapet, drive-through and dip tests keep passing.

## Left to the builder

- Exact station sampling near the piece ends (clamp the last station to `len`).
- Whether a 1 m station step leaves any residual step > 0.06 at piece joints; halve it if so.
