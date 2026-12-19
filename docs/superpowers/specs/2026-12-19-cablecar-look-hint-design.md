# Cable car: say how to look around on boarding (#2302)

## Problem
In the future tour the cabin hint "look around with the mouse" (`footLookHint`) only appears as a toast
after the first click engaged pointer lock (`footLockLost`, game.js:9957). Before that nothing tells the player.

## Why the key bar entry did not show
`CABLE_BAR` (game.js:2016) is drawn by `stepKeybar` (game.js:5747-5751) when `cableAboard()`. The code path is
sound and `test_cablecar.py:198` covers it. It is invisible in exactly these cases:
- `KEYBAR.on` false: the setting persists in localStorage (`keybarOnFrom`, controls.js:125) and survives into the tour.
- Touch devices: `@media (pointer:coarse){#keybar{display:none!important}}` (index.html:453).
- It ghosts to 28 % opacity 30 s after its last context change (`FADE_S.keybar`, hudfade.js:4) and is a small top-centre row.
So the key bar is an optional, switchable, fading channel; it cannot carry a first-time instruction.

## Design
Use the tour hint (`#tuthint`), which is always on, not switchable, not faded, and aria-live.
While `cableRiding()`, `stepTourRide` (game.js:7227) renders a cabin hint instead of `''`:
- mouse: `tourHintCabin` - "Click once, then move the mouse to look around. Esc pauses."
- touch (`TUT_COARSE`): `tourHintCabinTouch` - "Swipe to look around."
de + en in strings.js. Chosen per frame, so a language switch follows. At arrival the existing code already
replaces it with `tourHintDrueben` (`arriveAcrossRhine`). Key bar and `footLookHint` stay as they are.

## Acceptance Criteria
- [ ] On boarding the cabin, `#tuthint` shows the look-around instruction immediately, before any click.
- [ ] Desktop text names the mouse; with `(pointer:coarse)` it names swiping. de and en both exist.
- [ ] The hint is independent of the key bar setting.
- [ ] On arrival the hint becomes `tourHintDrueben` as before; no hint remains after the tour.
- [ ] `test_cablecar.py` asserts the cabin hint (en + de) and no longer expects `''` while riding.

## Assumptions
- **A1** [high] Reuse `#tuthint` rather than a toast or new UI. Rejected: a toast (disappears, 1 s timing) and
  forcing the key bar on. `stepTourRide` (game.js:7226) already owns the hint while the cabin travels.
- **A2** [high] The hint stays for the whole ride. Rejected: a timed hint; the ride is short and the line is otherwise empty.
- **A3** [med] Root cause is the key bar's optional/ghost/touch-hidden nature, not a code bug; the tester's exact
  setting cannot be read from code.

## Consequences
- The hint line is occupied during the ride, which was empty before.
