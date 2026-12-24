// #2621: the Weinbergstrasse wall -- the three artefacts the issue reports on the bake as it was (a6126ac7): the
// missing wall over the deep Hirschengraben rail tunnel (z -575 … -593), the dead-end wedge at z -594.8 and the
// notch at the OSM way change z -607, plus the free-standing Seilergraben triangle. These tests pin the BAKE
// (data/cuttings.json), not the generator: ids change when ways join (#2621 Task 5), so a cutting is found by
// its position. The fixture keeps the old bake of the three cuttings the issue names, so the patrol checks
// (zuerich-patrol-checks.js) have a real case to fire on before the re-bake and a clean one after it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { cutOf } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { terrainSurface, surfaceHeightAt } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { gradeTile } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { bakeHeightAt } from '../poc/webgpu-zuerich/tools/cuttings.mjs';
import { checkWallMissing, checkTerrainOverRoad } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);

/** The committed bake, as the page reads it. */
export const weinbergBaked = () => JSON.parse(readFileSync(new URL('cuttings.json', DATA), 'utf8'));

/** The bake as the issue found it: the three cuttings around the Weinbergstrasse corner at Central. */
export const weinbergBefore = () => JSON.parse(
  readFileSync(new URL('./fixtures/poc-zuerich/weinberg-cuttings-before.json', import.meta.url), 'utf8'));

const WAY_CHANGE = [123.1, -607];       // where OSM way 4687956 ends and 560707572 begins
const TUNNEL_END = [122.95, -594.84];   // where the wall's south piece stopped dead (dropped tunnel samples)
const NOTCH = 1.5;                      // m: no cutting end this close to the way change

// The east side of Weinbergstrasse between Central and the way change: the centre line (tile 14_6) runs
// (122.2, -575) … (122.93, -593); a step's middle falls there when both its z and x are in these bands.
const eastOf = (step) => {
  const z = (step.az + step.bz) / 2;
  const x = (step.ax + step.bx) / 2;
  return z <= -574.6 && z >= -593.4 && x >= 121.5 && x <= 124.5;
};

test('weinberg_wallOnTheEastSide_overTheHirschengraben_keepsEverySample', () => {
  // The Hirschengraben rail tube passes 12-13 m UNDER the road at z -575 … -593; the wall it used to knock out
  // stands there in the real street (Street View, Aug 2024), so the bake keeps those samples: every step of the
  // east side over the tunnel carries at least 3 m of wall, and there is a wall at all.
  const steps = createCuttingIndex(weinbergBaked().cuttings).steps.filter(eastOf);
  assert.ok(steps.length >= 8, `only ${steps.length} steps on the east side over the tunnel`);
  for (const step of steps) {
    assert.ok(step.wall >= 3, `${step.cutting.id} step ${step.k} at (${step.ax}, ${step.az}): ${step.wall.toFixed(2)} m of wall`);
  }
});

test('weinberg_oneWall_runsFromCentralToTheNorthEnd', () => {
  // One continuous wall from Central (z -575) to the north end of the frame's Weinbergstrasse (z -709): the way
  // change joins into it (#2621 cause B2), so the cutting that reaches over the tunnel runs on to the end.
  const walls = weinbergBaked().cuttings.filter((cutting) => cutting.side === 1
    && cutting.pts.some(([x, z]) => z <= -574 && z >= -594 && x >= 121.5 && x <= 124.5));
  assert.equal(walls.length, 1, `${walls.length} walls on the east side: ${JSON.stringify(walls.map((w) => [w.id, w.pts[0], w.pts[w.pts.length - 1]]))}`);
  const [first, last] = [walls[0].pts[0], walls[0].pts[walls[0].pts.length - 1]];
  assert.ok(first[1] >= -578 && first[1] <= -572, `the wall starts at z ${first[1]}, not near Central`);
  assert.ok(last[1] <= -707, `the wall ends at z ${last[1]}, not near the north end`);
  for (let k = 1; k < walls[0].pts.length - 1; k++) {
    const [x, z] = walls[0].pts[k];
    assert.ok(!(Math.abs(x - WAY_CHANGE[0]) < 0.5 && Math.abs(z - WAY_CHANGE[1]) < 1),
      `the wall fades over the way change (sample ${k} at (${x}, ${z}))`);
  }
});

test('weinberg_noCuttingEnd_leavesANotchAtTheWayChange', () => {
  // Two free ends 0.36 m apart both fell to the ground and opened a V hole in a 9.6 m wall (#2621 cause B2):
  // no cutting of the bake ends within NOTCH m of the way change any more.
  for (const cutting of weinbergBaked().cuttings) {
    for (const end of [0, 1]) {
      const [x, z] = end === 0 ? cutting.pts[0] : cutting.pts[cutting.pts.length - 1];
      const gap = Math.hypot(x - WAY_CHANGE[0], z - WAY_CHANGE[1]);
      assert.ok(gap >= NOTCH, `${cutting.id} end ${end} at (${x}, ${z}) opens a notch at the way change`);
    }
  }
});

test('weinberg_noDeadEnd_stopsAtTheTunnelDroppedSamples', () => {
  // The wall used to stop dead at (122.95, -594.84), its top jumping from the ground to 8.5 m within one step
  // (#2621 cause A+B): no dead end of the bake stands there any more.
  for (const cutting of weinbergBaked().cuttings) {
    for (const end of [0, 1]) {
      if (cutting.free?.[end] !== false) continue;
      const [x, z] = end === 0 ? cutting.pts[0] : cutting.pts[cutting.pts.length - 1];
      const gap = Math.hypot(x - TUNNEL_END[0], z - TUNNEL_END[1]);
      assert.ok(gap >= NOTCH, `${cutting.id} end ${end} stops dead at (${x}, ${z})`);
    }
  }
});
// ---- the patrol's ground kinds on the real tiles (#2621 Task 3) ----
// The bake ground (tools/cuttings.mjs bakeHeightAt: the committed tile heights with the portals' batter written
// in) and the real tunnel index, as the page loads them; the fixture cuttings stand in for the bake of the wall.

const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const tunnelsIndex = createTunnelIndex(readJson('tunnels.json').tunnels, readJson('portals.json').portals);
const beforeIndex = createCuttingIndex(weinbergBefore().cuttings);
const bakeGround = bakeHeightAt();

// A road of the committed tiles, as the page's cut view holds it (its own way, not the joined chain).
const roadOf = (id) => {
  for (const cell of ['14_6', '15_6']) {
    const road = readJson(`tiles/${cell}.json`).roads.find((r) => r.id === id);
    if (road) return road;
  }
  throw new Error(`road ${id} not in tiles 14_6/15_6`);
};

test('weinberg_wallMissing_overTheHirschengraben_firesOnTheBake', () => {
  // side +x of road 4687956 between Central and the stub: 25 m of ground over a 19.5 m road and no wall drawn
  // (the fixture's bake dropped every sample for the rail tube 12 m below) -- 6 m of bank over 18 m of road
  const finding = checkWallMissing(roadOf(4687956), { ground: bakeGround, cuttings: beforeIndex, tunnels: tunnelsIndex });
  assert.ok(finding, 'the wall is missing over the tunnel');
  assert.equal(finding.kind, 'wallMissing');
  assert.ok(finding.value >= 3, `bank ${finding.value}`);
  assert.ok(finding.z <= -574 && finding.z >= -594, `at z ${finding.z}`);
  assert.match(finding.text, /Stützmauer fehlt/);
});

test('weinberg_terrainOverTheCarriageway_firesAtTheCorridorEnd', () => {
  // tile 15_6 drawn over the fixture cuttings: the corridor of the stub ends square at (123, -594.8), and the
  // kept corner pieces of the triangles it straddled carry their lifted heights out of the end face into the
  // carriageway -- a shard of terrain stands over the road (#2621 cause B). Mid-wall (z -640) the corridor is
  // clipped and nothing stands over the ribbon: clean.
  const heights = parseZth(readFileSync(new URL('tiles/15_6.zth', DATA)));
  gradeTile(heights, readJson('portals.json').portals);
  const surface = terrainSurface(heights, tileBox(15, 6, frame.tile), cutOf({ tunnels: tunnelsIndex, cuttings: beforeIndex }));
  const drawnAt = (x, z) => surfaceHeightAt(surface, x, z);
  const ribbonAt = (x, z) => beforeIndex.groundAt(x, z, bakeGround) ?? bakeGround(x, z);
  const finding = checkTerrainOverRoad(roadOf(4687956), { drawnAt, ribbonAt });
  assert.ok(finding, 'terrain stands over the carriageway at the corridor end');
  assert.equal(finding.kind, 'terrainOverRoad');
  assert.ok(finding.value > 1, `${finding.value} m over the road`);
  // the shard sits at the corridor's dead ends: the notch between the two corridors (the way change) carries the
  // lifted bench of the wall north of it straight into the carriageway -- the terrain there belongs to no corridor
  assert.ok(Math.hypot(finding.x - 124, finding.z + 594.8) < 8 || Math.hypot(finding.x - 124, finding.z + 606.8) < 8,
    `at (${finding.x}, ${finding.z})`);
  assert.match(finding.text, /über der Fahrbahn/);
  // clean: the wall north of the way change, over its whole corridor -- the terrain is cut away over the road
  assert.equal(checkTerrainOverRoad(roadOf(560707572), { drawnAt, ribbonAt }), null);
  // and the notch itself: 0.5 m or more of terrain over the road, between the two corridor ends
  const [x, z] = [126, -607];
  assert.ok(drawnAt(x, z) !== null && drawnAt(x, z) - ribbonAt(x, z) > 0.5, `${drawnAt(x, z)} over ${ribbonAt(x, z)}`);
});
