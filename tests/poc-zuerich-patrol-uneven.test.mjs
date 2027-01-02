// #2746: the patrol's uneven-road measures (js/zuerich-patrol-uneven.js) on drawn ribbons: the edge gap of the ground grid (#2735)
// and the bump along a ribbon. Synthetic ribbons here; the two spots of #2726 (Central, Wasserwerkstrasse) are cut from the real
// frame in poc-zuerich-patrol-uneven-spots.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadRibbon, ribbonStrips } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { createRibbonField, mergePlaces, edgeSamples, edgeFindings, lineHeights, bumpSamples, overlapSamples } from '../poc/webgpu-zuerich/js/zuerich-patrol-uneven.js';

// A drawn ribbon of `pts` ({ positions, indices, parts: [{ id, from, to }] }), every vertex lifted to `lift(x, z)`.
function drawn(roads, lift) {
  const out = { positions: [], indices: [], parts: [] };
  for (const { id, pts, w } of roads) {
    const ribbon = roadRibbon(pts, w, ribbonStrips(w));
    const base = out.positions.length / 3;
    for (let v = 0; v < ribbon.positions.length; v += 3) out.positions.push(ribbon.positions[v], lift(ribbon.positions[v], ribbon.positions[v + 2], id), ribbon.positions[v + 2]);
    for (const index of ribbon.indices) out.indices.push(base + index);
    out.parts.push({ id, from: base, to: out.positions.length / 3 });
  }
  return { positions: Float32Array.from(out.positions), indices: Uint32Array.from(out.indices), parts: out.parts };
}

const fieldOf = (ribbon) => {
  const tags = new Map();
  const field = createRibbonField().add(ribbon, (part) => tags.get(part.id) ?? tags.set(part.id, { id: part.id }).get(part.id));
  return { field, tag: (id) => tags.get(id) };
};
const flatView = (ground = () => 0, roadAt = () => false) => ({ ground, beside: (x, z) => ground(x, z), onRoad: roadAt });
const ROAD = { id: 1, pts: [[0, 0], [40, 0]], w: 6 };

test('createRibbonField_twoParts_topAtIsTheHighestAndHeightsAtListsBoth', () => {
  const { field, tag } = fieldOf(drawn([ROAD, { id: 2, pts: [[20, -10], [20, 10]], w: 6 }], (x, z, id) => (id === 1 ? 1 : 1.5)));
  assert.ok(Math.abs(field.topAt(20, 0) - 1.5) < 1e-6, 'the higher ribbon wins at a crossing');
  assert.ok(Math.abs(field.topAt(20, 0, tag(1)) - 1) < 1e-6, 'a tag asks one ribbon only');
  assert.deepEqual(field.heightsAt(20, 0).map((h) => h.y.toFixed(1)).sort(), ['1.0', '1.5']);
  assert.ok(Number.isNaN(field.topAt(20, 30)), 'no ribbon, no height');
});

test('createRibbonField_pointInSeveralTriangles_aMissNeverHidesAHit', () => {
  // the cell holds many triangles; a triangle that does not hold the point must not wipe out the one that does
  const { field, tag } = fieldOf(drawn([ROAD], () => 2));
  for (let x = 1; x < 39; x += 0.7) assert.ok(Math.abs(field.topAt(x, 1.1, tag(1)) - 2) < 1e-6, `x ${x}`);
});

test('mergePlaces_samplesOfOneDefect_areOnePlaceAtTheWorstSample', () => {
  const places = mergePlaces([{ x: 0, z: 0, value: 0.4 }, { x: 3, z: 0, value: -0.9 }, { x: 6, z: 1, value: 0.5 }, { x: 40, z: 0, value: 0.35 }]);
  assert.deepEqual(places.map((p) => p.value), [-0.9, 0.35]);
});

test('edgeSamples_ribbonOnTheGround_noEdgeStandsOverIt', () => {
  const { field, tag } = fieldOf(drawn([ROAD], () => 0.06));
  const samples = edgeSamples(field, tag(1), flatView());
  assert.ok(samples.length > 100, `${samples.length} edge samples`);
  for (const s of samples) assert.ok(Math.abs(s.gap - 0.06) < 1e-6, `${s.x}, ${s.z}: ${s.gap}`);
  assert.deepEqual(edgeFindings(field, tag(1), flatView(), 0.3), []);
});

test('edgeFindings_ribbonStandingOverTheGroundBesideIt_oneFindingAtItsWorstPlace', () => {
  // the ribbon's east end lies 0.9 m over the ground: its two edges float there
  const { field, tag } = fieldOf(drawn([ROAD], (x) => (x > 30 ? 0.06 + 0.09 * (x - 30) : 0.06)));
  const found = edgeFindings(field, tag(1), flatView(), 0.3);
  assert.equal(found.length, 1, 'both edges and every sample along the climb are one place');
  assert.ok(found[0].value > 0.8 && found[0].x > 38, `worst at ${found[0].x}: ${found[0].value}`);
});

test('edgeFindings_groundStandingOverTheEdgeBesideARibbonOnItsOwnGround_isABankNotADefect', () => {
  // a bank or a wall beside the road: the grid shows a gap of -1 m, but the ribbon lies on the ground under it (#2746 pictures)
  const { field, tag } = fieldOf(drawn([ROAD], () => 0.06));
  assert.deepEqual(edgeFindings(field, tag(1), flatView((x, z) => (Math.abs(z) > 3 ? 1 : 0)), 0.3), []);
});

test('edgeFindings_ribbonLyingUnderTheGround_isATrenchNotADefect', () => {
  const { field, tag } = fieldOf(drawn([ROAD], () => -1));
  assert.deepEqual(edgeFindings(field, tag(1), flatView(() => 0), 0.3), []);
});

test('edgeFindings_edgeAnExcuseCovers_isNotMeasured', () => {
  const { field, tag } = fieldOf(drawn([ROAD], () => 1));
  const view = { ...flatView(() => 0), excused: () => true };
  assert.deepEqual(edgeFindings(field, tag(1), view, 0.3), []);
});

test('edgeFindings_edgeInsideAnotherRoad_isNotAnEdge', () => {
  // a side road runs into ROAD at x 20: where it joins, ROAD's edge borders the side road's ribbon, not the ground
  const roads = [ROAD, { id: 2, pts: [[20, 0], [20, 20]], w: 6 }];
  const { field, tag } = fieldOf(drawn(roads, () => 0.06));
  const view = flatView((x, z) => (Math.abs(x - 20) < 3 && z > 2 ? 5 : 0));
  assert.deepEqual(edgeFindings(field, tag(1), view, 0.3), [], 'the high ground lies beyond the side road, which is drawn there');
});

test('edgeSamples_ribbonOfAnotherRoadNotLoaded_aRoadIndexAnswersOnRoad', () => {
  const { field, tag } = fieldOf(drawn([ROAD], () => 0.06));
  const covered = edgeSamples(field, tag(1), flatView((x, z) => (z > 2.5 ? 4 : 0), (x, z) => z > 2.5 && z < 9));
  assert.ok(covered.every((s) => s.z < 0 || Math.abs(s.gap) < 0.5), 'beside a road known to the view there is no edge');
});

test('bumpSamples_crestOnALevelRoad_isItsHeightOverTheChord', () => {
  const { field, tag } = fieldOf(drawn([ROAD], (x) => 0.06 + Math.max(0, 0.6 - 0.2 * Math.abs(x - 20))));
  const bumps = bumpSamples(lineHeights(ROAD.pts, field, tag(1)));
  const worst = bumps.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
  assert.ok(Math.abs(worst.x - 20) <= 2 && worst.value > 0.4, `crest ${worst.value} at ${worst.x}`);
});

test('bumpSamples_steepButStraightStreet_hasNoBump', () => {
  const { field, tag } = fieldOf(drawn([ROAD], (x) => 0.06 + 0.15 * x));
  for (const b of bumpSamples(lineHeights(ROAD.pts, field, tag(1)))) assert.ok(Math.abs(b.value) < 0.02, `${b.x}: ${b.value}`);
});

test('overlapSamples_twoRibbonsAtOnePlace_giveTheirHeightDifference', () => {
  const { field, tag } = fieldOf(drawn([ROAD, { id: 2, pts: [[20, -10], [20, 10]], w: 6 }], (x, z, id) => (id === 1 ? 0.06 : 0.66)));
  const mine = overlapSamples(field, tag(2));
  assert.ok(mine.length > 0 && mine.every((s) => Math.abs(s.value - 0.6) < 1e-4 && s.other === tag(1)), JSON.stringify(mine.slice(0, 2)));
  assert.deepEqual(overlapSamples(field, tag(1)).map((s) => Math.round(s.value * 10)), mine.length ? overlapSamples(field, tag(1)).map(() => -6) : []);
});
