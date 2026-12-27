import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BASE = new URL('../poc/webgpu-zuerich/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, BASE), 'utf8'));
const doc = read('data/church-index.json');
const set = read('assets/landmarks/churches/index.json').landmarks;
const landmarks = read('assets/landmarks/index.json').landmarks;
const LANDMARK_CHURCHES = ['grossmuenster', 'fraumuenster', 'st-peter', 'wasserkirche', 'kirche-enge', 'liebfrauenkirche'];

test('churchIndex_CommittedFile_HoldsTheChurchSetAndTheSixLandmarkChurches', () => {
  assert.equal(doc.format, 'CHI1');
  const ids = doc.churches.map((row) => row[0]);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), [...Object.keys(set), ...LANDMARK_CHURCHES].sort());
  assert.equal(ids.length, 68);
});

test('churchIndex_Rows_AreInTheWorldFrameOfTheModels', () => {
  for (const [id, , cx, cz, kreis, x0, z0, x1, z1, footprint] of doc.churches) {
    const bounds = (set[id] ?? landmarks[id]).bounds;
    assert.ok(Number.isInteger(kreis) && kreis >= 0 && kreis <= 12, id);
    assert.ok(cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1, `${id}: centre inside its box`);
    // the outline (OSM) and the model (swissBUILDINGS3D) are the same building: the boxes overlap and agree to 20 m (the model of two churches also takes in an adjoining building)
    assert.ok(Math.min(x1, bounds.max[0]) > Math.max(x0, bounds.min[0]) && Math.min(z1, bounds.max[2]) > Math.max(z0, bounds.min[2]), `${id}: box overlaps the model`);
    assert.ok(Math.abs(x0 - bounds.min[0]) < 20 && Math.abs(x1 - bounds.max[0]) < 20 && Math.abs(z0 - bounds.min[2]) < 20 && Math.abs(z1 - bounds.max[2]) < 20, `${id}: box matches the model`);
    if (footprint) assert.ok(Array.isArray(footprint) && footprint.length >= 6 && footprint.length % 2 === 0, `${id}: footprint ring`);
  }
});

test('churchIndex_Names_NoPlaceholderNumberNoYear', () => {
  for (const row of doc.churches) {
    assert.ok(row[1] === null || (typeof row[1] === 'string' && !/\d{6,}/.test(row[1])), row[0]);
    assert.equal(row.length, 10, 'no year column: the GWR year is not reliably the building year');
  }
  assert.ok(doc.churches.filter((row) => row[1] === null).length > 0);
  assert.equal(doc.churches.find((row) => row[0] === 'grossmuenster')[1], 'Grossmünster');
});
