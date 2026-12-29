// #2809: the Zürich motorway's look, planned from the lane network alone (js/zuerich-motorway.js, pure) -- white lane lines
// (dashed 6 m / 12 m between lanes, solid at the edges, wide short dashes where a ramp's traffic crosses), the hatched gore of
// an exit, and steel guard rails that leave a gap where a ramp joins and never stand on a lane. Hand-made LAN1 networks, then
// the frame's own data/lanes.json: every rail of every motorway edge is checked against every lane.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseLanes, LEVEL, CLASS } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { nearestOnPolyline, laneWidth } from '../poc/webgpu-zuerich/js/zuerich-lane-geom.js';
import { createMotorway, dashCoverage, MARKING, RAIL, LINE } from '../poc/webgpu-zuerich/js/zuerich-motorway.js';

// ---- a LAN1 document from plain rows: edges { pts: [[x, z], ...], n, level?, w?, cls?, trim? } (one-way, n forward lanes),
// links [fromEdge, toEdge] (every lane of the one to the lane of the other with the nearest index, kind straight)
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
const lengthOf = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const totalLength = (pieces) => pieces.reduce((sum, piece) => sum + lengthOf(piece.pts), 0);
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;
const ofType = (plan, type) => plan.lines.filter((line) => line.type === type);

// A straight three-lane carriageway, 600 m east along z = 0 (right-hand traffic: the right-hand side is z > 0, south).
const STRAIGHT = [{ pts: [[0, 0], [600, 0]], n: 3 }];

test('marking_dimensions_areTheOnesTheReadmeNames', () => {
  assert.deepEqual([MARKING.lane.dash, MARKING.lane.gap, MARKING.lane.width], [6, 12, 0.15], 'Leitlinie: 6 m stroke, 12 m gap, 15 cm');
  assert.equal(MARKING.edge.dash, 0, 'the Randlinie is solid');
  assert.ok(MARKING.edge.width >= MARKING.lane.width, 'an edge line is at least as wide as a lane line');
  assert.ok(MARKING.ramp.width >= 2 * MARKING.lane.width && MARKING.ramp.dash <= MARKING.lane.dash && MARKING.ramp.gap < MARKING.lane.gap,
    'the line along an entry or exit lane is wide and short-dashed');
  assert.ok(near(RAIL.height, 0.75), 'a guard rail is 0.75 m high');
});

test('dashCoverage_laneLine_isSixOnTwelveOff', () => {
  const { dash, gap } = MARKING.lane;
  for (const s of [0, 0.1, 3, 5.9, 18.5, 23.9, 36]) assert.equal(dashCoverage(LINE.LANE, s), 1, `painted at ${s}`);
  for (const s of [6.1, 12, 17.9, 24.1, 35.9]) assert.equal(dashCoverage(LINE.LANE, s), 0, `asphalt at ${s}`);
  // the filtered pattern (a footprint many periods long) settles to the painted share, so far dashes cannot flicker
  assert.ok(near(dashCoverage(LINE.LANE, 100, 5 * (dash + gap)), dash / (dash + gap), 1e-9));
  assert.equal(dashCoverage(LINE.EDGE, 7.5), 1, 'an edge line has no gaps');
  assert.equal(dashCoverage(LINE.EDGE, 7.5, 40), 1);
});

test('plan_straightThreeLanes_hasTwoSolidEdgesAndTwoDashedLaneLines', () => {
  const motorway = createMotorway(netOf(STRAIGHT));
  const plan = motorway.plan();
  const lw = laneWidth(14, 3, 0);
  const edges = ofType(plan, LINE.EDGE);
  const lanes = ofType(plan, LINE.LANE);
  assert.equal(ofType(plan, LINE.RAMP).length, 0);
  assert.ok(near(totalLength(edges), 1200, 0.5), `two edge lines of 600 m: ${totalLength(edges)}`);
  assert.ok(near(totalLength(lanes), 1200, 0.5), `two lane lines of 600 m: ${totalLength(lanes)}`);
  const offsets = (lines) => [...new Set(lines.flatMap((line) => line.pts.map((p) => Math.round(p[1] * 1000) / 1000)))].sort((a, b) => a - b);
  assert.deepEqual(offsets(edges), [-1.5 * lw, 1.5 * lw], 'the edge lines bound the outer lanes');
  assert.deepEqual(offsets(lanes), [-0.5 * lw, 0.5 * lw], 'a lane line between each pair of lanes');
  for (const line of plan.lines) {
    assert.equal(line.level, LEVEL.GROUND);
    assert.equal(line.width, MARKING[line.type].width);
    for (let i = 1; i < line.pts.length; i++) assert.ok(Math.hypot(line.pts[i][0] - line.pts[i - 1][0], line.pts[i][1] - line.pts[i - 1][1]) <= MARKING.step + 1e-6, 'sampled finely enough to follow the road surface');
  }
  // the dash phase is the arc length along the carriageway: both lane lines break at the same stations
  for (const line of lanes) assert.ok(near(line.s0, line.pts[0][0], 1e-6), `s0 ${line.s0} at x ${line.pts[0][0]}`);
});

test('plan_straightThreeLanes_hasARailOnBothSidesOffTheLanes', () => {
  const motorway = createMotorway(netOf(STRAIGHT));
  const { rails } = motorway.plan();
  const lw = laneWidth(14, 3, 0);
  assert.equal(rails.length, 2);
  for (const rail of rails) {
    assert.ok(near(lengthOf(rail.pts), 600, 2.5), `the whole length: ${lengthOf(rail.pts)}`);
    const side = Math.sign(rail.pts[0][1]);
    for (const [, z] of rail.pts) {
      assert.ok(Math.abs(z) >= 1.5 * lw + RAIL.clear - 1e-6, `clear of the lanes: ${z}`);
      assert.ok(Math.abs(z) <= 7 + 1e-6, `on the paved width: ${z}`);
      assert.equal(Math.sign(z), side);
    }
  }
  assert.deepEqual(rails.map((rail) => rail.side).sort(), ['left', 'right']);
});

// #2808: a carriageway's width in the lane network is then its lanes' alone; the asphalt has 0.25 m beside them at the median
// and a hard shoulder of 2.5 m on the right.
test('plan_widthOfTheLanesAlone_putsTheRightRailBeyondTheHardShoulder', () => {
  const { rails, lines } = createMotorway(netOf([{ pts: [[0, 0], [600, 0]], n: 3, w: 10.5 }])).plan();
  const right = rails.find((rail) => rail.side === 'right');
  const left = rails.find((rail) => rail.side === 'left');
  for (const [, z] of right.pts) assert.ok(near(z, 5.25 + RAIL.shoulder - RAIL.inset), `the shoulder stays free: ${z}`);
  for (const [, z] of left.pts) assert.ok(near(z, -(5.25 + RAIL.clear)), `in the median, clear of the lane: ${z}`);
  const edges = lines.filter((line) => line.type === LINE.EDGE).map((line) => line.pts[0][1]).sort((a, b) => a - b);
  assert.ok(near(edges[0], -5.25) && near(edges[1], 5.25), 'the edge lines bound the lanes: the shoulder lies outside the right one');
});

// Two such carriageways side by side with a 1 m median: each asphalt ends 0.25 m beyond its lanes, no rail may stand on the other's.
test('plan_widthOfTheLanesAlone_oppositeCarriagewaysKeepTheirRailsOffEachOthersAsphalt', () => {
  const gap = 1;
  const offset = 5.25 + RAIL.inner + gap / 2;
  const motorway = createMotorway(netOf([
    { pts: [[0, offset], [600, offset]], n: 3, w: 10.5 },
    { pts: [[600, -offset], [0, -offset]], n: 3, w: 10.5 }
  ]));
  const { rails } = motorway.plan();
  for (const rail of rails) {
    for (const [x, z] of rail.pts) {
      assert.equal(motorway.laneAt(x, z, rail.level), null);
      assert.ok(Math.abs(z) >= gap / 2 + RAIL.inner + 5.25 + RAIL.shoulder - RAIL.inset - 0.02 || Math.abs(z) <= gap / 2 + 0.02, `a rail at z ${z} stands on asphalt`);
    }
  }
  assert.ok(rails.filter((rail) => Math.abs(rail.pts[0][1]) > 6).length === 2, 'both outer rails stand');
});

test('plan_tunnelAndBridge_keepTheLinesButGetNoRail', () => {
  for (const level of [LEVEL.TUNNEL, LEVEL.BRIDGE]) {
    const plan = createMotorway(netOf([{ ...STRAIGHT[0], level }])).plan();
    assert.equal(plan.rails.length, 0, 'the tube and the deck have their own walls');
    assert.equal(plan.lines.length, 4);
    assert.ok(plan.lines.every((line) => line.level === level));
  }
});

test('plan_otherRoadClasses_areNotMotorways', () => {
  const plan = createMotorway(netOf([{ ...STRAIGHT[0], cls: CLASS.PRIMARY }])).plan();
  assert.deepEqual([plan.lines.length, plan.rails.length, plan.gores.length], [0, 0, 0]);
});

// Two carriageways in opposite directions, `gap` m between their centre lines.
const dual = (gap) => [{ pts: [[0, 0], [600, 0]], n: 3 }, { pts: [[600, -gap], [0, -gap]], n: 3 }];

test('plan_oppositeCarriagewaysApart_haveADoubleRailInTheMedian', () => {
  const { rails } = createMotorway(netOf(dual(16))).plan();
  assert.equal(rails.length, 4, 'each carriageway keeps both rails');
  const median = rails.filter((rail) => rail.side === 'left');
  assert.equal(median.length, 2);
  const zs = median.map((rail) => rail.pts[0][1]).sort((a, b) => a - b);
  assert.ok(zs[1] - zs[0] > 0.5 && zs[1] - zs[0] < 4, `two rails back to back in the median: ${zs}`);
  for (const rail of median) assert.ok(near(lengthOf(rail.pts), 600, 2.5));
});

test('plan_oppositeCarriagewaysOverlapping_haveNoMedianBarrierAndNoEdgeLineInALane', () => {
  const motorway = createMotorway(netOf(dual(6)));
  const plan = motorway.plan();
  assert.deepEqual(plan.rails.map((rail) => rail.side).sort(), ['right', 'right'], 'only the outer rails are left');
  const lw = laneWidth(14, 3, 0);
  for (const line of ofType(plan, LINE.EDGE)) {
    for (const [, z] of line.pts) assert.ok(z > 1.5 * lw - 0.01 || z < -6 - 1.5 * lw + 0.01, `an edge line inside the other carriageway's lanes at z ${z}`);
  }
  assert.equal(totalLength(ofType(plan, LINE.LANE)) > 2390, true, 'each carriageway keeps its own lane lines');
});

// An exit: three lanes east, at x = 300 a one-lane ramp leaves to the right (south) at about 12 degrees.
const EXIT = [
  { pts: [[0, 0], [300, 0]], n: 3, trim: [0, 15] },
  { pts: [[300, 0], [700, 0]], n: 3, trim: [15, 0] },
  { pts: [[300, 0], [400, 21], [520, 60]], n: 1, w: 7, trim: [40, 0] }
];
const EXIT_LINKS = [[0, 1], [0, 2]];

test('plan_exit_leavesARailGapAtTheRampAndClosesTheOuterRail', () => {
  const net = netOf(EXIT, EXIT_LINKS);
  const motorway = createMotorway(net);
  const { rails } = motorway.plan();
  assert.ok(rails.length >= 3);
  // the left rail of the through carriageway runs past the exit without a break
  const left = rails.filter((rail) => rail.pts.every(([, z]) => z < -5));
  assert.ok(left.some((rail) => rail.pts[0][0] < 280 && rail.pts.at(-1)[0] > 330), 'the median side is closed across the node');
  // no rail across the ramp's mouth: none in the ramp's lane or within a metre of it (the ramp's own rails stand on its paved
  // edge, RAIL.inset inside it), and none of the through carriageway's on the ramp's pavement
  const rampLane = laneWidth(7, 1, 0) / 2;
  for (const rail of rails) {
    for (const [x, z] of rail.pts) {
      const onRamp = nearestOnPolyline(EXIT[2].pts, x, z);
      assert.ok(!(onRamp.d < rampLane + 1 && onRamp.s > 0.5), `a rail post in the ramp's way at ${x}, ${z}`);
      if (rail.edge === 1) assert.ok(!(onRamp.d < 3.5 - 0.06 && onRamp.s > 0.5), `the carriageway's rail on the ramp's pavement at ${x}, ${z}`);
    }
  }
  // beyond the gore both the carriageway and the ramp have their rails again
  assert.ok(rails.some((rail) => rail.pts.some(([x, z]) => x > 500 && z > 5 && z < 8)), 'the through carriageway has its right rail again');
  assert.ok(rails.some((rail) => rail.pts.some(([x, z]) => x > 450 && z > 30)), 'the ramp has rails');
  // the rail before the exit swings out along the ramp's outer edge instead of ending in the mouth
  const before = rails.find((rail) => rail.pts[0][0] < 100 && rail.pts[0][1] > 5);
  assert.ok(before, 'a right rail before the exit');
});

test('plan_exit_marksTheMouthWithTheWideDashedLineAndHatchesTheGore', () => {
  const motorway = createMotorway(netOf(EXIT, EXIT_LINKS));
  const plan = motorway.plan();
  const lw = laneWidth(14, 3, 0);
  const ramp = ofType(plan, LINE.RAMP);
  assert.ok(ramp.length >= 1, 'the wide short-dashed line');
  for (const line of ramp) {
    assert.equal(line.width, MARKING.ramp.width);
    for (const [x, z] of line.pts) {
      assert.ok(x > 284 && x < 316, `across the mouth only: ${x}`);
      assert.ok(near(z, 1.5 * lw, 0.05), `on the right edge of the through lanes: ${z}`);
    }
  }
  // the lane lines run through the node without a gap
  const through = ofType(plan, LINE.LANE).filter((line) => line.pts.every(([, z]) => Math.abs(z) < lw));
  assert.ok(near(totalLength(through), 2 * 700, 1), `two lane lines over the whole 700 m: ${totalLength(through)}`);
  // the gore: bars between the through carriageway's right edge and the ramp's left edge, none on a lane
  assert.equal(plan.gores.length, 1);
  const [gore] = plan.gores;
  assert.ok(gore.bars.length >= 4, `hatched: ${gore.bars.length} bars`);
  for (const bar of gore.bars) {
    assert.equal(bar.width, MARKING.gore.width);
    for (const [x, z] of bar.pts) {
      assert.ok(x > 300 && z > 1.5 * lw - 0.01, `in the wedge behind the node: ${x}, ${z}`);
      assert.equal(motorway.laneAt(x, z, LEVEL.GROUND, 0), null, `a gore bar on a lane at ${x}, ${z}`);
    }
  }
});

test('plan_light_dropsTheGoreHatching', () => {
  const plan = createMotorway(netOf(EXIT, EXIT_LINKS), { light: true }).plan();
  assert.equal(plan.gores.length, 0);
  assert.ok(plan.lines.length > 0 && plan.rails.length > 0);
});

// An entry lane: two lanes, then three for 250 m after a ramp has joined from the right, then two again.
const ENTRY = [
  { pts: [[0, 0], [300, 0]], n: 2, trim: [0, 12] },
  { pts: [[300, 0], [550, 0]], n: 3, trim: [12, 2] },
  { pts: [[550, 0], [900, 0]], n: 2, trim: [2, 0] },
  { pts: [[120, 55], [220, 18], [300, 0]], n: 1, w: 7, trim: [0, 40] }
];
const ENTRY_LINKS = [[0, 1], [1, 2], [3, 1]];

test('plan_entryLane_isSeparatedByTheWideDashedLine', () => {
  const plan = createMotorway(netOf(ENTRY, ENTRY_LINKS)).plan();
  const lw3 = laneWidth(14, 3, 0);
  const beside = ofType(plan, LINE.RAMP).filter((line) => line.pts.every(([x, z]) => x > 311 && x < 549 && near(z, 0.5 * lw3, 0.05)));
  assert.ok(totalLength(beside) > 200, `the line between the entry lane and the through lanes: ${totalLength(beside)} m`);
  const ordinary = ofType(plan, LINE.LANE).filter((line) => line.pts.every(([x, z]) => x > 311 && x < 549 && near(z, 0.5 * lw3, 0.05)));
  assert.equal(ordinary.length, 0, 'not the ordinary lane line there');
});

test('inBox_cutsLinesAndRailsToTheTile', () => {
  const motorway = createMotorway(netOf(STRAIGHT));
  const west = motorway.inBox({ x0: -100, x1: 250, z0: -100, z1: 100 });
  const east = motorway.inBox({ x0: 250, x1: 700, z0: -100, z1: 100 });
  const whole = motorway.plan();
  assert.ok(near(totalLength(west.lines) + totalLength(east.lines), totalLength(whole.lines), 0.01), 'every piece is drawn by exactly one tile');
  assert.ok(near(totalLength(west.rails) + totalLength(east.rails), totalLength(whole.rails), 0.01));
  for (const piece of [...west.lines, ...west.rails]) for (const [x] of piece.pts) assert.ok(x <= 250 + MARKING.step);
  assert.deepEqual(motorway.inBox({ x0: 2000, x1: 2500, z0: 0, z1: 500 }), { lines: [], rails: [], gores: [] });
});

// ---- the frame's own lane network: every rail of every motorway edge against every lane and movement
const LANES_URL = new URL('../poc/webgpu-zuerich/data/lanes.json', import.meta.url);

test('frame_everyMotorwayEdge_noRailStandsOnALane', { skip: !existsSync(LANES_URL) }, () => {
  const net = parseLanes(JSON.parse(readFileSync(LANES_URL, 'utf8')));
  const motorway = createMotorway(net);
  const plan = motorway.plan();
  let posts = 0;
  const bad = [];
  for (const rail of plan.rails) {
    assert.equal(rail.level, LEVEL.GROUND);
    assert.ok(lengthOf(rail.pts) >= RAIL.minRun - 1e-6, 'no stubs');
    for (let i = 0; i < rail.pts.length; i++) {
      // every post and the middle of every beam between two posts
      const spots = i === 0 ? [rail.pts[0]] : [rail.pts[i], [(rail.pts[i][0] + rail.pts[i - 1][0]) / 2, (rail.pts[i][1] + rail.pts[i - 1][1]) / 2]];
      for (const [x, z] of spots) {
        posts += 1;
        const hit = motorway.laneAt(x, z, LEVEL.GROUND, 0);
        if (hit) bad.push(`${x.toFixed(1)}, ${z.toFixed(1)} on ${hit}`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} of ${posts} rail spots stand on a lane or a junction movement`);
  const km = totalLength(plan.rails) / 1000;
  assert.ok(km > 10, `the frame's motorways have rails: ${km.toFixed(1)} km`);
  assert.ok(totalLength(ofType(plan, LINE.LANE)) > 10000 && totalLength(ofType(plan, LINE.EDGE)) > 20000, 'and lines');
  // no solid edge line through another carriageway's lane
  let crossed = 0;
  for (const line of ofType(plan, LINE.EDGE)) {
    for (const [x, z] of line.pts) if (motorway.foreignLaneAt(x, z, line.level, line.edge) !== null) crossed += 1;
  }
  assert.equal(crossed, 0, 'edge line points inside a lane of another road');
});
