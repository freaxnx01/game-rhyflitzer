# Move the vehicle depot off the through road (#1301) — design

## Intent

Playtest 2026-12-02: driving past the vehicle depot (#553) always stutters. The strip on the DSM car park
(`depot.js:9`, centre 832.3 / −107.5) lies 13 m from a primary road (`1238832020`), so every pass-by enters
`DEPOT.build` (400 m, `stepDepot`, `index.html:8393`), lays the 21 slots out, adds their solids and covers
(`placeDepot`, `index.html:8337`), and starts loading models for every slot within `DEPOT.near` (100 m, `depotWants`,
`depot.js:53`). Fix: move the depot to a secluded spot no public road passes, keep it reachable (J list, `jumpToDepot`), and
shrink the radii so nothing is built or loaded until the player heads there.

## Measurements (2026-12-02, `data/world_hochrhein.json` + `terrain_hochrhein.mmh`, game metres)

"Public road" = every road class except service, footway, path, steps, cycleway, pedestrian (what a driver passes by).
Strip = the 130 × 30 m rectangle, axis-aligned (the layout runs along +x).

| Site | Centre | Public road to strip | Nearest service road | Terrain range over strip | Notes |
|---|---|---|---|---|---|
| Old: OSM car park `118856561` | 832.3 / −107.5 | **13 m** (primary `1238832020`) | 15 m | 0.23 m | the problem |
| C1: DSM car park `118856584` | 762 / 69.5 | 188 m (primary `1238832444`) | **0 m**, four aisles cross the strip | 0.15 m | cars would stand on aisles and the 508 m service road `118354900` |
| C2: meadow and field west of the DSM site | 400 / 170 | **211 m** (Südspange `-42003`; centre 229 m) | 48 m (`118856572`) | 1.28 m | no building within 80 m, no forest, water, stream, prop or car park; 514 m from the old depot; Eiken, 4 m south of the Eiken/Sisseln boundary (`123001743`) |
| C3: rapeseed field north of the DSM site | 710 / 110 | 226 m | 14 m | 0.54 m | next to a service loop road |

Scan: every 10 m cell of the Swiss core (x −400…2400, z −350…1300) for a 130 × 30 m rectangle clear of buildings (+20 m),
forests, water and car parks, ≥ 150 m from every public road, flat within 0.8 m (the site picked, 1.28 m, after a local search for the quietest spot). Of the other car parks only `118856584` holds a
130 × 30 m rectangle clear of buildings, and aisles cross it; a 90 × 20 m strip finds none farther than 83 m from a public road
except that one. So the new site is open ground, like the Crash-Platz (`crashyard.js:3`, a scanned meadow with a slab).

## Decisions

See the Assumptions block in the issue. In short:

- Site C2, centre **(400, 170)**, same 130 × 30 m strip and layout (`depotLayout` untouched).
- `DEPOT.build` 400 → **190**, `DEPOT.show` 300 → **180**. The centre is 229 m from the nearest public road, so a pass-by
  never builds. A player 165 m from the centre (slot ends 65 m out, `near` 100 m) already sees the models, hence show ≥ 165.
- A **concrete slab** under the strip and a 3 m apron (as `yardGround`, `index.html:2868`), 136 × 36 m, so it reads as a car park
  and not as cars on a crop. Trees and props keep out (`free()`, `index.html:2284`, like `inYard`).
- The slab hides in the 1952 layer with the rest of the depot (`eraHideDepot`, `index.html:8384`).
- J lands at the strip's west end facing east: `depotStart()` = `(x − len/2 + 2.7, z, 0)` = (337.7, 170), the same offset as
  today's (770 vs 767.3); `jumpToDepot` and the landmark's `jump` use it.

## Goals

1. Driving along any public road never builds the depot, loads a model or adds a collider.
2. Heading for the depot (from J, or across the meadow from a service road) behaves exactly as today.
3. The J list entry "Fahrzeug-Depot / Vehicle depot" still lists in Eiken and lands at the west end.

## Non-goals

- #1032 (models flicker grey ↔ model while standing at the depot): separate cause, not touched.
- No new road to the depot: the car drives across the meadow from the service road, J is the main way in.
- Delivery mode: `DEL.depots` (`index.html:7020`, `delivery.js:14`) are the pizza shops, unrelated.
- No change to `near`, `nearMax`, `keep`, `keepMax`, covers, boarding or the layout rules.

## Consequences

- Anyone who parked a habit on the old car park finds it empty again (OSM car park, bay lines stay).
- Driving the service road `118856572` (48 m from the strip) still loads the nearest models: it is the access road.
- The strip's terrain varies 1.28 m over 130 m; models stand on `groundH` per slot, the slab is draped 4 cm over the terrain.
- The slab is one 28 × 8 cell mesh: negligible, built once with the world (not on approach).
