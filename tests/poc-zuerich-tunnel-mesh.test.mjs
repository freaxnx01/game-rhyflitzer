// #1590: what a Zürich tunnel looks like. A road tube gets a floor on the tunnel floor reaching out of both portals, side walls,
// a ceiling and light strips; every portal a head wall with the tube's opening cut out of it; a frame-cut end a closed wall; a
// rail tunnel portals and a black inside, no tube. The pieces are cut at the tile box, so two tiles meet instead of overlapping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, MOUTH } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { tunnelGeometry, buildTunnelTile, FLOOR_LIFT, HEAD_SIDE, HEAD_OVER } from '../poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js';

const ROAD = Object.freeze({
  id: 1, kind: 'road', name: 'Rhyflitzertunnel', cls: '4m Strasse', gallery: false, w: 7,
  pts: [[0, 0, 10], [100, 0, 10]], portals: [true, true]
});
const RAIL = Object.freeze({ ...ROAD, id: 2, kind: 'rail', name: 'Bahntunnel', cls: 'Normalspur', w: 5 });
const BOX = Object.freeze({ x0: -50, x1: 150, z0: -50, z1: 50 });
const HILL = 30;                 // the hill the tube runs under, well over the portal's ceiling
const hillAt = () => HILL;

const HALF = ROAD.w / 2;
const TOP = Math.max(HILL, 10 + CEILING.road) + HEAD_OVER;

const vertices = ({ positions }) => Array.from({ length: positions.length / 3 }, (_, k) => positions.slice(k * 3, k * 3 + 3));

// The centre of every triangle of a buffer, and the y of its normal (> 0: the face looks up).
function triangles({ positions, indices }) {
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    out.push({
      centre: [0, 1, 2].map((axis) => (positions[a + axis] + positions[b + axis] + positions[c + axis]) / 3),
      up: (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]) - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])
    });
  }
  return out;
}

const centres = (buffer) => triangles(buffer).map((triangle) => triangle.centre);
const spanOf = (values) => [Math.min(...values), Math.max(...values)];

// Triangles in the cross-section of the tube at `x`: what a head wall has to leave open and an end wall has to close.
const acrossTube = (buffer, x, from, to) => centres(buffer).filter(
  ([cx, cy, cz]) => Math.abs(cx - x) < 1 && Math.abs(cz) < HALF - 0.1 && cy > from && cy < to);

test('tunnelGeometry_roadTube_floorLiesOnTheFloorAndReachesOutOfBothPortals', () => {
  const { floor } = tunnelGeometry([ROAD], BOX, hillAt);
  const [, highest] = spanOf(vertices(floor).map(([, y]) => y));
  assert.ok(Math.abs(highest - (10 + FLOOR_LIFT)) < 1e-6, highest);
  const [west, east] = spanOf(vertices(floor).map(([x]) => x));
  assert.ok(west <= -MOUTH + 1e-6, `the floor stops ${(-west).toFixed(2)} m out of the west portal`);
  assert.ok(east >= 100 + MOUTH - 1e-6, `the floor stops ${(east - 100).toFixed(2)} m out of the east portal`);
  assert.deepEqual(spanOf(vertices(floor).map(([, , z]) => z)), [-HALF, HALF]);
  assert.ok(triangles(floor).every((triangle) => triangle.up > 0), 'the carriageway faces up');
});

test('tunnelGeometry_roadTube_hasWallsACeilingAndALightStripEvery12m', () => {
  const { walls, lights } = tunnelGeometry([ROAD], BOX, hillAt);
  const ceiling = centres(walls).filter(([, cy]) => cy > 10 + CEILING.road - 1e-6);
  assert.ok(ceiling.length > 0, 'the tube has a ceiling');
  for (const side of [-HALF, HALF]) {
    assert.ok(centres(walls).some(([, cy, cz]) => Math.abs(cz - side) < 1e-6 && cy > 10 && cy < 10 + CEILING.road), `no wall at ${side}`);
  }
  const strips = new Set(centres(lights).map(([cx]) => Math.round(cx)));
  assert.ok(strips.size >= 8, `${strips.size} light strips over 106 m`);
  assert.ok(centres(lights).every(([, cy]) => cy > 10 + CEILING.road - 0.5 && cy < 10 + CEILING.road), 'the strips hang under the ceiling');
});

test('tunnelGeometry_portal_headWallStandsOverTheHillAndLeavesTheTubeOpen', () => {
  const { portals } = tunnelGeometry([ROAD], BOX, hillAt);
  const [, top] = spanOf(vertices(portals).map(([, y]) => y));
  assert.ok(Math.abs(top - TOP) < 1e-6, `the head wall tops out at ${top}, wanted ${TOP}`);
  for (const mouth of [0, 100]) {
    assert.deepEqual(acrossTube(portals, mouth, 10 + 0.1, 10 + CEILING.road), [], `the portal at x ${mouth} is walled up`);
    const wall = vertices(portals).filter(([x]) => Math.abs(x - mouth) < 1);
    assert.deepEqual(spanOf(wall.map(([, , z]) => z)), [-(HALF + HEAD_SIDE), HALF + HEAD_SIDE]);
    assert.ok(wall.some(([, , z]) => Math.abs(Math.abs(z) - HALF) < 1e-6), 'the opening is as wide as the tube');
  }
});

test('tunnelGeometry_railTube_isPortalsAndTheDarkInsideOnly', () => {
  const geometry = tunnelGeometry([RAIL], BOX, hillAt);
  for (const part of ['floor', 'walls', 'lights']) assert.equal(geometry[part].indices.length, 0, part);
  assert.ok(geometry.portals.indices.length > 0, 'the rail portal has a head wall');
  const dark = centres(geometry.voids);
  assert.ok(dark.length > 0, 'the rail tube is black inside');
  for (const [cx] of dark) assert.ok(cx > 0 && cx < 100, `a black plane at x ${cx} is not inside the tube`);
});

test('tunnelGeometry_edgeEnd_isClosedByAWall', () => {
  const cut = { ...ROAD, portals: [true, 'edge'] };
  const geometry = tunnelGeometry([cut], BOX, hillAt);
  assert.ok(acrossTube(geometry.portals, 100, 10, 10 + CEILING.road).length >= 2, 'the cut end is an open hole');
  assert.deepEqual(acrossTube(geometry.portals, 0, 10 + 0.1, 10 + CEILING.road), [], 'the portal is walled up');
  const [, east] = spanOf(vertices(geometry.floor).map(([x]) => x));
  assert.ok(east <= 100 + 1e-6, `the floor reaches ${(east - 100).toFixed(2)} m past the cut end`);
});

test('tunnelGeometry_tunnelOutsideTheBox_addsNothing', () => {
  const geometry = tunnelGeometry([ROAD], { x0: 400, x1: 900, z0: -50, z1: 50 }, hillAt);
  for (const [part, buffer] of Object.entries(geometry)) assert.equal(buffer.indices.length, 0, part);
});

test('tunnelGeometry_tunnelOverTwoTiles_isCutAtTheTileEdgeAndEachPortalBuiltOnce', () => {
  const west = tunnelGeometry([ROAD], { x0: -50, x1: 50, z0: -50, z1: 50 }, hillAt);
  const east = tunnelGeometry([ROAD], { x0: 50, x1: 150, z0: -50, z1: 50 }, hillAt);
  assert.ok(spanOf(vertices(west.floor).map(([x]) => x))[1] <= 50 + 1e-6, 'the west tile draws past the edge');
  assert.ok(spanOf(vertices(east.floor).map(([x]) => x))[0] >= 50 - 1e-6, 'the east tile draws past the edge');
  assert.deepEqual(acrossTube(west.portals, 100, 10, 10 + CEILING.road + HEAD_OVER), [], 'the west tile builds the east portal too');
  assert.deepEqual(acrossTube(east.portals, 0, 10, 10 + CEILING.road + HEAD_OVER), [], 'the east tile builds the west portal too');
  assert.ok(west.portals.indices.length > 0 && east.portals.indices.length > 0, 'a portal wall went missing');
});

// TLM draws the Ulmbergtunnel as two lines, one per carriageway, about 6 m apart: a wall between them would stand in the other
// carriageway, where the car (whose collision walls leave the same piece out, zuerich-tunnels.js) drives straight through it.
test('tunnelGeometry_twinTubes_noWallStandsInTheOtherCarriageway', () => {
  const twin = [ROAD, { ...ROAD, id: 3, pts: ROAD.pts.map(([x, z, y]) => [x, z + 5, y]) }];
  const { walls } = tunnelGeometry(twin, BOX, hillAt);
  const between = centres(walls).filter(([cx, cy, cz]) => cx > 10 && cx < 90 && cz > -HALF + 1 && cz < 5 + HALF - 1 && cy < 10 + CEILING.road - 0.2);
  assert.deepEqual(between, [], 'a wall stands inside the twin tube');
  for (const side of [-HALF, 5 + HALF]) {
    assert.ok(centres(walls).some(([, cy, cz]) => Math.abs(cz - side) < 1e-6 && cy < 10 + CEILING.road - 0.2), `the outer wall at ${side} is missing`);
  }
});

// ---------------------------------------------------------------- the tile's meshes

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
class FakeGroup { constructor() { this.children = []; } add(...items) { this.children.push(...items); } }
const fakeLib = { THREE: { Group: FakeGroup, Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute } };

function stubCache() {
  const made = new Map();
  return {
    get(key, layer, make) {
      assert.equal(typeof make, 'function');
      if (!made.has(key)) made.set(key, { key, layer });
      return made.get(key);
    },
    keys: () => [...made.keys()]
  };
}

test('buildTunnelTile_roadTunnel_isOneMeshPerMaterialStampedWithTheTileCell', () => {
  const materials = stubCache();
  const group = buildTunnelTile([ROAD], BOX, hillAt, materials, 7, fakeLib);
  const names = group.children.map((mesh) => mesh.geometry.attributes.tileCell ? mesh.name : null);
  assert.deepEqual(names, ['tunnel-floor', 'tunnel-walls', 'tunnel-lights', 'tunnel-portals']);
  for (const mesh of group.children) {
    assert.ok(mesh.geometry.attributes.tileCell.array.every((cell) => cell === 7), mesh.name);
  }
  assert.deepEqual(materials.keys(), ['roadSurface', 'tunnel/concrete', 'tunnel/light']);
});

test('buildTunnelTile_noTunnels_isAnEmptyGroup', () => {
  assert.deepEqual(buildTunnelTile([], BOX, hillAt, stubCache(), 7, fakeLib).children, []);
});
