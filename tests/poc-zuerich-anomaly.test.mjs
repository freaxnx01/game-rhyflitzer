// #2419: the pure half of the Zürich anomaly report (key X): the one-second stem, the ?at= repro link and its parser, the
// fact sheet and the service URL. Pure: no three.js, no DOM, so `node --test` can load it. The wiring (the canvas snapshot,
// the POST, the download fallback) lives in zuerich-anomaly-save.js and main.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reportStem, reproLink, poseFromSearch, buildReport, serviceUrl, patrolPoseAndRepro
} from '../poc/webgpu-zuerich/js/zuerich-anomaly.js';

test('reportStem_localDate_isSortableStamp', () => {
  assert.equal(reportStem(new Date(2026, 11, 21, 19, 30, 5)), 'anomalie-zuerich-20261221-193005');
});

test('poseFromSearch_validAt_returnsPoseAndLook', () => {
  assert.deepEqual(poseFromSearch('?at=120.4,-88.1,1.57&time=midday&wet=1'),
    { x: 120.4, z: -88.1, th: 1.57, time: 'midday', wet: true, rain: false });
});

test('poseFromSearch_brokenAt_isNull', () => {
  assert.equal(poseFromSearch('?at=1,2'), null);            // two parts, not three
  assert.equal(poseFromSearch('?at=a,b,c'), null);           // not numbers
  assert.equal(poseFromSearch('?at=1,2,Infinity'), null);    // not finite
  assert.equal(poseFromSearch('?at=1,,3'), null);            // an empty part is NaN, not 0
  assert.equal(poseFromSearch('?time=midday&wet=1'), null);  // no `at` at all
  // an unknown time preset is dropped, the pose kept; wet is only wet=1
  assert.deepEqual(poseFromSearch('?at=120.4,-88.1,1.57&time=nope'),
    { x: 120.4, z: -88.1, th: 1.57, time: null, wet: false, rain: false });
});

test('reproLink_roundTrips', () => {
  const link = reproLink('https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/',
    { x: 120.44, z: -88.11, th: 1.5707 }, { time: 'midday', wet: true, rain: false });
  assert.equal(link, 'https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/?at=120.4,-88.1,1.57&time=midday&wet=1');
  assert.deepEqual(poseFromSearch(link.slice(link.indexOf('?'))),
    { x: 120.4, z: -88.1, th: 1.57, time: 'midday', wet: true, rain: false });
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

test('patrolPoseAndRepro_poseIsTheFinding_reproBeamsToTheView', () => {
  // #2631: the reporter's pose and repro of a patrol finding. The pose describes the finding itself (x, z, the
  // heading Hin would face, LV95/WGS84 of the spot); the repro link beams a reproducer to the viewpoint Hin uses.
  const finding = { kind: 'floating', id: 285612569, x: 42.04, z: -158.26, value: 0.7, text: 'Haus schwebt' };
  const view = { x: 33.5, z: -160.12, th: 1.204 };
  const { pose, repro } = patrolPoseAndRepro(finding, view, {
    origin: { E: 2683375, N: 1247375 },
    base: 'https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/',
    look: { time: 'golden', wet: false }
  });
  assert.deepEqual(pose, {
    x: 42.04, z: -158.26, y: null, heading: 1.204,
    lv95: { E: 2683417.04, N: 1247533.26 },
    wgs84: pose.wgs84
  });
  assert.ok(Number.isFinite(pose.wgs84.lat) && Number.isFinite(pose.wgs84.lon), pose.wgs84);
  assert.equal(repro,
    'https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/?at=33.5,-160.1,1.2&time=golden');
  assert.deepEqual(poseFromSearch(repro.slice(repro.indexOf('?'))),
    { x: 33.5, z: -160.1, th: 1.2, time: 'golden', wet: false, rain: false });
});

test('patrolPoseAndRepro_withoutOriginAndY_nullFields', () => {
  const finding = { kind: 'road', id: 'w123', x: -5, z: 7.25, value: -2, text: 'Strasse vs. Gelände' };
  const view = { x: -8, z: 10, th: -0.5 };
  const { pose, repro } = patrolPoseAndRepro(finding, view, { origin: null, base: 'https://x.example/', look: null });
  assert.equal(pose.x, -5);
  assert.equal(pose.z, 7.25);
  assert.equal(pose.lv95.E, null);
  assert.equal(pose.lv95.N, null);
  assert.equal(pose.wgs84.lat, null);
  assert.equal(pose.wgs84.lon, null);
  assert.equal(pose.y, null);                                 // y comes from the caller (the car), not the view
  assert.equal(repro, 'https://x.example/?at=-8,10,-0.5');     // no look worth naming: no time, no wet
});

test('patrolPoseAndRepro_yFromTheCaller', () => {
  const { pose } = patrolPoseAndRepro({ kind: 'roof', id: 1, x: 1, z: 2 }, { x: 1, z: 2, th: 0 },
    { origin: null, base: 'https://x.example/', y: 402.5 });
  assert.equal(pose.y, 402.5);
});

// #2769: rain travels in the repro link as `rain=1`, which implies wet roads
test('reproLink_rain_carriesRainOnly_andRoundTripsAsWetAndRain', () => {
  const link = reproLink('https://x.example/', { x: 1.24, z: -2.56, th: 0.1234 }, { time: 'midnight', wet: true, rain: true });
  assert.equal(link, 'https://x.example/?at=1.2,-2.6,0.12&time=midnight&rain=1');
  assert.deepEqual(poseFromSearch(link.slice(link.indexOf('?'))),
    { x: 1.2, z: -2.6, th: 0.12, time: 'midnight', wet: true, rain: true });
});

test('poseFromSearch_rain_impliesWet_andOnlyRainEqualsOneCounts', () => {
  assert.deepEqual(poseFromSearch('?at=1,2,3&rain=1'), { x: 1, z: 2, th: 3, time: null, wet: true, rain: true });
  assert.deepEqual(poseFromSearch('?at=1,2,3&rain=yes&wet=1'), { x: 1, z: 2, th: 3, time: null, wet: true, rain: false });
});

test('buildReport_look_carriesRain_intoTheReproLink', () => {
  const report = buildReport({
    date: new Date(2026, 11, 28, 12, 0, 0), origin: null, pose: { x: 1, z: 2, y: 400, th: 0.5 }, camera: null,
    look: { time: 'midday', wet: true, rain: true, facade: 'derived' }, tile: {}, build: {}, base: 'https://x.example/'
  });
  assert.deepEqual(report.look, { time: 'midday', wet: true, rain: true, facade: 'derived' });
  assert.equal(report.repro, 'https://x.example/?at=1,2,0.5&time=midday&rain=1');
});
