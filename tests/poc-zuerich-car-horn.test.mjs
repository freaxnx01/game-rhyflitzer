// #2791: the horn of a car the player holds up -- when it hoots (planner), and the voice it gets in space (playCarHorn on a fake audio context).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHornPlanner, playCarHorn, HORN } from '../poc/webgpu-zuerich/js/zuerich-car-horn.js';

const WHY_EXTERNAL = 6;
const heldCar = (id, x = 10, extra = {}) => ({ id, x, y: 0, z: 0, why: WHY_EXTERNAL, blockExt: 0, still: HORN.after + 1, ...extra });
const hear = { x: 0, y: 1.5, z: 0 };

test('hornPlanner_carHeldByThePlayerLongEnough_hoots', () => {
  const planner = createHornPlanner();
  const event = planner.update(0.1, [heldCar(1)], hear);
  assert.equal(event?.id, 1);
  assert.equal(event.x, 10);
});

test('hornPlanner_carNotHeldLongEnough_orHeldByATram_orNotByThePlayer_staysQuiet', () => {
  const planner = createHornPlanner();
  assert.equal(planner.update(0.1, [heldCar(1, 10, { still: HORN.after - 1 })], hear), null);
  assert.equal(planner.update(0.1, [heldCar(2, 10, { blockExt: 3 })], hear), null);
  assert.equal(planner.update(0.1, [heldCar(3, 10, { why: 1 })], hear), null);
});

test('hornPlanner_carFarAway_staysQuiet', () => {
  const planner = createHornPlanner();
  assert.equal(planner.update(0.1, [heldCar(1, HORN.range + 5)], hear), null);
});

test('hornPlanner_severalCars_oneHornAtATimeAndEachCarWaitsBeforeItHootsAgain', () => {
  const planner = createHornPlanner();
  const cars = [heldCar(1, 10), heldCar(2, 14), heldCar(3, 18)];
  const heard = [];
  let t = 0;
  while (t < HORN.repeat * 1.5) {
    const event = planner.update(0.1, cars, hear);
    if (event) heard.push({ id: event.id, at: t });
    t += 0.1;
  }
  assert.ok(heard.length >= 3, `three cars hooted in ${t.toFixed(0)} s: ${heard.length}`);
  for (let i = 1; i < heard.length; i++) assert.ok(heard[i].at - heard[i - 1].at >= HORN.gap - 0.15, `gap between two horns: ${(heard[i].at - heard[i - 1].at).toFixed(1)} s`);
  const first = heard.filter((h) => h.id === heard[0].id);
  for (let i = 1; i < first.length; i++) assert.ok(first[i].at - first[i - 1].at >= HORN.repeat - 0.15);
});

const fakeContext = () => {
  const log = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = (kind) => ({ kind, connect() { return this; }, disconnect() {}, ...Object.fromEntries(['gain', 'frequency', 'Q', 'detune', 'positionX', 'positionY', 'positionZ'].map((k) => [k, param()])) });
  return {
    log, currentTime: 10, listener: { positionX: param(), positionY: param(), positionZ: param(), forwardX: param(), forwardY: param(), forwardZ: param(), upX: param(), upY: param(), upZ: param() },
    createPanner() { const n = node('panner'); log.push(n); return n; },
    createGain() { return node('gain'); },
    createBiquadFilter() { return node('filter'); },
    createOscillator() { const n = node('osc'); n.start = () => {}; n.stop = () => {}; log.push(n); return n; }
  };
};

test('playCarHorn_event_isPlacedInSpaceAtTheCar', () => {
  const context = fakeContext();
  playCarHorn(context, {}, { id: 1, x: 12, y: 0.5, z: -7, variant: 0 });
  const panner = context.log.find((n) => n.kind === 'panner');
  assert.equal(panner.positionX.value, 12);
  assert.equal(panner.positionY.value, 0.5);
  assert.equal(panner.positionZ.value, -7);
  assert.ok(context.log.filter((n) => n.kind === 'osc').length >= 2, 'a two-tone horn');
});
