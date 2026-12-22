// PoC Zürich (#1902): the zebra crossings of one tile -- the stripes as one `crossing-stripes` mesh, one quad per
// stripe, on the same ground the road ribbon lies on plus 0.10 m (the ribbon's own 0.06 m lift and 0.04 m over it).
// three.js is not installed in node: tiny fakes through the `lib` argument, and a stub material cache that never
// calls the factories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCrossingIndex } from '../poc/webgpu-zuerich/js/zuerich-crossing-marks.js';
import { crossingTileSteps, ribbonCellSteps, addBarOnRibbon, ribbonHasTriangleAt, CELL, ROAD_LIFT, MARK_LIFT } from '../poc/webgpu-zuerich/js/zuerich-crossing-mesh.js';
import { CROSSING_PAINT, MARKING_COLOURS, crossingPaintResponse, greenPerRedLimit } from '../poc/webgpu-zuerich/js/zuerich-marking-colours.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeVertexNormals() {}
  computeBoundingSphere() {}
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = { THREE: { Group: FakeGroup, Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute }, tsl: {} };
const stubCache = () => ({ get: (key, layer) => ({ key, layer }) });

const finish = (steps) => {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

// the stripes sample this: the far corner of a crossing lies 0.01 m higher than the near one
const groundAt = (x, z) => 3 + x * 0.01 + z * 0.001;
const LIFT = 0.1;   // the ribbon's 0.06 m plus the stripes' 0.04 m over it
const BOX = { x0: 0, x1: 20, z0: 0, z1: 20 };
const CROSSING = [10, 5, 0, 7, 0];   // deg 0: along +x, so the six stripes lie at z 2.25 ... 7.75
const build = (index) => finish(crossingTileSteps(index, BOX, groundAt, stubCache(), 7, fakeLib));

const vertices = (mesh) => {
  const array = mesh.geometry.getAttribute('position').array;
  return Array.from({ length: array.length / 3 }, (_, k) => [array[k * 3], array[k * 3 + 1], array[k * 3 + 2]]);
};

test('crossingTileSteps_withoutCrossings_isNull', () => {
  assert.equal(build(createCrossingIndex([[-100, -100, 0, 7, 0]])), null);
  assert.equal(finish(crossingTileSteps(createCrossingIndex(), BOX, groundAt, stubCache(), 7, fakeLib)), null);
});

test('crossingTileSteps_buildsOneStripesMeshOnTheCrossingMaterial', () => {
  const group = build(createCrossingIndex([CROSSING]));
  assert.equal(group.name, 'crossings');
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['crossing-stripes']);
  const mesh = group.children[0];
  assert.deepEqual(mesh.material, { key: 'crossing', layer: 'detail' });
  assert.equal(mesh.receiveShadow, true);
  assert.equal(mesh.castShadow, false);
  const cell = mesh.geometry.getAttribute('tileCell');
  assert.equal(cell.count, mesh.geometry.getAttribute('position').count);
  assert.ok(cell.array.every((value) => value === 7));
});

test('crossingTileSteps_oneQuadPerStripe_overTheGroundPlusTheLifts', () => {
  const mesh = build(createCrossingIndex([CROSSING])).children[0];
  const verts = vertices(mesh);
  assert.equal(verts.length, 6 * 4, 'six stripes of one crossing, four corners each');
  assert.equal(mesh.geometry.index.array.length, 6 * 6, 'two triangles per stripe');
  for (const [x, y, z] of verts) {
    assert.ok(Math.abs(y - (groundAt(x, z) + LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies ${y - groundAt(x, z)} m over the ground`);
    assert.ok(x >= 8.5 - 1e-9 && x <= 11.5 + 1e-9, `a corner at x ${x} leaves the 3 m crossing`);
    assert.ok(z >= 5 - 2.75 - 1e-9 && z <= 5 + 2.75 + 1e-9, `a corner at z ${z} leaves the road`);
  }
});

// the stripe quads face up: over a cutting floor the stripes lie level on it, like the ribbon
test('crossingTileSteps_quadsFaceUp', () => {
  const mesh = build(createCrossingIndex([[10, 5, 90, 9, 1]])).children[0];
  const positions = mesh.geometry.getAttribute('position').array;
  const indices = mesh.geometry.index.array;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    const up = (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a])
      - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
    assert.ok(up > 0, `triangle ${t / 3} faces down`);
  }
});

// the streamer builds a tile in steps bounded by counted work: a tile of many crossings yields between batches
test('crossingTileSteps_manyCrossings_yieldsBetweenBoundedSteps', () => {
  const crossings = Array.from({ length: 500 }, (_, k) => [k * 0.01, k * 0.01, 0, 7, 0]);
  const steps = crossingTileSteps(createCrossingIndex(crossings), BOX, groundAt, stubCache(), 3, fakeLib);
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) break;
    yields++;
  }
  assert.ok(yields >= 1, `${yields} yields for 500 crossings`);
  assert.equal(finish(crossingTileSteps(createCrossingIndex([CROSSING]), BOX, groundAt, stubCache(), 3, fakeLib)) && 1, 1);
  const one = crossingTileSteps(createCrossingIndex([CROSSING]), BOX, groundAt, stubCache(), 3, fakeLib);
  let small = 0;
  for (;;) { const step = one.next(); if (step.done) break; small++; }
  assert.equal(small, 0, 'one crossing is one step');
});

// #1902 v2: the stripes lie on the road surface as it is drawn, not on the ground under it. The ribbon is a plane over each
// cross-section's edge samples, so over a dip it lies a chord above the ground (up to 0.17 m at Löwenplatz, 269.4/445.0), and
// at a bridgehead the deck piece runs over the bank (Rudolf-Brun-Brücke, 20.9/-270.8: the deck 1 m over the ground there).
// A ribbon here: one flat quad over the whole box at `y` (wound up), as the roads stage hands its plain surface on.
const sheet = (y, box = BOX) => ({
  positions: [box.x0, y, box.z0, box.x0, y, box.z1, box.x1, y, box.z1, box.x1, y, box.z0],
  indices: [0, 1, 2, 0, 2, 3]
});
const layered = (...sheets) => sheets.reduce((out, part) => {
  const base = out.positions.length / 3;
  return { positions: [...out.positions, ...part.positions], indices: [...out.indices, ...part.indices.map((k) => base + k)] };
}, { positions: [], indices: [] });
const MARK = 0.04;
const buildOver = (ribbon, crossing = CROSSING) =>
  finish(crossingTileSteps(createCrossingIndex([crossing]), BOX, groundAt, stubCache(), 7, fakeLib, ribbon)).children[0];

test('crossingTileSteps_ribbonAChordAboveTheGround_liesOverTheDrawnRibbon', () => {
  for (const [x, y, z] of vertices(buildOver(sheet(3.25)))) {
    assert.ok(Math.abs(y - (3.25 + MARK)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not ${MARK} m over the drawn ribbon at 3.25`);
  }
});

test('crossingTileSteps_bridgehead_liesOnTheDeckRunningOverTheBank', () => {
  // the ground ribbon at ground + 0.06 and a deck 1 m higher over the same spot: the deck is what is drawn on top
  for (const [x, y, z] of vertices(buildOver(layered(sheet(3.1), sheet(4.05))))) {
    assert.ok(Math.abs(y - (4.05 + MARK)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, under the deck at 4.05`);
  }
});

test('crossingTileSteps_underABridge_staysOnTheRoadBelow', () => {
  // a deck 5 m over the street the crossing is on: the stripes stay on the street
  for (const [x, y, z] of vertices(buildOver(layered(sheet(3.1), sheet(8.1))))) {
    assert.ok(Math.abs(y - (3.1 + MARK)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not on the street ribbon at 3.1`);
  }
});

// The stripes are drawn only where the road is drawn: a crossing wider than its ribbon (a merged one, #2408, or a node whose
// way the tiler simplified) is cut at the ribbon's edge, so no bar runs onto the pavement and no corner drops to the ground
// under the higher edge of the ribbon (-500.9/3141.4: bars shredded at the road edge).
const facesUp = (mesh) => {
  const positions = mesh.geometry.getAttribute('position').array;
  const indices = mesh.geometry.index.array;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    const up = (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a])
      - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
    if (up <= 0) return false;
  }
  return true;
};

test('crossingTileSteps_crossingWiderThanItsRoad_isClippedToTheRoadEdge', () => {
  // the bars lie at z 2.25-2.75, 3.25-3.75 ... 7.25-7.75; the road ends at z 5.5, through the bar at 5.25-5.75
  const road = { x0: 0, x1: 20, z0: 0, z1: 5.5 };
  const mesh = buildOver(sheet(3.2, road));
  const verts = vertices(mesh);
  assert.ok(verts.every(([, , z]) => z <= 5.5 + 1e-9), 'a bar runs past the road edge at z 5.5');
  assert.ok(verts.some(([, , z]) => Math.abs(z - 5.5) < 1e-9), 'the bar over the edge is cut there, not dropped');
  assert.ok(verts.every(([, y]) => Math.abs(y - (3.2 + MARK)) < 1e-6), 'every vertex lies on the road');
  assert.ok(facesUp(mesh), 'a clipped bar faces down');
});

test('crossingTileSteps_barAtARoadEdgeAboveTheGround_staysOverTheRoad', () => {
  // the ribbon's edge lies 0.4 m over the ground (a chord over a dip): the bar ends on it, not on the ground under it
  const road = { x0: 0, x1: 20, z0: 0, z1: 5.6 };   // the edge crosses the bar at z 5.25 ... 5.75
  for (const [x, y, z] of vertices(buildOver(sheet(3.4, road)))) {
    assert.ok(y >= 3.4 + 0.02, `the vertex at (${x}, ${z}) lies at ${y}, under the road at 3.4`);
  }
});

// Swiss Fussgängerstreifen are yellow (SSV Art. 77, VSS); lane lines and bike lanes stay white (#2378)
const hsl = (hex) => {
  const [r, g, b] = [16, 8, 0].map((shift) => ((hex >> shift) & 255) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  const h = max === min ? 0 : max === r ? 60 * (((g - b) / (max - min)) % 6) : max === g ? 60 * ((b - r) / (max - min) + 2) : 60 * ((r - g) / (max - min) + 4);
  return { h: (h + 360) % 360, s, l };
};

test('markingColours_crossingIsTrafficYellow_linesStayWhite', () => {
  const yellow = hsl(MARKING_COLOURS.crossing);
  assert.ok(yellow.h >= 44 && yellow.h <= 52, `crossing hue ${yellow.h.toFixed(1)}: yellow, neither orange nor lemon`);
  assert.ok(yellow.s >= 0.85, `crossing saturation ${yellow.s.toFixed(2)}: a strong yellow, not washed out`);
  const white = hsl(MARKING_COLOURS.line);
  assert.ok(white.s <= 0.2 && white.l >= 0.85, `line colour s ${white.s.toFixed(2)} l ${white.l.toFixed(2)}: white`);
});

// #1902: what the yellow paint sends to the tone mapper. Scene-linear radiance as measured on the page: about (1.9, 1.0, 0)
// in the midday sun, about (0.29, 0.24, 0) in the shade under the blue sky.
const SUNLIT = [1.9, 1.0, 0.02];
const SHADED = [0.29, 0.24, 0.01];
const greenPerRed = ([r, g]) => g / r;

test('crossingPaintResponse_sunlitPaint_staysUnderTheCeilingTheToneMapperBleaches', () => {
  const [red] = crossingPaintResponse(SUNLIT);
  assert.ok(red <= CROSSING_PAINT.ceiling, `red ${red.toFixed(3)} is over the ceiling ${CROSSING_PAINT.ceiling}`);
  assert.ok(red > CROSSING_PAINT.knee, `red ${red.toFixed(3)}: sunlit paint is still brighter than the knee`);
});

test('crossingPaintResponse_shadedPaint_keepsItsBrightness', () => {
  assert.equal(crossingPaintResponse(SHADED)[0], SHADED[0]);
});

test('crossingPaintResponse_blueSkyLightInTheShade_doesNotTurnThePaintGreen', () => {
  const limit = greenPerRedLimit(SHADED[0]);
  assert.ok(greenPerRed(SHADED) > limit, 'the fixture must be greener than the band allows');
  assert.ok(Math.abs(greenPerRed(crossingPaintResponse(SHADED)) - limit) < 1e-9);
});

test('crossingPaintResponse_sunlitPaintLitTooGreen_isHeldAtTheSunLimit', () => {
  const lit = crossingPaintResponse([1.9, 1.5, 0]);
  assert.ok(Math.abs(greenPerRed(lit) - CROSSING_PAINT.maxGreenPerRed) < 1e-9, `green per red ${greenPerRed(lit)}`);
});

test('greenPerRedLimit_fromBlackToTheKnee_narrowsFromTheShadeLimitToTheSunLimit', () => {
  const { knee, maxGreenPerRed, shadeGreenPerRed } = CROSSING_PAINT;
  assert.equal(greenPerRedLimit(0), shadeGreenPerRed);
  assert.equal(greenPerRedLimit(knee), maxGreenPerRed);
  assert.equal(greenPerRedLimit(knee * 4), maxGreenPerRed);
  assert.ok(greenPerRedLimit(knee / 2) < shadeGreenPerRed && greenPerRedLimit(knee / 2) > maxGreenPerRed);
});

test('crossingPaintResponse_warmLowSun_doesNotTurnThePaintOrange', () => {
  const lit = crossingPaintResponse([1.0, 0.3, 0]);
  assert.ok(Math.abs(greenPerRed(lit) - CROSSING_PAINT.minGreenPerRed) < 1e-9, `green per red ${greenPerRed(lit)}`);
});

test('crossingPaintResponse_brighterLight_staysBrighter', () => {
  const reds = [0.1, 0.4, 0.5, 0.6, 1, 2, 4].map((red) => crossingPaintResponse([red, red * 0.5, 0])[0]);
  reds.slice(1).forEach((red, i) => assert.ok(red > reds[i], `red ${red} after ${reds[i]}: shading must survive the ceiling`));
});

test('crossingPaintResponse_atTheKnee_hasNoStep', () => {
  const below = crossingPaintResponse([CROSSING_PAINT.knee - 1e-6, 0.25, 0])[0];
  const above = crossingPaintResponse([CROSSING_PAINT.knee + 1e-6, 0.25, 0])[0];
  assert.ok(above - below < 1e-5, `a step of ${above - below} at the knee`);
});

test('crossingPaintResponse_blue_scalesWithRed', () => {
  const [red, , blue] = crossingPaintResponse(SUNLIT);
  assert.ok(Math.abs(blue / red - SUNLIT[2] / SUNLIT[0]) < 1e-9);
});

test('crossingPaintResponse_noLight_isBlack', () => {
  assert.deepEqual(crossingPaintResponse([0, 0, 0]), [0, 0, 0]);
});

// #2378: the ribbon laying is shared with the bike lanes, not copied. Exported: ribbonCellSteps (taking the wanted cell set
// itself), addBarOnRibbon, CELL, ROAD_LIFT. The refactor must not change the zebra: the mesh over the flat ribbon fixture
// carries the same 24 vertices as the baseline before the export (six stripes of four corners, none cut -- the sheet covers
// the whole crossing).
test('ribbonCellSteps_exported_zebraCountUnchanged', () => {
  assert.equal(vertices(buildOver(sheet(3.25))).length, 24, 'the zebra mesh over the ribbon fixture');
  assert.equal(CELL, 4);
  assert.equal(ROAD_LIFT, 0.06);
  assert.equal(MARK_LIFT, 0.04);

  // the sheet's two triangles reach the cells the crossing's stripes can: i 1..3, j 0..2 (crossingCells' reach)
  const ribbon = sheet(3.25);
  const wanted = new Set();
  for (let i = 1; i <= 3; i++) for (let j = 0; j <= 2; j++) wanted.add(`${i},${j}`);
  const cells = finish(ribbonCellSteps(ribbon, wanted));
  assert.equal(cells.size, wanted.size);
  for (const key of wanted) assert.deepEqual(cells.get(key), [0, 3], `${key}: both sheet triangles`);

  // addBarOnRibbon lays one bar over the ribbon: four corners, 0.04 m over its plane, facing up
  const surface = { positions: [], indices: [] };
  const onGround = (x, z) => groundAt(x, z) + ROAD_LIFT;
  const bar = [[8.5, 2.25], [8.5, 2.75], [11.5, 2.75], [11.5, 2.25]];
  const added = addBarOnRibbon(surface, bar, ribbon, cells, onGround(10, 5), onGround);
  assert.equal(added, 4);
  for (const [x, y, z] of vertices({ geometry: { getAttribute: () => ({ array: surface.positions }) } })) {
    assert.ok(Math.abs(y - (3.25 + MARK_LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}`);
  }
});

// #2412: the ribbon laying takes the lift it puts the bar at: the tram rails lie 0.06 m over the plane, 2 cm over the
// paint, so a rail crossing a zebra never z-fights with it. Without the parameter the lift stays MARK_LIFT, so the
// zebras and the bike-lane lines are unchanged.
test('addBarOnRibbon_liftParameter_laysThePieceThatHigh', () => {
  const ribbon = sheet(3.25);
  const wanted = new Set();
  for (let i = 1; i <= 3; i++) for (let j = 0; j <= 2; j++) wanted.add(`${i},${j}`);
  const cells = finish(ribbonCellSteps(ribbon, wanted));
  const onGround = (x, z) => groundAt(x, z) + ROAD_LIFT;
  const bar = [[8.5, 2.25], [8.5, 2.75], [11.5, 2.75], [11.5, 2.25]];
  for (const [lift, expected] of [[0.06, 0.06], [undefined, MARK_LIFT]]) {
    const surface = { positions: [], indices: [] };
    assert.equal(addBarOnRibbon(surface, bar, ribbon, cells, onGround(10, 5), onGround, lift), 4);
    for (const [x, y, z] of vertices({ geometry: { getAttribute: () => ({ array: surface.positions }) } })) {
      assert.ok(Math.abs(y - (3.25 + expected)) < 1e-6, `a corner at (${x}, ${z}) lies at ${y}, not ${expected} m over the plane`);
    }
  }
});

// #2412: whether the drawn road lies under a point at all, whatever its height -- the tram mesh asks it of a quad's
// centre to tell the street's own surface (a deck overhead counts: the street under it is drawn) from open ground.
test('ribbonHasTriangleAt_inside_outside_overADeck', () => {
  const street = sheet(3.25, { x0: 0, x1: 20, z0: 0, z1: 10 });
  const wanted = new Set();
  for (let i = 0; i <= 5; i++) for (let j = 0; j <= 5; j++) wanted.add(`${i},${j}`);
  const cells = finish(ribbonCellSteps(street, wanted));
  assert.equal(ribbonHasTriangleAt(street, cells, 10, 5), true, 'inside the sheet');
  assert.equal(ribbonHasTriangleAt(street, cells, 10, 11), false, 'outside its edge, in a wanted cell without triangles');
  assert.equal(ribbonHasTriangleAt(street, cells, 25, 5), false, 'outside every cell');
  const under = layered(sheet(3.1, { x0: 0, x1: 20, z0: 0, z1: 10 }), sheet(8.1, { x0: 0, x1: 20, z0: 0, z1: 10 }));
  const deckCells = finish(ribbonCellSteps(under, wanted));
  assert.equal(ribbonHasTriangleAt(under, deckCells, 10, 5), true, 'on the street under the deck');
});
