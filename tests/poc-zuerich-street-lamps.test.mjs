// #1903: real Zürich street lamps -- a point from the city's WFS turned into frame coordinates and classified
// against the tile's roads and buildings as a post beside the carriageway or a luminaire hung on a span wire over
// it. Pure: no three.js, no DOM, no fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lampsInFrame, placeLamps, lampsForTiles, wireEnds, neighbourhood, thinLamps } from '../poc/webgpu-zuerich/js/zuerich-street-lamps.js';
import { applyLamps } from '../poc/webgpu-zuerich/tools/street-lamps.mjs';
import { realLampSpots, wireCentre, wireSpan, mastSpots, buildRoadTile, WIRE_LIFT, HANG_HEIGHT } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { pointInRing, lampDepth, LAMP_ON_ROAD } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { drawnHeight } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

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

// two tall facades either side of `street`, 8 m from its centre line, over z 0..400
const WEST = rect(-9, 0, -8, 400, TALL);
const EAST = rect(8, 0, 9, 400, TALL);

test('placeLamps_overTheCarriagewayHangs', () => {
  const { placed } = placeLamps([[0.5, 50], [0, 80]], [street], [WEST, EAST]);
  // PR#2677 review: the wire spans the carriageway kerb to kerb (+ WIRE_REACH), centred on the road, not on the lamp;
  // the sixth field is the lamp's signed offset from the centre line along the wire. #2725: with a facade on both
  // sides the wire runs facade to facade (h 1, no mast); the lamp's x sits at -off along the wire (-sin a, cos a).
  assert.deepEqual(placed, [[0, 80, 1, A, 4, 0, -8, 1, 8, 1], [0.5, 50, 1, A, 4, -0.5, -7.5, 1, 8.5, 1]]);
});

test('placeLamps_oneFacadeOnlyHangsFromItToOneMast', () => {
  const { placed, ends } = placeLamps([[0, 80]], [street], [EAST]);
  // wire direction is -x: the +x facade at 8 m is e0 = -8, the other side has no facade: a mast at the default reach
  assert.deepEqual(placed, [[0, 80, 1, A, 4, 0, -8, 1, 4, 0]]);
  assert.deepEqual([ends.facade, ends.mast, ends.toPost, ends.bare], [1, 1, 0, 0]);
});

test('placeLamps_noFacadeEitherSideBecomesARoadsidePostOnTheSideOfItsOffset', () => {
  // kind 0 beside the carriageway by POST_CLEARANCE (hw 3 + 0.4), on the side the lamp's offset points to
  const { placed, ends } = placeLamps([[0.5, 50], [-0.5, 70]], [street], []);
  assert.deepEqual(placed, [[3.4, 50, 0, A, 0], [-3.4, 70, 0, A, 0]].sort((p, q) => p[0] - q[0] || p[1] - q[1]));
  assert.deepEqual([ends.facade, ends.mast, ends.toPost, ends.bare], [0, 0, 2, 0]);
});

test('placeLamps_roadsidePostTakesTheOtherSideWhenItsOwnIsBlocked', () => {
  const house = { ring: [[3, 40], [6, 40], [6, 60], [3, 60]], h: LOW };   // low: no facade, but blocks the +x post spot
  const { placed } = placeLamps([[0.5, 50]], [street], [house]);
  assert.deepEqual(placed, [[-3.4, 50, 0, A, 0]]);
});

test('placeLamps_roadsidePostNotOnAnotherCarriageway', () => {
  const beside = { cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[6.05, 0], [6.05, 400]] };
  const { placed } = placeLamps([[0.5, 50]], [street, beside], []);
  assert.deepEqual(placed.map((row) => row.slice(0, 3)), [[-3.4, 50, 0]]);
});

test('placeLamps_neitherSideHasAPlace_staysHangingBareAndIsCounted', () => {
  // low houses (no facade, no clear spot) filling both sides of the road
  const left = { ring: [[-8, 0], [-3, 0], [-3, 400], [-8, 400]], h: LOW };
  const right = { ring: [[3, 0], [8, 0], [8, 400], [3, 400]], h: LOW };
  const { placed, ends } = placeLamps([[0.5, 50]], [street], [left, right]);
  assert.deepEqual(placed, [[0.5, 50, 1, A, 4, -0.5, 0, 0, 0, 0]]);
  assert.deepEqual([ends.toPost, ends.bare], [0, 1]);
});

test('wireCentre_isTheFootPointOnTheRoad', () => {
  const { placed } = placeLamps([[0.5, 50], [-1.2, 90]], [street], [WEST, EAST]);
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
  const faces = [300, 600].flatMap((x) => [rect(x - 9, 0, x - 8, 400, TALL), rect(x + 8, 0, x + 9, 400, TALL)]);
  const { placed } = placeLamps([[0.5, 50], [300, 50], [600, 50]], [tunnel, deck, zone], faces);
  assert.deepEqual(placed, [[0.5, 50, 0, 0, 0], [300, 50, 1, A, 4, 0, -8, 1, 8, 1], [600, 50, 1, A, 4, 0, -8, 1, 8, 1]]);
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
    fs.writeFileSync(path.join(tilesDir, '0_0.json'), JSON.stringify({ id: '0_0', roads: [street], buildings: [WEST, EAST] }));
    // a `lamps` key left over from an earlier run, over a tile the lamps file no longer reaches
    fs.writeFileSync(path.join(tilesDir, '1_0.json'), JSON.stringify({ id: '1_0', roads: [], buildings: [], lamps: [[999, 999, 0, 0, 0]] }));
    const lampsFile = path.join(dir, 'street-lamps.json');
    fs.writeFileSync(lampsFile, JSON.stringify({ lamps: [[0.5, 50], [2.7, 60]] }));

    const result = applyLamps({ lampsFile, dataDir: dir });
    assert.deepEqual(result, { kept: 2, droppedInBuilding: 0, droppedOnRoad: 0, droppedInTunnel: 0, posts: 1, hanging: 1, facadeEnds: 2, mastEnds: 0, noPlaceEnds: 0, roadsidePosts: 0, bareLamps: 0, merged: 0, thinned: 0, tiles: 1 });

    const tile0 = JSON.parse(fs.readFileSync(path.join(tilesDir, '0_0.json'), 'utf8'));
    assert.deepEqual(tile0.lamps, [[0.5, 50, 1, A, 4, -0.5, -7.5, 1, 8.5, 1], [3.4, 60, 0, A, 0]]);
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
  const faces = [rect(-9, 0, -8, 400, TALL), rect(15, 0, 16, 400, TALL)];
  const { placed, dropped } = placeLamps([[3, 100], [-10, 30], [0.5, 100]], [street, beside], faces);
  assert.deepEqual(placed.map((row) => [row[0], row[1], row[2]]), [[-10, 30, 0], [0.5, 100, 1]]);
  assert.deepEqual(dropped, { inBuilding: 0, onRoad: 1 });
});

// #2725: the signed distance from (x, z) to the nearest edge of `ring`.
function ringEdgeDistance(x, z, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const tileFiles = fs.readdirSync(new URL('tiles/', DATA)).filter((file) => file.endsWith('.json'));
const hangingCount = tileFiles.reduce((total, file) => {
  const tile = JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'));
  return total + (tile.lamps ?? []).filter((row) => row[2] === 1).length;
}, 0);

test('committedTiles_hangingLampWireEndsRestOnAFacadeOrAMast', { skip: hangingCount === 0 && 'apply the real lamps first (tools/street-lamps.mjs apply)' }, () => {
  const index = JSON.parse(fs.readFileSync(new URL('index.json', DATA), 'utf8'));
  const grid = index.tile;
  const tilesById = new Map(tileFiles.map((file) => [file.slice(0, -'.json'.length), JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'))]));
  let checked = 0;
  let noPlace = 0;
  let bare = 0;
  for (const [id, tile] of tilesById) {
    const [i, j] = id.split('_').map(Number);
    const { roads, buildings } = neighbourhood(i, j, tilesById, grid);
    const groundRoads = roads.filter((road) => (road.layer ?? 0) >= 0);
    for (const row of tile.lamps ?? []) {
      if (row[2] !== 1) continue;
      assert.equal(row.length, 10, `${id}: hanging row ${JSON.stringify(row)} is missing its wire-end fields`);
      const [x, z, , a, half, off, e0, h0, e1, h1] = row;
      // a facade can round to exactly 0.0 (0.1 m grid) when it stands within 5 cm of the lamp itself
      assert.ok(e0 <= 0 && 0 <= e1, `${id}: wire must contain the lamp (e0 ${e0}, e1 ${e1})`);
      const dirX = -Math.sin(a);
      const dirZ = Math.cos(a);
      if (e0 === 0 && e1 === 0) {
        // owner's rule: no facade either side and no place for a roadside post -- the lamp hangs bare, no wire, no
        // mast. Both post spots (POST_CLEARANCE past the ribbon edge, either side of the centre line) are blocked.
        const hw = half - 1;
        const footX = x - dirX * off;
        const footZ = z - dirZ * off;
        for (const s of [1, -1]) {
          const px = footX + dirX * s * (hw + 0.4);
          const pz = footZ + dirZ * s * (hw + 0.4);
          // the lamp's foot point is re-derived from its rounded `off` (0.1 m), so a spot only counts as free here
          // when it is clear by that rounding margin
          const free = !buildings.some((b) => pointInRing(px, pz, b.ring)) && (lampDepth({ x: px, z: pz }, groundRoads)?.depth ?? -Infinity) <= LAMP_ON_ROAD - 0.1;
          assert.equal(free, false, `${id}: bare lamp (${x}, ${z}) has a free post spot at (${px}, ${pz})`);
        }
        bare++;
        continue;
      }
      // the end's own default reach absent a facade or a clear mast spot (wireEnds): `-(half + off)` for e0,
      // `half - off` for e1 -- the one place a still-blocked mast (#2725 Task 1's "no place" fallback) may stand.
      for (const [e, h, reach] of [[e0, h0, half + off], [e1, h1, half - off]]) {
        const px = x + dirX * e;
        const pz = z + dirZ * e;
        if (h === 1) {
          assert.ok(Math.abs(e) <= 25, `${id}: facade end ${e} m is further than LAMP_SEARCH`);
          const onFacade = buildings.some((b) => drawnHeight(b) >= HANG_HEIGHT + 0.5 && ringEdgeDistance(px, pz, b.ring) <= 0.2);
          assert.ok(onFacade, `${id}: facade end (${px}, ${pz}) is not within 0.2 m of a tall-enough building outline`);
        } else {
          const inBuilding = buildings.some((b) => pointInRing(px, pz, b.ring));
          const onRoad = (lampDepth({ x: px, z: pz }, groundRoads)?.depth ?? -Infinity) > LAMP_ON_ROAD;
          if (inBuilding || onRoad) {
            // the search found no clear spot by LAMP_SEARCH: the only place this is allowed to still happen is
            // exactly at the untouched carriageway-based default, never at an arbitrary stepped position
            assert.ok(Math.abs(Math.abs(e) - reach) < 1e-6, `${id}: mast end (${px}, ${pz}) is blocked but not at its default reach`);
            noPlace++;
          }
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 1000, `${checked} wire ends checked`);
  // #2725: measured 807 of 23386 ends (~3.4%) still blocked after the search -- a known, reported residual
  // (tools/street-lamps.mjs apply), not a silent majority
  assert.ok(noPlace / checked < 0.05, `${noPlace} of ${checked} wire ends are still blocked`);
  assert.ok(bare < 600, `${bare} lamps hang bare`);   // measured 464 of 7582: a post spot is free almost everywhere
});

// every committed lamp row of the city, with the tile it sits in
const cityRows = () => tileFiles.flatMap((file) => (JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8')).lamps ?? []));

// (A post in a building is not checked here: a post pushed out by POST_CLEARANCE may enter a building, as it did
// before; the converted lamps are checked against buildings in placeLamps_roadsidePostTakesTheOtherSide...)
test('committedTiles_roadsidePostsStandOnNoCarriageway', { skip: hangingCount === 0 && 'apply the real lamps first' }, () => {
  const index = JSON.parse(fs.readFileSync(new URL('index.json', DATA), 'utf8'));
  const tilesById = new Map(tileFiles.map((file) => [file.slice(0, -'.json'.length), JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'))]));
  let checked = 0;
  for (const [id, tile] of tilesById) {
    const [i, j] = id.split('_').map(Number);
    const { roads } = neighbourhood(i, j, tilesById, index.tile);
    const groundRoads = roads.filter((road) => (road.layer ?? 0) >= 0);
    for (const [x, z, kind] of tile.lamps ?? []) {
      if (kind !== 0) continue;
      const depth = lampDepth({ x, z }, groundRoads)?.depth ?? -Infinity;
      assert.ok(depth <= LAMP_ON_ROAD, `${id}: post (${x}, ${z}) stands ${depth} m deep in a carriageway`);
      checked++;
    }
  }
  assert.ok(checked > 10000, `${checked} posts checked`);
});

// #2734: thinning, over all tiles at once
const near = (rows, radius) => {
  const pairs = [];
  const cells = new Map();
  rows.forEach((row, k) => { const key = `${Math.floor(row[0] / radius)},${Math.floor(row[1] / radius)}`; (cells.get(key) ?? cells.set(key, []).get(key)).push(k); });
  rows.forEach((row, k) => {
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const other of cells.get(`${Math.floor(row[0] / radius) + di},${Math.floor(row[1] / radius) + dj}`) ?? []) {
        if (other > k && Math.hypot(rows[other][0] - row[0], rows[other][1] - row[1]) <= radius) pairs.push([k, other]);
      }
    }
  });
  return pairs;
};

test('committedTiles_noTwoLampsWithin1p5mAndNoGroupOfThreePostsLinkedAt5m', { skip: hangingCount === 0 && 'apply the real lamps first' }, () => {
  const rows = cityRows();
  for (const kind of [0, 1]) {
    const same = rows.filter((row) => (row[2] === 1 ? 1 : 0) === kind);
    const close = near(same, 1.5 - 1e-9).filter(([p, q]) => Math.hypot(same[p][0] - same[q][0], same[p][1] - same[q][1]) <= 1.5);
    assert.equal(close.length, 0, `kind ${kind}: ${close.length} pairs within 1.5 m, first ${JSON.stringify(close[0] && [same[close[0][0]], same[close[0][1]]])}`);
  }
  const posts = rows.filter((row) => row[2] === 0);
  const degree = new Array(posts.length).fill(0);
  for (const [p, q] of near(posts, 5)) { degree[p]++; degree[q]++; }
  // posts of a group of three or more linked at 5 m stand >= 20 m apart, so none has a second 5 m neighbour
  assert.equal(degree.filter((d) => d > 1).length, 0, 'a post has two neighbours within 5 m');
  const pairs = near(posts, 5).length;
  assert.ok(pairs > 100, `${pairs} pairs kept as they are`);
});

test('committedTiles_rudolfBrunBrueckeHasAtMostSixPostsOnEachSide', { skip: hangingCount === 0 && 'apply the real lamps first' }, () => {
  const posts = cityRows().filter((row) => row[2] === 0 && row[0] > -60 && row[0] < 10);
  for (const [side, zCentre] of [['north', -260.5], ['south', -284]]) {
    const count = posts.filter((row) => Math.abs(row[1] - zCentre) < 4).length;
    assert.ok(count >= 2 && count <= 6, `${side} side: ${count} posts`);
  }
});

// #2734: thinning
const post = (x, z) => [x, z, 0, A, 0];
const hang = (x, z) => [x, z, 1, A, 4, 0, -4, 0, 4, 0];
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

test('thinLamps_manyPointsOnOneSpotGiveOne', () => {
  const rows = Array.from({ length: 36 }, (_, k) => post(10 + (k % 3) * 0.2, 20 + (k % 5) * 0.2));
  const { rows: out, merged, thinned } = thinLamps(rows);
  assert.equal(out.length, 1);
  assert.deepEqual([merged, thinned], [35, 0]);
});

test('thinLamps_aRowAt3mGivesPostsAtLeast20mApartEndsIncluded', () => {
  const rows = Array.from({ length: 46 }, (_, k) => post(k * 3, 0));
  const { rows: out, thinned } = thinLamps(rows);
  const xs = out.map((r) => r[0]).sort((a, b) => a - b);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] - xs[k - 1] >= 20, `gap ${xs[k] - xs[k - 1]}`);
  assert.equal(xs[0], 0);
  assert.equal(xs[xs.length - 1], 135);
  assert.equal(thinned, 46 - out.length);
});

test('thinLamps_aLonePostAndA4mPairAreUnchanged', () => {
  const rows = [post(0, 0), post(100, 0), post(104, 0)];
  const { rows: out, merged, thinned } = thinLamps(rows);
  assert.deepEqual(out, rows);
  assert.deepEqual([merged, thinned], [0, 0]);
});

test('thinLamps_resultDoesNotDependOnInputOrder', () => {
  const rows = [...Array.from({ length: 30 }, (_, k) => post(k * 3, (k % 2) * 0.5)), ...Array.from({ length: 12 }, (_, k) => post(200 + k * 0.4, 5)), hang(500, 500)];
  const shuffled = [...rows].sort((p, q) => Math.sin(p[0] * 7.1 + p[1]) - Math.sin(q[0] * 7.1 + q[1]));
  assert.deepEqual(thinLamps(shuffled), thinLamps([...rows].reverse()));
  assert.deepEqual(thinLamps(shuffled), thinLamps(rows));
});

test('thinLamps_hangingLampsOnlyMergeWithin1p5m', () => {
  const rows = [hang(0, 0), hang(1, 0), ...Array.from({ length: 10 }, (_, k) => hang(100 + k * 3, 0))];
  const { rows: out, merged, thinned } = thinLamps(rows);
  assert.equal(out.length, 11);
  assert.deepEqual([merged, thinned], [1, 0]);
});

test('lampsForTiles_thinsOverTheWholeCityBeforeCuttingIntoTiles', () => {
  // a 3 m row of posts crossing the tile edge x 500: thinned as one row, not once per tile
  const tiles = new Map([['0_0', { roads: [], buildings: [] }], ['1_0', { roads: [], buildings: [] }]]);
  const pts = Array.from({ length: 30 }, (_, k) => [440 + k * 3, 100]);
  const { byTile, thin } = lampsForTiles(pts, tiles, grid);
  const xs = [...byTile.values()].flat().map((r) => r[0]).sort((a, b) => a - b);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] - xs[k - 1] >= 20, `gap ${xs[k] - xs[k - 1]} at ${xs[k]}`);
  assert.equal(thin.merged + thin.thinned, 30 - xs.length);
});

// #2725 Task 3: drawing
const noBridges = { surfaceAt: () => null, areaFor: () => null, pieceFor: () => null };
const plainMaterials = { get: () => ({}) };   // the factories need three.js, which node does not have
// three.js is not installed in node: just enough of it for the lamps group
class FakeGeometry { translate() { return this; } setAttribute() {} }
class FakeInstanced { constructor(geometry, material, count) { Object.assign(this, { geometry, material, count }); } }
class FakeGroup { constructor() { this.children = []; } add(child) { this.children.push(child); } }
const fakeLib = { THREE: { Group: FakeGroup, CylinderGeometry: FakeGeometry, BoxGeometry: FakeGeometry, InstancedMesh: FakeInstanced, InstancedBufferAttribute: class { constructor(array) { this.array = array; } } } };
const slope = (x) => 0.1 * x;   // ground rising 10 cm per metre along x

test('wireSpan_runsFromE0ToE1', () => {
  // a = 0: wire direction (0, 1); e0 -3, e1 9: centre 3 m along +z of the lamp, length 12
  const [spot] = realLampSpots([[10, 20, 1, 0, 4, 0, -3, 0, 9, 1]]);
  const span = wireSpan(spot);
  assert.ok(Math.abs(span.x - 10) < 1e-9 && Math.abs(span.z - 23) < 1e-9 && Math.abs(span.length - 12) < 1e-9, JSON.stringify(span));
});

test('wireSpan_rowWithoutEndsKeepsTheCarriagewayWire', () => {
  const [spot] = realLampSpots([[0.5, 50, 1, A, 4, -0.5]]);
  assert.deepEqual(wireSpan(spot), { ...wireCentre(spot), length: 8 });
});

test('mastSpots_oneAtEveryMastEndNoneAtAFacadeOrABareLamp', () => {
  const spots = realLampSpots([
    [0, 0, 1, 0, 4, 0, -3, 0, 9, 1],   // mast at e0 only
    [20, 0, 1, 0, 4, 0, -4, 0, 4, 0],  // two masts
    [40, 0, 1, 0, 4, 0, -4, 1, 4, 1],  // facade both
    [60, 0, 1, 0, 4, 0, 0, 0, 0, 0],   // bare: no wire, no mast
    [80, 0, 0, 0, 0]                   // a post
  ]);
  const masts = mastSpots(spots).map((m) => [m.x, m.z]);
  assert.deepEqual(masts, [[0, -3], [20, -4], [20, 4]]);
});

test('buildRoadTile_drawsTheWireFromE0ToE1AndOneInstancedMastPerMastEnd', () => {
  const rows = [[10, 20, 1, 0, 4, 0, -3, 0, 9, 1], [40, 20, 1, 0, 4, 0, -4, 1, 4, 1], [70, 20, 1, 0, 4, 0, 0, 0, 0, 0]];
  const { lamps } = buildRoadTile([], slope, noBridges, plainMaterials, null, fakeLib, undefined, undefined, rows);
  const byName = Object.fromEntries(lamps.children.map((child) => [child.name, child]));
  assert.equal(byName['lamp-masts'].count, 1, 'one mast end (the first lamp\'s e0)');
  assert.equal(byName['lamp-wires'].count, 2, 'the bare lamp draws no wire');
  const wire = byName['lamp-wires'].instanceMatrix.array;
  // first wire: centre (10, y, 23), length 12 along z (column 0 = x axis scaled by the length)
  assert.ok(Math.abs(wire[12] - 10) < 1e-4 && Math.abs(wire[14] - 23) < 1e-4, `wire centre ${wire[12]}, ${wire[14]}`);
  assert.ok(Math.abs(Math.hypot(wire[0], wire[2]) - 12) < 1e-4, `wire length ${Math.hypot(wire[0], wire[2])}`);
  const lampY = slope(10) + HANG_HEIGHT;
  assert.ok(Math.abs(wire[13] - (lampY + WIRE_LIFT)) < 1e-4, `wire height ${wire[13]}`);
  // the mast stands at (10, 17) on its own ground and reaches the wire over the lamp's ground
  const mast = byName['lamp-masts'].instanceMatrix.array;
  assert.ok(Math.abs(mast[12] - 10) < 1e-4 && Math.abs(mast[14] - 17) < 1e-4, `mast at ${mast[12]}, ${mast[14]}`);
  assert.ok(Math.abs(mast[13] - slope(10)) < 1e-4, `mast foot ${mast[13]}`);
  const height = mast[5] * 7.2;
  assert.ok(Math.abs(mast[13] + height - (lampY + WIRE_LIFT)) < 0.2, `mast top ${mast[13] + height}`);
});
