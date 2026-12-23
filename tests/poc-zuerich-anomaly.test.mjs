// #2419: the pure half of the Zürich anomaly report (key X): the one-second stem, the ?at= repro link and its parser, the
// fact sheet and the service URL. Pure: no three.js, no DOM, so `node --test` can load it. The wiring (the canvas snapshot,
// the POST, the download fallback) lives in zuerich-anomaly-save.js and main.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportStem, reproLink, poseFromSearch, buildReport, serviceUrl } from '../poc/webgpu-zuerich/js/zuerich-anomaly.js';

test('reportStem_localDate_isSortableStamp', () => {
  assert.equal(reportStem(new Date(2026, 11, 21, 19, 30, 5)), 'anomalie-zuerich-20261221-193005');
});

test('poseFromSearch_validAt_returnsPoseAndLook', () => {
  assert.deepEqual(poseFromSearch('?at=120.4,-88.1,1.57&time=midday&wet=1'),
    { x: 120.4, z: -88.1, th: 1.57, time: 'midday', wet: true });
});

test('poseFromSearch_brokenAt_isNull', () => {
  assert.equal(poseFromSearch('?at=1,2'), null);            // two parts, not three
  assert.equal(poseFromSearch('?at=a,b,c'), null);           // not numbers
  assert.equal(poseFromSearch('?at=1,2,Infinity'), null);    // not finite
  assert.equal(poseFromSearch('?at=1,,3'), null);            // an empty part is NaN, not 0
  assert.equal(poseFromSearch('?time=midday&wet=1'), null);  // no `at` at all
  // an unknown time preset is dropped, the pose kept; wet is only wet=1
  assert.deepEqual(poseFromSearch('?at=120.4,-88.1,1.57&time=nope'),
    { x: 120.4, z: -88.1, th: 1.57, time: null, wet: false });
});

test('reproLink_roundTrips', () => {
  const link = reproLink('https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/',
    { x: 120.44, z: -88.11, th: 1.5707 }, { time: 'midday', wet: true });
  assert.equal(link, 'https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/?at=120.4,-88.1,1.57&time=midday&wet=1');
  assert.deepEqual(poseFromSearch(link.slice(link.indexOf('?'))),
    { x: 120.4, z: -88.1, th: 1.57, time: 'midday', wet: true });
  // dry and without a time worth naming: no wet flag, the time preset still there
  assert.equal(reproLink('https://x.example/', { x: 1.24, z: -2.56, th: 0.1234 }, { time: 'golden', wet: false }),
    'https://x.example/?at=1.2,-2.6,0.12&time=golden');
});

test('buildReport_fillsFacts', () => {
  const report = buildReport({
    date: new Date(2026, 11, 21, 19, 30, 5),
    origin: { E: 2683375, N: 1247375 },
    pose: { x: 10, z: -5, y: 400, th: 0 },
    camera: { label: 'Verfolgung', position: [0, 0, 0], direction: [0, 0, -1] },
    look: { time: 'golden', wet: false, facade: 'derived' },
    tile: { id: '0690504ff306', pipelineVersion: '1', built: '2026-12-07T10:18:24+00:00' },
    build: { gameVersion: '0.2.0', poc: 'webgpu-zuerich', backend: 'webgpu', userAgent: 'node-test' },
    base: 'https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/'
  });
  assert.equal(report.kind, 'zuerich-anomaly');
  assert.equal(report.schema, 1);
  assert.ok(report.savedAt.startsWith('2026-12-21T19:30:05'), report.savedAt);   // local time with the offset
  assert.equal(report.position.x, 10);
  assert.equal(report.position.z, -5);
  assert.equal(report.position.y, 400);
  assert.equal(report.position.E, 2683385);
  assert.equal(report.position.N, 1247380);
  assert.ok(Number.isFinite(report.position.lat) && Number.isFinite(report.position.lon));
  assert.equal(report.heading.th, 0);
  assert.equal(report.heading.bearingDeg, 90);
  assert.deepEqual(report.camera, { label: 'Verfolgung', position: [0, 0, 0], direction: [0, 0, -1] });
  assert.deepEqual(report.look, { time: 'golden', wet: false, facade: 'derived' });
  assert.deepEqual(report.tile, { id: '0690504ff306', pipelineVersion: '1', built: '2026-12-07T10:18:24+00:00' });
  assert.deepEqual(report.build, { gameVersion: '0.2.0', poc: 'webgpu-zuerich', backend: 'webgpu', userAgent: 'node-test' });
  assert.ok(report.repro.includes('at=10,-5,0'), report.repro);
});

test('buildReport_withoutOrigin_nullCoordinates', () => {
  const report = buildReport({
    date: new Date(2026, 11, 21, 19, 30, 5), origin: null,
    pose: { x: 10, z: -5, y: 400, th: 0 },
    camera: null, look: { time: 'golden', wet: false, facade: 'derived' },
    tile: null, build: null, base: 'https://x.example/'
  });
  assert.equal(report.position.E, null);
  assert.equal(report.position.N, null);
  assert.equal(report.position.lat, null);
  assert.equal(report.position.lon, null);
});

test('serviceUrl_queryStoredDefault', () => {
  const fallback = 'https://anomaly.home.freaxnx01.ch';
  // the query wins over the stored value, the stored value over the default -- but only on the receiver's host
  assert.equal(serviceUrl('?reportservice=https%3A%2F%2Fanomaly.home.freaxnx01.ch%3A8443', fallback),
    'https://anomaly.home.freaxnx01.ch:8443');
  assert.equal(serviceUrl('', fallback), fallback);
  assert.equal(serviceUrl('', null), fallback);
  assert.equal(serviceUrl('', null, 'https://f.example'), 'https://f.example');   // the fallback is code, not input
  // another host -- query or stored -- is ignored: a crafted link must not collect the report or the stored bearer token
  assert.equal(serviceUrl('?reportservice=https%3A%2F%2Fevil.example', fallback), fallback);
  assert.equal(serviceUrl('?reportservice=https%3A%2F%2Fevil.example', null), fallback);
  assert.equal(serviceUrl('', 'https://evil.example'), fallback);
  assert.equal(serviceUrl('?reportservice=https%3A%2F%2Fanomaly.home.freaxnx01.ch.evil.example', null), fallback);   // a suffix, not the host
  assert.equal(serviceUrl('?reportservice=https%3A%2F%2Fanomaly.home.freaxnx01.ch%40evil.example', null), fallback);   // userinfo, not the host
  // javascript:, plain http off localhost and garbage are ignored -- the stored value answers instead
  assert.equal(serviceUrl('?reportservice=javascript:alert(1)', null), fallback);
  assert.equal(serviceUrl('?reportservice=http://evil.example', null), fallback);
  assert.equal(serviceUrl('?reportservice=http://anomaly.home.freaxnx01.ch', null), fallback);   // http only on localhost
  assert.equal(serviceUrl('?reportservice=%3F%3Fgarbage', null), fallback);
  assert.equal(serviceUrl('?reportservice=javascript:alert(1)', fallback), fallback);
  // http on localhost is fine (a dev receiver on this machine)
  assert.equal(serviceUrl('?reportservice=http://localhost:8788', null), 'http://localhost:8788');
  assert.equal(serviceUrl('', 'http://127.0.0.1:8788'), 'http://127.0.0.1:8788');
});
