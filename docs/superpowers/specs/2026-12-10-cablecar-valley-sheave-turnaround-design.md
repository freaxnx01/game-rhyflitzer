# Cable car: a wheel in the valley station, and cabins that go round the wheels (#1730)

## Problem

Two leftovers from #1684 (the top-station bull wheel, merged in #1739):

1. **Valley station.** The two ropes start in mid-air at the valley support (`cablecar.js` `SUPPORTS[0]`,
   1046/-182, rope height 24.4 m). Nothing holds them: the same "rope just starts" look the top had before #1684.
2. **Turnaround.** `scenicCabin()` (`cablecar.js:96-101`) runs a loop of length 2 in `ropeLength` units: up the
   `+gauge/2` rope for `loop` 0..1, down the `-gauge/2` rope for 1..2. At `loop = 1` a cabin jumps 5.4 m sideways
   from the up rope to the down rope at the top, and at the wrap 2 → 0 it jumps back at the valley. The scenery cabins
   never travel round a wheel. They also never turn: `cabin()` fixes their yaw to the line (`cablecarmesh.js:86`).

## Why

The cable car is the last station of the future tour (#582). A player standing in either hall sees the ropes and the
cabins up close, so a rope that starts in nothing or a cabin that teleports reads as broken.

## Goals

- Both ropes end on a visible wheel in the valley hall, the twin of the top wheel.
- Every scenery cabin moves continuously round a closed loop: up the east rope, half round the top wheel, down the
  west rope, half round the valley wheel. No jump anywhere.
- While going round a wheel a cabin yaws with it, so it ends the turn facing back down the line.

## Non-goals

- Cabins slowing down or detaching from the rope in the halls (real detachable gondolas do). They keep the line speed.
- The boarding cabin and the ride (`rideStep`, `canBoard`, `boardRide`): unchanged. The player still rides only the up
  rope, valley to top.
- The halls, masts, solids, board and rope meshes: unchanged.

## Anti-goals

- A wheel that sits in the boarding cabin or in the player's path to it.
- Rope ends that are not on the wheel rim.

## Approaches

1. **Wheel centred on each terminal support, cabins follow the half-circle (chosen).** Reuses #1684's geometry: a
   wheel of radius `gauge/2` centred on the line at the support has both rope ends exactly on its rim. The loop becomes
   `2·L + 2·π·r` metres long, the two arcs join the rope ends with no gap.
2. **Wheel behind the support (further into the hall), ropes extended to it.** Lets the wheel stand clear of the
   boarding spot, but needs new straight rope pieces and changes `ropeAt`, which the ride and its tests depend on.
3. **Fix only the cabin jump, no valley wheel.** The issue asks for both; leaves the valley half of the look broken.

Approach 1: smallest change, exact geometry, the top already works this way.

## Design

### Pure (`cablecar.js`)

- `valleySheaveAt(c)` → `{ x, y, z, r }` = the valley support, at the rope height `c.valley.y`, `r = gauge/2`. The
  existing `sheaveAt(c)` stays the top wheel, unchanged.
- `scenicCabin(i, time, c)` is rewritten to work in metres along a closed loop of length
  `P = 2·L + 2·π·r` (`L = ropeLength(c)`, `r = gauge/2`). Cabin `i` is at `s = (time·speed + i·P/cabins) mod P`:
  - `0 ≤ s < L`: up rope, `ropeAt(s/L)` shifted `+r` sideways, heading `th = a` (the line angle).
  - `L ≤ s < L + π·r`: round the top wheel, angle `φ = (s − L)/r` from 0 to π:
    `centre + r·(cos φ·side + sin φ·forward)`, height `top.y`, `th = a + φ`. φ = 0 is the up rope's end, φ = π the
    down rope's, the half in between is beyond the support (north).
  - `L + π·r ≤ s < 2L + π·r`: down rope, `ropeAt(1 − (s − L − π·r)/L)` shifted `−r`, `th = a + π`.
  - the rest: round the valley wheel, `centre − r·(cos φ·side + sin φ·forward)`, height `valley.y`, `th = a + π + φ`
    (the half behind the support, south).
  - `side = (−sin a, cos a)`, `forward = (cos a, sin a)`, as now.
  - It returns `{ x, y, z, th }`.

### Meshes (`cablecarmesh.js`)

- `sheave(spot, base, mats)` takes the wheel's numbers instead of reading `sheaveAt` itself, and is built twice: the top
  wheel from `sheaveAt(c)`, the valley wheel from `valleySheaveAt(c)`, each on a pillar to its own hall floor.
- `buildCableCar` returns `valleySheave` next to `sheave`.
- `setCableCabins` sets each scenery cabin's yaw from `th`: `m.rotation.y = -(q.th + π/2)`. On the up rope that is the
  yaw `cabin()` sets today.

### Debug hook (`game.js`)

`window.__mm.cablecar()` gains `valleySheave: { x, y, z }`, the way it already reports `sheave`.

### Clearances (checked from the numbers)

- The boarding cabin hangs on the east rope at `+2.7 m`; its body spans 1.4..4.0 m east of the line, its roof is at
  `24.4 − 4.2 + 2.6 = 22.8 m`. The wheel disc's underside is at 24.15 m, the pillar (radius ≤ 0.7 m) on the line.
  Neither touches the cabin. The player boards from the south on the east side, so the pillar is not in the way.
- The valley wheel's far half reaches 2.7 m south of the support; the hall runs from 2 m north of it to 30 m south.
  The top wheel's far half reaches 2.7 m north of its support, inside the top hall (14 m front, 18 m behind).
- A cabin round a wheel has its centre 2.7 m from the pillar; the cabin's nearest corner is ~2.3 m from it.
- Scenery cabins passing the boarding cabin are hidden by the existing overlap check in `setCableCabins`.

## Left to the builder

Mesh detail of the valley wheel (same look as the top wheel is the default), test sample step sizes.

## Assumptions

See the issue body.

## Acceptance criteria

See the issue body.
