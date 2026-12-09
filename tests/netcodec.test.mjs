// #834: connection codes and lobby messages. Pure module, so node --test can import it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeCode, decodeCode, CODE_TTL, parseMessage, cleanName, CODE_VERSION, SPOT_WIRE_MAX, encodePose, parsePose, POSE_BYTES, joinLinkFor, readJoinHash, CP_MAX, COURSE_WIRE_MAX } from '../netcodec.js';
import { FLAG } from '../netsync.js';

const SDP = 'v=0\r\n' + 'a=candidate:1 1 udp 1 192.168.1.2 5000 typ host\r\n'.repeat(8);

test('encodeCode_hostOffer_roundTripsWithRegion', async () => {
  const c = await encodeCode('H', SDP, 'hochrhein', 1000);
  assert.match(c, /^R11H\.[A-Za-z0-9_-]+$/); assert.ok(c.length < SDP.length);
  assert.deepEqual(await decodeCode(c, 'H', 1010), { ok: true, t: 1000, g: 'hochrhein', sdp: SDP });
});

test('encodeCode_noDeflateStream_null', async () => {
  const real = globalThis.CompressionStream;
  globalThis.CompressionStream = function () { throw new TypeError('deflate-raw is not supported'); };
  try {
    assert.equal(await encodeCode('H', SDP, 'hochrhein', 1000), null);
  } finally {
    globalThis.CompressionStream = real;
  }
});

test('decodeCode_wrongRoleVersionOrAge_namedError', async () => {
  const g = await encodeCode('G', SDP, null, 1000), h = await encodeCode('H', SDP, 'hochrhein', 1000);
  assert.equal((await decodeCode(g, 'H', 1000)).error, 'role'); assert.equal((await decodeCode(g, 'G', 1000)).ok, true);
  assert.equal((await decodeCode(h.replace(/^R11/, 'R12'), 'H', 1000)).error, 'version');
  assert.equal(CODE_TTL, 600);
  assert.equal((await decodeCode(h, 'H', 1601)).error, 'expired'); assert.equal((await decodeCode(h, 'H', 939)).error, 'expired'); assert.equal((await decodeCode(h, 'H', 1600)).ok, true);
});

test('decodeCode_garbageOrHuge_formatOrSize', async () => {
  for (const g of ['', 'hello', 'R6H.', 'R11H.!!!!', 'R11H.' + btoa('not deflate')]) assert.equal((await decodeCode(g, 'H', 0)).error, 'format', g);
  assert.equal((await decodeCode('R5H.' + 'A'.repeat(16001), 'H', 0)).error, 'size');
});

const CTX = { carIds: new Set(['compact', 'bus']), paintIds: new Set(['navy', 'signal']), regions: new Set(['hochrhein', 'ehrendingen']) };
const P = (o) => parseMessage(JSON.stringify(o), CTX);

test('parseMessage_validLobbyMessages_normalised', () => {
  assert.deepEqual(P({ type: 'hello', name: '  Kicsi\x07 ' }), { type: 'hello', name: 'Kicsi', custom: false });
  assert.deepEqual(P({ type: 'hello', name: 'Ben', custom: true }), { type: 'hello', name: 'Ben', custom: true });
  assert.equal(P({ type: 'hello', name: 'Ben', custom: 'yes' }).custom, false);
  for (const m of [{ type: 'pick', car: 'bus', paint: 'navy' }, { type: 'ready', on: true }, { type: 'bye' }, { type: 'deny', reason: 'class' }]) assert.deepEqual(P(m), m);
  const lobby = { type: 'lobby', you: 1, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: 'bus', paint: 'navy', ready: true }, { id: 1, name: 'B', car: null, paint: null, ready: false }] };
  assert.deepEqual(P(lobby), lobby);
});

test('parseMessage_invalid_null', () => {
  const pl = (id) => ({ id, name: 'A', car: null, paint: null, ready: false }), L = (o) => ({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [pl(0)], ...o });
  for (const bad of [{ type: 'eval' }, { type: 'hello', name: '' }, { type: 'hello', name: 'x'.repeat(25) }, { type: 'pick', car: 'tank', paint: 'navy' },
    { type: 'pick', car: 'bus', paint: 'red' }, { type: 'ready', on: 'yes' }, { type: 'deny', reason: 'x' },
    L({ you: 4 }), L({ players: [] }), L({ region: 'mars' }), L({ cls: 'E' }), L({ players: [pl(0), pl(0)] })])
    assert.equal(P(bad), null, JSON.stringify(bad));
  for (const raw of ['', '{', 'null', '[]', '"x"', 'x'.repeat(4097), 42]) assert.equal(parseMessage(raw, CTX), null);
});

test('cleanName_badInput_null', () => { assert.equal(cleanName('x'.repeat(30)), null); assert.equal(cleanName(7), null); });

test('parseLobby_course_validAbsentAndInvalid', () => {
  assert.equal(P({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }], course: 'random' }).course, 'random');
  assert.equal(P({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }], course: 'turn' }).course, 'turn');
  assert.equal('course' in P({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }] }), false);
  assert.equal(P({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }], course: 'zigzag' }), null);
  assert.equal(P({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }], course: 3 }), null);
});

// #657: the host's nitro choice — optional on lobby and start (an older host sends none), 'tank' or 'endless', never anything else
test('parseLobby_nitro_validAbsentAndInvalid', () => {
  const L = (o) => ({ type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }], ...o });
  assert.equal(P(L({ nitro: 'endless' })).nitro, 'endless');
  assert.equal(P(L({ nitro: 'tank' })).nitro, 'tank');
  assert.equal('nitro' in P(L()), false);            // absent stays absent: a missing field means 'tank' to the reader
  for (const bad of ['turbo', 1, null]) assert.equal(P(L({ nitro: bad })), null, String(bad));
});

test('parseStart_nitro_cruiseAndRace', () => {
  assert.deepEqual(P({ type: 'start', mode: 'cruise', nitro: 'endless' }), { type: 'start', mode: 'cruise', nitro: 'endless' });
  assert.deepEqual(P({ type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2, nitro: 'tank' }), { type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2, nitro: 'tank' });
  assert.equal(P({ type: 'start', mode: 'cruise', nitro: 'turbo' }), null);
  assert.equal(P({ type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2, nitro: 7 }), null);
});

test('parseStart_nitro_absent_stillValid', () => {
  assert.deepEqual(P({ type: 'start', mode: 'cruise' }), { type: 'start', mode: 'cruise' });
});

// #835 part a: the binary pose record and the ping/pong/start messages.
const POSE = { id: 2, seq: 65535, t: 4294967000, x: 1234.5, y: 312.25, z: -876.125, rx: 0.05, ry: -3.1, rz: -0.2, vx: 30.12, vz: -4.5, steer: 0.31, flags: 0b100011 };

test('parsePose_encoded_roundTripsWithinQuantisation', () => {
  const buf = encodePose(POSE); assert.equal(buf.byteLength, POSE_BYTES); assert.equal(POSE_BYTES, 36);
  const p = parsePose(buf);
  for (const k of ['id', 'seq', 't', 'flags']) assert.equal(p[k], POSE[k], k);
  for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(p[k] - POSE[k]) < 1e-3, k);
  for (const k of ['rx', 'ry', 'rz', 'steer']) assert.ok(Math.abs(p[k] - POSE[k]) <= 1e-4, k);
  for (const k of ['vx', 'vz']) assert.ok(Math.abs(p[k] - POSE[k]) <= 0.01, k);
});

// #1146: the car's yaw (-P.th) is never wrapped, it grows with every turn; the record carries ±3.2767 rad only
test('encodePose_HeadingBeyondHalfTurn_ArrivesAsTheSameDirection', () => {
  const same = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) <= 2e-4;
  for (const ry of [3.5, -7, 12.6, -40.2, 2 * Math.PI * 9 + 0.3]) {
    for (const k of ['ry', 'rx', 'rz', 'steer']) {
      const p = parsePose(encodePose({ ...POSE, [k]: ry }));
      assert.ok(same(p[k], ry), `${k} ${ry} -> ${p[k]}`);
      assert.ok(Math.abs(p[k]) <= Math.PI + 1e-4, `${k} ${ry} wrapped into ±pi`);
    }
  }
});

test('parsePose_hit_roundTrips', () => {
  assert.equal(parsePose(encodePose(POSE)).hit, null);
  const p = parsePose(encodePose({ ...POSE, hit: { to: 3, n: 31, c: 42.5 } }));
  assert.deepEqual(p.hit, { to: 3, n: 31, c: 42.5 });
});
test('parsePose_badHit_null', () => {
  const bad = (patch) => { const b = encodePose(POSE), v = new DataView(b); patch(v); return b; };
  assert.equal(parsePose(bad((v) => v.setUint8(33, 1))), null);               // bits without the present bit
  assert.equal(parsePose(bad((v) => v.setUint16(34, 5, true))), null);        // a speed without the present bit
  assert.equal(parsePose(bad((v) => { v.setUint8(33, 4); v.setUint16(34, 30001, true); })), null);   // > 300 m/s
});

test('parsePose_badRecords_null', () => {
  const bad = (patch) => { const b = encodePose(POSE), v = new DataView(b); patch(v); return b; };
  assert.equal(parsePose('x'.repeat(36)), null); assert.equal(parsePose(new ArrayBuffer(35)), null); assert.equal(parsePose(new ArrayBuffer(37)), null);
  assert.equal(parsePose(bad((v) => v.setUint8(0, 2))), null);            // unknown kind
  assert.equal(parsePose(bad((v) => v.setUint8(1, 4))), null);            // id beyond MAX_PLAYERS
  assert.equal(parsePose(bad((v) => v.setFloat32(8, NaN, true))), null);
  assert.equal(parsePose(bad((v) => v.setFloat32(16, 60000, true))), null);   // |z| > 50 km
  assert.equal(parsePose(bad((v) => v.setFloat32(12, -2000, true))), null);   // y below -1000
  assert.equal(parsePose(bad((v) => v.setInt16(26, 20000, true))), null);     // vx 200 m/s
});

test('encodePose_hornBit_roundTrips', () => {
  const p = parsePose(encodePose({ ...POSE, flags: 1 | 64 }));
  assert.equal(p.flags, 65);
});

// #1279: bit 7 is the siren bit -- the last reserved bit, now valid and sent through
test('pose_SirenBit_RoundTrips', () => {
  const p = parsePose(encodePose({ ...POSE, flags: 1 | FLAG.siren }));
  assert.equal(p.flags, 129);
});

test('encodePose_flags_0xff_roundTrips', () => {
  assert.equal(parsePose(encodePose({ ...POSE, flags: 0xff })).flags, 0xff);
});

test('parseMessage_pingPongStart_validated', () => {
  assert.deepEqual(parseMessage('{"type":"ping","a":12.5}', CTX), { type: 'ping', a: 12.5 });
  assert.deepEqual(parseMessage('{"type":"pong","a":12.5,"b":99}', CTX), { type: 'pong', a: 12.5, b: 99 });
  assert.deepEqual(parseMessage('{"type":"start","mode":"cruise"}', CTX), { type: 'start', mode: 'cruise' });
  for (const m of ['{"type":"ping","a":"1"}', '{"type":"pong","a":1}', '{"type":"pong","a":1,"b":null}', '{"type":"start","mode":"race"}', '{"type":"start"}'])
    assert.equal(parseMessage(m, CTX), null, m);
});

test('parseMessage_knock_validated', () => {
  assert.deepEqual(parseMessage('{"type":"knock","s":"glass","l":0.6}', CTX), { type: 'knock', s: 'glass', l: 0.6 });
  assert.deepEqual(parseMessage('{"type":"knock","s":"lamp","l":1,"id":2}', CTX), { type: 'knock', s: 'lamp', l: 1, id: 2 });
  for (const m of ['{"type":"knock","s":"boom","l":0.5}', '{"type":"knock","s":"glass","l":2}', '{"type":"knock","s":"glass"}',
    '{"type":"knock","s":"glass","l":0.5,"id":4}', '{"type":"knock","s":"glass","l":0.5,"id":"1"}', '{"type":"knock","l":0.5}'])
    assert.equal(parseMessage(m, CTX), null, m);
});

const WD = { a: [0, 0], b: [100, 0], h: [3, 2.5, 2.5], r: [10, 10], built: 0, dir: 1 };
const WDS = (o, over = {}) => ({ o, ...WD, ...over });   // #1415: one deck of a sync list, with its owner
test('parseMessage_pontoon_validated', () => {
  const j = (o) => JSON.stringify({ type: 'pontoon', ...o });
  assert.deepEqual(parseMessage(j({ op: 'lay', d: WD }), CTX), { type: 'pontoon', op: 'lay', d: WD });   // a lay stays one deck, no owner: the host stamps it
  for (const o of [0, 1, 2, 3]) assert.deepEqual(parseMessage(j({ op: 'take', o }), CTX), { type: 'pontoon', op: 'take', o });
  assert.deepEqual(parseMessage(j({ op: 'sync' }), CTX), { type: 'pontoon', op: 'sync' });   // no ds: no bridges stand
  assert.deepEqual(parseMessage(j({ op: 'sync', ds: [WDS(0), WDS(1, { built: 0.4, dir: -1 })] }), CTX),
    { type: 'pontoon', op: 'sync', ds: [{ o: 0, ...WD }, { o: 1, ...WD, built: 0.4, dir: -1 }] });
  for (const o of [{ op: 'x' }, { op: 'lay' }, { op: 'lay', d: { ...WD, built: 0.5 } }, { op: 'lay', d: { ...WD, dir: -1 } },
    { op: 'take' }, { op: 'take', o: 4 }, { op: 'take', o: 1.5 }, { op: 'take', o: '1' }, { op: 'take', o: 0, d: WD },   // a take names its target, carries no deck
    { op: 'sync', ds: [WDS(0), WDS(0)] },                                                                                                    // a repeated owner
    { op: 'sync', ds: [WDS(0), WDS(1), WDS(2), WDS(3), WDS(0)] },                                                                            // five decks
    { op: 'sync', ds: [WDS(0), WDS(4)] }, { op: 'sync', ds: [WDS(0), WDS(1.5)] }, { op: 'sync', ds: [WDS(0), { ...WD }] },                    // an owner out of range, not an integer, missing
    { op: 'sync', ds: [WDS(0), WDS(1, { r: [60, 60] })] }, { op: 'sync', ds: [WDS(0), WDS(1, { r: [-1, 5] })] }, { op: 'sync', ds: [WDS(0), WDS(1, { h: [3, 2.5, 99999] })] },
    { op: 'sync', ds: [WDS(0), WDS(1, { built: 2 })] }, { op: 'sync', ds: [WDS(0), WDS(1, { b: [0, 0] })] }, { op: 'sync', ds: [WDS(0), WDS(1, { b: [700, 0] })] },
    { op: 'sync', ds: [WDS(0), WDS(1, { a: [60000, 0] })] }, { op: 'sync', ds: [WDS(0), WDS(1, { a: [null, 0] })] }, { op: 'sync', ds: WD }, { op: 'sync', ds: [0] }])
    assert.equal(parseMessage(j(o), CTX), null, JSON.stringify(o));
});

test('parseMessage_knockWithProp_validated', () => {
  assert.deepEqual(parseMessage('{"type":"knock","s":"clatter","l":0.5,"k":"bin","i":3,"a":-1.2}', CTX),
    { type: 'knock', s: 'clatter', l: 0.5, k: 'bin', i: 3, a: -1.2 });
  assert.deepEqual(parseMessage('{"type":"knock","s":"lamp","l":1,"id":1,"k":"lamp","i":0,"a":3.14}', CTX),
    { type: 'knock', s: 'lamp', l: 1, id: 1, k: 'lamp', i: 0, a: 3.14 });
  for (const m of [
    '{"type":"knock","s":"clatter","l":0.5,"k":"tree","i":3,"a":0}',
    '{"type":"knock","s":"glass","l":0.5,"k":"bin","i":3,"a":0}',
    '{"type":"knock","s":"clatter","l":0.5,"k":"bin","i":1.5,"a":0}',
    '{"type":"knock","s":"clatter","l":0.5,"k":"bin","i":65536,"a":0}',
    '{"type":"knock","s":"clatter","l":0.5,"k":"bin","i":3,"a":4}',
    '{"type":"knock","s":"clatter","l":0.5,"k":"bin","i":3}',
    '{"type":"knock","s":"clatter","l":0.5,"k":"__proto__","i":3,"a":0}'])
    assert.equal(parseMessage(m, CTX), null, m);
});

test('joinLinkFor_readJoinHash_roundTrip', () => {
  const link = joinLinkFor('https://github.freaxnx01.ch', '/game-rhyflitzer/index.html', 'R5H.abc-_XYZ');
  assert.equal(link, 'https://github.freaxnx01.ch/game-rhyflitzer/index.html#join=R5H.abc-_XYZ');
  assert.equal(readJoinHash(new URL(link).hash), 'R5H.abc-_XYZ');
});

test('readJoinHash_noJoinOrEmpty_null', () => {
  for (const h of ['', '#', '#join=', '#join=   ', '#other=R5H.x', undefined, 7]) assert.equal(readJoinHash(h), null, String(h));
});

// #837 part a: the race messages — start race (t0, now), cp, finish, cpno, back, and the board.
test('parseMessage_raceMessages', () => {
  assert.deepEqual(P({ type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2 }), { type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2 });
  assert.deepEqual(P({ type: 'start', mode: 'race', t0: 5000, now: 1000, seed: 4294967295 }), { type: 'start', mode: 'race', t0: 5000, now: 1000, seed: 4294967295 });
  assert.equal(P({ type: 'start', mode: 'race', t0: 'x', now: 1, course: 0 }), null);
  assert.deepEqual(P({ type: 'cp', i: 2, t: 4100 }), { type: 'cp', i: 2, t: 4100 });
  for (const bad of [{ i: 16, t: 1 }, { i: 1.5, t: 1 }, { i: 0, t: -1 }, { i: 0, t: 3600001 }]) assert.equal(P({ type: 'cp', ...bad }), null);
  assert.deepEqual(P({ type: 'finish', t: 9 }), { type: 'finish', t: 9 });
  assert.deepEqual(P({ type: 'cpno', i: -1 }), { type: 'cpno', i: -1 });
  assert.deepEqual(P({ type: 'back', x: 1 }), { type: 'back' });
});

// #1117: a race start names the course -- an index into the rotation or a seed for the random draw, exactly one
test('parseMessage_raceStart_courseOrSeed', () => {
  assert.equal(COURSE_WIRE_MAX, 7);
  const base = { type: 'start', mode: 'race', t0: 5000, now: 1000 };
  assert.equal(P(base), null);                                               // neither
  assert.equal(P({ ...base, course: 1, seed: 5 }), null);                    // both
  for (const course of [-1, 8, 1.5, '1', null]) assert.equal(P({ ...base, course }), null, String(course));
  for (const seed of [-1, 4294967296, 2.5, '7', null]) assert.equal(P({ ...base, seed }), null, String(seed));
  assert.deepEqual(P({ ...base, course: 0 }), { ...base, course: 0 });
  assert.deepEqual(P({ ...base, seed: 0 }), { ...base, seed: 0 });
  assert.deepEqual(P({ type: 'start', mode: 'cruise', course: 3 }), { type: 'start', mode: 'cruise' });   // a cruise ignores it
});
test('parseMessage_board', () => {
  const row = { id: 0, name: 'A', times: [1, 2], st: 'run' };
  assert.deepEqual(P({ type: 'board', over: false, rows: [row] }), { type: 'board', over: false, rows: [row] });
  for (const bad of [{ ...row, times: [2, 1] }, { ...row, st: 'won' }, { ...row, id: 4 }, { ...row, times: Array(18).fill(1) }, { ...row, name: '' }])
    assert.equal(P({ type: 'board', over: false, rows: [bad] }), null);
  assert.equal(P({ type: 'board', over: false, rows: [row, row] }), null);   // duplicate id
  assert.equal(P({ type: 'board', over: 1, rows: [row] }), null);
});
test('parseMessage_boardMask', () => {
  const row = { id: 0, name: 'A', times: [100], st: 'run', mask: 5 };
  assert.deepEqual(P({ type: 'board', over: false, rows: [row] }), { type: 'board', over: false, rows: [row] });
  for (const bad of [-1, 1.5, 1 << CP_MAX, 'x', null])
    assert.equal(P({ type: 'board', over: false, rows: [{ ...row, mask: bad }] }), null);
});
// #1280: the signal flare -- the launch position inside the pose bounds, the host's stamped id optional
test('parseMessage_flare_positionBoundsAndOptionalId', () => {
  assert.deepEqual(parseMessage(JSON.stringify({ type: 'flare', x: 1, y: 2, z: 3, junk: 1 }), CTX), { type: 'flare', x: 1, y: 2, z: 3 });
  assert.deepEqual(parseMessage(JSON.stringify({ type: 'flare', x: 1, y: 2, z: 3, id: 2 }), CTX), { type: 'flare', x: 1, y: 2, z: 3, id: 2 });
  for (const bad of [{ x: 60000, y: 0, z: 0 }, { x: 0, y: -2000, z: 0 }, { x: 0, y: 0, z: 'a' }, { x: 0, y: 0, z: 0, id: 4 }, { x: 0, y: 0, z: 0, id: 1.5 }])
    assert.equal(parseMessage(JSON.stringify({ type: 'flare', ...bad }), CTX), null);
});
// #1418: one tyre stack shoved over -- i names the stack, a the shove direction, v the horizontal speed
test('parseMessage_tyres_validated', () => {
  assert.deepEqual(parseMessage('{"type":"tyres","i":2,"a":-1.2,"v":8}', CTX), { type: 'tyres', i: 2, a: -1.2, v: 8 });
  assert.deepEqual(parseMessage('{"type":"tyres","i":0,"a":3,"v":0,"id":1}', CTX), { type: 'tyres', i: 0, a: 3, v: 0, id: 1 });
  for (const m of ['{"type":"tyres","i":-1,"a":0,"v":1}', '{"type":"tyres","i":64,"a":0,"v":1}', '{"type":"tyres","i":1.5,"a":0,"v":1}',
    '{"type":"tyres","i":1,"a":4,"v":1}', '{"type":"tyres","i":1,"a":0,"v":61}', '{"type":"tyres","i":1,"a":0}', '{"type":"tyres","i":1,"a":0,"v":1,"id":4}'])
    assert.equal(parseMessage(m, CTX), null, m);
});
test('codeVersion_is11', () => assert.equal(CODE_VERSION, 11));   // #1415: 8 -> 9, the per-player pontoon sync; #1418: 9 -> 10, the tyres message; #1164: 10 -> 11, the Fahnenklau start mode and flag message

// #1165: Sumo -- a start naming the spot, the host's match state, the guest's "I am out"
test('parseMessage_sumoStart_valid', () => {
  assert.deepEqual(P({ type: 'start', mode: 'sumo', t0: 5000, now: 1000, spot: 3, junk: 1 }), { type: 'start', mode: 'sumo', t0: 5000, now: 1000, spot: 3 });
  assert.deepEqual(P({ type: 'start', mode: 'sumo', t0: 5000, now: 1000, spot: SPOT_WIRE_MAX }), { type: 'start', mode: 'sumo', t0: 5000, now: 1000, spot: 15 });
  for (const bad of [{ t0: 'x', now: 1, spot: 0 }, { t0: 1, now: null, spot: 0 }, { t0: 1, now: 1 }])
    assert.equal(P({ type: 'start', mode: 'sumo', ...bad }), null);
});
test('parseMessage_sumoStart_spotOutOfRange_null', () => {
  for (const spot of [-1, 16, 1.5, '2', null]) assert.equal(P({ type: 'start', mode: 'sumo', t0: 1, now: 1, spot }), null, String(spot));
});
test('parseMessage_sumo_valid', () => {
  assert.deepEqual(P({ type: 'sumo', phase: 'count', round: 1, score: [0, 0], t0: 5000, junk: 1 }), { type: 'sumo', phase: 'count', round: 1, score: [0, 0], t0: 5000 });
  assert.deepEqual(P({ type: 'sumo', phase: 'over', round: 3, score: [2, 1], winner: 0, forfeit: true }), { type: 'sumo', phase: 'over', round: 3, score: [2, 1], winner: 0, forfeit: true });
  assert.deepEqual(P({ type: 'sumo', phase: 'draw', round: 2, score: [1, 1] }), { type: 'sumo', phase: 'draw', round: 2, score: [1, 1] });
});
test('parseMessage_sumo_badPhase_null', () => {
  for (const phase of ['', 'idle', 'COUNT', 3, undefined]) assert.equal(P({ type: 'sumo', phase, round: 1, score: [0, 0] }), null, String(phase));
});
test('parseMessage_sumo_scoreAbove2_null', () => {
  for (const score of [[3, 0], [0, 3], [-1, 0], [1.5, 0], [1], [0, 0, 0], 'x', undefined]) assert.equal(P({ type: 'sumo', phase: 'won', round: 2, score }), null, JSON.stringify(score));
  for (const bad of [{ round: 0 }, { round: 10 }, { round: 1.5 }, { winner: 2 }, { t0: 'x' }, { forfeit: false }])
    assert.equal(P({ type: 'sumo', phase: 'won', round: 1, score: [1, 0], ...bad }), null, JSON.stringify(bad));
});
test('parseMessage_sumoout_valid', () => {
  assert.deepEqual(P({ type: 'sumoout', junk: 1 }), { type: 'sumoout' });
});
test('CODE_VERSION_bumped', () => assert.equal(CODE_VERSION, 10 + 1));

// #1164: Fahnenklau — a start naming the first holder, and the host's flag state
test('parseMessage_flagStart_valid', () => {
  assert.deepEqual(P({ type: 'start', mode: 'flag', t0: 5000, now: 1000, holder: 2 }), { type: 'start', mode: 'flag', t0: 5000, now: 1000, holder: 2 });
});
test('parseMessage_flagStart_badHolder_null', () => {
  for (const holder of [4, -1, 1.5, undefined]) assert.equal(P({ type: 'start', mode: 'flag', t0: 5000, now: 1000, holder }), null, String(holder));
});
const FM = { type: 'flag', holder: 1, guard: 1200, over: false, rows: [{ id: 0, name: 'Anna', ms: 3000 }, { id: 1, name: 'Ben', ms: 0 }] };
test('parseMessage_flag_valid', () => {
  assert.deepEqual(P(FM), FM);
});
test('parseMessage_flag_msOverWin_null', () => {
  assert.equal(P({ ...FM, rows: [{ id: 0, name: 'Anna', ms: 60001 }, { id: 1, name: 'Ben', ms: 0 }] }), null);
});
test('parseMessage_flag_duplicateIds_null', () => {
  assert.equal(P({ ...FM, rows: [FM.rows[0], FM.rows[0]] }), null);
});
test('parseMessage_flag_holderNotInRows_null', () => {
  assert.equal(P({ ...FM, holder: 3 }), null);
});
test('parseMessage_flag_guardOutOfRange_null', () => {
  for (const guard of [-1, 2501, NaN]) assert.equal(P({ ...FM, guard }), null, String(guard));
});
test('parseMessage_flag_overNotBoolean_null', () => {
  assert.equal(P({ ...FM, over: 1 }), null);
});
test('parseMessage_flag_extraFieldsDropped', () => {
  assert.deepEqual(P({ ...FM, evil: 1, rows: [{ id: 0, name: 'Anna', ms: 3000, x: 1 }, { id: 1, name: 'Ben', ms: 0 }] }), FM);
});
