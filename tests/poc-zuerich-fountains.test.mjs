// #1720: the Zürich public fountains (Stadt Zürich "Brunnen" WFS, CC0) -- frame transform, kind/material
// classification, placement against the tile roads and buildings, and their triangles. Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fountainKind, fountainMaterial, fountainsInFrame } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const origin = { E: 2683000, N: 1247000 };
const frame = { x0: -1000, x1: 1000, z0: -1000, z1: 1000 };
const feature = (E, N, props) => ({ geometry: { type: 'Point', coordinates: [E, N] }, properties: { art: 'öffentlich', abgestellt: 'nein', brunnennummer: '1.1', ...props } });

test('fountainKind_figureBeatsColumnBeatsTrough', () => {
  assert.equal(fountainKind({ material_figur: 'Bronze', material_saeule: 'Granit' }), 2);
  assert.equal(fountainKind({ material_saeule: 'Granit' }), 1);
  assert.equal(fountainKind({ material_figur: null, material_saeule: '' }), 0);
});

test('fountainMaterial_mapsFirstMatchAndDefaultsToGrey', () => {
  assert.equal(fountainMaterial({ material_trog: 'Bronzeguss' }), 3);
  assert.equal(fountainMaterial({ material_trog: 'Holz' }), 4);
  assert.equal(fountainMaterial({ material_trog: 'Kunststein' }), 2);
  assert.equal(fountainMaterial({ material_trog: 'Muschelkalkstein' }), 1);
  assert.equal(fountainMaterial({ material_trog: 'GRANIT, Bronze' }), 3);   // first match in the code order 3, 4, 2, 1
  assert.equal(fountainMaterial({ material_trog: null }), 0);
  assert.equal(fountainMaterial({}), 0);
});

test('fountainsInFrame_transformsDropsAndSorts', () => {
  const geojson = { features: [
    feature(2683100.04, 1246990, { abgestellt: 'ja', brunnennummer: '7' }),
    feature(2682990, 1247020, {}),
    feature(2683010, 1247000, { art: 'Notwasserbrunnen' }),
    feature(2690000, 1247000, {})
  ] };
  const { fountains, dropped } = fountainsInFrame(geojson, origin, frame);
  assert.deepEqual(fountains, [[-10, -20, 0, 0, 1, '1.1'], [100, 10, 0, 0, 0, '7']]);
  assert.deepEqual(dropped, { emergency: 1, outside: 1 });
});
