// #2741: a road ribbon with vertices only at its edges is a chord across the road, so crowned ground shows through its middle.
// Rows of vertices at least every 3 m across keep it on the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roadRibbon, ribbonStrips, heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { roadSurface, roadSurfaceSteps } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { STEP_WORK, stepTally, resetStepTally, startStep } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';

test('ribbonStrips_width_isARowAtLeastEvery3m', () => {
  const widths = [2.5, 3, 4, 5.5, 6, 7, 9, 11.1, 14];
  assert.deepEqual(widths.map(ribbonStrips), [1, 1, 2, 2, 2, 3, 3, 4, 5]);
});

test('roadRibbon_withStrips_spacesTheRowsEvenlyAcross', () => {
  const { positions, uvs, indices } = roadRibbon([[0, 0], [2, 0]], 9, 3);
  const z = Array.from({ length: 8 }, (_, v) => positions[v * 3 + 2]);
  assert.deepEqual(z, [4.5, 1.5, -1.5, -4.5, 4.5, 1.5, -1.5, -4.5]);
  const u = Array.from({ length: 8 }, (_, v) => uvs[v * 2]);
  u.forEach((value, v) => assert.ok(Math.abs(value - (v % 4) / 3) < 1e-6, `u ${value} at vertex ${v}`));
  assert.equal(indices.length, 3 * 6);
});

test('roadRibbon_withStrips_everyTriangleFacesUpAndTheAreaIsTheRoads', () => {
  const { positions: p, indices } = roadRibbon([[0, 0], [10, 0], [20, 0]], 11, 4);
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    const up = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    assert.ok(up > 0, `triangle ${t / 3} faces down`);
    area += up / 2;
  }
  assert.ok(Math.abs(area - 220) < 1e-3, `area ${area}`);
});

test('roadRibbon_withoutStrips_isTheTwoRowRibbon', () => {
  const pts = [[0, 0], [5, 1], [9, 4]];
  assert.deepEqual(roadRibbon(pts, 11), roadRibbon(pts, 11, 1));
  assert.equal(roadRibbon([[0, 0], [2, 0]], 11).positions.length, 4 * 3);
});

test('roadRibbon_withStrips_degenerateLines_stayClean', () => {
  assert.equal(roadRibbon([[0, 0]], 11, 4).positions.length, 0);
  const repeated = roadRibbon([[0, 0], [0, 0], [2, 0]], 11, 4);
  assert.equal(repeated.positions.length, 2 * 5 * 3);
  assert.ok(repeated.positions.every(Number.isFinite));
});

const NO_BRIDGES = { areaFor: () => null, pieceFor: () => null };

// Points spread over every triangle of a plain surface, [x, y, z] each.
function* surfacePoints({ positions: p, indices }, n = 6) {
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    for (let i = 0; i < n; i++) {
      for (let j = 0; i + j < n; j++) {
        const [u, v] = [(i + 1 / 3) / n, (j + 1 / 3) / n];
        yield [0, 1, 2].map((k) => p[a + k] * (1 - u - v) + p[b + k] * u + p[c + k] * v);
      }
    }
  }
}

test('roadSurface_wideRoadOverCrownedGround_noGroundShows', () => {
  // a crown along z = 0, falling 5 cm per metre to both sides, on the 4 m grid
  const hdr = { x0: -8, z0: -20, step: 4, w: 16, h: 11 };
  const data = Float32Array.from({ length: hdr.w * hdr.h }, (_, k) => 10 - 0.05 * Math.abs(hdr.z0 + Math.floor(k / hdr.w) * 4));
  const ground = (x, z) => heightAt({ hdr, data }, x, z);
  const surface = roadSurface([{ id: 1, w: 11, pts: [[0, 0], [40, 0]] }], ground, NO_BRIDGES);
  for (const [x, y, z] of surfacePoints(surface)) {
    assert.ok(ground(x, z) < y, `ground ${ground(x, z)} over the road ${y} at ${x}, ${z}`);
  }
});

test('roadSurface_twoPartsOfOneRoad_meetInEveryRow', () => {
  const ground = (x, z) => 0.02 * x * z;
  const ends = (pts) => {
    const { positions: p } = roadSurface([{ id: 1, w: 11, pts }], ground, NO_BRIDGES);
    return Array.from({ length: p.length / 3 }, (_, v) => p.slice(v * 3, v * 3 + 3)).filter(([x]) => x === 20);
  };
  const west = ends([[0, 0], [20, 0]]);
  assert.equal(west.length, 5);
  assert.deepEqual(west, ends([[20, 0], [40, 0]]));
});

test('roadSurface_bridge_keepsTwoRows', () => {
  const pts = [[0, 0], [2, 0]];
  const piece = { pts, prof: [[0, 5], [2, 5]] };   // the profile's form as profileY (world.js) reads it
  const { positions } = roadSurface([{ id: 1, w: 11, pts, bridge: true }], () => 0, { areaFor: () => null, pieceFor: () => piece });
  assert.equal(positions.length, 4 * 3);
});

test('roadSurfaceSteps_longWideRoad_staysInTheStepBudget', () => {
  let samples = 0;
  const steps = roadSurfaceSteps([{ id: 1, w: 14, pts: [[0, 0], [1200, 0]] }], () => { samples++; return 0; }, NO_BRIDGES);
  startStep();
  for (let done = false; !done;) {
    samples = 0;
    resetStepTally();
    done = steps.next().done;
    assert.ok(stepTally.largest <= 1, `one report of ${stepTally.largest} steps`);
    assert.ok(samples <= 2 * STEP_WORK.sample, `${samples} ground samples in one step`);
  }
});

// The reported spot on the committed data: the Stampfenbachstrasse (11.1 m) at the Wasserwerkstrasse. Measured on 2026-12-27:
// ground over 20.3 % of the ribbon with two rows (9.5 % with PR#2738's road bed), 1.3 % (0 %) with a row every 3 m.
test('roadSurface_stampfenbachstrasse_groundNoLongerShowsThrough', () => {
  const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
  const json = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
  const view = createTiledWorld({
    index: json('index.json'), coarse: readFileSync(new URL('coarse.zth', DATA)), global: json('global.json'),
    tunnels: json('tunnels.json').tunnels, portals: json('portals.json').portals, cuttings: json('cuttings.json').cuttings,
    railBed: json('rail-bed.json').points, roadBed: json('road-bed.json').points
  });
  view.addTile('14_4', { json: json('tiles/14_4.json'), zth: readFileSync(new URL('tiles/14_4.zth', DATA)) });
  const roads = view.tile('14_4').data.roads.filter((road) => road.id === 529381446);
  const floorAt = (x, z) => view.cuttings.groundAt(x, z, view.heightAt);
  const ground = (x, z) => view.tunnels.roadFloorAt(x, z, floorAt(x, z) ?? view.heightAt(x, z));
  let [count, over] = [0, 0];
  for (const [x, y, z] of surfacePoints(roadSurface(roads, ground, NO_BRIDGES))) {
    // the tile's own ground beside the junction; a cutting's corridor has its terrain cut away
    if (Math.hypot(x + 75, z + 1136) > 60 || view.detailAt(x, z) === null || floorAt(x, z) !== null) continue;
    count++;
    if (view.heightAt(x, z) > y) over++;
  }
  assert.ok(count > 500, `${count} samples`);
  assert.ok(over / count <= 0.02, `ground shows through ${((100 * over) / count).toFixed(1)} % of the road`);
});
