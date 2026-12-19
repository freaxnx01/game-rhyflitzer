// #2240 (mirrors tests/fieldbake-drift.test.mjs): the committed road bakes against the live build, for both
// profiles -- a change to world_hochrhein.json, either terrain bake or the road code that isn't re-baked
// (node pipeline/bake_roads.mjs) fails this, instead of silently shipping a stale .bin the browser falls back from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeRoads, fileFor } from '../pipeline/bake_roads.mjs';
import { decodeRoadBake } from '../roadbake.js';

const STALE = 'road bake is stale: run node pipeline/bake_roads.mjs';
const within = (a, b, eps = 0.01) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);

for (const profile of ['full', 'light']) {
  test(`road bake drift (${profile}): the committed road bake matches the live build and current inputs`, async () => {
    const fresh = await bakeRoads(profile);
    const committed = decodeRoadBake(new Uint8Array(readFileSync(fileFor(profile))));
    const freshDecoded = decodeRoadBake(fresh.encoded);

    assert.equal(committed.header.terrainKey, fresh.terrainKey, STALE);
    assert.deepEqual(committed.header.keys, freshDecoded.header.keys, `${STALE} (marking keys differ)`);
    assert.equal(committed.marks.length, freshDecoded.marks.length, `${STALE} (mark count differs)`);
    assert.equal(committed.discs.length, freshDecoded.discs.length, `${STALE} (disc count differs)`);

    for (let i = 0; i < freshDecoded.marks.length; i++) {
      const c = committed.marks[i], f = freshDecoded.marks[i];
      assert.equal(c.keyIndex, f.keyIndex, `${STALE} (mark ${i} key differs)`);
      assert.equal(c.modern, f.modern, `${STALE} (mark ${i} era differs)`);
      assert.ok(within(f.left.flat(), c.left.flat()), `${STALE} (mark ${i} left differs by more than 0.01 m)`);
      assert.ok(within(f.right.flat(), c.right.flat()), `${STALE} (mark ${i} right differs by more than 0.01 m)`);
      assert.ok(within(f.hl, c.hl), `${STALE} (mark ${i} hl differs by more than 0.01 m)`);
      assert.ok(within(f.hr, c.hr), `${STALE} (mark ${i} hr differs by more than 0.01 m)`);
      assert.ok(within(f.dist, c.dist), `${STALE} (mark ${i} dist differs by more than 0.01 m)`);
    }
    for (let i = 0; i < freshDecoded.discs.length; i++) {
      const c = committed.discs[i], f = freshDecoded.discs[i];
      assert.ok(within(f.y, c.y), `${STALE} (disc ${i} differs by more than 0.01 m)`);
    }
  });
}
