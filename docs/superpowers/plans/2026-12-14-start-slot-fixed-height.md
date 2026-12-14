# Start slot fixed height Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The start screen's text slot keeps one height while the pointer moves over the buttons, in DE and EN, on desktop and phone (#2070).

**Architecture:** `reserveSlotHeight()` in `game.js` measures every button text in an off-screen probe and sets `#ovtext` `min-height` to the largest.

**Tech Stack:** Vanilla JS in `game.js`, Playwright (pytest) in `tests/test_start_screen.py`.

**Spec:** `docs/superpowers/specs/2026-12-14-start-slot-fixed-height-design.md`

## Global Constraints

- No framework, no new file, no change to `strings.js` or `index.html` markup.
- Test hover with `dispatchEvent(new MouseEvent('mouseenter'))` on each button; run only `tests/test_start_screen.py -k slot` (targeted, foreground, GPU browser via `PW_CDP_ENDPOINT`).
- Heavy runs under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`.
- CHANGELOG entry under `[Unreleased]`, German with an indented `- en:` line, `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.

## Review Focus

- The probe must be removed on every path and must not trigger a ResizeObserver loop (`scrollMenuToEnd` observes `.start`).

---

### Task 1: Failing slot test

**Files:** `tests/test_start_screen.py`

- [ ] **Step 1: Write the failing test** `test_hover_text_slot_keeps_its_height`, parametrised over (`en-US`, `de-CH`) x (1280x720, 390x844); use the file's `boot` helper (add a `locale` argument, default `en-US`). For every visible id in `BAR` dispatch `mouseenter`, record `#ovtext` height (`getBoundingClientRect().height`) and the `.bar` top edge relative to the overlay content; assert all heights equal (tolerance 0.5 px) and all bar tops equal (tolerance 1 px).
- [ ] **Step 2: Run it, expect FAIL** (heights 51.3 to 102.6 px). Do not edit the test to pass.
- [ ] **Step 3: Commit** `test(ui): start slot keeps its height on hover (#2070)`.

### Task 2: Reserve the height

**Files:** `game.js`, `CHANGELOG.md`

- [ ] **Step 1:** Add next to `showModeText` (`game.js:7176`):

```js
// #2070: the slot keeps the height of its tallest text, so hovering the buttons moves nothing
function reserveSlotHeight() {
  const text = $('ovtext'), slot = text.parentElement;
  if ($('overlay').hidden || !slot.clientWidth) return;
  const probe = text.cloneNode(false);
  probe.removeAttribute('id'); probe.removeAttribute('aria-live');
  probe.style.cssText = `position:absolute;visibility:hidden;min-height:0;width:${text.clientWidth}px`;
  slot.appendChild(probe);
  try {
    const texts = Object.keys(MODE_BTN).filter(id => !$(id).hidden).map(id => modeText(MODE_BTN[id])).concat(tr('deliveryIntro'));
    let tallest = 0;
    for (const t of texts) { probe.textContent = t; tallest = Math.max(tallest, probe.getBoundingClientRect().height); }
    text.style.minHeight = `${Math.ceil(tallest)}px`;
  } finally { probe.remove(); }
}
```

- [ ] **Step 2:** Call `reserveSlotHeight()` at the end of `renderStartScreen()` (`game.js:7199`) and add `addEventListener('resize', reserveSlotHeight);` beside the `scrollMenuToEnd` resize listener (`game.js:7213`). Call it once more where the loading box hides (in `endLoading()`, `game.js:232`) so the first measurement is not taken while the slot has no width.
- [ ] **Step 3:** Run `tests/test_start_screen.py -k slot` in the foreground, expect PASS in all four cases; then `node --test tests/startscreen.test.mjs`.
- [ ] **Step 4:** Add the CHANGELOG entry: `- `2026-12-14 14:51` Der Text auf dem Startbildschirm springt beim Überfahren der Buttons nicht mehr: das Feld hat eine **feste Höhe**.` followed by `  - en: The start screen no longer jumps when you hover the buttons: the text box has a **fixed height**.`
- [ ] **Step 5: Commit** `fix(ui): start screen text slot keeps a fixed height (#2070)`.
