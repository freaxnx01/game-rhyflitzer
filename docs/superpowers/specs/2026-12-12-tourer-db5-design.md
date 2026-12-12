# Rhy Tourer (Aston Martin DB5 look-alike) — design

Status: enriched headless 2026-12-12 for #865 (tester Eric's idea, split out of #851). No approval gate ran; the
Assumptions block in the issue lists every unaided decision.

## Intent

A grand tourer of 1964 in the car selection and the depot: the DB5 shape everyone knows, silver birch from the
factory, any colour the player likes. A glTF car like the Rhy Estate (#estate, `estate.js`): one pure module, one
prepared GLB, one credit. No gadgets, no spy, no film: a handsome 1960s GT with a straight six, nothing more.

## Goals

- `VEHICLES.tourer` (`tourer.js`, `export const TOURER`), type `sport`, paintable, default paint **silver birch**.
- `assets/tourer.glb` built by `tools/prepare-tourer.mjs` from the Sketchfab model below, inside the vehicle budget
  of `docs/ai-notes/2026-10-22-vehicle-style-test.md` (≤ 25k triangles, ≤ 8 materials by role, no textures, no
  chrome highlights, opaque dark glass, ≤ 500 KB).
- Appears in the car selection / gallery (`type: 'sport'`) and in the depot, both automatically
  (`vehicleIds()` → `depotLayout`, `game.js:3551`, `game.js:9105`).
- Credits: `strings.js` `creditTourer` en/de, `index.html` credits line, `README.md` model list,
  `assets/tourer.LICENSE.md`, a row in `docs/07-brands-and-permissions.md`.

## Non-goals

- Gadgets, ejector seat, revolving plates, any 007 reference in strings, code comments or the changelog.
- A new camera, sound system or paint mechanic. Only one new swatch.
- Any change to the other vehicles' entries or tests.

## Anti-goals

- A maker name, wings badge, model lettering or the real plate anywhere on the model or in the UI.
- Chrome that puts white highlights on the car (the style test's "says Sketchfab" failure).
- Hand-editing `assets/tourer.glb`: the GLB is only ever the output of `tools/prepare-tourer.mjs`.

## The model

Probed 2026-12-12 with the Sketchfab API (search `aston martin db5`, downloadable only).

| | Primary | Fallback |
|---|---|---|
| Title | „Aston Martin DB5" | „1964 Aston Martin DB5" |
| Author | AngryBearr (https://sketchfab.com/AngryBearr) | BrodyFelch (https://sketchfab.com/BrodyFelch) |
| URL | https://sketchfab.com/3d-models/aston-martin-db5-bf1fe23e1578417ab11db67dc89fbe32 | https://sketchfab.com/3d-models/1964-aston-martin-db5-42fad153d2f04b2bb6d726b40f757df7 |
| Licence | CC BY 4.0 | CC BY 4.0 |
| Geometry | 52 750 triangles, 21 mesh nodes `Object_2..22`, 16 materials, 12 textures, 43 MB archive | 34 374 triangles, 3 meshes, 2 textured materials (`Base`, `Details`), 20 MB |
| Why / why not | Materials are split by role, so paint, glass, lamps and badges can be mapped by name; the author's own work ("Mid Poly Model for free usage") | Everything is baked into two textures: paint and badges cannot be separated without repainting textures; wheels joined into the body. Use only if the primary's download fails |

Rejected: „1964 Aston Martin DB5 Vantage" by outpiston (CC BY-NC-SA 4.0, 175k triangles): its description says
"MODEL AND TEXTURE FROM FORZA MOTORSPORT 4", so the uploader does not own what the licence grants.

### What the primary file contains (raw units; the long axis is **y**, up is **z**, front at **−y**)

| Node | Material | Tris | Role in the game |
|---|---|---|---|
| Object_14 | `Car_paint_coated` | 13 769 | **Paint** (`extras.paint: true`, white base, the swatch is the colour) |
| Object_16, 17, 2 | `Chrome2` | 22 178 | **Trim**: bumpers, grille, window frames. Grey plastic look (metalness ≤ 0.5, roughness ≥ 0.3), not mirror chrome |
| Object_8, 10, 21 | `Material.008`, `Material.012` | 966 | Trim |
| Object_19 | `Material.005` (textured) | 1 792 | **Rubber**: all four tyres in one mesh |
| Object_22 | `chrome` (textured) | 10 000 | **Rims**: all four wire wheels in one mesh; plain grey, the texture (and any badge on it) dropped |
| Object_3 | `Headlight` (textured) | 72 | **LampHead** (`extras.lamp: 'head'`) |
| Object_13 | `backlight` (textured) | 672 | **LampTail** (`extras.lamp: 'tail'`) |
| Object_11 | `Transparent_Glass` | 256 | **Glass** (`extras.glass: true`, opaque dark, alpha 0.3 as the estate's) |
| Object_12 | `Wood` | 512 | Interior wood (dash); may merge into Trim if the role count exceeds 8 |
| Object_5, 6, 18 | `Material.006` (black) | 943 | **Black**: interior, seals, underside |
| Object_20 | `Material.009` (textured) | 296 | Black (exhaust / underbody) |
| Object_15 | `Aston_Martin` (textured) | 956 | **Dropped**: the badges and lettering (bonnet, grille, boot) |
| Object_4 | `Material` (BLEND plane, 2 tris) | 2 | **Dropped**: the ground shadow plane |
| Object_9 | `Material.010` | 180 | Front number plate: **dropped** |
| Object_7 | `Material.002` (textured) | 156 | Rear plate / lamp strip: inspect; plate → dropped, lamp → LampTail |

Wheels: the tyres (Object_19) span both axles, so the tyre mesh's quadrants give the four wheel centres, the
wheelbase sets the scale (**2.489 m**, the DB5's 98 in), and tyres and rims are split by quadrant into
`wheel_FL/FR/RL/RR` exactly as `tools/prepare-bulldog.mjs` does (its steps 2–3). Expected tyre radius ≈ 0.33 m.

Output contract: `tools/prepare-estate.mjs`'s (metres, +x forward, +y up, +z right, wheels on y = 0, origin on the
axle midpoint, node `tourer` > `body` + four wheel nodes, `EXT_meshopt_compression` only, asset extras with title,
author, licence, source). Simplify to **20 000–25 000** triangles with the estate's `simplifyTo` loop; rebuild
normals with the 40° crease.

## Decisions

| Topic | Decision | Source |
|---|---|---|
| Paint | **Paintable, silver birch as the default** (`paint: true, defaultPaint: 'birch'`). | User: „Lackierbar, Originalfarbe als Standard" [confirmed] |
| New swatch | `PAINTS` gets `{ id: 'birch', hex: '#c9cbc3', nameKey: 'paintBirch', finish: { metalness: 0.5, roughness: 0.3 } }` after `silver`; en „Silver birch", de „Silberbirke". It shows for every paintable car, as `silver` did for the estate (`carselect.js:18`, CHANGELOG 2026-11-08). | My call |
| In-game name | `veh_tourer_name` en/de **„Rhy Tourer"**; class en „Grand tourer", de „Gran Turismo"; the description names the straight six, 233 km/h, the silver birch and the wood dash, never a maker, a film or a gadget. | My call (the „Rhy …" pattern) |
| Id and files | `tourer`: `tourer.js`, `assets/tourer.glb`, `assets/tourer.LICENSE.md`, `tools/prepare-tourer.mjs`, `tests/tourer.test.mjs`, `tests/test_tourer_model.py`. | Repo pattern (`estate`) |
| Type chip | `type: 'sport'` (`VEHICLE_TYPES`, `carselect.js:184`). | Code |
| Size | Wheelbase 2.489 m → 4.57 m long, ≈ 1.68 m wide, 1.32 m high. `scale: 1.0`; `wheels`/`wheelR` from the tool's printed wheel centres; `collision: { shape: 'circle', r: 1.2 }`. | DB5 figures |
| Drive | 4.0 l straight six, 282 bhp, 1465 kg, 233 km/h: `drive: { top: 64.7, topNitro: 90, accel: 15, accelNitro: 32, brake: 25, reverse: 8, reverseMax: 13, grip: 9, gripHandbrake: 1.4, steerRate: 2.6, airSteer: 0.4 }`, `mass: 1.2`, `engineAt: [1.5, 0.75, 0]`. Between the estate (57.5 / 13.5) and the coupé (69.4 / 18.5). | DB5 figures; tuning my call |
| Right-hand drive | Cockpit eye on the right, `cockpit: { eye: [-0.25, 1.05, 0.35] }` (the mini sits right too, `game.js` `mini.camera`). Chase 6.9 / 2.4, near 4.6 / 1.7, bumper `[2.2, 0.5, 0]`, drone 18 / 12. | UK car; my call |
| Sound | Six cylinders, five gears (`gears: [0, 50, 85, 125, 170, 999]`), `idleRpm 750, shiftRpm 5500, limitRpm 5800, topKmh 233`, a smoother filter than the coupé's (`open` ≈ 2600), horn `notes: [330, 415]`, `dur 0.8`, crash `weight 1.2`. Must pass `checkSound` / `checkCrash`. | My call, by ear |
| Blinkers | Two entries, in the head lamps and in the tail lamps, positions read off the prepared model's lamp bounds (the tool prints them). | Repo pattern |
| Changelog | One entry under `[Unreleased]` → `### Added`, German with an indented `- en:` line, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, credits the model. | Repo rule |
| Brands doc | Row „Aston Martin DB5 shape" in `docs/07-brands-and-permissions.md`: not asked, look-alike, no badge/lettering/plate, name only in code, docs and changelog. | Repo rule |
| Landing order | #861, #862, #863, #864, #867 add vehicles in parallel and all touch `game.js` (`import` + `VEHICLES`), `strings.js`, `index.html` credits, `README.md`, `CHANGELOG.md`. Each PR rebases on `main` before merge; conflicts are one-line adjacent inserts. Nothing else to coordinate. | Caller |

## Weak GPU (#807)

Nothing to do: the depot gives only the nearest `DEPOT.nearMax` slots a real model (`game.js:8824`), the car is
lazy-loaded (`loadStep`, `gltfvehicle.js`), and the budget above keeps it at the estate's cost.

## Tests

- `node --test tests/tourer.test.mjs`: the entry's shape (`model`, `gltf`, `collision`, finite drive numbers,
  `checkSound`, `checkCrash`, two blinkers), wheels equal the tool's printed centres, `top * 3.6 ≈ 233`, six
  cylinders, five forward gears (`gearAt`), `paintable`, `defaultPaint === 'birch'`, `PAINTS` has `birch` with a
  metallic finish, `buildableId` loading → `compact`, `statBars(TOURER).top >= 7`. `node --test tests/*.test.mjs`
  stays green (`strings.test.mjs` en/de parity).
- Playwright, one file, foreground: `tests/test_tourer_model.py` modelled on `tests/test_estate_model.py`:
  builds `ready`, ≤ 25 000 triangles, length 4.57 ± 0.05 m, width 1.68 ± 0.08 m, four wheel nodes, two steering,
  one head and one tail lamp material, a `Paint` material carrying the chosen colour, wheels facing outwards;
  picking `birch` sets metalness 0.5 and `#c9cbc3`, `navy` gives the body's own finish back. No console errors.

## Acceptance criteria

- [ ] `VEHICLES.tourer` exists (`tourer.js`), `type: 'sport'`, paintable, `defaultPaint: 'birch'`, with the drive,
      mass, camera and sound values above; `node --test tests/tourer.test.mjs` passes.
- [ ] `assets/tourer.glb` is built by `tools/prepare-tourer.mjs` from the AngryBearr model: 20 000–25 000 triangles,
      ≤ 8 materials by role, no textures, `Paint`/`Glass`/`LampHead`/`LampTail` extras, four wheel nodes, ≤ 500 KB.
- [ ] No badge, lettering, plate or maker name on the model; no maker, film or gadget in any string or comment.
- [ ] The car shows in the car selection as „Rhy Tourer" with class, description, stat bars and swatches, and the
      new „Silver birch" / „Silberbirke" swatch is selected by default; it appears in the depot.
- [ ] Head lamps, tail lamps, brake lights, hazards and blinkers work on it; the wheels roll and the front pair steers.
- [ ] `tests/test_tourer_model.py` passes on the GPU browser (foreground); `node --test tests/*.test.mjs` green.
- [ ] Credits in `strings.js` (en/de), `index.html`, `README.md`, `assets/tourer.LICENSE.md`; brands-doc row;
      changelog entry.
- [ ] No other vehicle's entry or test changed.
