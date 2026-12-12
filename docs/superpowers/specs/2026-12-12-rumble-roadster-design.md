# Rhy Rumble, a 1930 Model A roadster look-alike (#864) — design

## Intent

One of tester Eric's vehicle ideas (#851, 2026-11-10): a **Ford vintage roadster** look-alike. A new drivable glTF car in the
garage, built the way the Tin Lizzie (#521, `modelt.js`, `tools/prepare-modelt.mjs`) and the Rhy Estate (`beb07da`) were: one
pure vehicle module, one prepare tool, one glb, credited everywhere the other models are. Unbranded; the game stays
non-commercial.

It is a **second vehicle, not a variant of the Tin Lizzie**: an open two-seater 1928–31 Model A roadster, noticeably quicker
(real Model A numbers: 105 km/h against the T's 72), paintable, Rhine blue from the factory against the T's black, no roof
against the T's closed top. Both cars share the vintage silhouette (fenders, running boards, upright radiator, spoked wheels);
everything else reads as a different car.

## Model

**Probe 2026-12-12** via the Sketchfab API (`SKETCHFAB_API_TOKEN`, direnv): 19 queries (`ford model a roadster`, `model a
phaeton`, `1931 ford roadster`, `hot rod roadster`, …) over downloadable models. **No downloadable Model A roadster exists.** The
Model A hits are a closed Tudor sedan, a voxel coupé, a 1 272-face Minecraft block car and two hot-rod coupés with exposed
engines; the open 1920s/30s cars are either not a Model A (generic Morgan-style roadster, Cadillac V-16 at 2.1 M faces, Bugatti
and Delage under CC BY-NC-ND) or far over budget.

- **Primary:** Sketchfab "Ford Model A downloadable" by Libau Media (`robinmikart`),
  https://sketchfab.com/3d-models/ford-model-a-downloadable-a47c505c928c4706b32231ac4c8f802a, **CC BY 4.0**, 38 262 faces /
  20 987 vertices, glTF archive 452 kB, one texture (the number plate only), plain materials otherwise. **The same author and
  the same plain style as the Tin Lizzie's model** (`tools/prepare-modelt.mjs:1-2`), so the two vintage cars match each other.
  It is a **Tudor sedan; the prepare tool cuts it down to a roadster.** The author made it as a base "to be able to base 4 door
  models on it, open top models, trucks" (model description), and the probe of its glTF shows the cut is clean:
  - frame: +z forward, +x left, y up; 1 unit ≈ 1.66 cm (wheel centres z +76.8 / −81.2 = 158 u = the 2.629 m wheelbase);
    ground at y −17.7 u; wheels 46 u across (r ≈ 0.38 m, the 21-inch wheels of 1928–29)
  - the cabin is one node `body` with materials `body_1`/`body_2` (shell), `interior` (floor, panels, headliner), `metal`
    (trim), `Glass` (the rear and rear side windows, 4 triangles), `grille`, `mirror`; the doors are nodes `door left`/`door
    right` (shell `body_2` y 16–83 u, window frame `body_1`/`metal`/`Glass` y 49–83 u); the windscreen is its own node
    `Plane_Glass_0` (z 16 u, y 52–83 u); the rear window `Plane.001_Glass_0`; the bench seats `seat front`/`seat rear`; the
    steering wheel its own node; the wheels four groups `wheel front left` … (`grille` = spokes, `white_wall`, `rims`, `metal`);
    a `spare` wheel on the tail; a `license plate and rear light` node with the plate (textured) and the tail lamp
  - the Ford oval is the 70-triangle `body_Material.002_0` on the radiator shell top (y 53–55 u, z 86 u): dropped
  - door sill / beltline at y ≈ 53 u (≈ 1.18 m above ground), roof at 96 u (1.89 m)
- **Fallback** (only if the cut body looks wrong in the browser check, e.g. the shell is single-sided and shows holes from the
  chase cam that a deck box cannot cover): Sketchfab "Low-Poly 1930's Generic Sports Car" by `unknownfromradio`,
  https://sketchfab.com/3d-models/low-poly-1930s-generic-sports-car-d3787602494d45f391e33763f9840eea, CC BY 4.0, 16 273 faces,
  an open generic 1930s roadster used as is (no cut; it is not a Model A shape, so the name and description stay generic).

## Decisions

| Topic | Decision | Source |
|---|---|---|
| Own car | A second vehicle beside the Tin Lizzie: `rumble`, `rumble.js`, `assets/rumble.glb`, `assets/rumble.LICENSE.md`, `tools/prepare-rumble.mjs`, `tests/rumble.test.mjs`, `tests/test_rumble_model.py`. | User: „Eigener Model-A-Roadster" [confirmed] |
| Paint | **Paintable, Rhine blue as the default** (`paint: true, defaultPaint: 'rhine'`, the existing `#2f6a96` swatch, `carselect.js:10`) — the Washington Blue of the 1930 roadster. No new swatch. | User: „Lackierbar, Originalfarbe als Standard" [confirmed]; swatch my call |
| In-game name | `veh_rumble_name` en/de **„Rhy Rumble"** (after the rumble seat, the roadster's signature); class en „Vintage roadster", de „Oldtimer-Roadster"; the description names the open two-seater, 105 km/h, three gears, the rumble seat and the ahooga horn, never a maker. Differs from Rhy Tourer (#865), Rhy Boxer (#862), Rhy Pony (#863). | My call (the „Rhy …" pattern) |
| Type chip | `type: 'everyday'` like the Tin Lizzie (`modelt.js:7`): the people's car of 1930, not a sports car. | My call |
| Roadster cut | In the prepare tool, after baking the node transforms: drop `seat rear`, `Plane.001_Glass_0`, `body_Glass_0`, the door window frames (`door * body 1/metal/Glass`), the plate, `Material.002`; **clip** the `body` node's `body_1`/`body_2`/`interior`/`metal` primitives and the doors' `body_2` at the plane **y = 56 u** (≈ 1.23 m, just above the sill), splitting straddling triangles so the beltline is a straight edge; the cowl and windscreen posts (z > 10 u) are kept up to the windscreen top (y ≤ 86 u), everything above that goes (the roof header). Then two primitives from `box()` (`tools/prepare-modelt.mjs`): a **rear deck** in the `Paint` role closing the rear compartment (game metres: at `[-1.28, 1.18, 0]`, size `[0.96, 0.05, 1.24]`) with a thin lid seam box, and a **folded top** bundle in a dark `Hood` role behind the seat (at `[-0.76, 1.27, 0]`, size `[0.3, 0.18, 1.2]`). The front bench, dash, steering wheel, windscreen and mirrors stay. | Probe above; my call |
| Open cockpit | **No driver figure** — no car in the game has one; the open bench, the steering wheel and the folded top are what read as "open car" from the chase cam, as the Rhy Pony does (#863 spec). The cockpit eye sits on the left seat **below the windscreen header**, `cockpit: { eye: [-0.3, 1.45, -0.25] }`, so the frame's top bar stays in view (the Tin Lizzie's eye `[-0.3, 1.65, -0.18]`, `modelt.js:12`, sits under its roof). | Caller; my call |
| Materials | Roles as `tools/prepare-estate.mjs`: `body`/`body_1`/`body_2` → `Paint` (white, `extras.paint`, metal 0.25, rough 0.35); `metal`, `mirror` → `Chrome` (house role, metal 0.5, rough 0.3: the nickel radiator shell, bumpers, lamp bodies); `grille` on the body → `Black` (radiator core), on the wheels → `Spokes` (cream `[0.55, 0.5, 0.38]`); `rims` → `Spokes`; `white_wall` → `WhiteWall` (`[0.75, 0.74, 0.7]`, rough 0.9) with the tyre faces in `Rubber`; `interior` → `Interior` (tan leather `[0.3, 0.19, 0.11]`, rough 0.7); `Glass` → `Glass` (opaque dark, `extras.glass`); `light` → `LampHead`; `tail_light`, `rear_glass` → `LampTail`; `number_plate`, `Material.002` → dropped. No texture ships. | Repo pattern |
| Size | Wheelbase **2.629 m** (103.5 in); ≈ 3.7 m long bumper to bumper, 1.85 m over the fenders; `scale: 1.0`; `wheels`/`wheelR` from the tool's printed centres (expected `[[1.31, 0.76], [-1.31, 0.76]]`, `wheelR 0.38`); `collision: { shape: 'circle', r: 1.1 }` as the Tin Lizzie's. | Model A figures; probe |
| Drive | 3.3 l L-head four, 40 hp, 105 km/h, three-speed, four-wheel mechanical brakes, 980 kg: `drive: { top: 29.2, topNitro: 42, accel: 7, accelNitro: 16, brake: 16, reverse: 5, reverseMax: 8, grip: 7, gripHandbrake: 1.4, steerRate: 2.2, airSteer: 0.3 }`, `mass: 0.95`, `engineAt: [1.3, 0.85, 0]`. Everything a notch above the Tin Lizzie (`modelt.js:9`: 20 / 5 / 12 / 6). | Model A figures; tuning my call |
| Sound | Four cylinders, three gears (`gears: [0, 25, 55, 999]`), `idleRpm 450, shiftRpm 2000, limitRpm 2300, topKmh 105`, the Tin Lizzie's harmonics with a slightly brighter filter (`open` 1500), `shiftTime 0.3`; the **ahooga** klaxon as a two-note sawtooth horn `notes: [175, 233], dur: 0.9, gain: 0.22, band: 800`; crash `weight 1.0, thump 62, noise 1500`. Must pass `checkSound` / `checkCrash`. | My call, by ear |
| Cameras | `chase: { dist: 6.9, h: 2.6 }, near: { dist: 4.6, h: 1.9 }, bumper: { eye: [1.75, 0.75, 0] }, drone: { dist: 18, h: 12 }` and the cockpit eye above. | Tin Lizzie's, my call |
| Blinkers | Two entries: in the head lamps and at the left tail lamp, read off the prepared model's lamp bounds (the tool prints them; expected `[[1.47, 1.05, 0.41], [-1.77, 0.77, 0.76]]`). | Repo pattern |
| Budget | After the cut, simplify to **22–30k triangles**, ≤ 10 materials, opaque windscreen, `EXT_meshopt_compression` only, glb ≤ 1 MB (`docs/ai-notes/2026-10-22-vehicle-style-test.md`, "Proposed vehicle budget"). | Repo rule |
| Credits | `strings.js` `creditRumble` en/de, `index.html` credits `<small>` after `creditEstate`, README "3D models" bullet, `assets/rumble.LICENSE.md` (title, author, source, CC BY 4.0, modifications incl. the roadster cut), CHANGELOG entry (de + `- en:`), `tests/test_credits.py` pair. | Repo rule |
| Brands doc | Row „Ford Model A roadster shape" in `docs/07-brands-and-permissions.md` (table at line 17): not asked, look-alike, no badge, plate or lettering, name only in code, docs and changelog. | Repo rule |
| Landing order | #861, #862, #863, #865, #867 add vehicles in parallel and all touch `game.js` (`import` + `VEHICLES`), `strings.js`, `index.html` credits, `README.md`, `CHANGELOG.md`, `tests/test_carselect.py` (the `Car 1 of N` / `Garage · N` counts, lines 93–96, 192–194, 260) and `tests/test_credits.py`. Each PR rebases on `main` before merge and re-counts; conflicts are one-line adjacent inserts. Nothing else to coordinate. | Caller |

## Weak GPU (#807)

Nothing to do: the car is lazy-loaded (`loadStep`, `gltfvehicle.js`), the depot gives only the nearest slots a real model, and
the budget keeps it at the Tin Lizzie's cost.

## Tests

- `node --test tests/rumble.test.mjs`: the entry's shape (`model`, `gltf`, `collision`, finite drive numbers, `checkSound`,
  `checkCrash`, two blinkers), wheels equal the tool's printed centres, `top * 3.6 ≈ 105` and quicker than `MODEL_T.drive.top`,
  four cylinders, three forward gears (`gearAt`), `paintable`, `defaultPaint === 'rhine'`, `paintOnSelect` from navy gives
  `rhine`, `buildableId` loading → `compact`.
- `tests/test_rumble_model.py` (one Playwright file, GPU browser, foreground): state ready, ≤ 30 000 triangles, length
  3.6–3.8 m, width 1.75–1.9 m, 4 wheel nodes / 2 steering, one head and one tail lamp material, `"Paint"` material and a
  `paintColor`, wheels facing outwards, **the body's highest point lies below 1.6 m except the windscreen** (the roof is gone:
  `carSize().h` ≤ 1.65), Rhine blue in Choose car by default.
- `tests/test_credits.py`: credited everywhere, glb 50 kB–1 MB.

## Goals

1. `rumble` in `VEHICLES` (`game.js:3532` area), `type: 'everyday'`, `paint: true`, `defaultPaint: 'rhine'`, fallback `compact`.
2. `assets/rumble.glb` built by `tools/prepare-rumble.mjs` to the house output contract (metres, +x forward, origin on the axle
   midpoint, `body` + four `wheel_*` nodes, roles with the `paint`/`glass`/`lamp` extras), the roof cut off as above.
3. Shows in Choose car (Rhine blue by default), the gallery (`everyday` chip), the vehicle depot (#553) and as a remote car.
4. Credited as every model is.

## Non-goals

No roof-up variant, no rumble-seat mechanism, no new paint swatch, no textures, no own engine or horn samples, no changes to
`carselect.js`/`gltfvehicle.js`, no change to the Tin Lizzie.

## Assumptions

- **A0** [confirmed] Same vehicle as the Tin Lizzie or a second one: „Eigener Model-A-Roadster" → a separate vehicle, an open
  two-seater 1928–31 Model A roadster look, noticeably quicker than the Tin Lizzie (real Model A numbers), visibly a different
  car.
- **A0b** [confirmed] Paint: „Lackierbar, Originalfarbe als Standard" → `paint: true` with a period default colour of my
  choice, an existing swatch preferred.
- **A1** [med] The primary model is robinmikart's closed Model A Tudor (CC BY 4.0), cut down to a roadster in the prepare tool.
  Rejected: the generic 1930s sports car as primary (open, but not a Model A shape and a faceted low-poly style that does not
  match the Tin Lizzie); building from primitives (the mini's route, `mini.js`, but every other recent car is a glTF). Evidence:
  the probe above found no downloadable Model A roadster at all; the Tudor's cabin, doors, rear glass and badge are separable by
  node and material, and `prepare-modelt.mjs` already has the `box()` primitive helper the deck needs.
- **A2** [med] Default paint is the existing `rhine` swatch (`carselect.js:10`, `#2f6a96`), standing in for the 1930 Washington
  Blue. Rejected: `navy` (`paintOnSelect` treats the factory navy as automatic, `gltfvehicle.js:31-34`, and the start car is navy
  already); `sunflower` (Bronson Yellow, but #863 owns yellow); `charcoal`/black (the Tin Lizzie is black, the point is a visibly
  different car); a new swatch (the caller preferred an existing one).
- **A3** [med] Name **Rhy Rumble** in both languages, class „Vintage roadster"/„Oldtimer-Roadster", type `everyday`. Rejected:
  „Rhy Roadster" (#867's E-Type is a roadster too, collision risk) and a German-only name (the other look-alikes keep one name
  across languages, `strings.js:873`/`1951`).
- **A4** [med] Open cockpit: no driver figure, bench and folded top visible, cockpit eye under the windscreen header. Rejected: a
  primitive driver figure (nothing in the game has one; it would be the only car with a person in it).
- **A5** [high] Drive and sound numbers above (40 hp four, three-speed, 105 km/h, four-wheel brakes), all a notch above the Tin
  Lizzie's. Rejected: hot-rod numbers (Eric asked for a vintage roadster, not a hot rod).
- **A6** [high] Plain materials by role, no texture, the number plate and the Ford oval dropped, chrome as the house `Chrome` role —
  per `tools/prepare-estate.mjs` and the budget note.

## Consequences

- `tests/test_carselect.py` counts (`Car 1 of 21`, `Garage · 21 vehicles`, the `["false"] * 20` tiles, lines 93–96, 192–194,
  260) bump by one; with the sibling vehicle PRs the PR that lands later rebases and re-counts.
- Selecting the Rumble from a car in the factory navy switches the paint to Rhine blue automatically; a paint the player chose
  stays (`gltfvehicle.js:31-34`).
- One more ≈ 0.8 MB glb, fetched only when the car is chosen; the gallery's `everyday` count grows by one; the Tin Lizzie is no
  longer the only vintage car, so its description's "two gears" contrast now has a neighbour with three.
- The cut leaves the body shell open at the beltline: looking into the car from the chase cam shows the tan interior and the
  seat, which is the intended roadster look; if the shell is single-sided its inner faces are invisible from outside, which the
  `Interior` panels already cover below the sill.
