// #2631: the shared, game-agnostic anomaly reporter (anomalyreporter.js, repo root). Pure apart from the injected
// fetch and storage, so `node --test` covers it without a browser: the envelope from a finding, the PNG only for a
// fingerprint the page has not sent before, the once-per-run dedup, the 40-new throttle and the never-throw failures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReporter, reportQueue, reportShots } from '../anomalyreporter.js';

const SERVICE = 'https://anomaly.home.freaxnx01.ch';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

/** A fetch that records every call and answers a fixed status; `throws` makes it reject, `status` answers. */
function recordingFetch(status = 201, throws = false) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (throws) throw new Error('network is down');
    calls.push({ url, init });
    return { status };
  };
  return { calls, fetchImpl };
}

const finding = { kind: 'floating', id: 42, x: 10, z: -5, value: 0.7, text: 'Haus schwebt' };
const pose = { x: 10, z: -5, y: 402, heading: 0.5, lv95: { E: 2683385, N: 1247380 }, wgs84: { lat: 47.37, lon: 8.54 } };
const options = () => ({ pose, repro: '?at=10,-5,0.5', snapshot: async () => 'PNG64' });

function makeReporter(storage, fetchImpl, over = {}) {
  return createReporter({
    game: 'zuerich', service: SERVICE, token: null, version: '0.2.0', run: 'run-1',
    fetch: fetchImpl, storage, ...over
  });
}

test('report_envelope_shape_from_a_finding', async () => {
  const { calls, fetchImpl } = recordingFetch(201);
  const reporter = makeReporter(memoryStorage(), fetchImpl);
  const result = await reporter.report(finding, options());
  assert.equal(result, 'sent');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${SERVICE}/report`);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.headers.Authorization, undefined);   // no bearer without a token
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(body).sort(),
    ['game', 'id', 'kind', 'png', 'pose', 'repro', 'run', 'source', 'text', 'value', 'version']);
  assert.equal(body.game, 'zuerich');
  assert.equal(body.kind, 'floating');
  assert.equal(body.id, 42);
  assert.equal(body.value, 0.7);
  assert.equal(body.text, 'Haus schwebt');
  assert.deepEqual(body.pose, pose);
  assert.equal(body.repro, '?at=10,-5,0.5');
  assert.equal(body.version, '0.2.0');
  assert.equal(body.run, 'run-1');
  assert.equal(body.source, 'patrol');
  assert.equal(body.png, 'PNG64');                                 // a new fingerprint carries the snapshot
});

test('report_bearer_header_only_with_a_token', async () => {
  const { calls, fetchImpl } = recordingFetch(201);
  const reporter = createReporter({
    game: 'zuerich', service: SERVICE, token: 'secret', version: '0.2.0', run: 'run-1',
    fetch: fetchImpl, storage: memoryStorage()
  });
  await reporter.report(finding, options());
  assert.equal(calls[0].init.headers.Authorization, 'Bearer secret');
});

test('report_png_only_for_an_unknown_fingerprint_once_per_run', async () => {
  const { calls, fetchImpl } = recordingFetch(201);
  let snapshots = 0;
  const snapshot = async () => { snapshots++; return 'PNG64'; };
  const reporter = makeReporter(memoryStorage(), fetchImpl);
  await reporter.report(finding, { pose, repro: '?at=1,2,0', snapshot });
  await reporter.report(finding, { pose, repro: '?at=1,2,0', snapshot });   // twice in one run: not sent again
  assert.equal(snapshots, 1);
  assert.equal(calls.length, 1);
  const second = await reporter.report({ ...finding, id: 43 }, { pose, repro: '?at=1,2,0', snapshot });
  assert.equal(second, 'sent');
  assert.equal(snapshots, 2);                                       // one snapshot per new fingerprint
  assert.equal(JSON.parse(calls[1].init.body).png, 'PNG64');
});

test('report_marks_the_fingerprint_known_in_storage', async () => {
  const storage = memoryStorage();
  const first = makeReporter(storage, recordingFetch(201).fetchImpl);
  await first.report(finding, options());
  const known = JSON.parse(storage.getItem('anomaly-known-zuerich'));
  assert.deepEqual(known, ['zuerich:floating:42']);
  // a later run knows the fingerprint: sent again (the service bumps `seen`), but never with a PNG
  const { calls, fetchImpl } = recordingFetch(200);
  let snapshots = 0;
  const again = makeReporter(storage, fetchImpl);
  const result = await again.report(finding, { pose, repro: '?at=1,2,0', snapshot: async () => { snapshots++; return 'PNG64'; } });
  assert.equal(result, 'sent');
  assert.equal(snapshots, 0);
  assert.equal(calls.length, 1);
  assert.equal('png' in JSON.parse(calls[0].init.body), false);
});

test('report_skips_the_41st_new_fingerprint_and_counts_it', async () => {
  const { calls, fetchImpl } = recordingFetch(201);
  const reporter = makeReporter(memoryStorage(), fetchImpl);
  for (let id = 1; id <= 40; id++) {
    assert.equal(await reporter.report({ ...finding, id }, options()), 'sent');
  }
  assert.equal(calls.length, 40);
  assert.equal(reporter.skipped, 0);
  const beyond = await reporter.report({ ...finding, id: 41 }, options());
  assert.equal(beyond, 'skipped');
  assert.equal(reporter.skipped, 1);
  assert.equal(calls.length, 40);                                   // no envelope went out for it
  // a fingerprint known from an earlier run does not count against the new ones
  const seeded = memoryStorage();
  seeded.setItem('anomaly-known-zuerich', JSON.stringify(['zuerich:floating:100']));
  const later = makeReporter(seeded, recordingFetch(200).fetchImpl, { maxNew: 1 });
  assert.equal(await later.report({ ...finding, id: 100 }, options()), 'sent');   // known: no png, not counted
  assert.equal(await later.report({ ...finding, id: 101 }, options()), 'sent');   // the one new one
  assert.equal(await later.report({ ...finding, id: 102 }, options()), 'skipped');
  assert.equal(later.skipped, 1);
});

test('report_skipped_fingerprint_is_not_marked_known', async () => {
  const storage = memoryStorage();
  const reporter = createReporter({
    game: 'zuerich', service: SERVICE, version: '0.2.0', run: 'r', fetch: recordingFetch(201).fetchImpl,
    storage, maxNew: 1
  });
  await reporter.report(finding, options());
  await reporter.report({ ...finding, id: 43 }, options());
  assert.equal(reporter.skipped, 1);
  assert.deepEqual(JSON.parse(storage.getItem('anomaly-known-zuerich')), ['zuerich:floating:42']);
});

test('report_failures_never_throw_and_leave_nothing_known', async () => {
  for (const [name, fetchImpl] of [
    ['rejected', recordingFetch(201, true).fetchImpl],
    ['5xx', recordingFetch(500).fetchImpl],
    ['401', recordingFetch(401).fetchImpl]
  ]) {
    const storage = memoryStorage();
    const reporter = makeReporter(storage, fetchImpl);
    let result = null;
    await assert.doesNotReject(async () => { result = await reporter.report(finding, options()); });
    assert.equal(result, 'failed', name);
    assert.equal(storage.getItem('anomaly-known-zuerich'), null, name);   // nothing marked known
    // a fresh reporter with the same (empty) storage sends it: the failure left no trace
    const { calls, fetchImpl: okFetch } = recordingFetch(201);
    const retry = makeReporter(storage, okFetch);
    assert.equal(await retry.report(finding, options()), 'sent');
    assert.equal(calls.length, 1);
  }
});

test('report_survives_a_blocked_storage', async () => {
  const { fetchImpl, calls } = recordingFetch(201);
  const blocked = {
    getItem: () => { throw new Error('private mode'); },
    setItem: () => { throw new Error('private mode'); }
  };
  const reporter = makeReporter(blocked, fetchImpl);
  assert.equal(await reporter.report(finding, options()), 'sent');
  assert.equal(await reporter.report(finding, options()), 'known');   // the run's own dedup still holds
  assert.equal(calls.length, 1);
});

test('report_without_a_snapshot_sends_no_png', async () => {
  const { calls, fetchImpl } = recordingFetch(201);
  const reporter = makeReporter(memoryStorage(), fetchImpl);
  await reporter.report(finding, { pose, repro: '?at=1,2,0' });
  assert.equal('png' in JSON.parse(calls[0].init.body), false);
});
test('report_concurrent_calls_never_exceed_maxNew_new_sends', async () => {
  const { calls, fetchImpl } = recordingFetch(201);
  const reporter = makeReporter(memoryStorage(), fetchImpl, { maxNew: 5 });
  // like the patrol's Promise.all: every call passes the throttle before the first snapshot/fetch resolves
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, index) => reporter.report({ ...finding, id: index }, options()))
  );
  assert.equal(calls.length, 5);
  assert.equal(results.filter((result) => result === 'sent').length, 5);
  assert.equal(results.filter((result) => result === 'skipped').length, 15);
  assert.equal(reporter.skipped, 15);
});

test('report_failed_send_releases_its_slot_for_a_later_finding', async () => {
  const { calls, fetchImpl } = recordingFetch(500);
  const reporter = makeReporter(memoryStorage(), fetchImpl, { maxNew: 1 });
  assert.equal(await reporter.report({ ...finding, id: 1 }, options()), 'failed');
  assert.equal(await reporter.report({ ...finding, id: 2 }, options()), 'failed');   // not 'skipped': the slot was freed
  assert.equal(calls.length, 2);
});

test('reportQueue_knownFindingFirstThenNew_snapshotIsTakenBeforeTheFirstAwait', async () => {
  const storage = memoryStorage();
  storage.setItem('anomaly-known-g', JSON.stringify(['g:stuck:a']));
  let frame = 'frame-of-detection';
  const bodies = [];
  const slowFetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    await new Promise((resolve) => setTimeout(resolve, 20));   // the network: the game advances meanwhile
    frame = 'later-frame';
    return { status: 200 };
  };
  const reporter = createReporter({ game: 'g', service: SERVICE, fetch: slowFetch, storage });
  const entries = [
    { finding: { kind: 'stuck', id: 'a', value: 0, text: 't' }, opts: {} },
    { finding: { kind: 'sunk', id: 'b', value: 1, text: 't' }, opts: {} },
  ];
  await reportQueue(reporter, entries, async () => frame);
  assert.equal(bodies[0].png, undefined);
  assert.equal(bodies[1].png, 'frame-of-detection');
});

test('reportShots_everyEntryGetsItsOwnSnapshotTakenBeforeTheFirstAwait', async () => {
  let frame = 'detection';
  const bodies = [];
  const slowFetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    await new Promise((resolve) => setTimeout(resolve, 10));
    frame = 'later';
    return { status: 200 };
  };
  const reporter = createReporter({ game: 'g', service: SERVICE, fetch: slowFetch, storage: memoryStorage() });
  const entries = [
    { finding: { kind: 'house', id: 'a', value: 1, text: 't' }, opts: {} },
    { finding: { kind: 'roadGap', id: 'b', value: 1, text: 't' }, opts: {} },
  ];
  await reportShots(reporter, entries, async (entry) => `${frame}-${entry.finding.id}`);
  assert.deepEqual(bodies.map((body) => body.png), ['detection-a', 'detection-b']);
});
