// PoC Zürich (#1485): the OSM building footprints of the world, extruded to their height, with a gable roof where
// the data says so. Walls get a facade material per (GWR era, category) group; the Limmatquai buildings that have a
// Mapillary crop get that crop on their street-facing wall, shown in photo mode.
import * as THREE from 'three/webgpu';
import { heightAt } from './zuerich-geom.js';
import { capGeometry, mergeGeometries, outwardRing, setBaseY } from './zuerich-mesh.js';
import { createRoofMaterial } from './zuerich-materials.js';
import { createFacadeMaterial, createPhotoMaterial } from './zuerich-facades.js';
import { facadeLookup, facadeSource, fitBays, storeys } from './zuerich-facade-rules.js';

const PHOTO_STREET = 'Limmatquai';
const MIN_WALL = 0.05;       // shorter edges have no usable normal
const PHOTO_MIN_WALL = 3;    // a photo needs a wall to hang on
const PHOTO_OFFSET = 0.03;   // the photo quad stands this far in front of the procedural wall

// A Swiss gable is steep; the ridge is capped so a long hall does not grow an absurd roof.
const GABLE_PITCH = Math.tan((38 * Math.PI) / 180);
const MAX_RIDGE_RISE = 4.2;
const MIN_HEIGHT = 2.4;

function ringCentre(ring) {
  let x = 0;
  let z = 0;
  for (const point of ring) {
    x += point[0];
    z += point[1];
  }
  return [x / ring.length, z / ring.length];
}

/**
 * The walls of one footprint, from `base` up to `top`, facing outwards, with a `uv` of (metres along the wall,
 * metres up from `ground`) and a `facade` of (bay width, storey height, seed) for the facade material.
 * PoC Zürich: edges under MIN_WALL are dropped -- a zero-area face has no normal and would light as NaN.
 */
function wallGeometry(ring, base, top, ground, facadeSpec) {
  const edges = [];
  for (let i = 0; i < ring.length; i++) {
    const from = ring[i];
    const to = ring[(i + 1) % ring.length];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length >= MIN_WALL) edges.push({ from, to, length });
  }
  const positions = new Float32Array(edges.length * 4 * 3);
  const uvs = new Float32Array(edges.length * 4 * 2);
  const facade = new Float32Array(edges.length * 4 * 3);
  const indices = new Uint32Array(edges.length * 6);
  edges.forEach(({ from, to, length }, i) => {
    positions.set([from[0], base, from[1], to[0], base, to[1], to[0], top, to[1], from[0], top, from[1]], i * 12);
    const v0 = base - ground;
    const v1 = top - ground;
    uvs.set([0, v0, length, v0, length, v1, 0, v1], i * 8);
    const { bayWidth } = fitBays(length, facadeSpec.era);
    for (let k = 0; k < 4; k++) facade.set([bayWidth, facadeSpec.storeyHeight, facadeSpec.seed], (i * 4 + k) * 3);
    const a = i * 4;
    indices.set([a, a + 1, a + 2, a, a + 2, a + 3], i * 6);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('facade', new THREE.BufferAttribute(facade, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return setBaseY(geometry, ground);
}

/**
 * A gable roof over the fitted rectangle `rect` = [cx, cz, length, width, angle]: a ridge along the long axis with
 * a slope down to each eave. The footprint ring and its fitted rectangle differ a little, so the eaves overhang
 * slightly -- which is what a Swiss roof does anyway.
 */
function gableGeometry(rect, eaves) {
  const [cx, cz, long, short, angle] = rect;
  const rise = Math.min((short / 2) * GABLE_PITCH, MAX_RIDGE_RISE);
  const halfLong = long / 2 + 0.35;
  const halfShort = short / 2 + 0.35;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // u runs along the ridge, v across it
  const toWorld = (u, v) => [cx + u * cos - v * sin, cz + u * sin + v * cos];

  const corners = [toWorld(-halfLong, -halfShort), toWorld(halfLong, -halfShort), toWorld(halfLong, halfShort), toWorld(-halfLong, halfShort)];
  const ridge = [toWorld(-halfLong, 0), toWorld(halfLong, 0)];

  const positions = new Float32Array([
    corners[0][0], eaves, corners[0][1],
    corners[1][0], eaves, corners[1][1],
    corners[2][0], eaves, corners[2][1],
    corners[3][0], eaves, corners[3][1],
    ridge[0][0], eaves + rise, ridge[0][1],
    ridge[1][0], eaves + rise, ridge[1][1]
  ]);
  // two slopes and the two gable ends
  const indices = new Uint32Array([0, 1, 5, 0, 5, 4, 2, 3, 4, 2, 4, 5, 1, 2, 5, 3, 0, 4]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}

function roofGeometry(building, eaves) {
  if (building.roof === 'gable' && Array.isArray(building.rect) && building.rect.length >= 5) {
    return gableGeometry(building.rect, eaves);
  }
  return capGeometry(outwardRing(building.ring), eaves);
}

function pointToSegment(px, pz, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

function distanceToStreet(px, pz, streetPieces) {
  let best = Infinity;
  for (const pts of streetPieces) {
    for (let i = 1; i < pts.length; i++) best = Math.min(best, pointToSegment(px, pz, pts[i - 1], pts[i]));
  }
  return best;
}

/** The footprint edge (index into the outward ring) whose middle is nearest the street, or -1 without a usable wall. */
function streetEdge(ring, streetPieces) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const from = ring[i];
    const to = ring[(i + 1) % ring.length];
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < PHOTO_MIN_WALL) continue;
    const distance = distanceToStreet((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, streetPieces);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** One wall quad with uv 0..1, pushed a little out of the wall so it wins the depth test. */
function photoQuad(from, to, base, top) {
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
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1));
  geometry.computeVertexNormals();
  return geometry;
}

function loadPhotoTexture(loader, file) {
  return new Promise((resolve) => {
    loader.load(`./facades/${file}`, (map) => {
      map.colorSpace = THREE.SRGBColorSpace;
      resolve(map);
    }, undefined, () => resolve(null)); // a missing crop just stays procedural
  });
}

function streetPiecesOf(slice) {
  return slice.roads.filter((road) => road.n === PHOTO_STREET).map((road) => road.pts);
}

/**
 * Every building in the slice, merged into one wall mesh per (era, category) group plus two roof meshes.
 * `data.gwr` is gwr.json, `data.photos` is facades/photos.json (either may be empty). Returns
 * `setFacadeMode('photo' | 'procedural')`, the photo count (buildings that really got a photo wall), the GWR match
 * rate, and `ready`, a promise for the photo textures.
 */
export function buildBuildings(scene, slice, terrain, { gwr = {}, photos = {} } = {}) {
  const wallBatches = new Map();
  const roofBatches = { village: [], industrial: [] };
  const photoWalls = [];
  const streetPieces = streetPiecesOf(slice);
  let matched = 0;

  for (const building of slice.buildings) {
    const ring = outwardRing(building.ring);
    if (ring.length < 3) continue;
    const [cx, cz] = ringCentre(ring);
    const base = heightAt(terrain, cx, cz);
    const height = Math.max(building.h || MIN_HEIGHT, MIN_HEIGHT);
    const eaves = base + height;
    const { era, category } = facadeLookup(gwr, building.id);
    if (era !== 'unknown') matched++;

    const spec = { era, storeyHeight: height / storeys(height, era), seed: building.id % 997 };
    // The footprint is buried a little so a wall never floats where the terrain falls away under it
    const key = `${era}/${category}`;
    if (!wallBatches.has(key)) wallBatches.set(key, { era, category, geometries: [] });
    wallBatches.get(key).geometries.push(wallGeometry(ring, base - 1.5, eaves, base, spec));
    roofBatches[building.palette === 'industrial' ? 'industrial' : 'village'].push(roofGeometry(building, eaves));

    if (facadeSource(building.id, photos, 'photo') === 'photo') {
      const edge = streetEdge(ring, streetPieces);
      if (edge >= 0) {
        photoWalls.push({ file: photos[building.id].file, from: ring[edge], to: ring[(edge + 1) % ring.length], base, eaves });
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'buildings';
  const addMesh = (name, geometries, material) => {
    if (geometries.length === 0) return null;
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  for (const [key, batch] of wallBatches) {
    addMesh(`walls ${key}`, batch.geometries, createFacadeMaterial(batch.era, batch.category));
  }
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
    const mesh = new THREE.Mesh(photoQuad(wall.from, wall.to, wall.base, wall.eaves), createPhotoMaterial(map));
    mesh.receiveShadow = true;
    mesh.name = `photo ${wall.file}`;
    photoGroup.add(mesh);
  }));

  scene.add(group);
  return {
    group,
    count: slice.buildings.length,
    photoCount: photoWalls.length,
    gwrMatchRate: slice.buildings.length ? matched / slice.buildings.length : 0,
    ready,
    setFacadeMode(mode) {
      photoGroup.visible = mode === 'photo';
    }
  };
}
