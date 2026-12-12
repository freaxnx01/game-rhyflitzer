# The 62 m open grass edges at x -725 / z 1500 are the Hübel hideout (#1325) — design

## Intent

The map-wide seam check for #1243 found 302 open edges in the grass mesh with a 62–63 m vertical gap around
x ≈ -725 / z ≈ 1435–1556, plus 77 axis-aligned and 49 non-axis boundary edges nearby. The issue asks three
things: what sits there, whether the hole is visible in the game (sky showing through, or a fall-through), and
whether it needs fixing at all.

## Diagnosis (measured 2026-12-08)

**What sits there:** the secret hideout in the Hübel (`hideout.js:8`, `HIDEOUT.mouth` -703.7 / 1423.6,
heading 95°, length 105 m). Its tunnel T1 runs from z ≈ 1424 to the lift hall at -712.85 / 1528.2 (radius 25 m).
The issue's area is exactly T1 plus the hall. Measured: hall floor 72.34 m, lid (hill) over the hall 127.21 m;
along T1 the hill reaches ~138 m over a floor of ~76 m, which is the 62 m gap.

**Why the edges are open (by design):** the cave is drawn as separate grass pieces (`game.js:2406-2458`):

- each cave cell's **floor** is `cellTris(i, j, terrainH, …)`, the cut floor (`game.js:2439`);
- the **lid** over the roofed part is `cellTris(i, j, meshH, underLid, underLid)`, the hill's own surface, kept
  only where `caveRoofed` holds (`game.js:2452`), so it ends in an open edge at the roof's rim;
- between them stand non-grass pieces: the stone **ceiling** (`game.js:2455`, wound to face down), T1's trough
  walls up to the 12 m ceiling or the lid, and the hall's ring wall up to `meshH - 0.6` (`game.js:2037-2042`).

A grass-only edge check sees the lid's rim and the floor's rim, one above the other, with nothing grass between
them. The volume is closed by stone, not grass. The other boundary edges in the area are T-junctions between
`cellTris`' 4 m planar blocks (planar within 0.02 m, `game.js:1287-1291`) and the 1 m / 16 m neighbours.

**Visible in the game? No.** A Playwright probe (real world, SwiftShader) against every visible mesh in a box
around the hideout:

| Check | Rays | Through to the sky / below the hill |
|---|---|---|
| Hemisphere from 2 m over the floor: hall centre, 6 hall points, T1 at s = 20/40/60/80 m from the hall | 11 × 384 | 0, except 5 rays at T1 s ≈ 25 m (12 m past the portal) aimed out of the portal at 11° elevation: the open tunnel mouth, correct |
| Straight down from y 400 on a 2 m grid over x -760..-660, z 1400..1580 | 4641 | 0 first hits more than 3 m below `skyGround` |
| Oblique (45°) down at each high open edge, 4 directions | 2540 | 0 rays passing the edge by more than 3 m |

The hemisphere check was repeated with each local copy keeping its source material's `side` (a back face the
renderer culls is no hit): identical counts. Inside, rays end on `stone` (ring wall, trough walls, ceiling),
`tunnelDark` and the lift's own meshes; none ends on the sky.

**Fall-through? No.** The car's height comes from the height functions (`terrainH` / floor / `lidAt`), not
from the grass mesh. `tests/test_hideout.py` already pins it: `test_hill_is_solid_over_the_tunnel_and_the_cavern`,
`test_hill_is_solid_over_the_system`, `test_sky_ground_and_no_takeoff_inside`.

## Goals

- Close #1325 as "no visible defect": the edges are the cave's open rims, closed by stone.
- Pin the one property the existing tests do not cover: **no sky through the hideout seen from inside.**
  The from-above side is covered already (`test_ring_wall_stays_under_the_hill`,
  `test_corridor_edges_are_covered_from_above`).
- Leave a comment at the lid build so the next map-wide grass seam check does not re-open this.

## Non-goals

- No geometry change: welding lid, walls and floor into one grass mesh, or retexturing, is out.
- No change to the #1243 seam-check method itself (it lives in no committed script).

## Anti-goals

- A test so slow it is skipped: the probe must crop to a box; raycasting the merged world meshes took > 15 min.

## Approaches

1. **Regression test + comment, no geometry change (chosen).** Cheap, matches the measurement.
2. Close the issue with only a comment. Rejected: the next seam check would raise the same alarm, and nothing
   would catch a future change that really opens the cave (e.g. dropping the ceiling push).
3. Make the grass mesh watertight (add grass walls between lid and floor). Rejected: invisible gain, extra
   triangles inside the hill, and it fights the stone walls' z-order.

## Design

- New debug hook `window.__mm.sceneRayFirst(rays, box)` in `game.js` next to `window.__mm.rayFirst`
  (`game.js:5937`). It copies the triangles of every visible, non-instanced mesh whose bounding box meets `box`
  (`[x0, x1, z0, z1]`), cropped to triangles whose centroid lies in the box, into local meshes tagged with the
  source's `userData.role` (or name) and keeping the source material's `side`, so a culled back face is no hit;
  it skips the sky. For each ray `[ox, oy, oz, dx, dy, dz, far]` it returns
  the first hit `{ role, dist, y }` or `null`. Local copies keep each ray cheap (the probe ran in ~2.5 min
  including the world load).
- New test `test_no_sky_through_the_hideout_from_inside` in `tests/test_hideout.py`: points 2 m over the floor
  (four points 12 m off the hall centre, clear of the lift cabin, T1 at 30/50/70 m before the hall centre), 24 azimuths × elevations
  30°/45°/60°/80°. Elevation ≥ 30° excludes the legitimate view out of the portal (needs < 24°: 12 m ceiling,
  ≥ 27 m to the portal). Every ray must hit something within 400 m.
- A comment at the lid build (`game.js:2448`) saying the lid's rim and the floor's rim are open grass edges by
  design, closed by the stone ceiling and walls (#1325).
- No CHANGELOG entry: nothing changes for the player.

## Left to the builder

- Exact crop box (anything covering x -780..-640, z 1380..1600 works).
- Proving the test can fail: temporarily skip `push('stone', ceil)` and the ring wall locally, watch it go red,
  restore (no commit of the mutation).
