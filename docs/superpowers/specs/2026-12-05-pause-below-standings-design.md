# Pause button moves below the race standings panel (#1392)

Date: 2026-12-05. Issue: #1392 (`fix(multiplayer): the pause button can sit under the race standings panel on desktop`). Follows #1351 (PR#1395), which added `--trbottom`.

## Problem

On a non-coarse pointer `#pausebtn` is `position:fixed` at `top:calc(208px + safe-area)`, 48 px high, `right:16px` (`index.html:406`). The race standings panel `#tr` is pinned top right (`index.html:37`) and, with the board shown, ends at about 226 px with two players and grows 34 px per further row (spec of #1351). So the panel already reaches into the pause button's 208-256 px band with two players and covers it completely with four (~294 px). The Navi (`#navi`, top 260 px, `index.html:82`) sits right below the button and has to keep clear of it once the button moves.

## Design

No JS change: `renderNetBoard()` already publishes `--trbottom` (panel bottom + 8 px, `index.html:8014`) and clears it with `--trdrop` (`8008`, `8093`).

- `#pausebtn` (`index.html:406`): `top:max(calc(208px + env(safe-area-inset-top,0px)), var(--trbottom,0px))`. Outside a race the variable is unset, so the button stays at 208 px.
- Coarse pointers are untouched: `index.html:416` and `420` override `#pausebtn` `top` with the `--trdrop` rules (later in the file, same specificity), so the new `max()` only takes effect on desktop and narrow non-touch windows.
- `#navi` must clear the moved button (button bottom = `--trbottom` + 48 px). A new variable `--pausegap` is `0px` by default and `56px` under `@media not (pointer:coarse)` (placed next to the `--trdrop` block, `index.html:~355`). Both `#navi` top rules (`index.html:82`, `89`) become `max(<current top>, calc(var(--trbottom,0px) + var(--pausegap,0px)))`. On coarse pointers `--pausegap` is 0, so the #1351 behaviour there is unchanged.
- `#radiobtn` and `#radiopanel` are not touched (A1).

## Assumptions

- **A1** [high] `#radiobtn` and `#radiopanel` are out of scope. Rejected: giving them the same `max()`. `#radiobtn` is `display:none` unless `(pointer:coarse)` (`index.html:409-410`), `#radiopanel` is only opened by it (`8777`), and on coarse both already follow `--trdrop` (`416-417`). Desktop has the radio on keys only (comment at `408`), so neither can lie under the panel.
- **A2** [high] Reuse `--trbottom` from #1351 instead of a new measurement. Rejected: a second variable for the button; the value is the same edge. Evidence: `index.html:8014`.
- **A3** [confirmed] ("Ja, Navi 56 px tiefer", 2026-12-05) The Navi follows the button with a +56 px offset on non-coarse pointers (48 px button + 8 px gap, the same gap as the panel's +8). Rejected: leaving the Navi alone, because at 2 players the button would then end at 282 px and cover the Navi's top at 260 px (`index.html:82`). Rejected: also moving it on coarse, where the pause button is in the touch column and does not stand above the Navi (`416`). Not measured on a device.
- **A4** [med] With two players the button already overlaps the panel (226 px > 208 px), although the issue text says "three or more". The fix covers every row count, so nothing depends on the exact threshold. Derived from the #1351 numbers, not re-measured; the test measures it.
- **A5** [med] The #1351 test assertion "two rows: `#navi` top stays 260" (`tests/test_navi_below_standings.py`) becomes wrong: with two players the Navi now sits at 290 px (234 + 56). It is updated, not deleted. Rejected: a second Playwright file (cost rule: one file).

## Consequences

- With a race standings panel shown the pause button, and with it the Navi, sit lower on desktop: button at 234 px (2 players), 268 px (3), 302 px (4); Navi 56 px below those values. On a 900 px high window all still fit.
- Both jump down when the panel appears and back when the race ends (same as the Navi in #1351).
- Overlap with other pipeline runs: none in the plan. #1262 (PR#1394) edits `pause.js`, `index.html` inRun (~8736) and `netApplyBoard` (~7986); this plan only touches CSS at lines ~82, 89, 355, 406 and does not touch those.

## Acceptance criteria

- With four rows in the standings panel on a 1280x900 desktop viewport, `#pausebtn`'s top edge is at or below `#tr`'s bottom edge, and `#navi`'s top edge is at or below `#pausebtn`'s bottom edge.
- With two rows the same holds (button no longer under the 226 px panel).
- With no race `#pausebtn` keeps `top: 208px` and `#navi` keeps `top: 260px`.
- A coarse-pointer layout is unchanged (`#pausebtn` still follows `--trdrop`).
- `CHANGELOG.md` has an entry under `[Unreleased]`.
