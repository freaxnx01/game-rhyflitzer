import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEED_VIEW, speedShare, restView, extraFov, stepSpeedView, lagLead } from '../speedview.js';

const DT = 1 / 60;
const run = (state, input, seconds) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) state = stepSpeedView(state, input, DT);
  return state;
};

test('speedShare_townSpeed_changesNothing', () => {
  assert.equal(speedShare(0), 0);
  assert.equal(speedShare(50 / 3.6), 0);
  assert.equal(speedShare(SPEED_VIEW.full), 1);
  assert.equal(speedShare(200), 1);
});

test('stepSpeedView_steadyFastDrive_reachesTheFullWidening', () => {
  assert.ok(Math.abs(extraFov(run(restView(), { speed: 52, nitro: 0 }, 4)) - SPEED_VIEW.wide) < 0.05);
});

test('stepSpeedView_nitro_pushesThenSettlesAndNeverPassesTheLimit', () => {
  let state = run(restView(), { speed: 52, nitro: 0 }, 4);
  let peak = 0;
  for (let i = 0; i < 180; i++) { state = stepSpeedView(state, { speed: 60, nitro: 1 }, DT); peak = Math.max(peak, extraFov(state)); }
  assert.ok(peak > SPEED_VIEW.wide + 4, `peak ${peak}`);
  assert.ok(peak <= SPEED_VIEW.wide + SPEED_VIEW.kick);
  assert.ok(extraFov(state) < peak - 1, 'settles while held');
  assert.ok(extraFov(state) > SPEED_VIEW.wide + 2, 'some of it stays');
});

test('stepSpeedView_nitroAtAStandstill_pushesNothing', () => {
  assert.equal(extraFov(run(restView(), { speed: 0, nitro: 1 }, 1)), 0);
});

test('stepSpeedView_braking_goesBackToRest', () => {
  const fast = run(restView(), { speed: 70, nitro: 1 }, 3);
  assert.ok(extraFov(run(fast, { speed: 0, nitro: 0 }, 4)) < 0.05);
});

test('lagLead_steadySpeed_leavesNoLagAtAnyFrameRate', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const v = 60, rate = 6;
    let eye = 0, x = 0;
    for (let i = 0; i < 5 / dt; i++) { x += v * dt; eye += (x + v * lagLead(rate, dt) - eye) * (1 - Math.exp(-rate * dt)); }
    assert.ok(Math.abs(eye - x) < 0.01, `dt ${dt}: ${eye - x}`);
  }
});
