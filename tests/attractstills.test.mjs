// #2071: the stills that run behind the load box while the Hochrhein world is built. Pure module, so node --test imports it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTRACT_STILLS, STILL_SECONDS, stillsShown, stillAt } from '../attractstills.js';

test('ATTRACT_STILLS_SixPicturesOfTheSpec_WebpSourcesAndAKenBurnsMove', () => {
  assert.equal(ATTRACT_STILLS.length, 6);
  for (const still of ATTRACT_STILLS) {
    assert.match(still.src, /^assets\/attract\/[a-z0-9-]+\.webp$/, still.src);
    for (const end of [still.from, still.to]) {
      for (const key of ['x', 'y', 'scale']) assert.equal(typeof end[key], 'number', `${still.src}: ${key}`);
      assert.ok(end.scale >= 1 && end.scale <= 1.3, `${still.src}: scale ${end.scale}`);   // a slow pan/zoom, never a jump
    }
    assert.notDeepEqual(still.from, still.to);
  }
  assert.equal(new Set(ATTRACT_STILLS.map((s) => s.src)).size, 6);
});

// #2308: the plane sits at x 42-59%, y 73-82% of the picture; the load box covers y 30-55% (desktop) and 11-32% (phone).
// So the pan must keep it in the lower third and the central slice a portrait phone shows, never drifting it back under the box.
test('ATTRACT_STILLS_PlaneRhine_PanKeepsThePlaneInTheLowerThirdAndTheCentralSlice', () => {
  const still = ATTRACT_STILLS.find((s) => s.src === 'assets/attract/plane-rhine.webp');
  assert.ok(still, 'the plane still is one of the six');
  assert.equal(still.from.x, 0);                            // a portrait phone shows only the central ~26% of the width
  assert.equal(still.to.x, 0);
  assert.ok(still.to.y >= still.from.y, `y must not drift upward: ${still.from.y} -> ${still.to.y}`);
  assert.ok(still.to.scale > still.from.scale, `scale must grow: ${still.from.scale} -> ${still.to.scale}`);
  assert.ok(still.from.scale >= 1.04 && still.to.scale <= 1.16, `scale range: ${still.from.scale} .. ${still.to.scale}`);
});

test('stillsShown_Hochrhein_TrueAndFalseForEveryOtherWorld', () => {
  assert.equal(stillsShown('hochrhein'), true);
  assert.equal(stillsShown('zuerich'), false);
  assert.equal(stillsShown('ehrendingen'), false);
  assert.equal(stillsShown(null), false);
  assert.equal(stillsShown(undefined), false);
});

test('stillsShown_LightProfile_FalseSoWeakDevicesBuildWithoutStillsOrTour', () => {
  assert.equal(stillsShown('hochrhein', 'light'), false);
  assert.equal(stillsShown('hochrhein', 'full'), true);
});

test('stillAt_Start_FirstStillFullyOpaque', () => {
  assert.deepEqual(stillAt(0, 6), { index: 0, next: 1, fade: 0 });
});

test('stillAt_HalfwayThroughTheCrossfade_FadeIsAHalf', () => {
  assert.equal(stillAt(3.5, 6).fade, 0.5);
  assert.equal(stillAt(2.9, 6).fade, 0);                   // the crossfade is the last second only
  assert.equal(stillAt(STILL_SECONDS - 0.001, 6).fade > 0.99, true);
});

test('stillAt_PastTheLastStill_WrapsToTheFirst', () => {
  assert.equal(stillAt(24, 6).index, 0);
  assert.deepEqual(stillAt(4, 6), { index: 1, next: 2, fade: 0 });
  assert.deepEqual(stillAt(20, 6), { index: 5, next: 0, fade: 0 });   // the last still fades back into the first
  assert.equal(stillAt(1000, 6).index < 6, true);
});
