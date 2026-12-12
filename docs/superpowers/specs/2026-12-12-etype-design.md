# Rhy Cat, a classic British sports car (Jaguar E-Type look-alike) (#867) — design

## Intent

A new drivable car after tester Eric's idea (#851): a 1960s British sports coupé with the E-Type look — the long bonnet with the
power bulge, the round headlamps under glass covers, the fastback roof, the slim bumpers, the wire wheels. Unbranded, with an
invented in-game name, paintable, British racing green from the factory. Wired exactly like the other glTF cars (#521 pattern:
one pure module, one prepare tool, one `.glb`, credits).

## Assumptions

- **A1** [confirmed] Body: "Coupé" → the closed fastback coupé (the FHC), not the roadster. No visible driver figure is needed.
- **A2** [confirmed] Paint: "Lackierbar, Originalfarbe als Standard" → `paint: true` with a classic default colour of the
  enricher's choice, recorded here as such.
- **A3** [med] The default colour is **British racing green**, added as a new paint `brg` (`#1a5a3a`, en "British racing green",
  de "British Racing Green") at the end of `PAINTS`, the way silver metallic was added for the Rhy Estate (`carselect.js:18`,
  commit `d1e17c0c`). Rejected: an existing swatch as default — `swiss` red is a fine E-Type colour but not *the* one, and
  `meadow` (`#5f8a4c`) is an olive mid-green, not BRG. The hex is a shade lighter than the canonical `#004225` because dark body
  colours render near-black under the game's light (`docs/ai-notes/2026-10-22-vehicle-style-test.md`, "Machine Gray Metallic …
  near-black"). No own finish: the model's `Paint` role (metal 0.25, rough 0.35, as the estate's) stays.
- **A4** [high] Primary model: Sketchfab **"1962 Jaguar XKE Coupe"** by **tonielpro520** (the Rhy Estate's author), **CC BY 4.0**,
  uid `2cd3e69ac2244bb8a32199e394bc5f7b`, https://sketchfab.com/3d-models/1962-jaguar-xke-coupe-2cd3e69ac2244bb8a32199e394bc5f7b,
  **28 841 triangles**, 16 plain materials, one texture (the interior), 4.1 MB glb. Probed 2026-12-12 with the Sketchfab API:
  the file is in **millimetres at scale 1** (length 4 444, width 1 663, height 1 216; tyre diameter 647; wheelbase 2 437 — the
  real FHC is 4 453 × 1 657 × 1 224 mm, 2 438 mm wheelbase), the car's length runs along **−x** (head lamp glass at x 209–458,
  tail lamps at x 4 215–4 345), **+z is up**, y is lateral (−1 663…0). It fits the #368 budget (≤ 30 000 triangles, no
  simplifying needed, as the Model T and the Coupé). Fallback: **"1963 Jaguar E-Type Lightweight"** by **OUTPISTON**, CC BY-NC-SA
  4.0, uid `dee1eae5e83641d3b3740048ef5f78ac`, 33 893 triangles, metres, separate wheel nodes, the same export layout as the
  Rhy Coupé's 1M (`tools/prepare-coupe.mjs` is then the template; its `badges` texture material is dropped). Rejected: the two
  fishermans "for 3D-printing" coupés (one watertight solid, no wheels to split off), the 178k ddiaz-design Series 1 (six times
  the budget), the jbaker661 1961 (no materials at all), the Driver: San Francisco rip (a game asset, not a free model).
- **A5** [high] The primary model is **material-merged**: one node per material, so all four tyres are a single primitive
  (`rubber___tires`, x 591–3 675, z 0–647) and the wire wheels sit inside the `chrome` / `metal_1` / `metal_2` parts together with
  the bumpers and trim. The prepare tool therefore splits **per triangle**: a face whose centroid lies inside one of the four
  tyre cylinders (centre from the tyre primitive's bounds, radius 0.324 m + 0.02, lateral band = the tyre's width) goes to that
  wheel node; everything else is body. This is the estate's part-level test (`tools/prepare-estate.mjs:93`) applied per face.
- **A6** [med] The whitewall tyres (`rubber_white`) become plain black `Rubber`. Rejected: keeping them — whitewalls on a BRG
  E-Type read as US-market 1960s, not as the classic look the issue asks for.
- **A7** [med] The interior stays, as plain dark `Interior` (its one texture dropped, like the estate's); the cockpit camera needs
  it. No driver figure (A1).
- **A8** [med] Lamps: `glass_lamp` (the covered head lamps) → `LampHead`; `glass_lamp_rear` + `rear_lamp` → `LampTail`;
  `rear_signal` → `Amber`; `light` (grey reflectors, spanning both ends of the car, x 236–4 345) is split by end as the Coupé's
  mixed lamp part was (`tools/prepare-coupe.mjs:94`): the front 40 % → `LampHead`, the rest → `LampTail`.
- **A9** [med] Badges: the model has no badge node or material; the bonnet badge and the boot lettering, if modelled at all,
  sit inside the merged `chrome` part. The implementer checks the first render for anything brand-shaped and, if present, cuts
  those chrome faces by a small box in the tool (as the Coupé's `DROP` set does by node). Expected: nothing legible at 28k.
- **A10** [med] Names: en **Rhy Cat**, de **Rhy Katz**; class en "Classic sports car", de "Klassischer Sportwagen"; id `etype`
  (internal ids may name the original, as `mclaren`, `delorean`). Rejected: "Rhy E-Type" (Jaguar's model name is a trademark;
  the project rule is an invented name), "Rhy Longnose" (the Rhy Knight's description already owns "long nose").
- **A11** [high] Type chip `sport` (`carselect.js:184`), like the Rhy Coupé.
- **A12** [high] Nothing to wire for the garage, the gallery or the depot beyond the `VEHICLES` entry: the pickable ids derive
  from the table (`game.js:3551`, `vehicleIds`), the depot footprint from `collision` (`depot.js:15`).

## Goals

1. `etype` in `VEHICLES` (`game.js` ≈ line 3548), `export const ETYPE` in a new pure module `etype.js`, `type: 'sport'`,
   `paint: true, defaultPaint: 'brg'`, fallback `compact`, with the drive, camera, sound, crash and blinker blocks every car has.
2. `assets/etype.glb` built by `tools/prepare-etype.mjs` from the primary model, to the shared output contract (metres, +x forward,
   wheels on y = 0, origin on the axle midpoint, wheelbase **2.438 m**, nodes `etype` / `body` / `wheel_FL|FR|RL|RR`, roles
   `Paint` (`extras.paint`), `Glass`, `LampHead`, `LampTail`, `Amber`, `Chrome`, `Rubber`, `Black`, `Interior`;
   `EXT_meshopt_compression` only), ≤ 30 000 triangles.
3. A 14th paint `brg` for every paintable car.
4. Credits: `creditEtype` de/en in `strings.js`, the `<small data-i18n="creditEtype">` in `index.html`'s credits list, the
   README model list, `assets/etype.LICENSE.md`.
5. Shows in Choose car, the gallery and the vehicle depot (#553); a `CHANGELOG.md` entry under `[Unreleased]` → `### Added`.

## Non-goals

- No roadster variant, no opening bonnet, no driver figure, no new sound model (the Coupé's straight-six sound block, retuned).
- No new paint finish (no metallic BRG).
- No gallery screenshot (`docs/gallery/shots.json`) and no hub card change — those are separate passes.

## Numbers (Series 1 4.2 FHC, 1964–67)

- 4.2 l XK straight six, 265 hp (gross), rear-wheel drive, four gears, 240 km/h (**66.7 m/s**), 0–100 in about 7 s, 1 250 kg.
- Drive: `top 66.7, topNitro 92, accel 16, accelNitro 33, brake 24, reverse 8, reverseMax 13, grip 9, gripHandbrake 1.3,
  steerRate 2.7, airSteer 0.4`; `mass 1.1`; `engineAt [1.4, 0.7, 0]` (front mid-engine, behind the long bonnet);
  `collision { shape: 'circle', r: 1.2 }`.
- Wheels: from the tool's output (expected x ±1.219, |z| ≈ 0.64, r 0.324); `wheelR` and `wheels` copied from the tool's log, as
  every other glTF car does.
- Sound: `cylinders 6, idleRpm 700, shiftRpm 5200, limitRpm 5800, topKmh 240`, `gears [0, 55, 100, 160, 999]` (four speeds);
  horn two-tone `[330, 415]`; crash `weight 1.1`.
- Camera: `chase { dist 6.9, h 2.4 }, near { dist 4.6, h 1.7 }, cockpit eye [-0.45, 1.05, -0.35]` (a low seat far back;
  left-hand drive as the model), `bumper eye [2.3, 0.5, 0]` (the long nose), `drone { dist 18, h 12 }`.
- Blinkers: in the head lamps and in the tail lamps, positions from the model's lamp bounds (expected ≈ `[1.95, 0.6, 0.6]`,
  `[-2.05, 0.6, 0.6]`).

## Verification

- `node --test tests/etype.test.mjs tests/carselect.test.mjs tests/strings.test.mjs` (pure).
- One targeted Playwright file `tests/test_etype_model.py` (modelled on `tests/test_estate_model.py`): the model builds `ready`,
  ≤ 30 000 triangles, about 4.44 m long and 1.66 m wide, four wheel nodes (two steering) facing outwards, one head and one tail
  lamp material, `Paint` present and coloured, the `brg` swatch gives `#1a5a3a`; no console errors.

## Consequences

- Every paintable car gets a 14th swatch; `tests/carselect.test.mjs:11-15` (pinned at 13, silver last) changes with it.
- The about screen's credits list grows by one line in both languages.
- Landing order: #861–#865 (other new vehicles) are enriched in parallel and will all add adjacent lines to `game.js`
  (imports and the `VEHICLES` tail), `strings.js`, `index.html`'s credits, `README.md` and `CHANGELOG.md`. Whichever lands
  second rebases over trivially adjacent-line conflicts; nothing else is shared.
- Memory: the prepare tool runs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`; at 28k triangles it is
  far below the cap.
