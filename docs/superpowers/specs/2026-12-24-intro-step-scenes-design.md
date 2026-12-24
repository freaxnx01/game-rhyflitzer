# Step through the Intro scenes with ←/→ or a swipe (#2604)

## Goal

In the Intro (the attract tour behind the main menu) the player can jump one scene back or forward: **←/→** on a PC, a **swipe** left/right on the free picture area on touch. No visible buttons, no gamepad.

## Today

- `attract.js` `attractStep` is the scheduler: phases `dip` -> `play` -> `out` -> `dip`; `attractOrder(ATTRACT_SCENES)` gives the loop (modern, future, 1952). Skipped scenes are kept in `state.skipped`; `state.resume` carries the catch-up (a skipped scene that became runnable plays next, the loop then goes on at `resume`).
- `game.js` `window.__mm.attractGo(id)` (game.js:12229) jumps to one scene by id: `phase 'dip'`, `t 0`, `placed false`, `skipped` cleared, `ATTRACT.ready = false`, `ATTRACT.scene = null`. `stepAttractScene` then turns the dip on (`setAttractDip`, fade 0.6 s, index.html:291-292) and places the scene.
- `attractRunnable(scene)` (game.js:11808) says whether a scene can run now (entry ok, layer available, glTF landed).
- The double-click take-over (#2499) listens to `click` on `#overlay`; `TAKEOVER_CONTROLS` (game.js:11751) decides what is free picture. `#overlay` has `touch-action: manipulation` (index.html:219).
- The keydown handler (game.js:5319) swallows keys per open dialog, then `startMenuKey`. `ArrowLeft`/`ArrowRight` do nothing on the menu.

## Design

### Pure part (`attract.js`)

- `attractJump(state, dir, runnable)`: `dir` is -1 or +1. From `state.index` walk `dir` steps over `state.order`, wrapping at both ends, to the first scene `runnable(scene)` accepts (at most `order.length - 1` steps; the current scene is not a target). No such scene: return `state` unchanged. Otherwise return `{ ...state, index, resume: undefined, phase: 'dip', t: 0, placed: false, skipped }` where `skipped` has the target removed, and is emptied when the walk wrapped to index 0 (as `advance` does).
- `SWIPE = { minPx: 60, ratio: 2, maxSeconds: 0.8 }` and `swipeDir(start, end)`: `{x, y, t}` in px and seconds. Returns +1 (next) for a swipe to the left (`dx <= -minPx`), -1 (previous) for a swipe to the right, else 0. Needs `|dx| >= ratio * |dy|` and `t` within `maxSeconds`.

### Game part (`game.js`)

- `jumpAttract(dir)`: no-op unless `ATTRACT.on` and `!stillsCover()`. Sets `ATTRACT.state = attractJump(...)`, `ATTRACT.ready = false`, `ATTRACT.scene = null` (as `attractGo`), logs the action in a sentence. Exposed as `window.__mm.attractJump(dir)` for tests.
- Key: `attractKey(e)` placed right after `startMenuKey` in the keydown handler. Handles `ArrowLeft` (previous) and `ArrowRight` (next) only when `ATTRACT.on`, `#overlay` visible, `!STUDIO.open`, no Ctrl/Alt/Meta/Shift, and the target is no `input, select, textarea, [contenteditable]`. It calls `preventDefault`, and jumps only when `!e.repeat`.
- Swipe: `pointerdown/up/cancel` on `#overlay`, `pointerType === 'touch'` only. A start on a control (`TAKEOVER_CONTROLS`) or a second finger cancels. On `pointerup`, `swipeDir` decides. A fired swipe also resets the take-over's `tapPrev`. `tapStep` stays unchanged.
- `index.html`: `#overlay` goes from `touch-action: manipulation` to `pan-y pinch-zoom`, so the browser never claims a horizontal gesture (no `pointercancel`); vertical scroll, pinch zoom and the double-tap-zoom block of #2499 stay.

### Behaviour

The jump goes through the usual dip to black, the target scene is placed in the black, the tour then goes on normally from it. A taken-over run (#2499) is unaffected: during the unplaced dip the take-over ignores a tap, as before.

## Assumptions

- **A1** [confirmed] Controls: "Tasten ← / →" and "Wischen": ←/→ on PC, swipe left/right on the free picture area on touch. NOT visible ‹ › buttons, NOT gamepad.
- **A2** [confirmed] Implementation: "issue + enrich + pipeline".
- **A3** [high] ← is previous, → is next; a swipe to the left is next, as in a gallery (issue body, 2026-12-24).
  Rejected: swipe direction like the key. The issue decides it.
- **A4** [high] The logic is a pure `attractJump` in `attract.js`, game.js only applies it.
  Rejected: reusing `attractGo(id)`; it clears `skipped` and takes an id, so it would lose the catch-up debt. `attract.js:105`, `game.js:12229`.
- **A5** [high] A jump is the same state change `attractGo` makes (`phase 'dip'`, `t 0`, `placed false`, `ready false`, `scene null`), so the dip, placement and take-over rules need no change. `game.js:12229-12235`, `game.js:12196`.
- **A6** [med] The target is the nearest scene in the direction that `attractRunnable` accepts; scenes passed over are not marked skipped. The target leaves `skipped`; wrapping to index 0 clears it, as `advance` does (`attract.js:100`). With no runnable scene besides the current one, nothing happens. A catch-up `resume` is dropped by a jump.
  Rejected: landing on an unrunnable scene: the scheduler skips it forward, so ← would move forward.
- **A7** [med] A held key steps once: `e.repeat` is ignored, but still `preventDefault`ed.
  Rejected: stepping on every repeat; it would place a scene per repeat in the black.
- **A8** [high] The key is handled after the dialog guards and `startMenuKey` (`game.js:5319`), so any open dialog (INFOPC, ADV, help, settings, ...) swallows it first; typed arrows in an input, select or textarea are left alone.
- **A9** [med] Jumps are ignored while the loading still covers the tour (`stillsCover()`, `game.js:11730`): the still's handover counts the first scene's played frames and must not be disturbed.
- **A10** [med] Swipe thresholds: touch only, one finger, at least 60 px, `|dx| >= 2 |dy|`, within 0.8 s, starting on a free spot (not `TAKEOVER_CONTROLS`).
  Rejected: mouse drag (the issue says touch); a percentage of the screen width (60 px works on phones and tablets).
- **A11** [med] `#overlay` becomes `touch-action: pan-y pinch-zoom`. Chrome may fire `pointercancel` on a horizontal gesture under `manipulation`; with `pan-y` the horizontal gesture stays ours. `index.html:219`.
  Rejected: a non-passive `touchmove` listener with `preventDefault`; it fights the scroll and the pinch.
- **A12** [high] A swipe never takes the tour over: a moved touch produces no `click`, and a fired swipe resets `tapPrev`, so tap, swipe, tap is not a double tap (`game.js:11753-11761`).
- **A13** [med] No cooldown: a swipe or key during a dip or mid-fade jumps again from the current index.
- **A14** [med] No visible hint, no help-dialog entry (no buttons, per A1). The CHANGELOG entry is the only announcement.

## Consequences

- A scene that was passed over keeps its place in the loop; the loop goes on from the target, so a stepped-back scene plays again.
- Stepping back and forth restarts a scene's clock at 0 and replaces the dip's black each time, so rapid input shows rapid dips.
- `#overlay` loses native horizontal panning; it had no horizontal scroll (`overflow-x: hidden`).

## Tests

- Node (`tests/attract.test.mjs`): `attractJump` (next, previous, wrap both ends, unrunnable passed over, none runnable, resume dropped, skipped handling), `swipeDir` (direction, too short, too steep, too slow).
- Browser (`tests/test_attract_jump.py`, GPU browser): `__mm.attractJump`, arrow keys step the scene, key ignored in a focused select and with a modifier, a CDP touch swipe steps without a take-over, a swipe starting on a tile does nothing, the double-tap take-over still works (`tests/test_attract_takeover.py` stays green).
