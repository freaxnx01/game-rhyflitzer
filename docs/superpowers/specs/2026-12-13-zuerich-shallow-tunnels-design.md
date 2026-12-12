# Zürich PoC: Milchbuck junction and shallow tunnels under the street (#1984)

Issue: #1984 (found while enriching #1940). Scope: `poc/webgpu-zuerich/` and `tests/`. No tiles and no `tunnels.json` are
regenerated; the pipeline stays as it is. **Builds on #1940** (portal data, `shapesAt`, `tools/portals.mjs`): dispatch this
only after #1940 is merged.

## What is wrong, measured

Measured 2026-12-13 on `main` (dd1eda78), in node, from the committed `data/tunnels.json` and `data/tiles/*.zth`
(`heightAt` of `zuerich-geom.js`, the same lookups the car and the terrain cut use).

### The TLM heights are right

The "mouths with a floor 5.4 m under the street" are two different things, and neither is a height error:

1. **Milchbuck: three false portals at an underground junction.** The ramp tubes 59 (Einfahrt) and 60 (Ausfahrt) and the main
   tube 61 all end at about (-380, -1547): floors 33.04, 33.13 and 33.18, so the floor is continuous. Each end lies 2.3 to 2.5 m
   from another tube's axis, inside its 7 to 10 m wide footprint. The pipeline joins two pieces only when they meet within
   `JOIN = 0.5` m (`pipeline/tunnels_tlm.py:27`, `:213`), so all three ends carry `portals: true`. In reality the ramps merge
   into the main tube under the street; the portals of 59 and 60 are at the Wasserwerkstrasse. The street over the junction
   is 38.65, i.e. the floor plus 5.5 m: a cut-and-cover box under the street.
2. **Tube 56 end 1 (Sihlquai, (-377.7, -870.2)) is an underground dead end.** Floor 9.73, ground 15.18 (+5.45), flat for
   8 m beyond the end. No other tube lies within 60 m. TLM stops there inside a structure it does not map.

What is wrong is our model: a road tube is 5.5 m high (`CEILING.road`, `zuerich-tunnels.js:6`) and the ground over it is
cut away where it lies less than `COVER = 1.5` m over that ceiling (`zuerich-tunnels.js:7`, `:259`). Every road tube under a
street, with 5 to 7 m from floor to ground, is opened along its whole length:

| Tube | Stretch where the ground is cut although it lies 4.5 m or more over the floor |
|---|---|
| 59 Milchbuck Einfahrt | s = 24 to 104 m (cover over the 5.5 m ceiling 0.1 to 1.5 m) |
| 60 Milchbuck Ausfahrt | s = 0 to 96 m (cover 0.02 to 1.4 m) |
| 61 Milchbuck | s = 0 to 4 m |
| 56 "4m Strasse" (Sihlpost) | s = 52 to 220 m and beyond, under Postterrasse and Kasernenstrasse |

### What a driver notices

- **Inside the Milchbuck nothing at the floor**: 59 to 61 and 60 to 61 have no step and no hole (floors within 0.14 m).
  But each false portal gets a head wall with its arch (`zuerich-tunnel-mesh.js:79`, `:148`; after #1940 one `open` portal
  wall per group at `d = 0`), standing across the merged carriageway. Its top is `max(terrain, ceiling) + 0.5`
  (`zuerich-tunnel-mesh.js:152`), so it also sticks 0.5 m out of the street above.
- **On the street over these tubes**: a 7 m wide slot is drawn down to the tube's ceiling (0 to 1.5 m deep). The car's ground
  there is still the uncut height field, because the tube's window ends at `floor + 5.5` (`floorAt`, `zuerich-tunnels.js:228`).
  So the car **hovers over a drawn slot**. Where the ground dips below `floor + 5.5` it drops into the tube instead, and the
  tube's invisible collision walls (same window, `wallsNear`) stand in the street.
- **At tube 56 end 1** the car drives out of the mouth into solid ground: past the 3 m `MOUTH` the ground is the street 5.45 m
  above (`groundAt`, `zuerich-tiled-world.js:168`). There is no wall: end walls exist only for `edge` ends
  (`zuerich-tunnels.js:172`).

## Approaches

1. **Fix the data**: re-run `pipeline/tunnels_tlm.py` with a wider join rule and a terrain test. Rejected: needs the
   swissTLM3D download and a re-tile; #1940 deliberately bakes on the committed data instead.
2. **Raise our floors or add ramps** (the issue's two suggestions). Rejected: the floors are right and continuous; a ramp would
   lift the car into a box that is not there.
3. **Model shallow tubes (chosen)**: joins are recognised at runtime from the geometry, a road tube under a street keeps the
   street over it with a lower ceiling, and a covered dead end is closed. Small, local to the tunnel code, no new data source.

## Design

### 1. Junction ends are joins, not portals

New pure function `withJoins(tunnels)` in `zuerich-tunnels.js`. For each **road** end with `portals[end] === true`: the probe
point lies `hw + 1` m beyond the end, along the end's outward direction (away from the neighbouring vertex). If the probe lies
inside another road tube's footprint (distance to its axis at most that tube's `w / 2`), the end becomes `false` (a join).
The input is not mutated; a tunnel is copied only when one of its ends changes.

Twin portals (Ulmberg 64/66, Entlisberg 57/58, Wasserwerkstrasse 68/69) are not joins: both tubes end there, so the probe
leaves both footprints. On the committed data exactly three ends change: **59/1, 60/0, 61/0**.

`createTunnelIndex` applies it first and exposes the joined list as `tunnels`; the mesh stage already reads
`view.tunnels.tunnels` (`zuerich-tile-mesh.js:66`), and `tools/portals.mjs` (#1940) builds from `withJoins(tunnels)`.

### 2. Shallow road tubes keep the ground over them

Constants in `zuerich-tunnels.js`:

| Constant | Value | Meaning |
|---|---|---|
| `MIN_CLEAR` | 4.0 m | lowest clear height a road tube is drawn with |
| `SLAB` | 0.5 m | roof slab between a lowered ceiling and the ground |
| `KEEP.road` | `MIN_CLEAR + SLAB` = 4.5 m | ground at least this far over a road tube's floor stays |
| `KEEP.rail` | `CEILING.rail + COVER` = 8.5 m | unchanged rule for rail |

- **Terrain cut**: a tube segment's footprint drops ground only where `y < floor + KEEP[kind]` (was
  `floor + ceiling + COVER`). The hill-portal ring of #1940 still always drops.
- **Ceiling**: the clear height at a point is `ceilingAt(tube, floor, ground)` =
  `ground >= floor + KEEP.road ? clamp(ground - floor - SLAB, MIN_CLEAR, tube.ceiling) : tube.ceiling` for road tubes,
  `tube.ceiling` for rail. The tube mesh samples it every 4 m (the terrain step) or less, using the `heightAt` it already gets,
  for the ceiling ribbon, the side wall tops and the light strips. Head walls and closing walls keep `tube.ceiling`.
- **Collision window**: `floorAt` and `wallsNear` count a road tube for `floor - BELOW <= y <= floor + KEEP.road` (was
  `floor + CEILING.road`). Ground that stays is never inside the window, ground that is cut is: the car drops only where the
  hole is drawn.

### 3. A covered dead end is closed

In #1940's portal classes (`js/zuerich-portals.js`), a **road** group is `buried` when every sample at `d = 0` is at
`floor + KEEP.road` or higher (was `crown + PORTAL.buried`). Rail is unchanged.

A `buried` end of a road tube gets the `edge` treatment: a collision `endWall` (`zuerich-tunnels.js:144`) and the drawn closing
wall. On the committed data that is 56/1 (+5.45 m) and the two Ulmberg ramp ends 65/0 and 67/1 (+7.9, +8.9 m), which end beside
their main tube (6.7 to 8.7 m from its axis) and merge into it sideways, so the closing wall stands across the ramp's own end
only. `data/portals.json` is rebuilt with `tools/portals.mjs`.

## Out of scope

- The open-air stretch of a tube (61 at s = 20 to 44, ground 1.1 m over the floor): its shell still stands in the open, as #1940
  leaves it for `open` portals.
- What TLM leaves out beyond 56/1.
- The pipeline's own join rule (`JOIN = 0.5` m) and the Hochrhein game.

## Tests

- `tests/poc-zuerich-tunnels.test.mjs`: `withJoins` on synthetic Y, twin and lone tubes; `ceilingAt`; the new window of
  `floorAt` and `wallsNear`; a covered `buried` end has an end wall.
- `tests/poc-zuerich-tunnel-mesh.test.mjs`: a tube under flat ground at floor + 5 m gets its ceiling at floor + 4.5 m and no
  vertex of the shell above the ground.
- `tests/poc-zuerich-portals.test.mjs`, `tests/poc-zuerich-portals-data.test.mjs` (#1940): the new `buried` rule; the class
  counts and `portals.json` after the rebuild.
- New `tests/poc-zuerich-shallow-tunnels.test.mjs`, on the committed data: the three Milchbuck ends are joins and nothing else
  changes; along 59 s = 24 to 96, 60 s = 4 to 96 and 56 s = 52 to 116 the ground stays (`shapesAt` drops nothing at the
  ground's height); a car on the street over those stretches keeps the street as its ground; the car driving 59 into 61 stays
  within 0.3 m of the floor; a car driving into 56/1 stops at the end wall.
