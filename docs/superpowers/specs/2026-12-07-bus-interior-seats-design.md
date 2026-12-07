# Bus interior with seats (#759) — design

## Intent

The Regional Bus (`assets/bus.glb`, player bus and every Postauto clone) is empty inside. Anyone looking through
the side windows or the windscreen sees a bare dark shell. Give it an interior with seats: a driver's seat and
passenger seats laid out like a Swiss low-floor city/regional bus, so the bus reads as a real bus up close.

Related: the floor seen from inside (#709, 6887f2c), the wheel arches covered from inside (#758). Those made the
shell closed; this fills it.

## Goals

- A driver's seat left of the front door and ~25 passenger seats, visible through the windows and the windscreen.
- Same interior on the player's bus and on every Postauto (they clone one cached scene).
- No seat blocks a door, sits in a wheel arch or pokes through a wall or the floor.
- Cheap: one extra mesh per material (2 meshes), about 1k triangles per bus.

## Non-goals

- Grab poles, handrails, stop buttons, ticket machine, dashboard, passengers.
- Seats in the primitives fallback bus (`buildBus` in `game.js:3584`): its window band is a dark glass box
  (`game.js:3597`), nothing inside shows.
- Changing the glass tint (`tools/prepare-bus.mjs:58`, alpha 0.8): the seats show as faintly as the glass allows.
- A walkable interior or a cabin camera.

## Anti-goals

- The yellow paint must stay untouched: a ray onto the flank still meets `Body` only (`tests/test_bus_model.py`,
  the #723 regression).
- No change to `bus.glb` itself and no new npm dependency.

## Approaches

1. **Procedural seats in JS, added once to the cached glTF scene (chosen).** A pure module `busseats.js` holds
   the layout as data and turns it into box geometry; `prepareGltfScene` adds two meshes (`Seat`, `SeatFrame`) to
   the scene before it is cached. Every clone (player bus `buildGltfVehicle`, Postautos `buildPostautoMesh`
   `game.js:4998`) gets them with shared geometry; eviction disposes them like any other part.
2. Bake seats into `bus.glb` via `tools/prepare-bus.mjs`. Rejected: needs the original Sketchfab export and
   `@gltf-transform/*`, neither is in the repo (`package.json` has no deps), and every layout tweak means a
   re-export.
3. A separate seat GLB asset (e.g. a CC0 bus seat) instanced in. Rejected: new asset licensing and a second fetch
   for ~26 boxes' worth of shape.

## Design

### Layout (model metres: x forward, y up, z right = the door side)

Taken from the model's known frame: wheels at x 3.36 / −2.66 (arch radius 0.9, `game.js:3392`), floor at
y 0.24, doors on +z at about x 3.97…5.55 (front) and −1.83…−0.24 (middle) — the stripe gaps of
`tools/prepare-bus.mjs:32` turned into the game frame (`x' = 6.1 − x`). Inner wall at |z| ≈ 1.2.

| Row x | Seats (z centres) | Notes |
|---|---|---|
| 4.9 | −0.75 | driver, left of the front door |
| 2.0, 1.25, 0.5 | −0.97, −0.51, 0.51, 0.97 | front section, between front arch and middle door |
| — | — | −1.83…−0.24: middle door (right), multi-purpose area opposite (left), no seats |
| −4.1, −4.85 | −0.97, −0.51, 0.51, 0.97 | rear section, behind the rear arch |
| −5.55 | −0.92, −0.46, 0, 0.46, 0.92 | rear bench |

26 seats, all facing forward. A seat: cushion 0.44 × 0.10 × 0.42 (x × y × z) with its top 0.44 m over the floor,
a back 0.08 × 0.50 × 0.42 at the cushion's rear edge, and per row and side one pedestal (frame) under the
cushions. A row may carry its own `floorY` where the model's floor is raised (rear podium).

The door spans and the rear floor height are estimates; the implementation measures them first (a `carRay` probe)
and corrects the constants before anything else is built.

### Code

- `busseats.js` (pure, `node --test`): `SEAT` sizes, `BUS_SEATS` layout (rows, arches, doors, inner wall),
  `seatBoxes(layout)` → boxes `{ part: 'seat' | 'frame', size, at }`, `seatClashes(layout, boxes)` → readable
  clash list (arch span, door span on +z, beyond the wall), `boxGeometry(boxes)` → flat `position`, `normal`,
  `index` arrays (24 vertices / 36 indices per box, outward normals).
- `game.js`: `VEHICLES.bus.gltf.seats = BUS_SEATS`; `addSeats(root, layout)` builds the two meshes with
  `MeshStandardMaterial` named `Seat` (dark blue fabric, `0x2b3a55`, rough 0.9) and `SeatFrame` (grey `0x8a8f96`,
  rough 0.5); `prepareGltfScene` calls it **before** its traverse, so the triangle count, the shared-geometry flag,
  the car sky map and eviction all cover the seats unchanged.
- `CHANGELOG.md`: one `[Unreleased]` entry.

### Tests

- `tests/busseats.test.mjs`: layout has 26 seats and no clashes; a seat in an arch / in a door / beyond the wall
  is reported; `boxGeometry` sizes and normals.
- `tests/test_bus_model.py`: rays down onto a front seat, the driver's seat and a rear seat meet `Seat` first;
  rays down in the aisle and in both door spans meet the floor (`Plain_7`, y < 0.5); the flank still meets only
  `Body`; triangles stay ≤ 45 000; `Seat` and `SeatFrame` are among the bus materials.

## Left to the builder

- Exact door spans and rear floor height after the probe (keep the layout's clearances: ≥ 0.05 m from arch spans
  and door spans).
- Whether a row needs nudging by a few centimetres once seen in a screenshot.
