// #2780: lamp posts, tree trunks, signal masts and pier columns are car obstacles -- rings from the drawn props (zuerich-props.js),
// fed to the car's wall response (pushOutOfRings) through the view's `propRingsNear`, on the car's own level only, and none on a carriageway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propRing, onCarLevel, propOnRoad, createPropIndex } from '../poc/webgpu-zuerich/js/zuerich-props.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { capsuleOffsets, capsuleCircles } from '../bus.js';
import { BULLDOG } from '../bulldog.js';
import { lampProps, LAMP_POST_RADIUS } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { treeProps, TRUNK_RADIUS, forestTreeShape } from '../poc/webgpu-zuerich/js/zuerich-trees.js';
import { streetTreeShape } from '../poc/webgpu-zuerich/js/zuerich-street-trees.js';
import { signalProps, SIGNAL } from '../poc/webgpu-zuerich/js/zuerich-signal-mesh.js';
import { pierProps } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';

const post = (x, z, extra = {}) => ({ kind: 'lamp', x, z, r: LAMP_POST_RADIUS, y0: 0, y1: 7.2, ...extra });
const carAt = (props, pose, roads = []) => {
  const sim = createCarSim(viewFromSlice({ roads, buildings: [], water: [], props }));
  sim.setPose(pose);
  return sim;
};
const NITRO = { gas: true, nitro: 1, steer: 0 };

test('propRing_post_isASixSidedRingOfTheDrawnRadius', () => {
  const ring = propRing(post(10, 20));
  assert.equal(ring.length, 6);
  for (const [x, z] of ring) assert.ok(Math.abs(Math.hypot(x - 10, z - 20) - LAMP_POST_RADIUS) < 1e-9);
  assert.equal(propRing(ring.prop), ring, 'made once');
});

test('onCarLevel_propsOnOtherLevels_areNotInTheWay', () => {
  assert.ok(onCarLevel(post(0, 0), 0), 'a post on the car\'s ground');
  assert.ok(onCarLevel(post(0, 0), 0.4), 'on a kerb');
  assert.ok(!onCarLevel(post(0, 0, { y0: 8, y1: 15.2 }), 0), 'a lamp on a deck 8 m over the car');
  assert.ok(!onCarLevel(post(0, 0, { y0: -8, y1: -0.8 }), 0), 'a lamp whose head is under the car');
  assert.ok(!onCarLevel(post(0, 0, { y0: -5, y1: 2.2 }), 0), 'a lamp under a deck, the car on the deck 5 m over its foot');
  assert.ok(!onCarLevel(post(0, 0), 7.5), 'a car flying over a post');
  assert.ok(!onCarLevel(post(0, 0, { y0: 0, y1: 0.2 }), 0), 'a stump the car drives over');
  assert.ok(onCarLevel({ ...post(0, 0), y0: -12, y1: 9, below: Infinity }, 0), 'a pier from the bed to the slab, the car at its foot');
  assert.ok(!onCarLevel({ ...post(0, 0), y0: -12, y1: 9, below: Infinity }, 9.5), 'the same pier, the car on the deck over it');
});

for (const lateral of [0, 0.5, 0.9, 1.0]) {
  test(`step_topSpeedAtAThinPost_lateral${lateral}_neverPassesThrough`, () => {
    const at = { x: 300, z: lateral };
    const sim = carAt([post(at.x, at.z)], { x: 0, z: 0, th: 0 });   // faces +x
    sim.P.vx = BULLDOG.drive.topNitro;
    const offsets = capsuleOffsets(BULLDOG.collision);
    let fastest = 0;
    for (let i = 0; i < 6 * 60; i++) {
      sim.step(NITRO);
      fastest = Math.max(fastest, Math.hypot(sim.P.vx, sim.P.vz));
      for (const [x, z] of capsuleCircles(sim.P.x, sim.P.z, sim.P.th, offsets)) {
        if (Math.abs(z - at.z) < BULLDOG.collision.r) assert.ok(x < at.x, `step ${i}: a circle at (${x.toFixed(2)}, ${z.toFixed(2)}) is past the post`);
      }
    }
    assert.ok(fastest > 60, `the car came in fast (${fastest.toFixed(1)} m/s)`);
  });
}

test('step_carDrivingIntoAPost_endsBeforeItAndSlower', () => {
  const sim = carAt([post(60, 0)], { x: 0, z: 0, th: 0 });
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x < 60, `stopped at ${sim.P.x}`);
});

test('step_carPassingBesideAPost_isNotTouched', () => {
  const sim = carAt([post(60, 4)], { x: 0, z: 0, th: 0 });
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 100);
  assert.ok(Math.abs(sim.P.z) < 0.01);
});

test('step_carUnderADeck_isNotStoppedByALampOnIt', () => {
  const sim = carAt([post(60, 0, { y0: 9, y1: 16.2 })], { x: 0, z: 0, th: 0 });
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 100);
});

test('step_carInATunnel_isNotStoppedByATreeOnTheHill', () => {
  const sim = carAt([{ kind: 'forestTree', x: 60, z: 0, r: 0.26, y0: 14, y1: 18 }], { x: 0, z: 0, th: 0 });
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 100);
});

test('step_pierUnderADeck_stopsTheCarAtItsFootButNotOnTheDeck', () => {
  const pier = (y) => ({ ...pierProps([{ top: [[58, 9, -1], [62, 9, -1], [62, 9, 1], [58, 9, 1]], bottom: [[58, -2, -1], [62, -2, -1], [62, -2, 1], [58, -2, 1]] }])[0], y0: y[0], y1: y[1] });
  const below = carAt([pier([-2, 9])], { x: 0, z: 0, th: 0 });
  const deck = carAt([pier([-2, 9])], { x: 0, z: 0, th: 0 });
  deck.P.y = 10;   // on the deck: the slab's top is over the pier's top
  for (let i = 0; i < 6 * 60; i++) { below.step({ gas: true, steer: 0 }); deck.step({ gas: true, steer: 0 }); }
  assert.ok(below.P.x < 58, `the car at the foot stops at ${below.P.x}`);
});

test('propOnRoad_postDeepInACarriagewayIsOnIt_oneAtTheEdgeIsNot', () => {
  const road = { pts: [[0, 0], [200, 0]], w: 6, cls: 'residential' };
  assert.ok(propOnRoad(post(100, 0.5), [road]));
  assert.ok(!propOnRoad(post(100, 3.1), [road]), 'standing at the edge');
  assert.ok(!propOnRoad(post(100, 4), [road]));
  assert.ok(!propOnRoad(post(100, 0), [{ ...road, cls: 'footway' }]), 'a footway is no carriageway');
  assert.ok(!propOnRoad(post(100, 0), [{ ...road, layer: -1 }]), 'a tunnel tube is not the ground road');
  assert.ok(!propOnRoad(post(100, 0), [{ ...road, bridge: true }]), 'a deck is a level of its own');
});

test('step_treeStandingInTheCarriageway_isNoWall', () => {
  const road = { pts: [[0, 0], [200, 0]], w: 6, cls: 'residential' };
  const sim = carAt([{ kind: 'streetTree', x: 60, z: 0.2, r: TRUNK_RADIUS.park, y0: 0, y1: 3 }], { x: 0, z: 0, th: 0 }, [road]);
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 100, `drove on to ${sim.P.x}`);
});

test('step_treeBesideTheCarriageway_isAWall', () => {
  const road = { pts: [[0, 0], [200, 0]], w: 6, cls: 'residential' };
  const sim = carAt([{ kind: 'streetTree', x: 60, z: 3.4, r: TRUNK_RADIUS.park, y0: 0, y1: 3 }], { x: 0, z: 3.4, th: 0 }, [road]);
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x < 60);
});

test('setPose_insideATree_letsTheCarDriveOutAndTheTreeIsSolidAgainAfterwards', () => {
  const sim = carAt([post(0, 0)], { x: 0, z: 0, th: 0 });   // put down on the post
  for (let i = 0; i < 2 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 5, `drove out to ${sim.P.x}`);
  sim.setPose({ x: 20, z: 0, th: Math.PI });   // beamed back, facing the post from 20 m: no longer inside it
  for (let i = 0; i < 6 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 2, `stopped by the post at x = ${sim.P.x}`);
});

test('step_carBetweenTwoCloseTrunks_doesNotTunnelOrFreeze', () => {
  const sim = carAt([post(40, 1.6), post(40, -1.6)], { x: 0, z: 0, th: 0 });   // 3.2 m apart: the 2 m car fits
  for (let i = 0; i < 4 * 60; i++) sim.step({ gas: true, steer: 0 });
  assert.ok(sim.P.x > 45, `through the gap to ${sim.P.x}`);
});

test('createPropIndex_near_onlyThePropsInReach', () => {
  const index = createPropIndex([post(0, 0), post(100, 0), post(500, 500)]);
  assert.equal(index.near(0, 0, 5, 0).length, 1);
  assert.equal(index.near(50, 0, 5, 0).length, 0);
  assert.equal(index.near(98, 0, 5, 0).length, 1);
  assert.equal(index.near(0, 0, 5, 20).length, 0, 'another level');
});

test('lampProps_postsAndMastsOnly_aHangingLampHasNoPost', () => {
  const spots = [
    { x: 0, z: 0, kind: 0, a: 0, ground: 5 },
    { x: 20, z: 0, kind: 1, a: 0, ground: 5, ends: { e0: -4, h0: 1, e1: 6, h1: 0 } },   // a facade one end, a mast the other
    { x: 40, z: 0, kind: 1, a: 0, ground: 5, ends: { e0: -4, h0: 1, e1: 6, h1: 1 } }   // facades both ends: nothing stands
  ];
  const props = lampProps(spots, () => 5);
  assert.equal(props.filter((p) => p.kind === 'lamp').length, 1);
  assert.equal(props.filter((p) => p.kind === 'mast').length, 1);
  assert.ok(props.every((p) => p.r === LAMP_POST_RADIUS && p.y0 === 5 && p.y1 > 5.9));
  assert.ok(Math.abs(props.find((p) => p.kind === 'mast').x - (20 - Math.sin(0) * 6)) < 1e-9);
});

test('treeProps_theDrawnTrunks_withTheirHeight', () => {
  const props = treeProps([{ x: 1, z: 2 }], [[3, 4, 20, 8, 0]], [{ x: 5, z: 6 }], () => 10);
  assert.deepEqual(props.map((p) => p.kind), ['forestTree', 'streetTree', 'parkTree']);
  assert.equal(props[0].r, TRUNK_RADIUS.forest);
  assert.equal(props[0].y1, 10 + forestTreeShape(1, 2).trunk);
  assert.equal(props[1].y1, 10 + streetTreeShape({ height: 20, crown: 8, kind: 0 }).trunkScale);
  assert.ok(props.every((p) => p.y0 === 10 && p.y1 > 11), 'a trunk');
  assert.ok(props[1].y1 - props[1].y0 < 20, 'the crown on top of it is not part of it');
});

test('signalProps_carAndPedestrianMasts_theDrawnTube', () => {
  const props = signalProps([{ x: 1, z: 2 }, { x: 3, z: 4, ped: true }], Float32Array.from([10, 20]));
  assert.deepEqual(props.map((p) => [p.y0, p.y1]), [[10, 10 + SIGNAL.carMast], [20, 20 + SIGNAL.pedMast]]);
  assert.ok(props.every((p) => p.r === SIGNAL.mastRadius));
});

test('pierProps_aColumn_isItsDrawnCornersFromTheBedToTheSlab', () => {
  const [pier] = pierProps([{ pieceId: 1, top: [[0, 9, 0], [2, 9, 0], [2, 9, 2], [0, 9, 2]], bottom: [[0, -3, 0], [2, -3, 0], [2, -3, 2], [0, -3, 2]] }]);
  assert.deepEqual(propRing(pier).map((p) => [...p]), [[0, 0], [2, 0], [2, 2], [0, 2]]);
  assert.equal(pier.y0, -3);
  assert.equal(pier.y1, 9);
  assert.equal(pier.x, 1);
});

test('viewFromSlice_withoutProps_hasNoPropRings', () => {
  const view = viewFromSlice({ roads: [], buildings: [], water: [] });
  assert.deepEqual(view.propRingsNear(0, 0, 50, 0), []);
});

test('tiledWorld_propRingsNear_onlyLoadedTilesCount_andTheyGoWithTheTile', async () => {
  const { createTiledWorld } = await import('../poc/webgpu-zuerich/js/zuerich-tiled-world.js');
  const fs = await import('node:fs');
  const { parseMmh } = await import('../worlds.js');
  const { FIXTURE_GRID } = await import('../poc/webgpu-zuerich/js/zuerich-tile-grid.js');
  const { cutWorld } = await import('../poc/webgpu-zuerich/js/zuerich-tile-cut.js');
  const { LANDMARKS } = await import('../poc/webgpu-zuerich/js/zuerich-jump.js');
  const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
  const readJson = (name) => JSON.parse(read(name));
  const out = cutWorld({
    world: readJson('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
    stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
    facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
    meta: readJson('meta.json')
  }, FIXTURE_GRID, { landmarks: LANDMARKS });
  const [id] = [...out.tiles.keys()];
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
  const x = 100, z = 100;
  view.setTileProps(id, [post(x, z)]);   // the tile is not loaded: nothing to attach it to
  assert.deepEqual(view.propRingsNear(x, z, 5, 0), []);
  view.addTile(id, out.tiles.get(id));
  view.setTileProps(id, [post(x, z)]);
  assert.equal(view.propRingsNear(x, z, 5, 0).length, 1);
  assert.equal(view.propRingsNear(x + 100, z, 5, 0).length, 0, 'a far car asks nothing');
  view.removeTile(id);
  assert.deepEqual(view.propRingsNear(x, z, 5, 0), [], 'gone with the tile');
});
