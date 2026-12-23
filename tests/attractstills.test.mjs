// #2071: the stills that run behind the load box while the Hochrhein world is built. Pure module, so node --test imports it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTRACT_STILLS, STILL_SECONDS, STILL_FADE, STILL_GRACE, STILL_HANDOVER, stillsShown, stillAdvance, stillsHandover } from '../attractstills.js';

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

// #2326: the subjects of the other five sit at y 63-82% of the picture; the load box covers y 30-55% (desktop) and
// 11-32% (phone). So each pan must zoom in and drift down without wandering sideways, never drifting the subject back under the box.
test('ATTRACT_STILLS_OtherFiveStills_PanKeepsTheSubjectInTheLowerThirdAndTheCentralSlice', () => {
  for (const name of ['heli-holzbruecke', 'train', 'postauto-sisseln', 'ente-1952', 'cablecar-future']) {
    const still = ATTRACT_STILLS.find((s) => s.src === `assets/attract/${name}.webp`);
    assert.ok(still, `${name} is one of the six`);
    assert.ok(Math.abs(still.from.x) <= 1 && Math.abs(still.to.x) <= 1,
      `${name}: x drifts at most 1%, the slice a portrait phone shows, got ${still.from.x} -> ${still.to.x}`);
    assert.ok(still.from.y >= 0 && still.to.y >= still.from.y && still.to.y <= 2,
      `${name}: y must not drift up toward the box, got ${still.from.y} -> ${still.to.y}`);
    assert.ok(still.to.scale > still.from.scale,
      `${name}: scale must grow, pushing a lower-third subject down away from the box: ${still.from.scale} -> ${still.to.scale}`);
    assert.ok(still.from.scale >= 1.04 && still.to.scale <= 1.16,
      `${name}: scale range: ${still.from.scale} .. ${still.to.scale}`);
  }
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

test('stillAdvance_HeldShorterThanASlot_False', () => {
  assert.equal(stillAdvance({ changedAt: 0, outgoingDone: true }, 3.9), false);
});

test('stillAdvance_SlotOverAndFadeDone_True', () => {
  assert.equal(stillAdvance({ changedAt: 0, outgoingDone: true }, 4.0), true);
});

test('stillAdvance_SlotOverButFadeNotSeen_FalseUntilTheGrace', () => {
  const state = { changedAt: 0, outgoingDone: false };
  assert.equal(stillAdvance(state, 4.5), false);
  assert.equal(stillAdvance(state, 6.9), false);
  assert.equal(stillAdvance(state, STILL_SECONDS + STILL_FADE + STILL_GRACE), true);
});

test('stillAdvance_AfterA22SecondBlock_OneStepOnly', () => {
  const ticks = [];
  for (let t = 0; t <= 2; t += 0.1) ticks.push(t);          // ticks run normally before the block
  for (let t = 24; t <= 30; t += 0.1) ticks.push(t);        // the main thread is blocked from ~2 s to 24 s (22 s), then ticks resume
  let state = { changedAt: 0, outgoingDone: true };
  let step = 0;
  const seen = [0];
  let resumed = false;
  for (const now of ticks) {
    if (!resumed && now >= 24) { state.outgoingDone = true; resumed = true; }   // the delayed transitionend fires on the first tick after the block
    if (stillAdvance(state, now)) {
      step++;
      seen.push(step);
      state = { changedAt: now, outgoingDone: step === 1 };
    }
  }
  assert.deepEqual(seen, [0, 1, 2]);
  for (const s of seen) assert.equal(s % 6, s, 'never skipped, so step never exceeds the picture count here');
});

// #2307: the handover from the last loading still to the live tour -- the still holds until the first scene really
// plays, then fades once. These four cases are the whole decision.
test('stillsHandover_SceneNotPlayingYet_Hold', () => {
  assert.equal(stillsHandover({ heldMs: 500, playFrames: 0, abandoned: false }), 'hold');
});

test('stillsHandover_SceneRenderedFourSettledFrames_Fade', () => {
  assert.equal(stillsHandover({ heldMs: 3000, playFrames: STILL_HANDOVER.frames, abandoned: false }), 'fade');
  assert.equal(stillsHandover({ heldMs: 3000, playFrames: STILL_HANDOVER.frames - 1, abandoned: false }), 'hold');
});

test('stillsHandover_TourNeverComes_FadesAfterTheMaxHold', () => {
  assert.equal(stillsHandover({ heldMs: STILL_HANDOVER.maxHoldMs, playFrames: 0, abandoned: false }), 'fade');
  assert.equal(stillsHandover({ heldMs: STILL_HANDOVER.maxHoldMs - 1, playFrames: 0, abandoned: false }), 'hold');
});

test('stillsHandover_Abandoned_FadesAtOnce', () => {
  assert.equal(stillsHandover({ heldMs: 0, playFrames: 0, abandoned: true }), 'fade');
});
