// PoC Zürich (#2442): the surface sidecar's data. sf rides on the tile road records (written only when not asphalt,
// so 1..5 or absent) and surfaces.json holds the paved areas for the bake. This passes before the real run (no sf yet)
// and guards the shipped data after it: pipeline/surface_osm.py --tiles patches the tiles in place by origId.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);

test('tileRoads_sf_isAMaterialId1to5OrAbsent', () => {
  const dir = new URL('tiles/', DATA);
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    for (const road of JSON.parse(fs.readFileSync(new URL(file, dir))).roads ?? []) {
      assert.ok(road.sf === undefined || (Number.isInteger(road.sf) && road.sf >= 1 && road.sf <= 5), `${file} ${road.id}`);
    }
  }
});

test('surfacesJson_whenPresent_isSfc1WithRingsOfThreeOrMore', () => {
  const url = new URL('surfaces.json', DATA);
  if (!fs.existsSync(url)) return;
  const data = JSON.parse(fs.readFileSync(url));
  assert.equal(data.format, 'SFC1');
  assert.ok(data.areas.every((a) => a.sf >= 0 && a.sf <= 5 && a.ring.length >= 3));
});
