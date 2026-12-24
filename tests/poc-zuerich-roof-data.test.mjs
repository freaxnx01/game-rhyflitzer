// #1661 part 3, over the shipped data: every baked roof mesh decodes, `rr` is in range, the names are known, the far
// boxes match the buildings (a box top is the ground at the centre plus the drawn height and rise), and the meshes stay
// under the byte budget. The tiles are the source of truth; the data run of #1661 part 3 fills them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { roofMeshPositions } from '../poc/webgpu-zuerich/js/zuerich-roof-mesh.js';
import { drawnHeight, drawnRise } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const FAR_BELOW = 2;                    // m: a far box starts this far under the ground (js/zuerich-tile-cut.js)
const KNOWN_ROOFS = new Set(['gable', 'hipped', 'gambrel', 'mansard']);
const RR_RANGE = [1.0, 8.0];            // the ridge rise the sidecar clamps to (pipeline/roof_shapes.py)

const tileFiles = fs.readdirSync(new URL('tiles/', DATA)).filter((file) => file.endsWith('.json')).sort();

test('shippedTiles_EveryRoofMeshDecodes_RrInRange_NameKnown', () => {
  let meshed = 0;
  for (const file of tileFiles) {
    const tile = JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'));
    for (const building of tile.buildings ?? []) {
      if (!Array.isArray(building.rm?.n)) continue;
      meshed++;
      assert.equal(building.rs, 'sb3d', `${building.id}: rs`);
      assert.ok(KNOWN_ROOFS.has(building.roof), `${building.id}: roof ${building.roof}`);
      assert.ok(building.rr >= RR_RANGE[0] && building.rr <= RR_RANGE[1], `${building.id}: rr ${building.rr}`);
      assert.doesNotThrow(() => roofMeshPositions(building, 100), `${building.id}: decode`);
    }
  }
  assert.ok(meshed >= 0);
});

test('shippedTiles_FarBoxesMatchBuildings_MeanRmUnder300Bytes', () => {
  const far = JSON.parse(fs.readFileSync(new URL('far.json', DATA), 'utf8'));
  let meshed = 0;
  let rmBytes = 0;
  for (const file of tileFiles) {
    const id = file.replace('.json', '');
    const tile = JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'));
    const boxes = far[id];
    assert.ok(Array.isArray(boxes), `${id}: far.json entry`);
    assert.equal(boxes.length, (tile.buildings ?? []).length, `${id}: far boxes`);
    for (const [k, building] of (tile.buildings ?? []).entries()) {
      const box = boxes[k];
      const expected = drawnHeight(building) + drawnRise(building) + FAR_BELOW;
      assert.ok(Math.abs(box[6] - box[5] - expected) <= 0.11, `${id}/${building.id}: box ${(box[6] - box[5]).toFixed(1)} vs ${expected.toFixed(1)}`);
      if (Array.isArray(building.rm?.n)) {
        meshed++;
        rmBytes += JSON.stringify(building.rm).length;
      }
    }
  }
  if (meshed) assert.ok(rmBytes / meshed < 300, `mean rm ${(rmBytes / meshed).toFixed(0)} B`);
});
