# Zürich cutting floor past the run's end: implementation plan (#2726)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the road bed no longer lays a cutting's floor past the end of its run, so the Weinbergstrasse falls evenly into
the Central junction.

**Architecture:** one rule in the pure module `zuerich-road-bed.js`: the nearest segment of a run alone decides whether a
grid point lies past its end. Such a point gets no floor but still keeps neighbours' fades out. Then the baked file is
rebuilt.

**Tech Stack:** plain ES modules, `node --test`, no packages.

**Spec:** `docs/superpowers/specs/2026-12-27-zuerich-cutting-floor-past-end-design.md`

## Global Constraints

- Fix the rule, not the spot. No coordinates or road ids in `js/` or `tools/`; they appear only in tests as gates.
- Do not modify any existing test. The one exception is lowering `MADE_BY_BED_MAX` (Task 2).
- If a gate still fails after 3 attempts, stop and report the measured numbers.
- Zürich PoC only. Hochrhein untouched.
- The rule and the re-baked `data/road-bed.json` go into the same commit (`roadBedJson_isTheRebuildFromTheCommittedTiles`).
- Bake again after every rebase that brings a new `data/cuttings.json`, `data/portals.json`, `data/rail-bed.json` or
  `js/zuerich-road-bed.js` from `main` (PR#2727 and #2708 touch these). Never merge `road-bed.json` by hand.
- Bakes and frame tests run in the foreground with a timeout of 10 minutes: the bake takes 3-8 min, the data test file 4-8
  min. Where `systemd-run` exists, prefix them with `systemd-run --user --scope -q -p MemoryMax=2G`.
- No local browser (AGENT-NOTES.md, *No SwiftShader*).

## Review Focus

- A run whose open end is its first sample, and one whose open end is its last: both stop (Task 1 tests both).
- A neighbour's fade beside a run's end: it must not lower the carriageway there (Task 1, second test).
- Two runs that meet: the floor of the one wins over the other's end (Task 1, third test).
- A run of two samples only: still no floor past its end, but fades now stay out there too (existing `roadBedPoints_beyondACuttingsRunEnd_noFloorClaim`).
- A road banked right past its wall: still gets its own strip (existing `roadBedPoints_cuttingRoadPastItsRun_levelsItsOwnStrip`).

### Task 1: the rule and the bake

**Files:** `tests/poc-zuerich-road-bed.test.mjs`, `poc/webgpu-zuerich/js/zuerich-road-bed.js`, `poc/webgpu-zuerich/data/road-bed.json`

**Interfaces:**
- Consumes: `eachPointNear(line, k, reach, lattice, visit)`, `lateralOf`, `pastTheEnds(pts, k, x, z)`, all unchanged.
- Produces: `cuttingFloors(cuttings, lattice)` still returns `Map('i,j' -> { distance, y })`; `y` is now `null` for a point
  past a run's end. `roadBedPoints` keeps its signature and return.

- [ ] **Step 1: Write the failing tests.** Append after `roadBedPoints_beyondACuttingsRunEnd_noFloorClaim`:

```js
// #2726: a run sampled every 2 m like the bake's, its floor on a street that falls 0.1 per m
const downhill = (x) => -0.1 * x;
const runFrom = (from, to) => {
  const dir = Math.sign(to - from);
  return Array.from({ length: Math.abs(to - from) / 2 + 1 }, (_, k) => from + dir * 2 * k).map((x) => [x, 0, downhill(x), 6]);
};
const cutStreet = { id: 1, cls: 'tertiary', w: 7, pts: [[-40, 0], [40, 0]] };
const cutBy = (...runs) => ({ cuttingRoads: new Set([1]), cuttings: runs.map((pts) => ({ road: 1, hw: 3.5, side: 1, pts })) });

test('roadBedPoints_beyondACuttingsRunEnd_noFloorOfAnInnerSegment', () => {
  // #2726: the second segment's hold reaches past the run's end too: its floor lay as a flat step on the Weinbergstrasse
  // for 5.5 m past the wall's end at Central, a crest at the crosswalk
  for (const run of [runFrom(-30, 2), runFrom(2, -30)]) {   // the open end as the run's last and as its first sample
    const points = roadBedPoints([cutStreet], downhill, LATTICE, cutBy(run));
    for (const z of [-4, 0, 4]) assert.equal(heightOf(points, 4, z), null, `(4, ${z}) lies past the run and keeps its ground`);
  }
});

test('roadBedPoints_beyondACuttingsRunEnd_theNeighboursFadeStaysOut', () => {
  // #2726: without its floor the point past the end is still the cutting road's: a lower street's fade beside it does not
  // pull the carriageway down (run 6067875:1:0 would drop 2.3 m)
  // the fade tilts it by 0.08 per m only, so the #2657 keep pass does not step in: the hold alone protects it
  const lower = { id: 2, cls: 'residential', w: 5.5, pts: [[-40, -28], [40, -28]] };
  const bank = (x, z) => (z >= -25 ? 0 : z + 25);
  const flat = runFrom(-30, 2).map(([x, z]) => [x, z, 0, 6]);
  const points = roadBedPoints([cutStreet, lower], bank, LATTICE, cutBy(flat));
  assert.ok(points.some(([, , y]) => y < -1), 'the lower street is bedded');
  for (const z of [-4, 0, 4]) assert.equal(heightOf(points, 4, z), null, `(4, ${z}) keeps its ground`);
});

test('roadBedPoints_twoRunsMeeting_theFloorBeatsTheOthersEnd', () => {
  // #2726: a point past one run's end that lies on another run's floor takes that floor, in either order of the runs
  const high = runFrom(-30, 2).map(([x, z]) => [x, z, 1, 6]);
  const low = runFrom(4, 30).map(([x, z]) => [x, z, 1, 6]);
  for (const runs of [[high, low], [low, high]]) {
    assert.equal(heightOf(roadBedPoints([cutStreet], () => 0, LATTICE, cutBy(...runs)), 4, 0), 1);
  }
});
```

- [ ] **Step 2: Run them.** `node --test tests/poc-zuerich-road-bed.test.mjs`. Expected: the first new test fails with
  `(4, -4) lies past the run and keeps its ground`; the other two pass already. They guard the fix: the second fails when the points past the end are
  simply dropped.

- [ ] **Step 3: Implement.** In `poc/webgpu-zuerich/js/zuerich-road-bed.js`, replace the function `cuttingFloors` (keep the
  #2654 comment above it) with the following. The body is given because the simpler fix, dropping the points, passes the
  first test and lowers a road by 2.3 m elsewhere (spec, *Approaches*):

```js
function cuttingFloors(cuttings, lattice) {
  const floors = new Map();   // key -> { distance, y }
  for (const cutting of cuttings) {
    for (const [key, point] of runFloors(cutting, lattice)) {
      const found = floors.get(key);
      if (!found || beatsFloor(point, found)) floors.set(key, point);
    }
  }
  return floors;
}

// One run's points: per lattice point in its hold the floor at the run's nearest segment -- the nearest alone decides whether
// the point lies past the run's ends (y null, #2726). Asked per segment, the second one's hold reached 5.5 m past the end too
// and laid its floor there as a flat step.
function runFloors(cutting, lattice) {
  const pts = cutting.pts ?? [];
  const line = { pts, ys: pts.map((p) => p[2]) };
  const wallLine = cutting.hw + CUTTING.kerb;
  const nearest = new Map();
  for (let k = 1; k < pts.length; k++) {
    eachPointNear(line, k, cutting.hw + ROAD_BED.hold, lattice, (i, j, distance, floor) => {
      const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
      if (cutting.side * lateralOf(pts[k - 1], pts[k], x, z) > wallLine) return;
      const key = `${i},${j}`;
      const found = nearest.get(key);
      if (!found || distance < found.distance) nearest.set(key, { distance, y: pastTheEnds(pts, k, x, z) ? null : floor });
    });
  }
  return nearest;
}

// Whether a run's point takes the place of another run's: a floor always before a point past an end, else the nearer one.
function beatsFloor(point, found) {
  if ((point.y === null) !== (found.y === null)) return found.y === null;
  return point.distance < found.distance;
}
```

  In `addFloorClaims`, the first line of the loop becomes:

```js
    if (y === null || claim.has(key)) continue;   // #2726: past a run's end there is no floor, only the fades stay out
```

- [ ] **Step 4: Run the unit tests.** `node --test tests/poc-zuerich-road-bed.test.mjs`. Expected: all pass (32).

- [ ] **Step 5: Bake.** `node poc/webgpu-zuerich/tools/road-bed.mjs`. Expected on the inputs of main 42f632b3:
  `645760 grid points moved, 31 roads skipped`. Other inputs may give another count.

- [ ] **Step 6: Commit** all three files: `fix(poc): Zürich cutting floor stops at the wall's end (#2726)`. Push.

### Task 2: frame gates

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`

**Interfaces:** Consumes the re-baked `data/road-bed.json` of Task 1 and the file's own `frameWith`, `readRoadBed`, `railBed`.

- [ ] **Step 1: Add the gate** at the end of the file:

```js
// #2726: the Weinbergstrasse's lower end at Central: the floor of the wall's second sample lay as a flat step up to 5.5 m past
// the wall's end (19.36 m to z -576, then 0.92 m down within 4 m), a crest at the crosswalk on a street that falls evenly.
test('weinbergstrasseAtCentral_pastTheWallsEnd_fallsWithoutACrest', () => {
  const withBed = frameWith(railBed.points, readRoadBed());
  const without = frameWith(railBed.points, []);
  const [from, to] = [[122.8, -581.9], [121.5, -566.9]];   // the last piece of road 4687956, down to the junction
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const at = (view, d) => view.heightAt(from[0] + (to[0] - from[0]) * d / length, from[1] + (to[1] - from[1]) * d / length);
  for (let d = 1; d <= length; d++) {
    const [before, here] = [at(withBed, d - 1), at(withBed, d)];
    assert.ok(here <= before + 0.01, `rises ${(here - before).toFixed(2)} m at ${d} m`);
    assert.ok(before - here <= 0.18, `drops ${(before - here).toFixed(2)} m within 1 m at ${d} m`);
    assert.ok(Math.abs(here - at(without, d)) <= 0.3, `${(here - at(without, d)).toFixed(2)} m off the bed-less ground at ${d} m`);
  }
});
```

  It was checked against both bakes: main's fails (`0.31 m off the bed-less ground at 4 m`), the new one passes.

- [ ] **Step 2: Tighten the ratchet.** Set `MADE_BY_BED_MAX` to the measured bed-made count (prototype: 46; it must not
  exceed 51) and add to its comment: `46 with the cutting floors ending at their runs (#2726: 426 frame-wide)`, with the
  measured numbers.

- [ ] **Step 3: Run the file.** `node --test tests/poc-zuerich-road-bed-data.test.mjs`. Expected: 15 tests pass.

- [ ] **Step 4: Commit and push:** `test(poc): gate the Weinbergstrasse's end at Central (#2726)`.

### Task 3: docs and the full suite

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `poc/webgpu-zuerich/README.md`

- [ ] **Step 1: CHANGELOG.** Add on top of `[Unreleased]` / `### Fixed`, with the time from
  `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` Die **Weinbergstrasse** läuft am **Central** wieder glatt in die Kreuzung: die Kuppe am Fussgängerstreifen und der Keil neben der Nachbarspur sind weg. Auch andere Strassen mit einer **Stützmauer** haben am Mauerende keine flache Stufe mehr.
  - en: The **Weinbergstrasse** runs smoothly into the junction at **Central** again: the crest at the crosswalk and the wedge beside the next lane are gone. Other streets with a **retaining wall** no longer have a flat step where the wall ends, either.
```

- [ ] **Step 2: README.** Add a row at the end of the Patrol *Planned kinds* table:

```markdown
  | Kuppe am Einschnittende (`cuttingEndCrest`, proposed) | the graded ground along a cutting road within 10 m past its run's end, against the bed-less ground there | over 0.1 per m steeper | #2726 (the Weinbergstrasse's floor lay 5.5 m past its wall's end at Central) |
```

- [ ] **Step 3: Run the Zürich suite.** `node --test tests/poc-zuerich-*.test.mjs`. Expected: no failures.

- [ ] **Step 4: Commit and push:** `docs(poc): changelog and planned patrol kind for the cutting end (#2726)`. In the PR body
  put the centre-line table of the spec, measured with the shipped bake, and the link
  `https://rhyflitzer.ch/poc/webgpu-zuerich/?at=122.2,-590.1,1.361` for the look check after the release.
