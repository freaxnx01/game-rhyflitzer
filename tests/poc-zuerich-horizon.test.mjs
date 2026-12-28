// #1657 Task 5: the horizon's pure geometry and haze -- the ring bands and the Alps curtains as buffer arrays, the
// per-vertex scale towards the camera, the depth window behind every world fragment, the ring's own haze and colour.
// The real data/horizon.zhr checks skip (with a note) until the built file lands on the branch (Task 4, agent-jobs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseZhr, encodeZhr } from '../poc/webgpu-zuerich/js/zuerich-horizon-data.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import {
  HORIZON, CLASS_TINTS, CURTAIN_TINTS, ringGeometry, curtainGeometry,
  horizonScale, horizonDepth, horizonHaze, hazeStart, horizonColour, hazeExpression, sceneFog, sceneFogExpression
} from '../poc/webgpu-zuerich/js/zuerich-horizon.js';

const rgbOf = (hex) => {
  const c = hex.replace('#', '');
  return [0, 1, 2].map((k) => parseInt(c.slice(k * 2, k * 2 + 2), 16) / 255);
};

function bandZhr({ w = 4, h = 4, step = 50, x0 = 0, z0 = 0, hole = [-1, -1, -1, -1], nanAt = [], classes = [] }) {
  const heights = Float32Array.from({ length: w * h }, (_, k) => (nanAt.includes(k) ? NaN : 10 + k));
  const cls = new Uint8Array(w * h);
  classes.forEach(([k, c]) => { cls[k] = c; });
  return parseZhr(encodeZhr({
    base: 392, q: 0.1, hole: [-1, -1, -1, -1],
    bands: [{ x0, z0, w, h, step, off: 0, hole, heights, classes: cls }],
    ridges: { layers: 0, az: 1, from: 25000, to: 120000, points: new Float32Array(0) }
  }));
}

test('ringGeometry_skipsQuadsWithNoSampleCorner', () => {
  const zhr = bandZhr({ nanAt: [5] });   // 4 x 4 grid, one no-sample cell
  const [band] = ringGeometry(zhr, rgbOf);
  assert.equal(band.position.length, 4 * 4 * 3, 'every sample stays a vertex');
  // 3 x 3 cells, the four around sample 5 dropped: 9 - 4 = 5 quads
  assert.equal(band.tris, 10);
  assert.equal(band.index.length, 10 * 3);
  for (const at of band.index) assert.ok(Number.isFinite(band.position[at * 3 + 1]), `index ${at} reaches a finite vertex`);
});

test('ringGeometry_waterClass_tintIsWater', () => {
  const zhr = bandZhr({ classes: [[6, 2]] });   // sample 6 of the 4 x 4 grid is water
  const [band] = ringGeometry(zhr, rgbOf);
  const want = rgbOf(CLASS_TINTS[2]);
  assert.deepEqual(Array.from(band.tint.slice(6 * 3, 6 * 3 + 3)).map((v) => Math.round(v * 255) / 255), want);
  const forest = bandZhr({ classes: [[6, 1]] });
  const got = Array.from(ringGeometry(forest, rgbOf)[0].tint.slice(6 * 3, 6 * 3 + 3));
  const plain = rgbOf(CLASS_TINTS[1]);
  assert.ok(got.every((v, k) => Math.abs(v - plain[k]) <= 0.09), 'the forest tint carries the mottle');
  assert.ok(got.some((v, k) => Math.abs(v - plain[k]) > 1e-6), 'and the mottle actually moved it');
});

// the real file lands on the branch with Task 4 (agent-jobs); until then this check cannot run
const realZhr = fs.existsSync(new URL('../poc/webgpu-zuerich/data/horizon.zhr', import.meta.url));
test('ringGeometry_band0Rim_equalsCoarseEdge', { skip: !realZhr && 'data/horizon.zhr is not built yet (Task 4)' }, () => {
  const zhr = parseZhr(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/horizon.zhr', import.meta.url)));
  const coarse = parseZth(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/coarse.zth', import.meta.url)));
  const band = zhr.bands[0];
  const [hx0, hz0, hx1, hz1] = band.hole;
  let checked = 0;
  let worst = 0;
  for (let j = 0; j < band.h; j++) {
    for (let i = 0; i < band.w; i++) {
      const x = band.x0 + i * band.step;
      const z = band.z0 + j * band.step;
      const onRim = ((x === hx0 || x === hx1) && z >= hz0 && z <= hz1) || ((z === hz0 || z === hz1) && x >= hx0 && x <= hx1);
      if (!onRim) continue;
      worst = Math.max(worst, Math.abs(band.heights[j * band.w + i] - heightAt(coarse, x, z)));
      checked++;
    }
  }
  assert.ok(checked > 500, `${checked} rim samples`);
  // the heights are quantised to q (0.1 m), so a rim sample may sit q/2 off; float32 storage adds a few micrometres on top
  assert.ok(worst <= zhr.q / 2 + 1e-4, `the worst rim sample is ${worst} m off the coarse edge`);
});

function ridgeZhr(points) {
  const az = points.length / 3;
  return parseZhr(encodeZhr({
    base: 392, q: 0.1, hole: [-1, -1, -1, -1],
    bands: [{ x0: 0, z0: 0, w: 2, h: 2, step: 50, off: 0, hole: [-1, -1, -1, -1],
      heights: Float32Array.from([1, 2, 3, 4]), classes: new Uint8Array(4) }],
    ridges: { layers: 1, az, from: 25000, to: 120000, points: Float32Array.from(points) }
  }));
}

test('curtainGeometry_nanRidge_isSkipped', () => {
  // azimuths 0 and 1 carry a ridge, 2 and 3 are NaN: one quad between the two valid neighbours
  const zhr = ridgeZhr([100, 50, -25000, 100, 60, -26000, NaN, NaN, NaN, NaN, NaN, NaN]);
  const curtain = curtainGeometry(zhr, rgbOf);
  assert.equal(curtain.tris, 2);
  assert.equal(curtain.index.length, 6);
  for (const v of curtain.position) assert.ok(Number.isFinite(v), 'no NaN reaches the buffers');
  for (const v of curtain.tint) assert.ok(Number.isFinite(v));
});

test('curtainGeometry_tint_snowAbove2400_rockAbove1800', () => {
  // one layer, three azimuths: the middle one high enough for snow (3000 m a.s.l.), the first rocky (2200 m a.s.l.)
  const rock = 2200 - 392;
  const snow = 3000 - 392;
  const zhr = ridgeZhr([0, rock, -30000, 0, snow, -31000, 0, rock, -32000]);
  const curtain = curtainGeometry(zhr, rgbOf);
  const tops = [0, 2, 4];   // the top vertices come first per azimuth, then the bases
  const snowTint = rgbOf(CURTAIN_TINTS.snow);
  const rockTint = rgbOf(CURTAIN_TINTS.rock);
  const hillTint = rgbOf(CURTAIN_TINTS.hill);
  const close = (got, want) => assert.deepEqual(got.map((v) => Math.round(v * 1000) / 1000), want.map((v) => Math.round(v * 1000) / 1000));
  close(Array.from(curtain.tint.slice(2 * 3, 2 * 3 + 3)), snowTint, 'the 3000 m ridge is snow');
  close(Array.from(curtain.tint.slice(0, 3)), rockTint, 'the 2200 m ridge is rock');
  close(Array.from(curtain.tint.slice(5 * 3, 5 * 3 + 3)), hillTint, 'the curtain base is the hill tint');
});

test('horizonScale_far_keepsWithin5700m', () => {
  for (const d of [1e3, 6e3, 3e4, 1.2e5]) {
    assert.ok(d * horizonScale(d) <= 5700 + 1e-6, `d ${d} draws at ${d * horizonScale(d)} m`);
  }
  assert.equal(horizonScale(1e3), 0.2, 'everything within 28.5 km is drawn at a uniform fifth');
});

test('ringDepth_monotonicInDistance', () => {
  let previous = 0;
  for (let d = 100; d <= 130000; d += 997) {
    const depth = horizonDepth(d);
    assert.ok(depth >= 0.999 && depth <= 1, `depth ${depth} at ${d} m`);
    assert.ok(depth > previous, `depth ${depth} at ${d} m is not past ${previous}`);
    previous = depth;
  }
  assert.equal(horizonDepth(2e5), horizonDepth(130000), 'beyond 130 km the depth saturates');
});

test('horizonHaze_ringAtFogHalfDistance_isMin', () => {
  const d0 = hazeStart(0.0004);
  assert.ok(Math.abs(d0 - Math.sqrt(Math.log(2)) / 0.0004) < 1e-9, `haze starts at ${d0} m`);
  const haze = horizonHaze(d0, 400, { fogDensity: 0.0004, kind: 'ring' });
  assert.ok(Math.abs(haze - HORIZON.hazeMin) < 1e-9, `haze ${haze}`);
  assert.equal(horizonHaze(d0, 0, { fogDensity: 0.0004, kind: 'ring' }), haze, 'no valley term: low ground is hazed like high ground');
});

test('horizonHaze_curtainAt70km_below0p92', () => {
  const haze = horizonHaze(70000, 2600, { fogDensity: 0.0004, kind: 'curtain' });
  assert.ok(haze >= HORIZON.hazeMin && haze < 0.92, `curtain haze ${haze}`);
  const low = horizonHaze(70000, 0, { fogDensity: 0.0004, kind: 'curtain' });
  assert.equal(low, haze, 'the curtains carry no valley term');
});

// PR#2653 review: the shader transcribed the haze with exp(+x), so it fell below 0 far out (35 % of band 1 at -2 to
// -6 from the air) and painted the far ring and the curtains black. The shader now builds the very expression these
// tests run, over TSL ops instead of numbers.
const NUMBER_OPS = {
  num: (v) => v, add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b,
  exp: Math.exp, min: Math.min, max: Math.max
};

test('hazeExpression_numberOps_isHorizonHaze_andStaysIn0to1', () => {
  const start = hazeStart(0.0004);
  for (const d of [500, 1156, 6000, 25000, 38000, 70000, 130000]) {
    for (const y of [-20, 0, 200, 900]) {
      for (const [kind, curtain] of [['ring', 0], ['curtain', 1]]) {
        const haze = hazeExpression(NUMBER_OPS, d, y, start, curtain);
        assert.ok(Math.abs(haze - horizonHaze(d, y, { fogDensity: 0.0004, kind })) < 1e-12, `${kind} d ${d} y ${y}`);
        assert.ok(haze >= HORIZON.hazeMin && haze <= 1, `${kind} haze ${haze} at d ${d} y ${y}`);
      }
    }
  }
});

test('sceneFog_isTheAerialFog_halfAtHazeStart_goneInRain', () => {
  assert.ok(Math.abs(sceneFog(hazeStart(0.0004), 0.0004) - 0.5) < 1e-9, 'half where the scene fog is half');
  assert.equal(sceneFog(0, 0.0004), 0);
  assert.equal(sceneFogExpression(NUMBER_OPS, 3000, 0.0003), sceneFog(3000, 0.0003));
  // midday in the rain: the Albis 5 km off is as gone as the city in front of it, where its own haze left it dark
  const rain = 0.0003 * 2.4;
  assert.ok(sceneFog(5000, rain) > 0.99, `scene fog ${sceneFog(5000, rain)}`);
  assert.ok(horizonHaze(5000, 400, { fogDensity: rain, kind: 'ring' }) < 0.5, "the ring's own haze is far thinner");
});

test('horizonMesh_hazeNode_isTheTestedExpression', () => {
  const source = fs.readFileSync(new URL('../poc/webgpu-zuerich/js/zuerich-horizon-mesh.js', import.meta.url), 'utf8');
  assert.match(source, /hazeExpression\(/, 'the colour node builds its haze with hazeExpression');
  assert.doesNotMatch(source, /HORIZON\.hazeLen/, 'no second transcription of the haze constants');
});

test('horizonColour_nightPreset_darkerThanGolden', () => {
  const hex = (h) => rgbOf('#' + h.toString(16).padStart(6, '0'));
  const tint = rgbOf(CLASS_TINTS[1]);
  const golden = horizonColour(tint, 1, 0.7, hex(0xdcc5ae), hex(0xebd1b5), 1);
  const midnight = horizonColour(tint, 1, 0.7, hex(0x0c1424), hex(0x182640), 0.30 / 0.54);
  for (const k of [0, 1, 2]) {
    assert.ok(midnight[k] < golden[k], `channel ${k}: night ${midnight[k]} is not darker than golden ${golden[k]}`);
  }
  assert.ok(horizonColour(tint, 1, 0, hex(0xdcc5ae), hex(0xebd1b5), 1).every((v, k) => Math.abs(v - tint[k]) < 1e-9),
    'without haze the lit tint shows');
});
