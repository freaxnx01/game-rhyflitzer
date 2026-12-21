// PoC Zürich (#2378): the yellow dashed Velostreifen lines of one tile -- laid on the road surface as the roads stage
// drew it (#1902's ribbon laying, shared): one `bike-lane-lines` mesh on the shared crossing material, 0.04 m over the
// ribbon triangle planes, never past the road edge, never on an overhead deck, none within 3 m of a zebra crossing's
// centre. three.js is not installed in node: tiny fakes through the `lib` argument, and a stub material cache that
// never calls the factories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bikeLaneDashes } from '../poc/webgpu-zuerich/js/zuerich-bike-lane-marks.js';
import { bikeLaneTileSteps } from '../poc/webgpu-zuerich/js/zuerich-bike-lane-mesh.js';
import { CELL, MARK_LIFT } from '../poc/webgpu-zuerich/js/zuerich-crossing-mesh.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeVertexNormals() {}
  computeBoundingSphere() {}
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = { THREE: { Group: FakeGroup, Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute }, tsl: {} };
const stubCache = () => ({ get: (key, layer) => ({ key, layer }) });

const finish = (steps) => {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

// the dashes sample this: the far end of a road lies higher than the near one
const groundAt = (x, z) => 3 + x * 0.01 + z * 0.001;
const ROAD = { pts: [[0, 0], [60, 0]], w: 7, mark: 'cycle-right' };   // dashes at x 6..9, 12..15 ... 48..51, z ±2
const CROSSINGS = [];

const build = (roads, crossings = CROSSINGS, ribbon = null) =>
  finish(bikeLaneTileSteps(roads, crossings, groundAt, stubCache(), 7, fakeLib, ribbon));

const vertices = (mesh) => {
  const array = mesh.geometry.getAttribute('position').array;
  return Array.from({ length: array.length / 3 }, (_, k) => [array[k * 3], array[k * 3 + 1], array[k * 3 + 2]]);
};

// A ribbon: one flat quad over the box at `y` (wound up), as the roads stage hands its plain surface.
const sheet = (y, box = { x0: 0, x1: 60, z0: -10, z1: 10 }) => ({
  positions: [box.x0, y, box.z0, box.x0, y, box.z1, box.x1, y, box.z1, box.x1, y, box.z0],
  indices: [0, 1, 2, 0, 2, 3]
});
const layered = (...sheets) => sheets.reduce((out, part) => {
  const base = out.positions.length / 3;
  return { positions: [...out.positions, ...part.positions], indices: [...out.indices, ...part.indices.map((k) => base + k)] };
}, { positions: [], indices: [] });

// The quad of the dash that starts at arc `minX` (the road is straight, so one quad per dash).
const minX = (quad) => Math.min(...quad.map(([x]) => x));
const dashQuad = (startX, road = ROAD) => bikeLaneDashes(road).find((quad) => Math.abs(minX(quad) - startX) < 1e-9);

test('bikeLaneTileSteps_cycleRoad_oneLinesMeshOnTheCrossingMaterial', () => {
  const group = build([ROAD], CROSSINGS, sheet(3.25));
  assert.ok(group, 'no group');
  assert.equal(group.name, 'bike-lane');
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['bike-lane-lines']);
  const mesh = group.children[0];
  assert.deepEqual(mesh.material, { key: 'crossing', layer: 'detail' });
  assert.equal(mesh.receiveShadow, true);
  assert.equal(mesh.castShadow, false);
  const cell = mesh.geometry.getAttribute('tileCell');
  assert.equal(cell.count, mesh.geometry.getAttribute('position').count);
  assert.ok(cell.array.every((value) => value === 7));
  for (const [x, y, z] of vertices(mesh)) {
    assert.ok(Math.abs(y - (3.25 + MARK_LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not ${MARK_LIFT} m over the drawn ribbon at 3.25`);
  }
});

test('bikeLaneTileSteps_dashesLieInsideTheRibbonsTriangles_nonePastTheEdge', () => {
  const mesh = build([ROAD], CROSSINGS, sheet(3.25)).children[0];
  const triangles = mesh.geometry.index.array;
  const positions = mesh.geometry.getAttribute('position').array;
  for (const [x, y, z] of vertices(mesh)) {
    let inside = false;
    for (let t = 0; t < triangles.length && !inside; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => triangles[t + k] * 3);
      const d = (positions[b + 2] - positions[c + 2]) * (positions[a] - positions[c])
        + (positions[c] - positions[b]) * (positions[a + 2] - positions[c + 2]);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((positions[b + 2] - positions[c + 2]) * (x - positions[c]) + (positions[c] - positions[b]) * (z - positions[c + 2])) / d;
      const l2 = ((positions[c + 2] - positions[a + 2]) * (x - positions[c]) + (positions[a] - positions[c]) * (z - positions[c + 2])) / d;
      inside = l1 >= -1e-9 && l2 >= -1e-9 && 1 - l1 - l2 >= -1e-9;
    }
    assert.ok(inside, `a corner at (${x}, ${z}) lies outside every ribbon triangle, past the road edge`);
  }
});

// a sloped ribbon: the dashes follow its plane, not the ground under it
test('bikeLaneTileSteps_slopedRibbon_followsThePlane', () => {
  const sloped = {
    positions: [0, 3, -10, 0, 3, 10, 60, 13, 10, 60, 13, -10],
    indices: [0, 1, 2, 0, 2, 3]
  };
  const mesh = build([ROAD], CROSSINGS, sloped).children[0];
  for (const [x, y, z] of vertices(mesh)) {
    const plane = 3 + (x / 60) * 10;
    assert.ok(Math.abs(y - (plane + MARK_LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the ribbon's plane at ${plane}`);
    assert.ok(Math.abs(y - (groundAt(x, z) + MARK_LIFT)) > 1e-3, `a corner at (${x}, ${z}) lies on the ground, not on the ribbon`);
  }
});

// a zebra crossing replaces the line: a dash whose middle lies within 3 m of a crossing centre is left out
test('bikeLaneTileSteps_zebraCentreNearby_dropsThatDash', () => {
  const near = (mesh, quad, eps) => vertices(mesh).some(([x, , z]) =>
    quad.some(([qx, qz]) => Math.hypot(x - qx, z - qz) < eps));
  const has = (mesh, startX) => {
    const quad = dashQuad(startX);
    assert.ok(quad, `no dash at ${startX}`);
    return near(mesh, quad, 1e-6);
  };
  // the dash [12, 15] holds its centre at x 13.5: 1 m from the crossing at 14.5 -- dropped; 10 m from 23.5 -- drawn
  const dropped = build([ROAD], [[14.5, 2, 0, 7, 0]], sheet(3.25)).children[0];
  assert.equal(has(dropped, 12), false, 'a dash 1 m from a zebra centre is drawn');
  assert.equal(has(dropped, 6), true, 'a dash 7 m from a zebra centre is dropped');
  assert.equal(has(dropped, 18), true, 'a dash 5 m from a zebra centre is dropped');
  const kept = build([ROAD], [[23.5, 2, 0, 7, 0]], sheet(3.25)).children[0];
  assert.equal(has(kept, 12), true, 'a dash 10 m from a zebra centre is dropped');
});

test('bikeLaneTileSteps_noCycleMarkOrTooNarrow_null', () => {
  assert.equal(build([{ ...ROAD, mark: 'centre' }], CROSSINGS, sheet(3.25)), null, 'mark centre');
  assert.equal(build([{ ...ROAD, mark: 'none' }], CROSSINGS, sheet(3.25)), null, 'mark none');
  assert.equal(build([{ pts: [[0, 0], [60, 0]], w: 5.4, mark: 'cycle-right' }], CROSSINGS, sheet(3.25)), null, 'w 5.4');
  assert.equal(build([{ ...ROAD, bridge: true }], CROSSINGS, sheet(3.25)), null, 'a bridge road');
  assert.equal(build([{ pts: [[0, 0], [11, 0]], w: 7, mark: 'cycle-right' }], CROSSINGS, sheet(3.25)), null, 'too short for a dash');
  assert.equal(build([], CROSSINGS, sheet(3.25)), null, 'no roads');
});

// a deck 5 m over the street the lanes run along: the dashes stay on the street below (bridgeAccepts reach)
test('bikeLaneTileSteps_underABridgeDeck_staysOnTheRoadBelow', () => {
  const mesh = build([ROAD], CROSSINGS, layered(sheet(3.1), sheet(8.1))).children[0];
  for (const [x, y, z] of vertices(mesh)) {
    assert.ok(Math.abs(y - (3.1 + MARK_LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the street ribbon at 3.1`);
  }
});

// a tile built without its roads stage: each dash is one quad on the ground plus both lifts
test('bikeLaneTileSteps_withoutARibbon_quadsOnTheGround', () => {
  const mesh = build([ROAD], CROSSINGS, null).children[0];
  const expected = bikeLaneDashes(ROAD);
  const verts = vertices(mesh);
  assert.equal(verts.length, expected.length * 4, 'one quad per dash');
  for (const [x, y, z] of verts) {
    assert.ok(Math.abs(y - (groundAt(x, z) + 0.06 + MARK_LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}`);
  }
  assert.equal(mesh.geometry.index.array.length, expected.length * 6, 'two triangles per dash');
});

// the streamer builds a tile in steps bounded by counted work: a tile of many cycle roads yields between batches
test('bikeLaneTileSteps_manyRoads_yieldsBetweenBoundedSteps', () => {
  const roads = Array.from({ length: 500 }, (_, k) => ({ ...ROAD, pts: [[k * 0.01, 0], [k * 0.01 + 60, 0]] }));
  const steps = bikeLaneTileSteps(roads, CROSSINGS, groundAt, stubCache(), 3, fakeLib, sheet(3.25));
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) break;
    yields++;
  }
  assert.ok(yields >= 1, `${yields} yields for 500 cycle roads`);
  const one = bikeLaneTileSteps([ROAD], CROSSINGS, groundAt, stubCache(), 3, fakeLib, sheet(3.25));
  let small = 0;
  for (;;) { const step = one.next(); if (step.done) break; small++; }
  assert.equal(small, 0, 'one road is one step');
});