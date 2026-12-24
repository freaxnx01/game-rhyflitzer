import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARRIER, deckFrame, onDeck, deckY, deckPoint, carrierBoxes, hookDown, wireCaught, catapultAccel, catapultStart } from '../carrier.js';
import { planeHitBox, PLANE } from '../plane.js';
import { JET } from '../jet.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
// a plane whose hook (hookBack behind the centre) is at the given deck along
const at = (hookAlong, o = {}) => { const p = deckPoint(hookAlong + CARRIER.hookBack, o.cross ?? 0); return { x: p.x, z: p.z, y: deckY(), th: 0, ground: true, ...o }; };

test('deckFrame and deckPoint round-trip; the stern centre is along 0', () => {
  const f = deckFrame(716.5, -524.5);
  close(f.along, 0); close(f.cross, 0);
  const p = deckPoint(123, -7), g = deckFrame(p.x, p.z);
  close(g.along, 123); close(g.cross, -7);
});

test('onDeck: the flight deck only', () => {
  assert.ok(onDeck(850, -524.5));
  const c = deckPoint(260, 15);
  assert.ok(onDeck(c.x, c.z));
  for (const [a, k] of [[100, 17], [-1, 0], [268, 0]]) { const q = deckPoint(a, k); assert.equal(onDeck(q.x, q.z), false); }
  assert.equal(onDeck(-1269, 4629), false);
});

test('deckY is water + deckAbove', () => { close(deckY(), 21.5); close(deckY(10), 26); });

test('carrierBoxes: hull, island and parked jets in planeHitBox format', () => {
  const boxes = carrierBoxes(5.5);
  assert.ok(planeHitBox(boxes, 850, -524.5, 20.9)?.carrier, 'hull below the deck');
  assert.equal(planeHitBox(boxes, 850, -524.5, 21.5), null, 'deck centre clear');
  const i = deckPoint(150, 14);
  assert.ok(planeHitBox(boxes, i.x, i.z, 30), 'island');
  const j = deckPoint(200, 8);
  assert.ok(planeHitBox(boxes, j.x, j.z, 23), 'parked jet');
  assert.equal(planeHitBox(boxes, j.x, j.z, 30), null, 'above the jet');
  for (const b of boxes) for (const k of ['x', 'z', 'hw', 'hd', 'c', 's', 'h']) assert.equal(typeof b[k], 'number');
});

test('hookDown: near the carrier and low', () => {
  assert.ok(hookDown({ x: 300, z: -524.5, y: 60 }));
  assert.equal(hookDown({ x: 300, z: -524.5, y: 200 }), false);
  assert.equal(hookDown({ x: -1000, z: -524.5, y: 60 }), false);
});

test('wireCaught: the first wire the hook crosses, on the deck, in line', () => {
  assert.equal(wireCaught(at(50), at(54)), 1);
  assert.equal(wireCaught(at(30), at(40)), 0);
  assert.equal(wireCaught(at(80), at(90)), null, 'past the last wire');
  assert.equal(wireCaught(at(50), at(54, { th: Math.PI })), null, 'wrong way');
  assert.equal(wireCaught(at(50), at(54, { th: 0.5 })), null, 'crooked');
  assert.equal(wireCaught(at(50), at(54, { cross: 13 })), null, 'off to the side');
  assert.equal(wireCaught(at(50), at(54, { ground: false })), null, 'airborne');
});

test('catapultAccel: reaches vLiftAuto * over within the stroke', () => {
  close(catapultAccel(JET), (48 * 1.15) ** 2 / 180);
  assert.ok(Math.abs(catapultAccel(JET) - 16.9) < 0.2);
  close(catapultAccel(PLANE), (PLANE.vLiftAuto * 1.15) ** 2 / 180);
});

test('catapultStart: the cat spot on the deck, heading along the carrier', () => {
  const c = catapultStart(), f = deckFrame(c.x, c.z);
  close(f.along, 170); close(f.cross, -6); assert.equal(c.th, CARRIER.th);
});

test('catReady: K first, then the throttle, in both languages (#2140)', async () => {
  const { translate } = await import('../strings.js');
  assert.equal(translate('en', 'catReady'), 'Catapult: K, then full throttle');
  assert.equal(translate('de', 'catReady'), 'Katapult: K, dann Vollgas');
});
