# Key caps in the on-foot line and the tour hints (#2311)

## Goal
#2301 (PR#2313) draws the keys of the tutorial hint as `<kbd>` caps through `{KEY}` tokens and `capsInline` (`keycaps.js`). Do the same for the on-foot toast `footOut` and the tour hints in `#tuthint` (`tourToCar`, `tourHintSeilbahn`, and any later hint that names a key).

## Behaviour
- `footOut` (en+de, `strings.js`): `Z` becomes `{Z}`. `getOut()` shows it with `toastHtml(capsInline(tr('footOut')))`. The compare in the HUD step that hides it (game.js ~5640) uses `stripCaps(tr('footOut'))`, because `textContent` of the rendered toast is the plain text.
- `renderTourHint(text)` renders `capsInline(text)` with `innerHTML` and skips the write when the HTML is unchanged (same guard as `renderTutorialHint`: `dataset.html`; aria-live must not re-announce).
- Keys that arrive as arguments: `howText` wraps a key cap in braces (`Z` -> `{Z}`); the board key in `seilbahnHint` is `{E}`. Touch stays plain text: `howText` returns the translated button label and `tourBoardTouch` stays unwrapped. The translation templates in `strings.js` do not change, so `tests/strings.test.mjs` stays valid.
- `tourHintSeconds` is fed `stripCaps(text)`, so the reading time does not count the braces.
- CSS: `#toast kbd` gets a cap look that fits the yellow toast (ink border, inherited font). `#tuthint kbd` exists already.

## Assumptions
- **A1** [high] Existing assertions on `#tuthint` `.textContent` stay valid: `<kbd>Z</kbd>` adds no whitespace, so the text reads the same. New assertions count `kbd` elements.
- **A2** [high] `footOut` keeps one text for keyboard and touch (no code branch exists); the `Z` cap shows on touch too, as the text named Z before.
- **A3** [med] Z and E are hard-coded in the strings (no rebinding), so no dynamic key lookup is added.
- **A4** [med] Toasts other than `footOut` that name keys are out of scope.

## Consequences
`#tuthint` is written with `innerHTML` for tour hints: only `capsInline` output (escaped) goes in.
