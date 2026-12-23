# Zürich Cutting Seam Implementation Plan (#2391)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No drawn triangle at the Milchbuck ramp is steeper than 1:1, and the `test.todo` naming #2391 is a real assertion.

**Architecture:** The hole in the terrain, the floor and the wall of a street cutting share one mitred outline, so no wedge stays open at a joint. The clip then gives each point it adds the height of its own side of the corridor, so the lift behind the wall no longer tilts the ground across the road.

**Tech Stack:** Vanilla ES modules, `node --test`. No packages.

**Spec:** `docs/superpowers/specs/2026-12-23-zuerich-cutting-seam-design.md`

## Global Constraints

- Only `poc/webgpu-zuerich/` (`js/`, `README.md`, `CHANGELOG.md`) and `tests/poc-zuerich-*.test.mjs` change.
- `data/*.json` is not rebaked, the values in `CUTTING` stay, no limit in a test is loosened (`MAX_SLOPE`, `MAX_STEP`, `NEEDLE_AREA`).
- Grid vertices of the terrain are never moved by the new code; only points the clip adds are.
- Pipeline agents never start a browser (AGENT-NOTES.md, "No SwiftShader").
- `tests/poc-zuerich-milchbuck-cutting.test.mjs` takes about 80 s. Give the call a timeout of 200 s and run it in the foreground.
- The code blocks below come from a prototype that passed all these tests. Use them as they stand.
- PR body: `Closes #2391`.

## Review Focus

- A sharp bend: the hole is cut wider than the floor that is drawn, and one sees through the ground. Task 1's `everyHoleInTheGroundHasAFloorFacingUp`.
- A hairpin: a mitred quad folds and its floor faces down. Same test, `hairpin`.
- Two triangles sharing an edge put a cut point at different heights: a crack. Task 2's `opensNoCrack`.
- The ends of a cutting: the joint rule must not extend the corridor past the first or last sample. Task 1's `pastTheEndsOfACutting`.
- The page does not pass `seatAt` on, so only the test is fixed. Task 2 makes the Milchbuck test use the page's own `cutOf`.

---

### Task 1: One mitred outline for the hole, the floor and the wall

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `poc/webgpu-zuerich/js/zuerich-cutting-mesh.js`, `tests/poc-zuerich-cuttings.test.mjs`, `tests/poc-zuerich-cutting-mesh.test.mjs`

- Modify: `poc/webgpu-zuerich/js/zuerich-cuttings.js`
- Modify: `poc/webgpu-zuerich/js/zuerich-cutting-mesh.js`
- Test: `tests/poc-zuerich-cuttings.test.mjs`
- Test: `tests/poc-zuerich-cutting-mesh.test.mjs`

**Interfaces:**
- Produces: a step (`stepOf`, `cuttingStep`, `index.steps`) also has `farA, farB, footA, footB, rimA, rimB`, each `[x, z]`. `hitsAt` inside `createCuttingIndex` also answers in the wedge at a joint. `wallPoint(cutting, k)` keeps its signature and result.

- [ ] **Step 1: Write the failing tests.** Both files need `import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';`. Append to `tests/poc-zuerich-cuttings.test.mjs`:

```js
// #2391: a bend. The corridor is one mitred band, so the wedge on the outside of the joint at (10, 0) belongs to it like the rest.
const BEND = { id: '1:1:0', road: 1, hw: 4, side: 1, pts: [[0, 0, 5, 12], [10, 0, 5, 12], [17, -7, 5, 12]] };
const IN_THE_WEDGE = [10 + 3 * Math.sin(Math.PI / 8), 3 * Math.cos(Math.PI / 8)];   // 3 m out along the mitre

test('createCuttingIndex_atABend_theWedgeBelongsToTheCorridor', () => {
  const index = createCuttingIndex([BEND]);
  const [x, z] = IN_THE_WEDGE;
  assert.equal(index.floorAt(x, z), 5);
  assert.ok(index.shapesAt(x, z).some((shape) => pointInRing(x, z, shape.ring)), 'the terrain is not cut in the wedge');
});

test('createCuttingIndex_atABend_theBenchBehindTheWallRunsOn', () => {
  const [x, z] = [10 + 8 * Math.sin(Math.PI / 8), 8 * Math.cos(Math.PI / 8)];
  assert.equal(createCuttingIndex([BEND]).liftAt(x, z, 0), 12);
});

test('createCuttingIndex_pastTheEndsOfACutting_answersNothing', () => {
  const index = createCuttingIndex([BEND]);
  assert.equal(index.floorAt(-0.5, 2), null);
  assert.equal(index.liftAt(-0.5, 8, 0), 0);
});
```

Append to `tests/poc-zuerich-cutting-mesh.test.mjs`:

```js
// #2391: the terrain is cut along the same mitred outline the floor is drawn on, so nothing is open at a bend -- and on the inside of
// a bend tighter than the corridor is wide, where a mitred quad would fold over, the floor still faces up.
const inPlan = ([a, b, c], x, z) => {
  const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
  const turns = [side(a, b), side(b, c), side(c, a)];
  return turns.every((t) => t >= -1e-4) || turns.every((t) => t <= 1e-4);
};
const BENDS = {
  outside: { ...CUT, pts: [[0, 0, 5, 12], [10, 0, 5, 12], [17, -7, 5, 12]] },
  hairpin: { ...CUT, side: -1, pts: [[0, 0, 5, 12], [4, 0, 5, 12], [5, -2, 5, 12], [4, -4, 5, 12], [0, -4, 5, 12]] }
};

for (const [name, cutting] of Object.entries(BENDS)) {
  test(`cuttingTileSteps_atABend_${name}_everyHoleInTheGroundHasAFloorFacingUp`, () => {
    const bent = createCuttingIndex([cutting]);
    const box = { x0: -40, x1: 40, z0: -40, z1: 40 };
    const floor = triangles(meshOf(finish(cuttingTileSteps(bent, box, stubCache(), 7, fakeLib)), 'cutting-floor'));
    for (const triangle of floor) assert.ok(normalOf(triangle)[1] > 0, `a floor triangle faces down: ${JSON.stringify(triangle)}`);
    let holes = 0;
    for (let x = -10; x <= 25; x += 0.25) {
      for (let z = -20; z <= 10; z += 0.25) {
        if (!bent.shapesAt(x, z).some((shape) => pointInRing(x, z, shape.ring))) continue;
        holes++;
        assert.ok(floor.some((triangle) => inPlan(triangle, x, z)), `the ground is open at (${x}, ${z}) and no floor lies there`);
      }
    }
    assert.ok(holes > 100, `${holes} samples in the hole`);
  });
}

test('cuttingTileSteps_atABend_theWallsMeetOnTheMitre', () => {
  const walls = triangles(meshOf(finish(cuttingTileSteps(createCuttingIndex([BENDS.outside]), { x0: -40, x1: 40, z0: -40, z1: 40 }, stubCache(), 7, fakeLib)), 'cutting-walls'));
  const [x, z] = wallPoint(BENDS.outside, 1);
  const steps = [walls.slice(0, 2), walls.slice(4, 6)];
  for (const upright of steps) {
    assert.ok(upright.flat().some((v) => Math.hypot(v[0] - x, v[2] - z) < 1e-3), 'a wall stops short of the joint');
  }
});
```

- [ ] **Step 2: Run them**

Run: `node --test --test-name-pattern='atABend|pastTheEnds' tests/poc-zuerich-cuttings.test.mjs tests/poc-zuerich-cutting-mesh.test.mjs`
Expected: 3 fail (`theWedgeBelongsToTheCorridor`, `theBenchBehindTheWallRunsOn`, `theWallsMeetOnTheMitre`). The other three pass already and guard the change.

- [ ] **Step 3: The outline.** In `zuerich-cuttings.js` replace `WALL_LINES` and `wallPoint` with:

```js
const LINES = new WeakMap();

// The three lines a cutting is drawn and cut along, mitred at the bends so neighbouring steps share their corners: `far` the far
// carriageway edge, `wall` the foot of the wall, `rim` the back of its coping.
function linesOf(cutting) {
  let lines = LINES.get(cutting);
  if (!lines) {
    const centre = cutting.pts.map(([x, z]) => [x, z]);
    const line = (lat) => offsetPolyline(centre, cutting.side * lat);
    const wall = cutting.hw + CUTTING.kerb;
    lines = { far: line(-cutting.hw), wall: line(wall), rim: line(wall + CUTTING.copingDepth) };
    LINES.set(cutting, lines);
  }
  return lines;
}

/** The foot of the wall at sample `k` of a cutting: its centre line offset by `side * (hw + kerb)`, mitred at the bends. */
export const wallPoint = (cutting, k) => linesOf(cutting).wall[k];

// Twice the signed area of the plan triangle (a, b, c).
const turnOf = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// The outline of a step in plan. On the inside of a bend tighter than the corridor is wide the mitred quad folds over itself (its
// floor would face down): that step keeps its own square ends, which overlap the neighbour's there.
function outlineOf({ cutting, k, ax, az, bx, bz, nx, nz }) {
  const { far, wall, rim } = linesOf(cutting);
  const folds = Math.min(turnOf(far[k], far[k + 1], wall[k + 1]) * cutting.side, turnOf(far[k], wall[k + 1], wall[k]) * cutting.side) <= 1e-6;
  if (!folds) return { farA: far[k], farB: far[k + 1], footA: wall[k], footB: wall[k + 1], rimA: rim[k], rimB: rim[k + 1] };
  const [atA, atB] = [(lat) => [ax + nx * lat, az + nz * lat], (lat) => [bx + nx * lat, bz + nz * lat]];
  const foot = cutting.hw + CUTTING.kerb;
  return { farA: atA(-cutting.hw), farB: atB(-cutting.hw), footA: atA(foot), footB: atB(foot),
    rimA: atA(foot + CUTTING.copingDepth), rimB: atB(foot + CUTTING.copingDepth) };
}
```

In `stepOf`, add `...outlineOf({ cutting, k, ax, az, bx, bz, nx, nz }),` to the returned object, before `wallA`. `wallA`/`wallB` stay: the collision ring uses them. Replace the body of `corridorShapes`:

```js
function corridorShapes({ farA, farB, footA, footB }) {
  return [{ ring: [farA, farB, footB], drops: dropsAlways }, { ring: [farA, footB, footA], drops: dropsAlways }];
}
```

- [ ] **Step 4: The wedge at a joint.** Above `wallRing` add:

```js
// Where (x, z) lies in the wedge at the joint of a step and the next one -- past the end of the one, before the start of the other,
// on the outside of the bend -- as a hit at the shared sample; null anywhere else.
function hitAtJoint(step, next, x, z) {
  if (!next) return null;
  const [dx, dz] = [x - step.bx, z - step.bz];
  if (dx * (step.bx - step.ax) + dz * (step.bz - step.az) <= 0) return null;
  if (dx * (next.bx - next.ax) + dz * (next.bz - next.az) >= 0) return null;
  const [one, other] = [dx * step.nx + dz * step.nz, dx * next.nx + dz * next.nz];
  return { step, u: 1, lat: Math.abs(one) > Math.abs(other) ? one : other, floor: step.floorB, top: step.topB };
}
```

In `createCuttingIndex`, link each step to its follower once, next to `steps`:

```js
  const nextOf = new Map(steps.map((step, i) => [step, steps[i + 1]?.cutting === step.cutting ? steps[i + 1] : null]));
```

and in `hitsAt` use `const hit = hitOn(step, x, z) ?? hitAtJoint(step, nextOf.get(step), x, z);`.

- [ ] **Step 5: The mesh.** In `zuerich-cutting-mesh.js`, `at` becomes `const at = ([x, z], y) => [x, y, z];` and `wallLat` goes. `addFlat` takes the two edges in plan:

```js
function addFlat(out, step, inner, outer, [ya, yb]) {
  const corners = [at(inner[0], ya), at(outer[0], ya), at(outer[1], yb), at(inner[1], yb)];
  addQuad(out, ...(step.cutting.side > 0 ? corners : turned(corners)));
}
```

`addWall` keeps its corner order and uses `step.footA` / `step.footB`. In `addStep`: the floor runs from `[step.farA, step.farB]` to `[step.footA, step.footB]`, the coping from `[step.footA, step.footB]` to `[step.rimA, step.rimB]`. Update the comment of `addFlat` (edges instead of lateral offsets).

- [ ] **Step 6: Run the suites**

Run: `node --test tests/poc-zuerich-cuttings.test.mjs tests/poc-zuerich-cutting-mesh.test.mjs tests/poc-zuerich-terrain.test.mjs tests/poc-zuerich-tile-mesh.test.mjs tests/poc-zuerich-cuttings-data.test.mjs`
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-cuttings.js poc/webgpu-zuerich/js/zuerich-cutting-mesh.js tests/poc-zuerich-cuttings.test.mjs tests/poc-zuerich-cutting-mesh.test.mjs
git commit -m "fix(poc): cut and draw Zürich street cuttings along one mitred outline (#2391)"
```

### Task 2: Each side of the corridor reads its own ground

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `poc/webgpu-zuerich/js/zuerich-terrain.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-terrain.test.mjs`, `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- Modify: `poc/webgpu-zuerich/js/zuerich-cuttings.js`
- Modify: `poc/webgpu-zuerich/js/zuerich-terrain.js`
- Modify: `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`
- Test: `tests/poc-zuerich-terrain.test.mjs`
- Test: `tests/poc-zuerich-milchbuck-cutting.test.mjs`

**Interfaces:**
- Consumes: Task 1's `hitsAt` (answers at joints) and mitred shapes.
- Produces: `index.seatAt(x, z, corners, grounds) -> [y, y, y] | null`: the heights the triangle's `corners` (`[x, y, z]`, y as the grid holds it) count with for the ground at (x, z); `grounds` are their unlifted heights; null where (x, z) is not beside a corridor. `cut.seatAt` is optional in `terrainSurface`. `cutOf(view)` is exported from `zuerich-tile-mesh.js`.

- [ ] **Step 1: Write the failing terrain tests.** Append to `tests/poc-zuerich-terrain.test.mjs`:

```js
// #2391: a narrow cutting whose grid row at z = 4 stands inside the corridor (lat 1.5). It is lifted for the bench behind the wall
// (z = 6 on), but its triangles also reach over the far carriageway edge (z = 0.5): the ground there must not tilt up with it.
const NARROW = createCuttingIndex([{ id: '1:1:0', road: 1, hw: 2, side: 1, pts: [[-20, 2.5, 5, 12], [0, 2.5, 5, 12], [20, 2.5, 5, 12]] }]);

test('terrainSurface_withANarrowCutting_theGroundAcrossTheRoadStaysAndTheBenchIsLevel', () => {
  const { positions, indices } = terrainSurface(DITCH, DITCH_BOX, NARROW);
  const heights = { across: [], bench: [] };
  for (const v of indices) {
    const [y, z] = [positions[v * 3 + 1], positions[v * 3 + 2]];
    if (z <= 0.5 + 1e-3) heights.across.push(y);
    if (z >= 6 - 1e-3 && z <= 12) heights.bench.push(y);
  }
  assert.ok(heights.across.length > 0 && heights.bench.length > 0);
  assert.ok(heights.across.every((y) => Math.abs(y - 5) < 1e-3), `the ground across the road rises to ${Math.max(...heights.across)}`);
  assert.ok(heights.bench.every((y) => Math.abs(y - 12) < 1e-3), `the bench sags to ${Math.min(...heights.bench)}`);
});

// Two triangles that share an edge move its cut points alike: no two drawn vertices at one plan point differ in height.
test('terrainSurface_withANarrowCutting_opensNoCrack', () => {
  const { positions, indices } = terrainSurface(DITCH, DITCH_BOX, NARROW);
  const seen = new Map();
  for (const v of new Set(indices)) {
    const key = `${positions[v * 3].toFixed(3)} ${positions[v * 3 + 2].toFixed(3)}`;
    const y = positions[v * 3 + 1];
    assert.ok(Math.abs((seen.get(key) ?? y) - y) < 1e-3, `a crack at ${key}: ${seen.get(key)} against ${y}`);
    seen.set(key, y);
  }
});
```

- [ ] **Step 2: Make the todo real.** In `tests/poc-zuerich-milchbuck-cutting.test.mjs`:
  - Import `cutOf` from `../poc/webgpu-zuerich/js/zuerich-tile-mesh.js` and replace the whole `pageCut` object with `const pageCut = cutOf({ tunnels: tunnelIndex, cuttings: cuttingIndex });`, so the test measures what the page builds.
  - Delete `SEAM_AT`, `SEAM_REACH`, `SEAM_AREA`, `SEAM_SLOPE`, `isSeamPiece`, their comment, the `exceptSeam` option of `steepestTriangleInRegion` and the `test.todo`. Correct the comments that mention the known seam pieces.
  - `test_milchbuckRamp_betweenPortals37And44_noShards` calls `steepestTriangleInRegion(RAMP)`. It is now the assertion for #2391. Keep `NEEDLE_AREA`.

- [ ] **Step 3: Export `cutOf`** in `zuerich-tile-mesh.js` (`export const cutOf`), without `seatAt` yet, and run both.

Run: `node --test --test-name-pattern='ANarrowCutting|Ramp.*noShards' tests/poc-zuerich-terrain.test.mjs tests/poc-zuerich-milchbuck-cutting.test.mjs`
Expected: `theGroundAcrossTheRoadStaysAndTheBenchIsLevel` fails (rises to 5.875) and `noShards` fails with 7 triangles, the steepest 1.15. `opensNoCrack` passes.

- [ ] **Step 4: `seatAt` in the index.** In `zuerich-cuttings.js` add next to `SHAPE_PAD`:

```js
const SEAT_SLACK = 0.005;   // m: a point the clip put on the corridor's outline counts as beside it (the outline is rounded to mm)
```

and in `createCuttingIndex`, after `liftAt`:

```js
  // What lies at (x, z), for seatAt: whether it is ground beside a corridor at all (`beside`), and the cuttings whose wall it is behind.
  function sidesAt(x, z) {
    const behind = [];
    let beside = false;
    for (const { step: { cutting }, lat } of hitsAt(x, z)) {
      if (lat <= SEAT_SLACK - cutting.hw) beside = true;
      if (lat < cutting.hw + CUTTING.kerb - SEAT_SLACK || lat > cutting.hw + CUTTING.probe) continue;
      beside = true;
      behind.push(cutting);
    }
    return { beside, behind };
  }

  // The height of the grid point `corner` as the ground on the far side of the corridor (`behind` empty) or behind a wall reads it.
  function cornerAs([x, y, z], ground, behind) {
    const inside = hitsAt(x, z).filter(({ step: { cutting }, lat }) => lat >= -cutting.hw && lat <= cutting.hw + CUTTING.kerb);
    if (inside.length === 0) return y;
    const tops = inside.filter(({ step }) => behind.includes(step.cutting)).map(({ top }) => top);
    return Math.max(ground, topOver(x, z, behindWall) ?? ground, ...tops);
  }

  function seatAt(x, z, corners, grounds) {
    const { beside, behind } = sidesAt(x, z);
    return beside ? corners.map((corner, k) => cornerAs(corner, grounds[k], behind)) : null;
  }
```

Return `seatAt` with the others and add it to the list in the doc comment of `createCuttingIndex`.

- [ ] **Step 5: Use it in the clip.** In `zuerich-terrain.js` add above `NO_SHAPES`:

```js
// The weights of the plan point (x, z) on the corners of the triangle (a, b, c).
function weightsOn([a, b, c], x, z) {
  const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
  return [u, v, 1 - u - v];
}

/**
 * #2391: moves a point the cut added to the triangle onto the ground of its own side of the corridor (`cut.seatAt`): a grid point
 * inside the corridor counts as lifted for the ground behind the wall and as not lifted for the ground across the road. The triangle's own
 * corners stay. The new height depends on the point and the corners it lies between only, so two triangles sharing an edge agree.
 */
function seating(terrain, cut, corners) {
  const grounds = corners.map(([x, , z]) => heightAt(terrain, x, z));
  return (point) => {
    const [x, , z] = point;
    if (corners.some((corner) => corner[0] === x && corner[2] === z)) return point;
    const heights = cut.seatAt(x, z, corners, grounds);
    if (heights === null) return point;
    const weights = weightsOn(corners, x, z);
    return [x, weights.reduce((sum, weight, k) => sum + weight * heights[k], 0), z];
  };
}
```

`addTriangle` gets `terrain` as its second parameter (both calls pass it). Before the loop over `keptPieces(corners, shapes)` add `const seated = cut.seatAt ? seating(terrain, cut, corners) : (point) => point;` and write `vertexOf(mesh, seated(point))`. The split itself still runs on the unchanged `corners`. Mention `cut.seatAt` in the doc comment of `terrainSurfaceSteps`.

- [ ] **Step 6: Pass it on.** In `cutOf` add `seatAt: view.cuttings.seatAt`.

- [ ] **Step 7: Run everything of the PoC**

Run: `node --test tests/poc-zuerich-milchbuck-cutting.test.mjs`
Expected: all pass, no todo.

Run: `node --test $(ls tests/poc-zuerich*.test.mjs | grep -v milchbuck)`
Expected: all pass.

If `noShards` still finds a triangle, stop and report its place and slope in the PR. Do not add an exception.

- [ ] **Step 8: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-cuttings.js poc/webgpu-zuerich/js/zuerich-terrain.js poc/webgpu-zuerich/js/zuerich-tile-mesh.js tests/poc-zuerich-terrain.test.mjs tests/poc-zuerich-milchbuck-cutting.test.mjs
git commit -m "fix(poc): no steep seam pieces beside Zürich street cuttings (#2391)"
```

### Task 3: README and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- Modify: `poc/webgpu-zuerich/README.md`
- Modify: `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:** none.

- [ ] **Step 1: README**, section "Street cuttings", after the paragraph that starts "A cutting is drawn like a portal's". Add:

```markdown
The hole, the floor and the wall share **one outline, mitred at the bends** (#2391), so nothing is open where two samples meet; a step
in a bend tighter than the corridor is wide keeps its square ends. The grid points inside the corridor count as lifted only for the
ground behind the wall. For the ground across the road they keep their own height (`seatAt`), so the lift does not tilt it.
```

- [ ] **Step 2: Changelog**, first entry under `[Unreleased]` / `### Fixed`. Replace the time with the output of `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` An den **Einschnitten** liegt der Boden sauber an: in den Kurven schliessen **Mauer** und Belag lückenlos aneinander, und am Strassenrand gegenüber der Mauer stehen keine steilen **Splitter** mehr, auch nicht an der Milchbuck-Rampe.
  - en: The ground at the **cuttings** now fits cleanly: in bends the **wall** and the paving join without gaps, and no steep **shards** stand at the road edge opposite the wall any more, the Milchbuck ramp included.
```

- [ ] **Step 3: Commit**

```bash
git add poc/webgpu-zuerich/README.md poc/webgpu-zuerich/CHANGELOG.md
git commit -m "docs(poc): the mitred outline of the Zürich cuttings (#2391)"
```

- [ ] **Step 4: Open the PR.** Say in its body that the geometry is tested in node only and that the look needs a check on the local GPU browser before the merge: the Milchbuck ramp near (-440, -1452), and the bends of cutting `1256702487:-1:0`, whose joints are among the tightest.
