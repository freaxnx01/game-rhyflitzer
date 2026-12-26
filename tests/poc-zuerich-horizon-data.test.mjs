// #1657 Task 2: ZHR1, the horizon ring file -- two height bands with land-use classes plus Alps ridge points, as
// encodeZhr/parseZhr write and read it, and the two sampling helpers the mesh build and the checks read it with.
// The synthetic mirrors the real band relationship: band 1's hole is band 0's box shrunk, so band 0's rim strip is
// the only place band 0 can miss a sample and band 1 can still answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeZhr, parseZhr, ringHeightAt, ringClassAt } from '../poc/webgpu-zuerich/js/zuerich-horizon-data.js';

// Band 0: 7 x 7 at 50 m over x -200..100, z -100..200, hole [-75, -25, 25, 75] (cells strictly inside are no-sample,
// the hole's edge line is the rim and keeps its samples). Band 1: 9 x 13 at 100 m over x -400..400, z -300..900,
// hole [-150, -50, 50, 150] -- band 0's box shrunk by 50 on every side. Band 0 answers 100-ish, band 1 50-ish.
function sampleZhr() {
  const b0 = { x0: -200, z0: -100, w: 7, h: 7, step: 50, hole: [-75, -25, 25, 75] };
  const b1 = { x0: -400, z0: -300, w: 9, h: 13, step: 100, hole: [-150, -50, 50, 150] };
  const inHole = (band, x, z) => band.hole[0] < x && x < band.hole[2] && band.hole[1] < z && z < band.hole[3];
  const heights = (band, f) => Float32Array.from({ length: band.w * band.h }, (_, k) => {
    const x = band.x0 + (k % band.w) * band.step;
    const z = band.z0 + Math.floor(k / band.w) * band.step;
    return inHole(band, x, z) ? NaN : f(x, z);
  });
  const classes0 = new Uint8Array(b0.w * b0.h);
  classes0[6 * b0.w + 6] = 2;   // water at the south-east corner node (100, 200)
  const points = new Float32Array(2 * 4 * 3).fill(NaN);
  points.set([25000, 300, 0, -26000, 280, 3000, 0, 260, 5000], 3);   // layer 0, azimuths 1..3
  return {
    base: 392, q: 0.1, hole: b0.hole,
    bands: [
      { ...b0, off: 0, heights: heights(b0, (x, z) => 100 + (x + 200) / 5 + (z + 100) / 50), classes: classes0 },
      { ...b1, off: 0, heights: heights(b1, (x) => 50 + (x + 400) / 8), classes: new Uint8Array(b1.w * b1.h) }
    ],
    ridges: { layers: 2, az: 4, from: 25000, to: 120000, points }
  };
}

test('encodeParse_roundTrip_heightsWithin5cm_classesExact_ridgesExact', () => {
  const want = sampleZhr();
  const zhr = parseZhr(encodeZhr(want));
  assert.equal(zhr.base, 392);
  assert.equal(zhr.q, 0.1);
  assert.deepEqual(zhr.hole, want.hole);
  assert.equal(zhr.bands.length, 2);
  for (let b = 0; b < 2; b++) {
    const got = zhr.bands[b];
    assert.deepEqual([got.w, got.h, got.step, got.x0, got.z0, got.hole],
      [want.bands[b].w, want.bands[b].h, want.bands[b].step, want.bands[b].x0, want.bands[b].z0, want.bands[b].hole]);
    assert.deepEqual(Array.from(got.classes), Array.from(want.bands[b].classes));
    for (let k = 0; k < want.bands[b].heights.length; k++) {
      const h = want.bands[b].heights[k];
      if (Number.isNaN(h)) assert.ok(Number.isNaN(got.heights[k]), `band ${b} sample ${k} stays no-sample`);
      else assert.ok(Math.abs(got.heights[k] - h) <= 0.05 + 1e-9, `band ${b} sample ${k}: ${got.heights[k]} vs ${h}`);
    }
  }
  assert.deepEqual({ ...zhr.ridges, points: null }, { ...want.ridges, points: null });
  for (let k = 0; k < want.ridges.points.length; k++) {
    if (Number.isNaN(want.ridges.points[k])) assert.ok(Number.isNaN(zhr.ridges.points[k]), `ridge ${k} stays NaN`);
    else assert.equal(zhr.ridges.points[k], want.ridges.points[k], `ridge ${k}`);
  }
});

test('parseZhr_badMagic_failsWithMagic', () => {
  const buf = new Uint8Array(encodeZhr(sampleZhr()));
  buf.set([90, 84, 72, 49], 0);   // 'ZTH1'
  assert.throws(() => parseZhr(buf), /magic/);
});

test('parseZhr_headerNotMultipleOf4_failsWithHeaderLength', () => {
  const buf = new Uint8Array(encodeZhr(sampleZhr()));
  const view = new DataView(buf.buffer);
  view.setUint32(4, view.getUint32(4) + 1, true);   // one byte past the padded header
  assert.throws(() => parseZhr(buf), /header length/);
});

test('parseZhr_truncated_failsWithLength', () => {
  const buf = encodeZhr(sampleZhr());
  assert.throws(() => parseZhr(buf.slice(0, buf.byteLength - 1)), /length/);
});

test('parseZhr_noSample_isNaN', () => {
  const zhr = sampleZhr();
  zhr.bands[0].heights[0] = NaN;   // (-200, -100), band 0's own corner
  const parsed = parseZhr(encodeZhr(zhr));
  assert.ok(Number.isNaN(parsed.bands[0].heights[0]));
  assert.equal(parsed.bands[0].classes[0], 0);
});

test('ringHeightAt_insideBand0_usesBand0', () => {
  const zhr = parseZhr(encodeZhr(sampleZhr()));
  // (-125, -75): band 0 answers 100 + 75/5 + 25/50 = 115.5; band 1 would answer 84.4
  const h = ringHeightAt(zhr, -125, -75);
  assert.ok(Math.abs(h - 115.5) <= 0.05 + 1e-9, `band 0 height ${h}`);
});

test('ringHeightAt_beyondBand0_usesBand1', () => {
  const zhr = parseZhr(encodeZhr(sampleZhr()));
  // (300, 400) lies past band 0's box; band 1 answers 50 + 700/8 = 137.5
  const h = ringHeightAt(zhr, 300, 400);
  assert.ok(Math.abs(h - 137.5) <= 0.05 + 1e-9, `band 1 height ${h}`);
});

test('ringHeightAt_inBand0Hole_fallsToNaN', () => {
  const zhr = parseZhr(encodeZhr(sampleZhr()));
  // (-25, 25) is strictly inside both holes: band 0's bilinear corners are all no-sample, band 1's too -- band 1's
  // hole covers what band 0 draws, so under band 0's box the fallback is NaN by design
  assert.ok(Number.isNaN(ringHeightAt(zhr, -25, 25)));
});

test('ringHeightAt_outside_isNaN', () => {
  const zhr = parseZhr(encodeZhr(sampleZhr()));
  assert.ok(Number.isNaN(ringHeightAt(zhr, 10000, 10000)));
});

test('ringClassAt_waterCell_isTwo', () => {
  const zhr = parseZhr(encodeZhr(sampleZhr()));
  assert.equal(ringClassAt(zhr, 100, 200), 2);
});

test('ringClassAt_outside_isMinusOne', () => {
  const zhr = parseZhr(encodeZhr(sampleZhr()));
  assert.equal(ringClassAt(zhr, 10000, 10000), -1);
  assert.equal(ringClassAt(zhr, -25, 25), -1, 'a no-sample cell (inside the holes) has no class');
});
