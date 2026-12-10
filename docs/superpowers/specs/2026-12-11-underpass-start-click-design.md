# Underpass tests: press Start without Playwright's click wait (#1259)

## Intent

`tests/test_underpass.py` and `tests/test_road_underpass.py` often die in their shared `run()` helper on
`page.click("#startbtn", timeout=180000)` — `Page.click: Timeout 180000ms exceeded` — before any assertion runs.
A run during PR #1258 gave 13 reds instead of the 6 known ones. The goal is that these two files fail only on what
they assert, never on getting past the start overlay.

## Cause

`page.click` waits for the element to be visible, enabled and **stable** (unmoved over consecutive animation
frames) and for no other element to intercept the pointer. With the full Hochrhein world loaded under SwiftShader the
page draws below 1 fps, so the stability wait alone can eat the whole budget. `tests/test_xss.py:79-83` already
documents exactly this and presses Start through the DOM instead:

```python
page.evaluate("() => document.getElementById('startbtn').click()")
page.wait_for_function("() => document.getElementById('overlay').hidden", polling=250, timeout=T)
```

The issue's 1280×720 observation fits the same cause — the click is timing-sensitive, not layout-bound — but a
bigger viewport makes SwiftShader draw ~7× more pixels per frame, so it would make the frame-bound wait slower, not
faster.

## Approaches

1. **DOM click with an explicit enabled/overlay wait (chosen).** Wait for `#startbtn` to be enabled (#840 keeps it
   disabled while the default car loads, and a DOM `.click()` on a disabled button does nothing), call `.click()`,
   then wait — with timer polling, since rAF stalls — until `#overlay` is hidden (`startRace()` sets it,
   `game.js:6860`). Independent of viewport, layout and frame rate; same `onclick` (`game.js:7092`).
2. **Viewport 1280×720.** The issue's first suggestion. Rejected: it keeps the frame-bound wait and makes every frame
   more expensive; any red-count improvement seen once is likely run-to-run noise.
3. **`dispatch_event("click")` / `force=True`.** `force` still waits for some checks and depends on hit-testing at
   the layout; `dispatch_event` skips the enabled check, so it can fire on a disabled button and silently do nothing.

## Design

- Add `press_start(page, timeout=240000)` to `tests/conftest.py`, next to `start_ready`: wait (polling 250 ms) for
  `#startbtn` to exist and not be disabled, `.click()` it through the DOM, wait (polling 250 ms) for `#overlay` to be
  hidden.
- In both files' `run()`, replace the `page.click("#startbtn", timeout=180000)` line with `press_start(page)` and
  import it from `conftest` (`from conftest import press_start`, as `test_xss.py` imports `start_ready`).
- The 480×270 viewport stays.

## Goals / non-goals

- Goal: no `Page.click` timeout from these two files; their red set equals the known reds of the same commit.
- Non-goal: fixing the known reds themselves, or the other 480×270 tests that still use `page.click("#startbtn")`
  (`test_photo`, `test_campath`, `test_stepped`, …) — the same helper can be rolled out there separately.
- Anti-goal: changing any assertion or geometry constant in the two files.
