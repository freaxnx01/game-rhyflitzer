# Dropped road-underpass sites: Gartenstrasse and Lohgerbe (#1613) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the two road-underpass sites that #1044 still drops work in the game:

- **Gartenstrasse:** becomes a kept TLM road cut, because a foot bridge no longer caps it.
- **Lohgerbe:** its ramp deck is seated on the flat roof it ends in, so it clears the road with no cut.

**Architecture:** Three pure helpers in `world.js` (`FOOT_CLS`, `pointInRing`, `roofSeat`) are unit-tested with
`node --test`. `game.js` uses them in two places:

- `buildCuts`: foot-bridge deck ids join the `skip` set of road cuts only.
- `seatGenericEnds`: a free service-deck end inside a flat-roof building is seated at the roof top.

The Playwright suite `tests/test_road_underpass.py` pins the new kept / dropped sets.

**Tech Stack:** Vanilla JS ES modules, `node --test`, pytest + Playwright (swiftshader).

**Spec:** `docs/superpowers/specs/2026-12-11-road-underpass-dropped-sites-design.md`

## Global Constraints

- **`FOOT_CLS`** = `path`, `footway`, `cycleway`, `bridleway`, `steps`, `pedestrian`.
- **Roof seat:** only for decks with `cls === 'service'`, at an end that joins no road (`roadsFrom(end)` is empty), inside
  a building with `roof === 'flat'`. The seat is `terrainH(end) + building.h`, and the same value in both seat passes.
- **Rail cuts keep their network unchanged.** Only road cuts (the `buildCuts` road loop) skip foot bridges.
- **Headroom bound for the two Gartenstrasse crossings:** `TLM_CLEAR_MIN - 0.05 = 2.95`. Every other crossing stays
  at `4.45`.
- **Unchanged:**
  - the 15 kept cuts (floors, arms, walls);
  - `SEATS` (`tests/test_road_underpass.py:14-20`);
  - Lohgerbe's west seat h0 ≈ 6.28 (±0.1);
  - Werderstraße: `cutDepth == 0`.
- **Lohgerbe headroom:** no Lohgerbe floor below the water bound (−0.49), and no Lohgerbe cut at all. The deck surface
  over the road − 1.2 − the road surface must be ≥ 4.45.
- **Test runs:** Playwright tests run in the foreground. Commit and push before running them.
- **No build / pipeline / world-file changes.**

## Review Focus

- **Another deck matches the roof rule:** a service deck elsewhere whose free end lies in a flat-roof building jumps
  to the roof. Task 2 lists every deck the rule seats (`__mm.roofSeats()`) and pins the set.
- **A footbridge end left hanging over the lowered road:** a step > 0.3 m between the footbridge surface and the
  ground at its ends. Task 3 asserts it.
- **Kept cuts drifting:** skipping foot bridges changes another road cut's network. Task 3 keeps the existing
  per-site assertions (`SEATS`, the 15 old kept crossings still present with `depth > 0`).
- **Trough walls across the footbridge:** a road-cut wall standing in w138786586's corridor. Task 3 asserts there is
  none.
- **Seat passes disagree:** the first pass (`terrainH`) and the second (`roadTopH`) give different roof seats. Task 2
  pins h1 against the expected roof value.

---

### Task 1: Pure helpers `FOOT_CLS`, `pointInRing`, `roofSeat`

**Files:** `world.js`, `tests/world.test.mjs`

**Interfaces:**
- Produces: `export const FOOT_CLS: Set<string>`; `export function pointInRing(ring: [x,z][], x, z): boolean` (even–odd);
  `export function roofSeat(buildings: {ring, roof, h}[], x, z): number | null`. `roofSeat` returns the `h` of the
  first `roof === 'flat'` building whose `ring` contains the point, else `null`.

- [ ] **Step 1: Write the failing tests** in `tests/world.test.mjs`, importing the three names from `../world.js`:

```js
test('FOOT_CLS_PathClasses_AreFootBridges', () => {
  for (const c of ['path', 'footway', 'cycleway', 'bridleway', 'steps', 'pedestrian']) assert.ok(FOOT_CLS.has(c), c);
  for (const c of ['service', 'residential', 'motorway', 'track']) assert.ok(!FOOT_CLS.has(c), c);
});
test('pointInRing_SquareAndConcave_EvenOdd', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(pointInRing(sq, 5, 5), true);
  assert.equal(pointInRing(sq, 11, 5), false);
  const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  assert.equal(pointInRing(L, 2, 8), true);
  assert.equal(pointInRing(L, 8, 8), false);
});
test('roofSeat_FlatRoofContainsPoint_ReturnsHeight', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(roofSeat([{ ring: sq, roof: 'flat', h: 7.3 }], 5, 5), 7.3);
  assert.equal(roofSeat([{ ring: sq, roof: 'gabled', h: 7.3 }], 5, 5), null);
  assert.equal(roofSeat([{ ring: sq, roof: 'flat', h: 7.3 }], 15, 5), null);
  assert.equal(roofSeat([], 5, 5), null);
});
```

- [ ] **Step 2: Run** `node --test tests/world.test.mjs`. Expected: FAIL (the imports do not exist).
- [ ] **Step 3: Implement** the three exports in `world.js`, next to `ROAD_UNDERPASS` (`world.js:229`), each with a
  one-line `// #1613:` comment.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`. Expected: all PASS.
- [ ] **Step 5: Commit:** `git commit -am "feat(world): foot-bridge classes and flat-roof seat helpers (#1613)"`

### Task 2: Lohgerbe — seat a free service-deck end on the flat roof it ends in

**Files:** `game.js`, `tests/test_road_underpass.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `roofSeat`, `pointInRing` from Task 1.
- Produces: a `window.__mm.roofSeats()` debug hook returning `[{ id, end: 0|1, h, roof }]` for every deck end the
  rule seated. `roof` is the building's `h`.

- [ ] **Step 1: Write the failing test.** Replace `test_lohgerbe_stays_as_it_was` with
  `test_lohgerbe_ramp_clears_the_road`. Drop the `LOHGERBE` entry `(162941411, 162987100)` from `DROPPED`, and keep
  the `WERDER` / `along` sampling as is. Assertions:
  - `roofSeats` has `[(s["id"], s["end"]) for s in roofSeats] == [(162987100, 1)]`. If the probe in Step 4 lists
    more decks, stop and report them on the issue instead of pinning them blindly.
  - The `genericBridges()` entry for 162987100 has `abs(h0 - 6.28) <= 0.1` and `h1 >= 10.5`. The ground at its east
    end is ≈ 3.76 and the roof `h` is 7.3, so expect ≈ 11.06.
  - The deck surface over Lohgerbe is `ground(-1550.0, -324.2, 1e4)`. That value − 1.2 − `ground(-1550.0, -324.2, 4.5)`
    (the road) is ≥ 4.45.
  - Driving on Lohgerbe through the crossing stays low: `max(ground(x, z, 5) for x, z along w162941411 ±15 m of
    LOHGERBE) <= 4.2`. Today it peaks at 4.47 at (-1551.2, -323.1), on the deck.
  - `cutDepth(*LOHGERBE) < 1.0` and `max(cutDepth over the Werderstraße samples) == 0`, as today.
  - `not [c for c in roadCrossings() if near(c, LOHGERBE) and c["depth"] > 0]`: no cut there.

- [ ] **Step 2: Run it.** Commit and push first, then run
  `pytest tests/test_road_underpass.py::test_lohgerbe_ramp_clears_the_road -v` in the foreground with
  `timeout` ≥ 600 s. Expected: FAIL (`roofSeats` is not defined, and h1 is 3.76).
- [ ] **Step 3: Implement.** In `seatGenericEnds` (`game.js:618-627`), replace the `if (!roads.length) continue;`
  branch. When there are no roads, `b.r.cls === 'service'` and `roofSeat(L.buildings, ...end)` is non-null:
  - set `b['h' + k] = terrainH(end[0], end[1]) + roof` and `b['seat' + k] = false`;
  - record `{ id: b.r.id, end: k, h: b['h' + k], roof }` once in a module-level `ROOF_SEATS` (dedupe across the two
    passes);
  - then `continue`.

  Use `terrainH` in both passes, not `surf`. Add `window.__mm.roofSeats = () => ROOF_SEATS` next to
  `__mm.genericBridges` (`game.js:6497`). Check that `L.buildings` items carry `ring` / `roof` / `h` in the layout
  (`world.js:147`). If the ring sits under another key, read that key.
- [ ] **Step 4: Run** the Step 2 test, then the full `tests/test_road_underpass.py` and `tests/test_deck_end_discs.py`.
  Expected: PASS, with `SEATS` unchanged. `test_capped_crossings_are_dropped` still passes for the two Gartenstrasse
  entries.
- [ ] **Step 5: CHANGELOG.** Add an entry under `## [Unreleased]` → `### Fixed`, timestamped with
  `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<ts>` In **Bad Säckingen** the ramp from Werderstraße now climbs to the **rooftop parking** instead of blocking **Lohgerbe**.``
- [ ] **Step 6: Commit and push:** `git commit -am "fix(world): Lohgerbe ramp seats on its flat roof (#1613)" && git push`

### Task 3: Gartenstrasse — foot bridges no longer cap a road cut

**Files:** `game.js`, `tests/test_road_underpass.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `FOOT_CLS` from Task 1.
- Produces: none for later tasks.

- [ ] **Step 1: Write the failing tests** in `tests/test_road_underpass.py`:
  - Remove both Gartenstrasse entries from `DROPPED`, which leaves `DROPPED` empty. Keep
    `test_capped_crossings_are_dropped` running over the now-empty dict. Add `assert not DROPPED or ...` only if the
    loop needs it, and leave a comment that #1613 emptied it.
  - Add `GARTEN = {107186377: (3908.5, 4036.9), 107186388: (3913.7, 4024.3)}` and `MEASURED_LOW = {107186377: 2.95, 107186388: 2.95}`.
    The comment cites #1196: TLM_CLEAR_MIN − 0.05, the measured road under a ~3 m A3 underpass.
  - In `test_every_road_underpass_has_headroom`, replace the 4.45 literal in both clearance assertions with
    `bound(c)`, where `bound(c) = MEASURED_LOW[c["deckId"]] if c["deckId"] in GARTEN and near(c, GARTEN[c["deckId"]]) else 4.45`.
  - Set `EXPECTED` to the number of `depth > 0` records the run reports: 15 plus the Gartenstrasse crossings cut
    deeper than 0. Pin it with a comment saying which crossing is at depth 0, if any.
  - New `test_gartenstrasse_underpass`:
    - Each `GARTEN` crossing appears in `roadCrossings()` near its point, with `capped` falsy, `tlm` true and
      `clearance >= 2.95`.
    - Footbridge w138786586: at both its ends, sample `ground(x, z, 1e4)` at s = −3…+3 m (1 m steps) along the
      footbridge direction through the end. Every neighbouring step is ≤ 0.3 m.
    - No `roadWalls()` piece whose end lies within `1.5 + 1.0` m of the footbridge polyline (`dseg`, hw 1.5 +
      margin 1).
    - The 15 old kept crossings are still present with `depth > 0`. Collect `(roadId, deckId)` from a pre-change
      run, as a literal set with a comment.
- [ ] **Step 2: Commit, push and run** `pytest tests/test_road_underpass.py -v` in the foreground. Expected: the new
  and changed assertions FAIL (no Gartenstrasse records).
- [ ] **Step 3: Implement.** In `buildCuts`' road loop (`game.js:967-971`), add the ids of every `L.roads` entry with
  `bridge && FOOT_CLS.has(cls)` to the `skip` set passed to `makeCut`. Build that list once before the loop. Do not
  touch the rail `makeCut(c)` call (`game.js:961`).
- [ ] **Step 4: Run** the suite. If the footbridge step test fails, the footbridge end did not follow the lowered road.
  `roadsFrom` (`game.js:578`) only matches road ends, so fix it in the second seat pass (`game.js:2552`):
  - seat that foot-bridge end on `roadTopH(end)` when the end lies within `hw + UNDERPASS.margin` of a road-cut arm's
    polyline (`ROAD_CUTS` arms);
  - leave every other foot bridge alone.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs`, `pytest tests/test_road_underpass.py tests/test_deck_end_discs.py tests/test_underpass.py -v`
  in the foreground. Expected: all PASS.
- [ ] **Step 6: CHANGELOG.** Under `### Fixed`:
  ``- `<ts>` The **Gartenstrasse** underpass under the **A3** gets its trough walls and deck like the other A3 underpasses.``
- [ ] **Step 7: Commit and push:** `git commit -am "fix(world): Gartenstrasse underpass kept, foot bridges no longer cap road cuts (#1613)" && git push`

### Task 4: Final check

**Files:** none (verification only)

- [ ] **Step 1:** Load the game headless and confirm the console prints **no** `road underpass at Gartenstrasse` or
  `at Lohgerbe` `capped` warning.
- [ ] **Step 2:** Run `node --test tests/*.test.mjs` and the three Playwright files from Task 3 Step 5 once more, in
  the foreground. Expected: all green.
