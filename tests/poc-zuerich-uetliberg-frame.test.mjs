// #1657 Task 1: the drivable Uetliberg -- Uetlibergstrasse and Gratstrasse from Ringlikon up to the summit, as #1775's
// west frame extension was to bring it inside the frame. The gate of the whole plan (A2): the road must be inside the
// frame; the summit reach is measured against the OSM road's real end (the parking below Uto Kulm -- the plan's 150 m
// assumed the road reaches the top, but the OSM way ends at the parking and the last stretch to Uto Kulm is paths).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const UTO_KULM = { x: -3851, z: 2559 };   // between the observation tower (OSM 334161815) and the hotel (640830946)
const SUMMIT_REACH = 500;                 // the OSM road ends at the summit parking, 400 m from Uto Kulm

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
const index = read('index.json');
const map = read('map.json');

/** The points of every road named in `names`, as [x, z] pairs (map.json stores them flat: x0, z0, x1, z1, ...). */
function pointsNamed(roads, names) {
  const wanted = new Set(names);
  const points = [];
  for (const road of roads) {
    if (!wanted.has(road.n)) continue;
    for (let k = 0; k < road.p.length; k += 2) points.push([road.p[k], road.p[k + 1]]);
  }
  return points;
}

/** Whether (x, z) lies at least `m` inside the frame box. */
function insideBy(frame, x, z, m) {
  return frame.x0 + m <= x && x <= frame.x1 - m && frame.z0 + m <= z && z <= frame.z1 - m;
}

const roads = pointsNamed(map.roads, ['Uetlibergstrasse', 'Gratstrasse']).filter(([x, z]) =>
  Math.hypot(x - UTO_KULM.x, z - UTO_KULM.z) <= 3000);

test('uetlibergRoads_withinThreeKmOfUtoKulm_insideFrameBy50m', () => {
  // the gate of the plan (#1657 A2): #1775's frame holds the whole road up, Ringlikon included
  assert.ok(roads.length > 20, `only ${roads.length} points near Uto Kulm`);
  const frame = index.frame;
  const outside = roads.filter(([x, z]) => !insideBy(frame, x, z, 50));
  assert.deepEqual(outside, []);
});

test('uetlibergRoads_reachSummitArea_within500m', () => {
  // the OSM road ends at the summit parking below Uto Kulm (the plan assumed 150 m; the way's last point measures
  // 400 m from the hotel, the stretch beyond is paths): the road reaches the summit area, not the building
  const nearest = Math.min(...roads.map(([x, z]) => Math.hypot(x - UTO_KULM.x, z - UTO_KULM.z)));
  assert.ok(nearest <= SUMMIT_REACH, `the nearest Uetlibergstrasse point is ${nearest.toFixed(1)} m from Uto Kulm`);
});
