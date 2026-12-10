# Rütistrasse A3 decks keep their seats (#1363) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_road_underpass.py::test_deck_seats_stay` green on main again. Only unmeasured twin pairs that actually stand apart are leveled by #1328's `matchTwinDecks`/`shareTwinEnds`.

**Architecture:** One gate in `game.js`. `matchTwinDecks` reads each deck end's first-pass top on `terrainH`, the same `seatEnd` read that `seatGenericEnds` does, now in a shared helper. A pair whose larger end gap is ≤ `TWIN_SEAT_GAP` (0.3 m) gets no bank ramp and no shared fit, so it is seated as before #1328. The decks over the Kaistenbergstrasse (gap 1.42 m) and w49207824/w49207826 (gap 0.39 m) stay leveled as on main. The Rütistrasse pair (gap 0.21 m) is not leveled.

**Tech Stack:** Vanilla JS (`game.js`, buildless), pytest + Playwright (SwiftShader).

**Spec:** `docs/superpowers/specs/2026-12-10-rutistrasse-twin-seats-design.md`

## Global Constraints

- Buildless browser game: no new packages, no bundler.
- Never edit `test_deck_seats_stay` or `SEATS` in `tests/test_road_underpass.py` to make it green. Only *add* the new test.
- `TWIN_SEAT_GAP = 0.3` (m). Don't tune it to make a test pass. If the live gaps differ from the spec table by more than 0.05 m, stop and report.
- Run Playwright tests in the foreground (they take ~3–5 min each). Commit and push the branch before the slow verification.
- CHANGELOG: entry under `[Unreleased]` → `### Fixed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, written for the player.

## Review Focus

- **A twin pair where one deck end has no continuing road.** `endSeat` returns `null`, and `endTop` must fall back to `surf(end) + DECK_OFFSET`, the value `fillBridgeHeights` would give. It must not throw or yield `NaN`, or the gap would compare false and silently skip leveling. Covered by the new test asserting every pair's `gap` is two finite numbers.
- **Seats of untouched decks changing through the `seatGenericEnds` refactor.** The `SEATS` baseline in `test_deck_seats_stay` covers seven decks. `tests/test_kaistenberg_decks.py` covers the leveled pair.
- **`shareTwinEnds` iterating the pair from the other side** (`DECK_TWINS` has both `d → o` and `o → d`). The gate must check both `d` and `o` in `LEVELLED_TWINS`.

---

### Task 1: Gate twin leveling on the first-pass end gap

**Files:**
- Modify: `game.js:616-630` (`seatGenericEnds`: extract the per-end seat read)
- Modify: `game.js:631-645` (`shareTwinEnds`: fit only levelled pairs, and update its comment)
- Modify: `game.js:869-882` (`TWIN_MATCH_MAX` line, `matchTwinDecks`: the gate, and update the #1328 comment above it)
- Modify: `game.js:6159` (`window.__mm.deckTwins`: add `levelled`, `gap`)
- Modify: `CHANGELOG.md`
- Test: `tests/test_road_underpass.py` (add one test; `test_deck_seats_stay` is red now and must turn green with no edits)

**Interfaces:**
- Consumes (existing): `roadsFrom(end, seen) -> [{ r, pts }]`, `seatEnd(samples) -> { h, reach }`, `sampleH`, `cutPolyline`, `END_SEAT`, `DECK_OFFSET` (0.3), `terrainH`, `OSM_BRIDGES`, `DECK_TWINS`, `TWIN_MATCHED`.
- Produces:
  - `endSeat(b, k, surf) -> { h: number, reach: number } | null`: the lowest seat over the roads leaving bridge `b`'s end `k` (0 = start, 1 = end), or `null` when none leaves it. This is exactly the expression now inline at `game.js:623-624`.
  - `endTop(b, k, surf) -> number`: the end's interior surface, as `shareTwinEnds`' `top` defines it. It is `seat.h` when `seat.reach > 0`, `seat.h + DECK_OFFSET` when it is not, and `surf(x, z) + DECK_OFFSET` at the end point when `endSeat` is `null`.
  - `const TWIN_SEAT_GAP = 0.3`, `LEVELLED_TWINS = new Set()` (deck road objects `r`), `TWIN_GAPS = new Map()` (deck road `r` → `[gap0, gap1]`). These sit next to `TWIN_MATCH_MAX`.
  - `__mm.deckTwins()` entries gain `levelled: boolean` and `gap: [number, number] | null`.

- [ ] **Step 1: Write the failing test** (append to `tests/test_road_underpass.py`, after `test_deck_seats_stay`)

```python
KAISTENBERG_TWINS, STEIN_TWINS, RUTI_TWINS = (4985554, 4985555), (49207824, 49207826), (51687867, 51688069)


@needs_world
def test_only_twin_pairs_apart_are_levelled(server):
    """#1363: #1328 levels an unmeasured twin pair only where its decks stand apart (first-pass end gap > 0.3 m);
    the Rütistrasse pair met within 0.21 m and keeps its measured seats."""
    tw = run(server, lambda page: page.evaluate("() => window.__mm.deckTwins()"))
    pairs = {tuple(sorted((t["a"], t["b"]))): t for t in tw}
    print({k: (t["levelled"], t["gap"]) for k, t in pairs.items()})
    for key in (KAISTENBERG_TWINS, STEIN_TWINS, RUTI_TWINS):
        g = pairs[key]["gap"]
        assert g is not None and len(g) == 2 and all(math.isfinite(v) for v in g), (key, g)
    assert pairs[KAISTENBERG_TWINS]["levelled"] and max(pairs[KAISTENBERG_TWINS]["gap"]) > 1.0, pairs[KAISTENBERG_TWINS]
    assert pairs[STEIN_TWINS]["levelled"] and max(pairs[STEIN_TWINS]["gap"]) > 0.3, pairs[STEIN_TWINS]
    assert not pairs[RUTI_TWINS]["levelled"] and max(pairs[RUTI_TWINS]["gap"]) <= 0.3, pairs[RUTI_TWINS]
    assert pairs[RUTI_TWINS]["matched"] == [], pairs[RUTI_TWINS]   # no bank road ramped for it
```

- [ ] **Step 2: Run it and the red test to verify both fail**

Run: `python -m pytest "tests/test_road_underpass.py::test_only_twin_pairs_apart_are_levelled" "tests/test_road_underpass.py::test_deck_seats_stay" -s -v`
Expected: the new test fails with `KeyError: 'levelled'` (or `'gap'`). `test_deck_seats_stay` fails with `51687867: ((21.797…, 21.883…), (21.5, 21.21))` and `51688069: ((21.883…, 21.800…), (21.1, 21.49))`.

- [ ] **Step 3: Extract `endSeat` / `endTop` and use `endSeat` in `seatGenericEnds`**

`seatGenericEnds` keeps its behaviour. When `endSeat` returns `null` it still `continue`s (keeps `fillBridgeHeights`' height). Otherwise it sets `seat`/`reach`/`h` and the grid segment exactly as now.

- [ ] **Step 4: Gate in `matchTwinDecks`**

Before the existing `for (const ka of [0, 1])` ramp loop, for the pair `(a, o)`: get their bridges `A = OSM_BRIDGES.find((b) => b.r === a)` and `O = OSM_BRIDGES.find((b) => b.r === o)`. For each `ka`, take the nearest end `kb` of `o` (the same pairing expression the ramp loop uses). Set `gap[ka] = Math.abs(endTop(A, ka, terrainH) - endTop(O, kb, terrainH))`. Store `TWIN_GAPS.set(a, gap)` and `TWIN_GAPS.set(o, gap)`. If `Math.max(...gap) <= TWIN_SEAT_GAP`, run `done.add(a)` and `continue`, so there is no ramp. Otherwise `LEVELLED_TWINS.add(a)`, `LEVELLED_TWINS.add(o)`, and ramp as now. If `A` or `O` is missing, keep today's behaviour (ramp, levelled).

Comment, in the file's style: `#1363` — the Rütistrasse pair (w51687867/w51688069) met within 0.21 m before #1328. Leveling it raised both bank roads 0.31 m and stood its decks 0.3–0.8 m over their measured seats, tilted the wrong way.

- [ ] **Step 5: Gate in `shareTwinEnds`**

Add `!(LEVELLED_TWINS.has(d) || LEVELLED_TWINS.has(o))` to the existing skip condition. `shareTwinEnds` runs in both seat passes, and `LEVELLED_TWINS` is filled once, by `matchTwinDecks` (`game.js:890`), before the first pass (`fillBridgeHeights`).

- [ ] **Step 6: Debug hook**

In `window.__mm.deckTwins`, add `levelled: LEVELLED_TWINS.has(d) || LEVELLED_TWINS.has(o)` and `gap: TWIN_GAPS.get(d) ?? null` to each entry.

- [ ] **Step 7: CHANGELOG** under `[Unreleased]` → `### Fixed`

Example: ``- `<timestamp>` The two **A3 bridges** over the **Rütistrasse** in Stein sit on their real height again instead of up to 0.8 m too high.``

- [ ] **Step 8: Commit and push the branch** (before the slow run)

```bash
git add game.js tests/test_road_underpass.py CHANGELOG.md
git commit -m "fix(world): level only A3 twin decks that stand apart, Rütistrasse keeps its seats (#1363)"
git push -u origin HEAD
```

- [ ] **Step 9: Run the tests that prove it** (foreground, generous timeout)

Run: `python -m pytest tests/test_road_underpass.py::test_only_twin_pairs_apart_are_levelled tests/test_road_underpass.py::test_deck_seats_stay tests/test_kaistenberg_decks.py -s -v`
Expected: 3 passed. The printed gaps are about Kaistenberg `[1.42, 0.55]`, w49207824 `[0.11, 0.39]`, Rütistrasse `[0.09, 0.21]` (±0.05; otherwise stop and report). The seats of w51687867/w51688069 are about (21.51, 21.23) / (21.10, 21.49).

- [ ] **Step 10: Run the rest of `tests/test_road_underpass.py`**

Run: `python -m pytest tests/test_road_underpass.py -v`
Expected: no test that passes on main fails. `test_every_road_underpass_has_headroom` (#1216) and `test_rutistrasse_stays_level_under_the_a3` (#1291) were red before #1328. If they are red, run them on `main` too. The same failure with the same numbers there means they are not caused by this change: say so in the PR and leave them.
