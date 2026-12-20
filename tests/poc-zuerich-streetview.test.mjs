/* #2162: the Street View target of the Zürich PoC -- the car's (or the flying camera's) position and heading as a keyless
   Google Street View URL, and the G key that opens it. Pure: no three.js, no DOM. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearingDeg } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';
import { debugPosition } from '../debug.js';
import { streetViewTarget, STREETVIEW_KEY, isStreetViewKey, streetViewStrings, currentLang } from '../poc/webgpu-zuerich/js/zuerich-streetview.js';

const ORIGIN = { E: 2683000, N: 1248000 };
const PANO = 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=';
const car = (x, z, heading) => ({ root: { position: { x, y: 0, z } }, heading });
const params = (url) => Object.fromEntries(new URL(url).search.slice(1).split('&').map((part) => part.split('=')));

test('streetViewTarget_carAtTheOrigin_panoUrlWithTheCarHeading', () => {
  const { url } = streetViewTarget(ORIGIN, car(0, 0, 0));
  assert.ok(url.startsWith(PANO), url);
  assert.equal(params(url).heading, String(Math.round(bearingDeg(0))));
  assert.equal(params(url).pitch, '0');
  assert.equal(params(url).fov, '90');
});

test('streetViewTarget_viewpointIsTheCarPositionInWgs84', () => {
  const { url } = streetViewTarget(ORIGIN, car(0, 0, 0));
  const spot = debugPosition(ORIGIN, 0, 0);
  assert.equal(params(url).viewpoint, `${spot.lat.toFixed(6)},${spot.lon.toFixed(6)}`);
});

test('streetViewTarget_anotherSpot_movesTheViewpoint', () => {
  const at = streetViewTarget(ORIGIN, car(123.4, -567.8, 1.25));
  const spot = debugPosition(ORIGIN, 123.4, -567.8);
  assert.equal(params(at.url).viewpoint, `${spot.lat.toFixed(6)},${spot.lon.toFixed(6)}`);
  const moved = streetViewTarget(ORIGIN, car(200, 300, 1.25));
  assert.notEqual(params(moved.url).viewpoint, params(at.url).viewpoint);
});

test('streetViewTarget_withoutAnOrigin_null', () => {
  assert.equal(streetViewTarget(null, car(0, 0, 0)), null);
  assert.equal(streetViewTarget({ lat: 47, lon: 8 }, car(0, 0, 0)), null);
  assert.equal(streetViewTarget({ E: 2683000 }, car(0, 0, 0)), null);
  assert.equal(streetViewTarget({ N: 1248000 }, car(0, 0, 0)), null);
});

test('streetViewTarget_theUrlHasNoKeyParameter', () => {
  const { url } = streetViewTarget(ORIGIN, car(0, 0, 0));
  assert.ok(!url.includes('key='), url);
});

test('isStreetViewKey_plainG_true', () => {
  assert.equal(isStreetViewKey({ code: 'KeyG' }), true);
  assert.equal(isStreetViewKey({ code: 'KeyG', shiftKey: true }), true);
});

test('isStreetViewKey_modifiedHeldOrOtherKeys_false', () => {
  assert.equal(isStreetViewKey({ code: 'KeyG', ctrlKey: true }), false);
  assert.equal(isStreetViewKey({ code: 'KeyG', altKey: true }), false);
  assert.equal(isStreetViewKey({ code: 'KeyG', metaKey: true }), false);
  assert.equal(isStreetViewKey({ code: 'KeyG', repeat: true }), false);
  assert.equal(isStreetViewKey({ code: 'KeyK' }), false);
  assert.equal(isStreetViewKey({ code: 'KeyU' }), false);
});

test('STREETVIEW_KEY_isG', () => {
  assert.equal(STREETVIEW_KEY, 'KeyG');
});

test('streetViewStrings_deAndEn_buttonTitleHintNoPositionNoneEmpty', () => {
  for (const lang of ['de', 'en']) {
    const strings = streetViewStrings(lang);
    for (const key of ['button', 'title', 'hint', 'noPosition']) {
      assert.equal(typeof strings[key], 'string', `${lang}.${key}`);
      assert.ok(strings[key].length > 0, `${lang}.${key}`);
    }
  }
});

test('streetViewStrings_unknownLanguage_fallsBackToEn', () => {
  assert.deepEqual(streetViewStrings('fr'), streetViewStrings('en'));
});

test('currentLang_readsWindowGgLang_enWithoutIt', () => {
  assert.equal(currentLang(), 'en');
  globalThis.window = { GG_LANG: 'de' };
  try {
    assert.equal(currentLang(), 'de');
    assert.equal(currentLang.call(null), 'de');
  } finally {
    delete globalThis.window;
  }
  assert.equal(currentLang(), 'en');
});
