/* #1619: the pure station helpers -- sizes, wall quads, canopy posts, board faces and font. No THREE, no DOM. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATION, wallQuads, canopyPosts, boardSize, boardFaces, boardFontPx } from '../stations.js';

test('STATION: the Swiss platform sizes', () => {
  assert.equal(STATION.top, 0.55); assert.equal(STATION.roofH, 4.2); assert.equal(STATION.postGap, 12);
  assert.equal(STATION.boardY, 2.9); assert.equal(STATION.slab, '#c8c2b6');
});

test('wallQuads: two triangles per edge, facing away from the centre for either winding', () => {
  for (const winding of [1, -1]) {
    const square = winding > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
    const v = wallQuads(square, () => 1, () => 0);
    assert.equal(v.length, 72, `winding ${winding}`);
    for (let t = 0; t < v.length; t += 9) {
      const [ax, ay, az] = [v[t], v[t + 1], v[t + 2]], [bx, by, bz] = [v[t + 3], v[t + 4], v[t + 5]], [cx, cy, cz] = [v[t + 6], v[t + 7], v[t + 8]];
      const n = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)];
      const away = [(ax + bx + cx) / 3 - 0.5, (az + bz + cz) / 3 - 0.5];   // the unit square's centre is (0.5, 0.5)
      assert.ok(n[0] * away[0] + n[2] * away[1] > 0, `winding ${winding}, triangle ${t / 9}`);
    }
  }
});

test('canopyPosts: even gaps of at most postGap along the long centre line, at least two', () => {
  const wide = canopyPosts([0, 0, 30, 4, 0]);
  assert.equal(wide.length, 4);
  assert.ok(Math.abs(wide[0][0] + 14) < 1e-9 && Math.abs(wide[3][0] - 14) < 1e-9);
  const gaps = wide.slice(1).map((p, i) => Math.hypot(p[0] - wide[i][0], p[1] - wide[i][1]));
  assert.ok(gaps.every((g) => g <= STATION.postGap + 1e-9));
  const narrow = canopyPosts([0, 0, 5, 4, Math.PI / 2]);
  assert.equal(narrow.length, 2);
  for (const [x, z] of narrow) assert.ok(Math.abs(x) < 1e-9 && Math.abs(Math.abs(z) - 1.5) < 1e-9);
});

test('boardSize: clamped to 3..9 m, one sixth as high', () => {
  assert.deepEqual(boardSize({ w: 20 }), { w: 9, h: 1.5 });
  assert.deepEqual(boardSize({ w: 2 }), { w: 3, h: 0.5 });
  assert.deepEqual(boardSize({ w: 6 }), { w: 6, h: 1 });
});

test('boardFaces: one face on each side, off the wall by off + 0.06 m', () => {
  const [a, b] = boardFaces({ x: 0, z: 0, rot: 0, off: 4 });
  assert.ok(Math.abs(a.z - 4.06) < 1e-9 && Math.abs(a.rotY) < 1e-9);
  assert.ok(Math.abs(b.z + 4.06) < 1e-9 && Math.abs(b.rotY - Math.PI) < 1e-9);
  const [c] = boardFaces({ x: 1, z: 2, rot: Math.PI / 2 });   // off 0: a free-standing board, 0.06 m off its line
  assert.ok(Math.abs(c.x - 0.94) < 1e-9 && Math.abs(c.z - 2) < 1e-9 && Math.abs(c.rotY + Math.PI / 2) < 1e-9);
});

test('boardFontPx: 110 px for short names, 1900 / letters for long ones', () => {
  assert.equal(boardFontPx('Kehrsatz'), 110);
  assert.equal(boardFontPx('x'.repeat(30)), 63);
  assert.equal(boardFontPx(''), 110);
});
