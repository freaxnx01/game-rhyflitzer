# Intro: the tour Mazda is always dark blue (#2252)

Lands after #2250: it edits `hideAttractVehicles`/`placeAttractScene` right next to `freeAttractVehicles`, which this change also touches (a few lines); no logical dependency, only a possible textual merge conflict.

## Problem

`buildTourCar(id)` (`game.js` ~10383) clones the cached glTF with `GLTF_CARS[id].scene.clone(true)`. `Object3D.clone` shares materials, so the tour Mazda (`ATTRACT_CARS.car = 'hatchback'`) wears whatever paint the player chose: `applyPaint` (`game.js` ~3736) calls `paintMaterial` on every material with `userData.paint`, and those are the cached scene's shared ones.

## Design

- The `car` and `sportscar` scenes: `const ATTRACT_PAINTS = { car: DEFAULT_CHOICE.paint, sportscar: VEHICLES[ATTRACT_CARS.sportscar].defaultPaint }` next to `ATTRACT_CARS` (the E-Type's factory paint is `'brg'`, `etype.js:10`) (`DEFAULT_CHOICE.paint` is `'navy'`, `#1b2d5e`, the factory paint, `carselect.js:28`). `DEFAULT_CHOICE` is added to the existing `./carselect.js` import. `buildTourCar(id, paintId)` takes the paint id; `buildTourVehicles` passes `ATTRACT_PAINTS[scene.vehicle]`. No entry means no repaint (Ente, bus unchanged).
- `paintTourClone(root, paintId)`: traverse the clone; for every mesh whose material has `userData.paint` (same predicate as `applyPaint`), make ONE own copy per shared material (`Map` shared -> copy, so a material used by several meshes stays one copy), assign it to the mesh, mark `copy.userData.tourOwn = true`, and paint it with the game's own `paintMaterial(copy, PAINTS.find(id))`. `paintMaterial` applies `paintFinish`, the same finish rule as the player's car. The copy is made with `Material.clone()`; the shared material and the player's car are never written.
- The copies are pushed to `CAR_ENV_MATS`, so `buildCarEnv` keeps their `envMap` valid when the style or era layer rebuilds the car sky map (the tour switches layers through `setTourLayer`); otherwise a loop round after a 1952 scene would show a disposed env texture.
- Freeing: `freeAttractVehicles` already calls `disposePostautoMesh(v.node)`, which disposes non-`SHARED_CAR_MATS` materials, so the copy's `dispose()` runs without a new path. Two additions: (a) before that, remove the node's `tourOwn` materials from `CAR_ENV_MATS`; (b) `disposePostautoMesh` skips `m.map?.dispose()` for `userData.tourOwn` materials, because `clone()` shares textures with the cached scene (disposing a shared texture would force a re-upload for the player's car). The shared glTF materials stay in `SHARED_CAR_MATS` and are untouched.
- `baseFinish` in the copy: `Material.clone()` copies `userData`, so `baseFinish` of the shared material comes along if the player painted already; if not, `paintMaterial`'s `??=` records the model's own finish from the copy. Both equal the model's original finish.

## Acceptance criteria

- The tour Mazda body is `#1b2d5e` whatever `CHOICE.paint` is; the player's car keeps its choice, also after the tour and when the player repaints during or after it.
- No tour mesh shares a `userData.paint` material with the cached scene; the cached scene's materials are not modified.
- After the tour (`freeAttractVehicles`) the copies are disposed and out of `CAR_ENV_MATS`; shared materials and textures stay alive.
- The tour E-Type is always British racing green (`brg`), its factory paint.
- Other tour cars (Ente, bus) look as before.

## Assumptions

- **A1** [high] The shared body material is identified by `userData.paint`, like `applyPaint`. Rejected: matching by material name. `game.js:3736` uses exactly this predicate.
- **A2** [high] Painting uses `paintMaterial` and so `paintFinish`, not a bare `color.set`. Rejected: duplicating the finish rule. `game.js:3737`.
- **A3** [med] Navy comes from `DEFAULT_CHOICE.paint`, not a literal `'navy'`: the factory paint stays one definition (`carselect.js:28`). Rejected: a new constant; the intro shows the factory look if the factory paint ever changes.
- **A4** [confirmed] The E-Type also gets its factory paint. Maintainer, 2026-12-19: "Yes, British racing green: same rule as the Mazda, every Intro car in its factory paint (E-Type `brg`). The Intro looks the same for everyone; the same mechanism, one more entry." The Ente keeps its own look.
- **A5** [med] The copies join `CAR_ENV_MATS` instead of copying the env map once. Rejected: copying once, which goes stale when `buildCarEnv` rebuilds the render target (`game.js:3423`).
- **A6** [med] The behaviour is verified by a source-level node test plus the plan's manual check, not by a browser run (cost rules: no Playwright here).

## Consequences

- One extra material per paintable mesh group of the Mazda while the tour runs (typically one body material); freed with the tour.
- Material count changes the shader program only if the clone's defines differ; they do not, so no new program compiles.
