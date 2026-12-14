// #1340: the "my house" link format and helpers -- encode/decode of the `my=` parameter, per-world device memory,
// matching the building in the game, the photo eyedropper's colour mean and the garage door column. Pure: no DOM,
// no three.js, shared by the editor and the game (the #1313 jumptargets.js pattern).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MY_PARTS, encodeMyHouse, decodeMyHouse, myHouseKey, loadMyHouse, applyMyHouse, averageColour, garageColumn } from '../myhouse.js';

const H = { id: '123456', colours: { facade: '#E8D8B0', shutters: '#5a6b4a', frames: null, garage: null } };

test('encodeMyHouse_coloursSet_compactLowerHex', () => {
  assert.deepEqual(MY_PARTS, ['facade', 'shutters', 'frames', 'garage']);
  assert.equal(encodeMyHouse(H), '123456.e8d8b0.5a6b4a.-.-');
  assert.equal(encodeMyHouse({ id: 5, colours: {} }), '');
});

test('decodeMyHouse_roundTrip_andNegativeId', () => {
  assert.deepEqual(decodeMyHouse('123456.e8d8b0.5a6b4a.-.-'), { id: '123456', colours: { facade: '#e8d8b0', shutters: '#5a6b4a', frames: null, garage: null } });
  assert.equal(decodeMyHouse('-77.-.-.-.8a8f96').id, '-77');
});

test('decodeMyHouse_malformed_null', () => {
  for (const bad of ['', '1.-.-.-.-', '1.ffffff', '1.ffffff.-.-.-.-', 'x.ffffff.-.-.-', '1.<b>.-.-.-', '1.fff.-.-.-', '1234567890123456.ffffff.-.-.-', null, undefined])
    assert.equal(decodeMyHouse(bad), null, String(bad));
});

test('loadMyHouse_linkWinsAndIsSaved_elseStorage_badLinkNotSaved', () => {
  const store = new Map(), s = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(loadMyHouse('?world=w&my=9.ffffff.-.-.-', s, 'w').id, '9');
  assert.equal(store.get(myHouseKey('w')), '9.ffffff.-.-.-');
  assert.equal(loadMyHouse('?world=w', s, 'w').id, '9');
  assert.equal(loadMyHouse('?world=v&my=1.<b>.-.-.-', s, 'v'), null);
  assert.equal(store.has(myHouseKey('v')), false);
  assert.equal(loadMyHouse('?world=w', null, 'w'), null);
  assert.equal(myHouseKey('abc'), 'mm.my.abc');
});

test('applyMyHouse_match_setsFcAndOwn_missNull', () => {
  const bs = [{ id: 1 }, { id: 123456, fc: '#111111' }];
  const b = applyMyHouse(bs, decodeMyHouse('123456.e8d8b0.5a6b4a.-.-'));
  assert.equal(b, bs[1]); assert.equal(b.fc, '#e8d8b0');
  assert.deepEqual(b.own, { shutters: '#5a6b4a', frames: null, garage: null });
  assert.equal(bs[0].own, undefined);
  const keep = [{ id: 2, fc: '#222222' }];
  applyMyHouse(keep, decodeMyHouse('2.-.5a6b4a.-.-')); assert.equal(keep[0].fc, '#222222');   // no facade colour: OSM fc stays
  assert.equal(applyMyHouse(bs, decodeMyHouse('999.ffffff.-.-.-')), null);
  assert.equal(applyMyHouse(bs, null), null);
});

test('averageColour_5x5BoxClampedAtEdges', () => {
  const w = 4, h = 4, d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(i < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);   // top two rows red, bottom two blue
  assert.equal(averageColour(d, w, h, 0, 0), '#aa0055');   // in-bounds 3x3: 6 red + 3 blue
  assert.equal(averageColour(d, w, h, 1, 1), '#800080');   // 4x4 in bounds: 8 red + 8 blue, rounded
});

test('garageColumn_prefersRightOfDoor_thenLeft_elseNull', () => {
  assert.equal(garageColumn(5, 2), 3); assert.equal(garageColumn(3, 2), 1); assert.equal(garageColumn(1, 0), null);
});
