# Road-underpass code and test minors after #1044 (#1057) — Design

## Intent

#1044 shipped road-bridge underpasses with a list of review leftovers in #1057. This spec covers the **code / test
minors** only: tighten one cap rule, speed up the bank-road test in `cutFloorMin`, name a repeated literal, and close
three test gaps. None of it changes what a player sees: the set of kept / dropped cuts, every floor, wall and deck seat
stays as on main.

The rest of #1057 was split out on 2026-12-09 (headless enrichment):

- **#1613** — the sites still dropped (Gartenstrasse, Lohgerbe). The third site the issue lists (service road at
  (1797, 1010) under w1382546970) is a kept cut since #1151 (`tests/test_road_underpass.py:23`).
- **#1614** — the visible leftovers at kept sites (Hebelweg crest, wall-foot wedges, the three deck-box defects).

## Goals

1. **`meetsFar` only over the lowered reach.** Today (`game.js:1000-1002`) a road meeting a bank road's far end caps
   the cut if the far end lies anywhere on an arm's road polyline. The rule exists because lowering that road drops the
   bank road's end; a far end outside the reach the arm lowers is not lowered, so it must not cap.
   New rule: the far end caps an arm only when it lies within 0.6 m of the arm's polyline **and** its position along
   that polyline lies inside `armSpan(a)` (`world.js:478`) widened by `PATCH_BLEED` at both sides (how far a patch
   carries a lowered vertex, `game.js:797`).
2. **`cutFloorMin` bank-road prefilter.** `onBank` / `inGuardBleed` (`game.js:926-927`) run `nearestOnPolyline` against
   every `ROAD_GUARDS` entry (~19) for each patch vertex an arm's bbox contains. Give every guard a bbox (its `ext`
   polyline padded by `hw + max(0.5, PATCH_BLEED)`) and skip guards whose box does not contain the point. Results stay
   bit-identical.
3. **One name for "at a deck end".** The 0.5 m "this point is a deck's end" literal appears in `deckGuards`
   (`world.js:218`), the far-end pick in `buildCuts` (`game.js:1000`), `overCut` (`game.js:2509`) and
   `__mm.deckEndDiscDrops` (`game.js:1421`). Export `DECK_END_JOIN = 0.5` from `world.js` next to `DECK_END_GAP` and
   use it in all four. (`onBank`'s `hw + 0.5` is a ribbon pad, not a deck-end test, and stays.)
4. **`nearbyWaterLevel` tie rule and pond-only case, tested.** Today `d <= bd` lets the **later** polygon win a tie
   (`world.js:249`), which depends on file order. New rule: on equal distance the **higher** `level` wins (the bound is
   a floor minimum, so the higher water is the safe one). Unit tests: tie → higher level, in either input order; only a
   polygon below `waterArea` within the radius → `null`.
5. **Water-bound path covered by a unit test.** No kept site uses the bound, so `buildCuts` never exercises it. Extract
   the bound to `roadCutMinFloor(level, u = ROAD_UNDERPASS)` in `world.js` (`level === null` → `-Infinity`, else
   `level + u.waterMargin`), call it from `buildCuts` (`game.js:998`), and unit-test it. The `raised` / `water`
   bookkeeping in `makeCut` / `buildCuts` is unchanged.
6. **`pass` road-wide: assert the assumption.** The trough walls' `pass` set (`game.js:2715`) and `roadCutPass`
   (`game.js:933`) are per **road**: they assume no road carries both a rail arm and a road arm. Add a debug hook
   `__mm.mixedArmRoads()` (road ids carried by both a rail arm and a road arm in `ARMS`) and a Playwright assertion that
   it is `[]`. If a future world breaks it, the test fails instead of a wall silently passing through a deck.
7. **Deck-end surface continuity at road-cut decks, automated.** #1327 checks four A3 deck ends near Stein
   (`tests/test_deck_end_discs.py`). Extend the same check to every bank road of every deck over a kept road cut: a
   debug hook `__mm.roadCutDeckEnds()` returns `{ deckId, roadId, end: [x, z], dir: [ux, uz] }` per guard (`dir` along
   the guard, away from the deck); the test samples `__mm.ground(x, z, 1e4)` at s = -3, -2, -1, -0.5, 0, 0.5, 1, 2, 3 m
   along `dir` through `end` and asserts every neighbouring step ≤ 0.3 m (the #1327 threshold).

## Non-goals

- Anything a player can see: dropped sites (#1613), Hebelweg, wedges, deck boxes (#1614).
- Making `pass` per arm instead of per road (only asserted, see goal 6).
- An end-to-end test that drives a cut whose floor the water bound raises: no site in today's world has one; the unit
  test of goal 5 plus the existing `water` field assertions cover the path.
- Any world / pipeline rebuild.

## Anti-goals

- A change in the kept-cut set or any floor: `EXPECTED = 15`, `DROPPED`, deck seats (`SEATS`) and every other assertion
  in `tests/test_road_underpass.py` stay as they are, unedited.

## Approaches considered

- **Scope: the whole of #1057 in one change** — rejected: the dropped sites need per-site design decisions, Hebelweg's
  cause is unknown, and the wedge fix (finer cut mesh) touches every cut and the build time. Three unrelated risks in one
  size-M issue.
- **Scope: the code / test minors, the rest split out** — chosen: each item is small, pure or test-only, and verifiable
  by the node suite plus two Playwright checks.
- For goal 2, a spatial grid of guards (like `ROAD_GRID`) — rejected: 19 entries, a bbox test is enough.
- For goal 6, restructuring `pass` per arm — rejected: no road violates the assumption today; a failing test is the
  cheaper guard.

## Builder notes

- Pure helpers (`DECK_END_JOIN`, `roadCutMinFloor`, the tie rule, a `guardBox` / box-aware `onBank` / `inGuardBleed`
  if moved to `world.js`) get node tests in `tests/world.test.mjs`, test first.
- For goal 1, add a pure `farEndInSpan(a, [fx, fz], bleed)` to `world.js` (arm-like object `{ pts, t, reach, out?, tail? }`)
  and unit-test: inside the span → true, beyond the span end + bleed → false, more than 0.6 m off the line → false.
- Playwright tests run in the foreground; commit and push before running them.
- No CHANGELOG entry: nothing changes in the game (the CHANGELOG is written for players).

## Acceptance criteria

1. `node --test tests/*.test.mjs` green, including new tests for `DECK_END_JOIN`, `roadCutMinFloor`, the
   `nearbyWaterLevel` tie (both orders) and pond-only cases, `farEndInSpan`, and the guard-box prefilter giving the same
   answers as the unfiltered test on a grid of points around a synthetic guard.
2. `rg -n "<= 0\.5" game.js world.js` shows no deck-end test left as a bare 0.5 literal at the four sites of goal 3.
3. `tests/test_road_underpass.py` unedited except for new tests; all of it green (15 kept, dropped set unchanged,
   seats within tolerance).
4. New Playwright test: `__mm.mixedArmRoads()` returns `[]`.
5. New Playwright test: at every bank-road end of every deck over a kept road cut, the 9-sample surface profile has
   no step > 0.3 m.
6. `tests/test_deck_end_discs.py` green.
