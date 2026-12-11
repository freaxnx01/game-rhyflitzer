// #1802: the WorldView contract -- the member list every world implementation answers, missingMembers and
// assertWorldView. Pure: node --test imports this without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_VIEW_MEMBERS, missingMembers, assertWorldView } from '../worldview.js';

// a view with every member: the values as plain objects, the queries as functions
function stubView() {
  const view = { id: 'stub', box: { x0: 0, x1: 8, z0: 0, z1: 8 }, grid: { x0: 0, z0: 0, dx: 8, dz: 8, nx: 1, nz: 1, GW: 8, GD: 8 }, levels: { id: 'surface' } };
  for (const name of WORLD_VIEW_MEMBERS) if (view[name] === undefined) view[name] = () => 0;
  return view;
}

test('missingMembers_emptyView_namesTheMissingMember', () => {
  assert.deepEqual(missingMembers({}, ['heightAt']), ['heightAt']);
});

test('missingMembers_numberWhereAFunctionIsListed_countsAsMissing', () => {
  const view = stubView();
  view.heightAt = 5;
  assert.deepEqual(missingMembers(view), ['heightAt']);
});

test('missingMembers_fullStub_findsNothingMissing', () => {
  assert.deepEqual(missingMembers(stubView()), []);
});

test('assertWorldView_missingMember_throwsNamingIt', () => {
  assert.throws(() => assertWorldView({}, ['heightAt']), /WorldView lacks: heightAt/);
});

test('assertWorldView_severalMissing_areCommaJoined', () => {
  assert.throws(() => assertWorldView({}, ['a', 'b']), /WorldView lacks: a, b/);
});

test('assertWorldView_fullStub_isReturnedAsIs', () => {
  const view = stubView();
  assert.equal(assertWorldView(view), view);
});
