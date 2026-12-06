# More random checkpoint targets (#1417) Implementation Plan

**Goal:** Drop the 4 km radius from the random course draw and add the A3 bridge Mumpf, the Fridolinskapelle and a Rhine spot at Sisseln as targets; give Flugplatz Schupfart a jump spot on the road network.

**Architecture:** `courses.js` (pure) loses `RANDOM.radius`; `landmarks.js` gets three entries and one `jump`. `game.js` is untouched: `randomPool` already takes every jump entry that snaps within 60 m.

**Spec:** `docs/superpowers/specs/2026-12-06-random-checkpoint-targets-design.md`

**Constraints:** buildless, no new files outside tests; run only `node --test` on the three test files (no Playwright, the change is data plus one filter). Never change a test to green it, except the lines named here. Run every check in the foreground.

---

### Task 1: Remove the radius (TDD)

**Files:** `courses.js` (lines 42-43 comment and `RANDOM`, line 70 in `sixApart`), `tests/courses.test.mjs`

- [ ] **Step 1: Failing tests.** In `tests/courses.test.mjs`:
  - In `randomCourse_rules_gapRadiusAndLength` delete the `radius` assert (the line `for (const q of all) assert.ok(straight(q, START) <= RANDOM.radius ...)`) and rename the test `randomCourse_rules_gapAndLength`.
  - Add:

```js
test('RANDOM_hasNoRadius_lengthIsTheOnlyReach', () => {
  assert.equal('radius' in RANDOM, false);
});

test('randomCourse_farPool_stillDrawsWhenTheLengthFits', () => {
  const FAR = [];
  for (let i = 0; i < 8; i++) FAR.push({ n: `F${i}`, x: 8000 + i * 400, z: 0 });
  const c = randomCourse(FAR, START, seededRng(5), straight, 9000);   // everything is 8-11 km out
  assert.ok(c);
  for (const q of [...c.cps, c.finish]) assert.ok(straight(q, START) > 4000);
});
```

- [ ] **Step 2:** `node --test tests/courses.test.mjs` fails on both new tests.
- [ ] **Step 3: Implement.** In `courses.js` change the comment to `// the random draw (#1117, #1417): points minGap m apart, length lo..hi x course 1's; no reach limit, the length decides how far a target may be` and `RANDOM` to `{ minGap: 300, lo: 0.75, hi: 1.25, tries: 200 }`. In `sixApart` the condition becomes `if (six.some((s) => dist(s, q) < RANDOM.minGap)) continue;`. `START`/`start` stays a parameter of `sixApart` only if still used; otherwise drop the now-unused parameter and its argument in `randomCourse` (no dead params).
- [ ] **Step 4:** `node --test tests/courses.test.mjs` passes.
- [ ] **Step 5:** commit `feat(race): random draw has no radius, only the course length (#1417)`.

### Task 2: Landmark entries (TDD)

**Files:** `landmarks.js` (`LANDMARK_INFO`), `tests/landmarks.test.mjs`

- [ ] **Step 1: Update the tests first.** In the test at `tests/landmarks.test.mjs:71`: `LANDMARK_INFO.length` 47 becomes 50; add `['Fridolinskapelle', 'Sisseln', 171822707]` to the `building` list after `['Volg Sisseln', 'Sisseln', 171822900]`, and append `and the A3 bridge, the Fridolinskapelle and the Rhine bank of #1417` to the test title. Add:

```js
test('LANDMARK_INFO has the #1417 targets: A3 bridge Mumpf, Fridolinskapelle, Rhein-Ufer Sisseln, Schupfart jump', () => {
  const by = (n) => LANDMARK_INFO.find(l => l.name === n);
  assert.deepEqual(by('A3-Brücke Mumpf'), { name: 'A3-Brücke Mumpf', gemeinde: 'Mumpf', at: [-3385, 692], modern: true });
  assert.deepEqual(by('Rhein-Ufer Sisseln'), { name: 'Rhein-Ufer Sisseln', gemeinde: 'Sisseln', at: [1404.4, -425.5], look: [1401.4, -443.5] });
  assert.equal(by('Fridolinskapelle').building, 171822707);
  assert.deepEqual(by('Flugplatz Schupfart').jump, [-1014.6, 4716.9]);
});
```

- [ ] **Step 2:** `node --test tests/landmarks.test.mjs` fails.
- [ ] **Step 3: Implement** in `landmarks.js`:
  - After `Bahnhof Mumpf`: `{ name: 'A3-Brücke Mumpf', gemeinde: 'Mumpf', at: [-3385, 692], modern: true },   // #1417: Ankengasse under the A3 bridge (the debug spot dbgSpotA3West); J snaps to Ankengasse 1.4 m away; the bridge is not there in 1952`
  - `Flugplatz Schupfart`: add `jump: [-1014.6, 4716.9]` and extend its comment: `#1417: J and the random draw use the road end where Staffelweg starts (the airfield's own service roads are not in the main network)`.
  - After `Straussenfarm Sisseln` (end of the Sisseln group): `{ name: 'Fridolinskapelle', gemeinde: 'Sisseln', building: 171822707 },   // #1417: OSM w171822707, the chapel of Sisseln` and `{ name: 'Rhein-Ufer Sisseln', gemeinde: 'Sisseln', at: [1404.4, -425.5], look: [1401.4, -443.5] },   // #1417: the bend of Innermattstrasse, 18 m from the Rhine bank; look = the nearest bank point`.
- [ ] **Step 4:** `node --test tests/landmarks.test.mjs` passes.
- [ ] **Step 5:** commit `feat(landmarks): A3 bridge Mumpf, Fridolinskapelle, Rhine bank at Sisseln, Schupfart jump (#1417)`.

### Task 3: Real-world pool test

**Files:** create `tests/randomtargets.test.mjs`

Model the world load on `tests/chlandmarks.test.mjs:82`.

- [ ] **Step 1:** write the test (it passes once Tasks 1-2 are in):

```js
// tests/randomtargets.test.mjs — #1417: the five requested places are in the random pool of the real world
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildGraph, snapToGraph } from '../route.js';
import { eraRoads } from '../timelayer.js';
import { landmarkEntries, LANDMARK_INFO, GEMEINDEN } from '../landmarks.js';

const world = JSON.parse(fs.readFileSync(new URL('../data/world_hochrhein.json', import.meta.url)));
const graph = buildGraph(eraRoads(world.roads, false));   // today's graph, as game.js todayGraph
const pool = landmarkEntries(LANDMARK_INFO, world.anchors.landmarks, world.buildings, GEMEINDEN)
  .filter(e => !e.ramp && !e.wreck && !e.depot)
  .map(e => ({ n: e.n, x: e.j ? e.j[0] : e.x, z: e.j ? e.j[1] : e.z }))
  .filter(q => snapToGraph(graph, q.x, q.z, 60));

for (const name of ['A3-Brücke Mumpf', 'Flugplatz Schupfart', 'LANDI-Turm', 'Fridolinskapelle', 'Rhein-Ufer Sisseln']) {
  test(`randomPool_realWorld_contains_${name}`, () => {
    assert.ok(pool.some(q => q.n === name), name);
  });
}
```

- [ ] **Step 2:** `node --test tests/randomtargets.test.mjs` passes (measured: all five snap, Schupfart at 0 m, A3 at 1.4 m, chapel at 12 m, Rhine spot at 0.6 m).
- [ ] **Step 3:** commit `test(race): the #1417 places are in the random pool of the real world`.

### Task 4: Changelog and full run

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** under `## [Unreleased]` / `### Added` (newest first), one entry stamped with `TZ=Europe/Zurich date '+%F %H:%M'`:
  `` - `<stamp>` The **random course** now reaches the whole map: far places like **Mumpf** (under the A3 bridge) and **Flugplatz Schupfart** can be checkpoints, as can the **Fridolinskapelle** and the **Rhine bank** in Sisseln. ``
  Keys go in `<kbd>`, none here.
- [ ] **Step 2:** `node --test tests/courses.test.mjs tests/landmarks.test.mjs tests/randomtargets.test.mjs` all pass, then the whole node suite `node --test tests/*.test.mjs` (foreground, generous timeout) shows no new failure.
- [ ] **Step 3:** commit `docs(changelog): more random checkpoint targets (#1417)`.

## Self-review against the acceptance criteria

- No `radius` in `RANDOM` (Task 1). Far pools draw (Task 1).
- Five pool memberships proven on the real world file (Task 3).
- 50 entries, Schupfart jump (Task 2). Changelog (Task 4).
