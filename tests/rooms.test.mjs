// #277 / #361: the room template -- pure. node --test tests/rooms.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomLayout, eiffelRoom, ROOMS, ROOM_Y, ROOM_HALF, isRoomLevel, NEXT_ROOMS, shipRing, shipBasin, rimColliders, WATER_LIFT, QUAY, RIM } from '../rooms.js';
import { EIFFEL, ATOMIUM, TITANIC, VASA, LIFT } from '../hideout.js';
import { RALLYHALL } from '../rallyhall.js';
import { INFO } from '../roominfo.js';   // #609
import { STRINGS, translate } from '../strings.js';
import { SPOKE, spokeFrame, spokeSigns } from '../underground.js';

const CAR_R = 2.6, rooms = ROOMS.map((_, k) => roomLayout(k)), room = rooms[0];
const inside = (o, x, z, r = 0) => { const dx = x - o.x, dz = z - o.z, lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c; return Math.abs(lx) <= o.hw + r && Math.abs(lz) <= o.hd + r; };
const blocked = (R, x, z, r = CAR_R) => R.colliders.some(o => !(o.bridge && ROOM_Y < o.y0) && inside(o, x, z, r));   // a car on the floor: an overhead deck (bridge, y0) does not stop it
const toWorld = (R, a, b) => [R.centre[0] + R.frame.f[0] * a + R.frame.v[0] * b, R.centre[1] + R.frame.f[1] * a + R.frame.v[1] * b];   // a: towards the far edge, b: across
const toLocal = (R, x, z) => { const dx = x - R.centre[0], dz = z - R.centre[1]; return [dx * R.frame.f[0] + dz * R.frame.f[1], dx * R.frame.v[0] + dz * R.frame.v[1]]; };
const reach = (R, step = 4) => {   // flood fill in the room's frame from the spawn, 8 neighbours
  const n = Math.ceil((ROOM_HALF + 80) / step), seen = new Set(), [a0, b0] = toLocal(R, R.spawn.x, R.spawn.z), todo = [[Math.round(a0 / step), Math.round(b0 / step)]];
  while (todo.length) { const [i, j] = todo.pop(), k = i + ',' + j; if (seen.has(k) || Math.abs(i) > n || Math.abs(j) > n || blocked(R, ...toWorld(R, i * step, j * step))) continue; seen.add(k); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) todo.push([i + a, j + b]); }
  return { seen, step };
};

test('ROOMS_EightRooms_EiffelAtomiumArtemisVasaFerrisAndTitanicHaveAnObject', () => {
  assert.equal(ROOMS.length, 8); assert.deepEqual(ROOMS.map(r => r.id), ['eiffel', 'atomium', 'room2', 'room3', 'room4', 'room5', 'room6', 'room7']);
  assert.equal(ROOMS[0].object, EIFFEL); assert.equal(ROOMS[0].name, 'La Tour Eiffel');
  assert.equal(ROOMS[1].object, ATOMIUM); assert.equal(ROOMS[1].name, 'Atomium');
  assert.equal(ROOMS[2].object, ARTEMIS); assert.equal(ROOMS[2].name, 'Artemis II'); assert.equal(ROOMS[2].signed, false);
  assert.equal(ROOMS[3].object, VASA); assert.equal(ROOMS[3].name, 'Vasa'); assert.equal(ROOMS[3].signed, false);
  assert.equal(ROOMS[5].object, RALLYHALL); assert.equal(ROOMS[5].name, 'Rally hall'); assert.equal(ROOMS[5].signed, false);
  assert.equal(ROOMS[6].object, FERRIS); assert.equal(ROOMS[6].name, 'Ferris wheel'); assert.equal(ROOMS[6].signed, false);
  assert.equal(ROOMS[7].object, TITANIC); assert.equal(ROOMS[7].name, 'Titanic'); assert.equal(ROOMS[7].signed, false);
  for (const r of ROOMS.slice(4, 5)) { assert.equal(r.object, null); assert.equal(r.name, null); }
  assert.ok(isRoomLevel('eiffel') && isRoomLevel('atomium') && isRoomLevel('room7') && !isRoomLevel('ring') && !isRoomLevel('surface'));
});

test('NEXT_ROOMS_NewObjectsFillFromTheLiftOutwards_LeftAndRightInTurn', () => {
  const off = (k) => { const d = spokeFrame(k).a - LIFT.th; return Math.atan2(Math.sin(d), Math.cos(d)); };   // signed angle off the lift's exit
  assert.deepEqual([...NEXT_ROOMS].sort(), [2, 3, 4, 5, 6, 7]);
  for (const side of [-1, 1]) { const d = NEXT_ROOMS.filter(k => Math.sign(off(k)) === side).map(k => Math.abs(off(k))); assert.deepEqual(d, [...d].sort((x, y) => x - y), 'each side fills outwards'); }
  for (let i = 1; i < NEXT_ROOMS.length - 1; i++) assert.notEqual(Math.sign(off(NEXT_ROOMS[i])), Math.sign(off(NEXT_ROOMS[i - 1])), 'the sides alternate');
  const used = ROOMS.flatMap((r, k) => r.object ? [k] : []), taken = used.filter(k => k > 1);
  assert.deepEqual(taken, [...NEXT_ROOMS.slice(0, taken.length)].sort(), 'the objects beyond Eiffel and Atomium sit in the first NEXT_ROOMS');
});

test('spokeSigns_TheRealRooms_AreKeptAsASurpriseForNow', () => {
  const signs = spokeSigns(ROOMS); assert.deepEqual(signs.map(s => [s.k, s.text]), []);
});

test('roomLayout_FloorIs600mDown500mSquare_PortalAtTheSpokesEnd', () => {
  for (const [k, R] of rooms.entries()) {
    assert.equal(R.y, -600); assert.equal(ROOM_Y, -600); assert.equal(R.groundAt(R.centre[0] + 12, R.centre[1] - 99, 0), -600);
    const sp = spokeFrame(k); assert.ok(Math.hypot(R.portal.c[0] - sp.end[0], R.portal.c[1] - sp.end[1]) < 1e-6, `room ${k} portal`);
    const [a, b] = toLocal(R, ...R.portal.c); assert.ok(Math.abs(a + ROOM_HALF) < 1e-6 && Math.abs(b) < 1e-6, 'the portal is in the middle of the near edge');
    assert.ok(Math.abs(R.frame.f[0] - sp.u[0]) < 1e-9 && Math.abs(R.frame.f[1] - sp.u[1]) < 1e-9, 'the room faces along its spoke');
  }
});

test('roomLayout_TheEiffelTowerIsCentredWithLegCollidersOnTheFeet_EmptyRoomsHaveNone', () => {
  assert.deepEqual([room.tower.x, room.tower.z], room.centre); assert.equal(room.feet.length, 4);
  EIFFEL.feet.forEach(([fx, fz], i) => { assert.equal(room.feet[i].x, room.tower.x + fx); assert.equal(room.feet[i].z, room.tower.z + fz); assert.equal(room.feet[i].hw, EIFFEL.footHw); assert.ok(blocked(room, room.feet[i].x, room.feet[i].z, 0)); });
  for (const R of rooms.filter(r => !r.object)) { assert.equal(R.tower, null); assert.deepEqual(R.feet, []); assert.equal(R.towerView, null); assert.ok(!blocked(R, ...R.centre)); }
});

test('roomLayout_SpaceUnderTheTowerIsDrivable_AndReachableFromThePortal', () => {
  for (const [x, z] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30], [30, 30], [-30, -30]]) assert.ok(!blocked(room, room.tower.x + x, room.tower.z + z), `blocked at ${x},${z}`);
  assert.ok(reach(room).seen.has('0,0'));
});

test('roomLayout_TheTreeRingIsClosed_TheOnlyWayOutIsThePortalTunnel', () => {
  for (const R of [rooms[0], rooms[3], rooms[4]]) {
    const r = reach(R), lim = ROOM_HALF - 3;
    for (const k of r.seen) {
      const [i, j] = k.split(',').map(Number), a = i * r.step, b = j * r.step;
      const inTunnel = a < -lim && Math.abs(b) <= SPOKE.hw && a >= -ROOM_HALF - (SPOKE.len - SPOKE.roomStart);
      assert.ok((Math.abs(a) <= lim && Math.abs(b) <= lim) || inTunnel, `room ${R.k} leaked to ${a},${b}`);
    }
    assert.ok(r.seen.size > 4000, `room ${R.k}: ${r.seen.size} cells`);
    assert.ok([...r.seen].some(k => Number(k.split(',')[0]) * r.step < -ROOM_HALF - 30), 'the portal tunnel is drivable');
  }
});

test('roomLayout_TreesStandInTwoClosedRows_WithAGapOnlyAtThePortal', () => {
  for (const R of [rooms[0], rooms[3], rooms[5]]) {
    const local = R.trees.map(t => [...toLocal(R, t[0], t[1]), t[2]]), cheb = ([a, b]) => Math.max(Math.abs(a), Math.abs(b));
    assert.ok(R.trees.length > 600); for (const t of local) { assert.ok(cheb(t) > ROOM_HALF - 16 && cheb(t) < ROOM_HALF - 2); assert.ok(t[2] >= 8 && t[2] <= 15); }
    const edge = (sel, along) => local.filter(sel).map(along).sort((p, q) => p - q), gaps = (xs) => xs.slice(1).map((x, i) => [x - xs[i], x]);
    for (const [sel, along] of [[t => t[0] > ROOM_HALF - 9, t => t[1]], [t => t[1] > ROOM_HALF - 9, t => t[0]], [t => t[1] < -ROOM_HALF + 9, t => t[0]]]) for (const [g, at] of gaps(edge(sel, along))) assert.ok(g < 7, `gap ${g} at ${at}`);
    const near = gaps(edge(t => t[0] < -ROOM_HALF + 9, t => t[1])), wide = near.filter(([g]) => g >= 7);
    assert.equal(wide.length, 1, 'one gap on the near edge'); assert.ok(Math.abs(wide[0][1] - wide[0][0] / 2) < 4, 'centred on the portal'); assert.ok(wide[0][0] < 2 * (SPOKE.hw + 6) + 7);
  }
});

test('roomLayout_PathsRunFromThePortalToTheCentreAndAroundIt_SpawnFacesIn', () => {
  for (const R of [rooms[0], rooms[3], rooms[4]]) {
    assert.equal(R.paths.length, 2); const [toCentre, loop] = R.paths;
    assert.ok(Math.hypot(toCentre.pts[0][0] - R.portal.c[0], toCentre.pts[0][1] - R.portal.c[1]) < 25, 'starts at the portal');
    const end = toCentre.pts[toCentre.pts.length - 1]; assert.ok(Math.hypot(end[0] - R.centre[0], end[1] - R.centre[1]) < 120);
    assert.ok(loop.pts.length >= 24 && Math.hypot(loop.pts[0][0] - loop.pts[loop.pts.length - 1][0], loop.pts[0][1] - loop.pts[loop.pts.length - 1][1]) < 1e-6);
    const [a] = toLocal(R, R.spawn.x, R.spawn.z); assert.ok(a > -ROOM_HALF + 15 && a < -ROOM_HALF + 30, 'just inside the tree ring'); assert.ok(!blocked(R, R.spawn.x, R.spawn.z));
    assert.ok(Math.abs(Math.atan2(R.centre[1] - R.spawn.z, R.centre[0] - R.spawn.x) - R.spawn.th) < 1e-6, 'facing the centre');
  }
});

test('roomLayout_TowerViewLooksAtTheTowerFromTheLawn', () => {
  const v = room.towerView, d = Math.hypot(room.tower.x - v.x, room.tower.z - v.z); assert.ok(d > 120 && d < 180, `${d}`);
  assert.ok(Math.abs(Math.atan2(room.tower.z - v.z, room.tower.x - v.x) - v.th) < 0.02); assert.ok(!blocked(room, v.x, v.z));
});

test('roomLayout_CeilingOnlyInThePortalTunnel', () => {
  const R = rooms[1]; assert.equal(R.ceilingAt(...R.centre), null);
  const [x, z] = toWorld(R, -ROOM_HALF - 40, 0); assert.equal(R.ceilingAt(x, z), ROOM_Y + SPOKE.ceiling);
  assert.deepEqual(eiffelRoom().centre, room.centre);
});

const atomium = rooms[1];
test('roomLayout_TheAtomiumIsCentredWithColliderPerBipodFootAndOneForTheCentralColumn', () => {
  assert.deepEqual([atomium.tower.x, atomium.tower.z], atomium.centre); assert.equal(atomium.feet.length, 4);
  ATOMIUM.feet.forEach(([fx, fz, hw], i) => { const f = atomium.feet[i]; assert.equal(f.x, atomium.tower.x + fx); assert.equal(f.z, atomium.tower.z + fz); assert.equal(f.hw, hw); assert.equal(f.h, ROOM_Y + ATOMIUM.footH); assert.ok(blocked(atomium, f.x, f.z, 0)); });
  assert.deepEqual(ATOMIUM.feet[0].slice(0, 2), [0, 0], 'the first one is the central column on the axis');
  const legs = ATOMIUM.feet.slice(1).map(([x, z]) => Math.atan2(z, x) * 180 / Math.PI).sort((a, b) => a - b);
  assert.ok(Math.abs(legs[1] - legs[0] - 120) < 8 && Math.abs(legs[2] - legs[1] - 120) < 8, `the three bipods stand 120 degrees apart: ${legs}`);
  assert.ok(ATOMIUM.h > 95 && ATOMIUM.h < 110, 'life size, the real one is 102 m');
});

test('roomLayout_BetweenTheAtomiumsLegsIsDrivable_AndReachableFromThePortal', () => {
  for (const [x, z] of [[-30, 0], [30, 0], [0, 40], [0, -40], [-30, 40], [-30, -40], [50, 0]]) assert.ok(!blocked(atomium, atomium.tower.x + x, atomium.tower.z + z), `blocked at ${x},${z}`);
  const r = reach(atomium); assert.ok(r.seen.has('0,0') === false, 'the column is solid'); assert.ok(r.seen.size > 4000);
  assert.ok([...r.seen].some(k => { const [i, j] = k.split(',').map(Number); return Math.hypot(i * r.step, j * r.step) < 70; }), 'the car gets up to the legs');
});

test('roomLayout_TheAtomiumsTowerViewLooksAtItFromTheLawn', () => {
  const v = atomium.towerView, d = Math.hypot(atomium.tower.x - v.x, atomium.tower.z - v.z); assert.ok(d > 120 && d < 180, `${d}`);
  assert.ok(Math.abs(Math.atan2(atomium.tower.z - v.z, atomium.tower.x - v.x) - v.th) < 0.02); assert.ok(!blocked(atomium, v.x, v.z));
});

// #421: the Vasa stands dry on its museum cradle -- no water basin. The cradle lifts the keel VASA.keelClear m over the floor, so the car
// drives under the ship from end to end; the hull is solid only from there up, the cradle's feet and the low rails between them are solid
// from the floor. The ship stands turned by VASA.turn: the bow points forward-right, the three-quarter view as you drive in.
const vasa = rooms[3];
const shipToWorld = (R, p, q) => { const t = VASA.turn, c = Math.cos(t), s = Math.sin(t); return toWorld(R, p * c + q * s, -p * s + q * c); };   // p: across the ship (starboard -), q: along it (bow +)
const VASA_FEET = [[-16, 6.52], [-9, 8.71], [-2, 9.72], [5, 9.76], [12, 9.25]];   // scripts/vasa/build.mjs cradle(): along, out -- five feet a side
test('roomLayout_TheVasaIsCentredLifeSizeAndTurned45Degrees_TheBowForwardRight', () => {
  assert.deepEqual([vasa.tower.x, vasa.tower.z], vasa.centre); assert.equal(vasa.basin, null, 'a museum ship stands dry'); assert.deepEqual(vasa.feet, []);
  assert.equal(VASA.length, 69, 'sparred length of the real ship'); assert.equal(VASA.scale, 1);
  assert.equal(VASA.keelClear, 5); assert.deepEqual(VASA.anchor, [0, -VASA.keelClear, 0], 'the cradle feet stand on the floor, the keel 5 m over it');
  assert.ok(Math.abs(VASA.h - (52.5 + VASA.keelClear)) < 0.5, 'main truck 52.5 m above the keel, plus the cradle');
  close45(VASA.turn);
  const [bx, bz] = shipToWorld(vasa, 0, 1), d = [bx - vasa.centre[0], bz - vasa.centre[1]], f = vasa.frame.f, v = vasa.frame.v;
  assert.ok(Math.abs(d[0] * f[0] + d[1] * f[1] - Math.SQRT1_2) < 1e-9 && Math.abs(d[0] * v[0] + d[1] * v[1] - Math.SQRT1_2) < 1e-9, 'the bow points into the room and to the right');
});
function close45(t) { assert.ok(Math.abs(t - Math.PI / 4) < 1e-12, `turn ${t}`); }

test('roomLayout_TheVasaHullIsSolidOnlyAboveTheKeel_TheCarDrivesUnderItEndToEnd', () => {
  assert.equal(vasa.hull.length, VASA.hull.length);
  const t = VASA.turn;
  for (const [i, [along]] of VASA.hull.entries()) {
    const [x, z] = shipToWorld(vasa, 0, along), c = vasa.hull[i];
    assert.ok(Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6, `section ${i} on the turned keel line`);
    assert.equal(c.h, ROOM_Y + VASA.hullH); assert.equal(c.bridge, true); assert.equal(c.y0, ROOM_Y + VASA.keelClear - 1, 'solid from just under the keel up');
    const [ax, az] = shipToWorld(vasa, 1, 0); assert.ok(Math.abs(c.c - (ax - vasa.centre[0])) < 1e-9 && Math.abs(c.s - (az - vasa.centre[1])) < 1e-9, 'the box turns with the ship');
  }
  for (let q = -36; q <= 36; q += 2) assert.ok(!blocked(vasa, ...shipToWorld(vasa, 0, q)), `the lane under the keel is open at ${q}`);
  assert.ok(!blocked(vasa, ...vasa.centre), 'right under the main mast');
});

test('roomLayout_TheVasaCradleFeetAndRailsAreSolid_TheLaneOpensOnlyAtTheEnds', () => {
  for (const side of [-1, 1]) {
    for (const [q, out] of VASA_FEET) assert.ok(blocked(vasa, ...shipToWorld(vasa, side * out, q), 0), `the cradle foot at ${q} is solid`);
    for (let k = 0; k + 1 < VASA_FEET.length; k++) {
      const [q0, o0] = VASA_FEET[k], [q1, o1] = VASA_FEET[k + 1];
      assert.ok(blocked(vasa, ...shipToWorld(vasa, side * (o0 + o1) / 2, (q0 + q1) / 2), 0), `the rail between the feet at ${q0} and ${q1} is solid`);
    }
    assert.ok(!blocked(vasa, ...shipToWorld(vasa, side * 16, 0)), 'open beside the cradle');
  }
  assert.ok(!blocked(vasa, ...shipToWorld(vasa, 0, -30)) && !blocked(vasa, ...shipToWorld(vasa, 0, 30)), 'the car drives under the stern gallery and the bowsprit');
});

test('roomLayout_TheVasaIsReachableAllRoundAndUnderneath_AndTheGravelLoopStaysOffIt', () => {
  const [toShip, loop] = vasa.paths;
  for (const [x, z] of [...toShip.pts, ...loop.pts]) assert.ok(!blocked(vasa, x, z), `the gravel runs into the ship at ${x},${z}`);
  const r = reach(vasa), cell = ([x, z]) => { const [a, b] = toLocal(vasa, x, z); return r.seen.has(Math.round(a / r.step) + ',' + Math.round(b / r.step)); };
  for (const [p, q] of [[0, 0], [0, -8], [0, 8], [-16, 0], [16, 0], [0, 36], [0, -36]]) assert.ok(cell(shipToWorld(vasa, p, q)), `reachable at ${p},${q}`);
  assert.ok(r.seen.size > 4000);
});

const titanic = rooms[7];
test('roomLayout_TheTitanicIsCentredAndLifeSize_WithTwelveHullSectionsAlongTheCrossAxis', () => {
  assert.deepEqual([titanic.tower.x, titanic.tower.z], titanic.centre); assert.equal(titanic.hull.length, TITANIC.hull.length); assert.deepEqual(titanic.feet, []);
  assert.equal(TITANIC.length, 269, 'the real ship is 269 m'); assert.ok(TITANIC.h > 60 && TITANIC.h < 80, 'keel to masthead, the real one is about 73 m');
  const ends = TITANIC.hull.map(([a, hl]) => [a - hl, a + hl]).flat(); assert.ok(Math.abs(Math.min(...ends) + 134.5) < 1 && Math.abs(Math.max(...ends) - 134.5) < 1, 'the sections span the whole length');
  for (const [i, [along, , hw]] of TITANIC.hull.entries()) {
    const [x, z] = toWorld(titanic, 0, along), c = titanic.hull[i];
    assert.ok(Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6); assert.equal(c.h, ROOM_Y + TITANIC.hullH);
    assert.ok(blocked(titanic, x, z, 0)); assert.ok(blocked(titanic, ...toWorld(titanic, hw - 1, along), 0), 'the beam is solid'); assert.ok(!blocked(titanic, ...toWorld(titanic, hw + CAR_R + 1, along)), 'open beside it');
  }
});

test('roomLayout_TheTitanicsHullIsSolid_TheCarDrivesRoundItOnTheQuay_AndReachesBothSides', () => {
  assert.ok(blocked(titanic, ...titanic.centre)); assert.ok(blocked(titanic, ...toWorld(titanic, 0, 130)), 'near the bow or stern');
  const { w, end, lane } = titanic.basin;
  assert.ok(!blocked(titanic, ...toWorld(titanic, 0, lane.end)), 'the quay past the end is open');
  const r = reach(titanic), cell = (a, b) => r.seen.has(Math.round(a / r.step) + ',' + Math.round(b / r.step));
  const q = Math.round((lane.w + 2) / r.step) * r.step, qe = Math.round((lane.end + 2) / r.step) * r.step;
  assert.ok(!cell(0, 0) && cell(-q, 0) && cell(q, 0) && cell(0, qe) && cell(0, -qe), 'both sides and both ends of the quay are reachable'); assert.ok(r.seen.size > 3000);
  assert.ok(!cell(w - 4, 0) && !cell(0, end - 4), 'the water is not reachable');
});

// #422: the ship floats -- the water basin round the hull, kerbed, with the quay lane outside it
test('shipBasin_IsAStadiumRoundTheBeamAtTheWaterline_WithTheLaneAsQuayOutside', () => {
  const beam = Math.max(...TITANIC.hull.map(s => s[2])), b = shipBasin(TITANIC);
  assert.equal(b.waterline, TITANIC.draught); assert.equal(TITANIC.draught, 10.5, 'the real ship drew 10.5 m');
  assert.ok(Math.abs(b.w - (beam + TITANIC.basin)) < 1e-9 && Math.abs(b.end - (TITANIC.length / 2 + TITANIC.basin + 5)) < 1e-9, `${b.w} ${b.end}`);
  assert.equal(b.y, ROOM_Y + WATER_LIFT); assert.ok(WATER_LIFT > 0.08, 'the surface lies above the gravel');
  assert.ok(Math.abs(b.lane.w - b.w - QUAY) < 1e-9 && Math.abs(b.lane.end - b.end - QUAY) < 1e-9, 'the lane runs QUAY m outside the water');
  const r25 = shipRing(TITANIC, 25); assert.ok(Math.abs(r25.w - beam - 25) < 1e-9 && Math.abs(r25.end - TITANIC.length / 2 - 30) < 1e-9 && Math.abs(r25.c + r25.w - r25.end) < 1e-9, 'the old 25 m lane: ends 30 m past bow and stern');
  assert.ok(b.lane.end < ROOM_HALF - 30, 'inside the trees');
});

test('roomLayout_TheTitanicsBasinIsClosedRoundTheShip_ItsKerbBlocksTheCarButNotTheHelicopter', () => {
  const b = titanic.basin, pts = b.pts;
  assert.deepEqual(pts[0], pts[pts.length - 1], 'closed'); assert.equal(b.rim.length, pts.length - 1);
  for (const p of pts) { const [a, bb] = toLocal(titanic, ...p); assert.ok(Math.abs(a) <= b.w + 1e-6 && Math.abs(bb) <= b.end + 1e-6); }
  for (const c of b.rim) { assert.equal(c.h, ROOM_Y + RIM.h); assert.equal(c.low, true); assert.ok(titanic.colliders.includes(c)); }
  assert.ok(blocked(titanic, ...toWorld(titanic, b.w, 0), 0.5) && blocked(titanic, ...toWorld(titanic, 0, b.end), 0.5), 'kerb on the beam side and past the end');
  assert.ok(!blocked(titanic, ...toWorld(titanic, b.w + QUAY, 0)) && !blocked(titanic, ...toWorld(titanic, -b.w - QUAY, 0)), 'the quay is free');
  assert.ok(!blocked(titanic, ...toWorld(titanic, b.w - 6, 0), 0), 'the water inside the kerb is open ground (it is the kerb that keeps the car out)');
  const [[ax, az], [bx, bz]] = [pts[0], pts[1]], [c] = rimColliders([[ax, az], [bx, bz]], 0);
  assert.ok(Math.abs(c.x - (ax + bx) / 2) < 1e-9 && Math.abs(Math.hypot(c.c, c.s) - 1) < 1e-9 && c.hw > Math.hypot(bx - ax, bz - az) / 2, 'one kerb box per segment, overlapping a little');
  for (const [x, z] of titanic.paths[1].pts) assert.ok(!blocked(titanic, x, z), 'the lane stays off the kerb');
});

test('roomLayout_TheTitanicsGravelLaneRoundsTheHullWithoutCrossingIt', () => {
  const [toShip, lane] = titanic.paths;
  for (const [x, z] of lane.pts) assert.ok(!blocked(titanic, x, z), `the lane runs into the hull at ${x},${z}`);
  for (const [x, z] of toShip.pts) assert.ok(!blocked(titanic, x, z), 'the way from the portal is free');
  const [a] = toLocal(titanic, ...toShip.pts[toShip.pts.length - 1]), laneA = lane.pts.map(p => toLocal(titanic, ...p)[0]);
  assert.ok(Math.abs(a + Math.max(...laneA)) < 1, 'the way ends on the lane');
  const bs = lane.pts.map(p => toLocal(titanic, ...p)[1]); assert.ok(Math.max(...bs) > TITANIC.length / 2 && Math.max(...bs) < ROOM_HALF - 30, 'the lane goes round both ends, inside the trees');
});

test('roomLayout_TheTitanicsTowerViewLooksAtItBroadsideFromTheLawn', () => {
  const v = titanic.towerView, d = Math.hypot(titanic.tower.x - v.x, titanic.tower.z - v.z); assert.ok(d > 120 && d < 180, `${d}`); assert.ok(!blocked(titanic, v.x, v.z));
});

// #488: the Artemis II stack and the Orion capsule -- star room 2
import { ARTEMIS } from '../artemis.js';
const artemis = rooms[2];
test('roomLayout_Room2HoldsTheArtemisStackOnTheCentre_AndTheCapsuleBesideIt_UnsignedLikeTheOthers', () => {
  assert.deepEqual([artemis.tower.x, artemis.tower.z], artemis.centre); assert.deepEqual(artemis.feet, []); assert.equal(artemis.hull.length, 0); assert.equal(artemis.basin, null);
  assert.ok(artemis.artemis); assert.deepEqual([artemis.artemis.rocket.x, artemis.artemis.rocket.z], artemis.centre);
  assert.deepEqual([artemis.artemis.capsule.x, artemis.artemis.capsule.z], toWorld(artemis, ...ARTEMIS.capsule.at));
  assert.ok(artemis.towerView && !blocked(artemis, artemis.towerView.x, artemis.towerView.z));
  for (const R of rooms.filter(r => r.k !== 2)) assert.equal(R.artemis, null);
});

test('roomLayout_Room2_MountCoreAndCapsuleAreSolid_TheLawnBetweenAndBothGravelRingsAreFree', () => {
  const D = ARTEMIS.deck.w / 2, C = ARTEMIS.capsule;
  assert.ok(blocked(artemis, ...artemis.centre), 'the core'); assert.ok(blocked(artemis, ...toWorld(artemis, 0, D - 1)), 'the mount edge');
  assert.ok(blocked(artemis, ...toWorld(artemis, ...C.at)), 'the capsule');
  for (const [a, b] of [[0, D + CAR_R + 2], [-D - CAR_R - 2, 0], [C.at[0], C.at[1] + C.hw * Math.SQRT2 + CAR_R + 1], [-30, 20], [95, 0], [0, -95]]) assert.ok(!blocked(artemis, ...toWorld(artemis, a, b)), `free at ${a},${b}`);
  for (const [x, z] of artemis.paths[2].pts) assert.ok(!blocked(artemis, x, z), 'the capsule ring is drivable');
  for (const [x, z] of artemis.paths[1].pts) assert.ok(!blocked(artemis, x, z), 'the 95 m loop is drivable');
});

test('roomLayout_Room2_ThreePaths_TheThirdRingsTheCapsule_AndTheCarReachesRoundBoth', () => {
  assert.equal(artemis.paths.length, 3); const ring = artemis.paths[2]; assert.equal(ring.hw, ARTEMIS.capsule.ring.hw); assert.equal(ring.pts.length, 33);
  for (const [x, z] of ring.pts) assert.ok(Math.abs(Math.hypot(x - artemis.artemis.capsule.x, z - artemis.artemis.capsule.z) - ARTEMIS.capsule.ring.r) < 1e-6);
  const r = reach(artemis), cell = (a, b) => r.seen.has(Math.round(a / r.step) + ',' + Math.round(b / r.step));
  assert.ok(!cell(0, 0), 'the rocket is solid'); assert.ok(cell(40, 0) && cell(0, 40) && cell(0, -40), 'the far side and both sides of the mount');
  const [ca, cb] = ARTEMIS.capsule.at; assert.ok(cell(ca - 12, cb) && cell(ca + 12, cb) && cell(ca, cb + 12) && cell(ca, cb - 12), 'all round the capsule'); assert.ok(r.seen.size > 4000);
});

// #489: ring 2 -- eight empty 1000 m rooms at -1200, levels of their own
import { RINGS, ROOMS2, NEXT_ROOMS2, ROOM2_Y, ROOM2_HALF, isRingLevel, ringOf, ringOfStop, liftStopAt, belowKind, levelY, roomFlyClamp, ROOM_FLY } from '../rooms.js';
import { BELOW_Y } from '../underground.js';
const rooms2 = ROOMS2.map((r, k) => roomLayout(k, r, RINGS[1]));

test('RINGS_Ring1AsBefore_Ring2EightEmptyRoomsTwiceAsWideAtMinus1200', () => {
  assert.deepEqual(RINGS.map(g => [g.id, g.stop, g.y, g.half]), [['ring', 'bottom', -600, 250], ['ring2', 'ring2', -1200, 500]]);
  assert.equal(RINGS[0].rooms, ROOMS); assert.equal(RINGS[1].rooms, ROOMS2);
  assert.deepEqual(ROOMS2.map(r => r.id), ['r2room0', 'r2room1', 'r2room2', 'r2room3', 'r2room4', 'r2room5', 'r2room6', 'r2room7']);
  for (const r of ROOMS2.slice(2, 7)) { assert.equal(r.object, null); assert.equal(r.name, null); }   // #491: room 0 holds the Enterprise, #620: room 1 Deep Space Nine, #811: room 7 the Space Shuttle
  assert.deepEqual(spokeSigns(ROOMS2), [], 'no signs in ring 2');
});

test('roomLayout_EnterpriseRoom_CarriesTheDedicationAndItsCollider', () => {
  const L = rooms2[0]; assert.ok(L.dedication, 'the Enterprise room has the plaque');
  assert.ok(L.colliders.includes(L.dedication.colliders[0]), 'the plaque is solid');
  for (const r of rooms2.slice(1)) assert.equal(r.dedication, null);
  for (const r of ROOMS.map((room, k) => roomLayout(k, room))) assert.equal(r.dedication, null);
});

test('levelHelpers_BothRings_SurfaceAndRooms', () => {
  assert.ok(isRoomLevel('r2room0') && isRoomLevel('r2room7') && isRoomLevel('eiffel') && !isRoomLevel('ring2'));
  assert.ok(isRingLevel('ring') && isRingLevel('ring2') && !isRingLevel('r2room0') && !isRingLevel('surface'));
  assert.equal(ringOf('r2room5').id, 'ring2'); assert.equal(ringOf('atomium').id, 'ring'); assert.equal(ringOf('ring2').id, 'ring2'); assert.equal(ringOf('surface'), null);
  assert.equal(ringOfStop('ring2').id, 'ring2'); assert.equal(ringOfStop('bottom').id, 'ring'); assert.equal(ringOfStop('top'), null);
  assert.deepEqual(['surface', 'ring', 'ring2', 'eiffel', 'r2room3'].map(liftStopAt), ['top', 'bottom', 'ring2', null, null]);
  assert.deepEqual(['surface', 'ring', 'ring2', 'eiffel', 'r2room3'].map(belowKind), ['surface', 'ring', 'ring2', 'room', 'room']);
  assert.deepEqual(['surface', 'ring', 'room6', 'ring2', 'r2room1'].map(levelY), [null, -600, -600, -1200, -1200]);
});

test('roomLayout_Ring1_UnchangedByTheRingParameter', () => {
  for (let k = 0; k < 8; k++) assert.deepEqual(JSON.stringify(roomLayout(k, ROOMS[k], RINGS[0])), JSON.stringify(rooms[k]));
  assert.equal(room.half, 250); assert.equal(room.ring, 'ring'); assert.deepEqual(room.fly, { wall: 225, ceiling: 420 });
});

test('roomLayout_Ring2_ThousandMetreSquareAtItsDepth_PortalAtTheSpokeEnd', () => {
  rooms2.forEach((R, k) => {
    assert.equal(R.id, `r2room${k}`); assert.equal(R.ring, 'ring2'); assert.equal(R.y, ROOM2_Y); assert.equal(R.half, ROOM2_HALF); assert.equal(R.groundAt(), -1200);
    if (k !== 0 && k !== 1 && k !== 7) { assert.equal(R.object, null); assert.equal(R.tower, null); }   // #491: room 0 holds the Enterprise, #620: room 1 Deep Space Nine, #811: room 7 the Space Shuttle
    const sp = spokeFrame(k); assert.deepEqual(R.portal.c, sp.end);
    const [a, b] = toLocal(R, ...sp.end); assert.ok(Math.abs(a + 500) < 1e-6 && Math.abs(b) < 1e-6, 'the portal is 500 m before the centre');
    for (const o of R.colliders) assert.ok(o.h > ROOM2_Y && o.h < BELOW_Y, 'colliders stand at ring 2 depth');
  });
});

test('roomLayout_Ring2_DrivableFromTheSpawnToTheCentreAndTheCorners', () => {
  for (const R of [rooms2[0], rooms2[5]]) {
    assert.ok(!blocked(R, R.spawn.x, R.spawn.z) && !blocked(R, ...R.centre));
    for (const [a, b] of [[450, 450], [450, -450], [-450, 450], [-450, -450], [0, 470]]) assert.ok(!blocked(R, ...toWorld(R, a, b)), `free at ${a}, ${b}`);
    for (const [a, b] of [[499, 0], [0, -499], [-499, 100]]) assert.ok(blocked(R, ...toWorld(R, a, b)), `walled at ${a}, ${b}`);
  }
});

test('roomLayout_Ring2_TwiceTheTreesAlongTheLongerEdge', () => {
  const n1 = rooms[3].trees.length, n2 = rooms2[3].trees.length;
  assert.ok(n2 > 1.9 * n1 && n2 < 2.1 * n1, `${n1} -> ${n2}`);
  for (const [x, z] of rooms2[3].trees) { const [a, b] = toLocal(rooms2[3], x, z); assert.ok(Math.max(Math.abs(a), Math.abs(b)) > 480); }
});

test('roomFlyClamp_Ring2Room_Wall475Ceiling420OverItsFloor', () => {
  const R = rooms2[2], f = R.frame.f, v = R.frame.v; assert.deepEqual(R.fly, { wall: 475, ceiling: ROOM_FLY.ceiling });
  const c = roomFlyClamp(R.centre[0] + f[0] * 9999 + v[0] * 9999, ROOM2_Y + 5000, R.centre[1] + f[1] * 9999 + v[1] * 9999, R);
  const [a, b] = toLocal(R, c.x, c.z); assert.ok(Math.abs(a - 475) < 1e-6 && Math.abs(b - 475) < 1e-6, `${a}, ${b}`); assert.equal(c.y, ROOM2_Y + 420);
  assert.ok(ROOM2_Y + ROOM_FLY.ceiling <= BELOW_Y - 100, 'ring 2 rooms end 100+ m under ring 1');
});

test('NEXT_ROOMS2_AllEight_FromTheLiftOutwards_RightAndLeftInTurn', () => {
  const off = (k) => { const d = spokeFrame(k).a - LIFT.th; return Math.atan2(Math.sin(d), Math.cos(d)); };
  assert.deepEqual([...NEXT_ROOMS2].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  for (const side of [-1, 1]) { const d = NEXT_ROOMS2.filter(k => Math.sign(off(k)) === side).map(k => Math.abs(off(k))); assert.deepEqual(d, [...d].sort((x, y) => x - y), 'each side fills outwards'); }
  assert.ok(off(NEXT_ROOMS2[0]) > 0, 'the first room is right of the exit (as the Eiffel in ring 1)');
  for (let i = 1; i < 8; i++) assert.notEqual(Math.sign(off(NEXT_ROOMS2[i])), Math.sign(off(NEXT_ROOMS2[i - 1])), 'the sides alternate');
});

// #491: the Enterprise in ring-2 room 0 -- a holodeck, no meadow
import { ENTERPRISE } from '../enterprise.js';

test('ROOMS2_RoomZero_HasTheEnterprise_UnsignedWithTheSpaceLook', () => {
  assert.equal(ROOMS2[0].object, ENTERPRISE); assert.equal(ROOMS2[0].name, 'Enterprise'); assert.equal(ROOMS2[0].signed, false); assert.equal(ROOMS2[0].look, 'space');
  assert.equal(NEXT_ROOMS2[0], 0, 'it took the first room in line');
});

test('roomLayout_SpaceLook_NoTreesNoPaths_WallsPortalSpawnAndFlyAsAnyRoom', () => {
  const R = rooms2[0], M = roomLayout(0, { id: 'r2room0', name: null, object: null }, RINGS[1]);   // the same room as a meadow
  assert.equal(R.look, 'space'); assert.equal(M.look, 'meadow');
  assert.deepEqual(R.trees, []); assert.deepEqual(R.paths, []); assert.ok(M.trees.length > 100 && M.paths.length === 2);
  assert.deepEqual(R.tower, { x: R.centre[0], z: R.centre[1] }); assert.equal(R.object, ENTERPRISE); assert.equal(R.basin, null);
  assert.equal(R.colliders.length, M.colliders.length + R.dedication.colliders.length + R.info.colliders.length, 'the ship adds no collider; only the two plaques do');
  assert.deepEqual(R.fly, M.fly); assert.deepEqual(R.portal, M.portal); assert.deepEqual(R.spawn, M.spawn);
});

test('roomLayout_SpaceLook_FreeFromTheSpawnToTheCentreAndEveryCorner', () => {
  const R = rooms2[0];
  assert.ok(!blocked(R, R.spawn.x, R.spawn.z) && !blocked(R, ...R.centre));
  for (const [a, b] of [[450, 450], [450, -450], [-450, 450], [-450, -450], [-125, 0], [0, 240]]) assert.ok(!blocked(R, ...toWorld(R, a, b)), `free at ${a}, ${b}`);
  for (const [a, b] of [[499, 0], [0, -499]]) assert.ok(blocked(R, ...toWorld(R, a, b)), `walled at ${a}, ${b}`);
});

// #513: the Ferris wheel -- star room 6
import { FERRIS } from '../ferris.js';
const ferris = rooms[6];
test('roomLayout_Room6HoldsTheFerrisWheelOnTheCentre_UnsignedLikeTheOthers', () => {
  assert.deepEqual([ferris.tower.x, ferris.tower.z], ferris.centre); assert.deepEqual(ferris.feet, []); assert.equal(ferris.hull.length, 0); assert.equal(ferris.basin, null); assert.equal(ferris.artemis, null);
  assert.ok(ferris.ferris); assert.deepEqual([ferris.ferris.wheel.x, ferris.ferris.wheel.z], ferris.centre);
  assert.ok(ferris.towerView && !blocked(ferris, ferris.towerView.x, ferris.towerView.z));
  for (const R of rooms.filter(r => r.k !== 6)) assert.equal(R.ferris, null);
});

test('roomLayout_Room6_FeetAreSolid_UnderTheWheelAndTheGravelLoopAreFree_TwoPaths', () => {
  for (const c of ferris.ferris.colliders) assert.ok(blocked(ferris, c.x, c.z, 0), 'a foot');
  for (const [a, b] of [[0, 0], [0, 20], [95, 0], [0, -95], [-30, 0]]) assert.ok(!blocked(ferris, ...toWorld(ferris, a, b)), `free at ${a},${b}`);
  assert.equal(ferris.paths.length, 2);
  for (const [x, z] of ferris.paths[1].pts) assert.ok(!blocked(ferris, x, z), 'the 95 m loop is drivable');
});

test('roomLayout_Room6_TheCarReachesBothSidesOfTheWheel', () => {
  const r = reach(ferris), cell = (a, b) => r.seen.has(Math.round(a / r.step) + ',' + Math.round(b / r.step));
  assert.ok(cell(0, 0) && cell(0, 45) && cell(0, -45) && cell(45, 0), 'under the rim and on all sides'); assert.ok(r.seen.size > 4000);
});

test('roomLayout_FerrisRoomSixIsDusk_TheOtherMeadowRoomsStayMeadow', () => {   // #588
  assert.equal(roomLayout(6).look, 'dusk'); assert.equal(roomLayout(0).look, 'meadow'); assert.equal(roomLayout(1).look, 'meadow');
});

// #811: the Space Shuttle Enterprise in launch position -- ring 2, room 7 (the second in line after the Enterprise)
import { SHUTTLE, stackFrame, padLayout } from '../shuttle.js';
const shuttleRoom = rooms2[7], blocked2 = (R, x, z, r = CAR_R) => R.colliders.some(o => !(o.bridge && ROOM2_Y < o.y0) && inside(o, x, z, r));   // a car on the floor
test('ROOMS2_Room7_HoldsTheSpaceShuttle_SecondInLine_UnsignedWithTheSpaceLook_NoPlaque', () => {
  assert.equal(ROOMS2[7].object, SHUTTLE); assert.equal(ROOMS2[7].name, 'Space Shuttle Enterprise'); assert.equal(ROOMS2[7].signed, false);
  assert.equal(ROOMS2[7].look, 'space'); assert.equal(ROOMS2[7].dedication, undefined); assert.equal(NEXT_ROOMS2[1], 7, 'it took the next room in line');
  assert.equal(shuttleRoom.look, 'space'); assert.deepEqual(shuttleRoom.paths, []); assert.deepEqual(shuttleRoom.trees, []);
  assert.ok(shuttleRoom.shuttle); assert.deepEqual([shuttleRoom.shuttle.stack.x, shuttleRoom.shuttle.stack.z], shuttleRoom.centre);
  for (const R of [...rooms, ...rooms2].filter(r => r !== shuttleRoom)) assert.equal(R.shuttle, null);
});

test('roomLayout_ShuttleRoom_HardstandIsSolid_TheTrenchUnderTheRocketAndTheWayInAreFree', () => {
  const H = SHUTTLE.pad.hard, L = padLayout(SHUTTLE), { x: X, z: Z } = stackFrame(shuttleRoom.frame.f, shuttleRoom.frame.v, SHUTTLE.turn);
  const onStack = (a, b) => [shuttleRoom.centre[0] + X[0] * a + Z[0] * b, shuttleRoom.centre[1] + X[1] * a + Z[1] * b];
  for (const [a, b] of [[20, 0], [-20, 30], [40, -40], [L.fss.x, L.fss.z]]) assert.ok(blocked2(shuttleRoom, ...onStack(a, b)), `the hardstand at ${a},${b}`);
  for (let b = -H.d / 2 - 10; b <= H.d / 2 + 10; b += 5) assert.ok(!blocked2(shuttleRoom, ...onStack(0, b)), `the trench is open at ${b}, right under the rocket`);
  assert.ok(blocked2(shuttleRoom, ...onStack(L.trench.x[1] + 1, 0)), 'the trench wall');
  for (const [a, b] of [[H.w / 2 + CAR_R + 2, 0], [-H.w / 2 - CAR_R - 2, 0], [30, H.d / 2 + CAR_R + 2]]) assert.ok(!blocked2(shuttleRoom, ...onStack(a, b)), `free round the hardstand at ${a},${b}`);
  assert.ok(blocked2(shuttleRoom, ...onStack(L.water.x, L.water.z)), 'the water tower');
  for (const [a, b] of [[-200, 0], [-400, 30], [-60, 60]]) assert.ok(!blocked2(shuttleRoom, ...toWorld(shuttleRoom, a, b)), `free on the way in at ${a},${b}`);
  assert.ok(shuttleRoom.towerView && !blocked2(shuttleRoom, shuttleRoom.towerView.x, shuttleRoom.towerView.z));
});

// #859: the rally hall in room 5
const hall = rooms[5];
test('roomLayout_Room5HoldsTheRallyHall_ThePlacementAndTheApronAreWired', () => {
  assert.deepEqual([hall.tower.x, hall.tower.z], hall.centre); assert.deepEqual(hall.feet, []); assert.equal(hall.hull.length, 0); assert.equal(hall.basin, null);
  assert.ok(hall.rallyhall); assert.deepEqual([hall.rallyhall.hall.x, hall.rallyhall.hall.z], hall.centre); assert.equal(hall.rallyhall.cars.length, 3);
  assert.ok(hall.towerView && !blocked(hall, hall.towerView.x, hall.towerView.z));
  for (const R of rooms.filter(r => r.k !== 5)) assert.equal(R.rallyhall, null);
  assert.deepEqual(NEXT_ROOMS, [7, 2, 6, 3, 5, 4]); assert.deepEqual(spokeSigns(ROOMS), []);
  assert.equal(hall.paths.length, 3); const apron = hall.paths[2]; assert.equal(apron.hw, RALLYHALL.apron.hw); assert.equal(apron.pts.length, 2);
  for (const [x, z] of apron.pts) assert.ok(!blocked(hall, x, z), 'the apron is drivable');
});

test('roomLayout_RallyHall_WallsPodiumsBlock_FloorAndApronDrive_FloodFillReachesBothSidesOfEveryPodium', () => {
  for (const [a, b] of [[19.7, 0], [0, 35.7], [0, -35.7], [4, -22], [4, 0], [4, 22]]) assert.ok(blocked(hall, ...toWorld(hall, a, b), 0), `solid at ${a},${b}`);
  for (const [a, b] of [[-5, -11], [4, 11], [12, 0], [-22, 0], [-60, 0], [-95, 0]]) assert.ok(!blocked(hall, ...toWorld(hall, a, b)), `free at ${a},${b}`);
  const r = reach(hall), cell = (a, b) => r.seen.has(Math.round(a / r.step) + ',' + Math.round(b / r.step));
  for (const b of [-22, 0, 22]) { assert.ok(cell(-6, b), `front of the podium at b ${b}`); assert.ok(cell(13, b), `back of the podium at b ${b}`); }
});

// #620: Deep Space Nine in ring-2 room 1 -- the station hovers, the Defiant is docked at it; the room's own fly ceiling
import { DS9 } from '../ds9.js';
const ds9Room = rooms2[1];
test('ROOMS2_Room1_HoldsDeepSpaceNine_ThirdInLine_UnsignedWithTheSpaceLook_NoPlaque', () => {
  assert.equal(ROOMS2[1].object, DS9); assert.equal(ROOMS2[1].name, 'Deep Space Nine'); assert.equal(ROOMS2[1].signed, false);
  assert.equal(ROOMS2[1].look, 'space'); assert.equal(ROOMS2[1].dedication, undefined); assert.equal(NEXT_ROOMS2[2], 1, 'it took the next room in line');
  assert.equal(ds9Room.look, 'space'); assert.deepEqual(ds9Room.paths, []); assert.deepEqual(ds9Room.trees, []);
  assert.deepEqual(ds9Room.tower, { x: ds9Room.centre[0], z: ds9Room.centre[1] });
  assert.deepEqual(spokeSigns(ROOMS2), [], 'still no signs in ring 2');
});

test('roomLayout_Ds9Room_AddsNoCollider_TheCarDrivesUnderTheStation', () => {
  const M = roomLayout(1, { id: 'r2room1', name: null, object: null }, RINGS[1]);   // the same room, empty
  assert.equal(ds9Room.colliders.length, M.colliders.length + ds9Room.info.colliders.length, 'the station hovers 25 m up: nothing of it is solid; only the plaque is');
  assert.deepEqual([ds9Room.feet, ds9Room.hull], [[], []]); assert.equal(ds9Room.basin, null);
  for (const a of [0, 100, 200, 300]) assert.ok(!blocked2(ds9Room, ...toWorld(ds9Room, a, 0)), `free under the station at ${a} m from the centre`);
});

test('roomLayout_FlyCeiling_570InTheDs9RoomOnly_420EverywhereElse', () => {
  assert.deepEqual(ds9Room.fly, { wall: 475, ceiling: DS9.ceiling });
  for (const R of [...rooms, ...rooms2].filter(r => r !== ds9Room)) assert.equal(R.fly.ceiling, ROOM_FLY.ceiling, `${R.ring} room ${R.k}`);
  assert.ok(ROOM2_Y + DS9.ceiling < BELOW_Y, 'the ceiling stays under ring 1\'s floor');
});

// #609: the info plaque at every object room's portal -- one per room with an object, none in an empty room
test('roomLayout_EveryObjectRoom_HasAnInfoPlaque_EmptyRoomsNone', () => {
  for (const L of [...rooms, ...rooms2]) {
    if (!L.object) { assert.equal(L.info, null, L.id); continue; }
    assert.ok(L.info, L.id); assert.ok(L.colliders.includes(L.info.colliders[0]), `${L.id}: the plaque is solid`);
    assert.ok(L.info.wiki.en && L.info.wiki.de, L.id);
    for (const lang of ['en', 'de']) for (const k of [L.info.title, L.info.text]) {
      assert.ok(STRINGS[lang][k], `${lang}.${k}`); assert.ok(translate(lang, k).length <= 160, `${lang}.${k} too long`);
    }
  }
});

test('roomLayout_InfoPlaque_DoesNotTouchTheDedicationOrTheFerrisSign_LaneStaysOpen', () => {
  for (const L of [...rooms, ...rooms2].filter(r => r.info)) {
    const other = [L.dedication, L.ferris && L.ferris.sign].filter(Boolean);
    for (const o of other) assert.ok(Math.hypot(o.x - L.info.x, o.z - L.info.z) > INFO.w + 4, L.id);
    assert.equal(blocked(L, L.spawn.x + L.frame.f[0] * 25, L.spawn.z + L.frame.f[1] * 25), false, `${L.id}: the lane past the plaque is free`);
  }
});

test('strings_InfoMoreAndBarWiki_BothLanguages', () => {
  assert.equal(translate('en', 'infoMore'), 'More on Wikipedia ↗');
  assert.equal(translate('de', 'infoMore'), 'Mehr auf Wikipedia ↗');
  assert.equal(translate('de', 'barWiki'), 'Wikipedia ↗');
});
