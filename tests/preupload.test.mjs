// #2200 (fps on the Tab A8): light uploads what lies just past its fog before the drive gets there -- the slice budget,
// the batch a slice takes and the upload rate it learns
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preUploadBudget, batchSize, nextRate, inRing } from '../preupload.js';

test('preUploadBudget_Driving_AnEighthOfTheFrameBetween2And8Ms', () => {
  assert.equal(preUploadBudget(false, 40), 5);
  assert.equal(preUploadBudget(false, 8), 2);
  assert.equal(preUploadBudget(false, 200), 8);
});

test('preUploadBudget_OnTheMenu_30Ms', () => {
  assert.equal(preUploadBudget(true, 16), 30);
});

test('batchSize_TakesItemsWhileTheirBytesFit', () => {
  assert.equal(batchSize([100, 200, 300, 400], 650), 3);
});

test('batchSize_FirstItemBiggerThanTheBudget_StillTakesOne', () => {
  assert.equal(batchSize([5000, 10], 100), 1);
});

test('batchSize_EmptyQueue_Zero', () => {
  assert.equal(batchSize([], 100), 0);
});

test('nextRate_MovesAQuarterTowardsTheMeasuredRate', () => {
  assert.equal(nextRate(100000, 400000, 2), 125000);   // measured 200 000 bytes/ms
});

test('nextRate_ASliceTooShortToTime_KeepsTheRate', () => {
  assert.equal(nextRate(100000, 400000, 0), 100000);
});

test('nextRate_NeverBelowTheFloor', () => {
  assert.equal(nextRate(70000, 1, 50), 65536);   // a hitch on a tiny batch must not shrink the batches to nothing
});

test('inRing_NearSideWithinReachPlusMargin_True', () => {
  assert.equal(inRing(1400, 840, 700), true);
  assert.equal(inRing(1600, 840, 700), false);
});
