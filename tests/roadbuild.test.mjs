import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadHochrheinNode, ringXZ } from '../pipeline/hochrhein-node.mjs';
import { stripData } from '../hochrhein-roadbuild.js';
import { probeValue } from '../worldprobe.js';

test('roadbuild (#2239): the module imports no three.js and touches no DOM', () => {
  const src = readFileSync(new URL('../hochrhein-roadbuild.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|\blocation\.|localStorage|ERA_COLLECT/);
});

// Node's V8 and the fingerprint-recording browser's V8 (Playwright/Chromium) take the same terrain-bake maths to
// sub-micrometre-different results (observed max 8.3e-7 m, confirmed deterministic in Node, present already in
// terrainH -- untouched by #2239) -- far below the cm precision the game and its own bake-drift check
// (pipeline/bake_terrain.mjs's `within`) already treat as the noise floor. 1e-4 m is 100x that drift and 100x
// tighter than the cm check, so a real road-stage bug (which would move a height by cm or more) still fails loud.
const HEIGHT_EPS = 1e-4;
const closeTo = (got, want, label) => assert.ok(Math.abs(got - want) <= HEIGHT_EPS, `${label}: got ${got}, want ${want} (within ${HEIGHT_EPS})`);

test('roadbuild: Node road surfaces give the fingerprint\'s roadTopH at every probe point (full, baked terrain)', async () => {
  const { HW } = await loadHochrheinNode({ fitN: 4, baked: true, roads: true });
  const fp = JSON.parse(readFileSync(new URL('./world_fingerprint/hochrhein.json', import.meta.url), 'utf8')).values;
  let onRoad = 0;
  for (let i = 0; fp[`point/${i}`]; i++) {
    const [x, z] = fp[`point/${i}`], row = fp[`row/${i}/0`];
    closeTo(HW.terrain.terrainH(x, z), row.terrainH, `terrainH at point/${i}`);
    closeTo(HW.surfaces.roadTopH(x, z), row.roadTopH, `roadTopH at point/${i}`);
    if (row.roadTopH !== row.terrainH) onRoad++;
  }
  assert.equal(onRoad, 99); // 93 + 6 probe points where the #1421 German-bank track crosses a road
});

// #2239: the road topology (ROAD_SURF, marking keys/runs, end and junction discs) comes from L.roads/L.junctions alone,
// not the terrain fit lattice -- fitN 4 (full) and fitN 2 (light) give the same counts, measured against the first run
const ROAD_COUNTS = { roadSurfSize: 3667, keysLength: 3, runsModern: 29, runsPlain: 1044, sumPos: 1119924, endsLength: 7192, junctionsLength: 3118 };

// #2240 (Task 1): stripData is ribbonData's own last loop (quad expansion from left/right/hl/hr/dist), pulled out so
// the pipeline bake can share it. Round-trip: read left/right/hl/hr back out of a real marking run's own pos (A =
// quad i's corner 0, B = corner 1, and for the last quad also D/C = corner i+1's left/right), and the v0 column back
// out of its own uv, then feed those straight back into stripData with tileLen = 1 (dist is already /tileLen in the
// original uv, so dividing by 1 again reproduces it exactly) -- bit-identical pos/nrm/uv is the only possible result.
test('stripData: quad expansion from left/right/hl/hr/dist matches ribbonData\'s own pos/nrm/uv', async () => {
  const { HDATA, RB, ROAD_SURF } = await loadHochrheinNode({ fitN: 2, baked: true, roads: true });
  const { runs } = RB.markingRuns(HDATA.layout.roads, ROAD_SURF);
  const run = runs.find((r) => r.data.pos.length >= 36);   // at least 2 quads, so the last-quad D/C branch is exercised
  const { pos, uv } = run.data;
  const nQuads = pos.length / 18;
  const left = [], right = [], hl = [], hr = [], dist = [];
  for (let i = 0; i < nQuads; i++) {
    const b = i * 18, ub = i * 12;
    left.push([pos[b], pos[b + 2]]); hl.push(pos[b + 1]);
    right.push([pos[b + 3], pos[b + 5]]); hr.push(pos[b + 4]);
    dist.push(uv[ub + 1]);
    if (i === nQuads - 1) {
      left.push([pos[b + 15], pos[b + 17]]); hl.push(pos[b + 16]);
      right.push([pos[b + 6], pos[b + 8]]); hr.push(pos[b + 7]);
      dist.push(uv[ub + 5]);
    }
  }
  const got = stripData(left, right, hl, hr, dist, 1);
  assert.deepEqual(got.pos, run.data.pos);
  assert.deepEqual(got.nrm, run.data.nrm);
  assert.deepEqual(got.uv, run.data.uv);
});

for (const fitN of [4, 2]) {
  test(`roadbuild: Node road-stage counts match the recorded constants (fitN ${fitN}, baked terrain)`, async () => {
    const { HDATA, HW, RB, ROAD_SURF } = await loadHochrheinNode({ fitN, baked: true, roads: true });
    const L = HDATA.layout;
    const { keys, runs } = RB.markingRuns(L.roads, ROAD_SURF);
    const ends = RB.endDiscs(L.roads), junctions = RB.junctionDiscs();
    assert.equal(ROAD_SURF.size, ROAD_COUNTS.roadSurfSize);
    assert.equal(keys.length, ROAD_COUNTS.keysLength);
    assert.equal(runs.filter((r) => r.modern).length, ROAD_COUNTS.runsModern);
    assert.equal(runs.filter((r) => !r.modern).length, ROAD_COUNTS.runsPlain);
    assert.equal(runs.reduce((s, r) => s + r.data.pos.length, 0), ROAD_COUNTS.sumPos);
    assert.equal(ends.length, ROAD_COUNTS.endsLength);
    assert.equal(junctions.length, ROAD_COUNTS.junctionsLength);
    // every ringXZ point of every disc has a finite discY(x, z, 0.05) >= terrainH + 0.05 - 1e-9
    for (const d of [...ends, ...junctions]) for (const [x, z] of ringXZ(d.x, d.z, d.r)) {
      const y = RB.discY(x, z, 0.05);
      assert.ok(Number.isFinite(y), `discY at (${x}, ${z})`);
      assert.ok(y >= HW.terrain.terrainH(x, z) + 0.05 - 1e-9, `discY at (${x}, ${z}) below terrainH + 0.05`);
    }
  });
}
