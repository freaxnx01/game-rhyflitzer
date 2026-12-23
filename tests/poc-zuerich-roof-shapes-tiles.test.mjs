// #1661 part 3: tools/roof-shapes-tiles.mjs -- baking the roof records of part 1 into the shipped tiles: rm/rr/rs/roof
// on each listed building, the far boxes following the drawn rise, index.json bytes and the swisstopo source line, pm
// and the tile's roofs flag dropped when a building's flat-ness changes (#1630 samples it again). The skeleton comes in
// as a function; the run is idempotent (a second run changes no file).
import test from 'node:test';
import assert from 'node:assert/strict';
import { patchTiles } from '../poc/webgpu-zuerich/tools/roof-shapes-tiles.mjs';
import { drawnRise } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { hasRoofMesh } from '../poc/webgpu-zuerich/js/zuerich-roof-mesh.js';

const RING = [[10, 20], [18, 20], [18, 32], [10, 32]];          // 8 x 12 m

/** The exact skeleton of an axis-aligned rectangle (as in the roof-bake tests): two ridge nodes, four faces. */
const rectSkeleton = (polygon) => {
  const ring = polygon.length > 3 && polygon[polygon.length - 1][0] === polygon[0][0] && polygon[polygon.length - 1][1] === polygon[0][1]
    ? polygon.slice(0, -1)
    : polygon;
  if (ring.length !== 4) return null;
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const [minx, maxx] = [Math.min(...xs), Math.max(...xs)];
  const [minz, maxz] = [Math.min(...zs), Math.max(...zs)];
  const [width, height] = [maxx - minx, maxz - minz];
  const t = Math.min(width, height) / 2;
  const [midx, midz] = [(minx + maxx) / 2, (minz + maxz) / 2];
  const square = width === height;
  const nodes = square
    ? [[midx, midz, t]]
    : height > width ? [[midx, minz + t, t], [midx, maxz - t, t]] : [[minx + t, midz, t], [maxx - t, midz, t]];
  const near = (corner) => {
    if (square) return nodes[0];
    const along = height > width ? corner[1] : corner[0];
    return along < (height > width ? midz : midx) ? nodes[0] : nodes[1];
  };
  const polygons = ring.map((corner, i) => {
    const next = ring[(i + 1) % 4];
    const horizontal = corner[1] === next[1];
    const endEdge = horizontal === (height >= width);
    return endEdge
      ? [i, (i + 1) % 4, 4 + nodes.indexOf(near(corner))]
      : [i, (i + 1) % 4, 4 + nodes.indexOf(near(next)), 4 + nodes.indexOf(near(corner))];
  });
  return { vertices: [...ring.map(([x, z]) => [x, z, 0]), ...nodes], polygons };
};

/** A one-tile world: fresh deep copies, a far box per building ([.., y0, y1] like far.json) and an index entry. */
const world = (buildings) => {
  const fresh = structuredClone(buildings);
  const tenth = (value) => Math.round(value * 10) / 10;
  const far = {
    '1_1': fresh.map((building) => {
      const ground = 50;
      return [10, 26, 12, 8, 0, tenth(ground - 2), tenth(ground + Math.max(building.h ?? 2.4, 2.4) + drawnRise(building) + 2)];
    })
  };
  const index = { sources: ['© OpenStreetMap contributors, ODbL'], tiles: { '1_1': { bytes: 999, buildings: fresh.length } } };
  return { input: { tiles: new Map([['1_1', { json: { buildings: fresh }, zth: 100 }]]), far, index }, buildings: fresh };
};

test('patchTiles_ListedBuilding_GetsRoofRrRsRm_FarTopMovesByTheRise', () => {
  const gable = { id: 7, h: 9, roof: 'gable', rect: [10, 26, 12, 8, 0], ring: RING };   // drawnRise = ridgeRise(8) ~ 3.1
  const { input, buildings } = world([gable]);
  const y1 = input.far['1_1'][0][6];
  const expectedY1 = Math.round((y1 + 4.8 - drawnRise(buildings[0])) * 10) / 10;   // rise 3.1 -> 4.8: y1 + 1.7
  const stats = patchTiles(input, { 7: ['gable', 4.8, 'gege'] }, rectSkeleton);
  const baked = input.tiles.get('1_1').json.buildings[0];
  assert.equal(baked.roof, 'gable');
  assert.equal(baked.rs, 'sb3d');
  assert.equal(baked.rr, 4.8);
  assert.ok(hasRoofMesh(baked));
  assert.equal(input.far['1_1'][0][6], expectedY1);
  assert.deepEqual(stats.changedTiles, ['1_1']);
  assert.equal(stats.meshed, 1);
});

test('patchTiles_FlatRecordOnAGable_DropsRmRr_FarTopComesDown', () => {
  const meshed = { id: 9, h: 9, roof: 'hipped', rs: 'sb3d', rr: 4, rm: { n: [40, 40, 50, 40, 80, 50], t: [0, 1, 4, 1, 2, 4, 2, 3, 5, 3, 0, 5] }, ring: RING };
  const { input, buildings } = world([meshed]);
  const y1 = input.far['1_1'][0][6];
  const expectedY1 = Math.round((y1 - drawnRise(buildings[0])) * 10) / 10;
  patchTiles(input, { 9: ['flat'] }, rectSkeleton);
  assert.deepEqual(input.tiles.get('1_1').json.buildings[0], { id: 9, h: 9, roof: 'flat', ring: RING });
  assert.equal(input.far['1_1'][0][6], expectedY1);
});

test('patchTiles_FlatnessChanges_DropsPm_AndTheTilesRoofsFlag', () => {
  const flat = { id: 5, h: 8, roof: 'flat', pm: [120, 130, 90], ring: RING };
  const setup = world([flat]);
  setup.input.index.tiles['1_1'].roofs = true;                                            // #1630's roof bake flag
  patchTiles(setup.input, { 5: ['gable', 4.8, 'gege'] }, rectSkeleton);
  const baked = setup.input.tiles.get('1_1').json.buildings[0];
  assert.equal(baked.roof, 'gable');
  assert.equal('pm' in baked, false);                                                    // the colour is sampled again
  assert.equal('roofs' in setup.input.index.tiles['1_1'], false);
});

test('patchTiles_UnlistedOrUnderADeck_Untouched', () => {
  const unlisted = { id: 11, h: 8, roof: 'flat', ring: RING };
  const deck = { id: 12, h: 6, roof: 'flat', deck: true, rh: 0, ring: RING };
  const { input, buildings } = world([unlisted, deck]);
  const farBefore = structuredClone(input.far);
  const stats = patchTiles(input, { 12: ['gable', 4.8, 'gege'] }, rectSkeleton);
  assert.deepEqual(input.tiles.get('1_1').json.buildings, buildings);
  assert.deepEqual(input.far, farBefore);
  assert.deepEqual(stats.changedTiles, []);
});

test('patchTiles_UnlistedStaleMesh_LosesRmRrRs_FarTopComesDown', () => {
  const stale = { id: 13, h: 8, roof: 'hipped', rs: 'sb3d', rr: 3.5, rm: { n: [40, 40, 35], t: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4] }, ring: RING };
  const { input, buildings } = world([stale]);
  const y1 = input.far['1_1'][0][6];
  const expectedY1 = Math.round((y1 - drawnRise(buildings[0])) * 10) / 10;
  patchTiles(input, {}, rectSkeleton);
  assert.deepEqual(input.tiles.get('1_1').json.buildings[0], { id: 13, h: 8, roof: 'hipped', ring: RING });
  assert.equal(input.far['1_1'][0][6], expectedY1);
});

test('patchTiles_SecondRun_ChangesNothing', () => {
  const gable = { id: 7, h: 9, roof: 'gable', rect: [10, 26, 12, 8, 0], ring: RING };
  const flat = { id: 8, h: 9, roof: 'hipped', rs: 'sb3d', rr: 4, rm: { n: [40, 40, 50], t: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4] }, ring: RING };
  const { input } = world([gable, flat]);
  const roofs = { 7: ['gable', 4.8, 'gege'], 8: ['flat'] };
  patchTiles(input, roofs, rectSkeleton);
  const after = JSON.stringify({ tiles: [...input.tiles.values()].map((tile) => tile.json), far: input.far, index: input.index });
  const stats = patchTiles(input, roofs, rectSkeleton);
  assert.deepEqual(JSON.stringify({ tiles: [...input.tiles.values()].map((tile) => tile.json), far: input.far, index: input.index }), after);
  assert.deepEqual(stats.changedTiles, []);
});

test('patchTiles_Index_BytesFollowTheTile_SourceLineOnce', () => {
  const { input } = world([{ id: 7, h: 9, roof: 'flat', ring: RING }]);
  const roofs = { 7: ['gable', 4.8, 'gege'] };
  patchTiles(input, roofs, rectSkeleton);
  const tile = input.tiles.get('1_1');
  assert.equal(input.index.tiles['1_1'].bytes, Buffer.byteLength(JSON.stringify(tile.json)) + tile.zth);
  assert.equal(input.index.sources.filter((line) => line === 'Roof shapes: swissBUILDINGS3D © swisstopo').length, 1);
  patchTiles(input, roofs, rectSkeleton);
  assert.equal(input.index.sources.filter((line) => line === 'Roof shapes: swissBUILDINGS3D © swisstopo').length, 1);
});
