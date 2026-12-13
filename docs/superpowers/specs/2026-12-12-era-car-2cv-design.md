# A 2CV-style car for 1952: the "Ente" / "Tin Snail" (#1968)

## Goal

In 1952 (<kbd>Ctrl</kbd>+<kbd>Y</kbd>, later also the Time travel menu of #1969) no car in the garage fits the period.
A new car, a Citroën 2CV look-alike (built from 1948), gets its own name, no badge, no lettering. Switching to 1952
puts the player in it; switching back gives them the car they drove before. It can also be picked in the normal
car select.

## Decisions

From the issue (user, in chat):

- [confirmed] A 2CV look-alike with its own name, no brand marks, from a free Sketchfab model, credited like the
  other cars (README, `assets/<id>.LICENSE.md`, `credit*` strings, F1 help).
- [confirmed] 1952 switches to this car automatically. Leaving 1952 gives back the car chosen before.
- [confirmed] The car is also in the normal car select.

Made by the enrichment (see the issue's Assumptions block for the rejected alternatives):

- **Model:** "Citroen 2cv" by 3DDomino, CC BY 4.0,
  https://sketchfab.com/3d-models/citroen-2cv-6da92f7b78414f5a89bccabdb7830a93. 207,655 triangles, 24 plain
  SketchUp materials, 5 small tiling textures (leather, cloth, seat check, paint grain, grid), none with a logo.
  The four wheels are separate instanced groups. The only brand mark is the double chevron on the grille, which is
  geometry. The unmodified original is committed as `assets/src/citroen_2cv.glb` with
  `assets/src/citroen_2cv.LICENSE.md`, so the implementer does not need Sketchfab access.
- **Id and name:** id `duck`; English **Tin Snail**, German **Ente** (the cars' own nicknames, not trademarks).
  Class line en "Economy car" / de "Kleinwagen". Type `everyday`.
- **Paint:** paintable, `defaultPaint: 'charcoal'` (the early 2CVs were all grey).
- **Drive:** about 2CV level, slower than the Tin Lizzie (72 km/h): top 18 m/s (65 km/h, the 1952 375 cm³ car's top
  speed), weak acceleration, soft long-travel suspension read as low grip and a big lean. Four gears.
- **The switch lives in `toggleEra()`**, so every way into and out of 1952 goes through it: Ctrl+Y, `startEra1952()`
  and `resetMode()` of #1969, the tutorial and delivery switch-offs.
- **The switch does not persist.** It uses the selection path without `saveChoice()`: the stored `mm.car` stays the
  car of today. A reload (which always starts in today) gives the player their own car.
- **On the way in,** the car and paint in use are remembered (`ERA.carBefore = { id, paint }`), then the Ente is
  picked with its factory paint (`charcoal`), whatever paint the player chose for other cars: in 1952 it is grey.
- **On the way out,** the remembered car and paint come back, but only if the player is still in the Ente. If they
  picked another car in 1952 (car select or pause menu "Change vehicle"), that pick holds and nothing is restored.
- **Car select in 1952** stays open and works as everywhere: the player may drive any car in 1952. The Ente sits in the
  garage list like any other car; no lock, no hint.
- **When the player already drives the Ente** on entering 1952, nothing changes and nothing is restored later.

## Today

- `toggleEra()` (`game.js:9772`) flips `ERA.on` and the layers; it knows nothing about the car.
- `selectVehicle(id)` (`game.js:7346`) sets `CHOICE.id`, starts the glTF load (`wantVehicleModel`), builds the car
  when ready (else `PENDING_SWAP` until `resetCar()` / the start screen), applies `paintOnSelect`, then
  `saveChoice()`, re-renders the car select and start screen, and calls `netSessionPick()`.
- A glTF car is data only: a table entry module (`modelt.js`, `beetle.js`), a prepared GLB in `assets/`, a prep
  script in `tools/prepare-<id>.mjs`, a `VEHICLES` entry (`game.js:3487-3556`), `veh_<id>_*` strings and a
  `credit<Id>` string in both languages (`strings.js`), the credit line in `index.html:954`, README "License".

## Design

### The model (`tools/prepare-duck.mjs` → `assets/duck.glb`)

Same output contract as `tools/prepare-beetle.mjs`: metres, +x forward, +y up, +z right, wheels on y = 0, origin on
the axle midpoint, root node `duck`, a `body` node, four wheel nodes `wheel_FL/FR/RL/RR` centred on the wheel,
role materials (`Body` with `extras.paint`, `Glass` with `extras.glass`, `LampHead`, `LampTail`), only
`EXT_meshopt_compression`.

- Scale to the real **2.40 m** wheelbase (then the car is about 3.8 m long, 1.48 m wide, 1.60 m high).
- Drop the two camera nodes and the grille chevron (found by position: the small parts in front of the grille
  plane, between the head lamps; the script logs what it drops and throws if it finds none).
- Map all 24 materials to roles; an unmapped name throws. Textured materials become plain colours.
- **Simplify** to at most 40,000 triangles (meshoptimizer `simplify`, body and wheels separately, wheels kept
  round). The original is 207k, five times the Model T.
- Prepared file at most 1 MB.

### The table entry (`duck.js`)

`export const DUCK = { type: 'everyday', model: 'gltf', gltf: { id: 'duck', url: './assets/duck.glb', fallback:
'compact' }, paint: true, defaultPaint: 'charcoal', ... }` with wheels and `wheelR` measured from the prepared
model, `drive.top` 18, a two-cylinder flat-twin sound, a thin high horn, blinkers.

### The switch (pure, `timelayer.js`)

```js
export const ERA_CAR = 'duck';
// the car to put the player in on entering 1952, and what to remember; null when nothing changes
export function eraCarIn(current) { return current.id === ERA_CAR ? null : { pick: ERA_CAR, remember: { ...current } }; }
// the car to give back on leaving 1952; null when the player is not in the Ente any more or nothing was remembered
export function eraCarOut(currentId, remembered) { return remembered && currentId === ERA_CAR ? remembered : null; }
```

### Wiring (`game.js`)

- Split `selectVehicle(id)` into `pickVehicle(id)` (everything but `saveChoice()`) and `selectVehicle(id)` =
  `pickVehicle(id)` + `saveChoice()`. All existing callers keep `selectVehicle`.
- In `toggleEra()`, after `ERA.on` flips: entering → `eraCarIn({ id: CHOICE.id, paint: CHOICE.paint })`; if not null,
  `ERA.carBefore = remember`, `pickVehicle(ERA_CAR)`, `applyPaint(VEHICLES.duck.defaultPaint)`. Leaving →
  `eraCarOut(CHOICE.id, ERA.carBefore)`; if not null, `pickVehicle(id)`, `applyPaint(paint)`. Either way
  `ERA.carBefore = null` on leaving.
- The swap must not wait for the next reset: preload the Ente as soon as the world has an era layer
  (`if (eraAvailable(WORLD)) wantVehicleModel('duck')` at start-up), and in `toggleEra()` call `swapInVehicle()`
  directly when the model is ready and the car is on the road, as `vehicleLoaded()` does for the car select. On foot,
  in the loco or the heli the parked car changes; that is fine.
- `window.__mm.eraCar = () => ({ id: CHOICE.id, before: ERA.carBefore, stored: localStorage.getItem('mm.car') })` for
  the tests.

## Acceptance criteria

- The garage has a new car, Tin Snail / Ente, built from `assets/duck.glb`: four turning wheels, no chevron, no
  lettering, about 3.8 m long, at most 40k triangles; paintable, grey by default.
- Ctrl+Y into 1952 puts the player in the Ente in grey, even with another paint chosen.
- Ctrl+Y back gives the car and paint used before.
- A car picked in 1952 stays when leaving 1952.
- `localStorage['mm.car']` never holds `duck` because of the 1952 switch.
- The model is credited in README, CHANGELOG, `assets/duck.LICENSE.md` and both `creditDuck` strings (F1 help).
- Every existing test stays green; the garage counts go up by one.

## Non-goals

- No other 1952 vehicles (bus, tractor); no traffic.
- No new 1952 rule for multiplayer; a shared drive follows the pick through `netSessionPick()` as for any pick.
- No change to the 1952 layer itself (#1969 owns that).

## Left to the builder

- The exact simplify ratio and which small parts (engine bay, interior screws) to drop to reach the budget.
- The material colours per role; the sound numbers within "2CV flat twin".
