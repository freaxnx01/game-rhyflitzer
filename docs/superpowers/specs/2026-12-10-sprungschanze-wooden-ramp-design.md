# Sprungschanze: a wooden ramp on a support frame (#1728)

## Problem

Playtest 2026-12-10 (`docs/ai-notes/feedback/2026-12-10-xmas-schanze.md`, entry 3): "die schanze ist nach wie vor
super komisch. von beiden seiten sieht es komisch aus."

Cause, from the code (no reproduction needed): `rampMesh()` (`game.js:2889`) draws the Sprungschanze as a gravel wedge
over `RAMP` (`game.js:1180`: from the `jumpRamp` landmark anchor, 25.4 m long along +x, 35.6 m wide, 3.4 m high; the
hand layout's `RAMP` at `game.js:525` has the same shape). It has a sloped top and one bare vertical back face at
`x1`, **no side walls** and one flat colour (`#8a6a48`, role `gravel`). From either side the player looks into the open
wedge; from behind there is a 3.4 m gravel wall; and at 35.6 m it is wider than a road is long, so it reads as a
terrain glitch, not as a built jump.

## Design: Holzrampe mit Stützen

The ramp becomes a **built wooden ramp**: a plank deck with side boards on an open timber support frame, the same
vocabulary as the Holzbrücke (`heroWood`, `game.js:2618`: role `wood`, timber `#c8a880`, dark `#b08a60`, `box()` posts
and beams, double-wound quads for boards).

### Footprint

- `RAMP` keeps its length (25.4 m along +x), height (3.4 m) and centre, and becomes **9 m wide**: `z0 = zc - RAMP_HW`,
  `z1 = zc + RAMP_HW` with a new `const RAMP_HW = 4.5` in `game.js`, applied to both `RAMP` definitions (`game.js:525`
  hand layout, `game.js:1180` OSM anchor). The low edge `x0` and the lip `x1` do not move, so the run-up
  (`RAMP_RUNUP` 40 m, `rampApproach` in `landmarks.js:141`) and the kick (`crossesLip` / `rampKick`, `vehicle.js:46`,
  `game.js:6326`) stay exactly as they are.

### Mesh (`rampMesh()`, all role `wood`)

1. **Deck**: a 12 x 2 grid over the footprint, each vertex at `terrainH(x, z) + h * i / NX` (the ground is not planar,
   review of #98), pushed with **both windings** so it shows from below through the frame. Timber colour; uv tiled so
   the plank texture repeats every ~2 m along x and across z.
2. **Side boards** (Seitenbanden): on both long edges a vertical board 0.5 m high standing on the deck, following the
   slope per grid column, both windings, dark colour. Plus a **lip board** at `x1`: a vertical dark quad from the deck
   top down 0.3 m across the full width, so the end of the deck reads as a plank edge, not a wall.
3. **Support frame** (Stützgerüst): posts and cross beams at stations `i = 2, 4, ..., 12` of the deck grid (six bays):
   two posts `box(0.3, top - 0.1, 0.3, ...)` 0.3 m in from each edge, standing on `terrainH` and ending 0.1 m under the
   deck, and one cross beam `box(0.25, 0.25, width - 0.6, ...)` under the deck between them. No post at `i = 0` (the deck
   lies on the ground there). Dark colour, `tile [1, 1]`, no AO foot (`dark = 0`), as the Holzbrücke's posts.
4. No gravel, no back face. From behind one sees the deck's lip board, the posts and the beams; from the side the
   boards and the frame.

The frame's station geometry is a pure function `rampPosts(ramp, bays)` in `landmarks.js` (next to `rampApproach`):
it returns `[{ x, z, top }]`, `top` = the deck's rise above the ground at that x, so a node test pins the layout and
`rampMesh()` only draws it.

### Ground and car physics (keep consistent with what is drawn)

- `groundH` (`game.js:1158`) keeps raising the ground pointwise inside `RAMP` -- which is now the 9 m deck. The car
  drives on exactly the surface that is drawn.
- **Off the side**: beyond `z0`/`z1` the ground is the terrain, so a car that leaves the deck sideways drops onto the
  grass (up to 3.4 m near the lip). The side boards are **visual only** (no collider): a 0.5 m board would otherwise
  need a sloped collider the OBB system does not have, and the `low` collider rule (`game.js:6302`) keyed to a single
  height would catch the car on the deck before the lip. The deck's own lift keeps the car centred in normal use.
- **From behind / under the deck**: no collider either. Driving into the lip from behind still lifts the car onto
  the deck through the existing OSM step rule (`game.js:6331`, `L && lift > 1 ? 0`). Pre-existing, unchanged, noted
  as a consequence; a solid frame is out of scope.

### Debug hook and tests

- `window.__mm.rampGap()` (`game.js:5879`) raycasts `MESH.wood` instead of `MESH.gravel`; sample points stay interior.
- `window.__mm.counts.ramp = 1` stays; `window.__mm.counts.rampPosts` is new (the number of posts drawn).
- `tests/test_jump.py`: `test_sprungschanze_run_up_launches_the_car` is unchanged and stays green (the J run-up stands
  on the deck's centre line, `steer 0`, the lip and `h` are unchanged). `test_sprungschanze_puts_the_ramp_right_ahead`
  additionally asserts the deck width is 8..10 m and `counts.rampPosts >= 10`.

## Assumptions

- **A1** [confirmed] "Wie soll die Sprungschanze aussehen?" -> "Holzrampe mit Stützen": narrower (about 8-10 m wide),
  a plank deck with side boards (Seitenbanden), an open support frame (Stützgerüst) underneath. It must look like a
  built ramp from every side; take-off and the kick stay the same.
- **A2** [high] Width 9 m (`RAMP_HW` 4.5), the middle of the confirmed 8-10 m. Rejected: 10 m (reads wide for a
  single-car ramp; the Mini is 1.4 m wide).
- **A3** [high] The ramp reuses the Holzbrücke's `wood` role, timber/dark colours and `box()` members
  (`game.js:2618-2666`) rather than a new material or texture. Rejected: a new plank texture (no asset work needed).
- **A4** [med] Side boards and frame are visual only; the ground under the deck follows the 9 m footprint, so leaving
  sideways means a drop onto the terrain. Rejected: OBB colliders along the boards and the back, because the existing
  colliders have one flat height (`game.js:1340`, `collide` at `game.js:6302`) and would block a car on the sloped
  deck before the lip, risking the launch test.
- **A5** [high] Six bays (posts every 4.2 m) and 0.5 m boards. Rejected: a post per metre (clutter; the Holzbrücke's
  bay rhythm is the house style).

## Consequences

- The ramp is 4 x narrower: a car aimed badly from a free drive can miss it or drop off a side; the J run-up is
  unaffected.
- Driving into the ramp from behind still steps the car up onto the deck (OSM step rule), although an open frame is
  drawn there.
- The ramp's `wood` geometry joins the Holzbrücke's merged `wood` mesh; `rampGap()` raycasts that mesh.
- `landmarks.test.mjs`'s `rampApproach` test still passes (it builds its own ramp literal).

## Out of scope

- Solid frame/boards; a sign or lights at the ramp; moving the ramp (#1409 did that).
