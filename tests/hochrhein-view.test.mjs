// #1802: the Hochrhein facade -- every view member delegates to q's query function (or value thunk) at call
// time, and a q that is not fully wired is rejected. Pure: node --test imports this without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hochrheinView } from '../hochrhein-view.js';

// a q whose members record what they were asked, like game.js's own functions do not
function recordingQ() {
  const calls = [];
  const rec = (name, ret) => (...args) => { calls.push([name, ...args]); return ret; };
  const q = {
    id: () => 'hochrhein',
    box: () => ({ x0: 0, x1: 8, z0: 0, z1: 8 }),
    grid: () => ({ GW: 8 }),
    levels: () => ({ id: 'surface' }),
    terrainH: rec('terrainH', 1),
    groundH: rec('groundH', 2),
    waterLevelAt: rec('waterLevelAt', null),
    openWaterAt: rec('openWaterAt', null),
    roadTopH: rec('roadTopH', 3),
    roadSurfH: rec('roadSurfH', -Infinity),
    riverDist: rec('riverDist', 4),
    meshH: rec('meshH', 5),
    onBridge: rec('onBridge', null),
    skyGroundH: rec('skyGroundH', 6),
    heliGround: rec('heliGround', 7),
    roofedAt: rec('roofedAt', false),
    underHill: rec('underHill', false),
    ceilingH: rec('ceilingH', null),
    nearestRoadPoint: rec('nearestRoadPoint', null),
    roadSegmentsNear: rec('roadSegmentsNear', []),
    collidersNear: rec('collidersNear', [])
  };
  return { q, calls };
}

test('heightAt_delegatesTo_q_terrainH_withTheArguments', () => {
  const { q, calls } = recordingQ();
  assert.equal(hochrheinView(q).heightAt(1, 2), 1);
  assert.deepEqual(calls, [['terrainH', 1, 2]]);
});

test('groundAt_delegatesTo_q_groundH_withTheY', () => {
  const { q, calls } = recordingQ();
  hochrheinView(q).groundAt(1, 2, 3);
  assert.deepEqual(calls, [['groundH', 1, 2, 3]]);
});

test('bridgeAt_ceilingAt_waterDist_coarseHeightAt_delegateTo_q_onBridge_ceilingH_riverDist_meshH', () => {
  const { q, calls } = recordingQ();
  const view = hochrheinView(q);
  view.bridgeAt(1, 2, 3);
  view.ceilingAt(1, 2);
  view.waterDist(1, 2);
  view.coarseHeightAt(1, 2);
  assert.deepEqual(calls, [['onBridge', 1, 2, 3], ['ceilingH', 1, 2], ['riverDist', 1, 2], ['meshH', 1, 2]]);
});

test('valueMembers_readWhatTheirThunkAnswersAtReadTime', () => {
  const { q } = recordingQ();
  const view = hochrheinView(q);
  assert.equal(view.id, 'hochrhein');
  assert.deepEqual(view.box, { x0: 0, x1: 8, z0: 0, z1: 8 });
  assert.deepEqual(view.levels, { id: 'surface' });
  const grid = { GW: 8 };
  q.grid = () => grid;
  assert.equal(view.grid, grid);
});

test('heightAt_qFunctionReplacedAfterCreation_changesTheAnswer', () => {
  const { q } = recordingQ();
  const view = hochrheinView(q);
  q.terrainH = () => 42;
  assert.equal(view.heightAt(0, 0), 42);
});

test('hochrheinView_viewIsFrozen', () => {
  const view = hochrheinView(recordingQ().q);
  assert.throws(() => { view.heightAt = () => 0; });
});

test('hochrheinView_qMissingLevels_throwsNamingIt', () => {
  const { q } = recordingQ();
  delete q.levels;
  assert.throws(() => hochrheinView(q), /WorldView lacks: levels/);
});
