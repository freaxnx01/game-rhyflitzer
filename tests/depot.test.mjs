import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DEPOT, footprint, depotLayout, nearestSlot, depotWants, depotStart, inDepot, depotSlabRect, DEPOT_FIELD_GAP, growRect, depotFieldRect } from '../depot.js';
import { selectableIds } from '../carselect.js';
import { TANKER } from '../tanker.js';

const car = (type, r, hl, top = 60, accel = 16) => ({ type, mass: 1, drive: { top, accel, grip: 9 }, collision: hl ? { shape: 'capsule', r, hl } : { shape: 'circle', r } });

test('footprint: a circle is 2r square, a capsule 2(hl + r) long', () => {
  assert.deepEqual(footprint(car('sport', 1.3)), { w: 2.6, l: 2.6 });
  const bus = footprint(car('utility', 1.3, 4.8));
  assert.ok(bus.w === 2.6 && Math.abs(bus.l - 12.2) < 1e-9, bus);
  assert.throws(() => footprint({ collision: { shape: 'box' } }), /collision/);
});

test('depotLayout: short vehicles on the high-z edge from the west, long ones on the low-z edge from the east, noses inwards', () => {
  const defs = { compact: car('everyday', 1.3), hyper: car('sport', 1.3, 0.8, 83.3, 21), bus: car('utility', 1.3, 4.8, 27.8, 4), mini: car('screen', 1.0) };
  const s = Object.fromEntries(depotLayout(Object.keys(defs), defs).map(v => [v.id, v]));
  const x0 = DEPOT.x - DEPOT.len / 2, x1 = DEPOT.x + DEPOT.len / 2, zHigh = DEPOT.z + DEPOT.depth / 2, zLow = DEPOT.z - DEPOT.depth / 2;
  // types in VEHICLE_TYPES order: everyday (compact), sport (hyper), screen (mini) on the high row; bus alone on the low row
  assert.equal(s.compact.th, -Math.PI / 2); assert.equal(s.bus.th, Math.PI / 2);
  assert.ok(Math.abs(s.compact.x - (x0 + 3.8 / 2)) < 1e-9, s.compact.x);            // slot = w + gap, from the strip's west end
  assert.ok(Math.abs(s.hyper.x - (x0 + 3.8 + 3.8 / 2)) < 1e-9, s.hyper.x);
  assert.ok(Math.abs(s.mini.x - (x0 + 7.6 + 3.2 / 2)) < 1e-9, s.mini.x);
  assert.ok(Math.abs(s.compact.z - (zHigh - DEPOT.inset - 2.6 / 2)) < 1e-9, s.compact.z);   // rear 0.5 m inside the edge
  assert.ok(Math.abs(s.bus.x - (x1 - 3.8 / 2)) < 1e-9 && Math.abs(s.bus.z - (zLow + DEPOT.inset + 12.2 / 2)) < 1e-9, s.bus);
});

test('depotLayout: fails fast when the rows would meet or a vehicle is longer than the strip is deep', () => {
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, car('everyday', 1.3)]));
  const long = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`b${i}`, car('utility', 1.3, 4.8)]));
  assert.throws(() => depotLayout(Object.keys({ ...many, ...long }), { ...many, ...long }), /rows/);
  assert.throws(() => depotLayout(['x'], { x: car('utility', 1.3, 15) }), /deep/);
});

test('nearestSlot: the closest parked vehicle within reach, never the driven one', () => {
  const slots = [{ id: 'a', x: 0, z: 0, th: 0, w: 2, l: 4 }, { id: 'b', x: 10, z: 0, th: 0, w: 2, l: 4 }];
  assert.deepEqual(nearestSlot(0, 2, slots, null, 2.5), { id: 'a', d: 1 });
  assert.equal(nearestSlot(0, 2, slots, 'a', 2.5), null);
  assert.equal(nearestSlot(5, 5, slots, null, 2.5), null);
});

test('depotSlabRect: the strip grown by a 3 m apron', () => {
  assert.deepEqual(depotSlabRect(), { x0: DEPOT.x - DEPOT.len / 2 - 3, x1: DEPOT.x + DEPOT.len / 2 + 3, z0: DEPOT.z - DEPOT.depth / 2 - 3, z1: DEPOT.z + DEPOT.depth / 2 + 3 });
});

test('growRect: grows a rect on all four sides by g', () => {
  assert.deepEqual(growRect({ x0: 0, x1: 10, z0: 0, z1: 5 }, 2), { x0: -2, x1: 12, z0: -2, z1: 7 });
});

test('depotFieldRect: the slab grown by DEPOT_FIELD_GAP', () => {
  assert.deepEqual(depotFieldRect(), growRect(depotSlabRect(), DEPOT_FIELD_GAP));
});

test('depotLayout over selectable ids leaves the stand-in out (#830)', () => {
  const defs = { compact: car('everyday', 1.3), hatchback: car('everyday', 1.25), mini: car('screen', 1.0) };
  const ids = selectableIds(Object.keys(defs));
  assert.deepEqual(depotLayout(ids, defs).map(s => s.id).sort(), ['hatchback', 'mini']);
});

// #807: only the nearest slots get a real model, the rest a box
const row = (n, x0 = 0, dx = 10) => Array.from({ length: n }, (_, i) => ({ id: `v${i}`, x: x0 + i * dx, z: 0 }));
const cfg = { ...DEPOT, near: 100, nearMax: 3, keep: 130, keepMax: 4 };

test('depotWants: nearest first, within near, capped, never the driven id', () => {
  const w = depotWants(25, 0, row(20), 'v2', cfg);
  assert.deepEqual(w.load, ['v3', 'v1', 'v4']);              // from x 25: v2 driven, v3 5 m, then v1 / v4 15 m in table order (stable sort)
  assert.ok(!w.keep.has('v2'));
  assert.equal(w.keep.size, 4);
});

test('depotWants: nothing beyond near, keep reaches farther than load', () => {
  assert.deepEqual(depotWants(-115, 0, row(3), null, cfg).load, []);       // v0 is 115 m away
  assert.deepEqual([...depotWants(-115, 0, row(3), null, cfg).keep], ['v0', 'v1']);
});

test('footprint: a vehicle with a trailer is longer than its capsule by at least hitch + length, its origin ahead of the middle', () => {
  const f = footprint(TANKER), front = TANKER.collision.hl + TANKER.collision.r, { hitch, length, tail } = TANKER.trailer;
  assert.equal(f.body, 2 * front);
  assert.ok(f.l >= 2 * front + hitch + length, f);
  assert.ok(Math.abs(f.l - (front + hitch + length + tail)) < 1e-9 && Math.abs(f.off - (hitch + length + tail - front) / 2) < 1e-9, f);   // the nose to the trailer's tail, the origin ahead of the middle
  assert.ok(Math.abs(f.l / 2 - f.off - front) < 1e-9, 'the nose is half a footprint ahead of the middle');
  assert.equal(footprint(car('utility', 1.3, 4.8)).off, undefined);   // no trailer: no offset
});

test('depotLayout: a trailer combination keeps its origin off the middle of its footprint and stays inside the strip', () => {
  const defs = { compact: car('everyday', 1.3), bus: car('utility', 1.3, 4.8, 27.8, 4), tanker: TANKER };
  const s = Object.fromEntries(depotLayout(Object.keys(defs), defs).map(v => [v.id, v]));
  const zLow = DEPOT.z - DEPOT.depth / 2, f = footprint(TANKER);
  assert.equal(s.tanker.th, Math.PI / 2);   // a long vehicle: the low-z edge, nose to the middle
  assert.ok(Math.abs(s.tanker.z - (zLow + DEPOT.inset + f.l / 2 + f.off * Math.sin(s.tanker.th))) < 1e-9, s.tanker);   // the tail 0.5 m inside the edge
  assert.equal(s.tanker.l, f.body); assert.equal(s.tanker.span, f.l);   // the solid and the reach stay the truck's
  for (const v of Object.values(s)) assert.ok(v.z - Math.sin(v.th) * (v.off ?? 0) - v.span / 2 >= zLow - 1e-9 && v.z - Math.sin(v.th) * (v.off ?? 0) + v.span / 2 <= DEPOT.z + DEPOT.depth / 2 + 1e-9, v);
});

// #1301: the depot stands on a quiet meadow, far from every road a driver passes by
const WORLD_URL = new URL('../data/world_hochrhein.json', import.meta.url);
const segDist = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(x - ax - dx * t, z - az - dz * t); };

test('DEPOT: the quiet site at (400, 170), radii that never build on a pass-by (#1301)', () => {
  assert.deepEqual([DEPOT.x, DEPOT.z], [400, 170]);
  assert.equal(DEPOT.build, 190);
  assert.equal(DEPOT.show, 180);
  assert.ok(DEPOT.show >= DEPOT.near + DEPOT.len / 2, 'show reaches every slot a model is wanted for');   // the farthest slot end is near + len/2 out
  assert.ok(DEPOT.build >= DEPOT.show, 'building it always shows it');
});

test('depotStart: the strip\'s west end, mid-depth, facing east down the rows (#1301)', () => {
  assert.deepEqual(depotStart(), { x: DEPOT.x - DEPOT.len / 2 + 2.7, z: DEPOT.z, th: 0 });
  assert.deepEqual(depotStart(), { x: 337.7, z: 170, th: 0 });
});

test('inDepot: true inside the strip plus the pad, false just outside on every side (#1301)', () => {
  const x0 = DEPOT.x - DEPOT.len / 2, x1 = DEPOT.x + DEPOT.len / 2, z0 = DEPOT.z - DEPOT.depth / 2, z1 = DEPOT.z + DEPOT.depth / 2;
  assert.ok(inDepot(DEPOT.x, DEPOT.z, 0), 'the centre');
  assert.ok(inDepot(x0 + 0.1, z0 + 0.1, 0) && inDepot(x1 - 0.1, z1 - 0.1, 0), 'just inside the corners');
  assert.ok(!inDepot(x0 - 0.1, DEPOT.z, 0), 'just out west');
  assert.ok(!inDepot(x1 + 0.1, DEPOT.z, 0), 'just out east');
  assert.ok(!inDepot(DEPOT.x, z0 - 0.1, 0), 'just out south');
  assert.ok(!inDepot(DEPOT.x, z1 + 0.1, 0), 'just out north');
  assert.ok(inDepot(x0 - 2.9, DEPOT.z, 3) && !inDepot(x0 - 3.1, DEPOT.z, 3), 'the pad reaches out');
  assert.ok(inDepot(x0 - 2.9, z1 + 2.9, 3) && !inDepot(x0 - 3.1, z1 + 3.1, 3), 'the pad reaches out diagonally');
});

test('depot site: every public road stays clear of the build radius, nothing stands on the strip (#1301)', { skip: !existsSync(WORLD_URL) }, () => {
  const w = JSON.parse(readFileSync(WORLD_URL, 'utf8'));
  // a public road = every class a driver passes by, except the six quiet ones
  const quiet = ['service', 'footway', 'path', 'steps', 'cycleway', 'pedestrian'];
  for (const r of w.roads) {
    if (quiet.includes(r.cls)) continue;
    const d = Math.min(...r.pts.slice(1).map((b, i) => segDist(DEPOT.x, DEPOT.z, ...r.pts[i], ...b)));
    assert.ok(d > DEPOT.build + 20, `road ${r.id} (${r.cls}) is only ${d.toFixed(1)} m from the depot centre`);
  }
  const g = 20, x0 = DEPOT.x - DEPOT.len / 2 - g, x1 = DEPOT.x + DEPOT.len / 2 + g, z0 = DEPOT.z - DEPOT.depth / 2 - g, z1 = DEPOT.z + DEPOT.depth / 2 + g;
  const touches = (ring) => (ring ?? []).some(([px, pz]) => px >= x0 && px <= x1 && pz >= z0 && pz <= z1);
  for (const b of w.buildings) assert.ok(!touches(b.ring), `building w${b.id} touches the depot strip`);
  for (const f of w.forests) assert.ok(!touches(f.ring), 'a forest touches the depot strip');
  for (const p of w.parking) assert.ok(!touches(p.ring), `car park w${p.id} touches the depot strip`);
});

test('jumpRamp_NewSite_ClearOfDepotAndBuildRadius (#1409)', () => {
  const a = JSON.parse(readFileSync(new URL('../pipeline/anchors.json', import.meta.url))).landmarks.jumpRamp.game;
  assert.deepEqual(a, [265.0, -50.0]);
  if (existsSync(WORLD_URL)) { const r = JSON.parse(readFileSync(WORLD_URL)).anchors.landmarks.jumpRamp; assert.deepEqual([r.x, r.z], a); }
  const [x, z] = a, lane = { x0: x - 12.7 - 40, x1: x + 12.7 + 40, z0: z - 17.8, z1: z + 17.8 };
  const slab = { x0: DEPOT.x - DEPOT.len / 2 - 3, x1: DEPOT.x + DEPOT.len / 2 + 3, z0: DEPOT.z - DEPOT.depth / 2 - 3, z1: DEPOT.z + DEPOT.depth / 2 + 3 };
  assert.ok(lane.x1 < slab.x0 || lane.x0 > slab.x1 || lane.z1 < slab.z0 || lane.z0 > slab.z1, 'ramp lane overlaps the depot');
  assert.ok(Math.hypot(lane.x0 - DEPOT.x, z - DEPOT.z) > DEPOT.build, 'J run-up builds the depot');
});
