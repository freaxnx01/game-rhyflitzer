# Dive with the nose down to about 70° (#2340) Design

Tester: "nase nach unten soll nicht an einem punkt stoppen". Decision (maintainer, 2026-12-20): a dive down to about **70°** nose-down; the speed builds up in the dive (as `gravPath` already does); nose-up and the loop entry stay as they are.

## Today

- `nextPitch` (plane.js ~100): `clamp(p, -pitchMax, pitchMax)`, `pitchMax` 0.35 rad (20°) both ways. Up past it becomes a loop from `vLoop`.
- No input holds the pitch: with no key it settles back to `trim` at `levelRate` (#2164, ~97).
- `stepAir` ~157: `v += (throttle*accel - drag*v - gravPath*G*sin(pitch))*dt`, so a dive already accelerates, just to 20° only. Horizontal travel is `moved(..., v)` (~166): outside a loop it is NOT scaled by `cos(pitch)`.

## Design

1. `PLANE.pitchDownMax = 1.22` (rad, 70°). `nextPitch` clamps to `[-pitchDownMax, pitchMax]`. Nose-up path and loop entry untouched. `JET` inherits via `...PLANE`.
2. Horizontal travel in a dive is `v * cos(pitch)` for `pitch < 0` (as a loop already does), so the path speed stays `v`. Without it, a 70° nose-down plane would fly 43° down at 1.37 x its airspeed and the nose would visibly disagree with the path. Pitch >= 0 unchanged.
3. `fallOut` (~91): clamp the folded pitch to `>= -pitchDownMax` (it can reach -π/2 from pitch 1.5π..2π).
4. Camera lag: at ~95 m/s the chase base (eased at `camRate` 8.5/s) lags the plane by ~11 m vertically and the plane leaves the frame. New pure `CAM_LAG = 4` and `lagClamp(value, target, max)` in `plane.js`; game.js clamps the chase `pos.y` / `look.y` (~6710) and the side camera's `camPos.y` (`planeSideCamera` ~6727) to within `CAM_LAG` of their goal heights. `PLANE_CAM` itself is deep-equal tested, so it does not get a new field.

## Crash and landing near the ground (no new exploit)

`touchdown` (~232) crashes on `pitch < noseMin` (-0.12) and on `vy < -crashSink`; a 70° dive is both, so it ends in the existing crash. Recovering needs the key held: with `pitchRate` 0.7 rad/s the nose takes ~1.75 s from -70° to level, about 80 m of height at 95 m/s. The 1.6 m step per frame (1/60 s) is under the bridge parapet's 3 m height (`railTop`), so no tunnelling through thin solids is added at Cub speeds.

## Stall and fallOut

A stall needs `v < vStall`; a dive adds speed (+5.5 m/s² at 70°), so a steep dive leaves a stall at once, and the stall's own settle to `stallNose` (-0.2) is unchanged. A dive cannot be entered while stalled (input ignored, ~95). Only the folded pitch of `fallOut` can go below the new floor, step 3.

## Venom

`JET = { ...PLANE, ...}` (jet.js:12) inherits `pitchDownMax`; `JET_CAMS` copy `PLANE_CAMS`. Terminal dive speed is `(accel*throttle + gravPath*G*0.94)/drag` = about 100 m/s for the Cub at full throttle and about 270 m/s for the Venom (more with N). The camera lag clamp covers it.

## Assumptions

- [high] Only one clamp bounds pitch downwards. Evidence: plane.js:100 and `fallOut` ~91.
- [high] Crash on a steep touchdown is already enforced. Evidence: plane.js:232 (`noseMin`, `crashSink`).
- [med] Pitch still springs back to trim when the key is released (#2164, plane.js:97); the dive is held with the key, not latched. Maintainer text does not say.
- [med] `cos(pitch)` horizontal travel for pitch < 0 changes the old -20..0 dives by up to 6 %. If an existing distance test breaks, apply it only below `-pitchMax` and say so in the PR.
- [med] The chase camera needs the lag clamp: computed from `camRate` 8.5/s and `vy` ~ -90 m/s, not measured in a browser (no dry runs were allowed in enrichment).
- [med] A held bank key past `rollHoldS` in a dive rolls through and the nose settles to trim (`rolling()` rule, ~97): a dive ends in a roll. Left as is.
- [low] Venom at 270+ m/s, 350+ with N, may outrun terrain streaming or look odd on the camera; not checked. Only note it in the PR if seen.
- [high] The checks that read pitch for landing are `touchdown` only (`planePose` test hook and `drawPlane` accept any pitch). Evidence: game.js:9081, 9197.
