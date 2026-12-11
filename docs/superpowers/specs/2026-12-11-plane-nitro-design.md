# Nitro for the Super Cub (#1867): design

## Intent

Tester wish: "Flugzeug soll auch Nitro haben". The Super Cub (#1430) gets a short nitro boost on the same key the car
uses, <kbd>N</kbd>. Today N is one of the car-only keys that do nothing in the plane (`plane.js:136` `PLANE_BLOCKED`).
The plane has its own tank, full on boarding, shown in the existing HUD nitro row; the car's tank is untouched.

## Assumptions

Confirmed by the user in the request (not re-decided):

- **A1** [confirmed] Source of the nitro: "Eigener Flugzeug-Tank": the plane has its own tank, full on boarding,
  independent from the car's `NITRO_S` tank (`game.js:6737`).
- **A2** [confirmed] Strength: "Kurzer Schub plus Flamme": about 1.5x thrust while the key is held, an exhaust flame,
  a louder engine.
- **A3** [confirmed] Same key as the car's nitro (<kbd>N</kbd>, `controls.js:30`), and the HUD shows the plane tank.

Decided here:

- **A4** [high] The pure rules live in a new module `planenitro.js`, not as new `PLANE` constants. Rejected: adding
  `PLANE.nitro*` fields. `tests/plane.test.mjs:14-20` asserts `PLANE` with `deepEqual`, and #1868 also edits `plane.js`.
- **A5** [high] The boost multiplies the thrust term only (`throttle * accel`, `plane.js:51` and `:71`), done by passing
  `stepPlane` a copy of the config with `accel * 1.5`; drag, lift and stall speeds are unchanged. Rejected: a new `boost`
  input field in `stepPlane` (touches the `plane.js` hunks #1868 may change). It works on the ground too, so a boosted
  take-off roll is shorter.
- **A6** [med] At idle throttle the key adds nothing, because 1.5 x 0 is 0, yet the tank still drains while the key is
  held. Rejected: N also opening the throttle fully. Reason: the user said "1.5x thrust", and the throttle is the
  pilot's. Reverse this if testers expect a kick from idle.
- **A7** [med] Tank rules are the car's: a full tank is 4 s of boost, an empty one refills in 25 s, the boost returns at
  0.2 (`nitro.js:5` `NITRO`, reused through `stepTank`). The plane tank also refills over time in flight; there is no
  knock bonus. Rejected: a plane-only drain rate (`stepTank` takes no config; a second tank module is more code for a guess).
- **A8** [med] The plane tank applies in every mode where the plane can be boarded (boarding is already refused in a
  multiplayer session, `game.js:8862`), including Cruise, where the car's nitro is endless (`nitro.js:6`
  `LIMITED_MODES`). Rejected: following the car's per-mode rule. Reason: the tank is independent (A1).
- **A9** [med] A crash (`planeCrash`, `game.js:8868`) puts the plane back on the stand without refilling; only boarding
  gives a full tank (`fullTank()`, `nitro.js:17`).
- **A10** [med] The flame: one blue cone in the car's look (`game.js:3620`: colour `0x5ab8ff`, opacity 0.85, flicker from
  `simNow()`) at the exhaust on the Cub's right side under the cabin, pointing aft, shown only while boosting and not in
  the cockpit view. It is a child of the Cub group and hidden at rest, so the visible mesh count
  (`window.__mm.plane().drawCalls`) is unchanged when not boosting.
- **A11** [med] Louder engine: while boosting, `propMix` (`sound.js:92`) raises the level by a factor of 1.6 and the pitch
  by 12 Hz, on top of the throttle curve. The car's `nitroHiss` is not used (the prop voice is its own, #1678).
- **A12** [med] No phone control: there is no touch nitro button for the plane, and none for the car either
  (`game.js:6569` reads `inp.KeyN` only). Phone players get no plane nitro.
- **A13** [high] Key bar: a non-core hold entry `planeNitro` on N in the plane context, label `keyNitro`
  (`strings.js:457`), like `heliNitro` (`controls.js:64`), so the key bar and the phone menu keep their shape.

## Design

- `planenitro.js` (pure): `PLANE_NITRO = { thrustMul: 1.5 }`, `boostCfg(cfg, boosting)`, `stepPlaneTank(tank, held, dt)`
  (calls `stepTank`), `hudTank(planeOn, planeTank, carApplies, carTank)` returning `{ shown, level, locked }`.
- `plane.js`: `KeyN` leaves `PLANE_BLOCKED`, so `planeKeyAction('KeyN')` is `'pass'` and `keys.KeyN` reaches `stepPlaneMode`.
- `game.js`: `PLANE.tank = fullTank()` in `boardPlane`; `stepPlaneMode` steps the tank with `keys.KeyN`, passes `boostCfg`
  to `stepPlane`, stores `PLANE.boost`; `showNitroRow` reads `hudTank`; `engineInput` carries `boost`; a test hook
  `window.__mm.planeNitro()`.
- `planemesh.js`: the flame cone, `userData.flame`. `sound.js`: `propMix` handles `input.boost`.

## Consequences

- File overlap with #1868 (landing on roads): both touch `plane.js` (here the `PLANE_BLOCKED` list at `:136`; there
  the landing rules near `touchdown`, `:119`), `game.js` `stepPlaneMode` (`~:8880`, the same function: here the tank and
  config, there the touchdown verdict), `tests/plane.test.mjs` and `tests/test_plane.py`. The hunks differ, but the second
  PR to land rebases; keeping this change out of `touchdown` and out of the `PLANE` constants keeps that mechanical.
- Pacing: a boosted plane reaches about 1.5x the terminal speed (about 75 instead of 50 m/s at full throttle) and meets
  the world edge (`BOUNDS`, turn-home) sooner. Landings get faster, but `touchdown` judges sink, roll and nose, not speed.
- Side effect: the HUD nitro row now also shows in Cruise while flying, where it is otherwise hidden.
- Side effect: N is no longer swallowed in the plane; no other handler listens to N while `PLANE.on`.
