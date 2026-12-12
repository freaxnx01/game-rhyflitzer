# Rhy Pony, a yellow 1960s convertible (#863) — design

## Intent

One of tester Eric's vehicle ideas (#851, 2026-11-10): a **1967 Ford Mustang convertible look-alike in yellow, roof down**. A new
drivable glTF car in the garage, built the way the Rhy Estate (#beb07da) and the Tin Lizzie (#521) were: one pure vehicle module,
one prepare tool, one glb, credited everywhere the other models are. Unbranded; the game stays non-commercial.

## Model

- **Primary:** Sketchfab "1965 Ford Mustang Convertible" by Kristian LaGrange (`kristian123`),
  https://sketchfab.com/3d-models/1965-ford-mustang-convertible-05f2a294087541ab82f681136d134344, **CC BY 4.0**,
  111 817 faces / 65 666 vertices, glTF archive 21 MB with 7 textures (Substance Painter). Roof down, the interior (bench seats,
  dash, steering wheel) modelled, chrome bumpers and trim, a "FORD" hood script, the pony-and-corral grille badge, a number plate.
  A first-generation Mustang: the 1965–66 body is the same shape as the 1967 convertible Eric means (the 1967 restyle widened
  the grille and the tail); as an unbranded look-alike the difference is invisible in the game.
  Probe 2026-12-12 via the Sketchfab API (`SKETCHFAB_API_TOKEN`, direnv). The identical-face-count "65' Ford Mustang
  Convertible" by DRIVER-FIRE and "TRAFFIC BEST CAR" by mohamedkssaybi are re-uploads of this model (same description), skipped.
- **Fallback** (if the primary's geometry does not separate into wheels and body, or the textures carry baked badges that cannot
  be dropped): Sketchfab "ford mustang gt convertible 1968" by `shindedhirendra780`,
  https://sketchfab.com/3d-models/ford-mustang-gt-convertible-1968-e292340dbdd64d269bf111be131df282, CC BY 4.0, 617 770 faces,
  no textures, 10 MB; heavier to simplify but plain materials from the start.

## Decisions

- **Name:** English **Rhy Pony**, German **Rhy Pony** (vehicle id `pony`); class en "Convertible", de "Cabriolet"; gallery type
  `sport`.
- **Paint:** paintable (`paint: true`), **yellow as the factory colour** — `defaultPaint: 'sunflower'`, the existing
  `#ffc61a` swatch (`carselect.js:7`). No new paint is added.
- **Unbranded:** the hood script, the grille pony and corral, the fender emblems, the fuel-cap emblem, the hub-cap centres and the
  number plate go (dropped meshes or body-coloured flush, as the Mazda/Estate did). No texture ships: plain materials by role
  like `tools/prepare-estate.mjs`, so no baked lettering can slip through.
- **Open top:** the car stays roof down. The interior is kept and gets its own `Interior` role in a cream/tan tone (in an open car
  the seats are what you see); no soft-top, no boot cover, no roof-up variant.
- **Chrome:** bumpers, grille surround and trim map to the house `Chrome` role (metalness 0.5, roughness 0.3) — the budget note
  forbids mirror chrome (`docs/ai-notes/2026-10-22-vehicle-style-test.md`, "Proposed vehicle budget").
- **Budget:** simplify to **24–30k triangles**, ≤ 8 materials by role, opaque dark windscreen (`Glass` role), lamps as
  `LampHead`/`LampTail` roles, `EXT_meshopt_compression` only; glb ≤ 1 MB.

## Numbers (1967 Mustang convertible, 289 V8)

- 4.66 m long, 1.80 m wide, **2.74 m wheelbase** (108 in), 14-inch wheels (tyre r ≈ 0.33 m), about 1.45 t; left-hand drive.
- 289 cu in V8, 200 hp, rear-wheel drive, four-speed; **185 km/h** (51.4 m/s), 0–100 in about 9 s; drum brakes and bias-ply
  tyres: brakes weaker and grip lower than the Estate, a little tail-happy.
- Table entry (provisional; the wheel positions come from the prepare tool's console): `drive: { top: 51.4, topNitro: 75,
  accel: 13, accelNitro: 28, brake: 18, reverse: 7, reverseMax: 11, grip: 8, gripHandbrake: 1.5, steerRate: 2.4, airSteer: 0.4 }`,
  `mass: 1.2`, `collision: { shape: 'circle', r: 1.25 }`, `engineAt: [1.7, 0.7, 0]`; sound: 8 cylinders, idle 650, shift 4500,
  limit 5000 rpm, `gears: [0, 40, 75, 115, 999]`, a lazy V8 burble like the Bulldog's harmonics, a two-tone horn `[349, 440]`.
- Cameras as the Estate's; the cockpit eye on the left seat `[-0.25, 1.15, -0.38]` — nothing above it to clip.

## Goals

1. `pony` in `VEHICLES` (`game.js`), `type: 'sport'`, `paint: true`, `defaultPaint: 'sunflower'`, fallback `compact`.
2. `assets/pony.glb` built by `tools/prepare-pony.mjs` to the house output contract (metres, +x forward, origin on the axle
   midpoint, `body` + four `wheel_*` nodes, roles with the `paint`/`glass`/`lamp` extras).
3. Shows in Choose car (yellow by default), the gallery (`sport` chip), the vehicle depot (#553) and as a remote car.
4. Credited: `strings.js` `creditPony` de/en, `index.html` credits `<small>`, README "3D models", `assets/pony.LICENSE.md`,
   CHANGELOG.

## Non-goals

No roof mechanism, no new paint swatch, no textures, no own engine/horn samples (the synth parameters only), no changes to
`carselect.js`/`gltfvehicle.js`.

## Assumptions

- **A0** [confirmed] Paint: "Lackierbar, Originalfarbe als Standard" → `paint: true`, yellow is the default colour.
- **A1** [high] Primary model: the kristian123 1965 convertible (CC BY 4.0, 112k faces) rather than an exact 1967. Rejected: the
  1968 GT convertible (618k, untextured, fallback only) and the fastback/Shelby models (not convertibles). The API probe found no
  downloadable 1967 convertible; the 1965–67 bodies differ only in grille and tail details.
- **A2** [med] In-game name **Rhy Pony** in both languages, class "Convertible"/"Cabriolet", type `sport`. Rejected: "Rhy Cabrio"
  as the German name; the other look-alikes keep one name across languages (`strings.js:852`/`1930`, Rhy Papaya).
- **A3** [med] Factory yellow is the existing `sunflower` swatch (`carselect.js:7`). Rejected: a new pale "Springtime Yellow" paint,
  which would add a swatch to every paintable car as the Estate's silver did (`carselect.js:18`).
- **A4** [high] Interior kept, cream seats, no soft-top or boot cover; chrome as the house `Chrome` role; badges and plate removed;
  plain materials, no textures — all per `tools/prepare-estate.mjs:30-50` and the budget note.
- **A5** [high] Drive and sound numbers above (289 V8, four-speed, 185 km/h, drum brakes). Rejected: the six-cylinder base car.

## Consequences

- `tests/test_carselect.py` counts "Car 1 of 21/22" and "Garage · 21 vehicles" (`beb07da` bumped them by one): this car bumps
  them by one again. **Landing order:** #861, #862, #864, #865, #867 are enriched in parallel and each adds a vehicle touching
  `game.js`, `strings.js`, `index.html`, `README.md`, `CHANGELOG.md`, `tests/test_carselect.py`, `tests/test_credits.py`; the PR
  that lands second rebases and re-counts. Nothing else to coordinate.
- Selecting the Pony from a car in the factory navy switches the paint to sunflower automatically; a paint the player chose stays
  (`gltfvehicle.js:31-34`).
- One more ~0.9 MB glb, fetched only when the car is chosen; the gallery's `sport` count grows by one.
