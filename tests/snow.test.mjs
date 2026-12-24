import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SNOW_SHARE, SNOW_WHITE, K, snowDay, snowFor, snowMix, snowGround, snowTreeHSL } from '../snow.js';
import { groundColours } from '../world.js';

test('snowDay: deterministic, 8..25 % of ten winters', () => {
  let n = 0, t = 0;
  for (let y = 2016; y < 2026; y++) for (const [m, days] of [[11, 31], [0, 31], [1, 28]]) for (let d = 1; d <= days; d++) {
    const a = snowDay(new Date(y, m, d, 12)); assert.equal(a, snowDay(new Date(y, m, d, 3))); t++; if (a) n++; }
  assert.ok(n / t > 0.08 && n / t < 0.25, String(n / t));
});

test('snowFor: switch, forced season, season gate', () => {
  const days = Array.from({ length: 28 }, (_, i) => new Date(2026, 11, i + 1));
  const snowy = days.find(snowDay), dry = days.find(d => !snowDay(d));
  assert.equal(snowFor(dry, 'green', { snow: '1' }), true);
  assert.equal(snowFor(snowy, 'winter', { snow: '0' }), false);
  assert.equal(snowFor(snowy, 'winter', { seasonForced: true }), false);
  assert.equal(snowFor(snowy, 'winter', {}), true);
  assert.equal(snowFor(snowy, 'green', {}), false);
});

test('snowFor_WinterChosenInSummer_SnowsOnSnowDaysOnly', () => {
  const days = Array.from({ length: 92 }, (_, i) => new Date(2026, 5, i + 1));   // June to August
  assert.ok(days.some(snowDay));
  for (const d of days) {
    assert.equal(snowFor(d, 'winter', {}), snowDay(d));
    assert.equal(snowFor(d, 'green', {}), false);
  }
});

test('snowMix ends and snowGround', () => {
  assert.equal(snowMix('#6f8a4a', 0), '#6f8a4a'); assert.equal(snowMix('#6f8a4a', 1), '#e9edf2');
  const c = groundColours('winter'); assert.equal(snowGround(c, false), c);
  const s = snowGround(c, true);
  for (const k of ['lo', 'mid', 'hi', 'floor']) assert.ok(parseInt(s[k].slice(1), 16) > parseInt(c[k].slice(1), 16), k);
});

test('snowTreeHSL', () => {
  const x = [0.08, 0.14, 0.3]; assert.equal(snowTreeHSL(x, false), x);
  const [h, s, l] = snowTreeHSL(x, true); assert.equal(h, 0.08); assert.ok(s < 0.14 && l > 0.3 && l <= 1);
});
