// #1900 Task 4: the pure half of the street trees -- a register row's shape, the per-tile budget and
// the OSM park trees that give way where a drawn register tree stands. Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  streetTreeShape, streetTreeRows, dedupeParkTrees,
  TILE_STREET_TREE_BUDGET, STREET_TREE_TIER, PARK_DUP_MAPPED, PARK_DUP_SCATTER
} from '../poc/webgpu-zuerich/js/zuerich-street-trees.js';

test('streetTreeShape_broadleaf_theDeciduousProportions', () => {
  // the game's own deciduous crown (treegeo SPECIES_SHAPE): the crown starts at 0.30 of the height
  const shape = streetTreeShape({ height: 20, crown: 8, kind: 0 });
  assert.equal(shape.crownBase, 6);
  assert.equal(shape.crownHeight, 14);
  assert.equal(shape.crownRadius, 4);
  assert.equal(shape.trunkScale, 6 + 0.3 * 14);
  assert.equal(shape.blobRadius, 5);
});

test('streetTreeShape_conifer_theSpruceProportions', () => {
  // the spruce cone: the crown reaches further down, 0.22 of the height
  const shape = streetTreeShape({ height: 20, crown: 8, kind: 1 });
  assert.equal(shape.crownBase, 4.4);
  assert.equal(shape.crownHeight, 15.6);
  assert.equal(shape.crownRadius, 4);
  assert.equal(shape.trunkScale, 4.4 + 0.3 * 15.6);
  assert.equal(shape.blobRadius, 5);
});

test('streetTreeShape_otherKindValues_readAsBroadleaf', () => {
  assert.deepEqual(
    streetTreeShape({ height: 10, crown: 6, kind: undefined }),
    streetTreeShape({ height: 10, crown: 6, kind: 0 })
  );
});

test('streetTreeRows_atMostTheBudget_aPrefixInOrder', () => {
  const rows = Array.from({ length: 600 }, (_, k) => [k, -k, 12, 7, k % 2]);
  const tile = { data: { streetTrees: rows } };
  const drawn = streetTreeRows(tile);
  assert.equal(drawn.length, TILE_STREET_TREE_BUDGET);
  assert.equal(TILE_STREET_TREE_BUDGET, 500);
  assert.deepEqual(drawn, rows.slice(0, 500));   // the sidecar is priority-ordered: the prefix is the pick
});

test('streetTreeRows_fewerRows_allOfThem', () => {
  const rows = [[1, 2, 12, 7, 0], [3, 4, 9, 5, 1]];
  assert.deepEqual(streetTreeRows({ data: { streetTrees: rows } }), rows);
});

test('streetTreeRows_missingData_noRows', () => {
  assert.deepEqual(streetTreeRows({ data: {} }), []);
  assert.deepEqual(streetTreeRows({}), []);
  assert.deepEqual(streetTreeRows(null), []);
});

test('streetTreeRows_neverMutatesItsInput', () => {
  const rows = Array.from({ length: 520 }, (_, k) => [k * 0.5, -k * 0.25, 12, 7, 0]);
  const before = rows.map((row) => [...row]);
  const drawn = streetTreeRows({ data: { streetTrees: rows } });
  drawn.push([999, 999, 1, 1, 1]);   // the result is a new array: what a caller does to it stays there
  assert.deepEqual(rows, before);
});

const parkTree = (x, z, osm) => ({ x, z, ...(osm === undefined ? {} : { osm }) });

test('dedupeParkTrees_mappedTreeWithARowWithinFiveMetres_dropped', () => {
  const trees = [parkTree(0, 0, true)];
  assert.deepEqual(dedupeParkTrees(trees, [[3, 4, 12, 7, 0]]), []);   // exactly 5 m: within
  assert.deepEqual(dedupeParkTrees(trees, [[3, 4.1, 12, 7, 0]]).length, 1);   // 5.08 m: kept
});

test('dedupeParkTrees_scatteredTreeWithARowWithinTwelveMetres_dropped', () => {
  const trees = [parkTree(0, 0, false)];
  assert.deepEqual(dedupeParkTrees(trees, [[0, 12, 12, 7, 0]]), []);  // exactly 12 m: within
  assert.deepEqual(dedupeParkTrees(trees, [[0, 12.5, 12, 7, 0]]).length, 1);   // 12.5 m: kept
});

test('dedupeParkTrees_theOthersStayWhereTheyAre', () => {
  const trees = [
    parkTree(0, 0, true),          // a row right under it: dropped
    parkTree(100, 0, true),        // 6 m from the nearest row: kept (mapped, 5 m)
    parkTree(200, 0, false),       // 13 m from the nearest row: kept (scattered, 12 m)
    parkTree(300, 0)               // no osm flag: scattered
  ];
  const rows = [[0, 0, 12, 7, 0], [106, 0, 12, 7, 0], [213, 0, 12, 7, 0]];
  const kept = dedupeParkTrees(trees, rows);
  assert.deepEqual(kept, [trees[1], trees[2], trees[3]]);
});

test('dedupeParkTrees_noRows_allKept', () => {
  const trees = [parkTree(0, 0, true), parkTree(1, 1, false)];
  assert.deepEqual(dedupeParkTrees(trees, []), trees);
});

test('dedupeParkTrees_neverMutatesItsInput', () => {
  const trees = [parkTree(0, 0, true)];
  const rows = [[0, 0, 12, 7, 0]];
  dedupeParkTrees(trees, rows);
  assert.deepEqual(trees, [parkTree(0, 0, true)]);
  assert.deepEqual(rows, [[0, 0, 12, 7, 0]]);
});

test('dedupeParkTrees_radiiAreTheSpecs', () => {
  assert.equal(PARK_DUP_MAPPED, 5);
  assert.equal(PARK_DUP_SCATTER, 12);
});

// a deterministic spread of park trees and rows over a 400 m square: the grid must answer exactly what
// a brute-force O(n*m) reference does (and being a cell grid, not the loop, is what makes it cheap)
test('dedupeParkTrees_matchesABruteForceReference', () => {
  let seed = 0x1900;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const trees = Array.from({ length: 400 }, () => parkTree(random() * 400, random() * 400, random() < 0.6));
  const rows = Array.from({ length: 300 }, () => [random() * 400, random() * 400, 12, 7, 0]);
  const bruteForce = (tree) => rows.some(([x, z]) =>
    Math.hypot(x - tree.x, z - tree.z) <= (tree.osm ? PARK_DUP_MAPPED : PARK_DUP_SCATTER));
  assert.deepEqual(dedupeParkTrees(trees, rows), trees.filter((tree) => !bruteForce(tree)));
});

test('streetTreeTier_isCoarse', () => {
  assert.equal(STREET_TREE_TIER, 'coarse');
});
