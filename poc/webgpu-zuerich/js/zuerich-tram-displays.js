// PoC Zürich (#2766): draws the trams' displays -- the line number on its line colour and the destination, on the
// front, the tail (the number alone) and the sides. One instanced mesh for every display of every tram: each display
// is the unit quad of zuerich-tram-model.js, laid onto its module by the module's own matrix times the slot's, and it
// reads its row of the display atlas (zuerich-tram-display.js) through a per-instance `displayRect`. So a line or a
// destination more costs a row of texture, never geometry or a draw call. three.js is not installed in node: the node
// tests inject fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { tramDisplaySlots, tramDisplayQuad } from './zuerich-tram-model.js';
import { ATLAS_ROWS, DISPLAY_GRID, createDisplayAtlas, displayRect } from './zuerich-tram-display.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const TRAM_DISPLAY_MATERIAL_KEY = 'tramDisplay';
/** A line without a colour of its own (OSM does not always carry one) shows its number on black. */
export const NO_LINE_COLOUR = '#000000';

// One atlas, texture and material per page (per material cache): the trams and a preview tram share them.
const shared = new WeakMap();

function sharedAtlas(materials, lib) {
  if (shared.has(materials)) return shared.get(materials);
  const { DataTexture, SRGBColorSpace, NearestFilter, LinearFilter } = lib.THREE;
  const atlas = createDisplayAtlas(ATLAS_ROWS);
  const texture = new DataTexture(atlas.data, atlas.width, atlas.height);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;   // up close a cell is one crisp LED
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  const state = { atlas, texture, uploaded: atlas.version };
  shared.set(materials, state);
  return state;
}

// out = a * b for column-major 4 x 4 matrices (a the module's, b the slot's).
function multiply(out, a, b) {
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      out[column * 4 + row] = a[row] * b[column * 4] + a[4 + row] * b[column * 4 + 1] + a[8 + row] * b[column * 4 + 2] + a[12 + row] * b[column * 4 + 3];
    }
  }
}

/**
 * The displays of up to `trams` trams: `{ mesh, rowOf(display), begin(), add(module, elements, row), end() }`. `mesh`
 * is the one instanced mesh (`trams-displays`, to be added to the scene). `rowOf({ line, colour, destination })` is
 * the display's row in the atlas. A frame is `begin()`, then `add` for every drawn module -- `module` its index in the
 * tram, `elements` its Matrix4 elements, `row` what its tram shows; modules without a display add nothing -- then `end()`.
 */
export function createTramDisplays({ trams, materials, lib = threeLib }) {
  const { THREE } = lib;
  const state = sharedAtlas(materials, lib);
  const slots = tramDisplaySlots();
  const capacity = trams * slots.length;
  const geometry = tramDisplayQuad(lib);
  const rects = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  geometry.setAttribute('displayRect', rects);
  const material = materials.get(TRAM_DISPLAY_MATERIAL_KEY, null, () => city.createTramDisplayMaterial(state.texture, DISPLAY_GRID));
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'trams-displays';
  mesh.count = 0;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  const matrix = new THREE.Matrix4();
  let count = 0;

  function add(module, elements, row) {
    for (const slot of slots) {
      if (slot.module !== module || count >= capacity) continue;
      multiply(matrix.elements, elements, slot.matrix);
      mesh.setMatrixAt(count, matrix);
      rects.array.set(displayRect(row, slot.part), count * 4);
      count += 1;
    }
  }

  function end() {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    rects.needsUpdate = true;
    if (state.uploaded === state.atlas.version) return;
    state.texture.needsUpdate = true;   // a display shown for the first time: its row goes to the GPU
    state.uploaded = state.atlas.version;
  }

  return {
    mesh,
    rowOf: (display) => state.atlas.rowOf(display),
    begin() { count = 0; },
    add,
    end
  };
}

/**
 * Gives a preview tram (buildTramPreview) its displays: `display` is `{ line, colour, destination }`. The mesh is
 * added to the preview's group, so it stands and turns with it.
 */
export function tramPreviewDisplays(preview, materials, display = {}, lib = threeLib) {
  const displays = createTramDisplays({ trams: 1, materials, lib });
  const row = displays.rowOf({ line: String(display.line ?? '11'), colour: display.colour ?? NO_LINE_COLOUR, destination: display.destination ?? '' });
  displays.begin();
  preview.userData.tram.moduleX.forEach((x, module) => displays.add(module, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1], row));
  displays.end();
  preview.add(displays.mesh);
  return displays.mesh;
}
