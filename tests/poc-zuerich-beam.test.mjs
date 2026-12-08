/* #1531: double-click on the map beams the car: the click's world point, snapped to the nearest drivable road. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beamTarget, SNAP_M } from '../poc/webgpu-zuerich/js/zuerich-beam.js';

const roads = [
  { n: 'Limmatquai', cls: 'primary', pts: [[0, 0], [100, 0]] },
  { n: 'Weg', cls: 'footway', pts: [[0, 10], [100, 10]] },
  { n: 'Nord', cls: 'residential', pts: [[0, -200], [0, -100]] }
];
const building = { id: 1, ring: [[40, 30], [60, 30], [60, 50], [40, 50]] };
const water = [{ rings: [[[200, 200], [300, 200], [300, 300], [200, 300]]] }];

test('beamTarget_nearARoad_snapsOntoItAndHeadsAlongIt', () => {
  const t = beamTarget({ x: 30, z: 12 }, { roads, buildings: [building], water });
  assert.equal(t.name, 'Limmatquai');   // the footway is not drivable, although it is nearer
  assert.ok(Math.abs(t.x - 30) < 1e-9 && Math.abs(t.z) < 1e-9);
  assert.ok(Math.abs(Math.cos(t.th) - 1) < 1e-9 || Math.abs(Math.cos(t.th) + 1) < 1e-9);
});

test('beamTarget_roadBeyondTheSnapDistance_usesTheClickedPoint', () => {
  const t = beamTarget({ x: 150, z: 150 }, { roads, buildings: [building], water });
  assert.deepEqual([t.x, t.z], [150, 150]);
  assert.equal(t.name, null);
  assert.ok(SNAP_M >= 30 && SNAP_M <= 50);
});

test('beamTarget_insideABuildingWithoutRoad_isRefused', () => {
  assert.equal(beamTarget({ x: 50, z: 40 }, { roads: [], buildings: [building], water }), null);
});

test('beamTarget_insideWaterWithoutRoad_isRefused', () => {
  assert.equal(beamTarget({ x: 250, z: 250 }, { roads, buildings: [building], water }), null);
});

test('beamTarget_clickInsideABuildingNearARoad_snapsToTheRoad', () => {
  const t = beamTarget({ x: 50, z: 32 }, { roads, buildings: [building], water });
  assert.equal(t.name, 'Limmatquai');
});

test('beamTarget_roadDirectionIsOfTheNearestSegment', () => {
  const t = beamTarget({ x: 3, z: -150 }, { roads, buildings: [], water: [] });
  assert.equal(t.name, 'Nord');
  assert.ok(Math.abs(Math.sin(t.th)) > 0.999);
});
