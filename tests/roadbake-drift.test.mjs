// #2240 (mirrors tests/fieldbake-drift.test.mjs): the committed road bakes against the live build, for both
// profiles -- a change to world_hochrhein.json, either terrain bake or the road code that isn't re-baked
// (node pipeline/bake_roads.mjs) fails this, instead of silently shipping a stale .bin the browser falls back from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeRoads, fileFor, ribbonHeightsFor, assertTerrainBake } from '../pipeline/bake_roads.mjs';
import { decodeRoadBake } from '../roadbake.js';
import { loadHochrheinNode, ringXZ } from '../pipeline/hochrhein-node.mjs';
import { ribbonFrame, ribbonHeights, stripData } from '../hochrhein-roadbuild.js';

const STALE = 'road bake is stale: run node pipeline/bake_roads.mjs';
const within = (a, b, eps = 0.01) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);

// #2246: a bake now contains a live terrain build, so each profile is baked once per file, not once per test
const bakes = new Map();
const bakeOnce = (profile) => { if (!bakes.has(profile)) bakes.set(profile, bakeRoads(profile)); return bakes.get(profile); };

// #2327 (A2): the OSM-drift guard both game.js's ribbonHeightsFor and this heightsFor rely on -- a road's captured
// record is used only when its sample count still matches the live frame it's being paired with; any mismatch (or
// a missing record) falls back to live (null) for that one road.
test('bake_roads ribbonHeightsFor (#2327 A2): falls back to null on a sample-count mismatch or a missing record', () => {
  const heightsFor = ribbonHeightsFor([{ n: 3, hl: [1, 2, 3], hr: [4, 5, 6] }]);
  assert.deepEqual(heightsFor({}, 0, { left: [0, 0, 0] }), { n: 3, hl: [1, 2, 3], hr: [4, 5, 6] }, 'matching n uses the record');
  assert.equal(heightsFor({}, 0, { left: [0, 0] }), null, 'fewer live samples than the record falls back to null');
  assert.equal(heightsFor({}, 0, { left: [0, 0, 0, 0] }), null, 'more live samples than the record falls back to null');
  assert.equal(heightsFor({}, 1, { left: [0, 0, 0] }), null, 'a road index past the end of the ribbons array falls back to null');
});

// #2246: the committed file against an independent live build -- what ?nobake=1 draws (part 1 design, G6)
for (const [fitN, profile] of [[4, 'full'], [2, 'light']]) {
  test(`road bake (#2246): every committed height is within 1 cm of the live build (${profile})`, async () => {
    const committed = decodeRoadBake(new Uint8Array(readFileSync(fileFor(profile))));
    const { HDATA, HW, RB, ROAD_SURF } = await loadHochrheinNode({ fitN, roads: true });
    const L = HDATA.layout, terrainH = HW.terrain.terrainH;
    const off = [];   // every item over 1 cm, listed together
    const compare = (label, got, want) => {
      assert.equal(got.length, want.length, `${label}: sample count`);
      let worst = 0; for (let k = 0; k < want.length; k++) worst = Math.max(worst, Math.abs(got[k] - want[k]));
      if (!(worst <= 0.01)) off.push(`${label}: ${(worst * 100).toFixed(2)} cm`);
    };
    const roads = L.roads.filter((r) => !r.bridge);
    assert.equal(committed.ribbons.length, roads.length);
    roads.forEach((r, i) => {
      const hFn = RB.onProfile(r) ? RB.roadHeightFn(r) : null;
      const { hl, hr } = ribbonHeights(ribbonFrame(r.pts, r.w / 2, true, RB.roadClipFn(r)), (p, t) => (hFn ? hFn(p, t) : terrainH(p[0], p[1])) + 0.04, true);
      compare(`ribbon ${i} (way ${r.id})`, [...committed.ribbons[i].hl, ...committed.ribbons[i].hr], [...hl, ...hr]);
    });
    for (const [part, kind, lines] of [['rails', 'rail', L.rail], ['bounds', 'boundary', L.boundaries.map((b) => b.pts)]]) {
      assert.equal(committed[part].length, lines.length);
      lines.forEach((pts, i) => { const { hl, hr } = RB.lineHeights(kind, pts); compare(`${kind} ${i}`, [...committed[part][i].hl, ...committed[part][i].hr], [...hl, ...hr]); });
    }
    const { runs } = RB.markingRuns(L.roads, ROAD_SURF);
    assert.equal(committed.marks.length, runs.length);
    runs.forEach(({ data }, i) => { const m = committed.marks[i]; compare(`mark ${i}`, stripData(m.left, m.right, m.hl, m.hr, m.dist, m.tileLen).pos, data.pos); });
    const discs = [...RB.endDiscs(L.roads), ...RB.junctionDiscs()];
    assert.equal(committed.discs.length, discs.length);
    committed.discs.forEach((d, i) => compare(`disc ${i}`, d.y, ringXZ(d.x, d.z, d.r).map(([x, z]) => RB.discY(x, z, 0.05))));
    assert.deepEqual(off, []);
  });
}

test('bakeRoads (#2246): refuses a terrain bake whose key is not the live one', () => {
  assert.throws(() => assertTerrainBake('light', 'not-the-key'), /terrain bake key mismatch/);
});

for (const profile of ['full', 'light']) {
  test(`road bake drift (${profile}): the committed road bake matches the live build and current inputs`, async () => {
    const fresh = await bakeOnce(profile);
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
