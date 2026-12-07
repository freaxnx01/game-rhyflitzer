# Keyboard Hint for Phone and Tablet Visitors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On touch-only devices the start screen says "Best played on a computer with a keyboard", offers a "Share link" button and a × to dismiss it for good; the game stays startable.

**Architecture:** A pure decision module `keyboardhint.js` (node-testable, like `iosinstall.js`), a `#kbhint` row in the start overlay's `.foot` (like `#ioshint`), and a wiring block in `game.js` right before the iOS hint block (`game.js:6640`).

**Tech Stack:** Vanilla ES modules, `node --test`, Playwright (Python) for the browser check.

**Spec:** `docs/superpowers/specs/2026-12-07-keyboard-hint-design.md`

## Global Constraints

- Buildless: no package, no framework. Game code goes in `game.js`, markup/CSS in `index.html` (AGENT-NOTES "Game code lives in game.js").
- Touch-only = `matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches`. No screen-width test.
- localStorage key `mm.kbHintDismissed`, value `'1'`, every access in try/catch.
- Only a trusted (`e.isTrusted`) `keydown` hides the hint (session only); the ☰ menu's synthetic events (`pressKey`, `game.js:4494`) must not.
- Share URL = `location.origin + location.pathname`.
- Strings exactly as in the spec table (`kbHint`, `kbHintShare`, `kbHintCopied`, `kbHintClose`, en + de). German uses capital `Du`.
- Playwright runs in the foreground; commit and push before running it.

## Review Focus

- **A touchscreen laptop with a trackpad** (`coarse` false or `anyFine` true) → no hint. Pinned in Task 1's truth table.
- **The ☰ menu on a phone sends synthetic keys** → hint stays. Pinned in Task 2 (synthetic `dispatchEvent` keeps it visible).
- **localStorage throws** (private mode) → hint still shows and × still hides it for the session. Covered by try/catch in Task 2; reviewer checks.
- **iPhone shows both the keyboard hint and the iOS hint** → both rows fit in `.foot`, no start button moves. Task 2 asserts the `#cruisebtn` box is unchanged with the hint shown vs hidden.
- **User cancels the share sheet** (`AbortError`) → no error, no text change. Reviewer checks; no `pageerror` in Task 2.

---

### Task 1: Pure decision and strings

**Files:**
- Create: `keyboardhint.js`
- Modify: `strings.js` (en block next to `iosHint` at `strings.js:569`, de block next to `strings.js:1531`)
- Test: `tests/keyboardhint.test.mjs`

**Interfaces:**
- Produces: `export const KB_HINT_KEY = 'mm.kbHintDismissed'`; `export function isTouchOnly({ coarse, anyFine }): boolean`; `export function shouldShowKeyboardHint({ coarse, anyFine, dismissed, keyboardSeen }): boolean`; string keys `kbHint`, `kbHintShare`, `kbHintCopied`, `kbHintClose`.

- [ ] **Step 1: Write the failing test**

```js
// #547: when the start screen says "best played with a keyboard". Pure, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTouchOnly, shouldShowKeyboardHint, KB_HINT_KEY } from '../keyboardhint.js';
import { STRINGS } from '../strings.js';

const phone = { coarse: true, anyFine: false, dismissed: false, keyboardSeen: false };

test('isTouchOnly: coarse without any fine pointer', () => {
  assert.equal(isTouchOnly({ coarse: true, anyFine: false }), true);
  assert.equal(isTouchOnly({ coarse: true, anyFine: true }), false);    // touchscreen laptop / tablet with trackpad
  assert.equal(isTouchOnly({ coarse: false, anyFine: true }), false);   // desktop
  assert.equal(isTouchOnly({}), false);
});

test('shouldShowKeyboardHint: phone until dismissed or a real key is pressed', () => {
  assert.equal(shouldShowKeyboardHint(phone), true);
  assert.equal(shouldShowKeyboardHint({ ...phone, dismissed: true }), false);
  assert.equal(shouldShowKeyboardHint({ ...phone, keyboardSeen: true }), false);
  assert.equal(shouldShowKeyboardHint({ ...phone, anyFine: true }), false);
  assert.equal(shouldShowKeyboardHint({ ...phone, coarse: false }), false);
});

test('KB_HINT_KEY is the dismissal key', () => {
  assert.equal(KB_HINT_KEY, 'mm.kbHintDismissed');
});

test('strings: the hint texts exist in en and de', () => {
  assert.equal(STRINGS.en.kbHint, 'Best played on a computer with a keyboard. You can still play here.');
  assert.equal(STRINGS.de.kbHint, 'Am besten am Computer mit Tastatur spielen. Du kannst trotzdem hier spielen.');
  assert.equal(STRINGS.en.kbHintShare, 'Share link'); assert.equal(STRINGS.de.kbHintShare, 'Link teilen');
  assert.equal(STRINGS.en.kbHintCopied, 'Link copied'); assert.equal(STRINGS.de.kbHintCopied, 'Link kopiert');
  assert.equal(STRINGS.en.kbHintClose, 'Dismiss'); assert.equal(STRINGS.de.kbHintClose, 'Schliessen');
});
```

(Check how `tests/iosinstall.test.mjs` imports `STRINGS` and match it.)

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/keyboardhint.test.mjs`
Expected: FAIL, cannot find module `../keyboardhint.js`.

- [ ] **Step 3: Implement `keyboardhint.js`** with the three exports above (header comment `// keyboardhint.js (#547): ... No DOM, so node --test imports it.`), and add the four keys to the en and de blocks of `strings.js` with a `// #547` comment on the en `kbHint` line.

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/keyboardhint.test.mjs tests/iosinstall.test.mjs`
Expected: PASS. Then `node --test tests/` — all pass (a strings-parity test, if any, must still pass).

- [ ] **Step 5: Commit**

```bash
git add keyboardhint.js strings.js tests/keyboardhint.test.mjs
git commit -m "feat(ui): decide when to show the keyboard hint (#547)"
```

### Task 2: Start-screen row, share button, wiring

**Files:**
- Modify: `index.html` — CSS next to `#ioshint` (`index.html:232-234`), markup in `.foot` before `#ioshint` (`index.html:757`)
- Modify: `game.js` — import next to `iosinstall.js` (`game.js:81`), block before the iOS hint block (`game.js:6640`)
- Modify: `CHANGELOG.md` — entry under `[Unreleased]` → `### Added`
- Test: `tests/test_keyboard_hint.py`

**Interfaces:**
- Consumes: `KB_HINT_KEY`, `shouldShowKeyboardHint` from Task 1; `tr(key)`; `$(id)`.
- Produces: DOM ids `kbhint`, `kbhintshare`, `kbhintx`; debug hook `window.__mm.kbHint = () => ({ shown: !$('kbhint').hidden })`.

- [ ] **Step 1: Write the failing Playwright test** `tests/test_keyboard_hint.py`, modelled on `tests/test_iosinstall.py` (reuse `ARGS, READY, T` from `test_start_screen`). Contexts use `has_touch` without `is_mobile` (see `tests/test_touch_controls.py:34`). A helper `pin_pointer(ctx, coarse, any_fine)` adds an init script wrapping `window.matchMedia` so `'(pointer: coarse)'` and `'(any-pointer: fine)'` return the given booleans (other queries pass through) — this keeps the test independent of Chromium's emulation of `any-pointer`.

Tests:
- `test_keyboard_hint_shows_on_phone_and_stays_dismissed`: phone (390×844, `coarse=True, any_fine=False`) → `#kbhint` visible and contains "keyboard"; `#cruisebtn` bounding box equal to the one measured after `#kbhint` is hidden via × (the row never moves the buttons); click `#kbhintx` → hidden; reload → still hidden; `localStorage.removeItem('mm.kbHintDismissed')` + reload → visible again; `errors == []`.
- `test_synthetic_key_keeps_it_real_key_hides_it`: phone; `page.evaluate("() => dispatchEvent(new KeyboardEvent('keydown', {code: 'KeyM'}))")` → still visible; `page.keyboard.press('Shift')` → hidden; reload → visible again (session only).
- `test_share_copies_link_without_share_api`: phone; init script deletes `navigator.share` and stubs `navigator.clipboard.writeText` to record its argument in `window.__copied`; click `#kbhintshare` → `window.__copied` ends with `/index.html` (origin + pathname, no query) and the button text is "Link copied".
- `test_keyboard_hint_hidden_on_desktop`: 1280×720, `coarse=False, any_fine=True` → not visible; `errors == []`.

- [ ] **Step 2: Run to verify it fails**

Run (foreground): `python3 -m pytest tests/test_keyboard_hint.py -x -q`
Expected: FAIL, `#kbhint` not found.

- [ ] **Step 3: Add markup and CSS** in `index.html`:

```html
<p id="kbhint" hidden><span data-i18n="kbHint">Best played on a computer with a keyboard. You can still play here.</span><button id="kbhintshare" class="btn small" type="button" data-i18n="kbHintShare" style="text-transform:none">Share link</button><button id="kbhintx" type="button" data-i18n-aria="kbHintClose" aria-label="Dismiss">×</button></p>
```

CSS: `#kbhint` copies `#ioshint`'s rule (`flex-basis:100%`, flex row, `gap:8px`, `font-size:14px`, `color:var(--sun)`), `#kbhint[hidden]{display:none}`, `#kbhintx` copies `#ioshintx` (44 px target). Comment `/* #547 */`.

- [ ] **Step 4: Wire it in `game.js`** — one block before the iOS hint block, comment `// #547: touch-only visitors: best played with a keyboard. Decided at boot; a real key press hides it for the session, × for good.`
  - `dismissed` read from `KB_HINT_KEY` (try/catch); `coarse`/`anyFine` from `matchMedia`; `hint.hidden = !shouldShowKeyboardHint({ coarse, anyFine, dismissed, keyboardSeen: false })`.
  - `kbhintx.onclick`: hide + `localStorage.setItem(KB_HINT_KEY, '1')` (try/catch).
  - `addEventListener('keydown', e => { if (e.isTrusted) hint.hidden = true; })`.
  - `kbhintshare.onclick` → `shareGameLink(btn)`: url = `location.origin + location.pathname`; if `navigator.share` → `navigator.share({ title: 'Rhyflitzer', url })`, catch and ignore `AbortError`; else `navigator.clipboard.writeText(url)` then button text `tr('kbHintCopied')` for 2000 ms, then back to `tr('kbHintShare')`; if that rejects or clipboard is missing, set the button text to `url`.
  - `window.__mm.kbHint = () => ({ shown: !$('kbhint').hidden })`.

- [ ] **Step 5: Run the node suite and commit + push before the browser check**

Run: `node --test tests/` → PASS.

```bash
git add index.html game.js tests/test_keyboard_hint.py
git commit -m "feat(ui): tell phone and tablet visitors the game is best played with a keyboard (#547)"
git push -u origin HEAD
```

- [ ] **Step 6: Run the browser test (foreground, generous timeout)**

Run: `python3 -m pytest tests/test_keyboard_hint.py tests/test_iosinstall.py tests/test_start_screen.py -q`
Expected: PASS.

- [ ] **Step 7: CHANGELOG entry and commit**

Under `[Unreleased]` → `### Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` On a **phone or tablet** the start screen now says the game is **best played on a computer with a keyboard**, with a **Share link** button to send it on or keep it for later. You can still start right away; × hides the note.
```

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): keyboard hint for phone visitors (#547)"
git push
```
