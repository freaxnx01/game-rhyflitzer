# Debug panel stays below the key toast in a narrow window (#1773)

## Intent

Since #655 (commit 84cb639f) the debug panel (`?debug`) has two more lines (`screen`, `device`). In a narrow
**desktop** window (≤ 600 px wide, fine pointer) the panel is anchored at `bottom:162px` (`index.html:103`) and grows
upward until `max-height: calc(100vh - 166px)` (`index.html:130`). That is far more than the room below the key toast,
so the panel now covers the toast. `tests/test_toast.py::test_key_toast_is_centred_below_the_checkpoint_block[narrow-window]`
is red on both CI pools.

## Reproduction (headless, 2026-12-12, 390 × 844, swiftshader)

| box | left | top | right | bottom |
|---|---|---|---|---|
| toast | 34.4 | 238.7 | 355.6 | **304.5** |
| debug | 16 | **286.4** | 374 | 682 |

- 18 px overlap here (7 px on the Linux CI pool, 43 px on Windows: the long AMD GPU name wraps over more lines).
- Panel children: `#debugtext` 291 px, `#debughelp` 22 px, `#debugcampath` 48 px, `#knockreset` 30 px, so the panel is 396 px tall.
- Computed `#debug`: `max-height 678px`, `bottom 162px`, `overflow-y visible`.
- `#tc` stays at `top:12px` in a narrow desktop window. Only `(max-width:600px) and (pointer:coarse)` drops it to 140 px
  (`index.html:203-204`), so the toast's position does not depend on the window height.

## Goals

- In a narrow desktop window the debug panel never reaches the key toast, however many lines its text wraps to.
- The panel scrolls when its content does not fit, the same way the phone and Navi rules already do
  (`index.html:137`, `index.html:139`).

## Non-goals

- Phones (`pointer:coarse`): they already have their own layout (folded panel, `top:424px`, #449/#353), which stays untouched.
- Windows wider than 600 px: the `max-width:900px` and `min-width:901px` rules stay as they are.
- Shortening the debug lines or truncating the GPU name further (`debug.js:77`).
- The rear mirror: `--mirror-drop` is set on `#tc` only (`game.js:6725`), so the panel cannot follow it.

## Anti-goals

- The panel may not be pushed off screen or cut off without a scrollbar. Every line must stay reachable.

## Approaches

1. **Cap the panel's height to the room below the toast and let it scroll (chosen).** One `@media (max-width:600px)`
   rule after `index.html:130`. It sets `max-height` so the panel's top stays at or below 316 px from the top of the
   window (toast bottom 304.5 px plus a gap), and `overflow-y:auto`. This is the pattern the repo already uses for the
   phone portrait panel and for the Navi case. Coarse-pointer rules come later in the file and keep winning on phones.
2. Fold the panel to a header line in narrow windows, as phones do (#449). Rejected: it is a bigger behaviour change,
   and a desktop user with a mouse does not need it.
3. Anchor the panel at the top, below the toast, and let it grow down. Rejected: it would grow over the speedometer
   and the driving HUD at the bottom left.

## Design

In `index.html`, directly after the `@media (max-width:900px){#debug{max-height:…}}` rule (line 130):

```css
/* #1773: a narrow desktop window keeps #tc at the top, so the key toast ends near 305 px; the panel (anchored 162 px up) stops 316 px from the top and scrolls */
@media (max-width:600px){#debug{max-height:max(120px,calc(100vh - 478px - env(safe-area-inset-bottom,0px)));overflow-y:auto}}
```

`478 = 162` (bottom anchor) `+ 316` (lowest toast edge plus a gap). At 844 px of height that gives 366 px. The
`max(120px, …)` floor keeps the panel usable in very short windows, as the phone fold rule does (`index.html:146`).

## Tests

- The existing `test_key_toast_is_centred_below_the_checkpoint_block[narrow-window]` turns green.
- A new test makes `#debugtext` artificially tall (a style tag), which stands in for the Windows GPU name wrapping
  more. It asserts that the panel does not overlap the toast and that the panel scrolls (`scrollHeight > clientHeight`).

## Left to the builder

- The exact wording of the CHANGELOG entry.
