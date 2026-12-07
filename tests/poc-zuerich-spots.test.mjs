/* #1493: the Zürich PoC's one spot table (key code -> street -> display name) and the hint text built from it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPOTS, spotForCode, spotForStreet, spotHints } from '../poc/webgpu-zuerich/js/zuerich-spots.js';

test('SPOTS_listsTheFourSpotsInKeyOrder', () => {
  assert.deepEqual(SPOTS.map((s) => s.code), ['Digit1', 'Digit2', 'Digit3', 'Digit4']);
  assert.deepEqual(SPOTS.map((s) => s.street), ['Limmatquai', 'Niederdorfstrasse', 'Bahnhofstrasse', 'Bahnhofplatz']);
  assert.deepEqual(SPOTS.map((s) => s.name), ['Limmatquai', 'Niederdorfstrasse', 'Bahnhofstrasse', 'Zürich HB']);
});

test('spotForCode_knownAndUnknown', () => {
  assert.equal(spotForCode('Digit4').street, 'Bahnhofplatz');
  assert.equal(spotForCode('Digit9'), undefined);
});

test('spotForStreet_knownAndUnknown', () => {
  assert.equal(spotForStreet('Bahnhofplatz').name, 'Zürich HB');
  assert.equal(spotForStreet('Nirgendwo'), undefined);
});

test('spotHints_areCompactKeyBarEntries', () => {
  assert.deepEqual(spotHints(), [
    { key: '1', text: 'Limmatquai' }, { key: '2', text: 'Niederdorf' },
    { key: '3', text: 'Bahnhofstrasse' }, { key: '4', text: 'HB' }
  ]);
});
