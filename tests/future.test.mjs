// #582: the future mode „Sisslerfeld morgen" -- its tour data and the show rule. Pure module, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUTURE_TOUR, TOUR_DEFS, tourFor, tourDone, tourLegHint, futureShown, BACHEM } from '../future.js';
import { HOCHRHEIN_COURSES } from '../courses.js';
import { CABLECAR } from '../cablecar.js';

test('the Hochrhein tour leads to the Südspange first, the Bachem plot second, the cable car last (#581)', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(def, TOUR_DEFS.hochrhein);
  assert.deepEqual(def.stations.map(s => s.id), ['suedspange', 'bachem', 'seilbahn']);
  assert.deepEqual(def.stations.map(s => s.hint), ['tourHintSuedspange', 'tourHintBachem', 'tourHintSeilbahn']);
});

test('tourDone (#581): the cable-car station does not end the tour, the cabin\'s arrival does', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(tourDone(def, 1, false), false);
  assert.equal(tourDone(def, 2, false), false);
  assert.equal(tourDone(def, 2, true), true);
  assert.equal(tourDone(def, 1, true), false);   // an arrival before the last station ends nothing
});

test('tourDone: a tour whose last station has no ride ends on that checkpoint', () => {
  const def = { stations: [{ id: 'a' }, { id: 'b' }] };
  assert.equal(tourDone(def, 0, false), false);
  assert.equal(tourDone(def, 1, false), true);
});

test('tourLegHint (#1751): a station\'s hint shows while its time lasts, then the drive-to line', () => {
  assert.equal(FUTURE_TOUR.hintS, 10);
  assert.equal(tourLegHint(0, 0), -1);              // before the first station: drive to station 1
  assert.equal(tourLegHint(0, 5), -1);
  assert.equal(tourLegHint(1, FUTURE_TOUR.hintS), 0); // just arrived at station 1: its hint
  assert.equal(tourLegHint(2, 0.01), 1);
  assert.equal(tourLegHint(2, 0), -1);              // time up: drive to station 3
  assert.equal(tourLegHint(2, -0.5), -1);
});

test('the cable-car station lies on the road a short walk from the waiting cabin (#581)', () => {
  const st = TOUR_DEFS.hochrhein.stations[2];
  assert.equal(st.endsOnArrival, true);
  const d = Math.hypot(st.x - CABLECAR.valley.x, st.z - CABLECAR.valley.z);
  assert.ok(d > CABLECAR.board.near && d < 60, d);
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

test('the tour starts at the Smile-Kreisel, facing south towards the Südspange (#1750)', () => {
  const { start, stations } = TOUR_DEFS.hochrhein;
  const smile = HOCHRHEIN_COURSES.flatMap(c => c.cps).find(c => c.n === 'Smile-Kreisel');
  assert.ok(smile, 'the Smile-Kreisel checkpoint exists');
  assert.ok(Math.hypot(start.x - smile.x, start.z - smile.z) < 35, start);
  assert.ok(Math.sin(start.th) > 0.9, start.th);                    // forward points south (z grows southwards)
  assert.ok(Math.hypot(start.x - stations[0].x, start.z - stations[0].z) < 1000);
});

test('the checkpoint radius is the tutorial’s, so a station counts on arrival', () => {
  assert.equal(FUTURE_TOUR.cpRadius, 8);
});
