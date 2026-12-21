# Intro: a calm handover from the last loading still into the live tour (#2307)

## Goal

When the world is built, the loading stills hand over to the live Intro tour in one calm step: the last still stays fully on screen until the tour's first scene is placed and has rendered a few settled frames, then it crossfades once (about 1 s) into the moving scene. No black, no bare world, no cut.

## Reproduction (headless, GPU browser, full Hochrhein world, 1280x720)

Per-frame log (requestAnimationFrame: still layer opacities, `#attractdip` opacity, tour phase), page clock in ms. The browser was shared with two other game pages, so absolute frame times are pessimistic; the order and the gaps are the finding.

| t (ms) | what happens |
|---|---|
| 61835 | `endLoading()`; `stopAttractStills()` removes `.shown` from both layers and arms a 1000 ms timer |
| 59527 -> 63410 | one 3883 ms frame (main thread busy after the build); the opacity transition cannot start before the next frame |
| 63410-63610 | still layers read opacity [0,1] then [0,0]: the 1000 ms timer fired in the same blocked stretch and set `#attractstills` to `display:none`, so the fade never ran visibly: a hard cut to the bare world (menu over the canvas, player's car at the start) |
| 63680 | `startAttract()` -> `setAttractDip(true)`: black fades in over the bare world (0.35 at 64110, 1.0 at 64810) |
| 63691, 63987 | `sisseln-car` and `postauto-thanks` skipped ("cannot run yet": car models not in) |
| 64203-64309 | first scene (`planes-rhine`) placed in the black (700 ms frame at 64810) |
| 66009 | phase `play`; dip lifts 66009 -> 66677 |
| 66000-69000 | frame times in the first 3 s of the scene: median 208 ms, max 750 ms (12 frames) |

So the player sees: still, hard cut to the bare world (~0.3 s), fade to black (~0.7 s), black (~1.2 s), fade in (~0.7 s), scene running at 4-5 fps. The stills never crossfade into anything. `syncAttract` (`game.js` ~10488) places the first scene 2.5 s after `endLoading`, long after the stills are gone. Cause: `endLoading()` drops the stills at once (`game.js:258`, `618-624`) and `startAttract()` then adds the #2249 dip to black (`game.js` ~10500) over an empty screen.

## Behaviour

- `endLoading()` no longer fades the stills. It freezes them (`STILLS.state = 'holding'`): the slideshow timer stops, the picture on screen stays.
- While holding, the tour starts without the dip to black: `startAttract()` and `stepAttractScene()` skip `setAttractDip` for the first scene. The scene is placed and starts playing behind the still.
- Each frame, `syncAttract()` asks `stillsHandover()` (pure, `attractstills.js`): fade once the scene is in phase `play` for 4 rendered frames, or on abandon (player left the menu, tour broken or held, tracks failed), or after 8 s.
- The fade is the existing 1 s CSS opacity transition on the still layer; the box is removed on `transitionend` (1.5 s fallback), not by a 1000 ms timer.
- The button bar is hidden only while `#overlay.loading` (was: while the stills are on), so the menu is usable during the hold.

## Assumptions

- **A0** [confirmed] How the last loading still hands over to the live Intro tour: "Hold, then one crossfade": the last still stays fully on screen until the first tour scene is placed and has rendered a few settled frames, then crossfades once (~1 s) into the moving scene. No black.
- **A1** [high] Reproduced as above, so this is the real cause and not a guess. Rejected: a CSS-only fix; the cut comes from the timer firing in a blocked stretch, and the black from `startAttract` (`game.js` ~10500).
- **A2** [high] The crossfade is the existing 1 s `opacity` transition (`index.html:264`), as the answer says "~1 s". Rejected: a new duration or easing.
- **A3** [med] The fade starts when the scene has been in phase `play` for 4 frames, not at placement. Rejected: releasing at placement; in phase `dip` the scene stands still on its first pose (`stepAttractScene` draws only in `play`/`out`), so the player would fade into a frozen picture and see it start to move afterwards. "A few" = 4, counted in frames, not time, because frame times here are 100-250 ms.
- **A4** [med] Hold limit 8 s, then a plain fade. Measured: the first scene is placed 2.5 s after `endLoading` on a loaded browser. Rejected: holding forever (a missing tracks file, Ctrl+Y or a started run would leave the still up).
- **A5** [med] The slideshow stops at `endLoading` and the current picture holds. Rejected: keep cycling during the hold; a picture swap would land in the middle of the handover. A still that has been up for more than 4 s has finished its Ken Burns pan and stands still for the rest of the hold.
- **A6** [confirmed] (2026-12-19: "Show from end of loading") The button bar shows from `endLoading` (selector scoped to `#overlay.loading`, `index.html:271`). Rejected: keeping it hidden until the still is gone, which would hide the buttons for the hold plus the 1 s fade. #2288 only needs the bar hidden while loading (`test_menu_bar_stays_under_the_loading_intro`).
- **A7** [med] The first scene stays whatever the scheduler picks (today `planes-rhine`, because the car models are late). Rejected: reordering scenes; out of scope.
- **A8** [high] Lands after #2306 (stills overtaking each other): it edits `drawAttractStills`/`retireStill` and the `STILLS` object (`game.js:581-612`), this fix adds fields to the same object and rewrites `stopAttractStills`. The reverse order would force #2306 to rebase over a state machine it does not know.
- **A9** [high] No file collision with the open Intro issues #2251 and #2253. They edit `drawAttractScene`/`aimAttractCamera`/`__mm.attract` (#2251; it also adds exports to `attract.js`) and `hideAttractVehicles`/`buildTourVehicles` (#2253). This fix puts its pure helper in `attractstills.js`, not `attract.js`, and touches `endLoading`, the stills block, `startAttract`, `syncAttract` and one line of `stepAttractScene`. `tests/test_attract.py` is shared, but different tests.

## Consequences

- The menu shows over the still for about 2-4 s after loading before the scene appears; the load box is gone at once, as today.
- The first 0.5-1 s of the first scene is played under the still, so the player sees it from slightly after its start.
- The still's decoded images stay in memory 2-4 s longer than before.
- The first scene no longer begins with a dip to black; later scene changes keep the #2249 dip.
