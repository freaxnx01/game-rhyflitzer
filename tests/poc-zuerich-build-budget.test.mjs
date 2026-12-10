// #1551 Task 20c: the per-frame build budget scales with the frame time, 4 ms at 60 fps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBudgetMs, createBuildBudget } from '../poc/webgpu-zuerich/js/zuerich-build-budget.js';

test('buildBudgetMs: 60 fps and faster keep the spec budget of 4 ms', () => {
  assert.ok(Math.abs(buildBudgetMs(16.7) - 4) < 0.2);   // 4.175: a quarter of the frame, within the spec's 4 ms
  assert.equal(buildBudgetMs(8), 4);
});

test('buildBudgetMs: a quarter of a slow frame', () => {
  assert.equal(buildBudgetMs(40), 10);
});

test('buildBudgetMs: never above 12 ms', () => {
  assert.equal(buildBudgetMs(1000), 12);
});

test('buildBudgetMs: no usable frame time gives the minimum', () => {
  assert.equal(buildBudgetMs(NaN), 4);
});

test('createBuildBudget: before any frame the budget is 4 ms', () => {
  assert.equal(createBuildBudget().budgetMs(), 4);
});

test('createBuildBudget: one 1000 ms frame among 16.7 ms frames keeps the budget at 4', () => {
  const budget = createBuildBudget();
  for (let i = 0; i < 9; i++) budget.record(16.7);
  budget.record(1000);
  assert.ok(Math.abs(budget.budgetMs() - 4) < 0.2);
});

test('createBuildBudget: a sustained slow renderer opens the budget', () => {
  const budget = createBuildBudget();
  for (let i = 0; i < 10; i++) budget.record(16.7);
  for (let i = 0; i < 6; i++) budget.record(1000);
  assert.equal(budget.budgetMs(), 12);
});

test('createBuildBudget: recovers when the frames get fast again', () => {
  const budget = createBuildBudget();
  for (let i = 0; i < 10; i++) budget.record(1000);
  for (let i = 0; i < 10; i++) budget.record(16.7);
  assert.ok(Math.abs(budget.budgetMs() - 4) < 0.2);
});

test('createBuildBudget: ignores zero and non-finite frame times', () => {
  const budget = createBuildBudget();
  budget.record(0);
  budget.record(Infinity);
  assert.equal(budget.budgetMs(), 4);
});
