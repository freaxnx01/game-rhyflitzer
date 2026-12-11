# Nitro for the Super Cub Implementation Plan (#1867)

**Goal:** N in the plane gives a 1.5x thrust boost from its own tank, with a flame, a louder prop and the tank in the HUD.

**Architecture:** Pure rules in a new `planenitro.js` (config copy with `accel * 1.5`, tank step via `stepTank`, HUD pick). `game.js` wires them into `stepPlaneMode`, `showNitroRow`, `engineInput`; `planemesh.js` draws the flame; `sound.js` adds the boost to `propMix`.

**Spec:** `docs/superpowers/specs/2026-12-11-plane-nitro-design.md`

## Global Constraints

- Do not add fields to `PLANE` and do not edit `touchdown` (#1868 overlaps; `tests/plane.test.mjs:14` deepEquals `PLANE`).
- The car's `NITRO_S` tank and `nitroBoost` stay untouched. No new dependencies. Pure modules stay free of three.js and DOM.
- Node tests first: `node --test tests/planenitro.test.mjs tests/plane.test.mjs tests/controls.test.mjs tests/sound.test.mjs`. One Playwright file only (`tests/test_plane.py`), in the foreground.
- Commit and push before the Playwright run. The changelog stamp comes from `TZ=Europe/Zurich date '+%F %H:%M'`.

### Task 1: Pure rules in planenitro.js

**Files:** `planenitro.js`, `tests/planenitro.test.mjs`

- [ ] Write the failing tests first:
  - `boostCfg(PLANE, true).accel === PLANE.accel * 1.5`; `boostCfg(PLANE, false) === PLANE` (same object); other fields equal; the input is never mutated.
  - Physics: from `planeStart` at throttle 1 on the ground, 3 s of `stepPlane(..., boostCfg(PLANE, true))` is faster than 3 s with plain `PLANE`; at throttle 0 both are equal (A6).
  - `stepPlaneTank(fullTank(), true, 1)` drains by `NITRO.drain` and returns `boost: true`; held 5 s in total it empties and locks; released it refills and unlocks at `NITRO.rearm`; the input tank is never mutated.
  - `hudTank(true, planeTank, false, carTank)` is `{ shown: true, level: planeTank.level, locked }`; `hudTank(false, p, true, c)` shows the car's; `hudTank(false, p, false, c).shown === false`.
- [ ] Implement `PLANE_NITRO = { thrustMul: 1.5 }`, `boostCfg`, `stepPlaneTank` (delegates to `stepTank` from `./nitro.js`), `hudTank`.
- [ ] `node --test tests/planenitro.test.mjs` passes.

### Task 2: Unblock N and list it on the key bar

**Files:** `plane.js`, `controls.js`, `tests/plane.test.mjs`, `tests/controls.test.mjs`

- [ ] Tests first. In `tests/plane.test.mjs` (the `planeKeyAction` test, line 162) assert `planeKeyAction('KeyN') === 'pass'` and `!PLANE_BLOCKED.includes('KeyN')`; the other car-only keys stay blocked. In `tests/controls.test.mjs` (plane context, line 243) assert `by('planeNitro').keys` is `['KeyN']`, it is `hold`, not `core`, and absent from `menuEntries('plane')`.
- [ ] Remove `'KeyN'` from `PLANE_BLOCKED` (`plane.js:136`) and fix the comment above it. Add `entry('planeNitro', ['KeyN'], { hold: true, label: 'keyNitro' })` to the plane table (`controls.js:70-77`).
- [ ] Both node test files pass; the key-bar tests still hold because the entry is non-core.

### Task 3: Louder prop

**Files:** `sound.js`, `tests/sound.test.mjs`

- [ ] Failing test beside `tests/sound.test.mjs:290`: `propMix({ plane: true, throttle: 1, boost: true })` has `gain` = plain gain x `PROP.boostGain` and `f0` = plain `f0` + `PROP.boostF0`; `boost` without `plane`, or with `dead`, stays silent (gain 0); without `boost` every existing value is unchanged.
- [ ] Add `boostGain: 1.6, boostF0: 12` to `PROP` (`sound.js:7`) and apply them in `propMix` (`sound.js:92`) after the throttle curve.
- [ ] `node --test tests/sound.test.mjs` passes.

### Task 4: The flame on the Cub

**Files:** `planemesh.js`, `tests/plane.test.mjs`

- [ ] Find the exhaust spot in `cubshape.js` (right side, under the cabin, pointing aft); if there is no stack, use the right underside of the cowling.
- [ ] Test (node, `buildCub` needs three.js, so only if `tests/plane.test.mjs` or another test file already imports `planemesh.js`; otherwise export a pure `FLAME = { x, y, z, r, len }` from `planemesh.js` or `cubshape.js` and assert its numbers are finite and inside the `CUB` box).
- [ ] In `buildCub` add one cone (`ConeGeometry(0.16, 1.1, 10)`, `MeshBasicMaterial` colour `0x5ab8ff`, transparent, opacity 0.85, pointing aft), `visible = false`, as `g.userData.flame`. `showCockpit` keeps it hidden in the cockpit view.

### Task 5: Wire it into the game

**Files:** `game.js`

- [ ] `import { boostCfg, stepPlaneTank, hudTank } from './planenitro.js'`.
- [ ] `boardPlane` (`~:8873`): `PLANE.tank = fullTank()`. `planeCrash` and `planeToStand` leave it alone (A9). `endPlane` clears `PLANE.boost`.
- [ ] `stepPlaneMode` (`~:8880`): `const r = stepPlaneTank(PLANE.tank, !!keys.KeyN, dt); PLANE.tank = r.tank; PLANE.boost = r.boost;` and call `stepPlane(prev, ..., dt, ground, boostCfg(PLANE_CFG, r.boost))`. Set `PLANE.group.userData.flame.visible = r.boost && !PLANE_VIEWS[PLANE.view].eye`, with the car's flicker (scale.y = `0.7 + 0.5 * |sin(simNow() * 0.04)|`).
- [ ] `showNitroRow` (`:2184`): take `hidden`, the fill width and the `low` class from `hudTank(PLANE.on, PLANE.tank, nitroOn(), NITRO_S.tank)`.
- [ ] `engineInput` (`:4844`): add `boost: PLANE.on && !!PLANE.boost`.
- [ ] Test hook beside `planeSim` (`:8912`): `window.__mm.planeNitro = () => ({ on: PLANE.on, level: PLANE.tank?.level, locked: PLANE.tank?.locked, boost: !!PLANE.boost, flame: !!PLANE.group?.userData.flame?.visible, shown: !$('nitrorow').hidden })`.
- [ ] Node tests pass; the browser check is Task 6.

### Task 6: One browser test, changelog, verify

**Files:** `tests/test_plane.py`, `CHANGELOG.md`

- [ ] One new test in `tests/test_plane.py`, in its style (`needs_world`, `open_page`, `board`): after `board`, `planeNitro()` shows `level == 1`, `shown` true, `boost` false. `planeSim(2, ['KeyW'])`, record `v`; reboard state via `R`, then `planeSim(2, ['KeyW', 'KeyN'])`: `v` is higher than without N, `level` is below 1, `__mm.nitroTank().level` (the car's tank) is unchanged. Check the flame with `page.keyboard.down('KeyN')`, one frame, `planeNitro().flame`, then `up`: it is hidden again.
- [ ] `CHANGELOG.md` `[Unreleased]`, newest first, with a Zurich-time stamp, bold keywords and keys in kbd: Hold <kbd>N</kbd> in the Super Cub for a short **nitro boost**: about 1.5x thrust, a blue **flame** and a louder engine, from the plane's own **tank** shown in the HUD.
- [ ] Run only `tests/test_plane.py` after pushing (foreground, generous timeout); all node tests pass.
