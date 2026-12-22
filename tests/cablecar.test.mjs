// #581: the Seilbahn Sisslerfeld -- its route over the Rhine, the rope's sag and the ride. Pure module, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CABLECAR, ropeLength, ropeAt, canBoard, boardRide, rideStep, scenicCabin, sheaveAt, valleySheaveAt } from '../cablecar.js';

const waiting = () => ({ phase: 'waiting', t: 0 });

// the bank's z where a polyline [[x, z], ...] crosses the given x (the banks run roughly west to east)
function bankZ(line, x) {
  for (let i = 0; i < line.length - 1; i++) {
    const [x0, z0] = line[i], [x1, z1] = line[i + 1];
    if (x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) return z0 + (z1 - z0) * (x - x0) / (x1 - x0);
  }
  return null;
}
// in the world z grows southwards, so a point is in the river while it lies north of the south bank and south of the north bank
const inRhine = (x, z, c = CABLECAR) => {
  const south = bankZ(c.rhine.south, x), north = bankZ(c.rhine.north, x);
  return south !== null && north !== null && z < south && z > north;
};

test('rideStep: nothing moves before boarding', () => {
  const s = rideStep(waiting(), 10);
  assert.equal(s.phase, 'waiting');
  assert.equal(s.t, 0);
});

test('boardRide: E at the waiting cabin starts the ride', () => {
  assert.equal(boardRide(waiting()).phase, 'riding');
});

test('boardRide: a second E while riding changes nothing', () => {
  const riding = boardRide(waiting());
  assert.deepEqual(boardRide(riding), riding);
  const arrived = { phase: 'arrived', t: 1 };
  assert.deepEqual(boardRide(arrived), arrived);
});

test('a ride takes the rope at CABLECAR.speed and arrives at the top station', () => {
  const dt = 0.1, secs = ropeLength() / CABLECAR.speed;
  let s = boardRide(waiting());
  for (let i = 0; i < Math.ceil(secs / dt); i++) { s = rideStep(s, dt); assert.ok(s.t <= 1, `t ran past the top: ${s.t}`); }
  assert.equal(s.phase, 'arrived');
  assert.equal(s.t, 1);
});

test('half way through the ride the cabin is still travelling', () => {
  const dt = 0.1, half = ropeLength() / CABLECAR.speed / 2;
  let s = boardRide(waiting());
  for (let i = 0; i < Math.floor(half / dt); i++) s = rideStep(s, dt);
  assert.equal(s.phase, 'riding');
  assert.ok(s.t > 0.4 && s.t < 0.6, s.t);
});

test('canBoard: only while waiting, and only at the cabin in the valley station', () => {
  const { x, z } = CABLECAR.valley;
  assert.equal(canBoard(x, z, waiting()), true);
  assert.equal(canBoard(x + CABLECAR.board.near - 0.5, z, waiting()), true);
  assert.equal(canBoard(x, z + 20, waiting()), false);
  assert.equal(canBoard(x, z, boardRide(waiting())), false);
  assert.equal(canBoard(x, z, { phase: 'arrived', t: 1 }), false);
});

test('no tower stands in the Rhine -- every support is on one of the two banks', () => {
  assert.ok(CABLECAR.towers.length >= 2, CABLECAR.towers.length);
  for (const t of CABLECAR.towers) assert.equal(inRhine(t.x, t.z), false, `tower in the river: ${JSON.stringify(t)}`);
  for (const s of [CABLECAR.valley, CABLECAR.top]) assert.equal(inRhine(s.x, s.z), false, `station in the river: ${JSON.stringify(s)}`);
});

test('the rope hangs high over the water: its lowest point there clears CABLECAR.clear.water', () => {
  let lowest = Infinity;
  for (let i = 0; i <= 2000; i++) { const p = ropeAt(i / 2000); if (inRhine(p.x, p.z)) lowest = Math.min(lowest, p.y); }
  assert.ok(lowest < Infinity, 'the rope never crosses the river');
  assert.ok(lowest >= CABLECAR.clear.water, `lowest over the water ${lowest.toFixed(1)} < ${CABLECAR.clear.water}`);
});

test('every mast and station keeps CABLECAR.clear.rail from the works railway', () => {
  const [[rx0, rz0], [rx1, rz1]] = CABLECAR.rail;
  const distToRail = (x, z) => {
    const dx = rx1 - rx0, dz = rz1 - rz0, len2 = dx * dx + dz * dz;
    const k = Math.max(0, Math.min(1, ((x - rx0) * dx + (z - rz0) * dz) / len2));
    return Math.hypot(x - (rx0 + dx * k), z - (rz0 + dz * k));
  };
  for (const s of [CABLECAR.valley, CABLECAR.top, ...CABLECAR.towers])
    assert.ok(distToRail(s.x, s.z) >= CABLECAR.clear.rail, `${JSON.stringify(s)} sits on the siding`);
});

test('the line is one real Rhine crossing long', () => {
  const len = ropeLength();
  assert.ok(len > 500 && len < 2000, len);
});

test('ropeAt: t 0 is the waiting cabin, t 1 the top station, and the rope sags between the towers', () => {
  const a = ropeAt(0), b = ropeAt(1);
  assert.ok(Math.hypot(a.x - CABLECAR.valley.x, a.z - CABLECAR.valley.z) < 0.5, a);
  assert.ok(Math.hypot(b.x - CABLECAR.top.x, b.z - CABLECAR.top.z) < 0.5, b);
  const [t0, t1] = CABLECAR.towers;               // the river span: the sag pulls its middle below the straight line
  let mid = null, best = Infinity;
  for (let i = 0; i <= 2000; i++) { const p = ropeAt(i / 2000), d = Math.abs(p.z - (t0.z + t1.z) / 2); if (d < best) { best = d; mid = p; } }
  assert.ok(mid.y < (t0.y + t1.y) / 2 - 1, `no sag over the river: ${mid.y}`);
});

test('the scenery cabins circulate: eight of them, spread over the loop, never standing still', () => {
  assert.equal(CABLECAR.cabins, 8);
  const now = scenicCabin(0, 0), later = scenicCabin(0, 5);
  assert.ok(Math.hypot(now.x - later.x, now.z - later.z) > 1, [now, later]);
  const spots = new Set();   // one loop is up one rope and down the other, so two cabins may be abreast but never in the same spot
  for (let i = 0; i < CABLECAR.cabins; i++) { const p = scenicCabin(i, 0); spots.add(`${Math.round(p.x)}/${Math.round(p.z)}`); }
  assert.equal(spots.size, CABLECAR.cabins, [...spots]);
});

test('the cabin is big enough for a crowd, as the study asked', () => {
  const { w, d, h } = CABLECAR.cabin;
  assert.ok(w >= 2 && d >= 3 && h >= 2.2, CABLECAR.cabin);
});

test('the cabin floor stands on the platform at both stations, not under the ground', () => {
  for (const s of [CABLECAR.valley, CABLECAR.top]) {
    const above = s.y - CABLECAR.cabin.hang - s.g;
    assert.ok(above >= 0 && above <= 1, `cabin floor ${above.toFixed(2)} m over the ground at ${s.x}/${s.z}`);
  }
});

test('sheaveAt: the top wheel sits on the line at the top support and both rope ends lie on its rim', () => {
  const s = sheaveAt(), end = ropeAt(1);
  assert.equal(s.x, CABLECAR.top.x);
  assert.equal(s.z, CABLECAR.top.z);
  assert.equal(s.y, CABLECAR.top.y);
  assert.equal(s.r, CABLECAR.rope.gauge / 2);
  const a = Math.atan2(CABLECAR.top.z - CABLECAR.valley.z, CABLECAR.top.x - CABLECAR.valley.x);
  for (const off of [CABLECAR.rope.gauge / 2, -CABLECAR.rope.gauge / 2]) {     // the two ropes, as rope() in cablecarmesh.js shifts them
    const ex = end.x - Math.sin(a) * off, ez = end.z + Math.cos(a) * off;
    assert.ok(Math.abs(Math.hypot(ex - s.x, ez - s.z) - s.r) < 1e-6, `rope end ${off} is off the rim`);
  }
});

// #1730: the valley wheel is the top one's twin, and the scenery cabins travel round both instead of jumping
const A = Math.atan2(CABLECAR.top.z - CABLECAR.valley.z, CABLECAR.top.x - CABLECAR.valley.x);
const R = CABLECAR.rope.gauge / 2;

test('valleySheaveAt: the valley wheel sits on the line at the valley support and both rope starts lie on its rim', () => {
  const s = valleySheaveAt(), start = ropeAt(0);
  assert.deepEqual([s.x, s.y, s.z, s.r], [CABLECAR.valley.x, CABLECAR.valley.y, CABLECAR.valley.z, R]);
  for (const off of [R, -R]) {
    const ex = start.x - Math.sin(A) * off, ez = start.z + Math.cos(A) * off;
    assert.ok(Math.abs(Math.hypot(ex - s.x, ez - s.z) - s.r) < 1e-6, `rope start ${off} is off the rim`);
  }
});

test('scenicCabin: a cabin never jumps, it goes round both wheels', () => {
  const dt = 0.05, step = CABLECAR.speed * dt;
  let prev = scenicCabin(0, -50), roundTop = 0, roundValley = 0;
  for (let time = -50 + dt; time < 400; time += dt) {   // several whole loops, across the wrap
    const q = scenicCabin(0, time);
    const d = Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
    assert.ok(d < step * 2, `jump of ${d.toFixed(2)} m at t=${time.toFixed(2)}`);
    if (Math.abs(Math.hypot(q.x - CABLECAR.top.x, q.z - CABLECAR.top.z) - R) < 1e-6 && q.y === CABLECAR.top.y) roundTop++;
    if (Math.abs(Math.hypot(q.x - CABLECAR.valley.x, q.z - CABLECAR.valley.z) - R) < 1e-6 && q.y === CABLECAR.valley.y) roundValley++;
    prev = q;
  }
  assert.ok(roundTop > 10 && roundValley > 10, { roundTop, roundValley });
});

test('scenicCabin: the turns pass beyond the rope ends, north at the top and south in the valley', () => {
  const fwd = (q, s) => (q.x - s.x) * Math.cos(A) + (q.z - s.z) * Math.sin(A);   // metres along the line past s
  let top = -Infinity, valley = Infinity;
  for (let time = 0; time < 300; time += 0.05) {
    const q = scenicCabin(0, time);
    top = Math.max(top, fwd(q, CABLECAR.top));
    valley = Math.min(valley, fwd(q, CABLECAR.valley));
  }
  assert.ok(Math.abs(top - R) < 0.05, `top turn reaches ${top}`);
  assert.ok(Math.abs(valley + R) < 0.05, `valley turn reaches ${valley}`);
});

test('scenicCabin: heading is the line on the up rope, reversed on the down rope', () => {
  const apart = (t, u) => Math.abs(Math.atan2(Math.sin(t - u), Math.cos(t - u)));   // the turn from heading u to t
  const L = ropeLength(), P = 2 * L + 2 * Math.PI * R, at = (s) => scenicCabin(0, s / CABLECAR.speed);
  assert.ok(apart(at(L / 2).th, A) < 1e-9);                                 // up rope, mid-way
  assert.ok(apart(at(L + Math.PI * R + L / 2).th, A + Math.PI) < 1e-9);      // down rope, mid-way
  assert.ok(apart(at(L + Math.PI * R / 2).th, A + Math.PI / 2) < 1e-9);      // half-way round the top wheel
  assert.ok(P > 2 * L);
});

test('the cabin glass is clear and drawn after the river (#1957, #2110)', () => {
  const g = CABLECAR.glass;
  assert.equal(g.colour, 0xdcebf2);
  assert.equal(g.opacity, 0.12);
  assert.ok(g.opacity > 0.05 && g.opacity <= 0.15);   // clearly transparent, still a pane
  assert.ok(g.order > 2);                              // the water draws at 0, its current at 2 (game.js roleMesh)
});

test('every mast keeps CABLECAR.clear.forest from the riparian forest and stands on its landward side', () => {
  const edge = CABLECAR.forest;
  const segDist = (x, z, [x0, z0], [x1, z1]) => {
    const dx = x1 - x0, dz = z1 - z0, k = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - (x0 + dx * k), z - (z0 + dz * k));
  };
  const edgeZ = (x) => bankZ(edge, x);   // the edge runs west to east, like the banks
  for (const t of CABLECAR.towers.filter(t => edgeZ(t.x) !== null && t.z > -500)) {   // the Swiss-bank mast(s)
    let d = Infinity;
    for (let i = 0; i < edge.length - 1; i++) d = Math.min(d, segDist(t.x, t.z, edge[i], edge[i + 1]));
    assert.ok(d >= CABLECAR.clear.forest, `mast ${JSON.stringify(t)} is ${d.toFixed(1)} m from the forest`);
    assert.ok(t.z > edgeZ(t.x), `mast ${JSON.stringify(t)} stands inside the forest (north of its edge)`);
  }
});
