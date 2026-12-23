# Reversing Lights and Beeper Implementation Plan (#2437)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every vehicle shows white rear lamps while it drives backwards, and the large ones beep.

**Architecture:** A pure module `reversing.js` holds the rule, the lamp places and the beep timing. `game.js` adds one persistent lamp group beside the blinkers, sets `LIGHTS.reversing` in `stepCar`, and derives the same for remote cars from their speed.

**Tech Stack:** Vanilla ES modules, three.js, `node --test`, pytest with Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-reversing-lights-beeper-design.md`

## Global Constraints

- Reversing: forward speed below -0.5 m/s, no gas, on the ground, not wrecked, not tipped over.
- Beeper: vehicles with `mass >= 5` only. 1150 Hz square, 0.4 s tone, 0.9 s period, gain 0.1.
- Do not touch `netcodec.js`, the `FLAG` bits or the return shape of `remoteLamps`. All eight flag bits are taken.
- Do not change the drive physics: the golden traces in `tests/test_vehicles.py` stay as they are.
- No field in the vehicle modules, no edit to a `.glb`, `version.js` or `.github/workflows/`. No new package.
- Pipeline agents write the browser tests but do not run them (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is their evidence; say so in the PR body.
- PR body: `Closes #2437`.

## Review Focus

- Back to the main menu while reversing: lamps go out, although `stepCar` no longer runs. Pinned in Task 2.
- Bouncing backwards off a wall with the gas held: no lamps, no beep. Pinned in Task 1.
- Parked depot vehicles and gallery photos never show lit lamps, the tanker's nested ones included. Pinned in Task 2.
- The tanker folds its trailer while reversing: the lamps stay on the trailer. Pinned in Task 2.
- Another player gets out of the car while it rolls back: no lamps and no beep from an invisible car. Handled by the visibility gate in Task 3.

### Task 1: The pure rules

**Files:** `reversing.js`, `lights.js`, `tests/reversing.test.mjs`, `tests/lights.test.mjs`

- Create: `reversing.js`
- Modify: `lights.js`
- Test: `tests/reversing.test.mjs`, `tests/lights.test.mjs`

**Interfaces:**

- Produces, from `reversing.js` (no DOM, no three.js):
  - `REVERSING = { from: 0.5, inboard: 0.24 }`
  - `isReversing(vf, gas = 0) -> boolean`
  - `REVERSE_LAMPS`: model file id -> `[x, y, z]`
  - `reverseLampSpot(id, rearBlinker) -> [x, y, z]`; `rearBlinker` is `[x, y, z]` with z > 0
  - `BEEPER = { minMass: 5, period: 0.9, tone: { notes: [1150], dur: 0.4, gain: 0.1, band: 1150, wave: 'square' } }`
  - `hasBeeper(def) -> boolean`
  - `beeperStep(t, dt, on) -> { t, beep }`; `t` is `null` while silent
- Produces, from `lights.js`: `lampState({ …, reversing = false })` also returns `reverse: boolean`.

- [ ] **Step 1: Write the failing tests**

`tests/reversing.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { REVERSING, REVERSE_LAMPS, BEEPER, isReversing, reverseLampSpot, hasBeeper, beeperStep } from '../reversing.js';
import { BLAZE } from '../blaze.js';
import { BULLDOG } from '../bulldog.js';
import { FIZZ } from '../fizz.js';
import { HARVESTER } from '../harvester.js';
import { HATCHBACK } from '../hatchback.js';
import { MIXER } from '../mixer.js';
import { TANKER } from '../tanker.js';

test('isReversing_OnlyBackwardsFasterThanTheThreshold', () => {
  assert.equal(isReversing(-0.6), true);
  for (const vf of [-0.5, -0.2, 0, 0.6, 20]) assert.equal(isReversing(vf), false, `vf ${vf}`);
});

test('isReversing_GasHeld_IsABounceNotReversing', () => {
  assert.equal(isReversing(-5, 1), false);
});

test('REVERSE_LAMPS_CoverEveryModelFile', () => {
  const ids = readdirSync(new URL('../assets/', import.meta.url)).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4));
  assert.deepEqual(Object.keys(REVERSE_LAMPS).sort(), ids.sort());
  for (const [id, [x, y, z]] of Object.entries(REVERSE_LAMPS)) assert.ok(x < -1 && y > 0.3 && z > 0.1, id);
});

test('reverseLampSpot_NoModelEntry_SitsInboardOfTheRearBlinker', () => {
  assert.deepEqual(reverseLampSpot('etype', [-2.15, 0.5, 0.55]), REVERSE_LAMPS.etype);
  const [x, y, z] = reverseLampSpot(null, [-2.22, 0.62, 0.86]);
  assert.deepEqual([x, y], [-2.22, 0.62]);
  assert.ok(Math.abs(z - (0.86 - REVERSING.inboard)) < 1e-9);
});

test('hasBeeper_OnlyTheLargeVehicles', () => {
  for (const def of [BLAZE, FIZZ, HARVESTER, MIXER, TANKER]) assert.equal(hasBeeper(def), true, def.gltf.id);
  for (const def of [BULLDOG, HATCHBACK]) assert.equal(hasBeeper(def), false, def.gltf.id);
});

test('beeperStep_BeepsAtOnceThenOncePerPeriod', () => {
  let t = null, beeps = 0;
  const run = (secs, on) => { for (let i = 0; i < Math.round(secs * 60); i++) { const s = beeperStep(t, 1 / 60, on); t = s.t; if (s.beep) beeps++; } };
  run(1 / 60, true); assert.equal(beeps, 1);
  run(2 * BEEPER.period + 0.1, true); assert.equal(beeps, 3);
  run(1, false); assert.equal(beeps, 3); assert.equal(t, null);
  run(1 / 60, true); assert.equal(beeps, 4);
});
```

Add to `tests/lights.test.mjs`:

```js
test('lampState: the reversing lamps follow reversing alone', () => {
  assert.equal(lampState({}).reverse, false);
  assert.equal(lampState({ reversing: true }).reverse, true);
  assert.equal(lampState({ reversing: true }).tailLevel, LAMP.tail.off);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/reversing.test.mjs tests/lights.test.mjs`
Expected: FAIL, `reversing.js` is missing and `reverse` is undefined.

- [ ] **Step 3: Implement `reversing.js` and the `lampState` field**

Lamp places, model metres, measured on the `.glb` files. The tanker's are in its `trailer` node's metres:

```js
export const REVERSE_LAMPS = {
  beetle: [-1.73, 0.6, 0.36], blaze: [-3.79, 1.35, 0.96], boxer: [-2.04, 0.88, 0.54], bulldog: [-2.88, 0.7, 0.64],
  bus: [-5.98, 1.2, 0.92], coupe: [-2.16, 0.78, 0.34], delorean: [-2.15, 0.5, 0.56], duck: [-1.85, 0.62, 0.42],
  estate: [-2.26, 0.92, 0.42], etype: [-2.30, 0.5, 0.31], fizz: [-5.46, 0.75, 0.76], harvester: [-3.9, 2.8, 1.26],
  hatchback: [-2.11, 0.7, 0.5], hyper: [-2.15, 0.69, 0.51], knight: [-2.20, 0.75, 0.56], mclaren: [-1.94, 0.6, 0.56],
  mini: [-1.48, 0.53, 0.23], mixer: [-3.59, 0.52, 0.86], modelt: [-1.46, 0.78, 0.26], newbeetle: [-1.75, 0.72, 0.41],
  pony: [-2.42, 0.6, 0.44], rally: [-1.83, 0.86, 0.5], rumble: [-1.56, 0.77, 0.53], tanker: [-8.45, 0.6, 0.71],
  tourer: [-2.39, 0.61, 0.42], tumbler: [-2.23, 0.9, 0.46], wedge: [-1.99, 0.68, 0.46], wobbler: [-1.59, 0.55, 0.38],
};
```

`beeperStep` carries the remainder over a period, so the beat does not drift with the frame time. Extend the header comment of `lights.js` with the new field.

- [ ] **Step 4: Run them and see them pass**

Run: `node --test tests/reversing.test.mjs tests/lights.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add reversing.js lights.js tests/reversing.test.mjs tests/lights.test.mjs
git commit -m "feat(vehicles): rules for the reversing lights and the beeper (#2437)"
```

### Task 2: Lamps and beeper on the player's vehicle

**Files:** `game.js`, `tests/test_reversing.py`, `CHANGELOG.md`

- Modify: `game.js`, `CHANGELOG.md`
- Test: `tests/test_reversing.py`

**Interfaces:**

- Consumes: everything Task 1 produces.
- Produces: `REVERSE_LAMP`, a persistent `THREE.Group` tagged `userData.reverseLamps = true`; `LIGHTS.reversing`; `cloneStageVehicle(…)` returns `reverse` (the cloned group for a remote clone, else `null`).
- Produces the test hook `window.__mm.reversing() -> { on, visible, lamps, beeps, parent, depotLamps }`: `on` = `LIGHTS.reversing`, `visible` = the group's visibility, `lamps` = the boxes' positions as arrays, `beeps` = beeps started since load, `parent` = the group's parent name, `depotLamps` = how many tagged groups hang in the parked depot meshes (`DEPOT_S.built`).

- [ ] **Step 1: Write the failing browser tests**

`tests/test_reversing.py` uses `open_page` and `wait_frames` from `test_carselect`, and starts the run with `page.click("#startbtn")`. Load a model like `load_blaze` in `tests/test_blaze_model.py`. After `__mm.step(...)` read `on` and `beeps` at once; `visible` changes only in the next frame, so to check it hold the real key with `page.keyboard.down("KeyS")` and poll with `wait_for_function`.

| Test | Assertions |
|---|---|
| `test_reversing_lights_show_only_while_backing_up` (compact, set with `__mm.setVehicle(__mm.vehicles().compact)`) | `step(2, ['KeyS'])` from rest: `on` true. Holding S: `visible` true, two `lamps`. Then `step(3, ['KeyW'])`: `on` false. `step(0.3, ['KeyS'])` while still rolling forwards: `on` false. `beeps` is 0 throughout |
| `test_the_bus_beeps_while_backing_up` (bus) | `beeps` rises by at least 3 over `step(3.5, ['KeyS'])`, then stays the same over `step(2, ['KeyW'])` once `on` is false |
| `test_the_tankers_lamps_hang_on_its_trailer` (tanker) | `parent == "trailer"`, two `lamps`, x of both within 0.01 of -8.45. After a swap to the compact: `parent != "trailer"`, two `lamps` |
| `test_the_main_menu_puts_the_reversing_lights_out` (compact) | While S is held and `visible` is true, release S and go to the main menu through the pause menu (as `tests/test_pause.py` does): `on` and `visible` become false |
| `test_parked_vehicles_have_no_reversing_lamps` | With at least one depot model built (use the setup in the depot tests, include the tanker if its slot can be reached): `depotLamps == 0` |

Each test asserts that `errors` is empty.

- [ ] **Step 2: Build the lamp group**

In `game.js`, next to `BLINK`. Every place that knows the blinker groups must know this one:

- `buildCar()`: clear it with the others, then after `MODELS[VEH.model](car, VEH)` fill it with two boxes `0.08 x 0.10 x 0.18`, `MeshBasicMaterial` `0xfff8ec`, at `reverseLampSpot(car.userData.gltfId, rear)` mirrored to ±z. `rear` is the position of the child of `BLINK.right` with the smallest x. Add the group to `car.userData.trailer?.node ?? car`. This also takes it back from an old trailer.
- `measureCar()`: leave it out like `flames`, so no body size changes.
- `withStageVehicle()`: save and restore its visibility in `shown`.
- `photoVehicle()`: hide it, and leave it out of the thumbnail's box.
- `cloneStageVehicle()`: find it in the clone with `traverse` and the `userData` tag, because the tanker's is nested. A remote clone keeps it hidden and returns it as `reverse`; every other clone removes it. Do this after the `dropIdx` removal and after `blink.left/right` were read by index, so no index shifts.

- [ ] **Step 3: Set the state and the sound**

- `LIGHTS.reversing` starts false. Reset it wherever `LIGHTS.braking = false` stands (`stepCar`, `stepFly`, `stepOnFoot`, `stepPlaneMode`) and in `resetCar()`.
- In `stepCar`, in the `!air` branch after the last change of `vf`: `LIGHTS.reversing = !dead && !down && isReversing(vf, gas)`.
- After that branch, once per step, run `beeperStep` with `LIGHTS.reversing && hasBeeper(VEH)`. On a beep call `SFX.hornAt(BEEPER.tone, 1)` and count it.
- Pass `reversing: LIGHTS.reversing` to `lampState` in `applyLamps()` and in `window.__mm.lights`. `applyLamps()` sets the group's visibility from `s.reverse`.
- Update the comment above `VEHICLES`: `mass` now also decides who has a reversing beeper.
- Add the `__mm.reversing` hook.

- [ ] **Step 4: Check without a browser**

Run: `node --check game.js && node --test tests/*.test.mjs`
Expected: PASS. The browser tests run in the PR's `Tests` workflow. With a GPU browser: `pytest tests/test_reversing.py tests/test_lights.py tests/test_vehicles.py tests/test_tanker_model.py -v`, expected PASS.

- [ ] **Step 5: Add the changelog entry**

Under `[Unreleased]` / `### Added`, newest first, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Beim **Rückwärtsfahren** leuchten an jedem Fahrzeug die weissen **Rückfahrlichter**. Die grossen Fahrzeuge (Bus, Tanklaster, Getränkelaster, Betonmischer, Feuerwehr und Mähdrescher) warnen dazu mit einem **Piepton**, auch in der gemeinsamen Fahrt.
  - en: Every vehicle now shows white **reversing lights** while **backing up**. The large ones (bus, tanker, drinks truck, concrete mixer, fire engine and harvester) also sound a **beeper**, in a shared drive too.
```

- [ ] **Step 6: Commit**

```bash
git add game.js tests/test_reversing.py CHANGELOG.md
git commit -m "feat(vehicles): reversing lights, and a beeper on the large vehicles (#2437)"
```

### Task 3: The other players' vehicles

**Files:** `game.js`, `tests/test_multiplayer_cruise.py`

- Modify: `game.js`
- Test: `tests/test_multiplayer_cruise.py`

**Interfaces:**

- Consumes: `isReversing`, `hasBeeper`, `beeperStep`, `BEEPER` (Task 1); `cloneStageVehicle(…).reverse` (Task 2); `forwardSpeed`, `netGainTo`, `SFX.hornAt` (existing).
- Produces: `netCars()[i].reversing` (is the lamp group shown) and `netHeard().beep` (beeps played for remote cars).

- [ ] **Step 1: Write the failing browser test**

`test_remote_bus_shows_reversing_lights_and_beeps(pair)`, built like `test_remote_siren_lights_and_sounds_the_other_players_car` with `ready_both(host, guest, car="bus")`:

- before the host moves, the guest's entry for the host has `reversing` false;
- the host holds S with `host.keyboard.down("KeyS")`: poll the guest until `reversing` is true and `netHeard().beep >= 1`;
- the host releases S and holds W: poll until `reversing` is false;
- `net(host)["bad"] == 0`, `net(guest)["bad"] == 0`, `errors == []`.

- [ ] **Step 2: Implement it in `stepNetCars()`**

- `buildNetCar()` stores `entry.reverse = built.reverse` and `entry.beepT = null`.
- Next to the blinkers in `stepNetCars()`: `reversing = entry.mesh.visible && isReversing(forwardSpeed(pose.vx, pose.vz, pose.ry))`. It sets the group's visibility.
- Run `beeperStep(entry.beepT, dt, reversing && hasBeeper(VEHICLES[entry.car]))`. On a beep, with `g = netGainTo(id)` and `g >= 0.02`: `SFX.hornAt(BEEPER.tone, g)`, `NETHEARD.beep++`, and set `NETHEARD.last` like the horn does.
- Add `beep: 0` to `NETHEARD` and `reversing` to the `__mm.netCars` hook. Leave `lamps` in that hook as it is.

- [ ] **Step 3: Check without a browser**

Run: `node --check game.js && node --test tests/*.test.mjs`
Expected: PASS. With a GPU browser: `pytest tests/test_multiplayer_cruise.py -k "reversing or siren or horn" -v`, expected PASS.

- [ ] **Step 4: Commit and open the PR**

```bash
git add game.js tests/test_multiplayer_cruise.py
git commit -m "feat(multiplayer): show and hear the others reversing (#2437)"
```

The PR body asks the maintainer to look at the lamps from behind on the Model T, the Harvester, the Tanker and the E-Type, because their places come from measured geometry and not from a rendered picture.
