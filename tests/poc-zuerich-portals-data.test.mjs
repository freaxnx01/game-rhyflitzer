// PoC Zürich (#1940): data/portals.json is what tools/portals.mjs bakes from the committed frame. A re-tile moves the terrain
// under the portals, so the file has to be rebuilt with it -- this test is what turns red when that is forgotten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakePortals, FORMAT } from '../poc/webgpu-zuerich/tools/portals.mjs';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { toWorld } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { tileOf, tileId, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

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
  assert.ok(portal.front >= -5 && portal.front <= -1, `front at ${portal.front}`);
  assert.equal(portal.ends.length, 2);
});

test('portalsJson_ulmbergEast_isOneHillPortalOverItsFourEnds', () => {
  const portal = holding([64, 1], [65, 1], [66, 0], [67, 0]);
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.ends.length, 4);
  assert.equal(portal.openings.length, 1, JSON.stringify(portal.openings));
});

test('portalsJson_theTwoMouthsInsideTheUlmbergHill_areBuriedAndGetNoPortalWall', () => {
  for (const end of [[65, 0], [67, 1]]) {
    const portal = holding(end);
    assert.equal(portal.cls, 'buried', `${end} is ${portal.cls}`);
    assert.equal(portal.top, null);
  }
});

// #1984: the three ends meeting under the street at the Milchbuck are joins, not portals, and a road mouth the street stays over
// is buried -- the tube 56 ends 5.45 m under Kasernenstrasse and is now closed by a wall instead of opening into solid ground.
test('portalsJson_milchbuckJunction_hasNoPortal', () => {
  for (const end of [[59, 1], [60, 0], [61, 0]]) {
    assert.equal(holding(end), undefined, `${end} still carries a portal`);
  }
});

test('portalsJson_theCoveredRoadMouths_areExactlyTheThreeDeadEnds', () => {
  const buried = committed.portals.filter((portal) => portal.kind === 'road' && portal.cls === 'buried')
    .flatMap((portal) => portal.ends.map((end) => `${end.tunnel}/${end.end}`));
  assert.deepEqual(buried.sort(), ['56/1', '65/0', '67/1']);
});

test('portalsJson_hasFiveHillThreeBuriedAndTenOpenRoadPortals', () => {
  const counts = {};
  for (const portal of committed.portals.filter((p) => p.kind === 'road')) counts[portal.cls] = (counts[portal.cls] ?? 0) + 1;
  assert.deepEqual(counts, { hill: 5, buried: 3, open: 10 });
});

test('portalsJson_everyRailPortalStandsInTheOpen', () => {
  const rail = committed.portals.filter((portal) => portal.kind === 'rail');
  assert.equal(rail.length, 28);
  assert.deepEqual([...new Set(rail.map((portal) => portal.cls))], ['open']);
});

test('portalsJson_everyHillPortalHasItsCuttingAndWallsBaked', () => {
  for (const portal of committed.portals.filter((p) => p.cls === 'hill')) {
    assert.equal(portal.ring.length, 4, `portal ${portal.id}`);
    assert.equal(portal.wings.length, 2, `portal ${portal.id}`);
    assert.ok(portal.sill.length >= 2 && Array.isArray(portal.top), `portal ${portal.id}`);
    assert.ok(portal.front < portal.face, `portal ${portal.id}: front ${portal.front} is not in front of face ${portal.face}`);
  }
});

// The hill over the Ulmbergtunnel stays closed behind both portals: the ground is opened in the cutting in front of the face and
// nowhere over the covered tube. The drawn terrain of the tile is built the way the page builds it and asked for a triangle over a
// point in line with each of the portal's ends, 10 m behind the face.
const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const frame = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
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
