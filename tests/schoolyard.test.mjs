import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schoolYards } from '../schoolyard.js';

const HOCHRHEIN = { E: 2639781.3458206826, N: 1266787.080520644 };

test('schoolYards_hochrheinOrigin_givesTheClosedPausenplatzRing', () => {
  const [yard, ...rest] = schoolYards(HOCHRHEIN);
  assert.equal(rest.length, 0); assert.equal(yard.id, 'pausenplatz-sisseln');
  assert.ok(yard.ring.length >= 3 && yard.ring.every(([x, z]) => x > 1640 && x < 1690 && z > -425 && z < -375));
  assert.deepEqual(yard.lines, []); assert.equal(yard.modern, true);
});

test('schoolYards_otherWorldOrUnknownOrigin_givesNothing', () => {
  assert.deepEqual(schoolYards({ E: 2600000, N: 1200000 }), []);
  assert.deepEqual(schoolYards(null), []);
});

test('schoolYards_ring_isASimplePolygonOfSomeHundredSquareMetres', () => {
  const ring = schoolYards(HOCHRHEIN)[0].ring;
  const area = Math.abs(ring.reduce((sum, [x, z], i) => { const [x2, z2] = ring[(i + 1) % ring.length]; return sum + (x * z2 - x2 * z); }, 0)) / 2;
  assert.ok(area > 600 && area < 2000, `area ${area}`);
});
