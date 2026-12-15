# Index the meadow and field meshes again (#2147, part A of #2146)

## Intent

School iPads run out of memory on the full Hochrhein world (#2146). Since #1943 (`refineDraped`) the `meadow` and
`field` roles hold 2.48 M vertices that are stored flat, 66.1 MB on the GPU, although the refined triangles share their
corners. Storing them indexed again brings the two roles to about 24 MB (-40 MB GPU, about -20 MB of ArrayBuffers) on
**every** device, with nothing visible changing. Measurement and method: #2146, comment 7739313064.

## Today

- Where the index is lost: `fieldGeo` (`game.js:1179-1188`) writes three vertices per triangle (`pos.push` per corner,
  `game.js:1181`), although the triangles come from a shared `pts` list (`game.js:1196-1203`, `draped` at
  `game.js:1203-1207`). The geometry has no index, so `push` has nothing to clone (`game.js:1118`) and `mergeRole`
  (`game.js:3411-3417`) stays non-indexed: `indexed` needs `list.some((g) => g.index)`.
- `mergeRole` already draws a role indexed when that is smaller (`stored * 28 + corners * 4 < corners * 28`,
  `game.js:3413`), and `pickGeometry` keeps the index for the ray tests (`game.js:3385`). Nothing in the merge needs to
  change.
- `fieldGeo` calls `computeVertexNormals()` on the non-indexed geometry (`game.js:1185`), so every triangle carries its
  **face normal**. The default style `original` draws the roles with `MeshLambertMaterial` without `flatShading`
  (`game.js:4090`), so that look depends on those face normals. The `smooth` style already sets `flatShading: true`
  (`game.js:4096`).
- `splitByBands` (`world.js:1173`) hands every triangle that misses the crossing bands through as the same object; it
  only creates new triangles where a band cuts one. This is what the tour world uses on every parcel (`FIELD_BANDS`,
  `game.js:1177`).
- Both callers use the same builder: today's fields (`game.js:2676`) and the 1952 strips (`game.js:2677`).

## Goals

- `meadow` and `field` merged roles are indexed. Measured on main: 2.48 M vertices, 66.1 MB. Expected after: about 0.4-0.5 M
  vertices, 22-26 MB, so a saving of 35-40 MB GPU.
- The world looks the same: same triangles, same positions, same uv, same colour, same lighting.
- No other mesh is touched.

## Non-goals

- The tablet profile, coarser fit patches, texture sizes, load-peak work (#2146 parts B and C).
- The triangle count, `FIELD_TOL` / `FIELD_MIN_EDGE` / `FIELD_STEP`, the colours, the season logic.
- Welding vertices across parcels.

## Approaches

1. **Carry the `pts` indices through and build the index from them (chosen).** `fieldMeshes` tags each draped triangle
   with its three `pts` indices; a pure `weldTris(tris)` in `world.js` turns the triangles into positions plus an index,
   using the tag where there is one. Array lookups only.
2. **Weld by coordinate string in `fieldGeo`.** Rejected: a synthetic run of 830 k triangles through a `Map` with
   `x + ',' + y + ',' + z` keys took 9.0 s in node on this host, and the world build is already the slow part on a
   school iPad (6.7 min at 4x CPU).
3. **Weld by position and face normal, keep the look exactly.** Rejected: adjacent triangles of a ground-following mesh
   almost never share a normal, so little would be welded and the saving would stay far from 35-40 MB.
4. **Index with smooth normals, accept the shading change.** Rejected: "nothing visible may change". Smooth normals would
   soften the field facets in the default style.

## Design

- `world.js`: `export function weldTris(tris)`. Input: `[[x, y, z] x 3]` triangles, each optionally with
  `tri.ids = [i, j, k]` (the `pts` index of each corner). Output: `{ pos: number[], index: number[] }`
  A corner with an id is welded to the first vertex that had the same id; a corner without one (a vertex a band cut
  created) gets its own vertex. Corner order and winding are kept, so every triangle is the one that was drawn before.
- `game.js` `fieldMeshes`: after `draped` is built, set `tri.ids = [a, ib, ic]` on each triangle (the swapped
  winding of `game.js:1206-1207` included). `fieldGeo` builds the geometry through `weldTris`: positions per unique vertex,
  `uv` from `fieldUV` per unique vertex, constant colour, `setIndex`, `computeVertexNormals()` (smooth, only used for
  the shadow offset, see below).
- `game.js` style table: `MeshLambertMaterial` for the roles `field` and `meadow` gets `flatShading: true` in the
  `original` style. Lambert with `flatShading` takes the normal from the screen-space derivatives, which is the face
  normal that `computeVertexNormals` used to store, so the light is the same. The other roles keep their material.
- `window.__mm.roleFlat(role)` (read-only test hook): `MESH[role]?.material.flatShading`.
- No change to `mergeRole`, `freeCpuCopy`, `pickGeometry`, the picking and the `__mm` ray hooks: they already handle
  an indexed role.

## Assumptions

- **A1** [confirmed] Scope: only re-index the meadow and field meshes; nothing visible may change; no other mesh is touched
  (the tablet profile is #2146's part B). Answer given with the task: "Scope → only re-index the meadow and field meshes;
  nothing visible may change; no other mesh is touched (the tablet profile is #2146's part B)."
- **A2** [high] The index comes from the existing shared `pts` list, not from a rebuild of the topology. Rejected:
  welding by coordinates; `game.js:1196-1207` already has the shared vertices, `fieldGeo` throws them away at
  `game.js:1181`.
- **A3** [med] `flatShading: true` on the `field` and `meadow` Lambert materials keeps the default look. Rejected:
  smooth normals (shading change) and welding by normal (almost no saving). Evidence: `game.js:1185` stores face normals
  today, `game.js:4090` is the non-flat Lambert, `game.js:4096` shows the `smooth` style is already flat-shaded. Cheap to
  check: the before/after screenshot in Task 5.
- **A4** [high] Welding uses the `pts` index, never a string key. Evidence: 9.0 s for 830 k triangles with string keys in
  node (synthetic probe), against array lookups.
- **A5** [med] Triangles a crossing band cuts (`splitByBands`, `world.js:1173-1193`) keep their own vertices and are not
  welded to their neighbours. Rejected: coordinate-welding them too. Only parcels at the Rhine crossings are cut, so the
  loss is a few hundred vertices, and the look is unchanged.
- **A6** [med] The test limit is `bytes <= 0.35 * flatBytes` for the two roles together (expected 0.20-0.25: 0.5 M x 28 B
  + 2.48 M x 4 B = about 24 MB against 109 MB flat; main is 0.61). The estimate rests on the issue's "5 corners per
  vertex", not on a built mesh.
- **A7** [med] The 1952 strips (`game.js:2677`) share the builder, so they are indexed and flat-shaded the same way. They
  are the same roles in the past layer, so one look for both.

## Consequences

- Shadow offset: `receiveShadow` uses the vertex normal for its normal bias. The new normal is smooth instead of the
  face normal, a difference far below the shadow bias; the two roles do not cast shadows (`game.js:3419`).
- Load: building the geometry now makes about 0.45 M `fieldUV` calls instead of 2.48 M, so the field step gets a little
  cheaper, not slower.
- Memory on the CPU side: the `position` array and the index stay for picking (`pickGeometry`): about 5 MB + 10 MB instead
  of 30 MB, so about -20 MB of ArrayBuffers on top of the GPU saving. `uv`, `normal` and `colour` arrays shrink with
  the vertex count before they are dropped, which also lowers the load peak.
- Anything that reads a field mesh by raycast gets the same hits: same triangles, same winding.
