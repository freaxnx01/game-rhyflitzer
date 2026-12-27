// #2681: the Zürich fountains are car obstacles -- footprints from the drawn shapes' own size constants, fed to the car's
// wall response (pushOutOfRings) through the view's `fountainRingsNear`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fountainFootprint, FOUNTAIN_SIZE } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';

const bounds = (ring) => ({
  x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])),
  z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1]))
});

test('fountainFootprint_troughAndColumn_isTheDrawnBox', () => {
  const trough = bounds(fountainFootprint([10, 20, 0, 0, 0, 1]));
  assert.ok(Math.abs(trough.x1 - trough.x0 - FOUNTAIN_SIZE.trough.along) < 1e-9);
  assert.ok(Math.abs(trough.z1 - trough.z0 - FOUNTAIN_SIZE.trough.across) < 1e-9);
  const column = bounds(fountainFootprint([0, 0, Math.PI / 2, 1, 0, 0]));   // turned: along runs on z
  assert.ok(Math.abs(column.z1 - column.z0 - FOUNTAIN_SIZE.column.along) < 1e-9);
  assert.ok(Math.abs(column.x1 - column.x0 - FOUNTAIN_SIZE.column.across) < 1e-9);
});

test('fountainFootprint_figure_isTheDrawnBasinOctagon', () => {
  const ring = fountainFootprint([5, 5, 0, 2, 0, 1]);
  assert.equal(ring.length, 8);
  for (const [x, z] of ring) assert.ok(Math.abs(Math.hypot(x - 5, z - 5) - FOUNTAIN_SIZE.figureRadius) < 1e-9);
});

// #2732: the car cannot drive through the slots -- the wall blocks with its whole slab.
test('fountainFootprint_wall_isTheWholeSlab', () => {
  const wall = bounds(fountainFootprint([10, 20, 0, 3, 2, 1]));
  assert.ok(Math.abs(wall.x1 - wall.x0 - FOUNTAIN_SIZE.wall.along) < 1e-9);
  assert.ok(Math.abs(wall.z1 - wall.z0 - FOUNTAIN_SIZE.wall.across) < 1e-9);
});

function carAt(fountains, pose) {
  const view = viewFromSlice({ roads: [], buildings: [], water: [], fountains });
  const sim = createCarSim(view);
  sim.setPose(pose);
  return sim;
}
const drive = (sim, seconds, input) => { for (let i = 0; i < seconds * 60; i++) sim.step(input); };
const GAS = { gas: true, steer: 0 };
const inside = (ring, x, z) => ring.some((a, i) => {
  const b = ring[(i + 1) % ring.length];
  return (a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0];
}) && bounds(ring).x0 < x && x < bounds(ring).x1;

// #2732: the wall turned 90°, so the car meets the 7.2 m long side of its 0.5 m thin footprint.
for (const [name, row] of [['trough', [30, 0, 0, 0, 0, 0]], ['column', [30, 0, 0, 1, 0, 0]], ['figure', [30, 0, 0, 2, 0, 0]], ['wall', [30, 0, Math.PI / 2, 3, 2, 0]]]) {
  test(`car_drivingIntoA${name}_isStoppedOutsideIt`, () => {
    const sim = carAt([row], { x: 0, z: 0, th: 0 });   // faces +x, straight at the fountain
    drive(sim, 6, GAS);
    const box = bounds(fountainFootprint(row));
    assert.ok(sim.P.x < box.x0, `car nose-side centre ${sim.P.x} stays before the fountain at ${box.x0}`);
    assert.ok(!inside(fountainFootprint(row), sim.P.x, sim.P.z));
  });

  test(`car_passingBesideA${name}_isNotTouched`, () => {
    const sim = carAt([row], { x: 0, z: 10, th: 0 });   // 10 m beside the line through the fountain
    drive(sim, 6, GAS);
    assert.ok(sim.P.x > 50, `drove on to ${sim.P.x}`);
    assert.ok(Math.abs(sim.P.z - 10) < 0.01);
  });
}

test('viewFromSlice_withoutFountains_hasNoFountainRings', () => {
  const view = viewFromSlice({ roads: [], buildings: [], water: [] });
  assert.deepEqual(view.fountainRingsNear(0, 0, 50), []);
});

test('tiledWorld_fountainRingsNear_onlyLoadedTilesCount', async () => {
  const { createTiledWorld } = await import('../poc/webgpu-zuerich/js/zuerich-tiled-world.js');
  const fs = await import('node:fs');
  const { parseMmh } = await import('../worlds.js');
  const { FIXTURE_GRID, tileBox } = await import('../poc/webgpu-zuerich/js/zuerich-tile-grid.js');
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
  const files = out.tiles.get(id);
  const data = typeof files.json === 'string' ? JSON.parse(files.json) : files.json;
  const x = (data.content.x0 + data.content.x1) / 2;
  const z = (data.content.z0 + data.content.z1) / 2;
  data.fountains = [[x, z, 0, 0, 0, 0]];
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
  assert.deepEqual(view.fountainRingsNear(x, z, 5), [], 'nothing before the tile is loaded');
  view.addTile(id, { ...files, json: data });
  assert.equal(view.fountainRingsNear(x, z, 5).length, 1);
  assert.equal(view.fountainRingsNear(x + 100, z, 5).length, 0, 'a far car asks nothing');
});
