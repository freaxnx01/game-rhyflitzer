# Pause button below the standings panel (#1392) Implementation Plan

**Goal:** On desktop `#pausebtn` (and the Navi under it) sit below the race standings panel `#tr`. Spec: `docs/superpowers/specs/2026-12-05-pause-below-standings-design.md`.

**Architecture:** CSS only. `--trbottom` already exists (#1351, `index.html:8014`). `#pausebtn` takes `max(208px, --trbottom)`; `#navi` takes `max(current, --trbottom + --pausegap)` where `--pausegap` is 56 px on non-coarse pointers and 0 otherwise.

**Files:**
- Modify: `index.html` CSS only: line 82 (`#navi` top), line 89 (`#navi` top, max-width:900px), a `--pausegap` declaration near the `--trdrop` block (~355-356), line 406 (`#pausebtn` top). No JS.
- Modify: `tests/test_navi_below_standings.py` (extend, rename-free; no new file)
- Modify: `CHANGELOG.md` (`[Unreleased]`)

**Global constraints:** buildless; do not touch `#radiobtn`, `#radiopanel`, `--trdrop` behaviour, `renderNetBoard`, `pause.js`, `inRun` (~8736) or `netApplyBoard` (~7986) (another run, #1262/PR#1394, edits those). Playwright in the foreground only, one file, under the memory cap: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_navi_below_standings.py`. Do not run the full suite.

## Task 1: Failing test first

- [ ] **Step 1: Extend the test.** In `tests/test_navi_below_standings.py` change `EDGES` to also return the button's edges, and assert (the hook `netBoardPreview` already exists):

```python
EDGES = """() => {
  const navi = document.getElementById('navi');
  navi.hidden = false;
  const r = (id) => document.getElementById(id).getBoundingClientRect();
  const edges = { naviTop: r('navi').top, trBottom: r('tr').bottom, pauseTop: r('pausebtn').top, pauseBottom: r('pausebtn').bottom };
  navi.hidden = true;
  return edges;
}"""
```

In `test_navi_clears_the_four_player_standings_panel`:

```python
        none = page.evaluate(EDGES)
        assert none["naviTop"] == 260 and none["pauseTop"] == 208      # no race: unchanged

        four = page.evaluate(...preview 4 as today...)
        assert four["pauseTop"] >= four["trBottom"], "pause button under the standings panel"
        assert four["naviTop"] >= four["pauseBottom"], "navi under the pause button"
        # keep the existing four["naviTop"] >= four["trBottom"] assertion

        two = page.evaluate(...preview 2...)
        assert two["pauseTop"] >= two["trBottom"], "pause button under the panel with two rows"
        assert two["naviTop"] >= two["pauseBottom"]
```

Replace the old "two rows: naviTop == 260" assertion (it is no longer true, spec A5). After `netBoardPreview(0)` assert `pauseTop == 208` and `naviTop == 260` again.

- [ ] **Step 2: Run it, confirm it fails** on the `pauseTop >= trBottom` assertion (foreground, capped, this file only).

## Task 2: CSS

- [ ] **Step 1:** next to the `@media (pointer:coarse){:root{--trdrop:88px;...}}` block (`index.html:~355`) add:

```css
:root{--pausegap:0px}
@media not (pointer:coarse){:root{--pausegap:56px}}   /* #1392: the pause button hangs under the standings panel, the Navi under the button */
```

- [ ] **Step 2:** line 82: `top:max(calc(260px + env(safe-area-inset-top,0px)),calc(var(--trbottom,0px) + var(--pausegap,0px)))`; line 89: `top:max(calc(50vh + 8px),calc(var(--trbottom,0px) + var(--pausegap,0px)))`.

- [ ] **Step 3:** line 406 `#pausebtn`: `top:max(calc(208px + env(safe-area-inset-top,0px)),var(--trbottom,0px))`. Leave the coarse overrides at lines 416 and 420 as they are (they come later and win on touch).

- [ ] **Step 4:** run the test file again: green. Then `node` unit tests only if the repo's quick script is cheap (`ls tests/*.mjs`); no full Playwright suite.

## Task 3: Changelog and commit

- [ ] Add under `## [Unreleased]` / `### Fixed` (create the heading if missing), newest first, German like its neighbours, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `- \`<ts>\` Im Rennen bleibt die **Pause**-Taste auf dem Desktop unter der **Rangliste** statt darunter zu verschwinden; das **Navi** rückt mit.`
- [ ] Commit `fix(multiplayer): keep the pause button below the standings panel (#1392)`, open the PR with `Closes #1392`.
