# Debug panel on a phone in portrait: foldable (#449)

Since the viewport meta (#354) a phone lays out at its real width (390 × 844). The `?debug` panel then has no free slot in portrait: it sits below the toast and reaches into the steering buttons, and with the legend open it fills the rest of the screen.

## Today (read from the code, not measured again)

- Portrait anchor: `top: 424px`, `max-height: 100vh - 428px`, `overflow-y: auto` (`index.html:117`). The issue's "y 310" predates #785/#790.
- Steering buttons sit in the bottom corners since #1183 (`index.html:349-355`). On 390 × 844: `#tMenu` y 664-712 (left), `#tStick` y 724-828 (left), `#tH` y 712-756 and `#tG`/`#tB` y 764-828 (right). The panel is up to 358 px wide from x 16, so it crosses all of them once it is taller than 240 px.
- The open legend hides `#touch` (`index.html:114`).
- The `?` toggles the legend (`game.js:8560`); a click on the panel copies it (`game.js:8554`).

## Design

Only inside `@media (pointer:coarse) and (orientation:portrait)`; everywhere else nothing changes.

1. **Header line.** A new first child `<button id="debugfold">Debug</button>` with a chevron (`▸` folded, `▾` open, CSS `::after`). Hidden by default (`display:none`), shown in the media query. 36 px high (finger-sized, like `#debughelp` at `index.html:112`).
2. **Folded (the start state).** `#debug` has no `open` class, and in the media query every child but `#debugfold` is `display:none`. The panel is one line, about 52 px high at y 424, clear of every steering button.
3. **Open.** A tap on the header toggles the class `open` on `#debug`. The values and rows show as today, but the panel is capped at `max(120px, 100vh - 612px - safe areas)`: 232 px on 844, so it ends at y 656, 8 px above `#tMenu`. Longer content scrolls (the panel already has `overflow-y:auto` there).
4. **Legend in place of the values.** With the legend open, every child but the header, the `?` and the legend is `display:none`, and the cap returns to `100vh - 428px` (the steering buttons are hidden anyway). The legend scrolls inside it.
5. **Folding closes the legend**, otherwise `#touch` would stay hidden behind a folded panel.
6. The header tap does not copy the panel and drops focus (Enter is the horn), like the `?`.
7. `window.__mm.debug()` gets `open` (the class), for tests.
8. One new string `dbgFoldBtn` (aria-label): en "Show or hide the debug values", de "Debug-Werte ein- oder ausblenden". The visible word "Debug" is the same in both languages.

The state lives in the DOM class only; JS has no media query. Rotating to landscape shows the whole panel whatever the class is.

## Acceptance criteria

- On a phone in portrait (390 × 844, coarse pointer) the `?debug` panel starts as one header line, at most 60 px high, and overlaps none of `#tStick`, `#tG`, `#tB`, `#tH`, `#tMenu`.
- A tap on the header shows the values; the panel stays inside the screen and still overlaps none of the steering buttons. A second tap folds it again.
- With the panel open, a tap on `?` shows the legend and hides the values; the panel stays inside the screen.
- Folding the panel closes the legend and the steering buttons are back.
- The header tap copies nothing.
- On a desktop (960 × 540) the header is not visible and the panel looks and behaves as before.
- `dbgFoldBtn` exists in English and German.
- `tests/test_debug.py`: the phone legend tests pass, the stale comment above `VIEWPORT` is corrected.

## Assumptions

Accept-low policy: not set.

- **A1** [confirmed] Layout on a phone in portrait: answer "Einklappbar": on a phone the panel starts as a slim header line; a tap expands it, and the legend then shows in place of the values. Smallest change; the desktop layout stays the same.
- **A2** [high] "Phone in portrait" is the media query `(pointer:coarse) and (orientation:portrait)`, the one the panel's portrait anchor already uses (`index.html:117`). Rejected: `matchMedia` in JS or a width breakpoint.
- **A3** [med] The header shows the word "Debug" and a chevron, no live value. Rejected: the fps line in the header (it changes width every tick and needs a second render path).
- **A4** [med] The open panel is capped above the steering buttons (232 px on 844) and scrolls. Rejected: hiding `#touch` while the values show (the fps line of #1069 is for watching while driving) or letting the panel cover the buttons (the issue's complaint). `index.html:349-355`.
- **A5** [high] Folding closes the legend. Rejected: keeping it open behind the fold; `index.html:114` would keep the steering buttons hidden.
- **A6** [med] The folded state is not stored; every page load starts folded. Rejected: `localStorage`.
- **A7** [med] A phone in landscape keeps today's layout (`index.html:92`, `112`). The issue is about portrait only.
- **A8** [high] The issue's numbers (y 310, `#tH` at y 460-544, `#tL`/`#tR`) are stale after #785/#790 and #1183; the design uses today's values (`index.html:117`, `349-355`).
- **A9** [high] The phone tests that open the legend (`tests/test_debug.py:298`, `:344`, `tests/test_toast.py:96`) first open the panel. That is an intended behaviour change, not a test bent to green.
- **A10** [high] The Navi rule (`index.html:119`) keeps its own cap and is not touched.

## Consequences

- With the Navi open on a phone, `index.html:119` still wins (more specific): the open panel may be 260 px high and touch `#tMenu` by about 20 px, as it can today.
- On a short phone (under about 740 px high) the 120 px floor makes the open panel reach `#tMenu`; folded it is still clear.
- In the open panel the header and the `?` scroll away with long content (the panel itself scrolls, as before); scroll up to fold.
- A tap on the folded panel's edge (not the header) still copies the values.
- `test_shots.py` and `test_toast.py` phone shots now show the folded panel.
