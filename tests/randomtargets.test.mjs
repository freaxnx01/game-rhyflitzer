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
  .map(e => ({ n: e.n, x: e.j ? e.j[0] : e.x, z: e.j ? e.j[1] : e.z }))
  .filter(q => snapToGraph(graph, q.x, q.z, 60));

for (const name of ['A3-Brücke Mumpf', 'Flugplatz Schupfart', 'LANDI-Turm', 'Fridolinskapelle', 'Rhein-Ufer Sisseln']) {
  test(`randomPool_realWorld_contains_${name}`, () => {
    assert.ok(pool.some(q => q.n === name), name);
  });
}
