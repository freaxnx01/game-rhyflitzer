// PoC Zürich (#1590): the surfaces of a tunnel -- a road tube's floor ribbon, ceiling, side walls and light strips, the head wall
// around every portal, the wall that closes an end the frame box cut off, and the black void behind a rail portal. Pure geometry,
// no three.js: the plain positions/indices the tile stage turns into meshes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, MOUTH } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { tunnelGeometry, TUBE } from '../poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js';

// A straight tube along x, rising 2 m over its 100 m, with a portal at each end; the box holds all of it.
const ROAD = Object.freeze({ id: 1, kind: 'road', name: 'A', cls: '4m Strasse', w: 7, pts: [[0, 0, 10], [100, 0, 12]], portals: [true, true] });
const RAIL = Object.freeze({ ...ROAD, kind: 'rail', name: 'B', cls: 'Normalspur', w: 5 });
const BOX = Object.freeze({ x0: -50, z0: -50, x1: 150, z1: 50 });
const HILL = () => 18;             // terrain well over the tube
const floorAt = (x) => 10 + 0.02 * Math.min(Math.max(x, 0), 100);
const halfWidth = ROAD.w / 2;

const vertices = ({ positions }) => Array.from({ length: positions.length / 3 }, (_, k) => positions.slice(k * 3, k * 3 + 3));

function centroids({ positions, indices }) {
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => indices[t + k] * 3);
    const mean = (offset) => corners.reduce((sum, at) => sum + positions[at + offset], 0) / 3;
    out.push([mean(0), mean(1), mean(2)]);
  }
  return out;
}

const triangles = (parts) => Object.values(parts).reduce((sum, part) => sum + part.indices.length / 3, 0);

test('tunnelGeometry_roadTube_floorLiesOnTheTunnelFloorAndReachesOutOfBothPortals', () => {
  const { floor } = tunnelGeometry([ROAD], BOX, HILL);
  const xs = vertices(floor).map(([x]) => x);
  assert.ok(Math.abs(Math.min(...xs) + MOUTH) < 1e-6, `starts at ${Math.min(...xs)}`);
  assert.ok(Math.abs(Math.max(...xs) - (100 + MOUTH)) < 1e-6, `ends at ${Math.max(...xs)}`);
  for (const [x, y] of vertices(floor)) assert.ok(Math.abs(y - (floorAt(x) + TUBE.lift)) < 1e-6, `y ${y} at x ${x}`);
});

test('tunnelGeometry_roadTube_hasACeilingSideWallsAndALightStripEveryTwelveMetres', () => {
  const { walls, lights } = tunnelGeometry([ROAD], BOX, HILL);
  const ys = vertices(walls).map(([, y]) => y);
  assert.ok(Math.abs(Math.min(...ys) - 10) < 1e-6, `lowest ${Math.min(...ys)}`);
  assert.ok(Math.abs(Math.max(...ys) - (12 + CEILING.road)) < 1e-6, `highest ${Math.max(...ys)}`);
  // both sides stand at the edge of the carriageway
  const zs = vertices(walls).map(([, , z]) => z);
  assert.ok(Math.abs(Math.min(...zs) + halfWidth) < 1e-6 && Math.abs(Math.max(...zs) - halfWidth) < 1e-6, `${Math.min(...zs)} .. ${Math.max(...zs)}`);
  assert.equal(lights.indices.length / 6, Math.floor(100 / TUBE.light.spacing) + 1);
  for (const [, y, z] of centroids(lights)) {
    assert.ok(Math.abs(z) < halfWidth, `strip ${z} m off the axis`);
    assert.ok(y > 10 + CEILING.road - TUBE.light.drop - 1e-6, `strip at ${y}, not under the ceiling`);
  }
});

test('tunnelGeometry_portal_headWallStandsOverTheMouthAndLeavesTheTubeOpen', () => {
  const { portals } = tunnelGeometry([ROAD], BOX, HILL);
  for (const mouth of [0, 100]) {
    const wall = centroids(portals).filter(([x]) => Math.abs(x - mouth) < 1e-6);
    assert.ok(wall.length > 0, `no head wall at the mouth x = ${mouth}`);
    const floor = floorAt(mouth);
    const top = Math.max(...vertices(portals).filter(([x]) => Math.abs(x - mouth) < 1e-6).map(([, y]) => y));
    // the terrain over the mouth is higher than the ceiling here, so the hill is what the wall has to reach over
    assert.ok(top >= Math.max(HILL(), floor + CEILING.road) + TUBE.portal.over - 1e-6, `top ${top} at x = ${mouth}`);
    // the opening is the tube's width: under the arch's springing line nothing stands between the carriageway's edges
    const low = wall.filter(([, y]) => y < floor + CEILING.road - TUBE.portal.arch);
    assert.ok(Math.min(...low.map(([, , z]) => Math.abs(z))) >= halfWidth, 'the head wall reaches into the opening');
    assert.ok(Math.min(...low.map(([, , z]) => Math.abs(z))) <= halfWidth + TUBE.portal.side, 'the head wall misses the opening');
  }
});

test('tunnelGeometry_railTube_isAPortalWithABlackVoid_withoutATube', () => {
  const parts = tunnelGeometry([RAIL], BOX, HILL);
  for (const key of ['floor', 'walls', 'lights']) assert.equal(parts[key].indices.length, 0, `rail got ${key}`);
  assert.ok(parts.portals.indices.length > 0);
  assert.equal(parts.voids.indices.length / 6, 2);
  // the void stands TUBE.voidDepth m behind each mouth, as high as the rail ceiling
  const xs = vertices(parts.voids).map(([x]) => x);
  assert.ok(Math.abs(Math.min(...xs) - TUBE.voidDepth) < 1e-6, `nearest void plane at ${Math.min(...xs)}`);
  assert.ok(Math.abs(Math.max(...xs) - (100 - TUBE.voidDepth)) < 1e-6, `farthest void plane at ${Math.max(...xs)}`);
  const ys = vertices(parts.voids).map(([, y]) => y);
  assert.ok(Math.abs(Math.max(...ys) - (floorAt(100 - TUBE.voidDepth) + CEILING.rail)) < 1e-6, `top ${Math.max(...ys)}`);
});

test('tunnelGeometry_edgeEnd_isClosedByAWallAcrossTheTube', () => {
  const { walls } = tunnelGeometry([{ ...ROAD, portals: [true, 'edge'] }], BOX, HILL);
  const across = (mouth) => centroids(walls).filter(([x, , z]) => Math.abs(x - mouth) < 1e-6 && Math.abs(z) < halfWidth);
  assert.ok(across(100).length > 0, 'the clipped end stands open');
  assert.deepEqual(across(0), [], 'the portal end is walled up');
});

test('tunnelGeometry_pieceBeyondTheBoxReach_isLeftToTheNeighbourTile', () => {
  // the tube's body reaches w/2 past its axis, so that much and TUBE.reach past the box edge still belongs to this tile
  const past = TUBE.reach + halfWidth;
  const inReach = { ...ROAD, pts: ROAD.pts.map(([x, , y]) => [x, BOX.z1 + past - 1, y]) };
  const beyond = { ...ROAD, pts: ROAD.pts.map(([x, , y]) => [x, BOX.z1 + past + 1, y]) };
  assert.ok(triangles(tunnelGeometry([inReach], BOX, HILL)) > 0);
  assert.equal(triangles(tunnelGeometry([beyond], BOX, HILL)), 0);
});
