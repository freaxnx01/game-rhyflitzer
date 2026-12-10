# Underpass tests: press Start without Playwright's click wait — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_underpass.py` and `tests/test_road_underpass.py` get past the start overlay reliably at their 480×270 viewport, so they only fail on their own assertions (#1259).

**Architecture:** A shared `press_start(page)` helper in `tests/conftest.py` waits for `#startbtn` to be enabled, clicks it through the DOM (no frame-bound stability wait), and waits with timer polling until `#overlay` is hidden. Both files' `run()` call it instead of `page.click("#startbtn", timeout=180000)`.

**Tech Stack:** Python, pytest, Playwright (sync API), Chromium/SwiftShader.

**Spec:** `docs/superpowers/specs/2026-12-11-underpass-start-click-design.md`

## Global Constraints

- The 480×270 viewport in both files stays.
- No assertion, constant or geometry value in `test_underpass.py` / `test_road_underpass.py` changes.
- Waits use `polling=250` (timer polling; rAF stalls below 1 fps), default timeout 240000 ms.
- No new packages. Other test files that still use `page.click("#startbtn")` are out of scope.

## Review Focus

- A disabled `#startbtn` (#840: disabled while the default car loads) must not be clicked — DOM `.click()` on a disabled button silently does nothing, so the helper must wait for enabled first. Covered by `test_press_start_waits_until_enabled`.
- A click that does not start the run must fail loudly at the helper, not later inside an assertion — the overlay-hidden wait does that. Covered by `test_press_start_fails_when_overlay_stays`.

---

### Task 1: `press_start` helper in conftest

**Files:** `tests/conftest.py`, `tests/test_press_start.py`

**Interfaces:**
- Produces: `press_start(page, timeout: int = 240000) -> None` in `tests/conftest.py`, importable as `from conftest import press_start`.

- [ ] **Step 1: Write the failing tests** in `tests/test_press_start.py` (no server, no world — a tiny page via `page.set_content`, launched with the same SwiftShader `ARGS` list the underpass files use):

```python
"""#1259: press_start clicks #startbtn through the DOM once it is enabled and waits for the overlay to go."""
import pytest
from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

from conftest import press_start

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
PAGE = """<div id="overlay"><button id="startbtn" disabled>Start</button></div>
<script>
  window.clicks = 0;
  document.getElementById('startbtn').onclick = () => { window.clicks++; %s };
  setTimeout(() => { document.getElementById('startbtn').disabled = false; }, 800);
</script>"""
HIDE = "document.getElementById('overlay').hidden = true;"


def with_page(html, body):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        page.set_content(html)
        try:
            return body(page)
        finally:
            b.close()


def test_press_start_waits_until_enabled():
    def body(page):
        press_start(page, timeout=10000)
        return page.evaluate("() => [window.clicks, document.getElementById('overlay').hidden]")
    assert with_page(PAGE % HIDE, body) == [1, True]


def test_press_start_fails_when_overlay_stays():
    with pytest.raises(PlaywrightTimeout):
        with_page(PAGE % "", lambda page: press_start(page, timeout=3000))
```

- [ ] **Step 2: Run to verify they fail**

Run: `pytest tests/test_press_start.py -v`
Expected: collection error / FAIL — `ImportError: cannot import name 'press_start' from 'conftest'`.

- [ ] **Step 3: Implement `press_start(page, timeout=240000) -> None`** in `tests/conftest.py`, directly below `start_ready`. Docstring: why (Playwright's `page.click` waits for the element to be stable over animation frames, which takes minutes when the loaded real world draws below 1 fps under SwiftShader — #1259, same as `test_xss.start`). Three calls, in order:
  1. `page.wait_for_function("() => { const b = document.getElementById('startbtn'); return !!b && !b.disabled; }", polling=250, timeout=timeout)`
  2. `page.evaluate("() => document.getElementById('startbtn').click()")`
  3. `page.wait_for_function("() => document.getElementById('overlay').hidden", polling=250, timeout=timeout)`

- [ ] **Step 4: Run to verify they pass**

Run: `pytest tests/test_press_start.py -v`
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add tests/conftest.py tests/test_press_start.py
git commit -m "test: press_start helper clicks Start through the DOM (#1259)"
```

### Task 2: Use `press_start` in both underpass files

**Files:** `tests/test_underpass.py`, `tests/test_road_underpass.py`

**Interfaces:**
- Consumes: `press_start(page, timeout: int = 240000) -> None` from Task 1.

- [ ] **Step 1: Replace the click.** In `tests/test_underpass.py:44` and `tests/test_road_underpass.py:42` replace `page.click("#startbtn", timeout=180000)` with `press_start(page)`. Add `from conftest import press_start` to each file's imports (after the `playwright` import). Nothing else changes; the viewport stays 480×270.

- [ ] **Step 2: Verify no `page.click("#startbtn"` remains in either file**

Run: `grep -n 'page.click("#startbtn"' tests/test_underpass.py tests/test_road_underpass.py`
Expected: no output.

- [ ] **Step 3: Run both files (foreground, generous timeout — they load the real world under SwiftShader)**

Run: `pytest tests/test_underpass.py tests/test_road_underpass.py -v 2>&1 | tee /tmp/underpass-1259.log`
Expected: no `Page.click: Timeout` and no timeout inside `press_start` in the log. Any remaining reds are assertion failures; compare their test names against the same run on `main` (`git stash`-free: run on a checkout of `origin/main`) — the set must be the same or smaller. If the world data (`data/world_hochrhein.json`, `data/terrain_hochrhein.mmh`) is missing, the tests skip via `needs_world`; say so in the PR instead of claiming a pass.

- [ ] **Step 4: Commit**

```bash
git add tests/test_underpass.py tests/test_road_underpass.py
git commit -m "test(underpass): press Start through the DOM at 480x270 (#1259)"
```
