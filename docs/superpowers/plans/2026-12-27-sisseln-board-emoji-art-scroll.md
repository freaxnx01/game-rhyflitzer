# Sisseln info boards: emojis, pixel art and scrolling text (#2753) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The SisselnOS "Infotafel" app puts emojis, pixel art and a scrolling line onto both Sisseln info boards.

**Architecture:** Pure modules hold the data and the layout (`infoboardemoji.js` sprites, `infoboard.js` page model and timing, `infoboardled.js` drawing against a 2D context). `game.js` only wires them to the canvas and the app. Emojis are pre-drawn 9x9 sprites, never `fillText`.

**Tech Stack:** Vanilla ES modules, `node --test`, pytest + Playwright (written, not run here).

**Spec:** `docs/superpowers/specs/2026-12-27-sisseln-board-emoji-art-scroll-design.md`

## Global Constraints

- No new packages, buildless. `const`/`let` only. Pure modules import neither three.js nor the DOM.
- The LED canvas stays `BOARD.tex` 480x320 (area under 512x512).
- Custom model: `{ lines, color, art, scroll, scrollW }`; `art` is 16 strings of 24 characters (`#` lit, `.` dark) or `null`.
- Plain sends (no emoji, art, scroll) must behave exactly as before.
- Player text in `de` and `en` (`strings.js`, both blocks).
- No Playwright run: write the page test, do not run it. Unit tests with `node --test tests/<file>.mjs`.

## Review Focus

- A send with emoji only outside the 16 becomes an empty line and an all-empty send still resets (Task 3).
- `pageAt` stays in step with `pagesFor` when text, art and scroll come and go (Task 2).
- A scrolling page redraws 20 times a second only while it shows (Task 2, Task 4).

---

### Task 1: Pixel emoji set

**Files:** `infoboardemoji.js`, `tests/infoboardemoji.test.mjs`

**Interfaces:** `EMOJI` (array of 16 `{ id, chars: [native emoji], rows: 9 strings of 9 characters, # lit . dark }`), `parseLine(text) -> [{ text } | { emoji: id }]`, `spriteFor(id) -> rows`.

- [ ] **Step 1: Write the failing test.** `parseLine_HeartInText_SplitsIntoThreeSegments` (`'Hi ❤️ du'` gives `{text:'Hi '}`, `{emoji:'heart'}`, `{text:' du'}`, with and without U+FE0F), `parseLine_UnknownEmoji_Dropped` (`'a🦖b'` gives text `a` and `b`, no emoji segment), `EMOJI_AllSprites_NineByNineAndLit` (16 entries, unique ids and chars, every sprite 9 rows x 9 columns, at least 8 lit cells), `parseLine_PlainText_OneSegment`.
- [ ] **Step 2: Run, see it fail.**
- [ ] **Step 3: Implement.** Draw the 16 sprites by hand (heart, smile, wink, star, sun, flower, tree, car, train, fish, ball, thumbs-up, rocket, cat, snowflake, music note). Match on code points (`Array.from`), skip U+FE0F, drop any other character above U+2190 that is not in the set (symbols and pictographs), keep all else.
- [ ] **Step 4: Run, pass. Commit** `feat(world): pixel emoji set for the Sisseln boards (#2753)`.

### Task 2: Page model, scroll timing, art page

**Files:** `infoboard.js`, `tests/infoboard.test.mjs`

**Interfaces:** `SCROLL = { cell: 6, stepsPerSecond: 20, gap: '  +++  ' }`, `scrollPassSeconds(textWidth, faceWidth)`, `pageDurations(date, custom)`, `pageAt(t, date, custom) -> { index, local }`, `pagesFor(date, custom)` (text page when `custom.lines.length`, art page `{ kind: 'art' }` when `custom.art`), `boardKey` (adds the scroll step and `art` hash), `pageLines` (joined scroll line when `custom.scroll`), `pageIndex` kept as a wrapper over `pageAt` for old callers.

- [ ] **Step 1: Write the failing tests.** `pagesFor_CustomTextAndArt_TwoLeadingPages`, `pagesFor_ArtOnly_OneLeadingArtPage`, `pagesFor_PlainCustom_UnchangedFromBefore`, `pageDurations_ScrollingPage_OnePassLong` (`custom.scrollW = 1000`, face 480: `(1000 + 480) / 120` s), `pageAt_AfterScrollPass_NextPage`, `boardKey_ScrollingPage_ChangesEveryStepOnly` (same key inside one 1/20 s step, new key after it), `boardKey_NonScrollingPage_StaticBetweenFrames`, `pageLines_Scroll_JoinsLinesWithGap`.
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement.** Before `custom.scrollW` is known a scrolling text page lasts `BOARD.page`. Keep the existing exports and their tests green.
- [ ] **Step 4: Run the whole `tests/infoboard.test.mjs`, pass. Commit** `feat(world): custom art page and scroll timing for the info boards (#2753)`.

### Task 3: Drawing: emoji lines, art, scroll

**Files:** `infoboardled.js`, `tests/infoboardled.test.mjs`, `wordfilter.js`, `tests/wordfilter.test.mjs`

**Interfaces:** `layoutLine(segments, measure, capHeight, gap) -> { items: [{ kind, x, w, ... }], width }`, `drawLedLines(g, w, h, lines, colors)` (the current `drawInfoPage`, now emoji-aware), `drawLedArt(g, w, h, art, colors)` (24x16 round dots), `drawLedScroll(g, w, h, line, colors, offsetPx) -> textWidth`, `artFromAscii(text)` (clips to 24x16, any non-space is lit), `artIsEmpty(art)`. `cleanLines` caps by code point and keeps an emoji-only line.

- [ ] **Step 1: Write the failing tests** with a recording fake 2D context: `layoutLine_TextAndEmoji_SpriteWidthFromCapHeight`, `drawLedLines_EmojiOnlyLine_DrawsDotsNoFillText`, `drawLedArt_LitCells_OneDotEach` (count of lit `#` equals the dots drawn), `drawLedScroll_Offset_ShiftsTextLeft`, `artFromAscii_WideAndTallInput_ClippedTo24x16`, `artFromAscii_SpacesAreDark`, `cleanLines_EmojiAtCap_NotSplitInHalf` (in `wordfilter.test.mjs`).
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement.** Dot look and the 4 px dim-dot grid as in `game.js` `drawInfoPage`; art dots radius 7 px on 20 px cells; scroll line drawn at 0.5 of face height. Sprite dots are fillRects scaled from the cap height.
- [ ] **Step 4: Run, pass. Commit** `feat(world): LED drawing for emojis, art and scroll (#2753)`.

### Task 4: Wire the boards to the new drawing

**Files:** `game.js`

**Interfaces:** `drawPage` branches on `kind` `advent` | `art` | `custom` (scroll or lines); the offset is `floor(local * SCROLL.stepsPerSecond) * SCROLL.cell`; after the first scroll draw `INFOBOARDS.custom.scrollW` is set from `drawLedScroll`'s return; `stepInfoBoards` uses `pageAt`; `drawInfoPage` is removed in favour of `drawLedLines`; `__mm.infoBoards` reports `art` and `scroll`.

- [ ] **Step 1: Edit the import at `game.js:119` and `drawPage`/`stepInfoBoards` (about 2633-2660).** Keep the Advent branch and the `gg-langchange` redraw.
- [ ] **Step 2: `node --check game.js` and `node --test tests/infoboard*.test.mjs` pass.**
- [ ] **Step 3: Commit** `feat(world): the Sisseln boards draw emoji, art and scroll pages (#2753)`.

### Task 5: The app UI

**Files:** `index.html`, `game.js`

**Interfaces:** in `#icpane`: `#icemojis` (16 buttons, insert the native emoji at the cursor of the last focused line input), `#icscroll` checkbox, `#icart` canvas 240x160 (click and drag paint, the first cell decides set or clear), `#icart-clear`, `#icart-invert`, `#icascii` textarea with `#icascii-apply`. `INFOPC.art` holds the grid. `infoPcSend` builds `{ lines, color, art, scroll }`, drops art that `artIsEmpty`, and resets when everything is empty. `infoPcOpenApp` loads the current art, text and scroll. The dialog may grow to 620x560 and scrolls inside `.pc-desktop`.

- [ ] **Step 1: Markup and CSS in `index.html`** next to the #2129 block (about 667-691, 1457-1482).
- [ ] **Step 2: Wire in `game.js` (about 10967-11059)**: keep `infoPcKey` swallowing game keys; the ASCII textarea and canvas pointer events must not reach the game.
- [ ] **Step 3: `node --check game.js`. Commit** `feat(world): emoji picker, pixel editor and scroll switch in the Infotafel app (#2753)`.

### Task 6: Strings and changelog

**Files:** `strings.js`, `CHANGELOG.md`

**Interfaces:** keys `icEmojis`, `icScroll`, `icArt`, `icArtClear`, `icArtInvert`, `icAscii`, `icAsciiApply`, and one `icEmoji_<id>` title per sprite, in both language blocks next to `icSend` (`strings.js:416` and `:1699`). `CHANGELOG.md` `[Unreleased]`: one German entry with an indented `- en:` line, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, bold 1 to 3 keywords.

- [ ] **Step 1: Add the keys, use them in `renderInfoPc`.**
- [ ] **Step 2: Run the strings parity test (`node --test tests/strings*.test.mjs` if present) and `node --test tests/infoboard*.test.mjs`.**
- [ ] **Step 3: Commit** `feat(world): strings and changelog for the info board emojis, art and scroll (#2753)`.

### Task 7: Browser test (written, not run)

**Files:** `tests/test_info_computer.py`

**Interfaces:** one new test `test_info_computer_emoji_art_scroll` in the existing file's style (`needs_world`, `open_game`): pick the heart, fill `#icline0`, paint two cells on `#icart`, tick `#icscroll`, send, then assert `__mm.infoComputer()` / `__mm.infoBoards(0)` report the line, `art` with two lit cells and `scroll` true, `pages` is `before + 2`, no `page.errors`; reset returns `pages` to `before`.

- [ ] **Step 1: Write the test. Do not run it** (page tests run on the GPU browser, see PR checks).
- [ ] **Step 2: Commit** `test(world): browser test for emoji, art and scroll on the Sisseln boards (#2753)`.
