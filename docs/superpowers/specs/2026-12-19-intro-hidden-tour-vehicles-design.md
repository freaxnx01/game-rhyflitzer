# Intro: hidden tour vehicles stay drawn (#2253) — design

## Problem

In the menu Intro (attract tour, #2071) the Ente and the Mazda drive through each other. Every scene builds only one car
(`buildTourVehicles`, `game.js:10391`), so a second car in the shot was unexplained.

## Reproduction (headless, GPU browser, full Hochrhein world)

The tour ran unattended for 200 s (three.js scenes captured through `__THREE_DEVTOOLS__`, `window.__mm.attract()` and
`window.__mm.carPose()` sampled every 0.4 s). The tour group's children were read with their raw `visible` value:

| wall s | scene (layer) | the scene's own car | the other car, raw `visible` |
|---|---|---|---|
| 51.8–58.5 | `sisseln-car` (modern) | Mazda (hatchback clone) drives x 1279 → 1357, z ≈ -148 → -152 | Ente clone parked at (1287.5, 13, -148.5), `visible === undefined` |
| 110.8–117.7 | `duck-1952` (1952), second loop | Ente drives x 1364 → 1288, z ≈ -152 → -148.5 | Mazda clone parked at (1360, 13, -152), `visible === undefined` |

The Mazda passes the parked Ente at t ≈ 1.0 s of `sisseln-car`; in the next loop the Ente passes the parked Mazda at
t ≈ 0.7 s of `duck-1952` — "die Ente fährt durch den Mazda oder umgekehrt". Both scenes use the same road in opposite
directions (`data/attract-hochrhein.json`), so each car parks on the other's path.

From the second scene change on, **every** tour clone built so far stays drawn: after one loop all 7 cached nodes (Super
Cub, Venom, loco, E-Type, Ente, Mazda, Postauto) had `visible !== false`, each frozen at its last pose. The player's parked
car is not involved: `car.visible` stayed `false` for the whole run.

## Cause

`hideAttractVehicles` (`game.js:10418`):

```js
for (const v of ATTRACT.vehicles) v.node.visible = v.borrowed && FLY.on;
```

For every built clone `v.borrowed` is `undefined`, so the expression yields `undefined`, not `false`. three.js 0.187
culls only on strict `false` (`WebGLRenderer.projectObject`: `if ( object.visible === false ) return;`, and the shadow
pass `renderObject` the same), so an `undefined` node is still rendered and still casts a shadow. The borrowed
helicopter works by luck: `true && FLY.on` is a real boolean.

## Design

1. A pure rule in `attract.js`: `parkedTourVisible(borrowed, flyOn)` returns a strict boolean — `true` only for a borrowed
   node while the player flies, `false` for everything else. `hideAttractVehicles` assigns its result.
2. A read-only test hook `window.__mm.attractNodes()` returns the raw `visible` value of every node in the tour group, so a
   page test sees `undefined` (JSON `null`) and not just a falsy value.
3. Tests: a node test for the rule (strict `false` for a non-borrowed node), and one Playwright test in
   `tests/test_attract.py`: `sisseln-car` then `postauto-thanks` on the hand-traced layout. Exactly one node is `true`
   (the bus) and every other node is exactly `false`.

Nothing changes in the scheduler, the tracks file, the scene list or the cache (`ATTRACT.built`).

## Acceptance criteria

- After a scene change, every tour node that is not part of the current scene has `visible === false` (strict).
- During `postauto-thanks`, after `sisseln-car` ran, the Mazda clone is not drawn: exactly one tour node is visible.
- The borrowed helicopter still goes back to `FLY.on` after its scene.
- `node --test tests/attract.test.mjs` and the new page test pass. The existing `tests/test_attract.py` tests still pass.

## Landing order

Siblings that touch the same Intro code:

- #2250 (hide the parked loco during the train scene) will likely change `hideAttractVehicles` or the borrowed-vehicle
  rule next to it. **#2250 lands after #2253**: the fix here is one line in that function, and #2250's hide/restore should
  build on the strict-boolean rule instead of copying the `borrowed && FLY.on` pattern.
- #2252 (tour Mazda always navy, `buildTourCar`), #2254 (new Venom scene, `ATTRACT_SCENES` / `buildTourVehicles`),
  #2251 (tracks file) and #2249 (dips) touch other lines. The only shared files are `attract.js` / `game.js` imports and
  the two test files, and those additions only append, so any order works for them.
