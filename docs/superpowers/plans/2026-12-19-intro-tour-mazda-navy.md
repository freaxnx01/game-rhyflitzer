# Intro tour Mazda always navy Implementation Plan (#2252)

**Goal:** The Mazda in the Intro tour is dark blue (`navy`, `#1b2d5e`) regardless of the player's paint.

**Design:** `docs/superpowers/specs/2026-12-19-intro-tour-mazda-navy-design.md`. **Re-check every line reference with `grep -n` first.** Lands after #2250 (neighbouring lines in `hideAttractVehicles`/`freeAttractVehicles`).

## Global constraints

- Never write to the shared glTF materials or the player's car; only copies.
- Run only `node --test tests/attract_paint.test.mjs tests/attract.test.mjs` (foreground). No Playwright, no browser suite.
- CHANGELOG entry: German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, under `[Unreleased]` / `### Fixed` (create the heading if absent), bold 1-3 keywords.

### Task 1: source-level test

**Files:** `tests/attract_paint.test.mjs`

1. New file; imports `readFileSync` and `PAINTS`, `DEFAULT_CHOICE` from `../carselect.js`. Tests:
   - `attractPaint_FactoryPaint_IsNavy`: `DEFAULT_CHOICE.paint === 'navy'` and `PAINTS` has `navy` with hex `#1b2d5e`.
   - `attractPaint_ETypeFactoryPaint_IsBrg`: `game.js` source's `ATTRACT_PAINTS` line has a `sportscar` entry reading `defaultPaint`; `etype.js` declares `defaultPaint: 'brg'`, and `PAINTS` has `brg`.
   - `buildTourCar_MazdaScene_RepaintsItsOwnCopies`: `game.js` source contains `ATTRACT_PAINTS`, a `paintTourClone` function that calls `paintMaterial(` and `.clone()`, and `buildTourVehicles` passing `ATTRACT_PAINTS[`.
   - `freeAttractVehicles_TourOwnMaterials_LeaveTheEnvList`: source of `freeAttractVehicles` mentions `tourOwn` and `CAR_ENV_MATS`; source of `disposePostautoMesh` mentions `tourOwn` next to `map?.dispose`.
   Run: the new tests fail.

### Task 2: repaint the clone

**Files:** `game.js`

1. Add `DEFAULT_CHOICE` to the `./carselect.js` import (line ~76).
2. Next to `ATTRACT_CARS` (~10278): `const ATTRACT_PAINTS = { car: DEFAULT_CHOICE.paint, sportscar: VEHICLES[ATTRACT_CARS.sportscar].defaultPaint };   // #2252: the tour Mazda and E-Type always wear their factory paint; scenes without an entry keep the clone's own look`.
3. Above `buildTourCar` add `paintTourClone(root, paintId)`: `const p = PAINTS.find(x => x.id === paintId); if (!p) return;` build a `Map`; `root.traverse` over meshes whose `o.material?.userData?.paint`: take or create the copy (`const c = m.clone(); c.userData.tourOwn = true; paintMaterial(c, p); CAR_ENV_MATS.push(c);`), set `o.material = copy`. Array materials: map each entry the same way. Comment why (clone shares materials).
4. `buildTourCar(id, paintId)`: after `GLTF_CARS[id].scene.clone(true)` call `paintTourClone(root, paintId)`. `buildTourVehicles`: `buildTourCar(ATTRACT_CARS[scene.vehicle], ATTRACT_PAINTS[scene.vehicle])`.
5. `freeAttractVehicles`: before `disposePostautoMesh(v.node)` remove the node's `tourOwn` materials from `CAR_ENV_MATS` (`v.node.traverse`, `indexOf`, `splice`, as `evictVehicleModel` does).
6. `disposePostautoMesh`: `if (!m.userData.tourOwn) m.map?.dispose();` and update its comment (a tour copy shares textures with the cached scene).
7. Run the tests: green, plus `tests/attract.test.mjs` unchanged and green.

### Task 3: changelog and hand-check note

**Files:** `CHANGELOG.md`

1. German entry plus `- en:` line: the **Mazda** im **Intro** ist immer **dunkelblau** und der **E-Type** immer britisch-rennsportgrün, egal welche Farbe Du gewählt hast.
2. In the PR body state the manual check for the reviewer (not run by the implementer): pick a red car, open the Intro, the Mazda scene shows navy, the E-Type scene British racing green, the player's car is still red afterwards.
