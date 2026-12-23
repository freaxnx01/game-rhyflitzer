// #2492: the four-tile start menu's pure rules -- which buttons sit in which tile's sub-row, what a tile's
// hidden/disabled/NEW state is given its children, and which sub-row a click or a start mode opens.
// Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MENU_GROUPS, groupOf, tileState, groupToOpen, toggleGroup } from '../menugroups.js';

const child = (id, hidden = false, disabled = false, isNew = false, title = '') => ({ id, hidden, disabled, isNew, title });

test('groupOf_unknownId_returnsNull', () => {
  assert.equal(groupOf('cruisebtn'), null);
  assert.equal(groupOf('nonsense'), null);
  assert.equal(groupOf(''), null);
});

test('groupOf_deliverybtn_isChallenges', () => {
  assert.equal(groupOf('deliverybtn'), 'challenges');
  assert.deepEqual(MENU_GROUPS.challenges, ['startbtn', 'blitzbtn', 'huntbtn', 'viewbtn', 'deliverybtn']);
  assert.deepEqual(MENU_GROUPS.time, ['erabtn', 'futurebtn']);
});

test('tileState_allChildrenHidden_hidesTile', () => {
  assert.equal(tileState([child('erabtn', true), child('futurebtn', true)]).hidden, true);
});

test('tileState_someChildrenHidden_tileStaysVisible', () => {
  // RACELESS hides Time trial and Blitz, the others stay: the Challenges tile keeps showing the rest
  const s = tileState([child('startbtn', true), child('blitzbtn', true), child('huntbtn'), child('viewbtn'), child('deliverybtn')]);
  assert.equal(s.hidden, false);
});

test('tileState_allVisibleDisabled_disablesWithFirstTitle', () => {
  const s = tileState([child('startbtn', true, false, false, 'hidden anyway'), child('blitzbtn', false, true, false, 'Blitz waits'), child('deliverybtn', false, true, false, 'Delivery waits')]);
  assert.deepEqual(s, { hidden: false, disabled: true, isNew: false, title: 'Blitz waits' });
});

test('tileState_oneEnabled_staysEnabled', () => {
  const s = tileState([child('startbtn', false, true, false, 'waiting'), child('blitzbtn', false, false, false, 'ready')]);
  assert.equal(s.disabled, false);
  assert.equal(s.title, '');
});

test('tileState_hiddenNewChild_isNotNew', () => {
  assert.equal(tileState([child('erabtn', true, false, true), child('futurebtn', true, false, true)]).isNew, false);
  assert.equal(tileState([child('erabtn', true, false, true), child('futurebtn', false, false, false)]).isNew, false);
});

test('tileState_anyNewChild_isNew', () => {
  assert.equal(tileState([child('erabtn', false, false, true), child('futurebtn', false, false, false)]).isNew, true);
});

test('toggleGroup_sameName_closes', () => {
  assert.equal(toggleGroup('challenges', 'challenges'), null);
  assert.equal(toggleGroup('time', 'time'), null);
  assert.equal(toggleGroup(null, 'challenges'), 'challenges');
  assert.equal(toggleGroup('challenges', 'time'), 'time');   // only one sub-row is open at a time
});

test('groupToOpen_cruisebtn_returnsNull', () => {
  assert.equal(groupToOpen('cruisebtn'), null);
  assert.equal(groupToOpen('tutorialbtn'), null);
  assert.equal(groupToOpen('blitzbtn'), 'challenges');
  assert.equal(groupToOpen('futurebtn'), 'time');
  assert.equal(groupToOpen('deliverybtn'), 'challenges');
});
