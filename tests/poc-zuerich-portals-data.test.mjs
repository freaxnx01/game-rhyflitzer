// PoC Zürich (#1940): data/portals.json is what tools/portals.mjs bakes from the committed frame. A re-tile moves the terrain
// under the portals, so the file has to be rebuilt with it -- this test is what turns red when that is forgotten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { bakePortals, FORMAT } from '../poc/webgpu-zuerich/tools/portals.mjs';
import { FOOTPATH, createTunnelIndex, floorAlong, placeAlong } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { PORTAL, toWorld, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { tileOf, tileId, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { tileHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-heights.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';

const committed = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/portals.json', import.meta.url), 'utf8'));
const baked = bakePortals();
const holding = (...ends) => committed.portals.find((portal) =>
  ends.every(([tunnel, end]) => portal.ends.some((have) => have.tunnel === tunnel && have.end === end)));
const width = ([lo, hi]) => hi - lo;

test('portalsJson_isTheRebuildFromTheCommittedTiles', () => {
  assert.equal(committed.format, FORMAT);
  assert.deepEqual(committed, baked, 'data/portals.json is stale: run node poc/webgpu-zuerich/tools/portals.mjs');
});

test('portalsJson_ulmbergWest_isOneHillPortalWithOneOpeningOverBothCarriageways', () => {
  const portal = holding([64, 0], [66, 1]);
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.name, 'Ulmbergtunnel');
  assert.equal(portal.openings.length, 1, JSON.stringify(portal.openings));
  // the two TLM lines are 5.66 m apart and 7 m wide: one opening of about 12.7 m, no pier between the carriageways
  assert.ok(width(portal.openings[0]) > 12.4 && width(portal.openings[0]) < 13, `opening ${width(portal.openings[0])} m wide`);
  assert.ok(portal.face >= 4 && portal.face <= 7, `face at ${portal.face}`);
  // #2043: the ground outside the openings (the left wing's bank) only clears the flared ring at the whole toeReach
  assert.ok(portal.front >= -PORTAL.toeReach && portal.front <= -1, `front at ${portal.front}`);
  assert.equal(portal.ends.length, 2);
});

test('portalsJson_ulmbergEast_isOneHillPortalOverItsFourEnds', () => {
  const portal = holding([64, 1], [65, 1], [66, 0], [67, 0]);
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.ends.length, 4);
  assert.equal(portal.openings.length, 1, JSON.stringify(portal.openings));
});

test('portalsJson_theTwoMouthsInsideTheUlmbergHill_areBuriedAndGetNoWall', () => {
  for (const end of [[65, 0], [67, 1]]) {
    const portal = holding(end);
    assert.equal(portal.cls, 'buried', `${end} is ${portal.cls}`);
    assert.equal(portal.top, null);
  }
});

// #1984: a road end with KEEP.road m of ground on it ends under the street, not in the open -- 56/1 at the Sihlquai, where the
// car drove out of the mouth into solid ground, joins the two Ulmberg ramp ends inside the hill.
test('portalsJson_theEndUnderTheSihlquai_isBuriedToo', () => {
  assert.equal(holding([56, 1]).cls, 'buried');
});

// #2043: faceReach 16 -> 45 turns both ends of the footpath tube 55 into hill portals (cover from d = 39.5 at 55/0 and d = 41 at
// 55/1); the next open road portal's cover (54/1) only starts around d = 61, so nothing else flips.
// #1775: 7 / 3 / 8 over the first frame; the frame that reaches Schlieren and Urdorf adds the Aescher-, Buchegg- and further tunnels
// #2762: 17 / 8 / 15 before three of the ramps with 5 to 7 m of ground over them (59, 66, 70) stood in the open like their neighbours
// 56, 63, 64, 71, 72 and 73: their face lay 34 to 43 m in, and the cutting before it opened the streets over the tunnel
// #2808: 14 / 8 / 18 before the motorway tubes moved beside their inner edge: three Schöneich ramp ends (81/0, 82/1 and 83/1, buried)
// run into the main tube now, its south end 90/0 is a mouth of its own (buried), the twin mouth of the Entlisbergtunnel is two open
// ones with the median between them, and the gallery's north end 54/1 lies in the bank it is built into (hill)
// #2821: 15 / 6 / 18 before the Schöneichtunnel's entry 90/0, 4 m behind the hill's edge, was a mouth in the open instead of a buried one
// #2837: 15 / 5 / 19 before the footpath tube's end 55/1 was closed: its cutting took the streets beside it
test('portalsJson_hasFourteenHillSixBuriedAndNineteenOpenRoadPortals', () => {
  const counts = {};
  for (const portal of committed.portals.filter((p) => p.kind === 'road')) counts[portal.cls] = (counts[portal.cls] ?? 0) + 1;
  assert.deepEqual(counts, { hill: 14, buried: 6, open: 19 });
});

// #2043: both mouths of the footpath tube 55 beside the Ulmberg portals (35 west, 36 east) sat in the hill, or its lining stood free as a
// black box. #2837: the hill covers it only 40 m in, and the cutting before the east face took the Tunnelstrasse and the Angererstrasse. Now the
// streets keep their ground: 55/1 is closed and the tube starts where the hill covers it, 55/0 opens its wings less; the ends that are open
// on purpose stay open -- the rail portal 7 (9/0 + 10/0), 50 (68/0, Wasserwerkstrasse) and the other road ends whose cover never
// starts within faceReach.
test('portalsJson_footpathTubeEnds_areHillOrClosedAndTheLevelEndsStayOpen', () => {
  assert.equal(holding([55, 0]).cls, 'hill');
  const closed = holding([55, 1]);
  assert.equal(closed.cls, 'buried');
  assert.ok(closed.ends[0].s > 35 && closed.ends[0].s < PORTAL.faceReach, `${closed.ends[0].s} m to the hill`);
  const open = [[[9, 0], [10, 0]], [[68, 0]], [[53, 0]], [[53, 1]], [[54, 0]], [[56, 0]], [[57, 0]], [[58, 1]],
    [[68, 1], [69, 0]]];
  for (const ends of open) assert.equal(holding(...ends).cls, 'open', `${JSON.stringify(ends)} is ${holding(...ends).cls}`);
  assert.equal(holding([9, 0], [10, 0]).id, 7);
  assert.equal(holding([68, 0]).id, 50);   // the number moved with the Entlisbergtunnel's second mouth (#2808)
});

// #2043's own point, whatever the class: no lining stands free of the slope.
test('portalsJson_footpathTubeBesideTheUlmberg_liesUnderTheHillAllAlong', () => {
  const tunnels = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/tunnels.json', import.meta.url), 'utf8')).tunnels;
  const tube = createTunnelIndex(tunnels, committed.portals).tubes.find((one) => one.tunnel.id === 55);
  const length = tube.lengths[tube.lengths.length - 1];
  assert.ok(length > 295 && length < 300, `${length} m of the 339 m are left`);
  for (let s = Math.ceil(tube.shell[0]); s <= tube.shell[1]; s += 1) {
    const { x, z, ux, uz } = placeAlong(tube, s);
    for (const lateral of [-tube.hw, 0, tube.hw]) {
      const over = groundAt(x - uz * lateral, z + ux * lateral) - floorAlong(tube, s);
      assert.ok(over >= FOOTPATH.clear, `${over.toFixed(2)} m of ground over the floor ${s} m in, ${lateral} m aside`);
    }
  }
});

// Whether the ground over `portal`'s openings covers its crown (faceCover) and holds for faceHold, starting at some depth no
// more than 20 m in -- the same rule faceAt bakes the face from, just capped short of the raised faceReach (45 m).
function coversWithinTwentyMetres(portal) {
  const [lo, hi] = [portal.openings[0][0], portal.openings[portal.openings.length - 1][1]];
  const covered = (d) => {
    for (let lat = lo; lat <= hi + 1e-9; lat += PORTAL.sample) {
      // NaN (outside the loaded tiles) is not covered, the same way faceAt's `>=` fails it -- a `<` inverted to skip would
      // wrongly default a missing sample to "covered"
      if (!(groundAt(...toWorld(portal, d, lat)) >= portal.crown + PORTAL.faceCover)) return false;
    }
    return true;
  };
  for (let d = 0; d <= 20 - PORTAL.faceHold; d += PORTAL.step) {
    let holds = true;
    for (let hold = d; hold <= d + PORTAL.faceHold + 1e-9; hold += PORTAL.step) {
      if (!covered(hold)) { holds = false; break; }
    }
    if (holds) return true;
  }
  return false;
}

// A portal left `open` stands there on purpose: its cover never holds within the first 20 m of its tube either. One that
// secretly does would be the same free-floating lining box the footpath tube (55) was before this fix.
test('portalsJson_openRoadPortal_coverNeverHoldsWithinTheFirstTwentyMetres', () => {
  for (const portal of committed.portals.filter((p) => p.kind === 'road' && p.cls === 'open')) {
    assert.equal(coversWithinTwentyMetres(portal), false, `portal ${portal.id}: the cover holds within 20 m but it is classed open`);
  }
});

// #1984: the three ends of the Milchbuck junction (59/1, 60/0, 61/0) are joins under the street, not mouths -- no portal names them.
test('portalsJson_namesNoEndOfTheMilchbuckJunction', () => {
  for (const end of [[59, 1], [60, 0], [61, 0]]) assert.equal(holding(end), undefined, `${end} still has a portal`);
});

test('portalsJson_everyRailPortalStandsInTheOpenOrIsBuriedUnderTheStreet', () => {
  const rail = committed.portals.filter((portal) => portal.kind === 'rail');
  assert.equal(rail.length, 36);   // 28 in the first frame (#1775: 8 more in the west and north strips)
  assert.deepEqual([...new Set(rail.map((portal) => portal.cls))].sort(), ['buried', 'open']);
  // #2777: the rail ends the ground has closed over (1 to 19.7 m over the crown) -- no wall, no batter
  assert.deepEqual(rail.filter((portal) => portal.cls === 'buried').map((portal) => portal.id), [8, 15, 16, 17, 18, 20, 21]);
  for (const portal of rail.filter((p) => p.cls === 'buried')) {
    assert.deepEqual([portal.top, portal.foot, portal.batter], [null, null, null], `portal ${portal.id}`);
  }
});

test('portalsJson_everyHillPortalHasItsCuttingAndWallsBaked', () => {
  for (const portal of committed.portals.filter((p) => p.cls === 'hill')) {
    assert.equal(portal.ring.length, 4, `portal ${portal.id}`);
    assert.equal(portal.wings.length, 2, `portal ${portal.id}`);
    assert.ok(portal.sill.length >= 2 && Array.isArray(portal.top), `portal ${portal.id}`);
    assert.ok(portal.front < portal.face, `portal ${portal.id}: front ${portal.front} is not in front of face ${portal.face}`);
  }
});

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const frame = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
const groundAt = tileHeightAt(frame, (id) => {
  const file = new URL(`tiles/${id}.zth`, DATA);
  return existsSync(file) ? readFileSync(file) : null;
});

// #2043: the cutting flares out towards the front, so it is wider there than the openings -- frontAt has to stop where the
// ground is level across that full width, or a bank just outside the openings (Ulmberg West's left wing) is left standing on
// the apron.
test('portalsJson_hillPortal_frontRingCornersAreLevelWithTheApron', () => {
  for (const portal of committed.portals.filter((p) => p.cls === 'hill')) {
    const floorTop = Math.max(...portal.ends.map((end) => end.floor));
    const [, , frontRight, frontLeft] = portal.ring;
    for (const [x, z] of [frontLeft, frontRight]) {
      // #2876: a cutting that starts behind a street that crosses in front (`front` past the mouth) has its corners right at the hill's edge: on the ground
      // with that street's own level in it, one grid cell still reaches up the hill there (1.2 m at the Milchbucktunnel's exit, 2 m before)
      const behindAStreet = portal.front > 0;
      const ground = (behindAStreet ? gradedHeightAt(groundAt, { x0: frame.tile.x0, z0: frame.tile.z0, step: frame.step }, [...portal.street, ...portal.level]) : groundAt)(x, z);
      assert.ok(ground <= floorTop + (behindAStreet ? 1.25 : PORTAL.toeStep) + 1e-6 || portal.front === -PORTAL.toeReach,
        `portal ${portal.id}: ground ${ground} over the apron+toeStep at front corner (${x}, ${z}), front ${portal.front}`);
    }
  }
});

// The hill over the Ulmbergtunnel stays closed behind both portals: the ground is opened in the cutting in front of the face and
// nowhere over the covered tube. The drawn terrain of the tile is built the way the page builds it and asked for a triangle over a
// point in line with each of the portal's ends, 10 m behind the face.
const tunnelIndex = createTunnelIndex(JSON.parse(readFileSync(new URL('tunnels.json', DATA), 'utf8')).tunnels, committed.portals);
const surfaces = new Map();

function drawnGroundOver(x, z) {
  const cell = tileOf(x, z, frame.tile);
  const id = tileId(cell.i, cell.j);
  if (!surfaces.has(id)) {
    surfaces.set(id, terrainSurface(parseZth(readFileSync(new URL(`tiles/${id}.zth`, DATA))), tileBox(cell.i, cell.j, frame.tile), tunnelIndex));
  }
  const { positions, indices } = surfaces.get(id);
  const side = (a, b) => (positions[b * 3] - positions[a * 3]) * (z - positions[a * 3 + 2]) - (positions[b * 3 + 2] - positions[a * 3 + 2]) * (x - positions[a * 3]);
  for (let t = 0; t < indices.length; t += 3) {
    const signs = [side(indices[t], indices[t + 1]), side(indices[t + 1], indices[t + 2]), side(indices[t + 2], indices[t])];
    if (signs.every((s) => s >= 0) || signs.every((s) => s <= 0)) return true;
  }
  return false;
}

test('terrain_overTheUlmbergtunnelBehindItsFaces_staysClosed', () => {
  for (const portal of [holding([64, 0], [66, 1]), holding([64, 1])]) {
    for (const end of portal.ends) {
      const [x, z] = toWorld(portal, portal.face + 10, end.lat);
      assert.ok(drawnGroundOver(x, z), `portal ${portal.id}, end ${end.tunnel}/${end.end}: the hill is open 10 m behind the face`);
    }
  }
});

test('terrain_inTheUlmbergCuttings_isOpen', () => {
  for (const portal of [holding([64, 0], [66, 1]), holding([64, 1])]) {
    const [x, z] = toWorld(portal, (portal.face + portal.front) / 2, 0);
    assert.equal(drawnGroundOver(x, z), false, `portal ${portal.id}: ground left in the cutting`);
  }
});

// #2043 (Task 4): the Milchbuck portal's own measured cover (6.7 to over 11 m over the tube, per the #2059 review) is well
// clear of #1984's KEEP.road rule (4.5 m) on its own -- the hill behind its head wall was never open, no face-specific rule
// needed. This is the regression test for that.
test('terrain_behindTheMilchbuckPortalsFace_staysClosed', () => {
  const portal = holding([60, 1]);
  assert.equal(portal.cls, 'hill');
  for (const end of portal.ends) {
    const [x, z] = toWorld(portal, portal.face + 10, end.lat);
    assert.ok(drawnGroundOver(x, z), `portal ${portal.id}, end ${end.tunnel}/${end.end}: the hill is open 10 m behind the face`);
  }
});

// #2123 review: the batter around an open portal's mouth grades INTO the hill and beside the mouth. It must never raise the
// ground inside the road/rail corridor in front of the opening -- first cut raised it 2-5.8 m at most open portals (rail portal
// 4 vanished under an earth bank).
test('portalsJson_openPortalMouthBatter_neverRaisesTheCorridorInFrontOfTheOpening', () => {
  const dataDir = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
  const index = JSON.parse(readFileSync(new URL('index.json', dataDir), 'utf8'));
  const rawAt = tileHeightAt(index, (id) => {
    const file = new URL(`tiles/${id}.zth`, dataDir);
    return existsSync(file) ? readFileSync(file) : null;
  });
  const raised = [];
  for (const portal of committed.portals.filter((p) => p.cls === 'open')) {
    const lo = portal.openings[0][0] - PORTAL.close;
    const hi = portal.openings[portal.openings.length - 1][1] + PORTAL.close;
    let worst = 0;
    for (const [x, z, y] of portal.batter ?? []) {
      const { d, lat } = toLocal(portal, x, z);
      if (d >= 0 || lat < lo || lat > hi) continue;
      const ground = rawAt(x, z);
      if (Number.isFinite(ground)) worst = Math.max(worst, y - ground);
    }
    if (worst > 0.5) raised.push(`portal ${portal.id} +${worst.toFixed(2)} m`);
  }
  assert.deepEqual(raised, [], `the mouth batter raises the corridor in front of the opening: ${raised.join(', ')}`);
});
