// #538: what the game tells Umami. Pure; node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTracker, pageUrl, pageviewProps, createChangeReporter, roundSeconds, regionId, vehicleSource, vehicleData,
  activityOf, activityData, modeData, modeEndData, jumpData, MAX_TEXT, campaignSource, hideoutData, createOnceReporter, regionData, MAX_WORLD_NAMES,
  createPlayClock, PLAY_MS, IDLE_MS, MAX_PLAY_MINUTES,
} from '../analytics.js';
import { entryKind } from '../jumptargets.js';
import { STRINGS } from '../strings.js';

const MODES = ['trial', 'blitz', 'hunt'];
const fakeUmami = () => { const calls = [], ids = []; return { calls, ids, track: (...a) => calls.push(a), identify: (...a) => ids.push(a) }; };

test('tracker: sends straight to umami when it is there', () => {
  const u = fakeUmami(), t = createTracker({ getUmami: () => u });
  t.track('x', { a: 1 });
  assert.deepEqual(u.calls, [['x', { a: 1 }]]);
});

test('tracker: events before umami exists wait, settle() flushes them in order', () => {
  let u; const t = createTracker({ getUmami: () => u });
  t.track('a'); t.track('b', { n: 2 });
  u = fakeUmami(); t.settle();
  assert.deepEqual(u.calls, [['a'], ['b', { n: 2 }]]);
});

test('tracker: settle() without umami drops the queue and later calls are a silent no-op', () => {
  const t = createTracker({ getUmami: () => undefined });
  t.track('a'); t.settle(); t.track('b');
  assert.doesNotThrow(() => t.settle());
});

test('tracker: umami arriving before settle() is flushed before the next event', () => {
  let u; const t = createTracker({ getUmami: () => u });
  t.track('a'); u = fakeUmami(); t.track('b');
  assert.deepEqual(u.calls.map((c) => c[0]), ['a', 'b']);
});

test('tracker: the queue is capped', () => {
  let u; const t = createTracker({ getUmami: () => u, maxQueue: 3 });
  for (let i = 0; i < 10; i++) t.track(`e${i}`);
  u = fakeUmami(); t.settle();
  assert.equal(u.calls.length, 3);
});

test('tracker: a throwing umami and a getter that throws never escape', () => {
  const boom = { track: () => { throw new Error('blocked'); } };
  assert.doesNotThrow(() => createTracker({ getUmami: () => boom }).track('x'));
  assert.doesNotThrow(() => createTracker({ getUmami: () => { throw new Error('x'); } }).track('x'));
  assert.doesNotThrow(() => createTracker({ getUmami: () => ({}) }).track('x'));   // no .track function
});

test('pageUrl: the path plus utm tags only, never the world id, vehicle or dev flag', () => {
  assert.equal(pageUrl({ pathname: '/', search: '?world=abc123&vehicle=mini&dev=1' }), '/');
  assert.equal(pageUrl({ pathname: '/', search: '?utm_source=nfz&utm_medium=print&utm_campaign=okt&world=abc' }), '/?utm_source=nfz&utm_medium=print&utm_campaign=okt');
  assert.equal(pageUrl({ pathname: '/editor/', search: '' }), '/editor/');
  assert.ok(pageUrl({ pathname: '/', search: `?utm_source=${'x'.repeat(200)}` }).length <= '/?utm_source='.length + MAX_TEXT);
});

test('pageviewProps keeps umami props and replaces the url', () => {
  globalThis.location = { pathname: '/', search: '?world=secret' };
  try { assert.deepEqual(pageviewProps({ website: 'w', url: '/?world=secret', referrer: 'r' }), { website: 'w', url: '/', referrer: 'r' }); }
  finally { delete globalThis.location; }
});

test('pageviewProps: a referrer kept by the legacy redirect (#663) replaces the stub page once', () => {
  const store = new Map([['legacy-referrer', 'https://www.reddit.com/']]);
  globalThis.location = { pathname: '/', search: '' };
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k) };
  try {
    assert.equal(pageviewProps({ url: '/', referrer: 'https://x.example/prototype/' }).referrer, 'https://www.reddit.com/');
    assert.equal(pageviewProps({ url: '/', referrer: 'r' }).referrer, 'r');
  } finally { delete globalThis.location; delete globalThis.sessionStorage; }
});

test('roundSeconds: steps of 5, bad input is 0', () => {
  assert.equal(roundSeconds(62.4), 60); assert.equal(roundSeconds(63), 65); assert.equal(roundSeconds(-1), 0);
  assert.equal(roundSeconds(NaN), 0); assert.equal(roundSeconds(undefined), 0);
});

test('regionId: a generated world is just "world", never its id', () => {
  assert.equal(regionId({ id: 'hochrhein' }), 'hochrhein');
  assert.equal(regionId({ id: 'world:abc123', worldId: 'abc123', generated: true }), 'world');
  assert.equal(regionId(undefined), 'unknown');
});

// #1100: a generated world names its Gemeinden (the pipeline's public names, never typed), still never its id
test('regionData: a built-in region sends its id and no world', () => {
  assert.deepEqual(regionData({ id: 'hochrhein', gemeinden: ['Sisseln', 'Stein'] }), { region: 'hochrhein' });
  assert.deepEqual(regionData(undefined), { region: 'unknown' });
});

test('regionData: a generated world sends its Gemeinde names, never its id', () => {
  const world = { id: 'world:abc123', worldId: 'abc123', generated: true, name: 'Dornach', gemeinden: ['Dornach', 'Aesch (BL)'] };
  assert.deepEqual(regionData(world), { region: 'world', world: 'Dornach, Aesch (BL)' });
  assert.ok(!JSON.stringify(regionData(world)).includes('abc123'));
});

test('regionData: the world names are capped in count and length; no Gemeinden falls back to the name', () => {
  const many = Array.from({ length: 9 }, (_, i) => `Gemeinde${i}`);
  assert.equal(regionData({ generated: true, gemeinden: many }).world.split(', ').length, MAX_WORLD_NAMES);
  const long = regionData({ generated: true, gemeinden: ['x'.repeat(50), 'y'.repeat(50)] }).world;
  assert.ok(long.length <= MAX_TEXT);
  assert.deepEqual(regionData({ generated: true, name: 'Baden · Waldshut', gemeinden: [] }), { region: 'world', world: 'Baden · Waldshut' });
  assert.deepEqual(regionData({ generated: true, gemeinden: [' ', 3] }), { region: 'world', world: 'unknown' });
});

test('vehicleSource: query beats stored beats default; an unknown ?vehicle= is ignored', () => {
  const ids = ['compact', 'mini'];
  assert.equal(vehicleSource('?vehicle=mini', '{"id":"compact"}', ids), 'query');
  assert.equal(vehicleSource('?vehicle=nope', '{"id":"compact"}', ids), 'stored');
  assert.equal(vehicleSource('', null, ids), 'default');
});

test('vehicleData / jumpData: cut to MAX_TEXT, empty means none / unknown', () => {
  assert.deepEqual(vehicleData('mini', 'compact'), { vehicle: 'mini', previous: 'compact' });
  assert.equal(vehicleData('mini', null).previous, 'none');
  assert.equal(jumpData('x'.repeat(200)).target.length, MAX_TEXT);
  assert.deepEqual(jumpData(''), { target: 'unknown' });
});

test('jumpData: an address jump reports only the constant (#1313, #1094)', () => {
  assert.deepEqual(jumpData('Bahnhofstrasse 12', 'address'), { target: 'address' });
  assert.deepEqual(jumpData('Kirche'), { target: 'Kirche' });
});

test('jumpData with entryKind: an address-shaped landmark reports only the constant', () => {
  assert.deepEqual(jumpData('Bodenackerstrasse 6', entryKind({ n: 'Bodenackerstrasse 6' })), { target: 'address' });
  assert.deepEqual(jumpData('Bahnhof Mumpf', entryKind({ n: 'Bahnhof Mumpf' })), { target: 'Bahnhof Mumpf' });
});

test('activityOf: train beats hideout beats building beats foot beats heli, else car', () => {
  const base = { train: false, level: 'surface', indoors: false, house: '6c', foot: false, fly: false };
  assert.equal(activityOf(base), 'car');
  assert.equal(activityOf({ ...base, fly: true }), 'heli');
  assert.equal(activityOf({ ...base, foot: true, fly: true }), 'foot');
  assert.equal(activityOf({ ...base, foot: true, indoors: true }), 'building:6c');
  assert.equal(activityOf({ ...base, foot: true, indoors: true, level: 'ring1' }), 'hideout');
  assert.equal(activityOf({ ...base, train: true, level: 'ring1' }), 'train');
});

test('activityData: kind, from and the place of a building', () => {
  assert.deepEqual(activityData('foot', 'car'), { activity: 'foot', from: 'car' });
  assert.deepEqual(activityData('building:6c', 'foot'), { activity: 'building', from: 'foot', place: '6c' });
  assert.deepEqual(activityData('car', 'building:6c'), { activity: 'car', from: 'building' });
});

test('modeData is generic over the MODES list: a new mode counts, a stranger is "unknown"', () => {
  assert.deepEqual(modeData('blitz', MODES, null), { mode: 'blitz', previous: 'none' });
  assert.deepEqual(modeData('trial', MODES, 'hunt'), { mode: 'trial', previous: 'hunt' });
  assert.equal(modeData('cruising', MODES, null).mode, 'unknown');
  assert.equal(modeData('cruising', [...MODES, 'cruising'], 'trial').mode, 'cruising');
  assert.equal(modeData('trial', MODES, 'whatever').previous, 'none');
});

test('modeEndData: rounded seconds, known outcomes only', () => {
  assert.deepEqual(modeEndData({ mode: 'trial', outcome: 'finished', seconds: 123.4 }, MODES), { mode: 'trial', outcome: 'finished', seconds: 125 });
  assert.equal(modeEndData({ mode: 'trial', outcome: 'quit', seconds: 1 }, MODES).outcome, 'unknown');
  assert.equal(modeEndData({ mode: 'x', outcome: 'timeup', seconds: 1 }, MODES).mode, 'unknown');
});

const reporter = (opts = {}) => { const sent = []; const r = createChangeReporter({ send: (n, d) => sent.push([n, d]), name: 'vehicle', initial: 'compact', shape: vehicleData, ...opts }); return { r, sent }; };

test('change reporter: a value that holds for the settle time is sent once', () => {
  const { r, sent } = reporter();
  r.update('mini', 0); r.update('mini', 1000); assert.equal(sent.length, 0);
  r.update('mini', 2000); r.update('mini', 3000);
  assert.deepEqual(sent, [['vehicle', { vehicle: 'mini', previous: 'compact' }]]);
});

test('change reporter: browsing through values sends only the one that held', () => {
  const { r, sent } = reporter();
  r.update('mini', 0); r.update('delorean', 500); r.update('bus', 1000); r.update('bus', 3100);
  assert.deepEqual(sent.map((s) => s[1].vehicle), ['bus']);
});

test('change reporter: flicker back to the last sent value sends nothing', () => {
  const { r, sent } = reporter();
  r.update('mini', 0); r.update('compact', 500); r.update('compact', 5000);
  assert.equal(sent.length, 0);
});

test('change reporter: flush() sends the pending value at once, once', () => {
  const { r, sent } = reporter();
  r.update('mini', 0); r.flush(); r.flush();
  assert.equal(sent.length, 1);
});

test('change reporter: at most max events per page view', () => {
  const { r, sent } = reporter({ max: 2 });
  for (let i = 0; i < 6; i++) { r.update(i % 2 ? 'a' : 'b', i * 10000); r.update(i % 2 ? 'a' : 'b', i * 10000 + 2500); }
  assert.equal(sent.length, 2);
});

test('tracker: identify waits for umami like track and keeps the order with it', () => {
  let u; const t = createTracker({ getUmami: () => u });
  t.track('a'); t.identify({ source: 'nfz' }); t.track('b');
  u = fakeUmami(); t.settle();
  assert.deepEqual(u.calls.map((c) => c[0]), ['a', 'b']);
  assert.deepEqual(u.ids, [[{ source: 'nfz' }]]);
});

test('tracker: identify on an umami without identify (old g.js) is a silent no-op', () => {
  const calls = [], t = createTracker({ getUmami: () => ({ track: (...a) => calls.push(a) }) });
  assert.doesNotThrow(() => t.identify({ source: 'nfz' }));
  t.track('x');
  assert.deepEqual(calls, [['x']]);
});

test('campaignSource: utm_source only, trimmed and capped, empty without one', () => {
  assert.equal(campaignSource('?utm_source=nfz&utm_medium=artikel'), 'nfz');
  assert.equal(campaignSource('?world=abc&utm_source=%20nfz%20'), 'nfz');
  assert.equal(campaignSource('?world=abc'), '');
  assert.equal(campaignSource(''), '');
  assert.equal(campaignSource(undefined), '');
  assert.equal(campaignSource(`?utm_source=${'x'.repeat(100)}`).length, MAX_TEXT);
});

test('vehicleSource: ?vehicle=compact is not a query once compact is not selectable (#830)', () => {
  assert.equal(vehicleSource('?vehicle=compact', null, ['hatchback', 'mini']), 'default');
  assert.equal(vehicleSource('?vehicle=compact', '{"id":"compact"}', ['hatchback', 'mini']), 'stored');
});

// #1171: Hübel ring and room visits
const RINGS = [
  { id: 'ring', rooms: [{ id: 'eiffel', name: 'La Tour Eiffel' }, { id: 'room2', name: null }] },
  { id: 'ring2', rooms: [{ id: 'r2room3', name: null }] },
];

test('hideoutData: surface and unknown levels are nothing, rings and rooms carry their ring number', () => {
  assert.equal(hideoutData('surface', RINGS), null);
  assert.equal(hideoutData('nowhere', RINGS), null);
  assert.deepEqual(hideoutData('ring', RINGS), { ring: 1 });
  assert.deepEqual(hideoutData('ring2', RINGS), { ring: 2 });
  assert.deepEqual(hideoutData('eiffel', RINGS), { ring: 1, room: 'La Tour Eiffel' });
  assert.deepEqual(hideoutData('r2room3', RINGS), { ring: 2, room: 'r2room3' });
});

test('once reporter: ring, room, ring, same room sends each ring and room once, in order', () => {
  const sent = [], once = createOnceReporter({ send: (...a) => sent.push(a) });
  for (const id of ['surface', 'ring', 'eiffel', 'ring', 'eiffel', 'ring2', 'r2room3', 'r2room3']) once.see(id, RINGS);
  assert.deepEqual(sent, [
    ['hideout-ring', { ring: 1 }], ['hideout-room', { ring: 1, room: 'La Tour Eiffel' }],
    ['hideout-ring', { ring: 2 }], ['hideout-room', { ring: 2, room: 'r2room3' }],
  ]);
});

test('once reporter: a room seen before its ring was sampled counts the ring first', () => {
  const sent = [], once = createOnceReporter({ send: (...a) => sent.push(a) });
  once.see('eiffel', RINGS);
  assert.deepEqual(sent, [['hideout-ring', { ring: 1 }], ['hideout-room', { ring: 1, room: 'La Tour Eiffel' }]]);
});

// #1365: one 'playing' event per minute of play, driven by the caller's clock
const playClock = (opts = {}) => { const sent = []; return { sent, clock: createPlayClock({ send: (n, d) => sent.push([n, d]), ...opts }) }; };
const play = (clock, fromMs, toMs, { visible = true, inputEveryMs = 5000 } = {}) => {
  for (let t = fromMs; t <= toMs; t += 1000) { if (inputEveryMs && (t - fromMs) % inputEveryMs === 0) clock.input(t); clock.tick(t, visible); }
};

test('play clock: one playing event per full minute of play', () => {
  const { sent, clock } = playClock();
  play(clock, 0, 2 * PLAY_MS);
  assert.deepEqual(sent, [['playing', { minute: 1 }], ['playing', { minute: 2 }]]);
});

test('play clock: nothing counts before the first input', () => {
  const { sent, clock } = playClock();
  play(clock, 0, 10 * PLAY_MS, { inputEveryMs: 0 });
  assert.deepEqual(sent, []);
});

test('play clock: a hidden tab adds no time', () => {
  const { sent, clock } = playClock();
  play(clock, 0, 5 * PLAY_MS, { visible: false });
  assert.deepEqual(sent, []);
});

test('play clock: no input for IDLE_MS stops counting, the next input resumes', () => {
  const { sent, clock } = playClock();
  clock.input(0);
  for (let t = 0; t <= IDLE_MS + 5 * PLAY_MS; t += 1000) clock.tick(t, true);
  assert.equal(sent.length, Math.floor(IDLE_MS / PLAY_MS));
  const t0 = IDLE_MS + 5 * PLAY_MS + 1000;
  play(clock, t0, t0 + PLAY_MS);
  assert.equal(sent.length, Math.floor(IDLE_MS / PLAY_MS) + 1);
});

test('play clock: a tick after a long gap adds at most two seconds', () => {
  const { sent, clock } = playClock();
  clock.input(0); clock.tick(0, true);
  clock.input(10 * PLAY_MS); clock.tick(10 * PLAY_MS, true);
  assert.deepEqual(sent, []);
});

test('play clock: capped at MAX_PLAY_MINUTES events', () => {
  const { sent, clock } = playClock({ max: 3 });
  play(clock, 0, 10 * PLAY_MS);
  assert.equal(sent.length, 3);
  assert.equal(MAX_PLAY_MINUTES, 480);
});

test('privacy text: both languages say that played minutes are counted (#1365)', () => {
  assert.match(STRINGS.en.aboutPrivacy, /how many minutes are played/);
  assert.match(STRINGS.de.aboutPrivacy, /wie viele Minuten gespielt werden/);
});
