// #2845: building a tile no longer stalls a frame. The shortcuts taken for that give the very same answers as the plain way, and the
// builders that used to do a whole sidewalk, church or road bed in one go stop in between.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { clipRing, clipToColumn, clipToRow } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { gradeTile, indexBed } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { createCuttingIndex, CUTTING } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { walkSurfaceSteps } from '../poc/webgpu-zuerich/js/zuerich-walk-mesh.js';
import { landmarkGeometry, landmarkGeometrySteps } from '../poc/webgpu-zuerich/js/zuerich-landmark-plan.js';
import { drivableNear } from '../poc/webgpu-zuerich/js/zuerich-squares.js';
import { pileFootprint } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';
import { streetEdge } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { createTramIndex } from '../poc/webgpu-zuerich/js/zuerich-tram-marks.js';
import { clearRoads, clearRoadsSteps } from '../poc/webgpu-zuerich/js/zuerich-road-facade.js';
import { stepTally, resetStepTally, startStep, note, spend, STEP_WORK } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const tile = readJson('tiles/13_8.json');

// Runs a generator to its end; returns its value, its number of steps and the largest load of one.
function run(steps) {
  startStep();
  for (let count = 1, most = 0; ; count++) {
    resetStepTally();
    const step = steps.next();
    most = Math.max(most, stepTally.load);
    if (step.done) return { value: step.value, count, most };
  }
}

// clipRing as it was: one keep test and one cut per box edge.
function plainClip(ring, { x0, x1, z0, z1 }) {
  const edges = [[(p) => p[0] >= x0, 0, x0], [(p) => p[0] <= x1, 0, x1], [(p) => p[1] >= z0, 1, z0], [(p) => p[1] <= z1, 1, z1]];
  let output = ring;
  for (const [keep, axis, bound] of edges) {
    const input = output;
    output = [];
    input.forEach((current, i) => {
      const previous = input[(i + input.length - 1) % input.length];
      const t = (bound - previous[axis]) / (current[axis] - previous[axis]);
      if (keep(current) !== keep(previous)) output.push([previous[0] + (current[0] - previous[0]) * t, previous[1] + (current[1] - previous[1]) * t]);
      if (keep(current)) output.push(current);
    });
  }
  return output.length >= 3 ? output : [];
}

test('clipToColumnThenRow_everyCellOfRealSidewalks_isClipRingBitForBit', () => {
  let cells = 0;
  for (const { ring } of tile.walks.slice(0, 40)) {
    const [xs, zs] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    for (let x0 = Math.floor(Math.min(...xs) / 4) * 4; x0 < Math.max(...xs); x0 += 4) {
      const part = clipToColumn(ring, { x0, x1: x0 + 4 });
      for (let z0 = Math.floor(Math.min(...zs) / 4) * 4; z0 < Math.max(...zs); z0 += 4) {
        const box = { x0, x1: x0 + 4, z0, z1: z0 + 4 };
        const plain = plainClip(ring, box);
        assert.deepEqual(clipToRow(part, box), plain);
        assert.deepEqual(clipRing(ring, box), plain);
        cells++;
      }
    }
  }
  assert.ok(cells > 1000, `${cells} cells`);
});

test('gradeTile_bedSortedByPlace_writesWhatAWalkOverAllPointsWrites', () => {
  const hdr = { x0: 496, z0: -504, step: 4, w: 130, h: 130 };   // over the borders of the squares the bed is sorted into
  const points = [];
  for (let k = 0; k < 20000; k++) points.push([Math.round(Math.sin(k) * 300) * 4, Math.round(Math.cos(k * 1.7) * 300) * 4, k]);
  indexBed(points);
  const heights = { hdr, data: new Float32Array(hdr.w * hdr.h) };
  gradeTile(heights, [], [], points);
  const plain = new Float32Array(hdr.w * hdr.h);
  for (const [x, z, y] of points) {
    const [i, j] = [(x - hdr.x0) / 4, (z - hdr.z0) / 4];
    if (i >= 0 && j >= 0 && i < hdr.w && j < hdr.h) plain[j * hdr.w + i] = y;   // the later point wins
  }
  assert.ok(plain.some((y) => y !== 0));
  assert.deepEqual(heights.data, plain);
});

test('cuttingIndex_askedInAnyOrder_answersTheSame', () => {
  const index = createCuttingIndex(readJson('cuttings.json').cuttings, { endClear: CUTTING.endClear });
  const near = index.steps.filter((_, k) => k % 97 === 0).flatMap((step) => [-9, -3, 0, 2, 5, 9].map((lat) => [step.ax + step.nx * lat, step.az + step.nz * lat]));
  const ask = ([x, z]) => [index.floorAt(x, z), index.liftAt(x, z, 1), index.groundAt(x, z, () => 1), index.roadAt(x, z, () => 1, 0)];
  const first = near.map(ask);
  const again = [...near].reverse().map((point) => { ask(near[0]); return ask(point); }).reverse();
  assert.ok(near.length > 100);
  assert.deepEqual(again, first);
});

test('walkSurfaceSteps_denseTile_stopsWithinASidewalk', () => {
  const cuttings = createCuttingIndex(readJson('cuttings.json').cuttings);
  const lib = { THREE: { Vector2: class {}, ShapeUtils: { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) } } };
  const groundAt = (x, z) => cuttings.roadAt(x, z, () => 0) ?? 0;
  const { value, count, most } = run(walkSurfaceSteps(tile.walks, groundAt, lib, cuttings));
  assert.ok(count > tile.walks.length / 2, `${count} steps for ${tile.walks.length} sidewalks`);
  assert.ok(most <= 2, `${most} steps of work in one step`);
  assert.equal(value.positions.length, value.uvs.length / 2 * 3);
  assert.equal(value.positions.length, value.colors.length);
});

test('landmarkGeometrySteps_manyFaces_stopsAndGivesTheSameModel', () => {
  const raw = [];
  for (let k = 0; k < 400; k++) raw.push(k, 0, 0, k + 1, 0, 0, k + 1, 8 + (k % 3), 0, k, 8, 0, k + 1, 8, 0, k, 8, -6);
  const { value, count } = run(landmarkGeometrySteps(new Float32Array(raw), 'kirche', () => 0));
  assert.ok(count > 5, `${count} steps`);
  assert.deepEqual(value, landmarkGeometry(new Float32Array(raw), 'kirche', () => 0));
});

test('drivableNear_realRoads_isTheDistanceToEveryRoad', () => {
  const near = drivableNear(tile.roads);
  const drivable = tile.roads.filter((road) => !['pedestrian', 'footway', 'path', 'steps', 'cycleway', 'track', 'bridleway', 'corridor', 'platform'].includes(road.cls));
  const gap = (x, z, pts) => Math.min(...pts.slice(1).map(([bx, bz], i) => {
    const [ax, az] = pts[i];
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  }));
  let yes = 0;
  for (let x = tile.box.x0; x < tile.box.x1; x += 11) {
    for (let z = tile.box.z0; z < tile.box.z1; z += 11) {
      const plain = drivable.some((road) => gap(x, z, road.pts) <= Math.max(road.w || 4, 2.5) / 2 + 1);
      assert.equal(near(x, z), plain, `(${x}, ${z})`);
      yes += plain;
    }
  }
  assert.ok(yes > 20, `${yes} points on a road`);
});

test('streetEdge_farSegmentsSkipped_picksTheSameWall', () => {
  const streets = tile.roads.map((road) => road.pts);
  const far = [[1e6, 1e6], [1e6 + 1, 1e6]];
  for (const { ring } of tile.buildings.slice(0, 60)) {
    const edge = streetEdge(ring, streets);
    // the order of the streets decides what can be skipped, not the answer
    assert.equal(streetEdge(ring, [far, ...[...streets].reverse()]), edge);
  }
});

test('pileFootprint_houseBesideAndInTheWater_onlyTheOneInsideStandsOnPiles', () => {
  const water = [{ level: 7, rings: [[[0, 0], [100, 0], [100, 100], [0, 100]]] }];
  const house = (x) => ({ id: 1, h: 4, ring: [[x, 10], [x + 8, 10], [x + 8, 18], [x, 18]] });
  assert.equal(pileFootprint(house(20), water)?.level, 7);
  assert.equal(pileFootprint(house(120), water), null);
  assert.equal(pileFootprint(house(96), water), null);
});

test('tramIndex_waysOutsideTheBox_changeNothing', () => {
  const inside = [[-5, 3], [15, 3]];
  const box = { x0: 0, x1: 10, z0: 0, z1: 10 };
  assert.deepEqual(createTramIndex([[[50, 50], [60, 60]], inside, [[-9, 20], [30, 20]]]).inBox(box), createTramIndex([inside]).inBox(box));
  assert.equal(createTramIndex([[[0, 0], [0, 10]], [[10, 0], [10, 10]]]).inBox(box).length, 1);   // the half-open box, as before
});

test('clearRoadsSteps_denseTile_stopsAndGivesTheSameRoads', () => {
  const { value, count } = run(clearRoadsSteps(tile.roads, tile.buildings));
  assert.ok(count > 3, `${count} steps`);
  assert.deepEqual(value, clearRoads(tile.roads, tile.buildings));
});

test('note_workDeepInAQuery_endsTheStepAtTheNextSpend', () => {
  startStep();
  assert.equal(spend('cutStep', 1), false);
  note('cutStep', STEP_WORK.cutStep);
  assert.equal(spend('cutStep', 1), true);
  assert.equal(spend('cutStep', 1), false);
});
