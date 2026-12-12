import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCharter, charterTrip, charterBusRoute, polylineLength, CHARTER_SPEED } from '../charter.js';

const FILE = JSON.parse(fs.readFileSync(new URL('../marketing/youtube/postauto-suedspange.json', import.meta.url), 'utf8'));
const WORLD = JSON.parse(fs.readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(FILE));

// metres from the point p to the segment a-b
function segDist(a, b, p) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz;
  const u = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dz * u);
}

test('parseCharter accepts the committed Südspange charter (#758)', () => {
  const r = parseCharter(FILE);
  assert.equal(r.ok, true);
  assert.equal(r.charter.route.id, 'charter-suedspange');
  assert.equal(r.charter.trip.to, 'Plattform Sisslerfeld');
  assert.equal(parseCharter(JSON.stringify(FILE)).ok, true);   // text too
});

test('parseCharter rejects a wrong format, too few points, bad stops and negative lead (#758)', () => {
  const bad = [
    (c) => { c.format = 'x'; }, (c) => { c.version = 2; }, (c) => { c.route.pts = [[0, 0]]; },
    (c) => { c.route.pts[3] = [NaN, 1]; }, (c) => { c.route.stops.pop(); },
    (c) => { c.route.stops[1].s = c.route.stops[0].s - 1; }, (c) => { c.route.stops[1].s = 1e6; },
    (c) => { c.lead = -1; }, (c) => { c.trip.to = ''; },
  ];
  for (const edit of bad) { const c = clone(); edit(c); assert.equal(parseCharter(c).ok, false); }
  assert.equal(parseCharter('{not json').ok, false);
});

test('the charter runs from the DSM stop along the Südspange to the Plattform (#758)', () => {
  const pts = FILE.route.pts, len = polylineLength(pts);
  assert.ok(len > 2000 && len < 2800, `length ${len}`);
  assert.ok(Math.abs(FILE.route.stops[1].s - len) < 1);
  assert.ok(Math.hypot(pts[0][0] - 935.8, pts[0][1] + 136.0) < 10);   // the DSM stop
  const plat = WORLD.anchors.landmarks.plattform;
  assert.ok(Math.hypot(pts.at(-1)[0] - plat.x, pts.at(-1)[1] - plat.z) < 60);
  // on the roads, measured against the road segments, not their vertices: a straight road has its vertices
  // hundreds of metres apart, while busRoute only matches a route whose segments lie within PA.reach of a road
  const segs = WORLD.roads.flatMap((r) => r.pts.slice(1).map((b, i) => [r.pts[i], b]));
  for (const p of pts) assert.ok(segs.some(([a, b]) => segDist(a, b, p) < 2), `off road at ${p}`);
  const sp = WORLD.roads.filter((r) => r.n === 'Südspange').flatMap((r) => r.pts);
  assert.ok(sp.every((q) => pts.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1)));   // the whole Südspange
});

test('charterTrip departs lead seconds from now and allows CHARTER_SPEED for the run (#758)', () => {
  const c = parseCharter(FILE).charter, t = charterTrip(c, 36000);
  assert.equal(t.route, 'charter-suedspange');
  assert.equal(t.line, '133'); assert.equal(t.to, 'Plattform Sisslerfeld');
  assert.equal(t.fromOutside, false); assert.equal(t.toOutside, false);
  assert.deepEqual(t.calls[0], ['8572418', 36003, 36003]);
  assert.equal(t.calls[1][0], 'charter-plattform');
  assert.equal(t.calls[1][1], 36003 + Math.ceil(polylineLength(c.route.pts) / CHARTER_SPEED));
});

test('charterBusRoute is the shape busRoute takes (#758)', () => {
  const br = charterBusRoute(parseCharter(FILE).charter);
  assert.deepEqual(Object.keys(br).sort(), ['id', 'line', 'pts', 'stops']);
  assert.equal(br.stops.length, 2);
});
