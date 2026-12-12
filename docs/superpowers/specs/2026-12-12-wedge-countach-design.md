# Rhy Wedge (Lamborghini Countach look-alike) — design

Status: enriched headless 2026-12-12 for #861 (tester Eric's idea, split out of #851). No approval gate ran; the
Assumptions block in the issue lists every unaided decision.

## Intent

The wedge supercar of the 1980s in the car selection and the depot: a flat, angular mid-engined V12 with pop-up head
lamps and a rear wing, red from the factory, any colour the player likes. A glTF car like the Rhy Papaya (`mclaren.js`):
one pure module, one prepared GLB, one credit. The game already has two **modern** hypercars (Rhy Hyper, 300 km/h; Rhy
Papaya, 280 km/h, the corner car); this one is the **old-school** fast car: nearly as quick in a straight line, five
gears, a gated shifter, the least grip of the three, and the lowest roofline in the game.

## Goals

- `VEHICLES.wedge` (`wedge.js`, `export const WEDGE`), type `sport`, paintable, default paint **`swiss`** (the
  existing Swiss red swatch, `carselect.js:9`); no new swatch.
- `assets/wedge.glb` built by `tools/prepare-wedge.mjs` from the Sketchfab model below: 20 000–25 000 triangles,
  8 materials by role, no textures, no chrome highlights, opaque dark glass, ≤ 1000 KB (what
  `tests/test_credits.py` enforces for every hero car; the Hyper, Papaya and Estate GLBs are 860–930 KB).
- Appears in the car selection / gallery (`type: 'sport'`) and in the depot, both automatically
  (`vehicleIds()` → `depotLayout`, `game.js:3551`, `game.js:8832`).
- Credits: `strings.js` `creditWedge` en/de, `index.html` credits line, `README.md` model list,
  `assets/wedge.LICENSE.md`, a row in `docs/07-brands-and-permissions.md`, the two standard tests in
  `tests/test_credits.py`.

## Non-goals

- Scissor doors, door animation or separate door geometry: **„Nein, Türen bleiben zu"** [confirmed]. The doors stay
  closed, like every other car in the game.
- A new camera, sound system, paint mechanic or swatch.
- Any change to the other vehicles' entries or tests.

## Anti-goals

- A maker name, the bull badge, model lettering or a number plate anywhere on the model or in the UI.
- Chrome that puts white highlights on the car (the style test's "says Sketchfab" failure,
  `docs/ai-notes/2026-10-22-vehicle-style-test.md`).
- Hand-editing `assets/wedge.glb`: the GLB is only ever the output of `tools/prepare-wedge.mjs`.

## The model

Probed 2026-12-12 with the Sketchfab API (search `lamborghini countach`, downloadable only; the primary's archive was
downloaded and its `scene.gltf` read for the table below).

| | Primary | Fallback |
|---|---|---|
| Title | „1989 Lamborghini Countach" | „1989 Lamborghini Countach 25th Anniversary" |
| Author | SINNIK (https://sketchfab.com/sinnik) | ddiaz-design (https://sketchfab.com/ddiaz-design) |
| URL | https://sketchfab.com/3d-models/1989-lamborghini-countach-525b7214f99247758f6532e4e8f79605 | https://sketchfab.com/3d-models/1989-lamborghini-countach-25th-anniversary-75acd9a580574e128c0886d2bc5a2b21 |
| Licence | CC BY 4.0 (`license.txt` in the archive) | CC BY 4.0 |
| Geometry | 48 643 triangles, 19 mesh nodes `Object_5..23`, one mesh per material, 19 materials, 5 small textures, 1.2 MB glTF archive | 82 927 triangles, 30 materials, 19 textures, 3.8 MB |
| Why / why not | The author's own low-poly model ("Low poly 1988/89 Lamborghini Countach FREE DOWNLOAD!"); materials split by role, so paint, glass, lamps and the badge map by name; already near the budget | A "repositorio" account whose provenance is less clear; three times the materials, everything textured. Use only if the primary's download fails |

Rejected: „1985 Lamborghini Countach LP5000 QV" by outpiston (CC BY-NC-SA, 1.69 M triangles, 26 MB); „Lamborghini
Countach 5000QV" by heynic (CC BY, 175k, a re-upload of another user's model); „Free Lamborghini countach SE" by
ALIEEEN (CC BY, but the 2021 Countach, a modern car: it would be a third modern hypercar, not the wedge); the Diablo
models (1990s, no pop-up lamps).

### What the primary file contains (raw units; after the root node's matrix the front is **+z**, up **+y**, across **x**)

| Node | Material | Tris | Role in the game |
|---|---|---|---|
| Object_6 | `BodyMetal` (red) | 6 735 | **Paint** (`extras.paint: true`, white base, the swatch is the colour) |
| Object_9 | `Black` | 6 180 | **Black**: seals, grille slats, the wing's underside, sills. Its bounds reach raw y 1.905 (≈ 0.4 m above the roof, which `BodyMetal` ends at 1.361): inspect what sits up there (an antenna or an open-door pose would have to go; a wing stays) |
| Object_12, 14, 17, 13 | `Undermetal`, `Metal`, `WheelMetal`, `HeadlightMetal` | 14 300 | **Trim**: underbody, engine-cover slats, rims (`WheelMetal` turns with the wheels), the pop-up lamp housings. Grey plastic look (metalness ≤ 0.4, roughness ≥ 0.45), not mirror chrome |
| Object_23, 22 | `Handles`, `Mirrors` | 780 | Trim |
| Object_16 | `Tires` (textured) | 11 272 | **Rubber**: all four tyres in one mesh; the texture dropped |
| Object_5, 18, 19, 20, 8 | `SteeringWheel`, `Seating`, `Interior`, `DashControls`, `HoodInterior` | 7 380 | **Interior**: one dark grey role (the file's `Interior` is pure red and three of these are textured; the textures go) |
| Object_11 | `Windows` (BLEND, alpha 0.9) | 474 | **Glass** (`extras.glass: true`, opaque dark, alpha 0.3 as the Papaya's) |
| Object_15 | `HeadlightGlass` (BLEND) | 72 | Glass |
| Object_21 | `Lights` (white, both ends) | 1 014 | Split by end as `tools/prepare-mclaren.mjs` step 4 does: ahead of the axle midpoint → **LampHead** (`extras.lamp: 'head'`); behind → Trim (the reversing lamps stay plain) |
| Object_10 | `SignalLights` (red, both ends) | 390 | Split by end: behind → **LampTail** (`extras.lamp: 'tail'`); ahead → Black (the front indicators as dark lenses, not red) |
| Object_7 | `Logo` (textured) | 46 | **Dropped**: the bonnet badge |

Wheels: tyres (`Tires`) and rims (`WheelMetal`) each span both axles, so the tyre mesh's quadrants give the four wheel
centres, the wheelbase sets the scale (**2.5 m**, the Countach's 2 500 mm; raw ≈ 3.16 → k ≈ 0.79), and tyres and rims are
split by quadrant into `wheel_FL/FR/RL/RR` exactly as `tools/prepare-bulldog.mjs` does (its steps 2–3). Expected: length
≈ 4.17 m (raw 5.27), width ≈ 2.0 m body / 2.05 m with mirrors, roof ≈ 1.07 m, tyre radius ≈ 0.285 m.

Output contract: `tools/prepare-mclaren.mjs`'s (metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle
midpoint, node `wedge` > `body` + four wheel nodes, `EXT_meshopt_compression` only, asset extras with title, author,
licence, source). Frame: new = k · (z − cz, y − y0, x − cx) is a rotation about y (determinant +1); the head lamp mesh
must end at +x. Simplify to **20 000–25 000** triangles with the mclaren's `simplifyTo` loop; rebuild normals with the
40° crease.

## Decisions

| Topic | Decision | Source |
|---|---|---|
| Doors | Closed, no door geometry or animation. | User: „Nein, Türen bleiben zu" [confirmed] |
| Paint | **Paintable, the original colour as the default**: `paint: true, defaultPaint: 'swiss'`. The file's body is red (`BodyMetal` ≈ #b90300), the nearest existing swatch is Swiss red `#e0322d`; no new swatch. | User: „Lackierbar, Originalfarbe als Standard" [confirmed]; the swatch my call |
| Era | A 1988–90 Countach (25th Anniversary / 5000 QV), not a modern Lamborghini: the wedge is what makes it differ from the Hyper and the Papaya. | My call |
| In-game name | `veh_wedge_name` en/de **„Rhy Wedge"**; class en „Supercar", de „Supersportwagen"; the description names the V12 behind the seats, 290 km/h, the pop-up lamps, the wing and the red, never a maker. Different from „Rhy Tourer" (#865), „Rhy Boxer" (#862), „Rhy Pony" (#863). | My call (the „Rhy …" pattern) |
| Id and files | `wedge`: `wedge.js`, `assets/wedge.glb`, `assets/wedge.LICENSE.md`, `tools/prepare-wedge.mjs`, `tests/wedge.test.mjs`, `tests/test_wedge_model.py`. | Repo pattern (`mclaren`) |
| Type chip | `type: 'sport'` (`VEHICLE_TYPES`, `carselect.js:184`). | Code |
| Size | Wheelbase 2.5 m → 4.17 m long, ≈ 2.0 m wide, 1.07 m high. `scale: 1.0`; `wheels`/`wheelR` from the tool's printed wheel centres; `collision: { shape: 'circle', r: 1.2 }`. | Countach figures |
| Drive | 5.2 l V12, 455 PS, 1490 kg, 290 km/h: `drive: { top: 80.6, topNitro: 102, accel: 18.5, accelNitro: 36, brake: 28, reverse: 8, reverseMax: 14, grip: 8.75, gripHandbrake: 1.1, steerRate: 2.5, airSteer: 0.4 }`, `mass: 1.25`, `engineAt: [-0.9, 0.6, 0]`. Between the Papaya (77.8, grip 11.25) and the Hyper (83.3, grip 9.5) in speed, below both in grip: the tail-happy one. | Countach figures; tuning my call |
| Left-hand drive | `cockpit: { eye: [0.15, 0.95, -0.36] }` (the lowest eye in the game; the Papaya's is 1.0). Chase 7 / 2.2, near 4.6 / 1.5, bumper `[2.15, 0.4, 0]`, drone 18 / 12. | Italian car; my call |
| Sound | Twelve cylinders, five gears (`gears: [0, 55, 95, 140, 200, 999]`), `idleRpm 1000, shiftRpm 7000, limitRpm 7500, topKmh 290`, harmonics `[{ mul: 1, gain: 1, detune: 0 }, { mul: 2, gain: 0.5, detune: 4 }, { mul: 3, gain: 0.3, detune: -5 }, { mul: 6, gain: 0.15, detune: 6 }]`, `filter { idle: 400, open: 3200, offLoad: 0.5, q: 1.4 }`, `gain { idle: 0.06, rev: 0.08, load: 0.12 }`, `shiftTime 0.18` (a gated manual: slower than the Papaya's 0.08), `shiftDip 0.7, nitroHiss 0.09`; horn `notes: [392, 494], dur 0.7, gain 0.22, band 1500, wave 'square'`; crash `weight 1.25, thump 70, noise 1900, gain 1`. Must pass `checkSound` / `checkCrash` (`sound.js:120`). | My call, by ear |
| Materials | 8 roles: Paint, Black, Trim, Rubber, Interior, Glass, LampHead, LampTail; all five textures dropped; the interior dark grey, not the file's red. | Vehicle budget; my call |
| Blinkers | Two entries, in the head lamps and in the tail lamps, positions read off the prepared model's lamp bounds (the tool prints them). | Repo pattern |
| Changelog | One entry under `[Unreleased]` → `### Added`, German with an indented `- en:` line, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, credits the model. | Repo rule |
| Brands doc | Row „Lamborghini Countach shape" in `docs/07-brands-and-permissions.md`: not asked, look-alike, no badge/lettering/plate, name only in code, docs and changelog. | Repo rule |
| Landing order | #862, #863, #864, #865, #867 add vehicles in parallel and all touch `game.js` (`import` + `VEHICLES`), `strings.js`, `index.html` credits, `README.md`, `CHANGELOG.md`, `tests/test_credits.py`. Each PR rebases on `main` before merge; conflicts are one-line adjacent inserts. Nothing else to coordinate. | Caller |

## Weak GPU (#807)

Nothing to do: the depot gives only the nearest `DEPOT.nearMax` slots a real model (`game.js:8832`), the car is
lazy-loaded (`loadStep`, `gltfvehicle.js`), and the budget above keeps it at the Papaya's cost.

## Tests

- `node --test tests/wedge.test.mjs` (modelled on `tests/estate.test.mjs`): the entry's shape (`model`, `gltf`,
  `collision`, finite drive numbers, `checkSound`, `checkCrash`, two blinkers), wheels equal the tool's printed centres,
  `Math.round(top * 3.6) === 290`, twelve cylinders, five forward gears (`gearAt`), `paintable`,
  `defaultPaint === 'swiss'`, `buildableId` loading → `compact`, `statBars(WEDGE).top >= 9`. `node --test tests/*.test.mjs`
  stays green (`strings.test.mjs` en/de parity).
- Playwright, one file, foreground: `tests/test_wedge_model.py` modelled on `tests/test_estate_model.py`: builds `ready`,
  ≤ 25 000 triangles, length 4.17 ± 0.08 m, width 2.05 ± 0.08 m, four wheel nodes, two steering, one head and one tail
  lamp material, a `Paint` material carrying the chosen colour, wheels facing outwards; picking `ice` recolours the body,
  `swiss` is what the car-select shows as selected by default. No console errors.
- `tests/test_credits.py`: `test_wedge_model_is_credited_everywhere` and `test_wedge_model_is_committed_and_small` on the
  mclaren pair's template (`tests/test_credits.py:173-184`).

## Acceptance criteria

- [ ] `VEHICLES.wedge` exists (`wedge.js`), `type: 'sport'`, paintable, `defaultPaint: 'swiss'`, with the drive, mass,
      camera and sound values above; `node --test tests/wedge.test.mjs` passes.
- [ ] `assets/wedge.glb` is built by `tools/prepare-wedge.mjs` from the SINNIK model: 20 000–25 000 triangles, 8 materials
      by role, no textures, `Paint`/`Glass`/`LampHead`/`LampTail` extras, four wheel nodes, ≤ 1000 KB.
- [ ] No badge, lettering, plate or maker name on the model; no maker in any string or comment; the doors are closed and
      the car is 1.07 ± 0.1 m high (nothing left sticking up from the `Black` mesh).
- [ ] The car shows in the car selection as „Rhy Wedge" with class, description, stat bars and swatches, Swiss red
      selected by default; it appears in the depot.
- [ ] Head lamps, tail lamps, brake lights, hazards and blinkers work on it; the wheels roll and the front pair steers.
- [ ] `tests/test_wedge_model.py` passes on the GPU browser (foreground); `node --test tests/*.test.mjs` and
      `pytest tests/test_credits.py` green.
- [ ] Credits in `strings.js` (en/de), `index.html`, `README.md`, `assets/wedge.LICENSE.md`; brands-doc row; changelog
      entry.
- [ ] No other vehicle's entry or test changed.
