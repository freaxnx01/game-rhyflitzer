// #2212 (C6-like, mirrors terrainbake-drift.test.mjs): the committed light field bake against the live build -- a
// change to world_hochrhein.json, terrain_hochrhein.mmh, the light terrain bake or the field code that isn't
// re-baked (node pipeline/bake_fields.mjs) fails this, instead of silently shipping a stale .bin the browser falls
// back from (G5 hides that from the player, not from CI).
// #2285 (A1): the bake now also carries each parcel's topology (pts/tris, FPB2) -- the browser's baked path trusts it
// without recomputing fieldTopology, so a stale topology (e.g. a FIELD_EDGE/triangulate change left unbaked) would
// otherwise ship silently as long as the point count happens to still match (A4's guard only checks the count).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeFields, fileFor } from '../pipeline/bake_fields.mjs';
import { decodeFieldBake } from '../fieldbake.js';

const STALE = 'field bake is stale: run node pipeline/bake_fields.mjs';
const within = (a, b, eps = 0.01) => a.length === b.length && Array.from(a).every((v, i) => Math.abs(v - b[i]) <= eps);

test('field bake drift: the committed light field bake matches the live build and current inputs', async () => {
  const fresh = await bakeFields();
  const committed = decodeFieldBake(new Uint8Array(readFileSync(fileFor())));
  const freshDecoded = decodeFieldBake(fresh.encoded);

  assert.equal(committed.header.terrainKey, fresh.terrainKey, STALE);

  for (let list = 0; list < 2; list++) {
    const c = committed.lists[list], f = freshDecoded.lists[list];
    assert.equal(c.size, f.size, `${STALE} (list ${list} record count differs)`);
    const cKeys = [...c.keys()].sort(), fKeys = [...f.keys()].sort();
    assert.deepEqual(cKeys, fKeys, `${STALE} (list ${list} index set differs)`);
    for (const [k, rec] of f) {
      const cr = c.get(k);
      assert.ok(within(rec.y, cr.y), `${STALE} (list ${list} index ${k} heights differ by more than 0.01 m)`);
      assert.ok(within(rec.pts, cr.pts, 1e-3), `${STALE} (list ${list} index ${k} topology points differ)`);
      assert.deepEqual(Array.from(rec.tris), Array.from(cr.tris), `${STALE} (list ${list} index ${k} topology triangles differ)`);
    }
  }
});
