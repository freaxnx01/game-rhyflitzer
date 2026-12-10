# Cable car cabin: floor, walls and windows seen from inside (#1685)

## Cause (from the code, no browser run needed)

`cabin()` in `cablecarmesh.js:57-70` builds the cabin as one closed `BoxGeometry` (`w 2.6 x h 2.6 x d 3.6`) with a
`MeshLambertMaterial` (front side only), plus three more boxes for the dark window band. The rider's eye sits inside
that box: `game.js:1972` sets `P.y = cabin y - hang + eyeShift`, about 1.6 m above the floor. A box seen from inside
shows only its back faces, and back faces are culled. So walls, floor and roof are all invisible from the seat and the
rider seems to float over the Rhine. The eye is not outside the cabin and the cabin is not hidden (only the door
leaves are, on purpose: `game.js:1957`); the faces just point away from the rider.

## Design

Build the player's cabin (`open === true`, the `boardCabin`) as a hollow shell of thin boxes, so every face has an
inner side facing the rider. Scenery cabins stay solid boxes (never entered, cheap).

- Floor slab: 0.12 m thick, its top at cabin floor level (`-hang`).
- Lower walls: 4 slabs 0.08 m thick, 0.9 m high, body colour. The door wall is closed too (the open door leaves stay outside, hidden while riding).
- Windows: 4 glass panes from 0.9 m to `h - 0.15`, `transparent`, opacity about 0.25, `DoubleSide`, tagged `userData.glass = true`. The view over the Rhine stays free.
- Frame: 4 corner posts 0.1 m wide.
- Roof slab 0.1 m thick at `h`, plus the existing hanger.
- Outside look: white body below, dark tinted band at window height, as today.
- The nearest wall is 1.3 m from the eye; the camera near plane is 0.5 m, so nothing clips.

## Acceptance

- A ray from the rider's eye straight down hits the own cabin (floor) within 2.2 m.
- Side rays at pitch 0 hit the own cabin within 2.2 m (glass or frame), but at most 25 % of the horizontal rays at pitch 0 and +0.25 hit an opaque own part, so the view over the Rhine is not blocked.
- Outside, the waiting cabin looks as before.

## Assumptions

- **A1** [high] Fix lives in `cablecarmesh.js` `cabin()` only. Rejected: `side: DoubleSide` on the one solid box; it would paint every wall opaque (blocks the view) and gives no floor. Evidence: `cablecarmesh.js:57-64`.
- **A2** [high] Scenery cabins stay solid. Rejected: hollowing them too; the player never enters them (`cablecar.js:94-96`).
- **A3** [med] Glass is transparent Lambert, `DoubleSide`. Rejected: leaving the windows open; works, but no "window" read from inside.

## Consequences

- About 16 more meshes for the one player cabin; negligible.
- `__mm.cableView` (`game.js:5984`) now hits the own cabin on side rays. `tests/test_cablecar.py:97` `seat_view_clear` (no hit under 3 m) would fail; the plan updates the helper to ignore glass hits and to bound opaque own hits.
