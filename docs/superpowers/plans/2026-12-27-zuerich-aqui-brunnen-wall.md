# Zürich Aqui-Brunnen Wall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Aqui-Brunnen on the Hürlimannplatz is drawn as the green concrete wall it is, not as a trough.

**Architecture:** A fourth fountain kind, `3` (wall), in the pure module `zuerich-fountains.js`: classification, measured placement, shape and footprint. The mesh stage only counts one more kind. The committed list and one tile get the new kind.

**Tech Stack:** Vanilla ES modules, `node --test`, three.js only in the mesh stage (untouched API).

**Spec:** `docs/superpowers/specs/2026-12-27-zuerich-aqui-brunnen-wall-design.md`

## Global Constraints

- Only `poc/webgpu-zuerich/`, its tests and its docs change. No new dependency.
- Wall: 7.2 m long, 0.5 m thick, 3.7 m high, foot at -0.3 m. Slots: 0.6 m wide, centres -1.95, -0.4, 1.15, 2.7 m, top 1.4 m, sill 0.25 m, water at 0.27 m.
- Angle of fountain `1237`: -0.171 rad. Wall colour `0x4f7f7c`. The sill uses the row's material colour.
- Kind order: figure (2) > column (1) > wall (3) > trough (0). No new material code: "grün" also occurs in fountains 755, 1206, 1259 and 1266.
- Never run `tools/fountains.mjs fetch`: the city's list has moved on and would bring unrelated changes.
- 975 fountains stay drawn.
- No browser runs in the pipeline (see `AGENT-NOTES.md`, "No SwiftShader"). The node tests are the gate; the PR's `Tests` workflow runs the browser tests.

## Review Focus

- A column or figure fountain with a wall-like trough text keeps its kind (Task 1).
- A wall near a road must not get a `NaN` position from a missing clearance (Task 1).
- The wall seen from a low camera: the slots need an underside at 1.4 m, `boxShape` draws no bottom (Task 1).
- A car hitting the long side of a 0.5 m thin footprint stays outside (Task 1).
- A tile with a wall must report a number, not `NaN`, in `byKind` (Task 2).

---

### Task 1: The wall kind

**Files:** `poc/webgpu-zuerich/js/zuerich-fountains.js`, `tests/poc-zuerich-fountains.test.mjs`, `tests/poc-zuerich-fountain-collision.test.mjs`

**Interfaces:**
- Produces: `fountainKind(props) -> 0 | 1 | 2 | 3`; `FOUNTAIN_SIZE.wall`, a frozen `{ along: 7.2, across: 0.5, height: 3.7, foot: -0.3, slotWidth: 0.6, slotTop: 1.4, sill: 0.25, slots: [-1.95, -0.4, 1.15, 2.7] }`; `placeFountains`, `fountainShape` and `fountainFootprint` accept kind 3. Row formats do not change.

- [ ] **Step 1: Write the failing tests**

Append to `tests/poc-zuerich-fountains.test.mjs` (`placeFountains`, `fountainShape`, `street` are already in the file):

```js
// #2732: the Aqui-Brunnen (no. 1237) is a free-standing green concrete wall with four slots, not a trough.
import { FOUNTAIN_SIZE } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

test('fountainKind_wallInTheTroughMaterial_isAWallUnlessFigureOrColumn', () => {
  assert.equal(fountainKind({ material_trog: 'grüne Betonwand' }), 3);
  assert.equal(fountainKind({ material_trog: 'grüne Betonwand', material_saeule: 'Granit' }), 1);
  assert.equal(fountainKind({ material_trog: 'grüne Betonwand', material_figur: 'Bronze' }), 2);
  assert.equal(fountainKind({ material_trog: 'Beton, grün eingefärbt' }), 0);
  assert.equal(fountainKind({ material_trog: null }), 0);
  assert.equal(fountainMaterial({ material_trog: 'grüne Betonwand' }), 2);
});

test('placeFountains_measuredWall_keepsThePointAndItsOwnAngle', () => {
  const { placed } = placeFountains([[1, 50, 3, 2, 1, '1237']], [street], []);
  assert.deepEqual(placed, [[1, 50, -0.171, 3, 2, 1]]);          // 1 m from the centreline, still not pushed
});

test('placeFountains_unmeasuredWall_isPlacedLikeATrough', () => {
  const { placed } = placeFountains([[1, 50, 3, 2, 1, 'x']], [street], []);
  assert.deepEqual(placed, [[4.2, 50, 1.5708, 3, 2, 1]]);
});

test('fountainShape_wall_hasFourOpenSlotsWithWater', () => {
  const { stone, water } = fountainShape([0, 0, 0, 3, 2, 1]);
  assert.equal(stone.positions.length / 3, 324);                 // slab 30, 5 piers 150, 4 sills 120, 4 slot tops 24
  assert.equal(stone.colours.length, stone.positions.length);
  assert.equal(water.positions.length / 3, 24);                  // one quad per slot
  assert.equal(fountainShape([0, 0, 0, 3, 2, 0]).water.positions.length, 0);

  const footXs = [];
  const ys = [];
  for (let i = 0; i < stone.positions.length; i += 3) {
    ys.push(stone.positions[i + 1]);
    if (stone.positions[i + 1] < 0) footXs.push(stone.positions[i]);
  }
  assert.ok(Math.abs(Math.min(...ys) + 0.3) < 1e-6 && Math.abs(Math.max(...ys) - 3.7) < 1e-6);
  for (const slot of FOUNTAIN_SIZE.wall.slots) {
    for (const edge of [slot - 0.3, slot + 0.3]) assert.ok(footXs.some((x) => Math.abs(x - edge) < 1e-5), `slot edge ${edge}`);
  }
  for (let i = 0; i < water.positions.length; i += 3) assert.ok(Math.abs(water.positions[i + 1] - 0.27) < 1e-6);
});

test('fountainShape_wall_slotTopsFaceDown', () => {
  const p = fountainShape([0, 0, 0, 3, 2, 1]).stone.positions;
  let down = 0;
  for (let i = 0; i < p.length; i += 9) {
    const flat = [1, 4, 7].every((k) => Math.abs(p[i + k] - 1.4) < 1e-6);
    const ny = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]);
    if (flat && ny < 0) down++;
  }
  assert.equal(down, 8);                                         // two triangles per slot
});

test('fountainShape_wallFarFromTheOrigin_staysInsideItsLength', () => {
  const { stone, water } = fountainShape([-1245.3, 806, -0.171, 3, 2, 1]);
  for (const positions of [stone.positions, water.positions]) {
    for (let i = 0; i < positions.length; i += 3) {
      assert.ok(Math.hypot(positions[i] + 1245.3, positions[i + 2] - 806) < 3.62);
    }
  }
});
```

In `tests/poc-zuerich-fountain-collision.test.mjs`, add the wall, long side to the car, to the list of the `for (const [name, row] of [...])` loop: `['wall', [30, 0, Math.PI / 2, 3, 2, 0]]`. Then append:

```js
test('fountainFootprint_wall_isTheWholeSlab', () => {
  const wall = bounds(fountainFootprint([10, 20, 0, 3, 2, 1]));
  assert.ok(Math.abs(wall.x1 - wall.x0 - FOUNTAIN_SIZE.wall.along) < 1e-9);
  assert.ok(Math.abs(wall.z1 - wall.z0 - FOUNTAIN_SIZE.wall.across) < 1e-9);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/poc-zuerich-fountains.test.mjs tests/poc-zuerich-fountain-collision.test.mjs`
Expected: the new tests fail (kind 0 instead of 3, `FOUNTAIN_SIZE.wall` undefined); the old ones pass.

- [ ] **Step 3: Implement in `zuerich-fountains.js`**

- `fountainKind`: after the column test, return 3 when `material_trog` is a string whose lower case contains `wand`.
- `const MEASURED_ANGLES = { 1237: -0.171 }` with a comment: swisstopo aerial image 2025, the register has no direction. In `placeFountains`, after the building test, a row whose number is a key there is placed at its own rounded point with that angle, before any road is looked up.
- `CLEARANCE[3] = 1.2`.
- `FOUNTAIN_SIZE.wall` as in Interfaces, and `FOUNTAIN_WALL_COLOUR = 0x4f7f7c`.
- `wallShape(x, z, a, sillColour) -> { positions, colours }`, built from `boxShape` calls centred along the fountain's angle: the slab above the slots (`slotTop` to `height`, full length), five piers between and beside the slots (`foot` to `slotTop`), one sill per slot (`foot` to `sill`, slot width, full thickness, `sillColour`), and one downward `appendQuad` per slot at `slotTop`. Slab, piers and slot tops use the wall colour.
- `fountainShape`: a branch for kind 3 **before** the final `else` (which draws a figure). Water: one `waterQuad` per slot, 0.5 along by 0.4 across, at 0.27.
- `fountainFootprint`: kind 3 uses `FOUNTAIN_SIZE.wall`.
- Correct the comments that say there are three shapes (file head, `FOUNTAIN_COLOURS`, `fountainKind`, `CLEARANCE`, `FOUNTAIN_SIZE`, `fountainFootprint`).

- [ ] **Step 4: Run the tests again**

Run: the command from Step 2. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-fountains.js tests/poc-zuerich-fountains.test.mjs tests/poc-zuerich-fountain-collision.test.mjs
git commit -m "feat(poc): a wall kind for Zürich fountains (#2732)"
```

### Task 2: Count walls in the tile's fountain info

**Files:** `poc/webgpu-zuerich/js/zuerich-fountain-mesh.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: kind 3 rows from Task 1.
- Produces: `info.byKind` is `[trough, column, figure, wall]`, read through `__poc.tiles.fountains(id)`.

- [ ] **Step 1: Write the failing test**

`byKind` gets longer by design, so in `buildTile_fountainsStageBuildsStoneAndWaterMeshes` the expected value becomes `byKind: [1, 1, 1, 0]`. Add after that test:

```js
// #2732: the Aqui-Brunnen's wall is the fourth kind.
test('buildTile_wallFountain_isCountedAndDrawn', () => {
  const tile = view.tile('2_2');
  tile.data.fountains = [[tile.box.x0 + 100, tile.box.z0 + 100, 0, 3, 2, 1]];
  try {
    const group = build('2_2');
    const named = (name) => meshesOf(group).filter((mesh) => mesh.name === name);
    assert.equal(named('fountains')[0].geometry.getAttribute('position').count, 324);
    assert.equal(named('fountain-water')[0].geometry.getAttribute('position').count, 24);
    assert.deepEqual(group.userData.fountains, { count: 1, byKind: [0, 0, 0, 1], water: 1 });
  } finally {
    delete tile.data.fountains;
  }
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/poc-zuerich-tile-mesh.test.mjs`
Expected: both tests fail on `byKind`.

- [ ] **Step 3: Implement**

In `fountainTileSteps`, `byKind` starts as `[0, 0, 0, 0]`. Update the two comments that list the kinds.

- [ ] **Step 4: Run it again**

Run: the command from Step 2. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-fountain-mesh.js tests/poc-zuerich-tile-mesh.test.mjs
git commit -m "feat(poc): count wall fountains per tile (#2732)"
```

### Task 3: The Aqui-Brunnen's data and the docs

**Files:** `poc/webgpu-zuerich/data/fountains.json`, `poc/webgpu-zuerich/data/tiles/12_8.json`, `tests/poc-zuerich-fountains.test.mjs`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:**
- Consumes: `placeFountains` with the measured angle (Task 1), `tools/fountains.mjs apply` (unchanged).

- [ ] **Step 1: Write the failing test**

Append to `tests/poc-zuerich-fountains.test.mjs`:

```js
import fs from 'node:fs';

test('committedData_theAquiBrunnenIsTheOnlyWall', () => {
  const read = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
  const { fountains } = read('fountains.json');
  assert.equal(fountains.length, 1019);
  assert.deepEqual(fountains.filter((row) => row[2] === 3), [[-1245.3, 806, 3, 2, 1, '1237']]);
  assert.deepEqual(read('tiles/12_8.json').fountains.filter((row) => row[3] === 3), [[-1245.3, 806, -0.171, 3, 2, 1]]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/poc-zuerich-fountains.test.mjs`
Expected: `committedData_theAquiBrunnenIsTheOnlyWall` fails, the list has no kind 3.

- [ ] **Step 3: Change the row and apply it**

`apply` rewrites every tile, and about 50 of them come out with other number formatting (`-3128` for `-3128.0`). Keep only `12_8.json`.

```bash
sed -i 's/\[-1245.3,806,0,2,1,"1237"\]/[-1245.3,806,3,2,1,"1237"]/' poc/webgpu-zuerich/data/fountains.json
node poc/webgpu-zuerich/tools/fountains.mjs apply --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data
git diff --name-only -- poc/webgpu-zuerich/data/tiles | grep -v '/12_8.json$' | xargs -r git checkout --
git status --short poc/webgpu-zuerich/data
```

Expected: `975 fountains kept, 44 dropped`, then exactly two changed files: `fountains.json` and `tiles/12_8.json`.
If a rebase conflicts in `12_8.json` (one line, other PRs rewrite tiles too), take main's version and run this step again.

- [ ] **Step 4: Run the Zürich node tests**

Run: `node --test tests/poc-zuerich-*.test.mjs`
Expected: all pass.

- [ ] **Step 5: Docs**

- `README.md`, "Fountains (#1720)": four shapes instead of three; a wall is a `material_trog` naming one, today only the Aqui-Brunnen (no. 1237), with size and direction measured from the swisstopo aerial image and its height estimated from a photo; `kind` 0/1/2/3 trough/column/figure/wall; `byKind: [trough, column, figure, wall]`; the footprint of a wall is its box.
- `CHANGELOG.md`, top of `[Unreleased]` / `### Fixed`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<date time>` Der **Aqui-Brunnen** am Hürlimannplatz ist jetzt die **grüne Betonwand** mit vier Wassernischen, die dort wirklich steht, und kein Trog mehr.
  - en: The **Aqui-Brunnen** at Hürlimannplatz is now the **green concrete wall** with four water niches that really stands there, no longer a trough.
```

- [ ] **Step 6: Commit**

```bash
git add poc/webgpu-zuerich/data/fountains.json poc/webgpu-zuerich/data/tiles/12_8.json tests/poc-zuerich-fountains.test.mjs poc/webgpu-zuerich/README.md poc/webgpu-zuerich/CHANGELOG.md
git commit -m "fix(poc): the Aqui-Brunnen is a green wall, not a trough (#2732)"
```

In the PR body, ask the maintainer for a look at the wall on the Hürlimannplatz (x -1245, z 806), because no pipeline run sees it rendered. If the Brunnen-Sammler (#2686) is on `main` by then, say in the PR body that its kind names and `fountain-index.json` still need the wall.
