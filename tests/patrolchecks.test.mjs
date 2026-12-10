// #1698: the patrol's anomaly checks, its findings list and the scanner that visits each thing once. Pure, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCAN } from '../groundscan.js';
import {
  PATROL_LIMITS, PATROL_KINDS, PATROL_CELL, cellId, checkHouse, checkWater, checkDeck, checkRoadProbe, checkCarBody,
  createFallWatch, stuckFinding, createFindings, createScanner,
} from '../patrolchecks.js';

const house = { id: 7, rect: [0, 0, 10, 10, 0], ring: [[-3, -3], [3, -3], [3, 3], [-3, 3]] };
const probe = { x: 3, z: 4, n: 'Hauptstrasse', cls: 'residential', side: 'left' };
const flat = () => 0;

test('patrolLimits_coverEveryKindInPanelOrder', () => {
  assert.deepEqual(PATROL_KINDS, ['house', 'water', 'deck', 'road', 'fall', 'sunk', 'stuck']);
  assert.equal(PATROL_LIMITS.road, SCAN.tol);
  assert.ok(PATROL_KINDS.filter((k) => k !== 'stuck').every((k) => Number.isFinite(PATROL_LIMITS[k])));
});

test('cellId_groupsEverythingInOneCell', () => {
  assert.equal(cellId(1, 2), cellId(PATROL_CELL - 1, 2));
  assert.notEqual(cellId(1, 2), cellId(PATROL_CELL + 1, 2));
  assert.notEqual(cellId(1, 2), cellId(1, -1));
});

test('checkHouse_rectOverSlope_finding', () => {
  const f = checkHouse(house, (x) => (x < -4 ? -1 : 0));
  assert.equal(f.kind, 'house');
  assert.equal(f.id, 7);
  assert.equal(f.value, 1);
  assert.equal(checkHouse(house, flat), null);
});

test('checkWater_groundThroughTheSurface_finding', () => {
  const f = checkWater(0, 0, { terrainAt: () => 1, waterAt: () => 0.5, roadAt: () => -Infinity });
  assert.equal(f.kind, 'water');
  assert.ok(Math.abs(f.value - 0.5) < 1e-9);
  assert.equal(checkWater(0, 0, { terrainAt: () => 0.5, waterAt: () => 0.5, roadAt: () => -Infinity }), null);
  assert.equal(checkWater(0, 0, { terrainAt: () => 1, waterAt: () => null, roadAt: () => -Infinity }), null);
  assert.equal(checkWater(0, 0, { terrainAt: () => 1, waterAt: () => 0.5, roadAt: () => 2 }), null);   // a road bridges the water here
});

test('checkDeck_endStepsOffWhatItMeets_finding', () => {
  const f = checkDeck({ id: '12:0', x: 1, z: 2, drop: 0.9 });
  assert.equal(f.kind, 'deck');
  assert.equal(f.id, '12:0');
  assert.equal(f.value, 0.9);
  assert.equal(checkDeck({ id: '12:1', x: 1, z: 2, drop: 0.1 }), null);
});

test('checkRoadProbe_greenOverTheRoad_finding', () => {
  const f = checkRoadProbe(probe, () => 10, () => 10.5);
  assert.equal(f.kind, 'road');
  assert.ok(Math.abs(f.value - 0.5) < 1e-9);
  assert.equal(checkRoadProbe(probe, () => 10, () => 10), null);
  assert.equal(checkRoadProbe(probe, () => null, () => 10), null);   // no road drawn there: nothing to compare
});

test('checkCarBody_noseInHill_sunk', () => {
  const f = checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: 0 }, (x) => (x > 1.5 ? 0.5 : 0));
  assert.equal(f.kind, 'sunk');
  assert.ok(Math.abs(f.value - 0.5) < 1e-9);
  assert.equal(checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: 0 }, flat), null);
});

test('fallWatch_dropOver1m_onLanding', () => {
  const w = createFallWatch();
  assert.equal(w.step({ x: 0, z: 0, y: 5, air: true }), null);
  const f = w.step({ x: 0, z: 0, y: 3, air: false });
  assert.equal(f.kind, 'fall');
  assert.equal(f.value, 2);
  assert.equal(w.step({ x: 0, z: 0, y: 3, air: false }), null);   // the watch is clear again after a landing
});

test('fallWatch_shortHop_noFinding', () => {
  const w = createFallWatch();
  w.step({ x: 0, z: 0, y: 5, air: true });
  assert.equal(w.step({ x: 0, z: 0, y: 4.5, air: false }), null);
});

test('stuckFinding_sitsWhereTheCarStands', () => {
  const f = stuckFinding({ x: 10, z: -20 });
  assert.equal(f.kind, 'stuck');
  assert.equal(f.id, cellId(10, -20));
});

test('findings_onePerKindAndId_newestFirst', () => {
  const f = createFindings();
  assert.ok(f.add({ kind: 'house', id: 1 }));
  assert.ok(!f.add({ kind: 'house', id: 1 }));
  assert.ok(f.add({ kind: 'deck', id: 1 }));   // same id, other kind
  assert.equal(f.list()[0].kind, 'deck');
  assert.equal(f.counts().house, 1);
  assert.equal(f.counts().water, 0);
  assert.equal(f.list()[0].key, 'deck:1');
});

test('findings_restoredOnesAreKeptAndNotAddedTwice', () => {
  const f = createFindings([{ kind: 'deck', id: 1, key: 'deck:1' }, { kind: 'house', id: 1, key: 'house:1' }]);
  assert.equal(f.list().length, 2);
  assert.equal(f.list()[0].kind, 'deck');   // the restored list is newest first and stays that way
  assert.ok(!f.add({ kind: 'house', id: 1 }));
  assert.equal(f.counts().house, 1);
});

test('scanner_visitsEachEntryOnce', () => {
  const s = createScanner([{ x: 0, z: 0 }, { x: 500, z: 0 }], 60), seen = [];
  s.near(10, 0, (e) => seen.push(e.x));
  s.near(10, 0, (e) => seen.push(e.x));
  assert.deepEqual(seen, [0]);
  s.near(490, 0, (e) => seen.push(e.x));
  assert.deepEqual(seen, [0, 500]);
});
