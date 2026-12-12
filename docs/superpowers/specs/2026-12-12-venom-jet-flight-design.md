# Fly the Venom J-1648 with a jet sound (#1946)

## Goal

The Venom J-1648 at Flugplatz Schupfart (#1419) becomes flyable: a fast jet that is easy to fly. It has the same
controls as the Super Cub, is about 3–4× faster, sounds like a jet, and lights an afterburner on <kbd>N</kbd>. It takes
off from and lands on the Schupfart strip.

User decisions, confirmed:

- "Schneller Jet, einfach zu fliegen": same controls as the Super Cub, about 3–4× faster, a jet engine sound. Takes off
  and lands at Schupfart. [confirmed]
- "beim düsenjet nachbrenner": the nitro key fires an **afterburner** (a flame plus a louder roar) instead of the Cub's
  nitro. #1948 makes the Cub's nitro endless; the afterburner is endless too. [confirmed]

## Design: one plane mode, a flyer table

`game.js` already has one complete plane mode (`PLANE`, `boardPlane`, `stepPlaneMode`, `planeCamera`, `endPlane`,
game.js:8846-8960). The flight model is pure and parameterised: `stepPlane(s, input, dt, ground, cfg)` (plane.js:79)
and `boostCfg(cfg, boosting)` (planenitro.js:10) work on any config. So the jet is a **second row in a flyer table**,
not a second mode:

```js
// jet.js (new, pure)
export const FLYERS = {
  cub:   { cfg: PLANE, stand: STAND,     cams: PLANE_CAMS, side: PLANE_SIDE, eye: CUB_EYE },
  venom: { cfg: JET,   stand: JET_STAND, cams: JET_CAMS,   side: JET_SIDE,   eye: JET_EYE, board: { x, z } },
};
```

`PLANE.kind` ('cub' | 'venom') picks the row. Every read of `PLANE_CFG`, `PLANE_STAND`, `PLANE_CAMS`, `PLANE_SIDE`,
`CUB_EYE` inside the boarded-plane code goes through `flyer()`. Both flyers share `PLANE_VIEWS` (same five views,
same order), so `PLANE.view` keeps working across kinds. `planeNear()` stays the Cub's (test_plane.py:240 asserts
`near is True`); a sibling `jetNear()` covers the mount.

### Boarding

E within reach of the display mount (15 m in the car, 8 m on foot, from `VENOM.at`) boards the jet. The display Venom
**stays on its mount**; a flying twin appears on the strip's east end, 30 m in from threshold 25, nose towards 07
(about 500 m of runway ahead). Leaving (E stopped on the ground), R, a crash and every other `endPlane` path hide the
twin and switch `PLANE.kind` back to 'cub'.

### Flying model

`buildVenomJet()` in venommesh.js: the display model's airframe and decals without the mount, the stone piles or the
plaque, lowered by `wheelY - main.r` (1.15 m) so the main wheels touch the ground at the group's origin. Built
**lazily on the first boarding**, so a fresh load adds nothing to the scene and the world fingerprint baselines stay
unchanged. All its objects are named anyway (`venomjet`, `venomjet-frame`, `venomjet-body`, `venomjet-paint`,
`jetflame`, `jetflame-outer`, `jetflame-core`, `venomjet-cockpit`), as #1867's `nitroflame` was.

### Flight numbers (JET = PLANE with overrides)

| | Cub | Jet |
|---|---|---|
| top speed `accel/drag` | 5.5/0.11 = 50 m/s | 10.5/0.06 = 175 m/s (3.5×, 630 km/h) |
| afterburner top (×1.5 thrust) | 75 m/s | 262 m/s (945 km/h) |
| vStall / vFull | 16 / 24 | 32 / 45 |
| vRotate / vLiftAuto | 18 / 23 | 38 / 48 |
| groundPitch | 0.19 (tailwheel) | 0 (nose wheel) |
| rollMax / rollRate | 0.6 / 2 | 1.0 / 2.5 |
| yawV (new) | none | 60 m/s |
| softSink / crashSink | 2.5 / 5 | 4 / 8 |
| reachCar / reachFoot | 12 / 5 | 15 / 8 |

`yawV` is new in `stepAir`: the speed in the turn formula is clamped to it, so the jet turns as tightly as it would at
60 m/s, about 25 s for a full circle instead of 165 s at true physics. A missing `yawV` means no clamp, and the Cub
is unchanged.

### Sound

The jet has a new voice in sound.js. `jetMix(input)` is pure, and `buildJet` / `applyJet` are the Web Audio side.
There are three layers:

- a turbine whine, two detuned oscillators at 900 Hz → 2400 Hz with the throttle
- a roar, looped noise through a low-pass at 350 Hz → 1450 Hz
- an afterburner rumble, noise low-passed at 140 Hz, on only with the boost

The afterburner multiplies the roar's gain by 1.8 and opens its filter by 500 Hz. The whine and the roar follow the
throttle with a 1.2 s time constant, the spool-up lag; the rumble lights within 0.15 s. The engine input gains
`jet: PLANE.on && PLANE.kind === 'venom'`. `propMix` goes silent when `input.jet`, and `rotorMix` already is
(`input.plane` stays true for both flyers).

### Afterburner

The afterburner is the same `planeBoost(keys.KeyN)` and `boostCfg` as the Cub after #1948: endless, 1.5× thrust,
nothing at idle throttle. The flame is a `jetflame` group at the jet pipe, rotated so its local +y points aft (scale.y
is the length, so `showPlaneFlame`'s flicker works unchanged):

- an outer cone in `#ff8a2a`, r 0.32 m, 2.6 m long, opacity 0.8
- a blue core in `#6ab8ff`, r 0.18 m, 1.4 m long, opacity 0.95

Both are `MeshBasicMaterial` with `depthWrite: false` and are hidden at rest and in the cockpit view.

### Cameras and cockpit

`JET_CAMS` and `JET_SIDE` are the Cub's distances × 1.4: the jet is 9.7 m long with a 12.7 m span, against the Cub's
6.9 m and 10.7 m. Phase 1's cockpit view is the **seat view without a drawn cabin**: the eye sits under the canopy
(`JET_EYE`), and `showCockpit` hides the exterior through `userData.exterior` / an empty `userData.cockpit`. The HUD
plate's `cockpit` class (#1927) stays Cub-only.

## Acceptance criteria

- E by the display Venom (car within 15 m, stopped; or on foot within 8 m) boards the jet on the strip's east end, nose
  towards 07. The display Venom stays on its mount.
- W takes it off within the strip: it is airborne after 10 s of W from the stand, with Space held from 38 m/s.
- Full throttle in level flight reaches more than 150 m/s (3× the Cub's 50 m/s top speed).
- N lights the afterburner: an orange-blue flame (not in the cockpit view), a louder roar, and 1.5× thrust. After 10 s
  of holding N it is still burning.
- The jet sound plays while in the jet: `audio().jet.gain > 0`, and the prop voice is silent. In the Cub, it is the
  other way round.
- C cycles chase, near, cockpit (the seat view, exterior hidden), drone and side.
- Landing on the strip or a road works with the jet's tolerances. A crash puts it back on its runway stand.
- E stopped on the ground gets out into the parked car. The flying twin is hidden, and the next E by the Cub's stand
  boards the Cub as before.
- `node --test tests/*.test.mjs` passes, and the world fingerprint baselines are unchanged.

## Assumptions

- **A1** [high] One plane mode with a flyer table (`FLYERS`, `PLANE.kind`).
  Rejected: a second jet mode that copies the plane block. `stepPlane` and `boostCfg` already take a cfg
  (plane.js:79, planenitro.js:10), and a copy would double about 110 lines of game.js:8846-8960.
- **A2** [med] The display Venom stays on its mount, and a flying twin appears on the strip's east end.
  Rejected: the jet leaves its mount. That needs the mount split from the airframe (venommesh.js:118-134), in the file
  #1942 is editing now, and is phase 3.
- **A3** [med] Flight numbers as in the table: top speed 175 m/s (3.5× the Cub), 262 m/s with the afterburner.
  Rejected: the real Venom's 1030 km/h as the dry top speed, which would cross the 8.9 km world (plane.js:18) in
  about 30 s.
- **A4** [med] `yawV` = 60 m/s turn clamp.
  Rejected: true coordinated-turn physics (plane.js:66). At 175 m/s and 57° of bank that is a 4.5 km radius, half the
  world.
- **A5** [med] The landing tolerances are softSink 4 and crashSink 8 (the Cub's are 2.5 and 5), because the jet comes
  down at twice the speed.
- **A6** [high] The afterburner is endless and has the Cub's 1.5× thrust.
  Rejected: a tank. The user confirmed the afterburner, and #1948 makes the Cub's nitro endless.
- **A7** [med] The flame looks as described above: an orange outer cone and a blue core, flickering like the Cub's
  (game.js:8897).
- **A8** [med] The jet sound is synthesised: whine, roar, and an afterburner rumble with a 1.2 s spool lag. No audio
  file.
- **A9** [med] Phase 1's cockpit is the frameless seat view under the canopy. A drawn jet cockpit is phase 2.
- **A10** [med] The jet cameras are the Cub's distances × 1.4.
- **A11** [high] The jet is built lazily on the first boarding, so the world fingerprint baselines
  (tests/world_fingerprint/*.json) are unchanged. Rejected: building it in `buildPlane`, which would add keys to four
  baselines, the way #1867's nitroflame did.
- **A12** [med] The ceiling stays at 600 m AGL, as for the Cub (plane.js:10).
- **A13** [med] The board reach is 15 m in the car and 8 m on foot from `VENOM.at`. The colliders keep the car about
  6 m off its centre (venom.js:51).
- **A14** [med] The strings are `jetPrompt` ("E: in die Venom steigen" / "E: fly the Venom") and `jetIn` ("W gibt
  Schub, Leertaste hebt ab 140 km/h ab, N zündet den Nachbrenner" / "W opens the throttle, Space lifts her off from
  140 km/h, N lights the afterburner").
- **A15** [high] Phase 1 needs #1948 merged (`planeBoost`). #1948 is dispatched.
- **A16** [med] The gear stays down in flight. Retraction is phase 3.
- **A17** [med] The display Venom's colliders stay on while the twin flies. The runway stand is about 145 m away.

## Consequences

- On the runway, two Venoms are in sight at once: the display one on its mount and the twin about 145 m away.
- At 175 m/s the jet crosses the world in about 50 s. `boundsTurn` (plane.js:87) turns it home often, and the
  `planeEdge` toast shows more often than in the Cub.
- The Cub's numbers, sound and views are unchanged. The jet shares the Cub's `PLANE.view` index, so C's last pick
  carries over between the two.
- Obstacle damage uses the jet's speed in the car's formula (`hitDamage`), so a hit at speed costs more than in the
  Cub.

## Phases

1. **This issue (#1946):** fly the Venom: the flyer table, the jet numbers, boarding at the mount, the flying twin, the
   jet sound, the endless afterburner, the cameras and the frameless seat view.
2. **Follow-up, a drawn jet cockpit:** a glareshield, a gunsight and the canopy bow, with the airspeed, altitude and
   heading dials reusing `gaugeAngles` (cubshape.js), like #1866 for the Cub. It is visual design, so it goes to Fable.
3. **Follow-up, the jet leaves its mount:** split the mount from the airframe in venommesh.js (after #1942). While the
   twin flies, the display airframe is hidden and the empty mount stays. The gear retracts in the air.

No issues are created for phases 2 and 3. They are listed here for the user to open when phase 1 has landed.
