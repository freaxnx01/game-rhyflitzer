// PoC Zürich (#1989): data/cuttings.json (format CUT1) is what tools/cuttings.mjs bakes from the committed tiles. The
// cuttings are baked, not computed at load, for #1940's own reason: a tile may sample an unloaded neighbour's 20 m coarse
// heights, so the walls would differ between loads. A re-tile moves the terrain under the streets -- this test is what
// turns red when the file is not rebuilt with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { rebuildCuttings, FORMAT } from '../poc/webgpu-zuerich/tools/cuttings.mjs';
import { createCuttingIndex, wallPoint } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { heightAt, pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { tileOf, tileId, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const readZth = (id) => {
  const file = new URL(`tiles/${id}.zth`, DATA);
  return existsSync(file) ? readFileSync(file) : null;
};

const committed = readJson('cuttings.json');
const baked = rebuildCuttings();
const index = createCuttingIndex(baked.cuttings);

test('cuttingsJson_isTheRebuildFromTheCommittedTiles', () => {
  assert.equal(committed.format, FORMAT);
  assert.deepEqual(committed, baked, 'data/cuttings.json is stale: run node poc/webgpu-zuerich/tools/cuttings.mjs');
});

// The plan estimated 300 to 450 cuttings and 8 to 13 km of wall from the issue's bare `bank >= 3` probe (11.2 km). The
// spec's own hysteresis (rise 3, keep 1.5) extends every run on through the shallower bank, so the committed data measures
// more: 542 cuttings of 406 ways, 18.0 km of wall (a strict `bank >= 3` scan over the same joined ways gives 12.6 km). The
// plan's rule for that case: report the measured numbers instead of tuning CUTTING -- this is the band they land in.
test('cuttingsJson_countsAreInTheMeasuredRange', () => {
  assert.ok(baked.cuttings.length >= 500 && baked.cuttings.length <= 600, `${baked.cuttings.length} cuttings`);
  let wall = 0;
  let steps = 0;
  for (const cutting of baked.cuttings) {
    for (let k = 0; k + 1 < cutting.pts.length; k++) {
      const a = wallPoint(cutting, k);
      const b = wallPoint(cutting, k + 1);
      wall += Math.hypot(b[0] - a[0], b[1] - a[1]);
      steps++;
    }
  }
  assert.ok(wall >= 17000 && wall <= 19000, `${(wall / 1000).toFixed(1)} km of wall over ${steps} steps`);
});

// The street of the issue: Tunnelstrasse descends into the Ulmbergtunnel's eastern cutting, one way per carriageway.
// The way of the issue's own probe numbers (28675037, 44 m, 7.7 m) lies wholly inside #1940's east portal rings -- the
// portal's cutting owns the ground there -- and its wall side faces the twin carriageway (24035647, a metre beside it),
// so the spec's own rules give it no second cutting. The Tunnelstrasse ways beside it keep theirs: on the side of the
// houses, high enough to read as a wall.
test('cuttingsJson_tunnelstrasseKeepsWallsOnTheHousesSide', () => {
  const TUNNELSTRASSE = new Set();
  for (const file of readdirSync(new URL('tiles', DATA)).filter((name) => name.endsWith('.json'))) {
    const tile = JSON.parse(readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'));
    for (const road of tile.roads) if (road.n === 'Tunnelstrasse') TUNNELSTRASSE.add(road.origId ?? road.id);
  }
  const tunnelstrasse = baked.cuttings.filter((c) => TUNNELSTRASSE.has(c.road));
  assert.ok(tunnelstrasse.length >= 1, 'no cutting of any Tunnelstrasse way');
  for (const cutting of tunnelstrasse) {
    assert.equal(cutting.side, 1, `${cutting.id} stands on the far side`);
    const highest = Math.max(...cutting.pts.map(([, , floor, top]) => top - floor));
    assert.ok(highest >= 4, `${cutting.id}: its highest wall is ${highest} m`);
  }
  // the probe numbers of the issue, for the record: 28675037 has none of its own
  assert.deepEqual(baked.cuttings.filter((c) => c.road === 28675037), []);
});

// Anti-goal of the issue: a wall that cuts through a house.
test('cuttingsJson_noWallPointLiesInsideABuilding', () => {
  const buildings = new Map();
  const buildingsAt = (x, z) => {
    const cell = tileOf(x, z, readJson('index.json').tile);
    if (!cell) return [];
    const id = tileId(cell.i, cell.j);
    if (!buildings.has(id)) buildings.set(id, readJson(`tiles/${id}.json`).buildings);
    return buildings.get(id);
  };
  let checked = 0;
  for (const cutting of baked.cuttings) {
    for (let k = 0; k < cutting.pts.length; k++) {
      const [x, z] = wallPoint(cutting, k);
      for (const building of buildingsAt(x, z)) {
        assert.equal(pointInRing(x, z, building.ring), false, `wall point (${x}, ${z}) of ${cutting.id} lies in building ${building.id}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000, `${checked} buildings checked`);
});

// Two tiles that share an edge lift the same grid points: the baked cuttings are one city-wide grid, so the seam between
// tiles 7_6 and 8_6 shows no step in the lifted bench (both tiles' heights agree on the shared edge line).
test('cuttingsJson_neighbourTilesLiftTheSharedEdgeAlike', () => {
  const grid = readJson('index.json').tile;
  const box = tileBox(7, 6, grid);
  const edge = tileBox(8, 6, grid).x0;
  const heights = {
    '7_6': parseZth(readZth('7_6')),
    '8_6': parseZth(readZth('8_6'))
  };
  assert.equal(edge, box.x1, 'tile 8_6 is not the east neighbour of 7_6');
  let checked = 0;
  for (let k = 0; checked < 20 && k < 200; k++) {
    const z = box.z0 + 4 * Math.floor(1 + k * (box.z1 - box.z0 - 8) / 400);
    if (z <= box.z0 + 4 || z >= box.z1 - 4) continue;
    const ground = {
      '7_6': heightAt(heights['7_6'], edge, z),
      '8_6': heightAt(heights['8_6'], edge, z)
    };
    assert.equal(ground['7_6'], ground['8_6'], `the tiles disagree on the edge at z ${z}`);
    assert.equal(index.liftAt(edge, z, ground['7_6']), index.liftAt(edge, z, ground['8_6']), `the lift differs at z ${z}`);
    checked++;
  }
  assert.equal(checked, 20);
});