# Loading stills no longer overtake each other (#2306)

## Goal
While the Hochrhein world is built, the stills behind the load box crossfade one into the next, in order, whatever a build stage does to the main thread. A picture is never swapped while it is visible, and two pictures never fight over one layer.

## Measured cause (reproduced 2026-12-19, GPU browser, AMD Vega 11, full Hochrhein world, `index.html`, 1280x720)
A `MutationObserver` on `#attractstills`, a wrapper around the 100 ms `setInterval` and a `longtask` observer ran during a real load (world built after 73 623 ms):

- The main thread was blocked eleven times for more than 1 s: 7.2 s (at 9.8 s), **22.5 s** (at 17.0 s), 8.3 s, 2.0 s, 3.1 s, 5.8 s, 3.9 s, 3.7 s, 2.0 s, 4.4 s, 3.8 s. `STILL_SECONDS` is 4 s, so six of them are longer than one still. Only 16 interval ticks ran in 66 s (the 100 ms timer is starved).
- Hypothesis "absolute time skips indices": **confirmed**. `stillAt` is derived from `performance.now() - t0`; after the 22.5 s block the first tick (t0 + 9.7 s) jumped from index 0 to 2 (heli skipped), after the 8.3 s block at 47.8 s to index 10 (= 4 mod 6, ente-1952; 7 stills skipped).
- Hypothesis "retireStill waits on a layer the skip reuses": **confirmed, and wider than stated.** `drawAttractStills` puts index `i` on layer `i % 2`. A skip by an **even** number lands on the layer that is already on screen:
  - 17.0 s: layer 0 holds `plane-rhine` at opacity 1; the tick sets `src = train` on it, same tick, no fade. A hard cut (the logged computed opacity is `1`). Same at 47.8 s: `train` -> `ente-1952`, opacity 1.
  - Skips by an odd number, and the normal step, put the next picture on the free layer; there the leaving layer's stale `transitionend` listener is the problem: at 52.9 s layer 0 (`ente-1952`) starts to fade out and registers `settle`; the 5.9 s block freezes the main thread's animation clock (computed opacity still 0.983 at 58.9 s), the next tick puts `plane-rhine` on layer 0 and sets `shown` again, and at 62.9 s the old `transitionend` fires `settle` on that now visible layer: it drops `ken` (the pan snaps back, a jump) and rewrites `src`.
  - The compositor keeps the CSS fade and the Ken Burns pan running during a block; the main thread's view of them (`classList`, computed opacity) lags until its first frame afterwards. Decisions taken in the first timer task after a block therefore read a stale state.

So the cause is two coupled design errors in `game.js` (~578-625): the picture to show is a function of wall-clock time (can skip any number, even ones that reuse the visible layer), and the hand-off of the leaving layer is a fire-and-forget `transitionend` that is never cancelled.

## Behaviour (after)
- One step per advance, never a skip: the slideshow state is a step counter, not a clock. A step is due when the current picture has been up for `STILL_SECONDS` **and** the previous crossfade has been seen to finish (the leaving layer's `transitionend`). A long block therefore delays the next picture; it does not skip one. After the block the next tick waits for the frame that delivers `transitionend` (<= one frame) and then crossfades once.
- Safety net: if no `transitionend` arrives within `STILL_SECONDS + STILL_FADE + STILL_GRACE` (2 s) of the step, the step goes ahead anyway.
- Layers strictly alternate (`step % 2`). The incoming layer is reset to opacity 0 (no transition, forced reflow) before it fades in, so a stale computed state cannot make it pop in.
- The leaving layer's `transitionend` handler is bound to that step and removed when a later step starts; a stale one can no longer touch a visible layer.
- Unchanged: the pictures and pans (`ATTRACT_STILLS`), the CSS in `index.html`, `stopAttractStills` and the handover to the tour (that is #2307).

## Order with #2307
**#2307 lands after #2306.** #2307 edits `endLoading` / `stopAttractStills` and needs to know which layer is the last, visible one and that its fade is settled; after this change that is `STILLS.step % 2` and `STILLS.outgoingDone`, well defined. The reverse order would build the handover on the old clock-derived state.

## Assumptions
- **A1** [high] Fix the state machine, not the cause of the blocks. Rejected: slicing the build into shorter stages. `game.js:258` area / the stage loader is a separate, large perf topic; the 22.5 s block alone shows it cannot be made short enough.
- **A2** [high] Never skipping a picture is acceptable and simpler than "skip but fade properly". The issue allows skips; stepping one at a time keeps order and needs no wrap logic. Cost: after a long block the current picture simply stays up until the first frame.
- **A3** [med] Gate on `transitionend` with a time-based safety net rather than rendering-clock APIs (`document.timeline`, `Animation.finished`). Rejected: the Web Animations API, a bigger rewrite of the CSS transition into script. `transitionend` already is the existing mechanism (`game.js:605-610`).
- **A4** [med] Delete `stillAt` and its tests (`tests/attractstills.test.mjs`), replacing them with the pure `stillAdvance`: after this change nothing calls `stillAt` and `STILL_FADE`'s only other use is in it. No dead code (base rules). `docs/superpowers/plans/2026-12-15-attract-mode.md` mentions it as history and is not rewritten.
- **A5** [med] The browser test freezes the main thread with a busy loop and delays the world fetch with an init script, instead of waiting for a real long build: it is deterministic and costs about 40 s instead of 75 s+. The measured real load stays the evidence, not the test.

## Consequences
- On a slow device the stills run behind real time (a 22 s block shows one picture for 22 s instead of jumping): the order and each crossfade are what the player sees. The load box time is unaffected.
- Reduced-motion: the CSS still fades opacity (only the pan stops), so the `transitionend` gate works there too.
- #2307 can rely on `STILLS.step` and `STILLS.outgoingDone`.
