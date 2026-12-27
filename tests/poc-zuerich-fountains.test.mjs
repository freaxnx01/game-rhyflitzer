// #1720: the Zürich public fountains (Stadt Zürich "Brunnen" WFS, CC0) -- frame transform, kind/material
// classification, placement against the tile roads and buildings, and their triangles. Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fountainKind, fountainMaterial, fountainsInFrame } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const origin = { E: 2683000, N: 1247000 };
const frame = { x0: -1000, x1: 1000, z0: -1000, z1: 1000 };
const feature = (E, N, props) => ({ geometry: { type: 'Point', coordinates: [E, N] }, properties: { art: 'öffentlich', abgestellt: 'nein', brunnennummer: '1.1', ...props } });

test('fountainKind_figureBeatsColumnBeatsTrough', () => {
  assert.equal(fountainKind({ material_figur: 'Bronze', material_saeule: 'Granit' }), 2);
  assert.equal(fountainKind({ material_saeule: 'Granit' }), 1);
  assert.equal(fountainKind({ material_figur: null, material_saeule: '' }), 0);
});

test('fountainMaterial_mapsFirstMatchAndDefaultsToGrey', () => {
  assert.equal(fountainMaterial({ material_trog: 'Bronzeguss' }), 3);
  assert.equal(fountainMaterial({ material_trog: 'Holz' }), 4);
  assert.equal(fountainMaterial({ material_trog: 'Kunststein' }), 2);
  assert.equal(fountainMaterial({ material_trog: 'Muschelkalkstein' }), 1);
  assert.equal(fountainMaterial({ material_trog: 'GRANIT, Bronze' }), 3);   // first match in the code order 3, 4, 2, 1
  assert.equal(fountainMaterial({ material_trog: null }), 0);
  assert.equal(fountainMaterial({}), 0);
});

test('fountainsInFrame_transformsDropsAndSorts', () => {
  const geojson = { features: [
    feature(2683100.04, 1246990, { abgestellt: 'ja', brunnennummer: '7' }),
    feature(2682990, 1247020, {}),
    feature(2683010, 1247000, { art: 'Notwasserbrunnen' }),
    feature(2690000, 1247000, {})
  ] };
  const { fountains, dropped } = fountainsInFrame(geojson, origin, frame);
  assert.deepEqual(fountains, [[-10, -20, 0, 0, 1, '1.1'], [100, 10, 0, 0, 0, '7']]);
  assert.deepEqual(dropped, { emergency: 1, outside: 1 });
});

import { placeFountains, fountainShape } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const street = { cls: 'residential', w: 6, bridge: false, layer: 0, pts: [[0, 0], [0, 400]] };   // hw 3, runs +z

test('placeFountains_alignsWithStreetAndKeepsAFarOne', () => {
  const { placed } = placeFountains([[10, 100, 0, 0, 1, 'a']], [street], []);
  assert.deepEqual(placed, [[10, 100, 1.5708, 0, 0, 1]]);
});

test('placeFountains_pushesOffTheRibbon', () => {
  const { placed } = placeFountains([[1, 50, 0, 0, 1, 'a'], [-2, 60, 2, 0, 1, 'b']], [street], []);
  assert.deepEqual(placed.map(([x]) => x), [-5.3, 4.2]);        // figure: -(3 + 2.3); trough: 3 + 1.2
});

test('placeFountains_onTheCentrelineGoesLeft', () => {
  const { placed } = placeFountains([[0, 50, 0, 0, 1, 'a']], [street], []);
  assert.equal(placed[0][0], -4.2);                              // left of +z travel is -x
});

test('placeFountains_ignoresBridgesFootwaysAndDropsInsideBuildings', () => {
  const bridge = { ...street, bridge: true };
  const footway = { ...street, cls: 'footway' };
  const house = { ring: [[20, 20], [30, 20], [30, 30], [20, 30]] };
  const { placed, dropped } = placeFountains([[1, 50, 0, 0, 1, 'a'], [25, 25, 0, 0, 1, 'b']], [bridge, footway], [house]);
  assert.deepEqual(placed, [[1, 50, 0, 0, 0, 1]]);
  assert.deepEqual(dropped, { inBuilding: 1 });
});

test('fountainShape_vertexCountsPerKindAndNoWaterWhenOff', () => {
  const count = (f) => { const s = fountainShape(f); return [s.stone.positions.length / 3, s.water.positions.length / 3]; };
  assert.deepEqual(count([0, 0, 0, 0, 0, 1]), [60, 6]);          // 2 boxes × 5 faces × 6; one quad
  assert.deepEqual(count([0, 0, 0, 1, 0, 1]), [102, 6]);         // box 30 + octagonal prism 72 (8 side quads × 6 + top fan 8 × 3)
  assert.deepEqual(count([0, 0, 0, 2, 0, 1]), [216, 24]);        // 3 octagonal prisms; octagon fan 8 × 3
  assert.deepEqual(count([0, 0, 0, 2, 0, 0]), [216, 0]);
  const { water } = fountainShape([5, 7, 0, 0, 0, 1]);
  assert.ok(Math.abs(water.positions[1] - 0.82) < 1e-6);
});

import { fountainsForTiles } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 1 };
test('fountainsForTiles_edgeFountainUsesTheNeighboursRoadAndLandsOnce', () => {
  const tiles = new Map([
    ['0_0', { roads: [], buildings: [] }],
    ['1_0', { roads: [{ ...street, pts: [[501, 0], [501, 400]] }], buildings: [] }]
  ]);
  const { byTile } = fountainsForTiles([[499.95, 100, 0, 0, 1, 'a']], tiles, grid);
  const all = [...byTile.values()].flat();
  assert.equal(all.length, 1);
  assert.equal(all[0][0], 496.8);                                // pushed to 501 − (3 + 1.2): tile 0_0
  assert.ok(byTile.get('0_0'));
});

test('fountainsForTiles_isDeterministic', () => {
  const tiles = new Map([['0_0', { roads: [street], buildings: [] }]]);
  const rows = [[20, 4, 0, 0, 1, 'a'], [40, 9, 1, 3, 0, 'b']];
  const a = JSON.stringify([...fountainsForTiles(rows, tiles, grid).byTile]);
  const b = JSON.stringify([...fountainsForTiles([...rows].reverse(), tiles, grid).byTile]);
  assert.equal(a, b);
});

// 2026-12-27: the octagon's top fan read its points' angle as z, so every column and figure fountain shot triangles
// from its top to z = 0, kilometres away: bright lines in the air over the city.
test('fountainShape_farFromTheOrigin_everyVertexStaysAtTheFountain', () => {
  for (const kind of [0, 1, 2]) {
    const { stone, water } = fountainShape([-1070, 1628.7, 2.0275, kind, 1, 1]);
    for (const positions of [stone.positions, water.positions]) {
      for (let i = 0; i < positions.length; i += 3) {
        const reach = Math.hypot(positions[i] + 1070, positions[i + 2] - 1628.7);
        assert.ok(reach < 3, `kind ${kind}: a vertex ${reach.toFixed(1)} m off`);
      }
    }
  }
});

// #2732: the Aqui-Brunnen (no. 1237) is a free-standing green concrete wall with four slots, not a trough.
import { FOUNTAIN_SIZE } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

test('fountainKind_wallInTheTroughMaterial_isAWallUnlessFigureOrColumn', () => {
  assert.equal(fountainKind({ material_trog: 'grüne Betonwand' }), 3);
  assert.equal(fountainKind({ material_trog: 'grüne Betonwand', material_saeule: 'Granit' }), 1);
  assert.equal(fountainKind({ material_trog: 'grüne Betonwand', material_figur: 'Bronze' }), 2);
  assert.equal(fountainKind({ material_trog: 'Beton, grün eingefärbt' }), 0);
  assert.equal(fountainKind({ material_trog: null }), 0);
  assert.equal(fountainMaterial({ material_trog: 'grüne Betonwand' }), 2);
});

test('placeFountains_measuredWall_keepsThePointAndItsOwnAngle', () => {
  const { placed } = placeFountains([[1, 50, 3, 2, 1, '1237']], [street], []);
  assert.deepEqual(placed, [[1, 50, -0.171, 3, 2, 1]]);          // 1 m from the centreline, still not pushed
});

test('placeFountains_unmeasuredWall_isPlacedLikeATrough', () => {
  const { placed } = placeFountains([[1, 50, 3, 2, 1, 'x']], [street], []);
  assert.deepEqual(placed, [[4.2, 50, 1.5708, 3, 2, 1]]);
});

test('fountainShape_wall_hasFourOpenSlotsWithWater', () => {
  const { stone, water } = fountainShape([0, 0, 0, 3, 2, 1]);
  assert.equal(stone.positions.length / 3, 324);                 // slab 30, 5 piers 150, 4 sills 120, 4 slot tops 24
  assert.equal(stone.colours.length, stone.positions.length);
  assert.equal(water.positions.length / 3, 24);                  // one quad per slot
  assert.equal(fountainShape([0, 0, 0, 3, 2, 0]).water.positions.length, 0);

  const footXs = [];
  const ys = [];
  for (let i = 0; i < stone.positions.length; i += 3) {
    ys.push(stone.positions[i + 1]);
    if (stone.positions[i + 1] < 0) footXs.push(stone.positions[i]);
  }
  assert.ok(Math.abs(Math.min(...ys) + 0.3) < 1e-6 && Math.abs(Math.max(...ys) - 3.7) < 1e-6);
  for (const slot of FOUNTAIN_SIZE.wall.slots) {
    for (const edge of [slot - 0.3, slot + 0.3]) assert.ok(footXs.some((x) => Math.abs(x - edge) < 1e-5), `slot edge ${edge}`);
  }
  for (let i = 0; i < water.positions.length; i += 3) assert.ok(Math.abs(water.positions[i + 1] - 0.27) < 1e-6);
});

test('fountainShape_wall_slotTopsFaceDown', () => {
  const p = fountainShape([0, 0, 0, 3, 2, 1]).stone.positions;
  let down = 0;
  for (let i = 0; i < p.length; i += 9) {
    const flat = [1, 4, 7].every((k) => Math.abs(p[i + k] - 1.4) < 1e-6);
    const ny = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]);
    if (flat && ny < 0) down++;
  }
  assert.equal(down, 8);                                         // two triangles per slot
});

test('fountainShape_wallFarFromTheOrigin_staysInsideItsLength', () => {
  const { stone, water } = fountainShape([-1245.3, 806, -0.171, 3, 2, 1]);
  for (const positions of [stone.positions, water.positions]) {
    for (let i = 0; i < positions.length; i += 3) {
      assert.ok(Math.hypot(positions[i] + 1245.3, positions[i + 2] - 806) < 3.62);
    }
  }
});

import fs from 'node:fs';

// #2732: the committed list carries exactly one wall -- the Aqui-Brunnen -- changed by hand exactly as the new
// fountainKind would classify it (the city's own list has moved on since the fetch; no re-fetch).
test('committedData_theAquiBrunnenIsTheOnlyWall', () => {
  const read = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
  const { fountains } = read('fountains.json');
  assert.equal(fountains.length, 1019);
  assert.deepEqual(fountains.filter((row) => row[2] === 3), [[-1245.3, 806, 3, 2, 1, '1237']]);
  assert.deepEqual(read('tiles/12_8.json').fountains.filter((row) => row[3] === 3), [[-1245.3, 806, -0.171, 3, 2, 1]]);
});
