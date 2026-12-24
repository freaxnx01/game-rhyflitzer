# Zürich far city: cull the tiles that are out of view (#2593)

Status: approved in quick mode (autopilot, no human review of the spec).

## Intent

Since #1775 the frame has 345 tiles, and the far city costs one draw call for every tile that still shows its grey boxes, also for those
behind the camera. The draw calls at the Limmatquai start pose go back to at most the level before #1775 (849), with the same picture.

## What the code does today

- `buildFarCity` (`poc/webgpu-zuerich/js/zuerich-far-city.js:79`) sets `frustumCulled = false` on every tile's `InstancedMesh`.
- The issue says that tiles with loaded detail are still drawn. They are not: `advanceFades` in `zuerich-streamer.js` calls
  `show(farCity, id, value < 1)`, so a tile whose buildings are fully faded in has `visible = false`. Only the out-of-view tiles are waste.
- Three r187 culls an `InstancedMesh` by `mesh.boundingSphere` and computes it from the instance matrices when it is `null`. A hidden
  slot (landmark building) is a zero matrix, which has no valid position, so the computed sphere cannot be trusted.
- `__poc.tiles.stats().drawCalls` counts `mesh.visible`, so it does not see culling. `renderer.info.render.drawCalls` does.

## Measured on the shipped data (computed from `far.json` and the start pose, not in a browser)

310 of the 345 tiles have boxes; sphere radius 5 to 482 m. Default 1500 m load ring, 55° camera:

| | far tiles drawn |
|---|---|
| today | 271 |
| culled, start pose, 16:9 | 40 |
| culled, start pose, 21:9 | 51 |
| culled, worst heading at the start point, 16:9 | 120 |

So the start pose loses about 230 of its 989 draw calls: about 760, against the limit of 849.

## Approaches

1. **Per-tile bounding sphere and three's own culling (chosen).** A few lines, keeps one mesh per tile, so the streamer's `visible` switch
   and `setFarBoxShown` stay as they are.
2. Hide tiles whose detail is faded in: already done, gains nothing.
3. Merge tiles into chunked meshes: fewer calls in every direction, but the per-tile `visible` switch and the landmark slots would need
   a new index mapping. Not needed for the limit.

## Design

- `farTileSphere(boxes)`: pure; centre and radius of a sphere around every box of the tile, **hidden ones included**. A landmark box that
  comes back later therefore needs no new bounds. It measures the turned footprints and `y0..y1`, not the tile's 500 m square, because a
  box may reach over its tile's edge.
- `buildFarCity` sets it as `mesh.boundingSphere`, so three never computes its own.
- **Culling starts after the first frame.** Today every shown far tile is compiled and uploaded behind the loading overlay. With culling
  on from the start, that work would move to the first turn of the camera, up to about 120 tiles in one frame. So `buildFarCity` keeps
  `frustumCulled = false`, and `setFarCulling(meshes, true)` runs once the first frame is rendered.
- Test hooks beside `tiles.memory()`: `tiles.render()` (a copy of `renderer.info.render`) and `tiles.cullFar(on)`.

## Non-goals

- `stats().drawCalls`, `farVisible`, `farInstances` and `farShown` keep their meaning (shown by the streamer, not "in view").
- No change to the far data, the fade, the coarse ground or any other mesh's culling.

## Verification

- Node: every corner of every box, hidden ones included, lies in its tile's sphere; the sphere is finite; culling is off after the build
  and on after `setFarCulling`.
- Browser, CI: at the start pose the frame has at least 150 draw calls fewer with culling than without.
- Browser, local GPU only: at most 849 draw calls at Limmatquai, 1920x1080, default distances.
- Maintainer: fps against `main` on a quiet host, with `test_fps_limmatquai_holds`.
