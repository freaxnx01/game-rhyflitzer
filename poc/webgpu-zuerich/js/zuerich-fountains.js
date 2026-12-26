// #1720: Zürich's public fountains (Stadt Zürich "Brunnen" WFS, CC0) -- the city's point register turned into frame
// coordinates, classified by kind and material, placed against a tile's roads and buildings, and drawn as three
// simple shapes (trough, column, figure). Pure: no three.js, no DOM, so node --test can load it.
import { pointInRing } from './zuerich-geom.js';

// A4: three generic shapes, since the data carries no size or orientation -- figure beats column beats trough.
export const FOUNTAIN_COLOURS = [0x8d8f91, 0xbfae90, 0xa3a29c, 0x5d4a30, 0x7b5a3c];
export const FOUNTAIN_WATER_COLOUR = 0x3d6f86;

const hasMaterial = (value) => typeof value === 'string' && value.trim() !== '';

/** `2` figure (`material_figur` set) > `1` column (`material_saeule` set) > `0` trough. */
export function fountainKind(props) {
  if (hasMaterial(props.material_figur)) return 2;
  if (hasMaterial(props.material_saeule)) return 1;
  return 0;
}

// First match wins, in this order: bronze/iron family, wood, concrete/artificial stone, natural stone; else grey.
const MATERIAL_WORDS = [
  [3, ['bronze', 'guss', 'eisen', 'stahl', 'kupfer']],
  [4, ['holz']],
  [2, ['beton', 'kunststein', 'zement']],
  [1, ['sandstein', 'kalk', 'marmor', 'tuff']]
];

/** The material code (0..4) `material_trog` maps to, lower-cased, first word match in `MATERIAL_WORDS`'s order. */
export function fountainMaterial(props) {
  const text = typeof props.material_trog === 'string' ? props.material_trog.toLowerCase() : '';
  for (const [code, words] of MATERIAL_WORDS) {
    if (words.some((word) => text.includes(word))) return code;
  }
  return 0;
}

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * The WFS GeoJSON (`wvz_brunnen`) turned into frame rows `[x, z, kind, mat, water, number]`, x/z rounded to 0.1,
 * sorted by x then z. Drops `Notwasserbrunnen` (emergency fountains) and points outside `frame` ({ x0, x1, z0, z1 }).
 * `origin` is `{ E, N }` (LV95); `x = E - origin.E`, `z = -(N - origin.N)`.
 */
export function fountainsInFrame(geojson, origin, frame) {
  const fountains = [];
  const dropped = { emergency: 0, outside: 0 };
  for (const feature of geojson.features ?? []) {
    const props = feature.properties ?? {};
    if (props.art === 'Notwasserbrunnen') {
      dropped.emergency++;
      continue;
    }
    const [E, N] = feature.geometry.coordinates;
    const x = round1(E - origin.E);
    const z = round1(-(N - origin.N));
    if (x < frame.x0 || x > frame.x1 || z < frame.z0 || z > frame.z1) {
      dropped.outside++;
      continue;
    }
    const kind = fountainKind(props);
    const mat = fountainMaterial(props);
    const water = props.abgestellt === 'ja' ? 0 : 1;
    fountains.push([x, z, kind, mat, water, props.brunnennummer]);
  }
  fountains.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { fountains, dropped };
}
