/* #1537: § records the canvas as in the game (record.js); the PoC only names the file. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zuerichRecordFileName } from '../poc/webgpu-zuerich/js/zuerich-record.js';

test('zuerichRecordFileName_localClock_namesTheCity', () => {
  assert.equal(zuerichRecordFileName(new Date(2026, 11, 8, 9, 5, 7), 'webm'), 'rhyflitzer-zuerich-20261208-090507.webm');
});

test('zuerichRecordFileName_mp4_keepsTheExtension', () => {
  assert.match(zuerichRecordFileName(new Date(2026, 0, 2, 3, 4, 5), 'mp4'), /^rhyflitzer-zuerich-\d{8}-\d{6}\.mp4$/);
});
