# Zürich road bed under bridge decks (#2656) Implementation Plan

**Goal:** The road bed stops moving the ground under baked bridge decks and at their ends. This fixes the helix-ramp
`bridgeStep`, `pierTilt` and car findings of #2656 and the same pattern across the frame (19 → 82 `bridgeStep`).

**Architecture:** This is a rule change in `roadBedPoints` (`poc/webgpu-zuerich/js/zuerich-road-bed.js`): a deck
shadow (end zone untouched, deck proper capped at `deck - deckClear`). The tool passes
the tiles' baked pieces. Only `data/road-bed.json` is re-baked; tiles, decks and piers stay as they are.

**Spec:** `docs/superpowers/specs/2026-12-25-zuerich-road-bed-under-decks-design.md`

## Global constraints

- **Fix the rule, not the spot.** No coordinate, road id or tile id in `js/`. Ids appear only in tests, as pins.
- Zürich PoC only (`poc/webgpu-zuerich/`, `tests/poc-zuerich-*`). No Hochrhein code.
- Geometry changes ship their re-bake in the same PR. Zürich has no `test_world_fingerprint` baseline (that test is
  Hochrhein only). The gate is `roadBedJson_isTheRebuildFromTheCommittedTiles`, so commit the re-baked `data/road-bed.json`.
- Never edit a test to make it green. Any number pinned in a test that changes because of this rule gets a comment
  that states the reason (as PR#2654 did for its cutting count).
- Run node jobs that load the whole frame under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Browser checks only in the GPU browser (`PW_CDP_ENDPOINT`), in the foreground. Commit and push before them.

### Task 1: Deck shadow in the rule (TDD)

**Files:** `poc/webgpu-zuerich/js/zuerich-road-bed.js`, `tests/poc-zuerich-road-bed.test.mjs`

- [ ] **Write the failing tests** in `tests/poc-zuerich-road-bed.test.mjs`. Use the file's existing `road`, `slope`,
  `LATTICE` and `heightOf`, plus a hand-made deck that runs beside the street:

```js
// #2656: a low road deck 8 m on the valley side of the street (ground -4 m there), along it, flat at -2.5 m: the
// street's fade raises that ground towards its seat (0 m), which is what lifted the ground under the Urania helix
const deck = { road: { id: 77, cls: 'service' }, foot: false, hw: 2, pts: [[-24, -8], [24, -8]], len: 48, runs: [0, 48],
  prof: [[0, -2.5], [48, -2.5]] };

test('roadBedPoints_deckProper_neverRaisesGroundIntoDeckClear', () => {
  const points = roadBedPoints([road], slope, LATTICE, { decks: [deck] });
  for (const [x, z, y] of points) {
    if (Math.abs(z + 8) > deck.hw + ROAD_BED.hold || Math.abs(x) > 24 - ROAD_BED.hold) continue;
    assert.ok(y <= Math.max(slope(x, z), -2.5 - ROAD_BED.deckClear) + 1e-9, `${x},${z} raised to ${y} under the deck`);
  }
});

test('roadBedPoints_deckEndZone_isNotMoved', () => {
  const points = roadBedPoints([road], slope, LATTICE, { decks: [deck] });
  for (const [x, z] of points) {
    const nearEnd = [[-24, -8], [24, -8]].some(([ex, ez]) => Math.hypot(x - ex, z - ez) <= LATTICE.step * Math.SQRT2);
    const inZone = Math.abs(z + 8) <= deck.hw + ROAD_BED.hold && Math.abs(x) >= 24 - ROAD_BED.hold;
    assert.ok(!nearEnd && !inZone, `${x},${z} in the deck's end zone was moved`);
  }
});

test('roadBedPoints_withoutDecks_isUnchanged', () => {
  assert.deepEqual(roadBedPoints([road], slope, LATTICE, { decks: [] }), roadBedPoints([road], slope, LATTICE));
});
```

- [ ] Run `node --test tests/poc-zuerich-road-bed.test.mjs`. The first two new tests fail, because the fade raises the
  ground under and at the ends of the deck. Before implementing, check that the street's fade really reaches z = -8 in
  this fixture: `roadBedPoints([road], slope, LATTICE)` has points there above -4. If it does not, move the deck closer
  to the street rather than weakening the assertion.
- [ ] **Implement** in `zuerich-road-bed.js`:
  - `ROAD_BED.deckClear: 2.0`, with a comment that derives it from `SLAB.road` 1.0, `PIER.bedSink` 0.6 and
    `PIER_COLUMN.side` 1.4.
  - `deckShadow(decks, lattice)` returns `Map key -> { cap, end }`. For each piece and each segment, call
    `eachPointNear({ pts: piece.pts, ys: arcLengths(piece.pts) }, k, piece.hw + ROAD_BED.hold, lattice, (i, j, _, t) => …)`.
    Set `end` when `t < piece.runs[0] + ROAD_BED.hold || t > piece.runs[1] - ROAD_BED.hold`. Otherwise
    `cap = profileAlong(piece, t) - ROAD_BED.deckClear`, keeping the lowest cap. Then mark `end` on every lattice
    point within `lattice.step * Math.SQRT2` of each `piece.pts[0]` and `piece.pts[last]`. Import `arcLengths` and
    `profileAlong` from `./zuerich-bridges.js`.
  - In the per-road visit and in the cutting-floor loop: skip `shadow.get(key)?.end`, and otherwise
    `y = Math.min(y, Math.max(ground, cap))` when a cap exists. Compute `move` after the cap.
  - Add `decks = []` to the options destructuring, and extend the JSDoc and the header comment with one line each (#2656).
- [ ] Run `node --test tests/poc-zuerich-road-bed.test.mjs`. All pass, the old tests included.
- [ ] Commit: `fix(poc): Zürich road bed leaves the ground under bridge decks alone (#2656)`

### Task 2: Frame-level tests on the committed data (red first)

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`

- [ ] Add tests that reuse `frameWith(railBed.points, roadBed)`. Build each frame once per test, and load the
  committed `road-bed.json` as the existing tests do:
  - `roadBed_deckEnds_keepTheUngradedGround`: for every road-deck end from `bridgeEnds(view.bridges.pieces,
    roads, view.heightAt)` (`zuerich-patrol-checks.js`; `roads` = the loaded tiles' roads, deduplicated), the
    graded `heightAt` at the end matches the ungraded one within 0.01 m.
  - `roadBed_bridgeStepCount_isNoWorseThanWithoutTheBed`: `checkBridgeEnd` findings with the bed ≤ without it.
  - `roadBed_underDeckProper_raisesNothingIntoDeckClear`: every 2 m along each non-`foot` deck proper (`runs`,
    `ROAD_BED.hold` in from each edge), if the graded ground is above the ungraded one, then
    `graded <= max(ungraded, profileAlong - ROAD_BED.deckClear) + 0.01`.
  - `uraniaHelix_endsAndPiers_areClean` (pins 1098508347 and 24978196): `checkBridgeEnd` is null at both pieces'
    ends, and `checkPier` is null for every pier `bridgeBuffers(pieces, [], view.heightAt).piers` draws for them.
- [ ] Run under the memory cap: `node --test tests/poc-zuerich-road-bed-data.test.mjs`. The new tests fail on the old bake.
- [ ] Commit: `test(poc): road bed keeps the ground under decks (#2656)`

### Task 3: Tool passes the decks; re-bake

**Files:** `poc/webgpu-zuerich/tools/road-bed.mjs`, `poc/webgpu-zuerich/data/road-bed.json`

- [ ] In `bakeRoadBed`, pass `decks: tiles.flatMap((tile) => tile.bridges?.pieces ?? [])` to `roadBedPoints`.
- [ ] Under the memory cap, run `node poc/webgpu-zuerich/tools/road-bed.mjs`. Note the point and skipped counts for
  the PR.
- [ ] Run under the memory cap: `node --test tests/poc-zuerich-road-bed-data.test.mjs tests/poc-zuerich-road-bed.test.mjs`.
  All pass, including Task 2, the ten #1877 cells, the water tests and the crossfall residue.
- [ ] Commit both files: `fix(poc): re-bake the Zürich road bed around bridge decks (#2656)`, then push the branch.

### Task 4: Docs, changelog, proposed patrol kind

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] In the README's road-bed paragraph (search "road bed"), add one or two sentences: decks keep their ground (end zone
  untouched, deck proper at most raised to `deckClear` under the deck), a ground road's seat at a deck joint is the
  deck end's height (#2656).
- [ ] In the README Patrol section, under *Planned kinds*, add the row:
  `| Gelände unter Deck | the drawn ground within 1.6 m under a road deck proper's surface, every 2 m, run-on stretches left out | 3 samples in a row | #2656 (the road bed lifted the ground 1.7 to 3 m under the Urania helix ramps, to 0.8 m over the deck) |`
- [ ] Add a CHANGELOG entry under `[Unreleased]` → `### Fixed`, in German with an `- en:` line, timestamped with
  `TZ=Europe/Zurich date '+%F %H:%M'`. Say what changes for the player: the Urania garage ramp at the Oetenbachgasse
  no longer sits in the ground, and its pillars and ramp ends meet the street, at other ramps too.
- [ ] Commit: `docs(poc): road bed under decks, proposed check Gelände unter Deck (#2656)`

### Task 5: Verification

**Files:** none (verification only)

- [ ] Under the memory cap: `node --test tests/poc-zuerich-road-bed.test.mjs tests/poc-zuerich-road-bed-data.test.mjs
  tests/poc-zuerich-patrol-checks.test.mjs tests/poc-zuerich-bridges.test.mjs tests/poc-zuerich-bridge-steps.test.mjs
  tests/poc-zuerich-bridge-drive.test.mjs tests/poc-zuerich-under-deck.test.mjs`. All pass.
- [ ] Recount frame-wide `bridgeStep` with the new bed (a short node script on `bridgeEnds`/`checkBridgeEnd`, as in
  Task 2) and put before (82) and after in the PR body.
- [ ] GPU browser (`PW_CDP_ENDPOINT` via `direnv exec`), WebGL path. Take one shot of
  `?webgl=1&at=-80,-262,2.631&time=noon` (the helix from the east), one of `?webgl=1&at=-128,-262,0.552&time=noon`
  (the ramp foot) and one of `?webgl=1&at=-125,-250,0.689&time=noon` (the ramp top), and attach them to the PR. Expect
  full-height piers and the ramp foot level with the street. Then run a patrol with `--r 200` around `cx=-100&cz=-240`
  (`tools/patrol_shots.py`, foreground). List in the PR which #2656 fingerprints are gone. Car `fall`/`sinking` on the
  helix should be gone. The follow-ups in the spec remain.
