# Navi panel moves below the four-player standings panel (#1351)

Date: 2026-12-05. Issue: #1351 (`fix(multiplayer): the four-player standings panel overlaps an open Navi panel`).

## Problem

In a race with four players the standings panel (`#tr` with `#netpos` + `#netboard`, #1281, two lines per row since #1337) ends at about 294 px on a desktop. `#navi` (key <kbd>I</kbd>) is `position:fixed` at `top:calc(260px + env(safe-area-inset-top))` (`index.html:82`), and nothing stops it opening during a race, so the two overlap. With two players the panel ends at 226 px and grows 34 px per further row.

## Decision (confirmed)

"Navi unter die Tafel" (confirmed 2026-12-05): the Navi moves down below the standings panel automatically, the same way the minimap and the pause/radio buttons already follow the panel via the CSS variable `--trdrop`. Both stay usable. The Navi is **not** blocked during a race.

## Design

- `renderNetBoard()` (`index.html:8005`) already runs on every board update and measures `#tr`. It additionally publishes the panel's bottom edge as a new CSS variable `--trbottom` on `document.body`: `Math.ceil($('tr').getBoundingClientRect().bottom) + 8` px, **on every pointer type** (`--trdrop` at `index.html:8014` is only set on a coarse pointer and is the offset for the minimap/pause column, so it cannot be reused for the Navi on desktop).
- `--trbottom` is removed where `--trdrop` is removed: in the `!rows` branch of `renderNetBoard` (`index.html:8008`) and in the session-end cleanup (`index.html:8091`).
- `#navi` takes the lower of its current position and the panel edge:
  - default rule (`index.html:82`): `top:max(calc(260px + env(safe-area-inset-top,0px)), var(--trbottom,0px))`
  - `max-width:900px` rule (`index.html:89`): `top:max(calc(50vh + 8px), var(--trbottom,0px))`
  The `0px` fallback keeps the rule valid when the variable is unset, so outside a race nothing changes.
- `getBoundingClientRect().bottom` is in viewport coordinates and already contains the safe-area inset, so no `env()` term is added to the variable.

## Assumptions

- **A1** [confirmed] Overlap resolution: "Navi unter die Tafel" (confirmed 2026-12-05) - the Navi moves down below the standings panel, like the minimap and pause/radio buttons follow `--trdrop`. Rejected: blocking the Navi during a race.
- **A2** [high] A new variable `--trbottom` instead of reusing `--trdrop`. Rejected: reuse. `--trdrop` is only written on a coarse pointer (`index.html:8014`) and means "offset for the minimap/pause column" (`index.html:358-364`, `416-417`); on desktop it is unset, and repurposing it would move the minimap on desktop.
- **A3** [high] The measurement is taken in `renderNetBoard`, which runs on every board update and at most every 250 ms in the frame loop (`index.html:7965`, `7986`). Rejected: a ResizeObserver, more machinery for a panel that only changes through that function.
- **A4** [med] The `max-width:900px` Navi position (`top:50vh + 8px`, `index.html:89`) gets the same `max()` so a phone in landscape also clears the panel. Rejected: desktop only; the same overlap is possible there with a short viewport. Not measured on a device.
- **A5** [confirmed] ("Eigenes Issue", 2026-12-05; follow-up #1392) `#pausebtn` sits at `top:208px` on non-coarse pointers too (`index.html:406`) and could also lie under the panel; it is not touched here. The issue and the confirmed answer name only the Navi. Rejected: fixing it in this change (scope); it is recorded as a discovery in the plan's notes.

## Consequences

- During a race the Navi sits up to ~40 px lower than usual with four players; its content (arrow, distance, text) is unchanged and still fits below the fold on 900 px high windows.
- Two- and three-player races: panel bottom 226/260 px + 8 px, so the Navi moves not at all for two players (260 px stays below the 234 px edge) and by a few px for three.
- The Navi jumps down when the standings panel appears and back when the race ends.

## Acceptance criteria

- With four rows in the standings panel and the Navi shown, `#navi`'s top edge is at or below `#tr`'s bottom edge (no overlap) on a 1280x900 desktop viewport.
- With the board absent (no race) `#navi` keeps `top: 260px`.
- Ending the session removes `--trbottom`.
- `CHANGELOG.md` has an entry under `[Unreleased]`.
