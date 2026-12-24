// #1551 Task 14: tiles fade in and out. Each layer of a tile has a value 0..1 in a cols x rows texture (R detail, G buildings);
// a fragment survives when that value reaches its 4 x 4 Bayer threshold, so the dither thins out and fills in over the fade.
// The node builders are thin; the numbers (thresholds, texel layout) are plain and tested in node, where three.js is not installed.

/**
 * For a module's top-level `await import(...)`: null where three.js cannot be imported because there is no browser (node tests
 * inject fakes through `lib`); in a browser a failed import is a real error and is rethrown, never swallowed.
 */
export function nullInNode(error) {
  if (typeof window !== 'undefined' || typeof document !== 'undefined') throw error;
  return null;
}

/** three + TSL, or null in node (see nullInNode). */
export const threeLib = await Promise.all([import('three/webgpu'), import('three/tsl')])
  .then(([THREE, tsl]) => ({ THREE, tsl }))
  .catch(nullInNode);

export const LAYERS = Object.freeze({ detail: 0, buildings: 1 });

/** 4 x 4 Bayer index 0..15 at pixel (x, y): 4 * B2(x, y) + B2(x >> 1, y >> 1) with B2 = (2x + 3y) mod 4 over single bits. */
export function bayerIndex(x, y) {
  const b2 = (a, b) => (2 * a + 3 * b) % 4;
  return 4 * b2(x & 1, y & 1) + b2((x >> 1) & 1, (y >> 1) & 1);
}

/** The discard threshold of Bayer index k: (k + 0.5) / 16. */
export const bayerThreshold = (k) => (k + 0.5) / 16;

export const BAYER_THRESHOLDS = Object.freeze(Array.from({ length: 16 }, (_, k) => bayerThreshold(k)));

/** The one helper that stamps a geometry with its tile's cell (a constant per-vertex float the fade shader reads). */
export function addTileCell(geometry, cell, lib = threeLib) {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('tileCell', new lib.THREE.BufferAttribute(new Float32Array(count).fill(cell), 1));
  return geometry;
}

/**
 * The (i, j) of a tile cell. The interpolated attribute reaches the fragment a hair below the integer (33.99999), so the row
 * is floor((cell + 0.5) / cols), never floor(cell / cols); i may then be a hair off an integer, which the +0.5 texel centre absorbs.
 */
export function cellToIJ(cell, cols) {
  const j = Math.floor((cell + 0.5) / cols);
  return { i: cell - j * cols, j };
}

/** The buildings/detail layer draws where its fade value reaches the threshold; the far city draws exactly where it does not. */
export const layerVisible = (value, threshold) => value >= threshold;
export const farVisible = (value, threshold) => value < threshold;

function layerIndex(layer) {
  if (!(layer in LAYERS)) throw new Error(`unknown tile layer: ${layer}`);
  return LAYERS[layer];
}

/** The fragment's 4 x 4 Bayer threshold (bayerThreshold of bayerIndex at its screen pixel) as a TSL node. */
export function bayerThresholdNode(lib = threeLib) {
  const { screenCoordinate, mod, floor } = lib.tsl;
  const x = mod(floor(screenCoordinate.x), 4);
  const y = mod(floor(screenCoordinate.y), 4);
  const b2 = (a, b) => mod(a.mul(2).add(b.mul(3)), 4);
  const index = b2(mod(x, 2), mod(y, 2)).mul(4).add(b2(floor(x.div(2)), floor(y.div(2))));
  return index.add(0.5).div(16);
}

export function createTileFade(grid, lib = threeLib) {
  if (!lib) throw new Error('three.js is not available');
  const { THREE } = lib;
  const data = new Float32Array(grid.cols * grid.rows * 4);
  const texture = new THREE.DataTexture(data, grid.cols, grid.rows, THREE.RGBAFormat, THREE.FloatType);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;

  const texel = (id) => {
    const [i, j] = String(id).split('_').map(Number);
    return (j * grid.cols + i) * 4;
  };

  function set(id, layer, value) {
    data[texel(id) + layerIndex(layer)] = value;
    texture.needsUpdate = true;
  }

  function get(id, layer) {
    return data[texel(id) + layerIndex(layer)];
  }

  // The tile's value from the tileCell attribute (the fragment's Bayer threshold is bayerThresholdNode).
  function valueNode() {
    const { attribute, vec2, floor, texture: sample } = lib.tsl;
    const cell = attribute('tileCell', 'float');
    const j = floor(cell.add(0.5).div(grid.cols)); // see cellToIJ
    const i = cell.sub(j.mul(grid.cols));
    const uv = vec2(i.add(0.5).div(grid.cols), j.add(0.5).div(grid.rows));
    const rgba = sample(texture, uv);
    return rgba;
  }

  function maskNode(layer) {
    const channel = layerIndex(layer);
    return valueNode()['rg'[channel]].greaterThanEqual(bayerThresholdNode(lib));
  }

  /** The far city draws where buildings < the same Bayer threshold: the exact complement of maskNode('buildings'). */
  function farMaskNode() {
    return valueNode().g.lessThan(bayerThresholdNode(lib)); // farVisible: the exact complement of the buildings mask
  }

  return { set, get, texture, maskNode, farMaskNode };
}
