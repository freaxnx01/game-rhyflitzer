// #1698: the patrol's anomaly checks, its findings list and the scanner that visits each thing once. Pure, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAP_OK, GAP_WARN } from '../groundgap.js';
import {
  PATROL_LIMITS, PATROL_KINDS, PATROL_CELL, cellId, checkHouse, checkWater, checkDeck, checkRoadProbe, checkCarBody,
  createFallWatch, stuckFinding, createFindings, createScanner, gapCells, checkRoadGap, gapSeverity, isReportable,
} from '../patrolchecks.js';

const house = { id: 7, rect: [0, 0, 10, 10, 0], ring: [[-3, -3], [3, -3], [3, 3], [-3, 3]] };
const probe = { x: 3, z: 4, n: 'Hauptstrasse', cls: 'residential', side: 'left' };
const flat = () => 0;

test('patrolLimits_coverEveryKindInPanelOrder', () => {
  assert.deepEqual(PATROL_KINDS, ['house', 'water', 'deck', 'road', 'roadGap', 'fall', 'sunk', 'stuck']);
  assert.equal(PATROL_LIMITS.road, 0.15);
  assert.equal(PATROL_LIMITS.roadGap, GAP_OK);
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

// 2026-12-29: ten Hochrhein findings of 1.4 to 11 cm green over the road showed nothing in their pictures
test('checkRoadProbe_greenAFewCentimetresOver_noFinding', () => {
  assert.equal(checkRoadProbe(probe, () => 10, () => 10.11), null);
  assert.equal(checkRoadProbe(probe, () => 10, () => 10.2).kind, 'road');
});

// #2633: a road along x, |z| <= 2, inside the cell 0..24 x -24..0 shifted to its middle
const strip = (top, ground) => ({ surf: (x, z) => (Math.abs(z + 12) <= 2 ? top : NaN), top: () => top, ground });
const CELL = { x: 12, z: -12, id: cellId(12, -12) };

test('checkRoadGap_schulhausstrasseBefore2628_error', () => {   // #2620: ribbon 19.59 m, drawn ground 15.71 m
  const f = checkRoadGap(CELL, strip(19.59, () => 15.71));
  assert.equal(f.kind, 'roadGap');
  assert.equal(f.id, CELL.id);
  assert.ok(Math.abs(f.value - 3.88) < 1e-9);
  assert.equal(gapSeverity(f.value), 'error');
});

test('checkRoadGap_largestGapOfTheCell_atItsSpot', () => {
  const f = checkRoadGap(CELL, strip(2, (x) => (Math.abs(x - 20) < 0.1 ? 1 : 1.8)));
  assert.ok(Math.abs(f.value - 1) < 1e-9);
  assert.equal(f.x, 20);
});

test('checkRoadGap_step_warning_flush_null_groundOverRoad_null', () => {
  assert.equal(gapSeverity(checkRoadGap(CELL, strip(2, () => 1.8)).value), 'warning');
  assert.equal(checkRoadGap(CELL, strip(2, () => 1.95)), null);
  assert.equal(checkRoadGap(CELL, strip(2, () => 3)), null);
  assert.equal(checkRoadGap(CELL, { surf: () => NaN, top: () => NaN, ground: () => 0 }), null);
});

test('checkRoadGap_edgeInTheNextCell_isNotThisCells', () => {
  const h = { surf: (x) => (x >= 24 ? 2 : NaN), top: () => 2, ground: () => 0 };
  assert.equal(checkRoadGap(CELL, h), null);
});

test('gapCells_coverTheCircleOnce', () => {
  const cells = gapCells({ cx: 0, cz: 0 }, 60);
  assert.equal(new Set(cells.map((c) => c.id)).size, cells.length);
  assert.ok(cells.every((c) => c.id === cellId(c.x, c.z) && Math.hypot(c.x, c.z) <= 60));
  assert.ok(cells.some((c) => c.id === cellId(1, 1)));
});

test('isReportable_onlyRoadGapWarningsStayLocal', () => {
  assert.equal(isReportable({ kind: 'roadGap', value: 0.2 }), false);
  assert.equal(isReportable({ kind: 'roadGap', value: 0.31 }), true);
  assert.equal(isReportable({ kind: 'stuck', value: 0 }), true);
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
