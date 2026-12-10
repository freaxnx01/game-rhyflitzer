/* #1778: parks, woods and meadows drawn green on the minimap and the big map, from the data the world already has. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { FIXTURE_GRID } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { greenAreas, mergeGreen, unpackGreen, GREEN_TONES } from '../poc/webgpu-zuerich/js/zuerich-map-green.js';
import { rollingPaintSteps, createBigMapLayer } from '../poc/webgpu-zuerich/js/zuerich-map.js';

const ring = [[0, 0], [10, 0], [10, 10]];
const hole = [[1, 1], [2, 1], [2, 2]];

test('greenAreas_parksWoodsMeadows_byTone', () => {
  const green = greenAreas({
    parks: [{ kind: 'park', ground: 'grass', ring, holes: [hole] }, { kind: 'square', ground: 'paved', ring }, { kind: 'square', ground: 'gravel', ring }],
    forests: [{ ring }],
    fields: [{ kind: 'meadow', ring }, { kind: 'cereal', ring }, { kind: 'vine', ring }]
  });
  assert.deepEqual(green.park, [{ rings: [ring, hole] }]);   // grass only: squares of paving or gravel are not green
  assert.deepEqual(green.forest, [{ rings: [ring] }]);
  assert.deepEqual(green.meadow, [{ rings: [ring] }]);       // crops are not
});

test('greenAreas_missingOrBrokenData_isEmpty', () => {
  assert.deepEqual(greenAreas({}), { meadow: [], forest: [], park: [] });
  assert.deepEqual(greenAreas({ parks: [{ ground: 'grass', ring: [[0, 0]] }, null] }).park, []);
});

test('mergeGreen_concatenatesPerTone', () => {
  const merged = mergeGreen([{ park: [1], forest: [], meadow: [] }, { park: [2] }, undefined]);
  assert.deepEqual(merged.park, [1, 2]);
  assert.deepEqual(Object.keys(merged), GREEN_TONES);
});

test('unpackGreen_flatRings_backToPoints', () => {
  const green = unpackGreen({ park: [[[0, 0, 10, 0, 10, 10], [1, 1, 2, 1, 2, 2]]], forest: [[[0, 0, 1, 1]]], bad: 3 });
  assert.deepEqual(green.park, [{ rings: [ring, hole] }]);
  assert.deepEqual(green.forest, []);   // a ring of two points is no area
  assert.deepEqual(unpackGreen(undefined), { meadow: [], forest: [], park: [] });
});

// the cut puts the world's green into map.json and the tiled world serves it for the minimap
const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const out = cutWorld({
  world: readJson('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
  stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });

test('cut_mapJson_carriesTheGrassParksAsFlatRings', () => {
  const grass = readJson('parks.json').parks.filter((park) => park.ground === 'grass');
  assert.ok(grass.length > 0, 'the fixture has grass parks');
  assert.ok(out.map.green.park.length > 0);
  assert.ok(out.map.green.park.length <= grass.length);
  const first = out.map.green.park[0][0];
  assert.ok(first.length >= 6 && first.every(Number.isInteger));
});

test('tiledWorld_greenNear_servesTheLoadedTilesParks', () => {
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
  assert.deepEqual(view.greenNear(0, 0, 100), { meadow: [], forest: [], park: [] });   // no tile loaded
  for (const [id, files] of out.tiles) view.addTile(id, files);
  const box = out.index.frame;
  const green = view.greenNear((box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, 5000);
  assert.ok(green.park.length > 0);
});

// painting
const recordingCtx = () => {
  const calls = [];
  return { calls, ctx: new Proxy({ fillStyle: null }, { get: (t, name) => (name in t ? t[name] : (...args) => { calls.push([name, t.fillStyle]); }), set: (t, name, value) => { t[name] = value; return true; } }) };
};

test('rollingPaintSteps_greenIsPaintedFirstAndChunked', () => {
  const { ctx, calls } = recordingCtx();
  const many = Array.from({ length: 250 }, () => ({ rings: [ring] }));
  const view = { greenNear: () => ({ meadow: [], forest: [], park: many }), waterRingsNear: () => [ring], roadsNear: () => [], buildingsNear: () => [] };
  const job = rollingPaintSteps({ ctx, view, centre: { x: 0, z: 0 }, chunk: 100 });
  const counts = [];
  let step = job.next();
  while (!step.done) { counts.push(step.value); step = job.next(); }
  assert.deepEqual(counts.slice(0, 3), [100, 100, 50]);   // bounded steps
  const fills = calls.filter(([name]) => name === 'fill');
  assert.equal(fills.filter(([, style]) => /^#3f7a43$/.test(style)).length, 250);
  assert.equal(calls.findIndex(([name]) => name === 'fill'), calls.findIndex(([name, style]) => name === 'fill' && style === '#3f7a43'));   // before the water
});

test('createBigMapLayer_addRoads_paintsTheGreenOfMapJson', () => {
  const { ctx, calls } = recordingCtx();
  const frame = { x0: -4376, x1: 4124, z0: -2628, z1: 3872 };
  const view = { water: [] };
  const layer = createBigMapLayer({ frame, view, far: {}, makeLayer: () => ({ layer: {}, ctx }) });
  layer.paintStatic();
  layer.addRoads({ roads: [], green: { park: [[[0, 0, 10, 0, 10, 10]]], forest: [[[0, 0, 50, 0, 50, 50]]], meadow: [] } });
  const greens = calls.filter(([name, style]) => name === 'fill' && ['#3f7a43', '#2b5233'].includes(style));
  assert.equal(greens.length, 2);
});

test('createBigMapLayer_oldMapJsonWithoutGreen_stillDraws', () => {
  const { ctx } = recordingCtx();
  const layer = createBigMapLayer({ frame: { x0: 0, x1: 100, z0: 0, z1: 100 }, view: { water: [] }, far: {}, makeLayer: () => ({ layer: {}, ctx }) });
  layer.addRoads({ roads: [] });
});
