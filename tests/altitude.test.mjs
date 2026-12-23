// #539: the altitude above sea level. node --test tests/altitude.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { altitudeAsl, formatAltitude, altitudeFormat } from '../altitude.js';
import { translate } from '../strings.js';

test('altitudeAsl_HochrheinGround_AddsBaseAndRounds', () => assert.equal(altitudeAsl(17.6, 284), 302));
test('altitudeAsl_Hideout_NegativeShownHonestly', () => assert.equal(altitudeAsl(-600, 284), -316));
test('altitudeAsl_Ehrendingen_UsesItsOwnBase', () => assert.equal(altitudeAsl(0, 405), 405));
test('altitudeAsl_NoBase_Null', () => {
  for (const b of [undefined, null, NaN, '284', Infinity]) assert.equal(altitudeAsl(10, b), null);
});
test('altitudeAsl_RoundsToMinusZero_ReturnsZero', () => assert.ok(Object.is(altitudeAsl(-284.3, 284), 0)));
test('formatAltitude_GermanWithoutRegion_SwissGrouping', () => assert.match(formatAltitude(1050, 'de', 'de'), /^1['’]050$/));   // Node's ICU prints ', browsers ’
test('formatAltitude_English_GroupedComma', () => assert.equal(formatAltitude(1050, 'en', 'en-GB'), '1,050'));
test('formatAltitude_Negative_KeepsSign', () => assert.match(formatAltitude(-316, 'de', 'de-CH'), /^[-−]316$/));
// #2200: the HUD formats the altitude every frame; one Intl.NumberFormat per locale, not a new one per call
test('altitudeFormat_SameLocale_ReusesOneFormatter', () => assert.equal(altitudeFormat('de', 'de-CH'), altitudeFormat('de', 'de-CH')));
test('altitudeFormat_OtherLocale_OwnFormatter', () => assert.notEqual(altitudeFormat('de', 'de-CH'), altitudeFormat('en', 'en-GB')));
test('altitudeString_BothLanguages', () => {
  assert.equal(translate('de', 'altitude', '302'), '302 m ü. M.');
  assert.equal(translate('en', 'altitude', '302'), '302 m a.s.l.');
  assert.equal(translate('de', 'altitudeLabel'), 'Höhe');
  assert.equal(translate('en', 'altitudeLabel'), 'Altitude');
});
