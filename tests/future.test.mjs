// #582: the future mode „Sisslerfeld morgen" -- its tour data and the show rule. Pure module, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUTURE_TOUR, TOUR_DEFS, tourFor, tourDone, tourAwaitsRide, tourLegHint, tourHintSeconds, futureShown, BACHEM } from '../future.js';
import { HOCHRHEIN_COURSES } from '../courses.js';
import { CABLECAR } from '../cablecar.js';
import { CROSSINGS } from '../rheinquerung.js';
import { STRINGS } from '../strings.js';

test('the Hochrhein tour leads to the Südspange, Bachem, the cable car, the Rhine bridge Sisseln last (#2112)', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(def, TOUR_DEFS.hochrhein);
  assert.deepEqual(def.stations.map(s => s.id), ['suedspange', 'bachem', 'seilbahn', 'sisseln']);
  assert.deepEqual(def.stations.map(s => s.hint), ['tourHintSuedspange', 'tourHintBachem', 'tourHintSeilbahn', 'tourHintSisseln']);
});

test('the Sisseln station stands on the bridge\'s south approach, short of the deck (#1752)', () => {
  const st = TOUR_DEFS.hochrhein.stations.find(s => s.id === 'sisseln');
  const c = CROSSINGS.find(c => c.id === 'sisseln');
  const [[ax, az], [bx, bz]] = c.approaches[0];
  const dx = bx - ax, dz = bz - az, t = ((st.x - ax) * dx + (st.z - az) * dz) / (dx * dx + dz * dz);
  assert.ok(t > 0.2 && t < 0.8, t);                                            // on the approach, not on the deck
  assert.ok(Math.hypot(st.x - ax - dx * t, st.z - az - dz * t) <= c.hw, st);   // on the road surface
});

test('the Sisseln hint exists in EN and DE and names both crossings (#1752)', () => {
  for (const lang of ['en', 'de']) {
    const s = STRINGS[lang].tourHintSisseln;
    assert.equal(typeof s, 'string', lang);
    assert.ok(s.includes('Stein') && s.includes('Bad Säckingen'), s);
  }
});

test('tourDone (#2112): only the last station ends the tour, the cable-car station never does', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(tourDone(def, 2), false);
  assert.equal(tourDone(def, 3), true);
  assert.equal(tourDone(def, 0), false);
});

test('tourAwaitsRide (#2112): from reaching the cable-car station until its ride has arrived', () => {
  const def = tourFor({ id: 'hochrhein' });
  assert.equal(tourAwaitsRide(def, -1, false), false);  // nothing reached yet
  assert.equal(tourAwaitsRide(def, 1, false), false);   // Bachem was the last
  assert.equal(tourAwaitsRide(def, 2, false), true);    // the cable-car station is reached
  assert.equal(tourAwaitsRide(def, 2, true), false);    // ride done
  assert.equal(tourAwaitsRide(def, 3, false), false);   // later stations never wait
});

test('tourHintSeconds (#2109): reading time follows the text, between 8 and 30 s', () => {
  assert.equal(tourHintSeconds(''), FUTURE_TOUR.hintMinS);
  assert.equal(tourHintSeconds('x'.repeat(40)), FUTURE_TOUR.hintMinS);     // 2 + 2.7 -> minimum
  assert.equal(tourHintSeconds('x'.repeat(1000)), FUTURE_TOUR.hintMaxS);
  assert.ok(Math.abs(tourHintSeconds(STRINGS.en.tourHintSisseln) - 17.73) < 0.05);
  assert.ok(tourHintSeconds(STRINGS.de.tourHintSisseln) > 17.5);
  assert.ok(tourHintSeconds(STRINGS.en.tourHintSuedspange) < 10 && tourHintSeconds(STRINGS.en.tourHintSuedspange) > 9);
});

test('tourHintSeconds: umlauts count once and the time never shrinks with more text', () => {
  assert.equal(tourHintSeconds('ü'.repeat(150)), tourHintSeconds('u'.repeat(150)));
  assert.ok(tourHintSeconds('x'.repeat(300)) >= tourHintSeconds('x'.repeat(200)));
});

test('tourLegHint (#1751): a station\'s hint shows while its time lasts, then the drive-to line', () => {
  assert.equal(tourLegHint(0, 0), -1);              // before the first station: drive to station 1
  assert.equal(tourLegHint(0, 5), -1);
  assert.equal(tourLegHint(1, 17), 0);              // just arrived at station 1: its hint
  assert.equal(tourLegHint(2, 0.01), 1);
  assert.equal(tourLegHint(2, 0), -1);              // time up: drive to station 3
  assert.equal(tourLegHint(2, -0.5), -1);
});

test('the cable-car station lies on the road a short walk from the waiting cabin (#581)', () => {
  const st = TOUR_DEFS.hochrhein.stations.find(s => s.id === 'seilbahn');
  const d = Math.hypot(st.x - CABLECAR.valley.x, st.z - CABLECAR.valley.z);
  assert.ok(d > CABLECAR.board.near && d < 60, d);
});

test('the cable-car station says where the car is parked after the ride: on the Murger Weg, clear of the top station (#2112)', () => {
  const st = TOUR_DEFS.hochrhein.stations.find(s => s.id === 'seilbahn');
  assert.equal(st.awaitsRide, true);
  const after = st.afterRide;
  assert.ok(Math.hypot(after.x - CABLECAR.top.x, after.z - CABLECAR.top.z) > 20);                 // not inside the station
  assert.ok(Math.hypot(after.x - CABLECAR.top.x, after.z - CABLECAR.top.z) < 40);                 // close enough to walk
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
