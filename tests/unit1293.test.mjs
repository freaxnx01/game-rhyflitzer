import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveSurface, foldedQuads } from '../world.js';
import { createSurfaces } from '../hochrhein-surfaces.js';
import { ribbonFrame, ribbonFinish } from '../hochrhein-roadbuild.js';
test('driveSurface: never under the highest strip, eased beside a higher one (#1293)', () => {
  assert.equal(driveSurface(15.4, []), 15.4);
  assert.equal(driveSurface(15.4, [{ h: 15.2, off: 0.1 }]), 15.4);                          // a lower strip beside it changes nothing
  assert.ok(Math.abs(driveSurface(15, [{ h: 15.3, off: 0.001 }]) - 15.3) < 0.001);          // continuous at the higher strip's edge
  assert.ok(Math.abs(driveSurface(15, [{ h: 15.3, off: 0.5 }]) - 15.15) < 1e-9);
  assert.equal(driveSurface(15, [{ h: 15.3, off: 1 }]), 15);
  assert.equal(driveSurface(15, [{ h: 21, off: 0.1 }]), 15);                                // a deck 6 m over the road
});
test('foldedQuads: only the quads a short dogleg folds, with their drawn corners (#1293)', () => {
  const straight = ribbonFrame([[0, 0], [0, 20], [20, 20]], 2.5, false), flat = (f) => f.pts.map(() => 0);
  assert.equal(foldedQuads(straight.pts, straight.left, straight.right, flat(straight), flat(straight)), null);
  const f = ribbonFrame([[0, 0], [0, 11], [-1.2, 11], [-1.2, 0]], 2.5, false), hl = [1, 2, 3, 4], hr = [5, 6, 7, 8];
  const folds = foldedQuads(f.pts, f.left, f.right, hl, hr);
  assert.deepEqual([...folds.keys()], [1]);
  assert.deepEqual(folds.get(1), [f.left[1][0], 2, f.left[1][1], f.right[1][0], 6, f.right[1][1], f.right[2][0], 7, f.right[2][1], f.left[2][0], 3, f.left[2][1]]);
});
test('createSurfaces: roadDriveH rides on the higher of two overlapping strips and eases off beside it (#1293)', () => {
  const s = createSurfaces({ terrainH: () => 0, eraOn: () => false });
  s.registerSurface({ pts: [[0, -20], [0, 20]], hw: 4, hl: [2, 2], hr: [2, 2] });
  s.registerSurface({ pts: [[0, 0], [20, 0]], hw: 3, hl: [2.3, 2.3], hr: [2.3, 2.3] });
  assert.equal(s.roadDriveH(2, 0), 2.3);                                                    // on both: the drawn top
  assert.equal(s.roadDriveH(2, 2.9), 2.3);                                                  // right up to its edge
  assert.ok(Math.abs(s.roadDriveH(2, 3.5) - 2.15) < 1e-9);                                  // half way down beside it
  assert.equal(s.roadDriveH(2, 4.5), 2);
  assert.ok(Math.abs(s.roadDriveH(-0.5, 0) - 2.15) < 1e-9);                                 // the same past its end
  assert.equal(s.roadDriveH(4.2, 10), 2);                                                   // the 0.3 m roadSurfH allows past an edge
  assert.equal(s.roadDriveH(9, 10), -Infinity);
  let prev = s.roadDriveH(2, 0); for (let z = 0; z <= 8; z += 0.1) { const h = s.roadDriveH(2, z); assert.ok(Math.abs(h - prev) <= 0.031, `step at ${z}`); prev = h; }
});
test('createSurfaces: roadDriveH reads a folded quad as it is drawn (#1293)', () => {
  const s = createSurfaces({ terrainH: () => 0, eraOn: () => false });
  const f = ribbonFrame([[0, 0], [0, 11], [-1.2, 11], [-1.2, 0]], 2.5, false), h = [1, 1.4, 1, 1];
  const folds = foldedQuads(f.pts, f.left, f.right, h, h), [ax, ay, az, , , , cx, cy, cz] = folds.get(1), x = (ax + cx) / 2, z = (az + cz) / 2;
  s.registerSurface({ ...ribbonFinish(f, h, h, 2.5, 8).surf, folds });
  assert.ok(s.roadDriveH(x, z) >= (ay + cy) / 2 - 1e-9);
});
