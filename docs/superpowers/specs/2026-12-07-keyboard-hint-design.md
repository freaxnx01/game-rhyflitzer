# Keyboard hint for phone and tablet visitors (#547) — design

## Intent

A newspaper article (Neue Fricktaler Zeitung, via Verein Plattform Sisslerfeld) sends many readers to the game
on their phone. Phone controls exist since #535 (joystick, Gas/Brake, ☰ menu), but much of the game still lives on
keys, and readers only find that out while playing. The start screen should tell them up front: **"Best played on a
computer with a keyboard"**, and give them the link to pass on or keep for later. They can still start right away.

## Goals

- A short de/en line on the start screen, shown only on touch-only devices (phones, tablets without a mouse).
- A **"Share link"** button next to it: the native share sheet where there is one, else copy to the clipboard.
- A × that hides the hint for good (localStorage), like the iOS hint (#1080).
- The game stays fully startable; the hint never blocks or moves the start buttons.

## Non-goals

- No blocking modal, no "are you sure?" gate before starting.
- No change to the phone controls themselves (#535).
- No detection of a Bluetooth keyboard on a tablet beyond the first real key press (browsers do not expose it).

## Anti-goals

- Showing the hint on a desktop or laptop (including touchscreen laptops with a mouse/trackpad).
- Hiding a start button or pushing the bar on a small phone.

## Approaches

1. **Footer line on the start screen, same pattern as `#ioshint`** (chosen). Pure decision in a new
   `keyboardhint.js`, markup in `.foot` of `#overlay`, wiring next to the iOS hint block in `game.js`. Cheap,
   consistent with #1080, testable in node and Playwright.
2. **One-time modal on first visit.** More visible, but it blocks the start screen and is one more dialog that must
   own the keyboard/focus; rejected — readers want to try it right away.
3. **A hint card in the in-game hint system (`hints.js`).** Appears only after starting, i.e. too late; rejected.

## Design

### Detection — `keyboardhint.js` (pure, node-testable)

```js
export function isTouchOnly({ coarse, anyFine }) { return !!coarse && !anyFine; }
export function shouldShowKeyboardHint({ coarse, anyFine, dismissed, keyboardSeen }) {
  return isTouchOnly({ coarse, anyFine }) && !dismissed && !keyboardSeen;
}
export const KB_HINT_KEY = 'mm.kbHintDismissed';
```

`coarse` = `matchMedia('(pointer: coarse)').matches` (same query `TUT_COARSE`, `game.js:6158`, uses);
`anyFine` = `matchMedia('(any-pointer: fine)').matches`. No screen-width test: tablets are wide, and a narrow desktop
window is not a phone.

### When it disappears

- **× button** → hidden, `localStorage['mm.kbHintDismissed'] = '1'` (try/catch), stays hidden after reload.
- **A real key press** (`keydown` with `e.isTrusted`) → hidden for this session only (a keyboard is attached).
  `isTrusted` matters: the phone ☰ menu dispatches synthetic `KeyboardEvent`s (`pressKey`, `game.js:4494`) and those
  must not hide it.
- It lives in the start overlay, so it is naturally out of sight while driving and back on the next start screen.

### Markup and text

In `index.html`, `.foot` of `#overlay`, **before** `#ioshint`:

```html
<p id="kbhint" hidden><span data-i18n="kbHint">Best played on a computer with a keyboard. You can still play here.</span><button id="kbhintshare" class="btn small" type="button" data-i18n="kbHintShare">Share link</button><button id="kbhintx" type="button" data-i18n-aria="kbHintClose" aria-label="Dismiss">×</button></p>
```

CSS mirrors `#ioshint` (`index.html:232-234`): full-width flex row, `--sun` colour, 44 px × target.

Strings (`strings.js`, en + de):

| key | en | de |
|---|---|---|
| `kbHint` | Best played on a computer with a keyboard. You can still play here. | Am besten am Computer mit Tastatur spielen. Du kannst trotzdem hier spielen. |
| `kbHintShare` | Share link | Link teilen |
| `kbHintCopied` | Link copied | Link kopiert |
| `kbHintClose` | Dismiss | Schliessen |

### Share button

URL = `location.origin + location.pathname` (the start page without `?region=`/`?mode=`; on the live site
`https://rhyflitzer.ch/`). If `navigator.share` exists: `navigator.share({ title: 'Rhyflitzer', url })`, an
`AbortError` (user cancelled) is ignored. Otherwise `navigator.clipboard.writeText(url)` and the button text becomes
`kbHintCopied` for 2 s. If both fail, the button text is replaced by the URL itself so it can be read off.

### Debug hook

`window.__mm.kbHint = () => ({ shown: !$('kbhint').hidden })` for the Playwright test.

## Calls left to the builder

- Exact CSS spacing of the share button inside the row.
- Whether the copy feedback uses the button text (preferred) or the existing `toast()`.

## Testing

- `tests/keyboardhint.test.mjs`: `isTouchOnly` / `shouldShowKeyboardHint` truth table; strings exist in en and de.
- `tests/test_keyboard_hint.py` (Playwright, foreground): phone context (`has_touch`, no `is_mobile` — see `tests/test_touch_controls.py:34`; an init script pins the two media queries so the result does not depend on Chromium's emulation of `any-pointer`) → visible, ×
  persists across reload; desktop → hidden; a real key press hides it; no page errors.
