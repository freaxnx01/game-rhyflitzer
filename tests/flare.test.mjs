// #1280: the multiplayer signal flare -- its numbers, the two gates (the sender's cooldown, the host's per-slot gap)
// and the three phases of the rocket, its smoke trail and the map ping. Pure module, so node --test imports it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLARE, flareReady, flareAllowed, flareAt, smokeAt, pingAt } from '../flare.js';

test('FLARE_numbers', () => { assert.equal(FLARE.cooldown, 10); assert.equal(FLARE.hostGap, 9); assert.equal(FLARE.height, 80); });
test('flareReady_countsDownToZero', () => {
  assert.equal(flareReady(null, 5), 0); assert.equal(flareReady(0, 4), 6); assert.equal(flareReady(0, 10), 0);
});
test('flareAllowed_oncePerSlotPerGap', () => {
  const seen = {};
  assert.equal(flareAllowed(seen, 1, 1000), true); assert.equal(flareAllowed(seen, 1, 9999), false);
  assert.equal(flareAllowed(seen, 2, 9999), true); assert.equal(flareAllowed(seen, 1, 10000), true); assert.equal(flareAllowed(seen, 1, NaN), false);
});
test('flareAt_risesHangsFadesEnds', () => {
  assert.equal(flareAt(0).dy, 0); assert.equal(flareAt(0).phase, 'rise');
  const top = flareAt(FLARE.rise); assert.ok(Math.abs(top.dy - FLARE.height) < 1e-9); assert.equal(top.phase, 'hang'); assert.equal(top.glow, 1);
  assert.ok(flareAt(FLARE.rise + 2).dy < FLARE.height);
  const f = flareAt(FLARE.rise + FLARE.hang + FLARE.fade / 2); assert.equal(f.phase, 'fade'); assert.ok(f.alpha > 0 && f.alpha < 1);
  assert.equal(flareAt(FLARE.rise + FLARE.hang + FLARE.fade), null); assert.equal(flareAt(-1), null);
});
test('smokeAt_puffsAlongTheRise_growAndFade', () => {
  const a = smokeAt(FLARE.rise, 0), b = smokeAt(FLARE.rise, FLARE.smoke - 1);
  assert.ok(a.dy < b.dy && b.dy <= FLARE.height);
  assert.ok(smokeAt(3, 5).size > smokeAt(2, 5).size); assert.ok(smokeAt(6, 5).alpha < smokeAt(2, 5).alpha);
  assert.equal(smokeAt(0.1, FLARE.smoke - 1).alpha, 0);   // a puff above the rocket is not there yet
});
test('pingAt_ringGrowsAndFades', () => {
  assert.deepEqual(pingAt(0), { r: 6, alpha: 1 }); assert.ok(pingAt(5).r > 6 && pingAt(5).alpha < 1); assert.equal(pingAt(FLARE.ping), null);
});
