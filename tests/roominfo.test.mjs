// #609: the info plaque at every object room's portal -- pure. node --test tests/roominfo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INFO, infoPlacement, infoInReach, wikiUrl } from '../roominfo.js';
import { DEDICATION, dedicationPlacement } from '../enterprise.js';

const room = { portal: { c: [100, 50] }, frame: { f: [1, 0], v: [0, 1] }, y: -600 };

test('infoPlacement_JustInsideThePortal_LeftOfTheLane_MirrorsTheDedication', () => {
  const p = infoPlacement(room), d = dedicationPlacement(room);
  assert.equal(p.x, 100 + INFO.a); assert.equal(p.z, 50 + INFO.b);
  assert.equal(p.x, d.x); assert.equal(p.z, 50 - (d.z - 50), 'mirrored across the lane');
  assert.equal(p.face, d.face); assert.equal(p.y, -600);
  assert.equal(p.colliders.length, 1);
  const c = p.colliders[0]; assert.equal(c.hd, INFO.w / 2); assert.equal(c.h, -600 + INFO.lift + INFO.h);
});

test('infoPlacement_SameSizeAsTheDedication', () => {
  for (const k of ['w', 'h', 'lift', 'depth']) assert.equal(INFO[k], DEDICATION[k], k);
});

test('infoInReach_InsideAndOutsideTheRadius', () => {
  assert.equal(infoInReach({ x: 0, z: 0 }, 3, 4, 5), true);
  assert.equal(infoInReach({ x: 0, z: 0 }, 3, 4.1, 5), false);
});

test('wikiUrl_FollowsTheLanguage_FallsBackToEnglish_EncodesTheSlug', () => {
  const w = { en: 'Vasa_(ship)', de: 'Vasa' };
  assert.equal(wikiUrl(w, 'de'), 'https://de.wikipedia.org/wiki/Vasa');
  assert.equal(wikiUrl(w, 'en'), 'https://en.wikipedia.org/wiki/Vasa_(ship)');
  assert.equal(wikiUrl({ en: 'Atomium' }, 'de'), 'https://en.wikipedia.org/wiki/Atomium');
  assert.equal(wikiUrl(w, 'fr'), 'https://en.wikipedia.org/wiki/Vasa_(ship)');
  assert.equal(wikiUrl({ en: 'X', de: 'Enterprise_(Raumfähre)' }, 'de'), 'https://de.wikipedia.org/wiki/Enterprise_(Raumf%C3%A4hre)');
});
