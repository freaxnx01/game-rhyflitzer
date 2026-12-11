import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_VIEW_MEMBERS, missingMembers } from '../worldview.js';
import { hochrheinView } from '../hochrhein-view.js';

// Hochrhein's queries, each recording the arguments it was called with
function recordingQueries() {
  const calls = [];
  const record = (name) => (...args) => { calls.push([name, args]); return name; };
  return {
    calls,
    id: () => 'hochrhein',
    box: () => ({ x0: -1, x1: 1, z0: -2, z1: 2 }),
    grid: () => ({ x0: 0, z0: 0 }),
    levels: () => ({ isSurface: () => true }),
    terrainH: record('terrainH'), groundH: record('groundH'), waterLevelAt: record('waterLevelAt'),
    openWaterAt: record('openWaterAt'), roadTopH: record('roadTopH'), roadSurfH: record('roadSurfH'),
    riverDist: record('riverDist'), meshH: record('meshH'), onBridge: record('onBridge'),
    skyGroundH: record('skyGroundH'), heliGround: record('heliGround'), roofedAt: record('roofedAt'),
    underHill: record('underHill'), ceilingH: record('ceilingH'), nearestRoadPoint: record('nearestRoadPoint'),
    roadSegmentsNear: record('roadSegmentsNear'), collidersNear: record('collidersNear'),
  };
}

test('hochrheinView: the view satisfies the contract', () => {
  assert.deepEqual(missingMembers(hochrheinView(recordingQueries())), []);
});

test('hochrheinView: every query member reaches its Hochrhein function with the same arguments', () => {
  const q = recordingQueries(), view = hochrheinView(q);
  assert.equal(view.heightAt(1, 2), 'terrainH');
  assert.equal(view.groundAt(1, 2, 3), 'groundH');
  assert.equal(view.bridgeAt(1, 2, 3), 'onBridge');
  assert.equal(view.ceilingAt(1, 2), 'ceilingH');
  assert.equal(view.waterDist(1, 2), 'riverDist');
  assert.equal(view.coarseHeightAt(1, 2), 'meshH');
  assert.equal(view.heliGroundAt(1, 2), 'heliGround');
  assert.equal(view.roadTopAt(1, 2), 'roadTopH');
  assert.equal(view.roadSurfaceAt(1, 2), 'roadSurfH');
  assert.equal(view.skyGroundAt(1, 2), 'skyGroundH');
  assert.equal(view.underHill(1, 2, 3), 'underHill');
  assert.equal(view.nearestRoadPoint(1, 2, 'Hauptstrasse', 30, true), 'nearestRoadPoint');
  assert.equal(view.roadSegmentsNear(1, 2, 30), 'roadSegmentsNear');
  assert.equal(view.collidersNear(1, 2, 30), 'collidersNear');
  assert.deepEqual(q.calls, [['terrainH', [1, 2]], ['groundH', [1, 2, 3]], ['onBridge', [1, 2, 3]], ['ceilingH', [1, 2]],
    ['riverDist', [1, 2]], ['meshH', [1, 2]], ['heliGround', [1, 2]], ['roadTopH', [1, 2]], ['roadSurfH', [1, 2]],
    ['skyGroundH', [1, 2]], ['underHill', [1, 2, 3]], ['nearestRoadPoint', [1, 2, 'Hauptstrasse', 30, true]],
    ['roadSegmentsNear', [1, 2, 30]], ['collidersNear', [1, 2, 30]]]);
});

test('hochrheinView: waterLevelAt and openWaterAt and roofedAt keep their names', () => {
  const q = recordingQueries(), view = hochrheinView(q);
  assert.equal(view.waterLevelAt(1, 2, 3), 'waterLevelAt');
  assert.equal(view.openWaterAt(1, 2), 'openWaterAt');
  assert.equal(view.roofedAt(1, 2), 'roofedAt');
  assert.deepEqual(q.calls, [['waterLevelAt', [1, 2, 3]], ['openWaterAt', [1, 2]], ['roofedAt', [1, 2]]]);
});

test('hochrheinView: the value members are read through their thunk at access time', () => {
  const q = recordingQueries();
  let grid = { x0: 7, z0: 8 };
  q.grid = () => grid;
  const view = hochrheinView(q);
  assert.deepEqual(view.grid, { x0: 7, z0: 8 });
  grid = { x0: 9, z0: 10 };
  assert.deepEqual(view.grid, { x0: 9, z0: 10 }, 'game.js declares TGRID after it creates the view');
  assert.equal(view.id, 'hochrhein');
  assert.deepEqual(view.box, { x0: -1, x1: 1, z0: -2, z1: 2 });
  assert.equal(view.levels.isSurface(), true);
});

test('hochrheinView: a query replaced after creation answers, so q may declare it later', () => {
  const q = recordingQueries(), view = hochrheinView(q);
  q.terrainH = (x, z) => x + z;
  assert.equal(view.heightAt(2, 3), 5);
});

test('hochrheinView: a view that lacks a member is rejected at creation', () => {
  const q = recordingQueries();
  delete q.levels;
  assert.throws(() => hochrheinView(q), /WorldView lacks: levels/);
});

test('hochrheinView: the view is frozen -- one world per page load, never reassigned', () => {
  const view = hochrheinView(recordingQueries());
  assert.ok(Object.isFrozen(view));
  assert.deepEqual(Object.keys(view).sort(), [...WORLD_VIEW_MEMBERS].sort());
});
