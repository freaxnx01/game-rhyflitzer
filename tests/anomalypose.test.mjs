// #2633: the shared, pure pose and link helpers of the anomaly report -- the service URL allowlist (moved from the
// Zürich PoC), the manual report id, the ?at= repro link and its parser, and the reporter's pose. Pure: no DOM, no
// three.js, so node --test can import it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SERVICE, serviceUrl, serviceState, manualId, atFromSearch, atLink, reportPose
} from '../anomalypose.js';

test('serviceUrl_foreignHost_isIgnored', () => {
  assert.equal(serviceUrl('?reportservice=https://evil.example', null, null), null);
  assert.equal(serviceUrl('?reportservice=https://anomaly.home.freaxnx01.ch', null, null), 'https://anomaly.home.freaxnx01.ch');
  assert.equal(serviceUrl('', 'http://localhost:8080', null), 'http://localhost:8080');
  assert.equal(serviceUrl('', null, null), null);
});

test('manualId_localTime', () => {
  assert.equal(manualId('hochrhein', new Date(2027, 0, 13, 9, 5, 7)), 'anomalie-hochrhein-20270113-090507');
});

test('at_roundTrip_andGarbage', () => {
  assert.equal(atLink('https://h/', { x: 1722.24, z: -442.06, th: 2.356 }), 'https://h/?at=1722.2,-442.1,2.36&debug=1');
  assert.deepEqual(atFromSearch('?at=1722.2,-442.1,2.36&debug=1'), { x: 1722.2, z: -442.1, th: 2.36 });
  for (const bad of ['', '?at=', '?at=1,2', '?at=1,,3', '?at=a,b,c', '?at=1,2,Infinity']) assert.equal(atFromSearch(bad), null, bad);
});

test('reportPose_withoutOrigin_hasNullLv95', () => {
  const p = reportPose({ x: 1, z: 2 }, { origin: null, y: 3, th: 0.5 });
  assert.deepEqual([p.x, p.z, p.y, p.heading, p.lv95.E], [1, 2, 3, 0.5, null]);
});

test('reportPose_withOrigin_fillsLv95AndWgs84', () => {
  const p = reportPose({ x: 1, z: -2 }, { origin: { E: 2683375, N: 1247375 }, y: 402.5, th: 0 });
  assert.deepEqual(p.lv95, { E: 2683376, N: 1247377 });
  assert.ok(Number.isFinite(p.wgs84.lat) && Number.isFinite(p.wgs84.lon), p.wgs84);
});

test('serviceState_decidesTheDebugPanelStatus', () => {
  const on = { url: 'http://localhost:1', token: 't' };
  assert.equal(serviceState({ url: '', token: 'x' }), 'off');
  assert.equal(serviceState({ url: null, token: null }), 'off');
  assert.equal(serviceState({ url: on.url, token: '' }), 'noToken');
  assert.equal(serviceState({ url: on.url, token: null }), 'noToken');
  assert.equal(serviceState({ ...on, healthOk: false }), 'unreachable');
  assert.equal(serviceState({ ...on, healthOk: true, authStatus: 401 }), 'badToken');
  assert.equal(serviceState({ ...on, healthOk: true, authStatus: 404 }), 'connected');
  assert.equal(serviceState({ ...on, healthOk: true, authStatus: 200 }), 'connected');
  assert.equal(serviceState({ ...on, healthOk: true, authStatus: 0 }), 'unreachable');
  assert.equal(serviceState({ ...on, healthOk: true, authStatus: 500 }), 'unreachable');
});

test('DEFAULT_SERVICE_isTheReceiversHost', () => {
  assert.equal(DEFAULT_SERVICE, 'https://anomaly.home.freaxnx01.ch');
});
