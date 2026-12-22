// #2251: the Intro's car scenes drive in the right-hand lane. The lane offset is baked into
// data/attract-hochrhein.json, so it is checked here against the road it belongs to in data/world_hochrhein.json --
// half a lane (width / 4) to the right of the centreline, nothing eyeballed.
// Right-hand traffic in the whole region (CH and DE), so all car scenes use the right lane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCamPath, buildTrack, sampleTrack } from '../campath.js';
import { dropRepeats, nearestOnPolyline, polylineLength, roadProfileH } from '../world.js';

const WORLD = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
const TRACKS = JSON.parse(readFileSync(new URL('../data/attract-hochrhein.json', import.meta.url), 'utf8'));

const CAR_SCENES = ['sisseln-car', 'postauto-thanks', 'duck-1952', 'sportscar-country', 'boxer-nitro', 'tanker-suedspange'];
const LANE = { min: 0.18, max: 0.35 };     // lateral offset / road width: the right-hand lane, width / 4 in its middle
const REACH = 12;                          // m: how far from a sample a road may be and still be the road it drives on
const HEADING = 25 * Math.PI / 180;        // a road running across the heading is a crossing, not this road
const SAMPLE_STEP = 0.25;                  // s
const HINT_TOLERANCE = 1.5;                // m: the authored y is a hint near the road, not the drawn surface (bridgeAccepts)

// every road of the world file, ready to query: no repeated points (nearestOnPolyline), and the profile's own length
const ROADS = WORLD.roads.map((raw) => {
  const pts = dropRepeats(raw.pts);
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  return { id: raw.id, w: raw.w, zp: raw.zp, zpLen: raw.zp ? polylineLength(pts) : undefined, pts,
           box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
});

const outsideReach = (road, x, z) => x < road.box[0] - REACH || x > road.box[2] + REACH || z < road.box[1] - REACH || z > road.box[3] + REACH;
const segmentHeading = (road, i) => Math.atan2(road.pts[i + 1][1] - road.pts[i][1], road.pts[i + 1][0] - road.pts[i][0]);
// how far two headings are apart, a road driven the other way round counted as the same road (0 .. 90 degrees)
function headingGap(a, b) {
  const turn = Math.abs(((a - b + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
  return Math.min(turn, Math.PI - turn);
}

// the nearest road within REACH that runs along the heading, with the point on its centreline -- null where there is none
function roadUnder(x, z, yaw) {
  let best = null;
  for (const road of ROADS) {
    if (outsideReach(road, x, z)) continue;
    const near = nearestOnPolyline(road.pts, x, z);
    if (near.d > REACH || (best && near.d >= best.near.d)) continue;
    if (headingGap(segmentHeading(road, near.i), yaw) > HEADING) continue;
    best = { road, near };
  }
  return best;
}

// the point `t` metres along a polyline
function pointAlong(pts, t) {
  let walked = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const length = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (walked + length >= t || i === pts.length - 2) {
      const u = length ? Math.min(1, (t - walked) / length) : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u];
    }
    walked += length;
  }
  return pts[0];
}

// how far right of the centreline the sample is, in metres (negative = left of the heading). The right vector is
// (-sin yaw, cos yaw), the same one the tour's follow camera and the drone cam use.
const lateral = (x, z, centre, yaw) => (x - centre[0]) * -Math.sin(yaw) + (z - centre[1]) * Math.cos(yaw);

const vehicleTrack = (id) => buildTrack(parseCamPath(TRACKS.scenes[id].vehicle).path);

// ---------- the coupé drift scene's driving shots (#2393) ----------
// A11: the spin shot is exempt -- the 25-degree heading rule fails while the car rotates on the handbrake. Shots 1
// and 2 run on the 8 m Eikerstrasse (374737894) at width / 4 right of the centreline, so the window holds. The exit
// shot runs on the 5.5 m Lampet road (30804169) with the scouted, approved points (A12, not re-tuned): they sit
// 2.0 m right of the centreline, 0.36 of that narrow road's width, so its window is a touch wider than the 8 m road's.
const COUPE_SHOTS = [
  ['approach', 0, LANE],
  ['chase', 1, LANE],
  ['exit', 3, { min: 0.18, max: 0.40 }],
];

for (const [name, index, lane] of COUPE_SHOTS) {
  test(`ShotLaneTest_coupe-drift_${name}_RightLaneOfTheRoad`, () => {
    const shot = TRACKS.scenes['coupe-drift'].shots[index];
    const track = buildTrack(parseCamPath(shot.vehicle).path);
    let found = 0;
    for (let t = 0; t <= track.duration + 1e-9; t += 0.1) {   // a shot lasts only 3-3.5 s, so it needs the finer step to find 20 samples
      const at = sampleTrack(track, Math.min(t, track.duration));
      const hit = roadUnder(at.x, at.z, at.yaw);
      if (!hit) continue;
      found++;
      const share = lateral(at.x, at.z, pointAlong(hit.road.pts, hit.near.t), at.yaw) / hit.road.w;
      assert.ok(share >= lane.min && share <= lane.max,
        `coupe-drift ${name} at ${t.toFixed(2)} s is ${share.toFixed(3)} of road ${hit.road.id} (w ${hit.road.w} m) right of its centre`);
    }
    assert.ok(found >= 20, `coupe-drift ${name}: only ${found} samples found a road to measure against`);
  });
}

for (const id of CAR_SCENES) {
  test(`LaneTest_${id}_RightLaneOfTheRoad`, () => {
    const track = vehicleTrack(id);
    let found = 0;
    for (let t = 0; t <= track.duration + 1e-9; t += SAMPLE_STEP) {
      const at = sampleTrack(track, Math.min(t, track.duration));
      const hit = roadUnder(at.x, at.z, at.yaw);
      if (!hit) continue;
      found++;
      const share = lateral(at.x, at.z, pointAlong(hit.road.pts, hit.near.t), at.yaw) / hit.road.w;
      assert.ok(share >= LANE.min && share <= LANE.max,
        `${id} at ${t.toFixed(2)} s is ${share.toFixed(3)} of road ${hit.road.id} (w ${hit.road.w} m) right of its centre, not ${LANE.min}-${LANE.max}`);
    }
    assert.ok(found >= 20, `${id}: only ${found} samples found a road to measure against`);
  });

  test(`HeightHint_${id}_NearTheRoadProfile`, () => {
    const points = parseCamPath(TRACKS.scenes[id].vehicle).path.points;
    let checked = 0;
    for (const point of points) {
      const hit = roadUnder(point.x, point.z, point.yaw * Math.PI / 180);
      if (!hit?.road.zp) continue;      // the Sisseln bridge deck has no profile: its height is a deck, not a road
      checked++;
      const profile = roadProfileH(hit.road, hit.near.t);
      assert.ok(Math.abs(point.y - profile) <= HINT_TOLERANCE,
        `${id} point at ${point.x}/${point.z}: y ${point.y} is ${(point.y - profile).toFixed(2)} m off road ${hit.road.id}'s profile ${profile.toFixed(2)}`);
    }
    assert.ok(checked >= 2, `${id}: only ${checked} points sit on a profiled road`);
  });
}
