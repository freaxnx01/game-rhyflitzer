// #2267: pure shapes for the Schupfart airfield on the map. No DOM, no three.js; tested with `node --test tests/airfieldmap.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUNWAY, STAND } from '../plane.js';
import { airfieldShape, AIRFIELD_PAD } from '../airfieldmap.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

// the runway frame of `runway`: along the a -> b axis, cross to the right of it (z south)
function frame(runway) {
  const [ax, az] = runway.a, [bx, bz] = runway.b, len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len, nx = uz, nz = -ux;
  return { ax, az, ux, uz, nx, nz, len };
}
const proj = (f, p) => (p[0] - f.ax) * f.ux + (p[1] - f.az) * f.uz;
const cross = (f, p) => (p[0] - f.ax) * f.nx + (p[1] - f.az) * f.nz;

test('AIRFIELD_PAD is 40 m', () => assert.equal(AIRFIELD_PAD, 40));

test('airfieldShape: strip is a 4-corner rectangle, long sides parallel to a -> b, length and width as agreed', () => {
  const { strip } = airfieldShape(RUNWAY, STAND, AIRFIELD_PAD);
  assert.equal(strip.length, 4, '4 corners');
  for (const c of strip) { assert.equal(c.length, 2, 'corner is [x, z]'); }
  const f = frame(RUNWAY);
  // every corner sits at the strip's along/cross bounds: along in [0, len], |cross| = width/2
  const halfW = RUNWAY.width / 2;
  for (const c of strip) {
    const a = proj(f, c), cr = cross(f, c);
    close(a, Math.max(0, Math.min(f.len, a)), 1e-6, 'along within [0, len]');
    close(Math.abs(cr), halfW, 1e-6, '|cross| = width/2');
  }
  close(Math.hypot(strip[0][0] - strip[1][0], strip[0][1] - strip[1][1]), f.len, 1e-6, 'long side = hypot(b - a)');
  close(Math.hypot(strip[1][0] - strip[2][0], strip[1][1] - strip[2][1]), RUNWAY.width, 1e-6, 'short side = width');
});

test('airfieldShape: every strip corner lies inside the outline', () => {
  const { strip, outline } = airfieldShape(RUNWAY, STAND, AIRFIELD_PAD);
  assert.equal(outline.length, 4, 'outline is a 4-corner polygon');
  const f = frame(RUNWAY);
  const along0 = Math.min(...outline.map(p => proj(f, p)));
  const along1 = Math.max(...outline.map(p => proj(f, p)));
  const crossLow = Math.min(...outline.map(p => cross(f, p)));
  const crossHigh = Math.max(...outline.map(p => cross(f, p)));
  for (const c of strip) {
    const a = proj(f, c), cr = cross(f, c);
    assert.ok(a >= along0 - 1e-6 && a <= along1 + 1e-6, `strip corner along inside outline: ${a}`);
    assert.ok(cr >= crossLow - 1e-6 && cr <= crossHigh + 1e-6, `strip corner cross inside outline: ${cr}`);
  }
});

test('airfieldShape: the STAND point lies inside the outline', () => {
  const { outline } = airfieldShape(RUNWAY, STAND, AIRFIELD_PAD);
  const f = frame(RUNWAY);
  const along0 = Math.min(...outline.map(p => proj(f, p)));
  const along1 = Math.max(...outline.map(p => proj(f, p)));
  const crossLow = Math.min(...outline.map(p => cross(f, p)));
  const crossHigh = Math.max(...outline.map(p => cross(f, p)));
  const sp = [STAND.x, STAND.z];
  const a = proj(f, sp), cr = cross(f, sp);
  assert.ok(a >= along0 - 1e-6 && a <= along1 + 1e-6, `STAND along inside outline: ${a}`);
  assert.ok(cr >= crossLow - 1e-6 && cr <= crossHigh + 1e-6, `STAND cross inside outline: ${cr}`);
});

test('airfieldShape: outline is the strip grown by pad m on all sides, so its extent along the axis is length + 80', () => {
  const { outline } = airfieldShape(RUNWAY, STAND, AIRFIELD_PAD);
  const f = frame(RUNWAY);
  const along0 = Math.min(...outline.map(p => proj(f, p)));
  const along1 = Math.max(...outline.map(p => proj(f, p)));
  close(along0, -AIRFIELD_PAD, 1e-6, 'outline starts pad m before a');
  close(along1, f.len + AIRFIELD_PAD, 1e-6, 'outline ends pad m after b');
  close(along1 - along0, f.len + 2 * AIRFIELD_PAD, 1e-6, 'along extent = length + 80');
});

test('airfieldShape: label is a point outside the strip rectangle and within 120 m of the strip centre', () => {
  const { strip, label } = airfieldShape(RUNWAY, STAND, AIRFIELD_PAD);
  assert.equal(label.length, 2, 'label is [x, z]');
  const f = frame(RUNWAY);
  const centre = [f.ax + f.ux * f.len / 2, f.az + f.uz * f.len / 2];
  const dist = Math.hypot(label[0] - centre[0], label[1] - centre[1]);
  assert.ok(dist <= 120, `label within 120 m of the strip centre: ${dist}`);
  // outside the strip rectangle: the strip spans |cross| <= width/2 and along in [0, len]
  const la = proj(f, label), lc = cross(f, label);
  assert.ok(Math.abs(lc) > RUNWAY.width / 2, `label off the strip cross axis: ${lc}`);
  assert.ok(la >= 0 && la <= f.len, `label alongside the strip (along in [0, len]): ${la}`);
});

test('airfieldShape: throws a clear error when a and b coincide', () => {
  const zero = { a: [0, 0], b: [0, 0], width: 30 };
  assert.throws(() => airfieldShape(zero, { x: 0, z: 0 }, 40), /runway|coincid/i);
});
