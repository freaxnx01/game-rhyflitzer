/* #1763: the page's state fingerprint (zuerich-poc-fingerprint.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFingerprint } from '../poc/webgpu-zuerich/js/zuerich-poc-fingerprint.js';

const raw = () => ({
  backend: 'webgl', pose: { x: 10.04, y: 400.126, z: -5.96, th: 1.5707963, speed: -0.04 }, tiles: ['3_2', '1_1', '2_1'],
  buildingsLayers: 3, queued: 0, building: null, facadeMode: 'derived', time: 'golden', wet: false, rain: false, spot: 'Limmatquai',
  camera: 'Verfolgung', fly: false, map: 'mini', mapFull: false, audio: 'off', debug: false, recording: false, recordingsSaved: 0,
  driving: false, driveSnaps: 0, teleporting: false, patrol: { running: false, paused: false, findings: 0, panelHidden: true },
  jumpOpen: false, cleanView: false, spotLabel: '', storageKeys: ['zh-b', 'zh-a'], maxBuildMs: 12.34, maxStepMs: 3.21,
  viewport: { w: 1024, h: 640 }
});

test('buildFingerprint_floatNoiseInThePose_readsTheSame', () => {
  const noisy = raw();
  noisy.pose = { x: 10.0400001, y: 400.1259999, z: -5.9600002, th: 1.5707, speed: 0.0399 };
  assert.deepEqual(buildFingerprint(noisy), buildFingerprint(raw()));
});

test('buildFingerprint_aCarMovedByHalfAMetre_differs', () => {
  const moved = raw();
  moved.pose.x += 0.5;
  assert.notDeepEqual(buildFingerprint(moved), buildFingerprint(raw()));
});

test('buildFingerprint_tileAndStorageKeyOrder_isSorted', () => {
  const shuffled = raw();
  shuffled.tiles = ['2_1', '3_2', '1_1'];
  shuffled.storageKeys = ['zh-a', 'zh-b'];
  const fingerprint = buildFingerprint(shuffled);
  assert.deepEqual(fingerprint.tiles, ['1_1', '2_1', '3_2']);
  assert.deepEqual(fingerprint, buildFingerprint(raw()));
});

test('buildFingerprint_reversingSpeed_isTheSameState', () => {
  const backwards = raw();
  backwards.pose.speed = 0.04;
  assert.deepEqual(buildFingerprint(backwards), buildFingerprint(raw()));
});

test('buildFingerprint_anOpenDialogOrAnExtraTile_differs', () => {
  const open = raw();
  open.jumpOpen = true;
  assert.notDeepEqual(buildFingerprint(open), buildFingerprint(raw()));
  const extra = raw();
  extra.tiles.push('9_9');
  assert.notDeepEqual(buildFingerprint(extra), buildFingerprint(raw()));
});

test('buildFingerprint_unknownRawFields_areNotCarried', () => {
  const extra = { ...raw(), somethingNew: 1 };
  assert.deepEqual(buildFingerprint(extra), buildFingerprint(raw()));
});

// #2769: rain left on by a test is state the next test must not inherit
test('buildFingerprint_rainLeftOn_differs', () => {
  const raining = raw();
  raining.rain = true;
  assert.notDeepEqual(buildFingerprint(raining), buildFingerprint(raw()));
});
