// PoC Zürich (#1940): data/portals.json is what tools/portals.mjs bakes from the committed frame. A re-tile moves the terrain
// under the portals, so the file has to be rebuilt with it -- this test is what turns red when that is forgotten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakePortals, FORMAT } from '../poc/webgpu-zuerich/tools/portals.mjs';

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

test('portalsJson_theTwoMouthsInsideTheUlmbergHill_areBuriedAndGetNoWall', () => {
  for (const end of [[65, 0], [67, 1]]) {
    const portal = holding(end);
    assert.equal(portal.cls, 'buried', `${end} is ${portal.cls}`);
    assert.equal(portal.top, null);
  }
});

test('portalsJson_hasFiveHillTwoBuriedAndThirteenOpenRoadPortals', () => {
  const counts = {};
  for (const portal of committed.portals.filter((p) => p.kind === 'road')) counts[portal.cls] = (counts[portal.cls] ?? 0) + 1;
  assert.deepEqual(counts, { hill: 5, buried: 2, open: 13 });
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
