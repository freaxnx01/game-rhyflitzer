# A3 headroom under overpasses and footbridges (#1046) — Design

## Intent

Cars on the A3 pass under every overpass and footbridge with real headroom, without a dip or a hit. Split off from
#1044, which covered normal roads under road bridges and kept the motorway out of scope.

## What main does today (measured 2026-12-09, headless, swiftshader)

The issue's table was measured on 2026-11-17. Since then two changes landed that set both surfaces from measured data:

- **#1151 / #1196** — road decks over the A3 carry a swissTLM3D height profile (`r.tlm` in `data/world_hochrhein.json`,
  `bridgeSurfaceAt` reads it).
- **#1152** — every drivable road, the A3 included, carries a smoothed swissALTI3D height profile (`r.zp`,
  `pipeline/road_profiles.py`, σ 15 m for motorways). The motorway ribbon follows it (`roadSurfH`).

Re-measured at the 20 crossings (9 decks × 2 carriageways, plus the A3 decks w4988494 / w4988504 once each over the
motorway_link w60610916). `surface` = deck surface − motorway surface (the issue's measure: `max(__mm.ground(x, z, 1e4),
rayHits.roadOsm, rayHits.motorway)` − `__mm.ground(x, z, roadSurf + 2)`), `underside` = drawn deck ledge
(`rayHits.retaining`, 0.9 m under the surface) − motorway surface:

| deck (cls) | motorway | x, z | issue (11-17) | surface now | underside now |
|---|---|---|---|---|---|
| w186923097 footway | w136754542 | -4342.5, 267.3 | 0.00 | 7.53 | 6.63 |
| ″ | w136754545 | -4336.8, 259.5 | 0.00 | 6.46 | 5.56 |
| w40388838 unclassified | w136754542 | -4008.9, 515.3 | 2.43 | 5.21 | 4.62 |
| ″ | w136754545 | -4003.1, 507.4 | 4.36 | 6.64 | 6.19 |
| w171250354 footway | w136754542 | -3593.1, 696.2 | 2.08 | 5.27 | 4.37 |
| ″ | w136754545 | -3587.1, 687.2 | 2.58 | **4.88** | **3.98** |
| w25459869 secondary | w827816284 | 1466.5, 1301.6 | 4.07 | 6.49 | 5.59 |
| ″ | w374351269 | 1467.6, 1287.0 | 5.24 | 6.44 | 5.53 |
| w45171814 unclassified | w4310256 | 1869.2, 1700.5 | 3.35 | 6.22 | 5.32 |
| ″ | w827816287 | 1878.4, 1692.8 | 4.59 | 5.91 | 5.01 |
| w26393632 unclassified | w4310256 | 2241.6, 2184.2 | 2.22 | 7.67 | 6.26 |
| ″ | w186155894 | 2251.2, 2177.4 | 3.42 | 7.03 | 6.13 |
| w4988492 tertiary | w186155895 | 3460.1, 3500.3 | 4.20 | 7.09 | 6.19 |
| ″ | w186155893 | 3468.5, 3492.2 | 4.52 | 6.22 | 5.32 |
| w107186947 footway | w4310257 | 4457.0, 4648.3 | 2.68 | 5.64 | 4.74 |
| ″ | w90122978 | 4464.9, 4640.1 | 2.90 | 5.93 | 5.03 |
| w112343927 unclassified | w4310257 | 4658.7, 4835.2 | 1.57 | 6.24 | 5.34 |
| ″ | w90122978 | 4669.3, 4828.6 | 2.64 | 7.33 | 6.43 |
| w4988494 motorway | w60610916 link | 991.2, 992.7 | 3.1 | 6.05 | 5.15 |
| w4988504 motorway | w60610916 link | 1020.6, 988.2 | 3.1 | 6.13 | 5.23 |

Along each carriageway, ±40 m of the crossing in 1 m steps: the drivable surface under the deck equals the ribbon
(`low − ribbon` ≤ 0.024 m; the terrain never pokes through), the largest 1 m step is 0.375 m (Vordermattweg,
w40388838 — a kink of the measured profile, not a hump at the deck). A car started 60 m before each crossing at
33.3 m/s (120 km/h) holding W passes under every deck: never on a deck (`bridge` false), damage stays 0, speed only
rises.

The data agrees: deck TLM height − motorway `zp` at the crossing is 4.92-7.71 m at all 20 (computed from the world
file alone).

**So the reported bug (0-4.6 m, the car hits or humps) no longer reproduces on main.** It was fixed as a side effect of
#1151 and #1152. Nothing pins that down: a later profile or terrain change could bring it back unnoticed.

## Approaches

1. **Regression test only (chosen).** A new `tests/test_a3_overpass_headroom.py` finds the crossings from the world
   file, asserts headroom, a smooth motorway under each deck and a clean 120 km/h pass. No game code changes.
2. **Lower the motorway under the deck (long smooth cut).** Rejected: the motorway already lies on its measured
   profile at every crossing; a cut would move it off the measurement. It would also need the `ROAD_CUTS` machinery on
   motorways, which #1044 deliberately kept off (`UNDERPASS_SKIP_CLS`, `world.js:209`), with ramps long enough for
   120 km/h. All that for 0.5 m at one footbridge.
3. **Raise the deck (with ramps).** Rejected: the decks carry swissTLM3D measured heights (#1196); raising one moves
   it off the measurement and re-seats its bank roads (#1272 `liftBankProfiles`).

## Goals, non-goals

- Goal: every road / footway deck over the A3 or its links keeps ≥ 4.5 m deck surface − motorway surface, and a car
  at motorway speed passes under without a dip or a hit, checked by a test.
- Non-goal: changing heights, decks, the ledge look or the cut machinery.
- Non-goal: motorway decks joining the motorway (deck ends within `DECK_END_GAP` of the road): joins, not crossings.
- Anti-goal: a test that reads the clearance from the same hook it would hide behind (the surface is read both via
  `__mm.ground` and via a ray at the drawn meshes).

## Design

`tests/test_a3_overpass_headroom.py` (pytest + Playwright, like `tests/test_road_underpass.py`, whose `run`,
`needs_world` and `WORLD` it imports):

- **Crossings from the data:** every segment hit between a `bridge` road and a non-bridge `motorway` /
  `motorway_link` road with a lower `layer`, at least `DECK_END_GAP` (1 m, `world.js:208`) along the deck from both
  deck ends. Today exactly the 20 rows above (data-only test, no browser): count 20, the 11 deck ids above.
- **Headroom** at each crossing: `surface ≥ 4.5`, `underside ≥ 3.9` (lowest today 3.98; a regression floor, not a
  norm), `low − ribbon ≤ 0.05`.
- **No dip:** ±40 m along the carriageway, 1 m steps: `low − ribbon ≤ 0.05` everywhere, no 1 m step > 0.5 m.
- **No hit:** start on the carriageway's centre line 60 m before the crossing, heading along its `pts` (every one is
  `oneway`, so `pts` order is the driving direction), `__mm.setDamage(0)`, `__mm.sim(..., 33.3, 0.05, ['KeyW'], y0)`,
  then 40 × `__mm.step(0.1)`: never `bridge`, damage 0 at the end, no speed drop > 1 m/s between steps, one step within
  5 m of the crossing.

## Acceptance criteria

1. `tests/test_a3_overpass_headroom.py` exists and finds exactly the 20 crossings (11 decks) from the world file.
2. At all 20: deck surface − motorway surface ≥ 4.5 m; drawn underside − motorway surface ≥ 3.9 m; the drivable
   surface under the deck is the motorway ribbon (≤ 0.05 m above it).
3. ±40 m along each carriageway: no point > 0.05 m above the ribbon, no 1 m step > 0.5 m.
4. A car at 120 km/h passes under each of the 20 decks: never on the deck, no damage, no braking.
5. The new test is green on main without game code changes; `tests/test_road_underpass.py` and
   `node --test tests/*.test.mjs` stay green.

## Left to the builder

- Helper names inside the test file.
- If a world rebuild changes the crossing count, update `EXPECTED` with the new rows measured, never loosen the
  headroom thresholds.
