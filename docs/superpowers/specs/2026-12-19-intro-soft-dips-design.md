# Intro: soft dips between scenes (#2249)

Status: draft 2026-12-19. Issue #2249, Intro/attract tour (#2071).

## Problem

Between two Intro scenes the screen cuts to black at once, stays black until the next scene is placed, then lifts. A tester
found it too dark ("kurz ganz schwarz"). Cause: `#attractdip.on{transition:none}` (`index.html:271`), so the dip jumps to
opacity 1; only the lift fades (0.4 s, `index.html:270`). Only the first dip of a visit fades in (`.soft`, 0.6 s,
`index.html:272`).

## Decision (confirmed)

Soft dip: fade to black over ~0.6 s and back in, instead of a cut. The next scene may still be placed in the dark.

## Design

- **Scheduler (`attract.js`, pure).** New timing `ATTRACT_TIMING.fadeOut = 0.6`. A new phase `'out'` sits between `'play'`
  and `'dip'`: the last `fadeOut` seconds of a scene's own `seconds`. `attractStep` moves `play -> out` when
  `t >= scene.seconds - fadeOut`, keeps `t` running (no reset), and `out -> dip` (advance the index, `placed: false`) when
  `t >= scene.seconds`. No action is emitted for the new transition. Scene lengths and the loop cadence stay as they are.
- **Dip element (`index.html`).** `#attractdip` fades both ways with the same duration as `fadeOut`:
  `transition: opacity .6s ease-in` on `.on` (fade to black), `.6s ease-out` on the base rule (lift). The `.on{transition:none}`
  rule and the `.on.soft` rule go; the plain `.on` fade is what `.soft` was.
- **Wiring (`game.js`).** `setAttractDip(state.phase !== 'play')` already turns the dip on for `'out'` (no change needed
  there beyond dropping `soft`). `stepAttractScene` must keep drawing the scene during `'out'` (`state.phase === 'play' ||
  'out'`), so vehicle and camera keep moving under the fade. `startAttract` and `setAttractDip` lose the `soft` handling.
- **Placement stays in the black.** `placeAttractScene` hides the previous vehicles and places the next scene
  (`game.js:10433`) only in phase `'dip'`, which now begins when the fade has finished; the dip is fully black by then.
- **Pure test for the CSS/timing link.** A node test reads `index.html` and asserts the `#attractdip.on` transition duration
  equals `ATTRACT_TIMING.fadeOut`, so the two cannot drift apart.

## Assumptions

- **A1** [confirmed] Soft dip as the transition. Answer: "Soft dip, fade out and in: fade to black over ~0.6 s and back in, instead of cutting to black. Small, safe CSS/timing change; the next scene can still be placed in the dark."
- **A2** [high] The fade-out is inside the scene's own `seconds` (its last 0.6 s), not extra time after it.
  Rejected: a fade after `seconds`. Vehicle and camera tracks clamp at their duration (`game.js:10459` `poseAlong` uses
  `Math.min(t, track.duration)`, and each track lasts the scene's seconds, `tests/attract.test.mjs` "LastsTheScenesOwnSeconds"),
  so a later fade would show a stopped vehicle.
- **A3** [med] Fade duration 0.6 s both ways. The lift grows from 0.4 s to 0.6 s so the two sides match; the issue text
  names 0.6 s for the first dip. Rejected: keeping 0.4 s for the lift (uneven rhythm).
- **A4** [med] `minDip` stays 0.5 s (`attract.js:20`). The black part is then 0.5 s or longer (placement), flanked by two
  0.6 s fades. Rejected: shortening it; `tests/attract.test.mjs` "ShortDipOrNotReady" steps 0.4 s and expects no play, and
  the issue asks for a softer, not shorter, transition.
- **A5** [med] The visible shot is 0.6 s shorter than before, because the fade-out takes the scene's tail. The Postauto
  rear display scene (`seconds: 8`, display needs 4 s, `attract.js:20`) keeps over 7 s, so #800 is not affected.
- **A6** [high] `prefers-reduced-motion` gets the same fade: it is an opacity change, no movement, and a hard cut is the
  harsher option for that audience.
- **A7** [high] `__mm.attractGo` (`game.js:10544`) keeps jumping to phase `'dip'` directly; with the new CSS that jump now
  fades to black over 0.6 s instead of cutting. Tests wait for `phase === 'play'` (`tests/test_attract.py:39`), so they
  are not affected.

## Consequences

- The wait for the next scene is not longer: the fade-out is inside the scene time, the lift (0.6 s instead of 0.4 s) adds
  0.2 s per scene change to the time until the shot is fully bright.
- `__mm.attract().phase` has a new value `'out'` for the last 0.6 s of a scene; `dip` reports true then. Any test or script
  that samples a scene near its end sees the dip already on.
- Stopping the tour (player presses a button) lifts the dip over 0.6 s instead of 0.4 s.

## Order against sibling issues

Touches `attract.js` (`ATTRACT_TIMING`, `attractStep`), `game.js` `stepAttractScene`/`startAttract`/`setAttractDip` and the
`#attractdip` CSS. #2250, #2251, #2252, #2253, #2254 work on scenes, vehicles and tracks (`ATTRACT_SCENES`,
`placeAttractScene`, `data/attract-hochrhein.json`), other lines. No required order; textual overlap is at most in
`tests/attract.test.mjs` (#2254 changes `SCENE_IDS`) and `attract.js` (#2254 adds a scene): rebase cleanly either way.
