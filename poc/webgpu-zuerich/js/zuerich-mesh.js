// PoC Sisseln (#987): the handful of geometry chores every builder here needs -- ring winding, a flat cap over a
// polygon, and merging many small geometries into one draw call.
// #1551: three comes through a trailing `lib` (zuerich-tile-fade.js threeLib), so the node tests can pass fakes.
import { threeLib } from './zuerich-tile-fade.js';

// #1547: the ring winding moved to the pure zuerich-building-plan.js, which the patrol's node tests load
export { signedArea, outwardRing } from './zuerich-building-plan.js';

/**
 * A flat, upward-facing cap over a polygon at height `y`. three's Shape triangulates concave rings for us; the
 * shape is laid out as (x, -z) so that rotating it up around x maps it back onto the world's xz plane.
 */
export function capGeometry(ring, y, lib = threeLib) {
  const { THREE } = lib;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], -ring[0][1]);
  for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], -ring[i][1]);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y, 0);
  return geometry;
}

/**
 * Merges plain indexed geometries into one. three's BufferGeometryUtils would do this too, but it is another addon
 * to fetch for a job this small. PoC Zürich: every attribute the geometries all share is merged (the facade walls
 * carry `uv`, `baseY` and `facade` on top of position and normal), not just a fixed list.
 */
export function mergeGeometries(geometries, lib = threeLib) {
  return runSteps(mergeGeometrySteps(geometries, idle, lib));
}

/** Runs a step generator to its end and returns its value. */
export function runSteps(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// A `spend` that never yields: the one-shot versions of the step generators below.
function* idle() {}

/**
 * #1551: mergeGeometries as a generator for the tile streamer: after each source geometry it hands the vertices it copied to
 * `spend(units)` (a generator that yields when its budget is used up) and returns the merged geometry.
 */
export function* mergeGeometrySteps(geometries, spend, lib = threeLib) {
  const { THREE } = lib;
  const merged = new THREE.BufferGeometry();
  const names = Object.keys(geometries[0].attributes).filter((name) =>
    geometries.every((geometry) => geometry.attributes[name]));
  let vertexCount = 0;
  let indexCount = 0;
  for (const geometry of geometries) {
    vertexCount += geometry.attributes.position.count;
    indexCount += geometry.index.count;
  }

  const arrays = Object.fromEntries(names.map((name) =>
    [name, new Float32Array(vertexCount * geometries[0].attributes[name].itemSize)]));
  const indices = new Uint32Array(indexCount);

  let vertex = 0;
  let index = 0;
  for (const geometry of geometries) {
    for (const name of names) {
      const attribute = geometry.attributes[name];
      arrays[name].set(attribute.array, vertex * attribute.itemSize);
    }
    for (let i = 0; i < geometry.index.count; i++) indices[index + i] = geometry.index.array[i] + vertex;
    vertex += geometry.attributes.position.count;
    index += geometry.index.count;
    yield* spend(geometry.attributes.position.count);
  }

  for (const name of names) {
    merged.setAttribute(name, new THREE.BufferAttribute(arrays[name], geometries[0].attributes[name].itemSize));
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/** Fills a `baseY` attribute with one value, so a merged facade knows where each building's ground is. */
export function setBaseY(geometry, baseY, lib = threeLib) {
  const { THREE } = lib;
  const count = geometry.attributes.position.count;
  geometry.setAttribute('baseY', new THREE.BufferAttribute(new Float32Array(count).fill(baseY), 1));
  return geometry;
}

/**
 * #1547: the vertex buffers a geometry binds at most and its attributes, { buffers, attributes }: every attribute counts, and
 * interleaved attributes share their buffer. A WebGPU device has 8 vertex buffers unless more are asked for.
 */
export function vertexBufferSize(geometry) {
  const attributes = Object.values(geometry.attributes);
  const buffers = new Set(attributes.map((attribute) => (attribute.isInterleavedBufferAttribute ? attribute.data : attribute)));
  return { buffers: buffers.size, attributes: attributes.length };
}

/**
 * #1547: puts each group of several attributes of `layout` (as WALL_BUFFERS in zuerich-building-plan.js: one inner list per
 * vertex buffer) into one interleaved buffer, so the geometry binds one vertex buffer per group. Attributes not in the layout and
 * one-name groups stay as they are.
 */
export function interleaveBuffers(geometry, layout, lib = threeLib) {
  return runSteps(interleaveSteps(geometry, layout, idle, lib));
}

// #1551: vertices interleaved between two calls of `spend` in interleaveSteps
const INTERLEAVE_CHUNK = 2048;

/** #1551: interleaveBuffers as a generator: hands `spend` the vertices it wrote, INTERLEAVE_CHUNK at a time per buffer. */
export function* interleaveSteps(geometry, layout, spend, lib = threeLib) {
  const { THREE } = lib;
  for (const names of layout.filter((group) => group.length > 1)) {
    const parts = names.map((name) => geometry.getAttribute(name));
    const stride = parts.reduce((sum, part) => sum + part.itemSize, 0);
    const count = parts[0].count;
    const array = new Float32Array(count * stride);
    for (let start = 0; start < count; start += INTERLEAVE_CHUNK) {
      const end = Math.min(count, start + INTERLEAVE_CHUNK);
      let offset = 0;
      for (const part of parts) {
        for (let i = start; i < end; i++) {
          for (let k = 0; k < part.itemSize; k++) array[i * stride + offset + k] = part.array[i * part.itemSize + k];
        }
        offset += part.itemSize;
      }
      yield* spend(end - start);
    }
    const buffer = new THREE.InterleavedBuffer(array, stride);
    let offset = 0;
    names.forEach((name, index) => {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, parts[index].itemSize, offset));
      offset += parts[index].itemSize;
    });
  }
  return geometry;
}
