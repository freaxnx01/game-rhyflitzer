# Sisseln info boards: emojis, pixel art and scrolling text (#2753) -- design

Builds on #2129 / PR#2452 (SisselnOS app "Infotafel"). Demo for the school visit: children type on the board. Buildless vanilla JS, `de` + `en`, in memory only like the rest of the custom page. Exception to the Hochrhein freeze, released by the maintainer on 2026-12-27.

## Today

- `game.js` `INFOPC` (about 10967-11059): three inputs (`maxlength=20`), four LED colours (`infoboard.js` `LED_COLORS`), Senden / Tafel zurücksetzen. `infoPcSend` stores `INFOBOARDS.custom = { lines, color }`.
- `infoboard.js`: `pagesFor`, `pageIndex` (fixed 6 s per page), `pageLines`, `boardKey` (redraw only when the key changes), `pageColors`.
- `game.js` `drawInfoPage` (2561) paints the lines with `fillText` on the 480x320 `BOARD.tex` canvas; `stepInfoBoards` (2640) redraws on a key change only.
- Canvas area stays under 512x512 (comment in `infoboardart.js`: the GPU browser blanks larger 2D canvases). 480x320 is fine and does not change.

## Design

### 1. Emojis: a built-in pixel set, never `fillText`
Emoji glyphs depend on the OS font (a headless Linux runner has no colour emoji, the GPU browser screenshots would show tofu) and could not take the LED colour. So `infoboardemoji.js` (pure) holds **16 hand-drawn 9x9 one-bit sprites**: heart, smile, wink, star, sun, flower, tree, car, train, fish, ball, thumbs-up, rocket, cat, snowflake, music note. Each maps from its native emoji (`❤️ 😀 😉 ⭐ ☀️ 🌸 🌲 🚗 🚆 🐟 ⚽ 👍 🚀 🐱 ❄️ 🎵`, variation selector U+FE0F ignored).

- `parseLine(text)` returns segments `{ text }` or `{ emoji: id }`. An emoji outside the set is dropped (no tofu).
- Children enter emojis from a **row of 16 picker buttons** in the app (they insert the native emoji into the focused line) or with the OS emoji keyboard; no `:shortcodes:` (7 characters would eat the 20-character line).
- On the board a sprite is drawn as lit dots in the page's LED colour, scaled to the line's cap height, in line with the `fillText` letters.

### 2. Pixel art and ASCII art: a second custom page
`custom` becomes `{ lines, color, art, scroll }` (`art`: 16 strings of 24 characters, `#` lit and `.` dark, or `null`; `scroll`: boolean). When `art` is set the rotation gets a second custom page `kind: 'art'` right after the text page; each page is optional (text only, art only, both).

- Art grid 24x16 cells = 20 px per cell on the 480x320 face, drawn as round LED dots in the page colour on the dark panel.
- The app gets a **pixel editor**: a 24x16 `<canvas>` (about 240x160 CSS px) where click and drag set or clear cells, with Clear and Invert buttons.
- **ASCII import**: a monospace `<textarea>` (16 rows x 24 columns); every non-space character is a lit cell; "Übernehmen" loads it into the editor.
- Art goes through no word filter (no letters); sending art with nothing else is a valid send.

### 3. Scrolling text (Laufschrift)
A checkbox "Laufschrift" in the app. With it, the filled lines join with `  +++  ` (`SCROLL_GAP`) into one line, drawn one text line high (vertically centred, larger than the 3-line layout), moving right to left over the face at 120 px/s in steps of one 6 px LED cell (20 steps/s). A scrolling text page lasts exactly **one full pass** (text width + face width) instead of 6 s, then the rotation goes on.

- Rotation: `infoboard.js` gets `pageDurations(date, custom, widths)` and `pageAt(t, date, custom, widths)` returning `{ index, local }` (seconds into the page). `pageIndex` stays as a wrapper for the fixed case. The text width is measured by the drawing code and passed in `custom.scrollW` after the first draw (before that: one 6 s page).
- Redraw: `boardKey` adds `step = floor(local * 20)` while a scrolling page shows, so it redraws 20 times per second only then, never otherwise.

### 4. What does not change
Colour handling (one LED colour per send, all content monochrome), the word filter, the 3 x 20 character limits, the Esc/backdrop/close behaviour, in-memory only, both boards show the same.

## Acceptance criteria
- A heart typed or picked into a line appears as a lit heart sprite on both boards, in the chosen colour, without relying on any OS emoji font.
- An emoji outside the 16 is removed on Send.
- Drawing in the editor or importing ASCII art and sending shows it as an LED dot picture on both boards, as its own rotation page.
- With "Laufschrift" the joined text runs right to left across both boards for one full pass, then the next page follows.
- Reset removes text, art and scroll. Plain texts without emoji, art and scroll behave exactly as before.
- All new strings in `de` and `en`. No console error. Canvas stays 480x320.

## Assumptions
- **A1** [high] Emojis are pre-drawn sprites on the LED grid. Rejected: `fillText` with the OS emoji font. `game.js:2567` draws the lines with the webfont "Barlow Condensed", which has no emoji glyphs, so the OS font would decide, and `infoboardart.js:3-4` shows the GPU browser already differs from other renderers.
- **A2** [high] Everything stays one LED colour per send. Rejected: coloured sprites. `LED_COLORS` and `pageColors` (`infoboard.js:129-139`) give one `fg` per page.
- **A3** [med] 16 emojis only, chosen for the village and the game (cars, trains, fish). Rejected: the whole Unicode set. A bigger set needs hundreds of sprites and still renders the rest as tofu.
- **A4** [med] The art page is a separate rotation page, not mixed into the text. Rejected: art inside a text line. The face is 3:2 and the three-line layout fills it (`game.js:2568-2572`).
- **A5** [med] Scroll joins the three lines and runs one pass per rotation slot. Rejected: a board that scrolls forever without rotating. The municipal pages (`PAGES`) must stay visible and a child reads a pass in under 30 s.
- **A6** [high] No persistence. Rejected: `localStorage`. The #2129 page is in memory (`game.js:2631` comment) and a reload clears the board on purpose.
- **A7** [med] Picker buttons instead of `:shortcodes:`. `maxlength=20` (`index.html:1464`) leaves no room for 7-character codes.

## Consequences
- A scrolling page makes the rotation longer (one pass is up to about 30 s), so the municipal pages come round less often while it is set.
- A scrolling page redraws the 480x320 canvas 20 times a second while it shows; texture upload cost only then.
- `__mm.infoBoards()` / `__mm.infoComputer()` report `art` and `scroll` so the browser tests can check them.
