// landmark-replaces.mjs — PoC Zürich: which OSM buildings of the frame (data/tiles/*.json, #1551) each landmark model of assets/landmarks/ stands in for.
// Writes assets/landmarks/replaces.json ({ <landmark id>: [building ids] }) and far-slots.json ({ <landmark id>: [[tile, k]] }, their
// far.json boxes); the page hides those buildings and boxes once the model is loaded
// (js/zuerich-buildings.js drawnBuildings). Run it again whenever a landmark is exported or the tiles are rebuilt (tools/tile-world.mjs).
//
// The rule: the model's triangles, seen from above, are drawn into a 0.5 m grid (its footprint). A building is replaced when at
// least half of its own footprint lies in that grid, or when it holds at least half of the model's footprint (the Landesmuseum:
// OSM has the old castle and the 2016 wing as one outline, the model is the castle alone). So the pick is by footprint overlap,
// never by a list of ids.
//
// Usage (from a folder OUTSIDE the repo that has the npm package; the page is buildless and ships no package.json):
//   npm i --prefix <scratch>/prep draco3dgltf
//   cp poc/webgpu-zuerich/tools/landmark-replaces.mjs <scratch>/prep/ && cd <scratch>/prep
//   node landmark-replaces.mjs <repo>/poc/webgpu-zuerich [<scratch>/footprints.json]
// With the second argument it also writes every model's triangles seen from above ({ <landmark id>: [[x, z, x, z, x, z], ...] }),
// which tools/landmark_remainders.py needs to work out what of a replaced outline the model does not cover (the museum's wing).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import draco3d from 'draco3dgltf';

const CELL = 0.5;          // m, the footprint grid
const MIN_COVERED = 0.5;   // share of a building's footprint inside the model's footprint that makes it "replaced"
const MIN_HOLDS = 0.5;     // ... or the share of the model's footprint that lies inside the building

/** The JSON and the binary chunk of a GLB file. */
function readGlb(path) {
  const file = readFileSync(path);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8'));
  const binStart = 20 + jsonLength + 8;
  return { json, bin: file.subarray(binStart, binStart + file.readUInt32LE(20 + jsonLength)) };
}

/** Every triangle of a Draco GLB as [[x, y, z] x 3]. The exports carry no node transform (asserted). */
function trianglesOf(decoderModule, path) {
  const { json, bin } = readGlb(path);
  for (const node of json.nodes) {
    if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${path}: node transforms are not supported`);
  }
  const decoder = new decoderModule.Decoder();
  const triangles = [];
  for (const primitive of json.meshes.flatMap((mesh) => mesh.primitives)) {
    const draco = primitive.extensions.KHR_draco_mesh_compression;
    const view = json.bufferViews[draco.bufferView];
    const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const mesh = new decoderModule.Mesh();
    if (!decoder.DecodeArrayToMesh(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), bytes.byteLength, mesh).ok()) throw new Error(`${path}: Draco decode failed`);
    const positions = new decoderModule.DracoFloat32Array();
    decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttributeByUniqueId(mesh, draco.attributes.POSITION), positions);
    const point = (i) => [positions.GetValue(i * 3), positions.GetValue(i * 3 + 1), positions.GetValue(i * 3 + 2)];
    const face = new decoderModule.DracoInt32Array();
    for (let i = 0; i < mesh.num_faces(); i++) {
      decoder.GetFaceFromMesh(mesh, i, face);
      triangles.push([point(face.GetValue(0)), point(face.GetValue(1)), point(face.GetValue(2))]);
    }
    decoderModule.destroy(face);
    decoderModule.destroy(positions);
    decoderModule.destroy(mesh);
  }
  decoderModule.destroy(decoder);
  return triangles;
}

const cellKey = (ix, iz) => `${ix},${iz}`;

function inTriangle(x, z, [a, b, c]) {
  const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
  const d1 = side(a, b);
  const d2 = side(b, c);
  const d3 = side(c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/** The grid cells whose centre lies under any triangle: the model's footprint from above. */
function footprintCells(triangles) {
  const cells = new Set();
  for (const triangle of triangles) {
    const xs = triangle.map((p) => p[0]);
    const zs = triangle.map((p) => p[2]);
    for (let ix = Math.floor(Math.min(...xs) / CELL); ix <= Math.floor(Math.max(...xs) / CELL); ix++) {
      for (let iz = Math.floor(Math.min(...zs) / CELL); iz <= Math.floor(Math.max(...zs) / CELL); iz++) {
        if (inTriangle((ix + 0.5) * CELL, (iz + 0.5) * CELL, triangle)) cells.add(cellKey(ix, iz));
      }
    }
  }
  return cells;
}

function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** { cells, covered }: the grid cells inside the building's ring and how many of them lie in the model's footprint. */
function coverage(ring, footprint, bounds) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  if (Math.max(...xs) < bounds.min[0] || Math.min(...xs) > bounds.max[0] || Math.max(...zs) < bounds.min[2] || Math.min(...zs) > bounds.max[2]) return { cells: 0, covered: 0 };
  let cells = 0;
  let covered = 0;
  for (let ix = Math.floor(Math.min(...xs) / CELL); ix <= Math.floor(Math.max(...xs) / CELL); ix++) {
    for (let iz = Math.floor(Math.min(...zs) / CELL); iz <= Math.floor(Math.max(...zs) / CELL); iz++) {
      if (!inRing((ix + 0.5) * CELL, (iz + 0.5) * CELL, ring)) continue;
      cells++;
      if (footprint.has(cellKey(ix, iz))) covered++;
    }
  }
  return { cells, covered };
}

const pocDir = process.argv[2];
if (!pocDir) throw new Error('usage: node landmark-replaces.mjs <repo>/poc/webgpu-zuerich');
const landmarkDir = join(pocDir, 'assets', 'landmarks');
const { landmarks } = JSON.parse(readFileSync(join(landmarkDir, 'index.json'), 'utf8'));
// every building of the frame: each is homed whole in one tile (by its centroid), so the tiles together hold each once
const tileDir = join(pocDir, 'data', 'tiles');
// #1551: each keeps its slot, [tile, k]: far.json lists a tile's grey boxes in the order of its buildings, so far-slots.json can name
// the far box of every replaced building and the page leaves it out under the model
const buildings = readdirSync(tileDir).filter((file) => file.endsWith('.json')).sort()
  .flatMap((file) => JSON.parse(readFileSync(join(tileDir, file), 'utf8')).buildings
    .map((building, k) => ({ ...building, slot: [file.replace(/\.json$/, ''), k] })));
const decoderModule = await draco3d.createDecoderModule({});

const replaces = {};
const farSlots = {};
const footprints = {};
for (const [id, landmark] of Object.entries(landmarks)) {
  const triangles = trianglesOf(decoderModule, join(landmarkDir, landmark.file));
  const footprint = footprintCells(triangles);
  footprints[id] = triangles.map((triangle) => triangle.flatMap(([x, , z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]));
  const lowest = Math.min(...triangles.flat().map((p) => p[1]));
  console.log(`${id}: ${triangles.length} triangles, footprint ${(footprint.size * CELL * CELL).toFixed(0)} m², lowest y ${lowest.toFixed(2)}`);
  replaces[id] = [];
  for (const building of buildings) {
    const { cells, covered } = coverage(building.ring, footprint, landmark.bounds);
    if (covered === 0) continue;
    const share = covered / cells;
    const holds = covered / footprint.size;
    const replaced = share >= MIN_COVERED || holds >= MIN_HOLDS;
    if (replaced) replaces[id].push(building.id);
    console.log(`  ${replaced ? 'replaces' : 'keeps   '} ${building.id}  ${(share * 100).toFixed(0)} % of its ${(cells * CELL * CELL).toFixed(0)} m², ${(holds * 100).toFixed(0)} % of the model  h ${building.h}  ${building.st ?? ''} ${building.addr ?? ''}`);
  }
  replaces[id].sort((a, b) => a - b);
  farSlots[id] = replaces[id].map((buildingId) => buildings.find((building) => building.id === buildingId).slot);
}
writeFileSync(join(landmarkDir, 'replaces.json'), `${JSON.stringify(replaces, null, 1)}\n`);
writeFileSync(join(landmarkDir, 'far-slots.json'), `${JSON.stringify(farSlots)}\n`);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(footprints));
