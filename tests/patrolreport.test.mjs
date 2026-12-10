// #1698: the patrol's findings as clipboard text and as what localStorage keeps between runs. Pure, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PATROL_STORE, PATROL_STORED_MAX, stamp, findingLine, findingsReport, storedFindings, restoredFindings } from '../patrolreport.js';

const LABELS = { house: 'Haus schwebt', water: 'Gelände im Wasser', deck: 'Brückenstufe', road: 'Gras über Strasse', fall: 'Auto stürzt', sunk: 'Auto versinkt', stuck: 'Auto steckt fest' };
const house = { kind: 'house', id: 4711, x: 12.04, z: -40.46, value: 0.84, key: 'house:4711' };
const deck = { kind: 'deck', id: '12:0', x: 1, z: 2, value: -0.9, key: 'deck:12:0' };

test('patrolStore_isTheGamesOwnKey', () => {
  assert.equal(PATROL_STORE, 'mm.patrolFindings');
  assert.equal(PATROL_STORED_MAX, 500);
});

test('stamp_localDateAndTime', () => {
  assert.equal(stamp(new Date(2026, 11, 10, 9, 5)), '2026-12-10 09:05');
});

test('findingLine_readableHeadAndMachineTail', () => {
  assert.equal(findingLine(house, LABELS.house), 'Haus schwebt · 0.8 m · x 12.0 z -40.5 · id 4711 @12.0,-40.5 id=4711 kind=house');
  assert.equal(findingLine(deck, LABELS.deck), 'Brückenstufe · -0.9 m · x 1.0 z 2.0 · id 12:0 @1.0,2.0 id=12:0 kind=deck');
});

test('findingsReport_headerThenFindingsOldestFirst', () => {
  const text = findingsReport({ findings: [deck, house], labels: LABELS, version: '1.2.3', date: new Date(2026, 11, 10, 9, 5), run: { cx: -5.5, cz: 7, r: 600 } });
  const lines = text.split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /1\.2\.3/);
  assert.match(lines[0], /2026-12-10 09:05/);
  assert.match(lines[0], /x -5\.5 z 7\.0/);
  assert.match(lines[0], /600 m/);
  assert.match(lines[0], /2 .*Haus schwebt 1.*Brückenstufe 1/);
  assert.equal(lines[1], findingLine(house, LABELS.house));   // oldest first: the panel lists newest first
  assert.equal(lines[2], findingLine(deck, LABELS.deck));
});

test('findingsReport_withoutARun_stillHasAHeader', () => {
  const lines = findingsReport({ findings: [], labels: LABELS, version: '1.2.3', date: new Date(2026, 11, 10, 9, 5), run: null }).split('\n');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /0 /);
});

test('storedFindings_keepsTheNewestAndOnlyTheStoredFields', () => {
  const many = Array.from({ length: PATROL_STORED_MAX + 10 }, (_, i) => ({ ...house, id: i, key: `house:${i}` }));
  const kept = JSON.parse(storedFindings(many));
  assert.equal(kept.length, PATROL_STORED_MAX);
  assert.equal(kept[0].id, 0);   // the list comes in newest first, so the first ones are kept
  assert.deepEqual(Object.keys(kept[0]).sort(), ['id', 'key', 'kind', 'value', 'x', 'z']);
});

test('storedFindings_roundTripsThroughRestore', () => {
  assert.deepEqual(restoredFindings(storedFindings([deck, house])), [deck, house]);
});

test('restoredFindings_anythingUnreadableIsAnEmptyList', () => {
  assert.deepEqual(restoredFindings('{'), []);
  assert.deepEqual(restoredFindings(null), []);
  assert.deepEqual(restoredFindings('{"findings":[]}'), []);
  assert.deepEqual(restoredFindings(JSON.stringify([{ kind: 1 }])), []);
  assert.deepEqual(restoredFindings(JSON.stringify([{ kind: 'house', id: 1, x: 'east', z: 2, key: 'house:1' }])), []);
  assert.deepEqual(restoredFindings(JSON.stringify([house, { kind: 'house' }])), [house]);   // one bad entry does not lose the rest
});
