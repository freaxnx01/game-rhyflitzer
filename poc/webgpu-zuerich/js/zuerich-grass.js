// #2846: grass -- the pure half. Two things are worked out here, both on the CPU and both from data the page has anyway:
//
// - the **green map** of a tile (`greenMapSteps`): two bytes every two metres, how green the ground is there (0 ... 255)
//   and what grows (0 a mown lawn ... 128 a meadow or a bank ... 255 a wood's floor). It is made from the tile's material
//   map (the aerial bake's surface ids), the slope of its heights (a steep piece of "asphalt" or "gravel" is a bank the
//   photo saw in shadow or in winter, not a yard), its OSM parks and meadows, its squares and its rail tracks, and
//   smoothed, so nothing green ends in a hard edge. The terrain's shader tints the ground by it (zuerich-grass-look.js).
// - the **field** around the camera (`createGrassField`): a square of metre cells that wraps around the viewer like the
//   rain's box, one texel a cell: the height of the drawn ground, how densely blades stand and how long they are. The
//   blades' vertex shader reads it (zuerich-grass-mesh.js); the page fills a few hundred cells a frame.
//
// No three.js, no DOM: node --test loads this module.
import { spend } from './zuerich-step-work.js';

/** px: a green map's edge. Its texel centres lie on the tile box's edges (as the material map's), 1.96 m apart. */
export const GREEN_PX = 256;

/** What grows, as the green map's second byte / 255: blades are short at 0, long at 0.5 and sparse and dark at 1. */
export const GROWTH = Object.freeze({ lawn: 0, garden: 0.3, meadow: 0.5, bank: 0.55, wood: 1 });

/** The material map's ids (pipeline/ground_photo.py; SURFACE of zuerich-ground-detail.js). */
const MATERIAL = Object.freeze({ asphalt: 0, sett: 1, paving: 2, gravel: 3, grass: 4, soil: 5 });

/**
 * How green a material is by itself. Grass is; `soil` is the bake's id for a wood's floor; `gravel` is what the photo
 * rule calls warm, light ground -- in the winter flights mostly dry grass and verges, so it is tinted half. `asphalt` is
 * the rule's catch-all for everything dull and only turns green on a slope (SLOPE).
 */
export const GREEN_SHARE = Object.freeze({ grass: 1, wood: 0.85, gravel: 0.5, slope: 0.92, meadow: 0.92 });

/** The rise per metre from which unpaved ground counts as a bank (about 10 degrees), and where it fully does (17 degrees). */
export const SLOPE = Object.freeze({ from: 0.18, to: 0.32 });

/** m: no green this close to a rail track's centre line (the ballast reads as gravel in the photo). */
export const RAIL_CLEAR = 3.2;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How steep the ground is at every sample of `heights` ({ hdr: { w, h, step }, data }): 0 level ... 1 a bank (SLOPE),
 * from the central differences of the samples. A Float32Array of w * h.
 */
export function steepness(heights) {
  const { hdr: { w, h, step }, data } = heights;
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const j0 = Math.max(0, j - 1), j1 = Math.min(h - 1, j + 1);
    for (let i = 0; i < w; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(w - 1, i + 1);
      const dx = (data[j * w + i1] - data[j * w + i0]) / ((i1 - i0) * step);
      const dz = (data[j1 * w + i] - data[j0 * w + i]) / ((j1 - j0) * step);
      out[j * w + i] = smoothstep(SLOPE.from, SLOPE.to, Math.hypot(dx, dz));
    }
  }
  return out;
}

/**
 * Calls `paint(index)` for every texel of a `px` x `px` map over `box` whose centre lies inside `rings` (an outline and
 * its holes, even-odd), row by row. The texel centres lie on the box's edges. Returns the number of ring edges tested.
 */
export function fillRings(rings, box, px, paint) {
  const pitchX = (box.x1 - box.x0) / (px - 1);
  const pitchZ = (box.z1 - box.z0) / (px - 1);
  let zMin = Infinity, zMax = -Infinity, edges = 0;
  for (const ring of rings) for (const point of ring) { zMin = Math.min(zMin, point[1]); zMax = Math.max(zMax, point[1]); }
  const rowFrom = Math.max(0, Math.ceil((zMin - box.z0) / pitchZ));
  const rowTo = Math.min(px - 1, Math.floor((zMax - box.z0) / pitchZ));
  const crossings = [];
  for (let row = rowFrom; row <= rowTo; row++) {
    const z = box.z0 + row * pitchZ;
    crossings.length = 0;
    for (const ring of rings) {
      edges += ring.length;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const zi = ring[i][1], zj = ring[j][1];
        if ((zi > z) !== (zj > z)) crossings.push(((ring[j][0] - ring[i][0]) * (z - zi)) / (zj - zi) + ring[i][0]);
      }
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k] - box.x0) / pitchX));
      const to = Math.min(px - 1, Math.floor((crossings[k + 1] - box.x0) / pitchX));
      for (let column = from; column <= to; column++) paint(row * px + column);
    }
  }
  return edges;
}

// Calls `paint(index)` for the texels within `reach` m of the polyline `points`.
function stampLine(points, reach, box, px, paint) {
  const pitch = (box.x1 - box.x0) / (px - 1);
  const around = Math.ceil(reach / pitch);
  const stamp = (x, z) => {
    const column = Math.round((x - box.x0) / pitch), row = Math.round((z - box.z0) / pitch);
    for (let r = Math.max(0, row - around); r <= Math.min(px - 1, row + around); r++) {
      for (let c = Math.max(0, column - around); c <= Math.min(px - 1, column + around); c++) {
        if (Math.hypot(box.x0 + c * pitch - x, box.z0 + r * pitch - z) <= reach) paint(r * px + c);
      }
    }
  };
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1];
    const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / pitch));
    for (let n = k === 0 ? 0 : 1; n <= pieces; n++) stamp(ax + ((bx - ax) * n) / pieces, az + ((bz - az) * n) / pieces);
  }
}

// One pass of the [1, 2, 1] / 4 blur along rows (stride 1) or columns (stride px), edges clamped.
function blurPass(source, target, px, stride) {
  for (let row = 0; row < px; row++) {
    for (let column = 0; column < px; column++) {
      const at = row * px + column;
      const along = stride === 1 ? column : row;
      const before = along > 0 ? source[at - stride] : source[at];
      const after = along < px - 1 ? source[at + stride] : source[at];
      target[at] = (before + 2 * source[at] + after) / 4;
    }
  }
}

function blurred(field, px) {
  const scratch = new Float32Array(field.length);
  blurPass(field, scratch, px, 1);
  blurPass(scratch, field, px, px);
  return field;
}

const ringsOf = (item) => [item.ring, ...(Array.isArray(item.holes) ? item.holes : [])];

/**
 * A tile's green map: a Uint8Array of GREEN_PX * GREEN_PX * 2 bytes, [green, growth] a texel, row 0 the north edge.
 * `tile` is a TileRecord: `box`, `heights`, `material` (the 512 px material map's bytes) and `data` (parks, fields,
 * squares, rail). A generator that yields between bounded steps (zuerich-step-work.js); returns null for a tile without
 * a material map, whose ground then keeps its look.
 */
export function* greenMapSteps(tile, px = GREEN_PX) {
  const { box, heights, material, data } = tile;
  if (!material) return null;
  const materialPx = Math.round(Math.sqrt(material.length));
  const steep = steepness(heights);
  const { hdr } = heights;
  yield;
  const green = new Float32Array(px * px);
  const growth = new Float32Array(px * px);
  const hard = new Uint8Array(px * px);   // ground that is never green: a building, water, stone, a square, the rails
  const toMaterial = (materialPx - 1) / (px - 1);
  const pitch = (box.x1 - box.x0) / (px - 1);
  for (let row = 0; row < px; row++) {
    const materialRow = Math.round(row * toMaterial) * materialPx;
    const sampleRow = Math.min(hdr.h - 1, Math.max(0, Math.round((box.z0 + row * pitch - hdr.z0) / hdr.step))) * hdr.w;
    for (let column = 0; column < px; column++) {
      const at = row * px + column;
      const id = material[materialRow + Math.round(column * toMaterial)];
      if (id === MATERIAL.grass) { green[at] = GREEN_SHARE.grass; growth[at] = GROWTH.garden; continue; }
      if (id === MATERIAL.soil) { green[at] = GREEN_SHARE.wood; growth[at] = GROWTH.wood; continue; }
      if (id !== MATERIAL.asphalt && id !== MATERIAL.gravel) { hard[at] = 1; continue; }
      const sample = Math.min(hdr.w - 1, Math.max(0, Math.round((box.x0 + column * pitch - hdr.x0) / hdr.step)));
      green[at] = Math.max(id === MATERIAL.gravel ? GREEN_SHARE.gravel : 0, steep[sampleRow + sample] * GREEN_SHARE.slope);
      growth[at] = GROWTH.bank;
    }
    if (spend('sample', px)) yield;
  }
  const ground = data.ground ?? {};
  for (const park of ground.parks ?? data.parks ?? []) {
    const lawn = park.ground === 'grass';
    const edges = fillRings(ringsOf(park), box, px, lawn
      ? (at) => { if (!hard[at]) growth[at] = GROWTH.lawn; }
      : (at) => { hard[at] = 1; });
    if (spend('edge', edges * 2)) yield;
  }
  for (const field of ground.fields ?? data.fields ?? []) {
    if (field.kind !== 'meadow') continue;
    const edges = fillRings(ringsOf(field), box, px, (at) => {
      if (hard[at]) return;
      green[at] = Math.max(green[at], GREEN_SHARE.meadow);
      growth[at] = GROWTH.meadow;
    });
    if (spend('edge', edges * 2)) yield;
  }
  for (const square of data.squares ?? []) {
    const edges = fillRings(ringsOf(square), box, px, (at) => { hard[at] = 1; });
    if (spend('edge', edges * 2)) yield;
  }
  for (const track of data.rail?.tracks ?? []) {
    stampLine(track.pts, RAIL_CLEAR, box, px, (at) => { hard[at] = 1; });
    if (spend('point', track.pts.length * 4)) yield;
  }
  yield;
  for (let at = 0; at < hard.length; at++) if (hard[at]) green[at] = 0;
  // the growth is smoothed weighted by the green, so bare ground beside a lawn does not drag its growth anywhere
  for (let at = 0; at < growth.length; at++) growth[at] *= green[at];
  yield;
  blurred(growth, px);
  yield;
  blurred(green, px);
  yield;
  const out = new Uint8Array(px * px * 2);
  for (let at = 0; at < green.length; at++) {
    out[at * 2] = Math.round(Math.min(1, green[at]) * 255);
    out[at * 2 + 1] = green[at] > 1e-4 ? Math.round(Math.min(1, growth[at] / green[at]) * 255) : Math.round(GROWTH.bank * 255);
  }
  return out;
}

/**
 * The shade of a tile's tree blobs (`blobs`: [x, z, radius] each, as zuerich-trees.js draws them on the ground): a byte
 * every texel of a `px` map over `box`, 0 open ground ... 255 black. A blob is `opacity` dark out to `core` of its radius
 * and fades to its edge; blobs over one another darken as their decals do.
 */
export function shadeMap(blobs, box, { opacity, core }, px = GREEN_PX) {
  const light = new Float32Array(px * px).fill(1);
  const pitch = (box.x1 - box.x0) / (px - 1);
  for (const [x, z, radius] of blobs) {
    const row0 = Math.max(0, Math.ceil((z - radius - box.z0) / pitch)), row1 = Math.min(px - 1, Math.floor((z + radius - box.z0) / pitch));
    const column0 = Math.max(0, Math.ceil((x - radius - box.x0) / pitch)), column1 = Math.min(px - 1, Math.floor((x + radius - box.x0) / pitch));
    for (let row = row0; row <= row1; row++) {
      for (let column = column0; column <= column1; column++) {
        const away = Math.hypot(box.x0 + column * pitch - x, box.z0 + row * pitch - z) / radius;
        light[row * px + column] *= 1 - opacity * smoothstep(1, core, away);
      }
    }
  }
  const out = new Uint8Array(px * px);
  for (let at = 0; at < out.length; at++) out[at] = Math.round((1 - light[at]) * 255);
  return out;
}

/** The shade (0 ... 1) of a shade map `bytes` over `box` at (x, z): the nearest texel (the field smooths it). */
export function shadeAt(bytes, box, x, z, px = GREEN_PX) {
  const column = Math.min(px - 1, Math.max(0, Math.round(((x - box.x0) / (box.x1 - box.x0)) * (px - 1))));
  const row = Math.min(px - 1, Math.max(0, Math.round(((z - box.z0) / (box.z1 - box.z0)) * (px - 1))));
  return bytes[row * px + column] / 255;
}

/** greenMapSteps run to its end. */
export function greenMap(tile, px = GREEN_PX) {
  const steps = greenMapSteps(tile, px);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * [green, growth] (0 ... 1 each) of a green map `bytes` over `box` at (x, z), bilinear between the texel centres (which
 * lie on the box's edges); written into `out`.
 */
export function greenAt(bytes, box, x, z, out = [0, 0], px = GREEN_PX) {
  const fx = Math.min(px - 1, Math.max(0, ((x - box.x0) / (box.x1 - box.x0)) * (px - 1)));
  const fz = Math.min(px - 1, Math.max(0, ((z - box.z0) / (box.z1 - box.z0)) * (px - 1)));
  const column = Math.min(px - 2, Math.floor(fx)), row = Math.min(px - 2, Math.floor(fz));
  const u = fx - column, v = fz - row;
  const at = (row * px + column) * 2;
  const below = at + px * 2;
  for (let channel = 0; channel < 2; channel++) {
    const top = bytes[at + channel] * (1 - u) + bytes[at + 2 + channel] * u;
    const bottom = bytes[below + channel] * (1 - u) + bytes[below + 2 + channel] * u;
    out[channel] = (top * (1 - v) + bottom * v) / 255;
  }
  return out;
}

// ---- the field around the camera

/**
 * The field: cells a side (a power of two), metres a cell, how a height becomes two bytes (centimetres over `low`), and
 * the steps the growth and the shade are kept in (four bits each, in one byte).
 */
export const FIELD = Object.freeze({ size: 128, cell: 1, low: -50, perMetre: 100, steps: 15 });

/** The share of green from which blades stand at all, and from which they stand at full density. */
export const BLADES = Object.freeze({ from: 0.55, full: 0.9 });

/** A height as the field's two bytes [high, low]. */
export function encodeHeight(height) {
  const value = Math.min(65535, Math.max(0, Math.round((height - FIELD.low) * FIELD.perMetre)));
  return [value >> 8, value & 255];
}

/** The height two bytes of the field stand for. */
export const decodeHeight = (high, low) => (high * 256 + low) / FIELD.perMetre + FIELD.low;

const wrap = (value, size) => ((value % size) + size) % size;

// The cells of a `size` window as offsets from its origin, nearest to its middle first: the order they are filled in.
function fillOrder(size) {
  const order = [];
  for (let dz = 0; dz < size; dz++) for (let dx = 0; dx < size; dx++) order.push([dx, dz, Math.hypot(dx - size / 2, dz - size / 2)]);
  order.sort((a, b) => a[2] - b[2]);
  return Uint16Array.from(order.flatMap(([dx, dz]) => [dx, dz]));
}

/**
 * The field of cells around the viewer. Cell (x, z) -- whole metres -- lives in texel (x mod size, z mod size), so a
 * window that moves fills only the rows and columns that come in; the texture wraps (RepeatWrapping) and the shader
 * needs no origin. A texel is [height high, height low, density, growth * 16 + shade].
 * - `heightAt(x, z)`: the drawn ground;
 * - `greenOf(x, z, out)`: [green, growth, shade] there, or null where no green map is loaded;
 * - `blocked(x, z)`: true where no blade may stand whatever the map says (a road, a sidewalk, a cutting).
 * `aim(x, z)` moves the window's middle; `step(cells)` fills up to that many cells that are due and returns true when
 * the data changed; `refresh()` has every cell read again (tiles came or went) without emptying any; `data` is the
 * texture's bytes.
 */
export function createGrassField({ heightAt, greenOf, blocked, size = FIELD.size }) {
  const data = new Uint8Array(size * size * 4);
  const due = new Uint8Array(size * size).fill(1);
  const order = fillOrder(size);
  const origin = { x: 0, z: 0 };
  const pair = [0, 0, 0];
  let pending = size * size;
  let placed = false;
  let filled = 0;

  const markDue = (texel) => {
    if (!due[texel]) pending++;
    due[texel] = 1;
  };

  // A row or column that comes into the window still holds the cells it left on the far side: empty it at once.
  function clearLine(worldLine, alongX) {
    const line = wrap(worldLine, size);
    for (let k = 0; k < size; k++) {
      const texel = alongX ? k * size + line : line * size + k;
      data[texel * 4 + 2] = 0;
      markDue(texel);
    }
  }

  function clearAll() {
    for (let texel = 0; texel < size * size; texel++) data[texel * 4 + 2] = 0;
    due.fill(1);
    pending = size * size;
  }

  function moveAxis(from, to, alongX) {
    if (to > from) for (let line = from + size; line < to + size; line++) clearLine(line, alongX);
    else for (let line = to; line < from; line++) clearLine(line, alongX);
  }

  function fill(x, z, texel) {
    const height = encodeHeight(heightAt(x, z));
    const green = greenOf(x, z, pair);
    const share = green === null || blocked(x, z) ? 0 : green[0];
    data[texel * 4] = height[0];
    data[texel * 4 + 1] = height[1];
    data[texel * 4 + 2] = Math.round(Math.min(1, Math.max(0, (share - BLADES.from) / (BLADES.full - BLADES.from))) * 255);
    data[texel * 4 + 3] = green === null ? 0 : Math.round(green[1] * FIELD.steps) * 16 + Math.round(Math.min(1, green[2] ?? 0) * FIELD.steps);
  }

  return {
    data,
    size,
    origin,
    get pending() { return pending; },
    get filled() { return filled; },
    aim(x, z) {
      const ox = Math.round(x) - size / 2, oz = Math.round(z) - size / 2;
      if (placed && ox === origin.x && oz === origin.z) return false;
      if (!placed || Math.abs(ox - origin.x) >= size || Math.abs(oz - origin.z) >= size) clearAll();
      else {
        moveAxis(origin.x, ox, true);
        moveAxis(origin.z, oz, false);
      }
      placed = true;
      origin.x = ox;
      origin.z = oz;
      return true;
    },
    refresh() {
      due.fill(1);
      pending = size * size;
    },
    step(cells) {
      if (pending === 0 || !placed) return false;
      let done = 0;
      for (let k = 0; k < order.length && done < cells && pending > 0; k += 2) {
        const x = origin.x + order[k], z = origin.z + order[k + 1];
        const texel = wrap(z, size) * size + wrap(x, size);
        if (!due[texel]) continue;
        fill(x, z, texel);
        due[texel] = 0;
        pending--;
        done++;
      }
      filled += done;
      return done > 0;
    },
    /** Debug and tests: { height, density, growth, shade } of the cell at whole metres (x, z), as the texture holds it. */
    cellAt(x, z) {
      const texel = (wrap(Math.round(z), size) * size + wrap(Math.round(x), size)) * 4;
      return { height: decodeHeight(data[texel], data[texel + 1]), density: data[texel + 2] / 255, growth: (data[texel + 3] >> 4) / FIELD.steps, shade: (data[texel + 3] & 15) / FIELD.steps };
    }
  };
}

// ---- the blades

/**
 * The two layers of blades on each device profile: `count` tufts of three blades whose seeds wrap in a square of `box` m that lies
 * `ahead` of the camera, and the distance band over which they shrink to nothing (`fade`: from, to). The near layer is
 * the dense grass at the viewer's feet, the far one the thin cover that carries the meadow's outline on.
 */
export const GRASS_LAYERS = Object.freeze({
  normal: Object.freeze([
    Object.freeze({ name: 'grass-near', count: 40000, box: 20, ahead: 5.5, fade: [6.5, 11] }),
    Object.freeze({ name: 'grass-far', count: 44000, box: 76, ahead: 22, fade: [28, 48] })
  ]),
  light: Object.freeze([
    Object.freeze({ name: 'grass-near', count: 15000, box: 18, ahead: 5, fade: [6, 10] }),
    Object.freeze({ name: 'grass-far', count: 14000, box: 52, ahead: 15, fade: [18, 32] })
  ])
});

/** The layers of a device profile ('light' or anything else). */
export const grassLayers = (profile) => GRASS_LAYERS[profile === 'light' ? 'light' : 'normal'];

/**
 * A tuft: seven vertices, three triangles -- three blades standing side by side on a shared root line. A vertex is
 * [across (in half tuft widths), along (0 the root ... 1 the tip of the longest blade)]. The same seven as a flower: a
 * thin stalk up to the head's foot (the first triangle) and a small kite of a head, wider than high (the other two). The
 * foot is below FLOWER_HEAD, so it takes the leaves' green and the head greens towards its stalk. Every triangle winds
 * the same way: a tuft is drawn from one side only.
 */
export const BLADE_SHAPE = Object.freeze({
  leaf: Object.freeze([[-1, 0], [-0.3, 0], [-1.45, 0.78], [0.35, 0], [0.12, 1], [1, 0], [1.5, 0.66]]),
  flower: Object.freeze([[0.1, 0], [0, 0.9], [-0.1, 0], [1, 0.965], [-1, 0.965], [0, 1], [-1, 0.965]]),
  index: Object.freeze([0, 1, 2, 1, 3, 4, 3, 5, 6])
});

/** The share of a flower's length from which a vertex belongs to its head and takes the flower's colour. */
export const FLOWER_HEAD = 0.95;

/** Bytes a layer's instances take on the GPU: four floats a tuft. */
export const bladeBytes = (layers) => layers.reduce((sum, layer) => sum + layer.count * 16, 0);

/** Where a layer's lattice of seeds lies for a box centre `centre`, per axis in 0 ... 1: the shader's `fract(seed + offset)`. */
export const latticeOffset = (centre, box) => wrap(0.5 - centre / box, 1);

/** `grass=0` in the link switches the grass off (the green tint and the blades), for a comparison. */
export const grassWanted = (search) => new URLSearchParams(search).get('grass') !== '0';
