// PoC Zürich: the shared church facade rule (#1717) -- poc/webgpu-zuerich/js/zuerich-church-look.js -- and the tile
// homing and triangle budget of the church set -- poc/webgpu-zuerich/js/zuerich-church-plan.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openingShape, churchLook, churchStyle } from '../poc/webgpu-zuerich/js/zuerich-church-look.js';
import { landmarkGeometry } from '../poc/webgpu-zuerich/js/zuerich-landmark-plan.js';
import { homeTile, churchesOfTile, budgetReport, churchTileFetch, settleChurchTile, failChurchTile, BUDGET } from '../poc/webgpu-zuerich/js/zuerich-church-plan.js';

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

// --- tile homing and budget (zuerich-church-plan.js) ------------------------------------------------------------------

const IDX = { landmarks: {
  'church-1': { file: 'church-1.glb', tile: '8_6', triangles: 3000, bounds: { min: [0, 0, 0], max: [10, 30, 10] } },
  'church-2': { file: 'church-2.glb', bounds: { min: [-1500, 0, -2000], max: [-1480, 20, -1980] }, triangles: 2000 } } };

test('churchesOfTile_explicitTile_returnsOnlyThatTilesChurches', () => {
  assert.deepEqual(churchesOfTile(IDX, '8_6').map(([id]) => id), ['church-1']);
  assert.deepEqual(churchesOfTile(IDX, '0_0'), []);
});

test('churchesOfTile_noTileField_homesByBoundsCentre', () => {
  const home = homeTile(IDX.landmarks['church-2'].bounds);
  assert.deepEqual(churchesOfTile(IDX, home).map(([id]) => id), ['church-2']);
});

test('churchTileFetch_glbFails_churchIsNullAndTileStillResolves', async () => {
  const fetch = churchTileFetch(async () => ({ json: {}, zth: null }), async () => { throw new Error('404'); }, IDX);
  const result = await fetch('8_6');
  assert.equal(result.churches.get('church-1'), null);
  assert.deepEqual(result.json, {});
});

test('churchTileFetch_noIndex_emptyMap', async () => {
  const result = await churchTileFetch(async () => ({ json: {}, zth: null }), async () => ({}), {})('8_6');
  assert.equal(result.churches.size, 0);
});

function readChurchIndexOrNull() {
  try {
    return JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/assets/landmarks/churches/index.json', import.meta.url), 'utf8'));
  } catch {
    return null;
  }
}

test('churchSet_checkedIn_withinBudget', () => {
  // skips when assets/landmarks/churches/index.json is not there yet (before the operator export)
  const index = readChurchIndexOrNull();
  if (!index) return;
  const report = budgetReport(index);
  assert.ok(report.perModelMax <= BUDGET.perModel && report.total <= BUDGET.total && report.worstBlock.triangles <= BUDGET.block, JSON.stringify(report));
});

const twoChurchIndex = { landmarks: { a: { tile: 't1', bounds: { min: [0, 0, 0], max: [1, 1, 1] } }, b: { tile: 't1', bounds: { min: [0, 0, 0], max: [1, 1, 1] } }, c: { tile: 't2', bounds: { min: [0, 0, 0], max: [1, 1, 1] } } } };

test('settleChurchTile_failedThenLoaded_leavesMissingSetAndStatusLoaded', () => {
  const status = new Map(), missing = new Set();
  settleChurchTile(status, missing, new Map([['a', null], ['b', {}]]));
  assert.deepEqual([status.get('a'), status.get('b')], ['missing', 'loaded']);
  assert.ok(missing.has('a') && !missing.has('b'));
  settleChurchTile(status, missing, new Map([['a', {}], ['b', {}]]));
  assert.equal(status.get('a'), 'loaded');
  assert.equal(missing.has('a'), false, 'a later successful load must give the model back its outline-free state');
});

test('settleChurchTile_loadedThenFailed_marksMissingAgain', () => {
  const status = new Map(), missing = new Set();
  settleChurchTile(status, missing, new Map([['a', {}]]));
  settleChurchTile(status, missing, new Map([['a', null]]));
  assert.ok(missing.has('a'));
});

test('failChurchTile_tileFetchRejected_resetsOnlyThatTilesChurchesToIdle', () => {
  const status = new Map([['a', 'loading'], ['b', 'loading'], ['c', 'loading']]);
  failChurchTile(status, twoChurchIndex, 't1');
  assert.deepEqual([status.get('a'), status.get('b'), status.get('c')], ['idle', 'idle', 'loading']);
});
