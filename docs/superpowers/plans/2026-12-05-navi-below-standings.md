# Navi below the standings panel (#1351) Implementation Plan

**Goal:** `#navi` moves below the race standings panel (`#tr`) while a multiplayer race board is shown, so a four-player panel (~294 px) no longer overlaps it. Spec: `docs/superpowers/specs/2026-12-05-navi-below-standings-design.md`.

**Architecture:** `renderNetBoard()` publishes `--trbottom` (panel bottom edge + 8 px) on `document.body`; the two `#navi` `top` rules take `max(<current top>, var(--trbottom,0px))`. Pure CSS/DOM, no extracted logic, so no node unit test; one Playwright file covers it.

**Files:**
- Modify: `index.html` (CSS lines 82 and 89; `renderNetBoard` ~8005-8015; session cleanup ~8091; one `window.__mm` hook next to `netRace` ~8530)
- Create: `tests/test_navi_below_standings.py`
- Modify: `CHANGELOG.md` (`[Unreleased]`)

**Global constraints:** buildless, no new dependencies; do not touch `--trdrop` behaviour, `#pausebtn`, `#radiopanel` or the minimap; Playwright in the foreground only, run just the new test file (`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_navi_below_standings.py`), not the full suite.

## Task 1: Failing test first

**Files:** Create `tests/test_navi_below_standings.py`; Modify `index.html` (test hook only).

- [ ] **Step 1: Add the hook** next to `window.__mm.netRace` (~`index.html:8530`):

```js
window.__mm.netBoardPreview = (n) => { NET.race = { board: n ? Array.from({ length: n }, (_, i) => ({ id: i, name: `Player ${i + 1}`, times: [], st: 'run', mask: 0 })) : null, over: false }; NET.you = 0; renderNetBoard(); };
```

(`boardRows` shape: `id, name, times, st, mask`, `netrace.js:193`. If `NET.race = {...}` trips other per-frame code in a bare page, also set `go: true` / read what `netRace()` at `index.html:8530` reads and add the missing fields.)

- [ ] **Step 2: Write the failing test** (`tests/test_navi_below_standings.py`):

```python
"""#1351: an open Navi panel sits below the race standings panel instead of under it.

One page is enough: the board is faked through window.__mm.netBoardPreview, #navi is shown by hand.
Slow (Playwright): run in the foreground."""
from test_multiplayer_lobby import open_page

NAVI_TOP = "() => document.getElementById('navi').getBoundingClientRect().top"
TR_BOTTOM = "() => document.getElementById('tr').getBoundingClientRect().bottom"


def test_navi_clears_the_four_player_standings_panel(server):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page, errors = open_page(browser, server)
        page.evaluate("() => { document.getElementById('navi').hidden = false; }")
        assert page.evaluate(NAVI_TOP) == 260          # no race: unchanged
        page.evaluate("() => window.__mm.netBoardPreview(4)")
        assert page.evaluate(NAVI_TOP) >= page.evaluate(TR_BOTTOM), "navi overlaps the standings panel"
        page.evaluate("() => window.__mm.netBoardPreview(2)")
        assert page.evaluate(NAVI_TOP) == 260          # two rows end at ~226 px: the Navi stays where it was
        page.evaluate("() => window.__mm.netBoardPreview(0)")
        assert page.evaluate("() => document.body.style.getPropertyValue('--trbottom')") == ""
        assert errors == []
        browser.close()
```

(`server` is the session fixture from `tests/conftest.py:100`; if `open_page` needs the `pair` fixtures' launch args, mirror `ARGS` from `tests/test_multiplayer_cruise.py:27-29`.)

- [ ] **Step 3: Run it, expect FAIL** on the four-player assertion (Navi still at 260 px, panel ends ~294 px).

## Task 2: Implement

**Files:** Modify `index.html`.

- [ ] **Step 1: CSS.** Line 82: replace `top:calc(260px + env(safe-area-inset-top,0px))` with `top:max(calc(260px + env(safe-area-inset-top,0px)), var(--trbottom,0px))`. Line 89 (`@media (max-width:900px)`): replace `#navi{top:calc(50vh + 8px);gap:0}` with `#navi{top:max(calc(50vh + 8px), var(--trbottom,0px));gap:0}`.

- [ ] **Step 2: Publish the variable.** In `renderNetBoard`, after `board.replaceChildren(...)` and before the coarse-pointer line:

```js
  // #1351: the Navi (#navi, key I) sits below the plate, so the standings never lie over it (--trbottom is read by its top rule)
  document.body.style.setProperty('--trbottom', `${Math.ceil($('tr').getBoundingClientRect().bottom) + 8}px`);
```

and in the `if (!rows)` branch: `document.body.style.removeProperty('--trdrop'); document.body.style.removeProperty('--trbottom'); return;`. In the session cleanup (~line 8091) append `document.body.style.removeProperty('--trbottom');` after the `--trdrop` removal.

- [ ] **Step 3: Run the new test, expect PASS.** Then run `node --test tests/netrace.test.mjs tests/strings.test.mjs` (nothing there should change; confirms no regression in the touched area). Do not run the full Playwright suite.

## Task 3: CHANGELOG and commit

- [ ] **Step 1:** add under `## [Unreleased]` / `### Fixed` (create the subsection if missing), newest first, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` In einem **Rennen mit vier Spielern** liegt die **Rangliste** nicht mehr über dem **Navi** (<kbd>I</kbd>): das Navi rutscht automatisch unter die Tafel.
```

- [ ] **Step 2:** commit (`fix(multiplayer): move the Navi below the standings panel (#1351)`), PR to `main`, closing `#1351`.

## Notes (discoveries, not in scope)

- `#pausebtn` is at `top:208px` for non-coarse pointers as well (`index.html:406`), which could also sit under a 3-4 row panel on a desktop; not measured, not touched. Park as its own issue if it reproduces.
