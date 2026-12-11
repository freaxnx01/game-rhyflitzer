import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_VIEW_MEMBERS, WORLD_VIEW_VALUES, missingMembers, assertWorldView } from '../worldview.js';

// a view that satisfies the contract: every value member present, every other member callable
function stubView() {
  const view = {};
  for (const name of WORLD_VIEW_MEMBERS) view[name] = WORLD_VIEW_VALUES.includes(name) ? {} : () => 0;
  return view;
}

test('missingMembers: a member that is not there at all', () => {
  assert.deepEqual(missingMembers({}, ['heightAt']), ['heightAt']);
  assert.deepEqual(missingMembers({ heightAt: () => 0 }, ['heightAt']), []);
});

test('missingMembers: a number where a function is listed is missing', () => {
  assert.deepEqual(missingMembers({ heightAt: 3 }, ['heightAt']), ['heightAt']);
  assert.deepEqual(missingMembers({ grid: 3 }, ['grid']), [], 'a value member only has to be there');
});

test('missingMembers: the value members are values, the rest are functions', () => {
  assert.deepEqual(WORLD_VIEW_VALUES, ['id', 'box', 'grid', 'levels']);
  for (const name of WORLD_VIEW_VALUES) assert.ok(WORLD_VIEW_MEMBERS.includes(name), `${name} is a member`);
  assert.deepEqual(missingMembers({}), WORLD_VIEW_MEMBERS, 'an empty object lacks every member');
});

test('missingMembers: the contract names every query the game asks the world', () => {
  assert.deepEqual(WORLD_VIEW_MEMBERS, ['id', 'box', 'grid', 'heightAt', 'groundAt', 'waterLevelAt', 'openWaterAt',
    'roadTopAt', 'roadSurfaceAt', 'waterDist', 'coarseHeightAt', 'bridgeAt', 'skyGroundAt', 'heliGroundAt', 'roofedAt',
    'underHill', 'ceilingAt', 'nearestRoadPoint', 'roadSegmentsNear', 'collidersNear', 'levels']);
});

test('assertWorldView: names what is missing', () => {
  assert.throws(() => assertWorldView({}, ['heightAt']), /WorldView lacks: heightAt/);
  assert.throws(() => assertWorldView({}, ['heightAt', 'levels']), /WorldView lacks: heightAt, levels/);
});

test('assertWorldView: a full view passes and is returned as it is', () => {
  const view = stubView();
  assert.equal(assertWorldView(view), view);
});
