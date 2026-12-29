// #2809: one tile's share of the motorway's look (js/zuerich-motorway-mesh.js) -- the dark asphalt over the ribbon of its
// motorway roads, the lines as strips for the line material, the guard rails as one swept mesh and as obstacles the car cannot
// pass -- and when it is built (js/zuerich-motorway-layer.js). three.js is not installed in node: tiny fakes through `lib`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLanes, LEVEL, CLASS } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { laneWidth } from '../poc/webgpu-zuerich/js/zuerich-lane-geom.js';
import { createMotorway, MARKING, RAIL, LINE } from '../poc/webgpu-zuerich/js/zuerich-motorway.js';
import { motorwayAsphalt, carriagewayHeight, lineSurface, railSurface, railProps, motorwayTileSteps, ASPHALT_LIFT, LINE_LIFT, MOTORWAY_ROADS } from '../poc/webgpu-zuerich/js/zuerich-motorway-mesh.js';
import { createMotorwayLayer, tileHasMotorway } from '../poc/webgpu-zuerich/js/zuerich-motorway-layer.js';
import { roadSurface } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { createPropIndex } from '../poc/webgpu-zuerich/js/zuerich-props.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { capsuleOffsets, capsuleCircles } from '../bus.js';
import { BULLDOG } from '../bulldog.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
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

// One three-lane carriageway east along z = 0 as a LAN1 document (see poc-zuerich-motorway.test.mjs for the general encoder).
function straightNet(level = LEVEL.GROUND, length = 400) {
  const attr = CLASS.MOTORWAY | (level << 3) | (20 << 7) | (3 << 12) | (7 << 18);
  return parseLanes({ format: 'LAN1', edges: [[2, attr, 140, 0, 0, 0, 0]], pts: [0, 0, length * 10, 0], sigs: [], junctions: [], moves: [], conflicts: [] });
}
const noBridges = { areaFor: () => null, pieceFor: () => null };
const MOTORWAY_ROAD = { id: 7, cls: 'motorway', w: 14, pts: [[0, 0], [400, 0]] };
const STREET = { id: 8, cls: 'residential', w: 6, pts: [[200, -60], [200, -20]] };
const slope = (x) => 400 + x * 0.02;   // the ground climbs 2 % eastwards
const ribbonOf = (roads, groundAt = (x) => slope(x)) => roadSurface(roads, groundAt, noBridges, fakeLib);
const flatView = { tunnels: { at: () => null }, bridges: { surfaceAt: () => null } };

test('motorwayRoads_areTheLaneNetworksClassZero', () => {
  assert.deepEqual([...MOTORWAY_ROADS].sort(), ['motorway', 'motorway_link', 'trunk', 'trunk_link']);
});

test('motorwayAsphalt_coversTheMotorwayRibbonOnly_liftedOverIt', () => {
  const ribbon = ribbonOf([MOTORWAY_ROAD, STREET]);
  const asphalt = motorwayAsphalt([MOTORWAY_ROAD, STREET], ribbon);
  const own = ribbon.parts.find((part) => part.id === 7);
  assert.equal(asphalt.positions.length / 3, own.to - own.from, 'the motorway road\'s vertices, none of the street\'s');
  assert.ok(asphalt.indices.length > 0 && asphalt.indices.length % 3 === 0);
  for (let v = 0; v < asphalt.positions.length / 3; v++) {
    const [x, y, z] = asphalt.positions.slice(v * 3, v * 3 + 3);
    assert.ok(Math.abs(z) <= 7 + 1e-6, 'as wide as the road is drawn');
    assert.ok(Math.abs(y - (ribbon.positions[(own.from + v) * 3 + 1] + ASPHALT_LIFT)) < 1e-9, `over the ribbon at ${x}`);
  }
  assert.equal(motorwayAsphalt([STREET], ribbonOf([STREET])).indices.length, 0);
  assert.equal(motorwayAsphalt([MOTORWAY_ROAD], null).indices.length, 0, 'a tile built without its roads');
});

test('carriagewayHeight_groundLane_liesOnTheRibbonNotOnADeckOverIt', () => {
  const deck = { id: 9, cls: 'motorway', w: 14, pts: [[190, -80], [190, 80]] };
  const groundAt = (x, z, road) => (road === deck ? 412 : slope(x));   // the crossing carriageway runs 8 m higher
  const ribbon = ribbonOf([MOTORWAY_ROAD, deck], groundAt);
  const heightAt = carriagewayHeight(motorwayAsphalt([MOTORWAY_ROAD, deck], ribbon), (x) => slope(x), flatView);
  assert.ok(Math.abs(heightAt(190, 0, LEVEL.GROUND) - (slope(190) + 0.06)) < 0.01, 'the road under the deck');
  assert.ok(Math.abs(heightAt(190, 0, LEVEL.BRIDGE) - 412.06) < 0.01, 'the deck for a bridge lane');
  assert.ok(Math.abs(heightAt(100, 30, LEVEL.GROUND) - (slope(100) + 0.06)) < 1e-9, 'beside the ribbon: the road\'s ground');
});

test('carriagewayHeight_groundLaneOnARaisedApproach_liesOnItsRibbonNotInTheEmbankment', () => {
  const raised = (x) => 400 + Math.max(0, x - 200) * 0.05;   // the ribbon climbs to a bridge from x = 200, the terrain stays at 400
  const ribbon = ribbonOf([MOTORWAY_ROAD], (x) => raised(x));
  const heightAt = carriagewayHeight(motorwayAsphalt([MOTORWAY_ROAD], ribbon), () => 400, flatView);
  assert.ok(Math.abs(heightAt(300, 2, LEVEL.GROUND) - raised(300)) < 0.15, `5 m over the terrain: ${heightAt(300, 2, LEVEL.GROUND)}`);
});

test('carriagewayHeight_groundLaneWhereABridgesRibbonOverlapsIt_liesOnTheUpperOne', () => {
  const joint = { id: 9, cls: 'motorway', w: 14, pts: [[150, 0], [260, 0]] };   // the bridge's ribbon, 0.6 m over the ground road's
  const groundAt = (x, z, road) => (road === joint ? slope(x) + 0.6 : slope(x));
  const ribbon = ribbonOf([MOTORWAY_ROAD, joint], groundAt);
  const heightAt = carriagewayHeight(motorwayAsphalt([MOTORWAY_ROAD, joint], ribbon), (x) => slope(x), flatView);
  assert.ok(Math.abs(heightAt(200, 0, LEVEL.GROUND) - (slope(200) + 0.6)) < 0.1, 'seen from above: the upper ribbon');
  assert.ok(Math.abs(heightAt(100, 0, LEVEL.GROUND) - slope(100)) < 0.1, 'before the joint: the road');
});

test('railSurface_railOffTheAsphaltUnderADeck_standsOnItsOwnCarriageway', () => {
  // the height is asked for a little inside the rail: here the "deck" is everything outside |z| < 7
  const { rails } = createMotorway(straightNet()).plan();
  const moved = rails.map((rail) => ({ ...rail, pts: rail.pts.map(([x, z]) => [x, Math.sign(z) * 7.3]) }));
  const heightAt = (x, z) => (Math.abs(z) < 7 ? 400 : 409);
  const surface = railSurface(moved, heightAt);
  for (let v = 0; v < surface.positions.length / 3; v++) assert.ok(surface.positions[v * 3 + 1] <= 400 + RAIL.height + 1e-6);
  assert.ok(railProps(moved, heightAt).every((prop) => prop.y0 === 400));
});

test('carriagewayHeight_tunnelLane_liesOnTheTubesFloor', () => {
  const view = { tunnels: { at: (x) => (x > 100 ? { tunnel: { kind: 'road' }, floor: 380 } : null) }, bridges: { surfaceAt: () => null } };
  const heightAt = carriagewayHeight(motorwayAsphalt([], null), () => 400, view);
  assert.ok(Math.abs(heightAt(150, 0, LEVEL.TUNNEL) - 380.02) < 1e-9, 'the floor ribbon of the tube');
  assert.ok(Math.abs(heightAt(50, 0, LEVEL.TUNNEL) - 400.06) < 1e-9, 'outside a tube: the road\'s ground (a portal\'s approach)');
  const rail = { tunnels: { at: () => ({ tunnel: { kind: 'rail' }, floor: 370 }) }, bridges: { surfaceAt: () => null } };
  assert.ok(Math.abs(carriagewayHeight(motorwayAsphalt([], null), () => 400, rail)(0, 0, LEVEL.TUNNEL) - 400.06) < 1e-9, 'a rail tube is no road floor');
});

test('lineSurface_strips_carryWidthAndDashesAndLieOverTheRoad', () => {
  const { lines } = createMotorway(straightNet()).plan();
  const heightAt = (x) => slope(x) + 0.06;
  const surface = lineSurface(lines, heightAt);
  const count = surface.positions.length / 3;
  assert.equal(count, 2 * lines.reduce((sum, line) => sum + line.pts.length, 0), 'two vertices a line point');
  assert.equal(surface.across.length, count * 3);
  assert.equal(surface.dash.length, count * 3);
  assert.equal(surface.indices.length, 6 * lines.reduce((sum, line) => sum + line.pts.length - 1, 0));
  const lw = laneWidth(14, 3, 0);
  const widths = new Set();
  for (let v = 0; v < count; v += 2) {
    const [lx, ly, lz] = surface.positions.slice(v * 3, v * 3 + 3);
    const [rx, ry, rz] = surface.positions.slice(v * 3 + 3, v * 3 + 6);
    const half = surface.across[v * 3 + 2];
    assert.ok(Math.abs(Math.hypot(rx - lx, rz - lz) - 2 * half) < 1e-6, 'the two vertices are the painted width apart');
    assert.ok(Math.abs(ly - (heightAt(lx) + LINE_LIFT)) < 1e-6 && Math.abs(ry - ly) < 1e-9, 'LINE_LIFT over the road');
    assert.ok(Math.abs(Math.hypot(surface.across[v * 3], surface.across[v * 3 + 1]) - 1) < 1e-9, 'a unit vector across the line');
    assert.ok(surface.across[v * 3] === -surface.across[v * 3 + 3] && surface.across[v * 3 + 1] === -surface.across[v * 3 + 4], 'mirrored for the other side');
    const centre = (lz + rz) / 2;
    const isEdge = Math.abs(Math.abs(centre) - 1.5 * lw) < 0.01;
    const [, stroke, period] = surface.dash.slice(v * 3, v * 3 + 3);
    assert.deepEqual([stroke, period], isEdge ? [0, 0] : [MARKING.lane.dash, MARKING.lane.dash + MARKING.lane.gap], `the pattern of the line at z ${centre}`);
    assert.ok(Math.abs(half - (isEdge ? MARKING.edge.width : MARKING.lane.width) / 2) < 1e-9);
    widths.add(half);
  }
  assert.equal(widths.size, 2);
  // facing up
  const [a, b, c] = surface.indices.slice(0, 3).map((i) => surface.positions.slice(i * 3, i * 3 + 3));
  const normalY = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  assert.ok(normalY > 0, 'the strips face up');
});

test('lineSurface_dashPhase_isKeptSmallButInStep', () => {
  const period = MARKING.lane.dash + MARKING.lane.gap;
  const line = { type: LINE.LANE, width: MARKING.lane.width, level: LEVEL.GROUND, s0: 5 * period + 4, pts: [[0, 0], [2, 0], [4, 0]] };
  const surface = lineSurface([line], () => 0);
  assert.deepEqual([surface.dash[0], surface.dash[6], surface.dash[12]], [4, 6, 8], 'the arc length modulo the period at the start, then running on');
});

test('railSurface_beam_topEdgeIs75cmUpAndBulgesTowardsTheCarriageway', () => {
  const { rails } = createMotorway(straightNet()).plan();
  const heightAt = (x) => slope(x);
  const surface = railSurface(rails, heightAt);
  let top = -Infinity;
  for (let v = 0; v < surface.positions.length / 3; v++) top = Math.max(top, surface.positions[v * 3 + 1] - heightAt(surface.positions[v * 3]));
  assert.ok(Math.abs(top - RAIL.height) < 1e-6, `top edge ${top}`);
  for (const rail of rails) {
    const line = Math.abs(rail.pts[0][1]);
    const zs = [];
    for (let v = 0; v < surface.positions.length / 3; v++) {
      const z = surface.positions[v * 3 + 2];
      if (Math.sign(z) === Math.sign(rail.pts[0][1]) && surface.positions[v * 3 + 1] - heightAt(surface.positions[v * 3]) > RAIL.height - RAIL.beam + 0.01) zs.push(Math.abs(z));
    }
    assert.ok(Math.min(...zs) < line - RAIL.depth + 1e-6 && Math.min(...zs) > line - RAIL.depth - 1e-6, 'the waves stand out towards the lanes');
  }
  assert.ok(surface.indices.every((i) => i < surface.positions.length / 3));
});

test('railSurface_lightProfile_hasFewerVertices', () => {
  const { rails } = createMotorway(straightNet()).plan();
  const normal = railSurface(rails, () => 0, false);
  const light = railSurface(rails, () => 0, true);
  assert.ok(light.positions.length < 0.6 * normal.positions.length, `${light.positions.length / 3} against ${normal.positions.length / 3} vertices`);
  assert.ok(light.positions.length > 0);
});

test('railProps_areSolidAlthoughTheyStandOnThePavedWidth', () => {
  const { rails } = createMotorway(straightNet()).plan();
  const props = railProps(rails, () => 400);
  assert.equal(props.length, rails.reduce((sum, rail) => sum + rail.pts.length - 1, 0), 'one a piece of rail');
  for (const prop of props) {
    assert.deepEqual([prop.y0, prop.y1, prop.corners.length, prop.onRoad], [400, 400 + RAIL.height, 4, false]);
    for (const [, z] of prop.corners) assert.ok(Math.abs(z) >= Math.abs(rails[0].pts[0][1]) - 1e-9, 'the wall stands behind the rail\'s face, away from the lanes');
  }
  // the index would call a prop inside a road's ribbon a thing in the street and let the car through
  const index = createPropIndex(props);
  const rings = index.near(200, 6.7, 3, 400, () => [MOTORWAY_ROAD]);
  assert.ok(rings.length >= 1, 'a rail is an obstacle on the motorway\'s own ribbon');
});

for (const lateral of [20, 45, 80]) {
  test(`step_carLeavingTheCarriagewayAt${lateral}Degrees_isStoppedByTheRail`, () => {
    const { rails } = createMotorway(straightNet()).plan();
    const right = rails.find((rail) => rail.side === 'right');
    const railZ = right.pts[0][1];
    const sim = createCarSim(viewFromSlice({ roads: [MOTORWAY_ROAD], buildings: [], water: [], props: railProps(rails, () => 0) }));
    const th = (lateral * Math.PI) / 180;   // heading: 0 is east, positive turns south, towards the right rail
    sim.setPose({ x: 150, z: 0, th });
    sim.P.vx = Math.cos(th) * 45;
    sim.P.vz = Math.sin(th) * 45;
    const offsets = capsuleOffsets(BULLDOG.collision);
    for (let i = 0; i < 5 * 60; i++) {
      sim.step({ gas: true, nitro: 0, steer: 0 });
      for (const [, z] of capsuleCircles(sim.P.x, sim.P.z, sim.P.th, offsets)) {
        assert.ok(z < railZ + BULLDOG.collision.r * 0.5, `step ${i}: the car is through the rail at z ${z.toFixed(2)} (rail ${railZ.toFixed(2)})`);
      }
    }
  });
}

const tileOf = (roads, ribbon) => ({ id: '0_0', cell: 3, box: { x0: 0, x1: 500, z0: -250, z1: 250 }, data: { roads }, ribbon });

test('motorwayTileSteps_motorwayTile_isThreeMeshesAndTheRailsAsProps', () => {
  const roads = [MOTORWAY_ROAD, STREET];
  const view = { ...flatView, motorway: createMotorway(straightNet()) };
  const built = finish(motorwayTileSteps({ tile: tileOf(roads, ribbonOf(roads)), view, materials: stubCache(), lib: fakeLib, ribbon: ribbonOf(roads), roadGroundAt: (x) => slope(x) }));
  assert.equal(built.group.name, 'motorway');
  assert.deepEqual(built.group.children.map((mesh) => mesh.name), ['motorway-asphalt', 'motorway-lines', 'motorway-rails']);
  assert.deepEqual(built.group.children.map((mesh) => mesh.material.key), ['motorwayAsphalt', 'motorwayLine', 'guardRail']);
  for (const mesh of built.group.children) {
    assert.equal(mesh.material.layer, 'detail', 'fades with its tile');
    assert.ok(mesh.geometry.getAttribute('tileCell').array.every((cell) => cell === 3));
  }
  const lines = built.group.children[1].geometry;
  assert.equal(lines.getAttribute('mwAcross').count, lines.getAttribute('position').count);
  assert.equal(lines.getAttribute('mwDash').count, lines.getAttribute('position').count);
  assert.ok(built.props.length > 300 && built.props.every((prop) => prop.kind === 'guard-rail'));
  assert.deepEqual([built.info.draws, built.info.gores], [3, 0]);
  assert.ok(built.info.lineMetres > 1590 && built.info.railMetres > 790, JSON.stringify(built.info));
});

test('motorwayTileSteps_lightProfile_drawsLess', () => {
  const roads = [MOTORWAY_ROAD];
  const make = (light) => finish(motorwayTileSteps({ tile: tileOf(roads), view: { ...flatView, motorway: createMotorway(straightNet(), { light }) }, materials: stubCache(), lib: fakeLib, ribbon: ribbonOf(roads), roadGroundAt: (x) => slope(x) }));
  assert.ok(make(true).info.vertices < make(false).info.vertices);
});

test('motorwayTileSteps_tileWithoutMotorway_isNull', () => {
  const view = { ...flatView, motorway: createMotorway(straightNet()) };
  const far = { id: '9_9', cell: 0, box: { x0: 5000, x1: 5500, z0: 5000, z1: 5500 }, data: { roads: [STREET] } };
  assert.equal(finish(motorwayTileSteps({ tile: far, view, materials: stubCache(), lib: fakeLib, ribbon: ribbonOf([STREET]), roadGroundAt: () => 0 })), null);
});

test('motorwayTileSteps_tunnelLane_drawsLinesOnTheFloorWithoutAsphaltOrRails', () => {
  const view = { tunnels: { at: () => ({ tunnel: { kind: 'road' }, floor: 380 }) }, bridges: { surfaceAt: () => null }, motorway: createMotorway(straightNet(LEVEL.TUNNEL)) };
  const built = finish(motorwayTileSteps({ tile: tileOf([]), view, materials: stubCache(), lib: fakeLib, ribbon: ribbonOf([]), roadGroundAt: () => 400 }));
  assert.deepEqual(built.group.children.map((mesh) => mesh.name), ['motorway-lines'], 'the tube has its own floor and walls');
  const ys = built.group.children[0].geometry.getAttribute('position').array.filter((_, i) => i % 3 === 1);
  assert.ok(ys.every((y) => Math.abs(y - (380.02 + LINE_LIFT)) < 1e-4));
  assert.equal(built.props.length, 0);
});

// ---- when it is built

const recordOf = (id, roads) => ({ id, box: { x0: 0, x1: 500, z0: -250, z1: 250 }, data: { roads } });

test('tileHasMotorway_roadsAndTubes', () => {
  const view = { tunnels: { tunnels: [{ kind: 'road', cls: 'Autobahn', pts: [[100, 0], [300, 0]] }, { kind: 'rail', cls: 'Normalspur', pts: [[100, 0], [300, 0]] }] } };
  assert.ok(tileHasMotorway(recordOf('a', [MOTORWAY_ROAD]), { tunnels: { tunnels: [] } }));
  assert.ok(!tileHasMotorway(recordOf('b', [STREET]), { tunnels: { tunnels: [] } }));
  assert.ok(tileHasMotorway(recordOf('c', [STREET]), view), 'a motorway tube under the tile');
  assert.ok(!tileHasMotorway(recordOf('d', [STREET]), { tunnels: { tunnels: [view.tunnels.tunnels[1]] } }), 'a rail tube is none');
});

test('layer_tileWithoutMotorway_neverLoadsTheLaneNetwork', () => {
  let loads = 0;
  const layer = createMotorwayLayer({ view: { tunnels: { tunnels: [] } }, loadNet: () => { loads += 1; return Promise.resolve(straightNet()); }, attach: function* () {}, alive: () => true });
  layer.built(recordOf('b', [STREET]), new FakeGroup());
  assert.equal(loads, 0);
  assert.deepEqual(layer.stats(), { loaded: false, waiting: 0, tiles: 0, shown: true });
});

test('layer_motorwayTileBeforeTheNetwork_loadsItOnceAndAddsTheMotorwayThen', async () => {
  let loads = 0;
  const attached = [];
  const view = { tunnels: { tunnels: [] } };
  const gone = new FakeGroup();
  const layer = createMotorwayLayer({
    view, light: true,
    loadNet: () => { loads += 1; return Promise.resolve(straightNet()); },
    alive: (record, group) => group !== gone,
    *attach(record, group) {
      yield;
      const motorway = new FakeGroup();
      motorway.name = 'motorway';
      group.add(motorway);
      attached.push(record.id);
    },
    schedule: (fn) => fn()
  });
  const first = new FakeGroup();
  layer.built(recordOf('a', [MOTORWAY_ROAD]), first);
  layer.built(recordOf('b', [MOTORWAY_ROAD]), gone);         // unloaded again before the network came
  layer.built(recordOf('c', [MOTORWAY_ROAD]), new FakeGroup());
  assert.equal(loads, 1, 'asked for once');
  assert.equal(layer.stats().waiting, 3);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(view.motorway && view.motorway.light === true, 'the view has the plan, in the light profile');
  assert.deepEqual(attached, ['a', 'c'], 'the tiles still shown got their motorway');
  assert.deepEqual(layer.stats(), { loaded: true, waiting: 0, tiles: 2, shown: true });
  // a tile built from now on brings its own
  const later = new FakeGroup();
  const own = new FakeGroup();
  own.name = 'motorway';
  later.add(own);
  layer.built(recordOf('d', [MOTORWAY_ROAD]), later);
  assert.equal(loads, 1);
  assert.equal(layer.stats().tiles, 3);
  layer.show(false);
  assert.ok(own.visible === false && first.children[0].visible === false, 'hidden everywhere');
  layer.show(true);
  assert.ok(own.visible === true);
});
