// #2240 (mirrors tests/fieldbake-drift.test.mjs): the committed road bakes against the live build, for both
// profiles -- a change to world_hochrhein.json, either terrain bake or the road code that isn't re-baked
// (node pipeline/bake_roads.mjs) fails this, instead of silently shipping a stale .bin the browser falls back from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeRoads, fileFor, ribbonHeightsFor } from '../pipeline/bake_roads.mjs';
import { decodeRoadBake } from '../roadbake.js';
import { loadHochrheinNode } from '../pipeline/hochrhein-node.mjs';
import { ribbonFrame, ribbonHeights } from '../hochrhein-roadbuild.js';

const STALE = 'road bake is stale: run node pipeline/bake_roads.mjs';
const within = (a, b, eps = 0.01) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);

// #2327 (A2): the OSM-drift guard both game.js's ribbonHeightsFor and this heightsFor rely on -- a road's captured
// record is used only when its sample count still matches the live frame it's being paired with; any mismatch (or
// a missing record) falls back to live (null) for that one road. No other test here forces this branch: every
// ribbon captured in bakeRoads matches its own pass-2 frame by construction (same run, same inputs).
test('bake_roads ribbonHeightsFor (#2327 A2): falls back to null on a sample-count mismatch or a missing record', () => {
  const heightsFor = ribbonHeightsFor([{ n: 3, hl: [1, 2, 3], hr: [4, 5, 6] }]);
  assert.deepEqual(heightsFor({}, 0, { left: [0, 0, 0] }), { n: 3, hl: [1, 2, 3], hr: [4, 5, 6] }, 'matching n uses the record');
  assert.equal(heightsFor({}, 0, { left: [0, 0] }), null, 'fewer live samples than the record falls back to null');
  assert.equal(heightsFor({}, 0, { left: [0, 0, 0, 0] }), null, 'more live samples than the record falls back to null');
  assert.equal(heightsFor({}, 1, { left: [0, 0, 0] }), null, 'a road index past the end of the ribbons array falls back to null');
});

// #2240 (A2, Task 2): the ribbons section stores each road's pre-extension edge heights (hochrhein-roadbuild.js's
// ribbonHeights) as float32 -- exactly Math.fround of the live build, no cm quantisation like marks/discs. This is
// the bake step itself, not the drift check against a committed file (below). Computed directly per road
// (ribbonFrame/ribbonHeights), not read back out of PREP.DUAL_DRAWN/ROAD_SURF by r.id -- an OSM way routinely
// splits into several L.roads entries sharing the same id (confirmed: ~180 ids repeat), so r.id cannot key a
// per-road lookup there either.
for (const [fitN, profile] of [[4, 'full'], [2, 'light']]) {
  test(`bakeRoads (#2240 A2, Task 2): ribbon heights (${profile}) are Math.fround of the live buildRoadSurfaces output, for every road`, async () => {
    const { encoded } = await bakeRoads(profile);
    const { ribbons } = decodeRoadBake(encoded);

    const { HDATA, HW, RB } = await loadHochrheinNode({ fitN, baked: true, roads: true });
    const terrainH = HW.terrain.terrainH;
    let i = 0;
    for (const r of HDATA.layout.roads) if (!r.bridge) {
      const hFn = RB.onProfile(r) ? RB.roadHeightFn(r) : null;
      const hAt = (p, t) => hFn ? hFn(p, t) + 0.04 : terrainH(p[0], p[1]) + 0.04;
      const frame = ribbonFrame(r.pts, r.w / 2, true, RB.roadClipFn(r));
      const { hl: liveHl, hr: liveHr } = ribbonHeights(frame, hAt, true);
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
