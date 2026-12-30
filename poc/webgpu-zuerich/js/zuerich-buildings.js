// PoC Zürich (#1485): the OSM building footprints of the world, extruded to their height, with a gable roof where
// the data says so. Walls get a facade material per kind of ground storey (#2845: the GWR era rides per vertex); the Limmatquai buildings that have a
// Mapillary crop get that crop on their street-facing wall, shown in photo mode.
// #1551 Task 17: each loaded tile gets its own buildings layer (buildTileBuildings), built in batches; the whole-slice page keeps
// buildBuildings, a wrapper over the same steps. three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib, addTileCell, nullInNode } from './zuerich-tile-fade.js';
import { heightAt } from './zuerich-geom.js';
import { capGeometry, interleaveSteps, mergeGeometrySteps, runSteps, setBaseY, vertexBufferSize } from './zuerich-mesh.js';
import { SHAPE_CODE, GROUND_CODE, fitBaysTo } from './zuerich-facade-params.js';
import { groundLayout } from './zuerich-shopfront.js';
import { ERAS, facadeSource, fitBays, photoBand, photoBandAbove } from './zuerich-facade-rules.js';
import { isGableDrawn, ridgeRise, streetEdge, PHOTO_MIN_WALL } from './zuerich-building-facts.js';
import { hasRoofMesh, roofMeshPositions, roofMeshWallTop } from './zuerich-roof-mesh.js';
import { WALL_BUFFERS, WALL_STEP, buildingPlan, datumPiecesOf, fitsLimits, pileFootprint, streetPiecesOf } from './zuerich-building-plan.js';
import { tubeTopUnder, wallColumns } from './zuerich-over-tube.js';
import { ridgeAxis, ringHalfWidth, wallTopProfile, gableRoof } from './zuerich-roof.js';
import { roofStyle } from './zuerich-roof-colours.js';
import { splitReplaced, remainderBuildings } from './zuerich-landmark-plan.js';
import { applyFacadeMode } from './zuerich-facade-switch.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);
const facades = await import('./zuerich-facades.js').catch(nullInNode);

const MIN_WALL = 0.05;       // shorter edges have no usable normal
const PHOTO_OFFSET = 0.03;   // the photo quad stands this far in front of the procedural wall
// #1551: buildings planned per step of the tile generator; the streamer spends a few milliseconds per frame on them
export const BUILDING_BATCH = 150;
// #1551: vertices built, merged or interleaved per step at most (plus the one geometry or chunk that crosses the line), so the
// merge and the roofs after the planning loop also spread over frames. Task 20b: 2500, not 8000 -- in the browser a merged and
// interleaved wall vertex costs about 0.6 µs (8000 took up to 6 ms per step on SwiftShader, 2500 stays near 1.5 ms)
export const VERTEX_BUDGET = 2500;
// #1551: terrain samples (buildingPlan's ground under walls and footprint, every metre) per planning step at most, plus the one
// house that crosses the line: the samples are what a planning step spends its time on (about 1 µs each in node; at 1000 a
// planning step on the fixture takes 0.8 ms median, 1.3-1.9 ms p95)
export const SAMPLE_BUDGET = 1000;
// #1551 Task 20b: house vertices built per planning step at most, plus the house that crosses the line. A house's walls and
// roof are new three geometries, about ten times the browser time of a merged vertex (SwiftShader page: planning steps of ~700
// vertices took 2-5 ms; VERTEX_BUDGET counts the merge's cheaper vertices).
export const HOUSE_VERTEX_BUDGET = 300;
// #1576 review: the datum search (streetDatum, zuerich-building-facts.js) tests every datum street segment against every wall
// of a house on land -- work no ground() call sees, so the sample budget would not pause on it: on the densest fixture tile
// the worst planning step measured 17 ms in node, four times a frame's whole build budget. Every DATUM_TESTS_PER_SAMPLE
// segment tests are charged to that budget as one terrain sample: a test measures about 20 ns in the planning loop, a
// sample 50-200 ns, and 8 keeps a dense tile's steps at the measured base distribution (that tile: median 0.32 ms, worst
// 4.6 ms, against 0.66 / 16.7 unbudgeted) -- the search paces the step as the terrain sampling does, and the meter reports
// it on its own line (spendHouse's datumTests).
export const DATUM_TESTS_PER_SAMPLE = 8;


/**
 * The walls of one footprint, from a foot that `footAt(x, z)` gives per column up to a top edge that `topOf(from, to)`
 * gives as points { x, z, y } along the edge (flat at the eaves, or following a gable roof with a vertex on the ridge
 * line; #2108: an edge whose `facadeSpec.overTubes[i]` runs over a road tube is refined to a column every WALL_STEP m,
 * so its foot can step from the tube's top to the plinth at the corridor edge -- every other edge keeps its two
 * columns). Walls face outwards and carry a `uv` of (metres along the wall, metres up from `ground`), a `facade` of
 * (bay width, upper storey height, seed), a `wallTop` (metres of the eaves above `ground`, so the facade material draws
 * no window rows into a gable end), a `rowStart` (#1543: metres above `ground` where this wall's window rows start,
 * `facadeSpec.rowStarts` by edge; plinth below), and (#1572) `levels` = (ground storey height, top of the storeys) and
 * `shop` = the ground storey's layout along this wall (zuerich-shopfront.js groundLayout for `facadeSpec.groundKind`).
 * With `facadeSpec.derived` (#1504: `{ look, streetEdge, streetBays }`) the walls also carry the look attributes of the
 * derived facade, and the bay width comes from the street wall (`streetBays` whole bays across it), not from the era.
 * PoC Zürich: edges under MIN_WALL are dropped -- a zero-area face has no normal and would light as NaN.
 */
function wallGeometry(ring, footAt, topOf, ground, eaves, facadeSpec, lib) {
  const { THREE } = lib;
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
    const top = wallColumns(topOf(from, to), facadeSpec.overTubes[i], WALL_STEP, footAt);
    let previous = null;
    for (const point of top) {
      const along = Math.hypot(point.x - from[0], point.z - from[1]);
      const foot = footAt(point.footX ?? point.x, point.footZ ?? point.z);
      const column = positions.length / 6;
      positions.push(point.x, foot, point.z, point.x, point.y, point.z);
      uvs.push(along, foot - ground, along, point.y - ground);
      for (let k = 0; k < 2; k++) {
        facade.push(bayWidth, facadeSpec.storeyHeight, facadeSpec.seed);
        wallTop.push(eaves - ground);
        rowStart.push(facadeSpec.rowStarts[i]);
        levels.push(facadeSpec.groundHeight, facadeSpec.rowsTop);
        shop.push(...groundUnits);
        if (derivedValues) for (const name of Object.keys(look)) look[name].push(...derivedValues[name]);
      }
      // a coincident pair (#2108: the foot steps at a corridor edge) spans no area: no quad between its two columns
      if (previous && (previous.x !== point.x || previous.z !== point.z)) indices.push(column * 2 - 2, column * 2, column * 2 + 1, column * 2 - 2, column * 2 + 1, column * 2 - 1);
      previous = point;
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
  addTileCell(geometry, facadeSpec.cell, lib);
  if (!derivedValues) setEra(geometry, facadeSpec.era, lib);
  return setBaseY(geometry, ground, lib);
}

/** #2845: the house's era on every vertex, as its index in ERAS: the facade material reads its colours and sizes by it. */
function setEra(geometry, era, lib) {
  const { THREE } = lib;
  const { count } = geometry.attributes.position;
  geometry.setAttribute('era', new THREE.BufferAttribute(new Float32Array(count).fill(ERAS.indexOf(era)), 1));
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
function gableGeometry(ring, rect, eaves, lib) {
  const { THREE } = lib;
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
  const { array, count } = geometry.attributes.position;
  let lowest = Infinity;
  for (let i = 0; i < count; i++) lowest = Math.min(lowest, array[i * 3 + 1]);
  return lowest;
}

/** The lowest top of a wall geometry (wallGeometry: every odd vertex is the top of its column). */
function lowestTop(geometry) {
  const { array, count } = geometry.attributes.position;
  let lowest = Infinity;
  for (let i = 1; i < count; i += 2) lowest = Math.min(lowest, array[i * 3 + 1]);
  return lowest;
}

/** The roof geometry and the top edge of the walls under it: a baked mesh (#1661), a gable that follows the ridge, or the flat cap. */
function roofOf(building, ring, eaves, lib) {
  const level = (from, to) => [{ x: from[0], z: from[1], y: eaves }, { x: to[0], z: to[1], y: eaves }];
  if (hasRoofMesh(building)) {
    const { THREE } = lib;
    const positions = roofMeshPositions(building, eaves);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: positions.length / 3 }, (_, i) => i), 1));
    geometry.computeVertexNormals();
    const meshTop = roofMeshWallTop(building, eaves);
    return { geometry, topOf: (from, to) => meshTop(from, to) ?? level(from, to) };
  }
  const gable = isGableDrawn(building) ? gableGeometry(ring, building.rect, eaves, lib) : null;
  if (!gable) return { geometry: capGeometry(ring, eaves, lib), topOf: level };
  const axis = ridgeAxis(building.rect);
  const halfWidth = ringHalfWidth(ring, axis);
  const rise = ridgeRise(building.rect[3]);
  return { geometry: gable, topOf: (from, to) => wallTopProfile(from, to, axis, halfWidth, eaves, rise) };
}

/**
 * Gives every vertex of a roof its building's colour as `roofTint`: the linear rgb of `style.base` (sRGB, zuerich-roof-colours.js)
 * and in w how weathered the roof is. A vertex attribute, so all roofs stay one mesh.
 */
function setRoofTint(geometry, style, lib) {
  const { THREE } = lib;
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
function photoQuad(from, to, base, top, v0, lib) {
  const { THREE } = lib;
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

const PILE_SIZE = 0.25; // m: the side of one square timber pile

/**
 * #1588: the piles of one house standing on `plan.piles` ({ bottom, top, posts }), as one geometry -- a 0.25 m square timber
 * box per post, six faces each with its own four vertices (as addColumn's bridge piers, so the edges stay sharp).
 */
function pilesGeometry(piles, lib) {
  const { THREE } = lib;
  const half = PILE_SIZE / 2;
  const positions = [];
  const indices = [];
  const face = (quad) => {
    const base = positions.length / 3;
    for (const point of quad) positions.push(...point);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const [x, z] of piles.posts) {
    const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([dx, dz]) => [x + dx, z + dz]);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i];
      const [bx, bz] = corners[(i + 1) % 4];
      face([[ax, piles.bottom, az], [bx, piles.bottom, bz], [bx, piles.top, bz], [ax, piles.top, az]]);
    }
    face(corners.map(([cx, cz]) => [cx, piles.bottom, cz]).reverse());
    face(corners.map(([cx, cz]) => [cx, piles.top, cz]));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * #1572: the derived walls as one mesh with a material per kind of ground storey (shop, arcade, plain) over the groups of its
 * geometry: a shader that had to work out all three for every pixel cost a third of the frame rate in front of such a wall.
 */
function* addDerivedMesh(addMesh, derived, materials) {
  if (derived.length === 0) return null;
  const kinds = Object.keys(GROUND_CODE).filter((ground) => derived.some((entry) => entry.ground === ground));
  const sorted = kinds.flatMap((ground) => derived.filter((entry) => entry.ground === ground));
  const looks = kinds.map((ground) => materials.get(`facade/derived/${ground}`, 'buildings', () => facades.createDerivedFacadeMaterial(ground)));
  const mesh = yield* addMesh('walls derived', sorted.map((entry) => entry.geometry), looks, WALL_BUFFERS.derived);
  let start = 0;
  kinds.forEach((ground, materialIndex) => {
    const count = sorted.filter((entry) => entry.ground === ground).reduce((sum, entry) => sum + entry.geometry.index.count, 0);
    mesh.geometry.addGroup(start, count, materialIndex);
    start += count;
  });
  return mesh;
}

/**
 * #1635/#1652: the buildings a tile draws. The OSM outlines a landmark model stands in for (`replaces`, assets/landmarks/replaces.json)
 * are left out -- they stay in the tile data, so the car still hits them -- and what such an outline has beside its model
 * (`remainders`, remainders.json) is drawn instead; a landmark in `missing` (its model did not load) gets its whole outline back.
 * Returns { buildings, replaced: landmark id -> the ids of this tile's buildings it replaces }.
 */
export function drawnBuildings(buildings, { replaces = {}, remainders = {}, missing = new Set() } = {}) {
  const { kept, replaced } = splitReplaced(buildings, replaces);
  const wings = remainderBuildings(buildings, remainders);
  const drawn = [...kept];
  const hidden = {};
  for (const [id, list] of replaced) {
    if (list.length === 0) continue;
    if (missing.has(id)) {
      drawn.push(...list);
      continue;
    }
    drawn.push(...(wings[id] ?? []));
    hidden[id] = list.map((building) => building.id);
  }
  return { buildings: drawn, replaced: hidden };
}

/**
 * The vertices one house adds: its walls, its roof, its piles (#1588, a house standing in water) and, for a derived house, its
 * derived walls (the last derived geometry).
 */
function houseVertices(walls, roof, piles, derivedGeometries, derived) {
  const count = (geometry) => geometry.getAttribute('position').count;
  return count(walls) + count(roof) + (piles ? count(piles) : 0) + (derived ? count(derivedGeometries[derivedGeometries.length - 1].geometry) : 0);
}

/**
 * A step meter: `spend(units, samples = 0, datumCharge = 0)` (a generator) yields once VERTEX_BUDGET vertices or SAMPLE_BUDGET
 * terrain samples -- the datum search's charge sharing that budget's accumulator (#1576 review: work no ground() call sees) --
 * are used up since the last yield; `spendHouse(units, samples, datumTests = 0)` counts a planned house the same way, its
 * datum search's segment tests charged at DATUM_TESTS_PER_SAMPLE, and also yields once HOUSE_VERTEX_BUDGET house vertices are
 * built; `pause()` yields at once. `meter` (optional, for the tests) gets `units` and `samples` added, `houseUnits` the house
 * vertices, `datumTests` the datum search's tests, `largest` / `largestSamples` / `largestDatum` = the largest single spend,
 * and `phase` = 'plan' while the buildings are planned, 'meshes' after.
 */
function stepMeter(meter) {
  let used = 0;
  let sampled = 0;
  let built = 0;
  function* pause() {
    used = 0;
    sampled = 0;
    built = 0;
    yield;
  }
  function* spend(units, samples = 0, datumCharge = 0) {
    used += units;
    // #1576 review: the datum charge shares the sample budget's accumulator (a segment test is charged, never sampled)
    sampled += samples + datumCharge;
    if (meter) {
      meter.units += units;
      meter.samples = (meter.samples ?? 0) + samples;
      meter.largest = Math.max(meter.largest ?? 0, units);
      meter.largestSamples = Math.max(meter.largestSamples ?? 0, samples);
    }
    if (used >= VERTEX_BUDGET || sampled >= SAMPLE_BUDGET) yield* pause();
  }
  function* spendHouse(units, samples, datumTests = 0) {
    built += units;
    if (meter) {
      meter.houseUnits = (meter.houseUnits ?? 0) + units;
      // #1576: the datum search's segment tests, their own line -- the samples stay terrain samples
      meter.datumTests = (meter.datumTests ?? 0) + datumTests;
      meter.largestDatum = Math.max(meter.largestDatum ?? 0, datumTests);
    }
    yield* spend(units, samples, Math.ceil(datumTests / DATUM_TESTS_PER_SAMPLE));   // pauses (built back to 0) once the vertices or samples are used up
    if (built >= HOUSE_VERTEX_BUDGET) yield* pause();
  }
  return { spend, spendHouse, pause };
}

/**
 * The wall, roof, pile and photo geometry of `buildings`, a generator that yields after every BUILDING_BATCH buildings, whenever
 * VERTEX_BUDGET vertices are built, merged or interleaved (stepMeter), and between the meshes, and returns the layer: { group, houses, wallSets, derivedDrawn, photoCount, derivedCount, count, matched, roofKinds,
 * roofShapes, roofMeshGap, facadeSets }. `ground(x, z)` is the terrain, `cell` the tile cell every vertex carries (the fade reads it), `materials` the
 * shared cache (zuerich-material-cache.js: `get(key, layer, make)`, `photo(id, url)`). `waterLevelOf(building)` (#1588) gives the
 * level of the water a house stands on piles in, or null on land (default: never). `tubeTopOf(building)` (#2072) gives the
 * highest drawn top of a cut-away road tube under its footprint, or null (default: never). `tunnels` (#2108) is the tunnel
 * index (`view.tunnels`): with it the walls stand on the foot per column (zuerich-building-plan.js footAt) -- without it, or
 * for a house on piles, every column keeps the one `plan.foot` as before. `streetPieces` (streetPiecesOf) name the Limmatquai
 * walls the photo and derived facades hang on; `datumPieces` (#1576, datumPiecesOf) are every street around the houses, and
 * each house's storey grid (uv.y, baseY, wallTop, the photo wall's start) is counted up from its street datum instead of
 * the centre height (plan.datum, zuerich-building-plan.js). #1576 review: each house's datum search -- every datum segment
 * against every wall, work no ground() call sees -- is charged to the step's sample budget (spendHouse, DATUM_TESTS_PER_SAMPLE).
 */
function* layerSteps(buildings, { ground, gwr = {}, photos = {}, facadeParams = new Map(), streetPieces, datumPieces = [], cell, materials, lib, meter, waterLevelOf = () => null, tubeTopOf = () => null, tunnels = null }) {
  const { THREE } = lib;
  const { spend, spendHouse, pause } = stepMeter(meter);
  if (meter) meter.phase = 'plan';
  const wallBatches = new Map();
  const derivedGeometries = [];
  let derivedCount = 0;
  const pileBatches = [];
  const roofBatches = { village: [], industrial: [] };
  const roofKinds = {};       // roof kind (zuerich-roof-colours.js) -> how many roofs got it
  const roofShapes = {};      // #1661: roof name -> how many baked roof meshes (rm) were drawn
  let roofMeshGap = 0;        // #1661: the largest |roofBase - wallTop| of the meshed roofs (0 without any)
  const photoWalls = [];
  let matched = 0;
  const houses = [];          // #1547: per building what was drawn, for the patrol's roof check
  const gwrRows = gwr.buildings ?? gwr;   // the whole gwr.json or its `buildings` map, as facadeLookup takes it
  let samples = 0;
  const sampledGround = (x, z) => {
    samples++;
    return ground(x, z);
  };
  // #1576: the datum streets' segments, once per tile -- what every house on land searches its walls against
  const datumSegments = datumPieces.reduce((sum, pts) => sum + pts.length - 1, 0);

  for (let k = 0; k < buildings.length; k++) {
    if (k > 0 && k % BUILDING_BATCH === 0) yield* pause();
    const building = buildings[k];
    samples = 0;
    const plan = buildingPlan(building, { ground: sampledGround, gwr, facadeParams, streetPieces, datumPieces, waterLevelOf, tubeTop: tubeTopOf(building), tunnels });
    if (!plan) continue;
    const { ring, base, datum, height, eaves, foot, footAt, era, category, look, derivedEdge } = plan;
    if (era !== 'unknown') matched++;

    const spec = {
      era, storeyHeight: plan.storeyHeight, groundHeight: plan.groundHeight, rowsTop: plan.rowsTop, seed: plan.seed, cell,
      groundKind: category === 'mixed' ? 'shop' : 'plain', rowStarts: plan.walls.map((wall) => wall.rowStart),
      overTubes: plan.walls.map((wall) => wall.overTube)
    };
    // #2845: one mesh per kind of ground storey, whatever the era and use (up to 19 meshes a tile before)
    const key = plan.derived ? `${spec.groundKind}/derived` : spec.groundKind;
    if (!wallBatches.has(key)) wallBatches.set(key, { ground: spec.groundKind, geometries: [], hiddenWhenDerived: plan.derived });
    const roof = roofOf(building, ring, eaves, lib);
    // #1576: the storey grid is counted up from the street datum, not the centre height -- uv.y, baseY and wallTop follow
    const walls = wallGeometry(ring, footAt, roof.topOf, datum, eaves, spec, lib);
    wallBatches.get(key).geometries.push(walls);
    const wallMeshes = { procedural: `walls ${key}` };
    if (plan.derived) {
      const from = ring[derivedEdge];
      const to = ring[(derivedEdge + 1) % ring.length];
      const streetBay = Math.hypot(to[0] - from[0], to[1] - from[1]) / plan.streetBays;
      const derived = { look, streetEdge: derivedEdge, streetBays: plan.streetBays, streetBay };
      derivedGeometries.push({ ground: look.ground, geometry: wallGeometry(ring, footAt, roof.topOf, datum, eaves, { ...spec, groundKind: look.ground, derived }, lib) });
      derivedCount++;
      wallMeshes.derived = 'walls derived';
    }
    const style = roofStyle(building, gwrRows[building.id]);
    roofKinds[style.kind] = (roofKinds[style.kind] ?? 0) + 1;
    roofBatches[building.palette === 'industrial' ? 'industrial' : 'village'].push(setRoofTint(addTileCell(roof.geometry, cell, lib), style, lib));
    const piles = plan.piles ? addTileCell(pilesGeometry(plan.piles, lib), cell, lib) : null;
    if (piles) pileBatches.push(piles);
    const roofBase = lowestY(roof.geometry);
    const wallTop = lowestTop(walls);
    if (hasRoofMesh(building)) {
      roofShapes[building.roof] = (roofShapes[building.roof] ?? 0) + 1;
      roofMeshGap = Math.max(roofMeshGap, Math.abs(roofBase - wallTop));
    }
    houses.push({
      id: plan.id, x: plan.x, z: plan.z, base, datum, eaves, foot, footAt, ring, derived: plan.derived, wallMeshes,
      walls: plan.walls.map(({ from, to, rowStart }) => ({ from, to, rowStart })),
      roofBase, wallTop
    });

    if (facadeSource(building.id, photos, 'photo') === 'photo') {
      const edge = streetEdge(ring, streetPieces);
      const band = edge >= 0 ? photoBandAbove(photoBand(height, plan.layout), plan.walls[edge].rowStart, height) : null;
      if (band) {
        photoWalls.push({
          id: building.id, file: photos[building.id].file, from: ring[edge], to: ring[(edge + 1) % ring.length],
          base: datum + band.offset, eaves, v0: band.v0
        });
      }
    }
    // #1576 review: streetDatum's search tested every datum segment against every wall of PHOTO_MIN_WALL or more (the plan's
    // walls, the same edges streetEdge queries) for this house on land -- ground()-free work, so it is charged to the step's
    // sample budget here (spendHouse) instead of hiding from it; a house on piles (plan.piles) searched nothing.
    const searchedWalls = plan.walls.filter(({ from, to }) => Math.hypot(to[0] - from[0], to[1] - from[1]) >= PHOTO_MIN_WALL).length;
    const datumTests = datumSegments && !plan.piles ? searchedWalls * datumSegments : 0;
    yield* spendHouse(houseVertices(walls, roof.geometry, piles, derivedGeometries, plan.derived), samples, datumTests);
  }
  yield* pause();
  if (meter) meter.phase = 'meshes';

  const group = new THREE.Group();
  const addMesh = function* (name, geometries, material, layout = null) {
    if (geometries.length === 0) return null;
    const merged = yield* mergeGeometrySteps(geometries, spend, lib);
    const mesh = new THREE.Mesh(layout ? yield* interleaveSteps(merged, layout, spend, lib) : merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  const proceduralOfDerived = [];
  for (const [key, batch] of wallBatches) {
    const material = materials.get(`facade/${batch.ground}`, 'buildings', () => facades.createFacadeMaterial(batch.ground));
    const mesh = yield* addMesh(`walls ${key}`, batch.geometries, material, WALL_BUFFERS.procedural);
    if (batch.hiddenWhenDerived) proceduralOfDerived.push(mesh);
  }
  // #1547: the four look vectors in one interleaved buffer; one buffer each made 9 and WebGPU drew none of these walls
  const derivedMesh = yield* addDerivedMesh(addMesh, derivedGeometries, materials);
  yield* pause();
  // #1547: the size of each wall mesh as drawn, { buffers, attributes }; every house gets the sizes of the meshes its walls are in
  const wallSets = Object.fromEntries(group.children.filter((mesh) => mesh.name.startsWith('walls ')).map((mesh) => [mesh.name, vertexBufferSize(mesh.geometry)]));
  for (const house of houses) {
    house.wallSets = Object.fromEntries(Object.entries(house.wallMeshes).map(([set, name]) => [set, wallSets[name]]));
    delete house.wallMeshes;
  }
  // #1547: the houses whose derived walls are drawn (in a mesh WebGPU can draw): the 21 of facade-params.json
  const derivedDrawn = houses.filter((house) => house.derived && house.wallSets.derived && fitsLimits(house.wallSets.derived)).map((house) => house.id);
  yield* addMesh('villageRoof', roofBatches.village, materials.get('roof/village', 'buildings', () => city.createRoofMaterial(false)));
  yield* addMesh('industrialRoof', roofBatches.industrial, materials.get('roof/industrial', 'buildings', () => city.createRoofMaterial(true)));
  yield* addMesh('piles', pileBatches, materials.get('piles', 'buildings', () => city.createPilesMaterial()));

  const photoGroup = new THREE.Group();
  photoGroup.name = 'facade photos';
  photoGroup.visible = false;
  group.add(photoGroup);
  for (const wall of photoWalls) {
    const quad = addTileCell(photoQuad(wall.from, wall.to, wall.base, wall.eaves, wall.v0, lib), cell, lib);
    const mesh = new THREE.Mesh(quad, materials.photo(wall.id, `./facades/${wall.file}`));
    mesh.receiveShadow = true;
    mesh.name = `photo ${wall.file}`;
    mesh.userData = { buildingId: wall.id };
    photoGroup.add(mesh);
    yield* spend(quad.getAttribute('position').count);
  }
  return {
    group, houses, wallSets, derivedDrawn, photoCount: photoWalls.length, derivedCount, count: buildings.length, matched, roofKinds,
    roofShapes, roofMeshGap,
    facadeSets: { derived: derivedMesh, proceduralOfDerived, photo: photoGroup }
  };
}

/**
 * #1551: the buildings layer of one loaded tile (a TileRecord of zuerich-tiled-world.js) as a generator that yields between
 * batches of BUILDING_BATCH buildings and returns the THREE.Group. `view` is the WorldView (heightAt, water), the GWR rows come
 * from `tile.data.gwr`, `photos` is facades/photos.json, `facadeParams` the parsed facade-params.json, `landmarks` =
 * { replaces, remainders, missing } (drawnBuildings), `materials` the shared cache (layer 'buildings'; photo walls through
 * `materials.photo(id, url)`), `meter` (optional) counts the vertices of each step (stepMeter). The derived walls' street is the tile's own Limmatquai pieces. `models` (swissBUILDINGS3D) are
 * not drawn here: the landmark models load page-wide (zuerich-landmarks.js). #1588: a house whose footprint lies fully in one of
 * `view.water`'s rings (pileFootprint) stands on a deck and piles instead -- no wall reaches under the surface.
 * group.userData = { id, houses, wallSets, derivedDrawn, photoCount, derivedCount, count, matched, roofKinds, roofShapes,
 * roofMeshGap, replaced, facadeSets: { derived, proceduralOfDerived, photo } }.
 */
export function* buildTileBuildings(tile, view, { photos = {}, facadeParams = new Map(), landmarks = {}, meter } = {}, materials, lib = threeLib) {
  const { buildings, replaced } = drawnBuildings(tile.data.buildings, landmarks);
  const waterLevelOf = (building) => pileFootprint(building, view.water)?.level ?? null;
  const tubeTopOf = (building) => (view.tunnels ? tubeTopUnder(building.ring, view.heightAt, view.tunnels) : null);
  const layer = yield* layerSteps(buildings, {
    ground: view.heightAt, gwr: tile.data.gwr ?? {}, photos, facadeParams, streetPieces: streetPiecesOf(tile.data),
    datumPieces: datumPiecesOf(tile.data),
    cell: tile.cell, materials, lib, meter, waterLevelOf, tubeTopOf, tunnels: view.tunnels
  });
  const { group, ...stats } = layer;
  group.name = `buildings ${tile.id}`;
  group.userData = { id: tile.id, ...stats, replaced };
  return group;
}

/**
 * #1551: the buildings of the loaded layers together: { count, photoCount, derivedCount, wallSets ("<tile> <mesh name>" -> size),
 * derivedDrawn, houses }.
 */
export function buildingTotals(groups) {
  const totals = { count: 0, photoCount: 0, derivedCount: 0, wallSets: {}, derivedDrawn: [], houses: [] };
  for (const { userData } of groups) {
    totals.count += userData.count;
    totals.photoCount += userData.photoCount;
    totals.derivedCount += userData.derivedCount;
    for (const [name, size] of Object.entries(userData.wallSets)) totals.wallSets[`${userData.id} ${name}`] = size;
    totals.derivedDrawn.push(...userData.derivedDrawn);
    totals.houses.push(...userData.houses);
  }
  return totals;
}

/**
 * The whole-slice page's materials: made once per key, never faded; a photo wall's crop loads on its own and `ready()` waits for
 * every crop (`failed` = the building ids whose crop did not load).
 */
function sliceMaterials(lib) {
  const { THREE } = lib;
  const made = new Map();
  const loads = [];
  const failed = new Set();
  const loader = new THREE.TextureLoader();
  const get = (key, layer, make) => {
    if (!made.has(key)) made.set(key, make());
    return made.get(key);
  };
  const photo = (id, url) => get(`photo:${id}`, 'buildings', () => {
    let map;
    loads.push(new Promise((resolve) => {
      map = loader.load(url, (loaded) => {
        loaded.colorSpace = THREE.SRGBColorSpace;
        resolve();
      }, undefined, () => {
        failed.add(id);
        resolve();
      });
    }));
    map.colorSpace = THREE.SRGBColorSpace;
    return facades.createPhotoMaterial(map);
  });
  return { get, photo, ready: () => Promise.all(loads), failed };
}

/**
 * Every building in the slice, merged into one wall mesh per kind of ground storey plus two roof meshes: the steps of a tile layer
 * run at once over the whole slice (cell 0, materials not faded). `data.gwr` is gwr.json, `data.photos` is facades/photos.json
 * (either may be empty). Returns `setFacadeMode('photo' | 'derived' | 'procedural')` (#1504: `facadeParams` is the parsed
 * facade-params.json; a house in it is drawn twice, procedural and derived, and only one of the two shows), the photo count
 * (buildings that really got a photo wall), the GWR match rate, and `ready`, a promise for the photo textures (a crop that does
 * not load leaves its wall procedural).
 */
export function buildBuildings(scene, slice, terrain, { gwr = {}, photos = {}, facadeParams = new Map() } = {}) {
  const lib = threeLib;
  const materials = sliceMaterials(lib);
  const { group, houses, wallSets, derivedDrawn, photoCount, derivedCount, matched, roofKinds, roofShapes, roofMeshGap, facadeSets } = runSteps(layerSteps(slice.buildings, {
    ground: (x, z) => heightAt(terrain, x, z), gwr, photos, facadeParams, streetPieces: streetPiecesOf(slice),
    datumPieces: datumPiecesOf(slice), cell: 0, materials, lib
  }));
  group.name = 'buildings';
  const photoGroup = facadeSets.photo;
  const ready = materials.ready().then(() => {
    for (const mesh of [...photoGroup.children]) if (materials.failed.has(mesh.userData.buildingId)) photoGroup.remove(mesh);
  });

  scene.add(group);
  return {
    group,
    count: slice.buildings.length,
    photoCount,
    derivedCount,
    gwrMatchRate: slice.buildings.length ? matched / slice.buildings.length : 0,
    ready,
    /** #1547: per building { id, x, z, base, datum, foot, ring, derived, roofBase, wallTop, wallSets } (zuerich-patrol-checks.js
     * checkRoof, #2072 checkHouseInTube; #1576 `datum` = the street datum the storey grid is counted up from). */
    houses,
    /** #1547: wall mesh name -> { buffers, attributes } of its geometry. */
    wallSets,
    derivedDrawn,
    /** How many roofs each kind of zuerich-roof-colours.js got, and the roof meshes drawn (all roofs of a palette are one). */
    roofKinds,
    /** #1661: how many baked roof meshes (rm) each roof name drew, and the largest |roofBase - wallTop| among them (0 without any). */
    roofShapes,
    roofMeshGap,
    roofMeshes: group.children.filter((mesh) => /Roof$/.test(mesh.name)).map((mesh) => mesh.name),
    /** #1572: the names of the wall meshes and photo walls that are drawn in the facade mode set last. */
    shownWalls: () => [...group.children, ...(photoGroup.visible ? photoGroup.children : [])].filter((mesh) => mesh.isMesh && mesh.visible && /^(walls|photo) /.test(mesh.name)).map((mesh) => mesh.name),
    setFacadeMode: (mode) => applyFacadeMode(facadeSets, mode)
  };
}
