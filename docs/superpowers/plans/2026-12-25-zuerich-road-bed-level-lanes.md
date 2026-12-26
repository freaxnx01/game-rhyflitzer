# Zürich road bed must not bank the lanes it does not treat: implementation plan (#2657)

**Goal:** The road bed of PR#2641 stops tilting drivable lanes that lie level on the raw ground. The seven Niederdorf
lanes of #2657 and three roads of #2658 then read no `roadCrossfall`, and no #1877 gate regresses.

**Spec:** `docs/superpowers/specs/2026-12-25-zuerich-road-bed-level-lanes-design.md` has the root cause, the measurements
and the prototype variants. Read its "Prototype measurements" table before tuning anything.

**Blocked by:** #2656 (deck shadow in the same `roadBedPoints`, re-bakes the same file). Start from main after it merged.

## Global constraints

- **Fix the rule, not the spot.** No coordinates, road ids or per-place branches in `js/` or `tools/`. Road ids and
  coordinates appear only in tests, as measured gates.
- **Do not modify any existing test** to make it pass, the #1877 ten cells and the -3,-23 residue bound included. If
  the gates cannot all be met after 3 tuning attempts, stop and report the measured table, per the base TDD rules.
- Zürich PoC only (`poc/webgpu-zuerich/`, `tests/poc-zuerich-*`). Do not touch Hochrhein code.
- Mesh/ground change: if a Zürich test records ground or geometry keys and they change, re-record them in this PR.
  `tests/test_world_fingerprint.py` is Hochrhein-only and stays untouched.
- Run the bake and the frame-level tests under
  `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0` where available (shared 12 GB box). In CI, run
  them plainly.
- Commit and push after every task.

## Interfaces

- `ROAD_BED` gains `guard: 2` (m past half width where a protected lane's own claim decides alone) and `guardPad: 6`
  (m along the road a bed-made bank protects either way). Keep every existing constant.
- `roadBedPoints(roads, heightAt, lattice, options)`: signature and return shape unchanged. It runs two passes inside.
- New export `bedBankedSegments(road, line, rawAt, gradedAt)` → `boolean[]` per segment of `line` (true = protected).
  It is pure and unit-tested. `rawAt` is the ground as loaded and `gradedAt` the ground with the pass-1 points.

### Task 1: Rule: a lane the bed banks keeps its own carriageway (TDD)

**Files:** `poc/webgpu-zuerich/js/zuerich-road-bed.js`, `tests/poc-zuerich-road-bed.test.mjs`

- [ ] **Write the failing tests** in `tests/poc-zuerich-road-bed.test.mjs`, reusing the file's `LATTICE`,
  `heightOf` and `gradedHeightAt` helpers:

```js
// #2657: a level lane beside a treated hillside street lies inside the street's strip and fade. The street's seat
// changes along the street, and without its own claim the lane took that grade sideways.
const crossOf = (ground, x, z0, z1) => Math.abs(ground(x, z1) - ground(x, z0)) / Math.abs(z1 - z0);

test('roadBedPoints_levelLaneBesideATreatedStreet_staysLevelAcross', () => {
  // the street climbs 0.5 per m across (z) and 0.15 per m along (x): treated. The lane 9 m north of it runs at
  // 45 degrees and lies level across on a ground that is level across its own direction there.
  const ground = (x, z) => (z < 4.5 ? 0.5 * z + 0.15 * x : 2.25 + 0.15 * x + 0.15 * (z - 4.5));
  const street = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  const lane = { id: 2, cls: 'pedestrian', w: 4, pts: [[-20, 9], [20, 49]] };
  const points = roadBedPoints([street, lane], ground, LATTICE);
  const graded = gradedHeightAt(ground, LATTICE, points);
  for (const t of [4, 8, 12]) {
    const [cx, cz] = [-20 + t * Math.SQRT1_2, 9 + t * Math.SQRT1_2];
    const [nx, nz] = [-Math.SQRT1_2 * 2, Math.SQRT1_2 * 2];
    const across = Math.abs(graded(cx + nx, cz + nz) - graded(cx - nx, cz - nz)) / 4;
    const before = Math.abs(ground(cx + nx, cz + nz) - ground(cx - nx, cz - nz)) / 4;
    assert.ok(before <= 0.1, `the lane lies level on the raw ground at t ${t} (${before.toFixed(2)})`);
    assert.ok(across <= 0.1, `the bed leaves the lane level at t ${t}: ${across.toFixed(2)} per m`);
  }
});

test('roadBedPoints_levelLaneBesideATreatedStreet_streetStillLevelled', () => {
  const ground = (x, z) => 0.5 * z;
  const street = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  const lane = { id: 2, cls: 'pedestrian', w: 4, pts: [[-40, 14], [40, 14]] };
  const points = roadBedPoints([street, lane], ground, LATTICE);
  const graded = gradedHeightAt(ground, LATTICE, points);
  assert.equal(graded(20, 2.5) - graded(20, -2.5), 0, 'the treated street is level across as before');
});

test('bedBankedSegments_bankOnlyOnTheGradedGround_isProtected', () => {
  const line = [[0, 0], [2, 0], [4, 0], [6, 0], [8, 0]];
  const road = { id: 3, cls: 'pedestrian', w: 4, pts: [[0, 0], [8, 0]] };
  const flat = () => 0;
  const tilted = (x, z) => (x >= 4 ? 0.3 * z : 0);
  const protectedSegments = bedBankedSegments(road, line, flat, tilted);
  assert.ok(protectedSegments.some(Boolean), 'the bed-made bank is protected');
  assert.deepEqual(bedBankedSegments(road, line, tilted, tilted), line.map(() => false), 'a raw bank is not');
});

test('bedBankedSegments_nearTheRoadsOwnTreatedStretch_isNotProtected', () => {
  // a road whose raw ground banks over ROAD_BED.hot on part of its run: the bank its own terrace makes next to that
  // stretch is its own transition (the -3,-23 residue of #1877), not a neighbour's
  const line = Array.from({ length: 21 }, (_, k) => [k * 2, 0]);
  const road = { id: 4, cls: 'tertiary', w: 7, pts: [[0, 0], [40, 0]] };
  const raw = (x, z) => (x <= 10 ? 0.3 * z : 0);
  const graded = (x, z) => (x <= 20 ? 0.3 * z : 0);
  const flags = bedBankedSegments(road, line, raw, graded);
  line.forEach(([x], k) => { if (x <= 10 + ROAD_BED.pad) assert.equal(flags[k], false, `segment at x ${x}`); });
});
```

  Import `bedBankedSegments` next to `ROAD_BED, roadBedPoints, roadBedSkipped`.
- [ ] **Run** `node --test tests/poc-zuerich-road-bed.test.mjs`. Expect the new tests RED: the missing export, and
  the lane banked by the street's fade.
- [ ] **Implement** in `zuerich-road-bed.js`, as the spec's Design 1–4 describe:
  - Split the body of `roadBedPoints` into `claimsOf(roads, heightAt, lattice, options, protect)`, which returns the
    claim map (pass 1: `protect` empty), and `pointsOf(claim, heightAt)`, which runs the blend. Keep functions
    ≤ 20 lines where practical, and use guard clauses.
  - `bedBankedSegments(road, line, rawAt, gradedAt)`: a sample is banked by the bed when the crossfall on `gradedAt`
    is over `THRESHOLDS.crossfall` (import from `zuerich-patrol-checks.js` only if that adds no import cycle;
    otherwise add `ROAD_BED.flat: 0.1` with a comment naming the threshold it mirrors) and the crossfall on `rawAt` is
    not. Flag the segments within `ROAD_BED.guardPad` of such a sample, except those within `ROAD_BED.pad` of a sample
    where `rawAt` banks over `ROAD_BED.hot`. Reuse the crossfall measure of `treatedSegments`: extract it as
    `crossfallAt(line, i, half, ground)` and use it in both places.
  - Pass 2: protected segments add keep claims (`keep: true`, `half`, `hold`). Under half width + `guard` they hold
    `heightAt`. From there out to the hold they fade linearly back to the other claims' height. Treated claims also
    carry `half` and `hold`.
  - Blend: the nearest claim being a keep claim within its `half + guard` is taken alone, unless the second claim lies
    within its own road's `half` (then blend as today). Keep claims do not count towards `maxMove`/`roadBedSkipped`.
  - Update the file's header comment with a short #2657 paragraph: why untreated lanes need a claim.
- [ ] **Run** `node --test tests/poc-zuerich-road-bed.test.mjs`. All tests GREEN, the 20 existing ones included.

### Task 2: Frame-level gates on the committed data (red first)

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`

- [ ] **Add the failing tests**, reusing the file's `frameWith`, `deepest`, `railBed` and `DATA`:

```js
// #2657: the bed of #1877 banked level Altstadt lanes through its neighbours' strips and fades (measured 2026-12-25:
// none of these read banked on the bed-less ground). 1363595322 (#2658) is a real 0.11 slope and is not listed.
const LEVEL_LANES = [1061199623, 1067548671, 12292885, 332455391, 50290646, 64442901, 662090605, 136617340, 332455394,
  332455384];
// the issue's four sinking spots in the Niederdorf (patrol run 2026-12-25)
const LANE_SPOTS = [
  { id: 'a', x: 91.5, z: -83 }, { id: 'b', x: 78.7, z: -68.8 }, { id: 'c', x: 96.4, z: -32.2 }, { id: 'd', x: 97.9, z: -43.4 }
];

function allGroundRoads(view) {
  const seen = new Map();
  for (const id of Object.keys(frame.tiles)) {
    for (const road of view.tile(id)?.data?.roads ?? []) if (!seen.has(road.id)) seen.set(road.id, road);
  }
  return [...seen.values()];
}

test('roadCrossfall_levelLanes_noFindingWithTheCommittedBed', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const view = frameWith(railBed.points, readJson('road-bed.json').points);
  const roads = allGroundRoads(view);
  const found = LEVEL_LANES.map((id) => {
    const road = roads.find((r) => r.id === id);
    assert.ok(road, `road ${id} is in the frame`);
    return checkRoadCrossfall(road, view.heightAt);
  }).filter(Boolean);
  assert.deepEqual(found.map((f) => `${f.id} ${f.value.toFixed(2)}`), []);
});

test('roadCrossfall_frameWide_noMoreThanBeforeAndNoneMadeByTheBed', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const withBed = frameWith(railBed.points, readJson('road-bed.json').points);
  const without = frameWith(railBed.points, []);
  const roads = allGroundRoads(withBed);
  const findings = roads.map((road) => checkRoadCrossfall(road, withBed.heightAt)).filter(Boolean);
  assert.ok(findings.length <= 972, `${findings.length} roadCrossfall findings (972 before #2657)`);
  const madeByBed = findings.filter((f) => !checkRoadCrossfall(roads.find((r) => `roadCrossfall:${r.id}` === f.id), without.heightAt));
  // findings the bed itself makes (clean on the bed-less ground): a ratchet at the count this PR reaches, measured
  // numbers before/after in MADE_BY_BED_MAX's comment
  assert.ok(madeByBed.length <= MADE_BY_BED_MAX, `${madeByBed.length} findings made by the bed: ${madeByBed.slice(0, 10).map((f) => f.id).join(', ')}`);
});

test('laneSpots_withCommittedRoadBed_areWithinSinking', () => {
  const view = frameWith(railBed.points, readJson('road-bed.json').points);
  for (const spot of LANE_SPOTS) {
    const depth = deepest(view, spot);
    assert.ok(depth <= THRESHOLDS.sinking, `spot ${spot.id} at ${spot.x}, ${spot.z}: ${depth.toFixed(2)} m under the drawn ground`);
  }
});
```

  Define `const MADE_BY_BED_MAX` above the test. First run it against today's bed and note the count it prints. Then
  set the constant to the count the new bake reaches in Task 3, which must be lower, and keep the measured
  before/after numbers in the comment. If `frameWith`'s view has no `tile(id)` for an unloaded id, skip it (the
  existing tests guard the same way).
- [ ] **Run** `node --test tests/poc-zuerich-road-bed-data.test.mjs`. The new tests are RED on today's bed (the
  committed bed reads 0.15–0.27 on the lanes and 0.31–0.34 m at the spots). `roadBedJson_isTheRebuildFromTheCommittedTiles`
  is RED as well, because the rule changed and the file is not re-baked yet.

### Task 3: Re-bake and tune against the gates

**Files:** `poc/webgpu-zuerich/data/road-bed.json`, `poc/webgpu-zuerich/js/zuerich-road-bed.js`, `tests/poc-zuerich-road-bed-data.test.mjs`

- [ ] `node poc/webgpu-zuerich/tools/road-bed.mjs` (about 3.5 min with two passes). It prints points and skipped roads.
- [ ] `node --test tests/poc-zuerich-road-bed-data.test.mjs tests/poc-zuerich-road-bed.test.mjs`. Every test must be
  green: the ten #1877 cells, the -3,-23 residue, water, Limmat, cuttings, and the new gates.
- [ ] If a gate fails, change **one** constant (`guard`, `guardPad`, the keep fade width) for the failure you measured,
  re-bake and re-run. The spec's variant table shows which knob moved which cell. After 3 attempts without all green,
  stop: commit what you have, and report the measured table (cells, spots, frame counts) in the PR body as a draft.
- [ ] Set `MADE_BY_BED_MAX` (Task 2) to the reached count and write the measured numbers into its comment.
- [ ] Commit the re-baked file with the rule. They must stay in step, or `roadBedJson_isTheRebuildFromTheCommittedTiles`
  fails.

### Task 4: Docs, changelog, proposed patrol kind

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] README road-bed section: add one paragraph on the second pass: a stretch the first pass banks where the raw
  ground lies level keeps its own carriageway, and why (#2657, the Niederdorf lanes).
- [ ] README Patrol table: add a **proposed** row `bedMadeBank` ('Bett kippt Gasse'): a `roadCrossfall` finding whose
  road reads under `THRESHOLDS.crossfall` on the bed-less ground. Threshold 0.1, source #2657. Mark it proposed, not
  wired.
- [ ] CHANGELOG `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, for the player:
  "The narrow **Niederdorf lanes** no longer tilt sideways towards a house wall: the car stays **upright** and no longer
  sinks into the ground there."

### Task 5: Verification

**Files:** none (verification only)

- [ ] `node --test tests/poc-zuerich-*.test.mjs`: all green (1,437+ tests).
- [ ] `git diff --stat origin/main`: only the files of Tasks 1–4. No Hochrhein file, nothing outside
  `poc/webgpu-zuerich/` and `tests/poc-zuerich-road-bed*.test.mjs`.
- [ ] PR body: the before/after table (lanes, #2658 roads, four spots, frame-wide count, made-by-bed count). Note that
  the patrol re-run needs the GPU browser, and that the anomaly fingerprints of #2657 (and the three of #2658) get
  resolved after merge.
