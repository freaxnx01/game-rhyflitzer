// #759: the bus's seats. Pure module, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEAT, BUS_SEATS, seatCount, seatBoxes, seatClashes, boxGeometry } from '../busseats.js';

test('seatCount_BusLayout_Has26Seats', () => { assert.equal(seatCount(BUS_SEATS), 26); });
test('seatClashes_BusLayout_HasNone', () => { assert.deepEqual(seatClashes(BUS_SEATS, seatBoxes(BUS_SEATS)), []); });
test('seatBoxes_OneSeat_CushionBackAndPedestal', () => {
  const b = seatBoxes({ ...BUS_SEATS, rows: [{ x: 1, seats: [0.5] }] });
  assert.equal(b.filter((x) => x.part === 'seat').length, 2);
  assert.equal(b.filter((x) => x.part === 'frame').length, 1);
  const top = Math.max(...b.filter((x) => x.part === 'seat').map((x) => x.at[1] + x.size[1] / 2));
  assert.ok(Math.abs(top - (SEAT.floorY + SEAT.lift + 0.4)) < 1e-9);   // the back's top
  const frame = b.find((x) => x.part === 'frame');
  assert.ok(Math.abs(frame.at[1] - frame.size[1] / 2 - SEAT.floorY) < 1e-9);   // stands on the floor
});
test('seatBoxes_RaisedRow_StandsOnItsOwnFloor', () => {
  const f = seatBoxes({ ...BUS_SEATS, rows: [{ x: -4.1, seats: [0.5], floorY: 0.5 }] }).find((x) => x.part === 'frame');
  assert.ok(Math.abs(f.at[1] - f.size[1] / 2 - 0.5) < 1e-9);
});
test('seatBoxes_PairOnOneSide_SharesOnePedestal', () => {
  const b = seatBoxes({ ...BUS_SEATS, rows: [{ x: 1, seats: [-0.97, -0.51, 0.51, 0.97] }] });
  assert.equal(b.filter((x) => x.part === 'frame').length, 2);
});
test('seatClashes_SeatInFrontArch_IsReported', () => {
  const l = { ...BUS_SEATS, rows: [{ x: 3.36, seats: [-0.97] }] };
  assert.equal(seatClashes(l, seatBoxes(l)).length > 0, true);
});
test('seatClashes_SeatInFrontDoorOnDoorSide_IsReported', () => {
  const l = { ...BUS_SEATS, rows: [{ x: (BUS_SEATS.doors[0][0] + BUS_SEATS.doors[0][1]) / 2, seats: [0.97] }] };
  assert.equal(seatClashes(l, seatBoxes(l)).length > 0, true);
});
test('seatClashes_SeatOppositeTheDoor_IsFine', () => {
  const l = { ...BUS_SEATS, rows: [{ x: 4.9, seats: [-0.75] }] };
  assert.deepEqual(seatClashes(l, seatBoxes(l)), []);
});
test('seatClashes_SeatThroughTheWall_IsReported', () => {
  const l = { ...BUS_SEATS, rows: [{ x: 1, seats: [1.1] }] };
  assert.equal(seatClashes(l, seatBoxes(l)).length > 0, true);
});
test('boxGeometry_TwoBoxes_24VerticesAnd36IndicesEach', () => {
  const g = boxGeometry([{ part: 'seat', size: [1, 1, 1], at: [0, 0, 0] }, { part: 'seat', size: [2, 1, 1], at: [5, 0, 0] }]);
  assert.equal(g.position.length, 48 * 3); assert.equal(g.normal.length, 48 * 3); assert.equal(g.index.length, 72);
  assert.ok(Math.max(...g.index) < 48);
});
test('boxGeometry_Faces_WindOutward', () => {
  const { position: p, index: ix } = boxGeometry([{ part: 'seat', size: [1, 2, 3], at: [1, 1, 1] }]);
  for (let t = 0; t < ix.length; t += 3) {
    const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => p[3 * ix[t + k] + c]));
    const u = v[1].map((x, c) => x - v[0][c]), w = v[2].map((x, c) => x - v[0][c]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const m = [0, 1, 2].map((c) => (v[0][c] + v[1][c] + v[2][c]) / 3 - 1);   // centroid minus the box centre
    assert.ok(n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0, `face ${t / 3} winds inward`);
  }
});
