// #2200 (mirrors fieldbake-drift.test.mjs): the committed light ground bake against a fresh one -- a change to
// world_hochrhein.json, terrain_hochrhein.mmh, the light terrain bake, groundSampler, the patch cell order or the
// stream ribbons that isn't re-baked (node pipeline/bake_ground.mjs) fails this, instead of silently shipping a stale
// .bin the browser falls back from. The bake is exact, so the comparison is byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeGround, fileFor } from '../pipeline/bake_ground.mjs';
import { decodeGroundBake, groundBakeKey } from '../groundbake.js';

const STALE = 'ground bake is stale: run node pipeline/bake_ground.mjs';

test('ground bake drift: the committed light ground bake matches a fresh bake of the current inputs', async () => {
  const fresh = await bakeGround();
  const bytes = new Uint8Array(readFileSync(fileFor()));
  assert.equal(decodeGroundBake(bytes).header.key, groundBakeKey(fresh.terrainKey), STALE);
  assert.equal(bytes.byteLength, fresh.encoded.byteLength, STALE);
  assert.ok(bytes.every((v, i) => v === fresh.encoded[i]), STALE);
});
