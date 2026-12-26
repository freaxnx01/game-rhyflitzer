// PoC Zürich: the shared church facade rule (#1717) -- poc/webgpu-zuerich/js/zuerich-church-look.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openingShape, churchLook, churchStyle } from '../poc/webgpu-zuerich/js/zuerich-church-look.js';
import { landmarkGeometry } from '../poc/webgpu-zuerich/js/zuerich-landmark-plan.js';

test('openingShape_byYear_gothicNeoGothicModernRound', () => {
  assert.equal(openingShape(1240), 'pointed');
  assert.equal(openingShape(1896), 'pointed');
  assert.equal(openingShape(1925), 'arch');
  assert.equal(openingShape(1971), 'slit');
  assert.equal(openingShape(null), 'arch');
});

test('churchLook_tallModel_spireFromAt60PercentInCopper', () => {
  const look = churchLook({ osm: 61412467, year: 1908 }, 60, 10);
  assert.equal(look.spireFrom, 40);
  assert.equal(look.spire, 0x5e9683);
  assert.equal(look.roof, 0x7a4c38);
  assert.equal(look.wall, [0xb0957a, 0xcdc2a7, 0xd2c3a8][61412467 % 3]);
});

test('churchLook_lowModel_noSpire', () => {
  assert.equal(churchLook({ osm: 3, year: 1960 }, 30, 10).spireFrom, undefined);
});

test('churchStyle_belfryFirstThenNave_notched', () => {
  const style = churchStyle({ osm: 1, year: 1100 }, 50);
  assert.equal(style.notched, true);
  assert.equal(style.rules[0].kind, 'belfry');
  assert.equal(style.rules[0].when.maxLength, 12);
  assert.equal(style.rules[0].when.minTop, 27.5);
  assert.equal(style.rules[1].shape, 'pointed');
});

test('churchStyle_lowModel_belfryMinTopAtLeast18', () => {
  assert.equal(churchStyle({ osm: 1, year: 1925 }, 20).rules[0].when.minTop, 18);
});

// a nave wall facing +x, 20 m long, 16 m tall
const wallAt = (from, length, bottom, top) => [
  0, bottom, from, 0, bottom, from - length, 0, top, from - length,
  0, bottom, from, 0, top, from - length, 0, top, from
];
const RAW = new Float32Array(wallAt(0, 20, 0, 16));

test('landmarkGeometry_withOverride_usesOverrideNotIdTable', () => {
  const plain = landmarkGeometry(RAW, 'church-1', () => 0);
  const styled = landmarkGeometry(RAW, 'church-1', () => 0, { look: churchLook({ osm: 1, year: 1100 }, 30, 0), style: churchStyle({ osm: 1, year: 1100 }, 30) });
  assert.equal(plain.openings, 0);
  assert.ok(styled.openings > 0);
});

test('landmarkGeometry_handLandmarkWithoutOverride_unchanged', () => {
  assert.deepEqual(landmarkGeometry(RAW, 'grossmuenster', () => 0).openings, landmarkGeometry(RAW, 'grossmuenster', () => 0, null).openings);
});
