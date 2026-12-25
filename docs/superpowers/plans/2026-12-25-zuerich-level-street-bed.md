# Zürich road bed: level streets keep their ground (#2658) Implementation Plan

**Goal:** The baked road bed no longer tilts streets that lie level, and treats every street the patrol would report.

**Architecture:** A rule change in `roadBedPoints` (`poc/webgpu-zuerich/js/zuerich-road-bed.js`): untreated stretches give the ground
on their strip back, the more the further the treated road is away. Then a re-bake of `data/road-bed.json`. No runtime change.

**Tech Stack:** plain ES modules, `node --test`. No new package.

**Spec:** `docs/superpowers/specs/2026-12-25-zuerich-level-street-bed-design.md`

## Global Constraints

- **#2656 (PR#2666) must be on `main` first**: it edits the same function and the same baked file. Keep its deck rule intact.
- Fix the rule, not the spot: no coordinate or road id in `js/`. Ids appear only in tests.
- Exact values: `levelFade: 8`, `levelApart: 12`, `levelPiece: 20`, `hot: 0.1`. `THRESHOLDS.crossfall` stays 0.1.
- Never edit an existing test to make it green.
- No browser run in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). Everything here runs in node.
- The bake takes about 2 minutes. Run it in the foreground with a timeout of 10 minutes.

## Review Focus

- A level street directly beside a banked one: a slope between them, no cliff (`..._leavesNoCliff`, #1877's ten cells).
- The bed under bridge decks: #2656's own tests stay green.
- The Limmat's bed: `limmatBed_withCommittedRoadBed_staysUnderTheWater` stays green.
- Cutting floors: a level stretch never overrides one (`floors.has(key)`), #2654's tests stay green.

### Task 1: The rule, test first

**Files:** `poc/webgpu-zuerich/js/zuerich-road-bed.js`, `tests/poc-zuerich-road-bed.test.mjs`

- [ ] **Step 1: Write the failing tests.** Append to `tests/poc-zuerich-road-bed.test.mjs`, and import `THRESHOLDS` from
  `'../poc/webgpu-zuerich/js/zuerich-patrol-checks.js'`:

```js
test('roadBedPoints_levelStreetInANeighboursFade_keepsItsGround', () => {
  // #2658: a street that lies level on its hill claimed no points, so the fade of a banked street up to 45 m away tilted it (the
  // Zürich patrol's 0.12 and 0.18 m per m on ways whose own ground banks by 0.03). It keeps the ground it lies on.
  const banked = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  const level = { id: 2, cls: 'residential', w: 5, pts: [[-40, 28], [40, 28]] };
  const hill = (x, z) => (z < 16 ? 0.5 * z : 8);   // climbs to a terrace at z = 16; the level street lies on it
  const points = roadBedPoints([banked, level], hill, LATTICE);
  assert.equal(heightOf(points, 20, 4), 0, 'the banked street is still levelled');
  const graded = gradedHeightAt(hill, LATTICE, points);
  assert.equal(graded(20, 30.5) - graded(20, 25.5), 0, 'the level street is still level across');
  assert.equal(graded(20, 28), 8, 'and keeps its height');
});

test('roadBedPoints_levelStreetRightBesideABankedOne_leavesNoCliff', () => {
  // #2658: where the two strips touch, the banked street's terrace still pulls the level street's ground (#1877's cell 6,-17:
  // a service way on a 3 m higher terrace; keeping all its ground left a cliff that sank the car 1.4 m)
  const banked = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  const level = { id: 2, cls: 'residential', w: 5, pts: [[-40, 12], [40, 12]] };
  const hill = (x, z) => (z < 8 ? 0.4 * z : 3.2);
  const alone = roadBedPoints([banked], hill, LATTICE);
  const both = roadBedPoints([banked, level], hill, LATTICE);
  assert.equal(heightOf(both, 20, 4), 0, 'the banked strip lies at its seat');
  const [before, after] = [heightOf(alone, 20, 8), heightOf(both, 20, 8)];
  assert.ok(after < 3.2 - 0.5 * (3.2 - before), `the slope beside the strip stays: ${after} (alone ${before})`);
});

test('roadBed_hot_isNoHigherThanThePatrolsThreshold', () => {
  // #2658: a street the patrol reports (over THRESHOLDS.crossfall) must never be one the bed leaves untreated
  assert.ok(ROAD_BED.hot <= THRESHOLDS.crossfall, `${ROAD_BED.hot} <= ${THRESHOLDS.crossfall}`);
});
```

- [ ] **Step 2:** Run `node --test tests/poc-zuerich-road-bed.test.mjs`. Expected: `..._keepsItsGround` and
  `roadBed_hot_...` fail. `..._leavesNoCliff` already passes: it guards against the rejected "nearest strip wins" rule.
- [ ] **Step 3: Constants.** In `ROAD_BED`, replace the `hot` entry and its comment with:

```js
  levelFade: 8,     // m past a level street's hold over which its own ground gives way to a neighbour's fade (#2658)
  levelApart: 12,   // m past the treated road's hold over which a level street's ground gains the say: right beside a banked
                    // street the slope between the two stays, or the strip would end in a cliff (#2658, #1877's cell 6,-17)
  levelPiece: 20,   // m of a level stretch visited in one piece at most
  hot: 0.1,         // m per m of crossfall between the carriageway edges from which a sample is treated: the patrol's own
                    // THRESHOLDS.crossfall (0.1), so no street it reports is left untreated (#2658)
```

- [ ] **Step 4: Helpers.** Add above `terraceAt` (`eachPointNear` and `lateralOf` are already in the file):

```js
// The untreated stretches of a sampled line as straight [from, to] pieces of at most ROAD_BED.levelPiece m.
function levelPieces(line, treated) {
  const pieces = [];
  let from = 0;
  for (let k = 1; k < line.length; k++) {
    if (treated[k]) {
      from = k;
      continue;
    }
    const next = line[k + 1];
    const runsOn = next && !treated[k + 1] && Math.abs(lateralOf(line[from], line[k], next[0], next[1])) < 0.01
      && Math.hypot(next[0] - line[from][0], next[1] - line[from][1]) <= ROAD_BED.levelPiece;
    if (runsOn) continue;
    pieces.push([line[from], line[k]]);
    from = k;
  }
  return pieces;
}

// Per claimed lattice point near a level stretch, how far it lies past that street's hold (0 on the strip), the nearest one.
function levelStrips(level, claim, floors, lattice) {
  const past = new Map();
  for (const { hold, pieces } of level) {
    for (const piece of pieces) {
      eachPointNear({ pts: piece, ys: [0, 0] }, 1, hold + ROAD_BED.levelFade, lattice, (i, j, distance) => {
        const key = `${i},${j}`;
        if (!claim.has(key) || floors.has(key)) return;
        past.set(key, Math.min(past.get(key) ?? Infinity, Math.max(0, distance - hold)));
      });
    }
  }
  return past;
}

// The share of its own ground a point `past` m beyond a level street's hold keeps against the nearest treated road's claim.
function levelShare(past, near) {
  const apart = Math.max(0, Math.min(1, (near.distance - near.hold) / ROAD_BED.levelApart));
  return (1 - past / ROAD_BED.levelFade) * apart;
}
```

- [ ] **Step 5: Wire them into `roadBedPoints`.**
  - Before the road loop: `const level = [];   // #2658: the untreated stretches, { hold, pieces }`
  - Add `hold` to the object `mine.set(key, { … })` stores.
  - At the end of the road loop, after the `put` line (a road over `maxMove` has already left through `continue`):
    `level.push({ hold, pieces: levelPieces(line, treated) });`
  - After the road loop and **before** the cutting-floor loop (so floors never count as claims):
    `const levelPast = levelStrips(level, claim, floors, lattice);`
  - In the final loop, after `y` is known and before `move`:

```js
    const ground = heightAt(near.x, near.z);
    // #2658: a street that lies level on its hill keeps the ground it has against a neighbour's fade
    if (levelPast.has(key)) y += (ground - y) * levelShare(levelPast.get(key), near);
    const move = Math.abs(y - ground);
```

  This only moves `y` towards the raw ground, so #2656's cap (never over `max(ground, cap)`) still holds.
- [ ] **Step 6:** In the file's header, "under its threshold" becomes "from the same threshold on". Add one line to the JSDoc of
  `roadBedPoints` on level streets (#2658).
- [ ] **Step 7:** Run `node --test tests/poc-zuerich-road-bed.test.mjs`. Expected: all pass.
- [ ] **Step 8:** Commit: `fix(poc): Zürich road bed leaves level streets level (#2658)`

### Task 2: Data test and re-bake

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`, `poc/webgpu-zuerich/data/road-bed.json`

- [ ] **Step 1: Write the failing test.** Append to `tests/poc-zuerich-road-bed-data.test.mjs`:

```js
// #2658: four ways the patrol of 2026-12-25 reported outside the two clusters. The road bed itself banked three of them: a
// neighbour's fade crossed a street whose own ground lies level. The fourth banked by 0.107, between ROAD_BED.hot and the
// patrol's threshold.
test('roadCrossfall_scatteredStreets_areQuiet', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const { joinedRoads } = await import('../poc/webgpu-zuerich/tools/cuttings.mjs');
  const view = frameWith(railBed.points, readJson('road-bed.json').points);
  const roads = joinedRoads(Object.keys(frame.tiles).map((id) => view.tile(id)?.data).filter(Boolean));
  for (const id of [1363595322, 136617340, 332455384, 332455394]) {
    const pieces = roads.filter((road) => road.id === id);
    assert.ok(pieces.length > 0, `road ${id} is in the frame`);
    for (const road of pieces) assert.equal(checkRoadCrossfall(road, view.heightAt), null, `road ${id}`);
  }
});
```

- [ ] **Step 2:** Run `node --test --test-name-pattern scatteredStreets tests/poc-zuerich-road-bed-data.test.mjs`. Expected: fails
  on `road 1363595322`.
- [ ] **Step 3:** Run `node poc/webgpu-zuerich/tools/road-bed.mjs`. Expected: about 585,000 points moved and about 33 roads skipped
  (measured before #2656). Put the printed line in the PR body.
- [ ] **Step 4:** Run `node --test tests/poc-zuerich-road-bed.test.mjs tests/poc-zuerich-road-bed-data.test.mjs`. Expected: all pass,
  including the ten cells and `roadCrossfall_withTheRoadBed_leavesTheStatedResidue`. If a cell fails, stop and report the cell and
  value; do not tune the constants or edit the test.
- [ ] **Step 5:** Commit both files: `fix(poc): re-bake the Zürich road bed with level streets (#2658)`, then push.

### Task 3: Docs and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** In the README section "The ground across the streets (#1877)": "more than 0.12 per m" becomes "more than 0.1 per m,
  the patrol's own threshold", update the number of skipped roads to what the bake printed, and add: "A street that lies level keeps
  its own ground against a neighbour's fade; only right beside a banked street does the slope between the two stay (#2658)."
- [ ] **Step 2:** Add a CHANGELOG entry under `[Unreleased]`, `### Fixed`, newest first, timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`, German with an indented `- en:` line. For the player: level streets on Zürich's slopes no
  longer tilt sideways because of a steep street nearby.
- [ ] **Step 3:** Run `node --test tests/*.test.mjs`. Expected: all pass.
- [ ] **Step 4:** Commit: `docs(poc): level streets in the Zürich road bed (#2658)`
