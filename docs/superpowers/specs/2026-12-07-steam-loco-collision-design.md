# Steam loco collision detection (#502)

## Intent

Tester feedback: the steam loco (#462) drives through everything that is not a buffer stop. It should notice what stands on
its track. Today `stepTrain` (`train.js:150-160`) only caps the speed before a dead end; nothing else in the world is checked,
and `stepTrainMode` (`game.js:5277-5294`) neither collides nor knocks props (`KNOCK.step` runs only in the car's step,
`game.js:6052`).

## Goals

- The loco stops dead when its nose meets the **parked car** (`TRAIN.car`, the car you left to board) or a **Postauto**
  (`POSTAUTO.colliders`, the buses that also cross the track at level crossings).
- The hit is felt: the crash sound scaled by the closing speed (`impactStrength`, `impact.js:7`), a short burst of the
  wreck's dark smoke at the contact point, and a toast.
- **Street furniture** on the track (Robidogs, bins, benches, lamps ... `knock.js` KINDS) is knocked over by the loco like
  by the car; the loco does not slow down for it.
- Reversing works the same way: the nose is then the rear end.

## Non-goals

- No damage to the loco, no loco wreck. It is the heavy one.
- The parked car is not wrecked and not pushed along the track.
- No collision with buildings or other static solids (`OBB_GRID`): the track comes from OSM and does not run through
  buildings; bridge decks, cut walls and tunnel portals beside and over the track would stop the loco falsely.
- No walker: there are no NPC pedestrians, and the walker only exists while you are not in the loco — the loco only moves
  in `stepTrainMode` while `TRAIN.on` (`game.js:9057`).
- No remote multiplayer cars.
- No automatic braking before an obstacle (the buffer stop keeps its auto-brake). A collision has to be possible.

## Anti-goals

- A loco that stalls in the middle of open track because a box beside or above the track (a car parked on a road bridge
  over the line, a bus on the road under a rail bridge) is counted as "on the track".
- A loco that can never get away from an obstacle it touches: reversing away must always work.

## Approaches

1. **Pure lookahead in `train.js` (chosen).** A new pure `gapAhead(g, st, boxes, look)` walks the track ahead along the
   motion in small steps and returns the metres until the nose (three points across its width) enters one of the boxes.
   `stepTrain` gets an optional `boxes` argument and caps the move to that gap, emitting a `hit` event with the closing
   speed. game.js only assembles the boxes and reacts to the event. Testable with `node --test` on the synthetic graph
   the existing tests use; follows the buffer-stop pattern already in `stepTrain`.
2. **Reuse the car's `collide()`** (`game.js:6023`) with the loco as a capsule. Rejected: it pushes `P` sideways off the
   rail and bounces velocity — wrong for a rail-bound vehicle, and it scans all static OBBs (see non-goals).
3. **Make the obstacles react (push the car, wreck it).** Rejected: pushing needs car-on-rail physics, and a wrecked parked
   car breaks the Z-back-to-the-car flow (`TRAIN.car` is what `leaveTrain` restores, `game.js:5250`).

## Design

### train.js (pure)

- `TRAIN_HIT = { step: 0.25, margin: 1 }` — its own constant (not in `TRAIN_CFG`, which #499's nitro edits).
- `gapAhead(g, st, boxes, look, cfg = TRAIN_CFG, hit = TRAIN_HIT)` → metres (≥ 0) the loco can still move along its motion
  (`motion(st)`, so reversing looks backwards) before its nose touches a box; `Infinity` if nothing within `look`. A box is
  the OBB shape `parkedBox`/`busCollider` already produce (`{ x, z, hw, hd, c, s }`). Nose = pose centre ±
  `cfg.length / 2` along the heading, three points at −w/2, 0, +w/2 across. A point is inside when `carReach ≤ 0`
  (same formula, inlined so train.js stays import-free). Sampling: d = 0, step, 2·step … look; returns the last free
  sample (0 when already touching).
- `stepTrain(st, input, g, dt, cfg = TRAIN_CFG, boxes = [])`: after the buffer-stop cap, if `v ≠ 0` and boxes are given,
  `gap = gapAhead(g, { ...st, v }, boxes, |v|·dt + hit.margin, cfg)`. If `|v|·dt ≥ gap`: move by `gap`, set `v = 0`,
  emit `{ type: 'hit', speed: |v| }`. A loco standing nose-on (gap 0) emits no new event while the input still pushes
  into the obstacle (`st.blocked` flag, like `atEnd`).

### game.js

- `trainObstacles()` → boxes: `parkedBox(TRAIN.car, CAR_SIZE)` when `TRAIN.car` exists, plus `POSTAUTO.colliders`;
  each kept only when its base is within 2 m of `TRAIN.y` (parked car: `TRAIN.car.y`; bus: `h − BUS.height`). This is
  the bridge/underpass filter.
- `stepTrainMode` passes `TRAIN_CFG, trainObstacles()` to `stepTrain`. On `hit`: `s = impactStrength(speed)`;
  `SFX.crash(s)`; if `s > 0` a toast `trainHit` and `ceil(6·s)` wreck puffs at the nose (new `emitPuffAt(x, y, z)`
  split out of `emitPuff`, `game.js:4771`).
- Props: in train mode the knock hook's `car()` (`game.js:2161`) answers for the loco: centre `P`, velocity `P.vx/P.vz`
  (already mirrored by `syncTrainP`), `r = LOCO.width / 2`, `mass = 8`, `circles` = 5 points along the loco's length.
  `stepTrainMode` calls `KNOCK.step()` and ignores the slowdown it returns.
- Strings `trainHit` (en "Collision!", de "Zusammenstoss!") in `strings.js`.
- Test hook: `__mm.train()` gains `hits` (count of hit events).

### Left to the builder

The exact smoke burst size and the knock hook's `mass` value, within the intent above.
