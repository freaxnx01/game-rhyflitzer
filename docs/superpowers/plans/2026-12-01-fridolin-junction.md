# Fridolinsbrücke Swiss T-junction (#1283) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At the Swiss end of the Fridolinsbrücke the car drives through the T-junction with the Schaffhauserstrasse, game x/z ≈ (-1196.2, 526.9). It must neither crash into anything invisible nor dip at the end of the ramp.

**Architecture:** Two causes, both measured in the diagnosis of 2026-12-01.

1. **The invisible wall.**
   - `heroStone` (index.html ~3180–3195) gives every stone-chain piece, the approach ramps (#78) included, parapets made of 2 m wall OBBs. Each OBB has `bridge: true` and `y0 = hs - 1.5`.
   - It drops only the walls that stand on another *bridge piece* (`onOther`). The north parapet of the Swiss ramp (OSM way 175815139) therefore stands across the Schaffhauserstrasse (way 632437673) at (-1210..-1198, 534..544), at deck height 14.95 m, where the road surface is 15.0–15.3 m.
   - `collide` only skips a bridge OBB below `y0`, so the car is stopped. Measured: northbound 17.5 → 11.1 m/s at (-1200.2, 533.2) and wrecked; southbound 14.3 → 2.5 m/s at (-1208.2, 544.1).
   - The only visible part is a 0.5 m stone strip floating about 0.7 m above the road.
   - **Rule:** a parapet segment is dropped when its wall point lies on a carriageway whose surface is within the wall's vertical reach (deck − 1.5 m or higher). The OBB then covers that road and would block it. River-side walls high above the bank stay.
2. **The dip at the ramp end.**
   - The ramp ends where the bare terrain reaches the bank top H = 14.65. Its driven surface sits at H + 0.3 = 14.95.
   - Crossing the junction on the bridge axis, the height runs 14.95 → **14.58** → 14.89 around x = -1202.
   - Steps of 0.50–0.65 m sit at the ramp's edges: (-1204..-1203, 527–528) and (-1209, 540).
   - **Fix:** the ramp's open (non-joint) end must meet the surface the car drives on (`roadTopH`), as `seatGenericEnds` (#227) already does for generic decks.

**Out of scope:** the 0.15–0.34 m ridges inside the junction, where several overlapping road surfaces combine by max. They will be filed as a separate issue.

**Tech Stack:** vanilla JS ES modules (`world.js`, `index.html`), node tests (`tests/*.test.mjs`), pytest + Playwright (`tests/test_fridolinsbruecke.py`, which has a module `page` fixture).

**Spec:** issue #1283, plus the diagnosis above. The user confirmed the scope: "Wall + ramp dip".

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- Buildless: no new dependencies.
- Run memory-heavy jobs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`, and run Playwright in the foreground.
- Run only the affected browser file (`tests/test_fridolinsbruecke.py`) and `tests/test_bridge_ends.py`. Never run the full browser suite.
- A new import into `index.html` must not reuse an existing top-level name.
- Add a CHANGELOG entry under `[Unreleased]` → `### Fixed`, in German (as the file is), written for players, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, with 1–3 bold keywords.
- Every commit references #1283.

## Review Focus

- The parapets on the river span and on the mid piece must still hold. The existing `test_parapets_hold_on_the_mid_piece` must stay green.
- The German bank and the Holzbrücke (`heroWood`) must be unchanged.
- The ramp's joint ends (where an approach continues into the next piece) keep their height. Only an open end is seated.
- `roadSurfH` / `roadTopH` must exist when `heroStone` runs. If they don't, compute the parapet decision where they do. Don't read an empty road grid.
- Drives across the bridge axis in both directions (`test_drive_de_to_ch_without_a_jump`, `test_drive_ch_to_de_without_a_jump`) stay green.

---

### Task 1: Drop ramp walls that stand across a carriageway

**Files:**
- Modify `world.js`: add `parapetBlocksRoad` near the bridge helpers (`bridgeAccepts`).
- Modify `index.html`: `heroStone`, in the parapet loop, next to `if (onOther(mx, mz)) continue;`.
- Test in `tests/world.test.mjs` and `tests/test_fridolinsbruecke.py`.

**Interfaces:**
- Produces `export const PARAPET_REACH = 1.5`. This is the same 1.5 m as the OBB's `y0 = hs - 1.5`; use the constant there as well.
- Produces `export function parapetBlocksRoad(deckY, roadY)`. It returns `true` when `roadY > -Infinity && deckY - roadY < PARAPET_REACH`. A road above the deck counts as blocked.

- [ ] **Step 1: Write the failing tests.**
  - Node tests:
    - `parapetBlocksRoad(14.95, 15.2)` is `true`.
    - `parapetBlocksRoad(14.95, 14.42)` is `true`.
    - `parapetBlocksRoad(25, 14)` is `false`.
    - `parapetBlocksRoad(14.95, -Infinity)` is `false`.
  - Playwright test `test_no_wall_across_the_schaffhauserstrasse(page)`:
    - Resample the centre line of OSM way 632437673 every 0.5 m, from (-1196.2, 526.9) to (-1209.7, 546.3), through (-1203.9, 538.9). Read the way's points from the world data if a hook exposes them; otherwise use these three points.
    - At each point, `window.__mm.pushAt(x, z, groundY + 0.3)` must push less than 0.05 m. Today it pushes 0.4–1.2 m.
    - Drive with `__mm.sim(-1196.2, 526.9, Math.atan2(12, -7.7), 12, 1.5)` and confirm the speed doesn't fall below 10 m/s. Check the `sim` signature and its return value in index.html (~9371). Add the reverse drive from (-1209.7, 546.3) as well.
- [ ] **Step 2: Run the tests and confirm they fail.**
  - `node --test tests/world.test.mjs` fails because `parapetBlocksRoad` is not exported.
  - `pytest tests/test_fridolinsbruecke.py -k schaffhauser` fails on the push or the speed.
- [ ] **Step 3: Implement.**
  - In the parapet loop, skip the segment (no strip, no OBB) when `parapetBlocksRoad(hs(mx, mz), roadSurfH(mx, mz))`.
  - The road surface must not count the bridge's own deck. Check that `roadSurfH` doesn't return the ramp itself; if it does, use the road-ribbon surface only.
  - Replace the literal `1.5` in `y0` with `PARAPET_REACH`.
- [ ] **Step 4: Run the tests and confirm they pass.** The whole of `tests/test_fridolinsbruecke.py` must pass, plus `node --test tests/*.test.mjs`.
- [ ] **Step 5: Commit** with the message `fix(bridge): no ramp parapet across the Schaffhauserstrasse (#1283)`.

### Task 2: Seat the ramp's open end on the driven surface

**Files:**
- Modify `index.html`: the stone-chain approach ends. Their heights come from `approachPieces` / `addApproach` (~1585–1597), and the driven surface from `bridgeSurfaceAt`. Use `seatGenericEnds` (~1617) as the pattern for seating against `roadTopH` once the road ribbons exist.
- Test in `tests/test_fridolinsbruecke.py`.
- Modify `CHANGELOG.md`.

**Interfaces:**
- Consumes `PARAPET_REACH` and `parapetBlocksRoad` from Task 1 (no change).
- Produces no new export unless a pure helper is needed. If one is, it goes in `world.js` with a node test.

- [ ] **Step 1: Write the failing test** `test_no_dip_where_the_ramp_meets_the_junction(page)`.
  - Sample the driven ground (`groundH`, via the existing hooks this file already uses) every 0.5 m along way 175815139. Start 20 m before its end at the T-junction and go to (-1196.2, 526.9), then continue 10 m along its direction.
  - Assert that no step between neighbouring samples exceeds 0.15 m, and that no sample lies more than 0.15 m below both of its neighbours' average over ±2 m.
  - Today this fails with a 0.37 m dip at about x = -1202.
  - Also sample the two ramp-edge spots, (-1203.5, 527.5) and (-1209, 540), across the ramp edge (±1 m, perpendicular to 175815139). Assert that each step is ≤ 0.15 m; today they are 0.50–0.65 m.
- [ ] **Step 2: Run the test and confirm it fails.** Run `pytest tests/test_fridolinsbruecke.py -k dip`.
- [ ] **Step 3: Implement.**
  - **Where to seat:** at an approach piece's open end (not a joint), the driven surface meets `roadTopH` at the tip and fades into the ramp over the end's run.
  - **The pattern:** follow `seatGenericEnds`, which reads `roadTopH` after the ribbons exist and lowers the end by `DECK_OFFSET` where it is seated.
  - **What stays:** joint ends and the main span are unchanged.
  - **Ramp edges:** if the edge steps remain after the end is seated, it means the ramp's flat surface overhangs the lower road beside it. In that case narrow the ramp's driven reach to its own road's half-width there, and record the decision in the commit body.
- [ ] **Step 4: Run the tests and confirm they pass.**
  - All of `tests/test_fridolinsbruecke.py` and `tests/test_bridge_ends.py` pass, plus `node --test tests/*.test.mjs`.
  - If a test that was green before goes red, re-run it on `main` to check whether it already failed there.
- [ ] **Step 5: Add the CHANGELOG entry**, for example: "Die **T-Kreuzung** am Schweizer Ende der **Fridolinsbrücke** ist eben: keine unsichtbare **Mauer** mehr mitten auf der Schaffhauserstrasse und keine Mulde am Ende der Rampe."
- [ ] **Step 6: Commit** with the message `fix(bridge): the Fridolinsbrücke ramp meets the Stein junction flush (#1283)`.
