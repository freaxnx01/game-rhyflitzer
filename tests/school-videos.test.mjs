// #2554: the class visit fallback videos -- the shot list, the camera paths, the event timing and the touch route.
// Pure: no DOM, node --test imports it (the rendering itself is scripts/school_videos.py, on the GPU browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCamPath, buildTrack, sampleTrack } from '../campath.js';
import { decodeMmh2 } from '../mmh2.js';
import { INFO_BOARDS } from '../infoboard.js';
import { projectPoint, mapSvg } from '../marketing/school/mapoverlay.js';

const LIST = JSON.parse(readFileSync(new URL('../marketing/school/videos.json', import.meta.url), 'utf8'));
const IDS = ['1-dorf', '2-dreiecke', '3-karte-welt', '4-infotafel', '5-fahren', '6-menue'];
const byId = (id) => LIST.videos.find((v) => v.id === id);
const pathVideos = () => LIST.videos.filter((v) => v.source === 'path');
const readPath = (video) => JSON.parse(readFileSync(new URL(`../marketing/school/${video.path}`, import.meta.url), 'utf8'));

// the bilinear terrain, as the game's realH (hochrhein-terrain.js) -- copied from tests/attract.test.mjs
const { hdr, data } = decodeMmh2(readFileSync(new URL('../data/terrain_hochrhein.mmh', import.meta.url)));
const terrain = (x, z) => {
  const fx = (x - hdr.x0) / hdr.step, fz = (z - hdr.z0) / hdr.step;
  const i = Math.max(0, Math.min(Math.floor(fx), hdr.w - 2)), j = Math.max(0, Math.min(Math.floor(fz), hdr.h - 2));
  const tx = Math.min(Math.max(fx - i, 0), 1), tz = Math.min(Math.max(fz - j, 0), 1);
  const a = data[j * hdr.w + i], b = data[j * hdr.w + i + 1], c = data[(j + 1) * hdr.w + i], d = data[(j + 1) * hdr.w + i + 1];
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
};

// every building of the OSM world: its ring, the ring's bbox and the highest terrain under that ring, so a camera
// sample can skip the far ones with one comparison (2.5 m is the horizontal clearance the paths must keep)
const WORLD = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
const BUILDINGS = WORLD.buildings.map((b) => {
  const ring = b.ring;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, ground = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    ground = Math.max(ground, terrain(x, z));
  }
  return { id: b.id, h: b.h, ring, minX, maxX, minZ, maxZ, ground };
});

// the true horizontal distance to a ring: the closest point of any edge, 0 when the sample sits inside the footprint
const ringDistance = (x, z, ring) => {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside ? 0 : best;
};

test('shotList_SixVideos_InLessonOrder', () => {
  assert.deepEqual(LIST.videos.map((v) => v.id), IDS);
  for (const v of LIST.videos) assert.ok(typeof v.title === 'string' && v.title.length > 0, `${v.id}: no title`);
});

test('shotList_HtmlVideos_UsePageGrab', () => {
  // the info computer, the map overlay, the touch controls and the menu are HTML, so only a page grab shows them
  for (const id of ['3-karte-welt', '4-infotafel', '5-fahren', '6-menue']) assert.equal(byId(id).grab, 'page', id);
  for (const id of ['1-dorf', '2-dreiecke']) assert.equal(byId(id).grab, 'canvas', id);
});

test('shotList_PathVideos_ParseInHochrheinLast20To60Seconds', () => {
  for (const v of pathVideos()) {
    const read = parseCamPath(readPath(v));
    assert.ok(read.path, `${v.id}: ${read.error}`);
    assert.equal(read.path.region, 'hochrhein', v.id);
    const track = buildTrack(read.path);
    assert.ok(track.duration >= 20 && track.duration <= 60, `${v.id}: ${track.duration.toFixed(1)} s is not 20-60 s`);
  }
});

test('shotList_PathVideos_EveryEventRunsInsideThePath', () => {
  for (const v of pathVideos()) {
    const track = buildTrack(parseCamPath(readPath(v)).path);
    for (const e of v.events ?? []) {
      assert.ok(typeof e.t === 'number' && e.t >= 0, `${v.id}: event at ${e.t} s is before the path`);
      assert.ok(e.t + (e.secs ?? 0) <= track.duration, `${v.id}: event at ${e.t} s (+${e.secs ?? 0}) ends past the path`);
    }
  }
});

test('shotList_PathVideos_ClearTheTerrainAndTheBuildings', () => {
  for (const v of pathVideos()) {
    const track = buildTrack(parseCamPath(readPath(v)).path);
    for (let t = 0; t <= track.duration; t += 0.1) {
      const at = sampleTrack(track, Math.min(t, track.duration));
      const over = at.y - terrain(at.x, at.z);
      assert.ok(over >= 1.5, `${v.id} at ${t.toFixed(1)} s: ${over.toFixed(2)} m over the terrain, under the 1.5 m floor`);
      for (const b of BUILDINGS) {
        if (at.x < b.minX - 2.5 || at.x > b.maxX + 2.5 || at.z < b.minZ - 2.5 || at.z > b.maxZ + 2.5) continue;
        if (at.y > b.ground + b.h + 3) continue;
        const near = ringDistance(at.x, at.z, b.ring);
        assert.ok(near >= 2.5, `${v.id} at ${t.toFixed(1)} s: ${near.toFixed(2)} m from building ${b.id}, y ${at.y.toFixed(1)} not over its ${(b.ground + b.h + 3).toFixed(1)}`);
      }
    }
  }
});

test('infoboard_CloseUp_FacesTheWestBoard', () => {
  const points = parseCamPath(readPath(byId('4-infotafel'))).path.points;
  const last = points[points.length - 1], west = INFO_BOARDS[0];
  const d = Math.hypot(last.x - west.x, last.z - west.z);
  assert.ok(d <= 5, `${d.toFixed(2)} m from the west info board, not a close-up`);
  assert.ok(last.x < west.x, 'the camera does not stand west of the board');
});

test('touchRoute_EndsAtTheSchool', () => {
  const route = byId('5-fahren').route;
  for (let i = 0; i < route.length - 1; i++) {
    const d = Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]);
    assert.ok(d <= 60, `leg ${i + 1} is ${d.toFixed(1)} m long, more than the 60 m the steer follows`);
  }
  const last = route[route.length - 1];
  const d = Math.hypot(last[0] - 1687, last[1] - -393);
  assert.ok(d <= 60, `the route ends ${d.toFixed(1)} m from the school, not there`);
});

// ---------- the OpenStreetMap overlay of video 3 (#2554) ----------
// The map is drawn through the same camera as the game's first frame, so the crossfade lands without a jump.

const CAM = { x: 0, y: 200, z: 0, yaw: -Math.PI / 2, pitch: -80 * Math.PI / 180, fov: 62, width: 1920, height: 1080 };
const AIMED_Z = -200 / Math.tan(80 * Math.PI / 180);   // where the 80-deg-down view axis meets the ground

test('projectPoint_AimedPoint_IsTheCentre', () => {
  const at = projectPoint(CAM, 0, 0, AIMED_Z);
  assert.ok(at, 'the aimed point counts as behind the camera');
  assert.ok(Math.abs(at.x - 960) < 0.01 && Math.abs(at.y - 540) < 0.01, JSON.stringify(at));
});

test('projectPoint_East_IsRightAndNorth_IsUp', () => {
  const mid = projectPoint(CAM, 0, 0, AIMED_Z);
  const east = projectPoint(CAM, 50, 0, AIMED_Z);
  const north = projectPoint(CAM, 0, 0, AIMED_Z - 50);
  assert.ok(east.x > mid.x, 'east must land right of the centre');
  assert.ok(north.y < mid.y, '50 m north must land higher on the screen');
});

test('projectPoint_BehindTheCamera_IsNull', () => {
  assert.equal(projectPoint(CAM, 0, 400, 0), null);
});

test('mapSvg_World_HasRoadNamesAndCredit', () => {
  const cam = { ...CAM, x: 1690, y: 220, z: -360 };
  const svg = mapSvg(WORLD, cam, 20);
  for (const text of ['Schulhausstrasse', 'Hauptstrasse', '© OpenStreetMap-Mitwirkende']) {
    assert.ok(svg.includes(text), `the map SVG lacks ${text}`);
  }
});
