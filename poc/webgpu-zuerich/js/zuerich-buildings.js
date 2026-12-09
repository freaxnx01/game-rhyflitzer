// PoC Zürich (#1485): the OSM building footprints of the world, extruded to their height, with a gable roof where
// the data says so. Walls get a facade material per (GWR era, category) group; the Limmatquai buildings that have a
// Mapillary crop get that crop on their street-facing wall, shown in photo mode.
import * as THREE from 'three/webgpu';
import { heightAt } from './zuerich-geom.js';
import { capGeometry, interleaveBuffers, mergeGeometries, setBaseY, vertexBufferSize } from './zuerich-mesh.js';
import { createRoofMaterial } from './zuerich-materials.js';
import { createFacadeMaterial, createDerivedFacadeMaterial, createPhotoMaterial } from './zuerich-facades.js';
import { SHAPE_CODE, GROUND_CODE, fitBaysTo } from './zuerich-facade-params.js';
import { groundLayout } from './zuerich-shopfront.js';
import { facadeSource, fitBays, photoBand, photoBandAbove } from './zuerich-facade-rules.js';
import { isGableDrawn, ridgeRise } from './zuerich-building-facts.js';
import { WALL_BUFFERS, buildingPlan, fitsLimits, streetEdge, streetPiecesOf } from './zuerich-building-plan.js';
import { ridgeAxis, ringHalfWidth, wallTopProfile, gableRoof } from './zuerich-roof.js';
import { roofStyle } from './zuerich-roof-colours.js';

const MIN_WALL = 0.05;       // shorter edges have no usable normal
const PHOTO_OFFSET = 0.03;   // the photo quad stands this far in front of the procedural wall
const FACADE_MODES = ['photo', 'derived', 'procedural'];


/**
 * The walls of one footprint, from `base` up to a top edge that `topOf(from, to)` gives as points { x, z, y } along
 * the edge (flat at the eaves, or following a gable roof with a vertex on the ridge line). Walls face outwards and
 * carry a `uv` of (metres along the wall, metres up from `ground`), a `facade` of (bay width, upper storey height, seed), a
 * `wallTop` (metres of the eaves above `ground`, so the facade material draws no window rows into a gable end), a
 * `rowStart` (#1543: metres above `ground` where this wall's window rows start, `facadeSpec.rowStarts` by edge; plinth below),
 * and (#1572) `levels` = (ground storey height, top of the storeys) and `shop` = the ground storey's layout along this wall
 * (zuerich-shopfront.js groundLayout for `facadeSpec.groundKind`).
 * With `facadeSpec.derived` (#1504: `{ look, streetEdge, streetBays }`) the walls also carry the look attributes of the
 * derived facade, and the bay width comes from the street wall (`streetBays` whole bays across it), not from the era.
 * PoC Zürich: edges under MIN_WALL are dropped -- a zero-area face has no normal and would light as NaN.
 */
function wallGeometry(ring, base, topOf, ground, eaves, facadeSpec) {
  const positions = [];
  const uvs = [];
  const facade = [];
  const wallTop = [];
  const rowStart = [];
  const levels = [];
  const shop = [];
  const derivedValues = facadeSpec.derived ? derivedAttributes(facadeSpec.derived.look) : null;
  const look = { dPlaster: [], dFrame: [], dShutter: [], dShape: [] };
  const indices = [];
  for (let i = 0; i < ring.length; i++) {
    const from = ring[i];
    const to = ring[(i + 1) % ring.length];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < MIN_WALL) continue;
    const { bays, bayWidth } = facadeSpec.derived ? derivedBays(length, i, facadeSpec.derived) : fitBays(length, facadeSpec.era);
    const groundUnits = groundLayout(facadeSpec.groundKind, bays, bayWidth);
    const top = topOf(from, to);
    for (const point of top) {
      const along = Math.hypot(point.x - from[0], point.z - from[1]);
      const column = positions.length / 6;
      positions.push(point.x, base, point.z, point.x, point.y, point.z);
      uvs.push(along, base - ground, along, point.y - ground);
      for (let k = 0; k < 2; k++) {
        facade.push(bayWidth, facadeSpec.storeyHeight, facadeSpec.seed);
        wallTop.push(eaves - ground);
        rowStart.push(facadeSpec.rowStarts[i]);
        levels.push(facadeSpec.groundHeight, facadeSpec.rowsTop);
        shop.push(...groundUnits);
        if (derivedValues) for (const name of Object.keys(look)) look[name].push(...derivedValues[name]);
      }
      if (point !== top[0]) indices.push(column * 2 - 2, column * 2, column * 2 + 1, column * 2 - 2, column * 2 + 1, column * 2 - 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('facade', new THREE.BufferAttribute(new Float32Array(facade), 3));
  geometry.setAttribute('wallTop', new THREE.BufferAttribute(new Float32Array(wallTop), 1));
  geometry.setAttribute('rowStart', new THREE.BufferAttribute(new Float32Array(rowStart), 1));
  geometry.setAttribute('levels', new THREE.BufferAttribute(new Float32Array(levels), 2));
  geometry.setAttribute('shop', new THREE.BufferAttribute(new Float32Array(shop), 2));
  if (derivedValues) for (const name of Object.keys(look)) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(look[name]), 4));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  geometry.computeVertexNormals();
  return setBaseY(geometry, ground);
}

/** The street wall gets `streetBays` whole bays; every other wall of the house reuses that bay width, in whole bays: { bays, bayWidth }. */
function derivedBays(length, edge, { streetEdge, streetBays, streetBay }) {
  return edge === streetEdge ? { bays: streetBays, bayWidth: length / streetBays } : fitBaysTo(length, streetBay);
}

/** The four vec4 vertex attributes of the derived facade material (see zuerich-facades.js). */
function derivedAttributes(look) {
  return {
    dPlaster: [...look.plaster, look.cornice ? 1 : 0],
    dFrame: [...look.frame, look.balcony ? 1 : 0],
    dShutter: [...(look.shutters ?? [0, 0, 0]), look.shutters ? 1 : 0],
    dShape: [look.w, look.h, SHAPE_CODE[look.shape], GROUND_CODE[look.ground]]
  };
}

/**
 * A gable roof on the footprint ring: the ring is triangulated, cut at the ridge line and every vertex lifted by the
 * height rule of zuerich-roof.js, so the roof never leaves the walls. Returns null when the ring will not triangulate.
 */
function gableGeometry(ring, rect, eaves) {
  const faces = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
  if (faces.length === 0) return null;
  const { triangles } = gableRoof(ring, rect, eaves, faces);
  const positions = new Float32Array(triangles.length * 9);
  triangles.forEach((triangle, i) => positions.set(triangle.flat(), i * 9));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: triangles.length * 3 }, (_, i) => i), 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** The lowest y of a geometry's positions: where a roof starts. */
function lowestY(geometry) {
  const positions = geometry.attributes.position;
  let lowest = Infinity;
  for (let i = 0; i < positions.count; i++) lowest = Math.min(lowest, positions.getY(i));
  return lowest;
}

/** The lowest top of a wall geometry (wallGeometry: every odd vertex is the top of its column). */
function lowestTop(geometry) {
  const positions = geometry.attributes.position;
  let lowest = Infinity;
  for (let i = 1; i < positions.count; i += 2) lowest = Math.min(lowest, positions.getY(i));
  return lowest;
}

/** The roof geometry and the top edge of the walls under it, which follows the roof for a gable. */
function roofOf(building, ring, eaves) {
  const gable = isGableDrawn(building) ? gableGeometry(ring, building.rect, eaves) : null;
  if (!gable) {
    return { geometry: capGeometry(ring, eaves), topOf: (from, to) => [{ x: from[0], z: from[1], y: eaves }, { x: to[0], z: to[1], y: eaves }] };
  }
  const axis = ridgeAxis(building.rect);
  const halfWidth = ringHalfWidth(ring, axis);
  const rise = ridgeRise(building.rect[3]);
  return { geometry: gable, topOf: (from, to) => wallTopProfile(from, to, axis, halfWidth, eaves, rise) };
}

/**
 * Gives every vertex of a roof its building's colour as `roofTint`: the linear rgb of `style.base` (sRGB, zuerich-roof-colours.js)
 * and in w how weathered the roof is. A vertex attribute, so all roofs stay one mesh.
 */
function setRoofTint(geometry, style) {
  const { r, g, b } = new THREE.Color().setRGB(...style.base, THREE.SRGBColorSpace);
  const count = geometry.attributes.position.count;
  const tint = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) tint.set([r, g, b, style.weather], i * 4);
  geometry.setAttribute('roofTint', new THREE.BufferAttribute(tint, 4));
  return geometry;
}

/**
 * One wall quad, pushed a little out of the wall so it wins the depth test. The uv runs 0..1 along the wall and `v0`..1
 * up it: the texture's lower part, which showed the ground floor, is cut off.
 */
function photoQuad(from, to, base, top, v0) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const length = Math.hypot(dx, dz);
  // the ring is wound so that walls face outwards: the outward normal is (-dz, dx) / length
  const nx = (-dz / length) * PHOTO_OFFSET;
  const nz = (dx / length) * PHOTO_OFFSET;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    from[0] + nx, base, from[1] + nz, to[0] + nx, base, to[1] + nz,
    to[0] + nx, top, to[1] + nz, from[0] + nx, top, from[1] + nz
  ]), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, v0, 1, v0, 1, 1, 0, 1]), 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * #1572: the derived walls as one mesh with a material per kind of ground storey (shop, arcade, plain) over the groups of its
 * geometry: a shader that had to work out all three for every pixel cost a third of the frame rate in front of such a wall.
 */
function addDerivedMesh(addMesh, derived) {
  if (derived.length === 0) return null;
  const kinds = Object.keys(GROUND_CODE).filter((ground) => derived.some((entry) => entry.ground === ground));
  const sorted = kinds.flatMap((ground) => derived.filter((entry) => entry.ground === ground));
  const mesh = addMesh('walls derived', sorted.map((entry) => entry.geometry), kinds.map((ground) => createDerivedFacadeMaterial(ground)), WALL_BUFFERS.derived);
  let start = 0;
  kinds.forEach((ground, materialIndex) => {
    const count = sorted.filter((entry) => entry.ground === ground).reduce((sum, entry) => sum + entry.geometry.index.count, 0);
    mesh.geometry.addGroup(start, count, materialIndex);
    start += count;
  });
  return mesh;
}

function loadPhotoTexture(loader, file) {
  return new Promise((resolve) => {
    loader.load(`./facades/${file}`, (map) => {
      map.colorSpace = THREE.SRGBColorSpace;
      resolve(map);
    }, undefined, () => resolve(null)); // a missing crop just stays procedural
  });
}

/**
 * Every building in the slice, merged into one wall mesh per (era, category) group plus two roof meshes.
 * `data.gwr` is gwr.json, `data.photos` is facades/photos.json (either may be empty). Returns
 * `setFacadeMode('photo' | 'derived' | 'procedural')` (#1504: `facadeParams` is the parsed facade-params.json; a house
 * in it is drawn twice, procedural and derived, and only one of the two shows), the photo count (buildings that really got a photo wall), the GWR match
 * rate, and `ready`, a promise for the photo textures.
 */
export function buildBuildings(scene, slice, terrain, { gwr = {}, photos = {}, facadeParams = new Map() } = {}) {
  const wallBatches = new Map();
  const derivedGeometries = [];
  let derivedCount = 0;
  const roofBatches = { village: [], industrial: [] };
  const roofKinds = {};       // roof kind (zuerich-roof-colours.js) -> how many roofs got it
  const photoWalls = [];
  const streetPieces = streetPiecesOf(slice);
  let matched = 0;

  const houses = [];          // #1547: per building what was drawn, for the patrol's roof check
  const ground = (x, z) => heightAt(terrain, x, z);
  const gwrRows = gwr.buildings ?? gwr;   // the whole gwr.json or its `buildings` map, as facadeLookup takes it

  for (const building of slice.buildings) {
    const plan = buildingPlan(building, { ground, gwr, facadeParams, streetPieces });
    if (!plan) continue;
    const { ring, base, height, eaves, foot, era, category, look, derivedEdge } = plan;
    if (era !== 'unknown') matched++;

    const spec = {
      era, storeyHeight: plan.storeyHeight, groundHeight: plan.groundHeight, rowsTop: plan.rowsTop, seed: plan.seed,
      groundKind: category === 'mixed' ? 'shop' : 'plain', rowStarts: plan.walls.map((wall) => wall.rowStart)
    };
    const key = plan.derived ? `${era}/${category}/derived` : `${era}/${category}`;
    if (!wallBatches.has(key)) wallBatches.set(key, { era, category, geometries: [], hiddenWhenDerived: plan.derived });
    const roof = roofOf(building, ring, eaves);
    const walls = wallGeometry(ring, foot, roof.topOf, base, eaves, spec);
    wallBatches.get(key).geometries.push(walls);
    const wallMeshes = { procedural: `walls ${key}` };
    if (plan.derived) {
      const from = ring[derivedEdge];
      const to = ring[(derivedEdge + 1) % ring.length];
      const streetBay = Math.hypot(to[0] - from[0], to[1] - from[1]) / plan.streetBays;
      const derived = { look, streetEdge: derivedEdge, streetBays: plan.streetBays, streetBay };
      derivedGeometries.push({ ground: look.ground, geometry: wallGeometry(ring, foot, roof.topOf, base, eaves, { ...spec, groundKind: look.ground, derived }) });
      derivedCount++;
      wallMeshes.derived = 'walls derived';
    }
    const style = roofStyle(building, gwrRows[building.id]);
    roofKinds[style.kind] = (roofKinds[style.kind] ?? 0) + 1;
    roofBatches[building.palette === 'industrial' ? 'industrial' : 'village'].push(setRoofTint(roof.geometry, style));
    houses.push({
      id: plan.id, x: plan.x, z: plan.z, base, eaves, derived: plan.derived, wallMeshes,
      walls: plan.walls.map(({ from, to, rowStart }) => ({ from, to, rowStart })),
      roofBase: lowestY(roof.geometry), wallTop: lowestTop(walls)
    });

    if (facadeSource(building.id, photos, 'photo') === 'photo') {
      const edge = streetEdge(ring, streetPieces);
      const band = edge >= 0 ? photoBandAbove(photoBand(height, plan.layout), plan.walls[edge].rowStart, height) : null;
      if (band) {
        photoWalls.push({
          file: photos[building.id].file, from: ring[edge], to: ring[(edge + 1) % ring.length],
          base: base + band.offset, eaves, v0: band.v0
        });
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'buildings';
  const addMesh = (name, geometries, material, layout = null) => {
    if (geometries.length === 0) return null;
    const merged = mergeGeometries(geometries);
    const mesh = new THREE.Mesh(layout ? interleaveBuffers(merged, layout) : merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  const proceduralOfDerived = [];
  for (const [key, batch] of wallBatches) {
    const mesh = addMesh(`walls ${key}`, batch.geometries, createFacadeMaterial(batch.era, batch.category), WALL_BUFFERS.procedural);
    if (batch.hiddenWhenDerived) proceduralOfDerived.push(mesh);
  }
  // #1547: the four look vectors in one interleaved buffer; one buffer each made 9 and WebGPU drew none of these walls
  const derivedMesh = addDerivedMesh(addMesh, derivedGeometries);
  // #1547: the size of each wall mesh as drawn, { buffers, attributes }; every house gets the sizes of the meshes its walls are in
  const wallSets = Object.fromEntries(group.children.filter((mesh) => mesh.name.startsWith('walls ')).map((mesh) => [mesh.name, vertexBufferSize(mesh.geometry)]));
  for (const house of houses) {
    house.wallSets = Object.fromEntries(Object.entries(house.wallMeshes).map(([set, name]) => [set, wallSets[name]]));
    delete house.wallMeshes;
  }
  // #1547: the houses whose derived walls are drawn (in a mesh WebGPU can draw): the 21 of facade-params.json
  const derivedDrawn = houses.filter((house) => house.derived && house.wallSets.derived && fitsLimits(house.wallSets.derived)).map((house) => house.id);
  addMesh('villageRoof', roofBatches.village, createRoofMaterial(false));
  addMesh('industrialRoof', roofBatches.industrial, createRoofMaterial(true));

  const photoGroup = new THREE.Group();
  photoGroup.name = 'facade photos';
  photoGroup.visible = false;
  group.add(photoGroup);
  const loader = new THREE.TextureLoader();
  const ready = Promise.all(photoWalls.map(async (wall) => {
    const map = await loadPhotoTexture(loader, wall.file);
    if (!map) return;
    const mesh = new THREE.Mesh(photoQuad(wall.from, wall.to, wall.base, wall.eaves, wall.v0), createPhotoMaterial(map));
    mesh.receiveShadow = true;
    mesh.name = `photo ${wall.file}`;
    photoGroup.add(mesh);
  }));

  scene.add(group);
  return {
    group,
    count: slice.buildings.length,
    photoCount: photoWalls.length,
    derivedCount,
    gwrMatchRate: slice.buildings.length ? matched / slice.buildings.length : 0,
    ready,
    /** #1547: per building { id, x, z, base, derived, roofBase, wallTop, wallSets } (zuerich-patrol-checks.js checkRoof). */
    houses,
    /** #1547: wall mesh name -> { buffers, attributes } of its geometry. */
    wallSets,
    derivedDrawn,
    /** How many roofs each kind of zuerich-roof-colours.js got, and the roof meshes drawn (all roofs of a palette are one). */
    roofKinds,
    roofMeshes: group.children.filter((mesh) => /Roof$/.test(mesh.name)).map((mesh) => mesh.name),
    /** #1572: the names of the wall meshes and photo walls that are drawn in the facade mode set last. */
    shownWalls: () => [...group.children, ...(photoGroup.visible ? photoGroup.children : [])].filter((mesh) => mesh.isMesh && mesh.visible && /^(walls|photo) /.test(mesh.name)).map((mesh) => mesh.name),
    setFacadeMode(mode) {
      if (!FACADE_MODES.includes(mode)) throw new Error(`unknown facade mode: ${mode}`);
      // #1572: the photo band fades out near the camera and the derived walls show under it (shownWallSet)
      photoGroup.visible = mode === 'photo';
      if (derivedMesh) derivedMesh.visible = mode !== 'procedural';
      for (const mesh of proceduralOfDerived) mesh.visible = mode === 'procedural';
    }
  };
}
