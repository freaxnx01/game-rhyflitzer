# The opening ribbon on the Südspange tears (#1958) — design

## Problem

Future-mode tour, station 1 on the Südspange: `futureOpening` (`game.js:1830`) puts a red ribbon across the
road as one rigid `BoxGeometry(span * 2, 0.5, 0.1)` (`game.js:1836`). It has no collider and no reaction, so
the car drives straight through it.

## Goal

When the player's vehicle drives through the ribbon, it **tears**: two halves, each hinged at its post, drop
and flap down toward the ground, with a short ripping sound. It stays torn for the rest of the tour run and is
whole again at the next tour start.

## Design

### Pure module `ribbontear.js` (node --test, no THREE, no DOM)

- `RIBBON` constants: ribbon height over the road (`1.15`, as today), the height band a vehicle must be in to
  hit it (`band: 2.5` m over the road surface — a plane or helicopter passing over does not tear it), a
  teleport guard (`maxStep: 8` m: a frame step longer than this is a placement, not driving), and the drop /
  flap timing.
- `ribbonLine(x, z, a, span, y0)` — the ribbon as a line across the road: centre, the road direction
  `(cos a, sin a)`, the across direction `(-sin a, cos a)` (the same `nx`, `nz` `futureOpening` already uses),
  half-span and road height.
- `ribbonCrossed(rib, prev, cur, r)` — true when the vehicle centre went from one side of the ribbon to the
  other between `prev` and `cur` (`{ x, y, z }`), at a point within `span + r` of the centre across the road,
  and below `y0 + band`. `prev === null`, a step longer than `maxStep`, or no sign change → false.
- `halfAngle(t, span)` — the droop of one half `t` seconds after the tear: an exponential fall toward the hang
  angle plus a decaying flap, never past the hang angle. The hang angle is `asin((height - 0.05) / span)`,
  so the free end comes to rest just over the road instead of sinking into it (a half is ~5.6 m long, the
  ribbon hangs at 1.15 m).
- `tearLevel(speed)` — sound level from the vehicle speed (m/s), clamped to `[0.4, 1]`.

### Sound: a `tear` recipe in `knock.js`'s `soundPlan`

A quick run of bright band-passed noise ticks (the rip), then two soft low-passed whooshes (the halves
flapping down). Played through the existing `SFX.knock(sound, level)` (`game.js:4795`), which already plays any
`soundPlan` recipe and honours mute. `KNOCK_SOUNDS` is derived from `KINDS` (`knock.js:29`), so `tear` is not a
network knock sound.

### game.js

- `futureOpening` builds two halves instead of the one box: per side a pivot `THREE.Group` at the post, at
  ribbon height, yawed like today's box (`rotation.y = -(a + π/2)`, which maps local x onto `(nx, nz)`), with
  a `BoxGeometry(span, 0.5, 0.1)` child offset half a span toward the centre. Untorn, the two halves meet in
  the middle and look exactly like today's ribbon. It stores `FUTURE.tear = { line, halves, torn, t, prev }`.
- `stepRibbon(dt)` runs in `stepCar` next to `KNOCK.step` (`game.js:6619`), so every road vehicle the player
  drives (car, bus, tanker …) and the `__mm.step` test hook go through it. It does nothing without
  `FUTURE.tear`, while the future is off, or on foot. On a crossing it marks the ribbon torn, plays the sound
  and from then on poses both halves with `halfAngle`.
- `resetRibbon()` from `startTourRun()` (`game.js:6965`): whole again, `prev` cleared.
- Debug: `__mm.future()` gains `ribbonTorn` and `ribbonAxis` (`[ux, uz]`, the road direction at the ribbon);
  `__mm.tourRestart()` restarts the tour (`startRace('future')`) for the Playwright test.

## Acceptance criteria

- Driving the car through the ribbon on the Südspange in the tour tears it: both halves drop and flap toward
  the ground at their posts, and a short tear sound plays.
- It also tears with any other road vehicle the player drives (bus, tanker, …).
- It stays torn for the rest of the tour run; starting a new tour shows it whole again.
- A placement/teleport across the line, walking through on foot and flying over it do not tear it.
- Node tests for `ribbontear.js` and the `tear` sound recipe pass; the Playwright test drives through and
  restarts the tour.
- CHANGELOG entry under `[Unreleased]`.

## Out of scope

- Network sync of the torn state to other players (the tour is a single-player mode).
- Cloth simulation; the halves are rigid boxes that rotate about their posts.
