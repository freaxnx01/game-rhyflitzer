# Prop sound follows climb and descent (#1889): design

Lands after #1867 (plane nitro, `docs/superpowers/specs/2026-12-11-plane-nitro-design.md`). The plan is written against
the `propMix` shape #1867 leaves behind: `PROP.boostGain` (1.6) and `PROP.boostF0` (12 Hz), `input.boost`.

## Intent

The Super Cub's prop voice (#1678) follows only the throttle (`sound.js:92`). Tester wish: "kann der ton beim flugzeug
alternieren bei steigen und sinken?" It should sound like a real fixed-pitch prop: climbing, the engine labours; sinking,
the prop winds up.

## Assumptions

Confirmed by the user in the request (not re-decided):

- **A1** [confirmed] "Wie echt: steigen tiefer, sinken höher". Climbing: the tone drops and gets a bit louder. Sinking or
  diving: the tone rises, plus a soft wind rush.
- **A2** [confirmed] "Mit #1867 in Welle 2". #1867 also changes `propMix` (while boosting: level x1.6, pitch +12 Hz). The two
  must compose; this lands after #1867, so the plan is written against #1867's `propMix`. The vertical-speed input is
  smoothed so the tone does not jitter.

Decided here:

- **A3** [high] The vertical speed is `PLANE.st.vy` (`plane.js:68`, m/s, positive up). `engineInput` (`game.js:4844`) gets a
  new field `planeVy`, smoothed with a pure helper `smoothVy` in `sound.js` (exponential, time constant 0.4 s), the same
  idea as `ACCEL_S` (`game.js:4837`). Rejected: reusing the existing `climb` field. It is `P.vy` of the car and 0 in the
  plane (`game.js:4845`), and the engine voice reads it.
- **A4** [high] The effect is a pure function `climbVoice(vy)` returning `{ pitch, gain, wash }`. Climb `c` and sink `s` are
  0..1, with a dead zone of 0.5 m/s and full effect at 8 m/s (a steady climb of the Cub is about 5-8 m/s, `plane.js:68`,
  `pitchMax` 0.35 at 50 m/s gives about 17 m/s at the extreme). Climbing: pitch x(1 - 0.12 c), level x(1 + 0.25 c).
  Sinking: pitch x(1 + 0.18 s), wash level `PROP.wash + 0.06 s`. Rejected: also moving the blade beat; the user asked
  for tone, level and wind only.
- **A5** [med] Composition order inside `propMix`: throttle curve first, then #1867's boost (level x1.6, pitch +12 Hz), then
  the climb factors on the result: `f0 = (f0Throttle + boostF0) * pitch`, `gain = gainThrottle * boostGain * gain`. So a
  boosted climb is both louder and lower than a boosted level flight. Rejected: climb before boost; the product is the
  same for the gain but the +12 Hz would then not scale with the climb.
- **A6** [med] The wind rush reuses the prop wash noise (`sound.js:166`, a lowpass at 500 Hz): `buildProp` returns its gain
  node and its filter, `applyProp` sets `mix.wash` and a cutoff that opens from 500 to 1400 Hz with the sink. Rejected: a
  new noise source (another looping buffer for a soft effect).
- **A7** [med] A stall (`plane.js:68`, sink -7 m/s) counts as a sink: the tone rises and the rush comes in. That fits a
  nose-down plane. No special stall sound.
- **A8** [low] The numbers (-12 % / +25 % climbing, +18 % sinking, wash +0.06, 8 m/s reference) are ear guesses, not
  measured. Everything sits in one `PROP` block so a tester's "too much" is a one-line change.
- **A9** [med] Test only the pure mixing with node. No Playwright test: the audio graph has no new structure to verify
  beyond two parameter writes, and the existing prop tests in `tests/sound.test.mjs` already cover the node level.
- **A10** [med] On the ground `vy` is 0, so a taxiing plane sounds as today. Landing and crash silence (`dead`) is unchanged.

## Design

- `sound.js`: `PROP` gains `climbDead: 0.5, climbFull: 8, climbPitch: 0.12, climbGain: 0.25, sinkPitch: 0.18, sinkWash: 0.06,
  washCut: 500, sinkWashCut: 1400, vyTau: 0.4`. New pure `smoothVy(prev, vy, dt)` and `climbVoice(vy)`; `propMix` applies
  `climbVoice(input.planeVy ?? 0)` after the throttle and boost terms and returns `wash`, `washCut` as well.
- `buildProp` returns `wash` (gain) and `washFilter`; `applyProp` writes both with time constant 0.3 s.
- `game.js`: `engineInput` adds `planeVy`, smoothed through a module-level `PLANE_VY_S` the way `ACCEL_S` works.

## Consequences

- File overlap with #1867: both touch `PROP`, `propMix` and the `engineInput` return (`game.js:4844`). This one lands
  second and rebases onto its `boost` field; the hunks differ.
- Side effect: the plane's average level is slightly higher in climbs, so long climbs are a little louder than today.
- The new `mix` fields (`wash`, `washCut`) show up in `SFX.state().prop`, which tests read.
