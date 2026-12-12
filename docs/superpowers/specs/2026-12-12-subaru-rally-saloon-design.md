# Rhy Boxer, a rally saloon with a big rear spoiler (#862) — design

## Intent

One of tester Eric's vehicle ideas (#851): a **Subaru Impreza WRX STI look-alike**, the four-door rally saloon with the bonnet
scoop and the tall rear wing, in the classic **blue body / gold wheels** livery. Unbranded, invented in-game name, credited, within
the vehicle budget of #368. The game already has one rally car (`rally.js`, **Rhy Rally**, an i20 WRC hatchback with number 8);
the new car has to *feel* different: a heavy all-wheel-drive road car with a boxer rumble, not a short-geared tail-happy WRC car.

## Assumptions

- **A1** [confirmed] Fixed livery, not paintable (`paint: false`). Maintainer, 2026-12-12: „Lackierbar, Originalfarbe als Standard —
  Ausnahme Subaru: blau-gold ist eine Lackierung mit Felgen und bleibt fest wie Rhy Rally". Blue body, gold wheels, no lettering,
  no sponsor logos, no start number.
- **A2** [med] In-game name **Rhy Boxer** (en and de the same, like Rhy Knight; `strings.js:876`/`:1954`), id `boxer`, class
  en "Rally saloon" / de "Rallye-Limousine". Rejected: "Rhy Scooby" (a brand nickname, so not unbranded) and "Rhy Rally II"
  (reads like a variant of the i20, which it is not). The boxer engine is the one thing every Subaru has, and it names the sound.
- **A3** [high] Primary model: Sketchfab **"2006 Subaru Impreza WRX STI" by iammoney45**, CC BY 4.0,
  https://sketchfab.com/3d-models/d2a7a11fec074476a797fec81ac4b0e8 — 18 735 faces, 11 198 vertices, **no textures** (plain
  colours), already blue with gold rims and the tall wing; the uploader's own work (a seminar model). It fits the #368 hero
  budget (≤ 25k triangles, no textures, ≤ 8 materials by role) without a simplify pass. Fallback: **"2006 Subaru Impreza WRX STi"
  by ddiaz-design**, CC BY-NC-SA 4.0, https://sketchfab.com/3d-models/d5fb1b03ae724f7ba9dbbbaf0c16cdf8 — 93 577 faces, 28
  textures, with the Subaru star and the STI badge on the grille and the rear: needs the Mazda pipeline (simplify to ~24k, plain
  materials, badges turned to black plates). Rejected: the Car2022, VetoAshofar_JR and VuckyZ123 uploads (Unity, Re-Volt and
  DiRT 2 rips — not the uploader's own work, so the CC licence is unreliable) and the GC8 "Custom" by supercarmodels (a tuner
  body kit with decals).
- **A4** [high] Wiring as the newest glTF cars: a pure module `boxer.js` (like `knight.js`, commit `73bd413d`), the `VEHICLES` entry
  in `game.js:3480-3549` (the table moved from `index.html` to `game.js` since the Knight landed), `type: 'sport'` (the gallery's
  type chip, `rally.js:7`), `fallback: 'compact'`, lazy-loaded glb `assets/boxer.glb` built by `tools/prepare-boxer.mjs`.
- **A5** [med] Drive, so the two rally cars differ: STI road-car numbers — 2.5 l turbo flat-four, 280 hp, all-wheel drive, 1.5 t,
  **250 km/h** (69.4 m/s; the Rhy Rally stops at 200, `rally.js:11`), six gears with long top ratios, strong grip (`grip` 11,
  AWD) and a handbrake that does **not** throw the tail out (`gripHandbrake` 1.8 against the Rhy Rally's 1.2), mass 1.5, steer rate
  2.7. Sound: a boxer rumble — strong half-order harmonics (`mul` 0.5 gain ≈ 0.6, 1.5 gain ≈ 0.35), idle 750 rpm, dark idle
  filter (≈ 350 Hz), limit 7000 rpm, a two-note horn lower than the Rhy Rally's 440/554. Rejected: copying the Rhy Rally's
  drive block — the gallery would then show two cars with the same bars.
- **A6** [high] Collision a circle, r 1.25 (the car is about 4.4 m long, like the estate's 4.57 m with r 1.25, `estate.js:12`);
  cameras as the estate's; blinkers at the model's corner lamps (read from the glb in the prepare tool, as every other car).
- **A7** [med] Livery materials in the prepare tool, by role: `Body` WR-blue (linear ≈ [0.03, 0.09, 0.45], metalness 0.25,
  roughness 0.35 — the #368 budget's "mild gloss, no chrome"), `Rim` gold (linear ≈ [0.6, 0.42, 0.1], metalness 0.5, roughness
  0.4), `Rubber`, `Black` trim (wing end plates, scoop mouth, grille, mirrors), `Glass` opaque dark `{ extras: { glass: true } }`,
  `LampHead` / `LampTail` with the compact's lamp colours and `extras.lamp`, `Interior` dark. The `Paint` role is **not** used
  (`paintable()` false, `tests/knight.test.mjs:46`). If the source's emblem is its own mesh, it is dropped; if it is part of the
  grille mesh, it stays black like the grille (no star shape readable at game distance — verify in the render check).
- **A8** [high] Tests: `node --test tests/boxer.test.mjs` (the table entry, the shape of `tests/knight.test.mjs`) and **one** targeted
  Playwright file `tests/test_boxer_model.py` (the shape of `tests/test_knight_model.py`: state ready, length, four wheel nodes, one
  head and one tail lamp material, no `Paint` material, ≤ 25 000 triangles, no page errors); plus the count bumps in
  `tests/test_carselect.py` and a `test_boxer_model_is_credited_everywhere` in `tests/test_credits.py`. No full suite.
- **A9** [high] No depot change: `depot.js:15` takes the footprint from the circle collision, `game.js:9105` lays the slots out at
  runtime and only warns when they do not fit; #807's near-slot rule covers one more car.

## Goals

1. `boxer` in `VEHICLES`, type `sport`, `paint: false`, names **Rhy Boxer** (en/de), class and description in the voice of the others.
2. `assets/boxer.glb` within the budget: ≤ 25k triangles, no textures, ≤ 250 KB meshopt-compressed, four wheel nodes, lamps by role.
3. Unbranded: no star emblem, no "STI"/"WRX"/"Subaru" lettering, no number plate text, no sponsor decal.
4. Shows in Choose car, the gallery and the vehicle depot (#553/#807) like every other car; the compact stands in until the glb is ready.
5. Credited: `strings.js` `creditBoxer` (en + de), `index.html` credits markup, `README.md`, `CHANGELOG.md`, `assets/boxer.LICENSE.md`.

## Non-goals

- No paint picker on this car (A1). No rally start number, no roof vents, no co-driver.
- No new physics (AWD is expressed through `grip`/`gripHandbrake` only). No changes to the Rhy Rally.

## Consequences

- Choose car and the gallery show one more car: `tests/test_carselect.py` count strings ("Car 1 of 22", "Garage · 22 vehicles",
  tile arrays) each move by one; `shard_durations.json` gains one Playwright file.
- The depot lays out one more 2.5 m slot; if the rows ever stop fitting, `depotLayout` warns and the depot shows no cars at all.
- One more ~250 KB lazy download on first selection.
- **Landing order:** #861, #863, #864, #865 and #867 (Eric's other cars) are enriched in parallel and every one of them edits the
  same places — `game.js` `VEHICLES`, `strings.js`, the `index.html` credits line, `README.md`, `CHANGELOG.md` and the counts in
  `tests/test_carselect.py`. Whichever lands second rebases and re-bumps the counts; #1971 may drop the garage tile asserts.
