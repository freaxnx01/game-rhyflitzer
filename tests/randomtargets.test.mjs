// tests/randomtargets.test.mjs — #1417: the five requested places are in the random pool of the real world
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildGraph, snapToGraph } from '../route.js';
import { eraRoads } from '../timelayer.js';
import { landmarkEntries, LANDMARK_INFO, GEMEINDEN } from '../landmarks.js';

const world = JSON.parse(fs.readFileSync(new URL('../data/world_hochrhein.json', import.meta.url)));
const graph = buildGraph(eraRoads(world.roads, false));   // today's graph, as game.js todayGraph
const pool = landmarkEntries(LANDMARK_INFO, world.anchors.landmarks, world.buildings, GEMEINDEN)
  .filter(e => !e.ramp && !e.wreck && !e.depot)
  .map(e => { const [x, z] = e.draw || e.j || [e.x, e.z]; return { n: e.n, x, z }; })   // as game.js randomPool: #1430 draw before j
  .filter(q => snapToGraph(graph, q.x, q.z, 60));

for (const name of ['A3-Brücke Mumpf', 'Flugplatz Schupfart', 'LANDI-Turm', 'Fridolinskapelle', 'Rhein-Ufer Sisseln', 'Venom J-1648']) {
  test(`randomPool_realWorld_contains_${name}`, () => {
    assert.ok(pool.some(q => q.n === name), name);
  });
}

test('randomPool_realWorld_venomDrawsAtItsLaneEnd', () => {
  const q = pool.find(e => e.n === 'Venom J-1648');
  assert.deepEqual([q.x, q.z], [-1014.6, 4716.9]);   // no draw: the pool falls back to jump
});
