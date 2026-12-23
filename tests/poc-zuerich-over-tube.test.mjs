// #2072: a building wall reaching into a cut-away road tube (Milchbuck tube 61) gets its foot lifted to the tube's drawn top
// instead of hanging into the open tube. Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { tubeTopUnder, tubeTopAt, footAtOf, wallColumns, clipFoot } from '../poc/webgpu-zuerich/js/zuerich-over-tube.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { buildingPlan } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';
import { footprintSamples } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { drawnBuildings } from '../poc/webgpu-zuerich/js/zuerich-buildings.js';

// A straight road tube along x, z 0, floor 100, half-width 5 (w = 10).
const TUBE = [{ id: 1, kind: 'road', name: 't', w: 10, portals: [false, false], pts: [[0, 0, 100], [100, 0, 100]] }];
const tunnels = createTunnelIndex(TUBE);
const ring = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

test('tubeTopUnder_cutAwayTube_returnsRoofTop', () => {
  const top = tubeTopUnder(ring(40, 50, -3, 3), () => 102, tunnels);
  assert.equal(top, 105.5);   // cut away (102 < floor 100 + keep 4.5): the full ceiling, floor 100 + CEILING.road 5.5
});

test('deepTube_leavesARealisticFootUnchanged', () => {
  // the tube's hollow interior is there regardless of depth (floor 100 + the full ceiling 5.5, ground 120 stands well clear
  // of it), but a building's own foot near its own high ground (120 - 1.5 buried) already stands above that top
  const top = tubeTopUnder(ring(40, 50, -3, 3), () => 120, tunnels);
  assert.equal(top, 105.5);
  assert.equal(clipFoot(118.5, top), 118.5);
});

test('beside_footUnchanged', () => {
  const top = tubeTopUnder(ring(40, 50, 20, 26), () => 102, tunnels);
  assert.equal(top, null);
});

test('railTube_footUnchanged', () => {
  const rail = createTunnelIndex([{ id: 2, kind: 'rail', name: 'r', w: 10, portals: [false, false], pts: [[0, 0, 100], [100, 0, 100]] }]);
  const top = tubeTopUnder(ring(40, 50, -3, 3), () => 102, rail);
  assert.equal(top, null);
});

test('clipFoot_liftsLowFootOnly', () => {
  assert.equal(clipFoot(99, 105.5), 105.5);
  assert.equal(clipFoot(110, 105.5), 110);
});

test('tubeTopUnder_withoutATunnelIndex_returnsNull', () => {
  assert.equal(tubeTopUnder(ring(40, 50, -3, 3), () => 102, null), null);
});

// #2108: the foot per wall vertex -- the tube's drawn top at one point, and the refined columns an edge over a tube is built of.
test('tubeTopAt_insideCorridor_returnsTop_outside_null', () => {
  assert.equal(tubeTopAt(45, 0, () => 102, tunnels), 105.5);
  assert.equal(tubeTopAt(45, 20, () => 102, tunnels), null);
  assert.equal(tubeTopAt(45, 0, () => 102, null), null);
});

test('footAtOf_liftsOnlyOverTheTube', () => {
  const footAt = footAtOf(99, () => 102, tunnels);
  assert.equal(footAt(45, 0), 105.5);
  assert.equal(footAt(45, 20), 99);
});

test('wallColumns_overTube_refinesToStep_elseUnchanged', () => {
  const top = [{ x: 0, z: 0, y: 10 }, { x: 4, z: 0, y: 14 }];
  assert.equal(wallColumns(top, false, 1).length, 2);
  const cols = wallColumns(top, true, 1);
  assert.equal(cols.length, 5);
  assert.deepEqual(cols[2], { x: 2, z: 0, y: 12 });
});

test('tubeTopUnder_stillMaxOfTubeTopAt', () => {
  assert.equal(tubeTopUnder(ring(40, 50, -3, 3), () => 102, tunnels), 105.5);
});

// The real Milchbuck tube 61 data, built the way the page builds it (main.js), as tests/poc-zuerich-shallow-tunnels.test.mjs does.
const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const realTunnels = readJson('tunnels.json').tunnels;
const portals = readJson('portals.json').portals;
const world = createTiledWorld({
  index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'), tunnels: realTunnels, portals
});

function allTileFiles() {
  const names = [];
  for (let i = 0; i < frame.tile.cols; i++) {
    for (let j = 0; j < frame.tile.rows; j++) {
      const id = tileId(i, j);
      if (existsSync(new URL(`tiles/${id}.json`, DATA))) names.push(id);
    }
  }
  return names;
}

const TILE_IDS = allTileFiles();
for (const id of TILE_IDS) {
  world.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
}

const MILCHBUCK_TILE = '14_4';
const milchbuckData = readJson(`tiles/${MILCHBUCK_TILE}.json`);
const MILCHBUCK_BUILDINGS = [108323690, 108323707, 1538765, 108323738];

test('milchbuckTile_clipsFourBuildingsAtTubeTop', () => {
  const { buildings } = drawnBuildings(milchbuckData.buildings);
  for (const id of MILCHBUCK_BUILDINGS) {
    const building = buildings.find((b) => b.id === id);
    assert.ok(building, `${id} not drawn`);
    const tubeTop = tubeTopUnder(building.ring, world.heightAt, world.tunnels);
    assert.ok(tubeTop !== null, `${id}: no tube under its footprint`);
    const plan = buildingPlan(building, { ground: world.heightAt, tubeTop });
    assert.ok(plan, `${id}: no plan`);
    assert.ok(plan.foot >= tubeTop - 1e-9, `${id}: foot ${plan.foot} under the tube top ${tubeTop}`);
    assert.ok(plan.foot < plan.eaves, `${id}: foot ${plan.foot} not under the eaves ${plan.eaves}`);
  }
});

test('milchbuckTile_planCarriesTheFootPerPoint', () => {
  const { buildings } = drawnBuildings(milchbuckData.buildings);
  const tubes = new Map();
  for (const id of MILCHBUCK_BUILDINGS) {
    const building = buildings.find((b) => b.id === id);
    assert.ok(building, `${id} not drawn`);
    const tubeTop = tubeTopUnder(building.ring, world.heightAt, world.tunnels);
    const plan = buildingPlan(building, { ground: world.heightAt, tubeTop, tunnels: world.tunnels });
    assert.ok(plan, `${id}: no plan`);
    // #2108: plan.foot keeps its meaning -- the highest foot of the building, clipFoot of the unclipped plinth
    assert.equal(plan.foot, clipFoot(plan.plinth, tubeTop), `${id}: plan.foot is no longer clipFoot(plan.plinth, tubeTop)`);
    assert.ok(plan.walls.some((w) => w.overTube), `${id}: no wall runs over the tube`);
    let inside = 0;
    let outside = 0;
    for (const [x, z] of footprintSamples(building.ring, 1)) {
      const hit = world.tunnels.at(x, z);
      const top = tubeTopAt(x, z, world.heightAt, world.tunnels, tubes);
      if (hit && hit.tunnel.kind === 'road') {
        inside++;
        // over the tube corridor the foot stands on the tube's drawn top
        assert.ok(plan.footAt(x, z) >= top - 1e-9, `${id}: foot ${plan.footAt(x, z)} at ${x},${z} under the tube top ${top}`);
      } else {
        outside++;
        // beside it the foot is the plinth: no gap worth a name over the drawn ground (measured before: up to 4.78 m)
        assert.ok(plan.footAt(x, z) - world.heightAt(x, z) <= 0.3, `${id}: foot ${plan.footAt(x, z)} floats ${(plan.footAt(x, z) - world.heightAt(x, z)).toFixed(2)} m over the ground at ${x},${z}`);
      }
    }
    assert.ok(inside > 0 && outside > 0, `${id}: ${inside} samples in, ${outside} out -- need both sides of the corridor edge`);
  }
});

// #2108 review: the foot is judged between the 1 m columns too. A wall's bottom edge is straight between two columns, so a
// tube-top column next to a plinth column ramps across the corridor edge unless a column stands exactly on the edge.
test('milchbuckTile_drawnWallBottomBetweenColumnsStaysOnTheGround', () => {
  const { buildings } = drawnBuildings(milchbuckData.buildings);
  const tubes = new Map();
  for (const id of MILCHBUCK_BUILDINGS) {
    const building = buildings.find((b) => b.id === id);
    const tubeTop = tubeTopUnder(building.ring, world.heightAt, world.tunnels);
    const plan = buildingPlan(building, { ground: world.heightAt, tubeTop, tunnels: world.tunnels });
    const { ring } = building;
    let worstAbove = 0;
    let worstBelow = 0;
    for (let i = 0; i < ring.length; i++) {
      if (!plan.walls[i]?.overTube) continue;
      const from = ring[i];
      const to = ring[(i + 1) % ring.length];
      const cols = wallColumns([{ x: from[0], z: from[1], y: 0 }, { x: to[0], z: to[1], y: 0 }], true, 1, plan.footAt)
        .map((p) => ({ x: p.x, z: p.z, edge: p.footX !== undefined, foot: plan.footAt(p.footX ?? p.x, p.footZ ?? p.z) }));
      for (let c = 1; c < cols.length; c++) {
        const a = cols[c - 1];
        const b = cols[c];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length === 0) continue;  // the vertical step: no wall surface spans it
        for (let k = 0; k <= 10; k++) {
          const u = k / 10;
          const x = a.x + (b.x - a.x) * u;
          const z = a.z + (b.z - a.z) * u;
          // within 0.05 m of a corridor edge column the edge is only pinned that closely: neither side
          if ((a.edge && u * length < 0.06) || (b.edge && (1 - u) * length < 0.06)) continue;
          const bottom = a.foot + (b.foot - a.foot) * u;
          const top = tubeTopAt(x, z, world.heightAt, world.tunnels, tubes);
          if (top === null) worstAbove = Math.max(worstAbove, bottom - world.heightAt(x, z));
          else worstBelow = Math.max(worstBelow, top - bottom);
        }
      }
    }
    assert.ok(worstAbove <= 0.3, `${id}: wall bottom floats ${worstAbove.toFixed(2)} m over the ground between columns`);
    assert.ok(worstBelow <= 0.05, `${id}: wall bottom dips ${worstBelow.toFixed(2)} m under the tube top between columns`);
  }
});

test('buildTileBuildings_keepsAllBuildings', () => {
  const { buildings } = drawnBuildings(milchbuckData.buildings);
  assert.equal(buildings.length, milchbuckData.buildings.length);
});

test('allTiles_noFootInsideTube', () => {
  const missing = [];
  const belowTop = [];
  for (const id of TILE_IDS) {
    const data = readJson(`tiles/${id}.json`);
    const { buildings } = drawnBuildings(data.buildings);
    for (const building of buildings) {
      const tubeTop = tubeTopUnder(building.ring, world.heightAt, world.tunnels);
      const plan = buildingPlan(building, { ground: world.heightAt, tubeTop });
      if (!plan) { missing.push(building.id); continue; }
      if (tubeTop !== null && plan.foot < tubeTop - 1e-9) belowTop.push(building.id);
    }
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(belowTop, []);
});

test('clipFoot_neverLowersAFoot', () => {
  const { buildings } = drawnBuildings(milchbuckData.buildings);
  let sawAChange = false;
  for (const building of buildings) {
    const tubeTop = tubeTopUnder(building.ring, world.heightAt, world.tunnels);
    const planWithout = buildingPlan(building, { ground: world.heightAt, tubeTop: null });
    const planWith = buildingPlan(building, { ground: world.heightAt, tubeTop });
    assert.ok(planWith.foot >= planWithout.foot - 1e-9, `${building.id}: foot lowered by clipping`);
    if (planWith.foot !== planWithout.foot) sawAChange = true;
  }
  assert.ok(sawAChange, 'no building in the Milchbuck tile was actually clipped');
});
