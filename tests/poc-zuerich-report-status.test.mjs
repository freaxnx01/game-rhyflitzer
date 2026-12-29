// The Meldedienst block of the Zürich debug window: what the status line says and what Save stores. Pure: no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportStatus, planSave, checkReportService, HEALTH_PATH, CHECK_PATH } from '../poc/webgpu-zuerich/js/zuerich-report-status.js';

test('reportStatus_noUrl_isOff', () => {
  assert.deepEqual(reportStatus({ url: null, token: 'x' }), { state: 'off', text: 'aus' });
  assert.equal(reportStatus({ url: '', token: '' }).text, 'aus');
});

test('reportStatus_urlWithoutToken_saysTokenMissing', () => {
  assert.deepEqual(reportStatus({ url: 'https://a', token: null }), { state: 'no-token', text: 'Token fehlt' });
  assert.equal(reportStatus({ url: 'https://a', token: '' }).text, 'Token fehlt');
});

test('reportStatus_healthFailed_saysUnreachable', () => {
  assert.deepEqual(reportStatus({ url: 'https://a', token: 't', healthOk: false }), { state: 'unreachable', text: 'nicht erreichbar' });
});

test('reportStatus_authAnswers_mapToStates', () => {
  const base = { url: 'https://a', token: 't', healthOk: true };
  assert.deepEqual(reportStatus({ ...base, authStatus: 401 }), { state: 'bad-token', text: 'Token falsch' });
  assert.deepEqual(reportStatus({ ...base, authStatus: 404 }), { state: 'connected', text: 'verbunden' });
  assert.equal(reportStatus({ ...base, authStatus: 200 }).state, 'connected');
  assert.equal(reportStatus({ ...base, authStatus: 500 }).state, 'unreachable');
  assert.equal(reportStatus({ ...base, authStatus: null }).state, 'unreachable');
});

test('planSave_emptyUrl_removesService', () => {
  assert.deepEqual(planSave({ url: '  ', token: 'new' }, () => 'x'), { remove: true, url: null, token: null });
});

test('planSave_rejectedUrl_storesNothing', () => {
  const plan = planSave({ url: 'https://evil.example', token: 't' }, () => null);
  assert.deepEqual(plan, { error: 'Adresse nicht erlaubt', url: null, token: null });
});

test('planSave_acceptedUrl_storesUrlAndNonEmptyToken', () => {
  assert.deepEqual(planSave({ url: ' http://localhost:8788 ', token: 'tok' }, (u) => u), { url: 'http://localhost:8788', token: 'tok' });
  assert.deepEqual(planSave({ url: 'http://localhost:8788', token: '' }, (u) => u), { url: 'http://localhost:8788', token: null });
});

test('checkReportService_sendsBearerOnlyToCheckRoute', async () => {
  const calls = [];
  const fetch = async (url, init = {}) => { calls.push([url, init.headers?.Authorization]); return { status: url.endsWith(HEALTH_PATH) ? 200 : 404 }; };
  const result = await checkReportService({ url: 'https://a', token: 'sekret', fetch });
  assert.deepEqual(result, { state: 'connected', text: 'verbunden' });
  assert.equal(calls[0][0], 'https://a/health');
  assert.equal(calls[0][1], undefined);                       // health has no auth
  assert.equal(calls[1][0], 'https://a' + CHECK_PATH);
  assert.equal(calls[1][1], 'Bearer sekret');
  assert.ok(!calls.some(([u]) => u.includes('sekret')));      // never in a URL
});

test('checkReportService_networkError_isUnreachableAndSkipsAuth', async () => {
  let n = 0;
  const fetch = async () => { n++; throw new Error('down'); };
  assert.equal((await checkReportService({ url: 'https://a', token: 't', fetch })).state, 'unreachable');
  assert.equal(n, 1);
});

test('checkReportService_noTokenOrUrl_makesNoRequest', async () => {
  const fetch = async () => { throw new Error('must not be called'); };
  assert.equal((await checkReportService({ url: null, token: 't', fetch })).state, 'off');
  assert.equal((await checkReportService({ url: 'https://a', token: '', fetch })).state, 'no-token');
});

test('checkReportService_trailingSlashUrl_isJoinedOnce', async () => {
  const urls = [];
  await checkReportService({ url: 'https://a/', token: 't', fetch: async (u) => { urls.push(u); return { status: 200 }; } });
  assert.equal(urls[0], 'https://a/health');
});
