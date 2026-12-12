# Zürich PoC: tunnel portal look (#1940)

Issue: #1940. Follows the tunnels of #1590 (PR#1925, PR#1932, PR#1934). Scope: `poc/webgpu-zuerich/` only.

## What is wrong, measured

Measured 2026-12-12 on `main` (026844a0), GPU browser with `?webgl=1`, and in node from the committed tiles (`data/tiles/*.zth`).

1. **"White block on three legs"** has four causes.
   - The Ulmbergtunnel is two TLM lines 5.66 m apart, each 7 m wide. Every end gets its own head wall
     (`zuerich-tunnel-mesh.js:148`, `:178`), 11 m wide. A pier of each wall stands in the other tube's opening.
   - The side walls are built per tube (`zuerich-tunnel-mesh.js:104`). The inner ones stand in the other carriageway.
     The collision walls already leave these out (`zuerich-tunnels.js:159`, `:213`).
   - The wall stands at the TLM mouth, where the hill has not risen yet: terrain over the floor is 1.3 m at the mouth,
     7.1 m at 4 m and 10.6 m at 12 m inside. Its top is `max(terrain, ceiling) + 0.5` (`zuerich-tunnel-mesh.js:152`), so it
     stands 4.7 m free in front of the slope, and the ceiling behind it shows from above for about 4 m.
   - The concrete is `0x9b9a94` with metalness 0.35 (`zuerich-tunnel-mesh.js:26`, `zuerich-materials.js:397`). In the sun it
     reads white. The shell casts no shadow (`zuerich-tunnel-mesh.js:254`), so the sun lights the inside of the tube.
2. **"Brown patch sliced into the slope, jagged grey cut slopes"** has three causes.
   - The brown patch is the two Tunnelstrasse ribbons (tile `6_6`, ids 24043178 and 24150702, 9 m wide each). OSM ends them
     2 to 3 m inside the TLM mouth, and a ribbon lies on the terrain (`zuerich-roads.js:27`), so their ends climb the hill face
     by up to 5 m (`zp` 20.06 to 24.94, tunnel floor 19.6).
   - The terrain hole is made by dropping whole 4 m triangles by their centroid (`zuerich-terrain.js:77`, `:86`). Its edge
     is a saw-tooth.
   - The long grey saw-tooth strip left of the portal is tube 55 (a "2m Weg", 3 m wide). It runs 39 m in the open under
     the rail embankment before the hill covers it. Its 5.5 m high box stands 2 to 3.5 m out of the ground, in a jagged slot.
3. **"Blue slivers on dry ground" are not water.** `__poc.waterAt` is null over the whole foreground, no stream of
   `global.json` lies within 60 m, the nearest water ring (Sihl) is 60 m away and behind the camera. The slivers lie between
   the two tracks of the rail bridge over Tunnelstrasse (tile `6_6`, tracks of kind `bridge`, 25.1 to 25.4 m, the road below
   at 19.6 m). The tracks are 5.3 m apart there and a bed reaches 2.4 m from its centre line (`zuerich-rail.js:18`). Most
   likely the shadowed road shows through the gap between the two decks. This was not confirmed by picking the mesh.
   **Out of scope here**: it is the rail deck (#1553), not the tunnel. It needs its own issue.

The other road portals, by the rules below: 5 hill portals (Ulmberg west and east, Uetliberg twice, Milchbuck exit),
2 mouths buried inside the hill (the Ulmberg ramp pieces 65 and 67), 13 in the open (galleries, underpasses, and the
Milchbuck mouths whose floor lies 5.4 m under the surface road). 28 rail portal groups.

## Design

### Portal data: `data/portals.json`

A portal is a group of tunnel ends, not one end. The frame of a portal: `origin` (mean of the mouths), `out` (mean unit
direction out of the hill), depth `d` along `-out` (positive into the hill), `lat` across.

A new pure module `js/zuerich-portals.js` builds the portals from the tunnels and a `heightAt`. A new tool
`tools/portals.mjs` runs it over the committed tiles and writes `data/portals.json` (format `PRT1`). It runs in
seconds on any machine. **No tiles are regenerated and nothing runs on agent-jobs.** A node test rebuilds the file from
the committed tiles and compares, so a re-tile that forgets it turns red.

Baked data, not a lookup at runtime: at runtime a tile may sample a neighbour that is not loaded yet (20 m coarse heights),
and the wall would then differ between loads.

Rules (constants in `PORTAL`):

| Constant | Value | Meaning |
|---|---|---|
| `pier` | 1.2 m | head wall beside the outermost opening |
| `join` | 1.0 m | openings closer than this are one opening |
| `groupReach` | `hwA + hwB + 2 * pier` | two mouths of one kind this close, directions with dot >= 0.8, are one portal |
| `faceCover` | 1.5 m (= `COVER`) | terrain over the crown from which the hill covers the tube |
| `faceHold` | 4 m | the cover has to hold this far behind the face |
| `faceReach` | 16 m | a face further in than this: the tube stands in the open |
| `buried` | 1.0 m | terrain this far over the crown at the mouth: no portal at all |
| `toeReach` | 12 m | how far in front of the mouth the cutting may start |
| `toeStep` | 0.3 m | terrain this close to the floor counts as level |
| `flare` | 0.5 m per m | the wing walls open by this |
| `coping` | 0.35 m | wall top over the terrain; the top face is 0.4 m deep |
| `archRise` | `clamp(0.06 * width, 0.6, 1.4)` | rise of the flat arch |

- `floor` = lowest mouth floor, `crown` = highest mouth floor + `CEILING[kind]`.
- Openings: the intervals `[lat - hw, lat + hw]` of the ends, merged where they overlap or lie closer than `join`.
- Samples across: every 2 m or less from the first opening's left edge to the last one's right edge.
- Class of a **road** portal:
  - `buried`: every sample at `d = 0` is at `crown + buried` or higher.
  - `hill`: the first `d` in 0, 0.5 .. `faceReach` (and at most the shortest tube minus 1 m) where every sample is at
    `crown + faceCover` or higher, and stays so for `faceHold`. That `d` is `face`.
  - `open`: everything else. A **rail** portal is always `open`.
- `front` of a hill portal: walk out from `d = 0` in 0.5 m steps to `-toeReach`; the first `d` where every sample is at
  most `toeStep` over the highest mouth floor, minus 1 m. None found: `-toeReach`.
- `ring` of a hill portal, the cutting, convex, 4 corners: `(face, L0 - pier)`, `(face, L1 + pier)`,
  `(front, L1 + pier + flare * (face - front))`, `(front, L0 - pier - flare * (face - front))`.
- Baked heights, 2 decimals: `top` (the head wall's top line at `face`: `[lat, terrain + coping]` every 1 m or less over
  the wall's width), `wings` (two lists of `[x, z, floor, terrain + coping]` every 1 m or less along the slanted sides),
  `sill` (`[x, z, terrain]` along the front edge). An `open` portal bakes one number: `top = max(terrain(origin), crown) + 0.5`.
- Every end carries `{ tunnel, end, lat, floor, s }`. `s` is the arc length from that end at which the face crosses its axis.

Expected on the committed data (probe, same rules): Ulmberg west = ends 64/0 + 66/1, one opening 12.7 m wide, face 5.5,
front -3, wall top 1.7 to 3.4 m over the crown. Ulmberg east = ends 64/1 + 65/1 + 66/0 + 67/0, one opening 23.1 m wide,
face 5.5, front -12. Counts: road hill 5, buried 2, open 13; rail open 28.

### Hill portal: what is drawn

Seen from the road: a concrete head wall let into the slope, its top following the ground with a coping, one dark flat-arch
opening as wide as the carriageways, and two wing walls that fall with the ground towards the road.

- **Head wall** at `d = face`, from `L0 - pier` to `L1 + pier`, from `floor - 0.3` up to the `top` line. Built in columns
  of 1 m or less. A column in an opening runs from the arch line up to `top`; the arch line is
  `crown - archRise * t^2`, `t` from -1 to 1 across that opening. A coping top face 0.4 m deep lies behind the top line.
- **Wing walls** on the two slanted sides of the ring, from `floor - 0.3` up to the baked top, with the same coping.
- **Sill** on the front edge: a riser between the floor and the terrain where they differ by more than 0.05 m.
- **Apron**: the floor of the cutting, the ring as lanes. A point belongs to the end whose `lat` is nearest and lies at that
  end's floor. Risers join lanes whose floors differ by more than 0.05 m. Road surface material, no lift; the tube's own
  floor ribbon (lift 0.02) and the road ribbons (0.06) lie over it.
- **Shell** (ceiling, side walls, light strips) starts at the face (`s` of the end), not at the mouth. Between mouth and
  face the road is in the open cutting.
- **No inner walls in a twin**: a side wall piece (4 m chunks) whose middle lies in the footprint of another tube of the
  same name is left out, the rule the collision walls use.
- A `buried` end gets no wall. An `open` portal gets one wall per group at `d = 0`, with the merged openings, `TUBE.portal.side`
  beside them, up to the baked `top`; a rail portal gets one void plane per opening. Nothing else changes for them.

### Materials

- `tunnel/concrete` (head walls, wings, sills, closing walls): new `createPortalConcreteMaterial()` in
  `zuerich-materials.js`. Base `0x7d7b74`, roughness 0.9, **metalness 0**. Colour = base * weather
  (`mix(0.82, 1.06, noise2D(xz * 0.6 + y * 0.3))`) * streaks (`mix(0.86, 1.0, noise2D(vec2((x + z) * 1.7, y * 0.12)))`).
  The bridges keep `createStructureMaterial`.
- `tunnel/lining` (ceiling and side walls), double-sided: base `0x55534e`, roughness 0.95, metalness 0, times
  `mix(0.6, 0.1, smoothstep(0, 20, depth))`. `depth` is a vertex attribute: metres along the tube from the nearest end that
  is open to daylight (a hill face or an open mouth); 99 where the tube has none.
- The shell mesh casts shadows, so the floor inside lies in shadow. The floor keeps the road surface material.
- Light strips and the rail void stay as they are.

### Terrain: exact cut

New pure module `js/zuerich-clip.js`: `splitTriangle(triangle, ring)` returns `{ inside, outside }`, lists of triangles.
`ring` is convex. The triangle is cut by each edge of the ring in turn; the part outside an edge is kept as a fan, the rest
goes on. Heights are interpolated on the triangle's own edges, so the surface does not move. An intersection is computed
from the edge's endpoints in lexicographic order, so two triangles sharing an edge get the bit-identical point. Pieces
under 1e-6 m2 are dropped.

`terrainSurfaceSteps` takes `cut = { shapesAt(x, z) }` instead of a predicate. A shape is `{ ring, drops(x, z, y) }`.
A triangle with no shape at its centroid's cell is written as before. Otherwise it is split by every shape; an inside
piece is dropped when `drops` says so at its centroid. New vertices are appended after the grid's, so `withSkirts`
(`zuerich-terrain.js:118`) and `heightAt` are untouched.

The tunnel index supplies the shapes from a 32 m grid (padded by 4 m, the triangle size):

- every hill portal's `ring`, which always drops;
- every tube segment's footprint as two triangles between the mitred offsets (`offsetPolyline`, the lines the side walls
  stand on), dropping where `y < floor + ceiling + COVER` as today;
- at an `open` end the footprint runs `MOUTH` m out of the mouth, replacing today's round cap.

`cutsTerrain` goes away.

### Ground in the cutting

`cuttingFloorAt(x, z)` on the tunnel index: the lane floor inside a hill portal's ring, else null.

- Car: `groundAt` becomes `floorAt ?? cuttingFloorAt ?? surfaceAt ?? heightAt` (`zuerich-tiled-world.js:168`).
- Roads and their lamps: the roads stage gets `(x, z) => cuttingFloorAt(x, z) ?? heightAt(x, z)` (`zuerich-tile-mesh.js`).
  The Tunnelstrasse ends then lie on the floor instead of climbing the face.
- Collision: the two wing walls of a hill portal are added to the wall grid as rings 0.4 m thick.

`createTunnelIndex(tunnels, portals = [])`. Without portals every end is `open`, so the whole-slice page behaves as before.

## Out of scope

- The blue slivers on the rail bridge (item 3 of the issue): own issue.
- The Milchbuck mouths and tube 56 end 1, whose TLM floor lies 5.4 m under the surface road: a data problem.
- Rail portals beyond the merged wall and the new concrete.
- The different floor heights of twin tubes (Ulmberg east: 16.57 and 17.64 m side by side).
- The 5.5 m ceiling of a 3 m footpath tube.

## Tests

- `tests/poc-zuerich-portals.test.mjs`: grouping, openings, the three classes, face, front, ring, on synthetic hills.
- `tests/poc-zuerich-portals-data.test.mjs`: `data/portals.json` equals a rebuild from the committed tiles; the Ulmberg
  numbers above; the class counts.
- `tests/poc-zuerich-clip.test.mjs`: area is conserved, heights stay on the plane, shared-edge points are identical.
- `tests/poc-zuerich-terrain.test.mjs`: a cut tile has no triangle with its centroid in a dropping shape, the area is the
  grid's minus the shape's, every new vertex lies on a shape edge.
- `tests/poc-zuerich-tunnels.test.mjs`, `tests/poc-zuerich-tunnel-mesh.test.mjs`: `cuttingFloorAt`, shapes, wing rings; one
  wall for a twin, no pier in an opening, no inner walls, shell from the face, no wall at a buried end, `depth`.
- `tests/test_poc_webgpu_zuerich.py`, one new test at the Ulmberg west portal at midday: the opening's mean luminance is
  under 60 and under 0.45 of the head wall's; the head wall's is under 200. The drive-through test stays green.
