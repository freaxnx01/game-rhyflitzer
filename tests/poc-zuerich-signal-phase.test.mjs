// #1578: the invented signal phase table of the Zürich PoC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PHASES, CYCLE, setOffset, phaseAt, phaseAtCycle, lampStates, lampColour } from '../poc/webgpu-zuerich/js/zuerich-signal-phase.js';

const STATES = ['red', 'redAmber', 'green', 'amber'];

test('phaseTable_matchesTheSpec', () => {
  const rows = [
    [0, 1, 'redAmber', 'red', 'red'], [1, 27, 'green', 'red', 'red'], [27, 30, 'amber', 'red', 'red'], [30, 32, 'red', 'red', 'red'],
    [32, 33, 'red', 'redAmber', 'red'], [33, 51, 'red', 'green', 'red'], [51, 54, 'red', 'amber', 'red'], [54, 56, 'red', 'red', 'red'],
    [56, 66, 'red', 'red', 'green'], [66, 70, 'red', 'red', 'red']
  ];
  assert.equal(CYCLE, 70);
  assert.equal(PHASES.length, rows.length);
  for (const [from, to, axis0, axis1, ped] of rows) {
    assert.deepEqual(phaseAtCycle((from + to) / 2), { axis0, axis1, ped }, `${from}-${to}`);
  }
  assert.equal(PHASES[0].from, 0);
  assert.equal(PHASES.at(-1).to, CYCLE);
});

test('phaseAt_isPeriodic_andAlwaysDefined', () => {
  for (const t of [-1000, -0.5, 0, 69.999, 70, 1e7]) {
    const phase = phaseAt(7, t);
    assert.ok(STATES.includes(phase.axis0) && STATES.includes(phase.axis1) && ['red', 'green'].includes(phase.ped), String(t));
    assert.deepEqual(phase, phaseAtCycle(t + setOffset(7)));
    assert.deepEqual(phaseAt(7, t + CYCLE), phase);
  }
});

test('setOffset_isStable_andSpreads', () => {
  assert.equal(setOffset(123456789), setOffset(123456789));
  const offsets = Array.from({ length: 100 }, (_, i) => setOffset(1000 + i * 7919));
  assert.ok(offsets.every((o) => Number.isInteger(o) && o >= 0 && o < CYCLE));
  assert.ok(new Set(offsets).size >= 20);
});

test('lampStates_redAmber_lightsTwo', () => {
  assert.deepEqual(lampStates({ axis: 0, ped: false }, { axis0: 'redAmber', axis1: 'red', ped: 'red' }), { red: true, amber: true, green: false });
  assert.deepEqual(lampStates({ axis: 1, ped: false }, { axis0: 'green', axis1: 'amber', ped: 'red' }), { red: false, amber: true, green: false });
  assert.deepEqual(lampStates({ axis: 0, ped: false }, { axis0: 'green', axis1: 'red', ped: 'red' }), { red: false, amber: false, green: true });
});

test('lampStates_pedHead_neverAmber', () => {
  for (const t of [0, 10, 31, 52, 60, 68]) {
    const lit = lampStates({ axis: 0, ped: true }, phaseAtCycle(t));
    assert.equal(lit.amber, false);
    assert.notEqual(lit.red, lit.green);
  }
});

test('lampColour_namesTheStateForTheMap', () => {
  assert.equal(lampColour({ axis: 0, ped: false }, { axis0: 'redAmber', axis1: 'red', ped: 'red' }), 'amber');
  assert.equal(lampColour({ axis: 1, ped: false }, { axis0: 'green', axis1: 'green', ped: 'red' }), 'green');
  assert.equal(lampColour({ axis: 0, ped: true }, { axis0: 'green', axis1: 'red', ped: 'green' }), 'green');
});
