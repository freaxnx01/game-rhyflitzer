// #1629: the Super Cub's shape tables and the fuselage loft. Pure module (node cannot import three.js, the importmap is
// browser-only), so the look is asserted here on the numbers and the triangle soup; planemesh.js only turns them into geometry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAINT, SECTIONS, STRIPE, FIN, WING, TAILPLANE, sectionAt, stripeAt, loftFuselage } from '../cubshape.js';
import { PLANE, CUB } from '../plane.js';

const channels = (hex) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255];
const round3 = (v) => Math.round(v * 1000) / 1000;

test('sectionAt_noseAndTail_taperAwayFromTheCabin', () => {
  assert.ok(sectionAt(-4.8).hw < sectionAt(-1).hw / 4, 'the tail post is a quarter of the cabin width');
  assert.ok(sectionAt(2).hw < sectionAt(-1).hw, 'the cowling is narrower than the cabin');
});

test('stripeAt_everyXAlongTheFuselage_staysInsideTheSection', () => {
  for (let x = 2; x >= -4.8; x -= 0.1) {
    const s = sectionAt(x), stripe = stripeAt(x);
    assert.ok(stripe.lo > s.y0 + 0.02, `x ${round3(x)}: lo ${stripe.lo} over the belly ${s.y0}`);
    assert.ok(stripe.hi < s.y1 - 0.02, `x ${round3(x)}: hi ${stripe.hi} under the deck ${s.y1}`);
  }
});

test('FIN_tall_standsOverTheDeckAndUnderTheWingAtRest', () => {
  const top = Math.max(...FIN.map(p => p[1]));
  assert.equal(top, 2.74);
  assert.ok(top >= sectionAt(-3.75).y1 + 1.1, 'at least 1.1 m of fin over the deck');
  const rest = -4.85 * Math.sin(PLANE.groundPitch) + 2.74 * Math.cos(PLANE.groundPitch);
  assert.ok(Math.abs(rest - 1.77) <= 0.05, `fin top at rest ${rest}`);
  assert.ok(rest < CUB.wingY, 'the fin stays under the wing, like the real aeroplane');
});

test('loftFuselage_triangleSoup_isYellowWithOneBlackStripe', () => {
  const { position, color } = loftFuselage();
  assert.equal(position.length % 9, 0, 'whole triangles');
  assert.equal(color.length, position.length);
  const triples = new Set();
  for (let i = 0; i < color.length; i += 3) triples.add([color[i], color[i + 1], color[i + 2]].map(round3).join(','));
  assert.deepEqual([...triples].sort(), [channels(PAINT.yellow), channels(PAINT.black)].map(c => c.map(round3).join(',')).sort());
  const paints = [];
  for (let i = 0; i < color.length; i += 9) paints.push([color[i], color[i + 1], color[i + 2]].map(round3).join(','));
  const black = paints.filter(p => p === channels(PAINT.black).map(round3).join(',')).length;
  assert.ok(black > 0, 'the lightning stripe is painted');
  assert.ok(paints.length - black > black, 'more yellow than black');
});

test('loftFuselage_everyVertex_insideTheSectionTable', () => {
  const { position } = loftFuselage();
  for (let i = 0; i < position.length; i += 3) {
    const [x, y, z] = [position[i], position[i + 1], position[i + 2]];
    assert.ok(x >= -4.8 - 1e-9 && x <= 2 + 1e-9, `x ${x}`);
    assert.ok(y >= 0.86 - 1e-9 && y <= 1.78 + 1e-9, `y ${y}`);
    assert.ok(Math.abs(z) <= 0.38 + 1e-9, `z ${z}`);
  }
});

// the loft is a closed hull, so its signed volume is positive exactly when every triangle faces outwards --
// the one check that catches a mirrored side or a flipped cap, which computeVertexNormals would then light inside out
test('loftFuselage_closedHull_everyTriangleFacesOutwards', () => {
  const p = loftFuselage().position;
  let volume = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [a, b, c] = [p.slice(i, i + 3), p.slice(i + 3, i + 6), p.slice(i + 6, i + 9)];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  assert.ok(volume > 1 && volume < 5, `a fuselage-sized positive volume, got ${volume}`);
});

test('PAINT_cubColours_noCreamOrRedLeftOver', () => {
  assert.equal(PAINT.yellow, 0xf5c518);
  assert.equal(PAINT.black, 0x15161a);
  assert.ok(!('cream' in PAINT) && !('red' in PAINT), 'the #1430 cream and red are gone');
});

test('WING_and_TAILPLANE_sizes_matchTheSpec', () => {
  assert.deepEqual(WING, { x0: -1.1, x1: 0.5, t: 0.18, tip: 0.8, tipChord: 1.0 });
  assert.deepEqual(TAILPLANE, { root: [-5.05, -3.95], tip: [-4.9, -4.1], halfSpan: 1.6, y0: 1.46, y1: 1.52 });
  assert.ok(WING.x1 - WING.x0 > WING.tipChord, 'the tip chord is shorter than the root chord');
  assert.ok(TAILPLANE.halfSpan * 2 < CUB.span / 2, 'the tailplane is well inside the wing span');
});
