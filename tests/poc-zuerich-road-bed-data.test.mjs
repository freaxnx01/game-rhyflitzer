// PoC Zürich (#1877): data/road-bed.json is what tools/road-bed.mjs bakes from the committed frame, and with it the ten
// hillside cells of the issue no longer put a corner of the car more than THRESHOLDS.sinking under the drawn ground. A
// re-tile or a new data/portals.json moves the ground: bake the file again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { tileId, tileOf } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { DRIVABLE } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { bodyAngles, PITCH_REACH, CROSS_REACH, RIDE_HEIGHT } from '../poc/webgpu-zuerich/js/zuerich-body.js';
import { checkCarBody, THRESHOLDS } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const { portals } = readJson('portals.json');
const railBed = readJson('rail-bed.json');
// the road bed the page loads: nothing yet before the first bake, so the committed-frame tests run red, not broken
const roadBedFile = new URL('road-bed.json', DATA);
const roadBed = existsSync(roadBedFile) ? readJson('road-bed.json') : { points: [] };

// The whole frame loaded as the page loads it, with the road bed or without (the rail bed always in).
function frameWith(roadBedPoints) {
  const view = createTiledWorld({
    index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'),
    portals, railBed: railBed.points, roadBed: roadBedPoints
  });
  for (const id of Object.keys(frame.tiles)) {
    if (!existsSync(new URL(`tiles/${id}.json`, DATA))) continue;
    view.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
  }
  return view;
}

// The ten cells of the issue (#1877), id = the patrol's cellId (a 24 m cell), as measured there on 2026-12-09.
const CELLS = [
  { id: '6,6', x: 146.6, z: 158.1 },
  { id: '17,-5', x: 410.4, z: -109.9 },
  { id: '6,-17', x: 161.8, z: -406.3 },
  { id: '6,7', x: 149.0, z: 168.1 },
  { id: '7,12', x: 170.7, z: 291.9 },
  { id: '6,10', x: 150.6, z: 256.6 },
  { id: '16,-6', x: 407.7, z: -123.5 },
  { id: '5,-19', x: 120.9, z: -451.3 },
  { id: '6,11', x: 166.2, z: 285.1 },
  { id: '-3,-23', x: -61.3, z: -531.5 }
];

// The direction of the tile's drivable ground road nearest (x, z), read at the nearest point of its centre line.
function roadHeading(view, x, z) {
  const { i, j } = tileOf(x, z, frame.tile);
  let best = null;
  for (const road of view.tile(tileId(i, j)).data.roads) {
    if (road.bridge || !DRIVABLE.has(road.cls)) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      const span = (bx - ax) ** 2 + (bz - az) ** 2;
      const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / span));
      const gap = Math.hypot(x - (ax + (bx - ax) * u), z - (az + (bz - az) * u));
      if (!best || gap < best.gap) best = { gap, th: Math.atan2(bz - az, bx - ax) };
    }
  }
  return best.th;
}

// The issue's own measure (#1877): the car on the road's heading, swept +-12 m along it in 0.5 m steps, at each step
// tilted as zuerich-car.js settleBody tilts it (a driving car: speed 5, no slip) and checked by checkCarBody against the
// drawn ground. The worst corner's depth over the sweep.
function deepest(view, cell) {
  const th = roadHeading(view, cell.x, cell.z);
  const [fx, fz] = [Math.cos(th), Math.sin(th)];
  let worst = 0;
  for (let step = -24; step <= 24; step++) {
    const along = step * 0.5;
    const x = cell.x + fx * along;
    const z = cell.z + fz * along;
    const centre = view.heightAt(x, z);
    const { pitch, roll } = bodyAngles({
      air: false,
      centre,
      fore: view.heightAt(x + fx * PITCH_REACH, z + fz * PITCH_REACH),
      aft: view.heightAt(x - fx * PITCH_REACH, z - fz * PITCH_REACH),
      left: view.heightAt(x + fz * CROSS_REACH, z - fx * CROSS_REACH),
      right: view.heightAt(x - fz * CROSS_REACH, z + fx * CROSS_REACH),
      vs: 0,
      vy: 0,
      speed: 5
    });
    const found = checkCarBody({ x, z, y: centre + RIDE_HEIGHT, th, pitch, roll }, view.heightAt);
    if (found) worst = Math.max(worst, found.value);
  }
  return worst;
}

const before = frameWith([]);
const after = frameWith(roadBed.points);

test('roadBedJson_isTheRebuildFromTheCommittedTiles', async () => {
  const { bakeRoadBed, FORMAT } = await import('../poc/webgpu-zuerich/tools/road-bed.mjs');
  assert.equal(roadBed.format, FORMAT);
  assert.deepEqual(roadBed, bakeRoadBed(), 'data/road-bed.json is stale: run node poc/webgpu-zuerich/tools/road-bed.mjs');
});

test('tenCells_withoutRoadBed_areDeeperThanSinking', () => {
  // the issue measured ten cells over the threshold; the sweep can leave a street's curve, so allow two of them off
  const deep = CELLS.map((cell) => deepest(before, cell)).filter((depth) => depth > THRESHOLDS.sinking);
  assert.ok(deep.length >= 8, `${deep.length}/10 cells over ${THRESHOLDS.sinking} m`);
});

test('tenCells_withCommittedRoadBed_areWithinSinking', () => {
  for (const cell of CELLS) {
    const depth = deepest(after, cell);
    assert.ok(depth <= THRESHOLDS.sinking, `${cell.tile} at ${cell.x}, ${cell.z}: ${depth.toFixed(2)} m under`);
  }
});
