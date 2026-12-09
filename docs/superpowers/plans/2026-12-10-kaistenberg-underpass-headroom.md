# Kaistenbergstrasse Underpass Headroom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The two road cuts under the unmeasured A3 twin decks (w4985554 and w4985555) over the Kaistenbergstrasse get their headroom back (clearance ≥ 4.45 m), which makes `test_every_road_underpass_has_headroom` green.

**Architecture:** `makeCut` sizes a non-TLM road cut's floor before the later `roadTopH` re-seat (`game.js:2516`). That re-seat runs `shareTwinEnds` again and lowers an unmeasured twin pair by about 5 cm. For decks in such a pair only, the floor target is sized against a deck `TWIN_SEAT_SLACK` (0.15 m) lower. No other cut changes.

**Tech Stack:** Vanilla JS ES modules (`game.js`, `world.js`), pytest + Playwright (swiftshader), buildless.

**Spec:** `docs/superpowers/specs/2026-12-10-kaistenberg-underpass-headroom-design.md`

## Global Constraints

- Do not change `UNDERPASS`, `ROAD_UNDERPASS` or `cutFloorTarget` in `world.js`. Do not change any test threshold (4.45 m, 5.99 m, 0.05 m).
- Only road cuts under a generic, non-TLM deck with an unmeasured bridge twin may move. Every other crossing stays within 0.01 m (`test_tlm_heights.py::test_untouched_crossings_unchanged`).
- `cut.deckMin` keeps the real deck minimum, and `cut.u` is unchanged. The slack only feeds the floor target.
- Run the Playwright tests in the foreground under the memory cap: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest …`. Each file takes about 1–4 min.
- Commit and push the branch before the long verification runs.
- CHANGELOG entry under `[Unreleased]`, written for the player, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, with 1–3 bold keywords.

## Review Focus

- The rail cuts (`CUTS`, `makeCut` with a rail deck): `sharesTwinSeat` must return false for `kind !== 'generic'`, so no rail crossing moves. `test_tlm_heights.py` pins them.
- The TLM twin decks (the A3 over the Zürcherstrasse, w4985551/w4988444; the unnamed road at -873/1091, w51687867/w51688069): these are `tlm`, so they get no slack. `test_deck_seats_stay` and `SEATS` in `test_road_underpass.py` pin them.
- A deeper cut can become capped or unsettled. `test_every_road_underpass_has_headroom` asserts neither, and `EXPECTED = 15` cuts stays.
- #1328's no-raised-slab check must stay green: `tests/test_kaistenberg_decks.py`.
- The `guardDepth` assertion (the original Nov failure in the issue body) must stay ≤ 0.05 for every crossing.

---

### Task 1: Twin-seat slack in the road-cut floor target

**Files:**
- Modify: `game.js:631-646` (next to `shareTwinEnds`): add the constant and the query
- Modify: `game.js:907-916` (`makeCut`, the non-TLM `target` line)
- Modify: `tests/fixtures/tlm_hochrhein_crossings.json:651-676` (the two Kaistenbergstrasse `before` blocks)
- Modify: `tests/test_tlm_heights.py:131-132` (comment: name #1216 as a re-baseline reason)
- Modify: `CHANGELOG.md` (`[Unreleased]`)
- Test: `tests/test_road_underpass.py` (existing, currently red), `tests/test_tlm_heights.py`, `tests/test_kaistenberg_decks.py`

**Interfaces:**
- Produces: `const TWIN_SEAT_SLACK = 0.15` (m) and `function sharesTwinSeat(b) -> boolean` in `game.js`. `b` is an `OSM_BRIDGES` entry. The function returns true iff `b.kind === 'generic' && !b.tlm` and `DECK_TWINS` pairs `b.r` with a road `o` where `o.bridge && !o.tlm`, checked in **both** directions: `DECK_TWINS.get(b.r)` holds such an `o`, or some entry `[d, os]` has `d.bridge && !d.tlm && os.includes(b.r)`.

- [ ] **Step 1: Confirm the failing test is red for the right reason**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest "tests/test_road_underpass.py::test_every_road_underpass_has_headroom" -q -s`
Expected: FAIL at `tests/test_road_underpass.py:98`. The offenders are exactly the two `Kaistenbergstrasse` cuts, roadId 1238921972: (4304.3, 4478.4) with clearance ≈ 4.441, and (4297.2, 4487.3) with clearance ≈ 4.431.

- [ ] **Step 2: Add `TWIN_SEAT_SLACK` and `sharesTwinSeat(b)` in `game.js`**

Put them right after `shareTwinEnds`, with a one-line `// #1216:` comment. The comment says that the `roadTopH` re-seat (`seatGenericEnds(roadTopH)` → `shareTwinEnds`) lowers an unmeasured twin pair about 5 cm after the cut floor is fixed, and that this used up the 9 cm between the 4.54 m design clearance and 4.45 m. The pair conditions mirror `shareTwinEnds`/`matchTwinDecks` (`!d.tlm`, `o.bridge`, `!o.tlm`).

- [ ] **Step 3: Use it in `makeCut`**

In the `yU === null` branch, replace `cutFloorTarget(deckMin, groundAt(0))` with
`cutFloorTarget(deckMin - (sharesTwinSeat(b) ? TWIN_SEAT_SLACK : 0), groundAt(0))`. Leave the TLM branch (`tlmNoCut`/`tlmFloorTarget`) and `cut.deckMin` untouched.

- [ ] **Step 4: Run the headroom test**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest "tests/test_road_underpass.py::test_every_road_underpass_has_headroom" -q -s`
Expected: PASS. In the printed JSON, both Kaistenbergstrasse cuts have `clearance` ≥ 4.5 and depth ≈ 2.57 / 1.78. Every other crossing has the same `depth`/`clearance` as before (compare with the Step 1 output). If either cut is capped or unsettled at 0.15, use the smallest slack ≥ 0.10 that keeps both uncapped and settled (spec, "Left to the builder"). If it fails after 3 attempts, stop and report.

- [ ] **Step 5: Re-baseline the two Kaistenbergstrasse fixture entries**

In `tests/fixtures/tlm_hochrhein_crossings.json`, set the `before` block (`deck`, `road`, `clearance`, `depth`) of the two `"road": "Kaistenbergstrasse"` entries at x 4304.344… and 4297.195… to the values the game now reports. For `road`, use `deck − 1.2 − clearance` (as `game_at` computes it), rounded to 3 decimals like their neighbours. Extend the comment at `tests/test_tlm_heights.py:131` so it names #1216 (twin-seat slack deepens the Kaistenbergstrasse cuts by 0.15 m). Touch no other entry. If #1296 has already merged, its blocks for these two entries are the ones you overwrite.

- [ ] **Step 6: CHANGELOG**

Under `## [Unreleased]`, newest first, add for example:
``- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **Kaistenbergstrasse** under the A3 has its full **headroom** again.``

- [ ] **Step 7: Commit and push**

```bash
git add game.js tests/fixtures/tlm_hochrhein_crossings.json tests/test_tlm_heights.py CHANGELOG.md
git commit -m "fix(world): full headroom under the A3 twin decks over the Kaistenbergstrasse (#1216)"
git push -u origin HEAD
```

- [ ] **Step 8: Run the affected test files**

Run, one at a time in the foreground under the cap:
`python3 -m pytest tests/test_road_underpass.py -q`, then `python3 -m pytest tests/test_tlm_heights.py -q`, then `python3 -m pytest tests/test_kaistenberg_decks.py -q`
Expected: all pass. In `test_tlm_heights.py::test_untouched_crossings_unchanged`, any failure other than entries #1296 is still re-baselining (if #1296 is not merged yet: the unnamed −873/−875 pair, Fabrikstraße 4352, Murgtalstraße 4523) means the slack leaked to another crossing. Fix `sharesTwinSeat`, not the fixture.
