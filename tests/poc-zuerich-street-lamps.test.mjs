// #1903: real Zürich street lamps -- a point from the city's WFS turned into frame coordinates and classified
// against the tile's roads and buildings as a post beside the carriageway or a luminaire hung on a span wire over
// it. Pure: no three.js, no DOM, no fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lampsInFrame, placeLamps, lampsForTiles, wireEnds } from '../poc/webgpu-zuerich/js/zuerich-street-lamps.js';
import { applyLamps } from '../poc/webgpu-zuerich/tools/street-lamps.mjs';
import { realLampSpots, wireCentre, HANG_HEIGHT } from '../poc/webgpu-zuerich/js/zuerich-roads.js';

const origin = { E: 2683000, N: 1247000 };
const frame = { x0: -1000, x1: 1000, z0: -1000, z1: 1000 };
const point = (E, N) => ({ geometry: { type: 'Point', coordinates: [E, N] }, properties: { art: 0, nisnr: 'LEU1' } });
const street = { cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[0, 0], [0, 400]] };   // hw 3, runs +z
const A = 1.5708;
const TALL = HANG_HEIGHT + 1;    // tall enough to carry a wire end
const LOW = HANG_HEIGHT - 3.5;   // too low to carry a wire end
const rect = (x0, z0, x1, z1, h) => ({ ring: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], h });

test('lampsInFrame_transformsRoundsDropsAndSorts', () => {
  const { lamps, dropped } = lampsInFrame({ features: [point(2683100.04, 1246990), point(2682990, 1247020), point(2690000, 1247000)] }, origin, frame);
  assert.deepEqual(lamps, [[-10, -20], [100, 10]]);
  assert.deepEqual(dropped, { outside: 1 });
});

test('placeLamps_overTheCarriagewayHangs', () => {
  const { placed } = placeLamps([[0.5, 50], [0, 80]], [street], []);
  // PR#2677 review: the wire spans the carriageway kerb to kerb (+ WIRE_REACH), centred on the road, not on the lamp;
  // the sixth field is the lamp's signed offset from the centre line along the wire. #2725: with no buildings and
  // no second road nearby, both ends land unblocked at that carriageway-based default -- a mast each (h 0).
  assert.deepEqual(placed, [[0, 80, 1, A, 4, 0, -4, 0, 4, 0], [0.5, 50, 1, A, 4, -0.5, -3.5, 0, 4.5, 0]]);
});

test('wireCentre_isTheFootPointOnTheRoad', () => {
  const { placed } = placeLamps([[0.5, 50], [-1.2, 90]], [street], []);
  for (const spot of realLampSpots(placed)) {
    const c = wireCentre(spot);
    assert.ok(Math.abs(c.x) < 1e-3 && Math.abs(c.z - spot.z) < 1e-3, `wire centre (${c.x}, ${c.z}) for a lamp at (${spot.x}, ${spot.z})`);
  }
});

test('placeLamps_nearTheEdgeIsAPostPushedOut', () => {
  const { placed } = placeLamps([[2.7, 60], [-3, 70], [10, 100]], [street], []);
  assert.deepEqual(placed, [[-3.4, 70, 0, A, 0], [3.4, 60, 0, A, 0], [10, 100, 0, A, 0]]);
});

test('placeLamps_farOrFootwayOnlyIsAnUnalignedPost', () => {
  const footway = { ...street, cls: 'footway', pts: [[200, 0], [200, 400]] };
  const { placed } = placeLamps([[100, 100], [200, 50]], [street, footway], []);
  assert.deepEqual(placed, [[100, 100, 0, 0, 0], [200, 50, 0, 0, 0]]);
});

test('placeLamps_tunnelsIgnoredBridgesAndPedestrianZonesCount', () => {
  const tunnel = { ...street, layer: -1 };
  const deck = { ...street, bridge: true, layer: 1, pts: [[300, 0], [300, 400]] };
  const zone = { ...street, cls: 'pedestrian', pts: [[600, 0], [600, 400]] };
  const { placed } = placeLamps([[0.5, 50], [300, 50], [600, 50]], [tunnel, deck, zone], []);
  assert.deepEqual(placed, [[0.5, 50, 0, 0, 0], [300, 50, 1, A, 4, 0, -4, 0, 4, 0], [600, 50, 1, A, 4, 0, -4, 0, 4, 0]]);
});

test('placeLamps_dropsInsideBuildings', () => {
  const house = { ring: [[20, 20], [30, 20], [30, 30], [20, 30]] };
  const { placed, dropped } = placeLamps([[25, 25], [10, 100]], [street], [house]);
  assert.equal(placed.length, 1);
  assert.deepEqual(dropped, { inBuilding: 1, onRoad: 0 });
});

const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 1 };

test('lampsForTiles_postPushedOverTheEdgeUsesTheNeighboursRoadAndLandsOnce', () => {
  const tiles = new Map([
    ['0_0', { roads: [], buildings: [] }],
    ['1_0', { roads: [{ ...street, pts: [[503, 0], [503, 400]] }], buildings: [] }]
  ]);
  const { byTile } = lampsForTiles([[500.1, 100]], tiles, grid);
  assert.deepEqual(byTile.get('0_0'), [[499.6, 100, 0, A, 0]]);
  assert.equal(byTile.has('1_0'), false);
});

test('lampsForTiles_isDeterministic', () => {
  const tiles = new Map([['0_0', { roads: [street], buildings: [] }]]);
  const rows = [[20, 4], [0.5, 9], [40, 9]];
  const a = JSON.stringify([...lampsForTiles(rows, tiles, grid).byTile]);
  const b = JSON.stringify([...lampsForTiles([...rows].reverse(), tiles, grid).byTile]);
  assert.equal(a, b);
});

test('frameNextTo_readsTheFrameFromIndexJsonBesideMeta', async () => {
  // the live fetch crashed on `meta.frame` (undefined): the frame lives in data/index.json, not data/meta.json
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { frameNextTo } = await import('../poc/webgpu-zuerich/tools/street-lamps.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-lamps-frame-'));
  try {
    const frame = { x0: -10, x1: 10, z0: -20, z1: 20 };
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ origin: { E: 0, N: 0 } }));
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ frame }));
    assert.deepEqual(frameNextTo(path.join(dir, 'meta.json')), frame);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('applyLamps_patchesTilesAndIsIdempotent_dropsTheKeyWhereNothingLands', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-lamps-apply-'));
  try {
    const tilesDir = path.join(dir, 'tiles');
    fs.mkdirSync(tilesDir);
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ tile: grid }));
    fs.writeFileSync(path.join(tilesDir, '0_0.json'), JSON.stringify({ id: '0_0', roads: [street], buildings: [] }));
    // a `lamps` key left over from an earlier run, over a tile the lamps file no longer reaches
    fs.writeFileSync(path.join(tilesDir, '1_0.json'), JSON.stringify({ id: '1_0', roads: [], buildings: [], lamps: [[999, 999, 0, 0, 0]] }));
    const lampsFile = path.join(dir, 'street-lamps.json');
    fs.writeFileSync(lampsFile, JSON.stringify({ lamps: [[0.5, 50], [2.7, 60]] }));

    const result = applyLamps({ lampsFile, dataDir: dir });
    assert.deepEqual(result, { kept: 2, droppedInBuilding: 0, droppedOnRoad: 0, droppedInTunnel: 0, posts: 1, hanging: 1, tiles: 1 });

    const tile0 = JSON.parse(fs.readFileSync(path.join(tilesDir, '0_0.json'), 'utf8'));
    assert.deepEqual(tile0.lamps, [[0.5, 50, 1, A, 4, -0.5, -3.5, 0, 4.5, 0], [3.4, 60, 0, A, 0]]);
    const tile1 = JSON.parse(fs.readFileSync(path.join(tilesDir, '1_0.json'), 'utf8'));
    assert.equal('lamps' in tile1, false);

    const secondResult = applyLamps({ lampsFile, dataDir: dir });
    assert.deepEqual(secondResult, result);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tilesDir, '0_0.json'), 'utf8')), tile0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('outsideRoadTunnels_dropsLampsInARoadTubeKeepsRail', async () => {
  // PR#2677 review: 563 city lamps lie in road tunnels (Uetlibergtunnel ...); placed as posts on the terrain, they
  // stood on the hill above the tube
  const { outsideRoadTunnels } = await import('../poc/webgpu-zuerich/js/zuerich-street-lamps.js');
  const road = { kind: 'road', w: 8, pts: [[0, 0, 5], [0, 200, 5]] };
  const rail = { kind: 'rail', w: 5, pts: [[100, 0, 5], [100, 200, 5]] };
  const kept = outsideRoadTunnels([[1, 50], [3.9, 60], [6, 70], [100, 50]], [road, rail]);
  assert.deepEqual(kept, [[6, 70], [100, 50]]);
});

test('wireEnds_facadeOnOneSideNoneOnTheOther', () => {
  // a = 0: wire direction (0, 1); a tall facade 8 m to the +z side, nothing within reach to the -z side
  const facade = rect(-2, 8, 2, 9, TALL);
  assert.deepEqual(wireEnds(0, 0, 0, 4, 0, [], [facade]), [-4, 0, 8, 1]);
});

test('wireEnds_facadeFarAwayIsIgnored', () => {
  const facade = rect(-2, 30, 2, 31, TALL);
  assert.deepEqual(wireEnds(0, 0, 0, 4, 0, [], [facade]), [-4, 0, 4, 0]);
});

test('wireEnds_buildingLowerThanTheWireIsSkippedRayGoesOn', () => {
  const low = rect(-2, 5, 2, 6, LOW);
  const tall = rect(-2, 10, 2, 11, TALL);
  assert.deepEqual(wireEnds(0, 0, 0, 4, 0, [], [low, tall]), [-4, 0, 10, 1]);
});

test('wireEnds_facadeInsideTheCarriagewayReachShortensTheWire', () => {
  const facade = rect(-2, 2, 2, 3, TALL);
  assert.deepEqual(wireEnds(0, 0, 0, 4, 0, [], [facade]), [-4, 0, 2, 1]);
});

test('wireEnds_mastMovedOutwardsOffASecondCarriageway', () => {
  // a second carriageway (half 3) crosses the +z side at z 4; the default mast at z 4 stands on it and steps out
  // 0.5 m at a time until it clears the ribbon edge at z 7
  const crossing = { cls: 'residential', w: 6, layer: 0, pts: [[-50, 4], [50, 4]] };
  assert.deepEqual(wireEnds(0, 0, 0, 4, 0, [crossing], []), [-4, 0, 7, 0]);
});

test('placeLamps_postOnASecondRoadsRibbon_isDroppedHangingKept', () => {
  // PR#2677 review: real posts stood inside a drivable ribbon (a junction: placed against the nearest road, on another
  // one's carriageway); the procedural grid already drops those (LAMP_ON_ROAD), the real data now does too
  // a parallel road 6.05 m off: (3, 100) is nearest the street, pushed out to x 3.4 it stands 0.35 m inside the other
  const beside = { cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[6.05, 0], [6.05, 400]] };
  const { placed, dropped } = placeLamps([[3, 100], [-10, 30], [0.5, 100]], [street, beside], []);
  assert.deepEqual(placed.map((row) => [row[0], row[1], row[2]]), [[-10, 30, 0], [0.5, 100, 1]]);
  assert.deepEqual(dropped, { inBuilding: 0, onRoad: 1 });
});
