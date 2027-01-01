// #2876: a street in the open beside a gallery (the Wasserwerkstrasse between its two mouths) and the level junction in front of the Milchbucktunnel's
// exit there. The 4 m grid smears the walls beside both over the carriageway: the street lay up to 4 m over its own level and partly in the tube, the
// exit's cutting and its wings took five carriageways. zuerich-galleries.js and zuerich-portals.js (behindTheStreets) give the streets their level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asSurveyed, besideTube, galleriesOf, galleryStreetPoints, layGalleries } from '../poc/webgpu-zuerich/js/zuerich-galleries.js';
import { bakeGalleries } from '../poc/webgpu-zuerich/tools/galleries.mjs';
import { buildPortals, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { createTunnelIndex, prepareTube, WALL_THICK } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';

// ---- the rule: two lanes of one gallery along +x at z 4 and 7, each as wide as the whole carriageway, a street at z 0 on their level ----

const lane = (id, z, over = {}) => ({ id, kind: 'road', name: 'Galerie', gallery: true, w: 8, portals: [true, true], pts: [[0, z, 10], [50, z, 11], [100, z, 12]], ...over });
const street = (id, z, level, over = {}) => ({ id, w: 7, pts: [[-20, z], [120, z]], zp: Array.from({ length: 36 }, (_, k) => level + (k * 4 - 20) / 50), ...over });
const LATTICE = { x0: -100, z0: -100, step: 4 };

test('galleriesOf_streetOnTheTubesLevel_found_onTheHillOrPlainTube_not', () => {
  assert.deepEqual(galleriesOf([lane(1, 4)], [street(9, 0, 10.5)]), [{ tunnel: 1, road: 9 }]);
  assert.deepEqual(galleriesOf([lane(1, 4)], [street(9, 0, 16)]), [], 'a street on the hill over it');
  assert.deepEqual(galleriesOf([lane(1, 4, { gallery: false })], [street(9, 0, 10)]), [], 'no gallery');
  assert.deepEqual(galleriesOf([lane(1, 4)], [street(9, -20, 10)]), [], 'a street further off');
});

test('layGalleries_twoLines_areLanesAndLeaveTheStreetItsRoom', () => {
  const laid = layGalleries([lane(1, 4), lane(2, 7)], [street(9, 0, 10)]);
  assert.deepEqual(laid.map(({ w, streets }) => [w, streets]), [[5, [9]], [5, [9]]]);
  const near = prepareTube(laid[0]);
  assert.ok(Math.min(...near.line.map(([, z]) => z)) - near.hw - WALL_THICK >= 2.3 - 0.011, JSON.stringify(near.line));
  assert.ok(laid[1].pts.every(([, z], k) => Math.abs(z - laid[0].pts[k][1] - 3) < 0.011), 'the lanes stay together');
  assert.deepEqual(layGalleries(laid, [street(9, 0, 10)]), laid, 'a second bake changes nothing');
  assert.deepEqual(laid.map(asSurveyed), [lane(1, 4), lane(2, 7)]);
  const plain = [lane(1, 4)];
  assert.equal(layGalleries(plain, [])[0].tlm, undefined);
});

test('layGalleries_streetIntoTheMouth_endsInItsMiddle_andAJoinedTunnelComesAlong', () => {
  const into = { id: 8, w: 7, pts: [[-60, 12], [-1, 9]], zp: [10, 10] };
  const joined = lane(3, 4, { gallery: false, name: 'Tunnel', portals: [false, true], pts: [[100, 7, 12], [140, 40, 12]] });
  const [one, two, three] = layGalleries([lane(1, 4), lane(2, 7, { portals: [true, false] }), joined], [street(9, 0, 10), into]);
  assert.ok(Math.abs((one.pts[0][1] + two.pts[0][1]) / 2 - 9) < 0.02, `${one.pts[0]} ${two.pts[0]}`);
  assert.ok(Math.abs(one.pts[1][1] - 5.4) < 0.02, 'past the ease only what the wall needs');
  assert.deepEqual(three.pts[0], two.pts[2]);
});

test('galleryStreetPoints_gridPointsUnderTheStreet_lieOnTheTubesFloor', () => {
  const laid = layGalleries([lane(1, 4), lane(2, 7)], [street(9, 0, 10)]);
  const points = [...galleryStreetPoints(laid, [street(9, 0, 10)], LATTICE).values()].flat();
  const at = (x, z) => points.find((point) => point[0] === x && point[1] === z)?.[2];
  assert.equal(at(48, 0), 10.96);
  assert.equal(at(48, 4), 10.96);
  assert.equal(at(48, 8), undefined);
  assert.equal(at(-12, 0), undefined, 'past the gallery the ground stays');
});

test('galleryStreetPoints_streetGoesOnUnderAnotherId_keepsTheLevelUpToTheMouth', () => {
  const ways = [street(9, 0, 10, { pts: [[40, 0], [120, 0]] }), street(7, 0, 10, { pts: [[-20, 0], [40, 0]] }), street(6, 0, 10, { pts: [[40, 0], [40, -60]] })];
  const laid = [{ ...lane(1, 5.5), w: 5, streets: [9] }];
  const points = [...galleryStreetPoints(laid, ways, LATTICE).values()].flat();
  assert.ok(points.some(([x, z, y]) => x === 12 && z === 0 && Math.abs(y - 10.24) < 0.011));
  assert.ok(!points.some(([, z]) => z < -8), 'the side street keeps its ground');
});

// ---- a hill portal whose tube runs along +x, the grid's hill edge smeared out to x -6, a street across in front of it at x -2 ----

const TUBE = { id: 1, kind: 'road', name: '', w: 7, portals: [true, 'edge'], pts: [[-4, 0, 10], [100, 0, 10]] };
const slope = (x) => (x < -6 ? 10 : Math.min(26, 10 + (x + 6) * 0.9));
const across = (x, over = {}) => ({ id: 5, w: 7, pts: [[x, -60], [x, 60]], ...over });

test('buildPortals_streetAcrossInFront_cuttingStartsBehindIt_andTheStreetLiesLevel', () => {
  const [without] = buildPortals([TUBE], slope, LATTICE);
  assert.equal(without.street, undefined);
  const [portal] = buildPortals([TUBE], slope, LATTICE, [across(-6)]);
  assert.equal(portal.cls, 'hill');
  assert.ok(portal.front >= 1.5 && without.front < 0, `front ${without.front} -> ${portal.front}`);
  assert.ok(portal.ring.every(([x]) => x >= -2.5), 'no corner of the cutting lies on the carriageway');
  assert.ok(portal.street.length > 0 && portal.street.every(([x, z, y]) => y === 10 && y <= slope(x)));
  const [tube] = createTunnelIndex([TUBE], [portal]).tubes;
  assert.ok(Math.abs(tube.line[0][0] - (portal.front - 4)) < 0.02, `the tube starts at ${tube.line[0]}`);
  assert.ok(Math.abs(tube.line[0][0] + tube.shell[0] - (portal.face - 4)) < 0.02, 'its lining at the face');
});

test('buildPortals_streetUpOnTheHillOrIntoTheTunnel_cuttingStays', () => {
  const [without] = buildPortals([TUBE], slope, LATTICE);
  assert.equal(buildPortals([TUBE], slope, LATTICE, [across(2)])[0].front, without.front, 'the street lies 7 m over the floor');
  assert.equal(buildPortals([TUBE], slope, LATTICE, [{ id: 6, w: 7, pts: [[-60, 0], [-4, 0]] }])[0].front, without.front);
});

test('createTunnelIndex_hillPortal_noWallBeforeTheFace', () => {
  const portals = buildPortals([TUBE], slope, LATTICE);
  const index = createTunnelIndex([TUBE], portals);
  const before = index.wallsNear(0, 3.8, 0.1, 10).filter((ring) => ring.every(([x, z]) => Math.abs(z) >= 3.4 && Math.abs(z) <= 4.2 && x < portals[0].face - 4));
  assert.deepEqual(before, [], 'an unseen wall in the open cutting');
});

test('createTunnelIndex_joinedTubesOfTwoNames_noWallAcrossEither', () => {
  const other = { ...TUBE, id: 2, name: 'B', pts: [[40, 0, 10.2], [20, 30, 10.2]], portals: [false, 'edge'] };
  const named = { ...TUBE, name: 'A', pts: [[-4, 0, 10], [40, 0, 10]], portals: [true, false] };
  const inTheCrossing = (tunnels) => createTunnelIndex(tunnels).wallsNear(36, 0, 8, 10)
    .filter((ring) => { const [x, z] = [0, 1].map((axis) => ring.reduce((sum, point) => sum + point[axis] / 4, 0)); return x > 30 && x < 39 && z > 0 && z < 4.2; });
  assert.ok(inTheCrossing([named, { ...other, portals: ['edge', 'edge'] }]).length > inTheCrossing([named, other]).length);
  assert.equal(inTheCrossing([named, other]).filter((ring) => ring.every(([x]) => x > 33 && x < 38)).length, 0);
});

// ---- the committed frame ----

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => readFileSync(new URL(name, DATA));
const readJson = (name) => JSON.parse(read(name));
const buffer = (name) => { const file = read(name); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength); };
const tunnelsJson = readJson('tunnels.json');

test('tunnelsData_bakedAgain_isTheCommittedFile_andOnlyTheWasserwerkstrasseIsLaid', () => {
  const baked = bakeGalleries();
  assert.deepEqual(baked, tunnelsJson);
  assert.deepEqual(baked.tunnels.filter((tunnel) => tunnel.streets).map(({ id, streets }) => [id, streets]), [[68, [25956729]], [69, [25956729]]]);
});

const under = readJson('underpasses.json');
const { portals } = readJson('portals.json');
const view = createTiledWorld({
  index: readJson('index.json'), coarse: buffer('coarse.zth'), global: readJson('global.json'),
  tunnels: [...tunnelsJson.tunnels, ...under.tunnels], portals: [...portals, ...under.portals],
  cuttings: [...readJson('cuttings.json').cuttings, ...under.cuttings], railBed: readJson('rail-bed.json').points, roadBed: readJson('road-bed.json').points
});
for (const id of view.wanted(-350, -1370, 330)) view.addTile(id, { json: read(`tiles/${id}.json`).toString(), zth: buffer(`tiles/${id}.zth`), trees: [] });
const roadsOf = (id) => view.loadedIds().flatMap((tile) => view.tile(tile).data.roads.filter((road) => road.id === id));
const tube = (id) => view.tunnels.tubes.find((one) => one.tunnel.id === id);

test('wasserwerkstrasse_besideItsGallery_liesOnTheGallerysFloor', () => {
  const lanes = [tube(68), tube(69)];
  let count = 0;
  for (const road of roadsOf(25956729)) {
    for (let i = 1; i < road.pts.length; i++) {
      const [[ax, az], [bx, bz]] = [road.pts[i - 1], road.pts[i]];
      for (let u = 0; u < 1; u += 0.1) {
        const [x, z] = [ax + (bx - ax) * u, az + (bz - az) * u];
        const near = besideTube(lanes[0], x, z);
        if (!near || near.gap > 9) continue;
        count++;
        const ground = view.bridges.groundAt(x, z, near.floor);
        assert.ok(Math.abs(ground - near.floor) < 0.5, `${ground.toFixed(2)} over the floor ${near.floor.toFixed(2)} at (${x.toFixed(0)}, ${z.toFixed(0)})`);   // up to 4.4 m before
        assert.equal(view.tunnels.inTube(x, z, ground), false, `in the tube at (${x.toFixed(0)}, ${z.toFixed(0)})`);
      }
    }
  }
  assert.ok(count > 40, `${count} samples`);
});

test('milchbuckExit_noStreetInItsCutting', () => {
  const exit = portals.find((portal) => portal.ends.some(({ tunnel, end }) => tunnel === 60 && end === 1));
  for (const id of [90004169, 90070258, 90062597, 27410413]) {
    for (const [x, z] of roadsOf(id).flatMap((road) => road.pts)) {
      const { d, lat } = toLocal(exit, x, z);
      assert.ok(Math.abs(lat) > 15 || d < exit.front - 3.5 + 0.01, `${id} at (${x}, ${z})`);
    }
  }
});

const reversed = (line) => [...line].reverse();
const CITY = [[-193.8, -1245.3], [-220.1, -1263.6], [-244.9, -1283.5], [-257.8, -1296]];   // into the gallery
const WEST = [[-465.9, -1480], [-488.6, -1505.1]];
const STREET = [[-523, -1522.4], [-478.5, -1483.5], [-465.4, -1473.2], [-402.4, -1432.2], [-376, -1410.4], [-334, -1374.2], [-317.7, -1359], [-303, -1342.4],
  [-281.1, -1310.3], [-270.9, -1297.3], [-248.6, -1275.6], [-237.9, -1266.9], [-196.5, -1237.4]];
const WAYS = {
  street: STREET,
  streetBack: reversed(STREET),
  galleryNearLane: [...CITY, ...reversed(tube(68).line), ...WEST],
  galleryFarLane: [...CITY, ...tube(69).line, ...WEST],
  milchbuckEntry: [[-523, -1522.4], [-478.5, -1483.5], [-465.4, -1473.2], ...tube(59).line],
  milchbuckEntryBack: reversed([[-523, -1522.4], [-478.5, -1483.5], [-465.4, -1473.2], ...tube(59).line]),
  milchbuckExit: [...tube(60).line, [-465.9, -1487.2], [-488.6, -1505.1], [-523.2, -1532]],
  milchbuckExitBack: reversed([...tube(60).line, [-465.9, -1487.2], [-488.6, -1505.1], [-523.2, -1532]]),
  junction: [[-451.9, -1474.8], [-459.4, -1480.4], [-465.9, -1487.2], [-488.6, -1505.1], [-520, -1533]]
};
for (const [name, line] of Object.entries(WAYS)) {
  test(`${name}_carDrivesThrough_noFallStopOrStep`, () => {
    const way = line.slice(1).flatMap(([x, z], k) => {
      const [ax, az] = line[k];
      const n = Math.max(1, Math.round(Math.hypot(x - ax, z - az) / 4));
      return Array.from({ length: n }, (_, i) => [ax + ((x - ax) * i) / n, az + ((z - az) * i) / n]);
    });
    way.push(line[line.length - 1]);
    const sim = createCarSim(view);
    const P = sim.P;
    sim.setPose({ x: way[0][0], z: way[0][1], th: Math.atan2(way[1][1] - way[0][1], way[1][0] - way[0][0]) });
    P.y = view.tunnels.floorAt(P.x, P.z, view.tunnels.roadTubeFloorAt(P.x, P.z) ?? Infinity) ?? P.y;
    let next = 1;
    for (let i = 0; i < 60 * 90 && next < way.length; i++) {
      while (next < way.length && Math.hypot(P.x - way[next][0], P.z - way[next][1]) < 3.5) next++;
      if (next === way.length) break;
      let turn = Math.atan2(way[next][1] - P.z, way[next][0] - P.x) - P.th;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const { x, y, z } = P;
      const speed = Math.hypot(P.vx, P.vz);
      sim.step({ gas: speed < (Math.abs(turn) > 0.5 ? 5 : 12) ? 1 : 0, brake: 0, steer: turn > 0.03 ? 1 : turn < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
      const where = `at (${P.x.toFixed(0)}, ${P.z.toFixed(0)})`;
      const step = Math.abs(P.y - y) - 0.35 * Math.hypot(P.x - x, P.z - z);
      assert.ok(step < 0.3, `a step of ${(P.y - y).toFixed(2)} m ${where}`);
      assert.ok(speed - Math.hypot(P.vx, P.vz) < 2, `hit a wall at ${speed.toFixed(1)} m/s ${where}`);
    }
    assert.equal(next, way.length, `stuck at (${P.x.toFixed(1)}, ${P.z.toFixed(1)})`);
  });
}
