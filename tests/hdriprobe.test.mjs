import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_SOURCE } from './source.mjs';
import { HEMI_DAY, PROBE_SH, PROBE_SHARE, hemiIrradiance, lightSplit, shIrradiance } from '../hdriprobe.js';

// three's ColorManagement turns a hex colour into linear working space; the coefficients were
// normalised against that, so the test compares in the same space.
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linear = (hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
const SKY = linear(HEMI_DAY.sky), GROUND = linear(HEMI_DAY.ground);

const SUN = [-300, 0, -200];          // game.js: sun.position.set(-300, 400, -200), flattened
const SHADE = [300, 0, 200];
const UP = [0, 1, 0];
const HORIZONTAL = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const FIVE = [...HORIZONTAL, UP];

const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const mean = (rows) => [0, 1, 2].map((i) => rows.reduce((sum, row) => sum + row[i], 0) / rows.length);
// what a surface normal receives today (hemisphere only) and with the probe carrying its share
const today = (n) => hemiIrradiance(n, SKY, GROUND);
const total = (n) => hemiIrradiance(n, SKY, GROUND).map((h, i) => (1 - PROBE_SHARE) * h + PROBE_SHARE * shIrradiance(PROBE_SH, n)[i]);
const drift = (got, want) => Math.max(...got.map((v, i) => Math.abs(v / want[i] - 1)));

test('PROBE_SH: nine RGB rows of finite numbers', () => {
  assert.equal(PROBE_SH.length, 9);
  for (const row of PROBE_SH) {
    assert.equal(row.length, 3);
    for (const v of row) assert.ok(Number.isFinite(v), `${v}`);
  }
  assert.ok(PROBE_SH.flat().some((v) => Math.abs(v) > 1e-6), 'the coefficients are not all zero');
});

test('shIrradiance_l0Only_sameForEveryNormal', () => {
  const flat = PROBE_SH.map((row, i) => (i === 0 ? row : [0, 0, 0]));
  const want = shIrradiance(flat, UP);
  for (const n of [...FIVE, SUN, SHADE, [0, -1, 0]]) {
    assert.ok(drift(shIrradiance(flat, n), want) < 1e-12, `${n}`);
  }
});

test('shIrradiance_unnormalisedNormal_sameAsTheUnitOne', () => {
  assert.ok(drift(shIrradiance(PROBE_SH, SUN), shIrradiance(PROBE_SH, [-3, 0, -2])) < 1e-12);
});

test('hemiIrradiance_upAndDown_areTheSkyAndGroundColour', () => {
  assert.ok(drift(hemiIrradiance(UP, SKY, GROUND), SKY) < 1e-12);
  assert.ok(drift(hemiIrradiance([0, -1, 0], SKY, GROUND), GROUND) < 1e-12);
  assert.ok(drift(hemiIrradiance([1, 0, 0], SKY, GROUND), SKY.map((s, i) => (s + GROUND[i]) / 2)) < 1e-12);
});

test('total_meanOfFiveNormals_within3PercentOfToday', () => {
  assert.ok(drift(mean(FIVE.map(total)), mean(FIVE.map(today))) < 0.03);
});

test('total_upAndHorizontalMean_within10PercentOfToday', () => {
  assert.ok(drift(total(UP), today(UP)) < 0.10);
  assert.ok(drift(mean(HORIZONTAL.map(total)), mean(HORIZONTAL.map(today))) < 0.10);
});

test('total_sunSideWarmerThanShade', () => {
  const s = total(SUN), d = total(SHADE);
  assert.ok(s[0] / s[2] > d[0] / d[2], 'the sun side has the higher red-to-blue ratio');
  const r = lum(s) / lum(d);
  assert.ok(r > 1.03 && r < 1.35, `sun/shade luminance ${r}`);
});

test('total_skyFacingCoolerThanSunSide', () => {
  const up = total(UP), s = total(SUN);
  assert.ok(up[2] / up[0] > s[2] / s[0]);
});

test('total_neverDarkerThanTheGroundColour', () => {
  // SH ringing around a sun that bright could push a normal below zero; nothing may go dark
  for (let i = 0; i < 2000; i++) {
    const y = 1 - 2 * ((i + 0.5) / 2000), a = i * 2.399963;
    const n = [Math.sqrt(1 - y * y) * Math.cos(a), y, Math.sqrt(1 - y * y) * Math.sin(a)];
    assert.ok(Math.min(...total(n)) > 0, `${n}`);
  }
});

test('lightSplit_weightOne_sumsToStyleHemi', () => {
  const r = lightSplit(0.95, 1);
  assert.ok(Math.abs(r.hemi + r.probe - 0.95) < 1e-9);
  assert.ok(Math.abs(r.probe - 0.95 * PROBE_SHARE) < 1e-9);
});

test('lightSplit_weightZero_plainHemisphere', () => {
  assert.deepEqual(lightSplit(0.95, 0), { hemi: 0.95, probe: 0 });
});

test('lightSplit_halfWeight_halfTheShareMoves', () => {
  const r = lightSplit(0.8, 0.5);
  assert.ok(Math.abs(r.probe - 0.8 * PROBE_SHARE * 0.5) < 1e-9);
  assert.ok(Math.abs(r.hemi + r.probe - 0.8) < 1e-9);
});

test('lightSplit_explicitShare_overridesTheDefault', () => {
  assert.deepEqual(lightSplit(1, 1, 0.25), { hemi: 0.75, probe: 0.25 });
});

test('indexHtml_hemiConstantsAndImport_stillPresent', () => {
  assert.ok(PAGE_SOURCE.includes(`'${HEMI_DAY.sky}'`), 'the hemisphere sky colour the probe was normalised to');
  assert.ok(PAGE_SOURCE.includes('0x6a5a40'), 'the hemisphere ground colour');
  assert.equal(HEMI_DAY.ground, '#6a5a40');
  assert.match(PAGE_SOURCE, /from '\.\/hdriprobe\.js'/);
});
