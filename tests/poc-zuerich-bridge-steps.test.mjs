// #1551 Task 25 fix round 4: a tile's bridges are built in steps bounded by counted work (a long footbridge's railing posts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bridgeBufferSteps, bridgeBuffers } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';
import { bridgesFromPieces, bridgePieces, resolveBridges, pierStations, pierColumns, PIER_COLUMN } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { STEP_WORK, stepTally, resetStepTally, startStep } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';

const ground = () => 400;

test('bridgeBuffers_footbridges9_3_stepsAreBoundedByWork', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/tiles/9_3.json', import.meta.url)));
  const { pieces } = bridgesFromPieces(data.bridges, ground);
  const longest = Math.max(...pieces.filter((piece) => piece.foot).map((piece) => piece.pts.length));
  assert.ok(longest >= 100, `${longest} points: a long footbridge`);
  startStep();
  const steps = bridgeBufferSteps(pieces, [], ground);
  let points = 0;
  let most = 0;
  let count = 0;
  for (let step = null; !step?.done; count++) {
    resetStepTally();
    step = steps.next();
    const laid = stepTally.units.point ?? 0;
    points += laid;
    most = Math.max(most, laid);
    assert.ok(stepTally.load <= 1 + stepTally.largest, `step ${count}: ${stepTally.load} steps of work`);
  }
  assert.ok(points > 4 * STEP_WORK.point, `${points} railing points counted: the railings are worked on`);
  // a step holds its budget plus the bar that crossed it (four offset rows of the longest deck)
  assert.ok(most <= STEP_WORK.point + 4 * longest, `${most} points in one step (a step is ${STEP_WORK.point})`);
});

test('bridgeBuffers_inSteps_sameAsInOneGo', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/tiles/9_3.json', import.meta.url)));
  const { pieces } = bridgesFromPieces(data.bridges, ground);
  const steps = bridgeBufferSteps(pieces, [], ground);
  let step;
  do step = steps.next(); while (!step.done);
  assert.deepEqual(step.value, bridgeBuffers(pieces, [], ground));
});

// #1791: what the mesh draws under the Hardbrücke. A deck of 9 m over its bank 20 m below, and the 6 m footway stub from the
// deck down to that bank which OSM tags as a plain `footway` (the tester saw its slab as a tilted wall).
const deckRoad = { n: 'Hardbrücke', cls: 'primary', w: 9, bridge: true, pts: [[0, 0], [60, 0]], tlm: [[0, 22.9], [60, 22.9]] };
const stairRoad = { n: '', cls: 'footway', w: 3, bridge: true, pts: [[20, 5], [20, 11]] };
const bank = () => 2;

// A buffer's triangles as their three corners ([x, y, z]), and a triangle's unit normal (three's: (c - b) x (a - b)).
const trianglesOf = ({ positions, indices }) => Array.from({ length: indices.length / 3 }, (_, t) =>
  [0, 1, 2].map((k) => indices[t * 3 + k] * 3).map((i) => [positions[i], positions[i + 1], positions[i + 2]]));

function normalOf([a, b, c]) {
  const [u, v] = [c, a].map((p) => p.map((value, k) => value - b[k]));
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...n) || 1;
  return n.map((value) => value / length);
}

test('bridgeBuffers_stairStub_hasNoSlabAndNoRailing', () => {
  // resolved, not just pieced: the mesh draws the railing over the stretches where the piece's parapet walls stand (#1790)
  const stub = resolveBridges([deckRoad, stairRoad], () => 13.3).pieces.find((piece) => piece.road === stairRoad);
  const steep = bridgeBuffers([stub], [], () => 13.3);
  assert.equal(steep.concrete.indices.length, 0, 'a stair stub gets no slab');
  assert.equal(steep.steel.indices.length, 0, 'and no railing');
  const laidFlat = bridgeBuffers([{ ...stub, prof: [[0, 13.3], [stub.len, 13.3]] }], [], () => 13.3);
  assert.ok(laidFlat.concrete.indices.length > 0, 'the same piece laid flat is a footbridge with a slab');
  assert.ok(laidFlat.steel.indices.length > 0, 'and a railing');
});

// #1790: the drawn parapet follows the collision walls. The walls were already left open where a carriageway meets the deck
// (parapetWalls), but both sides were drawn over the whole deck -- 160 m of parapet stood in the Europabrücke carriageways.
test('bridgeBuffers_parapetOnlyWhereWallsStand', () => {
  const [piece] = bridgePieces([{ n: '', cls: 'secondary', w: 8, bridge: true, pts: [[0, 0], [40, 0]], tlm: [[0, 10], [40, 10]] }], () => 5);
  piece.walls = [{ side: 1, t: [0, 20], y: 10, ring: [] }, { side: -1, t: [0, 40], y: 10, ring: [] }];
  const { stone } = bridgeBuffers([piece], [], () => 5);
  const p = stone.positions;
  assert.ok(p.length > 0, 'the parapet is drawn');
  for (let i = 0; i < p.length; i += 3) assert.ok(!(p[i] > 20.5 && p[i + 2] > 3.9), `parapet at x ${p[i]}`);
  assert.ok(Array.from({ length: p.length / 3 }, (_, k) => k * 3).some((i) => p[i] > 20.5 && p[i + 2] < -3.9), 'the other side is drawn whole');
});

test('bridgeBuffers_railingOnlyWhereWallsStand', () => {
  const [piece] = bridgePieces([{ n: '', cls: 'footway', w: 3, bridge: true, pts: [[0, 0], [40, 0]], tlm: [[0, 10], [40, 10]] }], () => 5);
  piece.walls = [{ side: 1, t: [0, 20], y: 10, ring: [] }, { side: -1, t: [0, 40], y: 10, ring: [] }];
  const { steel } = bridgeBuffers([piece], [], () => 5);
  const p = steel.positions;
  assert.ok(p.length > 0, 'the railing is drawn');
  for (let i = 0; i < p.length; i += 3) assert.ok(!(p[i] > 20.5 && p[i + 2] > 1.4), `railing at x ${p[i]}`);
  assert.ok(Array.from({ length: p.length / 3 }, (_, k) => k * 3).some((i) => p[i] > 20.5 && p[i + 2] < -1.4), 'the other side is drawn whole');
});

test('bridgeBuffers_pier_isClosedUprightColumns', () => {
  for (const w of [9, 20]) {
    const [deck] = bridgePieces([{ ...deckRoad, w }], bank);
    const triangles = trianglesOf(bridgeBuffers([deck], [], bank).concrete);
    const columns = pierStations(deck).flatMap((t) => pierColumns(deck, t));
    assert.ok(columns.length >= 6, `${w} m deck: ${columns.length} columns`);
    let claimed = 0;
    for (const column of columns) {
      const where = `${w} m deck, column at ${column.x.toFixed(1)}/${column.z.toFixed(1)}`;
      // every triangle drawn around the column's centre, from well outside it (2.5 m): a wall slab across the deck is not one
      const mine = triangles.filter((tri) => tri.every(([x, , z]) => Math.hypot(x - column.x, z - column.z) < 2.5));
      claimed += mine.length;
      assert.equal(mine.length, 12, `${where}: a closed box of 12 triangles`);
      const normals = mine.map(normalOf);
      assert.equal(normals.filter((n) => Math.abs(n[1]) < 1e-6).length, 8, `${where}: four upright faces, no tilted one`);
      assert.equal(normals.filter((n) => n[1] > 1 - 1e-6).length, 2, `${where}: a top cap`);
      assert.equal(normals.filter((n) => n[1] < -1 + 1e-6).length, 2, `${where}: a bottom cap`);
      for (const [axis, name] of [[0, 'x'], [2, 'z']]) {
        const values = mine.flat().map((corner) => corner[axis]);
        const extent = Math.max(...values) - Math.min(...values);
        assert.ok(extent <= PIER_COLUMN.side + 0.01, `${where}: ${extent.toFixed(2)} m across in ${name}`);
      }
    }
    assert.equal(claimed, 12 * columns.length, `${w} m deck: no triangle counted twice`);
  }
});
