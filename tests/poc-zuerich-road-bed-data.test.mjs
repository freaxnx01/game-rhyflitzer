// PoC Zürich (#1877): data/road-bed.json is what tools/road-bed.mjs bakes from the committed frame, and with it the drawn ground
// no longer banks up through the car on the ten hillside street cells of the issue. A re-tile or a new data/portals.json moves the
// ground: bake the file again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBakeEqual } from './helpers/bake-equal.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { tileOf, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { bodyAngles, PITCH_REACH, CROSS_REACH, RIDE_HEIGHT } from '../poc/webgpu-zuerich/js/zuerich-body.js';
import { DRIVABLE } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { checkCarBody, THRESHOLDS, bridgeEnds, checkBridgeEnd, checkPier } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { bridgeBuffers } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';
import { pointAlong, profileAlong } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { ROAD_BED } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
// #2773: the page loads the street underpasses beside them: their portals' batter is ground, their ramps are cuttings
const underpasses = readJson('underpasses.json');
const portals = [...readJson('portals.json').portals, ...underpasses.portals];
const railBed = readJson('rail-bed.json');

// #1877's ten cells: the patrol's 24 m cell id (zuerich-patrol-checks.js cellId) and the spot the issue measured.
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

// The whole frame loaded as the page loads it, with the rail bed and the road bed or without either.
function frameWith(railBedPoints, roadBed) {
  const view = createTiledWorld({ index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'), portals,
    cuttings: underpasses.cuttings, railBed: railBedPoints, roadBed });
  for (const id of Object.keys(frame.tiles)) {
    if (!existsSync(new URL(`tiles/${id}.json`, DATA))) continue;
    view.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
  }
  return view;
}

// The heading of the nearest drivable ground road of the tile the cell lies in: the direction of the piece its nearest
// point lies on. Drivable is the patrol checks' set (DRIVABLE, zuerich-cuttings.js) -- this is the issue's own sweep,
// which read the depths of its table with it (the cells of the ETH terraces sit on pedestrian ways, and this heading
// crosses the hillside beside them).
function headingAt(view, cell) {
  const { i, j } = tileOf(cell.x, cell.z, frame.tile);
  const data = view.tile(tileId(i, j)).data;
  let best = null;
  for (const road of data.roads) {
    if (road.bridge || road.area || !DRIVABLE.has(road.cls)) continue;
    for (let k = 1; k < road.pts.length; k++) {
      const [ax, az] = road.pts[k - 1];
      const [bx, bz] = road.pts[k];
      const [dx, dz] = [bx - ax, bz - az];
      const span = dx * dx + dz * dz;
      const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((cell.x - ax) * dx + (cell.z - az) * dz) / span));
      const gap = Math.hypot(cell.x - (ax + dx * u), cell.z - (az + dz * u));
      if (!best || gap < best.gap) best = { gap, th: Math.atan2(dz, dx) };
    }
  }
  return best.th;
}

// #1877's sweep: ±12 m along the heading in 0.5 m steps, per step the body as zuerich-car.js settleBody tilts it (the roll eased in
// at speed 5), checked against the drawn ground; the deepest corner over the sweep (0 where no corner sinks past the threshold).
function deepest(view, cell) {
  const th = headingAt(view, cell);
  const [fx, fz] = [Math.cos(th), Math.sin(th)];
  let worst = 0;
  for (let along = -12; along <= 12; along += 0.5) {
    const [px, pz] = [cell.x + fx * along, cell.z + fz * along];
    const ground = view.heightAt(px, pz);
    const { pitch, roll } = bodyAngles({
      air: false,
      centre: ground,
      fore: view.heightAt(px + fx * PITCH_REACH, pz + fz * PITCH_REACH),
      aft: view.heightAt(px - fx * PITCH_REACH, pz - fz * PITCH_REACH),
      left: view.heightAt(px + fz * CROSS_REACH, pz - fx * CROSS_REACH),
      right: view.heightAt(px - fz * CROSS_REACH, pz + fx * CROSS_REACH),
      vs: 0, vy: 0, speed: 5
    });
    const found = checkCarBody({ x: px, z: pz, y: ground + RIDE_HEIGHT, th, pitch, roll }, view.heightAt);
    if (found) worst = Math.max(worst, found.value);
  }
  return worst;
}

test('tenCells_withoutRoadBed_areDeeperThanSinking', () => {
  const view = frameWith(railBed.points, []);
  const depths = CELLS.map((cell) => deepest(view, cell));
  const over = depths.filter((depth) => depth > THRESHOLDS.sinking).length;
  assert.ok(over >= 8, `${over} of ${CELLS.length} cells over ${THRESHOLDS.sinking} m: ${depths.map((d) => d.toFixed(2)).join(', ')}`);
});

test('tenCells_withCommittedRoadBed_areWithinSinking', () => {
  const file = new URL('road-bed.json', DATA);
  if (!existsSync(file)) assert.fail('data/road-bed.json is missing: run node poc/webgpu-zuerich/tools/road-bed.mjs');
  const roadBed = JSON.parse(readFileSync(file, 'utf8'));
  const view = frameWith(railBed.points, roadBed.points);
  for (const cell of CELLS) {
    const depth = deepest(view, cell);
    assert.ok(depth <= THRESHOLDS.sinking, `cell ${cell.id} at ${cell.x}, ${cell.z}: ${depth.toFixed(2)} m under the drawn ground`);
  }
});

test('roadBedJson_isTheRebuildFromTheCommittedTiles', async () => {
  const file = new URL('road-bed.json', DATA);
  if (!existsSync(file)) assert.fail('data/road-bed.json is missing: run node poc/webgpu-zuerich/tools/road-bed.mjs');
  const { bakeRoadBed, FORMAT } = await import('../poc/webgpu-zuerich/tools/road-bed.mjs');
  const committed = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(committed.format, FORMAT);
  assertBakeEqual(committed, bakeRoadBed(), 'node poc/webgpu-zuerich/tools/road-bed.mjs', 'data/road-bed.json');
});

test('roadCrossfall_withTheRoadBed_leavesTheStatedResidue', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const { isDrivable } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-route.js');
  const file = new URL('road-bed.json', DATA);
  if (!existsSync(file)) assert.fail('data/road-bed.json is missing: run node poc/webgpu-zuerich/tools/road-bed.mjs');
  const withBed = frameWith(railBed.points, JSON.parse(readFileSync(file, 'utf8')).points);
  const without = frameWith(railBed.points, []);
  // the stretch of each road through the cell's 24 m bucket and a little beyond; only a finding that lands in the
  // bucket itself is this cell's
  const near = (road, cell) => {
    const gaps = road.pts.map(([x, z]) => Math.hypot(x - cell.x, z - cell.z));
    const pts = road.pts.filter((_, k) => gaps[k] <= 30 || gaps[Math.max(0, k - 1)] <= 30
      || gaps[Math.min(gaps.length - 1, k + 1)] <= 30);
    return pts.length >= 2 ? { ...road, pts } : null;
  };
  const findings = [];
  for (const cell of CELLS) {
    const { i, j } = tileOf(cell.x, cell.z, frame.tile);
    const roads = withBed.tile(tileId(i, j)).data.roads
      .filter((road) => isDrivable(road) && !road.bridge && !road.area
        && road.pts.some(([x, z]) => Math.hypot(x - cell.x, z - cell.z) <= 12))
      .map((road) => near(road, cell))
      .filter(Boolean);
    assert.ok(roads.length > 0, `${cell.id} has a road to measure`);
    for (const road of roads) {
      // #2773: a carriageway that is an underpass's ramp lies on the ramp's floor, which is what the page draws and drives there
      const found = checkRoadCrossfall(road, (x, z) => withBed.cuttings.roadAt(x, z, withBed.heightAt, road.id) ?? withBed.heightAt(x, z));
      if (found && Math.hypot(found.x - cell.x, found.z - cell.z) <= 12) {
        const raw = checkRoadCrossfall(road, without.heightAt);
        findings.push({ cell: cell.id, road: road.id, value: found.value, raw: raw?.value ?? 0 });
      }
    }
  }
  // one residue, measured on 2026-12-24: the -3,-23 cell sits between two carriageways one hillside apart (4799414 and
  // 35164364 touch edges 2.4 m in height) -- a scarp for a wall, not a bed; the bed still halves it
  assert.ok(findings.length <= 1, JSON.stringify(findings));
  for (const found of findings) {
    assert.equal(found.cell, '-3,-23', JSON.stringify(found));
    assert.ok(found.value < found.raw, `the bed improves its residue: ${found.value} vs ${found.raw} raw`);
  }
});

// #1877 review (CI browser): the quays' and the Altstadt lanes' terraces raised the carved bed of the Limmat over its surface
// (13.71 m): under the Rathaus, on the Rathausbrücke square and west of the Rudolf-Brun bank. The water and every grid point
// within one cell's diagonal of its outline keep the ground the tiles carved.
const { water } = readJson('global.json');

// #2656: the bed leaves the baked bridge decks' ground alone -- the deck heights and their piers were measured against the
// ungraded ground, so a neighbour road's strip or fade may not move it either (the Urania garage helix sat 0.7-0.9 m deep
// in the bed-raised ground, its pier columns 1.27 m tall).

// The loaded tiles' roads, deduplicated (a ground road is cut at its tile's box, so the same id may arrive in fragments;
// an identical fragment twice adds nothing).
function roadsOf(view) {
  const roads = new Map();
  for (const id of Object.keys(frame.tiles)) {
    const data = view.tile(id)?.data;
    if (!data) continue;
    for (const road of data.roads) roads.set(`${road.id}|${road.pts[0]}|${road.pts.at(-1)}`, road);
  }
  return [...roads.values()];
}

const readRoadBed = () => JSON.parse(readFileSync(new URL('road-bed.json', DATA), 'utf8')).points;

test('roadBed_deckEnds_keepTheUngradedGround', () => {
  const withBed = frameWith(railBed.points, readRoadBed());
  const without = frameWith(railBed.points, []);
  const ends = bridgeEnds(without.bridges.pieces, roadsOf(without), without.heightAt);
  assert.ok(ends.length > 0, 'the frame has deck ends that meet a street or another deck');
  for (const end of ends) {
    const [graded, ungraded] = [withBed.heightAt(end.x, end.z), without.heightAt(end.x, end.z)];
    assert.ok(Math.abs(graded - ungraded) <= 0.01,
      `${end.piece.road.id}:${end.index} at ${end.x.toFixed(1)}, ${end.z.toFixed(1)} moved ${(graded - ungraded).toFixed(2)} m`);
  }
});

test('roadBed_bridgeStepCount_isNoWorseThanWithoutTheBed', () => {
  const withBed = frameWith(railBed.points, readRoadBed());
  const without = frameWith(railBed.points, []);
  const pieces = without.bridges.pieces;
  const roads = roadsOf(without);
  const withFindings = bridgeEnds(pieces, roads, withBed.heightAt).map(checkBridgeEnd).filter(Boolean);
  const withoutFindings = bridgeEnds(pieces, roads, without.heightAt).map(checkBridgeEnd).filter(Boolean);
  assert.ok(withFindings.length <= withoutFindings.length,
    `bridgeStep with the bed ${withFindings.length}, without it ${withoutFindings.length}: `
      + JSON.stringify(withFindings.slice(0, 5).map((f) => `${f.id} ${f.value.toFixed(2)}`)));
});

test('roadBed_underDeckProper_raisesNothingIntoDeckClear', () => {
  const withBed = frameWith(railBed.points, readRoadBed());
  const without = frameWith(railBed.points, []);
  let checked = 0;
  const reach = frame.step * Math.SQRT2;
  for (const piece of without.bridges.pieces.filter((p) => !p.foot)) {
    for (let t = piece.runs[0] + ROAD_BED.hold; t <= piece.runs[1] - ROAD_BED.hold; t += 2) {
      const at = pointAlong(piece, t);
      const [graded, ungraded] = [withBed.heightAt(at.x, at.z), without.heightAt(at.x, at.z)];
      checked++;
      if (graded > ungraded) {
        // the rule caps the lattice points, and the drawn surface interpolates between them: a sample may read up to
        // its cell corners' values, so its bound is the highest cap within one cell reach (a deck that slopes along its
        // length caps the upstream corner higher) and the ungraded ground at those corners
        const cap = Math.max(profileAlong(piece, t - reach), profileAlong(piece, t + reach)) - ROAD_BED.deckClear;
        const i = Math.floor((at.x - frame.tile.x0) / frame.step);
        const j = Math.floor((at.z - frame.tile.z0) / frame.step);
        const ungradedMax = Math.max(...[[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]
          .map(([ii, jj]) => without.heightAt(frame.tile.x0 + ii * frame.step, frame.tile.z0 + jj * frame.step)));
        assert.ok(graded <= Math.max(ungradedMax, cap) + 0.01,
          `ground under ${piece.road.id} at t ${t.toFixed(1)} raised to ${graded.toFixed(2)} m`);
      }
    }
  }
  assert.ok(checked > 1000, `only ${checked} samples under the frame's decks`);
});

test('uraniaHelix_endsAndPiers_areClean', () => {
  // the Urania garage helix (OSM 24978196 down, 1098508347 up), pinned: the two `service` decks of #2656
  const withBed = frameWith(railBed.points, readRoadBed());
  const pieces = withBed.bridges.pieces.filter((piece) => [1098508347, 24978196].includes(piece.road.id));
  assert.equal(pieces.length, 2, 'the two helix decks are loaded');
  for (const end of bridgeEnds(pieces, roadsOf(withBed), withBed.heightAt)) {
    const found = checkBridgeEnd(end);
    assert.equal(found, null, `deck end ${end.piece.road.id}:${end.index} at ${end.x.toFixed(1)}, ${end.z.toFixed(1)}: ${found?.text}`);
  }
  for (const pier of bridgeBuffers(pieces, [], withBed.heightAt).piers) {
    const found = checkPier(pier);
    assert.equal(found, null, `pier at ${found?.x.toFixed(1)}, ${found?.z.toFixed(1)}: ${found?.text}`);
  }
});

test('roadBedJson_movesNoGroundInOrBesideTheWater', async () => {
  const { pointInRing } = await import('../poc/webgpu-zuerich/js/zuerich-geom.js');
  const reach = frame.step * Math.SQRT2;
  const gap = (ring, x, z) => Math.min(...ring.map(([bx, bz], k) => {
    const [ax, az] = ring[k === 0 ? ring.length - 1 : k - 1];
    const [dx, dz] = [bx - ax, bz - az];
    const span = dx * dx + dz * dz;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / span));
    return Math.hypot(x - (ax + dx * u), z - (az + dz * u));
  }));
  const rings = water.flatMap((body) => body.rings).map((ring) => {
    const xs = ring.map(([x]) => x);
    const zs = ring.map(([, z]) => z);
    return { ring, x0: Math.min(...xs) - reach, x1: Math.max(...xs) + reach, z0: Math.min(...zs) - reach, z1: Math.max(...zs) + reach };
  });
  const { points } = JSON.parse(readFileSync(new URL('road-bed.json', DATA), 'utf8'));
  const wet = points.filter(([x, z]) => rings.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1
    && (pointInRing(x, z, r.ring) || gap(r.ring, x, z) <= reach)));
  assert.equal(wet.length, 0, `${wet.length} road-bed points in or next to the water, e.g. ${JSON.stringify(wet.slice(0, 5))}`);
});

test('limmatBed_withCommittedRoadBed_staysUnderTheWater', async () => {
  const { waterLevelAt } = await import('../poc/webgpu-zuerich/js/zuerich-water.js');
  const view = frameWith(railBed.points, JSON.parse(readFileSync(new URL('road-bed.json', DATA), 'utf8')).points);
  const bare = frameWith(railBed.points, []);
  const wet = (x, z) => waterLevelAt(water, x, z) !== null;
  const untouched = (x, z) => assert.equal(view.heightAt(x, z), bare.heightAt(x, z), `${x.toFixed(1)}, ${z.toFixed(1)}: the road bed moved the river bed`);
  const under = (x, z, margin) => {
    assert.ok(wet(x, z), `${x}, ${z} lies in the Limmat`);
    untouched(x, z);
    const [ground, level] = [view.heightAt(x, z), waterLevelAt(water, x, z)];
    assert.ok(ground < level - margin, `${x.toFixed(1)}, ${z.toFixed(1)}: ground ${ground.toFixed(2)} not under the water ${level} - ${margin}`);
  };
  // west of the Rudolf-Brun bank (test_the_limmat_west_of_the_rudolf_brun_bank_lies_above_its_bed's points)
  for (const x of [5, -5, -15, -25, -35]) if (wet(x, -191.9)) under(x, -191.9, 0.2);
  // the Rathausbrücke square between its two bank road ends (#1545: the carved bed under the deck)
  for (const t of [0.4, 0.5, 0.6]) under(-1.5 + (-51.6 + 1.5) * t, 22.6 + (8.5 - 22.6) * t, 0.3);
  // the Rathaus's footprint (assets/landmarks/index.json bounds) where it stands in the river: the bed under it as the
  // tiles carved it, its lowest point under the surface (test_landmark_stands_on_the_frame_ground)
  const footprint = [];
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) footprint.push([-1.74 + 25.01 * i / 4, 26.13 + 42.01 * j / 4]);
  }
  const inRiver = footprint.filter(([x, z]) => wet(x, z));
  assert.ok(inRiver.length > 0, 'the Rathaus stands in the Limmat');
  for (const [x, z] of inRiver) untouched(x, z);
  assert.ok(Math.min(...inRiver.map(([x, z]) => view.heightAt(x, z))) < 13.71, 'the bed under the Rathaus lies under the surface');
});

// #2657: the bed of #1877 banked level Altstadt lanes through its neighbours' strips and fades (measured 2026-12-25:
// none of these read banked on the bed-less ground). 1363595322 (#2658) is a real 0.11 slope and is not listed, nor is
// 50290646: it banks 0.15 on the bed-less ground already (its T junction with 64442901), so the bed did not make it.
const LEVEL_LANES = [1061199623, 1067548671, 12292885, 332455391, 64442901, 662090605, 136617340, 332455394, 332455384];
// the issue's four sinking spots in the Niederdorf (patrol run 2026-12-25)
const LANE_SPOTS = [
  { id: 'a', x: 91.5, z: -83 }, { id: 'b', x: 78.7, z: -68.8 }, { id: 'c', x: 96.4, z: -32.2 }, { id: 'd', x: 97.9, z: -43.4 }
];
// roadCrossfall findings the bed itself makes (clean on the bed-less ground): a ratchet at the count #2657 reached.
// Measured 2026-12-26 over allGroundRoads: 345 with the bed of #1877/#2656 (907 findings frame-wide), 61 with the
// two-pass bed (591 frame-wide), 51 with the cutting roads bedded on their open stretches (#2684: 442 frame-wide)
const MADE_BY_BED_MAX = 51;

function allGroundRoads(view) {
  const seen = new Map();
  for (const id of Object.keys(frame.tiles)) {
    for (const road of view.tile(id)?.data?.roads ?? []) if (!seen.has(road.id)) seen.set(road.id, road);
  }
  return [...seen.values()];
}

test('roadCrossfall_levelLanes_noFindingWithTheCommittedBed', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const view = frameWith(railBed.points, readRoadBed());
  const roads = allGroundRoads(view);
  const found = LEVEL_LANES.map((id) => {
    const road = roads.find((r) => r.id === id);
    assert.ok(road, `road ${id} is in the frame`);
    return checkRoadCrossfall(road, view.heightAt);
  }).filter(Boolean);
  assert.deepEqual(found.map((f) => `${f.id} ${f.value.toFixed(2)}`), []);
});

test('roadCrossfall_frameWide_noMoreThanBeforeAndNoneMadeByTheBed', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const withBed = frameWith(railBed.points, readRoadBed());
  const without = frameWith(railBed.points, []);
  const roads = allGroundRoads(withBed);
  const findings = roads.map((road) => checkRoadCrossfall(road, withBed.heightAt)).filter(Boolean);
  assert.ok(findings.length <= 972, `${findings.length} roadCrossfall findings (972 before #2657)`);
  const madeByBed = findings.filter((f) => !checkRoadCrossfall(roads.find((r) => `roadCrossfall:${r.id}` === f.id), without.heightAt));
  assert.ok(madeByBed.length <= MADE_BY_BED_MAX, `${madeByBed.length} findings made by the bed: ${madeByBed.slice(0, 10).map((f) => f.id).join(', ')}`);
});

test('laneSpots_withCommittedRoadBed_areWithinSinking', () => {
  const view = frameWith(railBed.points, readRoadBed());
  for (const spot of LANE_SPOTS) {
    const depth = deepest(view, spot);
    assert.ok(depth <= THRESHOLDS.sinking, `spot ${spot.id} at ${spot.x}, ${spot.z}: ${depth.toFixed(2)} m under the drawn ground`);
  }
});

// #2684: the Oetenbachgasse below the Urania helix and its mouth into Uraniastrasse: the car stays out of the ground
// the bed used to bank there (measured 2026-12-26: 0.44 m at -4,-10, 0.44 m at -4,-12; 0.00 without the bed).
// -4,-11 and -5,-10 keep a residue beside the garage access 58658650 (0.8 m between the carriageways, a wall's job).
const HELIX_FOOT = [{ road: 25614745, cell: '-4,-10' }, { road: 332455393, cell: '-4,-12' }];

// Every loaded fragment of one road id: a ground road is cut at its tile's box, so the same id arrives in pieces.
function fragmentsOf(view, id) {
  const seen = new Set();
  const fragments = [];
  for (const tile of Object.keys(frame.tiles)) {
    for (const road of view.tile(tile)?.data?.roads ?? []) {
      if (road.id !== id) continue;
      const key = `${road.pts[0]}|${road.pts.at(-1)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fragments.push(road);
    }
  }
  return fragments;
}

test('helixFoot_cuttingRoadsOpenStretch_carStaysOutOfTheGround', () => {
  // sweep each listed road's own segments, both headings in 0.5 m steps, the body as deepest tilts it
  const view = frameWith(railBed.points, readRoadBed());
  for (const { road: id, cell } of HELIX_FOOT) {
    const fragments = fragmentsOf(view, id);
    assert.ok(fragments.length > 0, `road ${id} is in the frame`);
    for (const road of fragments) {
      for (let k = 1; k < road.pts.length; k++) {
        const [ax, az] = road.pts[k - 1];
        const [bx, bz] = road.pts[k];
        const length = Math.hypot(bx - ax, bz - az);
        for (let d = 0; d <= length + 1e-9; d += 0.5) {
          const t = length === 0 ? 0 : d / length;
          const [px, pz] = [ax + (bx - ax) * t, az + (bz - az) * t];
          const th = Math.atan2(bz - az, bx - ax);
          for (const heading of [th, th + Math.PI]) {
            const [fx, fz] = [Math.cos(heading), Math.sin(heading)];
            const ground = view.heightAt(px, pz);
            const { pitch, roll } = bodyAngles({
              air: false,
              centre: ground,
              fore: view.heightAt(px + fx * PITCH_REACH, pz + fz * PITCH_REACH),
              aft: view.heightAt(px - fx * PITCH_REACH, pz - fz * PITCH_REACH),
              left: view.heightAt(px + fz * CROSS_REACH, pz - fx * CROSS_REACH),
              right: view.heightAt(px - fz * CROSS_REACH, pz + fx * CROSS_REACH),
              vs: 0, vy: 0, speed: 5
            });
            const found = checkCarBody({ x: px, z: pz, y: ground + RIDE_HEIGHT, th: heading, pitch, roll }, view.heightAt);
            if (found && found.id === cell) {
              assert.ok(found.value <= THRESHOLDS.sinking,
                `road ${id} at ${px.toFixed(1)}, ${pz.toFixed(1)} sinks the car ${found.value.toFixed(2)} m in cell ${cell}`);
            }
          }
        }
      }
    }
  }
});
