import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siloTowerParts, siloToWorld, SILO_ROLES } from '../silotower.js';

const W = 35.4, D = 12.6, H = 56, EPS = 1e-9;
const parts = siloTowerParts(W, D, H);
const one = (n) => parts.find((p) => p.name === n);
const top = (p) => p.y + p.h;

test('siloTowerParts_realSize_threeBlocksFillTheLengthNorthToSouth', () => {
  const n = one('northBlock'), m = one('middle'), s = one('southBlock');
  assert.ok(n.u < m.u && m.u < s.u, 'north (-u), middle, south (+u)');
  assert.ok(Math.abs(n.lu + m.lu + s.lu - W) < EPS);
  assert.ok(Math.abs(n.u - n.lu / 2 + W / 2) < EPS && Math.abs(s.u + s.lu / 2 - W / 2) < EPS);
  assert.ok(Math.abs(n.u + n.lu / 2 - (m.u - m.lu / 2)) < EPS && Math.abs(m.u + m.lu / 2 - (s.u - s.lu / 2)) < EPS, 'no gaps');
});

test('siloTowerParts_realSize_heightsAndDepthsFromTheDsm', () => {
  assert.equal(top(one('northBlock')), H - 3);
  assert.equal(top(one('core')), H);
  assert.equal(top(one('middle')), H);
  assert.equal(top(one('southBlock')), H + 1);
  assert.equal(one('northBlock').lv, D);
  assert.equal(one('southBlock').lv, D);
  assert.ok(Math.abs(one('middle').lv - 0.55 * D) < EPS);
  assert.equal(one('middle').role, 'ribMetal');
});

test('siloTowerParts_core_sitsInsideTheNorthBlockAndCarriesTheRoofHouse', () => {
  const n = one('northBlock'), c = one('core'), r = one('roofHouse');
  assert.ok(c.u - c.lu / 2 >= n.u - n.lu / 2 - EPS && c.u + c.lu / 2 <= n.u + n.lu / 2 + EPS);
  assert.ok(Math.abs(c.v) + c.lv / 2 <= D / 2 + EPS);
  assert.equal(r.y, top(c));
});

test('siloTowerParts_canopy_isOnTheEastFaceOfTheNorthBlockAt7m', () => {
  const deck = one('canopyDeck'), n = one('northBlock');
  assert.equal(deck.y, 7);
  assert.ok(Math.abs(deck.v - deck.lv / 2 - D / 2) < EPS, 'starts at the east face');
  assert.equal(deck.lv, 7);
  assert.equal(deck.u, n.u);
  assert.equal(deck.role, 'ribMetal');
});

test('siloTowerParts_windows_sitOnTheNorthBlockBelowItsTop', () => {
  const n = one('northBlock'), wins = parts.filter((p) => p.name.startsWith('window'));
  assert.ok(wins.length >= 20);
  for (const p of wins) {
    assert.ok(p.u - p.lu / 2 >= n.u - n.lu / 2 && p.u + p.lu / 2 <= n.u + n.lu / 2, p.name + ' inside the block length');
    assert.ok(top(p) <= top(n), p.name + ' below the roof');
    assert.ok(Math.abs(Math.abs(p.v) - (D / 2 + 0.03)) < EPS, p.name + ' on the east or west face');
  }
});

test('siloTowerParts_everyPart_hasAKnownRoleAndColour', () => {
  for (const p of parts) {
    assert.ok(SILO_ROLES.includes(p.role), p.name);
    assert.match(p.c, /^#[0-9a-f]{6}$/);
    assert.ok(p.lu > 0 && p.lv > 0 && p.h > 0, p.name);
  }
});

test('siloTowerParts_twoCalls_areIdentical', () => {
  assert.deepEqual(siloTowerParts(W, D, H), parts);
});

test('siloToWorld_plusV_isEastForTheRealRotation', () => {
  const rot = 1.4346606451393389, p = siloToWorld(0, 0, rot, 0, 1);
  assert.ok(p.x > 0.95 && Math.abs(p.z) < 0.2, JSON.stringify(p));
  assert.ok(siloToWorld(0, 0, rot, 1, 0).z > 0.95, 'plus u is south');
});
