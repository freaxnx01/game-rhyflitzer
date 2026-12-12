# Debug Panel Below the Key Toast in a Narrow Window — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In a narrow desktop window (≤ 600 px) the `?debug` panel stops below the key toast and scrolls, instead of growing up into it (#1773).

**Architecture:** One CSS rule in `index.html` caps `#debug`'s `max-height` so its top stays at or below 316 px from the top of the window, and sets `overflow-y:auto`. It goes right after the existing `@media (max-width:900px){#debug{max-height:…}}` rule (`index.html:130`), so the later `pointer:coarse` phone rules still win on phones.

**Tech Stack:** Buildless vanilla HTML/CSS/JS, pytest + Playwright (swiftshader) tests.

**Spec:** `docs/superpowers/specs/2026-12-12-debug-panel-narrow-window-toast-design.md`

## Global Constraints

- No build step, no new dependency, no `package.json` change.
- Only a narrow window (`max-width:600px`) changes. Rules for phones (`pointer:coarse`), `max-width:900px` and `min-width:901px` stay byte-identical.
- The panel must stay fully reachable: it scrolls, it is never cut off without a scrollbar.
- Playwright tests run in the foreground (`tests/test_toast.py` docstring: slow).
- CHANGELOG entry under `[Unreleased]` → `### Fixed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- A very long GPU name (the Windows pool): the panel must scroll, not overlap. Pinned by the new test in Task 1 (an artificially tall `#debugtext`).
- A short narrow window (height < ~600 px): `max(120px, …)` keeps a usable panel. It may then touch the toast, which is accepted (spec: floor as in `index.html:146`).
- A phone in portrait (`pointer:coarse`): unchanged. Pinned by the existing `test_debug_panel_clears_the_hud_on_a_phone` and `test_key_toast_is_centred_below_the_checkpoint_block[touch-phone]`, run in Task 1 Step 4.
- A desktop at 1280 × 720: unchanged. Pinned by `test_key_toast_is_centred_below_the_checkpoint_block[desktop]`.
- The Navi open in a narrow window: the higher-specificity `body:has(#navi:not([hidden])) #debug` rule (`index.html:139`) keeps its own, smaller `max-height`. No new test is needed.

---

### Task 1: Cap the debug panel below the toast in a narrow window

**Files:** `tests/test_toast.py`, `index.html`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `start_hand`, `VIEWS`, `RECTS_JS` and `overlaps` from `tests/test_toast.py` (already there).
- Produces: nothing used by later tasks.

- [ ] **Step 1: Write the failing test** (append to `tests/test_toast.py`, after `test_key_toast_is_centred_below_the_checkpoint_block`)

```python
def test_tall_debug_panel_scrolls_below_the_toast_in_a_narrow_window(server):
    """#1773: the panel is anchored at the bottom and grows up; with many wrapped lines (a long GPU name on Windows)
    it must stop below the key toast and scroll instead of covering it."""
    with sync_playwright() as p:
        b, page = start_hand(p, server, "?debug", **VIEWS["narrow-window"])
        page.add_style_tag(content="#debugtext{min-height:600px}")           # stands in for lines that wrap more
        page.keyboard.press("KeyG")
        page.wait_for_function("() => document.querySelector('#toast').classList.contains('show')", timeout=120000)
        page.wait_for_timeout(300)
        r = page.evaluate(RECTS_JS)
        scroll = page.evaluate("() => { const d = document.getElementById('debug'); return [d.scrollHeight, d.clientHeight]; }")
        b.close()
    assert r["debug"], r
    assert not overlaps(r["toast"], r["debug"]), r
    assert r["debug"][1] >= r["toast"][3], r                             # top of the panel below the toast
    assert r["debug"][3] <= r["vh"], r
    assert scroll[0] > scroll[1], scroll                                  # it scrolls: every line stays reachable
```

- [ ] **Step 2: Run the new test and the reported one to verify they fail**

Run: `pytest "tests/test_toast.py::test_tall_debug_panel_scrolls_below_the_toast_in_a_narrow_window" "tests/test_toast.py::test_key_toast_is_centred_below_the_checkpoint_block[narrow-window]" -v`
Expected: both FAIL on the `overlaps` assertion. Baseline before the fix: debug top ≈ 286 px, toast bottom ≈ 305 px.

- [ ] **Step 3: Add the rule to `index.html`** directly after line 130 (`@media (max-width:900px){#debug{max-height:calc(100vh - 166px - …)}}`). Do not move it below the `pointer:coarse` rules:

```css
/* #1773: a narrow desktop window keeps #tc at the top, so the key toast ends near 305 px; the panel (anchored 162 px up) stops 316 px from the top and scrolls */
@media (max-width:600px){#debug{max-height:max(120px,calc(100vh - 478px - env(safe-area-inset-bottom,0px)));overflow-y:auto}}
```

- [ ] **Step 4: Run the toast and debug test files to verify they pass**

Run: `pytest tests/test_toast.py tests/test_debug.py -v`
Expected: all PASS, including `[desktop]`, `[narrow-window]`, `[touch-phone]` and `test_debug_panel_clears_the_hud_on_a_phone`.

- [ ] **Step 5: Add the CHANGELOG entry** under `## [Unreleased]` → `### Fixed` (create the subsection if missing), newest first, e.g.:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` In a **narrow window** the **debug panel** (`?debug`) no longer covers the **key toast**: it stops below it and scrolls.
```

- [ ] **Step 6: Commit**

```bash
git add tests/test_toast.py index.html CHANGELOG.md
git commit -m "fix(debug): keep the debug panel below the key toast in a narrow window (#1773)"
```
