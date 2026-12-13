# Zürich PoC: sunken streets between retaining walls (#1989)

Issue: #1989. Builds on the tunnel portal cutting of #1940 (spec `2026-12-12-zuerich-tunnel-portal-look-design.md`).
Scope: `poc/webgpu-zuerich/` and `tests/` only.

## Intent

Where a street lies well below the houses beside it, the PoC draws it in a trench of soft earth mounds that reach up to the
facades, and the car can drive up them. At Tunnelstrasse (Enge) the car is at y 16.6 m and the houses beside it at
"Boden 23.7 m". In Zürich such a street lies in a cutting with **retaining walls**: a vertical wall at the edge of the
pavement, level ground on top at the height of the houses. This change draws that, for Tunnelstrasse and for every similar
place in the city, and stops the car from climbing the bank.

Non-goals: embankments (a street *above* the ground beside it), rail cuttings, footpaths and cycle paths, the wet-looking
patches on the road (#1983), the portal itself and the last 12 m before it (#1940), the Milchbuck floor (#1984).
Anti-goal: walls that stand in a carriageway, cut a side street off, or cut through a house.

## What is wrong, measured

Measured 2026-12-13 on `main` (d95536b0) in node over the committed tiles (`data/tiles/*.json` + `*.zth`, `heightAt` of
`zuerich-geom.js`).

- The terrain is the 4 m height grid. The road ribbon lies on it vertex by vertex (`zuerich-roads.js:27`, `liftRibbon`), so
  its edges climb the bank. A building's `base` is `heightAt` at its centre (`zuerich-building-plan.js:129`), so the houses
  stand on top of the mounds. A 7 m step between road and house is smeared over one to two 4 m cells: the mound.
- The car's ground is `floorAt ?? surfaceAt ?? heightAt` (`zuerich-tiled-world.js:168`): nothing stops it on the bank.
- Detection probe, per drivable road (classes motorway … living_street and their links, no `bridge`), every 2 m along the
  centre line, per side: `bank = (h(hw + 8) − f) − max(0, h(hw + 16) − h(hw + 8))`, `f` = height at the centre line.
  The second term takes out a plain hillside, whose ground keeps rising past the probe.
  - `bank >= 2`, runs >= 12 m: 1170 runs, 32.2 km of wall. Too many: most are ordinary hillside streets.
  - `bank >= 3`: **399 runs, 11.2 km**. `bank >= 4`: 155 runs, 4.2 km.
  - Tunnelstrasse at `bank >= 3` (all on the same side): ways 28675037 (44 m, up to 7.7 m, around x −786, z 631),
    1163566968 (34 m, 7.4 m), 24701204 (26 m, 7.6 m), 24150702 (26 m, 5.8 m), 4708285 (26 m, 4.7 m), 24150727 (16 m, 4.8 m).
  - Other places it finds: Rämistrasse (up to 9 m, x 393–420, z 302–347), Seilergraben (6 m), Sihlhölzlistrasse,
    Wasserwerkstrasse, Tobelhofstrasse, Seestrasse. These are known walled streets, so the rule looks right.

## Approaches

1. **Retaining walls baked per road side, the cutting cut exactly out of the terrain** (chosen). A tool bakes the cuttings
   from the committed tiles into `data/cuttings.json`, as #1940 does for portals. At runtime the terrain loses the corridor
   between the walls (the exact cut of #1940, `splitTriangle`), the grid points behind a wall are lifted to the top, a paved
   floor fills the corridor, a concrete wall stands on the line, and the car's ground and the roads read the floor.
   Same machinery as the portal cutting, so a portal's cutting and a street's look and behave alike.
2. **Finer height data** (2 m or 0.5 m swissALTI3D) in the tiles. Rejected: regenerates every tile on agent-jobs, and even
   2 m data still smears a 7 m step into a slope; there is still no wall and nothing stops the car.
3. **Wall mesh only**, terrain untouched (or the old centroid drop of `cutsTerrain`). Rejected: the bank still shows behind
   or in front of the wall, a centroid drop leaves a saw-tooth edge (the complaint of #1940), and there is no level ground
   on top.
4. **Runtime detection per loaded tile**. Rejected for the reason #1940 gives: a tile may sample a neighbour that is not
   loaded yet (20 m coarse heights), so the wall would differ between loads.

## Design

### Cutting data: `data/cuttings.json`

New pure module `js/zuerich-cuttings.js` (no three.js, no DOM). `buildCuttings({ roads, buildings, heightAt, tunnels,
portals })` returns the cuttings; tool `tools/cuttings.mjs` runs it over the committed tiles and writes
`{ format: 'CUT1', cuttings }`. Seconds, any machine. **No tiles are regenerated.** A node test rebuilds it and compares.

Constants (`CUTTING`):

| Constant | Value | Meaning |
|---|---|---|
| `sample` | 2 m | spacing along the centre line |
| `probe` | 8 m | the top is read this far past the carriageway edge |
| `far` | 16 m | slope check past the carriageway edge |
| `rise` | 3 m | `bank` from which a run starts |
| `keep` | 1.5 m | `bank` down to which a started run continues |
| `minLength` | 12 m | shorter runs are dropped |
| `kerb` | 1.5 m | wall line = `hw + kerb` from the centre line (the pavement) |
| `smooth` | 2 | floor and top are averaged over ±2 samples (±4 m) |
| `houseGap` | 0.5 m | no wall sample this close to a building footprint |
| `minWall` | 0.3 m | lower walls are not drawn |
| `coping` | 0.35 m | wall top over the top; top face 0.4 m deep (as `PORTAL.coping`) |
| `ring` | 0.4 m | thickness of the collision ring behind the wall |

Roads: drivable classes as in the probe; skip `bridge` roads, `area` roads, and every sample in a tunnel tube
(`tunnels.at(x, z)` non-null) or inside a hill portal `ring` (#1940 owns those).

Per road and side (`side` = +1 left of the drawing direction, −1 right):

- `f(s)` = `heightAt` at the centre, `t(s)` = `heightAt(hw + probe)`, both smoothed over ±`smooth` samples.
- `bank` as in the probe. Runs by hysteresis (`rise`, `keep`), at least `minLength`.
- A sample is **dropped** (wall gap, no corridor widening on that side) where
  - the wall point lies within `houseGap` of a building footprint, or inside one;
  - the segment from the wall point out to the probe point passes within `hwOther + kerb` of another drivable road's centre
    line (a side street, the other carriageway of a dual carriageway, a junction). No wall cuts a side street off, and its
    ramp keeps the original ground.
- A run is split at dropped samples; pieces shorter than `minLength` go.
- Each end of a piece gets one more sample whose top is `heightAt` at its wall point (at least `f`), so the wall falls to
  the ground instead of ending as a block.

One cutting per kept piece: `{ id, road, hw, side, pts: [[x, z, floor, top], ...] }`, `x, z` on the centre line, 2 decimals.
The wall point of a sample is the centre point offset by `side * (hw + kerb)` along the normal (mitred at bends as
`offsetPolyline` does).

Expected on the committed data: 300 to 450 cuttings, 8 to 13 km of wall; Tunnelstrasse way 28675037 has a cutting of at
least 30 m whose highest wall is 6 to 8.5 m.

### The cutting index

`createCuttingIndex(cuttings = [])` in `zuerich-cuttings.js`, a 32 m grid like the tunnel index. Lateral coordinate
`lat` of a point = signed distance from the nearest centre-line segment of a cutting, positive towards its wall.

- `shapesAt(x, z)` → `[{ ring, drops: () => true }]`: the **corridor** of each sample step, two triangles between the far
  carriageway edge (`lat = −hw`) and the wall line (`lat = hw + kerb`). Same shape type as #1940's tunnel shapes.
- `floorAt(x, z)` → the floor, interpolated along `s`, inside a corridor; else null.
- `liftAt(x, z, y)` → `max(y, top)` where `hw + kerb − 4 <= lat <= hw + probe` (from one grid cell inside the wall out to
  the probe), else `y`. The inner 4 m are grid points whose triangles straddle the wall line: lifting them makes the cut
  piece behind the wall flat at the top instead of sagging into the cutting.
- `groundAt(x, z)` → `floorAt`, else `max(heightAt, top)` in the bench band `hw + kerb < lat <= hw + probe`, else null.
- `wallsNear(x, z, r)` → rings `ring` thick behind each wall step whose wall is at least `minWall` high.
- `inTile(box)` → the cuttings with a sample step whose midpoint lies in the box, for the meshes.

Where two cuttings overlap (both sides of a trench, two carriageways) the shapes simply both drop; `floorAt` takes the
nearest centre line.

### Terrain

`terrainSurfaceSteps(terrain, box, cut)` with #1940's `cut = { shapesAt }` gains an optional `liftAt(x, z, y)`, applied to
every grid vertex height before the triangles are built. The tile mesh passes one combined `cut`: `shapesAt` = the tunnel
shapes followed by the cutting shapes, `liftAt` = the cutting index's. `heightAt` itself, the coarse tiles and the skirts'
depth stay as they are; neighbouring tiles lift the same points because the data is global.

### Meshes (new stage `cuttings`, after `tunnels`)

`js/zuerich-cutting-mesh.js`, `cuttingTileSteps(index, box, materials, cell, lib)`:

- `cutting-floor`: the corridor of each sample step at its floor, road surface material, no lift (the road ribbon at +0.06
  lies over it, as on #1940's apron). This is the pavement between the carriageway and the wall.
- `cutting-walls`: per sample step with a wall at least `minWall` high, a quad on the wall line from `floor − 0.3` to
  `top + coping`, facing the road, plus the coping's top face `0.4` m deep behind it. Material `tunnel/concrete`
  (`createPortalConcreteMaterial`, #1940). Casts and receives shadows.

### Ground and roads

- Car: `groundAt` = `tunnels.floorAt ?? tunnels.cuttingFloorAt ?? surfaceAt ?? cuttings.groundAt ?? heightAt`; `wallsNear`
  also returns the cutting rings. Bridges come before the cutting so a car on a deck over a cutting stays on the deck.
- Roads and lamps (roads stage): `(x, z) => tunnels.cuttingFloorAt(x, z) ?? cuttings.groundAt(x, z) ?? heightAt(x, z)`.
  The ribbon lies level across, so its edges no longer climb the bank.
- `createTiledWorld({ ..., cuttings })`; `main.js` loads `data/cuttings.json` with `loadOptionalJson`. Without it every
  index answer is empty/null and the page behaves as before.

### Calls left to the builder

The wall/coping vertex layout, the grid cell size, how a sample's `s` is interpolated, and the exact `__poc` hook used by the
browser test are the builder's.

## Consequences

- About 11 km of new wall over the city, at about 16 vertices per 2 m step: roughly 90k vertices in total, spread over the
  tiles.
- Grid points behind a wall are lifted. Things placed on `heightAt` there (trees, park trees, building plinths) keep their
  old height: a tree on the bench can sit up to a few metres into the ground. Buildings are unaffected in practice (their
  base is at the top already).
- The terrain over a cutting gets more triangles (the corridor splits the 4 m cells), so a tile's terrain stage does more
  step work. The step-work budget (`zuerich-step-work.js`) still bounds it per frame.
- Hillside streets with a bank under 3 m keep their soft bank. #1877's cells clear only where they fall inside a cutting.
- The patrol and the map are unchanged.

## Tests

- `tests/poc-zuerich-cuttings.test.mjs` (synthetic terrain): a straight road in a 7 m trench with flat ground on top gets
  a cutting on each side; a plain 1:4 hillside road gets none; a 2.5 m bank starts no run, a run that dips to 2 m continues;
  a run of 10 m is dropped; a side road splits the wall with a gap; a building at the kerb drops its samples; the end
  samples fall to the ground; `floorAt`, `liftAt`, `groundAt`, `wallsNear`, `shapesAt` as specified.
- `tests/poc-zuerich-cuttings-data.test.mjs`: `data/cuttings.json` equals a rebuild; counts and lengths in the expected
  ranges; the Tunnelstrasse cutting as above.
- `tests/poc-zuerich-terrain.test.mjs`: with a `liftAt` the lifted vertices are at the top; no triangle centroid lies in a
  cutting corridor.
- `tests/poc-zuerich-cutting-mesh.test.mjs`, `tests/poc-zuerich-tile-mesh.test.mjs`: the meshes and the new stage order.
- `tests/test_poc_webgpu_zuerich.py`: at the Tunnelstrasse cutting the car's ground 1 m inside the wall is the floor, 3 m
  behind the wall it is at least the floor + 4 m, and the tile has a `cutting-walls` mesh.
