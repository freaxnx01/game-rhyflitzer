# Beam (J) the Super Cub to a target, in the air — Design (#1945)

## Problem

In the Super Cub, J today ends the flight. Every teleport runs through `placeOnRoad` (`game.js:4988`), which calls `resetCar()` (`game.js:5061`), which calls `endPlane()` (`game.js:8884`). The player lands in the car on a road. Only a target inside the runway keep gets the apron branch of `jumpTo` (`game.js:4990`), and that branch also puts the car down, not the plane.

## Decision (confirmed by the user, [confirmed] "In der Luft über dem Ziel")

While flying, J puts the plane about 150 m above the target, at cruise speed, heading towards it, and the flight goes on at once. No runway, no landing.

## Design

**One pure rule in `plane.js`**, next to `planeStart`:

- `BEAM = { agl: 150, v: 28, throttle: 0.6, minRun: 20 }`.
- `beamState(x, z, th, ground, cfg = PLANE, beam = BEAM)` returns a flight state: `y = ground + beam.agl`, `v = beam.v`, `throttle = beam.throttle`, `pitch = cfg.trim`, `roll = 0`, `vy = 0`, `ground: false`, `stalled: false`. Measured with `stepPlane` and no input: 10 s later v is 28.3, the plane is 8 m higher, no stall. So it is a clean cruise, not a dive and not a stall.
- `beamHeading(from, x, z, beam = BEAM)`: the bearing from the plane's current position to the target; when it is closer than `beam.minRun` (20 m), the current heading.

**Seam in `game.js`.** `placeOnRoad` is the one place every teleport goes through (J list, map double-click, landscape beam, random spot, ramp, yard, depot). A new branch right after the `deliveryActive()` guard: when `PLANE.on`, call `beamPlane(x, z, th, name, kind)` and return, so `resetCar()` and `endPlane()` do not run. `beamPlane` does what `placeOnRoad` does minus the car work: `umamiTrack('jump', ...)`, `LAST_JUMP`, `clearNavi()`, `R.jumped` in a race, `closeJump()`, `toast(name)`. Then it sets `PLANE.st = beamState(...)` over `planeGround(x, z)` (`WV.skyGroundAt`), clears `PLANE.cam`, `PLANE.edge`, `PLANE.last`, sets `PLANE.airT = PLANE_HOP` (so the next ground contact is judged as a landing, like `planePose` does) and calls `syncPlaneP()`.

**`jumpTo` in the plane** (`game.js:4990`): before the apron branch and the road snap, `if (PLANE.on)` use the real target `p.j || [p.x, p.z]` (not the nearest road point, which can be far off in a forest) and the heading `beamHeading(PLANE.st, tx, tz)`, then `placeOnRoad(tx, tz, th, p.n, entryKind(p))`.

**Special targets.** All of them go through `placeOnRoad`, so all of them become "in the air above the spot the car would have been put at", facing the way the car would face:

- ramp: above the run-up point (`rampApproach`), facing the ramp. No stunt in the air.
- yard: above `yardStart`, facing the rows.
- depot: above `depotStart`.
- wreck: `jumpToWreck` needs a branch of its own, because it moves the car after `placeOnRoad` returns. With `PLANE.on` it calls `placeOnRoad(bx, bz, th, name)` with the wreck's position from `UWS.counts.wreck` and returns. The plane is 150 m above the Rhine bed there.
- random spot: above the random road point.

**What stays.** Tank, damage, crash count, camera view and the parked car (`PLANE.car`) are untouched. E on the ground afterwards returns to the car where it was parked, as after any other flight.

## Overlap with #1948 (endless plane nitro, running in the pipeline)

#1948 edits `game.js` at the `planenitro.js` import (about line 71), the boarding code (about line 8879), `stepPlaneMode` (about lines 8909-8911), `__mm.planeNitro` (about line 8940), plus `planenitro.js`, `tests/test_plane.py` and `CHANGELOG.md`. This change edits `game.js` only at line 17 (the `plane.js` import), `placeOnRoad`/`jumpTo` (about line 4988-4990), `jumpToWreck` (about line 4998), and adds `beamPlane` beside `placeOnRoad`, nowhere near the plane step. No shared lines, so no real conflict. Two textual collisions are possible and harmless: both add a CHANGELOG entry under `[Unreleased]`, and both add tests to `tests/test_plane.py` (this one adds a new test at the end of the file; do not touch the nitro test).

## Assumptions

- **A1** [high] J in the plane keeps the plane flying: `placeOnRoad` gets a `PLANE.on` branch before `resetCar()`. Rejected: a plane branch only in `jumpTo`. `game.js:4988` says every teleport runs through `placeOnRoad`; a branch there also covers the special targets, the map and the beam, without a second code path.
- **A2** [med] The plane appears directly above the target, not offset behind it. Rejected: 100-150 m short of the target so that it lies ahead. The confirmed answer says "über dem Ziel". The plane flies over the target and on.
- **A3** [med] Heading is the bearing from where the plane was to the target (it keeps its own heading when closer than 20 m). Rejected: the landmark's facing (`jumpHeading`, `game.js:4993`), which is a car heading for the road snap.
- **A4** [med] "Cruise speed" is 28 m/s at throttle 0.6, level trim pitch. It is the steady speed measured with `stepPlane` and `PLANE` (`plane.js:8`): above `vFull` 24, far from the stall at 16, no dive.
- **A5** [med] Ramp, yard and depot targets put the plane in the air above the same spot the car would be set at, no stunt, no landing help. Rejected: refusing those rows with a toast while flying.
- **A6** [med] The wreck target puts the plane 150 m above the Rhine bed at the wreck's position. Rejected: hiding the row in the plane.
- **A7** [med] The map double-click, the landscape beam and the random spot also keep the plane flying, because they share `placeOnRoad`. Rejected: ending the flight for them only.
- **A8** [med] The car stays parked where it was; E after a landing returns to it, as today (`endPlane`, `game.js:8884`). Rejected: moving the parked car along with the plane.

## Consequences

- A jump during a race still sets `R.jumped` (the plane already sets `R.planed` on boarding).
- The target's height is `WV.skyGroundAt`, so over a building the plane is 150 m above its roof.
- J into the airfield (apron branch) now also means "in the air above it", not "on the apron", while flying.
- The test hook `window.__mm.plane()` needs no change.
