# Start screen: fixed-height text slot (#2070)

## Problem

On the start screen the slot `#ovtext` (inside `.slot`, `index.html:246-247,804`) shows the description of the hovered or focused button (`showModeText`, `game.js:7176`; the Delivery button sets its own text, `game.js:7217`). The texts differ in length, so the slot grows and shrinks while the pointer moves over the bar, and the layout around it moves.

## Reproduction (headless, GPU browser, 2026-12-14)

Hover each bar button, read `#ovtext` height, the slot height, the bar's top edge and `#overlay.scrollTop`:

| Language, viewport | `#ovtext` height range | Visible effect |
|---|---|---|
| EN, 1280x720 | 51.3 to 102.6 px (2 to 4 lines) | slot top edge jumps 51 px; bar top 310.0 to 310.3 (the flex `.mid` absorbs it) |
| DE, 1280x720 | 51.3 to 102.6 px | same, bar top 229.6 to 230.3 |
| EN, 390x844 | 40.5 to 101.3 px | bar top moves 46.7 to 87.4 px (a 40.7 px jump); `scrollTop` 170 to 190 |
| DE, 390x844 | 40.5 to 101.3 px | slot grows 61 px; `scrollTop` 225 to 285, the content scrolls with every hover |

Longest text: the future tour (277 chars EN, 291 chars DE); shortest about 95 chars.

## Cause

`#ovtext` has no minimum height, so `.slot` takes the height of the current text. `.mid` is `flex:1; align-items:flex-end`, so on a tall screen only the slot's top edge moves. On a phone the menu is taller than the viewport and `scrollMenuToEnd` (`game.js:7208`) keeps it scrolled to the end, so a height change moves the bar or the scroll position.

## Design

Reserve the height of the tallest text. A static CSS value cannot do it: the tallest text depends on language and slot width (phone: 15 px font in a narrow slot). So:

- New `reserveSlotHeight()` in `game.js` next to `showModeText`. It builds an off-screen probe (a clone of `#ovtext`, `position:absolute; visibility:hidden; width` = the slot's content width), writes every text the slot can show for a visible button into it (`modeText(mode)` for each non-hidden `MODE_BTN` button, plus `tr('deliveryIntro')`), takes the largest height and sets `#ovtext.style.minHeight` to it.
- Called at the end of `renderStartScreen()` (runs on every language change via `rerenderAll`, and when the car changes) and on `resize`.
- Guard clauses: no-op while `#overlay` is hidden or `#overlay.loading` has no width; remove the probe in all cases.
- The slot never shrinks below its largest text, so no hover changes any height. Texts of the finished state (`result`, finished texts) are out of scope: they replace the slot content once, they are not hover-driven.

Rejected: fixed `min-height: 7em` in CSS (wrong in DE on a phone, too tall in EN on desktop, breaks when a text is added); one element per text stacked in a grid (rewrites the markup and the `aria-live` slot).

## Acceptance Criteria

- [ ] Hovering or focusing any start-bar button leaves `#ovtext` height and the bar's top edge unchanged, in DE and EN, at 1280x720 and at 390x844.
- [ ] `#ovtext` height equals the height of the tallest button text of the current language and width.
- [ ] A language switch and a viewport resize re-compute the reserved height.
- [ ] No console error; the loading screen and the world-gone state look as before.

## Changelog

German entry with `- en:` line under `[Unreleased]`, Europe/Zurich timestamp.
