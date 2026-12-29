// #2809: the motorway's lines, rails and asphalt edge run smoothly -- a corner of the network is an arc, a lane more or less a
// long S instead of a step, a rail swings into the next one, and two roads that meet at an angle share one cut across (no seam).
// Hand-made networks first, then the frame's own lane network round the gores of the A1H.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseLanes, LEVEL, CLASS } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { laneWidth, nearestOnPolyline } from '../poc/webgpu-zuerich/js/zuerich-lane-geom.js';
import { createMotorway, MARKING, RAIL, LINE } from '../poc/webgpu-zuerich/js/zuerich-motorway.js';
import { rounded, connector, offsetVarying, uniform, turnsOf, smoothstep, startHeading, endHeading, SMOOTH } from '../poc/webgpu-zuerich/js/zuerich-smooth-line.js';
import { ribbonJoins } from '../poc/webgpu-zuerich/js/zuerich-carriageways.js';
import { roadRibbon } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { roadSurface } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { motorwayAsphalt, motorwayTileSteps, taperSurface, ASPHALT_LIFT } from '../poc/webgpu-zuerich/js/zuerich-motorway-mesh.js';

const DEG = Math.PI / 180;
const lengthOf = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const worstTurn = (pieces) => pieces.flatMap((piece) => turnsOf(piece.pts)).reduce((worst, turn) => (turn.angle > worst.angle ? turn : worst), { angle: 0, perMetre: 0 });
const worstPerMetre = (pieces) => Math.max(0, ...pieces.flatMap((piece) => turnsOf(piece.pts)).map((turn) => turn.perMetre));

// The encoder of poc-zuerich-motorway.test.mjs: edges { pts, n, level?, w?, cls?, trim? } (one-way), links [fromEdge, toEdge].
function lanDoc(edges, links) {
  const rows = [];
  const pts = [];
  let last = [0, 0];
  let laneId = 0;
  const first = [];
  for (const edge of edges) {
    const mask = (1 << edge.n) - 1;
    const attr = (edge.cls ?? CLASS.MOTORWAY) | ((edge.level ?? LEVEL.GROUND) << 3) | (20 << 7) | (edge.n << 12) | (mask << 18);
    rows.push([edge.pts.length, attr, Math.round((edge.w ?? 14) * 10), Math.round((edge.trim?.[0] ?? 0) * 10), Math.round((edge.trim?.[1] ?? 0) * 10), 0, 0]);
    for (const [x, z] of edge.pts) {
      pts.push(Math.round(x * 10) - last[0], Math.round(z * 10) - last[1]);
      last = [Math.round(x * 10), Math.round(z * 10)];
    }
    first.push(laneId);
    laneId += edge.n;
  }
  const pairs = [];
  for (const [from, to] of links) {
    for (let k = 0; k < edges[from].n; k++) pairs.push([first[from] + k, first[to] + Math.min(k, edges[to].n - 1)]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const moves = [];
  let cursor = 0;
  for (const [from, to] of pairs) {
    moves.push(from - cursor, (to << 2) | 1);
    cursor = from;
  }
  return { format: 'LAN1', edges: rows, pts, sigs: [], junctions: [[0, 0, pairs.length, 0]], moves, conflicts: [] };
}
const netOf = (edges, links = []) => parseLanes(lanDoc(edges, links));

// ---- the tools

test('rounded_corner_becomesAnArcWithinItsDeviation', () => {
  const corner = [[0, 0], [100, 0], [200, 100 * Math.tan(6 * DEG)]];
  const arc = rounded(corner);
  assert.deepEqual([arc[0], arc.at(-1)], [corner[0], corner[2]], 'the ends stay');
  const turns = turnsOf(arc);
  assert.ok(Math.max(...turns.map((turn) => turn.angle)) <= SMOOTH.turn + 1e-9, 'no vertex turns more than SMOOTH.turn');
  assert.ok(Math.abs(turns.reduce((sum, turn) => sum + turn.angle, 0) - 6 * DEG) < 1e-6, 'the whole turn is the corner\'s');
  const off = Math.min(...arc.map((p) => Math.hypot(p[0] - 100, p[1])));
  assert.ok(off > 0.05 && off <= SMOOTH.dev + 1e-9, `the arc passes the vertex ${off} m off`);
  for (const p of arc) assert.ok(nearestOnPolyline(corner, p[0], p[1]).d <= SMOOTH.dev + 1e-9);
  // a sharp corner between short pieces is rounded as far as the pieces and the deviation allow, never past them
  const sharp = rounded([[0, 0], [3, 0], [5, 2]]);
  assert.ok(sharp[1][0] >= 1.5 - 1e-9, 'not before the middle of the piece before');
  assert.ok(Math.max(...turnsOf(sharp).map((turn) => turn.angle)) <= SMOOTH.turn + 1e-9);
  assert.deepEqual(rounded([[0, 0], [10, 0]]), [[0, 0], [10, 0]]);
});

test('connector_joinsTwoLinesInTheirOwnDirections', () => {
  const curve = connector([0, 0], 0, [40, 1.75], 0);
  assert.ok(Math.abs(startHeading(curve)) < 0.02 && Math.abs(endHeading(curve)) < 0.02, 'leaves and arrives along the lines');
  assert.deepEqual([curve[0], curve.at(-1)], [[0, 0], [40, 1.75]]);
  assert.ok(Math.max(...turnsOf(curve).map((turn) => turn.angle)) <= SMOOTH.turn + 1e-9);
  for (let i = 1; i < curve.length; i++) assert.ok(Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]) <= 2 + 1e-6);
  const swing = connector([0, 0], 0, [30, 12], 40 * DEG);
  assert.ok(Math.max(...turnsOf(swing).map((turn) => turn.angle)) <= SMOOTH.turn + 1e-9, 'a rail swinging out along a ramp');
  assert.equal(connector([0, 0], 0, [-20, 0], 0).every(([, z]) => z === 0), true, 'no loop where the other end lies behind');
  assert.equal(connector([5, 5], 0, [5, 5], 1).length, 2);
});

test('offsetVarying_and_uniform', () => {
  const moved = offsetVarying([[0, 0], [10, 0], [20, 0]], [1, 2, 3]);
  assert.deepEqual(moved, [[0, 1], [10, 2], [20, 3]]);
  const even = uniform([[0, 0], [3, 0], [7, 0]], 2);
  assert.deepEqual(even, [[0, 0], [2, 0], [4, 0], [6, 0], [7, 0]]);
  assert.deepEqual([smoothstep(-1), smoothstep(0.5), smoothstep(2)], [0, 0.5, 1]);
});

// ---- the plan

// Three lanes east, bending 6 degrees to the right at x = 300: at a point inside one edge, and at a node between two.
const bendEnd = [300 + 300 * Math.cos(6 * DEG), 300 * Math.sin(6 * DEG)];
const BEND_INSIDE = [{ pts: [[0, 0], [300, 0], bendEnd], n: 3 }];
const BEND_AT_NODE = [{ pts: [[0, 0], [300, 0]], n: 3 }, { pts: [[300, 0], bendEnd], n: 3 }];

for (const [name, edges, links] of [['insideAnEdge', BEND_INSIDE, []], ['atANode', BEND_AT_NODE, [[0, 1]]]]) {
  test(`plan_bend_${name}_linesAndRailsCurveInsteadOfKinking`, () => {
    const plan = createMotorway(netOf(edges, links)).plan();
    const lines = plan.lines;
    assert.ok(worstTurn(lines).angle <= SMOOTH.turn + 1e-6, `a line vertex turns ${(worstTurn(lines).angle / DEG).toFixed(2)} degrees`);
    assert.ok(worstPerMetre(lines) <= 1.2 * DEG, `${(worstPerMetre(lines) / DEG).toFixed(2)} degrees per metre`);
    assert.ok(worstPerMetre(plan.rails) <= 1.2 * DEG, `rails: ${(worstPerMetre(plan.rails) / DEG).toFixed(2)} degrees per metre`);
    assert.equal(plan.rails.length, 2, 'each rail runs through the bend in one piece');
    // still the lanes' edges: every lane line within the rounding's deviation of the lanes' own
    const lw = laneWidth(14, 3, 0);
    const centre = [[0, 0], [300, 0], bendEnd];
    for (const line of lines) {
      for (const [x, z] of line.pts) {
        const d = nearestOnPolyline(centre, x, z).d;
        assert.ok(Math.abs(d - 0.5 * lw) <= SMOOTH.dev + 0.05 || Math.abs(d - 1.5 * lw) <= SMOOTH.dev + 0.05, `a line ${d} m from the centre at ${x}`);
      }
    }
  });
}

// A lane less: three lanes, then two round the same centre line (as the bake draws it), the node at x = 300. `mid` puts a
// short edge of three lanes before the node, as the A1H has at (-5107, -2896).
const laneDrop = (mid = false) => (mid
  ? { edges: [{ pts: [[0, 0], [292, 0]], n: 3, w: 10.5 }, { pts: [[292, 0], [300, 0]], n: 3, w: 10.5 }, { pts: [[300, 0], [700, 0]], n: 2, w: 7 }], links: [[0, 1], [1, 2]] }
  : { edges: [{ pts: [[0, 0], [300, 0]], n: 3, w: 10.5 }, { pts: [[300, 0], [700, 0]], n: 2, w: 7 }], links: [[0, 1]] });

for (const mid of [false, true]) {
  test(`plan_laneDrop${mid ? 'BehindAShortEdge' : ''}_edgeLinesAndRailsTaperOutsideTheLanes`, () => {
    const { edges, links } = laneDrop(mid);
    const motorway = createMotorway(netOf(edges, links));
    const plan = motorway.plan();
    const taper = Math.min(1.75 * MARKING.taper, MARKING.taperMax);
    assert.ok(taper >= 40, `a gentle taper: ${taper} m for a 1.75 m step`);
    for (const [kind, pieces, clear] of [['edge line', plan.lines.filter((line) => line.type === LINE.EDGE), -0.01], ['rail', plan.rails, RAIL.laneClear - 0.01]]) {
      for (const side of [-1, 1]) {
        const pts = pieces.flatMap((piece) => piece.pts).filter(([, z]) => Math.sign(z) === side).sort((a, b) => a[0] - b[0]);
        assert.ok(pts[0][0] < 5 && pts.at(-1)[0] > 695, `${kind}: runs the whole way on side ${side}`);
        const wide = Math.abs(pts[0][1]);
        const narrow = Math.abs(pts.at(-1)[1]);
        assert.ok(Math.abs(wide - narrow - 1.75) < 0.01, `${kind}: 1.75 m further in behind the node`);
        for (let i = 1; i < pts.length; i++) {
          const [dx, dz] = [pts[i][0] - pts[i - 1][0], Math.abs(pts[i][1] - pts[i - 1][1])];
          assert.ok(dx <= 2.5, `${kind}: no gap at x ${pts[i][0]}`);
          assert.ok(dz <= 1.5 * 1.75 / taper * Math.max(dx, 0.2) + 1e-3, `${kind}: steps ${dz} m aside within ${dx} m at x ${pts[i][0]}`);
        }
        // outside the lanes all the way: the wide position up to the node, in over `taper` behind it
        for (const [x, z] of pts) {
          if (x <= 300) assert.ok(Math.abs(Math.abs(z) - wide) < 0.01, `${kind}: at its own place before the node, x ${x}`);
          if (x >= 300 + taper) assert.ok(Math.abs(Math.abs(z) - narrow) < 0.01, `${kind}: at its own place behind the taper, x ${x}`);
          assert.equal(motorway.laneAt(x, z, LEVEL.GROUND, clear), null, `${kind}: in a lane at ${x}, ${z}`);
        }
      }
      assert.ok(worstTurn(pieces).angle <= SMOOTH.turn + 1e-6, `${kind}: a vertex turns ${(worstTurn(pieces).angle / DEG).toFixed(2)} degrees`);
    }
    assert.equal(plan.rails.length, 2, 'no rail breaks at the node');
  });
}

test('plan_laneDrop_theAsphaltIsWidenedUnderTheTaper', () => {
  const { edges, links } = laneDrop();
  const motorway = createMotorway(netOf(edges, links));
  const tapers = motorway.tapers();
  assert.equal(tapers.length >= 2, true, 'a strip on either side');
  const taper = Math.min(1.75 * MARKING.taper, MARKING.taperMax);
  const edgeLines = motorway.plan().lines.filter((line) => line.type === LINE.EDGE);
  for (const side of [-1, 1]) {
    const margin = side > 0 ? RAIL.shoulder : RAIL.inner;
    const strips = tapers.filter((strip) => Math.sign(strip.outer[0][1]) === side);
    const outer = strips.flatMap((strip) => strip.outer).sort((a, b) => a[0] - b[0]);
    const inner = strips.flatMap((strip) => strip.inner);
    assert.ok(outer[0][0] <= 300.01 && outer.at(-1)[0] >= 300 + taper - 2.5, `from the node to the taper's end: ${outer[0][0]} .. ${outer.at(-1)[0]}`);
    assert.ok(Math.abs(Math.abs(outer[0][1]) - (5.25 + margin)) < 0.05, 'starts as wide as the three lanes\' asphalt');
    assert.ok(Math.abs(Math.abs(outer.at(-1)[1]) - (3.5 + margin)) < 0.05, 'ends as wide as the two lanes\' asphalt');
    for (let i = 1; i < outer.length; i++) assert.ok(Math.abs(outer[i][1] - outer[i - 1][1]) <= 0.2, `the asphalt's edge steps aside at x ${outer[i][0]}`);
    for (const [, z] of inner) assert.ok(Math.abs(z) < 3.5 + margin - 0.2, 'the strip reaches under the drawn road');
    for (const strip of strips) {
      assert.equal(strip.level, LEVEL.GROUND);
      assert.equal(strip.inner.length, strip.outer.length);
    }
    // the edge line keeps its margin to the asphalt's edge through the taper
    for (const [x, z] of edgeLines.flatMap((line) => line.pts).filter((p) => Math.sign(p[1]) === side && p[0] > 300 && p[0] < 300 + taper)) {
      const edge = outer.reduce((best, p) => (Math.abs(p[0] - x) < Math.abs(best[0] - x) ? p : best));
      assert.ok(Math.abs(Math.abs(edge[1]) - Math.abs(z) - margin) < 0.15, `the line at x ${x} is ${Math.abs(edge[1]) - Math.abs(z)} m inside the asphalt`);
    }
  }
  assert.deepEqual(createMotorway(netOf([{ pts: [[0, 0], [600, 0]], n: 3 }])).tapers(), [], 'none without a step');
  const bridge = laneDrop().edges.map((edge) => ({ ...edge, level: LEVEL.BRIDGE }));
  assert.deepEqual(createMotorway(netOf(bridge, links)).tapers(), [], 'a deck keeps its own width');
});

// An exit as in poc-zuerich-motorway.test.mjs: the right rail before it swings out along the ramp.
const EXIT = [
  { pts: [[0, 0], [300, 0]], n: 3, trim: [0, 15] },
  { pts: [[300, 0], [700, 0]], n: 3, trim: [15, 0] },
  { pts: [[300, 0], [400, 21], [520, 60]], n: 1, w: 7, trim: [40, 0] }
];

test('plan_exit_railAndEdgeLineSwingOutAlongTheRampWithoutAKink', () => {
  const plan = createMotorway(netOf(EXIT, [[0, 1], [0, 2]])).plan();
  // the right rail before the exit and the ramp's outer rail are one line, without a gap where the ramp leaves
  const swing = plan.rails.filter((rail) => rail.side === 'right' && rail.edge === 0);
  assert.equal(swing.length, 1);
  assert.ok(swing[0].pts[0][0] < 1 && swing[0].pts.at(-1)[0] > 450 && swing[0].pts.at(-1)[1] > 30, 'from the carriageway on along the ramp');
  assert.ok(worstPerMetre(swing) <= 1.5 * DEG, `${(worstPerMetre(swing) / DEG).toFixed(2)} degrees per metre`);
  const edges = plan.lines.filter((line) => line.type === LINE.EDGE);
  assert.ok(worstTurn(edges).angle <= SMOOTH.turn + 1e-6, `an edge line vertex turns ${(worstTurn(edges).angle / DEG).toFixed(2)} degrees`);
  assert.ok(worstTurn(plan.lines).angle <= SMOOTH.turn + 1e-6);
});

// ---- the asphalt: two roads that meet at an angle

test('ribbonJoins_motorwayRoadsMeetingAtAnAngle_shareOneCutAcross', () => {
  const first = { id: 1, cls: 'motorway', w: 13.25, pts: [[0, 0], [100, 0]] };
  const second = { id: 2, cls: 'motorway', w: 13.25, pts: [[100, 0], [200, 100 * Math.tan(4 * DEG)]] };
  const street = { id: 3, cls: 'residential', w: 6, pts: [[100, 0], [100, 50]] };
  const deck = { id: 4, cls: 'motorway', w: 13.25, bridge: true, pts: [[200, 100 * Math.tan(4 * DEG)], [300, 20]] };
  const joins = ribbonJoins([first, second, street, deck]);
  assert.ok(joins.get(first).end && joins.get(second).start, 'the two carriageway pieces are joined');
  assert.equal(joins.get(first).start, null);
  assert.equal(joins.get(second).end, null, 'a deck has its own end');
  assert.equal(joins.has(street), false);
  const a = roadRibbon(first.pts, first.w, 5, joins.get(first));
  const b = roadRibbon(second.pts, second.w, 5, joins.get(second));
  const lastRow = [...a.positions.slice(-6 * 3)];
  const firstRow = [...b.positions.slice(0, 6 * 3)];
  for (let i = 0; i < lastRow.length; i++) assert.ok(Math.abs(lastRow[i] - firstRow[i]) < 1e-4, `the rows across differ at ${i}: ${lastRow[i]} against ${firstRow[i]}`);
  // without the join: a wedge of 13.25 m * tan(2 degrees) = 0.46 m at the outer edge
  const open = roadRibbon(first.pts, first.w, 5);
  assert.ok(Math.hypot(open.positions[open.positions.length - 3] - firstRow[15], open.positions[open.positions.length - 1] - firstRow[17]) > 0.2);
  // the width across the joint is the road's own
  const [x0, z0, x1, z1] = [firstRow[0], firstRow[2], firstRow[15], firstRow[17]];
  assert.ok(Math.abs(Math.hypot(x1 - x0, z1 - z0) * Math.cos(2 * DEG) - 13.25) < 0.01);
  // a fork: the straighter road is the one joined
  const ramp = { id: 5, cls: 'motorway_link', w: 7, pts: [[100, 0], [190, 40]] };
  const forked = ribbonJoins([first, second, ramp]);
  assert.ok(forked.get(first).end && forked.get(second).start);
  assert.equal(forked.get(ramp)?.start ?? null, null);
});

test('roadSurface_motorwayJoint_hasNoWedgeBetweenTheTwoRibbons', () => {
  const roads = [
    { id: 1, cls: 'motorway', w: 13.25, pts: [[0, 0], [100, 0]] },
    { id: 2, cls: 'motorway', w: 13.25, pts: [[100, 0], [200, 100 * Math.tan(4 * DEG)]] }
  ];
  const surface = roadSurface(roads, () => 400, { areaFor: () => null, pieceFor: () => null }, {});
  const [a, b] = surface.parts;
  const rows = 13.25 / 3 > 4 ? 6 : 5;
  const end = [...surface.positions.slice((a.to - rows) * 3, a.to * 3)];
  const start = [...surface.positions.slice(b.from * 3, (b.from + rows) * 3)];
  for (let i = 0; i < end.length; i++) assert.ok(Math.abs(end[i] - start[i]) < 1e-4, 'the last row of the first road is the first row of the second');
});

// ---- the mesh

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = { THREE: { Group: FakeGroup, Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute }, tsl: {} };
const finish = (steps) => {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

test('taperSurface_strip_liesOnTheCarriagewayJustUnderItsAsphalt', () => {
  const strip = { level: LEVEL.GROUND, inner: [[0, 2], [10, 2]], outer: [[0, 8], [10, 7]] };
  const surface = taperSurface([strip], (x) => 400 + x * 0.1);
  const count = surface.positions.length / 3;
  assert.ok(count >= 2 * 4, 'rows across at least every 2 m');
  for (let v = 0; v < count; v++) {
    const [x, y, z] = surface.positions.slice(v * 3, v * 3 + 3);
    assert.ok(z >= 2 - 1e-9 && z <= 8 + 1e-9);
    assert.ok(y < 400 + x * 0.1 + ASPHALT_LIFT && y > 400 + x * 0.1, 'between the road ribbon and the asphalt over it');
  }
  const [a, b, c] = surface.indices.slice(0, 3).map((i) => surface.positions.slice(i * 3, i * 3 + 3));
  assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0, 'facing up');
});

test('motorwayTileSteps_laneDrop_drawsTheTaperInTheAsphaltMesh', () => {
  const { edges, links } = laneDrop();
  // the roads as the tiles have them: the asphalt's middle 1.125 m right of the lanes' middle
  const roads = [
    { id: 1, cls: 'motorway', w: 13.25, cw: [0.25, 3.5, 2.5], pts: [[0, 1.125], [300, 1.125]] },
    { id: 2, cls: 'motorway', w: 9.75, cw: [0.25, 3.5, 2.5], pts: [[300, 1.125], [700, 1.125]] }
  ];
  const ribbon = roadSurface(roads, () => 400, { areaFor: () => null, pieceFor: () => null }, fakeLib);
  const view = { tunnels: { at: () => null }, bridges: { surfaceAt: () => null }, motorway: createMotorway(netOf(edges, links)) };
  const tile = { id: '0_0', cell: 1, box: { x0: -50, x1: 750, z0: -100, z1: 100 }, data: { roads }, ribbon };
  const built = finish(motorwayTileSteps({ tile, view, materials: { get: (key, layer) => ({ key, layer }) }, lib: fakeLib, ribbon, roadGroundAt: () => 400 }));
  const asphalt = built.group.children.find((mesh) => mesh.name === 'motorway-asphalt');
  const positions = asphalt.geometry.getAttribute('position').array;
  const plain = motorwayAsphalt(roads, ribbon).positions.length;
  assert.ok(positions.length > plain, 'the strips are part of the asphalt mesh: still one draw call');
  assert.equal(built.info.draws, 3);
  assert.ok(built.info.tapers >= 2);
  // right of the two lanes' asphalt (z = 1.125 + 4.875 = 6) there is asphalt out to the three lanes' edge just behind the node
  let widest = 0;
  for (let v = 0; v < positions.length / 3; v++) if (positions[v * 3] > 301 && positions[v * 3] < 306) widest = Math.max(widest, positions[v * 3 + 2]);
  assert.ok(widest > 7.5, `the asphalt at x 301..306 reaches z ${widest}`);
});

// ---- the frame: the gores of the A1H the issue names, and the whole network

const LANES_URL = new URL('../poc/webgpu-zuerich/data/lanes.json', import.meta.url);

test('frame_gores_noLineOrRailKinks', { skip: !existsSync(LANES_URL) }, () => {
  const motorway = createMotorway(parseLanes(JSON.parse(readFileSync(LANES_URL, 'utf8'))));
  const plan = motorway.plan();
  const near = (turn) => Math.hypot(turn.x + 5100, turn.z + 2890) < 120;
  const lines = plan.lines.flatMap((line) => turnsOf(line.pts));
  const rails = plan.rails.flatMap((rail) => turnsOf(rail.pts));
  // SMOOTH.turn at every arc's vertex, and what moving a line aside along its normals adds to it
  const limit = 1.25 * SMOOTH.turn;
  // on main 38 line vertices and 31 rail vertices there turned more than 2 degrees, up to 20 degrees at one point
  const worstLine = Math.max(...lines.filter(near).map((turn) => turn.angle));
  assert.ok(worstLine <= limit, `a line vertex at the gores turns ${(worstLine / DEG).toFixed(2)} degrees`);
  const worstRail = Math.max(...rails.filter(near).map((turn) => turn.perMetre));
  assert.ok(worstRail <= 3.5 * DEG, `a rail at the gores turns ${(worstRail / DEG).toFixed(2)} degrees per metre (a ramp's own curve)`);
  // over the whole frame: main had 1815 line vertices over 2 degrees and 343 over 5, its rails 190 over 5 and 51 over 10.
  // What is left are two edges at the frame's west end whose lanes fold over themselves, and ramps with a radius under 25 m.
  const kinked = lines.filter((turn) => turn.angle > limit);
  assert.ok(kinked.length <= 12, `line vertices turning more than ${(limit / DEG).toFixed(2)} degrees: ${kinked.length}`);
  assert.ok(kinked.every((turn) => turn.x < -6200), 'all of them at the frame\'s west end');
  assert.ok(rails.filter((turn) => turn.angle > 5 * DEG).length <= 60, `rail vertices over 5 degrees: ${rails.filter((turn) => turn.angle > 5 * DEG).length}`);
  assert.ok(rails.filter((turn) => turn.angle > 10 * DEG).length <= 14, `rail vertices over 10 degrees: ${rails.filter((turn) => turn.angle > 10 * DEG).length}`);
  for (const strip of motorway.tapers()) {
    for (let i = 1; i < strip.outer.length; i++) {
      const along = Math.hypot(strip.outer[i][0] - strip.outer[i - 1][0], strip.outer[i][1] - strip.outer[i - 1][1]);
      assert.ok(along <= 2.6, `the asphalt's edge is sampled every 2 m: ${along}`);
    }
  }
  assert.ok(motorway.tapers().length >= 40, `the frame's lane count changes have their tapers: ${motorway.tapers().length}`);
});
