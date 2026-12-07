# DeLorean lofted body (slice 2 of #164) — design

Issue: #947. Written headless (`/enrich --quick --headless --accept-low`); no human approval gate.

## Intent

PR #183 (slice 1 of #164) replaced the compact's extruded slab with a loft of cross-sections (`carbody.js`:
`COMPACT`, `loftBody`). The DeLorean's primitives car still extrudes two flat side profiles (`DELOREAN_BODY`,
`DELOREAN_GLASS` in `delorean.js`), so next to the compact it reads as a slab. Give it the same loft: a `DELOREAN`
station table fed through the existing `loftBody`, steel paint plus a glass group in one hull.

## Where the primitives car is still seen

Since #831 (PR #872) the DeLorean has a real glTF model (`assets/delorean.glb`). `buildDelorean`
(`game.js:3499-3500`) builds the model when `gltfState('delorean') === 'ready'` and the primitives otherwise. The glb
is lazy-loaded (`game.js:3360`, `window.__mm.loadVehicle`), so the primitives car is what a player sees until the
model arrives (`?vehicle=delorean`, the car select before the load ends) and whenever the load fails. It is also
what the existing browser tests measure: `test_car_look.py::test_delorean_stays_within_the_frame_budget_and_size`
and `test_vehicles.py::test_delorean_is_in_the_table_and_true_to_size` call `setVehicle` without loading the glb
(the 2.0 m width they assert is the primitives car's mirrors; the glb measures 1.78 m,
`test_delorean_model.py:18-31`).

## Goals

- `DELOREAN` station table in `carbody.js`, eight stations from x = -2.14 to 2.13: low tail cap, louvred engine
  deck, the steep rear-window slope, flat roof at 1.14, raked windscreen, flat bonnet, the wedge nose.
- `buildDelorean`'s primitives path uses `loftBody(DELOREAN)` as one mesh with materials
  `[carMats.steel, carMats.glass]` and `userData.glass = 1`, exactly like `buildCompact` (`game.js:3474-3482`).
- Dark wheel wells and arch lips like the compact's (`game.js:3484-3486`), at the DeLorean's sill.
- Louvres, gull-wing doors, lamps, fascia slit, mirrors and plate keep working, re-seated on the loft surface.
- Budget: `meshes <= 56` (today 47), `triangles <= 30000`, length 4.27 m, `CAR_SIZE` / `measureCar` unchanged in
  shape so #163's shadow still fits.
- `test_car_look.py`, `test_wheels.py`, `test_vehicles.py` green without edits.

## Non-goals

- The glTF model path (`buildGltfVehicle`, `dressGullwing`) — untouched.
- New materials, a body-lines texture for steel, an interior, lamp light sources.
- Changing `loftBody` / `crossSection` / `FILLET`.

## Anti-goals

- The length, height or width the existing tests assert drifting (4.27 / 1.14 / 2.0).
- Lamps or the fascia buried inside the loft's end caps (invisible but counted).

## Approaches

1. **Station table through the existing `loftBody` (chosen).** No new geometry code; the issue and PR #183 name it.
2. Extend `loftBody` with per-station fillet radii for a sharper wedge. Rejected: touches the compact's tested
   geometry for a fallback car; the uniform `FILLET` already reads as a crisp wedge at these heights.
3. Leave the primitives car alone because the glb exists. Rejected for now (see A1): the issue asks for it and the
   primitives car is still on screen during load and on failure.

## Design

### Station table (checked: satisfies `floor < belt < roof`, `wRoof < wBelt <= wSill`; `bodyBox` gives 4.27 x 1.86, 512 triangles, 48 glass)

| x | floor | belt | roof | wSill | wBelt | wRoof | span top / side | what |
|---|---|---|---|---|---|---|---|---|
| -2.14 | 0.30 | 0.70 | 0.80 | 0.86 | 0.86 | 0.74 | – / – | tail cap |
| -1.95 | 0.22 | 0.86 | 0.95 | 0.93 | 0.92 | 0.80 | – / – | engine deck (slats) |
| -1.25 | 0.22 | 0.90 | 1.00 | 0.93 | 0.92 | 0.74 | glass / – | rear window under the louvres, steel sail panels |
| -0.78 | 0.22 | 0.92 | 1.14 | 0.93 | 0.91 | 0.62 | – / glass | roof, door windows |
| 0.05 | 0.22 | 0.90 | 1.14 | 0.93 | 0.91 | 0.62 | glass / glass | windscreen, door windows |
| 0.95 | 0.22 | 0.86 | 0.90 | 0.93 | 0.91 | 0.80 | – / – | flat bonnet |
| 1.78 | 0.24 | 0.70 | 0.75 | 0.90 | 0.88 | 0.78 | – / – | wedge |
| 2.13 | 0.30 | 0.52 | 0.63 | 0.82 | 0.80 | 0.70 | (last) | nose cap |

The numbers follow the old profile's top line plus its 0.05 bevel (`delorean.js:7`), so length (4.27) and roof
height (1.14) match today's measurement. The builder may nudge values for the look; the tests below pin the
constraints, not every number.

### Builder changes (`buildDelorean`, primitives path only)

- Remove the `bodyG` / `glassG` extrudes and the `shape` helper; add the hull mesh (built once at module level as
  `DELOREAN_LOFT = loftBody(DELOREAN)`, like `LOFT`).
- Add 4 wells + 4 lips at `wSide = 0.94` (`archRadius(v.wheelR)`), +8 meshes. Mesh count: 47 - 2 + 1 + 8 = **54**.
- Re-seat on the loft: rear-window louvres `louvreSlots(-1.22, 1.015, -0.82, 1.135, 6)`, deck slats
  `louvreSlots(-1.90, 0.965, -1.30, 1.005, 5)`; nose lamps 0.05 deep at x = 2.11 (reach 2.135), fascia slit
  x = 2.11, tail lamps 0.05 deep at x = -2.115 (reach -2.14), plate x = -2.143, blinker boxes x = 2.07 / -2.08.
  Rule (from PR #183's deviation 3): nose/tail detail sits at most 5 mm proud of the caps, so the length stays
  4.27 ± 0.03.
- Doors (hinge, roof half, pane, panel), spine, sill band, mirrors: unchanged.

### `delorean.js`

`DELOREAN_BODY` and `DELOREAN_GLASS` become unused: delete them and their two profile tests in
`tests/delorean.test.mjs`; `profileSize` stays (re-exported by `mini.js:5`).

### Tests

- `tests/carbody.test.mjs`: `DELOREAN` stations rise, tumblehome, span flags; extremes -2.14 / 2.13, roof 1.14,
  `wSill <= 0.95`; wedge (nose roof < 0.70 and lower than the bonnet); `loftBody(DELOREAN)` watertight with
  windscreen, rear and door glass; `bodyBox` 4.27 x 1.86.
- Browser: the three existing files unchanged; they already exercise the primitives car.

## Assumptions

See the issue body (`## Assumptions`), the source of truth for this run.

## Left to the builder

Exact station tweaks for the look within the tested constraints; whether the slats need a 1-2 cm lift where the
roof fillet curves away.
