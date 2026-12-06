// #1313: the editor's jump targets -- parsing an address, encoding/decoding the `jt` link param, resolving against
// the game's own address list. Pure: node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTarget, encodeTargets, decodeTargets, resolveTargets, targetsKey, MAX_TARGETS, loadTargets, sameTarget, entryKind } from '../jumptargets.js';

test('parseTarget accepts street + plain number only', () => {
  assert.deepEqual(parseTarget('Bahnhofstrasse 12'), { street: 'Bahnhofstrasse', no: '12' });
  assert.equal(parseTarget('Hauptstr. 36A').no, '36A');
  for (const bad of ['Bahnhofstrasse 6a-6d', 'Weg 65/1', 'Bahnhofstrasse', 'X 1', `${'a'.repeat(61)} 1`, '<b>x</b> 1']) assert.equal(parseTarget(bad), null, bad);
});

test('encode/decode round-trips, drops junk and duplicates, caps at 10', () => {
  const l = [{ street: 'Bahnhofstrasse', no: '12' }, { street: 'Dorfweg', no: '3' }];
  assert.deepEqual(decodeTargets(encodeTargets(l)), l);
  assert.deepEqual(decodeTargets('Dorfweg 3|Dorfweg 3|<x> 1||Weg'), [{ street: 'Dorfweg', no: '3' }]);
  assert.equal(decodeTargets(Array.from({ length: 30 }, (_, i) => `Weg ${i + 1}`).join('|')).length, MAX_TARGETS);
});

test('resolveTargets matches street loosely, number exactly', () => {
  const addr = [{ street: 'Bahnhofstrasse', no: '12', x: 5, z: 6 }, { street: 'Bahnhofstrasse', no: '14', x: 9, z: 9 }];
  const r = resolveTargets([{ street: 'bahnhofstr.', no: '12' }, { street: 'Bahnhofstrasse', no: '99' }], addr);
  assert.deepEqual(r.found, [{ n: 'Bahnhofstrasse 12', g: null, x: 5, z: 6, kind: 'address' }]);
  assert.deepEqual(r.missing, [{ street: 'Bahnhofstrasse', no: '99' }]);
  assert.equal(targetsKey('0123456789ab'), 'mm.jt.0123456789ab');
});
test('loadTargets prefers the link, saves it, falls back to storage', () => {
  const store = new Map(), s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(loadTargets('?world=x&jt=Dorfweg%203', s, 'x'), [{ street: 'Dorfweg', no: '3' }]);
  assert.deepEqual(loadTargets('?world=x', s, 'x'), [{ street: 'Dorfweg', no: '3' }]);
  assert.deepEqual(loadTargets('?world=x', { getItem() { throw new Error('blocked'); } }, 'x'), []);
});

test('house numbers compare case-insensitively, the first spelling is kept (#1313)', () => {
  assert.ok(sameTarget({ street: 'Hauptstr.', no: '36a' }, { street: 'hauptstrasse', no: '36A' }));
  assert.ok(!sameTarget({ street: 'Hauptstr.', no: '36a' }, { street: 'Hauptstr.', no: '36b' }));
  assert.deepEqual(decodeTargets('Dorfweg 36a|Dorfweg 36A'), [{ street: 'Dorfweg', no: '36a' }]);
  const addr = [{ street: 'Dorfweg', no: '36A', x: 1, z: 2 }];
  const r = resolveTargets([{ street: 'Dorfweg', no: '36a' }], addr);
  assert.equal(r.found.length, 1); assert.equal(r.missing.length, 0);
});

test('entryKind: address-shaped names and editor targets are addresses, others keep their kind', () => {
  assert.equal(entryKind({ n: 'Bodenackerstrasse 6' }), 'address');
  assert.equal(entryKind({ n: 'x', kind: 'address' }), 'address');
  assert.equal(entryKind({ n: 'Bahnhof Mumpf' }), undefined);
  assert.equal(entryKind({ n: 'Plattform Sisslerfeld' }), undefined);
  assert.equal(entryKind({ n: 'Hauptstrasse', kind: 'village' }), 'village');
});
