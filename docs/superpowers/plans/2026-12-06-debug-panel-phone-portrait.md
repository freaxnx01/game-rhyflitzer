# Foldable debug panel on a phone in portrait (#449) Implementation Plan

**Goal:** On a phone in portrait the `?debug` panel starts as one header line; a tap opens it above the steering buttons; the open legend replaces the values. Desktop and landscape stay as they are.

**Architecture:** One new `<button id="debugfold">` in `#debug`, CSS in `@media (pointer:coarse) and (orientation:portrait)`, and a class `open` on `#debug` that a click handler in `game.js` toggles. No JS media query, no new file.

**Spec:** `docs/superpowers/specs/2026-12-06-debug-panel-phone-portrait-design.md`

**Constraints:** buildless; edit game code in `game.js`, markup and CSS in `index.html`. Run only the checks named here, in the foreground, never the full browser suite. Change no test lines other than the ones named. Commit and push before the Playwright run.

---

### Task 1: String (TDD, node)

**Files:** `strings.js`, `tests/debug.test.mjs`

- [ ] **Step 1: Failing test.** Append to `tests/debug.test.mjs`:

```js
test('dbgFoldBtn_bothLanguages_translated', () => {
  assert.equal(translate('en', 'dbgFoldBtn'), 'Show or hide the debug values');
  assert.equal(translate('de', 'dbgFoldBtn'), 'Debug-Werte ein- oder ausblenden');
});
```

- [ ] **Step 2:** `node --test tests/debug.test.mjs` fails on the new test.
- [ ] **Step 3:** In `strings.js` add after each `dbgLegendBtn` line (en about line 351, de about line 1308): `dbgFoldBtn: 'Show or hide the debug values',` and `dbgFoldBtn: 'Debug-Werte ein- oder ausblenden',`.
- [ ] **Step 4:** `node --test tests/debug.test.mjs` passes.
- [ ] **Step 5:** commit `feat(debug): string for the fold header (#449)`.

### Task 2: Browser tests first

**Files:** `tests/test_debug.py`, `tests/test_toast.py`

- [ ] **Step 1: New test** in `tests/test_debug.py`, after `test_tap_on_the_question_button_opens_the_legend`:

```python
PHONE = {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True}
FOLD_STATE = """() => { const r = id => { const b = document.getElementById(id).getBoundingClientRect();
    return b.width ? { x: b.left, y: b.top, width: b.width, height: b.height } : null; };
  const d = window.__mm.debug();
  return { vh: innerHeight, panel: r('debug'), text: r('debugtext'), legend: r('debuglegend'), open: d.open, legendOn: d.legend,
           steer: ['tStick', 'tG', 'tB', 'tH', 'tMenu'].map(r).filter(Boolean) }; }"""


def test_phone_portrait_panel_starts_folded_and_unfolds_on_tap(server):
    """#449: one header line at first; a tap shows the values above the steering buttons; the legend replaces the values."""
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug", **PHONE)
        page.tap("#startbtn")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        install_copy_spy(page)
        folded = page.evaluate(FOLD_STATE)
        page.tap("#debugfold"); unfolded = page.evaluate(FOLD_STATE)
        expanded = page.get_attribute("#debugfold", "aria-expanded")
        focused = page.evaluate("() => document.activeElement && document.activeElement.id")
        page.tap("#debughelp"); legend = page.evaluate(FOLD_STATE)
        page.tap("#debugfold"); refolded = page.evaluate(FOLD_STATE)
        copied = page.evaluate("() => window.__copied")
        br.close()
    assert folded["open"] is False and folded["text"] is None and folded["panel"]["height"] <= 60, folded
    assert len(folded["steer"]) >= 3, folded                                 # the steering buttons are there to be missed
    assert unfolded["open"] is True and expanded == "true" and unfolded["text"], unfolded
    assert focused != "debugfold"
    assert len(unfolded["steer"]) == len(folded["steer"]), unfolded
    for state in (folded, unfolded):
        assert state["panel"]["y"] >= 0 and state["panel"]["y"] + state["panel"]["height"] <= state["vh"], state
        for box in state["steer"]:
            assert not boxes_overlap(state["panel"], box), (state["panel"], box)
    assert legend["legendOn"] and legend["legend"] and legend["text"] is None and legend["steer"] == [], legend
    assert legend["panel"]["y"] + legend["panel"]["height"] <= legend["vh"], legend
    assert refolded["open"] is False and refolded["legendOn"] is False and refolded["text"] is None, refolded
    assert len(refolded["steer"]) == len(folded["steer"]), refolded          # folding closed the legend, the buttons are back
    assert copied is None                                                    # the header tap copies nothing
```

  `boxes_overlap` is defined further down in the file; that is fine at call time.

- [ ] **Step 2: Named edits to existing tests** (the panel now starts folded on a phone, so they open it first):
  - `test_tap_on_the_question_button_opens_the_legend`: add `page.tap("#debugfold")` on the line before `box = page.locator("#debughelp").bounding_box()`.
  - `test_panel_with_the_legend_open_stays_on_screen`: add before `page.click("#debughelp")`:
    `if name == "phone": page.click("#debugfold")`
  - Replace the two comment lines above `VIEWPORT` with:
    `# boxes and the viewport are compared in CSS (layout) pixels throughout; since the viewport meta (#354) a phone lays out at its device width`
  - `test_question_button_toggles_the_legend_without_copying` (desktop): after `hidden_at_start = ...` add `no_fold = not page.is_visible("#debugfold")`, and after the first assert add `assert no_fold   # #449: the fold header is for a phone in portrait only`.
  - `tests/test_toast.py`, `test_debug_panel_clears_the_hud_on_a_phone`: before the `debughelp` click line add
    `page.evaluate("() => document.getElementById('debugfold').click()")`
- [ ] **Step 3:** commit `test(debug): foldable panel on a phone in portrait (#449)`. Do not run Playwright yet (`#debugfold` does not exist; the run would only time out).

### Task 3: Markup, CSS, handler

**Files:** `index.html` (line 692 markup, CSS after line 119), `game.js` (after line 8561, and the `__mm.debug` hook near line 8676)

- [ ] **Step 1: Markup.** In `index.html` insert directly after `<div id="debug" hidden title="Click to copy">`, before `<div id="debugtext">`:

```html
<button id="debugfold" type="button" aria-expanded="false" aria-controls="debugtext" aria-label="Show or hide the debug values" data-i18n-aria="dbgFoldBtn">Debug</button>
```

- [ ] **Step 2: CSS.** In `index.html` add after the Navi rule (the line starting `@media (max-width:900px){body:has(#navi:not([hidden])) #debug{`):

```css
/* #449: a phone in portrait has no room for the whole panel: it starts folded to a header line, a tap opens it above the steering
   buttons (#tMenu starts 180 px from the bottom), and the open legend takes the place of the values (#touch is hidden then) */
#debugfold{display:none;flex:none;min-height:36px;padding:0;font:inherit;color:#b6ff7a;background:none;border:0;text-align:left;cursor:pointer}#debugfold::after{content:' ▸'}#debug.open #debugfold::after{content:' ▾'}
@media (pointer:coarse) and (orientation:portrait){
  #debugfold{display:block}
  #debug:not(.open){padding-right:10px}#debug:not(.open)>:not(#debugfold){display:none}
  #debug.open{max-height:max(120px,calc(100vh - 612px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px)))}
  #debug.open:has(#debuglegend:not([hidden])){max-height:calc(100vh - 428px - env(safe-area-inset-top,0px))}
  #debug.open:has(#debuglegend:not([hidden]))>:not(#debugfold,#debughelp,#debuglegend){display:none}
}
```

- [ ] **Step 3: Handler.** In `game.js` add after `$('debughelp').addEventListener('click', toggleDebugLegend);`:

```js
// #449: the header line folds the panel on a phone in portrait (CSS shows #debugfold only there). Folding closes the legend,
// which keeps #touch hidden while it is open; no copy of the panel, no focus left for Enter (horn)
function closeDebugLegend() { $('debuglegend').hidden = true; $('debughelp').setAttribute('aria-expanded', 'false'); }
function toggleDebugFold(e) { e.stopPropagation(); const open = $('debug').classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(open)); if (!open) closeDebugLegend(); e.currentTarget.blur(); }
$('debugfold').addEventListener('click', toggleDebugFold);
```

- [ ] **Step 4: Hook.** In the `window.__mm.debug = () => ({ ... })` object add after `legend: !$('debuglegend').hidden`: `, open: $('debug').classList.contains('open')`.
- [ ] **Step 5: Changelog.** Under `## [Unreleased]` → `### Changed` (create it if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `` - `<timestamp>` On a phone held upright the **debug panel** (`?debug`) starts **folded** to one line; a tap opens it, and the **?** shows the legend in place of the values. ``
- [ ] **Step 6:** `node --test tests/debug.test.mjs` passes. Commit `fix(debug): foldable debug panel on a phone in portrait (#449)` and **push the branch**.
- [ ] **Step 7: Verify** (foreground, generous timeout, each page load takes minutes headless):

```bash
python -m pytest tests/test_debug.py -k "starts_folded or tap_on_the_question or question_button_toggles or legend_open_stays_on_screen" -q
python -m pytest tests/test_toast.py -k "debug_panel_clears_the_hud" -q
```

  All selected tests pass (`legend_open_stays_on_screen` skips without `data/world_hochrhein.json`). If the unfolded panel overlaps a steering button, read the boxes in the assert message and fix the cap in the CSS, never the test. After 3 failed attempts stop and report the boxes.
