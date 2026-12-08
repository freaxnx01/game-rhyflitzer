// #1435: the Original sun-shadow light mix (sunlight.js) -- sun elevation from the offset, the brightness
// invariant on flat ground, and the share a shadow removes there. Spec: docs/superpowers/specs/2026-12-08-original-sun-shadows-design.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ORIGINAL_LIGHT, SUN_OFFSET, sunCosUp, upIrradiance, shadowShare } from '../sunlight.js';

test('sunCosUp_defaultOffset_is0743', () => {
  assert.ok(Math.abs(sunCosUp() - 400 / Math.hypot(...SUN_OFFSET)) < 1e-12 && Math.abs(sunCosUp() - 0.7428) < 1e-3);
});

test('upIrradiance_originalLight_matchesOldMixWithin1Percent', () => {
  const old = upIrradiance(0.95, 0.75), now = upIrradiance(ORIGINAL_LIGHT.hemi, ORIGINAL_LIGHT.sunI);
  assert.ok(Math.abs(now / old - 1) < 0.01, `${now} vs ${old}`);
});

test('shadowShare_originalLight_between045And052', () => {
  const s = shadowShare(ORIGINAL_LIGHT.hemi, ORIGINAL_LIGHT.sunI);
  assert.ok(s >= 0.45 && s <= 0.52, s);
  assert.ok(s > shadowShare(0.95, 0.75));
});

test('originalLight_softEdgeAndContactValues', () => {
  assert.equal(ORIGINAL_LIGHT.shadowRadius, 3);
  assert.equal(ORIGINAL_LIGHT.carShadow, 0.3);
  assert.equal(ORIGINAL_LIGHT.stripOpacity, 0.6);
});
