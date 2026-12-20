// #2240 (mirrors tests/fieldbake-drift.test.mjs): the committed road bakes against the live build, for both
// profiles -- a change to world_hochrhein.json, either terrain bake or the road code that isn't re-baked
// (node pipeline/bake_roads.mjs) fails this, instead of silently shipping a stale .bin the browser falls back from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeRoads, fileFor } from '../pipeline/bake_roads.mjs';
import { decodeRoadBake } from '../roadbake.js';
import { loadHochrheinNode } from '../pipeline/hochrhein-node.mjs';

const STALE = 'road bake is stale: run node pipeline/bake_roads.mjs';
const within = (a, b, eps = 0.01) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);

// #2240 (A2, Task 2): the ribbons section stores each road's pre-extension edge heights (hochrhein-roadbuild.js's
// ribbonHeights) as float32 -- exactly Math.fround of the live build, no cm quantisation like marks/discs. This is
// the bake step itself, not the drift check against a committed file (below).
for (const [fitN, profile] of [[4, 'full'], [2, 'light']]) {
  test(`bakeRoads (#2240 A2, Task 2): ribbon heights (${profile}) are Math.fround of the live buildRoadSurfaces output, for every road`, async () => {
    const { encoded } = await bakeRoads(profile);
    const { ribbons } = decodeRoadBake(encoded);

    const { HDATA, PREP, ROAD_SURF } = await loadHochrheinNode({ fitN, baked: true, roads: true });
    let i = 0;
    for (const r of HDATA.layout.roads) if (!r.bridge) {
      const drawn = PREP.DUAL_DRAWN.get(r.id), sf = ROAD_SURF.get(r);
      const liveHl = drawn ? drawn.hl : sf.hl, liveHr = drawn ? drawn.hr : sf.hr;
      const rec = ribbons[i];
      assert.equal(rec.n, liveHl.length, `road ${r.id} sample count`);
      for (let k = 0; k < rec.n; k++) {
        assert.equal(rec.hl[k], Math.fround(liveHl[k]), `road ${r.id} hl[${k}]`);
        assert.equal(rec.hr[k], Math.fround(liveHr[k]), `road ${r.id} hr[${k}]`);
      }
      i++;
    }
    assert.equal(i, ribbons.length);
  });
}

for (const profile of ['full', 'light']) {
  test(`road bake drift (${profile}): the committed road bake matches the live build and current inputs`, async () => {
    const fresh = await bakeRoads(profile);
    const committed = decodeRoadBake(new Uint8Array(readFileSync(fileFor(profile))));
    const freshDecoded = decodeRoadBake(fresh.encoded);

    assert.equal(committed.header.terrainKey, fresh.terrainKey, STALE);
    assert.deepEqual(committed.header.keys, freshDecoded.header.keys, `${STALE} (marking keys differ)`);
    assert.equal(committed.ribbons.length, freshDecoded.ribbons.length, `${STALE} (ribbon count differs)`);
    assert.equal(committed.marks.length, freshDecoded.marks.length, `${STALE} (mark count differs)`);
    assert.equal(committed.discs.length, freshDecoded.discs.length, `${STALE} (disc count differs)`);

    for (let i = 0; i < freshDecoded.ribbons.length; i++) {
      const c = committed.ribbons[i], f = freshDecoded.ribbons[i];
      assert.equal(c.n, f.n, `${STALE} (ribbon ${i} sample count differs)`);
      assert.ok(within(f.hl, c.hl), `${STALE} (ribbon ${i} hl differs by more than 0.01 m)`);
      assert.ok(within(f.hr, c.hr), `${STALE} (ribbon ${i} hr differs by more than 0.01 m)`);
    }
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
