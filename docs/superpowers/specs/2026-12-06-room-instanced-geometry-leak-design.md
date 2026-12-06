# Leaving a room frees the geometry of its instanced meshes (#457)

## Problem

`disposeGroup(group)` in `game.js` (found by symbol; the issue's `index.html:2660` predates the move out of `index.html`) throws a room's meshes away when `ensureRoom(k)` builds the next room. For a mesh it calls `o.geometry.dispose()`. For an `InstancedMesh` it calls only `o.dispose()`, which in three.js frees the instance buffers, not the geometry. So the geometry of every instanced room mesh stays on the GPU, and each room re-entry builds a new one.

Room meshes that are instanced:

- The fries bundle in the Atomium room (`friesmesh.js`, `buildFries`: one `BoxGeometry` stick, 40 instances). Own geometry, must be freed.
- The Ferris wheel LEDs (`ferrismesh.js`: one `OctahedronGeometry`). Own geometry, must be freed.
- The room trees (`roomTrees` -> `speciesMeshes(trees, TREE_GEO.single, ...)`). Geometry is `TREE_GEO.single.crowns[s]` / `.trunks[kind]`, the same objects the world's `TREE_SOLID` uses on the surface. **Shared, must never be freed.** This is why `disposeGroup` skips instanced geometry today.

## Design

Mark the shared case, free everything else.

- `roomTrees` tags each mesh it adds: `userData.sharedGeometry = true`.
- `disposeGroup` keeps `o.dispose()` for instanced meshes (instance buffers) and frees `o.geometry` for every mesh whose `userData.sharedGeometry` is not set. Non-instanced behaviour is unchanged.

Rejected: an allowlist set built from `TREE_GEO` inside `disposeGroup` (couples the disposer to the tree module, and a new shared source would need a second edit in two places). A tag at the point where sharing is decided keeps both together.

Rejected: freeing every geometry (breaks the forest, the issue's warning).

## Verification

`renderer.info.memory.geometries` only counts geometry that has been uploaded by a render, and a freshly built room group is invisible until the player is in it, so a headless count is unreliable. The check is made at the source instead: a debug hook `window.__mm.leaveRoom(k)` listens for three's `dispose` event on every geometry of the current room group, builds room k, and returns one row per geometry `{ instanced, shared, disposed }`, where `shared` is decided independently by membership in `TREE_GEO` (not by the tag). Expected after leaving: every non-shared row disposed (at least one instanced non-shared row exists in the Atomium room, the fries stick), no shared row disposed. This covers both acceptance criteria: nothing leaks, and the forest geometry that trees in every room use stays alive.

## Out of scope

- `disposeGroup` also calls `m.dispose()` on the shared `TREE_MAT` materials. In three.js that only releases the program reference and the material re-links on next use; no GPU resource leaks. Left as is; noted, not changed.

## Assumptions

- **A1** [high] The fix lives in `disposeGroup` plus a tag in `roomTrees`. Rejected: an allowlist inside `disposeGroup`. Evidence: `game.js` `roomTrees` is the only room code passing `TREE_GEO` geometry to an `InstancedMesh`; `friesmesh.js:92` and `ferrismesh.js:88` build their own geometry.
- **A2** [high] Only geometry is added to the dispose path; the `m.dispose()` of the shared `TREE_MAT` stays. Rejected: also skipping shared materials, because three re-links on next use and the issue is about geometry.
- **A3** [med] The test counts `dispose` events per geometry through a new debug hook instead of reading `renderer.info.memory.geometries`. Rejected: the counter, because it counts only uploaded geometry and a room's group is invisible until entered, so it cannot see the leak reliably headless.
- **A4** [med] The hook calls `ringBuild(ringOf(ROOM.layouts[k].id))` before `ensureRoom(k)`, mirroring `jumpBelow`, so it works for rooms of rings never visited.
