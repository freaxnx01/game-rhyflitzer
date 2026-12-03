// #582: the future mode „Sisslerfeld morgen" -- its tour data and the show rule. Pure module, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUTURE_TOUR, TOUR_DEFS, tourFor, futureShown, BACHEM } from '../future.js';

test('the Hochrhein tour leads to the Südspange first, the Bachem plot second', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(def, TOUR_DEFS.hochrhein);
  assert.deepEqual(def.stations.map(s => s.id), ['suedspange', 'bachem']);
  assert.deepEqual(def.stations.map(s => s.hint), ['tourHintSuedspange', 'tourHintBachem']);
});

test('tourFor: a generated world and an unknown region have no tour', () => {
  assert.equal(tourFor({ generated: true, id: 'x' }), null);
  assert.equal(tourFor({ id: 'ehrendingen' }), null);
  assert.equal(tourFor({ generated: true, id: 'hochrhein' }), null);
});

test('futureShown: future-only shows while the switch is on, present-only while it is off, everything else always', () => {
  assert.equal(futureShown({ future: true }, false), false);
  assert.equal(futureShown({ future: true }, true), true);
  assert.equal(futureShown({ present: true }, true), false);
  assert.equal(futureShown({ present: true }, false), true);
  assert.equal(futureShown({}, true), true);
  assert.equal(futureShown({}, false), true);
});

test('every Bachem hall has a plausible footprint and height', () => {
  assert.ok(BACHEM.halls.length >= 3 && BACHEM.halls.length <= 5, BACHEM.halls.length);
  for (const h of BACHEM.halls) {
    assert.ok(h.w > 0 && h.d > 0 && h.h > 0, h);
    assert.ok(h.h >= 12 && h.h <= 18, h);
    assert.equal(typeof h.rot, 'number', h);
  }
});

test('the board stands by the road at the plot', () => {
  const { board } = BACHEM;
  assert.ok(Number.isFinite(board.x) && Number.isFinite(board.z) && Number.isFinite(board.rot), board);
  const near = BACHEM.halls.some(h => Math.hypot(h.x - board.x, h.z - board.z) < 200);
  assert.ok(near, 'the board belongs to the halls it labels');
});

test('the tour starts within a short drive of station 1', () => {
  const { start, stations } = TOUR_DEFS.hochrhein;
  assert.ok(Math.hypot(start.x - stations[0].x, start.z - stations[0].z) < 400);
});

test('the checkpoint radius is the tutorial’s, so a station counts on arrival', () => {
  assert.equal(FUTURE_TOUR.cpRadius, 8);
});
