// PoC Zürich (#2412): the tram rails of one tile -- laid onto the road surface as the roads stage drew it (#1902's
// ribbon laying, shared), flush with the asphalt: 0.06 m over the ribbon's plane (2 cm over the paint, so a rail
// crossing a zebra never z-fights with it), cut at the road's edge, never on an overhead deck. A way off the drawn
// road lies on the ground instead, the same rails. One `tram-rails` mesh on the dark steel tram material. three.js is
// not installed in node: tiny fakes through the `lib` argument, and a stub material cache that never calls the
// factories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRAM } from '../poc/webgpu-zuerich/js/zuerich-tram-marks.js';
import { tramTileSteps } from '../poc/webgpu-zuerich/js/zuerich-tram-mesh.js';
import { ROAD_LIFT } from '../poc/webgpu-zuerich/js/zuerich-crossing-mesh.js';
import { MARKING_COLOURS } from '../poc/webgpu-zuerich/js/zuerich-marking-colours.js';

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

// the rails sample this: the far end of the way lies higher than the near one
const groundAt = (x, z) => 3 + x * 0.01 + z * 0.001;

const build = (pieces, ribbon = null) => finish(tramTileSteps(pieces, groundAt, stubCache(), 7, fakeLib, ribbon));

const vertices = (mesh) => {
  const array = mesh.geometry.getAttribute('position').array;
  return Array.from({ length: array.length / 3 }, (_, k) => [array[k * 3], array[k * 3 + 1], array[k * 3 + 2]]);
};

// A ribbon: one flat quad over the box at `y` (wound up), as the roads stage hands its plain surface.
const sheet = (y, box = { x0: 0, x1: 40, z0: -10, z1: 10 }) => ({
  positions: [box.x0, y, box.z0, box.x0, y, box.z1, box.x1, y, box.z1, box.x1, y, box.z0],
  indices: [0, 1, 2, 0, 2, 3]
});
const layered = (...sheets) => sheets.reduce((out, part) => {
  const base = out.positions.length / 3;
  return { positions: [...out.positions, ...part.positions], indices: [...out.indices, ...part.indices.map((k) => base + k)] };
}, { positions: [], indices: [] });

test('tramTileSteps_nothingToLay_null', () => {
  assert.equal(build([]), null, 'no pieces');
  assert.equal(build([[[0, 0]]]), null, 'a piece with one point');
  assert.equal(finish(tramTileSteps([[[5, 0], [15, 0]]], groundAt, stubCache(), 7, fakeLib, sheet(8.1))), null,
    'every rail was hidden under the overhead deck');
});

test('tramTileSteps_railsOverARibbon_lieTramLiftOverItsPlane', () => {
  const group = build([[[5, 0], [15, 0]]], sheet(3.25));
  assert.ok(group, 'no group');
  assert.equal(group.name, 'tram');
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['tram-rails']);
  const mesh = group.children[0];
  assert.deepEqual(mesh.material, { key: 'tram', layer: 'detail' });
  assert.equal(mesh.receiveShadow, true);
  assert.equal(mesh.castShadow, false);
  const cell = mesh.geometry.getAttribute('tileCell');
  assert.equal(cell.count, mesh.geometry.getAttribute('position').count);
  assert.ok(cell.array.every((value) => value === 7));
  const verts = vertices(mesh);
  assert.equal(verts.length, 2 * 3 * 4, 'two rails, a 10 m way cut into three pieces of at most 4 m each');
  for (const [x, y, z] of verts) {
    assert.ok(Math.abs(y - (3.25 + TRAM.lift)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not ${TRAM.lift} m over the drawn ribbon`);
  }
});

// the stripes are drawn only where the road is: a rail over the road's edge ends on it, none of it runs onto the
// pavement or drops to the ground under the edge
test('tramTileSteps_railCrossingTheRoadEdge_endsThere', () => {
  // the road ends at z 0.5, through the +z rail (z 0.475 .. 0.595): that rail is cut at the edge
  const mesh = build([[[5, 0], [15, 0]]], sheet(3.25, { x0: 0, x1: 40, z0: -10, z1: 0.5 })).children[0];
  const zs = vertices(mesh).map(([, , z]) => z);
  assert.ok(Math.max(...zs) <= 0.5 + 1e-9, 'a rail runs past the road edge at z 0.5');
  assert.ok(Math.max(...zs) > 0.47, 'the rail over the edge is dropped entirely');
  for (const [x, y, z] of vertices(mesh)) {
    assert.ok(Math.abs(y - (3.25 + TRAM.lift)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the road`);
    assert.ok(Math.abs(y - (groundAt(x, z) + ROAD_LIFT + TRAM.lift)) > 1e-6, `a corner at (${x}, ${z}) lies on the ground`);
  }
});

// the track's own right of way, beside the drawn road: the same rails, on the ground
test('tramTileSteps_railBesideTheRoad_liesOnTheGround', () => {
  const mesh = build([[[5, 8], [15, 8]]], sheet(3.25, { x0: 0, x1: 40, z0: -10, z1: 5 })).children[0];
  for (const [x, y, z] of vertices(mesh)) {
    assert.ok(Math.abs(y - (groundAt(x, z) + ROAD_LIFT + TRAM.lift)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the ground`);
    assert.ok(Math.abs(y - (3.25 + TRAM.lift)) > 1e-6, `a corner at (${x}, ${z}) lies on a ribbon that is not drawn there`);
  }
});

// a long way's quad over open ground is cut every few metres: the terrain is a 4 m grid, so one 80 m quad would bury
// itself in a bump or float over a dip between its corners
test('tramTileSteps_longRailBesideTheRoad_followsABumpyGround', () => {
  const bumpy = (x, z) => 3 + 0.8 * Math.sin(x * 0.7) + z * 0.001;
  const pieces = [[[5, 8], [85, 8]]];
  const mesh = finish(tramTileSteps(pieces, bumpy, stubCache(), 7, fakeLib, sheet(3.25, { x0: 0, x1: 90, z0: -10, z1: 5 }))).children[0];
  const verts = vertices(mesh);
  assert.ok(verts.length >= 2 * 4 * 20, `${verts.length} vertices for two 80 m rails: not cut to the ground`);
  for (const [x, y, z] of verts) {
    assert.ok(Math.abs(y - (bumpy(x, z) + ROAD_LIFT + TRAM.lift)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the ground`);
  }
  const xs = [...new Set(verts.map(([x]) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] - xs[k - 1] <= 4 + 1e-6, `a ${xs[k] - xs[k - 1]} m gap between corners`);
});

// a long quad running across the road's edge at a slant: the part over the road lies on the ribbon, the rest of it
// (where only a corner of the quad touched the ribbon) is drawn on the ground, not dropped with the quad's centre
test('tramTileSteps_longRailLeavingTheRoad_continuesOnTheGround', () => {
  const group = build([[[5, -4], [85, 12]]], sheet(3.25, { x0: 0, x1: 90, z0: -10, z1: 5 }));
  const verts = vertices(group.children[0]);
  assert.ok(Math.max(...verts.map(([x]) => x)) > 83, 'the rail stops where it leaves the road');
  assert.ok(Math.min(...verts.map(([x]) => x)) < 7, 'the rail is missing where it starts on the road');
  for (const [x, y, z] of verts) {
    const onRibbon = Math.abs(y - (3.25 + TRAM.lift)) < 1e-6;
    const onGround = Math.abs(y - (groundAt(x, z) + ROAD_LIFT + TRAM.lift)) < 1e-6;
    assert.ok(onRibbon || onGround, `a corner at (${x}, ${z}) lies at ${y}, neither on the ribbon nor on the ground`);
  }
  assert.ok(verts.some(([, y, z]) => z > 6 && Math.abs(y - (3.25 + TRAM.lift)) > 1e-6), 'nothing lies on the ground beyond the edge');
});

// a track running off the end of the road: the ribbon's part ends at the edge, the ground's begins within half a
// metre of it -- not a whole 4 m piece later
test('tramTileSteps_trackLeavingTheRoadAlongItsLength_leavesAtMostASmallGap', () => {
  const verts = vertices(build([[[5, 0], [85, 0]]], sheet(3.25, { x0: 0, x1: 40.3, z0: -10, z1: 10 })).children[0]);
  const onRibbon = verts.filter(([, y]) => Math.abs(y - (3.25 + TRAM.lift)) < 1e-6).map(([x]) => x);
  const onGround = verts.filter(([x, y, z]) => Math.abs(y - (groundAt(x, z) + ROAD_LIFT + TRAM.lift)) < 1e-6).map(([x]) => x);
  assert.ok(Math.max(...onRibbon) <= 40.3 + 1e-9, 'a rail on the ribbon runs past its edge');
  assert.ok(Math.min(...onGround) <= Math.max(...onRibbon) + 0.5 + 1e-9,
    `the ground rail starts at ${Math.min(...onGround)}, the ribbon rail ends at ${Math.max(...onRibbon)}: a gap`);
});

// a deck 5 m over the street the rails run in: they stay on the street below, never on the deck
test('tramTileSteps_underABridgeDeck_staysOnTheStreetBelow', () => {
  const mesh = build([[[5, 0], [15, 0]]], layered(sheet(3.1), sheet(8.1))).children[0];
  for (const [x, y, z] of vertices(mesh)) {
    assert.ok(Math.abs(y - (3.1 + TRAM.lift)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the street at 3.1`);
    assert.ok(Math.abs(y - (groundAt(x, z) + ROAD_LIFT + TRAM.lift)) > 1e-6, `a corner at (${x}, ${z}) lies on the ground`);
  }
});

// a piece reaching from the road over its edge: part of the quads lies on the ribbon, part over a cell with no
// triangle at all -- nothing throws, every vertex lies on the plane it belongs to
test('tramTileSteps_pieceSpanningRoadAndGap_noThrowEveryVertexLaid', () => {
  const group = build([[[5, 4], [15, 4]]], sheet(3.25, { x0: 0, x1: 40, z0: -10, z1: 5 }));
  assert.ok(group, 'no group');
  const mesh = group.children[0];
  for (const [x, y, z] of vertices(mesh)) {
    const onRibbon = Math.abs(y - (3.25 + TRAM.lift)) < 1e-6;
    const onGround = Math.abs(y - (groundAt(x, z) + ROAD_LIFT + TRAM.lift)) < 1e-6;
    assert.ok(onRibbon || onGround, `a corner at (${x}, ${z}) lies at ${y}, neither on the ribbon nor on the ground`);
  }
});

// the tram rails are dark steel: what the material is made of (zuerich-materials.js createTramRailMaterial)
test('markingColours_tramRailIsDarkSteel', () => {
  assert.equal(MARKING_COLOURS.tramRail, 0x25272b);
  const [r, g, b] = [16, 8, 0].map((shift) => (MARKING_COLOURS.tramRail >> shift) & 255);
  assert.ok(r < 90 && g < 90 && b < 90, `rail colour too bright: r ${r} g ${g} b ${b}`);
});

// the streamer builds a tile in steps bounded by counted work: a tile of many tram ways yields between batches
test('tramTileSteps_manyPieces_yieldsBetweenBoundedSteps', () => {
  const pieces = Array.from({ length: 500 }, (_, k) => [[k * 0.01, 0], [k * 0.01 + 5, 0], [k * 0.01 + 10, 0]]);
  const steps = tramTileSteps(pieces, groundAt, stubCache(), 3, fakeLib, sheet(3.25));
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) break;
    yields++;
  }
  assert.ok(yields >= 1, `${yields} yields for 500 tram ways`);
  const one = tramTileSteps([[[5, 0], [15, 0]]], groundAt, stubCache(), 3, fakeLib, sheet(3.25));
  let small = 0;
  for (;;) { const step = one.next(); if (step.done) break; small++; }
  assert.equal(small, 0, 'one way is one step');
});
